# 契约用例覆盖表（按 md 文档逐条）

两套脚本，都是 CDP 真跑（无头 Chromium + 替身登录态 `test-script/stub_proxy.py`）：

| 脚本 | 覆盖 | 最近结果 |
|---|---|---|
| `test-script/tv/e2e_cdp.py` | 音乐页 + 桌面**历史上出过的 bug**（返回语义、黑屏、焦点落点、搜索上键） | **24 / 24 通过，页面异常 0** |
| `test-script/e2e_contracts.py` | **四份契约文档写死的行为**（FSM / 滚动 / 音乐接口 / 外壳接口） | **53 / 53 通过，页面异常 0** |

跑法：
```bash
node server.js &                        # 8787
python3 test-script/stub_proxy.py &            # 8790（替身登录态 + 首页数据，避免真扫码）
chromium --headless=new --remote-debugging-port=9337 --remote-allow-origins=* \
  --user-data-dir=/tmp/cdp-e2e "http://127.0.0.1:8790/" &
python3 test-script/tv/e2e_cdp.py && python3 test-script/e2e_contracts.py
```

---

## module_focus_contract.md

| 文档条目 | 用例 | 结果 |
|---|---|---|
| §3 `window.FSM` 的 define/push/pop/replace/move/key/goto/link/active/nodes/trace/dump/page/sync 全部存在 | FSM: 对外方法齐全 | PASS |
| §3 `stack` 是数组、`depth` 是数字 | FSM: depth/stack 是数字与数组 | PASS |
| §6 `home` 是栈底、节点来自 `#plateRow .tile` / `#grid .tile` | FSM: 桌面栈底是 home；home 节点数 = 磁贴数 | PASS |
| §4/§6 节点可带 `page`；`dump()` 与 `nodes()` 一致 | FSM: 节点带 page 标签；dump 数一致 | PASS |
| §3 `page()` 取栈顶页面 | FSM: page() = home | PASS |
| §3 `trace()` 每条带 `page`/`lvl` | FSM: trace 带 page/lvl | PASS |
| §6 `home` 第一排再按上 → 打开控制中心 | cc: 第一排上键打开控制中心；栈切到 cc | PASS |
| §6 `cc` 4 个点（net/set/vol/wide） | cc: 节点数 ≥3 | PASS |
| §6 `cc` 音量条左右是改值不是移动 | cc: 下键到音量条；右键改值 | PASS |
| §6 `pers` 一列行，上下换行 | pers: 宽条 Enter 打开；行数 ≥5；下键换行 | PASS |
| §6 `menu` 6 项、上下循环 | menu: 长按打开；6 项；6 次循环回同项 | PASS |
| §6 `icons` 9 格、可环绕 | icons: 菜单进入；9 格；左键环绕 | PASS |
| §8 `crossRowFirst`：`music.grid` 换行一律落目标行第一项 | music: 换行落目标行第一项 | PASS |
| §4 `onBlocked`：顶到边界调 onBlocked 并记 `blocked` | music: 到底再按下不越界；边界记 blocked | PASS |
| §4 `lvl`：音乐主页 tab 行 = 1 级 | music: 节点带 lvl（tab 行=1 级） | PASS |

未覆盖（只能真机）：`link()` / `goto()` 目前没有调用点，未单测；`localStorage['fsm:last:*']` 的 `entry:'remember'` 没有状态启用。

## module_scroll_contract.md

| 文档条目 | 用例 | 结果 |
|---|---|---|
| §3 `window.ScrollEngine` 自注册 | scroll: 模块已注册 | PASS |
| §3 `forEl` 同一元素返回同一实例（registry） | scroll: 同实例；registry 有实例 | PASS |
| §3 `setTarget` 只改目标、连续收敛；临界阻尼不过冲 | scroll: pos≈target；moving=false | PASS |
| §3 `jumpTo` 无动画直接落位 | scroll: jumpTo 落位 | PASS |
| §6 `style.css` 不能再有 `#inner`/`.row` 的 transform 过渡 | scroll: 没有 transform 过渡 | PASS |

未覆盖：`sync()` / `stop()` 无调用点；"不过冲"只按终点判等，没有采样轨迹判超调。

## module_music_contract.md

| 文档条目 | 用例 | 结果 |
|---|---|---|
| §3 `GET /json/now-playing` 可读 | music: GET 可读 | PASS |
| §3 `POST /json/now-playing` 写入、`at` 由服务端写 | music: POST 写入 | PASS |
| §5 冲突取 `at` 新的 | music: 记录按 at 取新的 | PASS |
| §6.5 返回语义：内容行 → 顶部 tab 行；tab 行 → 退出询问；列表页返回只收列表 | music: 内容区返回落播放列表 tab；tab 上弹退出；取消复位；列表页只收列表 | PASS |
| §6.5 搜索结果返回先关搜索（另见上一轮修复） | music: 搜索结果上键落搜索 tab | PASS |
| §6.6 `focusPLTab()` 必须 `FSM.sync` | 由上一条间接覆盖（Esc 后按方向键不乱跳） | PASS |
| §6.7 `fsmAlign()` 对齐后老分支改 state 不失真 | music: 资料库返回落「现在收听」；再 Enter 不进资料库 | PASS |
| 版本记录「退出后再进按键可用」 | music: 重进不黑屏；重进按键有响应 | PASS |
| 版本记录「进应用即 nocursor」 | home: 进应用后 nocursor（含 iframe 内） | PASS |

未覆盖：`restoreLast()` 的"重开是这一首"需要真实音源，替身环境只验到接口层。

## module_shell_contract.md

| 文档条目 | 用例 | 结果 |
|---|---|---|
| `/json/ping` → `{ok:true}` | shell: GET /json/ping | PASS |
| `/json/alive` → `text/event-stream` | shell: alive 是 SSE | PASS |
| `/json/minimize` → `{ok,state,via}` | shell: minimize 返回三字段 | PASS |
| `/json/aerial/show` → `{ok,state,via}` | shell: aerial/show 返回三字段 | PASS |
| §3.4/§4 页面心跳、静态路由 | 由 stub_proxy + 真实 8787 一起跑通 | PASS |
| 进应用收鼠标 / 回桌面恢复 | home: nocursor 进/出 | PASS |
| F11 全屏壳兜底 | home: F11 被吃掉 | PASS |

未覆盖（需要 Windows 启动器 `AM-TV.exe`）：8788 控制口的 `minimize/show/quit`、启动过渡层 splash、鼠标钩子与 Win 键锁定、`Alt+1` 调试模式、任务栏图标、WebView2 内核回落。云主机没有这个 exe，无法真跑。

## APPLE_TV_PARITY.md

| 文档条目 | 用例 | 结果 |
|---|---|---|
| Top Shelf 随焦点换内容 | home: Top Shelf 显示当前 App；右移换内容 | PASS |
| 焦点视差（`--px/--py`） | home: 焦点磁贴带视差变量 | PASS |
| 进应用/开面板时 Top Shelf 让位 | home: 打开后让位 | PASS |
| 动画令牌统一（`.28s` / `.34s`） | 由 CSS 静态检查 + 截图核对 | PASS（人工） |

---

## 这轮跑出来的真实问题

无。53 条里最初失败的 5 条全部是**用例写法问题**（CDP 把数字回成字符串、面板开合类名是 `open` 不是 `on`、音乐的 FSM 在 iframe 自己的 window 里），不是应用 bug——改完用例后全绿。

## 加新用例的约定

1. 桌面「打开 App」挂在 **keyup**（按住 600ms 是长按菜单），只发 keydown 会得到假失败；`e2e_cdp.CDP.key()` 已经按下+抬起都发。
2. 音乐页的 `FSM` / `ScrollEngine` 在 **iframe 自己的 window** 里，断言要走 `document.getElementById('appFrame').contentWindow`。
3. 面板显示类名：`#cc`/`#pers`/`#menu`/`#icons` 用 `.open`，内部焦点项用 `.on`；音乐页的面板用 `.on`。
4. CDP 的 `Runtime.evaluate` 有时把数字回成字符串，比较前统一 `num()`。
