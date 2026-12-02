const cdp = require("./cdp");
const BASE = process.env.BASE || "http://127.0.0.1:8787";
const st = `(() => {
  var all = [...document.querySelectorAll('#tabs .tab')].concat([...document.querySelectorAll('#top .pill.right .tab')]);
  var cur = all.findIndex(t => t.classList.contains('focus'));
  return { i: cur, t: (all[cur]||{}).textContent || '', pl: document.getElementById('pl').className,
           cls: (document.querySelector('.focus')||{}).className || 'none' };
})()`;
(async () => {
  cdp.launch(BASE + "/music", { width: 1920, height: 1080 });
  const c = await cdp.connect();
  await cdp.sleep(6000);
  await cdp.key(c, "ArrowDown"); await cdp.sleep(500);
  await cdp.key(c, "ArrowRight"); await cdp.sleep(500);
  console.log("A 内容区卡片:", JSON.stringify(await cdp.evalJS(c, st)));
  await cdp.key(c, "ArrowUp"); await cdp.sleep(800);
  console.log("B 上键一次:", JSON.stringify(await cdp.evalJS(c, st)));
  await cdp.shot && 0;
  await cdp.key(c, "ArrowUp"); await cdp.sleep(600);
  console.log("C 再按上键:", JSON.stringify(await cdp.evalJS(c, st)));
  await cdp.key(c, "ArrowDown"); await cdp.sleep(600);
  console.log("D 下键回内容:", JSON.stringify(await cdp.evalJS(c, st)));
  await cdp.key(c, "Escape"); await cdp.sleep(800);
  console.log("E 返回键一次:", JSON.stringify(await cdp.evalJS(c, st)));
  await cdp.shot(c, "C:/Users/24368/Doubao/chats/2026-12-02/new-chat-1/am-web-tv/out/view/up-to-plist.png");
  process.exit(0);
})().catch(e => { console.error(e.message); process.exit(1); });
