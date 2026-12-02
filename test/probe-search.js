/* 搜索框布局实测：node test/probe-search.js */
const cdp = require("./cdp");
const BASE = process.env.BASE || "http://127.0.0.1:8787";
(async () => {
  const b = cdp.launch(BASE + "/music", { width: 1920, height: 1080 });
  const c = await cdp.connect();
  await cdp.sleep(5000);
  await cdp.shot(c, "out/view/search-before.png");

  /* 点一下搜索 tab */
  await cdp.evalJS(c, "document.querySelector('.tab.search').click(); 1");
  await cdp.sleep(900);
  const info = await cdp.evalJS(c, `(() => {
    const r = el => { if (!el) return null; const b = el.getBoundingClientRect();
      return [Math.round(b.x), Math.round(b.y), Math.round(b.width), Math.round(b.height)]; };
    const t = document.getElementById('tabs');
    return {
      win: [innerWidth, innerHeight],
      tabs: r(t), bar: r(document.getElementById('searchbar')),
      q: r(document.getElementById('q')), qgo: r(document.getElementById('qgo')),
      rightPill: r(document.querySelector('.pill.right')),
      top: r(document.getElementById('top')),
      barShown: getComputedStyle(document.getElementById('searchbar')).display
    };
  })()`);
  console.log(JSON.stringify(info, null, 1));
  await cdp.shot(c, "out/view/search-now.png");

  /* 输入并点「搜索」：应该出结果、搜索条收起 */
  await cdp.evalJS(c, "document.getElementById('q').value='周杰伦'; document.getElementById('qgo').click(); 1");
  await cdp.sleep(3500);
  const after = await cdp.evalJS(c, `(() => {
    const inner = document.getElementById('inner');
    return {
      barShown: getComputedStyle(document.getElementById('searchbar')).display,
      head: (inner.innerText || '').slice(0, 40).replace(/\\n/g, ' | '),
      cards: inner.querySelectorAll('.card').length,
      rows: inner.querySelectorAll('.trow').length
    };
  })()`);
  console.log("搜索后:", JSON.stringify(after));
  await cdp.shot(c, "out/view/search-result.png");

  /* 再点 ⌕ → Esc 应收起搜索条 */
  await cdp.evalJS(c, "document.querySelector('.tab.search').click(); 1");
  await cdp.sleep(500);
  await cdp.key(c, "Escape");
  await cdp.sleep(600);
  console.log("Esc 后:", await cdp.evalJS(c, "getComputedStyle(document.getElementById('searchbar')).display"));
  b.proc.kill();
})();
