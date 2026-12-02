const cdp = require('./cdp');
const BASE = process.env.BASE || 'http://127.0.0.1:8787';
const play = `(() => { var a=document.querySelector('audio'); return JSON.stringify({paused:a.paused, src:(a.currentSrc||'').slice(-24)}); })()`;
(async () => {
  const b = cdp.launch(BASE + '/music', { width: 1600, height: 900 });
  const c = await cdp.connect();
  await cdp.sleep(3600);
  await cdp.evalJS(c, `document.querySelectorAll('.shelf .row .trow')[0].dispatchEvent(new MouseEvent('click',{bubbles:true}))`);
  await cdp.sleep(2500);
  console.log('开播    ', await cdp.evalJS(c, play));
  await cdp.evalJS(c, `document.getElementById('p-play').dispatchEvent(new MouseEvent('click',{bubbles:true}))`);
  await cdp.sleep(900);
  console.log('点播放键', await cdp.evalJS(c, play));
  await cdp.evalJS(c, `document.getElementById('p-play').dispatchEvent(new MouseEvent('click',{bubbles:true}))`);
  await cdp.sleep(900);
  console.log('再点一次', await cdp.evalJS(c, play));
  b.proc.kill();
})();
