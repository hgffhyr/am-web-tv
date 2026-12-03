/* ================= 焦点状态机（FSM） =================
   目标：把「焦点在哪个元素、按键往哪跳」从各处手写的 if (k === 'ArrowUp') 里抽出来，
   变成可声明、可记录、可回放的一张状态图。以后加一个元素块 = 在 nodes 里加一条，
   不用再去改方向键的代码。

   三层概念：
     scope  一个界面状态（桌面 / 控制中心 / 个性化 / 播放页 / 队列 …），进出用栈管理
     node   这个界面里的一个可聚焦元素，可以带 el 和 row/col
     edge   节点之间的跳跃关系。不写 edges 就按 row/col 自动推导（网格或列表）

   向外暴露：
     FSM.define(id, spec)     声明/覆盖一个状态
     FSM.push(id, opt)        进入状态（压栈），opt.data 给这次进入的上下文
     FSM.pop(opt)             退出状态，回到上一个，并可恢复它原来的节点
     FSM.replace(id, opt)     换掉栈顶（平级切换，不堆栈）
     FSM.move(action)         up/down/left/right —— 只做导航
     FSM.key(action, e)       up/down/left/right/ok/back/home/menu —— 导航 + 动作，统一的按键入口
     FSM.active()             栈顶状态的快照
     FSM.trace(n)             最近的跳转记录 [{t, scope, action, from, to}]
     FSM.dump()               把整张状态图导成 JSON（节点 + 推导出来的边），调试/自查用
*/
(function () {
  const SPEC_DEFAULT = {
    nodes: null,          // 数组或 () => 数组，元素 {id, el, row, col, span, hidden}
    from: '',             // 元素选择器（如 '[data-focus]'）：自动把 DOM 里的元素收成节点，id 取 data-focus
    root: null,           // from 的搜索根，默认 document
    grid: false,          // true=二维网格；false=线性列表
    autoLayout: true,      // from 模式下按元素实际位置自动分行分列（关掉就按 DOM 顺序排成竖列）
    wrap: false,          // true 或 {x:true,y:false}
    entry: 'first',        // first | remember | 具体 nodeId
    focusClass: 'focused', // 带 el 的节点自动增删的 class（传 '' 关掉）
    edges: null,          // {'nodeId:up': '目标id'} 或 {'*:up': fn}，fn 返回 id/true/false
    onEnter: null,         // (node, prevNode, scopeObj) 进入节点后
    onLeave: null,         // (node, nextNode) 离开节点前
    onKey: null,           // (action, e, node) 未被导航消费的键（ok/back/自定义）
    onPush: null,          // (node, data, prevScope) 进入这个状态
    onPop: null,           // (data) 退出这个状态
    onEmpty: null,         // (action) 没有任何节点时的兜底
  };

  const scopes = Object.create(null);
  const stack = [];                 // [{id, nodeId, data}]
  const traceBuf = [];
  const TRACE_MAX = 300;
  const listeners = [];

  function normSpec(id, spec) {
    const s = Object.assign({}, SPEC_DEFAULT, spec || {});
    s.id = id;
    return s;
  }

  function define(id, spec) {
    scopes[id] = normSpec(id, spec);
    return scopes[id];
  }
  function get(id) { return scopes[id] || null; }

  /* ---------- 从 DOM 收元素 ----------
     加一个可聚焦的东西 = 在 HTML 里给它写 data-focus="唯一id"，
     位置由它实际的 offsetLeft/offsetTop 算，行/列自动归并。
     不用再回来改导航代码，这就是"加交互只改状态机"的那一半。 */
  function posOf(el, root) {
    let x = 0, y = 0, n = el;
    while (n && n !== root && n.offsetParent !== undefined) {
      x += n.offsetLeft || 0;
      y += n.offsetTop || 0;
      n = n.offsetParent;
    }
    return { x: x, y: y };
  }

  function collectNodes(s) {
    const root = s.root || document;
    const els = Array.prototype.slice.call(root.querySelectorAll(s.from));
    const items = [];
    const seen = Object.create(null);
    els.forEach((el, i) => {
      if (el.offsetParent === null && el.getClientRects().length === 0) return;  // 不可见
      let nid = el.dataset ? (el.dataset.focus || el.id) : (el.id || '');
      if (!nid) nid = 'el' + i;
      if (seen[nid]) nid = nid + '#' + (++seen[nid]);
      else seen[nid] = 1;
      const p = posOf(el, root);
      items.push({ id: nid, el: el, x: p.x, y: p.y, h: el.offsetHeight || 40, w: el.offsetWidth || 40 });
    });
    if (!s.autoLayout) {
      items.forEach((it, i) => { it.row = i; it.col = 0; });
      return items;
    }
    // 按 y 聚成行（同一行的 y 差小于半行高），行内按 x 排
    items.sort((a, b) => (a.y - b.y) || (a.x - b.x));
    const rows = [];
    let cur = null;
    items.forEach(it => {
      if (!cur || Math.abs(it.y - cur.y) > Math.max(8, it.h * 0.5)) { cur = { y: it.y, items: [] }; rows.push(cur); }
      cur.items.push(it);
    });
    rows.forEach((r, ri) => {
      r.items.sort((a, b) => a.x - b.x);
      r.items.forEach((it, ci) => { it.row = ri; it.col = ci; });
    });
    return items;
  }

  function nodeList(id) {
    const s = scopes[id];
    if (!s) return [];
    let list;
    if (s.from) list = collectNodes(s);
    else list = typeof s.nodes === 'function' ? s.nodes() : (s.nodes || []);
    list = list || [];
    /* 不可用项（node.disabled）不参与焦点链：tvOS 的 disabled 就是"看得见、
       按不到"——置灰留在原位，方向键直接跳过去 */
    const alive = n => n && !(typeof n.hidden === 'function' ? n.hidden() : n.hidden)
      && !(typeof n.disabled === 'function' ? n.disabled() : n.disabled);
    return list.filter(alive);
  }

  function nodeById(id, nid) {
    const list = nodeList(id);
    for (let i = 0; i < list.length; i++) if (String(list[i].id) === String(nid)) return list[i];
    return null;
  }

  function top() { return stack.length ? stack[stack.length - 1] : null; }
  function active() {
    const t = top();
    if (!t) return null;
    const s = get(t.id);
    const n = t.nodeId != null ? nodeById(t.id, t.nodeId) : null;
    return { id: t.id, spec: s, node: n, nodeId: t.nodeId, data: t.data };
  }

  /* ---------- 记录 ---------- */
  /* 节点自带的两个标签（都可选）：
       node.lvl  第几级，1 起（音乐页：第 0 行 tab = 1 级，往下依次 +1）
       node.page 属于哪个页面，如 main；没写就用 spec.page 兜底
     记录里会带上，方便直接读「1 级跳到 2 级」「哪一页」。 */
  function nodeMeta(scopeId, nodeId) {
    if (nodeId == null) return null;
    const n = nodeById(scopeId, nodeId);
    if (!n) return null;
    const s = scopes[scopeId];
    return { lvl: n.lvl != null ? Number(n.lvl) : null, page: n.page || (s && s.page) || null };
  }

  function rec(scopeId, action, from, to, extra) {
    const row = { t: Date.now(), scope: scopeId, action: action, from: from == null ? null : String(from), to: to == null ? null : String(to) };
    if (extra) row.why = extra;
    const fm = nodeMeta(scopeId, from), tm = nodeMeta(scopeId, to);
    const s0 = scopes[scopeId] || {};
    const page = (tm && tm.page) || (fm && fm.page) || s0.page || null;
    if (page) row.page = page;
    if (tm && tm.lvl != null) row.lvl = tm.lvl;
    if (fm && fm.lvl != null && tm && tm.lvl != null && fm.lvl !== tm.lvl) row.hop = fm.lvl + '>' + tm.lvl;
    traceBuf.push(row);
    if (traceBuf.length > TRACE_MAX) traceBuf.shift();
    for (const fn of listeners) { try { fn(row); } catch (e) {} }
    // 调试时在控制台看得见（只在开了 fsmDebug 的时候刷屏才不烦）
    if (window.__fsmDebug) console.log('[fsm]', row.scope, row.action, row.from, '->', row.to, row.why || '');
  }

  function trace(n) {
    const k = n == null ? TRACE_MAX : Math.max(1, n | 0);
    return traceBuf.slice(Math.max(0, traceBuf.length - k));
  }
  function onTrace(fn) { listeners.push(fn); return () => { const i = listeners.indexOf(fn); if (i >= 0) listeners.splice(i, 1); }; }

  /* ---------- 导航：网格 ---------- */
  function rowKeys(list) {
    const rows = [];
    list.forEach(n => {
      const r = Number(n.row) || 0;
      let hit = rows.find(x => x.r === r);
      if (!hit) { hit = { r: r, items: [] }; rows.push(hit); }
      hit.items.push(n);
    });
    rows.sort((a, b) => a.r - b.r);
    rows.forEach(x => x.items.sort((a, b) => (Number(a.col) || 0) - (Number(b.col) || 0)));
    return rows;
  }

  function sameNode(a, b) { return !!a && !!b && String(a.id) === String(b.id); }

  function gridTarget(list, cur, dir, wrap, rowFirst) {
    const rows = rowKeys(list);
    const curRow = rows.find(x => x.items.some(n => sameNode(n, cur))) || { r: Number(cur.row) || 0, items: [cur] };
    const c = Number(cur.col) || 0;

    if (dir === 'left' || dir === 'right') {
      const d = dir === 'right' ? 1 : -1;
      const idx = curRow.items.findIndex(n => sameNode(n, cur));
      const next = curRow.items[idx + d];
      if (next) return next;
      if (wrap && curRow.items.length > 1) return curRow.items[(idx + d + curRow.items.length) % curRow.items.length];
      return null;
    }

    const d = dir === 'down' ? 1 : -1;
    // 找方向最近的那一行（不是严格相邻行，空行会跳过）
    const cands = d > 0 ? rows.filter(x => x.r > curRow.r) : rows.filter(x => x.r < curRow.r).reverse();
    if (!cands.length) {
      if (wrap && rows.length > 1) {
        const dest = d > 0 ? rows[0] : rows[rows.length - 1];
        if (rowFirst) return dest.items[0];
        return dest.items.find(x => (Number(x.col) || 0) === c) || dest.items[0];
      }
      return null;
    }
    const dest = cands[0];
    /* 换行落点：spec 里 crossRowFirst:true 的状态（音乐主页货架）一律回目标行第一项。
       不同货架卡片尺寸/排布完全不同，按列对齐会落到一张莫名的卡上。
       没开这个开关的状态（桌面磁贴这类同构网格）保持原来的列对齐。 */
    if (rowFirst) return dest.items[0];
    return dest.items.find(x => (Number(x.col) || 0) === c) || (d > 0 ? dest.items[0] : dest.items[dest.items.length - 1]);
  }

  /* ---------- 导航：列表 ---------- */
  /* 线性列表（一列）只吃上下；左右留给 scope 自己的 onKey（改值、翻页之类） */
  function listTarget(list, cur, dir, wrap) {
    if (dir !== 'up' && dir !== 'down') return null;
    const i = list.findIndex(n => sameNode(n, cur));
    if (i < 0) return null;
    if (dir === 'up') {
      if (i > 0) return list[i - 1];
      return wrap ? list[list.length - 1] : null;
    }
    if (i < list.length - 1) return list[i + 1];
    return wrap ? list[0] : null;
  }

  function computeTarget(scopeId, cur, action) {
    const s = scopes[scopeId];
    const list = nodeList(scopeId);
    if (!list.length) return { node: null, why: 'empty' };

    // 1) 显式边优先：具体节点 → 通配 → 页面（page 标签）
    //    'nodeId:down' > '*:down' > 'main:down'：越具体的越先命中，
    //    页面级边只在同状态里没有更具体的写法时生效，用来做跨页面跳转。
    const edges = s.edges || {};
    const keys = ['*:' + action, String(cur ? cur.id : '*') + ':' + action];
    const curPage = (cur && cur.page) || s.page;
    if (curPage) keys.push(curPage + ':' + action);
    for (const key of keys) {
      const e = edges[key];
      if (e == null) continue;
      if (typeof e === 'function') {
        const r = e(cur, list);
        if (r === false || r == null) continue;
        if (typeof r === 'string') { const n = list.find(x => String(x.id) === r); if (n) return { node: n, why: 'edge:' + key }; }
        if (r === true) return { node: cur, why: 'edge:' + key };
      } else {
        const n = list.find(x => String(x.id) === String(e));
        if (n) return { node: n, why: 'edge:' + key };
      }
    }

    // 2) 没有边就按几何推导
    if (action !== 'up' && action !== 'down' && action !== 'left' && action !== 'right') return { node: null, why: 'notnav' };
    if (!cur) return { node: list[0], why: 'first' };
    const wrap = s.wrap === true ? { x: true, y: true } : (s.wrap || {});
    const navWrap = (action === 'left' || action === 'right') ? !!wrap.x : !!wrap.y;
    const next = s.grid ? gridTarget(list, cur, action, navWrap, s.crossRowFirst === true) : listTarget(list, cur, action, navWrap);
    return { node: next, why: next ? 'nav' : 'blocked' };
  }

  /* ---------- 渲染 ---------- */
  function paintLeave(s, node, next) {
    if (!node) return;
    if (s.focusClass && node.el) { try { node.el.classList.remove(s.focusClass); } catch (e) {} }
    if (s.onLeave) { try { s.onLeave(node, next, s); } catch (e) { console.error('[fsm] onLeave', s.id, e); } }
  }
  function paintEnter(s, node, prev) {
    if (node && s.focusClass && node.el) { try { node.el.classList.add(s.focusClass); } catch (e) {} }
    if (s.onEnter) { try { s.onEnter(node, prev, s); } catch (e) { console.error('[fsm] onEnter', s.id, e); } }
  }

  /* ---------- 栈操作 ---------- */
  function rememberKey(id) { return 'fsm:last:' + id; }
  function saveLast(id, nodeId) {
    try { localStorage.setItem(rememberKey(id), String(nodeId)); } catch (e) {}
  }
  function readLast(id) {
    try { return localStorage.getItem(rememberKey(id)); } catch (e) { return null; }
  }

  function pickEntry(s, data) {
    const list = nodeList(s.id);
    if (!list.length) return null;
    const want = (data && data.node != null) ? data.node : null;
    if (want != null) {
      const hit = list.find(n => String(n.id) === String(want));
      if (hit) return hit;
    }
    if (s.entry === 'remember') {
      const last = readLast(s.id);
      const hit = last != null ? list.find(n => String(n.id) === String(last)) : null;
      if (hit) return hit;
    }
    if (s.entry && s.entry !== 'first' && s.entry !== 'remember') {
      const hit = list.find(n => String(n.id) === String(s.entry));
      if (hit) return hit;
    }
    return list[0];
  }

  function push(id, opt) {
    const s = get(id);
    if (!s) { console.warn('[fsm] 未定义的状态', id); return null; }
    const data = (opt && opt.data) || {};
    const prev = active();
    const node = pickEntry(s, opt || {});
    const ent = { id: id, nodeId: node ? node.id : null, data: data };
    stack.push(ent);
    if (s.onPush) { try { s.onPush(node, data, prev); } catch (e) { console.error('[fsm] onPush', id, e); } }
    paintEnter(s, node, null);
    rec(id, 'push', prev ? prev.id : null, id);
    return node;
  }

  function pop(opt) {
    const cur = top();
    if (!cur) return null;
    const s = get(cur.id);
    const node = cur.nodeId != null ? nodeById(cur.id, cur.nodeId) : null;
    paintLeave(s, node, null);
    if (s && s.onPop) { try { s.onPop(cur.data); } catch (e) { console.error('[fsm] onPop', cur.id, e); } }
    stack.pop();
    const back = active();
    rec(cur.id, 'pop', cur.id, back ? back.id : null);
    if (back) {
      const bs = back.spec;
      paintEnter(bs, back.node, null);
      if (bs.onPush) { try { bs.onPush(back.node, back.data, cur); } catch (e) {} }
    }
    return back;
  }

  function replace(id, opt) {
    const cur = top();
    if (cur) {
      const s = get(cur.id);
      const node = cur.nodeId != null ? nodeById(cur.id, cur.nodeId) : null;
      paintLeave(s, node, null);
      if (s && s.onPop) { try { s.onPop(cur.data); } catch (e) {} }
      stack.pop();
    }
    const back = push(id, opt);
    rec(id, 'replace', cur ? cur.id : null, id);
    return back;
  }

  /* 外部渲染改了焦点（比如 rebuild 后恢复），同步状态机记录的节点，不重画。
     带 scopeId 时只在栈顶就是那个状态时才改——否则桌面重建会把上层面板的焦点擦掉 */
  function sync(nodeId, scopeId) {
    const t = top();
    if (!t) return;
    if (scopeId && t.id !== scopeId) return;
    t.nodeId = nodeId;
  }

  /* 按元素 id 直接跳：'scope:id'，只写 id 就是当前状态里的那个元素 */
  function goto(target) {
    const parts = String(target).split(':');
    const sid = parts.length > 1 ? parts[0] : (top() ? top().id : null);
    const nid = parts.length > 1 ? parts.slice(1).join(':') : parts[0];
    if (!sid) return false;
    if (!get(sid)) { console.warn('[fsm] 未定义的状态', sid); return false; }
    const t = top();
    if (t && t.id === sid) {
      const s = get(sid);
      const n = nodeById(sid, nid);
      if (!n) return false;
      setNode(t, s, n, 'goto');
      return true;
    }
    push(sid, { node: nid });
    return true;
  }

  /* 运行时加/改一条边，改状态图不用碰模块代码 */
  function link(scopeId, edge, target) {
    const s = get(scopeId);
    if (!s) { console.warn('[fsm] 未定义的状态', scopeId); return false; }
    s.edges = s.edges || {};
    s.edges[edge] = target;
    return true;
  }

  /* ---------- 移动 ---------- */
  function setNode(scopeEnt, s, node, why) {
    const prevNode = scopeEnt.nodeId != null ? nodeById(s.id, scopeEnt.nodeId) : null;
    if (sameNode(prevNode, node)) return false;
    paintLeave(s, prevNode, node);
    scopeEnt.nodeId = node ? node.id : null;
    if (node) saveLast(s.id, node.id);
    paintEnter(s, node, prevNode);
    rec(s.id, 'focus', prevNode ? prevNode.id : null, node ? node.id : null, why);
    return true;
  }

  function move(action) {
    const t = top();
    if (!t) return false;
    const s = get(t.id);
    if (!s) return false;
    const list = nodeList(t.id);
    if (!list.length) {
      if (s.onEmpty) { s.onEmpty(action); rec(t.id, action, null, null, 'onEmpty'); return true; }
      return false;
    }
    const cur = t.nodeId != null ? (nodeById(t.id, t.nodeId) || null) : null;
    const res = computeTarget(t.id, cur, action);
    if (res.node && !sameNode(res.node, cur)) { setNode(t, s, res.node, res.why); return true; }
    if (res.why === 'edge:*:' + action || (res.why || '').indexOf('edge:') === 0) {
      // 边指向自身且是函数形式：动作型边，认为已消费
      if (res.node === cur || sameNode(res.node, cur)) { rec(t.id, action, cur ? cur.id : null, cur ? cur.id : null, res.why); return true; }
    }
    return false;
  }

  /* ---------- 统一按键入口 ---------- */
  function key(action, e) {
    const t = top();
    if (!t) return false;
    const s = get(t.id);
    if (!s) return false;
    const cur = t.nodeId != null ? (nodeById(t.id, t.nodeId) || null) : null;

    // 动作键交给业务；返回 true 表示已消费
    if (action === 'ok' || action === 'back' || action === 'home' || action === 'menu' || action === 'prev' || action === 'next') {
      if (s.onKey) {
        const r = s.onKey(action, e, cur);
        if (r) { rec(t.id, action, cur ? cur.id : null, cur ? cur.id : null, 'onKey'); return true; }
      }
      return false;
    }

    // 方向键：先看显式边 / onKey 想不想自己处理左右（比如滑条左右是调值）
    if (s.onKey && (action === 'left' || action === 'right') && s.axis === 'value') {
      const r = s.onKey(action, e, cur);
      if (r) { rec(t.id, action, cur ? cur.id : null, cur ? cur.id : null, 'onKey'); return true; }
    }
    const moved = move(action);
    if (moved) return true;
    if (s.onKey) {
      const r = s.onKey(action, e, cur);
      if (r) { rec(t.id, action, cur ? cur.id : null, cur ? cur.id : null, 'onKey'); return true; }
    }
    // 该方向没路可走：交给业务做「顶到边界」的反馈（音效、抖动）。
    // 边界本身写在节点上（edge:'top bottom left right'），不再靠业务猜。
    if (s.onBlocked) {
      const r = s.onBlocked(action, cur);
      if (r) { rec(t.id, action, cur ? cur.id : null, cur ? cur.id : null, 'blocked'); return true; }
    }
    return false;
  }

  /* ---------- 导出状态图 ---------- */
  function dump(id) {
    const ids = id ? [id] : Object.keys(scopes);
    const out = {};
    ids.forEach(sid => {
      const s = scopes[sid];
      if (!s) return;
      const list = nodeList(sid);
      const nodes = list.map(n => ({ id: String(n.id), row: n.row, col: n.col, lvl: n.lvl, page: n.page || s.page, edge: n.edge, hasEl: !!n.el }));
      const edges = {};
      ['up', 'down', 'left', 'right'].forEach(a => {
        list.forEach(n => {
          if (s.edges && (s.edges['*:' + a] || s.edges[String(n.id) + ':' + a] || ((n.page || s.page) && s.edges[(n.page || s.page) + ':' + a]))) { edges[String(n.id) + ':' + a] = 'declared'; return; }
          if (!s.grid && (a === 'left' || a === 'right')) return;
          const wrap = s.wrap === true ? { x: true, y: true } : (s.wrap || {});
          const w = (a === 'left' || a === 'right') ? !!wrap.x : !!wrap.y;
          const tgt = s.grid ? gridTarget(list, n, a, w, s.crossRowFirst === true) : listTarget(list, n, a, w);
          if (tgt) edges[String(n.id) + ':' + a] = String(tgt.id);
        });
      });
      out[sid] = { grid: s.grid, wrap: s.wrap, entry: s.entry, nodes: nodes, edges: edges };
    });
    out.__state = { stack: stack.map(x => ({ id: x.id, node: x.nodeId })) };
    return out;
  }

  /* 当前页面标识（spec.page / 节点 page 优先），用于页面级跳转与调试 */
  function page() {
    const t = top();
    if (!t) return null;
    const s = get(t.id);
    const n = t.nodeId != null ? nodeById(t.id, t.nodeId) : null;
    return (n && n.page) || (s && s.page) || null;
  }

  window.FSM = {
    define, get, push, pop, replace, move, key, active, sync, goto, link,
    nodes: nodeList, trace, onTrace, dump, page,
    get stack() { return stack.map(x => ({ id: x.id, node: x.nodeId })); },
    get depth() { return stack.length; },
    reset() { while (stack.length) pop(); traceBuf.length = 0; },
  };
})();
