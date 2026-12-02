# AM for TV · Web（网易云数据源）

复刻 `Sam20060720/am_atv`（Apple Music Android TV 客户端）的界面与遥控交互，跑在浏览器里。
后端用**网易云音乐**做数据源（你自己账号扫码登录），不需要 Apple 开发者账号。

## 换台电脑怎么跑

1. 解压整个文件夹（**不要只拷 exe/bat，目录结构要完整**）。
2. 安装 Node.js 18 或更新版本：<https://nodejs.org>（安装后 `node -v` 能出版本号就行）。
3. 双击 **`start.bat`**。
   - 会开两个最小化的黑窗口：网易云 API（3000）和页面服务（8787）；
   - 3 秒后自动用 Edge 打开 <http://127.0.0.1:8787>。
4. 按 **F11** 全屏，就当电视用。
5. 关闭服务：双击 `stop.bat`，或直接关掉那两个黑窗口。

> 端口被占用时：`stop.bat` 先清一遍，再 `start.bat`。

## 登录态

`.nm-cookie` 里是上次扫码登录后的会话（账号 elelis）。换机器直接带上就能用：

- 有效期内：首页会直接出现「我的歌单」「每日推荐」；
- 过期了：进**账号**面板 → 扫码登录，重新扫一次即可，会写回这个文件。

`.nm-cookie` 等于你的登录凭证，别外发、别传公开网盘。

## 遥控器 = 键盘

| 操作 | 按键 |
| --- | --- |
| 移动焦点 | ↑ ↓ ← → |
| 确定 / 播放暂停 | Enter |
| 返回上一层 | Esc 或 Backspace |
| 待播清单 | 播放页 ↑ ，或点左上角 ☰ |
| 全屏歌词 | 播放页控制栏最右再按 → ，或点 💬 |
| 长按（鼠标） | 卡片上按住 0.55 秒出菜单 |

播放页细节：

- 进入播放页后 **3 秒无操作**，进度条、五个按钮、☰ 和 💬 自动收起（只留封面 + 歌名）；
- 按任意方向键 / 返回键恢复；
- 歌词区：↑ 上一句、↓ 下一句、Enter 从该句开始播；
- 底部五键：★ 喜欢（会同步到网易云「喜欢的音乐」）、⏮、⏸/▶、⏭、↻ 播放模式（顺序 / 列表循环 / 单曲循环 / 随机）。

## 手机控制台（扫码改桌面）

电视上「控制中心 → 个性化 → 用手机整理」会出二维码，手机在同一 Wi-Fi 下扫码即可打开控制台。
也可以直接访问启动日志里打印的地址：`http://<局域网IP>:8787/r/<8位口令>/`。

三个页签：

- **主屏幕** —— 每排 4/5/6 个、底板 1/2 排、间距、图标缩放、是否显示名称；应用排序（↑↓ 移动）、单个隐藏、一键恢复原序
- **外观** —— 壁纸（内置航拍图 / 手机相册上传 / 纯色 / 外链）、暗化程度、漂移动画；屏保内容（航拍 / 照片 / 时钟）与等待时长
- **更多** —— 焦点样式、按键声音、时钟大小与位置、当前二维码、恢复全部默认

改完电视上立刻生效，不用刷新：服务端一条 SSE（`/events`）同时推给电视和手机。

设计上照抄了 [pengchujin/aerial-tv](https://github.com/pengchujin/aerial-tv) 的做法：

- **口令放在 URL 路径里**（`/r/<token>/`），8 位、剔除了 `0/o/1/l/i`，猜不到就进不来，不建账号也不换发；token 存 `data/phone-token`，重启不变，手机收藏的地址一直有效
- **HTTP 服务常驻**，不依赖电视上打开某个面板；换 Wi-Fi 地址变了页面不变
- **局域网地址解析会绕开代理隧道**（`198.18.0.0/15` 的 fake-ip 段、虚拟网卡全部过滤），否则开着代理时二维码给出的地址手机连不上
- **全量状态 + 窄接口**：`GET /json/state` 一次给全，写操作各管一件事

接口一览：

```
GET  /json/state                    全量状态（电视、手机共用）
POST /json/settings                 电视端改设置
GET  /events                        SSE 变更推送
GET  /r/<token>/                    手机控制台页面
GET  /r/<token>/api/state           同上，带口令的入口
POST /r/<token>/api/settings        改设置（字段白名单 + 区间夹取）
POST /r/<token>/api/layout          改顺序/隐藏（读-合并-写）
POST /r/<token>/api/upload?name=x   传壁纸（raw body，上限 40MB）
POST /r/<token>/api/reset           恢复默认
GET  /u/<file>                      取回上传的壁纸
GET  /qr?text=...                   二维码 PNG
```

运行时数据都在 `data/`（token、settings.json、上传的壁纸），已在 `.gitignore` 里。

## 目录

```
server.js                 零依赖 Node 服务：静态资源 + 网易云代理 + /audio 音频中转 + /img 封面代理
public/index.html         页面骨架
public/style.css          设计令牌 + 播放页动态背景 + 全套布局
public/app.js             焦点系统、货架、详情、播放页、歌词、菜单
netease/node_modules/…    内置的 NeteaseCloudMusicApi（端口 3000，免安装）
.nm-cookie                网易云登录会话
start.bat / stop.bat      一键启停
```

## 技术要点（踩过的坑）

- 取音源必须带 `crypto=weapi`，默认 eapi 会被判 `-460 网络环境存在风险`；
- 扫码返回的 cookie 混着 `Max-Age/Expires/Path`，必须先清洗成纯 `name=value` 才能复用；
- 音频不能直连网易云（防盗链 + 拖动进度失效），统一走 `/audio?id=` 同源中转并透传 Range；
- 动态背景只在播放页开启，全部用 `transform` 动画、无 `filter: blur`，播放时首页 DOM 直接 `display:none`，实测 60fps；
- 改前端后记得把 `index.html` 里的 `?v=` 递增，否则浏览器缓存会让你以为没生效。

## 可选：切回 Apple Music

`server.js` 里 `AM_SRC=apple` 可切回 Apple 链路，但需要 `$99/年` 开发者账号签的 Developer Token（`tools/sign-token.js` 可签），没有就别切。


## 桌面入口（主界面）

项目根目录下多了三个文件，桌面上多了两个快捷方式：

- `launch.bat` / `launch.vbs` —— 双击后先检查 3000 / 8787 是否在跑，缺哪个补哪个，然后用 Edge **应用模式**全屏打开 `http://127.0.0.1:8787/`
- `app.ico` —— 音符图标，快捷方式用的就是它
- 桌面「Apple Music TV」 —— 指向 `launch.vbs`（隐藏窗口跑批处理，不留黑框）
- 桌面「Apple Music TV - 停止服务」 —— 关掉应用窗口 + 停掉两个服务

细节：

- 应用模式用独立配置目录 `.edge-profile`（在项目里），所以是干净的无标签页窗口，和平时浏览的 Edge 窗口互不干扰
- 再次双击图标不会开第二个窗口，Edge 会把已打开的那个前台化
- 想退出全屏：鼠标移到屏幕顶部或按 Esc

## 两个项目已合并

- 根路径 `/` → `public/home.html`：旧的 Aerial 桌面（tvOS 风主界面，时钟/天气/磁贴/控制中心都是原样搬过来的）
- `/music` → `public/index.html`：新的 Apple Music（网易云数据源）
- 桌面上的 **Apple Music** 磁贴（以及「音乐」磁贴）按 Enter 或点击 → 进入 `/music`
- 音乐应用里在应用首页按 Esc / 退格 → 回到桌面，焦点自动落在 Apple Music 磁贴上
- 播放页 → 退格回应用首页 → Esc 回桌面，两级返回
- 音乐应用用 iframe 驻留在桌面里（`#appHost`），回桌面只是隐藏、不卸载，**音乐继续播放**；再点磁贴秒回，不重看启动屏
- 应用内按返回键 → `postMessage('am-home')` → 桌面接管焦点并落回 Apple Music 磁贴