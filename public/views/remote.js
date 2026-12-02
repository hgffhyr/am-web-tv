/* 遥控器视图（原 remote-control.html），挂到主页里。
   - 不再自己画壁纸
   - 查询收在 root 内
   - 返回走 window.amHome()
   - 定时器/监听在 unmount 里清掉 */
(function () {
  "use strict";
  const V = {};
  let ROOT = null, ACTIVE = false, pollTimer = 0, toastT = 0;
  const $ = s => (ROOT ? ROOT.querySelector(s) : null);
  const $$ = s => (ROOT ? Array.from(ROOT.querySelectorAll(s)) : []);

  const HTML = `
  <div id="vbody">
    <div class="scrim"></div>

    <div id="head">
      <div class="t">遥控器</div>
      <div class="s" id="headSub">蓝牙遥控器按键与语音</div>
    </div>

    <div id="rail">
      <div class="railItem" data-sec="probe">按键探针</div>
      <div class="railItem" data-sec="bind">按键绑定</div>
      <div class="railItem" data-sec="voice">语音</div>
      <div class="railItem" data-sec="dev">设备</div>
    </div>

    <div id="pane"><div class="list" id="list"></div></div>

    <div id="foot">
      <span>↑↓ 选择 · Enter 确认 · ← 返回分区 · Esc 退出</span>
      <span class="st" id="footSt"></span>
    </div>

    <div id="cap"><div id="capBox">
      <h3 id="capTitle">请按遥控器上的键</h3>
      <div class="hint">按下要绑定的那个键，Esc 取消</div>
      <div id="capKey">等待中…</div>
    </div></div>

    <div id="toast"></div>
  </div>`;

  const esc = s => String(s == null ? '' : s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  function toast(m, ms = 2400) {
    const t = $('#toast'); if (!t) return;
    t.textContent = m; t.classList.add('on');
    clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove('on'), ms);
  }

  /* ================= 状态 ================= */
  const SECS = ['probe', 'bind', 'voice', 'dev'];
  const ACTION_NAME = {
    up: '上', down: '下', left: '左', right: '右', ok: '确定', back: '返回', home: '主页',
    menu: '菜单', volup: '音量+', voldown: '音量-', mute: '静音', playpause: '播放/暂停',
    next: '下一个', prev: '上一个', search: '搜索', voice: '语音键', power: '电源'
  };
  const ORDER = ['up', 'down', 'left', 'right', 'ok', 'back', 'home', 'menu', 'search', 'playpause', 'next', 'prev', 'volup', 'voldown', 'mute', 'voice'];

  let SEC = 'probe', zone = 'rail', railIdx = 0, listIdx = 0;
  let KEYS = [], MAP = {}, VOICEKEY = '', DEV = { hid: [], mic: false };
  let capAction = null;

  /* ================= 渲染 ================= */
  function renderRail() {
    $$('.railItem').forEach((el, i) => {
      el.classList.toggle('focused', zone === 'rail' && i === railIdx);
      el.classList.toggle('sel', SEC === el.dataset.sec);
    });
  }
  function bindOf(action) {
    if (action === 'voice') return VOICEKEY || '';
    const hit = Object.keys(MAP).find(k => MAP[k] === action);
    if (hit) return hit;
    const d = Object.keys(window.TVKey.DEFAULTS).find(k => window.TVKey.DEFAULTS[k] === action);
    return d || '';
  }
  function renderProbe() {
    const rows = KEYS.length ? KEYS.slice(0, 12).map(k => {
      const act = k.action ? (ACTION_NAME[k.action] || k.action) : '';
      return '<div class="card"><div class="main"><div class="nm">' + esc(k.id || '(空)') + '</div>'
        + '<div class="sub"><span class="code">key=' + esc(k.key) + '</span>'
        + '<span class="code">code=' + esc(k.code) + '</span>'
        + '<span class="code">keyCode=' + k.keyCode + '</span>'
        + (act ? '<span class="pill">' + esc(act) + '</span>' : '<span class="pill gray">未映射</span>')
        + (k.repeat ? '<span class="pill gray">长按重复</span>' : '')
        + '</div></div></div>';
    }).join('') : '<div class="card"><div class="main"><div class="nm">等待按键…</div>'
      + '<div class="sub">配对好遥控器后随便按几个键，这里会实时显示它发出来的原始码</div></div></div>';
    $('#list').innerHTML = '<div class="probeHead"><span class="dot"></span><span class="big">正在监听全部按键</span></div>' + rows;
  }
  function renderBind() {
    $('#list').innerHTML = ORDER.map((a, i) => {
      const k = bindOf(a);
      const cls = k ? 'key' : 'key unset';
      return '<div class="card' + (zone === 'list' && listIdx === i ? ' focused' : '') + '" data-i="' + i + '">'
        + '<div class="main"><div class="nm">' + ACTION_NAME[a] + '</div>'
        + '<div class="sub">' + (a === 'voice' ? '按下后开始收音（用电脑麦克风，不是遥控器的）' : '对应动作 ' + a) + '</div></div>'
        + '<span class="' + cls + '">' + esc(k || '未绑定') + '</span></div>';
    }).join('');
  }
  function renderVoice() {
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    $('#list').innerHTML =
      '<div class="card" style="flex-direction:column;align-items:flex-start;gap:0">'
      + '<div class="mic" id="mic"><svg viewBox="0 0 24 24"><path d="M12 15a3 3 0 0 0 3-3V6a3 3 0 1 0-6 0v6a3 3 0 0 0 3 3zm5-3a5 5 0 0 1-10 0H5a7 7 0 0 0 6 6.9V21h2v-2.1A7 7 0 0 0 19 12h-2z"/></svg></div>'
      + '<div id="said">点这里或者按「语音键」开始说话</div>'
      + '<div id="saidHint">' + (DEV.mic ? '使用电脑麦克风（Intel 阵列麦）· Edge 本地识别，中文' : '没有检测到麦克风，语音功能不可用') + '</div>'
      + '<div class="cmds"><span>打开 网易云</span><span>搜索 周杰伦</span><span>下一个</span><span>暂停</span><span>回主页</span></div>'
      + '</div>'
      + '<div class="card"><div class="main"><div class="nm">关于遥控器自己的麦克风</div>'
      + '<div class="sub" style="white-space:normal">公模语音遥控器的拾音走私有 BLE 通道，配对后 Windows 只认它是键盘，' +
        '麦克风那一路不会变成录音设备，浏览器更拿不到。所以这里的语音是「按键当触发器 + 电脑麦克风收音」。</div></div></div>'
      + (SR ? '' : '<div class="card"><div class="main"><div class="nm">当前浏览器不支持语音识别</div><div class="sub">Edge 需要联网且允许麦克风权限</div></div></div>');
    bindMicTap();
  }
  function renderDev() {
    const hid = DEV.hid.length ? DEV.hid.map(d =>
      '<div class="card"><div class="main"><div class="nm">' + esc(d.name) + '</div>'
      + '<div class="sub"><span class="pill">已连接</span>' + (d.mac ? '<span>' + esc(d.mac) + '</span>' : '') + '</div></div></div>'
    ).join('') : '<div class="card"><div class="main"><div class="nm">没有蓝牙 HID 设备</div>'
      + '<div class="sub">先去「网络 → 蓝牙 → 添加新设备」配对，长按遥控器两个键进配对模式</div></div></div>';
    $('#list').innerHTML = hid
      + '<div class="card"><div class="main"><div class="nm">麦克风</div><div class="sub">'
      + '<span class="pill ' + (DEV.mic ? '' : 'gray') + '">' + (DEV.mic ? '可用' : '未检测到') + '</span>'
      + '<span>语音键靠它收音</span></div></div></div>'
      + '<div class="card"><div class="main"><div class="nm">配对提示</div><div class="sub" style="white-space:normal">'
      + '小米/公模遥控器一般长按「主页 + 返回」或「主页 + 菜单」3 秒进入配对，指示灯快闪后在 Windows 蓝牙面板里出现。'
      + '配对完回到这里按几个键，看探针有没有收到。</div></div></div>';
  }
  function render() {
    if (!ROOT || !ACTIVE) return;
    renderRail();
    const hs = $('#headSub');
    if (hs) hs.textContent = DEV.hid.length ? ('已连接 ' + DEV.hid.length + ' 个蓝牙 HID 设备') : '蓝牙遥控器按键与语音';
    // 每个分区都是整体换 #list 的 innerHTML，滚动位置要自己保住，否则方向键会跳
    const box = $('#list');
    const keepTop = box ? box.scrollTop : 0;
    if (SEC === 'probe') renderProbe();
    else if (SEC === 'bind') renderBind();
    else if (SEC === 'voice') renderVoice();
    else renderDev();
    if (box && box.parentNode) { box.scrollTop = keepTop; keepFocusInView(box); box.classList.toggle('topfade', box.scrollTop > 4); }
  }

  function onListScroll() {
    const box = $('#list');
    if (box) box.classList.toggle('topfade', box.scrollTop > 4);
  }

  /* 选中卡片跟着滚动，别滑出可视区（列表比一屏长时） */
  function keepFocusInView(box) {
    const el = box.querySelector('.focused');
    if (!el) return;
    const br = box.getBoundingClientRect(), er = el.getBoundingClientRect();
    const u = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--u')) || 1;
    const pad = 30 * u;   /* 留出下沿渐隐带 */
    if (er.top < br.top + pad) box.scrollTop -= (br.top + pad - er.top);
    else if (er.bottom > br.bottom - pad) box.scrollTop += (er.bottom - (br.bottom - pad));
  }

  /* ================= 绑定 ================= */
  function openCap(action) {
    capAction = action;
    $('#capTitle').textContent = '给「' + (ACTION_NAME[action] || action) + '」绑一个键';
    $('#capKey').textContent = '等待中…';
    $('#cap').classList.add('on');
  }
  function closeCap() { const c = $('#cap'); if (c) c.classList.remove('on'); capAction = null; }

  function onRawKey(e) {
    if (!ACTIVE || !capAction) return;
    const id = e.detail.id;
    if (id === 'Escape' && capAction !== 'back') { closeCap(); return; }
    $('#capKey').textContent = id;
    const map = Object.assign({}, MAP);
    for (const k of Object.keys(map)) if (map[k] === capAction) delete map[k];
    const vk = capAction === 'voice' ? id : VOICEKEY;
    if (capAction !== 'voice') map[id] = capAction;
    setTimeout(() => {
      window.TVKey.save(map, vk).then(() => {
        MAP = Object.assign({}, window.TVKey.map);
        VOICEKEY = window.TVKey.voiceKey;
        closeCap(); render();
        toast('已绑定：' + id);
      });
    }, 220);
  }

  /* ================= 语音 ================= */
  let rec = null, listening = false;
  function parseCmd(text) {
    const t = String(text || '').replace(/\s+/g, '');
    if (/^(打开|启动|进入)(.+)$/.test(t)) return { type: 'open', name: t.replace(/^(打开|启动|进入)/, '') };
    if (/^(搜索|搜|找)(.+)$/.test(t)) return { type: 'search', text: t.replace(/^(搜索|搜|找)/, '') };
    if (/^(下一个|下一首)/.test(t)) return { type: 'next' };
    if (/^(上一个|上一首)/.test(t)) return { type: 'prev' };
    if (/(暂停|播放)/.test(t)) return { type: 'playpause' };
    if (/(主页|桌面|回首页)/.test(t)) return { type: 'home' };
    return { type: 'unknown', text: t };
  }
  function startVoice() {
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SR) { toast('这个浏览器不支持语音识别'); return; }
    if (listening) return;
    rec = new SR();
    rec.lang = 'zh-CN';
    rec.interimResults = true;
    rec.continuous = false;
    rec.maxAlternatives = 1;
    listening = true;
    const mic = $('#mic'); if (mic) mic.classList.add('live');
    const said = $('#said'); if (said) said.textContent = '在听…';
    rec.onresult = ev => {
      let txt = '', final = false;
      for (let i = ev.resultIndex; i < ev.results.length; i++) {
        txt += ev.results[i][0].transcript;
        if (ev.results[i].isFinal) final = true;
      }
      if (said) said.textContent = txt || '在听…';
      if (final) {
        const cmd = parseCmd(txt);
        const hint = $('#saidHint');
        if (hint) hint.textContent = '解析结果：' + JSON.stringify(cmd);
        try { dispatchEvent(new CustomEvent('tvvoice', { detail: cmd })); } catch (e) {}
      }
    };
    rec.onerror = ev => {
      listening = false;
      if (mic) mic.classList.remove('live');
      if (said) said.textContent = '没听清';
      const hint = $('#saidHint');
      if (hint) hint.textContent = '错误：' + (ev.error || '未知') + '（需要允许麦克风权限）';
    };
    rec.onend = () => { listening = false; if (mic) mic.classList.remove('live'); };
    try { rec.start(); } catch (e) { listening = false; toast('启动失败：' + e.message); }
  }
  function bindMicTap() {
    const mic = $('#mic');
    if (mic) mic.onclick = startVoice;
    const said = $('#said');
    if (said) said.onclick = startVoice;
  }

  /* ================= 数据 ================= */
  async function loadMap() {
    const cfg = await fetch('/json/remote/keys').then(r => r.json()).catch(() => ({}));
    MAP = (cfg && cfg.map) || {};
    VOICEKEY = (cfg && cfg.voiceKey) || '';
  }
  async function loadDev() {
    const r = await fetch('/json/remote/devices').then(r => r.json()).catch(() => ({}));
    DEV = { hid: (r && r.hid) || [], mic: !!(r && r.mic) };
  }

  /* ================= 键盘 ================= */
  function onKey(e) {
    if (!ACTIVE) return;
    const k = e.key;
    if (capAction) return;
    if (k === 'Escape' || k === 'Backspace') {
      if (window.amHome) window.amHome(); else location.href = '/home.html';
      e.preventDefault(); return;
    }
    if (zone === 'rail') {
      // ↑↓ 一边移动高亮一边切换右侧内容（原来只动高亮不动内容，
      // 停在「按键绑定」上按 → 毫无反应，看着像焦点丢了）
      if (k === 'ArrowUp') { railIdx = Math.max(0, railIdx - 1); SEC = SECS[railIdx]; listIdx = 0; render(); }
      else if (k === 'ArrowDown') { railIdx = Math.min(SECS.length - 1, railIdx + 1); SEC = SECS[railIdx]; listIdx = 0; render(); }
      // 只有「按键绑定」那一栏有可聚焦的行；探针/语音/设备都是纯信息面板
      else if (k === 'ArrowRight') { if (SEC === 'bind') { zone = 'list'; listIdx = Math.min(listIdx, ORDER.length - 1); render(); } }
      else if (k === 'Enter' || k === ' ') {
        SEC = SECS[railIdx]; listIdx = 0; zone = 'rail'; render();
        if (SEC === 'voice') startVoice();
      }
    } else {
      if (k === 'ArrowLeft') { zone = 'rail'; render(); }
      else if (k === 'ArrowUp') { if (listIdx === 0) { zone = 'rail'; } else listIdx--; render(); }
      else if (k === 'ArrowDown') { listIdx = Math.min(ORDER.length - 1, listIdx + 1); render(); }
      else if (k === 'Enter' || k === ' ') {
        if (SEC === 'bind') openCap(ORDER[listIdx]);
        else if (SEC === 'voice') startVoice();
      }
    }
    if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', ' ', 'Enter'].includes(k)) e.preventDefault();
  }

  function onClick(e) {
    if (!ACTIVE) return;
    const r = e.target.closest('.railItem');
    if (r) {
      const items = $$('.railItem');
      railIdx = items.indexOf(r); SEC = SECS[railIdx]; zone = 'rail'; render();
    }
    const c = e.target.closest('.card[data-i]');
    if (c && SEC === 'bind') { listIdx = +c.dataset.i; zone = 'list'; render(); openCap(ORDER[listIdx]); }
  }

  /* ================= 挂载 / 卸载 ================= */
  V.mount = function (root) {
    ROOT = root;
    ROOT.innerHTML = HTML;
    ACTIVE = true;
    SEC = 'probe'; zone = 'rail'; railIdx = 0; listIdx = 0; KEYS = []; capAction = null;

    document.addEventListener('keydown', onKey, true);
    document.addEventListener('tvkey-raw', onRawKey, true);
    ROOT.addEventListener('click', onClick);
    const lb = $('#list'); if (lb) lb.addEventListener('scroll', onListScroll, { passive: true });

    render();
    loadMap().then(render).catch(() => {});
    loadDev().then(render).catch(() => {});
    clearInterval(pollTimer);
    pollTimer = setInterval(() => {
      if (!ACTIVE) return;
      if (SEC === 'dev') loadDev().then(render).catch(() => {});
    }, 6000);
  };

  V.unmount = function () {
    ACTIVE = false;
    clearInterval(pollTimer); pollTimer = 0;
    clearTimeout(toastT);
    document.removeEventListener('keydown', onKey, true);
    document.removeEventListener('tvkey-raw', onRawKey, true);
    const lb = ROOT && $('#list'); if (lb) lb.removeEventListener('scroll', onListScroll);
    if (ROOT) { ROOT.removeEventListener('click', onClick); ROOT.innerHTML = ''; }
    ROOT = null;
    capAction = null;
    try { if (rec) rec.stop(); } catch (e) {}
    listening = false;
  };

  V.onRemoteBack = function () { return false; };

  // 遥控器实体键：back / home 回桌面（只注册一次，靠 ACTIVE 判断）
  document.addEventListener('tvkey-raw', e => {
    if (!ACTIVE) return;
    const id = e.detail && e.detail.id;
    if (id === 'back' || id === 'home') {
      if (capAction) return;
      if (window.amHome) window.amHome();
    }
  }, true);

  window.VIEWS = window.VIEWS || {};
  window.VIEWS.remote = V;
})();
