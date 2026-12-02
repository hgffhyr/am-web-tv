const cdp = require("./cdp");
const st = `(() => {
  var inner = document.getElementById('inner');
  var f = document.querySelector('#inner .focus');
  return { ty: parseFloat(inner.dataset.ty || '0'), jump: inner.classList.contains('jump'),
    txt: f ? f.textContent.trim().slice(0,10) : 'none', y: f ? Math.round(f.getBoundingClientRect().top) : -1 };
})()`;
(async () => {
  cdp.launch("http://127.0.0.1:8788/music", { width: 1920, height: 1080 });
  const c = await cdp.connect();
  await cdp.sleep(6500);
  var prev = null, seq = [];
  for (var i = 1; i <= 22; i++) {
    await cdp.key(c, "ArrowDown"); await cdp.sleep(160);
    var s = await cdp.evalJS(c, st);
    seq.push(i + ": ty=" + s.ty + " y=" + s.y + " " + (s.jump?"J":"-") + " " + s.txt);
  }
  console.log(seq.join("\n"));
  process.exit(0);
})().catch(e => { console.error(e.message); process.exit(1); });
