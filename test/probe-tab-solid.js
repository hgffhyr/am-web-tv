const cdp = require("./cdp");
const BASE = process.env.BASE || "http://127.0.0.1:8787";
const st = `(() => {
  var all = [...document.querySelectorAll('#tabs .tab')].concat([...document.querySelectorAll('#top .pill.right .tab')]);
  var cur = all.findIndex(t => t.classList.contains('focus'));
  var e = all[cur]; var cs = e ? getComputedStyle(e) : null;
  return { i: cur, t: (all[cur]||{}).textContent || '',
    bg: cs ? cs.backgroundColor : '', color: cs ? cs.color : '', tf: cs ? cs.transform : '',
    sh: cs ? (cs.boxShadow||'').slice(0,40) : '' };
})()`;
(async () => {
  cdp.launch(BASE + "/music", { width: 1920, height: 1080 });
  const c = await cdp.connect();
  await cdp.sleep(6000);
  await cdp.key(c, "ArrowDown"); await cdp.sleep(500);
  await cdp.key(c, "ArrowUp"); await cdp.sleep(800);
  console.log("播放列表聚焦:", JSON.stringify(await cdp.evalJS(c, st)));
  await cdp.shot(c, "C:/Users/24368/Doubao/chats/2026-12-02/new-chat-1/am-web-tv/out/view/plist-focus-solid.png");
  await cdp.key(c, "ArrowRight"); await cdp.sleep(700);
  console.log("播放中聚焦:", JSON.stringify(await cdp.evalJS(c, st)));
  await cdp.shot(c, "C:/Users/24368/Doubao/chats/2026-12-02/new-chat-1/am-web-tv/out/view/playing-focus-solid.png");
  await cdp.key(c, "ArrowRight"); await cdp.sleep(700);
  console.log("账号聚焦:", JSON.stringify(await cdp.evalJS(c, st)));
  await cdp.shot(c, "C:/Users/24368/Doubao/chats/2026-12-02/new-chat-1/am-web-tv/out/view/account-focus-solid.png");
  process.exit(0);
})().catch(e => { console.error(e.message); process.exit(1); });
