const cdp = require('./cdp');
const BASE = process.env.BASE || 'http://127.0.0.1:8787';
const OUT = __dirname + '/../out/view/';
const S = `(() => {
  var box = document.getElementById('l-content');
  var f = document.querySelector('#l-content .focus');
  var fr = f ? f.getBoundingClientRect() : null; var br = box.getBoundingClientRect();
  return JSON.stringify({
    cat:(document.querySelector('#l-cats .lcat.on')||{}).textContent||'',
    focus: f ? f.className : 'none',
    rect: fr ? [Math.round(fr.left-br.left), Math.round(fr.top-br.top), Math.round(fr.right-br.left), Math.round(fr.bottom-br.top)] : null,
    box: [Math.round(br.width), Math.round(br.height)]
  });
})()`;
const click = (sel, i) => `(() => { var e=document.querySelectorAll('${sel}')[${i}]; if(!e) return 'no-el'; e.dispatchEvent(new MouseEvent('click',{bubbles:true})); return 'ok'; })()`;
const one = k => `(document.dispatchEvent(new KeyboardEvent('keydown',{key:'${k}',bubbles:true})),'ok')`;
(async () => {
  const b = cdp.launch(BASE + '/music', { width: 1600, height: 900 });
  const c = await cdp.connect();
  await cdp.sleep(3500);
  await cdp.evalJS(c, click('#tabs .tab', 2));
  await cdp.sleep(2500);
  await cdp.evalJS(c, click('#l-cats .lcat', 1));
  await cdp.sleep(700);
  await cdp.evalJS(c, one('ArrowRight'));
  await cdp.sleep(700);
  console.log('专辑第一张', await cdp.evalJS(c, S));
  await cdp.shot(c, OUT + 'lib-album-focus.png');
  // 左下角：往左再往下多行，看左边和上面的放大有没有被裁
  await cdp.evalJS(c, one('ArrowDown'));
  await cdp.sleep(600);
  console.log('第二行', await cdp.evalJS(c, S));
  await cdp.shot(c, OUT + 'lib-album-focus2.png');
  b.proc.kill();
})();
