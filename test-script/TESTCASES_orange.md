# 附录：Orange 实施记录与踩坑（**不是**用例依据）

> **看用例请去这两份，它们才是唯一依据：**
> - Windows 模式 → `test-script/win/TESTCASES.md`（W-01～W-47）+ `win/ENVIRONMENT.md`
> - TV 模式 → `test-script/tv/TESTCASES.md`（T-01～T-21）+ `tv/ENVIRONMENT.md`
>
> 这个文件为什么降级成附录：下面 A–H 组的条目和上面两份**说的是同一批行为**，两边都当"依据"就会出现改了一边忘另一边、两边对不上的情况。所以这里只保留**实施细节、踩坑、缺口**，不再作为验收清单，也不再数条数。

## A–H 组现在归谁

| 本文件旧分组 | 现在去哪 |
| --- | --- |
| A 模式判定与切换 | `win/TESTCASES.md` W-01～W-06 ／ `tv/TESTCASES.md` T-01、T-12 |
| B 鼠标 | `win/TESTCASES.md` W-07～W-15 |
| C 键盘 | `win/TESTCASES.md` W-16～W-27 |
| D 滚轮与焦点接力 | `win/TESTCASES.md` W-28～W-31 |
| E 屏保 | `win/TESTCASES.md` W-32～W-35 ／ `tv/TESTCASES.md` T-14～T-15 |
| F 可可兔 | `win/TESTCASES.md` W-40～W-47 ／ `tv/TESTCASES.md` T-13 |
| G TV 模式回归 | `tv/TESTCASES.md` T-01～T-20 |
| H 宿主 | `win/TESTCASES.md` 里标 `MAN` 的那些 |

## 0. 环境与跑法（已迁走，保留旧命令供对照）

| 件 | 命令 | 端口 |
| --- | --- | --- |
| 站点 | `node server.js` | 8787 |
| 数据替身 | `python3 test-script/stub_proxy.py` | 8790 |
| 无头浏览器 | `chromium --headless=new --disable-gpu --no-sandbox --remote-debugging-port=9337 --remote-allow-origins='*' --user-data-dir=/tmp/cdp-x http://127.0.0.1:8790/` | 9337 |

```bash
python3 test-script/win/win_input_test.py    # Windows 模式 26 条
python3 test-script/win/keke_tile_test.py    # 可可兔 8 条
python3 test-script/tv/e2e_cdp.py           # TV 行为回归 24 条（默认 Windows 下也要全过）
APP_BASE="http://127.0.0.1:8790/?input=tv" python3 test-script/tv/e2e_cdp.py   # 强制 TV 再跑一遍
```

最近一次结果（2026-12-05）：**win_input 26/26、keke 8/8、e2e 24/24（默认）、e2e 24/24（`?input=tv`）**。

---

## A. 模式判定与切换

| 编号 | 用例 | 步骤 | 预期 | 自动化 |
| --- | --- | --- | --- | --- |
| A1 | 默认是 Windows 模式 | 打开 `/` | `InputMode.get()==='windows'` | win_input `[1]` |
| A2 | html 带模式类 | 同上 | `<html>` 有 `input-windows` | win_input `[1]` |
| A3 | 样式已加载 | 同上 | 有 `link[href*=input-mode]` | win_input `[1]` |
| A4 | 光标不再被藏 | 同上 | `<body>` 无 `nocursor` | win_input `[1]` |
| A5 | `?input=tv` 强制 TV | 打开 `/?input=tv` | `InputMode.get()==='tv'`，无 `input-windows` | win_input `[7]` |
| A6 | Alt+2 单键互切（宿主） | Windows 下按 Alt+2 | 切 TV 并重启，重启后**直接进音乐** | 宿主 H1 |
| A7 | 再按 Alt+2 切回 | TV 下按 Alt+2 | 回 Windows 并重启，同样直接进音乐 | 宿主 H1 |
| A8 | 记住上次模式 | 切到 TV 后退出，再启动 | 仍是 TV | 宿主 H2 |
| A9 | Alt+1 仍是调试模式 | 按 Alt+1 | 行为与旧版一致（放行鼠标/Win 键），不切模式 | 宿主 H3 |

## B. 鼠标（Windows 模式）

| 编号 | 用例 | 步骤 | 预期 | 自动化 |
| --- | --- | --- | --- | --- |
| B1 | 指针在磁贴上出焦点 | 鼠标移到磁贴 | 该磁贴 `focused` | win_input `[2]` |
| B2 | 不在内容上无焦点 | 移到空白处 | 开 `hover-away`，无焦点环 | win_input `[2]` |
| B3 | 回到磁贴焦点回来 | 再移回磁贴 | `hover-away` 关闭 | win_input `[2]` |
| B4 | 左键确定 | 单击 Apple Music 磁贴 | 应用壳打开 | win_input `[3]` |
| B5 | 右键逐层退 | 点开卡片进详情，再右键 | 详情关闭，应用仍在 | win_input `[3]` |
| B6 | 主页顶层右键回桌面 | 在音乐主页空白处右键 | 应用壳关闭，回桌面 | win_input `[3]` |
| B7 | 长按 600ms 出菜单 | 按住磁贴 750ms | `#menu` 打开 | win_input `[3b]` |
| B8 | 长按后松手不进入 | 菜单出后松手 | 不进应用（click 被吞） | win_input `[3b]` |
| B9 | 已打开应用重复点击 | 应用壳开着再点同一磁贴 | 不重复进、不排队重进 | 宿主 H4 |

## C. 键盘（Windows 模式）

| 编号 | 用例 | 步骤 | 预期 | 自动化 |
| --- | --- | --- | --- | --- |
| C1 | 空格=播放/暂停（桌面） | 正文按空格 | 向音乐页转发一次 `am-toggle-play` | win_input `[3c]`、`[4]` |
| C2 | 输入框内空格不被抢 | 聚焦输入框按空格 | 不转发，正常输入空格 | win_input `[3c]` |
| C3 | Ctrl+R 被拦 | Ctrl+R | `defaultPrevented` | win_input `[5]` |
| C4 | Ctrl+P 被拦 | Ctrl+P | `defaultPrevented` | win_input `[5]` |
| C5 | Esc=返回 | 应用内按 Esc | 逐层返回，最外层回桌面 | e2e（TV 键位回归） |
| C6 | F11 不放行 | 按 F11 | 无全屏变化（WebView2 加速键已关 + 页面拦截） | 宿主 H5 |
| C7 | 方向键仍能导航 | 方向键移动焦点 | 焦点按 FSM 走，不抢鼠标焦点 700ms | e2e |

## D. 滚轮与焦点接力

| 编号 | 用例 | 步骤 | 预期 | 自动化 |
| --- | --- | --- | --- | --- |
| D1 | 音乐页滚轮滚内容 | 指针悬停货架后滚轮 | `#inner` 滚动目标变化 | win_input `[6]` |
| D2 | 指针下的卡片成为焦点 | 指针停在卡片上 | 该卡片 `focus` | win_input `[6]` |
| D3 | 桌面磁贴页滚轮不做事 | 桌面滚轮 | 无滚动、无焦点变化 | 同上逻辑（`P.onWheel` 未注册） |
| D4 | 指针在空白处滚动不产焦点 | 空白处滚 | 无焦点 | 人工抽查（headless 位移不稳定） |

## E. 屏保（用户口径：只在 Aerial 主界面前台静止时才进）

| 编号 | 用例 | 步骤 | 预期 | 自动化 |
| --- | --- | --- | --- | --- |
| E1 | 主界面静止到点进屏保 | 桌面不操作超过设定秒数 | 进屏保 | 宿主 H6 |
| E2 | 别的软件在前台不进屏保 | 切到记事本放 2 倍时长 | Aerial 不弹屏保 | 宿主 H6 |
| E3 | 可可兔全屏时后台不弹 | 可可兔开着放 2 倍时长 | Aerial 不弹屏保 | 宿主 H6 |
| E4 | 失焦瞬间收起已开的屏保 | 屏保开着时切走 | 屏保立刻收 | 宿主 H6 |
| E5 | 唤醒 | 屏保中点键/移鼠标/滚轮 | 回主界面，且这一下不穿透 | 宿主 H6 |

## F. 可可兔（keke2.app）

| 编号 | 用例 | 步骤 | 预期 | 自动化 |
| --- | --- | --- | --- | --- |
| F1 | Windows 模式有磁贴 | 看桌面 | 有「可可兔」 | keke `[1]` |
| F2 | 图标正常 | 检查 svg | `.ico svg path` 存在 | keke `[1]` |
| F3 | 点击走外部打开 | 单击磁贴 | 发出 `am-open-external|https://keke2.app|可可兔` | keke `[2]` |
| F4 | 不内嵌 | 点击后 | 应用壳不开（`appHost` 无 `on`） | keke `[2]` |
| F5 | TV 模式隐藏 | `?input=tv` | 磁贴列表里没有可可兔 | keke `[3]` |
| F6 | 宿主开全屏窗口 | Windows 下点磁贴 | 无边框铺满、任务栏收起 | 宿主 H7 |
| F7 | 关闭方式 | 在可可兔窗口按 Ctrl+W | 窗口关闭 | 宿主 H7 |
| F8 | 关窗回到 Aerial | 关闭后 | Aerial 回前台、任务栏再收起 | 宿主 H7 |
| F9 | 打开前暂停后台音乐 | 音乐在放时点磁贴 | 音乐暂停（不是切播放） | 宿主 H7 |
| F10 | 关窗后音乐保持暂停 | 关掉可可兔 | 音乐仍暂停（不自动续播） | 宿主 H7 |
| F11 | 白名单拒绝 | 构造非白名单 URL 调 `OpenExternalSite` | 不建窗口、只 toast | 宿主 H8 |
| F12 | 站点能真打开 | 打开磁贴 | 页面加载、可播视频 | 宿主 H9（受 CDN 校验影响） |
| F13 | 打不开的兜底 | 断网/被拦 | 弹「用系统默认浏览器打开吗」 | 宿主 H9 |

## G. TV 模式回归（不改旧行为）

| 编号 | 用例 | 步骤 | 预期 | 自动化 |
| --- | --- | --- | --- | --- |
| G1 | 桌面键位 | 方向/Enter/返回 | 与旧版一致 | e2e 24/24 |
| G2 | 进出应用动画 | 进音乐、返回桌面、再进 | 无闪帧、`#stage` 不透明度正确 | e2e |
| G3 | 列表/资料库/搜索返回落点 | 各层返回 | 落点与旧版一致 | e2e |
| G4 | 强制 TV 参数下同样全过 | `?input=tv` 跑 e2e | 24/24 | e2e |

## H. 宿主（只能在 Windows 机器上跑，云电脑无法覆盖）

| 编号 | 用例 | 预期 |
| --- | --- | --- |
| H1 | Alt+2 互切 + 重启直进音乐 | 切到另一模式并重启，起来在音乐页；切回同理 |
| H2 | 模式持久化 | `%LOCALAPPDATA%\AM-TV\input-mode.txt` 内容正确，重启后保持 |
| H3 | Alt+1 调试模式 | 与旧版一致（放行鼠标/Win 键），不切模式 |
| H4 | 重复点已打开的应用 | 不重进、不排队 |
| H5 | F11 / Win 键 | Windows 模式下不锁；TV 模式维持旧锁 |
| H6 | 屏保全套（E1–E5） | 只在 Aerial 前台静止时进；别的窗口/可可兔在前台不进；失焦即收 |
| H7 | 可可兔全屏窗口（F6–F10） | 铺满 + 收任务栏；Ctrl+W 关；关后回 Aerial 并再收任务栏；音乐暂停且不自动恢复 |
| H8 | 白名单 | 非 keke 域名被拒，不弹窗口 |
| H9 | 站点真实加载 | 能过 CDN 校验、能播放；不行时弹默认浏览器兜底 |
| H10 | 单实例 | 二次启动只唤起已有窗口；与 TV 版互斥（不能同时跑） |
| H11 | 独立安装包 | 安装目录/快捷方式带 Orange，不覆盖 TV 版 |

---

## 未自动化 / 已知缺口

1. **D4**（空白处滚轮不产焦点）：headless 下滚动位移不稳定，靠人工抽查。
2. **E 全组**：屏保时长 >60s，CDP 跑真实计时太慢，且焦点语义在 headless 下不可靠 → 全部放宿主人工。
3. **C6 / H 全组**：依赖 Win32 窗口、全局钩子、WebView2 真实运行时，云电脑无法覆盖。
4. `test-script/win/win_input_test.py` 里 `[3c]` 的两条用例通过"拦截 `postMessage` 计数"验证，不依赖外部音乐服务。
