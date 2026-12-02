/* 音量跟手度验证：控制中心里连按右键 8 下，看电脑主音量多久跟上
   用法：node test/probe-vol-fast.js */
const cdp = require("./cdp");
const BASE = process.env.BASE || "http://127.0.0.1:8787";
const VOLVAL = `(() => (document.getElementById('volVal')||{}).textContent||'')()`;

const sys = async () => (await (await fetch(BASE + "/json/volume")).json());

(async () => {
  const b = cdp.launch(BASE + "/home.html", { width: 1920, height: 1080 });
  const c = await cdp.connect();
  await cdp.sleep(4000);
  await cdp.key(c, "ArrowUp");   // 开控制中心
  await cdp.sleep(1200);
  await cdp.key(c, "ArrowDown"); // 进音量行
  await cdp.sleep(500);
  const before = await sys();
  console.log("起始  UI=" + (await cdp.evalJS(c, VOLVAL)) + "  系统=" + before.level + "%");

  const t0 = Date.now();
  for (let i = 0; i < 8; i++) { await cdp.key(c, "ArrowRight"); await cdp.sleep(80); }
  const uiNow = await cdp.evalJS(c, VOLVAL);
  console.log(`连按 8 下结束 ${Date.now() - t0}ms  UI=${uiNow}`);

  let hit = -1;
  for (let i = 0; i < 40; i++) {
    const s = await sys();
    if (String(s.level) === String(uiNow)) { hit = Date.now() - t0; break; }
    await cdp.sleep(20);
  }
  console.log("系统追上 UI 用时: " + (hit >= 0 ? hit + "ms" : "未追上"));

  await cdp.shot(c, "out/view/vol-fast.png");
  await (await fetch(BASE + "/json/volume?level=12")).json();
  console.log("已复位 12%");
  b.proc.kill();
})();
