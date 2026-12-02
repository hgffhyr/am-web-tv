const cdp = require("./cdp");
const st = `(() => {
  var all = [...document.querySelectorAll('#tabs .tab')].concat([...document.querySelectorAll('#top .pill.right .tab')]);
  var f = document.querySelector('.focus');
  var i = all.indexOf(f);
  return { onTab: i, txt: f ? f.textContent.trim().slice(0,10) : 'none', cls: f ? f.className : '',
    row: (window.__dbg_row!==undefined?window.__dbg_row:'?') };
})()`;
(async () => {
  cdp.launch("http://127.0.0.1:8787/music", { width: 1920, height: 1080 });
  const c = await cdp.connect();
  await cdp.sleep(6500);
  for (var i = 0; i < 12; i++) { await cdp.key(c, "ArrowDown"); await cdp.sleep(120); }
  console.log("下12次:", JSON.stringify(await cdp.evalJS(c, st)));
  await cdp.key(c, "ArrowUp"); await cdp.sleep(400);
  console.log("↑1:", JSON.stringify(await cdp.evalJS(c, st)));
  await cdp.key(c, "ArrowUp"); await cdp.sleep(400);
  console.log("↑2:", JSON.stringify(await cdp.evalJS(c, st)));
  await cdp.key(c, "ArrowUp"); await cdp.sleep(400);
  console.log("↑3:", JSON.stringify(await cdp.evalJS(c, st)));
  process.exit(0);
})().catch(e => { console.error(e.message); process.exit(1); });
