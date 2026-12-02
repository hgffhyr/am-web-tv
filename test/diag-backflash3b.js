/* 诊断 v3b：一次只跑一个变体，每个变体单开浏览器（避免导航把渲染器搞挂）。
   用法：
     $env:VAR='A'; node test/diag-backflash3b.js
   变体：
     A 现状（淡出 200ms，iframe 240ms 后销毁）
     B iframe 立刻销毁
     C iframe 1500ms 后销毁
     D 无淡出，直接切
     E iframe 不销毁
*/
const { spawn } = require("child_process");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { decode, grid, dist, lum } = require("./png");

const VAR = process.env.VAR || "A";
const PORT = Number(process.env.CDP_PORT || (9450 + VAR.charCodeAt(0) % 40));
const BASE = process.env.BASE || "http://127.0.0.1:8787";
const APP = process.env.APP || "网络";
const OUT = path.join(__dirname, "..", "out", "backflash3");
const W = 1600, H = 900;

const EDGE = [
  "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe",
  "C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe"
].find(p => fs.existsSync(p));
const sleep = ms => new Promise(r => setTimeout(r, ms));

function launch() {
  const ud = path.join(os.tmpdir(), "am-flash3-" + Math.random().toString(16).slice(2, 8));
  const proc = spawn(EDGE, [
    "--no-first-run", "--no-default-browser-check", "--hide-scrollbars", "--mute-audio",
    `--remote-debugging-port=${PORT}`, `--user-data-dir=${ud}`,
    `--window-size=${W},${H}`, "--window-position=40,30", "--force-device-scale-factor=1",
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
        setTimeout(() => { if (pending.has(i)) { pending.delete(i); rej(new Error("超时 " + method)); } }, 20000);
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
async function waitFor(c, expr, ms = 12000, step = 100) {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) { try { if (await ev(c, expr)) return true; } catch (e) {} await sleep(step); }
  return false;
}
async function cap(c) {
  const r = await c.send("Page.captureScreenshot", { format: "png" });
  return Buffer.from(r.data, "base64");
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

    const refBuf = await cap(c);
    const ref = decode(refBuf);
    const refL = lum(ref);
    fs.writeFileSync(path.join(OUT, VAR + "-desktop.png"), refBuf);

    // 装时序补丁
    await ev(c, `(function(){
      window.__DESTROY_DELAY = null;
      var st = window.setTimeout;
      window.setTimeout = function(fn, ms){
        if (ms === 240 && window.__DESTROY_DELAY !== null) ms = window.__DESTROY_DELAY;
        return st(fn, ms);
      };
      return 1;
    })()`);
    if (VAR === "B") await ev(c, "window.__DESTROY_DELAY = 0");
    if (VAR === "C") await ev(c, "window.__DESTROY_DELAY = 1500");
    if (VAR === "E") await ev(c, "window.__DESTROY_DELAY = 999999");
    if (VAR === "D") await ev(c, "(function(){var s=document.createElement('style');s.textContent='#appHost{transition:none!important}';document.head.appendChild(s);return 1;})()");

    for (let i = 0; i < 12; i++) {
      if (await ev(c, "document.querySelector('.tile.focused').dataset.name") === APP) break;
      await key(c, "ArrowRight"); await sleep(150);
      if (await ev(c, "document.querySelector('.tile.focused').dataset.name") === APP) break;
    }
    await key(c, "Enter");
    await waitFor(c, "document.getElementById('appHost').classList.contains('on')", 9000);
    await sleep(2400);
    const appBuf = await cap(c);
    const appL = lum(decode(appBuf));

    const seq = [];
    const t0 = Date.now();
    await key(c, "Escape");
    for (let i = 0; i < 26; i++) {
      let b;
      try { b = await cap(c); } catch (e) { break; }
      const t = Date.now() - t0;
      const img = decode(b);
      seq.push({ i, t, L: +lum(img).toFixed(1), d: +dist(grid(img), grid(ref)).toFixed(1) });
      // 保存前 8 帧里的关键帧，方便肉眼看
      if (i < 8) fs.writeFileSync(path.join(OUT, VAR + "-f" + i + ".png"), b);
      if (t > 1200) break;
    }
    await sleep(500);
    const endL = lum(decode(await cap(c)));

    const min = seq.reduce((a, b) => (b.L < a.L ? b : a), seq[0]);
    const res = { VAR, refL: +refL.toFixed(1), appL: +appL.toFixed(1), endL: +endL.toFixed(1), min, seq };
    fs.writeFileSync(path.join(OUT, VAR + ".json"), JSON.stringify(res, null, 1));
    console.log(VAR + "  桌面 " + res.refL + " / 应用 " + res.appL + " / 收尾 " + res.endL +
      " / 最低 " + min.L + " @" + min.t + "ms");
    console.log("  " + seq.map(s => s.t + ":" + s.L).join("  "));
  } finally {
    try { proc.kill(); } catch (e) {}
    try { fs.rmSync(ud, { recursive: true, force: true }); } catch (e) {}
  }
})();
