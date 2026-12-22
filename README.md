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

- 有效期内：首页直接出现流动歌曲墙（融合推荐歌单曲目，点击封面即播）；
- 过期了：进**账号**面板 → 扫码登录，重新扫一次即可，会写回这个文件。

### 账号模式（自己账号 / 朋友账号）

扫码二维码下方可选「自己账号」或「朋友账号」：

- **自己账号**：正常读取当前网易云账号的资料库、红心喜欢、收藏专辑/艺人。
- **朋友账号**：不同步朋友原有的歌单、收藏和红心，首次进入资料库为空；点 ♡ 会往朋友账号里专属的 `musicapi` 歌单加歌并点亮红心，取消喜欢则从歌单删除并取消红心；资料库的歌曲只从 `musicapi` 读取。模式持久化在 `.nm-mode`，登录后也可在**账号**面板里手动切换。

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

- 进入播放页后 **3 秒无操作**，进度条、五个按钮、☰、💬 和右上角返回键自动收起（只留封面 + 歌名）；
- 鼠标移动、按任意方向键 / 返回键恢复；
- 歌词区：↑ 上一句、↓ 下一句、Enter 从该句开始播；全屏歌词可用鼠标滚轮上下浏览，松手 4 秒后回到当前句；全屏歌词右上角返回键常驻，不随鼠标空闲消失；
- 底部五键：★ 喜欢（会同步到网易云「喜欢的音乐」）、⏮、⏸/▶、⏭、↻ 播放模式（顺序 / 列表循环 / 单曲循环 / 随机）。

## 桌面磁贴：只放真能打开的东西

原来铺了 27 个磁贴，除了音乐全是摆设（点开没反应）。现在只留 3 个，鼠标点击或按 Enter 都能打开：

| 磁贴 | 打开 |
|---|---|
| Apple Music | `/music?embed=1`（iframe 驻留，回桌面后音乐继续播） |
| Apple TV | `/appletv.html` |
| Windows 桌面 | 先播 Windows 启动动画，再把 Aerial 收进任务栏 |

**加一个新应用**（等真的做出来了再接）：

1. `public/home.html` 的 `apps` 数组加一行：`{ name:'XX', color:['#起','#止'], icon:'gear', href:'/xx.html' }`
2. `public/apps.json` 同步一条（兼容旧入口；当前桌面磁贴列表以 `home.html` 为准）

打开方式有三种：
- `/music` 走驻留 iframe（切走不卸载，音乐不断）；
- 独立页面走 `#toolFrame`，关掉即销毁，下次重进是新的；
- **设置类页面走视图（`view`）**：不新建文档、不新建壁纸层，直接盖在主界面上。

打开方式由 `apps` 里的 `view` 字段决定：有 `view:'network'` 就走视图，否则看 `href`。

## 设置是"盖在主界面上的一块玻璃"（视图层）

早期网络是独立的 `network.html`，带一份自己的 `.wall`。后果是：进出设置会重新加载壁纸，冷启动时先画默认的 `/wall.png` 再换成用户的图——看起来就是"返回桌面时闪一下别的壁纸"。根因不是解码也不是屏保，是**文档自己画壁纸**。

现在合成一个文档：

- `#view` 盖在 `#tv` 上面，里面是 `.panel`（圆角面板）+ `.glass`（同一张壁纸放大后静态模糊）+ `.coat`（高光/压暗涂层）+ `.viewRoot`（模块挂载点）。
- 玻璃**不用 `backdrop-filter`**：铺满整屏的实时背景采样在这台机器上会把主线程按住十几秒（控制中心当初 `blur(50px)` 也是这个毛病，CDP 求值直接超时）。改成"面板里放一份壁纸、静态模糊一次"，观感一样，只栅格化一次。
- 每个设置页是一个模块：`public/views/<name>.js` 导出 `V.mount(root)` / `V.unmount()`，样式在 `public/views/<name>.css` 里整体嵌在 `#view[data-v="<name>"]` 下面，避免和主页的 `.card`/`#head` 撞车。
- 旧的 `/network.html` 仍留一句 `location.replace('/home.html?open=network')` 当跳板；手机遥控器控制台 `/remote.html` 与旧跳板 `/remote-control.html` 已随遥控器功能一起删除。

### 视图模块契约（加新模块只看这一节）

一个模块 = 一个目录里的两个文件 + 清单一行，**不用碰 `home.html`**：

1. `public/views/<name>.js`，结尾注册：

   ```js
   window.VIEWS = window.VIEWS || {};
   window.VIEWS.<name> = {
     mount(root){ /* root.innerHTML = HTML；绑事件；timer 自己记着 */ },
     unmount(){ /* 解绑事件、清 timer、root.innerHTML = '' */ },
     onRemoteBack(){ return false; }   // 可选：返回键要不要自己吃
   };
   ```

2. `public/views/<name>.css`，所有规则嵌在 `#view[data-v="<name>"]{ ... }` 里（`@keyframes` 要提到外层并加前缀）。
3. `public/views/index.json` 加一行：`"<name>": { "title": "…", "css": "/views/<name>.css", "js": "/views/<name>.js" }`。
4. 用它：桌面 `apps` 里写 `view:'<name>'`，或直接 `openView('<name>', '标题')`。

`public/views/loader.js` 负责按需加载：首屏不下载任何视图的 js/css，页面空下来（`requestIdleCallback`）时把清单里的模块预取好，所以第一次点也不会等。`openView()` 是异步的（返回 Promise），模块缺失或加载失败会在底部提示里直说，不会静默。

模块里能直接用的：玻璃面板（`.panel > .glass + .coat + .viewRoot`）由主页负责，模块只管 `.viewRoot` 里面；回桌面调 `window.amHome()`；按键在 `document` 捕获阶段收，主页的 `keydown` 看到 `viewOpen()` 会让路。

几个容易再踩的坑：

- 主页有自己的 `.card`（音乐货架，`width:196u; flex:none`），**必须**写成 `#music .cards .card`，否则会漏到视图的列表上，把卡片宽度钉死、还带 `flex:none` 导致拉不宽。
- 视图根不能用 `id="tv"`，那个 id 主页已经在用（重复 id + 样式互相污染），现在叫 `#vbody`。
- 列表每次 `render()` 都整体换 `innerHTML`，`scrollTop` 会被打回 0，表现为方向键往下走时列表"跳一下"。`render()` 里先存后还，再用 `keepFocusInView()` 微调。
- 列表上下沿各有一道渐隐（下沿常开、上沿滚过才开），否则被切断的那半张卡片边缘很硬。`keepFocusInView` 的 pad 要比渐隐带大，选中框不会落进淡出区。
- 视图在 `document` 捕获阶段收按键，桌面的 `keydown` 顶部有 `if (viewOpen()) return;` 兜底，所以视图开着时方向键不会动到背后的磁贴。
- 视图模块是**异步**加载的。`openView()` 先把面板和 `.vload`（"载入中…"+转圈）挂上去再 `ensure()`，加载期间按的导航键进 `pendingViewKeys` 队列，`mount()` 之后补发——不这么做，慢一点就会"按了没反应"，被当成卡死。

### 网络/蓝牙视图的行为约定

- 进来**焦点就在右边列表**（`zone='list'`），不是停在左栏；左栏只是分区指示。
- 左栏分区叫「Wi-Fi/有线」；标题下的总状态按**任意一路**判断：Wi-Fi 已连接或物理以太网口有 IPv4，就显示「已连接到 …」并给左栏挂「已连」，有线只在详情里展开，不混进 Wi-Fi 列表。
- Wi-Fi 已连接时，列表第一张是当前 Wi-Fi（`.card.pin`，`position:sticky` 吸顶、绿色调、带"已连接"标签），Enter 只提示、**不会去重连**，避免误把工作网络切掉。
- 扫描期间列表末尾挂一行 `.card.scan`（转圈 + "正在搜索附近的网络…"）。它**不带 `data-i`**、不参与索引；没有可选项时选中框就画在这行上，所以按键始终有反馈。
- 左栏 ↑↓ **直接换分区**（不按 Enter），数据不在才去取（`WIFI.status` / `WIFI.nets` 有就复用，不重扫）。
- 索引只有一个来源：`items()`。渲染和 Enter 都读它，不会再出现"看到 13 张、索引对不上"。
- 连接状态、扫描列表、蓝牙设备在 Aerial 启动时预取进 `sessionStorage['amNetStatus' / 'amNetNets' / 'amBtDevices']`（120s）：`amNetStatus` 同时含 `wifi` 和 `ethernet`，控制中心一打开第一帧就能判断「Wi-Fi/有线」总状态，不用等 netsh 的 0.6~2s。
- 服务端 `/json/net/status` 两次 netsh **并行**跑，并附带 `ethernet`（物理以太网口、排除 Wi-Fi/VPN/虚拟网卡）+ 2 秒内存缓存（`?fresh=1` 绕过），冷 598ms → 热 8ms。

### 详情分区：一屏放不下就滚

「详情」是 11 行 KV，实测面板内容 661px、可视区只有 388px，**不滚动就永远看不到下面 6 行**。所以详情里 ↑↓ 不再拿去切分区，改成滚动：

- 一格 = 一行行距（实测 42~56px，按 `--u` 算），到底自动夹住；
- 右侧露一条细滚动条 `.sbar`（只在 `SEC==='info'` 且真能滚时出现），随滚动实时走；
- 底部提示切成「↑↓ 滚动查看全部 · ← 回分区 · Esc 返回」；
- 滚到顶再按 ↑、或按 ←：退回上一个分区（蓝牙）并直接落在卡片列表上。

坑：`.sbar` 要吸附在 `#pane` 上，但**别顺手给 `#pane` 再写一次 `position`**——它本来是 `absolute` 钉四边的，被覆盖成 `relative` 之后 `.list` 就不再受高度约束，会长到内容那么高（实测 388 → 688，滚动条和键盘滚动全失效）。

**桌面不会跟应用抢键**：应用在前台时，桌面的按键处理直接短路——方向键只会把焦点交回 iframe，返回键才收起应用。否则 iframe 焦点一丢，你按方向键动的是背后那排磁贴。
## 已移除：影视 App 与手机遥控器

2026-12-06 起，原「影视」（`/netflix.html` + `video.js` + `public/video-img/`）与手机遥控器控制台（`/remote.html`、`/remote-control.html`、`/json/remote/keys`）已整体删除；「网络」磁贴也从桌面移除。桌面只剩 Apple Music / Apple TV / Windows 桌面三个磁贴。网络和蓝牙仍在右上角控制中心里。

手机扫码入口仍保留，但只打开「外观」页 `phone-looks.html`，用于换壁纸、调暗化/漂移和屏保，不再提供主屏幕排序、改名、隐藏或按键遥控。物理键盘/蓝牙遥控器仍按 HID 键盘处理，方向键、Enter、Esc 逻辑不变。

## 网络（Wi-Fi / 蓝牙）

控制中心里有「网络」「蓝牙」两个圆钮。点任一个都只在右上角控制中心那块玻璃范围里显示详情（`#view.ccMode`，矩形对齐 `#cc`），不再铺满全屏：顶部 Wi-Fi / 蓝牙分段切换，下面直接是网络或设备列表；左上角返回箭头 / Esc 回控制中心，点面板外空白只关详情。

**为什么不是纯网页**

浏览器里没有扫 Wi-Fi 的 API，一个都没有；Web Bluetooth 只支持 BLE、要安全上下文、也列不出鼠标耳机这类经典设备。所以界面在网页里，能力在本地 Node 进程里——服务端调 Windows 的 `netsh` 和 `wlanapi.dll`，把结果整理成 JSON 交给前端渲染。这就是 Electron 应用的做法，只是壳换成了浏览器。

**Wi-Fi 能做的**

- 扫描：`netsh wlan show networks` 只读系统缓存，缓存几十秒才更新一次，经常只显示 1 个。所以先调 `tools/wlan-scan.ps1`（P/Invoke `wlanapi.dll` 的 `WlanScan`）强制扫一次，实测同一环境下从 1 个网络变成 13 个
- 连接已保存的网络：`netsh wlan connect`
- 连接新网络：按 WPA2-PSK 生成 profile XML → `netsh wlan add profile` → connect
- 断开：`netsh wlan disconnect`
- **回滚保护**：切网前记下当前 SSID，20 秒内连不上就自动切回去。这台机器连着公司网，一次点错不该把整台机弄掉线
- **企业级网络（802.1x）不做密码表单**：`MIOffice-5G` 这种要账号或证书，硬塞密码只会失败并断网，直接提示并打开系统设置面板

**蓝牙（本轮做到 P1）**

- 列出真实已配对设备（`Get-PnpDevice -Class Bluetooth`，按 `DEV_xxx` 过滤掉服务节点，按设备名去重）；HID 遥控器（如 `MI RC`）不在界面显示，遥控器设置内容已随功能删除
- 「添加新设备」打开 Windows 蓝牙面板
- 应用内扫描/配对需要 WinRT 的 `DeviceWatcher` + `PairAsync`，得引一个 C# 宿主（本机没有 Windows SDK 的 `Windows.winmd`），押后到 P2

接口：

```
GET  /json/net/status       网卡状态 + 已保存配置
GET  /json/net/scan         扫描（默认强制扫，?cached=1 只读缓存）
GET  /json/net/job          连接任务进度
POST /json/net/connect      {ssid, password} 连接
POST /json/net/disconnect   断开
POST /json/net/panel        打开系统 Wi-Fi 设置（企业级认证用）
GET  /json/bt/devices       已配对蓝牙设备
POST /json/bt/panel         打开系统蓝牙面板
```

## 手机外观页（扫码改外观）

电视上「控制中心 → 个性化」不再显示设置列表，点开直接出二维码；面板右上角有返回圆钮，点它或按返回键关闭。手机在同一 Wi-Fi 下扫码即可打开「外观」页。
也可以直接访问启动日志里打印的地址：`http://<局域网IP>:8787/r/<8位口令>/`。

只保留一个「外观」栏目：

- **壁纸** —— 内置航拍图 / 手机相册上传 / 当前壁纸高亮，暗化程度、漂移动画
- **屏保** —— 内容（航拍 / 照片）与等待时长；默认 2 分钟，可选 30 秒 / 1 分钟 / 2 分钟 / 3 分钟

原来的「控制主屏幕」（排序、改名、隐藏）与「更多」页签已删除，`public/arrange.html` 一并移除，手机入口改指向 `public/phone-looks.html`。电视端「个性化」里的壁纸、按键音效、屏幕保护、屏保内容四行也不再显示；按键音固定默认 200%，屏保默认 2 分钟。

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
GET  /r/<token>/                    手机「外观」页
GET  /r/<token>/api/state           同上，带口令的入口
POST /r/<token>/api/settings        改设置（字段白名单 + 区间夹取）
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
- 音乐应用用 iframe 驻留在桌面里（`#appHost`），回桌面只是隐藏、不卸载，**音乐继续播放**；再点磁贴秒回，但每次都会重新播启动动画
- 主音乐页顶部搜索：点「搜索」后旧内容先退、结果从右侧推进；点右上角 U 形返回时主页从左侧推回，顶部房子/返回图标同步做 handoff，不再硬切或双列表重影
- 每次进 Apple Music 都会播启动屏（深色底 + Apple Music 图标/字标 + 2s 进度条，2.2s 开始淡出，总约 2.68s，与 Apple TV 启动屏实测时长一致）；`/music` 首帧 `am-ready` 只决定应用壳何时露出，不再缩短动画
- 音乐首页是 iPhone Duo 式**流动歌曲墙**：推荐歌单的前排曲目融合去重成 72 首歌曲池，三行 300px 圆角封面错位向右匀速无缝循环；平时只显示封面，悬停/聚焦放大并浮出歌名歌手，点击直接播放（队列=全部融合歌曲），底部玻璃迷你播放条显示当前歌曲。首页数据走 20s 组合缓存 + 服务端启动预热，API 抖动时自动重试/回退上次成功结果。
- 音乐 `iframe` 在桌面里是隐藏状态载入的，Chromium 会把懒加载封面丢在 `complete=true / naturalWidth=0`；首页歌曲墙首屏主段封面 eager 预热、镜像段 900ms 后复用缓存补齐，`am-show/focus/pageshow` 时强制补拉失败图，进音乐不会再看到整页黑块封面。
- Apple TV 详情层从右侧 2.6% 推进、退出反向滑回并淡出；播放器从详情淡入黑场，退出再淡回详情；两处都沿用 `--dur-page` / `--ease-focus`，不再瞬间 `display:none/block`
- Apple TV 详情返回键与 Apple Music 的 `#backBtn` 同一套：88×60 玻璃胶囊 + 34px U 形回转箭头，hover 反白；不再用 X 圆钮
- Apple TV 顶栏内容整体下移 1.4vh（品牌 / tab / 右侧主页键一起），黑色渐变仍从最顶部铺满
- Apple TV 每个有标题的货架右上角有 Music 同款左右胶囊：44×30、15 圆角、18px 箭头，右对齐内容右缘；点一下只平滑滚动当前行 80% 视口，首尾自动 disabled，不移动焦点
- Apple TV 顶栏「立即观看 / 资料库 / 搜索」鼠标切换有方向感过渡：旧内容先淡出并退 1.2%，新分区从反方向推入；单层完成，不叠两张列表
- Apple TV 搜索结果按 14ms 逐张淡入上推，最多错峰前 9 张；本地结果与远端同批结果用 id 签名去重，不会二次闪烁
- Apple TV 鼠标悬停海报磁贴会轻微放大 1.045 并加投影，移开回弹；键盘焦点 1.08 + 白环优先，不会被 hover 缩小
- Apple TV 主视觉「更多信息」用不透明整层从右滑入/滑出，首页反向 -1.4% 让位，返回落在原按钮；不做文字交叉淡化
- 点「Windows 桌面」磁贴会先播 Windows 启动屏（四格标志 + 2s 进度条），动画走完才把窗口收进任务栏；恢复时自动清掉遮罩
- 应用内按返回键 → `postMessage('am-home')` → 桌面接管焦点并落回 Apple Music 磁贴

## 性能

量法：`node test/perf.js`，用 CDP 读 `Performance.getMetrics`，打的是各阶段**主线程**耗时（TaskDuration / ScriptDuration / LayoutDuration 的差值），不是观感。

三条铁律（都是被这台机器教出来的）：

1. **不要对整屏做 `backdrop-filter`。** 每次开合都要把底下的画面重新采样一遍，实测能按住主线程十几秒（控制中心早期 `blur(50px)`、设置面板早期 `blur(37px)`），CDP 求值直接超时。要毛玻璃就"铺一份同一张壁纸 + 静态模糊一次"：视图面板用 `.glass`，控制中心用 `#cc::before`（`background-attachment:fixed` 保证取到的是同一块壁纸区域）。
2. **`AudioContext` 别在第一次按键时 new。** 建一次要 300~600ms，全记在那一下按键的 script 时间里。现在页面空下来就 `warmAudio()` 建好并挂起，按键只 `resume()`。
3. **列表别每次按键重建 DOM。** 方向键只切 `.focused` 类，`innerHTML` 只在内容真的变了才换（`lastHTML` 比对），否则一次按键 10~15ms。

实测（1600×900，无头 Edge，同一台机器）：

| 动作 | 优化前 | 优化后 |
| --- | --- | --- |
| 开控制中心（task / script） | 656ms / 603ms | **72ms / 1.6ms** |
| 列表连按 ↓ 12 次（task / layout） | 173ms / 30ms | **52ms / 4.8ms** |
| 回桌面（task） | 13.8ms | **5.9ms** |
| 首次开网络视图（task） | 213ms | 314ms（要现场注入模块 css/js） |
| 再开一次（已缓存） | — | **40ms** |
| 首屏 DOMContentLoaded / load | 2394ms / 3153ms | **872ms / 1503ms** |

首次开视图那 100ms 是懒加载的代价，换来首屏少下 4 个文件；模块在 `requestIdleCallback` 里已经预取过，真正常见的"点开设置"是 40ms 那一档。

## 回归测试

`test/` 下是一套不依赖任何 npm 包的回归用例，用 Edge 无头模式 + CDP 发**真实键盘事件**，检查的是纯 DOM 几何和网络请求，不是截图比像素。

```bat
:: 先确保 server.js 在跑（8787 有响应）
node test\regression.js
```

可选环境变量：`BASE`（默认 `http://127.0.0.1:8787`）、`CDP_PORT`（默认 9333）、`SHOT_DIR`（给了就把每步截图存到该目录）。

- `test/cdp.js` —— 无依赖 CDP 驱动，导出 `launch/connect/key/shot/evalJS/sleep/waitFor`
- `test/regression.js` —— 16 组用例，都是"踩过并修过"的坑，改坏了会立刻红
- `test/png.js` —— 手写的最小 PNG 解码 + 12×12 平均色网格，用来算两张截图的差异/亮度（诊断壁纸闪烁时写的）
- `test/perf.js` —— 主线程性能采样（开控制中心 / 开视图 / 列表滚动 / 回桌面），改完 UI 先跑它看有没有退步
- `test/diag-view.js` —— 视图挂载/返回/壁纸序列/控制台报错的诊断脚本，截图写到 `out/view/`
- `test/diag-backflash*.js` —— 当初追"返回桌面闪一下别的壁纸"用的录帧脚本，留作工具

| 用例 | 守住什么 |
| --- | --- |
| R1 | 桌面启动就有选中框（磁贴重建后焦点不能丢） |
| R2 | 进应用再返回，焦点回到原磁贴 |
| R3 | 网络视图首屏 < 1.5s 出画面和选中框（不许等 netsh 白屏） |
| R4 | 网络列表 ↑↓ 一路到底，焦点跟随滚动、选中卡片不被容器裁切 |
| R9 | 应用在前台时屏保不会自己开在底下（临时把 saverSec 改 2 秒验证） |
| R10 | 从设置视图返回桌面，壁纸 URL 不变、不被重新请求 |
| R11 | 返回桌面无长任务、退出 < 800ms、焦点已恢复 |
| R13 | 控制中心（键盘和鼠标两条路）开设置时**不连带打开应用**：视图开在 `appHost` 之上，`appHost` 必须保持关闭；视图里按 Enter 也不许把应用撬开 |
| R14 | 设置列表不卡住：进视图 1.2s 内 `#list` 就有选中框；连按 ↓ 索引严格 +1、↑ 严格 -1；`N` 分钟后再进来"已连接"那张仍是 `sticky` 置顶 |
| R15 | 详情能滚到底：进入「详情」后 ↓ 让 `scrollTop` 单调增大、按到底时最后一行真的进视口、滚动条 `.sbar` 亮着 |

注意：

- 跑之前清掉残留的无头 Edge，否则会抢 9333 端口导致求值超时：
  `Get-CimInstance Win32_Process -Filter "Name='msedge.exe'" | ? { $_.CommandLine -like '*--headless*' } | % { Stop-Process -Id $_.ProcessId -Force }`
- 用例**不碰 Wi-Fi 连接**：进入网络列表只做上下移动，不按 Enter，不会触发连接/回滚。
- R9 会临时改内存里的 `SETTINGS.saverSec`（不落盘），跑完自己复原。
- 无头 Edge 解不了 H.264，播放器只验证到 UI 层，实际解码得在真窗口看。
- 窗口小于约 1200×700 时整屏截图会全黑，诊断脚本一律用 1600×900。

## 测试

测试脚本在 `test-script/`，环境搭建步骤见 **`test-script/SETUP.md`**，用例与覆盖见 `test-script/HANDOVER.md`、`test-script/COVERAGE.md`，缺陷单在 `jira/BUGS.md`。
