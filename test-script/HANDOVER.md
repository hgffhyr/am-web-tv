# 测试脚本目录（test-script）

项目：`am-web-tv`（Aerial 风格 TV 主页 + Apple Music 页），纯 web、无构建。

```
test-script/
├── e2e_cdp.py            24 条历史 bug 回归；同时是公共 CDP 客户端（`CDP` 类）
├── e2e_contracts.py      53 条契约回归（按 module_*_contract.md 逐条）
├── probe_bugs.py         缺陷探针，对应 jira/BUGS.md 的 B1/B3/B4/B5/B6
├── stub_proxy.py         替身 API（8790）：登录态 / 首页 / 搜索，摆脱真实网易云
├── shot_sw.py            切换器截图
├── shot_tilt.py          3D 视差截图
├── SETUP.md              从零搭测试环境（测试同学先看这个）
├── HANDOVER.md           本文件：目录结构、跑法、假失败清单
├── COVERAGE.md           覆盖矩阵 + 未覆盖清单
├── STRESS.md             100 轮压测报告
├── shots/                用例产出的截图证据
├── stress-test/
│   └── stress.py         全链路压测（默认 1 轮，--rounds N）
└── monkey/
    ├── monkey.py         随机按键（结构冻结 / 无焦点 / 空白页 / 舞台透明）
    └── run_monkey_1h.sh  循环跑 monkey，日志 /tmp/monkey1h.log
```

`stress-test/` 与 `monkey/` 里的脚本会自己把上一层加进 `sys.path`，直接 `python3 test-script/stress-test/stress.py` 跑即可，不用 `cd`。

`test/` 下遗留的 `probe-*.js`、`diag-*.js` 是历史上一次性排查脚本，不再维护，别当用例用。

> 从零搭环境（装依赖、起进程、校验、故障对照）见 **[SETUP.md](SETUP.md)**，本文只讲目录与跑法。

## 一、起环境（三个进程，缺一不可）

```bash
# 1) 站点本体（8787）
cd am-web-tv && node server.js

# 2) 替身 API（8790）
python3 test-script/stub_proxy.py

# 3) 无头 Chromium（9337），入口走替身代理
chromium --headless=new --remote-debugging-port=9337 \
  --remote-allow-origins=* --user-data-dir=/tmp/cdp-e2e \
  "http://127.0.0.1:8790/"
```

依赖：`pip install websocket-client`（脚本已用 `skip_utf8_validation=True` 规避 SIGSEGV）。

## 二、跑用例（一次只跑一个）

```bash
python3 test-script/tv/e2e_cdp.py                    # 24 条 bug 回归
python3 test-script/e2e_contracts.py              # 53 条契约
python3 test-script/stress-test/stress.py --rounds 1
python3 test-script/monkey/monkey.py --keys 300   # 随机压
bash    test-script/monkey/run_monkey_1h.sh       # 连跑 1 小时
python3 test-script/probe_bugs.py                 # 缺陷探针
```

**跑之前必须清场**，否则会出现大片假失败（两个进程抢同一个 Chromium）：

```bash
ps -eo pid,args --no-headers | awk '$2=="python3" && $3~/e2e_cdp.py|e2e_contracts.py|stress.py|monkey.py/ {print $1}' | xargs -r kill
```

不要用 `pkill -f remote-debugging-port`，会连当前 shell 一起杀。

## 三、本轮基线结果（2026-12-05，`main`）

- `e2e_cdp.py` 24 / 24
- `e2e_contracts.py` 53 / 53
- `stress.py --rounds 1` 1 轮 0 失败；堆 6944KB 持平，节点 297 / 236 持平
- `monkey.py --keys 40` 无问题

## 四、常见假失败

1. **改了 `public/app.js` / `style.css` 没改版本号**：`index.html` 里 `?v=` 必须递增（当前 `style.css?v=44`、`app.js?v=53`）。`CDP.__init__` 虽已 `setCacheDisabled`，iframe 内的 `?v=` 仍决定加载哪个脚本。
2. **CDP 页面 URL 变成 `/?m=<seed>`**：`monkey.py` 正在驱动同一页面，先停它。
3. **动画断言失败**：抓中间帧等待建议 0.10~0.13s，超过这个区间动画多半已结束（`document.getAnimations()` 为 0）。
4. **WebView2 / 启动器 / 8788 控制口 / splash / 鼠标钩子**：无头浏览器覆盖不到，见 `COVERAGE.md` 的「未覆盖」清单，需在装有 `AM-TV.exe` 的机器上手工验。

## 五、缺陷与用例的关系

新发现的问题先写进 `jira/BUGS.md`（编号 `TV-YYMM-NNN`，字段齐全，附证据截图路径），**由产品决定修不修**；决定修的修完后，再补对应用例——历史 bug 类进 `e2e_cdp.py`，契约级断言进 `e2e_contracts.py`。
