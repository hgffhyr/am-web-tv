# TV 模式 · 测试环境

> 这个目录只放 **TV 模式**（`input-tv`）的东西。Windows 模式在 `../win/`，别混着跑。

## 一、要起哪几个进程

和 Windows 模式完全一样（同一套后端与替身，不用改）：

| 顺序 | 进程 | 地址 |
| --- | --- | --- |
| 1 | `node server.js` | 8787 |
| 2 | `python3 test-script/stub_proxy.py` | 8790 |
| 3 | headless Chromium（`--disable-gpu --no-sandbox --disable-dev-shm-usage`） | 9337 |

## 二、TV 模式怎么进

- 脚本里一律带 `?input=tv` 强制，**不依赖上次记忆的模式**（否则会和 Windows 套串台）。
- 实机上：主界面按 `Alt+2`，重启后进 TV；`Alt+1` 仍是调试模式，不参与切换。

## 三、怎么跑

```bash
cd <仓库根>
python3 test-script/tv/tv_mode_cases.py                 # 主用例 T-01～T-21
APP_BASE="http://127.0.0.1:8790/?input=tv" \
  python3 test-script/tv/e2e_cdp.py                     # TV 主干回归 24 条
```

## 四、用例在哪

- 本目录 `TESTCASES.md`：T-01～T-21 全表（TV 模式唯一依据）。
- 公共部分：`../TESTCASES_WIN_TV.md` 的 P-01～P-06。
- 全量历史问题索引：`../USER_TESTPOINTS.md`。

## 五、脚本在哪

| 脚本 | 覆盖 | 条数 |
| --- | --- | --- |
| `tv_mode_cases.py` | T-01～T-21（按编号打点） | 21 |
| `e2e_cdp.py` | TV 主干：返回语义、焦点落点、退出闪帧、搜索上键 | 24 |
| `../e2e_contracts.py` | 契约 53 条（两套通用） | 53 |
| `../probe_bugs.py` / `probe_reenter.py` / `probe_push.py` | 历史边界探针 | — |

## 六、TV 模式专属注意

1. 光标隐藏、鼠标事件在**前台时被宿主全部吞掉**——网页层测不了"被吞"，这类只打 `MAN`。
2. 焦点只由方向键决定，**悬停不参与**。
3. 空格在 TV 模式不生效（播放/暂停走 Enter 与播放键）。
4. 可可兔磁贴在 TV 模式**整块隐藏**，焦点不许落上去。
5. 屏保按时间口径触发，**不看窗口焦点**（否则遥控场景永远等不到屏保）。
6. 退出到桌面不许闪一帧音乐主页（`#stage` 全程透明）。
