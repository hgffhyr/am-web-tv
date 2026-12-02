const { spawn } = require("child_process");
const http = require("http");
const WebSocket = require("ws");
const PORT = 9423;
const EDGE = "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe";
const PROF = "C:\\Users\\24368\\AppData\\Local\\Temp\\edge-t-" + Date.now();
const child = spawn(EDGE, ["--headless=new", "--remote-debugging-port=" + PORT, "--user-data-dir=" + PROF,
  "--window-size=1920,1080", "http://127.0.0.1:8787/music"], { stdio: "ignore" });
function getJSON(p) { return new Promise((res, rej) => { http.get({ host: "127.0.0.1", port: PORT, path: p }, r => { let d = ""; r.on("data", c => d += c); r.on("end", () => { try { res(JSON.parse(d)); } catch (e) { rej(e); } }); }).on("error", rej); }); }
const sleep = ms => new Promise(r => setTimeout(r, ms));
(async () => {
  let list = null;
  for (let i = 0; i < 40; i++) { try { list = await getJSON("/json/list"); if (list.length) break; } catch (e) {} await sleep(500); }
  const ws = new WebSocket(list.find(t => t.type === "page").webSocketDebuggerUrl, { perMessageDeflate: false });
  let id = 0; const w = {}; const logs = [];
  ws.on("message", m => { const d = JSON.parse(m);
    if (d.method === "Runtime.consoleAPICalled") logs.push(d.params.args.map(a => a.value || a.description).join(" "));
    if (d.method === "Runtime.exceptionThrown") logs.push("EXC " + (d.params.exceptionDetails.text || "") + " " + (d.params.exceptionDetails.exception && d.params.exceptionDetails.exception.description));
    if (d.id && w[d.id]) { w[d.id](d); delete w[d.id]; } });
  await new Promise(r => ws.on("open", r));
  const send = (m, p = {}) => new Promise(r => { const i = ++id; w[i] = r; ws.send(JSON.stringify({ id: i, method: m, params: p })); });
  await send("Runtime.enable");
  const ev = async e => (await send("Runtime.evaluate", { expression: e, returnByValue: true, awaitPromise: true })).result.result.value;
  await sleep(5000);
  console.log("loading:", await ev("document.querySelector('#loading')?.textContent + '|display=' + (document.querySelector('#loading')?.style.display)"));
  console.log("inner children:", await ev("document.querySelector('#inner')?.children.length"));
  console.log("fetch /json/home:", await ev("fetch('/json/home').then(r=>r.json()).then(d=>Object.keys(d).join(',') + ' shelves=' + (d.shelves||[]).length).catch(e=>'ERR '+e.message)"));
  console.log("logs:", JSON.stringify(logs.slice(0, 8)));
  ws.close(); child.kill(); await sleep(500); process.exit(0);
})().catch(e => { console.error("ERR", e); child.kill(); process.exit(1); });
