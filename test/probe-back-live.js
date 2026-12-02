/* 有播放记录时，返回键打开「当前列表」而不是歌单目录 */
const cdp = require("./cdp");
const BASE = process.env.BASE || "http://127.0.0.1:8787";
const st = `(() => ({
  pl: document.getElementById('pl').className,
  cap: ((document.getElementById('pl-cap')||{}).textContent||''),
  cards: document.querySelectorAll('#pl-row .pl-card').length
}))()`;
(async () => {
  cdp.launch(BASE + "/music", { width: 1920, height: 1080 });
  const c = await cdp.connect();
  await cdp.sleep(5500);

  /* 先播一首，让 localStorage 留下「上次播放」 */
  await cdp.key(c, "Enter");                       // tab 行第一个：播放列表？先看焦点
  await cdp.sleep(1500);
  console.log("a:", JSON.stringify(await cdp.evalJS(c, st)));
  if (!/on level/.test(await cdp.evalJS(c, "document.getElementById('pl').className"))) {
    await cdp.evalJS(c, "document.getElementById('tab-plist').click(); 1");
    await cdp.sleep(1800);
  }
  await cdp.key(c, "Enter"); await cdp.sleep(2500);   // 打开歌单
  await cdp.key(c, "Enter"); await cdp.sleep(3000);   // 播第一首
  for (let i = 0; i < 3; i++) {
    if (!(await cdp.evalJS(c, "document.getElementById('player').classList.contains('on')"))) break;
    await cdp.key(c, "Escape"); await cdp.sleep(900);
  }
  console.log("已播放:", await cdp.evalJS(c, "JSON.parse(localStorage.getItem('amLastTrack')||'{}').name"));

  /* reload 后再按返回 */
  await cdp.evalJS(c, "location.reload()");
  await cdp.sleep(6000);
  await cdp.key(c, "Escape"); await cdp.sleep(700);   // 先回 tab 行
  await cdp.key(c, "Escape"); await cdp.sleep(1200);  // 打开播放列表
  console.log("返回打开:", JSON.stringify(await cdp.evalJS(c, st)));
  await cdp.shot(c, "out/view/pl-back-live.png");
  process.exit(0);
})().catch(e => { console.error(e.message); process.exit(1); });
