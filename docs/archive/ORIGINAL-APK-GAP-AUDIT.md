# 《将神》原版 APK 全量内容缺口审计报告

- **审计分支**：`audit/original-apk-gap`（基于 `main` 新建，保留工作区现场）
- **审计日期**：2026-12-22
- **数据基线**：
  - 原版 APK 解包全量配置表：`raw_assets/_decoded_tables.pkl`（**551 张表**）、`ui_buttons`（**92 个原版功能入口**）、`campaign_types`（**23 种战役地图类型**）、`treasure_types`（**100 种资源/道具类型**）、`raw_assets/apk_unpacked` & `original_motion_fx`（2,885 个 Unity AssetBundle / 93 条原版音频）
  - 重制版现行代码：`js-next`（16 个路由文件 / 105 个 API 端点 / 20 个 `seed` 表 / 10 个核心玩家面板）

---

## 一、重点核查：征战星级评分 & 累计星级奖励（及征战子系统缺口）

### 1.1 现状核查（为什么玩家感觉「没有」）
- **战斗引擎与后端**：`packages/shared/src/battle/engine.ts:627-631` 已按我方阵亡人数判定星级（0 阵亡 = 3★，1 阵亡 = 2★，≥2 阵亡 = 1★，战败 = 0★）；`apps/server/src/routes/campaign.ts:166,174` 已把最高星级写入 `campaign_progress.stars`，且 `/campaign/sweep` 已强制要求 `progress.stars >= 3`。
- **前端展示残缺**：
  - `EventResultModal.tsx` 与 `StageBriefingDrawer.tsx` 里虽有星级图标，但**征战大地图节点 `CampaignMapStage.tsx:118` 通关后只渲染一颗固定单星 `<Star />`**，玩家在地图上看不到每关是 1★ / 2★ / 3★，也没有章节总星数（如 `12/18 ★`）或全局累计星数统计。
- **累计星级奖励完全缺失（0 实现）**：
  - 原版存在 `campaign_star_awardss`（**35 档累计星级奖励**，60★ 起步、每 60★ 一档直至 2,100★，交替发放强化石 20~100 与高阶装备碎片 6~8 片）。
  - 当前 `js-next` **无此配置表、无 DB 领取记录表、无 `/campaign/star-awards` 查/领接口、无前端进度条与宝箱 UI**。

### 1.2 征战模块其余原版遗漏
| 原版表 / 数据 | 规模 | 原版机制 | 当前 `js-next` 状态 |
|---|---|---|---|
| `campaign_star_awardss` | 35 档（60~2100★） | 征战累计星级宝箱（强化石 + 装备碎片） | **未接入** |
| `campaign_chests` + `campaign_chest_drops` | 16 宝箱 / 40 掉落 | 地图散落的金宝箱/银宝箱，推图途中点击开启 | **未接入** |
| `campaign_troop_conditions` + `campaign_condition_types` | 473 条 / 5 类 | 特殊通关限制（回合限定、人数限定、指定将领出战、主角限定兵种、无伤限定） | **未接入** |
| `newbie_troop_awards` | 15 条 | 特定主线 BOSS 首杀悬赏（妖王/姜子牙/魔家四将等额外金币/钱币） | **未接入** |
| `campaigns` 非主线战役地图 | 858 张地图（主线 71 + **支线 14 + 精英外传 108 + 英雄外传 319 + 橙将/外传/节日幻境 109 + 镇妖塔/木人巷/天赋突破/灵兽飞升等**） | 多线征战体系（含 `anecdote_rewards` 外传奖励、精英掉落抽奖） | 仅接主线 75 章 450 关；**支线/精英外传/英雄外传/各类幻境均未接入** |

---

## 二、五大类原版未纳入 / 半成品缺口总览

### 类目 A：「只读目录壳子」（已导表并有 `GET` 接口，但无真实玩法/写操作闭环）
当前 `apps/server/src/routes/p7-systems.ts` 中以下系统**仅有只读 `GET` 展示，无任何 `POST/PUT` 交互、无 DB 状态、无战斗或养成结算**：

1. **同盟 / 军团系统**（原版 16 张 `guild_*` 表：`guild_campaigns`, `guild_campaign_bosss`, `guild_raid_bonuss`, `guild_tech_templates`, `guild_shops`, `guild_lotterys`, `guild_war_bonuss`, `guild_salary_mods` 等）
   - 现状：仅 `GET /p7/guild-nation` 在 `AdventurePanel` 展示静态数据；**创建/加入同盟、同盟捐献与升级、同盟科技、同盟副本（BOSS 战）、同盟战、同盟商店/抽奖/俸禄**全部未实现。
2. **国战系统**（原版 13 张 `nation_*` 表：官渡之战 47 城、61 城邻接、13 种计略卡、军衔/战功/突围战/荣耀大厅宝箱）
   - 现状：同上仅只读展示；无城池行军占领、计略卡、军衔成长与战功兑换。
3. **跨服/多人 PVP 与协作玩法**（`GET /p7/pvp-coop` 仅静态展示）：
   - **天梯赛**（7 张 `ladder_*` 表：段位、连胜分、排名奖励、天梯密店）
   - **比武大乱斗**（7 张 `brawl_*` 表：鼓舞、连胜/终结奖励、排名奖励）
   - **跨服团战**（9 张 `teamfight_*` 表：47 城地图、矿点采集、炮塔、Buff、荣誉商店）
   - **要塞征讨**（4 张 `assault_*` 表：10 级据点、征讨体力/积分、4,653 条商店项）
   - **烽火驰援**（9 张 `rescue_*` 表：12 关营救任务、NPC 刷新、四色信物、3,114 条商店项）
4. **深度将领养成（兵书 / 将领升阶 / 神将星盘）**（`GET /p7/progression` 在 `GrowthPanel` 仅只读展示）：
   - **神将录 / 兵书**（`general_book_templates` 83 条 + `general_book_user_armys` 614 条）
   - **将领升阶 / 名将录抽卡**（`general_shengjie_*` 7 张表、4,940 条升阶节点 + 将令抽卡 + 将印兑换）
   - **神将星盘**（`divine_general_star_starts` 9 树 + `divine_general_stars` 450 节点）
   - **残卷抄录**（`tech_book_copy_settings`，对应 `ui_buttons#83`）

---

### 类目 B：完全未接入的原版核心玩法与系统（0 实现）

#### 1. 战斗与布阵机制缺口
- **原版 8 大阵型系统**（`formation_templates` 8 行：天覆阵+15%暴击、鸟翔阵+20%命中、地载阵+10%免伤等 + `formation_set` 洛书 `ui_buttons#90`）：当前 `FormationPanel` 仅为自由九宫格摆位，无阵型选择、阵型特效加成与随声望解锁阵位。
- **木人巷 / 木人机关**（`dummy_challenge_settings` + `dummy_challenge_templates` 32 关 + 16 张木人巷地图，`ui_buttons#54`）：30 级开放的限时 10 回合木人闯关。
- **镇妖塔（200 层）**（`zhenyaota_templates` 201 行 + `zhenyaota_bounss` 200 行）：原版 90 级高阶爬塔（注意：当前 `PveTowersPanel` 的通天塔是按 `skytower_templates` 八卦图 5 模板做的，200 层镇妖塔未接）。
- **兑泽寺**（5 张 `lake_temple_*` 表：1,000 条奖励、78 条条件模板、6 类限制条件、兑泽体力/积分）：条件限制型挑战副本。
- **无尽幻境 / 各类幻境**（`heavens` 2 模式 / `heaven_campaigns` 13 关 + 外传幻境 37 / 橙将幻境 9 / 节日幻境 63）：含橙将解锁前置（如关羽、杨戬、斗姆元君幻境徽章）。
- **地阁灵兽副本**（`earthpavilion_rewards` 63 行 + `earthpavilion_spirit_beasts` 5 行）。
- **跨服争霸赛 & 竞猜**（`craft_*` 5 表 + `craftworld_bet_*` 4 表 + 英雄帖兑换 `hero_shops` 100 项）与 **积分赛**（`pointrace_bonuss` 14 档）。

#### 2. 武将 / 灵兽 / 装备 / 科技养成缺口
- **封神榜（神格系统）**（`god_list_*` 8 张表：116 神格位、22 神性元素、5,221 升级项、16,762 消耗项、216 条神格成就，`ui_buttons#89`）。
- **将星录**（`general_upgrades` 8,800 行 + `general_upgrade_exp_consumes`，`ui_buttons#77`）：将领独立星录等级与全队属性加成。
- **武将羁绊 / 组合加成**（`general_groups` 67 组 + `general_group_bonuss` 21 条加成）。
- **武将专属任务 & 橙将招募链**（`general_quests` 15 条 + `premium_general_quests`，如紫将关羽→橙将关羽、杨戬、斗姆元君）。
- **将领天赋突破**（`talent_templates` 60 条 + `talent_params` + 60 张天赋突破战役，`ui_buttons#58`）。
- **将领聚魂 / 炼魂体系**（`general_soul_*` 6 张表 + `orange_soul_exchanges` 蓝魂/紫魂/橙魂/红魂招募与转化，`ui_buttons#43/#57`）：当前聚贤馆为通用抽卡，未接原版聚魂炉/魂魄招募。
- **武将练功房 & 巡查训练**（`training_*` 6 张表、`training_template_exps` 900 行、`general_patrol_templates` 6 级、`meditation_exps` 110 级挂机冥想，`ui_buttons#44`）。
- **灵兽 2 阶 / 3 阶 & 龙仙界飞升 & 聚灵 & 龙珠上供**（`spirit_*` 20 张表：10 只灵兽、5 种龙珠上供、365 个灵兽技能、820 条灵兽特技、25 关灵兽飞升副本 `spirit_ascend_*`，`ui_buttons#61/#85/#86/#87`）：当前仅有极简灵兽列表。
- **装备活化 / 合成 / 炼化（玄铁）/ 套装 / 特技**（`equipment_sets` 5 套、`equipment_specialitys` 160 条特技、`equipment_forge_*` 7 张表、`equipment_accessorys` 40 饰品、`enchant_dig_*` 采石系统 `ui_buttons#48`）：当前装备仅做到基础强化与洗炼。
- **法宝熔炼 & 高阶铭石进阶**（`artifact_forge_*` 3 表、`artifact_upgrade_advanced*` 3 表、`artifact_zhihengs` 制衡，`ui_buttons#42/#76`）。
- **声望 & 官职俸禄系统**（`reputations` 81 级 + `rank_templates` 29 级官职从平民到高阶、每日俸禄与全局伤害加成，`ui_buttons#45/#46`）。
- **珍宝图鉴 / 拼图**（`puzzle_*` 3 表，`ui_buttons#63`）。

#### 3. 主城经营、世界地图与趣味小游戏缺口
- **主城 147 种建筑 & 建造图纸/建材 & 浮空岛扩建**（`building_*` 18 张表：`building_islands` 35、`building_drawing_drops` 280、`building_products` 45、`building_monsters` 主城妖魔、`building_interact_drops` 主城交互）：当前主城仅保留 6 座核心建筑。
- **主城奇遇分支事件**（`city_events` 45 事件 / `city_event_branchs` 110 分支 / `city_event_results` 94 结果）& **地区巡查随机事件**（`patrol_events` 13 事件 / `area_patrol_bonuss` 6 档）。
- **世界大地图 & 16 座城池 & 资源点抢占**（`world_city_templates` 16 城、`world_resources` 9 级资源点、`resource_templates` 15 种可抢占资源点，对应 `newbie_helps#16`）。
- **灵气采集翻牌小游戏**（`managather_specialcardss` 10 种特殊牌，对应 `newbie_helps#13`）。
- **斩妖训练（封妖经验）**（`sealmonster_*` 4 表，`ui_buttons#60`）。
- **战魂钱币兑换**（`practice_money_exchanges` 460 行 + `practice_exchanges` 51 级，`ui_buttons#91`）。

#### 4. 任务、活跃度、社交与商店系统缺口
- **完整任务体系**（`quests` 159 条、`quest_types` 8 类：主线任务/紧急任务/师门任务等、`quest_rewards` 166 条、`newbie_quests` 22 条）：当前 `WelfarePanel` 仅有少量静态成就领取，无主线/每日/紧急任务追踪。
- **每日活跃度 & 活跃宝箱**（`activity_quest_templates` 21 项 + `activity_ranks` 4 档宝箱，20/100/160 活跃度，`ui_buttons#31`）。
- **称号成就系统**（`achievements` 14 个限时/荣誉称号，如「天下第一」「万王之王」「将神神策」）。
- **好友系统 & 友情值抽奖**（`buddy_events` 9、`buddy_list_levels` 4、`friend_lottery_*` 3 表 135 奖池项，`ui_buttons#23/#80`）。
- **多商店体系**：
  - 常规市场与回购（`shops` 105 项）
  - 神秘商店 & 特殊日商店（`mystery_shop_*` 3 表 280 项）
  - 兑换商店（`exchange_shop_*` 3 表）
  - 限时特卖商店（`shop_limits` 3,774 场 / `shop_limit_items` 15,096 项）
  - VIP 每日礼包 & VIP 每日商店（`vip_daily_gifts` 21 / `vip_daily_shops` 38）
  - 跨服英雄帖珍宝阁（`hero_shops` 100 项）
- **邮件系统**（原版无独立静态配置表，属运行时系统，当前完全缺失；发奖/排行结算/CDK 补偿等均缺少邮件收件箱）。

---

### 类目 C：原版数据/资产已解包但未全量接线或大幅裁剪
1. **数据体量裁剪**：
   - `buildings`：原版 147 条 → 当前 seed 仅 6 条（4%）
   - `tech-tree`：原版 `tech_tree_node_templates` 1,200 节点 / `tech_tree_node_infos` 8,926 行 → 当前 seed 仅 41 条
   - `specialitys`（特技表）：原版 **1,415 条** + `passive_effect_types` **84 种被动机制** + `battle_buffers` **19 类 / 48 效果** → 当前战斗引擎仅覆盖核心子集
   - `items`：原版 629 条 → 当前 seed `items.json` 62 条（`p7-items-codex.json` 仅做图鉴展示）
   - `heroes`：原版 `general_templates` 448 条（401 唯一名）→ 当前 seed 395 条
   - `scenarios`：919 段 / 4,245 条对白已入表，但触发器仅接入 `PRE_BATTLE` / `POST_BATTLE`（原版 `scenario_triggers` 有 11 种触发时机）
   - `new_system_tips`（24 条原版解锁预告）& `newbie_helps`（24 条变强指引）& `newhints`（8 条加载提示）& `quotes`（49 条名言）：均未接入 UI
2. **音频与美术资产**：
   - 原版音频共 93 条（`battle_sound` 88 + `bgm_campaign` 1 + `bgm_capital` 1 + `ui_sound` 3），当前 `sfx_v2` 仅接入 39 个 MP3。
   - `raw_assets/original_motion_fx` 中含 2,884 个原版 Unity bundle（含技能特效 `skill_animations` 541 条、`troop_animations` 222 条、`battle_fields` 24 种战场地形），当前仅抽取部分贴图与模型。

---

### 类目 D：运营 / 商业化 / 限时活动系统（按需选择性接入）
- **新手与成长福利**：7 日登录（`seven_days_login_bonuss`）、新手 7 日目标（`newbie_days_awards`）、等级礼包（`level_awards` 21 档 + `newbie_levelup_awards` 6 档）、在线时长奖励（`online_awards_templates` 7 档）、在线抽奖（`online_lottery_*` 240 项）、周末抽奖（`weekend_lotterys`）、每日排行（`daily_ranking_*` 5 表）、老玩家回归礼（`return_gifts` 9 档）。
- **充值与商业化活动**：首充奖励（`first_order_bonuss` / `first_recharge_awards`）、成长基金（`fund_templates` / `fund_returns`）、累充/单充活动（`recharge_activity_*` 4 表）、消费返利/抽奖（`consume_activity_*` / `gold_consume_lotterys`）、团购（`groupon_*`）、节日抽奖（春节/圣诞/通用节日 `festival_lottery_*`, `christmas_*`, `chinese_new_year_*`）、神将限时活动（`sp_general_event_*` / 限时礼包将 `packgeneral_*`）。
- **区域遗留（无需接入）**：`vietnam_pc_online_awards`（越南网吧奖励）、`charge_first_time`（越南首充）、`anti_addicteds`（旧版防沉迷）。

---

## 三、建议的分阶段落地优先级

| 优先级 | 主题 | 建议纳入项 | 理由 |
|---|---|---|---|
| **P0（立即可做、体感最强）** | **征战闭环补完** | ① 大地图节点 1~3★ 展示 + 章节/总星数统计；② 接入 `campaign_star_awardss` 35 档累计星级宝箱（DB + API + 进度条 UI）；③ 地图金银宝箱（`campaign_chests`）与 BOSS 首杀悬赏（`newbie_troop_awards`） | 直接命中玩家最直观的推图正反馈缺失，数据齐全、改动面清晰可控 |
| **P1（核心策略与日常闭环）** | **战斗策略 + 每日目标** | ① 原版 8 大阵型（`formation_templates` 暴击/命中/免伤等加成）；② 每日活跃度 & 4 档活跃宝箱（`activity_*`）+ 主线/日常任务（`quests`）；③ 邮件收件箱；④ 神秘商店 & 常规市场（`shops` / `mystery_shop_*`） | 补齐“推图→领星级/活跃/任务奖励→商店买资源→换阵型破关”的完整日活循环 |
| **P2（把只读壳子变成真玩法）** | **深度养成 & 副本补完** | ① 将领升阶/神将星盘/兵书由 `GET` 只读改为可培养可生效；② 武将羁绊（`general_groups`）与声望官职俸禄（`reputations` / `rank_templates`）；③ 装备套装/特技（`equipment_sets` / `equipment_specialitys`）；④ 精英外传/英雄外传、木人巷、200 层镇妖塔 | 现有 `p7-progression.json` 等数据已在仓内，改造成本低、长线留存增益大 |
| **P3（中后期大型社交/活动）** | **同盟 + 国战 + 跨服 + 封神榜** | ① 同盟（创建/捐献/科技/副本/商店）；② 封神榜（`god_list_*`）与灵兽飞升/龙珠上供；③ 国战 47 城、天梯、乱斗、团战、烽火驰援；④ 运营活动（7 日目标、成长基金、节日抽奖等） | 属于中后期大型模块，依赖稳定玩家基数与多人交互，适合作为独立大版本推进 |
