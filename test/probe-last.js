/* 播放记录只存一首歌、不存进度：node test/probe-last.js */
const cdp = require("./cdp");
const BASE = process.env.BASE || "http://127.0.0.1:8787";
(async () => {
  const b = cdp.launch(BASE + "/music", { width: 1920, height: 1080 });
  const c = await cdp.connect();
  await cdp.sleep(5500);

  /* 播一首：从歌单里点进去 */
  await cdp.evalJS(c, "document.getElementById('tab-plist').click(); 1");
  await cdp.sleep(2500);
  await cdp.key(c, "Enter"); await cdp.sleep(2600);
  await cdp.key(c, "Enter"); await cdp.sleep(6000);   // 播几秒

  const rec = await cdp.evalJS(c, `(() => {
    const raw = localStorage.getItem('amLastTrack') || '';
    let o = null; try { o = JSON.parse(raw); } catch(e){}
    return { bytes: raw.length, keys: o ? Object.keys(o) : null,
             id: o && o.id, name: o && o.name, hasList: !!(o && o.list), hasPos: !!(o && o.pos),
             t: document.getElementById('au').currentTime };
  })()`);
  console.log("播放几秒后:", JSON.stringify(rec));

  /* 重载 → 只该记得这一首，且从头播 */
  await cdp.evalJS(c, "location.reload(); 1");
  await cdp.sleep(6000);
  const after = await cdp.evalJS(c, `(() => {
    const raw = localStorage.getItem('amLastTrack') || '';
    let o = null; try { o = JSON.parse(raw); } catch(e){}
    return { tab: document.getElementById('tab-playing-lab').textContent,
             pT0: document.getElementById('p-t0').textContent,
             pTitle: (document.querySelector('#p-name') || {}).textContent,
             auSrc: (document.getElementById('au').getAttribute('src') || '').slice(0, 40),
             t: document.getElementById('au').currentTime,
             recName: o && o.name, recBytes: raw.length, hasList: !!(o && o.list), hasPos: !!(o && o.pos) };
  })()`);
  console.log("重载后:", JSON.stringify(after));

  /* 播放列表里应该只剩这一首 */
  await cdp.evalJS(c, "document.getElementById('tab-plist').click(); 1");
  await cdp.sleep(1500);
  const pl = await cdp.evalJS(c, `({ cap: document.getElementById('pl-cap').textContent,
    cards: document.querySelectorAll('#pl-row .pl-card').length })`);
  console.log("播放列表:", JSON.stringify(pl));

  /* 播放页时间应为 0:00 起步 */
  await cdp.evalJS(c, "document.getElementById('au').play(); 1");
  await cdp.sleep(1500);
  const t = await cdp.evalJS(c, "document.getElementById('au').currentTime");
  console.log("点播放后 currentTime:", t, t < 6 ? "✅ 从头播" : "❌ 跳了进度");
  process.exit(0);
})().catch(e => { console.error(e.message); process.exit(1); });
