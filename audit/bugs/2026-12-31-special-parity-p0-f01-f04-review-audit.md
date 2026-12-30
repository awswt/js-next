# PARITY P0（F-01～F-04）审查修复与门禁审计记录

- 审计日期：2026-12-31
- 开发阶段 / 轮次：PARITY P0 收尾（F-01 名将试炼、F-02 活跃活动任务、F-03 强袭商店、F-04 珍宝阁）
- 审计模式：开发侧自检 + 三视角审查修复（正确性 / 简化 / 设计适配性）
- 目标范围：parity-p0 工作树（分支 feat/parity-p0-f01-f04）
- 问题严重度统计：P0 0 / P1 已修复 6 项 / P2 未处理 3 项（记录于下）
- 最终结论：PASS（附 1 项与本分支无关的既有基线测试失败说明）

## 一、已修复项

1. **活跃任务迁移重复**：`apps/server/src/services/quests.ts` 删除内联 `ensureActivityQuestTablesOnExec` 与 WeakMap 及 3 处调用，统一由 `apps/server/src/db/client.ts` 的 `ensureParityF02Schema` 负责建表；删除未使用的 `rewardsByQuest` 索引与 `QuestRewardRow` 导入。
2. **强袭商店发奖分叉**：`apps/server/src/services/wp13-assault-shop.ts` 删除 `applyOneGrant` / `rewardToGrantResponse`，购买发奖改为统一走 `applyRewards(repos, ctx.tables, playerId, [rewardGrantToReward(resolved.grant)], now)`；删除 `itemNorm` 预检与死变量。
3. **前端进度/目标口径漂移**：`packages/shared/src/schemas/quests-mail.schema.ts` 为 `ActivityQuestItemViewSchema` 增加 `target` 与 `batchBonus`；`apps/server/src/services/quests.ts` 返回 `target`（5/7/13 折算 99）与 `batchBonus`（19/20/21）。`WelfarePanel.tsx` 改用服务端 `dayIndex` 同步选中批次、显示 `progress/target`，全清项使用 `batchBonus` 提示，删除前端硬编码目标与奖励文案。
4. **强袭商店前端本地推算**：`Wp13AssaultShopPanel.tsx` 购买成功后删除本地状态 patch，改为 `await load()` 以服务端最新积分/限购/等级锁定为准重拉。
5. **试炼魔法数分散**：`packages/shared/src/schemas/trial.schema.ts` 增加 `TRIAL_MAX_LEVEL = 6`；`apps/server/src/services/trial.ts` 与 `TrialPanel.tsx` 全部替换宝箱/层数硬编码 5/6，并复用 `rewardGrantToReward`（`packages/shared/src/formulas/wp7-economy.ts` 新增，覆盖 10 种 grant 类型）。同时清理 `bonusRowAt`、恒等映射 `locationToSlot`、重复 `saveProfile`、动态 import 等死代码。
6. **未用参数/死变量**：`trialRapid` 的 `input` 改 `_input`；删除 `wp13-assault-shop.ts` 的 `byQuality` 与 `db/trial.schema.ts` 的 `boolType`。

## 二、验证结果

- `pnpm --filter @js/shared build`：通过。
- `pnpm --filter @js/server exec tsc --noEmit`：通过。
- `pnpm --filter @js/client exec tsc --noEmit`：通过。
- shared 全量测试：43 passed | 1 skipped（360 passed / 7 skipped）。
- server 受影响测试（parity-f01-trial、parity-f02-activity-quest、parity-f03-assault-shop、trial-maze.e2e、wp13-guild-nation.e2e）：5 files / 56 passed。
- client 受影响测试（福利/活跃任务、试炼、强袭商店、同盟等 12 文件）：12 files / 71 passed。
- `pnpm --filter @js/admin build` 后 `cdk-vip.test.ts`：5 passed（未构建 admin 时 `/admin` 返回 503 为环境产物缺失，非代码回归）。
- server 全量测试（`--maxWorkers=10`）：96 files，91 passed / 3 skipped / 2 failed（709 tests：694 passed / 13 skipped / 2 failed）；其中 cdk-vip 在构建 admin 后已通过，剩余 1 项见下。

## 三、已知既有基线问题（与本分支无关）

- `apps/server/src/__tests__/wp9-hero-systems.e2e.test.ts:133` 期望 `bond.activeBonuses.percentage.defPct === 2`，实得 0。
- 原因：本分支未修改 `wp9-hero-systems` 相关源码；main 工作区因 `packages/shared/dist` 为旧构建产物而测试通过，fresh `@js/shared build` 后按 `packages/shared/src/formulas/wp9-hero-systems.ts:102-118` 的映射（type 4 = 固定 ATK、type 10 = 暴击率）执行，与测试旧断言（type 4 → defPct、type 10 → 固定 ATK）不一致。属于既有源码/测试漂移，建议后续单独按 js-origin 原版 `FormGeneral.cs:665-678` / `Equipment.cs:407-460` 复核后修正测试。

## 四、未处理的小项（P2，非阻塞）

- rv-simplify #9：部分未消费导出/别名/重复路由未清理。
- rv-simplify #13：`routes/trial.ts` 借用 `TrialBattleRequestSchema` 校验 `idtroop`。
- rv-simplify #14：三份同构 raw SQL 构造器未合并。
- F-02 id9「击杀复仇魔王」原版为家园复仇魔王（`DemonScript.cs`），js-next 尚无该玩法实现；保留 `specialEvent: 'revenge_demon_kill'` 未接线，已在 `docs/plans/PARITY-F02-ACTIVITY-QUEST-TASK-LIST.md` 第九节记录。
