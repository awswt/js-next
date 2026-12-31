# F-08 WP13 未消费表 36 张全量分诊结论表

> 生成日期：2026-12-31
> 分支：`feat/parity-f08-wp13-unused-tables`
> 依据：`docs/plans/PARITY-P2-PRODUCT-DECISIONS.md`（D-F08 拍板）与 `docs/plans/PARITY-F08-WP13-UNUSED-TABLES-TASK-LIST.md`
> 范围：`data/tables/seed/wp13-guild-nation.json`（共 92 张表 / 35,153 行）中 F-08 列出的 **36 张表 / 8,787 行**（15 张已认领 8,225 行 + 21 张待分诊 562 行）。
> 原则：全程通过 `origin_query.py` 只读检索原版客户端与表真值；严禁未核实即删除；`ADOPT` 仅登记并另开任务单，不在 P2 内实现；`CLEANUP` 仅删除确凿证实废弃、0 客户端引用且无经济功能的死表；`craft_shop_items` 按 D-F08 并入 F-04 珍宝阁协同评估。

## 一、判定统计总览

| 分组 | 表数 | 行数 | `EQUIVALENT` | `ADOPT` | `DEFER` | `CLEANUP` |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| 已认领（F-03 / F-05 / F-06） | 15 | 8,225 | 12（8,009 行） | 0（0 行） | 3（216 行） | 0（0 行） |
| 剩余待分诊（5 域） | 21 | 562 | 4（86 行） | 3（97 行） | 14（379 行） | 0（0 行） |
| **合计** | **36** | **8,787** | **16（8,095 行）** | **3（97 行）** | **17（595 行）** | **0（0 行）** |

关键说明：

- **0 张执行 `CLEANUP`**：其余 14 张未接入表虽在原版客户端无取表调用，但均含有明确的货币、道具、掉落或奖励数值配置（且仅能检索到客户端反编译代码，无法排除原版服务端消费），因此按“确凿证实无经济功能且已废弃才删除”的红线全部判 `DEFER` 保留不删；本单不改动 `scripts/extract/build-wp13-guild.py`、`data/tables/seed/wp13-guild-nation.json` 与 `packages/shared/src/schemas/wp13-guild-nation.schema.ts`。
- **3 张 `ADOPT` 另开任务单**（不在 P2 内实现）：
  - `ladder_stamina_recovers`（12 行）→ [PARITY-F08a-LADDER-STAMINA-RECOVERY-TASK-LIST.md](./PARITY-F08a-LADDER-STAMINA-RECOVERY-TASK-LIST.md)
  - `guild_message_types`（8 行）→ [PARITY-F08b-GUILD-MESSAGE-TYPES-TASK-LIST.md](./PARITY-F08b-GUILD-MESSAGE-TYPES-TASK-LIST.md)
  - `bonuslists`（77 行）→ [PARITY-F08c-BONUSLISTS-UI-TASK-LIST.md](./PARITY-F08c-BONUSLISTS-UI-TASK-LIST.md)
- **3 张已认领表核查出仍未接服务端消费**（不可误删，如实标 `DEFER`）：
  - F-05：`rescue_user_armys`（184 行）—— 0 业务服务消费，仅 schema 锁定行数。
  - F-06：`nation_kill_bonuss`（21 行）、`nation_event_specials`（11 行）—— 仅共享纯公式 + 单测，无服务端调用点（已在 `docs/TECHNICAL-DEBT.md:54-55` 登记 `TD-SRV-011` / `TD-SRV-012` `DEFERRED`）。
- **`craft_shop_items`（9 行）并入 F-04 协同评估**：判 `DEFER`，不单列、不清理、不在本单实现（详情见第三节）。

## 二、36 张表完整结论表

### 2.1 已认领表核对（15 张 / 8,225 行）

| # | 表名 | 行数 | 域 | 旧客户端证据 | 新版现状（`git grep` 源码，不含测试） | 判定 | 动作 |
| ---: | --- | ---: | --- | --- | --- | --- | --- |
| 1 | `assault_shop_items` | 4,653 | F-03 征战商店 | 原版突袭商店（F-03 已核） | 已接入独立种子 `data/tables/seed/assault-shop-items.json`（`apps/server/src/services/wp13-assault-shop.ts`、`apps/server/src/db/wp13-assault-shop.schema.ts`、`packages/shared/src/formulas/wp13-assault-shop.ts`、`apps/server/src/routes/wp13-guild-nation.ts:41`、`Wp13AssaultShopPanel.tsx`） | `EQUIVALENT` | 保持现状；wp13 内保留未解码 ZigZag 旧副本，建议后续专项去重 |
| 2 | `rescue_shop_items` | 3,114 | F-05 驰援 | `RescueUI.cs` / `RescureFormationUI.cs`（F-05 已核） | 已消费：`apps/server/src/services/wp13-guild-nation.ts:5192,5766`、`packages/shared/src/formulas/wp13-rescue.ts:128` | `EQUIVALENT` | F-05 已闭环，保持现状 |
| 3 | `rescue_user_armys` | 184 | F-05 驰援 | `RescureFormationUI.cs:55,72,1134`（见 `PARITY-F05-RESCUE-TASK-LIST.md:33,124`） | **0 业务服务消费**，仅 `packages/shared/src/schemas/wp13-guild-nation.schema.ts:1011,1072` 锁定行数与 row schema | `DEFER` | 保留不删；随 F-05 待确认是否接入驰援敌方阵列 |
| 4 | `rescue_bonus_templates` | 40 | F-05 驰援 | `RescueUI.cs:812,1093`、`RescureFormationUI.cs:1049` | 已消费：`wp13-guild-nation.ts:5159,5300`、`wp13-rescue.ts:175,185` | `EQUIVALENT` | F-05 已闭环，保持现状 |
| 5 | `rescue_daily_bonuss` | 9 | F-05 驰援 | F-05 已核 | 已消费：`wp13-guild-nation.ts:5218,5724`、`wp13-rescue.ts:296` | `EQUIVALENT` | F-05 已闭环，保持现状 |
| 6 | `rescue_refresh_levelup_chances` | 10 | F-05 驰援 | F-05 已核 | 已消费：`wp13-guild-nation.ts:5555`、`wp13-rescue.ts:203` | `EQUIVALENT` | F-05 已闭环，保持现状 |
| 7 | `rescue_resource_templates` | 4 | F-05 驰援 | F-05 已核 | 已消费：`wp13-guild-nation.ts:5158,5297,5364,5468,5603,5839` | `EQUIVALENT` | F-05 已闭环，保持现状 |
| 8 | `rescue_settingss` | 1 | F-05 驰援 | F-05 已核 | 已消费：`wp13-guild-nation.ts:5427,5524,5661`、`wp13-rescue.ts:102` | `EQUIVALENT` | F-05 已闭环，保持现状 |
| 9 | `nation_rank_chests` | 7 | F-06 国战 | F-06 已核 | 已消费：`apps/server/src/services/wp13-nation-subsystems.ts:199,288` | `EQUIVALENT` | F-06 已闭环，保持现状 |
| 10 | `nation_rank_chest_items` | 136 | F-06 国战 | F-06 已核 | 已消费：`wp13-nation-subsystems.ts:190,319` | `EQUIVALENT` | F-06 已闭环，保持现状 |
| 11 | `nation_fame_remove_costs` | 10 | F-06 国战 | F-06 已核 | 已消费：`wp13-nation-subsystems.ts:235,402` | `EQUIVALENT` | F-06 已闭环，保持现状 |
| 12 | `nation_kill_bonuss` | 21 | F-06 国战 | `NationDailyQuestUI.cs:185-242`（见 `TECHNICAL-DEBT.md:54`） | **仅纯公式 + 单测**：`packages/shared/src/formulas/wp13-nation-rewards.ts:100` `resolveNationKillBonus`，无服务端调用点 | `DEFER` | 保留不删；沿用 `TD-SRV-011` 后续接入日结排行结算 |
| 13 | `nation_event_bonuss` | 20 | F-06 国战 | F-06 已核 | 已消费：`wp13-guild-nation.ts:2467`、`wp13-nation-rewards.ts:40,72` | `EQUIVALENT` | F-06 已闭环，保持现状 |
| 14 | `nation_event_specials` | 11 | F-06 国战 | F-06 已核 | **仅纯公式 + 单测**：`wp13-nation-rewards.ts:123` `resolveNationEventSpecial`，无服务端调用点 | `DEFER` | 保留不删；沿用 `TD-SRV-012` 后续随阶段奖一并接入 |
| 15 | `nation_card_sets` | 5 | F-06 国战 | F-06 已核 | 已消费：`wp13-guild-nation.ts:2186,2193`、`wp13-nation-rewards.ts:144,164` | `EQUIVALENT` | F-06 已闭环，保持现状 |

### 2.2 剩余未消费表分诊（21 张 / 562 行）

| # | 表名 | 行数 | 域 | 旧客户端证据（`origin_query.py`） | 新版现状 | 判定 | 动作 |
| ---: | --- | ---: | --- | --- | --- | --- | --- |
| 16 | `ladder_stamina_recovers` | 12 | 天梯 | `device=apk=12`，`day` 4..15 全部 `stamina_recover=15`（均 `uint/T` 无 ZigZag）；**2 处取表**：`LadderUI.cs:494`、`RootUI.cs:2344`（配合 `SCCrossLadderRefreshFive_0x751`，`LadderUI.cs:879`、`RootUI.cs:176`） | `packages/shared/src/formulas/wp13-guild-nation.ts:557` 已导出 `ladderStaminaRecovery()` 但**全仓 0 调用**；`wp13-guild-nation.ts:3016,3078,3092` 未接体力恢复 | `ADOPT` | 新建任务单 `PARITY-F08a-LADDER-STAMINA-RECOVERY-TASK-LIST.md`，不在 P2 内实现 |
| 17 | `ladder_bonusrank_bonuss` | 50 | 天梯 | `device=50 apk=10`（新增 40 行 id 11..50，`treasure_type=91` 神性等）；id 1..10 发 `treasure_type=99` 神赐（`ladder_gift` 密店表缺失）；0 代码/proto 命中 | 0 消费 | `DEFER` | 保留不删；依赖缺失的 `ladder_gift` 与服务端奖励段排名结算规则确认 |
| 18 | `ladder_match_types` | 80 | 天梯 | `device=80 apk=40`（`ladderid` 1..4 各 20 场，`match_type` 1:43 / 2:37）；0 代码/proto 命中 | 0 消费 | `DEFER` | 保留不删；纯服务端赛程编排表，待抓包/策划确认 `match_type` 枚举 |
| 19 | `brawl_win_spiritbonuss` | 29 | 大乱斗 | `device=apk=29`，`win` 附加龙珠 `bonus_type` 48..51（虬/蛟/青/黑龙珠）；0 代码/proto 命中 | `wp13-guild-nation.ts:3441,3531,3657` 仅调 `brawlWinRewards` 发铜钱+声望，未发龙珠 | `DEFER` | 保留不删；有明确经济价值（五阶灵兽龙珠），需产品确认是否叠加发放；注意 wp13 副本 `id/param1` 为未解码 ZigZag |
| 20 | `brawl_streak_spiritbonuss` | 33 | 大乱斗 | `device=apk=33`，`streak` 6.. 附加龙珠 `bonus_type` 48..51；0 代码/proto 命中 | `wp13-guild-nation.ts:3442,3659` 仅调 `brawlStreakRewards` 发铜钱+声望 | `DEFER` | 保留不删；同 `brawl_win_spiritbonuss`，待产品确认经济口径 |
| 21 | `brawl_break_bonuss` | 25 | 大乱斗 | `device=apk=25`，含占位 `{}` / `{"id":1}`，id 2..24 含 `fame` 20..1200、`money` 400..50000；0 代码/proto 命中 | 0 消费 | `DEFER` | 保留不删；疑似终结连胜奖励，缺触发条件/抓包证据，待确认 |
| 22 | `craft_bonuss` | 42 | 争霸打造 | `device=apk=42`，`type` 1:12/2:12/3:6/4:6/5:6，含 `reputation`/`money`/`diamond`/`fruit4`/`fruit5`/`craft_point`/`team`/`turn`；0 代码/proto 命中 | 0 消费；关联缺失 `craft_bonus_special`/`craft_bonus_special_loop` | `DEFER` | 保留不删；纯服务端争霸赛发奖表，待 `type` 枚举与赛事结算规则确认 |
| 23 | `craft_shop_items` | 9 | 争霸商店 | `device=apk=9`，前 8 行 `cost=1200, treasure_type=54, param0=7/263/519/775/1031/1287/1543/1799, param1=43, quality=5`（特殊宝石），第 9 行 `cost=600, treasure_type=88, param1=1, quality=5`（天工宝具）；`sem table` 0 取表，但 `code craft_shop` 命中 `ShopUI.cs:335,874,878,881`（`cs_craft_shop_buy` 端口 978=0x3D2） | `apps/server/src/services/hero-treasure.ts:68-73,245` 仅加载 `hero_shops` 100 行且校验 `treasureType === HERO_TREASURE_TREASURE_TYPE`（54），不含 id 9（88 天工宝具）与 `craft_point` 货币口径 | `DEFER` | **按 D-F08 并入 F-04 珍宝阁协同评估**，不单列、不删、不在本单实现（详见第三节） |
| 24 | `craftworld_bet_bonuss` | 30 | 争霸竞猜 | `device=apk=30`，rank 1..15 各 2 行（`treasure_type=60` 符石、`61` 金钻 5000..500）；0 代码命中 | 实测 `zz_dec(treasure_type, param0, param1)` 后与 `data/tables/seed/wave7-craft-bet.json` `betBonusRows`（30 行）**30/30 一致**；已由 `apps/server/src/services/wave7-craft-bet.ts:70,191,452` 消费 | `EQUIVALENT` | 保留现状；wp13 内为未解码 ZigZag 重复副本，后续可专项去重 |
| 25 | `craftworld_bet_choices` | 36 | 争霸竞猜 | `device=apk=36`，`idcraftworld_bet` 1:1/2:6/4:8/5:8/6:8/7:4/8:1；`sem table` 0 取表（`LoginUI.cs:1918`、`RootUI.cs:2805` 为动态协议 `db_server_craftworld_bet_choice`） | 已由 `wave7-craft-bet.json` 覆盖：`bet4`（1..8）、`bet5`（2,115,271,1204,1205,1208,1220,3004）、`bet6`（4,5,8,10,13,16,17,18）集合一致，`bet1`/`bet8` 由动态淘汰赛与 `bet8ScoreOptions` 覆盖，`bet2`/`bet7` 置 `enabled: false` | `EQUIVALENT` | 保留现状，文档记录 |
| 26 | `craftworld_bet_point_params` | 15 | 争霸竞猜 | `device=apk=15`，rank 1..15 `top` 3000..500、`adjust` 0.3..0.1；0 代码命中 | 实测 `zz_dec(rank)` 后与 `wave7-craft-bet.json` `betPointParams`（15 行）**15/15 一致**；已由 `wave7-craft-bet.ts:80,438,707,712` 消费 | `EQUIVALENT` | 保留现状；注：`wave7-craft-bet.test.ts:38-51` 测试夹具与 seed 数值略异（rank 3=2200 vs 2400），本单不改无关测试 |
| 27 | `guild_shops` | 8 | 军团 | `device=apk=8`，金吒/木吒/龙须虎/黄天化/雷震子/杨戬增援包及轩辕坟白银/黄金包，`contribution_cost` 1000..8000；0 代码/proto 命中 | 0 消费（`wave6c-guild-*.ts` 与 `wp13-guild-nation.ts` 均无军团商店） | `DEFER` | 保留不删；含明确经济配置，待确认是否启用军团商店 |
| 28 | `guild_shop_bonuss` | 62 | 军团 | `device=apk=62`，`post_load()` 已 `Global.Remove("guild_shop_bonus")` 并入 `_guild_shop.m_bonuses`；0 代码命中 | 0 消费 | `DEFER` | 保留不删；随 `guild_shops` 一并待确认 |
| 29 | `guild_salary_mods` | 5 | 军团 | `device=apk=5`，`guild_rank_requirement` 1/3/13/33/73、`salary_mod` 40/35/30/20/10；0 代码/proto 命中 | 0 消费 | `DEFER` | 保留不删；疑似服务端军团俸禄/排行福利表，待确认 |
| 30 | `guild_reputations` | 10 | 军团 | `device=apk=10`，`rep_diff` -40..999999999 对应 `rep_win` 10..1、`rep_lose` 0..-10；0 代码/proto 命中 | 0 消费 | `DEFER` | 保留不删；疑似军团战声望差结算表，随军团战待确认 |
| 31 | `guild_war_bonuss` | 10 | 军团 | `device=apk=10`，id 1..5 胜场 count=2、id 6..10 count=1，含 `treasure_type` 15/16/17/9/10；proto 0 命中，`FormationUI.cs:1911,3201,3459` 有 `substate == "guild_war"` | 0 消费 | `DEFER` | 保留不删；随军团战体系待确认；注意 wp13 副本 `count` 为未解码 ZigZag |
| 32 | `guild_babges` | 10 | 军团 | `device=apk=10`，level 1..10，`member_increase=5`、`upgrade_cost` 100..50000、`contribution` 1500..50000；0 代码/proto 命中（含 `guild_badge`） | 0 消费；新版人数上限为公式 `min(60, 20+level*2)` | `DEFER` | 保留不删；待产品确认是否启用军团徽章扩容 |
| 33 | `guild_classs` | 5 | 军团 | `device=apk=5`，id 0..4（普通成员/空/精英/官员/盟主权限布尔列：`request_approve`、`kick_class_0/2/3`、`set_class_3`、`babge_mark`、`tech_emergent`、`declare_war`、`start_raid`）；0 代码命中 | `packages/shared/src/formulas/wp13-guild-nation.ts:226` `guildMemberCan()` 已硬编码 `LEADER`/`OFFICER`/`ELITE`/`MEMBER` 权限矩阵 | `EQUIVALENT` | 保留现状；权限语义已等价覆盖（细粒度列如 `kick_class_3`/`babge_mark`/`tech_emergent` 存在合理简化，文档记录） |
| 34 | `guild_message_types` | 8 | 军团 | `device=apk=8`，id 1..8（`guild_create`/`member_join`/`member_leave`/`guild_class_change`/`guild_levelup`/`guild_master_resign`/`guild_donate`/`guild_lottery`）；**1 处取表**：`Character.cs:2067` `addGuildMessage`（另 `GuildUI_3.cs:1243,1545,2085` 与 `Character.cs:2092,2131` 调用） | `wp13-guild-nation.ts` 中 0 命中 `guildMessage`/`guild_messages`/`guild_message_types` | `ADOPT` | 新建任务单 `PARITY-F08b-GUILD-MESSAGE-TYPES-TASK-LIST.md`，不在 P2 内实现 |
| 35 | `bonus_templates` | 6 | 通用 | `device=apk=6`，id 1..5 `type=1, sub_type="40"`（钱币 100000、紫魂 300、银采石镐 20、宝石碎片 300、战魂 100），id 6 `type=1, sub_type="60"`（黑龙珠 3）；`sem table` 0 取表、`proto` 0 命中、`code "sub_type"` 0 命中、`code "bonus_template"` 120 命中除反序列化壳外均为 `rescue_bonus_template`；另 `texts` 存在 `id=34007`（“当主角等级达到40级后即可领取。”，0 直接调用） | 0 消费 | `DEFER` | 保留不删；虽客户端 0 业务引用，但含真实经济奖励数值且疑似服务端/下线 40/60 级奖励模板，无法确凿证实无经济功能 |
| 36 | `bonuslists` | 77 | 通用 | `device=apk=77`，`type` 1:10/2:20/3:14/4:19/5:14（富文本奖励说明文案）；**5 处取表**：`BonusListUI.cs:194,224,249,273`（`makelist_brawl` type1/2、`makelist_arena` type3、`makelist_convoy` type4、`makelist_pointrace` type5）、`PointracePhoneLeftUI.cs:113`（type5） | `apps/client/src` 中 0 命中 `bonuslists` | `ADOPT` | 新建任务单 `PARITY-F08c-BONUSLISTS-UI-TASK-LIST.md`，不在 P2 内实现 |

## 三、`craft_shop_items` 与 F-04 珍宝阁协同评估记录

- 原版表（`device=apk=9`）：
  - 前 8 行（`id` 1..8）：`cost=1200, treasure_type=54`（特殊宝石）、`param0=7/263/519/775/1031/1287/1543/1799`、`param1=43`、`quality=5`；
  - 第 9 行（`id` 9）：`cost=600, treasure_type=88`（天工宝具 `amulet_forge_tool`）、`param1=1`、`quality=5`。
- 原版客户端协议：`ShopUI.cs:335,874,878,881` 调用 `cs_craft_shop_buy`（端口 978=0x3D2）；`sem table` 0 取表（商品列表由服务端下发）。
- 新版 F-04（`apps/server/src/services/hero-treasure.ts`）覆盖范围：
  - 仅加载 `wp13-guild-nation.json` 的 `hero_shops`（100 行，不含 `treasure_type=88`）；
  - 购买校验强制要求 `row.treasureType === HERO_TREASURE_TREASURE_TYPE`（54）（`hero-treasure.ts:245`）；
  - 货币体系未接入 `craft_point`（跨服争霸积分）与天工宝具发放。
- 结论：按 D-F08 拍板，**不单列新单、不擅自删除 `craft_shop_items`、不在 P2 实现**，留待 F-04 后续迭代一并评估（重点确认：前 8 行特殊宝石是否已在珍宝阁等价在售，第 9 行天工宝具 `treasure_type=88` 与 `craft_point` 是否需要补接或替代）。

## 四、意外发现：`wp13-guild-nation.json` 未解码 ZigZag 副本清单

本次交叉核对实测发现，`scripts/extract/build-wp13-guild.py` 的 `ZIGZAG_ENCODED_FIELDS` 仅配置了 `hero_shops` 与 8 张 `nation_*` 表，其余多张表在 `wp13-guild-nation.json` 中保留了 `_decoded_tables.pkl` 未解码 ZigZag 原始值（不影响本单 `DEFER`/`EQUIVALENT` 判定，但**任何后续 `ADOPT`/启用前必须核对 `origin_query.py` 解码真值**）：

| 表名 | wp13 种子原始样本 | 解码后真值（`origin_query.py` / 独立种子） |
| --- | --- | --- |
| `assault_shop_items` | `param0: 72, param1: 2, treasure_type: 72` | 独立种子 `assault-shop-items.json` 已解码（F-03 在用） |
| `craftworld_bet_bonuss` | `treasure_type: 120/122, param0: 90, param1: 4/10000` | `wave7-craft-bet.json` `betBonusRows`：`60/61, 45, 2/5000`（30/30 一致） |
| `craftworld_bet_point_params` | `rank: 30/28/26` | `wave7-craft-bet.json` `betPointParams`：`rank: 15/14/13`（15/15 一致） |
| `craft_shop_items` | `treasure_type: 108/176, param0: 14/526, param1: 86/2` | `54/88, 7/263, 43/1` |
| `brawl_win_spiritbonuss` | `id: 2/4, param1: 2` | `id: 1/2, param1: 1` |
| `guild_war_bonuss` | `count: 4` | `count: 2` |

注：`ladder_stamina_recovers`（`day`、`stamina_recover` 均为 `uint/T`）无 ZigZag，wp13 与 device 一致（均 15）。另：未改动前重跑 `build-wp13-guild.py` 与 `data/tables/seed/wp13-guild-nation.json` 对比 `json-equal: True`，字节差 78（5,567,437 vs 5,567,515）仅整值 float `.0` 格式差异。

## 五、未修改文件与验证说明

- 因 `CLEANUP = 0`，未修改 `scripts/extract/build-wp13-guild.py`、`data/tables/seed/wp13-guild-nation.json`、`packages/shared/src/schemas/wp13-guild-nation.schema.ts`、`packages/shared/src/schemas/wp13-guild-nation.test.ts` 及任何运行时代码/总账文件。
- `origin_query.py` 调用统计（剔除 `*_clean.txt` 去重副本后）：`table` 108 次、`code` 56 次、`sem` 22 次、`proto` 16 次、`text` 2 次，合计 **204 次**有效输出记录（覆盖全部 21 张待分诊表，另有 2 次因 PowerShell 转义引号导致的语法错误未计入）。未直读任何 `extracted/`、`tables.sqlite`、`_decoded_tables.pkl`、`source/` 或 `origin_query.py` 源码。
