const cdp = require("./cdp");
const BASE = "http://127.0.0.1:8787";
const pick = `(sel) => { var all = [...document.querySelectorAll(sel)]; var i = all.findIndex(t => t.classList.contains('focus')); var e = all[i]; if (!e) return null; var cs = getComputedStyle(e); var r = e.getBoundingClientRect();
  return { i, t: e.textContent.trim(), bg: cs.backgroundColor, c: cs.color, tf: cs.transform, h: Math.round(r.height), w: Math.round(r.width), br: cs.borderRadius }; }`;
(async () => {
  cdp.launch(BASE + "/music", { width: 1920, height: 1080 });
  const c = await cdp.connect();
  await cdp.sleep(6000);
  await cdp.key(c, "ArrowDown"); await cdp.sleep(500);
  await cdp.key(c, "ArrowUp"); await cdp.sleep(800);
  console.log("主页 播放列表:", JSON.stringify(await cdp.evalJS(c, `(${pick})('#top .pill.right .tab')`)));
  await cdp.shot(c, "C:/Users/24368/Doubao/chats/2026-12-02/new-chat-1/am-web-tv/out/view/plist-focus-v34.png");
  // 打开搜索再返回，看搜索 tab 那颗
  await cdp.key(c, "Enter"); await cdp.sleep(400);
  await cdp.key(c, "Escape"); await cdp.sleep(300);
  console.log("mode:", await cdp.evalJS(c, "document.body.dataset.mode || ''"));
  process.exit(0);
})().catch(e => { console.error(e.message); process.exit(1); });
