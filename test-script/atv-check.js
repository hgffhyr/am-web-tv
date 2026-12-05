/**
 * Apple TV 页面自测（CDP）
 * 用法：
 *   1) 起一个带调试口的 Edge/WebView2：
 *      msedge --headless=new --remote-debugging-port=9333 --user-data-dir=%TEMP%\atv-cdp about:blank
 *   2) node test-script/atv-check.js http://127.0.0.1:8787/appletv.html
 * 做的事：导航 → 读取首屏结构 → 发方向键 → 打开详情 → 进播放器 → 快进/暂停 → 截图
 */
const fs = require("fs");
const path = require("path");

const CDP = process.env.CDP || "http://127.0.0.1:9333";
const URL_ = process.argv[2] || "http://127.0.0.1:8787/appletv.html";
const SHOT_DIR = path.join(__dirname, "shots");

let ws, seq = 0;
const pending = new Map();

function rpc(method, params) {
  return new Promise((resolve, reject) => {
    const id = ++seq;
    pending.set(id, { resolve, reject });
    ws.send(JSON.stringify({ id, method, params: params || {} }));
  });
}

async function sleep(ms) { return new Promise((r) => setTimeout(r, ms)); }

async function evalJS(expr) {
  const r = await rpc("Runtime.evaluate", { expression: expr, returnByValue: true, awaitPromise: true });
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.text + " " + (r.exceptionDetails.exception || {}).description);
  return r.result.value;
}

const VK = { ArrowUp: 38, ArrowDown: 40, ArrowLeft: 37, ArrowRight: 39, Enter: 13, Escape: 27 };
async function key(name, times = 1) {
  for (let i = 0; i < times; i++) {
    await rpc("Input.dispatchKeyEvent", { type: "keyDown", key: name, windowsVirtualKeyCode: VK[name], nativeVirtualKeyCode: VK[name] });
    await rpc("Input.dispatchKeyEvent", { type: "keyUp", key: name, windowsVirtualKeyCode: VK[name], nativeVirtualKeyCode: VK[name] });
    await sleep(140);
  }
}

async function shot(name) {
  const r = await rpc("Page.captureScreenshot", { format: "png" });
  fs.mkdirSync(SHOT_DIR, { recursive: true });
  fs.writeFileSync(path.join(SHOT_DIR, name + ".png"), Buffer.from(r.data, "base64"));
}

const results = [];
function ok(name, cond, extra) {
  results.push({ name, pass: !!cond, extra });
  console.log((cond ? "PASS " : "FAIL ") + name + (extra != null ? "  " + JSON.stringify(extra) : ""));
}

(async () => {
  const list = await fetch(CDP + "/json/list").then((r) => r.json());
  const page = list.find((t) => t.type === "page");
  ws = new WebSocket(page.webSocketDebuggerUrl);
  const errors = [];
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
  ws.onmessage = (ev) => {
    const m = JSON.parse(ev.data);
    if (m.id && pending.has(m.id)) {
      const p = pending.get(m.id); pending.delete(m.id);
      m.error ? p.reject(new Error(m.error.message)) : p.resolve(m.result);
    } else if (m.method === "Runtime.exceptionThrown") {
      errors.push(m.params.exceptionDetails.text + " " + (m.params.exceptionDetails.exception || {}).description);
    }
  };

  await rpc("Page.enable");
  await rpc("Runtime.enable");
  await rpc("Emulation.setDeviceMetricsOverride", { width: 1920, height: 1080, deviceScaleFactor: 1, mobile: false });
  await rpc("Page.navigate", { url: URL_ });
  await sleep(1200);
  /* 清掉上一轮的进度/待播，保证每次从干净状态跑 */
  await evalJS(`localStorage.clear()`);
  await rpc("Page.reload");
  await sleep(2200);

  // 1) 首屏
  const home = await evalJS(`({
    cards: document.querySelectorAll('.card').length,
    rails: document.querySelectorAll('.rail').length,
    focus: document.querySelectorAll('.f').length,
    focused: (document.querySelector('.f') || {}).textContent,
    splash: !!document.getElementById('splash'),
    title: (document.getElementById('heroTitle')||{}).textContent
  })`);
  ok("首屏渲染：4 排货架 / 有卡片 / 无启动屏残留", home.rails >= 3 && home.cards > 6 && !home.splash, home);
  ok("首屏有焦点（立即观看 tab）", home.focus === 1 && /立即观看/.test(home.focused || ""));

  // 2) ↓ 到 hero，→ 到“更多信息”
  await key("ArrowDown");
  let st = await evalJS(`({z: document.querySelector('.f') && document.querySelector('.f').textContent, cls: (document.querySelector('.f')||{}).className})`);
  ok("下键落到 hero 按钮", /播放/.test(st.z || ""), st);
  await key("ArrowRight");
  st = await evalJS(`document.querySelector('.f') && document.querySelector('.f').textContent`);
  ok("右键落到“更多信息”", /更多信息/.test(st || ""), st);

  // 2.1) 再 ↓ 进第一排货架
  await key("ArrowDown");
  const rf = await evalJS(`({cls:(document.querySelector('.f')||{}).className, ttl:(document.querySelector('.card.f .ttl')||{}).textContent})`);
  ok("再按 ↓ 落到货架卡片", /card/.test(rf.cls || "") && !!rf.ttl, rf);

  // 2.2) 切到“商店”分区，货架随之变化
  await key("ArrowUp"); await key("ArrowUp");
  await key("ArrowRight"); await key("ArrowRight");
  await key("Enter");
  const tab = await evalJS(`({on:document.querySelector('.tab.on').dataset.tab, rails:document.querySelectorAll('.rail h2').length, first:(document.querySelector('.rail h2')||{}).textContent})`);
  ok("商店分区切换生效", tab.on === "store" && tab.rails >= 1, tab);

  // 2.3) 切回“立即观看”，落到 hero 的“更多信息”
  await key("ArrowUp"); await key("ArrowUp");
  await key("ArrowLeft"); await key("ArrowLeft");
  await key("Enter");
  await key("ArrowUp");
  await key("ArrowRight");

  // 3) 回车开详情
  await key("Enter");
  await sleep(500);
  const dt = await evalJS(`({
    on: document.getElementById('detail').classList.contains('on'),
    eps: document.querySelectorAll('#dEps .ep').length,
    title: document.getElementById('dTitle').textContent
  })`);
  ok("详情层打开且列出 8 集", dt.on && dt.eps === 8, dt);
  await shot("atv-1-detail");

  // 4) ↓ 进剧集 → 回车播放
  await key("ArrowDown");
  await key("Enter");
  await sleep(800);
  const pl = await evalJS(`({
    on: document.getElementById('player').classList.contains('on'),
    zone: ATV.state().zone,
    dur: ATV.state().dur,
    t: ATV.state().t,
    ctl: document.querySelectorAll('#pCtl .k').length
  })`);
  ok("播放器打开（控件 6 个）", pl.on && pl.zone === "player" && pl.ctl === 6, pl);
  await shot("atv-2-player");

  // 5) 暂停 + 快进
  await key("Enter");            // 焦点初始在「暂停」
  const p1 = await evalJS(`ATV.state()`);
  ok("暂停生效", p1.playing === false, p1);
  await key("ArrowRight");       // → 10 秒（后退钮）
  await key("ArrowRight");       // → 10 秒（前进钮）
  await key("Enter");
  const p2 = await evalJS(`ATV.state()`);
  ok("走到 +10 秒按钮并快进", p2.playing === false && p2.t > p1.t + 5, { before: p1.t, after: p2.t });
  await shot("atv-3-paused");

  // 6) ↑ 下方信息层（剧集多一行「下一集」）
  await key("ArrowUp");
  const sh = await evalJS(`({on: document.getElementById('psheet').classList.contains('on'), rows: document.querySelectorAll('#psRows .psrow').length, first:(document.querySelector('#psRows .psrow .l')||{}).textContent})`);
  ok("上键拉出信息层（含下一集，4 行）", sh.on && sh.rows === 4 && /下一集/.test(sh.first || ""), sh);
  await shot("atv-4-sheet");

  // 7) 返回退出
  await key("Escape");
  await key("Escape");
  const back = await evalJS(`({p: document.getElementById('player').classList.contains('on'), d: document.getElementById('detail').classList.contains('on')})`);
  ok("返回键：先收信息层，再退播放器", back.p === false, back);

  // 7.1) 按集记进度：详情按钮变成「继续播放 · 第 1 集」，剧集列表标出当前集
  const epst = await evalJS(`({txt:document.getElementById('dPlayText').textContent,
    cur:document.querySelectorAll('#dEps .ep.cur').length,
    saved:(JSON.parse(localStorage.getItem('atv.episode')||'{}')).night})`);
  ok("按集记进度并回写详情", /第 1 集/.test(epst.txt) && epst.cur === 1 && epst.saved && epst.saved.no === 1 && epst.saved.t > 5, epst);

  // 8) 主视觉轮播：换到第二部，标题 / 圆点跟着换
  await key("Escape");            // 关详情
  await sleep(300);
  await evalJS(`ATV.hero(1)`);
  const hero = await evalJS(`({t:document.getElementById('heroTitle').textContent, key:document.getElementById('heroKey').textContent, dot:[...document.querySelectorAll('#heroDots i')].findIndex(d=>d.classList.contains('on'))})`);
  ok("主视觉切到第二部（标题与圆点同步）", hero.t === "星际信使" && hero.key === "星际信使" && hero.dot === 1, hero);

  // 9) 搜索：进分区即聚焦输入框，打字出结果，↓ 进结果网格，回车开详情
  await evalJS(`ATV.tab('search')`);
  await sleep(400);
  const sf = await evalJS(`({zone:ATV.state().zone, focused:document.activeElement.id, naked:document.body.classList.contains('naked'), heroHidden:getComputedStyle(document.getElementById('hero')).display==='none'})`);
  ok("搜索分区：整页布局 + 输入框获得焦点", sf.zone === "search" && sf.focused === "sInput" && sf.naked && sf.heroHidden, sf);
  await rpc("Input.insertText", { text: "海" });
  await sleep(500);
  const sr = await evalJS(`({n:document.querySelectorAll('#sGrid .card').length, hint:document.getElementById('sHint').textContent, q:(document.getElementById('sInput')||{}).value})`);
  ok("输入「海」实时过滤出结果", sr.n >= 1 && /结果/.test(sr.hint) && sr.q === "海", sr);
  await key("ArrowDown");
  const sg = await evalJS(`({zone:ATV.state().zone, f:document.querySelector('.card.f .ttl') && document.querySelector('.card.f .ttl').textContent})`);
  ok("↓ 从输入框进结果网格", sg.zone === "sgrid" && !!sg.f, sg);
  await key("Enter");
  await sleep(500);
  const sd = await evalJS(`({on:document.getElementById('detail').classList.contains('on'), t:document.getElementById('dTitle').textContent})`);
  ok("结果回车打开详情", sd.on && sd.t === "山海之间", sd);

  // 10) 待播：详情里右移到「加入待播」→ 写入 localStorage → 资料库出现
  await key("ArrowRight");
  await key("Enter");
  const wl = await evalJS(`({list:ATV.list(), txt:document.getElementById('dAddText').textContent, saved:localStorage.getItem('atv.watchlist')})`);
  ok("加入待播写入并更新按钮文案", wl.list.includes("mountain") && wl.txt === "已在待播" && /mountain/.test(wl.saved || ""), wl);
  await key("Escape");
  await sleep(300);
  await evalJS(`ATV.tab('library')`);
  await sleep(400);
  const lib = await evalJS(`({rails:[...document.querySelectorAll('.rail h2')].map(h=>h.textContent), cards:[...document.querySelectorAll('.rail .card .ttl')].map(t=>t.textContent)})`);
  ok("资料库出现「我的待播」且含该片", lib.rails.includes("我的待播") && lib.cards.includes("山海之间"), lib);
  await shot("atv-5-library");

  // 11) 连播：进剧集第 1 集，把进度点到片尾，自动接第 2 集
  await evalJS(`ATV.tab('watch')`);
  await sleep(400);
  await evalJS(`document.querySelector('.rail .card').click()`);
  await sleep(400);
  await key("ArrowDown");
  await key("Enter");
  await sleep(700);
  const p0 = await evalJS(`ATV.state()`);
  await evalJS(`(()=>{const b=document.getElementById('pbar');const r=b.getBoundingClientRect();
    b.dispatchEvent(new MouseEvent('click',{bubbles:true,clientX:r.right+40,clientY:r.top+r.height/2}));})()`);
  await sleep(300);
  const pSeek = await evalJS(`ATV.state()`);
  await sleep(2600);
  const pEnd = await evalJS(`ATV.state()`);
  ok("拖到片尾后自动接下一集", p0.ep === 1 && pSeek.t > p0.dur - 5 && pEnd.ep === 2 && pEnd.open, { before: p0.ep, seekT: Math.round(pSeek.t), after: pEnd.ep });

  // 12) 信息层进字幕二级选项，切到 English 并回写
  await key("ArrowUp");
  await key("ArrowDown");
  await key("Enter");
  await sleep(350);
  const po = await evalJS(`({zone:ATV.state().zone, opts:document.querySelectorAll('#pOptList .optrow').length, on:document.getElementById('pOpt').classList.contains('on')})`);
  ok("信息层打开字幕二级选项（3 项）", po.zone === "popt" && po.opts === 3 && po.on, po);
  await key("ArrowDown");
  await key("ArrowDown");
  await key("Enter");
  await sleep(350);
  const sub = await evalJS(`({subs:ATV.state().subs, val:(()=>{const r=[...document.querySelectorAll('#psRows .psrow')].find(x=>x.dataset.ps==='subs');return r&&r.querySelector('.v').textContent})()})`);
  ok("字幕切到 English 并回写信息层", sub.subs === "English" && /English/.test(sub.val || ""), sub);
  await shot("atv-7-subs");
  await key("Escape");
  await key("Escape");
  await sleep(400);
  await shot("atv-6-next");

  ok("无未捕获异常", errors.length === 0, errors);

  const pass = results.filter((r) => r.pass).length;
  console.log(`\n${pass}/${results.length} 通过`);
  ws.close();
  process.exit(pass === results.length ? 0 : 1);
})().catch((e) => { console.error("TEST ERROR", e); process.exit(2); });
