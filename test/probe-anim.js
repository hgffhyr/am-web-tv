const cdp = require("./cdp");
const st = `(() => {
  var box = document.getElementById('d-tracks');
  var f = document.querySelector('#d-tracks .tr.focus');
  var b = box.getBoundingClientRect();
  var r = f ? f.getBoundingClientRect() : null;
  return { st: Math.round(box.scrollTop), fy: r ? Math.round(r.top) : -1, fbot: r ? Math.round(r.bottom) : -1,
    bbot: Math.round(b.bottom), bg: f ? getComputedStyle(f).backgroundColor : '', inside: r ? (r.top >= b.top - 1 && r.bottom <= b.bottom + 1) : false };
})()`;
(async () => {
  cdp.launch("http://127.0.0.1:8787/music?view=detail", { width: 1920, height: 1080 });
  const c = await cdp.connect();
  await cdp.sleep(7000);
  for (var i = 0; i < 9; i++) { await cdp.key(c, "ArrowDown"); await cdp.sleep(90); }
  console.log("前:", JSON.stringify(await cdp.evalJS(c, st)));
  await cdp.key(c, "ArrowDown");
  for (const d of [0, 30, 60, 100, 180, 260]) { if (d) await cdp.sleep(d); console.log("+" + d + "ms:", JSON.stringify(await cdp.evalJS(c, st))); }
  process.exit(0);
})().catch(e => { console.error(e.message); process.exit(1); });
