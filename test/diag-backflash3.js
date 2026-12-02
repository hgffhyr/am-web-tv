/* 诊断 v3：真实速度下比四种退出时序的亮度曲线，定位"黑一下/闪一下"是谁造成的。
   node test/diag-backflash3.js
   变体：
     A 现状（淡出 200ms，iframe 240ms 后销毁）
     B iframe 立刻销毁
     C iframe 1000ms 后销毁
     D 不要淡出（直接切）
     E 淡出 200ms + iframe 不销毁
*/
const { spawn } = require("child_process");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { decode, grid, dist, lum } = require("./png");

const PORT = Number(process.env.CDP_PORT || 9446);
const BASE = process.env.BASE || "http://127.0.0.1:8787";
const APP = process.env.APP || "网络";
const OUT = path.join(__dirname, "..", "out", "backflash3");
const W = 800, H = 450;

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
    `--window-size=${W},${H}`, "--window-position=60,40", "--force-device-scale-factor=1",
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
async function waitFor(c, expr, ms = 12000, step = 100) {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) { try { if (await ev(c, expr)) return true; } catch (e) {} await sleep(step); }
  return false;
}

const VARIANTS = {
  A: { patch: null, desc: "现状 淡出200ms / iframe 240ms 销毁" },
  B: { patch: "__DESTROY_DELAY=0", desc: "iframe 立刻销毁" },
  C: { patch: "__DESTROY_DELAY=1500", desc: "iframe 1500ms 后销毁" },
  D: { patch: "__NO_FADE=1", desc: "无淡出，直接切" },
  E: { patch: "__KEEP_IFRAME=1", desc: "iframe 不销毁" }
};

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const { proc, ud } = launch();
  const results = [];
  try {
    const ws = new WebSocket((await findPage()).webSocketDebuggerUrl);
    await new Promise((r, j) => { ws.addEventListener("open", r); ws.addEventListener("error", j); });
    const c = mkClient(ws);
    await c.send("Page.enable");
    await c.send("Runtime.enable");
    await waitFor(c, "document.querySelectorAll('.tile').length >= 4", 20000);

    for (const [name, v] of Object.entries(VARIANTS)) {
      await c.send("Page.navigate", { url: BASE + "/?v=" + name + "&t=" + Date.now() });
      await waitFor(c, "document.querySelectorAll('.tile').length >= 4", 15000);
      await sleep(1500);

      const refBuf = Buffer.from((await c.send("Page.captureScreenshot", { format: "png" })).data, "base64");
      const ref = decode(refBuf);
      const refL = lum(ref);

      // 装补丁
      await ev(c, `(function(){
        window.__DESTROY_DELAY = null; window.__NO_FADE = 0; window.__KEEP_IFRAME = 0;
        if (!window.__patched) {
          window.__patched = 1;
          var st = window.setTimeout;
          window.setTimeout = function(fn, ms){
            if (ms === 240 && window.__DESTROY_DELAY !== null) ms = window.__DESTROY_DELAY;
            return st(fn, ms);
          };
        }
        return 1;
      })()`);
      if (v.patch) await ev(c, "(function(){" + v.patch.replace(/(\w+)=(\d+)/g, "window.$1=$2") + ";return 1;})()");
      if (name === "D") await ev(c, "(function(){var s=document.createElement('style');s.textContent='#appHost{transition:none!important}';document.head.appendChild(s);return 1;})()");
      if (name === "E") await ev(c, "window.__KEEP_IFRAME=1");

      // 进应用
      for (let i = 0; i < 12; i++) {
        if (await ev(c, "document.querySelector('.tile.focused').dataset.name") === APP) break;
        await key(c, "ArrowRight"); await sleep(150);
        if (await ev(c, "document.querySelector('.tile.focused').dataset.name") === APP) break;
      }
      await key(c, "Enter");
      await waitFor(c, "document.getElementById('appHost').classList.contains('on')", 9000);
      await sleep(2200);

      const appL = lum(decode(Buffer.from((await c.send("Page.captureScreenshot", { format: "png" })).data, "base64")));

      // 连拍
      const seq = [];
      const t0 = Date.now();
      await key(c, "Escape");
      for (let i = 0; i < 24; i++) {
        let b;
        try { b = Buffer.from((await c.send("Page.captureScreenshot", { format: "png" })).data, "base64"); } catch (e) { break; }
        const img = decode(b);
        const t = Date.now() - t0;
        seq.push({ i, t, L: lum(img), d: dist(grid(img), grid(ref)) });
        if (i === 4) fs.writeFileSync(path.join(OUT, name + "-mid.png"), b);
        if (t > 1400) break;
      }
      // 收尾：确认最终回到桌面
      await sleep(600);
      const endBuf = Buffer.from((await c.send("Page.captureScreenshot", { format: "png" })).data, "base64");
      fs.writeFileSync(path.join(OUT, name + "-end.png"), endBuf);
      const endL = lum(decode(endBuf));

      const min = seq.reduce((a, b) => (b.L < a.L ? b : a), seq[0]);
      results.push({ name, desc: v.desc, refL, appL, endL, min, seq });
      console.log("\n=== " + name + "  " + v.desc);
      console.log("  桌面 " + refL.toFixed(1) + " / 应用 " + appL.toFixed(1) + " / 收尾 " + endL.toFixed(1) +
        " / 最低 " + min.L.toFixed(1) + " @ " + min.t + "ms");
      console.log("  " + seq.map(s => s.t + ":" + s.L.toFixed(0)).join("  "));
    }

    console.log("\n================ 汇总 ================");
    console.log("变体  最低亮度  下探幅度(相对桌面/应用)  说明");
    results.forEach(r => {
      const dipVsApp = r.appL - r.min.L;
      const dipVsDesk = r.refL - r.min.L;
      console.log("  " + r.name + "   " + r.min.L.toFixed(1).padStart(6) +
        "   app-" + dipVsApp.toFixed(1) + " desk-" + dipVsDesk.toFixed(1) + "   " + r.desc);
    });
    console.log("\n对比图在 " + OUT);
  } finally {
    try { proc.kill(); } catch (e) {}
    try { fs.rmSync(ud, { recursive: true, force: true }); } catch (e) {}
  }
})();
