# 下载并准备 WebView2 固定版运行时（随安装包分发，不依赖系统 Edge）
# 用法：powershell -File tools\fetch-wv2.ps1
# 产物：build\wv2rt\<FixedVersionRuntime 目录>（已裁剪）
Add-Type -AssemblyName System.IO.Compression.FileSystem
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
if (-not $root) { $root = (Get-Location).Path }
$work = Join-Path $root 'build\wv2rt'
$cab = Join-Path $root 'build\wv2rt.cab'

# 版本号与下载地址来自 https://developer.microsoft.com/microsoft-edge/webview2/ 的固定版列表
$ver = '158.0.4370.45'
$url = 'https://msedge.sf.dl.delivery.mp.microsoft.com/filestreamingservice/files/4fe269a2-de5a-488b-b6a0-9d9a42d641b8/Microsoft.WebView2.FixedVersionRuntime.' + $ver + '.x64.cab'

$inner = Join-Path $work ("Microsoft.WebView2.FixedVersionRuntime." + $ver + ".x64")
if (-not (Test-Path (Join-Path $inner 'msedgewebview2.exe'))) {
  if (-not (Test-Path $cab)) {
    Write-Host "downloading $ver ..."
    & curl.exe -sL -o $cab $url
  }
  Write-Host "expanding ..."
  New-Item -ItemType Directory -Force $work | Out-Null
  & expand.exe $cab -F:* $work | Out-Null
}

# 裁剪：只留中英语言包，去掉 Copilot / 双引擎 / PDF 组件
Get-ChildItem (Join-Path $inner 'locales') -File -ErrorAction SilentlyContinue |
  Where-Object { $_.Name -notin @('zh-CN.pak', 'en-US.pak') } | Remove-Item -Force
foreach ($k in @('copilotapp.exe','mscopilot.exe','onnxruntime.dll','oneauth.dll','mip_core_gn.dll','dual_engine_adapter_x64.dll','dual_engine_adapter_x86.dll','mspdf.dll','msedge_proxy.exe')) {
  $f = Join-Path $inner $k
  if (Test-Path $f) { Remove-Item $f -Force }
}

$s = Get-ChildItem $inner -Recurse -File | Measure-Object Length -Sum
"webview2 runtime ready: $($s.Count) files, $([math]::Round($s.Sum/1MB,1)) MB -> $inner"
