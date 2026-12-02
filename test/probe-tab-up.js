const cdp = require("./cdp");
const st = `(() => {
  var all = [...document.querySelectorAll('#tabs .tab')].concat([...document.querySelectorAll('#top .pill.right .tab')]);
  var f = document.querySelector('.focus');
  return { idx: all.indexOf(f), txt: f ? f.textContent.trim().slice(0,8) : 'none' };
})()`;
(async () => {
  cdp.launch("http://127.0.0.1:8788/music", { width: 1920, height: 1080 });
  const c = await cdp.connect();
  await cdp.sleep(6500);
  await cdp.key(c, "ArrowDown"); await cdp.sleep(300);
  await cdp.key(c, "ArrowUp"); await cdp.sleep(300);
  console.log("回到 tab 行:", JSON.stringify(await cdp.evalJS(c, st)));
  await cdp.key(c, "ArrowUp"); await cdp.sleep(400);
  console.log("tab 行按↑:", JSON.stringify(await cdp.evalJS(c, st)));
  await cdp.key(c, "ArrowRight"); await cdp.sleep(300);
  console.log("→ 资料库:", JSON.stringify(await cdp.evalJS(c, st)));
  await cdp.key(c, "ArrowUp"); await cdp.sleep(400);
  console.log("资料库按↑:", JSON.stringify(await cdp.evalJS(c, st)));
  await cdp.key(c, "ArrowUp"); await cdp.sleep(300);
  console.log("再按↑:", JSON.stringify(await cdp.evalJS(c, st)));
  await cdp.key(c, "ArrowDown"); await cdp.sleep(300);
  console.log("↓ 回内容:", JSON.stringify(await cdp.evalJS(c, st)));
  process.exit(0);
})().catch(e => { console.error(e.message); process.exit(1); });
