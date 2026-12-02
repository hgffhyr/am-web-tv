/* 诊断：按键与焦点时序 */
const cdp = require("./cdp");
const BASE = process.env.BASE || "http://127.0.0.1:8787";
const snap = `(() => {
  var f = document.querySelector('.focus');
  var all = [...document.querySelectorAll('.focus')].map(e => (e.id||'') + '|' + e.className + '|' + (e.textContent||'').slice(0,12) + '|' + Math.round(e.getBoundingClientRect().top));
  return { pl: document.getElementById('pl').className, n: all.length, all: all, keys: window.__k || [] };
})()`;
(async () => {
  cdp.launch(BASE + "/music", { width: 1920, height: 1080 });
  const c = await cdp.connect();
  await cdp.sleep(5500);
  await cdp.evalJS(c, "window.__k=[]; document.addEventListener('keydown', e => __k.push(e.key), true); 1");
  console.log("起点:", JSON.stringify(await cdp.evalJS(c, snap)));
  for (const k of ["ArrowDown", "ArrowUp", "ArrowUp"]) {
    await cdp.key(c, k);
    await cdp.sleep(700);
    console.log(k + " 后:", JSON.stringify(await cdp.evalJS(c, snap)));
  }
  process.exit(0);
})().catch(e => { console.error(e.message); process.exit(1); });
