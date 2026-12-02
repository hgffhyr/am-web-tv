const cdp = require('./cdp');
const BASE = process.env.BASE || 'http://127.0.0.1:8787';
const OUT = __dirname + '/../out/view/';
const click = (sel, i) => `(() => { var e=document.querySelectorAll('${sel}')[${i}]; if(!e) return 'no-el'; e.dispatchEvent(new MouseEvent('click',{bubbles:true})); return 'ok'; })()`;
const one = k => `(document.dispatchEvent(new KeyboardEvent('keydown',{key:'${k}',bubbles:true})),'ok')`;
(async () => {
  const b = cdp.launch(BASE + '/music', { width: 1600, height: 900 });
  const c = await cdp.connect();
  await cdp.sleep(3500);
  await cdp.evalJS(c, click('#tabs .tab', 2));
  await cdp.sleep(2500);
  await cdp.evalJS(c, click('#l-cats .lcat', 1));
  await cdp.sleep(800);
  await cdp.evalJS(c, one('ArrowRight'));
  await cdp.sleep(300);
  await cdp.evalJS(c, one('ArrowLeft'));
  await cdp.sleep(900);
  console.log(await cdp.evalJS(c, `(() => {
    var box=document.getElementById('l-content').getBoundingClientRect();
    var f=document.querySelector('#l-content .focus'); if(!f) return 'no-focus';
    var r=f.getBoundingClientRect(); var a=f.querySelector('.a').getBoundingClientRect();
    var idx=[].indexOf.call(document.querySelectorAll('#l-content .lcard'), f);
    return JSON.stringify({idx:idx,
      insetLeft:Math.round(a.left-box.left), insetTop:Math.round(a.top-box.top),
      insetRight:Math.round(box.right-a.right), scale:getComputedStyle(f).transform});
  })()`));
  await cdp.shot(c, OUT + 'lib-album-first.png');
  b.proc.kill();
})();
