# 《将神》旧版玩法 / 活动 → 新版接入情况逐项复核报告（用户专项）

- **审计日期**：2026-12-30
- **阶段 / 轮次**：用户专项 · 旧版各大玩法与活动遗漏复核（非阶段验收）
- **审计模式**：只读对比（`js-origin` 只读检索；`js-next` 代码 / 种子 / 文档只读，不修改任何文件）
- **基线**：`E:\google\workspace\js\js-next` `main` / `feat/backlog-v2-parity-closure` HEAD `d53a13d`
  - 已排除当前工作区未提交改动（20 个文件，属 `feat/backlog-v2-parity-closure` 正在开发的 `D-01`～`D-05` 解码 / 提取脚本治理，含 `scripts/extract/build-wp9-hero-systems.py`、`build-anecdote-elite.py`、`build-p97-*.py`、`build-trial-maze.py`、`scripts/extract/lib/origin_tables.py` 及 `anecdote-elite.json` / `divinity-mine.json` / `practice-exchange.json`）。
  - 已登记待办（`docs/REMAINING-PARITY-AND-BACKLOG-v2.md` 的 `Q-01`～`Q-04`、`P-01`～`P-05`）单列于 §5，不重复计入本次新遗漏。
- **对比真源**：
  - `js-origin/extracted/tables/device/*.json`（551 表，已 ZigZag 解码，`manifest.json: zigzagDecoded=true`）
  - `js-origin/source/Assembly-CSharp*` 客户端反编译源码 + `origin_query.py` 语义索引
  - 覆盖轴：`campaign_types` 23 类 × `campaigns` 858 部、`ui_buttons` 92 个主界面入口、`MODULES.md` 38 模块 / 551 表、运营活动表组（`activitys` / `wp14b` / `p97` 等）
- **问题严重度统计（本次新发现，不包含 §5 已登记待办）**：**P0 = 4、P1 = 2、P2 = 6**
  - P0：整块独立玩法 / 入口缺失（可直接影响玩家完整体验）
  - P1：已接入玩法内的子系统 / 活动入口缺失或只读占位
  - P2：区域化 / 历史过期活动 / 配置表未消费 / 数据级待核对
  - 勘误（2026-12-30 复核）：F-07 `bagua_activitys` 的 9 行在 device / apk 两版中 `day` 均为 `0`，按原版 `Global.bagua_activity` 逻辑实际恒返回 1（无任何双倍日生效）；该条由 P1 降为 P2「配置表未消费 / 机制待核对」。
- **最终结论**：**BLOCKED**（存在 §3 所列未接入的玩法与活动缺口；建议按 §6 优先级补入 backlog）

---

## 一、复核结论摘要

主线、养成、PVE 副本、军团 / 国战 / 社交 / 任务 / 商业化运营等主体已接入（见 §4 逐项表）。本次逐项对比后发现 **12 项未接入 / 未闭环内容**，其中以下 4 项为 **P0 级整块缺失**，且均未被 v1/v2 总账、Phase 7 任务单或当前在研分支覆盖：

1. **F-01 原版「主界面练功 / 试炼」（`TrialUI`，战役类型 3「试炼」）整条玩法未接入**：`trial_battle_bonuss`（5 行）、`server_open_trial_awards`（14 行）、`campaign_copy_categorys`（60）/`campaign_copy_troops`（1,396）/`campaign_copy_troop_armys`（10,198）均无运行时消费；新版 `p7-pve-towers.trials` 实为精英 / 英雄外传抽样，`wp11-pve.trials` 实为寻游迷宫 46 关，均非原版试炼。
2. **F-02 活跃活动任务（`activity_quest_templates` 21 条，协议 `CSActivityQuestAwardGet_0x722`）只读展示、无法领奖**：新版 `WelfarePanel` 仅渲染标签，无进度统计、无领取路由。
3. **F-03 强袭商店（`assault_shop_items` 4,653 行，`AssaultShopUI` / `cs_assault_shop_buy`）未接入**：wp13 突袭玩法已有战斗 / 买体力 / 复活 / 结算，但无商店接口与 UI。
4. **F-04 珍宝阁（英雄帖商店，`hero_shops` 100 行，`ChestRoomUI` / `CSHeroTokenBuy_0x37C`）未接入**：新版仅显示商品数量，`hero_token`（英雄帖）无任何消耗 / 购买接口。

另有 P1 2 项（驰援商店兑换等闭环、国战子系统）与 P2 6 项（八卦双倍配置待核对、wp13 未消费表清单、区域化越南 / 手机绑定、历史节日活动关卡、主线掉落表、答题排行 / 双倍奖励）见 §3。

---

## 二、复核方法与边界

1. **自上而下三层对照**：
   - 战役类型层：`campaign_types` 23 行逐类核对 `js-next` 对应模式 / 种子 / 服务；
   - 入口层：`ui_buttons` 92 行逐项映射到新版面板 / 功能 / 已登记待办；
   - 模块与表层：38 个模块 551 张表逐张检索 `js-next` 运行时源码（`apps/server/src`、`packages/shared/src`、`apps/client/src`，排除测试）、`scripts/`、`data/tables/seed/*.json` 的引用情况，再人工区分「已覆盖」「被 config 打包覆盖」「确实未消费」。
2. **排除项**：当前分支工作区未提交的 `D-01`～`D-05` 解码脚本 / 种子改动视为「在研」不计数；v2 已登记的 `Q-01`～`Q-04`、`P-01`～`P-05` 在 §5 单列。
3. **证据等级**：表行值 / C# 行号 / 新仓文件行号均为 `observed`；由表名未在运行时源码出现而推断「功能缺失」的，均为同时满足「旧客户端有对应 UI+协议或表为奖励 / 商品 / 状态配置」才列为缺失；旧客户端无显式引用的表列入 §4.5 / §A 的「待核对」，不直接断言功能缺失。

---

## 三、新发现遗漏清单

### F-01 · 原版「主界面练功 / 试炼」整条玩法未接入（P0）

- **原版证据（observed）**：
  - 入口：`ui_buttons` id=44 `training`「主界面练功」；`MainUI.cs:888` 构造按钮，`MainUI.cs:2120-2127` `_training()` → `TrialUI`；`MainUI.cs:2100-2105` 红点计数取 `trialinfo.cur_level <= 5 ? stamina : 0`。
  - 玩法：`TrialUI.cs`（+ `TrialLevelUI.cs`）读取 `trial_battle_bonuss`（`TrialUI.cs:191`）与 `server_open_trial_awards`（`TrialUI.cs:494, 592`）；协议 `CSTrialLoadAll_0x330`(816)、`CSTrialLoadCampaign_0x331`(817)、`CSTrialBattle_0x334`(820)、`CSTrialChest_0x335`(821)、`CSTrialBossBattle_0x336`(822)、`CSTrialRapid_0x337`(823)。
  - 数据：
    - `trial_battle_bonuss` 5 行（level 1~5；`exp` / `stone` / `enchant` / `money` / `fruit` 的公式字符串，如 level1 `exp='4*l*5*l'`、`money_amount='100*l+3600'`）；
    - `server_open_trial_awards` 14 行（开服第 `day` 天通关全部 5 宝箱后的经验奖励，如 day0 `exp=50000`、day1 `100000`、day2 `150000`）；
    - 战役类型 3「试炼」共 **7 部**：123 `26~35`、124 `36~45`、125 `晋级挑战`、126 `46~59`、127 `60~65`、218 `66~75`、273 `76~85`；
    - `campaign_copy_categorys` 共 118 行（其中 type 3「试炼」**60 行**，试炼名将分类：夏侯惇 / 张郃 / 夏侯渊 / 小乔 / 程昱 / 关羽 等）、`campaign_copy_troops` 1,396 行（其中 type 3 为 600 行）、`campaign_copy_troop_armys` 10,198 行（覆盖 type 3/9/10/11/255）；`TrialInfo.cs` 以 `idcampaign[5]` + `idcategory[5]` 读 `campaign.m_copy.m_categorys` 组织 5 个试炼关，`TrialCampaign.cs` 由 `campaign_copy_categorys.m_troops` 组敌方阵容（`difficulty==5` 为主将）。
  - 文案（texts）：`20563`「可获得{0}经验，有几率获得」、`20564`「银采石镐、」、`20565`「金币、」、`20566`「钱币、」、`20567`「铭石、」、`20569`「明天可进行更高难度的试炼，获得更多奖励」、`20571`「今天的所有试炼都已完成」、`432`「消耗40金币和{0}点体力自动通关领取宝箱」。
- **新版现状（observed）**：
  - 全仓（非测试运行时源码）无 `trial_battle_bonuss` / `trialBattleBonuss` / `server_open_trial_awards` / `serverOpenTrialAwards` 的读取；仅 `packages/shared/src/schemas/wp11-pve.schema.ts:291-295` 声明字段、`data/tables/seed/wp11-pve.json` 的 `config.trialBattleBonuss` / `config.serverOpenTrialAwards` 原样携带（`scripts/extract/build-wp11-pve.py:944-958` 提取），无任何服务 / 路由 / 前端消费。
  - `campaign_copy_categorys` / `campaign_copy_troops` / `campaign_copy_troop_armys` 在 `js-next` 运行时源码 0 引用（仅 `build-wp11-pve.py:53-60` 入 seed）。
  - 两个「疑似替代」均不是原版试炼：
    - `p7-pve-towers` 的 `trials`（面板标签「精英试炼」）由 `tools/extractor/extract_p7_pve_towers.py:585-592` 只筛 `ctype in (2, 4)`（精英 / 英雄外传战役，24 关抽样），与 type 3 试炼无关；
    - `wp11-pve` 的 `trials` 由 `scripts/extract/build-wp11-pve.py:525` `build_trials()` 读取 `trial_maze_infos`（寻游迷宫 46 关，与 `data/tables/seed/trial-maze.json` 同源重名），与 `trial_battle_bonuss` / 名将分类无关。
  - 现有 `hero-systems.ts` 的 `getTrainingState` / `handleTrainingAction`（「练功房」）消费的是 `training_templates` / `training_events` / `training_slot_buys` 等表；这些表在旧客户端源码中 **0 引用**（`origin_query.py table training_templates` 取表调用 0 次），并非原版 `ui_button 44 training` 打开的 `TrialUI`。
  - 相关活动埋点：`routes/p7-pve-towers.ts:322` 与 `routes/wp11-pve.ts:55` 将 `activityId: 14`（`activitys#14` 名将试炼）记到精英试炼 / 试炼塔上；原版 `activitys#14` 的入口 `id_uibutton=44` 即 `training`（TrialUI）。
- **影响**：原版日常核心循环之一缺失——每日 5 次试炼 BOSS 战、5 档试炼宝箱（经验 / 银采石镐 / 金币 / 钱币 / 铭石概率掉落）、40 金币 + 体力快速通关、开服 14 天试炼嘉奖均不可玩；`名将试炼` 活跃任务与真实玩法错配。
- **建议（最小接入要求）**：
  1. 新建独立 `trial` 玩法服务 / 路由（不要塞进 `wp11-pve` 的 `trials` 或 `p7-pve-towers` 的 `trials`），数据层按 type 3 七部战役 + `campaign_copy_categorys/copy_troops/copy_troop_armys` 派生 5 关试炼（每日 `stamina=5` 次、`cur_level` 0..5、`chest_got`、`bosskilled`、`bosscd`）。
  2. 奖励按 `trial_battle_bonuss` 公式（`l` 为等级变量）与 `server_open_trial_awards[day]` 经验结算；商店 / 状态 / 扣次数 / 发奖同事务。
  3. 前端在主界面补「主界面练功」入口与 5 档宝箱 / BOSS / 快速通关 UI；`activityId 14` 事件改由该玩法产生。
  4. 清掉 `wp11-pve.json` 中只携带不消费的 `trialBattleBonuss` / `serverOpenTrialAwards` / `campaignCopys` 等歧义配置（或迁移到新 seed）。

### F-02 · 活跃活动任务 `activity_quest_templates` 21 条只读展示、无法领奖（P0）

- **原版证据（observed）**：
  - `activity_quest_templates` 21 行：`questday_index` 1~3 天各 6 条（`need_clear_times`、`award_type`、`award_param`、`tips`、`desc`），另有 id 19/20/21 三批全清奖励（`tips`：第一批 / 第二批 / 第三批任务全部完成，`award_type=61, award_param=100`）。
  - 客户端：`PremiumUI.cs:3168-3250` 渲染任务列表与进度（`activity_quest_mgr.getQuestClearTimes` / `checkQuestFinish` / `checkQuestAwardGot`），`PremiumUI.cs:3518-3520` 发送 `CSActivityQuestAwardGet_0x722`（端口 1826）；`LoginUI.cs:1667-1672` 从登录包 `SCPlayerInfo.activityquests` 初始化 `ActivityQuestManager`。
- **新版现状（observed）**：
  - `apps/server/src/services/quests.ts:773-797` 仅把 21 条映射为 `questTemplates` 只读视图；`apps/client/src/ui/panels/WelfarePanel.tsx:738-752` 仅渲染「活跃任务模板 · 21 项」标签（`tips · N次`）。
  - `apps/server/src/routes/quests.ts` 只有 `/activity/rewards/:id/claim`、`/activity/chests/:rankId/claim`（活跃度奖励轨道与宝箱），**没有** `activity_quest_templates` 的进度记录 / 领取路由；全仓无 `activity_quest_claims` 类状态表，也无 `0x722` 等价接口。
- **影响**：21 条活跃任务（含 3 条全清奖励）不可完成、不可领奖，WelfarePanel 上的模板列表成为死数据。
- **建议**：新增活跃任务进度聚合（按 `quests`/`activitys` 已埋点事件或 dedicated 计数）与 `POST /activity/quest-templates/:id/claim`，奖励映射 `award_type/award_param`（61 对应活跃度积分或按 `treasure_types` 核对），与 `activity_events` 幂等键一致；前端把只读标签改为可领按钮与进度。

### F-03 · 强袭商店 `assault_shop_items`（4,653 行）未接入（P0）

- **原版证据（observed）**：`AssaultShopUI.cs` 读 `assault_shop_item`（`AssaultShopUI.cs:267-283`，`treasure.param[1]` 为数量），购买发送 `cs_assault_shop_buy`（`AssaultShopUI.cs:389-397`，`CSUAssaultShopBuy_0x71B` 端口 1819=0x71B，`cost_assault_score` 为消耗货币字段）；表 `assault_shop_items` 4,653 行。
- **新版现状（observed）**：`wp13-guild-nation.json` 已携带 `assault_shop_items`（4,653 行），但全仓运行时源码 0 引用（仅 `scripts/extract/build-wp13-guild.py` 出现在提取清单）；`apps/server/src/routes/wp13-guild-nation.ts` 的突袭相关路由仅 `state / battle / buy-stamina / buy-double / revive / refresh / finish / claim`，无商店查询 / 购买；客户端 `Wp13AssaultSection.tsx` 无商店 UI。
- **影响**：强袭积分（`assault_score`）无兑换去处，突袭玩法闭环缺奖励出口。
- **建议**：补 `GET /wp13/assault/shop` 与 `POST /wp13/assault/shop/buy`（按表 `cost_assault_score` 扣分、库存 / 限购字段按表真实字段核对），发奖走统一事务与幂等；客户端补「强袭商店」页签。

### F-04 · 珍宝阁（英雄帖商店）`hero_shops`（100 行）未接入（P0）

- **原版证据（observed）**：`ChestRoomUI.cs:157-188` 遍历 `getTemplates("hero_shop")` 生成 100 件商品（`treasure_type=54`「特殊宝石」、`param0`=宝石类型、`param1`=宝石模板，`cost` 全为 1 张英雄帖，`open_time` 与 `Global.character_.craft_match` 比较、服务端开服天数 ≥ `Getdays(server_open_time)` 时解锁，`Global.character_.herotreasures` 记录已兑换实现一次性购买，`quality` 品质）；`ChestRoomUI.cs:299-313` 校验 `hero_token >= 1` 且宝石槽位有余再发 `CSHeroTokenBuy_0x37C`（`ChestRoomUI.cs:341-360`，端口 892=0x37C，回包 `SCHeroTokenBuy_0x37C{operate,cost,bonus}`）；`texts#21067`「所需英雄帖不足，是否前往获取」；`treasure_types#56` 为英雄帖，tooltip「英雄帖可以在珍宝阁中兑换跨服争霸赛绝版秘宝」（`packages/shared/src/formulas/wp7-economy.ts:100` 已存在 `hero_token` 定义）。
- **新版现状（observed）**：
  - `apps/server/src/services/wp13-guild-nation.ts:6497` 仅 `shopItemCount: rowsOf(catalog, 'hero_shops').length`；`apps/client/src/ui/panels/wp13/Wp13CrossServerSection.tsx:340, 497` 仅展示「英雄帖商店 · 100」统计数字；
  - `routes/wp13-guild-nation.ts` 无 `hero_shops` / `hero_token` 购买路由；全仓无 `hero_token` 扣减 / 发放逻辑（仅货币字典与提取脚本出现）。
- **影响**：英雄帖（跨服争霸货币）无获取与消耗闭环，珍宝阁 100 件特殊宝石（绝版秘宝）不可兑换。
- **建议**：补珍宝阁（`hero_shops`）读取与购买接口（校验 `craft_match >= open_time` 与开服天数窗口、宝石槽位容量、已兑换一次性判定、扣 `hero_token`、发 `treasure_type=54` 特殊宝石），并核对英雄帖产出是否已在争霸 / 竞猜 / 神赐奖励中发放（`T7-D2` CC-05 神赐产出是否落 `hero_token` 需一并核对）。

### F-05 · 驰援（营救）玩法子功能缺失：商店兑换 / 资源兑换 / 任务刷新 / 购买次数 / 额外每日奖励 / 一键（P1）

- **原版证据（observed）**：`Assembly-CSharp-firstpass/RescueUI.cs`（1,465 行）与 `RescureFormationUI.cs` 读取 `rescue_bonus_template` / `rescue_quest_template` / `rescue_resource_template` / `rescue_settings`；协议调用 `cs_rescue_quest_refresh`（`:520,573,1021,1255-1262`，端口 1843=0x733）、`cs_rescue_quest_buy`（`:560`）、`cs_rescue_oneclick`（`:586`）、`cs_rescue_quest_enter`（`:696-715,1213-1220`，端口 1841=0x731）、`cs_rescue_daily_bonus_get`（`:783`）、`cs_rescue_shop_buy`（`:899`）、`cs_rescue_resource_exchange`（`:1181`）。相关表：`rescue_shop_items` 3,114 行、`rescue_bonus_templates` 40、`rescue_daily_bonuss` 9、`rescue_refresh_levelup_chances` 10、`rescue_resource_templates` 4、`rescue_settingss` 1、`rescue_user_armys` 184。
- **新版现状（observed）**：`apps/server/src/services/wp13-guild-nation.ts:4906-5037` 只有 `getRescueState` / `challengeRescueQuest` / `claimRescueDaily`，仅使用 `rescue_quest_templates` 与 `rescue_quest_npcs`；`routes/wp13-guild-nation.ts` 仅 `/wp13/rescue/state`、`/quests/:questId/challenge`、`/claim-daily`；`Wp13RescueSection.tsx` 仅 12 营挑战 + 每日嘉奖两个按钮；`rescue_exchange` 仅作为 `packages/shared/src/schemas/wp13-guild-nation.schema.ts:43` 的字面量，无处理逻辑；其余 6 张 rescue 表在运行时 0 引用。
- **影响**：驰援信物 / 商店兑换、资源互换、付费 / 免费刷新任务、购买次数、一键完成、每日额外奖励均不可用，仅剩每日两次简单闭环。
- **建议**：按 `RescueUI.cs` 逐条补齐服务端接口与前端入口；至少先补商店兑换（3,114 行 `rescue_shop_items`）和资源兑换（`rescue_resource_templates`）。

### F-06 · 国战子系统缺口：国家荣耀抽卡、幻影部队、事件 / 击杀奖励与卡牌套装（P1）

- **原版证据（observed）**：
  - 国家荣耀抽卡：`Assembly-CSharp-firstpass/FameHallUI.cs:243-266` 读 `nation_rank_chests`（7 行）与 `nation_rank_chest_items`（136 行，含 weight / quality / general / fragment），`:708-723` 读 `nation_fame_remove_costs`（10 行）作弃牌消耗；发送 `CSNationFameLotteryStart_0x379`（端口 889，`:1138-1145`）与 `CSNationFameLotteryDraw_0x37A`（端口 890，`:1172-1184`）；`texts#20975`「所需战功不足。战功和军衔可通过参加每月举行的跨服国战玩法中获取」。
  - 幻影部队：`NationPhantomUI.cs` / `NationPhantomCallUI.cs`（`texts#20962`「幻影部队{0}」、`#20959`「本城市已存在3个你的幻影部队，无法召唤更多幻影部队」、`#20459` `{0}次`、`#21238`「每次购买价格增加」；字段 `Global.nation_.me.phantom_times`）。
  - 事件 / 奖励：`nation_event_bonuss` 20 行（type/param0/param1 区间 → contribution/reputation）、`nation_event_specials` 11 行（level/damage/relive_time/contribution 修正）；`nation_kill_bonuss` 21 行（rank → reputation）；`nation_card_sets` 5 行（套装 → 卡牌映射）。
- **新版现状（observed）**：
  - `wp13-guild-nation.ts` 国战已实现 `getNationState` / `attackNationCity` / `marchNationCity` / `craftNationCard` / `useNationCard` / `garrisonNationCity` / `settleNationCity`（`:2014-2925`），并读 `nation_events` / `nation_event_templates`（`:2057, 2072, 2349`）做事件名目；
  - 无国家荣耀抽卡 / `nation_rank_chests` / `nation_fame_remove_costs` 消费；无幻影部队相关代码（全仓 grep `幻影` / `phantom` 0 命中）；`nation_event_bonuss`、`nation_event_specials`、`nation_kill_bonuss`、`nation_card_sets` 在运行时 0 引用（仅 `build-wp13-guild.py`）。
- **影响**：国战大玩法缺 4 个子闭环：战功 / 军衔抽卡宝箱、守城幻影部队与召唤响应、事件与击杀奖励发放、卡牌套装效果。
- **建议**：先补事件 / 击杀奖励表接入（低成本、直接闭环现有国战结算），再做国家荣耀抽卡与幻影部队（依赖幻影状态字段与城市容量 3 的持久化设计）。

### F-07 · 八卦双倍活动日配置 `bagua_activitys`（9 行）未消费（P2 · 复核降级）

- **原版证据（observed）**：`Global.cs:1162-1200` `bagua_activity(type, treasuretype)` 读取 `bagua_activity` 表，按 `type` 匹配当前星期（`day` 1=周一…7=周日）返回 2 倍（排除 `treasuretype==36` 法宝与 `0`）；调用点包括 `EightGraphicUI.cs:176,192,201`（八卦图三档 57/63/87 双倍判定）、`EarthPavilionFormationUI.cs:1346`、`SkyTowerLotteryUI.cs:595,640,670,710`（八卦塔抽奖双倍）。表 `bagua_activitys` 9 行（id 1~9，type 1/2/3）。
- **复核补正（observed）**：`bagua_activitys` 在 device / apk 两版的 9 行 `day` 均为 `0`（`table bagua_activitys --fields id,type,day` 已核对），原版 `Global.bagua_activity` 中 `num` 取值为 1~7、`num == day` 永不成立 → 原版当前数据下该函数实际恒返回 1（无任何双倍日生效）。因此本条不是"旧版有、新版缺"的行为差异，而是「配置表已入 seed 但未被消费、且原表本身未启用」的待决策项。
- **新版现状（observed）**：`scripts/extract/build-wp11-pve.py:53, 940-946` 已将 9 行塞入 `data/tables/seed/wp11-pve.json` 的 `config.baguaActivities`，`packages/shared/src/schemas/wp11-pve.schema.ts:290` 有类型声明，运行时 0 读取。
- **建议**：列为低优先级待核对；如产品要开启双倍活动日需先补 `day` 配置（1~7）再在八卦塔 / 八卦图 / 地阁 / 抽奖结算处按 `baguaActivities` 计算倍率；若不复刻则清理 seed 中该字段。

### F-08 · wp13 种子中 36 张表（8,787 行）无运行时消费，部分对应未接入子功能（P2）

以下表已在 `data/tables/seed/wp13-guild-nation.json` 中，但全仓非测试运行时源码 0 引用（仅 `scripts/extract/build-wp13-guild.py` 出现在提取清单）：

| 分类 | 表（行数） | 说明 / 旧客户端证据 |
| --- | --- | --- |
| 天梯 | `ladder_stamina_recovers`(12)、`ladder_bonusrank_bonuss`(50)、`ladder_match_types`(80) | `LadderUI.cs`/`RootUI.cs` 引用 `ladder_stamina_recover`（天梯体力恢复）；另两表旧客户端无显式引用，待核对是否服务端奖励 / 匹配配置 |
| 大乱斗 | `brawl_break_bonuss`(25)、`brawl_win_spiritbonuss`(29)、`brawl_streak_spiritbonuss`(33) | `wp13` 已用 `brawl_win_bonuss` / `brawl_streak_bonuss` / `brawl_rank_bonuss`；三张灵兽 / 击破奖励表未消费 |
| 跨服争霸打造 / 竞猜 | `craft_bonuss`(42)、`craft_shop_items`(9)、`craftworld_bet_bonuss`(30)、`craftworld_bet_choices`(36)、`craftworld_bet_point_params`(15) | 旧客户端 `BetUI.cs` / `CraftWorldBet.cs` 引用 `craftworld_bet_choice`；新版 `wave7-craft-bet.ts` 使用独立 `wave7-craft-bet.json`，未读 wp13 的竞猜 / 打造表 |
| 军团 | `guild_shops`(8)、`guild_shop_bonuss`(62)、`guild_salary_mods`(5)、`guild_reputations`(10)、`guild_war_bonuss`(10)、`guild_babges`(10)、`guild_classs`(5)、`guild_message_types`(8) | 旧客户端未见显式引用，待核对是否旧版服务端 / 残留配置；若为军团商店 / 俸禄 / 帮战奖励则属未接入 |
| 国家 | `nation_rank_chests`(7)、`nation_rank_chest_items`(136)、`nation_fame_remove_costs`(10)、`nation_kill_bonuss`(21)、`nation_card_sets`(5)、`nation_event_bonuss`(20)、`nation_event_specials`(11) | 详见 F-06 |
| 驰援 | `rescue_shop_items`(3,114)、`rescue_bonus_templates`(40)、`rescue_daily_bonuss`(9)、`rescue_refresh_levelup_chances`(10)、`rescue_resource_templates`(4)、`rescue_settingss`(1)、`rescue_user_armys`(184) | 详见 F-05 |
| 强袭 | `assault_shop_items`(4,653) | 详见 F-03 |
| 通用 | `bonus_templates`(6)、`bonuslists`(77) | 奖励预览 / 列表展示表，未见消费 |

- **建议**：逐项按「旧客户端 UI + 协议证据 → 判定未接入；无证据 → 标待核对或清理」处置；至少把 `craftworld_bet_choices` / `brawl_*spiritbonuss` / `ladder_stamina_recovers` 与旧版语义核对后决定是否接入现有玩法。

### F-09 · 越南区域化内容与手机绑定未接入（P2）

- **原版证据（observed）**：
  - `ui_buttons` id=68 `charge_first_time`「越南首充奖励」、id=69 `internet_cafe_bonus`「越南网吧奖励」、id=79 `mobile_bind`「手机绑定」（`MobileBindUI.cs`：`mobile_bind == 0/1/2` 状态与领取按钮，`MainUI.cs:2084-2097` `_mobilebind_check` 依赖 `Character.mobile_bind` / `Global.mobile_url`）；
  - `vietnam_pc_online_awards` 3 行（`seconds` 阈值 + award1/2 type/param）；
- **新版现状（observed）**：全仓 grep `mobile_bind` / `internet_cafe` / `charge_first_time` / `vietnam_pc_online_awards` 0 命中（`apps/server/src`、`packages/shared/src`、`apps/client/src`、`scripts`）。
- **影响**：若面向越南 / 国内渠道发行需补；国服 / 通用版本可明确下线并记录产品决策。
- **建议**：写入产品决策清单，二选一（补接口 + 入口，或标记为「区域化下线」）。

### F-10 · 历史节日活动关卡（`campaign_festivals` type1 9 部 / 节日幻境外）与幻境时间窗（P2）

- **原版证据（observed）**：`campaign_festivals` 77 行（device 版；apk 版 46 行）：`{1: 9, 14: 63, 22: 1, 0: 4}`；type 1「支线」14 部中 9 部带节日窗：261 `蛇年大吉红包拿来`（2014-01~08）、306 `端午品粽大会`、368 `周年勇闯开发组`、656/657/658 `马年马上有钱/有石/牛X`、722 `中秋幻境`、779 `驰援`；`FairySelectUI.cs:65,465` 遍历 `c.m_fests` 过滤节日 / 活动幻境开放窗口。
- **新版现状（observed）**：`campaign_festivals` 仅作为数据进入 `data/tables/seed/wp11-pve.json`，运行时 0 引用；type 1 支线关卡未接入为玩法；type 14 节日幻境（63 部）与 type 22 活动幻境（1 部）已由 v2 `Q-04` 纳入排期（不重复计），但 **9 个 type 1 节日活动关卡不在 Q-04 范围内**。
- **影响**：这批 2014~2015 历史限时活动关卡与窗口数据未接入；如产品不复刻可明确归档。
- **建议**：人工确认是否为过期运营内容；需要复刻时按 `campaign_festivals` 时间窗构活动日历，否则从 `wp11-pve` seed 中清理并在文档标注「历史过期」。

### F-11 · 主线 / 副本掉落表 `campaign_troop_drops`(5,314) 与 `campaign_drops`(2,060) 未消费（P2 · 数据级待核对）

- **原版证据（observed）**：`campaign_troop_drops` 5,314 行（覆盖 766 部战役：type 0 94 部、type 2 108、type 4 319、type 14 63、type 12 37、type 17 36、type 255 35、type 7/10/9/13/1 等），字段含 `idtreasure_type/param1/ratio/reserve/show/star_level`；`campaign_drops` 2,060 行（按战役掉落，含 `star_level`）。
- **新版现状（observed）**：`campaign_troop_drops` 全仓 0 引用；`campaign_drops` 仅 `scripts/extract/build-anecdote-elite.py:11,374,386` 用于外传 / 精英战役奖励；主线 75 章 450 关使用手写 `data/tables/seed/stages.json`（`firstClearRewards` / `clearRewards`）与 `campaign-parity.json`（36 个章节宝箱 / 15 个悬赏 / 473 条星级条件），并非原版按 troop / 星级的掉落表。
- **影响**：主线关卡奖励 / 星级掉落与原版 `campaign_troop_drops` 存在口径差异（非玩法缺失，属数值与掉落数据未对齐）。
- **建议**：若要求主线掉落对齐原版，需新增提取脚本把 `campaign_troop_drops` / `campaign_drops` 并入 `campaign-parity.json` 并在 `campaign` 结算中按 `star_level` 消费；否则在文档明确「主线奖励为自研数值」并停止引用旧表作为真源。

### F-12 · 答题排行 / 双倍奖励配置 `quiz_bonuss`(5 行) 与 `CSQuizBonusRate_0x153` 未接入（P2）

- **原版证据（observed）**：`quiz_bonuss` 5 行（`idtreasure_type/rank_min/rank_max/param0/param1` 按名次段发奖）；`QuizUI.cs:1400-1426` 发送 `CSQuizBonusRate_0x153`（端口 339=0x153，`rate` 0/1，回包 `state/bonus/cost`），页面有 `score_rank` 宝箱（`rchest[myquiz.score_rank]`）。
- **新版现状（observed）**：`apps/server/src/routes/p7-quiz.ts`（197 行）只有 `/p7/quiz/questions` 与 `/p7/quiz/answer`，每题只发固定 `rewardCopper/rewardSpirit`（`:180-208`），无排行宝箱 / `quiz_bonuss` 消费 / 双倍奖励接口。
- **影响**：答题高名次奖励与作答双倍机制缺失（基础答题可玩）。
- **建议**：按 `quiz_bonuss` 补名次结算或明确简化下线。

---

## 四、逐项对比总表

### 4.1 战役类型 `campaign_types`（23 类 × 858 部）

| id | 类型 | 战役数 | 新版状态 | 证据 / 说明 |
| ---: | --- | ---: | --- | --- |
| 0 | 主线 | 71 | ✅ 已接入 | `campaign-parity.json` + `stages.json`（75 章 450 关）+ `campaign` 路由 |
| 1 | 支线 | 14 | 🟡 部分（F-10） | 含测试 / 节日活动关卡；9 部节日窗关卡未作为玩法接入 |
| 2 | 精英外传 | 108 | ✅ 已接入 | `anecdote-elite.json`（427 = 319 英雄外传 + 108 精英外传）+ `p7-pve-towers` 精英试炼抽样 |
| 3 | 试炼 | 7 | ⛔ **F-01** | `campaign_copy_*` 无消费；`p7-pve-towers.trials` 实为 type 2/4 抽样 |
| 4 | 英雄外传 | 319 | ✅ 已接入 | 同上 |
| 5 | 无尽幻境 | 0 | ✅ 等价 | `campaigns` 无 type 5 行；由 `heaven_campaigns` / `heavens`（天界征战）承接 |
| 6 | 工会副本 | 0 | ✅ 等价 | `campaigns` 无 type 6 行；`wave6c-guild-boss` 独立 seed 实现 |
| 7 | 四象封魔 | 24 | ✅ 已接入 | `p7-pve-towers` sealDevil / `wp11-pve` sealMonster |
| 8 | 特殊 | 12 | ✅ 已接入 | 作为内嵌战斗配置被主城妖魔 / 天神 / 国战 / 地阁等系统使用 |
| 9 | 洞天 | 10 | ✅ 已接入 | `p7-dongtian-grave`（dongtians 14） |
| 10 | 地宫探宝 | 24 | ✅ 已接入 | `p7-dongtian-grave`（graves 23） |
| 11 | 木人巷 | 16 | ✅ 已接入 | `wp11-pve` dummy（木人巷） |
| 12 | 外传幻境 | 37 | 📋 已登记（v2 Q-04） | 未开工，不计新遗漏 |
| 13 | 橙将幻境 | 9 | 📋 已登记（v2 Q-02） | 未开工，不计新遗漏 |
| 14 | 节日幻境 | 63 | 📋 已登记（v2 Q-04） | 未开工，不计新遗漏 |
| 15 | 八卦图 | 5 | ✅ 已接入（⚪ F-07 配置未消费，原版 `day=0` 当前亦无双倍） | `wp11-pve` bagua；`bagua_activitys` 未消费 |
| 16 | 神将录 | 1 | ✅ 已接入 | `wp8-progression` general_book_templates 83 |
| 17 | 天赋突破 | 60 | ✅ 已接入 | `hero-systems` challengeTalent + `talent_templates` 60 |
| 18 | 迷宫怪物 | 1 | ✅ 已接入 | `trial-maze` 生成迷宫怪物（`trial-maze.ts:1816`） |
| 19 | 要塞征伐 | 11 | ✅ 已接入（🟡 F-03 商店缺失） | `wp13` assault |
| 20 | 灵兽飞升 | 25 | ✅ 已接入 | `spirits-parity` spiritAscendCampaigns 25 + `spirits.ts` |
| 21 | 镇妖塔 | 1 | ✅ 已接入 | `wp11-pve` zhenyaota 200 层 |
| 22 | 活动幻境 | 1 | 📋 已登记（v2 Q-04） | 未开工，不计新遗漏 |
| 255 | 旧版残留 / 混合 | 39 | ⚪ 参考（不单独接入） | 含旧主线段 / 无尽幻境1-2 / 工会副本Boss 等历史行，部分被新系统取代 |

### 4.2 主界面 `ui_buttons`（92 项）

- 83 项已有对应新版入口或等价系统（主城 / 征战 / 将领 / 布阵 / 部队 / 资源 / 对战 / 社交 / 任务 / 招募 / 灵兽 / 帮派 / 好友 / 比武 / 法宝 / 护符 / 探宝 / 木人机关 / 练功房（实为 training_* 表，见 F-01 说明）/ 天赋 / 神将 / 运镖 / 珍宝图鉴 / 八卦图 / 神将录 / 每日排行 / 签到 / 首充 / 目标活动（`register_awards`）/ 试炼迷宫 / 俱乐部 / 将星录 / 科技树 / 友情值抽奖 / VIP福利 / 活动战役（`wp13` 要塞）/ 残卷抄录 / 龙仙界 / 聚灵（龙仙界 salary）/ 驰援 / 封神榜 / 洛书 / 战魂钱币兑换 / 将领升阶 / 法宝熔炼 / 橙魂兑换 等）。
- **异常 / 未接入（9 项）**：
  - 44 `training` 主界面练功 → **F-01**（原版为 `TrialUI` 试炼，新版同名「练功房」数据源不同）
  - 55 `fairy` 幻境 → 📋 v2 Q-02 / Q-04
  - 56 `mg_guanyu`、66 `mg_yangjian`、84 `mg_doumuyuanjun` 橙将任务 → 📋 v2 Q-01 / Q-03
  - 73 `premium_zhaozilong` 精彩活动赵子龙 → 📋 v2 P-01 / P-02 / P-03
  - 68 `charge_first_time` 越南首充奖励、69 `internet_cafe_bonus` 越南网吧奖励、79 `mobile_bind` 手机绑定 → **F-09**

### 4.3 玩法模块（`MODULES.md` 38 模块）

| 模块 | 状态 | 说明 |
| --- | --- | --- |
| 1 武将养成 / 2 灵兽 / 3 兵种编队 / 4 装备 / 5 神器 / 6 宝石 / 7 符文 / 8 护符 / 9 战斗技能 / 22 科技 / 23 迷宫与试炼 / 25 古墓 / 27 打造与附魔 / 30 天界与神殿 / 31 镇妖塔 / 35 剧情 / 36 物品资源 / 37 排行榜 | ✅ 已接入 | 对应 wp8/wp9/wp10/wp11/wp15/p7-* 种子与服务均有写链路 |
| 10 副本征战 | ✅ 主体 / ⛔ F-01 / 📋 Q-02 Q-04 / 🟡 F-10 | 见 §4.1 |
| 11 通天塔 | ✅ | `wp11-pve` bagua / `p7-pve-towers` tower |
| 12 封魔 | ✅ | `p7-pve-towers` sealDevil + `wp11-pve` sealMonster |
| 13 天梯 | 🟡 | 主链路已实现；`ladder_stamina_recovers` 等 3 表未消费（F-08） |
| 14 竞技与乱斗 | ✅ / 🟡 | 竞技、大乱斗、积分赛已实现；大乱斗灵兽奖励表未消费（F-08） |
| 15 国战与城池 | 🟡 | 主链路已实现；国家荣耀抽卡 / 幻影 / 事件与击杀奖励未接入（F-06） |
| 16 军团 | ✅ / 🟡 | 军团基础 / 任务 / 科技 / 副本 Boss / 神树 / 抽奖已实现；`guild_*` 8 表未消费待核对（F-08） |
| 17 好友与聊天 | ✅ | wp14b |
| 18 运营活动 | ✅ 主体 / 🟡 | `activitys` 活跃度、p97 商业化 / 节日 / 限时商店、wp14b 签到 / 在线 / 排行 / 回归等已实现；缺 F-02、F-07、F-10 |
| 19 新手与签到 | ✅ | wp14b + quests |
| 20 任务与成就 | ✅ / 🟢 F-02 | 主线 / 师门 / 国家 / 新兵 / 成就已实现；活跃活动任务缺领奖 |
| 21 建筑城池 | ✅ | wp12-content |
| 24 救援 | 🟡 | F-05 |
| 26 训练 | ⚠️ | 新版「练功房」消费 `training_*`（旧客户端 0 引用）；原版 `training` 按钮实为 TrialUI（F-01） |
| 28 答题 | 🟡 | 基础答题可用；`quiz_bonuss` / 双倍奖励未接入（F-12） |
| 29 寻宝 | ✅ | wp12 treasureCodex |
| 32 强袭 | 🟡 | 主体已接；商店缺失（F-03） |
| 33 商城与商业化 | ✅ 主体 / 🟡 | wp7 / p97 / vip 全覆盖；英雄帖商店（F-04）、越南区域化（F-09）缺失 |
| 34 抽奖 | ✅ | p97 / wp14b（周末抽奖、金币抽奖等） |
| 38 系统与版本 | ✅ | 除手机绑定（F-09）外无玩法缺口 |

### 4.4 运营活动表组核对结果

| 活动组 | 表 | 新版状态 |
| --- | --- | --- |
| 每日活跃（activitys 24 / activity_rewards 6 / activity_treasures 6 / activity_rewardrates 110 / activity_ranks 4） | `quests.ts` `/activity` + 奖励轨 / 宝箱 | ✅ |
| 活跃任务模板（activity_quest_templates 21） | 只读展示 | ⛔ **F-02** |
| 在线奖励 / 在线抽奖 / 周末抽奖 / 友情抽奖 / 每日排行 / 签到 / 7 日登录 / 注册奖励 / 回归 / 新年 / 每日奖励 / 等级奖励 / 新手系列 / 金币抽奖 | wp14b `social-events`（`/events/*` 全套路由） | ✅ |
| 消费活动 / 累计消费 / 首充 / 首单 / 基金 / 礼包 / 团购 / 充值活动 / 圣将 / 抽奖活动 / 神赐 | p97-monetization-events | ✅ |
| 圣诞 / 新年 / 节日抽奖 / 限时商店 / 创角 | p97-festivals / p97-limited-shops / p97-creation | ✅ |
| 八卦双倍活动日（bagua_activitys 9） | 仅 seed 携带；原表 day=0 当前无实际双倍 | ⚪ **F-07（P2 待核对）** |
| 越南 PC 在线奖励（vietnam_pc_online_awards 3） | 0 引用 | 🟡 **F-09** |
| 节日活动关卡时间窗（campaign_festivals 77） | 仅 seed 携带 | 🟡 **F-10**（其中 63+1 部幻境已由 Q-04 覆盖） |

### 4.5 已核实「无需当作缺失」或「已登记」的相邻项

- 天界征战 `heaven-campaigns`、营救任务 `rescue_quest_*`、建筑任务 `building_quests`（14 行，`open_level` 全 999 原版未开放）、`special_event=1` 的 69 位活动武将、普通 `quests.json` 8 类 159 条任务：沿用 v2 §6.1 结论，不在本次重复列出。
- 已登记待办（不重复计入新遗漏）：
  - **Q-01** 神将专属任务条件解析 / 前置武将（`hero-systems.ts:1504` 的 `422→3003`、`:1756-1757` 的 `468` 跳过、`:1982/:3141` 的 `condition1*2` 仍在 main）；
  - **Q-02** 9 部橙将幻境（46 节点）与 `star_level & 2` 徽章进度；
  - **Q-03** `quest_gens` 跨链解锁状态；
  - **Q-04** 幻境统一入口框架（4 页签 110 部战役）与战役宝箱；
  - **P-01**～**P-03** 明月 / 赵云专属任务收拢、`premium_quest_new` 误用下线（`wave6c-premium-quests.ts` 仍在）；
  - **P-04 / P-05** 紫将奖池与 Wave 6C 审查报告剩余阻断项；
  - 在研 `D-01`～`D-05`（工作区未提交的脚本 / 种子 / 新 `scripts/extract/lib/origin_tables.py`）。

---

## 五、配置表级清点附录

### 5.1 旧版 551 表中在 `js-next` 运行时源码 / 脚本 / seed 键名里均 0 引用的 29 张表

- **玩法 / 活动相关（已归入 F 系列或属数据级缺口）**：`campaign_troop_drops`(5,314 — F-11)、`vietnam_pc_online_awards`(3 — F-09)、`quiz_bonuss`(5 — F-12)、`general_origins`(78 — 老「同源武将形态」关系表，Q-02 `doHaveGeneral` 判定可能需取数)、`general_adjusts`(101 — 旧表，语义待核对)。
- **静态 / 展示 / 运行时参考（不算玩法缺口）**：`consume_tips`(125)、`material_types`(60)、`treasure_filters`(9)、`table_versions`(7)、`item_qualitys`(7)、`general_battle_types`(7)、`general_attribs`(6)、`general_type_attacks`(4)、`campaign_troop_ranks`(3)、`sign_models`(3)、`chest_models`(3)、`mobile_client_versions`(2)、`client_versions`(1)、`general_slots`(1)、`localization_strings`(5)。
- **已由 `p7-quiz.json` / `create_namess` 等价覆盖的旧源表**：`quiz_questions`(500)、`quiz_answers`(2,000)、`quiz_rightanswers`(500)、`quiz_difficultys`(4)、`name_first_male1s`(260)、`name_first_male2s`(259)、`name_first_female1s`(260)、`name_first_female2s`(260)、`name_lasts`(357)。

### 5.2 seed 已携带但运行时源码 0 消费的表 / config（本次核对重点）

- **wp11-pve.json**：`campaign_festivals`(77)、`campaign_signs`(68)、`campaign_copys`(911)、`campaign_copy_categorys`(118)、`campaign_copy_troops`(1,396)、`campaign_copy_troop_armys`(10,198)、`campaign_fk_bonuss`(1)，以及 `config.baguaActivities`(9)、`config.trialBattleBonuss`(5)、`config.serverOpenTrialAwards`(14)、`config.campaignTypes`(23)、`config.battleTypes`(3)、`config.sealDevilCampaigns`(24)、`config.anecdotes`(10) —— 对应 F-01 / F-07 / F-10（`campaign_copys` / `copy_*` 为试炼与幻境共用数据源，Q-04 落地时可复用）。
- **wp13-guild-nation.json**：36 张表 / 8,787 行未被运行时读取，见 F-08 明细表（含 F-03、F-05、F-06 相关表）。
- **p7-quiz / p97-creation 等**：旧表名不再出现但数据已被等价种子承载（`p7-quiz.json` 500 题、`p97-creation.json` `create_namess` 319 行），不算缺口。

---

## 六、建议补录 backlog 与优先级

| 优先级 | 项 | 最小动作 |
| --- | --- | --- |
| **P0（建议下一批立刻排）** | F-01 主界面练功 / 试炼（TrialUI，type 3 试炼 + `trial_battle_bonuss` + `server_open_trial_awards` + `campaign_copy_*`） | 新建独立 trial 服务 / 路由 / seed / 入口，替换 `activityId 14` 错配埋点 |
| **P0** | F-02 活跃活动任务 21 条领奖 | 补进度聚合 + `/activity/quest-templates/:id/claim` + 前端按钮 |
| **P0** | F-03 强袭商店 4,653 行 | 补 `/wp13/assault/shop` 与 `buy` 路由 + 客户端页签 |
| **P0** | F-04 英雄帖商店 100 行 | 补 `hero_shops` 购买接口、核对 `hero_token` 产出与 `craft_match` 窗口 |
| **P1** | F-05 驰援商店 / 资源兑换 / 刷新 / 购买次数 / 每日额外奖励 | 按 `RescueUI.cs` 7 个协议逐条补；先做商店与资源兑换 |
| **P1** | F-06 国战：国家荣耀抽卡、幻影部队、事件 / 击杀奖励、卡牌套装 | 先接 `nation_event_bonuss` / `nation_kill_bonuss` 发奖，再做荣耀抽卡 / 幻影 |
| **P2** | F-07 八卦双倍活动日配置（原表 `day=0`，当前原版亦无实际双倍） | 产品决定是否启用：启用则先补 `day` 配置再按 `Global.bagua_activity` 接入结算，否则清理 seed |
| **P2** | F-08 wp13 36 张未消费表（8,787 行）逐项核对（天梯恢复 / 大乱斗灵兽 / 打造竞猜 / 军团 / 国家） | 输出「接入 or 清理」清单，不一次性批量改 |
| **P2** | F-09 越南首充 / 网吧 / 手机绑定 | 产品决策：补接口或标记区域化下线 |
| **P2** | F-10 历史节日活动关卡 9 部 / 幻境时间窗 | 与 Q-04 一并评估复刻或归档 |
| **P2** | F-11 掉落表 `campaign_troop_drops` / `campaign_drops` 与手写 `stages.json` 口径 | 决定是否补提取脚本对齐原版掉落，或文档标注自研数值 |
| **P2** | F-12 答题 `quiz_bonuss` / 双倍奖励 | 补名次奖励与双倍接口，或明确简化下线 |

> 备注：以上「建议最小动作」只给出接入方向，实施前仍需按仓库约定（`docs/AGENTS.md` §2 开工必有任务单、§5.7 测试反锚定、§5.6 串行门禁）出正式任务单并核对原表字段后落地。

---

## 七、后续拍板回填（2026-12-31）

> 本节为审计报告出具后的产品拍板记录，不改变上文历史结论。

- P2（F-07～F-12）已于 2026-12-31 由用户全部按推荐默认拍板：F-07 选 A（清理未消费配置，保持原版无任何双倍日）；F-08 等 F-03/F-05/F-06 合入后分诊，`ADOPT` 只登记开单、`CLEANUP` 直接删 seed/脚本/schema 并同步测试、`craft_shop_items` 并入 F-04；F-09 选 D-F09-1（`ui_buttons` 68/69/79 与 `vietnam_pc_online_awards` 标记区域化/历史运营下线，仅文档登记）；F-10 选 A（`campaign_festivals` 与 9 部节日关卡归档不接入，Q-04 剩余 3 页签暂不排期）；F-11 选 A（主线保持 `stages.json` 自研数值，旧掉落表不接入）；F-12 选 S1（本地分数映射名次 + 档位奖，不做完整排行榜；细节子项已于同日第二轮拍板：正确率档位阈值、VIP≥3 全领=该档×3、三箱同奖 pick 仅记录、每题奖励与档位奖叠加且结算幂等）。
- 详见 [`docs/plans/PARITY-P2-PRODUCT-DECISIONS.md`](../../docs/plans/PARITY-P2-PRODUCT-DECISIONS.md)。
- **P2 执行收口（2026-12-31，分支 `feat/parity-p2-f07-f12`）**：F-07 / F-10 已从 `wp11-pve.json` 移除未消费 `bagua_activitys`、`campaign_festivals` 与 `config.baguaActivities`（60→58 表，`619b070`），F-11 确认 72 个 seed 无未消费副本并保留提取脚本引用；F-09 仅作区域化/历史运营下线登记（无代码改动）；F-08 完成 36 张表全量分诊（`EQUIVALENT` 16 / `ADOPT` 3 / `DEFER` 17 / `CLEANUP` 0，`008bc8b`），另建 `F-08a`～`F-08c` 子单，`craft_shop_items` 并入 F-04；F-12 完成 S1 最小落地与三箱结算 UI（SQLite `0032` / PG `0030`，`b2e1fcf`）。
