const cdp = require("./cdp");
const BASE = "http://127.0.0.1:8787";
const st = `(() => {
  var f = document.querySelector('.focus');
  var row = document.querySelectorAll('#inner .shelf, #inner .row, #inner .lrow');
  var r = f ? f.getBoundingClientRect() : null;
  return { cls: f ? f.className : 'none', txt: f ? f.textContent.trim().slice(0,18) : '',
    y: r ? Math.round(r.top) : -1, active: document.activeElement ? document.activeElement.id || document.activeElement.tagName : '',
    audio: (document.querySelector('audio')||{}).currentTime };
})()`;
(async () => {
  cdp.launch(BASE + "/music", { width: 1920, height: 1080 });
  const c = await cdp.connect();
  await cdp.sleep(6000);
  await cdp.key(c, "ArrowDown"); await cdp.sleep(400);   // 进入内容
  await cdp.key(c, "ArrowUp"); await cdp.sleep(600);     // 回播放列表
  // 开搜索：点搜索 tab
  await cdp.evalJS(c, "document.querySelector('#top .pill.right .tab').classList.contains('focus')");
  await cdp.evalJS(c, `(() => { var t=[...document.querySelectorAll('#tabs .tab')].find(x=>x.dataset.tab==='2'); if(t){ t.click(); } })()`);
  await cdp.sleep(800);
  console.log("搜索条打开后 active:", JSON.stringify(await cdp.evalJS(c, st)));
  await cdp.evalJS(c, `(() => { var q=document.getElementById('q'); q.value='李荣浩'; })()`);
  await cdp.key(c, "Enter"); await cdp.sleep(3500);
  console.log("结果页:", JSON.stringify(await cdp.evalJS(c, st)));
  for (var i = 0; i < 6; i++) { await cdp.key(c, "ArrowDown"); await cdp.sleep(220); }
  console.log("下 6 次:", JSON.stringify(await cdp.evalJS(c, st)));
  await cdp.shot(c, "C:/Users/24368/Doubao/chats/2026-12-02/new-chat-1/am-web-tv/out/view/search-up-before.png");
  await cdp.key(c, "ArrowUp"); await cdp.sleep(700);
  console.log("上键一次:", JSON.stringify(await cdp.evalJS(c, st)));
  await cdp.shot(c, "C:/Users/24368/Doubao/chats/2026-12-02/new-chat-1/am-web-tv/out/view/search-up-after.png");
  process.exit(0);
})().catch(e => { console.error(e.message); process.exit(1); });
