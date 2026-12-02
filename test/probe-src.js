const cdp = require('./cdp');
const BASE = process.env.BASE || 'http://127.0.0.1:8787';
const OUT = __dirname + '/../out/view/';
const S = `(() => JSON.stringify({
  pname:(document.getElementById('p-name')||{}).textContent||'',
  qhead:(document.getElementById('q-head')||{}).textContent||'',
  nq:document.querySelectorAll('#q-row .qcard').length,
  like:(document.getElementById('p-like')||{}).className||''
}))()`;
(async () => {
  const b = cdp.launch(BASE + '/music', { width: 1600, height: 900 });
  const c = await cdp.connect();
  await cdp.sleep(3800);
  const shelf = await cdp.evalJS(c, `(() => {
    var e = document.querySelectorAll('.shelf .row .trow')[0];
    if(!e) return 'no-trow';
    var t = e.closest('.shelf').querySelector('.shelf-head h2');
    e.dispatchEvent(new MouseEvent('click',{bubbles:true}));
    return t ? t.textContent : 'no-title';
  })()`);
  console.log('点货架：', shelf);
  await cdp.sleep(2200);
  await cdp.evalJS(c, `document.getElementById('p-queue').dispatchEvent(new MouseEvent('click',{bubbles:true}))`);
  await cdp.sleep(800);
  console.log('队列：', await cdp.evalJS(c, S));
  await cdp.shot(c, OUT + 'lib-queue-shelf.png');
  b.proc.kill();
})();
