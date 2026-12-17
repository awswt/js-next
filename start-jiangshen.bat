@echo off
chcp 65001 >nul
setlocal EnableExtensions EnableDelayedExpansion
title js-next 一键启动

rem ==========================================================================
rem  js-next 本地开发一键启动（Windows）
rem  1) 检查 Node.js（>=22）与 pnpm；2) 首次自动 pnpm install；
rem  3) 在新窗口分别启动 server(:3001) 与 client(:5173)；4) 等待 /health 通过并打开浏览器。
rem  不结束任何已有进程：若 3001/5173 已被占用则跳过对应启动并复用。
rem ==========================================================================

set "ROOT=%~dp0"
if "%ROOT:~-1%"=="\" set "ROOT=%ROOT:~0,-1%"
echo ======================================================================
echo   js-next 一键启动（本地开发：权威服务端 :3001 + 前端 :5173）
echo   仓库目录: %ROOT%
echo ======================================================================

where node >nul 2>nul
if errorlevel 1 (
  echo [错误] 未检测到 Node.js。请先安装 Node.js 22 或更高版本（https://nodejs.org），
  echo        安装完成后重新打开本窗口再运行本脚本。
  if not defined JS_NEXT_CHECK_ONLY pause
  exit /b 1
)
set "NODE_MAJOR=0"
for /f "tokens=1 delims=v." %%a in ('node -v') do set "NODE_MAJOR=%%a"
if %NODE_MAJOR% LSS 22 (
  echo [错误] Node.js 版本过低：当前为
  node -v
  echo        本项目要求 Node.js 22 及以上，请升级后重试。
  if not defined JS_NEXT_CHECK_ONLY pause
  exit /b 1
)
where pnpm >nul 2>nul
if errorlevel 1 (
  echo [错误] 未检测到 pnpm。请先执行:  npm install -g pnpm@11.25.0
  echo        安装完成后重新打开本窗口再运行本脚本。
  if not defined JS_NEXT_CHECK_ONLY pause
  exit /b 1
)
for /f %%v in ('call pnpm -v') do set "PNPM_VER=%%v"
echo [环境] Node:
node -v
echo         pnpm: %PNPM_VER%

if not exist "%ROOT%\node_modules" (
  echo [步骤 1/3] 首次运行：正在安装依赖 pnpm install（可能需要几分钟，请耐心等待）...
  pushd "%ROOT%"
  call pnpm install
  set "INSTALL_CODE=!errorlevel!"
  popd
  if not "!INSTALL_CODE!"=="0" (
    echo [错误] 依赖安装失败（exit !INSTALL_CODE!）。请检查网络或 pnpm 配置后重试。
    if not defined JS_NEXT_CHECK_ONLY pause
    exit /b 1
  )
) else (
  echo [步骤 1/3] 依赖已安装，跳过 pnpm install（如需更新依赖请手动执行 pnpm install）。
)

set "SERVER_RUNNING=0"
set "CLIENT_RUNNING=0"
netstat -ano -p tcp | findstr /R /C:":3001 .*LISTENING" >nul && set "SERVER_RUNNING=1"
netstat -ano -p tcp | findstr /R /C:":5173 .*LISTENING" >nul && set "CLIENT_RUNNING=1"

if defined JS_NEXT_CHECK_ONLY (
  echo [检查模式] 仅做环境与端口检查，不启动任何进程。
  echo            server已监听=%SERVER_RUNNING%  client已监听=%CLIENT_RUNNING%
  exit /b 0
)

if "%SERVER_RUNNING%"=="1" (
  echo [步骤 2/3] 端口 3001 已有服务在监听，跳过服务端启动（不会结束已有进程）。
) else (
  echo [步骤 2/3] 在新窗口启动权威服务端（:3001）...
  pushd "%ROOT%\apps\server"
  start "js-next-server [3001]" cmd /k "chcp 65001>nul & pnpm dev"
  popd
)

if "%CLIENT_RUNNING%"=="1" (
  echo            端口 5173 已有服务在监听，跳过前端启动。
) else (
  echo            在新窗口启动前端（:5173）...
  pushd "%ROOT%\apps\client"
  start "js-next-client [5173]" cmd /k "chcp 65001>nul & pnpm dev"
  popd
)

echo [步骤 3/3] 等待权威服务端健康检查 http://127.0.0.1:3001/health ...
set /a TRIES=0
:WAIT_HEALTH
set /a TRIES+=1
curl -fsS -o nul http://127.0.0.1:3001/health >nul 2>nul
if not errorlevel 1 goto HEALTH_OK
if !TRIES! GEQ 45 goto HEALTH_TIMEOUT
timeout /t 1 /nobreak >nul
goto WAIT_HEALTH

:HEALTH_OK
echo [OK] 权威服务端健康检查通过。
echo      正在打开前端：http://localhost:5173
start "" "http://localhost:5173"
echo.
echo ======================================================================
echo  启动完成。关闭说明：
echo   1）切换到标题为 "js-next-server [3001]" 与 "js-next-client [5173]" 的两个新窗口，
echo      各按一次 Ctrl+C（或直接关闭该窗口）即可停止对应开发服务。
echo   2）若端口是被本脚本之外的方式启动占用的，本脚本不会结束它，请自行管理。
echo.
echo  其它：开机后首次访问较慢属正常（Vite 首次预构建）。生产部署请改用 Docker：
echo        .\scripts\deploy.ps1 -Action up          （SQLite 默认模式）
echo        .\scripts\deploy.ps1 -Action up -Mode postgres
echo ======================================================================
pause
exit /b 0

:HEALTH_TIMEOUT
echo [警告] 45 秒内未通过健康检查。请查看 "js-next-server [3001]" 窗口日志
echo        （常见原因：依赖未安装完整、数据库文件被占用、配置表缺失、端口被其它程序占用）。
echo        前端地址仍为：http://localhost:5173
pause
exit /b 1
