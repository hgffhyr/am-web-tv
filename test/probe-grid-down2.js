const cdp = require("./cdp");
const BASE = process.env.BASE || "http://127.0.0.1:8787";
const st = `(() => {
  var el = document.querySelector('.focus'); var inner = document.getElementById('inner');
  var r = el ? el.getBoundingClientRect() : {top:0,bottom:0};
  var bx = document.getElementById('scroller').getBoundingClientRect();
  return { txt: el ? (el.textContent||'').trim().slice(0,8) : 'none',
    top: Math.round(r.top), bottom: Math.round(r.bottom),
    viewTop: Math.round(bx.top), viewBottom: Math.round(bx.bottom), ty: inner.dataset.ty };
})()`;
(async () => {
  cdp.launch(BASE + "/music", { width: 1920, height: 1080 });
  const c = await cdp.connect();
  await cdp.sleep(6000);
  for (let i = 1; i <= 10; i++) {
    await cdp.key(c, "ArrowDown"); await cdp.sleep(600);
    console.log(i + ":", JSON.stringify(await cdp.evalJS(c, st)));
  }
  await cdp.shot(c, "out/view/grid-down.png");
  for (let i = 1; i <= 3; i++) { await cdp.key(c, "ArrowUp"); await cdp.sleep(600); }
  console.log("up3:", JSON.stringify(await cdp.evalJS(c, st)));
  process.exit(0);
})().catch(e => { console.error(e.message); process.exit(1); });
