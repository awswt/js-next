# WT-2 交接文档：神器/法宝 + 宝石与套装 + 符文系统（`feat/p7-artifact-gem`）

## 1. 交付文件清单（纯新增，零修改既有共享文件）

### 数据提取与配置表
- `tools/extractor/extract_p7_artifact_gem.py`：从 `E:\google\workspace\js\raw_assets\_decoded_tables.pkl` 读取并 Pydantic 校验提取全部神器（107 件 / 5312 条词条参数）、宝石与套装（43 模板 / 96 属性 / 796 套装 / 8 孔位）、符文（9 类 × 10 阶 = 90 模板 / 6 套装 / 10 评分）。
- `data/tables/seed/p7-artifact-gem-rune.json`：标准化种子配置表。

### 共享内核 (`@js/shared`)
- `packages/shared/src/schemas/p7-artifact-gem.schema.ts`：Zod 配置/请求/响应契约、套装达标判定 `doesHeroSatisfyGemSuit`、符文共鸣判定 `resolveActiveRuneSet`、纯函数属性战力聚合器 `computeArtifactGemRuneBonuses` 与百分比修正合并器 `mergeP7PercentageModifiers`。
- `packages/shared/src/schemas/p7-artifact-gem.test.ts`：配置表完整性与纯函数聚合计算器 Vitest 单测。

### 权威服务端 (`@js/server`)
- `apps/server/src/db/p7-artifact-gem.schema.ts`：同时定义 SQLite（`p7SqliteTables`）与 PostgreSQL（`p7PgTables`）4 张专属表（`p7_player_artifacts`、`p7_player_gems`、`p7_player_runes`、`p7_hero_gem_suits`），经 `getP7Tables()` 随活动方言动态切换，并提供幂等引导 `ensureP7Schema()` 与 Repository 工厂 `createP7Repositories()`。
- `apps/server/src/services/p7-artifact-gem.ts`：神器铸造/强化升阶/极品重铸/佩戴、宝石雕琢/孔位掩码校验镶嵌/同阶升级与三合一升品合成/套装激活与失效清理、符文铭刻/二合一晋阶合成/8 槽装配的事务级权威校验与资源扣减。
- `apps/server/src/routes/p7-artifact-gem.ts`：Fastify REST 插件 `p7ArtifactGemRoutes`（`/p7/catalog`、`/p7/state` 及 `/p7/artifacts/*`、`/p7/gems/*`、`/p7/runes/*`）。
- `apps/server/src/__tests__/p7-artifact-gem.test.ts`：双方言表对齐与切换单测 + 完整 REST E2E 集成测试。

### 客户端 (`@js/client`)
- `apps/client/src/net/p7-artifact-gem-api.ts`：Zod 响应校验的 REST 客户端 `p7ArtifactGemApi`。
- `apps/client/src/ui/panels/p7/ArtifactGemRunePanel.tsx`：D9 原神/璃月式清透轻雾玻璃 + 1px 暖金描边面板（神器 / 宝石 / 符文 3 页签；横屏紧凑分页零纵向滚动条；上阵武将置顶排序 `sortP7Heroes`（主角 → 阵位升序 → 未上阵）+ 绿框/`阵` 标识）。
- `apps/client/src/__tests__/p7-artifact-gem.test.ts`：武将置顶排序纯逻辑单测。

---

## 2. 合并挂载点（Merge Checklist）

为保证并行 Worktree 零冲突，本分支未修改以下共享入口文件，合并至主干时请按顺序接入：

1. **导出共享契约** — `packages/shared/src/index.ts`
   - 新增：`export * from './schemas/p7-artifact-gem.schema.js';`
   - 执行 `pnpm --filter @js/shared build` 后，可将以下文件对 `packages/shared/src/schemas/p7-artifact-gem.schema.js` 的相对路径 import 统一改为 `'@js/shared'`（满足 `apps/server/tsconfig.build.json` 的 `rootDir: "src"` 编译约束）：
     - `apps/server/src/services/p7-artifact-gem.ts`
     - `apps/server/src/routes/p7-artifact-gem.ts`
     - `apps/server/src/__tests__/p7-artifact-gem.test.ts`
     - `apps/client/src/net/p7-artifact-gem-api.ts`
     - `apps/client/src/ui/panels/p7/ArtifactGemRunePanel.tsx`

2. **挂接数据库双方言 Schema 与迁移** — `apps/server/src/db/schema.sqlite.ts` / `schema.pg.ts` / `schema.ts`
   - 将 `apps/server/src/db/p7-artifact-gem.schema.ts` 中的 `p7SqliteTables` 4 张表并入 `schema.sqlite.ts`，`p7PgTables` 4 张表并入 `schema.pg.ts`，在 `schema.ts` 中导出 `p7PlayerArtifacts`、`p7PlayerGems`、`p7PlayerRunes`、`p7HeroGemSuits` 实时绑定并在 `setActiveSchemaDialect()` 中同步切换。
   - 生成双方言迁移：`pnpm --filter @js/server db:generate` 与 `pnpm --filter @js/server db:generate:pg`（若保留 `postgres.integration.test.ts` 业务表计数断言，需将 20 更新为 24）。
   - 如需存档导出/导入覆盖 P7 养成数据，同步在 `packages/shared/src/schemas/phase6.schema.ts` 与 `apps/server/src/db/backup-repository.ts` 登记上述 4 张表。

3. **接入武将属性与战力总算** — `apps/server/src/domain/player-modifiers.ts` & `apps/server/src/services/player-state.ts`
   - 在 `settlePlayerState` / `computeRoster` 载入玩家的神器/宝石/套装/符文数据后，对每位武将调用 `computeArtifactGemRuneBonuses(...)`：
     - 将 `summary.flatBonuses` 并入 `computeHeroStatsForRow` 的 `equipmentBonuses`；
     - 将 `summary.percentageBonuses` 通过 `mergeP7PercentageModifiers(percentage, summary.percentageBonuses)` 并入 `percentage`；
   - 接入后，主城面板、推图、神将榜、实时 PvP 战斗将自动享受 P7 全部战力与增免伤加成。

4. **挂载服务端 REST 路由** — `apps/server/src/routes/index.ts`
   - `import { p7ArtifactGemRoutes } from './p7-artifact-gem.js';`
   - 在 `apiRoutes` 内注册 `await app.register(p7ArtifactGemRoutes);`。

5. **挂载客户端弹窗与玩法入口** — `apps/client/src/stores/ui-store.ts` / `apps/client/src/ui/overlays/ModalHost.tsx` / `apps/client/src/ui/panels/MorePanel.tsx`
   - `ui-store.ts`：`ModalEntry` 与 `ModalInput` 增加 `| { id: string; type: 'artifact-gem' }` / `| { type: 'artifact-gem' }`。
   - `ModalHost.tsx`：懒加载 `ArtifactGemRunePanel`，在 `MODAL_SIZE`、`FULLSCREEN_TYPES`（全屏紧凑横屏面板）、`getModalLabel`（`'神兵宝鉴'`）与渲染分支挂载 `<ArtifactGemRunePanel onClose={() => closeModal(entry.id)} />`。
   - `MorePanel.tsx`：`MORE_MENU` 新增 `{ modal: 'artifact-gem', title: '神兵宝鉴', description: '神器法宝 · 宝石符文', unlockLevel: 10, ... }`。

---

## 3. 验证记录

- `pnpm --filter @js/shared build`
- `pnpm -r typecheck`
- `pnpm --filter @js/shared test`
- `pnpm --filter @js/server test`
- `pnpm --filter @js/client test`
