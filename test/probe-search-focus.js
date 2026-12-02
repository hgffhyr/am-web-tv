const cdp = require("./cdp");
const BASE = process.env.BASE || "http://127.0.0.1:8787";
(async () => {
  cdp.launch(BASE + "/music", { width: 1920, height: 1080 });
  const c = await cdp.connect();
  await cdp.sleep(6000);
  await cdp.evalJS(c, "document.querySelector('#tabs .tab[data-tab=\"2\"]').click(); 1");
  await cdp.sleep(900);
  await cdp.key(c, "Escape"); await cdp.sleep(900);
  console.log("focus:", JSON.stringify(await cdp.evalJS(c, `(() => {
    var t = [...document.querySelectorAll('#tabs .tab')].findIndex(e => e.classList.contains('focus'));
    var el = document.querySelector('#tabs .tab.focus'); var cs = getComputedStyle(el);
    return { idx: t, bg: cs.backgroundColor, sh: cs.boxShadow.slice(0,40) };
  })()`)));
  await cdp.shot(c, "out/view/search-focus-solid.png");
  process.exit(0);
})().catch(e => { console.error(e.message); process.exit(1); });
