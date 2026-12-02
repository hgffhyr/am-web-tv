const cdp = require("./cdp");
const st = `(() => {
  var box = document.getElementById('d-tracks'), trs = document.querySelectorAll('#d-tracks .tr');
  var f = document.querySelector('#d-tracks .tr.focus');
  var r = f ? f.getBoundingClientRect() : null, b = box.getBoundingClientRect();
  return { idx: [...trs].indexOf(f), n: trs.length, fy: r ? Math.round(r.top) : -1, botGap: r ? Math.round(b.bottom - r.bottom) : -1,
    st: Math.round(box.scrollTop) };
})()`;
(async () => {
  cdp.launch("http://127.0.0.1:8787/music?view=detail", { width: 1920, height: 1080 });
  const c = await cdp.connect();
  await cdp.sleep(7000);
  var rows = [];
  for (var i = 1; i <= 22; i++) { await cdp.key(c, "ArrowDown"); await cdp.sleep(80); var s = await cdp.evalJS(c, st); rows.push("↓" + i + " " + JSON.stringify(s)); }
  console.log(rows.filter((x, i) => i % 3 === 2 || i < 3).join("\n"));
  await cdp.shot(c, "C:/Users/24368/Doubao/chats/2026-12-02/new-chat-1/am-web-tv/out/view/detail-3rd.png");
  process.exit(0);
})().catch(e => { console.error(e.message); process.exit(1); });
