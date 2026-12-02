const cdp = require("./cdp");
const st = `(() => {
  var all = [...document.querySelectorAll('#tabs .tab')].concat([...document.querySelectorAll('#top .pill.right .tab')]);
  var f = document.querySelector('.focus');
  var rows = document.querySelectorAll('#inner .shelf');
  var trs = document.querySelectorAll('#inner .trow');
  return { rows: rows.length, trows: trs.length, focusIdx: all.indexOf(f),
    style: f ? f.className : 'none', txt: f ? f.textContent.trim().slice(0,14) : '',
    bar: (document.getElementById('searchbar')||{}).className || '' };
})()`;
(async () => {
  cdp.launch("http://127.0.0.1:8787/music", { width: 1920, height: 1080 });
  const c = await cdp.connect();
  await cdp.sleep(6500);
  await cdp.evalJS(c, `(() => { var t=[...document.querySelectorAll('#tabs .tab')].find(x=>x.dataset.tab==='2'); t.click(); })()`);
  await cdp.sleep(700);
  await cdp.evalJS(c, `document.getElementById('q').value='李荣浩'`);
  await cdp.key(c, "Enter"); await cdp.sleep(3500);
  console.log("结果页:", JSON.stringify(await cdp.evalJS(c, st)));
  for (var i = 0; i < 4; i++) { await cdp.key(c, "ArrowDown"); await cdp.sleep(200); }
  console.log("下4次:", JSON.stringify(await cdp.evalJS(c, st)));
  await cdp.key(c, "ArrowUp"); await cdp.sleep(600);
  console.log("上键:", JSON.stringify(await cdp.evalJS(c, st)));
  await cdp.shot(c, "C:/Users/24368/Doubao/chats/2026-12-02/new-chat-1/am-web-tv/out/view/search-up-check.png");
  process.exit(0);
})().catch(e => { console.error(e.message); process.exit(1); });
