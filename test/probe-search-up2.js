const cdp = require("./cdp");
const st = `(() => {
  var all = [...document.querySelectorAll('#tabs .tab')].concat([...document.querySelectorAll('#top .pill.right .tab')]);
  var f = document.querySelector('.focus');
  return { target: f ? f.textContent.trim().slice(0,12) : 'none', cls: f ? f.className : '',
    bar: (document.getElementById('searchbar')||{}).className || '', hint: (document.getElementById('hint')||{}).textContent };
})()`;
(async () => {
  cdp.launch("http://127.0.0.1:8787/music", { width: 1920, height: 1080 });
  const c = await cdp.connect();
  await cdp.sleep(6500);
  await cdp.evalJS(c, `(() => { var t=[...document.querySelectorAll('#tabs .tab')].find(x=>x.dataset.tab==='2'); t.click(); })()`);
  await cdp.sleep(600);
  await cdp.evalJS(c, `document.getElementById('q').value='李荣浩'`);
  await cdp.key(c, "Enter"); await cdp.sleep(3500);
  for (var i = 0; i < 4; i++) { await cdp.key(c, "ArrowDown"); await cdp.sleep(180); }
  console.log("结果页焦点:", JSON.stringify(await cdp.evalJS(c, st)));
  await cdp.key(c, "ArrowUp"); await cdp.sleep(700);
  console.log("上键后:", JSON.stringify(await cdp.evalJS(c, st)));
  await cdp.shot(c, "C:/Users/24368/Doubao/chats/2026-12-02/new-chat-1/am-web-tv/out/view/search-up-v37.png");
  process.exit(0);
})().catch(e => { console.error(e.message); process.exit(1); });
