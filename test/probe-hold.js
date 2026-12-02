const cdp = require("./cdp");
const press = (k, n, gap) => `(async () => { for (let i=0;i<${n};i++){ document.dispatchEvent(new KeyboardEvent('keydown',{key:'${k}',bubbles:true})); await new Promise(r=>setTimeout(r,${gap})); } })()`;
const gridState = `(() => {
  var f = document.querySelector('#inner .focus'); var sc = document.getElementById('scroller').getBoundingClientRect();
  var r = f ? f.getBoundingClientRect() : null;
  return { txt: f ? f.textContent.trim().slice(0,12) : 'none', fy: r?Math.round(r.top):-1, fbot: r?Math.round(r.bottom):-1,
    top: Math.round(sc.top), bot: Math.round(sc.bottom), ok: r ? (r.top >= sc.top-2 && r.bottom <= sc.bottom+2) : false };
})()`;
const detState = `(() => {
  var box = document.getElementById('d-tracks').getBoundingClientRect();
  var f = document.querySelector('#d-tracks .tr.focus'); var r = f ? f.getBoundingClientRect() : null;
  return { txt: f ? f.textContent.trim().slice(0,12) : 'none', fy: r?Math.round(r.top):-1, fbot: r?Math.round(r.bottom):-1,
    bot: Math.round(box.bottom), ok: r ? (r.top >= box.top-2 && r.bottom <= box.bottom+2) : false };
})()`;
(async () => {
  // 详情页长按下键
  cdp.launch("http://127.0.0.1:8787/music?view=detail", { width: 1920, height: 1080 });
  let c = await cdp.connect();
  await cdp.sleep(7000);
  await cdp.evalJS(c, press("ArrowDown", 26, 25));
  await cdp.sleep(260);
  console.log("详情长按↓26:", JSON.stringify(await cdp.evalJS(c, detState)));
  await cdp.evalJS(c, press("ArrowUp", 26, 25));
  await cdp.sleep(260);
  console.log("详情长按↑26:", JSON.stringify(await cdp.evalJS(c, detState)));
  process.exit(0);
})().catch(e => { console.error(e.message); process.exit(1); });
