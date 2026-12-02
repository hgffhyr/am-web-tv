const cdp = require('./cdp');
const BASE = 'http://127.0.0.1:8787';
const OUT = __dirname + '/../out/view/';
(async () => {
  const b = cdp.launch(BASE + '/index.html', { width: 1920, height: 1080 });
  const c = await cdp.connect();
  await cdp.sleep(8000);
  console.log('label =>', await cdp.evalJS(c, `document.getElementById('tab-playing').textContent`));
  await cdp.evalJS(c, `document.getElementById('tab-playing').click()`);
  await cdp.sleep(2600);
  console.log('before =>', await cdp.evalJS(c, `JSON.stringify({paused: document.querySelector('audio').paused, hasSrc: !!document.querySelector('audio').src, err: document.querySelector('audio').error && document.querySelector('audio').error.code})`));
  await cdp.evalJS(c, `document.querySelectorAll('#p-ctrl div')[2].click()`);
  await cdp.sleep(3500);
  console.log('after click play =>', await cdp.evalJS(c, `JSON.stringify({paused: document.querySelector('audio').paused, t: Math.round(document.querySelector('audio').currentTime*10)/10, label: document.getElementById('tab-playing').textContent, toast: (document.getElementById('toast')||{}).textContent})`));
  await cdp.shot(c, OUT + 'resume-playing.png');
  b.proc.kill();
})();