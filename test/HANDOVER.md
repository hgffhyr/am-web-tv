# 测试接手说明（HANDOVER）

项目：`am-web-tv`（Aerial 风格 TV 主页 + Apple Music 页），纯 web、无构建。

## 一、起环境（三个进程，缺一不可）

```bash
# 1) 站点本体（8787）
cd am-web-tv && node server.js

# 2) 替身 API（8790）：/json/nm/state、/json/home、/json/search 等，避免依赖真实网易云与登录态
cd am-web-tv/test && python3 test/stub_proxy.py

# 3) 无头 Chromium（9337），入口走替身代理
chromium --headless=new --remote-debugging-port=9337 \
  --remote-allow-origins=* --user-data-dir=/tmp/cdp-e2e \
  "http://127.0.0.1:8790/"
```

依赖：`pip install websocket-client`（脚本里已用 `skip_utf8_validation=True` 规避 SIGSEGV）。

## 二、跑用例（一次只跑一个）

| 脚本 | 条数 | 作用 |
| --- | --- | --- |
| `test/e2e_cdp.py` | 24 | 历史 bug 回归（主页推入/缩回、编辑态、切换器、音乐页返回语义、搜索结果、资料库落点…） |
| `test/e2e_contracts.py` | 53 | 四份契约 md 逐条覆盖（shell / music / focus / scroll） |
| `test/stress.py --rounds 1` | 1 轮 | 全链路走查 + 堆/节点采样 |
| `test/monkey.py --n 300` | — | 随机按键，查结构冻结、无焦点、空白页 |
| `test/probe_bugs.py` | — | 缺陷探针，对应 `jira/BUGS.md` 的 B1/B3/B4/B5/B6 |

**跑之前必须清场**，否则会出现大片假失败（两个进程抢同一个 Chromium）：

```bash
ps -eo pid,args --no-headers | awk '$2=="python3" && ($3=="e2e_cdp.py"||$3=="e2e_contracts.py"||$3=="stress.py"||$3=="./monkey.py") {print $1}' | xargs -r kill
```

不要用 `pkill -f remote-debugging-port`，会连当前 shell 一起杀。

## 三、本轮基线结果（2026-12-05，`main`）

- `e2e_cdp.py` 24 / 24 通过
- `e2e_contracts.py` 53 / 53 通过
- `stress.py --rounds 1` 1 轮 0 失败；堆 5552KB 持平，节点 297 / 236 持平

## 四、常见假失败

1. **改了 `public/app.js` / `style.css` 没改版本号**：`index.html` 里 `?v=` 必须递增（当前 `style.css?v=44`、`app.js?v=53`），`CDP.__init__` 虽已 `setCacheDisabled`，但 iframe 内的 `?v=` 仍决定加载哪个脚本。
2. **CDP 页面 URL 变成 `/?m=<seed>`**：说明 `monkey.py` 正在驱动同一页面，先停它。
3. **动画断言失败**：抓中间帧等待建议 0.10~0.13s，超过这个区间动画多半已结束（`document.getAnimations()` 为 0）。
4. **WebView2 / 启动器 / 8788 控制口 / splash / 鼠标钩子**：无头浏览器覆盖不到，见 `test/COVERAGE.md` 的「未覆盖」清单，需在装有 `AM-TV.exe` 的机器上手工验。

## 五、缺陷与用例的关系

新发现的问题先写进 `jira/BUGS.md`（编号 `TV-YYMM-NNN`，字段齐全，附证据截图路径），**由产品决定修不修**；决定修的条目修完后，再补一条对应用例，脚本进 `test/e2e_cdp.py`（历史 bug 回归），契约级断言进 `test/e2e_contracts.py`。
