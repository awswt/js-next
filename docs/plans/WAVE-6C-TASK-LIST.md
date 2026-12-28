# Wave 6C 详细开工任务单：巡查/特训符/黑市、主城驱怪、军团玩法群与专属任务

- **适用阶段**：阶段 6 · 第三短波次（前置依赖：`WAVE-6A-TASK-LIST.md` 与 `WAVE-6B-TASK-LIST.md` 均合入 `main` 并打标 `v1.1.0-ts`）
- **建议分支与工作树**：`feat/wave-6c-guild-city`（工作树 `E:\google\workspace\js\worktrees\wave-6c`）
- **并行关系**：串行于 6A / 6B 之后；本波次内部 `T6C-1/2/3`（主城线与巡查线）与 `T6C-4/5/6/7/8`（军团线与专属任务线）可分两批并行（`Batch-A` / `Batch-B`），`T6C-9` 放最后收口。
- **原版查证真源**：`E:\google\workspace\js\js-origin`（`extracted/tables/device/*.json`、`source/pbdata/game/net/data/`、`source/Assembly-CSharp/`）
- **产品前置决策**：D3（特训符/黑市）、D4（军团任务）、D5（洛书留阶段 7）见 [`WAVE-6-PRODUCT-DECISIONS.md`](./WAVE-6-PRODUCT-DECISIONS.md)，**已于 2026-12-27 由用户拍板，均取推荐默认**；本任务单按拍板结论编写。

---

## 一、开工前实盘核查（2026-12-27 实测，基线 `main` `f4847a7`）

| 编号 | 原版配置表（实测行数） | 原版协议（实测存在） | js-next 基线（实测） |
|---|---|---|---|
| 45 巡查 | `buy_patrol_slots` 4（`slot, cost`）、`general_patrol_templates` 6、`patrol_events` 13、`area_patrol_bonuss` 6 | `CSGeneralPatrolBuySlot_0x307`、`CSGeneralPatrolOneCD_0x308`、`CSGeneralAutoPatrol_0x312`、`CSGeneralDoPatrol_0x309`、`CSGeneralRefreshOnePatrol_0x306`、`CSGeneralRefreshPatrol_0x305` | `services/wp12-content.ts` 19 处 patrol 引用、`routes/wp12-content.ts` 11 处；**未引用 `buy_patrol_slots`**，无槽位购买接口 |
| 45 特训符/黑市 | 原版 551 表**无**特训符道具表与黑市商人表 | — | 0 实现 |
| 47 主城驱怪 | `building_monsters` 5（`id, idarea, position, rotation`）、`building_monster_types` 4（`name, bonus_ratio, model_name, mana_min, mana_max, food_max`） | `CSBuildingMonsterRefresh_0x48C`、`CSBuildingMonsterBattle_0x48D`、`CSBuildingMonsterClear_0x48E`、`CSBuildingQuestFinished_0x48B`；好友助战 `CSFriendVisit_0x4C0`、`CSFriendMonsterBattle_0x4C1`、`CSFriendDemonBattle_0x4C2`；UI `BuildingMonsterUI.cs`、`BuildingMonsterScript.cs`、`CapitalUI.cs`、`CapitalFriendUI.cs`、`RootUI.cs` | `wp12-content.ts` 174 处 building、`routes/capital.ts` 85 处 building；**无 `building_monsters` 引用、无驱怪端点** |
| 48 军团任务 | **无** `guild_task*` 表 | — | `wp13-guild-nation.ts` L616 `buildGuildTasks` 硬编码 4 条（`donate_1`/`donate_3`/`tech_1`/`nation_win_1`） |
| 49 军团副本 Boss | `guild_campaigns` 2（`id, idcampaign, name, hitpoint, valid_time, army_categorys, refresh_cd, desc, boss_name, boss_icon, army_name`）、`guild_campaign_bosss` 6（`id, idguild_campaign, name, hitpoint, count`）、`guild_raid_bonuss` 5（`id, treasure_type, count, rate`）、`guild_raid_win_bonuss` 16（`id, idguild_campaign, idtreasure_type, param0, param1, ratio`） | 未检索到 `CS*GuildCampaign*` / `CS*GuildRaid*` 协议类；仅 db 结构 `_guild_campaign`、`_guild_campaign_boss`、`_guild_campaign_entity`、`_guild_campaign_entity_boss`、`_character_guild_troop`、`_guild_raid_battle_record`、`_guild_raid_bonus`、`_guild_raid_win_bonus` | 0 实现（无 `guild_campaign` / `guildBoss` / `raid` 军团段引用；`raid` 命中仅在无关表与 wp14a） |
| 50 军团神树 | 原版 551 表**无** `guild_tree*` 表 | `CSGuildTreeOpenUI_0x17a`、`CSGuildTreeNotice_0x167`、`CSGuildTreeLeaveUI_0x17b`、`CSGuildTreeInvite_0x267`、`CSTreeJoin_0x136`、`CSTreeSummon_0x158`（`GuildUI_3.cs`） | 0 实现 |
| 51 军团抽奖 | `guild_lotterys` 80（`id, level, idtreasure_type, param1, ratio, message, quality`） | `CSGuildLottery_0x12e`（`GuildUI_3.cs`） | 0 实现 |
| 67 明月/赵云专属任务 | `premium_quests` 9（`id, need_treasure, need_amount, award_treasure, award_amount, desc, friendship, gold_cost`）、`premium_general_quests` 2（`idgeneral_template, quest_startid, quest_maxstep`）、`premium_quest_news` 6、`premium_purple_gens` 3（`num, type, amount`） | `CSMingyueQuest_0x365`、`CSMingyueQuestGold_0x367`、`CSZhaoyunQuest_0x376`、`CSZhaoyunQuestGold_0x377`、`CSZhaoyunQuestNew_0x3B4`、`CSZhaoyunQuestGoldNew_0x3B5`、`CSZhaoyunQuestGoldNewer_0x729`（`PremiumUI.cs`） | 无 mingyue/zhaoyun 引用；`hero-systems.ts` 有 `premiumQuest` 19 处（**待核对**：是否已含 67 的 `premium_quests` 链路，避免重复开发） |
| 埋点 | `quests.json` 40 个 distinct `condition_type` | — | `services/quests.ts` `deriveQuestProgress` 覆盖 17 个；**23 个未覆盖**：`29, 30, 31, 32, 33, 34, 36, 37, 38, 42, 43, 45, 48, 50, 51, 58, 59, 60, 61, 63, 65, 66, 67` |

> 表中所有协议类文件位于 `js-origin/source/pbdata/game/net/data/{CtoS,StoC}/<协议名>.cs`；`guild_campaign`/`guild_raid` 仅存在 `source/` 下的 db 结构与 `DBProtoLoader.cs`/`DBTSerializer*.cs`，**没有客户端请求协议类**，因此 `T6C-5` 的接口为自研 REST 设计（原版只提供数据结构与数值表）。

---

## 二、任务项

### `T6C-1` 巡查槽位购买（45 · 对齐既有 WP12）

- **原版真源**：`buy_patrol_slots`（4 行 `slot, cost`）；`CSGeneralPatrolBuySlot_0x307`；`general_patrol_templates`、`patrol_events`、`area_patrol_bonuss`。
- **当前基线**：`services/wp12-content.ts` / `routes/wp12-content.ts` 已有巡查派发与事件，无「购买巡查槽位」接口与配置。
- **开发要求**：
  1. 导出 `buy_patrol_slots` 到 `data/tables/seed/wave6c-patrol.json` 的 `buyPatrolSlots` 数组（`{ slot, cost }` 原样保留 4 档），并在 `table-loader.ts` / wp12 配置 Zod Schema 中校验。
  2. 新增权威接口 `POST /wp12/patrol/slots/buy`（`{ slot }`）：校验 `slot` 存在于表、玩家当前槽位数 < `slot`、未重复购买、货币足够；在单事务内扣费、开槽、写消费账本；槽位数上限 = 表内最大 `slot`（4）。
  3. 巡查派发上限改为读玩家已购槽位数（未购时保持现有默认槽位行为，兼容旧存档）。
  4. 前端巡查面板展示槽位列表（已开/待购/价格）与购买确认。
- **验收标准**：4 档槽位逐一购买成功并扣费准确；重复购买/越档/货币不足返回 `CONFLICT` / `INSUFFICIENT_RESOURCES`；购买后巡查派发上限即时增加；既有 wp12 单测全绿。

### `T6C-2` 特训符与黑市商人（45 · 自研配置表闭环）

- **原版真源**：原版无对应表；`general_patrol_templates` 的 `xunlian_name/xunlian_desc` 证明「训练」是独立于「巡查」的一条线。
- **当前基线**：0 实现。
- **开发要求**（按 `WAVE-6-PRODUCT-DECISIONS.md` D3 推荐默认）：
  1. `wave6c-patrol.json` 增 `trainingTalisman: { itemId, name, desc, sourceQuestId: 2006, perTrainingCost: 1 }` 与 `blackMarket: { enabled, trigger: 'shop-refresh', discountRate, stockLimit, refreshHours }`；道具本体进 `items` 配置表（新 id，`category: 'CONSUME'`，`usable: false`）。
  2. 特训符来源：quest 2006（历练兑换）奖励发放该道具（**待核对** `quests.json` 中 2006 的奖励结构，若原版 2006 不产出道具则改为「历练点数兑换」独立端点 `POST /wp12/training/talisman/exchange`，兑换比进表）。
  3. 特训符消耗：练功房训练入口每次训练消耗 `perTrainingCost` 个；原有每日免费训练次数保留为前 N 次 0 消耗（N 进表），耗尽后必须消耗特训符，否则返回 `INSUFFICIENT_RESOURCES`。
  4. 黑市商人：在 wp7 商店刷新流程中按 `blackMarket` 配置掷一次触发；触发时对该次刷新的商品按 `discountRate` 打折并受 `stockLimit` 限制；不新增货币、不新增独立入口；结果写入商店刷新响应供前端显示「黑市商人到访」。
  5. 所有概率/折扣/上限均由配置表驱动，服务端注入 `seed` 保证可复现。
- **验收标准**：特训符获得→消耗→不足拒绝全链路单测；免费次数耗尽后行为切换正确；黑市商人同 seed 触发结果一致、折扣与限购生效；配置缺键时 fail-closed 不触发。

### `T6C-3` 主城驱怪与好友助战（47 · 新建）

- **原版真源**：`building_monsters`（5 行：主城 5 个怪物刷新点 `id, idarea, position, rotation`）、`building_monster_types`（4 行：`name, bonus_ratio, model_name, mana_min, mana_max, food_max`）；协议 `CSBuildingMonsterRefresh_0x48C`、`CSBuildingMonsterBattle_0x48D`、`CSBuildingMonsterClear_0x48E`、`CSBuildingQuestFinished_0x48B`；好友助战 `CSFriendVisit_0x4C0`、`CSFriendMonsterBattle_0x4C1`、`CSFriendDemonBattle_0x4C2`；客户端 `BuildingMonsterUI.cs`、`CapitalUI.cs`、`CapitalFriendUI.cs`。
- **当前基线**：`wp12-content.ts` 已有主城建筑（产出/收获/升级），`routes/capital.ts` 已有主城路由；无驱怪状态、无怪物刷新、无好友助战。
- **开发要求**：
  1. 导出 `building_monsters`、`building_monster_types` 到 `data/tables/seed/wave6c-capital-monsters.json`；Zod 校验。
  2. 新表 `player_building_monsters`（`player_id, monster_id, type, hp, spawned_at, cleared_at, date_key`，SQLite + PG 双栈），记录 5 个刷新点的怪物类型/血量/清除状态；`refresh` 按日切/冷却重掷类型（`seed` 注入）。
  3. 新路由 `routes/wave6c-capital-monsters.ts`：`GET /capital/monsters`、`POST /capital/monsters/refresh`、`POST /capital/monsters/:id/battle`（走 `simulateBattle` 确定性引擎并返回标准 `battleReport` 供 3D 回放）、`POST /capital/monsters/:id/clear`（发奖 + 写清除状态，幂等）。
  4. 好友助战：`GET /capital/friends/:friendId/monsters`、`POST /capital/friends/:friendId/monsters/:id/assist`（每日次数上限进表；奖励归属与扣次按原版 `0x4C1` 语义，**待查证**：`CSFriendMonsterBattle_0x4C1` 字段以 `08_find.py --proto FriendMonsterBattle` 核对后写入实现）。
  5. 前端在 `CapitalPanel`（或对应主城面板）显示怪物模型/位置与「驱怪」按钮，接入 3D 战报回放；好友界面加「助战」入口。
- **验收标准**：5 个刷新点按表生成怪物；刷新/战斗/清除幂等且并发安全；好友助战扣次与奖励正确；3D 战报可回放；刷新结果同 seed 可复现。

### `T6C-4` 军团任务配置化（48 · 自研表）

- **原版真源**：无（见 §一）。
- **当前基线**：`wp13-guild-nation.ts` L616 `buildGuildTasks` 硬编码 4 条。
- **开发要求**（按 D4 推荐默认）：
  1. 新增 `data/tables/seed/guild-tasks.json`：`[{ id, title, description, metric, target, rewards[], resetPeriod }]`；首批把 `donate_1`、`donate_3`、`tech_1`、`nation_win_1` 原样迁入（同 id、同文案、同奖励、同 target）。
  2. `buildGuildTasks` 改为读表：按 `metric` 分派进度计算（`donations_today` / `max_tech_level` / `nation_wins`），`rewards` 由 `Reward[]` Zod 校验；领奖逻辑与 `guild_task` claimKey 不变。
  3. 为 6C 新玩法预留 `metric`：`guild_lottery_draws`、`guild_tree_water`、`guild_boss_hits`（在 T6C-5/6/7 落地后追加对应表行即可生效）。
  4. 表缺文件/缺键时回退到内置 4 条并记录 warn，保证旧测试不红。
- **验收标准**：读表版输出与旧硬编码逐字段一致（快照测试）；新增一条测试表行即可生效且无需改代码；领奖幂等。

### `T6C-5` 军团副本 Boss（49 · 自研接口 + 原版数值表）

- **原版真源**：`guild_campaigns`（2 行）、`guild_campaign_bosss`（6 行）、`guild_raid_bonuss`（5 行）、`guild_raid_win_bonuss`（16 行）；db 结构 `_guild_campaign*`、`_guild_raid_*`、`_character_guild_troop`；**无 CS*/SC* 协议类**（接口自研）。
- **当前基线**：0 实现。
- **开发要求**：
  1. 导出 4 张表到 `data/tables/seed/wave6c-guild-boss.json`。
  2. 新表 `guild_boss_state`（`guild_id, campaign_id, boss_id, hp, valid_until, last_refresh_at`）、`guild_boss_damage`（`guild_id, player_id, campaign_id, damage, hits, date_key`）、`guild_boss_records`（战斗记录/回放）；双栈 SQLite + PG。
  3. 新路由 `routes/wave6c-guild-boss.ts`：`GET /guild/boss/state`（全团 Boss 血量、有效期、成员伤害榜）、`POST /guild/boss/challenge`（走 `simulateBattle`，结算伤害、扣次数、发 `guild_raid_bonuss` 掉落）、`POST /guild/boss/claim`（按 `guild_raid_win_bonuss` 与伤害榜发击杀/参与奖励，事务 + 幂等）、`POST /guild/boss/refresh`（`valid_time`/`refresh_cd` 到期重开）。
  4. 前端军团面板新增 Boss 页签：血量条、伤害榜、挑战与领奖入口、3D 战报回放。
- **验收标准**：全团共享 Boss 血量与击杀判定；伤害榜与 `guild_raid_win_bonuss` 奖励匹配；到期刷新与重复领奖拦截；并发挑战不超发。

### `T6C-6` 军团神树（50 · 自研数值 + 原版协议语义）

- **原版真源**：协议 `CSGuildTreeOpenUI_0x17a`、`CSGuildTreeNotice_0x167`、`CSGuildTreeLeaveUI_0x17b`、`CSGuildTreeInvite_0x267`、`CSTreeJoin_0x136`、`CSTreeSummon_0x158`（`GuildUI_3.cs`）；**无 `guild_tree*` 配置表**。
- **当前基线**：0 实现。
- **开发要求**：
  1. 自研配置表 `data/tables/seed/wave6c-guild-tree.json`：树等级、每级浇水/施肥次数上限、成长值、`summon` 冷却与产出、成员参与奖励（数值标注「自研，非原版」）。
  2. 新表 `guild_tree_state`（`guild_id, level, growth, water_count, summon_ready_at, date_key`）与 `guild_tree_participants`（`guild_id, player_id, date_key, water_times, summon_times`）。
  3. 新路由 `routes/wave6c-guild-tree.ts`：`GET /guild/tree/state`、`POST /guild/tree/water`（成员每日上限）、`POST /guild/tree/invite`（通知/邀请记录，对应 `0x267`）、`POST /guild/tree/join`（`0x136`）、`POST /guild/tree/summon`（`0x158`，冷却 + 全团收益）、`POST /guild/tree/notice`（`0x167`）。
  4. 前端军团面板新增「神树」页签：等级/成长条、浇水按钮、召唤倒计时、成员贡献列表。
- **验收标准**：浇水/召唤扣次与冷却正确、跨日重置、满级拒绝、并发安全；`guild-tasks` 的 `guild_tree_water` 指标可读到进度。

### `T6C-7` 军团抽奖（51 · 原版表对齐）

- **原版真源**：`guild_lotterys`（80 行：`id, level, idtreasure_type, param1, ratio, message, quality`）；协议 `CSGuildLottery_0x12e`。
- **当前基线**：0 实现。
- **开发要求**：
  1. 导出 `guild_lotterys` 到 `data/tables/seed/wave6c-guild-lottery.json`；按 `level` 分档、按 `ratio` 权重抽奖，`seed` 注入可复现。
  2. 新表 `guild_lottery_draws`（`guild_id, player_id, date_key, draws, last_draw_at`）；每日/每周次数上限与消耗进配置表（原版数值**待查证**：`08_find.py --proto GuildLottery` 核对 `CSGuildLottery_0x12e` 字段后定消耗，不臆造）。
  3. 新路由 `routes/wave6c-guild-lottery.ts`：`GET /guild/lottery/state`、`POST /guild/lottery/draw`（扣消耗、按权重发奖、写账本、`message` 写军团公告）。
  4. 前端军团面板新增「抽奖」页签：奖池展示、单抽/连抽、结果与公告。
- **验收标准**：80 行权重抽奖分布与表一致（大样本统计测试 + 固定 seed 快照）；次数上限与消耗校验；公告落库。

### `T6C-8` 明月任务与赵云专属任务（67 · 新建）

- **原版真源**：`premium_quests`（9 行）、`premium_general_quests`（2 行：`idgeneral_template, quest_startid, quest_maxstep`）、`premium_quest_news`（6 行）、`premium_purple_gens`（3 行）；协议 `CSMingyueQuest_0x365`、`CSMingyueQuestGold_0x367`、`CSZhaoyunQuest_0x376`、`CSZhaoyunQuestGold_0x377`、`CSZhaoyunQuestNew_0x3B4`、`CSZhaoyunQuestGoldNew_0x3B5`、`CSZhaoyunQuestGoldNewer_0x729`（`PremiumUI.cs`）。
- **当前基线**：`services/hero-systems.ts` 有 `premiumQuest` 19 处引用（**待核对**是否已实现 `premium_quests` 的购买/奖励链路，若已实现则本项改为「对齐缺口」而非新建）。
- **开发要求**：
  1. 核对 `hero-systems.ts` 现有 premium 链路与 `PremiumUI.cs` 的 `0x365/0x367/0x376/0x377/0x3B4/0x3B5/0x729` 字段（`08_find.py --proto MingyueQuest`、`--proto ZhaoyunQuest`），输出缺口表写入本任务单附录。
  2. 导出 4 张表到 `data/tables/seed/wave6c-premium-quests.json`。
  3. 新表 `player_premium_quests`（`player_id, quest_line, step, gold_paid, claimed_at, date_key`），记录明月/赵云两条专属任务线的进度与元宝付费档。
  4. 新路由 `routes/wave6c-premium-quests.ts`：`GET /premium-quests/state`、`POST /premium-quests/:line/advance`（推进步骤，`quest_startid`..`quest_startid+quest_maxstep`）、`POST /premium-quests/:line/gold`（元宝付费档，扣 `gold_cost` 发 `award_treasure × award_amount`）、`POST /premium-quests/:line/claim`（`premium_purple_gens` 紫色将奖励）。
  5. 前端在 `PremiumPanel`/活动面板新增「明月任务」「赵云专属任务」页签，展示步骤、奖励与付费档。
- **验收标准**：两条任务线可完整推进到 `quest_maxstep`；元宝付费档扣费与发奖匹配 4 表；重复领奖拦截；与既有 premium 单测不冲突。

### `T6C-9` quest `condition_type` 埋点补齐（收口）

- **原版真源**：`quests.json` 40 个 distinct `condition_type`；原版条件判定在 `source/Assembly-CSharp/` 的 Quest 相关类（**待查证**：`08_find.py --code QuestCondition` / 搜索 `condition_type` 的 switch）。
- **当前基线**：`services/quests.ts` `deriveQuestProgress` 覆盖 17 个；未覆盖 23 个：`29, 30, 31, 32, 33, 34, 36, 37, 38, 42, 43, 45, 48, 50, 51, 58, 59, 60, 61, 63, 65, 66, 67`。
- **开发要求**：
  1. 逐个对照原版条件语义，产出「type → 语义 → 数据来源」映射表（写入 `docs/plans/wave6c-condition-map.md`）。
  2. 在 `deriveQuestProgress` 补齐可在现有快照中计算的类型；依赖 6C 新玩法的类型（如军团/驱怪/专属任务）在对应任务项落地后接入。
  3. 无法映射的类型保留 default 分支并记录 warn，不抛错。
- **验收标准**：映射表覆盖 40 个类型；新增单测逐类型断言；未覆盖数从 23 降到 0（或明确标注「原版废弃/不可达」并给出证据）。

---

## 三、并行与迁移契约

1. **文件独占（6C 内部）**：
   - `Batch-A`（主城/巡查线）：`services/wp12-content.ts`、`routes/wp12-content.ts`、`services/capital*.ts`、`routes/capital.ts`、`routes/wave6c-capital-monsters.ts`、`ui/panels/wp12/*`、`ui/panels/Capital*`。
   - `Batch-B`（军团/专属任务线）：`services/wp13-guild-nation.ts`、`routes/guild.ts`、`routes/wave6c-guild-*.ts`、`services/wave6c-guild-*.ts`、`routes/wave6c-premium-quests.ts`、`services/hero-systems.ts`（premium 段）、`ui/panels/wp13/*`、`ui/panels/Premium*`。
   - `T6C-9` 最后做，独占 `services/quests.ts`。
2. **共享入口最小追加**：`routes/index.ts`、`ModalHost.tsx` 仅追加注册行；`data/tables/seed/index`（若有注册表）仅追加导出。
3. **数据库迁移（已由 main 底座提交定稿，见 [`WAVE-6-SCHEMA-CONTRACT.md`](./WAVE-6-SCHEMA-CONTRACT.md)）**：SQLite `apps/server/drizzle/0029_wave_6c_guild_city.sql`、PG `apps/server/drizzle-pg/0027_wave_6c_guild_city.sql`；幂等建表在 `apps/server/src/db/wave6c-guild-city.schema.ts` 的 `ensureWave6cGuildCitySchema`；并行分支**不得新增迁移文件或改动已定稿列名**。
4. **禁改**：6A 的 `services/team-attribute-bonuses.ts`、`services/wp8-progression.ts`、`services/wp14a-godlist-world.ts`、`services/practice-exchange.ts`、`services/hero-switch.ts`、`routes/campaign.ts`、`ui/panels/CampaignPanel.tsx`、`ui/panels/StageBriefingDrawer.tsx`；6B 的 `routes/p7-pve-towers.ts`、`routes/wp11-pve.ts`、`routes/p7-systems.ts`、`routes/wave6b-*.ts`、`services/wp11-pve.ts`、`services/p7-dongtian-grave.ts`、`services/anecdote-elite.ts`、`services/trial-maze.ts`、`services/heaven-expedition.ts`、`ui/panels/p7/PveTowersPanel.tsx`、`ui/panels/p7/Wp11PvePanel.tsx`、`ui/panels/p7/AnecdotePanel.tsx`、`ui/panels/p7/TrialMazePanel.tsx`。

---

## 四、门禁验收与收尾交接

1. **串行验证**（`AGENTS.md` §5.6，禁止并发）：
   ```powershell
   pnpm --filter @js/shared typecheck
   pnpm --filter @js/server typecheck
   pnpm --filter @js/client typecheck
   pnpm --filter @js/shared exec vitest run --maxWorkers=10
   pnpm --filter @js/server exec vitest run --maxWorkers=10
   pnpm --filter @js/client exec vitest run --maxWorkers=10
   ```
2. **端到端**：巡查 4 档槽位购买 → 特训符获得/消耗 → 黑市商人触发；主城驱怪刷新/战斗/清除/好友助战；军团任务读表、Boss 伤害榜、神树浇水/召唤、抽奖；明月/赵云专属任务推进与元宝档；全程 Console 零未捕获异常。
3. **收尾交接**：合入 `main` 后更新 `ROADMAP.md`、`REMAINING-PARITY-AND-BACKLOG.md`、`MEMORY.md`，并产出 `docs/plans/PHASE-7-TASK-LIST.md`（以 [`PHASE-7-PREP-06-LUOSHU.md`](./PHASE-7-PREP-06-LUOSHU.md) 为 06 输入）。

---

## 五、复核命令

```powershell
$py = 'E:\google\workspace\js\.venv\Scripts\python.exe'
# 表行数
& $py -c "import json;b=r'E:\google\workspace\js\js-origin\extracted\tables\device';print({n:len(json.load(open(b+'\\'+n+'.json',encoding='utf-8'))) for n in ['buy_patrol_slots','building_monsters','building_monster_types','guild_campaigns','guild_campaign_bosss','guild_raid_bonuss','guild_raid_win_bonuss','guild_lotterys','premium_quests','premium_general_quests','premium_quest_news','premium_purple_gens']})"
# 协议文件存在性
$proto = 'CSGeneralPatrolBuySlot_0x307','CSBuildingMonsterRefresh_0x48C','CSBuildingMonsterBattle_0x48D','CSBuildingMonsterClear_0x48E','CSFriendVisit_0x4C0','CSFriendMonsterBattle_0x4C1','CSFriendDemonBattle_0x4C2','CSGuildTreeOpenUI_0x17a','CSGuildTreeNotice_0x167','CSGuildTreeLeaveUI_0x17b','CSGuildTreeInvite_0x267','CSTreeJoin_0x136','CSTreeSummon_0x158','CSGuildLottery_0x12e','CSMingyueQuest_0x365','CSMingyueQuestGold_0x367','CSZhaoyunQuest_0x376','CSZhaoyunQuestGold_0x377','CSZhaoyunQuestNew_0x3B4','CSZhaoyunQuestGoldNew_0x3B5','CSZhaoyunQuestGoldNewer_0x729'
$proto | ForEach-Object { $f = "E:\google\workspace\js\js-origin\source\pbdata\game\net\data\CtoS\$_.cs"; if (-not (Test-Path $f)) { $f = "E:\google\workspace\js\js-origin\source\pbdata\game\net\data\StoC\$_.cs" }; "{0} {1}" -f $_, (Test-Path $f) }
# 未覆盖 condition_type
& $py -c "import json,re,collections;d=json.load(open(r'E:\google\workspace\js\js-origin\extracted\tables\device\quests.json',encoding='utf-8'));c=sorted(set(r['condition_type'] for r in d));t=open('apps/server/src/services/quests.ts',encoding='utf-8').read();cs=set(int(x) for x in re.findall(r'case (\d+):',t));print('distinct',len(c),'uncovered',[x for x in c if x not in cs])"
```

---

## 附录A：高级招募任务线缺口表（T6C-8 审计，2026-12-29）

> 审计范围：原版 `PremiumUI.cs` 的 7 条协议（0x365 / 0x367 / 0x376 / 0x377 / 0x3B4 / 0x3B5 / 0x729）与 4 张 premium 表；本仓 `apps/server/src/services/hero-systems.ts`、`apps/server/src/routes/heroes-growth.ts`、`apps/client/src/ui/panels/wp9/Wp9HeroGrowthSections.tsx`、`apps/client/src/net/wp9-api.ts`。本附录只追加，不改任务单正文。

### A.1 协议链路缺口（原版 `PremiumUI.cs`）

| 原版协议与语义（行号） | 现有覆盖 | 缺口 | 本次补齐（T6C-8） | 不补原因 |
| --- | --- | --- | --- | --- |
| `CSMingyueQuest_0x365`（`Send(869)` L5890-5891；回包 `sc_mingyue_quest` L5895-5995：OK 写 `quest22 = step`，按 `premium_quests` 发奖，`award_treasure != 0` 转 0x367） | `hero-systems.ts` L1488-1505 仅有 `premium_quest_progress/points` 活动积分路径与至尊任务链；无 `quest22` 进度 | 缺明月线进度持久化、状态查询、推进端点与面板 | `GET /api/v1/premium-quests/state`、`POST /api/v1/premium-quests/mingyue/advance`；`player_premium_quests` 持久化 `step/gold_paid/gold_claims_json/claimed_at`；新增 `PremiumQuestPanel` | — |
| `CSMingyueQuestGold_0x367`（`Send(871)` L5945-5946；`sc_mingyue_quest_gold` L5950-6010：写 `quest22 = step`，扣 `premium_quests[id].gold_cost`，发奖，`award_treasure != 0` 弹奖励） | 无 | 缺元宝付费推进档 | `POST /api/v1/premium-quests/mingyue/gold`：校验 `gold_cost>0`、走服务端既有扣费、发奖、写 `gold_paid/gold_claims_json`，同档不重复 | — |
| `CSZhaoyunQuest_0x376`（`Send(886)` L6227-6228；`sc_zhaoyun_quest` L6232-6310：写 `quest69 = step`，按 `quest_startid + step - 1` 取 `premium_quests` 行；`step == 5` 有界面特判） | 无 | 缺赵云线进度持久化、推进与面板 | 同一状态机 `line=zhaoyun`（`premium_general_quests` 138：`quest_startid=8, quest_maxstep=10` → 步 id 8..26） | 原版 `step==5` 的引导/页签切换是表现层分支，非资源规则，本波不复刻原版 UI 引导 |
| `CSZhaoyunQuestGold_0x377`（`Send(887)` L6309-6310；`sc_zhaoyun_quest_gold` L6314-6375：扣 `premium_quests[id].gold_cost` 发奖，按开服天数展示） | 无 | 缺赵云元宝档 | `POST /api/v1/premium-quests/zhaoyun/gold` 共用 gold 分支；`premium_quests#16` 无 `gold_cost` → 视为 0、前端禁用并提示 | 开服天数展示文案不补（无对应 UI 资产/真源文案） |
| `CSZhaoyunQuestNew_0x3B4`（`Send(948)` L8472-8474；`sc_zhaoyun_quest_new` L8478-8565：新兵活动版，写 `quest69`） | 无 | 新兵活动窗口分支 | 并入 `zhaoyun` 主线状态机（同一进度与奖励表） | 原版 `isNewNewbieActivity` 仅控制活动入口开关，无独立奖励规则；新兵活动时间线超本波范围 |
| `CSZhaoyunQuestGoldNew_0x3B5`（`Send(949)` L8566-8568；`sc_zhaoyun_quest_gold_new` L8572+：兼容 `premium_quest_new` 与 `premium_quest` 两表） | 无 | 新兵活动元宝档 | 并入 `zhaoyun` gold 分支；`premium_quest_news` 6 行已导出到 seed 表 | 同上；不额外建 `premium_quest_new` 端点 |
| `CSZhaoyunQuestGoldNewer_0x729`（`Send(1833)` L3582-3584；`sc_zhaoyun_quest_gold_newer` L3588-3625：写 `quest69`，扣 `premium_quest_new.gold_cost`，发 `bonuses`） | 无 | 新版活动元宝档 | 未单独建端点 | `premium_quest_new` 表族不在 T6C-8 指定的 4 张表 / 9 行 `premium_quests` 范围内，登记为后续缺口 |

### A.2 表与既有实现缺口

| 原表（行数） | 原版字段/语义 | 现有覆盖 | 缺口 | 本次处理 |
| --- | --- | --- | --- | --- |
| `premium_quests`（9） | `id, need_treasure, need_amount, award_treasure, award_param, award_amount, desc, friendship, gold_cost`；`award_treasure` 缺省按 type 0(general) 读 | 旧 `hero-systems.ts` 只用它做活动积分/至尊链展示，无顺序步骤状态机 | 缺主线步骤推进、元宝档、持久化状态 | 整表导出 `data/tables/seed/wave6c-premium-quests.json`；新服务按行驱动：步 id 从 `quest_startid` 起、步距 2、最多 `quest_maxstep` 步，并与表内实际行取交集 → 明月 6 步（2,4,6,8,10,12）；赵云上限 10 步（8..26），原表行仅到 18 故实际 6 步（8,10,12,14,16,18） |
| `premium_general_quests`（2） | `idgeneral_template, quest_startid, quest_maxstep` | `activatePremiumChain`（`hero-systems.ts` L2991-3044）只做“拥有橙将→激活”写 `claims premium_chain`；路由 `/general-quests/premium-chain/activate`（`heroes-growth.ts` L524） | 缺按 `startid+step` 推进 | 本波复用之解析两条线定义；原链路冻结不动，不复刻 |
| `premium_quest_news`（6） | 活动新闻目标/奖励表 | `claimPremiumNews`（`hero-systems.ts` L2864-2990）+ 路由 `/general-quests/premium-news/claim`（L500）+ `Wp9HeroGrowthSections.tsx` L565 + `wp9-api.ts` | 已覆盖 | 仅导出完整表到 seed；不重复实现 |
| `premium_purple_gens`（3） | `num, type, amount`（20 / 200 / 2000） | 无整线通线领取 | 缺紫将首通奖励领取 | `POST /api/v1/premium-quests/:line/claim`：整线完成后按 `num` 顺序发奖，`type=60` 走符石实例发放（`grantWp10InstanceRewards`），其余走 `rewardFromGrant` + `applyRewards`；写 `claimed_at`，重复领取拒绝 |
| `Wp9HeroGrowthSections.tsx`（客户端） | 原版至尊链/新闻入口 | 只有 `premiumChains` + `premiumNews` 区块（L530/L565），无明月/赵云步骤列表 | 缺两线页签、步骤进度、推进/元宝/领紫将 | 新建 `PremiumQuestPanel.tsx`（独立组件，未改 Wp9 面板与 ModalHost）；由主代理按报告追加 ModalHost 注册行 |

### A.3 本次口径与自设字段

- seed 自设顶层 `quest_lines: [{ line, title, general_name, general_template }]`（2 条：mingyue/明月/44，zhaoyun/赵云/138）；原 4 张表字段逐字保留、行数由共享 Zod 校验锁定 9/2/6/3。
- 步进：`currentStep` 为已完成步数（0..steps.length）；`advance` 仅当 `currentStep < steps.length` 时完成当前步，先按原表扣本步所需资源（`need_treasure=255` 扣 `premium_quest_points` 钱包；`254` 或缺省扣 `premium_quest_progress` 钱包；其余走 `resolveTreasureCost` 映射铜钱/元宝/将魂/活动钱包/道具，不足一律 `INSUFFICIENT_RESOURCES`），再发本步奖励并写进度；响应 `step` 为完成后进度数。
- 行奖励：`award_treasure=255` 为空奖励哨兵；`36` 按 `award_param` 发 wp10 神器实例；缺省/0 且 `award_param=422` 发武将 3003 孙尚香（已有则转 `hero_fragment:hero_gen_3003` 碎片，数量按 `award_amount`）；`468` 仅原版“获得武将”弹窗展示、不发资产；其余走 `rewardFromGrant` + `applyRewards`；`friendship` 累加到 `players.friendship`（响应展示为友情点）。
- 元宝档：仅当当前步 `gold_cost > 0` 允许；扣费走服务端既有元宝扣减，余额不足 `INSUFFICIENT_RESOURCES`；同一档通过 `gold_claims_json` + `gold_paid` 记账，重复扣费拒绝。
- 紫将领取：`currentStep >= steps.length && claimed_at == 0` 才可领；未完成 `PREREQUISITE_NOT_MET`，重复 `EVENT_ALREADY_CLAIMED`；领后 `purpleClaimed=true`、`canClaim=false`；紫将三档按 `num` 顺序发放（`type=60` 走 `grantWp10InstanceRewards` 符石实例；其余走 `rewardFromGrant`/`applyRewards`），已有同名角色按既有发奖器转碎片，不拦截。
- 每日重置：原版 `0x365/0x367/0x376/0x377` 写角色持久字段 `quest22/quest69`（`PremiumUI.cs` L5900/L5958/L6239/L6321），无按日清零；故主线进度不重置。`player_premium_quests.date_key` 仅记录最近写入的服务端日序号 `floor(now/86400000)`，不参与校验或清零。原版与“每日”相关的逻辑仅存在于 `0x3B4/0x3B5/0x729` 新兵活动窗口，不在本波实现范围（见 A.1）。
- 既有旧 `premium_news / premium_chain` 端点继续由 `hero-systems.ts` 提供，本波不合并、不修改其冻结区域。

### A.4 复核命令（T6C-8）

```powershell
cd E:\google\workspace\js\worktrees\wave-6c
node -e "const s=require('./data/tables/seed/wave6c-premium-quests.json');console.log(Object.fromEntries(Object.entries(s).map(([k,v])=>[k,Array.isArray(v)?v.length:typeof v])))"
pnpm --filter @js/server exec vitest run src/__tests__/wave6c-premium-quests.test.ts --maxWorkers=10
pnpm --filter @js/client exec vitest run src/__tests__/wave6c-boss-and-premium-ui.test.tsx --maxWorkers=10
```
