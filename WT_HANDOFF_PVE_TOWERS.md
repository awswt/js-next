# WT_HANDOFF_PVE_TOWERS — Phase 7 WT-3 合并挂载清单

> 所属分支：`feat/p7-pve-towers`
> 负责模块：通天塔 + 封魔/降魔 + 精英试炼副本（单人深度 PVE）
> 文件隔离声明：本分支仅新增 `p7-pve-towers*` 与 `panels/p7/` 专属文件，**未修改** `packages/shared/src/index.ts`、`apps/server/src/routes/index.ts`、`apps/server/src/db/schema.ts`、`apps/client/src/ui/panels/MorePanel.tsx`、`apps/client/src/stores/ui-store.ts` 等任何既有共享文件，合入时零 Git 冲突。

---

## 一、新增文件清单

| 层级 | 文件路径 | 说明 |
| --- | --- | --- |
| 数据提取 | `tools/extractor/extract_p7_pve_towers.py` | 从 `raw_assets/_decoded_tables.pkl` 提取通天塔（50 层 + 宝箱抽奖池）、封魔 Boss（8 阶 × 3 波次 + 5 档累计伤害奖）与精英试炼（24 关），敌方 `heroId` 与 `ITEM` 奖励外键全部对齐 `heroes.json` / `items.json` |
| 种子配置 | `data/tables/seed/p7-pve-towers.json` | 标准化配置表产物（通天塔 / 封魔 / 试炼） |
| 共享契约 | `packages/shared/src/schemas/p7-pve-towers.schema.ts` | 配置表 Schema、投影视图 Schema 与全套 REST 请求/响应 Zod 契约 |
| 共享测试 | `packages/shared/src/schemas/p7-pve-towers.schema.test.ts` | Vitest 配置校验、外键闭合与边界入参测试 |
| 双端 DB | `apps/server/src/db/p7-pve-towers.schema.ts` | SQLite + PostgreSQL 双端表定义（`player_p7_tower_progress`、`player_p7_sealdevil_daily`、`player_p7_trial_progress`）及幂等建表 `ensureP7PveTowersTables` |
| 服务端核心 | `apps/server/src/services/p7-pve-towers.ts` | 权威战斗结算（复用 `@js/shared` `simulateBattle`）、通天塔逐层挑战/扫荡/宝箱剔除与抽奖、封魔鼓舞/波次战斗/伤害累计领奖、试炼每日次数与体力校验 |
| 服务端路由 | `apps/server/src/routes/p7-pve-towers.ts` | Fastify 插件 `p7PveTowersRoutes`（9 个 `/p7/pve-towers/*` 鉴权端点） |
| 服务端测试 | `apps/server/src/__tests__/p7-pve-towers.test.ts` | 真实 Fastify + 临时 SQLite 端到端集成测试 + 双端 DB 列对齐校验 |
| 客户端网络 | `apps/client/src/net/p7-pve-towers-api.ts` | `p7PveTowersApi` 强类型 REST 客户端（Zod 响应校验） |
| 客户端 UI | `apps/client/src/ui/panels/p7/PveTowersPanel.tsx` 与 `pve-towers-parts.tsx` | D9 清透轻雾玻璃 + 1px 细暖金边 3 页签面板、单一「发起挑战」琉璃金主按钮、支持 `onLaunchBattle(report)` 回调进入 3D 战场、零 `transition-all`、48px 触控安全区 |

---

## 二、合并挂载点（合入主干后按顺序接线）

### 1. 导出共享契约：`packages/shared/src/index.ts`

在末尾追加导出，并执行 `pnpm --filter @js/shared build`：

```ts
export * from './schemas/p7-pve-towers.schema.js';
```

> 接线后，可将以下 4 个文件中对 `p7-pve-towers.schema.js` 的相对路径导入统一替换为 `'@js/shared'`（使 `pnpm --filter @js/server build` 满足 `rootDir: "src"`）：
> - `apps/server/src/services/p7-pve-towers.ts`
> - `apps/server/src/routes/p7-pve-towers.ts`
> - `apps/server/src/__tests__/p7-pve-towers.test.ts`
> - `apps/client/src/net/p7-pve-towers-api.ts`、`apps/client/src/ui/panels/p7/PveTowersPanel.tsx`

### 2. 挂载数据库表与迁移：`apps/server/src/db/schema.ts`（+ `schema.sqlite.ts` / `schema.pg.ts`）

- 方式 A（快速集成）：保持 `apps/server/src/db/p7-pve-towers.schema.ts` 独立，路由与服务已内置 `ensureP7PveTowersTables(ctx.db)` 幂等建表，零迁移立即可用；
- 方式 B（纳入 Drizzle 迁移与存档导出）：
  1. 将 `p7-pve-towers.schema.ts` 的 3 张 SQLite 表与 PG 表分别合入 `schema.sqlite.ts` 与 `schema.pg.ts`，并在 `schema.ts` 的 `setActiveSchemaDialect` 与导出列表中加入 `playerP7TowerProgress`、`playerP7SealDevilDaily`、`playerP7TrialProgress`；
  2. 运行 `pnpm --filter @js/server db:generate` 与 `pnpm --filter @js/server db:generate:pg` 生成版本化迁移。

### 3. 注册服务端路由：`apps/server/src/routes/index.ts`

```ts
import { p7PveTowersRoutes } from './p7-pve-towers.js';

// 在 apiRoutes 内添加：
await app.register(p7PveTowersRoutes);
```

### 4. 注册客户端弹窗类型：`apps/client/src/stores/ui-store.ts`

在 `ModalEntry` 与 `ModalInput` 联合类型中添加：

```ts
| { id: string; type: 'p7-pve-towers'; initialTab?: 'tower' | 'sealDevil' | 'trials' }
```

### 5. 挂载弹窗与入口：`ModalHost.tsx` & `MorePanel.tsx`

1. `apps/client/src/ui/overlays/ModalHost.tsx`：
   - 懒加载引入：`const PveTowersPanel = lazy(() => import('../panels/p7/PveTowersPanel').then((m) => ({ default: m.PveTowersPanel })));`
   - 在 `MODAL_SIZE`、`getModalLabel` 中添加 `'p7-pve-towers'`（推荐尺寸 `'h-[88dvh] max-h-[540px] max-w-[820px]'`，标题 `'通天降魔录'`）；
   - 在 `renderModalContent` 中传入 `onLaunchBattle` 接入 3D 战场：

```tsx
case 'p7-pve-towers':
  return (
    <PveTowersPanel
      initialTab={entry.initialTab}
      onLaunchBattle={(report) => {
        const heroes = usePlayerStore.getState().snapshot?.heroes ?? [];
        useSpectateStore.getState().open({
          source: 'arena',
          title: '通天降魔 · 战报',
          chapterName: '单人深度 PVE',
          stageName: '降魔试炼',
          difficulty: 'ELITE',
          won: report.summary.winnerSide === 'PLAYER',
          rewards: [],
          opponentName: '镇守妖将',
          report,
          authoritativeReport: report,
          templateByUnitId: buildSpectateTemplateMap(report, heroes),
        });
      }}
    />
  );
```

2. `apps/client/src/ui/panels/MorePanel.tsx`：
   - 在 `MORE_MENU` 数组中增加 `'p7-pve-towers'` 入口（`title: '通天降魔'`，`description: '通天塔 · 封魔 · 试炼'`，`unlockLevel: 1`）。

---

## 三、REST API 端点一览（Prefix `/api/v1`）

| 方法 | 路径 | 用途 |
| --- | --- | --- |
| `GET` | `/p7/pve-towers/state` | 拉取通天塔 / 封魔 / 试炼完整状态与配置投影 |
| `POST` | `/p7/pve-towers/tower/challenge` | 通天塔逐层挑战（`{ floor }`） |
| `POST` | `/p7/pve-towers/tower/sweep` | 通天塔一键扫荡已通关楼层（`{ toFloor? }`） |
| `POST` | `/p7/pve-towers/tower/lottery/remove` | 剔除宝箱奖池项（`{ floor, itemId }`） |
| `POST` | `/p7/pve-towers/tower/lottery/draw` | 抽取通天塔层宝箱奖励（`{ floor }`） |
| `POST` | `/p7/pve-towers/seal-devil/inspire` | 封魔玄鼓助威叠加全军攻击（`{}`） |
| `POST` | `/p7/pve-towers/seal-devil/challenge` | 挑战封魔 Boss 指定波次（`{ bossId, waveIndex }`） |
| `POST` | `/p7/pve-towers/seal-devil/claim` | 领取封魔每日累计伤害档位奖励（`{ tierId }`） |
| `POST` | `/p7/pve-towers/trials/challenge` | 挑战精英试炼副本（`{ trialId }`） |
