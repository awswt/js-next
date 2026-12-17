# js-next

> 面向现代引擎与跨端体验重构的 3D 东方奇幻策略回合制游戏工程（灵感致敬经典《将神》），支持 **Web 3D 浏览器** 与 **Android APK** 双端游玩，并内置权威服务端支持异步神将榜与实时联网 PK 对战。

## 项目定位

- **玩法核心**：浮空岛领地建设 + 九宫格（3×3）排兵布阵 + 怒气回合制 3D 战斗 + 武将/装备/星灵/护符/科技树养成 + 联网 PK 对战。
- **次世代技术重构**：摒弃老旧页游架构，采用现代 WebGPU/WebGL2 渲染管线、PBR 物理材质、GPU 实例化粒子特效与权威服务端战报回放架构，追求 60 FPS 流畅体验与现代新国潮 UI 审美。

## 技术栈

| 模块 | 技术选型 |
| --- | --- |
| **Monorepo** | `pnpm` Workspaces + `Turborepo` + TypeScript 5 (Strict) |
| **前端 3D 客户端** | Vite 6 + React 19 + Three.js (`@react-three/fiber` / `@react-three/drei` / `wawa-vfx`) + Tailwind CSS 4 + Zustand |
| **权威游戏服务端** | Node.js + Fastify 5 + WebSocket（可选 Colyseus 房间）+ Drizzle ORM（本地 SQLite / 联机 PostgreSQL + Redis） |
| **共享引擎内核** | `@js/shared`（Zod 协议、确定性九宫格战斗引擎、属性与战力公式） |
| **移动端封装** | Capacitor 7（横屏沉浸式 Android APK） |
| **资产处理管线** | Python 3.13 (`UnityPy` + `Pillow`) + `glTF-Transform`（Meshopt/Draco/WebP/KTX2） |

## 仓库目录结构（规划）

```text
js-next/
├── apps/
│   ├── client/          # React 19 + Three.js (R3F) 3D 前端客户端（含 Capacitor Android 壳）
│   └── server/          # Fastify 5 + WebSocket + Drizzle 权威游戏服务端
├── packages/
│   └── shared/          # 前后端共享：协议 Schema、确定性九宫格战斗引擎、数值公式
├── data/
│   └── tables/          # 数据驱动游戏配置表（JSON）
├── tools/
│   └── extractor/       # 资产转换与压缩脚本
└── docker-compose.yml   # 多人联机公网部署配置
```

## 快速开始（Phase 1 脚手架就绪后）

```bash
# 安装依赖
pnpm install

# 一键并发启动前端 (:5173) 与权威服务端 (:3001)
pnpm dev

# 全仓类型检查与战斗引擎单元测试
pnpm typecheck
pnpm test
```

### Windows 一键启动（本地开发）

双击或命令行运行仓库根目录的 [`start-jiangshen.bat`](start-jiangshen.bat)：自动检查 Node.js（>=22）与 pnpm，首次自动 `pnpm install`，在独立窗口分别启动权威服务端（:3001）与前端（:5173），等待 `http://127.0.0.1:3001/health` 通过后打开 `http://localhost:5173`。脚本不会结束已有进程（端口已被占用时复用）；关闭时只需在两个新窗口各按一次 `Ctrl+C` 或关闭窗口。设置环境变量 `JS_NEXT_CHECK_ONLY=1` 可只做环境与端口干跑检查。

## Docker 一键部署（Phase 6）

前置：Docker Desktop（daemon 运行中，含 Docker Compose v2）。项目名固定为 **`js-next-p6`**，容器/网络/数据卷均带该前缀，不会触碰本机其它容器或卷。构建上下文为**仓库根目录**。

```powershell
# 在仓库根目录（PowerShell 5.1+ / 7 均可）
.\scripts\deploy.ps1 -Action up                    # 默认 SQLite 模式：server + nginx
.\scripts\deploy.ps1 -Action up -Mode postgres     # PostgreSQL 16 + Redis 7 + server + nginx
.\scripts\deploy.ps1 -Action status                # 查看 js-next-p6 全部容器状态
.\scripts\deploy.ps1 -Action logs -Service server  # 查看日志（不带 -Service 显示全部）
.\scripts\deploy.ps1 -Action health                # 请求 /health
.\scripts\deploy.ps1 -Action down                   # 停止并移除本项目容器/网络，保留数据卷
.\scripts\deploy.ps1 -Action down -Purge            # 连同 js-next-p6 自己的命名卷一起删除（数据不可恢复）
```

- 脚本首次运行若缺少 `JWT_SECRET`（及 postgres 模式的 `POSTGRES_PASSWORD`），会在仓库根 `.env`（已 gitignore）自动追加随机生成的密钥，绝不硬编码真实密钥、不覆盖已有配置。
- 等价的原生命令：
  ```powershell
  $env:JWT_SECRET = '<至少 16 字符的随机串>'
  docker compose -p js-next-p6 -f docker-compose.yml up -d --build
  docker compose -p js-next-p6 --profile pg -f docker-compose.yml -f docker-compose.postgres.yml up -d --build
  ```
- **入口地址**：Web `http://localhost:8080`（nginx 托管 Vite 静态站，SPA fallback，并反代 `/api`、`/ws`（WebSocket Upgrade）与 `/health` 到 server:3001）；服务端直连 `http://localhost:3001/health`。若 3001/8080 被占用，可在调用前设置 `$env:SERVER_PORT='13001'; $env:WEB_PORT='18080'`（或写入 `.env` 的 `SERVER_PORT`/`WEB_PORT`）。
- **SQLite 模式**：数据持久化在命名卷 `js-next-p6_sqlite-data`（容器内 `/app/data/db`）；启动时自动执行 `apps/server/drizzle/` 迁移。
- **PostgreSQL + Redis 模式**（`-Mode postgres` / `--profile pg`）：`server` 以 `DB_DIALECT=postgres`、`DATABASE_URL=postgresql://…@postgres:5432/…` 启动，真实使用 drizzle-orm `node-postgres` 驱动连接 `postgres:16-alpine`，首次启动自动执行 `apps/server/drizzle-pg/` 初始迁移并记录于 `drizzle.__drizzle_migrations`；同时接入 `redis:7-alpine`。PG 数据卷 `js-next-p6_pg-data`、Redis 卷 `js-next-p6_redis-data`（AOF）。PG/Redis 端口仅绑定 `127.0.0.1`（默认 55432/56379）供本机调试。
- **Redis 可选**：不设 `REDIS_URL`（或留空）时零连接零报错，`/health` 显示 `redis: "disabled"`；设置后仅用于启动探测/健康检查 `up|down` 与优雅关闭，当前**不用于业务缓存、会话或 WebSocket 跨实例广播**。
- 镜像：`apps/server/Dockerfile`（Node 22 bookworm-slim，pnpm workspace 多阶段构建，运行阶段仅生产依赖 + 非 root `node` 用户，内置 `drizzle/`、`drizzle-pg/` 迁移与 `data/tables/seed` 配置表，`HEALTHCHECK` 探测 `/health`）；`apps/client/Dockerfile`（构建 Vite 静态资源 → `nginx:1.27-alpine`，配置见 `deploy/nginx.conf`）。前端通过同源相对路径 `/api`、`/ws` 访问后端（开发模式由 Vite proxy 转发，生产由 nginx 转发）。

### 环境变量（服务端）

| 变量 | 说明 | 默认 |
| --- | --- | --- |
| `JWT_SECRET` | JWT 签名密钥，**生产必填**且长度 ≥ 16（推荐 32 字节随机 hex）；`NODE_ENV=production` 缺失即启动失败 | 仅非生产有开发兜底值 |
| `DB_DIALECT` | `sqlite` \| `postgres` | `sqlite` |
| `DATABASE_URL` | sqlite: `file:...`；postgres: `postgresql://...` | `file:<apps/server>/data/jiangshen.db` |
| `REDIS_URL` | 可选；支持 `redis://`、`rediss://`，空白视为未配置，非法 URL 启动报错 | 未配置（零连接） |
| `ENABLE_GM` | GM 调试台开关：仅严格等于字符串 `'true'` 开启，其它/未设置均关闭 | `false`（Compose 中 `${ENABLE_GM:-false}`；**生产请保持 false**） |
| `PORT` / `HOST` | 监听端口/地址 | `3001` / `0.0.0.0` |
| `TABLES_DIR` | 配置表目录（相对 `apps/server` 或绝对路径） | `../../data/tables/seed`（容器内 `/app/data/tables/seed`） |
| `CORS_ORIGIN` | 允许的跨域来源 | `*` |
| `POSTGRES_USER/PASSWORD/DB` | 仅 compose 的 PG profile 使用；生产务必覆盖默认开发口令 | `jsnext` / `jsnext_p6_dev_only` / `jsnext` |
| `SERVER_PORT` / `WEB_PORT` / `PG_HOST_PORT` / `REDIS_HOST_PORT` | 仅 compose 宿主机端口映射 | `3001` / `8080` / `55432` / `56379` |

## Android 客户端

位于 [`apps/client/android`](apps/client/android)，使用 Capacitor 7 封装，应用 ID 为 `com.jiangshen.game`。Web 资源全部随 APK 本地打包（不使用远程 `server.url`）；服务器地址在登录页配置并保存到本机，模拟器访问宿主机服务端时可填 `http://10.0.2.2:3001`，真机填可访问的局域网/公网地址。

环境要求：JDK 21、Android SDK（platform 35、build-tools 35.0.0），并设置 `ANDROID_HOME` / `JAVA_HOME`。

```powershell
# 1) 先重建 Web 生产包（prebuild 会生成内置英雄 GLB），再同步到 Android 工程
pnpm --filter @js/client build
cd apps/client

# 2) Debug APK（Gradle Wrapper，产物在 android/app/build/outputs/apk/debug）
pnpm run android:apk

# 3) Release APK（可选；未配置签名时为 unsigned，产物在 android/app/build/outputs/apk/release）
pnpm run android:apk:release
```

- Debug 安装：`adb -s <设备序列号> install -r apps/client/android/app/build/outputs/apk/debug/app-debug.apk`。
- Release 签名：在 `apps/client/android/keystore.properties`（已 gitignore）中配置 `storeFile`、`storePassword`、`keyAlias`、`keyPassword`；密钥文件放入 `apps/client/android/keystore/`（同样已 gitignore），**不要把密钥或口令提交到仓库**。未提供该文件时 Gradle 走无签名 release 构建。
- 本机 MuMu 模拟器（`127.0.0.1:16448`）实测：自动旋转横屏、状态栏全屏隐藏、游客一键开局进入主城、主殿升级弹窗后返回键关闭弹窗、设置面板与 WebSocket「已连接」。Phase 6 实机记录与未覆盖项以工作区根目录的 [`PHASE6_AUDIT_HANDOFF.md`](../PHASE6_AUDIT_HANDOFF.md) 为准。

## 声明

本项目仅用于个人技术研究、现代 3D 全栈工程实践与经典玩法纪念，**不包含也不分发任何第三方受版权保护的原版美术、音频或 APK 文件**，且无任何商业充值与付费功能。
