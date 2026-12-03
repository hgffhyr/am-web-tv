<#
.SYNOPSIS
    Git Doctor 图形界面版 —— 双击即用的本地 Git 连接修复工具。

.DESCRIPTION
    对 git-doctor.ps1 的图形封装：选择仓库、点按钮、看日志。
    所有诊断/修复逻辑仍由 git-doctor.ps1 执行，本文件只负责界面与结果呈现。

.PARAMETER SelfTest
    仅创建窗体并校验控件，不进入消息循环，用于自动化验证。

.PARAMETER Repo
    启动时预填的仓库路径。
#>
param(
    [switch]$SelfTest,
    [string]$Repo,
    [ValidateSet('', 'diag', 'fix', 'tunnel')][string]$AutoAction = ''
)

$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing
[System.Windows.Forms.Application]::EnableVisualStyles()

try { [System.Windows.Forms.Application]::SetCompatibleTextRenderingDefault($false) } catch { }

# ---------------------------------------------------------------- 定位脚本
function Find-DoctorScript {
    $cands = @(
        (Join-Path $PSScriptRoot 'git-doctor\git-doctor.ps1'),
        (Join-Path $PSScriptRoot '..\git-doctor\git-doctor.ps1'),
        (Join-Path $env:USERPROFILE 'Tools\GitDoctor\git-doctor.ps1')
    )
    foreach ($c in $cands) { if (Test-Path -LiteralPath $c) { return (Resolve-Path -LiteralPath $c).Path } }
    return $null
}

$script:DoctorPath = Find-DoctorScript
$script:Busy = $false
$script:Sync = $null
$script:Ps = $null
$script:Handle = $null
$script:Started = $null
$script:LastAction = ''

# ---------------------------------------------------------------- 配色
$C_BG = [Drawing.Color]::FromArgb(245, 246, 248)
$C_PANEL = [Drawing.Color]::White
$C_TEXT = [Drawing.Color]::FromArgb(32, 33, 36)
$C_MUTED = [Drawing.Color]::FromArgb(110, 115, 125)
$C_ACCENT = [Drawing.Color]::FromArgb(0, 120, 212)
$C_LOG_BG = [Drawing.Color]::FromArgb(24, 26, 30)
$C_LOG_FG = [Drawing.Color]::FromArgb(198, 203, 210)
$C_OK = [Drawing.Color]::FromArgb(76, 187, 108)
$C_FAIL = [Drawing.Color]::FromArgb(235, 94, 94)
$C_WARN = [Drawing.Color]::FromArgb(226, 175, 68)
$C_INFO = [Drawing.Color]::FromArgb(130, 137, 148)
$C_HEAD = [Drawing.Color]::FromArgb(86, 156, 214)

# ---------------------------------------------------------------- 窗体
$form = New-Object System.Windows.Forms.Form
$form.Text = 'Git Doctor —— 本地 Git 连接修复'
$form.ClientSize = New-Object System.Drawing.Size(860, 640)
$form.MinimumSize = New-Object System.Drawing.Size(760, 560)
$form.StartPosition = 'CenterScreen'
$form.BackColor = $C_BG
$form.Font = New-Object System.Drawing.Font('Microsoft YaHei UI', 9)
$form.Icon = [System.Drawing.SystemIcons]::Information

# 顶部标题
$title = New-Object System.Windows.Forms.Label
$title.Text = 'Git Doctor'
$title.Font = New-Object System.Drawing.Font('Microsoft YaHei UI', 15, [Drawing.FontStyle]::Bold)
$title.ForeColor = $C_TEXT
$title.Location = New-Object System.Drawing.Point(16, 12)
$title.AutoSize = $true
$form.Controls.Add($title)

$subtitle = New-Object System.Windows.Forms.Label
$subtitle.Text = '诊断并修复 git 访问 GitHub 失败：失效代理 / DNS 污染 / 443 阻断'
$subtitle.Font = New-Object System.Drawing.Font('Microsoft YaHei UI', 8.5)
$subtitle.ForeColor = $C_MUTED
$subtitle.Location = New-Object System.Drawing.Point(18, 44)
$subtitle.AutoSize = $true
$form.Controls.Add($subtitle)

# 仓库路径
$lblRepo = New-Object System.Windows.Forms.Label
$lblRepo.Text = '仓库目录'
$lblRepo.ForeColor = $C_TEXT
$lblRepo.Location = New-Object System.Drawing.Point(18, 76)
$lblRepo.AutoSize = $true
$form.Controls.Add($lblRepo)

$txtRepo = New-Object System.Windows.Forms.TextBox
$txtRepo.Location = New-Object System.Drawing.Point(80, 72)
$txtRepo.Size = New-Object System.Drawing.Size(640, 26)
$txtRepo.Anchor = 'Top,Left,Right'
$txtRepo.BorderStyle = 'FixedSingle'
if ($Repo) { $txtRepo.Text = $Repo }
$form.Controls.Add($txtRepo)

$btnBrowse = New-Object System.Windows.Forms.Button
$btnBrowse.Text = '浏览...'
$btnBrowse.Location = New-Object System.Drawing.Point(730, 71)
$btnBrowse.Size = New-Object System.Drawing.Size(112, 28)
$btnBrowse.Anchor = 'Top,Right'
$btnBrowse.FlatStyle = 'System'
$form.Controls.Add($btnBrowse)

# 主操作按钮
$btnDiag = New-Object System.Windows.Forms.Button
$btnDiag.Text = '开始诊断'
$btnDiag.Location = New-Object System.Drawing.Point(18, 112)
$btnDiag.Size = New-Object System.Drawing.Size(140, 34)
$btnDiag.BackColor = $C_ACCENT
$btnDiag.ForeColor = [Drawing.Color]::White
$btnDiag.FlatStyle = 'Flat'
$btnDiag.FlatAppearance.BorderSize = 0
$form.Controls.Add($btnDiag)

$btnFix = New-Object System.Windows.Forms.Button
$btnFix.Text = '一键修复'
$btnFix.Location = New-Object System.Drawing.Point(166, 112)
$btnFix.Size = New-Object System.Drawing.Size(140, 34)
$btnFix.FlatStyle = 'System'
$form.Controls.Add($btnFix)

$btnUndo = New-Object System.Windows.Forms.Button
$btnUndo.Text = '撤销所有改动'
$btnUndo.Location = New-Object System.Drawing.Point(314, 112)
$btnUndo.Size = New-Object System.Drawing.Size(140, 34)
$btnUndo.FlatStyle = 'System'
$form.Controls.Add($btnUndo)

$btnOpenDir = New-Object System.Windows.Forms.Button
$btnOpenDir.Text = '打开工具目录'
$btnOpenDir.Location = New-Object System.Drawing.Point(462, 112)
$btnOpenDir.Size = New-Object System.Drawing.Size(130, 34)
$btnOpenDir.FlatStyle = 'System'
$form.Controls.Add($btnOpenDir)
$btnTunnel = New-Object System.Windows.Forms.Button
$btnTunnel.Text = '开启 GitHub 通道'
$btnTunnel.Location = New-Object System.Drawing.Point(600, 112)
$btnTunnel.Size = New-Object System.Drawing.Size(224, 34)
$btnTunnel.FlatStyle = 'Flat'
$btnTunnel.FlatAppearance.BorderColor = [Drawing.Color]::FromArgb(190, 195, 205)
$btnTunnel.BackColor = [Drawing.Color]::FromArgb(232, 244, 236)
$btnTunnel.ForeColor = $C_TEXT
$form.Controls.Add($btnTunnel)

# 代理行
$lblProxy = New-Object System.Windows.Forms.Label
$lblProxy.Text = '指定代理'
$lblProxy.ForeColor = $C_TEXT
$lblProxy.Location = New-Object System.Drawing.Point(18, 160)
$lblProxy.AutoSize = $true
$form.Controls.Add($lblProxy)

$txtProxy = New-Object System.Windows.Forms.TextBox
$txtProxy.Location = New-Object System.Drawing.Point(80, 156)
$txtProxy.Size = New-Object System.Drawing.Size(400, 26)
$txtProxy.Anchor = 'Top,Left,Right'
$txtProxy.BorderStyle = 'FixedSingle'
$txtProxy.ForeColor = $C_MUTED
$txtProxy.Text = 'http://127.0.0.1:7890'
$form.Controls.Add($txtProxy)

$btnApplyProxy = New-Object System.Windows.Forms.Button
$btnApplyProxy.Text = '应用代理'
$btnApplyProxy.Location = New-Object System.Drawing.Point(490, 155)
$btnApplyProxy.Size = New-Object System.Drawing.Size(110, 28)
$btnApplyProxy.FlatStyle = 'System'
$form.Controls.Add($btnApplyProxy)

$btnClearProxy = New-Object System.Windows.Forms.Button
$btnClearProxy.Text = '清除代理'
$btnClearProxy.Location = New-Object System.Drawing.Point(608, 155)
$btnClearProxy.Size = New-Object System.Drawing.Size(110, 28)
$btnClearProxy.FlatStyle = 'System'
$form.Controls.Add($btnClearProxy)

# 日志区
$log = New-Object System.Windows.Forms.RichTextBox
$log.Location = New-Object System.Drawing.Point(18, 196)
$log.Size = New-Object System.Drawing.Size(824, 380)
$log.Anchor = 'Top,Left,Right,Bottom'
$log.BackColor = $C_LOG_BG
$log.ForeColor = $C_LOG_FG
$log.BorderStyle = 'None'
$log.Font = New-Object System.Drawing.Font('Consolas', 9.5)
$log.ReadOnly = $true
$log.WordWrap = $false
$log.ScrollBars = 'Both'
$log.DetectUrls = $false
$form.Controls.Add($log)

# 状态栏
$status = New-Object System.Windows.Forms.Label
$status.Text = '就绪'
$status.ForeColor = $C_MUTED
$status.Location = New-Object System.Drawing.Point(18, 588)
$status.Size = New-Object System.Drawing.Size(824, 22)
$status.Anchor = 'Left,Right,Bottom'
$form.Controls.Add($status)

# ---------------------------------------------------------------- 偏好
$script:PrefDir = Join-Path $env:LOCALAPPDATA 'GitDoctor'
$script:PrefFile = Join-Path $script:PrefDir 'gui.json'

function Get-SavedRepo {
    if (Test-Path -LiteralPath $script:PrefFile) {
        try { return (Get-Content -LiteralPath $script:PrefFile -Raw | ConvertFrom-Json).repo } catch { }
    }
    return ''
}

function Save-Repo([string]$Path) {
    try {
        if (-not (Test-Path -LiteralPath $script:PrefDir)) { New-Item -ItemType Directory -Path $script:PrefDir -Force | Out-Null }
        @{ repo = $Path } | ConvertTo-Json | Set-Content -LiteralPath $script:PrefFile -Encoding UTF8
    }
    catch { }
}
# ---------------------------------------------------------------- 日志输出
function Add-LogLine {
    param([string]$Text)
    if (-not $Text) { return }
    if ($log.TextLength -gt 220000) {
        $log.Clear()
        $log.AppendText("（日志过长，已清空早期内容）`n")
    }
    $color = $C_LOG_FG
    $t = $Text.TrimStart()
    if ($t -match '^\s*\[OK\]') { $color = $C_OK }
    elseif ($t -match '^\s*\[FAIL\]') { $color = $C_FAIL }
    elseif ($t -match '^\s*\[WARN\]') { $color = $C_WARN }
    elseif ($t -match '^==') { $color = $C_HEAD }
    elseif ($t -match '^git-doctor') { $color = [Drawing.Color]::White }
    elseif ($t.Length -eq 0) { $color = $C_LOG_FG }

    $log.SelectionStart = $log.TextLength
    $log.SelectionLength = 0
    $log.SelectionColor = $color
    $log.AppendText($Text + "`n")
    $log.SelectionStart = $log.TextLength
    $log.ScrollToCaret()
    [System.Windows.Forms.Application]::DoEvents()
}

function Set-Busy {
    param([bool]$Busy)
    $script:Busy = $Busy
    $enabled = -not $Busy
    foreach ($b in @($btnDiag, $btnFix, $btnUndo, $btnApplyProxy, $btnClearProxy, $btnBrowse, $btnOpenDir, $btnTunnel)) {
        $b.Enabled = $enabled
    }
    $form.Cursor = if ($Busy) { [System.Windows.Forms.Cursors]::WaitCursor } else { [System.Windows.Forms.Cursors]::Default }
}

# ---------------------------------------------------------------- GitHub 通道
$script:TunnelPort = 7899

function Find-TunnelExe {
    $cands = @(
        (Join-Path $PSScriptRoot 'github-tunnel\GitHubTunnel.exe'),
        (Join-Path $PSScriptRoot '..\github-tunnel\GitHubTunnel.exe')
    )
    foreach ($c in $cands) { if (Test-Path -LiteralPath $c) { return (Resolve-Path -LiteralPath $c).Path } }
    return $null
}

function Find-GitExe {
    foreach ($c in @(
        (Join-Path $env:USERPROFILE 'Tools\MinGit\cmd\git.exe'),
        "$env:ProgramFiles\Git\cmd\git.exe",
        "${env:ProgramFiles(x86)}\Git\cmd\git.exe",
        "$env:LOCALAPPDATA\Programs\Git\cmd\git.exe"
    )) { if (Test-Path -LiteralPath $c) { return $c } }
    $g = Get-Command git.exe -ErrorAction SilentlyContinue
    if ($g) { return $g.Source }
    return $null
}

function Set-RepoProxy {
    param([string]$RepoPath, [string]$ProxyUrl)
    $g = Find-GitExe
    if (-not $g) { return $false }
    if ($ProxyUrl -eq 'off') {
        & $g -C $RepoPath config --local --unset-all http.proxy 2>$null
        & $g -C $RepoPath config --local --unset-all https.proxy 2>$null
        return $true
    }
    & $g -C $RepoPath config --local --replace-all http.proxy $ProxyUrl
    & $g -C $RepoPath config --local --replace-all https.proxy $ProxyUrl
    return ($LASTEXITCODE -eq 0)
}
function Get-TunnelStatus {
    try {
        return Invoke-RestMethod -Uri "http://127.0.0.1:$($script:TunnelPort)/_status" -TimeoutSec 2
    }
    catch { return $null }
}

function Start-Tunnel {
    if (Get-TunnelStatus) { return $true }
    $exe = Find-TunnelExe
    if (-not $exe) { Add-LogLine '  [FAIL] 找不到 GitHubTunnel.exe'; return $false }
    Start-Process -FilePath $exe -WindowStyle Hidden | Out-Null
    for ($i = 0; $i -lt 25; $i++) {
        Start-Sleep -Milliseconds 250
        if (Get-TunnelStatus) { return $true }
    }
    return $false
}

function Stop-Tunnel {
    $exe = Find-TunnelExe
    foreach ($p in @(Get-Process GitHubTunnel -ErrorAction SilentlyContinue)) {
        try { $p.Kill() } catch { }
    }
    Start-Sleep -Milliseconds 600
    return (-not (Get-TunnelStatus))
}

function Update-TunnelButton {
    $st = Get-TunnelStatus
    if ($st) {
        $btnTunnel.Text = "关闭 GitHub 通道  :$($script:TunnelPort)"
        $btnTunnel.BackColor = [Drawing.Color]::FromArgb(222, 240, 228)
        $btnTunnel.ForeColor = [Drawing.Color]::FromArgb(0, 122, 61)
    }
    else {
        $btnTunnel.Text = '开启 GitHub 通道'
        $btnTunnel.BackColor = [Drawing.Color]::FromArgb(232, 244, 236)
        $btnTunnel.ForeColor = $C_TEXT
    }
}
# ---------------------------------------------------------------- 异步执行
function Start-Doctor {
    param([string[]]$ArgList, [string]$ActionName)

    if ($script:Busy) { return }
    if (-not $script:DoctorPath) {
        Add-LogLine '  [FAIL] 找不到 git-doctor.ps1，无法运行'
        Add-LogLine '         请把 git-doctor 文件夹与本程序放在同一目录'
        return
    }

    $repoPath = $txtRepo.Text.Trim()
    if (-not $repoPath) {
        Add-LogLine '  [FAIL] 请先选择仓库目录'
        return
    }
    if (-not (Test-Path -LiteralPath $repoPath)) {
        Add-LogLine "  [FAIL] 目录不存在：$repoPath"
        return
    }

    Save-Repo $repoPath
    $log.Clear()
    $script:LastAction = $ActionName
    $script:Started = Get-Date
    Add-LogLine "› $ActionName"
    Add-LogLine "  仓库：$repoPath"
    Add-LogLine ''
    $status.Text = "$ActionName 进行中..."

    Set-Busy $true

    $sync = [hashtable]::Synchronized(@{})
    $sync.Queue = [System.Collections.Queue]::Synchronized((New-Object System.Collections.Queue))
    $sync.Done = $false
    $script:Sync = $sync

    $rs = [runspacefactory]::CreateRunspace()
    $rs.ApartmentState = 'STA'
    $rs.ThreadOptions = 'ReuseThread'
    $rs.Open()

    $ps = [powershell]::Create()
    $ps.Runspace = $rs
    $null = $ps.AddScript({
        param($scriptPath, $argList, $sync)
        $ErrorActionPreference = 'Continue'
        try {
            # 用哈希表传参，避免数组 splatting 把值错绑到别的参数上
            $params = @{}
            $i = 0
            while ($i -lt @($argList).Count) {
                $k = [string]$argList[$i]
                if ($k.StartsWith('-')) {
                    $name = $k.TrimStart('-')
                    $next = if (($i + 1) -lt @($argList).Count) { [string]$argList[$i + 1] } else { $null }
                    if ($null -ne $next -and -not $next.StartsWith('-')) {
                        $params[$name] = $next
                        $i += 2
                    }
                    else {
                        $params[$name] = $true
                        $i += 1
                    }
                }
                else {
                    $params['Repo'] = $k
                    $i += 1
                }
            }
            & $scriptPath @params *>&1 | ForEach-Object {
                $line = if ($_ -is [System.Management.Automation.ErrorRecord]) { $_.ToString() } else { [string]$_ }
                $sync.Queue.Enqueue($line)
            }
        }
        catch {
            $sync.Queue.Enqueue("[FAIL] 执行异常: $($_.Exception.Message)")
        }
        finally {
            $sync.Done = $true
        }
    }).AddArgument($script:DoctorPath).AddArgument([string[]]$ArgList).AddArgument($sync)

    $script:Ps = $ps
    $script:Handle = $ps.BeginInvoke()
}

function Complete-Doctor {
    $elapsed = if ($script:Started) { [int]((Get-Date) - $script:Started).TotalSeconds } else { 0 }
    $ok = $true
    $tail = ''
    # 从最后几行判断结论
    $lines = $log.Lines
    for ($i = $lines.Count - 1; $i -ge 0 -and $i -ge $lines.Count - 12; $i--) {
        if ($lines[$i] -match '验证失败|\[FAIL\]') { $ok = $false }
        if (-not $tail -and $lines[$i].Trim()) { $tail = $lines[$i].Trim() }
    }
    Add-LogLine ''
    if ($ok) {
        Add-LogLine "✓ $($script:LastAction) 完成（$elapsed 秒）"
        $status.Text = "$($script:LastAction) 完成 · $elapsed 秒"
        $status.ForeColor = [Drawing.Color]::FromArgb(40, 140, 70)
    }
    else {
        Add-LogLine "✗ $($script:LastAction) 结束，但存在问题（$elapsed 秒），请查看上方红色条目"
        $status.Text = "$($script:LastAction) 结束但有异常 · $elapsed 秒"
        $status.ForeColor = [Drawing.Color]::FromArgb(190, 60, 60)
    }

    try { if ($script:Ps) { $script:Ps.Dispose() } } catch { }
    $script:Ps = $null
    $script:Handle = $null
    $script:Sync = $null
    Set-Busy $false
}

# ---------------------------------------------------------------- 定时泵
$timer = New-Object System.Windows.Forms.Timer
$timer.Interval = 120
$timer.add_Tick({
    $sync = $script:Sync
    if (-not $sync) { return }
    while ($sync.Queue.Count -gt 0) {
        Add-LogLine ([string]$sync.Queue.Dequeue())
    }
    $finished = $false
    if ($sync.Done) { $finished = $true }
    elseif ($script:Ps -and $script:Ps.InvocationStateInfo.State -in 'Completed', 'Failed', 'Stopped') { $finished = $true }
    if ($finished) {
        # 把剩余行排空
        while ($sync.Queue.Count -gt 0) { Add-LogLine ([string]$sync.Queue.Dequeue()) }
        $timer.Stop()
        Complete-Doctor
        $timer.Start()
    }
})
$timer.Start()

# ---------------------------------------------------------------- 事件
$btnBrowse.add_Click({
    $dlg = New-Object System.Windows.Forms.FolderBrowserDialog
    $dlg.Description = '选择 git 仓库目录'
    if ($txtRepo.Text -and (Test-Path -LiteralPath $txtRepo.Text)) { $dlg.SelectedPath = $txtRepo.Text }
    if ($dlg.ShowDialog() -eq [System.Windows.Forms.DialogResult]::OK) {
        $txtRepo.Text = $dlg.SelectedPath
    }
})

$btnDiag.add_Click({ Start-Doctor -ArgList @('-Repo', $txtRepo.Text.Trim()) -ActionName '诊断' })
$btnFix.add_Click({ Start-Doctor -ArgList @('-Repo', $txtRepo.Text.Trim(), '-Fix') -ActionName '一键修复' })
$btnUndo.add_Click({
    $r = [System.Windows.Forms.MessageBox]::Show(
        "将撤销 Git Doctor 做过的所有改动：`n`n• 移除 hosts 里的 github 条目`n• 还原被修改的代理配置`n• 还原被切换的 remote 地址`n`n你自己的配置不会被删除。继续？",
        '确认撤销', 'YesNo', 'Question')
    if ($r -eq [System.Windows.Forms.DialogResult]::Yes) {
        Start-Doctor -ArgList @('-Repo', $txtRepo.Text.Trim(), '-Clean') -ActionName '撤销改动'
    }
})
$btnApplyProxy.add_Click({
    $p = $txtProxy.Text.Trim()
    if (-not $p) { Add-LogLine '  [FAIL] 请填写代理地址，例如 http://127.0.0.1:7890'; return }
    Start-Doctor -ArgList @('-Repo', $txtRepo.Text.Trim(), '-SetProxy', $p) -ActionName "设置代理 $p"
})
$btnClearProxy.add_Click({
    Start-Doctor -ArgList @('-Repo', $txtRepo.Text.Trim(), '-SetProxy', 'off') -ActionName '清除代理'
})
$btnTunnel.add_Click({
    $repoPath = $txtRepo.Text.Trim()
    $st = Get-TunnelStatus
    if ($st) {
        $r = [System.Windows.Forms.MessageBox]::Show(
            "关闭通道会同时清除当前仓库的代理配置，git 将回到直连。`n`n继续？",
            '关闭 GitHub 通道', 'YesNo', 'Question')
        if ($r -eq [System.Windows.Forms.DialogResult]::Yes) {
            if (Stop-Tunnel) {
                Update-TunnelButton
                if ($repoPath) {
                    Set-RepoProxy -RepoPath $repoPath -ProxyUrl 'off' | Out-Null
                    Add-LogLine '  [OK] 通道已停止，已清除当前仓库代理'
                }
                else {
                    Add-LogLine '  [OK] 通道已停止'
                }
                else {
                    Add-LogLine '  [OK] GitHub 通道已停止'
                }
            }
            else {
                Add-LogLine '  [FAIL] 通道停止失败，可能有其它进程占用端口'
            }
        }
    }
    else {
        if (-not (Find-TunnelExe)) {
            Add-LogLine '  [FAIL] 找不到 github-tunnel\GitHubTunnel.exe'
            Add-LogLine '         请把 github-tunnel 文件夹与本程序放在同一目录'
            return
        }
        $ok = Start-Tunnel
        Update-TunnelButton
        if (-not $ok) {
            Add-LogLine '  [FAIL] 通道启动失败（端口被占用或程序被拦截）'
            return
        }
        $proxyUrl = "http://127.0.0.1:$($script:TunnelPort)"
        if ($repoPath) {
            if (Set-RepoProxy -RepoPath $repoPath -ProxyUrl $proxyUrl) {
                Add-LogLine "  [OK] 通道已启动：$proxyUrl"
                Add-LogLine "  [OK] 已写入当前仓库 http.proxy / https.proxy"
                Start-Doctor -ArgList @('-Repo', $repoPath) -ActionName "通道验证 ($proxyUrl)"
            }
            else {
                Add-LogLine "  [OK] 通道已启动：$proxyUrl"
                Add-LogLine '  [FAIL] 写入 git 代理失败，请检查 git 是否可用'
            }
        }
        else {
            Add-LogLine "  [OK] 通道已启动：$proxyUrl"
            Add-LogLine '         选择仓库目录后可自动写入 git 代理'
        }
    }
})
$btnOpenDir.add_Click({
    $p = if ($script:DoctorPath) { Split-Path -Parent $script:DoctorPath } else { $PSScriptRoot }
    Start-Process explorer.exe $p
})

$form.add_FormClosing({
    param($s, $e)
    if ($script:Busy) {
        $r = [System.Windows.Forms.MessageBox]::Show('任务还在运行，确定要关闭吗？', '确认关闭', 'YesNo', 'Warning')
        if ($r -ne [System.Windows.Forms.DialogResult]::Yes) { $e.Cancel = $true; return }
        try { if ($script:Ps) { $script:Ps.Stop() } } catch { }
    }
    $timer.Stop()
})

# 快捷键
$form.KeyPreview = $true
$form.add_KeyDown({
    param($s, $e)
    if ($e.KeyCode -eq 'F5') { $btnDiag.PerformClick(); $e.Handled = $true }
    elseif ($e.KeyCode -eq 'F6') { $btnFix.PerformClick(); $e.Handled = $true }
})

# ---------------------------------------------------------------- 启动初始化
$defaultRepo = if ($Repo) { $Repo } else { Get-SavedRepo }
if (-not $defaultRepo) {
    # 默认取本程序上层最近的一个 git 仓库
    $probe = $PSScriptRoot
    for ($i = 0; $i -lt 4 -and $probe; $i++) {
        if (Test-Path -LiteralPath (Join-Path $probe '.git')) { $defaultRepo = $probe; break }
        $probe = Split-Path -Parent $probe
    }
}
if ($defaultRepo) { $txtRepo.Text = $defaultRepo }

Add-LogLine 'Git Doctor 已就绪。'
Add-LogLine '选择仓库目录后点「开始诊断」，或直接「一键修复」。F5 诊断 / F6 修复。'
Add-LogLine ''
if (-not $script:DoctorPath) {
    Add-LogLine '  [FAIL] 未找到 git-doctor.ps1'
    Add-LogLine '         请确保 git-doctor 文件夹与本程序位于同一目录下。'
}
else {
    Add-LogLine "  引擎：$($script:DoctorPath)"
}

$form.add_Shown({
    Update-TunnelButton
    if (-not $AutoAction) { return }
    $repoArg = $txtRepo.Text.Trim()
    if ($AutoAction -eq 'tunnel') {
        $btnTunnel.PerformClick()
        return
    }
    if (-not $repoArg) { return }
    if ($AutoAction -eq 'fix') {
        Start-Doctor -ArgList @('-Repo', $repoArg, '-Fix') -ActionName '一键修复'
    }
    else {
        Start-Doctor -ArgList @('-Repo', $repoArg) -ActionName '诊断'
    }
})

if ($SelfTest) {
    $null = $form.CreateControl()
    "SelfTest OK: form=$($form.ClientSize.Width)x$($form.ClientSize.Height) controls=$($form.Controls.Count) doctor=$($script:DoctorPath)"
    $form.Dispose()
    exit 0
}

try {
    [System.Windows.Forms.Application]::Run($form)
}
finally {
    $timer.Stop()
    try { if ($script:Ps) { $script:Ps.Dispose() } } catch { }
}
