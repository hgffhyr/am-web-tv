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
| `tools/launcher.cs` | 模式变量、Alt+1/Alt+2 切换、按模式开关鼠标钩子/光标/快捷键、系统标题栏窗口、单实例、模式注入与通知 |
| `public/home.html` | 模式接收与应用、右键=返回、滚轮=滚内容、磁贴长按左键菜单、Windows 模式不再加 `nocursor`、F11 拦截按模式放行、↑↓ 调音量、hover 焦点规则 |
| `public/app.js` | 音乐页模式接收与应用、右键=返回、滚轮=滚内容、Windows 模式不自动藏光标、F11 拦截按模式放行、↑↓ 调音量、hover 焦点规则 |
| `public/index.html` | F11 拦截按模式放行 |
| `public/style.css` | Windows 模式样式（仅新增 `html.input-windows` 作用域下的规则）：可点元素 `cursor:pointer`、焦点可见性规则 |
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
| `Alt+2` | 切到 TV 模式 |
| `Alt+1` | 切回 Windows 模式 |

- 切换由**宿主全局键盘钩子**处理（TV 模式下网页收不到键），仅 Aerial 窗口前台时生效。
- **切换 = 重启应用**（用户最终拍板，取代早期"热切换"方案）：Alt+2 选进 TV 版重启一遍，Alt+1 回到 Aerial 面板（Windows 版）也重启一遍。流程：写持久化模式 → 退出当前进程 → 重新启动，启动按新模式初始化窗口/钩子/光标并注入 `__AM_MODE`。**切换会停止当前播放**，用户已确认接受。
- 无宿主（纯浏览器开发调试）时，网页自行监听 Alt+1/Alt+2 兜底：写 `localStorage` 后 `location.reload()`，与重启语义一致；以 `window.chrome.webview` 是否存在判断有无宿主。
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
| 长按左键 600ms | 呼出菜单 | 桌面磁贴与音乐卡片统一；对齐 TV 长按 Enter；TV 模式的"右键=菜单"保留不变 |

设置类视图（网络/遥控器等）：右键=返回逐个接入各视图已有的 back/onRemoteBack 路径。

### 3.6 焦点可见性规则（Windows 模式）

- **鼠标指到可聚焦内容（磁贴/卡片/按钮/列表行）范围内 → 该内容显示焦点**；鼠标离开所有内容范围 → 焦点不显示。
- 键盘操作时焦点照常显示（TV 焦点环样式不变）。
- 鼠标静止时不抢键盘焦点（沿用现有"鼠标真的动了才允许 hover 抢焦点"的 700ms 规则）。
- 滚轮滚动货架/列表：音乐主页推荐歌单等货架上下滚动、资料库、搜索结果、歌单曲目、播放队列统一支持；通过 ScrollEngine 现有滚动入口实现，平滑惯性沿用现有弹簧曲线。
- Ctrl+滚轮：不做特殊处理（页面缩放保持禁用）。

### 3.7 音量规则（Windows 模式：键盘 ↑↓）

- **↑ = 音量+，↓ = 音量-**，步长 ±2，支持按住连续调节。
- **静音时按 ↑ = 取消静音并加音量**；**↓ 按到 0 即静音**。
- 复用现有通道：`GET /json/volume?level=n`、`?mute=0/1`（`server.js` → `tools/volume.ps1` → Core Audio，改 Windows 系统主音量）。
- Windows 模式下 ↑↓ 专职调音量，**焦点上下移动交给鼠标 hover**；←→ 保留左右移动；TV 模式 ↑↓ 导航原样不动。
- 音量键（AudioVolumeUp/Down）±5 的现有行为保留。
- 调节时显示轻量音量提示（当前百分比，约 1.5s 自动消失）。
- 云电脑无 Windows 音量，测试用 stub 替身 `/json/volume`。

### 3.8 Windows 模式其余已定行为

- 光标常显，可点元素手型；不自动藏光标（含播放页）。
- 键盘恢复：Win 键、Ctrl+Alt+Tab 等系统键不拦截；WebView2 浏览器快捷键放行。
- **F11 继续禁用**（现有三处拦截保留，按了无反应），不做 F11 全屏；窗口最大化走系统标题栏。
- **Ctrl+R / F5 / Ctrl+Shift+R 禁止刷新**：网页层捕获拦截（顶层与 iframe 各一份），谁也别想刷新页面；因此 `server.js` 心跳看门狗**不需要任何改动**。
- **Esc 固定 = 返回**（与右键一致），无全屏特例。
- 窗口：系统标题栏（可拖动/最小化/最大化/关闭），默认最大化；切回窗口时记忆位置尺寸。
- 点 × = 直接退出（音乐停、后台服务一起退）；最小化 = 后台继续播放。
- 单实例：重复启动只唤起已有窗口；与 TV 版也互斥（防 8787/3000/8788 端口混用），检测到已运行则提示并唤起。
- **idle/屏保**：Windows 模式下鼠标移动/点击/滚轮都计入活动（`noteActivity`），鼠标使用中屏保不误弹。
- **屏保唤醒**：键盘任意键、鼠标移动、鼠标点击、滚轮都能退出屏保回到主桌面；**唤醒的那次点击/滚轮只用于唤醒**，不触发打开应用或滚动（对齐现有 `SAVER_WAKE_GUARD` 唤醒吞键逻辑）；TV 模式维持键盘唤醒。
- 不做：hover 额外动效（焦点环即 hover 反馈）、系统右键菜单、托盘、文本选择放开、Tab 焦点改造。
- 发布：安装目录、桌面快捷方式、窗口标题带 Orange 区分，不覆盖 TV 版。

## 4. 全局变量

| 变量 | 位置 | 含义 | 权限 |
| --- | --- | --- | --- |
| `window.__AM_MODE` | 宿主注入 | 启动时的模式（`"windows"`/`"tv"`） | 网页只读，宿主可写 |
| `html.input-windows` class | 各页面 `<html>` | Windows 模式样式作用域 | 本模块可写 |
| `localStorage["am.inputMode"]` | 浏览器 | 仅无宿主时的模式记忆 | 本模块可写 |
| `%LOCALAPPDATA%\AM-TV\input-mode.txt` | 磁盘 | 宿主侧模式持久化 | 宿主可写 |
| `launcher.cs :: inputMode` | 宿主进程 | 当前模式 | 宿主可写 |

既有变量仅读取、不改语义：`home.html` 的 `ccVol`（当前音量缓存）、`nocursor` class（TV 路径原样使用）。

## 5. 依赖清单

| 依赖 | 契约 / 位置 | 依赖内容 |
| --- | --- | --- |
| shell 模块 | `module_shell_contract.md`（main @2292a05 版） | `appHost` / `openApp` / `backHome` / `openTool` 的进出与 `nocursor` 挂载点；本模块只在 Windows 分支跳过 `nocursor` |
| focus 模块 | `module_focus_contract.md`（main @2292a05 版） | FSM 的 `back` 动作路径；右键=返回复用，不改 FSM |
| scroll 模块 | `module_scroll_contract.md`（main @2292a05 版） | 滚轮滚动调用 ScrollEngine 现有入口；如需新增接口先写变更申请 |
| 音量通道 | `server.js` `/json/volume` + `tools/volume.ps1` | ↑↓ 调音量复用，接口不动 |
| 遥控器按键层 | `public/tvkey.js` | 不改；音量键 ±5 行为保留 |

## 6. 修改范围、风险点、边界条件

修改范围：见第 2 节文件表；不改公共配置；TV 路径原样。

风险点与对策：

1. **TV 模式回归**：所有新逻辑必须包在 Windows 分支；交付前跑通现有 e2e（24 条，带 `?input=tv`）。
2. **切换 = 重启进程**：切换会停止播放（用户已确认）；重启必须等旧进程退出、8787/3000/8788 端口释放后再起新实例，否则单实例互斥会误拦自己的新进程。
3. **刷新拦截必须双份**：Ctrl+R/F5 拦截在顶层与 iframe 各挂一份；漏掉 iframe 会导致音乐页可被刷新，断音乐并触发看门狗退出。
4. **iframe 焦点**：焦点在音乐 iframe 时顶层收不到鼠标事件，右键/滚轮/↑↓ 处理必须在顶层与 iframe 各挂一份。
5. **首帧模式不一致**：必须宿主注入 `__AM_MODE`，否则启动先按 TV 渲染会闪一下光标。
6. **端口冲突**：单实例互斥（含 TV 版），避免复用到旧实例服务。
7. **↑↓ 改音量后的键盘导航**：Windows 模式上下移动依赖鼠标 hover，纯键盘用户只能左右移动，属已确认取舍。
8. **宿主层不可在云电脑验证**：全局钩子、光标、窗口、F11、真实音量需回 Windows 机器编译后人工验收；网页层在云电脑 CDP 验证（音量走 stub）。
9. **`dist/launcher.cs` 旧稿**：Windows 机器上的打包用 launcher 与仓库 `tools/launcher.cs` 有差异，编译前先 diff 对齐。
10. **边界**：Alt+1/2 仅前台生效；多显示器时全屏到窗口所在屏；持久化文件损坏回退 `windows`。

## 7. 版本记录

- 2026-12-05：初版。默认 Windows、Alt+2 切 TV / Alt+1 切回、记住上次模式、系统标题栏、点 × 直接退出、单实例；左键=确定、右键=返回；TV 模式原样保留。
- 2026-12-05：定稿修订。① 焦点规则：鼠标 hover 到内容才显示焦点，离开内容不显示，键盘操作照常；② 滚轮改为滚内容（音乐主页货架及所有列表），不调音量；③ 音量改键盘 ↑↓（±2，静音按 ↑ 取消静音，↓ 到底即静音），Windows 模式 ↑↓ 专职音量、焦点上下移动交给鼠标、←→ 保留；④ 音乐卡片菜单=长按左键 600ms；⑤ 桌面顶层右键=回到音乐；⑥ 全屏 Esc=返回；⑦ Ctrl+滚轮不特殊处理；⑧ idle 计入鼠标活动；⑨ 设置视图逐个接右键返回；⑩ 已打开应用重复点击忽略；⑪ 单实例含 TV 版互斥、发布命名带 Orange；⑫ 新增 `?input=` 调试参数供回归。
- 2026-12-05：用户最终拍板。**F11 继续禁用**（不做 F11 全屏，最大化走标题栏）；**Ctrl+R/F5 禁止刷新**（网页层拦截，`server.js` 心跳看门狗不做任何改动，原破例取消）；**Esc 固定 = 返回**，无全屏特例。
- 2026-12-05：**屏保唤醒**定为键盘任意键 / 鼠标移动 / 点击 / 滚轮均可退出屏保回主桌面，唤醒那次点击/滚轮不穿透；`?input=tv` 回归参数确认采用；宿主层（钩子/光标/窗口/真实音量）现阶段不验证，回头在用户自己 Windows 电脑上验收。
- 2026-12-05：**模式切换改为重启应用**（用户拍板，取代热切换）：Alt+2 进 TV 重启一遍、Alt+1 回 Aerial 面板重启一遍，切换会停止播放；删除运行时 WebMessage 同步与 `onChange`，只保留启动注入 `__AM_MODE`；无宿主时网页 Alt+1/2 写 localStorage 后 reload。磁贴交互再次确认从简：单击进入、右键返回；发布命名带 Orange 区分确认。
