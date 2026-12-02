const cdp = require('./cdp');
const fs = require('fs');
const BASE = process.env.BASE || 'http://127.0.0.1:8787';
(async () => {
  const b = cdp.launch(BASE + '/home.html?open=network', { width: 1600, height: 900 });
  const c = await cdp.connect();
  await cdp.sleep(3500);
  const r = await cdp.evalJS(c, `(() => {
      const q = s => document.querySelector(s);
      const R = e => e ? [Math.round(e.getBoundingClientRect().left), Math.round(e.getBoundingClientRect().width)] : null;
      const panel = q('#view .panel'), root = q('#view .viewRoot'), tv = q('#view #tv');
      const pane = q('#view #pane'), list = q('#view #list'), card = q('#view #list .card');
      const cs = e => e ? getComputedStyle(e) : null;
      return JSON.stringify({
        u: getComputedStyle(document.documentElement).getPropertyValue('--u'),
        panel: R(panel), root: R(root), tv: R(tv), pane: R(pane), list: R(list), card: R(card),
        listCs: cs(list) && { display: cs(list).display, alignItems: cs(list).alignItems, width: cs(list).width },
        cardCs: cs(card) && { width: cs(card).width, alignSelf: cs(card).alignSelf, display: cs(card).display },
        paneCs: cs(pane) && { position: cs(pane).position, left: cs(pane).left, right: cs(pane).right, display: cs(pane).display }
      });
    })()`);
  console.log(r);
  const s = await cdp.shot(c, __dirname + '/../out/view/meas4.png');
  console.log('shot', s);
  b.proc.kill();
})();
