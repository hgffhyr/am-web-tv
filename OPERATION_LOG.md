# 操作历史

> 规则：本仓库只在本地提交，未经确认不 push。每一步操作按下表追加，失败也记录。

## 2026-12-05

| 时间 | 步骤 | 操作 / 命令 | 结果 |
| --- | --- | --- | --- |
| 16:20 | 云端补全历史 | `git fetch --unshallow origin` | 成功，`is-shallow-repository=false` |
| 16:23 | 云端打包 | `git bundle create /tmp/atv-full2.bundle main feature/apple-tv` | 176.4MB，含 main `2292a05` 与 feature/apple-tv `dd469d2` |
| 16:26 | 上传中转 | `FileBatchUpload /tmp/atv-full2.bundle` | 成功，得到临时下载地址 |
| 16:29 | 本地下载 | `Invoke-WebRequest <临时地址> -OutFile %TEMP%\am-web-tv-full2.bundle` | 176.4MB |
| 16:29 | 本地拉 main | `git clone -b main --no-hardlinks <bundle> C:\Users\24368\Doubao\chats\2026-12-05\am-web-tv` | 成功，HEAD `2292a05`；确认 `public/appletv.html` 不存在 |
| 16:30 | 配置本地身份 | `git config user.name/user.email` | 使用仓库原作者 `hgffhyr <2436822036@qq.com>` |
| 16:31 | 提交操作日志 | `git add OPERATION_LOG.md; git commit` | 本地提交 `4cd6f2f` |
| 16:32 | 建功能分支 | `git checkout -b feature/apple-tv main` | 从 `2292a05` 拉出本地分支 |
| 16:32 | 添加 Apple TV | `git cherry-pick a3db34c^..dd469d2` | 5 个提交全部应用，HEAD `e59a1ff` |
| 16:33 | 保持 main 只读 | `git branch -f main 2292a05` | 本地 main 回到 `2292a05`，不携带业务提交 |
| 16:34 | 叠加本地修改 | 复制旧目录 `public/appletv.js` | 仅 3 处滚动复位差异，7 行新增 |
| 16:35 | 复制运行资源 | 从旧目录复制 `node.exe`、`build/lib`、`build/splash.png`、`netease/node_modules` | 新目录可独立编译运行，资源不纳入 git |
| 16:36 | 配置 VS Code | 新建 `.vscode/tasks.json`、`.vscode/launch.json` | `build: AM-TV` 任务 + `run: server` + WebView2 调试配置 |
| 16:37 | 本地编译 | 按任务同参数执行 `csc` | 成功，`build/AM-TV.exe` 94,720 字节，附带 pdb |
| 16:31 | 切换本地服务 | 停旧服务 pid 1164，启动新仓库 `node.exe server.js` | 新服务 pid 18752，`/json/appletv/home` 返回 200 |
| 16:32 | 页面验证 | Edge 无头 1920×1080 截 `build/atv-local-verify.png` | 首屏回主视觉，左侧 3.6vw 留白完整，第一列海报未被裁 |
| 16:33 | 启动 WebView2 | `build\AM-TV.exe` 首次启动失败，日志只有 start | 定位到宿主按 exe 所在目录找 `node.exe/server.js`，build 目录不满足 |
| 16:34 | 调整宿主位置 | 复制 exe、pdb、三个 WebView2 dll 到项目根目录后启动 | 成功，窗口 `Aerial 桌面 · Web 复刻`，WebView2 加载 8787 |
| 16:34 | 打开 Apple TV | 通过 CDP 9222 执行 `openApp('Apple TV')` | 成功，壳内切入 Apple TV，进程保持运行 |
| 16:35 | 修正 VS Code 任务 | 增加 `stage: AM-TV`，运行/调试改为根目录 exe | 任务链改为 build → stage → run，符合宿主目录要求 |
| 16:36 | 前台展示 | 将 AM-TV 窗体置顶并切到前台 | 全屏显示 Apple TV，进程 pid 23756 |
| 16:39 | 新增一键启动 | 新建根目录 `启动 Apple TV.bat` | 检查 exe/node/server，已在运行则提示，否则拉起宿主 |
| 16:40 | 修正脚本 | `find` 改为 `%SystemRoot%\System32\find.exe`，`timeout` 改 `ping` | 避免 Git 自带 find 和输入重定向报错 |
| 16:40 | 一键启动实测 | 关闭旧进程后双击脚本 | 成功拉起 `AM-TV.exe` pid 288，WebView2 页面加载完成 |
| 16:44 | 桌面入口 | 创建 `C:\Users\24368\Desktop\Apple TV.lnk` | 指向 `启动 Apple TV.bat`，使用 `app.ico`，窗口最小化运行 |
| 16:45 | 搜索接口审计 | 检查 `appletv-source.js` 路由与 `public/appletv.js` 的 `renderSearch` | 确认无 `/json/appletv/search`，前端只过滤已加载的 155 部 |
| 16:47 | 探测站内搜索 | 请求 `https://keke1.my/api/index.php?action=search&kw=女佣` | 200，返回 30 条，含 `id/name/pic/remark/year/type_name` |
| 16:48 | 后端补搜索 | 新增 `mapSearchItem` / `loadSearch` / `GET /json/appletv/search?q=` | 5 分钟缓存，单次最多 30 条，海报走既有 `/img` 代理 |
| 16:49 | 前端接全站 | 搜索改为本地秒回 + 260ms 防抖请求全站；请求序号防错位 | 搜索中/失败/结果数都有提示，结果复用 `toItem` 与详情/播放器 |
| 16:52 | 接口验证 | 重启 8787 后请求 `/json/appletv/search?q=女佣` | 200，30 条，首条「千金女佣」；海报代理 200 `image/webp` |
| 16:54 | 实机验证 | WebView2 内 `ATV.search('女佣')` | 网格 30 张卡片，提示「女佣 · 30 个结果」，截图 `build/atv-search-api.png` |
| 16:57 | 自测 | `test-script/atv-check.js` 跑 8787 | 17/20：搜索 3 项全过；播放器 3 项未通过（片源未出画面），已记录 |
| 16:59 | 保留类型筛选 | 「剧集 / 电影 / 年份」跳过站内请求，仍走本地筛选 | 实测「剧集」87 部，不触发全站搜索 |
| 17:01 | 定位 logo 裁剪 | 读取 `#nav .brand svg` 的 `getBBox()` | 路径左边界 `x=-1.855`，原 `viewBox="0 0 24 24"` 把左侧裁掉 |
| 17:02 | 修复 logo | 导航与主视觉两处 Apple logo 改 `viewBox="-3 0 24 24"` | 左侧留出 1.14 单位余量，实机截图 logo 完整 |
| 17:04 | 定位继续观看 | 检查 `applyProgress()` 与 `closeDetail()` | 电影冷启动 `dur=0` 被跳过；返回首页也未重排货架 |
| 17:05 | 修继续观看 | 新增 `atv.resume` 比例快照；退出详情时重排首页并按 id 恢复焦点 | 冷启动与返回首页均出现「继续观看」，实测 40%/50 分钟 |
| 17:08 | 定音效方案 | 对比 GitHub 上的 Tuna / Pizzicato / XSound / EffeTune / Resonance Audio | 选 XSound：MIT、单文件、有 Equalizer/Compressor/Booster、可接 MediaElementSource |
| 17:10 | 下载依赖 | `Invoke-WebRequest` 取 `xsound@4.3.35/build/xsound.min.js` 与 LICENSE | `public/vendor/xsound.min.js` 420,576 字节；`xsound.LICENSE.txt` 1,120 字节 |
| 17:12 | 删字幕/画中画 | 删除 `#pCtl` 两个字幕/画中画按钮、`PS_BASE` 字幕行、`SUB_OPTS`/`AUDIO_OPTS` 与 PiP toast | 底部控制从 6 键变 4 键：播放、-10、+10、音效；信息层只留音效/信息（剧集加下一集） |
| 17:15 | 接 XSound | 新增 `MediaElementSource → Equalizer → Compressor → Booster → Gain → Limiter → destination`；默认杜比·标准，7 个预设 | 默认不接管音频，选非关闭预设才建图；`atv.sound` 持久化；关闭用旁路，不断开 MediaElementSource |
| 17:18 | 改公开状态 | `ATV.state()` 用 `sound` 替代 `subs/audio`；新增 `ATV.sound()` 调试快照 | 可读 `engine/context/eq/comp/boost`，便于自测确认不是假 UI |
| 17:20 | 实机验证 | WebView2 内 `ATV.play` 真实片源，切「杜比·电影」「夜间」「关闭」 | `video.readyState=4` 正常播放；`ATV.sound()` 显示 `engine=true/context=running`，参数随预设变化；截图 `build/atv-sound-menu.png` |
| 17:24 | 自测 | 无头 Edge 跑 `test-script/atv-check.js` | 17/20；信息层 3 行与音效行通过，失败仍是既有真实片源 3 项（与音效改动无关） |
| 17:29 | 本地提交 | `git add public/appletv.html public/appletv.js public/vendor/xsound.* test-script/atv-check.js module_appletv_contract.md OPERATION_LOG.md`；`git commit` | 本地提交（`git log -1` 可查），未 push，等待本地验收 |
| 17:35 | 精简音效 | `SOUND_OPTS` 只留 `surround`（原电影参数，改名为「杜比 · 环绕」）与 `bass`（参数/名称不变） | 删除关闭/标准/电影/对白/夜间/音乐；默认 `surround`；旧 `movie` 自动迁移，其他旧值回退 |
| 17:36 | 实机复验 | WebView2 内播放真实片源，切「环绕」「低音」 | 两档 EQ/压缩参数正确；`ATV.sound()` 均为 `engine=true/context=running`，视频正常播放 |
| 17:38 | 定位继续观看排序 | 检查 `buildRails()` 的 `watching` | 只做 `filter`，保持目录顺序；`atv.resume` 无最近观看时间字段 |
| 17:39 | 实现最近观看最左 | `atv.resume[id]` 新增 `u: Date.now()`；`buildRails()` 按 `u` 倒序 | 实测 seed 两条进度：u 较大的「主厨的餐桌：名厨云集」排在「女佣」左边；旧数据无 u 保持目录顺序 |
| 17:39 | 收尾清理 | 删除测试产生的 `soundtest` 记录，恢复原 `atv.resume` | 用户已有继续观看数据未动 |
| 17:39 | 提交精简 | `git add public/appletv.js module_appletv_contract.md OPERATION_LOG.md`；`git commit -m "feat(appletv): 音效精简为环绕和低音"` | 本地提交 `794bb71`，未 push |
| 17:44 | 探测豆瓣接口 | 请求 `m.douban.com/rexxar/v2/subject_collection/movie_top250`、`tv_hot` | 均 200；top250 250 部、tv_hot 207 部，需带浏览器 UA + `Referer: https://m.douban.com/` |
| 17:46 | 确认片库重合 | 对比豆瓣 `movie_showing`/`tv_hot` 与 keke1 目录 156 部 | 当前热映/热剧同名 0 部；改用豆瓣 top250 电影 + tv_hot 剧集，按片名搜旧源 |
| 17:47 | 后端接豆瓣 | `appletv-source.js` 新增 `mapDoubanItem/loadDoubanCollection/loadDoubanDetail`；首页 `source:"douban"`，失败回退 keke1 | `/json/appletv/home` 200，hero 5、两排各 24、items 204；海报代理 200/73KB |
| 17:48 | 播放匹配 | `loadSearch` 按片名搜索 + 年份 ±1 匹配；无片源返回 `playable:false` | `肖申克的救赎` playable=true（2 线路）；`小城良方` playable=false，详情显示「暂无片源」 |
| 17:49 | 前端接豆瓣 | `toItem` 透传 provider/doubanId/score/desc；`loadDetailFor` 分支 `/douban-detail`；`paintDetail`/`playItem` 处理无片源 | 卡片评分角标、Hero「豆瓣 电影/剧集」；豆瓣剧集《两京十五日》实播 `dur=2745s`，video readyState=4 |
| 17:51 | 播放地址预热 | 新增 `startPrefetch`：Hero+两排 48 部，串行每部间隔 1 秒；`/json/appletv/prefetch` 查看进度 | 首次全量 48/48 完成；`肖申克` 详情命中缓存耗时 0.06s |
| 17:52 | 处理 429 | keke1 搜索/详情加 1.6s 串行闸门、429 退避 15~20s；用户搜索/详情暂停预热 3~6s | 二次预热 48/48、failed=0，无 429；搜索「女佣」30 条正常 |
| 17:53 | 自测 | `test-script/atv-check.js` 更新豆瓣首页/搜索等待/豆瓣货架断言后重跑 | 17/20；3 项失败仍为既有真实片源开播/时长/暂停（WebView2 实机播放正常） |
| 17:55 | 文档 | 契约升到第十二版，补豆瓣路由/预热/限流/无片源边界 | 本地待提交，未 push |
| 17:59 | 磁贴焦点框 | `.card.f` 改为 `0 0 0 4px #fff` 外环 + 原深投影，对齐 Apple Music `.card.focus` | 无头截图 `build/atv-focus-ring.png` 白环完整；保留 1.08 缩放/12px 圆角 |
| 18:07 | 长按移动修复 | `menuAct()` 先置 `moveMode` 再关菜单，保持编辑抖动；`moveSwap()` 防抖 POST `/json/layout`，Enter/返回立即保存并回写 `layoutV` | 长按 → 移动 → 右移 → 已放下；刷新后顺序保持；右键菜单进入移动也验证；`build/atv-check-latest.log` 17/20（3 项既有播放环境问题） |
| 18:07 | 全页面回归 | 主页/控制中心/个性化/长按菜单/图标库/二维码/Apple Music/Apple TV/影视/网络/遥控器/手机控制台逐页 smoke | 0 未捕获异常；网络、遥控器旧地址正确跳回主页对应视图 |
| 18:12 | Apple TV 货架上键 | `pressUp()` 在 `rail` 先 `F.row--` 逐排上移；只有第一排才去 hero/nav | `rail:2:0`：↑ 到 rail1 → rail0 → hero → nav；资料库两排同样回到 rail0 再回 nav |
| 18:20 | 边界按键动画 | 新增 `bumpEdge(dir)` 与 `.bump-up/down/left/right`：顶到边界时当前焦点朝按键方向轻顶再回弹，`translate` 不覆盖焦点缩放；同元素同方向 320ms 内不重复起跳 | 专项 `test-script/atv-edge-check.js` 7/7；WebView2 实机顶栏 ↑ 与货架 ← 命中 `atvBumpUp/Left`；全量 `atv-check` 20/20 |
| 18:35 | 搜索确定提交 | `input` 只走 `searchDraft()`，不再发请求；`submitSearch()` 仅在 OK/Enter 触发，先本地过滤再全站搜索并合并去重；请求序号丢弃旧响应 | `大明王朝`/`大明王朝1566` 输入中均 0 卡、提示按确定；确定完整片名 40 卡、首张「大明王朝1566」；专项 4/4、全量 20/20、WebView2 实机通过 |
| 18:48 | 主页去豆瓣前缀 | `home.watch` 标题改为「电影」「剧集」；`appletv.js` 加 `railTitle()` 兼容旧缓存；Hero 类型/来源改为「电影/剧集」「推荐」 | WebView2 货架 `["继续观看","电影","剧集"]`，Hero/货架均无「豆瓣」；全量 20/20 |
| 18:58 | 搜索页去掉全部片目 | `searchDraft()` 空查询只渲染「搜索电影和剧集」空态，不再铺 `CATALOG.items`；`.sgrid .nores` 跨满六列 | WebView2 搜索页 0 卡片、无「全部片目」；专项 5/5、全量 20/20、边界 7/7 |
| 19:05 | 修复 Apple TV 主页返回不回桌面 | `pressBack()` 在顶栏调用 `parent.amHome()`；跨域回落 `postMessage('am-home')`；独立打开才 `history.back()` | WebView2 实测 `appHost on` → Esc → `off`，回 Aerial 桌面；全量 20/20、边界 7/7、搜索 5/5 |
| 20:20 | 首页改接站内主题、移除豆瓣 | `appletv-source.js` 删除豆瓣发现/按片名匹配/douban-detail，新增 `TOPICS` 抓 `douban-top` 4 页电影与 `toplxj` 3 页剧集；卡片 vid 直连详情；电影错误集数标记收敛 | `/json/appletv/home` source=topic、98 电影 + 65 剧集、items=163、Hero 肖申克；WebView2 首屏 48 卡无豆瓣；全量 21/21、边界 7/7、搜索 5/5 |
| 20:40 | 删除右上角紫色头像 | `appletv.html` 移除 `.avatar` 节点，`appletv.css` 移除紫色渐变样式；`atv-check` 增加不存在断言 | WebView2 顶栏右侧无紫点；全量 22/22 |
| 21:05 | 电影/剧集各改两排 | `buildRails()` 将每个首页货架拆成 12+12 两段，`railRows` 按视觉排记录；第二排无重复标题，`.rail.cont` 收紧间距 | 首页 4 个视觉排、电影/剧集各 12+12；`atv-check` 23/23、边界 7/7 |
| 21:22 | 主视觉避开《霸王别姬》 | 服务端 Hero 过滤该片后再取 5，前端 `loadHome()` 二次兜底；影片仍在电影货架 | Hero 为肖申克/你却爱着一个他/百日谎言/泰坦尼克号/今天是太阳雨；全量 24/24 |
| 21:46 | 末行焦点与底部留白 | `#scroll` 加 `scroll-padding-bottom:9vh`，`#rails` 加 `padding-bottom:9vh`；边界测试新增末行留白断言 | 末行焦点卡片底部距视口 85px，白环不被裁切；边界 8/8、全量 24/24；WebView2 已重载 |
| 22:18 | 纵向焦点居中 | 货架 `scrollIntoView` 由 `block:"nearest"` 改为 `block:"center"`；回主视觉时 `#scroll` 平滑回顶；边界测试补两项 | 上移后焦点顶部距视口 330px，不再压顶栏；连续上移回顶 scroll=0；边界 10/10、全量 24/24 |
| 22:41 | 修复第二排焦点裁切 | 定位到 `.rail.cont .row` 顶部仅 `.2vw`，卡片 1.08 缩放 + 4px 白环被本排 `overflow-y:hidden` 裁掉；顶部内边距改为 `1.4vw`，并补两条白环完整性断言 | 第二排焦点距上沿 15px、下沿 5px，白环完整；边界 12/12、全量 24/24；WebView2 已重载 |
| 19:10 | 分析广告来源 | 对《大明王朝1566》第一集 711 个分片做 16KB `Range` 头扫描：第 135–139 片 SPS 从正片 `640028…` 变为 `64001f…`，首片 PTS 从 538.04s 回绕到 1.48s，第 140 片恢复到 542.28s；m3u8 无 CUE/DATERANGE/SCTE-35 | 确认是站点把广告 TS 硬切进分片，清单标签过滤无效；广告 540.8–559.8s 约 19s；第二集广告 132–137 片、约 21s，不能用固定 9 分钟偏移 |
| 19:20 | 新增广告识别模块 | 新建 `appletv-adscan.js`：`probeSegmentHead()` 解析 PAT/PMT、首个视频 PES PTS、H.264/HEVC SPS；`findAdRuns()` 用最高频 SPS 作正片基线，连续非基线 ≥2 片且 ≥5s、PTS 回绕并接回才判广告 | 真实样本识别出第 135–139 片、19s；SPS 变化但 PTS 连续时返回 0 段 |
| 19:28 | 服务端清单剔除（方案 1） | `appletv-source.js` 增加 `HLS_AD` 缓存、16KB Range 头读取、抽样 2/3 片 + 命中区 ±8 片补扫、`rewritePlaylist()` 按索引跳过广告、按需补 `#EXT-X-DISCONTINUITY`、导出 `__test` | 单测首轮 7/8，定位到跳过分片时 `#EXTINF` 仍留在输出；补 `#EXTINF` 待处理分支后 8/8 |
| 19:32 | 重启服务加载广告模块 | 停旧 `node server.js` PID 23912，启动新 PID 13532；请求首页 200 | 首次请求《大明王朝1566》第一集清单 10.1s，711→706 片，5 个广告分片全部消失；第二集 8.0s，715→709 片 |
| 19:34 | 修复相对分片地址 | 首次真实扫描返回 0 段，定位到媒体清单分片是相对文件名，`readSegmentHead()` 直接 fetch 失败；改为 `new URL(segs[i].url, src).href` 后再探针 | 重新扫描得到 135–139 五片、19s；真实接口清单 706 片、无广告文件 |
| 19:36 | 回归验证 | `node test-script/atv-ad-check.js`、`atv-check.js`、`atv-edge-check.js` 全部跑一遍 | 广告专项 8/8、全量 24/24、边界 12/12；服务端仍为新代码 PID 13532 |
| 19:55 | 方案改为边看边缓存 | 放弃 `handleHls` 开播前 `getAdCuts` 阻塞；新增 `SEG_CACHE`、`PLAYLISTS`、`SEG_INDEX`，`loadSegment` 首次回源整片缓存，`noteSegment` 缓存内探针 | 清单立即下发；`atv-cache-check` 首帧约 1.5s；命中缓存 3ms |
| 20:05 | 新增 admap 与前端跳过 | 新增 `GET /json/appletv/admap`；HLS `maxBufferLength=120`；前端 `startAdMap()` 每 900ms 轮询，`skipAd()` 到广告起点 seek 终点 | 广告区间 `540.8–559.8s`；538s 起播 9 秒后到 566.3s；duration 仍 2842.92s（首播原时间轴） |
| 20:14 | 广告区间落盘 | `AD_MAP` 按清单 hash 写 `build/atv-admap.json`；`registerPlaylist` 启动时回填已有区间；`fresh=1` 时直接删广告片 | 文件 208 字节，记录 135–139；二次 fresh 706 片、duration 2823.92s，广告文件不出现 |
| 20:18 | 续播进度保护 | `startVideo` 仅 `at=0` 带 `fresh=1`；`closePlayer` 用 `tSave = P.t + removedBefore(P.t)` 写回原时间轴；`ADMAP.filtered` 时不再重复 seek | 首次/二次播放共用同一份原始进度；避免删 19 秒后进度前移 |
| 20:22 | 回归 | `atv-check` 24/24、`atv-edge-check` 12/12、`atv-ad-check` 8/8 | 全部通过；服务端已加载最新代码，桌面入口保持可用 |

## 失败记录

| 时间 | 问题 | 处理 |
| --- | --- | --- |
| 16:23 | 浅历史 bundle 克隆报 `remote did not send all necessary objects` | 放弃浅包，改完整包 |
| 16:27 | 完整包仍缺对象，检查发现云端仓库本身是浅克隆 | 云端执行 `git fetch --unshallow origin` 后重新打包 |
| 16:57 | 自测「真实片源开播/时长/暂停」3 项失败，`video.readyState` 未起来 | 与搜索改动无关；清单与分片接口实测 200，待单独排查 hls.js/无头播放环境 |
| 17:07 | 首次 CDP 验证读错 iframe（读了 `appFrame`，Apple TV 在 `toolFrame`） | 改用 `toolFrame` 后拿到 `ATV` 与页面 DOM |
| 17:11 | `raw.githubusercontent.com` 域名解析失败，LICENSE 未下载 | 改从 jsdelivr npm 包取 `LICENSE`，成功 |
| 17:50 | 首版预热 48 部时 keke1 搜索连续返回 429 | 加 1.6s 串行闸门 + 429 退避；用户请求优先暂停预热；二次预热 failed=0 |
| 19:28 | 广告单测「剔除广告分片后保留正片」失败，输出仍含 4 条 `#EXTINF` | 跳过 URI 时只清空了 `pending`，但 `#EXTINF` 被当普通标签直接写出；补 `#EXTINF` 入 `pending` 后通过 |
| 19:32 | 首次真实接口过滤后仍 711 片、0 段广告 | 媒体清单分片为相对地址，扫描直连 fetch 失败；按清单地址补全绝对 URL 后识别 135–139 片 |
| 19:39 | 首次扫描约 8–10 秒，播放前会等待 | 已加清单 hash 缓存（成功 6h、失败 5m）；超时 25s 放行原清单；后续可考虑详情页预热，当前先保证可播 |
| 20:05 | 渐进识别曾在只缓存 2 个广告片时就下发区间 | `findAdRuns()` 在下一片未缓存时不再确认结束，等下一片正片进缓存后再出完整区间 |
| 20:14 | `fresh=1` 只加在主清单，子清单 URL 没带 fresh，二次播放仍 711 片 | `rewritePlaylist()` 给子清单代理 URL 也追加 `&fresh=1`；实测 fresh 706 片 |
| 20:17 | 分片先缓存、后注册清单时 `SEG_INDEX` 为空，探针不生效 | 真实 HLS 顺序是先取子清单再取分片；测试脚本改为先请求子清单注册，再填充缓存 |

## 2026-12-05 音乐页右键取消磁贴集成

- 从 `feature/music-card-remove` 取最终 `public/app.js`、`index.html`、`style.css`、`module_music_contract.md` 到当前 `feature/apple-tv`。
- `app.js?v=72`：右键长按 600ms 弹确认框；确认后写 `amHiddenCards`，刷新仍隐藏。
- 自测：右键弹窗、松手保持、左键进详情、卡片 10→9 且持久化。

- 实机验证：WebView2 内右键《烂片神曲 | 自古烂片，多出神曲》600ms，确认框正常弹出；提交 `eb65e2d`。

## 2026-12-05 搜索观看历史补进「继续观看」

- 根因：`buildRails('watch')` 的 `watching` 只遍历首页 `CATALOG`；搜索发现的片只在当次会话由 `toItem()` 注册，刷新后首页接口不返回，`atv.resume` 里有记录也不会显示。
- 修复：
  - `closePlayer()` 写 `atv.resume[id]` 时新增 `m: resumeMeta(it)`，保存标题、类型、年份、封面、集数、时长等磁贴快照。
  - 冷启动新增 `hydrateResume()`：先 `hydrateResumeMeta()` 用 `m` 补 `CATALOG`；旧数据没有 `m` 的按最近 `u` 取前 12 个请求 `/json/appletv/detail` 补元数据，成功后再回写 `m`，避免每次启动重复请求。
  - `boot()` 首屏渲染后异步 `hydrateResume()`，完成再 `applyProgress()` 并重建「继续观看」，不阻塞首屏。
- 自测（live WebView2，`appletv.html?embed=1`）：
  - 修复前 `ATV.items()` 只有 `320725`、`96713` 有 progress；`atv.resume` 另有 6 条不在首页目录。
  - 首次执行远端补全后，`ATV.items()` 中 progress>0 变为 6 条：大明王朝1566 / 寻梦环游记 / 疯狂动物城 / 性爱自修室第一季 / 末路爱侣 / 两大无猜；「继续观看」DOM 从 2 张恢复为 6 张。
  - 再次刷新只走 `m` 快照，6 条仍然保留，不再发 detail 请求。
  - 截图：`test-script/shots/atv-continue-hydrated2.png`。
- 遗留：`atv.resume` 旧条目超过 12 个时只补最近 12 个；如需全量，可后续做分批后台补全。
## 2026-12-05 修复剧集列表第 1 集按 ↓ 无效

- 根因：`pressDown()` 只有 `detail → deps` 的进入分支，`deps` 分区内没有 Down 分支；焦点落在第 1 集后再按 ↓ 直接落到函数末尾 `return`，什么也不做。
- 修复：`deps` 内 `F.dep < eps.length - 1` 时 `F.dep++` 并 `paint()`；最后一集按 ↓ 才 `bumpEdge("down")`。
- 自测：
  - live WebView2 打开《今天是太阳雨》详情，`ATV.detail('456623')`；首次 ↓ 焦点到第 1 集，再按 ↓ 焦点到第 2 集（`.ep.f[data-ep="2"]`）。
  - `atv-check` 新增「剧集列表下键从第 1 集移到第 2 集」，25/25 通过。
  - 截图：`test-script/shots/atv-ep-down-fixed.png`。
## 2026-12-05 21:03 进入 Apple TV 自动暂停音乐

- 需求：从 Aerial 桌面进入 Apple TV 时，驻留的 Apple Music 如果正在播放，要自动暂停，避免两路声音叠加。
- 实现：`public/home.html` 新增 `pauseResidentMusic()`；`openTool()` 命中 `name === 'Apple TV'` 或 URL 为 `/appletv.html` 时，对同源 `#appFrame` 的 `<audio id="au">` 直接 `pause()`。音乐 iframe 不销毁，回桌面后可继续手动播放。
- 边界：不改音乐模块 `app.js`；跨域/iframe 未加载时静默跳过，不影响 Apple TV 打开。
- 自测：live WebView2 加载音乐 iframe，注入 3 秒静音 WAV 并 `play()`，`paused=false`；调用 `openApp('Apple TV')` 后 `paused=true`，`toolFrame` 为 `/appletv.html`。
- 提交：本轮随后提交（`feat(shell): 进入 Apple TV 自动暂停音乐`）。
## 2026-12-05 21:03 Apple TV 详情背景改环境模糊

- 需求：详情页不要把海报原图直接铺满；改成苹果 tvOS 那种模糊环境背景，反正原图放大也不清晰。
- 实现：`public/appletv.css` 的 `#detail .dart` 改为渐变底 + `::before` 海报层：`filter:blur(54px) saturate(1.35) brightness(.82)`、`transform:scale(1.08)`；`::after` 只做轻微径向/纵向压暗，`.dshade` 继续保留左侧黑色渐变保证标题可读。
- 自测：live WebView2 打开《今天是太阳雨》详情，`::before` 计算样式确认 `blur(54px) saturate(1.35) brightness(0.82)`；`atv-check` 25/25 通过。截图 `test-script/shots/atv-detail-blur2.png`。
## 2026-12-05 21:20 详情右侧封面与位置内收

- 需求：把封面放进详情右上区域；第一版 `right:4.2vw` 后用户反馈太靠右。
- 实现：`appletv.html` 增加 `#dPoster > #dPosterImg`，`paintDetail()` 写入 `it.poster`；CSS 从 `right:4.2vw` 内收到 `right:9.5vw`，`top:14vh`、`width:16vw`、`aspect-ratio:2/3`，圆角 + 1px 描边 + 投影；1280px 以下 `right:8vw`、`width:18vw`。
- 自测：1920×1080 下封面矩形 `[1430,151,307,461]`，距右边缘 183px，不碰右上关闭按钮；`atv-check` 新增封面挂载用例，26/26 通过。截图 `test-script/shots/atv-detail-poster-left.png`。
## 2026-12-05 21:16 修复 TV 回桌面后点音乐仍进 TV

- 根因：`openMusic()` 只用 `appFrame` 是否有 `src` 判断“音乐已加载”；如果驻留槽被 `/appletv.html` 占住，会直接 `appHostShow()`，于是点音乐仍显示 TV。
- 修复：`openMusic()` 校验当前 `src` 必须是 `/music`（含 `?embed=1`）；不是则重置 `fr.src='/music?embed=1'`，重新走首帧等待。
- 自测：live WebView2 先把 `appFrame` 强制设为 `/appletv.html`，调用 `openMusic()` 后路径恢复 `/music`；正常 `openApp('Apple TV') → backHome() → openApp('Apple Music')` 也恢复 `/music`，`toolFrame` 已移除。
- 截图：`test-script/shots/shell-tv-back-music.png`。
## 2026-12-05 21:26 本地打包 Windows 安装包

- 新增 `tools/build-installer.ps1`：从项目根收集运行文件，生成 `build/pack`、`build/payload.zip`，再用 .NET Framework 4.0 `csc.exe` 编译单文件 `build/AM-TV-Setup.exe`。
- 安装器默认目录 `%LOCALAPPDATA%\Programs\AM-TV`，创建桌面「Aerial TV」快捷方式并启动；支持 `/silent`、`/dir=`、`/nolaunch`、`/noshortcut`。
- 分发包排除 `.nm-cookie`、`data/phone-token`、`data/now-playing.json`；保留 `video-catalog.json`、`video-sources.json`。
- 实测：payload 3000 文件 / 119.7 MB；安装器 51.5 MB；静默安装退出码 0；安装目录 `AM-TV.exe`、`node.exe`、`public`、`netease` 完整；无登录态文件；安装副本 `node server.js` 以 8791 启动，`/appletv.html` 与 `/json/appletv/detail` 均 200。
- 已知：未内置 WebView2 固定运行时，目标机器依赖系统 WebView2（Windows 11 通常自带）；安装器未做数字签名，首次运行可能有 SmartScreen 提示。

## 2026-12-05 21:50 取消鼠标锁定 / 恢复音乐主页滚轮

- 原生 `tools/launcher.cs`：移除启动时 `HideSystemCursor()`、`StartCursorGuard()` 和 `InstallMouseHook()` 调用；`ShowSystemCursor()` 在启动时确保指针可见；`RaiseWindow()` 不再把光标压回右下角；仅保留 Win/F11 键拦截。
- 网页 `public/app.js`：移除 `embed=1`、播放页的 `hideCursor(true)`；新增 `wheel` 监听，把滚轮映射到音乐主页 `#inner` 的 `ScrollEngine`，范围 `0..-(scrollHeight - clientHeight + PAD_BOTTOM)`。
- `public/home.html`：`openMusic()` / `openTool()` 不再加 `nocursor`；返回桌面仍清理旧 class。
- `public/index.html`：`app.js?v=73`。
- 实测：原生 Aerial 前台 `SetCursorPos(900,500)` 后 `visible=True`、位置保持 `900,500`；音乐页 `cursor=auto`、36 张卡片、wheel 600 后 `#inner` 平移 `-600`；外壳进入音乐后父页/iframe 均 `auto`。

## 2026-12-05 22:02 播放页鼠标悬停焦点

- `public/app.js`：新增 `state.ctrlVisible`，播放页默认不画焦点；`mousemove` 真实位移映射到 `#p-ctrl` 五键或 `#p-queue`，离开控制区熄灭；`mouseover` 不参与播放页，避免入场时指针恰好停在按钮上自动亮焦点。
- 点击全屏歌词键改走 `focusLyricsKeyThenOpen()`：先亮 `lyr` 焦点，160ms 后进全屏歌词；点击清单键改走 `focusQueueAndOpen()`：先亮清单键，280ms 后展开清单。
- `public/style.css`：控制键、清单键、进度条加鼠标指针；禁用项保持默认指针。
- `public/index.html`：`app.js?v=74`、`style.css?v=59`。
- 实测（live WebView2 CDP）：入场 `focus=none`；悬停歌词键 `p-lbtn`，移开 `focus=0`，点击 80ms 仍为 `p-lbtn`，350ms 后 `lyrics fullscreen`；悬停清单键 `p-queue`，400ms 后 `#queue.on`。

## 2026-12-05 22:03 重打 Windows 安装包
- 运行 `tools/build-installer.ps1`，更新 `build/AM-TV-Setup.exe` 并覆盖桌面副本。
- 51.5 MB，SHA-256 `A324FF46DF9996823DEA5CD41A3780ADA05E69A0A007CDAFA0D4214BF238A894`；payload 内 `public/index.html` 为 `app.js?v=74` / `style.css?v=59`，`public/app.js` 含 `ctrlVisible`。

## 2026-12-05 22:06 资料库右侧鼠标滚轮
- `public/app.js` 的 `wheel` 监听增加 `state.mode === "library"` 分支：指针在 `#l-content` 时，按当前 `.lgrid/.llist` 找 `ScrollEngine`，把 `deltaY` 映射到纵向目标值；左侧分类不滚。
- 范围 `minY..0`，`minY = min(0, lcontent.clientHeight - (paddingTop + wrap.scrollHeight))`；只改内容 transform，不动 `LIB.cat/r/c` 和焦点。
- `public/index.html`：`app.js?v=75`；`style.css?v=59` 不变。
- 实测（live WebView2 CDP）：专辑 `#l-grid`、歌曲 `#l-list`、最近喜欢 `#l-list` 轮 700 后 transform 均 `0 → -700`；主页 grid wheel 600 回归仍 `0 → -600`。

## 2026-12-05 22:07 重打资料库滚轮版安装包
- 运行 `tools/build-installer.ps1`，更新 `build/AM-TV-Setup.exe` 并覆盖桌面副本。
- 51.5 MB，SHA-256 `2D7BA79BA39296B61F1F625F2A78765DBACDF8C3F3808714F440C0D4BA06E473`；payload 内 `public/index.html` 为 `app.js?v=75`，`public/app.js` 含资料库 `wheel` 分支。

## 2026-12-05 22:20 音乐主页按行滚轮 / 去除悬停抢焦点
- `public/app.js` 的 `wheel`：主页 `state.mode === "grid"` 且非搜索结果时，不再连续平移；一次滚轮手势只跳一个货架行，向上滚轮=上一行，向下滚轮=下一行，目标为 `shelf.offsetTop - PAD_TOP` 并夹在 `0..-(scrollHeight - clientHeight + PAD_BOTTOM)`。
- 滚轮目标行落焦点到该行第 0 张卡；`rows` 的货架行下标与 `state.row` 对齐。
- 移除 `mouseover` 的 grid 分支，主页鼠标悬停不再改 `state.row/col`，避免滚货架时指针扫过卡片导致焦点和页面跳。
- 左键点击卡片时置 `noGridScroll`，`paintFocus` 跳过 `keepVisible()`，只激活卡片，不重画焦点挪页面。
- 搜索结果保留连续阻尼滚动；资料库右侧滚轮行为不变。
- `public/index.html`：`app.js?v=76`；`style.css?v=59` 不变。
- 自测（live WebView2 CDP）：初始焦点 `row=1`；滚轮向下一次 `row=2`（新歌速递首卡），鼠标悬停到别的卡焦点保持 `row=2`；滚轮向上一次回 `row=1`（推荐歌单首卡）。

## 2026-12-05 22:24 重打主页按行滚轮版安装包
- 运行 `tools/build-installer.ps1`，更新 `build/AM-TV-Setup.exe` 并覆盖桌面副本。
- 51.5 MB，SHA-256 `1E2B78DC252E7400EE2FA28D2457283B943E18E7E62B4961C1E1F5E340413E18`；payload 内 `public/index.html` 为 `app.js?v=76` / `style.css?v=59`，`public/app.js` 含 `gridWheelStep` / `noGridScroll`。

## 2026-12-05 22:30 资料库鼠标悬停焦点
- `public/app.js` 的 `mouseover` 新增 `state.mode === "library"` 分支：左侧 `#l-cats .lcat` 悬停切换分类、`LIB.zone = "cat"` 并把焦点落到分类；右侧 `#l-content .lcard/.lrow` 悬停按 `data-li` 反算 `LIB.r/LIB.c`、`LIB.zone = "content"` 后重画焦点。
- 悬停只改焦点，不触发播放/详情；左键仍走原 `libActivate()`。
- 资料库滚轮滚动时写入 `libHoverHoldUntil`（260ms），期间忽略悬停，避免内容滚到指针下方时焦点被抢走。
- `public/index.html`：`app.js?v=77`；`style.css?v=59` 不变。
- 自测：`node --check public/app.js` 通过；滚轮分支保持原范围与 ScrollEngine，悬停路径待实机验收。

## 2026-12-05 22:33 重打资料库悬停焦点版安装包
- 运行 `tools/build-installer.ps1`，更新 `build/AM-TV-Setup.exe` 并覆盖桌面副本。
- 51.5 MB，SHA-256 `52DADB36514CCD927A4523C1E9F8E0FBC6C1E4FCAA82C64BDB7DC02C712DF664`；payload 内 `public/index.html` 为 `app.js?v=77` / `style.css?v=59`，`public/app.js` 含 `libHoverHoldUntil` 与资料库悬停分支。

## 2026-12-05 22:40 恢复 Win 键
- `tools/launcher.cs`：`InstallKeyHook()` 只拦截 F11 `0x7A`，移除 Win 键 `0x5B/0x5C` 的吞键；`AerialActive()` 仍用于 F11 前台判断。
- `Alt+1` 调试提示改为「鼠标与 F11 可用」，注释同步说明 Win 键交还系统。
- 编译：`csc /target:winexe /debug:full /optimize- /out:build\AM-TV.exe ... tools\launcher.cs`，产物 94,720 字节；停掉旧 `AM-TV.exe` 后覆盖根目录，根目录 SHA-256 `E9828769BEA7CAA3E13167413CE5C53A38A8908CE9FAB5BF93E60307BA135CEE`。
- 重打安装包：54,002,688 字节，SHA-256 `CE6BC0393876A2818D8D1AC8786208954F75F393D4F2A6A7266E1139C1B8A4EE`；payload 内 `AM-TV.exe` 为 94,720 字节。

## 2026-12-05 22:45 右上角 Apple 风格返回按钮

- `public/index.html`：`#stage` 内、`#toast` 后新增 `#backBtn`，`role="button"`、`tabindex="0"`、`aria-label="返回"`，内嵌 24px 左向 chevron。
- `public/style.css`：52px 圆形毛玻璃按钮，`top:38px`、`right:36px`、`z-index:90`；`rgba(255,255,255,.11)` 底、`blur(22px) saturate(180%)`、细描边和投影；仅 `.on` 时 `opacity/visibility/pointer-events` 打开。
- `public/app.js`：新增 `syncBackBtn()` 与 `goBack()`。主页根态隐藏；资料库/详情/播放页/全屏歌词/待播清单/播放列表/账号/菜单/退出确认/内联搜索/独立搜索页显示。
- `goBack()` 层级顺序：确认层 → 独立搜索页 → 播放列表 → 清单 → 播放页（全屏歌词先退歌词）→ 详情 → 资料库 → 账号 → 菜单 → 退出确认 → 搜索。点击与 Enter/Space 共用入口，阻止事件穿透。
- `openSearch` / `openSearchPage` / `closeSearchPage` / `openPL` / `openAccount` / `openQuit` 显式调用 `syncBackBtn()`，不在 `paint()` 路径上的开合也能立即更新显隐。
- `public/index.html` 版本：`app.js?v=78`、`style.css?v=60`。
- 自测（本机 Edge headless 1896×988，dev server 8790）：主页 `#backBtn` 为 `visibility:hidden/opacity:0`；点「资料库」后 `on`、可见，右上角位置 `x≈1746,y≈35,w≈48`；点返回后资料库 `class=""`、图标隐藏；搜索展开时图标与账号胶囊不重叠（账号右缘 1729，返回左缘 1746）。
- 截图：`test-script/shots/back-home.png`、`back-library.png`、`back-search.png`、`back-home-after.png`。
- `node --check public/app.js` 通过。
## 2026-12-05 22:47 重打返回按钮版安装包
- 运行 `tools/build-installer.ps1`，更新 `build/AM-TV-Setup.exe` 并覆盖桌面副本。
- 51.5 MB，SHA-256 `7AC4E7B5DFFFB3B7A114CBFEF3579399DDF358470CD2C4BDD29E3EB67A80D648`；payload 3001 文件 / 119.8 MB，内含 `public/index.html` 的 `app.js?v=78` / `style.css?v=60` 与 `public/app.js` 的 `syncBackBtn`。
- 已用 `/silent /nolaunch` 安装到 `%LOCALAPPDATA%\Programs\AM-TV`，安装后 `public/app.js` 含 `syncBackBtn`、`index.html` 为 v78/v60。
## 2026-12-05 23:05 资料库默认焦点与点击转移

- 现象：从主页点「资料库」后，指针恰好停在右侧内容区，`mouseover` 立刻把焦点从左侧分类抢到卡片，默认看不到「专辑」白框。
- `public/app.js`：删除 `mouseover` 的资料库分支，资料库不再用悬停改焦点；进入资料库固定 `LIB.zone = "cat"`，默认停当前分类（首次「专辑」）。
- 点击左侧分类只做两件事：切 `LIB.cat`、把 `LIB.zone` 放回 `"cat"` 并重画，焦点白框落在被点的「专辑/歌曲/最近喜欢」上；不再自动跳进右侧内容区。
- 点击右侧卡片仍按原逻辑激活，激活时才把 `LIB.zone` 置为 `"content"` 并记住卡片位置；键盘右键进内容区、左键退分类不变。
- 移除已无用的 `libHoverHoldUntil` 变量与滚轮写入。
- `public/index.html`：`app.js?v=79`；`style.css?v=60` 不变。
- 自测（本机 Edge headless，dev server 8790）：进资料库 `catFocus=专辑`、无卡片焦点；点「歌曲」→ `catFocus=歌曲`、无卡片焦点；点「最近喜欢」→ `catFocus=最近喜欢`、无卡片焦点。截图 `test-script/shots/libfocus-enter.png`、`libfocus-song.png`。
- `node --check public/app.js` 通过。
## 2026-12-05 23:08 重打资料库焦点修正版安装包
- 运行 `tools/build-installer.ps1`，更新 `build/AM-TV-Setup.exe` 并覆盖桌面副本。
- 51.5 MB，SHA-256 `19A1E9431A43F7DDD0A2CDABB8BA654BBC79B0873A6C12BA703444D31F74DE0D`；payload 内 `app.js?v=79` / `style.css?v=60`。
- 已用 `/silent /nolaunch` 安装到 `%LOCALAPPDATA%\Programs\AM-TV`，安装后 `public/app.js` 含资料库默认分类/点击转移逻辑。
## 2026-12-05 23:20 音乐主页鼠标磁铁焦点
- 需求：指着哪张卡，白色焦点框就吸到哪张，同时不能因重画焦点把页面/货架滚走。
- `public/app.js`：新增 `gridHoverAt(x,y)`，用 `document.elementFromPoint` 命中 `#inner .card / .trow`，写 `state.row/col/wantCol`；`noGridScroll = true` 包住 `paint()`，跳过 `keepVisible()`。
- 只保留原有单个 `mousemove` 监听，在 `playerHover(e)` 后直接调 `gridHoverAt(e.clientX,e.clientY)`；删除误加的第二监听与临时 `__gh/__appBuild` 调试标记。
- 主页滚轮换行写 `gridHoverHoldUntil = Date.now()+650`，动画期间鼠标滑过不抢焦点；搜索结果、`#cardConfirm` 打开时不启用磁铁。
- `public/index.html`：`app.js?v=81`；`style.css?v=60` 不变。
- 自测（本机 Edge headless，dev server 8790，API 3000 正常）：36 张卡；初始焦点 row1/col0，指针移到 row1/col1 后焦点变 `回味依旧称霸的经典华语歌曲`，`#inner` transform 保持 `translate3d(0px,0px,0px)`，页面未滚。截图 `test-script/shots/grid-hover-focus2.png`。
- `node --check public/app.js` 通过；测试前确认 API/8790 已重建，旧“双监听”版本不再复现。

## 2026-12-05 23:26 重打主页磁铁焦点安装包
- 运行 `tools/build-installer.ps1`，更新 `build/AM-TV-Setup.exe` 并覆盖桌面副本。
- 51.5 MB，SHA-256 `72359DD5CCDC2920E6F9D15F63B4327876C947AF9805ADCF68262E4772110C18`；payload `index.html` 为 `app.js?v=81` / `style.css?v=60`，`public/app.js` 仅 1 个 `mousemove` 监听、含 `gridHoverAt`、无 `__gh` 调试标记。
- 先停旧 `AM-TV.exe` 与其 node 服务，再 `/silent /nolaunch` 安装到 `%LOCALAPPDATA%\Programs\AM-TV`；安装后 `index.html` 为 v81、`app.js` 为单监听磁铁版本。
## 2026-12-05 23:35 Aerial 桌面鼠标化与磁铁焦点
- 需求：Aerial 主页支持鼠标点击（包括右上角控制中心里的「设置」），同时焦点磁铁仍跟随指针。
- `public/home.html` 新增 `mousemove` 指针磁铁：桌面 `.tile` 悬停即改焦点，不触发打开；面板按层级处理切换器、图标库、文件夹、长按菜单、个性化、控制中心。
- 面板悬停改焦点后按作用域调用 `FSM.sync`（`cc/pers/menu/folder/icons`），避免下一次方向键从旧节点算起。
- 右上角 `#status` 增加点击入口：点击打开控制中心；控制中心「网络/设置/个性化」、个性化行、长按菜单、图标库、文件夹项补左键操作。`#status` 增加透明命中区、手型和 title。
- 应用 iframe、视图页、屏保、移动模式、关闭动画期间不启用桌面磁铁。
- 自测（本机 Edge headless，dev server 8790）：指针从 Apple Music 移到网络，焦点/`#hTitle` 同步；点状态区 `#cc.open`；点「设置」后 `#view.on data-v=remote`；悬停控制中心「设置」时 `fsm=set`。
- 截图：`test-script/shots/aerial-hover-music.png`、`aerial-cc.png`、`aerial-settings.png`。
- 内联脚本语法检查通过（4 段 script）。
## 2026-12-05 23:40 重打 Aerial 鼠标版安装包
- 运行 `tools/build-installer.ps1`，更新 `build/AM-TV-Setup.exe` 并覆盖桌面副本。
- 51.5 MB，SHA-256 `73CAD8721CBBA0211BFF45C5AA1955DBCB91CC0F62560C037119AF142C37F1FC`；payload 内 `public/home.html` 含 `pointerSync`、状态区控制中心入口。
- 已停旧 `AM-TV.exe` 与安装目录 node 服务，`/silent /nolaunch` 覆盖安装到 `%LOCALAPPDATA%\Programs\AM-TV`。
- 实机 WebView2 复测：指针从桌面移到「网络」→ 焦点与 `#hTitle` 都变「网络」；点右上角状态区 → 控制中心打开且 `fsm=net`；悬停「设置」→ `fsm=set`；点击「设置」→ `#view.on data-v=remote`。
## 2026-12-05 23:55 音乐与 TV 主页加 home 图标
- 需求：音乐主页和 Apple TV 主页增加同一套 Aerial 房子图标，点击回 Aerial 桌面；音乐右上角「播放列表 / 继续播放 / 账号」胶囊整体左移，home 放同一胶囊最右；TV 主页新增独立胶囊放 home。
- `public/index.html`：`#top .pill.right` 内「账号」之后新增 `#tab-home`，内联 48×48 房子 SVG，`role="button"`；`app.js?v=82`、`style.css?v=61`。
- `public/style.css`：`.pill .tab.home` 64px 宽、28px 图标，普通态白描边，焦点态沿用 `.pill .tab.focus` 白底黑图标；鼠标悬停 `:not(.focus)` 也白底；`#top` 的 space-between 让右侧胶囊自动向左扩展。
- `public/app.js`：`#tab-home` 点击走 `goHomeSoft()`；顶部焦点行自动收集 `.pill.right .tab`，键盘右键可到主页键，Enter 走 `topBtn.click()`。
- `public/appletv.html`：`#nav` 的 `.spacer` 之后新增 `#navHome`，同样房子 SVG，独立玻璃胶囊。
- `public/appletv.css`：`#navHome` 4.2vw × 4.2vh，深色玻璃 + 1px 内描边 + `backdrop-filter`，焦点 `.f` / hover 白底黑图标，沿用 `--dur-focus` / `--ease-focus`。
- `public/appletv.js`：`navEls` 扩为 `#tabs .tab + #navHome`，`clearFocus` 清理 `.navHome.f`；主页键 click 与 Enter 均走新抽出的 `exitAerial()`，优先 `parent.amHome()`，其次 `postMessage('am-home')`，兜底 `history.back()`；`#tabs` 仍只有三个 tab，不给主页键 `data-tab`。
- 自测（本机 Edge headless，dev server 8791，1920×1080）：音乐主页 home 在 x≈1750，原右侧胶囊由 x≈1396 左移到 x≈1322；点击 home 后 `#appHost` 关闭；键盘右移 6 次 `#tab-home` 获得 `.focus`，Enter 回桌面。
- 自测（同上）：TV 页 `#navHome` 宽 81×45、位于 x≈1778；点击与方向键到最右后 Enter 都回 Aerial，`#tabs` 仍 3 个、无异常。
- 证据：`test-script/shots/home-icon-music.png`、`home-icon-music-focus.png`、`home-icon-tv-1080.png`。
- `node --check public/app.js`、`node --check public/appletv.js` 均通过。
## 2026-12-06 00:05 重打并安装 home 图标版
- 运行 `tools/build-installer.ps1`，更新 `build/AM-TV-Setup.exe` 并覆盖桌面副本。
- 51.5 MB，SHA-256 `2662B8DB9416C09B3511168E7039AF7D1546048A2F6319BFEDC769073EA2D704`；payload 含 `public/index.html` 的 `app.js?v=82` / `style.css?v=61`、`public/appletv.html` 的 `#navHome`、`public/appletv.css` 深色玻璃胶囊。
- 已停掉旧 `AM-TV.exe` 与安装目录 node 服务，`/silent /nolaunch` 覆盖安装到 `%LOCALAPPDATA%\Programs\AM-TV`；安装目录 `appletv.css` 与项目源文件 SHA-256 一致。
- 实机 WebView2 复测（1920×1080，8787）：音乐页 35 张卡片，`#tab-home` 64×60、右侧胶囊从 x≈1396 左移到 x≈1322，点击回 Aerial；TV `#navHome` 81×45、x≈1778，点击回 Aerial；均无控制台异常。
- 证据：`test-script/shots/home-icon-music-live2.png`、`home-icon-tv-live2.png`。
## 2026-12-06 00:15 返回按钮换 U 形图标并对齐安全区
- 需求：右上角返回按钮保留外面圆圈，里面换成参考图的 U 形回转箭头；位置对齐用户标注的红框。
- `public/index.html`：`#backBtn` 内层 SVG 由左向 chevron 改为两条 U 形回转路径，`stroke-width:2.4`、圆形端点；按钮仍为 `role=button`，点击逻辑不动。
- `public/style.css`：`#backBtn` 从 `top:38px;right:36px` 改为 `top:34px;right:96px`；图标从 24px 放大到 38px，圆形 52px 毛玻璃底、悬停/焦点样式保持不变。
- 落点：1920×1080 下 `#backBtn` rect 为 x1772、y34、52×52，右缘距屏幕 96px，正好对齐用户参考图红框。
- 自测：资料库页按钮 `on`，点击后资料库关闭、`#backBtn` 隐藏；`node --check public/app.js` 无需变更（本次未改 JS）。
- 版本：`style.css?v=62`；证据：`test-script/shots/back-final.png`、`back-new-icon4-crop.png`。
## 2026-12-06 00:25 重打并安装返回图标版
- 运行 `tools/build-installer.ps1`，更新 `build/AM-TV-Setup.exe` 并覆盖桌面副本。
- 51.5 MB，SHA-256 `FB8007CC43944F73A9EBE678DB9A68BCEFD11FFB2D737F040A5ED90CF5F23AF9`；payload 含 `public/index.html` 的 U 形 SVG / `style.css?v=62` 与 `top:34px;right:96px`。
- 已停旧 `AM-TV.exe` 与安装目录 node 服务，`/silent /nolaunch` 覆盖安装后重启；安装目录 `index.html` / `style.css` 与项目源文件一致。
- 实机 WebView2 复测（1920×1080，8787）：资料库页 `#backBtn` 为 x1772、y34、52×52，右缘 96px；点击后资料库关闭、按钮隐藏，无异常。
- 证据：`test-script/shots/back-final-live.png`。
## 2026-12-06 00:40 资料库右侧启用鼠标磁铁焦点
- 需求：资料库左侧默认焦点保留，但右侧专辑卡 / 歌曲行要像音乐主页一样跟随鼠标亮白框。
- `public/app.js` 新增 `libHoverAt()`，在全局 `mousemove` 里于 `gridHoverAt()` 后调用；命中 `#l-content .lcard, #l-content .lrow` 时写 `LIB.zone="content"` 和 `LIB.r/LIB.c`，不改变左侧分类点击逻辑。
- `paintFocus()` 的资料库内容分支加 `noLibScroll` 守卫：hover 时不调 `libKeepVisible`，内容区不追着鼠标滚；进入资料库不动鼠标仍停在左侧「专辑」。
- 状态机同步：当前栈顶是 `music.lib.content` 时 `FSM.sync("i"+idx,...)`，否则 `fsmAlign()` 压入内容层；实测 hover 第 7 张后按 → 焦点到第 8 张。
- 自测（1920×1080 headless，dev 8791，156 张专辑）：初始焦点 `lcat on focus:专辑`；鼠标移到第二排第 2 张（data-li=6）后焦点 `lcard`、左侧 `.focus` 数量 0、`#l-grid` transform 仍 `translate(0px, 0px)`；按 → 到 data-li=7。
- 版本：`app.js?v=83`；证据：`test-script/shots/lib-hover-focus.png`。
## 2026-12-06 00:50 重打并安装资料库磁铁版
- 运行 `tools/build-installer.ps1`，更新 `build/AM-TV-Setup.exe` 并覆盖桌面副本。
- 51.5 MB，SHA-256 `2F3A04EBFFF286AC1E9C166B6062249F8B3A35AD005F16FC1B9F83770940E34C`；payload 含 `app.js?v=83` 与 `libHoverAt()`。
- 覆盖安装并重启后实机 WebView2 复测（1920×1080，8787，156 张专辑）：初始焦点仍 `lcat on focus`；鼠标移到第二排第 2 张（data-li=6）后焦点到 `lcard`，`#l-grid` transform 保持 `translate(0px, 0px)`，无异常。
- 证据：`test-script/shots/lib-hover-focus-live.png`。
## 2026-12-06 01:05 删除遥控器功能和「影视」App
- 需求：删除 Aerial 的遥控器功能，删除叫「影视」的应用。
- `public/home.html`：`apps` 删除「影视」「遥控器」两项，桌面剩 Apple Music / Apple TV / 网络 / Windows 桌面；控制中心删除「设置」圆钮，只保留网络、音量、个性化。
- `public/home.html`：删掉 `ccAct()` 的 `openView('remote')` 分支与 FSM `cc` 的 `set` 节点；`open=remote` 旧参数不再兜底打开不存在的视图。
- `public/apps.json`：同步删除「影视」「遥控器」。
- `public/views/index.json`：移除 `remote` 模块；删除 `public/views/remote.js`、`public/views/remote.css`。
- `public/remote-control.html`：旧地址不再打开遥控器，直接 `location.replace('/')` 回主页。
- README / `module_focus_contract.md` / `module_shell_contract.md` 同步移除遥控器视图描述。
- 自测（1920×1080 headless，dev 8791）：`apps` = `Apple Music|Apple TV|网络|Windows 桌面`；首页 4 个磁贴；`views/index.json` 只剩 network；控制中心 `.ccBtn` 数量 1、标签仅「网络」；控制台 0 未捕获异常。
- 证据：`test-script/shots/home-removed-apps.png`、`home-cc-no-remote.png`。
## 2026-12-06 当前 彻底清理影视与手机遥控器，本地调试快捷方式
- 用户要求：删除遥控器功能、删除「影视」App；本次不打包，只更新本地代码并把桌面启动快捷方式指向本地源码。
- 删除 `public/netflix.html`、`public/remote.html`、`public/remote-control.html`、`video.js`、`public/video-img/`（12 张海报）一并移除。
- `server.js`：删除 `require("./video")` 与 `video.handleVideo(...)`；删除 `/json/remote/keys`、`/json/remote/devices`、`REMOTE_FILE`、`readRemoteKeys/writeRemoteKeys/btHidDevices/micPresent`；`PHONE_PREFIX` 改指向 `/arrange.html`。
- `public/home.html`：删除遗留 `netflix`/`remote` 图标定义；桌面 apps 维持 Apple Music / Apple TV / 网络 / Windows 桌面。
- `public/appletv.html` 去掉“影视页”措辞；`tools/build-installer.ps1`、`tools/pack-setup.ps1` 打包清单移除 `video.js`（本次未执行打包）。
- 保留 `data/video-catalog.json`、`data/video-sources.json`、`data/media` 的本地媒体数据，但影视页面与接口已不可达。
- 自测（本地 8787，项目根 `AM-TV.exe` + VBS 启动）：`/` 200、`/arrange.html` 200、`/apps.json` 200；`/remote.html` 404、`/netflix.html` 404、`/json/remote/keys` 404；手机入口 `/r/2n8a68yw/` 200 且返回 arrange 页；apps = Apple Music / Apple TV / 网络 / Windows 桌面。
- 桌面 `Aerial TV.lnk` 已从安装版 `%LOCALAPPDATA%\Programs\AM-TV\AM-TV.exe` 改为 `wscript.exe "...\am-web-tv\launch-aerial.vbs"`，工作目录项目根，图标 `app.ico`；双击直接跑本地代码。
- 未做：未重打安装包；安装目录仍是旧版，验证时需注意不要误开旧快捷方式。
- Git：已提交 `f9b4971 feat(shell): 清理影视与手机遥控器并切换本地调试入口`（feature/apple-tv）；`origin` 是本机 bundle 不能 push，GitHub `https://github.com/hgffhyr/am-web-tv.git` 连接被重置，云端未推送。
## 2026-12-06 当前 控制中心改为网络/蓝牙，详情限制在右上角面板
- 需求：右键状态区打开控制中心；删除顶部 wifi/电池图标与设置功能，设置位置改蓝牙；删除遥控器内容；点 wifi/蓝牙只在右上角控制中心红框范围内显示，不铺满全屏。
- `public/home.html`：删除 `.ccStat` 两个状态 SVG；圆钮改「网络」「蓝牙」两个（`data-act=net/bt`，FSM `cc` 节点 `net/bt/vol/wide`）；`body.ccOn` 控制中心打开时隐藏桌面右上角常驻状态图标，避免漏边。
- `openCCNet(sec)`：保持控制中心打开，记录 `#cc` 屏幕矩形，`openView('network')` 后给 `#view` 加 `ccMode`，面板 `left/top/width/height` 与控制中心完全一致；点击面板外空白只关详情，返回箭头/Esc 回控制中心。
- `public/views/network.js`：新增 `#ccBack` 返回按钮、`V.openSection('wifi'|'bt')`；Esc 优先走 `window.amCcBack`；蓝牙列表过滤 HID 遥控器（MI RC 等）不再显示；`/^connected\b/i` 修正 `disconnected` 被误判成已连接。
- `public/views/network.css`：新增 ccMode 紧凑布局（顶部返回、横向 Wi-Fi/蓝牙分段、紧凑卡片、密码键盘适配 612×680），全屏 `/network.html` 行为不变。
- 自测 1920×1080 本地 8787：控制中心 612×680；网络面板与 CC 矩形完全一致 `[1220,56,612,680]`；网络头“未连接”、蓝牙头“还没有已配对设备”；返回箭头 60×60，点外/返回/Esc 均回控制中心；键盘 → 可切蓝牙并 Enter 打开；密码弹层 463×582 在面板内。
- 证据：`test-script/shots/cc-before-net.png`、`cc-net-final.png`、`cc-bt-direct.png`、`cc-net-pw.png`。
## 2026-12-06 当前 个性化直出二维码，手机只留外观，按键音 200%，屏保 2 分钟
- 需求：删除个性化红框里的壁纸/按键音效/屏幕保护/屏保内容四行；点“个性化”直接出手机二维码；按键音默认 200%；屏保 2 分钟；手机后台删除“控制主屏幕”和“更多”，只保留“外观”。
- `public/home.html`：
  - `DEFAULTS.keyVol` 75→200，`DEFAULTS.saverSec` 60→120；旧值 75/60 自动迁移，`applySettings()` 固定按键音 200、开启声音。
  - `blip()` 按 0–200 计算增益，200% 时 gain=0.25。
  - `PERS_ROWS` 只留“用手机设置外观”；`openPers()` 不再打开 `#pers`，直接 `openPhone()`；控制中心 `.ccWide` 点击走同一条路径，只响一次按键音。
  - 手机二维码面板标题/说明改为“用手机设置外观”，不再提排序/改名/隐藏。
- `server.js`：
  - `DEFAULTS.keyVol=200`、`DEFAULTS.saverSec=120`；加载旧 settings 时迁移 75/60。
  - `pickSettings` keyVol 夹取 0–200；saverSec 白名单增加 120。
  - `PHONE_PREFIX` 指向 `public/phone-looks.html`；`/arrange` 仍 302 到手机入口；删除手机端 `POST /r/<token>/api/layout`（电视端 `/json/layout` 保留给长按移动）。
- 新增 `public/phone-looks.html`：只保留“外观”栏目——壁纸（内置图/上传/当前高亮）、暗化、漂移动画；屏保内容（航拍/照片）和时长（默认 2 分）；无底部页签、无“控制主屏幕”、无“更多”。删除 `public/arrange.html`。
- 自测：
  - 8787 `/json/state` → keyVol=200、saverSec=120、phone=/r/2n8a68yw/
  - `/phone-looks.html` 200、`/r/2n8a68yw/` 200、`/arrange.html` 404、`/r/2n8a68yw/api/layout` 404
  - 手机页 HTML 不含“控制主屏幕/更多”，含“外观”“2分”；390×844 截图正常，三列壁纸不溢出
  - TV CDP 实测调用“个性化”路径：phone=true、persOpen=false，标题“用手机设置外观”，keyVol=200、saverSec=120
- 证据：`test-script/shots/cc-pers-qr.png`、`test-script/shots/phone-looks-390.png`
## 2026-12-06 当前 删除桌面「网络」磁贴
- 需求：删除主页底部「网络」磁贴，网络功能仍保留在右上角控制中心。
- `public/home.html`：`apps` 删除 `{ name:'网络', view:'network' }`，桌面只剩 Apple Music / Apple TV / Windows 桌面。
- `public/apps.json`：同步删除「网络」，补上「Windows 桌面」，保持与桌面一致。
- 文档：README 桌面磁贴数量改为三个；`module_shell_contract.md` 版本记录补一条。
- 自测：CDP 强制刷新 8787 后 `apps = ["Apple Music","Apple TV","Windows 桌面"]`，`#plateRow .tile` 同样只剩三个；控制中心「网络」圆钮仍可用。
- 证据：`test-script/shots/home-no-network-tile.png`
## 2026-12-06 当前 歌单详情：鼠标只换焦点，上下只走滚轮
- 需求：详情曲目列表上下移动不要跟随鼠标；焦点悬停跟随即可；上下滚动只通过鼠标滚轮。
- `public/app.js`：
  - 新增 `noDetailScroll`；`paintFocus()` 的 detail 分支在悬停时只加 `.focus`，不调用 `scrollTrackList()`，`#d-inner` 保持当前位移动。
  - `mouseover` 命中 `#d-tracks .tr` 时置 `noDetailScroll=true` 再 `paint()`，画完复位。
  - `wheel` 增加 detail 分支：`preventDefault()`，一格滚轮 `state.tr ± 1`，再走原 `paint()`/`scrollTrackList()` 弹簧；`detailWheelLock` 160ms 防一次手势连跳多行。
- `public/index.html`：`app.js?v=83 → 84` 强制刷新。
- 自测（headless Edge + CDP，`/music?embed=1&view=detail`）：
  - 初始 `#d-inner transform = matrix(...,0)`，focus=null
  - hover 第 8 行 → focus=`7`，transform 仍 `matrix(...,0)`（列表不动）
  - 滚轮向下一次 → focus=`8`，transform=`matrix(..., -62.9671)`（列表只由滚轮滚）
  - 滚轮后再 hover 第 12 行 → focus=`11`，transform 仍 `matrix(...,-64)`，没有追鼠标
- 证据：`test-script/shots/detail-wheel-after.png`
## 2026-12-06 当前 歌单详情滚轮改为资料库式连续滑动
- 用户补充：上下移动不要跟随鼠标，焦点跟随即可；上下只能滚轮；要像资料库内容一样滑。
- `public/app.js`：删除上一版 `detailWheelStep` 逐行跳焦点/`detailWheelLock`；detail 分支只在指针位于 `#d-tracks` 内时接管滚轮，直接调 `detailScroller().setTarget(...)`，把 `delta` 连续交给 `#d-inner` 的 ScrollEngine，范围夹在 `-(#d-tracks.scrollHeight - clientHeight)..0`，和资料库内容滚轮完全同一种手感；封面等列表外滚动不接管。
- 鼠标悬停仍只改 `state.tr` 并加 `.focus`，`noDetailScroll` 继续屏蔽 `scrollTrackList()`；指针不动时滚轮只滑列表，不跳焦点。
- `public/index.html`：`app.js?v=84 → 85`。
- 自测（headless Edge + CDP，`/music?embed=1&view=detail`）：
  - 初始 transform `matrix(...,0)`、focus=null
  - 滚轮向下 120 → 700ms 后 transform `matrix(..., -119.672)`，focus 仍 `null`（连续平移，不逐行跳）
  - 滚完 hover 第 10 行 → focus=`9`，transform 仍 `matrix(..., -120)`；列表没有追鼠标
- 证据：`test-script/shots/detail-wheel-scroll.png`
- 复测（`Page.bringToFront` 后）：列表内滚轮 120 → 800ms 后 transform `matrix(..., -119.901)`，focus 仍 `null`；滚完 hover 第 8 行 → focus=`7`，transform 保持 `matrix(..., -120)`；封面区滚轮不 prevent、transform 不变。证据：`detail-wheel-scroll.png`、`detail-wheel-hover.png`

## 2026-12-06 当前 桌面磁贴点击提示与悬停音效
- 用户旧要求补落地：磁贴改鼠标点击打开，鼠标到磁贴要有音效。
- `public/home.html`：`#hSub` 从「按下 Enter 打开」改成「点击打开」；`mousemove` 命中 `.tile` 且焦点真的变化时，`setFocus(i,true)` 后调用 `sndMove()`。
- 点击 `.tile` 原有 `setFocus(i,true) → openApp(tile.dataset.name)` 保留；文件夹仍走 `openFolder()`。
- 自测（headless Edge + CDP，`/`）：`#hSub=点击打开`；hover Apple TV 焦点 0→1；点击 Apple Music → `#appHost.on`、iframe=`/music?embed=1`。
- 证据：`test-script/shots/home-click-hint.png`

## 2026-12-06 当前 右上角返回改成主页键同款胶囊
- 用户截图圈出「最近喜欢的音乐」右上角 U 形回转按钮，要求像回主页那个一样做成胶囊。
- `public/style.css`：`#backBtn` 从 52×52 圆钮改为 88×60、圆角 30px 的横向胶囊；保留毛玻璃底和描边；hover/focus 变纯白底 + 深色图标 + `scale(1.05)`，active `.96`，focus 留青环。
- `public/index.html`：`style.css?v=62 → 63`。
- 点击仍走 `goBack()`；资料库页退回 Apple Music「现在收听」主页。
- 自测（`/music?embed=1&view=library`，点「最近喜欢」）：`#backBtn` 盒 `88×60`、圆角 `30px`；hover `background=rgb(255,255,255)`、`color=rgb(23,23,26)`、`transform=scale(1.05)`；列表内容不偏移。
- 证据：`test-script/shots/back-pill-recent.png`、`test-script/shots/back-pill-hover.png`

## 2026-12-06 当前 所有横向货架加左右胶囊
- 用户截图红圈标出「推荐歌单」「新歌速递」右上角，要求所有可左右移动的位置都加左右胶囊，用给的左箭头图标。
- `public/app.js`：`renderShelves()` 在每个非 `stack` 货架的 `.shelf-head` 加 `.shelf-nav` 两颗 44×30 胶囊，左/右 chevron SVG；新增 `shelfScrollRange()`、`syncShelfNav()`、`syncShelfNavs()`、`scrollShelfBy()`；点击只平移当前 `.row`，按 80% 视口步进，边界禁用，不改变焦点。
- `public/style.css`：`.shelf-nav` 右对齐；`.navCap` 胶囊底、hover 白底黑图标、disabled 22% 透明；`.shelf-nav[hidden]` 不占位；禁用态透明度调到 40%，左右两颗都看得见。
- `public/index.html`：`app.js?v=85 → 86`、`style.css?v=63 → 65`。
- 自测（headless Edge + CDP，`/music?embed=1`）：
  - 5 个横向货架都出现两颗胶囊；初始左禁用、右可用。
  - 点首行右键：row `dataset.tx=-1459`、transform `-1458.48px`，左键启用、右键仍可用，焦点仍是原 `card focus`。
  - 不溢出时整组隐藏；点击不触发卡片打开。
- 证据：`test-script/shots/shelf-capsules.png`、`test-script/shots/shelf-capsules-scrolled.png`、`shelf-capsules-hover.png`

## 2026-12-06 当前 首次进 Apple Music 启动动画
- 用户追加「第一次进音乐要有启动动画」。
- `public/home.html`：新增 `#musicBoot` 全屏启动屏（`z-index:65`，深色底 + 红色渐变 Apple Music 图标 + 白色字标）；图标 `.86→1` 缓出、字标延迟上浮，离开时整体 `scale(1.04)` + 420ms 淡出；`prefers-reduced-motion` 下只保留极短淡入淡出。
- `openMusic()`：本页生命周期第一次进音乐时先 `musicBootStart()`，等 `/music` 的 `am-ready`（900ms 兜底）后 `appHostShow(host, true)`，启动屏再淡出；`musicBooted` 只记一次，回桌面再进不重播；`backHome()` 调 `musicBootCancel()`，启动中退出会立即摘掉遮罩。
- `appHostShow(host, simple)` 新增 `simple` 分支：启动屏盖着时壳只走 `.on` 的 200ms 淡入，不播 420ms 入场，避免启动屏与壳同时半透明叠出中间发黑。
- 自测（WebView2 实机 1920×1080，`/` → 点 Apple Music）：0.4s `#musicBoot=on`、`#appHost=on waiting`；1.4s 启动屏已移除、音乐主页 31 张卡片；回桌面再进 `#musicBoot` 为空、`#appHost=on entering`，不重播。
- 证据：`test-script/shots/shell-music-boot-in.png`、`shell-music-boot-after.png`、`shell-music-boot-reenter.png`

## 2026-12-06 当前 Aerial 启动预取网络/蓝牙，面板首帧已连接置顶
- 用户截图圈出网络列表第一张，要求「顶部显示当前连接的设备，下面才是其他设备，刚进去就显示，这是进 aerial 初始化就做的」。
- `public/home.html`：Aerial 启动时预取 `/json/net/status`、`/json/net/scan?cached=1`、`/json/bt/devices`，写入 `sessionStorage['amNetStatus'/'amNetNets'/'amBtDevices']`，120s 有效；`cached=1` 不走强制扫描。
- `public/views/network.js`：`readList` / `writeList` 读写网络与蓝牙缓存；`V.mount` 首帧用缓存填 `WIFI.status`、`WIFI.nets`、`BT.devices`，再异步 `loadStatus/loadScan/loadBt` 刷新；`items()` 仍把已连接 Wi-Fi / 蓝牙设备 `.card.pin` 置顶。
- 自测（WebView2 实机）：启动 2s 后三份缓存已写入；打开网络面板首帧 20+ 张网络卡；屏蔽 `/json/net/status` 并注入已连接 `1010` 缓存后，首帧标题「已连接到 1010」，第一张 `.card.pin` 绿色「已连接」、`position:sticky`，HUAWEI/1012-2 依次在下。
- 证据：`test-script/shots/net-boot-early.png`、`net-pin-connected.png`

## 2026-12-06 当前 手机设置外观面板右上角加返回键
- 用户截图圈出二维码面板右上角空白，要求在这里增加返回键。
- `public/home.html`：`#phone .qpanel` 改为 `position:relative`；新增 `.qBack` 30u 圆形按钮，右/上各 16u，半透明玻璃底 + 白色左 chevron；hover 提亮 `scale(1.06)`，active `.94`，`focus-visible` 青色环。
- 点击 `.qBack` 调 `closePhone()`，与返回键关闭一致；底部提示改为「点右上角返回 · 返回键关闭」。
- 自测（WebView2 实机 1920×1080）：按钮盒 `60×60`、圆角 `50%`、位置 `[1526,330]`；鼠标点击后 `#phone` class 从 `open` 变空，面板关闭。
- 证据：`test-script/shots/phone-back-clean.png`

## 2026-12-06 当前 桌面磁贴点击打开与悬停音效收尾
- 用户再次明确：磁贴提示改成「点击打开」，鼠标到磁贴位置要有音效；附件仍是旧六磁贴桌面截图。
- 核对：桌面快捷方式指向项目根 `launch-aerial.vbs`，当前实际运行的是项目根 `AM-TV.exe`（PID 6652），已是三磁贴桌面；`%LOCALAPPDATA%\Programs\AM-TV` 安装目录仍是旧六磁贴版本，但未被该快捷方式启动。
- `public/home.html`：`#hSub` 最终文案定为「点击打开」；悬停发声按磁贴名去重，进入新磁贴响一次，同块内移动不重复，离开再进入重新响；`warmAudio()` 不再主动 `suspend()`，避免页面刚加载时 mousemove 无法恢复音频上下文导致第一次悬停没声。
- 实测（WebView2 实机 1920×1080）：`#hSub=点击打开`，`actx=running`；移入 Apple Music 振荡器 0→1，同块内移动仍 1；移到 Apple TV 增至 2 且焦点切换；离开后重进 Apple Music 增至 3；点击 Apple Music 后 `#appHost.on`、`iframe=/music?embed=1`。
- 证据：`test-script/shots/tile-hover-final.png`、`tile-click-open-final.png`；脚本 `test-script/tile-hover-final.py`。

## 2026-12-06 当前 全屏歌词滚轮上下浏览
- 用户要求：歌词界面按滚轮进行歌词上下调节。
- `public/app.js`：新增 `lyricScroller()`、`lyricMaxScroll()`、`lyricWheel()`；全屏歌词 `#p-lyrics.fullscreen` 接管 wheel，`preventDefault()` 后只平移 `#p-lyrics-inner`，不改 `audio.currentTime`。
- 歌词滚动改走 `ScrollEngine`（y 轴，response 0.42，damping 1）；创建时清掉 `.inner` 的 CSS transition，避免和引擎逐帧写 transform 叠加拖尾；没有引擎时回退原来的 transform + transition。
- 滚轮范围 `-lyricMaxScroll()..0`，到顶/到底夹住；手动浏览后 4 秒内暂停自动跟唱，`timeupdate` 仍更新 `.cur`，停手后回到当前句。`jumpLyric/openLyricsFull/closeLyricsFull/renderLyrics` 都会清除手动状态。
- 打开歌词提示改为「↑↓ 上一句/下一句 · 滚轮 浏览 · Enter 播放 · ← 返回」。
- 自测（WebView2 1920×1080）：全屏歌词盒 `1920×1080`、`.left opacity=0`；`deltaY=260` 后 `transform` 从 `0` 到 `-259.874px`，反向 `-520` 回到 `-0.126px`；`#p-t0` 不变，未改播放进度。
- 证据：`test-script/shots/lyric-fullscreen-clean.png`、`lyric-fullscreen-wheel-down.png`、`lyric-fullscreen-wheel-up.png`；脚本 `test-script/lyric-fullscreen-shot.py`。
- 补充：CDP 真实 `Input.dispatchMouseEvent` 滚轮 0 → -260px → 0，证明不是只有合成事件生效。

## 2026-12-06 当前 返回键定位与主页键中心对齐
- 用户截图红框圈住顶部主页键，要求返回键以后固定在这个 x/y；明确不是取代 home 键，只改之前返回键的定位。
- `public/style.css`：`#backBtn` 从 `top:34px;right:96px` 改为 `top:52px;right:94px`，尺寸仍 `88×60`、圆角 30；不移动、不改 `#tab-home`。
- `public/index.html`：`style.css?v=65 → 66`。
- 实测 1920×1080：`#tab-home` 盒 `[1750,52,64,60]`，`#backBtn` 盒 `[1738,52,88,60]`，两者中心都是 `[1782,82]`；进资料库后 `#backBtn` 为 `on`，点击行为未改。
- 证据：`test-script/shots/backpos-home.png`、`backpos-library.png`；脚本 `test-script/back-position-check.py`。
## 2026-12-06 当前 搜索态 home 槽位换返回键 + 搜索结果鼠标焦点
- 用户要求：在搜索下时 home 换成 back 键，并修复搜索下焦点不跟随鼠标的问题。
- `public/app.js`：新增 `HOME_ICON`、`BACK_ICON`、`syncHomeBack()`；`syncBackBtn()` 在 `state.mode === "search"` 或 `searchActive` 时把 `#tab-home` 原地换成 U 形返回键（`.is-back`），同时不显示 88×60 的 `#backBtn` 浮层，避免叠两层。
- `#tab-home` 点击：搜索态走 `closeSearch()`，非搜索态仍 `goHomeSoft()`；home 键没有被取代，只是搜索态临时换图标/行为。
- `gridHoverAt()` 移除 `searchActive` 早退；搜索 stack 列表的 `.trow` 在 `rows` 中单独占行，改用元素反查 `rows` 下标设置 `state.row`，`state.col=0`，`noGridScroll` 只换焦点不滚页。
- `public/style.css`：`.pill .tab.home.is-back` 保持 64×60 圆胶囊，半透明毛玻璃底 + 30px U 形箭头。
- `public/index.html`：`app.js?v=87 → 88`、`style.css?v=66 → 67`。
- 实测 1920×1080：搜索前 home `[1750,52,64,60]` 房子图标；点搜索后同一槽位变 U 形返回、`#backBtn` 不显示；搜「李荣浩」首行焦点，鼠标移到第 6 行焦点 `col 0 → 5`；点右上角返回后搜索关闭、房子图标恢复。
- 证据：`test-script/shots/search-focus-hover.png`、`search-back-home.png`；脚本 `test-script/search-focus-check.py`。

## 2026-12-06 当前 待播清单点击后鼠标移出仍展开
- 用户截图圈出播放页歌名行右侧的清单键，反馈点击列表后鼠标移出磁贴范围列表不显示。
- 原因：`focusQueueAndOpen()` 先等 280ms 播焦点放大动画；鼠标在动画期内移出控制区时，`playerHover()` 把 `qFocus` 清掉，定时器又只用 `state.qFocus` 判断，导致 `openQueue()` 永远不执行。
- `public/app.js`：定时器改为 `state.mode === "player" && state.zone === "ctrl" && (state.qFocus || !state.ctrlVisible)` 才展开；鼠标离开控制区（`ctrlVisible=false`）不再取消，指针移到别的控制键（`qFocus=false` 且 `ctrlVisible=true`）才取消。清单打开后 `state.mode=queue`，鼠标离开本来就不会关清单。
- `public/index.html`：`app.js?v=88 → 89`。
- 实测 1920×1080：点清单键后 60ms 把鼠标移到 `(100,900)`，1s 后 `#queue` class 为 `on`，清单正常显示；证据 `test-script/shots/queue-mouseleave-open.png`。
- 脚本：`test-script/queue-mouseleave-check.py`。

## 2026-12-06 当前 全屏歌词返回键常驻
- 用户截图圈出全屏歌词右上角返回键，反馈进入 2.5s 后消失，鼠标靠近附近才显示。
- `public/app.js`：`syncBackBtn()` 增加 `lyricsOnly = state.mode === "player" && state.zone === "lyrics"`，全屏歌词态加入 `show`，始终保留 `.on` 和 `aria-hidden=false`，不受 HUD/空闲收起链路影响。
- `public/style.css`：新增 `#player.lyrics-on ~ #backBtn`，强制 `opacity:1/visibility:visible/pointer-events:auto`、`z-index:95`，给稳定的深色玻璃底，避免背景相近时和 hover 才显形。
- `public/index.html`：`app.js?v=89 → 90`、`style.css?v=67 → 69`。
- 实测 1920×1080：全屏歌词鼠标停在屏幕中央 3s，`#backBtn` 为 `on/opacity 1/visible`；强制摘 `.on` 后仍可见；点击可退回普通播放页。
- 证据：`test-script/shots/lyrics-back-persistent.png`、`lyrics-back-persistent-classless.png`；脚本 `test-script/lyrics-back-check.py`。

## 2026-12-06 当前 播放页控制区鼠标移动唤回
- 用户截图圈出播放页歌名下方控制区，反馈鼠标移动时框内不出现。
- 原因：3s 空闲后 `#player.collapsed` 把 `.bar/.ctrl/.ico` 设为 `opacity:0` + `pointer-events:none`；`playerHover()` 只用 `elementFromPoint` 命中按钮，控制区已无法命中，鼠标移进原区域也不会唤回。
- `public/app.js`：`playerHover()` 在按钮命中前先判断 `state.collapsed`，清 collapsed、`ctrlVisible=true`、`zone=ctrl`，重排 `idleTimer` 并 `paint()`，随后再按指针位置做焦点；全屏歌词 `state.zone === "lyrics"` 仍早退。
- `public/index.html`：`app.js?v=90 → 91`。
- 实测 1920×1080：进播放页等 4.5s，`#player` 为 `on settled collapsed`、`#p-ctrl opacity 0/pointer-events none`；鼠标移到 `(520,810)` 空白区，`#player` 去 collapsed，`#p-ctrl opacity 1/pointer-events auto`，进度条和五键出现。
- 证据：`test-script/shots/player-controls-after-mouse.png`；脚本 `test-script/player-controls-mouse-check.py`。

## 2026-12-06 当前 普通播放页返回键随控制栏一起收起
- 用户截图圈出普通播放页右上角返回键，要求 3s 不操作鼠标时它和左下角控制栏一起消失。
- `public/app.js`：`syncBackBtn()` 增加 `playerIdle = state.mode === "player" && state.zone !== "lyrics" && state.collapsed`；普通播放页收起时 `show=false`，返回键摘 `.on` 并 `aria-hidden=true`。全屏歌词 `lyricsOnly` 优先，仍常驻。
- 鼠标移动继续走 `playerHover()`：先取消 collapsed，`paint()` 同时恢复控制栏和返回键。
- `public/index.html`：`app.js?v=91 → 92`。
- 实测 1920×1080：空闲 4s，`#player=on settled collapsed`、`#p-ctrl opacity 0/pointer-events none`、`#backBtn` 无 `.on/opacity 0/visibility hidden`；鼠标移到 `(520,810)` 后两者恢复；全屏歌词 4s 后返回键仍 `opacity 1/visible`。
- 证据：`test-script/shots/player-idle-back-hidden.png`、`player-idle-back-shown.png`、`player-idle-back-lyrics.png`；脚本 `test-script/player-idle-back-check.py`。

## 2026-12-06 当前 横向货架左右胶囊左移
- 用户圈出推荐歌单右侧左右胶囊，要求往左来一点。
- `public/style.css`：`.shelf-nav` 增加 `margin-right:96px`，胶囊右边缘和内容卡片右边线对齐；1920×1080 下从贴屏幕右缘 `1920` 内缩到 `1824`。
- 因底部 `#hint` 也在右下，胶囊左移后会压住提示；`#hint` 的 `right` 从 `96px` 调到 `240px` 避让。
- `public/index.html`：`style.css?v=69 → 72`。
- 实测：所有货架胶囊盒 `[1722,y,102,30]`、右边缘 `1824`；`#hint` 盒 `[1529,1032,151,22]`，和胶囊间隔 42px。
- 证据：`test-script/shots/shelf-nav-final.png`；脚本 `test-script/shelf-nav-check.py`。

## 2026-12-06 当前 每次进音乐启动动画 + 回 Windows 启动动画
- 用户要求：进 Apple Music 像 Apple TV 一样每次都有启动动画和进度条，时长与 TV 一致；点「Windows 桌面」也要先播启动动画。
- `public/home.html`：`#musicBoot` 增加 `.mbBar` 进度条；`mbFill` 只在 `.on` 下启动 2s，移除 `musicBooted` 一次性闸门，改用 `musicBootSeq` token；`openMusic()` 首次和 iframe 驻留重进都完整重播，2.2s 后淡出，约 2.68s 移除。
- `public/home.html`：新增 `#winBoot`（四格 Windows 标志 + 字标 + 2s 进度条）；`minimizeToDesktop()` 先播 2.2s，再 `POST /json/minimize`；`focus`/`visibilitychange` 恢复时清残留遮罩。
- 契约/说明同步：`module_shell_contract.md` §3.5 与版本记录改为“每次进入都播放”，补 `#winBoot`；`module_music_contract.md` 新增 §6.27 记录跨模块依赖；`README.md` 更新音乐启动与 Windows 桌面返回说明。
- 实测（WebView2 1920×1080）：音乐启动屏 0.1s `on`、进度 2→280px（2.0s 满）、2.2s 加 `out`、约 2.68s 移除；`backHome()` 后再进 0.15s 重新 `on`、进度 15px；Windows 遮罩在 mock `/json/minimize` 下 0.2s `on`、2.75s 隐藏且仅调用一次。
- 证据：`test-script/shots/music-boot-reenter.png`、`win-boot-progress.png`；脚本 `test-script/boot-animation-check.py`。
- 提交：`78c4c7f feat(shell): 每次进音乐启动动画并补回 Windows 启动屏`。
- 云端推送：`git push github feature/apple-tv` 失败，`Recv failure: Connection was reset`；提交仅保存在本地 `feature/apple-tv`。

## 2026-12-06 当前 网络总状态改为 Wi-Fi/有线
- 用户圈出网络左栏的「Wi-Fi」，要求改成「Wi-Fi/有线」，有任意一路连接就显示已连接。
- `server.js`：`/json/net/status` 新增 `ethernet`（物理网卡、非 Wi-Fi/虚拟网卡、有非 169.254 IPv4 才算连接），Wi-Fi 字段保持原样；2s 缓存同步带上有线状态。
- `public/views/network.js`：左栏文案改为「Wi-Fi/有线」；新增 `ETH`、`wifiOn()/ethOn()/anyOn()`，标题「已连接到 …」和角标「已连」按任一路判断；详情增加「Wi-Fi 状态」「有线网络」两行；`amNetStatus` 缓存兼容 `ethernet`。
- `public/home.html`：预取 `amNetStatus` 时同时写 `ethernet`；`public/views/index.json` 将 `network.js` 升到 v5。
- 实测：本机 Wi-Fi `disconnected`、以太网 `192.168.3.31`；标题 `已连接到 有线网络`、左栏 `Wi-Fi/有线`、角标 `已连`；详情两行状态正确。
- 证据：`test-script/shots/net-wired-status.png`、`net-wired-detail.png`；脚本 `test-script/net-wired-check.py`。
- 提交：`4adfa86 fix(network): Wi-Fi/有线任一路连接即显示已连接`。
- 云端推送：`git push github feature/apple-tv` 再次失败，`Recv failure: Connection was reset`；仍仅本地。

## 2026-12-06 当前 搜索/返回内容区过渡
- 用户圈出搜索页「搜索」按钮和右上角 U 形返回键，反馈点击搜索后下方结果瞬间出现、点返回后主页瞬间切回，两处都没有过渡动画。
- `public/app.js`：新增 `swapInnerContent(apply, animate)`；旧 `#inner` 克隆为 `.content-ghost > .inner-ghost` 静态残影，新内容在下面以 `--dur-page` / `--ease-page` 交叉淡化；只动 opacity，不动 `#inner` 的 transform，避免和纵向滚动引擎抢位置；`prefers-reduced-motion` 直接换内容。
- `renderShelves(shelves, opts)` 支持 `animate` 与 `after`；搜索结果非空、搜索空态、`closeSearch()` 回主页全部走同一套过渡；新增 `searchSeq` 防止返回后旧请求回填结果。
- `public/style.css`：新增 `.content-ghost` / `.inner-ghost`，残影 `position:absolute;inset:0;overflow:hidden;pointer-events:none`，380ms 后移除，不挡焦点/点击。
- `public/index.html`：`app.js?v=92 → 93`、`style.css?v=72 → 73`（服务端仍会注入内容 hash）。
- 实测 1920×1080：点搜索后 `#inner` opacity 0 → 1，`.content-ghost` 存在并在 380ms 后移除；点 U 形返回后主页同样淡入，残影清理完成；结果首行焦点与返回后的主页布局均正常。
- 证据：`test-script/shots/search-transition-in.png`、`search-transition-result.png`、`search-transition-back.png`、`search-transition-home.png`；脚本 `test-script/search-transition-check.py`。
- 提交：`17eb671 feat(music): 搜索与返回内容区交叉淡化`；云端推送待重试。

## 2026-12-06 当前 搜索/返回改为 push-pop（修正交叉淡化重影）
- 用户复查首版：搜索/返回仍是“闪一下”，交叉淡化把主页货架和搜索结果两张大列表同时透明叠在一起，文字和卡片重影。
- `public/app.js`：`swapInnerContent(apply, animate, dir)` 改为方向感知 push-pop。旧层克隆为残影，18%（约 60ms）内淡出并向左/右轻移 1.4%；新层延迟 60ms，从右/左 2.6% 推入，38% 到全不透明；480ms 清理残影和 `swap-in-*` 类。
- `renderShelves()` 增加 `opts.dir`；`runSearch()` / 空结果传 `dir:1`，`closeSearch()` 传 `dir:-1`；只动 `translate`/`opacity`，不占用纵向滚动引擎的 `transform`。
- `syncHomeBack()` 在房子 ↔ U 形返回图标切换时复用 `.tab.handoff`（`tabHandoff .3s`），首帧初始化不播。
- `public/style.css`：新增 `contentInFwd/contentInBack/contentOutFwd/contentOutBack`；旧层 18% 退净，新层 60ms 后推进，禁止旧/新列表同时可见；`prefers-reduced-motion` 关闭动画。
- `public/index.html`：`app.js?v=93 → 96`、`style.css?v=73 → 75`。
- 实测 1920×1080：点搜索后 `#inner` translate `2.6% → 0`、旧残影 60ms 后退净、480ms 后移除；点 U 形返回 translate `-2.6% → 0`，图标 handoff 正常；`search-transition-check.py` 通过，`search-focus-check.py` 通过。
- 证据：`test-script/shots/search-transition-in.png`、`search-transition-result.png`、`search-transition-back.png`、`search-transition-home.png`。
- 提交：本轮待提交；云端推送继续等待网络恢复。
- 提交结果：`e7f1f12 feat(music): 搜索与返回改为 push-pop 过渡`；`git push github feature/apple-tv` 90s 内无响应，被手动终止，仍仅本地。

## 2026-12-06 当前 Apple TV 详情/播放器进出动画
- 用户反馈：图三货架点《霸王别姬》这类电影/剧集，详情页瞬间出现；图一/图二详情点播放/继续播放，播放器瞬间盖满；两处返回也都没过渡。
- `public/appletv.css`：`#detail` 从 `display:none/block` 改为常驻 `display:block`，`opacity 0→1` + `translateX(2.6%→0)` 进入；退出反向滑回右侧并淡出，`visibility` 延迟到 `--dur-page` 后隐藏。`#player` 同样常驻 `display:block`，`opacity 0→1` 淡入，关闭淡出后隐藏；隐藏时暂停 Ken Burns、`pointer-events:none`，`.on` 才恢复。
- 详情/播放器均复用 `--dur-page .34s` / `--ease-focus cubic-bezier(.32,.72,0,1)`；未新增时长令牌，未改焦点和播放逻辑。
- `public/appletv.html`：`appletv.css?v=3`、`appletv.js?v=2`，避免 WebView2 旧缓存。
- 实测（9333 无头 Edge，1920×1080）：详情进入 opacity 0→1、transform 2.6%→0，退出 1→0 后 hidden；播放器进入/退出 opacity 0↔1、退出后 hidden 且 `pointer-events:none`；Ken Burns 隐藏时 paused。`atv-transition-check.py` 通过，无未捕获异常。
- 证据：`test-script/shots/atv-detail-open.png`、`atv-detail-closed.png`、`atv-player-open.png`、`atv-player-closed.png`；脚本 `test-script/atv-transition-check.py`。
- 提交：`8291438 feat(appletv): 详情与播放器增加进出动画`；云端推送仍受网络限制，后续一起重试。
- 推送结果：`git push github feature/apple-tv` 60s 无响应，已终止；`8291438`、`2153b8a` 仍仅本地。

## 2026-12-06 当前 Apple TV 详情返回键改成 Music 标准
- 用户圈出详情右上角的 X 圆钮，要求按 Apple Music 的返回键标准修。
- `public/appletv.html` 的 `[data-d="close"]` 从 X 路径换成 Music `#backBtn` 同款两条 U 形回转箭头。
- `public/appletv.css` 从 50px X 圆钮改为 `44×30dp` 玻璃胶囊：1920×1080 下 88×60、圆角 30px、位置 `(1738,52)`；`rgba(255,255,255,.11)` + 1px 内描边 + `blur(22px) saturate(180%)`，34px 图标；hover/focus 白底黑箭头 `scale(1.05)`，active `scale(.96)`。
- `public/appletv.html` 的 CSS 查询升到 `appletv.css?v=4`。
- 实测（9333 无头 Edge，1920×1080）：返回键盒 `[1738,52,88,60]`、圆角 30px、两条 path、svg 34px；hover 背景纯白、图标 `#17171a`；`atv-transition-check.py` 通过。
- 证据：`test-script/shots/atv-back-music-style.png`。
- 提交：`e0a80af fix(appletv): 详情返回键改为 Music 标准`；云端推送仍受网络限制。

## 2026-12-06 当前 Apple TV 顶栏整体下移
- 用户圈出顶部品牌 + 三个 tab + 右侧主页键，要求最上层栏目整体向下移动一点。
- `public/appletv.css` 的 `#nav` 高度保持 `7.4vh`，内边距从 `0 3.2vw` 改为 `1.4vh 3.2vw 0`；品牌、tab、主页键随 flex 居中整体下移约 7-8px，背景渐变仍从 y=0 铺满。
- 不改 `#nav` 的 `transform`，避免和 `.dim` 的 `translateY(-8px)` 冲突；Hero 起点不变。
- 实测（9333 无头 Edge，1920×1080）：`#nav` 80px、`padding-top=15.12px`、品牌 y=31、tab y=26、主页键 y=25。
- `public/appletv.html`：`appletv.css?v=4 → 5`。
- 证据：`test-script/shots/atv-nav-down.png`；`atv-transition-check.py` 增加顶栏偏移断言并通过。
- 提交：`ca53eca fix(appletv): 顶栏整体下移 1.4vh`；云端推送仍受网络限制。

## 2026-12-06 当前 Apple TV 货架右上角左右胶囊
- 用户圈出「继续观看」「电影」标题行最右侧空白，要求加像 Apple Music 一样左右移动的按钮。
- `public/appletv.js` 的 `buildRails()`：有标题的货架标题改为 `.rail-head`（左 h2、右 `.rail-nav` 两枚 `.navCap`）；无标题第二排 `.rail.cont` 不加，保持两排连续。
- `public/appletv.css`：`.rail-nav` 44×30、gap 14、15 圆角、18px chevron；默认 10% 白 + 内描边，hover 白底黑箭头 + 1.06，active .94，disabled .38；组右缘对齐内容右缘（1920 下 x=1749，组 102×30）。
- 点击事件代理只滚当前 `.row`：`max(320, clientWidth*0.8)`，smooth；滚动/窗口 resize 同步首尾 disabled；不改焦点、不触发卡片详情；不溢出时 `[hidden]` 收起。
- 实测（9333 无头 Edge，1920×1080）：首行胶囊 `[1749,825,102,30]`，单钮 44×30、svg 18；右滚到 max 804、右钮 disabled，左滚回 0；无未捕获异常。
- `public/appletv.html` 资源升 `appletv.css?v=6`、`appletv.js?v=3`；新增 `test-script/atv-rail-nav-check.py` 通过，`atv-transition-check.py` 继续通过。
- 证据：`test-script/shots/atv-rail-nav.png`、`atv-rail-nav-scrolled.png`。
- 提交：`d6eb2da feat(appletv): 货架增加左右滚动胶囊`；`git push github feature/apple-tv` 70s 无响应，已停止，仍仅本地。
- 追加：`mousedown` 对胶囊 `preventDefault`，点箭头不抢卡片焦点；`appletv.js?v=3 → 4`。测试继续通过。
- 云端重试：`git push github feature/apple-tv` 返回 `fatal: credential helper 'manager' told us to quit`（user cancelled credential request），未上云；需在本机完成 GitHub 登录后再推。

## 2026-12-06 当前 Apple TV 顶栏分区切换过渡
- 用户圈出「立即观看 / 资料库 / 搜索」三个 tab，要求点击栏目有过渡动画。
- `public/appletv.css`：新增 `#scroll.tab-exit` / `.tab-enter`，旧内容 `--dur-page*.3`（约 102ms）淡出并平移 1.2%，新内容 `--dur-page*.85`（约 289ms）反向推入；方向类 `fwd/back`，单层动画。
- `public/appletv.js`：鼠标点击 `.tab` 走 `switchTabAnimated()`，先退旧内容，`animationend` 后 `setTab()` 构建新分区再进；`tabSwitching` 防连点，`setTab()` 回顶部。`ATV.tab()` / 键盘 Enter 仍同步构建。
- 实测（9333 无头 Edge，1920×1080）：资料库进入 `tab-exit fwd` opacity 1→0，完成后 body.naked + 资料库标题；回立即观看为 `back`；搜索进入后 `#sInput` 聚焦；过渡结束 class 清空，无未捕获异常。
- `public/appletv.html` 资源升 `appletv.css?v=7`、`appletv.js?v=6`；新增 `test-script/atv-tab-transition-check.py` 通过；`atv-transition-check.py`、`atv-rail-nav-check.py` 继续通过。
- 证据：`test-script/shots/atv-tab-library-out.png`、`atv-tab-library.png`、`atv-tab-watch-out.png`、`atv-tab-watch.png`、`atv-tab-search-out.png`、`atv-tab-search.png`。
- 提交：`074202b feat(appletv): 顶栏分区增加切换过渡`；云端仍受 GitHub 凭据限制，只保留本地 `feature/apple-tv`。

## 2026-12-06 当前 Apple TV 搜索结果入场过渡
- 用户圈出搜索输入框，要求在搜索出结果后补过渡动画。
- `public/appletv.css`：新增 `searchCardIn`，结果卡 `opacity 0→1` + `translate 0 1.4vh→0`，时长 `--dur-page*.9`；`.sgrid .nores` 空态/加载态同动画。
- `public/appletv.js`：`paintSearch()` 后给结果卡加 `search-in`，逐卡延迟 `min(i,8)*14ms`；用 `grid.dataset.sig`（结果 id 串）去重，本地结果与远端同批结果不重写 DOM，避免第二遍入场；结果集变化才重建并重新动画。
- 实测（9333 无头 Edge，1920×1080）：搜索「电影」98 张卡，首卡 opacity 动画到 1、translate 归零；`atv-search-transition-check.py` 通过。
- `public/appletv.html` 资源升 `appletv.css?v=9`、`appletv.js?v=10`；`atv-check.js` 搜索用例继续通过（完整回归 23/26，仍是 3 个无头 H.264 已知失败）。
- 证据：`test-script/shots/atv-search-results-mid.png`、`atv-search-results.png`。
- 提交：`ae30dda feat(appletv): 搜索结果增加入场过渡`；云端仍受 GitHub 凭据限制，只保留本地 `feature/apple-tv`。

## 2026-12-06 当前 Apple TV 鼠标磁贴放大
- 用户圈出「继续观看」宽卡，要求增加鼠标磁贴放大。
- `public/appletv.css`：`.card` 加 `cursor:pointer`；新增 `.card:hover:not(.f)` → `scale(1.045)`、`z-index:4`、`0 18px 44px rgba(0,0,0,.56)` 投影、海报 `brightness(1.06)`；沿用 `--dur-focus` / `--ease-focus`，移开自动回弹。
- 焦点 `.card.f` 的 `scale(1.08)` + 4px 白环保持更高优先级；鼠标停在已聚焦卡片上不会被缩回 hover 尺寸。覆盖货架、继续观看、资料库、搜索结果卡，未改点击/键盘焦点逻辑。
- 实测（9333 无头 Edge，1920×1080）：货架首卡 hover transform `matrix(1.045)`、投影/z-index/滤镜正确；移开复位；加 `.f` 后 hover 仍 `matrix(1.08)` + 白环。新增 `atv-card-hover-check.py` 通过，`atv-transition-check.py`、`atv-rail-nav-check.py`、`atv-tab-transition-check.py`、`atv-search-transition-check.py` 继续通过。
- `public/appletv.html` 资源升 `appletv.css?v=10`；证据 `test-script/shots/atv-card-hover.png`、`atv-card-hover-focus.png`。

## 2026-12-06 当前 Apple TV「更多信息」进入 / 返回过渡
- 用户圈出主视觉「更多信息」，要求补点击进入与返回动画。
- `public/appletv.css`：Hero 入口新增 `#detail.hero-slide`，`heroDetailIn` 从 `translateX(100%)` 整层不透明滑入、`heroDetailOut` 滑回 100%，`--dur-page` / `--ease-focus`；不用 opacity 交叉淡化，避免首页与详情文字重影。底层 `#scroll` 同步 `-1.4%` 视差让位，关闭回 0。
- `public/appletv.js`：`openDetail()` 先落 hidden 起始位再开 `.on`，只对 `F.zone==="hero"` 加 `hero-slide`；普通货架/搜索入口保留 2.6% 轻推。`closeDetail()` 在 `detailFrom==="hero"` 时不再让货架同片卡片抢焦点，直接回 Hero 并回顶部。
- 实测（9333 无头 Edge，1920×1080）：进入动画首帧 1920px 屏外、结束 transform none；底层 -1.4%（-26.88px）；返回动画末帧 1920px，结束 pointer-events none、scrollTop 0、focus 回「更多信息」。真实鼠标点按也通过。
- 新增 `test-script/atv-moreinfo-transition-check.py` 通过；`atv-transition-check.py`、`atv-card-hover-check.py`、`atv-rail-nav-check.py`、`atv-tab-transition-check.py`、`atv-search-transition-check.py` 继续通过；`atv-check.js` 仍 23/26（3 个无头 H.264 已知失败）。
- `public/appletv.html` 资源升 `appletv.css?v=11`、`appletv.js?v=11`；证据 `test-script/shots/atv-moreinfo-open.png`、`atv-moreinfo-back.png`。

## 2026-12-06 当前 音乐首页偶发空数据 / API 提速
- 用户反馈：概率进入网易云（音乐）主页无数据，要求优化连接 API 的速率。
- 复现与定位：`nm()` 每次请求都带 `timestamp=Date.now()`，而 `getJSON` 用完整 URL 当缓存键，60s 缓存永远命不中；首页又先串行等 `/user/account`，再并发 4 个货架；失败被吞成 `shelves: []` 仍返回 200，前端把 loading 隐藏后渲染空页。API 3000 冷启动的 2–3 秒内必然触发。
- 服务端 `server.js`：`getJSON` 增加 15s 通用超时、网易云 5s、同 key 并发合并、缓存上限；`nm()` 缓存键去掉 `timestamp/cookie`，ECONNREFUSED/ECONNRESET/timeout/5xx 退避 260ms 重试一次；`nmHome()` 账号与货架并行、`Promise.allSettled`、推荐失败用 `/top/playlist` 兜底、20s 组合缓存 + singleflight、仅 ≥3 排且含 `rec` 算成功、10 分钟内上次成功结果兜底；启动 800ms/4s 预热；登录/退出清 `cache/nmUid/首页缓存`。
- 前端 `public/app.js`：登录态与 `/json/home` 并行；`fetchHomeOnce()` 12s 上限；不足 3 排或缺 `rec` 视为不完整；立即请求 + 2 次退避重试，仍失败保持「正在连接网易云…」并后台每 4s 补拉 15 次，成功后再渲染并发 `am-ready`。
- `public/index.html`：`app.js?v=96 → 97`。
- 自测：
  - `node test-script/music-home-api-check.js` 10/10：API 全挂 879ms 快速失败且返回 error；恢复后 5 排；缓存命中 14ms 且不再打上游；5 并发只构建一次；`personalized` 失败时热歌榜兜底。
  - `python test-script/music-home-boot-check.py`（8799 真实 API）：首屏 5 排 36 卡、loading 隐藏；二次 `/json/home` 2ms。
  - `python test-script/music-home-late-api-check.py`：页面先打开、mock API 2s 后才启动，页面保持 loading，随后 1.6s 内补到 5 排，无未捕获异常。
- 证据：`test-script/shots/music-home-boot.png`、`music-home-late-api.png`。
- 分支：`feature/music-home-boot`（从 `feature/apple-tv` 拉出，验收后合并回 `main`）。

## 2026-12-06 当前 音乐主页封面黑块 / 隐藏 iframe 补拉
- 验收首屏时发现：5 排货架和文字都出来了，但 76 张封面全部是破图/黑块，用户主观上仍是「主页没数据」。
- 根因：音乐 iframe 先在 `#appHost` 隐藏状态载入，Chromium 对 `loading="lazy"` 的 `<img>` 不发起请求或请求被 `ERR_ABORTED`，元素停在 `complete=true / naturalWidth=0`；`am-show` 显示后不会自动补拉。
- `public/app.js`：封面 `cardHTML/trackHTML` 改 `loading="eager"`；新增 `primeCoverImg/retryBrokenCovers`，失败图清一次 `src` 重请求；`renderShelves` 后立即 + 360ms 各扫一次；`am-show/focus/pageshow/visibilitychange` 显示时再扫。
- `public/index.html`：`app.js?v=99 → 100`。
- 实测（真实 8787 WebView2，强制 reload iframe）：5 排、76 图 73 成功；剩余 2 张空 src 占位 + 1 张未打开的详情封面，主页封面全部正常。
- 证据：`test-script/shots/music-home-live.png`。
- 提交：`feat(music): 修复隐藏 iframe 封面不加载`（本地分支 `feature/music-home-boot`）。

## 2026-12-06 当前 启动进度对齐 TV / 资料库详情返回键
- 用户要求：音乐启动屏像 TV 一样首次从半格、再进从九成起跑，主页同步淡入，不等进度走满；Aerial 回 Windows 同节奏；修 TV 返回主页闪一帧音乐；资料库详情布局与返回键对齐主页入口。
- 先确认基线：`feature/music-home-boot` HEAD `ac52ce4`，父 `397a18b`，工作区已跟踪文件干净，未对 `appletv.*` 做启动节奏改动；本轮没有回退代码，只在该基线上继续。
- `public/home.html`：
  - `#musicBoot` 增加 `.first` / `.again`：首次 `mbFillFirst .62s` 从 50%，再次 `mbFillAgain .34s` 从 90%；启动屏直接盖满，不再从桌面透明度渐入；首次 0.36s、再次 0.28s 开始收尾，0.3s 后移除；`musicBootCancel()`、`musicBootFinish()` 同步清 `.first/.again`。
  - `openMusic()` 用 `musicBootStart(!first)` 标记首次/驻留重进；重进时 `appHostShow()` 同时淡入主页，不再固定等 2.2s。
  - `#winBoot` 同样增加 `.first/.again`：首次 50%/540ms，再次 90%/230ms 后调 `/json/minimize`；`prefers-reduced-motion` 300ms。
  - `openTool()` 打开 TV 等工具页时把 `#appFrame` 设 `visibility:hidden`，`backHome()` 再兜一次，`openMusic()` 恢复；工具页 240ms 先拆时不会再露出音乐主页。
- `public/appletv.css` / `appletv.html`：资料库详情 `#detail` 改 `position:fixed;100vw/100vh;isolation:isolate`；返回键 `.close` 改 `position:fixed;z-index:90` 并显式可见、`translateZ(0)`；资源升 `v=12`。
- 自测（9333 无头 Edge，8787）：
  - 音乐首次 30ms 宽 50.0%、580ms 已 `out`；再进 40ms 宽 92.5%、280ms 起淡出；`#appHost.on` 为 true。
  - Windows 首次 90ms 宽 59.6%、再次 97.9%，mock `/json/minimize` 调用 1/2 次。
  - TV 打开后与返回 260ms 时 `#appFrame` 均为 `hidden`；再开音乐恢复 `visible`；页面异常 0。
  - 1920×988 复现主页货架 vs 资料库货架详情：`#detail`、`.dhero`、标题、海报、返回键盒尺寸一致；`#detail .close` SVG 正常绘制。
- 证据：`test-script/shots/rhythm-music-first-50.png`、`rhythm-music-again-90.png`、`rhythm-win-first-50.png`、`rhythm-tv-return-260.png`、`lib1920-carddetail.png`。
- 云端推送：`git push github feature/music-home-boot` 失败，`fatal: unable to access ... Empty reply from server`；`git ls-remote github` 同样失败，当前提交仅在本地，待网络/凭据恢复后重推。



## 2026-12-06 当前 电影 / 剧集改为单行
- 用户要求：首页「电影」「剧集」各只保留一行，不再上下两排。
- `public/appletv.js`：`buildRails()` 删除每 12 部切片的 `chunks`，每个分类只生成一个 `.rail`，全部片目放在同一个 `.row` 横向滚动；不再生成无标题的 `.rail.cont`。
- `public/appletv.css`：删除 `.rail.cont` 与 `.rail.cont .row` 的第二排缓冲区样式；其余货架间距/胶囊不变。
- `public/appletv.html`：资源升 `appletv.css?v=13`、`appletv.js?v=13`，避免 WebView2 命中旧缓存。
- 自测：
  - `atv-check` 目标项 PASS `电影/剧集各一行`：`[{h:"电影",n:24,cont:false},{h:"剧集",n:24,cont:false}]`；整轮 23/26，3 项失败为真实片源开播/时长/暂停，本次未改播放链路。
  - `atv-edge-check` 10/10；右边界用例改为按首排实际卡片数取最后一格。
  - 证据：`test-script/shots/atv-one-row.png`，1920×1080 下电影、剧集各一行，右侧胶囊保留。

## 2026-12-06 当前 有线网络第一行显示硬件接口
- 用户要求：连接到有线网络时，Wi-Fi/有线列表第一行显示实际接入的硬件接口，并用参考图里的 RJ45 网口图标。
- `public/views/network.js`：
  - `items()` 在 `ethOn()` 时先插入 `{t:'eth',e:ETH}`，Wi-Fi 已连接项排在其后；有线行标题用 `ETH.name`（本机「以太网」），副行「已连接 · 有线网络 · IPv4」。
  - 新增 `ethCard()` 与内联 RJ45 SVG（外框 + 插座 + 4 根针脚）；`wifiCard()` 增加 `connected` 参数，有线存在时 Wi-Fi 当前项只保留「已连接」标签、不再 `.card.pin`，避免双 sticky。
  - 标题改为「已连接到 有线网络 · 以太网」，有线优先；Enter 有线行 toast 接口名 + IP。
- `public/views/network.css`：新增 `.ethIcon` 34×26、ccMode 22×17；`index.json` 升 `network.css?v=5` / `network.js?v=6`。
- 自测：`net-wired-check.py`（9333，1920×1080）6/6 通过；首行 `以太网 / 已连接 有线网络 · 192.168.3.31 / ethIcon=true`，第二行 Wi-Fi `1010`；页面异常 0。
- 证据：`test-script/shots/net-wired-first-row.png`、`net-wired-icon-zoom.png`。

## 2026-12-06 当前 播放器进出过渡 / 继续播放与剧集点击
- 用户要求：所有「继续播放」入口和点击剧集都要有动画，从播放页返回也要有过渡。
- `public/appletv.js`：`openPlayer()` 首次打开先 `player.classList.remove('on')` + `offsetWidth` 落回 `scale(1.035)/opacity:0` 起点，再开 `.on`；加 `document.body.classList.add('player-open')`。已在播放中自动切下一集时 `wasOpen=true`，不重播入场。`closePlayer()` 先摘 `body.player-open` 再摘 `.on`。
- `public/appletv.css`：`#player` 增加 `transform:scale(1.035→1)` 与 `calc(--dur-page*1.3)` 过渡；`body.player-open #detail{opacity:.42}`，关闭时详情回亮，形成交叉过渡。
- 覆盖入口：详情「播放/继续播放」、Hero 播放、剧集 `.ep` 点击、自动连播、`ATV.play` 都走同一 `openPlayer()`。
- `appletv.html` 资源升 `v=14`。
- 自测：
  - `atv-transition-check.py` PASS：详情进入/返回、播放器 `opacity` + `transform` 进入、关闭时详情 `dop` 0.42→>0.99、`visibility:hidden`。
  - `build/player-click-check.js` 实测详情播放按钮：首帧 `op=0/scale=1.035`，150ms `op=.914/scale=1.005`，500ms `op=1/scale=none`；关闭 150ms `op=.115`，500ms 隐藏且详情回 1。
  - 剧集 `.ep` 点击同样首帧 `op=0/scale=1.035`、150ms `.914`，确认点击剧集入口已走动画。

## 2026-12-06 当前 TV 磁贴完全对齐 Music
- 用户要求：TV 所有磁贴像 Music 一样，鼠标放上 / 焦点要有白色边框，并放大磁贴内的图片；先去研究 Music 逻辑再改。
- 先读 Music `public/style.css`：`.card` 过渡 `transform .2s ease,box-shadow .2s ease`；`.card .art img` `transition:transform .4s ease`；`.card.focus` `scale(1.045)` + `0 0 0 4px #fff,0 24px 60px rgba(0,0,0,.6)`；`.card.focus .art img` `scale(1.04)`。
- `public/appletv.css`：
  - `.card` 过渡改为 `transform .2s ease,box-shadow .2s ease`；`.card .art img` 增加 `transition:transform .4s ease`。
  - `.card:hover:not(.f)` 增加 `0 0 0 4px #fff` 白环 + `0 24px 60px` 投影，`z-index:6`；`.card:hover:not(.f) .art img{transform:scale(1.04)}`。
  - `.card.f` 从 `scale(1.08)` 改为 `scale(1.045)`，投影改 `0 24px 60px`，`z-index:6`；`.card.f .art img{transform:scale(1.04)}`。
  - 移除 hover/focus 海报 `brightness`，与 Music 的纯缩放+白环一致。
- `public/appletv.html`：`appletv.css?v=15`（JS 仍 v14）。
- `test-script/atv-card-hover-check.py`：断言改为 hover/focus 均 `matrix(1.045`、白环、`z=6`、图片 `matrix(1.04`、移开全部复位；等待 0.55s 让 0.4s 图片过渡走完。
- 自测：
  - `atv-card-hover-check.py` PASS：hover 白环 + 1.045 + 内图 1.04，移开复位，焦点同值；追加泰坦尼克号海报用例，同样白环 + 内图 1.04。
  - `atv-edge-check.js` 10/10 通过。
- 证据：`test-script/shots/atv-card-hover.png`、`atv-card-hover-focus.png`、`atv-card-hover-poster.png`。
## 2026-12-06 当前 右侧末端焦点不再拖动整页
- 用户要求：修复选择最右边元素时整个屏幕往左的 bug，从倒数第四个开始。
- 根因：`paint()` 对货架/搜索卡调用 `scrollIntoView({inline:"center"})`。焦点接近行尾时，当前 `.row` 已经到最大横向滚动，浏览器为了继续居中会把外层 `#app` / `#scroll` 的 `scrollLeft` 一起改掉，顶栏和整页随左移。
- `public/appletv.js`：
  - 删除货架、搜索结果、剧集列表的 `scrollIntoView`。
  - 新增 `pinOuterX()`：每次焦点绘制前把 `#app`、`#scroll` 的 `scrollLeft` 归零。
  - 新增 `centerInScroller(el, horizontalScroller, verticalScroller)`：横向只滚当前 `.row`，纵向只滚 `#scroll`（货架/搜索）或 `#dWrap`（剧集），都按容器最大滚动量 clamp。
- `public/appletv.html`：`appletv.js?v=15`（CSS 仍 v15）。
- `test-script/atv-edge-check.js`：新增「倒数第 4 张起只滚货架不拖整页」用例，加载 `rail:1:n-4` 后连按两次 →，断言 `#app.scrollLeft=0`、`#scroll.scrollLeft=0`、`.row.scrollLeft>0`、焦点卡右边缘仍在视口内；并截 `atv-rail-right-no-page-shift.png`。
- 自测：
  - `atv-edge-check.js` 11/11 通过；实测 `appX:0, scrollX:0, rowX:3407/3407, cardRight:1639 < vw:1920`。
  - `atv-search-transition-check.py` PASS（98 卡）。
  - `atv-transition-check.py` PASS。
  - `atv-check.js` 23/26，仍是已知 3 项真实片源播放失败，与本次滚动修复无关。
- 证据：`test-script/shots/atv-rail-right-no-page-shift.png`。
## 2026-12-06 当前 播放器「信息」行取自真实片源
- 用户要求：信息行不要写死 4K / 杜比视界 / 25fps，按真实片源显示，例如 720p 24 帧。
- 原实现：`PS_BASE` 的 `info.val` 固定为 `"4K · 杜比视界 · 25fps"`。
- `public/appletv.js`：
  - `P.media` 保存 `{width,height,fps,range}`；`openPlayer()` 每次重置，`stopVideo()` 使 fps 采样失效。
  - 新增 `resolutionLabel()`、`fpsLabel()`、`streamInfoText()`、`paintStreamInfo()`、`setStreamInfo()`。
  - HLS `MANIFEST_PARSED` / `LEVEL_SWITCHED` / `LEVEL_LOADED` 读 `hls.levels[]` 的 `width/height/frameRate` 和 `attrs["VIDEO-RANGE"]`；杜比视界/HDR10/HLG 只在真实 codec/range 命中时显示。
  - `loadedmetadata` / `resize` 用 `video.videoWidth/videoHeight` 校正实际解码分辨率；清单没有 FRAME-RATE 时用 `getVideoPlaybackQuality()` 的 presentedFrames / currentTime 实测帧率，失败再回退 rVFC 的 presentedFrames / mediaTime。
  - 帧率吸附到 23.976/24/25/29.97/30/48/50/59.94/60/120，避免 60fps 测成 61fps。
  - `PS_BASE` 的信息行改成 getter，信息层打开时由 `paintStreamInfo()` 实时刷新，不重建 DOM。
- `public/appletv.html`：`appletv.js?v=16`。
- `test-script/atv-stream-info-check.py`：新增真实片源信息回归，播放 Apple BipBop 720p60 媒体清单，断言信息行 `720p · 60fps`、`video.videoWidth=1280 / height=720`、不含写死的 `4K` / `25fps`。
- 自测：`atv-stream-info-check.py` PASS `720p · 60fps (video 1280x720)`；`node --check public/appletv.js` 通过。
- 证据：`test-script/shots/atv-stream-info-real.png`。
## 2026-12-06 当前 播放界面移动鼠标唤出控制栏
- 用户要求：在播放界面移动鼠标，要显示下面控制栏。
- 现场：`showCtl()` 只被键盘/按钮/播放事件调用，`#player` 没有鼠标移动监听；控制栏 3.2s 自动隐藏后，鼠标移动不会唤回。
- `public/appletv.js`：
  - `#player` 新增 `mousemove` 监听；播放中鼠标移动调用 `showCtl()`，80ms 节流，持续移动不断重置自动隐藏计时。
  - `#psheet` 或 `#pOpt` 打开时不抢层，避免控制栏盖到信息层。
  - `openPlayer()` 重置 `lastMoveAt`，避免重开播放器后的第一次移动被节流吞掉。
- `public/appletv.html`：`appletv.js?v=17`。
- `test-script/atv-player-mousemove-check.py`：播放 Apple BipBop 720p60，等 3.6s 控制栏自动隐藏，再派发 `mouseMoved(960,540)`；断言 `#pBottom.hide` 移除、`opacity≈0.999`，并截 `atv-player-controls-mousemove.png`。
- 自测：`PASS player controls on mousemove: hidden -> shown`；`node --check public/appletv.js` 通过。

## 2026-12-06 当前 播放器返回键移到右上角
- 用户要求：返回键改到右边，用主页的胶囊返回键样式。
- `public/appletv.html`：`.p-top` 调整为先标题、后返回；返回键 SVG 换成主页/详情同款 U 形回转箭头，保留 `data-p="back"`。
- `public/appletv.css`：
  - `.p-top` 改为 `align-items:flex-start`，左 padding `3.4vw`、右 padding `47dp`、上 padding `26dp`。
  - 返回键从 2.5vw 圆钮改为 `44×30dp` 玻璃胶囊（1920 下 88×60、圆角 30px），`rgba(255,255,255,.11)` + 1px 内描边 + `blur(22px) saturate(180%)`。
  - hover/focus 白底黑箭头 `scale(1.05)`，active `scale(.96)`；`.meta` 长标题省略号。
- `public/appletv.html`：`appletv.css?v=16`。
- `test-script/atv-player-back-check.py`：播放 Apple BipBop 720p60，断言返回键 `x=1738,y=52,w=88,h=60,right=1826,radius=30px`、两个 SVG path、opacity 1，并点击验证关闭播放器。
- 自测：`PASS player back capsule`、`PASS player back click closes player`；`node --check public/appletv.js` 通过。
- 证据：`test-script/shots/atv-player-back-right.png`。

## 2026-12-06 当前 修复搜索进入播放页右上角无返回键
- 用户要求：从搜索页进入播放页面，右上角没有返回键，需要修复。
- 复现：音乐页点搜索 tab → 搜「李荣浩」→ 点第一首进播放页；播放页 `#backBtn` class 为空、opacity 0、aria-hidden true，右上角空白。
- 根因：`syncBackBtn()` 的 `inlineSearch = state.mode === "search" || !!searchActive`；`searchActive` 在进入播放页后仍保留为 true，导致 `show` 永远为 false，独立返回胶囊被搜索态压掉。搜索态顶部 `#tab-home` 虽然换成返回图标，但播放页已经盖住顶栏。
- `public/app.js`：`inlineSearch` 改为只在搜索内容仍真正铺在主页时成立：`state.mode === "search" || (searchActive && state.mode === "grid")`。进播放页/详情后恢复右上角 `#backBtn`。
- 保留既有行为：播放页 3s 空闲时返回键仍跟控制栏一起收起；鼠标移动由 `playerHover()` 唤回。
- `public/index.html`：`app.js?v=101`。
- `test-script/music-search-player-back-check.py`：真实搜索「李荣浩」→ 点第一行进播放页，断言 `#backBtn` class 含 `on`、opacity 1、aria-hidden false，并点击返回关闭播放页。
- 自测：`PASS search -> player back capsule visible`、`PASS back click closes player`；`search-transition-check.py` PASS；`node --check public/app.js` 通过。
- 证据：`test-script/shots/music-search-player-back.png`。

## 2026-12-06 当前 修复 Aerial 屏保鼠标移动不退出
- 用户反馈：Aerial 休眠播放壁纸时，鼠标不能移动退出休眠。
- 根因：`public/home.html` 的 `document mousemove` 只处理磁贴/面板悬停，没有判断 `saverOpen`；屏保层铺满后鼠标移动事件被忽略，只有键盘 `keydown` 才能 `closeSaver()`。
- `public/home.html`：在 `document mousemove` 最前面加 `if (saverOpen)`：`closeSaver()` + `noteActivity()` + `saverDismissAt = performance.now()` + `return`。用 return 消费唤醒这一下，避免同一帧又把指针吸到磁贴上。
- 键盘唤醒逻辑不变；屏保 3s/2min 计时、aerial/photos 壁纸切换不变。
- `test-script/saver-mouse-wake-check.py`：打开发屏保，断言 `#saver.open` / display block，再派发 `mouseMoved(960,540)`，断言 class 移除 / display none。
- 自测：`PASS saver mouse wake`。
- 证据：`test-script/shots/saver-mouse-wake-before.png`、`saver-mouse-wake-after.png`。

## 2026-12-06 当前 修复网易云音源播放失败
- 用户反馈：搜索「李荣浩」点《恋人》进播放页，封面/歌词正常，底部 toast「音源获取失败」，进度停在 0:00。
- 复现：CDP 监听 Network，点击搜索结果后 `/json/preview?id=2600493765` 返回 `net::ERR_ABORTED`，`loadAudio()` 直接进 catch；绕过 preview 后 `/audio` 又一直 `networkState=LOADING / readyState=0`。
- 根因一：搜索结果 30 行封面仍在 `/img` 下载，播放页收层把第一个 preview fetch 打断；根因二：`/audio` 先 `await r.arrayBuffer()` 拉完整首 8~15MB 才回写，媒体元素拿不到首包。
- `public/app.js`：抽出 `getPreview(id)`；preview 首次失败隔 140ms 重试一次，两次都失败才 toast；新增 `previewSeq`，快速切歌时旧请求不覆盖新歌。
- `server.js`：`/audio` 改为 `Readable.fromWeb(r.body).pipe(res)` 流式透传，保留 Range / Content-Range / Content-Length；上游 20s 超时 504、非 2xx 502；连接关闭销毁上游流。
- `test-script/netease-audio-check.py`：真实搜索 + 受信任鼠标点第一行，断言 `audio.currentSrc` 走 `/audio`、`paused=false`、`currentTime>1`、`duration>60`、无媒体错误、无「音源获取失败」。
- 自测：`netease-audio-check.py` 6 项 PASS（`currentTime≈3.7s`、`duration≈275.9s`、`readyState=4`）；拖动到 120s 后 4s 播到 123.8s；`music-search-player-back-check.py` PASS；`node --check server.js` / `public/app.js` 通过。
- 证据：`test-script/shots/netease-audio-playing.png`。

## 2026-12-06 当前 修复第一次进 Music 掉帧
- 用户反馈：第一次从 Aerial 桌面进入 Apple Music 掉帧。
- 复现：CDP 清缓存后首次 `openMusic()`，父页面 rAF 4s：`p95=16.7–16.8ms`、`max=100–116.7ms`、`>33ms=3–4` 帧；`longtask` 105–121ms，归属 same-origin iframe `/music?embed=1`。
- 定位：`renderShelves()` 对 5 排 78 张卡全部同步 `applyTint()`，每张把 800–1080px 封面 `drawImage` 到 12×12 canvas 再 `getImageData`；CPU profile 首次进入后 `getImageData` 占主线程大头。`.wash` 又引用同一张原图做模糊底。
- `public/app.js`：
  - `applyTint()` 改为只在 `paintFocus()` 对当前焦点 `.card` 执行，按 `src` 缓存，封面加载完再取色，一次只算一张。
  - `proxy(u,w)` 支持 `/img?w=`；卡片封面 `480`、歌曲行 `128`、`.wash` `96`；前两排 `fetchpriority=high`，其余 `low`。
- `server.js`：`proxyImage(u,res,width)` 按 CDN 规则缩图：网易云 `param=NyN`，Apple mzstatic `NxNbb.jpg`；`/img` 读取 `w` 参数。
- `public/index.html`：`app.js?v=102`。
- 新增 `test-script/music-first-entry-perf.py`：3 轮清缓存首进，断言 p95≤20ms、max≤60ms、无 longtask、≥70 张图解码、焦点 tint 已取色；截图 `test-script/shots/music-first-entry-perf.png`。
- 自测：3 轮 `p95=16.7–16.8ms`、`max=16.8/33.3/33.3ms`、`longtask=0`、78 张图 77–78 张解码；`music-search-player-back-check.py` PASS；`netease-audio-check.py` 6 项 PASS；`node --check public/app.js` / `server.js` 通过。
- 回归说明：`boot-animation-check.py` 仍是旧的 0.8s/1.8s 启动屏预期，与当前 §6.27 的 360ms 首次 hold 不一致，本次未改该脚本；本次未触碰启动屏时序。
- 云端：`git push github feature/music-home-boot` 失败（`Recv failure: Connection was reset`），当前仅本地提交，未推送成功。

## 2026-12-06 当前 修复搜索结果点击第 N 行播第 1 首
- 用户反馈：搜索「李荣浩」后点第 3 行「老街」，仍然播放第 1 行「恋人」。
- 复现：`/index.html` 搜索「李荣浩」30 行；点击第 3 行后 `#p-name` 仍是「恋人」，`#p-artist` 李荣浩。
- 根因：搜索结果 `.stack` 里每个 `.trow` 的 `data-row` 都是货架序号 `sj+1`，不是 `rows` 焦点行；点击处理把 `data-row` 直接当 `state.row`，`paintFocus()` 落回 `rows[1]` 第一行，col 再被夹成 0。
- `public/app.js`：新增 `gridRowIndex(el)`，`.stack` 内 `.trow` 按元素在 `rows` 中反查真实行号；`document click` 与 `gridHoverAt()` 共用，stack 行 `col=0`。普通 `.card` 仍用 `data-row`。
- 新增 `test-script/music-search-row-click.py`：真实搜索「李荣浩」，受信任鼠标依次点第 1/2/3 行，断言播放页名分别为「恋人」「慢冷 (Live)」「老街」，`/audio?id=`，`currentTime>0.5s`。
- 自测：3 行全部 PASS；主页普通卡片点击仍打开详情；`node --check public/app.js` 通过。
- 证据：`test-script/shots/music-search-third-row.png`。

## 2026-12-06 当前 修复播放页封面空白 + 播放列表上层背景丢失
- 用户反馈：播放页《恋人》左侧 402×402 封面全黑；从搜索结果打开「播放列表」，卡片浮在主页上、没有列表背景，主页「推荐歌单」「新歌速递」透出。
- 复现：搜索「李荣浩」点第 3 行《老街》，`#p-art img` 的 `src` 已正确但 `naturalWidth=0`、`complete=true`；返回后开播放列表，`#pl class="on level1"`、30 张 `.pl-card`，`.pl-bg` 有时 `none`，`#pl` 背景 `rgba(0,0,0,0)`。
- 根因一：上一轮缩图后 `<img src>` 是 `/img?u=...&w=480`；`trackFromEl()` 等仍 `replace("/img?u=","")`，把 `&w=480` 当原始封面 URL 的一部分，播放页/队列取到坏地址。
- 根因二：播放页大图在 `#player` 隐藏时挂载，Chrome 偶尔中止成 `complete=true/naturalWidth=0`；播放列表 `.pl-bg` 在隐藏层直接写 CSS background，未取到图时整层透明。
- 根因三：`server.js` `/img` 先回 200 再读上游 body，大图超时/断流会得到「200 + 空 body」并被浏览器缓存 24h。
- `public/app.js`：卡片/行 `<img>` 增加 `data-art`；新增 `artFromImg()` 统一取原始 art，旧 DOM 回退到第一个 `&`；播放页封面/背景改 `w=1024&v=2`；新增 `ensurePlayerArt()` 只对 `complete && naturalWidth===0` 重挂；新增 `setPLBackdrop()` 用 `new Image()` 预加载再挂 `.pl-bg`；`.pl-card` 封面 `w=480`。
- `public/style.css`：`#pl` 增加 `background:#0c0c0e`，播放列表始终是不透明上层，不再透出主页。
- `server.js`：`/img` 先 `await arrayBuffer()` 再 `writeHead(200)`，补 `content-length`；上游异常只回占位图。
- 新增 `test-script/music-cover-plist-check.py`：真实搜索点第 3 行，断言 `#p-art img naturalWidth>0`；返回开播放列表，断言 30 张卡、首卡 480px、`.pl-bg` 已加载、`#pl` 非透明。
- 自测：`music-cover-plist-check.py` PASS（老街 1024px；播放列表 30 cards · bg loaded）；`music-search-row-click.py` 3 行 PASS；`netease-audio-check.py` 6 项 PASS；`node --check public/app.js` / `server.js` 通过。
- 证据：`test-script/shots/music-player-cover-fixed.png`、`test-script/shots/music-plist-fixed.png`。
- 云端：`github` 推送此前一直 `Recv failure: Connection was reset`，本次只做本地提交，不能声称已上云。

## 2026-12-06 当前 修复音源播放失败
- 用户反馈：点歌偶发「音源播放失败」，刷新后再点又能播。
- 复现：`netease-audio-check.py` 冷启动首轮出现 `paused=true`、`currentTime=0`、`readyState=0`、`networkState=3`、`error.code=4`、toast「音源播放失败」；第二轮同曲恢复。
- 根因一：`/json/preview` 和 `/audio` 各调一次 `nmAudio(id)`，第二次网易云偶发限流/风控，拿不到或拿到过期直链，`/audio` 502/空响应，媒体元素报格式不支持。
- 根因二：`loadAudio()` 的 `audio.play().catch()` 不校验 `seq`；快速切歌时上一首的 play Promise 以 `AbortError` 拒绝，把失败 toast 盖到新歌上。
- `server.js`：`nmAudio` 增加 2 分钟成功缓存 + `nmAudioPending` 合并并发；`/audio` 上游非 2xx 时清缓存、重新取一次直链再重试，仍失败才 502。
- `public/app.js`：`play().catch` 先判断 `seq !== previewSeq`，旧歌忽略；`AbortError` 忽略；当前曲 `NotSupportedError` 自动重取一次（`_audioRetry`），`playing` 后清标记，第二次失败才 toast。
- `test-script/netease-audio-check.py`：新增「无『音源播放失败』」断言。
- 自测：7 项 PASS（`/audio?id=`、`paused=false`、`currentTime≈4.2s`、`duration≈275.9s`、`readyState=4`、无媒体错误、无「音源播放失败」）；`node --check public/app.js` / `server.js` 通过。
- 证据：`test-script/shots/netease-audio-playing.png`。
- 云端：仍只做本地提交，GitHub 连接未恢复。

## 2026-12-06 当前 修复点《不将就》时第一行同时播放
- 用户反馈：搜索「李荣浩」点第 4 行《不将就》，《恋人》也同时响。
- 定位：真实应用只有 1 个 `<audio id="au">`；先播《恋人》再点《不将就》，`currentSrc` 从 `2600493765` 切到 `31654343`，DOM 仍只有 1 个 audio，应用没有双播放。
- 根因：CDP 9333 的无头测试 Edge 用独立 profile 常驻，`music-search-row-click.py` 跑完没停页面音频；后台 `index.html` 一直放 `/audio?id=133998`（《老街》，248s），从系统扬声器混进 AM-TV。该浏览器不可见，听感就是“两首歌一起播”。
- 处理：结束 9333 遗留 Edge 进程树（PID 15844）；`public/app.js` 的 `loadAudio()` 在切歌取源前显式 `audio.pause()`。
- 测试加固：`e2e_cdp.py` 新增 `mute_audio()`/`stop_audio()`；四个音乐回归脚本导航后静音、`finally` 必停；`music-search-row-click.py` 扩到第 4 行并断言 `audio` 只有 1 个；无头启动统一加 `--mute-audio`。
- 自测：第 1/2/3/4 行 PASS「恋人」「慢冷 (Live)」「老街」「不将就」；`netease-audio-check.py` 7 项 PASS；`music-cover-plist-check.py`、`music-search-player-back-check.py` PASS；测试页最终 `paused=true / muted=true`。
- 证据：`test-script/shots/music-search-fourth-row.png`。
- 云端：仍只做本地提交，GitHub 连接未恢复。

## 2026-12-06 当前 修复 Apple TV 播放器点主画面空白不返回
- 用户反馈：音效列表打开时，点左侧主画面红框区域不返回，面板一直挡着。
- 定位：`#pOpt` / `#psheet` 只有键盘 `pressBack` 能收，鼠标点击 `#player` 空白没有监听；`#pScrim` 即使 `.on` 也是 `pointer-events:none`，点击落到视频层后无人处理。
- `public/appletv.js`：新增 `dismissPlayerLayer(e)` 并监听 `#player` 的 click；先收 `#pOpt` 音效列表，再收 `#psheet` 信息层；`#pOpt / #psheet / #pTop / #pBottom / #pCtl / #pbar` 自身不触发。
- `public/appletv.html`：`appletv.js?v=17` 升到 `v=18`，避免 WebView2 缓存旧脚本。
- 新增 `test-script/appletv-layer-click-check.py`：`ATV.play` 打开播放器 → 点音效 → 受信任鼠标点 `(300,300)` 两次，断言第一次收 `pOpt` 保留 `psheet`、第二次收 `psheet` 保留播放器。
- 自测：2 项 PASS；`node --check public/appletv.js` 通过。
- 证据：`test-script/shots/appletv-layer-open.png`、`test-script/shots/appletv-layer-closed.png`。
- 云端：仍只做本地提交，GitHub 连接未恢复。

## 2026-12-06 当前 播放列表 Cover Flow 拖动
- 需求：播放页/主页进入播放列表后，按住任意位置左右拖动，做成 iPod Cover Flow；向左拖时右边的歌滑到中间。
- 实现：`#pl .pl-view` 加 perspective，`.pl-row` preserve-3d；按每张卡到中心的距离实时算 rotateY/translateZ/scale/opacity/z-index。
- 拖动：pointerdown 拾取 ScrollEngine 当前位置，pointermove 直接 `jumpTo(start+dx)`；松手按最近卡吸附，超过 0.55px/ms 的甩动多走一张。
- 点击：`.pl-row` pointer-events:none、`.pl-card` auto，3D 侧卡仍可命中；拖动超过 5px 后吞掉补发的 click，不误播。
- 版本：`app.js?v=107`、`style.css?v=78`；焦点卡封面 `fetchpriority=high`，避免中间卡空白。
- 自测：`music-coverflow-check.py` PASS（播放页入口、主页入口、空白处起拖、吸附、不误播、点击仍播放）；`music-plist-from-player-check.py`、`music-cover-plist-check.py`  PASS；`node --check public/app.js` 通过。
- 证据：`test-script/shots/music-coverflow-player.png`、`music-coverflow-home.png`。
- 云端：仍只做本地提交，GitHub 推送未成功。

## 2026-12-06 当前 修复播放页点播放列表不全屏
- 用户反馈：播放页点列表，列表没有整页盖住播放器，和歌词/背景混在一起。
- 根因：`#pl{z-index:20}` 低于 `#player{z-index:30}`（全屏歌词 36）；`openPL()` 虽然置 `.on.level1`，图层仍在播放器后面，`elementFromPoint(960,540)` 命中播放页而不是 `#pl`。
- 修复：`public/style.css` 的 `#pl` z-index 改为 40，高于播放器 30/36 和 `#queue` 35，低于 `#backBtn` 90/95；`style.css?v=76`。
- 新增 `test-script/music-plist-from-player-check.py`：搜索《不将就》→ 播放页点 `#tab-plist`，断言 `#pl.on.level1`、z=40、不透明背景、30 张卡片、命中 #pl。
- 自测：PASS；`python -m py_compile` 通过。
- 证据：`test-script/shots/music-plist-from-player-fixed.png`。
- 云端：仍只做本地提交，GitHub 连接未恢复。

## 2026-12-06 当前 播放页待播清单 Cover Flow
- 用户反馈：播放页的列表（右上角清单键打开的 `#queue`）还是平面小卡，要像主页播放列表一样 Cover Flow。
- 定位：`#pl` 已经 Cover Flow，但播放页唯一可见清单入口是 `#p-queue` → `openQueue()`，它使用独立的 `#queue`/`.qcard`，没有 3D 和拖动。
- 实现：`#queue` 加不透明背景和父级 perspective，`.qrow` preserve-3d；待播卡片改为与 `#pl` 一致的 480/96（`Q_PITCH=576`）；按卡片到视口中心距离实时算 rotateY/translateZ/scale/opacity/z-index。
- 拖动：`#queue` 任意位置 pointerdown，pointermove 直接 `queueScroller().jumpTo()`；首尾橡皮筋，松手吸附，>0.55px/ms 多走一张；拖动超过 5px 后 QF.suppressClick 吞掉 click，不误换歌。
- 关键修正：perspective 不能放在被 ScrollEngine 平移的 `.qrow` 上，否则消失点随整排移动，左侧卡会被压成细条；改放到父级 `#queue`。
- 版本：`app.js?v=108`、`style.css?v=79`。
- 自测：`music-queue-coverflow-check.py` PASS（空白/卡片起拖、吸附、不误播、Esc 回播放页、点击仍换歌）；`music-coverflow-check.py` PASS；`node --check` 通过。
- 证据：`test-script/shots/music-queue-coverflow-blank.png`、`music-queue-coverflow-card.png`。
- 云端：仍只做本地提交，GitHub 推送未成功。

## 2026-12-06 当前 播放页返回歌单的封面交接动画
- 需求：从歌单点歌进入播放页后，点右上角返回，要看到回到原歌单的动画。
- 定位：`#pl` z-index 40 高于播放器 30，`closePlayer()` 把 `#pl` 瞬间 `panelIn` 到上层，原有播放器退场动画整层被遮住；详情页返回也没有封面归位。
- 实现：`closePlayer()` 对 `from=plist/detail` 先走 `beginPlayerReturn()`；`#pl/#detail` 以 z29 在播放器下方淡入，播放器 z45 淡出；播放页当前封面复制为 fixed `.return-cover`，从 `#p-art` 飞回 `#pl-row .pl-card.focus .a` 或 `#detail .cover`，560ms 后清理并恢复层级。
- 细节：`#pl` 复用旧 30 张卡，不调用 `showQueuePL()` 重建，防止返回目标卡黑底；`#player.returning #p-art` 隐藏原封面，避免中途两张封面；`playAt()` 记录 `playEntry`，`openPlayerOnly()` 清空。
- 版本：`app.js?v=109`、`style.css?v=80`。
- 自测：`music-playlist-return-check.py` PASS；`music-detail-return-check.py` PASS；`music-coverflow-check.py`、`music-queue-coverflow-check.py`、`music-plist-from-player-check.py` 回归 PASS；`node --check public/app.js` 通过。
- 证据：`test-script/shots/music-playlist-return-mid.png`、`music-playlist-return-end.png`、`music-detail-return-mid.png`、`music-detail-return-end.png`。
- 云端：仍只做本地提交，GitHub 推送未成功。

## 2026-12-06 当前 播放页返回歌单改为标准 push-pop
- 用户反馈：不要封面飞来飞去，点击返回后正常过渡回列表即可。
- 调整：删除 `.return-cover` 封面克隆、缩放和 `#p-art` 隐藏；`#pl/#detail` 仍在 z29 位于播放器下方，播放器执行 `playerBackOut` 向右 2.6% 淡出，源层执行 `plBackIn` 从左侧 -2.6% 推入，380ms 后清理。
- 保留：`#pl` 复用旧卡片、Cover Flow、当前歌曲焦点；`#detail` 曲目焦点；返回键动画期间隐藏、结束后恢复；`prefers-reduced-motion` 直接切换。
- 版本：`app.js?v=110`、`style.css?v=81`。
- 自测：`music-playlist-return-check.py` PASS；`music-detail-return-check.py` PASS；`node --check public/app.js` 通过。
- 证据：`test-script/shots/music-playlist-return-mid.png`、`music-playlist-return-end.png`、`music-detail-return-mid.png`、`music-detail-return-end.png`。
- 云端：仍只做本地提交，GitHub 推送未成功。

## 2026-12-06 当前 main 合并、云电脑推送与桌面安装包
- Git：本地 feature/music-home-boot 提交 `d9e2cb1`，以 thin bundle 传到云电脑；云电脑拉取 origin/main 后 fast-forward 到 `d9e2cb1` 并推送成功，远端 main 已确认 `d9e2cb16851424660e91e0176cfe8aefa7794ae5`。
- 范围：main 从 `2292a05` 前进 142 个提交，206 个文件变更（含本次音乐返回 push-pop、Cover Flow、安装脚本与文档）。
- 本地 main 同步为 `d9e2cb1`；工作分支仍为 feature/music-home-boot。
- 打包：执行 `tools/build-installer.ps1`，payload 2981 文件/118.6 MB，产物 `build/AM-TV-Setup.exe` 50.3 MB；复制到桌面 `C:\Users\24368\Desktop\Aerial TV 安装包.exe`。
- 验证：桌面安装包静默安装到临时目录退出码 0，安装后 `public/index.html` 为 `app.js?v=110`、`style.css?v=81`；安装器未签名（NotSigned），首次运行可能触发 SmartScreen。
- 云端：本次已成功推送，不同于此前凭据失败状态。

## 2026-12-06 当前 主页天气真实定位
- 新增 `public/weather.js`：页面加载后自动刷新 `#weatherText`，不新增按钮、弹层、toast，不改焦点/鼠标/键盘逻辑。
- 新增 `GET /json/weather`：有坐标走 Open-Meteo + BigDataCloud 反向地理编码；无坐标走 ipwho.is 出口 IP 城市级定位；服务端缓存 10 分钟。
- 定位权限已授权时用浏览器坐标；未授权不弹权限框，直接用 IP 城市级；前端 localStorage 缓存 30 分钟。
- 自测：IP 路径返回“武汉 16.1℃”；上海坐标返回“上海 22℃”；无头 Edge 页面 IP 显示“武汉 16℃”，授权坐标后显示“上海 22℃”，`#weather` 仍为 2 个子节点，无页面异常。
- 证据：`test-script/shots/weather-home.png`；脚本 `test-script/weather-check.py`。
- 实机：安装版 `C:\Users\24368\AppData\Local\Programs\AM-TV` 已同步 `server.js`、`home.html`、`weather.js` 并重启；WebView2 CDP 9222 读取 `#weatherText = 武汉 16℃`，`#weather` 仍 2 个子节点，`weather.js` 已加载。截图 `test-script/shots/weather-live.png`。

## 2026-12-06 当前 鼠标不在磁贴时隐藏“点击打开”
- 仅改 `public/home.html` 鼠标逻辑：新增 `setHeroHint()`，页面初始化隐藏 `#hSub`；`mousemove` 只有目标在 `.tile` 且 `pointerIdle()` 时才显示“点击打开”，移到空白/面板或 `mouseleave` 时隐藏。
- 用 `visibility` 保留 `#hSub` 原占位，不新增 CSS、不改 DOM 结构、不加动画；Top Shelf 的标题/图标和焦点逻辑不变。
- 实机 WebView2（CDP 9222）：初始 `hidden` 且空文本；鼠标移到 Apple Music 磁贴显示“点击打开”；移到背景恢复 `hidden`；无页面异常。
- 证据：`test-script/shots/hero-hint-off.png`、`hero-hint-on.png`、`hero-hint-off2.png`；回归脚本 `test-script/hero-hint-mouse-check.py`。

## 2026-12-06 当前 鼠标不在磁贴隐藏整个 Top Shelf
- 在上一版只隐藏“点击打开”的基础上扩大范围：鼠标不在磁贴时整块 `#hero`（图标、标题、提示）统一隐藏，不再只隐藏 `#hSub`。
- 仅改鼠标逻辑：新增 `heroPointerOn`，`paintHero()` 尊重该状态（键盘焦点不会把整块强行显示）；`setHeroVisible()` 只切 `visibility`，无 CSS、无 DOM 结构、无动画改动。
- 实机 WebView2（CDP 9222）：初始 `#hero` 和 `#hSub` 均 hidden；移到 Apple Music 磁贴后整块 visible 且显示“点击打开”；移回背景整块 hidden；无异常。
- 证据：`test-script/shots/hero-hint-off.png`、`hero-hint-on.png`、`hero-hint-off2.png`；回归 `test-script/hero-hint-mouse-check.py`。

## 2026-12-06 当前 手机外观页壁纸长按删除
- `public/phone-looks.html`：壁纸缩略图支持 520ms 长按，自己的上传图弹底部操作表「删除壁纸/取消」；内置 Aerial 1/2/默认航拍提示不能删。
- 保留左上角 ✕，点击也打开同一操作表；删除继续走 `POST /r/<token>/api/wall/delete`，删当前壁纸后回落默认航拍。
- 长按用 pointerdown/pointermove/pointercancel，移动 >9px 取消；长按后抑制一次 click；禁用图片系统长按菜单与文本选择。
- 遮罩用 pointerdown 关闭，避免长按松手合成 click 把操作表立刻关掉；移除原生 confirm。
- 测试（无头 Edge 9342，390×844，触摸模拟，隔离 8792 服务）：✕ 开操作表、取消关；长按 1.4s 操作表保持；删除后 walls 7→6、当前壁纸回落 /wall.png；内置图长按只提示。
- 安装版 8787 的 `public/phone-looks.html` 已同步，触摸模拟长按「我的壁纸 1」操作表保持，取消可关，未删除用户壁纸。
- 证据：`test-script/shots/phone-wall-longpress.png`、`phone-wall-deleted.png`；回归 `test-script/phone-wall-delete-check.py`；契约 `module_shell_contract.md`。

## 2026-12-06 当前 主屏去掉 Top Shelf 弹出 + 顶部对齐
- `public/home.html`：`#hero` 改为 `display:none`；删除鼠标 hover / mouseleave / 初始化对 Top Shelf 的显示调用，鼠标移到磁贴不再弹大图标、标题和“点击打开”。
- 键盘焦点逻辑保留，磁贴仍可正常切换和打开；隐藏的 `#hero` 不再参与界面显示。
- `#clock` 改为 `top:30u; padding:0`，与 `#status` 的 `top:30u` 对齐；再设 `align-items:flex-start`，让时钟、天气、右上状态图标一起顶部对齐。1920×1080 实测 clock/time/weather/status 顶部都是 60px。
- 测试：无头 Edge 1920×1080，`#hero display:none`；鼠标移到磁贴后仍 none；截图 `test-script/shots/home-topbar-clean.png`；脚本 `test-script/home-topbar-check.py`。
- 安装版 `public/home.html` 已同步。

## 2026-12-06 当前 手机壁纸全部可删，至少保留一张
- `public/phone-looks.html`：所有壁纸缩略图都显示 ✕，长按任意一张（含内置 Aerial 1~4、默认航拍）都弹「删除壁纸 / 取消」；删除自己的上传图仍是物理删，内置图改为写隐藏清单。
- `server.js`：新增 `data/hidden-walls.json` 隐藏清单；`wallCatalog()` 过滤隐藏项；`POST /r/<token>/api/wall/delete` 支持内置图，只剩 1 张时返回 400「至少保留一张壁纸」。
- 手机页 `openWallSheet()`、`deleteWall()` 双重拦截最后一张：长按/✕ 都只 toast，不弹操作表；删除当前壁纸后自动接上剩下第一张，始终保留 1 张。
- 实测（无头 Edge 9342，390×844，触摸模拟，隔离 8792）：5 张内置壁纸连续长按删除到 1 张，操作表松手保持；最后一张长按/✕ 只 toast；直接 API 删最后一张返回 400。截图 `test-script/shots/phone-all-longpress.png`、`phone-all-one-left.png`；脚本 `test-script/phone-wall-all-delete-check.py`。
- 安装版 `server.js`、`public/phone-looks.html` 已同步；8787 服务已重启（PID 20212），页面 5 张内置壁纸均有删除按钮，长按操作表可开可取消，未删除用户壁纸。

## 2026-12-06 18:18 本地安装包
- 基于当前 `feature/phone-wallpaper-delete` 4cfc19d 运行 `tools/build-installer.ps1`：`build/AM-TV-Setup.exe` 50.3 MB，payload 2983 文件 / 118.6 MB。
- 桌面副本更新为 `C:\Users\24368\Desktop\Aerial TV 安装包.exe`，与 build 产物哈希一致。
- 静默安装到临时目录验证退出码 0；安装后 `server.js`、`public/phone-looks.html` 与源码哈希一致。
- 未把 `build/` 产物提交 Git；安装器仍未签名，首次运行可能触发 SmartScreen。

## 2026-12-22 修 bug：切歌后背景配色停在上一首 / 黑屏（release v2026.12.06 基线）
- 现象：放到下一首时新封面还没加载出来，播放页背景动画已在动但配色仍是上一首，图标加载失败时更一直停在上一首/发黑。
- 原因：`setPlayerUI()` 把 1024 代理 URL 传给 `followAura()`，要等 1024 大图 onload 才写 `--a1~--a3`；加载期间变量仍是旧歌；且 `applyTint()` 以 480 代理 URL 写 `paletteCache`，与 1024 key 对不上，命中不了。
- 修法（`public/app.js`，仅改取色逻辑，未动任何 CSS/动画/交互）：`followAura(art)` 改传原始封面 URL、缓存统一按原始 URL 记；① 同封面在页面上已有解码缩略图（`img[data-art]`）时立即同步取色；② 未命中先切中性占位色（不再残留上一首，也不发黑），同时用 128 缩略图取色、失败退回 1024；③ 旧请求用 `auraSrc` 校验丢弃。`applyTint()` 写入 `paletteCache[artFromImg(imgEl)]`。`index.html` `app.js?v=110 → 111`。
- 实测（Edge CDP 9338，屏蔽 `*w=1024*` + 限速模拟封面加载慢）：A 歌配色 → 切 B 歌时 `#p-art img` 为 `true/0`（大图未到）但 `--a1~--a3` 在 200ms 内已切成 B 封面色，不再等于 A；无 JS 异常。C 歌恢复正常 1024 加载同样正确换色。

## 2026-12-22 修 bug：资料库歌曲/专辑封面加载不出来
- 现象：资料库「专辑」网格 165 张、歌曲/最近喜欢 170 行封面大量一直转不出来（9 秒后仅 51～57 张加载完成，100+ 卡在 pending，`/img` 请求 p95≈7.1s、max≈8.6s）。
- 原因：`renderLibContent()` 渲染三处封面时 `proxy(it.art)` / `proxy(artOf(a))` 漏传宽度参数，`/img` 不带 `w` 就去拉网易云原始大图（单张 ~240KB，170 张并发 ≈40MB），代理 8s 超时大量失败/挂起；主页卡片与播放列表原本都带 `w=480/128`，只有资料库漏了。
- 修法（`public/app.js` 仅给资料库三处 `proxy()` 补宽度，不改样式/动画/交互）：列表行（歌单/歌曲/最近喜欢）`w=128`（显示 52px）；专辑/艺人网格 `w=480`（与主页卡片一致）。`index.html` `app.js?v=111 → 112`。
- 实测（Edge CDP 9338）：资料库专辑网格 165/165 加载完成、歌曲列表 170/170 加载完成，pending 0；`/img` 请求 p95 7110ms → 2613ms、max 8612ms → 3127ms。

## 2026-12-22 删除首页「新歌速递」「每日推荐」
- 需求：删除这两个首页货架功能，不改任何动画样式、交互逻辑。
- 改动：`server.js` `buildNmHome()` 去掉 `/personalized/newsong`、`/recommend/songs` 请求及 `fresh`/`daily` 货架，保留 `rec`/`top`/`mine`；服务端可用门槛 3 → 2 排且必须含 `rec`。`public/app.js` `fetchHomeOnce()` 门槛同步 3 → 2；账号页登录提示去掉「每日推荐」；`index.html` `app.js?v=112 → 113`。未改 CSS/动画/交互。
- 文档：同步 `module_music_contract.md` §3.1/§5 与版本记录、`README.md` 登录态说明。

## 2026-12-22 删除首页「官方榜单/官方歌单」
- 需求：删除官方歌单货架，不改任何动画样式、交互逻辑。
- 改动：`server.js` `buildNmHome()` 去掉 `/toplist/detail` 请求及 `top`（官方榜单）货架，保留 `rec`/`mine`；可用性门槛改为含 `rec` 即可。`public/app.js` `fetchHomeOnce()` 同步校验含 `rec`；`index.html` `app.js?v=113 → 114`。未改 CSS/动画/交互。
- 文档：同步 `module_music_contract.md` §3.1/§5 与版本记录。

## 2026-12-22 新增朋友账号模式；删除「我的歌单」功能
- 需求：扫码登录二维码下方选择自己账号/朋友账号；朋友账号隔离原有歌曲数据/资料库/歌单，首次为空；默认在朋友账号创建 `musicapi` 歌单，喜欢=加歌+点红心，取消=删歌+取消红心，后续资料库从该歌单取数；模式持久化并可在账号面板手动切换，自己/朋友本地缓存完全隔离；保留推荐歌单，删除我的歌单功能。
- 实现：`server.js` 移除首页 `mine` 货架与 `/user/playlist` 拉取；新增 `.nm-mode` 持久化 `{mode,friendUid,friendPid}` 与 `nmFriendEnsure/nmFriendSongs`；`/json/nm/state` 带 `mode`；新增 `/json/nm/mode`；`/json/nm/qr/check` 支持 `mode` 并在登录成功后立即创建/复用 `musicapi`；`/json/nm/like` 朋友模式同时操作歌单与红心（失败回滚）；`/json/nm/library`、`/json/nm/liked` 朋友模式只读 `musicapi`（收藏/艺人/原歌单为空）；退出重置 self。
- 前端：`public/app.js` 门禁与账号弹窗二维码下加自己/朋友账号选项，账号面板已登录可切换模式；喜欢缓存键隔离 `am_likes_self`/`am_likes_friend`；`public/index.html`、`public/style.css` 仅加模式控件；`app.js?v=114 → 115`。
- 自测：模拟上游后端 20/20 PASS；无头 Edge 浏览器端到端 11/11 PASS。未改原有动画/交互。
- 文档：同步 `module_music_contract.md` §3.1/§3.2/§5 与版本记录、`README.md` 登录态说明。

## 2026-12-22 修 bug：朋友模式资料库「专辑」识别不出来
- 现象：朋友账号点喜欢后，资料库「歌曲」有歌，但默认「专辑」分类为空（`/json/nm/library` 朋友分支 `albums: []`）。
- 修法（`server.js` 仅朋友分支）：`nmLibrary()` 从 `musicapi` 歌单的 `fr.cards` 取每首歌 `attributes.albumId`，去重归纳为 `albums`，`albumNote:"来自喜欢的歌"`；仍不读取朋友原有收藏专辑/艺人。未改任何 CSS/动画/交互。
- 实测（新电脑正式服务 8787，朋友账号 1 首喜欢「嗜好」）：`/json/nm/library` 返回 `albums:[{id:"al:81762080",name:"嗜好",sub:"颜人中",...}], albumNote:"来自喜欢的歌"`；`/json/album?id=al:81762080` 返回专辑名「嗜好」、2 首曲目。

## 2026-12-22 删除资料库「最近喜欢」功能
- 需求：删除最近喜欢功能，保留原有样式，不改动画样式和交互逻辑。
- 实现：`public/app.js` 仅移除 `LIB.cats` 的 recent 分类及 `RECENT_N` / `recent` 特判；资料库保留「专辑 / 歌曲」两栏；`public/index.html` 更新 `app.js?v=115 → 116`。未改 `style.css`。
- 自测（无头 Edge，本机 8787 真实登录态）：`cats=["专辑","歌曲"]`；专辑网格 166 行、歌曲列表 171 行；滚轮 700 后 transform 均 `0 → -700`。

## 2026-12-22 播放列表滑动停稳前禁止点击播放（防误触）
- 需求：滑动播放列表的时候必须停下来之后才能点击播放，防止误点击。
- 实现：`public/app.js` 新增 `plMoving()`；点击卡片 / Enter 播放前检查 `PL.drag` 和 `plScroller().moving()`，未停稳直接忽略。拖动真正超过 5px 才停弹簧并重设拖动基点；滑动途中点一下（未拖动）不打断弹簧收敛，该次 click 吞掉，320ms 防抖。`public/index.html` `app.js?v=116 → 117`。不改 CSS、动画参数与视觉样式。
- 自测（无头 Edge 1920×1080，真实登录态，播放列表 35 张）：拖动 300px 松手后 360ms 点击中心卡被拦截（`plOn:true`，歌名不变）；等待停稳后点击正常播放并关闭列表（`plOn:false`）；键盘 → 后 80ms Enter 被拦截，停稳后 Enter 正常播放。

## 2026-12-22 播放列表停稳后等待 300ms 才能点击播放
- 需求：停下来后等待 300ms 才能点击播放。
- 实现：`public/app.js` `PL_REST_MS = 300`，`kickPLFlow` 在弹簧停稳帧记录 `PL.restAt`，`plMoving()` 判断停稳不足 300ms 时拦截卡片点击和 Enter 播放；`public/index.html` `app.js?v=117 → 118`。不改 CSS/动画/样式。
- 自测（无头 Edge 1920×1080，真实登录态，35 张卡片）：拖动 300px 松手，停稳 ~100ms 点击中间卡被拦截；停稳 ~400ms 点击正常播放。ArrowRight 后同样验证：~100ms Enter 被拦截、~400ms Enter 正常播放。

## 2026-12-22 停稳冷却时间改为 500ms
- 需求：改成 500ms。
- 改动：`public/app.js` `PL_REST_MS` 300 → 500；`public/index.html` `app.js?v=118 → 119`。未改 CSS/动画/样式。
- 自测（无头 Edge）：停稳约 300ms 时点击/Enter 被拦截，停稳超过 500ms 后点击/Enter 正常播放，通过。

## 2026-12-22 播放列表点击非居中卡片先居中再播放
- 需求：拖动/点击时避免误触直接进播放页；非居中状态的歌点击后先居中，再点一下才进播放页。
- 实现：`public/app.js` 卡片点击在 `plMoving()` 守卫之后，若 `+plcard.dataset.i !== PL.j` 则只更新 `PL.j` 并 `paintPL()` 吸附居中，不播放；居中后再点击才 `playAt`。点击已居中卡片保持直接播放。`public/index.html` `app.js?v=119 → 120`。不改 CSS/动画/样式。
- 自测（无头 Edge，真实登录态，35 张卡片）：点居中卡正常播放；返回列表点右侧非居中卡只居中（列表保持打开、歌名不变、焦点变 1 且稳定）；再点居中卡正常播放并切歌。500ms 停稳冷却、滑动防误点与 Enter 回归通过。

## 2026-12-22 修复点击侧边卡/红框区域未居中直接播放
- 现象：点击红色框选中的侧边歌曲，没有先居中而直接播放。
- 排查：v120 已按卡片 `dataset.i !== PL.j` 居中；真实点击复测左右卡片图片/标题/副标题均只居中不播放。推测用户浏览器当时仍运行旧版 v119 脚本（桌面 home.html 用常驻 iframe 加载 /music?embed=1，未刷新/未重开窗口时 iframe 不会重新加载脚本）。
- 加固：`public/app.js` 新增 `plCenteredIndex()` 用 `ScrollEngine.pos()` 计算实际居中卡；`plCardNearPoint(x,y)` 将卡片周围红框空白点击映射到最近卡片；非居中或空白点击只居中不播放，只有点到实际居中卡才播放。`public/index.html` `app.js?v=120 → 121`。不改 CSS/动画/样式。
- 自测（无头 Edge，真实登录态）：焦点 2 时点左侧卡片上方空白 -> 焦点 1、列表保持；点右侧卡片上方空白 -> 焦点 2、列表保持；点居中卡上方空白 -> 不播放；点实际居中卡 -> 正常播放。提示用户需彻底关闭旧窗口重开桌面快捷方式（或 Ctrl+R）加载新脚本。

## 2026-12-22 停稳冷却改 100ms；主页改版为流动歌曲墙（iPhone Duo 封面流）
- 需求：把之前的 500ms 删了改成 100ms；按上传视频里 iPhone Duo 下半屏的流动歌曲，删除主页歌单，所有歌曲大融合成流动歌曲墙，点击直接播放。
- 实现（`public/app.js`）：`PL_REST_MS` 500 → 100。新增 `renderFlow()` 三行 300px 圆角封面（每行 24 首，行距/卡距 16px，负偏移错位），每行两段相同内容做 `-50% → 0` 无缝向右匀速循环（31 / 28.5 / 30 px/s，与视频约 0.1 张/秒一致）；首屏主段 72 张 eager，左侧屏幕外镜像段 900ms 后复用缓存补上。卡片默认只有封面，悬停/聚焦放大 1.06 + 白环 + 歌名歌手从底部渐显；点击/Enter 直接 `playAt(FLOW.items, idx)` 播这首（队列=全部 72 首融合歌曲）。底部新增玻璃迷你播放条 `#flowNow`（当前歌曲封面/歌名/歌手/播放状态，点按进播放页）。`buildRows / gridHoverAt / click / activateFocused / gridWheelStep / keepVisible / paint / closeSearch / switchTab / fetchHomeOnce / 调试入口` 全部适配流动卡片。
- 实现（`server.js`）：`buildNmHome()` 改为流动歌曲池：`/personalized` 取 8 个推荐歌单（失败用热歌榜），并行 `/playlist/detail` 各取前 12 首，轮询交错合并、按歌曲 id 去重，上限 72 首；不足 24 首用 `/personalized/newsong`、`/top/song` 补足；返回 `shelves: []` + `flow.items`，可用门槛改为 `flow.items.length >= 8`。不再下发任何歌单卡片。
- 实现（`public/style.css` / `public/index.html`）：新增 `.flow-wall / .flow-row / .flow-seg / .flow-card / .flow-info`、`@keyframes flowDriftRight`、`#flowNow` 玻璃胶囊（`backdrop-filter: blur(28px) saturate(180%)`）与 `prefers-reduced-motion` 停止流动；`style.css?v=82 → 83`、`app.js?v=121 → 122`。原有货架/播放页/播放列表样式与动画未动。
- 自测（无头 Edge 1920×1080，临时端口 8899，旧电脑 API 3001，真实登录态）：`/json/home` → `shelves=0, flowItems=72, failed=0`；首页 3 行 144 个 `.flow-card`、主段 72 张全部加载；动画 `244.6s / 266.1s / 252.8s`，1.5s 实际右移 ~47px；悬停「如果呢」白环+歌名浮层显示；真实鼠标点击后进入播放页、`#p-name=如果呢`、音频 `paused=false`；返回首页后 `#flowNow` 显示「如果呢 / 郑润泽」；切资料库再回首页歌曲墙/迷你条正常；`PL_REST_MS=100` 确认。

## 2026-12-22 修复悬停歌曲封面时主页边缘一圈阴影
- 现象：鼠标放在任意歌曲封面上，主页上下左右边缘（截图红框）出现暗色阴影带。
- 原因：流动歌曲墙的 .flow-wall::after 四边黑色渐变遮罩；悬停行 .flow-row:hover{z-index:10} 浮到遮罩上方后，未悬停行仍被压暗，边缘形成阴影断层。
- 修复（public/style.css）：删除 .flow-wall::after 及 reduced-motion 中对应引用；保留所有卡片悬停缩放、白环、投影和流动动画。
- 影响：仅去掉墙面四边暗角遮罩，不改动画、交互、布局和颜色。

## 2026-12-22 流动歌曲墙中间行改为向左移动
- 需求：三行里中间那行改成往左流动。
- 实现：renderFlow() 给 flow-r1 加 flow-rev 并交换该行的 primary/ghost DOM 顺序（primary 在左起步、ghost 在右补位）；style.css 新增 .flow-row.flow-rev{animation-name:flowDriftLeft} 和 0 → -50% 关键帧。第一、三行继续向右。
- 自测：node --check public/app.js 通过；其余布局、动画速度、悬停/点击逻辑不变。

## 2026-12-22 资料库删除专辑功能
- 需求：资料库 → 专辑支持删除专辑，沿用现有样式/动画。
- 服务端：server.js 新增 nmUnlikeIds()、nmRemoveAlbum() 与 /json/nm/album/remove；friend 模式取消该专辑歌曲红心后从 musicapi 移除，self 模式已收藏专辑走 /album/sub?t=0，否则取消该专辑喜欢歌曲红心；成功后清 cache。
- 前端：专辑卡悬停/聚焦出现右上角玻璃 ✕ 按钮；点击、右键长按 600ms、键盘 Delete 弹确认框「从资料库删除这张专辑？」→「删除专辑」；确认后调用接口并从本地资料库移除、toast 提示、再 loadLibrary(true) 对账；底部提示专辑内容区为「Delete 删除专辑 · Esc 返回上一级」。
- 自测：node --check 通过；真实账号 song 215382（专辑 21774）→ 资料库 1 专辑/1 喜欢 → /json/nm/album/remove?id=21774 返回 {ok:true,action:"friend",count:1} → 资料库 0 专辑/0 喜欢、musicapi 0 首；真实 Edge 窗口验证悬停按钮、确认框、删除后 0 项、toast、资料库保持打开；测试数据已清理，资料库恢复为空。

## 2026-12-22 三行封面移动速度减半
- 需求：三行封面的移动速度都改成原来的一半。
- 实现：public/app.js 的 renderFlow() 中 speeds 由 [31, 28.5, 30] px/s 改为 [15.5, 14.25, 15] px/s，动画时长翻倍；其余样式、方向、布局和交互不变。
- 自测：node --check public/app.js 通过。

## 2026-12-22 回退到 4855ddc；资料库去掉专辑，只留歌曲栏并改为大封面网格
- 需求：回退到 4855ddc 版本；删除资料库里的专辑功能，只保留歌曲栏；歌曲展示要像之前专辑内容一样使用大封面。
- 基线：`git reset --hard 4855ddc`（撤销 74f5bc0 专辑删除、d502744 资料库流动墙）；首页保持 4855ddc 的流动歌曲墙（速度减半、中间行向左）。
- 前端（`public/app.js`）：`LIB.cats` 仅保留「歌曲」；删除 `openAlbumConfirm` / `deleteAlbumFromLibrary` / `ALBUM_DELETING` 及 `.ldel`、Delete 键、右键长按专辑等删除逻辑，`CARD_CONFIRM` 恢复为只处理主页磁贴；歌曲项补 `name/sub/art/id` 字段，`libIsList()` 返回 false，改用原专辑栏同款 `.lgrid/.lcard` 5 列大封面网格；点击/Enter 从所选歌曲开始播喜欢队列；`libHoverAt`、FSM `music.lib.content`、底部提示同步改为歌曲大封面网格语义。
- 样式（`public/style.css`）：删除 `.ldel` 删除按钮样式及 `.lcard .a` 的 `position:relative`，其余 `.lgrid/.lcard` 大封面、白环、缩放与 `libIn` 动画保持不变。
- 服务端（`server.js`）：同步移除 74f5bc0 新增的 `nmUnlikeIds()`、`nmRemoveAlbum()` 与 `/json/nm/album/remove` 路由；`/json/nm/library` 数据链路不变。重启 8787 服务后该路由返回 404。
- 资源版本（`public/index.html`）：`style.css?v=83 → 84`、`app.js?v=122 → 123`。
- 自测（无头 Edge 1920×1080，真实账号 4 首喜欢）：左侧只有「歌曲」，`#l-note` 为「4 项」，右侧为 `.lgrid` 5 列、4 张约 250×301 的大封面卡且封面全部加载；悬停第 2 张出现白环焦点；点击《红色高跟鞋》进入播放页且 `audio.paused=false`；Esc 返回资料库仍聚焦原卡；右键长按无删除确认框；`/json/nm/album/remove?id=1` 返回 404；`node --check public/app.js` 与 `server.js` 均通过。
- 证据：`C:\Users\EDY\AppData\Local\Temp\lib-grid-4songs.png`、`lib-grid-hover.png`。

- 2026-12-22（主页等封面全部就绪再进入；首页数据 + /img 两级封面缓存）
  - 需求：主页歌曲封面加载好之后才进入，不要一进场看到空黑封面；增加缓存，下次直接读缓存（主页歌曲封面、首页数据）。
  - 前端等待门（public/app.js）：新增 waitCoverReady()/waitFlowCovers()/notifyHomeReady()；paintHome() 等 .flow-seg-primary img 全部 load + decode 后再隐藏 #loading 并发 am-ready；flowCardHTML() primary 封面统一 fetchpriority="high"；primeCoverImg() 跳过 .flow-mode，primeFlowImg() 不重挂 src；waitCoverReady() error 重挂一次、排队图 5s 兜底；boot() 把 restoreLast()/syncFlowNow() 延后到 homeCoverReady 之后，避免播放页大图/歌词打断在途封面。
  - 首页缓存（public/app.js）：HOME_CACHE_KEY="am_home_cache_v1"、HOME_CACHE_TTL=7 天、flow.items.length>=8 才可用；fetchHomeOnce() 成功后写入；loadHomeStable() cache-first，命中即 paintHome(cached) 并后台最多 2 次刷新写缓存（不重绘当前墙），无缓存仍走原重试与后台补拉。
  - 封面服务端缓存（server.js /img）：内存 LRU 240 张 / 32MB + data/img-cache 磁盘缓存（上限 1200、超限清到 800，单图 8MB）；同 key 并发用 imgInflight 合并；只缓存完整读取成功的图；响应 cache-control public, max-age=2592000, immutable 与调试头 x-img-cache: net|mem|disk。
  - 外壳配合（public/home.html）：新增 musicReady/appReadyWait/appReadyTimer；首次或未收到 am-ready 时保持启动屏，就绪后才 appHostShow + musicBootFinish；15s 兜底；等待中 backHome() 清理等待与定时器且不误置 musicReady；已就绪驻留 iframe 重进走快速路径。public/index.html app.js?v=123 → 124。
  - 契约：module_music_contract.md §2/§3.1/§5/§6.43/§7、module_shell_contract.md §3.5/§7 同步更新。
  - 自测（无头 Edge 1920×1080，临时服务 8797）：全新 profile 冷启动 ready ms=655/primOk=72，镜像段稍后 72/72；热缓存 ready ms=461/primOk=72，镜像段稍后 72/72；加载中回桌面再进 ms=264/vis=true/primOk=72；已就绪再进 ms=32；临时服务 8799 重启后 /img 命中 x-img-cache=disk（200/22633 字节 JPEG）；node --check public/app.js server.js 通过。
  - 风险/边界：等待门只等首屏可见 primary 段，屏幕外镜像段继续 900ms 后复用缓存；12s 内层与 15s 外壳兜底；清站点数据或换 profile 后首次回源。

- 2026-12-22（首页流动歌曲墙三行统一向右，速度不变）
  - 需求：在云端仓库修改，首页三行封面都往右边走，保持现在的速度，完成后提交到云端。
  - 代码（public/app.js）：renderFlow() 移除中间行 rev/flow-rev 分支，三行统一 ghost + primary 段序、-50% → 0 向右流动；speeds [15.5, 14.25, 15] px/s、shifts [12, -96, -48]、时长公式和封面加载逻辑均不改。
  - 样式（public/style.css）：删除 .flow-row.flow-rev 与 @keyframes flowDriftLeft，三行共用 flowDriftRight；其余悬停、缩放、白环、投影与 prefers-reduced-motion 规则不变。
  - 资源版本（public/index.html）：style.css?v=84 → 85、app.js?v=124 → 125。
  - 契约：module_music_contract.md §3.1/§6.42/§6.44/§7 同步更新。
  - 自测：node --check public/app.js 通过；无头 Chromium 1920×1080 实测三行 animation-name 均为 flowDriftRight、无 flow-rev 节点，animation-duration 为 489.3s / 532.2s / 505.6s（对应 15.5 / 14.25 / 15 px/s），0.9s 内三行 left 位移 +13.95 / +12.83 / +13.50px 均为向右。

- 2026-12-23（缓存秒进后后台平滑更新主页流动墙）
  - 需求：先用上次缓存秒进，进入后在后台把当前主页平滑更新成最新内容。
  - 代码（public/app.js）：loadHomeStable() 命中缓存后 paintHome(cached) + refreshHomeLive()；fetchHomeOnce() 成功即写回 am_home_cache_v1；waitHomeEntered() 等 homeCoverReady 后再等两帧 rAF + 360ms；homeFlowSig() 比较歌曲 id 与封面，一致仅更新 DATA；preloadFlowCovers() 预载新封面（最多 5s）；applyHomeLive() 旧墙加 flow-refresh-out 淡出 220ms 后 renderFlow(newFlow) 并加 flow-refresh-in；保留 state.row/col 并 paint()，搜索中/非 flow-mode 放弃 DOM 替换；prefers-reduced-motion 直接替换。
  - 样式（public/style.css）：新增 .flow-wall.flow-refresh-out（panelOut .22s ease-page-out）与 .flow-wall.flow-refresh-in（panelIn --dur-page ease-page），prefers-reduced-motion 禁用；三行流动方向/速度不变。
  - 资源版本（public/index.html）：style.css?v=85 → 86、app.js?v=125 → 126。
  - 契约：module_music_contract.md §3.1/§6.43/§6.45/§7 同步更新。
  - 自测：云端 Playwright + mock HTTP 三场景全过（缓存秒进后约 1.55s 旧墙淡出、约 2.1s 换新且 12/12 封面就绪、flowDriftRight 不变、缓存写回；同数据不重绘；内联搜索不被覆盖）；node --check public/app.js 通过。

- 2026-12-23（账号弹窗移除回首页刷新；切换账号模式自动刷新）
  - 需求：删除账号弹窗里的「回首页刷新」，只要换模式就自动刷新。
  - 代码（public/app.js）：renderAccount() 已登录态移除 #nm-home 按钮，只保留 退出登录；默认焦点改为当前模式（focusAccountMode(ACC.mode)），openAccount() 初始 ACC.i=0；删除不再使用的 accountBtnIndex()；currentNodeId("music.account") 返回真实 "a"+ACC.i；switchAccountMode() 已登录切换成功后 clear localStorage am_home_cache_v1，保留除 view 外的 query（兼容 embed=1），450ms 后 location.replace("/music"+qs) 自动刷新；未登录切换不刷新。
  - 资源版本（public/index.html）：app.js?v=126 → 127（style.css?v=86 不变）。
  - 契约：module_music_contract.md §3.2/§6.46/§7 同步更新。
  - 自测：云端 Playwright + mock HTTP 全过——登录态弹窗 3 按钮无「回首页刷新」、默认焦点当前模式、←→ 焦点正常、键盘 Enter 切朋友与点击切自己均自动刷新到 /music?embed=1（去掉 view）、弹窗不重开、am_home_cache_v1 清除、无运行时错误；node --check public/app.js 通过。

- 2026-12-23（顶部搜索图标点击一次展开、再点一次收起）
  - 需求：点击一次搜索出现搜索框，再点一次搜索框缩回去。
  - 代码（public/app.js）：switchTab(2) 在搜索框已展开（state.mode === "search"）时调用 closeSearch() 收起；closeSearch() 收起时 blur #q，未提交搜索且主页流动墙仍在时只复位 tab/焦点并 paint()，不重绘主页；有搜索结果时仍 renderHomeContent({animate:true,dir:-1}) 返回主页。
  - 资源版本（public/index.html）：app.js?v=127 → 128（style.css?v=86 不变）。
  - 契约：module_music_contract.md §6.47/§7 同步更新。
  - 自测：云端 Playwright + mock HTTP 9/9 通过——首次点击展开并聚焦、第二次点击 180ms 后隐藏且焦点回搜索图标、主页 .flow-wall 节点未重绘、第三次可再展开、Esc 仍走轻量收起、搜索结果后展开再收起回主页、无运行时错误；node --check public/app.js 通过。

- 2026-12-23（删除音乐 App 内不重要提示）
  - 需求：删除所有不重要的提示。
  - 代码（public/index.html）：删除 #hint、#s-hint/.sp-hint、两处 .pl-hint、账号 .afoot、待播 .qfoot；门禁 gnote 只留「用网易云音乐 App 扫码」；style.css?v=86 → 87、app.js?v=128 → 129。
  - 代码（public/app.js）：删除 syncHint() 及 paint/openPL/paintQuit 调用、spPaint 提示更新、账号扫码多余说明；toast() 只保留真错误（红框居中 2500ms）及 正在载入/登录成功/已退出 状态提示（右下 900ms），播放/暂停/喜欢/搜索词/歌词/切换模式/清单/磁贴等常规提示不再显示。
  - 代码（public/style.css）：删除 #hint、.sp-hint、.pl-hint、.qfoot、.afoot 样式。
  - 契约：module_music_contract.md §6.48/§7 同步更新。
  - 自测：云端 Playwright + mock HTTP 7/7 通过——提示节点全为 0、门禁说明精简、搜索与喜欢常规 toast 静默、音源 500 时错误 toast 仍正常显示、无运行时 JS 错误；node --check public/app.js 通过。
