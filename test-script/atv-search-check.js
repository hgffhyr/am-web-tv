/* Apple TV 搜索专项：输入阶段不请求、按确定才搜、完整片名能出结果 */
const CDP = process.env.CDP || "http://127.0.0.1:9333";
const BASE = process.argv[2] || "http://127.0.0.1:8787/appletv.html";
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
const VK = { Enter: 13 };
async function key(name) {
  await rpc("Input.dispatchKeyEvent", { type: "keyDown", key: name, windowsVirtualKeyCode: VK[name], nativeVirtualKeyCode: VK[name] });
  await rpc("Input.dispatchKeyEvent", { type: "keyUp", key: name, windowsVirtualKeyCode: VK[name], nativeVirtualKeyCode: VK[name] });
}
async function waitFor(fn, timeout = 30000) {
  const end = Date.now() + timeout;
  while (Date.now() < end) {
    const v = await fn();
    if (v) return v;
    await sleep(250);
  }
  return null;
}
const results = [];
function ok(name, cond, extra) {
  results.push({ name, pass: !!cond, extra });
  console.log((cond ? "PASS " : "FAIL ") + name + (extra != null ? "  " + JSON.stringify(extra) : ""));
}
async function state() {
  return evalJS(`(()=>{const grid=document.getElementById('sGrid');return {
    value:(document.getElementById('sInput')||{}).value||'',
    active:(document.activeElement||{}).id||'',
    cards:grid?grid.querySelectorAll('.card').length:0,
    hint:(document.getElementById('sHint')||{}).textContent||'',
    first:(grid&&grid.querySelector('.ttl')||{}).textContent||'',
    nores:(grid&&grid.querySelector('.nores')||{}).textContent||''
  }})()`);
}
async function type(text) {
  await evalJS(`(()=>{const i=document.getElementById('sInput');i.focus();i.value=${JSON.stringify(text)};i.dispatchEvent(new Event('input',{bubbles:true}));return i.value})()`);
  await sleep(450);
}
(async () => {
  const list = await fetch(CDP + "/json/list").then((r) => r.json());
  const page = list.find((t) => t.type === "page");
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
  await rpc("Page.navigate", { url: BASE + "?tab=search" });
  await waitFor(() => evalJS(`!!document.getElementById('sInput') && !document.getElementById('splash')`));
  await sleep(800);

  let s = await state();
  ok("搜索空态不显示全部片目", s.cards === 0 && !/全部片目/.test(s.hint) && /输入/.test(s.hint + s.nores), s);

  await type("大明王朝");
  s = await state();
  ok("输入中不发起搜索，结果区为空", s.cards === 0 && /按「确定」搜索/.test(s.hint + s.nores) && s.active === "sInput", s);

  await type("大明王朝1566");
  s = await state();
  ok("完整片名输入中仍不搜索", s.cards === 0 && /按「确定」搜索/.test(s.hint + s.nores), s);

  await key("Enter");
  s = await waitFor(async () => {
    const v = await state();
    return v.cards > 0 ? v : null;
  }, 35000);
  ok("按确定后完整片名出结果", s && s.cards > 0 && /大明王朝1566/.test(s.first), s);
  ok("首次确定停留在输入框，不误开结果", s && s.active === "sInput", s && { active: s.active });

  const failed = results.filter((r) => !r.pass).length;
  console.log(`\n${results.length - failed}/${results.length} 通过`);
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(2); });
