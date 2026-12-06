#!/usr/bin/env node
/* 音乐首页数据链路回归：
   1) 网易云 API 未就绪时，/json/home 不能假装成功返回空货架；
   2) API 恢复后，下一次请求能正常出 5 个货架；
   3) 20s 组合缓存命中时不再打上游；
   4) 并发请求只构建一次首页（singleflight）；
   5) 推荐接口失败时用 /top/playlist 兜底，页面仍有推荐歌单。
   用法：node test-script/music-home-api-check.js
*/
const http = require("http");
const { spawn } = require("child_process");
const path = require("path");

const ROOT = path.resolve(__dirname, "..");
const NODE = path.join(ROOT, "node.exe");
const APP_PORT = 8798;
const MOCK_PORT = 3991;
const BASE = `http://127.0.0.1:${APP_PORT}`;

let mockUp = false;
let failPersonalized = false;
const hits = Object.create(null);

function json(res, obj, code = 200) {
  res.writeHead(code, { "content-type": "application/json; charset=utf-8" });
  res.end(JSON.stringify(obj));
}

const mock = http.createServer((req, res) => {
  if (!mockUp) return req.socket.destroy();
  const u = new URL(req.url, `http://127.0.0.1:${MOCK_PORT}`);
  hits[u.pathname] = (hits[u.pathname] || 0) + 1;
  if (u.pathname === "/personalized" && failPersonalized) return json(res, { code: 500, msg: "mock fail" }, 500);
  if (u.pathname === "/user/account") return json(res, { code: 200, profile: { userId: 1, nickname: "T" } });
  if (u.pathname === "/personalized") return json(res, { code: 200, result: [{ id: 11, name: "P", picUrl: "", playCount: 12345 }] });
  if (u.pathname === "/personalized/newsong") return json(res, { code: 200, result: [{ id: 12, name: "S", ar: [{ name: "A" }], al: { name: "AL", picUrl: "" }, dt: 1000 }] });
  if (u.pathname === "/toplist/detail") return json(res, { code: 200, list: [{ id: 13, name: "T", coverImgUrl: "" }] });
  if (u.pathname === "/recommend/songs") return json(res, { code: 200, data: { dailySongs: [{ id: 14, name: "D", ar: [{ name: "A" }], al: { name: "AL", picUrl: "" }, dt: 1000 }] } });
  if (u.pathname === "/user/playlist") return json(res, { code: 200, playlist: [{ id: 15, name: "M", trackCount: 2, coverImgUrl: "" }] });
  if (u.pathname === "/top/playlist") return json(res, { code: 200, playlists: [{ id: 16, name: "HOT", coverImgUrl: "", playCount: 9999 }] });
  return json(res, { code: 404, msg: "mock no route" }, 404);
});

function sleep(ms) { return new Promise(r => setTimeout(r, ms)); }

function startApp() {
  return new Promise((resolve, reject) => {
    const p = spawn(NODE, ["server.js"], {
      cwd: ROOT,
      env: Object.assign({}, process.env, {
        AM_PORT: String(APP_PORT),
        AM_SRC: "nm",
        NM_BASE: `http://127.0.0.1:${MOCK_PORT}`
      }),
      stdio: ["ignore", "pipe", "pipe"]
    });
    let out = "";
    const timer = setTimeout(() => reject(new Error("server listen timeout\n" + out)), 8000);
    p.stdout.on("data", d => {
      out += String(d);
      if (out.includes("AM for TV")) { clearTimeout(timer); resolve(p); }
    });
    p.stderr.on("data", d => { out += String(d); });
    p.on("exit", c => { if (c && c !== 0) reject(new Error("server exit " + c + "\n" + out)); });
  });
}

async function stop(p) {
  if (!p || p.killed) return;
  p.kill();
  await sleep(250);
}

async function getHome() {
  const t = Date.now();
  const r = await fetch(BASE + "/json/home", { cache: "no-store" });
  const d = await r.json();
  return { ms: Date.now() - t, status: r.status, d };
}

function assert(ok, msg) {
  if (!ok) throw new Error("FAIL: " + msg);
  console.log("PASS: " + msg);
}

(async () => {
  await new Promise(r => mock.listen(MOCK_PORT, "127.0.0.1", r));
  mockUp = false;

  let app = await startApp();
  try {
    /* 1. API 全挂：返回错误而不是空数组当成功 */
    const down = await getHome();
    assert(down.d.shelves.length === 0 && !!down.d.error, "API 未就绪时 /json/home 明确返回 error，不伪装成空首页");
    assert(down.ms < 4000, "API 未就绪时快速失败，不把页面挂死（" + down.ms + "ms）");

    /* 2. API 起来后下一次请求恢复 5 个货架 */
    mockUp = true;
    const up = await getHome();
    assert(up.d.shelves.length === 5, "API 恢复后返回 5 个货架");
    assert(up.d.shelves.some(s => s.id === "rec"), "恢复后推荐货架存在");

    /* 3. 组合缓存命中：不再打上游 */
    const before = Object.assign({}, hits);
    const cached = await getHome();
    assert(cached.ms < 250, "20s 缓存命中，首页接口 <250ms（" + cached.ms + "ms）");
    assert(JSON.stringify(before) === JSON.stringify(hits), "缓存命中不再请求网易云上游");
  } finally {
    await stop(app);
  }

  /* 4. 并发 singleflight：5 个并发请求只构建一次 */
  mockUp = true;
  Object.keys(hits).forEach(k => delete hits[k]);
  app = await startApp();
  try {
    await sleep(120); // 抢在 800ms 预热之前
    const list = await Promise.all(Array.from({ length: 5 }, () => getHome()));
    assert(list.every(x => x.d.shelves.length === 5), "5 个并发请求都拿到 5 个货架");
    const expected = ["/user/account", "/personalized", "/personalized/newsong", "/toplist/detail", "/recommend/songs", "/user/playlist"];
    assert(expected.every(k => (hits[k] || 0) === 1), "并发请求合并为一次构建（各接口只打 1 次）");
  } finally {
    await stop(app);
  }

  /* 5. /personalized 失败：热歌榜兜底推荐 */
  mockUp = true;
  failPersonalized = true;
  Object.keys(hits).forEach(k => delete hits[k]);
  app = await startApp();
  try {
    const r = await getHome();
    assert(r.d.shelves.some(s => s.id === "rec"), "/personalized 失败时仍有推荐货架兜底");
    assert((hits["/top/playlist"] || 0) >= 1, "兜底走了 /top/playlist");
  } finally {
    await stop(app);
    mock.close();
  }

  console.log("\nALL PASS");
  process.exit(0);
})().catch(async e => {
  console.error(e.stack || e);
  mock.close();
  process.exit(1);
});
