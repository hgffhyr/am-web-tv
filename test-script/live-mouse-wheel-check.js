/* 临时自测：真实 WebView2 外壳里进入音乐后指针可见 + 滚轮 */
const CDP = process.env.CDP || "http://127.0.0.1:9222";
let ws, seq = 0;
const pending = new Map();
const rpc = (method, params) => new Promise((resolve, reject) => {
  const id = ++seq;
  pending.set(id, { resolve, reject });
  ws.send(JSON.stringify({ id, method, params: params || {} }));
});
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
async function evalJS(expression) {
  const r = await rpc("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true });
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.text + " " + (r.exceptionDetails.exception || {}).description);
  return r.result.value;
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
  await rpc("Page.navigate", { url: "http://127.0.0.1:8787/" });
  await sleep(3000);
  await evalJS("openMusic()");
  await sleep(3000);
  const before = await evalJS(`(() => {
    const f = document.getElementById('appFrame');
    return {
      body: document.body.className,
      frameCursor: getComputedStyle(f).cursor,
      innerCursor: getComputedStyle(f.contentDocument.body).cursor,
      cards: f.contentDocument.querySelectorAll('#inner .card').length,
      transform: getComputedStyle(f.contentDocument.getElementById('inner')).transform
    };
  })()`);
  await rpc("Input.dispatchMouseEvent", { type: "mouseWheel", x: 960, y: 540, deltaX: 0, deltaY: 600 });
  await sleep(1000);
  const after = await evalJS(`(() => {
    const f = document.getElementById('appFrame');
    return getComputedStyle(f.contentDocument.getElementById('inner')).transform;
  })()`);
  console.log(JSON.stringify({ before, after, wheelMoved: before.transform !== after }));
  ws.close();
})().catch(e => { console.error(e); process.exit(1); });
