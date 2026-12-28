# Wave 6B 详细开工任务单：高阶 PVE 副本深度对齐与三大新副本

- **适用阶段**：阶段 6 · v1.1 第二短波次（前置依赖：阶段 5 `feat/wave-r5-mall-release` 合入 `main` 并打标 `v1.0.0-ts`）
- **建议分支与工作树**：
  - 方案 1（单分支串联）：`feat/wave-6b-pve-dungeons`（工作树 `E:\google\workspace\js\worktrees\wave-6b`）
  - 方案 2（两批拆分、更快合入）：先 `feat/wave-6b1-pve-depth`（快赢深度对齐，5 项），再 `feat/wave-6b2-new-dungeons`（三大全新副本，3 项）
- **并行关系**：与 [`WAVE-6A-TASK-LIST.md`](./WAVE-6A-TASK-LIST.md)（高频养成与主线托管线）代码域天然隔离，可同步并行推进
- **原版查证真源**：`E:\google\workspace\js\js-origin`（配置表 `extracted/tables/device/*.json`、协议 `source/pbdata/game/net/data/`、控制类 `source/Assembly-CSharp/`）

---

## 一、开工前实盘核查现状（区分「已有骨架补协议」与「全新副本」）

经 2026-12-27 核查 [`apps/server/src/routes/wp11-pve.ts`](../../apps/server/src/routes/wp11-pve.ts)、[`apps/server/src/services/wp11-pve.ts`](../../apps/server/src/services/wp11-pve.ts)、[`apps/server/src/routes/p7-pve-towers.ts`](../../apps/server/src/routes/p7-pve-towers.ts) 与 [`apps/server/src/services/p7-dongtian-grave.ts`](../../apps/server/src/services/p7-dongtian-grave.ts)，Wave 6B 明确分为两批：

- **第一批（`6B-1` · 既有副本深度对齐，5 项，改动集中、见效快）**：
  - 镇妖塔、八卦塔、地阁、镜湖神庙在 `wp11-pve.ts` 已具基础挑战/扫荡框架，但缺失各玩法的原版独有核心操作协议（体力补充、药水与残血续航、抽奖/去重、复活、降级/放弃/刷新奖励、一击必杀）；
  - 地宫与洞天在 `p7-dongtian-grave.ts` 已闭环基础探索/开箱/派遣/研究，但缺地宫 3D 战斗回放、全 12 条原版协议及洞天时间加速/突发事件。
- **第二批（`6B-2` · 三大全新独立副本，3 项，自成体系）**：
  - `T6B-6` 外传与精英战役（Ch.30）、`T6B-7` 大富翁迷宫与限时试炼迷宫（Ch.37，12 张原版表）、`T6B-8` 天界征战 / 无限幻境（Ch.39）。

> **双轨收敛提醒（八卦塔 vs 旧通天塔）**：当前仓库同时存在 `p7-pve-towers.ts`（`/p7/pve-towers/tower/*`，已有 `lottery/remove` 与 `lottery/draw`）和 `wp11-pve.ts`（`mode='bagua'`）。`T6B-2` 开发前必须明确以 `wp11` 八卦塔为权威主入口，复用原版 `skytower_*` 7 张表与抽奖逻辑，避免两套通天塔/八卦塔数值与次数双轨分叉。

---

## 二、第一批任务（`6B-1`：既有副本原版协议深度补齐 · 5 项）

### `T6B-1` 镇妖塔体力补充与指定层刷新（Ch.33）
- **原版真源**：
  - 协议：`CSZhenYaoTaEnter_0x818`、`CSZhenYaoTaBattle_0x819`、`CSZhenYaoTaAddTili_0x81A(num)`、`CSZhenYaoTaRefresh_0x81B(level)` 及对应 `SC*` 回包
  - 配置表：`zhenyaota_bounss`（200 行）、`zhenyaota_templates`（201 行）；客户端参考 `source/Assembly-CSharp/ZhenYaoTaUI.cs`、`ZhenYaoTaFormationUI.cs`
- **当前基线**：`wp11-pve.ts` 的 `mode='zhenyaota'` 仅支持通用 `challenge` / `sweep`，`applyWp11ModeAction` 不支持任何镇妖塔动作。
- **开发要求**：
  1. 在 `packages/shared/src/schemas/wp11-pve.schema.ts` 与 `services/wp11-pve.ts` 扩展镇妖塔专属运行时状态（`tili` 体力值、每日购买体力次数、当前可刷新层状态）。
  2. 扩展 `POST /wp11/modes/zhenyaota/action` 支持 `add_tili`（传 `num`，扣元宝或道具补镇妖塔体力，带每日上限与消费账本记录）与 `refresh_floor`（传 `level`，重置指定层挑战状态以便重刷奖励）。
  3. 前端在 [`apps/client/src/ui/panels/p7/Wp11PvePanel.tsx`](../../apps/client/src/ui/panels/p7/Wp11PvePanel.tsx) 镇妖塔视图补齐体力条、体力购买按钮与层刷新操作。
- **验收标准**：镇妖塔挑战正确消耗专属体力；体力不足拒战；`add_tili` 与 `refresh_floor` 事务扣费和状态重置均通过单测。

### `T6B-2` 八卦塔药水续航、5 选 1 抽奖与一击必杀（Ch.34）
- **原版真源**：
  - 协议：`CSSkyTowerDetail_0x281`、`CSSkyTowerFight_0x282`、`CSSkyTowerLotteryDraw_0x284`、`CSSkyTowerUsePotion_0x285(potion, idgeneral_template)`、`CSSkyTowerOneKillFight_0x2F1(formation_id)`、`CSSkytowerChallengeTimesBuy_0x746`
  - 配置表：`skytower_templates`（5 行）、`skytower_settings`（1 行：`challenge_times=6, lottery_item_num=5, give_revive_num=1`）、`skytower_basic_drops`（90 行，含 `hp_drop_percent`）、`skytower_reward_chest_items`（432 行）、`skytower_lottery_remove_costs`（10 行）、`skytower_spirit_beasts`（50 行）、`skytower_challenge_times_buys`（3 行）
- **当前基线**：`wp11-pve.ts` 的 `bagua` 仅支持 `buy_attempts` 与单次随机宝箱 `claim`；跨层武将血量未持久、无药水消耗、无一击必杀、无 5 选 1 剔除抽奖。
- **开发要求**：
  1. 在八卦塔运行态持久化己方武将跨层剩余 HP（对齐 `db_character_skytower_formation`）及 `hp_recover_num`（回血药）、`revive_num`（复活药）库存；战后按 `skytower_basic_drops.hp_drop_percent` 结算药水掉落。
  2. 扩展 `wp11-pve.ts` 支持 3 项核心动作：
     - `use_potion`（`potion: 'recover' | 'revive'`, `heroId`）：恢复残血武将或复活阵亡武将；
     - `lottery_remove` + `lottery_draw`：从本层 5 项候选奖励中按 `skytower_lottery_remove_costs` 剔除低品质项后抽取（复用 `p7-pve-towers.ts` 已验证的剔除抽签纯函数，避免双轨重复逻辑）；
     - `one_kill`：满足前置/元宝条件时直接判定本层速胜并结算战报与掉落（对齐 `0x2F1`）。
  3. 同步更新 `Wp11PvePanel.tsx` 八卦塔界面：显示武将残血状态、药水快捷栏、一击必杀按钮与 5 格剔除抽奖弹窗。
- **验收标准**：连战跨层残血生效、阵亡将无法继续出战直到用复活药、剔除抽奖概率与扣费准确、一击必杀正常推进层数。

### `T6B-3` 地阁阵亡复活与一击必杀（Ch.35）
- **原版真源**：
  - 协议：`CSEarthPavilionEnter_0x399`、`CSEarthPavilionBattle_0x39A`、`CSEarthPavilionRevive_0x39B(dorevive)`、`CSEarthPavilionOneKillBattle_0x3DD` 及 `db_character_earthpavilion(level, killed, step, maxlevel, isdead, retry_time)`
  - 配置表：`earthpavilion_rewards`（63 行）、`earthpavilion_spirit_beasts`（5 行）；客户端参考 `source/Assembly-CSharp/EarthPavilionFormationUI.cs`
- **当前基线**：`wp11-pve.ts` 的 `earthPavilion` 仅有通用挑战，无战败挂起 `isdead` 状态、复活/放弃分支及一击必杀。
- **开发要求**：
  1. 在地阁运行态增加 `isDead`、`step`（每层 5 步守军进度）与 `retryTime` 持久化：战败置 `isDead=true`，未处理前禁止继续开战。
  2. 扩展 `POST /wp11/modes/earthPavilion/action` 支持 `revive`（`doRevive=true` 扣元宝保留当前 `step` 原地复活；`doRevive=false` 放弃并重置本层进度）与 `one_kill`（按原版条件直接速通当前守军并结算 `earthpavilion_rewards`）。
  3. 同步更新 `Wp11PvePanel.tsx` 地阁视图的 5 步进度条、战败复活/重来弹窗与一击必杀按钮。
- **验收标准**：战败进入挂起态 → 选择复活扣元宝继续当前步数 / 选择放弃重置本层 → 一击必杀正确发奖并推进 `maxlevel`。

### `T6B-4` 镜湖神庙降级、放弃、奖励刷新与一击必杀（Ch.40）
- **原版真源**：
  - 协议：`CSLakeTempleEnter_0x73C`、`CSLakeTempleBattle_0x73D`、`CSLakeTempleDegrade_0x73E`、`CSLakeTempleGiveup_0x73F`、`CSLakeTempleBonusRefresh_0x744`、`CSLakeTempleOneKillBattle_0x749`
  - 配置表：`lake_temple_bonuss`（1000 行）、`lake_temple_condition_templates`（78 行，含普通通关条件与跳级 `levelup_cond_type`）、`lake_temple_condition_types`（6 行）、`lake_temple_troop_categorys`（36 行）、`lake_temple_army_specs`（13 行）
- **当前基线**：`wp11-pve.ts` 的 `lakeTemple` 已实现战斗与部分条件判定，但缺失 `degrade`、`giveup`、`bonus_refresh`、`one_kill` 四大核心循环操作。
- **开发要求**：
  1. 完善镜湖神庙运行态：记录当前层、本轮随机条件与当前奖励槽品质/倍率、是否可跳级（`islevelup`）。
  2. 扩展 `POST /wp11/modes/lakeTemple/action` 支持：`degrade`（主动降级降低难度重打）、`giveup`（放弃本轮进度结算或重置）、`bonus_refresh`（元宝刷新当前奖励档位，返回 `gold_cost`）、`one_kill`（一击必杀直接按通关条件结算并触发是否跳级）。
  3. 在 `Wp11PvePanel.tsx` 镜湖神庙视图补齐降级、放弃、刷奖、一击必杀按钮与特殊条件提示。
- **验收标准**：4 项动作全部走权威事务，条件跳级与奖励刷新可实测复现。

### `T6B-5` 地宫 3D 回放与 12 协议补齐 + 洞天加速与突发事件（Ch.31 / Ch.32）
- **原版真源**：
  - 地宫 12 协议：`CSGraveLoadCampaign_0x341`、`CSGraveBattle_0x342`、`CSGraveLoad_0x343`、`CSGraveBuyTimes_0x344`、`CSGraveAuto_0x345(idgrave, autobuy, autosell, sellblue, times)`、`CSGraveSurrender_0x34D`、`CSGraveOpenChest_0x34E`、`CSGraveRefreshChest_0x34F`、`CSGraveDisenchant_0x350`、`CSGraveLootAll_0x351`、`CSGraveSuperChest_0x35B`、`CSGraveEventChest_0x3DC`
  - 地宫表：`graves`（23 行）、`grave_buy_prices`、`grave_chest_chances`、`grave_chest_costs`、`grave_superchest_costs`、`grave_event_bonuss`、`grave_event_chest_costs`
  - 洞天表与协议：`dongtians`（14 行）、`db_character_dongtian` / `db_character_dongtian_research` / `db_character_dongtian_troop`
- **当前基线**：[`apps/server/src/services/p7-dongtian-grave.ts`](../../apps/server/src/services/p7-dongtian-grave.ts) 与 [`apps/server/src/routes/p7-systems.ts`](../../apps/server/src/routes/p7-systems.ts) 已实现基础探索/开箱/派遣/研究，但地宫无 3D 战报回放，缺少自动刷冢、买次数、投降重置、刷新宝箱、超级宝箱、一键拾取与分解、活动宝箱；洞天缺派遣/研究时间加速与突发事件。
- **开发要求**：
  1. 地宫战斗返回标准 `battleReport` 并打通客户端 3D 回放。
  2. 在 `p7-systems.ts` 与 `p7-dongtian-grave.ts` 补齐缺失端点：`/p7/dongtian-grave/grave/buy-times`、`/grave/auto`（支持自动卖蓝/自动买次数）、`/grave/surrender`、`/grave/chest/refresh`、`/grave/chest/super`、`/grave/chest/event`、`/grave/pocket/loot-all`、`/grave/pocket/disenchant`。
  3. 洞天补齐 `/p7/dongtian-grave/dongtian/speedup`（元宝加速派遣/研究完成）及派遣期间随机突发事件（可触发额外宝箱或守卫战）。
  4. 前端在 `AdventurePanel.tsx` / 地宫洞天视图补齐对应操作入口与战报回放。
- **验收标准**：地宫 12 条原版操作全链通且战报 3D 可回放；洞天加速与突发事件可确定性测试通过。

---

## 三、第二批任务（`6B-2`：三大全新独立 PVE 副本 · 3 项）

### `T6B-6` 外传与精英战役（Ch.30 · 新建）
- **原版真源**：
  - 协议：`CSAnecdoteAutoStart_0x425(idcampaign)`、`CSAnecdoteAutoStop_0x426`、`CSAnecdoteAutoFinish_0x427`、`CSAnecdoteAutoRefresh_0x428`、`CSAnecdoteGetReward_0x357(id)`、`CSAnecdoteHeroBuy_0x35`、`CSAnecdoteRecords_0x40A`、`db_character_anecdote_reward`
  - 配置表：`anecdote_rewards`（10 行）、`campaign_copys`（911 行）、`campaign_copy_categorys`（118 行）、`campaign_copy_troops`（1396 行）、`campaign_copy_troop_armys`（10198 行）
  - 客户端参考：`source/Assembly-CSharp/AnecdoteUI.cs`、`AnecdoteSelectUI.cs`、`AnecdoteModeSelectUI.cs`
- **当前基线**：仅主线战役 75 章已接入，外传/精英分支与通关节拍奖励、托管与首通纪录 0 实现。
- **开发要求**：
  1. 导出外传/精英配置子集至 `data/tables/seed/anecdote-elite.json`（保留原版 `idcampaign`、`anecdote_rewards`、精英难度/守军与掉落映射）。
  2. 新建持久化表 `player_anecdote_progress`、`player_anecdote_auto`、`anecdote_server_records`（全服最短回合/最快通关榜）。
  3. 新建独立服务 `services/anecdote-elite.ts` 与路由 `routes/wave6b-anecdote.ts`：`GET /anecdote/state`、`POST /anecdote/challenge`（真实 3D 战斗回放）、`POST /anecdote/rewards/:id/claim`、`POST /anecdote/hero-buy`、`GET /anecdote/records`、`POST /anecdote/auto/{start,stop,finish,refresh}`。
  4. 前端在 `CampaignPanel.tsx`（仅增入口标签）或独立 `apps/client/src/ui/panels/p7/AnecdotePanel.tsx` 提供外传/精英战役选择、首通榜与托管界面。
- **验收标准**：可从目录进入外传/精英关卡并完成 3D 战斗、领取 `anecdote_rewards` 限时/阶段奖、查首通榜并运行自动托管。

### `T6B-7` 大富翁迷宫与限时试炼迷宫（Ch.37 · 新建，自成体系）
- **原版真源**：
  - 协议：`CSTrialMazeList_0x2B2`、`CSTrialMazeInfo_0x2B0(idtrial, force_refresh)`、`CSTrialMazePlayerAction_0x2B1(idtrial, action, dice_num, select_dir, buy_times, treasure0, treasure1, cancel_exchange)`、`SCTrialMazeStaminaRefresh_0x2B3`
  - 配置表（12 张）：`trial_maze_infos`（46 行）、`trial_maze_settings`（46 行：`start_hp, god_turn_num, turn_limit`）、`trial_maze_schedules`（1 行）、`maze_layout_templates`（1342 行，棋盘格坐标 `x,y` 与连通位掩码 `connect`）、`maze_block_assets`（11 行）、`maze_bg_assets`（32 行）、`maze_template_block_settings`（262 行）、`maze_object_settings`（96 行）、`maze_resources`（133 行）、`maze_resource_items`（632 行，含等级公式表达式 `param1_min_expr/max_expr`）、`maze_worship_exchanges`（93 行）、`maze_worship_infos`（8 行）
  - 客户端参考：`source/Assembly-CSharp/MazeUI.cs`、`MazeSelectUI.cs`、`MazeDiceUI.cs`、`MazeAttackUI.cs`、`MazeWorshipUI.cs`、`MazeChanceUI.cs`、`MazeMammonUI.cs`
- **当前基线**：全仓 0 实现（注意：WP11 的 `trials` 是 46 关直线试炼塔，与原版棋盘走格子的 `trial_maze` 大富翁迷宫不同）。
- **开发要求**：
  1. 导出精简规范化的 `data/tables/seed/trial-maze.json`（保留 46 张棋盘布局、格子类型、事件池、神仙附身与财神/奇遇兑换表），并编写安全数学求值器解析 `param1_min_expr`（严禁使用 `eval`/`new Function`）。
  2. 新建独立 Schema `apps/server/src/db/wave6b-maze.schema.ts`（玩家迷宫全局体力、单局棋盘格状态、当前位置/方向/HP/附身神仙/遥控骰子/待决事件与怪物）。
  3. 新建独立服务 `services/trial-maze.ts` 与路由 `routes/wave6b-maze.ts`：
     - `GET /maze/list`（含体力自然恢复与 46 迷宫解锁/限时窗口状态）
     - `GET /maze/:idtrial`（首次进入按模板生成确定性格子内容并持久化）
     - `POST /maze/:idtrial/action`（统一动作分发：掷普通骰子、遥控骰子指定点数、岔路选方向、触发宝箱/怪物战斗/神仙祈福/财神兑换/退出结算、买迷宫体力）
  4. 前端新建独立面板 `apps/client/src/ui/panels/p7/TrialMazePanel.tsx`（挂载到 `PveTowersPanel` 或 `ModalHost`）：实现 2D 网格棋盘渲染、角色移动高亮、骰子/遥控骰子、岔路方向选择、奇遇兑换弹窗与遇怪 3D 战斗跳转。
- **验收标准**：完整跑通一局迷宫（进入生成棋盘 → 掷骰移动 → 岔路选向 → 遇怪战斗/开箱/财神兑换 → 到达终点或体力耗尽结算），同种子棋盘与随机事件 100% 确定性复现。

### `T6B-8` 天界征战 / 无限幻境（Ch.39 · 新建）
- **原版真源**：
  - 配置表：`heavens`（2 行：`id=1 无限幻境` Lv.20 解锁 10 关；`id=2 无限幻境·试炼` Lv.1 解锁 3 关）、`heaven_campaigns`（13 行，映射 `idcampaign` 25..41）、`heaven_drops`（8 行）
  - 协议状态结构：`db_character_heaven(idheaven, level, started, finished, progress, next_refresh_time)`、`db_character_heaven_troop`、`db_character_heaven_troop_army`
- **当前基线**：全仓 0 实现。
- **开发要求**：
  1. 导出 `heavens`、`heaven_campaigns`、`heaven_drops` 及对应 `idcampaign` 25..41 守军数据到 `data/tables/seed/heaven-campaigns.json`。
  2. 新建持久化表 `player_heaven_progress`：记录两张地图进度、当前层、各守军击杀态与每日刷新时间戳 `nextRefreshTime`。
  3. 新建服务 `services/heaven-expedition.ts` 与路由 `routes/wave6b-heaven.ts`：`GET /heaven/state`、`POST /heaven/:heavenId/start`、`POST /heaven/:heavenId/battle`（真实 3D 战报与掉落）、`POST /heaven/:heavenId/reset`（定时/元宝重置）。
  4. 前端在 `Wp11PvePanel.tsx` 或独立 `HeavenExpeditionPanel.tsx` 提供无限幻境与试炼双入口、层进度节点图与一键开战。
- **验收标准**：Lv.1 可进试炼（3 关）、Lv.20 解锁无限幻境（10 关），逐层通关掉落、重置周期与 3D 战报回放全通。

---

## 四、与 Wave 6A 并行开发的防冲突契约

1. **只读共享养成与战力管道**：Wave 6B **严禁修改** `services/team-attribute-bonuses.ts`、`services/wp8-progression.ts`、`services/wp14a-godlist-world.ts`、`routes/campaign.ts`、`routes/heroes-growth.ts`、`routes/p7-wp8-progression.ts`、`ui/panels/p7/Wp8ProgressionPanel.tsx`、`ui/panels/wp14a/GodListPanel.tsx`。
2. **新副本全部独立建文件**：外传（`wave6b-anecdote.ts`）、迷宫（`wave6b-maze.ts`）、天界（`wave6b-heaven.ts`）均拆成独立路由/服务/面板文件，仅在 `routes/index.ts` 与 `ModalHost.tsx` 追加 1–3 行注册。
3. **数据库迁移隔离（已由 main 底座提交定稿，见 [`WAVE-6-SCHEMA-CONTRACT.md`](./WAVE-6-SCHEMA-CONTRACT.md)）**：6B 新增表已落盘 SQLite `apps/server/drizzle/0028_wave_6b_pve.sql` / PG `apps/server/drizzle-pg/0026_wave_6b_pve.sql`，幂等建表在 `apps/server/src/db/wave6b-pve.schema.ts`（`ensureWave6bPveSchema`，外传/天界）与 `apps/server/src/db/wave6b-maze.schema.ts`（`ensureWave6bMazeSchema`，试炼迷宫）；并行分支**不得新增迁移文件或改动已定稿列名**。
4. **安全红线**：迷宫资源公式 `param1_min_expr` / `param1_max_expr` 必须用白名单递归下降解析器或受限表达式计算器求值，禁止动态执行脚本字符串。

---

## 五、门禁验收与阶段收尾交接要求

1. **受影响与全量串行验证**（严格遵守 [`AGENTS.md`](../AGENTS.md) §5.6，禁止并发）：
   ```powershell
   pnpm --filter @js/shared typecheck
   pnpm --filter @js/server typecheck
   pnpm --filter @js/client typecheck
   pnpm --filter @js/shared exec vitest run --maxWorkers=10
   pnpm --filter @js/server exec vitest run --maxWorkers=10
   pnpm --filter @js/client exec vitest run --maxWorkers=10
   ```
2. **关键端到端闭环验证**：
   - `6B-1`：镇妖塔买体力/刷层、八卦塔残血+药水+5 选 1 抽奖+一击必杀、地阁战败复活/放弃+一击必杀、镜湖降级/放弃/刷奖/一击必杀、地宫 3D 回放+自动刷冢+超级宝箱、洞天加速/突发事件；
   - `6B-2`：外传精英开战+首通榜+托管、大富翁迷宫完整跑通 1 局棋盘、天界无限幻境通关与重置；全程 Console 零未捕获异常。
3. **收尾交接义务（遵循 `AGENTS.md` §2）**：Wave 6B（或 6B-1 / 6B-2）通过审计合并 `main` 后，须同步更新 `ROADMAP.md`、`REMAINING-PARITY-AND-BACKLOG.md`、`MEMORY.md`，并检查/补全下一波次详细任务单（`WAVE-6C-TASK-LIST.md` 或 `PHASE-7-TASK-LIST.md`）。
