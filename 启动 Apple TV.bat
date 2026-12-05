@echo off
chcp 65001 >nul
setlocal
cd /d "%~dp0"

if not exist "AM-TV.exe" (
  echo [x] 找不到 AM-TV.exe，请先在 VS Code 里运行 build: AM-TV。
  pause
  exit /b 1
)
if not exist "node.exe" (
  echo [x] 找不到 node.exe，请确认这是完整的 AM-TV 目录。
  pause
  exit /b 1
)
if not exist "server.js" (
  echo [x] 找不到 server.js。
  pause
  exit /b 1
)

tasklist /FI "IMAGENAME eq AM-TV.exe" /NH 2>nul | "%SystemRoot%\System32\find.exe" /I "AM-TV.exe" >nul
if not errorlevel 1 (
  echo Apple TV 已在运行，请按 Alt+Tab 切回。
  "%SystemRoot%\System32\ping.exe" -n 3 127.0.0.1 >nul
  exit /b 0
)

echo 正在启动 Apple TV...
start "" "%~dp0AM-TV.exe"
exit /b 0
