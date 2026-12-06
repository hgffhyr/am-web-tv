/* Apple TV 边界按键动画验证：CDP 9333，逐项检查 .bump-* 与 computed animation */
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
const VK = { ArrowUp: 38, ArrowDown: 40, ArrowLeft: 37, ArrowRight: 39, Enter: 13, Escape: 27 };
async function key(name) {
  await rpc("Input.dispatchKeyEvent", { type: "keyDown", key: name, windowsVirtualKeyCode: VK[name], nativeVirtualKeyCode: VK[name] });
  await rpc("Input.dispatchKeyEvent", { type: "keyUp", key: name, windowsVirtualKeyCode: VK[name], nativeVirtualKeyCode: VK[name] });
}
async function waitFor(fn, timeout = 12000) {
  const end = Date.now() + timeout;
  while (Date.now() < end) {
    const v = await fn();
    if (v) return v;
    await sleep(120);
  }
  return null;
}
const results = [];
function ok(name, cond, extra) {
  results.push({ name, pass: !!cond, extra });
  console.log((cond ? "PASS " : "FAIL ") + name + (extra != null ? "  " + JSON.stringify(extra) : ""));
}
async function load(focus) {
  await rpc("Page.navigate", { url: BASE + "?focus=" + focus });
  await waitFor(() => evalJS(`!!document.querySelector('.f') && !document.getElementById('splash')`));
  await sleep(700);
}
async function snapshot() {
  return evalJS(`(()=>{const el=document.querySelector('.f');if(!el)return null;const cs=getComputedStyle(el);return {
    cls:el.className, tag:el.tagName, text:(el.textContent||'').trim().slice(0,20),
    anim:cs.animationName, translate:cs.translate
  }})()`);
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

  await load("rail:0:0");
  await key("ArrowLeft");
  await sleep(80);
  let s = await snapshot();
  ok("货架左边界：bump-left + 动画生效", s && /\bbump-left\b/.test(s.cls) && s.anim === "atvBumpLeft", s);
  await sleep(450);
  s = await snapshot();
  ok("边界类 360ms 后自动清理", s && !/bump-/.test(s.cls), s && { cls: s.cls });

  await load("rail:0:0");
  const railCount = await evalJS(`document.querySelectorAll('.rail').length`);
  const lastRail = Math.max(0, railCount - 1);

  const contRows = await evalJS(`[...document.querySelectorAll('.rail')].map((r,i)=>r.classList.contains('cont')?i:-1).filter(i=>i>=0)`);
  for (const ci of contRows || []) {
    await load("rail:" + ci + ":0");
    const clip = await evalJS(`(()=>{const el=document.querySelector('.card.f');const row=el.closest('.row');const er=el.getBoundingClientRect(),rr=row.getBoundingClientRect();return {topGap:Math.round(er.top-rr.top),bottomGap:Math.round(rr.bottom-er.bottom),rowTop:Math.round(rr.top),rowBottom:Math.round(rr.bottom)}})()`);
    ok("第二排焦点环完整（第" + (ci + 1) + "排）", clip && clip.topGap >= 4 && clip.bottomGap >= 4, clip);
  }
  await load("rail:" + lastRail + ":0");
  await key("ArrowDown");
  await sleep(80);
  s = await snapshot();
  ok("货架下边界：bump-down + 动画生效", s && /\bbump-down\b/.test(s.cls) && s.anim === "atvBumpDown", s);

  await load("rail:" + lastRail + ":0");
  const geo = await evalJS(`(()=>{const el=document.querySelector('.card.f');const r=el.getBoundingClientRect();return {vh:innerHeight,bottom:Math.round(r.bottom),bottomGap:Math.round(innerHeight-r.bottom),scroll:Math.round(document.getElementById('scroll').scrollTop)}})()`);
  ok("最后一行焦点下方留白", geo && geo.bottomGap >= 60, geo);

  await load("rail:" + lastRail + ":0");
  await key("ArrowUp");
  await sleep(800);
  const upGeo = await evalJS(`(()=>{const el=document.querySelector('.card.f');const r=el.getBoundingClientRect();return {top:Math.round(r.top),topGap:Math.round(r.top),scroll:Math.round(document.getElementById('scroll').scrollTop)}})()`);
  ok("上移后焦点居中避开顶栏", upGeo && upGeo.topGap >= 160, upGeo);
  s = await snapshot();
  ok("货架中间上移不触发边界动画", s && !/bump-/.test(s.cls), s && { cls: s.cls });

  await load("rail:1:0");
  await key("ArrowUp");
  await sleep(500);
  await key("ArrowUp");
  await sleep(800);
  const heroGeo = await evalJS(`(()=>{const sc=document.getElementById('scroll');return {scroll:Math.round(sc.scrollTop),focus:document.querySelector('.f')&&document.querySelector('.f').textContent.trim().slice(0,10)}})()`);
  ok("连续上移回主视觉自动回顶", heroGeo && heroGeo.scroll <= 1, heroGeo);

  const firstRailLast = await evalJS(`document.querySelectorAll('.rail')[0].querySelectorAll('.card').length - 1`);
  await load("rail:0:" + firstRailLast);
  await key("ArrowRight");
  await sleep(80);
  s = await snapshot();
  ok("货架右边界：bump-right + 动画生效", s && /\bbump-right\b/.test(s.cls) && s.anim === "atvBumpRight", s);

  /* 回归：右侧倒数第 4 张起，焦点不能把 #app / #scroll 横向拖走。
     只允许当前 .row 自己滚动，顶栏和整页必须钉在 x=0。 */
  const midRail = railCount > 1 ? 1 : 0;
  const midCount = await evalJS(`document.querySelectorAll('.rail')[${midRail}].querySelectorAll('.card').length`);
  await load("rail:" + midRail + ":" + Math.max(0, midCount - 4));
  await key("ArrowRight");
  await sleep(900);
  await key("ArrowRight");
  await sleep(900);
  const railShift = await evalJS(`(()=>{const app=document.getElementById('app'),sc=document.getElementById('scroll');
    const row=document.querySelector('.card.f').closest('.row'),el=document.querySelector('.card.f'),r=el.getBoundingClientRect();
    return {appX:Math.round(app.scrollLeft),scrollX:Math.round(sc.scrollLeft),rowX:Math.round(row.scrollLeft),
      rowMax:Math.round(row.scrollWidth-row.clientWidth),cardLeft:Math.round(r.left),cardRight:Math.round(r.right),
      vw:innerWidth,text:(el.textContent||'').trim().slice(0,20)}})()`);
  ok("倒数第4张起焦点只滚货架，不拖整页", railShift && railShift.appX === 0 && railShift.scrollX === 0 && railShift.rowX > 0 && railShift.cardRight <= railShift.vw, railShift);
  {
    const shot = await rpc("Page.captureScreenshot", { format: "png" });
    const shotDir = require("path").join(__dirname, "shots");
    require("fs").mkdirSync(shotDir, { recursive: true });
    require("fs").writeFileSync(require("path").join(shotDir, "atv-rail-right-no-page-shift.png"), Buffer.from(shot.data, "base64"));
  }

  await load("nav:0:0");
  await key("ArrowUp");
  await sleep(80);
  s = await snapshot();
  ok("顶栏上边界：bump-up + 动画生效", s && /\bbump-up\b/.test(s.cls) && s.anim === "atvBumpUp", s);

  await load("nav:0:0");
  await key("ArrowLeft");
  await sleep(80);
  s = await snapshot();
  ok("顶栏左边界：bump-left + 动画生效", s && /\bbump-left\b/.test(s.cls) && s.anim === "atvBumpLeft", s);

  const shot = await rpc("Page.captureScreenshot", { format: "png" });
  const shotDir = require("path").join(__dirname, "shots");
  require("fs").mkdirSync(shotDir, { recursive: true });
  require("fs").writeFileSync(require("path").join(shotDir, "atv-edge-bump.png"), Buffer.from(shot.data, "base64"));

  const failed = results.filter((r) => !r.pass).length;
  console.log(`\n${results.length - failed}/${results.length} 通过`);
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(2); });
