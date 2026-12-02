@echo off
setlocal
cd /d "%~dp0"

rem Apple Music TV - desktop entry
rem Double click: start missing services, then open the page in Edge app mode
rem Add --noopen to only check, without opening a window

call "%~dp0find-node.bat"
if errorlevel 1 (
  echo [x] Node.js not found. Install Node 18+ first: https://nodejs.org
  pause
  exit /b 1
)

set NEED=0

powershell -NoProfile -Command "if(Get-NetTCPConnection -LocalPort 3000 -State Listen -ErrorAction SilentlyContinue){exit 0}else{exit 1}"
if errorlevel 1 (
  start "NeteaseAPI" /min cmd /c ""%NODE_EXE%" netease\node_modules\NeteaseCloudMusicApi\app.js"
  set NEED=1
  echo [start] Netease API :3000
)

powershell -NoProfile -Command "if(Get-NetTCPConnection -LocalPort 8787 -State Listen -ErrorAction SilentlyContinue){exit 0}else{exit 1}"
if errorlevel 1 (
  start "AM-TV-Web" /min cmd /c ""%NODE_EXE%" server.js"
  set NEED=1
  echo [start] Web server :8787
)

if "%NEED%"=="1" (
  echo [wait] services starting...
  timeout /t 4 >nul
)

if /i "%~1"=="--noopen" (
  echo [check] 3000 and 8787 are up, window skipped
  exit /b 0
)

set EDGE=%ProgramFiles(x86)%\Microsoft\Edge\Application\msedge.exe
if not exist "%EDGE%" set EDGE=%ProgramFiles%\Microsoft\Edge\Application\msedge.exe
if not exist "%EDGE%" set EDGE=msedge.exe

start "" "%EDGE%" --app=http://127.0.0.1:8787/ --user-data-dir="%~dp0.edge-profile" --start-fullscreen --window-size=1920,1080 --no-first-run --no-default-browser-check
exit /b 0