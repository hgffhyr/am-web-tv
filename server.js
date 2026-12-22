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
const net = require("net");
const { Readable } = require("stream");
const { URL } = require("url");
const appletv = require("./appletv-source");

const PORT = Number(process.env.AM_PORT || 8787);
let TOKEN = process.env.AM_TOKEN || "";            // 官方 API 的 Developer Token
const SF = process.env.AM_STOREFRONT || "cn";      // cn / tw / us / hk
const SRC = process.env.AM_SRC || "nm";            // nm = 网易云数据，apple = Apple Music
const ROOT = path.join(__dirname, "public");
const TOKEN_FILE = path.join(__dirname, ".token");

/* ================= 主页天气 =================
   只给 /json/weather 用：免 Key 的 Open-Meteo + 反向地理编码 + 出口 IP 兜底。
   不改页面 UI；坐标只在本次请求内使用，不落盘。 */
const WEATHER_TTL = 10 * 60 * 1000;
const WEATHER_UA = "AM-TV/1.0 (+local weather)";
const WEATHER_CACHE = new Map();

function weatherJson(url, timeout = 8000, redirects = 2) {
  return new Promise((resolve, reject) => {
    const req = https.get(url, {
      headers: { "user-agent": WEATHER_UA, "accept": "application/json" },
      timeout
    }, r => {
      const code = r.statusCode || 0;
      if (code >= 300 && code < 400 && r.headers.location && redirects > 0) {
        r.resume();
        const next = new URL(r.headers.location, url).href;
        weatherJson(next, timeout, redirects - 1).then(resolve, reject);
        return;
      }
      if (code !== 200) {
        r.resume();
        reject(new Error("weather upstream HTTP " + code));
        return;
      }
      let body = "";
      r.setEncoding("utf8");
      r.on("data", d => {
        body += d;
        if (body.length > 2 * 1024 * 1024) req.destroy(new Error("weather upstream too large"));
      });
      r.on("end", () => {
        try { resolve(JSON.parse(body)); }
        catch (e) { reject(new Error("weather upstream bad json")); }
      });
    });
    req.on("timeout", () => req.destroy(new Error("weather upstream timeout")));
    req.on("error", reject);
  });
}

function weatherCity(s) {
  return String(s || "").trim().replace(/\s+/g, " ").replace(/市$/, "").slice(0, 12);
}

async function weatherReverseCity(lat, lon) {
  const u = "https://api.bigdatacloud.net/data/reverse-geocode-client"
    + "?latitude=" + encodeURIComponent(lat)
    + "&longitude=" + encodeURIComponent(lon)
    + "&localityLanguage=zh";
  const d = await weatherJson(u, 7000);
  return weatherCity(d.city || d.locality || d.principalSubdivision);
}

async function weatherIpLocation() {
  const d = await weatherJson("https://ipwho.is/", 7000);
  if (!d || d.success === false) throw new Error("ip location failed");
  const lat = Number(d.latitude), lon = Number(d.longitude);
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) throw new Error("ip location invalid");
  return { lat, lon, city: weatherCity(d.city) };
}

async function weatherAt(lat, lon, source, fallbackCity) {
  const key = lat.toFixed(2) + "," + lon.toFixed(2);
  const hit = WEATHER_CACHE.get(key);
  if (hit && Date.now() - hit.at < WEATHER_TTL) return Object.assign({ cached: true }, hit.data);

  const [w, city] = await Promise.all([
    weatherJson("https://api.open-meteo.com/v1/forecast"
      + "?latitude=" + encodeURIComponent(lat)
      + "&longitude=" + encodeURIComponent(lon)
      + "&current=temperature_2m,weather_code&timezone=auto", 8000),
    weatherReverseCity(lat, lon).catch(() => "")
  ]);
  const cur = w && w.current;
  if (!cur || !Number.isFinite(Number(cur.temperature_2m))) throw new Error("weather data missing");
  const out = {
    ok: true,
    city: city || fallbackCity || "",
    temp: Math.round(Number(cur.temperature_2m) * 10) / 10,
    code: Number(cur.weather_code),
    lat: Number(lat),
    lon: Number(lon),
    source,
    provider: "open-meteo",
    at: Date.now()
  };
  WEATHER_CACHE.set(key, { at: Date.now(), data: out });
  if (WEATHER_CACHE.size > 12) {
    let oldestKey = "";
    let oldestAt = Infinity;
    WEATHER_CACHE.forEach((v, k) => { if (v.at < oldestAt) { oldestAt = v.at; oldestKey = k; } });
    if (oldestKey) WEATHER_CACHE.delete(oldestKey);
  }
  return out;
}

/* 桌面长按移动：主屏幕排列存这里，电视轮询拿同一份 */
const LAYOUT_FILE = path.join(__dirname, "layout.json");
function readLayout() {
  try { return JSON.parse(fs.readFileSync(LAYOUT_FILE, "utf8")); } catch (e) { return null; }
}
let qrLib = null;
try { qrLib = require(path.join(__dirname, "netease", "node_modules", "qrcode")); } catch (e) {}

/* ================= 页面心跳看门狗 =================
   页面每秒打一次 /json/ping，同时挂一条 SSE /json/alive。
   窗口被关掉 → 心跳停、SSE 断 → 3s 后连启动器一起退出（启动器一退，Job 关，两个 node 全没）。*/
let lastPing = 0;
let everPinged = false;
let aliveClients = new Set();
let shuttingDown = false;

async function shutdownByHeartbeat(reason) {
  if (shuttingDown) return;
  shuttingDown = true;
  try { console.log("[watchdog] " + reason + " -> shutdown"); } catch (e) {}
  try { await ctlFast("quit"); } catch (e) {}
  setTimeout(() => process.exit(0), 400);
}

setInterval(() => {
  if (shuttingDown || !everPinged) return;
  if (aliveClients.size > 0) return;          // SSE 还连着，页面肯定活着（最小化也不会断）
  const idle = Date.now() - lastPing;
  if (idle > 3000) shutdownByHeartbeat("no page heartbeat for " + Math.round(idle / 1000) + "s");
}, 1000);
const CTL_PORT = 8788;
function ctlFast(cmd) {
  return new Promise(resolve => {
    let done = false;
    const fin = v => { if (!done) { done = true; resolve(v); } };
    let sock;
    try {
      sock = net.createConnection({ host: "127.0.0.1", port: CTL_PORT });
    } catch (e) { return fin(null); }
    const timer = setTimeout(() => { try { sock.destroy(); } catch (e) {} fin(null); }, 900);
    sock.setEncoding("utf8");
    sock.on("connect", () => sock.write(cmd));
    sock.on("data", d => { clearTimeout(timer); try { sock.end(); } catch (e) {} fin(String(d).trim()); });
    sock.on("error", () => { clearTimeout(timer); fin(null); });
  });
}

/* ================= 手机控制台（做法参考 aerial-tv 的 token-in-URL） =================
   1) 8 位 token 放在 URL 路径里，猜不到就进不来，不用建账号也不用换发
   2) token 持久化，手机收藏的地址重启后仍然有效
   3) 状态全量下发 /api/state，写操作都是窄接口，改完立刻广播
*/
const DATA_DIR = path.join(__dirname, "data");
const UPLOAD_DIR = path.join(DATA_DIR, "uploads");
const SETTINGS_FILE = path.join(DATA_DIR, "settings.json");
const HIDDEN_WALLS_FILE = path.join(DATA_DIR, "hidden-walls.json");
const NOW_FILE = path.join(DATA_DIR, "now-playing.json");
const PHONE_TOKEN_FILE = path.join(DATA_DIR, "phone-token");
const IMG_CACHE_DIR = path.join(DATA_DIR, "img-cache");
try { fs.mkdirSync(UPLOAD_DIR, { recursive: true }); } catch (e) {}
try { fs.mkdirSync(IMG_CACHE_DIR, { recursive: true }); } catch (e) {}
let HIDDEN_WALLS = [];
try {
  const hidden = JSON.parse(fs.readFileSync(HIDDEN_WALLS_FILE, "utf8"));
  if (Array.isArray(hidden)) HIDDEN_WALLS = Array.from(new Set(hidden.filter(x => typeof x === "string" && x.startsWith("/"))));
} catch (e) {}
function saveHiddenWalls() {
  try { fs.writeFileSync(HIDDEN_WALLS_FILE, JSON.stringify(HIDDEN_WALLS, null, 2), "utf8"); } catch (e) {}
}

const DEFAULTS = {
  cols: 5, rows: 1, gap: 34, scale: 1,      // 网格：每排 4/5/6、底板 1/2 排、间距、缩放
  clockBig: false, clockBottom: false, names: true,
  focusStyle: "ring", sound: true, keyVol: 200,   // 按键音效音量（0-200，默认 200%）
  saverSec: 120, saverSource: "photos",       // 屏保：0关闭/30/60/120/180，默认 2 分钟
  wallMode: "builtin", wallSrc: "/wall.png",
  wallColor: "#0a1420", wallDim: 0.18, wallDrift: true
};
let SETTINGS = Object.assign({}, DEFAULTS);
try { Object.assign(SETTINGS, JSON.parse(fs.readFileSync(SETTINGS_FILE, "utf8"))); } catch (e) {}
/* 旧版默认 75% / 1 分钟；升级为 200% / 2 分钟，保留用户改过的其它值 */
if (Number(SETTINGS.keyVol) === 75) SETTINGS.keyVol = 200;
if (Number(SETTINGS.saverSec) === 60) SETTINGS.saverSec = 120;

/* 当前播放的歌曲：跨会话记住，关掉 Aerial 再开还是这一首 */
let NOW_PLAYING = { id: "", name: "", artist: "", album: "", art: "", dur: 0, src: "", at: 0 };
try { Object.assign(NOW_PLAYING, JSON.parse(fs.readFileSync(NOW_FILE, "utf8"))); } catch (e) {}
function saveNowPlaying() {
  try { fs.writeFileSync(NOW_FILE, JSON.stringify(NOW_PLAYING)); } catch (e) {}
}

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
  if (has("keyVol")) o.keyVol = clampI(b.keyVol, 0, 200, SETTINGS.keyVol);
  if (has("focusStyle")) o.focusStyle = ["ring", "glass", "soft"].indexOf(b.focusStyle) >= 0 ? b.focusStyle : SETTINGS.focusStyle;
  if (has("saverSec")) o.saverSec = [0, 30, 60, 120, 180].indexOf(Number(b.saverSec)) >= 0 ? Number(b.saverSec) : SETTINGS.saverSec;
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
    if (!src || seen.has(src) || HIDDEN_WALLS.includes(src)) return;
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
    let n = 0;
    for (const f of fs.readdirSync(UPLOAD_DIR).sort()) {
      if (!/\.(jpe?g|png|webp|mp4)$/i.test(f)) continue;
      n++;
      push("/u/" + encodeURIComponent(f), "我的壁纸 " + n, true);
    }
  } catch (e) {}
  return out;
}

/** 内置壁纸不能物理删（重装会回来），用隐藏清单让它从目录消失 */
function isBuiltinWallSrc(src) {
  if (src === "/wall.png") return true;
  if (!/^\/walls\/[^/]+$/.test(src)) return false;
  try {
    const f = decodeURIComponent(src.slice(7));
    return !!f && f !== "." && f !== ".." && !/[\\/]/.test(f);
  } catch (e) { return false; }
}

/** 当前壁纸被删后，优先接上目录里第一张；一张不剩就退纯色，避免 404 黑屏 */
function chooseFallbackWall() {
  const left = wallCatalog();
  if (left.length) {
    SETTINGS.wallSrc = left[0].src;
    SETTINGS.wallMode = left[0].video ? "video" : "jpg";
  } else {
    SETTINGS.wallSrc = "";
    SETTINGS.wallMode = "color";
  }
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

/* ================= 系统网络：Wi-Fi / 蓝牙 =================
   网页里没有任何扫 Wi-Fi 的 API，能力全在这个 Node 进程里：
   调 Windows 的 netsh 与 PnP 查询，整理成 JSON 交给前端渲染成 Aerial 界面。
   netsh 走 cmd + chcp 65001，中文系统也不会出现乱码。
   蓝牙：Windows 没有命令行配对，本轮只做「真实已配对设备 + 跳系统配对面板」。
*/
const { execFile, spawn } = require("child_process");

function runCmd(file, args, timeout = 15000) {
  return new Promise(resolve => {
    execFile(file, args, { timeout, windowsHide: true, maxBuffer: 4 * 1024 * 1024, encoding: "buffer" },
      (err, stdout, stderr) => {
        const out = Buffer.concat([stdout || Buffer.alloc(0), stderr || Buffer.alloc(0)]).toString("utf8");
        resolve({ ok: !err, out, err: (err && err.message) || "" });
      });
  });
}
function netsh(...args) {
  // cmd /d /s /c 串起来：先切 UTF-8 再执行
  return runCmd("cmd", ["/d", "/s", "/c", "chcp 65001>nul & netsh " + args.join(" ")]);
}
/** 塞进命令行参数的字符串：去掉引号与 cmd 元字符，防止 SSID 把命令拼歪 */
function cmdSafe(s, max = 64) {
  return String(s == null ? "" : s).replace(/["`&|<>^%\r\n\t]/g, "").slice(0, max);
}

function parseWlanInterface(text) {
  const o = { present: false };
  for (const line of text.split(/\r?\n/)) {
    const m = line.match(/^\s{4}([A-Za-z][A-Za-z ()/.\-]*?)\s+:\s*(.*?)\s*$/);
    if (!m) continue;
    const k = m[1].toLowerCase(), v = m[2];
    if (k === "name") { o.name = v; o.present = true; }
    else if (k === "description") o.desc = v;
    else if (k === "state") o.state = v;
    else if (k === "ssid") o.ssid = v;
    else if (k === "bssid") o.bssid = v;
    else if (k === "authentication") o.auth = v;
    else if (k === "cipher") o.cipher = v;
    else if (k === "band") o.band = v;
    else if (k === "channel") o.channel = v;
    else if (k === "signal") o.signal = parseInt(v, 10) || 0;
    else if (k === "radio type") o.radio = v;
    else if (k === "receive rate (mbps)") o.rx = parseInt(v, 10) || 0;
    else if (k === "transmit rate (mbps)") o.tx = parseInt(v, 10) || 0;
    else if (k === "profile") o.profile = v;
  }
  return o;
}

function parseWlanNetworks(text) {
  const nets = [];
  let cur = null;
  for (const line of text.split(/\r?\n/)) {
    let m = line.match(/^SSID\s+(\d+)\s*:\s*(.*)$/);
    if (m) {
      cur = { ssid: m[2].trim(), hidden: !m[2].trim(), auth: "", encryption: "", signal: 0, band: "", channel: "", bssid: "" };
      nets.push(cur);
      continue;
    }
    if (!cur) continue;
    m = line.match(/^\s*BSSID\s+\d+\s*:\s*([0-9a-fA-F:]{17})/);
    if (m) { if (!cur.bssid) cur.bssid = m[1]; continue; }
    if (!/^\s{4,}\S/.test(line)) continue;
    const kv = line.match(/^\s+([A-Za-z][A-Za-z ()/.\-]*?)\s+:\s*(.*?)\s*$/);
    if (!kv) continue;
    const k = kv[1].toLowerCase(), v = kv[2];
    if (k === "authentication") cur.auth = v;
    else if (k === "encryption") cur.encryption = v;
    else if (k === "signal") { const n = parseInt(v, 10) || 0; if (n > cur.signal) cur.signal = n; }
    else if (k === "band") cur.band = v;
    else if (k === "channel") cur.channel = v;
  }
  return nets.filter(n => !n.hidden);
}

function parseWlanProfiles(text) {
  const out = [];
  for (const line of text.split(/\r?\n/)) {
    const m = line.match(/:\s*(.+?)\s*$/);
    if (m && /Profile|配置文件/.test(line)) out.push(m[1]);
  }
  return [...new Set(out)];
}

async function wlanStatus() {
  const r = await netsh("wlan", "show", "interfaces");
  const itf = parseWlanInterface(r.out);
  return itf;
}

/* 有线连接状态：只认有 IPv4 地址的物理以太网口，排除 Wi-Fi、VPN、Hyper-V 等虚拟网卡。
   Windows 的网卡名可能是「以太网」「Ethernet」或「以太网 2」，都覆盖。 */
function ethernetStatus() {
  const nets = os.networkInterfaces();
  let fallback = null;
  for (const name of Object.keys(nets)) {
    if (VIRTUAL_IF.test(name)) continue;
    if (/(wi-?fi|wlan|wireless|无线)/i.test(name)) continue;
    const v4 = (nets[name] || []).find(ni =>
      ni.family === "IPv4" && !ni.internal && !/^169\.254\./.test(ni.address));
    if (!v4) continue;
    const info = { present: true, connected: true, name, address: v4.address, mac: v4.mac || "" };
    if (/(以太网|ethernet|eth\d*|本地连接)/i.test(name)) return info;
    if (!fallback) fallback = info;
  }
  return fallback || { present: false, connected: false, name: "", address: "", mac: "" };
}
/** netsh 只读系统扫描缓存，缓存可能要等几十秒才更新；
    这里先调 wlanapi.dll 的 WlanScan 强制扫一次，再等驱动写回缓存 */
const WLAN_SCAN_PS = path.join(__dirname, "tools", "wlan-scan.ps1");
/* 系统主音量：读/写都走这个脚本（Core Audio COM，见 tools/volume.ps1） */
const VOLUME_PS = path.join(__dirname, "tools", "volume.ps1");
/* 常驻版：一次启动，之后一行命令一个来回，拖动音量条不再卡 */
const VOLUME_DAEMON = path.join(__dirname, "tools", "volume-daemon.ps1");
let volPs = null, volSeq = 0, volBuf = "", volPending = new Map();
function volDaemonStart() {
  if (volPs) return;
  try {
    volPs = spawn("powershell.exe", ["-NoProfile", "-ExecutionPolicy", "Bypass", "-File", VOLUME_DAEMON], {
      windowsHide: true, stdio: ["pipe", "pipe", "pipe"]
    });
  } catch (e) { console.error("[volume] 常驻进程启动失败:", e.message); volPs = null; return; }
  volPs.stdout.setEncoding("utf8");
  volPs.stdout.on("data", chunk => {
    volBuf += chunk;
    let i;
    while ((i = volBuf.indexOf("\n")) >= 0) {
      const line = volBuf.slice(0, i).trim();
      volBuf = volBuf.slice(i + 1);
      const p = line.indexOf("|");
      if (p < 0) continue;
      const id = line.slice(0, p);
      const w = volPending.get(id);
      if (!w) continue;
      volPending.delete(id);
      let d = null;
      try { d = JSON.parse(line.slice(p + 1)); } catch (e) {}
      w(d);
    }
  });
  volPs.stderr.on("data", () => {});
  const die = () => { volPs = null; volPending.forEach(w => w(null)); volPending.clear(); };
  volPs.on("exit", die);
  volPs.on("error", die);
}
function volCall(cmd, timeout = 2500) {
  volDaemonStart();
  if (!volPs) return Promise.resolve(null);
  const id = String(++volSeq);
  return new Promise(resolve => {
    let settled = false;
    const done = d => {
      if (settled) return;
      settled = true;
      volPending.delete(id);
      resolve(d);
    };
    volPending.set(id, done);
    try { volPs.stdin.write(id + " " + cmd + "\n"); } catch (e) { done(null); }
    setTimeout(() => done(null), timeout);
  });
}
async function volumeGet() {
  const d = await volCall("get");
  if (d) return d;
  /* 常驻进程没起来：退回一次性脚本 */
  const r = await runCmd("powershell", ["-NoProfile", "-ExecutionPolicy", "Bypass", "-File", VOLUME_PS], 8000);
  const line = (r.out || "").split(/\r?\n/).filter(x => x.trim().startsWith("{")).pop();
  if (!line) return { ok: false, error: "音量脚本无返回" };
  try { return JSON.parse(line.trim()); } catch (e) { return { ok: false, error: "音量脚本输出异常" }; }
}
async function volumeSet(level) {
  const d = await volCall("set " + level);
  if (d) return d;
  const r = await runCmd("powershell", ["-NoProfile", "-ExecutionPolicy", "Bypass", "-File", VOLUME_PS, "-Action", "set", "-Level", String(level)], 8000);
  const line = (r.out || "").split(/\r?\n/).filter(x => x.trim().startsWith("{")).pop();
  if (!line) return { ok: false, error: "音量脚本无返回" };
  try { return JSON.parse(line.trim()); } catch (e) { return { ok: false, error: "音量脚本输出异常" }; }
}
async function volumeMute(on) {
  const d = await volCall("mute " + (on ? 1 : 0));
  if (d) return d;
  const r = await runCmd("powershell", ["-NoProfile", "-ExecutionPolicy", "Bypass", "-File", VOLUME_PS, "-Action", "mute", "-Mute", on ? "1" : "0"], 8000);
  const line = (r.out || "").split(/\r?\n/).filter(x => x.trim().startsWith("{")).pop();
  if (!line) return { ok: false, error: "音量脚本无返回" };
  try { return JSON.parse(line.trim()); } catch (e) { return { ok: false, error: "音量脚本输出异常" }; }
}
async function forceScan() {
  await runCmd("powershell.exe", ["-NoProfile", "-ExecutionPolicy", "Bypass", "-File", WLAN_SCAN_PS], 20000);
  await new Promise(r => setTimeout(r, 3200));
}
async function wlanScan(force = false) {
  if (force) await forceScan();
  const [scan, prof] = await Promise.all([netsh("wlan", "show", "networks", "mode=bssid"), netsh("wlan", "show", "profiles")]);
  const nets = parseWlanNetworks(scan.out);
  const saved = parseWlanProfiles(prof.out).map(s => s.toLowerCase());
  // 按信号排序，已保存的排前面（跟 tvOS 一致：先给你常用的）
  for (const n of nets) n.saved = saved.includes(n.ssid.toLowerCase());
  nets.sort((a, b) => (b.saved - a.saved) || (b.signal - a.signal));
  return nets;
}

/** 写一个 WLAN profile（新建网络用），返回 profile 名 */
function writeWlanProfile(ssid, opts) {
  const dir = path.join(DATA_DIR, "wifi");
  try { fs.mkdirSync(dir, { recursive: true }); } catch (e) {}
  const esc = s => String(s).replace(/[<>&'"]/g, c => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;", "'": "&apos;", '"': "&quot;" }[c]));
  const hex = Buffer.from(ssid, "utf8").toString("hex").toUpperCase();
  const open = opts.auth === "open" || !opts.password;
  const security = open
    ? `<authEncryption><authentication>open</authentication><encryption>none</encryption><useOneX>false</useOneX></authEncryption>`
    : `<authEncryption><authentication>WPA2PSK</authentication><encryption>AES</encryption><useOneX>false</useOneX></authEncryption>
      <sharedKey><keyType>passPhrase</keyType><protected>false</protected><keyMaterial>${esc(opts.password)}</keyMaterial></sharedKey>`;
  const xml = `<?xml version="1.0"?>
<WLANProfile xmlns="http://www.microsoft.com/networking/WLAN/profile/v1">
  <name>${esc(ssid)}</name>
  <SSIDConfig><SSID><hex>${hex}</hex><name>${esc(ssid)}</name></SSID></SSIDConfig>
  <connectionType>ESS</connectionType>
  <connectionMode>auto</connectionMode>
  <MSM><security>${security}</security></MSM>
</WLANProfile>`;
  const file = path.join(dir, crypto.createHash("md5").update(ssid).digest("hex") + ".xml");
  fs.writeFileSync(file, xml, "utf8");
  return file;
}

async function waitWifi(ssid, ms) {
  const until = Date.now() + ms;
  while (Date.now() < until) {
    const s = await wlanStatus();
    if (/connected/i.test(s.state || "") && (!ssid || s.ssid === ssid)) return s;
    await new Promise(r => setTimeout(r, 1500));
  }
  return await wlanStatus();
}

/* 连接任务：异步跑，前端轮询 /json/net/job 看进度。
   失败自动回滚到切之前的网络——这台机器连着公司网，不能让一次点错把它弄掉线。 */
let netJob = { id: 0, state: "idle", ssid: "", msg: "", rollback: "", at: 0 };
/* /json/net/status 的短缓存（见路由）：缓存的是 Promise，并发请求只跑一次 netsh */
let netStatusCache = null;
function jobUpdate(patch) { Object.assign(netJob, patch, { at: Date.now() }); }

async function wifiConnect(ssidRaw, opts = {}) {
  const ssid = cmdSafe(ssidRaw, 32);
  if (!ssid) return { ok: false, error: "SSID 为空" };
  if (netJob.state === "running") return { ok: false, error: "上一个连接还在进行" };

  const before = await wlanStatus();
  const profiles = parseWlanProfiles((await netsh("wlan", "show", "profiles")).out);
  const saved = profiles.some(p => p.toLowerCase() === ssid.toLowerCase());

  // 企业级（802.1x）不能靠密码连，交给系统设置面板，避免把公司网弄断
  const nets = await wlanScan();
  const target = nets.find(n => n.ssid.toLowerCase() === ssid.toLowerCase());
  const ent = target && /enterprise|802\.1x|eap/i.test(target.auth || "");

  netJob = { id: netJob.id + 1, state: "running", ssid, msg: "正在连接…", rollback: before.ssid || "", at: Date.now() };
  const jobId = netJob.id;

  (async () => {
    try {
      if (!saved) {
        if (ent) {
          jobUpdate({ state: "manual", msg: "企业级网络要在系统里认证" });
          return;
        }
        if (!opts.password && !/open/i.test(target && target.auth || "")) {
          jobUpdate({ state: "needPassword", msg: "需要密码" });
          return;
        }
        const f = writeWlanProfile(ssid, opts);
        const add = await netsh('wlan', 'add', 'profile', 'filename="' + f + '"', 'user=current');
        if (!add.ok && !/already exists|已存在|添加成功|successfully/i.test(add.out)) {
          jobUpdate({ state: "error", msg: "写入配置失败：" + add.out.trim().split(/\r?\n/).pop() });
          return;
        }
      }
      jobUpdate({ msg: "正在连接 " + ssid + "…" });
      await netsh('wlan', 'connect', 'name="' + ssid + '"', 'ssid="' + ssid + '"');
      const st = await waitWifi(ssid, 18000);
      if (/connected/i.test(st.state || "") && st.ssid === ssid) {
        jobUpdate({ state: "ok", msg: "已连接", jobId });
        return;
      }
      // 失败：回滚
      if (before.ssid && before.ssid !== ssid) {
        jobUpdate({ msg: "连接失败，正在回滚到 " + before.ssid + "…" });
        await netsh('wlan', 'connect', 'name="' + cmdSafe(before.profile || before.ssid) + '"', 'ssid="' + cmdSafe(before.ssid) + '"');
        const back = await waitWifi(before.ssid, 15000);
        jobUpdate({
          state: /connected/i.test(back.state || "") && back.ssid === before.ssid ? "rolledback" : "error",
          msg: /connected/i.test(back.state || "") ? "连不上，已回到 " + before.ssid : "连不上，回滚也失败了：" + (back.state || "未知")
        });
      } else {
        jobUpdate({ state: "error", msg: "连不上（密码错或信号太弱）" });
      }
    } catch (e) {
      jobUpdate({ state: "error", msg: String(e && e.message || e) });
    }
  })();

  return { ok: true, job: jobId, rollbackTo: before.ssid || "" };
}

async function btDevices() {
  const ps = `[Console]::OutputEncoding=[Text.Encoding]::UTF8
$d = Get-PnpDevice -Class Bluetooth -ErrorAction SilentlyContinue |
  Where-Object { $_.InstanceId -like '*DEV_*' -and $_.FriendlyName -notmatch '服务|配置文件|枚举器|Profile|Service|Enumerator' }
$d | Select-Object FriendlyName,Status,InstanceId | ConvertTo-Json -Compress`;
  const r = await runCmd("powershell.exe", ["-NoProfile", "-ExecutionPolicy", "Bypass", "-Command", ps], 20000);
  let arr = [];
  try { const j = JSON.parse(r.out.trim() || "[]"); arr = Array.isArray(j) ? j : [j]; } catch (e) {}
  const seen = new Map();
  for (const d of arr) {
    if (!d || !d.FriendlyName) continue;
    // 同一个设备 Windows 会同时暴露 BR/EDR 与 LE 两条节点，按名字去重
    const key = String(d.FriendlyName).toLowerCase();
    const mac = (String(d.InstanceId || "").match(/DEV_([0-9A-Fa-f]{12})/) || [, ""])[1].toUpperCase();
    if (!seen.has(key)) {
      seen.set(key, {
        name: d.FriendlyName,
        mac: mac ? mac.replace(/(..)(?=.)/g, "$1:").toLowerCase() : "",
        status: d.Status === "OK" ? "connected" : "offline"
      });
    }
  }
  return [...seen.values()];
}

/* ---- 上传原始字节（手机端直接把 File 塞进 body，省掉 multipart 解析） ---- */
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
const cache = new Map();                            // cacheKey -> {at, body}
const inflight = new Map();                         // cacheKey -> Promise，合并同一资源的并发请求
const FETCH_TIMEOUT = 15 * 1000;                    // 通用上游请求上限（Apple / 歌词等）
const NM_FETCH_TIMEOUT = 5000;                      // 本机网易云代理，正常应远低于 5s

function cachePut(key, body) {
  /* 简单上限：超过 500 条先清最旧的一半，防止长期运行内存只涨不降 */
  if (cache.size >= 500) {
    const drop = Math.ceil(cache.size / 2);
    let n = 0;
    for (const k of cache.keys()) { cache.delete(k); if (++n >= drop) break; }
  }
  cache.set(key, { at: Date.now(), body });
}

async function getJSON(url, ttl = 10 * 60 * 1000, extraHeaders, cacheKey, timeout = FETCH_TIMEOUT) {
  const key = cacheKey || url;
  if (ttl > 0) {
    const hit = cache.get(key);
    if (hit && Date.now() - hit.at < ttl) return hit.body;
    const running = inflight.get(key);
    if (running) return running;
  }

  const task = (async () => {
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), timeout);
    try {
      const res = await fetch(url, {
        headers: Object.assign({ "user-agent": UA, accept: "application/json" }, extraHeaders || {}),
        signal: ctl.signal
      });
      if (!res.ok) throw new Error("HTTP " + res.status + " " + url);
      return await res.json();
    } catch (e) {
      if (e && e.name === "AbortError") throw new Error("timeout after " + timeout + "ms " + url);
      throw e;
    } finally {
      clearTimeout(timer);
    }
  })();

  if (ttl <= 0) return task;
  inflight.set(key, task);
  try {
    const body = await task;
    cachePut(key, body);
    return body;
  } finally {
    inflight.delete(key);
  }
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

/* 账号模式：self = 自己账号（正常资料库）；friend = 朋友账号（资料库/歌单不同步，
   喜欢只写入朋友账号下名为 musicapi 的专属歌单，持久化在 .nm-mode）
   .nm-mode 保存 { mode, friendUid, friendPid }：记住我们创建的那个 musicapi，
   重登复用；朋友账号原有同名歌单不会被误当成隔离歌单。 */
const NM_MODE_FILE = path.join(__dirname, ".nm-mode");
const NM_FRIEND_PLAYLIST_NAME = "musicapi";
let NM_MODE = "self";
let NM_FRIEND_UID = 0;
let NM_FRIEND_SAVED_PID = "";
try {
  if (fs.existsSync(NM_MODE_FILE)) {
    const raw = fs.readFileSync(NM_MODE_FILE, "utf8").trim();
    if (raw === "self" || raw === "friend") {
      NM_MODE = raw;
    } else if (raw) {
      const st = JSON.parse(raw);
      if (st && (st.mode === "self" || st.mode === "friend")) NM_MODE = st.mode;
      if (st && st.friendUid) NM_FRIEND_UID = Number(st.friendUid) || 0;
      if (st && st.friendPid) NM_FRIEND_SAVED_PID = String(st.friendPid);
    }
  }
} catch (e) {}
function persistNmState() {
  try {
    fs.writeFileSync(NM_MODE_FILE, JSON.stringify({ mode: NM_MODE, friendUid: NM_FRIEND_UID, friendPid: NM_FRIEND_SAVED_PID }), "utf8");
  } catch (e) {}
}
function saveNmMode(mode) {
  NM_MODE = mode === "friend" ? "friend" : "self";
  persistNmState();
}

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
  /* 时间戳只用于绕过网易服务端缓存（ttl=0 的实时接口）。
     ttl>0 的接口以前也带时间戳，导致本机 cache 的 URL 每次都不同、
     60s 缓存从未命中，首页每次进来都重新打 5 个上游接口。 */
  if (ttl <= 0) q.set("timestamp", Date.now());
  const keyQ = new URLSearchParams(q);
  keyQ.delete("timestamp");
  keyQ.delete("cookie");
  const cacheKey = NM_BASE + p + "?" + keyQ.toString();

  let lastErr;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const body = await getJSON(`${NM_BASE}${p}?${q}`, ttl, null, cacheKey, NM_FETCH_TIMEOUT);
      if (body && body.code && body.code !== 200) {
        const e = new Error(body.message || body.msg || "netease " + body.code);
        e.code = body.code;
        throw e;
      }
      return body;
    } catch (e) {
      lastErr = e;
      const msg = String((e && e.message) || e);
      const transient = /timeout|ECONNREFUSED|ECONNRESET|ETIMEDOUT|EAI_AGAIN|ENOTFOUND|fetch failed|socket hang up|HTTP 5\d\d/i.test(msg);
      if (!transient || attempt === 1) throw e;
      /* API 3000 冷启动/短暂抖动：退避后重试，避免首页直接变成空货架 */
      await new Promise(r => setTimeout(r, 260));
    }
  }
  throw lastErr;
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
      albumId: al.id ? String(al.id) : "",
      artwork: { url: nmPic(al.picUrl || s0.picUrl || "") },
      durationInMillis: s.dt || s.duration || 0
    }
  };
}

/* 首页：流动歌曲墙（推荐歌单 / 货架卡片已下线）
   把推荐歌单里的前排曲目按轮询交错合并、按歌曲 id 去重成一份连续歌单池，
   每个歌曲直接对应一张流动封面，点击即播；不再返回任何歌单卡片。
   1) 组合结果短缓存 20s，重复进入/并发请求不再重复打网易云；
   2) 推荐歌单列表失败时用公共热门歌单兜底；歌单详情个别失败保留其它来源；
   3) 歌曲不足时再用新歌/热歌补足，仍失败则回退上一次成功结果。 */
const NM_HOME_TTL = 20 * 1000;
const NM_FLOW_PLAYLISTS = 8;   // 最多融合的推荐歌单数
const NM_FLOW_PER_PL = 12;     // 每个歌单最多取前排曲目数
const NM_FLOW_MAX = 72;        // 首页歌曲池上限（3 行 × 24 张，墙面两段循环共 144 个节点）
let nmHomeCache = null;       // { at, data }
let nmHomeLastGood = null;
let nmHomeLastGoodAt = 0;
let nmHomeInflight = null;

async function buildNmHome() {
  const fails = [];
  let playlists = [];
  try {
    const rec = await nm("/personalized", { limit: NM_FLOW_PLAYLISTS }, 5 * 60 * 1000);
    playlists = rec.result || [];
  } catch (e) { fails.push("personalized: " + String(e && e.message || e)); }

  /* 推荐接口偶发失败时用公共热歌榜兜底，保证首屏仍有内容 */
  if (!playlists.length) {
    try {
      const hot = await nm("/top/playlist", { order: "hot", limit: NM_FLOW_PLAYLISTS, total: true }, 2 * 60 * 1000);
      playlists = hot.playlists || [];
    } catch (e) { fails.push("hot: " + String(e && e.message || e)); }
  }
  playlists = playlists.filter(p => p && (p.id || p.coverImgUrl)).slice(0, NM_FLOW_PLAYLISTS);

  /* 并行取每个歌单的曲目详情（10 分钟缓存，首页 20s 刷新不会反复打上游） */
  const parts = await Promise.allSettled(playlists.map(p =>
    nm("/playlist/detail", { id: p.id }, 10 * 60 * 1000)
  ));
  const lists = [];
  parts.forEach((r, i) => {
    if (r.status !== "fulfilled") {
      fails.push("pl" + (playlists[i] && playlists[i].id) + ": " + String(r.reason && r.reason.message || r.reason));
      return;
    }
    const p = (r.value && r.value.playlist) || {};
    const arr = (p.tracks || []).slice(0, NM_FLOW_PER_PL).map(nmSongCard).filter(s =>
      s && s.id && s.attributes && s.attributes.name && s.attributes.artwork && s.attributes.artwork.url
    );
    if (arr.length) lists.push(arr);
  });

  /* 轮询交错合并：第一名来自各歌单的第一首，第二名来自各歌单第二首……真正“大融合” */
  const seen = new Set();
  const songs = [];
  for (let round = 0; round < NM_FLOW_PER_PL && songs.length < NM_FLOW_MAX; round++) {
    for (let j = 0; j < lists.length && songs.length < NM_FLOW_MAX; j++) {
      const t = lists[j][round];
      if (!t) continue;
      const sid = String(t.id);
      if (seen.has(sid)) continue;
      seen.add(sid);
      songs.push(t);
    }
  }

  /* 歌单详情整批失败或数量太少时，用新歌/热歌补足，避免首屏只有零星几张封面 */
  if (songs.length < 24) {
    const add = arr => (arr || []).forEach(s => {
      if (!s || !s.attributes || !s.attributes.name) return;
      const art = s.attributes.artwork && s.attributes.artwork.url;
      const sid = String(s.id || "");
      if (!sid || !art || seen.has(sid) || songs.length >= NM_FLOW_MAX) return;
      seen.add(sid);
      songs.push(s);
    });
    try {
      const nw = await nm("/personalized/newsong", { limit: 30 }, 2 * 60 * 1000);
      add((nw.result || []).map(nmSongCard));
    } catch (e) { fails.push("newsong: " + String(e && e.message || e)); }
    if (songs.length < 24) {
      try {
        const top = await nm("/top/song", { type: 0 }, 2 * 60 * 1000);
        add((top.data || []).map(nmSongCard));
      } catch (e) { fails.push("top/song: " + String(e && e.message || e)); }
    }
  }

  const flow = { id: "flow", title: "为你推荐", style: "flow", items: songs };
  if (fails.length) console.log("[nm/home] " + fails.length + " 个上游接口失败，已融合 " + songs.length + " 首歌曲 · " + fails.join(" | "));
  return { storefront: "cn", source: "netease", loggedIn: !!NM_COOKIE, mode: NM_MODE, shelves: [], flow, failed: fails.length, cachedAt: Date.now() };
}

async function nmHome() {
  if (nmHomeCache && Date.now() - nmHomeCache.at < NM_HOME_TTL) return nmHomeCache.data;
  if (nmHomeInflight) return nmHomeInflight;

  const p = (async () => {
    const data = await buildNmHome();
    /* 首页只保留「流动歌曲墙」，歌曲池非空且够撑起墙面才算可用；
       失败不能按成功缓存 20s，否则页面会一直停在残缺首页。 */
    const usable = !!(data.flow && data.flow.items && data.flow.items.length >= 8);
    if (usable) {
      nmHomeCache = { at: Date.now(), data };
      nmHomeLastGood = data;
      nmHomeLastGoodAt = Date.now();
      return data;
    }
    if (nmHomeLastGood && Date.now() - nmHomeLastGoodAt < 10 * 60 * 1000) {
      console.log("[nm/home] 本次仅融合 " + ((data.flow && data.flow.items) || []).length + " 首，回退上次成功结果");
      return Object.assign({}, nmHomeLastGood, { stale: true, cachedAt: Date.now() });
    }
    return Object.assign({}, data, { error: "网易云接口暂时不可用" });
  })();

  nmHomeInflight = p;
  p.finally(() => { if (nmHomeInflight === p) nmHomeInflight = null; }).catch(() => {});
  return p;
}

async function nmSearch(term, limit = 30) {
  /* /search 的 type 是网易云那套编号：1 单曲、10 专辑、1000 歌单。
     以前写成 10，拿到的是专辑，界面上就变成一堆"专辑封面"。 */
  const grab = async (ep, type) => {
    const d = await nm(ep, { keywords: term, limit, type }, 0).catch(() => ({}));
    return ((d.result || {}).songs || []).map(nmSongCard);
  };
  let songs = await grab("/search", 1);
  if (!songs.length) songs = await grab("/cloudsearch", 1);   // 老接口没结果时换一个再试
  if (songs.length) {
    /* /search 的单曲是精简结构：只有 album.picId，没有封面 URL、没有歌手，
       这里按 id 再取一次标准详情补全（顺便拿到时长） */
    try {
      const full = await nmSongsByIds(songs.map(s => s.id).slice(0, 100));
      const byId = new Map(full.map(s => [String(s.id), s]));
      songs = songs.map(s => {
        const f = byId.get(String(s.id));
        return f ? Object.assign({}, s, { attributes: f.attributes }) : s;
      });
    } catch (e) {}
    return songs;
  }
  /* 真的一首单曲都没有（生僻词）才退回歌单，至少让用户点得进去 */
  const d3 = await nm("/search", { keywords: term, limit, type: 1000 }, 0).catch(() => ({}));
  return ((d3.result || {}).playlists || []).map(p => nmCard("pl:" + p.id, p.name, p.creator ? p.creator.nickname : "", p.coverImgUrl, ""));
}

async function nmDetail(id) {
  const [kind, raw] = String(id).split(":");
  if (kind === "ar") {
    /* 艺人页：热门 50 首直接放成曲目列表，别让"艺人"点进去只是个空壳 */
    const d = await nm("/artists", { id: raw }, 60 * 1000);
    const a = d.artist || {};
    const hot = (d.hotSongs || []).map(nmSongCard);
    return {
      album: nmCard(id, a.name || "艺人", (a.alias || []).join(" / ") || "艺人", a.img1v1Url || a.picUrl, hot.length + " 首热门"),
      tracks: hot
    };
  }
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

/* ================= 资料库（登录账号） =================
   自己账号（mode=self）：专辑/艺人收藏（/album/sublist、/artist/sublist）+ 红心喜欢
     （/likelist + /song/detail 分批补字段）；收藏专辑为空时用喜欢的歌所属专辑兜底。
   朋友账号（mode=friend）：只从专属歌单 musicapi 取歌曲，不读取朋友原有歌单/收藏/红心；
     首次进入朋友模式时创建（或复用 .nm-mode 记住的）musicapi，喜欢/取消同时写歌单和红心。
   首页「我的歌单」货架已下线，不再拉 /user/playlist 分歌单。 */
let nmUid = 0;
let nmFriendPid = "";
let nmFriendPidUid = 0;
function resetNmFriend() { nmFriendPid = ""; nmFriendPidUid = 0; }
async function nmSelf() {
  if (nmUid) return nmUid;
  const a = await nm("/user/account", {}, 5 * 60 * 1000).catch(() => ({}));
  nmUid = (a.profile && a.profile.userId) || 0;
  return nmUid;
}

async function nmSongsByIds(ids) {
  const out = [];
  const uniq = Array.from(new Set((ids || []).map(String))).filter(Boolean);
  for (let i = 0; i < uniq.length; i += 200) {
    const chunk = uniq.slice(i, i + 200);
    const d = await nm("/song/detail", { ids: chunk.join(",") }, 60 * 1000).catch(() => ({ songs: [] }));
    (d.songs || []).forEach(s => out.push(nmSongCard(s)));
  }
  return out;
}

/* 朋友账号专属歌单 musicapi：登录后立即创建；
   重登只复用 .nm-mode 里记住的、由本应用创建的那个歌单（朋友原有同名歌单不算） */
async function nmFriendEnsure(force) {
  if (!NM_COOKIE) throw new Error("not logged in");
  const uid = await nmSelf();
  if (!uid) throw new Error("无法获取网易云账号");
  if (!force && nmFriendPid && nmFriendPidUid === uid) return nmFriendPid;
  const pls = await nm("/user/playlist", { uid, limit: 200 }, 0);
  const own = (pls.playlist || []).filter(p => p && p.id && String((p.creator || {}).userId || "") === String(uid));
  let pid = "";
  if (NM_FRIEND_UID === uid && NM_FRIEND_SAVED_PID) {
    const hit = own.find(p => String(p.id) === String(NM_FRIEND_SAVED_PID));
    if (hit) pid = String(hit.id);
  }
  if (!pid) {
    const cr = await nm("/playlist/create", { name: NM_FRIEND_PLAYLIST_NAME, privacy: "0" }, 0);
    pid = String((cr && (cr.id || (cr.playlist && cr.playlist.id))) || "");
    if (!pid) throw new Error("创建 musicapi 歌单失败");
    NM_FRIEND_UID = uid;
    NM_FRIEND_SAVED_PID = pid;
    persistNmState();
  }
  nmFriendPid = pid;
  nmFriendPidUid = uid;
  return pid;
}

/* 上游 playlist/tracks 会把请求结果再包一层 body，这里统一识别两层里的业务码，避免失败被当成成功 */
async function nmPlaylistOp(op, pid, trackId) {
  const r = await nm("/playlist/tracks", { op, pid, tracks: trackId }, 0);
  const inner = (r && r.body) || r || {};
  const code = Number(inner.code != null ? inner.code : (r && r.code != null ? r.code : 200));
  if (code && code !== 200) throw new Error(inner.message || inner.msg || ("歌单操作失败(" + op + ")"));
  return r;
}

async function nmFriendSongs() {
  const pid = await nmFriendEnsure();
  const all = await nm("/playlist/track/all", { id: pid, limit: 1000 }, 0).catch(() => ({ songs: [] }));
  /* 歌单按加入先后排序；资料库「最近喜欢」在前，所以倒序返回 */
  const cards = (all.songs || []).map(nmSongCard).reverse();
  return { pid, cards, likedIds: cards.map(s => String(s.id)) };
}

async function nmLibrary() {
  if (!NM_COOKIE) return { loggedIn: false, mode: NM_MODE, playlists: [], albums: [], artists: [], liked: [], likedIds: [] };
  const uid = await nmSelf();
  if (NM_MODE === "friend") {
    const fr = await nmFriendSongs();
    /* 朋友模式的专辑只从 musicapi 歌单里归纳，不读取朋友原有收藏专辑 */
    const seen = new Set();
    const albums = [];
    fr.cards.forEach(s => {
      const a = s.attributes || {};
      const alId = a.albumId;
      if (!alId || seen.has(alId)) return;
      seen.add(alId);
      albums.push({ id: "al:" + alId, name: a.albumName || a.name, sub: a.artistName, art: artOf2(a) });
    });
    return {
      loggedIn: true, mode: "friend", uid, playlistId: fr.pid, playlistName: NM_FRIEND_PLAYLIST_NAME,
      playlists: [], albums, albumNote: albums.length ? "来自喜欢的歌" : "", artists: [], liked: fr.cards, likedIds: fr.likedIds
    };
  }
  const [likes, alSub, arSub] = await Promise.all([
    nm("/likelist", { uid }, 30 * 1000).catch(() => ({ ids: [] })),
    nm("/album/sublist", { limit: 100 }, 60 * 1000).catch(() => ({})),
    nm("/artist/sublist", { limit: 100 }, 60 * 1000).catch(() => ({ data: [] }))
  ]);
  const likedIds = (likes.ids || []).map(String);
  const liked = await nmSongsByIds(likedIds.slice(0, 300));

  const subAlbums = ((alSub.data || [])).map(a => ({
    id: "al:" + a.id, name: a.name, sub: (a.artists || []).map(x => x.name).join(" / "),
    art: nmPic(a.picUrl)
  }));
  // 收藏专辑为 0 时（这台账号就是这种情况），从喜欢的歌里提取专辑
  let albums = subAlbums, albumNote = "收藏";
  if (!albums.length) {
    const seen = new Set();
    albums = [];
    liked.forEach(s => {
      const a = s.attributes || {};
      const alId = a.albumId;
      if (!alId || seen.has(alId)) return;
      seen.add(alId);
      albums.push({ id: "al:" + alId, name: a.albumName || a.name, sub: a.artistName, art: artOf2(a) });
    });
    albumNote = "来自喜欢的歌";
  }

  const artists = ((arSub.data || [])).map(a => ({
    id: a.id, name: a.name, sub: "艺人", art: nmPic(a.picUrl || (a.img1v1Url || ""))
  }));

  return { loggedIn: true, mode: "self", uid, playlists: [], albums, albumNote, artists, liked, likedIds };
}

const artOf2 = a => (a && a.artwork && a.artwork.url) || "";

const nmAudioCache = new Map();
const nmAudioPending = new Map();
async function nmAudio(id) {
  // 播放一首歌会先 /json/preview、再由 <audio> 请求 /audio；两次都打网易云
  // 很容易触发限流/风控，第二次拿不到 URL 就表现成「音源播放失败」。
  // 成功结果短缓存 2 分钟，并发请求合并成一次。
  const hit = nmAudioCache.get(id);
  if (hit && Date.now() - hit.at < 120000) return hit.val;
  const pending = nmAudioPending.get(id);
  if (pending) return pending;
  const p = (async () => {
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
  })();
  nmAudioPending.set(id, p);
  try {
    const out = await p;
    if (out.url) nmAudioCache.set(id, { at: Date.now(), val: out });
    return out;
  } finally {
    nmAudioPending.delete(id);
  }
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

/* ---------------- 封面代理：同源后才能取色 ----------------
   两级持久缓存（只缓存完整读取成功的图片，坏图/占位图不落盘）：
   1) 进程内 LRU：最多 240 张 / 32MB，服务常驻时二次进入直接内存命中；
   2) data/img-cache 磁盘缓存：服务重启或换浏览器 profile 后仍从本地读，
      响应给浏览器 30 天 immutable 缓存，下次进主页不再逐个回源网易云 CDN。 */
const IMG_MEM_MAX = 240;
const IMG_MEM_BYTES = 32 * 1024 * 1024;
const IMG_DISK_MAX = 1200;
const IMG_DISK_KEEP = 800;
const IMG_MAX_BYTES = 8 * 1024 * 1024;
const imgMem = new Map();          // key -> { buf, type, at }
let imgMemBytes = 0;
const imgInflight = new Map();     // key -> Promise<{ buf, type }>
let imgPruneStarted = false;

function imgSniffMime(buf, fallback) {
  if (buf && buf.length >= 12) {
    if (buf[0] === 0xff && buf[1] === 0xd8) return "image/jpeg";
    if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) return "image/png";
    if (buf.toString("ascii", 0, 4) === "RIFF" && buf.toString("ascii", 8, 12) === "WEBP") return "image/webp";
    if (buf.toString("ascii", 0, 4) === "GIF8") return "image/gif";
  }
  const s = String(fallback || "").split(";")[0].trim().toLowerCase();
  return /^image\//.test(s) ? s : "";
}
function imgMemGet(key) {
  const it = imgMem.get(key);
  if (!it) return null;
  imgMem.delete(key);
  imgMem.set(key, it);   // 最近使用挪到队尾
  return it;
}
function imgMemPut(key, val) {
  const prev = imgMem.get(key);
  if (prev) { imgMemBytes -= prev.buf.length; imgMem.delete(key); }
  imgMem.set(key, val);
  imgMemBytes += val.buf.length;
  while (imgMem.size > IMG_MEM_MAX || imgMemBytes > IMG_MEM_BYTES) {
    const first = imgMem.keys().next().value;
    if (first === undefined) break;
    const old = imgMem.get(first);
    imgMem.delete(first);
    if (old) imgMemBytes -= old.buf.length;
  }
}
function imgDiskPath(key) { return path.join(IMG_CACHE_DIR, key + ".img"); }
async function imgDiskGet(key) {
  try {
    const buf = await fs.promises.readFile(imgDiskPath(key));
    if (!buf || !buf.length) return null;
    return { buf, type: imgSniffMime(buf, "image/jpeg") };
  } catch (e) { return null; }
}
async function imgDiskPut(key, buf) {
  if (!buf || !buf.length || buf.length > IMG_MAX_BYTES) return;
  const file = imgDiskPath(key);
  const tmp = file + "." + process.pid + ".tmp";
  try {
    await fs.promises.mkdir(IMG_CACHE_DIR, { recursive: true });
    await fs.promises.writeFile(tmp, buf);
    try { await fs.promises.rename(tmp, file); }
    catch (e) { try { await fs.promises.unlink(tmp); } catch (_) {} }
  } catch (e) { try { await fs.promises.unlink(tmp); } catch (_) {} }
}
function imgCachePrune() {
  if (imgPruneStarted) return;
  imgPruneStarted = true;
  (async () => {
    try {
      const names = (await fs.promises.readdir(IMG_CACHE_DIR)).filter(n => /^[0-9a-f]{40}\.img$/.test(n));
      if (names.length <= IMG_DISK_MAX) return;
      const rows = (await Promise.all(names.map(async n => {
        try { const st = await fs.promises.stat(path.join(IMG_CACHE_DIR, n)); return { n, t: st.mtimeMs }; }
        catch (e) { return null; }
      }))).filter(Boolean).sort((a, b) => a.t - b.t);
      const drop = rows.slice(0, Math.max(0, rows.length - IMG_DISK_KEEP));
      await Promise.all(drop.map(r => fs.promises.unlink(path.join(IMG_CACHE_DIR, r.n)).catch(() => {})));
    } catch (e) {}
  })();
}
async function imgLoadCached(key) {
  const mem = imgMemGet(key);
  if (mem) return { buf: mem.buf, type: mem.type, hit: "mem" };
  const disk = await imgDiskGet(key);
  if (disk) {
    imgMemPut(key, { buf: disk.buf, type: disk.type, at: Date.now() });
    return { buf: disk.buf, type: disk.type, hit: "disk" };
  }
  return null;
}

async function proxyImage(u, res, width) {
  try {
    let target;
    try { target = new URL(u); } catch { res.writeHead(400).end("bad url"); return; }
    if (!/(^|\.)(mzstatic|music\.126\.net|126\.net|127\.net)$/.test(target.hostname)) { res.writeHead(403).end("forbidden"); return; }
    /* 首页 78 张 1080px 封面同时解码会顶出 100ms 级长任务；按 CDN 自己的
       缩图参数取小图（网易云 param=NyN，Apple ...NxNbb.jpg），显示尺寸不变。 */
    const w = Math.max(0, Math.min(1024, parseInt(width, 10) || 0));
    if (w) {
      if (/music\.126\.net$/.test(target.hostname)) target.searchParams.set("param", w + "y" + w);
      else if (/mzstatic/.test(target.hostname)) target.pathname = target.pathname.replace(/\d+x\d+bb/, w + "x" + w + "bb");
    }
    const key = crypto.createHash("sha1").update(target.href).digest("hex");
    let out = await imgLoadCached(key);
    let hit = out && out.hit;
    if (!out) {
      let p = imgInflight.get(key);
      if (!p) {
        p = (async () => {
          const referer = /126\.net$/.test(target.hostname) ? "https://music.163.com/" : "https://music.apple.com/";
          let r;
          try {
            r = await fetch(target, {
              headers: { "user-agent": UA, referer },
              signal: AbortSignal.timeout(8000)
            });
          } catch (e) {
            const err = new Error("fetch failed");
            err.upstream = true;
            err.detail = e && e.message;
            throw err;
          }
          if (!r.ok) {
            const err = new Error("upstream HTTP " + r.status);
            err.status = r.status;
            throw err;
          }
          /* 必须先把图完整读进内存再回 200。之前先 writeHead(200) 再 await arrayBuffer()，
             大图（播放页 1024 封面）上游超时/断流时会变成「200 + 空 body」，浏览器把
             这张空图缓存 24h，播放页封面就一直空白；小图通常来不及超时所以没事。 */
          const buf = Buffer.from(await r.arrayBuffer());
          if (!buf.length || buf.length > IMG_MAX_BYTES) {
            const err = new Error("bad image size " + buf.length);
            err.upstream = true;
            throw err;
          }
          const type = imgSniffMime(buf, r.headers.get("content-type") || "image/jpeg");
          if (!type) {
            const err = new Error("upstream is not an image");
            err.upstream = true;
            throw err;
          }
          imgMemPut(key, { buf, type, at: Date.now() });
          await imgDiskPut(key, buf);
          imgCachePrune();
          return { buf, type };
        })();
        imgInflight.set(key, p);
        p.finally(() => { if (imgInflight.get(key) === p) imgInflight.delete(key); }).catch(() => {});
      }
      try {
        out = await p;
        hit = "net";
      } catch (e) {
        if (e && e.status) {
          try { res.writeHead(e.status, { "cache-control": "no-store" }).end(); } catch (_) {}
          return;
        }
        // 网络抖动 / DNS 解析不了封面 CDN：这一张图挂了就回个占位色块，别把整个服务带崩
        console.error("[img] fetch failed " + target.hostname + ": " + (e && (e.detail || e.message) || e));
        try {
          res.writeHead(502, { "content-type": "image/svg+xml", "cache-control": "no-store" });
          res.end('<svg xmlns="http://www.w3.org/2000/svg" width="300" height="300"><rect width="300" height="300" fill="#1a1a1e"/></svg>');
        } catch (_) {}
        return;
      }
    }
    res.writeHead(200, {
      "content-type": out.type || "image/jpeg",
      "content-length": out.buf.length,
      "cache-control": "public, max-age=2592000, immutable",
      "x-img-cache": hit || "net"
    });
    res.end(out.buf);
  } catch (e) {
    console.error("[img] handler error: " + (e && e.message || e));
    try { res.writeHead(500).end(); } catch (_) {}
  }
}

const MIME = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".json": "application/json; charset=utf-8", ".svg": "image/svg+xml", ".png": "image/png", ".ico": "image/x-icon" };

function readBody(req) {
  return new Promise(resolve => {
    let b = "";
    req.on("data", c => { b += c; if (b.length > 1e6) req.destroy(); });
    req.on("end", () => {
      try { resolve(JSON.parse(b || "{}")); } catch { resolve({}); }
    });
  });
}

/* 兜底：单个请求的网络错误不许把整个服务带走（给别人用时网络环境不可控） */
process.on("unhandledRejection", e => {
  console.error("[unhandledRejection] " + (e && e.stack || e));
});
process.on("uncaughtException", e => {
  console.error("[uncaughtException] " + (e && e.stack || e));
});

const server = http.createServer(async (req, res) => {
  const u = new URL(req.url, "http://127.0.0.1:" + PORT);
  try {
    /* ---- 心跳：页面每秒报一次，页面没了后端自己收摊（详见下方 watchdog） ---- */
    if (u.pathname === "/json/ping") {
      lastPing = Date.now();
      everPinged = true;
      return json(res, { ok: true });
    }
    if (u.pathname === "/json/alive") {
      // SSE 长连接：比心跳更可靠，窗口最小化也断不了，窗口销毁才断
      res.writeHead(200, {
        "Content-Type": "text/event-stream; charset=utf-8",
        "Cache-Control": "no-cache, no-store",
        "Connection": "keep-alive",
        "X-Accel-Buffering": "no"
      });
      res.write(": alive\n\n");
      aliveClients.add(res);
      lastPing = Date.now(); everPinged = true;
      const beat = setInterval(() => { try { res.write(": p\n\n"); } catch (e) {} }, 15000);
      const drop = () => { clearInterval(beat); aliveClients.delete(res); };
      req.on("close", drop);
      req.on("error", drop);
      res.on("close", drop);
      return;
    }

    /* ---- Apple TV 应用：keke1 真实片源（目录 / 详情 / m3u8 与分片转发） ---- */
    if (await appletv.handleAppletv(u, req, res)) return;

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
      return json(res, { loggedIn: !!NM_COOKIE, nickname: nick, mode: NM_MODE });
    }
    /* 账号模式切换：self 自己账号 / friend 朋友账号；未登录时先记住选择，登录成功后生效 */
    if (u.pathname === "/json/nm/mode") {
      const mode = (u.searchParams.get("mode") || "").trim().toLowerCase();
      if (mode !== "self" && mode !== "friend") return json(res, { ok: false, error: "bad mode" }, 400);
      const prevMode = NM_MODE;
      saveNmMode(mode);
      resetNmFriend();
      let playlistId = "";
      let err = "";
      if (NM_COOKIE && NM_MODE === "friend") {
        try { playlistId = await nmFriendEnsure(true); }
        catch (e) {
          err = String(e.message || e);
          saveNmMode(prevMode);
          resetNmFriend();
        }
      }
      nmHomeCache = null;
      nmHomeLastGood = null;
      nmHomeLastGoodAt = 0;
      return json(res, { ok: !err, mode: NM_MODE, playlistId, error: err });
    }
    // Aerial 主页「Windows 桌面」磁贴：把这个全屏窗口收起来，露出系统桌面
    if (u.pathname === "/json/minimize" || u.pathname === "/json/aerial/show") {
      const action = u.pathname === "/json/minimize" ? "minimize" : "show";
      // 优先敲启动器的常驻控制口（毫秒级）；连不上才回落到 powershell
      const fast = await ctlFast(action);
      if (fast) return json(res, { ok: fast !== "nowindow", state: fast, via: "launcher" });
      return await new Promise(resolve => {
        execFile("powershell.exe",
          ["-NoProfile", "-ExecutionPolicy", "Bypass", "-File", path.join(__dirname, "tools", "aerial-window.ps1"), "-Action", action],
          { windowsHide: true, timeout: 8000 },
          (err, so) => {
            const out = String(so || "").trim();
            json(res, { ok: !err && out !== "nowindow", state: out, via: "ps1" });
            resolve();
          });
      });
    }
    if (u.pathname === "/json/nm/qr") {
      const k = await nm("/login/qr/key", {}, 0);
      const key = k.data.unikey;
      const q = await nm("/login/qr/create", { key, qrimg: true }, 0);
      return json(res, { key, img: q.data.qrimg });
    }
    if (u.pathname === "/json/nm/qr/check") {
      const key = u.searchParams.get("k") || "";
      const wantMode = (u.searchParams.get("mode") || "").trim().toLowerCase();
      const c = await getJSON(`${NM_BASE}/login/qr/check?key=${encodeURIComponent(key)}&timestamp=${Date.now()}`, 0);
      // 803 = 授权成功，网易把会话 cookie 放在返回里
      if (c.code === 803) {
        const ck = cleanCookie(c.cookie || "");
        if (ck) {
          NM_COOKIE = ck;
          try { fs.writeFileSync(NM_COOKIE_FILE, ck, "utf8"); } catch (e) {}
          if (wantMode === "self" || wantMode === "friend") saveNmMode(wantMode);
          cache.clear();
          nmUid = 0;
          resetNmFriend();
          nmHomeCache = null;
          nmHomeLastGood = null;
          nmHomeLastGoodAt = 0;
        }
        let nick = "";
        try {
          const d = await nm("/user/account", {}, 0);
          nick = (d.profile || {}).nickname || "";
          if (d.profile && d.profile.userId) nmUid = d.profile.userId;
        } catch (e) {}
        /* 朋友账号模式：登录成功立刻创建（或复用）musicapi 歌单 */
        let friendErr = "";
        if (NM_COOKIE && NM_MODE === "friend") {
          try { await nmFriendEnsure(true); }
          catch (e) { friendErr = String(e.message || e); }
        }
        return json(res, { state: "ok", nickname: nick, mode: NM_MODE, friendError: friendErr });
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
        if (NM_MODE === "friend") {
          /* 朋友模式：喜欢 = 往 musicapi 歌单加歌 + 在网易云点红心；
             取消 = 从歌单删歌 + 取消网易云红心。两步任一失败都回滚，避免状态分叉 */
          const pid = await nmFriendEnsure();
          const op = like === "true" ? "add" : "del";
          await nmPlaylistOp(op, pid, id);
          try {
            await nm("/like", { id, like, timestamp: Date.now() }, 0);
          } catch (e) {
            await nmPlaylistOp(op === "add" ? "del" : "add", pid, id).catch(() => {});
            throw e;
          }
          return json(res, { ok: true, mode: "friend", playlistId: pid });
        }
        await nm("/like", { id, like, timestamp: Date.now() }, 0);
        return json(res, { ok: true, mode: "self" });
      } catch (e) {
        return json(res, { ok: false, error: String(e.message || e) });
      }
    }
    if (u.pathname === "/json/nm/logout") {
      NM_COOKIE = "";
      try { fs.writeFileSync(NM_COOKIE_FILE, "", "utf8"); } catch (e) {}
      saveNmMode("self");
      cache.clear();
      nmUid = 0;
      resetNmFriend();
      nmHomeCache = null;
      nmHomeLastGood = null;
      nmHomeLastGoodAt = 0;
      return json(res, { ok: true });
    }

    if (u.pathname === "/json/home") return json(res, await home());

    /* 资料库：一次把歌单/收藏/喜欢都取回来，前端只发一个请求 */
    if (u.pathname === "/json/nm/library") {
      try { return json(res, await nmLibrary()); }
      catch (e) { return json(res, { ok: false, loggedIn: !!NM_COOKIE, error: String(e.message || e), playlists: [], albums: [], artists: [], liked: [], likedIds: [] }); }
    }
    /* 喜欢列表：只拿歌曲卡片（资料库「歌曲」与点喜欢共用） */
    if (u.pathname === "/json/nm/liked") {
      try {
        if (NM_MODE === "friend") {
          const fr = await nmFriendSongs();
          return json(res, { ok: true, mode: "friend", ids: fr.likedIds, songs: fr.cards });
        }
        const uid = await nmSelf();
        const lk = await nm("/likelist", { uid }, 30 * 1000).catch(() => ({ ids: [] }));
        const songs = await nmSongsByIds((lk.ids || []).slice(0, 300));
        return json(res, { ok: true, mode: "self", ids: lk.ids || [], songs });
      } catch (e) { return json(res, { ok: false, error: String(e.message || e), ids: [], songs: [] }); }
    }
    /* 歌单全量曲目：从歌单播放时队列要是整单，不能只有首屏那几首 */
    if (u.pathname === "/json/nm/playlist") {
      try {
        const id = u.searchParams.get("id") || "";
        const d = await nm("/playlist/detail", { id }, 60 * 1000);
        const p = (d.playlist) || {};
        let songs = (p.tracks || []).map(nmSongCard);
        if (!songs.length) {
          const all = await nm("/playlist/track/all", { id, limit: 500 }, 60 * 1000).catch(() => ({ songs: [] }));
          songs = (all.songs || []).map(nmSongCard);
        }
        return json(res, {
          ok: true,
          name: p.name || "歌单",
          art: nmPic(p.coverImgUrl),
          creator: (p.creator || {}).nickname || "",
          songs
        });
      } catch (e) { return json(res, { ok: false, error: String(e.message || e), songs: [] }); }
    }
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
      const headers = { "user-agent": UA, referer: "https://music.163.com/" };
      if (req.headers.range) headers.range = req.headers.range;
      const getUrl = async (fresh) => {
        if (fresh) { nmAudioCache.delete(id); nmAudioPending.delete(id); }
        try { return (await nmAudio(id)).url; } catch (e) { return ""; }
      };
      const open = async (url) => {
        const ac = new AbortController();
        const timer = setTimeout(() => ac.abort(), 20000);
        try {
          return await fetch(url, { headers, signal: ac.signal });
        } finally {
          clearTimeout(timer);
        }
      };
      let url = await getUrl(false);
      if (!url) { res.writeHead(404).end("no source"); return; }
      let r = null;
      try {
        r = await open(url);
      } catch (e) {
        res.writeHead(504).end("upstream timeout");
        return;
      }
      if (!r.ok) {
        /* 网易云给的直链偶尔会 403/404（过期或换了出口 IP）；强制刷新一次
           音源地址再试，避免用户看到一次「音源播放失败」就整首不能放。 */
        try { r.body && r.body.cancel(); } catch (e) {}
        console.error("[audio] upstream " + r.status + " id=" + id + ", refreshing source");
        url = await getUrl(true);
        if (!url) { res.writeHead(404).end("no source"); return; }
        try {
          r = await open(url);
        } catch (e) {
          res.writeHead(504).end("upstream timeout");
          return;
        }
        if (!r.ok) { res.writeHead(502).end("upstream " + r.status); return; }
      }
      res.writeHead(r.status, {
        "content-type": r.headers.get("content-type") || "audio/mpeg",
        "accept-ranges": r.headers.get("accept-ranges") || "bytes",
        ...(r.headers.get("content-range") ? { "content-range": r.headers.get("content-range") } : {}),
        ...(r.headers.get("content-length") ? { "content-length": r.headers.get("content-length") } : {}),
        "cache-control": "no-store"
      });
      /* 直接边下边发：一首歌 8~15MB，先 arrayBuffer() 会让 <audio> 一直 networkState=LOADING、readyState=0。
         客户端断开时把上游流一起关掉，避免网易连接泄漏。 */
      const body = r.body ? Readable.fromWeb(r.body) : Readable.from([]);
      const close = () => { try { body.destroy(); } catch (e) {} };
      req.on("close", close);
      res.on("close", close);
      body.on("error", () => { try { res.destroy(); } catch (e) {} });
      body.pipe(res);
      return;
    }
    if (u.pathname === "/json/charts") return json(res, { items: await charts(u.searchParams.get("type") || "albums") });
    if (u.pathname === "/img") return proxyImage(u.searchParams.get("u") || "", res, u.searchParams.get("w"));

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

    /* ---- 主页天气：真实位置；前端有授权坐标就精确，没授权就用出口 IP 城市级 ---- */
    if (u.pathname === "/json/weather") {
      const rawLat = u.searchParams.get("lat");
      const rawLon = u.searchParams.get("lon");
      const qLat = rawLat === null ? NaN : Number(rawLat);
      const qLon = rawLon === null ? NaN : Number(rawLon);
      const hasGeo = Number.isFinite(qLat) && Number.isFinite(qLon)
        && qLat >= -90 && qLat <= 90 && qLon >= -180 && qLon <= 180;
      try {
        if (hasGeo) return json(res, await weatherAt(qLat, qLon, "geo", ""));
        const ip = await weatherIpLocation();
        return json(res, await weatherAt(ip.lat, ip.lon, "ip", ip.city));
      } catch (e) {
        return json(res, { ok: false, error: "weather unavailable" });
      }
    }

    /* ---- 桌面长按移动：电视端读写排列；手机主屏幕控制已删除 ---- */
    if (u.pathname === "/json/layout") {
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

    /* ---- 系统网络：Wi-Fi / 有线 ---- */
    if (u.pathname === "/json/net/status") {
      /* 两次 netsh 并行（串行要 1.7~2.7s，前端首屏就一直没焦点）；
         再给 2 秒短缓存，客户端 8 秒轮询和连点刷新都走缓存 */
      const now = Date.now();
      if (!netStatusCache || now - netStatusCache.t > 2000 || u.searchParams.get("fresh") === "1") {
        netStatusCache = Promise.all([wlanStatus(), netsh("wlan", "show", "profiles"), ethernetStatus()])
          .then(([wifi, prof, ethernet]) => ({ t: now, wifi, ethernet, saved: parseWlanProfiles(prof.out) }));
      }
      const c = await netStatusCache;
      return json(res, { ok: true, wifi: c.wifi, ethernet: c.ethernet, saved: c.saved, job: netJob });
    }
    if (u.pathname === "/json/net/scan") {
      const nets = await wlanScan(u.searchParams.get("cached") !== "1");
      return json(res, { ok: true, nets, job: netJob });
    }
    if (u.pathname === "/json/net/job") return json(res, { ok: true, job: netJob });
    if (u.pathname === "/json/net/connect" && req.method === "POST") {
      const body = await readBody(req);
      return json(res, await wifiConnect(body.ssid, { password: String(body.password || "") }));
    }
    if (u.pathname === "/json/net/disconnect" && req.method === "POST") {
      const r = await netsh("wlan", "disconnect");
      return json(res, { ok: r.ok, out: r.out.trim() });
    }
    if (u.pathname === "/json/net/panel" && req.method === "POST") {
      // 企业级 802.1x 认证 / 需要证书的场景，交给系统面板
      await runCmd("cmd", ["/d", "/s", "/c", "start ms-settings:network-wifi"], 8000);
      return json(res, { ok: true });
    }

    /* ---- 系统网络：蓝牙（真实已配对设备 + 跳系统配对面板） ---- */
    if (u.pathname === "/json/bt/devices") {
      return json(res, { ok: true, devices: await btDevices() });
    }
    if (u.pathname === "/json/bt/panel" && req.method === "POST") {
      // Windows 没有命令行配对接口，交给系统的蓝牙面板
      await runCmd("cmd", ["/d", "/s", "/c", "start ms-settings:bluetooth"], 8000);
      return json(res, { ok: true });
    }

    /* ---- 系统音量：真的改 Windows 主音量（tools/volume.ps1 走 Core Audio） ---- */
    if (u.pathname === "/json/volume") {
      const q = u.searchParams;
      const lv = q.get("level"), mu = q.get("mute");
      let d;
      if (lv !== null) {
        const n = Math.max(0, Math.min(100, parseInt(lv, 10) || 0));
        d = await volumeSet(n);
      } else if (mu !== null) {
        d = await volumeMute(mu !== "0");
      } else {
        d = await volumeGet();
      }
      return json(res, d);
    }

    /* ---- 电视端改设置（个性化面板 / 遥控） ---- */
    if (u.pathname === "/json/settings" && req.method === "POST") {
      const body = await readBody(req);
      Object.assign(SETTINGS, pickSettings(body || {}));
      saveSettings();
      broadcast();
      return json(res, { ok: true, settings: SETTINGS });
    }

    /* ---- 当前播放（跨会话记住最后一首） ---- */
    if (u.pathname === "/json/now-playing") {
      if (req.method === "POST") {
        const body = await readBody(req);          // readBody 已经解析成对象了
        const o = body && typeof body === "object" ? body : {};
        const s = (v, n) => String(v == null ? "" : v).slice(0, n);
        NOW_PLAYING = {
          id: s(o.id, 64), name: s(o.name, 200), artist: s(o.artist, 200),
          album: s(o.album, 200), art: s(o.art, 800), dur: parseInt(o.dur, 10) || 0,
          src: s(o.src, 800), at: Date.now()
        };
        saveNowPlaying();
        return json(res, { ok: true, now: NOW_PLAYING });
      }
      return json(res, NOW_PLAYING);
    }

    /* ---- 按键/焦点调试日志（JSON Lines，追加到 logs/keys.log） ---- */
    if (u.pathname === "/log/keys") {
      if (req.method === "POST") {
        const body = await readBody(req);
        const arr = Array.isArray(body) ? body : (body ? [body] : []);
        const dir = path.join(__dirname, "logs");
        try { fs.mkdirSync(dir, { recursive: true }); } catch (e) {}
        const lines = arr.slice(0, 200).map(o => {
          try { return JSON.stringify(Object.assign({ at: new Date().toISOString() }, o)); } catch (e) { return ""; }
        }).filter(Boolean).join("\n");
        try {
          if (lines) fs.appendFileSync(path.join(dir, "keys.log"), lines + "\n");
        } catch (e) {
          return json(res, { ok: false, err: String(e && e.message) });
        }
        return json(res, { ok: true, n: arr.length });
      }
      return json(res, { ok: true });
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

    /* ---- 手机删除任意壁纸：上传的物理删，内置的写入隐藏清单 ---- */
    if (u.pathname === PHONE_PREFIX + "/api/wall/delete" && req.method === "POST") {
      const body = await readBody(req);
      const src = String((body && body.src) || u.searchParams.get("src") || "");
      const wallsNow = wallCatalog();
      if (!wallsNow.some(w => w.src === src)) {
        return json(res, { ok: false, error: "壁纸不存在" }, 404);
      }
      if (wallsNow.length <= 1) {
        return json(res, { ok: false, error: "至少保留一张壁纸" }, 400);
      }
      if (src.startsWith("/u/")) {
        const file = src.replace(/^\/u\//, "");
        if (!/^[a-f0-9]{12}\.(jpe?g|png|webp|mp4)$/i.test(file)) {
          return json(res, { ok: false, error: "壁纸地址不对" }, 400);
        }
        try { fs.unlinkSync(path.join(UPLOAD_DIR, file)); }
        catch (e) { if (e.code !== "ENOENT") return json(res, { ok: false, error: String(e.message || e) }, 500); }
        if (HIDDEN_WALLS.includes(src)) {
          HIDDEN_WALLS = HIDDEN_WALLS.filter(x => x !== src);
          saveHiddenWalls();
        }
      } else if (isBuiltinWallSrc(src)) {
        if (!HIDDEN_WALLS.includes(src)) {
          HIDDEN_WALLS.push(src);
          saveHiddenWalls();
        }
      } else {
        return json(res, { ok: false, error: "壁纸地址不对" }, 400);
      }
      /* 删的正是当前在用那张：接上剩下的第一张，全部删光就退纯色 */
      if (SETTINGS.wallSrc === src) {
        chooseFallbackWall();
        saveSettings();
      }
      broadcast();
      return json(res, { ok: true, settings: SETTINGS, walls: wallCatalog() });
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
    /* 手机扫码只保留「外观」页；主屏幕排序和旧遥控器控制台都已删除 */
    if (p === PHONE_PREFIX || p === PHONE_PREFIX + "/") p = "/phone-looks.html";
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
      /* 页面 / 样式 / 脚本都不让浏览器长时间缓存，改完刷新就生效（以前 CSS 改完看不到就是这个坑） */
      if (ext === ".html" || ext === ".css" || ext === ".js") head["cache-control"] = "no-cache";
      /* HTML 里 css/js 的 ?v= 用文件修改时间动态替换：改一次文件版本自动变，不必再手动升版本号 */
      if (ext === ".html") {
        let html = data.toString("utf8");
        const stamp = (name) => {
          try { return Math.round(fs.statSync(path.join(ROOT, name)).mtimeMs).toString(36); }
          catch (e) { return "0"; }
        };
        html = html.replace(/(app\.js|style\.css)\?v=[^"']*/g, (m, name) => name + "?v=" + stamp(name));
        res.writeHead(200, head);
        res.end(html);
        return;
      }
      res.writeHead(200, head);
      res.end(data);
    });
  } catch (e) {
    console.error("[http] " + (e && e.stack || e));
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
  /* 预热常驻音量进程，第一次拖音量条也不用等 */
  volDaemonStart();
  /* 网易云首页预热：页面要 2s 启动动画后才真正进来，先在后台把数据备好；
     第一次失败（API 3000 还没起）4s 后再试一次，不阻塞网页服务。 */
  if (SRC === "nm") {
    const warm = tag => nmHome()
      .then(d => { if (d.shelves && d.shelves.length) console.log("[nm/home] " + tag + " 预热完成 " + d.shelves.length + " 个货架"); })
      .catch(e => console.log("[nm/home] " + tag + " 预热失败 " + String(e.message || e)));
    setTimeout(() => warm("首次"), 800);
    setTimeout(() => warm("补热"), 4000);
  }
});
