# 《将神》原版 vs 新版全功能核心玩法 0→1 对照与全量排查计划书

| 字段 | 内容 |
|---|---|
| **文档编号 / 版本** | `JS-PARITY-AUDIT-MASTER-001` / `v1.0` |
| **创建日期** | `2026-12-25` |
| **适用工作区** | `E:\google\workspace\js\js-next`（Monorepo：`@js/shared` + `@js/server` + `@js/client`，PostgreSQL 16 + SQLite 双端 Drizzle） |
| **原版唯一真源（SSOT）** | `E:\google\workspace\js\raw_assets\_decoded_tables.pkl`（**551 张非空表 / 209,428 行**）、`_table_names.json`（571 槽，含 20 个 schema-only 空槽）、`ui_buttons`（**92 个原版功能入口**）、`actions`（**269 个核心行为**）、`Assembly-CSharp.dll`（250 `*UI`）+ `Assembly-CSharp-firstpass.dll`（70 `*UI`）、`pbdata.dll`（301 个运行时状态类）、`_legacy_audio`（93 条原版音频）、`original_motion_fx`（2,884 Unity Bundles） |
| **新版排查基线** | `apps/server/src/routes/`（36 路由文件）、`apps/server/src/services/`（49 服务文件）、`apps/client/src/ui/panels/`（83 面板组件）、`packages/shared/src/`（战斗引擎、公式、契约与解锁表） |
| **核心铁律** | **「只换皮，不动骨」——本次重制升级仅更新画风、UI、布局与 3D 表现；原版所有核心玩法、数值规则、状态机、产出闭环与交互逻辑原则上 100% 保持不动，禁止擅自删减、魔改、降级或用壳子替代。** |

---

## 一、总纲：排查目标、核心红线与偏差分级标准

### 1.1 为什么必须做本次全量 0→1 排查
经过 Phase 1–10 的快速迭代，新版 `js-next` 虽然已搭起庞大的路由与面板骨架（36 路由 / 83 面板），但在实际体验与迁移回溯中暴露出大量结构性残缺：
1. **核心玩法被“改写”或“降维”**：例如将原版机制替换为简化版（聚魂改抽卡、147 种城建缩为 6 座核心建筑、多阶段迷宫/洞天简化为单次点击、双轨解锁被压扁等）；
2. **数据导表了但未真进逻辑**：大量原版配置表只导出了 JSON 或只做了列表展示，未真正接入 `simulateBattle` 战斗引擎、`player-modifiers` 战力管线或事务结算；
3. **入口断链与体验割裂**：后端和子面板已经写完，但主界面 HUD、玩法抽屉、主城建筑或新手引导没有正确挂载，或者多个独立大玩法被硬塞进一个面板的深层 Tab，导致玩家玩不到、找不到或交互残缺；
4. **子流程缺胳膊少腿**：只做了“列表 + 领奖/单次战斗”，漏掉了原版的刷新、回购、拆解、继承、降级、批量操作、特殊条件校验、冷却清除、防重领或邮件结算闭环。

### 1.2 六大偏差类型定义（排查登记必填代码）
| 代码 | 类型 | 判定标准 |
|---|---|---|
| **`D1`** | **功能遗漏** | 原版表 / `ui_buttons` / `actions` / `*UI` / 协议明确存在的功能或子流程，新版完全缺失（0 实现）。 |
| **`D2`** | **机制篡改** | 新版擅自改变了原版核心玩法规则、消耗货币、触发条件、胜负/评星/掉落逻辑或解锁路径。 |
| **`D3`** | **深度阉割** | 原版多层级、多槽位、多阶段或大表驱动的玩法，新版被简化为固定公式、固定几层或极简子集。 |
| **`D4`** | **入口断链** | 服务端接口或前端组件存在，但玩家无法从正常游戏流（HUD / 主城 / 抽屉 / 跳转）触达，或被错误解锁条件挡住。 |
| **`D5`** | **数值/引擎失真** | 配置表未全量接线、特技/被动/Buff/套装/神格未进入真实战斗引擎或 `player-modifiers`，或前后端公式不一致。 |
| **`D6`** | **只读/占位壳** | 仅有 `GET` 静态展示、空壳按钮、硬编码假数据、未落库或缺少事务幂等/防重领闭环。 |

### 1.3 严重度分级与排查状态机
- **严重度**：
  - **`S0（阻断级）`**：核心玩法缺失、核心循环断裂、无法进入/报错、数据不落库或刷资源漏洞。
  - **`S1（严重级）`**：核心规则被篡改、关键子流程缺失（如缺少洗炼/降级/特殊条件/敌方灵兽）、养成属性未生效于战斗。
  - **`S2（中等级）`**：边缘分支/批量操作/冷却清除/特定档位奖励遗漏、部分表行未全量接线、文案/提示偏差。
  - **`S3（轻微级）`**：音效/特效映射缺失、非阻塞提示文案、排序/展示细节微差。
- **排查状态**：`[未开始]` → `[排查中]` → `[发现偏差]` → `[修复中]` → `[待实机复验]` → `[已验收-100%对齐]`

### 1.4 单个玩法「从 0 到 1」标准六步排查 SOP
接手任意一张任务卡（`AUDIT-01` ~ `AUDIT-16`）时，**严禁只看文档或只看文件名下结论**，必须逐项完成以下 6 步实证核查：
1. **Step 1 · 原版基线拆解**：核对 `raw_assets/_decoded_tables.pkl` 对应原版表的全量字段与行数、`ui_buttons`、`actions`，必要时核对 `Assembly-CSharp.dll` / `Assembly-CSharp-firstpass.dll` / `pbdata.dll` 中的真实状态字段与协议流程。
2. **Step 2 · 入口与解锁核查**：核对 `GAMEPLAY_UNLOCK_RULES`（`packages/shared/src/formulas/gameplay-unlocks.ts`）、`BottomNavBar.tsx`、`GameplayMenuDock.tsx`、`ModalHost.tsx`、主城建筑入口与新手引导触发链，确认「何时出现、从哪进入、未解锁表现」。
3. **Step 3 · 配置数据全量核查**：比对 `data/tables/seed/` 与原版表行数、字段完整度，排查是否存在“只取前 N 条”“字段被丢弃”“未知 `treasure_type` 被静默吞掉”。
4. **Step 4 · 服务端状态机与事务核查**：逐行读对应 `routes/*.ts` 与 `services/*.ts` 及 Drizzle 表结构（SQLite + PG 双端），确认所有读写操作、次数/CD、每日/每周刷新窗（`ctx.now()`）、并发幂等与防重领约束是否完备。
5. **Step 5 · 战斗引擎与数值生效核查**：若涉及属性/技能/Buff/套装/阵型/灵兽/神格，必须核查 `packages/shared/src/battle/` 与 `player-modifiers.ts` / `battle-context.ts`，确认**真正在战斗与战力面板生效**，而非只存库不计算。
6. **Step 6 · 客户端交互与 MuMu 12 真机走查**：逐按钮核查对应 `.tsx` 面板的真实交互（无死按钮、无占位文案、错误态/禁用态/红点/刷新正确），并在 MuMu 12（`640×360` DPR=3, WebView 110）走通从 0 到 1 完整操作闭环。

---

## 二、全项目 16 大业务域总览与排查排期矩阵

> 下表覆盖原版 **551 张非空表 + 20 空槽 + 92 按钮 + 269 行为 + 320 UI 类 + 协议-only 玩法 + 93 音频**，无任何遗漏。

| 任务编号 | 业务域名称 | 覆盖原版表数 | 核心原版入口 / 行为 | 新版主要代码落点 | 波次 | 优先级 | 状态 |
|---|---|---:|---|---|---|---|---|
| **AUDIT-01** | 创角、主角星阶/星灵与双轨解锁引导 | 16+ | `#27/#28/#29/#15`、`new_system_tips`(24)、`newbie_quests`(22) | `auth.ts`, `main-hero.ts`, `onboarding.ts`, `gameplay-unlocks.ts`, `ui/onboarding/` | Wave 1 | **P0** | `[已完成 → 见总报告]` |
| **AUDIT-02** | 核心战斗引擎、特技/被动/Buff 与战力构成 | 30 | `#5/#7/#34`、`specialitys`(1415)、`passive_effect_types`(84)、`buff_tables`(294) | `packages/shared/src/battle/`, `formulas/battle-value.ts`, `battle-context.ts`, `BattleOverlay.tsx` | Wave 1 | **P0** | `[已完成 → 见总报告]` |
| **AUDIT-03** | 布阵、8 大阵型与洛书多套预设 | 2 (+5空槽) | `#4/#35/#90`、`formation_templates`(8)、`_character_formation_set*` | `services/formations.ts`, `formulas/formations.ts`, `panels/formation/*` | Wave 1 | **P0** | `[已完成 → 见总报告]` |
| **AUDIT-04** | 主线征战、星级宝箱、金银宝箱、悬赏与自动征战 | 11 | `#2/#24/#37`、`campaign_star_awardss`(35)、`campaign_troop_conditions`(473) | `routes/campaign.ts`, `services/campaign-parity.ts`, `panels/campaign/*` | Wave 1 | **P0** | `[已完成 → 见总报告]` |
| **AUDIT-05** | 灵兽全链条（开场施法/敌方灵兽/5槽/龙珠/龙仙界） | 23 | `#17/#61/#85/#86/#87`、`spirit_skills`(365)、`campaign_spirit_beasts`(941) | `routes/spirits.ts`, `services/spirits*.ts`, `battle/engine.ts`, `panels/spirit/` | Wave 1 | **P0** | `[已完成 → 见总报告]` |
| **AUDIT-06** | 武将招募、聚魂炼魂、羁绊、天赋突破、橙将链与练功房 | 42 | `#3/#12/#16/#43/#44/#56/#57/#58/#66/#73/#84`、`general_templates`(448) | `routes/hero.ts`, `heroes-growth.ts`, `services/hero-systems.ts`, `RecruitHallPanel.tsx`, `panels/wp9/*` | Wave 2 | **P0** | `[已完成 → 见总报告]` |
| **AUDIT-07** | 深度武将养成（将星录/神将录/将星挑战/名将升阶/神将星盘/残卷） | 24 (+2空槽) | `#10/#14/#59/#65/#77/#83/#92`、`general_upgrades`(8800)、`general_shengjies`(4940) | `routes/p7-wp8-progression.ts`, `services/wp8-*.ts`, `panels/p7/Wp8ProgressionPanel.tsx` | Wave 2 | **P1** | `[已完成 → 见总报告]` |
| **AUDIT-08** | 装备、玄铁、采石、护符、法宝、宝石、符石与 1200 科技树 | 62 | `#11/#13/#42/#48/#49/#51/#76/#78`、`tech_tree_node_templates`(1200) | `routes/p7-artifact-gem.ts`, `wp10-equipment-tech.ts`, `EquipmentPanel.tsx`, `Wp10EquipmentPanel.tsx`, `TechTreeCanvas.tsx` | Wave 2 | **P1** | `[已完成 → 见总报告]` |
| **AUDIT-09** | 高阶 PVE 副本全景（13 大副本子系统 + 答题） | 64 (+1空槽) | `#26/#40/#47/#50/#54/#55/#60/#64/#74`、`campaigns`(858)、`maze_*`、`zhenyaota_*` | `routes/p7-pve-towers.ts`, `p7-quiz.ts`, `wp11-pve.ts`, `PveTowersPanel.tsx`, `Wp11PvePanel.tsx`, `AdventurePanel.tsx` | Wave 3 | **P1** | `[已完成 → 见总报告]` |
| **AUDIT-10** | 主城经营（147建筑）、奇遇事件、主城妖魔、巡查翻牌与拼图 | 42 | `#1/#19/#25/#38/#52/#53/#63`、`buildings`(147)、`city_events`(45)、`puzzle_*` | `routes/capital.ts`, `wp12-content.ts`, `BuildingModal.tsx`, `Wp12ContentPanel.tsx`, `scenes/capital/` | Wave 3 | **P1** | `[已完成 → 见总报告]` |
| **AUDIT-11** | 经济、多商店、回购、扩容、VIP 权益、资源兑换与商城边界 | 27 (+1空槽) | `#6/#18/#20/#33/#39/#81/#91`、`shops`(105)、`mystery_shop_*`、`vip_*`、`treasure_types`(100) | `routes/shop.ts`, `cdk.ts`, `p10-player-mall.ts`, `ShopPanel.tsx`, `mall/*`, `mall-v2/*` | Wave 3 | **P0** | `[已完成 → 见总报告]` |
| **AUDIT-12** | 任务、活跃度（24行为+4宝箱）、称号、声望官职与门派 | 20 | `#9/#30/#31/#32/#45/#46`、`quests`(159)、`activitys`(24)、`rank_templates`(29)、`factions`(11) | `routes/quests.ts`, `services/quests.ts`, `WelfarePanel.tsx`, `Wp9HubPanel.tsx`, `PlayerHubPanel.tsx` | Wave 3 | **P1** | `[已完成 → 见总报告]` |
| **AUDIT-13** | 神将榜、同盟、国战 47 城与 6 大跨服/协作 PVP + 宝库/荣耀大厅 | 82 (+4空槽) | `#21/#22/#41/#82/#88`、`guild_*`(16)、`nation_*`(13)、`ladder/brawl/teamfight/assault/rescue/craft` | `routes/wp13-guild-nation.ts`, `p7-systems.ts`, `ArenaPanel.tsx`, `panels/wp13/*` | Wave 4 | **P2** | `[已完成 → 见总报告]` |
| **AUDIT-14** | 封神榜（116神格）、世界 16 城抢占与完整 16 段押镖 | 19 (+1空槽) | `#62/#89`、`god_list_*`(8)、`world_city_*`(6)、`convoy_*`(5) | `routes/wp14a-godlist-world.ts`, `panels/wp14a/*` | Wave 4 | **P2** | `[已完成 → 见总报告]` |
| **AUDIT-15** | 社交、邮件、好友、切磋、预设对决、雕像、战报与侦查 | 9 (+协议only) | `#8/#23/#36/#80`、`buddy_*`、`friend_lottery_*`、`hero_statue_bonuss`、协议-only | `routes/mail.ts`, `wp14b-social-events.ts`, `wp15-social.ts`, `MailModal.tsx`, `ChatDrawer.tsx`, `panels/wp15/*` | Wave 4 | **P2** | `[已完成 → 见总报告]` |
| **AUDIT-16** | 全量活动（非商业化 + 42 张限时/商业化表）与音频/剧情资产 | 81 | `#67/#71/#72`、`shop_limits`(18870行)、节日/充值/基金/签到/排行、93音频 | `routes/p97-*.ts`, `p7-scenarios.ts`, `panels/p97/*`, `events-v2/*`, `wp14b/SocialEventsPanel.tsx` | Wave 4 | **P2** | `[已完成 → 见总报告]` |

> **2026-12-26 状态同步**：上述 16 大业务域（Wave 1–5）已全部完成只读审查，完整差异汇总与下一步「先美术资源底座升级、后全量玩法修复」排期见 [`FULL-GAMEPLAY-PARITY-DIFF-REPORT-20261225.md`](./FULL-GAMEPLAY-PARITY-DIFF-REPORT-20261225.md)。

> **说明**：另有 11 张纯区域/平台/版本号遗留表（`vietnam_pc_online_awards`、`anti_addicteds`、`client_versions`、`mobile_client_versions`、`table_versions`、`localization_strings`、`name_first_*`/`name_lasts`）与 5 个平台遗留按钮（`#68/#69/#70/#75/#79`）以及 9 个非玩法 schema（`equipment_log`、`gameversion`、`general_test`、`name_exclude`、`tooltip`、`creates`、`templates1~3`），在 `AUDIT-16` 末尾单列**豁免复核清单**，确保 551/551 表、20/20 空槽、92/92 按钮、269/269 行为 100% 有账可查。

---

## 三、16 大业务域从 0 到 1 逐项对照与排查任务卡

---

### AUDIT-01：创角、账号流程、主角体系与双轨解锁/新手引导

- **任务目标**：确保新号从进入游戏、创角、选兵种、剧情触发、新手任务、功能逐级解锁到主角转职/星阶/星灵成长，与原版体验和规则 100% 一致。
- **原版基线**：
  - 表：`create_armys`(6)、`create_namess`(319)、`create_eventss`(34)、`exp_require_characters`(120)、`exp_requires`(110)、`army_star_starts`(4)、`army_stars`(760)、`star_techs`(196)、`new_system_tips`(24)、`new_system_tip_icons`(14)、`newbie_quests`(22)、`newbie_quest_types`(12)、`newbie_helps`(24)、`newhints`(8)、`quotes`(49)、`scenarios`(919)/`scenario_sections`(4245)/`scenario_types`(4)/`scenario_triggers`(11)
  - 入口/行为：`ui_buttons` `#15 army_star`、`#27 char_train`、`#28 char_resource`、`#29 char_info`；`actions` `#16 StarTechUpgrade`、`#84 ArmyStarUP`
- **新版代码落点**：`routes/auth.ts`、`routes/main-hero.ts`、`routes/p7-scenarios.ts`、`services/main-hero.ts`、`services/main-hero-talents.ts`、`services/onboarding.ts`、`packages/shared/src/formulas/gameplay-unlocks.ts`、`formulas/main-hero-forms.ts`、`formulas/star-progression.ts`、`ui/onboarding/*`、`ui/hud/NextUnlockCard.tsx`、`ui/hud/GameplayMenuDock.tsx`、`ui/panels/hero/MainHeroFormSection.tsx`

#### 0→1 逐项对照排查清单
| 序号 | 子玩法 / 检查项 | 原版核心设计（不得改动） | 新版排查重点（疑似遗漏/魔改点） | 偏差代码 | 状态 |
|---|---|---|---|---|---|
| 01.1 | **创角与初始兵种** | 6 种初始职业/性别 (`create_armys`)、319 组随机姓名 (`create_namess`)、34 条创角/全服播报 (`create_eventss`) | 检查 `AuthModal.tsx` 与 `auth.ts` 是否完整支持 6 职业选择、随机名库与初始主角属性/技能，有无被简化成单主角 | | `[未开始]` |
| 01.2 | **主角经验与等级上限** | `exp_require_characters`(120 级主角曲线) 与 `exp_requires`(110 级武将曲线) 严格分离，武将等级受主公等级约束 | 核对 `formulas/stats.ts` 与 `player-state.ts` 是否直接查原版曲线表，而非用二次函数近似 | | `[未开始]` |
| 01.3 | **主角 4 形态与 760 阶星阶** | `army_star_starts`(4 形态) × `army_stars`(760 阶 = 4×190 阶)，每阶对应消耗、属性加成与进阶解锁技能 (`GeniusUI.c_army_star_up`) | 核对 `main-hero.ts` / `MainHeroFormSection.tsx` 是否支持 4 形态切换与完整 190 阶，还是被简化成“六流派”或少量阶数 | | `[未开始]` |
| 01.4 | **星灵系统（196 行全表）** | `star_techs`(196 行) 星座点亮、消耗灵气、每颗星灵对应精准属性与前置节点 | 核对 `star-progression.ts` 与 `GrowthPanel.tsx`：是否已替换掉早期的 3 级近似模型，196 行是否全量生效于战力与战斗 | | `[未开始]` |
| 01.5 | **双轨功能解锁节奏** | `new_system_tips`(24 条) + `scenarios` 定义「等级 AND 主线关卡」双轨解锁；未解锁入口在主界面隐藏，触发时播飞入动画 | 核对 `GAMEPLAY_UNLOCK_RULES`、`BottomNavBar.tsx`、`GameplayMenuDock.tsx`、`Wp12HudEntry.tsx`：检查是否仍有入口绕过解锁表、或解锁等级/前置关与原版 `new_system_tips` 不一致 | | `[未开始]` |
| 01.6 | **新手任务与聚光灯指引** | 22 条 `newbie_quests` + 12 类 `newbie_quest_types` + 引导手指与步骤闭环（获廖化→布阵→升星灵→强化武器等） | 核对 `onboarding.ts` 与 `ui/onboarding/`：22 条是否全部可触发、可完成、可领奖？切屏/刷新后指引状态是否丢失或卡死？ | | `[未开始]` |
| 01.7 | **剧情 11 类触发器与变强指引** | `scenario_triggers` 11 类（战前/战后/入城/首招/解锁/按钮/任务/布阵等）；战败弹出 24 条 `newbie_helps` 跳转对应养成 | 核对 `p7-scenarios.ts` 与 `ScenarioOverlay.tsx`、`EventResultModal.tsx`：除战前/战后外其余 9 类触发器是否真触发？战败变强按钮是否能直达面板？ | | `[未开始]` |
| 01.8 | **92 个 `ui_buttons` 入口全量映射** | 原版 92 个功能入口（去除 5 个平台 OUT 项剩 87 个）每个都有清晰可达的界面入口 | 逐一核对 87 个有效 `ui_buttons` 在新版客户端中的**真实点击路径**（记录「从主城出发几步可达」），标记任何孤儿/死链入口 | | `[未开始]` |

---

### AUDIT-02：核心战斗引擎、特技/被动/Buff 与战力计算体系

- **任务目标**：验证战斗核心规则（出手顺序、怒气、伤害、暴击/闪避/格挡/反击、1,415 特技、84 被动、294 Buff、24 地形）与战力评分构成是否忠实于原版，杜绝“换皮变成假数值对撞”。
- **原版基线**：
  - 表：`armys`(11,730)、`army_templates`(551)、`army_categorys`(376)、`army_schools`(10)、`army_sizes`(16)、`army_names`(2,371)、`skills`(3,165)、`specialitys`(1,415)、`passive_effect_types`(84)、`buff_tables`(294)、`battle_buffers`(19)、`battle_buffer_effects`(48)、`battle_effects`(562)、`battle_fields`(24)、`battle_types`(3)、`battle_cds`(15)、`cooldowns`(6)、`battle_report_storages`(1)、`battle_value_categorys`(8)、`battle_value_ranks`(8)、`battle_values`(110)
  - 入口/行为：`ui_buttons` `#5 army`、`#7 battle`、`#34 troop_attack`；`actions` `#135 CooldownClear`
- **新版代码落点**：`packages/shared/src/battle/engine.ts`、`buffs.ts`、`parity.ts`、`parity-effects.ts`、`targeting.ts`、`types.ts`、`formulas/battle-value.ts`、`apps/server/src/services/battle-context.ts`、`apps/client/src/battle/*`、`apps/client/src/scenes/battle/*`、`apps/client/src/ui/overlays/BattleOverlay.tsx`、`BattleHud.tsx`

#### 0→1 逐项对照排查清单
| 序号 | 子玩法 / 检查项 | 原版核心设计（不得改动） | 新版排查重点（疑似遗漏/魔改点） | 偏差代码 | 状态 |
|---|---|---|---|---|---|
| 02.1 | **兵种体系与克制关系** | 10 派系 (`army_schools`) / 376 兵种类别 (`army_categorys`) / 551 模板 (`army_templates`) / 11,730 部队实例 (`armys`)，含物攻/法攻/辅助定位与射程 | 检查 `engine.ts` 与 `targeting.ts`：攻击目标选择（前排优先/后排切入/竖排/横排/十字/全体/血量最低）是否 100% 对齐原版技能范围定义 | | `[未开始]` |
| 02.2 | **回合流程与出手顺序** | 回合开始（灵兽施法）→ 双方按先攻/站位交替出手 → 回合末持续伤害/回血/Buff 衰减 → 最大回合数判负 | 核对 `engine.ts` 行动队列生成规则：是否严格区分先手方与站位号顺序，是否存在我方全打完再轮敌方的错误改写 | | `[未开始]` |
| 02.3 | **怒气/士气与技能释放** | 普攻/受击攒怒、满怒放绝技、特殊被动开局满怒/回怒/减怒/沉默禁怒 | 核对 `engine.ts` 怒气获取、上限、消耗与 `skills`(3,165) 映射，排查是否大量武将退化为同质化普攻+倍率大招 | | `[未开始]` |
| 02.4 | **核心战斗公式（伤害/暴击/格挡/闪避/反击/破击）** | 物理/法术防御减伤、暴击与韧性（免爆）、命中与闪避、格挡与破击、反击触发、伤害浮动与保底 1 血 | 逐项核对 `engine.ts` 公式系数与判定优先级（闪避→格挡→暴击→护盾→免死），排查是否存在未参与计算的二级属性 | | `[未开始]` |
| 02.5 | **1,415 特技 / 84 被动 / 294 Buff 覆盖率** | `specialitys`(1,415)、`passive_effect_types`(84)、`buff_tables`(294)、`battle_buffers`(19)/`effects`(48) | **重点深查**：审计 `parity.ts` 与 `parity-effects.ts` 实际实现了多少种 `passive_effect_types`（列出已实现 vs 静默忽略/No-op 清单） | | `[未开始]` |
| 02.6 | **24 种战场地形与战斗类型** | `battle_fields`(24 种地形背景与效果)、`battle_types`(3 类)、`battle_cds`(15) 与 `cooldowns`(6) 战斗 CD 清除 | 核对战斗场景是否按关卡加载对应地形及加成；检查 `CooldownClear` 在各玩法的 CD 扣费逻辑 | | `[未开始]` |
| 02.7 | **全系统属性汇总管道（`player-modifiers`）** | 装备/强化/洗炼/套装/护符/法宝/宝石/符石/星灵/主角星阶/科技树/羁绊/官职/将星录/神将录/神将星盘/名将升阶/封神榜/灵兽特技/同盟科技全部入战 | 逐条核对 `battle-context.ts` + `wp8-modifiers.ts` + `wp9-modifier-loader.ts`：检查是否存在“存了库但没加进战斗快照”的断链系统 | | `[未开始]` |
| 02.8 | **战力构成与对比（8 大维度）** | `battle_value_categorys`(8：星灵/装备/灵兽/招募/法宝/护符/神将/主角星阶)、`battle_value_ranks`(8 档 S/A/B/C)、`battle_values`(110) | 核对 `formulas/battle-value.ts` 与 `wp15/PowerTab.tsx`：前端展示与后端战力是否同源，8 维度评分是否按 110 行原版基准计算 | | `[未开始]` |
| 02.9 | **战斗播报、倍速、跳过与确定性回放** | 同 seed 确定性重演；支持 1x/2x/3x 倍速、战斗跳过（VIP/已通条件）、战报完整重播 | 核对 `BattleOverlay.tsx` 与 `SpectateBattleOverlay.tsx`：跳过战斗是否真跑完整引擎、回放是否与实战逐帧一致 | | `[未开始]` |

---

### AUDIT-03：布阵、8 大阵型与洛书多套预设系统

- **任务目标**：核查布阵格子维度、上阵人数解锁、8 大阵型加成、洛书多套预设切换与装备/法宝/神格唯一性校验是否完全符合原版。
- **原版基线**：
  - 表：`formation_templates`(8)、`newbie_formations`(16)；休眠空槽：`formation_core_*`(5)；协议-only：`_character_formation_set` / `_character_formation_set_general` / `_character_formation_set_general_location`
  - 入口/行为：`ui_buttons` `#4 formation`、`#35 troop_formation`、`#90 formation_set`
- **新版代码落点**：`services/formations.ts`、`packages/shared/src/formulas/formations.ts`、`schemas/formations.schema.ts`、`panels/FormationPanel.tsx`、`panels/formation/*`

#### 0→1 逐项对照排查清单
| 序号 | 子玩法 / 检查项 | 原版核心设计（不得改动） | 新版排查重点（疑似遗漏/魔改点） | 偏差代码 | 状态 |
|---|---|---|---|---|---|
| 03.1 | **布阵网格与上阵人数曲线** | 原版九宫格/4×4 阵位规则、随等级/声望逐步开放 3→4→5→6→7 将上阵（含主角必上阵规则） | 核对 `FormationGrid.tsx` 与 `formations.ts`：网格行列定义、前后排判定、最大上阵人数解锁曲线是否与原版一致 | | `[未开始]` |
| 03.2 | **8 大阵型全量与战斗生效** | 天覆(暴击+15%)、鸟翔(命中+20%)、地载(免伤+10%)、蛇蟠(抵挡+20%)、风扬(闪避+12%)、龙飞(伤害+10%)、虎翼(免爆+20%)、云垂(先制/反击+20%) | 核对 `formations.ts` 与 `engine.ts`：8 阵解锁条件、站位要求、加成数值是否全部进入战斗计算且在战力预览实时刷新 | | `[未开始]` |
| 03.3 | **洛书多套阵容预设（`formation_set`）** | 支持多套预设保存「阵型 + 主角兵种/技能 + 上阵将领 + 阵位 + 绑定的武器/防具/护符/法宝/神格槽」，一键原子切换 | 核对 `FormationSetsPanel.tsx` 与后端：切换预设时是否同步还原装备/法宝/护符/神格？是否存在跨套复制装备/法宝漏洞？ | | `[未开始]` |
| 03.4 | **新手固定阵与阵型侦察** | `newbie_formations`(16 行) 仅用于新手教学预览不覆盖玩家预设；PVP/切磋支持 `CSFormationScoutPlayer` 侦察对手阵型 | 核对新手阵型引导及 PVP 阵型侦察是否已接线且做了隐私脱敏 | | `[未开始]` |
| 03.5 | **休眠 Schema `formation_core_*` 核验** | `dbdata.dll` 存在 5 个阵核空槽，原客户端无数据 | 确认无伪造数据，登记为“待服务端数据包核验” | | `[未开始]` |

---

### AUDIT-04：主线征战、星级宝箱、金银宝箱、悬赏与自动征战

- **任务目标**：核查 71 章主线征战、关卡敌人构成与掉落、1~3★ 评星、35 档累计星级宝箱、地图金银宝箱、BOSS 首杀悬赏、473 条特殊通关条件及自动征战状态机。
- **原版基线**：
  - 表：`campaign_star_awardss`(35)、`campaign_chests`(16)、`campaign_chest_drops`(40)、`newbie_troop_awards`(15)、`campaign_troop_conditions`(473)、`campaign_condition_types`(5)、`campaign_troops`(5,210)、`campaign_troop_armys`(32,935)、`campaign_troop_drops`(5,314)、`campaign_drops`(2,060)、`campaign_troop_ranks`(3)
  - 入口/行为：`ui_buttons` `#2 Campaign`、`#24 chapter`、`#37 troop_auto`；`actions` `#2 CampaignBattle`、`#131 CampaignAuto`
- **新版代码落点**：`routes/campaign.ts`、`services/campaign-parity.ts`、`formulas/campaign-conditions.ts`、`panels/CampaignPanel.tsx`、`panels/campaign/*`

#### 0→1 逐项对照排查清单
| 序号 | 子玩法 / 检查项 | 原版核心设计（不得改动） | 新版排查重点（疑似遗漏/魔改点） | 偏差代码 | 状态 |
|---|---|---|---|---|---|
| 04.1 | **主线章节与关卡部队真源** | 原版 71 主线章（`campaigns` 主线集）+ `campaign_troops`(5,210) + `campaign_troop_armys`(32,935) 真实敌方阵容与 `campaign_troop_drops`(5,314) 掉落 | 核对 `campaign.ts` 与 `data/tables/seed/`：当前 75 章 450 关是否与原版主线章/节一致？敌人是否用原版 `campaign_troop_armys` 而非固定 6 人模板？ | | `[未开始]` |
| 04.2 | **评星规则与地图 1~3★ 展示** | 0 阵亡=3★、1 阵亡=2★、≥2 阵亡=1★；地图每个已通节点显示真实 1~3★，章节显示 `已获/总星`，全图显示总星数 | 核对 `CampaignMapStage.tsx`、`StageStars.tsx`、`CampaignPanel.tsx`、`EventResultModal.tsx`：是否存在固定单星或星数未实时刷新 | | `[未开始]` |
| 04.3 | **35 档累计星级宝箱（60~2,100★）** | `campaign_star_awardss`(35 档，60★ 起每 60★ 一档至 2,100★，交替发强化石与高阶装备碎片)；后 13 档需含外传星数 | 核对 `CampaignStarAwardsModal.tsx` 与后端：35 档配置、外传星数汇总、一键领取、防重领约束是否全通 | | `[未开始]` |
| 04.4 | **地图金银宝箱与 BOSS 首杀悬赏** | 16 个地图散落宝箱 (`campaign_chests` + 40 掉落) 推图途中点击开启；15 条主线 BOSS 首杀悬赏 (`newbie_troop_awards`) | 核对地图宝箱节点渲染、领取条件（击败前置怪）、首杀悬赏展示与防重领 | | `[未开始]` |
| 04.5 | **473 条 5 类特殊通关条件** | `MAX_ROUNDS`（回合限）、`MAX_UNITS`（人数限）、`REQUIRE_HERO`（指定将）、`REQUIRE_MAIN_FORM`（主角兵种限）、`NO_DAMAGE_HERO`（无伤） | 核对 `campaign-conditions.ts` 与 `campaign.ts`：5 类条件是否都在战斗结算中真实校验？条件失败时是否允许通关但不给条件星/额外奖励？ | | `[未开始]` |
| 04.6 | **自动征战（`CampaignAuto`）与扫荡边界** | 已通普通关支持自动再战/自动推进状态机（服务端逐步跑 `simulateBattle`、扣粮草、实时掉落、支持中途停止与刷新续跑）；首通禁扫荡 | 核对自动征战是否被偷懒做成“瞬间发奖”或“仅 3★ 扫荡”，检查粮草不足/背包满/战败停止条件与战报摘要 | | `[未开始]` |
| 04.7 | **征战进度持久化与重置** | `_character_campaign*` 完整记录可见/解锁/通关/击杀/重置次数/刷新时间 | 核对数据库表与每日重置逻辑，确保跨天/断线不丢进度 | | `[未开始]` |

---

### AUDIT-05：灵兽全链条系统（开场施法 + 敌方灵兽 + 5 槽 + 龙珠 + 龙仙界）

- **任务目标**：确保灵兽不只是“静态加面板”，而是完整还原原版 23 张表的**每回合开场施法、敌我双灵兽、5 技能槽与 5 槽独立灵格、5 色龙珠上供转化、8 大灵兽特技与 25 关龙仙界飞升**。
- **原版基线**：
  - 表（23 张）：`spirit_beasts`(10)、`spirits`(10 阶)、`exp_require_spirits`(100)、`spirit_trainings`(2)、`spirit_beast_awards`(4)、`spirit_skills`(365)、`spirit_skill_types`(43)、`spirit_skill_energy_templates`(10)、`campaign_spirit_beasts`(941)、`skytower_spirit_beasts`(50)、`earthpavilion_spirit_beasts`(5)、`spirit_fruit_types`(5)、`spirit_fruit_skills`(100)、`spirit_fruit_specs`(40)、`spirit_fruit_transforms`(5)、`spirit_spec_types`(8)、`spirit_specs`(820)、`spirit_spec_exps`(100)、`spirit_ascend_campaigns`(25)、`spirit_ascend_salarys`(52)、`spirit_ascend_salary_costs`(10)、`spirit_ascend_stamina_costs`(20)、`spirit_skill_upgrade_chances`(5)、`spirit_skill_upgrade_treasures`(3)、`spirit_exchanges`(1)
  - 入口/行为：`ui_buttons` `#17 army_spirit`、`#61 spirit2`、`#85 spirit3`、`#86 spirit_ascend`、`#87 spirit_fariy_gather`；`actions` `#63/#92/#93/#95/#157/#227/#228/#229/#247`；原版 UI：`SpiritUI`/`SpiritUI_3`/`SpiritSkillUpgradeUI`/`SpiritRankupUI`/`SpiritExchangeUI`/`SpiritFairyUI`/`SpiritFairyGatherUI`/`SpiritAscendCampaignUI`/`SpiritBeastUI`/`SpiritBuySkillUI`
- **新版代码落点**：`routes/spirits.ts`、`services/spirits.ts`、`services/spirits-config.ts`、`packages/shared/src/battle/engine.ts`、`schemas/spirits-parity.schema.ts`、`panels/spirit/SpiritPanel.tsx`、`ui/overlays/SpiritCastBanner.tsx`

#### 0→1 逐项对照排查清单
| 序号 | 子玩法 / 检查项 | 原版核心设计（不得改动） | 新版排查重点（疑似遗漏/魔改点） | 偏差代码 | 状态 |
|---|---|---|---|---|---|
| 05.1 | **灵兽出战、切换与进阶培养** | 10 只灵兽（虬龙/蛟龙/角龙/蟠龙/应龙等）、10 阶进化、100 级经验；仙果/金币培养含双倍/暴击/大暴击；切换灵兽保留各自独立进度 | 核对 `spirits.ts` 与 `SpiritPanel.tsx`：是否存在切换灵兽丢进度、旧 `/fairies/deploy` 与新 `/spirits/*` 路由双轨冲突 | | `[未开始]` |
| 05.2 | **5 技能槽与 5 槽独立灵格上限** | `_character_spirit.skill1..skill5` 与 `energy_level1..5`（**严格 5 槽**），消耗龙灵分槽升级灵格，校验 `cost <= energyLimit` | 核对 DB `energy_levels_json` 是否保存 5 槽独立等级，前端是否支持交换槽位/清空槽位/1~5 回合释放顺序预览 | | `[未开始]` |
| 05.3 | **回合开始开场施法与敌方灵兽** | 每回合开始、所有武将行动前，按先手方灵兽→后手方灵兽依次按 `(round-1)%5` 轮流施法；941 场战役 + 50 层八卦塔 + 5 地阁含真实敌方灵兽 | 核对 `engine.ts`、`battle-context.ts`、`SpiritCastBanner.tsx`：365 技能/43 技能类型是否真实结算伤害/治疗/护盾/Buff/清场？敌方灵兽是否在战役与通天塔真实出战？ | | `[未开始]` |
| 05.4 | **5 色龙珠上供、批量上供与转化合成** | 虬/蛟/青/黑/黄 5 色龙珠上供领悟技能与提升特技，支持金币上供 (`SpiritFruitGold`)、批量上供 (`CSSpiritFruitBatch`) 与 5 档转化合成 (`spirit_fruit_transforms`) | 核对 `spirits.ts` 是否全量支持 5 色龙珠、批量上供、转化合成与仙果购技 (`SpiritBuySkill`) | | `[未开始]` |
| 05.5 | **8 大灵兽特技（820 级）** | 体质/精神/幸运/敏捷等 8 类全军属性特技（80/90/100 级解锁，共 820 级），全部进入 `player-modifiers` | 核对特技等级解锁门槛、消耗表与战力/战斗实时生效 | | `[未开始]` |
| 05.6 | **龙仙界 25 关飞升、聚灵、俸禄与精魄升级** | 25 关飞升副本、买体力、52 档俸禄、聚灵 (`spirit_fariy_gather`)、蓝/紫/橙三色精魄按概率升级飞升技能 | 核对 `SpiritPanel.tsx` 龙仙界页签与路由：聚灵与飞升副本是否为真实战斗而非数值按钮，三色精魄升级概率与消耗是否读原表 | | `[未开始]` |

---

### AUDIT-06：武将招募、聚魂炼魂、图鉴羁绊、天赋突破、橙将任务链与练功房

- **任务目标**：彻查新版“聚贤馆抽卡”是否替代/掩盖了原版核心的「聚魂炉/四色魂招募」，并逐项核对 448 原版武将、67 组羁绊、60 条天赋突破、橙将专属任务链与练功房/冥想。
- **原版基线**：
  - 表：`general_templates`(448 / 401 唯一名)、`general_attribs`(6)、`general_battle_types`(7)、`general_origins`(78)、`general_slots`(1)、`general_type_attacks`(4)、`general_adjusts`(101)、`general_recruit_costs`(4)、`general_soul_*`(6 表)、`orange_soul_exchanges`(2)、`general_groups`(67)、`general_group_bonuss`(21)、`talent_templates`(60)、`talent_params`(1)、`general_quests`(15)+3 关联表、`premium_quests`(9)/`premium_quest_news`(6)/`premium_general_quests`(2)/`premium_purple_gens`(3)/`purple_gen_frees`(3)、`training_*`(6 表，49 模板 900 级经验)、`general_patrol_templates`(6)、`meditation_exps`(110)；空槽：`general_recruit`
  - 入口/行为：`ui_buttons` `#3 general`、`#12 general_practice`、`#16 army_recruit`、`#43 resource_soul`、`#44 training`、`#56 mg_guanyu`、`#57 star_refine`、`#58 genius_ui`、`#66 mg_yangjian`、`#73 premium_zhaozilong`、`#84 mg_doumuyuanjun`；`actions` `#19/#23/#24/#59/#60/#70/#77/#78/#94/#97/#142/#143/#144/#145/#146/#152`
- **新版代码落点**：`routes/hero.ts`、`routes/heroes-growth.ts`、`services/hero-systems.ts`、`formulas/wp9-hero-systems.ts`、`panels/HeroStagePanel.tsx`、`RecruitHallPanel.tsx`、`panels/hero/*`、`panels/wp9/*`

#### 0→1 逐项对照排查清单
| 序号 | 子玩法 / 检查项 | 原版核心设计（不得改动） | 新版排查重点（疑似遗漏/魔改点） | 偏差代码 | 状态 |
|---|---|---|---|---|---|
| 06.1 | **全量武将池（448 vs 395 差额核查）** | `general_templates` 448 条（401 唯一名）含品质、出处 (`general_origins` 78)、兵种、三围成长、专属技能与特技 | 核查 `heroes.json` 为何仅 395 条：缺失的 53 条（含唯一名差额）哪些是怪物/NPC、哪些是可招募武将？有无漏掉原版可玩名将？ | | `[未开始]` |
| 06.2 | **聚魂/炼魂与四色魂招募（高风险魔改点！）** | 原版核心招募机制为 **聚魂炉（6 张 `general_soul_*` 表）+ 蓝/紫/橙/红四色将魂（含红魂 `generalsoul_red`）+ 炼魂 (`star_refine`) + 橙魂兑换**，而非纯现代二次元卡池十连抽 | **重点深查**：对比 `RecruitHallPanel.tsx` 与 `Wp9SoulPanel.tsx`——是否把原版聚魂藏在角落而主推自创抽卡池？蓝/紫/橙/红四色魂流水、旧将/重复将转换是否严格按原版？ | | `[未开始]` |
| 06.3 | **67 组武将羁绊（组合加成）** | `general_groups`(67 组) + `general_group_bonuss`(21 加成)，拥有同组武将自动激活全队/指定将领属性 | 核对 `hero-systems.ts` 与 `wp9-modifier-loader.ts`：67 组是否全量导入、实时激活、正确汇入战斗引擎，并在武将殿清晰展示 | | `[未开始]` |
| 06.4 | **天赋突破（60 条 + 60 场突破战）** | `talent_templates`(60 条，60/65/70 级突破) + `talent_params`（购次）+ 60 场专属天赋突破战役，突破后激活真实战斗天赋 | 核对突破是否需要真实打赢对应突破战役（而非点按钮扣材料直接过），且突破后的天赋是否真在 `engine.ts` 生效 | | `[未开始]` |
| 06.5 | **橙将/紫将/明月专属招募任务链** | 关羽 (`#56`)、杨戬 (`#66`)、斗姆元君 (`#84`)、赵子龙 (`#73`)、明月 (`MingYueQuest`) 及 15 条 `general_quests` / `premium_quests` | 核对 `Wp9HubPanel.tsx` 与服务端：每条任务链的前置条件（如幻境徽章/指定副本/关卡）、多阶段进度、发将防重领是否完整可玩 | | `[未开始]` |
| 06.6 | **练功房、巡查训练与府邸离线冥想** | 练功房 6 类训练 49 模板 900 级经验 + 槽位购买 (`training_slot_buys`) + 12 训练事件；巡查训练 6 级 + 自动巡查；110 级离线冥想 (`meditation_exps`) | 核对离线经验计算是否严格用 `ctx.now()`、训练槽位扩容是否持久化、巡查/自动巡查与练功是否全部有明确入口 | | `[未开始]` |

---

### AUDIT-07：深度武将养成（将星录 / 神将录 / 将星挑战 / 名将录升阶 / 神将星盘 / 残卷抄录）

- **任务目标**：彻底清除早期 `p7-systems.ts` 的只读壳残留，核查 WP8 六大深度养成系统是否全部实现“可操作、可持久化、可回流战斗引擎”的真实闭环。
- **原版基线**：
  - 表（24 张 + 2 空槽）：`general_upgrades`(8,800) + `general_upgrade_exp_consumes`(1)；`general_book_templates`(83) + `general_book_user_armys`(614)；`general_star_*`(10 表：categorys 9 / category_names 72 / classs 109 / enemy_numbers 5 / exp_ratios 8 / level_chances 52 / params 1 / challenge_costs 4 / refresh_costs 16 / user_armys 177)；`general_shengjie_*`(7 表：templates 165 / alls 18 / shengjies 4,940 / bags 110 / sets 4 / lotterys 1 / lottery_costs 5) + 空槽 `general_shengjie_skill` / `card_rank_up`；`divine_general_star_starts`(9) + `divine_general_stars`(450)；`tech_book_copy_settings`(1)
  - 入口/行为：`ui_buttons` `#10 general_person`、`#14 general_manage`、`#59 divine_general`、`#65 generalbook`、`#77 general_upgrade`、`#83 tech_book_copy`、`#92 general_shengjie`；`actions` `#46/#87/#180/#181/#188/#189/#200/#218/#219/#258/#259/#260/#261`
- **新版代码落点**：`routes/p7-wp8-progression.ts`、`routes/p7-systems.ts`（检查是否仍有只读残留）、`services/wp8-progression.ts`、`services/wp8-modifiers.ts`、`services/wp8-config.ts`、`panels/p7/Wp8ProgressionPanel.tsx`、`panels/GrowthPanel.tsx`

#### 0→1 逐项对照排查清单
| 序号 | 子玩法 / 检查项 | 原版核心设计（不得改动） | 新版排查重点（疑似遗漏/魔改点） | 偏差代码 | 状态 |
|---|---|---|---|---|---|
| 07.1 | **将星录（8,800 行全表）** | 每位将领独立星录等级，消耗经验注入 (`GeneralUpgradeInject`)，提供单将与全队双层属性加成 | 核对 8,800 行是否全量加载，升级消耗与全队加成是否准确入 `wp8-modifiers.ts` | | `[未开始]` |
| 07.2 | **神将录 / 兵书（83 模板 + 614 军队）** | 首通/条件激活兵书条目、配置上阵 (`GeneralBookFormationUI`)、获得图鉴与阵型加成 | 核对是否为真实挑战/条件激活，而非纯只读图鉴列表 | | `[未开始]` |
| 07.3 | **将星挑战（独立 10 表系统）** | 抢将/布阵/10 回合挑战/复活 (`Revive`)/刷新敌人池 (`Refresh`)/次数购买，独立于神将星盘与将星录 | 核对 `Wp8ProgressionPanel.tsx` 与 `wp8-progression.ts`：10 表机制是否完整还原，战斗是否真实跑 10 回合 `simulateBattle` | | `[未开始]` |
| 07.4 | **名将录 / 将领升阶（4,940 节点 + 卡牌抽/分/换）** | 抽将令卡池 (`Lottery`)、卡牌入包、升阶 (`Shengjie`)、分解 (`Resolve`)、将印兑换 (`Exchange`)、套装加成 (`sets` 4)、`general_shengjie_skill`/`card_rank_up` 空槽核验 | 核对卡牌背包防重扣、镇妖塔将印联动、4,940 节点属性生效与抽卡概率表 | | `[未开始]` |
| 07.5 | **神将系统 & 神将星盘（9 树 450 节点）** | `DivineGeneralRecruitUI` 专属任务试炼、`DivineGeneralTrainUI` 培养与 9 棵树 450 星盘节点点亮、`DivineGeneralPowerUI` 橙魂/技能点兑换 | 核对三子模块是否齐全、星盘前置连线校验与属性入战 | | `[未开始]` |
| 07.6 | **残卷抄录（`tech_book_copy_settings`）** | 免费抄录、金币抄录、抄录队列状态与免费收卷 | 核对队列冷却计时（`ctx.now()`）、免费/金币次数上限与产出闭环 | | `[未开始]` |

---

### AUDIT-08：装备、玄铁炼化、采石、护符、法宝、宝石、符石与 1,200 节点科技树

- **任务目标**：核查 62 张原版装备/法宝/护符/宝石/符石/科技树表是否全部落地，重点排查“只做了基础强化洗炼，漏了降级/继承/制衡/拆解/套装特技/1,200 节点科技树”。
- **原版基线**：
  - 表（62 张）：装备 17 表（含 `equipment_sets` 5 套、`equipment_specialitys` 160 特技、`equipment_accessorys` 40 饰品、`equipment_forge_*` 7 表玄铁炼化）；采石 5 表（`enchant_dig_*`/`enchant_harvest_*`/`enchant_prices`/`enchant_times`）；护符 5 表（`amulet_*`）；法宝 12 表（`artifact_*`，含高阶铭石 3 表、`artifact_forge_*` 3 表、`artifact_zhihengs`）；宝石 11 表（`gem_*`，含 `gem_suits` 796）；符石 4 表（`rune_*`，含 `rune_sets` 6）；科技树 8 表（`tech_tree_node_templates` 1,200 / `infos` 8,926 / `connects` 1,176 / `tech_consumes` 2,320 / 队列购买与 CD 清除）
  - 入口/行为：`ui_buttons` `#11/#13/#42/#48/#49/#51/#76/#78`；`actions` 共 32 个（`#14/#15/#21/#22/#47/#49/#50/#51/#52/#53/#54/#57/#80/#81/#83/#114/#115/#116/#129/#138/#140/#141/#174/#175/#191/#192/#193/#194/#195/#214/#243/#257`）
- **新版代码落点**：`routes/p7-artifact-gem.ts`、`routes/wp10-equipment-tech.ts`、`services/p7-artifact-gem.ts`、`services/wp10-equipment-tech.ts`、`formulas/wp10-equipment-tech.ts`、`panels/EquipmentPanel.tsx`、`panels/p7/ArtifactGemRunePanel.tsx`、`panels/p7/Wp10EquipmentPanel.tsx`、`panels/growth/TechTreeCanvas.tsx`

#### 0→1 逐项对照排查清单
| 序号 | 子玩法 / 检查项 | 原版核心设计（不得改动） | 新版排查重点（疑似遗漏/魔改点） | 偏差代码 | 状态 |
|---|---|---|---|---|---|
| 08.1 | **装备基础、40 饰品、5 套装与 160 特技** | 强化、洗炼、卖出、40 饰品；5 套装含 **尖峰/御法/玄武之怒/英雄意志（致命伤害保底 1 血，每场限 1 次）**；160 条装备特技进入战斗引擎 | 核对 `EquipmentPanel.tsx` 与 `Wp10EquipmentPanel.tsx` 是否存在双面板割裂？「英雄意志」保底 1 血与 160 特技是否真在 `engine.ts` 触发？ | | `[未开始]` |
| 08.2 | **玄铁炼化与批量炼化（60 级）** | `equipment_forge_*` 7 表 + `DarkironExchangeUI` + `EquipmentForgeBatchUI`（批量选择/炼化/玄铁兑换） | 核对玄铁消耗、成功概率表、保底/经验曲线、批量炼化原子事务 | | `[未开始]` |
| 08.3 | **采石系统（`enchant_dig`）** | 金镐/银镐挖掘次数、银镐购买 (`EnchangeSilverBuy`)、龙脉保护 (`EnchantDragonProtect`)、收获结算 (`EnchantHarvest`) 与 VIP 次数上限 | 核对采石入口位置、龙脉保护防降级机制与每日次数重置 | | `[未开始]` |
| 08.4 | **护符神铸、开槽、互换与拆解** | 32 护符模板、7 品质、4 阶位、8 特殊护符、12 开槽、天工宝具神铸 (`AmuletForge`)、护符兑换、护符拆解 (`AmuletDisassembly`)、宝石/护符互换 | 核对 `ArtifactGemRunePanel.tsx` 是否漏掉拆解、开槽、天工神铸与互换 | | `[未开始]` |
| 08.5 | **法宝升级、高阶铭石、熔炼、降级、继承与制衡** | 107 法宝、5,312 属性参数、360 幸运值、常规升级、高阶铭石进阶、法宝熔炼 (`ArtifactForge`)、**降级 (`ArtifactDowngrade`)、继承 (`ArtifactInherit`)、制衡重铸 (`ArtifactZhiHeng`)**、出售 | **高风险遗漏点**：逐项核对降级/继承/制衡是否都有真实接口与 UI，返还材料比例是否按原表 | | `[未开始]` |
| 08.6 | **宝石（796 套装）与符石（6 套装）全操作** | 宝石：43 模板/12 开槽/培养/卸下(含橙宝石)/互换/拆解/796 套装；符石：90 模板/开槽/合成 (`RuneFuse`)/装配/卸载/快速升级 (`RuneRapidUP`)/6 套装 | 核对套装激活计数是否实时生效于战斗，拆解与卸下是否有防复制保护 | | `[未开始]` |
| 08.7 | **1,200 节点完整科技树与研发队列** | 1,200 节点 / 8,926 属性 / 1,176 连线 / 2,320 消耗；按分支下发、研发队列扩容 (`TechTreeQueueBuy`)、CD 清除 (`TechTreeCDClear`) | 核对 `TechTreeCanvas.tsx` 是否真渲染 1,200 节点按分支加载（而非旧 41 节点占位）、前置连线校验与全部属性入战 | | `[未开始]` |

---

### AUDIT-09：高阶 PVE 副本全景（13 大副本子系统 + 答题完整化）

- **任务目标**：原版 PVE 玩法极其丰富（共 13 大副本 + 科举答题），必须逐个核对是否从“固定公式/6层简化版/静态表”真正升级为原版完整机制。
- **原版基线**：
  - 表（64 张 + 1 空槽 `battle_wave_unit`）：WP11 全部 59 张表 + `quiz_*` 5 表（500 题 / 2,000 选项 / 4 难度 / 5 奖励）
  - 入口/行为：`ui_buttons` `#26 anecdote`、`#40 quiz`、`#47 sealdevil`、`#50 grave`、`#54 wood_war`、`#55 fairy`、`#60 seal_monster`、`#64 eightgraphic`、`#74 trial_maze`；`actions` 共 43+5 个
- **新版代码落点**：`routes/p7-pve-towers.ts`、`routes/p7-quiz.ts`、`routes/wp11-pve.ts`、`services/p7-pve-towers.ts`、`services/wp11-pve.ts`、`formulas/wp11-pve.ts`、`panels/p7/PveTowersPanel.tsx`、`panels/p7/Wp11PvePanel.tsx`、`panels/AdventurePanel.tsx`

#### 0→1 逐项对照排查清单
| 序号 | 子玩法 / 检查项 | 原版核心设计（不得改动） | 新版排查重点（疑似遗漏/魔改点） | 偏差代码 | 状态 |
|---|---|---|---|---|---|
| 09.1 | **木人巷 / 木人机关（32 关 10 回合）** | 30 级开放，32 关限时 10 回合木人挑战、伤害榜（按真实战报）、宝箱、快速通关 (`fast_complete`) | 核对 10 回合硬限制、真实伤害榜结算与 `WoodWarUI` 完整交互 | | `[未开始]` |
| 09.2 | **200 层镇妖塔（产出将印）** | 90 级开放，200 层 (`zhenyaota_templates` 201 / `bounss` 200)、逐层战斗、跳过已通、加体力、刷新、阶梯解锁将印/名将录抽卡 | 核对是否与八卦通天塔混淆；200 层掉落将印是否直通 WP8 名将录 | | `[未开始]` |
| 09.3 | **兑泽寺（6 类条件限制副本）** | 1,000 奖励 / 78 条件模板 / 6 条件类型（n 回合胜/大胜/完胜/最多死 n 将等）、刷新、请神祝福 (`LakeTempleWishGodUI`)、降级/放弃 (`degrade/giveup`)、one-kill | 核对 6 类条件是否逐条真判、请神与放弃流程是否齐全 | | `[未开始]` |
| 09.4 | **斩妖训练（27 级核心经验本）** | 60 级经验表、10 鼓舞 Buff、10 冷却、10 刷新金币、一键秒杀、好友助战、VIP 刷新次数 | 核对鼓舞加成入战、冷却计时、好友助战收益与经验归属 | | `[未开始]` |
| 09.5 | **地阁 / 坤地阁（5 灵兽分段）** | 63 奖励 + 5 地阁灵兽、分段 1~5、复活、一键秒杀、敌方灵兽技能、每日次数 | 核对地阁入口（八卦图内）与 5 分段真实战斗 | | `[未开始]` |
| 09.6 | **外传 / 精英外传 / 英雄外传 / 无尽幻境 / 各类幻境** | `campaign_types` 23 类 / 858 地图（精英外传 108、英雄外传 319、橙将幻境 9、外传幻境 37、节日幻境 63、无尽幻境 13 关）、外传星数计入总星数、英雄挑战次数购买 | **高风险遗漏点**：核对 `campaigns` 858 与 `campaign_copy_*` 10,198 部队是否全量可打、外传星数是否真实累加到 WP1 35 档宝箱 | | `[未开始]` |
| 09.7 | **试炼（6 线）与开服试炼** | 6 条试炼线、BOSS/小怪逐关、免费/扫荡/快速通关、试炼宝箱、全部领取、14 档开服试炼奖励 | 核对剩余次数服务端校验与宝箱防重领 | | `[未开始]` |
| 09.8 | **试炼迷宫（1,342 布局 + 骰子 + 财神/请神）** | 46 迷宫 / 1,342 布局 / 133 资源 / 632 物品 / 96 物件；掷骰子/遥控骰子、买骰子/体力、移动、遇敌战斗、请神/送神、参拜交换、财神投资事件 (`MazeChanceUI`/`MazeMammonUI`) | **高风险阉割点**：核对是否为真实网格走格子掷骰子状态机，而非简化成按钮抽奖励或静态 46 行表 | | `[未开始]` |
| 09.9 | **八卦图 / 通天塔（5 模板 50 灵兽）** | 5 模板、50 层敌方灵兽、432 宝箱项、买挑战次数、宝箱去除 (`lottery_remove_costs`) 与抽奖 (`SkyTowerLotteryUI`)、one-kill、排行榜 | 核对新旧 `PveTowersPanel.tsx` 与 `Wp11PvePanel.tsx` 是否重叠/冲突，50 层灵兽与宝箱去项抽奖是否全通 | | `[未开始]` |
| 09.10 | **皇陵探宝（23 墓 + 超级宝箱）** | 23 皇陵、探索加载、自动挑战、开箱/刷新、超级宝箱 (`grave_superchest_costs`)、一键拾取 (`loot_all`)、分解 (`disenchant`)、活动宝箱加成、退出放弃 | 核对是否仍是早期简化版，逐项核对超级宝箱与分解闭环 | | `[未开始]` |
| 09.11 | **洞天福地（14 洞天研究与加速）** | 14 洞天真实掉落 (`dongtians.drops`)、探索战斗 (`troop_init/finished/level`)、研究风格与时长 (`research_count/style/finished_time`)、今日加速 | 核对是否彻底替换掉了旧 `/p7/dongtian-grave/explore` 固定铜钱公式 | | `[未开始]` |
| 09.12 | **四象封魔（24 战役 + 组队大厅）** | 4 象 24 战役波次、组队大厅（创建/列表/加入/退出/邀请/准备/开战）、阶段伤害、每日 18:00–20:00 封魔 +50% 加成 | 核对组队大厅实时状态机（单人/多人协作）与定时加成窗 | | `[未开始]` |
| 09.13 | **科举答题完整化（`QuizUI` 500 题）** | 即时开始、倒计时、4 难度筛选、答题助手 (`QuizAssist`)、排除错误项 (`QuizFilter`)、一键领全部宝箱、答题等级晋升、快速答题与活跃度记账 (`activitys#12`) | 核对 `p7-quiz.ts` 与前端是否补齐助手/排除/计时/一键领箱 | | `[未开始]` |

---

### AUDIT-10：主城经营（147 种建筑）、奇遇事件、主城妖魔、巡查翻牌与珍宝拼图

- **任务目标**：核查主城从“6 座 3D 静态建筑”到原版 147 种建筑/浮空岛扩建/图纸建材/45 城市分支事件/主城妖魔与复仇魔王/巡查翻牌/珍宝拼图的完整还原度。
- **原版基线**：
  - 表（42 张）：城建 19 表（`buildings` 147 / `building_areas` 5 / `building_islands` 35 / `building_floors` 14 / `building_types` 12 / `building_defaults` 14 / `building_advances` 7 / `building_upgrades` 84 / `building_products` 45 / `building_havests` 119 / `building_havest_treasures` 120 / `building_quests` 14 / `building_returns` 7 / `building_unique_drawings` 7 / `building_drawing_drops` 280 / `building_backups` 18 / `building_interact_drops` 28 / `building_monsters` 5 / `building_monster_types` 4）；城市事件 7 表（`city_events` 45 / `branchs` 110 / `results` 94 / `rewards` 117 / `stages` 49 / `params` 5 / `building_distributes` 15）；妖魔路线 `monster_walk_routes`(8)；巡查与翻牌（`patrol_events` 13 / `area_patrol_bonuss` 6 / `managather_specialcardss` 10）；珍宝拼图 3 表（`puzzle_params` 1 / `puzzle_templates` 44 / `puzzle_treasures` 7）
  - 入口/行为：`ui_buttons` `#1 Capital`、`#19 resource_patrol`、`#25 chapter_story`、`#38 city`、`#52 capital_interact`、`#53 capital_monster`、`#63 chesttotem`
- **新版代码落点**：`routes/capital.ts`、`routes/wp12-content.ts`、`services/wp12-content.ts`、`formulas/wp12-content.ts`、`scenes/capital/*`、`panels/BuildingModal.tsx`、`panels/wp12/Wp12ContentPanel.tsx`、`ui/hud/Wp12HudEntry.tsx`

#### 0→1 逐项对照排查清单
| 序号 | 子玩法 / 检查项 | 原版核心设计（不得改动） | 新版排查重点（疑似遗漏/魔改点） | 偏差代码 | 状态 |
|---|---|---|---|---|---|
| 10.1 | **147 种主城建筑与 35 浮空岛扩建** | 5 大区域、35 浮空岛、147 建筑、图纸与建材收集 (`building_drawing_drops` 280)、建造/升级/拆除/回收、批量生产/一键收获、立即完成 (`CSBuildingImmediate`)、清升级 CD、幸运产出 (`sc_building_luckyproduct`)、矿场采集 | **高风险阉割点**：核对 3D 主城场景 (`scenes/capital/`) 与 `Wp12ContentPanel.tsx` 的分工——147 建筑、图纸建材、幸运产出是否全通，还是玩家点主城只能看到 6 座老建筑？ | | `[未开始]` |
| 10.2 | **45 城市奇遇与 110 分支多阶段事件** | `city_events`(45) / `branchs`(110) / `results`(94) / `stages`(49) / `building_distributes`(15)，多分支选择与建筑关联 | 核对旧 `capital.ts` 简单随机事件与新 `wp12-content.ts` 分支事件是否统一，有无双轨残留 | | `[未开始]` |
| 10.3 | **主城妖魔与复仇魔王** | `building_monsters`(5) + `monster_walk_routes`(8) 主城刷怪、血量持久化、连续攻击、复仇魔王倒计时、好友助战与击杀奖励 | 核对血量保留、倒计时窗、好友助战联动与奖励发放 | | `[未开始]` |
| 10.4 | **地区巡查与灵气采集翻牌小游戏** | `patrol_events`(13) 二选一事件 + 6 档收益；`managather_specialcardss`(10 种特殊牌) 3 槽翻牌、刷新与购买次数 | 核对巡查与翻牌是否可从主城/历练直观进入，10 种特殊牌效果是否真实结算 | | `[未开始]` |
| 10.5 | **珍宝图鉴 / 拼图（`ChestTotem`）** | 44 拼图模板、7 珍宝、6 个进度字段、抽拼图 (`PuzzleDraw`)、领宝箱 (`PuzzleGet`)、拼图兑换商店 (`_character_puzzle_shop`) 与图鉴全队属性 | 核对拼图属性是否入 `player-modifiers`，抽/领/换三链路防重领与 `treasure_types` 钱包清零 | | `[未开始]` |

---

### AUDIT-11：经济循环、多商店体系、VIP 权益、资源兑换与商城边界核查

- **任务目标**：核查所有原版商店（常规/神秘/特殊日/兑换左右栏/金钻/80级特殊/VIP每日/回购）、资源兑换（招财/战魂/天神赐宝）、扩容（仓库/将位/巡逻位）、VIP 11 档权益与 100 种 `treasure_types` 钱包，同时排查新版 `WanbaoMallPanel` / `PlayerMallPanel` 整合后是否遮蔽或破坏了原版商店功能。
- **原版基线**：
  - 表（27 张 + 1 空槽 `shop_item`）：`shops`(105)、`mystery_shop_item_templates`(112)、`mystery_shop_special_days`(42)、`mystery_shop_special_item_templates`(168)、`exchange_shops`(56)、`exchange_shop_item_lefts`(68)、`exchange_shop_item_rights`(56)、`simple_shop_items`(6)、`special_item_shops`(1)、`vip_daily_shops`(38)、`vip_daily_gifts`(21)、`vip_templates`(11)、`vip_rewardss`(29)、`vip_rewards_news`(40)、`vip_level_patchs`(10)、`depot_slots`(10)、`buy_templates`(56)、`buy_challenge_gold_costs`(20)、`buy_general_slot_costs`(6)、`buy_patrol_slots`(4)、`high_stone_buy_templates`(6)、`god_yields`(48)、`god_bonuss`(5)、`practice_money_exchanges`(460)、`practice_exchanges`(51)、`practice_exchange_golds`(10)、`practice_exchange_rates`(10)；另含 `treasure_types`(100)、`items`(629)、`material_types`(60)
  - 入口/行为：`ui_buttons` `#6/#18/#20/#33/#39/#81/#91`；`actions` 共 15 个；原版 UI：`ShopUI`/`ShopDiamondUI`/`ExchangeUI`/`SpecialItemShopUI`/`VipUI`
- **新版代码落点**：`routes/shop.ts`、`routes/cdk.ts`、`routes/p10-player-mall.ts`、`services/wp7-shops.ts`、`services/vip-*.ts`、`services/p10-player-mall.ts`、`panels/ShopPanel.tsx`、`panels/mall/*`、`panels/mall-v2/WanbaoMallPanel.tsx`

#### 0→1 逐项对照排查清单
| 序号 | 子玩法 / 检查项 | 原版核心设计（不得改动） | 新版排查重点（疑似遗漏/魔改点） | 偏差代码 | 状态 |
|---|---|---|---|---|---|
| 11.1 | **常规市场（105）与回购（`BuyBack`）** | 105 常规商品/护符兑换；卖出装备/道具后在有效窗口内按原价/折价回购，防重复回购 | 核对 `ModalHost.tsx` 路由到 `WanbaoMallPanel.tsx` 后，常规市场 105 项与回购页签 (`back`) 是否仍完整可达、无断链 | | `[未开始]` |
| 11.2 | **神秘商店与 42 特殊日 / 168 特殊池** | 按等级/VIP 权重刷新、手动刷新次数与 CD、特殊日触发 168 项特殊池、限量扣减 | 核对神秘商店在 `WanbaoMallPanel` 合并进 `exchange` 页签后，手动刷新/特殊日切换/VIP 折扣是否保留完整 | | `[未开始]` |
| 11.3 | **兑换商店左右栏（`ExchangeUI`）与自动兑换** | 56 组左右配对 (`lefts` 68 / `rights` 56)、批量数量选择、VIP6 自动兑换 (`exchange_auto`) | 核对是否仅做了单次 buy 冒充 `ExchangeUI` 批量配对兑换 | | `[未开始]` |
| 11.4 | **金钻商店（`ShopDiamondUI`）与 80 级特殊商店** | 40 级开放金钻 (`treasure61`，来自争霸赛/国战) 分类购买与回购；80 级限购特殊商店 (`special_item_shops`) | 核对金钻钱包流转、商店入口与限购校验 | | `[未开始]` |
| 11.5 | **招财、战魂钱币兑换与天神赐宝** | 招财（按 VIP 次数金币换铜钱含暴击）、战魂兑换（460+51+10 行）、天神赐宝（26 级开放，48 级产出铭石 + 5 档奖励） | 核对三者快捷入口（顶栏资源/主城）与 `requestId` 幂等防连点 | | `[未开始]` |
| 11.6 | **背包扩容 / 将位 / 巡逻位 / 挑战次数购买** | `depot_slots`(10)、`buy_general_slot_costs`(6)、`buy_patrol_slots`(4)、`buy_challenge_gold_costs`(20)、`high_stone_buy_templates`(6) | 核对每次购买是否严格按阶梯价扣费并持久化最大上限 | | `[未开始]` |
| 11.7 | **VIP 11 档全权益、专属法宝与每日礼包/商店** | 11 档 VIP 每日次数加成（招财/体力/挑战/聚魂/灵兽/天神/采石/押镖/地宫）全部在服务端真实生效 + 专属法宝 (`CSGetVipArtifact`) + 29/40 档等级礼包 + 21 每日礼包 + 38 每日商店 | 核对所有子玩法是否真读 `vip_templates` 次数上限而非写死常量；核对 `PAYMENT_CHANNELS_ENABLED=false` 下免费/CDK/仙缘通道正常 | | `[未开始]` |
| 11.8 | **100 种 `treasure_types` 与 629 `items` 全量钱包** | 原版 100 种资源/货币与 629 种道具均有真实钱包/背包落点与消耗去向 | 核对 `rewards.ts` 与 `data/tables/seed/items.json`：是否仍存在“62 条裁剪”或未映射 `treasure_type` 被丢弃 | | `[未开始]` |

---

### AUDIT-12：任务、活跃度（24 行为 + 4 宝箱）、称号、声望官职与门派系统

- **任务目标**：核查每日活跃闭环与长线身份成长（声望 81 级、官职 29 级俸禄、11 门派兑换、14 荣誉称号）是否全量联动。
- **原版基线**：
  - 表（20 张）：任务与活跃 15 表（`quests` 159 / `quest_types` 8 / `quest_rewards` 166 / `quest_condition_types` 63 / `quest_refresh_types` 12 / `quest_reqire_types` 3 / `newbie_quests` 22 / `newbie_quest_types` 12 / `activitys` 24 / `activity_quest_templates` 21 / `activity_rewards` 6 / `activity_rewardrates` 110 / `activity_treasures` 6 / `activity_ranks` 4 / `achievements` 14）；声望官职 2 表（`reputations` 81 / `rank_templates` 29）；门派 3 表（`factions` 11 / `faction_sides` 3 / `faction_drops` 166）
  - 入口/行为：`ui_buttons` `#9/#30/#31/#32/#45/#46`；`actions` `#27/#28/#62/#110/#215/#249`
- **新版代码落点**：`routes/quests.ts`、`services/quests.ts`、`services/hero-systems.ts`、`formulas/quests.ts`、`panels/WelfarePanel.tsx`、`panels/wp9/Wp9HubPanel.tsx`、`panels/PlayerHubPanel.tsx`

#### 0→1 逐项对照排查清单
| 序号 | 子玩法 / 检查项 | 原版核心设计（不得改动） | 新版排查重点（疑似遗漏/魔改点） | 偏差代码 | 状态 |
|---|---|---|---|---|---|
| 12.1 | **8 类任务体系与刷新窗（159 任务）** | 主线/紧急（08:00/12:00/17:00/21:00 四定时窗）/师门/同盟/国家/活跃/教学/支线 + 63 种条件 + 周二周任务重置 | 核对 `quests.ts`：紧急任务 4 定时窗、周二周重置、63 种条件触发埋点是否覆盖全仓写接口 | | `[未开始]` |
| 12.2 | **24 项 `activitys` 活跃行为 + 110 级倍率 + 4 档宝箱** | 24 个对应原版 `ui_button` 的活跃行为、6 类奖励按 110 级 `activity_rewardrates` 换算、4 档宝箱（20 钱币 / 100 金币 / 160 强化石 / 200 体力） | 核对 24 项行为是否逐一在对应真实业务成功后记账，是否存在漏埋点导致无法凑满 200 活跃 | | `[未开始]` |
| 12.3 | **14 荣誉称号与展示** | 14 个限时/永久称号（天下第一、万王之王、将神神策等），支持获得/过期/佩戴并在主城/府邸/竞技场展示 | 核对称号属性（如有）与 `PlayerHubPanel` / `ArenaPanel` 展示 | | `[未开始]` |
| 12.4 | **81 级声望与 29 级官职俸禄** | 平民→高阶 29 级官职，每日领俸禄 (`ReputationSalary`)、声望升级 (`ReputationUp`)、官职全局增伤/免伤入战 | 核对官职增免伤是否进 `player-modifiers`，俸禄每日重置与防重领 | | `[未开始]` |
| 12.5 | **11 门派 / 3 阵营与 166 门派宝物兑换** | 11 门派与 3 阵营归属，消耗门派贡献兑换门派神将、宝物与主角特殊兵种 (`faction_drops` 166) | 核对门派贡献产出渠道、166 项兑换校验与主角特殊兵种解锁联动 | | `[未开始]` |

---

### AUDIT-13：神将榜、同盟、国战 47 城与 6 大跨服/协作 PVP + 宝库/荣耀大厅

- **任务目标**：原版中后期核心多人/跨服玩法共 82 张表，重点排查“只留 `p7-systems.ts` 只读壳、无真实战斗/状态机/邮件结算”的问题。
- **原版基线**：
  - 表（82 张 + 4 空槽：`nation_city_bonus`、`craft_bonus_special`、`craft_bonus_special_loop`、`assault_stronghold_mainchar`）：`arena_bonuss`(17)、`guild_*`(16 表)、`nation_*`(13 表)、`ladder_*`(7 表)、`brawl_*`(7 表) + `bonuslists`(77)/`bonus_templates`(6)、`teamfight_*`(9 表)、`assault_*`(4 表)、`rescue_*`(9 表)、`craft_*`(5 表) + `craftworld_bet_*`(4 表) + `pointrace_bonuss`(14) + `pvp_colors`(7)/`pvp_points`(49) + `hero_shops`(100) + `preset_duel_generals`(81)
  - 入口/行为：`ui_buttons` `#21 battle_arena`、`#22 social_guild`、`#41 brawl`、`#82 stronghold`、`#88 rescue`；原版 UI：`Arena*UI`/`GuildUI_3`/`Brawl*UI`/`TeamFight*UI`/`StrongHoldUI`/`Rescue*`/`ChestRoomUI`/`FameHallUI`
- **新版代码落点**：`routes/wp13-guild-nation.ts`、`routes/p7-systems.ts`（检查清理/兼容）、`services/arena.ts`、`services/wp13-guild-nation.ts`、`panels/ArenaPanel.tsx`、`panels/PvpPanel.tsx`、`panels/wp13/*`（11 个组件）

#### 0→1 逐项对照排查清单
| 序号 | 子玩法 / 检查项 | 原版核心设计（不得改动） | 新版排查重点（疑似遗漏/魔改点） | 偏差代码 | 状态 |
|---|---|---|---|---|---|
| 13.1 | **神将榜（竞技场）完整闭环** | 17 档排名宝箱（冠军/亚军/季军/紫蓝绿箱）、挑战次数/20 档购次/连胜/新秀、竞技场 CD 清除、每日排行结算走邮件 (`WP6`) | 核对 `ArenaPanel.tsx` 与 `Wp13ArenaSection.tsx` 是否双套分裂；每日结算是否真发邮件而非点击临时加钱 | | `[未开始]` |
| 13.2 | **同盟（军团）16 表全闭环** | 创建/搜索/快加/邀请/审批/条件与公告编辑/升降职/禅让/踢人/解散、捐献升级、5 项同盟科技（入战）、2 大共享血条同盟 BOSS、同盟战、同盟商店、每日 5 次抽奖、俸禄、浇树召唤仙人 (`GuildTreeSummon`) | 核对 5 项同盟科技是否汇入 `player-modifiers`，同盟 BOSS 共享血条并发扣血是否原子事务 | | `[未开始]` |
| 13.3 | **国战（官渡之战 47 城）与荣耀大厅** | 阵营选择、47 城 61 邻接图行军攻防、13 种计略卡、军令/神行/复活/召集/幻影/决战/侦查、战功/军衔/日杀敌榜；荣耀大厅 (`FameHallUI`) 7 档宝箱 136 项抽取/恢复/保底 | 核对 47 城邻接图连通性校验、计略卡实战效果与荣耀大厅跨日防重领 | | `[未开始]` |
| 13.4 | **天梯赛（7 表 + 天梯密店）** | 80 匹配段位、连胜分、每日挑战、排名奖励、体力恢复与天梯密店 (`ladder_gift`) | 核对段位升降规则、真实 `simulateBattle` 结算与密店限购 | | `[未开始]` |
| 13.5 | **比武大乱斗（7 表 + 25 场）** | 25 场赛制、自动报名、10 档鼓舞 (`brawl_heartenings`)、重整、连胜/终结/排名奖励、77 项 `bonuslists` 抽奖 | 核对活动时间窗、鼓舞入战与全量奖励发放 | | `[未开始]` |
| 13.6 | **跨服团战（9 表，25v25 47 城）** | 47 城 62 邻接、5 矿点采集与缴纳、5 炮塔、12 档 Buff、5 商店、大本营 BOSS 攻防、连杀终结与邮件结算 | 核对地图移动/占领状态机与积分排名邮件结算 | | `[未开始]` |
| 13.7 | **要塞征讨（4 表，10 级据点）** | 10 级据点、8 怪物 80 刷新率、主角军师 (`assault_stronghold_mainchar`)、复活/买体力/双倍、4,653 项要塞商店、最终决战 | 核对 4,653 商店项分页/检索与据点层层推进状态机 | | `[未开始]` |
| 13.8 | **烽火驰援（9 表，12 关营救）** | 12 关营救任务、24 NPC、184 军队、刷星/一键满星/购任务/再战、四色信物、3,114 项商店、每日奖励 | 核对四色信物钱包映射与一键满星/刷新概率表 | | `[未开始]` |
| 13.9 | **跨服争霸赛、竞猜、积分赛与英雄帖宝库** | 争霸赛赛程/支持/竞猜 (`craftworld_bet_*`)、14 档积分赛刷新/购次/淘汰、英雄帖宝库 (`ChestRoomUI` + `hero_shops` 100 项含 54 特殊宝石与双月轮换窗) | 核对竞猜赔率与结算、100 项英雄帖宝库轮换窗与真实兑换 | | `[未开始]` |

---

### AUDIT-14：封神榜（116 神格）、世界 16 城抢占与完整 16 段押镖

- **任务目标**：核查三大后期核心玩法是否完全摆脱“简化版/涂色版”，做到数据全量、交互完整、属性入战。
- **原版基线**：
  - 表（19 张 + 1 空槽 `god_list_slot_upgrade_skill`）：封神榜 8 表（`god_list_slot_templates` 116 / `element_templates` 22 / `slot_upgrades` 5,221 / `upgrade_resources` 16,762 / `slot_generals` 2,532 / `frame_positions` 116 / `line_positions` 96 / `chengjius` 216）；世界地图 6 表（`world_city_templates` 16 / `world_city_lucks` 6 / `world_resource_portals` 12 / `world_resources` 9 / `resource_types` 3 / `resource_templates` 15）；押镖 5 表（`convoy_params` 2 / `convoy_npcs` 42 / `convoy_npc_chances` 5 / `convoy_incomes` 110 / `convoy_rank_awards` 151）
  - 入口/行为：`ui_buttons` `#62 convoy`、`#89 god_list`
- **新版代码落点**：`routes/wp14a-godlist-world.ts`、`services/wp14a-godlist-world.ts`、`services/wp14a-config.ts`、`panels/wp14a/GodListPanel.tsx`、`WorldMapPanel.tsx`、`ConvoyPanel.tsx`

#### 0→1 逐项对照排查清单
| 序号 | 子玩法 / 检查项 | 原版核心设计（不得改动） | 新版排查重点（疑似遗漏/魔改点） | 偏差代码 | 状态 |
|---|---|---|---|---|---|
| 14.1 | **封神榜（116 神格 + 5,221 升级 + 216 成就）** | 116 神格槽装备/卸下将领、22 神性元素、96 连线星图、16,762 项消耗升级、神格技能 (`god_list_slot_upgrade_skill`)、216 神格成就 | 核对 `GodListPanel.tsx` 与 `wp14a-godlist-world.ts`：星图连线加成与神格属性是否全部进入 `player-modifiers` 与战斗引擎？ | | `[未开始]` |
| 14.2 | **世界大地图 16 城与资源点抢占** | 洛阳/北海/许昌等 16 城、6 气运加成、12 传送门、15 种 9 级资源点占领/守卫/掠夺战 (`_pvp_siege`)、占领与掠夺次数上限、产出报告与战报邮件 | 核对掠夺战是否真实跑 `simulateBattle(mode='PVP')`、收益结算是否按占领时长 (`ctx.now()`) 与气运倍率计算 | | `[未开始]` |
| 14.3 | **完整 16 段押镖体系** | 16 段路程、42 镖师 NPC 品质刷新/直购红商、自动押镖、护送守卫、劫镖次数与 CD 清除、拦截战斗与战报、151 档押镖排行奖励 | 核对旧 `/yabiao/*`（在 `AdventurePanel`）与新 `ConvoyPanel.tsx` 是否存在入口重叠/状态不互通 | | `[未开始]` |

---

### AUDIT-15：社交生态、邮件、好友、切磋、预设对决、雕像、战报与侦查

- **任务目标**：核查原版全部社交与协议-only 交互玩法，确保私聊、好友互助、邮件附件、切磋、公平预设对决、雕像膜拜与战报分享完整闭环。
- **原版基线**：
  - 表（9 张 + 协议-only）：`buddy_events`(9)、`buddy_list_levels`(4)、`friend_lottery_levels`(5)、`friend_lottery_items`(135)、`friend_lottery_chest_amounts`(41)、`chat_channels`(10)、`emote_codes`(24)、`hero_statue_bonuss`(4)、`preset_duel_generals`(81)；协议-only：`_character_mail`/`_system_mail`、`duel_invite/*`、`preset_duel_*`、`cs_inspect*`、`cs_reportlist*`、`cs_duel_permission`、`CSFormationScoutPlayer`
  - 入口/行为：`ui_buttons` `#8 social`、`#23 social_friend`、`#36 troop_report`、`#80 friend_lottery`；原版 UI：`MailUI`/`BuddyUI`/`BuddyFlowerUI`/`CapitalFriendUI`/`MessengerUI`/`InspectUI`/`RankListUI_2`/`SimpleDuelUI`/`PresetDuel*UI`/`HeroStatueUI`/`BattleValue*UI`/`BattleReportMgrUI`/`OptionUI`/`IconUI`
- **新版代码落点**：`routes/mail.ts`、`routes/wp14b-social-events.ts`、`routes/wp15-social.ts`、`services/mail.ts`、`services/social.ts`、`services/wp14b-social-events.ts`、`services/wp15-social.ts`、`panels/MailModal.tsx`、`ChatDrawer.tsx`、`panels/wp14b/SocialEventsPanel.tsx`、`panels/wp15/*`（7 个组件）

#### 0→1 逐项对照排查清单
| 序号 | 子玩法 / 检查项 | 原版核心设计（不得改动） | 新版排查重点（疑似遗漏/魔改点） | 偏差代码 | 状态 |
|---|---|---|---|---|---|
| 15.1 | **邮件系统（系统邮件 + 玩家私信）** | 附件发信时冻结快照、分类分页、已读/删除、逐封/一键领取、清空已读、过期清理、玩家私信发件冷却与合法性校验 | 核对竞技场/国战/团战/排行/CDK 奖励是否统一走 `sendPlayerMail`，防双发与防重领 | | `[未开始]` |
| 15.2 | **好友关系、访问主城、送花飘屏与友情抽奖** | 关注/粉丝/黑名单/动态/忽略红点、每日送体力、访问好友主城交互 (`building_interact_drops`)、助战降妖/复仇魔王、送花 1/9/99 朵（声望 + 全服飘屏）、5 级友情宝箱 135 项抽奖 | 核对是否仅做了基础好友列表，漏掉访问主城建筑交互、助战降妖、99 朵全服飘屏与友情点上限 | | `[未开始]` |
| 15.3 | **多频道聊天、私聊与 24 表情码** | 10 聊天频道（世界/同盟/国家/好友/私聊/系统等）、24 表情码、举报/屏蔽、快捷操作（邮件/送花/关注/切磋/侦查） | 核对 `ChatDrawer.tsx` 是否已升级出私聊会话、多频道切换、黑名单过滤与 24 表情渲染 | | `[未开始]` |
| 15.4 | **玩家侦查（`InspectUI`）与全服排行榜（`RankListUI_2`）** | 查看对方等级/阵容/装备/法宝/护符/星灵/灵兽/成就/战力对比；等级/竞技/连胜/乱斗多榜与右键交互 | 核对隐私权限校验与榜单数据源一致性（与 `daily_ranking` 同源） | | `[未开始]` |
| 15.5 | **好友实时切磋（`SimpleDuelUI`）与权限设置（`OptionUI`）** | 4 档切磋权限（关/仅好友/好友与同盟/所有人）、邀请/拒绝/取消/忙线、选阵选先手、真实快照 `PVP` 结算、不改排名不刷奖 | 核对 `DuelTab.tsx` 与 `SettingsTab.tsx`：权限拦截与双端握手超时处理 | | `[未开始]` |
| 15.6 | **预设对决（`PresetDuelUI` 81 将公平赛）** | 81 预设将领池、固定等级星级公平选将、骰子先手、布阵、序列战报与奖励、断线超时状态机 | 核对 `PresetTab.tsx` 是否严格隔离玩家自身养成数值，防止数值碾压 | | `[未开始]` |
| 15.7 | **英雄雕像膜拜（`HeroStatueUI`）与头像切换** | 武道会冠军/本尊/独孤求败雕像、每日 5:00 刷新、30 次膜拜收回、冠军更换发奖邮件；`IconUI` 头像拥有校验 | 核对 `StatuesTab.tsx` 每日 5 点刷新逻辑与防重领 | | `[未开始]` |
| 15.8 | **战报收藏、公开分享与脱敏回放** | `BattleReportMgrUI` 我方/公开战报列表、收藏/移除、聊天分享、含 seed/快照/引擎版本，过期兼容提示 | 核对 `ReportsTab.tsx` 点击分享战报能否直接拉起 `SpectateBattleOverlay` 完整重播 | | `[未开始]` |

---

### AUDIT-16：全量活动体系（非商业化 + 42 张限时/商业化表）与原版音频/剧情资产

- **任务目标**：核查所有成长/签到/在线/排行/节日/限时商店/商业化活动（含 `PAYMENT_CHANNELS_ENABLED` 开关合规性），以及 93 条原版音频与技能动画资源映射。
- **原版基线**：
  - 非商业化长线活动（39 表）：7 日登录 (`seven_days_login_bonuss*` 2)、新手 7 日/升级/将领/兑换 (`newbie_*_awards` 4)、等级礼包 (`level_awards` 21)、每日登录/签到 (`day_awards`/`everyday_logins`/`checkin_awards*`/`register_award*` 8)、在线时长与在线抽奖 (`online_awards_templates`/`online_lottery_*` 4)、周末抽奖 (`weekend_lotterys`)、回归礼 (`return_gifts`)、新年签到与回流 (`newyear_*` 3)、每日排行 (`daily_ranking_*` 5)、公共时钟 (`calendars` 14 / `event_descs` 5 / `event_timers` 5) + 限时增益推送 (`TimeLimitMessage*`/`TempEventMessage`)
  - 42 张限时/商业化运营表（21,409 行）：限时商店 (`shop_limits` 3,774 / `shop_limit_items` 15,096)、圣诞/春节/节日抽奖与商店 (11 表 1,654 行)、首充/累充/单充/成长基金/消费返利/消费抽奖/团购/礼包/限时神将/皇彩石抽奖 (29 表 885 行)
  - 音频与动画资产：`raw_assets/_legacy_audio`（93 条：88 战斗音效 + 2 BGM + 3 UI 音效）、`skill_sounds`(291)、`skill_animations`(541)、`skill_animation_overrides`(19)、`troop_animations`(222)、`chest_models`(3)/`sign_models`(3)/`styles`(7)
- **新版代码落点**：`routes/p97-*.ts`（5 文件）、`routes/wp14b-social-events.ts`、`panels/p97/*`、`panels/events-v2/*`、`panels/wp14b/SocialEventsPanel.tsx`、`panels/CheckinModal.tsx`、`apps/client/public/assets/audio/sfx_v2/manifest.json`

#### 0→1 逐项对照排查清单
| 序号 | 子玩法 / 检查项 | 原版核心设计（不得改动） | 新版排查重点（疑似遗漏/魔改点） | 偏差代码 | 状态 |
|---|---|---|---|---|---|
| 16.1 | **新手成长 / 7 日 / 等级 / 30 日签到 / 回归 / 新年签到** | 全量档位按日/累计/等级校验与防重领，所有时间戳以 `ctx.now()` 为准 | 核对 `CheckinModal.tsx`、`WelfarePanel.tsx`、`SocialEventsPanel.tsx` 是否存在入口分散、重复展示或漏表 | | `[未开始]` |
| 16.2 | **在线时长、在线抽奖（240 项）、周末抽奖与每日排行** | 7 档在线奖励、240 项在线抽奖、8 档周末抽奖、5 表每日排行结算走邮件 | 核对在线时长服务端心跳/累计校验，确认无客户端篡改时钟漏洞 | | `[未开始]` |
| 16.3 | **公共时钟、活动中心（`EventUI`）与限时增益推送** | `calendars`/`event_descs`/`event_timers` 统一门控活动窗口；`TimeLimitMessage` 灵兽经验/兑换倍率真实作用于服务端结算 | 核对限时增益是否真改变服务端产出倍率（而非只弹一个静态横幅） | | `[未开始]` |
| 16.4 | **限时商店（`shop_limits` 18,870 行）** | 波次轮换、单玩家限购并发安全、过期循环排期或 GM 窗口覆盖不白屏 | 核对 `p97-limited-shops.ts` 与 `WanbaoMallPanel` 限时页签的对接状态 | | `[未开始]` |
| 16.5 | **节日庆典（11 表）与商业化活动（29 表）+ 支付门控** | 免费/元宝/预览/保底/累抽/CDK 全链路真实可用；真实法币入口严格受 `PAYMENT_CHANNELS_ENABLED`（默认 `false` → HTTP 403 `PAYMENT_CHANNEL_DISABLED`）门控，UI 无死按钮 | 核对 `FestivalHubPanel.tsx`、`LiveOpsEventsPanel.tsx`、`FestivalEventsPanel.tsx` 是否存在新旧两套活动面板割裂；确认 3 个 `wp14b` 占位接口已彻底替换为真实表驱动 | | `[未开始]` |
| 16.6 | **原版音频（93 条）与技能音效/动画映射** | 88 战斗音效全量转 MP3 + 291 `skill_sounds` 映射 + 541 `skill_animations` / 222 `troop_animations` 映射，禁止全部回退到单一通用音效 | 核对 `sfx_v2/manifest.json` 覆盖率并在 MuMu 12 真机验证战斗技能音效播放 | | `[未开始]` |

#### 附录：显式豁免复核清单（非玩法/平台遗留，确保 551/571/92/269 零漏账）
- **11 张平台/区域/词库表**：`vietnam_pc_online_awards`(3)、`anti_addicteds`(4)、`client_versions`(1)、`mobile_client_versions`(2)、`table_versions`(7)、`localization_strings`(5)、`name_first_female1s`(260)、`name_first_female2s`(260)、`name_first_male1s`(260)、`name_first_male2s`(259)、`name_lasts`(357)（随机名库可并入 `AUDIT-01` 辅助命名）。
- **5 个平台遗留按钮**：`#68 charge_first_time`（越南首充）、`#69 internet_cafe_bonus`（越南网吧）、`#70 first_order_bonus`（旧首充壳，已在 `AUDIT-16` 统一收口）、`#75 club`（旧团购壳，已在 `AUDIT-16` 统一收口）、`#79 mobile_bind`（旧手机绑定）。
- **9 个无玩法语义 schema**：`equipment_log`、`gameversion`、`general_test`、`name_exclude`、`tooltip`、`creates`、`templates1`、`templates2`、`templates3`。

---

## 四、排查执行总控台：波次排期、派单模板与签收门禁

### 4.1 推荐四波次并行排查路线图
为避免一次性铺开导致上下文爆炸，建议按 **4 个波次（Wave 1 → Wave 4）** 推进，每波可同时派出 2–4 个独立审计/修复任务并行执行：

1. **Wave 1 · 核心骨架与第一小时体验（P0，优先排期）**：`AUDIT-01`（创角/主角/双轨解锁）+ `AUDIT-02`（战斗引擎/1415特技/84被动）+ `AUDIT-03`（8大阵型/洛书）+ `AUDIT-04`（主线征战/评星/条件/自动征战）+ `AUDIT-05`（灵兽开场施法/5槽/敌方灵兽）
   - **目标**：先锁死游戏最核心的“进游戏→布阵→带灵兽打架→推图拿星→按节奏解锁”骨架，杜绝底层机制跑偏。
2. **Wave 2 · 武将与装备深度养成（P0/P1）**：`AUDIT-06`（招募/聚魂炉/羁绊/天赋/橙将链/练功房）+ `AUDIT-07`（WP8 六大深度养成）+ `AUDIT-08`（装备/玄铁/采石/护符/法宝/宝石/符石/1200科技树）
   - **目标**：解决“聚魂改抽卡”“养成存库不入战”“缺降级/继承/制衡/套装特技”“科技树缩水”等中长线养成残缺。
3. **Wave 3 · 副本全景、主城经营、经济与日常（P0/P1）**：`AUDIT-09`（13 大 PVE 副本 + 答题）+ `AUDIT-10`（147 建筑/城市事件/主城妖魔/巡查翻牌/拼图）+ `AUDIT-11`（多商店/回购/VIP/商城边界/100 货币）+ `AUDIT-12`（任务/24 活跃/官职/门派）
   - **目标**：消除简化副本、主城缩水、商城合并导致的旧商店断链及日常活跃漏埋点。
4. **Wave 4 · 社交、同盟国战跨服、终局与活动资产（P2）**：`AUDIT-13`（神将榜/同盟/国战/6大跨服PVP）+ `AUDIT-14`（封神榜/世界16城/16段押镖）+ `AUDIT-15`（邮件/好友/聊天/切磋/预设对决/雕像/战报）+ `AUDIT-16`（全量活动/支付门控/93音频）
   - **目标**：完成全部中后期多人系统与长线运营活动 100% 收口。

### 4.2 单模块排查报告落盘规范与派单模板
每个 `AUDIT-XX` 执行完毕后，必须在 `docs/memory/handoffs/` 下落盘独立对账报告，命名规范为：
`docs/memory/handoffs/AUDIT-XX-<DOMAIN>-REPORT-YYYYMMDD.md`

每份报告必须包含以下标准偏差登记表：

```markdown
## AUDIT-XX 偏差登记表（<业务域名称>）
- 排查人 / Agent：
- 排查日期：
- 涉及原版表复核率：X / Y 张（行数核对：已核对 / 存在裁剪）
- 涉及 ui_buttons 可达率：X / Y 个

| 偏差编号 | 对应清单项 | 偏差代码 (D1–D6) | 严重度 (S0–S3) | 原版真实设计（含表名/字段/UI证据） | 新版现状（含精确文件:行号） | 修复方案（不改原版玩法） | 状态 |
|---|---|---|---|---|---|---|---|
| `AXX-001` | `XX.1` | `D2` | `S1` | ... | ... | ... | `[待修复]` |
```

### 4.3 最终签收门禁（缺一不可）
任一 `AUDIT-XX` 只有全部满足以下 5 条门禁，才允许将本总表状态改为 `[已验收-100%对齐]`：
1. **自动化表覆盖门禁**：运行 `E:\google\workspace\js\.venv\Scripts\python.exe -B -X utf8 scripts/audit/p9_5_original_parity_audit.py` 输出 `PASS`。
2. **契约与单测门禁**：`@js/shared`（含战斗引擎/公式/Schema）与 `@js/server`（含事务/并发/防重领/解锁硬锁）对应回归测试 100% 通过。
3. **双端数据库同步门禁**：若修复涉及表结构变更，SQLite 与 PostgreSQL 16 双端 schema + Drizzle 迁移 + `_journal.json` 严格同步。
4. **WebView 110 兼容门禁**：`apps/client/src/__tests__/webview-css-compat.test.ts` 通过，无 Chrome 111+ 不兼容样式。
5. **MuMu 12 真机实走闭环**：在 MuMu 12（`640×360` DPR=3）实际从主城入口点进该玩法，跑通完整 0→1 操作链（查看 → 操作/战斗 → 结算 → 刷新页面验证持久化），零 Console Error、零死按钮、零占位文案。
