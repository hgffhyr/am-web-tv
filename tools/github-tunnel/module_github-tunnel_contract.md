# module_github-tunnel_contract.md

> 本文件是本模块唯一的对外约定来源。跨模块引用一律以本文件为准。

## 1. 模块基本信息

| 项 | 内容 |
| --- | --- |
| 模块名称 | GitHub 通道（仅放行 GitHub 域名的本地 CONNECT 代理） |
| 模块目录 | `tools/github-tunnel/` |
| 所属分支 | `feature/git-doctor-gui` |
| 基线分支 | `main`（仓库当前不存在 `add3`，见第 6 节风险说明） |
| 负责对话 | 本项目「TV for windows」窗口 —— 「只用连 GitHub 的代理」需求 |
| 运行形态 | 独立 exe，可控制台窗口运行，也可由 GUI 隐藏窗口拉起 |

## 2. 职责范围

**负责（可写）**

```
tools/github-tunnel/GitHubTunnel.cs                      源码
tools/github-tunnel/GitHubTunnel.exe                     编译产物（.NET 4.8，零运行时依赖）
tools/github-tunnel/module_github-tunnel_contract.md     本契约
```

**只读（禁止修改）**

```
public/**                 TV 应用前端资源
tools/launcher.cs         启动器源码
tools/git-doctor*/        另一模块，按 module_git-doctor-gui_contract.md 约定只读
package.json 等根级配置
```

**安全边界（本模块存在的目的，不可放宽）**

只代理 `github.com`、`githubusercontent.com`、`githubassets.com` 及其子域。其它域名一律回 `403` 并记日志。这是与用户确认过的红线：本模块不是通用 VPN / 通用代理，不承担翻墙功能。任何扩大白名单的改动都必须先改本契约并取得确认。

## 3. 对外暴露

### 3.1 命令行参数

| 参数 | 类型 | 默认 | 说明 |
| --- | --- | --- | --- |
| `--port <n>` | int | `7899` | 监听端口，仅绑定 `127.0.0.1` |
| `--quiet` | switch | 关 | 不在控制台输出日志（仍写文件） |
| `--check` | switch | 关 | 自检：解析白名单域名并测延迟，打印结果后退出，返回码 0 表示全部可达 |

### 3.2 HTTP 接口

| 接口 | 方法 | 返回 |
| --- | --- | --- |
| `/` 或 `/_status` | GET | JSON：`{"ok":true,"version":"1.0.0","port":7899,"tunnels":N,"active":N,"denied":N}` |

`tunnels` 为累计建立的隧道数，`active` 为当前活动连接数，`denied` 为被白名单拒绝的请求数。

### 3.3 代理协议

标准 HTTP `CONNECT host:port`。放行后回 `HTTP/1.1 200 Connection Established`，之后双向透传字节流。不在应用层解密 TLS，客户端仍与 GitHub 真实 IP 完成证书校验（`CN=github.com`）。

### 3.4 出口选路

1. 取系统 DNS 的 A 记录，叠加内置真实 IP 兜底表；
2. 通过 DoH（`doh.pub` → `dns.alidns.com` → `cloudflare-dns.com`）补充解析，规避 DNS 污染；
3. 对候选 IP 逐个测 TCP 延迟（单 IP 上限 1200ms），按延迟升序排列，缓存 5 分钟；
4. 建立隧道时按顺序尝试，单个 IP 连接超时 3500ms 即换下一个；
5. 成功过的 IP 写入 `LastGood`，下次解析时排到队首。

### 3.5 日志

写入 `%LOCALAPPDATA%\GitHubTunnel\tunnel.log`，同时在控制台输出（`--quiet` 时仅写文件）。记录启动、隧道建立、入口不可用、白名单拒绝、上游失败五类事件。

## 4. 全局变量

本模块**不定义也不读写**项目级全局变量。进程内状态：

| 变量 | 权限 | 含义 |
| --- | --- | --- |
| `Cache` | 可写 | `host → CacheItem{Ips, LastGood, Expire, Latency}`，5 分钟 TTL |
| `_tunnels` / `_active` / `_denied` | 可写 | 计数器，`Interlocked` 递增 |
| `_quiet` | 可写 | 是否静音控制台 |

## 5. 依赖清单

| 依赖 | 版本 / 形态 | 用途 | 是否必须 |
| --- | --- | --- | --- |
| .NET Framework | 4.8（Windows 10/11 自带） | 运行时 | 是 |
| 系统 `csc.exe` | `%SystemRoot%\Microsoft.NET\Framework64\v4.0.30319\csc.exe` | 编译，不引入构建工具链 | 仅编译时 |
| DoH 服务 | `doh.pub` / `dns.alidns.com` / `cloudflare-dns.com` | 抗污染解析 | 否，失败时退回系统 DNS + 内置 IP 表 |
| `module_git-doctor-gui_contract.md` | v1.1 | 由 GUI 的「开启 GitHub 通道」按钮拉起，接口约定见其 3.5 节 | 是（集成时） |

编译命令：

```
csc.exe /nologo /optimize+ /target:exe /out:GitHubTunnel.exe GitHubTunnel.cs
```

## 6. 修改范围与风险

**写入位置**

| 路径 | 写入时机 | 说明 |
| --- | --- | --- |
| `%LOCALAPPDATA%\GitHubTunnel\tunnel.log` | 运行期 | 追加写，单文件不轮转 |
| `<repo>/.git/config` | 由 GUI 调用时 | 只写 `http.proxy` / `https.proxy`，不碰 remote |

**风险点**

1. **基线分支缺失**：仓库只有 `main`、`dev-20261203`、`backup-remote-20261203`，不存在规范要求的 `add3`。本模块以 `main` 为基线，需负责人确认是否补建 `add3`。
2. **上游不稳定**：GitHub 入口 IP 在国内链路上时通时断（实测 `20.205.243.166` 出现过连接超时）。已用多 IP 顺序重试 + `LastGood` 优先缓解，但不能保证 100% 可用；失败时日志会写明是哪个入口超时。
3. **端口占用**：`7899` 被占用时启动直接失败并打印原因，不自动换端口，避免 git 配置与监听端口不一致。
4. **单 IP 证书风险**：内置兜底 IP 表若长期不更新可能失效；实际校验仍由客户端完成，隧道本身不做中间人，不会产生伪造证书。
5. **不代理 SSH**：仅处理 `CONNECT`，ssh 走 22/443 需另按 `git-doctor` 的 SSH 策略处理。

**边界条件**

- 客户端发非 `CONNECT` 请求：回 405。
- 目标端口非 443：仍按白名单域名放行，端口原样透传。
- 白名单判定按后缀匹配且要求前一个字符是 `.` 或完全相等，`evilgithub.com` 不会被放行。
- 读写超时 15s，长连接空闲超过该值会被关闭，git 会自动重连。

## 7. 版本记录

| 时间 | 修改内容 |
| --- | --- |
| 2026-12-03 | 初版。C# 单文件实现，`TcpListener` + 每连接一线程；白名单硬编码三组域名后缀；DoH 三源解析 + 内置 IP 兜底；`--check` 自检、`--port`、`--quiet`；`/_status` 状态接口；日志落 `%LOCALAPPDATA%\GitHubTunnel\tunnel.log`。 |
| 2026-12-03 | 修复端到端不稳：由「选单个最快 IP」改为「全部候选 IP 按延迟排序 + 单 IP 3.5s 超时后换下一个 + 成功 IP 记忆置顶」。实测 `curl` 200（2.7s）、`git ls-remote` 连续 3 次成功（1.5–2.7s）。 |
