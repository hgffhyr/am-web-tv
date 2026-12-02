const cdp = require('./cdp');
const BASE = process.env.BASE || 'http://127.0.0.1:8787';
const OUT = __dirname + '/../out/view/';
const S = `(() => JSON.stringify({
  ccOpen: document.getElementById('cc').classList.contains('open'),
  btns: [...document.querySelectorAll('#cc .ccBtn span')].map(e=>e.textContent),
  sliders: [...document.querySelectorAll('#cc .ccSlider')].map(e=>e.dataset.act),
  vol: (document.getElementById('volVal')||{}).textContent || '',
  barW: (document.getElementById('volBar')||{}).style.width || '',
  names: [...document.querySelectorAll('.tile .name')].map(e=>e.textContent)
}))()`;
(async () => {
  const b = cdp.launch(BASE + '/home.html', { width: 1920, height: 1080 });
  const c = await cdp.connect();
  await cdp.sleep(4000);
  console.log('首页   ', await cdp.evalJS(c, S));
  await cdp.shot(c, OUT + 'home-new.png');
  await cdp.key(c, 'ArrowUp');
  await cdp.sleep(1200);
  console.log('控制中心', await cdp.evalJS(c, S));
  await cdp.shot(c, OUT + 'cc-new.png');

  // 音量：↓ 到滑块，按几次 →
  await cdp.key(c, 'ArrowDown');
  await cdp.sleep(400);
  await cdp.key(c, 'ArrowRight');
  await cdp.sleep(900);
  console.log('加音量后', await cdp.evalJS(c, S));
  const api = await (await fetch(BASE + '/json/volume')).json();
  console.log('系统音量', api);
  await cdp.shot(c, OUT + 'cc-new-vol.png');
  b.proc.kill();
})();
