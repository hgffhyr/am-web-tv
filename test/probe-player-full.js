/* 播放页：双栏比例 + 全屏歌词是否铺满整屏 */
const cdp = require("./cdp");
const BASE = process.env.BASE || "http://127.0.0.1:8787";
(async () => {
  const b = cdp.launch(BASE + "/music", { width: 1920, height: 1080 });
  const c = await cdp.connect();
  await cdp.sleep(5000);

  const rect = `(() => {
    const r = el => { if (!el) return null; const b = el.getBoundingClientRect();
      return [Math.round(b.x), Math.round(b.y), Math.round(b.width), Math.round(b.height)]; };
    return { left: r(document.querySelector('#player .left')),
             lyr: r(document.getElementById('p-lyrics')),
             player: r(document.getElementById('player')),
             cls: document.getElementById('p-lyrics').className,
             parent: document.getElementById('p-lyrics').parentElement.className };
  })()`;

  await cdp.key(c, "ArrowDown");
  await cdp.sleep(500);
  await cdp.key(c, "Enter");
  await cdp.sleep(3200);
  console.log("双栏:", JSON.stringify(await cdp.evalJS(c, rect)));
  await cdp.shot(c, "out/view/player-after.png");

  /* 站在 ⏭ 上再按 → 才是全屏歌词，多点几下 */
  for (let i = 0; i < 4; i++) { await cdp.key(c, "ArrowRight"); await cdp.sleep(260); }
  await cdp.sleep(1200);
  console.log("全屏:", JSON.stringify(await cdp.evalJS(c, rect)));
  await cdp.shot(c, "out/view/player-lyrics-full.png");

  await cdp.key(c, "Escape");
  await cdp.sleep(900);
  console.log("退出:", JSON.stringify(await cdp.evalJS(c, rect)));

  process.exit(0);
})().catch(e => { console.error(e.message); process.exit(1); });
