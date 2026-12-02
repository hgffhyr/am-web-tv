const cdp = require('./cdp');
const BASE = process.env.BASE || 'http://127.0.0.1:8787';
const OUT = __dirname + '/../out/view/';
(async () => {
  const b = cdp.launch(BASE + '/home.html', { width: 1920, height: 1080 });
  const c = await cdp.connect();
  await cdp.sleep(4200);
  await cdp.shot(c, OUT + 'focus-zoom-home.png');
  await cdp.evalJS(c, `openPers()`);
  await cdp.sleep(600);
  const rows = await cdp.evalJS(c, `JSON.stringify([...document.querySelectorAll('#persList .pRow')].map(e=>e.textContent))`);
  console.log('pers rows =>', rows);
  await cdp.shot(c, OUT + 'pers-4rows.png');
  // 焦点对比：dock 第 3 个磁贴
  await cdp.evalJS(c, `closePers()`);
  await cdp.sleep(500);
  const box = await cdp.evalJS(c, `(() => {
    const t = document.querySelector('.tile.focused');
    if (!t) return '{"none":true}';
    const r = t.getBoundingClientRect();
    const w = document.getElementById('gridWrap').getBoundingClientRect();
    return JSON.stringify({top:Math.round(r.top - w.top), h:Math.round(r.height), wrapTop:Math.round(w.top), name:t.dataset.name});
  })()`);
  console.log('focused tile =>', box);
  b.proc.kill();
})();
