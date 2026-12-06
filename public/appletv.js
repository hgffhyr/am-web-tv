/* =========================================================================
   Apple TV 应用 · 交互层
   - 数据：GET /json/appletv/home（站内主题：豆瓣 Top100 电影 + 站长推荐剧集）
   - 详情：GET /json/appletv/detail?id=<vid>（主题卡片直接带 vid，含真实剧集与 m3u8 直链）
   - 播放：hls.js 播放 /json/appletv/hls（服务端回源转发，解决站点无 CORS）
   - 焦点：分区模型（nav / hero / rail / detail / deps / player / psheet），
     与其它全屏页同一套做法，不另造框架
   ========================================================================= */
(function () {
  "use strict";

  /* 电视应用不做浏览器式滚动恢复：每次进来都从主视觉第一屏开始 */
  try { history.scrollRestoration = "manual"; } catch (e) {}

  const $ = (s) => document.querySelector(s);
  const $$ = (s) => Array.from(document.querySelectorAll(s));

  /* ======================= 数据 ======================= */
  const CATALOG = { items: [] };       // 真实目录（只存对象引用，按 id 复用）
  const ITEMS = {};                    // id -> item
  const DETAILS = {};                  // id -> /json/appletv/detail 的 data
  const HOME = { watch: [] };
  let HEROES = [];
  const PALETTE = [
    ["#0a2b34", "#175d63"], ["#1d2f1a", "#4f6b32"], ["#131a3c", "#3a2a6b"],
    ["#2b1a12", "#6b3a1e"], ["#0e2233", "#2b5c78"], ["#2a0f14", "#6b1f2a"],
    ["#122029", "#3d5a66"], ["#25300f", "#5c6b23"], ["#241a33", "#52376b"]
  ];
  const colorsOf = (id) => PALETTE[String(id).split("").reduce((a, c) => a + c.charCodeAt(0), 0) % PALETTE.length];

  function toItem(raw) {
    if (!raw || !raw.id) return null;
    if (ITEMS[raw.id]) {
      const it = ITEMS[raw.id];
      Object.keys(raw).forEach((k) => {
        const v = raw[k];
        if (v !== undefined && v !== null && v !== "") it[k] = v;
      });
      return it;
    }
    const it = {
      id: String(raw.id), title: raw.title || "未命名",
      kind: raw.kind === "series" ? "series" : "movie",
      year: raw.year || 0, poster: raw.poster || "", tag: raw.tag || "",
      sub: raw.sub || "", desc: raw.desc || raw.sub || "",
      provider: raw.provider || "",
      score: Number(raw.score) || 0, area: raw.area || "",
      colors: colorsOf(raw.id), eps: 0, dur: 0, progress: 0
    };
    ITEMS[it.id] = it;
    CATALOG.items.push(it);
    return it;
  }

  const LS_PROG = "atv.progress";
  const LS_LIST = "atv.watchlist";
  const LS_EP = "atv.episode";
  const LS_RESUME = "atv.resume";
  const loadProg = () => { try { return JSON.parse(localStorage.getItem(LS_PROG)) || {}; } catch (e) { return {}; } };
  const saveProg = (o) => { try { localStorage.setItem(LS_PROG, JSON.stringify(o)); } catch (e) {} };
  const PROG = loadProg();
  const loadResume = () => {
    try { const o = JSON.parse(localStorage.getItem(LS_RESUME)) || {}; return o && typeof o === "object" ? o : {}; } catch (e) { return {}; }
  };
  const saveResume = (o) => { try { localStorage.setItem(LS_RESUME, JSON.stringify(o)); } catch (e) {} };
  const RESUME = loadResume();      // { id: { p, dur, eps, no, t } }，首页「继续观看」不再依赖详情里的时长

  /* 剧集按「集」记：{ [itemId]: { no, t } }；电影仍只用 atv.progress */
  const loadEp = () => {
    try { const o = JSON.parse(localStorage.getItem(LS_EP)) || {}; return o && typeof o === "object" ? o : {}; } catch (e) { return {}; }
  };
  const saveEp = (o) => { try { localStorage.setItem(LS_EP, JSON.stringify(o)); } catch (e) {} };
  const EP = loadEp();
  const epDur = (it, no) => {
    const d = it && DETAILS[it.id];
    const e = d && d.eps.find((x) => x.no === no);
    return (e && e.dur) || (it && it.dur) || 3000;
  };

  /* 整片进度：第 no 集看过的比例摊到总集数上 */
  function overall(it) {
    const eps = (DETAILS[it.id] && DETAILS[it.id].eps.length) || it.eps || 1;
    if (it.kind !== "series") return Math.max(0, Math.min(1, (PROG[it.id] || 0) / (it.dur || 1)));
    const s = EP[it.id];
    if (!s) return 0;
    return Math.max(0, Math.min(1, ((s.no - 1) + Math.min(1, s.t / epDur(it, s.no))) / eps));
  }

  /* 待播（资料库）：只存 id，顺序按加入先后 */
  const loadList = () => {
    try {
      const a = JSON.parse(localStorage.getItem(LS_LIST));
      return Array.isArray(a) ? a.filter((id) => typeof id === "string") : [];
    } catch (e) { return []; }
  };
  const LIST = loadList();
  const saveList = () => { try { localStorage.setItem(LS_LIST, JSON.stringify(LIST)); } catch (e) {} };

  /* 用 localStorage 覆盖一次进度，让「继续观看」是真的接着上次 */
  function applyProgress() {
    CATALOG.items.forEach((it) => {
      const r = RESUME[it.id];
      if (r) {
        if (!it.dur && r.dur) it.dur = r.dur;
        if (!it.eps && r.eps) it.eps = r.eps;
        it.progress = Math.max(0, Math.min(1, Number(r.p) || 0));
        return;
      }
      if (it.kind === "series" && EP[it.id]) it.progress = overall(it);
      else if (PROG[it.id] != null && it.dur) it.progress = Math.max(0, Math.min(1, PROG[it.id] / it.dur));
    });
  }

  /* 搜索出来的片不在首页目录里：下次启动必须靠 RESUME 里的快照把它补回
     CATALOG，否则「继续观看」只会在当次会话里存在，刷新就消失。 */
  function resumeMeta(it) {
    return {
      id: String(it.id || ""), title: it.title || "", kind: it.kind || "movie",
      year: it.year || 0, poster: it.poster || "", tag: it.tag || "",
      sub: it.sub || "", desc: it.desc || "", provider: it.provider || "",
      score: Number(it.score) || 0, area: it.area || "", colors: it.colors || [],
      dur: Number(it.dur) || 0, eps: Number(it.eps) || 0
    };
  }
  function hydrateResumeMeta() {
    Object.keys(RESUME).forEach((id) => {
      if (ITEMS[id]) return;
      const m = RESUME[id] && RESUME[id].m;
      if (m && m.title) toItem(m);
    });
  }
  async function hydrateResumeRemote() {
    const unknown = Object.keys(RESUME)
      .filter((id) => /^\d+$/.test(id) && !ITEMS[id])
      .sort((a, b) => (Number(RESUME[b].u) || 0) - (Number(RESUME[a].u) || 0))
      .slice(0, 12);
    await Promise.all(unknown.map(async (id) => {
      try {
        const r = await fetch("/json/appletv/detail?id=" + encodeURIComponent(id), { cache: "no-store" });
        const j = await r.json();
        const d = j && j.ok && j.data;
        if (!d) return;
        const eps = Array.isArray(d.eps) ? d.eps : [];
        const it = toItem({
          id: String(d.id || id), title: d.title || "未命名",
          kind: (Number(d.total) > 1 || eps.length > 1) ? "series" : "movie",
          year: d.year || 0, poster: d.poster || "", tag: d.remark || "",
          sub: d.remark || "", desc: d.desc || "", provider: "resume",
          score: Number(d.score) || 0, area: d.area || ""
        });
        if (!it) return;
        it.eps = Number(d.total) || eps.length || 1;
        if (!it.dur && eps[0] && eps[0].dur) it.dur = eps[0].dur;
        DETAILS[id] = d;
        if (RESUME[id] && !RESUME[id].m) {
          RESUME[id].m = resumeMeta(it);
          saveResume(RESUME);
        }
      } catch (e) {}
    }));
  }
  async function hydrateResume() {
    hydrateResumeMeta();
    await hydrateResumeRemote();
  }

  /* 主视觉轮播：tvOS 顶部会轮流播几部重点片 */
  let heroIndex = 0;
  let heroTimer = 0;

  const fmt = (s) => {
    s = Math.max(0, Math.round(s));
    const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), ss = s % 60;
    return (h ? h + ":" + String(m).padStart(2, "0") : m) + ":" + String(ss).padStart(2, "0");
  };

  /* ======================= 渲染 ======================= */
  const railsEl = $("#rails");
  const railRows = [];      // [{items:[...], nodes:[el...]}]

  function cardHTML(it, wide, plain) {
    const p = Math.max(0, Math.min(1, it.progress || 0));
    const started = !plain && p > 0 && p < .98;
    let sub = "";
    if (wide) {
      const s = it.kind === "series" ? EP[it.id] : null;
      const total = s ? epDur(it, s.no) : (it.dur || 6000);
      const remain = s
        ? Math.max(1, Math.round((total - s.t) / 60))
        : Math.max(1, Math.round((total * (1 - p)) / 60));
      const tail = started
        ? "还剩 " + remain + " 分钟"
        : (it.kind === "series" ? (it.eps || "多") + " 集" : Math.round(total / 60) + " 分钟");
      sub = (!plain && it.kind === "series") ? `第 ${s ? s.no : 1} 集 · ` + tail : tail;
    }
    return `<div class="card ${wide ? "wide" : "poster"}" data-id="${it.id}" tabindex="-1">
      <div class="art" style="--b1:${it.colors[0]};--b2:${it.colors[1]}">
        ${it.poster ? `<img src="${it.poster}" alt="" loading="lazy">` : ""}
      </div>
      <div class="ttl">${esc(it.title)}</div>
      ${wide ? `<div class="sub">${sub}</div>` : ""}
      ${it.tag ? `<div class="tag">${it.tag}</div>` : ""}
      ${it.provider === "topic" && it.score ? `<div class="rating">★ ${Number(it.score).toFixed(1)}</div>` : ""}
      ${started && wide ? `<div class="prog"><i style="width:${(p * 100).toFixed(1)}%"></i></div>` : ""}
    </div>`;
  }

  const searchState = { q: "", items: [], timer: 0, seq: 0, loading: false, submitted: "", animatedQuery: "" };
  let searchRows = [];   // 搜索结果按视觉行分组，供方向键走位

  /* 首页货架只显示内容类型；旧缓存里的「豆瓣高分电影 / 豆瓣热门剧集」也收敛成两个字 */
  function railTitle(t) {
    const s = String(t || "");
    if (/^豆瓣.*电影$/.test(s)) return "电影";
    if (/^豆瓣.*剧集$/.test(s)) return "剧集";
    return s;
  }

  function buildRails(tab) {
    const all = CATALOG.items;
    /* 继续观看按最近一次退出播放器的时间倒序；旧数据没有 u 时保持目录顺序 */
    const watchedAt = (it) => {
      const r = RESUME[it.id];
      return r && Number(r.u) || 0;
    };
    const watching = all
      .filter((i) => i.progress > 0 && i.progress < .98)
      .sort((a, b) => watchedAt(b) - watchedAt(a));
    const listItems = LIST.map((id) => ITEMS[id]).filter(Boolean);
    const homeRows = HOME.watch || [];

    railRows.length = 0;
    searchRows = [];
    railsEl.innerHTML = "";

    if (tab === "search") { buildSearch(); return; }
    if (tab === "library") railsEl.insertAdjacentHTML("beforeend", `<h1 class="pageh">资料库</h1>`);

    let rows;
    if (tab === "library") {
      rows = [
        { title: "继续观看", items: watching, wide: true },
        { title: "我的待播", items: listItems, wide: true, plain: true }
      ];
    } else {
      const expanded = [];
      homeRows.forEach((r) => {
        const items = r.items || [];
        /* 电影/剧集每个分类只保留一排；超出的片目继续横向滚动，不再拆上下两排 */
        if (!items.length) return;
        expanded.push({ title: railTitle(r.title), items, wide: false });
      });
      rows = expanded;
      if (tab === "watch" && watching.length) rows.unshift({ title: "继续观看", items: watching.slice(0, 8), wide: true });
      if (!rows.length) rows = [{ title: "片源加载失败", items: [] }];
    }

    rows.forEach((r) => {
      const sec = document.createElement("section");
      sec.className = "rail" + (r.cont ? " cont" : "");
      if (!r.items.length) {
        const tip = tab === "library" ? "还没有加入待播 · 打开详情页点「加入待播」" : "暂无内容";
        sec.innerHTML = `<h2>${r.title}</h2><div class="railempty">${tip}</div>`;
        railsEl.appendChild(sec);
        return;
      }
      /* 每条有标题的货架右上角放一对 Music 同款左右胶囊；
         只滚当前 .row，不移动焦点和整页。 */
      const nav = `<div class="rail-nav" hidden>
        <button class="navCap" data-dir="-1" tabindex="-1" aria-label="向左滚动">
          <svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M15 4 7 12l8 8" stroke="currentColor" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round"/></svg>
        </button>
        <button class="navCap" data-dir="1" tabindex="-1" aria-label="向右滚动">
          <svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M9 4l8 8-8 8" stroke="currentColor" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round"/></svg>
        </button>
      </div>`;
      const head = r.title ? `<div class="rail-head"><h2>${r.title}</h2>${nav}</div>` : "";
      sec.innerHTML = `${head}<div class="row">${r.items.map((it) => cardHTML(it, r.wide, r.plain)).join("")}</div>`;
      railsEl.appendChild(sec);
      railRows.push({ items: r.items, nodes: Array.from(sec.querySelectorAll(".card")) });
    });

    /* 量一次真实 scrollWidth：首屏 12 张卡片是否超出视口决定胶囊显隐 */
    requestAnimationFrame(syncAllRailNavs);

    railRows.forEach((row, ri) => row.nodes.forEach((el, ci) => {
      el.addEventListener("click", () => { F.zone = "rail"; F.row = ri; F.col = ci; paint(); openDetail(row.items[ci]); });
    }));

    /* 新分区/新数据从最左一张开始，别沿用上一次的横向滚动位置 */
    railsEl.querySelectorAll(".row").forEach((r) => { r.scrollLeft = 0; });
    requestAnimationFrame(syncAllRailNavs);
  }

  /* 货架左右胶囊：原生横向滚动，步进 80% 视口；首尾按钮 disabled */
  function railScrollMax(row) {
    return Math.max(0, row.scrollWidth - row.clientWidth);
  }
  function syncRailNav(row) {
    const rail = row && row.closest ? row.closest(".rail") : null;
    const nav = rail && rail.querySelector(".rail-nav");
    if (!nav) return;
    const max = railScrollMax(row);
    nav.hidden = max <= 2;
    if (nav.hidden) return;
    const prev = nav.querySelector('[data-dir="-1"]');
    const next = nav.querySelector('[data-dir="1"]');
    if (prev) prev.disabled = row.scrollLeft <= 1;
    if (next) next.disabled = row.scrollLeft >= max - 1;
  }
  function syncAllRailNavs() {
    railsEl.querySelectorAll(".row").forEach(syncRailNav);
  }
  function scrollRailBy(row, dir) {
    const max = railScrollMax(row);
    if (max <= 0) return;
    const step = Math.max(320, Math.round(row.clientWidth * 0.8));
    const target = Math.max(0, Math.min(max, row.scrollLeft + dir * step));
    row.scrollTo({ left: target, behavior: "smooth" });
    syncRailNav(row);
  }
  railsEl.addEventListener("mousedown", (e) => {
    /* 胶囊只负责滚动，不抢卡片焦点；否则点完再按 Enter 会误触按钮 */
    if (e.target.closest && e.target.closest(".rail-nav .navCap")) e.preventDefault();
  });
  railsEl.addEventListener("click", (e) => {
    const btn = e.target.closest && e.target.closest(".rail-nav .navCap");
    if (!btn) return;
    const rail = btn.closest(".rail");
    const row = rail && rail.querySelector(".row");
    if (!row) return;
    e.preventDefault();
    e.stopPropagation();
    scrollRailBy(row, btn.dataset.dir === "-1" ? -1 : 1);
  });
  railsEl.addEventListener("scroll", (e) => {
    const row = e.target;
    if (row && row.classList && row.classList.contains("row")) syncRailNav(row);
  }, true);
  window.addEventListener("resize", syncAllRailNavs);

  /* --------- 搜索：输入阶段只记关键词，按确定后才请求；避免逐字搜出脏结果 --------- */
  function esc(s) { return String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c])); }

  function buildSearch() {
    railsEl.innerHTML = `<div class="searchwrap">
        <div class="searchbar${F.zone === "search" ? " f" : ""}" id="sBar">
          <svg viewBox="0 0 24 24"><path d="M10.5 4a6.5 6.5 0 114.1 11.6l4.4 4.4-1.4 1.4-4.4-4.4A6.5 6.5 0 0110.5 4zm0 2a4.5 4.5 0 100 9 4.5 4.5 0 000-9z"/></svg>
          <input id="sInput" type="text" autocomplete="off" spellcheck="false" placeholder="搜索剧名、类型或简介" value="${esc(searchState.q)}">
        </div>
        <div class="searchhint" id="sHint"></div>
      </div>
      <div class="sgrid" id="sGrid"></div>`;

    const input = $("#sInput");
    input.addEventListener("input", () => { searchState.q = input.value; searchDraft(); });
    input.addEventListener("focus", () => { $("#sBar") && $("#sBar").classList.add("f"); });
    input.addEventListener("blur", () => { $("#sBar") && $("#sBar").classList.remove("f"); });
    searchDraft();
  }

  /* 输入中：不请求接口，也不拿旧结果冒充；只显示“等待确定”的空态 */
  function searchDraft() {
    const q = searchState.q.trim();
    searchState.animatedQuery = "";
    const sgrid = $("#sGrid");
    if (sgrid) sgrid.dataset.sig = "";
    clearTimeout(searchState.timer);
    searchState.seq++;
    searchState.loading = false;
    searchState.submitted = "";
    searchState.items = [];
    searchRows = [];

    if (!q) {
      const grid = $("#sGrid");
      if (grid) grid.innerHTML = `<div class="nores">搜索电影和剧集</div>`;
      const hint = $("#sHint");
      if (hint) hint.textContent = "输入关键词后按「确定」搜索";
      paint();
      return;
    }

    const grid = $("#sGrid");
    if (grid) grid.innerHTML = `<div class="nores">输入完成后按「确定」搜索</div>`;
    const hint = $("#sHint");
    if (hint) hint.textContent = `「${q}」· 输入完成后按「确定」搜索`;
    paint();
  }

  /* 按确定：本地先给结果，再做一次全站搜索；最终把两边结果合并去重 */
  function submitSearch() {
    const all = CATALOG.items;
    const q = searchState.q.trim();
    if (!q) { toast("请输入关键词"); return; }
    if (searchState.loading && searchState.submitted === q) return;

    clearTimeout(searchState.timer);
    searchState.submitted = q;
    const local = all.filter((i) =>
      i.title.indexOf(q) >= 0 || (i.desc || "").indexOf(q) >= 0 ||
      (q === "剧集" && i.kind === "series") || (q === "电影" && i.kind === "movie") ||
      String(i.year) === q);

    /* 「剧集 / 电影 / 年份」是本地类型筛选，不走站内关键词搜索 */
    if (q === "剧集" || q === "电影" || /^\d{4}$/.test(q)) {
      searchState.seq++;
      paintSearch(local, q, false);
      return;
    }

    const seq = ++searchState.seq;
    paintSearch(local, q, true);
    (async () => {
      try {
        const r = await fetch("/json/appletv/search?q=" + encodeURIComponent(q));
        const j = await r.json();
        if (seq !== searchState.seq) return;
        if (!j || !j.ok) throw new Error((j && j.error) || "搜索失败");
        const remote = ((j.data && j.data.items) || []).map(toItem).filter(Boolean);
        const merged = [];
        const seen = new Set();
        local.concat(remote).forEach((it) => {
          const k = it.id || it.title;
          if (seen.has(k)) return;
          seen.add(k);
          merged.push(it);
        });
        paintSearch(merged, q, false);
      } catch (e) {
        if (seq !== searchState.seq) return;
        paintSearch(local, q, false, true);
      }
    })();
  }

  function animateSearchResults(grid, q) {
    if (searchState.animatedQuery === q) return;
    const cards = Array.from(grid.querySelectorAll(".card"));
    if (!cards.length) return;
    searchState.animatedQuery = q;
    cards.forEach((el) => el.classList.remove("search-in"));
    void grid.offsetWidth;
    cards.forEach((el, i) => {
      el.style.animationDelay = `${Math.min(i, 8) * 14}ms`;
      el.classList.add("search-in");
    });
  }

  function paintSearch(hit, q, loading, failed) {
    searchState.items = hit;
    searchState.loading = !!loading;
    searchRows = [];

    const grid = $("#sGrid");
    if (!grid) return;
    const sig = hit.length ? hit.map((it) => it.id || it.title).join("|") : (loading ? "empty-loading" : "empty-final");
    if (grid.dataset.sig !== sig) {
      grid.dataset.sig = sig;
      if (!hit.length) {
        grid.innerHTML = loading
          ? `<div class="nores">正在全站搜索「${esc(q)}」…</div>`
          : `<div class="nores">没有找到「${esc(q)}」，换个词试试</div>`;
      } else {
        grid.innerHTML = hit.map((it) => `<div class="card poster" data-id="${it.id}" tabindex="-1">
          <div class="art" style="--b1:${it.colors[0]};--b2:${it.colors[1]}">
            ${it.poster ? `<img src="${it.poster}" alt="" loading="lazy">` : ""}
          </div>
          <div class="ttl">${esc(it.title)}</div>
        </div>`).join("");
        /* 按 offsetTop 分行，供上下键按视觉行跳 */
        Array.from(grid.children).forEach((el, i) => {
          const r = searchRows.length - 1;
          if (r < 0 || Math.abs(el.offsetTop - searchRows[r][0].offsetTop) > 4) searchRows.push([el]);
          else searchRows[r].push(el);
          el.addEventListener("click", () => { F.zone = "sgrid"; F.row = searchRows.findIndex((row) => row.includes(el)); F.col = searchRows[F.row].indexOf(el); paint(); openDetail(hit[i]); });
        });
        /* 远端补结果时 sig 变了才重排，不打断同一批结果的入场动画 */
        searchState.animatedQuery = "";
        animateSearchResults(grid, q);
      }
    }

    const hint = $("#sHint");
    if (hint) {
      hint.textContent = !q ? "输入关键词后按「确定」搜索"
        : loading ? `「${q}」· 正在全站搜索…`
        : failed ? `「${q}」· 源站搜索失败，先显示本地 ${hit.length} 个`
        : `「${q}」· ${hit.length} 个结果`;
    }

    if (F.zone === "sgrid") {
      F.row = Math.min(F.row, Math.max(0, searchRows.length - 1));
      F.col = Math.min(F.col, Math.max(0, (searchRows[F.row] || []).length - 1));
    }
    paint();
  }

  function focusSearchInput() {
    const input = $("#sInput");
    if (!input) return;
    F.zone = "search"; paint();
    input.focus();
    const n = input.value.length; try { input.setSelectionRange(n, n); } catch (e) {}
  }


  /* ======================= 焦点 ======================= */
  const F = { zone: "nav", nav: 0, hero: 0, row: 0, col: 0, det: 0, dep: 0, pc: 0, ps: 0 };

  const navEls = $$("#tabs .tab, #navHome");
  const heroBtns = $$("[data-hero]");
  const dbtns = $$("[data-d]").filter((b) => b.dataset.d !== "close");
  const dClose = $('[data-d="close"]');

  let currentTab = "watch";

  function clearFocus() {
    $$(".tab.f,.navHome.f,.btn.f,.card.f,.ep.f,.k.f,.psrow.f,.optrow.f").forEach((e) => e.classList.remove("f"));
    $("#pbar").classList.remove("f");
  }

  /* 选中卡片/网格时只滚自己的滚动容器，禁止浏览器把外层 #app / #scroll
     一起横向滚走。尤其右侧倒数第 4 张开始，scrollIntoView(inline:center)
     会为了居中而拖动整个页面，导致顶栏和所有货架一起左移。 */
  function pinOuterX() {
    const app = $("#app");
    const sc = $("#scroll");
    if (app && app.scrollLeft) app.scrollLeft = 0;
    if (sc && sc.scrollLeft) sc.scrollLeft = 0;
  }

  function centerInScroller(el, horizontalScroller, verticalScroller) {
    if (!el) return;
    pinOuterX();
    const er = el.getBoundingClientRect();
    if (horizontalScroller) {
      const hr = horizontalScroller.getBoundingClientRect();
      const max = Math.max(0, horizontalScroller.scrollWidth - horizontalScroller.clientWidth);
      const center = (er.left - hr.left) + horizontalScroller.scrollLeft + er.width / 2;
      const left = Math.max(0, Math.min(max, center - hr.width / 2));
      horizontalScroller.scrollTo({ left, behavior: "smooth" });
    }
    if (verticalScroller) {
      const vr = verticalScroller.getBoundingClientRect();
      const top = verticalScroller.scrollTop + (er.top - vr.top) - (vr.height - er.height) / 2;
      const maxTop = Math.max(0, verticalScroller.scrollHeight - verticalScroller.clientHeight);
      verticalScroller.scrollTo({ top: Math.max(0, Math.min(maxTop, top)), behavior: "smooth" });
    }
    pinOuterX();
  }

  function paint() {
    clearFocus();
    if (F.zone === "nav") {
      navEls[F.nav].classList.add("f");
    } else if (F.zone === "hero") {
      heroBtns[F.hero].classList.add("f");
      /* 从货架一路往上回到主视觉时，页面必须跟着回到顶部，否则焦点落在屏幕外 */
      const sc = $("#scroll");
      if (sc && sc.scrollTop > 1) sc.scrollTo({ top: 0, behavior: "smooth" });
    } else if (F.zone === "rail") {
      const row = railRows[F.row];
      if (!row || !row.nodes.length) return;
      F.col = Math.min(F.col, row.nodes.length - 1);
      const el = row.nodes[F.col];
      el.classList.add("f");
      centerInScroller(el, el.closest(".row"), $("#scroll"));
    } else if (F.zone === "detail") {
      dbtns[F.det].classList.add("f");
    } else if (F.zone === "deps") {
      const eps = $$("#dEps .ep");
      if (eps[F.dep]) {
        eps[F.dep].classList.add("f");
        centerInScroller(eps[F.dep], null, $("#dWrap"));
      }
    } else if (F.zone === "player") {
      const nodes = pNodes();
      nodes[F.pc] && nodes[F.pc].classList.add("f");
    } else if (F.zone === "psheet") {
      const rows = $$("#psRows .psrow");
      rows[F.ps] && rows[F.ps].classList.add("f");
    } else if (F.zone === "popt") {
      const rows = $$("#pOptList .optrow");
      rows[F.opt] && rows[F.opt].classList.add("f");
    } else if (F.zone === "search") {
      const bar = $("#sBar");
      bar && bar.classList.add("f");
    } else if (F.zone === "sgrid") {
      const row = searchRows[F.row];
      if (!row) return;
      const el = row[F.col];
      if (!el) return;
      el.classList.add("f");
      centerInScroller(el, null, $("#scroll"));
    }
  }

  /* ======================= 顶栏 / 分区 ======================= */
  let tabSwitching = false;
  let tabExitHandler = null;
  let tabEnterHandler = null;

  function finishTabAnimation() {
    const sc = $("#scroll");
    if (!sc) return;
    sc.classList.remove("tab-exit", "tab-enter", "fwd", "back");
    if (tabExitHandler) { sc.removeEventListener("animationend", tabExitHandler); tabExitHandler = null; }
    if (tabEnterHandler) { sc.removeEventListener("animationend", tabEnterHandler); tabEnterHandler = null; }
    tabSwitching = false;
  }

  function setTab(t) {
    finishTabAnimation();
    const sc = $("#scroll");
    if (sc) {
      /* 分区切换回到顶部；临时关掉 scroll-behavior:smooth，避免新页从旧页底部慢慢滑上来 */
      const prevBehavior = sc.style.scrollBehavior;
      sc.style.scrollBehavior = "auto";
      sc.scrollTop = 0;
      sc.style.scrollBehavior = prevBehavior;
    }
    currentTab = t;
    navEls.forEach((el) => el.classList.toggle("on", el.dataset.tab === t));
    document.body.classList.toggle("naked", t === "search" || t === "library");
    buildRails(t);
    if (t === "search") focusSearchInput();
  }

  /* 鼠标点顶栏：旧内容先退、新内容再进，方向按 tab 顺序；单层淡出淡入，不叠两张长列表 */
  function switchTabAnimated(t) {
    if (t === currentTab) { setTab(t); return; }
    if (tabSwitching) return;
    const forward = tabIndexOf(t) >= tabIndexOf(currentTab);
    const dirClass = forward ? "fwd" : "back";
    const sc = $("#scroll");
    if (!sc) { setTab(t); return; }

    tabSwitching = true;
    navEls.forEach((el) => el.classList.toggle("on", el.dataset.tab === t));
    sc.classList.add("tab-exit", dirClass);
    tabExitHandler = (e) => {
      if (e.target !== sc || e.animationName !== "tabExit") return;
      sc.removeEventListener("animationend", tabExitHandler);
      tabExitHandler = null;
      setTab(t);
      tabSwitching = true;
      sc.classList.add("tab-enter", dirClass);
      tabEnterHandler = (e2) => {
        if (e2.target !== sc || e2.animationName !== "tabEnter") return;
        finishTabAnimation();
      };
      sc.addEventListener("animationend", tabEnterHandler);
    };
    sc.addEventListener("animationend", tabExitHandler);
  }

  navEls.forEach((el, i) => el.addEventListener("click", () => {
    if (el.id === "navHome") { exitAerial(); return; }
    if (tabSwitching) return;
    F.zone = "nav"; F.nav = i; paint();
    if (el.dataset.tab === currentTab) setTab(el.dataset.tab);
    else switchTabAnimated(el.dataset.tab);
  }));

  /* 顶栏随滚动变实：tvOS 里内容上滚后标题栏会给一层毛玻璃底 */
  const scrollEl = $("#scroll");
  scrollEl.addEventListener("scroll", () => {
    $("#nav").classList.toggle("solid", scrollEl.scrollTop > 24);
  }, { passive: true });

  /* ======================= 主视觉轮播 ======================= */
  const heroDotsEl = $("#heroDots");

  function renderDots() {
    heroDotsEl.innerHTML = HEROES.map((_, i) => `<i data-h="${i}"${i === 0 ? ' class="on"' : ""}></i>`).join("");
  }

  function setHero(i) {
    if (!HEROES.length) return;
    heroIndex = (i + HEROES.length) % HEROES.length;
    const it = HEROES[heroIndex];
    $("#heroTitle").textContent = it.title;
    $("#heroKey").textContent = it.title;
    $("#heroDesc").textContent = it.desc || it.sub || "";
    $("#heroKind").textContent = it.provider === "topic"
      ? (it.kind === "series" ? "剧集" : "电影")
      : (it.kind === "series" ? "NETFLIX 自制剧" : "NETFLIX 电影");
    $("#heroMeta").innerHTML = `<span class="badge">${it.tag || (it.kind === "series" ? "剧集" : "电影")}</span>${it.score ? `<span class="score">★ ${it.score}</span>` : ""}<span>${it.year || ""}</span><span>·</span><span>${it.provider === "topic" ? (it.kind === "series" ? "推荐 · " + (it.eps || "多") + " 集" : "推荐") : (it.kind === "series" ? "Netflix 原创 · " + (it.eps || "多") + " 集" : "Netflix 电影")}</span>`;
    const art = $("#heroArt");
    art.style.setProperty("--a1", it.colors[0]);
    art.style.setProperty("--a2", it.colors[1]);
    art.style.setProperty("--a3", it.colors[0]);
    art.style.setProperty("--img", it.poster ? `url("${it.poster}")` : "none");
    art.animate([{ opacity: .45 }, { opacity: 1 }], { duration: 620, easing: "cubic-bezier(.32,.72,0,1)" });
    $(".hero-btns").animate([{ opacity: .35 }, { opacity: 1 }], { duration: 320, easing: "cubic-bezier(.32,.72,0,1)" });
    Array.from(heroDotsEl.children).forEach((d, k) => d.classList.toggle("on", k === heroIndex));
  }

  function startHeroTimer() {
    clearInterval(heroTimer);
    heroTimer = setInterval(() => {
      if (P.open || detail.classList.contains("on")) return;   // 播放/详情开着时不换主视觉
      setHero(heroIndex + 1);
    }, 9000);
  }

  /* ======================= 详情 ======================= */
  const detail = $("#detail");
  let detailItem = null;
  let detailFrom = "rail";
  let detailFromId = "";

  async function loadDetailFor(it) {
    if (!it) return null;
    if (DETAILS[it.id]) return DETAILS[it.id];
    if (it._loading) return it._loading;
    it._loading = (async () => {
      const url = "/json/appletv/detail?id=" + encodeURIComponent(it.id);
      const r = await fetch(url, { cache: "no-store" });
      const j = await r.json();
      if (!j.ok || !j.data) throw new Error(j.error || "详情读取失败");
      const d = j.data;
      DETAILS[it.id] = d;
      it.desc = d.desc || it.desc || it.title;
      it.eps = (d.eps || []).length || (d.playable === false ? 0 : 1);
      it.dur = d.duration || it.dur || 0;
      it.detail = d;
      if (d.poster) it.poster = d.poster;
      applyProgress();
      return d;
    })();
    try { return await it._loading; } finally { it._loading = null; }
  }

  function paintDetail(it) {
    const d = DETAILS[it.id] || null;
    const noSource = !!(d && d.playable === false);
    const eps = d ? (it.kind === "series" ? d.eps : []) : [];
    $("#dTitle").textContent = it.title;
    $("#dArt").style.setProperty("--a1", it.colors[0]);
    $("#dArt").style.setProperty("--a2", it.colors[1]);
    $("#dArt").style.setProperty("--a3", it.colors[0]);
    $("#dArt").style.setProperty("--img", it.poster ? `url("${it.poster}")` : "none");
    const posterImg = $("#dPosterImg");
    const posterBox = $("#dPoster");
    if (posterImg) posterImg.src = it.poster || "";
    if (posterImg) posterImg.alt = it.title || "";
    if (posterBox) posterBox.style.display = it.poster ? "" : "none";
    const meta = [];
    meta.push(`<span class="badge">${(d && d.remark) || it.tag || (it.kind === "series" ? "剧集" : "电影")}</span>`);
    const sc = it.score || (d && d.score);
    if (sc) meta.push(`<span class="score">★ ${sc}</span>`);
    meta.push(`<span>${(d && d.year) || it.year || ""}</span>`);
    if (d && d.area) { meta.push(`<span>·</span><span>${d.area}</span>`); }
    meta.push(`<span>·</span><span>${it.kind === "series" ? (eps.length || it.eps || "多") + " 集" : (d && d.duration ? Math.round(d.duration / 60) + " 分钟" : "电影")}</span>`);
    $("#dMeta").innerHTML = meta.join("");
    $("#dDesc").textContent = (d && d.desc) || it.desc || "正在读取片源信息…";
    const pg = PROG[it.id] || 0;
    const sg = it.kind === "series" ? EP[it.id] : null;
    $("#dPlayText").textContent = noSource
      ? "暂无片源"
      : (it.kind === "series"
        ? (sg ? `继续播放 · 第 ${sg.no} 集` : "播放")
        : (pg > 0 && pg < (it.dur || 1) - 5 ? "继续播放" : "播放"));
    $("#dAddText").textContent = LIST.indexOf(it.id) >= 0 ? "已在待播" : "加入待播";

    $("#dEpsWrap").style.display = it.kind === "series" ? "" : "none";
    $("#dEpsTitle").textContent = it.kind === "series" ? `剧集 · ${eps.length || it.eps || ""}` : "剧集";
    const cur = EP[it.id];
    $("#dEps").innerHTML = eps.length ? eps.map((e) => {
      const isCur = cur && cur.no === e.no;
      const dur = e.dur || epDur(it, e.no);
      const pc = isCur ? Math.max(2, Math.min(100, (cur.t / dur) * 100)) : 0;
      return `<div class="ep${isCur ? " cur" : ""}" data-ep="${e.no}">
        <div class="no">${e.no}</div>
        <div class="thumb" style="--b1:${it.colors[0]};--b2:${it.colors[1]}">
          ${it.poster ? `<img src="${it.poster}" alt="" loading="lazy">` : ""}
          ${isCur ? `<div class="epbar"><i style="width:${pc.toFixed(1)}%"></i></div>` : ""}
        </div>
        <div class="einfo"><div class="ename">${esc(e.name)}</div><div class="edesc">${d.source ? esc(d.source) + " · 在线播放" : "在线播放"}</div></div>
        ${isCur ? `<div class="etag">观看中</div>` : ""}
        <div class="edur">${e.dur ? Math.round(e.dur / 60) + " 分钟" : ""}</div>
      </div>`;
    }).join("") : `<div class="railempty">${d ? "暂无片源" : "正在读取剧集…"}</div>`;

    $("#dEps").querySelectorAll(".ep").forEach((el, i) =>
      el.addEventListener("click", () => { F.zone = "deps"; F.dep = i; paint(); playItem(it, eps[i]); }));
  }

  function openDetail(it) {
    if (!it) return;
    detailFrom = F.zone === "detail" || F.zone === "deps" ? detailFrom : F.zone;
    const fromHero = F.zone === "hero";
    document.body.classList.toggle("detail-hero", fromHero);
    detailItem = it;
    detailFromId = String(it.id);
    paintDetail(it);
    /* 先落 hidden 起始位再开 .on，浏览器才会从右侧 100% 真正推入；
       普通卡片入口保留原来的 2.6% 轻推。 */
    detail.classList.remove("on");
    detail.classList.toggle("hero-slide", fromHero);
    void detail.offsetWidth;
    detail.classList.add("on");
    F.zone = "detail"; F.det = 0;
    $("#dWrap").scrollTop = 0;
    paint();
    if (!DETAILS[it.id]) {
      loadDetailFor(it).then(() => {
        if (detailItem && detailItem.id === it.id && detail.classList.contains("on")) paintDetail(it);
      }).catch((e) => { toast("片源信息读取失败"); });
    }
  }

  function closeDetail() {
    const keepId = detailFromId;
    document.body.classList.remove("detail-hero");
    detail.classList.remove("on");
    F.zone = (detailFrom === "rail" && !railRows.length) ? "nav" : detailFrom;

    /* 看完回来：进度变了，首页/资料库的「继续观看」要立即重排，不能等下次刷新。
       Hero「更多信息」退出必须回主视觉的同一颗按钮，不能被货架同片卡片抢走焦点。 */
    if (currentTab === "watch" || currentTab === "library") {
      buildRails(currentTab);
      if (detailFrom !== "hero") {
        const ri = railRows.findIndex((row) => row.items.some((x) => x.id === keepId));
        if (ri >= 0) {
          F.zone = "rail";
          F.row = ri;
          F.col = Math.max(0, railRows[ri].items.findIndex((x) => x.id === keepId));
        } else {
          F.zone = "nav"; F.nav = 0;
        }
      }
    }
    paint();
  }

  dbtns.forEach((b, i) => b.addEventListener("click", () => {
    F.zone = "detail"; F.det = i; paint();
    if (b.dataset.d === "play") playItem(detailItem, resumeEp(detailItem));
    else toggleList(detailItem);
  }));

  /* 播放时优先回到上次那一集 */
  function resumeEp(it) {
    if (!it) return null;
    const d = DETAILS[it.id];
    if (!d || !d.eps.length) return null;
    if (it.kind !== "series") return d.eps[0];
    const s = EP[it.id];
    return d.eps.find((e) => e.no === (s ? s.no : 1)) || d.eps[0];
  }

  /* 待播：写 localStorage，资料库与详情按钮同步 */
  function toggleList(it) {
    if (!it) return;
    const i = LIST.indexOf(it.id);
    if (i >= 0) { LIST.splice(i, 1); toast("已从待播移除"); }
    else { LIST.push(it.id); toast("已加入待播"); }
    saveList();
    if (detailItem && detailItem.id === it.id) $("#dAddText").textContent = LIST.indexOf(it.id) >= 0 ? "已在待播" : "加入待播";
    if (currentTab === "library") buildRails("library");
  }
  dClose.addEventListener("click", closeDetail);

  /* 从任何入口进播放：详情留着垫在下面，退出播放回到详情 */
  async function playItem(it, ep) {
    if (!it) return;
    P.from = F.zone;
    if (!DETAILS[it.id]) {
      toast("正在连接片源…");
      try { await loadDetailFor(it); }
      catch (e) { toast("片源读取失败，请稍后再试"); return; }
      if (detail.classList.contains("on") && detailItem && detailItem.id === it.id) paintDetail(it);
    }
    const d = DETAILS[it.id];
    if (!d || !Array.isArray(d.eps) || !d.eps.length) {
      toast("暂无片源");
      return;
    }
    if (!ep) ep = resumeEp(it);
    if (!ep && d && d.eps.length) ep = d.eps[0];
    if (it.kind === "movie" && d && d.eps.length) ep = d.eps[0];
    openPlayer(it, ep);
  }

  /* Hero 两个按钮：播放 / 更多信息 */
  heroBtns.forEach((b, i) => b.addEventListener("click", () => {
    F.zone = "hero"; F.hero = i; paint();
    const it = HEROES[heroIndex];
    if (b.dataset.hero === "play") playItem(it, resumeEp(it));
    else openDetail(it);
  }));
  heroDotsEl.addEventListener("click", (e) => {
    const d = e.target.closest("[data-h]");
    if (d) { setHero(+d.dataset.h); }
  });

  /* ======================= 播放器 ======================= */
  const player = $("#player");
  /* 播放界面移动鼠标唤出底部控制栏；信息层/二级选项打开时不抢层 */
  let lastMoveAt = 0;
  player.addEventListener("mousemove", () => {
    if (!P.open) return;
    const sheet = $("#psheet");
    const opt = $("#pOpt");
    if ((sheet && sheet.classList.contains("on")) || (opt && opt.classList.contains("on"))) return;
    const now = performance.now();
    if (now - lastMoveAt < 80) return;
    lastMoveAt = now;
    showCtl();
  });
  const P = {
    open: false, playing: true, t: 0, dur: 0, item: null, ep: null, real: false,
    raf: 0, last: 0, hideTimer: 0, seekHold: 0, from: "rail", endTimer: 0, filtered: false,
    media: { width: 0, height: 0, fps: 0, range: "" }, fpsProbe: 0
  };
  const pNodes = () => $$("#pCtl .k");

  /* --------- 真实视频：hls.js --------- */
  let hls = null;
  const ADMAP = { url: "", ranges: [], timer: 0, filtered: false };
  function ensureHls(cb) {
    if (window.Hls) return cb();
    const s = document.createElement("script");
    s.src = "/vendor/hls.min.js";
    s.onload = cb;
    s.onerror = () => toast("播放组件加载失败");
    document.head.appendChild(s);
  }

  function b64u(s) {
    const bytes = new TextEncoder().encode(String(s));
    let bin = "";
    bytes.forEach((b) => { bin += String.fromCharCode(b); });
    return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  }

  /* --------- 真实片源规格：分辨率 / 帧率 / HDR 取自 HLS 清单和 video 元数据 --------- */
  function resolutionLabel(w, h) {
    if (!w || !h) return "";
    if (w >= 3000) return "4K";
    if (w >= 1800) return "1080p";
    if (w >= 1200) return "720p";
    return `${h}p`;
  }

  function fpsLabel(fps) {
    if (!fps || !isFinite(fps)) return "";
    /* 实测值有抖动：吸附到常见帧率，避免 60fps 显示成 61/59 */
    const std = [23.976, 24, 25, 29.97, 30, 48, 50, 59.94, 60, 100, 119.88, 120];
    let best = 0;
    std.forEach((s) => {
      if (Math.abs(fps - s) <= Math.max(1.2, s * 0.03)) best = s;
    });
    return `${Math.round(best || fps)}fps`;
  }

  function streamInfoText() {
    if (!P.real) return "—";
    const bits = [resolutionLabel(P.media.width, P.media.height), P.media.range, fpsLabel(P.media.fps)].filter(Boolean);
    return bits.length ? bits.join(" · ") : "读取片源信息…";
  }

  function paintStreamInfo() {
    const v = document.querySelector('#psRows .psrow[data-ps="info"] .v');
    if (v) v.textContent = streamInfoText();
  }

  function setStreamInfo(patch) {
    const m = P.media;
    if (patch.width) m.width = patch.width;
    if (patch.height) m.height = patch.height;
    if (patch.fps) m.fps = patch.fps;
    if (patch.range != null) m.range = patch.range;
    paintStreamInfo();
  }

  /* HLS 主清单里带 RESOLUTION / FRAME-RATE；hls.js 已解析到 level 上 */
  function syncHlsStreamInfo() {
    if (!hls || !hls.levels || !hls.levels.length) return;
    const idx = hls.currentLevel >= 0 ? hls.currentLevel : Math.max(0, hls.loadLevel || 0);
    const lv = hls.levels[idx] || hls.levels[0];
    if (!lv) return;
    const attrs = lv.attrs || {};
    const codec = lv.videoCodec || "";
    const range = String(attrs["VIDEO-RANGE"] || "");
    let hdr = "";
    if (/^dvh|dolby/i.test(codec)) hdr = "杜比视界";
    else if (/PQ/i.test(range)) hdr = "HDR10";
    else if (/HLG/i.test(range)) hdr = "HLG";
    setStreamInfo({
      width: lv.width || 0,
      height: lv.height || 0,
      fps: lv.frameRate || 0,
      range: hdr
    });
  }

  /* 清单没有 FRAME-RATE 时，用真实播放帧数 / 媒体时间实测平均帧率 */
  function probeStreamFps(v) {
    if (!v) return;
    const token = ++P.fpsProbe;
    const alive = () => P.open && P.real && P.fpsProbe === token && !P.media.fps;
    const commit = (fps) => {
      if (fps >= 15 && fps <= 121) { setStreamInfo({ fps }); return true; }
      return false;
    };

    if (v.getVideoPlaybackQuality) {
      const sample = (attempt) => {
        if (!alive()) return;
        if (v.paused || v.readyState < 2) {
          if (attempt < 6) setTimeout(() => sample(attempt + 1), 500);
          return;
        }
        const q0 = v.getVideoPlaybackQuality();
        const t0 = v.currentTime;
        setTimeout(() => {
          if (!alive()) return;
          const q1 = v.getVideoPlaybackQuality();
          const f0 = q0.presentedFrames != null ? q0.presentedFrames : q0.totalVideoFrames;
          const f1 = q1.presentedFrames != null ? q1.presentedFrames : q1.totalVideoFrames;
          const dt = v.currentTime - t0;
          const df = f1 - f0;
          if (dt > 0.8 && df > 10 && commit(df / dt)) return;
          if (attempt < 4) setTimeout(() => sample(attempt + 1), 300);
        }, 1600);
      };
      sample(0);
      return;
    }

    if (!v.requestVideoFrameCallback) return;
    let first = null;
    const step = (now, meta) => {
      if (!alive()) return;
      if (!first) first = meta;
      const dt = meta.mediaTime - first.mediaTime;
      const df = (meta.presentedFrames != null && first.presentedFrames != null)
        ? meta.presentedFrames - first.presentedFrames : 0;
      if (dt >= 1 && df > 10) { commit(df / dt); return; }
      if (dt < 3) v.requestVideoFrameCallback(step);
    };
    v.requestVideoFrameCallback(step);
  }

  function syncVideoStreamInfo(v) {
    if (!v || !v.videoWidth) return;
    setStreamInfo({ width: v.videoWidth, height: v.videoHeight });
    if (!P.media.fps) probeStreamFps(v);
  }

  function stopVideo() {
    const v = $("#pv");
    P.fpsProbe++;
    stopAdMap();
    if (hls) { try { hls.destroy(); } catch (e) {} hls = null; }
    try { v.pause(); v.removeAttribute("src"); v.load(); } catch (e) {}
    v.hidden = true;
    $("#mock").style.display = "";
    P.real = false;
  }

  function stopAdMap() {
    clearTimeout(ADMAP.timer);
    ADMAP.timer = 0;
    ADMAP.url = "";
    ADMAP.ranges = [];
  }

  /* 边看边取广告区间：服务端只维护 2 分钟分片缓存，识别结果由 admap 轮询下发 */
  function startAdMap(url) {
    stopAdMap();
    ADMAP.url = url;
    const tick = async () => {
      if (!P.open || !P.real || ADMAP.url !== url) return;
      try {
        const r = await fetch("/json/appletv/admap?u=" + b64u(url));
        if (!r.ok) throw new Error("HTTP " + r.status);
        const j = await r.json();
        if (ADMAP.url !== url) return;
        ADMAP.ranges = (j && j.data && j.data.ranges) || [];
        ADMAP.filtered = !!(j && j.data && j.data.filtered);
        P.filtered = ADMAP.filtered;
      } catch (e) {}
      if (P.open && P.real && ADMAP.url === url) ADMAP.timer = setTimeout(tick, 900);
    };
    tick();
  }

  function skipAd() {
    if (ADMAP.filtered || !ADMAP.ranges.length) return;
    const v = $("#pv");
    if (!v || v.seeking || v.readyState < 2) return;
    const t = v.currentTime || 0;
    const hit = ADMAP.ranges.find((r) => t >= r.start - 0.35 && t < r.end - 0.05);
    if (!hit) return;
    const to = v.duration && isFinite(v.duration) ? Math.min(hit.end + 0.05, v.duration) : hit.end + 0.05;
    try { v.currentTime = to; } catch (e) {}
  }

  /* 删片后的时间轴换算回原始时间轴，续播仍用原时长 */
  function removedBefore(t) {
    return ADMAP.ranges.reduce((a, r) => a + (r.end <= t + 0.001 ? Math.max(0, r.end - r.start) : 0), 0);
  }

  function startVideo(url, at) {
    const v = $("#pv");
    P.real = true;
    P.filtered = false;
    $("#mock").style.display = "none";
    v.hidden = false;
    const fresh = !(at > 0);
    const src = "/json/appletv/hls?u=" + b64u(url) + (fresh ? "&fresh=1" : "");
    startAdMap(url);
    ensureHls(() => {
      if (!P.open || !P.real || P.item == null) return;
      if (window.Hls && Hls.isSupported()) {
        if (hls) { try { hls.destroy(); } catch (e) {} }
        hls = new Hls({
          maxBufferLength: 120,
          maxMaxBufferLength: 180,
          manifestLoadingTimeOut: 30000,
          levelLoadingTimeOut: 30000,
          levelLoadingMaxRetry: 2
        });
        hls.loadSource(src);
        hls.attachMedia(v);
        hls.on(Hls.Events.MANIFEST_PARSED, () => {
          syncHlsStreamInfo();
          if (at > 0) { try { v.currentTime = at; } catch (e) {} }
          v.play().catch(() => {});
        });
        hls.on(Hls.Events.LEVEL_SWITCHED, syncHlsStreamInfo);
        hls.on(Hls.Events.LEVEL_LOADED, syncHlsStreamInfo);
        hls.on(Hls.Events.ERROR, (ev, data) => {
          if (data && data.fatal) {
            if (data.type === Hls.ErrorTypes.NETWORK_ERROR) { try { hls.startLoad(); } catch (e) {} }
            else toast("片源加载失败（" + (data.details || data.type) + "）");
          }
        });
      } else {
        v.src = src;
        v.addEventListener("loadedmetadata", () => {
          if (at > 0) { try { v.currentTime = at; } catch (e) {} }
          v.play().catch(() => {});
        }, { once: true });
      }
    });
  }

  /* 视频事件回写进度条与播放状态（真实播放时进度以 video 为准） */
  (function bindVideo() {
    const v = $("#pv");
    const syncDur = () => { if (v.duration && isFinite(v.duration)) P.dur = v.duration; };
    v.addEventListener("loadedmetadata", () => { syncDur(); syncVideoStreamInfo(v); });
    v.addEventListener("resize", () => { if (P.real) syncVideoStreamInfo(v); });
    v.addEventListener("durationchange", syncDur);
    v.addEventListener("timeupdate", () => {
      if (!P.open || !P.real) return;
      skipAd();
      P.t = v.currentTime || 0;
      syncDur();
      paintTime();
    });
    v.addEventListener("play", () => { P.playing = true; paintToggle(); showCtl(); if (P.real && !P.media.fps) probeStreamFps(v); });
    v.addEventListener("pause", () => { P.playing = false; paintToggle(); });
    v.addEventListener("waiting", () => { $("#pBuf").style.width = "100%"; });
    v.addEventListener("ended", () => { onEnd(); });
    v.addEventListener("error", () => { if (P.real) toast("视频播放出错，请换一部试试"); });
  })();

  function openPlayer(it, ep) {
    clearTimeout(P.endTimer);
    P.item = it; P.ep = ep;
    P.media = { width: 0, height: 0, fps: 0, range: "" };
    P.fpsProbe++;
    lastMoveAt = 0;
    const isSeriesEp = it.kind === "series" && ep;
    const saved = it.kind === "series" ? EP[it.id] : null;
    if (isSeriesEp) {
      P.t = saved && saved.no === ep.no ? saved.t : 0;
      if (ep.dur && P.t >= ep.dur - 3) P.t = 0;      // 上一轮已看到片尾，重看从头
    } else {
      P.t = PROG[it.id] || 0;
      if (it.dur && P.t >= it.dur - 5) P.t = 0;
    }
    P.dur = (isSeriesEp && ep.dur) || it.dur || 0;
    P.playing = true;
    buildSheetRows(it, ep);
    $("#pTitle").textContent = it.title;
    $("#pSub").textContent = isSeriesEp ? `第 ${ep.no} 集 · ${ep.name}` : "电影 · " + (it.year || "");
    $("#psTitle").textContent = it.title;
    $("#psSub").textContent = isSeriesEp
      ? `第 ${ep.no} 集 · ${ep.name}` + (ep.dur ? ` · ${Math.round(ep.dur / 60)} 分钟` : "")
      : `电影 · ${it.year || ""}`;
    $("#mockFrame").style.setProperty("--a1", it.colors[0]);
    $("#mockFrame").style.setProperty("--a2", it.colors[1]);
    $("#mockFrame").style.setProperty("--a3", it.colors[0]);

    /* tvOS 进入播放：详情退后压暗，播放器从 1.035 落到 1 并淡入；
       已在播放中切下一集时只换内容，不重播整层入场。 */
    const wasOpen = P.open;
    document.body.classList.add("player-open");
    if (!wasOpen) {
      player.classList.remove("on");
      void player.offsetWidth;
    }
    player.classList.add("on");
    P.open = true;
    F.zone = "player"; F.pc = 0;
    paint();
    showCtl(true);
    tickStart();

    stopVideo();
    applySoundPreset(soundId);
    if (ep && ep.url) startVideo(ep.url, P.t); else toast("该片暂无可用线路");
  }

  function closePlayer() {
    document.body.classList.remove("player-open");
    player.classList.remove("on");
    psheet.classList.remove("on");
    $("#pOpt").classList.remove("on");
    player.classList.remove("opting");
    $("#pScrim").classList.remove("on");
    P.open = false;
    cancelAnimationFrame(P.raf);
    clearTimeout(P.hideTimer);
    clearTimeout(P.endTimer);
    if (P.item) {
      const it = P.item;
      const tSave = Math.round(P.filtered ? P.t + removedBefore(P.t) : P.t);
      if (it.kind === "series" && P.ep) {
        EP[it.id] = { no: P.ep.no, t: tSave };
        saveEp(EP);
        PROG[it.id] = Math.round(overall(it) * (it.dur || 0));
        saveProg(PROG);
        it.progress = overall(it);
      } else {
        PROG[it.id] = tSave;
        saveProg(PROG);
        if (P.dur) it.progress = Math.min(1, P.t / P.dur);
        if (P.dur && !it.dur) it.dur = Math.round(P.dur);
      }
      /* 首页「继续观看」要用：把比例和时长一起落盘，冷启动不再依赖详情接口 */
      const rp = Math.max(0, Math.min(1, it.progress || 0));
      if (rp > 0) {
        RESUME[it.id] = {
          p: rp,
          dur: Math.round(it.dur || P.dur || 0),
          eps: it.eps || 0,
          no: P.ep ? P.ep.no : 0,
          t: tSave,
          u: Date.now(),
          m: resumeMeta(it)
        };
        saveResume(RESUME);
      } else {
        delete RESUME[it.id];
        saveResume(RESUME);
      }
    }
    stopVideo();
    F.zone = P.from === "detail" || detail.classList.contains("on") ? "detail" : P.from;
    if (F.zone === "detail") F.det = 0; else if (F.zone === "deps") F.zone = "detail";
    /* 回到详情时重画一次：继续播放按钮、剧集「观看中」与进度要跟着变 */
    if (detail.classList.contains("on") && detailItem) paintDetail(detailItem);
    else paint();
  }

  function tickStart() {
    P.last = performance.now();
    cancelAnimationFrame(P.raf);
    const step = (now) => {
      if (!P.open) return;
      const dt = Math.min(0.25, (now - P.last) / 1000);
      P.last = now;
      if (P.playing && !P.real) {          // 真实视频由 timeupdate 驱动，不在这里累加
        P.t += dt;
        if (P.dur && P.t >= P.dur) { P.t = P.dur; onEnd(); }
      }
      paintTime();
      P.raf = requestAnimationFrame(step);
    };
    P.raf = requestAnimationFrame(step);
  }

  /* 一集播完：剧集自动接下一集（tvOS 是播完直接续），电影停在片尾 */
  function onEnd() {
    if (!P.playing) return;
    P.playing = false;
    showCtl(true);
    paintTime();
    const nx = nextOf(P.item, P.ep);
    if (!nx) { toast("已播放完毕"); return; }
    EP[P.item.id] = { no: nx.no, t: 0 };
    saveEp(EP);
    toast(`即将播放 第 ${nx.no} 集`);
    clearTimeout(P.endTimer);
    P.endTimer = setTimeout(() => { if (P.open) openPlayer(P.item, nx); }, 1600);
  }

  function paintTime() {
    const r = P.dur ? Math.max(0, Math.min(1, P.t / P.dur)) : 0;
    $("#pCur").style.width = (r * 100).toFixed(2) + "%";
    $("#pBuf").style.width = Math.min(100, r * 100 + 6).toFixed(2) + "%";
    $("#pKnob").style.left = (r * 100).toFixed(2) + "%";
    $("#pElapsed").textContent = fmt(P.t);
    $("#pRemain").textContent = P.dur ? "-" + fmt(P.dur - P.t) : "--:--";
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
    if (P.real) {
      const v = $("#pv");
      if (v.paused) v.play().catch(() => {});
      else v.pause();
      showCtl(true);
      return;
    }
    P.playing = !P.playing;
    showCtl(true);
  }

  function seek(delta) {
    if (P.dur) P.t = Math.max(0, Math.min(P.dur - 0.4, P.t + delta));
    if (P.real) { try { $("#pv").currentTime = P.t; } catch (e) {} }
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
    b.style.left = (P.dur ? (P.t / P.dur) * 100 : 0).toFixed(2) + "%";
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
    P.t = P.dur ? r * P.dur : 0;
    if (P.real) { try { $("#pv").currentTime = P.t; } catch (e) {} }
    paintTime();
    showScrub();
    showCtl();
  }

  /* ======================= 播放器下拉信息层 ======================= */
  const psheet = $("#psheet");

  /* 音效预设：XSound（MIT）提供 EQ / 压缩 / 增益，不是 Dolby 授权解码 */
  const SOUND_KEY = "atv.sound";
  const SOUND_OPTS = [
    { id: "surround", label: "杜比 · 环绕", eq: [3.5, 0, 1, 2],  comp: [-20, 24, 3, 0.01, 0.3], boost: 0.06, makeup: 1, limit: -1 },
    { id: "bass",     label: "杜比 · 低音", eq: [6, -1, 0, 0],   comp: [-22, 20, 3, 0.01, 0.3], boost: 0.06, makeup: 1, limit: -1 }
  ];
  const soundById = (id) => SOUND_OPTS.find((x) => x.id === id) || SOUND_OPTS[0];
  function loadSoundId() {
    try {
      let id = localStorage.getItem(SOUND_KEY);
      if (id === "movie") id = "surround";
      if (!SOUND_OPTS.some((x) => x.id === id)) id = "surround";
      localStorage.setItem(SOUND_KEY, id);
      return id;
    } catch (e) {}
    return "surround";
  }
  let soundId = loadSoundId();
  const psState = { sound: soundById(soundId).label };

  const soundEngine = { ctx: null, src: null, eq: null, comp: null, boost: null, make: null, limiter: null, failed: false };

  function getXSound() {
    const m = window.xsound || {};
    return m.X || m.XSound || window.X || window.XSound || null;
  }

  /* 第一次进入播放器并应用音效预设时才接管 <video>，避免一进页面就创建音频图 */
  function ensureSoundEngine() {
    if (soundEngine.ctx) return soundEngine;
    if (soundEngine.failed) return null;
    const XS = getXSound();
    if (!XS || !XS.get) { soundEngine.failed = true; toast("音效组件加载失败"); return null; }
    try {
      const ctx = XS.get();
      const src = ctx.createMediaElementSource($("#pv"));
      const eq = new XS.Equalizer(ctx);
      const comp = new XS.Compressor(ctx);
      const boost = new XS.Booster(ctx);
      const make = ctx.createGain();
      const limiter = ctx.createDynamicsCompressor();
      limiter.threshold.value = -1;
      limiter.knee.value = 0;
      limiter.ratio.value = 20;
      limiter.attack.value = 0.003;
      limiter.release.value = 0.1;
      src.connect(eq.INPUT);
      eq.OUTPUT.connect(comp.INPUT);
      comp.OUTPUT.connect(boost.INPUT);
      boost.OUTPUT.connect(make);
      make.connect(limiter);
      limiter.connect(ctx.destination);
      Object.assign(soundEngine, { ctx, src, eq, comp, boost, make, limiter });
      return soundEngine;
    } catch (e) {
      soundEngine.failed = true;
      toast("音效初始化失败，已保持原声");
      return null;
    }
  }

  function applySoundPreset(id) {
    const p = soundById(id);
    soundId = p.id;
    psState.sound = p.label;
    try { localStorage.setItem(SOUND_KEY, p.id); } catch (e) {}
    const g = ensureSoundEngine();
    if (!g) return;
    const [bass, middle, treble, presence] = p.eq;
    const [threshold, knee, ratio, attack, release] = p.comp;
    g.eq.param({ bass, middle, treble, presence }).activate();
    g.comp.param({ threshold, knee, ratio, attack, release }).activate();
    g.boost.param({ type: "clean", drive: p.boost, level: 1 });
    if (p.boost > 0) g.boost.activate(); else g.boost.deactivate();
    g.make.gain.value = p.makeup;
    g.limiter.threshold.value = p.limit;
    g.limiter.ratio.value = 20;
    if (g.ctx.state === "suspended") g.ctx.resume().catch(() => {});
  }

  const PS_BASE = [
    { id: "sound", icon: "M4 9v6h4l5 4V5L8 9H4zm12.5 3a4.5 4.5 0 00-2.5-4v8a4.5 4.5 0 002.5-4z", label: "音效", get val() { return psState.sound; } },
    { id: "info", icon: "M12 2a10 10 0 100 20 10 10 0 000-20zm1 15h-2v-6h2v6zm0-8h-2V7h2v2z", label: "信息", get val() { return streamInfoText(); } }
  ];
  let psRows = PS_BASE.slice();

  /* 当前集之后还有没有下一集 */
  function nextOf(it, ep) {
    if (!it || it.kind !== "series" || !ep) return null;
    const d = DETAILS[it.id];
    if (!d) return null;
    return d.eps.find((e) => e.no === ep.no + 1) || null;
  }

  function buildSheetRows(it, ep) {
    const nx = nextOf(it, ep);
    psRows = PS_BASE.slice();
    if (nx) psRows.unshift({ id: "next", icon: "M6 18l8.5-6L6 6v12zM16 6h2v12h-2z", label: "下一集", val: `第 ${nx.no} 集 · ${nx.name}` });
    $("#psRows").innerHTML = psRows.map((r) => `<div class="psrow" data-ps="${r.id}">
        <div class="l"><svg viewBox="0 0 24 24"><path d="${r.icon}"/></svg>${r.label}</div>
        <div class="v">${r.val}</div>
      </div>`).join("");
    $$("#psRows .psrow").forEach((el, i) => el.addEventListener("click", () => { F.zone = "psheet"; F.ps = i; paint(); }));
  }

  function openSheet() {
    psheet.classList.add("on");
    $("#pScrim").classList.add("on");
    $("#pTop").classList.add("hide");
    $("#pBottom").classList.add("hide");
    F.zone = "psheet"; F.ps = 0;
    clearTimeout(P.hideTimer);
    paint();
  }
  function closeSheet() {
    psheet.classList.remove("on");
    $("#pScrim").classList.remove("on");
    F.zone = "player"; F.pc = 0;
    paint();
    showCtl(true);
  }

  /* --------- 二级选项（音效）：右侧滑出列表，OK 选中 --------- */
  const OPT = { kind: "sound", cur: "", items: [] };
  const optLabel = () => "音效";

  function openOpt() {
    OPT.kind = "sound";
    OPT.items = SOUND_OPTS.map((x) => x.label);
    OPT.cur = psState.sound;
    $("#pOptTitle").textContent = optLabel();
    $("#pOptList").innerHTML = OPT.items.map((v) => `<div class="optrow${v === OPT.cur ? " sel" : ""}" data-v="${esc(v)}">
        <span>${v}</span>
        <svg viewBox="0 0 24 24"><path d="M20 6L9 17l-5-5"/></svg>
      </div>`).join("");
    $$("#pOptList .optrow").forEach((el, i) => el.addEventListener("click", () => { F.zone = "popt"; F.opt = i; paint(); pickOpt(i); }));
    $("#pOpt").classList.add("on");
    player.classList.add("opting");
    F.zone = "popt";
    F.opt = Math.max(0, OPT.items.indexOf(OPT.cur));
    paint();
  }

  function pickOpt(i) {
    const item = SOUND_OPTS[i];
    if (!item) return;
    applySoundPreset(item.id);
    buildSheetRows(P.item, P.ep);
    $("#pOpt").classList.remove("on");
    player.classList.remove("opting");
    F.zone = "psheet";
    F.ps = Math.max(0, psRows.findIndex((r) => r.id === "sound"));
    paint();
    toast(optLabel() + "：" + item.label);
  }

  function closeOpt() {
    $("#pOpt").classList.remove("on");
    player.classList.remove("opting");
    F.zone = "psheet";
    F.ps = Math.max(0, psRows.findIndex((r) => r.id === OPT.kind));
    paint();
  }

  /* 控件动作：键盘 OK 与鼠标点击共用 */
  function activateControl(act) {
    if (act === "toggle") togglePlay();
    else if (act === "back10") seek(-10);
    else if (act === "fwd10") seek(10);
    else if (act === "sound") { openSheet(); openOpt(); }
    else if (act === "back") closePlayer();
  }

  /* 鼠标也能点（调试模式用，正常遥控器走键盘） */
  $$("#pCtl .k").forEach((el, i) => el.addEventListener("click", () => {
    F.zone = "player"; F.pc = i; paint(); activateControl(el.dataset.p);
  }));
  $(".p-top .back").addEventListener("click", closePlayer);
  $("#pbar").addEventListener("click", (e) => seekToX(e.clientX));

  /* 点主画面空白处（视频区）按层级返回：先收右侧音效列表，再收底部信息层。
     #pOpt / #psheet / 底部控制条自身不参与，避免点选项或进度条被当成“点空白”。 */
  function dismissPlayerLayer(e) {
    const t = e.target;
    if (t.closest("#pOpt, #psheet, #pTop, #pBottom, #pCtl, #pbar")) return;
    if ($("#pOpt").classList.contains("on")) { closeOpt(); return; }
    if (psheet.classList.contains("on")) { closeSheet(); return; }
  }
  player.addEventListener("click", dismissPlayerLayer);

  /* ======================= 按键 ======================= */
  const tabIndexOf = (t) => navEls.findIndex((el) => el.dataset.tab === t);

  /* 当前焦点元素：边界反馈只动这一颗，不整排/整页乱动 */
  function focusEl() {
    if (F.zone === "nav") return navEls[F.nav];
    if (F.zone === "hero") return heroBtns[F.hero];
    if (F.zone === "rail") {
      const row = railRows[F.row];
      return row && row.nodes[F.col];
    }
    if (F.zone === "detail") return dbtns[F.det];
    if (F.zone === "deps") return $$("#dEps .ep")[F.dep];
    if (F.zone === "sgrid") return (searchRows[F.row] || [])[F.col];
    if (F.zone === "search") return $("#sInput");
    if (F.zone === "psheet") return $$("#psRows .psrow")[F.ps];
    if (F.zone === "popt") return $$("#pOptList .optrow")[F.opt];
    if (F.zone === "player") return pNodes()[F.pc];
    return null;
  }

  /* 顶到边界：焦点朝按键方向轻顶一下再弹回。用 translate longhand，
     不覆盖卡片/按钮已有的 transform 焦点缩放，和 Apple Music 的 bump 同类。 */
  let bumpLastEl = null, bumpLastDir = "", bumpLastAt = 0;
  function bumpEdge(dir) {
    const el = focusEl();
    if (!el || !el.classList) return;
    /* 长按连发：同一颗元素同一方向不重复起跳，否则会抖成筛子 */
    const now = Date.now();
    if (el === bumpLastEl && dir === bumpLastDir && now - bumpLastAt < 320) { bumpLastAt = now; return; }
    bumpLastEl = el; bumpLastDir = dir; bumpLastAt = now;
    const cls = "bump-" + dir;
    el.classList.remove("bump-up", "bump-down", "bump-left", "bump-right");
    void el.offsetWidth;
    el.classList.add(cls);
    clearTimeout(bumpEdge._t);
    bumpEdge._t = setTimeout(() => el.classList.remove(cls), 360);
  }

  function pressUp() {
    if (!P.open) {
      if (F.zone === "nav") { bumpEdge("up"); return; }
      if (F.zone === "rail") {
        /* 先上一层货架，不能从中间/底部直接跳到主视觉或顶栏。
           只有已经在第一排货架时，才按分区语义去顶栏（资料库/搜索）或主视觉。 */
        if (F.row > 0) {
          F.row--;
          F.col = Math.min(F.col, Math.max(0, railRows[F.row].nodes.length - 1));
          paint();
          return;
        }
        if (currentTab === "library" || currentTab === "search") { F.zone = "nav"; paint(); return; }
        F.zone = "hero"; paint(); return;
      }
      if (F.zone === "hero") { F.zone = "nav"; paint(); return; }
      if (F.zone === "deps") { F.zone = "detail"; paint(); return; }
      if (F.zone === "detail") {
        const wrap = $("#dWrap");
        if (wrap.scrollTop <= 1) bumpEdge("up");
        else wrap.scrollTo({ top: 0, behavior: "smooth" });
        return;
      }
      if (F.zone === "sgrid") {
        if (F.row > 0) { F.row--; paint(); }
        else focusSearchInput();
        return;
      }
      if (F.zone === "search") { blurSearchInput(); F.zone = "nav"; F.nav = Math.max(0, tabIndexOf("search")); paint(); return; }
      return;
    }
    if (F.zone === "popt") { if (F.opt > 0) { F.opt--; paint(); } else bumpEdge("up"); return; }
    if (F.zone === "psheet") {
      if (F.ps > 0) { F.ps--; paint(); } else closeSheet();
      return;
    }
    if (F.zone === "player") { openSheet(); return; }
  }

  function pressDown() {
    if (!P.open) {
      if (F.zone === "nav") {
        if (currentTab === "search") { focusSearchInput(); return; }
        if (currentTab === "library") {
          if (railRows.length) { F.zone = "rail"; F.row = 0; F.col = Math.min(F.col, railRows[0].nodes.length - 1); paint(); }
          else bumpEdge("down");
          return;
        }
        F.zone = "hero"; paint(); return;
      }
      if (F.zone === "hero") { if (railRows.length) { F.zone = "rail"; F.row = 0; F.col = Math.min(F.col, railRows[0].nodes.length - 1); paint(); } else bumpEdge("down"); return; }
      if (F.zone === "rail") {
        if (F.row < railRows.length - 1) { F.row++; F.col = Math.min(F.col, railRows[F.row].nodes.length - 1); paint(); }
        else bumpEdge("down");
        return;
      }
      if (F.zone === "detail") {
        const eps = $$("#dEps .ep");
        if (eps.length) { F.zone = "deps"; F.dep = 0; paint(); }
        else bumpEdge("down");
        return;
      }
      if (F.zone === "deps") {
        const eps = $$("#dEps .ep");
        if (F.dep < eps.length - 1) { F.dep++; paint(); }
        else bumpEdge("down");
        return;
      }
      if (F.zone === "search") {
        if (!searchRows.length) { bumpEdge("down"); return; }
        blurSearchInput();
        F.zone = "sgrid"; F.row = 0; F.col = 0; paint();
        return;
      }
      if (F.zone === "sgrid") {
        if (F.row < searchRows.length - 1) { F.row++; F.col = Math.min(F.col, searchRows[F.row].length - 1); paint(); }
        else bumpEdge("down");
        return;
      }
      return;
    }
    if (F.zone === "popt") { if (F.opt < OPT.items.length - 1) { F.opt++; paint(); } else bumpEdge("down"); return; }
    if (F.zone === "psheet") { if (F.ps < psRows.length - 1) { F.ps++; paint(); } else bumpEdge("down"); return; }
    if (F.zone === "player") { showCtl(); return; }
  }

  function pressLeft() {
    if (!P.open) {
      if (F.zone === "nav") { if (F.nav > 0) { F.nav--; paint(); } else bumpEdge("left"); return; }
      if (F.zone === "hero") { if (F.hero > 0) { F.hero--; paint(); } else bumpEdge("left"); return; }
      if (F.zone === "rail") { if (F.col > 0) { F.col--; paint(); } else bumpEdge("left"); return; }
      if (F.zone === "detail") { if (F.det > 0) { F.det--; paint(); } else bumpEdge("left"); return; }
      if (F.zone === "deps") { if (F.dep > 0) { F.dep--; paint(); } else bumpEdge("left"); return; }
      if (F.zone === "sgrid") { if (F.col > 0) { F.col--; paint(); } else bumpEdge("left"); return; }
      return;
    }
    if (F.zone === "player") {
      if (F.pc > 0) { F.pc--; showCtl(); paint(); }
      else seek(-10);
      return;
    }
    if (F.zone === "popt") { closeOpt(); return; }
    if (F.zone === "psheet") { bumpEdge("left"); }
  }

  function pressRight() {
    if (!P.open) {
      if (F.zone === "nav") { if (F.nav < navEls.length - 1) { F.nav++; paint(); } else bumpEdge("right"); return; }
      if (F.zone === "hero") { if (F.hero < heroBtns.length - 1) { F.hero++; paint(); } else bumpEdge("right"); return; }
      if (F.zone === "rail") {
        const row = railRows[F.row];
        if (row && F.col < row.nodes.length - 1) { F.col++; paint(); }
        else bumpEdge("right");
        return;
      }
      if (F.zone === "detail") { if (F.det < dbtns.length - 1) { F.det++; paint(); } else bumpEdge("right"); return; }
      if (F.zone === "deps") {
        const eps = $$("#dEps .ep");
        if (F.dep < eps.length - 1) { F.dep++; paint(); } else bumpEdge("right");
        return;
      }
      if (F.zone === "sgrid") {
        const row = searchRows[F.row];
        if (row && F.col < row.length - 1) { F.col++; paint(); } else bumpEdge("right");
        return;
      }
      return;
    }
    if (F.zone === "player") {
      if (F.pc < pNodes().length - 1) { F.pc++; showCtl(); paint(); }
      else seek(10);
      return;
    }
    if (F.zone === "popt") { bumpEdge("right"); return; }
    if (F.zone === "psheet") { closeSheet(); return; }
  }

  function sgridIndex() {
    let n = 0;
    for (let r = 0; r < F.row; r++) n += searchRows[r].length;
    return n + F.col;
  }

  function pressOk() {
    if (!P.open) {
      if (F.zone === "nav") {
        const cur = navEls[F.nav];
        if (cur && cur.id === "navHome") { exitAerial(); return; }
        const t = cur.dataset.tab;
        setTab(t);
        if (t === "search") return;                  // setTab 已把焦点移进输入框
        F.zone = railRows.length ? "rail" : "nav";
        if (railRows.length) { F.row = 0; F.col = 0; }
        paint();
        return;
      }
      if (F.zone === "hero") {
        const it = HEROES[heroIndex];
        if (F.hero === 0) playItem(it, resumeEp(it));
        else openDetail(it);
        return;
      }
      if (F.zone === "rail") {
        const row = railRows[F.row];
        if (row) openDetail(row.items[F.col]);
        return;
      }
      if (F.zone === "detail") { dbtns[F.det].click(); return; }
      if (F.zone === "deps") {
        const d = DETAILS[detailItem && detailItem.id];
        const ep = d && d.eps[F.dep];
        playItem(detailItem, ep);
        return;
      }
      if (F.zone === "search") {
        const q = searchState.q.trim();
        if (!q) { toast("请输入关键词"); return; }
        /* 第一次确定 = 发起搜索；结果出来后再次确定才进结果网格 */
        if (!searchState.loading && searchState.submitted === q && searchState.items.length) {
          blurSearchInput(); F.zone = "sgrid"; F.row = 0; F.col = 0; paint();
          return;
        }
        submitSearch();
        return;
      }
      if (F.zone === "sgrid") {
        const it = searchState.items[sgridIndex()];
        if (it) openDetail(it);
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
      if (r.id === "next") {
        const nx = nextOf(P.item, P.ep);
        closeSheet(); openPlayer(P.item, nx);
      } else if (r.id === "sound") {
        openOpt();
      } else toast("播放信息面板待接入");
      return;
    }
    if (F.zone === "popt") { pickOpt(F.opt); return; }
  }

  /* 退出 Apple TV 回 Aerial 桌面：顶栏主页键与返回键共用同一套出口。
     iframe 自己的 history 退不到外壳主页，优先走外壳的 amHome。 */
  function exitAerial() {
    if (window.parent && window.parent !== window) {
      let asked = false;
      try {
        if (typeof window.parent.amHome === "function") { window.parent.amHome(); asked = true; }
      } catch (err) {}
      if (!asked) { try { window.parent.postMessage("am-home", "*"); asked = true; } catch (err) {} }
      if (asked) return;
    }
    try { history.back(); } catch (err) {}
  }

  function pressBack(e) {
    /* 搜索框里按退格 = 删一个字（TVKey 把 Backspace 映射成了 back） */
    const input = $("#sInput");
    if (input && document.activeElement === input) {
      if (e && e.key === "Backspace" && input.value) {
        input.value = input.value.slice(0, -1);
        searchState.q = input.value;
        searchDraft();
        return;
      }
      blurSearchInput(); F.zone = "nav"; F.nav = Math.max(0, tabIndexOf("search")); paint();
      return;
    }
    if (P.open) {
      if (F.zone === "popt") { closeOpt(); return; }
      if (F.zone === "psheet") { closeSheet(); return; }
      closePlayer();
      return;
    }
    if (F.zone === "detail" || F.zone === "deps") { closeDetail(); return; }
    if (F.zone === "sgrid") { focusSearchInput(); return; }
    if (F.zone === "rail") { F.zone = "nav"; paint(); return; }
    if (F.zone === "hero") { F.zone = "nav"; paint(); return; }
    if (F.zone === "nav") {
      /* 已在应用主页顶栏：返回语义 = 退出 Apple TV 回桌面。
         不能只 history.back()——iframe 的历史只有自己，退不到外壳主页。 */
      exitAerial();
    }
  }

  function blurSearchInput() { const i = $("#sInput"); if (i) i.blur(); }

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
    /** 打开播放器。opt = {id,title,subtitle,duration,year,colors,src}；有 src 直接播 m3u8 */
    play(opt) {
      opt = opt || {};
      const it = { id: opt.id || "custom", title: opt.title || "未命名", year: opt.year || 0,
        kind: "movie", colors: opt.colors || ["#0a2b34", "#175d63"], dur: opt.duration || 0, progress: 0, eps: 1 };
      ITEMS[it.id] = ITEMS[it.id] || it;
      openPlayer(it, null);
      P.dur = opt.duration || 0;
      if (opt.src) startVideo(opt.src, 0);
      if (opt.subtitle) $("#pSub").textContent = opt.subtitle;
      return true;
    },
    close: closePlayer,
    /** 切分区（调试/接后端时用）：watch | library | search */
    tab(t) { F.zone = "nav"; F.nav = Math.max(0, tabIndexOf(t)); paint(); setTab(t); },
    /** 主视觉换片 */
    hero(i) { setHero(i); },
    /** 搜索并出结果（不抢焦点） */
    search(q) { F.zone = "nav"; F.nav = Math.max(0, tabIndexOf("search")); setTab("search"); searchState.q = q || ""; const inp = $("#sInput"); if (inp) inp.value = searchState.q; submitSearch(); },
    /** 打开详情（调试/自测用） */
    detail(id) { const it = ITEMS[id] || CATALOG.items.find((x) => x.id === String(id)); if (it) openDetail(it); },
    list: () => LIST.slice(),
    items: () => CATALOG.items.slice(),
    /** 音效调试快照：确认 XSound 图是否真的建立、参数是否生效 */
    sound: () => ({
      id: soundId,
      label: psState.sound,
      engine: !!soundEngine.ctx,
      failed: soundEngine.failed,
      context: soundEngine.ctx ? soundEngine.ctx.state : "none",
      eq: soundEngine.eq ? soundEngine.eq.params() : null,
      comp: soundEngine.comp ? soundEngine.comp.params() : null,
      boost: soundEngine.boost ? soundEngine.boost.params() : null,
      limiter: soundEngine.limiter ? { threshold: soundEngine.limiter.threshold.value, ratio: soundEngine.limiter.ratio.value } : null
    }),
    state: () => ({ open: P.open, playing: P.playing, t: P.t, dur: P.dur, real: P.real, zone: F.zone, tab: currentTab, hero: heroIndex,
      ep: P.ep && P.ep.no, epT: P.ep ? Math.round(P.t) : null, sound: psState.sound })
  };

  /* ======================= 启动 ======================= */
  async function loadHome() {
    const r = await fetch("/json/appletv/home", { cache: "no-store" });
    const j = await r.json();
    if (!j.ok) throw new Error(j.error || "目录读取失败");
    (j.items || []).forEach(toItem);
    const mapRow = (row) => ({ title: row.title, items: (row.items || []).map((x) => ITEMS[x.id] || toItem(x)).filter(Boolean) });
    HOME.watch = (j.watch || []).map(mapRow);
    HEROES = (j.hero || []).map((x) => toItem(x)).filter((it) => it && it.title !== "霸王别姬");
    applyProgress();
    renderDots();
  }

  async function boot() {
    try { await loadHome(); }
    catch (e) { toast("片源加载失败：" + (e.message || e)); }

    buildRails("watch");
    setHero(0);
    startHeroTimer();
    F.zone = "nav"; F.nav = 0;
    $("#scroll").scrollTop = 0;      // 冷启动固定回第一屏
    paint();

    /* 搜索片源的进度没有首页目录可依托：后台补齐 RESUME 里的条目后再重画首页。
       不阻塞首屏；补完后「继续观看」才包含搜索看过、但首页没上架的片。 */
    hydrateResume().then(() => {
      applyProgress();
      if (currentTab === "watch" && (F.zone === "nav" || F.zone === "rail")) {
        buildRails("watch");
        paint();
      }
    }).catch(() => {});
    setTimeout(() => {
      const sp = $("#splash");
      if (!sp) return;
      sp.classList.add("out");
      setTimeout(() => sp.remove(), 500);
    }, 620);

    /* 调试入口：?player=1 直接进播放器，?detail=1 直接开详情，?tab=search&q=山海，?focus=rail:1:2 定点（截图/自测用） */
    const q = new URLSearchParams(location.search);
    if (q.get("player") && HEROES.length) setTimeout(() => playItem(HEROES[heroIndex], null), 900);
    if (q.get("detail") && CATALOG.items.length) setTimeout(() => openDetail(ITEMS[q.get("id")] || CATALOG.items[0]), 900);
    if (q.get("tab")) setTimeout(() => { window.ATV.tab(q.get("tab")); if (q.get("q")) window.ATV.search(q.get("q")); }, 700);
    if (q.get("hero") != null) setTimeout(() => setHero(+q.get("hero")), 500);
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
