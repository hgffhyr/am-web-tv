const cdp = require('./cdp');
const BASE = process.env.BASE || 'http://127.0.0.1:8787';
(async () => {
  const b = cdp.launch(BASE + '/home.html', { width: 1920, height: 1080 });
  const c = await cdp.connect();
  await cdp.sleep(4200);
  const info = await cdp.evalJS(c, `(() => {
    const plate = document.getElementById('plate');
    const pr = plate.getBoundingClientRect();
    const cs = getComputedStyle(plate);
    const all = [...document.querySelectorAll('.tile.focused')].map(t => {
      const r = t.getBoundingClientRect();
      return { name: t.dataset.name, inPlate: plate.contains(t),
        top: Math.round(r.top), bottom: Math.round(r.bottom), left: Math.round(r.left), w: Math.round(r.width), h: Math.round(r.height) };
    });
    const grid = document.getElementById('grid');
    const gw = document.getElementById('gridWrap');
    return JSON.stringify({
      plate: { top: Math.round(pr.top), bottom: Math.round(pr.bottom), left: Math.round(pr.left), right: Math.round(pr.right), overflow: cs.overflow, pad: cs.padding },
      gridVisible: getComputedStyle(gw).display + '/' + getComputedStyle(gw).opacity + '/' + gw.getBoundingClientRect().height,
      gridRect: (()=>{const r=grid.getBoundingClientRect();return {top:Math.round(r.top),h:Math.round(r.height)};})(),
      focused: all
    });
  })()`);
  console.log(info);
  b.proc.kill();
})();
