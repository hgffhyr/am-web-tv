/* 性能采样：开控制中心、开视图（首次/缓存）、列表滚动、回桌面
   各阶段的 TaskDuration / ScriptDuration / Layout 差值，都是主线程时间 */
const cdp = require('./cdp');
const BASE = process.env.BASE || 'http://127.0.0.1:8787';

const pick = m => { const o = {}; (m.metrics || []).forEach(x => { o[x.name] = x.value; }); return o; };
const diff = (a, b) => ({
  task: +((b.TaskDuration - a.TaskDuration) * 1000).toFixed(1),
  script: +((b.ScriptDuration - a.ScriptDuration) * 1000).toFixed(1),
  style: +((b.RecalcStyleDuration - a.RecalcStyleDuration) * 1000).toFixed(1),
  layout: +((b.LayoutDuration - a.LayoutDuration) * 1000).toFixed(1)
});

(async () => {
  const b = cdp.launch(BASE + '/home.html', { width: 1600, height: 900 });
  const c = await cdp.connect();
  await c.send('Performance.enable');
  await cdp.sleep(3400);            // 含 idle 里的预热

  const snap = async () => pick(await c.send('Performance.getMetrics'));
  const openNet = async () => {
    await cdp.key(c, 'ArrowUp'); await cdp.sleep(420);
    await cdp.key(c, 'ArrowRight'); await cdp.sleep(150);
    await cdp.key(c, 'Enter'); await cdp.sleep(900);
  };

  let m = await snap();

  await cdp.key(c, 'ArrowUp'); await cdp.sleep(900);
  const m1 = await snap();
  console.log('开控制中心    ', JSON.stringify(diff(m, m1)));
  await cdp.key(c, 'Escape'); await cdp.sleep(600);
  const m2 = await snap();
  console.log('关控制中心    ', JSON.stringify(diff(m1, m2)));

  await openNet();
  await cdp.sleep(4600);            // 等扫描回来
  const m3 = await snap();
  console.log('开网络视图(1) ', JSON.stringify(diff(m2, m3)));

  await cdp.key(c, 'ArrowRight'); await cdp.sleep(400);
  const m3b = await snap();
  for (let i = 0; i < 12; i++) { await cdp.key(c, 'ArrowDown'); await cdp.sleep(90); }
  const m4 = await snap();
  console.log('列表↓12       ', JSON.stringify(diff(m3b, m4)));

  await cdp.key(c, 'Escape'); await cdp.sleep(700);
  const m5 = await snap();
  console.log('回桌面        ', JSON.stringify(diff(m4, m5)));

  await cdp.sleep(400);
  await openNet();
  const m6 = await snap();
  console.log('开网络视图(2) ', JSON.stringify(diff(m5, m6)), '← 模块已缓存');

  // 首屏请求
  const res = await cdp.evalJS(c, `JSON.stringify(performance.getEntriesByType('resource').map(r => ({
    n: r.name.replace(location.origin,''), kb: Math.round((r.transferSize||0)/1024)
  })).filter(r => r.kb > 20))`);
  console.log('重资源        ', res);
  const nav = await cdp.evalJS(c, `JSON.stringify((() => { const n = performance.getEntriesByType('navigation')[0];
    return { dom: Math.round(n.domContentLoadedEventEnd), load: Math.round(n.loadEventEnd) }; })())`);
  console.log('导航          ', nav);
  b.proc.kill();
})();
