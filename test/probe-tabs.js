const cdp = require('./cdp');
const BASE = process.env.BASE || 'http://127.0.0.1:8787';
const OUT = __dirname + '/../out/view/';
(async () => {
  const b = cdp.launch(BASE + '/index.html', { width: 1920, height: 1080 });
  const c = await cdp.connect();
  await cdp.sleep(6000);
  const tabs = await cdp.evalJS(c, `JSON.stringify([...document.querySelectorAll('#tabs .tab')].map(t => t.dataset.tab + ':' + t.textContent.trim()))`);
  console.log('tabs =>', tabs);
  await cdp.shot(c, OUT + 'music-tabs.png');
  // 点资料库（第 2 个 tab）
  await cdp.evalJS(c, `document.querySelectorAll('#tabs .tab')[1].click()`);
  await cdp.sleep(1500);
  const st = await cdp.evalJS(c, `JSON.stringify({lib: document.getElementById('library').classList.contains('on'), tab: document.querySelector('#tabs .tab.on').textContent})`);
  console.log('after click =>', st);
  await cdp.shot(c, OUT + 'music-tabs-lib.png');
  // 返回后回落到现在收听
  await cdp.evalJS(c, `document.querySelectorAll('#tabs .tab')[0].click()`);
  await cdp.sleep(900);
  await cdp.shot(c, OUT + 'music-tabs-home.png');
  b.proc.kill();
})();
