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
     R10 从设置页返回桌面，壁纸不被重新请求、URL 不变
     R11 返回桌面无长任务、应用层真的收起

   前置：主服务已在跑（默认 http://127.0.0.1:8787）
   跑法：node test/regression.js
        BASE=http://127.0.0.1:8787 node test/regression.js
   ============================================================= */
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
  try { await shot(c, require("path").join(SHOT_DIR, "r-" + tag + ".png")); } catch (e) {}
}

/* ---------- 通用小工具 ---------- */
const appOn = `(function(){var h=document.getElementById('appHost');return !!(h&&h.classList.contains('on'));})()`;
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

/* 应用内：某个选择器命中的元素 → 数量 + 位置 + 视口 */
async function inspectInApp(c, sel) {
  const raw = await evalJS(c, `(function(){
    var f=document.getElementById('toolFrame')||document.getElementById('appFrame');
    var d=f&&f.contentDocument; if(!d) return null;
    var els=[].slice.call(d.querySelectorAll(${JSON.stringify(sel)}));
    var e=els[els.length-1], b=e?e.getBoundingClientRect():null;
    return JSON.stringify({n:els.length, box:b?{x:Math.round(b.left),y:Math.round(b.top),r:Math.round(b.right),b:Math.round(b.bottom)}:null,
      vw:d.defaultView.innerWidth, vh:d.defaultView.innerHeight});
  })()`);
  return raw ? JSON.parse(raw) : null;
}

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
  const started = await goTile(c, "网络");
  if (!started) return bad("R2 返回后焦点恢复", "桌面上走不到「网络」磁贴");
  await key(c, "Enter");
  if (!(await waitFor(c, appOn, 9000))) return bad("R2 返回后焦点恢复", "应用没打开");
  await sleep(1200);
  await goHome(c);
  await sleep(400);
  const name = await evalJS(c, "(function(){var t=document.querySelector('.tile.focused');return t?t.dataset.name:'(无)';})()");
  if (name === "网络") ok("R2 返回后焦点恢复", "回到「网络」");
  else bad("R2 返回后焦点恢复", "焦点停在「" + name + "」");
}

/* =============================================================
   R3 网络页首屏立刻有画面（这条专治"进设置白屏几秒"）
   ============================================================= */
async function R3(c) {
  if (!(await goTile(c, "网络"))) return bad("R3 网络页首屏", "走不到磁贴");
  const t0 = Date.now();
  await key(c, "Enter");
  const quick = await waitFor(c, `(function(){
    var f=document.getElementById('toolFrame'); var d=f&&f.contentDocument;
    return !!(d && d.querySelector('.railItem.focused'));
  })()`, 2500, 100);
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
  if (!(await openApp(c, "网络", 800))) return bad("R4 网络列表滚动", "进不去网络页");
  // 等扫描结果（有多个网络才有列表长度可走）
  await waitFor(c, `(function(){var f=document.getElementById('toolFrame');var d=f&&f.contentDocument;return !!(d&&d.querySelectorAll('#list .card').length>3);})()`, 12000, 300);
  await key(c, "ArrowRight");
  await sleep(400);

  const check = async (tag) => {
    const raw = await evalJS(c, `(function(){
      var f=document.getElementById('toolFrame'); var d=f&&f.contentDocument; if(!d) return null;
      var list=d.querySelector('.list'), card=d.querySelector('.card.focused');
      if(!list||!card) return JSON.stringify({none:true});
      var lb=list.getBoundingClientRect(), cb=card.getBoundingClientRect();
      return JSON.stringify({list:{x:lb.left,y:lb.top,r:lb.right,b:lb.bottom},
        card:{x:cb.left,y:cb.top,r:cb.right,b:cb.bottom}, txt:(card.textContent||'').trim().slice(0,10)});
    })()`);
    if (!raw) return bad(tag, "读不到页面");
    const s = JSON.parse(raw);
    if (s.none) {
      // 回到左侧栏也算正常（那边有选中项）
      const rail = await evalJS(c, `(function(){var f=document.getElementById('toolFrame');var d=f&&f.contentDocument;return d?d.querySelectorAll('.railItem.focused').length:-1;})()`);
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
    await sleep(220);
    await check("R4 ↑↓ 第" + (i + 1) + "次下移");
  }
  await shoot(c, "net-bottom");
  for (let i = 0; i < 10; i++) {
    await key(c, "ArrowUp");
    await sleep(200);
    await check("R4 ↑↓ 第" + (i + 1) + "次上移");
  }
  await goHome(c);
}

/* =============================================================
   R5 遥控器：探针/语音/设备区按右不会把焦点切丢
   ============================================================= */
async function R5(c) {
  if (!(await openApp(c, "遥控器", 1600))) return bad("R5 遥控器探针区", "进不去遥控器页");
  // 默认在 probe 区
  await key(c, "ArrowRight");
  await sleep(400);
  const raw = await evalJS(c, `(function(){
    var f=document.getElementById('toolFrame'); var d=f&&f.contentDocument; if(!d) return null;
    return JSON.stringify({rail:d.querySelectorAll('.railItem.focused').length,
      card:d.querySelectorAll('.card.focused').length,
      listCards:d.querySelectorAll('#list .card').length});
  })()`);
  const s = raw ? JSON.parse(raw) : null;
  if (!s) return bad("R5 遥控器探针区", "读不到页面");
  if (s.rail === 1 && s.card === 0) ok("R5 遥控器探针区", "按右保持左侧栏焦点，不切成空列表");
  else bad("R5 遥控器探针区", "rail=" + s.rail + " card=" + s.card + "（应 rail=1 card=0）");
  await goHome(c);
}

/* =============================================================
   R6 遥控器：按键绑定区可以进列表
   ============================================================= */
async function R6(c) {
  if (!(await openApp(c, "遥控器", 1600))) return bad("R6 遥控器绑定区", "进不去遥控器页");
  await key(c, "ArrowDown");   // probe -> bind
  await sleep(260);
  await key(c, "ArrowRight");
  await sleep(400);
  const n = await evalJS(c, `(function(){var f=document.getElementById('toolFrame');var d=f&&f.contentDocument;return d?d.querySelectorAll('#list .card.focused').length:-1;})()`);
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
  const rings = async () => await evalJS(c, `(function(){
    var f=document.getElementById('toolFrame'); var d=f&&f.contentDocument; if(!d) return -1;
    return [].slice.call(d.querySelectorAll('.f')).filter(function(e){
      var r=e.getBoundingClientRect(); return r.width>2&&r.height>2;
    }).length;
  })()`);
  await key(c, "ArrowDown"); await sleep(420);
  let worst = 0, sample = [];
  for (let i = 0; i < 6; i++) {
    const n = await rings();
    sample.push(n);
    if (n > worst) worst = n;
    await key(c, "ArrowDown"); await sleep(320);   // 进/出卡片按钮态
    const n2 = await rings();
    sample.push(n2);
    if (n2 > worst) worst = n2;
    await key(c, "ArrowUp"); await sleep(300);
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
    const raw = await evalJS(c, `(function(){
      var f=document.getElementById('toolFrame'); var d=f&&f.contentDocument; if(!d) return null;
      var card=d.querySelector('.card.f'), strip=card?card.closest('.strip'):null;
      if(!card||!strip) return JSON.stringify({none:true});
      var cb=card.getBoundingClientRect(), sb=strip.getBoundingClientRect();
      return JSON.stringify({card:{y:cb.top,b:cb.bottom,x:cb.left,r:cb.right},
        strip:{y:sb.top,b:sb.bottom,x:sb.left,r:sb.right}, txt:(card.textContent||'').trim().slice(0,8)});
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
   R9 应用在前台时屏保不会开在底下
   （把 saverSec 临时改成 2 秒，只改内存不落盘）
   ============================================================= */
async function R9(c) {
  if (!(await openApp(c, "网络", 1200))) return bad("R9 屏保不抢画面", "进不去网络页");
  const set = await evalJS(c, "(function(){ if(typeof SETTINGS==='undefined'||typeof scheduleIdle!=='function') return 'no-api'; SETTINGS.saverSec=2; scheduleIdle(); return SETTINGS.saverSec; })()");
  if (set === "no-api") {
    notes.push("R9 跳过：拿不到 SETTINGS/scheduleIdle（脚本作用域变了？）");
    await goHome(c);
    return;
  }
  await sleep(4500);   // 远超过 2 秒
  const cls = await evalJS(c, "(function(){var s=document.getElementById('saver');return s?s.className:'';})()");
  if (/\bopen\b/.test(cls)) bad("R9 屏保不抢画面", "应用在前台时屏保还是开了（class='" + cls + "'）");
  else ok("R9 屏保不抢画面", "等 4.5 秒屏保未启动");
  // 复原，避免影响后续用例
  await evalJS(c, "(function(){ SETTINGS.saverSec=60; scheduleIdle(); return 1; })()");
}

/* =============================================================
   R10 返回桌面：壁纸不被重新请求、URL 不变
   ============================================================= */
async function R10(c) {
  await goHome(c);
  await sleep(500);
  const wallOf = `(function(){
    var v=getComputedStyle(document.documentElement).getPropertyValue('--wall');
    var m=/url\\([\"']?([^\"')]+)/.exec(v||'');
    return m?m[1]:'';
  })()`;
  const before = await evalJS(c, wallOf);
  if (!before) return bad("R10 返回不重载壁纸", "读不到 --wall（当前可能不是图片壁纸）");

  if (!(await openApp(c, "网络", 1200))) return bad("R10 返回不重载壁纸", "进不去网络页");

  await c.send("Network.enable").catch(() => {});
  await sleep(300);
  c.events.length = 0;                    // 只观察"返回"这一小段
  await key(c, "Escape");
  await sleep(900);

  const reqs = c.events
    .filter(e => e.method === "Network.requestWillBeSent")
    .map(e => (e.params && e.params.request && e.params.request.url) || "")
    .filter(u => u && (u.indexOf("/u/") >= 0 || /wall/i.test(u)));
  const after = await evalJS(c, wallOf);

  const problems = [];
  if (reqs.length) problems.push("壁纸被重新请求 " + reqs.length + " 次：" + reqs.slice(0, 3).join(" , "));
  if (after !== before) problems.push("壁纸 URL 变了 " + before + " → " + after);
  if (problems.length) bad("R10 返回不重载壁纸", problems.join("；"));
  else ok("R10 返回不重载壁纸", "URL 未变、无新请求");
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
  const gone = await waitFor(c, "(function(){return !document.getElementById('appHost').classList.contains('on');})()", 3000, 40);
  const cost = Date.now() - t0;
  await sleep(700);
  const lt = JSON.parse(await evalJS(c, "JSON.stringify(window.__lt||[])"));
  const focused = await evalJS(c, "document.querySelectorAll('.tile.focused').length");

  const problems = [];
  if (!gone) problems.push("2 秒内应用层没退出");
  else if (cost > 800) problems.push("退出用了 " + cost + "ms（应 <800ms）");
  if (lt.length) problems.push("返回期间有 " + lt.length + " 个长任务：" + lt.slice(0, 3).join(",") + "ms");
  if (focused !== 1) problems.push("桌面选中磁贴数量 = " + focused);
  if (problems.length) bad("R11 返回无卡顿", problems.join("；"));
  else ok("R11 返回无卡顿", "退出 " + cost + "ms，无长任务，焦点已恢复");
  await shoot(c, "home-back");
}

/* =============================================================
   跑
   ============================================================= */
(async () => {
  // 前置检查：服务在不在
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
      ["R7", R7], ["R8", R8], ["R9", R9], ["R10", R10], ["R11", R11]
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
