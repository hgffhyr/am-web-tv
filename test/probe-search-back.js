/* 搜索结果按返回应退回主页 */
const cdp = require("./cdp");
const BASE = process.env.BASE || "http://127.0.0.1:8787";
const st = `(() => ({
  bar: (document.getElementById('searchbar')||{className:''}).className,
  h: [...document.querySelectorAll('#inner .shelf-head h2')].map(e=>e.textContent.trim()).slice(0,3),
  rows: document.querySelectorAll('#inner .card, #inner .trow').length,
  focus: ((document.querySelector('.focus')||{}).textContent||'').trim().slice(0,12)
}))()`;
(async () => {
  cdp.launch(BASE + "/music", { width: 1920, height: 1080 });
  const c = await cdp.connect();
  await cdp.sleep(5500);
  console.log("① 主页:", JSON.stringify(await cdp.evalJS(c, st)));

  await cdp.evalJS(c, "document.querySelector('#tabs .tab[data-tab=\"2\"]').click(); 1");
  await cdp.sleep(700);
  await cdp.evalJS(c, "document.getElementById('q').value='周杰伦'; 1");
  await cdp.evalJS(c, "document.getElementById('qgo').click(); 1");
  await cdp.sleep(3500);
  console.log("② 搜索结果:", JSON.stringify(await cdp.evalJS(c, st)));

  await cdp.key(c, "Escape"); await cdp.sleep(2500);
  console.log("③ 按返回:", JSON.stringify(await cdp.evalJS(c, st)));
  await cdp.shot(c, "out/view/search-back.png");
  process.exit(0);
})().catch(e => { console.error(e.message); process.exit(1); });
