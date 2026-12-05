Option Explicit
Dim fso, sh, root, exe, svc, procs
Set fso = CreateObject("Scripting.FileSystemObject")
Set sh = CreateObject("WScript.Shell")
root = fso.GetParentFolderName(WScript.ScriptFullName)
exe = root & "\AM-TV.exe"
If Not fso.FileExists(exe) Then
  MsgBox "AM-TV.exe not found in " & root, 16, "Aerial TV"
  WScript.Quit 1
End If
Set svc = GetObject("winmgmts:\\.\root\cimv2")
Set procs = svc.ExecQuery("SELECT ProcessId FROM Win32_Process WHERE Name='AM-TV.exe'")
If procs.Count > 0 Then
  sh.AppActivate "Aerial"
  WScript.Quit 0
End If
sh.CurrentDirectory = root
sh.Run """" & exe & """", 1, False
