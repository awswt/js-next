# PARITY-F08 · wp13 种子中 36 张未消费表（8,787 行）逐项核对与处置任务单（P2）

- **来源**：`audit/bugs/2026-12-30-special-old-gameplay-activity-parity-gap-audit.md` §F-08（P2）
- **基线**：`js-next` `main` HEAD `4287106`（已含 `feat/backlog-v2-parity-closure`）
- **建议分支**：`feat/parity-f08-wp13-unused-tables`（可拆 2~3 个 PR，按域归属；本单是**核对/分诊任务单**，默认不直接改玩法经济）
- **原版查证真源**：`js-origin`（`origin_query.py table <表>` 逐表核对字段/取表点/协议；`sem search`/`sem ui` 找旧 UI 引用）
- **预估改动面**：核对报告 + seed/schema 清理或拆分子任务单；不直接改运行逻辑（若某表经核实确属遗漏功能，再单独开对应 F 系列扩展单）
- **产品拍板（2026-12-31）**：① 等 F-03 / F-05 / F-06 合入后收口分诊；② `ADOPT` 只登记并另开任务单排期，不在 P2 内实现；③ `CLEANUP` 直接从 seed、提取脚本与 schema 删除并同步测试（文档保留审计记录）；④ `craft_shop_items`（9 行）并入 F-04 协同评估处理，不单列。详见 [`PARITY-P2-PRODUCT-DECISIONS.md`](./PARITY-P2-PRODUCT-DECISIONS.md) D-F08。

---

## 一、背景与事实（observed）

`data/tables/seed/wp13-guild-nation.json` 共 92 张表，其中 **36 张表（8,787 行）** 在全仓非测试运行时源码（`apps/server/src`、`packages/shared/src`、`apps/client/src`、`scripts`）中 0 引用（仅 `scripts/extract/build-wp13-guild.py` 的提取清单出现）：

> 核对方法：`git grep -l <table_name>` / camelCase 变体（排除 `__tests__` 与 `scripts/extract`），再逐表用 `origin_query.py table <表>` 确认旧客户端是否有取表/引用。

| # | 表 | 行数 | 初判分类 | 旧客户端证据 / 已知关联 |
| ---: | --- | ---: | --- | --- |
| 1 | `assault_shop_items` | 4,653 | **A 已确认需接入** | `AssaultShopUI.cs`（`cs_assault_shop_buy` / `0x71B`）→ **F-03 任务单** |
| 2 | `rescue_shop_items` | 3,114 | **A 已确认需接入** | `RescueUI.cs:899` `cs_rescue_shop_buy` → **F-05 任务单** |
| 3 | `rescue_user_armys` | 184 | **A 需核对** | `RescureFormationUI`/`RescueUI` 相关（待核 `origin_query.py code Rescue`）→ F-05 |
| 4 | `rescue_bonus_templates` | 40 | **A 已确认需接入** | `RescueUI.cs` / `RescureFormationUI.cs` → F-05 |
| 5 | `rescue_daily_bonuss` | 9 | **A 已确认需接入** | `RescueUI.cs:783` `cs_rescue_daily_bonus_get` → F-05 |
| 6 | `rescue_refresh_levelup_chances` | 10 | **A 已确认需接入** | `cs_rescue_quest_refresh/buy` 相关 → F-05 |
| 7 | `rescue_resource_templates` | 4 | **A 已确认需接入** | `RescueUI.cs:1181` `cs_rescue_resource_exchange` → F-05 |
| 8 | `rescue_settingss` | 1 | **A 已确认需接入** | `RescueUI.cs`（免费次数/金币参数）→ F-05 |
| 9 | `nation_rank_chests` | 7 | **A 已确认需接入** | `FameHallUI.cs:243` → **F-06 任务单**（国家荣耀抽卡） |
| 10 | `nation_rank_chest_items` | 136 | **A 已确认需接入** | `FameHallUI.cs:254` → F-06 |
| 11 | `nation_fame_remove_costs` | 10 | **A 已确认需接入** | `FameHallUI.cs:708` → F-06 |
| 12 | `nation_kill_bonuss` | 21 | **A 需核对** | 旧客户端无直接引用；`NationEventUI.cs`/`NationDailyQuestUI.cs` 提到 `nation_kill` → F-06 子任务 A |
| 13 | `nation_event_bonuss` | 20 | **A 已确认需接入** | 旧客户端 `NationEventUI.cs` 引用 → F-06 |
| 14 | `nation_event_specials` | 11 | **A 已确认需接入** | `CrossNation.cs` 引用 → F-06 |
| 15 | `nation_card_sets` | 5 | **A 已确认需接入** | `NationCardMakeUI.cs` / `NationUI.cs` 引用 → F-06 |
| 16 | `ladder_stamina_recovers` | 12 | **A 需核对** | `LadderUI.cs` / `RootUI.cs` 引用 `ladder_stamina_recover`（天梯体力恢复）→ 待核对后决定是否接入 `wp13` ladder |
| 17 | `craftworld_bet_choices` | 36 | **A 需核对** | `BetUI.cs` / `CraftWorldBet.cs` / `LoginUI.cs` / `RootUI.cs` 引用 `craftworld_bet_choice`；新版竞猜已用独立 `wave7-craft-bet.json`，需核对是否等价或需迁移 |
| 18 | `craft_shop_items` | 9 | **A 需核对** | 旧 `ShopUI.cs` 出现 `craft_shop` 关键字（需 `Read` 单方法确认是否同表） |
| 19 | `brawl_win_spiritbonuss` | 29 | B 待核对 | 旧客户端无直接引用，属大乱斗灵兽奖励参数；当前 `brawl_win_bonuss` 已接入，需核对是否应叠加 |
| 20 | `brawl_streak_spiritbonuss` | 33 | B 待核对 | 同上（连胜灵兽奖励） |
| 21 | `brawl_break_bonuss` | 25 | B 待核对 | 大乱斗击破奖励 |
| 22 | `ladder_bonusrank_bonuss` | 50 | B 待核对 | 天梯名次奖励（旧客户端无直接引用） |
| 23 | `ladder_match_types` | 80 | B 待核对 | 天梯匹配类型配置 |
| 24 | `craft_bonuss` | 42 | B 待核对 | 跨服争霸打造奖励表（旧客户端无直接引用） |
| 25 | `craftworld_bet_bonuss` | 30 | B 待核对 | 竞猜奖励表（新版 `wave7-craft-bet` 是否有等价配置需对照） |
| 26 | `craftworld_bet_point_params` | 15 | B 待核对 | 竞猜积分参数（同上） |
| 27 | `guild_shops` | 8 | B 待核对 | 旧客户端无直接引用；若为军团商店配置则属未接入 |
| 28 | `guild_shop_bonuss` | 62 | B 待核对 | 军团商店奖励 |
| 29 | `guild_salary_mods` | 5 | B 待核对 | 军团俸禄修正 |
| 30 | `guild_reputations` | 10 | B 待核对 | 军团声望 |
| 31 | `guild_war_bonuss` | 10 | B 待核对 | 军团战奖励 |
| 32 | `guild_babges` | 10 | B 待核对 | 军团徽章（拼写 babges 原表如此） |
| 33 | `guild_classs` | 5 | B 待核对 | 军团职位/等级 |
| 34 | `guild_message_types` | 8 | B 待核对 | 军团消息类型 |
| 35 | `bonus_templates` | 6 | B 待核对 | 通用奖励模板 |
| 36 | `bonuslists` | 77 | B 待核对 | 通用奖励列表 |

- 行数合计：8,787（与报告一致）。
- F 系列中已被其他任务单接管的表：`assault_shop_items`(F-03)、rescue 7 张(F-05)、nation 7 张(F-06)、`ladder_stamina_recovers`/`brawl_*`/`craft*`/`guild*` 等由本单先核对再拆分。

---

## 二、核对协议（每个表必须产出一条结论）

对 36 张表逐张执行并记录（结果写回本单附录或单独 `docs/plans/F08-...-TRIAGE.md`）：

1. **旧客户端取证**：`origin_query.py table <表>`（取表调用点 / 包装类 / 字段）+（必要时）`sem search <表中文/拼音>`、`Read` 单方法 ≤150 行；
2. **原版语义归类**：属于哪类旧系统（配置参数 / 奖励池 / 商店 / 概率 / 文案），是否在 device 与 apk 有差异（`table <表> --diff`）；
3. **新版归属判定**（四选一）：
   - `ADOPT`：确认是未接入玩法/子系统 → 拆对应落地任务单（引用 F-03/05/06 或新建）；
   - `EQUIVALENT`：已被现有实现等价覆盖（需给出覆盖代码位置与对比证据）→ 保持现状，文档记录；
   - `CLEANUP`：旧版也无效/废弃/仅客户端 0 引用且无经济功能的死表 → 从 `wp13-guild-nation.json` 与 `build-wp13-guild.py` 清理（同步 schema length 断言）；
   - `DEFER`：语义不清或依赖服务端规则 → 列入「待产品/抓包确认」清单，不删不改。
4. 输出每张表的「结论 + 证据（文件:行号/命令输出摘要）+ 处置动作」。

---

## 三、逐域核对要点（开工前即可做的初步判断）

### 3.1 已被 F-03 / F-05 / F-06 覆盖（15 张，剩余 21 张待本单核对）

`assault_shop_items`（1 张，F-03）；rescue 7 张（F-05）；nation 7 张（F-06）；共 **15 张**可直接在对应任务单里闭环，本单只需标记 `ADOPT→对应单` 并在清理时注意不要误删，对其余 **21 张**表执行逐表分诊。

### 3.2 天梯域（3 张）

- `ladder_stamina_recovers`：`LadderUI.cs` / `RootUI.cs` 有旧引用（体力恢复间隔/上限），核对 `wp13` 的 `getLadderState` 是否硬编码了恢复逻辑；如硬编码且数值不一致 → 改为按表驱动（`ladder_daily_challenge_bounss`、`ladder_ranking_bonuss` 已在用，可对照）。
- `ladder_bonusrank_bonuss`、`ladder_match_types`：旧客户端无字面引用；`Read` `LadderUI.cs` / `LadderRankingsUI.cs` 与 pbdata `CSCrossLadder*` 字段确认是否服务端使用 → 若确认无客户端证据且 `wp13` 简化实现可覆盖 → `EQUIVALENT` 或 `DEFER`。

### 3.3 大乱斗域（3 张）

- 对比 `wp13-guild-nation.ts` 现有 `brawlWinRewards` / `brawlStreakRewards` / `brawlRankRewards`（`services/wp13-guild-nation.ts:3291-3293` 附近）与 3 张 `*_spiritbonuss` 表字段：若字段包含灵兽经验/宠物奖励而现有实现只发铜钱/灵气 → 补齐为 `ADOPT`（小任务）；若字段只是旧版废弃字段 → `CLEANUP`。

### 3.4 跨服争霸打造 / 竞猜（5 张）

- `craft_bonuss`、`craft_shop_items`、`craftworld_bet_bonuss`、`craftworld_bet_choices`、`craftworld_bet_point_params`：
  - 新版 `wave7-craft-bet.ts` 使用 `data/tables/seed/wave7-craft-bet.json`（`loadCraftBetSeed`），字段与 wp13 表不同源；核对 `wave7-craft-bet.json` 是否已覆盖 `choices/bonuss/point_params` 的语义（可能由 T7-D3 重写等价规则）→ `EQUIVALENT` 或 `DEFER`；
  - `craft_shop_items`（9 行）已实测前 8 行为 `treasure_type=54, param0=7/263/.../1799, param1=43, cost=1200`（与 F-04 `hero_shops` 售卖同批特殊宝石），第 9 行为 `treasure_type=88, cost=600`；已拍板（2026-12-31）：并入 F-04 协同评估处理，不单列。

### 3.5 军团域（8 张）

- `guild_shops` / `guild_shop_bonuss` / `guild_salary_mods` / `guild_reputations` / `guild_war_bonuss` / `guild_babges` / `guild_classs` / `guild_message_types`：
  - 旧客户端 `GuildUI_3.cs` 未出现这些表名（无显式 UI 证据），但表内容属军团经济配置（商店 / 俸禄 / 声望 / 帮战奖励）；
  - 核对 `wave6c` 军团实现（`wave6c-guild-boss/tree/lottery`、`wp13` 军团任务/科技/捐献）是否已用别的种子或常量替代；如确属缺失且旧版有对应功能（通过 `GuildUI_3.cs` / pbdata 协议搜索）再拆「军团商店/俸禄」落地单；否则 `DEFER`（标注「旧版无客户端证据，疑似残留配置」）。

### 3.6 通用（2 张）

- `bonus_templates`（6 行）、`bonuslists`（77 行）：奖励展示模板/列表，核对是否被新 UI 静态数据替代 → 预计 `CLEANUP` 或 `EQUIVALENT`。

---

## 四、交付物与验收

1. **交付物 1**：本单末尾（或独立 `docs/plans/F08-WP13-UNUSED-TABLES-TRIAGE.md`）附「36 张表结论表」：列 = 表 / 行数 / 旧客户端证据（`origin_query` 输出摘要）/ 判定（ADOPT/EQUIVALENT/CLEANUP/DEFER）/ 动作（子任务单链接或清理 PR）。
2. **交付物 2**：如执行 `CLEANUP`：从 `data/tables/seed/wp13-guild-nation.json`、`scripts/extract/build-wp13-guild.py`、`packages/shared/src/schemas/wp13-guild-nation.schema.ts` 移除对应表/字段，重新生成并确认 `wp13-guild-nation` schema 测试与 e2e 全绿；`meta.tableCounts` 与 `tableCounts` 断言同步更新。
3. **交付物 3**：如产出 `ADOPT` 子任务：新建对应 `PARITY-F08x-*-TASK-LIST.md` 并更新本单索引 `PARITY-GAP-AUDIT-PLANS-INDEX.md`。
4. 验收：36 张表 100% 有结论，不允许「未核实即删除」；每张 `CLEANUP`/`EQUIVALENT` 必须附原版/新版证据；门禁按三包串行 `typecheck` + `vitest run`。

---

## 五、实施步骤（建议）

1. 先登记 F-03/F-05/F-06 已认领的 15 张，避免重复处理，对其余 21 张按域分诊；
2. 按域依次核对：天梯 → 大乱斗 → 打造/竞猜 → 军团 → 通用（每域 1 次 PR / 1 段核对记录）；
3. 对 `ADOPT` 项按优先级再排后续单；对 `CLEANUP` 项集中清理并回归 schema 行数断言；
4. 最终把结论回写本单「附录：结论表」并汇报。

> 分诊结论已产出：见 [F08-WP13-UNUSED-TABLES-TRIAGE.md](./F08-WP13-UNUSED-TABLES-TRIAGE.md)（36 张全量结论：`EQUIVALENT` 16 / `ADOPT` 3 / `DEFER` 17 / `CLEANUP` 0；3 张 `ADOPT` 已分别建单 `PARITY-F08a/b/c`）。
