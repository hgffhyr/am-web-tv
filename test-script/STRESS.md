# 压力测试报告（100 轮）

脚本：`test-script/stress-test/stress.py`（`python3 test-script/stress-test/stress.py --rounds 100`）
日志：`/tmp/stress100.log`　截图：`test-script/shots/stress-001.png` / `stress-050.png` / `stress-100.png`

## 1. 每轮动作（全走真键盘事件，非直接调函数）

1. 整页重载 `/?r=<n>`，关缓存（`Network.setCacheDisabled`），等桌面首帧
2. 桌面焦点左右移动、上键拉出控制中心再关掉
3. 进 Apple Music，等 `#stage` 就绪
4. 返回语义三连：内容 tab 落点 → 播放列表上按 Esc 弹「退出 Apple Music？」→ 取消，焦点回原位
5. 下键进货架、右移两格
6. 资料库进出（返回后焦点必须回 tab 行，不能跳播放列表）
7. 搜索出结果，在结果里按上键（必须落「搜索」tab，不能跳播放列表）
8. 退出音乐回桌面，再重进一次

每轮断言全部累计；另采 `Runtime.getHeapUsage` 与 DOM 节点数看泄漏。

## 2. 结果

| 项 | 结果 |
| --- | --- |
| 轮次 | 100 / 100 通过 |
| 失败轮次 | 0 |
| 页面异常（console error / 未捕获异常） | 无 |
| 主页面堆 | 首 6893 KB → 末 6248 KB，峰值 7166 KB |
| iframe 堆 | 首 6893 KB → 末 6248 KB，峰值 7166 KB |
| 主页面 DOM 节点 | 首 292 → 末 292，峰值 292 |
| iframe DOM 节点 | 首 236 → 末 236，峰值 236 |
| 总耗时 | 2163.7s（21.64s/轮） |

堆在 100 轮里没有单调上涨（末值比首值低），节点数完全持平，没有 iframe 反复加载造成的累积。

## 3. 压测真找出来的 bug（已修）

**现象**：搜索结果里按上键，焦点原地不动；trace 是 `g0_2 > g0_2 edge:*:up`。

**根因**：`fsmAlign()` 的「稳定态」早返回分支只给 `music.player` 做 `FSM.sync()`，`music.grid` 被漏掉。搜索、资料库、账号这些老分支是直接改 `state.row/col` 的，状态机节点就停在旧格上，下一次方向键按旧位置算边。

**修法**：在该分支补 `else if (top === "music.grid") FSM.sync(currentNodeId(top), top)`；`index.html` 的 `app.js?v` 升到 50。

**为何平时难复现**：手动点几下很难让 state 与 nodeId 错开一格以上；只有「重载 → 一串键盘序列」反复跑才稳定复现。

## 4. 附带修掉的测试环境坑

- Chrome 对 `index.html` 有启发式缓存，会继续加载旧的 `app.js?v=49`，表现为「代码改了没生效」。`CDP.__init__` 现在固定发 `Network.enable` + `Network.setCacheDisabled`。
- 无头浏览器被杀后端口占用，用 `fuser -k <port>/tcp`，不要 `pkill -f remote-debugging-port=xxxx`（会把当前 shell 一起带走）。

## 5. 与另外两套的关系

- `test-script/tv/e2e_cdp.py`：24 条历史 bug 回归 —— 24 / 24 通过
- `test-script/e2e_contracts.py`：按四份契约 md 逐条覆盖 —— 53 / 53 通过
- 覆盖边界与「未覆盖项」见 `test-script/COVERAGE.md`（8788 控制口、splash、鼠标钩子、Alt+1、任务栏图标需要 `AM-TV.exe` 才能测）
