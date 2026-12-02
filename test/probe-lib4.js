const cdp = require('./cdp');
const BASE = process.env.BASE || 'http://127.0.0.1:8787';
const OUT = __dirname + '/../out/view/';
const S = `(() => {
  var box = document.getElementById('l-content');
  var f = document.querySelector('#l-content .focus');
  var fr = f ? f.getBoundingClientRect() : null; var br = box.getBoundingClientRect();
  return JSON.stringify({
    focusRect: fr ? [Math.round(fr.left-br.left), Math.round(fr.top-br.top), Math.round(fr.bottom-br.top)] : null,
    boxH: Math.round(br.height),
    ty: (document.querySelector('#l-list,#l-grid')||{dataset:{}}).dataset.ty || '0'
  });
})()`;
const click = (sel, i) => `(() => { var e=document.querySelectorAll('${sel}')[${i}]; if(!e) return 'no-el'; e.dispatchEvent(new MouseEvent('click',{bubbles:true})); return 'ok'; })()`;
const one = `(document.dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowDown',bubbles:true})),'ok')`;
(async () => {
  const b = cdp.launch(BASE + '/music', { width: 1600, height: 900 });
  const c = await cdp.connect();
  await cdp.sleep(3500);
  await cdp.evalJS(c, click('#tabs .tab', 2));
  await cdp.sleep(2500);
  await cdp.evalJS(c, click('#l-cats .lcat', 2));
  await cdp.sleep(600);
  for (let i = 0; i < 135; i++) { await cdp.evalJS(c, one); await cdp.sleep(120); }
  await cdp.sleep(800);
  console.log('慢速到底', await cdp.evalJS(c, S));
  await cdp.shot(c, OUT + 'lib-songs-bottom.png');
  b.proc.kill();
})();
