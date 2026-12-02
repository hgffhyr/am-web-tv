/* 播放页布局实测：进播放页截图 + 量左右两块矩形 / 比例 */
const cdp = require("./cdp");
const BASE = process.env.BASE || "http://127.0.0.1:8787";
const OUT = process.argv[2] || "out/view/player-before.png";
(async () => {
  const b = cdp.launch(BASE + "/music", { width: 1920, height: 1080 });
  const c = await cdp.connect();
  await cdp.sleep(5000);

  await cdp.key(c, "ArrowDown");
  await cdp.sleep(500);
  await cdp.key(c, "Enter");       /* 播第一首并进播放页 */
  await cdp.sleep(3500);

  const info = await cdp.evalJS(c, `(() => {
    const r = el => { if (!el) return null; const b = el.getBoundingClientRect();
      return [Math.round(b.x), Math.round(b.y), Math.round(b.width), Math.round(b.height)]; };
    const wrap = document.querySelector('#player .wrap');
    const left = document.querySelector('#player .left');
    const art = document.querySelector('#player .art');
    const lyr = document.querySelector('#player .lyrics');
    const lw = left ? left.getBoundingClientRect().width : 0;
    const rw = lyr ? lyr.getBoundingClientRect().width : 0;
    return {
      on: !!(document.querySelector('#player') || {}).classList &&
          document.getElementById('player').classList.contains('on'),
      win: [innerWidth, innerHeight],
      wrap: r(wrap), left: r(left), art: r(art), lyrics: r(lyr),
      ratio: rw ? +(lw / rw).toFixed(3) : 0,
      leftEdge: left ? Math.round(left.getBoundingClientRect().x) : null,
      rightEdge: lyr ? Math.round(lyr.getBoundingClientRect().right) : null
    };
  })()`);
  console.log(JSON.stringify(info));
  await cdp.shot(c, OUT);
  process.exit(0);
})().catch(e => { console.error(e.message); process.exit(1); });
