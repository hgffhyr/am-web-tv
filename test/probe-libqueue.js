const cdp = require('./cdp');
const BASE = process.env.BASE || 'http://127.0.0.1:8787';
const OUT = __dirname + '/../out/view/';
const click = (sel, i) => `(() => { var e=document.querySelectorAll('${sel}')[${i}]; if(!e) return 'no-el'; e.dispatchEvent(new MouseEvent('click',{bubbles:true})); return 'ok'; })()`;
const Q = `(() => JSON.stringify({
  qhead: (document.getElementById('q-head')||{}).textContent || '',
  n: document.querySelectorAll('#q-row .qcard').length,
  first: (document.querySelector('#q-row .qcard .t')||{}).textContent || '',
  mode: (window.NF||{}).mode,
  libRow: (document.querySelector('#l-content .lrow.qrow .t')||{}).textContent || ''
}))()`;
(async () => {
  const b = cdp.launch(BASE + '/music', { width: 1600, height: 900 });
  const c = await cdp.connect();
  await cdp.sleep(3500);
  await cdp.evalJS(c, click('#tabs .tab', 2));
  await cdp.sleep(2200);
  await cdp.evalJS(c, click('#l-content .lrow', 2));   // mm1
  await cdp.sleep(2600);
  await cdp.evalJS(c, click('#p-queue', 0));
  await cdp.sleep(700);
  console.log('歌单播放 → 队列', await cdp.evalJS(c, Q));
  await cdp.shot(c, OUT + 'lib-queue.png');
  b.proc.kill();
})();
