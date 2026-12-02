const cdp = require('./cdp');
const BASE = process.env.BASE || 'http://127.0.0.1:8787';
const OUT = __dirname + '/../out/view/';
(async () => {
  const b = cdp.launch(BASE + '/home.html', { width: 1920, height: 1080 });
  const c = await cdp.connect();
  await cdp.sleep(4000);
  const st = await cdp.evalJS(c, `(() => {
    const v = getComputedStyle(document.documentElement).getPropertyValue('--wallBlur') || '';
    return JSON.stringify({
      hasClass: document.documentElement.classList.contains('wallBlur'),
      varLen: v.length,
      varHead: v.slice(0, 32),
      ccBeforeFilter: getComputedStyle(document.getElementById('cc'), '::before').filter,
      ccBeforeImg: (getComputedStyle(document.getElementById('cc'), '::before').backgroundImage || '').slice(0, 40)
    });
  })()`);
  console.log('wall state =>', st);
  // 打开遥控器（设置）视图，连拍
  await cdp.evalJS(c, `openView('remote','遥控器')`);
  for (let i = 0; i < 5; i++) await cdp.shot(c, OUT + 'flash-view-' + i + '.png');
  await cdp.sleep(500);
  const st2 = await cdp.evalJS(c, `(() => {
    const p = document.querySelector('#view .panel .glass');
    const cs = p ? getComputedStyle(p) : null;
    return JSON.stringify({ hasGlass: !!p, filter: cs && cs.filter, img: cs && (cs.backgroundImage || '').slice(0, 40) });
  })()`);
  console.log('view glass =>', st2);
  await cdp.shot(c, OUT + 'flash-view-end.png');
  b.proc.kill();
})();
