# module_music_contract

> **文档优先级**：同一行为在不同段落或版本记录里说法冲突时，**以时间最新的那条为准**；历史条目只作沿革，不再代表现状。


## 1. 模块名称 / 分支 / 负责
- 模块：音乐 App（Apple Music 风格播放器）
- 分支：`feature/music-home-boot`（从当前集成分支 `feature/apple-tv` 拉出；本次只修音乐首页数据链路，验收后合并回 `main`）
- 负责：音乐页的播放、队列、歌词、上次播放记忆、网格磁贴交互、**首页数据加载/缓存**

## 2. 职责范围
- 负责文件：`public/app.js`、`public/index.html`（音乐页外壳）、`public/style.css` 中 `.m*` / `#p-*` 段
- 本次跨模块改动：`server.js` 的网易云数据层（`getJSON` / `nm` / `nmHome` / `/json/home` 预热、登录/退出清理），登记为第 3.1 节
- 只读：`server.js` 的其它路由、`public/home.html`（Aerial 桌面的音乐磁贴只做入口）
- 跨模块改动：`server.js` 新增 `/json/now-playing` 两条路由 + `data/now-playing.json`，属于本模块的数据接口，已在第 3 节登记
- 跨模块改动：`server.js` 的 `/img` 封面代理新增内存 + 磁盘两级缓存（`data/img-cache`），属于本模块封面缓存链路，已登记于 §6.43

## 3. 对外暴露（HTTP）
| 方法 | 路径 | 入参 | 返回 |
|---|---|---|---|
| GET | `/json/now-playing` | — | `{id,name,artist,album,art,dur,src,at}` |
| POST | `/json/now-playing` | 同上字段（均可选） | `{ok:true, now:{...}}` |

- `at` 由服务端写入 `Date.now()`，用来判定哪份记录更新
- 落盘：`data/now-playing.json`，进程重启自动读回
- 调用方：`public/app.js` 的 `saveLast()` 每次切歌后写；`restoreLast()` 启动时读

## 3.1 首页数据（`/json/home`，2026-12-22 流动歌曲墙改版）
| 方法 | 路径 | 入参 | 返回 |
|---|---|---|---|
| GET | `/json/home` | — | `{storefront:"cn",source:"netease",loggedIn,mode,shelves:[],flow:{id:"flow",title:"为你推荐",style:"flow",items:[songCard]},failed?,stale?,error?,cachedAt}` |

- 首页只保留 **流动歌曲墙**：`shelves` 恒为 `[]`，不再下发任何歌单卡片 / 货架（`rec` 推荐歌单、`mine`、`fresh`、`daily`、`top` 均已下线）。`flow.items` 是融合后的歌曲卡片数组（结构同 `nmSongCard()`：`{id,type:"songs",attributes:{name,artistName,albumName,albumId,artwork:{url},durationInMillis}}`）。
- 融合规则：取 `/personalized?limit=8` 的推荐歌单（失败用 `/top/playlist?order=hot&limit=8` 兜底），并行取每个歌单 `/playlist/detail` 的前 12 首，按轮询交错（各歌单第 1 首 → 各歌单第 2 首……）合并、按歌曲 id 去重，上限 72 首；少于 24 首时用 `/personalized/newsong`、`/top/song` 补齐。
- 可用性门槛：**`flow.items.length >= 8`**；不足时返回 `error`，不把半成品按成功缓存，并优先回退 10 分钟内的上次成功结果。
- 缓存：组合结果 20s；`/personalized` 5 分钟、`/playlist/detail` 10 分钟、补歌接口 2 分钟；登录成功/退出/切换账号模式会清空 `cache`、`nmUid`、首页缓存和上次成功结果。
- 前端：`renderHomeContent()/renderFlow()` 把 `flow.items` 轮询分到三行 300px 圆角封面，`overflow:hidden` 无缝循环（三行速度 15.5 / 14.25 / 15 px/s，为原 31 / 28.5 / 30 px/s 的一半，负偏移错位；**三行统一向右 `-50%→0`**，轨道都从屏幕内可见的 primary 段起步、屏幕外镜像段 900ms 后用同 URL 缓存补齐）；卡片默认只显示封面，悬停/聚焦浮出歌名歌手，点击/Enter 直接 `playAt(flow.items, idx)` 播放，队列即全部融合歌曲；底部 `#flowNow` 玻璃迷你播放条显示当前歌曲并点按进播放页。墙面**不加边缘暗角遮罩**（原 `.flow-wall::after` 上下左右渐变已移除），悬停封面时主页四边不会出现一圈阴影。`?view=` 调试入口兼容无 `.info` 的流动卡片。
- 调用方：`public/app.js` 的 `fetchHomeOnce()` 校验 `flow.items` 非空（兼容旧 `rec` 货架）/ `loadHomeStable()`；启动遮罩归外壳（§6.27）。
- 进入等待门（2026-12-22 补）：`paintHome()` 调 `waitFlowCovers(12000)` 等 `.flow-seg-primary img` 全部 `load` 且 `decode()` 完成；单张 `error` 重挂 `src` 重试一次，排队中的 `complete=true / naturalWidth=0` 最多给 5s 兜底；全部就绪后 `notifyHomeReady()` 隐藏 `#loading` 并在两帧 rAF 后向父页发 `am-ready`（外壳另有 15s 兜底，见 `module_shell_contract.md` §3.5）。primary 封面统一 `fetchpriority="high"`；`primeCoverImg()` 跳过 `.flow-mode`、`primeFlowImg()` 不重挂 `src`，避免打断/取消在途封面。`boot()` 把 `restoreLast()/syncFlowNow()` 延后到 `homeCoverReady.then(...)` 之后，防止恢复上次播放的播放页大图/歌词请求抢占并取消主页封面；镜像段仍 900ms 后复用同 URL 缓存补齐。
- 首页数据缓存（2026-12-22 补）：`localStorage["am_home_cache_v1"]` 存上次成功的首页数据（TTL 7 天，要求 `flow.items.length >= 8`）；`loadHomeStable()` cache-first，命中即 `paintHome(cached)` 走等待门，同时后台最多重试 2 次刷新写回缓存；进入后按 §6.45 用新数据/预载封面把当前流动墙平滑更新为最新内容；无缓存仍走原 3 次重试 + 每 4s 后台补拉。
- 封面缓存：`/img` 为服务端两级缓存（内存 LRU 240 张/32MB + `data/img-cache` 磁盘 1200→800），浏览器 `cache-control: public, max-age=2592000, immutable`，响应头 `x-img-cache: net|mem|disk` 便于排查（§6.43）。
- 依赖：`module_shell_contract.md` 的 `/music` 静态路由与进入等待；上游 `netease` API 3000。

## 3.2 账号模式：自己账号 / 朋友账号（2026-12-22 补）
| 方法 | 路径 | 入参 | 返回 |
|---|---|---|---|
| GET | `/json/nm/state` | — | `{loggedIn,nickname,mode}`（`mode`: `self` / `friend`） |
| GET | `/json/nm/mode` | `mode=self\|friend` | `{ok,mode,playlistId?,error?}`；已登录切到 friend 时同步创建/校验 musicapi，失败回滚原模式 |
| GET | `/json/nm/qr/check` | `k`, `mode=self\|friend` | 803 时保存 cookie 与所选模式；friend 模式随后立即创建（或复用）`musicapi` 歌单，返回 `{state:"ok",nickname,mode,friendError?}` |
| GET | `/json/nm/like` | `id`, `like=1\|0` | self：只调 `/like`；friend：`/playlist/tracks` 增删 + `/like` 红心，任一步失败回滚并返回 `{ok:false,error}` |
| GET | `/json/nm/library` | — | self：原红心逻辑，`playlists:[]`；friend：`liked/likedIds` 只取 musicapi 歌单（新加在前）；`artists/playlists` 为空，附 `playlistId/playlistName`。2026-12-22 起前端资料库只展示 `liked` 歌曲，不再展示专辑/艺人 |
| GET | `/json/nm/liked` | — | self：`/likelist`；friend：musicapi 歌单曲目与 id |
| GET | `/json/nm/logout` | — | 清 cookie，模式重置为 `self`（保留 `.nm-mode` 记住的 friendUid/friendPid 供重登复用） |

- 持久化：`.nm-mode` 保存 `{mode,friendUid,friendPid}`；旧版纯文本 `self/friend` 兼容读取。重登只复用应用自己创建并记住的那个 `musicapi`，朋友账号原有同名歌单不会被当作隔离歌单（首次进入一定新建，保证初始为空）。
- 朋友账号隔离规则：不读取朋友原有歌单、收藏专辑/艺人、红心列表；首次进入资料库为空；点 ♡ 往 `musicapi` 加歌并点网易云红心，取消 ♡ 从歌单删除并取消红心；资料库只保留「歌曲」栏，只读取 `musicapi` 歌单的 `liked` 数据。
- 前端：门禁 `#gate` 二维码下方与账号弹窗二维码下方都有「自己账号 / 朋友账号」切换（`modeDesc()` 文案说明）；门禁支持 ← → / Enter 切换；账号弹窗已登录时切换模式会自动清首页缓存并刷新到干净的 `/music`（已移除「回首页刷新」按钮，见 §6.46）。
- 本地喜欢缓存完全隔离：`localStorage` 使用 `am_likes_self` / `am_likes_friend`（self 首次兼容读取旧 `am_likes`）。
- 依赖上游接口：`/personalized`、`/top/playlist`、`/user/playlist`、`/playlist/create`、`/playlist/track/all`、`/playlist/tracks`、`/like`、`/likelist`、`/album/sublist`、`/artist/sublist`。

## 4. 页面内变量（`app.js` 作用域内，外部不要直接依赖）
- `queue`：当前播放队列 `[{id, attributes, previewUrl?, stream?}]`
- `qi`：当前索引
- `LAST_KEY = "amLastTrack"`：`localStorage` 里的镜像记录，字段与服务端一致
- `saveLast(force)` / `applyLast(raw)` / `restoreLast()`：记录与恢复

## 5. 依赖
- 依赖 `server.js` 的 `/json/home` 取首页流动歌曲墙 `flow.items`（§3.1）
- 依赖 `server.js` 的 `/img?u=&w=` 封面代理两级缓存（§6.43），首页/播放页封面复用
- 依赖 `server.js` 的 `/json/preview?id=` 取音源，返回的 `stream` 指向 `/audio?id=`
- 依赖 `server.js` 的 `/audio?id=` 流式代理（带 Range，见 §6.32）
- 依赖 `server.js` 的 `/json/nm/state` 判断登录与账号模式（§3.2）
- 依赖 `server.js` 的 `/json/nm/mode` 切换/记住自己或朋友账号模式
- 依赖 `server.js` 的 `/json/nm/logout` / 扫码登录回调；登录态与模式变化会清空首页与单接口缓存
- 依赖 `module_shell_contract.md` 的静态路由把 `/music` 指到音乐页
- 依赖 `netease` API（默认 `127.0.0.1:3000`）的 `/personalized`、`/top/playlist`、`/playlist/detail`、`/personalized/newsong`、`/top/song`、`/user/playlist`、`/playlist/create`、`/playlist/track/all`、`/playlist/tracks`、`/like`、`/likelist`、`/album/sublist`、`/artist/sublist`

## 6. 修改范围与风险
1. `restoreLast()` 只在页面初始化调用一次，且要求 `queue` 为空、`audio.src` 为空；若将来在初始化前预加载队列，恢复会被跳过
2. 服务端记录与 `localStorage` 冲突时按 `at` 时间戳取新的（容差 5 秒）
3. 没有 `id` 的曲目按歌名记录，`src` 一起存下来，重开可以直接出声；有 `id` 的曲目重开时若无 `src` 会重新问 `/json/preview`
4. 本模块不存播放进度：重开是这一首，从头放
5. 返回键语义（以 2026-12-05 版本为准，旧条目已失效）：
   - 搜索中 → 关搜索；
   - 列表页（`#pl`）开着 → 只收列表，不弹任何确认；
   - 其它内容层（详情 / 播放页 / 资料库 / 账号）→ 逐层退；
   - 焦点在顶部「播放列表」这一项（`#tab-plist`）→ **直接回主屏**（`exitToHome()`：收列表 → 复位 `state`/滚动 → `goHomeSoft()`），tvOS 没有确认框。
   - 详情、播放页、资料库、搜索都只逐层退，不弹任何确认。
6. `focusPLTab()` 改完 `state` 必须 `FSM.sync()` 一次，否则状态机点位停在旧格，下一次方向键会从错误起点走（曾导致「Esc 后按方向键乱跳」）
7. `fsmAlign()` 在 `music.grid` 分支每次对齐 `nodeId` 到 `state.row/col`，这是老分支（搜索框、库、账号）改 state 后状态机不失真的唯一保障，删掉会复发第 6 条

## 6.1 3D 视差（2026-12-05 补）
- `tiltTo(el, dx, dy)`：按移动方向写 `--tx = dx*3`、`--ty = -dy*2`，260ms 后归零；`prefers-reduced-motion` 直接跳过。
- 触发点：`music.grid.onEnter(n, prev)` 按 `n.col-prev.col` / `n.row-prev.row` 算方向后调用，只在货架内移动时倾斜，跨行/换层不动。
- 视觉：`.card.focus`（perspective 1000px，rotateX ±3° / rotateY ±2°，scale 1.045）、`.trow.focus`（perspective 1400px，±1.5° / ±0.8°，scale 1.015）；缓动 0.28s / 0.24s，曲线同 `--ease-focus`。
- 约束：只写自定义属性 `--tx/--ty`，不碰 `transform`（行位移归 ScrollEngine）；`style.css?v=44`、`app.js?v=53`。
- 证据：`test-script/shots/music-15-tilt.png`、`test-script/shots/music-16-tilt-row.png`

## 6.2 换页转场（音乐页 3，2026-12-05 补）
- 全屏页（`#detail` / `#player` / `#library` / `#account` / `#menu` / `#pl`）统一走**分层 push/pop**：`pushIn`（从 `translateX(2.6%)` 推到 0，opacity 前 38% 到位）、`pushOut`（反向 `translateX(-1.4%)` 淡出）。时长沿用 `--dur-page .34s` + `--ease-page` / `--ease-page-out`，不做缩放、不做模糊。
- `#queue`（待播清单）与歌词层保留纯 crossfade（`panelIn`/`panelOut`），因为它们是叠在播放页上的弹层，位移会和卡片入场动画打架。
- 只动面板自身 `transform`，不碰 `#stage`（JS 等比缩放）与行/网格（ScrollEngine）。
- `prefers-reduced-motion` 下 push 全部关闭。
- 实测：打开详情 `43.97px → 0`（opacity 0.37→1），关闭 `0 → -3.4 → -23.9` 收尾；`style.css?v=46`。

## 6.3 空状态（音乐页 4，2026-12-05 补）
- `emptyState(kind, title, note)` 统一组件：112px 描边 SVG（`search` 放大镜 / `music` 音符 / `list` 清单）+ 26px 标题 + 17px 引导语，颜色只用 dim，居中，入场复用 `panelIn`。
- 覆盖三处：搜索无结果（独立空态，不渲染空货架）、播放列表为空、资料库分类为空。
- 测试替身：`/json/search?q=zz…` 返回空列表，专测空态。
- 证据：`test-script/shots/music-18-empty-search.png`。

## 6.4 搜索独立页（音乐页 7，2026-12-05 补）
- 结构：`#s-page`（`z-index:22`，全屏）＝ 大标题 + 搜索条（`#sp-bar` / `#s-q` / `#s-go`）+ 结果区 `#s-body` + 底部提示。**不再把结果铺在货架上**。
- 入口：焦点在顶部「搜索」tab（`data-tab="2"`）按 Enter（`keydown` 的 grid 分支与 `activateFocused()` 两处都接了）。旧的顶部搜索胶囊 `#searchbar` 保留但不作为入口。
- 焦点三档：`0` 搜索框 / `1` 搜索按钮 / `2..n` 结果行。↑ 从结果直接回搜索框，←→ 在 0/1 之间，↓ 进结果，Enter 执行搜索或播放选中的歌（`playAt(items, i, {kind:"search"})`）。
- 输入仍走物理键盘（产品已确认）：`#s-q` 自己吞掉 Enter/Escape，其余按键交给系统输入法；`spKey()` 只吃方向/确认/返回。
- 转场：进/出都走 `pushIn` / `pushOut`，与 §6.2 同一组令牌；`prefers-reduced-motion` 关闭。
- 空结果复用 §6.3 的 `emptyState()`；`#s-body` 自身滚动、隐藏滚动条（`spKeepVisible` 保焦点行可见）。
- `style.css?v=47`、`app.js?v=56`。证据：`test-script/shots/music-19-searchpage.png`。

## 6.5 鼠标右键长按取消磁贴（2026-12-05 补）
- 入口：在 `#inner` 的 `.card` 上**鼠标右键**按住 **600ms**；移动超过 12px 或提前松开取消。左键普通点击保持原行为。
- 弹层：`#cardConfirm`，标题“取消这个磁贴？”，副标题带磁贴名，按钮“保留 / 取消磁贴”；默认焦点在“保留”，`←/→` 切换、`Enter` 确认、`Esc` 关闭。
- 右键屏蔽系统菜单：卡片上和确认框打开时 `contextmenu` 一律 `preventDefault()`。
- 确认后：从 DOM 移除该卡片，重排同排 `data-col`；若该货架已空则移除整块，并把后续货架 `data-row` 连续上移。隐藏 id 写入 `localStorage` 的 `amHiddenCards`（字符串数组），下次渲染 `renderShelves()` 直接过滤。
- 边界：只作用于 `.card` 磁贴，不作用 `.trow` 歌曲行；不修改服务端歌单/收藏数据，只影响当前浏览器视图。
- 版本：`app.js?v=72`、`style.css?v=58`。
- 证据：`test-script/shots/music-card-confirm-1080.png`、`music-card-removed-1080.png`。

## 6.6 鼠标恢复与主页滚轮（2026-12-05 21:50 补）
- 不再主动给 `html/body` 加 `nocursor`：`embed=1` 启动、进入播放页、进入音乐主页均保持系统指针可见（`cursor:auto`）。
- `#inner` 货架仍由 `ScrollEngine` 做 transform 滚动，原生 `overflow` 不生效；新增 `wheel` 监听，将 `deltaY` 映射到同一套 `ScrollEngine` 目标值，仅在 `state.mode === "grid"` 时接管。
- 滚轮向下内容上移，范围 `0..-(inner.scrollHeight - scroller.clientHeight + PAD_BOTTOM)`；与键盘 `keepVisible` 共用滚动器，不新增第二套动画。
- 版本：`app.js?v=73`；`style.css?v=58` 不变。
- 证据：`test-script/music-wheel-check.js`、`test-script/shell-mouse-check.js`。

## 6.7 播放页鼠标悬停焦点（2026-12-05 22:02 补）
- 进入播放页默认**不画焦点**：新增 `state.ctrlVisible`，`paintFocus()` 在 `player` 模式只有它为 `true` 时才给控制键/清单键加 `.focus`；`playAt()` / `openPlayerOnly()` 入场都置 `false`。
- 鼠标真实位移（`mousemove`）驱动悬停：指到 `#p-ctrl` 的 5 个键就落到对应 `state.ctrl`，指到 `#p-queue` 就落 `state.qFocus`；移到封面、进度条或空白区即熄灭。`mouseover` 不参与播放页，避免页面刚打开时指针恰好停在按钮上就自动亮焦点。
- 点击全屏歌词键走 `focusLyricsKeyThenOpen()`：先亮 `lyr` 焦点，160ms 后进全屏歌词；点击清单键走 `focusQueueAndOpen()`：先亮清单键，280ms 后展开清单。两者都不再直接跳层，保留“点击先看到焦点”的反馈。
- 键盘仍是显式操作：播放页里按任意方向/确认键会置 `state.ctrlVisible = true`，保持原有遥控器可用性。
- 禁用项（无歌词的歌词键、空队列的清单键）不进入悬停焦点，`is-disabled` 同时屏蔽缩放/白环。
- 版本：`app.js?v=74`、`style.css?v=59`；证据：`test-script/player-mouse-focus-check.js`、`test-script/shots/player-hover-focus.png`。

## 6.8 资料库右侧鼠标滚轮（2026-12-05 22:06 补）
- `state.mode === "library"` 时，鼠标滚轮只在指针位于 `#l-content` 内接管；左侧 `#l-cats` 不参与。
- 滚轮映射到当前右侧容器的 `ScrollEngine`：2026-12-22 起资料库只保留歌曲栏，歌曲走 `#l-grid` 大封面网格（不再有 `#l-list` 歌曲列表）；内容向下滚、视图向上移，范围 `minY..0`，`minY = min(0, lcontent.clientHeight - (paddingTop + wrap.scrollHeight))`。
- 只改内容的 transform，不改 `LIB.cat`/`LIB.r`/`LIB.c`，也不抢占当前焦点；内容未溢出时直接放行。
- 版本：`app.js?v=75`；`style.css?v=59` 不变。
- 证据：`test-script/library-wheel-check.js`。

## 6.9 音乐主页按行滚轮（2026-12-05 22:20 补）
- 主页 `state.mode === "grid"` 且非搜索结果时，滚轮不再做连续像素平移；一次滚轮手势只跳一个货架行：向上滚轮 = 上一行，向下滚轮 = 下一行。
- 目标位置按目标货架 `shelf.offsetTop - PAD_TOP` 计算，并夹在 `0..-(inner.scrollHeight - scroller.clientHeight + PAD_BOTTOM)`；滚完把焦点落到该行第 0 张卡片。
- 鼠标悬停不再改主页焦点（移除 `mouseover` 的 grid 分支），焦点只由滚轮/键盘/左键点击决定，避免滚货架时指针扫到别的卡片导致焦点和页面一起乱跳。
- 左键点击卡片时，`paint()` 通过 `noGridScroll` 跳过 `keepVisible()`，只激活卡片，不因为重画焦点去挪动页面位置。
- 搜索结果仍保留连续阻尼滚动；资料库右侧滚轮行为不变。
- 版本：`app.js?v=76`；`style.css?v=59` 不变。

## 6.10 资料库默认焦点与鼠标点击（2026-12-05 22:30 补，23:05 修正；2026-12-22 资料库只保留歌曲）
- 进入资料库默认停在左侧分类（资料库只保留「歌曲」，首次进入为「歌曲」），`LIB.zone = "cat"`，不自动把焦点落到右侧第一张卡。
- 鼠标悬停不再改变资料库焦点，避免指针恰好停在内容区时一进来焦点就被卡片抢走。
- 鼠标点击左侧「歌曲」只把焦点移到该分类行并刷新内容；不会自动跳进右侧内容区。
- 点击右侧歌曲卡仍是激活动作（从这首歌开始播喜欢队列），此时才把 `LIB.zone` 置为 `content` 并记住卡片位置。
- 左右方向键仍沿用原键盘语义：右键从分类进入内容区，左键从内容区退回分类。
- 版本：`app.js?v=79`；`style.css?v=60` 不变。

## 6.11 右上角返回按钮（2026-12-05 22:45 补）
- `public/index.html` 在 `#stage` 末尾、`#toast` 之后新增 `#backBtn`（`role="button"`、`tabindex="0"`、`aria-label="返回"`），图标为 24px Apple 风格左向 chevron。
- `public/style.css` 新增 52px 圆形毛玻璃按钮：`top:38px; right:36px; z-index:90`，`background:rgba(255,255,255,.11)`、`backdrop-filter:blur(22px) saturate(180%)`，只在 `.on` 时显示；层级高于退出确认 `#quit`(70) / 磁贴确认 `#cardConfirm`(80)，低于 `#splash`(9999)。
- 显示条件：主页根态（`state.mode === "grid"`、无内联搜索、`SP.open`/`PL.open` 均关闭）隐藏；资料库、详情、播放页（含全屏歌词）、待播清单、播放列表、账号、菜单、退出确认、内联搜索、独立搜索页都显示。
- `public/app.js` 新增 `syncBackBtn()`，在 `paint()` 与 `openSearch` / `openSearchPage` / `closeSearchPage` / `openPL` / `openAccount` / `openQuit` 等不经过 `paint()` 的开合节点显式调用，避免图标显示滞后。
- `goBack()` 按层级回退：`CARD_CONFIRM` → `SP.open` → `PL.open` → `queue` → `player`（全屏歌词先 `closeLyricsFull()`，否则 `closePlayer()`）→ `detail` → `library` → `account` → `menu` → `quit` → `plist` → `search/searchActive`；点击和 Enter/Space 共用同一入口，`preventDefault/stopPropagation` 防止穿透到底层卡片。
- 版本：`app.js?v=78`；`style.css?v=60`。

## 6.12 音乐主页鼠标磁铁焦点（2026-12-05 23:20 补）
- `mousemove` 在 `state.mode === "grid"` 且非搜索结果时调用 `gridHoverAt()`；用 `document.elementFromPoint(x,y)` 命中 `#inner .card / .trow`，把 `state.row/col` 落到该卡并重画焦点。
- 磁铁焦点只改 `state.row/col` 与白框，置 `noGridScroll = true` 跳过 `keepVisible()`，页面不因悬停而滚动或跳动；鼠标横向划过一排卡片只移动焦点。
- 滚轮换行写入 `gridHoverHoldUntil`（650ms），动画期间鼠标经过不抢焦点，避免滚轮与磁铁互相打架。
- 搜索结果保持原自由滚动和点击语义，不启用主页按行磁铁；点击卡片仍走原激活逻辑。
- `#cardConfirm` 打开时忽略主页磁铁，避免确认层背后的货架被改焦点。
- 版本：`app.js?v=81`；`style.css?v=60` 不变。

## 6.13 主页键与右上角胶囊左移（2026-12-05 23:55 补）
- `public/index.html` 在 `#top .pill.right` 内、「账号」之后新增 `#tab-home`（`class="tab home"`，`role="button"`，`aria-label="返回 Aerial 主屏幕"`），与「播放列表 / 继续播放 / 账号」处于同一个胶囊。
- `public/style.css` 新增 `.pill .tab.home`：64px 宽、28px 房子图标、无文字内边距，普通态白色描边，焦点态沿用 `.pill .tab.focus` 的白底黑图标；鼠标悬停 `:not(.focus)` 也变白底，和 Aerial 桌面图标反馈一致。
- `#top` 保持 `display:flex;justify-content:space-between`，右侧胶囊变宽后自动向左扩展，主页键固定在最右；不改左侧「现在收听 / 资料库 / 搜索」胶囊宽度。
- `public/app.js` 的顶部焦点行 `$$("#tabs .tab").concat($$("#top .pill.right .tab"))` 自动把 `#tab-home` 纳入键盘序列；Enter 分支在 `state.col >= 4` 时调用 `topBtn.click()`，主页键走独立 click → `goHomeSoft()`（260ms 退场后 `goHome()`，iframe 内发 `parent.postMessage("am-home","*")`）。
- 播放页仍由 `#stage.playing #top{display:none}` 隐藏顶栏，主页键不进入播放页；主页根态不显示返回按钮，主页键承担回 Aerial 的出口。
- 版本：`app.js?v=82`、`style.css?v=61`；证据：`test-script/shots/home-icon-music.png`。

## 6.14 返回按钮图标与右上角安全区位置（2026-12-06 00:15 补）
- `#backBtn` 内层图标从左向 chevron 换成 U 形回转箭头：两条 `stroke` 路径，`stroke-width:2.4`、圆角端点，视觉与用户给的参考图一致；图标 38×38，放在 52px 圆形毛玻璃按钮内，普通态白色描边、悬停/焦点沿用原反馈。
- 按钮位置从 `top:38px;right:36px` 调整为 `top:34px;right:96px`，水平右缘正好落在音乐页 5vw 安全区，和用户标注的红色落点对齐；仍对所有非主页根态统一生效（资料库/详情/播放页/搜索/播放列表/账号/菜单/退出确认）。
- 行为不变：点击/Enter 仍走 `goBack()`，按层级回退；`syncBackBtn()` 控制显隐。
- 版本：`style.css?v=62`；`app.js?v=82` 不变。证据：`test-script/shots/back-final.png`。

## 6.15 资料库右侧鼠标磁铁焦点（2026-12-06 00:40 补）
- `public/app.js` 新增 `libHoverAt(x,y)`，只在 `state.mode === "library"` 时由全局 `mousemove` 调用；指针落在 `#l-content .lcard`（2026-12-22 起歌曲也用大封面 `.lcard`）上时，把 `LIB.zone` 切到 `"content"`，并按 `data-li` 和 5 列规则写 `LIB.r/LIB.c`。
- 复用主页磁铁的约束：只改焦点和状态，不调 `libKeepVisible()`；`noLibScroll` 标志在 hover 期间屏蔽自动滚动，所以内容区不会追着鼠标跑。进入资料库不动鼠标时仍保持左侧当前分类焦点；真正移动指针到右侧才切到内容区。
- 磁铁聚焦后同步状态机：当前栈顶是 `music.lib.content` 时 `FSM.sync("i"+idx,...)`，否则 `fsmAlign()` 压入内容层；鼠标停住后按方向键从当前卡片继续走（实测 hover 第 7 张后按 → 到第 8 张）。
- 左侧分类仍只响应点击，不做悬停抢焦点；点击右侧卡片仍走原 `libActivate()`。
- 版本：`app.js?v=83`；证据：`test-script/shots/lib-hover-focus.png`。

## 6.16 歌单详情曲目：鼠标只跟焦点，上下只走滚轮（2026-12-06 补）
- `#d-tracks .tr` 的 `mouseover` 只把 `state.tr` 落到指针下的行并重画白框；新增 `noDetailScroll` 标志，让 `paintFocus()` 跳过 `scrollTrackList()`，列表保持当前 `#d-inner` 位移，不再追着鼠标上下跑。
- 详情页滚轮接管：`state.mode === "detail"` 且指针落在 `#d-tracks` 内时 `e.preventDefault()`，不逐行改焦点，而是和资料库内容一样把 `delta` 交给 `ScrollEngine`，直接调 `detailScroller().setTarget(...)` 平移 `#d-inner`；范围夹在 `-(#d-tracks.scrollHeight - clientHeight)..0`。指针在封面等列表外时滚轮不接管。
- 曲目行用 `data-i` 映射；焦点仍由鼠标悬停或键盘决定，滚轮只负责列表位移，所以指针不动时滚轮只滑内容、不跳焦点。
- 版本：`app.js?v=85`；证据：`test-script/shots/detail-wheel-scroll.png`。

## 6.17 右上角返回按钮改成主页键同款胶囊（2026-12-06 补）
- `#backBtn` 不再是 52px 圆钮：改成 88×60、`border-radius:30px` 的横向胶囊；初版 `right:96px`、`top:34px`，最终定位见 §6.20。
- 反馈对齐顶部主页键 `.tab.home`：静止态半透明毛玻璃、白色 U 形回转箭头；鼠标悬停/键盘 focus 变纯白底 + 深色图标 + `scale(1.05)`，`:active` 回弹到 `.96`，focus 额外保留青色焦点环。
- 点击行为不变：仍走 `goBack()`；资料库根/最近喜欢等 `state.mode === "library"` 时 `closeLibrary()` 回 Apple Music「现在收听」主页，再按返回或点顶部 home 才回 Aerial 桌面。
- 实测 1920×1080：`#backBtn` 布局盒 `88×60`、圆角 `30px`；hover 时 `background=rgb(255,255,255)`、`color=rgb(23,23,26)`、`transform=scale(1.05)`；`最近喜欢` 页标题与曲目列表不受影响。
- 证据：`test-script/shots/back-pill-recent.png`、`test-script/shots/back-pill-hover.png`；初版版本 `style.css?v=63`。

## 6.18 所有横向货架增加左右胶囊（2026-12-06 补）
- `renderShelves()` 给每个非 `stack` 货架的 `.shelf-head` 末尾追加 `.shelf-nav`：两颗 44×30、圆角 15px 的胶囊，分别放左/右 chevron SVG（`data-dir="-1"` / `"1"`），鼠标点击只滚动当前 `.row`。
- `shelfScrollRange()` 取 `min(0, clientWidth - scrollWidth)`；`scrollShelfBy()` 每次按视口宽度 80% 平移，夹在 `max..0`；有 `ScrollEngine` 走弹簧，没有则直接写 `translate3d`。
- `syncShelfNav()` 根据当前 target 设置左右禁用态；`syncShelfNavs()` 在 `paint()` 与首帧渲染后执行；行不溢出时整组 `hidden`。
- 点击胶囊 `preventDefault()` + `stopPropagation()`，不改 `state.row/col`、不移动白色焦点，键盘/遥控器原路径不变。
- 初始 `推荐歌单/新歌速递/官方榜单/我的歌单/每日推荐` 都显示胶囊；左键初始禁用，点右键后左键启用。实测首行右移 `-1459px`，焦点仍是原卡片。
- 版本：`app.js?v=86`、`style.css?v=65`；证据：`test-script/shots/shelf-capsules.png`、`test-script/shots/shelf-capsules-scrolled.png`。

## 6.19 全屏歌词滚轮上下浏览（2026-12-06 补）
- 全屏歌词（`state.zone === "lyrics"` 且 `#p-lyrics.fullscreen`）接管鼠标滚轮：`e.preventDefault()`，把 `delta` 交给 `lyricScroller()`，只平移 `#p-lyrics-inner`，不切歌、不改 `audio.currentTime`。
- 歌词滚动器改为和主页/详情同一套 `ScrollEngine`（`axis:"y"`、`response:0.42`、`damping:1`）；创建时把 `.inner` 的 CSS `transition` 置空，避免引擎每帧写 transform 与 0.5s transition 叠加产生拖尾。没有 `ScrollEngine` 时仍退回原来的 transform + CSS transition。
- 范围 `-lyricMaxScroll()..0`，`lyricMaxScroll = max(0, inner.scrollHeight - p-lyrics.clientHeight)`；滚轮向下内容上移、向上内容下移，到顶/到底夹住，不露出空白。
- 手动浏览后 `lyricManualUntil = Date.now() + 4000`；`timeupdate` 仍更新 `.cur`，但 4 秒内不执行自动跟唱滚动；停手 4 秒后下一帧 `timeupdate` 回到当前句。`jumpLyric()`、`openLyricsFull()`、`closeLyricsFull()`、`renderLyrics()` 都会清零手动状态。
- 打开全屏歌词的提示改为「↑↓ 上一句/下一句 · 滚轮 浏览 · Enter 播放 · ← 返回」。
- 实测（WebView2 1920×1080，`/music?embed=1`，歌单详情 → 播放 → 全屏歌词）：`#p-lyrics` 盒 `1920×1080`、`.left opacity=0`；滚轮 `deltaY=260` 后 `transform` 从 `0` 到 `-259.874px`，反向 `deltaY=-520` 回到 `-0.126px`；同一过程 `#p-t0` 不变，说明没有改播放进度。CDP 真实 `Input.dispatchMouseEvent` 滚轮同样 `0 → -260px → 0`。
- 证据：`test-script/shots/lyric-fullscreen-clean.png`、`lyric-fullscreen-wheel-down.png`、`lyric-fullscreen-wheel-up.png`；脚本 `test-script/lyric-fullscreen-shot.py`。

## 6.20 返回键定位与主页键中心对齐（2026-12-06 补）
- 用户要求：返回以后固定在这个 x/y 位置；不是取代 home 键，不要改 home 键的行为，只改之前返回键的定位。
- `#backBtn` 从 `top:34px; right:96px` 改为 `top:52px; right:94px`，尺寸仍 `88×60`、圆角 30；布局盒 `[1738,52,88,60]`，中心 `[1782,82]`。
- 顶部主页键 `#tab-home` 布局盒 `[1750,52,64,60]`，中心同为 `[1782,82]`；两者中心对齐，主页键仍独立显示、独立点击回 Aerial，不共用 `#backBtn`。
- 实测 1920×1080：主页键 `[1750,52,64,60]`，返回键 `[1738,52,88,60]`，center 都是 `1782,82`；进资料库后 `#backBtn.on`，点击仍走 `goBack()`。
- 版本 `style.css?v=66`；证据：`test-script/shots/backpos-home.png`、`backpos-library.png`；脚本 `test-script/back-position-check.py`。

## 6.21 搜索态 home 槽位换返回键 + 搜索结果鼠标焦点（2026-12-06 补）
- `syncHomeBack(on)` 只改顶部 `#tab-home` 槽位：搜索态（`state.mode === "search"`，或 `searchActive` 且仍在 `grid`）把房子 SVG 原地换成 `#backBtn` 同款 U 形回转箭头，加 `.is-back`；退出搜索恢复房子图标和「返回 Aerial 主屏幕」的 aria/title。
- `syncBackBtn()` 在搜索态不再显示 88×60 的 `#backBtn` 浮层，避免和 home 槽位上的返回键叠两层；`#tab-home` 点击在搜索态走 `closeSearch()`，非搜索态仍走 `goHomeSoft()`。home 键的正常行为没有被替换。
- `.pill .tab.home.is-back` 保持 64×60 圆胶囊，半透明毛玻璃底、30px U 形箭头；位置仍与顶部 home 槽位一致。
- `gridHoverAt()` 移除 `searchActive` 早退；搜索结果 stack 列表里每个 `.trow` 在 `rows` 中单独占一行，`data-row` 是货架序号，不能直接当焦点行；改为按元素反查 `rows` 下标，设 `state.row = sr`、`state.col = 0`，并用 `noGridScroll` 只换焦点、不滚动页面。
- 实测 1920×1080：音乐首页 home 槽位 `[1750,52,64,60]`、房子图标；点搜索 tab 后同一槽位变 U 形返回图标，`#backBtn` 不显示；搜「李荣浩」后焦点第一行，鼠标移到第 6 行焦点从 `col 0` 变 `col 5`；点右上角返回退出搜索，房子图标恢复。
- 版本：`app.js?v=88`、`style.css?v=67`；证据：`test-script/shots/search-focus-hover.png`、`search-back-home.png`；脚本 `test-script/search-focus-check.py`。

## 6.22 待播清单点击后鼠标移出仍展开（2026-12-06 补）
- 问题：点歌名行右侧清单键后，`focusQueueAndOpen()` 先等 280ms 播焦点动画；鼠标在这 280ms 内移出磁贴/控制区，`playerHover()` 会把 `qFocus` 清掉，定时器检查 `state.qFocus` 失败，清单永远不显示。
- `focusQueueAndOpen()` 的 280ms 定时器改为：`state.mode === "player" && state.zone === "ctrl" && (state.qFocus || !state.ctrlVisible)` 时 `openQueue()`。鼠标移出控制区（`ctrlVisible=false`）不再取消展开；指针移到别的控制键（`qFocus=false` 且 `ctrlVisible=true`）才取消。
- 点击清单键仍先让焦点在清单键上放大 0.26s，再展开清单；清单打开后 `state.mode` 变 `queue`，`playerHover()` 不再参与，鼠标离开不会关清单。
- 实测 1920×1080：点清单键后 60ms 把鼠标移到 `(100,900)`，1s 后 `#queue` class 仍为 `on`，清单正常显示。
- 版本：`app.js?v=89`；证据：`test-script/shots/queue-mouseleave-open.png`；脚本 `test-script/queue-mouseleave-check.py`。

## 6.23 全屏歌词返回键常驻（2026-12-06 补）
- 问题：全屏歌词是沉浸页，3s 空闲/控制区显隐链路会让右上角 `#backBtn` 没有稳定落到 `.on`；素材背景较暗或与玻璃底接近时，按钮看起来像在 2.5s 后消失，鼠标靠近触发 hover 白底才重新可见。
- `syncBackBtn()` 增加 `lyricsOnly = state.mode === "player" && state.zone === "lyrics"`，全屏歌词态强制 `show`，`.on` 与 `aria-hidden=false` 不受 HUD/空闲收起影响。
- `public/style.css` 增加 `#player.lyrics-on ~ #backBtn`：`opacity:1 !important; visibility:visible !important; pointer-events:auto !important; z-index:95`，并用稳定的深色玻璃底 `rgba(26,26,28,.52)`，不再依赖鼠标 hover 才显现。
- 实测 1920×1080：全屏歌词鼠标移到屏幕中央停 3s，`#backBtn` class `on`、opacity `1`、visibility `visible`；强制摘掉 `.on` 后仍可见；点它可退回普通播放页。
- 版本：`app.js?v=90`、`style.css?v=69`；证据：`test-script/shots/lyrics-back-persistent.png`、`lyrics-back-persistent-classless.png`；脚本 `test-script/lyrics-back-check.py`。

## 6.24 播放页控制区鼠标移动唤回（2026-12-06 补）
- 问题：播放页 3s 空闲后 `#player.collapsed` 把 `.bar/.ctrl/.ico` 设为 `opacity:0` + `pointer-events:none`；`playerHover()` 只用 `elementFromPoint` 命中 `#p-ctrl div` / `#p-queue`，控制区已经不可命中，鼠标移进原控制区也不会唤回，形成“框内是空的”。
- `playerHover()` 在命中检测前先判断 `state.collapsed`：清掉 collapsed、`ctrlVisible=true`、`zone=ctrl`、重排 `idleTimer`，`paint()` 后再按指针位置做按钮焦点；全屏歌词 `state.zone === "lyrics"` 仍早退，不受影响。
- 实测 1920×1080：进播放页等 4.5s，`#player` 为 `on settled collapsed`、`#p-ctrl` 为 `opacity 0 / pointer-events none`；鼠标移到 `(520,810)` 空白区，`#player` 去掉 collapsed，`#p-ctrl` 为 `opacity 1 / pointer-events auto`，进度条和五键重新出现。
- 版本：`app.js?v=91`；证据：`test-script/shots/player-controls-after-mouse.png`；脚本 `test-script/player-controls-mouse-check.py`。

## 6.25 普通播放页返回键随控制栏一起收起（2026-12-06 补）
- 问题：普通播放页 `syncBackBtn()` 对 `state.mode === "player"` 一律显示，3s 空闲只收 `.bar/.ctrl/.ico`，右上角 `#backBtn` 单独留着，和左下角控制栏不一致。
- 增加 `playerIdle = state.mode === "player" && state.zone !== "lyrics" && state.collapsed`；`show = lyricsOnly || (!playerIdle && ...)`。普通播放页控制栏收起时 `#backBtn` 也摘 `.on`，`aria-hidden=true`。
- 鼠标移动时 `playerHover()` 先取消 collapsed，`paint()` 重新显示控制栏和返回键；全屏歌词仍由 `lyricsOnly` 常驻，不受影响。
- 实测 1920×1080：空闲 4s 后 `#player` 为 `on settled collapsed`、`#p-ctrl opacity 0/pointer-events none`、`#backBtn` 无 `.on/opacity 0/visibility hidden`；鼠标移到 `(520,810)` 后两者一起恢复；进全屏歌词等 4s，返回键仍 `opacity 1/visible`。
- 版本：`app.js?v=92`；证据：`test-script/shots/player-idle-back-hidden.png`、`player-idle-back-shown.png`、`player-idle-back-lyrics.png`；脚本 `test-script/player-idle-back-check.py`。

## 6.26 横向货架左右胶囊左移到内容右边线（2026-12-06 补）
- 用户圈出「推荐歌单」右侧左右胶囊，要求往左来一点；原 `.shelf-nav` 贴屏幕右缘，和卡片右边线差 96px。
- `.shelf-nav` 增加 `margin-right:96px`，右边缘和 `.row` 可见卡片右边线对齐：1920×1080 下盒 `[1722,y,102,30]`，右边缘 `1824`，不再贴 `1920`。
- 底部 `#hint` 仍在右下，胶囊左移后会压住提示，所以 `#hint` 的 `right` 从 `96px` 调到 `240px`；提示仍靠右下，只是避让胶囊。
- 实测 1920×1080：所有货架胶囊右边缘 `1824`；`#hint` 盒 `[1529,1032,151,22]`，和胶囊左边缘 `1722` 间隔 42px，无重叠。
- 版本：`style.css?v=72`；证据：`test-script/shots/shelf-nav-final.png`；脚本 `test-script/shelf-nav-check.py`。

## 6.27 每次进音乐启动动画（2026-12-06 补）
- 启动遮罩由外壳主页 `public/home.html#musicBoot` 提供（不是音乐页自己的 `#splash`）：深色底 + Apple Music 图标/字标 + 2s 进度条，2.2s 开始淡出，约 2.68s 移除。
- `openMusic()` 每次进入都重播，包括回 Aerial 桌面后再进；`/music` 的 `am-ready` 只决定应用壳何时露出，不再缩短或取消启动动画；音乐 iframe 驻留、播放不中断。
- 跨模块依赖：本行为归 `module_shell_contract.md` §3.5/§7（外壳负责启动遮罩）；音乐模块只发 `am-ready`，不得另做启动遮罩；证据 `test-script/shots/music-boot-progress.png`、`music-boot-reenter.png`，脚本 `test-script/boot-animation-check.py`。

## 6.28 搜索/返回内容区 push-pop（2026-12-06 补）
- 问题：主音乐页顶部搜索输入后点「搜索」，`runSearch()` 用 `renderShelves()` 直接替换 `#inner`；点右上角 U 形返回（`closeSearch()`）也直接重绘主页，两处内容瞬间切换。首版交叉淡化把两张长列表同时透明叠在一起，文字/卡片重影，观感仍像闪一下，用户验收不通过。
- `public/app.js` 的 `swapInnerContent(apply, animate, dir)` 改为方向感知的 push-pop：旧 `#inner` 克隆为 `.content-ghost > .inner-ghost`，旧层先退（18% 内淡完，约 60ms，位移 ±1.4%）；新内容延迟 60ms，从 ±2.6% 处推进来，`38%` 时 opacity 到 1，时长/曲线沿用 `--dur-page` / `--ease-page`。旧层和新层不同时可见，不出现双列表透视。
- 只动 `translate` / `opacity`，不碰 `#inner` 的 `transform`，纵向滚动引擎仍独占 transform；`dir=1` 用于搜索进入（新层从右、旧层向左），`dir=-1` 用于返回主页（新层从左、旧层向右）。`prefers-reduced-motion` 直接替换。
- `renderShelves(shelves, opts)` 支持 `opts.animate` / `opts.dir` / `opts.after`；搜索结果非空、搜索空态、`closeSearch()` 回主页全部走同一套过渡。`runSearch()` 继续用 `searchSeq` 丢弃未完成的旧搜索响应。
- `public/style.css` 新增 `contentInFwd/contentInBack/contentOutFwd/contentOutBack`，`.content-ghost` 绝对定位铺满 `#scroller`、`overflow:hidden`、`pointer-events:none`；480ms 后移除残影和 swap 类，不挡焦点/点击。
- `syncHomeBack(on)` 在房子 ↔ U 形返回图标变化时复用 `.tab.handoff`（`tabHandoff .3s`），搜索进入/返回时图标在 64×60 槽位内缩放交接；首帧初始化不播。
- 版本：`app.js?v=96`、`style.css?v=75`；实测 1920×1080：`#inner` 以 `translate 2.6% → 0` 推进、旧残影 60ms 后退净、480ms 清理，返回为 `-2.6% → 0`；结果首行焦点和返回后的主页正常。
- 证据：`test-script/shots/search-transition-in.png`、`search-transition-result.png`、`search-transition-back.png`、`search-transition-home.png`；脚本 `test-script/search-transition-check.py`。
- 不改变独立搜索页 `#s-page` 的 `pushIn` / `pushOut`（§6.4）；本次只处理主音乐页内联搜索结果。

## 6.29 首页偶发空数据 / API 提速（2026-12-06 补）
- 症状：概率进入音乐（网易云数据源）时主页空白；有时只出 1 排残货。
- 根因（四处叠加）：
  1. `nm()` 每次请求都拼 `timestamp=Date.now()`，`getJSON` 以完整 URL 做缓存键，60s 单接口缓存**从未命中**，首页每次进来都重新打 5 个上游接口；
  2. 首页原实现先串行等 `/user/account`，再并发 4 个货架；API 3000 冷启动时前几秒全部 `fetch failed`；
  3. 失败被 `catch(() => ({}))` 吞掉，返回 `shelves: []` 仍是 HTTP 200；前端把 `#loading` 隐藏并渲染 0 排，看起来就是「主页无数据」；
  4. 没有超时、没有并发合并，接口卡住时请求会一直挂着；半成品（1 排）还会被当成成功缓存。
- 服务端修复（`server.js`）：
  - `getJSON()`：通用超时 15s，网易云 5s；同 `cacheKey` 的并发请求合并为一个 Promise；缓存上限 500 条；返回体不合法/超时不会写缓存。
  - `nm()`：缓存键去掉 `timestamp` 和 `cookie`；实时接口（`ttl=0`）仍带时间戳绕服务端缓存；`ECONNREFUSED/ECONNRESET/timeout/5xx` 退避 260ms 重试 1 次。
  - `nmHome()`：账号与公共货架并行；`Promise.allSettled` 保留成功货架；推荐失败用 `/top/playlist` 兜底；组合结果缓存 20s + singleflight；仅「≥3 排且含 rec」算成功；失败时回退 10 分钟内的上次成功结果；`shelves: []` 才返回 `error`。
  - 预热：服务启动 800ms、4s 各预热一次首页（页面启动动画约 2.68s，进来时通常已命中缓存）。
  - 登录成功/退出：清 `cache`、`nmUid`、首页缓存、上次成功结果，避免换号后串数据。
- 前端修复（`public/app.js`）：
  - `/json/nm/state` 与 `/json/home` 并行，不再先等登录态往返。
  - `fetchHomeOnce()` 单次 12s 上限；首页不足 3 排或缺 `rec` 视为「不完整」，继续重试。
  - `loadHomeStable()` 立即请求 + 2 次退避重试；仍失败保持「正在连接网易云…」并在后台每 4s 补拉，最多 15 次；后台成功后再隐藏 loading、渲染货架、发 `am-ready`，不再把空白当成功。
- 实测（`AM_PORT=8799`，真实网易云 API）：冷请求约 400ms 量级；预热后 `/json/home` **2–16ms**；`music-home-api-check.js` 10 项全过（API 全挂快速失败、恢复出 5 排、缓存不再打上游、5 并发只构建 1 次、推荐失败兜底）。
- 延迟恢复实测（`music-home-late-api-check.py`）：页面打开时 mock API 未启动，2s 后才起；页面先保持 loading，随后自动补拉到 5 排，约 1.6s 完成恢复，无未捕获异常。
- 版本：`app.js?v=97`（`index.html`）；证据：`test-script/shots/music-home-boot.png`、`music-home-late-api.png`；脚本：`test-script/music-home-api-check.js`、`music-home-boot-check.py`、`music-home-late-api-check.py`。
- 风险/边界：首页「我的歌单」最多延迟 20s 更新；登录/退出已主动清缓存。`getJSON` 的 15s 通用超时对 Apple 数据源生效，网易云单独 5s；若上游持续 5xx，首页会回退上次成功结果或保持 loading 并后台重试，不会渲染空货架。

## 6.30 隐藏 iframe 里封面不加载（2026-12-06 补）
- 症状：货架文字在、封面全是黑块/破图，用户感知仍是「主页没数据」。
- 原因：音乐 iframe 先在 `#appHost` 隐藏状态下载入，Chromium 对 `loading="lazy"` 的 `<img>` 不发起请求或把请求 `ERR_ABORTED`，元素停在 `complete=true / naturalWidth=0`；等 `am-show` 显示后也不会自动补拉。实测首屏 76 张图 0 张成功。
- `public/app.js`：`cardHTML()` / `trackHTML()` 封面改 `loading="eager"`；新增 `primeCoverImg()` / `retryBrokenCovers()`，已失败的清一次 `src` 强制重请求；`renderShelves()` 插入后立即扫一次，并在 360ms 后再扫一次。`am-show` / `focus` / `pageshow` / `visibilitychange` 恢复显示时再扫，覆盖「先隐藏加载、几分钟后才进音乐」。
- 实测（真实 8787 WebView2）：首屏 5 排、76 张图 73 张成功，剩余 2 张是空 `src` 占位、1 张未打开的详情封面；主页封面全部正常。证据：`test-script/shots/music-home-live.png`。
- 版本：`app.js?v=100`（`index.html`）。

## 6.31 搜索进入播放页后右上角无返回键（2026-12-06 补）
- 症状：从搜索结果点歌进播放页，右上角空白，没有 88×60 返回胶囊；搜索页本身仍用顶部 `#tab-home` 槽位当返回。
- 根因：`syncBackBtn()` 的 `inlineSearch = state.mode === "search" || !!searchActive` 把 `searchActive` 的优先级放得过高。`searchActive` 是搜索结果的“记忆”，进入播放页后仍为 `true`，于是 `show` 一直为 `false`，`#backBtn` 被永久压掉；`#tab-home` 虽然切成返回图标，但播放页已盖住顶栏，用户看不到。
- 修复：`inlineSearch` 只在搜索内容仍真正铺在主页时成立：`state.mode === "search" || (searchActive && state.mode === "grid")`。进入播放页/详情页后 `state.mode` 不再是 `grid`，右上角独立返回胶囊恢复；播放页 3s 空闲收起控制栏时仍按 §6.25 一起收起，鼠标移动重新唤回。
- 实测 1920×1080：搜索「李荣浩」30 行时 `#backBtn` 隐藏（由 home 槽位承担返回）；点第一行进播放页，`#backBtn class="on" / opacity 1 / aria-hidden=false`；点击返回关闭播放页。
- 版本：`app.js?v=101`；脚本 `test-script/music-search-player-back-check.py`；证据 `test-script/shots/music-search-player-back.png`。

## 6.32 网易云音源播放失败（2026-12-06 补）
- 症状：搜索「李荣浩」点《恋人》进播放页，封面/歌词正常，底部 toast「音源获取失败」，进度停在 0:00。
- 根因（两处叠加）：
  1. 搜索结果一屏 30 张封面还在 `/img` 下载，播放页收层后第一个 `/json/preview` 请求被 Chromium 以 `net::ERR_ABORTED` 打断，`fetch` 直接进 `.catch` 弹「音源获取失败」；
  2. `/audio` 先 `await r.arrayBuffer()` 把整首 8~15MB 拉完才回写，`<audio>` 已收到 200 头但拿不到字节，`networkState=LOADING / readyState=0`，即使 preview 成功也一直不出声。
- 修复：
  - `public/app.js`：`loadAudio()` 抽 `getPreview(id)`；首次 preview 失败后隔 140ms 重试一次，成功才 `go()`，两次都失败才 toast；`previewSeq` 保证快速切歌时旧请求不覆盖新歌。
  - `server.js` `/audio`：改为 `Readable.fromWeb(r.body).pipe(res)` 边下边发；保留 Range / `content-range` / `content-length`；上游 20s 超时返回 504、非 2xx 返回 502；`req/res close` 时销毁上游流，支持拖动进度。
- 实测 1920×1080（真实网易云账号）：搜索「李荣浩」→ 受信任鼠标点第一行《恋人》，`audio.currentSrc=/audio?id=2600493765`，`paused=false`，4s 后 `currentTime≈3.56s`、`duration≈275.91s`、`readyState=4`、无 `error`；拖到 120s 后 4s 播到 123.8s。
- 版本：`app.js`、`server.js`；脚本 `test-script/netease-audio-check.py`；证据 `test-script/shots/netease-audio-playing.png`。
- 风险/边界：preview 重试只处理一次性浏览器中断，不吞真实错误；无版权/未登录仍按 `p.reason` 原样提示；`/audio` 依赖上游 Range，若上游拒绝 Range 会退化为 200 全量流。

## 6.33 第一次进 Music 掉帧（2026-12-06 补）
- 症状：从 Aerial 桌面第一次点 Apple Music，启动屏/壳入场时不顺；父页面 rAF 采样 4s 出现 `max=100–116.7ms`、`p95=16.7–16.8ms`、`>33ms` 3–4 帧，`longtask {duration:105–121ms, containerType:'iframe', containerSrc:'/music?embed=1'}`。
- 根因：`public/app.js` 的 `renderShelves()` 插入 5 排 78 张封面后，对每张 `.card` 同步调用 `applyTint()`：把 800–1080px 封面 `drawImage` 到 12×12 canvas 再 `getImageData()`。78 次大图缩放 + canvas 读回全部落在主线程；CPU profile 中首次进入后 0–1s 的 `getImageData` 采样占比最高。封面 `.wash` 背景也引用同一张原图，进一步叠加解码。
- 修复：
  - `applyTint()` 不再在 `renderShelves()` 里对 78 张卡全量执行，只在 `paintFocus()` 给当前焦点 `.card` 执行；按 `src` 缓存，封面加载完再取色，一次只算一张。非焦点卡的 `.wash` 仍是同一张封面的模糊图，info 底色观感不变。
  - `proxy(u, w)` + 服务端 `/img?w=` 按封面 CDN 规则缩图：网易云 `param=NyN`，Apple mzstatic `...NxNbb.jpg`。卡片封面 `w=480`（402px 显示 + 1.045 焦点缩放）、歌曲行 `w=128`（60px 显示）、`.wash` 模糊底 `w=96`。前两排封面 `fetchpriority=high`，其余 `low`，避免首屏入场时和 78 张图抢解码。
  - 版本：`app.js?v=102`。
- 实测（1920×1080，清浏览器缓存，3 轮）：
  - `p95=16.7–16.8ms`，`max=16.8 / 33.3 / 33.3ms`，`>33ms=0–1` 帧，`longtask=0`；
  - 首屏 `78` 张图，解码完成 `77–78` 张；焦点卡 `--tint` 已取色（如 `96,78,62`）。
  - 对照修复前：`longtask 105–121ms`，`max 100–116.7ms`。
- 脚本：`test-script/music-first-entry-perf.py`（3 轮，判定 p95≤20ms、max≤60ms、无 longtask、图片≥70 张解码、tint 已取色）；证据：`test-script/shots/music-first-entry-perf.png`。
- 风险/边界：缩图参数由封面 CDN 解释，若某张图不支持会回退原图，不影响显示；`applyTint` 改为焦点触发后，焦点卡底色在封面加载完成时才落色，非焦点卡保持 `--tint` 默认灰 + `.wash` 模糊封面。单帧偶发 33.3ms 仍在 60Hz 两帧内，未再出现 33ms 以上长任务。

## 6.34 搜索结果点击第 N 行播第 1 首（2026-12-06 补）
- 症状：搜索「李荣浩」得到 30 行，点第 3 行「老街」，播放页仍显示/播放第 1 行「恋人」。
- 根因：搜索结果用 `.stack` 竖排，每首 `.trow` 的 `data-row` 都是**货架序号** `sj+1`，不是 `rows` 焦点行；`data-col` 才是行内序号。点击处理直接 `state.row=+data-row`、`state.col=+data-col`，`paintFocus()` 取 `rows[1]` 永远是 stack 第一行，再把 col 夹回 0，于是播第 1 首。
- 修复：新增 `gridRowIndex(el)`：`.stack` 内的 `.trow` 按元素在 `rows` 中反查真实行号；普通 `.card`/横向 `.trow` 仍用 `data-row`。点击与 `gridHoverAt()` 共用该函数，stack 行的 `col` 固定 0。
- 实测：搜索「李荣浩」用受信任鼠标依次点第 1/2/3 行，播放页分别为「恋人」「慢冷 (Live)」「老街」，`audio.currentSrc=/audio?id=...`，`currentTime>0.5s`；普通主页卡片点击仍正常打开详情。
- 脚本：`test-script/music-search-row-click.py`；证据：`test-script/shots/music-search-third-row.png`。
- 风险/边界：只影响 `#inner .stack` 的搜索结果行；普通货架卡片、横向歌曲行、独立搜索页 `#s-page` 的 `sp-row` 不走这条路径。

## 6.35 播放页封面空白 + 播放列表上层背景丢失（2026-12-06 补）
- 症状：播放页《恋人》左侧 402×402 封面全黑；从搜索结果打开「播放列表」后，卡片横排直接浮在主页上，没有播放列表背景/遮罩，主页「推荐歌单」「新歌速递」透出来，像界面丢失。
- 根因一：`cardHTML()`/`trackHTML()` 的封面缩图后，`<img src>` 是 `/img?u=...&w=480`；`trackFromEl()`、`openDetail()`、`window.__lastArt`、启动 `artUrl` 仍用 `decodeURIComponent(src.replace("/img?u=",""))`，把 `&w=480` 留在原始封面 URL 里。播放页/队列再按这个坏 URL 走 `/img`，自然取不到图。
- 根因二：`setPlayerUI()` 在 `#player` 还是 `display:none` 时挂 1024 大图；Chrome 偶尔把这张图的请求中止成 `complete=true / naturalWidth=0`，封面保持黑块。`#pl` 自身没有底色，`.pl-bg` 又是在隐藏层里直接写 CSS background，未取到图时整层透明，主页透出。
- 根因三：`server.js` 的 `/img` 先 `writeHead(200)` 再 `await arrayBuffer()`；上游大图超时/断流会变成「200 + 空 body」并被缓存 24h，浏览器之后一直 decode 失败。
- 修复：
  - `cardHTML()`/`trackHTML()` 的 `<img>` 增加 `data-art="原始封面URL"`；新增 `artFromImg(img)`：优先读 `data-art`，旧 DOM 回退到 `/img?u=` 后的第一个 `&`，不再把 `&w=` 带进原始 URL；四处提取统一走该函数。
  - 播放页封面/背景使用 `proxy(art,1024)&v=2`；新增 `ensurePlayerArt()`，只在 `complete && naturalWidth===0` 时带 `retry=` 重挂一次，避免反复 abort 正在下载的图；`armPlayerArt()` 在 `panelIn("player")` 后 rAF/600ms/1600ms 检查。
  - 新增 `setPLBackdrop()`：先用 `new Image()` 预加载 1024 背景，`onload` 后再挂到 `.pl-bg`；`#pl` 增加 `background:#0c0c0e`，即使背景图失败也是完整上层，不会透出主页。
  - `.pl-card` 封面改 `w=480`，避免 30 张原图同时解码。
  - `server.js` `/img`：先完整读 `arrayBuffer()` 再回 200，并补 `content-length`；上游失败只回占位图，不写「200 + 空 body」。
- 实测（1920×1080，真实网易云）：搜索「李荣浩」点第 3 行《老街》，`#p-art img naturalWidth=1024`，封面正常；返回后开「播放列表」，`#pl on level1`、30 张 `.pl-card`、首卡封面 `480px`、`.pl-bg` 背景已加载、`#pl` 底色 `rgb(12,12,14)`，截图见证据。
- 脚本：新增 `test-script/music-cover-plist-check.py`；`music-search-row-click.py` 的音频等待从 8s 放宽到 15s（NetEase 连续切歌偶发慢，不是产品回归）。
- 证据：`test-script/shots/music-player-cover-fixed.png`、`test-script/shots/music-plist-fixed.png`。
- 风险/边界：`ensurePlayerArt()` 只兜底「明确失败」的 1024 封面，不重试正常加载中的图；`&v=2` 只用于播放页/播放列表背景，卡片小图 URL 不变，不影响首进性能；`/img` 改为完整读入内存后返回，单张最大 1024px，内存占用可控。

## 6.36 音源播放失败（2026-12-06 补）
- 症状：点歌后偶发 toast「音源播放失败」，`<audio>` 停在 `readyState=0 / networkState=3 / error.code=4`；刷新后再点同一首又能播。快速切歌时也会弹出，但新歌其实已经在响。
- 根因一：一首歌会先请求 `/json/preview` 取 `nmAudio(id)`，`<audio>` 再请求 `/audio`，`/audio` 又调一次 `nmAudio(id)`。两次都打网易云 `/song/url/v1`，第二次偶发限流/风控或拿到已过期直链，`/audio` 502/空响应，媒体元素报 `MEDIA_ERR_SRC_NOT_SUPPORTED`。
- 根因二：`loadAudio()` 的 `audio.play().catch()` 没有校验当前 `seq`，快速切歌时上一首的 play Promise 以 `AbortError` 拒绝，却把「音源播放失败」提示盖到新歌上。
- 修复：
  - `server.js`：`nmAudio(id)` 增加 2 分钟成功缓存 + 并发 Promise 合并，`/json/preview` 与 `/audio` 共用同一次网易云查询；`/audio` 上游非 2xx 时强制清缓存、重新取一次直链再试，仍失败才回 502。
  - `public/app.js`：`audio.play()` 的 catch 先判断 `seq !== previewSeq`，旧歌/已切歌直接忽略；`AbortError` 也忽略，不再误报。当前歌遇到 `NotSupportedError` 时同一首自动重取一次（`_audioRetry`），`playing` 事件成功后清标记；第二次仍失败才 toast。
- 实测：`netease-audio-check.py` 7 项 PASS（`currentSrc=/audio?id=...`、`paused=false`、`currentTime≈4.2s`、`duration≈275.9s`、`readyState=4`、无媒体错误、无「音源播放失败」）。
- 脚本：`test-script/netease-audio-check.py`；证据：`test-script/shots/netease-audio-playing.png`。
- 风险/边界：直链缓存 2 分钟，过期后 `/audio` 会自动刷新一次；`_audioRetry` 只在当前曲目内生效，切歌后是新的 track 对象；不改变 VIP/版权歌曲的 `reason` 提示。

## 6.37 点《不将就》时第一行《恋人》同时播放（2026-12-06 补）
- 症状：搜索「李荣浩」后点第 4 行《不将就》，已经能听到《不将就》，同时第一行《恋人》还在响，像两个播放器一起播。
- 定位：应用本身只有一个 `<audio id="au">`。真实应用里先播《恋人》再点《不将就》，`currentSrc` 从 `/audio?id=2600493765` 切到 `/audio?id=31654343`，DOM 始终只有 1 个 `<audio>`，不存在应用内双播放。
- 根因：`CDP 9333` 的无头回归浏览器用的是**独立 user-data-dir 的独立 Edge 进程**，`music-search-row-click.py` 等脚本跑完只退出脚本、不暂停页面音频；后台 `http://127.0.0.1:8787/index.html` 一直放着 `/audio?id=133998`（《老街》，已到 248s），和 AM-TV 的 WebView2 声音一起从系统扬声器出来。该进程不可见，所以表现为“点了这首，上一首/第一首还在响”。不是产品创建了第二个播放器。
- 修复：
  - 结束遗留的无头测试 Edge（9333，PID 15844 整棵进程树）；应用侧 `loadAudio()` 在切歌取源前显式 `audio.pause()`，把上一首的 play 收干净。
  - `test-script/e2e_cdp.py` 新增 `mute_audio()` / `stop_audio()`；`music-search-row-click.py`、`netease-audio-check.py`、`music-cover-plist-check.py`、`music-search-player-back-check.py` 导航后先静音，`finally` 必停音频。
  - `music-search-row-click.py` 覆盖从第 1 行到第 4 行，并断言 DOM 只有 1 个 `<audio>`；第 4 行单独截图 `music-search-fourth-row.png`。
  - 无头测试启动命令统一加 `--mute-audio`，从浏览器层面兜底，测试再也不能出声。
- 实测：第 1/2/3/4 行分别 PASS「恋人」「慢冷 (Live)」「老街」「不将就」；`netease-audio-check.py` 7 项 PASS；`music-cover-plist-check.py`、`music-search-player-back-check.py` PASS；测试页音频最终 `paused=true / muted=true`。
- 脚本/证据：`test-script/music-search-row-click.py`、`test-script/shots/music-search-fourth-row.png`。
- 风险/边界：不同浏览器 profile / 不同进程之间，网页无法强制暂停对方的 `<audio>`；只能靠测试静音+清理，以及不在桌面上同时开两个独立音乐实例。应用内（含 Aerial 驻留 iframe）仍保证只有一个 `#au`。

## 6.38 播放页点「播放列表」没有整页盖住播放器（2026-12-06 补）
- 症状：播放页点顶部「播放列表」，列表卡片和播放页歌词/背景混在一起，看起来不是全屏页。
- 根因：`#pl` 的 `z-index:20` 低于 `#player` 的 `z-index:30`（全屏歌词时 `#player` 还是 36）；从播放页打开时 `openPL()` 虽然给 `#pl` 加了 `.on.level1`，图层仍被播放器压住，`elementFromPoint(960,540)` 命中的是播放页内容而不是 `#pl`。
- 修复：`public/style.css` 把 `#pl` 改为 `z-index:40`，高于播放器（30/36）与待播清单 `#queue`（35），低于全局返回键 `#backBtn`（90/95）；`#pl` 原有 `background:#0c0c0e` 才能完整铺满整屏。
- 版本：`style.css?v=75` → `v=76`。
- 实测：播放《不将就》→ 点 `#tab-plist`，`#pl.on.level1`、`z=40`、`背景 rgb(12,12,14)`、`opacity=1`、30 张 `.pl-card`，`elementFromPoint` 落在 `#pl` 内；证据 `test-script/shots/music-plist-from-player-fixed.png`。
- 脚本：`test-script/music-plist-from-player-check.py`。
- 风险/边界：`#pl` 会盖住播放页但不盖全局返回键；如果同时打开 `#queue`，现有逻辑会先 `closePL()`，不会出现两个整页层叠加。

## 6.39 播放列表 Cover Flow 拖动（2026-12-06 补）
- 需求：从播放页或主页进入「播放列表」后，按住页面任意位置向左/右拖，做成 iPod Cover Flow；向左拖时右边的歌滑到中间。
- 视觉：`#pl .pl-view` 加 `perspective:1500px`；`#pl .pl-row` preserve-3d；每张 `.pl-card` 按 `d = i + rowTranslateX / PL_PITCH` 计算 `rotateY(-d*46deg)`、`translateZ`、横向向中心收、scale、opacity、z-index。中间卡正面并保留白色焦点边框，两侧朝中间转、后退、压暗。
- 拖动：`#pl` 上监听 pointerdown（level1 才生效），pointermove 直接 `plScroller().jumpTo(startPos + dx)`，不经过 CSS transition，跟手；松手按最近卡片吸附，速度超过 0.55px/ms 时多走一张，形成 Cover Flow 甩动。
- 点击：`#pl .pl-row` 设 `pointer-events:none`、`.pl-card` 设 `auto`，保证 3D 变换后侧卡仍可命中；拖动超过 5px 置 `PL.suppressClick`，松手后补发的 click 被 document 处理器吃掉，不会误播。没有在 `#pl` 上用 pointer capture（会把 click 目标重定向到 `#pl`，导致点卡不播）。
- 入口：主页和播放页都走 `openPL()`，共用同一套 `#pl`；两侧入口均验证。
- 版本：`app.js?v=107`、`style.css?v=78`；当前焦点卡封面 `fetchpriority=high`，避免 30 张封面同时加载时中间卡空白。
- 实测：`test-script/music-coverflow-check.py` PASS，覆盖播放页入口拖动、主页入口拖动、空白处起拖、松手吸附、拖动不误播、点击卡片仍进播放页。
- 证据：`test-script/shots/music-coverflow-player.png`、`test-script/shots/music-coverflow-home.png`。
- 风险/边界：鼠标拖出浏览器窗口后松手可能收不到 pointerup（未做 pointer capture 的取舍）；回到页面再按一次会重新开始。`prefers-reduced-motion` 下不做 rotateY，保留位移/缩放。

## 6.40 播放页待播清单 Cover Flow（2026-12-06 补）
- 需求：播放页右上角清单键打开的是 `#queue`（待播清单）；它原来是平面小卡，用户要求像主页「播放列表」一样做成 Cover Flow。
- 视觉：`#queue` 设为不透明 `#0c0c0e` 并承载 `perspective:1500px`，`#queue .qrow` 保留 `preserve-3d`（perspective 不再放在被 ScrollEngine 平移的 qrow 上，否则消失点跟着整排跑，左侧卡会被压成一条线）。卡片尺寸/间距与 `#pl` 对齐为 480 + 96（`Q_PITCH=576`），按 `qCenterIndex()` 算每张卡到视口中心的距离，套用同一组 `rotateY(-d*46deg)`、`translateZ`、横向收拢、scale、opacity、z-index。
- 拖动：`#queue` 任意位置 pointerdown，pointermove 直接 `queueScroller().jumpTo(startPos + dx)`；首尾用 `qBounds()` 做 0.32 橡皮筋，松手按最近卡吸附，速度超过 0.55px/ms 多走一张。`#queue .qrow` 设 `pointer-events:none`、`.qcard` 设 `auto`，3D 侧卡仍可点。
- 点击：拖动超过 5px 置 `QF.suppressClick`，document click 先吞掉 `#queue` 内补发的 click，不误换歌；不拖动时点卡片仍走 `rePlay()` 正常播放。
- 入口/返回：入口仍是 `#p-queue` 的 `focusQueueAndOpen()` → `openQueue()`；Esc / ↓ 只 `closeQueue()`，回到播放页。未改动 `#pl` 的主页/播放页入口。
- 版本：`app.js?v=108`、`style.css?v=79`；`#queue` 焦点卡图片与 `#pl` 一样按 480 加载。
- 实测：`test-script/music-queue-coverflow-check.py` PASS（播放页清单打开、空白/卡片起拖、吸附、不误播、Esc 回播放页、点击仍换歌）；`music-coverflow-check.py` PASS 回归主页/播放列表；`node --check public/app.js` 通过。
- 证据：`test-script/shots/music-queue-coverflow-blank.png`、`music-queue-coverflow-card.png`。
- 风险/边界：同样未用 pointer capture，鼠标拖出浏览器后松手可能收不到 pointerup；`prefers-reduced-motion` 下不做 rotateY，保留位移/缩放。

## 6.41 播放页返回歌单/详情的 push-pop 转场（2026-12-06 补）
- 需求：从歌单（`#pl` 播放列表）或歌单详情（`#detail`）点歌进入播放页后，点右上角返回键要看到回到原歌单的过渡动画。用户明确不要封面飞出/弹跳；采用标准 push-pop。
- 根因：`#pl` 的 z-index 是 40，播放器是 30。`closePlayer()` 先把 `#pl` 显示到 40，播放器退场动画被整层遮住；详情页返回缺少与源层同步的转场。
- 返回流程：`closePlayer()` 对 `from === "plist"` / `"detail"` 先走 `beginPlayerReturn()`：
  - `#pl` / `#detail` 以 `.on.settled.returning` 出现在播放器下方（`z-index:29`，`pointer-events:none`），播放器保持 `z-index:30`；
  - 播放器 `.returning` 执行 `playerBackOut .34s`：向右轻移 2.6% 并淡出；
  - 源层 `.returning` 执行 `plBackIn .36s`：从左侧 -2.6% 推入并淡入；
  - 380ms 后移除 `returning`，恢复 `#pl` 正常 z40 / `#detail` z20、返回键 pointer-events，并 `paint()`/`fsmAlign()`。
- 列表状态：`#pl` 复用原有 30 张卡和已加载封面，不调用 `showQueuePL()` 重建；按当前 `qi` 设 `PL.j`、`paintPL()`、`jumpTo` 居中并 `kickPLFlow()`，返回后保持 Cover Flow 与当前歌曲焦点。`#detail` 先 `paint()` 恢复曲目焦点和封面。
- 兜底：`prefers-reduced-motion` 下取消位移，直接 `opacity` 切换；不阻断返回。初版“封面飞出”实现已按用户反馈移除，不再创建 `.return-cover`。
- 版本：`app.js?v=110`、`style.css?v=81`。
- 实测：`test-script/music-playlist-return-check.py` PASS（播放列表入口、播放器 z30、歌单 z29、焦点卡、返回键恢复）；`test-script/music-detail-return-check.py` PASS（详情页入口、曲目焦点、返回键恢复）；`music-coverflow-check.py` / `music-queue-coverflow-check.py` / `music-plist-from-player-check.py` 回归 PASS；`node --check public/app.js` 通过。
- 证据：`test-script/shots/music-playlist-return-mid.png`、`music-playlist-return-end.png`、`music-detail-return-mid.png`、`music-detail-return-end.png`。

## 6.42 资料库只保留歌曲栏 + 大封面网格（2026-12-22 回退到 4855ddc 后重做）
- 基线：`git reset --hard 4855ddc`（回退 74f5bc0 的专辑删除功能和 d502744 的资料库流动墙）；首页仍保持 4855ddc 的流动歌曲墙（三行速度 [15.5, 14.25, 15] px/s；中间行已按 §6.44 改为与其余两行同向右流动）。
- 分类：`LIB.cats` 只保留 `[{k:"songs", t:"歌曲"}]`，删除「专辑」分类及所有专辑删除相关前端逻辑（`openAlbumConfirm` / `deleteAlbumFromLibrary` / `ALBUM_DELETING` / `.ldel` 按钮 / 右键长按 / Delete 键 / 确认框 kind、action、labels 扩展）。
- 服务端（`server.js`）：移除 `nmUnlikeIds()`、`nmRemoveAlbum()` 与 `/json/nm/album/remove` 路由（返回 404）；`/json/nm/library` 的 `liked/likedIds` 数据链路不变。
- 歌曲展示（`public/app.js`）：`LIB.items` 的歌曲项补上 `id/name/sub/art`（`sub` 为艺人，`art` 取 `artOf(attributes)`）；`libIsList()` 恒为 false，歌曲改走原专辑栏同款 `.lgrid > .lcard` 大封面网格（5 列、封面 `proxy(art, 480)`、下方显示歌名 + 艺人）。`libActivate()` 点击/Enter 从该首开始播放喜欢队列；`libHoverAt()` / FSM `music.lib.content` 按 5 列网格映射 `LIB.r/LIB.c` 与 `i<idx>`；`syncHint()` 资料库只显示「Esc 返回上一级」。
- 样式（`public/style.css`）：删除 `.ldel` 专辑删除按钮及 `.lcard .a` 的 `position:relative`，保留原有 `.lgrid/.lcard` 大封面网格样式、白色焦点环、缩放与 `libIn` 入场动画。
- 资源版本（`public/index.html`）：`style.css?v=83 → 84`、`app.js?v=122 → 123`。
- 自测（无头 Edge 1920×1080，真实账号资料库 4 首喜欢）：`#l-cats` 只有「歌曲」；`#l-note` 显示「4 项」；`#l-content` 为 `.lcontent.grid`，`#l-grid` 5 列、每卡约 250×301，4 张封面 `complete && naturalWidth>0`；`.ldel` 数量 0；悬停第 2 张卡触发 `.lcard.focus` 白环；点击播放《红色高跟鞋》进入播放页且 `audio.paused=false`；Esc 返回资料库仍聚焦原卡并保持 4 张卡；右键长按歌曲卡不弹确认框；`/json/nm/album/remove?id=1` 返回 404。
- 风险/边界：账号喜欢歌曲超过 5 首后自动换行，由既有 `libKeepVisible()` + 右侧滚轮纵向滚动；0 首时显示既有空状态「还没有喜欢的歌」。历史版本记录中 74f5bc0 的专辑删除与 d502744 的流动资料库墙均已被本次回退取代。

## 6.43 主页等封面全部就绪再进入 + 首页数据缓存 + `/img` 两级封面缓存（2026-12-22 补）
- 需求：主页歌曲封面加载好之后才进入，不要一进场看到空黑封面；增加缓存，下次直接读缓存（主页歌曲封面、首页数据），避免每次进入逐张重新拉。
- 前端等待门（`public/app.js`）：
  - `flowCardHTML()`：流动墙 primary 封面全部 `fetchpriority="high"`（原来第三行 `low` 会被 Chromium 在首屏并发中取消，CDP 出现 `ERR_ABORTED`）。
  - `primeCoverImg()`：只在 `img.loading !== "eager"` 时才写 `loading`（重复写同一属性也会重载），并跳过 `.flow-mode`；新增 `primeFlowImg()` 只条件设 eager，不重挂 `src`，防止打断排队中的封面请求。
  - `waitCoverReady()`：`naturalWidth > 0` 后再 `img.decode()`；`error` 时重挂 `src` 重试一次，第二次失败才放行；初始 `complete && naturalWidth===0` 给 5s 兜底；`waitFlowCovers(12000)` 等 `.flow-seg-primary img` 全部完成，最长 12s。
  - `paintHome()`：生成 `homeCoverReady = waitFlowCovers(12000)` 并 `notifyHomeReady()`；`notifyHomeReady()` 隐藏 `#loading`、两帧 rAF 后向父页发 `am-ready`（只发一次）。
  - `boot()`：`restoreLast()/syncFlowNow()` 延后到 `homeCoverReady.then(...)`；否则缓存进入时同步恢复上次播放的播放页大图/歌词请求会连续打断 72 张在途封面，导致等待门提前放行。
- 首页数据缓存（`public/app.js`）：`HOME_CACHE_KEY="am_home_cache_v1"`、`HOME_CACHE_TTL=7 天`；`readHomeCache()/saveHomeCache(d)` 只接受 `flow.items.length >= 8` 的首页；`fetchHomeOnce()` 成功后写入；`loadHomeStable()` 命中缓存即 `paintHome(cached)` 走等待门，后台最多 2 次刷新写缓存；进入后按 §6.45 预载新封面并平滑替换当前墙；无缓存保持原 3 次重试 + 4s 后台补拉。
- 封面服务端缓存（`server.js` `/img`）：内存 LRU `IMG_MEM_MAX=240` / `IMG_MEM_BYTES=32MB`；磁盘 `data/img-cache`（`IMG_DISK_MAX=1200`，超过时按 mtime 清理到 `IMG_DISK_KEEP=800`，`IMG_MAX_BYTES=8MB`）；同 key 并发用 `imgInflight` 合并；只缓存完整读取成功的图片，坏图/占位图不落盘；响应 `cache-control: public, max-age=2592000, immutable`，调试响应头 `x-img-cache: net|mem|disk`。`data/` 已被 `.gitignore` 覆盖。
- 外壳配合（`public/home.html`，详见 `module_shell_contract.md` §3.5）：新增 `musicReady/appReadyWait/appReadyTimer`；首次或尚未 `am-ready` 时保持启动屏，收到 `am-ready` 才 `appHostShow + musicBootFinish`；15s 兜底（原 900ms）；等待中 `backHome()` 清理等待与定时器；已就绪的驻留 iframe 重进仍走快速路径。
- 资源版本（`public/index.html`）：`app.js?v=123 → 124`。
- 自测（无头 Edge 1920×1080，临时服务 8797）：全新 profile 冷启动 `ready ms=655 / primOk=72`，稍后镜像段 72/72；热缓存 `ready ms=461 / primOk=72`，稍后镜像段 72/72；加载中回桌面再进 `ms=264 / vis=true / primOk=72`；已就绪再进 `ms=32`；临时服务 8799 重启后 `/img` 命中磁盘缓存 `x-img-cache=disk`（200 / 22633 字节 JPEG）；`node --check public/app.js server.js` 通过。
- 风险/边界：`waitFlowCovers` 只等首屏可见的 primary 段，屏幕外镜像段继续 900ms 后复用同一 URL 缓存补；外层 12s、外壳 15s 兜底，坏图/网络极慢时最多等待兜底时间；首页缓存刷新在后台写 `localStorage` 后，进入后按 §6.45 平滑更新当前墙；清站点数据或换 profile 后首次仍需回源，之后命中 `/img` 磁盘缓存。

## 6.44 首页流动歌曲墙三行统一向右（2026-12-22 补）
- 需求：首页三行封面都往右边走，保持现有速度（15.5 / 14.25 / 15 px/s，为原速度的一半）。
- 实现（`public/app.js`）：`renderFlow()` 移除 `rev = (r === 1)` 与 `flow-rev` 分支，三行统一采用「ghost 在左 + primary 在右」段序和 `-50% → 0` 向右动画；行首错位 `shifts = [12, -96, -48]`、各行时长 `segW / speeds[r]` 均未改。
- 实现（`public/style.css`）：删除 `.flow-row.flow-rev{animation-name:flowDriftLeft}` 与 `@keyframes flowDriftLeft`，三行共用 `.flow-row` 的 `flowDriftRight`；行高、圆角、间距、悬停白环/缩放/投影、`prefers-reduced-motion` 关闭流动均保持不变。
- 资源版本（`public/index.html`）：`style.css?v=84 → 85`、`app.js?v=124 → 125`。
- 自测：`node --check public/app.js` 通过；无头 Chromium 1920×1080 实测三行 `animation-name` 均为 `flowDriftRight`、无 `flow-rev` 节点，`animation-duration` 为 `489.3s / 532.2s / 505.6s`（对应 15.5 / 14.25 / 15 px/s），0.9s 内三行 `left` 位移 `+13.95 / +12.83 / +13.50px` 均为向右。
- 风险/边界：仅影响首页流动歌曲墙的方向；点击/悬停映射仍按 `buildRows()` 的 primary 在前顺序，与镜像段 DOM 顺序无关，保持正常。

## 6.45 缓存秒进后后台平滑更新当前主页（2026-12-23 补）
- 需求：先用上次缓存秒进，进入后在后台把当前主页平滑更新成最新内容（不是只写缓存等下次启动）。
- 实现（public/app.js）：
  - `loadHomeStable()` 命中 `am_home_cache_v1` 后 `paintHome(cached)` 仍然秒进，同时调用 `refreshHomeLive()`。
  - `refreshHomeLive()`：后台最多 2 次 `fetchHomeOnce()`（成功即写回 `am_home_cache_v1`）；再等 `waitHomeEntered()`（`homeCoverReady` 之后再等两帧 rAF + 360ms，确保入场完成且不早于 `am-ready`）后比较 `homeFlowSig()`（歌曲 id + 封面）；一致则只更新 `DATA` 不重绘，不一致则 `preloadFlowCovers()` 预载新 primary 封面（最多 5s，URL 复用 `proxy(art,360)`），再 `applyHomeLive()`。
  - `applyHomeLive()`：旧 `.flow-wall` 加 `.flow-refresh-out` 淡出 220ms 后，调用 `renderFlow(newFlow)` 重建三行墙面并加 `.flow-refresh-in` 淡入；保留当前焦点 `state.row/col`，在 `state.mode==="grid"` 时 `paint()` 复位；若期间进入内联搜索（`#inner` 不再是 `flow-mode`）或 `searchActive` 为真则放弃替换 DOM、只更新 `DATA`，后续返回主页按新数据渲染；播放页/资料库隐藏主页时也安全。
- 样式（public/style.css）：复用既有 `panelOut`/`panelIn` 关键帧与 `--dur-page`/`--ease-page`/`--ease-page-out` 令牌；新增 `.flow-wall.flow-refresh-out`（220ms 淡出、`pointer-events:none`）与 `.flow-wall.flow-refresh-in`（`--dur-page` 淡入）；`prefers-reduced-motion` 关闭淡入淡出；不改 `.flow-row` 流动方向/速度，不新增缩放/模糊动画。
- 资源版本（public/index.html）：`style.css?v=85 → 86`、`app.js?v=125 → 126`。
- 自测（云端 Playwright + mock HTTP，Chromium 1920×1080，3 场景）：缓存 A 秒进（加载态隐藏时首卡 101、12/12 封面就绪），后台 1200ms 返回 B：约 1.55s 后旧墙先 `flow-refresh-out`，约 2.1s 换成 B（首卡 201/末卡 212、12/12 封面、三行、`flowDriftRight` 不变），`am-ready` 未重复、无运行时错误、缓存写回 B；数据与缓存相同不触发刷新/不换 DOM；后台更新到达时已进入内联搜索结果不被覆盖、缓存照常更新。`node --check public/app.js` 通过。
- 风险/边界：预载新封面最多等 5s，超时也继续淡入替换（未加载完的封面由浏览器继续加载）；后台更新若与用户点击/搜索同时发生，按 `searchActive`/`flow-mode` 守卫放弃 DOM 替换；同曲目 id 但封面未变时只更新 `DATA` 不重绘；`prefers-reduced-motion` 直接替换不播放淡入淡出。

## 6.46 账号弹窗移除「回首页刷新」并在切换模式时自动刷新（2026-12-23 补）
- 需求：删除账号弹窗里的「回首页刷新」按钮；只要切换自己账号/朋友账号模式，就自动刷新页面。
- 实现（public/app.js）：
  - `renderAccount()` 已登录态 `.abtns` 只保留「退出登录」，移除 `#nm-home`「回首页刷新」按钮、对应 `location.replace` 逻辑及不再使用的 `accountBtnIndex()`；默认焦点改为当前账号模式（`focusAccountMode(ACC.mode)`），`openAccount()` 初始 `ACC.i=0`。
  - `currentNodeId("music.account")` 改为返回真实节点 `"a" + Math.max(0, ACC.i | 0)`，避免 3 个以上 `.abtn` 时状态机焦点落错。
  - `switchAccountMode()` 已登录切换成功：`toast` 后清除 `localStorage["am_home_cache_v1"]`（旧模式首页缓存不能带进新模式），保留当前 query 中除 `view` 外的参数（兼容桌面壳 `embed=1`，去掉 `?view=account` 避免刷新后重开弹窗），450ms 后 `location.replace("/music" + qs)` 自动刷新；未登录切换仍只记住模式并更新二维码说明，不刷新。
- 资源版本（public/index.html）：`app.js?v=126 → 127`（样式未改，`style.css?v=86` 保持）。
- 自测（云端 Playwright + mock HTTP，Chromium 1920×1080）：登录态账号弹窗只剩 自己账号/朋友账号/退出登录 3 个按钮、无「回首页刷新」；默认焦点在当前模式；←→ 移动焦点正常；键盘 Enter 从自己切朋友、鼠标点击切回自己均发出 `/json/nm/mode` 请求，约 450ms 后自动跳转 `/music?embed=1`（去掉 `view`），账号弹窗不重开，`am_home_cache_v1` 已清除；无运行时错误。`node --check public/app.js` 通过。
- 风险/边界：模式切换接口失败时保留当前弹窗与 toast、不刷新；未登录时切模式不刷新页面（只更新二维码登录模式）；嵌入桌面壳保留 `embed=1`，其它查询参数原样保留。

## 6.47 顶部搜索图标二次点击收起搜索框（2026-12-23 补）
- 需求：点击一次顶部搜索图标展开搜索框，再点击一次同图标把搜索框收回去。
- 实现（`public/app.js`）：
  - `switchTab(tab)`：当 `tab === 2` 且 `state.mode === "search"`（搜索框正展开）时调用 `closeSearch()` 收回，而不是重新执行 `openSearch()`；其它 tab / 状态路径不变。
  - `closeSearch()`：收起时 `hideSearchBar()` 播放既有 `srchOut` 180ms 退场并 `#q.blur()`；若搜索尚未提交且背后仍是主页流动墙（`!searchActive && FLOW.active && inner.classList.contains("flow-mode")`），只重置 tab/焦点（`state.tab=0`、`state.row=0`、`state.col` 落回搜索 tab）并 `paint()`，不重绘主页，墙面流水动画不重启、不产生无意义的 push-pop；已展示搜索结果时仍走原 `renderHomeContent({animate:true,dir:-1})` 返回主页。
  - 复用现有 `.pill.srch.on` / `.srchIn` / `.srchOut` 与 `syncHomeBack()` / `syncBackBtn()`，未新增样式或动画。
- 资源版本（`public/index.html`）：`app.js?v=127 → 128`（`style.css?v=86` 未变）。
- 自测（云端 Playwright + mock HTTP，Chromium 1920×1080）：首次点击搜索图标 `#searchbar` 展开、`#q` 聚焦、home 槽位变返回图标；第二次点击 180ms 退场后搜索框 `display:none`、输入失焦、home/搜索 tab 状态恢复、焦点停在搜索图标，且 `.flow-wall` 仍为同一 DOM 节点（未重绘、无 `.content-ghost`）；第三次点击可再次展开；Esc 仍可关闭且复用主页墙；搜索结果展示后点击搜索图标可展开搜索框、再点一次收起并恢复主页；无运行时错误。`node --check public/app.js` 通过。
- 风险/边界：仅点击顶部搜索 tab 触发展开/收起切换；输入框内 Enter 搜索、Esc 返回、独立搜索页/键盘 Enter 路径保持原逻辑。收起时 `#q` 不清空已输入文本（与既有 `closeSearch()` 一致），再次展开可继续编辑。

## 6.48 删除音乐 App 内不重要提示（2026-12-23 补）
- 需求：删除所有不重要的提示，界面只保留必要的状态/错误反馈与确认弹窗。
- 静态按键提示全部删除（`public/index.html` / `public/app.js` / `public/style.css`）：
  - 删除右下角常驻提示 `#hint`（含 `syncHint()` 及 `paint()/openPL()/paintQuit()` 中的调用、对应 CSS）。
  - 删除独立搜索页底部 `.sp-hint`（`#s-hint`）及 `spPaint()` 中的文案更新；删除播放列表两处 `.pl-hint`、账号弹窗 `.afoot`（"Esc 关闭"）、待播清单 `.qfoot`，以及对应 CSS。
  - 登录门禁 `.gnote` 只保留「用网易云音乐 App 扫码」，去掉「← → 切换账号模式 · 按「返回」可回桌面」；账号扫码面板移除「登录成功后这一屏会自动跳成已登录…」说明行。
- Toast 过滤（`public/app.js` 的 `toast()`）：
  - 只保留真错误（失败/错误/没有/还没/没找到/空的/请先/连接不上/没连上/不可用/不支持）底部居中红框 2500ms，以及 `正在载入…` / `登录成功` / `已退出` 三种状态提示右下角 900ms。
  - 普通操作确认与按键提示类 toast 一律不再显示：播放/暂停、已喜欢/取消喜欢、搜索词、快进/快退、歌词序号、全屏歌词按键提示、切换账号模式成功、登录成功昵称版、磁贴取消/加入清单/插入下一首、保存 token、演示加入资料库等。
- 资源版本（`public/index.html`）：`style.css?v=86 → 87`、`app.js?v=128 → 129`。
- 自测（云端 Playwright + mock HTTP，Chromium 1920×1080，7/7 通过）：音乐页 DOM 中 `#hint` / `.sp-hint` / `.pl-hint` / `.qfoot` / `.afoot` 均为 0；门禁说明只剩「用网易云音乐 App 扫码」；提交搜索后不再弹「搜索：test」（`#toast` 无 `.on`、文本为空）；账号弹窗无 `.afoot`；mock `/json/preview` 500 时仍弹出红框「音源获取失败」错误提示；随后点喜欢不再弹「已喜欢」（toast 未被点亮）；无运行时 JS 错误。`node --check public/app.js` 通过。
- 风险/边界：确认弹窗（退出确认、取消磁贴、长按菜单）、空状态插画文案、账号/门禁的模式说明与登录/扫码操作文案保留；`public/home.html` 的 Aerial 外壳及网络页等其它模块提示不在本次音乐模块改动范围内。

## 7. 版本记录
- 2026-12-23 当前（删除音乐 App 内不重要提示）
  - `public/index.html`：删除 `#hint`、`#s-hint`、两处 `.pl-hint`、`.afoot`、`.qfoot`；门禁 `.gnote` 精简为扫码说明；`style.css?v=86 → 87`、`app.js?v=128 → 129`。
  - `public/app.js`：删除 `syncHint()` 与调用、`spPaint()` 提示更新、账号扫码多余说明；`toast()` 仅保留错误与 `正在载入/登录成功/已退出` 状态提示，普通操作确认/搜索/播放/喜欢/快捷键提示全部静默。
  - `public/style.css`：删除对应 `#hint`、`.sp-hint`、`.pl-hint`、`.qfoot`、`.afoot` 样式。
  - 自测：云端 Playwright 7/7 通过（提示节点 0、常规 toast 静默、错误 toast 保留、无运行时错误）；`node --check public/app.js` 通过。
- 2026-12-23 当前（顶部搜索图标二次点击收起搜索框）
  - `public/app.js`：`switchTab(2)` 在 `state.mode === "search"` 时调用 `closeSearch()` 切换收起；`closeSearch()` 对未提交搜索且主页流动墙仍在时走轻量收起（隐藏搜索条、输入失焦、焦点回搜索 tab），不重绘主页；有搜索结果时仍走原返主页过渡。
  - `public/index.html`：`app.js?v=127 → 128`；样式未改。
  - 自测：云端 Playwright 验证展开/收起/再展开、Esc、搜索结果后再展开再收起、主页墙不重绘、无运行时错误；`node --check public/app.js` 通过。
- 2026-12-23 当前（账号弹窗移除回首页刷新，切换模式自动刷新）
  - `public/app.js`：账号弹窗已登录态移除 `#nm-home`「回首页刷新」按钮与 `accountBtnIndex()`；默认焦点落到当前模式；`currentNodeId("music.account")` 使用真实 `ACC.i`；`switchAccountMode()` 切换成功后清 `am_home_cache_v1` 并 `location.replace("/music"+保留非 view 参数)` 自动刷新。
  - `public/index.html`：`app.js?v=126 → 127`；样式未改。
  - 自测：云端 Playwright 验证按钮移除、默认焦点、键盘/点击切换模式自动刷新、旧缓存清除、`view` 去除且 `embed=1` 保留；`node --check public/app.js` 通过。
- 2026-12-23 当前（缓存秒进后后台平滑更新主页流动墙）
  - `public/app.js`：新增 `homeFlowSig()/waitHomeEntered()/preloadFlowCovers()/applyHomeLive()/refreshHomeLive()`；缓存分支 `loadHomeStable()` 改为 `paintHome(cached)` + 后台刷新，进入后比较签名、预载封面、淡出旧墙并 `renderFlow(newFlow)` 淡入新墙；保留 `state.row/col` 焦点，搜索中不覆盖 DOM。
  - `public/style.css`：新增 `.flow-wall.flow-refresh-out/.flow-refresh-in`（复用 `panelOut`/`panelIn` 与既有页面动画令牌），`prefers-reduced-motion` 禁用淡入淡出。
  - `public/index.html`：`style.css?v=85 → 86`、`app.js?v=125 → 126`。
  - 自测：云端 Playwright 三场景全过（缓存秒进后后台平滑换新、同数据不重绘、内联搜索不被覆盖）；`node --check public/app.js` 通过。
- 2026-12-22 当前（首页流动歌曲墙三行统一向右，速度不变）
  - `public/app.js`：`renderFlow()` 去掉中间行 `flow-rev` 反向分支，三行均 ghost + primary、`-50% → 0` 向右；`speeds=[15.5,14.25,15]` 与错位不变
  - `public/style.css`：移除 `.flow-row.flow-rev` 与 `@keyframes flowDriftLeft`；`public/index.html` `style.css?v=84 → 85`、`app.js?v=124 → 125`
  - 自测：`node --check public/app.js` 通过；三行动画名均为 `flowDriftRight`、无 `.flow-rev`
- 2026-12-22 当前（主页等封面全部就绪再进入；首页数据 + `/img` 两级封面缓存）
  - `public/app.js`：新增 `waitCoverReady()/waitFlowCovers()/notifyHomeReady()` 与 `am_home_cache_v1` 首页缓存（cache-first、7 天 TTL、后台刷新写缓存）；`paintHome()` 等封面 ready 后发 `am-ready`；`boot()` 延后 `restoreLast()/syncFlowNow()`；primary 全 high、`primeCoverImg` 跳过 flow、`primeFlowImg` 不重挂 src；`flowCardHTML` 调整见 §6.43
  - `server.js`：`/img` 内存 LRU + `data/img-cache` 磁盘两级缓存、并发合并、30 天 immutable、`x-img-cache` 调试头
  - `public/home.html`：`musicReady/appReadyWait/appReadyTimer`、15s 兜底、`backHome()` 清理、等待中不误置 `musicReady`；`public/index.html` `app.js?v=123 → 124`
  - 自测：冷启动 `ms=655 / primOk=72`、热缓存 `ms=461 / primOk=72`、镜像段 72/72、重进加载中/就绪路径正常、`/img` 重启后 `x-img-cache=disk`；`node --check` 通过
- 2026-12-06 当前（播放页返回歌单/详情的 push-pop）
  - 移除封面克隆/缩放；`#pl/#detail` z29 在播放器下方，播放器右移淡出、源层左移淡入，380ms 后清理
  - `app.js?v=110`、`style.css?v=81`；脚本 `music-playlist-return-check.py`、`music-detail-return-check.py`；证据 `music-playlist-return-mid.png`、`music-detail-return-mid.png`
- 2026-12-06（播放页返回歌单/详情的封面交接，已按用户反馈移除）
- 2026-12-06 当前（播放页待播清单 Cover Flow）
  - `#queue` 不透明全屏 + perspective 放到父层；待播卡片 480/96，与主页播放列表同一套 3D 参数；任意位置拖动、吸附、甩动、点击抑制
  - `app.js?v=108`、`style.css?v=79`；脚本 `music-queue-coverflow-check.py`；证据 `music-queue-coverflow-blank.png`、`music-queue-coverflow-card.png`
- 2026-12-06 当前（播放列表 Cover Flow 拖动）
  - `#pl` 加 perspective + 每卡 3D 变换；pointer 拖动直接驱动 ScrollEngine，松手吸附/甩动；点击卡片保留
  - `app.js?v=107`、`style.css?v=78`；脚本 `music-coverflow-check.py`；证据 `music-coverflow-player.png`、`music-coverflow-home.png`
- 2026-12-06 当前（播放页打开播放列表整页化）
  - `#pl` z-index 20 → 40，高于播放器 30/36 与待播清单 35，低于返回键 90/95
  - `style.css?v=76`；脚本 `music-plist-from-player-check.py`；证据 `music-plist-from-player-fixed.png`
- 2026-12-06 当前（点《不将就》时第一行同时播放）
  - 根因是 9333 无头测试浏览器遗留播放，不是应用第二个 `<audio>`；杀掉遗留进程
  - `loadAudio()` 切歌前显式 pause；测试统一 `mute_audio/stop_audio`，第 4 行纳入回归并断言单 audio
  - 版本 `app.js?v=103`；脚本 `music-search-row-click.py`；证据 `music-search-fourth-row.png`
- 2026-12-06 当前（音源播放失败）
  - `nmAudio` 缓存 2 分钟 + 并合并发；`/audio` 上游失败刷新直链重试一次；`play()` 忽略旧 seq/AbortError，当前曲失败自动重取一次
  - 脚本 `netease-audio-check.py`；证据 `netease-audio-playing.png`
- 2026-12-06 当前（播放页封面空白 + 播放列表上层背景丢失）
  - 卡片 `data-art` + `artFromImg()` 剥离 `&w=`；播放页 1024 封面失败只重挂一次；`#pl` 加不透明底、`.pl-bg` 预加载；`/img` 完整读完再回 200
  - 脚本 `music-cover-plist-check.py`；证据 `music-player-cover-fixed.png`、`music-plist-fixed.png`
- 2026-12-06 当前（搜索结果点击行号错位）
  - `.stack .trow` 的 `data-row` 是货架序号，点击第 3 行会落回 `rows[1]` 第 1 首；点击/悬停统一按元素反查 `rows` 行号
  - 脚本 `music-search-row-click.py`；证据 `music-search-third-row.png`
- 2026-12-06 当前（第一次进 Music 掉帧）
  - 78 张卡片全量 `drawImage + getImageData` 改为只算焦点卡；封面走 `/img?w=` 缩图（卡 480、行 128、wash 96）
  - 首次进入 3 轮：p95 16.7–16.8ms，max 16.8–33.3ms，longtask 0；修复前 longtask 105–121ms
  - 版本 `app.js?v=102`；脚本 `music-first-entry-perf.py`；证据 `music-first-entry-perf.png`
- 2026-12-06 当前（网易云音源播放失败）
  - `/audio` 从整首 buffer 改为流式透传，Range 可拖动；preview 首次被浏览器 abort 后 140ms 重试
  - 脚本 `netease-audio-check.py`；证据 `netease-audio-playing.png`
- 2026-12-06 当前（搜索进入播放页恢复右上角返回键）
  - `searchActive` 只在 `grid` 搜索态才算 inlineSearch；进播放页/详情后恢复独立 `#backBtn`，不再被搜索态永久压掉
  - 版本 `app.js?v=101`；脚本 `music-search-player-back-check.py`；证据 `music-search-player-back.png`
- 2026-12-06 当前（隐藏 iframe 封面补拉）
  - iframe 隐藏时加载导致 76 张封面 0 张成功；封面改 eager，render 后 360ms 与 `am-show/focus/pageshow` 时强制补拉失败图
  - 版本 `app.js?v=100`；证据 `music-home-live.png`

- 2026-12-06 当前（首页偶发空数据 / API 提速）
  - `nm()` 缓存键去掉时间戳，单接口缓存真正命中；首页账号与货架并行、20s 组合缓存 + singleflight + 5s 超时 + 失败兜底
  - 首页不足 3 排不再当成功；前端并行取登录态与首页，3 次重试后后台 4s 补拉，空白不再出现
  - 版本 `app.js?v=97`；脚本 `music-home-api-check.js`、`music-home-boot-check.py`、`music-home-late-api-check.py`
  - 证据：`music-home-boot.png`、`music-home-late-api.png`

- 2026-12-06 当前（搜索/返回改为 push-pop）
  - 首版交叉淡化会在新旧列表间产生重影，改为旧层 60ms 退出、新层延迟 60ms 从 ±2.6% 推进；返回方向镜像
  - 顶部房子 ↔ U 形返回图标复用 `.tab.handoff`；版本 `app.js?v=96`、`style.css?v=75`
  - 证据：`search-transition-in.png`、`search-transition-result.png`、`search-transition-back.png`、`search-transition-home.png`

- 2026-12-06（搜索/返回内容区过渡首版，已被 push-pop 取代）
  - 搜索结果出现、返回主页先尝试 `#inner` 交叉淡化；实测两张长列表重影，用户验收不通过
  - 版本 `app.js?v=93`、`style.css?v=73`

- 2026-12-06 当前（每次进音乐启动动画）
  - 启动遮罩改为外壳 `#musicBoot` 每次重播；2s 进度条、2.2s 淡出、约 2.68s 移除，与 Apple TV 启动屏实测同档；音乐页只发 `am-ready`
  - 依赖 `module_shell_contract.md` §3.5；证据 `music-boot-progress.png`、`music-boot-reenter.png`
- 2026-12-06 当前（货架胶囊左移）
  - `.shelf-nav` 右移 96px 内缩，和卡片右边线对齐；`#hint` 左移避让；所有货架生效
  - 版本 `style.css?v=72`；证据：`shelf-nav-final.png`
- 2026-12-06 当前（普通播放页返回键随栏收起）
  - 3s 空闲时右上角返回键和左下角控制栏一起收起；鼠标移动一起恢复；全屏歌词返回键仍常驻
  - 版本 `app.js?v=92`；证据：`player-idle-back-hidden.png`、`player-idle-back-shown.png`、`player-idle-back-lyrics.png`
- 2026-12-06 当前（播放页控制区鼠标唤回）
  - 3s 空闲收起后，任意真实鼠标移动先唤回控制区，再按指针位置给按钮焦点；全屏歌词不受影响
  - 版本 `app.js?v=91`；证据：`player-controls-after-mouse.png`
- 2026-12-06 当前（全屏歌词返回键常驻）
  - 全屏歌词态 `#backBtn` 强制显示并加稳定深色玻璃底，鼠标空闲不再消失；点击仍退回普通播放页
  - 版本 `app.js?v=90`、`style.css?v=69`；证据：`lyrics-back-persistent.png`、`lyrics-back-persistent-classless.png`
- 2026-12-06 当前（待播清单鼠标移出）
  - 点清单键后鼠标在 280ms 动画期内移出控制区，不再取消清单展开；只有指针移到其他控制键才取消
  - 版本 `app.js?v=89`；证据：`queue-mouseleave-open.png`
- 2026-12-06 当前（搜索态 home/back + 鼠标焦点）
  - 搜索态把顶部 `#tab-home` 原地换成 U 形返回键，点击收搜索；退出搜索恢复 home 图标和回 Aerial 行为，不显示 `#backBtn` 浮层
  - 搜索结果 stack 列表的鼠标悬停按 `rows` 下标找焦点行，焦点跟随鼠标；只换焦点不滚页
  - 版本 `app.js?v=88`、`style.css?v=67`；证据：`search-focus-hover.png`、`search-back-home.png`
- 2026-12-06 当前（返回键定位）
  - `#backBtn` 改为 `top:52px; right:94px`，中心与顶部主页键 `#tab-home` 的 `[1782,82]` 对齐；尺寸/图标/点击不变，home 键不取代、不改行为
  - 版本 `style.css?v=66`；证据：`backpos-home.png`、`backpos-library.png`
- 2026-12-06 当前（全屏歌词滚轮）
  - 全屏歌词接管鼠标滚轮，只上下浏览歌词，不改播放进度；使用 `ScrollEngine` 连续阻尼，范围夹在歌词内容内
  - 手动滚动后 4 秒暂停自动跟唱，随后回到当前句；进入/退出歌词、跳句、重新渲染都会重置手动状态
  - 版本 `app.js?v=87`；证据：`lyric-fullscreen-clean.png`、`lyric-fullscreen-wheel-down.png`、`lyric-fullscreen-wheel-up.png`
- 2026-12-06 当前（横向货架胶囊）
  - 每个横向货架标题右侧新增左右两颗 44×30 胶囊，用左/右 chevron 图标；点击按 80% 视口平滑滚动当前行，边界禁用，不移动焦点
  - `app.js?v=86`、`style.css?v=65`；证据：`shelf-capsules.png`、`shelf-capsules-scrolled.png`
- 2026-12-06（返回按钮胶囊）
  - 右上角 `#backBtn` 从 52px 圆钮改成 88×60 胶囊，悬停变成主页键同款白底黑图标；点击仍按 `goBack()` 层级回退；`style.css?v=63`
  - 证据：`back-pill-recent.png`、`back-pill-hover.png`
- 2026-12-06（详情曲目滚轮）
  - 歌单详情 `#d-tracks` 鼠标悬停只换焦点，不再把列表滚到指针行；`noDetailScroll` 屏蔽 `scrollTrackList()`
  - 详情页滚轮改为和资料库内容一样的连续阻尼平移：`detailScroller().setTarget()`，不逐行跳焦点；范围 `min(0, d-tracks.clientHeight - scrollHeight)..0`
  - 版本 `app.js?v=85`；证据见 §6.16
- 2026-12-06 00:40
  - 资料库右侧专辑卡 / 歌曲行启用鼠标磁铁焦点，悬停不改内容滚动位置
  - hover 后同步 `music.lib.content` 状态机，方向键可从鼠标落点继续导航
  - 版本 `app.js?v=83`；证据见 §6.15
  - 右上角返回按钮换成 U 形回转箭头（圆圈外框保留），图标加到 38×38、线宽 2.4
  - 位置由 right:36 改为 right:96、top:34，落到 5vw 安全区，和参考图红框对齐
  - 版本 `style.css?v=62`；证据见 §6.14
  - 音乐主页右上角胶囊新增最右 home 图标，点击回 Aerial；原「播放列表 / 继续播放 / 账号」胶囊整体左移
  - 键盘焦点行自动收进 `#tab-home`，Enter 与鼠标点击共用 `goHomeSoft()`
  - 版本 `app.js?v=82`、`style.css?v=61`；证据见 §6.13
  - 音乐主页新增鼠标磁铁焦点：指针指到货架卡片/歌曲行即吸焦点，横向移动不滚页面
  - 滚轮换行 650ms 内屏蔽磁铁；搜索结果与确认层不参与
  - 版本 `app.js?v=81`、`style.css?v=60`；证据见 §6.12
- 2026-12-05 23:05
  - 修正资料库焦点：进入默认停左侧当前分类，悬停不再抢焦点；点击「专辑/歌曲/最近喜欢」才把焦点移到该分类
  - 版本 `app.js?v=79`、`style.css?v=60`；证据见 §6.10
- 2026-12-05 22:45
  - 新增音乐 App 右上角 Apple 风格返回按钮，主页根态隐藏，其余页面/浮层显示；点击逐层回退
  - `goBack()` 覆盖确认层、独立搜索页、播放列表、清单、播放页/全屏歌词、详情、资料库、账号、菜单、退出确认、搜索
  - 版本 `app.js?v=78`、`style.css?v=60`；证据见 §6.11
- 2026-12-05 22:30
  - 资料库新增鼠标悬停焦点：左侧分类切换焦点与内容，右侧专辑/歌曲/最近喜欢按卡片落焦点
  - 滚轮滚动后 260ms 内屏蔽悬停抢焦点；点击仍沿用原激活逻辑
  - 版本 `app.js?v=77`、`style.css?v=59`；证据见 §6.10
- 2026-12-05 22:20
  - 音乐主页滚轮改为按货架行跳：一次手势一行，向上上一行、向下一行；焦点跟到目标行首卡
  - 移除主页鼠标悬停抢焦点；左键点击重画焦点时不再触发 `keepVisible` 挪页面
  - 搜索结果保留连续滚动；资料库右侧滚轮不变
  - 版本 `app.js?v=76`、`style.css?v=59`；证据见 §6.9
- 2026-12-05 22:06
  - 资料库右侧新增鼠标滚轮：专辑 `#l-grid`、歌曲/最近喜欢 `#l-list` 都接 ScrollEngine，左侧分类不滚
  - 实测：三类 wheel 700 后 transform 均由 `0` 变为 `-700`；主页 grid wheel 600 回归仍为 `-600`
  - 版本 `app.js?v=75`、`style.css?v=59`；证据见 §6.8
- 2026-12-05 22:02
  - 播放页新增鼠标悬停焦点：默认无焦点，真实鼠标移动才点亮；全屏歌词/清单点击先亮焦点再进层
  - 实测：入场 `focus=none`；悬停歌词键 `p-lbtn`；80ms 时仍为 `p-lbtn`，350ms 后 `lyrics fullscreen`；悬停清单键 `p-queue`，400ms 后 `#queue.on`
  - 版本 `app.js?v=74`、`style.css?v=59`；证据见 §6.7
- 2026-12-05 21:50
  - 取消音乐页鼠标禁用：移除 `embed=1`/播放页 `hideCursor(true)`，保留指针可见；主页新增滚轮滚动
  - 实测：`cursor=auto`，36 张卡片，wheel 600 后 `#inner` 平移 `-600`；外壳进入音乐后父页/iframe 均 `auto`
- 2026-12-05
  - 新增鼠标右键长按磁贴取消：`#cardConfirm` 确认层、`amHiddenCards` 本地持久化、渲染过滤与同排 `data-col`/后续 `data-row` 重排
  - 左键普通点击、键盘 Enter 长按操作菜单不受影响；只隐藏磁贴，不删除服务端歌单
  - 版本 `app.js?v=72`、`style.css?v=58`；证据见 §6.5
- 2026-12-03 23:20
  - 新增「当前播放」跨会话记忆：服务端变量 `NOW_PLAYING` + `data/now-playing.json` 落盘
  - 新增接口 `GET/POST /json/now-playing`
  - 修复记录错乱：`saveLast()` 不再要求曲目必须有 `id`（无 id 的曲目以前会被跳过，导致记录停留在上一首）；`loadAudio().go()` 拿到真实音源后再存一次，记录里带上 `src`
  - `restoreLast()` 改为「先读 localStorage 秒开，再拉服务端覆盖」，以 `at` 较新者为准；恢复时把 `src` 挂到 `queue[0].previewUrl`，`loadAudio` 认得它
  - 实测：POST 中文曲名 → 落盘正确；清空 localStorage 后调用 `restoreLast()`，播放页歌名恢复为记录的那首、标签变「继续播放」
- 2026-12-04 02:30
  - 滚动动画整体换成 `scroll-engine.js` 的 Apple 弹簧模型（`response=0.42`、`damping=1`，临界阻尼不过冲）；`#inner` 与每行横向各一个滚动器
  - `keepVisible` 只计算目标并 `setTarget`，不再写 `transitionDuration`/`transform`；每行落点统一为「标题下沿 + 24px」，滚动量 = 行高差
  - 删除 `markJump`、`settleScroll`、`fixFocusBox`、`guardFocusLater`（三套机制互相打架，是此前"跳/弹/不一致"的根因）；保留 `realign()` 只在窗口 resize / 封面加载后重算落点
  - `layoutPos` 改用「矩形位置 − 引擎渲染位移」，动画中读取也不偏差；`resetGridScroll`、`buildRows` 改走 `jumpTo` / `clear`
  - `style.css` 去掉 `#inner`、`.row` 的 `transition:transform`（否则与 rAF 冲突）
  - 实测：`g3→g4` 630px 单调收敛约 550ms；`g4→g5` 落到底部 clamp；连按 14 次轨迹单调（20 个中间采样无回退）最终 `g5_0`；横向连按 8 次行平移连续至 -5319，焦点稳定在右侧留白内；`badJump` 空
- 2026-12-04 01:20
  - 「我的歌单」↔「官方榜单」之间跳转不再生硬：纵向/横向滚动时长按距离动态给（纵向 `190 + 距离×0.55`，上限 560ms；横向 `170 + 距离×0.35`，上限 520ms），不再是固定 190ms 一口气冲完
  - 连按（间隔 <90ms）以前直接 `jump` 关过渡、一帧跳到位；改成 110ms 短过渡，视觉上是"滑"过去而不是"闪"过去（每帧仍写绝对目标值，不会累积漂移）
  - `fixFocusBox` 非 quick 校正也改成平滑跟随，去掉"先滑一段再猛跳一下"的顿挫；连按探测（quick）仍保留一帧补齐
  - 实测：`g5_20`（官方榜单深处）↑ 到 `g4_0`，纵向 388px 用 364ms（212ms 单次样例），渲染位置采样 `0 → -52 → -566 → -1047 → -1351 → -1485` 为渐进序列；14 连按最终落 `g5_0`
- 2026-12-04 00:55
  - 鼠标：进播放页即 `body.nocursor`（`cursor:none !important`），`mousemove/mouseover/click` 三个监听器在 nocursor 下直接 return——指针既看不见，也不会再抢焦点或误触
  - `embed=1`（Aerial 桌面 iframe 内）从 boot 起就隐藏并常驻，退出播放页不解除；单独打开 `/music` 时才随播放页开/关
  - 实测：网格 `cursor:auto` → 播放页 `nocursor + cursor:none` 且点击无效 → Esc 后恢复 `auto`；embed 下父页与 iframe 内均 `none`，回桌面恢复
- 2026-12-04 00:45
  - 音乐页节点补两个标签：`lvl`（级数，第 0 行 tab 栏 = 1 级，往下每行 +1）与 `page`
  - 页面标识：`music.grid = main`、`music.player/queue/lyrics = nowplaying`、`music.lib.* / music.plist = library`、`music.detail = detail`、`music.menu = menu`、`music.quit = quit`；Aerial 主页各状态统一 `home`
  - 效果：`FSM.trace()` 里能看到 `page:'main'`、`lvl:3`、`hop:'2>3'`；`__keylog` 快照新增 `pg`/`lvl`。状态机记录不再只有 id，能直接说出「1 级跳到 2 级」
  - 返回键语义不变：内容行 → 回 tab 行（跨级往上），已在 tab 行 → 回 Aerial 桌面
- 2026-12-04 00:35
  - 音乐页新增按键音（与 Aerial 主页同一套 `blip`）：移动 1320Hz / 确认 880Hz / 返回 560Hz / **顶到边界 190Hz 闷响**。开关与音量读 `/json/settings` 的 `sound` / `keyVol`
  - 边界反馈：`music.grid` 的 `nodes()` 给每个点位带 `edge`（手工 `data-edge` 优先，否则按位置推 top/bottom/left/right）；`onBlocked` 命中时 `sndEdge()` + 元素 `.bump` 动画（0.22s 青边闪光）。实测最底部按 ↓ trace 为 `blocked`
  - 焦点兜底：`guardFocusLater` 重写为 `fixFocusBox(quick)`，纵向 + **横向**都按实测矩形校正。原来横向完全没有兜底、纵向要等 230ms 且连按会被一次次清掉 → 连按时焦点一路走出屏幕（日志里 `fx: OUT@1090,1852`），看着就像"按 ↓ 没反应"
  - 新增按键日志：`keydown` 记录 `{k,code,def,dt,b,a,fsm}`，`b/a` 含 mode/row/col/node/`fx`(焦点元素 rect 与可见性)/hint/stage class；批量 POST `/log/keys` → 服务端追加 `logs/keys.log`；控制台 `__keylog(20)` 直接看最近 20 条
  - `paintFocus` 自愈：`state.row` 越界夹回、`row[idx]` 为空回到行首，不再静默 `return` 导致「没有任何焦点」
  - 顶部 tab 焦点加青色外环（`.pill .tab.focus`），与 `.tab.on`（播放中/当前 tab 的白底）区分开——以前两者长得一样，用户会把"选中"当成"焦点"
- 2026-12-04 00:10
  - 修「按 Esc 回不到桌面」：`music.grid` 的 back 分支从 `openQuit()` 改成 `goHomeSoft()`（整页淡出 240ms → `goHome()` → `/?focus=music`）。实测：内容行 Esc → 焦点回 `tab-plist`；再 Esc → `/` 主页，状态机切到 `home`
  - 新增右下角常驻按键提示 `#hint`（`syncHint()`，在 `paint()` 与 `paintQuit()` 里刷新），文案随 `state.mode` 变，例：`Esc 回到顶部 · 再按回桌面` / `Esc 回桌面` / `Esc 收起播放页`。空字符串时 `#hint:empty{display:none}` 不占位
  - 修状态机点位漂移：`focusPLTab()` 末尾 `FSM.sync('g0_'+col,'music.grid')`；`fsmAlign()` 的 grid 分支补 `FSM.sync(...)`
  - 首次实测：`esc1` 栈 `g1_0 → g0_3`（同步了），`esc2` 直接回 `/?focus=music`
  - 性能：`<img>` 全部 13 处加 `decoding="async"`（原图 800/1024 显示 402，解码不再阻塞主线程）。180Hz 下 `/music`、播放页展开、`/` 主页 rAF 均 p95 5.7ms、无 longtask
- 2026-12-04 03:40
  - 激活统一：所有确认键只在 `keydown` 一处走 `activateFocused()`，删除 `keyup` 的激活旁路，`music.grid.onKey('ok')` 直接调用它。此前存在"keydown 长按计时 / keyup 激活 / DOM click"三条互不相通的路径，任一环节丢失就是"按了没反应且无报错"
  - `music.player` 补 `grid: true`：该状态节点是 `row/col` 点位、没有 `el`，不声明 grid 时 `computeTarget` 只能走 `listTarget`（只吃上下），播放页左右键因此完全失效、Enter 恒落在 `next` 上。补上后实测 `next → play → prev` 正常
  - 新增按下态：`keydown` 的确认键给焦点元素加 `.pressed` 60ms 脉冲（`scale(.965)` + 亮度 0.88），Apple 式"按下即反馈、抬起不复位等待"
  - `activateFocused()` 的 tab 行分支补齐 `tab-plating/tab-account/tab-plist` 与窄屏 `#tabs` 子项，杜绝"焦点在某个 tab 上但激活路径没写"的静默失败
  - 实测（CDP `build/play.js`）：grid Enter 打开播放页且 `audio.paused=false`；`ArrowLeft` 连续两次 `next→play→prev`；Enter 在 `prev` 上切到上一首（音源 id 变化）
- 2026-12-04 04:10
  - 修「从播放页返回后按键无效」（Apple 的"视图即栈"）：`fsmAlign()` 重写为「栈底恒为 `music.grid`，栈顶只留当前层」。原来只有目标页是 grid 时才收栈，从播放页退回货架时栈底若是别的 scope，`sync` 会把 grid 点位写进错误的 scope，按键全部被那个 scope 吃掉——按了有反馈但界面不动
  - 页面切换点主动对齐栈，不再等下一次按键：`playAt()`、`openPlayerOnly()`、`closePlayer()` 全部四个出口（plist/library/detail/grid）在 `paint()` 之后调 `fsmAlign()`
  - 稳定态早退（`top.id === want && depth === 1/2` 直接返回），避免每次按键都收栈重建、`onEnter` 反复触发
  - 实测（CDP `build/back.js`）：Enter 进播放页 → `depth 2 / page nowplaying / node next`；Esc → `depth 1 / page main / node g2_0`（回到原卡片）；随后 `→→` 得 `g2_1→g2_2`、`↓` 得 `g3_0`，焦点类名与元素同步
- 2026-12-04 04:40
  - 全屏页面切换统一成 Apple 的 cross-dissolve：`--dur-page:.34s` + `--ease-page:cubic-bezier(.32,.72,0,1)` 两个令牌，`panelIn/panelOut` 只剩 opacity 关键帧，删掉原来的缩放+10px 模糊（那是 sheet 的手感，不是全屏换页）
  - 交叉的另一半：`panelIn` 给 `body` 挂 `sheet-open`，`#stage` 同步淡到 0.35；`panelOut` **当场**放开（不再等 380ms），两层同向同时淡化，退场严格对称
  - 退场定时器从 200ms 提到 ≥380ms（长于 340ms 动画），否则 `.on` 提前摘掉、画面断在半路
  - `#stage` 只动 opacity，绝不动 transform（那是 JS 写的 1920 等比缩放，碰了整页尺寸就错）
  - 实测（CDP `build/fx.js`，45ms 采样）：进入 `player 0→.38→.82→.94→1.00` 同时 `stage 1→.75→.47→.39→.35`；退出 `player 1→.55→.16→0` 同时 `stage .35→.64→.90→1.00`，双向都是连续渐变，无跳帧、无中间黑场
- 2026-12-04 05:05
  - 修「进播放页/资料库/歌单偏暗」：`body.sheet-open #stage{opacity:.35}` 把整棵 `#stage` 子树压暗，而这些页面本身就在 `#stage` 里，等于把自己也调成 35% 亮度。全屏页面本来不透明、完全盖住底层，底层不需要压暗 → 删除该规则，只保留覆盖层自己的淡入淡出
  - 资料库与播放列表也纳入同一套令牌：`#library.on`、`#pl.on` 从各自的 `fade .2s` / `queueIn .3s` 改成 `panelIn var(--dur-page) var(--ease-page)`；`#pl.out` 用 `panelOut`
  - 退场单独一条令牌 `--ease-page-out: cubic-bezier(.42,0,1,1)`（UIKit easeIn）：原来退场复用入场曲线，前 90ms 掉到 16%，看着是"闪没"而不是"淡出"
  - `closePL()` 的收尾定时器 240ms → 400ms（动画 340ms，早了会断在半路）
  - 实测（CDP `build/fx.js`）：`#stage` 恒 1.000；进入 `player 0→.38→.82→.92→.97→1.00`；退出 `1→.96→.88→.76→.60→.38→.11→0`，全程 340ms 连续
- 2026-12-04 05:45
  - 全屏歌词改成「叠层」而不是「跳层」：歌词键（⏭ 右侧那格，`state.ctrl===4`）现在与 ↑ 进清单走同一条路——先落到键位 → 弹待播清单（`openQueue`）→ 320ms 后清单之上叠全屏歌词。返回严格倒放：歌词 Esc → 清单 → 播放页
  - `currentScopeId()` 改为 zone 优先（`zone==="lyrics"` 且非 grid 时就是 `music.lyrics`），这样歌词叠在 `queue` 上也能正确归属
  - `fsmAlign()` 升级为「按层建栈」：`wantStack()` 返回 `[grid, player, queue, lyrics]` 这样的完整路径，稳定态比较 `depth` 与栈顶，切换时才重建。Apple 的模态语义：一层压一层，返回逐层弹
  - `music.player.onEnter` 在 `zone==="lyrics"` 时直接返回：以前 push 底座会把 zone 抢回 `ctrl`，歌词一闪就没
  - `#player.lyrics-on{z-index:36}`：歌词层要压在待播清单（z35）之上
  - `closeQueue()` 补 `fsmAlign()`，清单关掉时栈当场退回播放页
  - 实测（CDP `build/lyr.js`）：`player depth2/next` → `→` 到 `lyr` → Enter 得 `depth4 / queue on / lyrics fullscreen / z36` → Esc 得 `depth3 / queue on / node q0` → Esc 得 `depth2 / node lyr`，无报错
- 2026-12-04 06:15
  - 歌词键交互改成「焦点先跳、再自动进」：站在 ⏭ 上按 → ，焦点立刻落到右侧全屏歌词键（`state.ctrl=4` + `FSM.sync("lyr")`），160ms 后自动打开全屏歌词；不经过待播清单
  - 这条行为写在状态机边 `"next:right"` 里：纯几何推导只会把焦点右移一格就结束、不会"进"，所以以前按右键只看到焦点挪过去、画面没反应
  - 返回落点对称：歌词 Esc → 回到歌词键那一格（`ctrl=4`），不是 ⏭
  - 实测（CDP `build/lyr2.js`）：`next` → 按 → 60ms 时 `node lyr` → 再 600ms `lyrics fullscreen / depth3 / z36` → Esc → `node lyr / depth2`
- 2026-12-04 06:40
  - 歌词退出落点改回「下一首」：`closeLyricsFull()` 里先 `paint()+fsmAlign()` 收栈，再把 `state.ctrl` 定调到 3 并 `FSM.sync("next")`，最后重画。原因：`fsmAlign` 收栈时 `pop()` 会按底座旧点位（歌词键）回填 `state.ctrl`，之前把赋值写在收栈之前会被它覆盖——实测 d1=3、d2=3、d3=4 就是这么来的
  - 顺带修测试环境：改了 `public/app.js` 却仍按旧文件跑（浏览器强缓存）。新增 `build/reload-hard.js`：`Network.setCacheDisabled` + `clearBrowserCache` + 重新导航，之后所有复测都走它
  - 实测（CDP `build/lyr3.js`）：`next` → `→` → 焦点 `lyr` → 自动 `lyrics fullscreen` → Esc → `node next / ctrlFocus 3 / depth2`
- 2026-12-04 07:10
  - 补 tvOS 的 disabled 语义（`module_focus_contract.md` 依赖）：`focusfsm.js` 的 `nodeList()` 过滤 `node.disabled`（含函数形式）。不可用项**看得见、按不到**：方向键直接跳过，几何推导也不会落到它上面
  - 视觉面 `markDisabled()`：`.is-disabled{opacity:.3;filter:grayscale(1)}`，且屏蔽 `.focus/.pressed` 的放大与白环。目前标注三处——播放页歌词键（这首歌没有歌词时）、详情页两个动作键（曲目为空时）、播放页清单键（队列为空时）
  - `renderLyrics()` 末尾补 `markDisabled()`：歌词异步到货后必须重算置灰，否则会一直停着进入时的"没有歌词"状态
  - 实测（CDP `build/dis.js`）：38 行歌词的曲目上歌词键 `className` 为空（不误灰），`nodes()` 返回 5 个可聚焦项；按 → 直接走「焦点跳键 + 自动全屏」链路
- 2026-12-04 07:35
  - 歌单（播放列表页 `#pl`）的动画按 tvOS 重做，去掉了两处"硬"的东西：
    1) 打开时 `.pl-card` 逐条 `qCardIn`（28px 上浮 + scale .965 + 每张 30ms 错峰）——tvOS 换页是整页交叉淡化，内容不各自飞入。现在只保留父级 `panelIn`，标题行一次 `qHeadIn`
    2) 左右切卡的整排位移原本是 CSS `transition:transform .34s`，按键连发会"重新起跑"、松手即定。改为接 `ScrollEngine.forEl(#pl-row,{axis:'x',response:.42})`，和主滚动同一个临界阻尼弹簧；`pl-row` 的竖向居中从 `translateY(-56%)` 落成固定 `top:221px`，把 transform 整条让给引擎
  - `openPL()` 打开时 `jumpTo` 到"正在播的那首"，不从第一张横着刷过去
  - 卡片聚焦态过渡并入 `--dur-page` / `--ease-page` 令牌，非焦点卡 opacity .82→.86
  - 实测（CDP `build/plmove.js`）：一次右移采 127 帧 / 84 个不同位置，0 → −576 单调收敛，无跳变；`build/lyr3.js`、`build/fx.js` 回归通过
- 2026-12-04 08:10
  - 歌单详情页（`#detail`）竖向滚动改为弹簧：原来 `scrollTrackList()` 直接写 `box.scrollTop = want`，一次就是 64px 的硬跳，长按连发等于"咔咔咔"。现在 `#d-tracks` 只做 `overflow:hidden` 的取景框，曲目挂在新增的 `#d-inner` 上，位移由 `ScrollEngine.forEl(#d-inner,{axis:'y',response:.42})` 驱动；`scrollTrackList()` 只 `setTarget(-want)`，`openDetail()` 末尾 `jumpTo(0)`
  - 顺带解决系统滚动条：`overflow:auto` 去掉后，Windows 那条白色滚动条不再出现在歌单右侧
  - 曲目行焦点从 `transition:none`（瞬间硬切白底）改为 0.18s 过渡；新增令牌 `--dur-focus:.18s` / `--ease-focus:cubic-bezier(.32,.72,0,1)`，详情页按钮一起复用
  - 结构变更：`index.html` 的 `#d-tracks` 内新增 `<div class="trk-inner" id="d-inner">`；渲染目标从 `#d-tracks` 改到 `#d-inner`（选择器 `#d-tracks .tr` 不变）。`style.css?v=38`、`app.js?v=41`
  - 实测（CDP `build/detscroll.js`）：连按 26 次采 290 帧 / 127 个不同位置，`#d-inner` 由 0 平滑到 −1532（正好到底）；焦点 35 行完整可见、底边与容器底重合
- 2026-12-04 08:45
  - 待播清单（播放页按 ↑ 出来的 `#queue`）动效对齐 tvOS：
    1) 入场/退场原来是 `queueIn/queueOut`——`scale(.962)` + `blur(8px)`，正是用户早就否决过的"缩放+模糊换页"。改为复用 `panelIn/panelOut` 令牌，纯 opacity 交叉；`closeQueue()` 收尾定时器 250→360ms（等 340ms 演完）
    2) 删掉 `.qcard` 逐条 `qCardIn`（28px 上浮 + 30ms 错峰），只保留标题/底部提示各一次轻微 `qHeadIn`
    3) 左右切卡的整排位移原来靠 `transform` 赋值 + CSS `transition .28s` 追，连按会重新起跑；改为 `ScrollEngine.forEl(#q-row,{axis:'x',response:.42})`。`#q-row` 的竖向居中从 `translateY(-50%)` 改为 `top:0;bottom:0;align-items:center`，把 transform 整条让给引擎
  - `openQueue()` 打开时 `jumpTo` 到正在播的那张（原来会从第一张横着刷过来）
  - `.qcard` 焦点过渡并入 `--dur-focus` / `--ease-focus`
  - 实测（CDP `build/qmove.js`）：打开后焦点卡中心 960/1920；连按 5 次右采 290 帧 / 154 个不同位置平滑收敛；关闭时 opacity 1→0、transform 全程 none（确认没有缩放/模糊）
- 2026-12-04 09:20
  - 资料库（`#library`：专辑 / 歌曲 / 最近喜欢 三个分类）动效对齐 tvOS：
    1) 去掉 `#library.on .lcard/.lrow` 的逐条 `qCardIn` 级联（28px 上浮 + 30ms 错峰）。卡片随整页 crossfade 一起出现
    2) 换分类（左栏切「专辑 / 歌曲 / 最近喜欢」）原来是 `innerHTML` 瞬间替换。现在 `.lgrid`/`.llist` 带 `libIn`（0.24s 纯 opacity，`--ease-page` 曲线）；**只动 opacity，因为这两个容器的 transform 归 ScrollEngine，动画不能碰**
    3) 内容竖向位移从「`dataset.ty` 记意图值 + CSS `transition:transform .26s` 追」改为 `ScrollEngine.forEl(wrap,{axis:'y',response:.42})`；`libKeepVisible()` 读 `pos()` 而不是 `dataset.ty`（连按时屏幕上的真实位置才算得对）。换分类后容器是新建的，`libScroller()` 检测到元素变化会 `stop()` 旧的再绑定新的
    4) 焦点过渡并令牌：`.lcat` / `.lrow` / `.lcard` / `.lcard .a` 全部 `--dur-focus` + `--ease-focus`。`.lcard` 原来的 `transform .18s` 只写在 `.focus` 里，取消焦点时是瞬间缩回，现在常驻
  - 实测（CDP `build/libmove.js`）：切分类 opacity 1→0→0.18→0.41→0.68→…→1；专辑网格连按采 247 帧 / 204 个不同位移；歌曲列表 255 帧 / 94 个不同位移。`build/lyr3.js`、`build/fx.js`、`build/plmove.js` 回归通过
- 2026-12-04 09:55
  - 资料库列表（「歌曲」「最近喜欢」这类）的上下滚动策略改成和歌单详情（`#d-tracks`）**完全同一套**：焦点行固定停在可视区倒数第三行，每挪一格内容都跟着走。
    之前是 keep-visible（顶到底边才整块滚一行），所以前几格内容纹丝不动、然后突然跳一下，和详情页手感不一样。
  - 实现：`libKeepVisible()` 里 `isList` 分支按 `idx × pitch` 算 `want`（`pitch` 取相邻两行的 `offsetTop` 差，含 gap），clamp 到 `[minY, 0]` 后 `setTarget`。网格（专辑）仍走原来的 keep-visible，因为一次移动就是一整行卡片
  - 实测（CDP `build/libfocus.js` / `build/libup.js`）：132 首下前后移动，焦点行屏幕位置恒在 416~490（可视区倒数第三行），`y` 连续变化（−2160 → −560 → 0），上下都跟手
- 2026-12-04 10:30
  - 播放页「⏭ → 清单键」的焦点交接放慢：新增令牌 `--dur-focus-long:.26s`（跨区域交接专用，同 `--ease-focus` 曲线），控制栏按钮 `#player .ctrl div` 和清单/图标键 `#player .ico` 的 background/color/transform/box-shadow 全部改用它（原来 .18s，缩放还被折叠动画的 .34s 抢走，两个属性不同步）
  - `#player .bar,#player .ctrl,#player .ico` 的折叠过渡拆开：`.bar` 保留 `transform .34s`（它有折叠位移），`.ctrl/.ico` 的 transform 让给焦点缩放，opacity 仍是 .34s
  - `focusQueueAndOpen()` 的展开等待 120→280ms：焦点在清单键上长完（0.26s）再摊开清单。之前 120ms 就展开，放大只演到一半就被盖住
  - 实测（CDP `build/qcross.js`）：next 1.12→1、清单键 1→1.12 各约 217ms 收敛，焦点完整停稳后再在 312ms 展开；`build/lyr3.js`、`build/fx.js` 回归通过
- 2026-12-04 11:05
  - 待播清单（`#queue`）的**入场**补上真正的弹出动作。此前只有父级 `panelIn` 的 0.34s 纯 opacity，磁贴一出现就是满格，用户观感等于"瞬现"。
    现在 `#queue.on .qcard` 走 `qTileIn`：`scale .86 → 1` + `translate 0 34px → 0` + `opacity 0 → 1`，0.44s、`--ease-page`（快入缓停，不过冲），整排磁贴同时起，不做逐条错峰（用户多次否决级联）。
  - 关键约束：缩放/位移只用**独立 `scale` / `translate` 属性**，不碰 `transform` —— `#q-row` 的 transform 归 `ScrollEngine`（横向位移），`.qcard.focus` 的 `transform:scale(1.06)` 归焦点放大，三者互不覆盖，焦点卡入场结束后自然是 1×1.06。
  - 退场对称：`#queue.out .qcard` 走 `qTileOut`（0.26s，scale→.94 + opacity→0），父级 `panelOut` 仍 0.34s。`.qhead`/`.qfoot` 由 `qHeadIn`（从上滑下）改为 `qRiseSm`（从下 14px 上浮 + 淡入），和磁贴同方向。
  - `openQueue()` 里 `remove("out")` 之后补 `void q.offsetWidth` 强制回流：让 `display:none` 先落地，同名入场动画才会重新起播，否则沿用上次的终态。
  - 实测（CDP `build/qshots.js` / `build/qreplay.js`）：按 ↑ 后 ~280ms 展开，动画从 `scale .8726 @17ms` → `.9176 @61ms` → `.9749 @122ms` → 1 @440ms；容器 opacity 同步 0.12 → 0.58 → 0.90 → 1。`build/qdiag.js` 开关链路正常。
- 2026-12-04 11:22
  - 清单弹出时长砍半：只保留原曲线的**中段**到末段。`qTileIn` 起点由 `scale .86 / translate 34px` 改为 `scale .93 / translate 16px`，动画时长 `.44s → .22s`，终态不变（1 / 0）。
  - 理由（用户要求）：原入场从"很小"开始，前半程位移与尺寸变化占了大部分时长，观感拖沓；截掉前半程后仍是"从小长到满格"，但总时长省一半。
  - 实测（`build/qshots.js`）：按下 ↑ 后 280ms 展开，`scale .949 @22ms → .989 @67ms → 1 @220ms`（finished），父级 opacity 同步淡入。
- 2026-12-04 11:40
  - 主页顶部「播放列表」进入 `#pl` 时有完整弹出：`.pl-card` 走 `qPlIn`（`scale .86 → 1` + `translate 0 44px → 0`，0.38s `--ease-page`）；level0 的列表行 `.plrow` 走 `qPlRow`（`scale .965` + `18px`，0.3s）。标题 `.pl-cap`/`.pl-hd` 由 `qHeadIn`（从上滑下）改为 `qRiseSm`（从下上浮），和卡片同方向。
  - 仍只用独立 `scale`/`translate`：`.pl-card.focus` 的 `transform:scale(1.02)` 与 `#pl-row` 的 ScrollEngine 位移都不受影响。`.pl-card` 常态 `opacity:.86` 未在动画里覆盖，避免入场结束把焦点卡压成半透明。
  - `openPL()` 在 `remove("out")` 后补 `void el.offsetWidth`，保证重进时动画重新起播。
  - 实测（`build/plpop.js`）：点「播放列表」后 `.pl-card` `scale .86 → .93 @61ms → .977 @111ms → 1 @380ms`，21 个中间值，无跳帧。
- 2026-12-04 11:58
  - 修账号弹窗（`#account`）两个 bug：①「退出登录 / 回首页刷新」用键盘/遥控器点不到；②弹窗打开时方向键和 Enter 会打在背后的货架上。
  - 根因同一个：`currentScopeId()` 没有 `account` 分支，`wantStack()` 于是把栈按回 `["music.grid"]`，`fsmAlign()` 每按一次键都把栈收成货架，`FSM.key()` 全部作用在背景网格上；弹窗按钮只有鼠标 `onclick`，压根没进状态机。
  - 修法：`currentScopeId()` 增 `music.account`（`wantStack` 走「单层模态」分支）；新增 `FSM.define("music.account")`，节点从 `#a-body .abtn` 取（`a0` 退出登录、`a1` 回首页刷新），`grid:true` 一行两列，`focusClass:"focus"`，`onEnter` 同步 `ACC.i`，`onKey` 的 ok 直接调用对应按钮的 `onclick`、back 关闭弹窗。
  - `paintFocus()` 增 `account` 分支：焦点只画在 `.abtn` 上，不再落到背景卡片。`openAccount()` 渲染完调 `fsmAlign()`（默认落在主按钮 `a1`），`closeAccount()` 关闭后也调 `fsmAlign()` 把栈收回货架，否则下一次方向键还停在账号层。
  - `ACC` 增加 `i`；`renderAccount()` 的未登录分支改为 `await renderNMQR()`，保证二维码渲染完再对齐栈。
  - 实测（CDP `build/acc.js`）：打开 `stack=[grid, account]`、焦点 `nm-home:F`；← → `a0`/`a1` 来回切、↓ 不动；栈里 `music.grid` 的 node 始终 `g1_0`（背景没被操作）；Esc 后栈只剩 grid、焦点回到背景卡片，再按 → 正常 `g1_0 → g1_1`。
- 2026-12-04 12:06
  - 「回首页刷新」不再 `location.reload()`：reload 会沿用当前地址，从 `?view=account` 这类入口进来时刷新后账号弹窗会重新打开。改为 `location.replace("/music")`，落地在干净的播放页，历史里也不留这一层。
  - 实测（`build/accgo.js`）：`?view=account` 下按 Enter，`before /music?view=account… acc=on` → `after /music acc=（空）`，按钮已销毁、焦点回到主页第一张卡。
- 2026-12-04 12:18
  - 主页内容区（推荐歌单等任意一排）按 ↑，落点固定为顶部「播放列表」tab：`music.grid` 新增 `edges: {"*:up": ...}`，`cur.row >= 1` 时返回 `"g0_" + plTabIndex()`。
  - 起因：`crossRowFirst:true` 让换行统一回目标行第一项，从推荐歌单上键会落到 tab 行第一列「现在听」，和其它返回/`focusPLTab()` 的语义不一致。
  - 实测（`build/upplist.js`）：`g1_0 ↑ → g0_3(tab-plist)`、`g1_2 ↑ → g0_3`；tab 行内 ← → 仍正常（`g0_3 → g0_4`），tab 行按 ↑ 仍是边界音效。
- 2026-12-04 12:30
  - 修正上一版：上键回「播放列表」只在**推荐歌单**那一栏生效，其余货架保持原几何落点。
  - 判断不写行号，按 DOM 归属：`cur.el.closest(".shelf") === $("#inner").firstElementChild`（推荐歌单就是第一个 shelf）。行号会随货架增减漂移，归属不会。
  - 实测（`build/upshelf.js`，先用 `FSM.goto` 精确落点再按 ↑）：`g1_0 / g1_2 → g0_3`（播放列表 tab）；`g3_0（官方榜单）→ g2_0`、`g4_1（我的歌单）→ g3_0`，都是原来的上一行首项。
- 2026-12-04 13:10
  - 主页连按两次返回不再弹「退出 Apple Music？」确认：grid 分支里停在「播放列表」tab 上的返回改为 `goHomeSoft()`（与状态机 `music.grid` 的 back 一致），删掉 `openQuit()` 调用。#quit 弹窗与其按键分支保留但不再有入口。
  - 起因：状态机未消费 back 时（刷新后首帧、某层刚关栈还空）会落到老分支，第二次返回走 `openQuit()`，表现为"连按两次返回突然问是否退出"。
  - 实测（`build/escverify.js`，CDP）：① 状态机路径 `g1_1 ↑ → g0_3 → Esc → /?focus=music`，`#quit` 始终为空；② 禁用 `FSM.key` 走老分支，第一次 Esc 落 `g0_3`、第二次 Esc 直接回桌面，也不弹确认。
- 2026-12-04 13:45
  - 播放列表（`#pl`）按返回改为弹「退出 Apple Music？」——这是音乐应用自己的根列表，只有这一层问退出；其它层级（详情/播放页/清单/资料库/账号）返回只逐层退，主页顶部行按返回直接回桌面，都不再询问。
  - `closeQuit(false)` 回到问之前那层（`music.plist` 保留 `#pl` 与卡片焦点）；`closeQuit(true)` 先 `closePL()` 收掉列表，再 `goHomeSoft()` 回桌面，音乐在后台继续播。
  - `paintFocus()` 的 plist 分支从 `return` 改成 `paintPL()`：取消后焦点环必须由列表自己重画，否则弹窗关掉后卡片没有白框。
  - `wantStack()` 明确 `music.plist → ["music.grid"]`（列表和货架同级，不额外压栈）。
  - 修「进音乐过完 logo 后黑屏」：`goHomeSoft()` 给 `#stage` 加的 `.leaving`（`opacity:0`）在 iframe 常驻场景下没人撤，再进来就是全黑。现在回桌面 260ms 后 `resetLeave()` 复位，并额外在 `focus`/`pageshow`/`visibilitychange` 兜底。
  - 修 `public/index.html` 编码：上一版用 PowerShell `Set-Content` 重写把中文写成了乱码（`鈥?`），已从 `78d5d18` 恢复并只改 `app.js?v=49`。
  - 实测（`build/quit3.js`）：进播放列表 Esc → `#quit.on`；Enter 取消 → `quit=""`、`pl="on level1"`、焦点 `pl-card focus`；→ + Enter 退出 → `closePL` + `/?focus=music`。`build/escfast.js` 三种节奏连按返回都直接回桌面、`#quit` 始终为空。重进音乐 `#stage` opacity 1、卡片宽 420px。
- 2026-12-04 14:05
  - 收紧「是否退出」的入口，只有两处会问：① 打开的播放列表（`#pl.on`）；② 主界面焦点停在顶部「播放列表」tab（`g0_3`）。其余全部不问：内容区卡片只是落回 tab、详情/播放页/资料库/清单/账号只是逐层退。
  - `openQuit()` 的调用点收敛为 4 处（`plKey` 的 Escape、老 grid 分支两条、`music.grid.onKey` 的 back 两条），都带上述前置判断。
  - 实测（`build/quit5.js`）：卡片 Esc → `g0_3`（`#quit` 空）→ tab 再 Esc → `#quit.on` → Esc 取消回 tab → 列表页 Esc → `#quit.on` → → + Enter → 回桌面。`build/quit4.js`：详情 Esc、播放页 Esc 均只关闭，`#quit` 始终为空。
- 2026-12-04 14:25
  - 修「退出后再进音乐卡死、按键没反应」：`closeQuit(true)` 原来只收列表就直接回桌面，`state.mode` 还停在 `"quit"`；页面是常驻 iframe，回来时 `currentScopeId()` 仍是 `music.quit`，状态机栈顶一直压在已经关掉的弹窗上，方向键全被吃掉。
  - 修法（tvOS 语义：应用被重新唤起 = 回到根视图）：退出时先把应用复位到根——`mode="grid"`、`row=0/col=plTabIndex`、`resetGridScroll()`、`paint()`、`fsmAlign()`，再 `goHomeSoft()`。
  - `resetLeave()` 增加兜底：回到前台时若 `state.mode==="quit"` 而弹窗并未打开，就自动收回 `grid` 并对齐栈。
  - 实测（`build/quit6.js`）：进列表 Esc → `#quit.on` → → + Enter 退出 → `/?focus=music`（`pl` 已清空、焦点回 `tab-plist`）→ 再 `openMusic()` → 右键 `tab-playing`、下键 `card focus`，按键全部可用、无异常。
  - 回归：`build/quit5.js`（卡片→tab→弹窗、取消、列表页弹窗、退出回桌面）、`build/quit4.js`（详情/播放页返回只关闭、`#quit` 始终为空）全部通过。
- 2026-12-04 14:45
  - 修正上一版的落点：**列表页里按返回只收列表**（`closePL()`，焦点回顶部「播放列表」），不再问退出。「是否退出」只在主界面焦点停在「播放列表」那一项上时才问。
  - 涉及三处入口：`plKey` 的 Escape、老 grid 分支的 `#pl.on` 判断、`music.grid.onKey` 的 back 分支。
  - 实测（`build/quit7.js`）：进列表 Esc → `pl=""`、`#quit` 空、焦点 `tab-plist`；再 Esc（焦点在这项上）→ `#quit.on`；Esc 取消 → 回主界面。
  - 回归（`build/quit8.js`）：tab 上 Esc 弹 → → + Enter 退出 → `/?focus=music` → 再进 → 右键 `tab-playing`、下键 `card focus`，按键正常。
- 2026-12-04 15:20
  - 修「主页按『现在收听』却进了资料库」：从资料库按返回后 `state.col` 被算成 1（资料库那一项），下一次按键的 `activateFocused` 就按这一列去开资料库。
  - 原因：`fsmAlign()` 收栈时先 `pop()`，pop 会触发栈底 `music.grid` 的 `onEnter`，把 `state.row/col` 拉回栈里存的旧节点；随后 `currentNodeId()` 又按这个被改过的 state 计算，落点就固定在「资料库」上了。
  - 修法两层：① `fsmAlign()` 在收栈**之前**先记下视图真实落点 `wantBase`，收栈后用它 sync，并按 `g{row}_{col}` 把 state 改回视图要的值；② `closeLibrary()` 显式把落点设成 `row=0/col=0`（「现在收听」），关完当场 `fsmAlign()` 再 `paint()`，不让 `music.lib.cat` 留在栈顶。
  - 实测（`build/tabprobe.js` / `build/tabfix.js`）：资料库 Esc 后焦点 `tab data-tab=0「现在收听」`（`tab on focus`，idx 0）；再按 Enter 停留在主页，不再进资料库；右键正常到「资料库」。
  - 回归：`build/quit7.js`（列表页返回只收列表、tab 上才问退出）、`build/quit4.js`（详情/播放页返回只关闭）、`build/quit8.js`（退出后重进按键可用）全部通过。
- 2026-12-04 16:05
  - 修「搜索结果里按上键直接跳到顶部『播放列表』」：`music.grid` 的 `edges["*:up"]` 原先只看“是不是第一个 shelf”，搜索结果只有一栏、天然就是第一个，于是被当成主页推荐歌单，跨层跳到播放列表胶囊。
  - 现在的规则：内容区上键**只上移一层**，落点是当前这颗 tab；`searchActive` 时固定回「搜索」tab（`tabIndexByData("2")`），竖排列表（`.stack`）不参与“首栏回播放列表”的特判。
  - 保留项：主页第一栏（推荐歌单）上键仍回「播放列表」，用户指定。
  - 验证（云端无头 Chromium + 假数据）：搜索结果 `trow` 上键 → `tab 2 ⌕`，`#pl` 未打开；主页推荐歌单上键 → `g0_3`（播放列表）保持。
  - 新增 `APPLE_TV_PARITY.md`：列出与 tvOS 标准不一致的项（顶部行混排、首栏上键、退出确认、搜索临时层、播放列表层级等）。

- 2026-12-04 18:05
  - 契约用例（`test-script/e2e_contracts.py`）：`/json/now-playing` GET/POST/`at` 取新、返回语义、搜索结果、资料库落点、边界 blocked、重进黑屏全部覆盖并通过；`test-script/e2e_cdp.py` 24 条历史 bug 回归同样全过
  - 未覆盖：`restoreLast()` 真实出声（替身环境无音源）

- 2026-12-04 19:10
  - 修压测暴露的真 bug：`fsmAlign()` 的「稳定态」分支只在 `music.player` 时 `FSM.sync()`，`music.grid` 被漏掉。搜索结果 / 资料库 / 账号这些老分支是直接改 `state.row/col` 的，于是状态机停在旧节点（如 `g0_2`），下一次方向键按旧位置算边——实测「搜索结果里按上键，焦点原地不动、trace 是 `g0_2>g0_2 edge:*:up`」。
  - 现在 `music.grid` 也每次对齐 `nodeId` 到 `state.row/col`，与 §6.7 的约定一致；`index.html` 的 `app.js?v` 升到 50。
  - 复测：搜索结果里上键 → 落 `g0_2`（搜索 tab）；100 轮压测见 `test-script/STRESS.md`。

- 2026-12-05 00:30
  - **删掉「退出 Apple Music？」确认框**，完全对齐 tvOS：焦点在顶部「播放列表」这一项按返回 = 直接回主屏。
  - 新增 `exitToHome()`（原来的 `closeQuit(true)` 分支抽出来）：收列表页 → 复位 `stage`/`state`/滚动 → `goHomeSoft()`。`openQuit()` 保留但不再被调用。
  - 用例同步：`e2e_cdp.py` 改为「返回直接回主屏 + 退出后能重进」，`stress.py` 同步；`app.js?v=52`。e2e 24/24、压测 3 轮 0 失败。

- 2026-12-05 01:20
  - 货架焦点加 3D 视差（见 §6.1）：`.card.focus` / `.trow.focus` 按方向倾斜，`tiltTo()` 在 `music.grid.onEnter` 里触发；`style.css?v=44`、`app.js?v=53`。
  - 实测：卡片焦点倾斜 `rotateX/Y` 非零（`test-script/shots/music-15-tilt.png`），列表行同样生效；e2e 24/24、contracts 53/53。

- 2026-12-05 03:10
  - 音乐页 3：全屏页换页改为分层 push/pop（`pushIn`/`pushOut`，2.6% 位移 + 淡出反向 1.4%），清单/歌词保持 crossfade
  - 音乐页 4：新增 `emptyState()` 空状态插画组件，接入搜索无结果 / 播放列表空 / 资料库空；`style.css?v=46`、`app.js?v=54`
  - 测试替身支持 `q=zz*` 返回空结果；e2e 24/24、contracts 53/53、压测 1 轮 0 失败

- 2026-12-05 04:20
  - 音乐页 7：搜索改成独立全屏页（`#s-page`），物理键盘输入、焦点三档、结果区独立滚动、空态复用 `emptyState()`；`style.css?v=47`、`app.js?v=56`
  - 压测第 6 步改走新页面；上键落回搜索框；e2e 24/24、contracts 53/53、压测 1 轮 0 失败

- 2026-12-22（修「切歌背景配色仍上一首/黑」bug，基线 release v2026.12.06）
  - `app.js`：`followAura()` 改为按原始封面 URL 作 key；优先用页面已解码的同封面缩略图（`img[data-art]`）同步取色，未命中先切中性占位色再用 128 缩略图取色、失败回退 1024；过期请求按 `auraSrc` 丢弃；新增 `curArtRaw` 与 `palFromImg()`；`applyTint()` 改为按原始 URL 写 `paletteCache`。`index.html` `app.js?v=111`。未改任何 CSS/动画/交互。实测慢网+屏蔽 1024 时 200ms 内配色已切换为新歌。

- 2026-12-22（修「资料库封面加载不出来」bug）
  - `app.js` `renderLibContent()`：资料库三处封面 `proxy()` 补宽度参数——歌单行/歌曲行/最近喜欢行 `w=128`，专辑/艺人网格 `w=480`（与主页卡片一致），避免不带 `w` 拉网易云原图导致 170 张并发超时；`index.html` `app.js?v=112`。未改任何 CSS/动画/交互。
- 2026-12-22（删除首页「新歌速递」「每日推荐」功能）
  - `server.js` `buildNmHome()`：移除 `/personalized/newsong`、`/recommend/songs` 请求与 `fresh`/`daily` 货架，仅保留 `rec`/`top`/`mine`；可用性门槛 3 → 2 排（未登录为 `rec`+`top`）。
  - `public/app.js` `fetchHomeOnce()` 同步将排数门槛 3 → 2；账号页登录提示文案去掉「每日推荐」；日志调试入口的 `listShelf` 判空保留不受影响。`index.html` `app.js?v=112 → 113`。未改任何 CSS/动画/交互。
- 2026-12-22（删除首页「官方榜单/官方歌单」功能）
  - `server.js` `buildNmHome()`：移除 `/toplist/detail` 请求与 `top`（官方榜单）货架，仅保留 `rec`/`mine`；可用性门槛改为「有 `rec` 货架即可」（未登录时首页仅 `rec` 一排）。
  - `public/app.js` `fetchHomeOnce()` 同步改为校验含 `rec`；`index.html` `app.js?v=113 → 114`。未改任何 CSS/动画/交互。

- 2026-12-22（新增朋友账号模式；删除首页「我的歌单」功能）
  - `server.js`：`buildNmHome()` 去掉 `mine` 货架和 `/user/playlist` 请求，首页只保留 `rec` 推荐歌单；新增 `.nm-mode` 持久化 `{mode,friendUid,friendPid}`；新增 `nmFriendEnsure()/nmFriendSongs()`：朋友模式登录后立即创建（或复用应用自己记住的）`musicapi` 歌单；`/json/nm/state` 返回 `mode`，新增 `/json/nm/mode` 切换/记忆模式；`/json/nm/qr/check` 支持 `mode` 参数并在 803 后按所选模式建歌单；`/json/nm/like` 朋友模式增删 `musicapi` 曲目并同步 `/like` 红心（失败回滚）；`/json/nm/library` `/json/nm/liked` 朋友模式只从 `musicapi` 取歌，原有收藏/歌单/红心不同步；`/json/nm/logout` 重置 `self` 并保留 friend 歌单映射。
  - `public/app.js`：门禁与账号弹窗二维码下方新增「自己账号/朋友账号」切换；已登录账号面板可切换模式并刷新；本地喜欢缓存隔离为 `am_likes_self` / `am_likes_friend`（self 兼容旧 `am_likes`）；`index.html` `style.css?v=81 → 82`、`app.js?v=114 → 115`。
  - `public/style.css` / `index.html`：仅新增模式切换控件样式，不改原有动画与交互。
  - 自测：模拟网易云上游后端 20/20 通过（登录即建 musicapi、不误用朋友原有同名歌单、朋友资料库初始为空、喜欢=加歌+红心、取消=删歌+取消红心、自己/朋友模式库数据隔离、切回 self 正常、退出重置、重登复用）；浏览器端到端 11/11 通过（门禁点击切朋友模式→扫码登录→仅推荐歌单→空资料库→账号面板显示/切换模式→自己资料库恢复原数据→localStorage 隔离）。

- 2026-12-22（修朋友模式资料库「专辑」识别不出来）
  - `server.js` `nmLibrary()` 朋友分支：从 `musicapi` 歌单歌曲的 `albumId` 去重归纳 `albums`（`albumNote:"来自喜欢的歌"`），不再恒为空；仍只读 `musicapi`，不读朋友原有收藏。`public/app.js` 仅更新注释。未改动画/样式/交互。

- 2026-12-22（删除资料库「最近喜欢」功能）
  - `public/app.js`：`LIB.cats` 移除 `{k:"recent",t:"最近喜欢"}`，资料库左栏只保留「专辑 / 歌曲」；删除 `RECENT_N`、`cat === "recent"` 相关分支，`libIsList` 仅 `songs`，`libActivate` 歌曲播放来源固定 `liked`。
  - `public/index.html`：`app.js?v=115 → 116`。未改任何 CSS、动画样式与交互逻辑，资料库滚动（专辑 `#l-grid`、歌曲 `#l-list`）回归通过。
  - 实测无头浏览器：资料库分类为 `["专辑","歌曲"]`，两类滚轮位移 `0 → -700` 正常。

- 2026-12-22（播放列表滑动停稳前禁止点击播放）
  - `public/app.js`：新增 `plMoving()`（`PL.drag` 或 Cover Flow `ScrollEngine.moving()`）；点击 `#pl .pl-card` 或按 Enter 播放前若列表还在拖动/回弹则忽略，必须停稳后再操作；`plDragStart` 记录 `wasMoving`、不再在 pointerdown 时立刻停弹簧，`plDragMove` 真正越过 5px 拖动阈值时才停弹簧并按当前位置重设拖动基点；`plDragEnd` 在“滑动途中点一下未拖动”时把该次 click 吞掉并保留弹簧继续收敛，避免误播或停在半路。
  - `public/index.html`：`app.js?v=116 → 117`。未改任何 CSS/动画参数与视觉样式。
  - 自测（无头 Edge 1920×1080，本机 8787）：拖动 300px 松手后 360ms 内点击中间卡 → `#pl` 保持打开、未播歌；停稳后再次点击 → 正常播放关闭列表；键盘 → 后 80ms 内 Enter 同样被拦住，停稳后 Enter 正常播放。

- 2026-12-22（播放列表停稳后 300ms 冷却再允许播放）
  - `public/app.js`：`PL` 增加 `restAt / movingSeen`；`PL_REST_MS = 300`。`kickPLFlow` 每帧检测弹簧/拖动状态，停稳那一帧记录 `PL.restAt`；`plMoving()` 除判断拖动/回弹外，还要求距离停稳 >= 300ms 才放行点击卡片和 Enter 播放；`stopPLFlow` 清空冷却状态。
  - `public/index.html`：`app.js?v=117 → 118`。不改 CSS、动画参数与视觉样式。
  - 自测（无头 Edge 1920×1080，本机 8787）：拖动 300px 松手，弹簧停稳后 ~100ms 点击中心卡被拦截（列表仍开、歌名不变）；停稳超过 300ms 后点击正常播放并关闭列表；ArrowRight 后停稳 ~100ms 按 Enter 被拦截，停稳超过 300ms 后 Enter 正常播放。

- 2026-12-22（播放列表停稳冷却 300ms → 500ms）
  - 按用户要求将 `public/app.js` 中 `PL_REST_MS` 从 300 调整为 500，停稳后需等待 500ms 才允许点击卡片或 Enter 播放；`public/index.html` `app.js?v=118 → 119`。
  - 自测（无头 Edge）：拖动松手后停稳约 300ms（含轮询误差）点击被拦截，停稳超过 500ms（约 620ms+）点击正常播放；ArrowRight 后同样验证。

- 2026-12-22（播放列表点击非居中卡片先居中再播放）
  - `public/app.js`：`#pl .pl-card` 的点击处理在停稳守卫之后判断 `data-i !== PL.j`：点到非居中卡片时不播放，只更新焦点并 `paintPL()` 将其吸附居中；居中停稳（且过 500ms 冷却）后再点同一张居中卡片才 `playAt` 进入播放页。点击本来就居中的卡片仍直接播放。
  - `public/index.html`：`app.js?v=119 → 120`。不改 CSS、动画参数与视觉样式。
  - 自测（无头 Edge 1920×1080，本机 8787）：初始点居中卡直接播放；返回列表点右侧非居中卡（index 1）后列表仍开、歌名不变、0.25s 时焦点已到 1，1.3s 后焦点稳定停在 1；再点居中卡正常播放并切到第 2 首；拖动/500ms 冷却与 Enter 回归测试通过。

- 2026-12-22（修复点击侧边卡/红框区域未居中直接播放）
  - `public/app.js`：新增 `plCenteredIndex()`，按弹簧实际位置 `Math.round(-s.pos()/PL_PITCH)` 判断当前真正居中的卡片，不再只依赖可能不同步的 `PL.j`；`pi !== cur` 时一律只 `PL.j=pi; paintPL()` 居中不播放。新增 `plCardNearPoint(x,y)`：点击 `#pl-view` 内卡片周围空白（红框范围）时按最近卡片认领目标并居中，空白区永不触发播放；只有实际点到居中卡片才 `playAt`。`public/index.html` `app.js?v=120 → 121`。不改 CSS/动画/样式。
  - 自查：用户截图症状与旧页面缓存/iframe 驻留旧 v119 脚本一致（v119 任意卡片点击直接播放）；v120 已确认可按卡片居中，v121 进一步覆盖红框空白区域并改用实际居中位置判断。无头 Edge 实测：焦点在 2 时点击左侧卡片上方空白 → 焦点变 1 不播放；点击右侧卡片上方空白 → 焦点变 2 不播放；点击居中卡上方空白不播放；点击实际居中卡才播放并关闭列表。

- 2026-12-22（播放列表停稳冷却 500ms → 100ms；主页改版为流动歌曲墙）
  - 需求：把之前的 500ms 删了改成 100ms；参考上传视频里 iPhone Duo 下半屏的流动歌曲，把主页歌单全部删除，不要歌单，所有歌曲大融合成一个流动歌曲墙，点击直接播放。
  - `public/app.js`：`PL_REST_MS` 500 → 100（停稳 100ms 后即可点击/Enter 播放，滑动与居中守卫保持原逻辑）。新增 `FLOW` 状态与 `flowCardHTML()/renderFlow()/renderHomeContent()/syncFlowNow()/playFlowCard()`：三行 300px 圆角封面、16px 间距，按 31 / 28.5 / 30 px/s 向右匀速无缝循环（每行 24 首，两段同内容轨道 `-50% → 0`，负 margin 错位，主段首屏 eager、镜像段 900ms 后用同 URL 缓存补齐）；卡片悬停/聚焦放大 1.06 + 白环 + 歌名歌手浮层；点击/Enter 直接 `playAt(FLOW.items, idx)` 播放（队列为全部 72 首融合歌曲）；底部玻璃迷你播放条 `#flowNow` 显示当前歌曲、点按进播放页；`buildRows/gridHoverAt/click/activateFocused/gridWheelStep/keepVisible/paint` 适配流动卡片；`fetchHomeOnce()` 校验 `flow.items` 非空（兼容旧 `rec`）；`closeSearch/switchTab(0)/paintHome` 统一走 `renderHomeContent()`；`runSearch` 空态清除 `flow-mode`；`?view=` 调试入口兼容无 `.info` 的卡片。
  - `public/style.css`：新增 `#inner.flow-mode`、`.flow-wall/.flow-row/.flow-seg/.flow-card/.flow-info`、`@keyframes flowDriftRight`、`#flowNow` 玻璃胶囊（blur 28px saturate 180%）样式；`prefers-reduced-motion` 下停止流动。未改原有任何货架/播放页/播放列表样式与动画。
  - `public/index.html`：`#content` 内新增 `#flowNow` 迷你播放条；`style.css?v=82 → 83`、`app.js?v=121 → 122`。
  - `server.js`：`buildNmHome()` 重写为流动歌曲池——推荐歌单详情并行取前排曲目、轮询交错合并去重、上限 72 首，新歌/热歌兜底；`shelves: []` + `flow.items`；可用性门槛改为 `flow.items.length >= 8`；缓存/清理逻辑不变。⚠ 这是跨模块改 `server.js` 网易云数据层，已登记于本契约 §3.1。
  - 自测（无头 Edge 1920×1080，临时端口 8899 + 本机 API 3001，真实登录态）：`/json/home` 返回 `shelves=0, flowItems=72, failed=0`；首页三行共 144 个 `.flow-card`（主段 72 + 镜像段 72），主段 72/72 加载，三行动画 244.6s / 266.1s / 252.8s 且 `transform` 1.5s 内右移 ~47px；悬停卡片出现白环与歌名「如果呢」；真实鼠标点击后播放页打开、`#p-name` 为「如果呢」、音频 `paused=false`；返回主页后 `#flowNow` 显示「如果呢 / 郑润泽」；切资料库再回首页歌曲墙与迷你条恢复正常；`PL_REST_MS = 100` 已确认。

- 2026-12-22（修复悬停封面时主页四边出现阴影）
  - 现象：鼠标移到任意一首歌封面上时，主页上下左右边缘出现一圈暗色阴影（用户截图红框标出）。
  - 原因：.flow-wall::after 在墙面四边叠加了上下 9%/12% 与左右 5% 的黑色渐变遮罩；悬停某行时 .flow-row:hover{z-index:10} 把该行提到遮罩之上，导致被遮罩压暗的行与悬停行在四边形成明显阴影断层。
  - 修复（public/style.css）：删除 .flow-wall::after 暗角遮罩及 prefers-reduced-motion 中对它的引用；卡片自身悬停缩放/白环/投影、流动动画参数和其他样式全部保持不变。
  - 自测：静态规则核对 .flow-wall::after 已无残留；页面加载后 #flow-wall 不再有边缘渐变层，悬停任意行时四边无暗带。

- 2026-12-22（中间行改为向左流动）
  - 需求：流动歌曲墙三行中，中间那行（第 2 行 flow-r1）改成往左移动。
  - 实现（public/app.js）：renderFlow() 对 idx === 1 的行加 flow-rev 类，并把该行 DOM 段序改为 primary 在前、ghost 在后（保证 0 → -50% 向左动画起始时屏幕内可见的是已预热的 primary，镜像 ghost 在右侧补位）；其余两行仍为 ghost + primary、-50% → 0 向右。buildRows() 保持 primary 在前、ghost 在后的焦点/悬停映射，镜像卡滚入后仍可正常悬停点击。
  - 实现（public/style.css）：新增 .flow-row.flow-rev{animation-name:flowDriftLeft} 与 @keyframes flowDriftLeft{from{translate3d(0,0,0)}to{translate3d(-50%,0,0)}}；速度、行高、圆角、悬停白环和投影均未改。
  - 自测：node --check public/app.js 通过；三行 animation-name 为 Right / Left / Right，方向与首帧可见段一致。

- 2026-12-22（资料库支持删除专辑）
  - 需求：资料库 → 专辑中增加删除专辑功能，保留原有样式、动画与交互逻辑，只做最小增量。
  - 服务端（server.js）：新增 nmUnlikeIds()、nmRemoveAlbum() 与路由 GET /json/nm/album/remove?id=；friend 模式先取消该专辑歌曲红心（失败回滚已取消项）再从 musicapi 歌单删除（删除失败补回红心）；self 模式已收藏专辑走 /album/sub?t=0 取消收藏，否则对「来自喜欢的歌」归纳出的专辑取消该专辑喜欢歌曲红心；成功后 cache.clear()。
  - 前端（public/app.js）：通用确认层 CARD_CONFIRM 扩展 kind/action/labels 并新增 showCardConfirm(cfg)；专辑卡悬停/聚焦显示右上角删除按钮 .ldel，点击、右键长按 600ms、键盘 Delete/Del 均弹出确认框（说明与按钮「保留 / 删除专辑」）；确认后调用删除接口，成功先从 LIB.data.albums 移除并调整 LIB.r/LIB.c、清 contentSig 并 renderLibrary()，toast 提示后 loadLibrary(true) 云端回对。
  - 样式（public/style.css）：#library .lcard .a 增加 position:relative；新增 .ldel 玻璃圆形按钮（36×36，opacity 0→1 on focus/hover，悬停变红）。
  - 依赖接口：新增上游 /album/sub；在 §3.2 登记 /json/nm/album/remove，§5 依赖同步补齐。
  - 自测：node --check public/app.js / server.js 通过；真实账号添加歌曲 215382（专辑「黑色彩虹」21774）→ 资料库 albums=1/liked=1 → 删除接口返回 {ok:true,action:"friend",count:1} → albums=0/liked=0、musicapi 歌单 0 首；真实 Edge 窗口验证悬停出 ✕、点击出确认框、确认后卡片 0 项、toast「已从资料库删除专辑」、资料库保持打开。

- 2026-12-22（三行封面移动速度减半）
  - 需求：流动歌曲墙三行封面的移动速度都改成原来的一半。
  - 实现（public/app.js）：renderFlow() 的 speeds 由 [31, 28.5, 30] px/s 改为 [15.5, 14.25, 15] px/s，animation-duration 随之翻倍（三行约 489.3s / 532.2s / 505.6s）；方向、行高、错位、悬停与点击逻辑均未改。
  - 自测：node --check public/app.js 通过；页面刷新后三行动画时长与位移速度均为原值的一半。

- 2026-12-22（回退到 4855ddc；资料库删除专辑，只保留歌曲栏并改为大封面网格）
  - 基线：`git reset --hard 4855ddc`，撤销 74f5bc0（专辑删除功能）和 d502744（资料库流动封面墙）；首页保持 4855ddc 的三行流动歌曲墙。
  - 资料库（public/app.js）：`LIB.cats` 只留 `{k:"songs",t:"歌曲"}`；删除专辑分类与删除专辑相关逻辑；歌曲项补充 `name/sub/art/id` 字段，`libIsList()` 返回 false，复用原专辑栏 `.lgrid/.lcard` 5 列大封面网格；点击歌曲从该首开始播喜欢队列；鼠标/键盘/FSM/提示同步适配。
  - 服务端（server.js）：移除 `nmUnlikeIds()`、`nmRemoveAlbum()` 与 `/json/nm/album/remove` 路由，`/json/nm/library` 数据链路保持不变。
  - 样式与版本（public/style.css、public/index.html）：移除 `.ldel` 样式与 `.lcard .a` 的 `position:relative`，保留原网格/焦点/入场样式；`style.css?v=83 → 84`、`app.js?v=122 → 123`。
  - 自测：`node --check public/app.js` / `server.js` 通过；真实账号 4 首喜欢 → 资料库只有「歌曲」、4 项、5 列大封面全部加载；悬停白环、点击播放《红色高跟鞋》、Esc 回原卡聚焦均正常；右键长按无确认框；`/json/nm/album/remove` 404。
  - 证据：`C:\Users\EDY\AppData\Local\Temp\lib-grid-4songs.png`、`lib-grid-hover.png`。
