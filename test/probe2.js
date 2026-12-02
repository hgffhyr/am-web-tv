const cdp = require('./cdp');
const BASE = process.env.BASE || 'http://127.0.0.1:8787';
(async () => {
  const b = cdp.launch(BASE + '/home.html?open=network', { width: 1600, height: 900 });
  const c = await cdp.connect();
  await cdp.sleep(3000);
  const errs = await cdp.evalJS(c, `(() => {
    const v = document.getElementById('view');
    return JSON.stringify({
      view: v.className + '/' + v.getAttribute('data-v'),
      root: v.querySelector('.viewRoot') ? v.querySelector('.viewRoot').innerHTML.slice(0, 120) : null,
      views: Object.keys(window.VIEWS || {}),
      loader: typeof window.ViewLoader,
      wall: getComputedStyle(document.documentElement).getPropertyValue('--wall').trim().slice(0, 50),
      tiles: document.querySelectorAll('.tile').length,
      hint: (document.getElementById('hint')||{}).textContent
    });
  })()`);
  console.log('state', errs);
  const err = await cdp.evalJS(c, `(() => { try { throw new Error('x'); } catch(e) { return e.stack ? 'stackok' : 'no'; } })()`);
  b.proc.kill();
})();
