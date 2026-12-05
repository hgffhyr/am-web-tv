param(
  [string]$Root = (Split-Path -Parent $PSScriptRoot),
  [string]$OutDir = (Join-Path (Split-Path -Parent $PSScriptRoot) 'build')
)

$ErrorActionPreference = 'Stop'
$pack = Join-Path $OutDir 'pack'
$zip = Join-Path $OutDir 'payload.zip'
$setup = Join-Path $OutDir 'AM-TV-Setup.exe'

if (Test-Path $pack) { Remove-Item $pack -Recurse -Force }
New-Item -ItemType Directory -Path $pack -Force | Out-Null

$rootFiles = @(
  'AM-TV.exe', 'node.exe', 'server.js', 'video.js',
  'appletv-source.js', 'appletv-adscan.js', 'app.ico',
  'README.md', 'start.bat', 'stop.bat', 'launch.bat', 'launch.vbs', 'find-node.bat',
  'Microsoft.Web.WebView2.Core.dll',
  'Microsoft.Web.WebView2.WinForms.dll',
  'WebView2Loader.dll'
)

foreach ($name in $rootFiles) {
  $src = Join-Path $Root $name
  if (Test-Path $src) {
    Copy-Item $src (Join-Path $pack $name) -Force
  } else {
    Write-Host "[skip] $name not found"
  }
}

$splash = Join-Path $OutDir 'splash.png'
if (Test-Path $splash) { Copy-Item $splash (Join-Path $pack 'splash.png') -Force }

foreach ($dir in @('public', 'netease', 'tools', 'data')) {
  $src = Join-Path $Root $dir
  if (-not (Test-Path $src)) { Write-Host "[skip] $dir not found"; continue }
  & robocopy $src (Join-Path $pack $dir) /E /NFL /NDL /NJH /NJS /NP | Out-Null
  if ($LASTEXITCODE -ge 8) { throw "copy $dir failed (robocopy $LASTEXITCODE)" }
}

# Never ship login cookies / local play state.
Remove-Item (Join-Path $pack 'data\phone-token') -Force -ErrorAction SilentlyContinue
Remove-Item (Join-Path $pack 'data\now-playing.json') -Force -ErrorAction SilentlyContinue

Get-ChildItem $Root -File -Filter 'module_*_contract.md' | ForEach-Object {
  Copy-Item $_.FullName (Join-Path $pack $_.Name) -Force
}

$notes = @(
  'Aerial TV 安装说明',
  '================',
  '',
  '双击 AM-TV-Setup.exe，默认安装到：',
  '%LOCALAPPDATA%\Programs\AM-TV',
  '',
  '安装完成后桌面会出现「Aerial TV」快捷方式。首次启动会启动本地服务（默认端口 8787）。',
  '',
  '系统要求',
  '- Windows 10 / 11 64 位',
  '- WebView2 Runtime：Windows 11 通常自带；Windows 10 若无法启动，请安装 Microsoft Edge WebView2 Runtime。',
  '- 音乐页需要登录网易云账号；安装包不包含登录 Cookie。',
  '',
  '卸载',
  '退出 Aerial TV，删除安装目录和桌面快捷方式即可。'
) -join [Environment]::NewLine
$notesPath = Join-Path $pack '安装说明.txt'
[System.IO.File]::WriteAllText($notesPath, $notes, (New-Object System.Text.UTF8Encoding($true)))

if (Test-Path $zip) { Remove-Item $zip -Force }
Add-Type -AssemblyName System.IO.Compression.FileSystem
[System.IO.Compression.ZipFile]::CreateFromDirectory(
  $pack,
  $zip,
  [System.IO.Compression.CompressionLevel]::Optimal,
  $false
)

$csc = 'C:\Windows\Microsoft.NET\Framework64\v4.0.30319\csc.exe'
if (-not (Test-Path $csc)) { throw "csc.exe not found: $csc" }
$icon = Join-Path $Root 'app.ico'
$setupSource = Join-Path $OutDir 'setup.cs'

& $csc /nologo /target:winexe "/out:$setup" "/win32icon:$icon" "/resource:$zip,payload.zip" $setupSource `
  /r:System.dll /r:System.Core.dll /r:System.Drawing.dll /r:System.Windows.Forms.dll `
  /r:System.IO.Compression.dll /r:System.IO.Compression.FileSystem.dll `
  /r:Microsoft.CSharp.dll
if ($LASTEXITCODE -ne 0) { throw "csc failed: $LASTEXITCODE" }

$packInfo = Get-ChildItem $pack -Recurse -File | Measure-Object Length -Sum
$exeInfo = Get-Item $setup
Write-Host ("payload: {0} files, {1:N1} MB" -f $packInfo.Count, ($packInfo.Sum / 1MB))
Write-Host ("installer: {0} ({1:N1} MB)" -f $exeInfo.FullName, ($exeInfo.Length / 1MB))
