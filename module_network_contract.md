# module_network_contract.md

## 1. 模块名称 / 分支 / 负责对话
- 模块：网络视图（Wi-Fi / 有线总状态）
- 分支：feature/apple-tv
- 负责对话：控制中心网络分区、Wi-Fi/有线状态显示相关对话

## 2. 职责范围
负责（可改）：
- `public/views/network.js`、`public/views/network.css`
- `public/views/index.json` 中 `network` 的版本号
- `server.js` 的 `/json/net/status` 状态字段（仅新增 `ethernet`，不改 Wi-Fi 字段）
- `public/home.html` 的 `amNetStatus` 预取缓存内容

只读不可改：
- `public/app.js`、`public/index.html`、`public/style.css`
- `public/views/` 下其他模块
- `server.js` 中非 `/json/net/*` 的接口与业务

## 3. 对外暴露
### 3.1 前端视图
- `window.VIEWS.network = { mount(root), unmount(), openSection('wifi'|'bt') }`
- 左栏分区文案固定为「Wi-Fi/有线」；有线连接时列表第一行固定为实际有线硬件接口（`ethernet.name`，如「以太网」「以太网 2」），右侧用 RJ45 网口图标，副行显示「已连接 / 有线网络 / IPv4」；其余行仍为 Wi-Fi 网络。
- 有线与 Wi-Fi 同时连接时，有线行置顶并只保留一个 `.card.pin`；当前 Wi-Fi 仍带「已连接」标签但不再 sticky，避免两张置顶卡叠在一起。

### 3.2 HTTP 状态
`GET /json/net/status` 返回：
```json
{
  "ok": true,
  "wifi": { "present": true, "state": "connected|disconnected", "ssid": "..." },
  "ethernet": {
    "present": true,
    "connected": true,
    "name": "以太网",
    "address": "192.168.3.31",
    "mac": "8c:32:23:1a:8e:38"
  },
  "saved": [],
  "job": {}
}
```
- `ethernet` 为新增字段；旧客户端忽略即可，不破坏原有 `wifi`。
- 有线判定：物理网卡名不是 Wi-Fi/WLAN/无线，未命中 `VIRTUAL_IF`，且有非回环、非 169.254 的 IPv4。

## 4. 全局变量
- 模块本地：`WIFI`、`ETH`、`SEC`、`zone`、`RAIL`（只在 `network.js` 闭包内，不导出）。
- 缓存：`sessionStorage['amNetStatus'] = { t, wifi, ethernet }`（120s）；`amNetNets`、`amBtDevices` 结构不变。
- 总状态规则：`wifiOn || ethOn` 才显示「已连接」；两路都连接时标题优先显示「已连接到 有线网络 · <接口名>」，左栏角标仍为「已连」。

## 5. 依赖清单
- 依赖 `module_shell_contract.md`：视图挂载、控制中心容器、主页 `amNetStatus` 预取。
- 依赖 `server.js` 的 `/json/net/status` 路由；本模块对该路由只做增量字段。
- 不依赖音乐/Apple TV 模块。

## 6. 修改范围与风险
- 改动文件：`public/views/network.js`、`public/views/network.css`、`public/views/index.json`、`server.js`（仅状态路由，本次未改）、`public/home.html`（仅预取 cache）、`test-script/net-wired-check.py`、本文档。
- 风险：Windows 网卡命名不统一 → 已用「以太网/Ethernet/eth/本地连接」+ IPv4 兜底；虚拟网卡/VPN 被过滤，避免把 Clash/Hyper-V 当成有线。有线行标题直接使用 `ethernet.name`，多网口时能区分「以太网 / 以太网 2」；不承诺显示 PCIe 型号名。
- 边界：仅有 IPv6 或 169.254 链路本地地址不算有线连接；Wi-Fi 列表、连接/回滚逻辑不变。
- 版本：`network.css?v=5`、`network.js?v=6`。

## 7. 版本记录
- 2026-12-06 当前（有线硬件接口置顶 + RJ45 图标）
  - 有线连接时，Wi-Fi/有线列表第一行改为实际网口 `ethernet.name`（本机「以太网」），副行「已连接 · 有线网络 · 192.168.3.31」，右侧使用 RJ45 网口 SVG，不再显示 Wi-Fi 信号条。
  - 标题改为「已连接到 有线网络 · 以太网」；有线优先于 Wi-Fi。`.card.pin` 只给有线行；Wi-Fi 已连接项仍显示「已连接」但不 sticky，避免双置顶。
  - `network.css` 新增 `.ethIcon`（34×26，控制中心 ccMode 22×17）；`index.json` 升 `network.css?v=5` / `network.js?v=6`。
  - 自测：CDP 1920×1080 打开 `openCCNet('wifi')`，首行 `以太网 / 已连接 有线网络 · 192.168.3.31 / ethIcon=true`，第二行才是 Wi-Fi `1010`；证据 `test-script/shots/net-wired-first-row.png`，脚本 `test-script/net-wired-check.py`。
- 2026-12-06 当前（Wi-Fi/有线总状态）
  - 左栏「Wi-Fi」改为「Wi-Fi/有线」；Wi-Fi 或物理以太网任一路连接，标题显示「已连接到 …」、角标显示「已连」。
  - `/json/net/status` 新增 `ethernet`；`amNetStatus` 缓存同步保存；详情新增「Wi-Fi 状态」「有线网络」两行。
  - 实测 1920×1080：本机 Wi-Fi `disconnected`、以太网 `192.168.3.31`，标题 `已连接到 有线网络`、角标 `已连`；证据 `test-script/shots/net-wired-status.png`、`net-wired-detail.png`；脚本 `test-script/net-wired-check.py`。
