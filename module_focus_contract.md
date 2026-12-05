# module_focus_contract

> **文档优先级**：同一行为在不同段落或版本记录里说法冲突时，**以时间最新的那条为准**；历史条目只作沿革，不再代表现状。


## 1. 模块名称 / 分支 / 负责
- 模块：焦点状态机（FSM）
- 分支：`main`（本模块无独立 feature 分支）
- 负责：所有页面的「焦点在哪个元素、方向键往哪跳」

## 2. 职责范围
- 负责文件：`public/focusfsm.js`（框架本体，无依赖）
- 只读：其余模块的 DOM 结构、样式
- 接入方（本模块会改这两个文件里的按键派发与状态声明）：
  - `public/home.html`：桌面 / 控制中心 / 个性化 / 长按菜单 / 文件夹 / 图标库 / 二维码
  - `public/app.js`：音乐页的 grid、播放页、队列、全屏歌词、详情、资料库、菜单、播放列表、退出确认

## 3. 对外暴露（`window.FSM`）

| 方法 | 入参 | 返回 | 说明 |
|---|---|---|---|
| `define(id, spec)` | 状态名、定义 | spec | 声明一个状态，见第 4 节 |
| `push(id, {data,node})` | 状态名 | 当前节点 | 进入状态（压栈） |
| `pop()` | — | 上一个状态 | 退出，回到下层 |
| `replace(id, opt)` | 状态名 | 当前节点 | 换掉栈顶（平级切换） |
| `move(action)` | `up/down/left/right` | bool | 只做导航 |
| `key(action, e)` | `up/down/left/right/ok/back/home/menu/prev/next` | bool | 统一按键入口 |
| `goto(target)` | `'scope:id'` 或 `'id'` | bool | 按元素 id 直接跳 |
| `link(scope, edge, target)` | 如 `link('home','music:down','folder')` | bool | 运行时加一条边 |
| `active()` | — | `{id,node,nodeId,data}` | 栈顶快照 |
| `nodes(id)` | 状态名 | 节点数组 | 当前该状态收到的元素 |
| `trace(n)` | 条数 | 记录数组 | 最近的跳转 `{t,scope,action,from,to,why}` |
| `dump(id?)` | 状态名（可省） | JSON | 整张状态图：`dump(id)[id].nodes`，节点含 `lvl/page/edge` |
| `page()` | — | string | 当前页面标识（栈顶节点 `page` → spec `page`） |
| `sync(nodeId, scopeId?)` | 节点 id | — | 外部改了焦点后对齐记录 |
| `stack` / `depth` | — | 数组/数字 | 当前状态栈 |

`trace(n)` 每条记录：`{t, scope, action, from, to, why, page, lvl, hop?}`——`page` 是所在页面，`lvl` 是落点级数，`hop` 只在跨级时出现（如 `"1>2"`）。

## 4. 状态定义（spec）

```js
FSM.define('home', {
  from: '#plateRow .tile, #grid .tile',  // 元素选择器：自动收节点，id 取 data-focus
  root: null,          // from 的搜索根，默认 document
  autoLayout: true,    // 按元素实际位置自动分行分列；false = 按 DOM 顺序竖排
  grid: true,          // true 用二维网格导航；false 只吃上下
  wrap: false,         // true 或 {x:true,y:false}
  entry: 'first',      // first | remember | 具体节点 id
  focusClass: '',      // 有 el 的节点自动增删的 class，'' 表示由页面自己画
  edges: {             // 显式跳转，按「节点id:动作」或「页面:动作」声明
    '*:up': (cur) => { ... },   // 返回 true=已消费，字符串=跳过去，false=继续按几何算
    'music:down': 'folder',     // music 是节点 id：该节点按下 → folder
    'main:right': 'g1_0'        // main 是页面：该页里按右 → g1_0（页面级边）
  },
  onEnter(node, prev) {...},   // 进入节点（同步页面状态 + 重绘）
  onKey(action, e, node) {...},// 没被导航消费的键；返回 true 表示已处理
  onBlocked(action, node) {},  // 该方向没路了才调用（见下）
  onPush(node, data, prev) {}, // 进入这个状态
  onPop(data) {},              // 退出这个状态
});
```

### 边界（edge）标签

节点可带 `edge: 'top bottom left right'`（空格分隔任意组合），表示这个元素贴在哪几条边上。
方向键在那个方向上没有下一个节点时，`key()` 会调 `onBlocked(action, cur)`，业务在里面做反馈（音效 / 抖动），返回 `true` 表示这次按键已消费（不会再落到老分支）。

- 显式：元素写 `<div class="card" data-edge="bottom">`，`nodes()` 里读 `el.dataset.edge` 即可
- 隐式：`music.grid` 的 `nodes()` 没读到 `data-edge` 就按位置自动推——第一行 `top`、最后一行 `bottom`、行首 `left`、行尾 `right`
- 没有 `onBlocked` 的状态保持原行为（静默不消费）

```js
onBlocked: function (a, cur) {
  var dir = { up:'top', down:'bottom', left:'left', right:'right' }[a];
  if (!dir || (cur.edge || '').indexOf(dir) < 0) return false;
  sndEdge(); bumpEdge(cur.el); return true;
}
```

### 级数（lvl）与页面（page）标签

节点除了 `id`，还可以带两个标签，状态机记录与调试视图直接使用：

| 标签 | 写在哪 | 含义 | 例子 |
|---|---|---|---|
| `lvl` | 节点上 `{id,row,col,lvl:2}` | 第几级，1 起，屏幕上往下数 | 音乐主页第 0 行 tab = 1 级，货架第一行 = 2 级 |
| `page` | spec 上 `page:'main'`，或节点上 `page:'detail'`（节点优先） | 属于哪个页面 | `home` / `main` / `nowplaying` / `library` / `detail` / `menu` / `quit` |

- 记录：`FSM.trace()` 每条带 `page` 和 `lvl`；跨级时多一个 `hop:'1>2'`，就是「1 级跳到 2 级」的机器版
- 页面跳转：`edges` 可写 `'main:down': 'xxx'`，含义「当前节点页面是 main 时按下键去 xxx」。查找顺序 `*:动作` → `节点id:动作` → `页面:动作`，越具体越先命中，页面级边不会盖掉已有的单点边
- 查询：`FSM.page()` 取栈顶页面；`FSM.dump(id)[id].nodes` 每个节点带 `lvl/page/edge`

也可以不用 `from`，直接给 `nodes: ()=>[{id, el, row, col}]`（音乐页就是这么写的，因为卡片是渲染出来的）。

### 加交互的固定套路
1. 元素上写 `data-focus="唯一id"`（动态生成的元素在创建时 `el.dataset.focus = 'xxx'`）；
2. 如果它属于已有面板，什么都不用做——下一次按键就会自动出现在 `FSM.nodes(...)` 里；
3. 只有「跳法特殊」（跨面板、跨列、循环、跳到某个固定项）才需要在 `edges` 里加一行。

## 5. 全局变量
- 无全局业务变量。状态栈、trace、定义表都在 `focusfsm.js` 的闭包里。
- 唯一会写的存储：`localStorage['fsm:last:<状态名>']`，记录该状态上次停的节点 id（`entry:'remember'` 时用）。
- 调试开关：`window.__fsmDebug = true` 打开后每步打 console。

## 6. 已登记状态

| 状态 | 来源 | 说明 |
|---|---|---|
| `home` | home.html | 桌面磁贴，元素来自 `#plateRow .tile` / `#grid .tile`，第一排再按上 → 开控制中心 |
| `cc` | home.html | 控制中心 4 个点（net/bt/vol/wide），网络/蓝牙两个圆钮，音量条左右是调值 |
| `pers` | home.html | 旧个性化列表状态，已不再进入；点「个性化」直接走 `phone` 二维码 |
| `menu` | home.html | 长按菜单 6 项，上下循环 |
| `folder` | home.html | 文件夹网格，4 列不越界 |
| `icons` | home.html | 图标库 9 格，可环绕 |
| `phone` | home.html | 二维码面板，只接确认/返回 |
| `music.grid` | app.js | 音乐主页货架，第 0 行是 tab |
| `music.player` | app.js | 播放页控制栏 5 键 + 右上清单键 |
| `music.queue` | app.js | 待播清单，上下即收起 |
| `music.lyrics` | app.js | 全屏歌词，上下翻句 |
| `music.detail` | app.js | 专辑/歌单详情，动作行 + 曲目表 |
| `music.lib.cat` / `music.lib.content` | app.js | 资料库左栏 / 内容区 |
| `music.menu` | app.js | 单曲菜单 |
| `music.plist` | app.js | 播放列表（层级多，暂时整键转发给 `plKey`，待拆） |
| `music.quit` | app.js | 退出确认 |

## 6.1 鼠标磁铁（Aerial 桌面，2026-12-05 补）

- 桌面根态：`mousemove` 命中 `#plateRow .tile / #grid .tile` 时调用 `setFocus(i, true)`，焦点白框/放大态立即跟随指针；不触发 `openApp()`，必须左键点击才打开。
- 面板打开时按层级处理，不抢到面板背后的磁贴：切换器 `.swCard`、图标库 `.cand`、文件夹 `#fGrid .tile`、长按菜单 `.mItem`、控制中心 `.ccBtn/.ccWide/.ccSlider` 都支持指针悬停改焦点。
- 每次指针改面板焦点后调用 `FSM.sync(id, scope)`，scope 分别是 `cc/pers/menu/folder/icons`；桌面磁贴仍由 `setFocus` 内部 `FSM.sync(name,'home')` 对齐，保证下一次方向键从鼠标停留的节点算起。
- 控制中心入口：点击右上角状态图标区 `#status` 打开；打开后是「网络」「蓝牙」两个圆钮、音量条和「个性化」入口。点任一圆钮，网络视图只覆盖控制中心同一块玻璃（右上角面板范围），面板内左上角返回箭头回控制中心，点面板外空白关详情；点控制中心外仍按原逻辑收起。点「个性化」不再展开设置列表，直接出手机二维码。设置与遥控器视图均已移除。
- 其他鼠标操作：桌面磁贴左键打开、右键长按菜单；菜单项左键执行；图标库缩略图左键应用；文件夹项左键沿用原确认行为。
- 应用 iframe、视图页、屏保、移动模式、确认/关闭动画期间不启用桌面磁铁，避免和这些层级抢焦点。

## 7. 依赖
- `home.html`：`/focusfsm.js` 在 `/tvkey.js` 之后引入；`/views/loader.js` 之前
- `index.html`：`/focusfsm.js` 在 `/app.js` 之前引入（`app.js` 用到 `FSM`）
- 物理键 → 动作名的映射各页面自己维护（home 的 `KEY_ACT`、app 的 `KEY_ACT`），换遥控器只改映射表

## 8. 风险与边界
1. `from` 每次按键都会重新扫一遍 DOM，节点数上百时开销可忽略；但**同一帧里会调用多次**（computeTarget / nodeById），不要在里面做重活
2. 节点 id 必须唯一。重名会退化成 `id#2`，跳转对不上
3. 隐藏元素不收集（`offsetParent === null` 且没有 client rects），所以面板没打开时它的节点是空的——这是期望行为
4. `grid:false` 的列表只吃上下，左右留给 `onKey`（改值）；`grid:true` 才会左右走
5. 音乐页的状态是**按键时对齐**的（`fsmAlign`），不在各 `openXxx` 里挂钩子；所以 mode 变了但没按键时栈还是旧的，`FSM.active()` 可能滞后一次
6. `home` 的 `setFocus` 仍是渲染器（要算滚动和底板淡出），它负责把状态机记录的节点用 `FSM.sync(name, 'home')` 对齐；带 scope 参数是为了避免桌面重建时把上层（pers/cc）的焦点擦掉
7. `music.plist` 还没拆成节点，它的按键整体转给旧的 `plKey`
8. 网格上下换行有开关 `crossRowFirst`：**开启（音乐主页货架 `music.grid`）时，不管当前在第几张，换行一律落目标行第一项**；未开启的状态（桌面磁贴等）保持列对齐。实测音乐页 `g2_9→down→g3_0`、`g3_7→up→g2_0`。原因：不同货架的卡片视觉尺寸/排布不同，但节点数可能相同（都是 12），按列对上会落到一张莫名的卡

## 9. 自测方式
```
node build/check-html-js.js public/home.html      # 内联脚本语法
node --check public/focusfsm.js public/app.js      # 单文件语法
# 页面行为：起一个临时实例 + headless Edge，用 CDP 发方向键
node build/fsm-home-test.js  <调试端口> <目标端口>   # 桌面 + 控制中心
node build/fsm-panel-test.js <调试端口> <目标端口>   # 控制中心 + 个性化
node build/fsm-more-test.js  <调试端口>             # 长按菜单 / 文件夹 / 图标库
node build/fsm-music-test.js <调试端口> /music       # 音乐页
```
每个脚本最后会打印 `FSM.trace(n)`，用来核对"从哪个元素、按了什么、跳到哪个元素"。

## 10. 版本记录
- 2026-12-06 当前（个性化直出二维码）
  - 控制中心「个性化」不再进入 `pers` 状态/列表，点击直接 `openPhone()`；`#pers` 四行设置从 DOM 列表移除，`pers` 仅保留历史状态定义
  - 桌面个性化面板的壁纸、按键音效、屏幕保护、屏保内容不再显示
  - 手机入口改为「外观」页 `phone-looks.html`；手机端不再有主屏幕排序/改名/隐藏，也没有“更多”页签
  - 按键音默认 200%，屏保默认 2 分钟；服务端白名单分别放宽到 0–200 与 0/30/60/120/180
- 2026-12-06 当前（控制中心）
  - 控制中心圆钮改为「网络」「蓝牙」两个，`cc` FSM 节点为 `net/bt/vol/wide`；设置入口与遥控器相关内容保持删除
  - 网络视图新增 `ccMode`：面板矩形由 `#cc.getBoundingClientRect()` 对齐，只占右上角控制中心范围；`V.openSection('wifi'|'bt')` 直接落到对应分区
  - 面板内左上角返回箭头 + Esc 回控制中心；点面板外空白只关详情、不关控制中心
  - 蓝牙列表过滤 HID 遥控器（`MI RC` 等不再显示）；修正 `disconnected` 被 `/connected/` 误判成已连接的问题
- 2026-12-06 01:05
  - 控制中心删除「设置 / 遥控器」圆钮，只保留「网络」、音量条、个性化；`cc` FSM 删除 `set` 节点
  - Aerial 桌面删除「影视」「遥控器」两个磁贴；遥控器视图从 `views/index.json` 移除并删除 `remote.js/css`
- 2026-12-06 00:40
  - 资料库右侧加鼠标磁铁：hover `#l-content .lcard/.lrow` 写成 `LIB.zone="content"` 并同步 `music.lib.content` 的节点；不调用 `libKeepVisible`，不改变内容滚动
  - 进入资料库不动鼠标仍落左侧分类；hover 后才切内容区。键盘方向键已验证可从鼠标落点继续
  - 版本 `app.js?v=83`
- 2026-12-05 23:55
  - 音乐主页顶部胶囊最右新增 home 图标；顶部焦点行仍由 `$("#tabs .tab").concat($("#top .pill.right .tab"))` 收集，主页键自动成为第 7 项
  - Enter 走 `state.col >= 4 → topBtn.click()`，主页键点击回 Aerial；不新增 FSM 状态、不改变 `music.grid` 的货架导航
  - TV 顶栏主页键走自身 `F.zone="nav"` 的 `navEls`（三个 tab + `#navHome`），不接入 FSM
- 2026-12-05 23:35
  - Aerial 桌面新增鼠标磁铁：指针指到磁贴/面板项即改焦点，桌面不因悬停打开应用
  - 面板焦点改动后按 `cc/pers/menu/folder/icons` 作用域调用 `FSM.sync`，方向键从鼠标停留节点继续
  - 点击右上角状态区打开控制中心；控制中心「设置/网络/个性化」、个性化行、长按菜单、图标库、文件夹、切换器均补鼠标操作
  - 应用/视图/屏保/移动模式下不启用桌面磁铁；实测见 §6.1
- 2026-12-04 01:12
  - 新增 spec 开关 `crossRowFirst`：开启后网格上下换行一律落目标行**第一项**，不按列对齐。只有 `music.grid` 打开（桌面磁贴是一行，不受影响）
  - 走的是 `gridTarget(..., rowFirst)`，`computeTarget` 与 `dump()` 都传 `s.crossRowFirst === true`，状态图导出的边与实际行为一致
  - 实测 `/music`：`g2_9→down→g3_0`、`g2_0→down→g3_0`、`g1_11→down→g2_0`、`g4_3→down→g5_0`、`g3_7/g3_11→up→g2_0`、`g4_5→up→g3_0`、`g5_9→up→g4_0`；`badJump` 全量体检为空
  - 桌面回归：`home` 只有一行 5 项，行为不变
- 2026-12-04 01:05
  - 网格上下跨行改规则：目标行节点数与自己所在行不同（大磁铁 ↔ 小磁铁）时，落到目标行**第一项**；行宽相同才保持列对齐
  - 实测 `/music`：`g3_2 → down → g4_0`（推荐歌单第 3 张 → 新歌速递第 1 张）；`g4_2 → up → g3_0`；同宽行 `g2_2 → g3_2` 仍保持列
  - 影响面：全站所有 `grid:true` 状态（桌面磁贴、详情页、资料库等）统一按此规则
- 2026-12-04 00:45
  - 节点新增 `lvl`（第几级，1 起）与 `page`（页面标识）两个标签；`spec.page` 作为兜底
  - `trace()` 记录补 `page` / `lvl`，跨级时带 `hop:'1>2'`，状态机里可直接读「1 级跳到 2 级」
  - `edges` 支持页面级键 `'main:down'`，查找顺序 通配 → 节点 → 页面；新增 `FSM.page()`
  - `dump()` 的节点补 `lvl/page/edge`，`edges` 里页面级声明也标 `declared`
  - 实测：音乐主页 `g1_0→g2_0` trace 为 `page:main lvl:3 hop:"2>3"`；Aerial 主页 `page:home`；`__keylog` 快照新增 `pg/lvl`
- 2026-12-04 00:35
  - `key()` 新增 `onBlocked(action, cur)`：导航算不出下一个节点（`why='blocked'`）且在 `onKey` 也没消费时调用，供业务做「顶到边界」的反馈。消费时 trace 里记为 `blocked`
  - 节点新增 `edge` 字段（`top bottom left right`），语义是"这个元素贴在哪条边上"，取代业务自己猜「是不是最后一行」
  - 实测：`music.grid` 停在 `g5_0` 连按 ↓，trace 为 `music.grid down g5_0>g5_0 blocked`，页面响低频音 + 元素闪一圈青边
- 2026-12-03 23:40
  - 新建 `public/focusfsm.js`：状态栈 + 网格/列表导航 + 显式边 + trace + dump + goto/link
  - 桌面 5 个面板（cc/pers/menu/folder/icons）与 7 个 home 视图全部登记为状态，删掉原有的 `ccKey/persKey/menuKey/folderKey/iconsKey` 五段手写按键分支
  - 元素改成 `data-focus` 标记、按 id 成图：`tile` / `.ccBtn` / `.ccSlider` / `.ccWide` / `.pRow` / `.mItem` / `.cand` 都带上
  - 音乐页 10 个状态登记；`mode → 状态` 在按键时对齐，`state.mode = ...` 的 30 处赋值一处没动
  - 修两个实测出来的坑：网格左右用对象身份找当前项 → 改成按 id 比较；桌面重建时 `sync` 无条件改栈顶 → 加 scope 校验

- 2026-12-04 18:05
  - 新增契约级自动化用例 `test-script/e2e_contracts.py`：FSM 接口面、home/cc/pers/menu/icons 五态、`crossRowFirst`、`onBlocked`、`lvl/page` 全部真跑（CDP），53 条断言全过
  - 覆盖矩阵与未覆盖项见 `test-script/COVERAGE.md`；`link()/goto()` 目前无调用点，未单测

- 2026-12-04 19:10
  - 压测发现的接入层问题（不在 FSM 本体）：`fsmAlign()` 稳定态没给 `music.grid` 同步 nodeId，导致 state 与状态机节点不一致、方向键按旧节点算边。修在 `public/app.js`，FSM 接口行为未变
