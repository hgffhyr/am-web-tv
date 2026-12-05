/* 临时自测：资料库右侧（专辑/歌曲/最近喜欢）鼠标滚轮 */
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
async function wheel(x, y, deltaY) {
  await rpc("Input.dispatchMouseEvent", { type: "mouseWheel", x, y, deltaX: 0, deltaY });
}
async function state() {
  return evalJS(`(() => {
    const c = document.querySelector("#l-content");
    const w = c && c.querySelector(".lgrid, .llist");
    const r = c && c.getBoundingClientRect();
    return {
      lib: document.querySelector("#library").className,
      cats: [...document.querySelectorAll("#l-cats .lcat")].map(e => e.textContent),
      cat: (document.querySelector("#l-cats .lcat.on") || {}).textContent || "",
      wrap: w && w.id,
      rows: (w && w.children.length) || 0,
      transform: w ? getComputedStyle(w).transform : "",
      rect: r ? { x: r.left + r.width / 2, y: r.top + r.height / 2 } : null
    };
  })()`);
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
  await rpc("Page.enable"); await rpc("Runtime.enable");
  await rpc("Page.navigate", { url: "http://127.0.0.1:8787/music?embed=1" });
  await sleep(4000);
  await evalJS(`document.querySelector('#tabs .tab[data-tab="1"]').click()`);
  await sleep(2200);
  const first = await state();
  if (!first.rect) throw new Error("library content not ready: " + JSON.stringify(first));

  const results = [];
  const n = first.cats.length;
  for (let i = 0; i < n; i++) {
    await evalJS(`document.querySelectorAll("#l-cats .lcat")[${i}].click()`);
    await sleep(900);
    const before = await state();
    if (!before.rect) { results.push({ i, before, skipped: true }); continue; }
    await wheel(before.rect.x, before.rect.y, 700);
    await sleep(900);
    const after = await state();
    results.push({
      i, cat: before.cat, wrap: before.wrap, rows: before.rows,
      before: before.transform, after: after.transform,
      moved: before.transform !== after.transform
    });
  }

  console.log(JSON.stringify({ first, results }, null, 2));
  ws.close();
})().catch(e => { console.error(e); process.exit(1); });
