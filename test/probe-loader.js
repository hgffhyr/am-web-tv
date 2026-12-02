const cdp = require('./cdp');
const BASE = process.env.BASE || 'http://127.0.0.1:8787';
(async () => {
  const b = cdp.launch(BASE + '/home.html', { width: 1600, height: 900 });
  const c = await cdp.connect();
  await cdp.sleep(2500);
  console.log('loader?', await cdp.evalJS(c, `typeof ViewLoader`));
  console.log('manifest', await cdp.evalJS(c, `ViewLoader.manifest().then(m => JSON.stringify(m)).catch(e => 'ERR ' + e.message)`));
  console.log('openView', await cdp.evalJS(c, `openView('network','网络').then(r => 'ok:' + r).catch(e => 'ERR ' + e.message)`));
  await cdp.sleep(1500);
  console.log('state', await cdp.evalJS(c, `JSON.stringify({
    view: document.getElementById('view').getAttribute('data-v'),
    rail: document.querySelectorAll('#view .railItem').length,
    views: Object.keys(window.VIEWS || {}),
    hint: (document.getElementById('hint') || {}).textContent
  })`));
  await cdp.shot(c, __dirname + '/../out/view/probe-loader.png');
  b.proc.kill();
})();
