# Windows 模式 · 测试环境

> 这个目录只放 **Windows 模式**（`input-windows`）的东西。TV 模式在 `../tv/`，别混着跑。

## 一、要起哪几个进程

| 顺序 | 进程 | 地址 | 说明 |
| --- | --- | --- | --- |
| 1 | `node server.js` | 8787 | 静态站 + JSON API + SSE；`AM_PORT` 可改 |
| 2 | `python3 test-script/stub_proxy.py` | 8790 | 测试替身 API，替掉网易云，跑用例都走这里 |
| 3 | headless Chromium | 9337 | CDP 端口，脚本从这里驱动页面 |

起 Chromium 的命令（缺参数会崩，别省）：

```bash
chromium --headless=new --disable-gpu --no-sandbox --disable-dev-shm-usage \
  --remote-debugging-port=9337 --remote-allow-origins='*' \
  --user-data-dir=/tmp/cdp-$RANDOM "http://127.0.0.1:8790/"
```

确认在线：`curl --noproxy '*' http://127.0.0.1:8787/json/ping`、`curl --noproxy '*' http://127.0.0.1:9337/json/version`。

## 二、Windows 模式怎么进

- **默认就是 Windows 模式**，不用加参数。
- 想强制指定：地址加 `?input=windows`。
- 宿主侧还会注入 `window.__AM_MODE`，保证首帧就是对的。

## 三、怎么跑

```bash
cd <仓库根>
python3 test-script/win/win_mode_cases.py      # 主用例 W-01～W-47
python3 test-script/win/win_input_test.py      # 输入专项 26 条（与上面部分重叠，回归用）
python3 test-script/win/keke_tile_test.py      # 可可兔磁贴 8 条
```

输出格式：`ok/FAIL/MAN`，末尾汇总「通过 / 失败 / 人工」。`MAN` 是宿主行为，云电脑验不了，必须在 Windows 机器上人工过。

## 四、用例在哪

- 本目录 `TESTCASES.md`：W-01～W-47 全表（Windows 模式唯一依据）。
- 公共部分（两套都要过）：`../TESTCASES_WIN_TV.md` 的 P-01～P-06。
- 全量历史问题索引：`../USER_TESTPOINTS.md`。

## 五、脚本在哪

| 脚本 | 覆盖 | 条数 |
| --- | --- | --- |
| `win_mode_cases.py` | W-01～W-47（按编号打点） | 47 个编号，可自动化约 30 |
| `win_input_test.py` | 输入模式专项（模式/悬停/左右键/长按/空格/拦截/滚轮） | 26 |
| `keke_tile_test.py` | 可可兔磁贴存在/不内嵌/外部打开/暂停音乐 | 8 |
| `../_cdp.py` | 共用 CDP 工具（连接、求值、鼠标、按键、断言收集） | — |
| `../e2e_contracts.py` | 契约 53 条（两套通用） | 53 |

## 六、Windows 模式专属注意

1. 光标必须常显，脚本里断言 `body` 没有 `nocursor`。
2. 悬停即焦点是 **严格 hover**：指针不在元素上就没有焦点，禁止自动吸附。
3. Win 键放行后：掉焦点立刻清焦点，点回窗口的第一次点击只恢复焦点、不打开应用。
4. 屏保默认 1 分钟，且只有 Aerial 前台静止才进。
5. 宿主相关（最大化、藏任务栏、Alt+2 重启、可可兔独立窗口）全部人工，脚本只打 `MAN` 占位，不假装通过。
