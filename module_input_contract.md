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
| `public/home.html` | 模式接收与应用、右键=返回、滚轮=音量、磁贴长按左键菜单、Windows 模式不再加 `nocursor`、F11 拦截按模式放行 |
| `public/app.js` | 音乐页模式接收与应用、右键=返回、滚轮=音量、Windows 模式不自动藏光标、F11 拦截按模式放行 |
| `public/index.html` | F11 拦截按模式放行 |
| `public/style.css` | Windows 模式可点元素 `cursor:pointer`（仅新增 `html.input-windows` 作用域下的规则） |
| `module_input_contract.md` | 本文档 |

只读不可修改（本模块不动）：

- `public/focusfsm.js`、`public/scroll-engine.js`、`public/tvkey.js`
- `server.js`（复用现有 `/json/volume`，不新增接口）
- `tools/volume.ps1` / `volume-core.ps1` / `volume-daemon.ps1`
- `netease/**`

**TV 模式的现有行为一行不改**：所有 Windows 模式逻辑必须是新增分支，TV 路径保持原样。

## 3. 对外暴露

### 3.1 模式定义

| 模式 | 值 | 说明 |
| --- | --- | --- |
| Windows | `"windows"` | 本分支默认。桌面鼠标键盘交互 |
| TV | `"tv"` | 现有全部行为（藏光标、吞鼠标、锁键、无边框全屏、方向键导航） |

### 3.2 模式切换

| 操作 | 效果 |
| --- | --- |
| `Alt+2` | 切到 TV 模式 |
| `Alt+1` | 切回 Windows 模式 |

- 切换由**宿主全局键盘钩子**处理（TV 模式下网页收不到键），仅 Aerial 窗口前台时生效。
- **热切换**：不刷新页面、不断音乐、不重启服务。
- 无宿主（纯浏览器开发调试）时，网页自行监听 Alt+1/Alt+2 兜底；以 `window.chrome.webview` 是否存在判断有无宿主。
- **持久化**：宿主写 `%LOCALAPPDATA%\AM-TV\input-mode.txt`（内容 `windows` 或 `tv`），启动读取，缺省 `windows`。
- 首帧一致：宿主用 `AddScriptToExecuteOnDocumentCreated` 注入 `window.__AM_MODE`，页面第一帧即按正确模式渲染。
- 运行时同步：宿主 → 顶层 `home.html`（WebView2 WebMessage / ExecuteScript），顶层 `postMessage` 转发 `#appFrame` / `#toolFrame`。

### 3.3 消息协议（宿主 → 网页，顶层 → iframe）

```json
{ "type": "am-input-mode", "mode": "windows" }
```

`mode` 取值仅 `"windows"` / `"tv"`。

### 3.4 网页层接口（新增，挂 `window.InputMode`）

| 函数 | 入参 | 返回值 | 说明 |
| --- | --- | --- | --- |
| `InputMode.get()` | 无 | `string`：`"windows"` / `"tv"` | 当前模式 |
| `InputMode.isWindows()` | 无 | `boolean` | 是否 Windows 模式 |
| `InputMode.apply(mode)` | `mode: string` | `void` | 应用模式：切 `html.input-windows` class、光标、F11 拦截开关；不持久化 |
| `InputMode.onChange(cb)` | `cb: function(mode:string)` | `void` | 注册模式变化回调 |

调用示例：

```js
if (window.InputMode && InputMode.isWindows()) { /* Windows 模式分支 */ }
```

### 3.5 Windows 模式鼠标行为（仅两条 + 滚轮）

| 输入 | 行为 | 实现口径 |
| --- | --- | --- |
| 左键 | = 确定（Enter） | 沿用现有 click 激活路径：点磁贴打开、点歌播放、点按钮执行、点 tab 切换 |
| 右键 | = 返回（Escape/Backspace） | `contextmenu` → `preventDefault()` + 走各页面现有 back 路径（关弹层 → 返回上级 → 退回桌面）；不弹系统菜单 |
| 滚轮 | = 系统音量 | 见 3.6；**不接 ScrollEngine，不滚列表** |
| 长按左键 600ms（仅桌面磁贴） | 呼出磁贴编辑菜单 | 对齐 TV 长按 Enter；TV 模式的"右键=菜单"保留不变 |

### 3.6 滚轮调音量规则

- 复用现有通道：`GET /json/volume?level=n`（`server.js` → `tools/volume.ps1` → Core Audio，改 Windows 系统主音量）。
- **每一格（`deltaY` 归一化 120）= ±2**，滚 5 格 = ±10；无加速、无惯性。
- 单次 wheel 事件增量限幅 ±2，触控板高频小步长事件按比例累积，内部浮点累计后取整。
- 目标音量夹取 `0–100`。
- 写接口节流 ≤ 1 次/100ms，期间增量合并，避免每格都起一次请求。
- 生效范围：Windows 模式下所有页面（桌面、音乐 iframe、工具 iframe）。
- 显示轻量音量提示（当前音量百分比，约 1.5s 自动消失），复用现有提示样式，不新增面板。

### 3.7 Windows 模式其余已定行为

- 光标常显，可点元素手型；不自动藏光标（含播放页）。
- 键盘完全恢复：方向键/Enter/Esc 照常用；F11、Win 键、Ctrl+Alt+Tab 等系统键不拦截；WebView2 浏览器快捷键放行。
- 窗口：系统标题栏（可拖动/最小化/最大化/关闭），默认最大化，F11 切全屏；切回时记忆窗口位置尺寸。
- 点 × = 直接退出（音乐停、后台服务一起退）；最小化 = 后台继续播放。
- 单实例：重复启动只唤起已有窗口（防 8787/3000/8788 端口混用）。
- 不做：滚轮滚动列表、hover 特效、系统右键菜单、托盘、文本选择放开、Tab 焦点改造。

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
| scroll 模块 | `module_scroll_contract.md`（main @2292a05 版） | 仅声明：滚轮**不**接入 ScrollEngine |
| 音量通道 | `server.js` `/json/volume` + `tools/volume.ps1` | 滚轮调音量复用，接口不动 |
| 遥控器按键层 | `public/tvkey.js` | 不改；音量键 ±5 行为保留 |

## 6. 修改范围、风险点、边界条件

修改范围：见第 2 节文件表；不改公共配置、不改 `server.js` 接口、不改 TV 路径。

风险点与对策：

1. **TV 模式回归**：所有新逻辑必须包在 Windows 分支；交付前跑通现有 e2e（24 条，TV 键盘流）。
2. **切换不能刷新页面**：刷新会断音乐并触发 `server.js` 心跳看门狗自杀。
3. **iframe 焦点**：焦点在音乐 iframe 时顶层收不到鼠标事件，右键/滚轮处理必须在顶层与 iframe 各挂一份。
4. **首帧模式不一致**：必须宿主注入 `__AM_MODE`，否则启动先按 TV 渲染会闪一下光标。
5. **端口冲突**：单实例互斥，避免 Windows 版复用到 TV 版实例的服务。
6. **宿主层不可在云电脑验证**：全局钩子、光标、窗口行为需回 Windows 机器编译后人工验收；网页层在云电脑 CDP 验证。
7. **`dist/launcher.cs` 旧稿**：Windows 机器上的打包用 launcher 与仓库 `tools/launcher.cs` 有差异，编译前先 diff 对齐。
8. **边界**：Alt+1/2 仅前台生效；切 TV 时保留当前焦点；切回 Windows 时光标移到屏幕中心；多显示器时全屏到窗口所在屏。

## 7. 版本记录

- 2026-12-05：初版。与用户逐条确认：默认 Windows、Alt+2 切 TV / Alt+1 切回、记住上次模式、系统标题栏、点 × 直接退出、单实例；鼠标左键=确定、右键=返回、滚轮=系统音量（一格 ±2，5 格 ±10，无加速）；磁贴编辑菜单改为长按左键 600ms；TV 模式原样保留。
