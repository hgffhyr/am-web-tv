# module_packaging_contract.md

## 1. 模块名称、所属分支、负责对话

- 模块名称：packaging（Windows 安装包构建）
- 所属分支：`feature/apple-tv`
- 负责对话：本对话（测试/交付）

## 2. 职责范围

负责目录/文件：

- `tools/build-installer.ps1`：构建脚本（可写）
- `build/setup.cs`：单文件安装器源码（可写）
- `build/pack/`、`build/payload.zip`、`build/AM-TV-Setup.exe`：构建产物（可写，不提交）
- `build/install-test/`：本机验证目录（可写，不提交）

只读不可修改：

- 业务模块 `public/`、`server.js`、`netease/`、`data/` 及其他模块契约
- `module_*.contract` 中不属于本模块的契约
- `main` 分支

## 3. 对外暴露

### `tools/build-installer.ps1`

无参数构建（默认项目根为脚本上级目录，输出到 `build/`）：

```powershell
.\tools\build-installer.ps1
```

产物：

- `build/payload.zip`：运行文件打包
- `build/AM-TV-Setup.exe`：单文件安装器

### `build/AM-TV-Setup.exe`

| 参数 | 含义 |
| --- | --- |
| 无参数 | 安装到 `%LOCALAPPDATA%\Programs\AM-TV`，创建桌面快捷方式并启动 |
| `/silent` | 无完成弹窗安装 |
| `/dir=<path>` | 指定安装目录 |
| `/nolaunch` | 安装后不启动 |
| `/noshortcut` | 不创建桌面快捷方式 |

退出码：`0` 成功，`1` 失败。

## 4. 全局变量

- 不新增业务全局变量。
- 构建时使用环境变量 `LOCALAPPDATA`（安装器默认目录）、`ProgramFiles`（WebView2 检测未实现，仅依赖系统运行时）。

## 5. 依赖清单

- `module_shell_contract.md`：`AM-TV.exe` 启动器入口、桌面壳与本地服务约定。
- `module_appletv_contract.md`：Apple TV 页面资源随 `public/` 分发。
- `module_music_contract.md`：音乐页面资源随 `public/` 分发。
- .NET Framework 4.0 `csc.exe`：`C:\Windows\Microsoft.NET\Framework64\v4.0.30319\csc.exe`
- 项目根运行文件：`AM-TV.exe`、`node.exe`、`server.js`、`appletv-source.js`、`appletv-adscan.js`、WebView2 DLL、`app.ico`、`build/splash.png`。

## 6. 修改范围

会写入：

- `build/pack/`、`build/payload.zip`、`build/AM-TV-Setup.exe`
- 安装目标目录（默认 `%LOCALAPPDATA%\Programs\AM-TV`）
- 默认创建桌面 `Aerial TV.lnk`

风险点 / 边界条件：

- 不包含 `.nm-cookie`、`data/phone-token`、`data/now-playing.json`，新机器需重新登录网易云。
- 不内置 WebView2 固定运行时；目标系统需已有 WebView2 Runtime（Windows 11 通常自带）。
- 安装器未签名，首次运行可能触发 SmartScreen。
- 目标目录中正在运行的 `AM-TV.exe` 可能阻止覆盖，安装前应退出应用。
- 构建产物体积较大，不纳入 Git 提交。

## 7. 版本记录

| 时间 | 修改内容 |
| --- | --- |
| 2026-12-06 当前 | 打包清单移除已删除的 `video.js`：`build-installer.ps1` 根文件列表与 `pack-setup.ps1` 拷贝项同步删掉，避免以后重打安装包再带入影视模块；本次未执行打包 |
| 2026-12-05 21:26 | 新建安装包构建模块：`tools/build-installer.ps1` + `build/setup.cs`，单文件 SFX，支持静默/自定义目录/跳过启动/跳过快捷方式 |
| 2026-12-06 18:18 | 基于 `feature/phone-wallpaper-delete` 4cfc19d 重打 `build/AM-TV-Setup.exe`：2983 文件 / 118.6 MB payload / 50.3 MB 单文件；桌面副本 `Aerial TV 安装包.exe`；静默安装到临时目录退出码 0，`server.js` 与 `public/phone-looks.html` 校验一致 |
| 2026-12-06 当前 | 重打 `build/AM-TV-Setup.exe`（2981 文件/118.6 MB payload，50.3 MB 单文件）；桌面副本 `Aerial TV 安装包.exe`；基于 main `d9e2cb1`，安装后 `app.js?v=110` / `style.css?v=81`；静默安装验证退出码 0，安装器未签名 |
