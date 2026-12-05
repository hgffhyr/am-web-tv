# JIRA 缺陷单（TV for windows / am-web-tv）

维护规则：单文件按月滚；编号 `TV-YYMM-NNN`；状态：待定 / 已修 / 不修 / 观察。本文件同时是**写测试用例的唯一依据文档**，用例脚本在 `test/`，覆盖矩阵在 `test-script/COVERAGE.md`。

当前基线：`main` 分支，`public/index.html` → `style.css?v=44` / `app.js?v=53`。

| 环境 | 说明 |
| --- | --- |
| 运行 | `node server.js`（8787，`AM_PORT` 可改）+ `netease/node_modules/NeteaseCloudMusicApi/app.js`（3000） |
| 测试 | `python3 test-script/stub_proxy.py`（8790 替身 API）+ `chromium --headless=new --remote-debugging-port=9337 --remote-allow-origins=* --user-data-dir=/tmp/cdp-e2e` |
| 入口 | 主页 `/`（`home.html`，Aerial）、音乐页 `/music`（`index.html`） |
| 测试口径 | 脚本写好、整轮跑一遍即可，稳定复跑由测试同学执行。**禁止同时跑两个测试进程**（见 TV-2612-007） |

---

## 2026-12

### TV-2612-001｜退场 170ms 内重入，表现为「按返回退不出去」
- 严重级：P0（阻断主要交互）
- 复现：进任意 App → 按返回（此时磁贴正在 `tvReturn` 300ms 缩回、`#appHost` 在 0.18s 淡出、170ms 后才摘 `on`）→ 在这 170ms 内再触发一次打开（方向键 + Enter）。
- 期望：退场请求一旦发起，重入被拒；返回键在任何时刻都能回到主屏。
- 实际：应用壳被重新盖上，可见画面留在 App 内，用户视角就是「返回键失灵」。
- 影响范围：主页 `backHome()` / `openApp()` 退场窗口。
- 证据：`test-script/shots/home-19-return.png`（正常缩回）、探针 B3（退场锁内 Enter 不再重入）。
- 状态：已修（`fc83636`）。修法：新增 `closingApp` 退场锁，300ms 内 `openApp()` 直接返回；170ms 摘 `on`。
- 关联用例：`test-script/tv/e2e_cdp.py`「退出回桌面但磁贴缩回动画在播」「退场期重入不盖回」；`test-script/stress-test/stress.py` 第 7 步。

### TV-2612-002｜切换页面时 `/log/keys` 产生 Uncaught (in promise)
- 严重级：P2
- 复现：音乐页内按键 → 立刻按返回回主屏或刷新，`klogFlush()` 的 `fetch("/log/keys")` 在页面卸载时被拒。
- 期望：静默失败，不污染控制台（否则真错误会被噪音淹没）。
- 实际：控制台一条 `Uncaught (in promise) TypeError: Failed to fetch`。
- 影响范围：`public/app.js` `klogFlush()`。
- 状态：已修（`d6bc954`，`app.js?v=51`）。修法：补 `.catch(()=>{})`。
- 关联用例：`test-script/tv/e2e_cdp.py` 的 console error 归零断言。

### TV-2612-003｜搜索结果里按上键，焦点落在旧节点（tab 未跟着对齐）
- 严重级：P2
- 复现：音乐页 → 搜索 tab → 输入关键词 → 搜索结果列表按上键。
- 期望：焦点回搜索 tab（`#2`），`fsmAlign` 与实际焦点一致。
- 实际：视觉焦点回 tab，但 FSM 仍记在 `music.grid`，下一次方向键行为错乱。
- 影响范围：`app.js` `fsmAlign()` 未同步 `music.grid`。
- 证据：`test-script/shots/06-search-up.png`
- 状态：已修（`ba87c59`）。修法：`fsmAlign` 内同步 `music.grid` 的 row/col。
- 关联用例：`test-script/tv/e2e_cdp.py`「搜索结果上键回搜索 tab」；`test-script/stress-test/stress.py` 第 6 步。

### TV-2612-004｜单行主屏下第 10 个 App 不可见、无法聚焦
- 严重级：P2（边界；当前默认 5 个 App 不触发）
- 复现：主页控制台执行 `for(var i=1;i<=6;i++)apps.push({name:'测试'+i,color:['#333','#111'],icon:'wifi'});build();layout();`（App 数到 9 以上）。
- 期望：单行铺满后要么横向可滚动，要么明确拒绝继续添加并给提示。
- 实际：`EFFECTIVE_COLS` 上限 9，`#plateRow` 只渲染 9 块；超出的进隐藏 `#grid`（`#tv` 无 `gridmode`），用户看不到也移不到，等于数据丢失。
- 影响范围：`home.html` `EFFECTIVE_COLS` / `build()` / `metrics()`。
- 证据：`test-script/shots/bug-b1-many-apps.png`（plate 9 块 / grid 内 3 块残留）。
- 状态：观察（产品 2026-12-05 决定：暂不处理，默认 5 个 App 实际很难触发）。
- 关联用例：`test-script/probe_bugs.py` B1。

### TV-2612-005｜编辑态移动 App 后按返回：顺序已保存，且直接退出编辑态
- 严重级：P3（语义待确认）
- 复现：主页长按 Enter（600ms）进入抖动 → 选「移动」→ 方向键换位 → 按返回。
- 期望：按产品语义二选一——(a) 返回 = 取消并回滚顺序；(b) 返回 = 保存并退出编辑态（tvOS 行为）。
- 实际：顺序不回滚（`影视,Apple Music,…` 被保存），同时 `editing` 变 false，一步退出到正常态，没有「先退出移动模式、再退编辑态」的中间层。
- 影响范围：`home.html` `moveSwap()` / 返回键分支 / 编辑态状态机。
- 状态：已定（产品选 b：保存并退出，tvOS 行为）。文案已从「已取消移动」改为「已保存」，无需改逻辑。
- 关联用例：`test-script/probe_bugs.py` B5。

### TV-2612-006｜测试脚本读到旧 `app.js`，改了不生效（假失败）
- 严重级：P2（测试基建）
- 复现：改 `app.js` 但没改 `?v=` 编号 → 跑 e2e，断言按旧逻辑全挂；或 CDP 复用页面缓存 `index.html`。
- 期望：每次运行都拿磁盘最新代码。
- 实际：Chrome 对 `index.html` 启发式缓存 + iframe 内 `app.js?v=NN` 未变，测试跑的是旧脚本。
- 影响范围：`test-script/tv/e2e_cdp.py` `CDP.__init__`。
- 状态：已修。修法：`Network.enable` + `Network.setCacheDisabled(true)`；同时约定**每次改 app.js/style.css 必须同步递增 `index.html` 的 `?v=`**。
- 关联用例：所有 iframe 内断言。

### TV-2612-007｜两个测试进程抢同一个 Chromium，产生大面积假失败
- 严重级：P2（测试基建）
- 复现：`monkey.py` 还在跑（或上一轮 `e2e` 残留）时启动 `e2e_cdp.py` / `stress.py`。
- 期望：测试互斥。
- 实际：CDP 页面被 monkey 抢走（URL 变成 `/?m=<seed>`），出现「home 右移不变」「退出确认框」等 7~8 条假 FAIL；单独跑立刻全绿。
- 影响范围：测试调度。
- 状态：已修（流程约定）。跑任何用例前先 `pgrep -af "e2e_cdp|e2e_contracts|stress.py|monkey"` 清场；`pkill -f remote-debugging-port` 会误杀 shell，必须按 pid/awk 精确 kill。
- 关联用例：`test/HANDOVER.md` 运行前置检查。

### TV-2612-008｜退出后立刻 Enter 被退场锁吞掉，需再按一次
- 严重级：P3（行为说明，非缺陷待确认）
- 复现：音乐页按返回回主屏 → 300ms 内立刻按 Enter 想重进。
- 期望：要么排队重进，要么明确忽略（用户感知为「按了没反应」）。
- 实际：忽略；再按一次可进（探针 B3：`host_on_after_quick_reenter=false`、`host_on_retry=true`）。
- 影响范围：`home.html` `closingApp`。
- 状态：已修（产品选「排队重进」）。`pendingApp` 在退场锁内记录请求，300ms 解锁后自动打开；已用 `test-script/probe_reenter.py` 验证。

---

### TV-2612-009｜搜索页上键从结果区落到「搜索」按钮而不是搜索框
- 严重级：P3（新功能自测发现）
- 复现：搜索独立页 → 搜出结果 → 按 ↑。
- 期望：直接回搜索框（tvOS 的纵向只有「输入框 ↔ 结果」两层，「搜索」按钮是左右相邻）。
- 实际：落到中间的「搜索」按钮上，还要再按一次 ↑。
- 影响范围：`app.js` `spKey()`。
- 状态：已修（`app.js?v=56`）。修法：`SP.i > 1` 时 ↑ 直接归 0。
- 关联用例：`test-script/stress-test/stress.py` 第 6 步「结果区上键回搜索框」。

## 功能差异（非缺陷，进度跟踪）

对齐清单与逐项状态见 `APPLE_TV_PARITY.md`。本轮已交付：主页 5/6、音乐页 2/6、系统级 3（App 切换器）。音乐页 3（分层 push/pop）、音乐页 4（空状态插画）、音乐页 7（搜索独立页）已交付。当前清单全部完成。

### TV-2612-010 登录门禁页按返回无效
- 环境：本地 8787 / 网易云 3001，未登录
- 复现：进 Apple Music → 门禁页 → 按 Esc/Backspace
- 期望：退出登录页回桌面；实际：无反应
- 严重级：P1（进得去出不来）
- 处理：门禁期间放行 返回/Home，关闭并回主屏；未登录也不再 early return
- 状态：已修（8879f94）

### TV-2612-011 货架横向移动时整页下移
- 复现：推荐歌单第一行按 →，内容区每次往下蹭 10px 左右
- 原因：layoutPos 把滚动位移又除了一次 scl（#scroller 实际被缩放到 0.919），目标值漂移
- 处理：rect 先除 scl 拿内容坐标、再减位移；量几何时临时摘掉焦点的缩放/倾斜
- 状态：已修（8879f94）

### TV-2612-012 深处按返回一帧跳到播放列表焦点
- 复现：滚到「每日推荐」等深层货架，按返回
- 期望：Apple tvOS 式平滑滚回顶部，焦点交接有过渡；实际：一帧切
- 处理：resetGridScroll(true) 走弹簧（长距离 response 0.55，落位后回 0.42）＋ tab handoff 动画 .3s
- 状态：已修

### TV-2612-013 播放列表里按 Enter 只重开列表 / 点歌不进播放页
- 复现：主页 → 播放列表 → 选一首 → Enter（或鼠标点卡片）
- 期望：直接进播放页并从这首开始播；实际：键盘只把列表再开一次，不播
- 原因 1：fsmAlign 里 plist 与货架同级不进栈，Enter 被 grid 的 activateFocused 接走
  （已把 plist 按键提到状态机之前）
- 原因 2：embed=1 时 hideCursor 强制 nocursor，三个鼠标监听器全部早退 → PC 上点哪都没反应
  （改成只藏指针、不再禁用点击；鼠标一动指针回来）
- 原因 3：播歌时没有收起 #pl，列表层留在播放页底下（新增 closePLNow，按 DOM 判断）
- 状态：已修（app.js v59）

### TV-2612-014 搜索结果按 ↑ 一步跳回输入框
- 复现：搜索页有几条结果，按 ↑
- 期望：先回右侧搜索按钮，再按一次才回输入框（tvOS 一档一档走）；实际：直接跳输入框
- 处理：SP.i 纵向逐级 −1；←→ 也按「输入框 ↔ 按钮 ↔ 首条结果」走
- 状态：已修（app.js v60）

### TV-2612-015 搜索栏右侧是文字「搜索」
- 期望：右边只留一枚圆形搜索图标（无文字），左侧多余放大镜去掉
- 处理：`.sp-go` 改 52px 圆形图标按钮 + 焦点放大 1.06
- 状态：已修（style.css v49）

### TV-2612-016 搜索结果浏览动画生硬
- 现象：按方向键整块 scrollTop 硬跳 76px；结果铺开是瞬间出现的
- 处理：结果区改 sp-wrap + ScrollEngine 临界阻尼弹簧（response 0.4）；结果行入场
  淡入 + 8px 上浮、逐行错峰 14ms（上限 160ms）
- 状态：已修

### TV-2612-017 顶部 tab 按 ↓ 到推荐歌单时整屏上移一小段，↑ 不还原
- 复现：音乐主页焦点在顶栏「播放列表」，按 ↓ 到推荐歌单；再按 ↑ 回顶栏
- 期望：第一个货架本来就在自然位置，不该滚动，来回距离一致
- 原因：keepVisible 对第一栏也套 topPad（PAD_TOP + 标题高），算出的目标小于 0，把整屏顶上去
- 处理：`shelf === inner.firstElementChild` 时目标恒为 0
- 状态：已修（app.js v61）

### TV-2612-018 资料库进专辑 / 最近喜欢播歌没有"磁贴弹出"动画
- 复现：资料库 → 专辑 → Enter；资料库 → 最近喜欢 → 选歌 → Enter
- 期望：像 tvOS 一样从那张卡/那一行"长"到全屏；实际：只有整页 2.6% 的平移
- 处理：新增 tilePush()，按源元素矩形做 FLIP（CSS 变量 + tileIn .48s），
  detail / player / library / s-page / pl 都支持；`panelIn(id, srcEl)` 传入源。
  播放路径要先量矩形再 hideOverlays（资料库一关 rect 就是 0×0）。
  已在该层内换内容（播放页切下一首）不重复 FLIP。
- 顺带修：资料库数据异步回来后 renderLibrary 没人重画，焦点框消失
- 状态：已修（app.js v62 / style.css v51）

### TV-2612-019 资料库顶到边界没有反馈
- 复现：资料库分类栏第二个以后按 ↑、内容区最后一行按 ↓ / 最后一列按 →、列表行按 →
- 期望：像主页货架一样闷响一声 + 抖一下；实际：完全没反应
- 处理：lib.cat / lib.content 的节点显式写 edge（top/bottom/left/right），
  两个 scope 都挂 onBlocked: libBlocked（复用 sndEdge + bumpEdge）
- 状态：已修（app.js v63）

### TV-2612-020 资料库入场动画要回到今天 03:55 那版（不要横移）
- 复现：资料库 tab 按 Enter 进资料库
- 期望：像 26ae402（12-04 03:55）那版一样纯交叉淡化；实际：d53366b 起并入
  了 pushIn（整页 translateX 2.6%），整块内容被"推"进来，卡片网格显得发飘
- 处理：#library 从 pushIn/pushOut 选择器里摘出来，单独沿用 375 行的
  panelIn（.34s，--ease-page）与对称的 panelOut；内容块仍是 libIn .24s 淡入
  详情/播放页/账号/菜单/搜索页继续走 pushIn，不受影响
- 状态：已修（style.css v52）

### TV-2612-021 进入应用的动画改为退出动画的倒放
- 现状：进入是 tvPush（.46s，62% 才透明，缓动 .34,.8,.28,1）+ appIn（.44s，scale 1.025→1）
  退出是 tvReturn（.42s，40% 淡入）+ WAAPI 淡出（260ms，scale none→.99）
  两套数值不互逆，来回一趟不对称
- 处理：关键帧/时长/缓动全部取逆
  · tvPush → 0% 聚焦尺寸 1.02 → 60% 保持不透明 → 100% scale 5.6 / opacity 0 / 1.1，
    时长 .42s，缓动 (.32,.72,0,1) 取反 = (1,0,.68,.28)
  · 应用壳入场 → #appHost.entering 的 appIn：.99/0 → none/1，260ms，
    退场曲线 (.42,0,1,1) 取反 = (0,0,.58,1)；不再挂 CSS animation 到 .on（fill 会压 transition）
  · 挂壳时机从 240ms 提前到 60ms：退场时壳和磁贴是同时起步的，入场也同时起步
- 验证：入场 40 帧采样 壳 opacity 0→.30→.47→.70→.87→1、scale .99→.993→.995→.997→1，
  磁贴 scale 1.2→1.3→1.4→1.6 同步放大；退出仍 tvReturn 2.24→…、壳 op .80→0；退出后重进正常
- 状态：已修（home.html）

### TV-2612-022 资料库左栏「专辑 / 歌曲 / 最近喜欢」按到边界没有弹跳
- 复现：资料库 → 分类栏任一项，首项按 ↑ / 末项按 ↓
- 期望：像主页货架一样响一声 + 闪一圈青边；实际：只有声音，没有视觉
- 原因：libBlocked 一直在调 bumpEdge（bump class 挂得上），但 style.css 的
  bumpRing 选择器里只有 .lcard，漏了 .lcat / .lrow，class 加了也不会动
- 处理：bumpRing 选择器补 .lcat.bump、.lrow.bump（列表行顺带一起修）
- 验证：末项按 ↓ / 首项按 ↑ 时 box-shadow 走到 white 4px + 青色光晕，截图可见
- 状态：已修（style.css v53）

### TV-2612-023 进入应用的过渡太快，且先淡入一块黑再出内容
- 复现：桌面聚焦 Apple Music 按 Enter
- 期望：磁贴推近时直接接上应用界面，慢慢浮上来；实际：0.26s 一闪，中间一段黑
- 原因（两处叠加）：
  1. #appHost 底色是 #000，opacity 0→1 等于先盖一层黑；
  2. /music 自带 #splash（黑底 + logo，500ms 后淡出），embed 模式下没跳过，
     壳一上来露的就是那张黑底启动屏
- 处理（方案 B）：
  · 磁贴 tvPush/tvReturn 都放慢到 .55s；壳入/出都改成 420ms（曲线仍互为倒放）
  · 壳底色改 transparent，新增 #appHost.waiting：壳在 DOM 里但不显形
  · /music 首帧画完两帧 rAF 后 postMessage('am-ready')；桌面收到才 appHostShow()，
    900ms 兜底；第二次进入（iframe 驻留）直接 show，不等
  · /music 的 #splash 在 ?embed / ?view 下直接 remove
  · openTool 等 iframe load 后 show；backHome 里把未兑现的 appReadyWait 作废，
    避免退出后回调又把壳盖上来
- 验证：入场记录 waiting → entering（op .19 → .61 → .97 → 1，约 420ms），
  中间截图无黑帧；二次进入 0.35s 内到位；e2e_cdp 24/24 通过
- 状态：已修（home.html / app.js v64）

### TV-2612-024 资料库内容入场去掉"逐张弹"，改整块 scale .97→1
- 背景：上一版是纯 opacity 淡入（libIn .24s），用户要 tvOS 那种"整块落位感"，
  但明确不要逐张错峰（tvOS 没有逐条级联）
- 处理：libIn 改成 opacity 0→1 + scale .97→1 一条曲线 .3s，作用在 .lgrid/.llist 整块；
  transform-origin:50% 0（首行原地不动、向下微微展开，不整块上蹿）
- 关键：必须用独立的 scale 属性，不能用 transform —— .lgrid/.llist 的 transform
  归 ScrollEngine（竖向位移），动画去碰它会跟位移抢，表现为内容跳回顶部
- 验证：切分类时 scale .97 → .9946 → .9986 → 1，opacity 0 → .82 → .95 → 1，约 300ms；
  e2e_cdp 24/24
- 状态：已修（style.css v54）

### TV-2612-025 进推荐歌单时闪一帧音乐主页
- 复现：音乐页 → 推荐歌单 → 选中任一歌单按 Enter
- 现象：磁贴 FLIP 刚结束，整页又淡入一遍，中间露出底下货架（看起来像闪了一帧主页）
- 原因：tilePush 演完（520ms）会摘掉 .tilepush，此时 #detail.on 的默认
  pushIn 从 0% 重新起播（opacity 0 → 1、translateX 2.6%，340ms）。
  逐帧记录证实：689ms 时 animationName 从 tileIn 变 pushIn、opacity 掉到 0.37
- 处理：FLIP 收尾时改挂 .settled（`#detail.settled.on` 等 5 个层 animation:none!important），
  把默认动画钉死；panelIn 里只有 !wasOn（真正的新一次打开）才摘 .settled，
  panelOut 落地时也一并摘掉，下一次从非磁贴来源打开仍走 pushIn
- 验证：入场 tileIn → 566ms 起 on settled / animation none / opacity 1，不再二次淡入；
  返回后再进仍走 tileIn；e2e_cdp 24/24
- 状态：已修（app.js v65 / style.css v55）

## TV-2612-026 从分类栏进右侧内容区，内容整块重刷
- 现象：资料库左栏停在「专辑」按 → 进右侧时，网格淡入+缩放重播一遍（"从红框进绿框就刷新"）。
- 根因：`music.lib.cat.onEnter` 无条件 `renderLibrary()`。进入内容区时 `fsmAlign()` 收栈重建（`FSM.pop()` → 再 push），重入同名 scope 触发 `onEnter` → 重建 DOM → `.lgrid/.llist` 的 `libIn` 从 scale .97 / opacity 0 重播。
- 修法：`onEnter` 里比对 `LIB.cat === cat && LIB.drawn === cat`，是同一个分类就直接返回，不重建、不清 r/c；`renderLibContent()` 里写 `LIB.drawn = LIB.cat`。真正切分类（↑↓）才重建。
- 验证：→ 进内容区 op/scale 恒 1、无 childList 变更；← 回分类栏同样不重建；↓ 换分类仍 libIn .97→1。e2e 24/24。app.js → v66。

## TV-2612-027 资料库按左键右侧内容整块刷新
- 现象：在「专辑 / 歌曲 / 最近喜欢」里按 ←，右侧内容又一次淡入+缩放（= 重刷）。
- 根因同上一条：任何一次误调的 `renderLibrary()` 都会重建 `#l-content` 的 `.lgrid/.llist`，`libIn` 跟着重播。只守住 `onEnter` 不够，左键回退路径仍能碰到重建。
- 修法（防御性）：`renderLibContent(force)` 加「内容签名」——分类 + err/loading + 条目数 + 全量 id 哈希；签名相同且容器已有子节点就直接返回，不动 DOM，`libIn` 不重播。数据真变了（喜欢/取消喜欢、切分类、加载完成）签名变，照常重建。
- 验证：→← 反复进出内容区，`#l-content` 零 DOM 变更、无 libIn；↓ 换分类仍 libIn（.97→1）；e2e 24/24。app.js → v67。

## TV-2612-028 搜索页滚动停在半行，磁贴显示不全
- 现象：搜索结果多于 8 条时往下走，视口顶部停在一行中间，最上面那条只露出封面的一小条（截图里就是半个磁贴）。
- 根因：`spKeepVisible()` 只做「贴边就滚」：`target = vh - h - y / -y`，滚动位置是任意值，视口顶部和行边界没对齐。
- 修法：改成整行对齐（tvOS 列表语义）。用相邻两行 `offsetTop` 差算 `step`，`fit = floor(vh/step)` 算一屏能放几整行；视口顶部按行号取整（`round(-pos/step)`），目标在上方就贴顶、在下方就贴底，再 `setTarget(-row*step)`，并夹到 `maxRow` 防止越界。
- 验证：14 条结果下逐行下移，transform 全是 -82 的整数倍（-76→-158→-240→…→-568，行高 76 + 间距 6），每行完整可见；回上同样对齐；e2e 24/24。app.js → v68。

## TV-2612-029 歌单详情的曲目区加入场落位动画
- 需求：截图绿框圈住歌单详情的曲目列表区，要求这一块也有弹出动画。
- 做法：`@keyframes trkIn{from{opacity:0;scale:.97}to{opacity:1;scale:1}}`，`#detail.on .tracks{animation:trkIn .3s var(--ease-page) both;transform-origin:0 0}`。与资料库 `libIn` 同一条曲线、同一档 0.97→1，整块一起动、不逐行错峰（tvOS 语义）。从左上角起落，像从第一行"长"出来。
- 关键坑：只能用独立的 `scale` 属性，#d-inner 的 transform 归弹簧滚动，碰它会按方向键时整块跳动。动画挂在 `.tracks` 上，`#detail` 每次 `.on` 才起播，滚动/换焦点/画焦点都不会重播。
- 验证：开场 opacity 0→.31→.82→.97→1、scale .97→.9946→.999→1（约 320ms）；↓×4 无二次 animationstart；关掉重开再播一次；reduced-motion 下关闭。e2e 24/24。style.css → v56。

## TV-2612-030 退出到桌面时闪一帧音乐主页
- 现象：在音乐主页按返回退出，应用壳缩小淡出的过程中，壳里会短暂出现一帧完整的音乐主页。
- 根因：音乐页退场是 `#stage.leaving`（opacity → 0，约 300ms），但 `goHomeSoft()` 在发完 `am-home` 后只等 260ms 就 `resetLeave()`。宿主把壳收回要 420ms，于是 0.5s 左右 `#stage` 恢复不透明，而壳还在淡出（实测 host opacity 0.71→0.20），中间那 200ms 就是那一帧主页。
- 修法：退场不再自己撤淡出，改成宿主握手 —— `appHostShow()` 里给 iframe `postMessage('am-show')`，音乐页收到才 `resetLeave()`；原定时器从 260ms 拉到 1600ms 只作兜底（防止消息丢了永远黑屏）。
- 验证：退出全程 `#stage` opacity 稳定 0，host 0.71→0→移除，无回弹；重进 `#stage` opacity 1、`leaving` 已清。e2e 断言同步改为"退出过程 stage 不回弹"（原断言要求退出后立刻没 leaving，与新的握手契约冲突）。e2e 24/24。app.js → v69，home.html 同步。

## TV-2612-031 搜索结果区改成整块弹出（对齐资料库）
- 需求：截图红框圈住搜索结果区，要求"改成弹出动画，像资料库一样"。
- 原状：`.sp-wrap` 只有 `spWrapIn` 纯淡入（.26s），而且每行还有 `spRowIn`（淡入 + 8px 上浮、14ms 错峰），整块没有落位感，还是一行行涌出来。
- 改法：`spWrapIn` 改成 `opacity 0→1 + scale .97→1`、`.3s var(--ease-page)`、`transform-origin:50% 0`；删掉 `.sp-row` 的 `spRowIn` 与 JS 里的 `animation-delay` 错峰。仍然用独立的 `scale` 属性 —— `.sp-wrap` 的 transform 归弹簧滚动。
- 踩坑：一开始新加了同名 `@keyframes spIn`，结果和启动页 logo 的 `spIn` 撞名（会连带改掉 splash 的缩放入场），而且 `.sp-wrap` 上后写的 `animation:spWrapIn` 把我那条覆盖掉了，实测 animationName 还是 spWrapIn、scale 恒 none。最后直接改原有 `spWrapIn`，不再新造名字。
- 验证：opacity 0→.14→.53→.82→1、scale .97→.974→.986→.995→1（约 300ms），整块一起动；`.sp-row` animationName 为 none；↓ 不重播。e2e 24/24。style.css → v57、app.js → v70。

### TV-2612-032｜Windows 模式下右键在输入框里也被吞（弹不出系统菜单）
- 严重级：P2
- 复现：Windows 模式，光标进输入框（搜索框）→ 右键。预期弹系统菜单/可粘贴，实际被吞，什么也不弹。
- 原因：`input-mode.js` 的 `contextmenu` 处理先 `preventDefault()` 再判 `editable(target)`，顺序反了。
- 修法：先判 editable，命中就直接 return，不 prevent 不 stop。
- 验证：`win/win_mode_cases.py` W-12 通过（`defaultPrevented === false`）。

### TV-2612-033｜Windows 模式进应用仍加 `nocursor`，光标被藏掉
- 严重级：P1（Windows 模式核心体验）
- 复现：Windows 模式点磁贴进音乐/影视 → 光标消失，鼠标没法用。
- 原因：`home.html` 的 `openMusic` / `openTool` 无条件加 `nocursor`，只在 `backHome` 摘掉；Windows 模式没有分支。
- 修法：新增 `setNoCursor(on)`，Windows 模式一律不加（`nocursor` 只留给 TV 模式）。
- 验证：`win/win_mode_cases.py` W-15 通过（进应用后 `body` 无 `nocursor`）；TV 套 T-06b 仍通过。

### TV-2612-034｜8787 被旧 TV 版占用时，Orange 静默蹭旧后端（页面旧、天气 404）
- 严重级：P1（装完直接是错的界面）
- 复现：旧版 Aerial TV 还在跑 → 双击 Aerial TV Orange → 启动器发现 8787 已有监听就 `reusing`，不拉自己的 `server.js`。结果：页面是旧版 public、`/json/weather` 直接 404，用户以为新功能没做。
- 原因：`tools/launcher.cs` 只做 `PortOpen(8787)` 判断，没有验证监听方身份；两版端口口径相同。
- 修法：`server.js` 的 `/json/ping` 返回加 `app:"orange"` 标记；启动器新增 `PingIsOrange()`，已有监听但标记不对时弹窗「先退出旧版 Aerial TV」并退出，不再蹭后端。
- 验证：本地 Windows 实测——旧版在跑时弹窗并退出；旧版退出后 `/json/ping` 返回 `{"ok":true,"app":"orange","ver":"1.1.0"}`，`/json/weather` 返回真实定位气温。

### TV-2612-035｜`launcher.cs` 用了不存在的 WebView2 API，真机编译直接挂
- 严重级：P0（编译不过，等于没有安装包）
- 复现：Windows 机器 `csc` 编 `tools/launcher.cs` → `CS1061: CoreWebView2 不包含 AddScriptToExecuteOnDocumentCreated`。
- 原因：`launcher.cs` 之前只在云主机写过、从未真正编译；该 API 真名是 `AddScriptToExecuteOnDocumentCreatedAsync`。
- 修法：改成 `AddScriptToExecuteOnDocumentCreatedAsync(...)`（不 await）；编译统一带 `/codepage:65001`，否则源码里的中文提示会变乱码。
- 验证：`build\AM-TV.exe` 编译通过；装完起服务、页面加载 `ok=True`、音乐页拉到真实网易云数据。

---

# 测试点总表（截至 2026-12-05，orange 分支基线 app.js?v=76 / style.css?v=57）

> 本节把**历次对话里提过的全部问题与需求**收成全量测试点，作为验收清单；单条细节在上面对应缺陷单里，脚本在 `test-script/`。
> 标记：✅ 有自动断言 ｜ ⬜ 仅人工 ｜ ⛔ 已作废（口径被更新覆盖）。
> **凡与本文件早前描述冲突的，一律以本节"最新口径"为准。**

## A. 历史缺陷回归点（TV-2612-001 ～ 031）

| 编号 | 现象 | 测试点 | 覆盖 |
| --- | --- | --- | --- |
| 001 | 退场 170ms 内重入退不出去 | 返回后 170ms 内再进：停在桌面，壳不盖回 | ✅ |
| 002 | `/log/keys` Uncaught (in promise) | 切页全程 console 零 error | ✅ |
| 003 | 搜索结果上键落旧节点 | 结果区 ↑ 回搜索 tab，FSM 与视觉一致 | ✅ |
| 004 | 第 10 个 App 不可见 | 单行 10 个磁贴：可滚或明确提示（当前观察） | ✅ 探针 |
| 005 | 编辑态移动后返回语义 | 返回=保存顺序并退出编辑态 | ✅ 探针 |
| 006 | 测试读旧 app.js 假失败 | 改 JS/CSS 必须升 `?v=`，脚本禁缓存 | ✅ 约定 |
| 007 | 两进程抢 Chromium | 跑前清场，禁并行 CDP | ✅ 流程 |
| 008 | 退出后立即 Enter 被吞 | 300ms 内 Enter 排队或明确提示 | ✅ |
| 009 | 搜索页上键落「搜索」按钮 | 先回搜索按钮，再 ↑ 回输入框 | ✅ |
| 010 | 登录门禁返回无效 | 门禁页 Esc 回桌面 | ✅ |
| 011 | 货架横移整页下移 | 第一行 →×N，纵向位移恒 0 | ✅ |
| 012 | 深处返回一帧跳播放列表 | 弹簧回顶 + tab 焦点交接有过渡 | ✅ |
| 013 | 播放列表 Enter 只重开列表 | Enter/点击直接进播放页并播 | ✅ |
| 014 | 搜索结果 ↑ 一步跳回输入框 | 逐级返回，不跨层 | ✅ |
| 015 | 搜索栏右侧文字「搜索」 | 只有圆形图标，无文字 | ✅ |
| 016 | 搜索结果浏览动画生硬 | 弹簧滚动，行不逐条涌出 | ⬜ |
| 017 | tab ↓ 整屏上移不还原 | ↓→↑ 往返一致，首屏不滚 | ✅ |
| 018 | 资料库无磁贴弹出 | FLIP 从源矩形长到全屏 | ✅ |
| 019 | 资料库边界无反馈 | 闷响 + 青边闪 | ⬜ |
| 020 | 资料库入场要 03:55 版 | 纯交叉淡化，无 translateX | ⬜ |
| 021 | 进入动画=退出倒放 | 关键帧/时长/缓动互为逆 | ⬜ |
| 022 | 左栏边界无弹跳 | `.bump` 的 box-shadow 真动 | ⬜ |
| 023 | 进入过渡太快先黑一帧 | 推近与浮现同时起步，无黑帧 | ✅ |
| 024 | 资料库内容逐张弹 | 整块 scale .97→1，零错峰 | ⬜ |
| 025 | 进推荐歌单闪一帧主页 | 无二次 pushIn | ✅ |
| 026 | 分类栏进内容区整块重刷 | 进内容区 opacity/scale 恒 1 | ✅ |
| 027 | 资料库按左键整块刷新 | 零 DOM 变更 | ✅ |
| 028 | 搜索滚动停半行 | 位移为行高整数倍 | ✅ |
| 029 | 歌单曲目区无落位 | `.tracks` 整块 0.97→1，↓ 不重播 | ✅ |
| 030 | 退出到桌面闪一帧主页 | 退出全程 stage 不回弹 | ✅ |
| 031 | 搜索结果区改成整块弹出 | `.sp-wrap` 整块弹出，行无动画 | ✅ |

## B. 更早历史行为回归点（H-01 ～ H-46）

| 编号 | 测试点 | 覆盖 |
| --- | --- | --- |
| H-01 | FSM push/pop/replace/move 后 depth 与 stack 一致，dump 与 nodes 同数 | ✅ |
| H-02 | 视图即栈：返回后按键立即可用，不卡死不串页 | ✅ |
| H-03 | 同宽行保持列，跨行宽一律落首项 | ✅ |
| H-04 | 内容区 ↑ 统一回播放列表 tab，仅推荐歌单栏生效 | ✅ |
| H-05 | 返回三层：内容行→tab 行→退出询问；列表页只收列表 | ✅ |
| H-06 | 退出询问只在播放列表；连按两次不弹确认 | ✅ |
| H-07 | 边界走 onBlocked 记 blocked，不越界 | ✅ |
| H-08 | 不可用项置灰且焦点跳过 | ✅ |
| H-09 | trace 带 page/lvl/hop，支持页面级 goto | ✅ |
| H-10 | 快速连按方向键焦点不出屏 | ⬜ |
| H-11 | 退场锁：重入排队，不吞键 | ✅ |
| H-12 | 进应用 nocursor 生效（含 iframe），回桌面恢复 —— **仅 TV 模式** | ✅ |
| H-13 | Top Shelf 随焦点换内容，开面板时让位 | ✅ |
| H-14 | 视差：卡片 ±3°/2°，列表行 ±1.5°/0.8° | ✅ |
| H-15 | 控制中心：首排 ↑ 开、4 圆点、音量条左右改值 | ✅ |
| H-16 | pers：宽条 Enter 开、≥5 行、上下换行 | ✅ |
| H-17 | 长按菜单 6 项、上下循环 | ✅ |
| H-18 | 图标网格 9 格、左键环绕 | ✅ |
| H-19 | App 切换器：长按 Home 开 / Home·返回关 / Enter 切 | ⬜ |
| H-20 | 单行主屏 + 长按抖动编辑 + 换位 FLIP | ⬜ |
| H-21 | 磁贴进入应用 —— **单击即进入（原"双击"作废）** | ✅ |
| H-22 | 待播清单 .86 弹出、换页交叉淡化、切卡弹簧 | ⬜ |
| H-23 | 下一首→清单键焦点交接 0.26s | ⬜ |
| H-24 | 歌单切卡弹簧、无逐条级联 | ⬜ |
| H-25 | 歌单详情竖向弹簧 | ⬜ |
| H-26 | 歌词：先跳键位再全屏、退出回下一首、背景取封面 | ⬜ |
| H-27 | 全屏页不被底层压暗、统一交叉淡化 | ⬜ |
| H-28 | 资料库跟随式滚动、切分类整块淡入、边界 bump | ✅/⬜ |
| H-29 | 当前播放写服务端，重开仍是这首 | ✅ |
| H-30 | 激活统一 keydown、播放页左右导航、按下态 | ✅ |
| H-31 | 空状态插画（音乐页 3、4） | ⬜ |
| H-32 | 搜索独立全屏页、分层 push/pop 不串层 | ✅ |
| H-33 | 3s 心跳看门狗；关窗连带停 node | ⬜ |
| H-34 | `/json/ping`、`/alive` SSE、`/minimize`、`/aerial/show` 契约 | ✅ |
| H-35 | 自带 WebView2，不起 Edge、不弹气泡 | ⬜ |
| H-36 | SplashForm 过渡层 + 图标 | ⬜ |
| H-37 | F11 拦截不退化 | ✅ |
| H-38 | 右下角淡条 900ms，错误才落底部 | ⬜ |
| H-39 | 按键音 + 音量、2.5x 增益 | ⬜ |
| H-40 | 静默光标落右下角、400ms 兜底、nocursor 挂 html | ⬜ |
| H-41 | 回桌面放行鼠标与 Win 键、Alt+1 调试 | ⬜ |
| H-42 | 未登录只见扫码门禁 | ✅ |
| H-43 | console 零 error、零 unhandled rejection | ✅ |
| H-44 | 77 步逐格压测 0 失败 | ✅ |
| H-45 | Monkey 长跑不崩 | ✅ |
| H-46 | 帧率/内存无退化 | ⬜ |

## C. 本轮 Windows / Orange 测试点（O-01 ～ O-15）

| 编号 | 测试点 | 覆盖 |
| --- | --- | --- |
| O-01 | 默认 Windows：光标常显、键盘原生、无钩子 | ✅ |
| O-02 | Alt+2 单键互切，切换=重启，切完直接进音乐 | ⬜ |
| O-03 | Alt+1 保持调试模式，语义不变 | ⬜ |
| O-04 | 记住上次模式 | ⬜ |
| O-05 | 左键确定、右键逐层返回、主页顶层右键回桌面 | ✅ |
| O-06 | 悬停即焦点，离开即无焦点，禁自动吸附 | ✅ |
| O-07 | 长按左键 600ms 出菜单且吞掉松手 click | ✅ |
| O-08 | 空格=播放/暂停，输入框内不抢 | ✅ |
| O-09 | 滚轮只滚音乐内容，桌面不做事 | ✅ |
| O-10 | 滚动中指针经过元素依次成焦点 | ✅/⬜ |
| O-11 | F11 不放行、Ctrl+R/F5/Ctrl+P 禁止 | ✅/⬜ |
| O-12 | 系统标题栏 + 每次最大化 + 连任务栏盖住，离开即还原 | ⬜ |
| O-13 | 屏保只在 Aerial 前台且静止时进；切走立即收 | ⬜ |
| O-14 | 单实例，与 TV 版互斥 | ⬜ |
| O-15 | 独立安装包、带 Orange、不覆盖 TV 版 | ⬜ |

## D. 可可兔测试点（K-01 ～ K-07）

| 编号 | 测试点 | 覆盖 |
| --- | --- | --- |
| K-01 | 磁贴存在，仅 Windows 模式；TV 模式整块隐藏 | ✅ |
| K-02 | 不内嵌，发 `am-open-external` 交给宿主 | ✅ |
| K-03 | 启动动画放完再跳 | ✅ |
| K-04 | 宿主开无边框全屏窗口，任务栏收起 | ⬜ |
| K-05 | 打开前暂停后台音乐；关窗后保持暂停 | ⬜ |
| K-06 | 仅 keke2/keke1 白名单 https 放行 | ⬜ |
| K-07 | 打不开弹「用默认浏览器打开吗」 | ⬜ |

## E. 冲突与作废口径（统一以"最新"列执行）

| 项 | 旧口径 | 最新口径 |
| --- | --- | --- |
| 模式切换 | Alt+1 回 Windows / Alt+2 进 TV / Alt+3 调试 | 仅 Alt+2 互切；Alt+1=调试；Alt+3 不存在 |
| 切换方式 | 热切换不断音乐 | 重启进程，停播放，重启后直进音乐 |
| 鼠标语义 | 双击才进应用；进应用即收光标 | 单击即确定；Windows 模式光标常显 |
| 光标 | 默认锁死隐藏，Alt+1 放出 | 仅 TV 模式隐藏；Windows 模式常显 |
| 窗口 | 无边框 kiosk 全屏，锁鼠标/Win 键 | 系统标题栏 + 每次最大化 + 藏任务栏（沉浸） |
| 窗口位置 | 记忆上次位置尺寸 | 不记忆，每次最大化 |
| 空格 | 空格=确定 | 空格=播放/暂停 |
| ↑↓ | ↑↓ 调音量 ±2 | 纯导航；音量用系统键/控制中心 |
| 滚轮 | 滚轮调音量 | 滚内容，仅音乐界面；桌面不做事 |
| Ctrl+滚轮 | 曾要特殊处理 | 不处理 |
| F11 | 曾讨论放行全屏 | 继续禁用 |
| 应用名 | 可可豆 | 可可兔（keke2.app） |
| 可可兔可见性 | 两模式都有 | 仅 Windows；TV 整块隐藏 |
| 可可兔关窗 | 未定 | 音乐保持暂停，不续播 |
| 分支 | orange 定期 merge main | 完全不合并；main 只读（仅 jira MD） |
| 屏保 | 到点即进 | 仅 Aerial 前台且静止才进 |

## F. 缺口（无自动化）

1. 全部宿主行为：O-02/03/04/12/13/14/15、K-04～K-07、H-33/H-35/H-36/H-38～H-41。
2. 动画对称性与闪帧类：021、016、018、020、022、024、H-22～H-27——现只断言"无二次动画/无回弹"。
3. 边界音效与视觉反馈：019、022。
4. `stress.py` 77 步尚未覆盖 Windows 模式与可可兔磁贴。
5. 上表 B 组 H-19～H-31 中可自动化的部分（切换器、待播清单、歌词落点）仍待补脚本。
