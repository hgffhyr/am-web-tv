const cdp = require('./cdp');
const BASE = process.env.BASE || 'http://127.0.0.1:8787';
const OUT = __dirname + '/../out/view/';
const click = (sel, i) => `(() => { var e=document.querySelectorAll('${sel}')[${i}]; if(!e) return 'no-el'; e.dispatchEvent(new MouseEvent('click',{bubbles:true})); return 'ok'; })()`;
const one = k => `(document.dispatchEvent(new KeyboardEvent('keydown',{key:'${k}',bubbles:true})),'ok')`;
const T = `(() => { var f=document.querySelector('#l-content .focus');
  if(!f) return 'no-focus';
  var r=f.getBoundingClientRect();
  return JSON.stringify({cls:f.className, inline:f.style.transform||'',
    cs:getComputedStyle(f).transform, w:Math.round(r.width*10)/10,
    anims: f.getAnimations().length}); })()`;
(async () => {
  const b = cdp.launch(BASE + '/music', { width: 1600, height: 900 });
  const c = await cdp.connect();
  await cdp.sleep(3500);
  await cdp.evalJS(c, click('#tabs .tab', 2));
  await cdp.sleep(2500);
  await cdp.evalJS(c, click('#l-cats .lcat', 1));
  await cdp.sleep(800);
  await cdp.evalJS(c, one('ArrowRight'));
  for (const ms of [150, 400, 800, 1500]) { await cdp.sleep(ms); console.log(ms + 'ms', await cdp.evalJS(c, T)); }
  console.log('规则命中', await cdp.evalJS(c, `(() => {
    var f=document.querySelector('#l-content .focus'); var n=0, hit=[];
    for (var i=0;i<document.styleSheets.length;i++){ var ss=document.styleSheets[i]; var rs;
      try{ rs=ss.cssRules; }catch(e){ continue; }
      for (var j=0;j<rs.length;j++){ var r=rs[j]; if (!r.selectorText) continue;
        if (r.selectorText.indexOf('lcard')>=0 && r.style.transform){ n++;
          var m=false; try{ m=f.matches(r.selectorText); }catch(e){}
          hit.push(r.selectorText + ' => ' + r.style.transform + (m?'  [命中]':'')); } } }
    return JSON.stringify({n:n, hit:hit});
  })()`));
  await cdp.shot(c, OUT + 'lib-focus-check.png');
  b.proc.kill();
})();
