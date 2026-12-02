/* 从推荐歌单/详情页播出来的，播放列表标题要是那张歌单：node test/probe-pl-src.js */
const cdp = require("./cdp");
const BASE = process.env.BASE || "http://127.0.0.1:8787";
(async () => {
  const b = cdp.launch(BASE + "/music", { width: 1920, height: 1080 });
  const c = await cdp.connect();
  await cdp.sleep(5500);

  const st = `(() => ({
    cls: document.getElementById('pl').className,
    cap: document.getElementById('pl-cap').textContent,
    cards: document.querySelectorAll('#pl-row .pl-card').length,
    focus: ((document.querySelector('#pl .focus') || {}).innerText || '').replace(/\\n/g,' / '),
    detail: document.getElementById('detail').classList.contains('on'),
    player: document.getElementById('player').classList.contains('on'),
    dTitle: (document.querySelector('#detail .hero .t, #detail .t') || {}).textContent
  }))()`;

  /* 打开第一张推荐歌单卡片 → 详情页 */
  await cdp.key(c, "ArrowDown"); await cdp.sleep(500);
  await cdp.key(c, "Enter"); await cdp.sleep(2500);
  console.log("① 卡片:", JSON.stringify(await cdp.evalJS(c, st)));

  /* 详情页里播第一首 */
  await cdp.key(c, "ArrowDown"); await cdp.sleep(400);
  await cdp.key(c, "Enter"); await cdp.sleep(3500);
  console.log("② 播放:", JSON.stringify(await cdp.evalJS(c, st)));

  /* 退回主页：先关播放页，再关详情 */
  for (let i = 0; i < 4; i++) {
    const s = await cdp.evalJS(c, "({p:document.getElementById('player').classList.contains('on'),d:document.getElementById('detail').classList.contains('on')})");
    if (!s.p && !s.d) break;
    await cdp.key(c, "Escape"); await cdp.sleep(900);
  }
  console.log("③ 回主页:", JSON.stringify(await cdp.evalJS(c, "location.href")));

  await cdp.evalJS(c, "document.getElementById('tab-plist').click(); 1");
  await cdp.sleep(1600);
  console.log("④ 播放列表:", JSON.stringify(await cdp.evalJS(c, st)));
  await cdp.shot(c, "out/view/pl-live-src.png");
  process.exit(0);
})().catch(e => { console.error(e.message); process.exit(1); });
