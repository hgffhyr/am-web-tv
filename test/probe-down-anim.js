const cdp = require("./cdp");
const st = `(() => {
  var inner = document.getElementById('inner');
  var f = document.querySelector('#inner .focus');
  return { ty: parseFloat(inner.dataset.ty || '0'), jump: inner.classList.contains('jump'),
    y: f ? Math.round(f.getBoundingClientRect().top) : -1, txt: f ? f.textContent.trim().slice(0,10) : '' };
})()`;
(async () => {
  cdp.launch("http://127.0.0.1:8788/music", { width: 1920, height: 1080 });
  const c = await cdp.connect();
  await cdp.sleep(6500);
  await cdp.key(c, "ArrowDown"); await cdp.sleep(400);
  console.log("第1行:", JSON.stringify(await cdp.evalJS(c, st)));
  await cdp.key(c, "ArrowDown");
  console.log("  按下瞬间:", JSON.stringify(await cdp.evalJS(c, st)));
  await cdp.sleep(70);  console.log("  +70ms:", JSON.stringify(await cdp.evalJS(c, st)));
  await cdp.sleep(180); console.log("  +250ms:", JSON.stringify(await cdp.evalJS(c, st)));
  await cdp.sleep(400);
  await cdp.key(c, "ArrowDown");
  await cdp.sleep(70);  console.log("第3行 +70ms:", JSON.stringify(await cdp.evalJS(c, st)));
  await cdp.sleep(200); console.log("第3行 +270ms:", JSON.stringify(await cdp.evalJS(c, st)));
  process.exit(0);
})().catch(e => { console.error(e.message); process.exit(1); });
