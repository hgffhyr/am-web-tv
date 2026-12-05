/**
 * Apple TV 页面自测（CDP）· 真实片源版
 * 用法：
 *   1) 起一个带调试口的 Edge：
 *      msedge --headless=new --disable-gpu --autoplay-policy=no-user-gesture-required --remote-debugging-port=9333 --user-data-dir=%TEMP%\atv-cdp about:blank
 *   2) node test-script/atv-check.js http://127.0.0.1:8787/appletv.html
 * 覆盖：真实目录 / 主视觉 / 详情（电影 + 剧集）/ hls 真播 / 暂停快进 / 信息层 / 搜索 / 商店 / 待播 / 进度落盘
 */
const fs = require("fs");
const path = require("path");

const CDP = process.env.CDP || "http://127.0.0.1:9333";
const URL_ = process.argv[2] || "http://127.0.0.1:8787/appletv.html";
const SHOT_DIR = path.join(__dirname, "shots");

let ws, seq = 0;
const pending = new Map();
const rpc = (method, params) => new Promise((resolve, reject) => {
  const id = ++seq;
  pending.set(id, { resolve, reject });
  ws.send(JSON.stringify({ id, method, params: params || {} }));
});
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function evalJS(expression) {
  const r = await rpc("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true });
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.text + " " + (r.exceptionDetails.exception || {}).description);
  return r.result.value;
}

const VK = { ArrowUp: 38, ArrowDown: 40, ArrowLeft: 37, ArrowRight: 39, Enter: 13, Escape: 27 };
async function key(name, times = 1) {
  for (let i = 0; i < times; i++) {
    await rpc("Input.dispatchKeyEvent", { type: "keyDown", key: name, windowsVirtualKeyCode: VK[name], nativeVirtualKeyCode: VK[name] });
    await rpc("Input.dispatchKeyEvent", { type: "keyUp", key: name, windowsVirtualKeyCode: VK[name], nativeVirtualKeyCode: VK[name] });
    await sleep(150);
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

async function waitFor(fn, timeout = 15000, step = 300) {
  const end = Date.now() + timeout;
  while (Date.now() < end) {
    const v = await fn();
    if (v) return v;
    await sleep(step);
  }
  return null;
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
  await waitFor(async () => {
    try { const o = await evalJS("location.origin"); return o && o.indexOf("http") === 0 ? o : null; } catch (e) { return null; }
  }, 15000);
  try { await evalJS(`localStorage.clear()`); } catch (e) {}
  await rpc("Page.reload");

  // 1) 真实目录
  const home = await waitFor(async () => {
    const v = await evalJS(`({
      cards: document.querySelectorAll('.card').length,
      rails: document.querySelectorAll('.rail').length,
      posters: document.querySelectorAll('.card .art img').length,
      title: (document.getElementById('heroTitle')||{}).textContent,
      items: (window.ATV && ATV.items().length) || 0
    })`);
    return v && v.items > 100 ? v : null;
  }, 25000);
  ok("主题首页加载（>100 部候选，两排货架）", home && home.items > 100 && home.rails >= 2, home);
  const railShape = await evalJS(`[...document.querySelectorAll('.rail')].map(s=>({h:(s.querySelector('h2')||{}).textContent||'',n:s.querySelectorAll('.card').length}))`);
  ok("电影/剧集各两排", railShape && railShape.length === 4 &&
    railShape[0].h === "电影" && railShape[0].n === 12 && railShape[1].h === "" && railShape[1].n === 12 &&
    railShape[2].h === "剧集" && railShape[2].n === 12 && railShape[3].h === "" && railShape[3].n === 12, railShape);
  const topicSrc = await evalJS(`fetch('/json/appletv/home').then(r=>r.json()).then(j=>({source:j.source,titles:(j.watch||[]).map(x=>x.title),hero:(j.hero||[]).map(x=>x.title)}))`);
  ok("首页来源改为站内主题", topicSrc && topicSrc.source === "topic" && topicSrc.titles.join(",") === "电影,剧集", topicSrc);
  ok("封面为真实海报", home && home.posters >= 10, home && { posters: home.posters });
  ok("主视觉有片名", home && !!home.title && home.title !== "夜色将明", home && { title: home.title });
  const heroData = await evalJS(`fetch('/json/appletv/home').then(r=>r.json()).then(j=>(j.hero||[]).map(x=>x.title))`);
  ok("主视觉不出现《霸王别姬》", heroData && !heroData.includes("霸王别姬"), heroData);

  const nav = await evalJS(`({f:document.querySelectorAll('.f').length, t:(document.querySelector('.f')||{}).textContent})`);
  ok("首屏焦点在「立即观看」", nav.f === 1 && /立即观看/.test(nav.t || ""), nav);
  const chrome = await evalJS(`({avatar:document.querySelectorAll('.avatar').length, navRight:document.getElementById('nav').getBoundingClientRect().right})`);
  ok("右上角紫色头像已移除", chrome.avatar === 0, chrome);
  await waitFor(async () => evalJS(`!document.getElementById('splash')`), 5000);
  await sleep(300);
  await shot("atv-real-1-home");

  // 2) 电影详情
  await evalJS(`ATV.detail('91572')`);
  const md = await waitFor(async () => {
    const v = await evalJS(`({on:document.getElementById('detail').classList.contains('on'), t:document.getElementById('dTitle').textContent,
      meta:document.getElementById('dMeta').textContent, desc:document.getElementById('dDesc').textContent})`);
    return v && v.on && /肖申克的救赎/.test(v.t) && /★/.test(v.meta) && v.desc.length > 20 ? v : null;
  }, 20000);
  ok("电影详情：片名 / 评分 / 年份", md && /★/.test(md.meta) && /1994/.test(md.meta), md);
  ok("电影详情：真实简介", md && md.desc.length > 20 && !/正在读取/.test(md.desc), md && { desc: md.desc.slice(0, 40) });
  await shot("atv-real-2-detail-movie");

  // 3) 真播：m3u8 → hls.js → video 出画面
  await evalJS(`document.querySelector('[data-d="play"]').click()`);
  const play = await waitFor(async () => {
    const v = await evalJS(`(()=>{const v=document.getElementById('pv');return {
      on:document.getElementById('player').classList.contains('on'), real:ATV.state().real,
      mock:getComputedStyle(document.getElementById('mock')).display, rs:v.readyState,
      ct:v.currentTime, dur:v.duration, paused:v.paused, err:v.error&&v.error.code}})()`);
    return v && v.on && v.rs >= 2 && v.ct > 1 ? v : null;
  }, 30000);
  ok("真实片源开播（video 已出画面）", play && play.real && play.mock === "none" && play.rs >= 2 && !play.err, play);
  ok("时长从清单读到", play && play.dur > 30, play && { dur: Math.round(play.dur) });
  await shot("atv-real-3-playing");

  // 4) 暂停 / 快进（video.currentTime 跟随）
  await key("Enter");
  const p1 = await evalJS(`ATV.state()`);
  const vp = await evalJS(`document.getElementById('pv').paused`);
  ok("暂停生效（video 同步暂停）", p1.playing === false && vp === true, { state: p1.playing, video: vp });
  await key("ArrowRight"); await key("ArrowRight");
  await key("Enter");
  const p2 = await evalJS(`ATV.state()`);
  ok("前进 10 秒写入 video", p2.t > p1.t + 5, { before: Math.round(p1.t), after: Math.round(p2.t) });

  // 5) 返回
  await key("Escape");
  const back = await evalJS(`({p:document.getElementById('player').classList.contains('on'), d:document.getElementById('detail').classList.contains('on'),
    save: localStorage.getItem('atv.progress')})`);
  ok("返回键退出播放器并落盘进度", back.p === false && back.d === true && /91572/.test(back.save || ""), back);

  // 6) 剧集详情：≥2 集 + 集列表
  await evalJS(`ATV.detail('3761')`);
  const sd = await waitFor(async () => {
    const v = await evalJS(`({t:document.getElementById('dTitle').textContent, eps:document.querySelectorAll('#dEps .ep').length,
      title:document.getElementById('dEpsTitle').textContent})`);
    return v && /你却爱着一个他/.test(v.t) && v.eps >= 2 ? v : null;
  }, 15000);
  ok("剧集详情：真实集数（≥2 集）", sd && sd.eps >= 2, sd);
  const poster = await evalJS(`(()=>{const p=document.getElementById('dPoster'),i=document.getElementById('dPosterImg');const r=p.getBoundingClientRect();return {display:getComputedStyle(p).display,w:Math.round(r.width),h:Math.round(r.height),src:i.src||''}})()`);
  ok("详情右侧封面已挂载", poster && poster.display !== "none" && poster.w >= 250 && poster.h >= 350 && /appletv\/img/.test(poster.src), poster);
  await shot("atv-real-4-detail-series");

  // 7) 剧集播放 + 信息层「下一集」
  await key("ArrowDown");
  const ep1 = await evalJS(`(document.querySelector('#dEps .ep.f')||{}).dataset?.ep`);
  await key("ArrowDown");
  const ep2 = await evalJS(`(document.querySelector('#dEps .ep.f')||{}).dataset?.ep`);
  ok("剧集列表下键从第 1 集移到第 2 集", ep1 === "1" && ep2 === "2", { ep1, ep2 });
  await evalJS(`ATV.detail('3761')`);
  await sleep(500);
  await key("ArrowDown");
  await key("Enter");
  const sp = await waitFor(async () => {
    const v = await evalJS(`ATV.state()`);
    return v && v.open && v.real ? v : null;
  }, 30000);
  ok("剧集第 1 集开播", sp && sp.ep === 1 && sp.real, sp);
  await key("ArrowUp");
  const sh = await evalJS(`({on:document.getElementById('psheet').classList.contains('on'), rows:document.querySelectorAll('#psRows .psrow').length,
    first:(document.querySelector('#psRows .psrow .l')||{}).textContent, sound:(document.querySelector('#psRows .psrow[data-ps="sound"] .v')||{}).textContent})`);
  ok("信息层出现「下一集」且音效行存在", sh.on && sh.rows === 3 && /下一集/.test(sh.first || "") && /杜比/.test(sh.sound || ""), sh);
  await shot("atv-real-5-sheet");
  await key("Escape"); await key("Escape");

  // 8) 搜索（中文输入 → 结果 → 详情）
  await evalJS(`ATV.tab('search')`);
  await sleep(500);
  const sf = await evalJS(`({zone:ATV.state().zone, focused:document.activeElement.id, naked:document.body.classList.contains('naked')})`);
  ok("搜索分区：整页 + 输入框聚焦", sf.zone === "search" && sf.focused === "sInput" && sf.naked, sf);
  await rpc("Input.insertText", { text: "女佣" });
  await key("Enter");   // 输入阶段不搜，按确定才发请求
  const sr = await waitFor(async () => {
    const v = await evalJS(`({n:document.querySelectorAll('#sGrid .card').length, hint:document.getElementById('sHint').textContent})`);
    return v && v.n >= 1 && /结果/.test(v.hint || "") ? v : null;
  }, 12000);
  ok("搜索「女佣」有结果", sr && sr.n >= 1 && /结果/.test(sr.hint), sr);
  await key("ArrowDown");
  await key("Enter");
  await sleep(500);
  const sdet = await evalJS(`({on:document.getElementById('detail').classList.contains('on'), t:document.getElementById('dTitle').textContent})`);
  ok("搜索结果打开详情", sdet.on && /女佣/.test(sdet.t), sdet);
  await key("Escape");

  // 9) 顶栏已裁掉「商店」：只剩 3 个分区，新上架并入立即观看
  await evalJS(`ATV.tab('watch')`);
  await sleep(600);
  const tabs = await evalJS(`({tabs:[...document.querySelectorAll('#tabs .tab')].map(t=>t.dataset.tab),
    rails:[...document.querySelectorAll('.rail h2')].map(h=>h.textContent), cards:document.querySelectorAll('.rail .card').length,
    hero:(document.getElementById('heroKind')||{}).textContent+' '+(document.getElementById('heroMeta')||{}).textContent})`);
  ok("顶栏 3 分区且货架为电影/剧集", tabs.tabs.length === 3 && !tabs.tabs.includes("store") &&
    tabs.rails.includes("电影") && tabs.rails.includes("剧集") && tabs.cards >= 48 && !/豆瓣/.test(tabs.hero + tabs.rails.join("")), tabs);
  await shot("atv-real-6-watch");

  // 10) 待播
  await evalJS(`ATV.detail('91572')`);
  await sleep(500);
  await key("ArrowRight");
  await key("Enter");
  const wl = await evalJS(`({list:ATV.list(), txt:document.getElementById('dAddText').textContent})`);
  ok("加入待播写入", wl.list.includes("91572") && wl.txt === "已在待播", wl);

  ok("无未捕获异常", errors.length === 0, errors);

  const pass = results.filter((r) => r.pass).length;
  console.log(`\n${pass}/${results.length} 通过`);
  ws.close();
  process.exit(pass === results.length ? 0 : 1);
})().catch((e) => { console.error("TEST ERROR", e); process.exit(2); });
