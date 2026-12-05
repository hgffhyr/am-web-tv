# module_appletv_contract.md

> 文档优先级：同一行为多处冲突时，以时间最新的版本记录为准。

## 1. 模块名称 / 分支 / 负责对话
- 模块：Apple TV 应用（tvOS 风格影视浏览 + 播放器界面）
- 分支：`feature/apple-tv`（从 `main` 拉出；**main 只读**，不直接写业务代码）
- 负责对话：Apple TV 应用 UI 阶段（本轮只做界面，不接后端）

## 2. 职责范围
负责（可改）：
- `public/appletv.html`（结构）
- `public/appletv.css`（样式与动画令牌）
- `public/appletv.js`（占位数据、焦点、播放器模拟）
- `test-script/atv-check.js`（CDP 自测，10+ 断言）
- 本文档

只读不可改：
- `public/focusfsm.js`、`public/tvkey.js`、`public/home.html` 的既有逻辑（本模块只在 apps 数组加一行）
- `public/app.js`、`public/style.css`、`public/views/*`、`netease/`、`server.js`
- `module_shell_contract.md`、`module_focus_contract.md` 描述的行为

## 3. 对外暴露
### 3.1 `window.ATV`（页面内全局，供后续接后端调用）
```js
ATV.play({
  id: 'tt123', title: '片名', subtitle: '第 1 集 · 名字',
  duration: 3120,                 // 秒，缺省 3120
  colors: ['#0a2b34', '#175d63'], // 占位画面配色
  src: 'https://.../index.m3u8'   // 传了就切到真 <video>，不传走模拟时钟
});
ATV.close();
ATV.tab('search');        // watch | library | store | search
ATV.hero(1);              // 切主视觉到第 2 部
ATV.search('海');         // 切到搜索并填词出结果（不抢焦点）
ATV.list();               // 当前待播 id 数组（副本）
ATV.state(); // {open, playing, t, dur, zone, tab, hero, ep, epT, subs, audio}
```
- 不传 `src` 时播放器用模拟时钟 + 渐变占位画面，界面可完整验证。
- 传 `src` 时隐藏占位层、显示 `#pv`，播放器控件仍由本模块接管（进度读 `video.currentTime` 的对接工作留到后端阶段）。

### 3.2 URL 参数（仅调试）
| 参数 | 作用 |
| --- | --- |
| `?player=1` | 首屏后直接进播放器（截图用） |
| `?detail=1` | 首屏后直接开详情 |
| `?tab=search&q=海` | 直接进搜索分区并填好关键词 |
| `?hero=1` | 主视觉切到第 N 部 |
| `?focus=rail:0:1` | 把焦点定到分区/行/列 |

### 3.3 页面路由
- `GET /appletv.html` → 本应用整页（在应用壳 iframe 中打开）

## 4. 全局变量
- 无跨模块全局变量。
- 持久化 1：`localStorage['atv.progress']`，结构 `{ [itemId]: 秒 }`，用于电影进度与「继续观看」的整片百分比。
- 持久化 2：`localStorage['atv.episode']`，结构 `{ [itemId]: { no, t } }`，剧集按「集」记进度；进入详情/播放时优先回到这一集这一秒。
- 持久化 3：`localStorage['atv.watchlist']`，结构 `["itemId", ...]`，用于「我的待播」（详情页加入/移除）。
- 以上三个 key 只归本模块，其他模块不要读写。
- 依赖 `window.TVKey`（按键归一）与 `public/vendor/hls.min.js`（接真源时用）。

## 5. 依赖清单
- `module_shell_contract.md`：应用壳、iframe 承载、`openTool(url,name)` 入口
- `module_focus_contract.md`：按键归一后的动作名（up/down/left/right/ok/back/playpause）
- 说明：本页**没有接入 `FSM`**，与 `public/netflix.html` 同一做法——单页内用 `F.zone` 分区模型（nav / hero / rail / search / sgrid / detail / deps / player / psheet / popt）。原因是货架是横向滚动容器，FSM 的几何扫描拿不到屏外卡片位置；如需统一，后续单开任务迁移。
- 搜索分区是整页布局：`body.naked` 隐藏 hero（资源库同理），输入框由物理键盘输入，`↑/↓/OK/返回` 仍走统一按键归一；`Backspace` 在输入框内被 TVKey 映射成 `back`，本模块拦截为删字。

## 6. 修改范围与风险
### 6.1 共享文件变更申请（已获本轮授权）
新增应用必须动两处共享配置，按规范在此登记：
| 文件 | 变更 | 理由 |
| --- | --- | --- |
| `public/home.html` | `apps` 数组插入 1 行：`{ name:'Apple TV', icon:'appletv', href:'/appletv.html' }`；`ICONS` 增加 `appletv` 图标 | 文件内注释指定的「加一个应用」唯一入口 |
| `public/apps.json` | 增加同名条目 | 手机控制台的排序/列表数据源，需与 home.html 同步 |

风险点：
1. 两处应用清单必须同步，否则桌面有磁贴、手机端没有（或反之）。
2. 磁贴总数变 6，`EFFECTIVE_COLS` 自适应为 6，仍单行；超过 9 个才折行。
3. `appletv` 图标是 SVG `<text>` 实现（tv 字标），字体缺失时可能回退成系统字，视觉略有差异。

### 6.2 播放器边界
1. 现在没有真实片源：进度、缓冲、时长都是模拟值，拖动/快进只改本地时间。
2. 退出播放会把进度写进 localStorage；同一部片再次进入从上次位置继续。
3. 控件 3.2s 自动隐藏；暂停时常驻；下拉信息层打开时上下控制层整体让位。
4. 无 DRM、无字幕轨、无音轨切换，相关入口只出提示条。
5. `Escape/Backspace` 退出播放；应用壳返回由外壳负责。
6. 剧集播完自动接下一集（1.6s 后），信息层首行为「下一集」；进度按集存在 `atv.episode`，退出再进回到该集该秒。
7. 信息层行可用 ↑↓ 走位；字幕/音频行 OK 打开右侧二级选项（`#pOpt`），选中后回写行值并 toast；`←`/返回关闭二级层。播放器内加 `#pScrim` 遮罩，信息层打开时压暗画面。

### 6.3 主视觉轮播
1. `HEROES` 为 3 部重点片，9s 自动换一次；播放器或详情打开时暂停轮换。
2. 换片只改文案/配色并做 620ms 淡入（复用 Apple 曲线），不做整屏滑动。
3. 圆点居 hero 底部中间，仅作指示，不参与焦点链。

## 7. 版本记录
- 2026-12-05（第三版：按集进度 + 播放器选项层）
  - 剧集按「集」记进度：新增 `localStorage['atv.episode'] = { id:{no,t} }`，退出再进回到该集该秒；整片百分比由 `overall()` 折算，`atv.progress` 继续承载整片秒数（电影）
  - 详情层：「继续播放 · 第 N 集」按钮、剧集列表当前集高亮 + 缩略图底部进度条 + 「观看中」标签；从播放器返回时重画详情
  - 继续观看宽卡副标题改为「第 N 集 · 还剩 M 分钟」，按当前集剩余计算
  - 播放器信息层：↑↓ 在行间走位；字幕/音频行打开右侧二级选项（关闭/中文/English、全景声/立体声/原声），选中回写并 toast；`#pOpt` 打开时底部信息层让出 27vw，新增 `#pScrim` 压暗画面
  - 自测：`test-script/atv-check.js` 扩到 24 项，**24/24 通过**（新增按集回写、字幕二级选项）
- 2026-12-05（第二版：前端功能完善）
  - 主视觉：`HEROES` 三部片 9s 自动轮播 + 底部圆点；播放器/详情打开时暂停轮换；`?hero=N` 调试
  - 搜索：整页布局（隐藏 hero）、输入框实时过滤（片名/简介/年份/「剧集」「电影」）、结果网格按视觉行支持方向键走位、回车进详情；`Backspace` 删字；`?tab=search&q=` 调试
  - 资料库：整页 + 页面标题；「我的待播」真实读写 `atv.watchlist`，详情按钮在「加入待播／已在待播」间切换，空态给引导文案
  - 继续观看：宽卡补「第 1 集 · 还剩 N 分钟」副标题与进度条；待播卡片显示时长/集数，不显示剩余
  - 播放器：剧集播完自动接下一集（1.6s），信息层新增「下一集」行；`ATV.state()` 增加 `tab/hero/ep`
  - 顶栏：页面上滚 24px 后变毛玻璃实底（`#nav.solid`）
  - 自测：`test-script/atv-check.js` 扩到 21 项，**21/21 通过**（新增轮播、搜索输入/网格/详情、待播持久化、资料库、自动连播）
- 2026-12-05（第一版）
  - 新建应用：`public/appletv.html` / `.css` / `.js`，桌面加入「Apple TV」磁贴
  - 界面：顶栏四个分区（立即观看/资料库/商店/搜索）、Hero 主视觉、继续观看 + 热门剧集 + 热门电影 + 为你推荐四排货架、详情层（8 集列表）、播放器（标题层、进度条、6 键控制、下拉信息层、暂停/快进角标）
  - 动画令牌沿用 `--dur-focus .28s cubic-bezier(.32,.72,0,1)` / `--dur-page .34s`，`prefers-reduced-motion` 全关
  - 自测：`test-script/atv-check.js` 13/13 通过（首屏、分区切换、货架焦点、详情、播放、暂停、快进、信息层、返回、无异常）
