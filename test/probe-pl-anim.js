/* 播放列表进/出的过渡动画（对齐播放页按↑弹待播清单）：node test/probe-pl-anim.js */
const cdp = require("./cdp");
const BASE = process.env.BASE || "http://127.0.0.1:8787";
(async () => {
  const b = cdp.launch(BASE + "/music", { width: 1920, height: 1080 });
  const c = await cdp.connect();
  await cdp.sleep(5500);

  /* 先播一首，保证进去是 level1 卡片 */
  await cdp.evalJS(c, "document.getElementById('tab-plist').click(); 1");
  await cdp.sleep(2200);
  await cdp.key(c, "Enter"); await cdp.sleep(2800);
  await cdp.key(c, "Enter"); await cdp.sleep(3200);
  for (let i = 0; i < 3; i++) {
    const on = await cdp.evalJS(c, "document.getElementById('player').classList.contains('on')");
    if (!on) break;
    await cdp.key(c, "Escape"); await cdp.sleep(900);
  }
  await cdp.evalJS(c, "document.getElementById('pl').classList.contains('on') && 0");
  await cdp.evalJS(c, "document.getElementById('tab-plist').click(); 1");

  /* 进场立刻抓一帧 */
  await cdp.sleep(90);
  const mid = await cdp.evalJS(c, `(() => {
    const pl = document.getElementById('pl');
    const cs = getComputedStyle(pl);
    const card = document.querySelector('#pl-row .pl-card');
    const ccs = card ? getComputedStyle(card) : null;
    return {
      cls: pl.className,
      plAnim: cs.animationName + ' ' + cs.animationDuration + ' ' + cs.animationTimingFunction,
      plOpacity: cs.opacity, plTransform: cs.transform, plFilter: cs.filter,
      cardAnim: ccs ? ccs.animationName + ' ' + ccs.animationDuration + ' delay ' + ccs.animationDelay : null,
      capAnim: getComputedStyle(document.getElementById('pl-cap')).animationName,
      cards: document.querySelectorAll('#pl-row .pl-card').length
    };
  })()`);
  console.log("进场 ~90ms:", JSON.stringify(mid));
  await cdp.shot(c, "out/view/pl-anim-in.png");

  await cdp.sleep(600);
  const done = await cdp.evalJS(c, `(() => {
    const cs = getComputedStyle(document.getElementById('pl'));
    return { cls: document.getElementById('pl').className, opacity: cs.opacity, filter: cs.filter, transform: cs.transform };
  })()`);
  console.log("落定:", JSON.stringify(done));
  await cdp.shot(c, "out/view/pl-anim-done.png");

  /* 退出动画 */
  await cdp.key(c, "Escape");
  await cdp.sleep(80);
  const out1 = await cdp.evalJS(c, `(() => {
    const pl = document.getElementById('pl');
    return { cls: pl.className, anim: getComputedStyle(pl).animationName, display: getComputedStyle(pl).display };
  })()`);
  console.log("Esc 后 80ms:", JSON.stringify(out1));
  await cdp.sleep(400);
  const out2 = await cdp.evalJS(c, `(() => {
    const pl = document.getElementById('pl');
    return { cls: pl.className, display: getComputedStyle(pl).display };
  })()`);
  console.log("Esc 后 480ms:", JSON.stringify(out2));
  process.exit(0);
})().catch(e => { console.error(e.message); process.exit(1); });
