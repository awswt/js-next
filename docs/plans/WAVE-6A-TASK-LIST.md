# Wave 6A 详细开工任务单：高频养成闭环与主线自动托管

- **适用阶段**：阶段 6 · v1.1 第一短波次（前置依赖：阶段 5 `feat/wave-r5-mall-release` 合入 `main` 并打标 `v1.0.0-ts`）
- **建议分支与工作树**：`feat/wave-6a-growth-auto`（工作树 `E:\google\workspace\js\worktrees\wave-6a`）
- **并行关系**：可与 [`WAVE-6B-TASK-LIST.md`](./WAVE-6B-TASK-LIST.md)（高阶 PVE 副本线）同步并行推进
- **原版查证真源**：`E:\google\workspace\js\js-origin`（配置表 `extracted/tables/device/*.json`、协议 `source/pbdata/game/net/data/`、控制类 `source/Assembly-CSharp/`）

---

## 一、开工前实盘核查纠偏（避免重复造轮子）

经 2026-12-27 对照 `js-next` 源码与 `js-origin` 551 张原版表逐项核实，Wave 6A 并非全部从零开发，需严格区分**全新建设（4 项）**与**既有 WP8/WP14A 深度对齐（4 项）**，并修正一处旧清单表名偏差：

1. **全新建设（当前 0% 实现，4 项）**：`T6A-1` 主线自动征战托管（Ch.29）、`T6A-2` 修为兑换体系（Ch.14）、`T6A-3` 武将互换（Ch.19）、`T6A-4` 神格采矿（Ch.28）。
2. **既有系统深度对齐（已有基础路由，聚焦协议与规则缺口，4 项）**：
   - `T6A-5` 橙魂兑换（Ch.15）：`/p7/divine-general/exchange` 已实现基础版，但未接入原版 `orange_soul_exchanges` 2 档配置。
   - `T6A-6` 圣阶抽卡与分解/兑换（Ch.18）：`/p7/shengjie/draw|upgrade|resolve|exchange` 已落盘于 `wp8-progression.ts`，但缺失指定卡包 `bagid`、保底计数 `baodi_times` 与原版“拆卡换升阶币→按 `buy_num` 定向购卡”语义。
   - `T6A-7` 将星选将/刷新/复活（Ch.22）：`/p7/general-star/refresh|select|challenge|revive` 已落盘于 `wp8-progression.ts`，但需对齐原版多将槽位编队、10 轮持续进度、指定武将复活与 3D 战报回放。
   - `T6A-8` 封神榜成就（Ch.27）：`/god-list/achievements/:id/claim` 已落盘于 `wp14a-godlist-world.ts`，需对照原版 `CSGodListChengJiuActive_0x81D(group)` 对齐 216 条分组激活与全量前端展示/战力生效核验。
3. **旧清单纠偏（Ch.14）**：原版 551 张设备/APK 表中**不存在** `general_tests` 与 `card_rank_ups` 两张表；Ch.14 真正缺失的是原版修为兑换 4 张表（`practice_exchanges`、`practice_exchange_golds`、`practice_exchange_rates`、`practice_money_exchanges`）及 3 条协议（`0x35C/0x35D/0x3DF`），而武将升级记录（`general_upgrades`）与卡牌升阶（`general_shengjies`）均已在 WP8 落盘，无须另建表。

---

## 二、开工前必须拍板的 2 项产品规则（`T6A-0` 阻塞清零）

如以下两项在开工前已有定稿，则作为可选子项 `T6A-9` / `T6A-10` 纳入本波次；若尚未定稿，严禁卡住 `T6A-1`~`T6A-8`，直接顺延至 Wave 6C。

- **决策 D1（Ch.09 / Ch.12）**：橙宝石特殊摘除手续费/返还规则，以及法宝降级材料返还比例（原版无独立配置表，当前基础拆解/降级链路已通）。
- **决策 D2（Ch.13）**：主角星宿是否由「累计修为只读解锁」切为「消耗修为解锁」，以及是否将天赋页切换为 760 行原版 `army_stars`（改动面较大，建议单独开专项子 PR，不与 `T6A-1`~`T6A-8` 混提）。

---

## 三、分项详细任务清单（8 个必做项 + 2 个待决策可选项）

### `T6A-1` 主线自动征战托管状态机（Ch.29 · 新建）
- **原版真源**：
  - 协议：`CSCampaignAutoEnter_0x420`、`CSCampaignAutoStart_0x421(idcampaign, idtroop, count, material_times)`、`CSCampaignAutoStop_0x422`、`CSCampaignAutoFinish_0x423`、`CSCampaignAutoRefresh_0x424` 及对应 `SC*` 回包、`db_character_campaign_auto`
  - 配置表：`campaigns`、`campaign_troops`、`campaign_troop_drops`
- **当前基线**：[`apps/server/src/routes/campaign.ts`](../../apps/server/src/routes/campaign.ts) 仅有瞬时扫荡 `POST /campaign/sweep`，无挂机队列、中途停止、元宝加速完成与离线刷新状态机。
- **开发要求**：
  1. 新增持久化运行表 `player_campaign_auto`（双栈 SQLite + PG Schema）：记录 `playerId`、`stageId`、`targetCount`、`completedCount`、`materialTimes`、`startedAt`、`intervalSec`、`status`（`IDLE/RUNNING/FINISHED`）、`pendingRewardsJson`。
  2. 在 `campaign.ts` 与 `services/campaign-parity.ts` 扩展 5 个权威接口：`GET /campaign/auto/state`、`POST /campaign/auto/start`、`POST /campaign/auto/stop`、`POST /campaign/auto/finish`（元宝立即完成剩余次数）、`POST /campaign/auto/refresh`（按服务器时间结算已完成轮次并扣体力发奖）。
  3. 托管结算必须与 `POST /campaign/sweep` 共享同一套掉落与体力扣减公式，并接入 `recordQuestEvent` 主线任务埋点；并发锁保护防止重复领取。
  4. 前端在 `apps/client/src/ui/panels/CampaignPanel.tsx` / `StageBriefingDrawer.tsx` 增加「自动征战」托管条（设定次数、倒计时、中途停止、元宝秒完成、收获汇总）。
- **验收标准**：启动托管 → 推进虚拟时钟 `refresh` 按轮次准确扣体力并发奖 → `stop` 退回未消耗体力/停止推进 → `finish` 扣元宝一次性结清；前后端单测全绿。

### `T6A-2` 修为兑换全链路（Ch.14 · 新建）
- **原版真源**：
  - 协议：`CSPracticeExchange_0x35C`（经验换修为）、`CSPracticeExchangeGold_0x35D`（元宝暴击换修为）、`CSPracticeMoneyExchange_0x3DF`（铜钱换修为）及对应 `SC*` 回包（含暴击倍率 `cri`）
  - 配置表：`practice_exchanges`（51 行：`level, exp, practice, practice_gold`）、`practice_exchange_golds`（10 行：`times, gold`）、`practice_exchange_rates`（10 行：`id, rate`）、`practice_money_exchanges`（460 行：`id, level, times, money, practice`）
- **当前基线**：仓库尚未导出该 4 张配置表，无对应接口与 UI 入口。
- **开发要求**：
  1. 在 `data/tables/seed/` 导出原版 4 张修为兑换配置 JSON（附导出脚本与 Zod Schema），由 `table-loader.ts` 加载校验。
  2. 新增每日兑换计数存储（可并入玩家每日计数表或新建 `player_practice_exchange_daily`），按 UTC 日切重置 `expTimes`、`goldTimes`、`moneyTimes`。
  3. 新增权威服务 `services/practice-exchange.ts` 与路由（挂载于 `routes/main-hero.ts` 或新建 `routes/wave6a-growth.ts`）：`GET /practice-exchange/state`、`POST /practice-exchange/exp`、`POST /practice-exchange/gold`、`POST /practice-exchange/copper`；严格按表校验等级/次数/消耗，使用注入 `seed` 按 `practice_exchange_rates` 掷暴击倍率并写入 `practice`（修为）货币与消费账本。
  4. 前端在主角/养成面板（`GrowthPanel.tsx` 或 `MainHeroFormSection.tsx`）新增「修为兑换」子区块，清晰展示今日剩余次数、单次消耗与暴击反馈。
- **验收标准**：3 种兑换路径消耗与产出 100% 匹配原版 4 表；超出每日次数返回 `CONFLICT`；铜钱/经验/元宝不足返回 `INSUFFICIENT_RESOURCES`。

### `T6A-3` 武将互换 / 培养无损转换（Ch.19 · 新建）
- **原版真源**：
  - 协议：`CSGeneralSwitch_0x3A9(genid1, genid2)` → `SCGeneralSwitch_0x3A9(result, change_artifact, onegen, geninsquad, genoutsquad)`；客户端参考 `source/Assembly-CSharp/GeneralSwitchUI.cs`
  - 配置表：`general_templates`
- **当前基线**：全仓 0 实现。
- **开发要求**：
  1. 在 `services/hero-switch.ts`（或 `heroes-growth.ts` 对应服务）实现单事务原子互换：
     - 校验两将均归属当前玩家、互不相同、均非主角（禁止主角参与互换）；
     - 互换两将的等级、经验、培养/星级进度、已穿戴装备槽与护符/法宝（按 `changeArtifact` 选项或默认联动，保证槽位唯一约束不冲突）；
     - 同步更新所有阵型预设（`formation_sets`）与主阵型中两将的站位引用（对齐原版 `geninsquad` / `genoutsquad`），避免出现幽灵武将或重复上阵；
     - 互换完成后立即触发 `settlePlayerState` 与战力重算。
  2. 暴露接口：`POST /heroes/switch`（校验 `heroIdA`, `heroIdB`, `swapEquipment`, `swapArtifact`）及预览接口 `POST /heroes/switch/preview`。
  3. 前端在武将界面（`HeroStagePanel.tsx` / `HeroCollectionDrawer.tsx`）新增「武将互换」弹窗，展示互换前后等级/装备/阵位对比，二次确认后提交。
- **验收标准**：互换后两将属性、装备、法宝、阵型预设全部原子一致，战力无异常漂移，不产生孤立装备/重复上阵记录；事务失败完整回滚。

### `T6A-4` 神格采矿（Ch.28 · 新建）
- **原版真源**：
  - 协议：`CSGodEnter_0x4B0` → `SCGodEnter_0x4B0(troops)`；`CSGodBattle_0x4B1(idtroop)` → `SCGodBattle_0x4B1(iswin, report, stone, killall, cooldown)`；`CSGodHarvest_0x4B2(harvest_times)` → `SCGodHarvest_0x4B2(gold_consume, stone_output, harvest_times)`
  - 配置表：`god_yields`（48 行：`level, stone`）、`god_bonuss`（5 行：`idtroop=0/2/4/6/8`, `stone=50/50/50/50/150`, `stone_rank=10/10/10/10/30`, `level_down=16/12/8/4/0`）
  - 客户端参考：`source/Assembly-CSharp/DivinityUI.cs`、`DivinityHarvestUI.cs`、`DivinityClearUI.cs`
- **当前基线**：全仓 0 实现（封神榜槽位养成已在 `wp14a-godlist-world.ts` 落地，缺神格石日常产出副本）。
- **开发要求**：
  1. 导出 `god_yields` 与 `god_bonuss` 配置到 `data/tables/seed/` 并纳入 `wp14a-config.ts` 或独立 `divinity-config.ts`。
  2. 新增运行表 `player_divinity_mine`：记录每日守军击败掩码、当前挑战冷却 `cooldownUntil`、已收获次数 `harvestTimes`、日切键 `dateKey`。
  3. 新增权威路由（挂于 `routes/wp14a-godlist-world.ts` 或新建 `routes/wave6a-divinity.ts`）：
     - `GET /divinity/state`（进入矿区，返回 5 关守军状态、今日可收获次数与按等级计算的 `god_yields` 产量）
     - `POST /divinity/battle`（接入 `simulateBattle` 确定性战斗引擎与 3D 战报生成，战胜发放 `stone` 并支持全清 `killall` 标记与冷却记录）
     - `POST /divinity/harvest`（支持免费收获与元宝增量收获，发放神格石直接互通封神榜消耗货币）
  4. 前端在 `apps/client/src/ui/panels/wp14a/GodListPanel.tsx` 内新增「神格采矿」页签或子视图，接入 3D 战报回放。
- **验收标准**：5 关守军逐级击败、全清检测、收获神格石可直接用于封神榜槽位升级；3D 战斗回放正常播放。

### `T6A-5` 橙魂兑换原版表对齐（Ch.15 · 对齐既有 WP8）
- **原版真源**：`orange_soul_exchanges`（2 行：`id=2` 120 橙魂→240 技能点 100%；`id=4` 120 橙魂→480 技能点 100%）；客户端参考 `source/Assembly-CSharp/DivineGeneralPowerUI.cs`。
- **当前基线**：[`apps/server/src/services/wp8-progression.ts`](../../apps/server/src/services/wp8-progression.ts) L1323 `exchangeDivineGeneral` 已实现 `kind: 'soul' | 'skill'`，但比例读自简化字段 `settings.skill_points_per_soul`，未直接读取 `orange_soul_exchanges` 档位。
- **开发要求**：
  1. 在 `wp8-config.ts` / `wp8-progression.ts` 接入原版 `orange_soul_exchanges` 配置，支持按档位 `tierId`（普通档 120→240 / 暴击或高级档 120→480，结合 `chance` 概率与 VIP/解锁条件）兑换神将技能点，保持向后兼容既有参数。
  2. 在 `Wp8ProgressionPanel.tsx` 补齐两档橙魂兑换清晰展示与消耗预览。
- **验收标准**：兑换消耗与产出严格匹配 `orange_soul_exchanges`，既有 WP8 单测全绿并新增原版档位测试用例。

### `T6A-6` 圣阶抽卡卡包、保底与拆换闭环对齐（Ch.18 · 对齐既有 WP8）
- **原版真源**：
  - 协议：`CSGeneralShengJieLottery_0x817(lotterytype, bagid)`、`CSGeneralShengJieResolve_0x816(origin_id)`、`CSGeneralShengJieExchange_0x815(origin_id)`、`CSGeneralShengJie_0x814(origin_id)`、`db_character_shengjie_lottery(free_times, money_times, gold_times, baodi_times)`
  - 配置表：`general_shengjie_bags`（110 行，含 `bag_id`）、`general_shengjie_lotterys`、`general_shengjie_lottery_costs`、`general_shengjie_sets`（4 档：`disassemble_num, buy_num, chances`）
- **当前基线**：[`apps/server/src/services/wp8-progression.ts`](../../apps/server/src/services/wp8-progression.ts) L786–945 已有 `/p7/shengjie/draw|upgrade|resolve|exchange`，但存在 3 处明显语义缺口：
  1. `drawShengjieCard` 未接收 `bagId` 筛选卡包，也未持久化保底计数 `baodiTimes`；
  2. `resolveShengjieCard` 被写成“批量升阶”，而原版 `0x816` 是“分解多余圣阶卡换取圣阶币/碎片”；
  3. `exchangeShengjieCard` 被写成“拆卡换灵力”，缺少原版 `0x815` 按 `general_shengjie_sets.buy_num` 定向兑换指定武将升阶卡的接口。
- **开发要求**：
  1. 扩展 `POST /p7/shengjie/draw` 支持可选 `bagId` 与保底计数 `baodiTimes` 持久化（新增字段或独立状态行），保底触发必出高阶卡并重置计数。
  2. 新增或修正明确语义接口（保持旧路由向后兼容，避免破坏既有测试）：补齐「分解换圣阶碎片（按 `disassemble_num`）」与「圣阶碎片定向兑换指定卡（按 `buy_num`）」。
  3. 同步更新 `Wp8ProgressionPanel.tsx` 圣阶页签，支持卡包切换、保底进度条、分解与定向兑换。
- **验收标准**：抽卡→保底触发→多余卡分解得碎片→碎片按 `buy_num` 换指定卡→卡牌升阶→战力提升全链路贯通。

### `T6A-7` 将星多将编队、10 轮进度与指定复活对齐（Ch.22 · 对齐既有 WP8）
- **原版真源**：
  - 协议：`CSGeneralStarEnter_0x70A`、`CSGeneralStarBattle_0x70B(genid, spot)`、`CSGeneralStarGenSelecte_0x70C`、`CSGeneralStarGenRefresh_0x70D`、`CSGeneralStarGenRevive_0x719(genid)`
  - 配置表：`general_star_params`（10 轮 `max_round=10`、免费复活 4 次、元宝复活 40）、`general_star_refresh_costs`、`general_star_challenge_costs`、`general_star_exp_ratios`
- **当前基线**：[`apps/server/src/services/wp8-progression.ts`](../../apps/server/src/services/wp8-progression.ts) L1035–1250 已有 `/p7/general-star/refresh|select|challenge|revive`，但目前仅支持单选 `poolId`，未记录多将阵亡状态与指定 `genid` 复活，前端也需确认是否支持 3D 战报回放。
- **开发要求**：
  1. 扩展将星挑战状态支持多将候选槽位上阵（含单将阵亡标记）与 1~10 轮连续推进；`/p7/general-star/revive` 支持按 `heroId` / `poolId` 定向复活阵亡候选将（优先扣免费复活次数，耗尽扣 40 元宝）。
  2. 战斗返回标准 `battleReport` 并打通前端 3D 战斗回放入口。
- **验收标准**：刷新候选池 → 选将上阵 → 连战多轮 → 阵亡后免费/元宝复活指定将 → 突破升星并同步战力。

### `T6A-8` 封神榜成就分组激活与全量展示对齐（Ch.27 · 对齐既有 WP14A）
- **原版真源**：`god_list_chengjius`（216 行：`id, index, group, needlevel, type, param`）、`CSGodListChengJiuActive_0x81D(group)`；客户端参考 `source/Assembly-CSharp/GodListChengJiuUI.cs`。
- **当前基线**：[`apps/server/src/services/wp14a-godlist-world.ts`](../../apps/server/src/services/wp14a-godlist-world.ts) L553 `claimGodAchievement` 已支持按单条 `achievementId` 领取并计入 `summarizeGodListBonuses`，但原版按 `group` 分组逐阶激活。
- **开发要求**：
  1. 核查 `wp14a-godlist-world.ts` 与 `team-attribute-bonuses.ts`：确认 216 条 `god_list_chengjius` 已全量加载且成就属性实时汇入统一战力管道。
  2. 新增 `POST /god-list/achievements/groups/:group/activate`（或兼容既有接口支持按分组一键激活当前满足 `needlevel` 的阶梯），并校验前阶未激活不可跳阶。
  3. 在 `apps/client/src/ui/panels/wp14a/GodListPanel.tsx` 完善封神榜成就分组进度展示与红点提示。
- **验收标准**：分组逐阶激活逻辑与 216 条原版表一致，激活前后玩家战力变化精确可测。

### 可选待决策项（依赖第二节决策确认后再执行）
- `T6A-9`（依赖 D1）：在 `wp10-equipment-tech.ts` 补齐橙宝石特殊摘除规则与法宝降级返还比例，附前后端文案与单测。
- `T6A-10`（依赖 D2）：单独评估或拆分子分支改造 `main-hero-star-progression.ts` 与 `main-hero-talents.ts`（760 行 `army_stars`）。

---

## 四、与 Wave 6B 并行开发的防冲突契约

1. **专属负责的共享热点**：凡涉及统一战力管道 [`apps/server/src/services/team-attribute-bonuses.ts`](../../apps/server/src/services/team-attribute-bonuses.ts) 的新属性汇入，**由 Wave 6A 独占修改**（Wave 6B 不修改该文件）。
2. **集中入口最小化追加**：在 `apps/server/src/routes/index.ts`、`apps/client/src/ui/overlays/ModalHost.tsx` 仅追加独立导出行；新增服务尽量放独立新文件（如 `practice-exchange.ts`、`hero-switch.ts`、`divinity-mine.ts`）。
3. **数据库迁移隔离（已由 main 底座提交定稿，见 [`WAVE-6-SCHEMA-CONTRACT.md`](./WAVE-6-SCHEMA-CONTRACT.md)）**：6A 新增表已落盘 SQLite `apps/server/drizzle/0027_wave_6a_growth.sql` / PG `apps/server/drizzle-pg/0025_wave_6a_growth.sql`，幂等建表在 `apps/server/src/db/wave6a-growth.schema.ts` 的 `ensureWave6aGrowthSchema`；并行分支**不得新增迁移文件或改动已定稿列名**，后续确需新表用下一空号（SQLite 0030+ / PG 0028+）。
4. **严禁触碰的 Wave 6B 文件**：`routes/p7-pve-towers.ts`、`routes/wp11-pve.ts`、`routes/p7-systems.ts`、`services/wp11-pve.ts`、`services/p7-dongtian-grave.ts`、`ui/panels/p7/PveTowersPanel.tsx`、`ui/panels/p7/Wp11PvePanel.tsx`。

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
2. **关键端到端闭环验证**：浏览器/真机实测主线自动托管、修为 3 路径兑换、两武将互换（含阵型与装备）、神格采矿战斗+收获、圣阶抽卡保底+拆换、将星复活、封神榜成就分组激活，Console 零报错。
3. **收尾交接义务（遵循 `AGENTS.md` §2）**：Wave 6A 通过审计并合并 `main` 后，须同步更新 `ROADMAP.md`、`REMAINING-PARITY-AND-BACKLOG.md`、`MEMORY.md`，并在 `docs/plans/` 下产出下一波次详细任务单（`WAVE-6C-TASK-LIST.md`）。
