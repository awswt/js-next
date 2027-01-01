# 《将神》原版（js-origin）vs 重构仓（js-next）全量未迁移内容缺失清单与分阶段接入计划表

- **审计日期**：2026-12-31
- **双边基线**：
  - 原版真源：`E:\google\workspace\js\js-origin`（全部经 `origin_query.py` 只读检索：571 张配置表、38 个玩法模块、92 个主界面按钮 `ui_buttons`、22 类真实战役 `campaigns` 858 部、603 条 CtoS 协议、55 页 `PremiumUI`）
  - 重构仓基线：`E:\google\workspace\js\js-next`（分支 `feat/ui-modern-mobile-redesign`，基线等同 `main` `4316fdf`，已含 `PARITY-F01`～`F12` 合入代码、62 个路由文件 / 617 个显式端点 / 73 份 seed JSON）
- **审计方法**：打破“只看表名进 seed 即当已迁移”的盲区，按 **配置表 → 协议动作 → 后端服务结算 → 前端入口与交互 → 音画/3D 资产** 五层穿透核查，重点挖出**表已进库但逻辑/UI/结算未接入、双轨割裂、数值 Bug、规则降级及整块空白模块**。
- **分级定义**：
  - **A（完全未迁）**：原版存在真实系统/协议/玩法，重构仓无对应逻辑与入口（或仅死表静置在 seed）。
  - **B（后端/表已有但前端缺失或空壳）**：后端接口或 seed 数据已落，但客户端 UI 零调用、仅展示静态数字或硬编码占位。
  - **C（半接入 / 规则降级 / 多轨割裂）**：主流程可跑，但缺关键子操作、存在线上数值/扣费 Bug、双轨/三轨并存割裂或核心机制大幅裁剪。
  - **D（已确认闭环）**：原版核心配置、权威服务端、关键子操作与前端交互已贯通（本清单仅作对照，不重复排期）。

---

## 一、审计全景统计与核心发现摘要

| 审计维度 | 原版实盘规模 | 已闭环 / 覆盖 | 真实缺口与半接入摘要 |
| :--- | :--- | :--- | :--- |
| **配置表（571 张）** | 571 张（含 21 张无行/运行时派生表） | 466 张运行时引用 | **59 张仅进 seed/提取脚本未消费**（含 `battle_buffers`、`artifact_upgrade_advanced*`、`gem_slot_opens`、`campaign_fk_bonuss`、`sealmonster_cds` 等）；**25 张完全未提取**（其中有效/可参考表含 `material_types` 60、`treasure_filters` 9、`chest_models`/`sign_models`、`anti_addicteds` 等；`general_adjusts` 101 经证实原版客户端 0 引用） |
| **战役类型（22 类 / 858 部）** | 22 类真实 `idcampaign_type`（含废弃 type 255 共 39 部） | 10 类完整闭环（精英/英雄外传、橙将幻境、四象、洞天、地宫、迷宫、要塞、镇妖塔等） | **3 大幻境整块未迁（101 部）**：外传幻境 37 部、节日幻境 63 部、活动幻境 1 部；**主线/天赋/灵兽飞升裁剪降级**（主线 450 关 1350 星上限致 >1350~2100 星奖不可达；天赋突破 300 节点与灵兽飞升 125 节点均缩为每阶 1 场）；**支线 12/14 与特殊 6/12 未接战斗** |
| **核心养成 / 战斗 / 装备 / 灵兽 / 主城 / 科技** | 12 个原版大模块 | 主干养成、WP10 炼器 7 页签、4x4 布阵、洛书、兵书等已闭环 | **高危漏洞/断层**：主城 `accelerate: true` 免费秒完工未扣元宝；灵兽买技能前后端价格差 2 倍（30x vs 60x）；铁匠铺建筑属性僵尸化；**背包 & 692 物品图鉴前端 0 UI**；**战斗特技仅覆盖 45/84 种**；主城自由建造/队列/好友拜访未迁；科技树旧版与 1200 节点双轨叠加 |
| **PVE 副本 / 任务 / 活跃度 / 宝库** | 10 个原版大模块 | 地宫 23 层、迷宫、驰援、地阁、镜湖、天界、神将链已闭环 | **高危断链**：47 条主线战役任务 (`ct=3`) 忽略 `condition_param0` 可刷低关秒解；**14 条任务 0 快照 0 埋点（死任务）**；活跃度 3 项 0 埋点 + 2 项错挂路由；**英雄宝库 0 游戏内产出且默认届次锁死**；**4 套 PVE 双轨/三轨并存割裂**（通天塔、木人巷、试炼、静室打坐） |
| **PVP / 跨服 / 军团 / 国战 / 社交 / 运营** | 16 个原版大模块 + 55 页 `PremiumUI` | 单服竞技场、强袭、木人战、校场夺帅、军团主力、俱乐部、三节令、主力付费活动已闭环 | **整块空白**：跨服架构全线空白（4 大跨服玩法降级单服）；**军团战/军团商店/军团俸禄/军团徽章 4 整块空白**；**国战 11 子 UI 缺 8 个**；聊天 10 频道仅开 4 频道；玩家互发私信无写信路由与 UI；`PremiumUI` 缺 9+ 专项页；缺分享/手机绑定/稀有播报/本地推送 |
| **美术 / 3D / 音频 / 数据技术债** | 3D 英雄/建筑、UI 图标、VO、VFX、提取脚本 | 780 VFX、137 共享骨架、126 SFX、63 章节战场、Batch 08a-08e 图标已到位 | 主城 6 座早期 3D 建筑待 1:1 替换；Batch 08f (98 枚主题按钮图标) & 08g (63 张章节横幅) 正生成验收中；12 个提取脚本仍直读未解码 `pkl` (`D-05`)；核心武将 VO 仅 12 将 48/312 条；三阶立绘仅 12 将；旧 15 骨 396 文件待退场 |

---

## 二、全量原版未迁移内容缺失清单（按严重度与性质分层）

### 层级 S0：线上逻辑缺陷、数值错误与玩法断链（必须优先止血）

| 编号 | 级别 | 所属模块 | 问题描述（含双边代码证据） | 玩家影响 | 结论性质 |
| :--- | :---: | :--- | :--- | :--- | :---: |
| **GAP-001** | **C** | 主城建设 | `apps/server/src/routes/capital.ts:144` 允许请求传 `accelerate: true` 直接秒完工建筑升级，**未校验/扣除元宝**；前端 `BuildingModal.tsx` 0 处传递该参数。 | 协议级免费秒完工漏洞 + 前端无加速按钮 | observed |
| **GAP-002** | **C** | 灵兽技能 | 购买灵兽技能前后端价格差 2 倍：服务端 `apps/server/src/services/spirits.ts:825` 扣 `skill.price * 30`（挪用 `spirit_exchanges[0].price=30`），前端 `apps/client/src/ui/panels/spirit/SpiritPanel.tsx:480` 硬编码展示 `skill.price * 60`。 | 玩家所见价格与实际扣费不符（误差 100%） | observed |
| **GAP-003** | **C** | 主线任务 | 47 条主线战役任务 (`condition_type=3`) 在 `apps/server/src/services/quests.ts:370-372` 完全忽略 `condition_param0`（指定战役 ID），仅用累计通关数 `clearedCampaignCount` 对比 `condition_param1`。 | 反复刷第一章低级关即可秒解全部高章主线任务 | observed |
| **GAP-004** | **C** | 任务系统 | `quests-parity.json` 159 条任务中 **14 条永久死任务**（0 快照 + 0 埋点）：`ct=2`（2001/3001 捐献钱币）、`ct=5`（2005/3005 古籍）、`ct=6`（2004/3004 珠宝）、`ct=7`（2002/3002 灵气）、`ct=66`（5003 装备强化 / 5007 洞天 / 5008 无限洞天 / 5010 排兵布阵 / 5015 门派宝箱 / 5016 自动探索）。 | 14 条原版主线/师门/国家/教学任务永远 0 进度无法完成 | observed |
| **GAP-005** | **C** | 每日活跃度 | 24 项 `activitys` 中 **3 项全仓 0 埋点**（`id=4` 招财进宝、`id=19` 浇灌仙树、`id=24` 击败复仇魔王）；**2 项错挂路由**（`id=7` 收获铭石、`id=8` 击败天神未挂 `wave6a-divinity.ts`/`divinity-mine.ts`，错挂于 `wp10-equipment-tech.ts:481,508` 与 `wp11-pve.ts:59`）；4 档活跃宝箱 `ACTIVITY_CHEST_REWARDS`（`quests.ts:280-286`）硬编码静态奖励。 | 每日活跃度进度与实际行为错位，多项日常无法加分 | observed |
| **GAP-006** | **B/C** | 珍宝阁 / 英雄帖 | `apps/server/src/services/hero-treasure.ts:116-146` 明示：全仓无任何玩法产出 `hero_token`（英雄帖，只能 GM 手发），且玩家默认 `craftMatch=1` 低于商店最低解锁届次 `3`，导致全店商品锁死。 | 珍宝阁对普通玩家完全不可用 | observed |
| **GAP-007** | **B/C** | 铁匠铺属性 | 旧 4 槽装备链路已退役返回 404，但 `BuildingModal.tsx:37-38` 仍展示 `EQUIP_ENHANCE_CAP`（服务端 0 消费）与 `EQUIP_ENHANCE_PCT`（`player-modifiers.ts:338-341` 仅作用于退役旧 `equipmentJson`，对现行 WP10 装备 0 生效）。 | 玩家花钱升级铁匠铺，对当前装备强化实际无任何增益 | observed |
| **GAP-008** | **C** | 限时限购商店 | `apps/server/src/services/p97-limited-shops.ts:223`（接入 `shop_limit_items` 15,096 行）对部分原版 `treasure_type` 尚未适配入账，标记“暂不可入账”。 | 部分限时特惠商品玩家无法正常购买入账 | observed |

---

### 层级 S1：表或后端已迁，但前端无 UI / 空壳 / 严重阉割（B 类 & 重度 C 类）

| 编号 | 级别 | 所属模块 | 缺失与断层详情（原版 vs 新版证据） | 结论性质 |
| :--- | :---: | :--- | :--- | :---: |
| **GAP-101** | **B** | 背包与物品图鉴 | 后端已有 `GET /inventory`、`POST /inventory/sort`、`POST /inventory/sell`（`routes/phase5.ts:129-149`）及 `GET /p7/items-codex`（`routes/p7-systems.ts:491`），`phase5-api.ts` 也有封装，但**全 `apps/client/src/ui/` 0 处调用**；同时后端缺失物品使用、开箱、合成、分解及按 `material_types`(60行) 分类过滤。 | observed |
| **GAP-102** | **B** | 争霸英雄帖商店 | `craft_shop_items`（9 行，含天工宝具 `treasure_type=88`）已进 seed，但 `Wp13CrossServerSection.tsx:343,509` 仅显示 `craft.shopItemCount` 数字，无购买接口与商店 UI。 | observed |
| **GAP-103** | **B** | 养成 3 个孤儿接口 | 已实现后端与 `net/` API 但全 `apps/client/src/ui/` **0 处调用**：① 紫将免费领（`claimPurpleFreeGen`，`wp9-api.ts:156`）；② 武将魂格操作（`soulAction`，`wp9-api.ts:66`）；③ 批量金镐挖矿（`enchantDigGoldMany`，`wp10-equipment-api.ts:78`，`Wp10EquipmentPanel.tsx:720-760` 未放按钮）。 | observed |
| **GAP-104** | **B/C** | 玩家互发私信邮件 | `services/mail.ts:107` 已预留 `senderType: 'PLAYER'`，但 `routes/mail.ts:30-75` 仅开放读/领/清已读 5 接口，无 `POST /mails/send` 玩家发信路由与写信 UI（原版 `MailUI` `0x208`）。 | observed |
| **GAP-105** | **B** | 龙仙界战斗回放 | `apps/client/src/ui/panels/spirit/SpiritPanel.tsx:625-637` 龙仙界挑战仅弹 toast 显示 `replayId`，未拉起 `BattleOverlay` 播放战斗动画。 | observed |
| **GAP-106** | **B/A** | 点将台「名将录」 | `apps/server/src/services/dianjiangtai.ts:70-84` 与 `DianJiangTaiModal.tsx:24` 硬编码第三卡 `mingjianglu`（Lv.80）为 `playable: false, statusText: '敬请期待'`，原版名将录升级/抽卡（`treasure_types` 95/98）未实现。 | observed |
| **GAP-107** | **C** | 聚魂炉前端阉割 | `Wp9SoulPanel.tsx:159-195` 写死 `mode: 2` 炼魂及 `6 蓝魂 → 红魂` 单向转化，未开放原版 `GeneralSoulGatherUI` 的四色批量聚魂、多色互转与数量选择。 | observed |
| **GAP-108** | **C** | 多频道聊天与喇叭 | `wp14b-social-events.schema.ts:282` 加载了 10 频道 `chat_channels`，但 `formulas/wp14b-social-events.ts:608-613` 硬编码只开 4 频道（系统/世界/好友/私聊），缺失**同盟、国战、队伍、大小喇叭消耗广播、全服广播** 6 频道。 | observed |
| **GAP-109** | **C** | 全服每日排行榜 | `services/wp14b-social-events.ts:2800-2918` 仅计算并返回玩家本人名次与领奖，无全服 Top N 榜单明细列表与点人侦察；前端折叠在 `EventsSection` 福利流中，缺独立排行榜页（原版 `DailyRankingUI` `0x700`）。 | observed |
| **GAP-110** | **C** | 赵云线 VIP7 法宝档 | 原版 `premium_quests` `id=9`（`quest69==5 && VIP>=7` 领 31 号子龙法宝，`PremiumUI.cs:6078-6090`）未接入入口（`premium-quests.ts:175-182`）；且 `premium_quest_news` 切换降级为进程级 env `PREMIUM_ZHAOYUN_NEW_TABLE` 而非角色级状态。 | observed |
| **GAP-111** | **C** | 献花体系与魅力榜 | `wp14b-social-events.ts:981-1060` 仅迁 1/9/99 送花与最近 5 条通知，缺原版全服送花飘花特效（`SCShowFlower_0x360`）、点花抢礼（`CSBuddyClickFlower_0x359`）及收花/魅力总榜。 | observed |
| **GAP-112** | **C** | 战败多维诊断雷达 | 已迁 24 条文字变强指引（`Wp12ContentPanel.tsx:473`），但缺原版 `BattleValueUI` 在战败结算页按当前关卡推荐战力分项打分（红黄绿进度条 + 一键直达）的即时诊断面板。 | observed |

---

### 层级 S2：系统多轨割裂、死索引与原版核心规则降级（C 类深度架构缺口）

| 编号 | 级别 | 所属模块 | 多轨割裂 / 规则降级详情（含证据） | 结论性质 |
| :--- | :---: | :--- | :--- | :---: |
| **GAP-201** | **C** | PVE 四大玩法多轨割裂 | ① **通天塔 / 八卦图**：P7 顶栏「通天塔」（`p7-pve-towers.ts`，缺残血/药水/一击必杀/买次数，剔除仅 6 档）与 WP11「八卦图」（`wp11-pve.ts`，完整 10 档与药水）两套存档并存，均缺排行榜与助战；<br>② **木人巷**：Wave7 `wood-war.ts`（32 档/20:00 日切/排行榜，未埋 `activityId=22`）与 WP11 `dummy`（埋了 `activityId=22`）两套独立进度；<br>③ **名将试炼**：`trial.ts`（原版 `TrialUI`）与 P7 `trials`(24关)、WP11 `trials`(46关) 三轨并存；<br>④ **静室打坐**：Wave7 `idle-meditation.ts`（`wave7_idle_meditation`）与 WP9 府邸冥想（`player_meditation`）双轨隔离。 | observed |
| **GAP-202** | **C** | 科技树双轨叠加与退化 | 旧简版科技（`POST /tech/:techId/research`）与 WP10 原版 1200 节点科技在 `battle-context.ts:162,178` **双重叠加计算战力**；1200 节点前端分裂在 `GrowthPanel -> 残卷研习`（缺买队列/清 CD 按钮）与 `Wp10EquipmentPanel -> 科技树` 两处，且均退化为平铺分页列表，未按 `tech_tree_node_connects`（1,176 行）渲染原版树状连线。 | observed |
| **GAP-203** | **C** | 战斗特技与 Buff 覆盖不足 | ① 原版 `passive_effect_types` 共 84 种，`packages/shared/src/battle/parity-effects.ts:40-84` 仅实现 **45 种**（39 种在战斗中降级忽略）；<br>② `battle_buffers`（19 行）与 `battle_buffer_effects`（48 行）已解析进 `BattleParityIndex`（`battle/parity.ts:259-361`），全目录 **0 处业务消费**；<br>③ `cooldowns` id=5（`demon` 魔王的逆袭）全服 0 调用；<br>④ 主角默认未切形态时仍回退旧版技能组（`battle-context.ts:110-118`）。 | observed |
| **GAP-204** | **C** | 主线星级上限断裂 | 原版 `type=0` 主线 71 部×12~20 部队；`stages.json` 压缩为 75 章×6 关 = 450 关（ch71-75 为拼凑非主线），满星仅 **1,350 星**，导致 `campaign-parity.json` 35 档星级奖励中 **>1350 ~ 2100 星全部档位永久不可达**（`campaign-parity.ts:138`）。 | observed |
| **GAP-205** | **C** | 天赋突破 / 灵兽飞升裁剪 | ① 天赋突破（`type=17` 60 部×5=300 节点）：`hero-systems.ts:482-502` 每阶仅打 1 场，缺失敌阵时回退本武将镜像；<br>② 灵兽飞升龙仙界（`type=20` 25 部×5=125 节点）：`spirits-ascend-enemies.ts:34-57` 每层仅取最后 1 军团（跳过前 100 节点），敌方等级硬编码 `180 + stage * 2`。 | observed |
| **GAP-206** | **C** | 灵兽二代 / 聚灵 / 兑换缩水 | ① 无 `SpiritExchangeUI`（`0x812`）；<br>② 龙仙界无独立体力购买（`0x3D1`），误用 `spirit_ascend_stamina_costs` 扣主公粮草；<br>③ 龙仙界聚灵（`SpiritFairyGatherUI` `0x3D0`）仅留每日 1 次免费领，缺 `isgold` 金币多次聚灵、`spirit_ascend_salary_costs` 消费及聚灵 UI；<br>④ 二代灵兽缺金龙珠（`0x18A`）、批量上供（`0x73B`）、预览确认（`0x187`）。 | observed |
| **GAP-207** | **C** | 炼器阁死表与机制重写 | ① `artifact_upgrade_advanced*` 3 张高阶法宝进阶表进 catalog 0 消费；<br>② `artifact_forge_info/growup/requirement` 3 表进 catalog 0 消费（`forgeArtifact` 重写为线性立即升级，非原版倒计时铸造）；<br>③ `gem_slot_opens` 进 catalog 0 消费；<br>④ 护符缺限时有效期（`m_amuletEndTime`）与免费/元宝双档拆解；<br>⑤ 附魔缺自动挂机挖矿（`AIdig` / 自动补买银镐）。 | observed |
| **GAP-208** | **C** | 武将互换规则缩水 | `hero-switch.ts:7-22` 仅互换等级/星级/魂/装备，不互换 WP9 培养/天赋/羁绊，无原版 `0x3AA` 护符槽联动，且 `change_artifact=false` 改为不卸装。 | observed |
| **GAP-209** | **C** | 副本与日常细节缺口 | ① 斩妖训练 `sealmonster_cds`（10 行）进 seed 未做冷却校验；<br>② 天神赐宝 `divinity-mine.ts` 缺原版每日天神赐宝榜；<br>③ 剧情系统 `p7-scenarios.json` 缺非主线（外传/任务/功能解锁）独立触发映射；<br>④ 科举答题按 D-F12 降级为单人每日 10 题映射名次，无全服同步场次与实时排行榜；<br>⑤ 大乱斗 `fightBrawlRound` 纯 NPC 对手，无真人匹配与全服实时榜；<br>⑥ 争霸赛缺多轮淘汰赛真实演算、赛程图、消费榜 `CraftCostRankingUI` 与冠军雕像；<br>⑦ 防沉迷 `wave7-anti-addiction.ts` 默认 `false` 且未接真实实名核验。 | observed |

---

### 层级 S3：原版整块完全未迁移的玩法与系统（A 类）

| 编号 | 所属域 | 未迁移模块 / 子系统 | 原版证据（UI / 协议 / 表） | 建议决策口径 |
| :--- | :--- | :--- | :--- | :--- |
| **GAP-301** | **跨服架构** | 跨服网关与 4 大跨服玩法（跨服天梯 / 跨服组队 / 跨服争霸 / 跨服国战） | `CrossLadder` / `CrossTeamFight`（炮台开火、战场 Buff、墓地复活、实时移动、指挥面板）/ `CraftWorldUI` / `CrossNation` | 独立大版本（Wave M4）立项，先建跨服匹配/同步底座 |
| **GAP-302** | **军团体系** | 军团 4 大空白子系统 + 动态日志补齐 | **军团战**（`guild_war_bonuss` / `GuildWarBattle`）、**军团商店**（`guild_shops` + `guild_shop_bonuss` 62 行）、**军团俸禄**（`guild_salary_mods`）、**军团徽章**（`guild_babges`）、**7/8 类军团动态日志**（`guild_message_types`、`F-08b`） | 强烈建议接入（军团长线留存核心，原型 `V3-22/73/74` 已预留） |
| **GAP-303** | **国战体系** | 国战 11 子 UI 中缺失的 8 大子系统 | `NationDailyQuestUI`（国家每日任务 0x61A）、`NationCommandUI`（国家指令）、`NationEventUI`（国战事件 type1/3/4 0x61C）、`NationCityPlayerListUI`（城池在线队列）、`NationPreviewUI` / `NationOpponentUI` / `NationSummaryUI` / `NationProfileUI`、`NationSummonsUI`（召唤令）、粮草衰减与 `nation_kill_bonuss` 击杀榜 | 强烈建议分两批补齐（单服版先补任务/指令/战报/击杀榜，原型 `V3-58/75/76` 已覆盖） |
| **GAP-304** | **战役幻境** | 3 大幻境（101 部战役）+ 战役首杀法宝 + 未接支线/特殊关 | `idcampaign_type=12` 外传幻境（37 部）、`type=14` 节日幻境（63 部 + `campaign_festivals` 77 行）、`type=22` 活动幻境（1 部）、`campaign_fk_bonuss`（首杀法宝 id=117）、`type=8` 未接 6 特殊关（含 122 逆袭的魔王） | 外传幻境 37 部 + `campaign_fk_bonuss` + 122 复仇魔王建议接入；节日幻境 63 部按 F-10 运营档期按需开启 |
| **GAP-305** | **主城与拜访** | 主城自由建造 / 生产队列 / 好友主城拜访 | `BuildingBuildUI`（0x483/0x484 自由建造/移动/造型）、`BuildingProductUI/BatchUI`（0x3A0/0x486/0x494 生产队列）、`BuildingHarvestUI`（0x482/0x485/0x490）、`BuddyUI` 拜访好友主城（0x4C0）与 `BuildingInteractUI`（0x491）、`BuildingQuestUI` | 好友主城拜访+建筑互动建议接入；是否恢复自由摆放建筑由产品拍板（现 14 固定地块更适配横屏 3D 主城） |
| **GAP-306** | **武将与战斗** | 武将槽扩充/离队、战斗投降、一键卸全装、跨玩法组队邀请 | `GeneralManageUI`（0x304 买槽位 / 0x301 离队）、`CSBattleSurrender_0x407`（战斗投降）、`CSRemoveAllEquip_0x185`（布阵一键卸装）、`PackGeneralShopUI`（0x81F）/ `OneGeneralShopBuyUI`（0x820）/ `TreasuryUI`（0x730）、多人组队邀请卡与队伍频道 | 一键卸全装、单将直购、多人组队邀请建议接入；武将槽扩充视产品是否保留背包上限而定 |
| **GAP-307** | **运营活动 (`PremiumUI`)** | 9+ 个未迁专项活动页 | `Shenlong` / `newShenlong`（神龙/新神龙许愿）、`HuangCaiMiaoSha`（皇彩秒杀）、`CaiShiRuKu`（采石入库）、`ZhaoXianNaShi`（招贤纳士）、`WanMeiShiLian`（完美试炼）、`OneTarget~SevenTarget`（开服七日分日多任务目标与总宝箱）、单笔循环充值/累充送道具/合区充值等独立专题页 | 强烈建议接入开服七日目标、神龙许愿、皇彩秒杀、单笔充返（已全部设计在原型 `V3-101..106`） |
| **GAP-308** | **系统杂项** | 4 项外围系统能力 | `ShareUI`（社交分享领奖）、`MobileBindUI`（手机绑定 0x717/0x718，F-09 曾暂标记区域化）、`ItemNoticeUI`（全服稀有获得播报 0x81E）、`NoticeUI.MyLocalNotification`（移动端/Web 本地定时提醒） | 全服稀有播报与本地定时提醒建议优先接入；分享/手机绑定随渠道发版决定 |

---

### 层级 S4：22 类战役实盘对账速查表

| `type` | 原版名称 | 原版战役数 | 当前状态 | 关键缺口 |
| :---: | :--- | :---: | :---: | :--- |
| 0 | 主线 | 71 | **C** | 压成 450 关 / 1350 星，>1350~2100 星奖不可达；缺 `campaign_fk_bonuss` 首杀法宝 |
| 1 | 支线 | 14 | **C** | 仅迁 779 驰援 + 784 兑泽寺，余 12 部（测试/节令关）未接 |
| 2 | 精英外传 | 108 | **D** | 全量 108 关已闭环 |
| 3 | 试炼 | 7 | **C** | `TrialUI` 闭环，但与 P7/WP11 三轨割裂 |
| 4 | 英雄外传 | 319 | **D** | 全量 319 关已闭环 |
| 7 | 四象封魔 | 24 | **D** | 单人/多人组队已闭环 |
| 8 | 特殊 | 12 | **C** | 缺 16 妖魔入侵、81 天兵、82 天神、122 逆袭的魔王（致活跃 24 断链）、688/689 新神将录、691 跨服 BOSS |
| 9 | 洞天 | 10 | **D** | 14 洞天已闭环 |
| 10 | 地宫探宝 | 24 | **D** | 23 层 + 护符联动已闭环 |
| 11 | 木人巷 | 16 | **C** | Wave7 与 WP11 双轨割裂 |
| 12 | **外传幻境** | **37** | **A** | **完全未迁**（`FairySelectUI` 占位“敬请期待”） |
| 13 | 橙将幻境 | 9 | **D** | 9 部 46 节点 + 3 神将链已闭环 |
| 14 | **节日幻境** | **63** | **A** | **完全未迁**（按 F-10 归档暂缓，`FairySelectUI` 占位） |
| 15 | 八卦图 | 5 | **C** | WP11 完整，但与 P7 顶栏「通天塔」双轨割裂 |
| 16 | 神将录 | 1 (83 节) | **C** | `Wp8ProgressionPanel` 已迁，但点将台「名将录」占位 |
| 17 | 天赋突破 | 60 | **C** | 300 节点缩为每阶 1 场且缺阵时回退本将镜像 |
| 18 | 迷宫怪物 | 1 | **D** | 试炼迷宫 46 棋盘已闭环 |
| 19 | 要塞征伐 | 11 | **D** | 要塞 + 4653 行强袭商店已闭环 |
| 20 | 灵兽飞升 | 25 | **C** | 125 节点缩为每层最后 1 军团，等级硬编码 `180+stage*2` |
| 21 | 镇妖塔 | 1 | **D** | 200 层已闭环 |
| 22 | **活动幻境** | **1** | **A** | **完全未迁**（`FairySelectUI` 占位） |
| 255 | 历史废弃 | 39 | 预期跳过 | 原版历史废弃模板 |

---

### 层级 S5：数据技术债与美术/3D/音频资产缺口联动（纳入统一总账）

1. **数据与服务端既有技术债**：
   - `D-05` 剩余 12 个直读未解码 `raw_assets/_decoded_tables.pkl` 提取脚本迁移（`build-{battle,campaign,formations,p97-creation,p97-festivals,wp10,wp12,wp13,wp14a,wp14b}.py` + `extract_p7_{pve_towers,scenarios}.py`）及迁移后清理 `C-P2-1` 26 个旧 raw 键。
   - `TD-SRV-001`～`053` 既有服务端技术债（详见 [TECHNICAL-DEBT.md](./TECHNICAL-DEBT.md)，含 F-05/F-06 写接口请求级幂等 `TD-SRV-052`、F-06 PG16 迁移实测 `TD-SRV-017`、F-08a 天梯体力恢复 / F-08b 军团日志类型 / F-08c 奖励说明表 `bonuslists`）。
2. **美术 / 3D / 音频迁移与接入缺口**：
   - **主城 6 座早期占位 3D 建筑 1:1 替换**：`main_hall`→`zc_benzunjianzhu_nan/nv`、`barracks`→`zc_xiaowuchang`、`bank`→`zc_haohuashangpu`、`spirit_spring`→`zc_linqichi`、`forge`→`zc_haohuaqianghuashipu`、`recruit_hall`→`zc_juhuntai`（详见 [UI_REDESIGN_PROTOTYPE_PLAN.md](./UI_REDESIGN_PROTOTYPE_PLAN.md)）。
   - **UI 图标与横幅补齐接入**：Batch 08f（98 枚六大主题功能按钮图标，当前本机 ComfyUI 生成中）与 Batch 08g（63 张章节横幅），待 8765 验收台确认后随现代二次元 UI 重构统一接入前端。
   - **音画完整度**：核心武将战斗 VO（当前 12 将 48 条 → 目标 312 条）、D-01 差异立绘（当前 12 将）、Live2D 运行包（当前 4 套）、旧 15 骨模型目录 `apps/client/public/assets/models/heroes/`（396 文件 / 172 MB）评估退场瘦身。
   - **Three.js 0.187.0 性能巡检遗留**：打开全屏面板未暂停 `CapitalScene` 渲染、`HeroPreview3D.tsx` 弃用 `THREE.Clock`、部分双面透明材质缺 `forceSinglePass: true`。

---

## 三、分阶段可执行接入计划表（Wave M0 ～ M5）

> **推进总原则**：先止血（M0 修漏洞与死链）→ 再打通已有后端/清理多轨割裂（M1，与新版 110 屏 UI 重构强协同、投入产出比最高）→ 再补齐原版中核心单服玩法（M2 军团/国战/活动/外传）→ 再做深度保真与战斗特技补全（M3）→ 最后攻克跨服底座与实时多人（M4）及全量音画收官发版（M5）。
> **实施纪律**：所有新增/改写的客户端页面**必须**严格遵循 `js-ui-modern-redesign` 技能与 Stitch 110+8 屏原型（零 HTML 表格、六大主题绑定）；所有涉及双栈数据库的迭代须顺延 SQLite/PG 迁移号并执行双栈实库校验。

| 阶段 | 目标与优先级 | 纳入缺口编号 | 核心交付物与主要修改范围 | 预计规模 | 核心验收门禁 |
| :--- | :--- | :--- | :--- | :---: | :--- |
| **Wave M0**<br>线上止血与断链修复 | **P0 必做**<br>消除扣费漏洞、任务作弊、活跃度错挂与商品锁死 | `GAP-001`～`GAP-008` | 1. `capital.ts:144` 补元宝加速扣费与前端按钮；<br>2. 统一 `spirits.ts:825` 与 `SpiritPanel.tsx:480` 买技能铜钱公式；<br>3. `quests.ts:370` 修复 `ct=3` 精确校验 `condition_param0` 战役进度；<br>4. 补齐 14 条死任务与 5 项缺失/错挂活跃度真实埋点；<br>5. 争霸/竞猜/强袭接入 `hero_token` 产出并校正 `craftMatch` 门槛；<br>6. 清理铁匠铺僵尸属性或接入 WP10 强化增益；补齐 `p97-limited-shops` 剩余 `treasure_type` 入账；<br>7. 顺带关闭 `TD-SRV-052` 写接口幂等与 `TD-SRV-017` PG16 迁移实测。 | 3–5 人日 | 单测写死原版表真值反锚定断言；SQLite + PG16 双栈全绿；`quests`/`activitys` 100% 非零可达 |
| **Wave M1**<br>前端断口打通与多轨收口<br>（与 110 屏 UI 重构并行） | **P0/P1 极高 ROI**<br>把已写好的后端全接进新 UI，彻底消灭双轨割裂 | `GAP-101`～`GAP-112`<br>`GAP-201`、`GAP-202` | 1. 落地 **背包 + 692 物品图鉴**（`V3-31`）并补后端使用/开箱/合成/分解/材料分类；<br>2. 补齐 **争霸英雄帖商店**购买、**免费领紫将**、**武将魂格**、**批量金镐挖矿**、**玩家互发私信邮件**、**龙仙界战斗回放**、**赵云 VIP7 法宝档 (`id=9`)**；<br>3. **聚魂炉**开放全色互转与批量；**聊天**解锁同盟/国战/队伍/大小喇叭/广播全 10 频道；**每日排行**补全服 Top N 明细与侦察；落地 **战败多维诊断雷达**（`V3-98`）；<br>4. **收口 5 处多轨割裂**：合并通天塔/八卦图（弃 P7 简版保 WP11）、统一木人巷进度与活跃埋点、收口名将试炼三轨、打通打坐双轨、下线旧简版科技叠加并按 `tech_tree_node_connects` 渲染 1200 节点连线树（`V3-35`）；<br>5. 同步替换 **主城 6 座早期 3D 建筑** + 接入 Batch 08f/08g 验收图。 | 8–12 人日 | 110 屏新 UI 零空壳、零双轨存档、零 HTML 表格；Playwright 横屏 1280×720 全路由 E2E 通过 |
| **Wave M2**<br>军团/国战/单服核心空白补全 | **P1 强烈建议**<br>补齐中后期社交留存与付费活动核心柱子 | `GAP-302`、`GAP-303`<br>`GAP-307`、`GAP-106`<br>`GAP-304`(部分) | 1. **军团四大件**：军团战（单服匹配/布阵/结算）、军团商店（62 商品）、军团俸禄、军团徽章 + 8 类军团动态日志（`F-08b`）；<br>2. **国战单服 8 子系统**：国家每日任务、国家指令（集火/防守）、国战事件（type1/3/4 里程碑与阶段奖）、城池驻防/进攻玩家列表、国战预告/对手情报/结算总览/个人战绩、召唤令、击杀榜日结；<br>3. **核心未迁运营页**：开服七日每日多任务目标（`OneTarget~SevenTarget`）、神龙/新神龙许愿、皇彩秒杀、采石入库、招贤纳士、单笔循环充值与单将直购（`0x820`）；<br>4. **PVE 精选补齐**：外传幻境 37 部（`type=12`）、`campaign_fk_bonuss` 首杀法宝、`type=8` 122 复仇魔王、点将台「名将录」（Lv.80）与 `F-08a` 天梯体力恢复 / `F-08c` `bonuslists`。 | 12–18 人日 | 军团/国战/活动全链路双栈事务幂等；新系统全部直挂对应 Stitch 原型页（`V3-58/73/74/75/76/101..107`） |
| **Wave M3**<br>原版深度保真与数据真源收官 | **P2 品质打磨**<br>拉齐战斗特技、副本节点、社交互动与数据解码 | `GAP-203`～`GAP-209`<br>`GAP-305`、`GAP-306`<br>`GAP-308` + `D-05` | 1. **战斗引擎保真**：补齐剩余 39/84 种 `passive_effect_types` 特技与 `battle_buffers` 19/48 消费、清除主角旧技能回退、接入 `cooldowns#5` 与战斗投降/布阵一键卸全装；<br>2. **主线与副本节点保真**：解决主线 >1350~2100 星级奖可达性、还原天赋突破 300 节点 & 灵兽飞升 125 节点、补齐 `sealmonster_cds`、天神赐宝每日榜、非主线剧情触发；<br>3. **养成与社交细节**：补齐法宝高阶进阶 3 死表、`gem_slot_opens`、二代灵兽金龙珠/批量上供/龙仙界金币聚灵、好友主城拜访与建筑互动、献花全服飘花/抢礼/魅力榜、全服稀有掉落播报（`ItemNoticeUI`）与本地定时推送；<br>4. **数据真源收官**：完成 `D-05` 剩余 12 个 `pkl` 提取脚本迁移至已解码 JSON，并执行 `C-P2-1` 清理 26 个旧 raw 键。 | 10–15 人日 | `passive_effect_types` 覆盖率 ≥95%；12 脚本二次生成字节幂等；全仓 0 未解码 `pkl` 依赖 |
| **Wave M4**<br>跨服网关与实时多人架构（独立大版本） | **P2/P3 远期架构**<br>将单服异步竞技与国战升级为原版真跨服实时体验 | `GAP-301`<br>`GAP-209`(跨服/实时项) | 1. 建设独立 **跨服中心服务 / 赛区路由 / 跨服赛季账本**；<br>2. 升级 **跨服天梯**（报名/定级/正赛三阶段）、**跨服组队战**（实时多人移动/炮台开火/Buff/墓地复活/指挥）、**跨服武道大会**（多轮真实淘汰赛演算/赛程图/消费榜/冠军雕像）、**跨服国战**（多服阵营匹配/实时行军队列/粮草衰减）；<br>3. 升级 **大乱斗真人匹配**、**科举全服同步答题场次与实时榜**、**多人组队房间邀请与队伍频道**。 | 15–25 人日 | 多实例压测 + WS 断线重连恢复 + 跨服发奖幂等校验 |
| **Wave M5**<br>音画完整度、性能巡检与发版收官 | **发版必检**<br>资产全量对齐、包体瘦身与真机验收 | S5 全部资产与性能项 | 1. 完成核心武将 VO 扩充（48→312 条）、三阶立绘与 Live2D 增补、评估清理旧 15 骨 396 文件（-172 MB）；<br>2. 修复 Three.js 0.187.0 巡检 3 项 P1（全屏面板暂停主城渲染、移除弃用 `THREE.Clock`、`forceSinglePass: true`）；<br>3. 节令幻境 63 部按运营日历动态开关；防沉迷接入合规实名通道；<br>4. 补齐阶段 7 MuMu 12 真机验收与 Android APK 全量重新打包验证。 | 5–8 人日 | DrawCall ≤ 80、60fps 稳态、APK 包体达标、真机全流程零报错 |

---

## 四、已拍板决策宪章与 5 项产品边界（2027-01-01 生效，对应 `ADR-20261231-07` / `ADR-20261231-08`）

以下决策已获用户正式批准锁定，所有后续 Agent（DSH / Codex / Antigravity 等）**直接照章执行，不得反复向用户重新确认**：

### 4.1 现代重构默认决策宪章（消除原版服务端记忆负担）

1. **数值与核心机制保真**：凡 `js-origin` 原版表、协议与 C# 代码可查证的规则与数值，一律经 `origin_query.py` 反推并用反锚定单元测试锁死，不凭记忆猜测。
2. **老页游坑点默认现代减负**：原版 2013 年遗留的纯付费卡点或反现代交互限制，默认按现代手游体验减负处理并记录 ADR。
3. **重架构与渠道项默认开关隔离**：真跨服架构、实名防沉迷通道、手机绑定、社交分享统一保留规范接口与新 UI，以特性开关隔离，单服优先闭环。
4. **三段式推进与四象限消债**：
   - **安全/账本债（Wave M0）**：先纯后端止血并补回归测试，完全不动旧表格 UI；
   - **前端断口与多轨冗余债（Wave M1）**：与 110 屏现代 UI 重构合体落地，接通唯一真源当天直接物理删除旧多轨代码与僵尸属性；
   - **整块新玩法与脚本/资产债（Wave M2–M5）**：新 UI 骨架跑通后按模块平滑插入，12 个未解码 `pkl` 脚本与旧 15 骨资产由 Agent 后台全自动批量清零并做幂等校验。

### 4.2 5 项产品边界正式拍板结论（LOCKED）

1. **主城建设模式（`GAP-305`）**：**已锁定** —— 维持当前 14 固定 3D 地块，补齐好友主城拜访（`0x4C0`）、建筑互动（`0x491`）与元宝加速扣费；不退回原版自由摆地块与离线生产队列。
2. **主线 2100 星级奖励可达性（`GAP-204`）**：**已锁定** —— 保持现有 450 关主线，将精英外传与英雄外传星数并入总星级进度统计，零破坏现有主线节奏且立即可达 2100 星全档位。
3. **武将槽位上限与离队（`GAP-306`）**：**已锁定** —— 取消原版付费扩充武将位（`0x304`），保留在编/替补分组管理。
4. **节日幻境 63 部（`GAP-304`）与手机绑定/分享（`GAP-308`）**：**已锁定** —— 维持按运营档期与发版渠道特性开关按需开放，不一次性全开。
5. **跨服架构（`GAP-301`）排期**：**已锁定** —— 先完整交付 Wave M0 → M1 → M2（单服 100% 闭环 + 110 屏现代 UI 焕新上线），Wave M4 真跨服作为独立 v2.0 大版本立项。
