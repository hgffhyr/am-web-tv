# 测试环境搭建（Testers · SETUP）

面向接手测试的同学：从零把环境跑起来，直到能跑 `test-script/` 下的用例。

## 0. 一句话结论

三个进程：**站点（8787）** + **替身 API（8790）** + **无头 Chromium（9337）**。三件套缺一件，用例必然失败。

## 1. 机器与依赖

| 项 | 要求 | 校验命令 |
| --- | --- | --- |
| OS | Linux（本仓库当前验证环境）或 Windows 11 + WSL2 | `uname -a` |
| Node.js | ≥ 18（当前验证 22.23.4） | `node -v` |
| Python | ≥ 3.10（当前验证 3.12.11） | `python3 -V` |
| Chromium / Chrome | 任意近期版本，需支持 `--headless=new` 与 CDP | `chromium --version` |
| Python 包 | `websocket-client` | `python3 -c "import websocket;print(websocket.__version__)"` |
| 端口 | 8787 / 8790 / 9337 空闲 | `ss -lntp \| grep -E '8787\|8790\|9337'` |

安装依赖：

```bash
sudo apt-get install -y nodejs chromium        # 已装可跳过
pip install websocket-client
```

## 2. 拿代码

```bash
git clone https://github.com/hgffhyr/am-web-tv.git
cd am-web-tv
```

> `netease/node_modules/` 已随仓库带上（网易云 API 依赖），不需要 `npm install`。项目本身没有 `package.json`、没有构建步骤。

## 3. 起三件套

### 3.1 站点本体（8787）

```bash
node server.js
# 换端口：AM_PORT=8788 node server.js
```

启动成功标志：终端打印监听地址；`curl -s -o /dev/null -w '%{http_code}' http://127.0.0.1:8787/` 返回 `200`。

> `server.js` 有心跳看门狗：页面既不发 ping、也没有 SSE 连接，超过 3 秒会自杀。**所以不要只起服务不开页面**——用浏览器或测试脚本打开一个页面即可保活。

### 3.2 替身 API（8790）

```bash
cd test-script && python3 stub_proxy.py
```

它做两件事：把 `/`、`/music` 转成 `public/home.html`、`public/index.html`；把登录态、首页货架、搜索换成固定假数据（`/json/search?q=zz…` 返回空结果，用来测空状态）。**测试一律走 8790，不走 8787**，否则会打到真实网易云、需要登录态，结果不可复现。

### 3.3 无头 Chromium（9337）

```bash
chromium --headless=new --remote-debugging-port=9337 \
  --remote-allow-origins='*' --user-data-dir=/tmp/cdp-e2e \
  --disable-dev-shm-usage --no-first-run \
  "http://127.0.0.1:8790/"
```

校验：`curl -s http://127.0.0.1:9337/json | head -c 200` 能返回 JSON 里的 `webSocketDebuggerUrl`。

> `--remote-allow-origins='*'` 不能省，否则 WebSocket 握手被拒。
> `--user-data-dir` 用固定目录，避免每轮都新建 profile 拖慢启动。

## 4. 跑一遍确认环境 OK

```bash
python3 test-script/tv/e2e_cdp.py        # 期望：通过 24 / 24
python3 test-script/e2e_contracts.py  # 期望：通过 53 / 53
```

两项都过，环境就算搭好了。

## 5. 跑之前必须清场

两个测试进程会抢同一个 Chromium 页面（URL 会变成 `/?m=<seed>`），造成大片假失败：

```bash
ps -eo pid,args --no-headers | awk '$2=="python3" && $3~/e2e_cdp.py|e2e_contracts.py|stress.py|monkey.py/ {print $1}' | xargs -r kill
```

**不要** 用 `pkill -f remote-debugging-port`，它会把当前 shell 一起杀掉（exit 143）。

## 6. 完整用例清单与入口

| 目的 | 命令 |
| --- | --- |
| 历史 bug 回归 | `python3 test-script/tv/e2e_cdp.py` |
| 契约逐条 | `python3 test-script/e2e_contracts.py` |
| 全链路压测 | `python3 test-script/stress-test/stress.py --rounds 1` |
| 随机按键 | `python3 test-script/monkey/monkey.py --keys 300 --seed 1` |
| 连续 1 小时 | `bash test-script/monkey/run_monkey_1h.sh` |
| 缺陷探针 | `python3 test-script/probe_bugs.py` |

截图统一落在 `test-script/shots/`；压测日志可在 `/tmp/` 下看（脚本会打印路径）。

## 7. 环境变量（改端口/换目标时用）

| 变量 | 默认 | 作用 |
| --- | --- | --- |
| `AM_PORT` | 8787 | 站点端口 |
| `CDP_PORT` | 9337 | Chromium 调试端口 |
| `APP_BASE` | `http://127.0.0.1:8790` | 用例访问的根地址（指向替身代理） |
| `SHOTS_DIR` | `test-script/shots` | 截图输出目录 |

例：Chromium 起在 9444、替身代理在 8899：

```bash
CDP_PORT=9444 APP_BASE=http://127.0.0.1:8899 python3 test-script/tv/e2e_cdp.py
```

## 8. 常见故障对照

| 现象 | 原因 | 处理 |
| --- | --- | --- |
| `no page target` | Chromium 没起 / 端口不对 | 起 3.3 的 Chromium，确认 `/json` 可访问 |
| 用例大面积 FAIL，URL 变成 `/?m=xxx` | 有 `monkey.py` 在跑，抢走了页面 | 按第 5 节清场，一次只跑一个 |
| 改了 `app.js` 但行为没变 | `index.html` 里的 `?v=` 没升 | 递增 `app.js?v=`（当前 56），`style.css?v=`（当前 47） |
| 界面全黑 / 白屏 | 站点进程被看门狗杀了 | 重起 `node server.js`，并保持页面打开 |
| `502` 从替身代理返回 | 8787 没起 | 先起 `node server.js` |
| 动画断言全为 0 | 等待超过 0.13s，动画已结束 | 抓中间帧用 0.10~0.13s |
| WebSocket 直接退出 139 | `websocket-client` 的 UTF-8 校验 | 脚本已加 `skip_utf8_validation=True`，升级/降级该包需重新确认 |
| 端口被占 | 上一轮没退干净 | `ss -lntp` 找 pid 后精确 kill |

## 9. 覆盖不到、需要人工验的部分

无头浏览器做不到的：`AM-TV.exe` 启动器（WebView2 承载）、8788 控制口、splash 启动过渡、鼠标钩子、`Alt+1`、任务栏图标。清单见 `COVERAGE.md`，要在装有启动器的 Windows 机器上手工过。

## 10. 缺陷怎么报

按 `../jira/BUGS.md` 的字段写：编号 / 标题 / 环境 / 复现步骤 / 期望 / 实际 / 严重级 / 影响范围 / 证据截图 / 状态。截图放 `test-script/shots/`，文件名跟用例或编号对应。编号规则 `TV-YYMM-NNN`，写进同一个文件按月滚。
