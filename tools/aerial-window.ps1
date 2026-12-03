param(
  [ValidateSet('minimize','show')]
  [string]$Action = 'minimize'
)

# Find the Aerial app window (Edge --app fullscreen window) and either minimize it
# or bring it back to the foreground.
#
# The app window title is exactly the page <title>: "Aerial ... Web ...".
# A normal Edge tab with the same page shows " - Personal - Microsoft Edge" appended,
# so we skip titles containing "Microsoft" to avoid touching the user's browser.

Add-Type -Namespace AmTv -Name Win -MemberDefinition @'
[System.Runtime.InteropServices.DllImport("user32.dll")]
public static extern bool EnumWindows(EnumWindowsProc cb, System.IntPtr p);
public delegate bool EnumWindowsProc(System.IntPtr h, System.IntPtr p);
[System.Runtime.InteropServices.DllImport("user32.dll", CharSet=System.Runtime.InteropServices.CharSet.Unicode)]
public static extern int GetWindowTextW(System.IntPtr h, System.Text.StringBuilder s, int n);
[System.Runtime.InteropServices.DllImport("user32.dll")]
public static extern bool IsWindowVisible(System.IntPtr h);
[System.Runtime.InteropServices.DllImport("user32.dll")]
public static extern bool ShowWindow(System.IntPtr h, int c);
[System.Runtime.InteropServices.DllImport("user32.dll")]
public static extern bool SetForegroundWindow(System.IntPtr h);
'@

$script:found = [System.IntPtr]::Zero
$cb = [AmTv.Win+EnumWindowsProc]{
  param($h, $p)
  if (-not [AmTv.Win]::IsWindowVisible($h)) { return $true }
  $sb = New-Object System.Text.StringBuilder 512
  [void][AmTv.Win]::GetWindowTextW($h, $sb, 512)
  $t = $sb.ToString()
  if ($t -and $t -match 'Aerial' -and $t -match 'Web' -and $t -notmatch 'Microsoft') {
    $script:found = $h
    return $false
  }
  return $true
}
[void][AmTv.Win]::EnumWindows($cb, [System.IntPtr]::Zero)

if ($script:found -eq [System.IntPtr]::Zero) {
  Write-Output 'nowindow'
  exit 1
}

if ($Action -eq 'minimize') {
  [void][AmTv.Win]::ShowWindow($script:found, 6)
  Write-Output 'minimized'
  exit 0
} else {
  [void][AmTv.Win]::ShowWindow($script:found, 9)
  [void][AmTv.Win]::SetForegroundWindow($script:found)
  Write-Output 'focused'
  exit 0
}
