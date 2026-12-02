/* 复现"网络列表按上下键卡住"：连按 ↓ 看选中索引/滚动是否推进 */
const cdp = require('./cdp');
const BASE = process.env.BASE || 'http://127.0.0.1:8787';
const st = `(() => {
  const list = document.querySelector('#view #list');
  const f = document.querySelector('#view .card.focused');
  return JSON.stringify({
    n: list ? list.children.length : -1,
    idx: f ? f.dataset.i : null,
    name: f ? (f.querySelector('.nm')||{}).textContent : null,
    st: list ? Math.round(list.scrollTop) : null,
    sec: (document.querySelector('#view .railItem.on')||{}).textContent
  });
})()`;
(async () => {
  const b = cdp.launch(BASE + '/home.html?open=network', { width: 1600, height: 900 });
  const c = await cdp.connect();
  await cdp.sleep(1200);
  // 一挂上就进列表（扫描还没回来），模拟"刚进去就按↓"
  await cdp.key(c, 'ArrowRight');
  console.log('刚进列表(扫描中)', await cdp.evalJS(c, st));
  for (let i = 1; i <= 12; i++) {
    await cdp.key(c, 'ArrowDown');
    await cdp.sleep(70);
    if (i % 3 === 0) console.log('  扫描中↓' + i, await cdp.evalJS(c, st));
  }
  await cdp.sleep(6000);
  console.log('扫描完成   ', await cdp.evalJS(c, st));
  for (let i = 1; i <= 6; i++) {
    await cdp.key(c, 'ArrowDown'); await cdp.sleep(70);
    console.log('  完成↓' + i, await cdp.evalJS(c, st));
  }
  for (let i = 1; i <= 6; i++) {
    await cdp.key(c, 'ArrowUp'); await cdp.sleep(70);
    console.log('  ↑' + i, await cdp.evalJS(c, st));
  }
  b.proc.kill();
})();
