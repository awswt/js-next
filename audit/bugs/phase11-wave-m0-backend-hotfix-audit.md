# Phase 11 · Wave M0 `fix/wave-m0-backend-hotfix` 审计报告

- **审计日期**：2027-01-01
- **开发阶段 / 轮次**：Phase 11 · Wave M0（纯后端止血、漏洞修复与断链闭环）
- **审计模式**：`bugfix-review-loop`（正确性 / 简化 / 设计适配性三视角 + 原版 `js-origin` 对照 + PostgreSQL 16 实库复验）
- **目标范围**：`fix/wave-m0-backend-hotfix` 相对 `main`（基线 `4316fdf`，分支原 HEAD `6f4e1dc`，9 个提交、64 个文件 +4129/-144）及本轮审计修复提交
- **问题严重度统计**：P0 0 / P1 0 / P2 6（已修复 6，未修复 0）
- **最终结论**：**PASS**

---

## 一、审计结论

Wave M0 的 9 项子任务（M0-01～M0-09）核心逻辑与原版证据一致，边界红线（旧前端表格 UI、`docs/archive/`、`raw_assets/`、`js-origin/`）未被破坏，双栈（SQLite / PG16）验证通过。本轮共发现 6 项 P2 级问题（文案预览漂移 2、届次口径不一致 1、共享奖励合并键隐患 1、新增 e2e 在满并发下钩子超时 1、技术债文档统计失准 1），均已最小修复并复验；无未处理的 P0/P1/P2 实质问题。

---

## 二、通过项（按 M0 子任务）

| 子任务 | 审计核验结论 |
| --- | --- |
| M0-01 主城加速扣元宝 | 原版 `Building.cs:122-141` `ceil(timeSec/1800)` 与 `calcBuildingAccelerateGoldCost` 一致（`timeSec=0→0`）；`capital.ts` 事务内校验并同扣 `copper` + `gold`，负向拒绝不落任何状态。 |
| M0-02 灵兽技能原价 | 原版 `SpiritBuySkillUI.cs:233-241/424-444` 售价即 `spirit_skill.price` 原价；`spirits.ts` 与 `SpiritPanel.tsx` 共用 `calcSpiritSkillBuyCost`，消除 30x/60x 价差；`skill_money` 钱包差异登记 `TD-SRV-072`。 |
| M0-03 战役任务跳关 | 47 条 `ct=3` 按 `condition_param0`（原版战役）+ `condition_param1`（`campaign_troops.idtroop`）经 `campaign-parity-report.json` 章节映射校验；`ct=27` 独立走事件计数；`recordQuestEvent` 明确跳过 `ct=3`；刷低章 20 次不推进高章任务。 |
| M0-04 14 条死任务 | `ct=2/5/6/7` 新增 `POST /quests/:id/donate`（按原版 `cost_money/cost_relic/cost_gem/cost_mana` 扣减）；`ct=66` 六项（5003/5007/5008/5010/5015/5016）接入真实业务事务；`quests-parity.json` 159 条全量消费点静态守卫通过。 |
| M0-05 活跃度断链 | `activityId=4/19/24` 接入真实结算；`7/8` 从 `wp10` 符石路由与 `wp11` 兑泽寺移除并迁至 `divinity-mine.ts`；宝箱奖励改为 `quests id=69..72 + quest_rewards(reward_type=11,param1=1)` 原表驱动。 |
| M0-06 英雄帖与届次 | 强袭/大乱斗/争霸助威/争霸竞猜接入 `hero_token`（`treasure_types#56`），走统一账本；`heroTreasureCraftMatchForOpen` + `readSnapshot` max 兜底解除锁死；管理员推进接口 `requireAdminAccess` fail-closed 且届次只进不退。 |
| M0-07 铁匠铺僵尸属性 | `EQUIP_ENHANCE_CAP` 接入 `enchantEquipment`；`EQUIP_ENHANCE_PCT` 接入 `computeWp10Bonuses` 并覆盖 `battle-context/player-state/arena/wp15-social/hero-switch`；删除旧 `equipmentJson` 死喂入函数。 |
| M0-08 限时特惠映射 | `shop_limit_items` 15,096 行唯一 9 种 `treasure_type` 100% 命中 `ORIGINAL_TREASURE_REWARD_SPECS`；逐类真实购买、扣金币、防重入、余额不足拒绝均通过。 |
| M0-09 幂等与 PG16 | `p9_wp13_write_requests`（双栈 DDL）+ 12 个 F-05/F-06 写接口 `requestId` 缓存，玩家行锁后读缓存、完成后写响应；并发重放响应一致、不双扣不双发；PG16 实库复验通过。 |

---

## 三、本轮发现与修复（P2，均已修复）

| 编号 | 严重度 | 位置 | 根因与影响 | 最小修复 | 验证 |
| --- | :---: | --- | --- | --- | --- |
| A-01 | P2 | `apps/server/src/services/wave7-craft-support-reward.ts:264-268` | 助威列表 `rewardPreviewText` 只展示铜钱/金钻，M0-06 实发每份多 1 张英雄帖，预览与实发不一致。 | 预览文案追加 `+ 英雄帖 ×1`，与 `rewardLabels` 口径一致。 | `wave7-craft-support-reward.test.ts` 5/5 + 全量服务端测试通过。 |
| A-02 | P2 | `apps/server/src/services/wave7-craft-bet.ts:192-197` | `giftTextForRank` 用于未领取排名礼包预览，未包含 M0-06 新增的 1 张英雄帖。 | 前 15 名礼包文本追加 `、英雄帖×1`，与领取返回 `rewardLabels` 一致。 | `wave7-craft-bet.test.ts` 8/8 + 全量服务端测试通过。 |
| A-03 | P2 | `apps/server/src/services/hero-treasure.ts:255-273` | `advanceHeroTreasureCraftSeason` 计算 `previousCraftMatch` 漏掉 `COUNT(DISTINCT season_key)` 回退，与 `readSnapshot` 的 `craftMatch` 口径不一致（多赛季行但 `idcraft=1` 时返回值偏小）。 | 查询并纳入 `seasons` 计数，与 `readSnapshot` 完全同口径。 | `wave-m0-hero-token.test.ts` 3/3、`parity-f04-hero-treasure.test.ts` 12/12 通过。 |
| A-04 | P2 | `packages/shared/src/formulas/wp13-guild-nation.ts:60-73` | `normalizeReward` 合并键未包含 `currencyId`；M0-06 在本文件引入 `CURRENCY` 奖励后，若同公式出现两种货币会被误合并而丢失一种。 | 合并键改为 `CURRENCY:${currencyId}`，与服务端 `mergeRewards` 对齐。 | shared 全量测试 380 passed + 服务端全量测试通过。 |
| A-05 | P2 | `apps/server/src/__tests__/wave-m0-wp13-idempotency.e2e.test.ts:157` | 新增 556 行 e2e 的 `beforeAll` 超时仅 60s；全量服务端测试 `--maxWorkers=8` 下构建 Fastify 实例超时，整套 109 文件中 1 个 suite 失败。 | `beforeAll` 超时提高至 180s（不改断言与用例）。 | 修复前全量：1 failed suite / 104 passed；修复后全量：105 passed | 4 skipped，EXIT=0。 |
| A-06 | P2 | `docs/TECHNICAL-DEBT.md:20-31,171`；`packages/shared/src/schemas/game-config.schema.ts:84` | 技术债统计表仍按旧状态计数（合计 66，未纳入 067～072 与关闭项）；`TD-SRV-057` 测试数写 12/12 实测 10/10；`EquipmentConfigSchema` 注释仍写 `min(maxEnhanceLevel, …)` 旧公式。 | 按当前条目重算统计（合计 72）；测试数改 10/10；注释注明 `maxEnhanceLevel` 为旧 P5 遗留字段。 | 文档与枚举统计复核一致。 |

---

## 四、验证证据

1. **静态检查**：`git diff --check` 无输出；`pnpm --filter @js/shared typecheck`、`pnpm --filter @js/server typecheck`、`pnpm --filter @js/client typecheck` 全部通过。
2. **共享包测试**：`pnpm --filter @js/shared test` → `47 passed | 1 skipped (48)`，`380 passed | 7 skipped (387)`。
3. **Wave M0 新增测试**：8 个 `wave-m0-*` 文件 `33/33` 通过（含 M0-01～M0-09 正反用例与 PG 默认跳过用例）。
4. **受影响既有服务端回归**：`spirits.e2e` / `quests-mail` / `wave6a-divinity.e2e` / `wave6c-capital-monsters` / `wave6c-guild-tree` / `wave7-craft-bet` / `wave7-craft-support-reward` / `wp10-equipment-tech` / `wp11-pve` / `wp7-shops-economy` / `parity-f04-hero-treasure` 共 11 文件 `120/120` 通过。
5. **客户端**：`spirits-ui.test.tsx` `5/5` 通过；全量客户端测试 `112 passed | 1 failed (113)`，唯一失败为 `wave-a2-vfx-sfx.test.ts` 5s 用例在高并发下超时（美术 VFX 资产扫描，与本分支改动无关），单文件隔离复跑 `16/16` 通过（2.2s）。
6. **PostgreSQL 16 实库复验**（临时新建独立库 `jsnext_wave_m0_audit` 后已删除）：`wave-m0-pg-integration.test.ts` `5/5`、`wave-m0-wp13-idempotency.e2e.test.ts` `7/7` 通过。
7. **服务端全量**：`pnpm --filter @js/server exec vitest run --maxWorkers=8 --reporter=dot` → `Test Files 105 passed | 4 skipped (109)`，`Tests 780 passed | 18 skipped (798)`，`EXIT=0`（耗时约 980s，遵循单包串行与 ≤16 Worker 约束）。

---

## 五、需求边界与延后观察项

- **未改动的红线**：未触碰 `docs/archive/`、`raw_assets/`、`js-origin/`、旧前端表格 UI（`SpiritPanel.tsx` 仅保留原分支 1 行公式调用）；未新增旧 UI 弹窗或按钮。
- **已登记延后项（`docs/TECHNICAL-DEBT.md`）**：`TD-SRV-067`（特惠商店 `special_gem`/`rune` 模板细分）、`TD-SRV-068`（`hero_token` 产量为设计值）、`TD-SRV-069`（`craft_match` 开服周数/赛季数兜底）、`TD-SRV-070`（ct=3 战役映射与分次捐献精度）、`TD-SRV-071`（活跃度 id=24 暂挂主城魔王与宝箱文案差异、`maxEnhanceLevel` 遗留字段）、`TD-SRV-072`（未建模 `spirit.skill_money` 钱包）均保持 `OPEN`，不阻塞 M0。
- **观察（未改代码）**：任务单 M0-06 提到"跨服争霸结算/参与"，目前英雄帖产出接入强袭/大乱斗/争霸助威/争霸竞猜四个入口；`wave7-teamfight-points.ts` 团队争霸积分赛季领奖未额外加入英雄帖，且所有产出数量属于 `TD-SRV-068` 设计值，待产品确认后再决定是否扩展入口。
- **兼容性说明**：本轮新增的幂等键为可选字段，未携带 `requestId` 的旧客户端保持原行为；`wave-m0-wp13-idempotency.e2e.test.ts` 已覆盖该兼容场景。
