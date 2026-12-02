const cdp = require('./cdp');
const BASE = 'http://127.0.0.1:8787';
const OUT = __dirname + '/../out/view/';
(async () => {
  const b = cdp.launch(BASE + '/index.html', { width: 1920, height: 1080 });
  const c = await cdp.connect();
  await cdp.sleep(7000);
  await cdp.evalJS(c, `document.getElementById('tab-plist').click()`);
  await cdp.sleep(2200);
  await cdp.shot(c, OUT + 'pl-sheet.png');
  for (let i=0;i<4;i++){ await cdp.key(c,'ArrowDown'); await cdp.sleep(160); }
  await cdp.key(c,'Enter'); await cdp.sleep(3000);
  console.log('card0 center =>', await cdp.evalJS(c, `(()=>{const r=document.querySelector('#pl-row .pl-card').getBoundingClientRect();return Math.round(r.left+r.width/2)})()`));
  await cdp.shot(c, OUT + 'pl-tracks.png');
  await cdp.key(c,'ArrowRight'); await cdp.sleep(800);
  await cdp.shot(c, OUT + 'pl-tracks-focus.png');
  b.proc.kill();
})();