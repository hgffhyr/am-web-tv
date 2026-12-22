# module_shell_contract.md

> **文档优先级**：同一行为在不同段落或版本记录里说法冲突时，**以时间最新的那条为准**；历史条目只作沿革，不再代表现状。


## 1. 模块名称 / 分支 / 负责对话
- 模块：外壳层（启动器 AM-TV.exe + 主页窗户口交互 + 本地控制口）
- 分支：feature/shell-kiosk（基线 add3 / main）
- 负责对话：Aerial TV 外壳与桌面往返相关对话

## 2. 职责范围
负责（可改）：
- `tools/launcher.cs`（C# WinForms 启动器，csc 编译成 `AM-TV.exe`）
- `tools/aerial-window.ps1`（窗口收放兜底脚本，全 ASCII）
- `public/home.html` 里与窗口收放、进入提示相关的少量代码（`minimizeToDesktop()`、启动提示）
- `public/phone-looks.html`（手机「外观」页：壁纸选择/上传/长按删除、暗化、屏保设置）
- `server.js` 的 `/json/minimize`、`/json/aerial/show` 两个路由与 `ctlFast()` 辅助函数
- 本文档

只读不可改：
- `public/app.js`、`public/index.html`、`public/style.css`（音乐 app 与门禁，归 app 模块）
- `netease/`、`tools/volume*.ps1`、`tools/wlan-scan.ps1`
- `build/setup.cs`（安装器本体，除非本模块明确要动打包清单）

## 3. 对外暴露

### 3.1 本地控制口（新增，供 server.js 调用）
- 监听：`127.0.0.1:8788`，TCP，一次一个命令，明文 UTF-8
- 命令：`minimize` | `show`
- 回包：`minimized` | `focused` | `nowindow`
- 只有 AM-TV.exe 主实例监听；端口被占时启动器仅记日志，不影响页面
- 连接失败/900ms 无响应，调用方必须回落到 `tools/aerial-window.ps1`

调用示例（Node）：
```js
const ans = await ctlFast("minimize");   // "minimized" | "nowindow" | null(不可用)
```

### 3.2 HTTP 接口（签名不变，返回值多一个字段）
- `POST /json/minimize` → `{ ok: bool, state: "minimized"|"nowindow", via: "launcher"|"ps1" }`
- `POST /json/aerial/show` → `{ ok: bool, state: "focused"|"nowindow", via: "launcher"|"ps1" }`
- `ok=false` 时 `state="nowindow"`，表示没找到 Aerial 窗口

### 3.3 启动器命令行
- `AM-TV.exe`：正常启动（服务在跑且窗口在 → 快路径直接拉前台，<300ms）
- `AM-TV.exe /show`：只拉窗口到前台
- `AM-TV.exe /quit`：退出全部实例（连带 node 服务）

### 3.4 承载方式（2026-12-03 起改为 WebView2，不再用 Edge）
```
AM-TV.exe (WinForms, 无边框全屏窗体, 尺寸 = 主屏)
  └─ WebView2 控件 → http://127.0.0.1:8787/
       browserExecutableFolder = <程序目录>\WebView2Runtime（有则用，无则系统运行时）
       userDataFolder = %LOCALAPPDATA%\AM-TV\wv2-profile
```
不再有 `--kiosk` / `--start-fullscreen` / `WM_SETICON` 这类浏览器侧手段：窗口是自家的，标题栏、图标、全屏都由 WinForms 决定。

自带内核版本：WebView2 Fixed Version Runtime `158.0.4370.45`（x64），由 `tools/fetch-wv2.ps1` 下载并裁剪到 85 文件 / 751.8MB。

### 3.5 启动过渡层与图标
- 编译：`csc /target:winexe /out:build\AM-TV.exe /win32icon:app.ico /resource:build\splash.png,splash.png …`，`splash.png` 以 `splash.png` 为资源名嵌入，运行时用 `Assembly.GetManifestResourceStream("splash.png")` 取
- 图标唯一来源是 `tools/make-icon.ps1`（配色常量 + 拱形贝塞尔），产物 `app.ico` 与 `build/splash.png`；换图标请改脚本重跑，再重编译两个 exe
- 过渡层不抢焦点（`WS_EX_NOACTIVATE|WS_EX_TOOLWINDOW|WS_EX_TOPMOST`），不进任务栏；页面/音乐模块不要自己做启动遮罩
- 例外：应用内进 Apple Music 的启动屏由主页 `#musicBoot` 负责，不是启动器 `SplashForm`；首次进入进度条从 50% 起跑、约 0.36s 后收尾；音乐 iframe 已驻留且已就绪的再次进入从 90% 起跑，主页同时淡入，约 0.28s 后开始淡出（0.3s 后移除）。返回中断由 `musicBootCancel()` 立即摘除
- 进入音乐等待封面（2026-12-22 补）：`home.html` 新增 `musicReady / appReadyWait / appReadyTimer`。首次进入或驻留 iframe 尚未发过 `am-ready` 时，`openMusic()` 只挂启动屏和 `#appHost.waiting`，不提前露出应用；拿到子页 `am-ready`（音乐页已等主页流动墙 primary 封面全部 `load + decode`，见 `module_music_contract.md` §6.43）才置 `musicReady = true`、清定时器并 `appHostShow + musicBootFinish`。等待中 `backHome()` 清 `appReadyWait / appReadyTimer`，`go()` 先检查 `host.waiting`，不会把壳误盖回，也不会把 `musicReady` 误置真；已就绪的驻留 iframe 重进仍走快速路径（`again = true`，不等封面）。消息丢失由 `appReadyTimer` 15s 兜底（原 900ms）
- 回 Windows 桌面：点击「Windows 桌面」磁贴先播 `#winBoot`（Windows 标志 + 进度条）；首次从 50% 起跑、540ms 后调 `/json/minimize`，再次从 90% 起跑、230ms 后调；窗口恢复时由 `focus`/`visibilitychange` 清残留遮罩

## 4. 全局变量
- 端口：`PortApi=3000`、`PortWeb=8787`、控制口 `8788`（均只读约定，改动需同步本文档）
- `aerialHwnd`：启动器内部缓存的主窗口句柄，仅供同进程使用，只读语义
- `TOKEN`/`SF`/`SRC`/`NM_COOKIE`：属于数据层，本模块只读

## 5. 依赖清单
- `module_shell_contract.md`（本文档）
- 依赖 `server.js` 静态路由把 `/` 指向 `public/home.html`（未在本模块内改动）
- 依赖 `am-web-tv/tools/aerial-window.ps1` 作为控制口不可用时的兜底

## 6. 修改范围与风险
改动文件：`tools/launcher.cs`、`public/home.html`（仅两处）、`public/phone-looks.html`（手机外观页）、`server.js`（两处路由 + `ctlFast`）、本文档

风险点：
1. 控制口 8788 被其它程序占用 → 启动器只记 `control port fail`，页面自动回落 ps1（慢约 1s）
2. 窗口不再靠标题识别，`FindAerial()` 直接返回自家 Form 句柄；但仍保留标题 `Aerial 桌面 · Web 复刻`（任务栏显示用）
3. 窗口最小化后可能被 Chromium 置为不可见，`FindAerial()` 因此保留"不可见也算"的兜底，取不可见窗口时需 `RaiseWindow()` 恢复
4. 后台进程 `SetForegroundWindow` 常被系统忽略，`RaiseWindow()` 采用「恢复 → 置顶再取消置顶 → 附加前台线程 → Alt 兜底」四步
5. 内核随包分发：`WebView2Runtime\` 被删或损坏时自动回落系统 WebView2 Runtime；两者都没有才会初始化失败（日志 `webview2 init fail`）。升级内核 = 重跑 `tools/fetch-wv2.ps1`（改脚本里的 `$ver`/`$url`）再 `tools/pack-setup.ps1`
6. 全屏窗口不提供 Esc/F11 退出。默认模式下 **鼠标完全放行**（移动/点击/滚轮/指针可见），**Win 键完全交还系统**，仅 F11 仍锁死；退出入口为 **Alt+F4**（关窗后由心跳/窗口监听收尾）、`/quit`，或先按 **Alt+1** 进调试模式再用开始菜单「退出 Aerial TV」
7. `AerialActive()` 仅用于 F11 键拦截：Aerial 窗口存在 **且 `IsWindowVisible` 为真 且 非 `IsIconic` 且 就是前台窗口**；鼠标和 Win 键不再参与锁定，也不会被 `SetCursorPos` 拽回角落
8. 不安装全局鼠标钩子；`ShowSystemCursor()` 在启动时确保系统指针可见，`StartCursorGuard()`/`InstallMouseHook()` 仅保留历史实现，不再调用
9. 跨应用音频：`openTool()` 识别 `Apple TV` / `/appletv.html` 时对驻留音乐 `#appFrame` 的同源 `<audio id="au">` 调用 `pause()`；不销毁音乐实例，回桌面后可手动继续播放。若 iframe 未加载或跨域访问失败则静默跳过，不影响 Apple TV 打开。
10. 音乐驻留槽自愈：`openMusic()` 不再只看 `appFrame` 有没有 `src`，而是校验当前地址必须是 `/music`；若被 Apple TV/异常页面占住则重新载入 `/music?embed=1`，避免从 TV 回桌面后点音乐又进 TV。
11. 屏保鼠标唤醒：`document` 的 `mousemove` 监听最前面判断 `saverOpen`，真实鼠标移动先 `closeSaver()` + `noteActivity()`，并写 `saverDismissAt` 吞掉唤醒余波，然后 `return`，避免醒来同一帧又把指针吸到磁贴上。键盘唤醒路径不变（`keydown` 里的 `saverOpen` 分支）。

## 7. 版本记录
- 2026-12-06 当前（主屏去掉 Top Shelf 弹出 + 顶部对齐）
  - `public/home.html` 的 `#hero` 改为 `display:none`，删除鼠标 hover / mouseleave / 初始化对 Top Shelf 的显示逻辑；鼠标移到磁贴不再弹图标、标题和「点击打开」，键盘焦点仍可正常切磁贴，但不再显示这块。
  - `#clock` 从 `top:38u + padding:9u 0` 改为 `top:30u + padding:0`，并将 `align-items` 改为 `flex-start`，让时钟、天气、右上状态图标一起顶部对齐；1920×1080 实测 `#clock`/`#time`/`#weather`/`#status` 顶部均为 y=60。
  - 实测：1920×1080 页面 `#hero display=none`；鼠标移到 Apple Music 磁贴后仍为 `none`；截图无红色框内元素。
  - 证据：`test-script/shots/home-topbar-clean.png`；回归脚本 `test-script/home-topbar-check.py`。
- 2026-12-06 当前（手机壁纸全部可删，至少保留一张）
  - 壁纸缩略图不再区分内置/上传：Aerial 1~4、默认航拍、我的壁纸都可长按或点左上角 ✕ 打开「删除壁纸 / 取消」操作表。
  - 上传图仍走物理删除；内置图写入 `data/hidden-walls.json` 隐藏清单，刷新后不再出现在壁纸目录，重装应用前不会自己回来。
  - `POST /r/<token>/api/wall/delete` 在目录只剩 1 张时返回 400 `至少保留一张壁纸`；手机页 `openWallSheet()`、`deleteWall()` 也先拦截并 toast，长按最后一张不弹操作表。
  - 删除当前壁纸后接上目录里第一张；只剩一张时保持选中，不再退纯色（至少保留一张）。
  - 实测（无头 Edge 9342，390×844，触摸模拟，隔离 8792）：5 张内置壁纸连续长按删除到 1 张，每轮操作表松手保持；最后一张长按/✕ 只 toast「至少保留一张壁纸」；直接打删除 API 返回 400；截图 `phone-all-longpress.png`、`phone-all-one-left.png`；脚本 `test-script/phone-wall-all-delete-check.py`。
  - 安装版 8787 已同步并重启服务；页面有 5 张内置壁纸、5 个删除按钮，长按操作表可开可取消，未删除用户壁纸。
- 2026-12-06 当前（手机壁纸长按删除）
  - `public/phone-looks.html` 壁纸缩略图支持 520ms 长按：自己的上传图弹出底部操作表「删除壁纸 / 取消」；内置 Aerial 1/2 与默认航拍提示「系统自带壁纸不能删除」。
  - 原有左上角 ✕ 保留，点击也打开同一操作表；删除继续走已有的 `POST /r/<token>/api/wall/delete`，删当前壁纸后服务端回落默认航拍。
  - 长按用 `pointerdown/pointermove/pointercancel`，移动超过 9px 取消；长按后抑制一次 click，避免顺带切换壁纸；图片禁用系统长按菜单与文本选择。
  - 操作表遮罩用 `pointerdown` 关闭（不用 click），避免长按松手产生的合成 click 把刚弹出的操作表立刻关掉；无原生 `confirm()`。
  - 实测（无头 Edge 9342，390×844，触摸模拟）：长按 1.4s 操作表保持；✕ 打开操作表、取消可关；删除后 `walls` 7→6、当前壁纸回落 `/wall.png`；内置图长按只提示不弹删除。
  - 安装版 8787 页面已同步；实机触摸模拟长按「我的壁纸 1」操作表保持，取消可关，未删除用户壁纸。
  - 证据：`test-script/shots/phone-wall-longpress.png`、`phone-wall-deleted.png`；回归脚本 `test-script/phone-wall-delete-check.py`。
- 2026-12-06 当前（Aerial 屏保鼠标唤醒）
  - 症状：屏保/休眠壁纸铺满时，移动鼠标只让指针在壁纸上走，屏保不退出。
  - `public/home.html` 的 `document mousemove` 最前面加 `saverOpen` 分支：真实鼠标移动立即 `closeSaver()`、`noteActivity()`、记录 `saverDismissAt`，并 `return` 消费这一下；键盘唤醒路径保持原样。
  - 实测 1920×1080：`openSaver()` 后 `#saver.open`、display block、壁纸 `sPhoto.show`；派发 `mouseMoved(960,540)` 后 class 空、display none。
  - 证据：`test-script/shots/saver-mouse-wake-before.png`、`saver-mouse-wake-after.png`；脚本 `test-script/saver-mouse-wake-check.py`。
- 2026-12-06 当前（启动进度对齐 TV / TV 返回不闪音乐）
  - `#musicBoot` 首次 `.first` 从 50% 起跑（`mbFillFirst .62s`），再次 `.again` 从 90% 起跑（`mbFillAgain .34s`）；不再固定等 2.2s。首次首帧就绪后最多 0.36s 开始收尾，再次进入 0.28s 开始收尾，收尾 0.3s 后移除；`#musicBoot` 启动时直接盖满，不再从桌面透明度慢慢变黑。
  - `#winBoot` 首次 `.first` 50%、540ms 后收窗；再次 `.again` 90%、230ms 后收窗；`prefers-reduced-motion` 下 300ms。
  - `openTool()` 打开 Apple TV 等工具页时把 `#appFrame` 设 `visibility:hidden`，`backHome()` 从工具页退出时再兜一次；`openMusic()` 恢复。修掉工具页先拆、音乐 iframe 后藏导致 TV 回桌面闪一帧音乐主页。
  - 实测（9333 无头 Edge）：音乐首次 30ms 宽 50%、580ms 已 `out`；再进 40ms 宽 92.5%、140ms 未 `out`、280ms 起淡出；Windows 首次 90ms 宽 59.6%、再次 90ms 宽 97.9%，mock `/json/minimize` 分别调用 1/2 次；TV 打开与返回 260ms 时 `#appFrame` 均为 `hidden`，再开音乐恢复 `visible`，无页面异常。
  - 证据：`test-script/shots/rhythm-music-first-50.png`、`rhythm-music-again-90.png`、`rhythm-win-first-50.png`、`rhythm-tv-return-260.png`。
- 2026-12-06 当前（每次进 Apple Music 启动动画 + 回 Windows 启动动画）
  - `#musicBoot` 新增 `.mbBar` 进度条（140u × 2u，白色渐变），`.mbBar i` 只在 `#musicBoot.on` 下启动 `mbFill 2s`；图标/字标/进度条依次入场。
  - 删除 `musicBooted` 一次性闸门，改用 `musicBootSeq` token；`musicBootStart()` 每次重置并重播，`musicBootFinish(token)` 只在 token 匹配时计时，旧定时器不会误摘新启动屏。
  - `openMusic()` 首次进入仍等 `/music` 的 `am-ready`（失败兜底 900ms），但启动屏至少完整走 2200ms 再淡出；iframe 已驻留时也走完整 2200ms，不再只补 120ms。
  - 新增 `#winBoot` 回 Windows 启动屏：四格 Windows 标志 + "Windows" 字标 + 2s 进度条；`minimizeToDesktop()` 先播 2200ms 再 `POST /json/minimize`，恢复焦点/可见时清掉残留遮罩；`prefers-reduced-motion` 下缩短为 500ms。
  - 实测（WebView2 实机，1920×1080）：音乐启动屏 0.1s `on`、进度 2→38→...→280px（2.0s 满），2.2s 加 `out`，约 2.68s 移除；`backHome()` 后再进 0.15s 重新 `on`、进度 15px，确认每次重播。Windows 遮罩在 mock `/json/minimize` 下 0.2s `on`、2.75s 隐藏且只调用一次，未实际收窗。
  - 证据：`test-script/shots/music-boot-reenter.png`、`win-boot-progress.png`；回归脚本 `test-script/boot-animation-check.py`。
- 2026-12-06 当前（手机设置外观面板加返回键）
  - `public/home.html` 的 `#phone .qpanel` 右上角新增 `.qBack`：30u 半透明圆形按钮 + 左 chevron，`right/top:16u`；hover 提亮并 `scale(1.06)`，active `.94`，键盘 focus 保留青色环。
  - 点击 `.qBack` 走 `closePhone()`，与返回键效果一致；底部提示改为「点右上角返回 · 返回键关闭」。
  - 实测（WebView2 实机 1920×1080）：按钮盒 `60×60`、圆角 50%、位置 `[1526,330]`，在面板右上角；鼠标点击后 `#phone` class 由 `open` 变空，面板关闭。
  - 证据：`test-script/shots/phone-back-clean.png`
- 2026-12-06 当前（Aerial 启动预取网络/蓝牙状态）
  - `public/home.html` 启动时并行预取 `/json/net/status`、`/json/net/scan?cached=1`、`/json/bt/devices`，写入 `sessionStorage['amNetStatus'/'amNetNets'/'amBtDevices']`（120s；`amNetStatus` 同时含 `wifi` / `ethernet`，供“Wi-Fi/有线”总状态首帧判断）；`?cached=1` 只读系统缓存，不触发强制扫描，不拖慢桌面首帧。
  - `public/views/network.js` 挂载时先读三份缓存：`WIFI.status` / `WIFI.nets` / `BT.devices` 第一帧就有数据；`items()` 继续把已连接 Wi-Fi 或蓝牙设备 `.card.pin` 置顶，其他设备排后面；`loadStatus` / `loadScan` / `loadBt` 返回后再刷新并回写缓存。
  - 实测（WebView2 实机）：Aerial 加载 2s 后三份缓存已写入；打开网络面板首帧 20+ 张网络卡片，不再先空列表；模拟已连接 `1010` 时首帧即 `已连接到 1010`、第一张 `.card.pin` 绿色「已连接」、`position:sticky`，其余网络在下。
  - 证据：`test-script/shots/net-boot-early.png`、`net-pin-connected.png`
- 2026-12-06 当前（首次进 Apple Music 启动动画）
  - `public/home.html` 新增 `#musicBoot` 启动屏：深色底 + 红色渐变 Apple Music 图标 + 字标；图标 `.86→1`、字标延迟上浮，首帧就绪后整体 420ms 淡出。
  - `openMusic()` 首次进入时先 `musicBootStart()`，等 `/music` 的 `am-ready`（失败兜底 900ms）后 `appHostShow(host, true)`；壳在启动屏后面 200ms 淡入，避免双层淡出叠出中间发黑。
  - `musicBooted` 只在本页生命周期记一次：回桌面再进不重播；启动屏被返回中断时 `musicBootCancel()` 立即摘掉，不挡桌面。
  - 实测（WebView2 实机，1920×1080）：0.4s `#musicBoot.on`、`#appHost.on.waiting`；1.4s 启动屏已移除、音乐主页 31 张卡片；回桌面再进 `#musicBoot` 为空、`#appHost.on.entering`，不重播。
  - 证据：`test-script/shots/shell-music-boot-in.png`、`shell-music-boot-after.png`、`shell-music-boot-reenter.png`
- 2026-12-06 当前（桌面磁贴点击与悬停音效）
  - `#hSub` 文案由「按下 Enter 打开」改为「点击打开」
  - 鼠标进入磁贴时调用 `sndMove()`；按磁贴名去重，同一块磁贴内移动不重复响，离开磁贴再进入会重新响
  - 悬停发声不再依赖焦点变化：初始已聚焦的 Apple Music 也能在鼠标移入时响
  - `warmAudio()` 不再主动 `suspend()`，避免 mousemove（非用户手势）无法 `resume()` 导致页面刚加载第一次悬停没声
  - 点击 `.tile` 继续 `setFocus(i,true)` 后 `openApp(tile.dataset.name)`；文件夹磁贴走 `openFolder(folderObj())`
  - 实测：三磁贴桌面 `#hSub=点击打开`；`actx=running`，移入 Apple Music 创建 1 个振荡器，同块内移动仍为 1；移到 Apple TV 增至 2 且焦点切换；离开后重进 Apple Music 增至 3；点击 Apple Music 后 `#appHost.on`、`iframe=/music?embed=1`
  - 证据：`test-script/shots/tile-hover-final.png`、`tile-click-open-final.png`
- 2026-12-06（个性化直出二维码 / 手机只留外观）
  - 控制中心「个性化」不再打开 `#pers` 设置列表，点击直接 `openPhone()` 出二维码
  - `#pers` 列表删除壁纸、按键音效、屏幕保护、屏保内容四行；保留代码只为兼容旧状态机，实际不再展示
  - `DEFAULTS.keyVol` 改为 200，`blip()` 按 0–200 计算增益；旧默认 75 自动迁移到 200，`applySettings()` 钉死 200
  - `DEFAULTS.saverSec` 改为 120（2 分钟），`pickSettings` 允许 120；旧默认 60 自动迁移到 120
  - 手机入口 `PHONE_PREFIX` 改指向 `public/phone-looks.html`，只保留「外观」：壁纸、暗化、漂移、屏保内容与时长；`public/arrange.html` 删除
  - 删除手机端 `POST /r/<token>/api/layout`；`/json/layout` 仅保留给电视端长按移动
  - 桌面删除「网络」磁贴，`apps` 只剩 Apple Music / Apple TV / Windows 桌面；网络/蓝牙功能保留在控制中心
  - `/arrange` 仍 302 到手机入口；`/arrange.html` 404
  - 截图：`test-script/shots/phone-looks-390.png`
- 2026-12-06 当前（控制中心）
  - 控制中心删除顶部 wifi/电池状态图标，圆钮改为「网络」「蓝牙」两个；设置入口不再存在
  - 点击网络/蓝牙不再开全屏视图：`#view` 加 `ccMode`，面板矩形动态对齐 `#cc`，只占右上角那块玻璃
  - 网络视图新增 `ccBack` 返回箭头与 `V.openSection('wifi'|'bt')`；Esc 回控制中心，点面板外空白只关详情
  - `body.ccOn` 隐藏桌面右上角常驻状态图标，避免从面板右侧漏出一截
  - 蓝牙列表过滤 HID 遥控器；`/^connected\b/i` 修正 disconnected 误判
  - 彻底删除遗留「影视」App：`public/netflix.html`、`video.js`、`public/video-img/` 全部移除，`server.js` 不再挂载影视路由；`tools/*installer*.ps1` 打包清单同步移除 `video.js`
  - 彻底删除手机遥控器控制台：`public/remote.html`、`public/remote-control.html` 删除；`/json/remote/keys`、`/json/remote/devices` 及文件存储/蓝牙 HID 探测代码移除
  - `PHONE_PREFIX` 改指向轻量整理页 `public/arrange.html`；`/arrange` 仍 302 到手机入口，扫码后只做排序/改名/隐藏，不再加载遥控器
  - Aerial 桌面磁贴维持 Apple Music / Apple TV / 网络 / Windows 桌面四项；本地 8787 实测 `/remote.html`、`/netflix.html`、`/json/remote/keys` 均 404
- 2026-12-06 01:05
  - Aerial 桌面 `apps` 删除「影视」「遥控器」：剩 Apple Music / Apple TV / 网络 / Windows 桌面，`public/apps.json` 同步
  - 控制中心删除「设置」圆钮，遥控器视图从 `views/index.json` 移除并删除 `views/remote.js/css`；`/remote-control.html` 只回主页
  - `home.html` 的 `open=remote` 兼容入口不再兜底打开不存在的视图
- 2026-12-05 22:40
  - 恢复 Win 键：`InstallKeyHook()` 只拦截 `F11（0x7A）`，移除 `0x5B/0x5C` 的 Win 键吞键；Win 键交还系统，开始菜单正常打开
  - `AerialActive()` 继续用于 F11 前台判断；`Alt+1` 调试模式提示同步改为「鼠标与 F11 可用」
  - `build\AM-TV.exe` 重新编译并覆盖根目录；安装包随包更新
- 2026-12-05 21:50
  - 取消原生启动器鼠标锁定：移除 `InstallMouseHook()`、启动时 `HideSystemCursor()`/`StartCursorGuard()` 调用；`ShowSystemCursor()` 启动时确保指针可见，`RaiseWindow()` 不再把光标压回右下角
  - 仅保留 Win/F11 键拦截；`Alt+1` 调试模式仍可切换 Win 键放行，但不再改变鼠标可见性
  - 音乐页取消父壳 `openMusic()`/`openTool()` 的 `nocursor`，`app.js` 不再在 `embed=1`/播放页主动隐藏指针；恢复鼠标滚轮滚动音乐主页货架
  - 实测：Aerial 前台时 `SetCursorPos(900,500)` 后 `GetCursorInfo` 为 `visible=True`、位置不再被拽回；音乐页 `cursor=auto`，滚轮 600px 后 `#inner` 平移 -600
- 2026-12-05 21:16
  - 修复「从 Apple TV 回桌面后点音乐，进入的还是 TV」：`openMusic()` 校验 `#appFrame` 当前 `src` 必须命中 `/music`；被其它页面占住时重置为 `/music?embed=1` 并走首帧等待，不再直接 `appHostShow()`
  - 实测：强制把 `appFrame` 指向 `/appletv.html` 后调用 `openMusic()`，地址恢复 `/music`；正常 TV→桌面→音乐链路也回到 `/music`，`toolFrame` 已移除
- 2026-12-05 21:03
  - 进入 Apple TV 自动暂停驻留音乐：`openTool()` 命中 `Apple TV` / `/appletv.html` 时，直接暂停 `#appFrame` 内同源 `<audio id="au">`；不销毁音乐 iframe，回桌面后可继续手动播放
  - 与音乐模块的边界：不改 `public/app.js`，只由外壳读取同源音频元素；跨域/未加载时静默跳过
  - 实测：直播 WebView2 中音乐 `paused=false` → `openApp('Apple TV')` 后 `paused=true`，`toolFrame=/appletv.html`
- 2026-12-04 00:56
  - 系统光标从启动第一帧起就隐藏：`ShowCursor(false)` + `GetCursorInfo` 判断（只在真的可见时递减计数，避免计数越拉越深），`Main()` 在 `ShowSplash()` **之前**调用，过渡层出现时指针已经没了
  - 400ms 兜底线程 `StartCursorGuard()`：窗口显示 / WebView2 初始化偶尔会把光标重新画出来，探到就按回去（只读 `GetCursorInfo`，开销可忽略）
  - `Alt+1` 调试模式：切到调试立刻 `ShowSystemCursor()` 放出鼠标；关掉调试再隐藏并压回角落
  - 实测（重启后依次探测）：t=1.2s / 2.7s / 5.7s `showing=False`；按 Alt+1 → `showing=True`；再按 → `showing=False`。exe 94,208 字节
- 2026-12-04 00:55
  - 双击进应用即收鼠标：`openMusic()` / `openTool()` 给 `document.body` 加 `nocursor`，`backHome()` 摘掉；`home.html` 内联样式加 `body.nocursor, body.nocursor *{cursor:none!important}`
  - 覆盖范围：Aerial 桌面（auto）→ 双击进音乐/影视/设置（none，父页与 iframe 内都是）→ 返回桌面恢复 auto
  - 音乐 iframe 内由 `app.js` 的 `embed=1` 分支从 boot 起常驻隐藏，见 `module_music_contract.md` 2026-12-04 00:55
- 2026-12-04 00:15
  - 启动参数补性能项：`--disable-features=...CalculateNativeWinOcclusion`（窗口被判遮挡时不再降频）、`--disable-backgrounding-occluded-windows`、`--enable-gpu-rasterization --ignore-gpu-blocklist --enable-zero-copy`
  - 实测（CDP 9222，180Hz）：`/music` 网格连续上下 20 次、播放页展开态、Aerial 主页三段 rAF 均 p50 5.6ms / p95 5.7ms / >33ms 帧 0 / longtask 0，页面侧无可复现掉帧
  - 页面侧减负：`public/app.js` 全部 13 处 `<img>` 加 `decoding="async"`，图片解码不再阻塞主线程（图仍走 `/img` 代理，原图 800~1024 显示 402）
  - 编译命令不变，仅 `tools/launcher.cs` 的参数串变化；exe 93,184 字节
- 2026-12-03 23:57
  - **不再使用系统 Edge**。启动器从「起一个 msedge 进程 + 抢它的窗口」改成「自己开一个 WinForms 窗体，里面放 WebView2 控件」，页面仍在 8787，进程模型变成单 AM-TV.exe + WebView2 子进程
  - 因为窗口是我们自己的：`--start-fullscreen` 的「按 Esc 退出全屏」气泡不存在、Edge 首启引导/Copilot/推荐不存在、任务栏图标天然正确。随之删除 `ApplyAerialIcon`、`StartIconKeeper`、`HideEdgeBubbles`、`MakeBorderless`、`StartWindowWatcher`、Edge 启动参数整段
  - 浏览器快捷键改由内核设置关闭：`Settings.AreBrowserAcceleratorKeysEnabled=false`（F11/Ctrl+Tab/Ctrl+P 全不响应）、`AreDefaultContextMenusEnabled=false`、`IsStatusBarEnabled=false`、`IsZoomControlEnabled=false`、`IsSwipeNavigationEnabled=false`、`IsPasswordAutosaveEnabled=false`、`IsGeneralAutofillEnabled=false`、`IsPinchZoomEnabled=false`；`NewWindowRequested` 一律 `Handled=true` 防弹新窗
  - 音频：`--autoplay-policy=no-user-gesture-required` 仍通过 `CoreWebView2EnvironmentOptions.AdditionalBrowserArguments` 传入，实测 `new Audio().play()` 直接 resolve，AudioContext 初始就是 `running`
  - 内核：`build\WebView2Runtime\`（微软 Fixed Version Runtime 158.0.4370.45 x64），存在就用它（`CoreWebView2Environment.CreateAsync(browserExecutableFolder, ...)`），不存在回落系统 WebView2 Runtime，日志写 `webview2 runtime: <路径>` 或 `system`
  - 运行时获取：`tools/fetch-wv2.ps1`（下载官方 cab → expand → 裁剪：locales 只留 zh-CN/en-US、删 copilotapp/mscopilot/onnxruntime/oneauth/mip_core_gn/dual_engine_adapter/mspdf/msedge_proxy），945.5MB/258 文件 → **751.8MB/85 文件**
  - 打包：`tools/pack-setup.ps1` 现在负责同步 exe/图标/三个 WebView2 dll/脚本/契约 + 裁剪同步运行时 + 生成 payload；本轮 payload 411.8MB（3068 文件），安装包 **411.8MB**，安装后约 870MB，静默安装实测 14.6s
  - 新增依赖 dll（必须与 exe 同目录）：`Microsoft.Web.WebView2.Core.dll`、`Microsoft.Web.WebView2.WinForms.dll`、`WebView2Loader.dll`（来自 nuget `Microsoft.Web.WebView2 1.0.2903.40` 的 `lib/net462` 与 `runtimes/win-x64/native`）
  - 编译命令变更：新增 `/r:build\lib\Microsoft.Web.WebView2.Core.dll /r:build\lib\Microsoft.Web.WebView2.WinForms.dll /r:System.Core.dll`
  - 关窗即收摊改由 `Form.FormClosed` 触发（原来靠轮询 hwnd）；控制口 `minimize/show/quit` 对自有窗体仍然有效
  - 自测（CDP 9222）：页面 1.6s 内 `page loaded ok=True`；焦点状态机 Apple Music→影视→网络，Enter 能进应用；音乐页真实数据渲染；WM_CLOSE 后 AM-TV=0 / webview2=0 / 8787 与 3000 全部关闭
  - 已知回落风险：`/show` 参数不再有意义（进程内无第二个窗口可拉）；若 8788 控制口不可用，页面「Windows 桌面」回落用的 `aerial-window.ps1` 找的是 Edge 窗口，会返回 nowindow —— 控制口与页面同进程，实际同生共死
- 2026-12-03 23:42
  - 新增启动过渡层 `SplashForm`：Windows 桌面 → Aerial 全屏之间盖一层无边框置顶全屏窗口，深色底 `#0B1520` + 居中标志图（屏高 24%，上限 120px 起）
  - 显示时机：`Main()` 里快路径之后、建 Job 之前 `ShowSplash()`，Edge 还在启动就已经铺满屏，不再让人对着桌面等；撤出时机 `StartSplashWatcher()` 后台线程——`FindAerial()` 找到可见非最小化窗口后再保证总显示时长 ≥1.5s，再等 300ms 首帧，`RaiseWindow()` 后 15ms×0.09 淡出销毁；20s 兜底强制撤
  - Splash 不能做渐入：`Show()` 时 `Application.Run()` 还没开始，`Timer` 不 tick，`Opacity=0` 会停在全透明（已实测踩到），因此直接 `Opacity=1` 显示
  - 标志图重绘为矢量：`tools/make-icon.ps1` 用 GDI+ 读原图配色（`#34C1AE → #556AE6` 对角渐变 + 白色圆头拱），1024 主图 → `build/splash.png`（512 透明）+ `app.ico`（16/24/32/48/64/128/256，PNG 压缩条目）；要改图标只改这个脚本重跑，不要手改 ico
  - `app.ico` 换新（28.4KB，7 档尺寸），`AM-TV.exe` 与安装器均用 `/win32icon:app.ico` 重编译；`ApplyAerialIcon()` 的 ICON_BIG 从 32×32 改为 64×64（高 DPI 任务栏和 Alt+Tab 不再糊）
  - `StartIconKeeper()` 末尾追加低频兜底：前 5 分钟每 15s 补一次 `ApplyAerialIcon`，防 Edge 周期性把任务栏图标刷回自己的 e
  - 修复回归：`HideEdgeBubbles()` 会把主窗口的 160×28 隐藏壳子（位于 `-32000,-32000`、标题还没设）误判成气泡 → 最小化 + 挪走，导致启动后黑屏/任务栏只剩按钮。新增两条排除：窗口已在屏外（`Left<-1000 || Top<-1000`）不动；宽度 <380 不算气泡（实测气泡 468 宽）
  - 编译命令同步加上资源：`/resource:build\splash.png,splash.png`
  - 实测：启动 600ms 抓到全屏过渡图（`build/sp1.png`），4s 后 Aerial 首页正常（`build/sp3.png`），任务栏按钮为新的青蓝拱形图标（`build/out-taskbar.png`）
- 2026-12-03 23:07
  - 按键音整体提升 2.5 倍：满档增益 `.05 → .125`，即新的 50% 听着等于旧的 125%；各档实测 `25%→0.03125 / 50%→0.0625 / 75%→0.09375 / 100%→0.125`
  - 修「刚进 Aerial 顶部还有 Edge 自带提示」：原 `HideEdgeBubbles()` 只认 `Chrome_WidgetWin_1`、尺寸 ≤900×160、只扫 5 秒；实测 Chromium 会把 468×57 的「按 Esc 退出全屏」气泡在 3–4 秒时**反复 ShowWindow 弹回来**，5 秒后就没人管了
  - 现在：class 前缀 `Chrome_WidgetWin` 都算、尺寸放宽到 1200×240、排除主窗口、`ShowWindow(h,0)` 之后再 `SetWindowPos` 挪到 `-12000,-12000`，扫描时长拉到 18 秒（前 6 秒 150ms 一轮 + 后 12 秒 400ms 一轮）
  - 实测：启动后 3/6/10/14/18 秒各枚举一次，可见的 msedge 小窗口恒为 0；日志记录气泡被反复抓住 5 次后不再出现
  - 注意：气泡是 Chromium 的 Aura toast，属于独立 HWND，不是页面元素，页面 CSS 无法处理；也不要指望 `--disable-features=FullscreenToast`（试过无效）
- 2026-12-03 23:02
  - 个性化面板新增「按键音效」行，档位 0/25/50/75/100，0 显示为「关闭」；默认 `keyVol: 75`
  - `blip()` 的增益由固定 `.05` 改为 `.05 × keyVol/100`，`keyVol<=0` 或 `sound=false` 直接不发声；按 ←/→ 切换档位时当场响一声做试听
  - `server.js` 的 `DEFAULTS` 补 `keyVol: 75`，`pickSettings()` 补白名单 `keyVol = clampI(0..100)`，否则页面回写设置时该字段会被过滤掉、刷新后被服务端旧值覆盖
  - 新增设置字段属对外约定：`SETTINGS.keyVol` 数值 0–100，其他模块要读按键音音量请用这个字段，不要另起名字
  - 自测（headless Edge + CDP）：行序 `wall,keyVol,saverSec,saverSource,phone`；显示 `75% / 25% / 关闭` 正确；增益换算 `[0, .013, .025, .038, .05]`；截图 `build/pers-keyvol.png`
- 2026-12-03 22:58
  - 锁定条件收紧为 `AerialActive()`：窗口可见 + 未最小化 + 当前前台，三者同时满足才吞鼠标/按键
  - 修复「回到 Windows 桌面后鼠标仍被锁」：原判定只看前台窗口标题，窗口被隐藏/最小化时仍命中；现在 `IsWindowVisible`/`IsIconic` 双重校验，桌面上一律放行
  - `minimize` 控制命令执行后顺手把光标放回屏幕中心（`Bounds.Width/2, Height/2`），避免用户回到桌面看不见光标
  - 实测：Aerial 前台→光标锁 `1919,1079`；最小化→光标回 `960,540`、模拟移动正常、按 Win 键弹出搜索面板
- 2026-12-03 22:53
  - 静默光标位置从左上角改为主屏右下角：新增 `homeX/homeY`（`Screen.PrimaryScreen.Bounds.Right-1/Bottom-1`，`Main` 里 `UpdateHome()` 初始化，默认 1919×1079）
  - 三处回位点统一改用 `(homeX,homeY)`：`RaiseWindow()` 末尾、`ToggleDebug()` 关闭分支、鼠标钩子的移动回拉
  - 实测：默认模式把光标放到 900,500 再模拟右移 120/下移 90 → 光标回到 `1919,1079`
- 2026-12-03 22:48
  - 新增鼠标锁定：`InstallMouseHook()`（`WH_MOUSE_LL`，id 14），默认模式下 Aerial 前台时吞掉移动/点击/滚轮；因 LL 钩子拦不住光标本身，移动事件额外 `SetCursorPos(0,0)` 把光标压到左上角
  - Win 键 / F11 的拦截条件加上 `!debugMode`，默认仍锁死
  - 新增 `Alt+1` 调试模式切换（全局生效，无需窗口焦点判断）：开启后放行鼠标与 Win 键，关闭时把光标复位到 `(0,0)`；状态写入日志 `debug mode ON/OFF`
  - 切换时右下角弹 1.4s 无焦点小提示（`ToastForm`，`WS_EX_NOACTIVATE|WS_EX_TOOLWINDOW`，不进任务栏、不抢焦点、不在顶部），文案「调试模式已开 · 鼠标与 Win 键可用」/「调试模式已关 · 鼠标与 Win 键已锁定」
  - `RaiseWindow()` 末尾在非调试模式补一次 `SetCursorPos(0,0)`
  - 实测：默认模式模拟右移 200px → 光标停在 `0,0`；Alt+1 后同样操作 → 光标正常移动；默认模式按 Win 键前台不变（被吞），调试模式按 Win 键弹出搜索面板
  - 对外行为变化：默认模式下任务栏右键菜单也点不到（钩子是全局的，只看前台窗口），退出请用 Alt+F4
- 2026-12-03 22:43
  - 新增「页面心跳看门狗」：页面每 1s `fetch('/json/ping')`，同时开一条 `/json/alive` SSE 长连接（每 15s 发 `: p\n\n` 保活）
  - 服务端判定：至少被 ping 过一次 且 无存活 SSE 连接 且 距上次 ping > 3s → 视为页面已消失，`ctlFast("quit")` 让启动器收尾后 `process.exit(0)`
  - 为什么需要 SSE：窗口最小化/后台时 Chromium 会节流 `setInterval`，单靠 1s 轮询会在「点 Windows 桌面」时被误判；SSE 连接在最小化时保持，故不会误杀（实测最小化 12s 后端存活）
  - 启动器控制口新增 `quit` 命令：回包 `quitting` → 延迟 250ms → `QuitAll()` + `Environment.Exit(0)`；该分支在所有窗口判定之外，因为关窗后 `FindAerial()` 返回 0
  - 与 `StartWindowWatcher()` 并存：watcher 是窗口级兜底（hwnd 消失），心跳是页面级兜底（页面 JS 死掉但 hwnd 残留，即 Chromium 保留隐藏窗口导致 watcher 认不出已关闭的情况）
  - 对外新增接口：`GET /json/ping` → `{"ok":true}`；`GET /json/alive` → `text/event-stream`；`8788` 控制口新增命令 `quit`
  - 实测：任务栏「关闭窗口」后 2s 内 AM-TV=0 / node=0 / 8787 不通，日志 `aerial window closed -> stop services and exit` + `quit requested`
  - 安装包重打：`Aerial TV 安装包.exe` 52,086,272 bytes（22:42），含心跳改动
- 2026-12-03 22:31
  - 新增 `StartWindowWatcher()`：Aerial 窗口被关闭（任务栏「关闭窗口」/Alt+F4）后连续 3 次（约 2.4s）找不到窗口即整进程退出
  - 退出时 Job 关闭，`KILL_ON_JOB_CLOSE` 连带停掉 node（8787 静态服务 + 3000 网易云 API），实测关窗后 3s 内两个端口都不再监听
  - 启动后先等 6 秒再开始判定，避免启动期窗口未出现被误判
  - 注意：关窗只杀本进程树的 msedge（`--user-data-dir=…\AM-TV\edge-profile`），用户日常 Edge 不受影响
- 2026-12-03 22:25
  - 顶部不再出现任何操作提示：`home.html` 的 `#hint` 从顶部居中移到右下角（900ms、12u、62% 白），音乐页 `#toast` 同理
  - 新增错误态：文案命中 `失败|错误|没接入|不可用|不支持|没有` 时切 `.err`，改到底部居中、2500ms
  - `showHint()` 新增 `HINT_SILENT` 静默名单，教程式文案（打开「xx」、返回键回桌面、已放下「xx」、已取消、已切换到「xx」等）直接不弹
  - 去掉音乐页右下角常驻的「方向键移动 · ← 进导航 · Enter 打开 · Esc 返回 / build v39 / js v38」
  - 说明：`#hint` 与 `#toast` 是对外可见的行为约定，其他模块新增提示时请沿用 `showHint(text)` / `toast(msg)`，不要自建顶部浮层
- 2026-12-03 21:35
  - 启动参数回到 `--start-fullscreen`（恢复无边框全屏，同时保留可改的任务栏图标）
  - 新增 Edge 全屏提示浮层的系统层隐藏（`HideEdgeBubbles()`，启动后 5 秒内每 180ms 扫一次）
  - 新增常驻控制口 `127.0.0.1:8788`，`/json/minimize` 与 `/json/aerial/show` 优先走它（实测 12–68ms，原 ps1 方案约 250ms+），失败回落 ps1
  - 新增 `RaiseWindow()` 前台抢占，修复"点了图标窗口恢复了但被别的窗口压着"
  - `FindAerial()` 改为局部变量 + 不可见窗口兜底，修复线程竞争导致 `nowindow`、以及最小化后认不出窗口
  - `public/home.html`：去掉「回到 Windows 桌面…」toast；去掉进桌面时的「方向键移动焦点…」提示条
  - 安装包重打：2972 文件 / 118.1 MB，`Aerial TV 安装包.exe` 52.0 MB

- 2026-12-04 17:20
  - **主页按 tvOS 主屏语义改写**（`public/home.html`）：
    1. 新增 Top Shelf（`#hero`）：画面左上方显示当前聚焦 App 的大图标 + 46dp 名称 + 「点击打开」（早期为「按下 Enter 打开」，2026-12-06 改）。焦点变化时先淡出 120ms 换内容再淡入，整块用 `--dur-page .34s`；进网格模式、打开应用、打开任何面板（cc/pers/menu/folder/icons/phone/saver/view）时整块让位（`#tv.heroOff`）。tvOS 主屏图标上方那块"当前内容"就是它。
    2. 焦点视差：`.tile .art` / `.tile .ico` 按焦点移动方向做反向微位移（`--px/--py`，最多 5dp / 4dp），外框不动；外框仍是 scale 1.16 + 上浮 + 深投影（tvOS 的磁贴厚度感）。
    3. 动画令牌统一到文档：`--dur-focus .28s` / `--ease-focus cubic-bezier(.32,.72,0,1)` / `--dur-page .34s`，与音乐模块同一套曲线，禁止再写零散时长。
    4. 尊重系统「减弱动态效果」：`prefers-reduced-motion: reduce` 下关闭缩放与位移，只保留焦点样式（tvOS 同一行为）。
  - `openMusic()` / `backHome()` 里补 `syncHeroVis()`：应用盖上来或退回桌面时 Top Shelf 立刻让位/复位，不等下一次焦点移动。
  - 新增回归脚本 `test-script/e2e_cdp.py`（CDP）：按 `module_music_contract.md` 与本文档记录过的 bug 逐条断言，输出 `test-script/shots/*.png`。实测 24/24 通过、无页面异常。
  - 注意：桌面「打开 App」挂在 **keyup** 上（按住 600ms 是长按菜单），自动化测试必须补发 keyup，只发 keydown 会得到"按 Enter 没反应"的假失败。

- 2026-12-04 18:05
  - 契约用例（`test-script/e2e_contracts.py`）覆盖：`/json/ping`、`/json/alive`（SSE）、`/json/minimize`、`/json/aerial/show` 的三字段返回、进应用/回桌面 nocursor、F11 拦截——全过
  - 8788 控制口、启动过渡层、鼠标钩子、`Alt+1`、任务栏图标、WebView2 内核回落需要 `AM-TV.exe`，云主机无法覆盖，见 `test-script/COVERAGE.md` 的"未覆盖"清单

## 7. 主页交互（2026-12-04 晚）
- **单行主屏**：`EFFECTIVE_COLS` 在 `build()` 里按可见 App 数自适应（上限 9），全部 App 摆同一排，不再往 `#grid` 折行；`SETTINGS.cols/rows` 仍钉死为 5/1，只作磁贴尺寸基准。
- **长按编辑态**：长按（600ms）或右键 → `setEditing(true)`，`#tv` 加 `.editing`，所有磁贴 `tvJiggle` 抖动（每块 `--jd` 错相位），同时弹原有长按菜单；关菜单/放下/取消/回桌面都 `setEditing(false)`。
- **进入 App 推入**（2026-12-05 重做节奏）：`tvPushTile(el, done)` 给磁贴加 `.pushing` —— `tvPush` **460ms**、`cubic-bezier(.34,.8,.28,1)`，缩放 1.16→**5.6**（原来 7 太大像闪光），opacity 前 62% 保持 1、后段才淡出，brightness 只到 1.1（原来 1.5 会发白）。240ms 时就把应用挂上（`openMusic/openTool`），后半程应用在磁贴淡出底下透出来，不会中间空一帧。
- **应用壳入场**：`#appHost.on` 用 `appIn` **440ms**、延迟 60ms，`1.025→1` + opacity 0→1；`prefers-reduced-motion` 下两段都跳过。
- 风险点：`.pushing` 期间 `pointer-events:none`，连点不会重复开应用；`setEditing` 与 `moveMode` 互斥（移动模式保持抖动，结束才收）。

版本记录
- 2026-12-04 23:40 主页按 tvOS 补齐：单行主屏、长按抖动编辑态、进入 App 图标放大推入；`home.html` 内联脚本语法自检通过，e2e 24/24、monkey 单轮 0 失败

### 7.1 退出与换位（2026-12-05 补）
- **退出反向缩回**：`backHome()` 给磁贴加 `.returning`（`tvReturn` **420ms**，scale 5.6 + 透明 → 聚焦尺寸，前 40% 淡入），应用壳用 **WAAPI** 显式淡出（0.26s + 收到 0.99），260ms 后摘 `on`、470ms 后摘 `.returning`。之所以不用 CSS transition：`appIn` 的 `fill: both` 把 opacity 钉在 1，transition 抢不过动画，实测会从 1 直接跳到 0。
- **退场锁**：`closingApp` 在退场 **440ms** 内为 true（与 0.42s 收回对齐）。锁内到来的打开请求不丢弃，记进 `pendingApp`，300ms 解锁后自动打开（产品决定：排队重进）。没有这把锁时，退场期间任何一次重入（连发按键、iframe focus 回调）都会把应用重新盖上，表现成“按返回退不出去”。
- **编辑态换位补间**：`moveSwap()` 用 FLIP——重建前记录各磁贴 `getBoundingClientRect()`，重建后用 Web Animations 从旧位置滑到新位置（340ms / `cubic-bezier(.32,.72,0,1)`），不发生位移的不动。`prefers-reduced-motion` 下跳过。
- **移动模式返回＝保存并退出**（tvOS 行为，产品确认）：保留新顺序、退出编辑态，提示改「已保存」。
- **顺序持久化**：`moveSwap()` 每次交换后 180ms 防抖 `POST /json/layout`，Enter 放下 / 返回保存时立即再发一次；响应里的 `v` 回写 `layoutV`，避免下一轮 `pollLayout` 把刚换好的顺序当成远端变更再重排。刷新/重启后按新顺序恢复。
- **菜单选「移动」不退出编辑态**：`menuAct()` 先把 `moveMode` 置 true 再 `closeMenu()`，`closeMenu()` 因而不会执行 `setEditing(false)`；否则磁贴抖动会先停，用户会误以为没进移动模式。Enter 放下时把 `holdFired` 置 true，吞掉 keyup，避免顺手打开磁贴。
- **编辑态不弹提示条**：会压在磁贴名字上，tvOS 也没有；菜单本身即说明。

版本记录
- 2026-12-05 00:05 退出反向缩回 + 退场锁 + 换位 FLIP 补间；e2e 24/24

### 7.2 App 切换器（系统级，2026-12-05 补）
- **打开**：长按 Home 600ms（`homeTimer`）→ `openSwitcher()`；短按 Home 仍是回桌面（`homeFired` 标记，keyup 时判定）。
- **结构**：`#switcher` 浮层（`#folder` 之前）+ `.swCard` 卡片；`RUNNING` 数组登记已打开过的 App（`openMusic`/`openTool` 里登记，默认含 Apple Music），`buildSwitcher()` 重建、`swPaint()` 上焦点。
- **操作**：←→ 选卡，Enter 切换（`swActivate()`：先关浮层再 `openMusic`/`openTool`，走正常推入动画）；**Home / Escape / Backspace / 浏览器返回键关闭**（用户确认：长按 Home 开、Home 或返回关）。keydown 最前拦截（saver 守卫之后、其它按键之前），`swOpen` 为 true 时按键不落到主页/App。
- **卡片关闭**：本轮不做单卡关闭（tvOS 是上滑手势，本项目只有方向键，用户未批方案）；退出 App 即从 `RUNNING` 摘除。
- 风险点：切换器打开时必须屏蔽主页焦点移动与 App 内按键；`RUNNING` 仅内存态，刷新后重置为仅 Apple Music。
- 证据：`test-script/shots/home-21-switcher.png`

版本记录
- 2026-12-05 01:20 App 切换器（长按 Home 开 / Home 或返回关 / Enter 切换）；音乐页 3D 视差同批（见 `module_music_contract.md`）；e2e 24/24、contracts 53/53、stress 1 轮 0 失败

版本记录
- 2026-12-05 13:20 进入/退出过渡重做：推入 0.46s（缩放 5.6、前 62% 不透明、亮度 1.1）、应用壳 0.44s 淡入并在 240ms 接上；退出 0.42s 收回 + WAAPI 0.26s 淡出壳（修掉动画 fill 抢 transition 导致的一跳）；退场锁 440ms。`test-script/stress.py` 等待同步 0.7s。
- 2026-12-05 18:07 修复长按「移动」不生效/不落盘：`menuAct()` 先置 `moveMode` 再关菜单，保持编辑抖动；`moveSwap()`、Enter 放下、返回保存统一 `POST /json/layout`，响应 `v` 回写 `layoutV`；刷新后顺序保持。主页 6 磁贴实机/无头验证换位、保存、重载恢复；控件中心、个性化、菜单、图标库、二维码、网络/遥控器视图、音乐、Apple TV、影视、手机控制台逐页 smoke，0 未捕获异常；Apple TV 自测 17/20（3 项为既有真实片源播放环境问题）。
- 2026-12-05 19:05 修复 Apple TV 主页返回不回桌面：应用 iframe 在顶栏按返回改为调用父页 `amHome()`（跨域回落 `postMessage('am-home')`），不再只做 iframe 内 `history.back()`；外壳 `backHome()` 的 `message` 监听沿用。WebView2 实测 `appHost on` → 按 Esc → `off`，回 Aerial 桌面。

- 2026-12-22（进入音乐等主页封面加载完再显示 + 15s 兜底）
  - `public/home.html`：新增 `musicReady / appReadyWait / appReadyTimer`；首次或未就绪时等待子页 `am-ready` 后才露出应用，`appReadyTimer` 15s 兜底；`go()` 先检查 `host.waiting` 与接管关系，避免等待中回桌面后误盖回或误置 `musicReady`；`backHome()` 清理等待与定时器；已就绪驻留 iframe 重进走原快速路径。
  - 与 `module_music_contract.md` §6.43 配套：音乐页等流动墙 primary 封面全部 `load + decode` 后再发 `am-ready`。
  - 自测（无头 Edge 1920×1080，临时服务 8797）：冷启动进入 `ready ms=655 / primOk=72`，热缓存 `ms=461 / primOk=72`；加载中回桌面再进 `ms=264 / vis=true / primOk=72`；已就绪后再进 `ms=32`。
