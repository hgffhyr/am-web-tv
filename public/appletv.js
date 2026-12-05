/* =========================================================================
   Apple TV 应用 · 交互层
   - 数据：本文件顶部的 CATALOG 为占位目录，接后端时只替换 buildData()
   - 焦点：分区模型（nav / hero / rail / detail / deps / player / psheet），
     与 public/netflix.html 同一套做法，不另造框架
   - 播放：当前是「模拟播放」（时钟推进 + 占位画面），接源时调 ATV.play({src})
   ========================================================================= */
(function () {
  "use strict";

  const $ = (s) => document.querySelector(s);
  const $$ = (s) => Array.from(document.querySelectorAll(s));

  /* ======================= 占位数据 ======================= */
  const CATALOG = {
    hero: {
      id: "night", title: "夜色将明", kind: "series", year: 2026, eps: 8,
      tag: "4K",
      meta: ["4K", "杜比视界", "2026", "悬疑 · 8 集"],
      desc: "一座沿海小城在台风夜停电，三条互不相干的线索在同一小时内交汇。天亮之前，有人要做出选择。",
      colors: ["#08252e", "#12525a", "#04161c"], dur: 3120
    },
    items: [
      { id: "night", title: "夜色将明", kind: "series", year: 2026, eps: 8, dur: 3120, tag: "4K",
        colors: ["#0a2b34", "#175d63"], desc: "台风夜停电，三条线索在同一小时交汇。", progress: .18 },
      { id: "mountain", title: "山海之间", kind: "movie", year: 2025, dur: 7260, tag: "4K",
        colors: ["#1d2f1a", "#4f6b32"], desc: "一对父女用二十年修一条山路。", progress: .62 },
      { id: "signal", title: "星际信使", kind: "movie", year: 2026, dur: 8340, tag: "杜比",
        colors: ["#131a3c", "#3a2a6b"], desc: "信号来自四十光年外，也来自昨天。", progress: 0 },
      { id: "bookshop", title: "长夜书店", kind: "series", year: 2025, eps: 10, dur: 2700, tag: "4K",
        colors: ["#2b1a12", "#6b3a1e"], desc: "凌晨三点还开着的书店，只卖一种书。", progress: .34 },
      { id: "winter", title: "冬泳", kind: "movie", year: 2024, dur: 6480, tag: "HDR",
        colors: ["#0e2233", "#2b5c78"], desc: "松花江开江之前，他每天下水一次。", progress: 0 },
      { id: "list", title: "名单", kind: "series", year: 2026, eps: 6, dur: 3000, tag: "4K",
        colors: ["#2a0f14", "#6b1f2a"], desc: "一张写了十二个名字的纸，少了一个。", progress: 0 },
      { id: "harbor", title: "港口的第十三个月", kind: "movie", year: 2025, dur: 7020, tag: "4K",
        colors: ["#122029", "#3d5a66"], desc: "船不来的时候，码头也要有人守着。", progress: 0 },
      { id: "orchard", title: "果园", kind: "movie", year: 2023, dur: 6600, tag: "HDR",
        colors: ["#25300f", "#5c6b23"], desc: "一棵不结果的树，和等它的人。", progress: 0 }
    ],
    episodeTpl: [
      { no: 1, name: "台风夜", desc: "全城停电，第一通报警电话打进来。", dur: 3120 },
      { no: 2, name: "潮水", desc: "退潮之后，礁石上多了一样东西。", dur: 3000 },
      { no: 3, name: "旧账", desc: "二十年前的案子被人重新翻出来。", dur: 3060 },
      { no: 4, name: "空房间", desc: "302 室的灯亮了整夜。", dur: 2940 },
      { no: 5, name: "对岸", desc: "他决定游过去看一眼。", dur: 3180 },
      { no: 6, name: "证词", desc: "三个人说了三个不同的版本。", dur: 2880 },
      { no: 7, name: "天亮前", desc: "还剩四十分钟。", dur: 3240 },
      { no: 8, name: "夜色将明", desc: "天亮之后，这座城不再一样。", dur: 3600 }
    ]
  };

  const LS_PROG = "atv.progress";
  const loadProg = () => { try { return JSON.parse(localStorage.getItem(LS_PROG)) || {}; } catch (e) { return {}; } };
  const saveProg = (o) => { try { localStorage.setItem(LS_PROG, JSON.stringify(o)); } catch (e) {} };
  const PROG = loadProg();

  /* 用 localStorage 覆盖一次进度，让「继续观看」是真的接着上次 */
  CATALOG.items.forEach((it) => { if (PROG[it.id] != null) it.progress = PROG[it.id] / it.dur; });

  const fmt = (s) => {
    s = Math.max(0, Math.round(s));
    const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), ss = s % 60;
    return (h ? h + ":" + String(m).padStart(2, "0") : m) + ":" + String(ss).padStart(2, "0");
  };

  /* ======================= 渲染 ======================= */
  const railsEl = $("#rails");
  const railRows = [];      // [{items:[...], nodes:[el...]}]

  function cardHTML(it, wide) {
    const p = Math.max(0, Math.min(1, it.progress || 0));
    return `<div class="card ${wide ? "wide" : "poster"}" data-id="${it.id}" tabindex="-1">
      <div class="art" style="--b1:${it.colors[0]};--b2:${it.colors[1]}"></div>
      <div class="ttl">${it.title}</div>
      ${it.tag ? `<div class="tag">${it.tag}</div>` : ""}
      ${p > 0 && p < .98 && wide ? `<div class="prog"><i style="width:${(p * 100).toFixed(1)}%"></i></div>` : ""}
    </div>`;
  }

  function buildRails(tab) {
    const all = CATALOG.items;
    const watching = all.filter((i) => i.progress > 0 && i.progress < .98);
    const sets = {
      watch: [
        { title: "继续观看", items: watching.length ? watching : all.slice(0, 3), wide: true },
        { title: "热门剧集", items: all.filter((i) => i.kind === "series") },
        { title: "热门电影", items: all.filter((i) => i.kind === "movie") },
        { title: "为你推荐", items: [all[2], all[4], all[5], all[6]], wide: true }
      ],
      library: [
        { title: "继续观看", items: watching.length ? watching : all.slice(0, 2), wide: true },
        { title: "我的待播", items: [all[1], all[3], all[7]], wide: true }
      ],
      store: [
        { title: "热门电影", items: all.filter((i) => i.kind === "movie") },
        { title: "新上架", items: [all[5], all[2], all[7]] }
      ]
    };

    railRows.length = 0;
    railsEl.innerHTML = "";

    if (tab === "search") {
      railsEl.innerHTML = `<div class="empty">
        <svg viewBox="0 0 24 24"><path d="M10.5 4a6.5 6.5 0 114.1 11.6l4.4 4.4-1.4 1.4-4.4-4.4A6.5 6.5 0 0110.5 4zm0 2a4.5 4.5 0 100 9 4.5 4.5 0 000-9z"/></svg>
        <b>搜索还没接入</b><span>接入片库后这里会出全屏键盘与结果区</span></div>`;
      return;
    }

    (sets[tab] || sets.watch).forEach((r) => {
      const sec = document.createElement("section");
      sec.className = "rail";
      sec.innerHTML = `<h2>${r.title}</h2><div class="row">${r.items.map((it) => cardHTML(it, r.wide)).join("")}</div>`;
      railsEl.appendChild(sec);
      railRows.push({ items: r.items, nodes: Array.from(sec.querySelectorAll(".card")) });
    });

    railRows.forEach((row, ri) => row.nodes.forEach((el, ci) => {
      el.addEventListener("click", () => { F.zone = "rail"; F.row = ri; F.col = ci; paint(); openDetail(row.items[ci]); });
    }));
  }

  /* ======================= 焦点 ======================= */
  const F = { zone: "nav", nav: 0, hero: 0, row: 0, col: 0, det: 0, dep: 0, pc: 0, ps: 0 };

  const navEls = $$("#tabs .tab");
  const heroBtns = $$("[data-hero]");
  const dbtns = $$("[data-d]").filter((b) => b.dataset.d !== "close");
  const dClose = $('[data-d="close"]');

  let currentTab = "watch";

  function clearFocus() {
    $$(".tab.f,.btn.f,.card.f,.ep.f,.k.f,.psrow.f").forEach((e) => e.classList.remove("f"));
    $("#pbar").classList.remove("f");
  }

  function paint() {
    clearFocus();
    if (F.zone === "nav") {
      navEls[F.nav].classList.add("f");
    } else if (F.zone === "hero") {
      heroBtns[F.hero].classList.add("f");
    } else if (F.zone === "rail") {
      const row = railRows[F.row];
      if (!row) return;
      const el = row.nodes[F.col];
      el.classList.add("f");
      el.scrollIntoView({ behavior: "smooth", block: "nearest", inline: "center" });
    } else if (F.zone === "detail") {
      dbtns[F.det].classList.add("f");
    } else if (F.zone === "deps") {
      const eps = $$("#dEps .ep");
      if (eps[F.dep]) {
        eps[F.dep].classList.add("f");
        eps[F.dep].scrollIntoView({ behavior: "smooth", block: "nearest" });
      }
    } else if (F.zone === "player") {
      const nodes = pNodes();
      nodes[F.pc] && nodes[F.pc].classList.add("f");
    } else if (F.zone === "psheet") {
      const rows = $$("#psRows .psrow");
      rows[F.ps] && rows[F.ps].classList.add("f");
    }
  }

  /* ======================= 顶栏 / 分区 ======================= */
  function setTab(t) {
    currentTab = t;
    navEls.forEach((el) => el.classList.toggle("on", el.dataset.tab === t));
    buildRails(t);
  }
  navEls.forEach((el, i) => el.addEventListener("click", () => { F.zone = "nav"; F.nav = i; paint(); setTab(el.dataset.tab); }));

  /* ======================= 详情 ======================= */
  const detail = $("#detail");
  let detailItem = null;
  let detailFrom = "rail";

  function openDetail(it) {
    if (!it) return;
    detailFrom = F.zone === "detail" || F.zone === "deps" ? detailFrom : F.zone;
    detailItem = it;
    $("#dTitle").textContent = it.title;
    $("#dArt").style.setProperty("--a1", it.colors[0]);
    $("#dArt").style.setProperty("--a2", it.colors[1]);
    $("#dArt").style.setProperty("--a3", it.colors[0]);
    $("#dMeta").innerHTML = `<span class="badge">${it.tag || "HD"}</span><span>${it.year}</span><span>·</span>
      <span>${it.kind === "series" ? it.eps + " 集" : Math.round(it.dur / 60) + " 分钟"}</span>`;
    $("#dDesc").textContent = it.desc || "";

    const eps = it.kind === "series" ? CATALOG.episodeTpl.slice(0, it.eps) : [];
    $("#dEpsWrap").style.display = eps.length ? "" : "none";
    $("#dEps").innerHTML = eps.map((e) => `<div class="ep" data-ep="${e.no}">
        <div class="no">${e.no}</div>
        <div class="thumb" style="--b1:${it.colors[0]};--b2:${it.colors[1]}"></div>
        <div class="einfo"><div class="ename">${e.name}</div><div class="edesc">${e.desc}</div></div>
        <div class="edur">${Math.round(e.dur / 60)} 分钟</div>
      </div>`).join("");

    $("#dEps").querySelectorAll(".ep").forEach((el, i) =>
      el.addEventListener("click", () => { F.zone = "deps"; F.dep = i; paint(); playItem(it, eps[i]); }));

    detail.classList.add("on");
    F.zone = "detail"; F.det = 0;
    $("#dWrap").scrollTop = 0;
    paint();
  }

  function closeDetail() {
    detail.classList.remove("on");
    F.zone = (detailFrom === "rail" && !railRows.length) ? "nav" : detailFrom;
    paint();
  }

  dbtns.forEach((b, i) => b.addEventListener("click", () => {
    F.zone = "detail"; F.det = i; paint();
    if (b.dataset.d === "play") playItem(detailItem, detailItem && detailItem.kind === "series" ? CATALOG.episodeTpl[0] : null);
    else toast("已加入待播");
  }));
  dClose.addEventListener("click", closeDetail);

  /* 从任何入口进播放：详情留着垫在下面，退出播放回到详情 */
  function playItem(it, ep) {
    if (!it) return;
    P.from = F.zone;
    openPlayer(it, ep);
  }

  /* Hero 两个按钮：播放 / 更多信息 */
  heroBtns.forEach((b, i) => b.addEventListener("click", () => {
    F.zone = "hero"; F.hero = i; paint();
    if (b.dataset.hero === "play") playItem(CATALOG.hero, CATALOG.episodeTpl[0]);
    else openDetail(CATALOG.items[0]);
  }));

  /* ======================= 播放器 ======================= */
  const player = $("#player");
  const P = {
    open: false, playing: true, t: 0, dur: 3120, item: null, ep: null,
    raf: 0, last: 0, hideTimer: 0, seekHold: 0, from: "rail"
  };
  const pNodes = () => $$("#pCtl .k");

  function openPlayer(it, ep) {
    P.item = it; P.ep = ep;
    P.t = PROG[it.id] || 0;
    if (P.t >= (it.dur || 3120) - 5) P.t = 0;
    P.dur = ep ? ep.dur : (it.dur || 3120);
    P.playing = true;
    $("#pTitle").textContent = it.title;
    $("#pSub").textContent = ep ? `第 ${ep.no} 集 · ${ep.name}` : "电影 · " + it.year;
    $("#psTitle").textContent = it.title;
    $("#psSub").textContent = ep ? `第 ${ep.no} 集 · ${ep.name} · ${Math.round(ep.dur / 60)} 分钟` : `电影 · ${Math.round(it.dur / 60)} 分钟`;
    $("#mockFrame").style.setProperty("--a1", it.colors[0]);
    $("#mockFrame").style.setProperty("--a2", it.colors[1]);
    $("#mockFrame").style.setProperty("--a3", it.colors[0]);

    player.classList.add("on");
    P.open = true;
    F.zone = "player"; F.pc = 0;
    paint();
    showCtl(true);
    tickStart();
  }

  function closePlayer() {
    player.classList.remove("on");
    P.open = false;
    cancelAnimationFrame(P.raf);
    clearTimeout(P.hideTimer);
    if (P.item) {
      PROG[P.item.id] = Math.round(P.t);
      saveProg(PROG);
      const src = CATALOG.items.find((x) => x.id === P.item.id);
      if (src) src.progress = Math.min(1, P.t / P.dur);
    }
    F.zone = P.from === "detail" || detail.classList.contains("on") ? "detail" : P.from;
    if (F.zone === "detail") F.det = 0; else if (F.zone === "deps") F.zone = "detail";
    if (F.zone === "nav" || F.zone === "hero") { /* 保持原位 */ }
    paint();
  }

  function tickStart() {
    P.last = performance.now();
    cancelAnimationFrame(P.raf);
    const step = (now) => {
      if (!P.open) return;
      const dt = Math.min(0.25, (now - P.last) / 1000);
      P.last = now;
      if (P.playing) {
        P.t += dt;
        if (P.t >= P.dur) { P.t = P.dur; P.playing = false; showCtl(true); }
      }
      paintTime();
      P.raf = requestAnimationFrame(step);
    };
    P.raf = requestAnimationFrame(step);
  }

  function paintTime() {
    const r = Math.max(0, Math.min(1, P.t / P.dur));
    $("#pCur").style.width = (r * 100).toFixed(2) + "%";
    $("#pBuf").style.width = Math.min(100, r * 100 + 6).toFixed(2) + "%";
    $("#pKnob").style.left = (r * 100).toFixed(2) + "%";
    $("#pElapsed").textContent = fmt(P.t);
    $("#pRemain").textContent = "-" + fmt(P.dur - P.t);
  }

  function showCtl(sticky) {
    $("#pTop").classList.remove("hide");
    $("#pBottom").classList.remove("hide");
    clearTimeout(P.hideTimer);
    if (P.playing && !sticky && !$("#psheet").classList.contains("on")) {
      P.hideTimer = setTimeout(() => {
        $("#pTop").classList.add("hide");
        $("#pBottom").classList.add("hide");
      }, 3200);
    }
    paintToggle();
  }

  function paintToggle() {
    $("#pToggleIcon").innerHTML = P.playing
      ? '<path d="M7 5h4v14H7zm6 0h4v14h-4z"/>'
      : '<path d="M8 5v14l11-7z"/>';
    $("#pToggleText").textContent = P.playing ? "暂停" : "播放";
    $("#pstate").classList.toggle("on", !P.playing);
  }

  function togglePlay() {
    P.playing = !P.playing;
    showCtl(true);
  }

  function seek(delta) {
    P.t = Math.max(0, Math.min(P.dur - 0.4, P.t + delta));
    paintTime();
    flashSkip(delta);
    showScrub();
    showCtl();
  }

  /* 快进/快退时把进度条临时加粗、亮出滑块与时间气泡（tvOS 的手感） */
  function showScrub() {
    const bar = $("#pbar"), b = $("#pBubble");
    bar.classList.add("scrub");
    b.textContent = fmt(P.t);
    b.style.left = ((P.t / P.dur) * 100).toFixed(2) + "%";
    b.classList.add("on");
    clearTimeout(P.seekHold);
    P.seekHold = setTimeout(() => { bar.classList.remove("scrub"); b.classList.remove("on"); }, 900);
  }

  let skipTimer = 0;
  function flashSkip(d) {
    const pill = $("#pskip");
    pill.querySelector("span").textContent = `${d > 0 ? "+" : "−"}${Math.abs(d)} 秒`;
    pill.classList.add("on");
    clearTimeout(skipTimer);
    skipTimer = setTimeout(() => pill.classList.remove("on"), 760);
  }

  /* 鼠标点进度条：按点击位置定位（调试模式用，遥控器走 ±10 秒） */
  function seekToX(clientX) {
    const rect = $("#pbar").getBoundingClientRect();
    const r = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
    P.t = r * P.dur;
    paintTime();
    showScrub();
    showCtl();
  }

  /* ======================= 播放器下拉信息层 ======================= */
  const psheet = $("#psheet");
  const psRows = [
    { id: "subs", icon: "M3 5h18a1 1 0 011 1v12a1 1 0 01-1 1H3a1 1 0 01-1-1V6a1 1 0 011-1zm2 9h7v2H5v-2z", label: "字幕", val: "中文（简体）" },
    { id: "audio", icon: "M4 9v6h4l5 4V5L8 9H4z", label: "音频", val: "国语 · 杜比全景声" },
    { id: "info", icon: "M12 2a10 10 0 100 20 10 10 0 000-20zm1 15h-2v-6h2v6zm0-8h-2V7h2v2z", label: "信息", val: "4K · 杜比视界 · 25fps" }
  ];
  $("#psRows").innerHTML = psRows.map((r) => `<div class="psrow" data-ps="${r.id}">
      <div class="l"><svg viewBox="0 0 24 24"><path d="${r.icon}"/></svg>${r.label}</div>
      <div class="v">${r.val}</div>
    </div>`).join("");
  $$("#psRows .psrow").forEach((el, i) => el.addEventListener("click", () => { F.zone = "psheet"; F.ps = i; paint(); }));

  function openSheet() {
    psheet.classList.add("on");
    $("#pTop").classList.add("hide");
    $("#pBottom").classList.add("hide");
    F.zone = "psheet"; F.ps = 0;
    clearTimeout(P.hideTimer);
    paint();
  }
  function closeSheet() {
    psheet.classList.remove("on");
    F.zone = "player"; F.pc = 0;
    paint();
    showCtl(true);
  }

  /* 控件动作：键盘 OK 与鼠标点击共用 */
  function activateControl(act) {
    if (act === "toggle") togglePlay();
    else if (act === "back10") seek(-10);
    else if (act === "fwd10") seek(10);
    else if (act === "subs" || act === "audio") { openSheet(); F.ps = act === "subs" ? 0 : 1; paint(); }
    else if (act === "pip") toast("画中画待接入");
    else if (act === "back") closePlayer();
  }

  /* 鼠标也能点（调试模式用，正常遥控器走键盘） */
  $$("#pCtl .k").forEach((el, i) => el.addEventListener("click", () => {
    F.zone = "player"; F.pc = i; paint(); activateControl(el.dataset.p);
  }));
  $(".p-top .back").addEventListener("click", closePlayer);
  $("#pbar").addEventListener("click", (e) => seekToX(e.clientX));

  /* ======================= 按键 ======================= */
  function pressUp() {
    if (!P.open) {
      if (F.zone === "rail") { F.zone = "hero"; paint(); return; }
      if (F.zone === "hero") { F.zone = "nav"; paint(); return; }
      if (F.zone === "deps") { F.zone = "detail"; paint(); return; }
      if (F.zone === "detail") { $("#dWrap").scrollTo({ top: 0, behavior: "smooth" }); return; }
      return;
    }
    if (F.zone === "player") { openSheet(); return; }
  }

  function pressDown() {
    if (!P.open) {
      if (F.zone === "nav") { F.zone = "hero"; paint(); return; }
      if (F.zone === "hero") { if (railRows.length) { F.zone = "rail"; F.row = 0; F.col = Math.min(F.col, railRows[0].nodes.length - 1); paint(); } return; }
      if (F.zone === "rail") {
        if (F.row < railRows.length - 1) { F.row++; F.col = Math.min(F.col, railRows[F.row].nodes.length - 1); paint(); }
        return;
      }
      if (F.zone === "detail") {
        const eps = $$("#dEps .ep");
        if (eps.length) { F.zone = "deps"; F.dep = 0; paint(); }
        return;
      }
      return;
    }
    if (F.zone === "psheet") { closeSheet(); return; }
    if (F.zone === "player") { showCtl(); return; }
  }

  function pressLeft() {
    if (!P.open) {
      if (F.zone === "nav") { if (F.nav > 0) { F.nav--; paint(); } return; }
      if (F.zone === "hero") { if (F.hero > 0) { F.hero--; paint(); } return; }
      if (F.zone === "rail") { if (F.col > 0) { F.col--; paint(); } return; }
      if (F.zone === "detail") { if (F.det > 0) { F.det--; paint(); } return; }
      if (F.zone === "deps") { if (F.dep > 0) { F.dep--; paint(); } return; }
      return;
    }
    if (F.zone === "player") {
      if (F.pc > 0) { F.pc--; showCtl(); paint(); }
      else seek(-10);
      return;
    }
    if (F.zone === "psheet") { /* 单列，无横向 */ }
  }

  function pressRight() {
    if (!P.open) {
      if (F.zone === "nav") { if (F.nav < navEls.length - 1) { F.nav++; paint(); } return; }
      if (F.zone === "hero") { if (F.hero < heroBtns.length - 1) { F.hero++; paint(); } return; }
      if (F.zone === "rail") {
        const row = railRows[F.row];
        if (row && F.col < row.nodes.length - 1) { F.col++; paint(); }
        return;
      }
      if (F.zone === "detail") { if (F.det < dbtns.length - 1) { F.det++; paint(); } return; }
      if (F.zone === "deps") {
        const eps = $$("#dEps .ep");
        if (F.dep < eps.length - 1) { F.dep++; paint(); }
        return;
      }
      return;
    }
    if (F.zone === "player") {
      if (F.pc < pNodes().length - 1) { F.pc++; showCtl(); paint(); }
      else seek(10);
      return;
    }
    if (F.zone === "psheet") { closeSheet(); return; }
  }

  function pressOk() {
    if (!P.open) {
      if (F.zone === "nav") {
        setTab(navEls[F.nav].dataset.tab);
        F.zone = railRows.length ? "rail" : "nav";
        if (railRows.length) { F.row = 0; F.col = 0; }
        paint();
        return;
      }
      if (F.zone === "hero") {
        if (F.hero === 0) playItem(CATALOG.hero, CATALOG.episodeTpl[0]);
        else openDetail(CATALOG.hero);
        return;
      }
      if (F.zone === "rail") {
        const row = railRows[F.row];
        if (row) openDetail(row.items[F.col]);
        return;
      }
      if (F.zone === "detail") { dbtns[F.det].click(); return; }
      if (F.zone === "deps") {
        const ep = CATALOG.episodeTpl[F.dep];
        playItem(detailItem, ep);
        return;
      }
      return;
    }
    if (F.zone === "player") {
      const el = pNodes()[F.pc];
      if (el) activateControl(el.dataset.p);
      return;
    }
    if (F.zone === "psheet") {
      const r = psRows[F.ps];
      if (r.id === "info") toast("播放信息面板待接入");
      else toast(r.label + "：切换待接入");
      return;
    }
  }

  function pressBack() {
    if (P.open) {
      if (F.zone === "psheet") { closeSheet(); return; }
      closePlayer();
      return;
    }
    if (F.zone === "detail" || F.zone === "deps") { closeDetail(); return; }
    if (F.zone === "rail") { F.zone = "nav"; paint(); return; }
    if (F.zone === "hero") { F.zone = "nav"; paint(); return; }
    if (F.zone === "nav") { try { history.back(); } catch (e) {} }
  }

  /* 方向键节流：遥控器长按连发时不至于一路窜过去（播放器里允许连发） */
  let lastDirAt = 0, lastDir = "", lastZone = "";
  function guard(dir, fn) {
    return function () {
      const now = Date.now();
      const busy = P.open && F.zone === "player" && F.pc !== 0;
      if (!busy && dir === lastDir && lastZone === F.zone && now - lastDirAt < 60) { lastDirAt = now; return; }
      lastDir = dir; lastZone = F.zone; lastDirAt = now;
      showCtl();
      fn();
    };
  }

  if (window.TVKey) {
    TVKey.on("up", guard("up", pressUp));
    TVKey.on("down", guard("down", pressDown));
    TVKey.on("left", guard("left", pressLeft));
    TVKey.on("right", guard("right", pressRight));
    TVKey.on("ok", pressOk);
    TVKey.on("back", pressBack);
    TVKey.on("playpause", () => { if (P.open) togglePlay(); });
  }
  document.addEventListener("keydown", (e) => {
    if (window.TVKey) return;
    const m = { ArrowUp: pressUp, ArrowDown: pressDown, ArrowLeft: pressLeft, ArrowRight: pressRight, Enter: pressOk, Escape: pressBack, Backspace: pressBack };
    if (m[e.key]) { e.preventDefault(); m[e.key](); }
  });

  /* ======================= 提示条 ======================= */
  let toastTimer = 0;
  function toast(msg) {
    let el = $("#toast");
    if (!el) {
      el = document.createElement("div");
      el.id = "toast";
      document.body.appendChild(el);
    }
    el.textContent = msg;
    el.classList.add("on");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove("on"), 2000);
  }

  /* ======================= 对外接口（接后端时用） ======================= */
  window.ATV = {
    /** 打开播放器。opt = {id,title,subtitle,duration,src}；有 src 就切到真视频 */
    play(opt) {
      opt = opt || {};
      const it = { id: opt.id || "custom", title: opt.title || "未命名", year: opt.year || 2026,
        colors: opt.colors || ["#0a2b34", "#175d63"], dur: opt.duration || 3120 };
      openPlayer(it, null);
      if (opt.src) {
        const v = $("#pv");
        $("#mock").style.display = "none";
        v.hidden = false;
        v.src = opt.src;
        v.play().catch(() => {});
        P.playing = !v.paused;
        paintToggle();
      }
      if (opt.subtitle) $("#pSub").textContent = opt.subtitle;
      return true;
    },
    close: closePlayer,
    state: () => ({ open: P.open, playing: P.playing, t: P.t, dur: P.dur, zone: F.zone })
  };

  /* ======================= 启动 ======================= */
  function boot() {
    buildRails("watch");
    F.zone = "nav"; F.nav = 0;
    paint();
    setTimeout(() => {
      const sp = $("#splash");
      sp.classList.add("out");
      setTimeout(() => sp.remove(), 500);
    }, 620);

    /* 调试入口：?player=1 直接进播放器，?detail=1 直接开详情，?focus=rail:1:2 定点（截图/自测用） */
    const q = new URLSearchParams(location.search);
    if (q.get("player")) setTimeout(() => playItem(CATALOG.hero, CATALOG.episodeTpl[0]), 900);
    if (q.get("detail")) setTimeout(() => openDetail(CATALOG.items[0]), 900);
    const fz = (q.get("focus") || "").split(":");
    if (fz.length === 3) setTimeout(() => {
      F.zone = fz[0]; F.row = +fz[1]; F.col = +fz[2];
      if (F.zone === "rail") F.nav = 0;
      paint();
    }, 300);
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot);
  else boot();
})();
