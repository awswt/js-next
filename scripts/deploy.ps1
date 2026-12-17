<#
.SYNOPSIS
  js-next P6 一键容器部署脚本（Windows PowerShell 5.1+ / PowerShell 7 均可）。

.DESCRIPTION
  统一管理 docker compose 项目 js-next-p6（容器/网络/卷均带 js-next-p6 前缀，不触碰本机其它容器与卷）。
  - SQLite 模式（默认）：server + nginx（SQLite 数据持久化到命名卷 js-next-p6_sqlite-data，Web 入口 http://localhost:8080）。
  - postgres 模式（-Mode postgres）：额外启用 postgres:16-alpine + redis:7-alpine，server 以 DB_DIALECT=postgres 与 REDIS_URL 运行。

.EXAMPLE
  .\scripts\deploy.ps1 -Action up
  .\scripts\deploy.ps1 -Action up -Mode postgres
  .\scripts\deploy.ps1 -Action status
  .\scripts\deploy.ps1 -Action logs -Service server
  .\scripts\deploy.ps1 -Action down
  .\scripts\deploy.ps1 -Action down -Purge   # 连同 js-next-p6 自己的命名卷一起删除（数据不可恢复）

.NOTES
  端口默认：server 3001、nginx 8080、PG 仅本机 55432、Redis 仅本机 56379。
  若本机 3001/8080 已被占用，可先用环境变量覆盖，例如：
    $env:SERVER_PORT = '13001'; $env:WEB_PORT = '18080'; .\scripts\deploy.ps1 -Action up
#>
[CmdletBinding()]
param(
  [ValidateSet('up', 'down', 'status', 'logs', 'restart', 'config', 'health')]
  [string]$Action = 'up',

  [ValidateSet('sqlite', 'postgres')]
  [string]$Mode = 'sqlite',

  [string]$Service = '',

  [switch]$NoBuild,

  [switch]$Purge
)

$ErrorActionPreference = 'Stop'
$repoRoot = Split-Path -Parent $PSScriptRoot
$projectName = 'js-next-p6'
$composeFile = Join-Path $repoRoot 'docker-compose.yml'
$pgOverride = Join-Path $repoRoot 'docker-compose.postgres.yml'
$envFile = Join-Path $repoRoot '.env'

function Fail([string]$Message) {
  Write-Host "[js-next deploy] 错误: $Message" -ForegroundColor Red
  exit 1
}

# ---------- 前置检查 ----------
$dockerCmd = Get-Command docker -ErrorAction SilentlyContinue
if (-not $dockerCmd) {
  Fail '未找到 docker 命令。请先安装 Docker Desktop（含 Docker Compose v2）并确保其可执行文件在 PATH 中。'
}
# 注意：Windows PowerShell 5.1 在 ErrorActionPreference=Stop 时会把原生命令写到 stderr 的提示（如更新通知）当作终止错误，
# 因此这里临时切回 Continue，只以退出码判断。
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
# 生成高熵随机串（两个 GUID 拼接 = 64 位十六进制，约 128 bit 随机性）
function New-RandomSecret {
  return ([guid]::NewGuid().ToString('N') + [guid]::NewGuid().ToString('N'))
}

$envContent = if (Test-Path $envFile) { [System.IO.File]::ReadAllText($envFile, [System.Text.Encoding]::UTF8) } else { '' }

if ($Action -in @('up', 'restart')) {
  $generated = @()
  if (-not $env:JWT_SECRET -and ($envContent -notmatch '(?m)^\s*JWT_SECRET\s*=\s*\S')) {
    $secret = New-RandomSecret
    $env:JWT_SECRET = $secret
    $generated += "JWT_SECRET=$secret"
  }
  if ($Mode -eq 'postgres' -and -not $env:POSTGRES_PASSWORD -and ($envContent -notmatch '(?m)^\s*POSTGRES_PASSWORD\s*=\s*\S')) {
    $pgPassword = New-RandomSecret.Substring(0, 32)
    $env:POSTGRES_PASSWORD = $pgPassword
    # 同时写入 .env，保证下次 up 仍使用同一口令（否则已有 pg 数据卷会因为口令变化而鉴权失败）
    $generated += "POSTGRES_PASSWORD=$pgPassword"
  }
  if ($generated.Count -gt 0) {
    $prefix = if ($envContent.Length -gt 0 -and -not $envContent.EndsWith("`n")) { "`n" } else { '' }
    $addition = ($generated -join "`n") + "`n"
    # .env 已被 .gitignore 排除；仅追加缺失项，不覆盖用户已有配置
    [System.IO.File]::AppendAllText($envFile, $prefix + $addition, (New-Object System.Text.UTF8Encoding($false)))
    Write-Host "[js-next deploy] 已在 .env 中生成缺失的随机密钥项（$($generated.Count) 项，已 gitignore）。请妥善保管，勿提交到仓库。" -ForegroundColor Yellow
  }
}

# ---------- 组装 compose 参数 ----------
$composeBase = @('compose', '-p', $projectName, '--project-directory', $repoRoot, '-f', $composeFile)
if ($Mode -eq 'postgres') {
  # PG 模式：始终加载覆盖文件并启用 pg profile（同时带起 redis）
  $composeArgs = $composeBase + @('-f', $pgOverride, '--profile', 'pg')
} elseif ($Action -in @('down', 'status', 'logs', 'config', 'health')) {
  # SQLite 模式下这些动作也加载覆盖文件 + 全部 profile，确保能查看/停止本项目此前以 PG 模式创建的容器
  $composeArgs = $composeBase + @('-f', $pgOverride, '--profile', 'pg', '--profile', 'redis')
} else {
  $composeArgs = $composeBase
}

Push-Location $repoRoot
try {
  switch ($Action) {
    'config' {
      & docker @composeArgs config
      if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
    }
    'up' {
      if ($NoBuild) {
        & docker @composeArgs up -d --remove-orphans
      } else {
        & docker @composeArgs up -d --build --remove-orphans
      }
      if ($LASTEXITCODE -ne 0) { Fail "docker compose up 失败（exit $LASTEXITCODE）。请查看上方构建/启动日志。" }

      $webPort = if ($env:WEB_PORT) { $env:WEB_PORT } else { '8080' }
      $serverPort = if ($env:SERVER_PORT) { $env:SERVER_PORT } else { '3001' }
      Write-Host ''
      Write-Host '[js-next deploy] 已启动，等待健康检查...' -ForegroundColor Cyan
      $ok = $false
      for ($i = 0; $i -lt 90; $i += 1) {
        try {
          $resp = Invoke-WebRequest -UseBasicParsing -Uri "http://127.0.0.1:$serverPort/health" -TimeoutSec 3
          if ($resp.StatusCode -eq 200) { $ok = $true; break }
        } catch { Start-Sleep -Seconds 2 }
      }
      if ($ok) {
        $health = (Invoke-WebRequest -UseBasicParsing -Uri "http://127.0.0.1:$serverPort/health" -TimeoutSec 3).Content
        Write-Host "[js-next deploy] /health 正常: $health" -ForegroundColor Green
        Write-Host "[js-next deploy] Web 入口:    http://localhost:$webPort  （nginx 静态站 + /api + /ws 反代）"
        Write-Host "[js-next deploy] 服务端直连:  http://localhost:$serverPort/health"
        if ($Mode -eq 'postgres') {
          Write-Host '[js-next deploy] 模式: PostgreSQL + Redis（/health 应显示 db=postgres、redis=up）'
        } else {
          Write-Host '[js-next deploy] 模式: SQLite 持久卷（/health 应显示 db=sqlite、redis=disabled）'
        }
        Write-Host '[js-next deploy] 常用命令: .\scripts\deploy.ps1 -Action status | logs | down [-Purge]'
      } else {
        Write-Host "[js-next deploy] 警告: 等待 http://127.0.0.1:$serverPort/health 超时，请执行 .\scripts\deploy.ps1 -Action logs 查看容器日志。" -ForegroundColor Yellow
        exit 1
      }
    }
    'down' {
      $downArgs = $composeArgs + @('down', '--remove-orphans')
      if ($Purge) { $downArgs += '--volumes' }
      & docker @downArgs
      if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
      if ($Purge) {
        Write-Host "[js-next deploy] 已停止并删除项目 $projectName 的容器、网络与命名卷（数据不可恢复）。" -ForegroundColor Yellow
      } else {
        Write-Host "[js-next deploy] 已停止并移除项目 $projectName 的容器与网络；命名卷保留（下次 up 数据仍在）。彻底清除请加 -Purge。" -ForegroundColor Green
      }
    }
    'restart' {
      & docker @composeArgs restart
      if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
    }
    'status' {
      & docker @composeArgs ps -a
      if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
    }
    'logs' {
      if ($Service) { & docker @composeArgs logs -f --tail 120 $Service } else { & docker @composeArgs logs --tail 120 }
      if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
    }
    'health' {
      $serverPort = if ($env:SERVER_PORT) { $env:SERVER_PORT } else { '3001' }
      try {
        $resp = Invoke-WebRequest -UseBasicParsing -Uri "http://127.0.0.1:$serverPort/health" -TimeoutSec 5
        Write-Host "[js-next deploy] /health ($($resp.StatusCode)): $($resp.Content)" -ForegroundColor Green
      } catch {
        Fail "无法访问 http://127.0.0.1:$serverPort/health ：$($_.Exception.Message)"
      }
    }
  }
} finally {
  Pop-Location
}
