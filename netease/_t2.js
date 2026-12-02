const { spawn } = require("child_process");
const http = require("http");
const fs = require("fs");
const WebSocket = require("ws");
const PORT = 9425;
const EDGE = "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe";
const PROF = "C:\\Users\\24368\\AppData\\Local\\Temp\\edge-t-" + Date.now();
const OUT = "C:\\Users\\24368\\Doubao\\chats\\2026-12-02\\new-chat-1\\am-web-tv\\";
const child = spawn(EDGE, ["--headless=new", "--remote-debugging-port=" + PORT, "--user-data-dir=" + PROF,
  "--window-size=1920,1080", "--autoplay-policy=no-user-gesture-required", "http://127.0.0.1:8787/"], { stdio: "ignore" });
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
  const ev = async e => (await send("Runtime.evaluate", { expression: e, returnByValue: true })).result.result.value;
  const key = async (k, wait = 600) => { const code = { ArrowRight: 39, ArrowLeft: 37, ArrowDown: 40, ArrowUp: 38, Enter: 13, Escape: 27, Backspace: 8 }[k];
    await send("Input.dispatchKeyEvent", { type: "rawKeyDown", key: k, code: k, windowsVirtualKeyCode: code });
    await send("Input.dispatchKeyEvent", { type: "keyUp", key: k, code: k, windowsVirtualKeyCode: code });
    await sleep(wait); };
  const shot = async name => { const s = await send("Page.captureScreenshot", { format: "png" });
    fs.writeFileSync(OUT + name, Buffer.from(s.result.data, "base64")); };

  await sleep(4500);
  console.log("1 桌面:", await ev("location.pathname + ' | tiles=' + document.querySelectorAll('.tile').length + ' | focus=' + (document.querySelector('.tile.focused')?.dataset.name || '-')"));
  await shot("shot-home.png");

  await key("ArrowRight");
  console.log("2 焦点:", await ev("document.querySelector('.tile.focused')?.dataset.name"));

  await key("Enter", 3800);
  console.log("3 进入音乐:", await ev("location.pathname + ' | shelves=' + document.querySelectorAll('.shelf').length"));
  await shot("shot-music-from-home.png");

  await key("Backspace", 900);
  console.log("4 返回桌面:", await ev("location.pathname + ' | title=' + document.title"));

  ws.close(); child.kill(); await sleep(600); process.exit(0);
})().catch(e => { console.error("ERR", e); child.kill(); process.exit(1); });
