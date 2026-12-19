# WT_HANDOFF_DATA_STORY.md (Phase 7 WT-1)

Branch: `feat/p7-data-story`

## 1. 新增文件清单（零公共文件改动）

- `tools/extractor/extract_p7_scenarios.py`：只读读取 `raw_assets/_decoded_tables.pkl`，提取并清洗原版 919 段剧情与 4,245 条对白，映射至 75 章 450 关与 395 名武将。
- `data/tables/seed/p7-scenarios.json`：919 段 / 4,245 条对白数据（983.2 KB），覆盖全部 75 章、295 关。
- `packages/shared/src/schemas/p7-scenarios.schema.ts`：Zod Schema、API 协议类型与纯辅助函数。
- `packages/shared/src/schemas/p7-scenarios.test.ts`：数据规模、外键闭合与清洗无残留单元测试。
- `apps/server/src/routes/p7-scenarios.ts`：只读剧情查询与玩家进度落库独立 Fastify 路由插件（自动建表 `p7_scenario_progress`，兼容 SQLite / PostgreSQL）。
- `apps/server/src/__tests__/p7-scenarios.test.ts`：服务端路由集成测试。
- `apps/client/src/net/p7-scenarios-api.ts`：客户端剧情与进度 API 封装。
- `apps/client/src/ui/panels/p7/ScenarioOverlay.tsx`：D9 清透画风横屏 AVG 演绎组件（轻雾底部对话条 + 1px 细暖金描边 + 双侧二次元立绘动态出场 + 阵营主题色名牌 + 打字机 + 自动/回顾/跳过，触控热区 >= 48px，零 `transition-all`）。
- `apps/client/src/__tests__/p7-scenarios.test.tsx`：客户端渲染、状态机与 D9 红线单元测试。

## 2. 合并挂载清单

### 2.1 Shared 统一导出（`packages/shared/src/index.ts`）

追加 1 行导出：

```ts
export * from './schemas/p7-scenarios.schema.js';
```

> 导出后，可将 `apps/server/src/routes/p7-scenarios.ts`、`apps/server/src/__tests__/p7-scenarios.test.ts`、`apps/client/src/net/p7-scenarios-api.ts`、`apps/client/src/ui/panels/p7/ScenarioOverlay.tsx` 与 `apps/client/src/__tests__/p7-scenarios.test.tsx` 中的相对 Schema 导入路径收拢为 `'@js/shared'`。

### 2.2 服务端路由挂载（`apps/server/src/routes/index.ts`）

新增以下 2 行挂载代码：

```ts
import { p7ScenariosRoutes } from './p7-scenarios.js';
// 在 apiRoutes 内追加：
await app.register(p7ScenariosRoutes);
```

路由端点清单（前缀 `/api/v1`）：
- `GET /p7/scenarios/summary`
- `GET /p7/scenarios/chapters/:chapter`
- `GET /p7/scenarios/stages/:stageId`
- `GET /p7/scenarios/progress`（需登录）
- `POST /p7/scenarios/progress`（需登录，`{ scenarioId, skipped }` 幂等记录）

### 2.3 客户端触发挂载（`CampaignPanel.tsx` / `campaign-store.ts` / `App.tsx`）

1. 在关卡挑战触发前拉取 `p7ScenariosApi.getStage(stageId, { trigger: 'PRE_BATTLE', includeFailure: false })`，若存在未读片段（结合 `viewedScenarioIds` 与 `selectAutoPlayScenarios`），在顶层挂载 `<ScenarioOverlay scenarios={...} playerName={player.name} onScenarioFinished={(s, meta) => p7ScenariosApi.markRead(s.id, meta.skipped)} onComplete={...} />`，播完或跳过后进入战斗。
2. 战斗胜利结算后按需拉取 `trigger: 'POST_BATTLE'` 并排除 `failure`，演绎战后剧情。
3. 存档备份扩展点（可选）：合并时可按需将 `p7_scenario_progress` 纳入 `backup-repository.ts` 清单。

## 3. 实测验证结果

- `pnpm -r typecheck`：通过（`@js/shared`、`@js/server`、`@js/client` 全绿）。
- `pnpm --filter @js/shared test`：4 个测试文件 73 条用例通过（`tables-extracted.test.ts` 7 条因本地未生成 `extracted/` 跳过）。
- `pnpm --filter @js/client test`：16 个测试文件 79 条用例通过。
- `pnpm --filter @js/server exec vitest run src/__tests__/p7-scenarios.test.ts`：1 个测试文件 2 条用例通过。
