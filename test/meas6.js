/* 复现"控制中心点 Wi-Fi 会打开应用" */
const cdp = require('./cdp');
const BASE = process.env.BASE || 'http://127.0.0.1:8787';
const OUT = __dirname + '/../out/view/';
const state = `(() => {
  const app = document.getElementById('appHost');
  const fr = document.getElementById('appFrame') || document.getElementById('toolFrame');
  const v = document.getElementById('view');
  return JSON.stringify({
    cc: document.getElementById('cc').className,
    view: v.className + '/' + (v.getAttribute('data-v')||''),
    viewChildren: v.children.length + (v.firstElementChild ? ':' + v.firstElementChild.className : ''),
    appHost: app.className,
    appSrc: fr ? String(fr.src || '').slice(0, 60) : '(none)',
    focusedTile: (document.querySelector('.tile.focused') || {}).dataset ? document.querySelector('.tile.focused').dataset.name : null,
    wall: getComputedStyle(document.documentElement).getPropertyValue('--wall').trim().slice(0, 40)
  });
})()`;
(async () => {
  const b = cdp.launch(BASE + '/home.html', { width: 1600, height: 900 });
  const c = await cdp.connect();
  await cdp.sleep(3000);
  console.log('0 初始      ', await cdp.evalJS(c, state));

  await cdp.key(c, 'ArrowUp'); await cdp.sleep(500);
  console.log('1 按↑ 开CC  ', await cdp.evalJS(c, state));

  await cdp.key(c, 'ArrowRight'); await cdp.sleep(250);
  console.log('2 → 选网络  ', await cdp.evalJS(c, '(() => { const b=[...document.querySelectorAll("#cc .ccBtn")].map(x=>x.className); return JSON.stringify(b); })()'));

  await cdp.key(c, 'Enter'); await cdp.sleep(1200);
  console.log('3 Enter     ', await cdp.evalJS(c, state));
  await cdp.shot(c, OUT + 'm6-1-after-cc-enter.png');

  // 用鼠标真点一次控制中心的网络键
  await cdp.evalJS(c, 'document.getElementById("view").classList.contains("on") && window.amHome && window.amHome(); true');
  await cdp.sleep(700);
  await cdp.key(c, 'ArrowUp'); await cdp.sleep(500);
  const clicked = await cdp.evalJS(c, `(() => {
    const btn = document.querySelectorAll('#cc .ccBtn')[1];
    const r = btn.getBoundingClientRect();
    const t = document.elementFromPoint(r.left + r.width/2, r.top + r.height/2);
    btn.click();
    return JSON.stringify({ hit: t && t.className, tag: t && t.tagName });
  })()`);
  console.log('4 鼠标点网络 ', clicked);
  await cdp.sleep(1000);
  console.log('5 点后      ', await cdp.evalJS(c, state));
  await cdp.shot(c, OUT + 'm6-2-after-click.png');

  // 视图里点左栏 Wi-Fi
  const r2 = await cdp.evalJS(c, `(() => {
    const it = document.querySelector('#view .railItem[data-sec="wifi"]');
    if (!it) return 'no-rail';
    it.click();
    return 'clicked';
  })()`);
  await cdp.sleep(1200);
  console.log('6 点Wi-Fi项 ', r2, await cdp.evalJS(c, state));
  await cdp.shot(c, OUT + 'm6-3-after-rail-click.png');
  b.proc.kill();
})();
