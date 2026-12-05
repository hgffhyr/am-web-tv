/* 临时自测：音乐主页鼠标滚轮 + 指针可见 */
const CDP = process.env.CDP || "http://127.0.0.1:9333";
const URL_ = process.argv[2] || "http://127.0.0.1:8787/music?embed=1";
let ws, seq = 0;
const pending = new Map();
const rpc = (method, params) => new Promise((resolve, reject) => {
  const id = ++seq;
  pending.set(id, { resolve, reject });
  ws.send(JSON.stringify({ id, method, params: params || {} }));
});
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function evalJS(expression) {
  const r = await rpc("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true });
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.text + " " + (r.exceptionDetails.exception || {}).description);
  return r.result.value;
}
async function waitFor(fn, timeout = 15000, step = 300) {
  const end = Date.now() + timeout;
  while (Date.now() < end) {
    const v = await fn();
    if (v) return v;
    await sleep(step);
  }
  return null;
}
(async () => {
  const list = await fetch(CDP + "/json/list").then(r => r.json());
  const page = list.find(t => t.type === "page");
  ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
  ws.onmessage = (ev) => {
    const m = JSON.parse(ev.data);
    if (m.id && pending.has(m.id)) {
      const p = pending.get(m.id); pending.delete(m.id);
      m.error ? p.reject(new Error(m.error.message)) : p.resolve(m.result);
    }
  };
  await rpc("Page.enable");
  await rpc("Runtime.enable");
  await rpc("Emulation.setDeviceMetricsOverride", { width: 1920, height: 1080, deviceScaleFactor: 1, mobile: false });
  await rpc("Page.navigate", { url: URL_ });
  await sleep(3500);
  const gate = await evalJS("getComputedStyle(document.getElementById('gate')).display");
  const cardCount = await evalJS("document.querySelectorAll('#inner .card').length");
  console.log("gate=" + gate + " cards=" + cardCount);
  const cursor = await evalJS("getComputedStyle(document.body).cursor + '|' + document.body.className");
  console.log("cursor=" + cursor);
  const before = await evalJS("getComputedStyle(document.getElementById('inner')).transform");
  await rpc("Input.dispatchMouseEvent", { type: "mouseWheel", x: 960, y: 540, deltaX: 0, deltaY: 600 });
  await sleep(800);
  const after = await evalJS("getComputedStyle(document.getElementById('inner')).transform");
  console.log("before=" + before);
  console.log("after=" + after);
  console.log("wheelMoved=" + (before !== after));
  ws.close();
})().catch(e => { console.error(e); process.exit(1); });
