/* 临时自测：播放页鼠标悬停焦点 + 点击先亮焦点再进歌词/清单 */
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
async function move(x, y) {
  await rpc("Input.dispatchMouseEvent", { type: "mouseMoved", x, y, buttons: 0 });
  await sleep(100);
}
async function click(x, y) {
  await rpc("Input.dispatchMouseEvent", { type: "mousePressed", x, y, button: "left", buttons: 1, clickCount: 1 });
  await rpc("Input.dispatchMouseEvent", { type: "mouseReleased", x, y, button: "left", buttons: 0, clickCount: 1 });
}
async function rect(selector) {
  return evalJS(`(() => {
    const e = document.querySelector(${JSON.stringify(selector)});
    if (!e) return null;
    const r = e.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2, w: r.width, h: r.height };
  })()`);
}
async function focusText() {
  return evalJS(`(() => {
    const f = document.querySelector("#player .focus");
    return f ? (f.id || f.dataset.c || f.className) : "none";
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
  await sleep(4500);
  const gate = await evalJS(`(() => ({
    gate: document.querySelector("#gate") ? getComputedStyle(document.querySelector("#gate")).display : "missing",
    gateClass: (document.querySelector("#gate") || {}).className || "",
    cards: document.querySelectorAll("#inner .card").length
  }))()`);
  if (!gate.cards) throw new Error("music page not ready: " + JSON.stringify(gate));
  await evalJS(`(document.querySelector("#inner .trow") || document.querySelector("#inner .card")).click()`);
  await sleep(1000);
  const entry = await evalJS(`(() => ({
    player: document.querySelector("#player").className,
    focus: (document.querySelector("#player .focus") || {}).id || "none",
    ctrlFocus: document.querySelectorAll("#p-ctrl .focus").length,
    queueFocus: document.querySelectorAll("#p-queue.focus").length
  }))()`);
  await rpc("Input.dispatchKeyEvent", { type: "keyDown", key: "ArrowLeft", code: "ArrowLeft", windowsVirtualKeyCode: 37, nativeVirtualKeyCode: 37 });
  await rpc("Input.dispatchKeyEvent", { type: "keyUp", key: "ArrowLeft", code: "ArrowLeft", windowsVirtualKeyCode: 37, nativeVirtualKeyCode: 37 });
  await sleep(120);
  const keyFocus = await focusText();
  const keyDebug = await evalJS(`(() => ({
    player: document.querySelector("#player").className,
    hint: (document.querySelector("#hint") || {}).textContent || "",
    ctrlFocus: document.querySelectorAll("#p-ctrl .focus").length,
    allFocus: [...document.querySelectorAll("#player .focus")].map(e => e.id || e.dataset.c || e.className),
    active: document.activeElement && document.activeElement.tagName
  }))()`);

  const lyr = await rect("#p-lbtn");
  await move(lyr.x, lyr.y);
  const hoverLyr = await focusText();
  if (process.env.SHOT) {
    const shot = await rpc("Page.captureScreenshot", { format: "png" });
    require("fs").writeFileSync(process.env.SHOT, Buffer.from(shot.data, "base64"));
  }
  const art = await rect("#p-art");
  await move(art.x, art.y);
  const hoverOff = await evalJS(`document.querySelectorAll("#player .focus").length`);
  await move(lyr.x, lyr.y);
  await click(lyr.x, lyr.y);
  await sleep(80);
  const clickLyr = await focusText();
  await sleep(350);
  const full = await evalJS(`(() => ({
    fs: document.querySelector("#p-lyrics").classList.contains("fullscreen"),
    pc: document.querySelector("#player").className,
    left: getComputedStyle(document.querySelector("#player .left")).opacity
  }))()`);
  await rpc("Input.dispatchKeyEvent", { type: "keyDown", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27, nativeVirtualKeyCode: 27 });
  await rpc("Input.dispatchKeyEvent", { type: "keyUp", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27, nativeVirtualKeyCode: 27 });
  await sleep(500);

  const q = await rect("#p-queue");
  await move(q.x, q.y);
  const hoverQ = await focusText();
  await click(q.x, q.y);
  await sleep(80);
  const clickQ = await focusText();
  await sleep(400);
  const queueOpen = await evalJS(`document.querySelector("#queue").classList.contains("on")`);

  console.log(JSON.stringify({ gate, entry, keyFocus, keyDebug, hoverLyr, hoverOff, clickLyr, full, hoverQ, clickQ, queueOpen }, null, 2));
  ws.close();
})().catch(e => { console.error(e); process.exit(1); });
