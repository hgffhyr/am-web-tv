/* 主菜单：返回键 / 顶层上键 → 播放列表 */
const cdp = require("./cdp");
const BASE = process.env.BASE || "http://127.0.0.1:8787";
const st = `(() => {
  var f = document.querySelector('.focus');
  return {
    url: location.pathname + location.search,
    pl: document.getElementById('pl').className,
    cap: ((document.getElementById('pl-cap')||{}).textContent||''),
    focus: ((f||{}).className||'') + ' / ' + ((f||{}).textContent||'').trim().slice(0,10)
  };
})()`;
(async () => {
  const b = cdp.launch(BASE + "/music", { width: 1920, height: 1080 });
  const c = await cdp.connect();
  await cdp.sleep(5500);
  console.log("① 起点:", JSON.stringify(await cdp.evalJS(c, st)));

  /* 走到最顶层（tab 行） */
  for (let i = 0; i < 3; i++) { await cdp.key(c, "ArrowUp"); await cdp.sleep(500); }
  console.log("② 顶层:", JSON.stringify(await cdp.evalJS(c, st)));

  await cdp.key(c, "ArrowUp"); await cdp.sleep(1100);
  console.log("③ 顶层再按上:", JSON.stringify(await cdp.evalJS(c, st)));
  await cdp.shot(c, "out/view/pl-from-up.png");

  await cdp.key(c, "Escape"); await cdp.sleep(900);
  console.log("④ 返回关掉列表:", JSON.stringify(await cdp.evalJS(c, st)));

  await cdp.key(c, "Escape"); await cdp.sleep(1500);
  console.log("⑤ 再返回:", await cdp.evalJS(c, "location.href"));

  /* 从桌面进回到音乐页，直接按返回 */
  await cdp.evalJS(c, "location.href='/music'"); await cdp.sleep(6000);
  await cdp.key(c, "Escape"); await cdp.sleep(700);
  console.log("⑥ 主页按一次返回:", JSON.stringify(await cdp.evalJS(c, st)));
  await cdp.key(c, "Escape"); await cdp.sleep(1100);
  console.log("⑦ 再按一次返回:", JSON.stringify(await cdp.evalJS(c, st)));
  await cdp.shot(c, "out/view/pl-from-back.png");
  process.exit(0);
})().catch(e => { console.error(e.message); process.exit(1); });
