const cdp = require("./cdp");
const BASE = process.env.BASE || "http://127.0.0.1:8787";
const probe = id => `(() => { var el = document.getElementById('${id}'); var cs = getComputedStyle(el);
  return { cls: el.className, disp: cs.display, anim: cs.animationName, dur: cs.animationDuration }; })()`;
(async () => {
  cdp.launch(BASE + "/music", { width: 1920, height: 1080 });
  const c = await cdp.connect();
  await cdp.sleep(6000);
  await cdp.evalJS(c, "document.querySelector('#inner .trow').click(); 1");
  await cdp.sleep(120);
  console.log("player in:", JSON.stringify(await cdp.evalJS(c, probe("player"))));
  await cdp.shot(c, "out/view/player-anim-in.png");
  await cdp.sleep(900);
  await cdp.key(c, "Escape"); await cdp.sleep(70);
  console.log("player out:", JSON.stringify(await cdp.evalJS(c, probe("player"))));
  await cdp.sleep(500);
  console.log("player 关闭后:", JSON.stringify(await cdp.evalJS(c, probe("player"))));
  process.exit(0);
})().catch(e => { console.error(e.message); process.exit(1); });
