const cdp = require("./cdp");
const st = `(() => {
  var all = [...document.querySelectorAll('#tabs .tab')].concat([...document.querySelectorAll('#top .pill.right .tab')]);
  var f = document.querySelector('.focus');
  return { tab: all.indexOf(f), txt: f ? f.textContent.trim().slice(0,10) : 'none',
    hint: (document.getElementById('hint')||{}).textContent };
})()`;
(async () => {
  cdp.launch("http://127.0.0.1:8787/music", { width: 1920, height: 1080 });
  const c = await cdp.connect();
  await cdp.sleep(6500);
  console.log("启动:", JSON.stringify(await cdp.evalJS(c, st)));
  for (var i = 0; i < 6; i++) { await cdp.key(c, "ArrowDown"); await cdp.sleep(120); }
  console.log("下6:", JSON.stringify(await cdp.evalJS(c, st)));
  await cdp.key(c, "ArrowUp"); await cdp.sleep(500);
  console.log("↑1:", JSON.stringify(await cdp.evalJS(c, st)));
  await cdp.shot(c, "C:/Users/24368/Doubao/chats/2026-12-02/new-chat-1/am-web-tv/out/view/up-1step.png");
  process.exit(0);
})().catch(e => { console.error(e.message); process.exit(1); });
