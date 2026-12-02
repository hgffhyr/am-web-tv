const cdp = require("./cdp");
const BASE = process.env.BASE || "http://127.0.0.1:8787";
const st = `(() => {
  var all = [...document.querySelectorAll('#tabs .tab')].concat([...document.querySelectorAll('#top .pill.right .tab')]);
  var cur = all.findIndex(t => t.classList.contains('focus'));
  var q = document.getElementById('quit');
  return { focus: (all[cur]||{}).textContent || '', pl: document.getElementById('pl').className,
    quit: q.className, disp: getComputedStyle(q).display,
    qanim: getComputedStyle(q).animationName,
    card: (getComputedStyle(document.querySelector('#quit .qc')).animationName) };
})()`;
(async () => {
  cdp.launch(BASE + "/music", { width: 1920, height: 1080 });
  const c = await cdp.connect();
  await cdp.sleep(6000);

  await cdp.key(c, "ArrowUp"); await cdp.sleep(500);
  await cdp.key(c, "ArrowUp"); await cdp.sleep(500);
  console.log("A 顶层:", JSON.stringify(await cdp.evalJS(c, st)));
  await cdp.key(c, "ArrowUp"); await cdp.sleep(1100);
  console.log("B 再上（开列表）:", JSON.stringify(await cdp.evalJS(c, st)));
  await cdp.shot(c, "out/view/pl-open1.png");

  await cdp.key(c, "Escape"); await cdp.sleep(800);
  console.log("C 关列表:", JSON.stringify(await cdp.evalJS(c, st)));

  await cdp.key(c, "Escape"); await cdp.sleep(90);
  await cdp.shot(c, "out/view/quit-anim.png");
  await cdp.sleep(600);
  console.log("D 弹窗:", JSON.stringify(await cdp.evalJS(c, st)));
  await cdp.shot(c, "out/view/quit-on.png");

  await cdp.key(c, "ArrowRight"); await cdp.sleep(400);
  console.log("E 选退出:", JSON.stringify(await cdp.evalJS(c, st)));
  await cdp.key(c, "Enter"); await cdp.sleep(1200);
  console.log("F 退出后 URL:", await cdp.evalJS(c, "location.href"));
  process.exit(0);
})().catch(e => { console.error(e.message); process.exit(1); });
