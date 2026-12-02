const cdp = require('./cdp');
const BASE = process.env.BASE || 'http://127.0.0.1:8787';
(async () => {
  const b = cdp.launch(BASE + '/home.html', { width: 1920, height: 1080 });
  const c = await cdp.connect();
  await cdp.sleep(4200);
  const info = await cdp.evalJS(c, `(() => {
    const t = document.querySelector('.tile.focused');
    const chain = [];
    let n = t;
    while (n && n !== document.documentElement) {
      const cs = getComputedStyle(n);
      if (cs.overflow !== 'visible' || cs.clipPath !== 'none' || cs.filter !== 'none' || cs.contain !== 'none' || cs.willChange !== 'auto' || cs.transform !== 'none') {
        chain.push({ tag: n.tagName + (n.id ? '#' + n.id : '') + (n.className ? '.' + String(n.className).replace(/ /g, '.') : ''),
          overflow: cs.overflow, clip: cs.clipPath, filter: cs.filter, transform: cs.transform.slice(0, 30) });
      }
      n = n.parentElement;
    }
    const r = t.getBoundingClientRect();
    const pts = [0.5].map(f => {
      const x = r.left + r.width * f, y = r.top + 2;
      const el = document.elementFromPoint(x, y);
      return { x: Math.round(x), y: Math.round(y), hit: el ? el.className + '/' + el.tagName : 'null' };
    });
    return JSON.stringify({ rect: { top: Math.round(r.top), left: Math.round(r.left), h: Math.round(r.height) }, chain, pts }, null, 1);
  })()`);
  console.log(info);
  b.proc.kill();
})();
