/* 只看左上时钟 + 右上图标：node test/probe-status.js */
const cdp = require("./cdp");
const BASE = process.env.BASE || "http://127.0.0.1:8787";
(async () => {
  const b = cdp.launch(BASE + "/home.html", { width: 1920, height: 1080 });
  const c = await cdp.connect();
  await cdp.sleep(4500);
  await cdp.shot(c, "out/view/clock-status.png");
  const info = await cdp.evalJS(c, `(() => {
    const k = document.getElementById('clock'), s = document.getElementById('status');
    const cs = getComputedStyle(k);
    return { clockBg: cs.backgroundColor, clockShadow: cs.boxShadow, clockBlur: cs.backdropFilter,
             icons: s.querySelectorAll('svg').length,
             svgH: [].map.call(s.querySelectorAll('svg'), x => Math.round(x.getBoundingClientRect().height)) };
  })()`);
  console.log(JSON.stringify(info));
  b.proc.kill();
})();
