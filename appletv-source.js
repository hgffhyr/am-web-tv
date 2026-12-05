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
       GET /json/appletv/hls?u=<base64url>         清单（自动重写分片地址）
       GET /json/appletv/seg?u=<base64url>         分片/密钥（透传 Range）
       GET /json/appletv/img?u=<base64url>         海报（旧源自动 Referer）
   ========================================================================= */
"use strict";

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

function rewritePlaylist(text, base) {
  return text.split(/\r?\n/).map((line) => {
    const t = line.trim();
    if (!t) return line;
    if (t.startsWith("#")) {
      return line.replace(/URI="([^"]+)"/g, (m, u) => 'URI="' + proxy("seg", new URL(u, base).href) + '"');
    }
    const abs = new URL(t, base).href;
    return proxy(/\.m3u8(\?|$)/i.test(abs) ? "hls" : "seg", abs);
  }).join("\n");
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
  const out = rewritePlaylist(text, src);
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
  const headers = {};
  if (req.headers.range) headers.Range = req.headers.range;
  const r = await request(src, { referer: REF_HOME, headers });
  if (!r.ok && r.status !== 206) throw new Error("上游分片 HTTP " + r.status);
  const buf = Buffer.from(await r.arrayBuffer());
  const h = {
    "Content-Type": r.headers.get("content-type") || (/\.ts(\?|$)/i.test(src) ? "video/mp2t" : "application/octet-stream"),
    "Content-Length": buf.length,
    "Accept-Ranges": "bytes",
    "Cache-Control": "public, max-age=604800",
    "Access-Control-Allow-Origin": "*"
  };
  const cr = r.headers.get("content-range");
  if (cr) h["Content-Range"] = cr;
  res.writeHead(r.status === 206 ? 206 : 200, h);
  res.end(buf);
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

module.exports = { handleAppletv };
