const cdp = require('./cdp');
const BASE = process.env.BASE || 'http://127.0.0.1:8787';
const OUT = __dirname + '/../out/view/';
const S = `(() => {
  const box = document.getElementById('list');
  const kv = box && box.querySelector('.kv');
  const rows = kv ? [...kv.querySelectorAll('b')] : [];
  const rb = box ? box.getBoundingClientRect() : {height:0};
  return JSON.stringify({
    sec: (document.querySelector('.railItem.sel')||{}).textContent,
    zone: (document.querySelector('#view .viewRoot')||{}).className || '',
    listH: Math.round(rb.height), scrollH: box ? box.scrollHeight : 0,
    scrollTop: box ? Math.round(box.scrollTop) : 0,
    maxScroll: box ? Math.round(box.scrollHeight - box.clientHeight) : 0,
    kvH: kv ? Math.round(kv.getBoundingClientRect().height) : 0,
    rows: rows.length,
    foot: (document.getElementById('foot')||{}).innerText.replace(/\\n/g,' | ')
  });
})()`;
(async () => {
  const b = cdp.launch(BASE + '/home.html?open=network', { width: 1600, height: 900 });
  const c = await cdp.connect();
  await cdp.sleep(3200);
  console.log('0 wifi   ', await cdp.evalJS(c, S));
  await cdp.key(c, 'ArrowLeft'); await cdp.sleep(400);
  await cdp.key(c, 'ArrowDown'); await cdp.sleep(500);
  console.log('1 bt     ', await cdp.evalJS(c, S));
  await cdp.key(c, 'ArrowDown'); await cdp.sleep(700);
  console.log('2 info   ', await cdp.evalJS(c, S));
  await cdp.shot(c, OUT + 'info-0.png');
  for (let i = 1; i <= 6; i++) {
    await cdp.key(c, 'ArrowDown'); await cdp.sleep(320);
    console.log('3 ↓' + i + '    ', await cdp.evalJS(c, S));
  }
  await cdp.shot(c, OUT + 'info-1.png');
  b.proc.kill();
})();
