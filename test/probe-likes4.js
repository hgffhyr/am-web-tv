const cdp = require('./cdp');
const BASE = process.env.BASE || 'http://127.0.0.1:8787';
(async () => {
  const b = cdp.launch(BASE + '/music', { width: 1600, height: 900 });
  const c = await cdp.connect();
  await cdp.sleep(3800);
  await cdp.evalJS(c, `document.querySelectorAll('.shelf .row .trow')[0].dispatchEvent(new MouseEvent('click',{bubbles:true}))`);
  await cdp.sleep(1800);
  await cdp.evalJS(c, `(()=>{ window.__pc=0; window.__pl=0;
    document.getElementById('p-like').addEventListener('click', function(){ window.__pl++; }, true);
    document.getElementById('p-ctrl').addEventListener('click', function(){ window.__pc++; }, true);
    return 'armed'; })()`);
  await cdp.evalJS(c, `document.getElementById('p-like').dispatchEvent(new MouseEvent('click',{bubbles:true}))`);
  await cdp.sleep(1200);
  console.log(await cdp.evalJS(c, `JSON.stringify({pl:window.__pl, pc:window.__pc,
    cls: document.getElementById('p-like').className,
    ls: localStorage.getItem('am_likes')})`));
  b.proc.kill();
})();
