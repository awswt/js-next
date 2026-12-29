# 《将神》当前剩余差异、未落地玩法与后续排期总账

- **基线日期**：2026-12-27（主分支 `main` `f4847a7`）
- **历史全量审计快照**：2026-12-25 原始 81 章审查报告已归档至 [`archive/FULL-GAMEPLAY-PARITY-DIFF-REPORT-20261225.md`](./archive/FULL-GAMEPLAY-PARITY-DIFF-REPORT-20261225.md)
- **原版查证首选真源**：`E:\google\workspace\js\js-origin`（551 张设备热更/APK 表、`tables.sqlite`、8,242 个 C# 反编译文件、2,598 个 Java 文件、38 模块索引 `MODULES.md` 与检索工具 `scripts/08_find.py`）；`E:\google\workspace\js\raw_assets` 仅作烘焙 3D/动效与概念图只读对照，严禁改动。
- **代码实盘规模**：36 个服务端路由文件、56 个服务文件、125 张双栈 Schema 表定义（SQLite 26 条迁移 / PG 24 条迁移）、82 个客户端面板、448 武将 / 3,360 技能 / 75 章 450 关；客户端全量内置 63 套章节战场（41.58 MB）、780/780 套翻新 VFX（`tier-core=2 / tier-tiered=778 / tier-cdn=0`）与 136 套 36–47 骨共享骨架（`RUNTIME_EXCLUDED_RIG_STEMS` 已清空）。

---

## 一、已彻底关闭的历史波次摘要（不再列入待办）

| 波次 | 合并提交 | 已收口的核心范围 |
| --- | --- | --- |
| 阶段 0（Wave A0/A1/A2/C/D） | `1494b1d` / `cdbd919` / `1d1fdc5` / `a7d9abb` | 主城特效与四灵兽、技能 VFX/原版 88 战斗 SFX/怀旧 BGM、离线 3D 压缩管线与 3 试点武将、60/61/69/74 外围体验收口、9/10 新商城入口（`WanbaoMallPanel` + `FestivalHubPanel`）与全局 16:9 横屏画框 |
| 阶段 1（Wave R1） | `de958d4` | 03 全服发奖与 100 种资源实例底层、75 服务端等级解锁守卫、76 `/p7/*` 与 `/wp10/catalog` 鉴权补齐、77 动态全表存档覆盖、67 移除前端自报作弊口 `recordActivityByButton` |
| 阶段 2（Wave R2） | `3eef9ff` / `f013f6a` | 01 4×4 统一坐标与免死/单次反击修复、02 战斗特技覆盖率升至 51.9%（735/1,415，45 种 effectKind）、04 阵型科技解锁与全入口 8 槽统一、05 阵容预设 WP10/封神榜原子换装、23 13+ 战斗入口灵兽参战与 3D 完整回放 |
| 阶段 3（Wave R3） | `1c39ba7` / `a2e3bd9` | 旧 4 槽装备/旧护符/旧 P7 神器宝石/旧仙子/旧押镖物理下线、统一战力管道 `team-attribute-bonuses.ts`、07–12 养成闭环（含批量锻造、附魔采石、宝石培养拆解合成、符石全链、护符拆解互换、法宝锻造升级继承制衡降级、科技树队列与 CD 清除）、31/32/36 地宫/洞天/封魔闭环、13–17/20–27 主角四形态 18 绝技/448 武将/将魂/练功房/神将录试炼将星/龙仙界/封神榜闭环、136 套共享骨架与 394 将 2D 资产替换 |
| 阶段 4（Wave R4 + R4-Art-1~6） | `c08a178` ~ `f4847a7` | 43–46 主城 2D/3D 统一、扣材、14 初始地块与 10 外环景观建筑、巡查真实战斗与奖励对齐、拼图源对齐；48 军团科技战力挂载；52–58 国战/突袭/乱斗/营救/天梯真实战斗与 3D 回放、组队战与跨服争霸写链路；63–66/68 好友合并/声望统一/战力拆解终校/社交活动实化/称号有效期战力；67 埋点增至 29 种 `conditionType` 与 21 种 `activityId`；78 VO 通道落盘；80/81 全量内置 63 套章节战场与 780 套 VFX、28 枚货币道具图标与 6 幅法宝独立映射、女主重绘与主角四形态 8 张独立立绘、9 套缺陷共享骨架无损重建 |

---

## 二、阶段 5 待收口清单（当前由 Codex 在 `worktrees/wave-r5` 进行中）

> 对应工作树：`E:\google\workspace\js\worktrees\wave-r5`（分支 `feat/wave-r5-mall-release`），合入 `main` 前严禁并行触碰同类代码。

| 类别 | 编号 / 主题 | 当前状态与收口标准 |
| --- | --- | --- |
| 商城补齐 | 附录 B 第 3 项 · RMB 直购礼包配置框架 | 已在 `wave-r5` 提交（保持 `PAYMENT_CHANNELS_ENABLED=false` fail-closed），待随阶段 5 合并至 `main` |
| 数据修复 | Ch.17 · 至尊任务 `id=6` 奖励映射 | 已在 `wave-r5` 提交（映射孙尚香并支持重复转碎片），待随阶段 5 合并至 `main` |
| 数据治理 | Ch.14 · 448 武将表同名去重清洗 | 保留 23 组跨品质合理同名；清洗 12 组手写种子与原版撞车及 8 组原版占位脏数据（含 7 个 `？？？` 蓝将），并附带存量存档映射迁移脚本 |
| 性能与代码债 | WP29 · DrawCall 与大面板治理 | 主城与战场 `DrawCall <= 80`；拆分超大前端面板组件；评估旧版 15 骨 `public/assets/models/heroes/`（397 文件 172.41 MB）在共享骨架全修复后的退场方案；清理不再挂载的旧面板残留文件（`PlayerMallPanel.tsx` / `ShopPanel.tsx`） |
| 观察项排查 | R4 真机遗留观察项 | 排查 WP13 3D 战斗回放首帧背景偏暗深蓝现象；优化已入盟时团战报名静态文案；补跑 WP13 突袭与巡查战斗真机点击复核 |
| 终验与发版 | `v1.0.0-ts` 最终门禁 | 合入 `main` 最新 R4-Art 成果后，单包串行跑通 `typecheck` / `vitest --maxWorkers=10` / `build`；构建最终 Release APK 在 MuMu 12 完成全链路终验；清理已合入的历史分支与旧 worktree，打标签 `v1.0.0-ts` |

---

## 三、已确认缺源 / 待产品决策的长尾对齐项

| 章节 | 主题 | 现状与阻塞说明 | 归属排期 |
| --- | --- | --- | --- |
| 09 / 12 | 橙宝石特殊摘除与法宝降级返还规则 | 基础拆解/升级/降级链路已通，但原版无独立返还比例配置表，需产品定稿比例后补齐 | 阶段 6（Wave 6A） |
| 13 | 主角星宿修为扣费与 760 行天赋表切换 | 当前 `star_techs` 采用累计修为只读解锁且天赋页沿用精简结构；切换为原版扣费模式与完整 760 行 `army_stars` 改动面大，列为专项决策项 | 阶段 6（Wave 6A） |
| 31 / 32 | 地宫与洞天协议深度对齐 | 23 冢战斗/开箱/掉落与洞天派遣/研究已闭环可玩；剩余地宫 3D 战斗回放、全 12 条原版协议及洞天时间加速/突发事件 | 阶段 6（Wave 6B） |
| 45 | WP12 巡查特训符与黑市商人联动 | `patrol_events` 9/12 事件已闭环；特训符（`id=3,8,12`）缺原版 `train_capable` 消费闭环，黑市商人（`id=10`）待评估是否联动神秘商店 `CSMysteryShopCheck_0x250` | 阶段 6（Wave 6C） |
| 48 | 军团任务配置表缺失 | 实查原版 551 张表及 `quests.idquest_type=4` 均为 0 条，当前保留 4 条既有硬编码任务；需策划补充自研配置或明确降级归口 | 阶段 6（Wave 6C） |
| 67 | 剩余任务 `condition_type` 埋点 | 已实装 29 种 `conditionType` 与 21 种 `activityId`；剩余低频条件与 `quests` 共用条件号细化留待后续补齐 | 阶段 6（Wave 6C） |
| 57 / 58 | 组队战积分发奖与跨服竞猜/旧商店 | 原版 `teamfight_points.type` 语义与 2015 年过期竞猜窗口无有效配置，当前保留只读/零发奖，不伪造经济规则 | 阶段 7（v1.2+） |
| 78 | 角色动作语音（VO）素材 | `AudioManager` VO 专用通道与 `voice-cues.json` 校验体系已就绪，但原版包体 93 条音频全部为 SFX/BGM、无任何武将语音；需外部录制后按清单绑定 | 阶段 7（v1.2+） |
| 运维 | 旧开发库 `apps/server/data/jiangshen.db` 兼容 | 2026-12-23 旧 SQLite 库已含老表 `player_souls`，直接跑新迁移会报重表；如需保留旧开发档需补基线对齐脚本（当前主开发默认用 PG16） | 按需处理 |

---

## 四、原版 0% 未落地独立玩法真实清单（共 33 项）

> 经 2026-12-27 逐路由核查，原报告 40 项 M0 中已有 **7 项核心写链路在阶段 3 实装**（07 装备批量锻造 `/equipment/batch-forge`、08 装备附魔与采石 `/equipment/:id/enchant` 与 `/enchant/*`、09 宝石拆解/培养/卸下 `/gems/*`、10 符石开孔/镶嵌/摘除/合成/一键升级 `/runes/*`、11 护符拆解与互换 `/amulets/:id/disassemble|swap`、12 法宝锻造/进阶/降级 `/artifacts/:id/forge|downgrade`、25 科技树队列扩容与 CD 清除 `/tech-tree/queue-buy|cd-clear`）；29 主线战役已实现普通扫荡 `/campaign/sweep`，仅缺原版自动征战托管状态机。剩余 **33 项** 按优先级分层如下：

### Wave 6A（v1.1 高频养成与主线刚需 · 8 项 · 详细任务单见 [`plans/WAVE-6A-TASK-LIST.md`](./plans/WAVE-6A-TASK-LIST.md)）
- **29 主线自动征战托管（新建）**：原版 `CSCampaignAutoEnter/Start/Stop/Finish/Refresh_0x420..0x424` 自动推进状态机（区别于已有单次扫荡）。
- **14 修为兑换全链路（新建）**：`CSPracticeExchange_0x35C/0x35D`、`CSPracticeMoneyExchange_0x3DF`（原版 4 表 `practice_exchanges` / `practice_exchange_golds` / `practice_exchange_rates` / `practice_money_exchanges`；注：原版无 `general_tests`/`card_rank_ups` 表，武将升级记录与升阶已在 WP8 落盘）。
- **19 武将互换（新建）**：`GeneralSwitchUI`（`CSGeneralSwitch_0x3A9`）。
- **28 神格采矿（新建）**：`DivinityUI`（`CSGodEnter/Battle/Harvest_0x4B0..0x4B2`、`god_yields` / `god_bonuss`）。
- **15 橙魂兑换（WP8 深度对齐）**：已有 `/p7/divine-general/exchange`，需接入原版 `orange_soul_exchanges` 2 档配置。
- **18 圣阶抽卡（WP8 深度对齐）**：已有 `/p7/shengjie/*`，需补齐 `bagid` 指定卡包、保底 `baodi_times` 与原版分解换碎片/按 `buy_num` 购卡语义。
- **22 将星选将、刷新与复活（WP8 深度对齐）**：已有 `/p7/general-star/*`，需对齐多将槽位、10 轮进度、指定 `genid` 复活与 3D 回放。
- **27 封神榜成就（WP14A 深度对齐）**：已有 `/god-list/achievements/:id/claim`，需对齐原版 `CSGodListChengJiuActive_0x81D(group)` 分组逐阶激活与 216 条全量展示。

### Wave 6B（v1.1 高阶 PVE 副本扩展 · 7 项 + 地宫/洞天深化 · 详细任务单见 [`plans/WAVE-6B-TASK-LIST.md`](./plans/WAVE-6B-TASK-LIST.md)）
- **33 镇妖塔体力补充与刷新（WP11 深度对齐）**：`CSZhenYaoTaAddTili_0x81A`、`Refresh_0x81B`。
- **34 八卦塔药水、抽奖与一击必杀（WP11 深度对齐）**：跨层残血、`CSSkyTowerUsePotion_0x285`、`LotteryDraw_0x284`（5 选 1 剔除抽奖）、`OneKillFight_0x2F1`。
- **35 地阁复活与一击必杀（WP11 深度对齐）**：`CSEarthPavilionRevive_0x39B`、`OneKillBattle_0x3DD`。
- **40 镜湖神庙（WP11 深度对齐）**：`CSLakeTempleDegrade_0x73E` / `Giveup_0x73F` / `BonusRefresh_0x744` / `OneKillBattle_0x749`。
- **30 外传与精英战役（新建）**：`anecdote_rewards`、`campaign_copys` 等 5 表及 `CSAnecdoteAuto*`、`GetReward/HeroBuy/Records`。
- **37 大富翁迷宫与限时试炼迷宫（新建）**：`maze_*` + `trial_maze_*`（12 张原版表）与 `MazeUI` 全套棋盘骰子状态机。
- **39 天界征战（新建）**：`heavens` / `heaven_campaigns` / `heaven_drops`（无限幻境 10 关 + 试炼 3 关）。

### Wave 6C（v1.1 主城、军团与专属任务 · 6 项）
- **45 巡查槽位购买**：`buy_patrol_slots`。
- **47 主城驱怪与好友助战打怪**：`BuildingMonsterUI`（`0x48B..0x48E` / `0x39E..0x39F` / `0x4C1..0x4C2`）。
- **49 军团副本（Boss）**：`_guild_campaign_entity_boss` / `_guild_raid_battle_record`。
- **50 军团神树（摇钱树）**：`CSGuildTreeOpenUI` / `Invite` / `CSTreeJoin` / `Summon`。
- **51 军团抽奖**：`CSGuildLottery_0x12e`。
- **67 明月任务与赵云专属任务**：`CSMingyueQuest_0x365/0x367`、`CSZhaoyunQuest*`。

### 阶段 7（v1.2+ 远期外围、低频机制与按需合规 · 12 项）
- **01 战斗冷却机制**：`battle_cds` 细粒度冷却控制。
- **06 洛书（阵核拼图）**：`formation_core_*` 5 张空槽表（需先确认服务端数据与数值规格）。
- **41 木人桩挑战**：`CSDummyChallenge*`。
- **42 打坐冥想**：`MeditationUI`（`CSMeditationStart/End`）。
- **59 跨服争霸竞猜（下注）**：`craftworld_bets` 等 4 表与支持竞猜接口。
- **62 预设武将公平选将切磋（Draft PvP）**：`PresetDuel*UI`。
- **63 好友详情/装备/成就查看**：`CSInspect*`。
- **70 全服战报管理与 URL 回放**：`BattleReportMgrUI` / `battle_report_storages`。
- **71 俱乐部（福利会）**：`ClubUI`。
- **72 点将台**：`DianJiangTaiUI`。
- **73 小秘书**：`SecretaryUI`。
- **74 防沉迷系统**：`anti_addicteds`（仅合规上架需要时开启）。

> **阶段 7 落地状态（2026-12-30 代码/三端测试/PG16 实连/独立审计复验 PASS；MuMu 16 项真机证据待补录）**：本阶段 12 项已全部落地并完成 SQLite/PG16 双栈测试与两轮独立审计收敛。
> - 12 项对应任务卡与详细验收步骤见 [`plans/PHASE-7-TASK-LIST.md`](./plans/PHASE-7-TASK-LIST.md)：`01 → T7-A1`、`06 → T7-B1`、`41 → T7-A2`、`42 → T7-A3`、`59 → T7-D3`、`62 → T7-D1`、`63 → T7-C2`、`70 → T7-C1`、`71 → T7-E71`、`72 → T7-E72`、`73 → T7-E73`、`74 → T7-E74`。
> - 同阶段补充项（见 `docs/ROADMAP.md` §四）：`57/58 → T7-D2`（含 `59` 联动与 `CC-03` 助威文案纠偏、`CC-05` 神赐产出）、`78 语音 → T7-E78`（`CC-02` 非空生产目录，48 条 MP3）、`D-01 视听专项 → T7-ED01`（三阶立绘差异化 + `webgl-rig-v2` Live2D 运行时扩展，严格按 SPEC D-01 白名单落地首批样板）。
> - 6C 外部触发接缝状态：已与 `feat/wave-6c-guild-city` 完成 `monster_help` (id=4) 外部冷却接缝接线（`wave6c-capital-monsters.ts` 接入 `assertWave7CooldownReady` / `triggerExternalWave7Cooldown`，并由 `wave6c-capital-monsters.test.ts` 回归锁定）。
