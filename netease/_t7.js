const { spawn } = require("child_process");
const http = require("http");
const WebSocket = require("ws");
const PORT = 9434;
const EDGE = "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe";
const PROF = "C:\\Users\\24368\\AppData\\Local\\Temp\\edge-t-" + Date.now();
const child = spawn(EDGE, ["--headless=new", "--remote-debugging-port=" + PORT, "--user-data-dir=" + PROF,
  "--window-size=1920,1080", "http://127.0.0.1:8787/"], { stdio: "ignore" });
function getJSON(p) { return new Promise((res, rej) => { http.get({ host: "127.0.0.1", port: PORT, path: p }, r => { let d = ""; r.on("data", c => d += c); r.on("end", () => { try { res(JSON.parse(d)); } catch (e) { rej(e); } }); }).on("error", rej); }); }
const sleep = ms => new Promise(r => setTimeout(r, ms));
(async () => {
  let list = null;
  for (let i = 0; i < 40; i++) { try { list = await getJSON("/json/list"); if (list.length) break; } catch (e) {} await sleep(400); }
  const ws = new WebSocket(list.find(t => t.type === "page").webSocketDebuggerUrl, { perMessageDeflate: false });
  let id = 0; const w = {}; const logs = [];
  ws.on("message", m => { const d = JSON.parse(m);
    if (d.method === "Runtime.exceptionThrown") logs.push("EXC " + d.params.exceptionDetails.text);
    if (d.id && w[d.id]) { w[d.id](d); delete w[d.id]; } });
  await new Promise(r => ws.on("open", r));
  const send = (m, p = {}) => new Promise(r => { const i = ++id; w[i] = r; ws.send(JSON.stringify({ id: i, method: m, params: p })); });
  await send("Runtime.enable");
  const ev = async e => (await send("Runtime.evaluate", { expression: e, returnByValue: true })).result.result.value;
  const key = async (k, wait = 800) => { const code = { ArrowRight: 39, Enter: 13, Escape: 27 }[k];
    await send("Input.dispatchKeyEvent", { type: "rawKeyDown", key: k, code: k, windowsVirtualKeyCode: code });
    await send("Input.dispatchKeyEvent", { type: "keyUp", key: k, code: k, windowsVirtualKeyCode: code });
    await sleep(wait); };

  await sleep(4000);
  await key("Enter", 900);   // HDMI 1 磁贴
  console.log("按 Enter 后 OSD 元素:", await ev("document.getElementById('osd') ? 'still-there' : 'gone'"));
  console.log("焦点:", await ev("document.querySelector('.tile.focused')?.dataset.name"));
  await key("ArrowRight");
  console.log("焦点:", await ev("document.querySelector('.tile.focused')?.dataset.name"));
  await key("Enter", 3600);
  console.log("跳到:", await ev("location.pathname"));
  console.log("异常:", JSON.stringify(logs));
  ws.close(); child.kill(); await sleep(500); process.exit(0);
})().catch(e => { console.error("ERR", e); child.kill(); process.exit(1); });
