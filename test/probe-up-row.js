const cdp = require("./cdp");
const st = `(() => {
  var f = document.querySelector('#inner .focus');
  var all = [...document.querySelectorAll('#tabs .tab')].concat([...document.querySelectorAll('#top .pill.right .tab')]);
  return { tab: all.indexOf(f), txt: f ? f.textContent.trim().slice(0,14) : 'none',
    cls: f ? f.className : '', y: f ? Math.round(f.getBoundingClientRect().top) : -1 };
})()`;
(async () => {
  cdp.launch("http://127.0.0.1:8788/music", { width: 1920, height: 1080 });
  const c = await cdp.connect();
  await cdp.sleep(6500);
  // 下到官方榜单行（尽量贴近图里：下若干次 + 右移 2）
  for (var i = 0; i < 9; i++) { await cdp.key(c, "ArrowDown"); await cdp.sleep(120); }
  await cdp.key(c, "ArrowRight"); await cdp.sleep(150);
  await cdp.key(c, "ArrowRight"); await cdp.sleep(150);
  console.log("官方榜单第3:", JSON.stringify(await cdp.evalJS(c, st)));
  await cdp.key(c, "ArrowUp"); await cdp.sleep(500);
  console.log("↑1:", JSON.stringify(await cdp.evalJS(c, st)));
  await cdp.shot(c, "C:/Users/24368/Doubao/chats/2026-12-02/new-chat-1/am-web-tv/out/view/up-row.png");
  await cdp.key(c, "ArrowUp"); await cdp.sleep(400);
  console.log("↑2:", JSON.stringify(await cdp.evalJS(c, st)));
  await cdp.key(c, "ArrowUp"); await cdp.sleep(400);
  console.log("↑3:", JSON.stringify(await cdp.evalJS(c, st)));
  process.exit(0);
})().catch(e => { console.error(e.message); process.exit(1); });
