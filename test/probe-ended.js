const cdp = require("./cdp");
const BASE = process.env.BASE || "http://127.0.0.1:8787";
const dump = `(() => {
  var ids = ['player','detail','library','account','menu','pl','queue','quit','inner','stage','searchbar'];
  var o = {};
  ids.forEach(id => { var el = document.getElementById(id); o[id] = el ? el.className + '|' + getComputedStyle(el).display + '|z' + getComputedStyle(el).zIndex : 'null'; });
  o.innerKids = document.getElementById('inner').children.length;
  o.cards = document.querySelectorAll('#inner .card').length;
  return o;
})()`;
(async () => {
  cdp.launch(BASE + "/music", { width: 1920, height: 1080 });
  const c = await cdp.connect();
  await cdp.sleep(6000);
  console.log("A 初始:", JSON.stringify(await cdp.evalJS(c, dump)));
  await cdp.evalJS(c, "document.querySelector('#inner .trow').click(); 1");
  await cdp.sleep(2200);
  await cdp.key(c, "Escape"); await cdp.sleep(1000);
  console.log("B 回主界面:", JSON.stringify(await cdp.evalJS(c, dump)));
  await cdp.shot(c, "out/view/ended-before.png");
  await cdp.evalJS(c, "document.getElementById('au').dispatchEvent(new Event('ended')); 1");
  await cdp.sleep(2500);
  console.log("C 结束之后:", JSON.stringify(await cdp.evalJS(c, dump)));
  await cdp.shot(c, "out/view/ended-stay.png");
  process.exit(0);
})().catch(e => { console.error(e.message); process.exit(1); });
