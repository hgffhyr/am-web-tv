const cdp = require('./cdp');
const BASE = process.env.BASE || 'http://127.0.0.1:8787';
const OUT = __dirname + '/../out/view/';
(async () => {
  const b = cdp.launch(BASE + '/home.html', { width: 1920, height: 1080 });
  const c = await cdp.connect();
  await cdp.sleep(4000);
  // 打开控制中心，立刻连拍 6 帧
  await cdp.key(c, 'ArrowUp');
  for (let i = 0; i < 6; i++) { await cdp.shot(c, OUT + 'flash-open-' + i + '.png'); }
  await cdp.sleep(600);
  await cdp.shot(c, OUT + 'flash-open-end.png');
  // 关闭再连拍
  await cdp.key(c, 'Escape');
  for (let i = 0; i < 4; i++) { await cdp.shot(c, OUT + 'flash-close-' + i + '.png'); }
  b.proc.kill();
})();
