@echo off
rem ===== locate node.exe =====
rem order: PATH -> registry install path -> common dirs -> portable dirs -> Doubao bundled runtime
set "NODE_EXE="

for /f "delims=" %%i in ('where node 2^>nul') do if not defined NODE_EXE set "NODE_EXE=%%i"

if not defined NODE_EXE (
  for %%k in ("HKLM\SOFTWARE\Node.js" "HKCU\SOFTWARE\Node.js") do (
    for /f "tokens=2,*" %%a in ('reg query %%k /v InstallPath 2^>nul ^| findstr /i "InstallPath"') do (
      if not defined NODE_EXE if exist "%%b\node.exe" set "NODE_EXE=%%b\node.exe"
    )
  )
)

if not defined NODE_EXE (
  for %%p in (
    "%ProgramFiles%\nodejs\node.exe"
    "%ProgramFiles(x86)%\nodejs\node.exe"
    "%LOCALAPPDATA%\Programs\nodejs\node.exe"
    "%LOCALAPPDATA%\Program Files\nodejs\node.exe"
    "%USERPROFILE%\Tools\node\node.exe"
    "%USERPROFILE%\scoop\apps\nodejs\current\node.exe"
  ) do if not defined NODE_EXE if exist "%%~p" set "NODE_EXE=%%~p"
)

if not defined NODE_EXE (
  for /f "delims=" %%i in ('where /r "%LOCALAPPDATA%\Doubao\User Data\sandbox_runtime" node.exe 2^>nul') do if not defined NODE_EXE set "NODE_EXE=%%i"
)

if not defined NODE_EXE exit /b 1

rem put node's folder first in PATH so npm/npx style calls resolve too
for %%d in ("%NODE_EXE%") do set "PATH=%%~dpd;%PATH%"
exit /b 0
