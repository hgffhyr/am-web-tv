const { spawn } = require("child_process");
const http = require("http");
const fs = require("fs");
const WebSocket = require("ws");
const PORT = 9436;
const EDGE = "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe";
const PROF = "C:\\Users\\24368\\AppData\\Local\\Temp\\edge-t-" + Date.now();
const OUT = "C:\\Users\\24368\\Doubao\\chats\\2026-12-02\\new-chat-1\\am-web-tv\\";
const child = spawn(EDGE, ["--headless=new", "--remote-debugging-port=" + PORT, "--user-data-dir=" + PROF,
  "--window-size=1920,1080", "--autoplay-policy=no-user-gesture-required", "http://127.0.0.1:8787/"], { stdio: "ignore" });
function getJSON(p) { return new Promise((res, rej) => { http.get({ host: "127.0.0.1", port: PORT, path: p }, r => { let d = ""; r.on("data", c => d += c); r.on("end", () => { try { res(JSON.parse(d)); } catch (e) { rej(e); } }); }).on("error", rej); }); }
const sleep = ms => new Promise(r => setTimeout(r, ms));
(async () => {
  let list = null;
  for (let i = 0; i < 40; i++) { try { list = await getJSON("/json/list"); if (list.length) break; } catch (e) {} await sleep(400); }
  const ws = new WebSocket(list.find(t => t.type === "page").webSocketDebuggerUrl, { perMessageDeflate: false });
  let id = 0; const w = {};
  ws.on("message", m => { const d = JSON.parse(m); if (d.id && w[d.id]) { w[d.id](d); delete w[d.id]; } });
  await new Promise(r => ws.on("open", r));
  const send = (m, p = {}) => new Promise(r => { const i = ++id; w[i] = r; ws.send(JSON.stringify({ id: i, method: m, params: p })); });
  const ev = async (e, awaitP) => { const r = await send("Runtime.evaluate", { expression: e, returnByValue: true, awaitPromise: !!awaitP }); return r.result.result.value; };
  const key = async (k, wait = 700) => { const code = { ArrowRight: 39, ArrowDown: 40, Enter: 13, Escape: 27 }[k];
    await send("Input.dispatchKeyEvent", { type: "rawKeyDown", key: k, code: k, windowsVirtualKeyCode: code });
    await send("Input.dispatchKeyEvent", { type: "keyUp", key: k, code: k, windowsVirtualKeyCode: code });
    await sleep(wait); };
  const shot = async n => { const s = await send("Page.captureScreenshot", { format: "png" }); fs.writeFileSync(OUT + n, Buffer.from(s.result.data, "base64")); };

  await sleep(4000);
  await key("ArrowRight"); await key("Enter", 1000);
  console.log("1 打开应用:", await ev("document.getElementById('appHost').classList.contains('on') + ' | iframe=' + !!document.getElementById('appFrame').getAttribute('src')"));
  await sleep(5000);   // 等启动屏 2s + 数据

  const audioQ = "document.getElementById('appFrame').contentDocument.querySelector('audio')";
  console.log("2 应用内页面:", await ev("document.getElementById('appFrame').contentDocument.title"));

  await ev(`(async()=>{const w=document.getElementById('appFrame').contentWindow;const d=w.document;const a=d.querySelector('audio');
    const p=await w.fetch('/json/preview?id=3465201773').then(r=>r.json());
    a.src=p.stream||p.previewUrl; await a.play().catch(()=>{}); return a.currentTime;})()`, true);

  await sleep(1500);
  const t1 = await ev(audioQ + ".currentTime");
  console.log("3 播放中 t=", t1.toFixed(2));

  await key("Escape", 1200);   // 应用首页按返回 → 回桌面
  const st = await ev("JSON.stringify({hostOn:document.getElementById('appHost').classList.contains('on'), focus:document.querySelector('.tile.focused')?.dataset.name, paused:" + audioQ + ".paused})");
  console.log("4 回桌面:", st);
  const t2 = await ev(audioQ + ".currentTime");
  await sleep(1600);
  const t3 = await ev(audioQ + ".currentTime");
  console.log("5 桌面下继续播放:", t2.toFixed(2), "→", t3.toFixed(2), (t3 > t2 + 1 ? "OK 还在放" : "× 停了"));
  await shot("shot-home-playing.png");

  // 再进一次，应该秒回、不重载
  await key("Enter", 1500);
  console.log("6 再进应用:", await ev("JSON.stringify({hostOn:document.getElementById('appHost').classList.contains('on'), t:" + audioQ + ".currentTime, paused:" + audioQ + ".paused})"));
  ws.close(); child.kill(); await sleep(500); process.exit(0);
})().catch(e => { console.error("ERR", e); child.kill(); process.exit(1); });
