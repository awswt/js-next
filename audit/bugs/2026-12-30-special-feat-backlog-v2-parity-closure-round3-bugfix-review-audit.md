# 独立代码审计与修复闭环报告（Round 3 / bugfix-review-loop）：`feat/backlog-v2-parity-closure`

- **审计日期**：2026-12-30
- **阶段 / 专项标记**：用户专项审查（`/js-origin` + `/bugfix-review-loop` 对照 `docs/REMAINING-PARITY-AND-BACKLOG-v2.md`）
- **审计模式**：三路分域独立只读审计（全程经 `origin_query.py` 核对 `E:\google\workspace\js\js-origin` 原版真源）→ 主会话源码逐项核实 → 最小完整修复 → 串行门禁验证 → 三视角复审收敛
- **目标范围**：`E:\google\workspace\js\js-next` 分支 `feat/backlog-v2-parity-closure`（`main` `d53a13d` → `HEAD` `db49fd6` 及工作区改动）
- **问题统计（发现 → 已修复 / 延后）**：
  - 本轮独立审计新发现：**P0 = 5、P1 = 11、P2 = 10**（否定了 Round 2 报告的直接 `PASS` 结论）
  - 本轮已实施最小完整修复并实测关闭：**P0 = 5/5、P1 = 9/11、P2 = 7/10**
  - 按边界留存 / 延后待决策：**P1 = 2**（`B-P1-2` 赵云线 `id=9` 独立 VIP7 领 31 号法宝入口待产品拍板、已修正原版出处注释；`C-P1-3` 工作区既有 `quests.ts case 53` 按 2026-12-30 产品口径保留，已登记与原版 `rank_templates#10` 差异；另 `C-P1-5` 3 个误导性 Schema 注释已回正，D-05 剩余 12 个 pkl 提取脚本按 v2 §五继续分域独立 PR 推进）
- **最终结论**：**PASS（范围内全部 P0 与代码级 P1 阻塞已修复并经验证收敛；未自动 commit/push）**

---

## 一、本轮发现并修复的实质缺陷总表

### P0 阻断缺陷（5/5 已修复并实测关闭）

| 编号 | 缺陷与原版真源证据 | 根因与影响 | 修复文件与验证 |
| :--- | :--- | :--- | :--- |
| `A-P0-1` | 橙将幻境宝箱产出的 `soul_orange` 与神将任务链终步消耗的四色将魂账本割裂（`device/campaign_drops.json` 9 部完美宝箱合计产出 2,700 橙魂、`device/general_quest_conditions.json#5/#10/#15` 消耗 3000/5000/7000 橙魂、`GeneralQuestUI.cs:270`） | 通用发奖/商店/活动/幻境宝箱将 `soul_*` 写入 `wp7_player_currencies`，而 `hero-systems.ts` 与 `premium-quests.ts` 仅读写 `wp9_hero_souls`，导致幻境与商店产出的紫魂/橙魂完全不可用于缴纳 | `apps/server/src/services/hero-systems.ts`、`apps/server/src/services/premium-quests.ts`；新增 E2E 覆盖幻境 200 橙魂 + 2800 聚魂缴任务 5 归零及通用紫魂 6000 缴明月第 3 步 |
| `C-P0-1` | 首充/新首充第 3~9 档领奖必崩 500（`device/first_recharge_awards.json` 与 `first_recharge_award_news.json` `id=3..9` 解码后 `treasure2_type = -1`、`treasure2_param1 = 1`） | `p97-monetization-events.ts:563` `-1` 为 truthy 放行，`:312` `applyRawRewards` 未过滤 `treasureType <= 0`，调 `resolveTreasureReward(-1, 1)` 抛 500 `INTERNAL_ERROR` | `apps/server/src/services/p97-monetization-events.ts` 双层跳过 `treasureType <= 0`；新增 `first-recharge` `tierId=3, track='news'` 领奖 200 E2E |
| `C-P0-2` | 武将羁绊 `mapWp9GroupBonusParam` 残留未解码翻倍偶数 `2..22` 分支（`device/general_group_bonuss.json` 21 行已解码为 `1..11`，`FormGeneral.cs:665-678` & `Equipment.cs:407-460`） | 新 seed 解码后奇数类型 `1/3/5/7/9/11` 归零，偶数类型张冠李戴（如 `id=20` 物攻 +200 错算为 +200% 防御）；且单测反锚定了错误输出 | `packages/shared/src/formulas/wp9-hero-systems.ts` 按 `Equipment.cs:407-460` 重建 `1..11` 映射；修正 `packages/shared/src/schemas/wp9-hero-systems.test.ts` 锚定真值 |
| `C-P0-3` | 神将录 `bookParamBonus` 残留未解码翻倍偶数 `8/10/12/14/28/30` 分支（`device/general_book_templates.json` 83 行已解码为 `4/5/6/7/14/15`，`FormGeneral.cs:607-626` & `Equipment.cs:407-460`） | 73 条跌入 default 变平直 HP，10 条（`14`=FixedDamage）错算为平直 SPEED | `packages/shared/src/formulas/wp8-progression.ts` 改判 `4/5/6/7/14/15`；在 `packages/shared/src/schemas/wp8-progression.test.ts` 补齐精确真值断言 |
| `C-P0-4` | 活跃度常量残留未解码基数 `ACTIVITY_CHEST_SCORE_CAP = 200` / `ACTIVITY_BASE_LEVEL_RATE = 200`（`device/activity_ranks.json` 4 档 `10/50/80/100`、`device/activity_rewardrates.json` 1..14 级 `rate=100`、`ActivityUI.cs:323-325`） | `scaleActivityReward` 除以 200 导致全等级活跃度轨道奖励减半，且上限停留在 200 | `packages/shared/src/formulas/quests.ts` 均修正为 `100`；同步更新 `packages/shared/src/schemas/quests-mail.test.ts` |

### P1 高优先级缺陷（9 项已修复，2 项按边界留存/待决策）

| 编号 | 状态 | 摘要与修复点 |
| :--- | :--- | :--- |
| `A-P1-1` | **已修复** | `orange-fairy.ts` 补齐跨链开放门禁（`FairySelectUI.cs:428`，锁定链拒绝挑战与领箱）与节点拓扑前置门禁（`CampaignBaseUI.cs:1038-1052`，兼容原版战役 260 拓扑 `1→2→4→3→5`）；`FairySelectUI.tsx` 同步禁用锁定链与未解锁节点按钮；补正反 E2E |
| `A-P1-2` | **已修复** | `FairySelectUI.tsx` 胜利与领箱后触发 `usePlayerStore.getState().fetchState({ silent: true })`；`Wp9HeroGrowthSections.tsx` 监听 `orange-fairy` 弹窗关闭自动刷新 `/api/v1/general-quests` |
| `A-P1-3` | **已修复** | `ensureOrangeFairySchema` 接入 `apps/server/src/db/client.ts` `migrateDatabase`（SQLite/PG）；`orange-fairy.schema.ts` 删除零引用死导出、统一 PG 列类型并补 `REFERENCES players(id) ON DELETE CASCADE`；`routes/orange-fairy.ts` 取消每请求重复 DDL |
| `B-P1-1` | **已修复** | `hero-systems.ts` `grantPremiumGeneralAward` 重复终奖改读 `game-config.json` `growth.duplicateFragments`（`GOD=120`，与 `phase5.ts:202` 统一，不再仅返 1 碎片）；新增 E2E 验证 211 明月仙子重复入账 120 碎片 |
| `B-P1-2` | **注释已修正 · 入口待拍板** | 经 `origin_query.py` 查明 `premium_quests id=9`（`need_treasure=254, need_amount=7` → `artifact 31`）原版真源为 `PremiumUI.cs:6078-6090, 6656-6670`（`checkZiLongFaBao: quest69 == 5 && VIPLEVEL >= 7` 独立领子龙法宝）；已更正 `premium-quests.ts` 张冠李戴注释，保持主线 `totalSteps=5` 契约不破坏，待产品确认独立入口形态后接入 |
| `B-P1-3` | **已修复** | `premium-quests.ts`、`PremiumQuestPanel.tsx` 与 UI 测试统一紫将里程碑描述为「金将及以上（金/红/神，原版紫将及以上）」以对齐 `kit.tsx` 品质标签 |
| `C-P1-1` | **已修复** | `packages/shared/src/formulas/wp8-progression.ts` `currencyForTreasureType` 移除 raw 键 `78`，按解码后 `device/general_star_refresh_costs.json` 真值 `39` 映射为 `'spirit'` 并补单测 |
| `C-P1-2` | **已修复** | `packages/shared/src/formulas/wp9-hero-systems.ts` `calcTrainingSessionExp` 将 `(event?.bonus ?? 0) / 200` 修正为 `/ 100`（`device/training_events.json` 解码后 `100=100%`），并补精确单测 |
| `C-P1-3` | **保留产品口径 · 已备案** | 工作区既有未提交改动 `quests.ts:396-404`（`quests.id=46` `condition_type=53`「爵位达成」）按 2026-12-30 产品口径实现为竞技场前 10 名（`rank <= 10`）；原版 `device/rank_templates.json#10` 实为声望爵位第 10 阶（四等男爵），保留用户未提交口径并如实记录差异 |
| `C-P1-4` | **已修复** | `apps/server/src/services/wp7-shops.ts` `buyMysteryShop` 查找 `specialStock` 兼容发版窗口旧 `mystery:ms-...` → `ms2-...` 买单，并补 E2E 回归 |
| `C-P1-5` | **注释已回正 · 12 脚本延后** | 回正 `battle-parity.schema.ts`、`campaign-parity.schema.ts`、`wp10-equipment-tech.schema.ts` 头部注释为 `raw_assets/_decoded_tables.pkl`；D-05 剩余 12 个直读 pkl 的提取脚本按 v2 §五继续分域独立 PR 治理 |

### P2 修复与简化项（7 项已修复，3 项保留为延后观察）

- **已修复**：
  - `A-P2-1`：`orange-fairy.ts` `MAX_UNITS` 描述修正为「出战人数必须少于{0}人」；`case 2` 支持 `param0 === 0 -> 'hero_main'`；`case 4` 撤回无依据额外收紧的 `playerHasNoCasualty`。
  - `A-P2-2`：`orange-fairy.ts` 导出查询支持传入 `tables` 优先走 `loadOrangeFairySeed(tables)`；`hero-systems.ts` 复用 `soulCounts` 消除循环重复查库、统一 `canonicalizeHeroGid`、补终奖将领 `treasure_type` 守卫；修正 `orange-fairy.ts:24` 与 `routes/heroes-growth.ts:117` 注释。
  - `A-P2-3`：`scripts/extract/build-orange-fairy.py:553` 修正 proto3 `certain` 缺省值为 `False`，修正 `:7` 4×4 阵位注释。
  - `B-P2-1`：`apps/server/src/services/p97-consume-ledger.ts` `recordPlayerConsume` 与 `getPlayerConsumeTotalInTx` 补齐 `spendKind = 'gold'` 过滤。
  - `B-P2-2`：`apps/server/src/routes/premium-quests.ts` 移除无关 `ensureWave6cGuildCitySchema` 与每请求 DDL；`apps/client/src/net/premium-quests-api.ts` 统一调 `POST /premium-quests/claim`。
  - `B-P2-3/4`：`PremiumQuestPanel.tsx` 副标题去歧义；补齐 `premium-quests-unified.test.ts` 旧新闻路由 404、赵云 `id=8` 禁元宝、紫将里程碑并发幂等测试。
  - `C-P2-2/3`：修正 `apps/server/src/services/spirits.ts:456-459` `buy_templates type=6` 失实注释；`tools/extractor/export-practice-exchange.mjs` 补 `manifest.json` 校验、`export-divinity-mine.mjs` 去硬编码绝对路径。
- **保留为延后观察（不扩大本轮范围）**：
  - `C-P2-1`：`ORIGINAL_TREASURE_REWARD_SPECS` 中 26 个 `>99` 的旧 raw 键需待 D-05 剩余 12 个脚本迁移后再统一清理。
  - `C-P2-4`：`wp15-social.ts` 存量 `2000/2002` 头像按 v2 §6.2 决策 4 补充口径暂不自动迁移。
  - `P2-R2-3`：发布 Android APK 前需重建并同步 `apps/client/android/app/src/main/assets/public/` 静态前端资源。

---

## 二、已实测验证门禁（全部串行执行通过）

1. `git diff --check` → **Exit 0**
2. `py_compile scripts/extract/build-orange-fairy.py` + `node --check tools/extractor/export-practice-exchange.mjs` + `node --check tools/extractor/export-divinity-mine.mjs` → **Exit 0**
3. `pnpm --filter @js/shared typecheck` → **Exit 0**
4. `pnpm --filter @js/shared exec vitest run --maxWorkers=10` → **41/41 文件、357/357 用例通过**
5. `pnpm --filter @js/server typecheck` → **Exit 0**
6. `pnpm --filter @js/server exec vitest run --maxWorkers=10`（21 个变更与相关域测试套件，含全部新增 P0/P1 回归用例）→ **21/21 文件、153/153 用例通过**：
   - `orange-fairy-conditions.test.ts`、`orange-fairy.e2e.test.ts`、`orange-quest-chain-parity.e2e.test.ts`、`premium-quests-unified.test.ts`、`p97-wp21-creation-quests.e2e.test.ts`、`quests-mail.test.ts`、`wp7-shops-economy.test.ts`、`p97-monetization-events.e2e.test.ts`、`p97-limited-shops.test.ts`、`wave6a-wp8-alignment.e2e.test.ts`、`wp8-progression.e2e.test.ts`、`wp9-hero-systems.e2e.test.ts`、`consume-ledger-wiring.test.ts`、`wave6a-practice-exchange.e2e.test.ts`、`wave6a-divinity.e2e.test.ts`、`anecdote-elite.e2e.test.ts`、`spirits.e2e.test.ts`、`wp11-pve.test.ts`、`wp12-content.test.ts`、`wp14b-social-events.e2e.test.ts`、`wp15-social.test.ts`
7. `pnpm --filter @js/client typecheck` → **Exit 0**
8. `pnpm --filter @js/client exec vitest run --maxWorkers=10 src/__tests__/orange-quest-ui.test.tsx src/__tests__/wave6c-boss-and-premium-ui.test.tsx src/__tests__/p97-wp21-ui.test.tsx` → **3/3 文件、32/32 用例通过**

### 未验证部分（如实声明）
- 未跑 `@js/server` 与 `@js/client` 全仓无关历史测试套件；
- 未在 PostgreSQL 16 实例或 MuMu 12 真机 / 浏览器中执行端到端在线交互验证（全部服务端单测运行于 SQLite `:memory:`）。
