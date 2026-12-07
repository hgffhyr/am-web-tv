# module_musickit_api_contract

## 1. 模块信息

| 项 | 值 |
| --- | --- |
| 模块名称 | MusicKit 用户会话 API |
| 所属分支 | `feature/musickit-api` |
| 负责对话 | 2026-12-07 MusicKit 登录/API 接入 |
| 上游基线 | `main` @ `0608a2e` |
| 代码文件 | `apple-music-user-api.js`、`public/apple-api.js` |
| 共享文件改动 | `server.js`：仅新增 require 与 `/json/apple/*` 路由挂载 |

## 2. 职责范围

负责：

- 把浏览器 MusicKit `authorize()` 返回的 `Music-User-Token` 接到 Apple Music API。
- 提供目录搜索、榜单、专辑/歌单、个人资料库、最近播放、推荐等 JSON 接口。
- 同时支持两种会话来源：
  - 现有电视扫码流程的 `?k=<authSessions key>`；
  - 通用网页的 `am_apple_sid` HttpOnly cookie。
- 校验 Developer Token 存在性、Origin、会话状态，统一错误返回。

只读，不修改：

- `authSessions`、`TOKEN`、`SF` 的内部状态由 `server.js` 维护。
- `public/app.js`、`public/phone.html`、`public/index.html` 的现有 UI。
- `netease/`、`appletv-source.js`、`module_music_contract.md`。

## 3. 对外暴露

### 3.1 服务端 HTTP 接口

统一前缀：`/json/apple`。

| 方法 | 路径 | 是否需要用户会话 | 说明 |
| --- | --- | --- | --- |
| GET | `/json/apple/status?k=` | 否 | 返回 `authorized`、`storefront`、`kind` |
| GET | `/json/apple/config` | 否 | 返回 Developer Token 和 storefront，供 MusicKit JS 配置 |
| POST | `/json/apple/session` | 否 | body `{ musicUserToken, storefront? }`，验证并创建 cookie 会话 |
| GET | `/json/apple/session` | 否 | 查询 cookie 会话状态 |
| DELETE | `/json/apple/session` | 否 | 清除 cookie 会话 |
| GET | `/json/apple/me?k=` | 是 | Apple `/v1/me` |
| GET | `/json/apple/storefront?k=` | 是 | Apple `/v1/me/storefront` |
| GET | `/json/apple/search?q=&types=&limit=&k=` | 否* | 目录搜索；无会话也可用 |
| GET | `/json/apple/charts?types=&limit=&k=` | 否* | 目录榜单；无会话也可用 |
| GET | `/json/apple/album?id=&k=` | 否* | 专辑详情含曲目 |
| GET | `/json/apple/playlist?id=&k=` | 否* | 歌单详情含曲目 |
| GET | `/json/apple/library?limit=&offset=&k=` | 是 | 资料库聚合：playlists/albums/songs/artists/recent |
| GET | `/json/apple/library/playlists?limit=&offset=&k=` | 是 | 资料库歌单 |
| GET | `/json/apple/library/albums?limit=&offset=&k=` | 是 | 资料库专辑 |
| GET | `/json/apple/library/songs?limit=&offset=&k=` | 是 | 资料库歌曲 |
| GET | `/json/apple/library/artists?limit=&offset=&k=` | 是 | 资料库艺人 |
| GET | `/json/apple/recent?limit=&k=` | 是 | 最近播放 |
| GET | `/json/apple/recommendations?limit=&k=` | 是 | 推荐 |

`*` 目录接口只要求 Developer Token，不要求 Music-User-Token；带用户会话时会额外发送 `Music-User-Token`。

成功返回：

```json
{ "ok": true, "data": { "data": [] } }
```

错误返回：

```json
{ "ok": false, "error": "not_authorized", "appleStatus": 0 }
```

主要错误码：

| HTTP | error | 含义 |
| --- | --- | --- |
| 400 | `missing_q` | 搜索词为空 |
| 401 | `not_authorized` | 没有 `k` 或 cookie 会话 |
| 401 | `Apple Music 授权已失效，请重新登录` | Apple 返回 401，cookie 会话已清除 |
| 403 | `origin_not_allowed` | 浏览器 Origin 不在白名单 |
| 503 | `服务端还没有配置 MusicKit Developer Token` | `AM_TOKEN` / `.token` 为空 |

### 3.2 浏览器客户端

`public/apple-api.js` 暴露 `window.AppleMusicAPI`：

```js
const status = await AppleMusicAPI.status(k);
const result = await AppleMusicAPI.search("周杰伦", { k, types: "songs,albums", limit: 10 });
const library = await AppleMusicAPI.library(k, { limit: 25 });
const me = await AppleMusicAPI.me(k);
```

通用 cookie 登录：

```js
await AppleMusicAPI.session(musicUserToken, "cn");
const me = await AppleMusicAPI.me();
await AppleMusicAPI.logout();
```

## 4. 全局变量

| 变量 | 含义 | 权限 |
| --- | --- | --- |
| `TOKEN` | 当前 Developer Token，由 `server.js` 的 env / `.token` / 登录页写入 | 只读 |
| `SF` | 默认 storefront，如 `cn` / `tw` / `us` | 只读 |
| `authSessions` | 现有扫码登录会话 Map，`{ state, userToken }` | 只读 |
| `AM_APPLE_ALLOWED_ORIGINS` | CORS 白名单，逗号分隔 | 环境变量 |
| `AM_APPLE_API_BASE` | 仅测试用，覆盖 Apple API base | 环境变量 |
| `AM_APPLE_SECURE_COOKIE` | 设为 `1` 时 cookie 加 `Secure` | 环境变量 |

## 5. 依赖清单

| 依赖 | 说明 |
| --- | --- |
| `server.js` | 提供 `TOKEN`、`SF`、`authSessions`，并挂载 `/json/apple/*` |
| `apple-music-user-api.js` | 自身无 npm 依赖，使用 Node 18+ `fetch` |
| Apple Music API | `https://api.music.apple.com/v1`，需要 Developer Token / Music-User-Token |
| MusicKit JS | 浏览器登录用 `https://js-cdn.music.apple.com/musickit/v3/musickit.js`，不在仓库内分发 |
| 现有 `public/phone.html` | 电视扫码登录页，`authorize()` 后把 token 回传 `/json/auth/callback?k=` |

## 6. 修改范围与风险

### 修改范围

- 新增 `apple-music-user-api.js`。
- 新增 `public/apple-api.js`。
- `server.js`：
  - 顶部新增 `const appleUserApi = require("./apple-music-user-api");`
  - 在请求分发中新增 `/json/apple/*` 挂载，传入 `TOKEN`、`SF`、`authSessions`。

### 风险点

1. **登录仍必须由浏览器完成**：Apple Music 的 `Music-User-Token` 只能由 MusicKit JS `authorize()` 产生，服务端 API 不能代替 Apple 登录页。
2. **会话默认只存内存**：Node 重启后 cookie 会话丢失；需要持久化时应单独引入加密存储，不能明文写盘。
3. **Developer Token 暴露给前端**：MusicKit JS 需要它；必须用 Apple 的 `origin` claim 限制来源，生产环境不要使用无限制 token。
4. **Cookie 跨端口**：`127.0.0.1:8787` 调 `127.0.0.1:8790` 时 cookie 可带，但必须 `credentials: "include"`，且 Origin 在白名单。
5. **Apple API 频控/401**：当前不做重试；401 会清除 cookie 会话，其余错误透传 502。
6. **共享文件改动**：`server.js` 是公共入口，按项目规范只允许新增挂载点，不改现有路由逻辑；合并前需负责人确认。

### 边界条件

- `musicUserToken` 长度 20–4096。
- 搜索 `q` 为空返回 400。
- `limit` 最大 50（目录）/ 100（资料库）。
- `k` 会话要求 `state === "done"` 且 `userToken` 非空。
- 静态文件、手机页、播放器逻辑不在此模块内。

## 7. 版本记录

### 2026-12-07

- 新建 `feature/musickit-api`。
- 新增 `/json/apple/*` 用户会话 API。
- 支持现有 `?k=` 扫码会话和 HttpOnly cookie 会话。
- 新增浏览器 `public/apple-api.js`。
- 在 `server.js` 增加挂载点；未改 main 分支。
- 已用本地 mock Apple API 验证：session 创建、cookie、`me`、`library`、`search`、logout、`?k=` 会话均通过。
