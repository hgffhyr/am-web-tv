/* 视图观感检查：扫描完成后 → 进列表，连续 ↓ 走到底，看选中卡片有没有越界/被裁/乱跳 */
const cdp = require('./cdp');
const BASE = process.env.BASE || 'http://127.0.0.1:8787';
const OUT = __dirname + '/../out/view/';
(async () => {
  const b = cdp.launch(BASE + '/home.html?open=network', { width: 1600, height: 900 });
  const c = await cdp.connect();
  await cdp.sleep(9000);
  const geo = async (tag) => {
    const r = await cdp.evalJS(c, `(() => {
      const list = document.querySelector('#view #list');
      const f = list.querySelector('.card.focused');
      const lb = list.getBoundingClientRect();
      const fb = f && f.getBoundingClientRect();
      return JSON.stringify({ n: list.children.length,
        listTop: Math.round(lb.top), listBottom: Math.round(lb.bottom),
        focused: fb ? [Math.round(fb.left), Math.round(fb.top), Math.round(fb.right), Math.round(fb.bottom)] : null,
        clipped: fb ? (fb.top < lb.top - 1 || fb.bottom > lb.bottom + 1 || fb.left < lb.left - 1 || fb.right > lb.right + 1) : null,
        st: Math.round(list.scrollTop), sh: Math.round(list.scrollHeight), ch: Math.round(list.clientHeight) });
    })()`);
    console.log(tag, r);
  };
  await cdp.key(c, 'ArrowRight');
  await cdp.sleep(900);
  await geo('进列表');
  await cdp.shot(c, OUT + 'm5-1-list.png');
  const soft = [];
  for (let i = 0; i < 14; i++) {
    await cdp.key(c, 'ArrowDown');
    await cdp.sleep(120);
    const r = await cdp.evalJS(c, `(() => {
      const list = document.querySelector('#view #list');
      const f = list.querySelector('.card.focused');
      const lb = list.getBoundingClientRect(), fb = f && f.getBoundingClientRect();
      return JSON.stringify({ st: Math.round(list.scrollTop),
        bad: fb ? (fb.top < lb.top - 1 || fb.bottom > lb.bottom + 1) : null,
        top: fb ? Math.round(fb.top) : null });
    })()`);
    soft.push(r);
  }
  console.log('逐步↓：'); soft.forEach((s, i) => console.log('  ' + (i + 1), s));
  await geo('到底');
  await cdp.shot(c, OUT + 'm5-2-bottom.png');
  for (let i = 0; i < 14; i++) { await cdp.key(c, 'ArrowUp'); await cdp.sleep(80); }
  await geo('回顶');
  await cdp.shot(c, OUT + 'm5-3-top.png');
  b.proc.kill();
})();
