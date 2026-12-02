const cdp = require("./cdp");
const press = (k, n, gap) => `(async () => { for (let i=0;i<${n};i++){ document.dispatchEvent(new KeyboardEvent('keydown',{key:'${k}',bubbles:true})); await new Promise(r=>setTimeout(r,${gap})); } })()`;
const g = `(() => {
  var f = document.querySelector('#inner .focus'); var sc = document.getElementById('scroller').getBoundingClientRect();
  var r = f ? f.getBoundingClientRect() : null;
  return { txt: f ? f.textContent.trim().slice(0,12) : 'none', fy: r?Math.round(r.top):-1, fbot: r?Math.round(r.bottom):-1,
    top: Math.round(sc.top), bot: Math.round(sc.bottom), jump: document.getElementById('inner').classList.contains('jump'),
    ok: r ? (r.top >= sc.top-2 && r.bottom <= sc.bottom+2) : false };
})()`;
(async () => {
  cdp.launch("http://127.0.0.1:8787/music", { width: 1920, height: 1080 });
  const c = await cdp.connect();
  await cdp.sleep(6500);
  await cdp.evalJS(c, press("ArrowDown", 30, 25));
  await cdp.sleep(300);
  console.log("主页长按↓30:", JSON.stringify(await cdp.evalJS(c, g)));
  await cdp.evalJS(c, press("ArrowUp", 30, 25));
  await cdp.sleep(300);
  console.log("主页长按↑30:", JSON.stringify(await cdp.evalJS(c, g)));
  await cdp.evalJS(c, press("ArrowDown", 12, 25)); await cdp.sleep(300);
  await cdp.evalJS(c, press("ArrowRight", 12, 25)); await cdp.sleep(300);
  console.log("主页长按→12:", JSON.stringify(await cdp.evalJS(c, g)));
  await cdp.shot(c, "C:/Users/24368/Doubao/chats/2026-12-02/new-chat-1/am-web-tv/out/view/grid-hold.png");
  process.exit(0);
})().catch(e => { console.error(e.message); process.exit(1); });
