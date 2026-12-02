/* 「播放列表」直接进当前列表：node test/probe-pl-live.js */
const cdp = require("./cdp");
const BASE = process.env.BASE || "http://127.0.0.1:8787";
(async () => {
  const b = cdp.launch(BASE + "/music", { width: 1920, height: 1080 });
  const c = await cdp.connect();
  await cdp.sleep(5500);

  const st = `(() => {
    const pl = document.getElementById('pl');
    return {
      cls: pl.className,
      cap: document.getElementById('pl-cap').textContent,
      cards: document.querySelectorAll('#pl-row .pl-card').length,
      sheetRows: document.querySelectorAll('#pl-list .plrow').length,
      focus: (document.querySelector('#pl .focus') || {}).innerText,
      playerOn: document.getElementById('player').classList.contains('on')
    };
  })()`;

  /* ① 先走一次歌单目录（还没有播放内容） */
  await cdp.evalJS(c, "document.getElementById('tab-plist').click(); 1");
  await cdp.sleep(2500);
  console.log("① 打开（无播放）:", JSON.stringify(await cdp.evalJS(c, st)));

  /* ② 进第一个歌单、播第一首 */
  await cdp.key(c, "Enter"); await cdp.sleep(3000);
  console.log("② 歌单内页:", JSON.stringify(await cdp.evalJS(c, st)));
  await cdp.key(c, "Enter"); await cdp.sleep(3200);
  console.log("③ 播第一首:", JSON.stringify(await cdp.evalJS(c, st)));

  /* ③ 关掉播放页再开播放列表：应直接是这份列表 */
  for (let i = 0; i < 3; i++) {
    const on = await cdp.evalJS(c, "document.getElementById('player').classList.contains('on')");
    if (!on) break;
    await cdp.key(c, "Escape"); await cdp.sleep(900);
  }
  await cdp.evalJS(c, "document.getElementById('tab-plist').click(); 1");
  await cdp.sleep(1500);
  console.log("④ 再开播放列表:", JSON.stringify(await cdp.evalJS(c, st)));
  await cdp.shot(c, "out/view/pl-live.png");

  /* ④ ←→ 换卡、Enter 播放 */
  await cdp.key(c, "ArrowRight"); await cdp.sleep(400);
  const mv = await cdp.evalJS(c, "document.querySelector('#pl .focus').innerText.replace(/\\n/g,' / ')");
  console.log("⑤ → 下一张:", mv);

  await cdp.key(c, "ArrowDown"); await cdp.sleep(1500);
  console.log("⑥ ↓ 进目录:", JSON.stringify(await cdp.evalJS(c, st)));

  await cdp.key(c, "Escape"); await cdp.sleep(700);
  console.log("⑦ Esc:", JSON.stringify(await cdp.evalJS(c, "document.getElementById('pl').className")));
  process.exit(0);
})().catch(e => { console.error(e.message); process.exit(1); });
