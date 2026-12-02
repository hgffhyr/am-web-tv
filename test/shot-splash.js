const cdp = require('./cdp');
const BASE = process.env.BASE || 'http://127.0.0.1:8787';
const OUT = __dirname + '/../out/view/';
const S = `(() => {
  const sp = document.getElementById('splash');
  return JSON.stringify({
    splash: sp ? (sp.className || 'on') : 'gone',
    hint: sp ? (sp.querySelector('.sp-hint')||{}).textContent : '',
    bar:  sp ? Math.round((sp.querySelector('.sp-bar i')||{getBoundingClientRect:()=>({width:0})}).getBoundingClientRect().width) : 0,
    rows: document.querySelectorAll('#rows .row').length,
    hero: (document.getElementById('heroTitle')||{}).textContent
  });
})()`;
(async () => {
  const b = cdp.launch(BASE + '/netflix.html', { width: 1600, height: 900 });
  const c = await cdp.connect();
  await cdp.sleep(700);
  console.log('0 启动屏 ', await cdp.evalJS(c, S));
  await cdp.shot(c, OUT + 'nf-splash.png');
  await cdp.sleep(1200);
  console.log('1 +1.9s  ', await cdp.evalJS(c, S));
  await cdp.sleep(1400);
  console.log('2 +3.3s  ', await cdp.evalJS(c, S));
  await cdp.shot(c, OUT + 'nf-aftersplash.png');
  b.proc.kill();
})();
