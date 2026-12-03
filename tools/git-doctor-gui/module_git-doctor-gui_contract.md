# module_git-doctor-gui_contract.md

> 本文件是本模块唯一的对外约定来源。跨模块引用一律以本文件为准。

## 1. 模块基本信息

| 项 | 内容 |
| --- | --- |
| 模块名称 | Git Doctor GUI（本地 Git 连接修复工具 · 图形界面版） |
| 模块目录 | `tools/git-doctor-gui/`（依赖引擎目录 `tools/git-doctor/`） |
| 所属分支 | `feature/git-doctor-gui` |
| 基线分支 | `main`（仓库当前不存在 `add3`，见第 6 节风险说明） |
| 负责对话 | 本项目「TV for windows」窗口 —— Git 连接修复任务 |
| 运行形态 | Windows 桌面 GUI，双击启动，无控制台窗口 |

## 2. 职责范围

**负责（可写）**

```
tools/git-doctor-gui/git-doctor-gui.ps1        界面与异步调度
tools/git-doctor-gui/Git Doctor.vbs            无窗口启动器
tools/git-doctor-gui/module_git-doctor-gui_contract.md
tools/git-doctor/git-doctor.ps1                诊断修复引擎
tools/git-doctor/README.md                     引擎说明
```

**只读（禁止修改）**

```
public/**            TV 应用前端资源
tools/launcher.cs    启动器源码
tools/github-tunnel/ GitHub 通道，按其自有契约 module_github-tunnel_contract.md 只读引用
tools/*.ps1          音量、WLAN、窗口控制等既有脚本
package.json 等根级配置
```

本模块与 TV 播放器业务完全解耦：不读写 `public/`、不改动 `package.json`、不注册全局快捷键、不修改系统 PATH。

## 3. 对外暴露

### 3.1 用户入口

| 入口 | 说明 |
| --- | --- |
| `Git Doctor.vbs` | 双击启动，隐藏控制台，拉起 GUI |
| `git-doctor-gui.ps1` | 可直接以 `powershell -STA -File` 运行 |

### 3.2 GUI 启动参数

| 参数 | 类型 | 默认 | 说明 |
| --- | --- | --- | --- |
| `-Repo` | string | 上次选择 / 自动探测 | 预填仓库路径 |
| `-SelfTest` | switch | 关 | 只建窗体不进入消息循环，输出窗体尺寸后退出，用于自动化校验 |
| `-AutoAction` | `diag` / `fix` / 空 | 空 | 窗体显示后自动执行一次诊断或修复，用于无值守回归 |

### 3.3 内部调用引擎（`tools/git-doctor/git-doctor.ps1`）

调用方式：独立 runspace 中 `& $scriptPath @params`（哈希表传参，禁止数组 splatting，否则 `-Repo` 的值会被错绑到 `-Mode`）。

| 传入参数 | 说明 |
| --- | --- |
| `-Repo <path>` | 目标仓库 |
| `-Fix` | 执行修复（switch） |
| `-SetProxy <url\|off>` | 设置或清除代理 |
| `-Clean` | 撤销工具改动 |
| `-Json` | 结构化输出（GUI 不使用） |

引擎退出码：`0` 正常；`2` 找不到 git / 路径非法；`3` 代理地址非法。GUI 不依赖退出码，以日志末段是否出现 `[FAIL]` / `验证失败` 判定结果。

### 3.4 引擎对外函数（供其它模块按需调用）

| 函数 | 入参 | 返回 |
| --- | --- | --- |
| `Get-GitExe` | 无 | `string` git.exe 绝对路径，找不到返回 `$null` |
| `Get-ProxyDiagnosis` | `-WorkDir <path>` | `object[]`，字段 `Source/Detail/Value/Target/Latency/Alive/Fixable` |
| `Get-NetworkDiagnosis` | 无 | `object`，字段 `SystemDns/DohDns/DnsPoisoned/Candidates/GoodIps/BestIp/Ssh443` |
| `Get-LinkProbe` | `-Timeout <int>`、`-Direct`、`-WorkDir <path>` | `object`，字段 `Mode/Ok/ExitCode/Ms/AuthOnly/Message` |
| `Apply-Proxy` | `-WorkDir`、`-ProxyUrl`、`-UseGlobal` | `bool` |
| `Apply-HostsFix` | `-Net <object>` | `bool`，需 UAC |
| `Apply-SshFix` | `-WorkDir`、`-RemoteUrl` | `object`，字段 `AuthOk/PublicKey/Created/RemoteUrl/SshOutput` |

### 3.5 GitHub 通道联动（依赖 `tools/github-tunnel/`）

按钮「开启 GitHub 通道」按以下顺序执行，任一环节失败即在日志给出原因并停止，不吞异常：

1. `Start-Process <exe> -WindowStyle Hidden` 拉起 `GitHubTunnel.exe`（路径：同目录 `../github-tunnel/GitHubTunnel.exe`，桌面部署时为 `github-tunnel\GitHubTunnel.exe`）；
2. 轮询 `http://127.0.0.1:7899/_status`，最多 25 次 × 250ms，等到 `ok=true`；
3. 直接写仓库 `http.proxy` / `https.proxy` 为 `http://127.0.0.1:7899`（`Set-RepoProxy`，不走引擎，避免再跑一遍 25 秒诊断）；
4. 触发一次诊断做连通性验证。

再次点击（按钮变为「关闭 GitHub 通道 :7899」）执行：`Stop-Tunnel` 结束进程 → 清除仓库代理配置。

| 函数 | 入参 | 返回 |
| --- | --- | --- |
| `Find-GitExe` | 无 | `string`，按 PATH / `%USERPROFILE%\Tools` / Program Files 顺序查找 |
| `Set-RepoProxy` | `-Repo`、`-ProxyUrl`（空串表示清除） | `bool` |
| `Start-Tunnel` | `-ExePath` | `bool` |
| `Stop-Tunnel` | 无 | `bool` |

## 4. 全局变量

本模块**不定义也不读写**项目级全局变量。仅使用进程内脚本作用域变量：

| 变量 | 权限 | 含义 |
| --- | --- | --- |
| `$script:DoctorPath` | 可写 | 解析到的引擎脚本路径 |
| `$script:Busy` | 可写 | 是否有任务在跑 |
| `$script:Sync` / `$script:Ps` / `$script:Handle` | 可写 | 异步 runspace 与消息队列 |
| `$script:Started` / `$script:LastAction` | 可写 | 计时与当前动作名 |

宿主环境变量只读使用：`%LOCALAPPDATA%`、`%USERPROFILE%`、`%SystemRoot%`。

## 5. 依赖清单

| 依赖 | 版本 / 形态 | 用途 | 是否必须 |
| --- | --- | --- | --- |
| PowerShell | 5.1 及以上 | 运行宿主 | 是 |
| .NET `System.Windows.Forms` / `System.Drawing` | 系统自带 | 界面渲染 | 是 |
| `git-doctor.ps1` | 本仓库 `tools/git-doctor/` v1.0 | 全部诊断修复逻辑 | 是 |
| git.exe | Git for Windows / MinGit | 执行 git 命令 | 是 |
| `curl.exe` | Windows 10 1803+ 自带 | GitHub 证书校验 | 否，缺失时跳过证书校验 |
| OpenSSH `ssh` / `ssh-keygen` | Windows 可选功能 | SSH 443 通道 | 否，仅 Ssh 模式需要 |
| `GitHubTunnel.exe` | 本仓库 `tools/github-tunnel/`，契约 v1.0 | 「开启 GitHub 通道」按钮 | 否，缺失时按钮报错并提示路径 |

无第三方模块、无 npm 包、无 Python 依赖。

## 6. 修改范围与风险

**写入位置**

| 路径 | 写入时机 | 说明 |
| --- | --- | --- |
| `%LOCALAPPDATA%\GitDoctor\gui.json` | 每次执行任务 | 记住上次仓库路径 |
| `%LOCALAPPDATA%\GitDoctor\state.json` | 引擎修复时 | 记录原代理/remote，供 `-Clean` 还原 |
| `<repo>/.git/config` | 用户点「一键修复 / 应用代理 / 撤销」 | 只动 `http.proxy`、`https.proxy`、`remote.origin.url` |
| `%SystemRoot%\System32\drivers\etc\hosts` | 仅 Hosts 策略 | 只维护 `git-doctor managed block` 段落，需 UAC |
| `%USERPROFILE%\.ssh\config` | 仅 Ssh 策略 | 追加带标记的 Host 块，无 BOM |
| `%USERPROFILE%\.ssh\id_ed25519` | 仅 Ssh 策略且无密钥 | 生成前不覆盖已有密钥 |

**风险点**

1. **基线分支缺失**：仓库只有 `main`、`dev-20261203`、`backup-remote-20261203`，不存在规范要求的 `add3`。本模块以 `main` 为基线，需负责人确认是否补建 `add3`。
2. **hosts 需提权**：UAC 被拒绝时修复静默跳过，日志给出提示，不视为成功。
3. **SSH 模式不自动切 remote**：公钥未加入 GitHub 账号前不动 `remote.origin.url`，避免仓库变成不可用状态。
4. **私有仓库认证**：`credential.helper` 为空时 `push` 会失败，界面只提示不代填凭据。
5. **引擎与 GUI 必须同版本部署**：GUI 通过相对路径 `../git-doctor/git-doctor.ps1` 找引擎，桌面独立部署时需把 `git-doctor/` 文件夹一并复制。

**边界条件**

- 仓库路径含空格、中文：已用哈希表传参 + 引号包裹，验证通过。
- 日志超过 220k 字符自动清空早期内容。
- 任务运行中关闭窗口会二次确认，确认后 `Stop()` 终止 runspace。
- 非 git 目录：引擎返回退出码 2，界面提示「不是 git 仓库」。

## 7. 版本记录

| 时间 | 修改内容 |
| --- | --- |
| 2026-12-03 | 初版。WinForms 界面封装 git-doctor 引擎；异步 runspace + 队列实现实时彩色日志；按钮：开始诊断 / 一键修复 / 撤销所有改动 / 应用代理 / 清除代理 / 打开工具目录；F5、F6 快捷键；记住上次仓库路径；`-SelfTest`、`-AutoAction` 两个校验入口。修复数组 splatting 导致 `-Repo` 值错绑到 `-Mode` 的问题，改为哈希表传参。 |
| 2026-12-03 | 增加 GitHub 通道联动（见 3.5）：新增「开启 / 关闭 GitHub 通道」按钮、`Start-Tunnel` / `Stop-Tunnel` / `Set-RepoProxy` / `Find-GitExe`；`-AutoAction` 增加 `tunnel` 取值用于无人值守回归；依赖 `tools/github-tunnel/`（契约 v1.0）。桌面部署目录新增 `github-tunnel\` 子目录。 |
