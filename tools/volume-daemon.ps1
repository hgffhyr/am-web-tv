# 常驻音量服务：开一次，之后每行一条命令，延迟只有 IPC 级（毫秒）。
#   stdin:  "<id> get" / "<id> set 40" / "<id> mute 1" / "quit"
#   stdout: "<id>|{'ok':true,...}" 一行一条；启动就绪先吐 {"ready":true}
# 每次现起 powershell.exe 要 400~800ms，拖动音量条就会明显拖后。
$ErrorActionPreference = "Stop"
. "$PSScriptRoot\volume-core.ps1"

[Console]::OutputEncoding = [Text.Encoding]::UTF8
try {
  [Console]::WriteLine('{"ready":true}')
  [Console]::Out.Flush()
} catch {}

while ($true) {
  $line = [Console]::ReadLine()
  if ($null -eq $line) { break }
  $line = $line.Trim()
  if (-not $line) { continue }
  $parts = $line -split '\s+'
  if ($parts[0] -eq 'quit') { break }
  $id = $parts[0]
  $cmd = if ($parts.Length -gt 1) { $parts[1] } else { 'get' }
  $arg = if ($parts.Length -gt 2) { $parts[2] } else { '' }
  $out = ''
  try {
    switch ($cmd) {
      'set'  { $out = [TrayVolume]::Set([int]$arg) }
      'mute' { $out = [TrayVolume]::Mute([int]$arg) }
      default { $out = [TrayVolume]::Get() }
    }
  } catch {
    $out = '{"ok":false,"error":"' + ($_.Exception.Message -replace '"','') + '"}'
  }
  try {
    [Console]::WriteLine($id + '|' + $out)
    [Console]::Out.Flush()
  } catch {}
}
