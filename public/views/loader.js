/* 视图模块加载器
   ------------------------------------------------------------------
   加一个新模块 = 两件事，不用碰 home.html：
     1. 写 public/views/<name>.js（window.VIEWS[<name>] = { mount, unmount, ... }）
        和 public/views/<name>.css（整体嵌在 #view[data-v="<name>"] 里）
     2. 在 public/views/index.json 里加一行 { title, css, js }

   模块按需加载：首屏不下载任何视图的 js/css，第一次打开才拉。
   重复打开不会重复注入，状态按名字缓存。 */

(function () {
  'use strict';

  var MANIFEST = '/views/index.json';
  var cache = null;          // Promise，避免并发重复请求
  var injected = Object.create(null);  // key -> Promise（css+js 都就绪）
  var cssDone = Object.create(null);

  function loadCSS(href) {
    if (cssDone[href]) return cssDone[href];
    cssDone[href] = new Promise(function (res) {
      var l = document.createElement('link');
      l.rel = 'stylesheet';
      l.href = href;
      l.onload = l.onerror = function () { res(); };
      document.head.appendChild(l);
    });
    return cssDone[href];
  }

  function loadJS(src, key) {
    return new Promise(function (res, rej) {
      if (window.VIEWS && window.VIEWS[key]) return res();
      var s = document.createElement('script');
      s.src = src;
      s.async = true;
      s.onload = function () {
        (window.VIEWS && window.VIEWS[key]) ? res() : rej(new Error('模块没注册 VIEWS["' + key + '"]'));
      };
      s.onerror = function () { rej(new Error('加载失败 ' + src)); };
      document.head.appendChild(s);
    });
  }

  var ViewLoader = {
    manifest: function () {
      if (!cache) {
        cache = fetch(MANIFEST, { cache: 'no-store' })
          .then(function (r) { return r.ok ? r.json() : {}; })
          .catch(function () { return {}; });
      }
      return cache;
    },

    /* 有没有这个模块（同步用的清单，没加载过时返回 false，以 ensure 为准） */
    has: function (key) {
      return !!(window.VIEWS && window.VIEWS[key]);
    },

    list: function () { return this.manifest(); },

    /* 打开前调用：把 js/css 拉齐、确认模块真的注册了 */
    ensure: function (key) {
      if (injected[key]) return injected[key];
      injected[key] = this.manifest().then(function (m) {
        var item = m[key];
        if (!item) throw new Error('index.json 里没有模块「' + key + '」');
        return Promise.all([loadCSS(item.css), loadJS(item.js, key)]);
      }).catch(function (e) {
        injected[key] = null;      // 失败不留脏缓存，下次可重试
        throw e;
      });
      return injected[key];
    }
  };

  window.ViewLoader = ViewLoader;
})();
