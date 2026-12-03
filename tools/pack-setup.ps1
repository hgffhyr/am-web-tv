# Repack build\payload.gz from build\pack, then build the installer exe.
# payload format: GZip( int32 indexLen + UTF8("rel/path|bytes\n"...) + file bytes )
Add-Type -AssemblyName System.IO.Compression
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
if (-not $root) { $root = (Get-Location).Path }
$pack = Join-Path $root 'build\pack'
$payload = Join-Path $root 'build\payload.gz'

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
