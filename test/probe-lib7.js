const cdp = require('./cdp');
const BASE = process.env.BASE || 'http://127.0.0.1:8787';
const OUT = __dirname + '/../out/view/';
const click = (sel, i) => `(() => { var e=document.querySelectorAll('${sel}')[${i}]; if(!e) return 'no-el'; e.dispatchEvent(new MouseEvent('click',{bubbles:true})); return 'ok'; })()`;
const one = k => `(document.dispatchEvent(new KeyboardEvent('keydown',{key:'${k}',bubbles:true})),'ok')`;
const S = `(() => { var f=document.querySelector('#l-content .focus');
  if(!f) return 'no-focus';
  var cs=getComputedStyle(f), a=getComputedStyle(f.querySelector('.a'));
  var r=f.getBoundingClientRect(), br=document.getElementById('l-content').getBoundingClientRect();
  return JSON.stringify({cls:f.className, transform:cs.transform, w:Math.round(r.width*10)/10,
    left:Math.round(r.left-br.left), top:Math.round(r.top-br.top), shadow:a.boxShadow.slice(0,36)}); })()`;
(async () => {
  const b = cdp.launch(BASE + '/music', { width: 1600, height: 900 });
  const c = await cdp.connect();
  await cdp.sleep(3500);
  await cdp.evalJS(c, click('#tabs .tab', 2));
  await cdp.sleep(2500);
  await cdp.evalJS(c, click('#l-cats .lcat', 1));   // 涓撹緫
  await cdp.sleep(800);
  await cdp.evalJS(c, one('ArrowRight'));           // 杩涘唴瀹瑰尯绗竴寮?  await cdp.sleep(900);
  console.log(await cdp.evalJS(c, S));
  await cdp.shot(c, OUT + 'lib-album-focus-new.png');
  b.proc.kill();
})();

