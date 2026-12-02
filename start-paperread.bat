@echo off
setlocal EnableExtensions
chcp 65001 >nul
title PaperRead - 本地论文阅读器
cd /d "%~dp0"

set "NODE_BIN=node"
where node >nul 2>nul
if not errorlevel 1 goto :have_node

if exist "%ProgramFiles%\nodejs\node.exe" (
  set "NODE_BIN=%ProgramFiles%\nodejs\node.exe"
  goto :have_node
)
if exist "%LOCALAPPDATA%\Programs\nodejs\node.exe" (
  set "NODE_BIN=%LOCALAPPDATA%\Programs\nodejs\node.exe"
  goto :have_node
)

echo [PaperRead] 未检测到 Node.js，请先安装 Node.js 18 及以上版本。
echo 下载地址: https://nodejs.org/
pause
exit /b 1

:have_node
if exist "client.js" goto :check_running
echo [PaperRead] 正在首次构建前端文件...
"%NODE_BIN%" tools\build-client.mjs
if errorlevel 1 (
  echo [PaperRead] 前端构建失败。
  pause
  exit /b 1
)

:check_running
if not "%~1"=="" goto :start_server
"%NODE_BIN%" -e "fetch('http://127.0.0.1:4318/paperread/assets/health',{signal:AbortSignal.timeout(800)}).then(r=>r.json()).then(d=>process.exit(d&&d.ok?0:1)).catch(()=>process.exit(1))" >nul 2>nul
if errorlevel 1 goto :start_server

echo [PaperRead] 检测到本地服务已在运行，正在打开网页...
start "" "http://127.0.0.1:4318"
timeout /t 2 /nobreak >nul
exit /b 0

:start_server
echo [PaperRead] 正在启动本地服务并打开浏览器...
echo [PaperRead] 请保持此窗口开启；关闭此窗口将停止本地服务。
echo.
"%NODE_BIN%" server.js --open %*
if errorlevel 1 (
  echo.
  echo [PaperRead] 服务异常退出，请查看上方报错信息。
  pause
)
endlocal
