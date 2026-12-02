const cdp = require('./cdp');
const BASE = process.env.BASE || 'http://127.0.0.1:8787';
const OUT = __dirname + '/../out/view/';
const S = `(() => {
  var f = document.querySelector('#l-content .focus');
  return JSON.stringify({
    lib: document.getElementById('library').classList.contains('on'),
    player: document.getElementById('player').classList.contains('on'),
    cat: (document.querySelector('#l-cats .lcat.on')||{}).textContent || '',
    focusText: f ? (f.querySelector('.t')||{}).textContent : '',
    tab: (document.querySelector('#tabs .tab.on')||{}).textContent || ''
  });
})()`;
const click = (sel, i) => `(() => { var e=document.querySelectorAll('${sel}')[${i}]; if(!e) return 'no-el'; e.dispatchEvent(new MouseEvent('click',{bubbles:true})); return 'ok'; })()`;
(async () => {
  const b = cdp.launch(BASE + '/music', { width: 1600, height: 900 });
  const c = await cdp.connect();
  await cdp.sleep(3500);
  // A. 歌单播放 → 返回
  await cdp.evalJS(c, click('#tabs .tab', 2));
  await cdp.sleep(2500);
  await cdp.evalJS(c, click('#l-content .lrow', 2));  // mm1
  await cdp.sleep(3000);
  console.log('A1 播放中', await cdp.evalJS(c, S));
  await cdp.key(c, 'Escape');
  await cdp.sleep(800);
  console.log('A2 返回 ', await cdp.evalJS(c, S));

  // B. 主页货架播放 → 返回应回主页
  await cdp.evalJS(c, `document.querySelector('#tabs .tab').dispatchEvent(new MouseEvent('click',{bubbles:true}))`);
  await cdp.sleep(1500);
  await cdp.evalJS(c, click('.shelf .row .trow', 0));
  await cdp.sleep(2200);
  console.log('B1 播放中', await cdp.evalJS(c, S));
  await cdp.key(c, 'Escape');
  await cdp.sleep(800);
  console.log('B2 返回 ', await cdp.evalJS(c, S));
  b.proc.kill();
})();
