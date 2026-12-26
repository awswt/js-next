# ARCHITECTURE.md — 现代全栈技术架构设计

本文件定义《将神》现代重制版的整体技术选型、Monorepo 工程结构、3D 渲染管线、权威服务端架构、前后端通信协议与数据持久化方案。

---

## 1. 技术栈总览（2026 现代全栈 TypeScript）

| 层级 | 选型 | 选型理由 |
| --- | --- | --- |
| **包管理与 Monorepo** | `pnpm` Workspace + `Turborepo` | 安装极快、磁盘占用低、前后端与共享包类型零延迟联动 |
| **前端构建与框架** | Vite 6 + React 19 + TypeScript 5.9 | 毫秒级热更新、生态成熟、对 Antigravity/AI 编码最友好；玩家端 `apps/client` 与独立运营后台 `apps/admin` 物理隔离 |
| **3D 渲染与特效** | Three.js + `@react-three/fiber` (R3F) + `@react-three/drei` + `three.quarks` + 自定义 AAA Shader | 原生支持 3D 骨骼模型与关节动画；结合开源 `Alchemist0823/three.quarks` 粒子批处理引擎与自定义 NaN-safe 风格化着色器实现全武将专属 3D 技能特效、锁敌提示与 Buff/Debuff 状态可视化 |
| **游戏音频引擎** | [`goldfire/howler.js`](https://github.com/goldfire/howler.js) (`howler` + `@types/howler`) | 业界成熟 Web Audio + HTML5 Audio 双引擎音频库；BGM 启用 `html5: true` 适配 Capacitor Android WebView 流式稳定循环与淡入淡出，战斗 SFX 走对象池多轨并发与 `rate()` 音高变化 |
| **UI 与动效** | Tailwind CSS 4 + Zustand + Framer Motion | 原神/璃月式清透二次元悬浮 HUD 与全屏角色舞台（规范见 `ART_DIRECTION.md`）、状态管理极简、飘字与切换动效丝滑 |
| **后端运行时与联机框架** | Node.js (22+/26) + Fastify 5 + `@fastify/websocket` | 与前端同语言、高性能；REST 与实时 PK 房间统一走 Fastify WS + Zod 轻量 `PvpRoomManager`，避免引入双协议维护成本 |
| **数据校验与协议** | Zod（Schema 驱动前后端共享类型） | 请求/响应/配置表全链路运行期校验，彻底消灭前后端字段对不上 |
| **数据库与 ORM** | Drizzle ORM（PostgreSQL 16 + Redis 7 主开发/联机标准栈 + `@libsql/client` SQLite 双栈同步） | 双端维护 `drizzle/` 与 `drizzle-pg/` 迁移（155+ 业务表），兼顾本地单机零配置与联机高并发 |
| **资源提取与压缩管线** | Python 3.13 (`UnityPy` + `Pillow`) + [AssetRipper](https://github.com/assetripper/assetripper) + [`@gltf-transform/cli`](https://github.com/donmccurdy/glTF-Transform) | 自动从原版 `.unity3d` 直出 `.glb`、贴图、音频与配置表，并用 Meshopt/WebP/KTX2 极致压缩 |
| **测试框架** | Vitest（TS 单测/集成测试）+ Playwright（可选 E2E） | 极速验证确定性战斗引擎与服务端 API |

---

## 2. Monorepo 目录结构（代码仓库 `E:\google\workspace\js\js-next`）

> 说明：规划文档与原始资产隔离在父目录 `E:\google\workspace\js\`，以下源码均托管于 Git 代码仓库 `E:\google\workspace\js\js-next\`（远程：`https://github.com/awswt/js-next`）。

```text
E:\google\workspace\js\js-next\
├── package.json                  # 根脚本：dev / build / typecheck / test
├── pnpm-workspace.yaml
├── turbo.json
├── tsconfig.base.json
├── apps/
│   ├── client/                   # @js/client — 3D 游戏前端
│   │   ├── public/assets/        # [Git 忽略] 解包转换后的 .glb / .webp / .ogg
│   │   └── src/
│   │       ├── scenes/
│   │       │   ├── capital/      # 3D 浮空岛主城场景、镜头控制、建筑交互、妖兽/宝箱点位
│   │       │   └── battle/       # 3D 九宫格战场、武将模型动画、技能特效、伤害飘字
│   │       ├── ui/
│   │       │   ├── hud/          # 顶部资源栏、底部导航栏、左右活动入口、即将开放卡片
│   │       │   └── panels/       # 布阵、征战地图、武将、装备、星灵、万宝天阁(mall-v2)、盛典中心(events-v2)、国战与养成面板
│   │       ├── stores/           # Zustand 状态管理（playerStore / battleStore / uiStore）
│   │       ├── net/              # HTTP Client + WebSocket 客户端封装
│   │       └── assets/           # 静态配置加载与模型/贴图缓存管理器（含占位回退）
│   ├── admin/                    # @js/admin — 独立运营后台 LiveOps Studio（端口 5174，线上由 /admin 托管）
│   └── server/                   # @js/server — 权威游戏服务端（Fastify 5 + Drizzle PG16/SQLite 双栈）
│       ├── data/                 # [Git 忽略] SQLite 数据库文件 jiangshen.db
│       └── src/
│           ├── db/               # Drizzle Schema、迁移脚本、Seed 初始化
│           ├── config/           # 启动时加载 packages/shared 或 data/tables/*.json
│           ├── modules/
│           │   ├── auth/         # 账号注册/登录、JWT 鉴权、PC/Android 多端存档互通
│           │   ├── player/       # 主角信息、资源恢复计算、战力重算、签到/福利
│           │   ├── capital/      # 建筑升级、领地收菜、采矿、岛屿妖兽/秘宝刷新与结算
│           │   ├── hero/         # 武将招募、升级、突破、九宫格布阵校验
│           │   ├── equipment/    # 装备穿戴、强化、洗练、背包管理
│           │   ├── spirit/       # 星灵、护符、科技树加成计算
│           │   ├── campaign/     # 征战关卡发起、调用权威战斗引擎、首通/三星发奖
│           │   └── pvp/          # 异步神将榜 PK、实时 WebSocket 房间匹配与盲选对决
│           └── ws/               # WebSocket 心跳、实时 PK 状态机、世界聊天、系统公告
├── packages/
│   └── shared/                   # @js/shared — 前后端共享内核
│       └── src/
│           ├── types/            # 领域模型（Hero, Building, Stage, Item, Formation...）
│           ├── schemas/          # Zod 请求/响应与配置表校验 Schema
│           ├── formulas/         # 属性聚合、战力计算、伤害公式、建筑产出公式
│           └── battle/           # 确定性九宫格回合制战斗引擎（Seeded PRNG + BattleReport）
├── data/
│   └── tables/                   # 标准化 JSON 配置表：seed/（脱敏基线入 Git）与 extracted/（[Git 忽略] 原版提取输出）
└── tools/
    └── extractor/                # Python 3.13 原版 APK/Assets 解包与转换工具集
```

---

## 3. 核心架构设计要点

### 3.1 权威战斗与回放分离（Authoritative Simulation + Replay）

```text
Client (3D 战场)                         Server (权威引擎)
  │                                         │
  │  POST /api/campaign/challenge           │
  │  { stageId, formation } ───────────────>│ 1. 校验体力、前置关卡、阵容合法性
  │                                         │ 2. 生成 randomSeed，组装敌我双方属性快照
  │                                         │ 3. 调用 @js/shared 确定性战斗引擎演算全过程
  │                                         │ 4. 产出 BattleReport（逐回合 ActionFrame 列表）
  │                                         │ 5. 写入胜负结果、发放奖励、更新 SQLite 存档
  │  <──────────── { battleReport, rewards, │
  │                  updatedPlayerState }   │
  │                                         │
  ▼                                         │
客户端按 BattleReport 逐帧驱动 3D 模型      │
跑位、攻击、放技能、飘字、血条/怒气变化     │
（支持 1x/2x/3x 倍速与一键跳过）            │
```

**优势**：
1. 战斗逻辑 100% 确定且可复现，单测极易覆盖；
2. 服务端不消耗 3D 渲染算力，单场演算 < 2ms；
3. 客户端断线重连或跳过动画不会造成存档错乱；
4. 同一份 `BattleReport` 天然支持「战报回放」与「竞技场录像」。

### 3.2 现代 3D 引擎升级与极致性能优化（核心工程标准）
原版 20 年前的引擎与资源结构存在大量冗余 DrawCall、低效同步加载与锯齿感。重制版客户端必须执行以下现代渲染与性能优化方案：
- **现代渲染管线（WebGL2 稳定基线 + 三渲二风格化 + WebGPU 演进预留）**：基于 Three.js，以 **WebGL2 为默认稳定渲染基线**（确保 MuMu Android 12 WebView 110 与 `three.quarks` / `OriginalFxProPlayer` / `UnityVfxRuntime` 零黑屏兼容），封装渲染器工厂为后续渐进开启 WebGPU/TSL 留口；遵循 `ART_DIRECTION.md` 与 `art/UNIFIED_ART_UPGRADE_PLAN.md` 实施清透二次元三渲二（Cel-Shading / NPR）风格化渲染与原版特效曲线回放。
- **渲染线程与 React UI 严格隔离**：
  - 3D 场景中的高频动画（相机阻尼、模型呼吸、技能抛物线、飘字位移）全部在 `useFrame` 内部通过 `ref` 直接驱动，**严禁在每帧触发 React `setState`**，杜绝 UI 掉帧与 GC 卡顿；
  - 飘字、粒子、弹道使用**预分配对象池**与 `InstancedMesh` 合批渲染，单场景 DrawCall 严格控制在 **50~80 以内**。
- **现代资产压缩与异步流式加载**：
  - 贴图优先采用 **KTX2 / Basis Universal（或高清 WebP）**，3D 模型采用 **GLB + Meshopt/Draco 压缩**；
  - 场景分级懒加载：先渲染浮空岛主地形与天空盒（首屏 < 2s），建筑与角色按需异步挂载；切换场景时主动 `dispose` 未复用纹理与几何体，防止移动端 WebView 内存泄漏。
- **优雅降级与双轨演进（Fallback）**：严格执行决策 D8 与 D9——角色展示与战场优先落地统一画风的高清二次元立绘（含 2.5D 呼吸/视差微动与 3D 阵营光影舞台），后续按批次平滑替换为带绑定骨骼的三渲二 3D 二次元 `.glb` 模型，资产缺失时自动回退且零白屏。

### 3.3 数据库核心表结构（Drizzle ORM · PG16 + SQLite 双栈）

> 注：下表仅列出核心基础表；当前已扩展至 155+ 张业务表（覆盖 WP7–WP15、P9.6 引导、P9.7 限时活动、P10 玩家商城与运营审计日志），完整 Schema 见 `apps/server/src/db/schema*.ts` 与双端迁移 `drizzle/`、`drizzle-pg/`。

| 表名 | 核心字段 | 说明 |
| --- | --- | --- |
| `players` | `id`, `name`, `level`, `exp`, `vipLevel`, `copper`, `gold`, `spirit`, `stamina`, `friendship`, `combatPower`, `lastStaminaAt`, `createdAt` | 玩家主档与资源 |
| `player_buildings` | `id`, `playerId`, `buildingType`, `level`, `lastCollectedAt`, `upgradeFinishAt` | 浮空岛建筑等级与产出计时 |
| `player_heroes` | `id`, `playerId`, `templateId`, `level`, `star`, `exp`, `isMainHero`, `equipmentJson`, `amuletId` | 已拥有武将实例 |
| `player_formations` | `playerId`, `slot0`..`slot8` | 九宫格当前出战站位（关联 `player_heroes.id`） |
| `player_inventory` | `id`, `playerId`, `itemId`, `quantity`, `enhanceLevel`, `extraStatsJson` | 背包道具与装备实例 |
| `player_campaign` | `playerId`, `stageId`, `stars`, `clearedAt`, `dailyAttempts` | 征战关卡进度与星级 |
| `player_city_events` | `id`, `playerId`, `eventType`, `posX`, `posZ`, `status`, `expiresAt` | 岛屿妖兽/秘宝/矿石动态事件 |
| `player_tech_spirit` | `playerId`, `techLevelsJson`, `starSpiritNodesJson` | 科技树与星灵点亮状态 |
| `battle_replays` | `id`, `playerId`, `opponentId`, `mode`, `stageId`, `seed`, `won`, `reportJson`, `createdAt` | PVE/PVP 战报回放记录 |
| `users` | `id`, `username`, `passwordHash`, `createdAt`, `lastLoginAt` | 联网账号体系（PC 与 Android 共用） |
| `arena_rankings` | `rank`, `playerId`, `defenseFormationJson`, `combatPower`, `updatedAt` | 神将榜异步 PK 排名与防守阵容 |
| `chat_messages` | `id`, `channel`, `senderId`, `senderName`, `content`, `createdAt` | 世界/同盟聊天记录 |

### 3.4 通信协议与实时联网 PK 状态机
- **REST API (`/api/v1/...`)**：账号登录注册、领地收菜、建筑升级、布阵保存、装备强化、征战推图、异步神将榜挑战、GM 调试、导出存档。
- **WebSocket (`/ws`)**：
  - 定时推送体力/资源自然恢复心跳、世界聊天广播、岛屿事件刷新；
  - **实时 PK 房间状态机（`pvp:*`）**：
    ```text
    [MATCHING / INVITE] ──双方入房──> [PREPARE (30s 盲选调阵)]
           ▲                                  │ 双方锁定 / 倒计时结束
           │                                  ▼
     [RESULT / REMATCH] <──同步 3D 回放── [SIMULATE (服务端计算 BattleReport)]
    ```
    *注：准备阶段仅同步「对方是否已锁定」，不暴露对方实时布阵，确保策略公平性；结算后下发完全一致的 `BattleReport` 供双方 3D 客户端同步演出。*

---

## 4. 本地一键启动 & 公网联机部署

- **本地开发/单机自玩**（零配置）：
  - `pnpm dev`：并发启动 `@js/server` (`:3001`) 与 `@js/client` (`:5173`)，自动使用本地 SQLite。
  - `pnpm typecheck` / `pnpm test`：全仓类型检查与战斗引擎/接口测试。
- **多人公网联机部署**（Phase 6 提供）：
  - 提供 `docker-compose.yml`（`server` + `postgres` + `redis` + 静态前端），可一键部署至任意云服务器；
  - Android APK 与 Web 客户端均支持在登录页配置服务器地址（默认本地，可切换联机服），实现跨设备实时 PK。

---

## 5. 推荐开源参考与现成轮子清单（供 DSH / AGY 直接复用）

| 类别 | 开源项目 | 在本项目中的具体用法 |
| --- | --- | --- |
| **Unity 直出 GLB** | [AssetRipper/AssetRipper](https://github.com/assetripper/assetripper) | 免装老版 Unity，直接把原版 `.unity3d` 网格导出为 `.glb` |
| **跨引擎移植参考** | [Diphome/UnityRift](https://github.com/Diphome/UnityRift) | 参考其 Unity 场景层级与资源跨引擎映射管线 |
| **Mono 反编译** | [icsharpcode/ILSpy](https://github.com/icsharpcode/ILSpy) + [reversing-unity-il2cpp](https://github.com/trilwu/secskills/blob/main/secskills-core/skills/reversing-unity-il2cpp/SKILL.md) | 配合本机 REA 反编译 `Assembly-CSharp.dll`，核对战斗公式与 `db_template` 读表结构 |
| **GLB 压缩优化** | [donmccurdy/glTF-Transform](https://github.com/donmccurdy/glTF-Transform) | 批量执行 Meshopt/Draco 几何压缩与 WebP/KTX2 贴图压缩，降低显存与加载耗时 |
| **3D 粒子与特效** | [Alchemist0823/three.quarks](https://github.com/Alchemist0823/three.quarks) + 自研 `UnityVfxRuntime` | GPU 粒子批处理与原版 `unity_meta.json` 粒子/拖尾/显隐曲线回放（已取代早期 `wawa-vfx` 预研选型） |
| **实时 PK 房间架构参考** | [colyseus/colyseus](https://github.com/colyseus/colyseus)（示例：[react-racing-game](https://github.com/colyseus/react-racing-game)、[r3f-lobby-car-prototype](https://github.com/endel/r3f-lobby-car-prototype)） | 仅作房间匹配、盲选倒计时与断线重连状态机设计参考（本项目统一使用 Fastify WS + Zod 自研轻量 `PvpRoomManager`，不引入双协议依赖） |
