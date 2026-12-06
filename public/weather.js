/* 主页天气：只更新 #weatherText，不新增 UI、不接管鼠标键盘。
   定位权限已授权时用浏览器坐标；未授权/不支持/超时则用服务端出口 IP 城市级定位。
   失败时静默保留原来的文字。 */
(function () {
  "use strict";

  var el = document.getElementById("weatherText");
  if (!el) return;

  var CACHE_KEY = "amWeatherV1";
  var REFRESH_MS = 30 * 60 * 1000;
  var inFlight = false;

  function paint(d) {
    if (!d || !d.ok) return;
    var t = Number(d.temp);
    if (!isFinite(t)) return;
    var city = String(d.city || "").replace(/\s+/g, " ").trim();
    el.textContent = (city ? city + " " : "") + Math.round(t) + "℃";
  }

  function readCache() {
    try {
      var d = JSON.parse(localStorage.getItem(CACHE_KEY) || "null");
      var at = d && Number(d.savedAt || d.at || 0);
      if (d && d.ok && Date.now() - at < REFRESH_MS) return d;
    } catch (e) {}
    return null;
  }

  function save(d) {
    try {
      d.savedAt = Date.now();
      localStorage.setItem(CACHE_KEY, JSON.stringify(d));
    } catch (e) {}
  }

  function requestWeather(lat, lon) {
    if (inFlight) return;
    inFlight = true;
    var q = "";
    if (typeof lat === "number" && typeof lon === "number"
        && isFinite(lat) && isFinite(lon)) {
      q = "?lat=" + lat.toFixed(5) + "&lon=" + lon.toFixed(5);
    }
    var ctl = null;
    var timer = null;
    try {
      ctl = new AbortController();
      timer = setTimeout(function () { try { ctl.abort(); } catch (e) {} }, 20000);
    } catch (e) {}

    fetch("/json/weather" + q, { cache: "no-store", signal: ctl ? ctl.signal : undefined })
      .then(function (r) { return r.json(); })
      .then(function (d) {
        if (d && d.ok) {
          save(d);
          paint(d);
        }
      })
      .catch(function () {})
      .then(function () {
        if (timer) clearTimeout(timer);
        inFlight = false;
      });
  }

  function refresh() {
    if (!navigator.geolocation) return requestWeather();

    function precise() {
      navigator.geolocation.getCurrentPosition(
        function (p) { requestWeather(p.coords.latitude, p.coords.longitude); },
        function () { requestWeather(); },
        { enableHighAccuracy: false, timeout: 5000, maximumAge: REFRESH_MS }
      );
    }

    /* 不主动弹权限框：只有系统已经授权时才取精确坐标，否则直接走 IP。 */
    if (navigator.permissions && navigator.permissions.query) {
      navigator.permissions.query({ name: "geolocation" }).then(function (p) {
        if (p.state === "granted") precise();
        else requestWeather();
      }).catch(function () { requestWeather(); });
    } else {
      requestWeather();
    }
  }

  var cached = readCache();
  if (cached) paint(cached);
  refresh();

  setInterval(refresh, REFRESH_MS);
  document.addEventListener("visibilitychange", function () {
    if (document.visibilityState === "visible" && !readCache()) refresh();
  });
})();
