# 模块契约：天气组件（weather）

## 1. 模块名称 / 分支 / 负责对话
- 模块：桌面右上角天气（Aerial 主屏时钟旁）
- 分支：`feature/aerial-for-windows-orange`
- 负责：主 Agent（当前会话）

## 2. 职责范围
**可写**
- `server.js` 的 `/json/weather` 路由与 `weatherNow/locateByIp/wmoInfo/getJson` 四个辅助函数（新增段，孤立不改旧逻辑）
- `public/home.html` 的 `#weather` 渲染与「天气（真实定位 + 真实气温）」脚本块
- `test-script/stub_proxy.py` 的 `/json/weather` 替身
- `tools/launcher.cs` 的定位权限放行（`PermissionRequested` → Geolocation Allow）

**只读**
- `public/app.js`、`public/style.css`、音乐页任何逻辑
- `module_shell_contract.md` 正文（本模块不改动其既有条目）

## 3. 对外暴露

### 3.1 `GET /json/weather?lat=<num>&lon=<num>`（lat/lon 可省）

```json
{ "ok": true, "city": "武汉市", "lat": 30.59, "lon": 114.3,
  "temp": 23, "code": 53, "text": "毛毛雨", "icon": "rain", "at": 1796449075463 }
```

- `icon` 取值：`sun | cloud | rain | snow | thunder`（前端按此换 `<path>`）
- 失败且无历史缓存：`{ "ok": false, "error": "..." }`
- 失败但有历史缓存：返回缓存并带 `"stale": true`
- 无 `lat/lon` 时服务端按本机公网 IP 定位（`api.ip.sb/geoip`，失败退 `ip-api.com`）
- 温度与天气码来自 `https://api.open-meteo.com/v1/forecast`（无需 key）
- 城市名来自反向地理编码（BigDataCloud → Nominatim 依次尝试）；都拿不到就留空
- 结果缓存 10 分钟，键为经纬度保留两位小数

### 3.2 前端行为
- 页面加载：先用 `localStorage["am.weather"]` 的上次结果顶着 → 尝试 `navigator.geolocation`（6s 超时）→ 成功带坐标请求，失败/拒绝则不带坐标（服务端 IP 兜底）
- 文案：有城市 `城市 温度℃`；没城市 `当前位置 温度℃`
- 刷新：每 15 分钟一次；断网保留上次值，不显示假数据

## 4. 全局变量
| 变量 | 位置 | 含义 | 权限 |
| --- | --- | --- | --- |
| `localStorage["am.weather"]` | 浏览器 | 上次天气结果（离线兜底） | 本模块读写 |
| `weatherCache` | `server.js` | 服务端 10 分钟缓存 | 本模块读写 |
| `#weatherText` / `#weather svg path` | DOM | 渲染点 | 本模块写 |

## 5. 依赖清单
| 依赖 | 文档/来源 | 说明 |
| --- | --- | --- |
| `server.js` 路由骨架 | `module_shell_contract.md`（main @2292a05） | 只追加路由，不改已有接口 |
| 网易云替身 | `test-script/stub_proxy.py` | 测试态返回固定「武汉 17℃」保证确定性 |
| 宿主定位权限 | `tools/launcher.cs` | 不放行时 WebView2 会拒定位，自动退 IP 兜底 |

## 6. 修改范围 / 风险
- 改动文件：`server.js`、`public/home.html`、`test-script/stub_proxy.py`、`tools/launcher.cs`
- 风险 1：外部接口限流/不可达 → 已有 10 分钟缓存 + `stale` 兜底，页面不会显示假数据
- 风险 2：WebView2 未放行定位 → 退化成 IP 城市（可能到市级偏差），不是错误
- 风险 3：本机网络屏蔽反向地理编码 → 城市名留空，显示「当前位置」，温度仍真实
- 边界：跨时区/离线/系统时间错乱时只影响 `at` 字段，不影响渲染

## 7. 版本记录
- 2026-12-05：新建。实现真实定位 + 真实气温；`/json/weather` 上线；替身固定值；用例 W-48、T-21 转自动断言（win 32/32、tv 22/22 全绿）。
