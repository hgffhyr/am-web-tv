# module_input_contract.md

## 1. 模块名称、所属分支、负责对话

- 模块名称：**input（Windows / TV 双输入模式）**
- 所属分支：`feature/aerial-for-windows-orange`
- 负责对话：Aerial for Windows Orange 模式改造对话（本对话）
- 基线：`main` @ `2292a05`

## 2. 职责范围

负责本分支新增的「输入模式」：模式定义、模式切换、模式持久化、宿主与网页的模式同步，以及 Windows 模式下的鼠标/键盘/滚轮行为。

负责文件（可修改）：

| 文件 | 改动内容 |
| --- | --- |
| `tools/launcher.cs` | 模式变量、`Alt+2` 单键互切、按模式开关鼠标钩子/光标/快捷键、系统标题栏窗口、单实例、模式注入与通知 |
| `public/home.html` | 模式接收与应用、右键=返回、滚轮=滚内容、磁贴长按左键菜单、Windows 模式不再加 `nocursor`、F11 拦截按模式放行、空格=播放/暂停、hover 焦点规则 |
| `public/app.js` | 音乐页模式接收与应用、右键=返回、滚轮=滚内容、Windows 模式不自动藏光标、F11 拦截按模式放行、空格=播放/暂停、hover 焦点规则 |
| `public/index.html` | F11 拦截按模式放行 |
| `public/style.css` | Windows 模式样式（仅新增 `html.input-windows` 作用域下的规则）：可点元素 `cursor:pointer`、焦点可见性规则 |
| `public/input-mode.js`（新建） | Windows 模式逻辑尽量收敛于此：模式读取、右键=返回、滚轮、空格、刷新/打印拦截、屏保唤醒；对现有文件只加少量钩子，降低 merge main 冲突 |
| `public/input-mode.css`（新建） | Windows 模式样式独立文件，与 TV 样式隔离 |
| `public/views/*`（各设置视图） | 逐个接入右键=返回（接各自已有的 back/onRemoteBack 路径） |
| `module_input_contract.md` | 本文档 |

只读不可修改（本模块不动）：

- `public/focusfsm.js`、`public/tvkey.js`
- `server.js`（**不做任何改动**：Ctrl+R 禁止刷新，心跳看门狗维持现状）
- `public/scroll-engine.js`（滚轮只调用其现有滚动入口；若必须新增接口，先在 `module_scroll_contract.md` 写变更申请，确认后再动）
- `tools/volume.ps1` / `volume-core.ps1` / `volume-daemon.ps1`
- `netease/**`

**TV 模式的现有行为一行不改**：所有 Windows 模式逻辑必须是新增分支，TV 路径保持原样。

## 3. 对外暴露

### 3.1 模式定义

| 模式 | 值 | 说明 |
| --- | --- | --- |
| Windows | `"windows"` | 本分支默认。桌面鼠标键盘交互 |
| TV | `"tv"` | 现有全部行为（藏光标、吞鼠标、锁键、无边框全屏、方向键导航） |

调试参数：`?input=tv` / `?input=windows` 可强制模式（供 e2e 回归使用；现有 24 条 TV 键盘流用例统一带 `?input=tv`）。

### 3.2 模式切换

| 操作 | 效果 |
| --- | --- |
| `Alt+2` | 在 Windows / TV 之间来回切（同一个键，按一次切一次） |
| `Alt+1` | **保持原样 = 调试模式开关**，不参与模式切换 |

- 切换由**宿主全局键盘钩子**处理（TV 模式下网页收不到键），仅 Aerial 窗口前台时生效。
- **切换 = 重启应用**（用户最终拍板，取代早期"热切换"方案）：`Alt+2` 一个键来回切——Windows 下按 → 进 TV 并重启，TV 下按 → 回 Windows 并重启；`Alt+1` 不参与。流程：写持久化模式 → 退出当前进程 → 重新启动，启动按新模式初始化窗口/钩子/光标并注入 `__AM_MODE`。**切换会停止当前播放**，用户已确认接受。
- 无宿主（纯浏览器开发调试）时，网页自行监听 `Alt+2` 兜底：`windows ⇄ tv` 写 `localStorage` 后 `location.reload()`，与重启语义一致；以 `window.chrome.webview` 是否存在判断有无宿主。（网页层兜底尚未实现，仅宿主可用。）
- **持久化**：宿主写 `%LOCALAPPDATA%\AM-TV\input-mode.txt`（内容 `windows` 或 `tv`），启动读取，缺省 `windows`。
- 首帧一致：宿主用 `AddScriptToExecuteOnDocumentCreated` 注入 `window.__AM_MODE`，页面第一帧即按正确模式渲染。
- 运行时无需网页同步：切换即重启，网页不存在运行中模式变更。

### 3.3 启动注入

宿主通过 `AddScriptToExecuteOnDocumentCreated` 注入：

```js
window.__AM_MODE = "windows"; // 或 "tv"
```

网页启动读取优先级：`?input=` 调试参数 > `window.__AM_MODE`（宿主注入）> `localStorage["am.inputMode"]`（无宿主记忆）> 默认 `"windows"`。
无运行时 WebMessage 协议（切换即重启）。

### 3.4 网页层接口（新增，挂 `window.InputMode`）

| 函数 | 入参 | 返回值 | 说明 |
| --- | --- | --- | --- |
| `InputMode.get()` | 无 | `string`：`"windows"` / `"tv"` | 当前模式 |
| `InputMode.isWindows()` | 无 | `boolean` | 是否 Windows 模式 |
| `InputMode.apply(mode)` | `mode: string` | `void` | 启动时应用模式：切 `html.input-windows` class、光标、F11/刷新拦截开关；不持久化 |

调用示例：

```js
if (window.InputMode && InputMode.isWindows()) { /* Windows 模式分支 */ }
```

### 3.5 Windows 模式鼠标行为

| 输入 | 行为 | 实现口径 |
| --- | --- | --- |
| 左键 | = 确定（Enter） | 沿用现有 click 激活路径：点磁贴打开、点歌播放、点按钮执行、点 tab 切换；已打开的应用重复点击直接忽略，不触发排队重进 |
| 右键 | = 返回（Escape/Backspace） | `contextmenu` → `preventDefault()` + 走各页面现有 back 路径（关弹层 → 返回上级 → 退回桌面）；不弹系统菜单 |
| 右键（桌面磁贴页顶层） | = 回到音乐（返回上一个应用） | 有驻留应用则重新进入 `lastApp`，没有则无操作 |
| 滚轮 | = 滚动内容 | 见 3.6；**不调音量** |
| 长按左键 600ms | 呼出菜单 | 桌面磁贴与音乐卡片统一；对齐 TV 长按 Enter；**长按触发菜单后，本次松手不再触发单击激活**（吞掉这次 click）；TV 模式的"右键=菜单"保留不变 |

设置类视图（网络/遥控器等）：右键=返回逐个接入各视图已有的 back/onRemoteBack 路径。

### 3.6 焦点、方向键与滚轮（Windows 模式）

- **焦点只跟鼠标走**：鼠标悬停在哪个可聚焦内容（磁贴/卡片/按钮/列表行）上，哪个才显示焦点；鼠标不在上面就不是焦点，离开所有内容范围即无焦点。**不存在任何自动吸附/自动补焦点逻辑**；滚轮只滚画面，滚完不会给任何元素套焦点。键盘方向键导航时焦点照常显示（原 TV 逻辑）。
- **滚轮滚动中的 hover 命中**：焦点始终等于鼠标指针下实时命中的元素。滚轮滚动时内容在指针下移动，指针经过的元素依次成为焦点，滚动停止后焦点落在指针最后接触的元素上；指针下无内容则无焦点。实现：滚轮滚动期间逐帧 `elementFromPoint(指针位置)` 命中并更新焦点（鼠标不动也算）；**键盘方向键驱动的滚动不抢焦点**（沿用现有 700ms 防抢规则）。
- **方向键导航完整保留**（↑↓←→ 均为焦点移动，与 TV 一致）；键盘操作时焦点照常显示。
- 鼠标静止时不抢键盘焦点（沿用现有"鼠标真的动了才允许 hover 抢焦点"的 700ms 规则）。
- **滚轮只在音乐界面生效**：顶部菜单栏下面的内容区（主页推荐歌单等货架、资料库、搜索结果、歌单曲目、播放队列）像普通网页一样上下滚动——下滚=内容向下，上滚=向上；通过 ScrollEngine 现有滚动入口实现，平滑惯性沿用现有弹簧曲线。
- **桌面磁贴页滚轮不做任何操作**。
- Ctrl+滚轮：不做特殊处理（页面缩放保持禁用）。
- hover 焦点沿用 TV 焦点环与 3D 视差动画（快速划过会连续播放，先保留，观感不适再调）。

### 3.7 空格与音量（Windows 模式）

- **空格 = 播放/暂停**：桌面主页（背后在放歌时）、音乐主页、播放页均生效；输入框内空格仍为输入字符；**没在放歌时空格无操作**（打开应用用 Enter/左键）。TV 模式 Space=ok 不变。
- 桌面控制音乐走新增消息 `am-toggle-play`（home.html → 音乐 iframe `postMessage`，音乐页收到执行现有 `togglePlay()`），为本方案唯一新增跨页面接口。
- **音量不做应用内 ↑↓ 调节**（该方案已废弃）：↑↓ 纯导航。音量用电脑自带音量键（F 功能键/多媒体键，现有 AudioVolumeUp/Down ±5 保留），或回主页控制中心调整。

### 3.8 Windows 模式其余已定行为

- 光标常显，可点元素手型；不自动藏光标（含播放页）。
- 键盘恢复：Win 键、Ctrl+Alt+Tab 等系统键不拦截；WebView2 浏览器快捷键放行。
- **F11 继续禁用**（现有三处拦截保留，按了无反应），不做 F11 全屏；窗口最大化走系统标题栏。
- **Ctrl+R / F5 / Ctrl+Shift+R 禁止刷新、Ctrl+P 禁止打印**：网页层捕获拦截（顶层与 iframe 各一份）；因此 `server.js` 心跳看门狗**不需要任何改动**。Ctrl+C/V 复制粘贴正常可用。
- **Esc 固定 = 返回**（与右键一致），无全屏特例。
- **切换重启后的落点 = 直接进入音乐**（自动打开音乐应用，不是落桌面）；正常启动（非切换）仍进桌面。
- **分支独立（用户口径 2026-12-05 定稿）**：orange 分支**不 merge main、也不合回 main**，单独一条线跑；main 只读（只允许提交 `jira/` 下的 MD，产品代码一律不动）。
- 窗口：系统标题栏（可拖动/最小化/最大化/关闭）。**每次启动一律最大化，并且连任务栏一起盖住（沉浸）**：不记忆上次位置/尺寸，上次是窗口态也不影响下次启动。
  - 实现：保留系统标题栏 + 最大化，同时把任务栏窗口（`Shell_TrayWnd` / `Shell_SecondaryTrayWnd`）收起来，最大化区域自动铺满整屏。
  - 任务栏只在**本窗口是前台**时收起：`Alt+Tab` 走开、最小化、被关窗、进程退出都会立刻还回去，不留一个没有任务栏的桌面。
  - 极端情况（进程被强杀、蓝屏重启前）任务栏可能留在隐藏态，恢复办法：`Ctrl+Esc` 或重启资源管理器；这是隐藏任务栏这套方案的固有代价，已记在风险点。
- 点 × = 直接退出（音乐停、后台服务一起退）；最小化 = 后台继续播放。
- 单实例：重复启动只唤起已有窗口；与 TV 版也互斥（防 8787/3000/8788 端口混用），检测到已运行则提示并唤起。
- **idle/屏保**：Windows 模式下鼠标移动/点击/滚轮都计入活动（`noteActivity`），鼠标使用中屏保不误弹。
- **屏保触发（用户口径，2026-12-05 复议）**：只有 **Aerial 主界面在前台且静止** 才进屏保。窗口失焦（被别的软件/可可兔全屏窗口压着）、最小化、页面不可见时一律不进，只顺延计时；已开着的屏保在失焦瞬间立即收起。实现：`aerialFront()`（`document.hidden` + `document.hasFocus()` + `!anyAppOn()`）+ `blur/visibilitychange` 监听。
- **屏保唤醒**：键盘任意键、鼠标移动、鼠标点击、滚轮都能退出屏保回到主桌面；**唤醒的那次点击/滚轮只用于唤醒**，不触发打开应用或滚动（对齐现有 `SAVER_WAKE_GUARD` 唤醒吞键逻辑）；TV 模式维持键盘唤醒。
- **屏保时长（用户口径 2026-12-05）**：默认 **1 分钟**（`SETTINGS.saverSec` 默认 60，档位：关闭 / 30 秒 / 1 分钟 / 3 分钟，个性化里可改）；未改动代码，沿用既有默认值，写进契约防止被误改。
- **Win 键放行后的焦点语义（用户口径 2026-12-05）**：Windows 模式**不吞 Win 键**。按下 Win → 开始菜单抢前台 → 本窗口 `blur` → **立即清焦点**（`hover-away`，屏幕上不留任何亮着的焦点环）；点回窗口的**第一次点击只负责把焦点还给指针底下的元素，不触发打开/播放**（指针下没元素就不给焦点）；之后移动鼠标按 hover 规则正常恢复。实现：`input-mode.js` 的 `winFocused` 标志 + `blur/focus` + capture 阶段 `mousedown` 守卫。
- **Alt+2 只在主界面生效（用户口径 2026-12-05）**：可可兔那种独立全屏窗口在前台时按 Alt+2 **不响应**（否则主窗口被重启、外部窗口成了盖在上面的孤儿）；判定用宿主 `AerialActive()`。
- 不做：hover 额外动效（焦点环即 hover 反馈）、系统右键菜单、托盘、文本选择放开、Tab 焦点改造。
- 发布：**独立安装包，不覆盖 TV 版**（用户口径）。命名 `AerialTV-Orange-Setup_v1.1.0_<yyyy-mm-dd>_app<nn>-css<nn>.exe`；安装目录与快捷方式带 Orange（建议 `AerialTV-Orange` / 「Aerial TV Orange」）；窗口标题已带 `Aerial TV Orange`。
  - 两版**可以并存安装，但不能同时运行**：单实例互斥 + 都用 8787/3000/8788 端口，同时开会抢同一套服务。要同时运行必须给 orange 换端口组（`server.js` 支持 `AM_PORT`，`launcher.cs` 的 `PortWeb/PortApi/8788` 是常量）——这是共享配置改动，需要单独确认后再动。
- 双模式应用可见性：`apps` 支持 `windowsOnly`，TV 模式下整块摘掉（当前只有「可可兔」）。
- 提交纪律：所有改动只进 `feature/aerial-for-windows-orange`，**main 一律不碰**；小步提交，代码与契约同一次提交。

## 4. 全局变量

| 变量 | 位置 | 含义 | 权限 |
| --- | --- | --- | --- |
| `window.__AM_MODE` | 宿主注入 | 启动时的模式（`"windows"`/`"tv"`） | 网页只读，宿主可写 |
| `html.input-windows` class | 各页面 `<html>` | Windows 模式样式作用域 | 本模块可写 |
| `localStorage["am.inputMode"]` | 浏览器 | 仅无宿主时的模式记忆 | 本模块可写 |
| `%LOCALAPPDATA%\AM-TV\input-mode.txt` | 磁盘 | 宿主侧模式持久化 | 宿主可写 |
| `launcher.cs :: inputMode` | 宿主进程 | 当前模式 | 宿主可写 |
| `window.amOpenApp(name)` | `home.html` | 宿主调用：切模式重启后直接进音乐（`launcher` 在 `NavigationCompleted` 里 `ExecuteScriptAsync`） | 宿主调用，桌面可读 |
| `window.InputMode` | `input-mode.js` | `get/isWindows/apply/register/setHoverAway/resetHit`，各页只读调用 | 本模块可写 |

既有变量仅读取、不改语义：`home.html` 的 `ccVol`（当前音量缓存）、`nocursor` class（TV 路径原样使用）。

## 5. 依赖清单

| 依赖 | 契约 / 位置 | 依赖内容 |
| --- | --- | --- |
| shell 模块 | `module_shell_contract.md`（main @2292a05 版） | `appHost` / `openApp` / `backHome` / `openTool` 的进出与 `nocursor` 挂载点；本模块只在 Windows 分支跳过 `nocursor` |
| focus 模块 | `module_focus_contract.md`（main @2292a05 版） | FSM 的 `back` 动作路径；右键=返回复用，不改 FSM |
| scroll 模块 | `module_scroll_contract.md`（main @2292a05 版） | 滚轮滚动调用 ScrollEngine 现有入口；如需新增接口先写变更申请 |
| 音量通道 | `server.js` `/json/volume` + `tools/volume.ps1` | 不新增调用；仅现有多媒体音量键与控制中心沿用 |
| 遥控器按键层 | `public/tvkey.js` | 不改；音量键 ±5 行为保留 |

## 6. 修改范围、风险点、边界条件

修改范围：见第 2 节文件表；不改公共配置；TV 路径原样。

风险点与对策：

1. **TV 模式回归**：所有新逻辑必须包在 Windows 分支；交付前跑通现有 e2e（24 条，带 `?input=tv`）。
2. **切换 = 重启进程**：切换会停止播放（用户已确认）；重启必须等旧进程退出、8787/3000/8788 端口释放后再起新实例，否则单实例互斥会误拦自己的新进程。
3. **刷新拦截必须双份**：Ctrl+R/F5 拦截在顶层与 iframe 各挂一份；漏掉 iframe 会导致音乐页可被刷新，断音乐并触发看门狗退出。
4. **iframe 焦点**：焦点在音乐 iframe 时顶层收不到鼠标事件，右键/滚轮/空格/刷新拦截处理必须在顶层与 iframe 各挂一份。
5. **首帧模式不一致**：必须宿主注入 `__AM_MODE`，否则启动先按 TV 渲染会闪一下光标。
6. **端口冲突**：单实例互斥（含 TV 版），避免复用到旧实例服务。
7. **空格全局化**：Windows 模式空格=播放/暂停后，TV 里 Space=ok 的入口在 Windows 模式由左键/Enter 承担；输入框必须优先（打字空格、输入法候选词不被抢）。
8. **宿主层不可在云电脑验证**：全局钩子、光标、窗口、单实例与重启切换需回 Windows 机器编译后人工验收（现阶段先不做）；网页层在云电脑 CDP 验证。
9. **任务栏隐藏的代价**：`Shell_TrayWnd` 被隐藏时若进程被强杀（任务管理器结束、崩溃不走 `FormClosing`），任务栏会留在隐藏态，恢复方式 `Ctrl+Esc` 或重启 `explorer.exe`；正常关闭/退出路径已全部兜底恢复。
10. **`dist/launcher.cs` 旧稿**：Windows 机器上的打包用 launcher 与仓库 `tools/launcher.cs` 有差异，编译前先 diff 对齐。
10. **边界**：`Alt+2` 仅前台生效；多显示器时全屏到窗口所在屏；持久化文件损坏回退 `windows`。

## 7. 版本记录

- 2026-12-05：初版。默认 Windows、Alt+2 切 TV / Alt+1 切回、记住上次模式、系统标题栏、点 × 直接退出、单实例；左键=确定、右键=返回；TV 模式原样保留。
- 2026-12-05：定稿修订。① 焦点规则：鼠标 hover 到内容才显示焦点，离开内容不显示，键盘操作照常；② 滚轮改为滚内容（音乐主页货架及所有列表），不调音量；③ 音量改键盘 ↑↓（±2，静音按 ↑ 取消静音，↓ 到底即静音），Windows 模式 ↑↓ 专职音量、焦点上下移动交给鼠标、←→ 保留；④ 音乐卡片菜单=长按左键 600ms；⑤ 桌面顶层右键=回到音乐；⑥ 全屏 Esc=返回；⑦ Ctrl+滚轮不特殊处理；⑧ idle 计入鼠标活动；⑨ 设置视图逐个接右键返回；⑩ 已打开应用重复点击忽略；⑪ 单实例含 TV 版互斥、发布命名带 Orange；⑫ 新增 `?input=` 调试参数供回归。
- 2026-12-05：用户最终拍板。**F11 继续禁用**（不做 F11 全屏，最大化走标题栏）；**Ctrl+R/F5 禁止刷新**（网页层拦截，`server.js` 心跳看门狗不做任何改动，原破例取消）；**Esc 固定 = 返回**，无全屏特例。
- 2026-12-05：**屏保唤醒**定为键盘任意键 / 鼠标移动 / 点击 / 滚轮均可退出屏保回主桌面，唤醒那次点击/滚轮不穿透；`?input=tv` 回归参数确认采用；宿主层（钩子/光标/窗口/真实音量）现阶段不验证，回头在用户自己 Windows 电脑上验收。
- 2026-12-05：**模式切换改为重启应用**（用户拍板，取代热切换）：Alt+2 进 TV 重启一遍、Alt+1 回 Aerial 面板重启一遍，切换会停止播放；删除运行时 WebMessage 同步与 `onChange`，只保留启动注入 `__AM_MODE`；无宿主时网页 Alt+1/2 写 localStorage 后 reload。磁贴交互再次确认从简：单击进入、右键返回；发布命名带 Orange 区分确认。
- 2026-12-05：用户再修订。① **空格 = 播放/暂停**（桌面主页/音乐主页/播放页，背后在放歌时；输入框内仍为输入字符），取代"空格=确定"；② **Ctrl+P 一并拦截**；③ **滚轮只在音乐界面**顶栏下内容区像网页一样上下滚，桌面磁贴页滚轮不操作；④ **↑↓ 调音量方案废弃**，方向键完整保留导航，音量用系统音量键或控制中心；⑤ **切换重启后直接进入音乐**（正常启动仍进桌面）；⑥ **分支单向**：orange 定期 merge main，orange 改动不合回 main。
- 2026-12-05：焦点规则最终澄清：**焦点严格由鼠标实时 hover 决定**，不在元素上即非焦点，禁止滚轮后自动吸附/补焦点；补充实现口径：`am-toggle-play` 跨页面消息、无播放时空格无操作、长按左键吞掉松手 click、hover 沿用 TV 焦点动画；代码结构定为 Windows 模式逻辑收敛至独立 `input-mode.js`/`input-mode.css`，现有文件仅加钩子。
- 2026-12-05：hover 命中补充——滚轮滚动过程中指针经过的元素依次成为焦点，滚停后焦点=指针最后接触的元素；滚动期间逐帧 elementFromPoint 命中更新，键盘驱动滚动仍防抢。

## 8. 实现状态（2026-12-05，orange 分支）

### 8.1 网页层（已完成，云电脑 CDP 验证通过）

| 文件 | 实现 |
| --- | --- |
| `public/input-mode.js`（新建） | 模式判定（`?input=` > `__AM_MODE` > `localStorage` > `windows`，iframe 退回读 `parent.InputMode`）、`InputMode` API、`html.input-windows` / `input-tv`、mousemove 悬停命中 + `hover-away`、右键=返回（输入框内不误退）、滚轮=滚内容（180ms settle + 逐帧 `elementFromPoint` 接力）、空格=播放暂停（输入框/输入法守卫）、长按左键 600ms + 吞 click、Ctrl+R/Ctrl+P/F5 拦截 |
| `public/input-mode.css`（新建） | Windows 模式手型光标、`hover-away` 清各类焦点环、放开搜索框/歌词/简介文本选择 |
| `public/home.html` | 引入两文件；桌面注册 `hit:'.tile'`（hover→`setFocus`、右键→关屏保或 Escape、空格→转发 `am-toggle-play`、长按→`openMenu`、activity→`noteActivity`）；新增 `window.amOpenApp(name)`（宿主用）；新增 `am-back-home` 消息接收（音乐页退无可退时收回应用） |
| `public/app.js` | `hideCursor()` 在 Windows 模式跳过；5 个滚动保持函数加 `__amSuppressScroll` 守卫；新增 Windows 块：`am-toggle-play` 接 `togglePlay`、`wheelScroll` 按 grid/detail/library/search 分派、`hoverFocus` 按容器分派、`IM.register`。**右键规则**：音乐主页顶层（grid 且无菜单/详情/播放器/搜索/播放列表）→ `postMessage({type:'am-back-home'})` 回桌面；其余层 → 合成 Escape 逐层退 |
| `public/index.html` | 引入两文件并升版本号 |
| `test-script/win/win_input_test.py`（新建） | 7 组 22 条 CDP 用例 |

**验证结果（云电脑，headless Chromium + stub 8790）**

- `test-script/win/win_input_test.py`：**22/22 通过**（模式判定与类名、悬停即焦点/hover-away、左键开应用、卡片详情右键只退一层、主页顶层右键回桌面、空格转发、Ctrl+R/Ctrl+P 拦截、滚轮改滚动目标、指针在卡片上即焦点、`?input=tv` 生效且无 `input-windows`）。
- `test-script/tv/e2e_cdp.py`：默认（Windows）**24/24**；`APP_BASE=http://127.0.0.1:8790/?input=tv` 强制 TV 也 **24/24**，TV 路径无回归。

### 8.2 宿主层（已写，云电脑无法编译/运行，待 Windows 机器验收）

`tools/launcher.cs` 改动：

1. 模式：`inputMode` + `LoadInputMode()` / `SaveInputMode()`，文件 `%LOCALAPPDATA%\AM-TV\input-mode.txt`；首启写 `windows`。
2. 切换：`SwitchInputMode("windows"|"tv")` = 写文件 → `KillNodes()` → `WaitPortsFree(8s)` → 以 `/mode-switch` 参数起新实例 → 自己 `Environment.Exit`；新实例带 `restartedForMode`，等旧实例交出互斥体（最多 6s）。
3. 注入：`AddScriptToExecuteOnDocumentCreated("window.__AM_MODE='<mode>'")`，页面首帧前生效（含 iframe）。
4. 落点：`restartedForMode` 时 `NavigationCompleted` 里执行 `amOpenApp('Apple Music')` 直接进音乐；正常启动仍落桌面。
5. 窗口：Windows 模式 `FormBorderStyle.Sizable` + `WindowState.Maximized` + `MinimumSize 960×600` + `CenterScreen`，标题 `Aerial TV Orange · Windows`/`· TV`；TV 模式维持无边框全屏。
6. 光标：Windows 模式 `ShowSystemCursor()`，不启 `StartCursorGuard()`；`RaiseWindow` 不再把指针压角落。
7. 钩子：Windows 模式**不安装**鼠标钩子；F11/Win 键只在 TV 模式吞。
8. 快捷键：**`Alt+2` 单键在 Windows / TV 之间互切**（当前是 Windows 就切 TV，反之亦然，切换=重启）；**`Alt+1` 保持原样 = 调试模式**，一行没动；`Ctrl+Alt+Tab` 仍全局吞。
9. 单实例：`Global\AMTV-Orange-SingleInstance`；重复启动走控制口 `show` 唤起后退出。

**未验证风险（必须在 Windows 机器上确认）**：C# 未编译过（云电脑无 csc）；重启链路（杀 node → 等端口 → 起新实例 → 互斥体交接）实际时序；系统标题栏下 WebView2 的 `--remote-debugging-port=9222` 窗口尺寸；`WM_MOUSEMOVE` 钩子在 TV 模式行为未变（本次只在 Windows 模式跳过安装）。

### 8.3 与 shell 契约的关系

`module_shell_contract.md` 里"无边框全屏 + `Alt+1` 调试"是 **main 分支（TV 版）的口径**，本分支按模式分叉：TV 模式原样，Windows 模式改用系统标题栏；`Alt+1` 调试模式两种模式里都保持原样，模式切换只占 `Alt+2`。**不改动 main 的 shell 行为**，故 shell 契约只追加一条版本记录指向本节，不修改既有条目。
- 2026-12-05：**分支策略定稿**：orange 与 main 完全分开，不做双向合并；main 只允许提交 `jira/` 文档类 MD，禁止改动产品代码。同批确认：关掉可可兔窗口后**音乐保持暂停**（不自动续播）；关闭外部窗口回前台改用 `RaiseWindow`；用例文档按模式拆到 `test-script/win/TESTCASES.md` 与 `test-script/tv/TESTCASES.md`（原 `TESTCASES_orange.md` 已删除，宿主人工清单并入 `win/TESTCASES.md`）。
- 2026-12-05：**待定项收口（用户口径）**：① TV 模式下可可兔可用性不处理；② 可可兔窗口做全屏沉浸；③ DRM/付费片源不处理；④ 屏保只在 Aerial 主界面前台静止时触发，别的软件在前台一律不进；⑤ 发布为独立安装包、与 TV 版并存安装（不同时运行）；⑥ 宿主层编译与验收由用户自己在 Windows 机器上跑。
- 2026-12-05：**沉浸口径确认**：要连任务栏一起盖住（"沉浸感"），保留系统标题栏，靠"前台时收起任务栏 + 最大化"实现；离开前台/最小化/退出立即恢复任务栏。
- 2026-12-05：**窗口口径确认**：每次启动一律最大化（明确不要"记忆上次位置尺寸"），系统标题栏保留；契约里"记忆位置尺寸未实现"的措辞改为按需求固化。
- 2026-12-05：**快捷键纠正（用户口径）**：模式切换只占 `Alt+2` 一个键，按一次来回切（Windows ⇄ TV）；`Alt+1` 不动，仍是原来的调试模式开关。原"Alt+1 回 Windows / Alt+2 进 TV / Alt+3 调试"的三键方案作废，`Alt+3` 删除。
- 2026-12-05：**三条口径定稿（用户拍板）**：① 屏保时长默认 **1 分钟**（`SETTINGS.saverSec=60`，档位 关闭/30s/1min/3min 不变）；② **Win 键放行**（Windows 模式不吞）：按 Win 掉焦点即**清空焦点**（屏幕上不留焦点环），点回窗口的第一次点击**只恢复焦点、不触发打开**，指针下无元素则不给焦点；③ **Alt+2 只在 Aerial 主界面前台生效**，可可兔等外部全屏窗口在前台时不响应（避免主窗口被重启、外部窗口成孤儿）。实现：`input-mode.js` 的 `winFocused`/`blur`/`focus`/`mousedown` 守卫 + `launcher.cs` 的 `AerialActive()` 判定；`input-mode.js?v=5`。
- 2026-12-05：**主屏排布口径**：每排**固定 5 个**应用（`SETTINGS.cols=5` 不再被 App 数量撑大），超过 5 个像 Apple TV 一样往下再排一排，全部留在同一块玻璃底板上；原「列数直接取 App 数（≤9 单行）」逻辑作废。
- 2026-12-05：**两处按用例实跑暴露的 bug 修复**：① 右键在输入框内不再被吞（先判 editable 再 preventDefault）；② Windows 模式进应用不再加 `nocursor`（新增 `setNoCursor()`，TV 模式行为不变）。`input-mode.js?v=6`。
