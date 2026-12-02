const cdp = require("./cdp");
(async () => {
  const b = cdp.launch("http://127.0.0.1:8787/music", { width: 1920, height: 1080 });
  const c = await cdp.connect();
  await cdp.sleep(5000);
  await cdp.evalJS(c, "document.querySelector('.tab.search').click(); 1");
  await cdp.sleep(600);
  await cdp.evalJS(c, "document.getElementById('q').value='周杰伦'; document.getElementById('qgo').click(); 1");
  await cdp.sleep(3000);
  for (let i = 0; i < 11; i++) { await cdp.key(c, "ArrowDown"); await cdp.sleep(220); }
  const r = await cdp.evalJS(c, `(() => {
    const f = document.querySelector('.trow.focus');
    const inner = document.getElementById('inner');
    const b = f.getBoundingClientRect();
    return { focus: f.innerText.split('\\n')[1], ty: inner.dataset.ty,
             top: Math.round(b.top), bottom: Math.round(b.bottom), vh: innerHeight };
  })()`);
  console.log(JSON.stringify(r));
  await cdp.shot(c, "out/view/search-scroll.png");
  process.exit(0);
})().catch(e => { console.error(e.message); process.exit(1); });
