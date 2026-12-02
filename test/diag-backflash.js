/* 诊断：从设置页按返回时，桌面到底闪了什么。
   用法：node test/diag-backflash.js
   产出：out/backflash/frame-XX.png + 控制台报表（帧亮度、与桌面的差异、当帧的 --wall/类名/iframe 状态）

   要点：
   - 用真窗口（不 --headless、不 --disable-gpu），GPU 合成路径才和用户看到的一致
   - Page.startScreencast 拿到的是合成器实际输出的帧，能抓到只存在一帧的闪
   - 同时用 requestAnimationFrame 采样桌面状态，把"闪的画面"和"当时的 DOM 状态"对上
*/
const { spawn } = require("child_process");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { decode, grid, dist, lum } = require("./png");

const PORT = Number(process.env.CDP_PORT || 9444);
const BASE = process.env.BASE || "http://127.0.0.1:8787";
const OUT = path.join(__dirname, "..", "out", "backflash");
const APP = process.env.APP || "网络";     // 先用设置类应用（网络页）
const WAIT = Number(process.env.WAIT || 2500);

const EDGE = [
  "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe",
  "C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe"
].find(p => fs.existsSync(p));

const sleep = ms => new Promise(r => setTimeout(r, ms));

function launch() {
  const ud = path.join(os.tmpdir(), "am-flash-" + Math.random().toString(16).slice(2, 8));
  const proc = spawn(EDGE, [
    "--no-first-run", "--no-default-browser-check", "--hide-scrollbars", "--mute-audio",
    "--autoplay-policy=no-user-gesture-required",
    `--remote-debugging-port=${PORT}`, `--user-data-dir=${ud}`,
    "--window-size=1600,900", "--window-position=60,40",
    "--force-device-scale-factor=1",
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
  throw new Error("连不上调试端口 " + PORT);
}

function mkClient(ws) {
  let id = 0;
  const pending = new Map();
  const handlers = [];
  ws.addEventListener("message", ev => {
    const m = JSON.parse(ev.data);
    if (m.id && pending.has(m.id)) {
      const { res, rej } = pending.get(m.id);
      pending.delete(m.id);
      m.error ? rej(new Error(m.error.message)) : res(m.result);
    } else if (m.method) handlers.forEach(h => h(m));
  });
  return {
    on: fn => handlers.push(fn),
    send(method, params = {}) {
      const i = ++id;
      return new Promise((res, rej) => {
        pending.set(i, { res, rej });
        ws.send(JSON.stringify({ id: i, method, params }));
        setTimeout(() => { if (pending.has(i)) { pending.delete(i); rej(new Error("超时 " + method)); } }, 30000);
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
  let frames = [];
  try {
    const page = await findPage();
    const ws = new WebSocket(page.webSocketDebuggerUrl);
    await new Promise((r, j) => { ws.addEventListener("open", r); ws.addEventListener("error", j); });
    const c = mkClient(ws);
    const reqs = [];
    c.on(m => {
      if (m.method === "Page.screencastFrame") {
        frames.push({ data: m.params.data, meta: m.params.metadata });
        c.send("Page.screencastFrameAck", { sessionId: m.params.sessionId }).catch(() => {});
      } else if (m.method === "Network.requestWillBeSent") {
        reqs.push(m.params.request.url);
      }
    });
    await c.send("Page.enable");
    await c.send("Runtime.enable");
    await c.send("Network.enable");

    await waitFor(c, "document.querySelectorAll('.tile').length >= 4", 20000);
    await sleep(1500);

    // 桌面逐帧采样：把"看到的画面"和"当时的 DOM"对齐
    await ev(c, `(function(){
      window.__f = []; window.__muts = []; window.__lt = [];
      try { new PerformanceObserver(function(l){ l.getEntries().forEach(function(e){ window.__lt.push({t:Math.round(e.startTime),d:Math.round(e.duration)}); }); }).observe({entryTypes:['longtask']}); } catch(e){}
      var tv = document.getElementById('tv'), h = document.getElementById('appHost'), sv = document.getElementById('saver');
      new MutationObserver(function(ms){ ms.forEach(function(m){
        window.__muts.push({t:Math.round(performance.now()), what:m.target.id||m.target.className, cls:(m.target.className||'').toString().slice(0,60)});
      }); }).observe(tv, {attributes:true, attributeFilter:['class']});
      new MutationObserver(function(){ window.__muts.push({t:Math.round(performance.now()), what:'appHost', cls:h.className}); }).observe(h, {attributes:true});
      new MutationObserver(function(){ window.__muts.push({t:Math.round(performance.now()), what:'saver', cls:sv.className}); }).observe(sv, {attributes:true});
      (function loop(){
        window.__f.push({
          t: Math.round(performance.now()),
          tv: tv.className,
          host: +(getComputedStyle(h).opacity),
          hostVis: getComputedStyle(h).visibility,
          saver: sv.className,
          tf: !!document.getElementById('toolFrame'),
          wall: (getComputedStyle(document.documentElement).getPropertyValue('--wall')||'').slice(0,70),
          wallBg: getComputedStyle(document.querySelector('.wall')).backgroundImage.slice(0,90)
        });
        requestAnimationFrame(loop);
      })();
      return 1;
    })()`);

    // 走到目标磁贴
    const tile = APP;
    let okTile = false;
    for (let i = 0; i < 16; i++) {
      const st = await ev(c, `(function(){
        var f=document.querySelector('.tile.focused'); if(!f) return 'NONE';
        return JSON.stringify({cur:f.dataset.name, n:f.dataset.name});
      })()`);
      const cur = JSON.parse(st);
      if (cur.cur === tile) { okTile = true; break; }
      await key(c, "ArrowRight");
      await sleep(140);
      const again = await ev(c, "document.querySelector('.tile.focused').dataset.name");
      if (again === tile) { okTile = true; break; }
      if (i > 6) break;
    }
    console.log("磁贴定位：" + (okTile ? "已到「" + tile + "」" : "没走到，兜底按右"));

    await key(c, "Enter");
    await waitFor(c, "document.getElementById('appHost').classList.contains('on')", 9000);
    console.log("应用已开，停留 " + WAIT + "ms（这段时间屏保若被错误武装就会在这里开起来）");
    await sleep(WAIT);

    // 开始录：先录 300ms 静止画面（当"桌面基准"）
    await c.send("Page.startScreencast", { format: "png", quality: 100, maxWidth: 1600, maxHeight: 900, everyNthFrame: 1 });
    await sleep(320);
    const tExit = Date.now();
    await key(c, "Escape");
    await sleep(2000);
    await c.send("Page.stopScreencast");
    await sleep(200);

    const log = JSON.parse(await ev(c, "JSON.stringify({f:window.__f,muts:window.__muts,lt:window.__lt})"));

    // 落盘 + 分析
    const imgs = [];
    frames.forEach((fr, i) => {
      const file = path.join(OUT, "frame-" + String(i).padStart(2, "0") + ".png");
      const b = Buffer.from(fr.data, "base64");
      fs.writeFileSync(file, b);
      try {
        const img = decode(b);
        imgs.push({ i, file, img, g: grid(img), L: lum(img), ts: fr.meta && fr.meta.timestamp });
      } catch (e) { console.log("帧 " + i + " 解码失败：" + e.message); }
    });

    // 基准 = 前 3 帧（应用还在前台）之后、第一帧"桌面已稳定"的用最后一帧
    const ref = imgs[imgs.length - 1];
    console.log("\n帧数 " + imgs.length + "，基准取最后一帧（桌面已稳定）");
    console.log("idx  亮度   与桌面差异   说明");
    const anomalies = [];
    imgs.forEach(f => {
      const d = dist(f.g, ref.g);
      const dl = Math.abs(f.L - ref.L);
      let tag = "";
      if (f !== ref) {
        // 与桌面差别大、但又不是纯黑/纯亮 → 像"换了张图"
        if (d > 12) tag = "★ 画面与桌面明显不同";
        else if (d > 5) tag = "与桌面有可见差异";
        else if (dl > 6) tag = "亮度变化";
      }
      if (tag) anomalies.push({ f, d, dl, tag });
      console.log(String(f.i).padStart(3) + "  " + f.L.toFixed(1).padStart(6) + "  " + d.toFixed(1).padStart(8) + "   " + tag);
    });

    console.log("\n---- 异常帧对应的页面状态 ----");
    anomalies.forEach(({ f, d, tag }) => {
      // 找时间上最近的 rAF 采样（screencast 元数据是秒，用相对次序近似）
      console.log("帧 " + f.i + " (" + tag + ", 差 " + d.toFixed(1) + ")");
    });

    console.log("\n---- rAF 采样（只打状态有变化的） ----");
    let last = "";
    const base = log.f.length && log.f[0].t || 0;
    log.f.forEach(s => {
      const k = s.host + "|" + s.hostVis + "|" + s.tv + "|" + s.saver + "|" + s.tf + "|" + s.wall;
      if (k !== last) {
        console.log("  +" + String(s.t - base).padStart(5) + "ms  host=" + s.host + "/" + s.hostVis +
          "  #tv=" + (s.tv || "-") + "  saver=" + (s.saver || "-") + "  toolFrame=" + s.tf +
          "  wall=" + (s.wall || "-"));
        last = k;
      }
    });

    console.log("\n---- 期间发出的请求 ----");
    reqs.filter(u => !/\.(woff2?|ttf|ico)/.test(u)).forEach(u => console.log("  " + u));

    console.log("\n---- 长任务 ----");
    if (!log.lt.length) console.log("  无");
    log.lt.forEach(l => console.log("  +" + l.t + "ms 持续 " + l.d + "ms"));

    console.log("\n---- #tv / appHost / saver 类名变更 ----");
    log.muts.forEach(m => console.log("  +" + m.t + "ms  " + m.what + " → " + m.cls));

    // 把最不像桌面的那帧单独标出来，方便肉眼确认
    const worst = anomalies.slice().sort((a, b) => b.d - a.d)[0];
    if (worst) console.log("\n最可疑的一帧：" + worst.f.file + "（与桌面差异 " + worst.d.toFixed(1) + "）");
    console.log("全部帧在 " + OUT);
  } finally {
    try { proc.kill(); } catch (e) {}
    try { fs.rmSync(ud, { recursive: true, force: true }); } catch (e) {}
  }
})();
