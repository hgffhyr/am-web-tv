/* AM for TV · Web —— 交互层
   遥控器模型（对应 am_atv 的 tv-navigation）：
     顶部胶囊 ↔ 内容货架：←→ 行内移动，↑↓ 换行/回导航，↑ 到导航栏
     Enter 短按 = 打开；长按 = 呼出操作菜单（原版是长按确认）
     Esc 逐层返回；播放页 ←→ 切控制、Enter 执行、Esc 收起
*/
(function () {
  "use strict";

  var $ = function (s, r) { return (r || document).querySelector(s); };
  var $$ = function (s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); };

  var state = {
    mode: "grid",     // grid | detail | player | menu | queue | search | plist | quit
    row: 0,           // 0 = 顶部导航，1..n = 货架
    col: 0,
    wantCol: 0,       // 纵向移动时想回到的列（TV 式：行短了也不丢列）
    act: 0,           // 详情页操作按钮
    tr: -1,           // 详情页曲目
    ctrl: 3,          // 播放页控制按钮（0 ☆ / 1 ⏮ / 2 ⏸ / 3 ⏭ / 4 歌词）
    mi: 0,            // 菜单项
    qi: 0,            // 待播清单项
    tab: 0,
    qFocus: false,    // 焦点是否停在歌名行右侧的清单键上
    collapsed: false, // 播放页控制栏是否收起
    zone: "ctrl",     // 播放页焦点区：ctrl | lyrics
    ctrlVisible: false // 播放页是否显示控制栏焦点：默认隐藏，鼠标悬停/键盘操作才亮
  };

  var DATA = null;
  /* 用户长按取消掉的磁贴：只记卡片 id，下次进页面在渲染阶段直接过滤。
     不动服务端数据，也不影响播放列表/资料库里的原始条目。 */
  var HIDDEN_KEY = "amHiddenCards";
  var hiddenCards = (function () {
    try {
      var a = JSON.parse(localStorage.getItem(HIDDEN_KEY) || "[]");
      return Array.isArray(a) ? a.map(String) : [];
    } catch (e) { return []; }
  })();
  var hiddenSet = Object.create(null);
  hiddenCards.forEach(function (id) { hiddenSet[id] = true; });
  function cardHidden(id) { return !!hiddenSet[String(id || "")]; }
  function saveHidden() {
    try { localStorage.setItem(HIDDEN_KEY, JSON.stringify(hiddenCards)); } catch (e) {}
  }
  // 右下角的 build 串已去掉：电视上不需要看到版本号
  var LYRC_HOME = null;   // 歌词原本所在的右栏容器，全屏歌词普完要放回去
  var rows = [];
  var FLOW = { items: [], active: false };
  var noGridScroll = false;   // 左键点卡片只激活，不因为重画焦点去挪页面位置
  var noDetailScroll = false; // 鼠标悬停只换焦点，曲目列表不跟鼠标滚；上下只走滚轮
  var inner = $("#inner");
  var scroller = $("#scroller");
  var audio = $("#au");
  audio.addEventListener("playing", function () {
    var t = queue[qi];
    if (t) t._audioRetry = false;      // 真的出声了，下一次失败仍允许重试一次
  });
  var queue = [];
  var qi = -1;
  var lyricLines = [];
  var menuTarget = null;

  /* ---------------- 工具 ---------------- */
  /* w 交给服务端按封面 CDN 的规则缩图；不传则保持原图。 */
  function proxy(u, w) {
    return "/img?u=" + encodeURIComponent(u || "") + (w ? "&w=" + w : "");
  }
  /* 从卡片 DOM 反解原始封面 URL。之前的 src 是 /img?u=...&w=480，
     直接 replace("/img?u=","") 会把 &w=480 留在 URL 里，播放页/播放列表
     再按这个坏 URL 取图就只剩空白。新渲染优先读 data-art；旧 DOM 用正则
     截到第一个 &，兼容带查询串的网易云/Apple 封面。 */
  function artFromImg(img) {
    if (!img) return "";
    var raw = img.getAttribute("data-art");
    if (raw) return raw;
    var src = img.getAttribute("src") || "";
    var m = src.match(/^\/img\?u=([^&]+)/);
    return m ? decodeURIComponent(m[1]) : src;
  }
  /* ---------------- 按键音（和 Aerial 主页同一套 blip） ---------------- */
  var ACTX = null, SND = { on: true, vol: 75 };
  function sndWarm() {
    if (ACTX || !SND.on) return;
    try {
      ACTX = new (window.AudioContext || window.webkitAudioContext)();
      if (ACTX.state === "running") ACTX.suspend().catch(function () {});
    } catch (e) { ACTX = null; }
  }
  function blip(freq, dur, amp) {
    if (!SND.on || !(SND.vol > 0)) return;
    try {
      if (!ACTX) ACTX = new (window.AudioContext || window.webkitAudioContext)();
      if (ACTX.state === "suspended") ACTX.resume().catch(function () {});
      var o = ACTX.createOscillator(), g = ACTX.createGain();
      o.type = "sine"; o.frequency.value = freq;
      g.gain.setValueAtTime((amp || 0.125) * (SND.vol / 100), ACTX.currentTime);
      g.gain.exponentialRampToValueAtTime(0.0008, ACTX.currentTime + (dur || 0.07));
      o.connect(g); g.connect(ACTX.destination);
      o.start(); o.stop(ACTX.currentTime + (dur || 0.07));
    } catch (e) {}
  }
  var sndMove = function () { blip(1320, .05); };
  var sndSelect = function () { blip(880, .11); };
  var sndBack = function () { blip(560, .1); };
  /* 顶到边界：低频闷响，比移动音低一大截，一听就知道"到底了" */
  var sndEdge = function () { blip(190, .13, .17); };

  /* 边界反馈：元素上闪一圈青边，跟音效同时发生 */
  function bumpEdge(el) {
    if (!el || !el.classList) return;
    el.classList.remove("bump");
    void el.offsetWidth;
    el.classList.add("bump");
    clearTimeout(bumpEdge._t);
    bumpEdge._t = setTimeout(function () { el.classList.remove("bump"); }, 220);
  }

  function toast(msg) {
    var t = $("#toast");
    if (!t) return;
    // 顶部不再弹任何东西：普通确认放右下角、900ms 就散；
    // 只有"失败 / 没有 / 还没"这类真错误才去底部居中、留 2500ms
    var isErr = /失败|错误|没有|还没|连接不上|没连上|不可用|不支持/.test(String(msg));
    t.textContent = msg;
    t.classList.toggle("err", isErr);
    t.classList.add("on");
    clearTimeout(toast._t);
    toast._t = setTimeout(function () { t.classList.remove("on"); }, isErr ? 2500 : 900);
  }
  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"]/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c];
    });
  }
  /* 面板统一的进出场：开的时候清掉残留的 out，关的时候先挂 out 播淡出，
     200ms 后再把 on 摘掉（跟播放列表一个路子） */
  /* 面板统一的进出场：全屏页面一律 cross-dissolve（.34s，Apple 曲线）。
     进来时给 body 挂 sheet-open，把底下那层一起压暗、退后半步——两层同时
     变化才是交叉淡化；只让新页淡入会显得"生硬地糊上来"。
     退场定时器不能短于动画（340ms），否则 .on 被提前摘掉，画面直接断在半路 */
  var panelTimers = {};
  /* 从磁贴长出来：把整页按"源元素的矩形 → 全屏"做一次 FLIP，
     视觉上就是 tvOS 那种从卡片里弹出来的效果，而不是整页平移。
     走 CSS 动画 + CSS 变量（WAAPI 在这里会被 JS 里后续的 style/class 操作打断）：
     加 .tilepush 关掉默认的 pushIn，演完摘掉，下次从别处进来还是 pushIn。 */
  function tilePush(el, srcEl) {
    if (!el || !srcEl) return false;
    if (window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches) return false;
    var pr = el.getBoundingClientRect();
    var sr = srcEl.rect || srcEl.getBoundingClientRect();
    if (!pr.width || !pr.height || !sr.width || !sr.height) return false;
    var dx = (sr.left + sr.width / 2) - (pr.left + pr.width / 2);
    var dy = (sr.top + sr.height / 2) - (pr.top + pr.height / 2);
    var s = Math.max(sr.width / pr.width, sr.height / pr.height, 0.04);
    el.style.setProperty("--tile-x", dx.toFixed(1) + "px");
    el.style.setProperty("--tile-y", dy.toFixed(1) + "px");
    el.style.setProperty("--tile-s", s.toFixed(4));
    el.classList.remove("tilepush");
    void el.offsetWidth;              /* 让上一次的动画先落地，class 重新起播 */
    el.classList.add("tilepush");
    clearTimeout(el._tileT);
    el._tileT = setTimeout(function () {
      /* 摘掉 .tilepush 后，默认的 pushIn 会从 0% 重新起播——表现为整页再淡入一遍，
         也就是"闪一帧音乐主页"。补一个 .settled 把默认动画钉死，
         等下一次真正从这个来源以外的地方打开时（panelIn 里 !wasOn）再放开 */
      el.classList.remove("tilepush");
      el.classList.add("settled");
      el.style.removeProperty("--tile-x");
      el.style.removeProperty("--tile-y");
      el.style.removeProperty("--tile-s");
    }, 520);
    return true;
  }

  function panelIn(id, srcEl) {
    var el = document.getElementById(id);
    if (!el) return;
    clearTimeout(panelTimers[id]);
    var wasOn = el.classList.contains("on");
    el.classList.remove("out");
    if (!wasOn) el.classList.remove("settled");   /* 新一次打开：允许默认 pushIn 起播 */
    el.classList.add("on");
    /* 已经在这一层里换内容（播放页里切下一首、详情页里换专辑）就不要 FLIP，
       否则整页会按那颗按钮的尺寸缩一下，看着像闪 */
    if (srcEl && !wasOn) tilePush(el, srcEl);
    document.body.classList.add("sheet-open");
  }
  function panelOut(id, ms) {
    var el = document.getElementById(id);
    if (!el || !el.classList.contains("on")) return;
    el.classList.add("out");
    /* 退场必须和底层同步反向：立刻放开 sheet-open，两层同时淡化。
       以前等 380ms 再放开，中间会有"先黑一下再亮回来"的顿挫 */
    var others = ["detail", "player", "library", "account", "menu"].filter(function (x) {
      var o = x !== id && document.getElementById(x);
      return o && o.classList.contains("on");
    });
    if (!others.length) document.body.classList.remove("sheet-open");
    clearTimeout(panelTimers[id]);
    panelTimers[id] = setTimeout(function () {
      el.classList.remove("on", "out");
      el.classList.remove("settled");
    }, Math.max(ms || 0, 380));
  }
  function fmt(s) { s = Math.max(0, Math.round(s || 0)); return Math.floor(s / 60) + ":" + String(s % 60).padStart(2, "0"); }
  function artOf(obj) { return (obj && obj.artwork && obj.artwork.url) || ""; }

  /* 封面取色：图片经同源代理，画到 canvas 取平均色 + 一组配色 */
  var tintCache = {};
  var paletteCache = {};
  var auraSrc = "";

  /* 从像素里挑 3 个颜色：平均色 + 两个饱和色（主色通道不同的那种） */
  function palettize(d) {
    var r = 0, g = 0, b = 0, n = 0;
    var best = null, second = null;
    for (var i = 0; i < d.length; i += 4) {
      var R = d[i], G = d[i + 1], B = d[i + 2];
      r += R; g += G; b += B; n++;
      var mx = Math.max(R, G, B), mn = Math.min(R, G, B);
      var score = (mx - mn) / 255 * (mx / 255);          // 饱和 × 明亮
      var main = mx === R ? 0 : (mx === G ? 1 : 2);
      if (!best || score > best.s) { second = best; best = { s: score, R: R, G: G, B: B, main: main }; }
      else if (!second || score > second.s) { if (!best || main !== best.main) second = { s: score, R: R, G: G, B: B, main: main }; }
    }
    r = Math.round(r / n); g = Math.round(g / n); b = Math.round(b / n);
    var c1 = [r, g, b];
    var c2 = best ? [best.R, best.G, best.B] : [r, g, b];
    var c3 = second ? [second.R, second.G, second.B] : [r * .7 | 0, g * .7 | 0, (b * .9 + 30) | 0];
    // 拉高饱和 + 提亮，不然灰封面在背景里几乎看不出颜色
    var lift = function (c, k) {
      var m = (c[0] + c[1] + c[2]) / 3;
      return c.map(function (v) {
        return Math.max(0, Math.min(255, Math.round(m + (v - m) * 1.75 * k + 24)));
      }).join(",");
    };
    return [lift(c1, .95), lift(c2, 1.05), lift(c3, 1.0)];
  }

  function setAura(colors) {
    var root = document.documentElement;
    root.style.setProperty("--a1", "rgb(" + colors[0] + ")");
    root.style.setProperty("--a2", "rgb(" + colors[1] + ")");
    root.style.setProperty("--a3", "rgb(" + colors[2] + ")");
  }

  /* 取色统一用 16×16 采样，坏图/跨域失败返回 null */
  function palFromImg(im) {
    try {
      var c = document.createElement("canvas");
      c.width = c.height = 16;
      var ctx = c.getContext("2d");
      ctx.drawImage(im, 0, 0, 16, 16);
      return palettize(ctx.getImageData(0, 0, 16, 16).data);
    } catch (e) { return null; }
  }

  /* 跟随当前播放中的封面换色（art 传原始封面 URL，缓存也按原始 URL 记）。
     修 bug：切歌后原本要等 1024 大图 onload 才换 --a1~--a3，加载期间背景动画
     还在用上一首的配色；图加载失败更是永远卡在上一首。现在：
     ① 同封面已在页面上有解码好的缩略图（列表/卡片）→ 立即同步取色；
     ② 没命中先切中性占位色（不再挂着上一首），同时用 128 缩略图取色，失败退回 1024 原图；
     ③ 旧请求回来时 auraSrc 已经变了，直接丢弃，不覆盖新歌。 */
  function followAura(art) {
    if (!art || art === auraSrc) return;
    auraSrc = art;
    if (paletteCache[art]) { setAura(paletteCache[art]); return; }
    var imgs = document.querySelectorAll("img[data-art]");
    for (var i = 0; i < imgs.length; i++) {
      if (imgs[i].getAttribute("data-art") === art && imgs[i].complete && imgs[i].naturalWidth) {
        var p0 = palFromImg(imgs[i]);
        if (p0) { paletteCache[art] = p0; setAura(p0); return; }
      }
    }
    setAura(["58,58,66", "52,54,66", "48,58,62"]);
    var im = new Image();
    im.onload = function () {
      if (auraSrc !== art) return;
      var pal = palFromImg(im);
      if (!pal) return;
      paletteCache[art] = pal;
      setAura(pal);
    };
    im.onerror = function () {
      if (auraSrc !== art) return;
      var im2 = new Image();
      im2.onload = function () {
        if (auraSrc !== art) return;
        var pal = palFromImg(im2);
        if (!pal) return;
        paletteCache[art] = pal;
        setAura(pal);
      };
      im2.src = proxy(art, 1024);
    };
    im.src = proxy(art, 128);
  }

  /* 卡片 info 的 tint 只给“当前焦点卡”算：78 张 1080px 封面一次性
     drawImage + getImageData 会把首次进音乐的主线程卡出 100ms 级长任务。
     非焦点卡的 .wash 已经是同一张封面的模糊图，颜色够用；焦点卡等到
     自己的 480px 封面加载完再取一次色，只算一张，代价可以忽略。 */
  function applyTint(imgEl, cardEl) {
    var src = imgEl.getAttribute("src");
    if (!src) return;
    if (tintCache[src]) {
      cardEl.style.setProperty("--tint", tintCache[src]);
      return;
    }
    var paint = function () {
      try {
        var c = document.createElement("canvas");
        c.width = c.height = 12;
        var ctx = c.getContext("2d");
        ctx.drawImage(imgEl, 0, 0, 12, 12);
        var d = ctx.getImageData(0, 0, 12, 12).data;
        var r = 0, g = 0, b = 0, n = 0;
        for (var i = 0; i < d.length; i += 4) { r += d[i]; g += d[i + 1]; b += d[i + 2]; n++; }
        r = Math.round(r / n); g = Math.round(g / n); b = Math.round(b / n);
        var rgb = (r * .62 | 0) + "," + (g * .62 | 0) + "," + (b * .62 | 0);
        tintCache[src] = rgb;
        cardEl.style.setProperty("--tint", rgb);
        paletteCache[artFromImg(imgEl)] = palettize(d);
      } catch (e) { /* 跨域失败就保持默认灰 */ }
    };
    if (imgEl.complete && imgEl.naturalWidth) paint();
    else imgEl.addEventListener("load", paint, { once: true });
  }

  /* ---------------- 渲染 ---------------- */
  function cardHTML(it, i, j) {
    var a = it.attributes || {};
    var art = artOf(a);
    return '<div class="card" data-row="' + (j + 1) + '" data-col="' + i + '" data-id="' + esc(it.id) + '">' +
      '<div class="art"><img decoding="async" loading="eager" fetchpriority="' + (j < 2 ? "high" : "low") + '" src="' + proxy(art, 480) + '" data-art="' + esc(art) + '" alt=""></div>' +
      '<div class="info"><div class="wash" style="background-image:url(' + proxy(art, 96) + ')"></div>' +
      '<div class="t">' + esc(a.name) + '</div>' +
      '<div class="s">' + esc(a.artistName || a.curatorName || "") + '</div></div></div>';
  }

  function trackHTML(it, i, j) {
    var a = it.attributes || {};
    var art = artOf(a);
    return '<div class="trow" data-row="' + (j + 1) + '" data-col="' + i + '" data-id="' + esc(it.id) + '">' +
      '<div class="no">' + (i + 1) + '</div>' +
      '<div class="art"><img decoding="async" loading="eager" fetchpriority="' + (j < 2 ? "high" : "low") + '" src="' + proxy(art, 128) + '" data-art="' + esc(art) + '" alt=""></div>' +
      '<div class="meta"><div class="t">' + esc(a.name) + '</div>' +
      '<div class="s">' + esc(a.artistName || a.albumName || "") + '</div></div></div>';
  }

  /* 内容区 push/pop：搜索/返回只换 #inner，不整页重绘。
     tvOS 的换页不是两张长列表互相透视，而是旧层先退出、新层后推进：
     旧内容克隆成残影向左（或向右）轻移并快速淡出，新内容从反方向 2.6% 处推进来。
     位移量/曲线沿用 pushIn / pushOut；只动 translate/opacity，不碰 #inner 的 transform，
     纵向滚动引擎仍然独占 transform。 */
  var contentSwapT = 0;
  var SWAP_IN = ["swap-in-fwd", "swap-in-back"];
  function swapInnerContent(apply, animate, dir) {
    if (!animate || !inner || !scroller ||
        (window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches)) {
      apply();
      return;
    }
    $$(".content-ghost", scroller).forEach(function (el) { el.remove(); });
    clearTimeout(contentSwapT);
    SWAP_IN.forEach(function (c) { inner.classList.remove(c); });
    var fwd = dir !== -1;
    if (inner.firstElementChild) {
      var ghost = inner.cloneNode(true);
      ghost.removeAttribute("id");
      ghost.classList.add("inner-ghost");
      ghost.classList.remove.apply(ghost.classList, SWAP_IN);
      ghost.style.width = "100%";
      ghost.style.transform = inner.style.transform || "translate3d(0,0,0)";
      var wrap = document.createElement("div");
      wrap.className = "content-ghost " + (fwd ? "swap-out-fwd" : "swap-out-back");
      wrap.setAttribute("aria-hidden", "true");
      wrap.appendChild(ghost);
      scroller.appendChild(wrap);
    }
    apply();
    SWAP_IN.forEach(function (c) { inner.classList.remove(c); });
    void inner.offsetWidth;
    inner.classList.add(fwd ? "swap-in-fwd" : "swap-in-back");
    contentSwapT = setTimeout(function () {
      $$(".content-ghost", scroller).forEach(function (el) { el.remove(); });
      SWAP_IN.forEach(function (c) { inner.classList.remove(c); });
    }, 480);
  }

  /* iframe 在桌面里是隐藏时加载的：Chromium 对 loading="lazy" 的封面会停在
     complete=true / naturalWidth=0，等音乐壳真正显示出来也不会补拉，整页就只剩
     黑底和破图。渲染后统一改 eager；已经失败过的清一次 src 强制重新请求。 */
  function primeCoverImg(img) {
    if (!img) return;
    /* 只在确实不是 eager 时才写 loading：重复写同一个属性在 Chromium 里也会
       触发图片重新加载，把还在排队的请求 abort 掉。 */
    if (img.loading !== "eager") img.loading = "eager";
    /* 流动墙（primary / ghost）由 renderFlow 自己按可见段先拉主段、900ms 后复用缓存
       补镜像段；这里再扫一遍会把排队中的低优先级图 abort 掉并重新排队。 */
    if (img.closest && img.closest(".flow-mode")) return;
    if (img.complete && !img.naturalWidth) {
      var src = img.getAttribute("src");
      if (src) { img.removeAttribute("src"); img.src = src; }
    }
  }

  function retryBrokenCovers(root) {
    if (!root) return;
    $$("img", root).forEach(primeCoverImg);
  }

  /* 主页流动墙的 primary 封面本身已经是 loading="eager"，这里不再重复写 loading，
     也绝不重挂 src：低优先级图在排队时也会短暂 complete=true / naturalWidth=0。 */
  function primeFlowImg(img) {
    if (img && img.loading !== "eager") img.loading = "eager";
  }

  /* 等一张封面真正加载并解码完成；坏图放行，避免个别坏封面卡住进入。
     load/error 必须在当前这次请求上监听，最长由外层 waitFlowCovers 兜底。 */
  function waitCoverReady(img) {
    return new Promise(function (resolve) {
      var done = false, timer = 0, retried = false;
      function cleanup() {
        clearTimeout(timer);
        img.removeEventListener("load", loaded);
        img.removeEventListener("error", failed);
      }
      function fin() {
        if (done) return;
        done = true;
        cleanup();
        resolve();
      }
      function loaded() {
        if (done) return;
        if (img.naturalWidth <= 0) return;
        if (img.decode) img.decode().then(fin, fin);
        else fin();
      }
      function retryOnce() {
        if (done) return;
        if (retried) { fin(); return; }
        retried = true;
        var src = img.getAttribute("src");
        if (!src) { fin(); return; }
        img.removeAttribute("src");
        img.src = src;
      }
      function failed() {
        if (done) return;
        retryOnce();
      }
      function checkDeferred() {
        /* 有些浏览器对还在排队的低优先级图会先给 complete=true / naturalWidth=0；
           给足排队时间（5s），期间 load 会正常触发；到点仍无尺寸才按坏图放行。 */
        clearTimeout(timer);
        timer = setTimeout(function () {
          if (done) return;
          if (img.complete && img.naturalWidth > 0) loaded();
          else if (img.complete) fin();
        }, 5000);
      }
      primeFlowImg(img);
      if (img.complete && img.naturalWidth > 0) { loaded(); return; }
      img.addEventListener("load", loaded);
      img.addEventListener("error", failed);
      if (img.complete) checkDeferred();
    });
  }

  /* 主页流动墙首屏可见段（primary）的封面全部 ready 后再放行进入；
     屏幕外镜像段复用同一批 URL 缓存，不重复等。最长 12s，防止个别坏图永远卡住。 */
  function waitFlowCovers(maxMs) {
    var imgs = $$(".flow-seg-primary img", inner);
    if (!imgs.length) return Promise.resolve();
    return new Promise(function (resolve) {
      var done = false, left = imgs.length;
      var timer = setTimeout(fin, maxMs || 12000);
      function fin() { if (done) return; done = true; clearTimeout(timer); resolve(); }
      function one() { if (done) return; if (--left <= 0) fin(); }
      imgs.forEach(function (img) { waitCoverReady(img).then(one); });
    });
  }

  function renderShelves(shelves, opts) {
    var html = "";
    var rowIndex = 0;
    shelves.forEach(function (s, j) {
      if (!s || !s.items || !s.items.length) return;
      var isList = s.style === "list";
      /* 磁贴只过滤卡片；搜索结果 / 歌曲行（list、stack）保持原样 */
      var items = (s.stack || isList) ? s.items : s.items.filter(function (it) {
        return !cardHidden(it && it.id);
      });
      if (!items.length) return;
      /* data-row 必须是「可见货架」的连续序号：前面有货架被全部隐藏时，
         不能继续沿用原始 j，否则鼠标 hover 会指到不存在的行。 */
      var sj = rowIndex++;
      html += '<section class="shelf">';
      html += '<div class="shelf-head"><h2>' + esc(s.title) + '</h2><span>' + esc(s.note || "") + '</span>';
      if (!s.stack) {
        html += '<div class="shelf-nav">' +
          '<button class="navCap" data-dir="-1" tabindex="-1" aria-label="向左滚动">' +
            '<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M15 4 7 12l8 8" stroke="currentColor" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round"/></svg>' +
          '</button>' +
          '<button class="navCap" data-dir="1" tabindex="-1" aria-label="向右滚动">' +
            '<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M9 4l8 8-8 8" stroke="currentColor" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round"/></svg>' +
          '</button>' +
        '</div>';
      }
      html += '</div>';
      if (s.stack) {
        /* 竖排歌单：一首一行（搜索结果用），上下键换歌 */
        html += '<div class="stack" data-shelf="' + sj + '">';
        items.forEach(function (it, i) { html += trackHTML(it, i, sj); });
      } else {
        html += '<div class="row" data-shelf="' + sj + '">';
        items.forEach(function (it, i) { html += isList ? trackHTML(it, i, sj) : cardHTML(it, i, sj); });
      }
      html += "</div></section>";
    });
    var apply = function () {
      FLOW.active = false;
      inner.classList.remove("flow-mode");
      inner.innerHTML = html;
      inner.dataset.ty = "0";
      inner.style.transform = "translate3d(0,0,0)";
      if (innerScroll) { innerScroll.jumpTo(0); innerScroll = null; }
      rowScrolls.clear();
      $$("img", inner).forEach(primeCoverImg);
      /* 首屏刚插进 DOM 时图还没"失败"，上面的 complete 判断抓不到；
         下一拍再扫一遍，专门救 iframe 隐藏期间被 Chromium 丢掉的封面。 */
      setTimeout(function () { retryBrokenCovers(inner); }, 360);
      buildRows();
      requestAnimationFrame(syncShelfNavs);
      if (opts && opts.after) opts.after();
    };
    swapInnerContent(apply, opts && opts.animate, opts && opts.dir);
  }

  /* ---------------- 首页流动歌曲墙 ----------------
     iPhone Duo 下半屏那套「一整面封面在流动」：三行圆角方形专辑封面首尾相接，
     每行一条独立匀速轨道（全屏方向一致、速度略有差异形成轻微视差），
     两段完全相同的轨道做无缝循环；封面只有图，悬停/聚焦才浮出歌名歌手，
     点击任意一张直接播放（队列 = 首页融合后的全部歌曲）。 */
  function flowCardHTML(it, idx, row, col, ghost) {
    var a = (it && it.attributes) || {};
    var art = artOf(a);
    var src = proxy(art, 360);
    return '<div class="flow-card' + (ghost ? ' is-ghost' : '') + '" role="button" tabindex="-1"' +
      (ghost ? ' aria-hidden="true"' : '') +
      ' data-row="' + (row + 1) + '" data-col="' + col + '" data-idx="' + idx + '" data-id="' + esc(it.id) + '"' +
      ' aria-label="' + esc((a.name || "") + (a.artistName ? " - " + a.artistName : "")) + '">' +
      (ghost
        ? '<img decoding="async" loading="lazy" data-src="' + src + '" data-art="' + esc(art) + '" alt="">'
        : '<img decoding="async" loading="eager" fetchpriority="high" src="' + src + '" data-art="' + esc(art) + '" alt="">') +
      '<div class="flow-info"><div class="t">' + esc(a.name || "") + '</div><div class="s">' + esc(a.artistName || a.albumName || "") + '</div></div></div>';
  }

  function renderFlow(flow, opts) {
    var items = (flow && flow.items) || [];
    if (!items.length) { FLOW.active = false; return; }
    FLOW.items = items;
    var ROWS_N = 3;
    /* 轮询分配到三行：相邻两张来自不同歌单，墙面颜色/风格更均匀 */
    var rowIdx = [[], [], []];
    items.forEach(function (_, i) { rowIdx[i % ROWS_N].push(i); });
    /* 行首负偏移让三行错位，像视频里那样两侧都有半张封面被裁切 */
    var shifts = [12, -96, -48];   // 行首错位：三行起点不同、两侧自然裁切；首张卡保持可见
    var speeds = [15.5, 14.25, 15];   // px/s：原速度（31 / 28.5 / 30）的一半，慢速环境流动
    var html = '<div class="flow-wall">';
    for (var r = 0; r < ROWS_N; r++) {
      var ids = rowIdx[r];
      if (!ids.length) continue;
      var segW = ids.length * (300 + 16);
      var dur = Math.max(90, segW / speeds[r]).toFixed(1) + "s";
      var primary = "", ghost = "";
      ids.forEach(function (gi, k) { primary += flowCardHTML(items[gi], gi, r, k, false); });
      ids.forEach(function (gi, k) { ghost += flowCardHTML(items[gi], gi, r, ids.length + k, true); });
      /* 三行统一向右（轨道 -50% → 0，ghost 在左、primary 在右起步）；
         都从 primary 开始可见，首屏只抢可见的 72 张，镜像段 900ms 后复用缓存。 */
      var segs = '<div class="flow-seg flow-seg-ghost" aria-hidden="true">' + ghost + '</div>' +
        '<div class="flow-seg flow-seg-primary">' + primary + '</div>';
      html += '<div class="flow-row flow-r' + r + '" style="margin-left:' + shifts[r] + 'px;animation-duration:' + dur + '">' +
        segs + '</div>';
    }
    html += '</div>';
    var apply = function () {
      FLOW.active = true;
      inner.classList.add("flow-mode");
      inner.innerHTML = html;
      inner.dataset.ty = "0";
      inner.style.transform = "translate3d(0,0,0)";
      if (innerScroll) { innerScroll.jumpTo(0); innerScroll = null; }
      rowScrolls.clear();
      /* 首屏只拉屏幕内可见的主段（每行 24 张，共 72 张）；左侧屏幕外的镜像段
         稍后用同一 URL 命中缓存补上，避免 144 个请求同时排队把后面的行饿死 */
      var primeFlow = function () {
        $$(".flow-seg-primary img", inner).forEach(primeFlowImg);
      };
      var fillFlowGhost = function () {
        $$(".flow-seg-ghost img", inner).forEach(function (img) {
          var s = img.getAttribute("data-src");
          if (!img.getAttribute("src") && s) { if (img.loading !== "eager") img.loading = "eager"; img.setAttribute("src", s); img.removeAttribute("data-src"); }
        });
      };
      primeFlow();
      setTimeout(function () { primeFlow(); fillFlowGhost(); }, 900);
      buildRows();
      syncFlowNow();
      if (opts && opts.after) opts.after();
    };
    swapInnerContent(apply, opts && opts.animate, opts && opts.dir);
  }

  function renderHomeContent(opts) {
    if (DATA && DATA.flow && DATA.flow.items && DATA.flow.items.length) renderFlow(DATA.flow, opts);
    else renderShelves(shelvesForTab(0).filter(Boolean), opts);
  }

  /* 墙面底部悬浮的玻璃迷你播放条（对应视频里下半屏那条胶囊）：只在有当前歌曲时出现 */
  function syncFlowNow() {
    var box = $("#flowNow");
    if (!box) return;
    var show = !!(FLOW.active && state.mode === "grid" && !searchActive && queue[qi]);
    box.classList.toggle("on", show);
    box.setAttribute("aria-hidden", show ? "false" : "true");
    if (!show) return;
    var a = (queue[qi] && queue[qi].attributes) || {};
    var img = $(".fn-art img", box);
    var art = artOf(a);
    if (img && img.getAttribute("src") !== proxy(art, 160)) {
      img.src = proxy(art, 160);
      img.setAttribute("data-art", art);
    }
    var t = $(".fn-t", box), s = $(".fn-s", box);
    if (t) t.textContent = a.name || "";
    if (s) s.textContent = a.artistName || a.albumName || "";
    box.classList.toggle("paused", audio.paused || !audio.src);
  }

  function playFlowCard(el) {
    var idx = +el.dataset.idx;
    if (!FLOW.items.length || !(idx >= 0)) return;
    window.__lastArt = artFromImg($("img", el));
    playAt(FLOW.items, idx, { kind: "flow", id: "flow", title: "为你推荐", from: "grid" });
  }

  function buildRows() {
    rows = [];
    // 第 0 行 = 左侧胶囊 4 个 tab + 右侧「播放中 / 账号」
    rows.push($$("#tabs .tab").concat($$("#top .pill.right .tab")));
    /* 主段在前（首屏可见、初始焦点落在这里），左侧镜像段排后但仍在 rows 里：
       等它滚进屏幕后悬停/点击也能正确定位到它自己 */
    $$(".flow-row", inner).forEach(function (r) {
      rows.push($$(".flow-seg-primary .flow-card", r).concat($$(".flow-seg-ghost .flow-card", r)));
    });
    $$(".shelf .row", inner).forEach(function (r) { rows.push($$(".card, .trow", r)); });
    $$(".shelf .stack", inner).forEach(function (st) {
      $$(".trow", st).forEach(function (el) { rows.push([el]); });
    });
  }

  /* 每条横向货架右上角的两颗胶囊：只滚这一行，不移动焦点和整页 */
  function shelfScrollRange(rowEl) {
    return Math.min(0, rowEl.clientWidth - rowEl.scrollWidth);
  }
  function syncShelfNav(rowEl) {
    var shelf = rowEl && rowEl.closest ? rowEl.closest(".shelf") : null;
    var nav = shelf && $(".shelf-nav", shelf);
    if (!nav) return;
    var max = shelfScrollRange(rowEl);
    nav.hidden = max >= -2;
    var s = rowScrolls.get(rowEl);
    var cur = s ? s.target() : parseFloat(rowEl.dataset.tx || "0");
    var prev = $('[data-dir="-1"]', nav), next = $('[data-dir="1"]', nav);
    if (prev) prev.disabled = cur >= -1;
    if (next) next.disabled = cur <= max + 1;
  }
  function syncShelfNavs() {
    $$("#inner .shelf .row").forEach(syncShelfNav);
  }
  function scrollShelfBy(rowEl, dir) {
    var max = shelfScrollRange(rowEl);
    var s = rowScroll(rowEl);
    var cur = s ? s.target() : parseFloat(rowEl.dataset.tx || "0");
    var step = Math.max(220, Math.round(rowEl.clientWidth * 0.8));
    var next = Math.max(max, Math.min(0, cur - dir * step));
    if (next === cur) { syncShelfNav(rowEl); return; }
    rowEl.dataset.tx = next;
    if (s) s.setTarget(next);
    else rowEl.style.transform = "translate3d(" + next + "px,0,0)";
    syncShelfNav(rowEl);
  }
  inner.addEventListener("click", function (e) {
    var btn = e.target.closest && e.target.closest(".shelf-nav .navCap");
    if (!btn) return;
    var shelf = btn.closest(".shelf");
    var rowEl = shelf && $(".row", shelf);
    if (!rowEl) return;
    e.preventDefault();
    e.stopPropagation();
    scrollShelfBy(rowEl, btn.dataset.dir === "-1" ? -1 : 1);
  });

  /* ---------------- 焦点 ---------------- */
  function clearFocus() { $$(".focus").forEach(function (e) { e.classList.remove("focus"); }); }

  /* 顶部「播放中」左边的声波：只在真的出声时跳 */
  function syncWave() {
    var w = document.getElementById("wv");
    if (!w) return;
    w.classList.toggle("on", !audio.paused && !!audio.src);
  }

  /* 右下角一行按键提示：随模式走，别的地方不弹任何东西 */
  function syncHint() {
    var el = $("#hint");
    if (!el) return;
    var m = state.mode, s = "";
    if (m === "grid") {
      s = (state.row === 0 && state.col === plTabIndex()) ? "Esc 回桌面" : "Esc 回到顶部 · 再按回桌面";
    } else if (m === "player") {
      s = state.collapsed ? "↑ 呼出控制栏 · Esc 收起" : "Esc 收起播放页";
    } else if (m === "queue") s = "Esc 关闭待播清单";
    else if (m === "lyrics") s = "Esc 退出歌词";
    else if (m === "library") s = "Esc 返回上一级";
    else if (m === "detail") s = "Esc 返回";
    else if (m === "menu") s = "Esc 关闭菜单";
    else if (m === "plist") s = "← → 选择 · 按住拖动浏览 · Enter 播放 · Esc 退出";
    else if (m === "quit") s = "← → 选择 · Enter 确认 · Esc 取消";
    else if (m === "search") s = "Esc 取消搜索";
    if (el.textContent !== s) el.textContent = s;
  }

  /* 焦点 3D 视差：tvOS 的卡片会朝焦点移动的反方向轻微倾斜，落定后回正。
     只动 rotateX/rotateY 两度左右，不做位移，避免和滚动/缩放打架。 */
  function tiltTo(el, dx, dy) {
    if (!el || !el.style) return;
    if (window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    el.style.setProperty("--tx", (dx * 3).toFixed(2));
    el.style.setProperty("--ty", (-dy * 2).toFixed(2));
    clearTimeout(el._tiltT);
    el._tiltT = setTimeout(function () {
      el.style.setProperty("--tx", 0);
      el.style.setProperty("--ty", 0);
    }, 260);
  }

  /* 搜索态把顶部 home 槽位原地换成返回键：不新增浮层、不取代 home 的正常行为。
     退出搜索后 syncHomeBack(false) 把房子图标和“回 Aerial”行为还回去。 */
  var HOME_ICON = '<svg viewBox="0 0 48 48" aria-hidden="true"><path d="M6 39V22L24 6l18 16v17H31v-8a7 7 0 0 0-14 0v8z"/></svg>';
  var BACK_ICON = '<svg viewBox="0 0 24 24" fill="none" aria-hidden="true">' +
    '<path d="M3.5 6.5H14.5c4 0 7 2.7 7 6s-3 6-7 6H8" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/>' +
    '<path d="M8 2.5 3.5 6.5 8 10.5" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  function syncHomeBack(on) {
    var home = document.getElementById("tab-home");
    if (!home) return;
    var key = on ? "1" : "0";
    if (home.dataset.back === key) return;
    var changed = !!home.dataset.back;
    home.dataset.back = key;
    home.classList.toggle("is-back", !!on);
    home.innerHTML = on ? BACK_ICON : HOME_ICON;
    /* 房子 ↔ 返回箭头沿用顶部 tab 的 handoff：同一个槽位里图标缩放交接，
       不让 64×60 的胶囊在搜索进出时硬换图。首帧初始化不做，避免启动时闪一下。 */
    if (changed) {
      home.classList.remove("handoff");
      void home.offsetWidth;
      home.classList.add("handoff");
      clearTimeout(home._handoffT);
      home._handoffT = setTimeout(function () { home.classList.remove("handoff"); }, 320);
    }
    home.setAttribute("aria-label", on ? "返回" : "返回 Aerial 主屏幕");
    home.title = on ? "返回" : "返回 Aerial 主屏幕";
  }

  /* 右上角返回按钮：主页不显示；资料库/详情/播放页/搜索/播放列表/账号/清单等非主页视图都显示 */
  function syncBackBtn() {
    var b = document.getElementById("backBtn");
    if (!b) return;
    /* 只有搜索结果本身还铺在主页上时，才由顶栏 home 槽位充当返回键；
       从搜索进入播放页/详情后，主页面已被覆盖，右上角必须恢复独立返回胶囊，
       否则搜索态会一直把 backBtn 压掉，播放页右上角空白。 */
    var inlineSearch = state.mode === "search" ||
      (!!searchActive && state.mode === "grid");
    syncHomeBack(inlineSearch);
    /* 全屏歌词是沉浸页，但返回键必须常驻：不能被 HUD 显隐或 3s 空闲计时带走。
       这里把它单独算进 show，CSS 再给全屏歌词态兜一层可见性。 */
    var lyricsOnly = state.mode === "player" && state.zone === "lyrics";
    /* 普通播放页 3s 空闲收起控制栏时，右上角返回键跟左下角控制区一起退场；
       全屏歌词仍由 lyricsOnly 常驻，不受这里影响。 */
    var playerIdle = state.mode === "player" && state.zone !== "lyrics" && state.collapsed;
    /* 搜索态由 home 槽位当返回键；这里不再叠一颗 88×60 的返回胶囊 */
    var show = lyricsOnly || (!playerIdle && !inlineSearch && (state.mode !== "grid" ||
      (typeof SP !== "undefined" && SP && SP.open) ||
      (typeof PL !== "undefined" && PL && PL.open)));
    b.classList.toggle("on", !!show);
    b.setAttribute("aria-hidden", show ? "false" : "true");
  }

  function goBack() {
    /* 播放页正在往歌单收拢时，不要被第二次返回打断 */
    if (typeof playerReturning !== "undefined" && playerReturning) return;
    /* 覆盖层优先：先关最上面一层，再退回它的下一层 */
    if (typeof CARD_CONFIRM !== "undefined" && CARD_CONFIRM.on) { closeCardConfirm(false); syncBackBtn(); return; }
    if (typeof SP !== "undefined" && SP && SP.open) { closeSearchPage(); syncBackBtn(); return; }
    if (typeof PL !== "undefined" && PL && PL.open) { closePL(); syncBackBtn(); return; }
    if (state.mode === "queue") { closeQueue(); return; }
    if (state.mode === "player") {
      var lyr = $("#p-lyrics");
      if (state.zone === "lyrics" || (lyr && lyr.classList.contains("fullscreen"))) {
        closeLyricsFull(); return;
      }
      closePlayer(); return;
    }
    if (state.mode === "detail") { closeDetail(); return; }
    if (state.mode === "library") { closeLibrary(); return; }
    if (state.mode === "account") { closeAccount(); return; }
    if (state.mode === "menu") { closeMenu(); return; }
    if (state.mode === "quit") { closeQuit(false); return; }
    if (state.mode === "plist") { closePL(); return; }
    if (state.mode === "search" || searchActive) { closeSearch(); return; }
  }

  function paint() {
    syncBackBtn();
    clearFocus();
    paintFocus();
    markDisabled();
    syncWave();
    syncFlowNow();
    syncHint();
    // 播放页：开背景动画，同时把首页停掉省 GPU
    // 正在播淡出动画（挂了 out）时不算"在播放页"，否则首页会被 #stage.playing 一直藏着
    var pel = $("#player");
    var playing = pel.classList.contains("on") && !pel.classList.contains("out");
    $("#stage").classList.toggle("playing", playing);
    if (playing) {
      $("#player").classList.toggle("collapsed", !!state.collapsed);
      /* 播放页现在是黄金比双栏（wrap 只有 1560 宽），全屏歌词要按整屏铺，
         所以进全屏时把它临时挪到 #player 下面，退出再放回右栏 */
      var lyr = $("#p-lyrics");
      if (!LYRC_HOME) LYRC_HOME = lyr.parentElement;
      var fs = state.zone === "lyrics";
      if (fs && lyr.parentElement !== $("#player")) $("#player").appendChild(lyr);
      else if (!fs && lyr.parentElement === $("#player")) LYRC_HOME.appendChild(lyr);
      lyr.classList.toggle("fullscreen", fs);
      $("#player").classList.toggle("lyrics-on", fs);
      if (curArtRaw) followAura(curArtRaw);
      syncPlayIcon();
    }
  }

  function syncPlayIcon() {    var box = $("#p-play-svg");
    if (!box) return;
    var paused = audio.paused;
    box.innerHTML = paused
      ? '<path d="M7.6 4.8 18.4 12 7.6 19.2z" fill="currentColor" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/>'
      : '<rect x="7" y="4.5" width="3.6" height="15" rx="1.4" fill="currentColor"/><rect x="13.4" y="4.5" width="3.6" height="15" rx="1.4" fill="currentColor"/>';
  }

  /* 不可用项置灰（tvOS disabled 的视觉面）：元素留在原位、不透明度和饱和度
     一起降下去；能不能按由状态机 nodes() 的 disabled 决定，这里只管画 */
  function markDisabled() {
    var ly = $('#p-ctrl div[data-c="4"]');
    if (ly) ly.classList.toggle("is-disabled", !(LYR && LYR.length));
    var noTracks = !(window.__detail && (window.__detail.tracks || []).length);
    $$("#d-acts .btn").forEach(function (b) { b.classList.toggle("is-disabled", noTracks); });
    var qb = $("#p-queue");
    if (qb) qb.classList.toggle("is-disabled", !queue.length);
  }

  function paintFocus() {
    if (state.mode === "plist") { paintPL(); return; }   // 播放列表自己画焦点
    if (state.mode === "account") {          // 账号弹窗：焦点只在它自己的按钮上，不许落到背后的货架
      var abs = $$("#a-body .abtn");
      if (abs[ACC.i]) abs[ACC.i].classList.add("focus");
      return;
    }
    if (state.mode === "menu") {
      var mis = $$("#m-items .mi");
      if (mis[state.mi]) mis[state.mi].classList.add("focus");
      return;
    }
    if (state.mode === "queue") {
      var qs = $$("#q-row .qcard");
      if (qs[state.qi]) { qs[state.qi].classList.add("focus"); keepQueueVisible(qs[state.qi]); }
      kickQFlow();
      return;
    }
    if (state.mode === "detail") {
      var acts = $$("#d-acts .btn"), trs = $$("#d-tracks .tr");
      if (state.tr >= 0 && trs[state.tr]) {
        trs[state.tr].classList.add("focus");
        if (!noDetailScroll) scrollTrackList();
      }
      else if (acts[state.act]) acts[state.act].classList.add("focus");
      return;
    }
    if (state.mode === "library") {
      if (LIB.zone === "cat") {
        var cats = $$("#l-cats .lcat");
        if (cats[LIB.cat]) cats[LIB.cat].classList.add("focus");
      } else {
        var lel = $$("#l-content .lcard, #l-content .lrow")[libIndex()];
        if (lel) { lel.classList.add("focus"); if (!noLibScroll) libKeepVisible(lel); }
      }
      return;
    }
    if (state.mode === "player") {
      var qb = $("#p-queue");
      if (state.zone === "lyrics") return;
      /* 默认不画焦点（进入播放页先看内容）；鼠标悬停或键盘操作才把焦点亮出来 */
      if (!state.ctrlVisible) return;
      if (state.qFocus) { if (qb && !state.collapsed) qb.classList.add("focus"); return; }
      var cs = $$("#p-ctrl div");
      if (state.zone === "ctrl" && !state.collapsed && cs[state.ctrl]) cs[state.ctrl].classList.add("focus");
      return;
    }
    var row = rows[state.row];
    if (!row) { state.row = Math.max(0, Math.min(state.row, rows.length - 1)); row = rows[state.row]; }
    if (!row) return;
    var idx = Math.min(state.col, row.length - 1);
    if (idx !== state.col) state.col = idx;
    var el = row[idx];
    if (!el) { el = row[0]; if (el) state.col = 0; }
    if (!el) return;
    el.classList.add("focus");
    if (el.classList.contains("card")) {
      var ci = $("img", el);
      if (ci) applyTint(ci, el);
    }
    if (state.row > 0 && !noGridScroll) keepVisible(el);
    syncShelfNavs();
  }

  /* 焦点滚动（TV 式：按布局位置算目标，不受动画中间态影响）
     纵向 —— 上边要露出货架标题，下边留出底部提示区；滚到底不再空转
     横向 —— 右侧留 120px 预览，左侧贴 0；每行各自记住自己的横向偏移 */
  var PAD_TOP = 24, PAD_BOTTOM = 96, TAIL = 120;

  /* ── 滚动：Apple 的临界阻尼弹簧（UISpringTimingParameters, dampingFraction = 1）──
     response 越小越快，1.0 阻尼 = 不过冲。和 CSS transition 的本质区别：
     位置是引擎里的连续状态，按键只改目标，中途改目标不会重新起跑，
     所以不存在"跳一下""弹回来"这类问题。纵向/横向用同一个 response，手感一致。 */
  var SPRING_RESPONSE = 0.42;
  var innerScroll = null;
  var rowScrolls = new Map();

  function getInnerScroll() {
    if (!window.ScrollEngine || !inner) return null;
    if (!innerScroll) {
      innerScroll = ScrollEngine.forEl(inner, { axis: "y", response: SPRING_RESPONSE, damping: 1 });
    }
    return innerScroll;
  }

  function rowScroll(rowEl) {
    if (!window.ScrollEngine || !rowEl) return null;
    var s = rowScrolls.get(rowEl);
    if (!s) {
      s = ScrollEngine.forEl(rowEl, { axis: "x", response: SPRING_RESPONSE, damping: 1 });
      rowScrolls.set(rowEl, s);
    }
    return s;
  }

  /* 行的当前渲染平移（不是目标值） */
  function curRowTx(el) {
    var row = el.parentElement;
    if (!row) return 0;
    var s = rowScrolls.get(row);
    if (s) return s.pos();
    var m = /matrix\(([^)]+)\)/.exec(getComputedStyle(row).transform);
    return m ? parseFloat(m[1].split(",")[4]) : 0;
  }

  /* 真实布局坐标（内容坐标系，不含滚动位移）：
     rect 是"缩放后"的屏幕坐标，先除以 scl 拿到内容坐标，再减掉当前的滚动量；
     注意位移量本身就在内容坐标系里，不能再除一次 scl（以前那样算，
     #scroller 一旦被整体缩放，目标值就会飘，按右键时整页往下蹭）。
     量的时候把焦点自己身上的 transform（放大 1.045 / 倾斜）临时摘掉：
     同一帧里量完立即还原，浏览器不会画出中间态，但几何是干净的。 */
  function layoutPos(el) {
    var sc = scroller.getBoundingClientRect();
    var scl = (sc.height / (scroller.clientHeight || 1)) || 1;
    var tf = el.style.getPropertyValue("transform");
    var tfp = el.style.getPropertyPriority("transform");
    el.style.setProperty("transform", "none", "important");
    var r = el.getBoundingClientRect();
    if (tf) el.style.setProperty("transform", tf, tfp);
    else el.style.removeProperty("transform");
    var sc0 = getInnerScroll();
    var ty = sc0 ? sc0.pos() : 0;
    var rowEl = el.parentElement;
    var sx = rowEl && rowScrolls.get(rowEl) ? rowScrolls.get(rowEl).pos() : 0;
    return {
      x: (r.left - sc.left) / scl - sx,
      y: (r.top - sc.top) / scl - ty
    };
  }

  function keepVisible(el) {
    /* 流动歌曲墙三行同屏，没有纵向/横向滚动可追 */
    if (el && el.closest && el.closest(".flow-wall")) return;
    var vh = scroller.clientHeight;
    var shelf = el.closest(".shelf");
    var head = shelf ? $(".shelf-head", shelf) : null;
    /* 标题最多占屏幕三分之一，免得某个货架标题太高把可用区挤没了 */
    var headH = head ? Math.min(head.offsetHeight + 12, Math.round(vh * 0.34)) : 0;

    var pos = layoutPos(el);
    var elH = el.offsetHeight;
    var y = 0;

    /* 落点规则：一行一个位置，永远对齐到标题下沿往下一点点。
       同一行左右移动时 pos.y 不变 → 目标不变 → 根本不会滚；
       换行时滚动量正好等于行高差，速度自然一致，也不会贴在屏幕最下沿。 */
    /* 第一个货架永远回 0：它本来就在自然位置（标题就在顶栏下面），
       再按公式算会算出个负值，把整屏往上顶一下——就是"从 tab 栏按 ↓
       到推荐歌单有个上移动画、按 ↑ 又不还原"的那个距离。 */
    var firstShelf = inner.firstElementChild;
    if (shelf && shelf === firstShelf) {
      y = 0;
    } else {
      var topPad = PAD_TOP + headH;
      y = topPad - pos.y;
      if (y > 0) y = 0;
    }
    var maxUp = Math.max(0, inner.scrollHeight - vh + PAD_BOTTOM);
    if (-y > maxUp) y = -maxUp;

    if (!elH) return;
    var sy = getInnerScroll();
    if (sy) sy.setTarget(y);
    else inner.style.transform = "translate3d(0," + y + "px,0)";
    inner.dataset.ty = y;

    // 横向：每行独立平移，按布局位置算，不累加（竖排 .stack 没有横向轨道，跳过）
    var rowEl = el.parentElement;
    if (!rowEl || !rowEl.classList.contains("row")) return;
    var sx = rowScroll(rowEl);
    var cur = sx ? sx.pos() : parseFloat(rowEl.dataset.tx || "0");
    var rw = el.offsetWidth;
    var left = pos.x;
    var vw = scroller.clientWidth;
    var shift = cur;

    if (left + shift < 96) shift = 96 - left;
    else if (left + shift + rw > vw - TAIL) shift = (vw - TAIL) - rw - left;
    if (shift > 0) shift = 0;
    rowEl.dataset.tx = shift;
    if (sx) sx.setTarget(shift);
    else rowEl.style.transform = "translate3d(" + shift + "px,0,0)";
  }

  /* 兜底：封面加载等异步布局变化后，重新算一次落点。
     走的是同一个弹簧目标，不做一帧补齐，所以这里永远不会跳。 */
  var realignT = 0;
  function realign() {
    if (state.mode !== "grid" || state.row <= 0) return;
    var el = document.querySelector("#inner .focus");
    if (el) keepVisible(el);
  }
  function realignSoon() {
    clearTimeout(realignT);
    realignT = setTimeout(realign, 220);
  }
  window.addEventListener("resize", realignSoon);
  window.__realign = realignSoon;

  /* 详情页曲目列表的滚动：不再直接写 scrollTop（那是一次 64px 的硬跳，
     长按连发就是一路"咔咔咔"），改成和主货架同一个 Apple 临界阻尼弹簧：
     #d-inner 整体 translateY，容器 overflow:hidden，只改目标、位置连续 */
  var dScroll = null;
  function detailScroller() {
    var inner = $("#d-inner");
    if (!inner) return null;
    if (!dScroll && window.ScrollEngine) {
      dScroll = ScrollEngine.forEl(inner, { axis: "y", response: 0.42, damping: 1 });
      dScroll.setEl(inner);
      dScroll.sync();
    }
    return dScroll;
  }
  function scrollTrackList() {
    var box = $("#d-tracks"), el = $$("#d-tracks .tr")[state.tr];
    if (!box || !el) return;
    /* 用「第几行 × 行高」算目标位置，不再读 rect：
       长按连发时 rect 还在滚动中间态，越算越偏，焦点就飘出可视区了。
       行高和 clientHeight 都是布局像素，同一套单位。 */
    var rowH = el.offsetHeight || 64;
    var visRows = Math.max(4, Math.floor(box.clientHeight / rowH));
    var max = Math.max(0, box.scrollHeight - box.clientHeight);
    var want = state.tr * rowH - (visRows - 4) * rowH;   // 焦点行停在倒数第三行
    want = Math.max(0, Math.min(want, max));
    var s = detailScroller();
    if (s) s.setTarget(-want);
  }

  /* 待播清单的横向移动：和主货架/歌单同一个 Apple 临界阻尼弹簧。
     原来每次按键直接写 transform，靠 CSS transition .28s 追，连按会重新起跑 */
  var qScroll = null;
  function queueScroller() {
    var rowEl = $("#q-row");
    if (!rowEl || !window.ScrollEngine) return null;
    if (!qScroll) {
      qScroll = ScrollEngine.forEl(rowEl, { axis: "x", response: 0.42, damping: 1 });
      qScroll.setEl(rowEl);
      qScroll.sync();
    }
    return qScroll;
  }
  function queueCenterPos(el) {
    var rowEl = $("#q-row");
    if (!rowEl || !el) return 0;
    /* 以卡片中心对齐视口中心；原来用 offsetLeft 会在第一张卡时偏出半屏 */
    return -(el.offsetLeft + el.offsetWidth / 2 - rowEl.clientWidth / 2);
  }
  function keepQueueVisible(el) {
    var rowEl = $("#q-row");
    var target = queueCenterPos(el);
    var s = queueScroller();
    if (s) { s.setTarget(target); return; }
    rowEl.style.transform = "translateX(" + target + "px)";
  }

  /* ---------------- 顶部导航 ---------------- */
  function shelvesForTab(tab) {
    var s = DATA.shelves;
    if (tab === 0) return s;
    return s;
  }

  function switchTab(tab) {
    /* 搜索框已经展开时再点一次搜索：收起搜索框，而不是重新展开 */
    if (tab === 2 && state.mode === "search") { closeSearch(); return; }
    searchSeq++;                         // 切 tab 作废还没回来的搜索请求
    state.tab = tab;
    state.mode = "grid";
    searchActive = false;                 // 换了 tab，搜索结果自然作废
    state.row = 0; state.col = tab; state.wantCol = 0;
    $$("#tabs .tab").forEach(function (t, i) { t.classList.toggle("on", i === tab); });
    if (tab === 2) { openSearch(); return; }
    if (tab === 1) { openLibrary(); return; }
    renderHomeContent();
    paint();
  }

  /* ---------------- 专辑详情 ---------------- */
  var detailCache = {};
  async function openDetail(id, fallback, srcEl) {
    state.mode = "detail";
    state.act = 0; state.tr = -1;
    panelIn("detail", srcEl);
    $("#d-title").textContent = fallback.name || "";
    $("#d-sub").textContent = fallback.artist || "";
    $("#d-inner").innerHTML = "";
    var art0 = fallback.art || "";
    $("#d-cover").innerHTML = art0 ? '<img decoding="async" src="' + proxy(art0) + '" alt="">' : "";
    $("#d-bg").style.backgroundImage = art0 ? 'url("' + proxy(art0) + '")' : "none";
    paint();

    var d = detailCache[id];
    if (!d) {
      try {
        d = await (await fetch("/json/album?id=" + encodeURIComponent(id))).json();
        detailCache[id] = d;
      } catch (e) { toast("专辑详情加载失败"); return; }
    }
    var a = (d.album && d.album.attributes) || {};
    var art = artOf(a) || art0;
    $("#d-cover").innerHTML = art ? '<img decoding="async" src="' + proxy(art) + '" alt="">' : "";
    $("#d-bg").style.backgroundImage = art ? 'url("' + proxy(art) + '")' : "none";
    $("#d-title").textContent = a.name || fallback.name || "";
    $("#d-sub").textContent = (a.artistName || fallback.artist || "") +
      (a.releaseDate ? " · " + a.releaseDate.slice(0, 4) : "") +
      (a.genreNames && a.genreNames[0] ? " · " + a.genreNames[0] : "");
    var kindLabel = /^(pl|al|sg):/.test(String(id)) ? (String(id).slice(0, 2) === "al" ? "专辑" : String(id).slice(0, 2) === "sg" ? "单曲" : "歌单") : "专辑";
    $("#d-kicker").textContent = (a.trackCount ? a.trackCount + " 首 · " : "") + kindLabel;
    $("#d-inner").innerHTML = (d.tracks || []).map(function (t, i) {
      var ta = t.attributes || {};
      return '<div class="tr" data-i="' + i + '" data-id="' + esc(t.id) + '"><i>' + (i + 1) + '</i><span>' + esc(ta.name) + '</span></div>';
    }).join("");
    window.__detail = d; window.__detailId = id;
    /* 新的一份歌单从顶部开始，不要继承上一份的滚动位置 */
    var ds0 = detailScroller(); if (ds0) ds0.jumpTo(0);
    paint();
  }
  function closeDetail() {
    panelOut("detail");
    if (detailFrom === "library") {
      document.getElementById("library").classList.add("on");
      state.mode = "library";
      paint();
      return;
    }
    state.mode = "grid";
    resetGridScroll();          // 关掉详情页回主页，位置也归零
    paint();
  }
  var lyrics = [
    "Just gimme them babies", "So, what you doing tonight?",
    'Better say, "Doing you right"', "Yeah",
    "Watching movies, but we ain't seen a thing tonight",
    "I don't wanna keep you up", "But show me, can you keep it up?",
    "One more time, one more time"
  ];

  function ensurePlayerArt() {
    /* 播放页是先 setPlayerUI、后 panelIn 才真正显示；隐藏层里起播的 1024 大图
       偶尔会被浏览器中止成 complete=true / naturalWidth=0。等面板可见后检查一次，
       没解出来就带 cache-bust 重挂，避免用户看到整块黑封面。 */
    var im = $("#p-art img");
    /* 只处理“已经明确失败”的图（complete 且 naturalWidth=0）；还在下载时不要改 src，
       否则等于把正在跑的请求反复 abort，封面永远出不来 */
    if (!im || !curArt || !im.complete || im.naturalWidth > 0) return;
    var src = im.getAttribute("src") || "";
    if (!src || /[?&]retry=/.test(src)) return;
    im.src = src + "&retry=" + Date.now();
  }
  function armPlayerArt() {
    requestAnimationFrame(ensurePlayerArt);
    setTimeout(ensurePlayerArt, 600);
    setTimeout(ensurePlayerArt, 1600);
  }

  var curArt = "";
  var curArtRaw = "";
  function setPlayerUI(a) {
    var art = artOf(a) || window.__lastArt || "";
    curArtRaw = art || "";
    curArt = art ? proxy(art, 1024) : "";
    $("#p-art").innerHTML = art ? '<img decoding="async" loading="eager" fetchpriority="high" src="' + proxy(art, 1024) + '&v=2" alt="">' : "";
    $("#p-bg").style.backgroundImage = art ? 'url("' + proxy(art, 1024) + '&v=2")' : "none";
    $("#p-name").textContent = a.name || "未知曲目";
    $("#p-artist").textContent = a.artistName || a.albumName || "";
    $("#p-t0").textContent = "0:00";
    $("#p-t1").textContent = a.durationInMillis ? "-" + fmt(a.durationInMillis / 1000) : "-0:30";
    $("#p-progress").style.width = "0%";
    $("#p-lyrics-inner").innerHTML = '<div class="cur">正在获取歌词…</div>';
    lyricLines = $$("#p-lyrics-inner div");
    LYR = [];
    lyricManualUntil = 0;
    var ls = lyricScroller();
    if (ls) ls.jumpTo(0);
    $("#p-src").textContent = "";   /* 这个是歌词来源标签，别占用来显示队列 */
    syncLike();
    syncLikesOnce();
    followAura(curArtRaw);
  }

  /* 歌词：官方 token 优先，未配置时走 LRCLIB（带 LRC 时间轴） */
  var LYR = [];
  var lyricReq = 0;
  var lyricScroll = null;          // 全屏歌词的纵向弹簧滚动器
  var lyricManualUntil = 0;        // 手动滚轮浏览后，暂停自动跟唱到什么时候

  function renderLyrics(lines) {
    LYR = lines || [];
    var box = $("#p-lyrics-inner");
    if (!LYR.length) {
      box.innerHTML = '<div class="cur">暂无歌词</div>';
    } else {
      box.innerHTML = LYR.map(function (l, i) {
        return '<div data-i="' + i + '">' + esc(l.text) + "</div>";
      }).join("");
    }
    lyricLines = $$("div", box);
    lyricManualUntil = 0;
    var ls = lyricScroller();
    if (ls) ls.jumpTo(0);
    else box.style.transform = "translateY(0)";
    markDisabled();   /* 歌词到货/确认没有：歌词键的置灰状态跟着刷一次 */
  }

  async function loadLyrics(a, songId) {
    var my = ++lyricReq;
    try {
      var qs = "?name=" + encodeURIComponent(a.name || "") +
        "&artist=" + encodeURIComponent(a.artistName || "") +
        "&album=" + encodeURIComponent(a.albumName || "") +
        "&id=" + encodeURIComponent(songId || "") +
        "&duration=" + encodeURIComponent(a.durationInMillis || 0);
      var r = await (await fetch("/json/lyrics" + qs)).json();
      if (my !== lyricReq) return;                 // 切歌了就别覆盖
      renderLyrics(r.lines || []);
      $("#p-src").textContent = ({
        netease: "歌词：网易云",
        applemusic: "歌词：Apple Music",
        lrclib: "歌词：LRCLIB（LRC 同步）",
        "lrclib-plain": "歌词：LRCLIB（无时间轴）",
        none: "歌词：未收录"
      })[r.source] || "";
      if (!r.lines || !r.lines.length) toast("这首歌没找到歌词");
    } catch (e) {
      if (my === lyricReq) { renderLyrics([]); $("#p-src").textContent = "歌词获取失败"; }
    }
  }

  /* 任何一层遮罩（待播清单 / 菜单 / 详情 / 搜索 / 资料库）都要在开播前收掉，
     否则它们 z-index 比播放页高，画面会卡在列表上 */
  function hideOverlays() {
    clearTimeout(queueTimer); queueClosing = false;
    var qq = document.getElementById("queue"); if (qq) qq.classList.remove("out");
    ["queue", "menu", "detail", "search", "library", "account"].forEach(function (id) {
      var el = document.getElementById(id);
      if (el) el.classList.remove("on");
    });
    $("#stage").classList.remove("dim");
  }

  /* 队列永远是"最近一次播放的入口"那一份，整体替换（用户定的规则）。
     src 记下来源：歌单 / 主页推荐 / 喜欢 / 单曲，队列和播放页都显示它。 */
  var queueSrc = { kind: "track", id: "", title: "" };
  /* 播放页是从哪一层进来的：grid（主页）/ library（资料库）/ detail（详情页）。
     退出播放时按这个一层一层退回去，而不是永远掉回主页。 */
  var playFrom = "grid";
  /* 详情页是从哪一层进来的 */
  var detailFrom = "grid";

  /* quiet=true：只在后台换歌（自动接下一首 / 列表循环），不把播放页拉起来，
     主界面、资料库、播放列表停在哪儿就还停在哪儿 */
  function playAt(list, i, src, quiet) {
    if (!list || !list.length) return;
    /* 先把"从哪块磁贴长出来"的矩形量下来，再收覆盖层：
       资料库/播放列表一旦被 hideOverlays 关掉，元素 rect 立刻变 0×0 */
    var srcTile = null;
    var nextFrom = (src && src.from) || "grid";
    if (!quiet) {
      var srcEl = document.querySelector(".focus");
      if (srcEl) srcTile = { rect: srcEl.getBoundingClientRect() };
    }
    if (!quiet) hideOverlays();
    if (src) queueSrc = { kind: src.kind || "track", id: src.id || "", title: src.title || "" };
    else if (!queueSrc.title) queueSrc = { kind: "track", id: "", title: "单曲播放" };
    if (!quiet) playFrom = nextFrom;
    queue = list;
    qi = ((i % list.length) + list.length) % list.length;
    var a = queue[qi].attributes || {};
    setPlayerUI(a);
    loadLyrics(a, queue[qi].id);
    if (!quiet) {
      /* 列表 → 播放页：列表层当场收掉，别留在播放页底下（按 DOM 判断，不靠 PL.open 标志） */
      var plEl = $("#pl");
      if (plEl && plEl.classList.contains("on")) closePLNow();
      state.mode = "player"; state.ctrl = 3;
      state.qFocus = false;
      state.collapsed = false; state.zone = "ctrl";
      state.ctrlVisible = false;
      panelIn("player", srcTile);
      armPlayerArt();
      paint();
      fsmAlign();           /* 视图已进播放页，状态机当场切层，别等下一次按键 */
      armIdle();
    }

    loadAudio(qi, true);
    saveLast(true);
  }

  /* 取音源：stream / preview 现成的直接用，否则问 /json/preview。
     autoplay=false 用于"恢复上次播放"——先把封面歌名摆出来，等用户按播放键再出声 */
  var previewSeq = 0;
  function getPreview(id) {
    return fetch("/json/preview?id=" + encodeURIComponent(id)).then(function (r) {
      if (!r.ok) throw new Error("HTTP " + r.status);
      return r.json();
    });
  }
  function loadAudio(idx, autoplay) {
    var t = queue[idx];
    if (!t) return;
    var a = t.attributes || {};
    var seq = ++previewSeq;
    /* 新曲取源前先停当前元素：快速点行时，上一首的 play() 可能还在跑，
       显式 pause 把旧曲收干净，再由下面唯一一次 play 起新曲。 */
    audio.pause();
    function go(src) {
      if (seq !== previewSeq) return;      // 已经切到别的歌，旧请求别抢
      audio.src = src;
      t.stream = src;
      if (autoplay) audio.play().catch(function (err) {
        /* 快速切歌时上一首的 play() 会被新的 src 打断并抛 AbortError；
           这不是真的音源失败，旧歌的 Promise 更不该盖到新歌上。 */
        if (seq !== previewSeq) return;
        if (err && err.name === "AbortError") return;
        /* 上游偶发 502/断流会以 NotSupportedError 落到这里；给同一首一次自动重取，
           成功会触发 playing 把标记清掉，失败才真正提示。 */
        if (!t._audioRetry) {
          t._audioRetry = true;
          setTimeout(function () {
            if (seq === previewSeq) loadAudio(idx, true);
          }, 280);
          return;
        }
        toast("音源播放失败");
      });
      saveLast(true);   // 拿到真实音源后再记一次，记录里带上 src，重开可以直接出声
    }
    if (a.stream) { go(a.stream); return; }
    if (a.previewUrl) { go(a.previewUrl); return; }
    if (t.previewUrl) { go(t.previewUrl); return; }   // 上次播放恢复进来的那首，音源直接挂在元素上
    if (!t.id) { audio.removeAttribute("src"); return; }
    /* 搜索结果一屏几十张封面还在下载时，播放页收层会让第一个 preview 请求被浏览器
       以 ERR_ABORTED 打断（界面表现为「音源获取失败」）。隔 140ms 重试一次，
       第一次真失败（断网/接口 500）也还有第二次机会。 */
    getPreview(t.id).catch(function () {
      return new Promise(function (resolve) { setTimeout(resolve, 140); }).then(function () {
        return getPreview(t.id);
      });
    }).then(function (p) {
      if (seq !== previewSeq) return;
      if (p.reason) { toast(p.reason); return; }
      if (!p.stream && !p.previewUrl) { toast("这首没有可用音源"); return; }
      queue[idx].attributes = Object.assign({}, queue[idx].attributes, p);
      if (p.durationInMillis) $("#p-t1").textContent = "-" + fmt(p.durationInMillis / 1000);
      go(p.stream || p.previewUrl);
    }).catch(function () {
      if (seq === previewSeq) toast("音源获取失败");
    });
  }

  /* ---------------- 上次播放（下次进来点「播放中」能接着听） ---------------- */
  var LAST_KEY = "amLastTrack";
  var lastSaveAt = 0;
  /* 只记"上次播的是哪一首"，不存队列、不存进度：下次开机就是这一首从头放 */
  function saveLast(force) {
    var t = queue[qi];
    if (!t) return;
    var a = t.attributes || {};
    /* 没有 id 的曲目（本地/搜索来源）按歌名也要记，否则记录会停在上一次有 id 的曲目上 */
    if (!t.id && !a.name) return;
    var now = Date.now();
    if (!force && now - lastSaveAt < 4000) return;
    lastSaveAt = now;
    var rec = {
      id: t.id || "",
      name: a.name || "",
      artist: a.artistName || a.albumName || "",
      album: a.albumName || "",
      art: (a.artwork && a.artwork.url) || "",
      dur: a.durationInMillis || 0,
      src: t.stream || t.previewUrl || audio.currentSrc || "",
      at: now
    };
    try { localStorage.setItem(LAST_KEY, JSON.stringify(rec)); } catch (e) {}
    /* 再写到后端：localStorage 只属于当前浏览器 profile，服务端那份才是跨会话的"当前播放"变量 */
    try {
      fetch("/json/now-playing", {
        method: "POST", keepalive: true,
        headers: { "content-type": "application/json" },
        body: JSON.stringify(rec)
      }).catch(function () {});
    } catch (e) {}
  }

  /* 把一条记录铺成"待播的一首"：只摆 UI 不出声，点播放才响 */
  function applyLast(raw) {
    if (!raw || (!raw.id && !raw.name)) return false;
    queue = [{
      id: raw.id || "",
      attributes: {
        name: raw.name || "", artistName: raw.artist || "", albumName: raw.album || "",
        durationInMillis: raw.dur || 0, artwork: raw.art ? { url: raw.art } : null
      },
      previewUrl: raw.src || ""
    }];
    qi = 0;
    queueSrc = { kind: "track", id: raw.id || "", title: "上次播放" };
    setPlayerUI(queue[qi].attributes);
    loadLyrics(queue[qi].attributes, queue[qi].id);
    var lab = document.getElementById("tab-playing-lab");
    if (lab) lab.textContent = "继续播放";
    return true;
  }

  function restoreLast() {
    if (audio.src || queue.length) return;
    var local = null;
    try { local = JSON.parse(localStorage.getItem(LAST_KEY) || "null"); } catch (e) {}
    if (local) applyLast(local);
    /* 再问后端：关掉 Aerial 重开（甚至换浏览器 profile）都以服务端那份为准，除非本地记录更新 */
    fetch("/json/now-playing").then(function (r) { return r.json(); }).then(function (s) {
      if (!s || (!s.id && !s.name)) return;
      if (audio.src) return;                       // 用户已经手动开播，别抢
      var pick = s;
      if (local && (local.at || 0) > (s.at || 0) + 5000) pick = local;
      var cur = queue[0] ? (queue[0].attributes || {}) : null;
      if (cur && cur.name === pick.name) return;   // 已经是同一首
      if (applyLast(pick)) {
        try { localStorage.setItem(LAST_KEY, JSON.stringify(pick)); } catch (e) {}
      }
    }).catch(function () {});
  }

  /* 播放页：3 秒没操作就把左侧控制块收起来，按键再叫回来 */
  var idleTimer = null;
  function armIdle() {
    clearTimeout(idleTimer);
    idleTimer = setTimeout(function () {
      if (state.mode === "player" && state.zone === "ctrl" && audio.src) {
        state.collapsed = true;
        paint();
      }
    }, 3000);
  }
  function revealPlayer() {
    clearTimeout(idleTimer);
    state.ctrlVisible = true;
    if (state.collapsed) { state.collapsed = false; paint(); }
    armIdle();
  }
  /* ↑：焦点先落到歌名行右侧的清单键，再自动弹出待播清单 */
  function focusQueueAndOpen() {
    state.collapsed = false; state.zone = "ctrl"; state.qFocus = true;
    state.ctrlVisible = true;
    clearTimeout(idleTimer);
    paint();
    setTimeout(function () {
      /* 鼠标点完清单键后马上移出磁贴范围：qFocus 会被 playerHover 清掉，
         但清单仍应打开；只有“指针移到别的控制键上”才取消这次展开。 */
      if (state.mode === "player" && state.zone === "ctrl" &&
          (state.qFocus || !state.ctrlVisible)) openQueue();
    }, 280);   /* 等焦点在清单键上长出来（--dur-focus-long 0.26s）再展开，不然放大演一半就被盖住 */
  }
  function seekBy(sec) {
    if (!audio.duration) return;
    var t = Math.min(audio.duration - 0.3, Math.max(0, audio.currentTime + sec));
    audio.currentTime = t;
    $("#p-progress").style.width = (t / audio.duration * 100) + "%";
    $("#p-t0").textContent = fmt(t);
    toast((sec > 0 ? "快进 " : "快退 ") + Math.abs(sec) + " 秒");
  }

  /* 按歌词行跳转：↑ 上一句 / ↓ 下一句 / Enter 从当前句播放 */
  function curLyricIndex() {
    var idx = -1;
    for (var i = 0; i < LYR.length; i++) {
      if (LYR[i].t <= audio.currentTime + 0.15) idx = i; else break;
    }
    return idx;
  }
  /* 歌词滚动：让当前句落在可视区正中。
     全屏歌词改成和主页/详情同一套 ScrollEngine，滚轮才能连续调；
     没有引擎时退回原来的 transform + CSS transition。 */
  function lyricScroller() {
    var inner = $("#p-lyrics-inner");
    if (!inner || !window.ScrollEngine) return null;
    if (!lyricScroll) {
      lyricScroll = ScrollEngine.forEl(inner, { axis: "y", response: 0.42, damping: 1 });
      inner.style.transition = "none";   // 位置交给弹簧引擎，CSS transition 会让滚轮产生拖尾
      lyricScroll.sync();
    }
    return lyricScroll;
  }
  function lyricMaxScroll() {
    var box = $("#p-lyrics"), inner = $("#p-lyrics-inner");
    if (!box || !inner) return 0;
    return Math.max(0, inner.scrollHeight - box.clientHeight);
  }
  function scrollLyricTo(el) {
    var box = $("#p-lyrics");
    var h = box.clientHeight || 660;
    var target = el.offsetTop - (h / 2 - el.offsetHeight / 2);
    target = Math.min(Math.max(0, target), lyricMaxScroll());
    var s = lyricScroller();
    if (s) s.setTarget(-target);
    else $("#p-lyrics-inner").style.transform = "translateY(" + (-target) + "px)";
  }
  /* 滚轮只调歌词视口，不改播放进度；手动浏览后 4 秒内不自动跟唱，
     给用户时间看前后的词，停手后再回到当前句。 */
  function lyricWheel(delta) {
    if (!LYR.length || lyricsClosing) return;
    var s = lyricScroller();
    if (!s) return;
    var next = Math.max(-lyricMaxScroll(), Math.min(0, s.target() - delta));
    s.setTarget(next);
    lyricManualUntil = Date.now() + 4000;
  }
  function jumpLyric(i) {
    if (!LYR.length) { toast("这首歌没有歌词"); return; }
    i = Math.max(0, Math.min(LYR.length - 1, i));
    lyricManualUntil = 0;
    var t = LYR[i].t;
    audio.currentTime = t;
    var d = audio.duration || 0;
    if (d) {
      $("#p-progress").style.width = (t / d * 100) + "%";
      $("#p-t1").textContent = "-" + fmt(Math.max(0, d - audio.currentTime));
    }
    $("#p-t0").textContent = fmt(t);
    lyricLines.forEach(function (l, k) { l.classList.toggle("cur", k === i); });
    var cur = lyricLines[i];
    if (cur) scrollLyricTo(cur);
    toast((i + 1) + " / " + LYR.length + " · " + fmt(t));
  }
  function lyricStep(dir) {
    var i = curLyricIndex();
    if (dir < 0) jumpLyric(i <= 0 ? 0 : i - 1);   // 上一句：回到上一行的开头
    else jumpLyric(i + 1);                        // 下一句
  }
  function lyricPlay() {
    var i = curLyricIndex();
    jumpLyric(i < 0 ? 0 : i);
    audio.play().catch(function () { toast("播放失败"); });
    paint();
  }

  /* 全屏歌词键（⏭ 右边那格）：和 ↑ 落到清单键是同一种手感 ——
     焦点先在控制栏上跳到那一格（看得见跳过去），停一拍再自动打开全屏歌词。
     返回时回到这一格，不是回到 ⏭。 */
  var lyrKeyTimer = null;
  function focusLyricsKeyThenOpen() {
    state.collapsed = false; state.zone = "ctrl"; state.qFocus = false; state.ctrl = 4;
    state.ctrlVisible = true;
    clearTimeout(idleTimer);
    paint();
    if (window.FSM && FSM.sync) FSM.sync("lyr", "music.player");  // 栈里的点位也跟着落过去
    clearTimeout(lyrKeyTimer);
    lyrKeyTimer = setTimeout(function () {
      if (state.mode !== "player" || state.zone !== "ctrl") return;
      openLyricsFull();
    }, 160);
  }

  /* 全屏歌词：站在 ⏭ 上按 → 进入 / 歌词里按 ← 回到 ⏭；进出都带动画 */
  var lyricsClosing = false;
  function openLyricsFull() {
    clearTimeout(lyricsTimer); lyricsClosing = false;
    $("#p-lyrics").classList.remove("out");
    state.zone = "lyrics"; state.collapsed = false; state.qFocus = false;
    clearTimeout(idleTimer);
    lyricManualUntil = 0;
    paint();
    fsmAlign();     /* 歌词是独立一层，进栈当场切 */
    var i = curLyricIndex(); if (lyricLines[i]) scrollLyricTo(lyricLines[i]);
    toast("↑↓ 上一句/下一句 · 滚轮 浏览 · Enter 播放 · ← 返回");
  }
  var lyricsTimer = null;
  function closeLyricsFull() {
    if (lyricsClosing) return;
    lyricsClosing = true;
    lyricManualUntil = 0;
    $("#p-lyrics").classList.add("out");        // 先播退场动画，再切回控制栏
    clearTimeout(lyricsTimer);
    lyricsTimer = setTimeout(function () {
      $("#p-lyrics").classList.remove("out");
      lyricsClosing = false;
      state.zone = "ctrl"; state.collapsed = false;
      /* 返回落点：回到「下一首」（⏭），不是停在歌词键上 */
      var backToQueue = $("#queue").classList.contains("on");
      state.qFocus = false;
      if (backToQueue) { state.mode = "queue"; state.qi = Math.max(0, qi); }
      else { state.mode = "player"; }
      paint();
      fsmAlign();
      /* 落点最后定调：fsmAlign 收栈时 pop 会按底座旧点位回填（还停在歌词键上），
         这里再把落点收回「下一首」并同步一次，视觉和状态机才一致 */
      if (!backToQueue) {
        state.ctrl = 3; state.qFocus = false;
        if (window.FSM && FSM.sync) FSM.sync("next", "music.player");
        paint();
      }
      var i = curLyricIndex(); if (lyricLines[i]) scrollLyricTo(lyricLines[i]);
      armIdle();
    }, 250);
  }

  /* 喜欢：本地先记，顺手同步给网易云；自己 / 朋友账号本地缓存完全隔离 */
  var LIKE_MODE = "self";
  function likesKey(m) { return m === "friend" ? "am_likes_friend" : "am_likes_self"; }
  function readLikesFor(m) {
    try {
      var raw = localStorage.getItem(likesKey(m));
      if (raw == null && m === "self") raw = localStorage.getItem("am_likes");
      return JSON.parse(raw || "{}") || {};
    } catch (e) { return {}; }
  }
  function writeLikes() {
    try { localStorage.setItem(likesKey(LIKE_MODE), JSON.stringify(LIKES)); } catch (e) {}
  }
  var LIKES = readLikesFor("self");
  function setLikeMode(m) {
    var next = m === "friend" ? "friend" : "self";
    if (next === LIKE_MODE) return;
    LIKE_MODE = next;
    LIKES = readLikesFor(next);
    SESSION_LIKES = {};
    syncLike();
  }
  function curTrackId() { return queue[qi] ? queue[qi].id : ""; }
  function syncLike() {
    var el = $("#p-like"); if (!el) return;
    var on = !!LIKES[curTrackId()];
    el.classList.toggle("on", on);
  }
  function toggleLike() {
    var id = curTrackId();
    if (!id) { toast("还没有播放内容"); return; }
    var on = !LIKES[id];
    LIKES[id] = on;
    SESSION_LIKES[id] = on;
    LIB.at = 0;                 // 点过喜欢 / 取消，下次进资料库必须重拉，别拿旧快照
    writeLikes();
    syncLike();
    toast(on ? "已喜欢" : "取消喜欢");
    if (!/^\d+$/.test(String(id))) return;
    /* 本地立刻生效，云端必须真的写进去：失败就回滚并在界面上说清楚，
       否则「喜欢的歌」和别的设备永远对不上 */
    fetch("/json/nm/like?id=" + encodeURIComponent(id) + "&like=" + (on ? 1 : 0))
      .then(function (r) { return r.json(); })
      .then(function (d) {
        if (!d || d.ok) { if (LIB.data) LIB.loading = false; return; }
        LIKES[id] = !on;
        SESSION_LIKES[id] = !on;
        writeLikes();
        syncLike();
        toast((d.error ? "同步失败：" + d.error : "云端没接受这次喜欢") + "，已撤回");
      })
      .catch(function () {
        LIKES[id] = !on;
        SESSION_LIKES[id] = !on;
        writeLikes();
        syncLike();
        toast("云端同步失败，已撤回");
      });
  }

  /* 播放模式：按钮已去掉，固定「放完自动下一首，到尾部回到第一首」 */
  var MODES = [{ k: "all", t: "列表循环" }];
  var modeIdx = 0;

  /* 鼠标操作（页面在普通浏览器里也能用） */
  function bindPlayerMouse() {
    /* 这三个按钮在 #p-ctrl 里面，自己的点击必须吞掉冒泡，
       否则 #p-ctrl 的通用处理器会再跑一遍（喜欢被连点两次直接抵消、播放键等于没按） */
    $("#p-queue").addEventListener("click", function (e) {
      e.stopPropagation();
      state.ctrlVisible = true;
      focusQueueAndOpen();
    });
    $("#p-lbtn").addEventListener("click", function (e) {
      e.stopPropagation();
      state.ctrlVisible = true;
      focusLyricsKeyThenOpen();
    });
    $("#p-like").addEventListener("click", function (e) {
      e.stopPropagation(); state.ctrl = 0; state.ctrlVisible = true; toggleLike(); paint();
    });
    $("#p-play").addEventListener("click", function (e) {
      e.stopPropagation(); state.ctrl = 2; state.ctrlVisible = true; togglePlay();
    });

    /* 这几个按钮在 #p-ctrl 里面，而且各自有专属处理器。
       通用处理器不能再给它们挂一遍（同一个元素上的两个监听不会被 stopPropagation 挡住），
       i=0/2/4 交给上面的专属处理器，这里只处理上一首、下一首。 */
    $$("#p-ctrl div").forEach(function (d, i) {
      if (i === 0 || i === 2 || i === 4) return;
      d.addEventListener("click", function () {
        state.ctrl = i;
        state.ctrlVisible = true;
        if (i === 1) step(-1);
        else if (i === 3) step(1);
        paint();
      });
    });
    $("#p-track").addEventListener("click", function (ev) {
      if (!audio.duration) return;
      var r = this.getBoundingClientRect();
      var p = Math.min(1, Math.max(0, (ev.clientX - r.left) / r.width));
      audio.currentTime = audio.duration * p;
      paint();
    });
  }

  /* 回桌面：嵌在主界面里就发消息（不卸载页面，音乐继续放），单独打开就跳转 */
  function goHome() {
    if (window.parent !== window) { try { parent.postMessage("am-home", "*"); } catch (e) {} return; }
    location.href = "/?focus=music";
  }
  /* 顶部一行再按返回：先淡出给个视觉交代，再回 Aerial 桌面 */
  var homeLeaving = false;
  /* 回桌面只是把 iframe 藏起来，页面本身还活着：必须把淡出状态撤回去，
     否则 #stage.leaving（opacity:0）会一直挂着，再进来就是过完 logo 一片黑 */
  function resetLeave() {
    homeLeaving = false;
    var st = $("#stage");
    if (st) st.classList.remove("leaving");
    /* 回到前台时不能停在已经收掉的模态上：tvOS 里应用被重新唤起是完全重置的，
       这里至少把 quit 这种临时态收回根视图，否则状态机栈顶会把按键全吃掉 */
    if (state.mode === "quit" && !QUIT.open) {
      state.mode = "grid";
      focusPLTab();
      paint();
      fsmAlign();
    }
  }
  function goHomeSoft() {
    if (homeLeaving) return;
    homeLeaving = true;
    var st = $("#stage");
    if (st) st.classList.add("leaving");
    setTimeout(function () {
      goHome();
      /* 注意：这里不能马上撤掉淡出。宿主把应用壳收回还要 420ms，
         这时候 #stage 一恢复不透明，就会在正在缩小的壳里闪一帧音乐主页
         （"退回桌面时闪一下主页"就是这么来的）。恢复交给宿主显示时发的
         am-show，下面只留一个很长的兜底，防止消息没到永远黑着 */
      setTimeout(resetLeave, 1600);
    }, 260);
  }
  /* 宿主把应用壳重新显示出来时才撤销退场淡出（见 goHomeSoft 的注释） */
  function onAppShown() {
    resetLeave();
    retryBrokenCovers(inner);
  }
  window.addEventListener("message", function (e) { if (e.data === "am-show") onAppShown(); });
  window.addEventListener("focus", onAppShown);
  window.addEventListener("pageshow", onAppShown);
  document.addEventListener("visibilitychange", function () { if (!document.hidden) onAppShown(); });
  function openPlayerOnly() {
    if (!audio.src && !queue.length) { toast("还没有播放内容"); return; }
    /* 上次那首还没出声（没取音源或暂停着）：进来就直接播，不用再按一次播放键 */
    var needPlay = !audio.src || audio.paused;
    if (!audio.src && queue[qi]) loadAudio(qi, needPlay);
    playFrom = "grid";      /* 从主页/桌面直接进播放页：退出就回主页，不带上次的入口 */
    state.mode = "player"; state.ctrl = 3;
    state.qFocus = false;
    state.collapsed = false; state.zone = "ctrl";
    state.ctrlVisible = false;
    panelIn("player");
    armPlayerArt();
    paint();
    fsmAlign();
    armIdle();
    if (needPlay && audio.src && audio.paused) audio.play().catch(function () {});
  }
  /* ---------------- 播放页 → 歌单：标准 push-pop ----------------
     从 #pl/#detail 点歌进播放页时，tilePush 让播放页从那张卡长出来；返回时
     不能把歌单直接盖在播放器上（#pl z40 > 播放器 z30，退场动画会被遮住）。
     这里让源层先以 z29 出现在播放器下面：播放器向右退出，源层从左侧推入；
     不复制封面，不做缩放/弹跳。 */
  var playerReturning = false, playerReturnTimer = 0;
  function preparePLReturn() {
    var pl = $("#pl");
    if (!pl) return false;
    clearTimeout(plTimer); plClosing = false;
    PL.open = true;
    pl.classList.remove("out", "level0");
    pl.classList.add("on", "settled", "returning");
    setPLLevel(1);
    /* 不重建 #pl-row：这张列表刚从同一队列打开过，卡片和封面图已经是热的；
       重建会让 30 张封面重新插入，返回瞬间目标卡只剩黑底。 */
    var cards = $$("#pl-row .pl-card");
    if (PL.songs.length && cards.length === PL.songs.length) {
      PL.j = Math.max(0, Math.min(qi, PL.songs.length - 1));
      paintPL();
      var ps = plScroller();
      if (ps) ps.jumpTo(-PL.j * PL_PITCH);
      kickPLFlow();         /* 旧 DOM 的 3D transform 可能已停，回来重新挂 Cover Flow */
    } else {
      showQueuePL();        /* 没有可复用的旧 DOM 时才按当前队列重建 */
    }
    var ok = !!$("#pl-row .pl-card.focus");
    if (!ok) pl.classList.remove("returning");
    return ok;
  }
  function prepareDetailReturn() {
    var d = $("#detail");
    if (!d) return false;
    clearTimeout(panelTimers.detail);
    d.classList.remove("out");
    d.classList.add("on", "settled", "returning");
    state.mode = "detail";
    paint();                /* 恢复曲目列表焦点；封面位置在同一个 .wrap 里 */
    var ok = !!(window.__detail && $("#detail .cover"));
    if (!ok) d.classList.remove("returning");
    return ok;
  }
  function clearReturnLayer(from) {
    var el = from === "plist" ? $("#pl") : from === "detail" ? $("#detail") : null;
    if (el) el.classList.remove("returning");
  }
  function finishPlayerReturn(from) {
    clearTimeout(playerReturnTimer); playerReturnTimer = 0;
    playerReturning = false;
    var p = $("#player");
    if (p) p.classList.remove("returning", "out", "on", "settled");
    var b = $("#backBtn");
    if (b) b.style.pointerEvents = "";
    document.body.classList.remove("sheet-open");
    clearReturnLayer(from);
    if (from === "plist") {
      state.mode = "plist";
      PL.open = true;
      paintPL();
      fsmAlign();
      return;
    }
    if (from === "detail") {
      state.mode = "detail";
      paint();
      fsmAlign();
      return;
    }
    state.mode = "grid";
    paint();
    fsmAlign();
  }
  function beginPlayerReturn(from) {
    if (playerReturning) return true;
    if (from !== "plist" && from !== "detail") return false;
    if (from === "plist" ? !preparePLReturn() : !prepareDetailReturn()) return false;
    var p = $("#player");
    p.classList.remove("returning");
    void p.offsetWidth;      /* 重新起播 keyframes，不能沿用上次的终态 */
    p.classList.add("returning");
    playerReturning = true;
    state.mode = from;
    var b = $("#backBtn");
    if (b) { b.classList.remove("on"); b.style.pointerEvents = "none"; }
    clearTimeout(playerReturnTimer);
    playerReturnTimer = setTimeout(function () {
      finishPlayerReturn(from);
    }, 380);
    return true;
  }
  function closePlayer() {
    if (playerReturning) return;
    clearTimeout(idleTimer);
    state.collapsed = false; state.zone = "ctrl"; state.qFocus = false;
    hideCursor(false);
    /* 一层一层退：资料库点开播的回资料库原位置，详情页开播的回详情页。
       退回之后就把入口清掉——不然下次从主页点「播放中」进来，返回还会被
       上一次的歌单/资料库吃掉，直接弹回播放列表。 */
    var from = playFrom;
    playFrom = "grid";
    if (beginPlayerReturn(from)) return;
    panelOut("player");
    if (from === "plist") {
      PL.open = true;
      $("#pl").classList.add("on");
      setPLLevel(1);
      state.mode = "plist";
      paintPL();
      fsmAlign();
      return;
    }
    if (from === "library") {
      document.getElementById("library").classList.add("on");
      state.mode = "library";
      paint();
      fsmAlign();
      return;
    }
    if (from === "detail") {
      panelIn("detail");
      state.mode = "detail";
      paint();
      fsmAlign();
      return;
    }
    state.mode = "grid";
    paint();
    fsmAlign();
  }
  function togglePlay() {
    if (!audio.src) {
      if (queue[qi]) { loadAudio(qi, true); paint(); return; }
      toast("还没有播放内容"); return;
    }
    if (audio.paused) { audio.play().catch(function () { toast("播放失败"); }); toast("播放"); }
    else { audio.pause(); toast("暂停"); }
    paint();
  }
  /* 队列内部换歌（下一首 / 循环 / 从队列里点一首）：来源层不变，退回去还是原来那层 */
  function rePlay(list, i, quiet) {
    playAt(list, i, { kind: queueSrc.kind, id: queueSrc.id, title: queueSrc.title, from: playFrom }, quiet);
  }

  function step(d, quiet) { rePlay(queue, qi + d, quiet); }

  audio.addEventListener("timeupdate", function () {
    var d = audio.duration || 0;
    if (d) {
      $("#p-progress").style.width = (audio.currentTime / d * 100) + "%";
      $("#p-t0").textContent = fmt(audio.currentTime);
      $("#p-t1").textContent = "-" + fmt(Math.max(0, d - audio.currentTime));
    }
    var idx = -1;
    for (var i = 0; i < LYR.length; i++) { if (LYR[i].t <= audio.currentTime + 0.15) idx = i; else break; }
    lyricLines.forEach(function (l, k) { l.classList.toggle("cur", k === idx); });
    var cur = lyricLines[idx];
    if (cur && Date.now() >= lyricManualUntil) scrollLyricTo(cur);
  });
  audio.addEventListener("ended", function () {
    var m = MODES[modeIdx].k;
    /* 不在播放页（主界面 / 资料库 / 播放列表）时，自动接歌只在后台发生，
       不要把播放页拉起来打断当前页面 */
    var quiet = state.mode !== "player";
    if (m === "one") { audio.currentTime = 0; audio.play().catch(function () {}); return; }
    if (!queue.length) return;
    if (m === "shuffle") { rePlay(queue, Math.floor(Math.random() * queue.length), quiet); return; }
    if (qi < queue.length - 1) { step(1, quiet); return; }
    if (m === "all") { rePlay(queue, 0, quiet); return; }
    paint();
  });
  audio.addEventListener("play", function () {
    syncPlayIcon();
    syncWave();
    syncFlowNow();
    var lab = document.getElementById("tab-playing-lab");
    if (lab) lab.textContent = "播放中";
  });
  audio.addEventListener("pause", function () { syncPlayIcon(); syncWave(); syncFlowNow(); });

  /* ---------------- 长按：操作菜单 ---------------- */
  var MENU = [
    { i: "▶", t: "播放", act: "play" },
    { i: "⤨", t: "随机播放", act: "shuffle" },
    { i: "⇥", t: "下一首播放", act: "next" },
    { i: "＋", t: "加入待播清单", act: "queue" },
    { i: "♡", t: "加入资料库", act: "library" },
    { i: "ℹ", t: "查看专辑", act: "open" }
  ];

  function openMenu(el) {
    menuTarget = el;
    var name = el.classList.contains("card") ? $(".info .t", el).textContent : $(".meta .t", el).textContent;
    var sub = el.classList.contains("card") ? $(".info .s", el).textContent : $(".meta .s", el).textContent;
    var img = $("img", el);
    $("#m-title").textContent = name;
    $("#m-sub").textContent = sub;
    $("#m-cover").innerHTML = img ? '<img decoding="async" src="' + img.getAttribute("src") + '" alt="">' : "";
    $("#m-items").innerHTML = MENU.map(function (m, i) {
      return '<div class="mi" data-mi="' + i + '"><span class="i">' + m.i + '</span>' + m.t + '</div>';
    }).join("");
    state.mode = "menu"; state.mi = 0;
    panelIn("menu");
    paint();
  }
  function closeMenu() {
    panelOut("menu");
    state.mode = "grid";
    paint();
  }

  /* ---------------- 鼠标右键长按：取消磁贴 ----------------
     Apple Music 的卡片是「点按进入、长按操作」；这里只接管鼠标右键长按，
     不复用键盘 Enter 长按（那条路仍然打开完整操作菜单）。
     确认后只在前端隐藏卡片并写 localStorage，服务端歌单数据不动。 */
  var CARD_CONFIRM = { on: false, el: null, i: 0, closing: false, timer: null };
  function paintCardConfirm() {
    $$("#cardConfirm .qbtn").forEach(function (b, i) {
      b.classList.toggle("focus", i === CARD_CONFIRM.i);
    });
  }
  function showCardConfirm(cfg) {
    if (CARD_CONFIRM.on || !cfg) return;
    var box = $("#cardConfirm");
    if (!box) return;
    CARD_CONFIRM.on = true;
    CARD_CONFIRM.el = cfg.el || null;
    CARD_CONFIRM.i = 0;
    CARD_CONFIRM.closing = false;
    $("#cc-title").textContent = cfg.title || "";
    $("#cc-sub").textContent = cfg.sub || "";
    var btns = $$("#cardConfirm .qbtn");
    if (btns[0]) btns[0].textContent = "保留";
    if (btns[1]) btns[1].textContent = "取消磁贴";
    box.classList.remove("out");
    box.classList.add("on");
    box.setAttribute("aria-hidden", "false");
    paintCardConfirm();
    sndSelect && sndSelect();
  }
  function openCardConfirm(el) {
    if (!el || CARD_CONFIRM.on) return;
    var name = (($(".info .t", el) || {}).textContent || "这个磁贴").trim();
    showCardConfirm({
      el: el,
      title: "取消这个磁贴？",
      sub: "“" + name + "”会从当前页面隐藏，不会删除歌单本身。"
    });
  }
  function closeCardConfirm(remove) {
    if (!CARD_CONFIRM.on || CARD_CONFIRM.closing) return;
    CARD_CONFIRM.closing = true;
    /* 关闭确认层就作废这次长按，否则用户刚点“保留”又马上点同一张卡，
       会被残留的抑制窗口当成同一次长按而吞掉 */
    CARD_PRESS.fired = false;
    CARD_PRESS.until = 0;
    var box = $("#cardConfirm"), el = CARD_CONFIRM.el;
    if (box) {
      box.classList.remove("on");
      box.classList.add("out");
      box.setAttribute("aria-hidden", "true");
    }
    if (remove && el) setTimeout(function () { hideCardTile(el); }, 130);
    setTimeout(function () {
      if (box) box.classList.remove("out");
      CARD_CONFIRM.on = false;
      CARD_CONFIRM.el = null;
      CARD_CONFIRM.closing = false;
    }, 240);
  }
  function hideCardTile(el) {
    if (!el || !el.parentElement) return;
    var id = String(el.dataset.id || "");
    if (id && !hiddenSet[id]) {
      hiddenSet[id] = true;
      hiddenCards.push(id);
      saveHidden();
    }
    var rowEl = el.parentElement;
    var shelf = el.closest(".shelf");
    el.remove();
    /* data-col 是焦点/鼠标落点用的行内序号，删掉一张后要重排，
       否则鼠标点到后面的卡片会跳到不存在的列 */
    $$(".card", rowEl).forEach(function (c, i) { c.dataset.col = i; });
    if (shelf && !$(".card, .trow", shelf)) shelf.remove();
    /* 整个货架被删掉时，后面货架的 data-row 也要跟着上移 */
    reindexShelfRows();
    buildRows();
    state.row = Math.max(0, Math.min(state.row, rows.length - 1));
    state.col = Math.max(0, Math.min(state.col, (rows[state.row] || []).length - 1));
    state.wantCol = state.col;
    paint();
    toast("已取消该磁贴");
  }
  function reindexShelfRows() {
    var ri = 0;
    $$("#inner .shelf .row").forEach(function (r) {
      ri += 1;
      r.dataset.shelf = ri - 1;
      $$(".card, .trow", r).forEach(function (el, i) {
        el.dataset.row = ri;
        el.dataset.col = i;
      });
    });
  }
  function menuAction(i) {
    var m = MENU[i];
    if (!m || !menuTarget) return;
    var el = menuTarget;
    var track = trackFromEl(el);
    var list = listFromEl(el);
    var idx = +el.dataset.col || 0;
    switch (m.act) {
      case "play": closeMenu(); playAt(list, idx); return;
      case "shuffle": closeMenu(); playAt(list.slice().sort(function () { return Math.random() - .5; }), 0); return;
      case "next":
        if (track) queue.splice(qi + 1, 0, track);
        toast("已插入下一首播放"); closeMenu(); return;
      case "queue":
        if (track) queue.push(track);
        toast("已加入待播清单（共 " + queue.length + " 首）"); closeMenu(); return;
      case "library": toast("已加入资料库（演示）"); closeMenu(); return;
      case "open":
        closeMenu();
        if (el.classList.contains("card")) {
          openDetail(el.dataset.id, { name: $(".info .t", el).textContent, artist: $(".info .s", el).textContent, art: artFromImg($("img", el)) }, el);
        } else {
          playAt(list, idx);
        }
        return;
    }
  }

  /* ---------------- 待播清单 ---------------- */
  var queueClosing = false, queueTimer = null;
  function openQueue() {
    if (!queue.length) { toast("待播清单是空的"); return; }
    var a = (queue[qi] && queue[qi].attributes) || {};
    var art = artOf(a) || window.__lastArt || "";
    $("#q-bg").style.backgroundImage = art ? 'url("' + proxy(art) + '")' : "none";
    $("#q-head").textContent = (queueSrc.title ? queueSrc.title + " · " : "待播清单 · ") + queue.length + " 首";
    $("#q-row").innerHTML = queue.map(function (t, i) {
      var ta = t.attributes || {};
      var ta_art = artOf(ta);
      return '<div class="qcard" data-qi="' + i + '">' +
        '<div class="a"><img decoding="async" src="' + proxy(ta_art) + '" alt=""></div>' +
        '<div class="t">' + esc(ta.name) + '</div>' +
        '<div class="s">' + esc(ta.artistName || "") + '</div></div>';
    }).join("");
    state.mode = "queue"; state.qi = Math.max(0, qi);
    clearTimeout(queueTimer); queueClosing = false;
    var q = $("#queue");
    q.classList.remove("out");
    void q.offsetWidth;                         /* 先把 display:none 落地，入场动画才会重新起播（否则同名动画沿用上次的终态，磁贴直接是满格出现） */
    q.classList.add("on");
    paint();
    /* 刚打开直接落在正在播的那张，不要从第一张横着刷过去 */
    var qs0 = queueScroller(), qc0 = $$("#q-row .qcard")[state.qi];
    if (qs0 && qc0) qs0.jumpTo(queueCenterPos(qc0));
    /* 等卡片上屏后再铺 3D；openQueue 是待播清单的唯一入口 */
    kickQFlow();
  }
  function closeQueue() {
    if (queueClosing) return;
    stopQFlow();
    queueClosing = true;
    var q = $("#queue");
    q.classList.add("out");                     // 先播弹出收回动画
    clearTimeout(queueTimer);
    queueTimer = setTimeout(function () {
      q.classList.remove("out");
      q.classList.remove("on");
      queueClosing = false;
      state.mode = "player";
      state.collapsed = false;
      state.qFocus = false; state.ctrl = 3;     // 回到「下一首」
      paint();
      fsmAlign();                               // 清单关了，栈当场退回播放页
      armIdle();
    }, 360);   /* 退场用 --dur-page 340ms，摘 .on 必须等它演完 */
  }

  /* ---------------- Cover Flow（待播清单） ----------------
     播放页的清单入口原来是一排平面小卡；这里和主页播放列表共用同一套
     iPod Cover Flow 视觉：中间正面、两侧朝中间转并后退，横向仍交给
     ScrollEngine。拖动从 #queue 任意位置开始，松手吸附最近一张。 */
  var QF = { drag: null, suppressClick: false, clickTimer: 0 };
  var qFlowRAF = 0, qFlowQuiet = 0;
  var Q_PITCH = 576;   // 480 卡片 + 96 间距，跟 CSS 对齐
  function qFlowActive() {
    var q = $("#queue");
    return !!(state.mode === "queue" && !queueClosing && q &&
      q.classList.contains("on") && !q.classList.contains("out"));
  }
  function qCards() { return $$("#q-row .qcard"); }
  function qCenterIndex(pos) {
    var row = $("#q-row"), cards = qCards();
    if (!row || !cards.length) return 0;
    var firstCenter = cards[0].offsetLeft + cards[0].offsetWidth / 2;
    return (row.clientWidth / 2 - pos - firstCenter) / Q_PITCH;
  }
  function qFocusAtPos(pos) {
    var cards = qCards(), m = queue.length;
    if (!cards.length || !m) return;
    var idx = Math.max(0, Math.min(m - 1, Math.round(qCenterIndex(pos))));
    if (idx !== state.qi) {
      state.qi = idx;
      for (var i = 0; i < cards.length; i++) cards[i].classList.toggle("focus", i === idx);
    }
  }
  function layoutQCoverflow() {
    var row = $("#q-row"), s = queueScroller();
    if (!row || !s || !qFlowActive()) return;
    var pos = s.pos();
    var reduced = plFlowReduced();
    var cards = qCards();
    var mid = qCenterIndex(pos);
    for (var i = 0; i < cards.length; i++) {
      var card = cards[i];
      var d = i - mid;
      var ad = Math.abs(d);
      var dd = Math.max(-3.6, Math.min(3.6, d));
      var ry = reduced ? 0 : -dd * 46;
      var x = -dd * 150;
      var z = -Math.min(ad, 1) * 170 - Math.max(0, ad - 1) * 110;
      var sc = 1 - Math.min(ad, 1) * .10 - Math.max(0, ad - 1) * .05;
      var op = Math.max(0, 1 - ad * .19);
      if (i === state.qi) { sc += .02; op = 1; }
      card.style.transform = "translate3d(" + x.toFixed(2) + "px,0," + z.toFixed(2) +
        "px) rotateY(" + ry.toFixed(2) + "deg) scale(" + sc.toFixed(3) + ")";
      card.style.opacity = op.toFixed(3);
      card.style.zIndex = String(200 - Math.round(Math.min(ad, 4) * 20));
    }
  }
  function kickQFlow() {
    if (qFlowRAF) return;
    if (!qFlowActive()) return;
    qFlowQuiet = 0;
    function tick() {
      qFlowRAF = 0;
      if (!qFlowActive()) return;
      layoutQCoverflow();
      var s = queueScroller();
      var moving = !!(s && s.moving()) || !!(QF.drag && QF.drag.moved);
      if (moving) { qFlowQuiet = 0; qFlowRAF = requestAnimationFrame(tick); return; }
      /* 弹簧收敛后再多画两帧，保证最后一帧的 3D 落位也上屏 */
      if (++qFlowQuiet < 2) qFlowRAF = requestAnimationFrame(tick);
      else qFlowQuiet = 0;
    }
    qFlowRAF = requestAnimationFrame(tick);
  }
  function stopQFlow() {
    if (qFlowRAF) cancelAnimationFrame(qFlowRAF);
    qFlowRAF = 0; qFlowQuiet = 0;
    clearTimeout(QF.clickTimer);
    QF.drag = null; QF.suppressClick = false;
    var q = $("#queue");
    if (q) q.classList.remove("dragging");
  }
  function qBounds() {
    var row = $("#q-row"), cards = qCards();
    if (!row || !cards.length) return { min: 0, max: 0 };
    var mid = row.clientWidth / 2, first = cards[0], last = cards[cards.length - 1];
    return {
      max: mid - (first.offsetLeft + first.offsetWidth / 2),
      min: mid - (last.offsetLeft + last.offsetWidth / 2)
    };
  }
  function qDragStart(e) {
    if (!qFlowActive() || e.button !== 0 || QF.drag) return;
    var s = queueScroller();
    if (!s) return;
    s.stop();
    QF.drag = {
      id: e.pointerId, sx: e.clientX, sy: e.clientY,
      pos: s.pos(), x: e.clientX, t: performance.now(), vx: 0,
      moved: false, target: e.target
    };
    $("#queue").classList.add("dragging");
  }
  function qDragMove(e) {
    var d = QF.drag;
    if (!d || d.id !== e.pointerId) return;
    var dx = e.clientX - d.sx, dy = e.clientY - d.sy;
    if (!d.moved && Math.abs(dx) < 5 && Math.abs(dy) < 5) return;
    if (!d.moved) { d.moved = true; QF.suppressClick = true; }
    var now = performance.now(), dt = now - d.t;
    if (dt > 0) d.vx = d.vx * .55 + ((e.clientX - d.x) / dt) * .45;
    d.x = e.clientX; d.t = now;
    var s = queueScroller();
    if (!s) return;
    var b = qBounds();
    var want = d.pos + dx;
    /* 两端橡皮筋：首尾卡片停在中心，不把整排拖出屏幕 */
    if (want > b.max) want = b.max + (want - b.max) * .32;
    else if (want < b.min) want = b.min + (want - b.min) * .32;
    s.jumpTo(want);
    qFocusAtPos(want);
    layoutQCoverflow();
    e.preventDefault();
  }
  function qDragEnd(e) {
    var d = QF.drag;
    if (!d || d.id !== e.pointerId) return;
    QF.drag = null;
    var q = $("#queue");
    if (q) q.classList.remove("dragging");
    if (!d.moved) return;
    var s = queueScroller();
    if (!s) return;
    var m = queue.length;
    var idx = Math.round(qCenterIndex(s.pos()));
    /* 甩动：向左拖，下一张从右边滑进来 */
    if (Math.abs(d.vx) > .55) idx += d.vx < 0 ? 1 : -1;
    state.qi = Math.max(0, Math.min(Math.max(0, m - 1), idx));
    paint();
    /* 拖完松手浏览器会补一次 click，不能让它误播 */
    clearTimeout(QF.clickTimer);
    QF.clickTimer = setTimeout(function () { QF.suppressClick = false; }, 320);
  }
  function initQDrag() {
    var q = $("#queue");
    if (!q || q._qDragBound) return;
    q._qDragBound = true;
    q.addEventListener("pointerdown", qDragStart);
    window.addEventListener("pointermove", qDragMove, { passive: false });
    window.addEventListener("pointerup", qDragEnd);
    window.addEventListener("pointercancel", qDragEnd);
    window.addEventListener("resize", kickQFlow);
  }

  /* ---------------- 元素 -> 数据 ---------------- */
  function trackFromEl(el) {
    var name = el.classList.contains("card") ? $(".info .t", el).textContent : $(".meta .t", el).textContent;
    var sub = el.classList.contains("card") ? $(".info .s", el).textContent : $(".meta .s", el).textContent;
    var img = $("img", el);
    var art = artFromImg(img);
    return { id: el.dataset.id, attributes: { name: name, artistName: sub, artwork: { url: art } } };
  }
  function listFromEl(el) {
    var rowEl = el.parentElement;
    var sel = el.classList.contains("card") ? ".card" : ".trow";
    return $$(sel, rowEl).map(function (r) { return trackFromEl(r); });
  }

  /* 短按确认：打开 / 播放 */
  function activateFocused() {
    if (state.row === 0) {
      var topEl = (rows[0] || [])[state.col];
      if (!topEl) { if (state.col < 4) switchTab(state.col); return; }
      if (topEl.id === "tab-plist") { openPL(); return; }
      if (topEl.id === "tab-playing") { openPlayerOnly(); return; }
      if (topEl.id === "tab-account") { openAccount(); return; }
      if (topEl.dataset && topEl.dataset.tab === "2") { openSearchPage(); return; }
      if (state.col < 4 && topEl.closest("#tabs")) { switchTab(state.col); return; }
      topEl.click();
      return;
    }
    var el = rows[state.row] && rows[state.row][state.col];
    if (!el) return;
    window.__lastArt = artFromImg($("img", el));
    if (el.classList.contains("flow-card")) { playFlowCard(el); return; }
    if (el.classList.contains("trow")) {
      var shelf = el.closest(".shelf");
      var st = shelf ? (($(".shelf-head h2", shelf) || {}).textContent || "") : "";
      playAt(listFromEl(el), +el.dataset.col, { kind: "shelf", id: st, title: st });
    } else {
      detailFrom = "grid";
      openDetail(el.dataset.id, {
        name: $(".info .t", el).textContent,
        artist: $(".info .s", el).textContent,
        art: window.__lastArt
      }, el);
    }
  }

  /* 详情页播出来的东西，来源就是那一张（歌单/专辑/艺人/单曲） */
  function srcOfDetail() {
    var d = window.__detail || {};
    var id = String(window.__detailId || "");
    var kind = id.slice(0, 2);
    return {
      kind: kind === "pl" ? "playlist" : kind === "al" ? "album" : kind === "ar" ? "artist" : "track",
      id: id, from: "detail",
      title: ((d.album || {}).attributes || {}).name || ""
    };
  }

  /* 长按检测 */
  var pressTimer = null, longFired = false;
  function startLongPress() {
    longFired = false;
    clearTimeout(pressTimer);
    pressTimer = setTimeout(function () {
      longFired = true;
      var el = rows[state.row] && rows[state.row][state.col];
      if (el && state.row > 0) openMenu(el);
    }, 550);
  }
  /* 按下反馈（tvOS 的 UIControl.State.highlighted）：按下瞬间缩一下、压暗，马上弹回。
     激活本身已经在 keydown 里由状态机执行，这里只负责这一下视觉脉冲。 */
  function pressPulse() {
    var el = document.querySelector("#inner .focus") || document.querySelector(".focus");
    if (!el) return;
    el.classList.add("pressed");
    clearTimeout(pressPulse._t);
    pressPulse._t = setTimeout(function () { el.classList.remove("pressed"); }, 150);
  }

  document.addEventListener("keyup", function (e) {
    /* keyup 不再负责激活：激活统一在 keydown 的状态机 ok 分支里，
       免得两条路径抢着执行、或者 keyup 丢了就整页按不动。 */
    if (e.key !== "Enter") return;
    clearTimeout(pressTimer);
    longFired = false;
  });

  /* ---------------- 资料库 ----------------
     数据全部来自登录账号（/json/nm/library）：
       歌曲 = 喜欢的全部（朋友模式只来自 musicapi 歌单），
       像之前专辑栏一样用大封面网格展示 */
  var LIB = {
    cats: [
      { k: "songs", t: "歌曲" }
    ],
    cat: 0, zone: "cat", r: 0, c: 0, items: [], filter: "",
    data: null, loading: false, err: "", at: 0
  };
  var COLUMNS = 5;
  /* 鼠标在资料库右侧磁铁聚焦时，不追着鼠标滚内容（和主页 gridHoverAt 一样） */
  var noLibScroll = false;

  /* 歌曲现在和原专辑栏一样走大封面网格，不再使用竖排列表 */
  function libIsList(k) { return false; }

  function loadLibrary(force) {
    if (LIB.loading) return;
    if (LIB.data && !force) { renderLibrary(); return; }
    LIB.loading = true; LIB.err = "";
    renderLibContent();
    fetch("/json/nm/library", { cache: "no-store" })
      .then(function (r) { return r.json(); })
      .then(function (d) {
        LIB.loading = false;
        LIB.data = d;
        LIB.at = Date.now();
        if (!d.loggedIn) LIB.err = "资料库要登录网易云才能读";
        else if (d.error) LIB.err = "资料库读取失败：" + d.error;
        else mergeCloudLikes(d.likedIds);
        renderLibrary();
      })
      .catch(function (e) {
        LIB.loading = false;
        LIB.err = "资料库读取失败：" + (e && e.message || e);
        renderLibrary();
      });
  }

  /* 云端喜欢列表是准的：以它为准重排本地 ♡。
     只保留本次会话里手动点过的那些（云端可能还没刷到），别的一律听云端，
     否则别的设备取消过喜欢，这台还会一直亮着。 */
  var SESSION_LIKES = {};
  function mergeCloudLikes(ids) {
    if (!ids) return;
    var next = {};
    ids.forEach(function (id) { next[String(id)] = true; });
    Object.keys(SESSION_LIKES).forEach(function (id) {
      if (SESSION_LIKES[id]) next[id] = true; else delete next[id];
    });
    LIKES = next;
    writeLikes();
    syncLike();
  }

  /* 进页面先在后台对一次云端喜欢，免得播放页的 ♡ 和云端两套状态 */
  var likesSynced = false;
  function syncLikesOnce() {
    if (likesSynced) return;
    likesSynced = true;
    fetch("/json/nm/liked", { cache: "no-store" })
      .then(function (r) { return r.json(); })
      .then(function (d) { if (d && d.ids) mergeCloudLikes(d.ids); })
      .catch(function () { likesSynced = false; });
  }

  function libData() { return LIB.data || {}; }

  function libItems(cat) {
    var d = libData();
    if (cat === "playlists") {
      var rows = [{ type: "queue" }];
      (d.playlists || []).forEach(function (p) {
        rows.push({ type: "pl", id: p.id, name: p.name, sub: p.sub, art: p.art, count: p.trackCount });
      });
      return rows;
    }
    if (cat === "albums") {
      return (d.albums || []).map(function (a) {
        return { type: "al", id: a.id, name: a.name, sub: a.sub, art: a.art };
      });
    }
    if (cat === "artists") {
      return (d.artists || []).map(function (a) {
        return { type: "ar", id: a.id, name: a.name, sub: a.sub || "艺人", art: a.art };
      });
    }
    var liked = d.liked || [];
    return liked.map(function (s) {
      var a = (s && s.attributes) || {};
      return {
        type: "song", raw: s, id: s.id,
        name: a.name || "", sub: a.artistName || "", art: artOf(a)
      };
    });
  }

  function openLibrary() {
    state.mode = "library";
    LIB.zone = "cat"; LIB.r = 0; LIB.c = 0; LIB.filter = "";
    if (!LIB.cats[LIB.cat]) LIB.cat = 0;
    panelIn("library");
    renderLibrary();
    paint();
    /* 刚点过喜欢 / 隔了一会儿再进来，都重新拉一次：资料库要跟上云端 */
    loadLibrary(!LIB.at || Date.now() - LIB.at > 8000);
  }
  function closeLibrary() {
    panelOut("library");
    switchTab(0);
    /* 退资料库等于回到主页根：落点固定「现在收听」，并把状态机当场收回主页。
       以前只调 switchTab，栈顶还压着 music.lib.cat，下一次按键会按旧的列号
       把焦点算回「资料库」那一项——表现就是"按现在收听反而又进了资料库" */
    state.row = 0; state.col = 0; state.wantCol = 0;
    paint();
    fsmAlign();
    paint();   /* 收栈时 onEnter 动过 state，最后按最终落点再画一次焦点 */
  }

  /* ---------------- 播放列表（顶部入口） ----------------
     点进来直接看到「当前正在播的那份列表」——队列本来就记着是从哪个入口播的
     （推荐歌单 / 喜欢的音乐 / 自己的歌单），所以不用再读网络。
     想换别的歌单就按 ↓ 进歌单目录。 */
  var PL = {
    open: false, level: 0, i: 0, j: 0, live: false,
    playlists: [], songs: [], title: "", id: "", loading: false, err: "",
    drag: null, suppressClick: false, clickTimer: 0,
    restAt: 0, movingSeen: false
  };

  function openPL() {
    PL.open = true; PL.i = 0; PL.j = 0;
    plClosedBack = false;
    state.mode = "plist";
    syncBackBtn();
    var el = $("#pl");
    clearTimeout(plTimer); plClosing = false;
    el.classList.remove("out", "settled");
    void el.offsetWidth;                        /* 让 display:none 先落地，入场动画才会重新起播 */
    el.classList.add("on");
    showQueuePL();            // 只有这一层：当前正在播的那份列表
    syncHint();               // 提示跟着切：「↑↓ 选择 · Enter 播放」
    /* 状态机必须跟着切到 plist：不然下一次 Enter 还会被 grid 的 activateFocused
       接走，变成"再开一次播放列表"，而不是播放选中的那首 */
    fsmAlign();
  }
  function setPLBackdrop(art) {
    /* #pl 是 display:none 里先挂背景、再 .on 的；直接写 CSS background 时
       浏览器偶尔不取图，整页就只剩黑底，看起来像播放列表界面丢了。
       先用 Image 预加载，成功后再挂到 .pl-bg 上，确保上层背景一定在。 */
    var el = $("#pl-bg");
    if (!art) { el.style.backgroundImage = "none"; return; }
    el.style.backgroundImage = "none";
    var im = new Image();
    im.onload = function () { el.style.backgroundImage = 'url("' + im.src + '")'; };
    im.src = proxy(art, 1024) + "&v=2";
  }
  function showQueuePL() {
    var a = ((queue[qi] || queue[0] || {}).attributes) || {};
    PL.live = true;
    PL.id = queueSrc.id || "";
    PL.title = queueSrc.title || "正在播放";
    PL.songs = queue.slice();
    PL.j = Math.min(Math.max(0, qi), queue.length - 1);   // 焦点落在正在播的那首
    setPLLevel(1);
    $("#pl-cap").textContent = queue.length
      ? (PL.title + " · " + queue.length + " 首")
      : "播放列表 · 0 首";
    setPLBackdrop(artOf(a));
    renderPLView();
    /* 刚打开时直接落在"正在播的那首"，不要从第一张横着刷过去 */
    var ps = plScroller();
    if (ps) ps.jumpTo(-PL.j * PL_PITCH);
    kickPLFlow();
  }
  /* 关的时候先播收回动画（跟待播清单一样），240ms 后再真正卸掉 */
  var plClosing = false, plTimer = null, plClosedBack = false;
  /* 顶部那一行里「播放列表」的位置：返回键和上键最终都落在这里 */
  function plTabIndex() {
    var row0 = rows[0] || [];
    for (var i = 0; i < row0.length; i++) if (row0[i].id === "tab-plist") return i;
    return 0;
  }
  /* 按 data-tab 取这一颗 tab 在顶部行里的列号（顶部行 = 3 个 tab + 右侧 3 个胶囊） */
  function tabIndexByData(t) {
    var row0 = rows[0] || [];
    for (var i = 0; i < row0.length; i++) {
      if (row0[i].dataset && row0[i].dataset.tab === t) return i;
    }
    return 0;
  }
  function focusPLTab(handoff) {
    state.row = 0;
    state.col = plTabIndex();
    state.wantCol = state.col;
    paint();
    if (handoff) {
      var tab = (rows[0] || [])[state.col];
      if (tab) {
        tab.classList.remove("handoff");
        void tab.offsetWidth;          /* 重新起播 keyframes */
        tab.classList.add("handoff");
        setTimeout(function () { tab.classList.remove("handoff"); }, 300);
      }
    }
    // state 变了就把状态机的点位一起挪过去，否则下一次按键的起点还是旧位置
    if (window.FSM && FSM.sync) FSM.sync("g0_" + state.col, "music.grid");
  }

  /* 按返回键退出内容区时，主页整体回到初始状态：
     纵向滚回顶部、每行的横向偏移清零，别留在下面那截 */
  function resetGridScroll(animate) {
    if (!inner) return;
    /* animate=true：带回弹的"回到顶部"。tvOS 里按返回是从任意深度平滑滚回顶栏，
       不是一帧切过去。这里走同一个临界阻尼弹簧，只换目标：
       长距离给它更长的 response（0.55），短按仍用 0.42，落位后自动换回来。 */
    if (animate && innerScroll) {
      innerScroll.setResponse(0.55);
      innerScroll.setTarget(0);
      clearTimeout(returnT);
      returnT = setTimeout(function () {
        if (innerScroll) innerScroll.setResponse(SPRING_RESPONSE);
      }, 900);
    } else if (innerScroll) {
      innerScroll.jumpTo(0);
      inner.style.transform = "translate3d(0,0,0)";
    }
    inner.dataset.ty = "0";
    $$("#inner .row").forEach(function (r) {
      r.dataset.tx = "0";
      var s = rowScrolls.get(r);
      if (!s) { r.style.transform = "translate3d(0,0,0)"; return; }
      if (animate) { s.setResponse(0.55); s.setTarget(0); }
      else s.jumpTo(0);
    });
    if (animate) {
      clearTimeout(rowReturnT);
      rowReturnT = setTimeout(function () {
        rowScrolls.forEach(function (s) { s.setResponse(SPRING_RESPONSE); });
      }, 900);
    }
    var sc = document.getElementById("scroller");
    if (sc) sc.scrollTop = 0;
  }
  var returnT = 0, rowReturnT = 0;

  /* ---------------- 退出确认（快速两下返回） ---------------- */
  var QUIT = { open: false, i: 0, closing: false, timer: null };
  /* 直接退出音乐：tvOS 在顶部「播放列表」按返回就是回主屏，不弹确认。
     这里把原来确认框"确认退出"分支做的事情抽出来复用（复位根视图 → 回桌面）。 */
  function exitToHome() {
    if (homeLeaving) return;
    if ($("#pl").classList.contains("on")) closePL();
    var q = $("#quit");
    if (q) q.classList.remove("on", "out");
    QUIT.open = false; QUIT.closing = false; clearTimeout(QUIT.timer);
    QUIT.from = null;
    state.mode = "grid";
    state.row = 0; state.col = plTabIndex(); state.wantCol = state.col;
    resetGridScroll();
    paint();
    fsmAlign();
    setTimeout(goHomeSoft, 60);
  }

  function openQuit() {
    if (QUIT.open) return;
    QUIT.open = true; QUIT.i = 0; QUIT.closing = false;
    QUIT.from = state.mode;              /* 从哪一层问的，取消就回哪一层 */
    clearTimeout(QUIT.timer);
    var el = $("#quit");
    el.classList.remove("out");
    el.classList.add("on");
    state.mode = "quit";
    syncBackBtn();
    paintQuit();
  }
  function paintQuit() {
    $$("#quit .qbtn").forEach(function (b, i) { b.classList.toggle("focus", i === QUIT.i); });
    syncHint();
  }
  function closeQuit(exitMusic) {
    if (!QUIT.open || QUIT.closing) return;
    QUIT.closing = true;
    var el = $("#quit");
    el.classList.add("out");
    clearTimeout(QUIT.timer);
    QUIT.timer = setTimeout(function () {
      el.classList.remove("on", "out");
      QUIT.open = false; QUIT.closing = false;
      if (exitMusic) {
        /* 退出：把应用恢复到根视图再回桌面。
           这一步不能省——页面是常驻的，mode 若还停在 quit，
           状态机栈顶就一直压在 music.quit 上，再进来按键全被它吃掉（表现为卡死）。 */
        if ($("#pl").classList.contains("on")) closePL();
        QUIT.from = null;
        state.mode = "grid";
        state.row = 0; state.col = plTabIndex(); state.wantCol = state.col;
        resetGridScroll();
        paint();
        fsmAlign();
        setTimeout(goHomeSoft, 60);
        return;
      }
      /* 取消：回到问之前那一层（播放列表 / 主页顶部行） */
      state.mode = QUIT.from === "plist" ? "plist" : "grid";
      if (state.mode === "grid") focusPLTab();
      paint();
      fsmAlign();
    }, 200);
  }
  function closePL() {
    if (plClosing) return;
    stopPLFlow();
    var el = $("#pl");
    plClosing = true;
    el.classList.add("out");
    clearTimeout(plTimer);
    plTimer = setTimeout(function () {
      el.classList.remove("out", "on", "settled", "level0", "level1");
      PL.open = false; PL.live = false;
      plClosing = false;
      plClosedBack = true;        // 记住"是刚从播放列表退出来的"，再按返回就回桌面
      state.mode = "grid";
      state.row = 0; state.col = plTabIndex(); state.wantCol = state.col;
      resetGridScroll();          // 退出来主页也回到初始位置，不留在下面那截
      paint();
      fsmAlign();
    }, 400);   /* 退场动画 340ms，这里必须等它演完再摘 .on，否则黑一下断在半路 */
  }
  /* 立即收起（不播 340ms 收回动画、不动 state.mode）：从列表里点歌进播放页时用，
     否则 #pl 会一直挂着 on 藏在播放页底下，退出播放又会莫名其妙弹回来 */
  function closePLNow() {
    clearTimeout(plTimer);
    plClosing = false;
    stopPLFlow();
    var el = $("#pl");
    if (el) el.classList.remove("out", "on", "settled", "level0", "level1");
    PL.open = false;
  }
  function setPLLevel(n) {
    PL.level = n;
    $("#pl").classList.toggle("level0", n === 0);
    $("#pl").classList.toggle("level1", n === 1);
  }
  /* 焦点卡居中：整排往左推 j 张。位移不再用 CSS transition，
     交给和主滚动同一个 Apple 弹簧引擎（同一个 response 0.42、临界阻尼），
     连续按左右只改目标，中途不会重新起步，也不会"啪"地一下跳到终点 */
  var plScroll = null;
  function plScroller() {
    var row = $("#pl-row");
    if (!row) return null;
    if (!plScroll && window.ScrollEngine) {
      plScroll = ScrollEngine.forEl(row, { axis: "x", response: 0.42, damping: 1 });
      plScroll.setEl(row);
      plScroll.sync();
    }
    return plScroll;
  }
  /* 播放列表还在拖动、弹簧回弹途中，或刚停稳不足 500ms：都不允许点击/确认播放，防止误触播错歌。
     停稳时刻由 kickPLFlow 的每帧检查记录；plMoving 兜底处理没跑到帧的情况 */
  var PL_REST_MS = 100;
  function plMoving() {
    var s = plScroller();
    var live = !!(PL.drag || (s && s.moving()));
    if (live) { PL.restAt = 0; PL.movingSeen = true; return true; }
    if (PL.movingSeen) {
      if (!PL.restAt) PL.restAt = performance.now();
      PL.movingSeen = false;
    }
    return !!PL.restAt && (performance.now() - PL.restAt) < PL_REST_MS;
  }
  function paintPLFocus() {
    $$("#pl-row .pl-card").forEach(function (c, i) { c.classList.toggle("focus", i === PL.j); });
  }
  /* 当前真正停在正中间的那张卡（按弹簧位置算，和视觉居中保持一致） */
  function plCenteredIndex() {
    var s = plScroller();
    return s ? Math.round(-s.pos() / PL_PITCH) : PL.j;
  }
  /* 点在侧边卡片周围的空白区（红框范围）时，按最近的卡片认领目标，避免点了没反应 */
  function plCardNearPoint(x, y) {
    var cards = $$("#pl-row .pl-card");
    var best = null, bestDx = 1e9, bestCx = 1e9;
    for (var i = 0; i < cards.length; i++) {
      var r = cards[i].getBoundingClientRect();
      if (r.width < 2 || r.height < 2) continue;
      if (y < r.top - 140 || y > r.bottom + 140) continue;
      var dx = x < r.left ? r.left - x : x > r.right ? x - r.right : 0;
      var cx = Math.abs(x - (r.left + r.width / 2));
      if (dx < bestDx - .5 || (Math.abs(dx - bestDx) <= .5 && cx < bestCx)) {
        best = cards[i]; bestDx = dx; bestCx = cx;
      }
    }
    return bestDx <= 140 ? best : null;
  }
  function paintPL() {
    paintPLFocus();
    var s = plScroller();
    if (s) s.setTarget(-PL.j * PL_PITCH);
    kickPLFlow();
  }
  var PL_PITCH = 576;   // 卡片 480 + 间距 96，跟 CSS 对齐

  /* ---------------- Cover Flow（播放列表） ----------------
     iPod 的 Cover Flow：中间一张正面，左右两侧朝中间转、后退、压暗。
     横向位移仍交给 ScrollEngine；这里只按每张卡到中心的距离算
     rotateY / translateZ / scale，不碰 #pl-row 的 transform。
     鼠标按住 #pl 任意位置拖动＝直接改 ScrollEngine 的位置，松手后
     按最近的卡片吸附，并保留一点甩动速度。 */
  var plFlowRAF = 0, plFlowQuiet = 0;
  function plFlowReduced() {
    return !!(window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches);
  }
  function plFlowActive() {
    var el = $("#pl");
    return !!(PL.open && PL.level === 1 && !plClosing && el && el.classList.contains("on") && !el.classList.contains("out"));
  }
  function layoutPLCoverflow() {
    var row = $("#pl-row"), s = plScroller();
    if (!row || !s) return;
    var pos = s.pos();
    var reduced = plFlowReduced();
    var cards = row.children;
    for (var i = 0; i < cards.length; i++) {
      var card = cards[i];
      if (!card.classList || !card.classList.contains("pl-card")) continue;
      /* pos = 整排的 translateX；第 i 张卡中心相对视口中心 = i + pos / PITCH */
      var d = i + pos / PL_PITCH;
      var ad = Math.abs(d);
      var dd = Math.max(-3.6, Math.min(3.6, d));
      var ry = reduced ? 0 : -dd * 46;
      var x = -dd * 150;
      var z = -Math.min(ad, 1) * 170 - Math.max(0, ad - 1) * 110;
      var sc = 1 - Math.min(ad, 1) * .10 - Math.max(0, ad - 1) * .05;
      var op = Math.max(0, 1 - ad * .19);
      if (i === PL.j) { sc += .02; op = 1; }
      card.style.transform = "translate3d(" + x.toFixed(2) + "px,0," + z.toFixed(2) +
        "px) rotateY(" + ry.toFixed(2) + "deg) scale(" + sc.toFixed(3) + ")";
      card.style.opacity = op.toFixed(3);
      card.style.zIndex = String(200 - Math.round(Math.min(ad, 4) * 20));
    }
  }
  function kickPLFlow() {
    if (plFlowRAF) return;
    if (!plFlowActive()) return;
    plFlowQuiet = 0;
    function tick() {
      plFlowRAF = 0;
      if (!plFlowActive()) return;
      layoutPLCoverflow();
      var s = plScroller();
      var moving = !!(s && s.moving()) || !!(PL.drag && PL.drag.moved);
      if (moving) {
        PL.restAt = 0; PL.movingSeen = true;
        plFlowQuiet = 0; plFlowRAF = requestAnimationFrame(tick); return;
      }
      if (PL.movingSeen) {
        if (!PL.restAt) PL.restAt = performance.now();
        PL.movingSeen = false;
      }
      /* 弹簧收敛后再多画两帧，保证最后一帧的 3D 落位也上屏 */
      if (++plFlowQuiet < 2) plFlowRAF = requestAnimationFrame(tick);
      else plFlowQuiet = 0;
    }
    plFlowRAF = requestAnimationFrame(tick);
  }
  function stopPLFlow() {
    if (plFlowRAF) cancelAnimationFrame(plFlowRAF);
    plFlowRAF = 0; plFlowQuiet = 0;
    clearTimeout(PL.clickTimer);
    PL.drag = null;
    PL.suppressClick = false;
    PL.restAt = 0;
    PL.movingSeen = false;
    var v = $("#pl-view");
    if (v) v.classList.remove("dragging");
  }
  function plFocusAtPos(pos) {
    var m = PL.songs.length;
    if (!m) return;
    var idx = Math.max(0, Math.min(m - 1, Math.round(-pos / PL_PITCH)));
    if (idx !== PL.j) { PL.j = idx; paintPLFocus(); }
  }
  function plDragStart(e) {
    if (!plFlowActive() || e.button !== 0) return;
    if (PL.drag) return;
    var s = plScroller();
    if (!s) return;
    var wasMoving = s.moving();
    PL.drag = {
      id: e.pointerId, sx: e.clientX, sy: e.clientY,
      pos: s.pos(), x: e.clientX, t: performance.now(), vx: 0,
      moved: false, wasMoving: wasMoving, target: e.target
    };
    $("#pl-view").classList.add("dragging");
  }
  function plDragMove(e) {
    var d = PL.drag;
    if (!d || d.id !== e.pointerId) return;
    var dx = e.clientX - d.sx;
    var dy = e.clientY - d.sy;
    if (!d.moved && Math.abs(dx) < 5 && Math.abs(dy) < 5) return;
    var s = plScroller();
    if (!s) return;
    if (!d.moved) {
      d.moved = true;
      PL.suppressClick = true;
      /* 真正开始拖动的那一刻才停住弹簧，并按当前屏幕位置重设拖动基点，避免跳一下 */
      s.stop();
      d.pos = s.pos() - dx;
      d.x = e.clientX; d.t = performance.now(); d.vx = 0;
    }
    var now = performance.now();
    var dt = now - d.t;
    if (dt > 0) d.vx = d.vx * .55 + ((e.clientX - d.x) / dt) * .45;
    d.x = e.clientX; d.t = now;
    var m = PL.songs.length;
    var min = -(Math.max(0, m - 1)) * PL_PITCH;
    var want = d.pos + dx;
    /* 两端给一点橡皮筋阻尼，不把整排拖出屏幕 */
    if (want > 0) want = want * .32;
    else if (want < min) want = min + (want - min) * .32;
    s.jumpTo(want);
    plFocusAtPos(want);
    layoutPLCoverflow();
    e.preventDefault();
  }
  function plDragEnd(e) {
    var d = PL.drag;
    if (!d || d.id !== e.pointerId) return;
    PL.drag = null;
    if ($("#pl-view")) $("#pl-view").classList.remove("dragging");
    if (!d.moved) {
      /* 在滑动途中点了一下（没拖动）：不打断正在收敛的弹簧，这一次点击也不播歌 */
      if (d.wasMoving) {
        PL.suppressClick = true;
        clearTimeout(PL.clickTimer);
        PL.clickTimer = setTimeout(function () { PL.suppressClick = false; }, 320);
      }
      return;
    }
    var s = plScroller();
    if (!s) return;
    var m = PL.songs.length;
    var idx = Math.round(-s.pos() / PL_PITCH);
    /* 甩动：拖动方向决定下一张/上一张，和 iPhone Cover Flow 一致 */
    if (Math.abs(d.vx) > .55) idx += d.vx < 0 ? 1 : -1;
    PL.j = Math.max(0, Math.min(Math.max(0, m - 1), idx));
    paintPL();
    /* 拖完松手的那次 click 不能把歌播出去；等浏览器派发完 click 再放开 */
    clearTimeout(PL.clickTimer);
    PL.clickTimer = setTimeout(function () { PL.suppressClick = false; }, 320);
  }
  function initPLDrag() {
    var pl = $("#pl");
    if (!pl || pl._plDragBound) return;
    pl._plDragBound = true;
    pl.addEventListener("pointerdown", plDragStart);
    window.addEventListener("pointermove", plDragMove, { passive: false });
    window.addEventListener("pointerup", plDragEnd);
    window.addEventListener("pointercancel", plDragEnd);
    window.addEventListener("resize", kickPLFlow);
  }

  function renderPLView() {
    if (!PL.songs.length) {
      $("#pl-row").innerHTML = emptyState("music", "还没有播放内容",
        "从货架选一张歌单，或搜索一首歌开始播放");
      return;
    }
    $("#pl-row").innerHTML = PL.songs.map(function (s, i) {
      var a = s.attributes || {};
      return '<div class="pl-card" data-i="' + i + '"><div class="a"><img loading="eager" decoding="async" fetchpriority="' + ((i < 2 || i === PL.j) ? "high" : "low") + '" src="' + proxy(artOf(a), 480) + '" alt=""></div>' +
        '<div class="t">' + esc(a.name || "") + '</div><div class="s">' + esc(a.artistName || "") + "</div></div>";
    }).join("");
    PL.j = Math.min(Math.max(0, PL.j), PL.songs.length - 1);
    paintPL();
  }
  function plKey(k) {
    if (plClosing) return;        // 收回动画期间不响应
    var m = PL.songs.length;
    /* 列表页里的返回只负责收起列表、回到主界面（焦点回「播放列表」那一项）；
       问「是否退出」是主界面这一项的职责，不在列表页里问 */
    if (k === "Escape") { closePL(); return; }
    if (k === "ArrowLeft") { PL.j = Math.max(0, PL.j - 1); paintPL(); return; }
    if (k === "ArrowRight") { PL.j = Math.min(Math.max(0, m - 1), PL.j + 1); paintPL(); return; }
    if (k === "Enter" && m) {
      if (plMoving()) return;
      playAt(PL.songs, PL.j, {
        kind: PL.live ? (queueSrc.kind || "playlist") : "playlist",
        id: PL.id, title: PL.title, from: "plist"
      });
      return;
    }
  }

  function renderLibrary() {
    $("#l-cats").innerHTML = LIB.cats.map(function (c, i) {
      return '<div class="lcat' + (i === LIB.cat ? " on" : "") + '" data-cat="' + i + '">' + c.t + "</div>";
    }).join("");
    renderLibContent();
    /* 重渲染会把刚画好的 .focus 一起冲掉（数据是异步回来的，
       渲染完这一次没人再画，页面就变成"有内容但没有焦点框"） */
    if (state.mode === "library") paint();
  }

  function libNote(cat) {
    return "";
  }

  function renderLibContent(force) {
    var cat = LIB.cats[LIB.cat].k;
    LIB.drawn = LIB.cat;      /* 记下右侧内容现在画的是哪个分类，切分类才重建 */
    var box = $("#l-content");
    var items = LIB.items = libItems(cat);
    /* 内容签名：分类 + 状态 + 条目首尾。一样就不动 DOM —— 否则任何一次
       误调的 renderLibrary() 都会重建 .lgrid/.llist，libIn 跟着重播，
       表现就是"按左键/进出内容区，右边整块刷新" */
    var h = 0;
    for (var hi = 0; hi < items.length; hi++) {
      var key = String(items[hi].id || items[hi].name || "");
      for (var ki = 0; ki < key.length; ki++) h = (h * 31 + key.charCodeAt(ki)) | 0;
    }
    var sig = [cat, LIB.err || "", LIB.loading && !LIB.data ? "L" : "", items.length, h].join("|");
    box.classList.toggle("list", libIsList(cat));
    box.classList.toggle("grid", !libIsList(cat));
    $("#l-title").textContent = "资料库";
    if (!force && LIB.contentSig === sig && box.children.length) return;
    LIB.contentSig = sig;

    if (LIB.err) {
      $("#l-note").textContent = "";
      box.innerHTML = '<div class="lempty">' + esc(LIB.err) + "</div>";
      return;
    }
    if (LIB.loading && !LIB.data) {
      $("#l-note").textContent = "";
      box.innerHTML = '<div class="lempty">正在读取你的音乐库…</div>';
      return;
    }

    var note = libNote(cat);
    $("#l-note").textContent = note ? note : items.length + " 项";
    if (!items.length) {
      $("#l-note").textContent = "0 项";
      box.innerHTML = emptyState("music", "还没有喜欢的歌", "在播放页按 ♡，喜欢的歌会进这里");
      return;
    }

    if (libIsList(cat)) {
      box.innerHTML = '<div class="llist" id="l-list">' + items.map(function (it, i) {
        if (cat === "playlists" && it.type === "queue") {
          var cur = queue[qi];
          var t = queueSrc && queueSrc.title ? queueSrc.title : (queue.length ? "单曲播放" : "还没开始播放");
          var sub = queue.length
            ? queue.length + " 首 · " + ((cur && cur.attributes && cur.attributes.name) || "")
            : "从主页或歌单点一首歌，队列会出现在这里";
          return '<div class="lrow qrow" data-li="' + i + '">' +
            '<div class="ico">' + (audio.paused ? "❙❙" : "▶") + "</div>" +
            '<div><div class="t">' + esc(t) + '</div><div class="s">' + esc(sub) + "</div></div></div>";
        }
        if (cat === "playlists") {
          return '<div class="lrow" data-li="' + i + '">' +
            '<div class="a"><img decoding="async" src="' + proxy(it.art, 128) + '" alt=""></div>' +
            '<div><div class="t">' + esc(it.name) + '</div><div class="s">' + esc(it.sub || "") + "</div></div></div>";
        }
        var a = (it.raw && it.raw.attributes) || {};
        return '<div class="lrow" data-li="' + i + '"><div class="no">' + (i + 1) + "</div>" +
          '<div class="a"><img decoding="async" src="' + proxy(artOf(a), 128) + '" alt=""></div>' +
          '<div><div class="t">' + esc(a.name) + '</div><div class="s">' + esc(a.artistName || "") + "</div></div></div>";
      }).join("") + "</div>";
    } else {
      box.innerHTML = '<div class="lgrid" id="l-grid">' + items.map(function (it, i) {
        return '<div class="lcard" data-li="' + i + '"><div class="a"><img decoding="async" src="' + proxy(it.art, 480) + '" alt=""></div>' +
          '<div class="t">' + esc(it.name) + '</div><div class="s">' + esc(it.sub || "") + "</div></div>";
      }).join("") + "</div>";
    }
    var el = libIsList(cat) ? $("#l-list") : $("#l-grid");
    if (el) { el.style.transform = "translate(0,0)"; el.dataset.ty = "0"; }
  }

  function libIndex() {
    return libIsList(LIB.cats[LIB.cat].k) ? LIB.r : LIB.r * COLUMNS + LIB.c;
  }

  /* 从歌单播放：先把整单曲目拉回来，再从选中的那首开始排队列 */
  function playPlaylist(plId, title, fromIdx) {
    toast("正在载入「" + title + "」…");
    fetch("/json/nm/playlist?id=" + encodeURIComponent(plId))
      .then(function (r) { return r.json(); })
      .then(function (d) {
        if (!d.songs || !d.songs.length) { toast("这个歌单没有曲目"); return; }
        playAt(d.songs, fromIdx || 0, { kind: "playlist", id: plId, title: d.name || title, from: "library" });
      })
      .catch(function () { toast("歌单曲目加载失败"); });
  }

  function libActivate() {
    var cat = LIB.cats[LIB.cat].k;
    var it = LIB.items[libIndex()];
    if (!it) return;
    if (it.type === "queue") { openQueue(); return; }
    if (it.type === "pl") { playPlaylist(it.id, it.name, 0); return; }
    if (it.type === "song") {
      var list = LIB.items.filter(function (x) { return x.type === "song"; }).map(function (x) { return x.raw; });
      var i = LIB.items.slice(0, libIndex() + 1).filter(function (x) { return x.type === "song"; }).length - 1;
      /* 从这一首开始播，后面的接在它后面（整单顺延） */
      playAt(list, i, {
        kind: "liked",
        id: cat, title: "我喜欢的音乐",
        from: "library"
      });
      return;
    }
    if (it.type === "al" || it.type === "ar") {
      detailFrom = "library";
      openDetail(it.id, { name: it.name, artist: it.sub, art: it.art }, $$("#l-content .lcard, #l-content .lrow")[libIndex()]);
      return;
    }
  }

  /* 用布局坐标算，不用 getBoundingClientRect：动画进行中 rect 是滞后的，
     连续按键时会越算越偏，最后一行直接滚出可视区 */
  /* 资料库内容的竖向位移：也是同一个 Apple 弹簧。
     原来靠 dataset.ty 记一个"意图值"+ CSS transition .26s 追，
     按键连发时 CSS 还在半路，写进去的 y 已经和屏幕对不上，就会一顿一顿 */
  var libScroll = null, libScrollEl = null;
  function libScroller(wrap) {
    if (!wrap || !window.ScrollEngine) return null;
    if (!libScroll || libScrollEl !== wrap) {
      if (libScroll && libScrollEl !== wrap) libScroll.stop();   // 换分类后旧容器已脱离文档
      libScroll = ScrollEngine.forEl(wrap, { axis: "y", response: 0.42, damping: 1 });
      libScroll.setEl(wrap);
      libScrollEl = wrap;
      libScroll.sync();
    }
    return libScroll;
  }
  function libKeepVisible(el) {
    var box = $("#l-content");
    var wrap = el.parentElement;
    var isList = wrap.classList.contains("llist");
    var padTop = parseFloat(getComputedStyle(box).paddingTop) || 0;
    var vh = box.clientHeight;
    var s = libScroller(wrap);
    var y = s ? s.pos() : parseFloat(wrap.dataset.ty || "0");

    if (isList) {
      /* 列表：和歌单详情（#d-tracks）完全同一套算法——焦点行固定在倒数第三行，
         每挪一格内容都跟着走，而不是"顶到底边才整块跳一下"。用户要的就是两者一致 */
      var kids = wrap.children;
      var pitch = kids[1] ? (kids[1].offsetTop - kids[0].offsetTop) : (el.offsetHeight + 6);
      var visRows = Math.max(4, Math.floor((vh - padTop - 84) / pitch));
      var idx = 0;
      for (var i = 0; i < kids.length; i++) if (kids[i] === el) { idx = i; break; }
      var want = idx * pitch - (visRows - 4) * pitch;
      var minYl = Math.min(0, vh - (padTop + wrap.scrollHeight));
      want = Math.max(minYl, Math.min(0, -want));
      if (s) s.setTarget(want); else wrap.style.transform = "translate(0," + want + "px)";
      wrap.dataset.ty = want;
      return;
    }

    var rel = el.offsetTop - wrap.offsetTop;      // 元素在网格里的位置
    var h = el.offsetHeight;
    var bottomInset = 10;

    var topNow = padTop + rel + y;
    if (topNow < padTop) y += padTop - topNow;
    else if (topNow + h > vh - bottomInset) y -= (topNow + h - (vh - bottomInset));

    /* 不许把内容拖过自己的末尾 */
    var minY = Math.min(0, vh - (padTop + wrap.scrollHeight));
    if (y < minY) y = minY;
    if (y > 0) y = 0;

    if (s) { s.setTarget(y); }
    else { wrap.style.transform = "translate(0," + y + "px)"; }
    wrap.dataset.ty = y;
  }

  /* ---------------- 账号（电视内登录，不跳转） ---------------- */
  var ACC = { poll: null, key: "", i: 1, mode: "self", loggedIn: false };

  function modeDesc(mode) {
    return mode === "friend"
      ? "朋友账号：不同步原有资料库与歌单，点喜欢会加入朋友账号的「musicapi」歌单"
      : "自己账号：正常读取当前账号的资料库与喜欢";
  }
  function modeSwitcherHTML(mode) {
    return '<div class="amode">' +
      '<div class="abtn mode-opt' + (mode === "friend" ? "" : " on") + '" data-mode="self">自己账号</div>' +
      '<div class="abtn mode-opt' + (mode === "friend" ? " on" : "") + '" data-mode="friend">朋友账号</div>' +
      '</div>';
  }
    function focusAccountMode(mode) {
    var abs = $$("#a-body .abtn");
    for (var i = 0; i < abs.length; i++) {
      if (abs[i].dataset && abs[i].dataset.mode === mode) { ACC.i = i; return; }
    }
  }
  function bindAccountMode() {
    $$("#a-body .mode-opt").forEach(function (el) {
      el.onclick = function () { switchAccountMode(el.dataset.mode); };
    });
  }
  async function switchAccountMode(mode) {
    mode = mode === "friend" ? "friend" : "self";
    if (mode === ACC.mode) { paint(); return; }
    if (!ACC.loggedIn) {
      ACC.mode = mode;
      $$("#a-body .mode-opt").forEach(function (el) { el.classList.toggle("on", el.dataset.mode === ACC.mode); });
      var md = $("#a-mdesc"); if (md) md.textContent = modeDesc(ACC.mode);
      fetch("/json/nm/mode?mode=" + encodeURIComponent(ACC.mode)).catch(function () {});
      focusAccountMode(ACC.mode);
      paint();
      return;
    }
    try {
      var r = await fetch("/json/nm/mode?mode=" + encodeURIComponent(mode));
      var d = await r.json();
      if (!d || !d.ok) { toast((d && d.error) ? ("切换失败：" + d.error) : "切换失败"); return; }
      ACC.mode = d.mode || mode;
      toast(ACC.mode === "friend" ? "已切换为朋友账号模式" : "已切换为自己账号模式");
      /* 换模式后自动刷新：旧模式的首页缓存不能带进新模式，清掉后回到干净的 /music；
         保留 embed 以兼容桌面壳内嵌，去掉 view 避免 ?view=account 调试入口重开弹窗。 */
      try { localStorage.removeItem("am_home_cache_v1"); } catch (e) {}
      var q = new URLSearchParams(location.search);
      q.delete("view");
      var qs = q.toString();
      setTimeout(function () { location.replace("/music" + (qs ? "?" + qs : "")); }, 450);
    } catch (e) { toast("切换失败，请稍后再试"); }
  }

  function openAccount() {
    state.mode = "account";
    syncBackBtn();
    ACC.i = 0;                       /* 默认焦点由 renderAccount 落到当前账号模式上 */
    panelIn("account");
    renderAccount().then(function () {
      if (state.mode !== "account") return;
      paint();
      fsmAlign();                    /* 把状态机压上 account 层，焦点才会真的停在按钮上 */
    });
  }
  function closeAccount() {
    clearInterval(ACC.poll);
    panelOut("account");
    state.mode = "grid";
    paint();
    fsmAlign();                      /* 收栈回货架，否则下一次方向键还留在账号层 */
  }

  async function renderAccount() {
    try {
      var st = await (await fetch("/json/nm/state")).json();
      ACC.loggedIn = !!st.loggedIn;
      ACC.mode = st.mode === "friend" ? "friend" : "self";
      if (!st.loggedIn) { await renderNMQR(); return; }
      var friend = ACC.mode === "friend";
      $("#a-body").innerHTML =
        '<div class="astate"><div class="adot ok">✓</div><div>' +
        '<div class="at">' + esc(st.nickname || "已登录") + '</div>' +
        '<div class="as">网易云音乐 · ' + (friend ? "朋友账号模式" : "自己账号模式") + '</div></div></div>' +
        modeSwitcherHTML(ACC.mode) +
        '<div class="abtns"><div class="abtn" id="nm-out">退出登录</div></div>' +
        '<div class="anote">' + (friend
          ? '朋友账号模式：不同步朋友原有的歌单、收藏和喜欢；在播放页点 ♡ 会往朋友账号的「musicapi」歌单加歌并点亮红心，资料库只从「musicapi」取数据。'
          : '自己账号模式：资料库正常读取当前网易云账号的红心喜欢、收藏专辑和艺人。') + '</div>';
      bindAccountMode();
      $("#nm-out").onclick = async function () {
        await fetch("/json/nm/logout");
        toast("已退出");
        closeAccount();
      };
      focusAccountMode(ACC.mode);
    } catch (e) { toast("账号服务连接失败"); }
  }

  async function renderNMQR() {
    var r = await (await fetch("/json/nm/qr")).json();
    if (!r.img) { $("#a-body").innerHTML = '<div class="as">二维码生成失败，稍后再试</div>'; return; }
    ACC.key = r.key;
    var mode = ACC.mode === "friend" ? "friend" : "self";
    $("#a-body").innerHTML =
      '<div class="astate"><div class="adot">◍</div><div>' +
      '<div class="at">用网易云音乐 App 扫码</div><div class="as" id="a-st">等待扫码…</div></div></div>' +
      '<div class="aqr"><img decoding="async" src="' + r.img + '" alt="QR" style="object-fit:contain">' +
      '<div class="info"><div class="k">扫码后请在手机上确认</div>' +
      '<div class="u">打开网易云 App → 右上角「扫一扫」</div>' +
      '<div class="n">登录成功后这一屏会自动跳成「已登录」，首页会刷出推荐歌单。</div></div></div>' +
      modeSwitcherHTML(mode) +
      '<div class="amode-desc" id="a-mdesc">' + modeDesc(mode) + '</div>' +
      '<div class="abtns"><div class="abtn" id="a-new">刷新二维码</div></div>';
    bindAccountMode();
    focusAccountMode(mode);
    $("#a-new").onclick = renderNMQR;
    clearInterval(ACC.poll);
    ACC.poll = setInterval(async function () {
      if (state.mode !== "account") { clearInterval(ACC.poll); return; }
      try {
        var s = await (await fetch("/json/nm/qr/check?k=" + encodeURIComponent(ACC.key) + "&mode=" + encodeURIComponent(ACC.mode))).json();
        var st = $("#a-st");
        if (s.state === "ok") {
          clearInterval(ACC.poll);
          if (st) st.textContent = "登录成功";
          if (s.friendError) toast("登录成功，但 musicapi 歌单创建失败：" + s.friendError);
          else toast("登录成功：" + (s.nickname || ""));
          setTimeout(function () { closeAccount(); location.reload(); }, 900);
        } else if (s.state === "scanned" && st) st.textContent = "已扫码，请在手机上确认";
        else if (s.state === "expired" && st) st.textContent = "二维码过期，点「刷新二维码」";
      } catch (e) { /* 瞬时失败忽略 */ }
    }, 2000);
  }

  /* 旧的 Apple 登录面板（保留备用，切回 AM_SRC=apple 时用） */
  function renderTokenForm() {
    $("#a-body").innerHTML =
      '<div class="astate"><div class="adot">!</div><div>' +
      '<div class="at">还没有配置 Developer Token</div>' +
      '<div class="as">Apple Music 的登录靠 MusicKit，需要开发者账号的 .p8 私钥签出的 JWT</div></div></div>' +
      '<input id="tk" placeholder="粘贴 Developer Token（eyJhbGciOiJFUzI1NiIsImtpZCI6…）">' +
      '<div class="abtns"><div class="abtn primary" id="tk-save">保存并继续</div>' +
      '<div class="abtn" id="tk-skip">先不登录，直接用</div></div>' +
      '<div class="anote">玩法：在 Apple Developer 后台用 MusicKit 私钥签一个 ES256 的 JWT（iss=TeamID，kid=KeyID），粘到这里即可。' +
      '保存后电视会生成二维码，手机扫码完成授权，凭证回到电视，全程不离开本页面。</div>';
    var btn = $("#tk-save");
    if (btn) btn.onclick = saveToken;
    var skip = $("#tk-skip");
    if (skip) skip.onclick = function () {
      closeAccount();
      toast("当前为公开接口模式：能看能听 30 秒试听，个人资料库不可用");
    };
    var input = $("#tk");
    if (input) {
      input.addEventListener("keydown", function (e) { e.stopPropagation(); if (e.key === "Enter") saveToken(); });
      setTimeout(function () { input.focus(); }, 60);
    }
  }

  async function saveToken() {
    var t = ($("#tk").value || "").trim();
    if (!t) { toast("请先粘贴 token"); return; }
    var r = await (await fetch("/json/auth/token", {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ token: t })
    })).json();
    if (r.ok) { toast("已保存，正在生成二维码"); renderQR(); }
    else toast(r.error || "保存失败");
  }

  async function renderQR() {
    var r = await (await fetch("/json/auth/start")).json();
    if (!r.ok) { renderTokenForm(); return; }
    ACC.key = r.key;
    var qr = "https://api.qrserver.com/v1/create-qr-code/?size=460x460&data=" + encodeURIComponent(r.url);
    $("#a-body").innerHTML =
      '<div class="astate"><div class="adot">◍</div><div>' +
      '<div class="at">在手机上登录</div><div class="as" id="a-st">等待手机扫码…</div></div></div>' +
      '<div class="aqr"><img decoding="async" src="' + qr + '" alt="QR">' +
      '<div class="info"><div class="k">手机扫码，或直接打开</div>' +
      '<div class="u" id="a-url">' + r.url + "</div>" +
      '<div class="n">手机和电脑连同一个 Wi-Fi。手机上授权完，电视这边会自动变成「已登录」。</div></div></div>' +
      '<div class="abtns"><div class="abtn" id="a-new">重新生成</div><div class="abtn" id="a-token">更换 Token</div></div>';
    $("#a-new").onclick = renderQR;
    $("#a-token").onclick = renderTokenForm;

    clearInterval(ACC.poll);
    ACC.poll = setInterval(async function () {
      if (state.mode !== "account") { clearInterval(ACC.poll); return; }
      try {
        var s = await (await fetch("/json/auth/status?k=" + ACC.key)).json();
        if (s.state === "done") {
          clearInterval(ACC.poll);
          var st = $("#a-st"); if (st) st.textContent = "已完成登录";
          var dot = $(".astate .adot"); if (dot) { dot.classList.add("ok"); dot.textContent = "✓"; }
          toast("登录成功");
          setTimeout(closeAccount, 1300);
        } else if (s.state === "expired") {
          var st2 = $("#a-st"); if (st2) st2.textContent = "二维码已过期，点「重新生成」";
        }
      } catch (e) { /* 忽略瞬时失败 */ }
    }, 2000);
  }

  /* ---------------- 键盘 ---------------- */
  /* ---------- 登录门禁：没登录就扫码，不登录不让用 ---------- */
  var GATE = { on: false, key: "", poll: 0, req: 0, mode: "self" };

  function gateShow(on) {
    GATE.on = !!on;
    var g = $("#gate");
    if (g) g.classList.toggle("on", !!on);
  }

  function gateStatus(t) {
    var el = $("#g-st");
    if (el) el.textContent = t;
  }

  function gateModeUI() {
    $$("#g-mode .gopt").forEach(function (el) {
      el.classList.toggle("on", el.dataset.mode === GATE.mode);
    });
    var d = $("#g-mdesc");
    if (d) d.textContent = GATE.mode === "friend"
      ? "朋友账号：不同步原有资料库与歌单，点喜欢会加入朋友账号的「musicapi」歌单"
      : "自己账号：正常读取当前账号的资料库与喜欢";
  }

  function gateSetMode(mode, persist) {
    GATE.mode = mode === "friend" ? "friend" : "self";
    gateModeUI();
    if (persist) fetch("/json/nm/mode?mode=" + encodeURIComponent(GATE.mode)).catch(function () {});
  }

  function gateQR() {
    var my = ++GATE.req;
    gateStatus("正在获取二维码…");
    fetch("/json/nm/qr").then(function (r) { return r.json(); }).then(function (r) {
      if (my !== GATE.req || !GATE.on) return;
      if (!r.img || !r.key) throw new Error("no qr");
      GATE.key = r.key;
      var img = $("#g-qr");
      if (img) img.src = r.img;
      gateStatus("用网易云音乐 App 扫码");
      clearInterval(GATE.poll);
      GATE.poll = setInterval(gateCheck, 2000);
    }).catch(function () {
      if (my !== GATE.req || !GATE.on) return;
      gateStatus("二维码获取失败，3 秒后重试");
      setTimeout(function () { if (GATE.on) gateQR(); }, 3000);
    });
  }

  function gateCheck() {
    if (!GATE.on || !GATE.key) return;
    fetch("/json/nm/qr/check?k=" + encodeURIComponent(GATE.key) + "&mode=" + encodeURIComponent(GATE.mode)).then(function (r) { return r.json(); }).then(function (s) {
      if (!GATE.on) return;
      if (s.state === "ok") {
        clearInterval(GATE.poll);
        gateStatus(s.friendError ? "登录成功（musicapi 歌单创建失败，稍后重试）" : "登录成功，正在进入…");
        var g = $("#gate");
        if (g) g.classList.add("pulse");
        setTimeout(function () { location.reload(); }, 600);
      } else if (s.state === "scanned") {
        gateStatus("已扫码，请在手机上确认");
      } else if (s.state === "expired") {
        clearInterval(GATE.poll);
        gateStatus("二维码已过期，正在刷新…");
        gateQR();
      }
    }).catch(function () {});
  }

  function gateOpen() {
    gateModeUI();
    $$("#g-mode .gopt").forEach(function (el) {
      el.onclick = function () { gateSetMode(el.dataset.mode, true); };
    });
    gateShow(true);
    gateQR();
  }

  /* 关掉门禁：返回键可以从这里退出（原来门禁把按键全吃掉，进得去出不来）。
     goHome=true 时通知宿主回桌面，iframe 单独打开则整页回主界面。 */
  function gateClose(goHome) {
    GATE.on = false;
    GATE.req++;
    clearInterval(GATE.poll);
    var g = $("#gate");
    if (g) g.classList.remove("on", "pulse");
    if (!goHome) return;
    var embedded = /[?&]embed=1/.test(location.search);
    if (embedded) {
      try { parent.postMessage("am-home", "*"); } catch (e) {}
    } else {
      location.href = "/";
    }
  }

  /* 物理键 → 状态机动作名 */
  var KEY_ACT = {
    ArrowUp: "up", ArrowDown: "down", ArrowLeft: "left", ArrowRight: "right",
    Enter: "ok", " ": "ok",
    Escape: "back", Backspace: "back", BrowserBack: "back", GoBack: "back",
    Home: "home", BrowserHome: "home"
  };

  /* 播放页键盘/遥控：在捕获阶段先亮焦点，保证状态机 onEnter 重画时能看见；
     鼠标进入时不走这里，仍然保持默认无焦点。 */
  document.addEventListener("keydown", function (e) {
    if (state.mode === "player" && state.zone !== "lyrics") state.ctrlVisible = true;
  }, true);

  document.addEventListener("keydown", function (e) {
    /* 门禁期间只认返回/Home：其它键仍然不响应，但至少能退出去
       （不登录就没法用，可退回桌面，下次进来自动再问） */
    if (GATE.on) {
      if (["Escape","Backspace","BrowserBack","GoBack","Home","BrowserHome"].indexOf(e.key) > -1) {
        e.preventDefault(); sndBack && sndBack(); gateClose(true); return;
      }
      if (["ArrowLeft","ArrowRight","Enter"," "].indexOf(e.key) > -1) {
        e.preventDefault();
        gateSetMode(GATE.mode === "friend" ? "self" : "friend", true);
        sndMove && sndMove();
        return;
      }
      e.preventDefault(); return;
    }
    var k = e.key;
    /* 取消磁贴确认框：先拦住所有按键，避免方向键和 Enter 落到背后的货架 */
    if (CARD_CONFIRM.on) {
      e.preventDefault();
      if (k === "Escape" || k === "Backspace" || k === "BrowserBack" || k === "GoBack") {
        closeCardConfirm(false); return;
      }
      if (k === "ArrowLeft" || k === "ArrowRight") {
        CARD_CONFIRM.i = CARD_CONFIRM.i ? 0 : 1; paintCardConfirm(); return;
      }
      if (k === "Enter") { closeCardConfirm(CARD_CONFIRM.i === 1); return; }
      return;
    }
    /* 搜索独立页：整页接管方向/确认/返回，其它键留给输入框 */
    if (SP.open && spKey(e)) { e.preventDefault(); return; }
    if (state.mode === "search") {
      if (k === "Escape" || k === "Backspace" || k === "BrowserBack" || k === "GoBack") { closeSearch(); e.preventDefault(); }
      return;
    }

    /* 播放列表页有自己的按键模型（← → 选卡、Enter 播、Esc 收），
       必须抢在状态机之前：状态机里 plist 跟货架同级、不进栈，
       交给它的话 Enter 会被 grid 的 activateFocused 接走，表现就是
       "在列表里按 Enter 只会再开一次列表，歌永远播不出来"。 */
    if (state.mode === "plist") { plKey(k); e.preventDefault(); return; }

    /* 各视图的焦点点位/边都在文件末尾的「焦点状态机」里声明。
       这里只做两件事：把栈对齐到当前 mode，然后把按键交给状态机。
       状态机不认的键继续往下走老分支（输入框、账号表单这类先保持原样）。 */
    if (fsmAlign()) {
      var act = KEY_ACT[k];
      if (act) {
        var scId = currentScopeId(), beforeNode = scId ? currentNodeId(scId) : null;
        if (window.FSM && FSM.key(act, e)) {
          e.preventDefault();
          var afterNode = scId ? currentNodeId(scId) : null;
          if (act === "ok") { sndSelect(); pressPulse(); }
          else if (act === "back") sndBack();
          else if (beforeNode !== afterNode) sndMove();
          return;
        }
      }
    }
    if (state.mode === "quit") {
      e.preventDefault();
      if (QUIT.closing) return;
      if (k === "ArrowLeft" || k === "ArrowRight") { QUIT.i = QUIT.i ? 0 : 1; paintQuit(); return; }
      if (k === "Enter") { closeQuit(QUIT.i === 1); return; }
      if (k === "Escape" || k === "Backspace" || k === "BrowserBack" || k === "GoBack") { closeQuit(false); return; }
      return;
    }

    if (state.mode === "plist") { plKey(k); e.preventDefault(); return; }

    if (state.mode === "account") {
      if (k === "Escape") { closeAccount(); e.preventDefault(); }
      return;
    }

    if (state.mode === "library") {
      var catK = LIB.cats[LIB.cat].k, total = LIB.items.length;
      if (k === "Escape") {
        if (LIB.zone === "content") { LIB.zone = "cat"; paint(); } else closeLibrary();
        e.preventDefault(); return;
      }
      if (k === "ArrowLeft") {
        if (LIB.zone === "content") {
          if (!libIsList(catK) && LIB.c > 0) LIB.c--; else LIB.zone = "cat";
        }
        paint(); e.preventDefault(); return;
      }
      if (k === "ArrowRight") {
        if (LIB.zone === "cat") { LIB.zone = "content"; LIB.r = 0; LIB.c = 0; }
        else if (!libIsList(catK) && LIB.c < COLUMNS - 1 && (LIB.r * COLUMNS + LIB.c + 1) < total) LIB.c++;
        paint(); e.preventDefault(); return;
      }
      if (k === "ArrowUp") {
        if (LIB.zone === "cat") { LIB.cat = Math.max(0, LIB.cat - 1); LIB.filter = ""; LIB.r = 0; LIB.c = 0; renderLibrary(); }
        else if (LIB.r > 0) LIB.r--;
        paint(); e.preventDefault(); return;
      }
      if (k === "ArrowDown") {
        if (LIB.zone === "cat") { LIB.cat = Math.min(LIB.cats.length - 1, LIB.cat + 1); LIB.filter = ""; LIB.r = 0; LIB.c = 0; renderLibrary(); }
        else if (libIsList(catK)) { if (LIB.r < total - 1) LIB.r++; }
        else if ((LIB.r + 1) * COLUMNS + LIB.c < total) LIB.r++;
        paint(); e.preventDefault(); return;
      }
      if (k === "Enter") {
        if (LIB.zone === "cat") { LIB.zone = "content"; LIB.r = 0; LIB.c = 0; paint(); }
        else libActivate();
        e.preventDefault(); return;
      }
      return;
    }

    if (state.mode === "menu") {
      var n = MENU.length;
      if (k === "Escape") { closeMenu(); e.preventDefault(); }
      else if (k === "ArrowUp") { state.mi = (state.mi - 1 + n) % n; paint(); e.preventDefault(); }
      else if (k === "ArrowDown") { state.mi = (state.mi + 1) % n; paint(); e.preventDefault(); }
      else if (k === "Enter") { menuAction(state.mi); e.preventDefault(); }
      return;
    }

    if (state.mode === "queue") {
      if (queueClosing) { e.preventDefault(); return; }   // 收回动画期间不再响应
      if (k === "Escape") { closeQueue(); e.preventDefault(); }
      else if (k === "ArrowDown" || k === "ArrowUp") { closeQueue(); e.preventDefault(); }
      else if (k === "ArrowLeft") { state.qi = Math.max(0, state.qi - 1); paint(); e.preventDefault(); }
      else if (k === "ArrowRight") { state.qi = Math.min(queue.length - 1, state.qi + 1); paint(); e.preventDefault(); }
      else if (k === "Enter") { rePlay(queue, state.qi); e.preventDefault(); }
      return;
    }

    if (state.mode === "player") {
      e.preventDefault();

      // 终端/键盘进入播放页也不默认先点；按键一动就把焦点亮出来
      if (state.zone !== "lyrics") state.ctrlVisible = true;

      // 全屏歌词优先：↑↓ 只翻句，不唤出控制栏
      if (state.zone === "lyrics") {
        if (lyricsClosing) return;                 // 退场动画期间不再响应
        if (k === "ArrowUp") lyricStep(-1);
        else if (k === "ArrowDown") lyricStep(1);
        else if (k === "Enter") lyricPlay();
        else if (k === "ArrowLeft" || k === "Escape") { closeLyricsFull(); }
        else if (k === "Backspace") closePlayer();
        return;
      }

      armIdle();                                   // 控制区：任何按键都重新计时

      // 收起状态下，任意方向键/返回键先把控制栏叫回来
      if (state.collapsed && (k === "ArrowUp" || k === "ArrowDown" || k === "ArrowLeft" || k === "ArrowRight" || k === "Enter" || k === "Escape" || k === "Backspace")) {
        revealPlayer();
        return;
      }

      if (k === "Escape") { closePlayer(); return; }
      if (k === "Backspace") { closePlayer(); return; }

      // 焦点停在右上角清单键：Enter 再开清单，其它方向键回控制行
      if (state.qFocus) {
        if (k === "Enter") { openQueue(); }
        else if (k === "ArrowDown" || k === "ArrowLeft" || k === "ArrowRight") { state.qFocus = false; state.ctrl = 3; paint(); }
        return;
      }

      if (k === "ArrowLeft") { state.ctrl = Math.max(0, state.ctrl - 1); paint(); }
      else if (k === "ArrowRight") {
        /* 站在 ⏭ 上再往右 = 全屏歌词；和 ↑ 进清单走同一条路：
           先弹出待播清单，再从清单上叠歌词（返回也是倒着退） */
        if (state.ctrl >= 3) { focusLyricsKeyThenOpen(); }
        else { state.ctrl++; paint(); }
      }
      else if (k === "ArrowUp" || k === "q") { focusQueueAndOpen(); }
      else if (k === "Enter") {
        if (state.ctrl === 0) toggleLike();
        else if (state.ctrl === 1) step(-1);
        else if (state.ctrl === 2) togglePlay();
        else if (state.ctrl === 3) step(1);
        else focusLyricsKeyThenOpen();
      }
      return;
    }

    if (state.mode === "detail") {
      if (k === "Escape") { closeDetail(); e.preventDefault(); return; }
      var acts = $$("#d-acts .btn"), trs = $$("#d-tracks .tr");
      if (k === "ArrowLeft" || k === "ArrowRight") {
        if (state.tr < 0) state.act = state.act ? 0 : 1;
        paint(); e.preventDefault(); return;
      }
      if (k === "ArrowUp") { state.tr = state.tr <= 0 ? -1 : state.tr - 1; paint(); e.preventDefault(); return; }
      if (k === "ArrowDown") {
        if (state.tr < 0) state.tr = 0;
        else if (state.tr < trs.length - 1) state.tr++;
        paint(); e.preventDefault(); return;
      }
      if (k === "Enter") {
        var d = window.__detail || {};
        var tracks = (d.tracks || []).slice();
        if (state.tr < 0) {
          if (state.act === 1) tracks.sort(function () { return Math.random() - .5; });
          panelOut("detail");
          playAt(tracks, 0, srcOfDetail());
        } else {
          panelOut("detail");
          playAt(tracks, state.tr, srcOfDetail());
        }
        e.preventDefault(); return;
      }
      return;
    }

    /* grid */
    if (["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Enter", "Escape", "Backspace", "BrowserBack", "GoBack"].indexOf(k) > -1) e.preventDefault();
    if (k === "Escape" || k === "Backspace" || k === "BrowserBack" || k === "GoBack") {
      // 搜索结果只是临时内容：先退回原来的主页，再谈别的
      if (searchActive) { closeSearch(); return; }
      /* 列表页开着：返回就是收起列表；「是否退出」只在主界面「播放列表」那一项上问 */
      if ($("#pl").classList.contains("on")) { closePL(); return; }
      if (state.row > 0 || state.col !== plTabIndex()) {
        resetGridScroll(true);      /* 平滑滚回顶部，不要一帧切 */
        focusPLTab(true);           /* 焦点交接：淡入 + 由小放大 */
        return;
      }
      exitToHome();
      return;
    }

    if (k === "Enter") {
      if (state.row === 0) {
        var topBtn = (rows[0] || [])[state.col];
        if (topBtn && topBtn.id === "tab-plist") openPL();
        else if (topBtn && topBtn.dataset && topBtn.dataset.tab === "2") { openSearchPage(); return; }
        else if (state.col < 4) switchTab(state.col);
        else if (topBtn) topBtn.click();       // 播放中 / 账号
        return;
      }
      startLongPress();
      return;
    }
    if (k === "q") { openQueue(); return; }

    if (k === "ArrowUp") {
      if (state.row > 0) {
        // 内容区里逐行往上：回到上一行同一列的那张卡，列位置尽量保留
        state.row--;
        var upLen = (rows[state.row] || []).length;
        state.col = Math.min(state.wantCol, Math.max(0, upLen - 1));
      } else {
        // 已经在最顶那一行（tab 行）：上键什么都不做，不再往「播放列表」上跳
        return;
      }
    } else if (k === "ArrowDown") {
      if (state.row < rows.length - 1) {
        state.row++;
        var dnLen = (rows[state.row] || []).length;
        state.col = Math.min(state.wantCol, dnLen - 1);
      }
    } else if (k === "ArrowLeft") {
      if (state.col > 0) { state.col--; state.wantCol = state.col; }
    } else if (k === "ArrowRight") {
      var len = (rows[state.row] || []).length;
      if (state.col < len - 1) { state.col++; state.wantCol = state.col; }
    }
    paint();
  });

  /* ---------------- 搜索 ---------------- */
  /* 搜索结果只是临时铺在主页上的内容，按返回先退回原来的主页 */
  var searchActive = false;
  var searchSeq = 0;
  /* 搜索条就在顶部那一行（tab 右边），不再在内容区里浮一条大框 */
  function openSearch() {
    state.mode = "search";
    syncBackBtn();
    var bar = document.getElementById("searchbar");
    if (bar) {
      clearTimeout(hideSearchBar._t);
      bar.classList.remove("out");
      bar.classList.add("on");
    }
    setTimeout(function () { var q = document.getElementById("q"); if (q) q.focus(); }, 30);
  }
  function hideSearchBar() {
    var bar = document.getElementById("searchbar");
    if (!bar || !bar.classList.contains("on")) return;
    bar.classList.add("out");
    clearTimeout(hideSearchBar._t);
    hideSearchBar._t = setTimeout(function () { bar.classList.remove("on", "out"); }, 180);
  }
  function closeSearch() {
    searchSeq++;
    hideSearchBar();
    var q = document.getElementById("q");
    if (q) q.blur();
    /* 搜索还没提交时，背后仍是主页流动墙：只把搜索条收回去，不重绘整页，
       避免墙面重新起跑或整页做一次没有意义的 push-pop。 */
    var keepHome = !searchActive && FLOW.active && inner.classList.contains("flow-mode");
    searchActive = false;
    /* 退出来停在搜索这颗 tab 上（内容回主页，不回到「现在收听」那颗） */
    state.tab = 0;
    state.mode = "grid";
    $$("#tabs .tab").forEach(function (t, i) { t.classList.toggle("on", i === 0); });
    var tabs = $$("#tabs .tab");
    var si = -1;
    tabs.forEach(function (t, i) { if (t.dataset && t.dataset.tab === "2") si = i; });
    if (keepHome) {
      state.row = 0;
      state.col = si >= 0 ? si : 0;
      state.wantCol = state.col;
      paint();
      return;
    }
    renderHomeContent({
      animate: true,
      dir: -1,
      after: function () {
        state.row = 0;
        state.col = si >= 0 ? si : 0;
        state.wantCol = state.col;
        paint();
      }
    });
  }
  /* ---------------- 搜索独立页（音乐页 7） ----------------
     tvOS 的搜索是独立全屏页：大标题 + 一条搜索框 + 结果区。
     输入仍走物理键盘（已在产品上确认）；焦点只有三档：搜索框 / 搜索键 / 结果行。 */
  var SP = { open: false, i: 0, items: [], q: "" };
  function spRowEls() { return $$("#s-body .sp-row"); }
  function openSearchPage() {
    if (SP.open) return;
    SP.open = true; SP.i = 0;
    syncBackBtn();
    var pg = $("#s-page");
    pg.classList.remove("out");
    void pg.offsetWidth;
    pg.classList.add("on");
    spPaint();
    setTimeout(function () { var q = $("#s-q"); if (q) q.focus(); }, 80);
  }
  function closeSearchPage(instant) {
    if (!SP.open) return;
    SP.open = false;
    syncBackBtn();
    var pg = $("#s-page");
    var q = $("#s-q"); if (q) q.blur();
    if (instant) { pg.classList.remove("on", "out"); return; }
    pg.classList.add("out");
    setTimeout(function () { pg.classList.remove("on", "out"); }, 340);
  }
  /* 结果区滚动：和主货架同一个临界阻尼弹簧（response 0.4），只改目标。
     以前是直接写 scrollTop，按一下方向键整块位移 76px，生硬到像掉帧。 */
  var spScroll = null, spScrollEl = null;
  function spScroller() {
    var wrap = $("#s-body .sp-wrap");
    if (!wrap || !window.ScrollEngine) return null;
    if (!spScroll || spScrollEl !== wrap) {
      spScroll = ScrollEngine.forEl(wrap, { axis: "y", response: 0.4, damping: 1 });
      spScrollEl = wrap;
      spScroll.sync();
    }
    return spScroll;
  }
  /* 结果区滚动：整行对齐（tvOS 列表语义）。
     以前是"贴边就滚"：一行只露出一小条也会停在半行位置，看起来就是
     "磁贴显示不全"。现在把视口顶部对齐到行边界，要么整行在，要么整行不在 */
  function spRowStep(rows, h) {
    return rows.length > 1 ? (rows[1].offsetTop - rows[0].offsetTop) : (h + 6);
  }
  function spKeepVisible(el) {
    var box = $("#s-body"); if (!box || !el) return;
    var sc = spScroller(); if (!sc) return;
    var vh = box.clientHeight;
    var rows = spRowEls();
    var i = rows.indexOf(el);
    if (i < 0) i = 0;
    var step = spRowStep(rows, el.offsetHeight) || (el.offsetHeight + 6);
    var fit = Math.max(1, Math.floor(vh / step));      /* 一屏能放下几整行 */
    var curRow = Math.round(-sc.pos() / step);         /* 视口顶部现在落在第几行 */
    var row = curRow;
    if (i < curRow) row = i;                            /* 目标在上方：贴顶 */
    else if (i >= curRow + fit) row = i - fit + 1;      /* 目标在下方：贴底 */
    var maxRow = Math.max(0, Math.ceil((rows.length * step - vh) / step));
    row = Math.max(0, Math.min(row, maxRow));
    sc.setTarget(-row * step);
  }
  function spPaint() {
    var bar = $("#sp-bar"), go = $("#s-go");
    if (!bar) return;
    bar.classList.toggle("focus", SP.i === 0);
    go.classList.toggle("focus", SP.i === 1);
    spRowEls().forEach(function (r, i) { r.classList.toggle("focus", SP.i === i + 2); });
    spKeepVisible(spRowEls()[SP.i - 2]);
    var hint = $("#s-hint");
    if (hint) hint.textContent = SP.items.length
      ? "↑↓ 选择 · Enter 播放 · Esc 返回货架"
      : "输入后按 Enter 搜索 · Esc 返回货架";
  }
  async function runSearchPage() {
    var q = (($("#s-q") || {}).value || "").trim();
    if (!q) return;
    var body = $("#s-body");
    body.innerHTML = emptyState("search", "正在搜索…", "「" + q + "」");
    var d = {};
    try { d = await (await fetch("/json/search?q=" + encodeURIComponent(q))).json(); }
    catch (err) { body.innerHTML = emptyState("search", "搜索失败", "检查一下网络，再按 Enter 重试"); return; }
    SP.q = q; SP.items = d.items || [];
    if (!SP.items.length) {
      body.innerHTML = emptyState("search", "没有找到「" + q + "」", "换个说法试试：歌名、歌手、专辑名都可以");
      SP.i = 0;
    } else {
      body.innerHTML = '<div class="sp-wrap">' + SP.items.map(function (it, i) {
        var a = it.attributes || {};
        /* 入场由 .sp-wrap 整块做（和资料库 libIn 同一条曲线），逐行错峰已去掉 */
        return '<div class="sp-row" data-i="' + i + '">' +
          '<div class="art"><img decoding="async" src="' + proxy(artOf(a)) + '" alt=""></div>' +
          '<div class="meta"><div class="t">' + esc(a.name || "") + '</div>' +
          '<div class="s">' + esc(a.artistName || a.albumName || a.curatorName || "") + '</div></div></div>';
      }).join("") + "</div>";
      SP.i = 2;
    }
    spScroll = null; spScrollEl = null;
    var sc0 = spScroller();
    if (sc0) sc0.jumpTo(0); else body.scrollTop = 0;
    spPaint();
  }
  /* 只吃方向/确认/返回，其余键留给输入框自己输入 */
  function spKey(e) {
    var k = e.key;
    if (k === "Escape" || k === "Backspace" && !(($("#s-q") || {}).value || "").length) {
      closeSearchPage(); return true;
    }
    /* 纵向一档一档走：输入框 ↔ 搜索按钮 ↔ 结果行。
       以前结果区按 ↑ 一步跳回输入框，跨过了按钮，看着像"跳了一帧" */
    var last = 1 + SP.items.length;
    if (k === "ArrowDown") { if (SP.i < last) SP.i++; spPaint(); return true; }
    if (k === "ArrowUp") { if (SP.i > 0) SP.i--; spPaint(); return true; }
    if (k === "ArrowLeft") {
      if (SP.i === 1) SP.i = 0;
      else if (SP.i > 1) SP.i = 1;
      spPaint(); return true;
    }
    if (k === "ArrowRight") {
      if (SP.i === 0) SP.i = 1;
      else if (SP.i === 1 && SP.items.length) SP.i = 2;
      spPaint(); return true;
    }
    if (k === "Enter") {
      if (SP.i <= 1) { runSearchPage(); return true; }
      var it = SP.items[SP.i - 2];
      if (it) {
        closeSearchPage(true);
        playAt(SP.items, SP.i - 2, { kind: "search", id: SP.q, title: "搜索：" + SP.q });
      }
      return true;
    }
    return false;
  }
  (function bindSearchPage() {
    var q = document.getElementById("s-q");
    if (q) q.addEventListener("keydown", function (e) {
      if (e.key === "Enter") { e.preventDefault(); e.stopPropagation(); runSearchPage(); }
      else if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); closeSearchPage(); }
    });
    var go = document.getElementById("s-go");
    if (go) go.addEventListener("click", function () { SP.i = 1; spPaint(); runSearchPage(); });
  })();

  (function bindSearch() {
    var q = document.getElementById("q"), go = document.getElementById("qgo");
    if (go) go.addEventListener("click", runSearch);
    if (q) q.addEventListener("keydown", function (e) {
      e.stopPropagation();
      if (e.key === "Enter") runSearch();
      if (e.key === "Escape") closeSearch();
    });
  })();

  /* 空状态插画（tvOS 的空列表不用光秃秃一行字：图标 + 标题 + 一句引导） */
  function emptyState(kind, title, note) {
    var art = {
      search: '<circle cx="46" cy="46" r="27"/><path d="M66 66l22 22"/>',
      music: '<path d="M38 74V34l44-10v40"/><circle cx="30" cy="76" r="10"/><circle cx="74" cy="66" r="10"/>',
      list: '<path d="M30 40h56M30 60h56M30 80h36"/>'
    }[kind] || '<circle cx="56" cy="56" r="26"/>';
    return '<div class="empty" role="status">' +
      '<svg class="art" viewBox="0 0 112 112" fill="none" stroke="currentColor" stroke-width="4.5" ' +
      'stroke-linecap="round" stroke-linejoin="round">' + art + '</svg>' +
      '<div class="t">' + esc(title) + '</div>' +
      (note ? '<div class="n">' + esc(note) + '</div>' : '') +
      '</div>';
  }
  async function runSearch() {
    var q = $("#q").value.trim();
    if (!q) return;
    var seq = ++searchSeq;
    toast("搜索：" + q);
    var d = await (await fetch("/json/search?q=" + encodeURIComponent(q))).json();
    if (seq !== searchSeq) return;
    hideSearchBar();
    state.mode = "grid";
    var items = d.items || [];
    var isSong = !items.length || items[0].type === "songs";
    if (!items.length) {
      /* 空结果：独立空态，不进货架（否则是一栏空标题） */
      swapInnerContent(function () {
        FLOW.active = false;
        inner.classList.remove("flow-mode");
        $("#inner").innerHTML = emptyState("search", "没有找到「" + q + "」",
          "换个说法试试：歌名、歌手、专辑名都可以");
        state.row = 0; state.col = 0;
        searchActive = true;
        paint();
      }, true, 1);
      return;
    }
    renderShelves([{
      title: "「" + q + "」的" + (isSong ? "歌曲" : "歌单"),
      note: items.length + (isSong ? " 首" : " 个"),
      style: isSong ? "list" : "poster",
      stack: isSong,
      items: items
    }], {
      animate: true,
      dir: 1,
      after: function () {
        state.row = 1; state.col = 0;
        searchActive = true;
        paint();
      }
    });
  }

  /* ---------------- 鼠标辅助 ---------------- */
  /* 沉浸态（进播放页）鼠标直接禁用 + 隐藏：这类页面本来是遥控器操作，
     指针留在屏幕上既挡画面，又会因为手碰到鼠标把焦点抢走。
     用一个 body class 同时管两件事：CSS 里 cursor:none，下面三个监听器直接 return。 */
  var NO_CURSOR = "nocursor";
  /* 鼠标不再整页禁用：指针默认可见，点击/滚轮/悬停都正常。
     NO_CURSOR 仅保留给旧的隐藏逻辑兜底，不再主动开启。 */
  function mouseOff() { return document.body.classList.contains(NO_CURSOR); }
  function hideCursor(on) {
    /* html 和 body 都要挂：body 不满屏时，指针落在 html 的空白区就会漏出一个箭头 */
    var de = document.documentElement;
    if (on) {
      document.body.classList.add(NO_CURSOR); de.classList.add(NO_CURSOR);
    } else {
      document.body.classList.remove(NO_CURSOR); de.classList.remove(NO_CURSOR);
      lastMX = -1; lastMY = -1; mouseMovedAt = 0;   /* 回来时别拿旧坐标误判成"鼠标刚动" */
    }
  }
  /* 只有「鼠标真的动了」才让悬停抢焦点；否则按方向键滚动时，
     鼠标底下划过的卡片会把焦点抢走，看起来像自己往右跳。 */
  var mouseMovedAt = 0, lastMX = -1, lastMY = -1;
  /* 播放页：由真实鼠标位移驱动，不在 mouseover 里做。
     这样进入播放页时指针即使停在某个按钮上，也保持「默认无焦点」；
     一移动，指到哪个键就亮哪个键，离开控制区就熄灭。 */
  function playerHover(e) {
    if (state.mode !== "player" || state.zone === "lyrics") return;
    /* 3 秒空闲后控制区整体上了 pointer-events:none，elementFromPoint 指不到按钮；
       先在任何真实鼠标位移时把播放页控制区唤回来，再做按钮命中。 */
    if (state.collapsed) {
      state.collapsed = false;
      state.ctrlVisible = true;
      state.zone = "ctrl";
      clearTimeout(idleTimer);
      paint();
      armIdle();
    }
    var t = document.elementFromPoint(e.clientX, e.clientY);
    var qb = t && t.closest ? t.closest("#p-queue") : null;
    var pd = t && t.closest ? t.closest("#p-ctrl div") : null;
    if (qb && !qb.classList.contains("is-disabled")) {
      if (state.ctrlVisible && state.qFocus) return;
      state.collapsed = false; state.zone = "ctrl"; state.qFocus = true; state.ctrlVisible = true;
      clearTimeout(idleTimer);
      paint();
      if (window.FSM && FSM.sync) FSM.sync("qbtn", "music.player");
      return;
    }
    if (pd && !pd.classList.contains("is-disabled")) {
      var ci = +pd.dataset.c;
      if (!(ci >= 0)) return;
      if (state.ctrlVisible && !state.qFocus && state.ctrl === ci) return;
      state.collapsed = false; state.zone = "ctrl"; state.qFocus = false;
      state.ctrl = ci; state.ctrlVisible = true;
      clearTimeout(idleTimer);
      paint();
      if (window.FSM && FSM.sync) FSM.sync(["like", "prev", "play", "next", "lyr"][ci], "music.player");
      return;
    }
    if (state.ctrlVisible) {
      state.ctrlVisible = false; state.qFocus = false;
      paint();
      armIdle();          // 指针离开控制区后才恢复 3 秒自动收起
    }
  }
  document.addEventListener("mousemove", function (e) {
    /* 指针被藏起来了：只要不在播放页，鼠标一动就还回来（TV 上永远不会动，等于没影响） */
    if (mouseOff()) {
      if (state.mode !== "player") hideCursor(false);
      else return;
    }
    var moved = Math.abs(e.clientX - lastMX) > 2 || Math.abs(e.clientY - lastMY) > 2;
    if (moved) mouseMovedAt = Date.now();
    lastMX = e.clientX; lastMY = e.clientY;
    if (moved) {
      playerHover(e);
      gridHoverAt(e.clientX, e.clientY);
      libHoverAt(e.clientX, e.clientY);
    }
  });
  /* 搜索结果用 stack 列表：每首 .trow 在 rows 里各占一行，
     data-row 还是货架序号，不能直接拿来当焦点行。按元素反查 rows 下标。 */
  function gridRowIndex(el) {
    if (el && el.classList.contains("trow") && el.closest(".stack")) {
      for (var i = 0; i < rows.length; i++) {
        if (rows[i] && rows[i][0] === el) return i;
      }
      return -1;
    }
    return el ? +el.dataset.row : -1;
  }

  /* 音乐主页/搜索结果磁铁焦点：鼠标指到哪张卡、哪一行，白框吸到哪。
     用 elementFromPoint 取指针下真实卡片，不靠 mouseover 的“刚移动”时间窗；
     只改 state.row/col 和焦点，不触发 keepVisible，所以页面不会追着鼠标跑。 */
  function gridHoverAt(x, y) {
    if (state.mode !== "grid") return;
    if (Date.now() < gridHoverHoldUntil) return;   // 滚轮换行动画期间不抢
    if (CARD_CONFIRM.on) return;
    var hit = document.elementFromPoint(x, y);
    var gc = hit && hit.closest && hit.closest("#inner .card, #inner .trow, #inner .flow-card");
    if (!gc) return;
    var gr = gridRowIndex(gc);
    var gcol = (gc.classList.contains("trow") && gc.closest(".stack")) ? 0 : +gc.dataset.col;
    if (!(gr >= 0) || !(gcol >= 0)) return;
    if (gr === state.row && gcol === state.col) return;
    state.row = gr; state.col = gcol; state.wantCol = gcol;
    noGridScroll = true;
    paint();
    noGridScroll = false;
    if (window.FSM && FSM.sync) FSM.sync("g" + gr + "_" + gcol, "music.grid");
  }

  /* 资料库右侧磁铁焦点：鼠标指到专辑卡 / 歌曲行，焦点吸到该卡。
     和主页一样只改 LIB 坐标与 .focus，不调 libKeepVisible，内容区不跟着鼠标滚。
     鼠标移到右侧时才从左侧分类切到内容区；进入资料库不动鼠标则仍停在左侧。 */
  function libHoverAt(x, y) {
    if (state.mode !== "library") return;
    var hit = document.elementFromPoint(x, y);
    var liEl = hit && hit.closest && hit.closest("#l-content .lcard, #l-content .lrow");
    if (!liEl) return;
    var idx = +liEl.dataset.li;
    if (!(idx >= 0)) return;
    var isList = libIsList(LIB.cats[LIB.cat].k);
    var lr = isList ? idx : Math.floor(idx / COLUMNS);
    var lc = isList ? 0 : idx % COLUMNS;
    if (LIB.zone === "content" && LIB.r === lr && LIB.c === lc) return;
    LIB.zone = "content";
    LIB.r = lr; LIB.c = lc;
    noLibScroll = true;
    paint();
    if (window.FSM) {
      var top = FSM.active();
      if (top && top.id === "music.lib.content") FSM.sync("i" + idx, "music.lib.content");
      else fsmAlign();
    }
    noLibScroll = false;
  }

  document.addEventListener("mouseover", function (e) {
    if (mouseOff()) return;
    if (Date.now() - mouseMovedAt > 700) return;   // 指针没动，忽略这次经过
    if (state.mode === "detail") {
      var dtr = e.target.closest("#d-tracks .tr");
      if (dtr) {
        state.tr = +dtr.dataset.i;
        mouseMovedAt = 0;
        noDetailScroll = true;   // 焦点跟到指针下的行，但列表保持当前位置
        paint();
        noDetailScroll = false;
        return;
      }
    }
  });

  /* 音乐主页滚轮：一格 = 一整个货架行，而不是连续像素滚动。
     state.row 是货架行下标（0 是顶部 tab），一次手势只跳一行；左键点击不参与滚动。 */
  var gridWheelLock = 0;
  var gridHoverHoldUntil = 0;   // 滚轮换行时短暂屏蔽磁铁焦点
  var gridWheelIdle = null;
  function gridRowY(rowIndex) {
    if (rowIndex <= 0) return 0;
    var row = rows[rowIndex];
    if (!row || !row.length) return 0;
    var shelf = row[0].closest && row[0].closest(".shelf");
    var top = shelf ? shelf.offsetTop : row[0].offsetTop;
    var maxUp = Math.max(0, inner.scrollHeight - scroller.clientHeight + PAD_BOTTOM);
    return Math.max(-maxUp, Math.min(0, -(top - PAD_TOP)));
  }
  function gridWheelStep(dir) {
    var next = Math.max(0, Math.min(rows.length - 1, state.row + dir));
    if (next === state.row) return false;
    state.row = next;
    state.col = 0;
    state.wantCol = 0;
    /* 流动歌曲墙三行同屏，滚轮只换焦点行，不滚动整页 */
    if (inner.querySelector(".flow-wall")) { paint(); return true; }
    paint();
    var y = gridRowY(next);
    var s = getInnerScroll();
    if (s) s.setTarget(y);
    else inner.style.transform = "translate3d(0," + y + "px,0)";
    inner.dataset.ty = y;
    return true;
  }

  /* 鼠标滚轮：音乐主页按货架行跳；搜索结果的自由网格仍保留连续阻尼滚动。
     资料库右侧内容（专辑/歌曲）继续独立滚动，不移动左侧分类。 */
  document.addEventListener("wheel", function (e) {
    if (e.ctrlKey) return;
    var unit = e.deltaMode === 1 ? 16 : (e.deltaMode === 2 ? (scroller.clientHeight || 1080) : 1);
    var delta = (e.deltaY || 0) * unit;
    if (!delta) return;

    /* 全屏歌词：滚轮只上下浏览歌词，不切歌、不改播放进度。
       必须是歌词层，避免播放页控制栏或待播清单误接管。 */
    var lyrEl = $("#p-lyrics");
    if (state.zone === "lyrics" && lyrEl && lyrEl.classList.contains("fullscreen")) {
      e.preventDefault();
      lyricWheel(delta);
      return;
    }

    if (state.mode === "library") {
      var content = e.target.closest && e.target.closest("#l-content");
      if (!content) return;
      var wrap = content.querySelector(".lgrid, .llist");
      if (!wrap) return;
      var sLib = libScroller(wrap);
      if (!sLib) return;
      var padTop = parseFloat(getComputedStyle(content).paddingTop) || 0;
      var minY = Math.min(0, content.clientHeight - (padTop + wrap.scrollHeight));
      if (minY >= 0) return;                 // 内容没超出，不抢页面滚动
      e.preventDefault();
      var nextLib = Math.max(minY, Math.min(0, sLib.target() - delta));
      sLib.setTarget(nextLib);
      return;
    }

    if (state.mode === "detail") {
      /* 详情曲目：和资料库内容一样，只在列表内接管滚轮；
         滚轮只平移列表，不逐行跳焦点，鼠标悬停只改焦点 */
      var dbox = $("#d-tracks"), dinner = $("#d-inner");
      if (!dbox || !e.target.closest || !e.target.closest("#d-tracks")) return;
      e.preventDefault();
      var ds = detailScroller();
      if (!dinner || !ds) return;
      var dmax = Math.max(0, dbox.scrollHeight - dbox.clientHeight);
      if (!dmax) return;
      ds.setTarget(Math.max(-dmax, Math.min(0, ds.target() - delta)));
      return;
    }

    if (state.mode !== "grid") return;
    if (searchActive) {                       // 搜索结果自由滚，不强行按行吸附
      var s = getInnerScroll();
      if (!s) return;
      e.preventDefault();
      var maxUp = Math.max(0, inner.scrollHeight - scroller.clientHeight + PAD_BOTTOM);
      s.setTarget(Math.max(-maxUp, Math.min(0, s.target() - delta)));
      return;
    }
    /* 主页：一次滚轮手势只走一行（向上滚轮=上一行，向下=下一行） */
    e.preventDefault();
    gridHoverHoldUntil = Date.now() + 650;   // 换行动画期间，鼠标经过不抢焦点
    clearTimeout(gridWheelIdle);
    gridWheelIdle = setTimeout(function () { gridWheelLock = 0; }, 180);
    if (gridWheelLock) return;
    gridWheelLock = 1;
    gridWheelStep(delta > 0 ? 1 : -1);
  }, { passive: false });

  /* 鼠标右键长按卡片：只认 #inner 里的推荐/首页磁贴。
     和普通左键点击共存：右键按住 600ms 弹确认框；左键仍是原来的打开/播放。 */
  var CARD_PRESS = { timer: null, el: null, sx: 0, sy: 0, fired: false, until: 0 };
  function clearCardPress() {
    clearTimeout(CARD_PRESS.timer);
    CARD_PRESS.timer = null;
  }
  document.addEventListener("pointerdown", function (e) {
    if (e.button !== 2 || CARD_CONFIRM.on) return;
    var el = state.mode === "grid" ? e.target.closest("#inner .card") : null;
    if (!el) return;
    clearCardPress();
    CARD_PRESS.el = el;
    CARD_PRESS.sx = e.clientX;
    CARD_PRESS.sy = e.clientY;
    CARD_PRESS.fired = false;
    CARD_PRESS.timer = setTimeout(function () {
      CARD_PRESS.fired = true;
      CARD_PRESS.until = Date.now() + 900;
      openCardConfirm(el);
    }, 600);
  });
  document.addEventListener("pointermove", function (e) {
    if (!CARD_PRESS.timer) return;
    if (Math.abs(e.clientX - CARD_PRESS.sx) > 12 || Math.abs(e.clientY - CARD_PRESS.sy) > 12) clearCardPress();
  });
  document.addEventListener("pointerup", clearCardPress);
  document.addEventListener("pointercancel", clearCardPress);
  /* 右键长按不能把系统菜单弹出来；确认框打开时也屏蔽 */
  document.addEventListener("contextmenu", function (e) {
    if (e.target.closest("#inner .card") || CARD_CONFIRM.on) e.preventDefault();
  });

  document.addEventListener("click", function (e) {
    /* 待播清单拖动结束后，浏览器仍会补一次 click；有位移就只收卡片，不换歌 */
    if (QF.suppressClick && e.target.closest("#queue")) {
      e.preventDefault(); e.stopPropagation();
      QF.suppressClick = false;
      return;
    }
    /* Cover Flow 拖动结束后浏览器仍会补一次 click；有位移就只收卡片，不播歌 */
    if (PL.suppressClick && e.target.closest("#pl")) {
      e.preventDefault(); e.stopPropagation();
      PL.suppressClick = false;
      return;
    }
    var ccb = e.target.closest("#cardConfirm .qbtn");
    if (ccb) { closeCardConfirm(+ccb.dataset.cc === 1); return; }
    if (e.target.id === "cardConfirm") { closeCardConfirm(false); return; }
    if (CARD_CONFIRM.on) return;
    /* 主页流动歌曲墙的玻璃迷你播放条：点一下进播放页 */
    if (e.target.closest("#flowNow")) { openPlayerOnly(); return; }
    if (CARD_PRESS.fired && e.target.closest("#inner .card") === CARD_PRESS.el &&
        Date.now() < CARD_PRESS.until) {
      e.preventDefault(); e.stopPropagation();
      CARD_PRESS.fired = false;
      return;
    }
    var qb = e.target.closest("#quit .qbtn");
    if (qb && state.mode === "quit") { QUIT.i = +qb.dataset.a; paintQuit(); closeQuit(QUIT.i === 1); return; }
    if (e.target.closest("#tab-home")) {
      /* 搜索态同一槽位是返回：先收搜索，回主页；非搜索态仍是回 Aerial */
      if (state.mode === "search" || searchActive) closeSearch();
      else goHomeSoft();
      return;
    }
    if (e.target.closest("#tab-plist")) { openPL(); return; }
    var plcard = e.target.closest("#pl .pl-card");
    var plOnCard = !!plcard;
    if (!plcard && state.mode === "plist" && PL.level === 1 && PL.songs.length &&
        e.target.closest("#pl-view") && !e.target.closest(".pl-cap, .pl-hint")) {
      plcard = plCardNearPoint(e.clientX, e.clientY);
    }
    if (plcard && state.mode === "plist" && PL.level === 1 && PL.songs.length) {
      /* 滑动/回弹/停稳冷却期间不响应点按，防止误触 */
      if (plMoving()) { e.preventDefault(); e.stopPropagation(); return; }
      var pi = +plcard.dataset.i;
      var cur = plCenteredIndex();
      /* 点到非居中卡片（或它周围红框内的空白）：先把它吸附居中，不播放；
         居中停稳后再点一次居中卡片才进播放页。空白区永远不触发播放 */
      if (pi !== cur) {
        e.preventDefault(); e.stopPropagation();
        PL.j = pi;
        paintPL();
        return;
      }
      if (!plOnCard) { e.preventDefault(); e.stopPropagation(); return; }
      PL.j = pi;
      playAt(PL.songs, PL.j, { kind: "playlist", id: PL.id, title: PL.title, from: "plist" });
      return;
    }
    /* 点其它入口（左侧 tab / 播放中 / 账号）时先把播放列表收掉 */
    if (PL.open && e.target.closest("#tabs .tab, #tab-playing, #tab-account")) closePL();
    var tab = e.target.closest("#tabs .tab");
    if (tab) { switchTab(+tab.dataset.tab); return; }
    /* 详情页（歌单 / 专辑）里的歌曲行：点一行就直接播这首 */
    var dtr = e.target.closest("#d-tracks .tr");
    if (dtr && state.mode === "detail") {
      var dtracks = ((window.__detail || {}).tracks || []).slice();
      state.tr = +dtr.dataset.i;
      panelOut("detail");
      playAt(dtracks, state.tr, srcOfDetail());
      return;
    }
    var dact = e.target.closest("#d-acts .btn");
    if (dact && state.mode === "detail") {
      var dtracks2 = ((window.__detail || {}).tracks || []).slice();
      var act = +(dact.dataset.act || 0);
      if (act === 1) dtracks2.sort(function () { return Math.random() - .5; });
      panelOut("detail");
      playAt(dtracks2, 0, srcOfDetail());
      return;
    }
    var mi = e.target.closest("#m-items .mi");
    if (mi) { menuAction(+mi.dataset.mi); return; }
    var lc = e.target.closest("#l-cats .lcat");
    if (lc) {
      /* 资料库左侧分类：点击只把焦点落到这一行，不自动跳进右侧内容区。
         进入资料库默认停在当前分类，鼠标悬停不再抢焦点。 */
      LIB.cat = +lc.dataset.cat; LIB.filter = ""; LIB.r = 0; LIB.c = 0;
      LIB.zone = "cat";
      renderLibrary(); paint(); return;
    }
    var litem = e.target.closest("#l-content .lcard, #l-content .lrow");
    if (litem) {
      var li = +litem.dataset.li;
      LIB.zone = "content";   /* 记住焦点在内容区，从播放页退回来还落在这张卡上 */
      if (libIsList(LIB.cats[LIB.cat].k)) { LIB.r = li; } else { LIB.r = Math.floor(li / COLUMNS); LIB.c = li % COLUMNS; }
      libActivate(); return;
    }
    var qc = e.target.closest("#q-row .qcard");
    if (qc) { rePlay(queue, +qc.dataset.qi); return; }
    var el = e.target.closest(".card, .trow, .flow-card");
    if (el && state.mode === "grid") {
      var gr = gridRowIndex(el);
      var gcol = (el.classList.contains("trow") && el.closest(".stack")) ? 0 : +el.dataset.col;
      if (!(gr >= 0) || !(gcol >= 0)) return;
      state.row = gr; state.col = gcol; state.wantCol = gcol;
      noGridScroll = true;
      paint();
      noGridScroll = false;
      activateFocused();
      return;
    }
    if (e.target.closest("#tab-playing")) { openPlayerOnly(); return; }
    if (e.target.closest("#tab-account")) openAccount();
  });

  /* 右上角返回按钮：鼠标点击 / 键盘 Enter·Space 都走同一套层级回退 */
  var backBtnEl = $("#backBtn");
  if (backBtnEl) {
    backBtnEl.addEventListener("click", function (e) {
      e.preventDefault(); e.stopPropagation(); goBack();
    });
    backBtnEl.addEventListener("keydown", function (e) {
      if (e.key === "Enter" || e.key === " " || e.key === "Spacebar") {
        e.preventDefault(); e.stopPropagation(); goBack();
      }
    });
  }

  /* 舞台缩放 */
  function fit() {
    var s = Math.min(window.innerWidth / 1920, window.innerHeight / 1080);
    $("#stage").style.transform = "translate(-50%,-50%) scale(" + s + ")";
  }
  window.addEventListener("resize", fit);

  /* ================= 焦点状态机：音乐页的状态图 =================
     每个 mode 一个状态；点位直接从真实 DOM/数据里取，列表变了也不用改按键代码。
     状态切换不在各处 openXxx 里插钩子，而是按键时把栈对齐到当前 mode（fsmAlign），
     这样散落在二十几处的 state.mode = ... 一处都不用动。
     调试：控制台 FSM.dump() 看整张图，FSM.trace(20) 看最近跳转。 */

  /* 主网格：第 0 行是 tab，第 1 行起是货架 */
  FSM.define("music.grid", {
    grid: true,
    focusClass: "",
    page: "main",        /* 页面标签：音乐主页；edges 里写 'main:down' 就能做页面级跳转 */
    crossRowFirst: true, /* 换行一律回目标行第一项：货架卡片尺寸/排布各不相同，按列对会跳错卡 */
    nodes: function () {
      var out = [], last = rows.length - 1;
      rows.forEach(function (row, ri) {
        row.forEach(function (el, ci) {
          /* 边界标签：优先用元素上写的 data-edge="bottom"（可空格分隔多个），
             没写就按位置推——第一行是 top、最后一行是 bottom、行首 left、行尾 right。
             有了这个，方向键走不动时才知道该不该"咚"一下。 */
          var edge = (el && el.dataset && el.dataset.edge) || "";
          if (!edge) {
            var tags = [];
            if (ri === 0) tags.push("top");
            if (ri === last) tags.push("bottom");
            if (ci === 0) tags.push("left");
            if (ci === row.length - 1) tags.push("right");
            edge = tags.join(" ");
          }
          /* 级数标签：第 0 行（tab 栏）是 1 级，往下每行 +1。
             状态机记录里会写成 hop:"1>2"，一眼看出这次是几级跳到几级。 */
          out.push({ id: "g" + ri + "_" + ci, row: ri, col: ci, el: el, edge: edge, lvl: ri + 1, page: "main" });
        });
      });
      return out;
    },
    onEnter: function (n, prev) {
      if (!n) return;
      var dx = 0, dy = 0;
      if (prev && prev.row != null && n.row != null) {
        dx = Math.max(-1, Math.min(1, n.col - prev.col));
        dy = Math.max(-1, Math.min(1, n.row - prev.row));
      }
      state.row = n.row; state.col = n.col; state.wantCol = n.col;
      paint();
      tiltTo(n.el, dx, dy);
    },
    /* 上键只上移一层：内容区 → 顶部 tab 行。
       tvOS 里 tab 行就是内容区的上一层，落点必须是"当前这颗 tab"，
       而不是越过它直接跳到右边的「播放列表」胶囊（那是同层的另一项，跨层跳会丢焦点上下文）。
       例外只留一条：主页「推荐歌单」那一栏上键回「播放列表」，这是用户明确要的落点。 */
    edges: {
      "*:up": function (cur) {
        /* 搜索结果只是临时铺在主页上的一层：上键回「搜索」这颗 tab，不碰播放列表 */
        if (searchActive) return "g0_" + tabIndexByData("2");
        if (!cur || !cur.el || !cur.el.closest) return false;
        var shelfEl = cur.el.closest(".shelf");
        var first = $("#inner") && $("#inner").firstElementChild;
        if (!shelfEl || !first || shelfEl !== first) return false;
        /* 竖排列表（stack）不是货架卡片那一套，不套这条落点 */
        if (!$(".row", shelfEl)) return false;
        return "g0_" + plTabIndex();
      }
    },
    /* 走不动就是到边界了：响一声闷的 + 闪一圈边 */
    onBlocked: function (a, cur) {
      var dir = { up: "top", down: "bottom", left: "left", right: "right" }[a];
      if (!dir) return false;
      var tags = (cur && cur.edge) || "";
      if (tags.indexOf(dir) < 0) return false;
      sndEdge();
      bumpEdge(cur && cur.el);
      return true;
    },
    onKey: function (a) {
      if (a === "back") {
        if (searchActive) { closeSearch(); return true; }
        /* 「是否退出」只在主界面「播放列表」这一项上问；
           列表页开着时返回只收列表，其它层级逐层退 */
        if ($("#pl").classList.contains("on")) { closePL(); return true; }
        if (state.row > 0 || state.col !== plTabIndex()) {
          resetGridScroll(true); focusPLTab(true); return true;
        }
        exitToHome();
        return true;
      }
      if (a === "ok") {
        /* 激活只有这一条路：不管焦点在 tab 还是卡片，都走 activateFocused。
           以前这里 row>0 只开长按计时、真正激活挂在 keyup 上，keyup 一丢就"按了没反应"。 */
        activateFocused();
        return true;
      }
      return false;
    }
  });

  /* 播放页：控制栏 5 个按钮 + 右上角清单键；收起时任何方向键先叫回控制栏 */
  FSM.define("music.player", {
    page: "nowplaying",
    focusClass: "",
    /* 控制栏是一行横排的点位，必须按网格算左右；不加这个只有上下能动，
       播放页就会出现"左右键按不动、Enter 一直落在同一个键上" */
    grid: true,
    nodes: function () {
      if (state.collapsed) return [];
      if (state.qFocus) return [{ id: "qbtn", row: 0, col: 4, disabled: !queue.length }];
      return [
        { id: "like", row: 0, col: 0 }, { id: "prev", row: 0, col: 1 },
        { id: "play", row: 0, col: 2 }, { id: "next", row: 0, col: 3 },
        /* 这首歌没有歌词：歌词键置灰且不进焦点链（tvOS 的 disabled） */
        { id: "lyr",  row: 0, col: 4, disabled: !(LYR && LYR.length) }
      ];
    },
    onEnter: function (n) {
      if (!n) return;
      /* 全屏歌词是压在播放页上的一层：这时候 player 只是栈里的底座，
         不能把 zone 抢回控制栏，否则歌词会被"收"回去（以前按歌词键之后
         歌词一闪就没了，就是这里被 onEnter 重置） */
      if (state.zone === "lyrics") return;
      if (n.id === "qbtn") { state.qFocus = true; }
      else {
        state.qFocus = false;
        state.ctrl = ["like", "prev", "play", "next", "lyr"].indexOf(n.id);
        if (state.ctrl < 0) state.ctrl = 2;
      }
      state.zone = "ctrl";
      paint();
    },
    edges: {
      /* 站在 ⏭ 上按 → ：焦点先跳到右边那格（全屏歌词键），停一拍自动打开歌词。
         这条边必须写在状态机里——纯几何推导只会把焦点右移到 lyr 就结束、不会"进"，
         所以以前按右键只看到焦点挪过去、画面没反应 */
      "next:right": function () { focusLyricsKeyThenOpen(); return true; },
      "*:up": function () {
        if (state.collapsed) { revealPlayer(); return true; }
        if (state.qFocus) return false;
        focusQueueAndOpen(); return true;
      },
      "qbtn:down": "next", "qbtn:left": "next", "qbtn:right": "next"
    },
    onKey: function (a) {
      if (a === "back") { closePlayer(); return true; }
      if (a !== "ok") return false;
      if (state.collapsed) { revealPlayer(); return true; }
      if (state.qFocus) { openQueue(); return true; }
      if (state.ctrl === 0) toggleLike();
      else if (state.ctrl === 1) step(-1);
      else if (state.ctrl === 2) togglePlay();
      else if (state.ctrl === 3) step(1);
      else focusLyricsKeyThenOpen();   /* 全屏歌词键：先走清单那一层，再叠上歌词 */
      return true;
    }
  });

  /* 待播清单：上下任一键都是收起来（原行为），左右换选，确认重播 */
  FSM.define("music.queue", {
    page: "nowplaying",
    focusClass: "",
    nodes: function () {
      return $$("#q-row .qcard").map(function (el, i) { return { id: "q" + i, row: 0, col: i, el: el }; });
    },
    onEnter: function (n) {
      if (!n) return;
      state.qi = +String(n.id).slice(1);
      paint();
    },
    edges: {
      "*:up": function () { if (!queueClosing) closeQueue(); return true; },
      "*:down": function () { if (!queueClosing) closeQueue(); return true; }
    },
    onKey: function (a) {
      if (a === "back") { closeQueue(); return true; }
      if (a === "ok") { rePlay(queue, state.qi); return true; }
      return false;
    }
  });

  /* 全屏歌词：没有可选点位，上下翻句 */
  FSM.define("music.lyrics", {
    page: "nowplaying",
    focusClass: "",
    onKey: function (a, e) {
      if (lyricsClosing) return true;
      if (a === "up") { lyricStep(-1); return true; }
      if (a === "down") { lyricStep(1); return true; }
      if (a === "ok") { lyricPlay(); return true; }
      if (a === "left" || a === "back") {
        if (e && e.key === "Backspace") closePlayer();
        else closeLyricsFull();
        return true;
      }
      return false;
    }
  });

  /* 详情：上排两个动作按钮 + 下面整张曲目表（同一张网格） */
  FSM.define("music.detail", {
    page: "detail",
    focusClass: "",
    nodes: function () {
      /* 这张专辑/歌单没有曲目：两个动作键置灰、跳过焦点 */
      var empty = !(window.__detail && (window.__detail.tracks || []).length);
      var out = $$("#d-acts .btn").map(function (el, i) { return { id: "act" + i, row: 0, col: i, el: el, disabled: empty }; });
      $$("#d-tracks .tr").forEach(function (el, i) {
        out.push({ id: "tr" + i, row: 1 + i, col: 0, el: el });
      });
      return out;
    },
    onEnter: function (n) {
      if (!n) return;
      if (n.id.indexOf("act") === 0) { state.act = +n.id.slice(3) || 0; state.tr = -1; }
      else { state.tr = +n.id.slice(2) || 0; }
      paint();
    },
    onKey: function (a) {
      if (a === "back") { closeDetail(); return true; }
      if (a === "ok") {
        var d = window.__detail || {};
        var tracks = (d.tracks || []).slice();
        if (state.tr < 0) {
          if (state.act === 1) tracks.sort(function () { return Math.random() - .5; });
          panelOut("detail");
          playAt(tracks, 0, srcOfDetail());
        } else {
          panelOut("detail");
          playAt(tracks, state.tr, srcOfDetail());
        }
        return true;
      }
      return false;
    }
  });

  /* 资料库左栏：分类列表 */
  /* 资料库/详情这类列表页的"顶到边界"反馈：和主页货架同一套（sndEdge + bump）。
     主页的边界标签由 FSM 根据节点位置自动推，这里显式写 edge，
     免得竖排/网格两套布局各推一套还推错。 */
  function libBlocked(a, cur) {
    var dir = { up: "top", down: "bottom", left: "left", right: "right" }[a];
    if (!dir) return false;
    var tags = (cur && cur.edge) || "";
    if (tags.indexOf(dir) < 0) return false;
    sndEdge();
    bumpEdge(cur && cur.el);
    return true;
  }

  FSM.define("music.lib.cat", {
    page: "library",
    focusClass: "",
    nodes: function () {
      var n = $$("#l-cats .lcat");
      return n.map(function (el, i) {
        var tags = ["left"];
        if (i === 0) tags.push("top");
        if (i === n.length - 1) tags.push("bottom");
        return { id: "c" + i, row: i, col: 0, el: el, edge: tags.join(" ") };
      });
    },
    onEnter: function (n) {
      if (!n) return;
      var cat = +String(n.id).slice(1) || 0;
      /* 同一个分类：只可能是"从右侧内容区按了 ← 回来"或者状态机收栈时重入。
         这时绝不能重建 —— 重建会让 .lgrid/.llist 的 libIn 重播一遍，
         表现就是"一进内容区右侧整块刷新"，而且会把 focus 位置清零 */
      if (LIB.cat === cat && LIB.drawn === cat) return;
      LIB.cat = cat;
      LIB.filter = ""; LIB.r = 0; LIB.c = 0;
      renderLibrary();
    },
    onKey: function (a) {
      if (a === "right" || a === "ok") { LIB.zone = "content"; paint(); return true; }
      if (a === "back") { closeLibrary(); return true; }
      return false;
    },
    onBlocked: libBlocked
  });

  /* 资料库内容区：大封面网格 5 列，和原专辑栏布局一致 */
  FSM.define("music.lib.content", {
    page: "library",
    grid: true,
    focusClass: "",
    nodes: function () {
      var els = $$("#l-content .lcard, #l-content .lrow");
      var isList = libIsList(LIB.cats[LIB.cat].k);
      var rows = isList ? els.length : Math.ceil(els.length / COLUMNS);
      return els.map(function (el, i) {
        var r = isList ? i : Math.floor(i / COLUMNS), c = isList ? 0 : i % COLUMNS;
        var tags = [];
        if (r === 0) tags.push("top");
        if (r === rows - 1) tags.push("bottom");
        if (c === 0) tags.push("left");
        /* 列表时每行只有一格，右边也是边界；网格时最后一列才是 */
        if (isList || c === Math.min(COLUMNS, els.length - r * COLUMNS) - 1) tags.push("right");
        return { id: "i" + i, row: r, col: c, el: el, edge: tags.join(" ") };
      });
    },
    onEnter: function (n) {
      if (!n) return;
      var i = +String(n.id).slice(1) || 0;
      if (libIsList(LIB.cats[LIB.cat].k)) { LIB.r = i; }
      else { LIB.r = Math.floor(i / COLUMNS); LIB.c = i % COLUMNS; }
      paint();
    },
    onKey: function (a) {
      if (a === "back") { LIB.zone = "cat"; paint(); return true; }
      if (a === "ok") { libActivate(); return true; }
      if (a === "left" && LIB.c === 0) { LIB.zone = "cat"; paint(); return true; }
      return false;
    },
    onBlocked: libBlocked
  });

  /* 长按菜单 */
  FSM.define("music.menu", {
    page: "menu",
    wrap: true,
    focusClass: "",
    nodes: function () {
      return $$("#m-items .mi").map(function (el, i) { return { id: "m" + i, row: i, col: 0, el: el }; });
    },
    onEnter: function (n) {
      if (!n) return;
      state.mi = +String(n.id).slice(1) || 0;
      paint();
    },
    onKey: function (a) {
      if (a === "ok") { menuAction(state.mi); return true; }
      if (a === "back") { closeMenu(); return true; }
      return false;
    }
  });

  /* 播放列表页：层级多（列表 → 歌单 → 歌），先把按键整体转给 plKey，
     位置在下面的 route 里登记，等这一页单独重做时再拆成节点 */
  FSM.define("music.plist", {
    page: "library",
    focusClass: "",
    onKey: function (a, e) {
      var table = { up: "ArrowUp", down: "ArrowDown", left: "ArrowLeft", right: "ArrowRight", ok: "Enter", back: "Escape" };
      plKey(table[a] || (e && e.key));
      return true;
    }
  });

  /* 账号弹窗：模式切换 + 退出登录一行，左右切、Enter 执行、Esc 关闭。
     以前这里没有 scope，fsmAlign 会把栈按回货架，方向键和 Enter 全打在背后的卡片上，
     弹窗里的按钮又只有 onclick —— 键盘/遥控器点不到，就是"两个按钮不能点 + 能操作背后元素"。 */
  FSM.define("music.account", {
    page: "account",
    grid: true,
    wrap: false,
    focusClass: "focus",
    nodes: function () {
      return $$("#a-body .abtn").map(function (el, i) { return { id: "a" + i, row: 0, col: i, el: el }; });
    },
    onEnter: function (n) {
      if (!n) return;
      var abs = $$("#a-body .abtn");
      var idx = abs.indexOf(n.el);
      ACC.i = idx >= 0 ? idx : 0;
    },
    onKey: function (a) {
      if (a === "ok") {
        var el = $$("#a-body .abtn")[ACC.i];
        if (el && el.onclick) el.onclick();
        return true;
      }
      if (a === "back") { closeAccount(); return true; }
      return false;
    }
  });

  /* 退出确认：左取消 / 右退出 */
  FSM.define("music.quit", {
    page: "quit",
    wrap: true,
    focusClass: "",
    nodes: function () {
      return [{ id: "no", row: 0, col: 0 }, { id: "yes", row: 0, col: 1 }];
    },
    onEnter: function (n) {
      if (!n) return;
      QUIT.i = n.id === "yes" ? 1 : 0;
      paintQuit();
    },
    onKey: function (a) {
      if (a === "ok") { closeQuit(QUIT.i === 1); return true; }
      if (a === "back") { closeQuit(false); return true; }
      return false;
    }
  });

  /* mode → 状态，以及该状态下当前应该落在哪个点位 */
  function currentScopeId() {
    /* 全屏歌词可以是叠在待播清单之上的一层（歌词键的路径：播放页 → 清单 → 歌词），
       所以 zone 优先于 mode 判断 */
    if (state.zone === "lyrics" && state.mode !== "grid") return "music.lyrics";
    if (state.mode === "player") return state.zone === "lyrics" ? "music.lyrics" : "music.player";
    if (state.mode === "library") return LIB.zone === "cat" ? "music.lib.cat" : "music.lib.content";    if (state.mode === "grid") return "music.grid";
    if (state.mode === "detail") return "music.detail";
    if (state.mode === "queue") return "music.queue";
    if (state.mode === "menu") return "music.menu";
    if (state.mode === "plist") return "music.plist";
    if (state.mode === "account") return "music.account";
    if (state.mode === "quit") return "music.quit";
    return "";
  }
  function currentNodeId(scopeId) {
    if (scopeId === "music.grid") return "g" + state.row + "_" + state.col;
    if (scopeId === "music.player") return state.qFocus ? "qbtn" : (["like", "prev", "play", "next", "lyr"][state.ctrl] || "play");
    if (scopeId === "music.queue") return "q" + Math.max(0, state.qi);
    if (scopeId === "music.detail") return state.tr >= 0 ? ("tr" + state.tr) : ("act" + state.act);
    if (scopeId === "music.menu") return "m" + state.mi;
    if (scopeId === "music.lib.cat") return "c" + LIB.cat;
    if (scopeId === "music.lib.content") return "i" + libIndex();
    if (scopeId === "music.quit") return QUIT.i ? "yes" : "no";
    if (scopeId === "music.account") return "a" + Math.max(0, ACC.i | 0);
    return null;
  }
  /* 当前视图在状态机里应该是几层：栈底货架，往上逐层压。
     Apple 的模态层就是这个语义：player 压在货架上，queue 压在 player 上，
     lyrics 再压在 queue 上；返回就一层层弹，不会一步跳回最底。 */
  function wantStack() {
    var w = currentScopeId();
    if (!w || w === "music.grid") return ["music.grid"];
    var qOn = $("#queue") && $("#queue").classList.contains("on");
    if (w === "music.lyrics") {
      return qOn
        ? ["music.grid", "music.player", "music.queue", "music.lyrics"]
        : ["music.grid", "music.player", "music.lyrics"];
    }
    if (w === "music.queue") return ["music.grid", "music.player", "music.queue"];
    if (w === "music.player") return ["music.grid", "music.player"];
    /* 播放列表是音乐应用自己的根列表，跟货架同级，不额外压一层 */
    if (w === "music.plist") return ["music.grid"];
    return ["music.grid", w];      /* 详情/资料库/歌单/菜单：单层模态 */
  }
  /* 让状态机的栈和当前视图对齐（视图即真相，跟 UIKit 一样：页面换栈就换）。 */
  function fsmAlign() {
    if (!window.FSM) return false;
    var want = wantStack();
    var top = want[want.length - 1];
    /* 稳定态直接返回：不让每次按键都收栈重建（否则 onEnter 会反复触发） */
    var t0 = FSM.active();
    if (t0 && t0.id === top && FSM.depth === want.length) {
      /* 层次没变，但这一层内部的点位可能变了（比如从歌词退回控制栏、
         落点从「歌词键」挪回「下一首」），跟着 state 同步一次。
         music.grid 必须一起同步：搜索结果、资料库、账号这些老分支是直接改
         state.row/col 的，不同步的话状态机停在旧节点上，下一次方向键会从
         旧位置算边——表现就是"搜索结果里按上键没反应/落到原来那颗 tab" */
      if (top === "music.player") FSM.sync(currentNodeId(top), top);
      else if (top === "music.grid") FSM.sync(currentNodeId(top), top);
      return true;
    }
    /* 收栈前先记住视图此刻的真实落点：pop 会触发栈底 scope 的 onEnter，
       把 state 拉回栈里存着的旧节点（比如从资料库退出来，列号会跳回「资料库」），
       那不是视图要的落点，收栈后要按这里记的值改回去 */
    var wantBase = currentNodeId("music.grid");
    /* 收栈到栈底。以前只在目标是货架时才收，从播放页退回货架时栈底若不是 grid
       （比如 home），sync 会把 grid 点位塞进别人的 scope，按键全被错误 scope 吃掉
       —— 那就是"从播放返回后按键无效" */
    while (FSM.depth > 1) FSM.pop();
    var base = FSM.active();
    if (!base || base.id !== "music.grid") {
      if (!FSM.depth) FSM.push("music.grid", { node: wantBase || currentNodeId("music.grid") });
      else FSM.replace("music.grid", { node: wantBase || currentNodeId("music.grid") });
    } else {
      // 老分支（输入框、库、搜索这些）会直接改 state.row/col，这里统一对齐一次
      FSM.sync(wantBase || currentNodeId("music.grid"), "music.grid");
    }
    /* sync 只改节点不碰 state：把 pop 期间被 onEnter 改掉的落点按视图改回来 */
    if (wantBase) {
      var mb = /^g(\d+)_(\d+)$/.exec(wantBase);
      if (mb) { state.row = +mb[1]; state.col = +mb[2]; state.wantCol = state.col; }
    }
    for (var i = 1; i < want.length; i++) {
      FSM.push(want[i], { node: currentNodeId(want[i]) });
    }
    return true;
  }

  /* ---------------- 按键日志（调试用） ----------------
     每个 keydown 记一条：按之前/之后的状态、状态机栈、状态机的处理理由。
     批量 POST 到 /log/keys，服务端追加进 logs/keys.log（JSON Lines）。
     控制台随时可取：__keylog(20) 看最近 20 条。 */
  var KLOG = { buf: [], timer: null, recent: [] };
  /* 当前焦点元素"画没画出来、看不看得见"——排查"按了没反应"全靠这个字段 */
  function focusDiag() {
    var f = document.querySelector(".focus");
    if (!f) return "none";
    var n = f, hid = "";
    while (n && n !== document.body) {
      var cs = getComputedStyle(n);
      if (cs.display === "none" || cs.visibility === "hidden" || +cs.opacity === 0) { hid = "hidden:" + (n.id || n.className); break; }
      n = n.parentElement;
    }
    var r = f.getBoundingClientRect();
    var inView = r.width > 0 && r.height > 0 && r.bottom > 0 && r.top < innerHeight && r.right > 0 && r.left < innerWidth;
    return (f.id || f.className) + (hid ? "|" + hid : (inView ? "|in" : "|OUT")) +
      "@" + Math.round(r.top) + "," + Math.round(r.left) + "," + Math.round(r.width) + "x" + Math.round(r.height);
  }
  function klogSnap() {
    var t = (window.FSM && FSM.active) ? FSM.active() : null;
    return {
      mode: state.mode, row: state.row, col: state.col, wantCol: state.wantCol,
      node: (t && t.nodeId) || "", scope: (t && t.id) || "", depth: window.FSM ? FSM.depth : 0,
      /* 页面 / 级数：和状态机记录里的 page、lvl 对得上，排查跨级跳动时直接看这两个 */
      pg: (window.FSM && FSM.page) ? FSM.page() : "", lvl: (t && t.node && t.node.lvl) || "",
      fx: focusDiag(), hint: (document.getElementById("hint") || {}).textContent || "",
      ty: (document.getElementById("inner") || {}).dataset ? document.getElementById("inner").dataset.ty : "",
      pz: (document.getElementById("stage") || {}).className || ""
    };
  }
  function klogFlush() {
    KLOG.timer = null;
    var b = KLOG.buf.splice(0, KLOG.buf.length);
    if (!b.length) return;
    try {
      fetch("/log/keys", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(b),
        keepalive: true
      }).catch(function () { /* 页面卸载/切页时这个 POST 会被 abort，不算错误 */ });
    } catch (e) {}
  }
  function klogPush(o) {
    KLOG.recent.push(o);
    if (KLOG.recent.length > 200) KLOG.recent.shift();
    KLOG.buf.push(o);
    if (KLOG.buf.length > 200) KLOG.buf.shift();
    if (!KLOG.timer) KLOG.timer = setTimeout(klogFlush, 500);
  }
  window.__keylog = function (n) { return KLOG.recent.slice(-(n || 20)); };

  document.addEventListener("keydown", function (e) {
    var before = klogSnap(), t0 = performance.now();
    setTimeout(function () {
      var tr = (window.FSM && FSM.trace) ? (FSM.trace(1) || [])[0] : null;
      klogPush({
        k: e.key, code: e.keyCode, def: !!e.defaultPrevented,
        dt: Math.round((performance.now() - t0) * 10) / 10,
        b: before, a: klogSnap(),
        fsm: tr ? (tr.scope + ' ' + tr.action + ' ' + (tr.from || '-') + '>' + (tr.to || '-') + ' ' + (tr.why || '')) : ''
      });
    }, 0);
  }, false);

  /* 启动取首页：网易云接口偶发没就绪时，不能把空白当成功。
     单次 12s 上限 + 3 次重试；仍失败就保持加载态并在后台继续补拉，不渲染空货架。
     上次成功的首页写入 localStorage，下次启动先用缓存瞬时上屏（封面走本地缓存），
     进入后再后台拉最新数据，封面预载完成后用淡出/淡入平滑替换当前墙面。 */
  var HOME_CACHE_KEY = "am_home_cache_v1";
  var HOME_CACHE_TTL = 7 * 24 * 60 * 60 * 1000;
  function homeCacheUsable(d) {
    return !!(d && d.flow && d.flow.items && d.flow.items.length >= 8);
  }
  function readHomeCache() {
    try {
      var rec = JSON.parse(localStorage.getItem(HOME_CACHE_KEY) || "null");
      if (!rec || !rec.at || Date.now() - rec.at > HOME_CACHE_TTL || !homeCacheUsable(rec.data)) return null;
      return rec.data;
    } catch (e) { return null; }
  }
  function saveHomeCache(d) {
    if (!homeCacheUsable(d)) return;
    try {
      localStorage.setItem(HOME_CACHE_KEY, JSON.stringify({
        at: Date.now(),
        data: {
          storefront: d.storefront || "cn", source: d.source || "netease",
          loggedIn: d.loggedIn, mode: d.mode,
          shelves: d.shelves || [], flow: d.flow, cachedAt: d.cachedAt || Date.now()
        }
      }));
    } catch (e) {}
  }
  function homeFlowSig(d) {
    var items = (d && d.flow && d.flow.items) || [];
    return items.map(function (it) {
      var a = (it && it.attributes) || {};
      return (it && it.id != null ? it.id : "") + "|" + artOf(a);
    }).join("\n");
  }
  function bootSleep(ms) {
    return new Promise(function (r) { setTimeout(r, ms); });
  }

  async function fetchHomeOnce() {
    var ctl = typeof AbortController !== "undefined" ? new AbortController() : null;
    var timer = ctl ? setTimeout(function () { ctl.abort(); }, 12000) : null;
    try {
      var r = await fetch("/json/home", { cache: "no-store", signal: ctl ? ctl.signal : undefined });
      if (!r.ok) throw new Error("HTTP " + r.status);
      var d = await r.json();
      if (d && d.error) throw new Error(d.error);
      /* 首页主内容 = 融合后的流动歌曲墙；兼容旧数据里的推荐货架兜底 */
      var flowItems = (d && d.flow && d.flow.items) || [];
      var shelves = (d && d.shelves) || [];
      if (!flowItems.length && !shelves.some(function (s) { return s.id === "rec" && s.items && s.items.length; })) {
        throw new Error("首页数据不完整");
      }
      saveHomeCache(d);
      return d;
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  var homePainted = false, homeReadySent = false, homeCoverReady = Promise.resolve();
  function notifyHomeReady() {
    if (homeReadySent) return;
    homeReadySent = true;
    var ld = $("#loading");
    if (ld) ld.style.display = "none";
    /* 封面画完再告诉桌面"可以起入场动画了"：两帧 rAF 保证这一帧真的上了屏 */
    requestAnimationFrame(function () {
      requestAnimationFrame(function () {
        try { if (parent !== window) parent.postMessage("am-ready", "*"); } catch (e) {}
      });
    });
  }
  function paintHome(d) {
    DATA = d;
    if (homePainted) return;
    homePainted = true;
    var ld = $("#loading");
    if (ld) ld.textContent = "正在加载封面…";
    renderHomeContent();
    state.row = 1; state.col = 0;
    paint();
    /* 等主页流动墙的封面加载完再进入，避免一进场看到一排空黑块。
       恢复“上次播放”里的播放页大图/歌词请求会打断仍在排队的主段封面，
       所以放到 homeCoverReady 之后再跑（见 boot）。 */
    homeCoverReady = waitFlowCovers(12000);
    homeCoverReady.then(notifyHomeReady);
  }

  /* 缓存秒进后的后台更新：等入场真正结束，再预载新封面并在当前墙上平滑替换。
     不重新走启动门（waitFlowCovers/am-ready），旧墙先淡出，新墙再用页切换同款曲线淡入。 */
  function waitHomeEntered() {
    return homeCoverReady.then(function () {
      return new Promise(function (resolve) {
        requestAnimationFrame(function () {
          requestAnimationFrame(function () { setTimeout(resolve, 360); });
        });
      });
    });
  }
  function preloadFlowCovers(flow, maxMs) {
    var items = (flow && flow.items) || [];
    var seen = {}, urls = [];
    items.forEach(function (it) {
      var a = (it && it.attributes) || {};
      var u = proxy(artOf(a), 360);
      if (u && !seen[u]) { seen[u] = true; urls.push(u); }
    });
    if (!urls.length || typeof Image === "undefined") return Promise.resolve();
    return new Promise(function (resolve) {
      var done = false, left = urls.length;
      var timer = setTimeout(fin, maxMs || 5000);
      function fin() { if (done) return; done = true; clearTimeout(timer); resolve(); }
      function one() { if (done) return; if (--left <= 0) fin(); }
      urls.forEach(function (u) {
        var im = new Image();
        im.decoding = "async";
        im.onload = function () { if (im.decode) im.decode().then(one, one); else one(); };
        im.onerror = one;
        im.src = u;
      });
    });
  }
  function applyHomeLive(d) {
    if (!homeCacheUsable(d)) return;
    if (!DATA || homeFlowSig(d) === homeFlowSig(DATA)) { DATA = d; return; }
    DATA = d;
    if (!FLOW.active || searchActive || !inner || !inner.classList.contains("flow-mode")) return;
    var oldWall = $(".flow-wall", inner);
    if (!oldWall) return;
    var prevRow = state.row, prevCol = state.col;
    var finish = function () {
      if (!FLOW.active || searchActive || !inner.classList.contains("flow-mode")) return;
      renderFlow(d.flow, {
        after: function () {
          var nw = $(".flow-wall", inner);
          if (nw) nw.classList.add("flow-refresh-in");
          if (state.mode === "grid") {
            state.row = prevRow; state.col = prevCol;
            paint();
          }
        }
      });
    };
    if (window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      finish();
      return;
    }
    oldWall.classList.add("flow-refresh-out");
    setTimeout(finish, 220);
  }
  async function refreshHomeLive() {
    var latest = null;
    for (var k = 0; k < 2; k++) {
      try { latest = await fetchHomeOnce(); break; } catch (e) {}
      await bootSleep(1500);
    }
    if (!latest || !homeCacheUsable(latest)) return;
    await waitHomeEntered();
    if (homeFlowSig(latest) === homeFlowSig(DATA)) { DATA = latest; return; }
    await preloadFlowCovers(latest.flow, 5000);
    applyHomeLive(latest);
  }

  async function loadHomeStable() {
    var ld = $("#loading");
    /* 上次成功的首页先在本地缓存里取：直接上屏并等封面 ready；
       进入后再后台拉最新首页，新的封面预载好后把当前墙面平滑换成新内容。 */
    var cached = readHomeCache();
    if (cached) {
      paintHome(cached);
      refreshHomeLive();
      return cached;
    }
    var lastErr;
    for (var i = 0; i < 3; i++) {
      if (i) {
        if (ld) ld.textContent = "正在连接网易云…";
        await bootSleep(i * 700);
      }
      try {
        var d = await fetchHomeOnce();
        paintHome(d);
        return d;
      } catch (e) { lastErr = e; }
    }
    if (ld) ld.textContent = "网易云连接失败，正在后台重试…";
    (async function retryLater() {
      for (var n = 0; n < 15 && !homePainted; n++) {
        await bootSleep(4000);
        try { paintHome(await fetchHomeOnce()); return; } catch (e) {}
      }
    })();
    return null;
  }

  /* 启动 */
  (async function boot() {
    fit();

    /* 按键音设置跟主页共用一套（sound / keyVol），AudioContext 先建好挂起 */
    try {
      var st0 = await (await fetch("/json/settings")).json();
      if (st0) { SND.on = st0.sound !== false; if (st0.keyVol != null) SND.vol = Number(st0.keyVol); }
    } catch (e) {}
    sndWarm();

    /* 启动屏：0.5 秒就淡出（原来 2 秒，进来太慢）；带 ?view= 的调试入口直接跳过 */
    (function splash() {
      var sp = $("#splash");
      if (!sp) return;
      /* embed（从桌面磁贴进来）不再走一遍 logo：黑底那一下就是"先黑后亮"的来源，
         桌面本身已经是 tvOS 环境，壳那边等首帧就绪后直接淡入内容 */
      if (new URLSearchParams(location.search).get("view") ||
          new URLSearchParams(location.search).get("embed")) { sp.remove(); return; }
      setTimeout(function () {
        sp.classList.add("out");
        setTimeout(function () { sp.remove(); }, 380);
      }, 500);
    })();

    bindPlayerMouse();
    initPLDrag();
    initQDrag();

    /* 登录态与首页并行：进应用时不用先等一次 /json/nm/state 往返，
       首页最多 3 次重试，避免 API 3000 刚启动时偶发空数据。 */
    var homePromise = loadHomeStable();
    try {
      var nmst = await (await fetch("/json/nm/state")).json();
      if (nmst) {
        setLikeMode(nmst.mode);
        GATE.mode = nmst.mode === "friend" ? "friend" : "self";
        if (!nmst.loggedIn) gateOpen();   /* 只盖一层门禁，不再 return：关掉门禁后仍能用未登录界面 */
      }
    } catch (e) {}
    var homeData = await homePromise;
    if (!homeData) return;

    // 上次听的那首还在本地就先摆出来（不自动出声），「播放中」按钮会变成「继续播放」。
    // 等主页封面就绪后再做：这些播放页大图/歌词请求会打断仍在加载的封面。
    if (!new URLSearchParams(location.search).get("view")) {
      homeCoverReady.then(function () { restoreLast(); syncFlowNow(); });
    }

    // 调试入口 ?view=detail|player|play|menu|queue
    var view = new URLSearchParams(location.search).get("view");
    if (view === "account") { openAccount(); return; }
    var first = rows[1] && rows[1][0];
    if (!first) return;
    var artUrl = artFromImg($("img", first));
    window.__lastArt = artUrl;
    var listShelf = (DATA.shelves || []).find(function (s) { return s.style === "list"; });
    var firstT = ($(".info .t, .flow-info .t, .meta .t", first) || {}).textContent || "";
    var firstS = ($(".info .s, .flow-info .s, .meta .s", first) || {}).textContent || "";

    if (view === "detail") {
      openDetail(first.dataset.id, { name: firstT, artist: firstS, art: artUrl });
    } else if (view === "menu") {
      openMenu(first);
    } else if (view === "library") {
      openLibrary();
      LIB.zone = "cat"; LIB.r = 0; LIB.c = 0;
      paint();
    } else if (view === "nav") {
      state.row = 1; state.col = 4; paint();
      setTimeout(function () { state.row = 2; state.col = 6; paint(); }, 500);
    } else if (view === "play" || view === "player") {
      if (listShelf) playAt(listShelf.items, 0);
      else if (view === "player") {
        state.mode = "player";
        setPlayerUI({ name: firstT, artistName: firstS, artwork: { url: artUrl } });
        panelIn("player");
        armPlayerArt();
        paint();
      }
    } else if (view === "queue" && listShelf) {
      playAt(listShelf.items, 0);
      setTimeout(openQueue, 400);
    }
  })();
})();

/* 全屏壳兜底：F11 一律吃掉 */
addEventListener("keydown", function (e) {
  if (e.key === "F11" || e.keyCode === 122) { e.preventDefault(); e.stopPropagation(); }
}, true);
