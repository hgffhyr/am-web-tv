/* 控制中心模糊：应该直接糊背后的主界面，而不是贴一张独立模糊图
   用法：node test/probe-ccblur.js */
const cdp = require("./cdp");
const BASE = process.env.BASE || "http://127.0.0.1:8787";
(async () => {
  const b = cdp.launch(BASE + "/home.html", { width: 1920, height: 1080 });
  const c = await cdp.connect();
  await cdp.sleep(4500);
  await cdp.key(c, "ArrowUp");
  await cdp.sleep(1400);
  const info = await cdp.evalJS(c, `(() => {
    const cc = document.getElementById('cc'), cs = getComputedStyle(cc);
    const bf = getComputedStyle(cc, '::before');
    return { backdrop: cs.backdropFilter, bg: cs.backgroundColor,
             beforeImg: bf.backgroundImage, beforeFilter: bf.filter,
             htmlBlur: document.documentElement.classList.contains('wallBlur') };
  })()`);
  console.log(JSON.stringify(info, null, 1));
  await cdp.shot(c, "out/view/cc-blur.png");

  /* 连开合三次，看第一帧会不会露出清晰壁纸（截图都是开完稳定后的，只测视觉结果） */
  for (let i = 0; i < 3; i++) {
    await cdp.key(c, "ArrowUp");
    await cdp.sleep(500);
    await cdp.key(c, "ArrowUp");
    await cdp.sleep(700);
  }
  await cdp.shot(c, "out/view/cc-blur-open.png");
  b.proc.kill();
})();
