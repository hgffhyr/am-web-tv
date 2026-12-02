const cdp = require("./cdp");
const BASE = process.env.BASE || "http://127.0.0.1:8787";
const st = `(() => {
  var el = document.querySelector('.focus');
  var inner = document.getElementById('inner');
  var r = el ? el.getBoundingClientRect() : {top:0,bottom:0,left:0,height:0};
  return { cls: el ? el.className : 'none', txt: el ? (el.textContent||'').trim().slice(0,10) : '',
    top: Math.round(r.top), bottom: Math.round(r.bottom), ty: inner.dataset.ty,
    scrollH: inner.scrollHeight, viewH: document.getElementById('scroller') ? document.getElementById('scroller').clientHeight : 0 };
})()`;
(async () => {
  cdp.launch(BASE + "/music", { width: 1920, height: 1080 });
  const c = await cdp.connect();
  await cdp.sleep(6000);
  console.log("0:", JSON.stringify(await cdp.evalJS(c, st)));
  for (let i = 1; i <= 8; i++) {
    await cdp.key(c, "ArrowDown"); await cdp.sleep(450);
    console.log(i + ":", JSON.stringify(await cdp.evalJS(c, st)));
  }
  await cdp.shot(c, "out/view/grid-down.png");
  process.exit(0);
})().catch(e => { console.error(e.message); process.exit(1); });
