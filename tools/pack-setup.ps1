# Repack build\payload.gz from build\pack, then build the installer exe.
# payload format: GZip( int32 indexLen + UTF8("rel/path|bytes\n"...) + file bytes )
Add-Type -AssemblyName System.IO.Compression
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
if (-not $root) { $root = (Get-Location).Path }
$pack = Join-Path $root 'build\pack'
$payload = Join-Path $root 'build\payload.gz'

# --- 1) 同步运行时代码 ---
Copy-Item (Join-Path $root 'build\AM-TV.exe') (Join-Path $pack 'AM-TV.exe') -Force
Copy-Item (Join-Path $root 'app.ico') (Join-Path $pack 'app.ico') -Force
Copy-Item (Join-Path $root 'build\splash.png') (Join-Path $pack 'splash.png') -Force
# 后端也必须在装包里（以前漏了，改了 server.js 装出来还是旧逻辑）
Copy-Item (Join-Path $root 'server.js') (Join-Path $pack 'server.js') -Force
Copy-Item (Join-Path $root 'video.js') (Join-Path $pack 'video.js') -Force
foreach ($dll in @('Microsoft.Web.WebView2.Core.dll','Microsoft.Web.WebView2.WinForms.dll','WebView2Loader.dll')) {
  Copy-Item (Join-Path $root "build\lib\$dll") (Join-Path $pack $dll) -Force
}
$toolsDst = Join-Path $pack 'tools'
Get-ChildItem (Join-Path $root 'tools') -File | Where-Object { @('.ps1', '.cs') -contains $_.Extension } | ForEach-Object {
  Copy-Item $_.FullName (Join-Path $toolsDst $_.Name) -Force
}
Get-ChildItem $root -File -Filter 'module_*_contract.md' | ForEach-Object {
  Copy-Item $_.FullName (Join-Path $pack $_.Name) -Force
}
# 页面资源整目录镜像（以前漏了这段，导致改了 public 但安装包里还是旧的）
robocopy (Join-Path $root 'public') (Join-Path $pack 'public') /MIR /NFL /NDL /NJH /NJS /NP | Out-Null
if ($LASTEXITCODE -ge 8) { throw "robocopy public failed: $LASTEXITCODE" }
$global:LASTEXITCODE = 0

# 校验：源和 pack 里的关键文件必须一致，否则装出来就是旧逻辑
foreach ($k in @('server.js', 'public\app.js', 'public\style.css')) {
  $a = Get-Item (Join-Path $root $k) -ErrorAction SilentlyContinue
  $b = Get-Item (Join-Path $pack $k) -ErrorAction SilentlyContinue
  if ($a -and $b -and $a.Length -ne $b.Length) { throw "pack 同步失败: $k ($($a.Length) vs $($b.Length))" }
}

# --- 2) 同步 WebView2 固定版运行时 ---
$rt = Get-ChildItem (Join-Path $root 'build\wv2rt') -Directory -ErrorAction SilentlyContinue |
      Where-Object { $_.Name -like 'Microsoft.WebView2.FixedVersionRuntime*' } | Select-Object -First 1
if ($rt) {
  $dstRt = Join-Path $pack 'WebView2Runtime'
  $stamp = Join-Path $dstRt 'msedgewebview2.exe'
  $srcExe = Join-Path $rt.FullName 'msedgewebview2.exe'
  if (-not (Test-Path $stamp) -or (Get-Item $srcExe).LastWriteTime -gt (Get-Item $stamp).LastWriteTime) {
    Write-Host "syncing webview2 runtime ..."
    if (Test-Path $dstRt) { Remove-Item $dstRt -Recurse -Force }
    & robocopy $rt.FullName $dstRt /E /NFL /NDL /NJH /NJS /NP | Out-Null
    # 裁剪：只留中英语言包，去掉 Copilot / 双引擎 / PDF 组件
    Get-ChildItem (Join-Path $dstRt 'locales') -File -ErrorAction SilentlyContinue |
      Where-Object { @('zh-CN.pak', 'en-US.pak') -notcontains $_.Name } | Remove-Item -Force
    foreach ($k in @('copilotapp.exe','mscopilot.exe','onnxruntime.dll','oneauth.dll','mip_core_gn.dll','dual_engine_adapter_x64.dll','dual_engine_adapter_x86.dll','mspdf.dll','msedge_proxy.exe')) {
      $f = Join-Path $dstRt $k
      if (Test-Path $f) { Remove-Item $f -Force }
    }
    $rs = Get-ChildItem $dstRt -Recurse -File | Measure-Object Length -Sum
    Write-Host ("runtime trimmed: {0} files, {1:N1} MB" -f $rs.Count, ($rs.Sum / 1MB))
  }
} else {
  Write-Host "WARN: build\wv2rt not found, installer will fall back to system WebView2 runtime"
}

# --- 3) 打 payload ---
$files = Get-ChildItem $pack -Recurse -File | Sort-Object FullName
$idx = New-Object System.Text.StringBuilder
foreach ($f in $files) {
  $rel = $f.FullName.Substring($pack.Length + 1).Replace('\', '/')
  [void]$idx.Append($rel).Append('|').Append($f.Length).Append("`n")
}
$idxBytes = [System.Text.Encoding]::UTF8.GetBytes($idx.ToString())

$fs = [System.IO.File]::Create($payload)
$gz = New-Object System.IO.Compression.GZipStream($fs, [System.IO.Compression.CompressionLevel]::Optimal)
$bw = New-Object System.IO.BinaryWriter($gz)
$bw.Write([int]$idxBytes.Length)
$bw.Write($idxBytes)
foreach ($f in $files) { $bw.Write([System.IO.File]::ReadAllBytes($f.FullName)) }
$bw.Flush(); $bw.Close(); $gz.Close(); $fs.Close()

"payload: {0} files, {1:N1} MB" -f $files.Count, ((Get-Item $payload).Length / 1MB)
