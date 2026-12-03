# git-doctor

Windows 本地 Git 连接诊断与修复工具（PowerShell 5.1+，无需安装依赖）。

## 它解决什么

`git pull / push` 报下面这些错时直接用：

```
Failed to connect to github.com:443 over proxy 127.0.0.1:xxxx
Could not connect to server
Could not resolve host: github.com
Failed to connect ... after 21000 ms
```

覆盖的真实故障：

| 故障 | 工具怎么处理 |
| --- | --- |
| `.git/config` 里残留已关闭的代理（如 `127.0.0.1:8899`） | 解析配置来源，TCP 探测端口，失效就按正确作用域清掉 |
| 系统代理 / 环境变量代理互相打架 | 三处来源并列展示，标出存活与失效 |
| `github.com` 被 DNS 污染，解析到假 IP | DoH 多源解析 + 真实 HTTPS 证书校验，挑出可用 IP |
| 443 直连被阻断 | 走 `ssh.github.com:443`，或写 hosts 指向可用 IP |
| 私有仓库推送时提示无法输入用户名 | 检测 `credential.helper` 是否缺失 |
| 仓库是公开的但直连慢 | 切换 `ghfast.top` 镜像做只读拉取 |

## 用法

```powershell
# 诊断（只读，不改任何东西）
.\git-doctor.ps1

# 指定仓库
.\git-doctor.ps1 -Repo D:\code\my-app

# 自动修复：清失效代理 → 复用存活代理 → 写 hosts → SSH 443
.\git-doctor.ps1 -Repo D:\code\my-app -Fix

# 指定策略
.\git-doctor.ps1 -Fix -Mode Proxy    # 只复用本机已开的代理
.\git-doctor.ps1 -Fix -Mode Hosts    # 写 hosts（会弹 UAC）
.\git-doctor.ps1 -Fix -Mode Ssh      # 生成 key + 走 443，首次需把公钥加到 GitHub
.\git-doctor.ps1 -Fix -Mode Mirror   # 切镜像，仅公开仓库、仅 fetch

# 手动指定代理 / 清除代理
.\git-doctor.ps1 -SetProxy http://127.0.0.1:7890
.\git-doctor.ps1 -SetProxy off

# 撤销工具做过的所有改动
.\git-doctor.ps1 -Clean

# 给脚本调用，输出 JSON
.\git-doctor.ps1 -Json
```

双击 `git-doctor.cmd` 等同于在当前目录跑一次诊断。

## 参数

| 参数 | 说明 |
| --- | --- |
| `-Repo` | 目标仓库路径，默认当前目录；也可传子目录 |
| `-Fix` | 执行修复，默认 `Auto` 策略 |
| `-Mode` | `Auto` / `Proxy` / `Hosts` / `Ssh` / `Mirror` |
| `-SetProxy` | 写入代理，`off` 表示清除 |
| `-Global` | 改动写入全局配置（默认只改当前仓库 `.git/config`） |
| `-Clean` | 撤销 hosts 块、代理、remote、SSH 配置块 |
| `-Json` | 机器可读输出 |
| `-TimeoutSec` | 单项探测超时，默认 12 秒 |
| `-NoColor` | 关闭彩色输出 |

## 安全边界

- **诊断不写任何文件**，只读配置、发探测包。
- 所有写入前把原值记到 `%LOCALAPPDATA%\GitDoctor\state.json`，`-Clean` 可还原。
- hosts 只维护带 `# >>> git-doctor managed block >>>` 标记的段落，不动其它行。
- SSH 只在 `-Mode Ssh` 下生成密钥；认证没过不会改 remote，避免把仓库切成不可用状态。
- 默认只改当前仓库，不改全局配置。

## 依赖

- PowerShell 5.1 及以上
- Git for Windows 或 MinGit（脚本会在 PATH、常见安装目录、注册表、`%USERPROFILE%\Tools` 里找）
- 证书校验用系统自带 `curl.exe`；SSH 用系统自带 `OpenSSH`
- 写 hosts 需要管理员权限，会弹一次 UAC
