/* 诊断 v2：把退出动画放慢 50 倍，逐帧抓"淡出期间底下到底是什么"。
   node test/diag-backflash2.js
   DWELL=70000 可以在设置页停留 70 秒（越过屏保 60 秒那条线）
*/
const { spawn } = require("child_process");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { decode, grid, dist, lum } = require("./png");

const PORT = Number(process.env.CDP_PORT || 9445);
const BASE = process.env.BASE || "http://127.0.0.1:8787";
const DWELL = Number(process.env.DWELL || 3000);
const SLOW = Number(process.env.SLOW || 0.05);
const OUT = path.join(__dirname, "..", "out", process.env.OUT || "backflash2");
const APP = process.env.APP || "网络";

const EDGE = [
  "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe",
  "C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe"
].find(p => fs.existsSync(p));
const sleep = ms => new Promise(r => setTimeout(r, ms));

function launch() {
  const ud = path.join(os.tmpdir(), "am-flash2-" + Math.random().toString(16).slice(2, 8));
  const proc = spawn(EDGE, [
    "--no-first-run", "--no-default-browser-check", "--hide-scrollbars", "--mute-audio",
    `--remote-debugging-port=${PORT}`, `--user-data-dir=${ud}`,
    "--window-size=1600,900", "--window-position=60,40", "--force-device-scale-factor=1",
    BASE + "/"
  ], { stdio: "ignore" });
  return { proc, ud };
}
async function findPage(ms = 25000) {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) {
    try {
      const list = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json();
      const p = list.find(t => t.type === "page" && /^https?:/.test(t.url));
      if (p && p.webSocketDebuggerUrl) return p;
    } catch (e) {}
    await sleep(250);
  }
  throw new Error("连不上 " + PORT);
}
function mkClient(ws) {
  let id = 0; const pending = new Map();
  ws.addEventListener("message", ev => {
    const m = JSON.parse(ev.data);
    if (m.id && pending.has(m.id)) {
      const { res, rej } = pending.get(m.id); pending.delete(m.id);
      m.error ? rej(new Error(m.error.message)) : res(m.result);
    }
  });
  return {
    send(method, params = {}) {
      const i = ++id;
      return new Promise((res, rej) => {
        pending.set(i, { res, rej });
        ws.send(JSON.stringify({ id: i, method, params }));
        setTimeout(() => { if (pending.has(i)) { pending.delete(i); rej(new Error("超时 " + method)); } }, 40000);
      });
    }
  };
}
const VK = { ArrowLeft: 37, ArrowUp: 38, ArrowRight: 39, ArrowDown: 40, Enter: 13, Escape: 27 };
async function key(c, k) {
  const vk = VK[k] || k.toUpperCase().charCodeAt(0);
  for (const type of ["rawKeyDown", "keyUp"]) {
    await c.send("Input.dispatchKeyEvent", { type, key: k, code: k.length === 1 ? "Key" + k : k, windowsVirtualKeyCode: vk, nativeVirtualKeyCode: vk });
  }
}
async function ev(c, expr) {
  const r = await c.send("Runtime.evaluate", { expression: expr, returnByValue: true, awaitPromise: true });
  if (r.exceptionDetails) throw new Error((r.exceptionDetails.exception && r.exceptionDetails.exception.description) || r.exceptionDetails.text);
  return r.result.value;
}
async function waitFor(c, expr, ms = 10000, step = 120) {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) { try { if (await ev(c, expr)) return true; } catch (e) {} await sleep(step); }
  return false;
}

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const { proc, ud } = launch();
  try {
    const ws = new WebSocket((await findPage()).webSocketDebuggerUrl);
    await new Promise((r, j) => { ws.addEventListener("open", r); ws.addEventListener("error", j); });
    const c = mkClient(ws);
    await c.send("Page.enable");
    await c.send("Runtime.enable");
    await waitFor(c, "document.querySelectorAll('.tile').length >= 4", 20000);
    await sleep(1600);

    // 基准：纯桌面
    const refBuf = Buffer.from((await c.send("Page.captureScreenshot", { format: "png" })).data, "base64");
    fs.writeFileSync(path.join(OUT, "ref-desktop.png"), refBuf);
    const ref = decode(refBuf);
    console.log("桌面基准亮度 " + lum(ref).toFixed(1) + "，--wall=" + await ev(c, "getComputedStyle(document.documentElement).getPropertyValue('--wall')"));

    // 进应用
    for (let i = 0; i < 12; i++) {
      const cur = await ev(c, "document.querySelector('.tile.focused').dataset.name");
      if (cur === APP) break;
      await key(c, "ArrowRight"); await sleep(150);
      if (await ev(c, "document.querySelector('.tile.focused').dataset.name") === APP) break;
    }
    await key(c, "Enter");
    await waitFor(c, "document.getElementById('appHost').classList.contains('on')", 9000);
    console.log("进应用，停留 " + DWELL + "ms");
    await sleep(DWELL);

    // 放慢所有动画/过渡
    await c.send("Animation.enable").catch(() => {});
    try { await c.send("Animation.setPlaybackRate", { playbackRate: SLOW }); } catch (e) { console.log("放慢失败：" + e.message); }

    const samples = [];
    const t0 = Date.now();
    await key(c, "Escape");     // 按下后立刻开始密集截图（截一帧会推进一帧）
    for (let i = 0; i < 40; i++) {
      let b;
      try { b = Buffer.from((await c.send("Page.captureScreenshot", { format: "png" })).data, "base64"); }
      catch (e) { await sleep(50); continue; }
      const f = path.join(OUT, "f" + String(i).padStart(2, "0") + ".png");
      fs.writeFileSync(f, b);
      let info = { i, t: Date.now() - t0, file: f };
      try {
        const img = decode(b);
        info.L = lum(img);
        info.d = dist(grid(img), grid(ref));
      } catch (e) { info.err = e.message; }
      try {
        info.state = await ev(c, `(function(){
          var h=document.getElementById('appHost');
          return getComputedStyle(h).opacity+'|'+getComputedStyle(h).visibility+'|'+
            (!!document.getElementById('toolFrame'))+'|'+document.getElementById('saver').className+'|'+
            document.getElementById('tv').className;
        })()`);
      } catch (e) {}
      samples.push(info);
      if (info.d != null && info.d < 1.2 && i > 3) break;   // 回到桌面就收工
    }
    try { await c.send("Animation.setPlaybackRate", { playbackRate: 1 }); } catch (e) {}

    console.log("\n帧  耗时ms   亮度   与桌面差异   状态(opacity|vis|toolFrame|saver|#tv)");
    samples.forEach(s => {
      const mark = s.d == null ? "?" : (s.d < 2 ? "" : s.d < 8 ? "  ← 有差异" : "  ★ 完全不同的画面");
      console.log(String(s.i).padStart(2) + "  " + String(s.t).padStart(6) + "  " +
        (s.L == null ? "  ?  " : s.L.toFixed(1).padStart(5)) + "  " +
        (s.d == null ? "  ?  " : s.d.toFixed(1).padStart(8)) + "   " + (s.state || "") + mark);
    });
    const odd = samples.filter(s => s.d != null && s.d > 8);
    console.log("\n与桌面明显不同的帧：" + (odd.length ? odd.map(s => s.file.split("\\").pop() + "(" + s.d.toFixed(1) + ")").join(" ") : "无"));
    console.log("输出目录 " + OUT);
  } finally {
    try { proc.kill(); } catch (e) {}
    try { fs.rmSync(ud, { recursive: true, force: true }); } catch (e) {}
  }
})();
