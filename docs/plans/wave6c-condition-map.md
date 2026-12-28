# Wave 6C · T6C-9 quest condition_type 全量映射表

- 生成日期：2026-12-29
- 真源：`data/tables/extracted/device/quest_condition_types.json`（原版 63 类条件定义，字段 `name` / `param0_name` / `param1_name`）与 `quests-parity.json`（159 条任务，实际引用 40 个 `condition_type`）
- 实现：`apps/server/src/services/quests.ts`（`deriveQuestProgress` + `recordQuestEvent` + `questProgressOnRow`）
- 合并规则：`effectiveProgress = max(player_quests 存储进度, deriveQuestProgress 快照推导)`；快照推导类不写 `player_quests`，事件埋点类在 `deriveQuestProgress` 中返回 0、由 `recordQuestEvent` 累加并落库

## 分类统计（未覆盖数 23 → 0）

| 分类 | 数量 | 说明 |
| --- | --- | --- |
| 快照推导（SNAPSHOT_DERIVED_CONDITION_TYPES） | 12 | `deriveQuestProgress` 直接读 `loadSnapshot` 的玩家状态 |
| 事件埋点（EVENT_DRIVEN_CONDITION_TYPES） | 25 | 服务端 gameplay 路径调用 `recordQuestEvent({ conditionType, delta })` 写入 `player_quests`，`deriveQuestProgress` 返回 0 |
| 原版废弃/不可达（UNREACHABLE_CONDITION_TYPES） | 3 | 原版存在但 js-next 无对应玩法或数据源，`deriveQuestProgress` 显式保留分支、warn 一次、返回 0，不抛错 |
| 未登记（default） | 0 | 未知类型保留 default 分支并 warn 一次、返回 0 |

> 注：`condition_type = 1`（mainchar_levelup）在原版定义中存在、历史代码 `deriveQuestProgress` 有 `case 1` 分支，但 quests-parity 159 条任务无任何引用，不计入在用 40 类。

## 逐类型映射（40/40）

| type | 原版 name | 原版语义 / 条件参数 | 引用任务 id（条数） | 数据来源 | 分类 |
| --- | --- | --- | --- | --- | --- |
| 2 | cost_money | 消耗钱币（param1 数量） | 2001、3001（2） | `wp13-guild-nation.ts` `donateGuild` 同盟捐献 COPPER，`delta = body.amount` → `recordQuestEvent({ conditionType: 2, delta })` | 事件埋点 |
| 3 | campaign_battle_win | 剧情地图征战胜利（param0 地图、param1 次数） | 47 条（6、8…） | 快照 `clearedCampaignCount(snapshot)`；另 `routes/campaign.ts:258/351`、`services/campaign-auto.ts:271` 埋点 `conditionType: 3` 累加通关次数 | 快照推导 |
| 5 | cost_relic | 消耗文物古籍（param1 数量） | 2005、3005（2） | 无数据源：js-next 无「文物古籍」资源与师门/国家捐献接口（`chargeRewards` 仅支持 COPPER/GOLD/SPIRIT/FRIENDSHIP） | 不可达 |
| 6 | cost_gem | 消耗元宝/珠宝（param1 数量） | 2004、3004（2） | `donateGuild` 同盟捐献 GOLD（`chargeRewards` 中 GOLD=元宝），`delta = body.amount` | 事件埋点 |
| 7 | cost_mana | 消耗灵气（param1 数量） | 2002、3002（2） | `donateGuild` 同盟捐献 SPIRIT（灵气），`delta = body.amount` | 事件埋点 |
| 26 | mainchar_level | 主角等级达到（param1 等级） | 9 条（1、2、31、32…） | 快照 `snapshot.player.level` | 快照推导 |
| 27 | campaign_battle | 剧情地图征战次数（param1 次数） | 1001（1） | 快照 `clearedCampaignCount(snapshot)`；另 `routes/campaign.ts:263/357`、`services/campaign-auto.ts:277` 埋点 `conditionType: 27` | 快照推导 |
| 28 | have_equipment | 拥有装备（param0 装备 id） | 7 条（7、34…） | 快照 `ownedEquipmentCount`（装备实例 + 背包 EQUIPMENT 数量） | 快照推导 |
| 29 | join_faction | 加入门派（param1 门派方） | 3（1） | `services/wp13-guild-nation.ts:1048/1111` 埋点 `conditionTypes: [29, 31]` | 事件埋点 |
| 30 | join_nation | 加入国家（param1 国家方） | 4（1） | `services/wp13-guild-nation.ts:2315` 埋点 `[30, 34, 60]` | 事件埋点 |
| 31 | join_alliance | 加入同盟（param1 同盟 id） | 5（1） | `services/wp13-guild-nation.ts:1048/1111` 埋点 `[29, 31]` | 事件埋点 |
| 32 | arena_battle | 竞技场对战次数（param1 次数） | 68、1006、5009（3） | `routes/phase5.ts:211` 埋点 `conditionType: 32` | 事件埋点 |
| 33 | area_patrol | 区域巡查/巡查地图（param1 次数） | 74、81、1009、1010、1011（5） | `services/wp12-content.ts:1743` 埋点 `[33, 48]`、`routes/wp14a-godlist-world.ts:171` | 事件埋点 |
| 34 | attack_city | 发起攻城战（param1 次数） | 1002、1003（2） | `routes/capital.ts:324`（activity 15 配套）、`services/wp13-guild-nation.ts:2315` | 事件埋点 |
| 36 | dongtian_clear | 通关洞天副本（param1 次数） | 73、80、1005（3） | `p7-dongtian-grave.ts:1076/1246`、`p7-grave-ops.ts:1022` 埋点 `conditionType: 36` | 事件埋点 |
| 37 | money_tournament | 参加钱币擂台（param1 次数） | 66、1008（2） | `services/wp13-guild-nation.ts:3314`（activity 13 配套）埋点 `conditionType: 37` | 事件埋点 |
| 38 | gold_tournament | 参加金币擂台（param1 次数） | 67、82、1007、1012…1015（7） | `services/wp13-guild-nation.ts:3056/4605` 埋点 `conditionType: 38` | 事件埋点 |
| 39 | cost_practice | 消耗历练（param1 数量） | 2003、2006、3003（3） | 无数据源：js-next 无「历练」货币与师门/国家捐献/兑换接口（`chargeRewards` 不支持 practice） | 不可达 |
| 40 | equip_general | 上阵/装备武将 | 40、58、5012（3） | 快照 `equippedHeroCount(snapshot)`；另 `routes/wp10-equipment-tech.ts:226` 埋点 `conditionType: 40` | 快照推导 |
| 41 | enchant_equipment | 强化装备（param0 装备 id、param1 等级） | 41、54、55、57（4） | 快照 `maxEquipmentEnhance(snapshot)`；另 `routes/wp10-equipment-tech.ts:241` 埋点 | 快照推导 |
| 42 | faction_lottery | 门派抽奖（param1 次数） | 47、65（2） | `services/wp14b-social-events.ts:1502`（activity 18 配套）埋点 `conditionType: 42` | 事件埋点 |
| 43 | get_salary | 领取俸禄（param1 次数） | 48（1） | `services/heroes-growth.ts:414`、`routes/phase5.ts:228` 埋点 `conditionType: 43` | 事件埋点 |
| 44 | upgrade_tech | 升级科技（param0 科技 id、param1 等级） | 42、59、85…90、5001（7） | 快照 `max(maxTechLevel(techSpirit), wp10TechNodes.level)`；另 `routes/phase5.ts:172` 埋点 | 快照推导 |
| 45 | rapid_training | 特训将领（param1 次数） | 53、5002（2） | `services/heroes-growth.ts:257` 埋点 `conditionTypes: [45, 67]` | 事件埋点 |
| 46 | grant_general | 获得武将（param0 武将 id） | 43（1） | 快照 `snapshot.heroes.length`；另 `routes/phase5.ts:83` 埋点 `conditionType: 46` | 快照推导 |
| 47 | upgrade_building | 升级建筑（param0 建筑 id、param1 等级） | 44、56、83…88、5004（7） | 快照 `max(buildings.level)`；另 `routes/capital.ts:159` 埋点 `conditionType: 47` | 快照推导 |
| 48 | money_patrol | 钱币巡查（param1 次数） | 62、5005（2） | `services/wp12-content.ts:1743` 埋点 `[33, 48]` | 事件埋点 |
| 50 | mana_collect | 灵气采集（param1 次数） | 60、5006（2） | `services/heroes-growth.ts:316`（activity 5）、`routes/capital.ts:261`（activity 1）配套埋点 `conditionType: 50` | 事件埋点 |
| 51 | mana_exchange | 灵气兑换（param1 次数） | 61（1） | `services/heroes-growth.ts:337` 埋点 `conditionType: 51` | 事件埋点 |
| 52 | upgrade_mainchar_tech | 主角修炼/星魂（param0 节点、param1 等级） | 45、75、5014（3） | 快照 `maxSpiritNodeLevel(snapshot)` | 快照推导 |
| 53 | reach_rank | 竞技场爵位达到（param1 爵位） | 46（1） | 快照 `arenaRank.rank`：`floor(p1/2) - rank + 1` | 快照推导 |
| 58 | occupy_resource | 占领无人资源点（param1 次数） | 78、1004、5017（3） | `routes/wp14a-godlist-world.ts:230` 埋点 `conditionType: 58` | 事件埋点 |
| 59 | raid_resource | 抢夺有主资源点（param1 次数） | 79（1） | `routes/wp14a-godlist-world.ts:203/307` 埋点 `conditionType: 59` | 事件埋点 |
| 60 | guild_war_battle | 发起同盟战（param1 次数） | 49、76（2） | `services/wp13-guild-nation.ts:5559`、`:2315` 埋点 `conditionType: 60` | 事件埋点 |
| 61 | guild_raid_battle | 同盟副本（param1 次数） | 50、77（2） | `services/wp13-guild-nation.ts:3931` 埋点 `conditionType: 61` | 事件埋点 |
| 62 | activity_bonus | 活跃度（param0 档位、param1 次数） | 51、69…72（5） | 快照 `floor(activityScore / 10)` | 快照推导 |
| 63 | unlimited_instance | 无限洞天战斗次数（param1 次数） | 63（1） | `services/p7-pve-towers.ts:91/104`、`services/wp11-pve.ts:55-62` 埋点 `conditionType: 63` | 事件埋点 |
| 65 | change_armytype | 更换主角兵种（param1 次数） | 52、64（2） | `services/main-hero.ts:386` 埋点 `conditionType: 65` | 事件埋点 |
| 66 | tutorial | 完成教程步骤（param0 教程 id） | 5003、5007、5008、5010、5015、5016（6） | 不可达：原版由客户端引导协议 `CSTutorialFinish_0x111` 上报（握手 `SCTutorial_0x10f` / `SCTutorialAdd_0x110`，数据表 `_character_tutorial_quest`）；js-next 无引导协议与对应服务端状态 | 不可达 |
| 67 | raise_general | 培养将领（param1 次数） | 5011（1） | `services/heroes-growth.ts:257` 埋点 `conditionTypes: [45, 67]` | 事件埋点 |

## 语义说明

1. **事件埋点类**：进度累加发生在既有 gameplay 写路径内，与资源扣减同事务；`recordQuestEvent` 按 `refresh_type` 计算周期键，已领取任务不再累加；`deriveQuestProgress` 对此类返回 0，`questProgressOnRow` 取 `max(stored, derived)`，不会与快照推导重复计数。
2. **cost_types（2/6/7）**：原版任务描述为「向师门/国家捐献钱币/元宝/灵气」。js-next 现存唯一捐献入口为 wp13 同盟捐献 `POST /api/v1/wp13/guilds/me/donate`（资源枚举 `COPPER`/`GOLD`/`SPIRIT`），在 `donateGuild` 事务内按捐献数量上报 `delta = body.amount`，与 `activityId: 20`（同盟捐献活跃行为）并存。
3. **不可达类（5/39/66）**：保留显式分支、`console.warn` 一次（按类型去重）、进度返回 0，不抛错；相关任务在 `GET /api/v1/quests` 中仍正常返回 `ACTIVE`，不影响领取其它任务。
4. **未知类型**：`deriveQuestProgress` 的 `default` 分支保留兜底，warn 一次并返回 0，不抛错。
5. **测试反锚定**：`apps/server/src/__tests__/wave6c-quest-conditions.test.ts` 的分类期望取自原版 `quest_condition_types` 与 `quests.json` 的任务引用（`// ref:` 已标注），三类并集必须等于在用 40 类。
