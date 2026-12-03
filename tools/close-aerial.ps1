# Close the Aerial app window(s): msedge launched with our own --user-data-dir (.edge-profile).
# Only touches instances that carry our profile flag, so the user's normal Edge is untouched.

$procs = Get-CimInstance Win32_Process -Filter "Name='msedge.exe'" -ErrorAction SilentlyContinue |
  Where-Object { $_.CommandLine -and $_.CommandLine -like '*edge-profile*' }

$n = 0
foreach ($p in $procs) {
  try { Stop-Process -Id $p.ProcessId -Force -ErrorAction Stop; $n++ } catch {}
}
Start-Sleep -Milliseconds 600
Write-Output ("closed " + $n)
