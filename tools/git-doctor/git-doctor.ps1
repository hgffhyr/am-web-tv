<#
.SYNOPSIS
    git-doctor —— 本地 Git 连接诊断与自动修复工具（Windows / PowerShell 5.1+）

.DESCRIPTION
    一键定位并修好 git 连不上 GitHub 的各类问题：
      1) .git/config 里残留的失效代理（http.proxy 指向已经关掉的本地端口）
      2) DNS 污染（github.com 被解析到错误 IP）
      3) 443 直连被阻断 / 需要换用 SSH over 443
      4) 系统代理、环境变量代理互相打架
      5) 缺少 SSH 备用通道

    诊断只读，不改任何东西；加 -Fix 才会动手，且改前自动备份。

.PARAMETER Repo
    目标仓库路径，默认当前目录。

.PARAMETER Fix
    执行修复。默认 Auto 策略：清死代理 → 复用存活代理 → 真实 IP(hosts) → SSH 443。

.PARAMETER Mode
    Auto / Proxy / Hosts / Ssh / Mirror，配合 -Fix 使用。

.PARAMETER SetProxy
    手动指定代理，如 http://127.0.0.1:7890、socks5://127.0.0.1:1080；传 off 表示清除。

.PARAMETER Global
    改动写入全局 git 配置（默认只改当前仓库的 .git/config）。

.PARAMETER Clean
    撤销本工具做过的全部改动（hosts 块 / 代理 / remote / curloptResolve）。

.PARAMETER Json
    以 JSON 输出诊断结果，便于脚本调用。

.PARAMETER TimeoutSec
    单项网络探测超时秒数，默认 12。

.EXAMPLE
    .\git-doctor.ps1

.EXAMPLE
    .\git-doctor.ps1 -Repo D:\code\app -Fix

.EXAMPLE
    .\git-doctor.ps1 -SetProxy http://127.0.0.1:7890

.EXAMPLE
    .\git-doctor.ps1 -Clean
#>
[CmdletBinding()]
param(
    [string]$Repo,
    [switch]$Fix,
    [ValidateSet('Auto', 'Proxy', 'Hosts', 'Ssh', 'Mirror')]
    [string]$Mode = 'Auto',
    [string]$SetProxy,
    [switch]$Global,
    [switch]$Clean,
    [switch]$Json,
    [int]$TimeoutSec = 12,
    [switch]$NoColor,
    [Parameter(DontShow)][string]$ApplyHosts
)

$ErrorActionPreference = 'Stop'
try { [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12 } catch { }

$script:GitExe = $null
$script:RepoRoot = $null
$script:Report = [ordered]@{}
$script:BACKUP_TAG = 'git-doctor managed block'
$script:HostsPath = "$env:SystemRoot\System32\drivers\etc\hosts"
$script:StateDir = Join-Path $env:LOCALAPPDATA 'GitDoctor'
$script:StateFile = Join-Path $script:StateDir 'state.json'

# ---------------------------------------------------------------- 输出
function Write-Title([string]$Text) {
    if ($Json) { return }
    Write-Host ''
    if ($NoColor) { Write-Host "== $Text ==" } else { Write-Host "== $Text ==" -ForegroundColor Cyan }
}
function Write-Ok([string]$Text) { if (-not $Json) { if ($NoColor) { Write-Host "  [OK]   $Text" } else { Write-Host "  [OK]   $Text" -ForegroundColor Green } } }
function Write-Bad([string]$Text) { if (-not $Json) { if ($NoColor) { Write-Host "  [FAIL] $Text" } else { Write-Host "  [FAIL] $Text" -ForegroundColor Red } } }
function Write-Warn([string]$Text) { if (-not $Json) { if ($NoColor) { Write-Host "  [WARN] $Text" } else { Write-Host "  [WARN] $Text" -ForegroundColor Yellow } } }
function Write-Info([string]$Text) { if (-not $Json) { if ($NoColor) { Write-Host "         $Text" } else { Write-Host "         $Text" -ForegroundColor DarkGray } } }

# ---------------------------------------------------------------- 基础工具
function Test-Tcp {
    param([string]$TargetHost, [int]$Port, [int]$TimeoutMs = 3000)
    $sw = [Diagnostics.Stopwatch]::StartNew()
    $client = New-Object System.Net.Sockets.TcpClient
    try {
        $iar = $client.BeginConnect($TargetHost, $Port, $null, $null)
        if (-not $iar.AsyncWaitHandle.WaitOne($TimeoutMs)) { return $null }
        $client.EndConnect($iar)
        $sw.Stop()
        return [int]$sw.Elapsed.TotalMilliseconds
    }
    catch { return $null }
    finally { try { $client.Close() } catch { } }
}

function Resolve-Doh {
    param([string]$Name)
    $eps = @(
        @{ Url = "https://doh.pub/dns-query?name=$Name&type=A"; Hdr = @{ accept = 'application/dns-json' } },
        @{ Url = "https://dns.alidns.com/resolve?name=$Name&type=A"; Hdr = @{ accept = 'application/dns-json' } },
        @{ Url = "https://cloudflare-dns.com/dns-query?name=$Name&type=A"; Hdr = @{ accept = 'application/dns-json' } }
    )
    $all = @()
    foreach ($ep in $eps) {
        try {
            $r = Invoke-RestMethod -Uri $ep.Url -Headers $ep.Hdr -TimeoutSec 8 -ErrorAction Stop
            $ips = @($r.Answer | Where-Object { $_.type -eq 1 -and $_.data -match '^\d+\.\d+\.\d+\.\d+$' } | ForEach-Object { $_.data })
            $all += $ips
        }
        catch { }
    }
    return @($all | Select-Object -Unique)
}

function Resolve-SystemDns {
    param([string]$Name)
    try {
        return @([Net.Dns]::GetHostAddresses($Name) |
                Where-Object { $_.AddressFamily -eq 'InterNetwork' } |
                ForEach-Object { $_.IPAddressToString } | Select-Object -Unique)
    }
    catch { return @() }
}

function Get-GitExe {
    $cands = New-Object System.Collections.Generic.List[string]
    $cmd = Get-Command git.exe -ErrorAction SilentlyContinue
    if ($cmd) { $cands.Add($cmd.Source) }
    $cands.Add("$env:ProgramFiles\Git\cmd\git.exe")
    $cands.Add("${env:ProgramFiles(x86)}\Git\cmd\git.exe")
    $cands.Add("$env:LOCALAPPDATA\Programs\Git\cmd\git.exe")
    $cands.Add("$env:USERPROFILE\Tools\MinGit\cmd\git.exe")
    $cands.Add("C:\Tools\MinGit\cmd\git.exe")
    try {
        $reg = Get-ItemProperty 'HKLM:\SOFTWARE\GitForWindows' -ErrorAction Stop
        if ($reg.InstallPath) { $cands.Add((Join-Path $reg.InstallPath 'cmd\git.exe')) }
    }
    catch { }
    foreach ($c in $cands) {
        if ($c -and (Test-Path -LiteralPath $c)) { return $c }
    }
    $hit = Get-ChildItem -LiteralPath "$env:USERPROFILE\Tools" -Filter 'git.exe' -Recurse -ErrorAction SilentlyContinue |
        Select-Object -First 1
    if ($hit) { return $hit.FullName }
    return $null
}

function Invoke-Git {
    param([string[]]$GitArgs, [int]$Timeout = 20, [string]$WorkDir = '')
    $psi = New-Object System.Diagnostics.ProcessStartInfo
    $psi.FileName = $script:GitExe
    $q = foreach ($a in $GitArgs) {
        if ($a -match '[\s"]') { '"' + ($a -replace '"', '\"') + '"' } else { $a }
    }
    $psi.Arguments = (@($q) -join ' ')
    $psi.UseShellExecute = $false
    $psi.RedirectStandardOutput = $true
    $psi.RedirectStandardError = $true
    $psi.CreateNoWindow = $true
    if ($WorkDir) { $psi.WorkingDirectory = $WorkDir }
    try {
        $psi.EnvironmentVariables['GIT_TERMINAL_PROMPT'] = '0'
        $psi.EnvironmentVariables['GCM_INTERACTIVE'] = 'never'
    }
    catch { }
    try { $p = [System.Diagnostics.Process]::Start($psi) }
    catch { return [pscustomobject]@{ ExitCode = -99; StdOut = ''; StdErr = $_.Exception.Message } }
    $o = $p.StandardOutput.ReadToEndAsync()
    $e = $p.StandardError.ReadToEndAsync()
    if (-not $p.WaitForExit($Timeout * 1000)) {
        try { $p.Kill() } catch { }
        return [pscustomobject]@{ ExitCode = -1; StdOut = ''; StdErr = 'TIMEOUT' }
    }
    return [pscustomobject]@{ ExitCode = $p.ExitCode; StdOut = $o.Result; StdErr = $e.Result }
}

function Get-ProxyEndpoint {
    param([string]$ProxyUrl)
    if (-not $ProxyUrl) { return $null }
    $m = [regex]::Match($ProxyUrl, '^(?:(?<scheme>[a-zA-Z0-9]+)://)?(?:(?<user>[^:@]+)(?::[^@]*)?@)?(?<host>[^:/]+)(?::(?<port>\d+))?/?$')
    if (-not $m.Success) { return $null }
    $scheme = $m.Groups['scheme'].Value
    if (-not $scheme) { $scheme = 'http' }
    $port = 0
    if ($m.Groups['port'].Success) { $port = [int]$m.Groups['port'].Value }
    elseif ($scheme -eq 'socks5' -or $scheme -eq 'socks5h' -or $scheme -eq 'socks4') { $port = 1080 }
    else { $port = 8080 }
    return [pscustomobject]@{ Scheme = $scheme; TargetHost = $m.Groups['host'].Value; Port = $port }
}

# ---------------------------------------------------------------- 状态 / 备份
function Read-State {
    if (Test-Path -LiteralPath $script:StateFile) {
        try { return Get-Content -LiteralPath $script:StateFile -Raw -Encoding UTF8 | ConvertFrom-Json } catch { }
    }
    return [pscustomobject]@{ proxy = @(); remote = @(); hosts = @(); sshKey = $null }
}

function Save-State($State) {
    if (-not (Test-Path -LiteralPath $script:StateDir)) { New-Item -ItemType Directory -Path $script:StateDir -Force | Out-Null }
    $State | ConvertTo-Json -Depth 6 | Set-Content -LiteralPath $script:StateFile -Encoding UTF8
}

function Add-StateEntry([string]$Kind, $Entry) {
    $st = Read-State
    $list = New-Object System.Collections.ArrayList
    foreach ($x in @($st.$Kind)) { if ($null -ne $x) { [void]$list.Add($x) } }
    [void]$list.Add($Entry)
    $st | Add-Member -NotePropertyName $Kind -NotePropertyValue $list.ToArray() -Force
    Save-State $st
}

# ---------------------------------------------------------------- 诊断：git 自身
function Get-GitConfigEntries {
    param([string]$WorkDir)
    $r = Invoke-Git -GitArgs @('-C', $WorkDir, 'config', '--list', '--show-origin') -Timeout 15
    $items = @()
    foreach ($line in ($r.StdOut -split "`r?`n")) {
        if (-not $line) { continue }
        $tab = $line.IndexOf("`t")
        if ($tab -lt 0) { continue }
        $items += [pscustomobject]@{ Origin = $line.Substring(0, $tab); Key = $line.Substring($tab + 1).Split('=')[0]; Value = ($line.Substring($tab + 1) -replace '^[^=]+=', '') }
    }
    return $items
}

function Get-ProxyDiagnosis {
    param([string]$WorkDir)
    $result = @()

    $cfg = Get-GitConfigEntries -WorkDir $WorkDir
    foreach ($c in $cfg) {
        if ($c.Key -notmatch '(^|\.)(http|https|all)\.proxy$') { continue }
        $ep = Get-ProxyEndpoint $c.Value
        $alive = $null
        if ($ep) { $alive = Test-Tcp -TargetHost $ep.TargetHost -Port $ep.Port -TimeoutMs 2500 }
        $result += [pscustomobject]@{
            Source  = 'git-config'
            Detail  = "$($c.Origin)`t$($c.Key)=$($c.Value)"
            Value   = $c.Value
            Target  = if ($ep) { "$($ep.TargetHost):$($ep.Port)" } else { '?' }
            Latency = $alive
            Alive   = ($null -ne $alive)
            Fixable = $true
        }
    }

    foreach ($name in @('HTTPS_PROXY', 'https_proxy', 'HTTP_PROXY', 'http_proxy', 'ALL_PROXY', 'all_proxy')) {
        $v = [Environment]::GetEnvironmentVariable($name)
        if (-not $v) { continue }
        $ep = Get-ProxyEndpoint $v
        $alive = $null
        if ($ep) { $alive = Test-Tcp -TargetHost $ep.TargetHost -Port $ep.Port -TimeoutMs 2500 }
        $result += [pscustomobject]@{
            Source  = 'env'
            Detail  = "env`t$name=$v"
            Value   = $v
            Target  = if ($ep) { "$($ep.TargetHost):$($ep.Port)" } else { '?' }
            Latency = $alive
            Alive   = ($null -ne $alive)
            Fixable = $false
        }
    }

    try {
        $ie = Get-ItemProperty 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Internet Settings' -ErrorAction Stop
        if ($ie.ProxyEnable -eq 1 -and $ie.ProxyServer) {
            $ep = Get-ProxyEndpoint $ie.ProxyServer
            $alive = $null
            if ($ep) { $alive = Test-Tcp -TargetHost $ep.TargetHost -Port $ep.Port -TimeoutMs 2500 }
            $result += [pscustomobject]@{
                Source  = 'system'
                Detail  = "system`tProxyServer=$($ie.ProxyServer)"
                Value   = $ie.ProxyServer
                Target  = if ($ep) { "$($ep.TargetHost):$($ep.Port)" } else { '?' }
                Latency = $alive
                Alive   = ($null -ne $alive)
                Fixable = $false
            }
        }
    }
    catch { }

    return @($result)
}

function Test-GitHubCert {
    param([string]$Ip, [int]$TimeoutMs = 8000)
    $curl = Join-Path $env:SystemRoot 'System32\curl.exe'
    if (-not (Test-Path -LiteralPath $curl)) { return $null }
    $sec = [Math]::Max(3, [int]($TimeoutMs / 1000))
    $out = ''
    try {
        $out = & $curl -s -o NUL -w '%{http_code}|%{ssl_verify_result}' --max-time $sec --resolve "github.com:443:$Ip" 'https://github.com/robots.txt' 2>$null
    }
    catch { return $null }
    # http_code 200 且 ssl_verify_result=0，说明证书链真实有效
    if ($LASTEXITCODE -eq 0 -and "$out" -match '^(200|301|302)\|0$') { return "CN=github.com" }
    return $null
}

function Get-NetworkDiagnosis {
    $githubReal = @(Resolve-Doh 'github.com')
    $systemIps = Resolve-SystemDns 'github.com'

    $builtin = @('20.205.243.166', '20.27.177.113', '140.82.112.3', '140.82.113.3', '140.82.114.3', '140.82.121.3', '20.6.7.17')
    $candidates = New-Object System.Collections.Generic.List[string]
    foreach ($x in @($systemIps)) { if ($x -and -not $candidates.Contains($x)) { $candidates.Add($x) } }
    foreach ($x in @($githubReal)) { if ($x -and -not $candidates.Contains($x)) { $candidates.Add($x) } }
    foreach ($x in $builtin) { if (-not $candidates.Contains($x)) { $candidates.Add($x) } }
    $candidates = $candidates.ToArray()

    $probes = @()
    foreach ($ip in $candidates) {
        if (-not $ip) { continue }
        $ms = Test-Tcp -TargetHost $ip -Port 443 -TimeoutMs 4000
        $probes += [pscustomobject]@{ Ip = $ip; Latency = $ms; Alive = ($null -ne $ms); CertOk = $false; Cert = '' }
    }
    # 只对 TCP 可达的前 6 个做证书校验，避免整体过慢
    $aliveTop = @($probes | Where-Object { $_.Alive } | Sort-Object Latency | Select-Object -First 5)
    foreach ($p in $aliveTop) {
        $cert = Test-GitHubCert -Ip $p.Ip -TimeoutMs 6000
        $p.Cert = "$cert"
        $p.CertOk = [bool]($cert -and $cert -match 'github')
    }
    $probes = $probes | Sort-Object @{ Expression = { if ($_.CertOk) { 0 } elseif ($_.Alive) { 1 } else { 2 } } }, @{ Expression = { if ($null -ne $_.Latency) { $_.Latency } else { 999999 } } }

    $goodIps = @($probes | Where-Object { $_.CertOk })
    $systemGood = @($systemIps | Where-Object { $goodIps.Ip -contains $_ })

    # 只有“系统解析结果全部不可用/证书不符”才判定污染
    $poisoned = $false
    if ($systemIps.Count -gt 0 -and $systemGood.Count -eq 0) { $poisoned = $true }

    $ssh443 = Test-Tcp -TargetHost 'ssh.github.com' -Port 443 -TimeoutMs 4000

    return [pscustomobject]@{
        SystemDns   = $systemIps
        DohDns      = $githubReal
        DnsPoisoned = $poisoned
        Candidates  = @($probes)
        GoodIps     = @($goodIps)
        BestIp      = ($goodIps | Select-Object -First 1).Ip
        Ssh443      = $ssh443
    }
}

function Get-LinkProbe {
    param([int]$Timeout = 20, [switch]$Direct, [string]$WorkDir = '')
    $sw = [Diagnostics.Stopwatch]::StartNew()
    if ($Direct -or -not $WorkDir) {
        # 绕过所有代理配置，测裸链路
        $r = Invoke-Git -GitArgs @('-c', 'http.proxy=', '-c', 'https.proxy=', 'ls-remote', '--heads', 'https://github.com/git/git.git', 'HEAD') -Timeout $Timeout
        $label = 'direct'
    }
    else {
        # 用仓库真实配置（含代理、remote），等价于用户真正执行 git pull/push
        $r = Invoke-Git -GitArgs @('-C', $WorkDir, 'ls-remote', '--heads', 'origin') -Timeout $Timeout
        $label = 'config'
    }
    $sw.Stop()
    $msg = [string]((($r.StdErr + $r.StdOut) -split "`r?`n" | Where-Object { $_ } | Select-Object -First 1))
    $authIssue = [bool]($msg -match 'could not read Username|Authentication failed|terminal prompts disabled|Cannot prompt because user interactivity|Permission denied|Invalid username or password|password authentication was removed')
    return [pscustomobject]@{
        Mode     = $label
        Ok       = ($r.ExitCode -eq 0)
        ExitCode = $r.ExitCode
        Ms       = [int]$sw.Elapsed.TotalMilliseconds
        AuthOnly = $authIssue
        Message  = $msg
    }
}

function Get-GitRemoteState {
    param([string]$WorkDir)
    $url = (Invoke-Git -GitArgs @('-C', $WorkDir, 'remote', 'get-url', 'origin') -Timeout 10).StdOut.Trim()
    $branch = (Invoke-Git -GitArgs @('-C', $WorkDir, 'rev-parse', '--abbrev-ref', 'HEAD') -Timeout 10).StdOut.Trim()
    $ahead = ''
    $st = Invoke-Git -GitArgs @('-C', $WorkDir, 'status', '-sb', '--porcelain=2', '--branch') -Timeout 15
    foreach ($line in ($st.StdOut -split "`r?`n")) {
        if ($line -match '^# branch\.ab \+(\d+) -(\d+)') { $ahead = "+$($matches[1])/-$($matches[2])" }
    }
    return [pscustomobject]@{ Url = $url; Branch = $branch; Divergence = $ahead }
}

# ---------------------------------------------------------------- hosts 写入（需管理员）
function Get-HostsBlockLines {
    param([object[]]$Entries)
    $lines = New-Object System.Collections.Generic.List[string]
    $lines.Add("# >>> $($script:BACKUP_TAG) >>>")
    foreach ($e in $Entries) {
        $lines.Add(("{0}`t{1}" -f $e.ip, $e.host))
    }
    $lines.Add("# <<< $($script:BACKUP_TAG) <<<")
    return $lines
}

function Remove-HostsBlock {
    param([string[]]$AllLines)
    $out = New-Object System.Collections.Generic.List[string]
    $inside = $false
    foreach ($l in $AllLines) {
        if ($l -match [regex]::Escape("# >>> $($script:BACKUP_TAG)")) { $inside = $true; continue }
        if ($l -match [regex]::Escape("# <<< $($script:BACKUP_TAG)")) { $inside = $false; continue }
        if (-not $inside) { $out.Add($l) }
    }
    return $out
}

function Invoke-ElevatedHostsWrite {
    param([object[]]$Entries)
    $tmp = Join-Path $env:TEMP ("gitdoctor-hosts-{0}.json" -f ([guid]::NewGuid().ToString('N')))
    $payload = @{ entries = $Entries } | ConvertTo-Json -Depth 4
    Set-Content -LiteralPath $tmp -Value $payload -Encoding UTF8
    try {
        $psExe = (Get-Process -Id $PID).Path
        $argList = @('-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', "`"$PSCommandPath`"", '-ApplyHosts', "`"$tmp`"")
        $proc = Start-Process -FilePath $psExe -ArgumentList $argList -Verb RunAs -Wait -PassThru -ErrorAction Stop
        Start-Sleep -Milliseconds 300
    }
    catch {
        Write-Warn "提权被取消或失败：$($_.Exception.Message)"
        Remove-Item -LiteralPath $tmp -Force -ErrorAction SilentlyContinue
        return $false
    }
    $ok = (Get-Content -LiteralPath $script:HostsPath -Raw -ErrorAction SilentlyContinue) -match [regex]::Escape("# >>> $($script:BACKUP_TAG)")
    Remove-Item -LiteralPath $tmp -Force -ErrorAction SilentlyContinue
    return [bool]$ok
}

function Invoke-ApplyHosts {
    param([string]$PayloadPath)
    $data = Get-Content -LiteralPath $PayloadPath -Raw -Encoding UTF8 | ConvertFrom-Json
    $entries = @($data.entries)
    $all = [System.IO.File]::ReadAllLines($script:HostsPath)
    $cleaned = Remove-HostsBlock -AllLines $all
    $block = Get-HostsBlockLines -Entries $entries
    $final = New-Object System.Collections.Generic.List[string]
    foreach ($l in $cleaned) { $final.Add($l) }
    foreach ($l in $block) { $final.Add($l) }
    $enc = New-Object System.Text.UTF8Encoding($false)
    [System.IO.File]::WriteAllLines($script:HostsPath, $final.ToArray(), $enc)
    # 刷新 DNS 缓存
    try { & ipconfig /flushdns | Out-Null } catch { }
    exit 0
}

# ---------------------------------------------------------------- 修复动作
function Clear-DeadProxy {
    param([string]$WorkDir, [object[]]$ProxyRows, [bool]$UseGlobal)
    $changed = @()
    foreach ($row in $ProxyRows) {
        if ($row.Source -ne 'git-config') { continue }
        if ($row.Alive) { continue }
        $m = [regex]::Match($row.Detail, '^(?<prefix>[a-z]+:[^	]*)	(?<key>[^=]+)=')
        if (-not $m.Success) { continue }
        $file = $m.Groups['prefix'].Value
        $key = $m.Groups['key'].Value
        $scopeArg = @()
        if ($file -match '(?i)\.git[/\\]config$') {
            $scopeArg = @('--local')
        }
        elseif ($file -match '(?i)\.gitconfig$') {
            $scopeArg = @('--global')
        }
        else { $scopeArg = @('--system') }
        $r = Invoke-Git -GitArgs (@('-C', $WorkDir, 'config') + $scopeArg + @('--unset-all', $key)) -Timeout 10
        if ($r.ExitCode -eq 0) {
            $changed += "$key ($($scopeArg[0]))"
            Add-StateEntry 'proxy' ([pscustomobject]@{ scope = ($scopeArg -join ''); key = $key; value = $row.Value })
        }
        else {
            Write-Warn "清除 $key 失败（$($scopeArg[0])）：$($r.StdErr.Trim())"
        }
    }
    return $changed
}

function Apply-Proxy {
    param([string]$WorkDir, [string]$ProxyUrl, [bool]$UseGlobal)
    $scope = if ($UseGlobal) { '--global' } else { '--local' }
    $null = Invoke-Git -GitArgs @('-C', $WorkDir, 'config', $scope, '--replace-all', 'http.proxy', $ProxyUrl) -Timeout 10
    $null = Invoke-Git -GitArgs @('-C', $WorkDir, 'config', $scope, '--replace-all', 'https.proxy', $ProxyUrl) -Timeout 10
    Add-StateEntry 'proxy' ([pscustomobject]@{ scope = $scope; key = 'http.proxy'; value = $ProxyUrl })
    return $true
}

function Apply-HostsFix {
    param([object]$Net)
    $targets = @('github.com', 'api.github.com', 'codeload.github.com', 'raw.githubusercontent.com',
        'objects.githubusercontent.com', 'gist.github.com', 'github.githubassets.com', 'avatars.githubusercontent.com')
    $builtin = @{
        'github.com'                     = @('20.205.243.166', '140.82.112.3', '140.82.113.3', '140.82.114.3', '140.82.121.3')
        'api.github.com'                 = @('20.205.243.168', '140.82.112.6')
        'codeload.github.com'            = @('20.205.243.165', '140.82.112.9')
        'raw.githubusercontent.com'      = @('185.199.108.133', '185.199.109.133', '185.199.110.133', '185.199.111.133')
        'objects.githubusercontent.com'  = @('185.199.108.133', '185.199.109.133', '185.199.110.133', '185.199.111.133')
        'gist.github.com'                = @('20.205.243.166', '140.82.112.3')
        'github.githubassets.com'        = @('185.199.108.154', '185.199.109.154', '185.199.110.154', '185.199.111.154')
        'avatars.githubusercontent.com'  = @('185.199.108.133', '185.199.109.133')
    }
    $entries = @()
    foreach ($t in $targets) {
        $ips = @(Resolve-Doh $t)
        if ($ips.Count -eq 0) { $ips = @($builtin[$t]) }
        $best = $null
        $bestMs = 999999
        foreach ($ip in $ips) {
            $ms = Test-Tcp -TargetHost $ip -Port 443 -TimeoutMs 2000
            if ($null -ne $ms -and $ms -lt $bestMs) { $bestMs = $ms; $best = $ip }
        }
        if ($best) { $entries += [pscustomobject]@{ host = $t; ip = $best } }
        else { Write-Warn "$t 没有可用 IP，跳过" }
    }
    if ($entries.Count -eq 0) { return $false }
    Write-Info ("将写入 {0} 条 hosts 记录，需要管理员权限（会弹 UAC）" -f $entries.Count)
    $ok = Invoke-ElevatedHostsWrite -Entries $entries
    if ($ok) {
        foreach ($e in $entries) { Add-StateEntry 'hosts' $e }
    }
    return $ok
}

function Apply-SshFix {
    param([string]$WorkDir, [string]$RemoteUrl)
    $sshDir = Join-Path $env:USERPROFILE '.ssh'
    if (-not (Test-Path -LiteralPath $sshDir)) { New-Item -ItemType Directory -Path $sshDir -Force | Out-Null }
    $keyPath = Join-Path $sshDir 'id_ed25519'
    $created = $false
    if (-not (Test-Path -LiteralPath $keyPath)) {
        $email = (Invoke-Git -GitArgs @('-C', $WorkDir, 'config', '--get', 'user.email') -Timeout 8).StdOut.Trim()
        if (-not $email) { $email = "$env:USERNAME@$env:COMPUTERNAME" }
        $sshKeygen = (Get-Command ssh-keygen.exe -ErrorAction SilentlyContinue).Source
        if (-not $sshKeygen) { $sshKeygen = 'ssh-keygen.exe' }
        & $sshKeygen -t ed25519 -f $keyPath -N '""' -C $email -q 2>&1 | Out-Null
        if (-not (Test-Path -LiteralPath $keyPath)) { Write-Bad 'ssh-keygen 失败，无法生成密钥'; return $false }
        $created = $true
        Add-StateEntry 'sshKey' ([pscustomobject]@{ path = $keyPath; created = $true })
    }
    $cfgPath = Join-Path $sshDir 'config'
    $marker = '# >>> git-doctor >>>'
    $existing = ''
    if (Test-Path -LiteralPath $cfgPath) { $existing = Get-Content -LiteralPath $cfgPath -Raw }
    if ($existing -notmatch [regex]::Escape($marker)) {
        $block = "`r`n$marker`r`nHost github.com`r`n    HostName ssh.github.com`r`n    Port 443`r`n    User git`r`n    ServerAliveInterval 30`r`n# <<< git-doctor <<<`r`n"
        # 必须无 BOM，否则 ssh 会把 BOM 当成关键字
        $utf8NoBom = New-Object System.Text.UTF8Encoding($false)
        [System.IO.File]::AppendAllText($cfgPath, $block, $utf8NoBom)
    }
    $newUrl = $RemoteUrl
    if ($RemoteUrl -match 'github\.com[:/](?<slug>[^/]+/[^/]+?)(?:\.git)?$') {
        $newUrl = "git@github.com:$($matches['slug']).git"
    }
    $prevEap = $ErrorActionPreference
    $ErrorActionPreference = 'Continue'
    $test = ''
    try {
        $test = (& ssh -o StrictHostKeyChecking=accept-new -o ConnectTimeout=15 -o BatchMode=yes -p 443 -T git@ssh.github.com 2>&1 | Out-String)
    }
    catch { $test = "$($_.Exception.Message)" }
    finally { $ErrorActionPreference = $prevEap }
    $authOk = ($test -match 'successfully authenticated')
    $pub = ''
    if (Test-Path -LiteralPath "$keyPath.pub") { $pub = (Get-Content -LiteralPath "$keyPath.pub" -Raw).Trim() }

    # 只有在认证通过时才切换 remote，避免把仓库改成不可用状态
    if ($authOk -and $newUrl -ne $RemoteUrl) {
        $old = (Invoke-Git -GitArgs @('-C', $WorkDir, 'remote', 'get-url', 'origin') -Timeout 8).StdOut.Trim()
        Add-StateEntry 'remote' ([pscustomobject]@{ old = $old; new = $newUrl })
        $null = Invoke-Git -GitArgs @('-C', $WorkDir, 'remote', 'set-url', 'origin', $newUrl) -Timeout 8
    }
    return [pscustomobject]@{ AuthOk = $authOk; PublicKey = $pub; Created = $created; RemoteUrl = $(if ($authOk) { $newUrl } else { $RemoteUrl }); SshOutput = [string]$test }
}

function Apply-MirrorFix {
    param([string]$WorkDir, [string]$RemoteUrl)
    if ($RemoteUrl -match '^https://github\.com/(?<slug>.+)$') {
        $slug = $matches['slug']
        $newUrl = "https://ghfast.top/https://github.com/$slug"
        $old = (Invoke-Git -GitArgs @('-C', $WorkDir, 'remote', 'get-url', 'origin') -Timeout 8).StdOut.Trim()
        Add-StateEntry 'remote' ([pscustomobject]@{ old = $old; new = $newUrl })
        $null = Invoke-Git -GitArgs @('-C', $WorkDir, 'remote', 'set-url', 'origin', $newUrl) -Timeout 8
        return [pscustomobject]@{ Ok = $true; RemoteUrl = $newUrl; Note = '镜像仅支持公开仓库的 fetch，push 仍需代理或 SSH' }
    }
    return [pscustomobject]@{ Ok = $false; RemoteUrl = $RemoteUrl; Note = '当前 remote 不是 https://github.com/ 形式' }
}

function Undo-All {
    param([string]$WorkDir)
    $st = Read-State
    $done = @()

    if (@($st.remote).Count -gt 0) {
        foreach ($r in @($st.remote)) {
            if ($r.old) {
                $null = Invoke-Git -GitArgs @('-C', $WorkDir, 'remote', 'set-url', 'origin', $r.old) -Timeout 8
                $done += "remote 还原为 $($r.old)"
            }
        }
    }

    if (@($st.proxy).Count -gt 0) {
        foreach ($p in @($st.proxy)) {
            $scope = if ($p.scope) { $p.scope } else { '--local' }
            $null = Invoke-Git -GitArgs @('-C', $WorkDir, 'config', $scope, '--unset-all', $p.key) -Timeout 8
            $done += "移除 $scope $($p.key)"
        }
    }

    if (@($st.hosts).Count -gt 0 -and (Test-Path -LiteralPath $script:HostsPath)) {
        $content = Get-Content -LiteralPath $script:HostsPath -Raw -ErrorAction SilentlyContinue
        if ($content -match [regex]::Escape("# >>> $($script:BACKUP_TAG)")) {
            $tmp = Join-Path $env:TEMP ("gitdoctor-clean-{0}.json" -f ([guid]::NewGuid().ToString('N')))
            @{ entries = @() } | ConvertTo-Json | Set-Content -LiteralPath $tmp -Encoding UTF8
            try {
                $psExe = (Get-Process -Id $PID).Path
                $argList = @('-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', "`"$PSCommandPath`"", '-ApplyHosts', "`"$tmp`"")
                Start-Process -FilePath $psExe -ArgumentList $argList -Verb RunAs -Wait -ErrorAction Stop
                $done += 'hosts 块已移除'
            }
            catch { Write-Warn 'hosts 还原需要管理员权限，已跳过' }
            Remove-Item -LiteralPath $tmp -Force -ErrorAction SilentlyContinue
        }
    }

    if (Test-Path -LiteralPath $script:StateFile) { Remove-Item -LiteralPath $script:StateFile -Force -ErrorAction SilentlyContinue }
    return $done
}

# ---------------------------------------------------------------- 主流程：内部模式
if ($ApplyHosts) {
    Invoke-ApplyHosts -PayloadPath $ApplyHosts
    exit 0
}

# ---------------------------------------------------------------- 主流程
if (-not $Json) {
    Write-Host ''
    if ($NoColor) { Write-Host 'git-doctor  |  Git 连接诊断与修复' } else { Write-Host 'git-doctor  |  Git 连接诊断与修复' -ForegroundColor White }
}

$script:GitExe = Get-GitExe
if (-not $script:GitExe) {
    Write-Bad '没有找到 git.exe（Git for Windows / MinGit 都未安装或不在常见路径）'
    Write-Info '安装 Git for Windows 后重试：https://git-scm.com/download/win'
    if ($Json) { @{ error = 'git-not-found' } | ConvertTo-Json -Depth 3 }
    exit 2
}
$gitVersion = (& $script:GitExe --version) -replace '^git version ', ''
Write-Ok "git: $($script:GitExe)  ($gitVersion)"

$gitDir = Split-Path -Parent $script:GitExe
if (($env:Path -split ';') -notcontains $gitDir) {
    $env:Path = "$gitDir;$env:Path"
    Write-Info "已把 $gitDir 临时加入本次会话 PATH"
}

if (-not $Repo) { $Repo = (Get-Location).Path }
if (-not (Test-Path -LiteralPath $Repo)) {
    Write-Bad "路径不存在：$Repo"
    exit 2
}
$Repo = (Resolve-Path -LiteralPath $Repo).Path
if (-not (Test-Path -LiteralPath (Join-Path $Repo '.git'))) {
    # 允许传入仓库子目录
    $probe = Invoke-Git -GitArgs @('-C', $Repo, 'rev-parse', '--show-toplevel') -Timeout 8
    if ($probe.ExitCode -ne 0) {
        Write-Bad "$Repo 不是 git 仓库（也找不到 .git）"
        exit 2
    }
    $Repo = $probe.StdOut.Trim()
}

$remoteState = Get-GitRemoteState -WorkDir $Repo
Write-Ok "仓库: $Repo"
Write-Info "remote: $($remoteState.Url)   branch: $($remoteState.Branch)   divergence: $($remoteState.Divergence)"
$script:RepoRoot = $Repo

# ---- 代理诊断
Write-Title '代理配置'
$proxyRows = @(Get-ProxyDiagnosis -WorkDir $Repo)
$deadProxies = @($proxyRows | Where-Object { -not $_.Alive })
$aliveProxies = @($proxyRows | Where-Object { $_.Alive })
if ($proxyRows.Count -eq 0) {
    Write-Info '未发现任何代理配置（git / 环境变量 / 系统）'
}
foreach ($row in $proxyRows) {
    $line = "[$($row.Source)] " + ($row.Detail -replace "`t", "  ")
    if ($row.Alive) { Write-Ok "$line  → $($row.Target) 存活 ($($row.Latency)ms)" }
    else { Write-Bad "$line  → $($row.Target) 不可连接（失效）" }
}

# ---- 凭据
$credHelper = (Invoke-Git -GitArgs @('-C', $Repo, 'config', '--get', 'credential.helper') -Timeout 8).StdOut.Trim()
if ($remoteState.Url -match '^https://' -and -not $credHelper) {
    Write-Title '凭据'
    Write-Warn '未配置 credential.helper，HTTPS 推送时会要求输入用户名和 Token'
    Write-Info '建议：git config --global credential.helper manager-core（或 store）'
}
# ---- 链路实测（先做，后面的网络判定以它为准）
Write-Title '链路实测'
$linkDirect = Get-LinkProbe -Timeout $TimeoutSec -Direct
if ($linkDirect.Ok) { Write-Ok "裸链路可达 github.com（$($linkDirect.Ms)ms）" }
else { Write-Warn "裸链路不通：$($linkDirect.Message)" }

$link = Get-LinkProbe -Timeout $TimeoutSec -WorkDir $Repo
$linkOk = $link.Ok -or $link.AuthOnly
if ($link.Ok) { Write-Ok "仓库实际连接正常（$($link.Ms)ms）" }
elseif ($link.AuthOnly) { Write-Warn "链路已通，但认证未通过：$($link.Message)" }
else { Write-Bad "仓库连不上：$($link.Message)" }

# ---- 网络诊断
Write-Title 'DNS 与网络'
$net = Get-NetworkDiagnosis
if ($net.SystemDns.Count -gt 0) { Write-Info "系统 DNS github.com → $($net.SystemDns -join ', ')" }
if ($net.DohDns.Count -gt 0) { Write-Info "DoH 多源解析 → $($net.DohDns -join ', ')（可能混有污染项，以证书校验为准）" }
if ($net.DnsPoisoned) {
    if ($linkOk) { Write-Warn '系统 DNS 结果不理想，但 git 实际链路可用（可能已走缓存/其它入口）' }
    else { Write-Bad 'DNS 污染：系统解析到的 IP 全部不通或证书不是 GitHub 的' }
}
else { Write-Ok '系统解析可用（证书校验通过）' }

$goodIps = @($net.GoodIps)
if ($goodIps.Count -gt 0) {
    Write-Ok ("可用入口（证书校验通过）: " + (($goodIps | Select-Object -First 4 | ForEach-Object { "$($_.Ip) $($_.Latency)ms" }) -join ' / '))
}
elseif ($linkOk) { Write-Warn '候选 IP 未通过证书校验，但 git 实际链路可用' }
else { Write-Bad '没有任何候选 IP 能完成 GitHub 证书校验' }

if ($null -ne $net.Ssh443) { Write-Ok "SSH over 443（ssh.github.com:443）可达 $($net.Ssh443)ms" }
else { Write-Bad 'SSH over 443 不可达' }

# ---- 汇总
$rootCause = @()
if ($linkOk) {
    if ($deadProxies.Count -gt 0) { $rootCause += "存在失效代理（$($deadProxies[0].Target)），但当前链路已通" }
    else { $rootCause += '连接正常' }
}
else {
    if ($deadProxies.Count -gt 0) { $rootCause += "存在失效代理（$($deadProxies[0].Target)）" }
    if ($net.DnsPoisoned) { $rootCause += 'github.com 被 DNS 污染' }
    if ($rootCause.Count -eq 0) { $rootCause += '网络不可达（IP 443 不通）' }
}

Write-Title '结论'
Write-Info ("根因：" + ($rootCause -join '；'))
if ($deadProxies.Count -gt 0) { Write-Info ("建议：清除 " + (($deadProxies | ForEach-Object { $_.Detail -replace "`t", "  " }) -join ' , ')) }
if (-not $linkOk -and $net.DnsPoisoned) { Write-Info '建议：写入可用 IP 到 hosts（需管理员），或改用 SSH 443 通道' }
if ($aliveProxies.Count -gt 0) { Write-Info ("建议：直接复用存活代理 " + $aliveProxies[0].Value) }

$script:Report = [ordered]@{
    git         = $script:GitExe
    version     = $gitVersion
    repo        = $Repo
    remote      = $remoteState.Url
    branch      = $remoteState.Branch
    proxies     = $proxyRows
    dns         = @{ system = $net.SystemDns; doh = $net.DohDns; poisoned = $net.DnsPoisoned }
    ips         = $net.Candidates
    ssh443      = $net.Ssh443
    link        = $link
    rootCause   = $rootCause
    actions     = @()
}

# ---- 手动设置代理
if ($SetProxy) {
    Write-Title '设置代理'
    if ($SetProxy -eq 'off' -or $SetProxy -eq 'none') {
        $scope = if ($Global) { '--global' } else { '--local' }
        $null = Invoke-Git -GitArgs @('-C', $Repo, 'config', $scope, '--unset-all', 'http.proxy') -Timeout 8
        $null = Invoke-Git -GitArgs @('-C', $Repo, 'config', $scope, '--unset-all', 'https.proxy') -Timeout 8
        Write-Ok "已清除 $scope 的 http.proxy / https.proxy"
    }
    else {
        $ep = Get-ProxyEndpoint $SetProxy
        if (-not $ep) { Write-Bad "代理地址无法解析：$SetProxy"; exit 3 }
        $ms = Test-Tcp -TargetHost $ep.TargetHost -Port $ep.Port -TimeoutMs 3000
        if ($null -eq $ms) { Write-Bad "$($ep.TargetHost):$($ep.Port) 连不上，仍会写入配置" } else { Write-Ok "$($ep.TargetHost):$($ep.Port) 存活 $($ms)ms" }
        Apply-Proxy -WorkDir $Repo -ProxyUrl $SetProxy -UseGlobal:$Global | Out-Null
        $scopeName = if ($Global) { '全局' } else { '当前仓库' }
        Write-Ok "已写入 ${scopeName} http.proxy / https.proxy = $SetProxy"
    }
    $verify = Get-LinkProbe -Timeout $TimeoutSec -WorkDir $Repo
    if ($verify.Ok) { Write-Ok '验证通过：仓库能正常访问 origin' }
    elseif ($verify.AuthOnly) { Write-Warn "链路已通，需处理认证：$($verify.Message)" }
    else { Write-Bad "验证失败：$($verify.Message)" }
    $script:Report.actions += "set-proxy:$SetProxy"
}

# ---- 清理
if ($Clean) {
    Write-Title '撤销改动'
    $done = Undo-All -WorkDir $Repo
    if ($done.Count -eq 0) { Write-Info '没有需要撤销的记录' }
    foreach ($d in $done) { Write-Ok $d }
    $script:Report.actions += 'clean'
}

# ---- 修复
if ($Fix) {
    Write-Title "修复（策略 $Mode）"

    if (-not $Global) { Write-Info '改动范围：当前仓库 .git/config（加 -Global 可改全局）' }

    # 1) 清死代理
    $cleared = Clear-DeadProxy -WorkDir $Repo -ProxyRows $proxyRows -UseGlobal:$Global
    foreach ($c in $cleared) { Write-Ok "已移除失效配置 $c" }
    if ($cleared.Count -gt 0) { $script:Report.actions += "clear-dead-proxy:$($cleared -join ',')" }

    $strategy = $Mode
    if ($strategy -eq 'Auto') {
        if ($cleared.Count -gt 0) {
            # 清掉失效代理后按裸链路重测，避免被私有仓库的认证问题误判
            $after = Get-LinkProbe -Timeout $TimeoutSec -Direct
            if ($after.Ok) {
                Write-Ok '清除失效代理后链路已恢复'
                $linkDirect = $after
                $strategy = 'None'
            }
        }
        if ($strategy -eq 'Auto') {
            if ($linkOk -or $linkDirect.Ok) { $strategy = 'None' }
            elseif ($aliveProxies.Count -gt 0) { $strategy = 'Proxy' }
            elseif ($net.DnsPoisoned -or @($net.GoodIps).Count -gt 0) { $strategy = 'Hosts' }
            elseif (Test-Path -LiteralPath "$env:USERPROFILE\.ssh\id_ed25519") { $strategy = 'Ssh' }
            else { $strategy = 'Hosts' }
        }
    }
    Write-Info "选定通道：$strategy"

    $success = $false
    switch ($strategy) {
        'None' {
            Write-Ok '当前链路已正常，未做任何改动'
            $success = $true
            $script:Report.actions += 'fix:none'
        }
        'Proxy' {
            if ($aliveProxies.Count -eq 0) {
                Write-Bad '没有存活的代理，无法使用 Proxy 策略'
            }
            else {
                $p = $aliveProxies[0].Value
                Apply-Proxy -WorkDir $Repo -ProxyUrl $p -UseGlobal:$Global | Out-Null
                Write-Ok "已设置代理 $p"
                $success = $true
            }
        }
        'Hosts' {
            $ok = Apply-HostsFix -Net $net
            if ($ok) {
                Write-Ok 'hosts 已更新（github.com 等域名指向可用 IP）'
                $success = $true
            }
        }
        'Ssh' {
            $r = Apply-SshFix -WorkDir $Repo -RemoteUrl $remoteState.Url
            if ($r.AuthOk) {
                Write-Ok "SSH 认证成功，remote 已切到 $($r.RemoteUrl)"
                $success = $true
            }
            else {
                Write-Warn 'SSH 通道已配置，但公钥还没加到 GitHub 账号'
                Write-Info "公钥文件：$env:USERPROFILE\.ssh\id_ed25519.pub"
                if ($r.PublicKey) {
                    Write-Host ''
                    if (-not $Json) { Write-Host $r.PublicKey -ForegroundColor White }
                    Write-Host ''
                }
                Write-Info '把上面整行贴到 https://github.com/settings/keys （New SSH key），再重跑本工具 -Fix -Mode Ssh'
                $script:Report.publicKey = $r.PublicKey
            }
        }
        'Mirror' {
            $r = Apply-MirrorFix -WorkDir $Repo -RemoteUrl $remoteState.Url
            if ($r.Ok) {
                Write-Ok "remote 已切到镜像 $($r.RemoteUrl)"
                Write-Info $r.Note
                $success = $true
            }
            else { Write-Bad $r.Note }
        }
    }

    # 2) 验证
    if ($success) {
        Write-Title '验证'
        $verify = Get-LinkProbe -Timeout $TimeoutSec -WorkDir $Repo
        if ($verify.Ok) {
            Write-Ok '仓库能正常访问 origin'
            $script:Report.actions += "fix:$strategy:ok"
        }
        elseif ($verify.AuthOnly) {
            Write-Warn "链路已通，需处理认证：$($verify.Message)"
            Write-Info '配置一次凭据即可，例如：git config --global credential.helper manager-core'
            $script:Report.actions += "fix:$strategy:link-ok-auth-missing"
        }
        else {
            Write-Bad "验证失败：$($verify.Message)"
            $script:Report.actions += "fix:$strategy:failed"
            if ($strategy -ne 'Ssh' -and ($null -ne $net.Ssh443)) {
                Write-Info '可尝试：-Fix -Mode Ssh（走 ssh.github.com:443）'
            }
            if ($strategy -ne 'Mirror') {
                Write-Info '公开仓库可尝试：-Fix -Mode Mirror'
            }
        }
    }
}

if (-not $Fix -and -not $Clean -and -not $SetProxy) {
    Write-Title '下一步'
    if ($link.Ok) {
        Write-Info '连接已正常，无需处理。'
    }
    else {
        Write-Info '自动修复： .\git-doctor.ps1 -Fix'
        Write-Info '指定代理： .\git-doctor.ps1 -SetProxy http://127.0.0.1:7890'
        Write-Info '走 SSH ： .\git-doctor.ps1 -Fix -Mode Ssh'
        Write-Info '撤销改动： .\git-doctor.ps1 -Clean'
    }
}

if ($Json) {
    $script:Report | ConvertTo-Json -Depth 8
}
