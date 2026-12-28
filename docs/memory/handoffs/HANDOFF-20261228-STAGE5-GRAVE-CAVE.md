# HANDOFF — 阶段 5 长尾：31/32 地宫与洞天协议深度对齐（2026-12-28）

> 对应 [`FULL-GAMEPLAY-PARITY-DIFF-REPORT-20261225.md`](../../FULL-GAMEPLAY-PARITY-DIFF-REPORT-20261225.md) 阶段 5「31/32 地宫与洞天协议深度对齐」，以及 `WAVE-6B-TASK-LIST.md` 的 `T6B-5`。
> 工作树 `E:\google\workspace\js\worktrees\stage5-grave-cave-depth`，分支 `feat/stage5-grave-cave-depth`（基线 `origin/main fe776fd`），本地提交 `549a33c`（`feat(grave-dongtian): complete grave protocols and dongtian speedup/events with 3D replay`），**尚未推送、合并或独立审计**。未触碰其他工作树、`raw_assets/`、`data/tables/seed/*` 种子表或 `wp10`/`heroes` 种子文件。

## 1. 交付摘要

| 项 | 状态 | 说明 |
| --- | --- | --- |
| 地宫 12 条原版协议 | ✅ 完成 | 「地宫读档（0x341/0x343）/ 逐阵战斗（0x342）/ 购买次数（0x344）/ 自动出征（0x345）/ 投降（0x34D）/ 开宝箱（0x34E）/ 刷新宝箱（0x34F）/ 分解（0x350）/ 一键拾取（0x351）/ 超级宝箱（0x35B）/ 活动宝箱（0x3DC）」全部在服务端实现，新增 `/p7/dongtian-grave/grave/*` 13 条路由（含状态读档），价格、权重、里程碑奖励全部取自既有 `p7-dongtian-grave.json` 中的原版配表，按 `GraveUI` / `GraveChooseUI` / `GraveLevelUI` 反编译逻辑推导。 |
| 地宫战斗 3D 回放 | ✅ 完成 | 地宫逐阵战斗服务端调用统一 `simulateBattle` 返回标准 `battleReport`；客户端 `campaign-store.startGraveBattle` 构造 `source: 'grave'` 的 `BattleSession` 并启动 `useBattleStore.start(report, { templateByUnitId })` 进入 3D 战场（`BattleOverlay` / `BattleResultModal` 复用既有管线）；结算返回后按 `endBattle` 打开冒险面板。 |
| 洞天元宝时间加速 | ✅ 完成 | 新增 `POST /p7/dongtian-grave/dongtian/speedup`（`{dispatchId}`）：ACTIVE 派遣可付元宝立即完成，`goldCost = max(1, ceil(remainingSec / 60))`，扣费后 `finishAt = now`，可立即 `claim`。纯 `元宝 → 秒` 的确定性线性定价（原版无洞天协议类，仅 `_character.dongtian_speedup_today` 字段；规则为本分支补充并在请求/响应中显式返回）。 |
| 洞天派遣随机事件 | ✅ 完成 | `startDongtianDispatch` 按 `ctx.nextSeed()` 确定性掷点（`roll = createSeededRng(seed).next()`）：`< 0.2` 额外宝箱 `EXTRA_CHEST`、`< 0.4` 守卫战 `GUARD_BATTLE`、否则 `NONE`；事件落 `p7_dongtian_dispatch_events`，`state`/`dispatch` 视图返回 `eventType` 与 `eventRewardsPreview`；`claim` 时合并额外奖励并返回 `event`（守卫战含 `battleReport`、`guardWon`，且客户端 `AdventurePanel` 展示事件提示）。 |
| 客户端操作入口 | ✅ 完成 | `AdventurePanel.tsx` 的 `DongtianGraveBoard` 新增地宫军情面板（`p7-grave-ops`）：进入地宫、逐阵挑战（触发 3D 回放）、投降、自动出征（次数/自动买次数/自动卖蓝配置）、购买次数、开宝箱/刷新宝箱/超级宝箱/活动单抽/活动十连、口袋分件分解/一键拾取、洞天「加速」按钮与事件文案。既有 `探宝`/`开箱` 入口与 `p7-grave-result` 2D 战报保留。 |
| 共享 Schema / 客户端 API | ✅ 完成 | `packages/shared/src/schemas/p7-dongtian-grave.schema.ts` 与 `apps/client/src/net/p7-grave-api.ts` 补齐全部新请求/响应 Zod 契约（`P7DispatchView` 增 `eventType`/`eventRewardsPreview`，`P7DongtianDispatchClaimResponse` 增 `event`）。 |
| 数据库 | ✅ 完成 | 无新迁移文件（沿用既有 p7 运行时 `ensureP7DongtianGraveTables` 幂等 DDL 模式）。`apps/server/src/db/p7-dongtian-grave.schema.ts` 新增 3 对 SQLite/PostgreSQL 表：`p7_grave_info`（`buytimes`、`chests_json`、`chest_open`、`chest_times`、`superchest_times`、`event_chest_times`、口袋 `pocket_json` 等）、`p7_grave_campaign`（当前地宫战役：`finish`/`soldier`/`show_boss`/`reseted`）、`p7_dongtian_dispatch_events`（事件类型、掷点、额外奖励、守卫战报、领取标记）。两个 DDL 数组 8 → 11 条语句。 |

## 2. 协议对照与路由

| 原版协议 | 本分支路由（均 `POST`，`adventureGuard`，`withTransaction`） | 规则要点（取自原版源码/配表） |
| --- | --- | --- |
| 0x343 `CSGraveLoad` / 读档 | `POST /p7/dongtian-grave/grave/load`（空 body） | 返回当日 `times`/`dailyUsed`/`dailyLimit`、`buytimes`/`vipBuyCap`/`nextBuytimesCost`、`chests[5]`/`chestOpen`/`chestTimes`、`superchestTimes`、`eventChestTimes`/`eventOrigIds`/`eventCap`/`nextEventChestCost`、口袋与 `campaign`。跨日重置每日计数/宝箱/`buytimes`，保留口袋。 |
| 0x341 `CSGraveLoadCampaign` | `POST /p7/dongtian-grave/grave/load-campaign` `{graveId}` | 校验等级与前置冢首通；消耗 1 次每日次数（`times` 到期可先买次数，日上限 = `graveBaseDailyTimes(10) + buytimes`）；建立 `p7_grave_campaign`（`finish=0`、`soldier=soldierBase`、`reseted=0`），首轮为空时按 `grave_chest_chances` 掷 5 个宝箱；返回战役视图与状态。 |
| 0x342 `CSGraveBattle` | `POST /p7/dongtian-grave/grave/battle` `{graveId, idtroop}` | 必须按 `finish+1` 顺序挑战（`idtroop 1..6`，第 6 阵为首领）；服务端 `simulateBattle` 产出标准 `battleReport`。胜：普通阵掉落 `dropTable` 并推进 `finish`；末阵结算首通 + 通关奖励 + 掉落，`clears+1`、待开宝箱 +1（上限 5）、记任务事件、清除战役。败：按 `enemyHpPct` 扣减 `soldier`，归零清除战役。 |
| 0x344 `CSGraveBuyTimes` | `POST /p7/dongtian-grave/grave/buy-times`（空 body） | `buytimes` 未达 VIP 上限（`vipGraveBuyTimes[vipLevel]`）时按 `grave_buy_prices[buytimes]` 扣元宝（400/600/800/1200/2000），`buytimes+1`、当日可挑战次数 +1。 |
| 0x345 `CSGraveAuto` | `POST /p7/dongtian-grave/grave/auto` `{graveId, autobuy, autosell, sellblue, times}` | 连续调用 `challengeGrave`（≤ `maxRounds`）；次数用尽且 `autobuy` 时按 VIP 上限自动买次数；返回 `runtimes`/`buytimes`/`gold`/`goldSpent`/`qo`/`soldCount`/`bonuses[{won,rewards}]`/`totalRewards`。 |
| 0x34D `CSGraveSurrender` | `POST /p7/dongtian-grave/grave/surrender` `{graveId}` | 将当前战役 `reseted=1`（投降后可重新进入，`reseted` 清零）；`reseted=1` 时禁止继续挑战。 |
| 0x34E `CSGraveOpenChest` | `POST /p7/dongtian-grave/grave/chest/open` `{graveId}` | 条件 `chestOpen<5`、口袋未满、铜钱 ≥ `grave_chest_costs[chestTimes].money`（5000/10000/20000/50000）；扣除铜钱、按当前槽位品质（青铜×1/白银×2/黄金×3，来自 `grave_chest_chances` 权重掷出的 5 槽）放大 `chestRewards` 入袋，黄金品质额外掷宝石/护符实例；第 5 次开启后 `chestTimes+1`、重掷下一轮 5 槽。 |
| 0x34F `CSGraveRefreshChest` | `POST /p7/dongtian-grave/grave/chest/refresh`（空 body） | 条件 `chestTimes>=3` 且本轮 5 槽已全开（`chestOpen===0`）；按 `grave_buy_prices[buytimes]` 扣元宝、`buytimes+1`，以当前 `chestTimes` 权重重掷 5 槽。 |
| 0x35B `CSGraveSuperChest` | `POST /p7/dongtian-grave/grave/chest/super` `{graveId}` | 口袋未满；`tier=min(superchestTimes+1,8)`，按 `grave_superchest_costs[tier].gold`（50/100/100/150/150/150/150/200）扣元宝，奖励为 `chestRewards×2` 加宝石/护符实例，入袋；`superchestTimes+1`。 |
| 0x3DC `CSGraveEventChest` | `POST /p7/dongtian-grave/grave/chest/event` `{graveId, draws: 1\|10}` | 仅 `graveEventOpen` 且 `grave.origId ∈ graveEventOrigIds([21,22,23])` 可用；单抽按 `grave_event_chest_costs` 当前档位（前 3 次免费，其后 10/50/100/200，上限 500 次），十连为后续 10 次单抽费用之和（且 `counter+10<=500`）；扣元宝后按跨过的 `grave_event_bonuses` 里程碑发放额外奖励（类型 61→`GOLD`、39/63→道具、91→`CURRENCY treasure_91_<param0>`）。 |
| 0x350 `CSGraveDisenchant` | `POST /p7/dongtian-grave/grave/pocket/disenchant` `{pocketId}` | 分解口袋中的宝石/护符实例，按 `rules.disenchantRewards`（42→`item_mat_orig_45`、43→`item_mat_orig_46`）发放材料并移除该物品；非宝石/护符物品返回 `VALIDATION_ERROR`。 |
| 0x351 `CSGraveLootAll` | `POST /p7/dongtian-grave/grave/pocket/loot-all`（空 body） | 合并口袋全部物品奖励并入账，清空口袋；空口袋返回 `CONFLICT`。 |
| 洞天加速（p7 新增） | `POST /p7/dongtian-grave/dongtian/speedup` `{dispatchId}` | 仅本人 `ACTIVE` 且未到期的派遣可用；`goldCost = max(1, ceil(remainingSec/60))`；扣元宝后 `finishAt=now`。 |
| 洞天派遣事件（p7 新增） | `POST /p7/dongtian-grave/dongtian/dispatch`（既有路由，现传入 `seed`） | 派遣创建时掷事件：<0.2 `EXTRA_CHEST`（额外奖励 = 基础派遣奖励按项折半，`floor(min 1)`）、<0.4 `GUARD_BATTLE`（对 `config.rules.eventGuard` 守卫模拟战斗；胜则发放折半额外奖励并附带 `battleReport`）、否则 `NONE`；`claim` 时合并发放并标记已领取。 |

既有 `/p7/dongtian-grave/explore`（`kind:'grave'` 一键探宝与 `kind:'dongtian'` 探索）、`/chest/claim`、`/dongtian/{dispatch,claim,cancel,research}` 全部保留且回归通过。

## 3. 关键文件

- `apps/server/src/services/p7-grave-ops.ts`（新增，约 1200 行）：原版 `grave_*` 配表读取与 Zod 校验、地宫状态/口袋、掷宝箱、VIP 购买上限、活动宝箱费用与里程碑、13 个导出操作（`getGraveStatus`、`loadGraveCampaign`、`battleGraveTroop`、`buyGraveTimes`、`autoGraveExpedition`、`surrenderGrave`、`openGraveChest`、`refreshGraveChests`、`openGraveSuperChest`、`openGraveEventChest`、`disenchantGravePocketItem`、`lootAllGravePocket`、`speedupDongtianDispatch`）。
- `apps/server/src/services/p7-dongtian-grave.ts`：导出 `DongtianGraveConfig` 与 `effectiveDispatchDuration`/`buildDispatchRewards`/`rollDrops`/`toDispatchView`；`GraveConfigSchema` 携带 `troopCount`/`bossTroopId`；`challengeGrave` 日上限计入 `buytimes`；新增 `createDongtianDispatchEvent`，`startDongtianDispatch` 掷事件、`claim`/`cancel` 返回事件视图与合并奖励。
- `apps/server/src/routes/p7-systems.ts`：新增 13 条 `/p7/dongtian-grave/...` 路由与 `GraveBattleBodySchema`/`GraveAutoBodySchema`/`GraveEventChestBodySchema`/`GravePocketDisenchantBodySchema` 等 Zod 入参校验；`dispatch` 路由透传 `ctx.nextSeed()`。
- `apps/server/src/db/p7-dongtian-grave.schema.ts`：新增 `p7GraveInfo`、`p7GraveCampaign`、`p7DongtianDispatchEvents`（SQLite + PostgreSQL 对）及 DDL。
- `packages/shared/src/schemas/p7-dongtian-grave.schema.ts`：新增全部地宫/洞天请求与响应 Schema 及导出类型。
- `apps/client/src/net/p7-grave-api.ts`：新增 `p7GraveApi` 的 13 个方法及本地 Zod 契约。
- `apps/client/src/stores/campaign-store.ts`：`BattleSession.source` 扩为 `'campaign'|'beast'|'grave'`；新增 `buildGraveTemplateMap` 与 `startGraveBattle`（启动 3D 战斗场景）；`endBattle` 对 `grave` 来源重新打开冒险面板。
- `apps/client/src/ui/panels/AdventurePanel.tsx`：`DongtianGraveBoard` 地宫军情/宝箱/口袋/战役/自动出征/加速 UI 与容器事件处理。
- 测试：`apps/server/src/__tests__/p7-grave-ops.test.ts`（新增 7 项），`apps/server/src/__tests__/p7-dongtian-grave.test.ts`（既有 10 项，DDL 断言 8→11、表对账加 3 对），`apps/client/src/__tests__/p7-dongtian-grave-panel.test.tsx`（3→6 项）。

## 4. 验证记录

- `pnpm --filter @js/shared typecheck` / `build`：通过。
- `pnpm --filter @js/server typecheck`：通过（0 错误）。
- `pnpm --filter @js/client typecheck`：通过（0 错误）。
- 服务端定向回归（`vitest run --maxWorkers=2`）：`p7-grave-ops` 7/7、`p7-dongtian-grave` 10/10（合计 17/17）。
- 客户端定向回归：`p7-dongtian-grave-panel` 6/6、`battle-ux` 3/3、`spirits-ui` 5/5。
- 新增服务端测试覆盖：0x341/0x342/0x34D 进入→顺序 6 阵战斗（`battleReport.summary.winnerSide==='PLAYER'`）→投降→重进→通关解锁下一冢；0x345 自动出征 + 自动买次数 + VIP 上限停止；0x34E/0x34F/0x35B/0x350/0x351 扣费/口袋上限/刷新/超级宝箱/分解/一键拾取；0x3DC 免费 3 次→十连计费→10/20 里程碑；元宝加速扣除与已到期/再加速 409；派遣事件 `EXTRA_CHEST` / `GUARD_BATTLE` / `NONE` 按固定种子确定性触发、领取合并额外奖励与守卫战报。
- 新增客户端测试覆盖：地宫军情/宝箱/口袋/战役/自动出征/加速 UI 渲染与交互、13 个新 API 端点契约、`startGraveBattle` → `source:'grave'` 会话/模板映射/3D 战斗场景/结束回到冒险面板。
- 未执行：全仓完整串行全量测试、浏览器 / 实机 3D 目击验收。

## 5. 已知近似与限制（需后续关注）

1. **自动出征「自动出售」未真正移除宝石/护符**：既有 `challengeGrave` 掉落聚合返回 `Reward[]`，不携带品质字段，`sellblue`/`autosell` 目前仅计算并返回 `qo`（0/1/3）与 `soldCount=0`，未从奖励中剔除低品质宝石/护符。原版按品质单件剔除，如需完全一致需让掉落管道返回品质元数据。
2. **刷新宝箱门槛按服务端状态近似**：原版 UI 判定 `chest_times >= 3 && chest_open >= 5`（`chest_open` 为已开次数），服务端以「`chestTimes>=3` 且本轮 5 槽全开（`chestOpen===0`）」等价表达；`grave.refreshChest()` 在反编译中为空实现，本实现为「重掷当前轮 5 槽、`chestTimes` 不变」。
3. **超级宝箱奖励**：原版无独立奖励表，本实现采用 `chestRewards × 2` + 宝石/护符实例（`rng<0.5` 二选一），费用严格按 `grave_superchest_costs`。
4. **地宫 3D 敌方外观映射**：`buildGraveTemplateMap` 优先按 `HERO_VISUAL_CATALOG` 名称匹配，匹配不到时由 `BattleStage` 回退 `hero_main`；地宫敌方数值与技能仍由服务端 `battleReport` 决定。
5. **守卫战事件**：使用 `enemyProjection.baseHeroId`（默认 `hero_gen_262`）/`baseStar`，等级取玩家等级（clamp 1..300）；属 p7 补充规则，原版无对应洞天协议。
6. **活动里程碑类型 91**：`treasureType 91`（param0=1402、param1=2）映射为通用货币 `CURRENCY treasure_91_1402`（label「原版宝具 1402」），未接入专属养成系统。
7. **洞天加速定价**：`max(1, ceil(remainingSec/60))` 元宝/分钟为本分支显式规则，非原版反编译所得（原版仅保留 `dongtian_speedup_today` 字段）。
8. **无新 drizzle 迁移文件**：沿用 p7 既有运行时幂等 DDL；若后续 PG 生产环境要求迁移文件，需补 `drizzle/0027_*` 与 `drizzle-pg/0025_*`。

## 6. 分支与提交

- 分支：`feat/stage5-grave-cave-depth`（worktree `E:\google\workspace\js\worktrees\stage5-grave-cave-depth`，基线 `origin/main fe776fd`）。
- 代码提交：`549a33c feat(grave-dongtian): complete grave protocols and dongtian speedup/events with 3D replay`（11 文件、+4493/−23）。
- 文档提交：本提交（`docs(stage5): record grave/dongtian protocol depth delivery`）。
- 状态：本地提交，**未推送、未合并、未审计**。
