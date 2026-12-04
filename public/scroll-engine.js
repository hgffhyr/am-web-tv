/* 滚动引擎 —— 按 Apple 的弹簧动画模型实现（UISpringTimingParameters，
   response = 阻尼振动的周期感，dampingFraction = 1.0 表示临界阻尼，不会过冲）。
   和 CSS transition 的关键差别：位置是这里的连续状态，
   按键只改目标，中途改目标不会"重新起跑"，所以永远不会有跳变或回弹。 */
(function () {
  "use strict";

  function makeSpring(response, damping) {
    // Apple: stiffness = (2π / response)^2, damping coefficient = 2 * dampingFraction * sqrt(stiffness)
    var omega = (2 * Math.PI) / response;
    return { k: omega * omega, c: 2 * damping * omega };
  }

  function clamp01(v) { return v < 0 ? 0 : v > 1 ? 1 : v; }

  function createScroller(opts) {
    var el = null;
    var axis = opts.axis === "x" ? "x" : "y";
    var spring = makeSpring(opts.response || 0.38, opts.damping == null ? 1 : opts.damping);
    var eps = opts.eps || 0.25;      // 位置收敛阈值(px)
    var epsV = opts.epsV || 1.2;     // 速度收敛阈值(px/s)

    // 位置 / 目标 / 速度，单位 px、px/s
    var pos = 0, target = 0, vel = 0;
    var raf = 0, last = 0;

    function read() {
      if (el) {
        var t = getComputedStyle(el).transform;
        var m = /matrix\(([^)]+)\)/.exec(t);
        if (m) {
          var p = m[1].split(",");
          pos = parseFloat(axis === "x" ? p[4] : p[5]) || 0;
        }
      }
      return pos;
    }

    function write() {
      if (!el) return;
      var v = Math.abs(pos) < 0.01 ? 0 : pos;
      el.style.transform = axis === "x"
        ? "translate3d(" + v + "px,0,0)"
        : "translate3d(0," + v + "px,0)";
    }

    function step(now) {
      raf = 0;
      var dt = Math.min(0.05, Math.max(0.001, (now - last) / 1000));
      last = now;
      // 半隐式欧拉，固定子步长保证稳定
      var sub = Math.ceil(dt / (1 / 240));
      var h = dt / sub;
      for (var i = 0; i < sub; i++) {
        var a = -spring.k * (pos - target) - spring.c * vel;
        vel += a * h;
        pos += vel * h;
      }
      if (Math.abs(pos - target) < eps && Math.abs(vel) < epsV) {
        pos = target; vel = 0;
        write();
        return;
      }
      write();
      raf = requestAnimationFrame(step);
    }

    function kick() {
      if (raf) return;
      last = performance.now();
      raf = requestAnimationFrame(step);
    }

    return {
      setEl: function (node) { if (node !== el) { el = node; } },
      /* 换手感：只换弹簧常数，当前位置/速度保留，不会重新起跑
         （回顶部这种长距离用更长的 response，短距离按键仍是利落的 0.42） */
      setResponse: function (r, d) {
        if (!(r > 0)) return;
        spring = makeSpring(r, d == null ? 1 : d);
        kick();
      },
      pos: function () { return pos; },
      target: function () { return target; },
      moving: function () { return Math.abs(pos - target) > eps || Math.abs(vel) > epsV; },
      /* 只改目标；位置连续，天然支持中途重定向 */
      setTarget: function (v) {
        if (!isFinite(v)) return;
        if (Math.abs(v - target) < 0.01) return;
        target = v;
        kick();
      },
      /* 立刻同步到当前渲染位置（挂载新元素时用） */
      sync: function () { read(); target = pos; vel = 0; },
      /* 无动画直接落位（回主页/复位用） */
      jumpTo: function (v) {
        stop();
        pos = target = v || 0;
        vel = 0;
        write();
      },
      stop: function () { if (raf) { cancelAnimationFrame(raf); raf = 0; } vel = 0; },
      _pos: function () { return pos; }
    };
  }

  var registry = new Map();

  /* 按元素取一个滚动器（同一元素重复取到同一个） */
  function forEl(el, opts) {
    var s = registry.get(el);
    if (!s) {
      s = createScroller(opts || {});
      s.setEl(el);
      s.sync();
      registry.set(el, s);
    }
    return s;
  }

  window.ScrollEngine = { create: createScroller, forEl: forEl, registry: registry };
})();
