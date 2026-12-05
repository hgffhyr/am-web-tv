/* ================= 输入模式层（Windows / TV） =================
   背景：这套 UI 原本按电视遥控器设计——藏光标、吞鼠标、锁系统键、纯方向键导航。
   本文件新增「Windows 模式」：光标常显、鼠标可用、键盘恢复，TV 模式逻辑原样保留。

   模式来源优先级：?input= 调试参数 > 宿主注入 window.__AM_MODE > localStorage > 默认 windows
   （契约见 module_input_contract.md）

   页面通过 InputMode.register({...}) 注册自己的处理函数，本文件只管通用的指针/滚轮/空格/
   右键/长按/刷新拦截，不碰各页面的业务状态。 */
(function () {
  "use strict";
  var q = new URLSearchParams(location.search);
  var forced = q.get("input");
  var injected = window.__AM_MODE;
  var stored = null;
  try { stored = localStorage.getItem("am.inputMode"); } catch (e) {}
  /* iframe（音乐页）里宿主脚本不一定注入，退回读父文档的模式 */
  if (forced !== "tv" && forced !== "windows" && injected !== "tv" && injected !== "windows") {
    try {
      if (window.parent && window.parent !== window && window.parent.InputMode) {
        injected = window.parent.InputMode.get();
      }
    } catch (e) {}
  }
  function pick(v) { return v === "tv" || v === "windows" ? v : null; }
  var MODE = pick(forced) || pick(injected) || pick(stored) || "windows";

  function isWindows() { return MODE === "windows"; }

  var P = {};                     /* 页面注册的处理函数 */
  var root = document.documentElement;

  function setHoverAway(on) {
    root.classList.toggle("hover-away", !!on);
  }

  function apply() {
    root.classList.toggle("input-windows", isWindows());
    root.classList.toggle("input-tv", !isWindows());
    if (!isWindows()) root.classList.remove("hover-away");
  }
  apply();

  /* ---------- 工具 ---------- */
  function editable(el) {
    if (!el) return false;
    var t = el.tagName;
    return t === "INPUT" || t === "TEXTAREA" || t === "SELECT" || el.isContentEditable === true;
  }
  function fire(key) {
    document.dispatchEvent(new KeyboardEvent("keydown", { key: key, bubbles: true, cancelable: true }));
  }
  function hitTest(x, y) {
    if (!P.hit) return null;
    var el = document.elementFromPoint(x, y);
    return el ? el.closest(P.hit) : null;
  }
  var lastX = -1, lastY = -1, lastHit = null;

  function syncHover(x, y) {
    if (!isWindows() || !P.hit) return;
    var el = hitTest(x, y);
    if (el === lastHit) return;
    lastHit = el;
    if (el) {
      setHoverAway(false);
      if (P.onHover) P.onHover(el);
    } else {
      setHoverAway(true);
      if (P.onLeave) P.onLeave();
    }
  }

  /* 窗口是否还拿着前台焦点：Win 键弹出开始菜单、Alt+Tab 走开都会掉这里 */
  var winFocused = document.hasFocus();

  /* ---------- 悬停即焦点 ---------- */
  document.addEventListener("mousemove", function (e) {
    lastX = e.clientX; lastY = e.clientY;
    if (!isWindows()) return;
    activity();
    if (!winFocused) return;      /* 前台不在我们这，光指不亮焦点 */
    syncHover(lastX, lastY);
  }, { passive: true });

  /* 掉焦点（Win 键 / Alt+Tab / 开始菜单）：焦点立刻撤掉，不留一个亮着 */
  window.addEventListener("blur", function () {
    if (!isWindows()) return;
    winFocused = false;
    lastHit = null;
    setHoverAway(true);
    if (P.onLeave) { try { P.onLeave(); } catch (e) {} }
  });

  /* 拿回焦点：不主动点亮，等鼠标移动或点一下再还（见下面的 mousedown 守卫） */
  window.addEventListener("focus", function () {
    winFocused = true;
  });

  /* 点回窗口的第一次点击：只把焦点还给指针底下的元素，不触发打开/播放 */
  document.addEventListener("mousedown", function (e) {
    if (!isWindows()) return;
    activity();
    if (!root.classList.contains("hover-away")) return;
    if (lastX < 0) return;
    if (!hitTest(lastX, lastY)) return;
    e.preventDefault();
    e.stopPropagation();
    syncHover(lastX, lastY);
  }, true);

  document.addEventListener("mouseleave", function () {
    if (!isWindows()) return;
    lastHit = null;
    setHoverAway(true);
    if (P.onLeave) P.onLeave();
  });

  /* ---------- 活动信号（屏保/漂移计时） ---------- */
  var activityAt = 0;
  function activity() {
    var now = Date.now();
    if (now - activityAt < 120) return;     /* 鼠标 60Hz 也不必每次都重排计时器 */
    activityAt = now;
    if (P.onActivity) { try { P.onActivity(); } catch (e) {} }
  }

  /* ---------- 右键 = 返回 ---------- */
  document.addEventListener("contextmenu", function (e) {
    if (!isWindows()) return;
    if (editable(e.target)) return;         /* 输入框里不误退，也不吞系统菜单 */
    e.preventDefault(); e.stopPropagation();
    activity();
    if (P.onBack) P.onBack(); else fire("Escape");
  }, true);

  /* ---------- 滚轮 = 滚内容（仅页面注册了才生效） ---------- */
  var wheelSettle = 0;
  document.addEventListener("wheel", function (e) {
    if (!isWindows()) return;
    activity();
    if (!P.onWheel) return;                 /* 桌面磁贴页：滚轮不做事 */
    e.preventDefault();
    var unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? 400 : 1;   /* 行/页归一成像素 */
    var dy = e.deltaY * unit;
    window.__amSuppressScroll = true;
    try { P.onWheel(dy); } catch (err) {}
    /* 滚动过程中指针底下过了什么，什么就是焦点；停下后清掉抑制标记 */
    clearTimeout(wheelSettle);
    wheelSettle = setTimeout(function () {
      window.__amSuppressScroll = false;
      if (lastX >= 0) syncHover(lastX, lastY);
    }, 180);
    /* 每帧都重新命中一次：内容在指针下移动，焦点跟着接力 */
    (function follow(n) {
      if (n > 40 || !window.__amSuppressScroll) return;
      if (lastX >= 0) syncHover(lastX, lastY);
      requestAnimationFrame(function () { follow(n + 1); });
    })(0);
  }, { passive: false });

  /* ---------- 空格 = 播放/暂停 ---------- */
  document.addEventListener("keydown", function (e) {
    if (!isWindows()) return;
    if (e.defaultPrevented || e.ctrlKey || e.altKey || e.metaKey) return;
    if (e.key !== " " && e.key !== "Spacebar") return;
    if (editable(e.target) || e.isComposing) return;
    if (!P.onTogglePlay) return;
    e.preventDefault();
    P.onTogglePlay();
  }, true);

  /* ---------- 长按左键 600ms = 菜单（与 TV 长按确定对齐） ---------- */
  var pressTimer = 0, pressEl = null, swallowClick = false;
  document.addEventListener("mousedown", function (e) {
    if (!isWindows() || e.button !== 0 || !P.onLongPress || !P.hit) return;
    var el = e.target.closest(P.hit);
    if (!el) return;
    pressEl = el;
    pressTimer = setTimeout(function () {
      pressTimer = 0;
      swallowClick = true;                /* 菜单起来后，这次松手不再算单击 */
      try { P.onLongPress(el); } catch (err) {}
    }, 600);
  }, true);
  function cancelPress() { if (pressTimer) { clearTimeout(pressTimer); pressTimer = 0; } pressEl = null; }
  document.addEventListener("mouseup", cancelPress, true);
  document.addEventListener("mousemove", function (e) {
    if (!pressTimer) return;
    if (!pressEl || !pressEl.contains(e.target)) cancelPress();
  }, true);
  document.addEventListener("click", function (e) {
    if (!swallowClick) return;
    swallowClick = false;
    e.preventDefault(); e.stopPropagation();
  }, true);

  /* ---------- 禁止刷新 / 打印（F11 依旧由各页面原有的拦截器吃掉） ---------- */
  document.addEventListener("keydown", function (e) {
    if (!isWindows()) return;
    var k = e.key;
    var ctrl = e.ctrlKey || e.metaKey;
    if (e.keyCode === 116 || (ctrl && (k === "r" || k === "R" || k === "p" || k === "P"))) {
      e.preventDefault(); e.stopPropagation();
    }
  }, true);

  window.InputMode = {
    get: function () { return MODE; },
    isWindows: isWindows,
    apply: apply,
    register: function (h) { P = h || {}; lastHit = null; },
    setHoverAway: setHoverAway,
    /* 供页面在主动重建内容后重置命中缓存（例如列表重绘） */
    resetHit: function () { lastHit = null; }
  };
})();
