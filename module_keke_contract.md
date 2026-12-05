# module_keke_contract.md

## 1. 模块名称、所属分支、负责对话

- 模块名称：**keke（可可兔 keke2.app 外部应用入口）**
- 所属分支：`feature/aerial-for-windows-orange`
- 负责对话：Aerial for Windows Orange 模式改造对话（本对话）
- 基线：`main` @ `2292a05`（**main 不动，本模块只在 orange 分支**）

## 2. 职责范围

在 Aerial 桌面新增一个「可可兔」应用磁贴。点击后**不内嵌**，由宿主开一个自己的窗口做顶层跳转，网页原样跑。

负责文件（可修改）：

| 文件 | 改动内容 |
| --- | --- |
| `public/home.html` | `apps` 增加 `{name:'可可兔', action:'external', href:'https://keke2.app'}`；`ICONS.keke` 兔子图标；`openApp` 增加 `action:'external'` 分派；新增 `openExternal(url,name)` |
| `tools/launcher.cs` | 新增 `OpenExternalSite()` / `ExternalAllowed()` / 外部站点窗口（独立 `Form` + `WebView2` 顶层导航）；主窗口 `WebMessageReceived` 接 `am-open-external|` 协议；复用主窗口的 `CoreWebView2Environment` |
| `test-script/win/keke_tile_test.py`（新建） | 磁贴存在 + 点击走外部打开的 CDP 用例 |
| `module_keke_contract.md` | 本文档 |

只读不可修改：

- `server.js` —— **本模块不改 server**：走 WebView2 `postMessage` 宿主桥，不新增 HTTP 接口（避免动公共文件、避免与心跳看门狗纠缠）。
- `public/app.js`、`public/input-mode.js`、`public/focusfsm.js`、`public/scroll-engine.js` —— 不涉及。
- `netease/**`。

## 3. 对外暴露

### 3.1 桌面应用项（`public/home.html` 的 `apps`）

```
{ name:'可可兔', color:['#4a2f8f','#160a38'], icon:'keke',
  href:'https://keke2.app', action:'external', windowsOnly:true }
```

- `windowsOnly:true`：**TV 模式（遥控器模式）里整块隐藏**。原因：TV 模式系统光标是被藏起来的（`ShowCursor(false)`），可可兔是要用鼠标点的网页，放进去只会误按然后卡住。过滤发生在 `apps` 定义之后、`build()`/焦点表之前，用 `splice` 摘掉，后续所有代码自动按过滤后的列表走。
- TV 模式隐藏口径是用户明确要求；TV 版的可可兔接入"还没弄好，先不管"。

- `action:'external'`：这是本模块新增的第三种 action（原有 `view` / `href`(iframe) / `minimize` 不变）。
- 磁贴顺序放在「Windows 桌面」之前，`apps[0]` 仍是 Apple Music（不影响默认焦点与既有 e2e）。

### 3.2 宿主消息协议

页面 → 宿主（`window.chrome.webview.postMessage`，**纯字符串**，宿主不引 JSON 库）：

```
am-open-external|<url>|<显示名>
```

宿主 → 页面：无回执（失败只打日志 + 弹提示，页面不阻塞）。

### 3.3 宿主行为（`OpenExternalSite`）

- 域名白名单：`keke2.app` / `*.keke2.app` / `keke1.app` / `*.keke1.app`，**只允许 https**；白名单外直接拒绝并 toast，不打开任何窗口。
- 首次打开：新建 **无边框全屏** `Form`（`Bounds = Screen.PrimaryScreen.Bounds`，前台时收起任务栏，与 Aerial 主界面同一套沉浸口径）+ `WebView2`，**顶层导航**（不是 iframe），因此不受 `X-Frame-Options` / `CSP frame-ancestors` 影响。
- 退出：无标题栏，靠 **`Ctrl+W`** 或系统 `Alt+F4` 关窗；进入时右下角 1.4s 提示「可可兔 · 全屏 · Ctrl+W 关闭」。
- 已开过：复用同一个窗口，`Navigate` 新地址并置前（不叠窗口）。
- 关窗：回到 Aerial 主窗口（用 `RaiseWindow` 抢前台，`Activate` 常被系统前台锁拒）；Windows 模式下重新收起任务栏（沉浸口径不变）。**音乐保持暂停，不自动续播**（用户口径）。
- 站内弹窗（`NewWindowRequested`）：在当前外部窗口里打开，不丢给系统浏览器。
- 标题：跟随文档标题，形如 `<页面标题> · 可可兔`。
- 打开失败（`NavigationCompleted.IsSuccess == false`）：弹「用系统默认浏览器打开吗？」，选是则 `Process.Start(url)` 兜底。
- 环境复用：外部窗口必须用主窗口那份 `CoreWebView2Environment`（同一 user-data-folder 一个进程只能有一套环境），主窗口初始化时存到 `wv2env`。

## 4. 全局变量

| 变量 | 位置 | 含义 | 权限 |
| --- | --- | --- | --- |
| `ICONS.keke` | `home.html` | 兔子剪影图标（内联 SVG） | 本模块可写 |
| `wv2env` | `launcher.cs` | 主窗口的 `CoreWebView2Environment`，供外部窗口复用 | 本模块可写 |
| `extForm` / `extWeb` | `launcher.cs` | 外部站点窗口与其 WebView2（单例，复用不叠加） | 本模块可写 |

既有全局变量不读不改。

## 5. 依赖清单

| 依赖 | 契约 / 位置 | 依赖内容 |
| --- | --- | --- |
| shell 模块 | `module_shell_contract.md` | 桌面磁贴结构 `.tile` / `data-name` / `focusables` / `openApp` 分派；本模块只在 `openApp` 里加一个分支，不改既有进出动画 |
| input 模块 | `module_input_contract.md`（orange 分支版） | 左键单击=确定、悬停即焦点；可可兔磁贴自动获得这些交互，无需额外接入 |
| 宿主窗口/按钮 | `tools/launcher.cs` | `baseDir`、`app.ico`、`DebugToast`、`IsWindowsMode()`、`aerialForm`、任务栏收起逻辑 |

## 6. 修改范围、风险点、边界条件

修改范围：见第 2 节。**不改 `server.js`、不改公共配置、不碰 main。**

风险点与对策：

1. **反嵌与 CDN 校验**：`keke2.app` 301 → `www.keke1.app`，且带 `Protected by cdndefend` 浏览器校验。`curl` 只能拿到 301，真页面必须浏览器跑 → 所以不内嵌、走 WebView2 顶层导航；若仍被拦，兜底「用系统默认浏览器打开」。
2. **WebView2 环境唯一性**：同一 user-data-folder 在一个进程内只能创建一套环境；外部窗口必须复用 `wv2env`，否则 `EnsureCoreWebView2Async` 直接抛错（窗口白屏）。
3. **白名单硬约束**：页面传来的 URL 一律校验域名与协议，防止桌面被注入了任意链接就能拉起窗口。
4. **窗口与主窗口同一套沉浸口径**：无边框全屏 + 前台收起任务栏；离开前台（Alt+Tab）任务栏回来，关窗后 Aerial 重新收起；外部窗口开着时主窗口 `Deactivate` 也会让任务栏回来，符合"沉浸只在 Aerial 前台"的口径。
5. **不共享 cookie 隔离**：外部站点用同一个 user-data-folder，登录态和 Aerial 共享同一套 WebView2 配置（不是独立 profile）；如需隔离要另开 folder（本轮不做）。
6. **未验证**：宿主层 C# 未编译（云电脑无 csc），外部窗口与站点实际能否通过 cdndefend 校验、视频能否播放，必须回 Windows 机器验收。
7. **边界**：`action:'external'` 只对白名单域名生效；非白名单站点会在 toast 里被拒，不会静默什么都不做。

## 7. 版本记录

- 2026-12-05：**TV 模式隐藏磁贴（用户口径）**：TV 模式不显示可可兔，只有 Windows 模式才有；`windowsOnly` 标记 + 定义后立即过滤。验证：`keke_tile_test.py` 8/8（Windows 有、TV 无）。
- 2026-12-05：**窗口形态定稿（用户口径）**：外部站点窗口也做全屏沉浸（无边框铺满 + 前台收任务栏），`Ctrl+W` 关闭；屏保规则同步为"Aerial 主界面在前台且静止才进屏保"。TV 模式下点可可兔的可用性问题按用户口径**不处理**；DRM/付费片源不可播按用户口径**不处理**。
- 2026-12-05：初版。名称按用户更正为「可可兔」（keke2.app，视频站）；磁贴 + `action:'external'` + 宿主独立窗口顶层跳转；站点 301 到 `www.keke1.app`，白名单两个域都放；不动 `server.js`、不动 main。验证：`test-script/win/keke_tile_test.py` 6/6，`e2e_cdp.py` 24/24，`win_input_test.py` 22/22。
