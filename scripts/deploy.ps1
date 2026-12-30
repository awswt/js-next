<#
.SYNOPSIS
  js-next 容器化部署脚本（Windows PowerShell 5.1+ / PowerShell 7 均可）。

.DESCRIPTION
  统一管理 docker compose 项目 js-next-p6（容器/网络/卷均带 js-next-p6 前缀，不触碰本机其它容器与卷）。
  - 服务端镜像固定命名为 js-next-p6-server:local，有改动直接重建覆盖本地镜像并替换容器。
  - 服务端日志自动挂载到本机 logs/server/（server.log 全量日志 + error.log 错误堆栈），同时保留 docker logs。
  - SQLite 模式（默认）：server + nginx（-ServerOnly 可仅启动 server）。
  - postgres 模式（-Mode postgres）：启用 postgres:16-alpine + redis:7-alpine，server 连接 PG + Redis。

.EXAMPLE
  .\scripts\deploy.ps1 -Action deploy-server -Mode postgres   # 后端改完后：直接重建覆盖本地镜像并重启容器（推荐）
  .\scripts\deploy.ps1 -Action up -Mode postgres -ServerOnly  # 启动 PG + Redis + 容器化服务端（不编前端 nginx）
  .\scripts\deploy.ps1 -Action up -Mode postgres              # 全栈启动 PG + Redis + server + nginx
  .\scripts\deploy.ps1 -Action status                         # 查看容器状态
  .\scripts\deploy.ps1 -Action logs -Service server           # 查看服务端实时日志
  .\scripts\deploy.ps1 -Action logs -ErrorLog                 # 直接读取本机挂载的 logs/server/error.log
  .\scripts\deploy.ps1 -Action down                           # 停止并移除容器（保留数据库卷）
  .\scripts\deploy.ps1 -Action down -Purge                    # 彻底清除容器与命名卷（数据不可恢复）

.NOTES
  端口默认：server 3001、nginx 8080、PG 仅本机 55432、Redis 仅本机 56379。
  宿主机日志目录：<repo>\logs\server\server.log 与 <repo>\logs\server\error.log。
#>
[CmdletBinding()]
param(
  [ValidateSet('up', 'deploy-server', 'down', 'status', 'logs', 'restart', 'config', 'health')]
  [string]$Action = 'up',

  [ValidateSet('sqlite', 'postgres')]
  [string]$Mode = 'sqlite',

  [string]$Service = '',

  [switch]$ServerOnly,

  [switch]$NoBuild,

  [switch]$ErrorLog,

  [switch]$Purge
)

$ErrorActionPreference = 'Stop'
$repoRoot = Split-Path -Parent $PSScriptRoot
$projectName = 'js-next-p6'
$composeFile = Join-Path $repoRoot 'docker-compose.yml'
$pgOverride = Join-Path $repoRoot 'docker-compose.postgres.yml'
$envFile = Join-Path $repoRoot '.env'
$hostLogDir = Join-Path $repoRoot 'logs\server'
$hostConfigDir = Join-Path $repoRoot 'config\server'
$hostTablesDir = Join-Path $repoRoot 'data\tables\seed'

function Fail([string]$Message) {
  Write-Host "[js-next deploy] 错误: $Message" -ForegroundColor Red
  exit 1
}

function Invoke-Docker {
  param([string[]]$Arguments)
  $prevEap = $ErrorActionPreference
  $ErrorActionPreference = 'Continue'
  try {
    & docker @Arguments | Out-Host
    return $LASTEXITCODE
  } finally {
    $ErrorActionPreference = $prevEap
  }
}

function Ensure-HostLogDir {
  if (-not (Test-Path $hostLogDir)) {
    New-Item -ItemType Directory -Path $hostLogDir -Force | Out-Null
  }
  if (-not (Test-Path $hostConfigDir)) {
    New-Item -ItemType Directory -Path $hostConfigDir -Force | Out-Null
  }
}

function Wait-ServerHealth([string]$ServerPort) {
  Write-Host ''
  Write-Host '[js-next deploy] 等待服务端容器健康检查...' -ForegroundColor Cyan
  $ok = $false
  for ($i = 0; $i -lt 90; $i += 1) {
    try {
      $resp = Invoke-WebRequest -UseBasicParsing -Uri "http://127.0.0.1:$ServerPort/health" -TimeoutSec 3
      if ($resp.StatusCode -eq 200) { $ok = $true; break }
    } catch { Start-Sleep -Seconds 2 }
  }
  if ($ok) {
    $health = (Invoke-WebRequest -UseBasicParsing -Uri "http://127.0.0.1:$ServerPort/health" -TimeoutSec 3).Content
    Write-Host "[js-next deploy] /health 正常: $health" -ForegroundColor Green
    Write-Host "[js-next deploy] 服务端地址:  http://127.0.0.1:$ServerPort/health"
    Write-Host "[js-next deploy] 环境配置:    $envFile"
    Write-Host "[js-next deploy] 游戏配置表:  $hostTablesDir  (挂载至 /app/data/tables/seed)"
    Write-Host "[js-next deploy] 运营配置目录: $hostConfigDir  (挂载至 /app/config)"
    Write-Host "[js-next deploy] 本机全量日志: $(Join-Path $hostLogDir 'server.log')"
    Write-Host "[js-next deploy] 本机错误日志: $(Join-Path $hostLogDir 'error.log')"
    if (-not $ServerOnly -and $Action -ne 'deploy-server') {
      $webPort = if ($env:WEB_PORT) { $env:WEB_PORT } else { '8080' }
      Write-Host "[js-next deploy] Web 入口:    http://localhost:$webPort  （nginx 静态站 + /api + /ws 反代）"
    }
    if ($Mode -eq 'postgres') {
      Write-Host '[js-next deploy] 模式: PostgreSQL + Redis（容器化 server，本地镜像 js-next-p6-server:local）'
    } else {
      Write-Host '[js-next deploy] 模式: SQLite 持久卷（容器化 server，本地镜像 js-next-p6-server:local）'
    }
  } else {
    Write-Host "[js-next deploy] 警告: 等待 http://127.0.0.1:$ServerPort/health 超时，请查看日志：" -ForegroundColor Yellow
    Write-Host "  .\scripts\deploy.ps1 -Action logs -Service server" -ForegroundColor Yellow
    Write-Host "  或直接查看 $(Join-Path $hostLogDir 'error.log')" -ForegroundColor Yellow
    exit 1
  }
}

# ---------- 前置检查 ----------
$dockerCmd = Get-Command docker -ErrorAction SilentlyContinue
if (-not $dockerCmd) {
  Fail '未找到 docker 命令。请先安装 Docker Desktop（含 Docker Compose v2）并确保其可执行文件在 PATH 中。'
}
$prevEap = $ErrorActionPreference
$ErrorActionPreference = 'Continue'
try {
  $null = & docker compose version 2>&1
  if ($LASTEXITCODE -ne 0) {
    Fail '未检测到 Docker Compose v2（docker compose version 失败）。请升级 Docker Desktop 或安装 compose 插件。'
  }
  $null = & docker info 2>&1
  if ($LASTEXITCODE -ne 0) {
    Fail 'Docker daemon 未运行。请先启动 Docker Desktop，等待其状态变为 Running 后重试。'
  }
} finally {
  $ErrorActionPreference = $prevEap
}

# ---------- 密钥准备：绝不在仓库硬编码真实密钥 ----------
function New-RandomSecret {
  return ([guid]::NewGuid().ToString('N') + [guid]::NewGuid().ToString('N'))
}

$envContent = if (Test-Path $envFile) { [System.IO.File]::ReadAllText($envFile, [System.Text.Encoding]::UTF8) } else { '' }

if ($Action -in @('up', 'deploy-server', 'restart')) {
  $generated = @()
  if (-not $env:JWT_SECRET -and ($envContent -notmatch '(?m)^\s*JWT_SECRET\s*=\s*\S')) {
    $secret = New-RandomSecret
    $env:JWT_SECRET = $secret
    $generated += "JWT_SECRET=$secret"
  }
  if ($Mode -eq 'postgres' -and -not $env:POSTGRES_PASSWORD -and ($envContent -notmatch '(?m)^\s*POSTGRES_PASSWORD\s*=\s*\S')) {
    $pgPassword = (New-RandomSecret).Substring(0, 32)
    $env:POSTGRES_PASSWORD = $pgPassword
    $generated += "POSTGRES_PASSWORD=$pgPassword"
  }
  if ($generated.Count -gt 0) {
    $prefix = if ($envContent.Length -gt 0 -and -not $envContent.EndsWith("`n")) { "`n" } else { '' }
    $addition = ($generated -join "`n") + "`n"
    [System.IO.File]::AppendAllText($envFile, $prefix + $addition, (New-Object System.Text.UTF8Encoding($false)))
    Write-Host "[js-next deploy] 已在 .env 中生成缺失的随机密钥项（$($generated.Count) 项，已 gitignore）。" -ForegroundColor Yellow
  }
}

# ---------- 组装 compose 参数 ----------
$composeBase = @('compose', '-p', $projectName, '--project-directory', $repoRoot, '-f', $composeFile)
if ($Mode -eq 'postgres') {
  $composeArgs = $composeBase + @('-f', $pgOverride, '--profile', 'pg')
} elseif ($Action -in @('down', 'status', 'logs', 'config', 'health')) {
  $composeArgs = $composeBase + @('-f', $pgOverride, '--profile', 'pg', '--profile', 'redis')
} else {
  $composeArgs = $composeBase
}

$serverPort = if ($env:SERVER_PORT) { $env:SERVER_PORT } else { '3001' }

Push-Location $repoRoot
try {
  switch ($Action) {
    'config' {
      $code = Invoke-Docker ($composeArgs + @('config'))
      if ($code -ne 0) { exit $code }
    }
    'deploy-server' {
      Ensure-HostLogDir
      Write-Host '[js-next deploy] 正在重建并覆盖本地服务端镜像 js-next-p6-server:local ...' -ForegroundColor Cyan
      $buildCode = Invoke-Docker ($composeArgs + @('build', 'server'))
      if ($buildCode -ne 0) { Fail "server 镜像构建失败（exit $buildCode）。请查看上方编译日志。" }

      $upServices = if ($Mode -eq 'postgres') { @('postgres', 'redis', 'server') } else { @('server') }
      $upCode = Invoke-Docker ($composeArgs + @('up', '-d', '--force-recreate', '--no-build') + $upServices)
      if ($upCode -ne 0) { Fail "server 容器启动失败（exit $upCode）。" }
      Wait-ServerHealth $serverPort
    }
    'up' {
      Ensure-HostLogDir
      $targets = @()
      if ($ServerOnly) {
        $targets = if ($Mode -eq 'postgres') { @('postgres', 'redis', 'server') } else { @('server') }
      }
      $upArgs = $composeArgs + @('up', '-d')
      if (-not $ServerOnly) { $upArgs += '--remove-orphans' }
      if (-not $NoBuild) { $upArgs += '--build' }
      $upArgs += $targets

      $code = Invoke-Docker $upArgs
      if ($code -ne 0) { Fail "docker compose up 失败（exit $code）。请查看上方构建/启动日志。" }
      Wait-ServerHealth $serverPort
    }
    'down' {
      $downArgs = $composeArgs + @('down', '--remove-orphans')
      if ($Purge) { $downArgs += '--volumes' }
      $code = Invoke-Docker $downArgs
      if ($code -ne 0) { exit $code }
      if ($Purge) {
        Write-Host "[js-next deploy] 已停止并删除项目 $projectName 的容器、网络与命名卷（数据不可恢复）。" -ForegroundColor Yellow
      } else {
        Write-Host "[js-next deploy] 已停止并移除项目 $projectName 的容器与网络；数据库命名卷与本机日志目录已保留。" -ForegroundColor Green
      }
    }
    'restart' {
      Ensure-HostLogDir
      $restartArgs = $composeArgs + @('restart')
      if ($Service) { $restartArgs += $Service } elseif ($ServerOnly) { $restartArgs += 'server' }
      $code = Invoke-Docker $restartArgs
      if ($code -ne 0) { exit $code }
      Wait-ServerHealth $serverPort
    }
    'status' {
      $code = Invoke-Docker ($composeArgs + @('ps', '-a'))
      if ($code -ne 0) { exit $code }
    }
    'logs' {
      if ($ErrorLog) {
        $errFile = Join-Path $hostLogDir 'error.log'
        if (-not (Test-Path $errFile)) {
          Write-Host "[js-next deploy] 尚未产生错误日志：$errFile" -ForegroundColor Green
          exit 0
        }
        Get-Content -Path $errFile -Tail 120 -Wait
        exit 0
      }
      if ($Service) {
        $code = Invoke-Docker ($composeArgs + @('logs', '-f', '--tail', '120', $Service))
      } else {
        $code = Invoke-Docker ($composeArgs + @('logs', '--tail', '120'))
      }
      if ($code -ne 0) { exit $code }
    }
    'health' {
      try {
        $resp = Invoke-WebRequest -UseBasicParsing -Uri "http://127.0.0.1:$serverPort/health" -TimeoutSec 5
        Write-Host "[js-next deploy] /health ($($resp.StatusCode)): $($resp.Content)" -ForegroundColor Green
        Write-Host "[js-next deploy] 本机日志目录: $hostLogDir"
      } catch {
        Fail "无法访问 http://127.0.0.1:$serverPort/health ：$($_.Exception.Message)"
      }
    }
  }
} finally {
  Pop-Location
}
