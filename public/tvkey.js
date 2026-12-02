/* ================= 遥控器按键层 =================
   蓝牙遥控器配对后，Windows 把它当普通 HID 键盘，浏览器收到的就是普通 keydown。
   这一层干三件事：
     1) 把物理键归一成动作名（up/ok/back/voice…），映射表存在服务端，可以逐个改
     2) 谁订阅了某个动作，才拦这个键；没订阅的键原样放行，不干扰页面已有的方向键逻辑
     3) 把每次按键广播成 tvkey-raw，供「按键探针」页面看清遥控器到底发了什么
*/
(function () {
  const DEFAULTS = {
    ArrowUp: "up", ArrowDown: "down", ArrowLeft: "left", ArrowRight: "right",
    Enter: "ok", NumpadEnter: "ok", " ": "ok",
    Escape: "back", Backspace: "back", BrowserBack: "back", GoBack: "back",
    Home: "home", BrowserHome: "home",
    ContextMenu: "menu", F1: "menu",
    AudioVolumeUp: "volup", AudioVolumeDown: "voldown", AudioVolumeMute: "mute",
    MediaPlayPause: "playpause", MediaTrackNext: "next", MediaTrackPrevious: "prev",
    BrowserSearch: "search", LaunchSearch: "search"
  };
  const ACTIONS = ["up", "down", "left", "right", "ok", "back", "home", "menu",
    "volup", "voldown", "mute", "playpause", "next", "prev", "search", "voice", "power"];

  let MAP = Object.assign({}, DEFAULTS);
  let VOICE_KEY = "";
  const subs = {};

  /** 某个事件归一成稳定的 id：多字符键名直接用（AudioVolumeUp），单字符按原样 */
  function keyId(e) {
    if (e.key === " ") return " ";
    if (e.key && e.key.length > 1) return e.key;
    if (e.key) return e.key;
    return "code" + (e.keyCode || 0);
  }

  function load() {
    return fetch("/json/remote/keys").then(r => r.json()).then(cfg => {
      if (cfg && cfg.map) MAP = Object.assign({}, DEFAULTS, cfg.map);
      if (cfg && cfg.voiceKey) VOICE_KEY = cfg.voiceKey;
      return MAP;
    }).catch(() => MAP);
  }

  function emit(name, detail) {
    try { dispatchEvent(new CustomEvent(name, { detail })); } catch (e) {}
  }

  addEventListener("keydown", e => {
    const id = keyId(e);
    const action = (VOICE_KEY && id === VOICE_KEY) ? "voice" : MAP[id];
    emit("tvkey-raw", {
      id, action: action || "", key: e.key, code: e.code, keyCode: e.keyCode,
      repeat: !!e.repeat, shift: e.shiftKey, ctrl: e.ctrlKey, alt: e.altKey, ts: Date.now()
    });
    if (action && subs[action] && subs[action].length) {
      e.preventDefault();
      for (const fn of subs[action]) {
        try { fn(e); } catch (err) {}
      }
    }
  }, true);

  window.TVKey = {
    ACTIONS, DEFAULTS,
    get map() { return MAP; },
    get voiceKey() { return VOICE_KEY; },
    keyId,
    load,
    on(action, fn) {
      (subs[action] = subs[action] || []).push(fn);
      return () => { subs[action] = subs[action].filter(f => f !== fn); };
    },
    /** 保存映射：整表覆盖，存在服务端 data/remote-keys.json */
    save(map, voiceKey) {
      const body = { map: map || {}, voiceKey: voiceKey == null ? VOICE_KEY : voiceKey };
      return fetch("/json/remote/keys", {
        method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify(body)
      }).then(r => r.json()).then(cfg => {
        MAP = Object.assign({}, DEFAULTS, cfg.map || {});
        VOICE_KEY = cfg.voiceKey || "";
        return cfg;
      });
    }
  };
  load();
})();
