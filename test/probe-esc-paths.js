const cdp = require("./cdp");
const BASE = "http://127.0.0.1:8788";
const st = `(() => {
  var inner = document.getElementById('inner');
  var all = [...document.querySelectorAll('#tabs .tab')].concat([...document.querySelectorAll('#top .pill.right .tab')]);
  var f = document.querySelector('.focus');
  return { tab: all.indexOf(f), txt: f ? f.textContent.trim().slice(0,8) : 'none',
    ty: inner.style.transform, mode: document.getElementById('pl').className + '|' + document.getElementById('player').className,
    headY: (function(){ var h=document.querySelector('#inner .shelf .shelf-head'); return h?Math.round(h.getBoundingClientRect().top):-1; })() };
})()`;
(async () => {
  cdp.launch(BASE + "/music", { width: 1920, height: 1080 });
  const c = await cdp.connect();
  await cdp.sleep(6500);
  for (var i = 0; i < 10; i++) { await cdp.key(c, "ArrowDown"); await cdp.sleep(110); }
  console.log("A 按下前:", JSON.stringify(await cdp.evalJS(c, st)));
  await cdp.key(c, "Escape"); await cdp.sleep(700);
  console.log("B 直接 Esc:", JSON.stringify(await cdp.evalJS(c, st)));

  // 再滚下去，然后开播放列表再 Esc
  for (var i = 0; i < 10; i++) { await cdp.key(c, "ArrowDown"); await cdp.sleep(110); }
  await cdp.key(c, "ArrowUp"); await cdp.sleep(400);
  await cdp.key(c, "Enter"); await cdp.sleep(900);
  console.log("C 播放列表打开:", JSON.stringify(await cdp.evalJS(c, st)));
  await cdp.key(c, "Escape"); await cdp.sleep(900);
  console.log("D 关列表后:", JSON.stringify(await cdp.evalJS(c, st)));

  // 搜索：打开搜索条 → 搜 → Esc
  await cdp.evalJS(c, `(() => { var t=[...document.querySelectorAll('#tabs .tab')].find(x=>x.dataset.tab==='2'); t.click(); })()`);
  await cdp.sleep(600);
  await cdp.evalJS(c, `document.getElementById('q').value='李荣浩'`);
  await cdp.key(c, "Enter"); await cdp.sleep(3000);
  for (var i = 0; i < 6; i++) { await cdp.key(c, "ArrowDown"); await cdp.sleep(110); }
  console.log("E 搜索结果:", JSON.stringify(await cdp.evalJS(c, st)));
  await cdp.key(c, "Escape"); await cdp.sleep(700);
  console.log("F 搜索 Esc:", JSON.stringify(await cdp.evalJS(c, st)));
  await cdp.shot(c, "C:/Users/24368/Doubao/chats/2026-12-02/new-chat-1/am-web-tv/out/view/esc-search.png");
  process.exit(0);
})().catch(e => { console.error(e.message); process.exit(1); });
