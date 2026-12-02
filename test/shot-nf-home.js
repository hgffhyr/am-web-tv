const cdp = require('./cdp');
const BASE = process.env.BASE || 'http://127.0.0.1:8787';
const OUT = __dirname + '/../out/view/';
const S = `(() => {
  const h = document.getElementById('appHost');
  const f = document.getElementById('toolFrame');
  let sp = 'no-frame';
  try {
    const d = f && f.contentDocument;
    sp = d ? (d.getElementById('splash') ? (d.getElementById('splash').className || 'on') : 'gone') : 'no-doc';
  } catch (e) { sp = 'cross-origin'; }
  return JSON.stringify({ host: (h||{}).className, src: f ? (f.getAttribute('src')||'') : '', splash: sp });
})()`;
(async () => {
  const b = cdp.launch(BASE + '/home.html', { width: 1600, height: 900 });
  const c = await cdp.connect();
  await cdp.sleep(2600);
  await cdp.key(c, 'ArrowRight'); await cdp.sleep(400);      // 影视
  await cdp.key(c, 'Enter'); await cdp.sleep(700);
  console.log('0 进影视+0.7s', await cdp.evalJS(c, S));
  await cdp.shot(c, OUT + 'nf-from-home.png');
  await cdp.sleep(2200);
  console.log('1 进影视+2.9s', await cdp.evalJS(c, S));
  await cdp.shot(c, OUT + 'nf-from-home-after.png');
  b.proc.kill();
})();
