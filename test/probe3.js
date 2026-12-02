const cdp = require('./cdp');
const BASE = process.env.BASE || 'http://127.0.0.1:8787';
const OUT = __dirname + '/../out/view/';
const S = `(() => {
  const h = document.getElementById('appHost');
  const v = document.getElementById('view');
  return JSON.stringify({
    view: v.className + '/' + (v.getAttribute('data-v')||''),
    root: v.querySelector('.viewRoot') ? v.querySelector('.viewRoot').children.length : -1,
    loading: !!v.querySelector('.vload'),
    host: h ? h.className : null,
    wall: getComputedStyle(document.documentElement).getPropertyValue('--wall').trim().slice(0, 40),
    tiles: document.querySelectorAll('.tile').length,
    cc: document.getElementById('cc').className,
    hint: (document.getElementById('hint')||{}).textContent
  });
})()`;
(async () => {
  const b = cdp.launch(BASE + '/home.html', { width: 1600, height: 900 });
  const c = await cdp.connect();
  await cdp.sleep(3000);
  console.log('0 桌面  ', await cdp.evalJS(c, S));
  await cdp.key(c, 'ArrowUp'); await cdp.sleep(600);
  console.log('1 CC    ', await cdp.evalJS(c, S));
  await cdp.key(c, 'Escape'); await cdp.sleep(500);
  console.log('2 Esc   ', await cdp.evalJS(c, S));
  await cdp.key(c, 'ArrowUp'); await cdp.sleep(400);
  await cdp.key(c, 'ArrowRight'); await cdp.sleep(150);
  await cdp.key(c, 'Enter'); await cdp.sleep(1200);
  console.log('3 Enter ', await cdp.evalJS(c, S));
  await cdp.sleep(4500);
  console.log('4 +4.5s ', await cdp.evalJS(c, S));
  await cdp.shot(c, OUT + 'diag-shot2.png');
  b.proc.kill();
})();
