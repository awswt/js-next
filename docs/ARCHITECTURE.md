# ARCHITECTURE.md — 现代全栈技术架构设计

本文件定义《将神》现代重制版的整体技术选型、Monorepo 工程结构、3D 渲染与资产管线、权威服务端架构、前后端通信协议与双栈持久化方案。

---

## 1. 技术栈总览（现代全栈 TypeScript）

| 层级 | 选型（实测版本） | 选型理由 |
| --- | --- | --- |
| **包管理与 Monorepo** | `pnpm@11.25.0` Workspace + `Turborepo` | 前后端、共享内核与独立后台类型零延迟联动 |
| **前端与后台框架** | Vite 6.4 + React 19.3 + TypeScript 5.9 | 玩家端 `apps/client` 与独立运营后台 `apps/admin` 物理隔离，互不污染包体 |
| **3D 渲染与特效** | Three.js 0.187 + `@react-three/fiber` 9.8 + `@react-three/drei` + `three.quarks` + `UnityVfxRuntime` | 支持原版 36–47 骨共享骨骼模型、63 套章节战场、780 套翻新 VFX 粒子/拖尾/显隐曲线回放与三渲二着色 |
| **游戏音频引擎** | [`howler.js`](https://github.com/goldfire/howler.js) | BGM 走 `html5: true` 适配 Android WebView 110 流式循环与怀旧/现代切换；SFX 走并发池 + `sfx_v2` 126 条（含原版 88 战斗音）；内置独立 VO 音轨通道 |
| **UI 与动效** | Tailwind CSS 4 + Zustand + Framer Motion | 「象牙宣纸 × 琉璃星穹」双轨视觉令牌（见 [`ART_DIRECTION.md`](./ART_DIRECTION.md)），全局 16:9 横屏画框，通过 WebView 110 兼容与零表格/零黑话门禁 |
| **服务端与联机** | Node.js (22+/26) + Fastify 5.12 + `@fastify/websocket` | REST 与实时 PK 房间统一走 Fastify WS + Zod 轻量 `PvpRoomManager` |
| **数据校验与协议** | Zod 4.6（`@js/shared` 单一真源） | 请求/响应/配置表/战斗协议全链路运行期校验 |
| **数据库与 ORM** | Drizzle ORM 0.45（PostgreSQL 16 + Redis 7 主栈 + `@libsql/client` SQLite 双栈同步） | 维护 `schema.sqlite.ts` / `schema.pg.ts` 共 **125 张表定义**（SQLite 26 条迁移 / PG 24 条迁移），兼顾本地单机与联机高并发 |
| **资产提取与压缩** | Python 3.13（`UnityPy` / `Pillow`）+ Blender 5.3 + ComfyUI + `@gltf-transform/cli@4.5.1` | 极致原模翻新 + WebP 贴图压缩（禁用 Draco/Meshopt，零额外移动端解码器） |
| **测试与打包** | Vitest + Playwright + Capacitor 7.6 Android | 确定性战斗与全链路接口回归 + 横屏沉浸式 Android APK |

---

## 2. 工作区边界与 Monorepo 目录结构

父工作区 `E:\google\workspace\js` 下的三仓分工：
- `js-next/`：主开发 Git 仓库（`https://github.com/awswt/js-next`，Public 开源；`docs/` 为权威文档唯一真相源）。
- `js-origin/`：原版 APK 完整解包检索仓（551 表、`tables.sqlite`、8,242 个 C# 文件、2,598 个 Java 文件、38 模块索引 `docs/MODULES.md` 与 `scripts/08_find.py`），查找原版玩法逻辑与产出时优先使用。
- `raw_assets/`：初次解包与烘焙 3D/动效、概念图目录，全程只读对照、严禁改动。

```text
E:\google\workspace\js\js-next\
├── package.json                  # 根脚本：dev / build / typecheck / test / art:* / db:*
├── pnpm-workspace.yaml
├── turbo.json
├── tsconfig.base.json
├── apps/
│   ├── client/                   # @js/client — 3D 游戏前端 + Capacitor 7 Android 壳
│   │   ├── public/assets/        # [Git LFS] 压缩后的 3D 模型、780 套 VFX、63 章节场景、音频与 P7 图标
│   │   ├── public/anime-heroes/  # [Git LFS] 396 武将 2D 立绘、头像与 71 张 Cut-in
│   │   └── src/
│   │       ├── scenes/
│   │       │   ├── capital/      # 3D 浮空岛主城、外环仙坊建筑、WP12 建筑投影、四灵兽事件与阻尼相机
│   │       │   └── battle/       # 3D 4×4 战场、36–47 骨共享骨架缓存、灵兽挂点、UnityVfxRuntime 与飘字
│   │       ├── ui/
│   │       │   ├── hud/          # 顶部资源栏、底部导航、即将开放与快捷入口
│   │       │   ├── overlays/     # ModalHost、BattleOverlay、SpectateBattleOverlay、Cut-in 与横幅
│   │       │   └── panels/       # 82 个业务面板（布阵、征战、炼器阁、万宝天阁 mall-v2、盛典 events-v2、WP8–WP15 等）
│   │       ├── stores/           # Zustand 状态管理（playerStore / battleStore / uiStore）
│   │       ├── audio/            # AudioManager（BGM/怀旧切换/SFX/VO 通道）与技能音效索引
│   │       ├── net/              # HTTP Client + WebSocket 客户端封装
│   │       └── assets/           # 静态资产注册表、视觉解析器与共享资源防误释放保护
│   ├── admin/                    # @js/admin — 独立运营后台 LiveOps Studio（端口 5174，线上由 /admin 托管）
│   └── server/                   # @js/server — 权威游戏服务端（Fastify 5 + Drizzle PG16/SQLite 双栈）
│       ├── data/                 # [Git 忽略] 本地 SQLite 数据库
│       ├── drizzle/              # SQLite 迁移脚本（26 条）
│       ├── drizzle-pg/           # PostgreSQL 16 迁移脚本（24 条）
│       └── src/
│           ├── db/               # schema.sqlite.ts / schema.pg.ts（125 张表）、repositories、backup-repository
│           ├── config/           # 启动期配置表加载器（448 武将 / 3,360 技能 / 75 章 450 关）
│           ├── routes/           # 36 个路由模块（auth / campaign / capital / wp10–wp15 / p97 / p10 等）
│           ├── services/         # 56 个业务服务（含 team-attribute-bonuses、rewards、backup 等权威服务）
│           ├── domain/           # 玩家属性与战力聚合领域层
│           └── ws/               # WebSocket 心跳、实时 PK 房间状态机、世界聊天与公告
├── packages/
│   └── shared/                   # @js/shared — 前后端共享内核
│       └── src/
│           ├── types/            # 领域模型
│           ├── schemas/          # Zod 请求/响应与配置表契约
│           ├── formulas/         # 属性聚合、战力拆解、4×4 阵型与各子系统共享公式
│           └── battle/           # 确定性 4×4 回合制战斗引擎（Seeded PRNG + 灵兽施法 + 45 种特技 + BattleReport）
├── data/
│   └── tables/seed/              # 脱敏数据驱动 JSON 配置表
├── docs/                         # 项目唯一权威文档中心（SSOT）
└── tools/                        # 提取、导入（art-ingest）与压缩辅助脚本
```

---

## 3. 核心架构设计要点

### 3.1 权威战斗与回放分离（Authoritative Simulation + Replay）

```text
Client (3D 4×4 战场)                     Server (权威引擎)
  │                                         │
  │  POST /api/v1/campaign/challenge        │
  │  (或国战/突袭/神将榜/地宫/巡查等入口) ──>│ 1. 校验鉴权、等级解锁守卫、资源与阵型合法性
  │                                         │ 2. 生成 randomSeed，汇聚统一战力管道与双方灵兽快照
  │                                         │ 3. 调用 @js/shared 确定性引擎演算全过程
  │                                         │ 4. 产出含 4×4 坐标与 spiritActions 的 BattleReport
  │                                         │ 5. 事务内落库、按 100 种资源底层发奖、写任务埋点
  │  <──────────── { battleReport, rewards, │
  │                  updatedPlayerState }   │
  ▼                                         │
客户端按 BattleReport 逐帧驱动 3D 骨骼动作、 │
灵兽开场施法、四槽技能 VFX、音效与飘字      │
（支持 1×/2×/3× 倍速、跳过与全入口 3D 回放） │
```

### 3.2 3D 渲染管线与按需解码释放规范
- **渲染基线**：默认 WebGL2（保障 MuMu Android 12 WebView 110、`three.quarks` 与 `UnityVfxRuntime` 稳定运行），保留 WebGPU/TSL 演进接口。
- **渲染与 UI 隔离**：高频 3D 动画全部在 `useFrame` 内通过 `ref` 驱动，禁止每帧触发 React `setState`；粒子、飘字与弹道优先对象池和 `InstancedMesh` 合批，阶段 5 目标压降单场景 DrawCall 至 `<= 80`。
- **全量内置 + 运行期按需解码释放**：依据 [`art/ASSET-COMPRESSION-AND-LOADING-NORM.md`](./art/ASSET-COMPRESSION-AND-LOADING-NORM.md)，全部 16 批次翻新资产经 `@gltf-transform/cli optimize`（WebP 贴图压缩，**禁用 Draco/Meshopt**）全量内置入包，但在运行期严格按当前场景/阵容/技能按需解码加载，退出场景或切换武将时 `dispose` 独占几何/材质并保护共享缓存资源（`markSharedAsset` / `markSharedMaterial`），防止 WebView 110 显存溢出。

### 3.3 数据库持久化（Drizzle ORM · PG16 + SQLite 双栈）
- `apps/server/src/db/schema.sqlite.ts` 与 `schema.pg.ts` 同步维护 **125 张业务表定义**，覆盖账号主档、建筑、4×4 阵型与多套预设、448 武将养成、WP8–WP15 全量玩法、P9.7 限时活动、P10 玩家商城与运营审计日志。
- 存档导出/导入由 `backup-repository.ts` 按 Schema 动态遍历全量玩家表（配合显式排除清单），生产模式启用 HMAC-SHA256 防篡改签名验签。
- 任何表结构变更必须同步提交 `drizzle/` 与 `drizzle-pg/` 双端迁移及回归测试。

### 3.4 通信协议与实时联机 PK 状态机
- **REST API (`/api/v1/...`)**：全路由 Zod 校验、鉴权中间件与等级解锁守卫；支持统一消费账本与请求幂等。
- **WebSocket (`/ws`)**：推送体力恢复心跳、世界聊天、岛屿事件，并驱动实时 PK 房间状态机：
  ```text
  [MATCHING / INVITE] ──双方入房──> [PREPARE (30s 4×4 8 槽盲选调阵)]
         ▲                                  │ 双方锁定 / 倒计时结束
         │                                  ▼
   [RESULT / REMATCH] <──双视角 3D 回放── [SIMULATE (服务端计算权威 BattleReport)]
  ```

---

## 4. 本地开发与联机部署

- **本地开发**：`pnpm dev` 启动 `@js/server`（`:3001`）与 `@js/client`（`:5173`）；运营后台可单独启动 `apps/admin`（`:5174`）。
- **验证门禁**：遵循 [`RULES.md`](./RULES.md) §4.4 与 [`AGENTS.md`](./AGENTS.md) §5.6，全量单元测试必须**单包串行 + `--maxWorkers=10`** 执行，严禁无并发限制同时拉满多包测试。
- **容器化联机部署**：支持 `docker-compose.yml`（SQLite）与 `docker-compose.postgres.yml`（PostgreSQL 16 + Redis 7 + Nginx），通过 `scripts/deploy.ps1` 管理启停与健康检查。
