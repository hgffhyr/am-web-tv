const cdp = require('./cdp');
const BASE = process.env.BASE || 'http://127.0.0.1:8787';
const V = `(() => (document.getElementById('volVal')||{}).textContent||'')()`;
(async () => {
  const b = cdp.launch(BASE + '/home.html', { width: 1920, height: 1080 });
  const c = await cdp.connect();
  await cdp.sleep(4000);
  await cdp.key(c, 'ArrowUp');            // 开控制中心
  await cdp.sleep(1500);
  console.log('开 CC 后显示', await cdp.evalJS(c, V), '| 系统', (await (await fetch(BASE + '/json/volume')).json()));
  await cdp.key(c, 'ArrowDown');          // 进音量行
  await cdp.sleep(600);
  console.log('进音量行  ', await cdp.evalJS(c, V));
  await cdp.key(c, 'ArrowRight');         // 一次
  await cdp.sleep(1200);
  console.log('按一次→   ', await cdp.evalJS(c, V), '| 系统', (await (await fetch(BASE + '/json/volume')).json()));
  b.proc.kill();
})();
