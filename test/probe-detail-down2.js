const cdp = require("./cdp");
const st = `(() => {
  var box = document.getElementById('d-tracks'), trs = document.querySelectorAll('#d-tracks .tr');
  var f = document.querySelector('#d-tracks .tr.focus');
  var r = f ? f.getBoundingClientRect() : null, b = box ? box.getBoundingClientRect() : null;
  return { focusIdx: [...trs].indexOf(f), fy: f ? Math.round(r.top) : -1, fbot: f ? Math.round(r.bottom) : -1,
    btop: b ? Math.round(b.top) : -1, bbot: b ? Math.round(b.bottom) : -1, st: Math.round(box.scrollTop), sh: Math.round(box.scrollHeight) };
})()`;
(async () => {
  cdp.launch("http://127.0.0.1:8787/music?view=detail", { width: 1920, height: 1080 });
  const c = await cdp.connect();
  await cdp.sleep(7000);
  var bad = 0, last = null;
  for (var i = 1; i <= 45; i++) {
    await cdp.key(c, "ArrowDown"); await cdp.sleep(70);
    var s = await cdp.evalJS(c, st);
    last = s;
    if (s.focusIdx >= 0 && (s.fy < s.btop - 1 || s.fbot > s.bbot + 1)) { bad++; console.log("越界 ↓" + i + ":", JSON.stringify(s)); }
  }
  console.log("最后:", JSON.stringify(last), "越界次数:", bad);
  await cdp.shot(c, "C:/Users/24368/Doubao/chats/2026-12-02/new-chat-1/am-web-tv/out/view/detail-down-end.png");
  process.exit(0);
})().catch(e => { console.error(e.message); process.exit(1); });
