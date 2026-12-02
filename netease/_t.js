const { spawn } = require("child_process");
const http = require("http");
const WebSocket = require("ws");
const PORT = 9416;
const EDGE = "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe";
const PROF = "C:\\Users\\24368\\AppData\\Local\\Temp\\edge-t-" + Date.now();
const child = spawn(EDGE, ["--headless=new", "--remote-debugging-port=" + PORT, "--user-data-dir=" + PROF,
  "--window-size=1920,1080", "--autoplay-policy=no-user-gesture-required",
  "http://127.0.0.1:8787/?view=play"], { stdio: "ignore" });
function getJSON(p) { return new Promise((res, rej) => { http.get({ host: "127.0.0.1", port: PORT, path: p }, r => { let d = ""; r.on("data", c => d += c); r.on("end", () => { try { res(JSON.parse(d)); } catch (e) { rej(e); } }); }).on("error", rej); }); }
const sleep = ms => new Promise(r => setTimeout(r, ms));
(async () => {
  let list = null;
  for (let i = 0; i < 40; i++) { try { list = await getJSON("/json/list"); if (list.length) break; } catch (e) {} await sleep(500); }
  const ws = new WebSocket(list.find(t => t.type === "page").webSocketDebuggerUrl, { perMessageDeflate: false });
  let id = 0; const w = {};
  ws.on("message", m => { const d = JSON.parse(m); if (d.id && w[d.id]) { w[d.id](d); delete w[d.id]; } });
  await new Promise(r => ws.on("open", r));
  const send = (m, p = {}) => new Promise(r => { const i = ++id; w[i] = r; ws.send(JSON.stringify({ id: i, method: m, params: p })); });
  const ev = async (e, awaitP) => { const r = await send("Runtime.evaluate", { expression: e, returnByValue: true, awaitPromise: !!awaitP }); return r.result.result.value; };
  await sleep(9000);

  // 等动画真正开始后，测到 opacity>=0.95 的时间
  await ev(`window.__ramp=function(sel){return new Promise(function(res){var el=document.querySelector(sel);var t0=performance.now();
    (function tick(){var a=getComputedStyle(el).animationName;var o=+getComputedStyle(el).opacity;
      if(!t0&&a&&a!=='none'){t0=performance.now();}
      if(t0&&o>=0.95){res(Math.round(performance.now()-t0));return;}
      if(t0&&performance.now()-t0>3000){res(-1);return;}
      requestAnimationFrame(tick);})();});};
    window.__outT=function(sel,cls){return new Promise(function(res){var el=document.querySelector(sel);var t0=performance.now();
    (function tick(){if(!el.classList.contains(cls)){res(Math.round(performance.now()-t0));}else if(performance.now()-t0>3000){res(-1);}else{requestAnimationFrame(tick);}})();});};`);

  const key = async k => { const code = { ArrowUp: 38, ArrowDown: 40, ArrowRight: 39, ArrowLeft: 37 }[k];
    await send("Input.dispatchKeyEvent", { type: "rawKeyDown", key: k, code: k, windowsVirtualKeyCode: code });
    await send("Input.dispatchKeyEvent", { type: "keyUp", key: k, code: k, windowsVirtualKeyCode: code }); };

  await key("ArrowDown"); await sleep(400);

  let p = ev(`window.__ramp('#queue')`, true); await key("ArrowUp");
  console.log("清单渐显到 95% 用时:", await p, "ms");
  await sleep(600);
  p = ev(`window.__outT('#queue','on')`, true); await key("ArrowDown");
  console.log("清单从按键到彻底收起:", await p, "ms");
  await sleep(700);

  p = ev(`window.__ramp('#p-lyrics')`, true); await key("ArrowRight");
  console.log("歌词渐显到 95% 用时:", await p, "ms");
  await sleep(600);
  p = ev(`window.__outT('#p-lyrics','fullscreen')`, true); await key("ArrowLeft");
  console.log("歌词从按键到彻底收起:", await p, "ms");

  ws.close(); child.kill(); await sleep(700); process.exit(0);
})().catch(e => { console.error("ERR", e); child.kill(); process.exit(1); });
