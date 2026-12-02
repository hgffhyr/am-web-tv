const cdp = require('./cdp');
const BASE = process.env.BASE || 'http://127.0.0.1:8787';
const OUT = __dirname + '/../out/view/';
const S = `(() => {
  var l = document.getElementById('library');
  return JSON.stringify({
    lib: l ? l.className : 'none',
    cat: (document.querySelector('#l-cats .lcat.on')||{}).textContent || '',
    title: (document.getElementById('l-title')||{}).textContent || '',
    note: (document.getElementById('l-note')||{}).textContent || '',
    cards: document.querySelectorAll('#l-content .lcard').length,
    rows: document.querySelectorAll('#l-content .lrow').length,
    empty: (document.querySelector('#l-content .lempty')||{}).textContent || '',
    qrow: (document.querySelector('#l-content .lrow.qrow .t')||{}).textContent || '',
    qsub: (document.querySelector('#l-content .lrow.qrow .s')||{}).textContent || '',
    qhead: (document.getElementById('q-head')||{}).textContent || '',
    player: (document.getElementById('player')||{}).className || '',
    src: (document.getElementById('p-src')||{}).textContent || ''
  });
})()`;
const click = (sel, i) => `(() => { var e=document.querySelectorAll('${sel}')[${i}]; if(!e) return 'no-el'; e.dispatchEvent(new MouseEvent('click',{bubbles:true})); return 'ok'; })()`;
(async () => {
  const b = cdp.launch(BASE + '/music', { width: 1600, height: 900 });
  const c = await cdp.connect();
  await cdp.sleep(3500);
  console.log('0 打开资料库', await cdp.evalJS(c, click('#tabs .tab', 2)));
  await cdp.sleep(2500);
  console.log('1 播放列表 ', await cdp.evalJS(c, S));
  await cdp.shot(c, OUT + 'lib-playlists.png');

  const cats = [['专辑', 1, 'lib-albums.png'], ['艺人', 2, 'lib-artists.png'], ['歌曲', 3, 'lib-songs.png'], ['最近喜欢', 4, 'lib-recent.png']];
  for (const [name, i, file] of cats) {
    await cdp.evalJS(c, click('#l-cats .lcat', i));
    await cdp.sleep(800);
    console.log('  ' + name, await cdp.evalJS(c, S));
    await cdp.shot(c, OUT + file);
  }

  // 点第 1 个歌单播放，看队列来源
  await cdp.evalJS(c, click('#l-cats .lcat', 0));
  await cdp.sleep(600);
  await cdp.evalJS(c, click('#l-content .lrow', 2));
  await cdp.sleep(2500);
  console.log('2 播歌单   ', await cdp.evalJS(c, S));
  await cdp.shot(c, OUT + 'lib-playing.png');
  b.proc.kill();
})();
