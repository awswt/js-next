# js-next — 《将神》现代重制版

[![License: MIT](https://img.shields.io/badge/License-MIT-e8c982.svg)](./LICENSE)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.9_Strict-3178c6.svg)](https://www.typescriptlang.org/)
[![Three.js](https://img.shields.io/badge/Three.js-0.187_%2F_R3F_9-black.svg)](https://threejs.org/)
[![React](https://img.shields.io/badge/React-19-61dafb.svg)](https://react.dev/)
[![Fastify](https://img.shields.io/badge/Fastify-5-000000.svg)](https://fastify.dev/)
[![Capacitor](https://img.shields.io/badge/Capacitor-7_Android-119eff.svg)](https://capacitorjs.com/)

> 面向现代 3D Web 与跨端体验重构的东方奇幻策略回合制游戏全栈开源工程（灵感致敬经典策略回合制游戏《将神》），支持 **Web 3D 浏览器** 与 **Android APK** 双端游玩，并内置权威服务端支持异步神将榜与实时联网 PK 对战。

---

## 当前版本

- **`v1.0.0-ts`（2026-12-28）**：阶段 1–5（Wave R1–R5）全部合入 `main`。覆盖发奖与存档安全、4×4 战斗底座与灵兽回放、双轨清理与战力统一、主城/军团/社交与玩家商城、RMB 直购礼包配置框架（`PAYMENT_CHANNELS_ENABLED` 默认关闭、fail-closed）、主角星灵科技修为扣费与 `army_stars` 760 行完整天赋表、主城/战场 DrawCall 治理（主城 78/79/80、战场 64/77/80）以及 Chrome 110 WebView CSS 门禁。
- **Release APK**（`app-release.apk`，本地签名构建，签名密钥不入库）：495,651,174 字节，SHA-256 `e7f1c5fc99bd7ed508b3f0e7606cdb29b714d9565dd702ef1162f40e75f8232e`，已在 MuMu 12（Android WebView 110.0.5481.154.1）完成登录 → 主城 → 征战 → 剧情 → 3D 战斗 → 结算 → 再战全链路验收。
- **发布说明与遗留项**：[`FULL-GAMEPLAY-PARITY-DIFF-REPORT-20261225.md`](./docs/FULL-GAMEPLAY-PARITY-DIFF-REPORT-20261225.md) · [`HANDOFF-20261227-WAVE-R5-RMB-MALL.md`](./docs/memory/handoffs/HANDOFF-20261227-WAVE-R5-RMB-MALL.md)（武将同名去重、地宫/洞天协议深度、07–12 养成长尾等留待 v1.1 M0-B 批次）。

---

## 核心特性

- **清透二次元东方幻想视听**：昼景悬空仙宫主城（动态云海、体积光柱、三渲二 NPR 着色）、全屏无裁切角色展示舞台（395 名武将三阶立绘切换与鉴赏灯箱）与全量 395 位 15 骨 3D 骨骼武将模型。
- **确定性九宫格怒气回合制战斗**：前后端共享 `@js/shared` 确定性引擎（Mulberry32 PRNG），支持 3×3 拖拽布阵、1x/2x/3x 倍速回放、大招斜切 Cut-in、24 份 Pro 战斗粒子特效与全武器家族音效同步（`howler.js` + `three.quarks`）。
- **全系统养成、75 章征战与联网玩法**：70 章原版主线 + 5 章秘境试炼（450 关卡、主城建筑 Lv.30、最高 9 将大阵）、武将招募、装备洗练、星灵星座、护符、科技树、灵兽助战、秘宝迷宫、押镖劫镖、世界聊天、异步神将榜与 WebSocket 实时盲选 PK。
- **双端运行与零运维部署**：支持本地 SQLite（WAL）零配置启动，也支持 PostgreSQL 16 + Redis 7 Docker Compose 一键部署，并封装为 Capacitor 7 横屏沉浸式 Android APK。
- **服务端权威与安全防线**：全路由 Zod 校验 + 数据库串行事务保护，生产模式下启用 HMAC-SHA256 防篡改存档导出/导入签名校验。

---

## 技术栈

| 模块 | 技术选型 |
| --- | --- |
| **Monorepo** | `pnpm` Workspaces + `Turborepo` + TypeScript 5（`strict` + `noUncheckedIndexedAccess`） |
| **前端 3D 客户端** | Vite 6 + React 19 + Three.js (`@react-three/fiber` / `@react-three/drei` / `three.quarks`) + Tailwind CSS 4 + Zustand + Framer Motion |
| **权威游戏服务端** | Node.js + Fastify 5 + `@fastify/websocket` + Drizzle ORM（SQLite / PostgreSQL + Redis） |
| **共享引擎内核** | `@js/shared`（Zod 协议、确定性九宫格战斗引擎、属性与战力公式） |
| **移动端封装** | Capacitor 7（横屏沉浸式 Android APK） |
| **资产版本管理** | Git LFS（`apps/client/public/assets/` 与 `apps/client/public/anime-heroes/`） |

---

## 仓库目录结构

```text
js-next/
├── apps/
│   ├── client/               # React 19 + Three.js (R3F) 3D 前端客户端（含 Capacitor Android 壳）
│   ├── server/               # Fastify 5 + WebSocket + Drizzle 权威游戏服务端（SQLite / PG16 双栈）
│   └── admin/                # Vite 6 + React 19 + Tailwind 4 独立运营后台（LiveOps Studio，端口 5174）
├── packages/
│   └── shared/               # 前后端共享：协议 Schema、确定性战斗引擎、数值公式
├── data/
│   └── tables/seed/          # 脱敏数据驱动配置表（武将、技能、关卡、星灵、科技、设计卡）
├── deploy/                   # Nginx 反向代理与生产部署配置
├── docs/                     # 项目唯一权威文档中心（SSOT：架构、策划、美术/声音圣经、路线图、审计与归档）
├── scripts/                  # Docker 部署与辅助脚本
├── tools/extractor/          # 资产提取、转换与压缩脚手架脚本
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
| [游戏策划案（GDD）](./docs/DESIGN.md) | 核心循环、经济资源、战斗与系统边界 |
| [全栈技术架构](./docs/ARCHITECTURE.md) | Monorepo 划分（含 `apps/admin`）、3D 渲染管线、双栈数据库与实时 PK |
| [UI 与画风升级规范](./docs/ART_DIRECTION.md) | 象牙宣纸 × 琉璃星穹双轨 UI 令牌、组件纪律与渲染规范 |
| [开发路线图](./docs/ROADMAP.md) | 全阶段里程碑总览、当前美术升级与后续玩法修复排期 |
| [长期记忆索引](./docs/MEMORY.md) & [架构决策日志（ADR）](./docs/memory/DECISIONS.md) | 已验证环境事实、当前生效架构结论与重大技术裁决 |
| [工程规范与合规准则](./docs/RULES.md) | 代码质量、权威性红线、PG16/SQLite 双栈迁移与开源边界 |
| [多 Agent 协作契约](./docs/AGENTS.md) | DSH + AGY + Gemini 协同分工与独立审计门禁 |
| [Gemini 审计工作指南](./docs/GEMINI.md) | 独立任务审计核查清单 |
| [Skills 与双端规范矩阵](./docs/SKILLS.md) | Web 3D、Android 横屏适配、手势与性能基准 |
| [美术与音频文档中心](./docs/art/README.md) | 含 [统一原模翻新升级方案](./docs/art/UNIFIED_ART_UPGRADE_PLAN.md)、[美术圣经](./docs/art/art-bible.md)、[声音圣经](./docs/art/sound-bible.md) 与 [精细化半自动规范](./docs/art/ART_SEMI_AUTO_REFINEMENT_SPEC.md) |
| [全量玩法对照审计总报告](./docs/FULL-GAMEPLAY-PARITY-DIFF-REPORT-20261225.md) | 81 章全量差异审查与「先美术底座升级、后核心玩法修复」首要任务排期 |
| [SFX 音效管线文档](./docs/audio/sfx_v2_README.md) | `sfx_v2` 音效库（已扩充至 126 条）声学设计与复验说明 |
| [历史归档目录](./docs/archive/) | 已完结的 Phase 8.5 / 9 / 9.5 / 9.6 / 9.7 / 10 方案与早期审计只读存档 |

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

# 3. 一键并发启动前端 (:5173) 与权威服务端 (:3001)
pnpm dev

# 4. 运行全仓类型检查、单元测试与生产构建
pnpm typecheck
pnpm test
pnpm build
```

### Windows 一键启动

双击或命令行运行仓库根目录的 [`start-jiangshen.bat`](./start-jiangshen.bat)：自动检测 Node.js 与 pnpm、首次运行自动安装依赖、分别拉起权威服务端（`:3001`）与前端（`:5173`）并在健康检查通过后打开浏览器。设置环境变量 `JS_NEXT_CHECK_ONLY=1` 可执行干跑检查。

### 组件工坊（Storybook 11）

客户端内置 Storybook，用于脱离权威服务端与 Three.js 场景，快速调试和验收界面组件：

```bash
# 开发模式：http://127.0.0.1:6006 （热更新，无需启动 :3001 / :5173）
pnpm --filter @js/client storybook

# 构建静态站点到 apps/client/storybook-static（已在 .gitignore 中忽略）
pnpm --filter @js/client build-storybook
```

- 故事文件位于 `apps/client/src/stories/`，配置位于 `apps/client/.storybook/`（`preview.tsx` 已注入真实的 `src/index.css` 主题与全局样式）。
- 已覆盖：主城 HUD（顶栏、底部导航、音画设置、提示条、整栏合成预览）、弹窗与面板（弹窗骨架、画质设置、奖励/资源标签、音量控制）、战斗（战报回放、结算弹窗）、Phase5 组件套件，以及主题色板与玻璃材质速查。
- 故事通过 `src/stories/fixtures/` 的固定夹具（`midGamePlayerState`、`victoryReport`、`defeatReport` 等）与 `src/stories/helpers/seed.ts` 注入 Zustand 状态，不依赖网络与数据库；桌面（1440×900）与手机横屏（844×390）视口可在工具栏直接切换。

---

## Docker 一键部署

前置：Docker Desktop（含 Docker Compose v2）。项目名固定为 `js-next-p6`，容器、网络与命名卷均带该前缀。

```powershell
# 默认 SQLite 模式（server + nginx，Web 入口 http://localhost:8080）
.\scripts\deploy.ps1 -Action up

# PostgreSQL 16 + Redis 7 模式
.\scripts\deploy.ps1 -Action up -Mode postgres

# 查看状态 / 健康检查 / 停止（保留卷）
.\scripts\deploy.ps1 -Action status
.\scripts\deploy.ps1 -Action health
.\scripts\deploy.ps1 -Action down
```

- 首次运行如缺少 `JWT_SECRET`（及 postgres 模式的 `POSTGRES_PASSWORD`），脚本会在本地 `.env`（已 gitignore）自动生成随机密钥。
- 若本机 `3001` / `8080` 端口已被占用，可在执行前设置环境变量 `$env:SERVER_PORT` 与 `$env:WEB_PORT`。

### 核心服务端环境变量

| 变量 | 说明 | 默认值 |
| --- | --- | --- |
| `JWT_SECRET` | JWT 与存档签名密钥（**生产必填**且长度 ≥ 16） | 非生产环境含开发兜底值 |
| `DB_DIALECT` | 数据库方言 `sqlite` \| `postgres`（主开发与联机环境标准化推荐 `postgres`） | `sqlite` |
| `DATABASE_URL` | 数据库连接串 | `file:<apps/server>/data/jiangshen.db` |
| `REDIS_URL` | 可选 Redis 地址（仅探活/健康检查与优雅关闭） | 未配置 |
| `ENABLE_GM` | 旧版 GM 接口兼容开关（生产已由独立 `apps/admin` + `requireAdminAccess` 承接，**生产请保持 `false`**） | `false` |
| `PAYMENT_CHANNELS_ENABLED` | 真实法币支付通道开关（`fail-closed`），仅 `'true'`/`'1'` 开启；关闭时玩家商城与活动预览、免费/元宝/CDK 参与仍可用 | `false` |
| `ALLOW_GM_MOCK_RECHARGE` | 允许后台 GM 模拟入账；生产环境仅显式 `'true'` 才开放 | `false` |
| `PAYMENT_CALLBACK_SECRET` | 受信支付渠道履约回调密钥（请求头 `X-Payment-Callback-Secret`）；未配置时回调接口关闭 | 未配置 |
| `ADMIN_CONSOLE_KEY` | VIP/后台与 P9.7 事件窗口管理密钥；未配置时受保护的管理接口禁用 | 未配置 |
| `PORT` / `HOST` | 服务端监听端口与地址 | `3001` / `0.0.0.0` |
| `TABLES_DIR` | 配置表路径 | `../../data/tables/seed` |
| `CORS_ORIGIN` | 允许的跨域来源 | `*` |

---

## Android 客户端构建

Android 壳工程位于 [`apps/client/android`](./apps/client/android)，基于 Capacitor 7 封装（应用 ID：`com.jiangshen.game`）。需要 JDK 21 与 Android SDK（API 35）。

```bash
pnpm --filter @js/client build
cd apps/client
pnpm run android:apk           # 构建 Debug APK
pnpm run android:apk:release   # 构建 Release APK（签名配置见下方说明）
```

Release 签名需在本地创建被 `.gitignore` 排除的 `apps/client/android/keystore.properties` 与 `apps/client/android/keystore/`，**严禁将签名密钥或口令提交到仓库**。更多真机与终验清单见 [Phase 6.5 交接单](./docs/PHASE6_5_KICKOFF_HANDOFF.md)。

---

## 参与贡献与安全

- 请阅读 [CONTRIBUTING.md](./CONTRIBUTING.md) 与 [CODE_OF_CONDUCT.md](./CODE_OF_CONDUCT.md) 了解分支与提交规范。
- 若发现安全漏洞或配置隐患，请遵循 [SECURITY.md](./SECURITY.md) 私下反馈。

---

## 开源协议与声明

- 代码与自主创作/衍生内容基于 **[MIT License](./LICENSE)** 开源。
- 本项目仅用于个人技术研究、现代 3D 全栈工程实践与经典玩法纪念，**不包含也不分发任何第三方受版权保护的原版美术、音频、脚本或商业游戏二进制文件**，且无任何商业充值与付费功能。
