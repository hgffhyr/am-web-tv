const cdp = require("./cdp");
const st = `(() => {
  var inner = document.getElementById('inner');
  var all = [...document.querySelectorAll('#tabs .tab')].concat([...document.querySelectorAll('#top .pill.right .tab')]);
  var f = document.querySelector('.focus');
  var first = document.querySelector('#inner .shelf .shelf-head');
  return { tab: all.indexOf(f), txt: f ? f.textContent.trim().slice(0,8) : '',
    ty: inner.style.transform, tx: [...document.querySelectorAll('#inner .row')].map(r=>r.style.transform).filter(Boolean).slice(0,3),
    headY: first ? Math.round(first.getBoundingClientRect().top) : -1,
    scrollerTop: Math.round(document.getElementById('scroller').scrollTop || 0) };
})()`;
(async () => {
  cdp.launch("http://127.0.0.1:8787/music", { width: 1920, height: 1080 });
  const c = await cdp.connect();
  await cdp.sleep(6500);
  for (var i = 0; i < 10; i++) { await cdp.key(c, "ArrowDown"); await cdp.sleep(110); }
  for (var i = 0; i < 4; i++) { await cdp.key(c, "ArrowRight"); await cdp.sleep(110); }
  console.log("按下前:", JSON.stringify(await cdp.evalJS(c, st)));
  await cdp.key(c, "Escape"); await cdp.sleep(600);
  console.log("Esc后:", JSON.stringify(await cdp.evalJS(c, st)));
  await cdp.shot(c, "C:/Users/24368/Doubao/chats/2026-12-02/new-chat-1/am-web-tv/out/view/esc-reset.png");
  process.exit(0);
})().catch(e => { console.error(e.message); process.exit(1); });
