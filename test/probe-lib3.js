const cdp = require('./cdp');
const BASE = process.env.BASE || 'http://127.0.0.1:8787';
const OUT = __dirname + '/../out/view/';
const S = `(() => {
  var box = document.getElementById('l-content');
  var f = document.querySelector('#l-content .focus');
  var fr = f ? f.getBoundingClientRect() : null; var br = box.getBoundingClientRect();
  return JSON.stringify({
    cat: (document.querySelector('#l-cats .lcat.on')||{}).textContent || '',
    cards: document.querySelectorAll('#l-content .lcard').length,
    rows: document.querySelectorAll('#l-content .lrow').length,
    focusRect: fr ? [Math.round(fr.left-br.left), Math.round(fr.top-br.top), Math.round(fr.bottom-br.top)] : null,
    boxH: Math.round(br.height),
    ty: (document.querySelector('#l-list,#l-grid')||{dataset:{}}).dataset.ty || '0'
  });
})()`;
const click = (sel, i) => `(() => { var e=document.querySelectorAll('${sel}')[${i}]; if(!e) return 'no-el'; e.dispatchEvent(new MouseEvent('click',{bubbles:true})); return 'ok'; })()`;
const key = (k, n) => `(async () => { for (var i=0;i<${n};i++){ document.dispatchEvent(new KeyboardEvent('keydown',{key:'${k}',bubbles:true})); await new Promise(r=>setTimeout(r,50)); } return 'ok'; })()`;
(async () => {
  const b = cdp.launch(BASE + '/music', { width: 1600, height: 900 });
  const c = await cdp.connect();
  await cdp.sleep(3500);
  await cdp.evalJS(c, click('#tabs .tab', 2));
  await cdp.sleep(2500);
  // 专辑页第一张的放大
  await cdp.evalJS(c, click('#l-cats .lcat', 1));
  await cdp.sleep(600);
  await cdp.evalJS(c, `document.querySelector('#l-cats .lcat').dispatchEvent(new MouseEvent('click',{bubbles:true}))`);
  await cdp.sleep(800);
  console.log('专辑首张', await cdp.evalJS(c, S));
  await cdp.shot(c, OUT + 'lib-album-focus.png');
  // 歌曲列表到底
  await cdp.evalJS(c, click('#l-cats .lcat', 2));
  await cdp.sleep(600);
  await cdp.evalJS(c, key('ArrowDown', 140));
  await cdp.sleep(600);
  console.log('歌曲到底', await cdp.evalJS(c, S));
  await cdp.shot(c, OUT + 'lib-songs-bottom.png');
  b.proc.kill();
})();
