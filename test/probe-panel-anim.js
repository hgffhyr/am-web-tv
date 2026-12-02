const cdp = require("./cdp");
const BASE = process.env.BASE || "http://127.0.0.1:8787";
const probe = id => `(() => { var el = document.getElementById('${id}'); var cs = getComputedStyle(el);
  return { cls: el.className, disp: cs.display, anim: cs.animationName, dur: cs.animationDuration }; })()`;
(async () => {
  cdp.launch(BASE + "/music", { width: 1920, height: 1080 });
  const c = await cdp.connect();
  await cdp.sleep(6000);

  /* 资料库 */
  await cdp.evalJS(c, "document.querySelector('#tabs .tab[data-tab=\"1\"]').click(); 1");
  await cdp.sleep(90);
  console.log("lib in:", JSON.stringify(await cdp.evalJS(c, probe("library"))));
  await cdp.sleep(600);
  console.log("lib 稳定:", JSON.stringify(await cdp.evalJS(c, probe("library"))));
  await cdp.key(c, "Escape"); await cdp.sleep(70);
  console.log("lib out:", JSON.stringify(await cdp.evalJS(c, probe("library"))));
  await cdp.sleep(400);
  console.log("lib 关闭后:", JSON.stringify(await cdp.evalJS(c, probe("library"))));

  /* 详情：从主页第一张卡进 */
  await cdp.sleep(300);
  await cdp.key(c, "Enter"); await cdp.sleep(90);
  console.log("detail in:", JSON.stringify(await cdp.evalJS(c, probe("detail"))));
  await cdp.sleep(800);
  await cdp.key(c, "Escape"); await cdp.sleep(70);
  console.log("detail out:", JSON.stringify(await cdp.evalJS(c, probe("detail"))));
  await cdp.sleep(400);

  /* 播放页：播放列表 → Enter 播放 */
  await cdp.key(c, "Enter"); await cdp.sleep(1500);   // 打开播放列表
  await cdp.key(c, "Enter"); await cdp.sleep(1800);   // 播第一首 → 播放页
  console.log("player in:", JSON.stringify(await cdp.evalJS(c, probe("player"))));
  await cdp.shot(c, "out/view/player-anim-in.png");
  await cdp.sleep(700);
  await cdp.key(c, "Escape"); await cdp.sleep(70);
  console.log("player out:", JSON.stringify(await cdp.evalJS(c, probe("player"))));
  await cdp.sleep(400);
  console.log("player 关闭后:", JSON.stringify(await cdp.evalJS(c, probe("player"))));

  /* 账号 */
  await cdp.evalJS(c, "document.getElementById('tab-account').click(); 1");
  await cdp.sleep(90);
  console.log("acct in:", JSON.stringify(await cdp.evalJS(c, probe("account"))));
  await cdp.key(c, "Escape"); await cdp.sleep(70);
  console.log("acct out:", JSON.stringify(await cdp.evalJS(c, probe("account"))));

  /* 搜索条 */
  await cdp.sleep(400);
  await cdp.evalJS(c, "document.querySelector('#tabs .tab[data-tab=\"2\"]').click(); 1");
  await cdp.sleep(300);
  await cdp.key(c, "Escape"); await cdp.sleep(60);
  console.log("搜索条 out:", JSON.stringify(await cdp.evalJS(c, probe("searchbar"))));
  process.exit(0);
})().catch(e => { console.error(e.message); process.exit(1); });
