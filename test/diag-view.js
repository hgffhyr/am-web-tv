/* 验证"设置改成主页内视图"之后：无报错、能挂载、能返回、壁纸全程不变。
   node test/diag-view.js */
const { spawn } = require("child_process");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { decode, grid, dist, lum } = require("./png");

const PORT = Number(process.env.CDP_PORT || 9466);
const BASE = process.env.BASE || "http://127.0.0.1:8787";
const OUT = path.join(__dirname, "..", "out", "view");
const EDGE = [
  "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe",
  "C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe"
].find(p => fs.existsSync(p));
const sleep = ms => new Promise(r => setTimeout(r, ms));

function launch() {
  const ud = path.join(os.tmpdir(), "am-view-" + Math.random().toString(16).slice(2, 8));
  const proc = spawn(EDGE, [
    "--no-first-run", "--no-default-browser-check", "--hide-scrollbars", "--mute-audio",
    `--remote-debugging-port=${PORT}`, `--user-data-dir=${ud}`,
    "--window-size=1600,900", "--window-position=40,30", "--force-device-scale-factor=1",
    BASE + "/"
  ], { stdio: "ignore" });
  return { proc, ud };
}
async function findPage(ms = 25000) {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) {
    try {
      const list = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json();
      const p = list.find(t => t.type === "page" && /^https?:/.test(t.url));
      if (p && p.webSocketDebuggerUrl) return p;
    } catch (e) {}
    await sleep(250);
  }
  throw new Error("连不上 " + PORT);
}
function mkClient(ws) {
  let id = 0; const pending = new Map(); const logs = [];
  ws.addEventListener("message", ev => {
    const m = JSON.parse(ev.data);
    if (m.id && pending.has(m.id)) {
      const { res, rej } = pending.get(m.id); pending.delete(m.id);
      m.error ? rej(new Error(m.error.message)) : res(m.result);
    } else if (m.method === "Runtime.exceptionThrown") {
      logs.push("EXC " + JSON.stringify(m.params.exceptionDetails.exception && m.params.exceptionDetails.exception.description || m.params.exceptionDetails.text).slice(0, 300));
    } else if (m.method === "Runtime.consoleAPICalled" && /error|warn/.test(m.params.type)) {
      logs.push(m.params.type.toUpperCase() + " " + m.params.args.map(a => a.value || a.description || "").join(" ").slice(0, 300));
    } else if (m.method === "Log.entryAdded" && m.params.entry.level === "error") {
      const txt = m.params.entry.text || "";
      if (/favicon\.ico/.test(m.params.entry.url || "") || /favicon/.test(txt)) return;   // 原来就有的 404，不算
      logs.push("LOG " + txt.slice(0, 300));
    }
  });
  return {
    logs,
    send(method, params = {}) {
      const i = ++id;
      return new Promise((res, rej) => {
        pending.set(i, { res, rej });
        ws.send(JSON.stringify({ id: i, method, params }));
        setTimeout(() => { if (pending.has(i)) { pending.delete(i); rej(new Error("超时 " + method)); } }, 45000);
      });
    }
  };
}
const VK = { ArrowLeft: 37, ArrowUp: 38, ArrowRight: 39, ArrowDown: 40, Enter: 13, Escape: 27 };
async function key(c, k) {
  const vk = VK[k] || k.toUpperCase().charCodeAt(0);
  for (const type of ["rawKeyDown", "keyUp"]) {
    await c.send("Input.dispatchKeyEvent", { type, key: k, code: k.length === 1 ? "Key" + k : k, windowsVirtualKeyCode: vk, nativeVirtualKeyCode: vk });
  }
}
async function ev(c, expr) {
  const r = await c.send("Runtime.evaluate", { expression: expr, returnByValue: true, awaitPromise: true });
  if (r.exceptionDetails) throw new Error((r.exceptionDetails.exception && r.exceptionDetails.exception.description) || r.exceptionDetails.text);
  return r.result.value;
}
async function waitFor(c, expr, ms = 10000, step = 100) {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) { try { if (await ev(c, expr)) return true; } catch (e) {} await sleep(step); }
  return false;
}
async function cap(c) { return Buffer.from((await c.send("Page.captureScreenshot", { format: "png" })).data, "base64"); }

const WALL = `(function(){var v=getComputedStyle(document.documentElement).getPropertyValue('--wall');var m=/url\\([\"']?([^\"')]+)/.exec(v||'');return m?m[1]:v;})()`;

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const { proc, ud } = launch();
  const fails = [];
  try {
    const ws = new WebSocket((await findPage()).webSocketDebuggerUrl);
    await new Promise((r, j) => { ws.addEventListener("open", r); ws.addEventListener("error", j); });
    const c = mkClient(ws);
    await c.send("Page.enable"); await c.send("Runtime.enable"); await c.send("Log.enable");
    await sleep(2500);   // 等首帧画完再开始问，别在解析样式的时候抢
    await waitFor(c, "document.querySelectorAll('.tile').length >= 4", 20000);
    await sleep(1500);

    const wall0 = await ev(c, WALL);
    const refBuf = await cap(c);
    fs.writeFileSync(path.join(OUT, "0-desktop.png"), refBuf);
    const ref = decode(refBuf);
    console.log("桌面壁纸 --wall = " + wall0);

    // 进网络
    for (let i = 0; i < 12; i++) {
      if (await ev(c, "document.querySelector('.tile.focused').dataset.name") === "网络") break;
      await key(c, "ArrowRight"); await sleep(140);
    }
    await key(c, "Enter");
    const mounted = await waitFor(c, "document.getElementById('view').classList.contains('on')", 4000);
    await sleep(1500);
    const info = JSON.parse(await ev(c, `(function(){
      var v=document.getElementById('view'), r=v.querySelector('.viewRoot');
      return JSON.stringify({
        on:v.classList.contains('on'), dv:v.getAttribute('data-v'),
        hasRoot:!!r, rail:r?r.querySelectorAll('.railItem').length:0,
        focused:r?r.querySelectorAll('.focused').length:0,
        cards:r?r.querySelectorAll('.card').length:0,
        iframe:!!document.getElementById('toolFrame'),
        wall:(function(){var s=getComputedStyle(document.documentElement).getPropertyValue('--wall');return s.slice(0,60)})()
      });
    })()`));
    console.log("挂载后：" + JSON.stringify(info));
    if (!mounted) fails.push("视图没挂上");
    if (info.dv !== "network") fails.push("data-v 不是 network：" + info.dv);
    if (info.rail !== 3) fails.push("左侧分区数量 = " + info.rail);
    if (info.focused < 1) fails.push("视图里没有选中项");
    if (info.cards < 1) fails.push("列表里没有卡片");
    if (info.iframe) fails.push("还在用 iframe（toolFrame 存在）");
    if (!/d7d62471a1cc/.test(info.wall)) fails.push("视图里壁纸变了：" + info.wall);

    let buf = await cap(c);
    fs.writeFileSync(path.join(OUT, "1-network.png"), buf);
    console.log("网络视图 与桌面差异 " + dist(grid(decode(buf)), grid(ref)).toFixed(1) + "（应明显不同，因为有一层压暗）");

    // 上下走一遍列表，确认没裁切/没丢焦点
    await key(c, "ArrowRight"); await sleep(300);
    for (let i = 0; i < 6; i++) { await key(c, "ArrowDown"); await sleep(200); }
    const geom = JSON.parse(await ev(c, `(function(){
      var r=document.getElementById('view').querySelector('.viewRoot');
      var list=r.querySelector('#list'), card=r.querySelector('.card.focused');
      if(!list||!card) return JSON.stringify({none:true});
      var a=list.getBoundingClientRect(), b=card.getBoundingClientRect();
      return JSON.stringify({list:[Math.round(a.top),Math.round(a.bottom)],card:[Math.round(b.top),Math.round(b.bottom)],
        inView: b.top>=a.top-1 && b.bottom<=a.bottom+1});
    })()`));
    console.log("列表滚动检查：" + JSON.stringify(geom));
    if (geom.none || !geom.inView) fails.push("选中卡片没留在列表可视区内：" + JSON.stringify(geom));
    buf = await cap(c);
    fs.writeFileSync(path.join(OUT, "2-network-scrolled.png"), buf);

    // 返回桌面
    const t0 = Date.now();
    await key(c, "Escape");
    const closed = await waitFor(c, "(function(){return !document.getElementById('view').classList.contains('on');})()", 3000, 30);
    const cost = Date.now() - t0;
    await sleep(500);
    const after = JSON.parse(await ev(c, `(function(){
      var v=document.getElementById('view');
      return JSON.stringify({on:v.classList.contains('on'), html:v.innerHTML.length,
        wall:(function(){var s=getComputedStyle(document.documentElement).getPropertyValue('--wall');var m=/url\\([\"']?([^\"')]+)/.exec(s||'');return m?m[1]:s})(),
        focused:document.querySelectorAll('.tile.focused').length});
    })()`));
    console.log("返回后：" + JSON.stringify(after) + "  用时 " + cost + "ms");
    if (!closed) fails.push("返回没关掉视图");
    if (after.html) fails.push("视图 DOM 没清空，残留 " + after.html + " 字节");
    if (after.wall !== wall0) fails.push("返回后壁纸变了：" + wall0 + " → " + after.wall);
    if (after.focused !== 1) fails.push("桌面选中磁贴数量 = " + after.focused);

    // 连拍 6 帧看有没有换脸
    const seq = [];
    for (let i = 0; i < 6; i++) {
      const b = await cap(c);
      const img = decode(b);
      seq.push({ L: +lum(img).toFixed(1), d: +dist(grid(img), grid(ref)).toFixed(1) });
      fs.writeFileSync(path.join(OUT, "3-back-" + i + ".png"), b);
      await sleep(80);
    }
    console.log("返回后亮度/差异：" + seq.map(s => s.L + "/" + s.d).join("  "));
    if (seq.some(s => s.d > 6)) fails.push("返回后画面与桌面有差异：" + JSON.stringify(seq));

    // 遥控器视图
    await ev(c, "window.VIEWS && window.VIEWS.remote && 1");
    await ev(c, "openView('remote','遥控器')");
    await sleep(900);
    const rinfo = JSON.parse(await ev(c, `(function(){
      var v=document.getElementById('view'), r=v.querySelector('.viewRoot');
      return JSON.stringify({dv:v.getAttribute('data-v'), rail:r.querySelectorAll('.railItem').length,
        focused:r.querySelectorAll('.focused').length, cards:r.querySelectorAll('.card').length});
    })()`));
    console.log("遥控器视图：" + JSON.stringify(rinfo));
    if (rinfo.dv !== "remote" || rinfo.rail !== 4) fails.push("遥控器视图挂载异常：" + JSON.stringify(rinfo));
    await key(c, "ArrowDown"); await sleep(250);
    await key(c, "ArrowRight"); await sleep(300);
    const rbind = await ev(c, "document.querySelectorAll('#view .card.focused').length");
    console.log("遥控器 ↓ 到绑定区再 → 的选中行：" + rbind);
    if (rbind !== 1) fails.push("遥控器绑定区进列表后没有选中行 = " + rbind);
    fs.writeFileSync(path.join(OUT, "4-remote.png"), await cap(c));
    await key(c, "Escape"); await sleep(500);
    const rclosed = await ev(c, "!document.getElementById('view').classList.contains('on')");
    if (!rclosed) fails.push("遥控器视图没关掉");

    // 冷启动壁纸：每帧记 --wall，看首帧画的是不是"别人的壁纸"
    await c.send("Page.addScriptToEvaluateOnNewDocument", {
      // 用 setTimeout 而不是 rAF：窗口被挡住/后台时 rAF 会被节流到不跑
      source: `window.__wallSeq=[];(function loop(){
        try{
          var v=getComputedStyle(document.documentElement).getPropertyValue('--wall')||'(empty)';
          if(window.__wallSeq[window.__wallSeq.length-1]!==v) window.__wallSeq.push(v);
        }catch(e){}
        setTimeout(loop, 16);
      })();`
    });

    // ① 有缓存：从第一帧就应该是用户的图
    await sleep(200);
    await c.send("Page.reload", { ignoreCache: false });
    await waitFor(c, "document.querySelectorAll('.tile').length >= 4", 15000);
    await sleep(1200);
    const seqCached = JSON.parse(await ev(c, "JSON.stringify(window.__wallSeq||[])"));
    const firstReal = v => (v || []).filter(x => x && x !== '(empty)')[0] || '';
    console.log("\n有缓存冷启动 --wall 变化序列：");
    seqCached.forEach((v, i) => console.log("  " + (i === 0 ? "最早" : "第" + i + "次变化") + "  " + v.slice(0, 70)));
    console.log("  首个非空值：" + (firstReal(seqCached) || "(一直为空)"));
    if (seqCached.some(v => /wall\.png/.test(v))) fails.push("冷启动画过内置 /wall.png");
    if (!/d7d62471a1cc/.test(firstReal(seqCached))) fails.push("首个真正画上去的壁纸不是用户的：" + firstReal(seqCached));

    // ② 清缓存：首帧应该是纯底色，不能先画 /wall.png
    await ev(c, "localStorage.removeItem('amWall')");
    await c.send("Page.reload", { ignoreCache: false });
    await waitFor(c, "document.querySelectorAll('.tile').length >= 4", 15000);
    await sleep(1200);
    const seqCold = JSON.parse(await ev(c, "JSON.stringify(window.__wallSeq||[])"));
    console.log("\n无缓存冷启动 --wall 变化序列：");
    seqCold.forEach((v, i) => console.log("  " + (i === 0 ? "最早" : "第" + i + "次变化") + "  " + v.slice(0, 70)));
    console.log("  首个非空值：" + (firstReal(seqCold) || "(一直为空)"));
    if (seqCold.some(v => /wall\.png/.test(v))) fails.push("无缓存冷启动画了 /wall.png");
    if (!/d7d62471a1cc/.test(firstReal(seqCold))) fails.push("无缓存时首个真正画上去的壁纸不是用户的：" + firstReal(seqCold));
    await ev(c, "localStorage.removeItem('amWall')");

    console.log("\n控制台报错：" + (c.logs.length ? "\n  " + c.logs.join("\n  ") : "无"));
    if (c.logs.length) fails.push("有 " + c.logs.length + " 条控制台报错/异常");

    console.log("\n================ 结果 ================");
    if (fails.length) { fails.forEach(f => console.log("  ✗ " + f)); process.exitCode = 1; }
    else console.log("  全部通过");
    console.log("截图在 " + OUT);
  } finally {
    try { proc.kill(); } catch (e) {}
    try { fs.rmSync(ud, { recursive: true, force: true }); } catch (e) {}
  }
})();
