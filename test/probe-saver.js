/* 屏保唤醒不应顺带打开应用：node test/probe-saver.js
   期望结果：按 Enter 关掉屏保，saverOpen=false，且没有任何应用/视图被打开 */
const cdp = require("./cdp");
const BASE = process.env.BASE || "http://127.0.0.1:8787";
const STATE = `(() => ({
  saverOpen: saverOpen,
  saverClass: document.getElementById('saver').classList.contains('open'),
  appHost: document.getElementById('appHost').classList.contains('on'),
  view: viewOpen(),
  music: !!MUSIC.open,
  focusTile: (focusables[focusIdx] || {}).el ? focusables[focusIdx].el.dataset.name : null
}))()`;

(async () => {
  const b = cdp.launch(BASE + "/home.html", { width: 1920, height: 1080 });
  const c = await cdp.connect();
  await cdp.sleep(4500);

  console.log("初始:", JSON.stringify(await cdp.evalJS(c, STATE)));
  await cdp.evalJS(c, "openSaver(); 1");
  await cdp.sleep(900);
  console.log("开屏保:", JSON.stringify(await cdp.evalJS(c, STATE)));
  await cdp.shot(c, "out/view/saver-before-enter.png");

  await cdp.key(c, "Enter");
  await cdp.sleep(900);
  const after = await cdp.evalJS(c, STATE);
  console.log("按确认后:", JSON.stringify(after));
  console.log(after.saverClass === false && after.appHost === false && after.music === false && after.view === false
    ? "PASS：屏保关掉了，也没有跳进任何应用"
    : "FAIL：屏保唤醒把应用带起来了");
  await cdp.shot(c, "out/view/saver-after-enter.png");

  /* 再按一次 Enter，这次应该正常打开当前焦点磁贴，证明按键没被永久吞掉 */
  await cdp.sleep(700);
  await cdp.key(c, "Enter");
  await cdp.sleep(1500);
  const again = await cdp.evalJS(c, STATE);
  console.log("再按一次:", JSON.stringify(again));
  console.log((again.appHost || again.music || again.view) ? "PASS：正常按键仍能开应用" : "FAIL：按键被吞了");
  b.proc.kill();
})();
