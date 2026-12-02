const cdp = require('./cdp');
const BASE = process.env.BASE || 'http://127.0.0.1:8787';
const OUT = __dirname + '/../out/view/';
(async () => {
  const b = cdp.launch(BASE + '/home.html?open=network', { width: 1600, height: 900 });
  const c = await cdp.connect();
  await cdp.sleep(1500);
  await cdp.shot(c, OUT + 'nw-scanning.png');          // 扫描中：置顶 + 转圈行
  await cdp.sleep(6000);
  // 左栏 → 蓝牙
  await cdp.key(c, 'ArrowLeft'); await cdp.sleep(300);
  await cdp.key(c, 'ArrowDown'); await cdp.sleep(200);
  await cdp.key(c, 'ArrowRight'); await cdp.sleep(1800);
  await cdp.shot(c, OUT + 'nw-bt.png');
  console.log('bt', await cdp.evalJS(c, `(() => {
    const l=document.querySelector('#view #list');
    return JSON.stringify({sec:(document.querySelector('#view .railItem.on')||{}).textContent.trim(),
      cards:[...l.querySelectorAll('.card')].map(c=>(c.className||'')+':' +(c.querySelector('.nm')||{}).textContent)});
  })()`));
  b.proc.kill();
})();
