# Wave 6C · T6C-9 quest condition_type 全量映射表

- 生成日期：2026-12-29
- 真源：`js-origin/extracted/tables/device/quest_condition_types.json`（原版 63 类条件定义，字段 `name` / `param0_name` / `param1_name`）与 `quests-parity.json`（159 条任务，实际引用 40 个 `condition_type`）
- 实现：`apps/server/src/services/quests.ts`（`deriveQuestProgress` + `recordQuestEvent` + `questProgressOnRow`）
- 合并规则：`effectiveProgress = max(player_quests 存储进度, deriveQuestProgress 快照推导)`；快照推导类不写 `player_quests`，事件埋点类在 `deriveQuestProgress` 的 `default` 分支返回 0（不导出分类常量、不产生告警副作用）、由 `recordQuestEvent` 累加并落库

## 分类统计（按权威数据来源标注）

| 分类 | 数量 | 说明 |
| --- | --- | --- |
| 快照推导 | 12 | `deriveQuestProgress` 直接读 `loadSnapshot` 的玩家状态 |
| 事件埋点（已接通） | 23 | 服务端 gameplay 真实写路径调用 `recordQuestEvent({ conditionType, delta })` 写入 `player_quests`，`deriveQuestProgress` 返回 0，经真实接口可达 |
| 事件埋点（未接通：2/6/7） | 3 | 原版为「师门/国家捐献」钱币/元宝/灵气，js-next 当前无该业务入口；**同盟捐献不是师门/国家捐献，不得映射到这三类**；事件进度为 0 |
| 原版废弃/不可达（5/66） | 2 | 原版存在但 js-next 无对应玩法或数据源，`deriveQuestProgress` 返回 0，不抛错、不告警 |

> 合计 40 个在用类型（12 + 23 + 3 + 2 = 40）。原版 63 类中其余 23 类无任务引用。

> 注：`condition_type = 1`（mainchar_levelup）在原版定义中存在、历史代码 `deriveQuestProgress` 有 `case 1` 分支，但 quests-parity 159 条任务无任何引用，不计入在用 40 类。

## 逐类型映射（40/40）

| type | 原版 name | 原版语义 / 条件参数 | 引用任务 id（条数） | 数据来源 | 分类 |
| --- | --- | --- | --- | --- | --- |
| 2 | cost_money | 向师门/国家捐献钱币（param1 数量） | 2001、3001（2） | 未接通：js-next 无师门/国家捐献接口；同盟捐献（COPPER）不属于该语义，不上报 | 事件埋点（未接通） |
| 3 | campaign_battle_win | 剧情地图征战胜利（param0 地图、param1 次数） | 47 条（6、8…） | 快照 `clearedCampaignCount(snapshot)`；另 `routes/campaign.ts:258/351`、`services/campaign-auto.ts:271` 埋点 `conditionType: 3` 累加通关次数 | 快照推导 |
| 5 | cost_relic | 消耗文物古籍（param1 数量） | 2005、3005（2） | 无数据源：js-next 无「文物古籍」资源与师门/国家捐献接口（`chargeRewards` 仅支持 COPPER/GOLD/SPIRIT/FRIENDSHIP） | 不可达 |
| 6 | cost_gem | 向师门/国家捐献元宝/珠宝（param1 数量） | 2004、3004（2） | 未接通：js-next 无师门/国家捐献接口；同盟捐献（GOLD）不属于该语义，不上报 | 事件埋点（未接通） |
| 7 | cost_mana | 向师门/国家捐献灵气（param1 数量） | 2002、3002（2） | 未接通：js-next 无师门/国家捐献接口；同盟捐献（SPIRIT）不属于该语义，不上报 | 事件埋点（未接通） |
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
| 39 | cost_practice | 消耗历练（向师门捐献/换取特训符，param1 数量） | 2003、2006、3003（3） | `POST /api/v1/wp12/training/talisman/exchange`（`services/wp12-content.ts` `exchangeWp12TrainingTalisman`）成功扣减主将战魂（practice，历练）后同事务上报 `recordQuestEvent({ conditionType: 39, questIds: [2006], delta: costPaid })`，delta=实际消耗量；按任务粒度仅定向 #2006（历练兑换），#2003（师门捐献历练）/#3003（国家捐献历练）保持 0 | 事件埋点 |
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
2. **cost_types（2/6/7）未接通**：原版任务描述为「向师门/国家捐献钱币/元宝/灵气」，与 wp13 同盟捐献（`POST /api/v1/wp13/guilds/me/donate`）不是同一玩法；同盟捐献只记 `activityId: 20` 活跃次数，不再向这三类任务条件上报进度。
3. **type 39 已接通（仅任务 2006）**：历练兑换特训符接口每成功扣减 `costAmount × quantity` 的 practice 后，同事务按实际消耗量以 `questIds: [2006]` 累加 type=39 任务进度（失败/回滚不计数，按 target 封顶）；任务 #2006（「用1000历练向师门换取特训符。」）未达 target 时保持 `ACTIVE`、达 target 后 `COMPLETE` 可领。同类型的 #2003（「向师门捐献1000历练」）与 #3003（「向国家捐献1000历练」）是独立捐献动作，兑换特训符不得推进其进度（保持 0）；js-next 当前无师门/国家捐献接口，二者留待对应入口接入。
4. **未接通/不可达（2/6/7/5/66）**：`deriveQuestProgress` 不保留独立分类分支、`default` 直接返回 0，不抛错、不输出告警日志；相关任务在 `GET /api/v1/quests` 中仍正常返回 `ACTIVE`，不影响领取其它任务。
5. **测试反锚定**：`apps/server/src/__tests__/wave6c-quest-conditions.test.ts` 的期望取自原版 `quest_condition_types` 与 `quests.json` 的任务引用/描述（`// ref:` 已标注），并经由真实 HTTP 接口验证：新号初始进度、`recordQuestEvent` 封顶持久化、战魂兑换特训符实际消耗仅计入任务 2006（2003/3003 保持 0）、同盟捐献不得计入师门/国家捐献任务（2001/2002/2004/3001/3002/3004 保持 0）。
