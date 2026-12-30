# js-next — 《将神》现代重制版

[![License: MIT](https://img.shields.io/badge/License-MIT-e8c982.svg)](./LICENSE)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.9_Strict-3178c6.svg)](https://www.typescriptlang.org/)
[![Three.js](https://img.shields.io/badge/Three.js-0.187_%2F_R3F_9-black.svg)](https://threejs.org/)
[![React](https://img.shields.io/badge/React-19-61dafb.svg)](https://react.dev/)
[![Fastify](https://img.shields.io/badge/Fastify-5-000000.svg)](https://fastify.dev/)
[![Capacitor](https://img.shields.io/badge/Capacitor-7_Android-119eff.svg)](https://capacitorjs.com/)

> 面向现代 3D Web 与跨端体验重构的东方奇幻策略回合制游戏全栈开源工程（致敬经典策略回合制游戏《将神》），支持 **Web 3D 浏览器** 与 **Android APK** 双端游玩，并内置权威服务端与独立运营后台（LiveOps Studio），支持异步神将榜、大型国战与实时联网 PK 对战。

---

## 当前状态（2026-12-30 `main`）

- **已合入里程碑**：阶段 1–5（Wave R1–R5，`v1.0.0-ts` 基准）、阶段 6（Wave 6A 高频养成与自动征战托管 / Wave 6B 高阶 PVE 副本与三大新副本 / Wave 6C 主城驱怪、巡查与军团玩法群）、阶段 7（v1.2 战斗冷却、洛书阵核、木人机关、打坐冥想、组队战积分/旧商店/跨服竞猜、校场夺帅、好友侦察、全服战报、俱乐部福利会、点将台、小秘书、防沉迷开关、12 将 48 条核心 VO 与 D-01 首批 12 将三阶差异立绘 + `webgl-rig-v2` Live2D 运行时）、`backlog-v2` 专属任务与解码收口（神将专属链、9 部橙将幻境、统一明月/赵云线）以及战斗性能/着色器预热专项优化。
- **核心实盘规模**：60 个服务端路由、90 个业务服务、125 张 Drizzle 静态双栈表定义（SQLite 30 条迁移至 `0029` / PG 28 条迁移至 `0027`，叠加 Wave 6/7/WP13/橙将幻境幂等建表共 155+ 张表）、69 份配置种子（421 武将、3,320 技能、75 章 450 关）；客户端全量内置 137 套 36–47 骨共享骨架、63 套章节战场 + 23 套通用战场（`cdnCampaigns=0`）、780/780 套翻新 VFX、`sfx_v2` 126 条音效、48 条核心武将 `voice_v2` 语音与 4 套 Live2D 运行包。
- **剩余待办与排期**：见 [`docs/REMAINING-PARITY-AND-BACKLOG.md`](./docs/REMAINING-PARITY-AND-BACKLOG.md) 与 [`docs/plans/PARITY-GAP-AUDIT-PLANS-INDEX.md`](./docs/plans/PARITY-GAP-AUDIT-PLANS-INDEX.md)（`PARITY-F01`～`F12`、D-05 剩余 12 个旧提取脚本迁移、阶段 7 MuMu 16 项真机证据补录与 Android APK 重新打包）。

---

## 核心特性

- **清透东方幻想 3D 视听**：昼景悬空仙宫主城（含 14 初始地块、10 座外环景观建筑、WP12 建筑 3D 投影与四灵兽奇遇）、137 套 36–47 骨原模翻新共享骨架、421 武将 2D 立绘/头像（含主角四形态 8 张独立立绘、D-01 首批 12 将三阶差异立绘与 `webgl-rig-v2` Live2D 运行时）与「象牙宣纸 × 琉璃星穹」亮底卷轴 16:9 横屏手游 UI。
- **确定性 4×4 阵法怒气回合制战斗**：前后端共享 `@js/shared` 确定性引擎（Seeded PRNG），支持 4×4 拖拽布阵与阵型科技解锁、洛书阵核拼图、多套阵容预设原子换装、灵兽开场施法与 3D 回放、45 种高频原版特技、63 套章节战场 + 23 套通用战场与 780/780 套全内置翻新 VFX、`sfx_v2` 126 条音效、48 条核心武将中文 VO 及现代/怀旧双配乐切换。
- **全系统养成、75 章征战与联网玩法**：70 主线 + 5 秘境试炼（450 关卡，支持自动征战托管）、统一 WP10 炼器阁（装备/附魔采石/护符/法宝/宝石/符石/1,200 节点科技树）、皇陵地宫、洞天福地、封魔协作、外传/精英战役、大富翁试炼迷宫、天界征战、9 部橙将幻境、木人机关、打坐冥想、神将录/将星/武将互换/修为兑换/神格采矿、龙仙界、封神榜、47 城国战、突袭/乱斗/营救/天梯/组队战积分/跨服争霸与竞猜/校场夺帅、俱乐部福利会、点将台、小秘书、万宝天阁商城、盛典活动中心、异步神将榜与 WebSocket 实时盲选 PK。
- **双栈数据库与独立后台**：Drizzle ORM 同步维护 SQLite 与 PostgreSQL 16 双栈表结构（125 张静态 Schema 表 + Wave 6/7/WP13 幂等运行表），配独立 `apps/admin` 运营后台（`:5174`，线上 `/admin` 托管），并支持 Docker Compose 与 Capacitor 7 横屏沉浸式 Android APK 打包。
- **服务端权威与安全防线**：全路由 Zod 校验、等级解锁守卫、事务串行保护与动态全表 HMAC-SHA256 存档签名验签；法币支付默认 `PAYMENT_CHANNELS_ENABLED=false`（fail-closed）。

---

## 技术栈

| 模块 | 技术选型 |
| --- | --- |
| **Monorepo** | `pnpm@11.25.0` Workspaces + `Turborepo` + TypeScript 5.9（`strict` + `noUncheckedIndexedAccess`） |
| **前端 3D 客户端** | Vite 6.4 + React 19.3 + Three.js 0.187 (`@react-three/fiber` 9.8 / `@react-three/drei` / `three.quarks` / `UnityVfxRuntime`) + Tailwind CSS 4 + Zustand + Framer Motion |
| **独立运营后台** | `@js/admin`（Vite 6 + React 19 + Tailwind CSS 4，端口 `5174`） |
| **权威游戏服务端** | Node.js + Fastify 5.12 + `@fastify/websocket` + Drizzle ORM 0.45（PostgreSQL 16 / SQLite 双栈 + Redis 7） |
| **共享引擎内核** | `@js/shared`（Zod 4.6 协议、确定性 4×4 战斗引擎、统一战力与共享公式） |
| **移动端封装** | Capacitor 7.6（横屏沉浸式 Android APK） |
| **资产版本管理** | Git LFS（`apps/client/public/assets/` 与 `apps/client/public/anime-heroes/`） |

---

## 仓库目录结构

```text
js-next/
├── apps/
│   ├── client/               # React 19 + Three.js (R3F) 3D 前端客户端（含 Capacitor Android 壳）
│   ├── server/               # Fastify 5 + WebSocket + Drizzle 权威游戏服务端（PG16 / SQLite 双栈）
│   └── admin/                # Vite 6 + React 19 + Tailwind 4 独立运营后台（LiveOps Studio，端口 5174）
├── packages/
│   └── shared/               # 前后端共享：Zod 契约、确定性 4×4 战斗引擎、数值公式
├── data/
│   └── tables/seed/          # 脱敏数据驱动配置表（69 份种子：421 武将、3,320 技能、75 章 450 关等）
├── deploy/                   # Nginx 反向代理与生产部署配置
├── docs/                     # 项目唯一权威文档中心（SSOT：路线图、剩余差异账本、架构、策划、美术/声音与任务单）
├── scripts/                  # Docker 部署与资产同步脚本
├── tools/                    # 资产提取与导入校验脚本
├── docker-compose.yml        # SQLite 默认部署编排
├── docker-compose.postgres.yml # PostgreSQL 16 + Redis 7 联机扩展编排
├── start-jiangshen.bat       # Windows 本地一键启动脚本
├── LICENSE                   # MIT 开源许可证与版权声明
├── CONTRIBUTING.md           # 开源贡献指南
├── CODE_OF_CONDUCT.md        # 社区行为准则
└── SECURITY.md               # 安全政策与漏洞反馈指引
```

---

## 文档导航（[`docs/`](./docs/)）

| 文档 | 说明 |
| --- | --- |
| [开发路线图](./docs/ROADMAP.md) | 已完成里程碑总表（Phase 0–10 / 阶段 1–7 / backlog-v2 收口）与当前后续排期 |
| [当前剩余差异与后续排期总账](./docs/REMAINING-PARITY-AND-BACKLOG.md) | 对齐 `main` 实盘代码的真实剩余待办、D-05 遗留提取脚本与发版观察项 |
| [玩法对齐缺口任务单总索引](./docs/plans/PARITY-GAP-AUDIT-PLANS-INDEX.md) | 原版玩法/活动接入复核拆出的 12 份待执行落地任务单（`PARITY-F01`～`F12`） |
| [长期记忆索引](./docs/MEMORY.md) & [架构决策日志（ADR）](./docs/memory/DECISIONS.md) | 已验证环境事实、原版真源索引与核心技术裁决 |
| [游戏策划案（GDD）](./docs/DESIGN.md) | 核心循环、经济资源、4×4 战斗与各玩法系统边界 |
| [全栈技术架构](./docs/ARCHITECTURE.md) | Monorepo 划分、双栈数据库与幂等建表、3D 按需释放管线与实时 PK |
| [UI 与画风升级规范](./docs/ART_DIRECTION.md) | 象牙宣纸 × 琉璃星穹双轨 UI 令牌、D-06 画风与原模翻新规范 |
| [工程规范与合规准则](./docs/RULES.md) | 代码质量、权威性红线、单包串行测试限流与开源边界 |
| [三方协作与审计契约](./docs/AGENTS.md) | DSH + Codex + Antigravity 分工、`js-origin` 检索规范、三阶段审计流程与门禁 |
| [Skills 与双端规范矩阵](./docs/SKILLS.md) | Web 3D、Android 横屏适配、手势与性能基准 |
| [美术与音频文档中心](./docs/art/README.md) | [统一原模翻新方案](./docs/art/UNIFIED_ART_UPGRADE_PLAN.md)、[3D 压缩与按需释放规范](./docs/art/ASSET-COMPRESSION-AND-LOADING-NORM.md)、[美术圣经](./docs/art/art-bible.md)、[声音圣经](./docs/art/sound-bible.md)、[SFX 管线说明](./docs/audio/sfx_v2_README.md) 与 [VO 录制规范](./docs/audio/voice/VOICE-RECORDING-SPEC.md) |

---

## 快速开始

### 前置依赖
- Node.js `>= 22`
- `pnpm@11.25.0`
- Git LFS（用于拉取 `apps/client/public/assets/` 与 `anime-heroes/` 衍生资产）

```bash
# 1. 克隆并拉取 LFS 资产
git clone https://github.com/awswt/js-next.git
cd js-next
git lfs pull

# 2. 安装依赖
pnpm install

# 3. 启动前端 (:5173) 与权威服务端 (:3001)
pnpm dev

# 4. 类型检查、单包串行限流单元测试（防拉满 CPU）与生产构建
pnpm typecheck
pnpm --filter @js/shared exec vitest run --maxWorkers=10
pnpm --filter @js/server exec vitest run --maxWorkers=10
pnpm --filter @js/client exec vitest run --maxWorkers=10
pnpm build
```

### Windows 一键启动

双击或命令行运行仓库根目录的 [`start-jiangshen.bat`](./start-jiangshen.bat)：自动检测 Node.js 与 pnpm、首次运行自动安装依赖、拉起服务端（`:3001`）与前端（`:5173`）并在健康检查通过后打开浏览器。设置 `JS_NEXT_CHECK_ONLY=1` 可执行干跑检查。

### 组件工坊（Storybook 11）

```bash
pnpm --filter @js/client storybook         # http://127.0.0.1:6006
pnpm --filter @js/client build-storybook
```

---

## Docker 一键部署

前置：Docker Desktop（含 Docker Compose v2）。项目名固定为 `js-next-p6`。

```powershell
# 默认 SQLite 模式（Web 入口 http://localhost:8080）
.\scripts\deploy.ps1 -Action up

# PostgreSQL 16 + Redis 7 模式
.\scripts\deploy.ps1 -Action up -Mode postgres

# 状态 / 健康检查 / 停止
.\scripts\deploy.ps1 -Action status
.\scripts\deploy.ps1 -Action health
.\scripts\deploy.ps1 -Action down
```

### 核心服务端环境变量

| 变量 | 说明 | 默认值 |
| --- | --- | --- |
| `JWT_SECRET` | JWT 与存档签名密钥（**生产必填**且长度 ≥ 16） | 非生产环境含开发兜底值 |
| `DB_DIALECT` | 数据库方言 `sqlite` \| `postgres`（主开发与联机推荐 `postgres`） | `sqlite` |
| `DATABASE_URL` | 数据库连接串 | `file:<apps/server>/data/jiangshen.db` |
| `REDIS_URL` | 可选 Redis 地址（探活与健康检查） | 未配置 |
| `ENABLE_GM` | 旧版 GM 接口兼容开关（生产请保持 `false`，由 `apps/admin` 承接） | `false` |
| `PAYMENT_CHANNELS_ENABLED` | 真实法币支付通道开关（`fail-closed`），关闭时免费/元宝/CDK 与活动正常可用 | `false` |
| `ALLOW_GM_MOCK_RECHARGE` | 允许后台 GM 模拟入账；生产仅显式 `'true'` 才开放 | `false` |
| `PAYMENT_CALLBACK_SECRET` | 受信支付回调密钥（请求头 `X-Payment-Callback-Secret`） | 未配置 |
| `ADMIN_CONSOLE_KEY` | 独立后台与活动窗口管理密钥 | 未配置 |
| `PORT` / `HOST` | 服务端监听端口与地址 | `3001` / `0.0.0.0` |
| `TABLES_DIR` | 配置表路径 | `../../data/tables/seed` |
| `CORS_ORIGIN` | 允许的跨域来源 | `*` |

---

## Android 客户端构建

Android 壳工程位于 [`apps/client/android`](./apps/client/android)，基于 Capacitor 7 封装（应用 ID：`com.jiangshen.game`），需要 JDK 21 与 Android SDK（API 35）。

```bash
pnpm --filter @js/client build
cd apps/client
pnpm run android:apk           # 构建 Debug APK
pnpm run android:apk:release   # 构建 Release APK（本地需配置未入库的 keystore.properties）
```

> 严禁将 `keystore.properties`、`*.keystore` / `*.jks` 或密钥口令提交至仓库。

---

## 参与贡献、安全与开源协议

- 请阅读 [CONTRIBUTING.md](./CONTRIBUTING.md)、[CODE_OF_CONDUCT.md](./CODE_OF_CONDUCT.md) 与 [SECURITY.md](./SECURITY.md)。
- 代码与自主创作/衍生内容基于 **[MIT License](./LICENSE)** 开源。
- 本项目仅用于个人技术研究与经典玩法纪念，**不包含也不分发任何第三方受版权保护的原版美术、音频、脚本或商业游戏二进制文件**，且无任何商业充值与付费功能。
