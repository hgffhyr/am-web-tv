# module_kiosk-keys_contract.md

> 本文件是本模块唯一的对外约定来源。本模块是对既有启动器 `tools/launcher.cs` 的**局部变更申请 + 契约**，变更范围严格限定在第 2 节列出的一个函数内。

## 1. 模块基本信息

| 项 | 内容 |
| --- | --- |
| 模块名称 | Kiosk 按键拦截（Ctrl+Alt+Tab 全局禁用） |
| 变更文件 | `tools/launcher.cs` 的 `InstallKeyHook()` 函数（约 226–262 行） |
| 所属分支 | `feature/git-doctor-gui`（变更申请随本分支提交，代码改动留在主工作区待负责人合并） |
| 基线分支 | `main`（仓库当前不存在 `add3`） |
| 负责对话 | 本项目「TV for windows」窗口 —— 「还要禁用 ctrl+alt+tab」需求 |
| 运行形态 | 随 `AM-TV.exe` 启动，无独立进程 |

## 2. 职责范围

**负责（可写，仅此一处）**

```
tools/launcher.cs :: AMTV.InstallKeyHook()      键盘钩子安装与拦截判定
tools/launcher.cs :: AMTV.ctrlHeld / altHeld    新增两个静态字段（修饰键状态跟踪）
tools/module_kiosk-keys_contract.md             本契约
```

**只读（禁止修改）**

```
tools/launcher.cs 其余全部内容（进程拉起、端口探测、窗口查找、图标、Job Object 等）
public/**            TV 应用前端资源
package.json 等根级配置
```

改动方式是**就地替换 `InstallKeyHook()` 一个函数体 + 增加两个静态字段**，不新增文件、不引入依赖、不改任何调用点。

## 3. 对外暴露

无对外函数。行为约定：

| 场景 | 行为 |
| --- | --- |
| `AM-TV.exe` 运行期间按 `Ctrl+Alt+Tab` | 吞掉，不弹任务视图；按下与抬起都吞，避免残留状态 |
| `AM-TV.exe` 运行期间按 `Alt+Tab` | 不拦截（保留给系统） |
| `Aerial` 窗口前台时按 `F11` / `Win` / `Win+D` | 吞掉 |
| `AM-TV.exe` 未运行 | 完全不生效，系统行为恢复 |

实现要点：使用 `WH_KEYBOARD_LL` 低级键盘钩子，通过 `KBDLLHOOKSTRUCT.flags & 0x80` 自行跟踪 `Ctrl`（`0x11/0xA2/0xA3`）与 `Alt`（`0x12/0xA4/0xA5`）的按下状态，**不再依赖 `GetAsyncKeyState`**——后者在钩子回调里存在时序不可靠的问题，是此前「代码里有拦截但实际没拦住」的原因之一。命中后返回 `(IntPtr)1` 阻止事件继续传递。

## 4. 全局变量

新增两个进程内静态字段，不涉及项目级全局变量：

| 变量 | 权限 | 含义 |
| --- | --- | --- |
| `ctrlHeld` | 可写 | Ctrl 是否处于按下状态 |
| `altHeld` | 可写 | Alt 是否处于按下状态 |

原 `hookProc` / `hookId` / `aerialHwnd` 语义不变。

## 5. 依赖清单

| 依赖 | 版本 / 形态 | 用途 |
| --- | --- | --- |
| .NET Framework 4.8 + `System.Windows.Forms` | 系统自带 | 宿主与消息循环 |
| 系统 `csc.exe`（Framework64 v4.0.30319） | 系统自带 | 编译 |
| 无其它模块依赖 | — | 本模块不调用 `git-doctor` / `github-tunnel` |

编译与部署：

```
csc.exe /nologo /optimize+ /target:winexe /out:AM-TV.exe /r:System.Windows.Forms.dll /r:System.Drawing.dll tools\launcher.cs
```

产物需同步到两处：

```
build/pack/AM-TV.exe
%LOCALAPPDATA%\AerialTV\AM-TV.exe
```

## 6. 修改范围与风险

**写入位置**

| 路径 | 说明 |
| --- | --- |
| 无 | 本模块不写注册表、不写文件、不注册系统热键 |

**风险点**

1. **跨模块修改**：`tools/launcher.cs` 属启动器模块，本变更按项目规范以「契约 + 变更申请」形式提交，需负责人确认后再合并；`launcher.cs` 在主工作区另有未提交改动，本变更只叠加 `InstallKeyHook()` 函数，不做其它改动。
2. **全局生效**：`Ctrl+Alt+Tab` 的拦截不再判断前台窗口，`AM-TV.exe` 存活的整个过程都会吞掉该组合键。退出方式：关闭 `AM-TV.exe` 即恢复，无需还原代码。
3. **钩子被系统绕过**：`Ctrl+Alt+Del`、`Win+L` 等 Secure 序列无法拦截，属系统设计，不在本模块职责内。
4. **钩子泄漏**：若进程异常崩溃，钩子随进程销毁，不会残留全局状态。
5. **可能与其它键盘钩子冲突**：本机若装有输入法/远程控制类软件同样挂 `WH_KEYBOARD_LL`，按 LIFO 顺序调用，本钩子后安装即先执行，正常可拦。

**边界条件**

- 快速连按 `Ctrl+Alt+Tab`：状态跟踪在每次 down/up 都更新，不依赖系统键表，连续按同样拦截。
- 只按住 `Ctrl+Alt` 不按 Tab：无行为，不影响其它快捷键。
- 输入法使用 `Ctrl+Alt+` 组合：仅 `Tab`（`0x09`）被拦，其它键不受影响。

**验证记录（2026-12-03）**

| 用例 | 结果 |
| --- | --- |
| 钩子安装 | 启动日志 `key hook installed, id=4917837`，非 0 |
| Aerial 前台 + 模拟 `Ctrl+Alt+Tab` | 前台保持 `Aerial 桌面 · Web 复刻`，未出现任务视图 |
| 停止 `AM-TV.exe` 后同样操作（反证） | 前台变为 `任务切换`，任务视图正常弹出 |

## 7. 版本记录

| 时间 | 修改内容 |
| --- | --- |
| 2026-12-03 | 初版变更申请。原实现的 `Ctrl+Alt+Tab` 拦截挂在「Aerial 窗口前台」条件内且依赖 `GetAsyncKeyState`，实测按不出来效果。改为：① 用 `LLKHF_KEYUP` 自行跟踪 Ctrl/Alt 状态；② `Ctrl+Alt+Tab` 改为进程级全局拦截，按下与抬起都吞；③ `F11` / Win 键维持原「仅 Aerial 前台」策略。已编译替换 `build/pack/AM-TV.exe` 与 `%LOCALAPPDATA%\AerialTV\AM-TV.exe`，双向验证通过。 |
