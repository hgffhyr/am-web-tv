# module_weather_contract.md

## 1. 模块名称 / 分支 / 负责对话
- 模块：主页天气（真实位置 + 实时天气）
- 分支：`feature/weather-location`
- 负责对话：Aerial TV 主页天气功能对话

## 2. 职责范围
负责（可改）：
- `public/weather.js`（新增，唯一业务入口）
- `server.js` 的 `/json/weather` 路由及天气/定位私有 helper
- `public/home.html` 仅新增一个 `<script src="/weather.js?v=1"></script>` 引用
- 本文档

只读不可改：
- `public/home.html` 的 DOM、CSS、时钟、焦点、磁贴、控制中心、屏保、鼠标与键盘交互
- `public/app.js`、`public/index.html`、`public/style.css`
- `tools/launcher.cs`、`build/setup.cs`、`tools/build-installer.ps1`
- 其它 `module_*_contract.md`

公共文件变更申请（已获用户 2026-12-06 明确授权）：
- `server.js` 新增独立 `/json/weather` 路由，不改已有路由和启动流程。
- `public/home.html` 只在 `</body>` 前加载 `weather.js`，不改任何 UI、布局、焦点和事件。

## 3. 对外暴露

### 3.1 `GET /json/weather`
查询参数（可选）：
- `lat`：纬度，-90 ~ 90
- `lon`：经度，-180 ~ 180

行为：
- `lat/lon` 有效：按坐标查询精确天气；城市名由反向地理编码得到。
- 未传或无效：服务端用出口 IP 定位（城市级），再查天气。
- 失败返回 `{ ok: false }`，HTTP 仍为 200，前端静默保留原文字。

成功返回：
```json
{
  "ok": true,
  "city": "武汉",
  "temp": 16.1,
  "code": 2,
  "lat": 30.59,
  "lon": 114.3,
  "source": "geo",
  "provider": "open-meteo",
  "at": 1780000000000
}
```
字段：
- `temp`：摄氏度，前端四舍五入显示。
- `code`：WMO weather code，仅保留数据，当前 UI 不消费。
- `source`：`geo`（前端坐标）或 `ip`（服务端 IP 定位）。
- `at`：服务端生成时间戳。

### 3.2 前端
- 页面加载后自动执行，无需点击、无按钮、无 toast。
- 只更新 `#weatherText.textContent`，格式保持 `城市 温度℃`。
- 本地缓存 `localStorage['amWeatherV1']` 30 分钟；服务端缓存 10 分钟。
- 定位权限已授权时用浏览器坐标；未授权/不支持/超时则用服务端 IP 定位，不主动弹权限框。

## 4. 全局变量
- `WEATHER_TTL`：服务端天气缓存 10 分钟，模块私有只读。
- `WEATHER_CACHE`：按坐标两位小数缓存的 Map，模块私有可写。
- `WEATHER_UA`：外部请求 User-Agent，模块私有只读。
- 前端 `amWeatherV1`：localStorage 键，模块私有可写。
- 不新增/修改任何页面全局变量。

## 5. 依赖清单
- `module_shell_contract.md`：`public/home.html` 与 `server.js` 所属外壳层；本模块仅做上述两处最小接入，不改外壳行为。
- `module_packaging_contract.md`：`public/weather.js` 会随 `public/` 进入安装包 payload，无需改打包清单。
- 外部服务：
  - Open-Meteo `api.open-meteo.com`（天气，免 Key）
  - BigDataCloud `api.bigdatacloud.net`（坐标反查城市，免 Key）
  - ipwho.is（出口 IP 城市级定位，免 Key）

## 6. 修改范围 / 风险 / 边界
修改文件：
- `server.js`：新增 helper + `/json/weather` 路由
- `public/home.html`：新增 1 行 script
- `public/weather.js`：新增

风险：
1. 外部接口不可达/限流 → 返回 `ok:false`，前端保留旧文字；不弹错误、不影响主页。
2. 未授权定位时 IP 城市级定位精度有限，VPN/代理会偏离实际城市。
3. 首次加载仍显示静态占位，接口返回后替换；不新增 loading UI。
4. 不主动请求定位权限，避免全屏电视弹出系统授权框。
5. 不改天气图标，图标仍是通用云朵；本轮只保证文字真实。

## 7. 版本记录
| 时间 | 修改内容 |
| --- | --- |
| 2026-12-06 当前 | 新建模块；主页天气从写死“武汉 17℃”改为自动获取真实位置天气；仅更新 `#weatherText`，不改 UI/交互 |
| 2026-12-06 当前 | 实现自动天气：`/json/weather` + `public/weather.js`；只更新 `#weatherText`，不改 UI/交互；IP 回退“武汉 16.1℃”，上海坐标“上海 22℃”，CDP 验证通过 |
| 2026-12-06 当前 | 实机验证：安装版重启后 `#weatherText=武汉 16℃`，`#weather` 仍 2 个子节点；`weather.js` 已加载，无页面异常 |
