/* 搜索结果（竖排歌曲行）：上下键移动焦点 → Enter 播放 */
const cdp = require("./cdp");
const BASE = process.env.BASE || "http://127.0.0.1:8787";
(async () => {
  const b = cdp.launch(BASE + "/music", { width: 1920, height: 1080 });
  const c = await cdp.connect();
  await cdp.sleep(5000);

  await cdp.evalJS(c, "document.querySelector('.tab.search').click(); 1");
  await cdp.sleep(700);
  await cdp.evalJS(c, "document.getElementById('q').value='屋顶'; document.getElementById('qgo').click(); 1");
  await cdp.sleep(3000);

  const zero = await cdp.evalJS(c, `(() => {
    const f = document.querySelector('.trow.focus');
    return { rows: document.querySelectorAll('.trow').length,
             focus: f ? f.innerText.replace(/\\n/g,' / ') : null,
             ty: document.getElementById('inner').dataset.ty };
  })()`);
  console.log("初始:", JSON.stringify(zero));

  for (let i = 0; i < 3; i++) { await cdp.key(c, "ArrowDown"); await cdp.sleep(350); }
  const moved = await cdp.evalJS(c, `(() => {
    const f = document.querySelector('.trow.focus');
    return { focus: f ? f.innerText.replace(/\\n/g,' / ') : null,
             ty: document.getElementById('inner').dataset.ty };
  })()`);
  console.log("下移三首:", JSON.stringify(moved));

  await cdp.key(c, "Enter");
  await cdp.sleep(3000);
  const play = await cdp.evalJS(c, `(() => {
    const a = document.querySelector('audio');
    const t = document.querySelector('.p-title, #p-title, [data-p-title]');
    return { title: t ? t.innerText : null,
             playing: a ? !a.paused : false,
             src: a ? (a.src || '').slice(0, 70) : null };
  })()`);
  console.log("播放:", JSON.stringify(play));
  await cdp.shot(c, "out/view/search-play.png");
  process.exit(0);
})().catch(e => { console.error(e.message); process.exit(1); });
