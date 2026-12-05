/**
 * Apple TV 页面自测（CDP）
 * 用法：
 *   1) 起一个带调试口的 Edge/WebView2：
 *      msedge --headless=new --remote-debugging-port=9333 --user-data-dir=%TEMP%\atv-cdp about:blank
 *   2) node test-script/atv-check.js http://127.0.0.1:8787/appletv.html
 * 做的事：导航 → 读取首屏结构 → 发方向键 → 打开详情 → 进播放器 → 快进/暂停 → 截图
 */
const fs = require("fs");
const path = require("path");

const CDP = process.env.CDP || "http://127.0.0.1:9333";
const URL_ = process.argv[2] || "http://127.0.0.1:8787/appletv.html";
const SHOT_DIR = path.join(__dirname, "shots");

let ws, seq = 0;
const pending = new Map();

function rpc(method, params) {
  return new Promise((resolve, reject) => {
    const id = ++seq;
    pending.set(id, { resolve, reject });
    ws.send(JSON.stringify({ id, method, params: params || {} }));
  });
}

async function sleep(ms) { return new Promise((r) => setTimeout(r, ms)); }

async function evalJS(expr) {
  const r = await rpc("Runtime.evaluate", { expression: expr, returnByValue: true, awaitPromise: true });
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.text + " " + (r.exceptionDetails.exception || {}).description);
  return r.result.value;
}

const VK = { ArrowUp: 38, ArrowDown: 40, ArrowLeft: 37, ArrowRight: 39, Enter: 13, Escape: 27 };
async function key(name, times = 1) {
  for (let i = 0; i < times; i++) {
    await rpc("Input.dispatchKeyEvent", { type: "keyDown", key: name, windowsVirtualKeyCode: VK[name], nativeVirtualKeyCode: VK[name] });
    await rpc("Input.dispatchKeyEvent", { type: "keyUp", key: name, windowsVirtualKeyCode: VK[name], nativeVirtualKeyCode: VK[name] });
    await sleep(140);
  }
}

async function shot(name) {
  const r = await rpc("Page.captureScreenshot", { format: "png" });
  fs.mkdirSync(SHOT_DIR, { recursive: true });
  fs.writeFileSync(path.join(SHOT_DIR, name + ".png"), Buffer.from(r.data, "base64"));
}

const results = [];
function ok(name, cond, extra) {
  results.push({ name, pass: !!cond, extra });
  console.log((cond ? "PASS " : "FAIL ") + name + (extra != null ? "  " + JSON.stringify(extra) : ""));
}

(async () => {
  const list = await fetch(CDP + "/json/list").then((r) => r.json());
  const page = list.find((t) => t.type === "page");
  ws = new WebSocket(page.webSocketDebuggerUrl);
  const errors = [];
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
  ws.onmessage = (ev) => {
    const m = JSON.parse(ev.data);
    if (m.id && pending.has(m.id)) {
      const p = pending.get(m.id); pending.delete(m.id);
      m.error ? p.reject(new Error(m.error.message)) : p.resolve(m.result);
    } else if (m.method === "Runtime.exceptionThrown") {
      errors.push(m.params.exceptionDetails.text + " " + (m.params.exceptionDetails.exception || {}).description);
    }
  };

  await rpc("Page.enable");
  await rpc("Runtime.enable");
  await rpc("Emulation.setDeviceMetricsOverride", { width: 1920, height: 1080, deviceScaleFactor: 1, mobile: false });
  await rpc("Page.navigate", { url: URL_ });
  await sleep(2200);

  // 1) 首屏
  const home = await evalJS(`({
    cards: document.querySelectorAll('.card').length,
    rails: document.querySelectorAll('.rail').length,
    focus: document.querySelectorAll('.f').length,
    focused: (document.querySelector('.f') || {}).textContent,
    splash: !!document.getElementById('splash'),
    title: (document.getElementById('heroTitle')||{}).textContent
  })`);
  ok("首屏渲染：4 排货架 / 有卡片 / 无启动屏残留", home.rails >= 3 && home.cards > 6 && !home.splash, home);
  ok("首屏有焦点（立即观看 tab）", home.focus === 1 && /立即观看/.test(home.focused || ""));

  // 2) ↓ 到 hero，→ 到“更多信息”
  await key("ArrowDown");
  let st = await evalJS(`({z: document.querySelector('.f') && document.querySelector('.f').textContent, cls: (document.querySelector('.f')||{}).className})`);
  ok("下键落到 hero 按钮", /播放/.test(st.z || ""), st);
  await key("ArrowRight");
  st = await evalJS(`document.querySelector('.f') && document.querySelector('.f').textContent`);
  ok("右键落到“更多信息”", /更多信息/.test(st || ""), st);

  // 2.1) 再 ↓ 进第一排货架
  await key("ArrowDown");
  const rf = await evalJS(`({cls:(document.querySelector('.f')||{}).className, ttl:(document.querySelector('.card.f .ttl')||{}).textContent})`);
  ok("再按 ↓ 落到货架卡片", /card/.test(rf.cls || "") && !!rf.ttl, rf);

  // 2.2) 切到“商店”分区，货架随之变化
  await key("ArrowUp"); await key("ArrowUp");
  await key("ArrowRight"); await key("ArrowRight");
  await key("Enter");
  const tab = await evalJS(`({on:document.querySelector('.tab.on').dataset.tab, rails:document.querySelectorAll('.rail h2').length, first:(document.querySelector('.rail h2')||{}).textContent})`);
  ok("商店分区切换生效", tab.on === "store" && tab.rails >= 1, tab);

  // 2.3) 切回“立即观看”，落到 hero 的“更多信息”
  await key("ArrowUp"); await key("ArrowUp");
  await key("ArrowLeft"); await key("ArrowLeft");
  await key("Enter");
  await key("ArrowUp");
  await key("ArrowRight");

  // 3) 回车开详情
  await key("Enter");
  await sleep(500);
  const dt = await evalJS(`({
    on: document.getElementById('detail').classList.contains('on'),
    eps: document.querySelectorAll('#dEps .ep').length,
    title: document.getElementById('dTitle').textContent
  })`);
  ok("详情层打开且列出 8 集", dt.on && dt.eps === 8, dt);
  await shot("atv-1-detail");

  // 4) ↓ 进剧集 → 回车播放
  await key("ArrowDown");
  await key("Enter");
  await sleep(800);
  const pl = await evalJS(`({
    on: document.getElementById('player').classList.contains('on'),
    zone: ATV.state().zone,
    dur: ATV.state().dur,
    t: ATV.state().t,
    ctl: document.querySelectorAll('#pCtl .k').length
  })`);
  ok("播放器打开（控件 6 个）", pl.on && pl.zone === "player" && pl.ctl === 6, pl);
  await shot("atv-2-player");

  // 5) 暂停 + 快进
  await key("Enter");            // 焦点初始在「暂停」
  const p1 = await evalJS(`ATV.state()`);
  ok("暂停生效", p1.playing === false, p1);
  await key("ArrowRight");       // → 10 秒（后退钮）
  await key("ArrowRight");       // → 10 秒（前进钮）
  await key("Enter");
  const p2 = await evalJS(`ATV.state()`);
  ok("走到 +10 秒按钮并快进", p2.playing === false && p2.t > p1.t + 5, { before: p1.t, after: p2.t });
  await shot("atv-3-paused");

  // 6) ↑ 下方信息层
  await key("ArrowUp");
  const sh = await evalJS(`({on: document.getElementById('psheet').classList.contains('on'), rows: document.querySelectorAll('#psRows .psrow').length})`);
  ok("上键拉出信息层（3 行）", sh.on && sh.rows === 3, sh);
  await shot("atv-4-sheet");

  // 7) 返回退出
  await key("Escape");
  await key("Escape");
  const back = await evalJS(`({p: document.getElementById('player').classList.contains('on'), d: document.getElementById('detail').classList.contains('on')})`);
  ok("返回键：先收信息层，再退播放器", back.p === false, back);

  ok("无未捕获异常", errors.length === 0, errors);

  const pass = results.filter((r) => r.pass).length;
  console.log(`\n${pass}/${results.length} 通过`);
  ws.close();
  process.exit(pass === results.length ? 0 : 1);
})().catch((e) => { console.error("TEST ERROR", e); process.exit(2); });
