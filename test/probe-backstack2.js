/* 返回栈复现 v2：一路按返回退到主页（播放页会先被"叫回控制栏"吃一次），
   再进「播放中」→ 返回，检查是否又被弹回歌单 */
const cdp = require("./cdp");
const BASE = process.env.BASE || "http://127.0.0.1:8787";
(async () => {
  const b = cdp.launch(BASE + "/music", { width: 1920, height: 1080 });
  const c = await cdp.connect();
  await cdp.sleep(5000);

  const st = `(() => {
    const on = id => { const e = document.getElementById(id); return !!e && e.classList.contains('on'); };
    const pl = document.getElementById('pl');
    return { plOn: on('pl'), playerOn: on('player'), plCls: pl ? pl.className : null };
  })()`;

  /* 歌单 → 歌单内页 → 播第一首 */
  await cdp.evalJS(c, "document.getElementById('tab-plist').click(); 1");
  await cdp.sleep(2200);
  await cdp.key(c, "Enter"); await cdp.sleep(2800);
  await cdp.key(c, "Enter"); await cdp.sleep(3000);
  console.log("播放中:", JSON.stringify(await cdp.evalJS(c, st)));

  /* 一直返回，直到回到主页（player 和 pl 都关掉） */
  for (let i = 1; i <= 6; i++) {
    await cdp.key(c, "Escape");
    await cdp.sleep(1000);
    const s = await cdp.evalJS(c, st);
    console.log("  返回" + i + ":", JSON.stringify(s));
    if (!s.plOn && !s.playerOn) break;
  }
  const home = await cdp.evalJS(c, st);
  console.log("退到主页:", JSON.stringify(home));

  /* 主页点「播放中」再返回 */
  await cdp.evalJS(c, "document.getElementById('tab-playing').click(); 1");
  await cdp.sleep(1400);
  console.log("再进播放中:", JSON.stringify(await cdp.evalJS(c, st)));

  for (let i = 1; i <= 3; i++) { await cdp.key(c, "Escape"); await cdp.sleep(900); }
  const after = await cdp.evalJS(c, st);
  console.log("最后:", JSON.stringify(after));
  console.log(after.plOn || after.playerOn ? "❌ 还弹层" : "✅ 正常停主页");
  await cdp.shot(c, "out/view/backstack.png");
  process.exit(0);
})().catch(e => { console.error(e.message); process.exit(1); });
