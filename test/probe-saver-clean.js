/* 锁屏只剩壁纸：node test/probe-saver-clean.js */
const cdp = require("./cdp");
const BASE = process.env.BASE || "http://127.0.0.1:8787";
(async () => {
  const b = cdp.launch(BASE + "/home.html", { width: 1920, height: 1080 });
  const c = await cdp.connect();
  await cdp.sleep(4500);

  await cdp.evalJS(c, "openSaver(); 1");
  await cdp.sleep(1600);

  const info = await cdp.evalJS(c, `(() => {
    const s = document.getElementById('saver');
    const bg = s.querySelector('.sBg');
    const img = document.getElementById('sPhoto');
    const vid = document.getElementById('sVideo');
    const r = el => { const b = el.getBoundingClientRect();
      return [Math.round(b.x), Math.round(b.y), Math.round(b.width), Math.round(b.height)]; };
    const cs = getComputedStyle(bg);
    return {
      saver: r(s), win: [innerWidth, innerHeight],
      bg: r(bg),
      photo: { shown: img.classList.contains('show'), src: (img.getAttribute('src')||'').slice(-28),
               nat: img.naturalWidth + 'x' + img.naturalHeight, fit: getComputedStyle(img).objectFit },
      video: { shown: vid.classList.contains('show'), src: (vid.currentSrc||'').slice(-30) },
      objs: getComputedStyle(img).objectFit,
      texts: s.innerText.trim(),
      kids: Array.from(s.children).map(e => e.className || e.id),
      vig: !!s.querySelector('.sVig'), clock: !!s.querySelector('.sClock'),
      persOpts: PERS_ROWS.find(r => r.key === 'saverSource').opts
    };
  })()`);
  console.log(JSON.stringify(info, null, 1));
  await cdp.shot(c, "out/view/saver-wall-only.png");

  /* 关掉再看是否正常回主界面 */
  await cdp.key(c, "Enter");
  await cdp.sleep(1200);
  const back = await cdp.evalJS(c, `({ saverOpen: saverOpen, open: document.getElementById('saver').classList.contains('open') })`);
  console.log("唤醒后:", JSON.stringify(back));
  b.proc.kill();
})().catch(e => { console.error(e.message); process.exit(1); });
