const cdp = require('./cdp');
const BASE = process.env.BASE || 'http://127.0.0.1:8787';
const OUT = __dirname + '/../out/view/';
(async () => {
  const b = cdp.launch(BASE + '/index.html', { width: 1920, height: 1080 });
  const c = await cdp.connect();
  await cdp.sleep(7000);
  // 点第一张卡片 → 若进详情再点「播放」
  await cdp.evalJS(c, `(function(){
    var card = document.querySelector('#inner .card') || document.querySelector('.card');
    card.dispatchEvent(new MouseEvent('click', {bubbles:true}));
    return card.className;
  })()`);
  await cdp.sleep(2000);
  const st1 = await cdp.evalJS(c, `JSON.stringify({detail: document.getElementById('detail').classList.contains('on'), player: document.getElementById('player').classList.contains('on')})`);
  console.log('after click =>', st1);
  if (JSON.parse(st1).detail) {
    await cdp.evalJS(c, `document.querySelector('#d-acts .btn.primary').click()`);
    await cdp.sleep(1500);
    const st2 = await cdp.evalJS(c, `JSON.stringify({p: document.getElementById('player').classList.contains('on')})`);
    if (!JSON.parse(st2).p) {
      await cdp.evalJS(c, `document.querySelector('#d-tracks .tr').click()`);
      await cdp.sleep(1500);
    }
  }
  await cdp.sleep(6000);
  console.log('saved =>', String(await cdp.evalJS(c, `localStorage.getItem('amLastTrack')`)).slice(0, 300));

  // 模拟下次进界面
  await cdp.evalJS(c, `location.reload()`);
  await cdp.sleep(9000);
  console.log('after reload =>', await cdp.evalJS(c, `JSON.stringify({
    label: document.getElementById('tab-playing').textContent,
    name: document.getElementById('p-name').textContent,
    t0: document.getElementById('p-t0').textContent })`));
  await cdp.shot(c, OUT + 'resume-grid.png');
  await cdp.evalJS(c, `document.getElementById('tab-playing').click()`);
  await cdp.sleep(2500);
  console.log('player =>', await cdp.evalJS(c, `JSON.stringify({
    on: document.getElementById('player').classList.contains('on'),
    name: document.getElementById('p-name').textContent,
    paused: document.querySelector("audio").paused, hasSrc: !!document.querySelector("audio").src, t0: document.getElementById('p-t0').textContent })`));
  await cdp.shot(c, OUT + 'resume-player.png');
  await cdp.key(c, ' ');
  await cdp.sleep(3500);
  console.log('playing =>', await cdp.evalJS(c, `JSON.stringify({paused: document.querySelector("audio").paused, t: Math.round(document.querySelector("audio").currentTime*10)/10, label: document.getElementById('tab-playing').textContent})`));
  await cdp.shot(c, OUT + 'resume-playing.png');
  b.proc.kill();
})();
