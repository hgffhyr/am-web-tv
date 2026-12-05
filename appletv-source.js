/* =========================================================================
   Apple TV 应用 · 主题推荐 + keke1 真实片源模块
   - 只服务于 /appletv.html，不改动 video.js 的影视模块
   - 首页：站内主题「豆瓣高分电影 Top100」/「连续剧-站长推荐」
   - 详情/播放：主题卡片直接带 vid，走 action=detail 取剧集/m3u8
   - 播放地址预热：进首页后 48 部推荐串行解析，缓存详情/剧集/m3u8
   - 播放：站点的 m3u8 代理不返回 CORS 头，所以清单与分片都由本模块回源转发
   - 对外路由（全部同源，均返回 ACAO:*）：
       GET /json/appletv/home                      主题首页货架 + 主视觉
       GET /json/appletv/search?q=<关键词>         全站搜索（keke1 action=search）
       GET /json/appletv/detail?id=<vid>           片源详情 + 剧集直链
       GET /json/appletv/prefetch                  播放地址预热进度
       GET /json/appletv/hls?u=<base64url>         清单（立即下发；fresh=1 删已知广告片）
       GET /json/appletv/admap?u=<base64url>       当前播放清单的广告区间
       GET /json/appletv/seg?u=<base64url>         分片/密钥（缓存优先，支持 Range）
       GET /json/appletv/img?u=<base64url>         海报（旧源自动 Referer）
   ========================================================================= */
"use strict";

const crypto = require("crypto");
const fs = require("fs");
const path = require("path");
const { probeSegmentHead, findAdRuns } = require("./appletv-adscan");

const SITE = "https://keke1.my";
const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
const REF_HOME = SITE + "/";
const TTL_HOME = 30 * 60 * 1000;
const TTL_DETAIL = 10 * 60 * 1000;
const TTL_SEARCH = 5 * 60 * 1000;
const LIST_PAGES = 3;

/* 站内主题专题：电影 Top100 与连续剧站长推荐 */
const TOPICS = {
  movie: { slug: "douban-top", kind: "movie", pages: 4 },
  series: { slug: "toplxj", kind: "series", pages: 3 }
};

/* 首页推荐片源的播放地址预热：进软件后每秒解析一部，缓存详情/剧集/m3u8 */
const PREFETCH = { queue: [], seen: new Set(), timer: 0, total: 0, done: 0, failed: 0, current: "", pauseUntil: 0 };

const cache = new Map();
/* 片源硬插广告：分片头探针结果按 m3u8 地址缓存，避免每次播放都扫整集 */
const HLS_AD = {
  cache: new Map(), pending: new Map(), ttl: 6 * 60 * 60 * 1000,
  headBytes: 16384, concurrency: 64, scanTimeout: 25000, failTtl: 5 * 60 * 1000
};
/* 播放分片缓存：HLS 预取约 2 分钟，服务端只保留这一小段；命中缓存不再回源 */
const SEG_CACHE = { map: new Map(), pending: new Map(), bytes: 0, maxSegs: 40, maxBytes: 80 * 1024 * 1024 };
/* 已下发的媒体清单：记录分片顺序、缓存探针和识别出的广告区间 */
const PLAYLISTS = new Map();
const SEG_INDEX = new Map();
const MASTER_CHILDREN = new Map();
const SEG_PARENT = new Map();
const FILTERED = new Set();
let ACTIVE_PL = null;

/* 广告区间落盘：首次边看边识别，后续同清单直接命中，不再等探针 */
const AD_MAP_FILE = path.join(__dirname, "build", "atv-admap.json");
const AD_MAP = (() => {
  try {
    const o = JSON.parse(fs.readFileSync(AD_MAP_FILE, "utf8"));
    return o && typeof o === "object" ? o : {};
  } catch (e) { return {}; }
})();
let adMapSaveTimer = 0;
function saveAdMap() {
  clearTimeout(adMapSaveTimer);
  try { fs.writeFileSync(AD_MAP_FILE, JSON.stringify(AD_MAP)); console.error("[appletv] 广告区间已落盘 " + Object.keys(AD_MAP).length + " 条 -> " + AD_MAP_FILE); } catch (e) {
    console.error("[appletv] 广告区间落盘失败：" + (e && e.message || e));
  }
}
/* keke1 搜索/详情接口有频率限制：串行排队，避免预热把 429 打出来 */
const KEKE = { nextAt: 0, gap: 1600 };
async function kekeGate() {
  const now = Date.now();
  const start = Math.max(now, KEKE.nextAt);
  KEKE.nextAt = start + KEKE.gap;
  if (start > now) await sleep(start - now);
}
function cGet(k) {
  const v = cache.get(k);
  if (!v) return null;
  if (v.exp && v.exp < Date.now()) { cache.delete(k); return null; }
  return v.data;
}
function cSet(k, data, ttl) { cache.set(k, { data, exp: Date.now() + ttl }); }

function sleep(ms) { return new Promise((r) => setTimeout(r, ms)); }

async function request(url, opt) {
  opt = opt || {};
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), opt.timeout || 20000);
  try {
    const r = await fetch(url, {
      method: opt.method || "GET",
      redirect: "follow",
      signal: ctl.signal,
      headers: Object.assign({
        "User-Agent": UA,
        "Referer": opt.referer || REF_HOME,
        "Accept-Language": "zh-CN,zh;q=0.9"
      }, opt.headers || {})
    });
    return r;
  } finally {
    clearTimeout(timer);
  }
}

async function getText(url, referer, tries) {
  let last;
  const gated = url.startsWith(SITE) && /action=(search|detail)/.test(url);
  for (let i = 0; i < (tries || 2); i++) {
    try {
      if (gated) await kekeGate();
      const r = await request(url, { referer });
      if (!r.ok) {
        if (r.status === 429) {
          KEKE.nextAt = Math.max(KEKE.nextAt, Date.now() + 15000);
          throw new Error("HTTP 429");
        }
        throw new Error("HTTP " + r.status);
      }
      return await r.text();
    } catch (e) {
      last = e;
      if (/429/.test(String(e && e.message))) await sleep(1200);
      else await sleep(300 + i * 500);
    }
  }
  throw last || new Error("request failed");
}

async function getJson(url, referer) {
  const t = await getText(url, referer, 2);
  return JSON.parse(t);
}

/* ---------------- 列表页解析 ---------------- */
function absolutize(u) {
  if (!u) return "";
  if (u.startsWith("//")) return "https:" + u;
  if (u.startsWith("http")) return u;
  return SITE + (u.startsWith("/") ? u : "/" + u);
}

function parseCards(html, kind) {
  const out = [];
  const re = /<a\s+class="v-card"[\s\S]*?<\/a>/g;
  let m;
  while ((m = re.exec(html))) {
    const b = m[0];
    const vid = (b.match(/data-vid="(\d+)"/) || [])[1];
    if (!vid) continue;
    const name = (b.match(/class="v-name">([^<]+)</) || [])[1] || "";
    const sub = (b.match(/class="v-sub">([^<]*)</) || [])[1] || "";
    const pic = (b.match(/data-src="([^"]+)"/) || b.match(/<img[^>]+src="([^"]+)"/) || [])[1] || "";
    const tagRaw = (b.match(/z-index:2;[^>]*>\s*([^<]{1,10}?)\s*</) || [])[1] || "";
    const score = Number((b.match(/v-douban-score">[^<]*?([\d.]+)\s*分/) || [])[1]) || 0;
    const year = (sub.match(/(19|20)\d{2}/) || [])[0] || "";
    if (!name) continue;
    // 主题页有些电影也挂着「更新至第2集」，电影只保留正片/清晰度标记，避免误标剧集
    const tag = kind === "series"
      ? (tagRaw.trim() || "剧集")
      : (/正片|HD|BD|4K|高清|蓝光|TC|TS|抢先/i.test(tagRaw) ? tagRaw.trim() : "电影");
    out.push({
      id: String(vid),
      provider: "topic",
      title: name.trim(),
      year: year ? Number(year) : 0,
      kind: kind === "series" ? "series" : "movie",
      sub: sub.trim(),
      tag: tag.trim(),
      score,
      poster: pic ? "/json/appletv/img?u=" + b64u(absolutize(pic)) : ""
    });
  }
  return out;
}

function pageUrl(tid, p) {
  return p <= 1 ? `${SITE}/category/${tid}.html` : `${SITE}/category/${tid}/page/${p}.html`;
}

async function loadCategory(tid) {
  const ck = "cat:" + tid;
  const hit = cGet(ck);
  if (hit) return hit;
  const all = [];
  const seen = new Set();
  for (let p = 1; p <= LIST_PAGES; p++) {
    let html;
    try {
      html = await getText(pageUrl(tid, p), `${SITE}/category/${tid}.html`);
    } catch (e) {
      if (p === 1) throw e;
      break;                         // 后面几页失败就先用已抓到的
    }
    const list = parseCards(html, tid === 76 ? "series" : "movie");
    if (!list.length) break;
    list.forEach((it) => { if (!seen.has(it.id)) { seen.add(it.id); all.push(it); } });
    await sleep(200);
  }
  cSet(ck, all, TTL_HOME);
  return all;
}

/* 站内主题专题：按 ?page=N 翻页，卡片直接带 data-vid，详情不用再按片名搜 */
async function loadTopic(cfg) {
  const ck = "topic:" + cfg.slug;
  const hit = cGet(ck);
  if (hit) return hit;
  const all = [];
  const seen = new Set();
  const base = `${SITE}/topic/${cfg.slug}.html`;
  for (let p = 1; p <= cfg.pages; p++) {
    let html;
    try {
      html = await getText(base + (p > 1 ? "?page=" + p : ""), base);
    } catch (e) {
      if (p === 1) throw e;
      break;
    }
    const list = parseCards(html, cfg.kind);
    if (!list.length) break;
    list.forEach((it) => { if (!seen.has(it.id)) { seen.add(it.id); all.push(it); } });
    await sleep(160);
  }
  cSet(ck, all, TTL_HOME);
  return all;
}

/* ---------------- 首页货架 ---------------- */
function interleave(a, b, n) {
  const out = [];
  for (let i = 0; i < Math.max(a.length, b.length) && out.length < n; i++) {
    if (a[i]) out.push(a[i]);
    if (b[i] && out.length < n) out.push(b[i]);
  }
  return out;
}

async function buildHome() {
  const ck = "home";
  const hit = cGet(ck);
  if (hit) return hit;

  /* 首页内容全部取站内主题：电影 Top100 + 连续剧站长推荐 */
  let [movies, series] = await Promise.all([
    loadTopic(TOPICS.movie).catch(() => []),
    loadTopic(TOPICS.series).catch(() => [])
  ]);

  if (movies.length || series.length) {
    /* 主视觉避开《霸王别姬》：封面人脸近景太吓人，仍保留在电影货架里 */
    const heroPool = interleave(movies, series, 10)
      .filter((it) => it.title !== "霸王别姬")
      .slice(0, 5);
    const home = {
      updated: Date.now(),
      source: "topic",
      total: { series: series.length, movies: movies.length },
      hero: heroPool.map((it) => Object.assign({}, it, { desc: it.desc || it.sub })),
      watch: [
        { title: "电影", kind: "movie", items: movies.slice(0, 24) },
        { title: "剧集", kind: "series", items: series.slice(0, 24) }
      ].filter((r) => r.items.length),
      items: series.concat(movies)
    };
    cSet(ck, home, TTL_HOME);
    startPrefetch(home);
    return home;
  }

  /* 主题页暂时抓不到时的兜底：仍走 keke1 分类，不再碰豆瓣 */
  [series, movies] = await Promise.all([
    loadCategory(76).catch(() => []),
    loadCategory(77).catch(() => [])
  ]);
  if (!series.length && !movies.length) throw new Error("片源目录为空");

  const heroPool = movies.length ? movies : series;
  const heroBase = heroPool.slice(0, 5);
  const hero = await Promise.all(heroBase.map(async (it) => {
    try {
      const d = await loadDetail(it.id);
      return Object.assign({}, it, {
        year: d.year || it.year,
        desc: d.desc || it.sub,
        score: d.score,
        remark: d.remark,
        duration: d.duration,
        eps: d.eps.length || d.total
      });
    } catch (e) {
      return Object.assign({}, it, { desc: it.sub });
    }
  }));

  const home = {
    updated: Date.now(),
    source: "keke1",
    total: { series: series.length, movies: movies.length },
    hero,
    watch: [
      { title: "Netflix 剧集", kind: "series", items: series.slice(0, 24) },
      { title: "Netflix 电影", kind: "movie", items: movies.slice(0, 24) },
      { title: "新上架", kind: "mix", items: interleave(movies.slice(-14), series.slice(-14), 18) },
      { title: "为你推荐", kind: "mix", items: interleave(series.slice(24, 40), movies.slice(24, 40), 18) }
    ].filter((r) => r.items.length),
    items: series.concat(movies)
  };
  cSet(ck, home, TTL_HOME);
  startPrefetch(home);
  return home;
}

/* 站点很多片子的 content 就是片名本身，这种时候用演员/导演拼一句简介 */
function cleanDesc(d) {
  let s = String(d.content || "").replace(/\s+/g, " ").trim();
  if (s && s !== d.name && s.length > 4) return s;
  const bits = [];
  if (d.director) bits.push("导演 " + String(d.director).split(",").slice(0, 2).join("、"));
  if (d.actors) bits.push("主演 " + String(d.actors).split(",").slice(0, 4).join("、"));
  if (!bits.length) bits.push([d.year, d.area, d.type_name].filter(Boolean).join(" · "));
  return bits.join(" · ");
}

/* ---------------- 详情 ---------------- */
function pickSource(sources) {
  const list = (sources || []).filter((s) => s && Array.isArray(s.eps) && s.eps.length);
  const rank = (s) => (s.mode === "auto" ? 0 : s.mode === "local" ? 1 : 2);
  // 集数优先：电影都是 1 集，剧集要选能看全的那条线；集数相同再看线路类型
  return list.sort((a, b) => b.eps.length - a.eps.length || rank(a) - rank(b) || (a.sort || 0) - (b.sort || 0))[0] || null;
}

async function loadDetail(id) {
  const ck = "det:" + id;
  const hit = cGet(ck);
  if (hit) return hit;
  const url = `${SITE}/api/index.php?action=detail&id=${encodeURIComponent(id)}`;
  const j = await getJson(url, `${SITE}/play/${id}.html`);
  const d = (j && j.data) || {};
  if (!d.id) throw new Error("详情不存在");
  const best = pickSource(d.sources);
  const eps = best ? best.eps.map((e, i) => ({
    no: Number(e.num) || i + 1,
    name: e.name || "第 " + (i + 1) + " 集",
    url: absolutize(e.url)
  })) : [];
  // 源站有的剧集顺序是乱的（例如「第2集…第1集」），按名字里的集号重排
  const nums = eps.map((e) => {
    const m = String(e.name).match(/第\s*(\d+)\s*集/);
    return m ? Number(m[1]) : 0;
  });
  if (eps.length > 1 && nums.every((n) => n > 0) && new Set(nums).size === nums.length) {
    eps.forEach((e, i) => { e.no = nums[i]; });
    eps.sort((a, b) => a.no - b.no);
  }
  const det = {
    id: String(d.id),
    title: d.name || "",
    year: Number(d.year) || 0,
    area: d.area || "",
    lang: d.lang || "",
    remark: d.remark || "",
    score: d.score || d.douban_score || "",
    desc: cleanDesc(d),
    actors: d.actors || "",
    director: d.director || "",
    total: Number(d.total) || eps.length || 1,
    duration: Number(d.duration) || 0,
    poster: d.pic ? "/json/appletv/img?u=" + b64u(absolutize(d.pic)) : "",
    source: best ? best.name : "",
    eps
  };
  cSet(ck, det, TTL_DETAIL);
  return det;
}

/* ---------------- 全站搜索 ---------------- */
function mapSearchItem(d) {
  const typeName = String(d.type_name || "");
  const remark = String(d.remark || "");
  const series = /剧|动漫|综艺|短剧/.test(typeName) || /全\s*\d+\s*集|更新至|已完结/.test(remark);
  const sub = [remark, d.area, typeName].filter(Boolean).join(" · ");
  return {
    id: String(d.id),
    title: String(d.name || "").trim(),
    year: Number(d.year) || 0,
    kind: series ? "series" : "movie",
    sub,
    tag: remark,
    score: Number(d.score) || 0,
    poster: d.pic ? "/json/appletv/img?u=" + b64u(absolutize(d.pic)) : ""
  };
}

async function loadSearch(q) {
  const key = "search:" + q;
  const hit = cGet(key);
  if (hit) return hit;
  const url = `${SITE}/api/index.php?action=search&kw=${encodeURIComponent(q)}`;
  const j = await getJson(url, `${SITE}/search/${encodeURIComponent(q)}.html`);
  if (!j || j.code !== 0 || !j.data) throw new Error((j && j.msg) || "搜索失败");
  const items = (j.data.list || []).map(mapSearchItem).filter((it) => it.id && it.title);
  cSet(key, items, TTL_SEARCH);
  return items;
}

/* ---------------- 播放地址预热 ---------------- */
function prefetchStatus() {
  return {
    total: PREFETCH.total,
    done: PREFETCH.done,
    failed: PREFETCH.failed,
    queued: PREFETCH.queue.length,
    current: PREFETCH.current,
    running: !!PREFETCH.timer
  };
}

function startPrefetch(home) {
  if (!home) return;
  const add = (it) => {
    if (!it || !it.id) return;
    const k = (it.provider || "keke1") + ":" + it.id;
    if (PREFETCH.seen.has(k)) return;
    PREFETCH.seen.add(k);
    PREFETCH.queue.push(it);
  };
  (home.hero || []).forEach(add);
  (home.watch || []).forEach((row) => (row.items || []).forEach(add));
  PREFETCH.total = PREFETCH.seen.size;
  if (!PREFETCH.timer && PREFETCH.queue.length) {
    console.log("[appletv] 预热播放地址 " + PREFETCH.queue.length + " 部，每秒 1 部");
    PREFETCH.timer = setTimeout(prefetchNext, 800);
  }
}

function prefetchNext() {
  const now = Date.now();
  if (now < PREFETCH.pauseUntil) {
    PREFETCH.timer = setTimeout(prefetchNext, PREFETCH.pauseUntil - now);
    return;
  }
  const it = PREFETCH.queue.shift();
  if (!it) {
    PREFETCH.timer = 0;
    PREFETCH.current = "";
    console.log("[appletv] 播放地址预热完成：成功 " + PREFETCH.done + "，失败 " + PREFETCH.failed);
    return;
  }
  PREFETCH.current = it.title;
  const job = loadDetail(it.id);
  let pause = 1000;
  Promise.resolve(job).then(() => {
    PREFETCH.done++;
  }).catch((e) => {
    PREFETCH.failed++;
    if (/429/.test(String(e && e.message))) pause = 20000;
    console.error("[appletv] 预热失败 " + it.title + "：" + (e && e.message || e));
  }).finally(() => {
    // 上一部解析完再等 1 秒；遇到 429 长退避，避免继续打爆片源接口
    PREFETCH.timer = setTimeout(prefetchNext, pause);
  });
}

/* ---------------- 代理工具 ---------------- */
function b64u(s) { return Buffer.from(String(s), "utf8").toString("base64url"); }
function unb64u(s) { return Buffer.from(String(s || ""), "base64url").toString("utf8"); }

/* 代理只允许公网 http(s)，挡掉拿本服务当内网探测器的用法 */
function safeUrl(raw) {
  let u;
  try { u = new URL(String(raw)); } catch (e) { return null; }
  if (u.protocol !== "http:" && u.protocol !== "https:") return null;
  const h = u.hostname.toLowerCase();
  if (h === "localhost" || h.endsWith(".local") || h === "::1" || h === "[::1]") return null;
  if (/^\d+\.\d+\.\d+\.\d+$/.test(h)) {
    const p = h.split(".").map(Number);
    if (p[0] === 10 || p[0] === 127 || (p[0] === 192 && p[1] === 168) ||
        (p[0] === 172 && p[1] >= 16 && p[1] <= 31) || (p[0] === 169 && p[1] === 254)) return null;
  }
  return u.href;
}

function proxy(kind, url) { return `/json/appletv/${kind}?u=` + b64u(url); }

function parsePlaylistSegments(text) {
  const lines = text.split(/\r?\n/);
  const segs = [];
  let dur = 0, start = 0;
  for (const line of lines) {
    if (/^#EXTINF:/i.test(line)) dur = parseFloat(line.split(":")[1]) || 0;
    else if (line && !line.startsWith("#")) {
      segs.push({ i: segs.length, start, dur, url: line.trim() });
      start += dur;
    }
  }
  return segs;
}

function hashText(text) {
  return crypto.createHash("sha1").update(text).digest("hex");
}

/* 只读分片头，Range 不被支持时读到 16KB 就主动断开，避免把整片拉下来 */
async function readSegmentHead(url) {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), 12000);
  try {
    const r = await fetch(url, {
      redirect: "follow",
      signal: ctl.signal,
      headers: {
        "User-Agent": UA,
        "Referer": REF_HOME,
        "Range": "bytes=0-" + (HLS_AD.headBytes - 1),
        "Accept": "*/*"
      }
    });
    if (!r.ok && r.status !== 206) throw new Error("probe HTTP " + r.status);
    if (!r.body) {
      const buf = Buffer.from(await r.arrayBuffer());
      return buf.subarray(0, HLS_AD.headBytes);
    }
    const reader = r.body.getReader();
    const chunks = [];
    let total = 0;
    while (total < HLS_AD.headBytes) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value || !value.length) continue;
      const take = Math.min(value.length, HLS_AD.headBytes - total);
      chunks.push(Buffer.from(value.buffer, value.byteOffset, take));
      total += take;
    }
    try { await reader.cancel(); } catch (e) {}
    return Buffer.concat(chunks, total);
  } finally {
    clearTimeout(timer);
  }
}

async function mapLimit(items, limit, fn) {
  let next = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length) {
      const i = next++;
      await fn(items[i], i);
    }
  });
  await Promise.all(workers);
}

/* ---------- 播放分片缓存 + 缓存内广告探针 ---------- */
function absUrl(base, u) {
  try { return new URL(u, base).href; } catch (e) { return ""; }
}

function plKey(r) { return `${r.from}-${r.to}`; }
function mergeRanges(list) {
  const sorted = list.slice().sort((a, b) => a.start - b.start);
  const out = [];
  for (const r of sorted) {
    const last = out[out.length - 1];
    if (last && r.start <= last.end + 0.05) {
      last.end = Math.max(last.end, r.end);
      last.to = Math.max(last.to || 0, r.to || 0);
    } else out.push({ start: r.start, end: r.end, from: r.from, to: r.to });
  }
  return out;
}

function parentOf(src) {
  const parents = SEG_PARENT.get(src);
  return parents && parents.size ? [...parents][0] : "";
}

function registerPlaylist(src, text, segs) {
  const abs = segs.map((s) => ({ i: s.i, start: s.start, dur: s.dur, url: absUrl(src, s.url) })).filter((s) => s.url);
  if (/#EXT-X-STREAM-INF/i.test(text)) {
    MASTER_CHILDREN.set(src, new Set(abs.map((s) => s.url)));
    abs.forEach((s) => {
      if (!SEG_PARENT.has(s.url)) SEG_PARENT.set(s.url, new Set());
      SEG_PARENT.get(s.url).add(src);
    });
    return;
  }
  if (!abs.length || !/#EXT-X-ENDLIST/i.test(text)) return;
  const hash = hashText(text);
  let pl = PLAYLISTS.get(src);
  if (!pl) {
    const saved = AD_MAP[hash];
    const ranges = saved && Array.isArray(saved.ranges) ? saved.ranges.filter((r) => r && Number.isFinite(r.start) && Number.isFinite(r.end) && r.end > r.start) : [];
    pl = {
      src, hash, segs: abs, probes: new Array(abs.length).fill(null),
      adRanges: ranges,
      lastAt: Date.now()
    };
    PLAYLISTS.set(src, pl);
  } else {
    pl.hash = hash;
    pl.segs = abs;
    if (pl.probes.length !== abs.length) pl.probes = new Array(abs.length).fill(null);
    pl.lastAt = Date.now();
  }
  abs.forEach((s, i) => SEG_INDEX.set(s.url, { pl, idx: i }));
  /* 已下发的清单不再重复扫整集；只保留最近 24 集，避免内存膨胀 */
  if (PLAYLISTS.size > 24) {
    for (const [k, p] of PLAYLISTS) {
      if (p === ACTIVE_PL) continue;
      PLAYLISTS.delete(k);
      p.segs.forEach((s) => { const e = SEG_INDEX.get(s.url); if (e && e.pl === p) SEG_INDEX.delete(s.url); });
      break;
    }
  }
}

function noteSegment(url, buf) {
  const ent = SEG_INDEX.get(url);
  if (!ent) return;
  const pl = ent.pl, idx = ent.idx, seg = pl.segs[idx];
  if (!seg) return;
  const m = probeSegmentHead(buf);
  pl.probes[idx] = { i: idx, start: seg.start, dur: seg.dur, pts: m.pts, sps: m.sps };
  pl.lastAt = Date.now();
  ACTIVE_PL = pl;
  const runs = findAdRuns(pl.probes);
  if (!runs.length) return;
  const old = new Set(pl.adRanges.map(plKey));
  let added = false;
  runs.forEach((r) => {
    if (!old.has(plKey(r))) { pl.adRanges.push({ start: r.start, end: r.end, from: r.from, to: r.to }); added = true; }
  });
  if (!added) return;
  pl.adRanges = mergeRanges(pl.adRanges);
  if (pl.hash) {
    AD_MAP[pl.hash] = { src: pl.src, ranges: pl.adRanges, updated: Date.now() };
    saveAdMap();
  }
  console.error(`[appletv] 缓存内识别广告 ${pl.src} ${runs.map((r) => r.start.toFixed(1) + "-" + r.end.toFixed(1) + "s").join(",")}`);
}

function segCacheGet(url) {
  const item = SEG_CACHE.map.get(url);
  if (!item) return null;
  if (Date.now() - item.at > 30 * 60 * 1000) { SEG_CACHE.map.delete(url); SEG_CACHE.bytes -= item.buf.length; return null; }
  SEG_CACHE.map.delete(url); SEG_CACHE.map.set(url, item);   // LRU
  return item;
}

function segCachePut(url, item) {
  const old = SEG_CACHE.map.get(url);
  if (old) SEG_CACHE.bytes -= old.buf.length;
  SEG_CACHE.map.delete(url);
  SEG_CACHE.map.set(url, item);
  SEG_CACHE.bytes += item.buf.length;
  while (SEG_CACHE.map.size > SEG_CACHE.maxSegs || SEG_CACHE.bytes > SEG_CACHE.maxBytes) {
    const k = SEG_CACHE.map.keys().next().value;
    const v = SEG_CACHE.map.get(k);
    SEG_CACHE.map.delete(k);
    SEG_CACHE.bytes -= v.buf.length;
  }
}

async function loadSegment(url) {
  const hit = segCacheGet(url);
  if (hit) return hit;
  if (SEG_CACHE.pending.has(url)) return SEG_CACHE.pending.get(url);
  const task = (async () => {
    const r = await request(url, { referer: REF_HOME });
    if (!r.ok && r.status !== 206) throw new Error("上游分片 HTTP " + r.status);
    const buf = Buffer.from(await r.arrayBuffer());
    const item = {
      buf,
      type: r.headers.get("content-type") || (/\.ts(\?|$)/i.test(url) ? "video/mp2t" : "application/octet-stream"),
      at: Date.now()
    };
    segCachePut(url, item);
    noteSegment(url, buf);
    return item;
  })().finally(() => SEG_CACHE.pending.delete(url));
  SEG_CACHE.pending.set(url, task);
  return task;
}

function parseRange(h, len) {
  const m = /^bytes=(\d*)-(\d*)$/i.exec(String(h || "").trim());
  if (!m) return null;
  let start = m[1] === "" ? null : Number(m[1]);
  let end = m[2] === "" ? null : Number(m[2]);
  if (start == null) { start = Math.max(0, len - (end || 0)); end = len - 1; }
  else if (end == null || end >= len) end = len - 1;
  if (!Number.isFinite(start) || !Number.isFinite(end) || start < 0 || start > end || start >= len) return null;
  return { start, end };
}

function sendSegment(req, res, item) {
  const range = parseRange(req.headers.range, item.buf.length);
  const body = range ? item.buf.subarray(range.start, range.end + 1) : item.buf;
  const h = {
    "Content-Type": item.type,
    "Content-Length": body.length,
    "Accept-Ranges": "bytes",
    "Cache-Control": "private, max-age=600",
    "Access-Control-Allow-Origin": "*"
  };
  if (range) h["Content-Range"] = `bytes ${range.start}-${range.end}/${item.buf.length}`;
  res.writeHead(range ? 206 : 200, h);
  res.end(body);
}

function adRangesFor(src) {
  const all = [];
  const collect = (pl) => { if (pl) all.push(...pl.adRanges); };
  collect(PLAYLISTS.get(src));
  const children = MASTER_CHILDREN.get(src);
  if (children) children.forEach((child) => collect(PLAYLISTS.get(child)));
  if (!all.length && ACTIVE_PL) collect(ACTIVE_PL);
  return mergeRanges(all);
}

function isFiltered(src) {
  if (FILTERED.has(src)) return true;
  const children = MASTER_CHILDREN.get(src);
  if (children) return [...children].some((child) => FILTERED.has(child));
  return false;
}

/*
 * 抽样探针 + 命中附近补扫：
 * 硬插广告通常连续 5~6 个 4 秒分片，先每 2/3 片抽一个，命中 SPS 变化后再补扫周边。
 * 这样 700 片约 3~5 秒，2000 片约 8~12 秒；结果按 m3u8 地址缓存 6 小时。
 */
async function scanAdCuts(src, text, segs) {
  const n = segs.length;
  const step = n >= 1200 ? 3 : 2;
  const probes = new Array(n).fill(null);
  const sampleAt = [];
  for (let i = 0; i < n; i += step) sampleAt.push(i);

  const readOne = async (i) => {
    if (probes[i]) return;
    const p = { i, start: segs[i].start, dur: segs[i].dur, pts: null, sps: null };
    try {
      Object.assign(p, probeSegmentHead(await readSegmentHead(new URL(segs[i].url, src).href)));
    } catch (e) {
      p.err = e && e.message || String(e);
    }
    probes[i] = p;
  };

  await mapLimit(sampleAt, HLS_AD.concurrency, readOne);
  const freq = {};
  sampleAt.forEach((i) => { const p = probes[i]; if (p && p.sps && Number.isFinite(p.pts)) freq[p.sps] = (freq[p.sps] || 0) + 1; });
  const base = Object.entries(freq).sort((a, b) => b[1] - a[1])[0];
  if (!base || base[1] < 3) return { cuts: new Set(), ranges: [], base: null };

  const hits = sampleAt.filter((i) => probes[i] && probes[i].sps && probes[i].sps !== base[0] && Number.isFinite(probes[i].pts));
  if (!hits.length) return { cuts: new Set(), ranges: [], base: base[0] };

  const ranges = [];
  hits.forEach((i) => {
    const from = Math.max(0, i - step - 8);
    const to = Math.min(n - 1, i + step + 8);
    if (!ranges.length || from > ranges[ranges.length - 1][1] + 1) ranges.push([from, to]);
    else ranges[ranges.length - 1][1] = Math.max(ranges[ranges.length - 1][1], to);
  });
  const refine = [];
  ranges.forEach(([a, b]) => { for (let i = a; i <= b; i++) refine.push(i); });
  await mapLimit(refine, HLS_AD.concurrency, readOne);

  const runs = findAdRuns(probes);
  const cuts = new Set();
  runs.forEach((r) => { for (let i = r.from; i <= r.to; i++) cuts.add(i); });
  return { cuts, ranges: runs, base: base[0] };
}

async function getAdCuts(src, text, segs) {
  const hash = hashText(text);
  const now = Date.now();
  const hit = HLS_AD.cache.get(src);
  if (hit && hit.hash === hash && hit.exp > now) return hit.cuts;
  if (HLS_AD.pending.has(src)) return HLS_AD.pending.get(src);

  const task = (async () => {
    if (!segs.length || !/#EXT-X-ENDLIST/i.test(text)) return new Set();
    const timeout = new Promise((resolve) => setTimeout(() => resolve({ timeout: true }), HLS_AD.scanTimeout));
    const scan = scanAdCuts(src, text, segs).catch((e) => ({ error: e && e.message || String(e) }));
    const res = await Promise.race([scan, timeout]);
    if (res.timeout || res.error) {
      const msg = res.timeout ? "扫描超时" : res.error;
      console.error("[appletv] 去广告扫描失败：" + msg + " " + src);
      HLS_AD.cache.set(src, { hash, cuts: new Set(), exp: Date.now() + HLS_AD.failTtl, failed: true });
      return new Set();
    }
    HLS_AD.cache.set(src, { hash, cuts: res.cuts, exp: Date.now() + HLS_AD.ttl });
    if (res.cuts.size) {
      const ranges = (res.ranges || []).map((r) => `${r.start.toFixed(1)}-${r.end.toFixed(1)}s`).join(",");
      console.error(`[appletv] 去广告 ${src} 跳过 ${res.cuts.size} 个分片 (${ranges})`);
    }
    return res.cuts;
  })().finally(() => HLS_AD.pending.delete(src));

  HLS_AD.pending.set(src, task);
  return task;
}

function rewritePlaylist(text, base, skip, fresh) {
  const lines = text.split(/\r?\n/);
  const out = [];
  const pending = [];
  let idx = -1;
  let dropped = false;
  const ref = (u) => {
    const abs = new URL(u, base).href;
    const kind = /\.m3u8(\?|$)/i.test(abs) ? "hls" : "seg";
    return proxy(kind, abs) + (fresh && kind === "hls" ? "&fresh=1" : "");
  };
  for (const line of lines) {
    const t = line.trim();
    if (!t) { if (pending.length) pending.push(line); else out.push(line); continue; }
    if (/^#EXTINF:/i.test(t)) { pending.push(line); continue; }
    if (t.startsWith("#")) {
      const mapped = line.replace(/URI="([^"]+)"/g, (m, u) => 'URI="' + ref(u) + '"');
      if (pending.length) pending.push(mapped);
      else out.push(mapped);
      continue;
    }
    idx++;
    if (skip && skip.has(idx)) { pending.length = 0; dropped = true; continue; }
    if (dropped) {
      if (out[out.length - 1] !== "#EXT-X-DISCONTINUITY") out.push("#EXT-X-DISCONTINUITY");
      dropped = false;
    }
    for (const p of pending) out.push(p);
    pending.length = 0;
    out.push(ref(t));
  }
  for (const p of pending) out.push(p);
  return out.join("\n");
}

function sendJson(res, obj, code) {
  const body = Buffer.from(JSON.stringify(obj), "utf8");
  res.writeHead(code || 200, {
    "Content-Type": "application/json; charset=utf-8",
    "Content-Length": body.length,
    "Cache-Control": "no-store",
    "Access-Control-Allow-Origin": "*"
  });
  res.end(body);
}

async function handleHls(u, req, res) {
  const src = safeUrl(unb64u(u.searchParams.get("u")));
  if (!src) return sendJson(res, { ok: false, error: "bad url" }, 400);
  const r = await request(src, { referer: REF_HOME });
  if (!r.ok) throw new Error("上游清单 HTTP " + r.status);
  const text = await r.text();
  const segs = parsePlaylistSegments(text);
  registerPlaylist(src, text, segs);
  /* 首次播放立即下发；已落盘的广告区间只在 fresh=1 时直接删片，续播保留原时间轴 */
  let skip = null;
  if (u.searchParams.get("fresh") === "1" && segs.length >= 10 && /#EXT-X-ENDLIST/i.test(text)) {
    const saved = AD_MAP[hashText(text)];
    if (saved && Array.isArray(saved.ranges) && saved.ranges.length) {
      skip = new Set();
      saved.ranges.forEach((rg) => {
        const from = Number(rg.from), to = Number(rg.to);
        if (Number.isInteger(from) && Number.isInteger(to) && from >= 0 && to >= from) {
          for (let i = from; i <= to; i++) skip.add(i);
        }
      });
    }
  }
  if (skip && skip.size) FILTERED.add(src); else FILTERED.delete(src);
  const out = rewritePlaylist(text, src, skip, u.searchParams.get("fresh") === "1");
  const body = Buffer.from(out, "utf8");
  res.writeHead(200, {
    "Content-Type": "application/vnd.apple.mpegurl; charset=utf-8",
    "Content-Length": body.length,
    "Cache-Control": "no-cache",
    "Access-Control-Allow-Origin": "*"
  });
  res.end(body);
}

async function handleSeg(u, req, res) {
  const src = safeUrl(unb64u(u.searchParams.get("u")));
  if (!src) return sendJson(res, { ok: false, error: "bad url" }, 400);
  const item = await loadSegment(src);
  sendSegment(req, res, item);
}

async function handleImg(u, req, res) {
  const src = safeUrl(unb64u(u.searchParams.get("u")));
  if (!src) return sendJson(res, { ok: false, error: "bad url" }, 400);
  const r = await request(src, { referer: REF_HOME });
  if (!r.ok) throw new Error("上游图片 HTTP " + r.status);
  const buf = Buffer.from(await r.arrayBuffer());
  res.writeHead(200, {
    "Content-Type": r.headers.get("content-type") || "image/jpeg",
    "Content-Length": buf.length,
    "Cache-Control": "public, max-age=86400",
    "Access-Control-Allow-Origin": "*"
  });
  res.end(buf);
}

/* ---------------- 入口 ---------------- */
async function handleAppletv(u, req, res) {
  const p = u.pathname;
  if (!p.startsWith("/json/appletv/")) return false;
  try {
    if (p === "/json/appletv/home") {
      const home = await buildHome();
      return sendJson(res, Object.assign({ ok: true }, home)), true;
    }
    if (p === "/json/appletv/prefetch") {
      return sendJson(res, { ok: true, data: prefetchStatus() }), true;
    }
    if (p === "/json/appletv/search") {
      const q = String(u.searchParams.get("q") || "").trim().slice(0, 40);
      if (!q) return sendJson(res, { ok: true, data: { q: "", items: [] } }), true;
      PREFETCH.pauseUntil = Date.now() + 6000;   // 用户搜索优先，预热先让路
      const items = await loadSearch(q);
      return sendJson(res, { ok: true, data: { q, items } }), true;
    }
    if (p === "/json/appletv/detail") {
      const id = String(u.searchParams.get("id") || "").replace(/\D/g, "");
      if (!id) return sendJson(res, { ok: false, error: "缺少 id" }, 400), true;
      PREFETCH.pauseUntil = Date.now() + 3000;
      const det = await loadDetail(id);
      return sendJson(res, { ok: true, data: det }), true;
    }
    if (p === "/json/appletv/hls") { await handleHls(u, req, res); return true; }
    if (p === "/json/appletv/admap") {
      const src = safeUrl(unb64u(u.searchParams.get("u") || ""));
      return sendJson(res, {
        ok: true,
        data: {
          source: src || (ACTIVE_PL && ACTIVE_PL.src) || "",
          ranges: adRangesFor(src),
          filtered: isFiltered(src),
          cached: SEG_CACHE.map.size,
          probes: ACTIVE_PL ? ACTIVE_PL.probes.filter(Boolean).length : 0
        }
      }), true;
    }
    if (p === "/json/appletv/seg") { await handleSeg(u, req, res); return true; }
    if (p === "/json/appletv/img") { await handleImg(u, req, res); return true; }
    return sendJson(res, { ok: false, error: "未知接口" }, 404), true;
  } catch (e) {
    console.error("[appletv] " + p + " " + (e && e.message || e));
    if (res.headersSent) { try { res.end(); } catch (err) {} return true; }
    sendJson(res, { ok: false, error: String(e && e.message || e) }, 502);
    return true;
  }
}

module.exports = { handleAppletv, __test: { parsePlaylistSegments, rewritePlaylist, scanAdCuts } };
