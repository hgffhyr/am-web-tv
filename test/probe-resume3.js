const cdp = require('./cdp');
const BASE = 'http://127.0.0.1:8787';
const OUT = __dirname + '/../out/view/';
(async () => {
  const b = cdp.launch(BASE + '/index.html', { width: 1920, height: 1080 });
  const c = await cdp.connect();
  await cdp.sleep(7000);
  // 播一首
  await cdp.evalJS(c, `document.querySelector('#inner .card').dispatchEvent(new MouseEvent('click',{bubbles:true}))`);
  await cdp.sleep(1800);
  await cdp.evalJS(c, `document.querySelector('#d-acts .btn.primary').click()`);
  await cdp.sleep(6000);
  console.log('playing now =>', await cdp.evalJS(c, `JSON.stringify({name: document.getElementById('p-name').textContent, paused: document.querySelector('audio').paused, t: Math.round(document.querySelector('audio').currentTime*10)/10})`));
  // 下次进界面
  await cdp.evalJS(c, `location.reload()`);
  await cdp.sleep(9000);
  console.log('reloaded =>', await cdp.evalJS(c, `JSON.stringify({label: document.getElementById('tab-playing').textContent, name: document.getElementById('p-name').textContent, t0: document.getElementById('p-t0').textContent})`));
  await cdp.shot(c, OUT + 'resume-grid.png');
  await cdp.evalJS(c, `document.getElementById('tab-playing').click()`);
  await cdp.sleep(2600);
  await cdp.shot(c, OUT + 'resume-player.png');
  console.log('player page =>', await cdp.evalJS(c, `JSON.stringify({on: document.getElementById('player').classList.contains('on'), paused: document.querySelector('audio').paused, t0: document.getElementById('p-t0').textContent, hasSrc: !!document.querySelector('audio').src})`));
  // 按播放键继续
  await cdp.evalJS(c, `document.querySelectorAll('#p-ctrl div')[2].click()`);
  await cdp.sleep(4000);
  console.log('after play =>', await cdp.evalJS(c, `JSON.stringify({paused: document.querySelector('audio').paused, t: Math.round(document.querySelector('audio').currentTime*10)/10, label: document.getElementById('tab-playing').textContent, err: document.querySelector('audio').error && document.querySelector('audio').error.code})`));
  await cdp.shot(c, OUT + 'resume-playing.png');
  b.proc.kill();
})();
