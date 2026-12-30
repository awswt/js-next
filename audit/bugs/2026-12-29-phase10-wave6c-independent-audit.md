# Phase 10 · Wave 6C (`feat/wave-6c-guild-city`) 独立全量审计报告

- **审计时间**：2026-12-29
- **目标工作区 / 分支**：`E:\google\workspace\js\worktrees\wave-6c` · `feat/wave-6c-guild-city`（HEAD `7aea7d8`，较 `main` `a1b9e2c` 领先 2 commits + 11 个已暂存未提交修改，合计 76 个变更文件）
- **参照真源**：`E:\google\workspace\js\js-origin\extracted\tables\device\*.json`、`docs/plans/WAVE-6C-TASK-LIST.md`、`docs/plans/WAVE-6-PRODUCT-DECISIONS.md`、`docs/plans/WAVE-6-SCHEMA-CONTRACT.md`
- **审计方式**：Gemini 直接使用 MCP 文件读取与搜索工具并行分片审读（零脚本读码、零子代理、零第三方代理）
- **总体结论**：**未真正完成 / 未收敛（NO-GO）** — 当前存在 **3 项 P0（原表未做 ZigZag 解码导致全线数值翻倍与 ID 损坏）**、**5 项 P1（功能缺失/死状态/并发竞态/门禁不一致）**、**2 项 P2（GET 写库行锁与未提交工作区）**。虽然 TypeScript 静态检查与现有 12 个 Wave 6C 单测文件全绿，但部分单测直接锚定了错误翻倍的 seed 数值。

---

## 一、已确认缺陷清单（Confirmed Findings）

### P0（阻断合入：原版配置表真源失真）

1. **[P0-1] T6C-1 巡查槽位表未做 ZigZag 解码，槽位档位与铜钱价格全线翻倍**
   - **位置**：`data/tables/seed/wave6c-patrol.json:3-8`
   - **现象**：`buyPatrolSlots` 导出为 `[{slot:2,cost:100},{slot:4,cost:200},{slot:6,cost:400},{slot:8,cost:800}]`，槽位上限变为 8。
   - **真源对照**：`js-origin/extracted/tables/device/buy_patrol_slots.json` 解码值为 `[{slot:1,cost:50},{slot:2,cost:100},{slot:3,cost:200},{slot:4,cost:400}]`；`docs/plans/WAVE-6C-TASK-LIST.md:36-37` 明确要求 4 档上限为 4。
   - **连带问题**：`apps/client/src/__tests__/wave6c-patrol-ui.test.tsx:87-92` 与 `apps/server/src/__tests__/wave6c-patrol.test.ts` 直接锚定了翻倍后的 `2/4/6/8`。

2. **[P0-2] T6C-5 帮派 Boss 4 张原表全量未做 ZigZag 解码，血量/时长/CD/掉落翻倍且 `-1` 误解为 `1`、装备模板 ID 损坏**
   - **位置**：`data/tables/seed/wave6c-guild-boss.json:1-252`
   - **真源对照**（对比 `js-origin/extracted/tables/device/guild_campaigns.json`、`guild_campaign_bosss.json`、`guild_raid_bonuss.json`、`guild_raid_win_bonuss.json`）：
     - `guild_campaigns`：id1 `hitpoint: 20000`（原版 `10000`）、`valid_time: 172800`（原版 `86400`）、`refresh_cd: 172800`（原版 `86400`）、`boss_icon: 90`（原版 `45`）；id2 `hitpoint: 30000`（原版 `15000`）、`valid_time: 345600`（原版 `172800`）、`refresh_cd: 1209600`（原版 `604800`）、`boss_icon: 6000`（原版 `3000`）。
     - `guild_campaign_bosss`：id1..6 `hitpoint` 为 `4000/10000/19000/10000/28000/18000`（原版 `2000/5000/9500/5000/14000/9000`）；`count` 为 `60/60/1/60/1/100`（原版 `30/30/-1/30/-1/50`，原版 `-1` 被错解为 `1`）。
     - `guild_raid_bonuss`：`count: 2`（原版 `1`）、`rate: 16/16/16/8/8`（原版 `8/8/8/4/4`）。
     - `guild_raid_win_bonuss`：`param0: 2002/2006/2010/2014/2004/2008/2012/2016/2032/2034`（原版 `1001/1003/1005/1007/1002/1004/1006/1008/1016/1017`，装备模板 ID 被 ×2 损坏）、`param1: 2/20/40`（原版 `1/10/20`）、`ratio: 30`（原版 `15`）。
   - **连带问题**：`apps/server/src/__tests__/wave6c-guild-boss.test.ts:127-130` 直接写死断言翻倍后的 HP 集合 `[4000, 10000, 18000, 19000, 28000]`。

3. **[P0-3] T6C-7 帮派抽奖 80 行原表未做 ZigZag 解码，所有奖池数量与权重全线翻倍**
   - **位置**：`data/tables/seed/wave6c-guild-lottery.json:9-731`
   - **真源对照**：对比 `js-origin/extracted/tables/device/guild_lotterys.json` 全部 80 行，`param1` 与 `ratio` 均未解码（×2），例如 id1 `param1: 40000, ratio: 100`（原版 `20000 / 50`）、id2 `100 / 40`（原版 `50 / 20`）、id5 `4 / 40`（原版 `2 / 20`），导致全帮抽奖产出全部双倍膨胀。

*(注：`wave6c-capital-monsters.json` 与 `wave6c-premium-quests.json` 已核对与 `js-origin` 解码表一致。)*

---

### P1（高优缺陷：核心逻辑、并发安全与排期验收偏差）

1. **[P1-1] T6C-6 许愿树满级未拒绝浇水 + 树灵召唤 Boss 为无法挑战的死状态且未全帮发奖**
   - **位置**：`apps/server/src/services/wave6c-guild-tree.ts:526-548`、`758-783`；`apps/server/src/services/wave6c-guild-boss.ts:147-149`
   - **证据**：
     - `waterWave6cGuildTree` 未校验 `state.level >= maxLevel`，满级后仍扣铜钱、累加 `growth` 并发奖，违背 `WAVE-6C-TASK-LIST.md:97`（「满级拒绝」）。
     - `summonWave6cGuildTree` 向 `guild_boss_state` 写入 `campaign_id = 9001`（`boss_id = 91001, hp = 500000`），但 `wave6c-guild-boss.ts` 的 `ownCampaignIdList` 仅匹配 `campaign_id IN (1, 2)`，导致树灵 Boss 既无法通过 `/guild/boss/challenge` 挑战也无法领奖；且 `summon` 仅向召唤者单人发奖，未按 `WAVE-6C-TASK-LIST.md:95` 实现全帮/参与者发奖。

2. **[P1-2] T6C-3 好友协助每日 5 次奖励上限存在 PG 并发竞态绕过 + 文案硬编码**
   - **位置**：`apps/server/src/services/wave6c-capital-monsters.ts:863, 872, 887-889, 922`
   - **证据**：`assistFriendCapitalMonster` 在调用 `claimAssistSlot` 前读取 `assistsBefore`，并用 `plan.won && assistsBefore >= dailyLimit` 决定是否屏蔽奖励，未使用 `claimAssistSlot` 原子自增后的 `assistsToday > dailyLimit`。PostgreSQL `READ COMMITTED` 下并发协助同一好友的 2 只不同怪物，可同时读到 `assistsBefore = 4` 并双双发奖，突破每日 5 次上限。另 L922 提示文案硬编码 `'协助击杀已达5次，不再获得奖励'`，未引用 `dailyLimit`。

3. **[P1-3] T6C-7 帮派抽奖周累计次数 `weekDraws` 跨日归零**
   - **位置**：`apps/server/src/services/wave6c-guild-lottery.ts:347-350, 445-458, 483-484`
   - **证据**：`guild_lottery_draws` 主键为 `(guild_id, player_id, date_key)`。跨 UTC 自然日仍在同一 `week_key` 内时，`INSERT ... ON CONFLICT (guild_id, player_id, date_key)` 写入新行时将 `week_draws` 直接置为本次 `times`；`getWave6cGuildLotteryState` 也只读取当日单行，未按 `(guild_id, player_id, week_key)` 汇总，导致周次数每天 0 点重置。

4. **[P1-4] T6C-2 练功房特训符兑换接口门禁与状态/训练接口不一致，阻断 Lv1-4 玩家**
   - **位置**：`apps/server/src/routes/wp12-content.ts:240, 250`
   - **证据**：`GET /wp12/training/state`（L240）已放宽为 `requireAuth(ctx)` 以对齐 `POST /heroes/:id/training`，但 `POST /wp12/training/talisman/exchange`（L250）仍保留 `requireAuthAndUnlock(ctx, 'city-patrol')`（Lv5 门禁），导致 1-4 级玩家用完 3 次免费训练后无法兑换特训符。

5. **[P1-5] T6C-5 帮派 Boss 领奖非原子预占存在 PG 并发 500 风险 + 战役切换残留旧表行**
   - **位置**：`apps/server/src/services/wave6c-guild-boss.ts:206-218, 568-599`
   - **证据**：
     - `claimGuildBossReward` 先 `SELECT 1` 判重，再执行 `applyRewards` 发奖，最后 `INSERT INTO guild_boss_claims`（无 `ON CONFLICT DO NOTHING` 预占）。并发领奖时第二请求会触发主键冲突 500 而非 `EVENT_ALREADY_CLAIMED`。
     - `writeFreshState` 仅清理 `campaign_id = spec.campaign.id` 的 `guild_boss_damage` / `claims` / `records`，当战役在 `1 ↔ 2` 间切换时前场历史记录残留。

---

### P2（结构与工程卫生）

1. **[P2-1] 3 个只读 GET 路由在事务中执行写库与行锁**
   - `GET /capital/monsters`（`wave6c-capital-monsters.ts:listCapitalMonsters` → `ensureSpawned`）、`GET /guild/boss/state`（`wave6c-guild-boss.ts:getGuildBossState` → `ensureActiveState`）、`GET /guild/tree/state`（`wave6c-guild-tree.ts:getWave6cGuildTreeState` → `ensureTreeState` 含 `SELECT ... FOR UPDATE`）。建议明确惰性初始化边界或消除 GET 路径上的排他行锁。
2. **[P2-2] 工作区存在 11 个已暂存未提交修改**
   - 需在修复上述 P0/P1 后统一收口提交并重跑全量门禁，再考虑合入 `main`。

---

## 二、四项硬检查汇总（Four Hard Checks Summary）

| 硬检查项 | 结论 | 关键证据 |
| --- | --- | --- |
| **1. Schema / DDL / 双库方言一致性** | **PASS（含注意项）** | `wave6c-guild-city.schema.ts`、`drizzle/0029_wave_6c_guild_city.sql`、`drizzle-pg/0027_wave_6c_guild_city.sql` 11 张表及字段完全对齐；但 PG `READ COMMITTED` 下存在 P1-2 / P1-5 并发竞态。 |
| **2. 原版真源与配置表对齐** | **FAIL（3 项 P0）** | `wave6c-patrol.json`、`wave6c-guild-boss.json`、`wave6c-guild-lottery.json` 未做 ZigZag 解码导致全线 ×2 / `-1→1` / 装备 ID 损坏；`wave6c-capital-monsters.json` 与 `wave6c-premium-quests.json` 校验一致。 |
| **3. 测试反锚定与真实性** | **FAIL（存在锚定错误配置）** | 服务端 8 组单测（68 tests）走真实 Fastify + 内存 SQLite，客户端 4 组单测（78 tests）走 SSR + 源码/store 链路；但 `wave6c-patrol.test.ts`、`wave6c-patrol-ui.test.tsx`、`wave6c-guild-boss.test.ts`、`wave6c-guild-lottery.test.ts` 直接锚定了未解码的错误 seed 数值。 |
| **4. 架构规范、安全与全链路闭环** | **FAIL（5 项 P1 + 2 项 P2）** | T6C-6 树灵 Boss 死状态且缺满级拒绝；T6C-3/T6C-5 存在 PG 并发竞态；T6C-7 周计数跨日归零；T6C-2 兑换路由门禁不一致；3 个 GET 端点执行写库/行锁。 |

---

## 三、排期任务逐项完成度与文件覆盖表（File Coverage Table）

### 排期任务完成度（T6C-1 ~ T6C-9）

| 任务 | 玩法项 | 代码落地 | 真实完成状态 | 阻断项 |
| --- | --- | --- | --- | --- |
| T6C-1 | 巡查槽位购买与练功房特训 | 已实现前后端与单测 | **未完成（P0）** | P0-1（槽位与价格 ×2） |
| T6C-2 | 商店黑市与特训符兑换 | 已实现前后端与单测 | **未完成（P1）** | P1-4（兑换路由 Lv5 门禁阻断 Lv1-4） |
| T6C-3 | 主城清剿怪物与好友助战 | 已实现 3D/HUD/面板/服务端 | **未完成（P1）** | P1-2（协助上限 PG 竞态 + 硬编码文案）、P2-1 |
| T6C-4 | 同盟任务表驱动 | 已实现表驱动与回退 | **已完成** | 无（表结构与回退、幂等验证通过） |
| T6C-5 | 帮派 Boss（同盟演习） | 已实现前后端与回放 | **未完成（P0/P1）** | P0-2（4 表未解码）、P1-5（领奖并发 500 + 切换残留）、P2-1 |
| T6C-6 | 帮派许愿树 | 已实现前后端与单测 | **未完成（P1）** | P1-1（满级未拒 + 树 Boss 死状态 + 非全帮发奖）、P2-1 |
| T6C-7 | 帮派抽奖 | 已实现前后端与单测 | **未完成（P0/P1）** | P0-3（80 行奖池 ×2）、P1-3（周次数跨日归零） |
| T6C-8 | 高级招募任务线（明月/赵云） | 已实现双线/元宝档/紫将里程碑 | **已完成** | 无（原表已重导对齐，与 WP21 去重验证通过） |
| T6C-9 | Quests 40 类条件收口 | 已完成文档映射与埋点校验 | **已完成** | 无（40/40 口径清晰，2/6/7/5/66 边界已收口） |

### 文件覆盖统计（76 个变更文件）

| 类别 | 已完整/差分直读验证的文件 | 覆盖状态 |
| --- | --- | --- |
| 规划与映射文档（2） | `docs/plans/WAVE-6C-TASK-LIST.md`、`docs/plans/wave6c-condition-map.md`（并核对 `WAVE-6-PRODUCT-DECISIONS.md`、`WAVE-6-SCHEMA-CONTRACT.md`） | 100% |
| DB Schema & DDL（3，含主库核对） | `apps/server/src/db/wave6c-guild-city.schema.ts`、`apps/server/drizzle/0029_wave_6c_guild_city.sql`、`apps/server/drizzle-pg/0027_wave_6c_guild_city.sql` | 100% |
| Seed 配置表（8） | `wave6c-patrol.json`、`wave6c-capital-monsters.json`、`guild-tasks.json`、`wave6c-guild-boss.json`、`wave6c-guild-tree.json`、`wave6c-guild-lottery.json`、`wave6c-premium-quests.json`、`items.json`（均对照 `js-origin` 原表） | 100% |
| Shared Schemas & Formulas（8） | `wave6c-patrol.schema.ts`、`wave6c-capital-monsters.schema.ts`、`wave6c-guild-boss.schema.ts`、`wave6c-guild.schema.ts`、`wave6c-premium-quests.schema.ts`、`wp12-content.schema.ts`、`wp7-shops-economy.schema.ts`、`packages/shared/src/index.ts`（并核对 `wp7-economy.ts`、`wp12-content.ts`） | 100% |
| Server Routes（7） | `routes/index.ts`、`routes/wp12-content.ts`、`routes/heroes-growth.ts`、`routes/wave6c-capital-monsters.ts`、`routes/wave6c-guild-boss.ts`、`routes/wave6c-guild-tree.ts`、`routes/wave6c-guild-lottery.ts`、`routes/wave6c-premium-quests.ts` | 100% |
| Server Services（11） | `wave6c-capital-monsters.ts`、`wave6c-guild-boss.ts`、`wave6c-guild-tree.ts`、`wave6c-guild-lottery.ts`、`wave6c-premium-quests.ts`、`wp12-content.ts`、`wp7-shops.ts`、`wp13-guild-nation.ts`、`quests.ts`、`p97-monetization-events.ts`、`hero-systems.ts` | 100% |
| Client APIs & 接线（9） | `capital-monsters-api.ts`、`wave6c-guild-api.ts`、`wave6c-guild-boss-api.ts`、`wave6c-premium-quests-api.ts`、`wp12-content-api.ts`、`capital-monsters-bus.ts`、`ui-store.ts`、`ModalHost.tsx`、`p7-assets.ts` | 100% |
| Client UI & 3D 场景（17） | `Wave6cPatrolSections.tsx`、`Wp12ContentPanel.tsx`、`BlackMarketShelf.tsx`、`WanbaoMallPanel.tsx`、`CapitalMonsterEntryButton.tsx`、`CapitalMonstersPanel.tsx`、`CapitalMonsterBubbles.tsx`、`CapitalMonstersLayer.tsx`、`CapitalScene.tsx`、`FriendCardView.tsx`、`Wp13GuildNationPanel.tsx`、`Wp13BossSection.tsx`、`Wp13TreeSection.tsx`、`Wp13LotterySection.tsx`、`PremiumQuestPanel.tsx`、`Wp9HeroGrowthSections.tsx`、`Wp9HubPanel.tsx` | 100% |
| 自动化测试（12） | 服务端 8 个 `wave6c-*.test.ts` + 客户端 4 个 `wave6c-*.test.tsx`（抽查反锚定断言 + 全量实跑） | 100% |

---

## 四、诚实签收门禁（Honest Sign-Off Gate）

- **静态类型检查**：
  - `pnpm --filter @js/shared typecheck` → **PASS**（Exit 0）
  - `pnpm --filter @js/server typecheck` → **PASS**（Exit 0）
  - `pnpm --filter @js/client typecheck` → **PASS**（Exit 0）
- **Wave 6C 专项测试实跑**：
  - Server：`8 passed (8)`，`68 passed (68)`（Exit 0）
  - Client：`4 passed (4)`，`78 passed (78)`（Exit 0）
- **最终签收判定**：**REJECT / 未收敛（不可合入 `main`）**
  - 仅 **T6C-4、T6C-8、T6C-9** 真正达到排期验收标准；
  - **T6C-1、T6C-5、T6C-7** 存在 P0 原表未解码缺陷，**T6C-2、T6C-3、T6C-5、T6C-6、T6C-7** 存在 P1 功能/并发/门禁缺陷；
  - 需先重导并校验 3 份 ZigZag 解码表、修复全部 5 项 P1 缺陷、同步更正被错误配置锚定的单测断言，并清理/提交工作区后，再执行复审收敛。
