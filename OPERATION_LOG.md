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

## 失败记录

| 时间 | 问题 | 处理 |
| --- | --- | --- |
| 16:23 | 浅历史 bundle 克隆报 `remote did not send all necessary objects` | 放弃浅包，改完整包 |
| 16:27 | 完整包仍缺对象，检查发现云端仓库本身是浅克隆 | 云端执行 `git fetch --unshallow origin` 后重新打包 |
