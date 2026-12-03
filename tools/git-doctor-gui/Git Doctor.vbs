Option Explicit
Dim fso, sh, dir, ps
Set fso = CreateObject("Scripting.FileSystemObject")
dir = fso.GetParentFolderName(WScript.ScriptFullName)
ps = dir & "\git-doctor-gui.ps1"
If Not fso.FileExists(ps) Then
    MsgBox "git-doctor-gui.ps1 not found. Keep this file together with its folder.", 16, "Git Doctor"
    WScript.Quit
End If
Set sh = CreateObject("WScript.Shell")
sh.CurrentDirectory = dir
sh.Run "powershell.exe -NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File """ & ps & """", 0, False
