const cdp = require("./cdp");
const BASE = process.env.BASE || "http://127.0.0.1:8787";
const st = `(() => {
  var tabs = [...document.querySelectorAll('#tabs .tab')];
  var pill = [...document.querySelectorAll('#top .pill.right .tab')];
  var all = tabs.concat(pill);
  var cur = all.findIndex(t => t.classList.contains('focus'));
  var q = document.getElementById('quit');
  return {
    focus: cur, focusText: (all[cur]||{}).textContent || '',
    pl: document.getElementById('pl').className,
    quit: q.className, quitDisp: getComputedStyle(q).display,
    qbtn: [...document.querySelectorAll('#quit .qbtn')].map(b=>b.className),
    anim: q.classList.contains('on') ? getComputedStyle(q).animationName : ''
  };
})()`;
(async () => {
  cdp.launch(BASE + "/music", { width: 1920, height: 1080 });
  const c = await cdp.connect();
  await cdp.sleep(5500);
  console.log("0 起点:", JSON.stringify(await cdp.evalJS(c, st)));

  await cdp.key(c, "ArrowUp"); await cdp.sleep(600);
  console.log("1 上键:", JSON.stringify(await cdp.evalJS(c, st)));

  await cdp.key(c, "ArrowUp"); await cdp.sleep(1100);
  console.log("2 再上（开列表）:", JSON.stringify(await cdp.evalJS(c, st)));

  await cdp.key(c, "Escape"); await cdp.sleep(700);
  console.log("3 关列表:", JSON.stringify(await cdp.evalJS(c, st)));

  await cdp.key(c, "Escape"); await cdp.sleep(80);
  await cdp.shot(c, "out/view/quit-in.png");
  await cdp.sleep(700);
  console.log("4 再返回（弹窗）:", JSON.stringify(await cdp.evalJS(c, st)));
  await cdp.shot(c, "out/view/quit.png");

  await cdp.key(c, "ArrowRight"); await cdp.sleep(400);
  console.log("5 右选:", JSON.stringify(await cdp.evalJS(c, st)));

  await cdp.key(c, "Escape"); await cdp.sleep(600);
  console.log("6 取消:", JSON.stringify(await cdp.evalJS(c, st)));

  /* 内容区直接按返回 */
  await cdp.key(c, "ArrowDown"); await cdp.sleep(500);
  await cdp.key(c, "Escape"); await cdp.sleep(600);
  console.log("7 内容区返回:", JSON.stringify(await cdp.evalJS(c, st)));
  process.exit(0);
})().catch(e => { console.error(e.message); process.exit(1); });
