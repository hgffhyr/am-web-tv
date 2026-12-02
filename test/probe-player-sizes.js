const cdp = require("./cdp");
(async () => {
  for (const [w, h] of [[1280, 720], [2560, 1440]]) {
    const b = cdp.launch("http://127.0.0.1:8787/music", { width: w, height: h });
    const c = await cdp.connect();
    await cdp.sleep(5500);
    await cdp.key(c, "ArrowDown"); await cdp.sleep(400);
    await cdp.key(c, "Enter"); await cdp.sleep(3000);
    const r = await cdp.evalJS(c, `(() => {
      const g = s => { const e = document.querySelector(s); if (!e) return null; const b = e.getBoundingClientRect();
        return [Math.round(b.x), Math.round(b.y), Math.round(b.width), Math.round(b.height)]; };
      const l = g('#player .left'), y = g('#player .lyrics'), p = g('#player');
      return { win: [innerWidth, innerHeight], player: p, left: l, lyrics: y,
               ratio: y && l ? +(l[2] / y[2]).toFixed(3) : 0,
               overflowX: document.documentElement.scrollWidth > innerWidth };
    })()`);
    console.log(w + "x" + h + ":", JSON.stringify(r));
    process.exit(0);
  }
})().catch(e => { console.error(e.message); process.exit(1); });
