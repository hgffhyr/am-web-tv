const cdp = require("./cdp");
const BASE = "http://127.0.0.1:8787";
const st = `(() => {
  var box = document.getElementById('d-tracks');
  var trs = document.querySelectorAll('#d-tracks .tr');
  var f = document.querySelector('#d-tracks .tr.focus');
  var bf = document.querySelector('#detail .btn.focus');
  var r = f ? f.getBoundingClientRect() : null, bx = box ? box.getBoundingClientRect() : null;
  return { n: trs.length, tr: window.__state_tr, focusIdx: [...trs].indexOf(f),
    fy: f ? Math.round(r.top) : -1, bh: bx ? Math.round(bx.height) : -1,
    st: box ? Math.round(box.scrollTop) : -1, sh: box ? Math.round(box.scrollHeight) : -1,
    ch: box ? Math.round(box.clientHeight) : -1, btnFocus: !!bf };
})()`;
(async () => {
  cdp.launch(BASE + "/music?view=detail", { width: 1920, height: 1080 });
  const c = await cdp.connect();
  await cdp.sleep(7000);
  console.log("初始化:", JSON.stringify(await cdp.evalJS(c, st)));
  for (var i = 1; i <= 40; i++) {
    await cdp.key(c, "ArrowDown"); await cdp.sleep(90);
    if (i % 5 === 0 || i > 9) { console.log("↓" + i + ":", JSON.stringify(await cdp.evalJS(c, st))); }
    if (i >= 14) break;
  }
  await cdp.shot(c, "C:/Users/24368/Doubao/chats/2026-12-02/new-chat-1/am-web-tv/out/view/detail-down.png");
  process.exit(0);
})().catch(e => { console.error(e.message); process.exit(1); });
