# module_appletv_contract.md

> 文档优先级：同一行为多处冲突时，以时间最新的版本记录为准。

## 1. 模块名称 / 分支 / 负责对话
- 模块：Apple TV 应用（tvOS 风格影视浏览 + 播放器 + 真实片源接入）
- 分支：`feature/apple-tv`（从 `main` 拉出；**main 只读**，不直接写业务代码）
- 负责对话：Apple TV 应用（站内主题推荐 → keke1 直连真实片源）

## 2. 职责范围
负责（可改）：
- `public/appletv.html`（结构）
- `public/appletv.css`（样式与动画令牌）
- `public/appletv.js`（真实目录、详情、hls 播放、焦点、播放器、音效）
- `public/vendor/xsound.min.js`（**新增**：XSound 4.3.35，MIT，Web Audio 音效库；`xsound.LICENSE.txt` 同目录）
- `appletv-source.js`（**新增**：keke1 目录/详情抓取 + m3u8/分片/海报同源转发 + 2 分钟分片缓存 + admap + 二次播放删广告片）
- `appletv-adscan.js`（**新增**：TS 分片头探针；解析 PAT/PMT、视频 PES PTS、H.264/HEVC SPS，识别连续广告分片）
- `test-script/atv-check.js`（CDP 自测，24 项）
- `test-script/atv-edge-check.js`（边界按键动画专项 + 右侧末端不拖整页，11 项）
- `test-script/atv-stream-info-check.py`（播放器「信息」行真实分辨率/帧率，公开 720p60 片源）
- `test-script/atv-player-mousemove-check.py`（播放界面移动鼠标唤出底部控制栏）
- `test-script/atv-player-back-check.py`（播放器返回键右上角胶囊几何 + 点击关闭）
- `test-script/atv-search-check.js`（搜索确定提交专项，5 项）
- `test-script/atv-card-hover-check.py`（鼠标磁贴专项：hover/focus 均 1.045 + 4px 白环 + 内图 1.04）
- `test-script/atv-moreinfo-transition-check.py`（Hero 更多信息进出：100% 滑入/滑出、底层 -1.4% 视差、回到 Hero 焦点）
- `test-script/atv-ad-check.js`（硬插广告识别/清单剔除专项，8 项）
- 本文档

只读不可改：
- `public/focusfsm.js`、`public/tvkey.js`、`public/home.html` 的既有逻辑（本模块只在 apps 数组加一行）
- `public/app.js`、`public/style.css`、`public/views/*`、`netease/`
- `module_shell_contract.md`、`module_focus_contract.md` 描述的行为

## 3. 对外暴露
### 3.1 后端路由（`appletv-source.js`，全部同源、返回 `Access-Control-Allow-Origin: *`）
| 路由 | 入参 | 返回 |
| --- | --- | --- |
| `GET /json/appletv/home` | 无 | `{ok, updated, source:"topic|keke1", total, hero:[5], watch:[{title,items}], items:[...]}`；主题正常时 `source:"topic"`，`watch` 为「电影 / 剧集」 |
| `GET /json/appletv/search?q=<关键词>` | 关键词（≤40 字） | `{ok, data:{q, items:[{id,title,year,kind,sub,tag,score,poster}]}}`，最多 30 条 |
| `GET /json/appletv/detail?id=<vid>` | 影片 id | `{ok, data:{id,title,year,area,lang,remark,score,desc,actors,director,total,duration,poster,source,eps:[{no,name,url}]}}` |
| `GET /json/appletv/prefetch` | 无 | `{ok, data:{total,done,failed,queued,current,running}}`，播放地址预热进度 |
| `GET /json/appletv/hls?u=<base64url>&fresh=1` | 清单绝对地址；`fresh=1` 表示从头播放，可删已知广告片 | 重写后的 m3u8；首播立即下发，二次播放命中持久化广告区间时直接剔除广告分片 |
| `GET /json/appletv/admap?u=<base64url>` | 主/媒体清单绝对地址 | `{ok,data:{source,ranges:[{start,end,from,to}],filtered,cached,probes}}`，前端轮询并据此跳过广告 |
| `GET /json/appletv/seg?u=<base64url>` | 分片/key 绝对地址 | 分片字节流；首次回源后整片缓存，命中缓存直接下发，支持 `Range` / 206 |
| `GET /json/appletv/img?u=<base64url>` | 海报绝对地址 | 图片字节流（webp/jpeg），统一带 `https://keke1.my/` Referer |

- 首页发现：`https://keke1.my/topic/douban-top.html?page=1..4`（电影 Top100，实测 98 部）与 `https://keke1.my/topic/toplxj.html?page=1..3`（连续剧站长推荐，实测 65 部）；30 分钟内存缓存。
- 主题卡片直接带 `data-vid`，统一映射为 `provider:"topic"`、数字 `id`；详情/播放直接 `action=detail&id=<vid>`，不再按片名二次搜索，也不再请求任何豆瓣接口。
- 电影卡片上的「更新至第N集」属于站点错误标记，服务端统一收敛为「电影」/「正片」/清晰度；剧集保留「全N集」「更新至第N集」。
- 主题页抓不到时兜底 `category/76`（剧集）、`category/77`（电影），仍只走 keke1；不恢复豆瓣依赖。
- 进入首页后自动预热：Hero + 两排推荐共 48 部，串行排队，每部解析完停 1 秒再下一部；详情/剧集/m3u8 地址写入现有内存缓存。keke1 详情有频率限制，实际请求间隔 1.6 秒，遇 429 退避 15~20 秒；用户搜索/详情会暂停预热 3~6 秒优先放行。
- 上游站点：`https://keke1.my`；主题页/分类页均带浏览器 UA，列表 30 分钟内存缓存。
- 搜索：`action=search&kw=<关键词>`，Referer 用 `/search/<关键词>.html`，结果缓存 5 分钟；接口单次最多返回 30 条，无分页。
- 详情 `action=detail&id=` 必须带 `Referer: https://keke1.my/play/<vid>.html`；`action=play` 不是可用接口。
- 站点 m3u8 代理不返回 CORS 头，所以清单与分片都由本服务回源转发；分片响应缓存 7 天。
- 选线规则：**集数优先**（剧集选能看全的线路），集数相同再取 `mode=auto/local`。
- 源站剧集顺序可能乱（如「第2集…第1集」），服务端按名字里的集号重排后再下发。
- 安全：`seg/hls/img` 只接受公网 http(s)，拒绝 localhost / 10. / 127. / 192.168. / 172.16-31 / 169.254，避免被当成内网探测器。

### 3.2 `window.ATV`（页面内全局，供后续接后端调用）
```js
ATV.play({
  id: 'tt123', title: '片名', subtitle: '第 1 集 · 名字',
  duration: 3120,                 // 秒，可不传，真实视频以 video.duration 为准
  colors: ['#0a2b34', '#175d63'], // 兜底占位配色
  src: 'https://.../index.m3u8'   // 传了直接播（走本服务转发）；不传走模拟时钟
});
ATV.close();
ATV.tab('search');        // watch | library | search（「商店」已并入立即观看，不再有 store）
ATV.hero(1);              // 切主视觉到第 2 部
ATV.search('女佣');       // 切到搜索并填词出结果（不抢焦点）
ATV.detail('405610');     // 按 id 打开详情（自测用）
ATV.list();               // 当前待播 id 数组（副本）
ATV.items();              // 当前真实目录（只读副本）
ATV.sound();              // 音效调试快照：{id,label,engine,failed,context,eq,comp,boost,limiter}
ATV.state(); // {open, playing, t, dur, real, zone, tab, hero, ep, epT, sound}
```

- `ATV.state().sound` 是当前音效预设标签（`杜比 · 环绕` / `杜比 · 低音`）；原 `subs`/`audio` 字段随字幕/音轨 UI 删除。
- `ATV.sound()` 返回 XSound 音频图状态，供自测确认 `engine=true`、`context=running`、EQ/压缩参数已生效。
- 真实播放时进度、暂停、快进都由 `<video>` 事件回写，`tickStart()` 不再累加时间。
- `ATV.play` 不传 `src` 时保留模拟时钟 + 渐变占位画面，便于离线演示。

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
- 持久化 4：`localStorage['atv.resume']`，结构 `{ [itemId]: {p,dur,eps,no,t,u,m} }`，用于首页「继续观看」冷启动；`p` 是整片比例，`u` 是最近退出播放器的毫秒时间戳（旧数据无 `u` 时按目录顺序）；`m` 是磁贴快照（title/kind/year/poster/.../eps），保证全站搜索看过的片刷新后仍能补回「继续观看」。
- 持久化 5：`localStorage['atv.sound']`，值为音效预设 id（`surround|bass`），默认 `surround`；旧值 `movie` 自动迁移为 `surround`，其他旧值回退 `surround`；只归本模块。
- 以上五个 key 只归本模块，其他模块不要读写。
- 主题推荐与全站搜索共用 keke1 数字 id；首页、详情、待播、继续观看、预热使用同一份 id，不做前缀转换。
- 依赖 `window.TVKey`（按键归一）、`public/vendor/hls.min.js`（真实 m3u8 播放）与 `public/vendor/xsound.min.js`（音效；MIT，非 Dolby 授权解码）。

## 5. 依赖清单
- `module_shell_contract.md`：应用壳、iframe 承载、`openTool(url,name)` 入口
- `module_focus_contract.md`：按键归一后的动作名（up/down/left/right/ok/back/playpause）
- `appletv-source.js`：本模块自带的后端，仅被 `server.js` 挂一行 `handleAppletv`；不依赖已删除的影视模块
- 说明：本页**没有接入 `FSM`**，与其他全屏页同一做法——单页内用 `F.zone` 分区模型（nav / hero / rail / search / sgrid / detail / deps / player / psheet / popt）。原因是货架是横向滚动容器，FSM 的几何扫描拿不到屏外卡片位置；如需统一，后续单开任务迁移。
- 搜索分区是整页布局：`body.naked` 隐藏 hero（资源库同理），输入框由物理键盘输入，`↑/↓/OK/返回` 仍走统一按键归一；`Backspace` 在输入框内被 TVKey 映射成 `back`，本模块拦截为删字。
- 搜索改为「输入不请求、确定才搜」：搜索页初始/清空输入时不再渲染全部片目，只保留搜索框与「搜索电影和剧集」空态；`input` 只更新关键词并清空旧结果，提示「输入完成后按确定搜索」；`OK/Enter` 才请求 `/json/appletv/search`，先本地过滤、再把全站结果合并去重；请求带序号，输入变化/退格立即失效旧响应。「剧集 / 电影 / 年份」仍只走本地类型筛选。完整片名直接搜全站，不再逐字搜导致中间态 0 结果覆盖最终结果。

## 6. 修改范围与风险
### 6.1 共享文件变更申请
| 文件 | 变更 | 状态 | 理由 |
| --- | --- | --- | --- |
| `public/home.html` | `apps` 数组插入 1 行 + `ICONS` 增加 `appletv` 图标 | 已授权（第一版） | 「加一个应用」唯一入口 |
| `public/apps.json` | 增加同名条目 | 已授权（第一版） | 手机控制台排序/列表数据源 |
| `server.js` | 顶部 `require("./appletv-source")`；`video.handleVideo` 之后加一行 `if (await appletv.handleAppletv(u, req, res)) return;` | **本轮申请并已实施** | 新片源代理必须挂在同源 8787；只插入一行分派，不改既有逻辑，不影响 `/json/video/*` 与网易云路由 |

风险点：
1. `server.js` 是公共入口，新增分派必须在 `video` 之后、其它 `/json/*` 之前，且 `handleAppletv` 只认 `/json/appletv/` 前缀，不会截胡旧接口。
2. 两处应用清单必须同步，否则桌面有磁贴、手机端没有（或反之）。
3. `appletv` 图标是 SVG `<text>` 实现（tv 字标），字体缺失时可能回退成系统字，视觉略有差异。
4. 上游片源站不可控：域名/接口/线路随时可能变；列表 30 分钟、详情 10 分钟缓存，失败时页面保留骨架并 toast，不会白屏。
5. 部分线路是「电影解说/剪辑」而非正片（站点自身如此标注），换线能力留到后续版本。
6. 首页不再依赖豆瓣：主题页抓取失败时回退 keke1 分类，仍保持可播；但主题页 HTML 结构变化会导致解析为空，需要及时更新 `parseCards`。
7. 主题卡片直接带 vid，详情不再按片名匹配，理论上首页每张卡都能进入对应详情；若上游详情缺线路，详情页明确显示「暂无片源」，不影响其他卡片。
8. 预热会访问 keke1 详情，接口有 429 限流；已做串行 1.6s、429 退避和交互优先。若上游继续限流，`/json/appletv/prefetch` 会显示 `failed`，不影响手动打开详情。

### 6.2 播放器边界
1. 真实播放：`hls.js` + `/json/appletv/hls` 转发的 m3u8；`<video>` 的 `timeupdate` 回写 `P.t/P.dur`，`play/pause/ended` 同步按钮与自动连播。HLS 超时放宽到 `manifestLoadingTimeOut/levelLoadingTimeOut = 30000ms`，给首次广告扫描留出时间，避免清单还没返回就被 hls.js 判超时。
2. 退出播放会把进度写进 localStorage；同一部片再次进入从上次位置继续（`video.currentTime` 在 `MANIFEST_PARSED` 后 seek）。
3. 控件 3.2s 自动隐藏；暂停时常驻；下拉信息层打开时上下控制层整体让位。
4. 无 DRM、无字幕轨、无音轨切换：字幕与画中画入口已删除；当前片源只有单轨，不提供假多音轨选项。
5. 音效：XSound 音频图 `MediaElementSource → Equalizer → Compressor → Booster → Gain → Limiter → destination`；只保留 2 个预设：`杜比 · 环绕`（默认，沿用原电影参数）与 `杜比 · 低音`。这是 EQ/动态/增益处理，不是 Dolby Atmos 解码，UI 的“杜比”只是产品命名。
6. `Escape/Backspace` 退出播放；应用壳返回：详情/货架/主视觉逐级退回，停在顶栏（主页）再按返回调用外壳 `parent.amHome()` 回桌面，不再只做 iframe 内 `history.back()`。
6.1 顶栏右侧主页键（2026-12-05 23:55 补）：
   - `public/appletv.html` 在 `#nav` 的 `.spacer` 之后新增 `#navHome`（`role="button"`、`tabindex="0"`，无 `data-tab`），图标与 Aerial 桌面同一套线性小屋 SVG。
   - `public/appletv.css` 给 `#navHome` 单独 4.2vw × 4.2vh 圆角玻璃胶囊，1px 内描边 + `backdrop-filter`；焦点 `.f` / hover 为白底黑图标、轻微放大，沿用 `--dur-focus` / `--ease-focus`，不与 `#tabs` 的三个 tab 混排。
   - `public/appletv.js` 的 `navEls` 从 `$$("#tabs .tab")` 扩为 `$$("#tabs .tab, #navHome")`；方向键可到最右主页键，`paint()` 的 `clearFocus` 同步清理 `.navHome.f`。
   - `exitAerial()` 从原 `pressBack()` 的顶栏返回分支抽出，主页键 click、键盘 Enter（`pressOk` 检测 `cur.id === "navHome"`）和返回键共用；优先 `parent.amHome()`，其次 `postMessage("am-home")`，最后 `history.back()`。
   - 主页键放最右、独立胶囊；`#tabs` 仍只含立即观看/资料库/搜索，`setTab()` 与 `tabIndexOf()` 不接收无 `data-tab` 的主页键。
   - 证据：`test-script/shots/home-icon-tv-1080.png`；实测 1920×1080 下主页键约 81×45px，点击与方向键 Enter 均回 Aerial。
7. 剧集播完自动接下一集（1.6s 后），信息层首行为「下一集」；进度按集存在 `atv.episode`，退出再进回到该集该秒。
8. 「继续观看」排序：`buildRails()` 按 `atv.resume[id].u` 倒序，最近退出播放器的一部排最左；旧数据没有 `u` 的排在后面并保持目录顺序。
14. 搜索观看历史：`atv.resume` 写入磁贴快照 `m`；冷启动 `hydrateResume()` 先用快照补 `CATALOG`，旧数据没有 `m` 的按最近 `u` 取前 12 个请求 `/json/appletv/detail` 补标题/封面/集数，再 `applyProgress()` 重画首页「继续观看」。不再只遍历首页目录，解决「搜索看的片刷新后消失」。
15. 剧集列表纵向导航：焦点在 `#dEps .ep` 时，`↓` 切到下一集（`F.dep++`），最后一集按 `↓` 只做边界回弹；从详情按钮首次按 `↓` 进入第 1 集。
16. 详情背景：不直接把海报原图铺满；`.dart` 用渐变底 + `::before` 承载海报并 `filter: blur(54px) saturate(1.35) brightness(.82)`、`scale(1.08)`，`::after` 只加轻微径向/纵向压暗，左侧 `.dshade` 继续保证标题可读。效果对齐 tvOS 的环境模糊背景，不再是放大后发糊的清晰封面。
17. 详情封面：`#dPoster` 放在 `.dhero` 右上侧，`top:14vh`、`right:9.5vw`、`width:16vw`、`aspect-ratio:2/3`，圆角 `.9vw`，带 1px 内描边和下方投影；窄于 1280px 时改为 `width:18vw`、`right:8vw`。封面只展示，不参与焦点；无 `poster` 时隐藏。
18. 详情/播放器进出动画（2026-12-06 补）：
   - `#detail` 从 `display:none/block` 改为常驻 `display:block`，用 `opacity 0→1`、`translateX(2.6%→0)`、`visibility` 延迟隐藏；`#detail.on` 立即可见/可点。打开详情（电影/剧集卡片、主视觉「更多信息」、搜索结果）从右侧 2.6% 推进；关闭时反向滑回右侧并淡出，再 `visibility:hidden`，不硬切、不挡下面货架。
   - `#player` 同样改为常驻 `display:block`，用 `opacity 0→1`、`scale(1.035→1)` 淡入，关闭反向淡出/放大；播放/退出都走 `--dur-page` / `--ease-focus`，盖在详情/货架之上，关闭后回到原层。
   - 播放器打开时 `body.player-open` 让详情层压暗到 `opacity:.42`；关闭时移除，详情与播放器反向交叉过渡。剧集自动接下一集时 `wasOpen=true`，只换内容，不重播整层入场。
   - 隐藏时 `#player` 的 Ken Burns 动画 `animation-play-state:paused`，打开才 running；`pointer-events` 只在 `.on` 时开启，淡出期间不抢点击。
   - `public/appletv.html` 资源加 `?v=4`（顶栏下移后为 `?v=5`）破除 WebView2 缓存；`module_appletv_contract.md` 同步本约定。实测详情进入 opacity 0→1、translate 2.6%→0，关闭 →hidden；播放器 0→1 / 1→0，约 340ms。
   - 详情返回键改为 Apple Music `#backBtn` 同一套：`44×30dp` 玻璃胶囊（1920×1080 下 88×60、圆角 30px，位置 `(1738,52)`），34px U 形回转箭头，背景 `rgba(255,255,255,.11)`、1px 内描边、`blur(22px) saturate(180%)`；hover/focus 反白为白底黑箭头并 `scale(1.05)`，不再用原来的 50px X 圆钮。
   - 证据：`test-script/shots/atv-detail-open.png`、`atv-detail-closed.png`、`atv-player-open.png`、`atv-player-closed.png`、`atv-back-music-style.png`；脚本 `test-script/atv-transition-check.py`。
   - **例外（2026-12-06）**：Hero「更多信息」入口不再用这套 2.6% 交叉淡化，改为不透明整层 100% 滑入/滑出 + 首页 -1.4% 视差，见 §24；其他卡片/搜索入口保持本节行为。
19. 顶栏下移（2026-12-06 补）：
   - `#nav` 高度仍为 `7.4vh`，内容盒增加 `padding-top:1.4vh`（1920×1080 下 15.12px），品牌、三个 tab、右侧主页键整体下移约 7-8px；顶栏黑色渐变背景仍从 y=0 开始，不露底。
   - 不改 `#nav` 的 `transform`，避免和 `.dim` 的 `translateY(-8px)` 抢；顶栏总高度不变，不挤压 Hero。
   - 实测 1920×1080：`#nav` 80px，品牌 y=31、tab y=26、主页键 y=25；证据 `test-script/shots/atv-nav-down.png`。
   - `public/appletv.html` 的 CSS 查询升到 `?v=5`。
20. 货架左右胶囊（2026-12-06 补）：
   - 每个有标题的货架（继续观看 / 电影 / 剧集 / 我的待播）只有一排；标题行改为 `.rail-head`：左侧原有 `<h2>`，右侧 102×30px 的 `.rail-nav`；电影/剧集不再生成无标题第二排，`.rail.cont` 已删除。
   - `.rail-nav` 内两个 `.navCap` 完全复用 Music `44×30 / 圆角 15 / 18px chevron` 标准：默认 `rgba(255,255,255,.1)` + 1px 内描边，hover 白底 `#17171a` 并 `scale(1.06)`，active `scale(.94)`，`:disabled` 0.38 透明度；胶囊组右边缘对齐货架内容右缘（`padding-right:3.6vw`，1920 下 x≈1749–1851）。
   - 点按 `mousedown` 会 `preventDefault`，按钮不抢卡片焦点；点击只对**当前 `.row`** 执行 `scrollTo({behavior:"smooth"})`，步进 `max(320, clientWidth*0.8)`，不移动 `F` 焦点、不改变选中卡片、不触发卡片详情；首尾位置同步 disabled，滚动/窗口 resize 时重新计算。
   - `buildRails()` 生成按钮；`railsEl` 上做一次点击/滚动事件代理；只有 `scrollWidth - clientWidth > 2` 的标题货架显示胶囊，不溢出时 `[hidden]` 完全收起。
   - `public/appletv.html` 资源升到 `appletv.css?v=6` / `appletv.js?v=4`；证据 `test-script/shots/atv-rail-nav.png`、`atv-rail-nav-scrolled.png`，脚本 `test-script/atv-rail-nav-check.py`。
21. 顶栏分区切换过渡（2026-12-06 补）：
   - 只对**鼠标点顶栏 `.tab`** 走 `switchTabAnimated()`；`ATV.tab()` 和键盘 Enter 仍走 `setTab()` 同步构建，保持现有焦点/测试语义。
   - 旧 `#scroll` 先 `tabExit`（`--dur-page * .3`，约 102ms）淡出并向左/右退 1.2%，`animationend` 后再 `setTab()` 构建新分区；新内容用 `tabEnter`（`--dur-page * .85`，约 289ms）从反方向推进。方向按 tab 顺序：立即观看→资料库/搜索为 `fwd`，反向为 `back`。
   - 全程只动 `#scroll` 单层，不克隆旧 DOM、不叠双列表，避免 Music 搜索首版的重影；过渡结束移除 `tab-exit/tab-enter/fwd/back`，`tabSwitching` 防连点。
   - `setTab()` 切换前把 `#scroll.scrollTop` 置 0（临时 `scroll-behavior:auto`），避免从旧页底部开始淡入；`body.naked` 仍决定 Hero 显隐。
   - `public/appletv.html` 资源升到 `appletv.css?v=7` / `appletv.js?v=6`；证据 `test-script/shots/atv-tab-library-out.png`、`atv-tab-library.png`、`atv-tab-watch-out.png`、`atv-tab-watch.png`、`atv-tab-search-out.png`、`atv-tab-search.png`，脚本 `test-script/atv-tab-transition-check.py`。
22. 搜索结果入场过渡（2026-12-06 补）：
   - `paintSearch()` 给 `#sGrid` 的结果卡加 `search-in`，CSS `searchCardIn` 以 `--dur-page*.9` 淡入并从下方 `1.4vh` 推入；逐卡 `animation-delay = min(i,8)*14ms`，最多前 9 张错峰，后续同批进入。
   - 结果集用 id 签名 `grid.dataset.sig` 去重：本地先出结果、远端同批补全时签名相同不重写 DOM，不打断正在进行的入场；只有结果集合真正变化才重建并重新入场。空态签名区分 `empty-loading` / `empty-final`，搜索失败后能把「正在全站搜索」换成「没有找到」。
   - 搜索空态/加载态 `.sgrid .nores` 也走同一 `searchCardIn`；`searchDraft()` 输入变化时清空签名与动画标记。
   - `public/appletv.html` 资源升到 `appletv.css?v=9` / `appletv.js?v=10`；证据 `test-script/shots/atv-search-results-mid.png`、`atv-search-results.png`，脚本 `test-script/atv-search-transition-check.py`（98 个本地「电影」结果、逐卡延迟、最终 opacity 1）。
23. 鼠标悬停 / 键盘焦点磁贴（2026-12-06 对齐 Music）：
   - 所有 `.card`（货架、继续观看宽卡、资料库、搜索结果）与 Apple Music `.card.focus` 使用同一套视觉：卡片 `scale(1.045)`、`z-index:6`、`box-shadow:0 0 0 4px #fff,0 24px 60px rgba(0,0,0,.6)`，卡片外沿 4px 实心白环。
   - 磁贴内部海报 `.art img` 单独 `scale(1.04)`，过渡 `transform .4s ease`；卡片自身过渡恢复 Music 的 `transform .2s ease,box-shadow .2s ease`，移开自动回弹。
   - 鼠标悬停选择器 `.card:hover:not(.f)`，键盘焦点 `.card.f` 同为 `1.045` + 4px 白环 + 图片 `1.04`，两者不再有 1.08 / 1.045 两套缩放；鼠标停在已聚焦卡片上不会被覆盖。
   - 移除旧的 hover / focus 海报 `brightness` 提亮，避免与 Music 的纯缩放 + 白环不一致；不改 JS 焦点与点击逻辑。资源升到 `appletv.css?v=15`。
   - 证据：`test-script/shots/atv-card-hover.png`、`atv-card-hover-focus.png`，脚本 `test-script/atv-card-hover-check.py`。
24. Hero「更多信息」进入 / 返回过渡（2026-12-06 补）：
   - 只针对从 Hero 两个按钮进入的详情：`#detail.hero-slide` 用 `heroDetailIn`，整层从 `translateX(100%)` 不透明滑入，`--dur-page` / `--ease-focus`；关闭切 `heroDetailOut` 滑回 100%，不做 opacity 交叉淡化，避免首页与详情两套文字重影。
   - 底层 `#scroll` 同时 `translate:-1.4%` 让位，形成 tvOS 分层视差；关闭时同步回 0；`body.detail-hero` 只在 Hero 入口存在。
   - `openDetail()` 先落 hidden 起始位再开 `.on`，保证 100% 起点生效；普通货架/搜索结果入口仍保留原来的 2.6% 轻推 + 淡入，不受影响。
   - `closeDetail()` 在 `detailFrom === "hero"` 时不再让货架同片卡片抢焦点，直接回 Hero 的「更多信息」按钮并把 `#scroll` 归 0；只有货架入口才重排「继续观看」并恢复对应卡片。
   - `public/appletv.html` 资源升到 `appletv.css?v=11` / `appletv.js?v=11`；证据 `test-script/shots/atv-moreinfo-open.png`、`atv-moreinfo-back.png`，脚本 `test-script/atv-moreinfo-transition-check.py`。
25. 播放界面鼠标唤出控制栏（2026-12-06）：
   - `#player` 监听 `mousemove`，播放中鼠标移动即调用 `showCtl()`；80ms 节流，持续移动不断重置 3.2s 自动隐藏计时。
   - 只显示播放器顶部标题层与底部进度/控制栏，不改变键盘焦点；底部控制栏带原 `.hide` 过渡回弹。
   - 信息层 `#psheet` 或右侧二级选项 `#pOpt` 打开时不抢层，避免鼠标移动把控制栏盖到信息层上。
   - `public/appletv.html` 资源升到 `appletv.js?v=17`；脚本 `test-script/atv-player-mousemove-check.py` 实测控制栏先自动隐藏，移动鼠标后 `#pBottom.hide` 移除且 `opacity≈1`，证据 `test-script/shots/atv-player-controls-mousemove.png`。
26. 播放器返回键移到右上角（2026-12-06）：
   - 播放器顶栏改为「标题在左、返回在右」：`.p-top` 左 padding `3.4vw`，右 padding `47dp`，上 padding `26dp`，与主页/详情返回键同一右上角基线。
   - 返回键从 2.5vw 圆形 chevron 改为详情页同款 `44×30dp` 玻璃胶囊（1920 下 88×60、圆角 30px），U 形回转箭头；默认 `rgba(255,255,255,.11)` + 1px 内描边 + `blur(22px) saturate(180%)`，hover/focus 白底黑箭头并 `scale(1.05)`，active `scale(.96)`。
   - `data-p="back"`、点击 `closePlayer()` 不变；标题区 `.meta` 增加省略号，长片名不挤压返回键。
   - `public/appletv.html` 资源升到 `appletv.css?v=16` / `appletv.js?v=17`；脚本 `test-script/atv-player-back-check.py` 实测 `x=1738, y=52, w=88, h=60, radius=30px`，并验证点击关闭播放器；证据 `test-script/shots/atv-player-back-right.png`。
9. 信息层行可用 ↑↓ 走位；音效行 OK 打开右侧二级选项（`#pOpt`），选中后回写行值、应用 XSound 预设并 toast；`←`/返回关闭二级层。播放器内 `#pScrim` 遮罩压暗画面。信息行不再写死，按当前真实片源显示「分辨率 · HDR（有才显示）· 帧率」：HLS 清单优先取 `RESOLUTION` / `FRAME-RATE` / `VIDEO-RANGE`，再用 `video.videoWidth/videoHeight` 校正；清单没有帧率时用实际播放帧数 / 媒体时间实测并吸附到 24/25/30/60 等标准值，例如 `720p · 24fps`。
10. 磁贴焦点框：`.card.f` 与 hover 统一为 Music 磁贴语言：`scale(1.045)`、`box-shadow:0 0 0 4px #fff,0 24px 60px rgba(0,0,0,.6)`，海报内部 `.art img` `scale(1.04)`；不再保留 1.08 缩放和 brightness 提亮。
11. 货架 ↑ 导航：`rail` 内先逐排上移（`F.row--`，列号按目标排长度收敛）；只有已在第一排货架时，才按分区语义去主视觉（立即观看）或顶栏（资料库/搜索）。禁止从中间/底部货架直接跳到主视觉/顶栏。
12. 边界按键动画：`nav / hero / rail / detail / deps / sgrid / search / psheet / popt` 顶到实际边界时，给当前焦点元素加 `.bump-up|down|left|right`，用 `translate` 朝按键方向轻顶再回弹（0.5vh/0.5vw，`--dur-focus` + `--ease-focus`）；只做反馈，不移动焦点、不触发跳转。同元素同方向 320ms 内不重复起跳，避免长按连发抖动。播放器底部控件左右端是 `seek(±10)` 主动作，不套边界回弹。
13. 硬插广告过滤（首播缓存识别 + 二次播放删片）：
   - 首帧不再等待整集扫描：`/hls` 立即重写并返回，播放器先出画面。
   - HLS 预取约 2 分钟分片；`/seg` 首次回源后整片缓存，命中缓存直接下发，不重复请求上游。缓存 LRU 40 片 / 80MB / 30 分钟，适配 2 分钟窗口。
   - 每个进缓存的分片顺手解析 PAT/PMT、首个视频 PES 的 PTS 与 SPS；不额外发 16KB 探测请求，避免像爬虫。
   - 连续非基线 SPS、总时长 ≥5 秒、广告前 PTS 回绕、广告后 PTS 接回正片，才判为广告区间；必须等下一片正片进缓存后再确认，避免只删半个广告。
   - `/admap` 返回当前清单的广告区间与 `filtered` 状态；前端每 900ms 轮询，播到广告起点直接 seek 到终点，不阻塞播放。
   - 广告区间按「媒体清单文本 hash」落盘 `build/atv-admap.json`；再次播放（`fresh=1`）时清单直接删除广告分片并补 `#EXT-X-DISCONTINUITY`，总时长同步变短，不再需要跳。
   - 续播不带 `fresh`，保留原时间轴；前端保存进度时把已删除广告时长加回原始时间轴，避免二次播放进度错位。
   - 实测《大明王朝1566》第一集：首次 711 片、`duration=2842.92s`，跳到 538s 后约 9s 到 566s（广告被跳过）；二次 `fresh=1` 为 706 片、`duration=2823.92s`，广告 135–139 已物理移除。
   - 已知边界：首次播放广告可能已进 MSE 缓冲，只是到点跳过；广告与正片 SPS/分辨率/PTS 完全相同时检测不到。

### 6.3 主视觉轮播
1. `HEROES` 取站内主题前 5 部（电影/剧集交替），服务端已带主题页简介/评分/海报；9s 自动换一次，播放器或详情打开时暂停轮换。
2. 主页不再显示「豆瓣」来源前缀：Hero 类型显示「电影/剧集」，来源文案为「推荐」；keke1 分类兜底时仍显示「NETFLIX」；换片只改文案/配色并做 620ms 淡入（复用 Apple 曲线），不做整屏滑动。
3. 圆点居 hero 底部中间，仅作指示，不参与焦点链。
4. 首页「电影」「剧集」各只保留一行；每行直接放该分类全部片目，超出视口横向滚动查看，不再按 12 部拆上下两排，也不再有 `.rail.cont` 第二排。
5. 主视觉排除《霸王别姬》：服务端组 Hero 时过滤该片，前端 `loadHome()` 再做一次兜底过滤；影片仍保留在电影货架中，只是不参与顶部轮播。
6. 货架底部安全区：`#scroll` 设 `scroll-padding-bottom:9vh`，`#rails` 留 `padding-bottom:9vh`；最后一行焦点滚入时卡片底部距视口约 85px，白环和 1.045 缩放不会被屏幕下沿裁掉。
7. 纵向焦点居中：货架焦点只用 `centerInScroller()` 手动滚当前 `.row` 的横向位置和 `#scroll` 的纵向位置，上/下换排时焦点卡片落在视口中部；不再调用 `scrollIntoView({inline:"center"})`，避免右侧倒数第 4 张起浏览器把 `#app` / `#scroll` 横向拖走、整页和顶栏一起左移。从第一排继续按 ↑ 回到主视觉时，`#scroll` 自动回到顶部，焦点不会落在屏幕外。
8. 单排货架不再需要第二排焦点缓冲区：`.rail.cont` 已删除；卡片 1.045 缩放与 4px 白环由 `.row` 的顶部内边距和 `overflow-y:hidden` 保住，左右胶囊仍按 `.row` 横向滚动。

### 6.4 播放器点主画面空白按层级返回
1. 现象：音效二级列表 `#pOpt` 打开后，点左侧视频主画面（用户截图红框区域）没有任何反应，面板一直挡着，必须按返回键或点右上角返回才能退出播放器。
2. 预期：点主画面空白按 tvOS 层级逐层收：先收右侧音效列表（`#pOpt`），再收底部信息层（`#psheet`），最后才保留播放器；点 `#pOpt` / `#psheet` / `#pTop` / `#pBottom` / `#pCtl` / `#pbar` 自身不触发，避免点选项、进度条被误判成空白。
3. 实现：`#player` 增加 click 监听 `dismissPlayerLayer(e)`；层级判断只看 `#pOpt.on` 与 `#psheet.on`，复用现有 `closeOpt()` / `closeSheet()`，不新建状态、不改键盘返回链。
4. 实测：`ATV.play({id:'layer-test',title:'层级测试'})` → 点 `#pCtl [data-p=sound]` 打开音效，`player.on opting / pOpt.on / psheet.on / zone=popt`；受信任鼠标点 `(300,300)` 后 `pOpt` 收起、`psheet` 保留、`zone=psheet`；再点一次 `psheet` 收起、播放器保留、`zone=player`。
5. 脚本：`test-script/appletv-layer-click-check.py`；证据：`test-script/shots/appletv-layer-open.png`、`test-script/shots/appletv-layer-closed.png`。
6. 风险/边界：只处理鼠标点击空白；遥控器返回仍走 `pressBack()`，两者层级语义一致。若以后增加新的右侧/底部浮层，需要同步加入 `dismissPlayerLayer()` 的白名单和层级顺序。

## 7. 版本记录
- 2026-12-06 当前（播放器点主画面空白按层级返回）
  - `#player` 新增 `dismissPlayerLayer()`：先收 `#pOpt` 音效列表，再收 `#psheet` 信息层；点控制条/选项自身不误触
  - `appletv.js?v=18`；脚本 `appletv-layer-click-check.py`；证据 `appletv-layer-open.png`、`appletv-layer-closed.png`
- 2026-12-06 当前（播放器返回键移到右上角）
  - `.p-top` 改为标题左、返回右；返回键与详情页/主页同一颗 `44×30dp` 玻璃胶囊，U 形回转箭头，位置 `(1738,52)`（1920×1080）。
  - 胶囊默认 `rgba(255,255,255,.11)` + 1px 内描边 + `blur(22px) saturate(180%)`；hover/focus 白底黑箭头 `scale(1.05)`，active `scale(.96)`。
  - 长片名在 `.meta` 内省略号截断，不挤压右上角胶囊。
  - `appletv.css?v=16`；`atv-player-back-check.py` 实测 `88×60 / 圆角 30px / right=1826`，点击返回关闭播放器；证据 `atv-player-back-right.png`。
- 2026-12-06 当前（播放界面移动鼠标唤出控制栏）
  - `#player` 新增 `mousemove`：播放中鼠标一移动就 `showCtl()`，80ms 节流；持续移动会不断重置 3.2s 自动隐藏。
  - 只唤出顶部标题层和底部进度/控制栏，不改键盘焦点；`#psheet` / `#pOpt` 打开时不抢层。
  - `appletv.js?v=17`；`atv-player-mousemove-check.py` 实测：先等 3.6s 自动隐藏 `#pBottom.hide`，再派发鼠标移动，`.hide` 移除且 `opacity≈0.999`。
  - 证据 `test-script/shots/atv-player-controls-mousemove.png`。
- 2026-12-06 当前（播放器「信息」行取自真实片源）
  - 删除写死的 `4K · 杜比视界 · 25fps`；信息行改为 `分辨率 · HDR（仅真实存在时）· 帧率`。
  - HLS 清单优先读 `hls.levels[].width/height/frameRate` 与 `VIDEO-RANGE`；`loadedmetadata` / `resize` 再用 `video.videoWidth/videoHeight` 校正实际解码分辨率。
  - 清单没有 `FRAME-RATE` 时，用 `getVideoPlaybackQuality()` 的实际播放帧数 / `currentTime` 实测帧率，吸附到 23.976/24/25/29.97/30/60 等标准值；无 `requestVideoFrameCallback` 时回退到 `presentedFrames` / `mediaTime`。
  - `appletv.js?v=16`；`atv-stream-info-check.py` 用 Apple 720p60 媒体清单实测 `720p · 60fps`，并对照 `video.videoWidth=1280 / videoHeight=720`。
  - 证据 `atv-stream-info-real.png`。
- 2026-12-06 当前（右侧末端焦点不再拖动整页）
  - 根因：`paint()` 使用 `scrollIntoView({inline:"center"})`；当焦点到右侧倒数第 4 张开始，当前 `.row` 已接近最大横向滚动，浏览器为了继续居中会连带滚动外层 `#app` / `#scroll` 的 `scrollLeft`，导致顶栏和整页左移。
  - 改为 `centerInScroller()`：横向只 `scrollTo` 当前 `.row`，纵向只 `scrollTo` `#scroll` / `#dWrap`；每次焦点绘制前先把 `#app`、`#scroll` 的 `scrollLeft` 归零。
  - 覆盖货架 `.card`、搜索结果 `.sgrid .card`、详情剧集 `.ep`；不再使用 `scrollIntoView`。
  - `appletv.js?v=15`；`atv-edge-check.js` 新增「倒数第 4 张起只滚货架不拖整页」断言，11/11 通过；证据 `atv-rail-right-no-page-shift.png`。
- 2026-12-06 当前（TV 磁贴完全对齐 Music）
  - 所有 `.card` 的 hover / 键盘焦点统一为 `scale(1.045)` + `0 0 0 4px #fff` 白环 + `0 24px 60px rgba(0,0,0,.6)` 投影，取消旧的 hover 无边框和焦点 1.08 两套值。
  - `.card .art img` 增加 `transition:transform .4s ease`；hover / focus 时图片内部 `scale(1.04)`，和 Music `.card.focus .art img` 一致。
  - 移除 hover / focus 的 `brightness` 提亮；`appletv.css?v=15`；`atv-card-hover-check.py` 断言 hover 白环/图片放大、移开复位、焦点同值。
  - 证据 `atv-card-hover.png`、`atv-card-hover-focus.png`、`atv-card-hover-poster.png`（泰坦尼克号海报）；`atv-edge-check` 11/11。
- 2026-12-06 当前（播放器进出过渡 / 继续播放与剧集入口）
  - 所有进入播放的入口（详情「播放/继续播放」、Hero 播放、剧集卡片点击、自动连播）统一走 `openPlayer()`；首次打开时先把 `#player` 落回隐藏起点再开 `.on`，保证 opacity + scale 动画真正起跑。
  - `#player` 从 `scale(1.035)` 落到 `1` 并淡入；`body.player-open` 把详情压暗到 `opacity:.42`；关闭时移除，播放器淡出/放大、详情回亮，形成从播放页返回的交叉过渡；自动切下一集 `wasOpen` 分支不重播入场。
  - `public/appletv.html` 资源升 `appletv.css?v=14`、`appletv.js?v=14`；`atv-transition-check.py` 的播放器用例覆盖进出 opacity。
- 2026-12-06 当前（电影 / 剧集各一行）
  - `buildRails()` 取消每 12 部拆上下两排；首页每个分类只生成一个 `.rail`、一个 `.row`，全部片目横向滚动。
  - 删除 `.rail.cont` 与第二排焦点缓冲区样式；`railRows` 不再包含无标题第二排，通常为继续观看 / 电影 / 剧集三节。
  - `public/appletv.html` 资源升 `appletv.css?v=13`、`appletv.js?v=13`；`atv-check` 断言改为「电影/剧集各一行且无 `.cont`」。
- 2026-12-06 当前（资料库详情全屏定位 / 返回键不再消失）
  - `#detail` 改 `position:fixed` + `100vw/100vh` + `isolation:isolate`，详情层始终按视口铺满，不再受进入分区/父级滚动影响。
  - `#detail .close` 改 `position:fixed`、`z-index:90`，显式 `opacity/visibility/pointer-events` 与 `translateZ(0)`；从资料库货架进入详情时返回键也固定在右上角，和主页「更多信息」入口一致。
  - `public/appletv.html` 资源升 `appletv.css?v=12`、`appletv.js?v=12`，避免 WebView2 继续命中旧样式。
  - 1920×988 复现：主页货架与资料库货架的 `#detail` / `.dhero` / `.dtitle` / `.dposter` / `.close` 盒尺寸一致；资料库入口 `body.naked` 不再影响详情层定位。
- 2026-12-06 当前（Hero 更多信息进出过渡）
  - 「更多信息」详情改为不透明整层从右 100% 滑入，返回滑出；不做交叉淡化，消除两套文字重影
  - 首页 `#scroll` 同步 -1.4% 视差让位，关闭回 0；只对 Hero 入口生效，货架/搜索入口仍走 2.6% 轻推
  - 返回不再被货架同片卡片抢焦点，直接回 Hero「更多信息」并回顶部；`appletv.css/js?v=11`
  - 证据 `atv-moreinfo-open.png`、`atv-moreinfo-back.png`，`atv-moreinfo-transition-check.py` 通过
- 2026-12-06 当前（鼠标磁贴放大，历史版本；已被上方「TV 磁贴完全对齐 Music」取代）
  - 当时 `.card:hover:not(.f)` 悬停 `scale(1.045)` + 投影 + 海报提亮 6%，键盘焦点 `.card.f` 为 `scale(1.08)` + 白环；现已统一为 Music 的 1.045 + 白环 + 内图 1.04
  - 覆盖货架/继续观看/资料库/搜索结果；`appletv.css?v=10`；证据 `atv-card-hover.png`、`atv-card-hover-focus.png`，`atv-card-hover-check.py` 已同步新断言
- 2026-12-06 当前（搜索结果入场过渡）
  - `#sGrid` 结果卡 `searchCardIn`：260ms 淡入 + 1.4vh 上推，按 14ms/张错峰最多 9 张；空态/加载态同动画
  - `grid.dataset.sig` 按结果 id 签名去重，本地结果与远端同批结果不重写 DOM，避免第二遍闪烁；结果集变化才重建
  - `appletv.css?v=9` / `appletv.js?v=10`；证据 `atv-search-results-mid.png`、`atv-search-results.png`，`atv-search-transition-check.py` 通过（98 卡）
- 2026-12-06 当前（顶栏分区切换过渡）
  - 鼠标点「立即观看 / 资料库 / 搜索」：旧 `#scroll` 先淡出 102ms 并退 1.2%，新分区从反方向 289ms 推入；只做单层，不叠列表
  - 方向按 tab 顺序，`tabSwitching` 防连点；切换回顶部；`ATV.tab()` / 键盘 Enter 仍同步构建
  - `appletv.css?v=7` / `appletv.js?v=6`；证据 `atv-tab-*.png`，`atv-tab-transition-check.py` 通过
- 2026-12-06 当前（货架左右胶囊）
  - 有标题货架右上角新增 Music 同款左右胶囊（44×30、15 圆角、18px chevron），右侧对齐货架内容右缘；1920 下组盒 `[1749,y,102,30]`
  - 点击只平滑滚动当前 `.row`，步进 80% 视口，首尾同步 disabled；滚动/窗口 resize 更新；不移动焦点、不触发卡片
  - `mousedown` 对胶囊 `preventDefault`，点完不抢卡片焦点；JS 查询升 `?v=4`
  - 无标题第二排不加按钮；不溢出时胶囊 `[hidden]` 收起；资源升 `appletv.css?v=6`、`appletv.js?v=4`
  - 证据：`test-script/shots/atv-rail-nav.png`、`atv-rail-nav-scrolled.png`；`atv-rail-nav-check.py` 通过 44×30/箭头 18px/右滚到 max/左滚回 0
- 2026-12-06 当前（顶栏整体下移）
  - `#nav` 内容盒加 `padding-top:1.4vh`，品牌 / tab / 主页键整体下移约 7-8px；高度不变，背景仍从顶部铺满
  - CSS 查询升到 `appletv.css?v=5`；证据 `test-script/shots/atv-nav-down.png`
- 2026-12-06 当前（详情返回键对齐 Apple Music 标准）
  - 详情右上角由 50px X 圆钮改为 Music `#backBtn` 同款 88×60 玻璃胶囊 + 34px U 形回转箭头，位置 `(1738,52)`；hover/focus 白底黑箭头 + `scale(1.05)`
  - 使用 `--u` 等比计算 44×30dp，1920×1080 实测与 Music 按钮一致；`appletv.html` 的 CSS 查询升到 `?v=4`
  - 证据：`test-script/shots/atv-back-music-style.png`；`atv-transition-check.py` 增加返回键几何/图标/hover 断言
- 2026-12-06 当前（详情 / 播放器进出动画）
  - `#detail` 由 `display:none/block` 改为常驻 `display:block`，opacity + translateX 2.6% 进入、反向退出，visibility 延迟关闭；网格点电影/剧集、主视觉更多信息、搜索结果都走同一层
  - `#player` 改为常驻 `display:block`，opacity 淡入淡出；详情垫底，退出播放回详情/货架；隐藏时暂停 Ken Burns，pointer-events 只在 `.on`
  - 沿用 `--dur-page` / `--ease-focus`；`appletv.html` 资源加 `?v=3`；证据 `atv-detail-open.png`、`atv-detail-closed.png`、`atv-player-open.png`、`atv-player-closed.png`，脚本 `atv-transition-check.py`
- 2026-12-06 当前
  - 依赖清理：影视模块已整体删除，本节不再依赖 `video.js` / `public/netflix.html`；`server.js` 只保留 `appletv.handleAppletv` 一行挂载
  - 注释措辞改为“与其他全屏页同一做法”，功能与接口未变；本地 8787 实测 `/appletv.html` 正常，首页 3 个 tab、56 张卡片
- 2026-12-05（第三十三版：顶栏右侧主页键）
  - `appletv.html` / `.css` 新增 `#navHome` 独立玻璃胶囊，放顶栏最右；图标沿用 Aerial 房子线性 SVG
  - `appletv.js` 把主页键纳入 `navEls`，支持方向键到最右 + Enter；与返回键共用 `exitAerial()`，点击回 Aerial 而不是 iframe 内 `history.back()`
  - 保持 `#tabs` 只有三个 tab，不给主页键 `data-tab`，不影响 `setTab()` / `tabIndexOf()`
  - 证据：`test-script/shots/home-icon-tv-1080.png`；1920×1080 下点击与键盘 Enter 均实测回桌面
- 2026-12-05（第三十二版：详情右侧封面 + 位置内收）
  - `appletv.html` 详情层新增 `#dPoster > #dPosterImg`，`paintDetail()` 写入 `it.poster`，无封面时隐藏
  - 初始 `right:4.2vw` 视觉太贴右边缘，按反馈内收到 `right:9.5vw`、`top:14vh`、`width:16vw`、`aspect-ratio:2/3`；1280px 以下 `right:8vw`、`width:18vw`
  - 仍保留模糊环境背景；封面不参与焦点、不挡关闭按钮
  - 实测：1920×1080 下封面矩形 `[1430,151,307,461]`，距右边缘 183px；`atv-check` 新增封面用例，26/26
  - 证据：`test-script/shots/atv-detail-poster-left.png`
- 2026-12-05（第三十一版：详情背景改为 Apple 风格环境模糊）
  - `#detail .dart` 不再直接 `var(--img)` 铺满；改为渐变底 + `::before` 海报 `blur(54px) saturate(1.35) brightness(.82)`、`scale(1.08)`，`::after` 轻微压暗，`.dshade` 保留左侧黑色渐变保证正文可读
  - 目的：海报放大后本来就不清晰，改为 tvOS 式模糊环境底，右侧保留色彩层次，不抢标题
  - 实测：`ATV.detail('456623')` 详情页，`::before` 计算样式为 `blur(54px) saturate(1.35) brightness(0.82)`；`atv-check` 25/25
  - 证据：`test-script/shots/atv-detail-blur2.png`
- 2026-12-05（第三十版：修复剧集列表第 1 集按 ↓ 无效）
  - `pressDown()` 补 `deps` 分支：`F.dep < eps.length - 1` 时 `F.dep++` 并 `paint()`，末集才 `bumpEdge("down")`
  - 实测：剧集《你却爱着一个他》第 1 集按 ↓ 焦点到第 2 集；`atv-check` 新增用例通过，25/25
  - 证据：`test-script/shots/atv-ep-down-fixed.png`
- 2026-12-05（第二十九版：搜索观看记录补进「继续观看」）
  - `atv.resume[id]` 新增 `m` 磁贴快照（标题/类型/年份/封面/集数/时长等），退出播放器时一起落盘
  - 冷启动新增 `hydrateResume()`：先用 `m` 补 `CATALOG`；旧数据无 `m` 的按最近 `u` 取前 12 个查 `/json/appletv/detail` 补元数据，再 `applyProgress()` 重画首页
  - 实测：当前 `atv.resume` 中 6 条不在首页目录的记录，冷启动后「继续观看」从 2 张恢复到 6 张：大明王朝1566 / 寻梦环游记 / 疯狂动物城 / 性爱自修室第一季 / 末路爱侣 / 两大无猜
  - 证据：`test-script/shots/atv-continue-hydrated2.png`
- 2026-12-05（第二十八版：首播缓存识别 + 二次播放删片）
  - 取消开播前整集预扫描；`/hls` 立即下发，首帧恢复约 1–1.5 秒（本机实测）
  - 新增 2 分钟分片缓存：`/seg` 首次回源整片缓存，命中缓存不再请求上游；LRU 40 片 / 80MB / 30 分钟
  - 缓存分片直接解析 SPS/PTS，新增 `/admap` 返回广告区间；前端 HLS 预取 120 秒、每 900ms 轮询，到广告点 seek 跳过
  - 广告区间按清单文本 hash 落盘 `build/atv-admap.json`；`fresh=1` 二次播放直接删广告片，`duration` 从 2842.92s 变 2823.92s
  - 续播保留原时间轴；前端保存进度时加回已删除广告时长，避免进度错位
  - `findAdRuns()` 改为等下一片正片进缓存后再确认广告区间，避免渐进识别时只跳半个广告
  - 实测：首播 711 片，538s 起播 9 秒后到 566s；二次 fresh 706 片、广告 135–139 物理移除；全量 24/24、边界 12/12、广告单测 8/8
- 2026-12-05（第二十七版：TS 硬插广告过滤）
  - 新增 `appletv-adscan.js`：16KB 分片头探针，解析 PAT/PMT、首个视频 PES PTS 与 H.264/HEVC SPS；`findAdRuns()` 用正片 SPS 基线 + PTS 回绕/接回判定连续广告区间，至少 2 片且 ≥5 秒才删
  - `appletv-source.js` 的 `/json/appletv/hls` 增加 VOD 预扫描：抽样 2/3 片、异常区补扫 ±8 片、并发 64；命中后从清单删除广告片，按需补 `#EXT-X-DISCONTINUITY`，其余片仍走同源代理
  - 扫描结果按清单地址 + 文本 hash 缓存 6 小时，失败 5 分钟；25 秒超时或扫描失败放行原始清单，避免整片不可播
  - 实测《大明王朝1566》第一集 711→706 片（广告 135–139，540.8–559.8s），第二集 715→709 片（广告 132–137）；真实接口首次约 8–10 秒，缓存后直接命中
  - 新增 `test-script/atv-ad-check.js` 8 项：连续广告识别、时长、SPS 变化但 PTS 连续不误判、真实正片/广告头样本、剔除后保留正片、断点标记、同源改写；8/8 通过
  - 回归：`atv-check` 24/24、`atv-edge-check` 12/12；服务端已重启加载新模块
  - 已知边界：广告与正片使用完全相同 SPS/分辨率且 PTS 连续时检测不到；首次播放有 8–10 秒清单扫描等待
- 2026-12-05（第二十六版：第二排焦点缓冲区）
  - `.rail.cont .row` 顶部内边距由 `.2vw` 改为 `1.4vw`，修复电影/剧集第二排焦点卡片白环被本排 `overflow-y:hidden` 裁掉
  - 第二排焦点实测距本排上沿 15px、下沿 5px，白环完整；两排间视觉间距同时拉开
  - `atv-edge-check` 增加两条第二排白环完整性断言，12/12；全量 24/24
- 2026-12-05（第二十五版：纵向焦点居中）
  - 货架焦点由 `block:"nearest"` 改为 `block:"center"`，上下换排时焦点不再压在顶栏下面
  - 从第一排按 ↑ 回主视觉时 `#scroll` 平滑回顶，避免焦点落在视口外
  - `atv-edge-check` 增加「上移后焦点居中避开顶栏」「连续上移回主视觉自动回顶」，10/10；全量 24/24
- 2026-12-05（第二十四版：末行焦点与底部留白）
  - `#scroll` 增加 `scroll-padding-bottom:9vh`，焦点滚入时预留底部安全区
  - `#rails` 增加 `padding-bottom:9vh`，最后一排磁贴不再贴底
  - `atv-edge-check` 增加「最后一行焦点下方留白」断言，实测卡片底部距视口 85px；8/8 通过；全量 24/24
- 2026-12-05（第二十三版：主视觉避开《霸王别姬》）
  - `buildHome()` 组 Hero 时过滤标题为「霸王别姬」的条目，再取前 5；前端 `loadHome()` 对接口 Hero 数组做同样的兜底过滤
  - 影片不删除，仍保留在「电影」货架，只是不进入顶部自动轮播
  - 实测 Hero 变为「肖申克的救赎 / 你却爱着一个他 / 百日谎言 / 泰坦尼克号 / 今天是太阳雨」；全量 24/24
- 2026-12-05（第二十二版：电影/剧集各两排）
  - `buildRails()` 把首页每个货架拆成上下两段，每段 12 部；`railRows` 按视觉排记录，方向键上下在「电影上排 → 电影下排 → 剧集上排 → 剧集下排」间移动
  - 第二排不加分类标题，`.rail.cont` 去掉额外上边距，保持两排紧贴；每排仍可横向滚动
  - `atv-check` 新增「电影/剧集各两排」断言；全量 23/23，边界 7/7
- 2026-12-05（第二十一版：移除右上角紫色头像）
  - `public/appletv.html` 删除顶栏末尾 `<div class="avatar"></div>`；`public/appletv.css` 删除 `.avatar` 紫色渐变样式
  - `atv-check` 新增「右上角紫色头像已移除」断言，全量 22/22；WebView2 首屏顶栏右侧干净，无残留占位
- 2026-12-05（第二十版：首页改接站内主题，移除豆瓣依赖）
  - `appletv-source.js` 删除 `m.douban.com` 发现/匹配/详情逻辑与 `douban-detail` 路由；新增 `TOPICS`，抓 `topic/douban-top.html` 4 页电影（98 部）与 `topic/toplxj.html` 3 页剧集（65 部）
  - 主题卡片直接带 `data-vid`，`provider:"topic"`；详情/预热统一走 `action=detail&id=<vid>`，不再按片名搜索
  - 电影卡片误标「更新至第N集」时收敛为「电影」/「正片」/清晰度；剧集保留真实集数标记
  - `public/appletv.js` 详情一律走 `/json/appletv/detail`，评分优先用主题页分值（肖申克 9.7 不再显示源站 4.0），移除豆瓣分支与空态文案
  - 首页货架仍为「电影」「剧集」，Hero 来源「推荐」；抓取失败才回退 keke1 分类
  - 实测：`/json/appletv/home` `source:"topic"`、`items:163`、`hero:肖申克/你却爱着一个他/霸王别姬…`；WebView2 首屏 48 卡、无豆瓣；`atv-check` 21/21、边界 7/7、搜索 5/5
- 2026-12-05（第十九版：修复主页返回不回桌面）
  - `pressBack()` 在 `F.zone === "nav"` 时优先调用同源父页 `window.parent.amHome()` 退出 iframe；跨域时回落 `postMessage("am-home")`，只有独立打开（无父页）才用 `history.back()`
  - 原因：原实现只做 iframe 内 `history.back()`，历史里只有应用自己，退不回外壳桌面，表现为主页按返回无反应或黑屏
  - 实测（WebView2/CDP）：Apple TV 主页焦点在顶栏「立即观看」时按 Esc，`appHost` 由 `on` 变 `false`，回到 Aerial 桌面；全量 20/20、边界 7/7、搜索 5/5
- 2026-12-05（第十八版：搜索页去掉全部片目）
  - `searchDraft()` 空查询不再 `paintSearch(CATALOG.items,"")`，改为只渲染「搜索电影和剧集」空态，不展示全部 204 部片目
  - 搜索提示固定为「输入关键词后按「确定」搜索」；输入后仍只提示等待确定，不发请求
  - `.sgrid .nores` 跨满六列，避免空态文案被压成窄列换行
  - 实测：WebView2 搜索页 0 张卡片、无「全部片目」；`atv-search-check` 5/5，全量 20/20，边界 7/7
- 2026-12-05（第十七版：主页去掉豆瓣前缀）
  - `appletv-source.js` 首页货架标题改为「电影」「剧集」，不再返回「豆瓣高分电影 / 豆瓣热门剧集」
  - `public/appletv.js` 新增 `railTitle()`，兼容旧缓存里的豆瓣货架标题；Hero 类型改为「电影/剧集」，来源文案改为「推荐」
  - 实测：WebView2 主页货架 `["继续观看","电影","剧集"]`，Hero/货架均无「豆瓣」；全量 `atv-check` 20/20
- 2026-12-05（第十六版：搜索改为确定提交）
  - `public/appletv.js` 输入阶段只执行 `searchDraft()`：清空旧结果、提示「输入完成后按确定搜索」，不请求接口
  - `submitSearch()` 由 `OK/Enter` 触发；先本地过滤，再请求 `/json/appletv/search`，最终本地+全站合并去重；请求序号失效旧响应
  - 搜索结果出来后首次确定仍留在输入框，避免把输入确认误当成打开第一张卡；方向键 ↓ 才进入结果网格
  - 实测：`大明王朝1566` 输入中 0 卡，确定后 40 卡且首张片名精确；专项 4/4，全量 20/20，WebView2 实机通过
- 2026-12-05（第十五版：边界按键回弹反馈）
  - `public/appletv.js` 新增 `focusEl()` / `bumpEdge(dir)`；所有方向键在 `nav / hero / rail / detail / deps / sgrid / search / psheet / popt` 的实际边界调用
  - `public/appletv.css` 新增 `.bump-up/down/left/right` 与 `atvBump*` keyframes；只动 `translate`，保留 `.card.f` 的 1.08 缩放和 4px 白环
  - 同元素同方向 320ms 内不重复起跳；`prefers-reduced-motion` 沿用全局 0.001s 关闭
  - 实测：专项 `test-script/atv-edge-check.js` 7/7（货架左/右/下边界、顶栏上/左边界、货架中间上移不误触）；全量 `atv-check` 20/20；WebView2 实机顶栏 ↑ 与货架 ← 命中 `atvBumpUp/Left`
- 2026-12-05（第十四版：修复货架中间/底部按 ↑ 直接跳顶）
  - `pressUp()` 在 `F.zone === "rail"` 时先判断 `F.row > 0`：逐排上移并收敛列号，不再直接 `F.zone = "hero"`
  - 仅第一排货架按原规则处理：立即观看 → hero，资料库/搜索 → nav
  - 实测：`rail:2:0` 按 ↑ 依次到 rail 1 → rail 0 → hero → nav；资料库 2 排同样逐排返回，列号不越界
- 2026-12-05（第十三版：磁贴焦点外环对齐 Apple Music）
  - `public/appletv.css` 的 `.card.f` 原 `0 0 0 1px rgba(255,255,255,.22)` 改为 `0 0 0 4px #fff`，在磁贴外沿画 4px 实心白环，深投影保留
  - 保留 1.08 缩放与 12px 圆角；只改焦点视觉，不改焦点链、滚动和点击区域
  - 实机/无头截图确认白环完整显示，未压住海报内容
- 2026-12-05（第十二版：豆瓣首页 + 按片名回旧源 + 播放地址预热）
  - 首页「立即观看」改为豆瓣发现：「豆瓣高分电影」取 `movie_top250`、「豆瓣热门剧集」取 `tv_hot`，海报走 `/json/appletv/img` 并自动切豆瓣 Referer；豆瓣接口失败回退旧 keke1 首页
  - 新增 `GET /json/appletv/douban-detail`：豆瓣详情 + 按片名/年份搜 keke1，同名同年代才播；无片源返回 `playable:false`，详情页显示「暂无片源 / 豆瓣推荐 · 旧片源暂无同名条目」，播放键不再误开旧版
  - 进入首页自动预热 48 部推荐：`startPrefetch` 串行队列，每部解析完停 1 秒；keke1 搜索/详情 1.6s 间隔、429 退避 15~20 秒，用户搜索/详情暂停预热优先；`GET /json/appletv/prefetch` 查看进度
  - 豆瓣条目 `id` 统一为 `db:<doubanId>`，`provider:"douban"`；`toItem` 透传 provider/doubanId/score/desc，卡片右上角显示豆瓣评分，Hero 文案改为「豆瓣 电影/剧集」
  - 自测更新为豆瓣首页/搜索等待/豆瓣货架断言，17/20 通过；3 项失败仍是既有真实片源开播/时长/暂停（WebView2 实机正常）
- 2026-12-05（第十一版：继续观看最近观看排最左）
  - `atv.resume[id]` 新增 `u: Date.now()`，退出播放器时写入
  - `buildRails()` 的 `watching` 按 `u` 倒序，最新看的内容固定在第一张；旧数据无 `u` 时排在后面并保持目录顺序
  - 首页「继续观看」与资料库「继续观看」共用同一排序
- 2026-12-05（第十版：音效精简为环绕 / 低音）
  - 音效预设从 7 个收敛为 2 个：`杜比 · 环绕`（沿用原“电影”EQ/压缩/增益参数，仅改名）与 `杜比 · 低音`（参数不变）
  - 删除 `关闭 / 标准 / 电影 / 对白 / 夜间 / 音乐`；默认改为 `surround`，旧 `atv.sound=movie` 自动迁移，其他旧值回退 `surround`
  - `#pOpt` 只剩两行；`ATV.state().sound` 返回 `杜比 · 环绕` 或 `杜比 · 低音`
  - WebView2 实测两档切换参数正确，真实片源正常播放
- 2026-12-05（第九版：删字幕/画中画，接入 XSound 音效）
  - 播放器底部控件从 6 键减为 4 键：播放/暂停、-10、+10、音效；删除「字幕」「画中画」按钮，`#pCtl .k` 焦点链同步收紧
  - 信息层删除「字幕」行；保留「下一集 / 音效 / 信息」，剧集为 3 行，电影为 2 行
  - 新增 `public/vendor/xsound.min.js`（XSound 4.3.35，MIT）与 `xsound.LICENSE.txt`；音效图 `Equalizer → Compressor → Booster → Gain → Limiter`，默认 `杜比 · 标准`，7 个预设，持久化 `atv.sound`
  - 删除 `SUB_OPTS`、`AUDIO_OPTS`、`psState.subs/audio` 与 PiP toast；`ATV.state()` 用 `sound` 替代 `subs/audio`，新增 `ATV.sound()` 调试快照
  - 实测（WebView2）：视频 `readyState=4` 正常播放，`ATV.sound()` 返回 `engine=true/context=running`，切「夜间」压缩参数与「关闭」旁路均生效；无头 Edge 自测 17/20，失败仍是既有真实片源三项（与本次音效改动无关）
- 2026-12-05（第八版：修「继续观看」首页不显示）
  - 新增 `atv.resume`：退出播放器时把整片比例、时长、集数一起落盘；冷启动 `applyProgress()` 直接读比例，不再因为首页条目 `dur=0` 被跳过
  - 退出详情返回首页/资料库时立即 `buildRails()` 重排「继续观看」，并按原片 id 恢复焦点；不用等下次刷新
  - 实测：注入 40% 进度冷启动，首页出现「继续观看」并显示 40% 进度条；从详情返回后立即出现，卡片显示「还剩 50 分钟」
- 2026-12-05（第七版：修 Apple logo 左侧裁剪）
  - `public/appletv.html` 顶栏与主视觉两处 Apple logo 的 `viewBox` 从 `0 0 24 24` 改为 `-3 0 24 24`
  - 原因：SVG 路径实测 `getBBox().x=-1.855`，原视框把左侧 1.855 单位裁掉，表现为苹果图标左半边缺失；左扩 3 单位后留 1.14 单位余量
- 2026-12-05（第六版：补齐全站搜索）
  - 新增 `GET /json/appletv/search?q=`：走 keke1 `action=search&kw=`，Referer 用 `/search/<kw>.html`，5 分钟缓存，单次最多 30 条
  - 前端搜索从「只过滤已加载 155 部」改为「本地秒回 + 260ms 防抖全站补齐」；请求带序号，过期响应丢弃；搜索中/失败/结果数都有提示
  - 搜索结果直接复用 `toItem`、海报代理、详情层与播放器，不需要单独的数据通道
- 2026-12-05（第五版：裁掉「商店」分区）
  - 顶栏从 4 个分区改为 3 个：立即观看 / 资料库 / 搜索；`#tabs` 移除 `data-tab="store"`，焦点链与 `ATV.tab()` 同步
  - 原因：76/77 两套目录被切片成两套几乎相同的货架，「商店」没有交易/独家/价格差异，且与搜索的全量浏览重复
  - `/json/appletv/home` 不再返回 `store`；`watch` 调整为「Netflix 剧集 / Netflix 电影 / 新上架 / 为你推荐」四排，新上架取两边目录末尾混排
  - 自测改为 20 项，新增「顶栏 3 分区且货架含新上架」，**20/20 通过**
- 2026-12-05（第四版：接入 keke1 真实片源）
  - 新增 `appletv-source.js`：抓 `category/76`（Netflix 自制剧 71 部）+ `category/77`（Netflix 电影 84 部）各 3 页，30 分钟缓存；详情走 `action=detail`（带站点 Referer）；剧集集号重排；选线「集数优先」
  - 新增同源代理：`/json/appletv/hls`（重写清单）、`/json/appletv/seg`（透传 Range）、`/json/appletv/img`（海报）；只允许公网地址，挡内网 SSRF
  - `server.js` 仅在 `video.handleVideo` 后加一行分派（已登记变更申请），`video.js` 未改
  - 前端：目录改为 `/json/appletv/home` 实时加载；卡片/主视觉/详情/剧集缩略图全部真实海报；电影详情显示评分、地区、导演/主演简介；「立即观看」= 76 剧集 + 77 电影 + 推荐，「商店」= 热门电影 + 剧集精选 + 新上架
  - 播放器接真源：`hls.js` 播 m3u8，`video` 事件回写进度/暂停/时长/播完连播；±10 秒、点进度条、退出续播都作用到 `video.currentTime`；真实时长（m3u8）替代模拟时长
  - 自测：`test-script/atv-check.js` 改为真实源版 20 项，**20/20 通过**（真目录、真海报、电影/剧集详情、video 出画面、暂停、+10 秒、进度落盘、下一集、搜索、商店、待播）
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
