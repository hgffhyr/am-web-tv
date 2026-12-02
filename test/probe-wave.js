/* 「播放中」左边声波：播放时 .wv.on 出现并跳动，暂停收起 */
const cdp = require("./cdp");
const BASE = process.env.BASE || "http://127.0.0.1:8787";
(async () => {
  const b = cdp.launch(BASE + "/music", { width: 1920, height: 1080 });
  const c = await cdp.connect();
  await cdp.sleep(5000);

  const st = `(() => {
    const w = document.getElementById('wv');
    const tab = document.getElementById('tab-playing');
    const tw = tab.getBoundingClientRect();
    const b = w.getBoundingClientRect();
    const bar = w.querySelector('i');
    return {
      on: w.classList.contains('on'),
      display: getComputedStyle(w).display,
      barH: Math.round(b.height), barW: Math.round(b.width),
      barBg: bar ? getComputedStyle(bar).backgroundImage.slice(0, 60) : null,
      anim: bar ? getComputedStyle(bar).animationName + ' ' + getComputedStyle(bar).animationDuration : null,
      scale: bar ? getComputedStyle(bar).transform : null,
      tab: [Math.round(tw.x), Math.round(tw.y), Math.round(tw.width), Math.round(tw.height)],
      waveBox: [Math.round(b.x), Math.round(b.y), Math.round(b.width), Math.round(b.height)],
      label: document.getElementById('tab-playing-lab').textContent,
      gapToText: Math.round(document.getElementById('tab-playing-lab').getBoundingClientRect().left - b.right)
    };
  })()`;

  console.log("未播放:", JSON.stringify(await cdp.evalJS(c, st)));

  /* 播第一首 → 播放页 → 退回主页 */
  await cdp.key(c, "ArrowDown"); await cdp.sleep(500);
  await cdp.key(c, "Enter"); await cdp.sleep(3200);
  for (let i = 0; i < 3; i++) { await cdp.key(c, "Escape"); await cdp.sleep(800); }
  await cdp.sleep(600);
  console.log("播放中:", JSON.stringify(await cdp.evalJS(c, st)));
  await cdp.shot(c, "out/view/wave-playing.png");

  /* 动画确实在变：隔 250ms 取两次矩阵 */
  const a1 = await cdp.evalJS(c, "getComputedStyle(document.querySelector('#wv i')).transform");
  await cdp.sleep(250);
  const a2 = await cdp.evalJS(c, "getComputedStyle(document.querySelector('#wv i')).transform");
  console.log("跳动:", a1, "→", a2, a1 !== a2 ? "✅ 在动" : "❌ 没动");

  /* 暂停 */
  await cdp.evalJS(c, "document.getElementById('au').pause(); 1");
  await cdp.sleep(700);
  console.log("暂停后:", JSON.stringify(await cdp.evalJS(c, st)));
  await cdp.shot(c, "out/view/wave-paused.png");

  await cdp.evalJS(c, "document.getElementById('au').play(); 1");
  await cdp.sleep(800);
  console.log("恢复播放:", JSON.stringify(await cdp.evalJS(c, "document.getElementById('wv').classList.contains('on')")));
  process.exit(0);
})().catch(e => { console.error(e.message); process.exit(1); });
