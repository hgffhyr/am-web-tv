const cdp = require('./cdp');
const BASE = process.env.BASE || 'http://127.0.0.1:8787';
const OUT = __dirname + '/../out/view/';
const S = `(() => {
  var l = document.getElementById('library');
  var box = document.getElementById('l-content');
  var f = document.querySelector('#l-content .focus');
  var fr = f ? f.getBoundingClientRect() : null;
  var br = box ? box.getBoundingClientRect() : null;
  return JSON.stringify({
    lib: l ? l.className : 'none',
    cls: box ? box.className : '',
    cat: (document.querySelector('#l-cats .lcat.on')||{}).textContent || '',
    note: (document.getElementById('l-note')||{}).textContent || '',
    cards: document.querySelectorAll('#l-content .lcard').length,
    rows: document.querySelectorAll('#l-content .lrow').length,
    focusClip: (fr && br) ? [Math.round(fr.left - br.left), Math.round(fr.top - br.top)] : null,
    ty: (document.querySelector('#l-list,#l-grid')||{dataset:{}}).dataset.ty || '0'
  });
})()`;
const click = (sel, i) => `(() => { var e=document.querySelectorAll('${sel}')[${i}]; if(!e) return 'no-el'; e.dispatchEvent(new MouseEvent('click',{bubbles:true})); return 'ok'; })()`;
const key = (k, n) => `(async () => { for (var i=0;i<${n};i++){ document.dispatchEvent(new KeyboardEvent('keydown',{key:'${k}',bubbles:true})); await new Promise(r=>setTimeout(r,60)); } return 'ok'; })()`;
(async () => {
  const b = cdp.launch(BASE + '/music', { width: 1600, height: 900 });
  const c = await cdp.connect();
  await cdp.sleep(3500);
  await cdp.evalJS(c, click('#tabs .tab', 2));
  await cdp.sleep(2500);
  console.log('1 播放列表', await cdp.evalJS(c, S));
  await cdp.shot(c, OUT + 'lib-playlists.png');

  const cats = [['专辑', 1, 'lib-albums.png'], ['歌曲', 2, 'lib-songs.png'], ['最近喜欢', 3, 'lib-recent.png']];
  for (const [name, i, file] of cats) {
    await cdp.evalJS(c, click('#l-cats .lcat', i));
    await cdp.sleep(700);
    console.log('  ' + name, await cdp.evalJS(c, S));
    await cdp.shot(c, OUT + file);
  }

  // 专辑页：焦点回到第一张，看放大后有没有被内容区裁掉
  await cdp.evalJS(c, click('#l-cats .lcat', 1));
  await cdp.sleep(600);
  await cdp.evalJS(c, key('ArrowUp', 6));
  await cdp.evalJS(c, `document.querySelector('#l-cats .lcat').dispatchEvent(new MouseEvent('click',{bubbles:true}))`);
  await cdp.sleep(700);
  console.log('2 首张放大', await cdp.evalJS(c, S));
  await cdp.shot(c, OUT + 'lib-album-focus.png');

  // 歌曲列表滚到底
  await cdp.evalJS(c, click('#l-cats .lcat', 2));
  await cdp.sleep(700);
  await cdp.evalJS(c, key('ArrowDown', 140));
  await cdp.sleep(600);
  console.log('3 列表到底', await cdp.evalJS(c, S));
  await cdp.shot(c, OUT + 'lib-songs-bottom.png');
  b.proc.kill();
})();
