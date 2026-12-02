const cdp = require('./cdp');
const BASE = process.env.BASE || 'http://127.0.0.1:8787';
const S = `(() => JSON.stringify({
  lib: document.getElementById('library').classList.contains('on'),
  det: document.getElementById('detail').classList.contains('on'),
  player: document.getElementById('player').classList.contains('on'),
  dtitle: (document.getElementById('d-title')||{}).textContent||'',
  pname: (document.getElementById('p-name')||{}).textContent||''
}))()`;
const click = (sel, i) => `(() => { var e=document.querySelectorAll('${sel}')[${i}]; if(!e) return 'no-el'; e.dispatchEvent(new MouseEvent('click',{bubbles:true})); return 'ok'; })()`;
(async () => {
  const b = cdp.launch(BASE + '/music', { width: 1600, height: 900 });
  const c = await cdp.connect();
  await cdp.sleep(3500);
  await cdp.evalJS(c, click('#tabs .tab', 2));
  await cdp.sleep(2500);
  await cdp.evalJS(c, click('#l-cats .lcat', 1));      // 专辑
  await cdp.sleep(800);
  await cdp.evalJS(c, click('#l-content .lcard', 3));  // 第四张专辑
  await cdp.sleep(2500);
  console.log('1 详情  ', await cdp.evalJS(c, S));
  await cdp.evalJS(c, click('#d-tracks .tr', 0));
  await cdp.sleep(2200);
  console.log('2 播放  ', await cdp.evalJS(c, S));
  await cdp.key(c, 'Escape');
  await cdp.sleep(800);
  console.log('3 回详情', await cdp.evalJS(c, S));
  await cdp.key(c, 'Escape');
  await cdp.sleep(800);
  console.log('4 回库  ', await cdp.evalJS(c, S));
  b.proc.kill();
})();
