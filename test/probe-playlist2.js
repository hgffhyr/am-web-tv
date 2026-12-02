const cdp = require('./cdp');
const BASE = 'http://127.0.0.1:8787';
const OUT = __dirname + '/../out/view/';
(async () => {
  const b = cdp.launch(BASE + '/index.html', { width: 1920, height: 1080 });
  const c = await cdp.connect();
  await cdp.sleep(7000);
  await cdp.evalJS(c, `document.getElementById('tab-plist').click()`);
  await cdp.sleep(2500);
  console.log('rows =', await cdp.evalJS(c, `JSON.stringify([...document.querySelectorAll('#pl-list .plrow')].map(e=>e.innerText.split(String.fromCharCode(10)).join(' | ')))`));
  await cdp.shot(c, OUT + 'pl-sheet.png');
  for (let i=0;i<4;i++){ await cdp.key(c,'ArrowDown'); await cdp.sleep(180); }
  await cdp.key(c,'Enter'); await cdp.sleep(3000);
  await cdp.shot(c, OUT + 'pl-tracks.png');
  await cdp.key(c,'ArrowRight'); await cdp.sleep(700);
  await cdp.key(c,'Enter'); await cdp.sleep(4000);
  console.log('playing =>', await cdp.evalJS(c, `JSON.stringify({name: document.getElementById('p-name').textContent, paused: document.querySelector('audio').paused})`));
  await cdp.shot(c, OUT + 'pl-playing.png');
  await cdp.key(c,'Escape'); await cdp.sleep(400);
  await cdp.key(c,'Escape'); await cdp.sleep(1200);
  console.log('back1 =>', await cdp.evalJS(c, `JSON.stringify({player: document.getElementById('player').classList.contains('on'), cls: document.getElementById('pl').className, cap: document.getElementById('pl-cap').textContent})`));
  await cdp.key(c,'Escape'); await cdp.sleep(800);
  console.log('back2 =>', await cdp.evalJS(c, `document.getElementById('pl').className`));
  await cdp.key(c,'Escape'); await cdp.sleep(800);
  console.log('back3 =>', await cdp.evalJS(c, `document.getElementById('pl').classList.contains('on')`));
  b.proc.kill();
})();