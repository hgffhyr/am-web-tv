const cdp = require('./cdp');
const BASE = process.env.BASE || 'http://127.0.0.1:8787';
const S = `(() => JSON.stringify({
  pname: (document.getElementById('p-name')||{}).textContent || '',
  player: (document.getElementById('player')||{}).className || '',
  like: (document.getElementById('p-like')||{}).className || '',
  qhead: (document.getElementById('q-head')||{}).textContent || '',
  nq: document.querySelectorAll('#q-row .qcard').length,
  toast: (document.getElementById('toast')||{}).textContent || ''
}))()`;
(async () => {
  const b = cdp.launch(BASE + '/music', { width: 1600, height: 900 });
  const c = await cdp.connect();
  await cdp.sleep(3800);
  console.log('0 首屏   ', await cdp.evalJS(c, S));
  const info = await cdp.evalJS(c, `(() => {
    var e = document.querySelectorAll('.shelf .row .trow')[0];
    if(!e) return 'no-trow';
    var sh = e.closest('.shelf');
    var t = sh && sh.querySelector('.shelf-head .t');
    e.dispatchEvent(new MouseEvent('click',{bubbles:true}));
    return (t ? t.textContent : 'no-title') + ' / ' + (e.textContent||'').slice(0,20);
  })()`);
  console.log('1 点货架 ', info);
  await cdp.sleep(1800);
  console.log('2 之后   ', await cdp.evalJS(c, S));
  await cdp.evalJS(c, `document.getElementById('p-like').dispatchEvent(new MouseEvent('click',{bubbles:true}))`);
  await cdp.sleep(900);
  console.log('3 点了♡  ', await cdp.evalJS(c, S));
  b.proc.kill();
})();
