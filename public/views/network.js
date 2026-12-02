/* 网络视图（原 network.html，现在是主页里的一个视图，不再独立成页）
   改动点：
   - 不再自己画壁纸（原来 .wall 默认 /wall.png，进页面先闪一张别人的壁纸）
   - 查询全部收在 root 里，避免和主页的 id/class 打架
   - 返回走 window.amHome()，不再 postMessage 给父窗口
   - 所有定时器在 unmount 里清掉
   - 键盘事件只在视图激活时响应
*/
(function () {
  "use strict";
  const V = {};
  let ROOT = null, ACTIVE = false, pollTimer = 0, lastHTML = '';
  const $ = (s) => ROOT.querySelector(s);
  const $$ = (s) => Array.from(ROOT.querySelectorAll(s));

  const HTML = `
  <div id="vbody">
    <div class="scrim"></div>

    <div id="head">
      <div class="t">网络</div>
      <div class="s" id="headSub">正在读取适配器…</div>
    </div>

    <div id="rail">
      <div class="railItem" data-sec="wifi">
        <svg viewBox="0 0 24 24"><path d="M12 19.5a1.6 1.6 0 1 0 0-3.2 1.6 1.6 0 0 0 0 3.2zm0-6.1c1.6 0 3.1.6 4.2 1.7l1.5-1.6A9.2 9.2 0 0 0 12 11.1c-2.2 0-4.2.8-5.7 2.4l1.5 1.6a6 6 0 0 1 4.2-1.7zm0-5.3c2.9 0 5.5 1.1 7.5 3l1.5-1.6A13 13 0 0 0 12 5.8 13 13 0 0 0 3 9.5l1.5 1.6c2-1.9 4.6-3 7.5-3z"/></svg>
        <span>Wi-Fi</span><span class="badge" id="railWifi"></span>
      </div>
      <div class="railItem" data-sec="bt">
        <svg viewBox="0 0 24 24"><path d="M12 2l6 5-4.6 3.6L18 15l-6 5V13.6L7 17.4 5.6 16l5-3.8L5.6 8 7 6.6l5 3.8V2zm2 4.5v3.2l2-1.5-2-1.7zm0 7.1v3.2l2-1.7-2-1.5z"/></svg>
        <span>蓝牙</span><span class="badge" id="railBt"></span>
      </div>
      <div class="railItem" data-sec="info">
        <svg viewBox="0 0 24 24"><path d="M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zm1 13h-2v-6h2v6zm0-8h-2V6h2v2z"/></svg>
        <span>详情</span>
      </div>
    </div>

    <div id="pane">
      <div class="list" id="list"></div>
    </div>

    <div id="foot">
      <span>↑↓ 选择 · Enter 确认 · ← → 切换分区 · Esc 返回</span>
      <span class="st" id="footSt"></span>
    </div>

    <div id="pw">
      <div id="pwBox">
        <h3 id="pwTitle">输入密码</h3>
        <div class="hint" id="pwHint">用方向键选字符，Enter 输入</div>
        <div id="pwField"><span class="ph">密码</span></div>
        <div id="keys"></div>
        <div id="pwMsg"></div>
        <div class="pwFoot">Esc 取消 · 输入完成选「连接」</div>
      </div>
    </div>

    <div id="toast"></div>
  </div>`;

  /* ================= 小工具 ================= */
  const esc = s => String(s == null ? '' : s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  let toastTimer = 0;
  function toast(msg, ms = 2200) {
    const t = $('#toast'); if (!t) return;
    t.textContent = msg; t.classList.add('on');
    clearTimeout(toastTimer); toastTimer = setTimeout(() => t.classList.remove('on'), ms);
  }
  const authText = a => {
    const s = String(a || '');
    if (/enterprise|802\.1x|eap/i.test(s)) return '企业认证 · 需在系统里登录';
    if (/WPA3/i.test(s)) return 'WPA3 加密';
    if (/WPA2/i.test(s)) return 'WPA2 加密';
    if (/WPA/i.test(s)) return 'WPA 加密';
    if (/open/i.test(s)) return '开放网络 · 无需密码';
    return s || '未知加密';
  };
  const isOpen = a => /open/i.test(String(a || ''));
  const isEnt = a => /enterprise|802\.1x|eap/i.test(String(a || ''));
  const sigClass = n => 'sig s' + (n >= 75 ? 4 : n >= 50 ? 3 : n >= 25 ? 2 : 1);
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  function api(url, opts) {
    return fetch(url, opts).then(r => r.json()).catch(e => ({ ok: false, error: String(e && e.message || e) }));
  }

  /* ================= 状态 ================= */
  let SEC = 'wifi', zone = 'rail', railIdx = 0, listIdx = 0;
  let WIFI = { status: null, nets: [], loading: false };
  let BT = { devices: [], loading: false };
  let busy = '';
  let RAIL = [];

  /* ================= 渲染 ================= */
  function renderRail() {
    RAIL.forEach((el, i) => {
      el.classList.toggle('focused', zone === 'rail' && i === railIdx);
      el.classList.toggle('sel', SEC === el.dataset.sec);
    });
  }

  function renderWifi() {
    if (WIFI.loading && !WIFI.nets.length) {
      return '<div class="card ph' + (zone === 'list' ? ' focused' : '') + '"><div class="spin"></div><div class="main"><div class="nm">正在扫描…</div><div class="sub">Windows 扫描需要几秒</div></div></div>';
    }
    if (!WIFI.nets.length) {
      return '<div class="card ph' + (zone === 'list' ? ' focused' : '') + '"><div class="main"><div class="nm">没扫到网络</div><div class="sub">确认无线开关已打开，或按 R 重新扫描</div></div></div>';
    }
    const cur = WIFI.status || {};
    return WIFI.nets.map((n, i) => {
      const conn = cur.state && /connected/i.test(cur.state) && cur.ssid === n.ssid;
      const sub = [];
      if (conn) sub.push('<span class="pill">已连接</span>');
      else if (n.saved) sub.push('<span class="pill gray">已保存</span>');
      sub.push('<span>' + esc(authText(n.auth)) + '</span>');
      if (n.band) sub.push('<span>· ' + esc(n.band) + (n.channel ? ' ch' + esc(n.channel) : '') + '</span>');
      const lock = !isOpen(n.auth) ? '<svg class="lock" viewBox="0 0 24 24"><path d="M12 2a5 5 0 0 0-5 5v2H5v13h14V9h-2V7a5 5 0 0 0-5-5zm0 2a3 3 0 0 1 3 3v2H9V7a3 3 0 0 1 3-3z"/></svg>' : '';
      const right = busy === n.ssid
        ? '<div class="spin"></div>'
        : '<div class="' + sigClass(n.signal) + '"><i></i><i></i><i></i><i></i></div>';
      return '<div class="card" data-i="' + i + '">'
        + '<div class="main"><div class="nm">' + esc(n.ssid) + '</div><div class="sub">' + lock + sub.join('') + '</div></div>'
        + right + '</div>';
    }).join('');
  }

  function renderBt() {
    const add = '<div class="card" data-i="0">'
      + '<div class="main"><div class="nm">添加新设备</div><div class="sub"><span>打开 Windows 蓝牙配对面板，配对完回到这里刷新</span></div></div>'
      + '<div class="sig s0"><svg class="lock" viewBox="0 0 24 24" style="width:20px;height:20px;fill:#fff"><path d="M11 5h2v6h-2zM11 13h2v6h-2z"/></svg></div></div>';
    const items = BT.devices.map((d, i) => {
      const on = /connected/.test(d.status);
      return '<div class="card" data-i="' + (i + 1) + '">'
        + '<div class="main"><div class="nm">' + esc(d.name) + '</div><div class="sub">'
        + '<span class="pill ' + (on ? '' : 'gray') + '">' + (on ? '已连接' : '未连接') + '</span>'
        + (d.mac ? '<span>' + esc(d.mac) + '</span>' : '')
        + '</div></div>'
        + '<svg class="lock" viewBox="0 0 24 24" style="width:22px;height:22px;fill:rgba(255,255,255,.55)"><path d="M12 2l6 5-4.6 3.6L18 15l-6 5V13.6L7 17.4 5.6 16l5-3.8L5.6 8 7 6.6l5 3.8V2zm2 4.5v3.2l2-1.5-2-1.7zm0 7.1v3.2l2-1.7-2-1.5z"/></svg>'
        + '</div>';
    }).join('');
    return add + items + (BT.devices.length ? '' : '<div class="card"><div class="main"><div class="nm">还没有已配对设备</div><div class="sub">用上面的「添加新设备」去配对</div></div></div>');
  }

  function renderInfo() {
    const w = WIFI.status || {};
    const row = (k, v) => '<b>' + k + '</b><span>' + esc(v == null || v === '' ? '—' : v) + '</span>';
    return '<div class="kv">'
      + row('无线网卡', w.desc || '未检测到')
      + row('连接状态', /connected/i.test(w.state || '') ? '已连接' : (w.state || '未连接'))
      + row('当前网络', w.ssid || '—')
      + row('接入点', w.bssid || '—')
      + row('加密方式', w.auth || '—')
      + row('频段 / 信道', (w.band || '—') + (w.channel ? ' · ch' + w.channel : ''))
      + row('信号强度', w.signal ? w.signal + '%' : '—')
      + row('协商速率', (w.rx || 0) + ' / ' + (w.tx || 0) + ' Mbps')
      + row('无线标准', w.radio || '—')
      + row('profile', w.profile || '—')
      + row('蓝牙设备', BT.devices.length + ' 台已配对')
      + '</div>';
  }

  /* 选中卡片跟着滚动：列表比一屏长时，用方向键往下走，选中框必须留在可视区里 */
  function keepFocusInView() {
    if (zone !== 'list') return;
    const box = $('#list');
    if (!box) return;
    const el = box.querySelector('.focused');
    if (!el) return;
    const br = box.getBoundingClientRect(), er = el.getBoundingClientRect();
    const u = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--u')) || 1;
    const pad = 30 * u;   /* 比下沿渐隐带(26u)大一点，选中框不会落进淡出区 */
    if (er.top < br.top + pad) box.scrollTop -= (br.top + pad - er.top);
    else if (er.bottom > br.bottom - pad) box.scrollTop += (er.bottom - (br.bottom - pad));
  }

  /* 滚过顶部才加渐隐；停在最上面时第一张卡要完整 */
  function onListScroll() {
    const box = $('#list');
    if (box) box.classList.toggle('topfade', box.scrollTop > 4);
  }

  /* 只切选中态，不动 DOM 结构：方向键每按一次都重建 13 张卡片的话，
     一次按键要花 10~15ms 在 innerHTML + layout 上，列表长了会明显拖顿 */
  function paintListFocus() {
    const box = $('#list');
    if (!box) return;
    const cards = box.querySelectorAll('.card[data-i]');
    for (let i = 0; i < cards.length; i++) {
      const el = cards[i];
      el.classList.toggle('focused', zone === 'list' && +el.dataset.i === listIdx);
    }
  }

  function render() {
    if (!ROOT || !ACTIVE) return;
    $('#pane').classList.add('on');
    renderRail();
    RAIL.forEach(el => el.classList.toggle('on', el.dataset.sec === SEC));

    // 内容和上次一致就完全不动 DOM（8 秒一次的轮询拿到同样结果时不该repaint）；
    // 变了才换，换之前先把 scrollTop 记下来，否则会被打回 0，方向键往下走时列表"跳一下"
    const listBox = $('#list');
    const keepTop = listBox ? listBox.scrollTop : 0;
    const html = SEC === 'wifi' ? renderWifi() : SEC === 'bt' ? renderBt() : renderInfo();
    if (html !== lastHTML) {
      listBox.innerHTML = html;
      lastHTML = html;
      if (keepTop) listBox.scrollTop = keepTop;
    }
    paintListFocus();
    keepFocusInView();
    onListScroll();
    const w = WIFI.status || {};
    const conn = /connected/i.test(w.state || '');
    $('#headSub').textContent = w.present === false ? '本机没有无线网卡'
      : conn ? '已连接到 ' + w.ssid : (w.state === 'disconnected' ? '未连接' : (w.state || '读取中…'));
    $('#railWifi').textContent = conn ? '已连' : '';
    $('#railBt').textContent = BT.devices.length ? BT.devices.length : '';
    $('#footSt').textContent = busy ? '正在连接 ' + busy + '…' : '';
  }

  function listCount() {
    if (SEC === 'wifi') return WIFI.nets.length;
    if (SEC === 'bt') return BT.devices.length + 1;
    return 0;
  }
  function clampList() { listIdx = Math.max(0, Math.min(listCount() - 1, listIdx)); }

  /* ================= 数据 ================= */
  async function loadStatus() {
    const r = await api('/json/net/status');
    if (r && r.ok) WIFI.status = r.wifi;
    render();
  }
  async function loadScan() {
    WIFI.loading = true; render();
    const r = await api('/json/net/scan');
    WIFI.loading = false;
    if (r && r.ok) WIFI.nets = r.nets || [];
    else toast('扫描失败：' + (r && r.error || '未知'));
    clampList(); render();
  }
  async function loadBt() {
    BT.loading = true;
    const r = await api('/json/bt/devices');
    BT.loading = false;
    if (r && r.ok) BT.devices = r.devices || [];
    render();
  }

  /* ================= 连接 ================= */
  async function watchJob() {
    const t0 = Date.now();
    while (Date.now() - t0 < 45000) {
      if (!ACTIVE) return null;
      const r = await api('/json/net/job');
      const j = (r && r.job) || {};
      if (j.state === 'running') { const fs = $('#footSt'); if (fs) fs.textContent = j.msg || '正在连接…'; await sleep(900); continue; }
      busy = ''; render();
      if (j.state === 'ok') { toast('已连接 ' + j.ssid); await loadStatus(); await loadScan(); }
      else if (j.state === 'rolledback') { toast(j.msg || '连不上，已回滚', 3200); await loadStatus(); }
      else if (j.state === 'manual') { toast('企业级网络要在系统里认证', 3200); }
      else { toast(j.msg || '连接失败', 3200); await loadStatus(); }
      return j;
    }
    busy = ''; render(); toast('连接超时');
    return null;
  }

  async function connectTo(n) {
    if (!n) return;
    if (isEnt(n.auth) && !n.saved) {
      toast('企业级网络需要账号，正在打开系统设置', 3000);
      await api('/json/net/panel', { method: 'POST' });
      return;
    }
    if (!isOpen(n.auth) && !n.saved) { openPw(n); return; }
    busy = n.ssid; render();
    const r = await api('/json/net/connect', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ ssid: n.ssid })
    });
    if (!r || !r.ok) { busy = ''; render(); toast((r && r.error) || '发起连接失败'); return; }
    if (r.rollbackTo) toast('连接失败会自动回到 ' + r.rollbackTo);
    watchJob();
  }

  async function doConnect(n, password) {
    busy = n.ssid; render();
    const r = await api('/json/net/connect', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ ssid: n.ssid, password })
    });
    if (!r || !r.ok) { busy = ''; render(); toast((r && r.error) || '发起连接失败'); return false; }
    return true;
  }

  /* ================= 密码键盘 ================= */
  const KEYS = [
    ['1', '2', '3', '4', '5', '6', '7', '8', '9', '0'],
    ['q', 'w', 'e', 'r', 't', 'y', 'u', 'i', 'o', 'p'],
    ['a', 's', 'd', 'f', 'g', 'h', 'j', 'k', 'l', '-'],
    ['⬆', 'z', 'x', 'c', 'v', 'b', 'n', 'm', '⌫', '连接']
  ];
  let pwTarget = null, pwBuf = '', pwRow = 1, pwCol = 0, pwUpper = false;

  function buildKeys() {
    const box = $('#keys'); if (!box) return;
    box.innerHTML = '';
    KEYS.forEach((row, r) => {
      const div = document.createElement('div'); div.className = 'krow';
      row.forEach((k, c) => {
        const el = document.createElement('div');
        el.className = 'key' + (k === '连接' || k === '⌫' ? ' wide' : '');
        el.textContent = (k.length === 1 && /[a-z]/.test(k) && pwUpper) ? k.toUpperCase() : k;
        if (r === pwRow && c === pwCol) el.classList.add('focused');
        div.appendChild(el);
      });
      box.appendChild(div);
    });
    $('#pwField').innerHTML = pwBuf
      ? '<span class="dots">' + '•'.repeat(pwBuf.length) + '</span><i class="caret"></i>'
      : '<span class="ph">密码</span><i class="caret"></i>';
  }

  function openPw(n) {
    pwTarget = n; pwBuf = ''; pwRow = 1; pwCol = 0; pwUpper = false;
    $('#pwTitle').textContent = '输入「' + n.ssid + '」的密码';
    $('#pwHint').textContent = 'Wi-Fi 密码 · 方向键选字符，Enter 输入，Esc 取消';
    $('#pwMsg').textContent = '';
    $('#pw').classList.add('on');
    buildKeys();
  }
  function closePw() { $('#pw').classList.remove('on'); pwTarget = null; pwBuf = ''; }

  async function pwEnter() {
    const k = KEYS[pwRow][pwCol];
    if (k === '⬆') { pwUpper = !pwUpper; buildKeys(); return; }
    if (k === '⌫') { pwBuf = pwBuf.slice(0, -1); buildKeys(); return; }
    if (k === '连接') {
      if (!pwBuf) { $('#pwMsg').textContent = '密码不能为空'; return; }
      const n = pwTarget;
      closePw();
      const ok = await doConnect(n, pwBuf);
      if (ok) watchJob();
      return;
    }
    if (pwBuf.length >= 63) { $('#pwMsg').textContent = '密码最多 63 位'; return; }
    pwBuf += pwUpper ? k.toUpperCase() : k;
    buildKeys();
  }
  function pwKey(k) {
    if (k === 'Escape' || (k === 'Backspace' && !pwBuf)) { closePw(); return; }
    const rowLen = KEYS[pwRow].length;
    if (k === 'ArrowUp') { pwRow = Math.max(0, pwRow - 1); pwCol = Math.min(pwCol, KEYS[pwRow].length - 1); buildKeys(); }
    else if (k === 'ArrowDown') { pwRow = Math.min(KEYS.length - 1, pwRow + 1); pwCol = Math.min(pwCol, KEYS[pwRow].length - 1); buildKeys(); }
    else if (k === 'ArrowLeft') { pwCol = (pwCol - 1 + rowLen) % rowLen; buildKeys(); }
    else if (k === 'ArrowRight') { pwCol = (pwCol + 1) % rowLen; buildKeys(); }
    else if (k === 'Enter' || k === ' ') { pwEnter(); }
    else if (k === 'Backspace') { pwBuf = pwBuf.slice(0, -1); buildKeys(); }
    else if (/^[a-zA-Z0-9!@#$%^&*()_+\-=\[\]{};':",./<>?]$/.test(k)) {
      if (pwBuf.length < 63) { pwBuf += k; buildKeys(); }
    }
  }

  /* ================= 键盘导航 ================= */
  function secIndex() { return RAIL.findIndex(el => el.dataset.sec === SEC); }

  async function activate() {
    if (zone === 'rail') {
      const sec = RAIL[railIdx].dataset.sec;
      SEC = sec; zone = 'list'; listIdx = 0;
      render();
      if (sec === 'wifi') { await loadStatus(); await loadScan(); }
      if (sec === 'bt') await loadBt();
      if (sec === 'info') { await loadStatus(); await loadBt(); }
      return;
    }
    if (SEC === 'wifi') {
      const n = WIFI.nets[listIdx];
      if (n) connectTo(n);
    } else if (SEC === 'bt') {
      if (listIdx === 0) {
        await api('/json/bt/panel', { method: 'POST' });
        toast('已打开系统蓝牙面板，配对完按 R 刷新', 3200);
      } else {
        toast('蓝牙断开请在 Windows 设置里操作');
      }
    }
  }

  function onKey(e) {
    if (!ACTIVE) return;
    const k = e.key;
    if ($('#pw').classList.contains('on')) { pwKey(k); e.preventDefault(); return; }

    if (k === 'Escape' || k === 'Backspace') {
      if (window.amHome) window.amHome(); else location.href = '/home.html';
      e.preventDefault(); return;
    }

    if (zone === 'rail') {
      if (k === 'ArrowUp') { railIdx = Math.max(0, railIdx - 1); render(); }
      else if (k === 'ArrowDown') { railIdx = Math.min(RAIL.length - 1, railIdx + 1); render(); }
      else if (k === 'ArrowRight') { zone = 'list'; listIdx = 0; render(); }
      else if (k === 'Enter' || k === ' ') { activate(); }
    } else {
      const n = listCount();
      if (k === 'ArrowLeft') { zone = 'rail'; railIdx = Math.max(0, secIndex()); render(); }
      else if (k === 'ArrowUp') { if (listIdx === 0) { zone = 'rail'; railIdx = secIndex(); } else listIdx--; render(); }
      else if (k === 'ArrowDown') { listIdx = Math.min(Math.max(0, n - 1), listIdx + 1); render(); }
      else if (k === 'Enter' || k === ' ') { activate(); }
      else if (k === 'r' || k === 'R') {
        if (SEC === 'wifi') loadScan(); else loadBt();
      }
    }
    if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', ' ', 'Enter'].includes(k)) e.preventDefault();
  }

  function onClick(e) {
    if (!ACTIVE) return;
    const card = e.target.closest('.card');
    if (card && SEC !== 'info') { zone = 'list'; listIdx = +card.dataset.i; render(); activate(); }
    const r = e.target.closest('.railItem');
    if (r) { zone = 'rail'; railIdx = RAIL.indexOf(r); render(); activate(); }
  }

  /* ================= 挂载 / 卸载 ================= */
  V.mount = function (root) {
    ROOT = root;
    ROOT.innerHTML = HTML;
    ACTIVE = true;
    SEC = 'wifi'; zone = 'rail'; railIdx = 0; listIdx = 0; busy = '';
    lastHTML = '';
    RAIL = $$('.railItem');

    document.addEventListener('keydown', onKey, true);
    ROOT.addEventListener('click', onClick);
    const lb = $('#list'); if (lb) lb.addEventListener('scroll', onListScroll, { passive: true });

    // 先出骨架再取数据：netsh 要好几秒，全 await 完才画会白屏
    WIFI = { status: null, nets: [], loading: true };
    render();
    loadStatus();
    loadScan().catch(() => render());
    loadBt().catch(() => {});
    clearInterval(pollTimer);
    pollTimer = setInterval(() => {
      if (!ACTIVE) return;
      if (!busy && SEC === 'wifi' && !$('#pw').classList.contains('on')) loadStatus();
    }, 8000);
  };

  V.unmount = function () {
    ACTIVE = false;
    clearInterval(pollTimer); pollTimer = 0;
    clearTimeout(toastTimer);
    document.removeEventListener('keydown', onKey, true);
    const lb = ROOT && $('#list'); if (lb) lb.removeEventListener('scroll', onListScroll);
    if (ROOT) { ROOT.removeEventListener('click', onClick); ROOT.innerHTML = ''; }
    ROOT = null;
  };

  V.onRemoteBack = function () {
    if (!ACTIVE) return false;
    if ($('#pw').classList.contains('on')) { closePw(); return true; }
    if (window.amHome) window.amHome();
    return true;
  };

  window.VIEWS = window.VIEWS || {};
  window.VIEWS.network = V;
})();
