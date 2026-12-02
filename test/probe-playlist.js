const cdp = require('./cdp');
const BASE = 'http://127.0.0.1:8787';
const OUT = __dirname + '/../out/view/';
(async () => {
  const b = cdp.launch(BASE + '/index.html', { width: 1920, height: 1080 });
  const c = await cdp.connect();
  await cdp.sleep(7000);
  // 顶部是否多出「播放列表」
  console.log('top =>', await cdp.evalJS(c, `JSON.stringify([...document.querySelectorAll('#top .pill.right .tab')].map(t=>t.textContent.trim()))`));
  // 打开播放列表
  await cdp.evalJS(c, `document.getElementById('tab-plist').click()`);
  await cdp.sleep(2500);
  console.log('sheet =>', await cdp.evalJS(c, `JSON.stringify({on: document.getElementById('pl').classList.contains('on'), level: document.getElementById('pl').className, rows: document.querySelectorAll('#pl-list .plrow').length, note: document.getElementById('pl-note').textContent})`));
  await cdp.shot(c, OUT + 'pl-sheet.png');
  // 选第 5 个（pop）→ 进二级
  await cdp.key(c, 'ArrowDown'); await cdp.sleep(200);
  await cdp.key(c, 'ArrowDown'); await cdp.sleep(200);
  await cdp.key(c, 'ArrowDown'); await cdp.sleep(200);
  await cdp.key(c, 'ArrowDown'); await cdp.sleep(300);
  console.log('focus row =>', await cdp.evalJS(c, `(document.querySelector('#pl-list .plrow.focus')||{}).textContent`));
  await cdp.key(c, 'Enter');
  await cdp.sleep(3000);
  console.log('view =>', await cdp.evalJS(c, `JSON.stringify({cls: document.getElementById('pl').className, cap: document.getElementById('pl-cap').textContent, cards: document.querySelectorAll('#pl-row .pl-card').length})`));
  await cdp.shot(c, OUT + 'pl-tracks.png');
  // 右移一张看焦点
  await cdp.key(c, 'ArrowRight'); await cdp.sleep(600);
  await cdp.shot(c, OUT + 'pl-tracks-focus.png');
  // 播放
  await cdp.key(c, 'Enter');
  await cdp.sleep(4000);
  console.log('player =>', await cdp.evalJS(c, `JSON.stringify({on: document.getElementById('player').classList.contains('on'), name: document.getElementById('p-name').textContent, paused: document.querySelector('audio').paused})`));
  await cdp.shot(c, OUT + 'pl-playing.png');
  // 返回，应回到歌单里的歌
  await cdp.key(c, 'Escape');
  await cdp.sleep(1200);
  console.log('back =>', await cdp.evalJS(c, `JSON.stringify({player: document.getElementById('player').classList.contains('on'), pl: document.getElementById('pl').classList.contains('on'), cls: document.getElementById('pl').className})`));
  // 再返回一级 → 歌单目录
  await cdp.key(c, 'Escape');
  await cdp.sleep(600);
  console.log('back2 =>', await cdp.evalJS(c, `JSON.stringify({pl: document.getElementById('pl').classList.contains('on'), cls: document.getElementById('pl').className})`));
  // 再返回 → 关闭
  await cdp.key(c, 'Escape');
  await cdp.sleep(600);
  console.log('closed =>', await cdp.evalJS(c, `document.getElementById('pl').classList.contains('on')`));
  // 资料库左栏
  await cdp.evalJS(c, `document.querySelectorAll('#tabs .tab')[1].click()`);
  await cdp.sleep(2500);
  console.log('lib cats =>', await cdp.evalJS(c, `JSON.stringify([...document.querySelectorAll('#l-cats .lcat')].map(e=>e.textContent))`));
  await cdp.shot(c, OUT + 'lib-no-pl.png');
  b.proc.kill();
})();
