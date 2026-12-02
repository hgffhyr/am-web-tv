const cdp = require("./cdp");
const BASE = process.env.BASE || "http://127.0.0.1:8787";
const st = `(() => {
  var f = document.querySelectorAll('#tabs .tab');
  var cur = -1; f.forEach((t,i)=>{ if(t.classList.contains('focus')) cur=i; });
  var pl = document.getElementById('pl');
  return {
    pl: pl.className, cap: (document.getElementById('pl-cap')||{}).textContent,
    cards: document.querySelectorAll('#pl-card, #pl-row .pl-card').length,
    sheet: getComputedStyle(document.getElementById('pl-sheet')).display,
    view: getComputedStyle(document.getElementById('pl-view')).display,
    tabFocus: cur, bar: document.getElementById('searchbar').className,
    hint: (document.querySelector('#pl .pl-hint')||{}).textContent || ''
  };
})()`;
(async () => {
  cdp.launch(BASE + "/music", { width: 1920, height: 1080 });
  const c = await cdp.connect();
  await cdp.sleep(5500);
  await cdp.key(c, "Escape"); await cdp.sleep(600);
  await cdp.key(c, "Escape"); await cdp.sleep(1200);
  console.log("A 返回→播放列表:", JSON.stringify(await cdp.evalJS(c, st)));
  await cdp.shot(c, "out/view/pl-no-sheet.png");
  await cdp.key(c, "Escape"); await cdp.sleep(900);

  /* 打开搜索条，按返回 */
  await cdp.evalJS(c, "document.querySelector('#tabs .tab[data-tab=\"2\"]').click(); 1");
  await cdp.sleep(800);
  console.log("B 搜索条:", JSON.stringify(await cdp.evalJS(c, st)));
  await cdp.key(c, "Escape"); await cdp.sleep(900);
  console.log("C 返回后:", JSON.stringify(await cdp.evalJS(c, st)));
  await cdp.shot(c, "out/view/search-back-focus.png");
  process.exit(0);
})().catch(e => { console.error(e.message); process.exit(1); });
