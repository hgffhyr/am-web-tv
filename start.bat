@echo off
chcp 65001 >nul
cd /d "%~dp0"

call "%~dp0find-node.bat"
if errorlevel 1 (
  echo [x] 没找到 node，请先安装 Node.js 18+ : https://nodejs.org
  pause
  exit /b 1
)

REM 1) 网易云 API 服务（端口 3000）
start "NeteaseAPI" /min cmd /c ""%NODE_EXE%" netease\node_modules\NeteaseCloudMusicApi\app.js"

REM 2) 页面服务（端口 8787）+ 静态资源 + 音频中转
start "AM-TV-Web" /min cmd /c ""%NODE_EXE%" server.js"

REM 3) 等两秒再开 Edge
timeout /t 3 >nul
start msedge "http://127.0.0.1:8787/"

echo.
echo 已启动：
echo   页面   http://127.0.0.1:8787
echo   接口   网易云 API :3000 / 本机代理 :8787
echo 全屏请按 F11，遥控用方向键 + Enter + Esc/Backspace。
echo 关掉这两个最小化的黑色窗口 = 停止服务。
timeout /t 6 >nul
