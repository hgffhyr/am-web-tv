/* =============================================================
   Aerial 桌面 Web 复刻 · 回归测试
   -------------------------------------------------------------
   覆盖的都是"踩过并修过"的坑，防止以后再改坏：
     R1  桌面初始有选中框
     R2  进应用 → 返回，桌面焦点回到原磁贴
     R3  网络页首屏立刻有画面（不再等 netsh 白屏 2~3 秒）
     R4  网络列表焦点跟随滚动，选中卡片放大后不被容器裁切
     R5  遥控器页：探针/语音/设备区不会把焦点切丢
     R6  遥控器页：按键绑定区可以进列表且有选中项
     R7  影视：同时只有一个白圈（按钮态不再叠两个框）
     R8  影视：行尾长按右，选中卡片放大后不被行容器裁切
     R9  应用在前台时，屏保不会自己开在底下
     R10 进出设置页：壁纸不被重新请求、URL 不变
     R11 返回桌面无长任务、应用层真的收起
     R12 设置页是主页内视图：不开 iframe、不画 /wall.png

   前置：主服务已在跑（默认 http://127.0.0.1:8787）
   跑法：node test/regression.js
        BASE=http://127.0.0.1:8787 node test/regression.js
        SHOT_DIR=out/shots node test/regression.js   # 顺手存截图
   ============================================================= */
const path = require("path");
const { launch, connect, key, evalJS, shot, sleep, waitFor } = require("./cdp");

const BASE = process.env.BASE || "http://127.0.0.1:8787";
const SHOT_DIR = process.env.SHOT_DIR || "";

let pass = 0;
const fails = [];
const notes = [];

function ok(name, detail) {
  pass++;
  console.log("  ✓ " + name + (detail ? "  (" + detail + ")" : ""));
}
function bad(name, msg) {
  fails.push(name + " → " + msg);
  console.log("  ✗ " + name + "  " + msg);
}
async function shoot(c, tag) {
  if (!SHOT_DIR) return;
  try { await shot(c, path.join(SHOT_DIR, "r-" + tag + ".png")); } catch (e) {}
}

/* =============================================================
   页面结构助手
   设置类应用（网络/遥控器）现在是主页里的 #view 视图；
   影视仍是 #toolFrame iframe。查询一律走 ROOT：视图根 or iframe 文档 or 主页。
   ============================================================= */
const ROOT = `(function(){
  var v=document.getElementById('view');
  if(v && v.classList.contains('on')) return v;
  var f=document.getElementById('toolFrame');
  return f ? f.contentDocument : document;
})()`;

/* 在"当前前台的内容根"里求值，表达式里的 ROOT 指那个根 */
async function q(c, expr) {
  return await evalJS(c, `(function(){ var ROOT=${ROOT}; return (${expr}); })()`);
}

const appOn = `(function(){
  var v=document.getElementById('view');
  if(v && v.classList.contains('on')) return true;
  var h=document.getElementById('appHost');
  return !!(h && h.classList.contains('on'));
})()`;

const appOff = `(function(){
  var v=document.getElementById('view');
  if(v && v.classList.contains('on')) return false;
  var h=document.getElementById('appHost');
  return !(h && h.classList.contains('on'));
})()`;

const opens = `JSON.stringify(['#saver','#menu','#pers','#cc','#phone'].filter(function(s){var e=document.querySelector(s);return e&&e.classList.contains('open');}))`;

async function overlays(c) {
  const v = await evalJS(c, opens);
  return v ? JSON.parse(v) : [];
}

/* 收掉一切叠层、退回桌面 */
async function goHome(c) {
  for (let i = 0; i < 8; i++) {
    if (!(await evalJS(c, appOn)) && !(await overlays(c)).length) return true;
    await key(c, "Escape");
    await sleep(380);
  }
  return false;
}

/* 桌面磁贴逐个逼近（读坐标→按方向键，不靠盲按次数） */
async function goTile(c, name) {
  await goHome(c);
  for (let step = 0; step < 20; step++) {
    const raw = await evalJS(c, `(function(){
      var want=${JSON.stringify(name)};
      var rows=[].slice.call(document.querySelectorAll('#plateRow .row, #grid .row'));
      function p(el){for(var r=0;r<rows.length;r++){var i=[].slice.call(rows[r].children).indexOf(el);if(i>=0)return {r:r,c:i};}return null;}
      var ce=document.querySelector('.tile.focused'), te=null;
      rows.forEach(function(row){[].slice.call(row.children).forEach(function(t){if(t.dataset&&t.dataset.name===want)te=t;});});
      if(!te) return 'NO_TARGET';
      if(!ce) return 'NO_CUR';
      return JSON.stringify([p(ce),p(te)]);
    })()`);
    if (raw === "NO_TARGET") return false;
    if (raw === "NO_CUR") { await key(c, "ArrowRight"); await sleep(140); continue; }
    const [a, b] = JSON.parse(raw);
    if (a.r === b.r && a.c === b.c) return true;
    if (a.r !== b.r) await key(c, a.r < b.r ? "ArrowDown" : "ArrowUp");
    else await key(c, a.c < b.c ? "ArrowRight" : "ArrowLeft");
    await sleep(130);
  }
  return false;
}

async function openApp(c, name, settle = 1500) {
  if (!(await goTile(c, name))) return false;
  await key(c, "Enter");
  const on = await waitFor(c, appOn, 9000);
  if (on) await sleep(settle);
  return on;
}

const WALL = `(function(){var v=getComputedStyle(document.documentElement).getPropertyValue('--wall');var m=/url\\([\"']?([^\"')]+)/.exec(v||'');return m?m[1]:v;})()`;

/* =============================================================
   R1 桌面初始有选中框
   ============================================================= */
async function R1(c) {
  const n = await evalJS(c, "document.querySelectorAll('.tile.focused').length");
  if (n === 1) ok("R1 桌面初始焦点", "唯一选中磁贴");
  else bad("R1 桌面初始焦点", "选中磁贴数量 = " + n + "（应为 1）");
}

/* =============================================================
   R2 进应用→返回，焦点回到原磁贴
   ============================================================= */
async function R2(c) {
  if (!(await openApp(c, "网络", 1200))) return bad("R2 返回后焦点恢复", "进不去网络");
  await goHome(c);
  await sleep(400);
  const name = await evalJS(c, "(function(){var t=document.querySelector('.tile.focused');return t?t.dataset.name:'(无)';})()");
  if (name === "网络") ok("R2 返回后焦点恢复", "回到「网络」");
  else bad("R2 返回后焦点恢复", "焦点停在「" + name + "」");
}

/* =============================================================
   R3 网络页首屏立刻有画面（专治"进设置白屏几秒"）
   焦点现在默认落在右侧列表（第一项是"已连接"那张），所以 rail 或 list 有框都算数
   ============================================================= */
async function R3(c) {
  if (!(await goTile(c, "网络"))) return bad("R3 网络页首屏", "走不到磁贴");
  const t0 = Date.now();
  await key(c, "Enter");
  const quick = await waitFor(c, `(function(){
    var v=document.getElementById('view');
    return !!(v && v.classList.contains('on') && v.querySelector('.railItem.focused, #list .focused'));
  })()`, 2500, 80);
  const cost = Date.now() - t0;
  if (quick && cost < 1500) ok("R3 网络页首屏", cost + "ms 出画面和选中框");
  else bad("R3 网络页首屏", (quick ? "用了 " + cost + "ms（应 <1500ms）" : "2.5 秒内没出现选中框"));
  await shoot(c, "net-first");
  await goHome(c);
}

/* =============================================================
   R4 网络列表：焦点跟随滚动 + 选中卡片不被裁切
   ============================================================= */
async function R4(c) {
  if (!(await openApp(c, "网络", 900))) return bad("R4 网络列表滚动", "进不去网络页");
  await waitFor(c, `(function(){var ROOT=${ROOT};return ROOT.querySelectorAll('#list .card').length>3;})()`, 12000, 300);
  await key(c, "ArrowRight");
  await sleep(400);

  const check = async (tag) => {
    const raw = await q(c, `(function(){
      var list=ROOT.querySelector('.list'), card=ROOT.querySelector('.card.focused');
      if(!list||!card) return JSON.stringify({none:true});
      var lb=list.getBoundingClientRect(), cb=card.getBoundingClientRect();
      return JSON.stringify({list:{x:lb.left,y:lb.top,r:lb.right,b:lb.bottom},
        card:{x:cb.left,y:cb.top,r:cb.right,b:cb.bottom}, txt:(card.textContent||'').trim().slice(0,10)});
    })()`);
    if (!raw) return bad(tag, "读不到页面");
    const s = JSON.parse(raw);
    if (s.none) {
      const rail = await q(c, "ROOT.querySelectorAll('.railItem.focused').length");
      if (rail > 0) return ok(tag, "已回到左侧栏");
      return bad(tag, "列表里没有选中卡片，左侧栏也没有");
    }
    const out = [];
    if (s.card.x < s.list.x - 1) out.push("左超出 " + Math.round(s.list.x - s.card.x) + "px");
    if (s.card.r > s.list.r + 1) out.push("右超出 " + Math.round(s.card.r - s.list.r) + "px");
    if (s.card.y < s.list.y - 1) out.push("上超出 " + Math.round(s.list.y - s.card.y) + "px");
    if (s.card.b > s.list.b + 1) out.push("下超出 " + Math.round(s.card.b - s.list.b) + "px");
    if (out.length) bad(tag, "「" + s.txt + "」" + out.join("，"));
    else ok(tag, "「" + s.txt + "」完整可见");
  };

  await check("R4 进入列表");
  for (let i = 0; i < 10; i++) {
    await key(c, "ArrowDown");
    await sleep(200);
    await check("R4 ↑↓ 第" + (i + 1) + "次下移");
  }
  await shoot(c, "net-bottom");
  for (let i = 0; i < 10; i++) {
    await key(c, "ArrowUp");
    await sleep(180);
    await check("R4 ↑↓ 第" + (i + 1) + "次上移");
  }
  await goHome(c);
}

/* =============================================================
   R5 遥控器：探针/语音/设备区按右不会把焦点切丢
   ============================================================= */
async function R5(c) {
  if (!(await openApp(c, "遥控器", 1400))) return bad("R5 遥控器探针区", "进不去遥控器页");
  await key(c, "ArrowRight");
  await sleep(400);
  const s = JSON.parse(await q(c, `JSON.stringify({
    rail:ROOT.querySelectorAll('.railItem.focused').length,
    card:ROOT.querySelectorAll('.card.focused').length
  })`));
  if (s.rail === 1 && s.card === 0) ok("R5 遥控器探针区", "按右保持左侧栏焦点，不切成空列表");
  else bad("R5 遥控器探针区", "rail=" + s.rail + " card=" + s.card + "（应 rail=1 card=0）");
  await goHome(c);
}

/* =============================================================
   R6 遥控器：按键绑定区可以进列表
   ============================================================= */
async function R6(c) {
  if (!(await openApp(c, "遥控器", 1400))) return bad("R6 遥控器绑定区", "进不去遥控器页");
  await key(c, "ArrowDown");   // probe -> bind（↑↓ 会同步切分区）
  await sleep(260);
  await key(c, "ArrowRight");
  await sleep(400);
  const n = await q(c, "ROOT.querySelectorAll('#list .card.focused').length");
  if (n === 1) ok("R6 遥控器绑定区", "进入列表且有选中行");
  else bad("R6 遥控器绑定区", "选中行数量 = " + n + "（应为 1）");
  await shoot(c, "remote-bind");
  await goHome(c);
}

/* =============================================================
   R7 影视：同时只有一个白圈
   ============================================================= */
async function R7(c) {
  if (!(await openApp(c, "影视", 2600))) return bad("R7 影视单一焦点", "进不去影视");
  const rings = async () => await q(c, `[].slice.call(ROOT.querySelectorAll('.f')).filter(function(e){
    var r=e.getBoundingClientRect(); return r.width>2&&r.height>2;
  }).length`);
  await key(c, "ArrowDown"); await sleep(420);
  let worst = 0, sample = [];
  for (let i = 0; i < 6; i++) {
    const n = await rings(); sample.push(n); if (n > worst) worst = n;
    await key(c, "ArrowDown"); await sleep(300);
    const n2 = await rings(); sample.push(n2); if (n2 > worst) worst = n2;
    await key(c, "ArrowUp"); await sleep(280);
  }
  if (worst === 1) ok("R7 影视单一焦点", "采样 " + sample.length + " 次都是 1 个白圈");
  else if (worst === 0) bad("R7 影视单一焦点", "采样出现 0 个白圈：[" + sample.join(",") + "]");
  else bad("R7 影视单一焦点", "采样出现 " + worst + " 个白圈：[" + sample.join(",") + "]");
  await shoot(c, "nf-focus");
  await goHome(c);
}

/* =============================================================
   R8 影视：行尾长按右，卡片放大后不被行容器裁切
   ============================================================= */
async function R8(c) {
  if (!(await openApp(c, "影视", 2600))) return bad("R8 影视行尾裁切", "进不去影视");
  await key(c, "ArrowDown"); await sleep(420);
  let worst = "";
  for (let i = 0; i < 14; i++) {
    await key(c, "ArrowRight");
    await sleep(130);
    const raw = await q(c, `(function(){
      var card=ROOT.querySelector('.card.f'), strip=card?card.closest('.strip'):null;
      if(!card||!strip) return JSON.stringify({none:true});
      var cb=card.getBoundingClientRect(), sb=strip.getBoundingClientRect();
      return JSON.stringify({card:{y:cb.top,b:cb.bottom},strip:{y:sb.top,b:sb.bottom},txt:(card.textContent||'').trim().slice(0,8)});
    })()`);
    if (!raw) continue;
    const s = JSON.parse(raw);
    if (s.none) { worst = worst || "找不到选中卡片"; continue; }
    if (s.card.y < s.strip.y - 1) worst = "「" + s.txt + "」上边被裁 " + Math.round(s.strip.y - s.card.y) + "px";
    if (s.card.b > s.strip.b + 1) worst = "「" + s.txt + "」下边被裁 " + Math.round(s.card.b - s.strip.b) + "px";
  }
  if (!worst) ok("R8 影视行尾裁切", "14 次右移，选中卡片始终在行内完整显示");
  else bad("R8 影视行尾裁切", worst);
  await shoot(c, "nf-tail");
  await goHome(c);
}

/* =============================================================
   R9 应用在前台时屏保不会开在底下（临时把 saverSec 改成 2 秒，只改内存）
   ============================================================= */
async function R9(c) {
  if (!(await openApp(c, "网络", 1200))) return bad("R9 屏保不抢画面", "进不去网络页");
  const set = await evalJS(c, "(function(){ if(typeof SETTINGS==='undefined'||typeof scheduleIdle!=='function') return 'no-api'; SETTINGS.saverSec=2; scheduleIdle(); return SETTINGS.saverSec; })()");
  if (set === "no-api") {
    notes.push("R9 跳过：拿不到 SETTINGS/scheduleIdle");
    await goHome(c);
    return;
  }
  await sleep(4500);
  const cls = await evalJS(c, "(function(){var s=document.getElementById('saver');return s?s.className:'';})()");
  if (/\bopen\b/.test(cls)) bad("R9 屏保不抢画面", "应用在前台时屏保还是开了（class='" + cls + "'）");
  else ok("R9 屏保不抢画面", "等 4.5 秒屏保未启动");
  await evalJS(c, "(function(){ SETTINGS.saverSec=60; scheduleIdle(); return 1; })()");
}

/* =============================================================
   R10 进出设置页：壁纸不被重新请求、URL 不变
   ============================================================= */
async function R10(c) {
  await goHome(c);
  await sleep(500);
  const before = await evalJS(c, WALL);
  if (!before) return bad("R10 壁纸不重载", "读不到 --wall（当前可能不是图片壁纸）");

  if (!(await openApp(c, "网络", 1200))) return bad("R10 壁纸不重载", "进不去网络页");

  await c.send("Network.enable").catch(() => {});
  await sleep(300);
  c.events.length = 0;
  await key(c, "Escape");
  await sleep(900);

  const reqs = c.events
    .filter(e => e.method === "Network.requestWillBeSent")
    .map(e => (e.params && e.params.request && e.params.request.url) || "")
    .filter(u => u && (u.indexOf("/u/") >= 0 || /wall/i.test(u)));
  const after = await evalJS(c, WALL);

  const problems = [];
  if (reqs.length) problems.push("壁纸被重新请求 " + reqs.length + " 次：" + reqs.slice(0, 3).join(" , "));
  if (after !== before) problems.push("壁纸 URL 变了 " + before + " → " + after);
  if (problems.length) bad("R10 壁纸不重载", problems.join("；"));
  else ok("R10 壁纸不重载", "URL 未变、无新请求");
}

/* =============================================================
   R11 返回桌面：应用层收起、有焦点、没有长任务
   ============================================================= */
async function R11(c) {
  await goHome(c);
  await sleep(400);
  await evalJS(c, "(function(){window.__lt=[];try{new PerformanceObserver(function(l){l.getEntries().forEach(function(e){window.__lt.push(Math.round(e.duration));});}).observe({entryTypes:['longtask']});}catch(e){}return 1;})()");

  if (!(await openApp(c, "网络", 1200))) return bad("R11 返回无卡顿", "进不去网络页");

  const t0 = Date.now();
  await key(c, "Escape");
  const gone = await waitFor(c, appOff, 3000, 30);
  const cost = Date.now() - t0;
  await sleep(700);
  const lt = JSON.parse(await evalJS(c, "JSON.stringify(window.__lt||[])"));
  const focused = await evalJS(c, "document.querySelectorAll('.tile.focused').length");

  const problems = [];
  if (!gone) problems.push("2 秒内应用没退出");
  else if (cost > 800) problems.push("退出用了 " + cost + "ms（应 <800ms）");
  if (lt.length) problems.push("返回期间有 " + lt.length + " 个长任务：" + lt.slice(0, 3).join(",") + "ms");
  if (focused !== 1) problems.push("桌面选中磁贴数量 = " + focused);
  if (problems.length) bad("R11 返回无卡顿", problems.join("；"));
  else ok("R11 返回无卡顿", "退出 " + cost + "ms，无长任务，焦点已恢复");
  await shoot(c, "home-back");
}

/* =============================================================
   R12 设置页是主页内视图：不开 iframe、不画 /wall.png
   ============================================================= */
async function R12(c) {
  await goHome(c);
  await sleep(400);
  const wall0 = await evalJS(c, WALL);
  await c.send("Network.enable").catch(() => {});
  c.events.length = 0;

  if (!(await openApp(c, "网络", 1400))) return bad("R12 设置是主页内视图", "进不去网络页");

  const s = JSON.parse(await evalJS(c, `(function(){
    var v=document.getElementById('view');
    return JSON.stringify({
      on:v.classList.contains('on'),
      dv:v.getAttribute('data-v'),
      rail:v.querySelectorAll('.railItem').length,
      focused:v.querySelectorAll('.focused').length,
      iframe:!!document.getElementById('toolFrame')
    });
  })()`));

  const reqs = c.events
    .filter(e => e.method === "Network.requestWillBeSent")
    .map(e => (e.params && e.params.request && e.params.request.url) || "")
    .filter(u => /\/wall\.png/.test(u) || /\/u\/[^/]+\.(jpe?g|png|webp)/i.test(u));

  const problems = [];
  if (!s.on) problems.push("视图没打开");
  if (s.iframe) problems.push("还在用 iframe 打开设置页");
  if (s.rail !== 3) problems.push("左侧分区数量 = " + s.rail);
  if (s.focused < 1) problems.push("视图里没有选中项（焦点丢了）");
  if (reqs.length) problems.push("进设置页重新请求了壁纸：" + reqs.slice(0, 2).join(" , "));

  if (problems.length) bad("R12 设置是主页内视图", problems.join("；"));
  else ok("R12 设置是主页内视图", "视图挂载、rail=3、无 iframe、无壁纸请求");

  const wall1 = await evalJS(c, WALL);
  if (wall1 !== wall0) bad("R12 壁纸保持", wall0 + " → " + wall1);
  else ok("R12 壁纸保持", "进出前后同一张");

  await goHome(c);
  await sleep(300);
  const left = await evalJS(c, "(function(){var v=document.getElementById('view');return v.innerHTML.length;})()");
  if (left !== 0) bad("R12 视图清理", "退出后 DOM 残留 " + left + " 字节");
  else ok("R12 视图清理", "退出后 DOM 已清空");
}

/* =============================================================
   R13 控制中心进设置不许顺手开应用
   —— keydown 里 ccAct 关掉控制中心并把视图打开，紧接着的 keyup Enter
      以前没有 viewOpen 判断，会 openApp(焦点磁贴) 把音乐开在背后。
   ============================================================= */
const APPSTATE = `(function(){
  var h=document.getElementById('appHost');
  var af=document.getElementById('appFrame'), tf=document.getElementById('toolFrame');
  var v=document.getElementById('view');
  return JSON.stringify({
    host: !!(h && h.classList.contains('on')),
    music: !!(af && af.src), tool: !!(tf && tf.src),
    view: v.classList.contains('on') ? (v.getAttribute('data-v')||'') : ''
  });
})()`;

async function R13(c) {
  await goHome(c);
  await sleep(400);

  await key(c, "ArrowUp");            // 第 0 排按上 → 控制中心
  await sleep(450);
  const open = await evalJS(c, "document.getElementById('cc').classList.contains('open')");
  if (!open) return bad("R13 控制中心开视图", "按↑没能打开控制中心");

  await key(c, "ArrowRight");          // 0 信号源 → 1 网络
  await sleep(200);
  await key(c, "Enter");
  await sleep(1400);

  const kb = JSON.parse(await evalJS(c, APPSTATE));
  const p1 = [];
  if (kb.view !== "network") p1.push("视图没打开（view=" + kb.view + "）");
  if (kb.host) p1.push("appHost 被打开（应用跑到视图背后了）");
  if (kb.music) p1.push("音乐 iframe 被加载");
  if (kb.tool) p1.push("toolFrame 被加载");
  if (p1.length) bad("R13 键盘进设置不连带开应用", p1.join("；"));
  else ok("R13 键盘进设置不连带开应用", "只有视图，appHost 保持关闭");

  // 视图开着时按 Enter（选中左栏 Wi-Fi，只读状态不连网）也不许开应用
  await goHome(c);
  await sleep(400);
  await key(c, "ArrowUp"); await sleep(400);
  await key(c, "ArrowRight"); await sleep(150);
  await key(c, "Enter"); await sleep(1300);
  await key(c, "Enter");                        // 在视图里确认「Wi-Fi」分区
  await sleep(900);
  const inView = JSON.parse(await evalJS(c, APPSTATE));
  const p2 = [];
  if (inView.view !== "network") p2.push("视图被关掉了");
  if (inView.host || inView.music || inView.tool) p2.push("视图里按 Enter 把应用开起来了");
  if (p2.length) bad("R13 视图内 Enter 不外泄", p2.join("；"));
  else ok("R13 视图内 Enter 不外泄", "视图仍是前台，appHost 关闭");

  await goHome(c);
  await sleep(400);

  // 鼠标点控制中心圆钮：以前完全没反应
  await key(c, "ArrowUp"); await sleep(450);
  await evalJS(c, `(function(){
    var b=document.querySelectorAll('#cc .ccBtn')[1];
    var r=b.getBoundingClientRect();
    var ev=new MouseEvent('click',{bubbles:true,cancelable:true,clientX:r.left+r.width/2,clientY:r.top+r.height/2});
    b.dispatchEvent(ev);
  })()`);
  await sleep(1300);
  const mouse = JSON.parse(await evalJS(c, APPSTATE));
  const p3 = [];
  if (mouse.view !== "network") p3.push("点圆钮没能打开网络视图（view=" + mouse.view + "）");
  if (mouse.host) p3.push("点圆钮顺带打开了应用");
  if (p3.length) bad("R13 鼠标点控制中心", p3.join("；"));
  else ok("R13 鼠标点控制中心", "圆钮可直接点开视图，不开应用");

  await goHome(c);
  await sleep(300);
}

/* =============================================================
   R14 网络列表不许"按上下键没反应"
   —— 以前进设置焦点停在左栏、列表里没有选中框，按 ↓ 什么都不动；
      现在要求：进视图 1.2s 内必有选中框，且连按 ↓ 索引必须推进
   ============================================================= */
async function R14(c) {
  await goHome(c);
  await sleep(300);
  if (!(await openApp(c, "网络", 1200))) return bad("R14 列表不卡住", "进不去网络页");

  const hasFocus = await waitFor(c, `(function(){
    var v=document.getElementById('view');
    return !!(v && v.querySelector('#list .focused'));
  })()`, 1200, 100);
  if (!hasFocus) return bad("R14 列表不卡住", "进视图 1.2s 后列表里还没有选中框");

  const idx = async () => await evalJS(c, `(function(){
    var f=document.querySelector('#view #list .card.focused[data-i]');
    return f ? +f.dataset.i : -1;
  })()`);

  await waitFor(c, `(function(){ return document.querySelectorAll('#view #list .card[data-i]').length > 2; })()`, 12000, 250);
  const a = await idx();

  // 连按 5 次 ↓，索引必须单调前进
  const seq = [];
  for (let i = 0; i < 5; i++) { await key(c, "ArrowDown"); await sleep(140); seq.push(await idx()); }
  const stuck = seq.findIndex((v, i) => v !== (i === 0 ? a + 1 : seq[i - 1] + 1));
  if (stuck !== -1) bad("R14 列表不卡住", "↓ 序列不连续：" + [a].concat(seq).join("→"));
  else ok("R14 列表不卡住", "进视图即选中，" + [a].concat(seq).join("→"));

  // ↑ 往回走同样要动
  const up = [];
  for (let i = 0; i < 3; i++) { await key(c, "ArrowUp"); await sleep(140); up.push(await idx()); }
  if (up[0] !== seq[4] - 1 || up[1] !== seq[4] - 2) bad("R14 ↑ 不卡住", "↑ 序列：" + up.join("→"));
  else ok("R14 ↑ 不卡住", up.join("→"));

  // 置顶那张必须是"已连接"（绿色标签），且真的钉在列表顶部
  const pin = JSON.parse(await evalJS(c, `(function(){
    var c=document.querySelector('#view #list .card.pin');
    if(!c) return JSON.stringify({none:true});
    return JSON.stringify({ txt:(c.textContent||'').slice(0,24), dataI:c.dataset.i,
      pos:getComputedStyle(c).position });
  })()`));
  if (pin.none) bad("R14 已连接置顶", "列表里没有置顶卡");
  else if (pin.pos !== "sticky") bad("R14 已连接置顶", "置顶卡 position=" + pin.pos);
  else if (!/已连接/.test(pin.txt)) bad("R14 已连接置顶", "置顶卡不是已连接：" + pin.txt);
  else ok("R14 已连接置顶", "「" + pin.txt.replace(/\s+/g, " ").trim().slice(0, 16) + "」sticky 在顶部");

  await goHome(c);
  await sleep(300);
}

/* R15 详情一屏放不下时，方向键必须能把它滚到底（以前 ↑↓ 被拿去切分区，下面几行永远看不到） */
async function R15(c) {
  await goHome(c);
  await sleep(300);
  if (!(await openApp(c, "网络", 1200))) return bad("R15 详情可滚动", "进不去网络页");

  const st = async () => JSON.parse(await evalJS(c, `(function(){
    var b=document.getElementById('list');
    return JSON.stringify({ clip:b?b.scrollHeight-b.clientHeight:0, top:b?Math.round(b.scrollTop):-1,
      sec:(document.querySelector('#view .railItem.sel')||{}).textContent||'',
      bar:(document.getElementById('sbar')||{}).className||'',
      foot:(document.getElementById('footHint')||{}).textContent||'' });
  })()`));

  // ← 回左栏，再 ↓ 两次到「详情」
  await key(c, "ArrowLeft"); await sleep(200);
  for (let i = 0; i < 2; i++) { await key(c, "ArrowDown"); await sleep(300); }
  await waitFor(c, `(function(){ var b=document.getElementById('list'); return b && b.scrollHeight - b.clientHeight > 1; })()`, 8000, 200);
  const s0 = await st();
  if (!/详情/.test(s0.sec)) return bad("R15 详情可滚动", "没切到详情分区：" + s0.sec.replace(/\s+/g, ""));
  if (s0.clip <= 1) return bad("R15 详情可滚动", "详情被压进一屏了，测不到滚动");
  if (s0.top !== 0) return bad("R15 详情可滚动", "进来就不在顶部：" + s0.top);
  if (!/滚动/.test(s0.foot)) return bad("R15 详情可滚动", "底部提示没说明是滚动：" + s0.foot);

  const seq = [s0.top];
  for (let i = 0; i < 4; i++) { await key(c, "ArrowDown"); await sleep(160); seq.push((await st()).top); }
  if (seq.findIndex((v, i) => i && v <= seq[i - 1]) !== -1) bad("R15 上键滚动", "↓ 没往下走：" + seq.join("→"));
  else ok("R15 上键滚动", "scrollTop " + seq.join("→") + "（可滚 " + s0.clip + "px）");

  // 一直按到底，最后一行必须真的进视口
  for (let i = 0; i < 12; i++) { await key(c, "ArrowDown"); await sleep(90); }
  const s1 = await st();
  const lastIn = await evalJS(c, `(function(){
    var b=document.getElementById('list'), rows=b.querySelectorAll('.kv b');
    if(!rows.length) return false;
    var r=rows[rows.length-1].getBoundingClientRect(), br=b.getBoundingClientRect();
    return r.bottom <= br.bottom + 1 && r.top >= br.top;
  })()`);
  if (s1.top < s1.clip - 1) bad("R15 滚到底", "按到底只滚到 " + s1.top + "/" + s1.clip);
  else if (!lastIn) bad("R15 滚到底", "滚到底了但最后一行仍不在视口内");
  else ok("R15 滚到底", s1.top + "/" + s1.clip + "，最后一行「" + "蓝牙设备" + "」可见，滚动条 " + (s1.bar || "none"));

  await goHome(c);
  await sleep(300);
}

/* R16 影视（Netflix）进站要有启动屏：先一屏品牌页，片库到了再淡出 */
async function R16(c) {
  await goHome(c);
  await sleep(300);

  const frame = async () => JSON.parse(await evalJS(c, `(function(){
    var f=document.getElementById('toolFrame'), h=document.getElementById('appHost');
    if(!h || !h.classList.contains('on') || !f) return JSON.stringify({open:false});
    var d=f.contentDocument;
    if(!d) return JSON.stringify({open:true, doc:false});
    var sp=d.getElementById('splash');
    return JSON.stringify({ open:true, doc:true, splash: sp ? (sp.className||'on') : 'gone',
      rows: d.querySelectorAll('#rows .row').length });
  })()`));

  /* 直接走 openApp：前面几组已经把焦点挪到别的磁贴上，靠方向键找「影视」不稳 */
  await evalJS(c, `(function(){ openApp('影视'); return 1; })()`);
  await sleep(650);
  const a = await frame();
  if (!a.open) return bad("R16 影视启动屏", "影视没打开（appHost 没开）");
  if (!a.doc) return bad("R16 影视启动屏", "拿不到 iframe 文档");
  if (a.splash !== "on") return bad("R16 影视启动屏", "进站 0.65s 就没有启动屏了：" + a.splash);

  // 启动屏遮罩必须真的盖住整屏，不能只是个点点
  const cover = await evalJS(c, `(function(){
    var d=document.getElementById('toolFrame').contentDocument, sp=d.getElementById('splash');
    if(!sp) return 0;
    var r=sp.getBoundingClientRect(), cs=getComputedStyle(sp);
    return Math.round(r.width) + 'x' + Math.round(r.height) + ':' + cs.position + ':' + cs.zIndex;
  })()`);
  if (!/^1\d{3}x\d{3}$/.test(String(cover).replace(/:.*$/, ''))) return bad("R16 启动屏铺满", "启动屏尺寸异常：" + cover);
  else ok("R16 影视启动屏", "0.65s 时启动屏在，" + cover);

  const gone = await waitFor(c, `(function(){
    var d=document.getElementById('toolFrame').contentDocument;
    return !!(d && !d.getElementById('splash'));
  })()`, 6000, 150);
  const b = await frame();
  if (!gone) return bad("R16 启动屏收起", "等了 6s 启动屏还在：" + b.splash);
  if (b.rows < 1) return bad("R16 启动屏收起", "启动屏撤了但片库没渲染出来");
  else ok("R16 启动屏收起", "启动屏已移除，" + b.rows + " 行片库已就位");

  await goHome(c);
  await sleep(300);
}

/* =============================================================
   跑
   ============================================================= */
(async () => {
  try {
    const r = await fetch(BASE + "/json/state", { cache: "no-store" });
    if (!r.ok) throw new Error("HTTP " + r.status);
  } catch (e) {
    console.error("主服务没起来（" + BASE + "）：" + e.message);
    console.error("先启动 server.js 再跑测试。");
    process.exit(2);
  }

  console.log("Aerial 回归测试  目标：" + BASE);
  const { proc } = launch(BASE + "/");
  let c;
  try {
    c = await connect();
    await waitFor(c, "!!document.querySelector('.tile')", 15000);
    await sleep(1200);

    const cases = [
      ["R1", R1], ["R2", R2], ["R3", R3], ["R4", R4], ["R5", R5], ["R6", R6],
      ["R7", R7], ["R8", R8], ["R9", R9], ["R10", R10], ["R11", R11], ["R12", R12],
      ["R13", R13], ["R14", R14], ["R15", R15], ["R16", R16]
    ];
    for (const [id, fn] of cases) {
      console.log(">> " + id);
      try { await fn(c); }
      catch (e) {
        bad(id, "用例抛错：" + e.message);
        try { await goHome(c); } catch (_) {}
      }
    }
  } catch (e) {
    console.error("测试台启动失败：" + e.message);
    fails.push("测试台 → " + e.message);
  } finally {
    try { proc.kill(); } catch (e) {}
  }

  console.log("\n================ 回归结果 ================");
  console.log("通过 " + pass + " / 失败 " + fails.length);
  if (notes.length) { console.log("提示："); notes.forEach(n => console.log("  · " + n)); }
  if (fails.length) { console.log("失败项："); fails.forEach(f => console.log("  ✗ " + f)); }
  process.exit(fails.length ? 1 : 0);
})();
