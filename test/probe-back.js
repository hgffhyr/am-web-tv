const cdp = require('./cdp');
const BASE = process.env.BASE || 'http://127.0.0.1:8787';
const OUT = __dirname + '/../out/view/';
const S = `(() => {
  var lib = document.getElementById('library'), pl = document.getElementById('player');
  var f = document.querySelector('#l-content .focus');
  var idx = f ? [].indexOf.call(document.querySelectorAll('#l-content .lrow, #l-content .lcard'), f) : -1;
  var wrap = document.querySelector('#l-list, #l-grid');
  return JSON.stringify({
    lib: lib.classList.contains('on'),
    player: pl.classList.contains('on'),
    cat: (document.querySelector('#l-cats .lcat.on')||{}).textContent || '',
    zone: (window.__z||''),
    focusIdx: idx,
    focusText: f ? (f.querySelector('.t')||{}).textContent : '',
    ty: wrap ? wrap.dataset.ty : '',
    tabs: (document.querySelector('#tabs .tab.on')||{}).textContent || ''
  });
})()`;
const click = (sel, i) => `(() => { var e=document.querySelectorAll('${sel}')[${i}]; if(!e) return 'no-el'; e.dispatchEvent(new MouseEvent('click',{bubbles:true})); return 'ok'; })()`;
(async () => {
  const b = cdp.launch(BASE + '/music', { width: 1600, height: 900 });
  const c = await cdp.connect();
  await cdp.sleep(3500);
  await cdp.evalJS(c, click('#tabs .tab', 2));      // 资料库
  await cdp.sleep(2500);
  await cdp.evalJS(c, click('#l-cats .lcat', 2));   // 歌曲
  await cdp.sleep(900);
  await cdp.key(c, 'ArrowRight');                   // 进列表
  await cdp.sleep(300);
  for (let i = 0; i < 29; i++) { await cdp.key(c, 'ArrowDown'); await cdp.sleep(90); }
  await cdp.sleep(500);
  console.log('① 播放前 ', await cdp.evalJS(c, S));
  await cdp.key(c, 'Enter');
  await cdp.sleep(2200);
  console.log('② 播放中 ', await cdp.evalJS(c, S));
  await cdp.key(c, 'Escape');
  await cdp.sleep(800);
  console.log('③ 返回后 ', await cdp.evalJS(c, S));
  await cdp.shot(c, OUT + 'lib-back.png');
  await cdp.key(c, 'Escape');
  await cdp.sleep(500);
  console.log('④ 再退   ', await cdp.evalJS(c, S));
  await cdp.key(c, 'Escape');
  await cdp.sleep(800);
  console.log('⑤ 回首页 ', await cdp.evalJS(c, S));
  b.proc.kill();
})();
