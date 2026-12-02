const cdp = require('./cdp');
const BASE = 'http://127.0.0.1:8787';
const OUT = __dirname + '/../out/view/';
(async () => {
  const b = cdp.launch(BASE + '/index.html', { width: 1920, height: 1080 });
  const c = await cdp.connect();
  await cdp.sleep(7000);
  await cdp.evalJS(c, `document.getElementById('tab-plist').click()`);
  await cdp.sleep(2200);
  console.log('pl rows =', await cdp.evalJS(c, `JSON.stringify([...document.querySelectorAll('#pl-list .plrow .s')].map(e=>e.textContent))`));
  // 从播放列表直接切到资料库，pl 应收起
  await cdp.evalJS(c, `document.querySelectorAll('#tabs .tab')[1].click()`);
  await cdp.sleep(2500);
  console.log('=>', await cdp.evalJS(c, `JSON.stringify({pl: document.getElementById('pl').classList.contains('on'), lib: document.getElementById('library').classList.contains('on'), cats: [...document.querySelectorAll('#l-cats .lcat')].map(e=>e.textContent)})`));
  await cdp.shot(c, OUT + 'lib-no-pl.png');
  b.proc.kill();
})();