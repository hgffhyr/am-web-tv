const cdp = require('./cdp');
const BASE = process.env.BASE || 'http://127.0.0.1:8787';
const st = `(() => { var el=document.getElementById('p-like');
  var L={}; try{ L=JSON.parse(localStorage.getItem('am_likes')||'{}'); }catch(e){}
  var keys=Object.keys(L); var tr=keys.filter(function(k){return L[k];});
  return JSON.stringify({ cls: el.className, on: el.classList.contains('on'),
    fill: getComputedStyle(el.querySelector('path')).fill, likes: keys.length, onCount: tr.length,
    ctrlIdx: (window.__ctrl||null) }); })()`;
(async () => {
  const b = cdp.launch(BASE + '/music', { width: 1600, height: 900 });
  const c = await cdp.connect();
  await cdp.sleep(3800);
  await cdp.evalJS(c, `document.querySelectorAll('.shelf .row .trow')[0].dispatchEvent(new MouseEvent('click',{bubbles:true}))`);
  await cdp.sleep(2000);
  console.log('开播  ', await cdp.evalJS(c, st));
  await cdp.evalJS(c, `document.getElementById('p-like').dispatchEvent(new MouseEvent('click',{bubbles:true}))`);
  await cdp.sleep(1200);
  console.log('点♡后 ', await cdp.evalJS(c, st));
  await cdp.sleep(1500);
  console.log('再等等 ', await cdp.evalJS(c, st));
  b.proc.kill();
})();
