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

    <div id="ccBack" role="button" aria-label="返回控制中心">
      <svg viewBox="0 0 24 24"><path d="M15.4 4.6 8 12l7.4 7.4 1.6-1.6L11.2 12 17 5.8z"/></svg>
    </div>

    <div id="head">
      <div class="t">网络</div>
      <div class="s" id="headSub">正在读取适配器…</div>
    </div>

    <div id="rail">
      <div class="railItem" data-sec="wifi">
        <svg viewBox="0 0 24 24"><path d="M12 19.5a1.6 1.6 0 1 0 0-3.2 1.6 1.6 0 0 0 0 3.2zm0-6.1c1.6 0 3.1.6 4.2 1.7l1.5-1.6A9.2 9.2 0 0 0 12 11.1c-2.2 0-4.2.8-5.7 2.4l1.5 1.6a6 6 0 0 1 4.2-1.7zm0-5.3c2.9 0 5.5 1.1 7.5 3l1.5-1.6A13 13 0 0 0 12 5.8 13 13 0 0 0 3 9.5l1.5 1.6c2-1.9 4.6-3 7.5-3z"/></svg>
        <span>Wi-Fi/有线</span><span class="badge" id="railWifi"></span>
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
      <div class="sbar" id="sbar"><i></i></div>
    </div>

    <div id="foot">
      <span id="footHint">↑↓ 选择 · Enter 确认 · ← 回分区 · Esc 返回</span>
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
  let ETH = null;
  let BT = { devices: [], loading: false };
  let busy = '';
  let RAIL = [];

  /* 顶部「Wi-Fi/有线」的“已连接”以任意一路为准：Wi-Fi 已连接，或物理以太网口有 IPv4。
     列表仍按 Wi-Fi 分区展示；有线只参与总状态和详情。 */
  const wifiOn = () => /^connected\b/i.test(String((WIFI.status && WIFI.status.state) || ''));
  const ethOn = () => !!(ETH && ETH.connected);
  const anyOn = () => wifiOn() || ethOn();

  /* ================= 渲染 ================= */
  function renderRail() {
    RAIL.forEach((el, i) => {
      el.classList.toggle('focused', zone === 'rail' && i === railIdx);
      el.classList.toggle('sel', SEC === el.dataset.sec);
    });
  }

  /* ================= 列表数据（索引 = items 下标，渲染和 Enter 共用同一份） =================
     wifi：当前连着的那个置顶（.pin 钉在滚动区顶部，绿标签"已连接"），其余按信号排
     bt  ：已连接的设备置顶，然后"添加新设备"，其余设备在后 */
  function items() {
    const out = [];
    if (SEC === 'wifi'){
      /* 有线优先：接了网线时第一行就是实际网口，Wi-Fi 已连接项排在它后面 */
      if (ethOn()) out.push({ t: 'eth', e: ETH });
      const cur = WIFI.status || {};
      const conn = /^connected\b/i.test(cur.state || '') && cur.ssid;
      if (conn){
        const hit = WIFI.nets.find(n => n.ssid === cur.ssid);
        out.push({ t: 'pin', n: hit || { ssid: cur.ssid, signal: cur.signal, auth: cur.auth,
          band: cur.band, channel: cur.channel, saved: true } });
      }
      WIFI.nets.forEach(n => { if (!conn || n.ssid !== cur.ssid) out.push({ t: 'net', n }); });
    } else if (SEC === 'bt'){
      const on = BT.devices.find(d => /connected/.test(d.status || ''));
      if (on) out.push({ t: 'pinbt', d: on });
      out.push({ t: 'add' });
      BT.devices.forEach(d => { if (d !== on) out.push({ t: 'dev', d }); });
    }
    return out;
  }

  /* 一行"正在搜索"，不参与索引（没有 data-i，选中框不会停在它上面） */
  function scanRow(text) {
    return '<div class="card scan"><div class="spin"></div><div class="main">'
      + '<div class="nm">' + esc(text) + '</div><div class="sub">Windows 扫描需要几秒，先看看已连接的</div></div></div>';
  }

  function wifiCard(n, i, pin, connected) {
    const on = connected === undefined ? pin : connected;
    const sub = [];
    if (on) sub.push('<span class="pill">已连接</span>');
    else if (n.saved) sub.push('<span class="pill gray">已保存</span>');
    sub.push('<span>' + esc(authText(n.auth)) + '</span>');
    if (n.band) sub.push('<span>· ' + esc(n.band) + (n.channel ? ' ch' + esc(n.channel) : '') + '</span>');
    const lock = !isOpen(n.auth) ? '<svg class="lock" viewBox="0 0 24 24"><path d="M12 2a5 5 0 0 0-5 5v2H5v13h14V9h-2V7a5 5 0 0 0-5-5zm0 2a3 3 0 0 1 3 3v2H9V7a3 3 0 0 1 3-3z"/></svg>' : '';
    const right = busy === n.ssid
      ? '<div class="spin"></div>'
      : '<div class="' + sigClass(n.signal) + '"><i></i><i></i><i></i><i></i></div>';
    return '<div class="card' + (pin ? ' pin' : '') + '" data-i="' + i + '">'
      + '<div class="main"><div class="nm">' + esc(n.ssid) + '</div><div class="sub">' + lock + sub.join('') + '</div></div>'
      + right + '</div>';
  }

  /* 有线网卡：第一行显示实际接入的硬件接口名（如「以太网」/「以太网 2」），
     右侧用 RJ45 网口图标，不再借用 Wi-Fi 信号条。 */
  const ETH_ICON = '<svg class="ethIcon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'
    + '<rect x="3.2" y="4.2" width="17.6" height="15.6" rx="2.2"/>'
    + '<path d="M7.2 8.7h9.6v5.2h-2.1v2.3H9.3v-2.3H7.2z"/>'
    + '<path d="M9.4 9.8v2.6M11.5 9.8v2.6M13.6 9.8v2.6M15.7 9.8v2.6"/>'
    + '</svg>';

  function ethCard(e, i) {
    const sub = ['<span class="pill">已连接</span>', '<span>有线网络</span>'];
    if (e.address) sub.push('<span>· ' + esc(e.address) + '</span>');
    return '<div class="card pin eth" data-i="' + i + '">'
      + '<div class="main"><div class="nm">' + esc(e.name || '以太网') + '</div>'
      + '<div class="sub">' + sub.join('') + '</div></div>'
      + ETH_ICON + '</div>';
  }

  function btCard(d, i, pin) {
    const on = pin || /connected/.test(d.status || '');
    return '<div class="card' + (pin ? ' pin' : '') + '" data-i="' + i + '">'
      + '<div class="main"><div class="nm">' + esc(d.name) + '</div><div class="sub">'
      + '<span class="pill ' + (on ? '' : 'gray') + '">' + (on ? '已连接' : '未连接') + '</span>'
      + (d.mac ? '<span>' + esc(d.mac) + '</span>' : '')
      + '</div></div>'
      + '<svg class="lock" viewBox="0 0 24 24" style="width:22px;height:22px;fill:rgba(255,255,255,.55)"><path d="M12 2l6 5-4.6 3.6L18 15l-6 5V13.6L7 17.4 5.6 16l5-3.8L5.6 8 7 6.6l5 3.8V2zm2 4.5v3.2l2-1.5-2-1.7zm0 7.1v3.2l2-1.7-2-1.5z"/></svg>'
      + '</div>';
  }

  function renderWifi() {
    const list = items();
    const hasEth = ethOn();
    const rows = list.map((it, i) => {
      if (it.t === 'eth') return ethCard(it.e, i);
      if (it.t === 'pin') return wifiCard(it.n, i, !hasEth, true);
      return wifiCard(it.n, i, false);
    }).join('');
    if (!rows && !WIFI.loading) {
      return '<div class="card"><div class="main"><div class="nm">没扫到网络</div>'
        + '<div class="sub">确认无线开关已打开，或按 R 重新扫描</div></div></div>';
    }
    return rows + (WIFI.loading ? scanRow('正在搜索附近的网络…') : '');
  }

  function renderBt() {
    const list = items();
    const rows = list.map((it, i) => {
      if (it.t === 'pinbt') return btCard(it.d, i, true);
      if (it.t === 'dev') return btCard(it.d, i, false);
      /* 添加新设备：只有"已连接"那张钉顶，这张跟着滚，别两张都 sticky 叠一起 */
      return '<div class="card add" data-i="' + i + '">'
        + '<div class="main"><div class="nm">添加新设备</div><div class="sub"><span>打开 Windows 蓝牙配对面板，配对完回到这里刷新</span></div></div>'
        + '<svg class="plus" viewBox="0 0 24 24"><path d="M11 5h2v6h6v2h-6v6h-2v-6H5v-2h6z"/></svg></div>';
    }).join('');
    return rows + (BT.loading ? scanRow('正在搜索蓝牙设备…') : '');
  }

  function renderInfo() {
    const w = WIFI.status || {};
    const e = ETH || {};
    const row = (k, v) => '<b>' + k + '</b><span>' + esc(v == null || v === '' ? '—' : v) + '</span>';
    return '<div class="kv">'
      + row('无线网卡', w.desc || '未检测到')
      + row('Wi-Fi 状态', wifiOn() ? '已连接' : (w.state === 'disconnected' ? '未连接' : (w.state || '未连接')))
      + row('有线网络', e.connected
        ? '已连接 · ' + (e.name || '以太网') + (e.address ? ' · ' + e.address : '')
        : (e.present ? '未连接' : '未检测到'))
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
    updateInfoBar();
  }

  /* 详情是一整块长面板，一屏放不下 11 行，得让方向键能拖动它。
     走一格 = 一行的行距，按 ↑↓ 逐行挪，比整页跳好定位。 */
  let infoBarOn = false;
  function scrollInfo(dir) {
    const box = $('#list');
    if (!box) return false;
    const max = box.scrollHeight - box.clientHeight;
    if (max <= 0) return false;
    const bs = box.querySelectorAll('.kv b');
    let step = 0;
    if (bs.length > 1) {
      const a = bs[0].getBoundingClientRect().top, b = bs[1].getBoundingClientRect().top;
      if (b > a) step = b - a;
    }
    if (!step) {
      const u = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--u')) || 1;
      step = 42 * u;
    }
    const next = Math.max(0, Math.min(max, box.scrollTop + dir * step));
    if (next === box.scrollTop) return false;
    box.scrollTop = next;
    onListScroll();
    return true;
  }

  /* 右侧细滚动条：只在详情这种"一屏放不下"的时候露出来，头部一个
     方位提示都没有的话，用户不知道下面还有东西 */
  function updateInfoBar() {
    const bar = $('#sbar'), box = $('#list');
    if (!bar || !box) return;
    const max = box.scrollHeight - box.clientHeight;
    const on = SEC === 'info' && max > 1;
    if (on !== infoBarOn) { bar.classList.toggle('on', on); infoBarOn = on; }
    if (!on) return;
    const track = bar.clientHeight;
    const h = Math.max(28, Math.round(track * box.clientHeight / box.scrollHeight));
    const y = Math.round((track - h) * (box.scrollTop / max));
    const i = bar.firstElementChild;
    i.style.height = h + 'px';
    i.style.transform = 'translateY(' + y + 'px)';
  }

  /* 只切选中态，不动 DOM 结构：方向键每按一次都重建 13 张卡片的话，
     一次按键要花 10~15ms 在 innerHTML + layout 上，列表长了会明显拖顿 */
  function paintListFocus() {
    const box = $('#list');
    if (!box) return;
    const cards = box.querySelectorAll('.card[data-i]');
    if (!cards.length) {
      /* 还没有可选项（扫描中）：把焦点画在"正在搜索"那行上，
         否则一进设置就没有任何选中反馈，看着就像卡住了 */
      const scan = box.querySelector('.card.scan');
      if (scan) scan.classList.toggle('focused', zone === 'list' || zone === 'rail');
      return;
    }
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
    /* 详情区没有可选项，焦点不能停在空列表上 */
    if (SEC === 'info' && zone === 'list') { zone = 'rail'; railIdx = Math.max(0, secIndex()); }
    listBox.classList.toggle('info', SEC === 'info');
    paintListFocus();
    keepFocusInView();
    onListScroll();
    const w = WIFI.status || {};
    const conn = anyOn();
    /* 标题跟着分区走：进蓝牙还挂着"网络"会让人以为没切过去 */
    const headT = $('#head .t');
    if (headT) headT.textContent = SEC === 'bt' ? '蓝牙' : SEC === 'info' ? '详情' : '网络';
    $('#headSub').textContent = SEC === 'bt'
      ? (BT.loading ? '正在读取已配对设备…' : (BT.devices.length ? BT.devices.length + ' 台已配对' : '还没有已配对设备'))
      : SEC === 'info' ? '本机无线/有线连接'
      : (conn
        ? (ethOn()
          ? '已连接到 有线网络 · ' + ((ETH && ETH.name) || '以太网')
          : '已连接到 ' + (w.ssid || 'Wi-Fi'))
        : (w.present === false ? '本机没有无线网卡' : (w.state === 'disconnected' ? '未连接' : (w.state || '读取中…'))));
    $('#railWifi').textContent = conn ? '已连' : '';
    $('#railBt').textContent = BT.devices.length ? BT.devices.length : '';
    $('#footSt').textContent = busy ? '正在连接 ' + busy + '…' : '';
    /* 详情里没有 Enter 能做的事，底部就把话说清楚：↑↓ 是滚动，不是选卡 */
    const fh = $('#footHint');
    if (fh) fh.textContent = SEC === 'info' && listBox && listBox.scrollHeight > listBox.clientHeight + 1
      ? '↑↓ 滚动查看全部 · ← 回分区 · Esc 返回'
      : '↑↓ 选择 · Enter 确认 · ← 回分区 · Esc 返回';
  }

  function listCount() { return items().length; }
  function clampList() { listIdx = Math.max(0, Math.min(Math.max(0, listCount() - 1), listIdx)); }

  /* ================= 数据 ================= */
  /* 上次的连接状态留在本地：再进设置时先用它把"已连接"那张画出来，
     不用等 netsh（冷启动要 0.6~2s，那段时间以前是没有选中框的） */
  const CACHE = 'amNetStatus';
  const CACHE_NETS = 'amNetNets';
  const CACHE_BT = 'amBtDevices';
  function readCache() {
    try {
      const o = JSON.parse(sessionStorage.getItem(CACHE) || 'null');
      if (o && o.wifi && Date.now() - o.t < 120000) return { wifi: o.wifi, ethernet: o.ethernet || null };
    } catch (e) {}
    return { wifi: null, ethernet: null };
  }
  function writeCache(w, e) {
    try { sessionStorage.setItem(CACHE, JSON.stringify({ t: Date.now(), wifi: w, ethernet: e || null })); } catch (e) {}
  }
  function readList(key, field) {
    try {
      const o = JSON.parse(sessionStorage.getItem(key) || 'null');
      if (o && Array.isArray(o[field]) && Date.now() - o.t < 120000) return o[field];
    } catch (e) {}
    return [];
  }
  function writeList(key, field, list) {
    try { sessionStorage.setItem(key, JSON.stringify({ t: Date.now(), [field]: list })); } catch (e) {}
  }
  function btFilter(list) {
    return (list || []).filter(d => !/(remote|\bRC\b|遥控)/i.test(String(d.name || '')));
  }

  async function loadStatus() {
    const r = await api('/json/net/status');
    if (r && r.ok) {
      WIFI.status = r.wifi;
      ETH = r.ethernet || null;
      writeCache(r.wifi, r.ethernet);
    }
    render();
  }
  async function loadScan() {
    WIFI.loading = true; render();
    const r = await api('/json/net/scan');
    WIFI.loading = false;
    if (r && r.ok) { WIFI.nets = r.nets || []; writeList(CACHE_NETS, 'nets', WIFI.nets); }
    else toast('扫描失败：' + (r && r.error || '未知'));
    clampList(); render();
  }
  async function loadBt() {
    BT.loading = true;
    const r = await api('/json/bt/devices');
    BT.loading = false;
    if (r && r.ok) {
      /* 遥控器已从控制中心移除：蓝牙列表里不再显示 HID 遥控器本身 */
      BT.devices = btFilter(r.devices);
      writeList(CACHE_BT, 'devices', BT.devices);
    }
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

  /* 换分区：面板立刻跟着换，数据缺了才去取（避免每次上下都重扫） */
  function switchSec(sec) {
    const changed = sec !== SEC;
    SEC = sec;
    if (changed) { listIdx = 0; lastHTML = ''; }
    render();
    if (sec === 'wifi') {
      if (!WIFI.status) loadStatus();
      if (!WIFI.nets.length && !WIFI.loading) loadScan().catch(() => render());
    } else if (sec === 'bt') {
      if (!BT.devices.length && !BT.loading) loadBt();
    } else {
      loadStatus(); loadBt();
    }
  }

  /* 详情里按 ← 或滚到顶再 ↑：退回上一个分区，并且直接落在它的卡片列表上 */
  function leaveInfo() {
    const i = Math.max(0, secIndex() - 1);
    zone = 'list';
    railIdx = i;
    switchSec(RAIL[i].dataset.sec);
  }

  async function activate() {
    if (zone === 'rail') {
      SEC = RAIL[railIdx].dataset.sec; zone = 'list'; listIdx = 0;
      lastHTML = '';
      render();
      if (SEC === 'wifi') { if (!WIFI.status) await loadStatus(); if (!WIFI.nets.length) await loadScan(); }
      if (SEC === 'bt') { if (!BT.devices.length) await loadBt(); }
      if (SEC === 'info') { await loadStatus(); await loadBt(); }
      return;
    }
    const it = items()[listIdx];
    if (SEC === 'wifi') {
      if (!it) return;
      if (it.t === 'eth') {
        toast('已连接有线网络「' + (it.e.name || '以太网') + '」' + (it.e.address ? ' · ' + it.e.address : ''));
        return;
      }
      if (it.t === 'pin') { toast('已连接「' + it.n.ssid + '」，换个网络直接选下面那些'); return; }
      connectTo(it.n);
    } else if (SEC === 'bt') {
      if (!it) return;
      if (it.t === 'pinbt') { toast('「' + it.d.name + '」已连接'); return; }
      if (it.t === 'add') {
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
      if (window.amCcBack) window.amCcBack();
      else if (window.amHome) window.amHome();
      else location.href = '/home.html';
      e.preventDefault(); return;
    }

    if (zone === 'rail') {
      /* 详情是一整块长面板，没有可选项：↑↓ 直接滚它，别拿去切分区，
         否则一屏放不下的那几行永远看不到 */
      if (SEC === 'info') {
        if (k === 'ArrowDown') scrollInfo(1);
        else if (k === 'ArrowUp') { if (!scrollInfo(-1)) leaveInfo(); }
        else if (k === 'ArrowRight' || k === 'Enter' || k === ' ') scrollInfo(1);
        else if (k === 'ArrowLeft') leaveInfo();
        e.preventDefault(); return;
      }
      /* 上下移动左栏 = 直接换分区（面板立刻跟着换，跟 Windows 设置一个手感）。
         以前只挪高亮、要 Enter 才换，按上下看着像卡住。 */
      if (k === 'ArrowUp' || k === 'ArrowDown') {
        railIdx = k === 'ArrowUp' ? Math.max(0, railIdx - 1) : Math.min(RAIL.length - 1, railIdx + 1);
        switchSec(RAIL[railIdx].dataset.sec);
      }
      else if (k === 'ArrowRight') { zone = 'list'; listIdx = 0; render(); }
      else if (k === 'Enter' || k === ' ') { zone = 'list'; listIdx = 0; render(); }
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
    if (e.target.closest('#ccBack')) {
      if (window.amCcBack) window.amCcBack();
      else if (window.amHome) window.amHome();
      return;
    }
    const card = e.target.closest('.card');
    if (card && SEC !== 'info') { zone = 'list'; listIdx = +card.dataset.i; render(); activate(); }
    const r = e.target.closest('.railItem');
    if (r) { zone = 'rail'; railIdx = RAIL.indexOf(r); render(); activate(); }
  }

  /* ================= 挂载 / 卸载 ================= */
  /* 控制中心的两个圆钮分别直接落到 Wi-Fi / 蓝牙分区 */
  V.openSection = function (sec) {
    if (!ACTIVE || (sec !== 'wifi' && sec !== 'bt')) return;
    switchSec(sec);
    zone = 'list';
    listIdx = 0;
    render();
  };

  V.mount = function (root) {
    ROOT = root;
    ROOT.innerHTML = HTML;
    ACTIVE = true;
    SEC = 'wifi'; zone = 'list'; railIdx = 0; listIdx = 0; busy = '';
    /* 进来就把焦点放在右边列表（第一项就是"已连接"那张），不是停在左栏——
       否则用户按上下键看着没反应，以为卡住了。< 回左栏。 */
    lastHTML = '';
    RAIL = $$('.railItem');

    document.addEventListener('keydown', onKey, true);
    ROOT.addEventListener('click', onClick);
    const lb = $('#list'); if (lb) lb.addEventListener('scroll', onListScroll, { passive: true });

    // 先出骨架再取数据：netsh 要好几秒，全 await 完才画会白屏。
    // status / 网络列表 / 蓝牙设备优先用 Aerial 启动时预取好的缓存，
    // 进控制中心即可把「已连接」置顶，其他设备直接排在下面
    const cached = readCache();
    WIFI = { status: cached.wifi, nets: readList(CACHE_NETS, 'nets'), loading: true };
    ETH = cached.ethernet;
    BT = { devices: btFilter(readList(CACHE_BT, 'devices')), loading: true };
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
