const cdp = require("./cdp");
(async () => {
  cdp.launch("http://127.0.0.1:8787/music?view=detail", { width: 1920, height: 1080 });
  const c = await cdp.connect();
  await cdp.sleep(7000);
  for (var i = 0; i < 13; i++) { await cdp.key(c, "ArrowDown"); await cdp.sleep(120); }
  await cdp.sleep(300);
  await cdp.shot(c, "C:/Users/24368/Doubao/chats/2026-12-02/new-chat-1/am-web-tv/out/view/detail-smooth.png");
  process.exit(0);
})().catch(e => { console.error(e.message); process.exit(1); });
