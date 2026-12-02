const cdp = require('./cdp');
const BASE = process.env.BASE || 'http://127.0.0.1:8787';
const OUT = __dirname + '/../out/view/';
(async () => {
  const b = cdp.launch(BASE + '/home.html', { width: 1600, height: 900 });
  const c = await cdp.connect();
  await cdp.sleep(3000);
  await cdp.key(c, 'ArrowUp'); await cdp.sleep(700);
  await cdp.shot(c, OUT + 'cc-glass.png');
  await cdp.key(c, 'Escape'); await cdp.sleep(500);
  await cdp.key(c, 'ArrowUp'); await cdp.sleep(400);
  await cdp.key(c, 'ArrowRight'); await cdp.sleep(120);
  await cdp.key(c, 'Enter'); await cdp.sleep(5500);
  await cdp.shot(c, OUT + 'net-after-module.png');
  console.log('ok');
  b.proc.kill();
})();
