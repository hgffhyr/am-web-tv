/**
 * AM for TV · Web  —— 本地后端
 * 零依赖 Node 服务：静态站点 + Apple Music 数据代理 + 封面取色代理
 *
 * 数据源策略（按优先级）：
 *   1) 官方 Apple Music API  https://api.music.apple.com/v1
 *      需要 MusicKit 私钥签出的 Developer Token(JWT)，放进环境变量 AM_TOKEN 即自动启用。
 *      Charts:   GET /v1/catalog/{storefront}/charts?types=albums,songs,playlists
 *      Search:   GET /v1/catalog/{storefront}/search?term=x&types=albums
 *      Album:    GET /v1/catalog/{storefront}/albums/{id}?include=tracks
 *   2) 未配置 token 时退化为 Apple 公开接口（字段同构，无需鉴权）：
 *      榜单  https://rss.applemarketingtools.com/api/v2/{sf}/music/most-played/{n}/albums.json
 *      检索  https://itunes.apple.com/search?term=&entity=album
 *      专辑曲目 https://itunes.apple.com/lookup?id=&entity=song
 *
 * 启动： node server.js   →  http://127.0.0.1:8787
 */
const http = require("http");
const https = require("https");
const fs = require("fs");
const os = require("os");
const path = require("path");
const crypto = require("crypto");
const { URL } = require("url");

const PORT = Number(process.env.AM_PORT || 8787);
let TOKEN = process.env.AM_TOKEN || "";            // 官方 API 的 Developer Token
const SF = process.env.AM_STOREFRONT || "cn";      // cn / tw / us / hk
const SRC = process.env.AM_SRC || "nm";            // nm = 网易云数据，apple = Apple Music
const ROOT = path.join(__dirname, "public");
const TOKEN_FILE = path.join(__dirname, ".token");

/* 手机整理：主屏幕排列存这里，电视轮询拿同一份 */
const LAYOUT_FILE = path.join(__dirname, "layout.json");
function readLayout() {
  try { return JSON.parse(fs.readFileSync(LAYOUT_FILE, "utf8")); } catch (e) { return null; }
}
let qrLib = null;
try { qrLib = require(path.join(__dirname, "netease", "node_modules", "qrcode")); } catch (e) {}

/* ================= 手机控制台（做法参考 aerial-tv 的 token-in-URL） =================
   1) 8 位 token 放在 URL 路径里，猜不到就进不来，不用建账号也不用换发
   2) token 持久化，手机收藏的地址重启后仍然有效
   3) 状态全量下发 /api/state，写操作都是窄接口，改完立刻广播
*/
const DATA_DIR = path.join(__dirname, "data");
const UPLOAD_DIR = path.join(DATA_DIR, "uploads");
const SETTINGS_FILE = path.join(DATA_DIR, "settings.json");
const PHONE_TOKEN_FILE = path.join(DATA_DIR, "phone-token");
try { fs.mkdirSync(UPLOAD_DIR, { recursive: true }); } catch (e) {}

const DEFAULTS = {
  cols: 5, rows: 1, gap: 34, scale: 1,      // 网格：每排 4/5/6、底板 1/2 排、间距、缩放
  clockBig: false, clockBottom: false, names: true,
  focusStyle: "ring", sound: true,
  saverSec: 60, saverSource: "photos",       // 屏保：0关闭/30/60/180，aerial/photos/clock
  wallMode: "builtin", wallSrc: "/wall.png",
  wallColor: "#0a1420", wallDim: 0.18, wallDrift: true
};
let SETTINGS = Object.assign({}, DEFAULTS);
try { Object.assign(SETTINGS, JSON.parse(fs.readFileSync(SETTINGS_FILE, "utf8"))); } catch (e) {}

function saveSettings() {
  try {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    fs.writeFileSync(SETTINGS_FILE, JSON.stringify(SETTINGS, null, 2), "utf8");
  } catch (e) {}
}

/** 只接受认识的字段，并且把值夹进合法区间，避免手机端传脏数据把电视搞白屏 */
function pickSettings(b) {
  const o = {}, has = k => Object.prototype.hasOwnProperty.call(b, k);
  const clampI = (v, lo, hi, d) => { const n = parseInt(v, 10); return Number.isFinite(n) ? Math.max(lo, Math.min(hi, n)) : d; };
  const clampF = (v, lo, hi, d) => { const n = Number(v); return Number.isFinite(n) ? Math.max(lo, Math.min(hi, n)) : d; };
  if (has("cols")) o.cols = clampI(b.cols, 4, 6, SETTINGS.cols);
  if (has("rows")) o.rows = clampI(b.rows, 1, 2, SETTINGS.rows);
  if (has("gap")) o.gap = clampI(b.gap, 16, 72, SETTINGS.gap);
  if (has("scale")) o.scale = clampF(b.scale, 0.8, 1.2, SETTINGS.scale);
  if (has("clockBig")) o.clockBig = !!b.clockBig;
  if (has("clockBottom")) o.clockBottom = !!b.clockBottom;
  if (has("names")) o.names = !!b.names;
  if (has("sound")) o.sound = !!b.sound;
  if (has("focusStyle")) o.focusStyle = ["ring", "glass", "soft"].indexOf(b.focusStyle) >= 0 ? b.focusStyle : SETTINGS.focusStyle;
  if (has("saverSec")) o.saverSec = [0, 30, 60, 180].indexOf(Number(b.saverSec)) >= 0 ? Number(b.saverSec) : SETTINGS.saverSec;
  if (has("saverSource")) o.saverSource = ["aerial", "photos", "clock"].indexOf(b.saverSource) >= 0 ? b.saverSource : SETTINGS.saverSource;
  if (has("wallMode")) o.wallMode = ["builtin", "jpg", "url", "video", "color"].indexOf(b.wallMode) >= 0 ? b.wallMode : SETTINGS.wallMode;
  if (has("wallSrc")) o.wallSrc = String(b.wallSrc || "").slice(0, 600);
  if (has("wallColor")) o.wallColor = /^#[0-9a-fA-F]{6}$/.test(String(b.wallColor)) ? String(b.wallColor) : SETTINGS.wallColor;
  if (has("wallDim")) o.wallDim = clampF(b.wallDim, 0, 0.85, SETTINGS.wallDim);
  if (has("wallDrift")) o.wallDrift = !!b.wallDrift;
  return o;
}

/** 可用壁纸：public/walls 里的内置图 + 根目录 wall.png + 手机传上来的 */
function wallCatalog() {
  const out = [];
  const seen = new Set();
  const push = (src, name, own) => {
    if (!src || seen.has(src)) return;
    seen.add(src);
    out.push({ src, name, own: !!own, video: /\.mp4$/i.test(src) });
  };
  try {
    for (const f of fs.readdirSync(path.join(ROOT, "walls")).sort()) {
      if (!/\.(jpe?g|png|webp|mp4)$/i.test(f)) continue;
      const label = f.replace(/\.[^.]+$/, "").replace(/^aerial-?/, "Aerial ");
      push("/walls/" + encodeURIComponent(f), label, false);
    }
  } catch (e) {}
  push("/wall.png", "默认航拍", false);
  try {
    for (const f of fs.readdirSync(UPLOAD_DIR).sort()) {
      if (!/\.(jpe?g|png|webp|mp4)$/i.test(f)) continue;
      push("/u/" + encodeURIComponent(f), "我的壁纸", true);
    }
  } catch (e) {}
  return out;
}

/* ---- 手机页 token：8 位，去掉了 0/o/1/l/i 这些容易看错的字符 ---- */
function loadPhoneToken() {
  let t = "";
  try { t = fs.readFileSync(PHONE_TOKEN_FILE, "utf8").trim(); } catch (e) {}
  if (!/^[a-z2-9]{8}$/.test(t)) {
    const abc = "abcdefghjkmnpqrstuvwxyz23456789";
    t = "";
    for (let i = 0; i < 8; i++) t += abc[crypto.randomInt(abc.length)];
    try {
      fs.mkdirSync(DATA_DIR, { recursive: true });
      fs.writeFileSync(PHONE_TOKEN_FILE, t, "utf8");
    } catch (e) {}
  }
  return t;
}
const PHONE_TOKEN = loadPhoneToken();
const PHONE_PREFIX = "/r/" + PHONE_TOKEN;
function phoneUrl() { return "http://" + lanAddress() + ":" + PORT + PHONE_PREFIX + "/"; }

/* ---- 变更广播：电视端和手机端都订阅同一条 SSE ---- */
const sseClients = new Set();
function stateObject() {
  return {
    v: Date.now(),
    settings: SETTINGS,
    layout: readLayout() || { v: 0, order: [], hidden: [], renames: {} },
    walls: wallCatalog(),
    lan: lanAddress(),
    port: PORT,
    phone: PHONE_PREFIX + "/"
  };
}
function broadcast() {
  const payload = "data: " + JSON.stringify(stateObject()) + "\n\n";
  for (const c of sseClients) {
    try { c.write(payload); } catch (e) { sseClients.delete(c); }
  }
}
function openSSE(res) {
  res.writeHead(200, {
    "content-type": "text/event-stream; charset=utf-8",
    "cache-control": "no-store",
    "connection": "keep-alive",
    "x-accel-buffering": "no"
  });
  res.write("retry: 2000\n\n");
  try { res.write("data: " + JSON.stringify(stateObject()) + "\n\n"); } catch (e) {}
  sseClients.add(res);
  const ping = setInterval(() => { try { res.write(": ping\n\n"); } catch (e) {} }, 25000);
  res.on("close", () => { clearInterval(ping); sseClients.delete(res); });
}

/** 上传原始字节（手机端直接把 File 塞进 body，省掉 multipart 解析） */
function readRaw(req, limit) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on("data", c => {
      size += c.length;
      if (size > limit) { reject(new Error("too large")); try { req.destroy(); } catch (e) {} return; }
      chunks.push(c);
    });
    req.on("end", () => resolve(Buffer.concat(chunks)));
    req.on("error", reject);
  });
}


// 上次输入的 token 直接复用，省得每次重启都贴
if (!TOKEN && fs.existsSync(TOKEN_FILE)) {
  try { TOKEN = fs.readFileSync(TOKEN_FILE, "utf8").trim(); } catch (e) {}
}

/* 局域网扫码登录会话：{ at, state: 'waiting'|'done'|'error', userToken } */
const authSessions = new Map();

/* 局域网地址：避开代理隧道和虚拟网卡，否则二维码给出的地址手机根本连不上
   —— aerial-tv 在这上面踩过坑（Clash 的 198.18.0.0/15 fake-ip），这里一并处理 */
const VIRTUAL_IF = /(vmware|virtualbox|vethernet|hyper-v|wsl|docker|tailscale|zerotier|tap|tun|npcap|loopback|bluetooth|clash|mihomo)/i;
function ipScore(ip) {
  const p = ip.split(".").map(Number);
  if (p.length !== 4 || p.some(n => !Number.isFinite(n))) return -1;
  if (p[0] === 127) return -1;                          // 回环
  if (p[0] === 169 && p[1] === 254) return -1;          // 链路本地
  if (p[0] === 198 && (p[1] === 18 || p[1] === 19)) return -1;  // 代理 fake-ip 段
  if (p[0] === 192 && p[1] === 168) return 4;           // 家用路由最常见
  if (p[0] === 10) return 3;
  if (p[0] === 172 && p[1] >= 16 && p[1] <= 31) return 2;
  if (p[0] === 100 && p[1] >= 64 && p[1] <= 127) return 1;      // 运营商级 NAT
  return 0;                                             // 公网地址，凑合能用
}
function lanAddress() {
  const nets = os.networkInterfaces();
  let best = null, bestScore = -1;
  for (const name of Object.keys(nets)) {
    if (VIRTUAL_IF.test(name)) continue;
    for (const ni of nets[name] || []) {
      if (!(ni.family === "IPv4" || ni.family === 4)) continue;
      if (ni.internal) continue;
      const s = ipScore(ni.address);
      if (s > bestScore) { bestScore = s; best = ni.address; }
    }
  }
  if (best) return best;
  // 全被过滤掉了，退一步：任何非回环 IPv4
  for (const name of Object.keys(nets)) {
    for (const ni of nets[name] || []) {
      if ((ni.family === "IPv4" || ni.family === 4) && !ni.internal) return ni.address;
    }
  }
  return "127.0.0.1";
}

const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/124 Safari/537.36";
const cache = new Map();                            // url -> {at, body}

async function getJSON(url, ttl = 10 * 60 * 1000, extraHeaders) {
  const hit = cache.get(url);
  if (hit && Date.now() - hit.at < ttl) return hit.body;
  const res = await fetch(url, { headers: Object.assign({ "user-agent": UA, accept: "application/json" }, extraHeaders || {}) });
  if (!res.ok) throw new Error("HTTP " + res.status + " " + url);
  const body = await res.json();
  cache.set(url, { at: Date.now(), body });
  return body;
}

/* ---------------- 归一化：统一成 Apple Music API 的 album/song 资源形状 ---------------- */
function normAlbum(a, i) {
  const art = (a.artworkUrl100 || a.artwork?.url || "").replace(/\{w\}x\{h\}/, "1000x1000").replace(/\/\d+x\d+bb\.jpg$/, "/1000x1000bb.jpg");
  return {
    id: String(a.id || a.collectionId || a.adamId || "a" + i),
    type: "albums",
    attributes: {
      name: a.collectionName || a.name || a.albumName || "",
      artistName: a.artistName || "",
      artwork: { url: art, width: 1000, height: 1000 },
      releaseDate: a.releaseDate || "",
      genreNames: a.primaryGenreName ? [a.primaryGenreName] : (a.genreNames || []),
      trackCount: a.trackCount || 0,
      copyright: a.copyright || ""
    }
  };
}
function normSong(s) {
  return {
    id: String(s.trackId || s.id || ""),
    type: "songs",
    attributes: {
      name: s.trackName || s.name || "",
      artistName: s.artistName || "",
      albumName: s.collectionName || "",
      artwork: { url: (s.artworkUrl100 || "").replace(/\/\d+x\d+bb\.jpg$/, "/1000x1000bb.jpg") },
      durationInMillis: s.trackTimeMillis || 0,
      previewUrl: s.previewUrl || ""
    }
  };
}

/* ================= 网易云数据层 ================= */
const NM_BASE = process.env.NM_BASE || "http://127.0.0.1:3000";
const NM_COOKIE_FILE = path.join(__dirname, ".nm-cookie");
let NM_COOKIE = "";
try { if (fs.existsSync(NM_COOKIE_FILE)) NM_COOKIE = fs.readFileSync(NM_COOKIE_FILE, "utf8").trim(); } catch (e) {}

/* 网易返回的 cookie 里混着 Set-Cookie 属性，得只留 name=value，否则请求被判风控 */
function cleanCookie(raw) {
  const out = new Map();
  String(raw || "").split(";").forEach(p => {
    const i = p.indexOf("=");
    if (i < 0) return;
    const k = p.slice(0, i).trim();
    const v = p.slice(i + 1).trim();
    if (!k || /^(Max-Age|Expires|Path|Domain|HttpOnly|Secure|SameSite|Version|Comment)$/i.test(k)) return;
    out.set(k, v);
  });
  return Array.from(out).map(([k, v]) => k + "=" + v).join("; ");
}

async function nm(p, params = {}, ttl = 60 * 1000) {
  const q = new URLSearchParams();
  Object.keys(params).forEach(k => { if (params[k] !== undefined && params[k] !== "") q.set(k, params[k]); });
  if (NM_COOKIE) q.set("cookie", NM_COOKIE);
  // 时间戳绕过服务端缓存，登录态切换后立刻生效
  q.set("timestamp", Date.now());
  const body = await getJSON(`${NM_BASE}${p}?${q}`, ttl);
  if (body && body.code && body.code !== 200) {
    const e = new Error(body.message || body.msg || "netease " + body.code);
    e.code = body.code;
    throw e;
  }
  return body;
}

const nmPic = u => (u || "").replace(/^http:/, "https:");

function nmCard(id, name, artist, pic, sub) {
  return {
    id,
    type: "albums",
    attributes: {
      name,
      artistName: artist || "",
      artwork: { url: nmPic(pic), width: 1000, height: 1000 },
      genreNames: sub ? [sub] : []
    }
  };
}

function nmSongCard(s0, i) {
  // /personalized/newsong 这类接口把歌曲塞在 song 字段里
  const s = s0.song || s0;
  const artists = (s.ar || s.artists || s0.artists || []).map(a => a.name).join(" / ");
  const al = s.al || s.album || s0.album || {};
  return {
    id: String(s.id || "s" + i),
    type: "songs",
    attributes: {
      name: s.name || "",
      artistName: artists,
      albumName: al.name || "",
      artwork: { url: nmPic(al.picUrl || s0.picUrl || "") },
      durationInMillis: s.dt || s.duration || 0
    }
  };
}

/* 首页：推荐歌单 / 新歌 / 榜单 / 我的歌单 / 每日推荐 */
async function nmHome() {
  let uid = 0;
  if (NM_COOKIE) {
    try { const acc = await nm("/user/account", {}, 30 * 1000); uid = (acc.profile || {}).userId || (acc.account || {}).id || 0; } catch (e) {}
  }
  const jobs = [
    nm("/personalized", { limit: 12 }).catch(() => ({})),
    nm("/personalized/newsong", { limit: 12 }).catch(() => ({})),
    nm("/toplist/detail").catch(() => ({})),
    uid ? nm("/user/playlist", { uid, limit: 12 }).catch(() => ({})) : Promise.resolve({}),
    NM_COOKIE ? nm("/recommend/songs").catch(() => ({})) : Promise.resolve({})
  ];
  const [rec, fresh, tops, mine, daily] = await Promise.all(jobs);

  const shelves = [];
  const recItems = (rec.result || []).map(p => nmCard("pl:" + p.id, p.name, "", p.picUrl, (p.playCount ? Math.round(p.playCount / 10000) + " 万次播放" : "")));
  if (recItems.length) shelves.push({ id: "rec", title: "推荐歌单", note: "根据你的口味", style: "poster", items: recItems });

  const freshRows = (fresh.result || []).map(nmSongCard);
  if (freshRows.length) shelves.push({ id: "fresh", title: "新歌速递", note: "刚刚上架", style: "list", items: freshRows });

  const topItems = (tops.list || []).slice(0, 12).map(t => nmCard("pl:" + t.id, t.name, t.updateFrequency || "", t.coverImgUrl, ""));
  if (topItems.length) shelves.push({ id: "top", title: "官方榜单", note: "飙升 · 热歌 · 新歌", style: "poster", items: topItems });

  const mineItems = ((mine.playlist || []).filter(p => p.id)).slice(0, 12)
    .map(p => nmCard("pl:" + p.id, p.name, String(p.trackCount) + " 首", p.coverImgUrl, ""));
  if (mineItems.length) shelves.push({ id: "mine", title: "我的歌单", note: "你的资料库", style: "poster", items: mineItems });

  const dailyRows = ((daily.data || {}).dailySongs || []).map(nmSongCard);
  if (dailyRows.length) shelves.push({ id: "daily", title: "每日推荐", note: "今天适合听这些", style: "list", items: dailyRows });

  return { storefront: "cn", source: "netease", loggedIn: !!NM_COOKIE, shelves };
}

async function nmSearch(term, limit = 20) {
  const d = await nm("/search", { keywords: term, limit, type: 10 }, 0).catch(() => nm("/cloudsearch", { keywords: term, limit, type: 1 }, 0));
  const songs = ((d.result || {}).songs || []).map(nmSongCard);
  if (songs.length) return songs;
  const d2 = await nm("/search", { keywords: term, limit, type: 1000 }, 0);
  return ((d2.result || {}).playlists || []).map(p => nmCard("pl:" + p.id, p.name, p.creator ? p.creator.nickname : "", p.coverImgUrl, ""));
}

async function nmDetail(id) {
  const [kind, raw] = String(id).split(":");
  if (kind === "sg") {
    const d = await nm("/song/detail", { ids: raw });
    const s = (d.songs || [])[0];
    return { album: nmCard(id, s.name, (s.ar || []).map(a => a.name).join(" / "), (s.al || {}).picUrl, ""), tracks: [nmSongCard(s)] };
  }
  if (kind === "al") {
    const d = await nm("/album", { id: raw });
    const a = d.album || {};
    return {
      album: nmCard(id, a.name, (a.artists || []).map(x => x.name).join(" / "), a.picUrl, a.publishTime ? new Date(a.publishTime).getFullYear() + "" : ""),
      tracks: (d.songs || []).map(nmSongCard)
    };
  }
  // 默认当歌单
  const plId = kind === "pl" ? raw : id;
  const d = await nm("/playlist/detail", { id: plId });
  const p = d.playlist || {};
  let songs = ((p.tracks || [])).map(nmSongCard);
  if (!songs.length) {
    const all = await nm("/playlist/track/all", { id: plId, limit: 500 }).catch(() => ({ songs: [] }));
    songs = (all.songs || []).map(nmSongCard);
  }
  return {
    album: nmCard("pl:" + plId, p.name || "歌单", (p.creator || {}).nickname || "", p.coverImgUrl, (p.trackCount || songs.length) + " 首"),
    tracks: songs
  };
}

async function nmAudio(id) {
  // crypto=weapi：默认的 eapi 会被网易判定“网络环境存在风险”(-460)
  const d = await nm("/song/url/v1", { id, level: "exhigh", crypto: "weapi" }, 0).catch(() => ({ data: [] }));
  const row = (d.data || [])[0] || {};
  if (row.url) return { url: row.url, reason: "" };
  const d2 = await nm("/song/url/v1", { id, level: "standard", crypto: "weapi" }, 0).catch(() => ({ data: [] }));
  const r2 = (d2.data || [])[0] || {};
  if (r2.url) return { url: r2.url, reason: "" };
  if (!NM_COOKIE) return { url: "", reason: "需要登录网易云账号" };
  if (r2.freeTrialInfo || row.freeTrialInfo) return { url: "", reason: "会员专享歌曲，免费账号听不了" };
  return { url: "", reason: "这首歌没有可用音源（可能已下架）" };
}

async function nmLyrics(id) {
  const d = await nm("/lyric", { id }, 10 * 60 * 1000).catch(() => ({}));
  const lrc = (d.lrc || {}).lyric || "";
  if (!lrc.trim()) return { source: "none", lines: [] };
  return { source: "netease", lines: parseLRC(lrc) };
}


async function charts(kind, n = 20) {
  if (TOKEN) {
    const d = await getJSON(`https://api.music.apple.com/v1/catalog/${SF}/charts?types=${kind}&limit=${n}`, 0);
    const set = d.results?.[kind]?.[0]?.data || [];
    return set.map((x, i) => {
      if (kind !== "songs") return x;
      const a = x.attributes || {};
      const pv = a.previews && a.previews[0] && a.previews[0].url;
      return { ...x, id: x.id || "s" + i, attributes: { ...a, artwork: a.artwork || { url: "" }, durationInMillis: a.durationInMillis || 0, previewUrl: pv || "" } };
    });
  }
  const d = await getJSON(`https://rss.applemarketingtools.com/api/v2/${SF}/music/most-played/${n}/${kind}.json`);
  const list = d.feed?.results || [];
  if (kind === "albums") return list.map(normAlbum);

  // 歌曲榜单：RSS 里没有试听地址，用 lookup 批量补 previewUrl
  const base = list.map((s, i) => normSong({ ...s, trackId: s.id || "s" + i, artistName: s.artistName }));
  const ids = list.map(s => s.id).filter(Boolean).join(",");
  if (!ids) return base;
  try {
    const extra = await getJSON(`https://itunes.apple.com/lookup?id=${ids}&country=${SF === "cn" ? "tw" : SF}`);
    const byId = {};
    (extra.results || []).forEach(r => { byId[String(r.trackId)] = r; });
    base.forEach(s => {
      const e = byId[s.id];
      if (e) {
        s.attributes.previewUrl = e.previewUrl || "";
        s.attributes.durationInMillis = e.trackTimeMillis || 0;
        s.attributes.albumName = e.collectionName || "";
        if (e.artworkUrl100) s.attributes.artwork.url = e.artworkUrl100.replace(/\/\d+x\d+bb\.jpg$/, "/1000x1000bb.jpg");
      }
    });
  } catch (e) { /* 补不到就静默降级 */ }
  return base;
}

/* ---------------- 检索 ---------------- */
async function search(term, type = "albums", limit = 12) {
  if (TOKEN) {
    const d = await getJSON(`https://api.music.apple.com/v1/catalog/${SF}/search?term=${encodeURIComponent(term)}&types=${type}&limit=${limit}`, 0);
    return d.results?.[type]?.data || [];
  }
  const d = await getJSON(`https://itunes.apple.com/search?term=${encodeURIComponent(term)}&entity=album&limit=${limit}&country=${SF === "cn" ? "tw" : SF}`);
  return (d.results || []).map(normAlbum);
}

async function albumDetail(id) {
  const d = await getJSON(`https://itunes.apple.com/lookup?id=${encodeURIComponent(id)}&entity=song&country=${SF === "cn" ? "tw" : SF}`);
  const rows = d.results || [];
  const album = rows.find(r => r.wrapperType === "collection") || rows[0] || {};
  const tracks = rows.filter(r => r.wrapperType === "track");
  return { album: normAlbum(album, 0), tracks: tracks.map(normSong) };
}

/* ---------------- 首页编排 ---------------- */
async function home() {
  if (SRC === "nm") return nmHome();
  const [topAlbums, topSongs, mandarin, global, classics, fresh] = await Promise.all([
    charts("albums", 20).catch(() => []),
    charts("songs", 20).catch(() => []),
    search("周杰伦", "albums", 12).catch(() => []),
    search("Taylor Swift", "albums", 12).catch(() => []),
    search("陈奕迅", "albums", 12).catch(() => []),
    search("华语 新歌", "albums", 12).catch(() => [])
  ]);
  return {
    storefront: SF,
    source: TOKEN ? "api.music.apple.com" : "apple-public",
    shelves: [
      { id: "top", title: "热门专辑", note: "Apple Music 榜单", style: "poster", items: topAlbums.slice(0, 12) },
      { id: "songs", title: "热门歌曲", note: "Most Played", style: "list", items: topSongs.slice(0, 12) },
      { id: "mandarin", title: "华语流行", note: "为你推荐", style: "poster", items: mandarin },
      { id: "global", title: "全球热门", note: "Global", style: "poster", items: global },
      { id: "classics", title: "经典回顾", note: "时常重温", style: "poster", items: classics },
      { id: "fresh", title: "最新发行", note: "刚刚上架", style: "poster", items: fresh }
    ]
  };
}

/* ---------------- 歌词 ----------------
   1) 配了 AM_TOKEN 时走官方：/v1/catalog/{sf}/songs/{id}?extend=lyrics
      （需要 token，且 MusicKit 侧要用户授权；这里先留接口）
   2) 否则用 LRCLIB 开放库（免费、免鉴权、带 LRC 时间轴）
*/
function parseLRC(text) {
  if (!text) return [];
  const out = [];
  String(text).split(/\r?\n/).forEach(line => {
    const tags = line.match(/\[(\d+):(\d+)(?:[.:](\d+))?\]/g);
    if (!tags) return;
    const body = line.replace(/\[[^\]]*\]/g, "").trim();
    if (!body) return;
    tags.forEach(tag => {
      const m = tag.match(/\[(\d+):(\d+)(?:[.:](\d+))?\]/);
      const sec = parseInt(m[1], 10) * 60 + parseInt(m[2], 10) + (m[3] ? parseInt(m[3].padEnd(3, "0"), 10) / 1000 : 0);
      out.push({ t: Math.round(sec * 100) / 100, text: body });
    });
  });
  out.sort((a, b) => a.t - b.t);
  return out;
}

async function lyricsFor({ name, artist, album, duration }) {
  if (!name) return { source: "none", lines: [] };

  if (TOKEN) {
    try {
      const s = await getJSON(`https://api.music.apple.com/v1/catalog/${SF}/search?term=${encodeURIComponent(name + " " + artist)}&types=songs&limit=1`, 0);
      const hit = s.results?.songs?.data?.[0];
      if (hit) {
        const d = await getJSON(`https://api.music.apple.com/v1/catalog/${SF}/songs/${hit.id}?extend=lyrics`, 0);
        const lyr = d.data?.[0]?.attributes?.lyrics;
        if (lyr) return { source: "applemusic", lines: parseLRC(lyr) };
      }
    } catch (e) { /* 落到 LRCLIB */ }
  }

  try {
    const q = new URLSearchParams({ track_name: name, artist_name: artist || "" });
    const list = await getJSON("https://lrclib.net/api/search?" + q.toString(), 30 * 60 * 1000, { "Lrclib-Client": "AMWeb/1.0" });
    if (!Array.isArray(list) || !list.length) return { source: "none", lines: [] };
    const dur = Number(duration) || 0;
    const scored = list
      .map(x => ({ x, synced: !!x.syncedLyrics, diff: dur ? Math.abs((x.duration || 0) * 1000 - dur) : 0 }))
      .sort((a, b) => (a.synced === b.synced ? a.diff - b.diff : (a.synced ? -1 : 1)));
    const best = scored[0];
    const lines = parseLRC(best.x.syncedLyrics);
    if (lines.length) return { source: "lrclib", lines, plain: best.x.plainLyrics || "" };
    if (best.x.plainLyrics) {
      return { source: "lrclib-plain", lines: String(best.x.plainLyrics).split(/\r?\n/).filter(Boolean).map((t, i) => ({ t: i * 4, text: t })) };
    }
  } catch (e) { /* ignore */ }
  return { source: "none", lines: [] };
}

/* ---------------- 封面代理：同源后才能取色 ---------------- */
async function proxyImage(u, res) {
  let target;
  try { target = new URL(u); } catch { res.writeHead(400).end("bad url"); return; }
  if (!/(^|\.)(mzstatic|music\.126\.net|126\.net|127\.net)$/.test(target.hostname)) { res.writeHead(403).end("forbidden"); return; }
  const referer = /126\.net$/.test(target.hostname) ? "https://music.163.com/" : "https://music.apple.com/";
  const r = await fetch(target, { headers: { "user-agent": UA, referer } });
  if (!r.ok) { res.writeHead(r.status).end(); return; }
  res.writeHead(200, {
    "content-type": r.headers.get("content-type") || "image/jpeg",
    "cache-control": "public, max-age=86400"
  });
  const buf = Buffer.from(await r.arrayBuffer());
  res.end(buf);
}

const MIME = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".svg": "image/svg+xml", ".png": "image/png", ".ico": "image/x-icon" };

function readBody(req) {
  return new Promise(resolve => {
    let b = "";
    req.on("data", c => { b += c; if (b.length > 1e6) req.destroy(); });
    req.on("end", () => {
      try { resolve(JSON.parse(b || "{}")); } catch { resolve({}); }
    });
  });
}

const server = http.createServer(async (req, res) => {
  const u = new URL(req.url, "http://127.0.0.1:" + PORT);
  try {
    /* ---- 登录（电视扫码 / 电视直接授权） ---- */
    if (u.pathname === "/json/auth/state") {
      return json(res, { hasToken: !!TOKEN, lan: lanAddress(), port: PORT });
    }
    if (u.pathname === "/json/auth/config") {
      return json(res, { developerToken: TOKEN, storefront: SF });
    }
    if (u.pathname === "/json/auth/token" && req.method === "POST") {
      const body = await readBody(req);
      const t = String(body.token || "").trim();
      if (!t) return json(res, { ok: false, error: "token 为空" }, 400);
      TOKEN = t;
      try { fs.writeFileSync(TOKEN_FILE, t, "utf8"); } catch (e) {}
      cache.clear();
      return json(res, { ok: true });
    }
    if (u.pathname === "/json/auth/start") {
      if (!TOKEN) return json(res, { ok: false, needToken: true });
      const key = crypto.randomBytes(9).toString("hex");
      authSessions.set(key, { at: Date.now(), state: "waiting", userToken: "" });
      return json(res, {
        ok: true,
        key,
        url: `http://${lanAddress()}:${PORT}/phone-auth?k=${key}`,
        expire: 15 * 60 * 1000
      });
    }
    if (u.pathname === "/json/auth/status") {
      const s = authSessions.get(u.searchParams.get("k") || "");
      return json(res, s ? { state: s.state, at: s.at } : { state: "expired" });
    }
    if (u.pathname === "/json/auth/callback" && req.method === "POST") {
      const s = authSessions.get(u.searchParams.get("k") || "");
      if (!s) return json(res, { ok: false, error: "会话不存在或已过期" }, 404);
      const body = await readBody(req);
      if (!body.musicUserToken) return json(res, { ok: false, error: "缺少 musicUserToken" }, 400);
      s.userToken = body.musicUserToken;
      s.state = "done";
      s.at = Date.now();
      return json(res, { ok: true });
    }

    /* ---- 网易云：扫码登录 ---- */
    if (u.pathname === "/json/nm/state") {
      let nick = "";
      if (NM_COOKIE) {
        try { const d = await nm("/user/account", {}, 30 * 1000); nick = (d.profile || {}).nickname || ""; } catch (e) {}
      }
      return json(res, { loggedIn: !!NM_COOKIE, nickname: nick });
    }
    if (u.pathname === "/json/nm/qr") {
      const k = await nm("/login/qr/key", {}, 0);
      const key = k.data.unikey;
      const q = await nm("/login/qr/create", { key, qrimg: true }, 0);
      return json(res, { key, img: q.data.qrimg });
    }
    if (u.pathname === "/json/nm/qr/check") {
      const key = u.searchParams.get("k") || "";
      const c = await getJSON(`${NM_BASE}/login/qr/check?key=${encodeURIComponent(key)}&timestamp=${Date.now()}`, 0);
      // 803 = 授权成功，网易把会话 cookie 放在返回里
      if (c.code === 803) {
        const ck = cleanCookie(c.cookie || "");
        if (ck) {
          NM_COOKIE = ck;
          try { fs.writeFileSync(NM_COOKIE_FILE, ck, "utf8"); } catch (e) {}
          cache.clear();
        }
        let nick = "";
        try { const d = await nm("/user/account", {}, 0); nick = (d.profile || {}).nickname || ""; } catch (e) {}
        return json(res, { state: "ok", nickname: nick });
      }
      if (c.code === 800) return json(res, { state: "expired" });
      return json(res, { state: c.code === 802 ? "scanned" : "waiting", msg: c.message || "" });
    }
    if (u.pathname === "/json/nm/like") {
      const id = u.searchParams.get("id") || "";
      const like = u.searchParams.get("like") === "1" ? "true" : "false";
      if (!/^\d+$/.test(id)) return json(res, { ok: false, error: "bad id" }, 400);
      if (!NM_COOKIE) return json(res, { ok: false, error: "not logged in" }, 401);
      try {
        await nm("/like", { id, like, timestamp: Date.now() }, 0);
        return json(res, { ok: true });
      } catch (e) {
        return json(res, { ok: false, error: String(e.message || e) });
      }
    }
    if (u.pathname === "/json/nm/logout") {
      NM_COOKIE = "";
      try { fs.writeFileSync(NM_COOKIE_FILE, "", "utf8"); } catch (e) {}
      cache.clear();
      return json(res, { ok: true });
    }

    if (u.pathname === "/json/home") return json(res, await home());
    if (u.pathname === "/json/search") {
      const q = u.searchParams.get("q") || "";
      if (SRC === "nm") return json(res, { items: await nmSearch(q) });
      return json(res, { items: await search(q, u.searchParams.get("type") || "albums") });
    }
    if (u.pathname === "/json/album") {
      if (SRC === "nm") return json(res, await nmDetail(u.searchParams.get("id") || ""));
      return json(res, await albumDetail(u.searchParams.get("id") || ""));
    }
    if (u.pathname === "/json/lyrics") {
      if (SRC === "nm" && u.searchParams.get("id")) return json(res, await nmLyrics(u.searchParams.get("id")));
      return json(res, await lyricsFor({
        name: u.searchParams.get("name") || "",
        artist: u.searchParams.get("artist") || "",
        album: u.searchParams.get("album") || "",
        duration: u.searchParams.get("duration") || 0
      }));
    }
    if (u.pathname === "/json/preview") {
      const id = u.searchParams.get("id") || "";
      if (SRC === "nm") {
        const a = await nmAudio(id);
        return json(res, { previewUrl: a.url, stream: a.url ? "/audio?id=" + encodeURIComponent(id) : "", reason: a.reason || "" });
      }
      const d = await getJSON(`https://itunes.apple.com/lookup?id=${encodeURIComponent(id)}&country=${SF === "cn" ? "tw" : SF}`, 5 * 60 * 1000);
      const t = (d.results || [])[0] || {};
      return json(res, { previewUrl: t.previewUrl || "", durationInMillis: t.trackTimeMillis || 0, name: t.trackName || "", artistName: t.artistName || "" });
    }
    // 音频中转：绕开防盗链 + 支持 Range 拖动进度
    if (u.pathname === "/audio") {
      const id = u.searchParams.get("id") || "";
      let url = "";
      try { url = (await nmAudio(id)).url; } catch (e) {}
      if (!url) { res.writeHead(404).end("no source"); return; }
      const headers = { "user-agent": UA, referer: "https://music.163.com/" };
      if (req.headers.range) headers.range = req.headers.range;
      const r = await fetch(url, { headers });
      res.writeHead(r.status, {
        "content-type": r.headers.get("content-type") || "audio/mpeg",
        "accept-ranges": r.headers.get("accept-ranges") || "bytes",
        ...(r.headers.get("content-range") ? { "content-range": r.headers.get("content-range") } : {}),
        ...(r.headers.get("content-length") ? { "content-length": r.headers.get("content-length") } : {}),
        "cache-control": "no-store"
      });
      const buf = Buffer.from(await r.arrayBuffer());
      res.end(buf);
      return;
    }
    if (u.pathname === "/json/charts") return json(res, { items: await charts(u.searchParams.get("type") || "albums") });
    if (u.pathname === "/img") return proxyImage(u.searchParams.get("u") || "", res);

    /* ---- 航拍视频中转（Apple CDN 证书链本机不认，服务端代取并透传 Range） ---- */
    if (u.pathname === "/aerial") {
      const target = u.searchParams.get("u") || "";
      if (!/^https:\/\/sylvan\.apple\.com\//.test(target)) { res.writeHead(400).end(); return; }
      const headers = { "user-agent": UA, "accept": "*/*" };
      if (req.headers.range) headers.range = req.headers.range;
      const up = https.get(target, { headers, rejectUnauthorized: false, timeout: 30000 }, r => {
        res.writeHead(r.statusCode || 200, {
          "content-type": "video/mp4",
          "accept-ranges": "bytes",
          "content-length": r.headers["content-length"] || "",
          "content-range": r.headers["content-range"] || "",
          "cache-control": "no-store"
        });
        r.pipe(res);
      });
      up.on("error", () => { try { res.writeHead(502).end(); } catch (e) {} });
      up.on("timeout", () => { up.destroy(); });
      return;
    }

    /* ---- 主屏幕整理：读-合并-写，手机和电视同时改不会互相覆盖 ---- */
    if (u.pathname === "/json/layout" || u.pathname === PHONE_PREFIX + "/api/layout") {
      if (req.method === "POST") {
        const body = await readBody(req);
        const cur = readLayout() || { order: [], hidden: [], renames: {} };
        const hasKey = k => Object.prototype.hasOwnProperty.call(body, k);
        const data = {
          v: Date.now(),
          order: hasKey("order") && Array.isArray(body.order) ? body.order.map(String).slice(0, 200) : (cur.order || []),
          hidden: hasKey("hidden") && Array.isArray(body.hidden) ? body.hidden.map(String).slice(0, 200) : (cur.hidden || []),
          renames: hasKey("renames") && body.renames && typeof body.renames === "object"
            ? body.renames : (cur.renames || {})
        };
        try { fs.writeFileSync(LAYOUT_FILE, JSON.stringify(data), "utf8"); } catch (e) {}
        broadcast();
        return json(res, { ok: true, v: data.v, layout: data });
      }
      return json(res, readLayout() || { v: 0, order: [], hidden: [], renames: {} });
    }

    /* ---- 全量状态：电视和手机共用同一份 ---- */
    if (u.pathname === "/json/state" || u.pathname === PHONE_PREFIX + "/api/state") {
      return json(res, stateObject());
    }

    /* ---- 电视端改设置（个性化面板 / 遥控） ---- */
    if (u.pathname === "/json/settings" && req.method === "POST") {
      const body = await readBody(req);
      Object.assign(SETTINGS, pickSettings(body || {}));
      saveSettings();
      broadcast();
      return json(res, { ok: true, settings: SETTINGS });
    }

    /* ---- 变更推送（SSE） ---- */
    if (u.pathname === "/events" || u.pathname === PHONE_PREFIX + "/events") {
      return openSSE(res);
    }

    /* ---- 手机端写设置 ---- */
    if (u.pathname === PHONE_PREFIX + "/api/settings" && req.method === "POST") {
      const body = await readBody(req);
      Object.assign(SETTINGS, pickSettings(body || {}));
      saveSettings();
      broadcast();
      return json(res, { ok: true, settings: SETTINGS, walls: wallCatalog() });
    }

    /* ---- 恢复默认 ---- */
    if (u.pathname === PHONE_PREFIX + "/api/reset" && req.method === "POST") {
      SETTINGS = Object.assign({}, DEFAULTS);
      saveSettings();
      broadcast();
      return json(res, { ok: true, settings: SETTINGS });
    }

    /* ---- 手机传图/传视频当壁纸 ---- */
    if (u.pathname === PHONE_PREFIX + "/api/upload" && req.method === "POST") {
      const name = String(u.searchParams.get("name") || "wall.jpg");
      const ext = (name.match(/\.(jpe?g|png|webp|mp4)$/i) || [0, "jpg"])[1].toLowerCase();
      try {
        const buf = await readRaw(req, 40 * 1024 * 1024);
        if (!buf.length) return json(res, { ok: false, error: "空文件" }, 400);
        const file = crypto.randomBytes(6).toString("hex") + "." + ext;
        fs.writeFileSync(path.join(UPLOAD_DIR, file), buf);
        const src = "/u/" + file;
        Object.assign(SETTINGS, { wallMode: ext === "mp4" ? "video" : "jpg", wallSrc: src });
        saveSettings();
        broadcast();
        return json(res, { ok: true, src: src, settings: SETTINGS, walls: wallCatalog() });
      } catch (e) {
        return json(res, { ok: false, error: String(e.message || e) }, 413);
      }
    }

    /* ---- 上传的壁纸原文件 ---- */
    if (u.pathname.startsWith("/u/")) {
      const f = decodeURIComponent(u.pathname.slice(3));
      if (!/^[a-f0-9]{12}\.(jpe?g|png|webp|mp4)$/i.test(f)) { res.writeHead(404).end(); return; }
      fs.readFile(path.join(UPLOAD_DIR, f), (err, data) => {
        if (err) { res.writeHead(404).end(); return; }
        const mime = { ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".png": "image/png", ".webp": "image/webp", ".mp4": "video/mp4" }[path.extname(f).toLowerCase()] || "application/octet-stream";
        res.writeHead(200, { "content-type": mime, "cache-control": "public, max-age=86400" });
        res.end(data);
      });
      return;
    }
    /* ---- 二维码（手机整理入口） ---- */
    if (u.pathname === "/qr") {
      const text = u.searchParams.get("text") || phoneUrl();
      if (!qrLib) return json(res, { error: "no qrcode module" }, 500);
      try {
        const buf = await qrLib.toBuffer(text, { type: "png", width: 420, margin: 1, color: { dark: "#000000", light: "#ffffff" } });
        res.writeHead(200, { "content-type": "image/png", "cache-control": "no-store" });
        return res.end(buf);
      } catch (e) { return json(res, { error: String(e.message || e) }, 500); }
    }

    // 静态文件
    // 桌面（Aerial 主界面）在根路径，音乐应用在 /music
    let p = u.pathname === "/" ? "/home.html" : u.pathname;
    if (p === "/music" || p === "/music/") p = "/index.html";
    if (p === "/phone-auth") p = "/phone.html";
    if (p === PHONE_PREFIX || p === PHONE_PREFIX + "/") p = "/remote.html";
    if (p === "/arrange" || p === "/arrange/") {
      res.writeHead(302, { location: PHONE_PREFIX + "/", "cache-control": "no-store" });
      return res.end();
    }
    const file = path.join(ROOT, path.normalize(p).replace(/^(\.\.[/\\])+/, ""));
    if (!file.startsWith(ROOT)) { res.writeHead(403).end(); return; }
    fs.readFile(file, (err, data) => {
      if (err) { res.writeHead(404, { "content-type": "text/plain; charset=utf-8" }).end("404"); return; }
      const ext = path.extname(file);
      const head = { "content-type": MIME[ext] || "application/octet-stream" };
      if (ext === ".html") head["cache-control"] = "no-cache";   // 页面改了立刻生效
      res.writeHead(200, head);
      res.end(data);
    });
  } catch (e) {
    json(res, { error: String(e && e.message || e) }, 500);
  }
});

function json(res, obj, code = 200) {
  const body = JSON.stringify(obj);
  res.writeHead(code, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" });
  res.end(body);
}

server.listen(PORT, "0.0.0.0", () => {
  console.log(`AM for TV · Web  →  http://127.0.0.1:${PORT}`);
  console.log(`手机控制台        →  ${phoneUrl()}`);
  console.log(`手机扫码登录      →  http://${lanAddress()}:${PORT}/phone-auth`);
  console.log(`storefront=${SF}  source=${TOKEN ? "api.music.apple.com" : "apple-public"}`);
});
