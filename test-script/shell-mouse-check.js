/* 临时自测：从 Aerial 桌面进 Apple Music 后鼠标指针可见 */
const CDP = process.env.CDP || "http://127.0.0.1:9333";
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
  await rpc("Emulation.setDeviceMetricsOverride", { width: 1920, height: 1080, deviceScaleFactor: 1, mobile: false });
  await rpc("Page.navigate", { url: "http://127.0.0.1:8787/" });
  await sleep(3500);
  const opened = await evalJS("typeof openMusic === 'function'");
  if (opened) await evalJS("openMusic()");
  await sleep(3000);
  const out = await evalJS(`(() => {
    const f = document.getElementById('appFrame');
    let inner = {};
    try {
      inner = {
        cls: f.contentDocument.body.className,
        cursor: getComputedStyle(f.contentDocument.body).cursor,
        cards: f.contentDocument.querySelectorAll('#inner .card').length
      };
    } catch (e) { inner = { error: String(e) }; }
    return {
      body: document.body.className,
      html: document.documentElement.className,
      frameCursor: getComputedStyle(f).cursor,
      frameSrc: f.getAttribute('src'),
      inner
    };
  })()`);
  console.log(JSON.stringify(out));
  ws.close();
})().catch(e => { console.error(e); process.exit(1); });
