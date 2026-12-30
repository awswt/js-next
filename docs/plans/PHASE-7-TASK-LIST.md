# 《将神》阶段 7 细粒度落地执行任务单（PHASE-7-TASK-LIST）

> **文档定位**：本文档是《将神》阶段 7（v1.2+ 远期外围体验、低频机制与专项升级）**唯一正式开工任务单**。任何执行 agent 接到本文档后，应当**无需再做玩法选题、无需再猜原版规则、无需自行设计数值或表结构**，按本文档给出的分支、任务卡顺序、白名单文件、可编译契约代码、算法、数值表、测试用例和验收命令一步步执行落地到位。
>
> - **编写日期与基线**：2026-12-29；编写时 `E:\google\workspace\js\js-next` `main` HEAD = `a1b9e2c`（已合入 Wave 6A、6B 底座；Wave 6C 在独立 worktree `E:\google\workspace\js\worktrees\wave-6c`（分支 `feat/wave-6c-guild-city`）开发中，编写时审查结论为 `BLOCKED`，尚未合入 `main`）。
> - **任务来源（逐字核对）**：
>   1. `docs/REMAINING-PARITY-AND-BACKLOG.md` L84–96「### 阶段 7（v1.2+ 远期外围、低频机制与按需合规 · 12 项）」：`01 战斗冷却机制`、`06 洛书（阵核拼图）`、`41 木人桩挑战`、`42 打坐冥想`、`59 跨服争霸竞猜（下注）`、`62 预设武将公平选将切磋（Draft PvP）`、`63 好友详情/装备/成就查看`、`70 全服战报管理与 URL 回放`、`71 俱乐部（福利会）`、`72 点将台`、`73 小秘书`、`74 防沉迷系统`；
>   2. `docs/REMAINING-PARITY-AND-BACKLOG.md` L47–48 长尾表：`57 / 58 | 组队战积分发奖与跨服竞猜/旧商店`（阻塞说明原文：「原版 `teamfight_points.type` 语义与 2015 年过期竞猜窗口无有效配置，当前保留只读/零发奖，不伪造经济规则」）、`78 | 角色动作语音（VO）素材`（阻塞说明原文：「`AudioManager` VO 专用通道与 `voice-cues.json` 校验体系已就绪，但原版包体 93 条音频全部为 SFX/BGM、无任何武将语音；需外部录制后按清单绑定」）；
>   3. `docs/ROADMAP.md` §四（L57–60）：
>      - L59「视听专项升级：**78 外部录制核心武将 VO 并接入 `voice-cues.json`**；按需推进 **D-01 三阶独立形态立绘差异化与 Live2D 运行时扩展**。」
>      - L60「远期低频外围与按需合规：01 战斗冷却细化、06 洛书阵核（待确认服务端数据）、41 木人桩、42 打坐冥想、**57/58 组队战积分与跨服竞猜**、62 公平选将切磋、63 好友详情侦察、70 全服战报管理、71 俱乐部、72 点将台、73 小秘书、74 防沉迷合规开关。」
> - **配套前置调研**：[`PHASE-7-PREP-06-LUOSHU.md`](./PHASE-7-PREP-06-LUOSHU.md)（06 洛书阵核前置调研，其 §三建议设计与 §四 3 个待确认项在本文档 **`T7-B1`** 中全部拍板定案；若前置调研的「数据库迁移号」建议与本文档底座规范冲突，**以本文档底座规范为准**，原因见 §0.2 铁律 3）。
> - **原版真源（只读！严禁修改 `js-origin` 或 `raw_assets` 内任何文件）**：`E:\google\workspace\js\js-origin`
>   - C# 客户端/数据镜像源码：`source/Assembly-CSharp/`、`source/Assembly-CSharp-firstpass/`、`source/dbdata/Database/`、`source/dbdata/game/net/data/StoC/`（pbdata 类同时位于 `source/pbdata/game/net/data/`）
>   - 原始配置二进制：`extracted/text_assets/files__db_template1.bytes`、`files__db_template2.bytes`、`files__db_template3.bytes`
>   - 旧提取表 JSON：`extracted/tables/device/*.json`（**仅可当粗查参考，严禁直接复制其中 `int` 字段值作为阶段 7 种子**，原因见 §0.2 铁律 1）
> - **仓库规范（执行前必须通读）**：`docs/AGENTS.md`、`docs/RULES.md`、`docs/plans/WAVE-6-SCHEMA-CONTRACT.md`（其中迁移 journal 规则本文档有专门修正说明，见 §0.2 铁律 3 的实证）。

---

## 目录与任务包总览

| 章节 | 内容 | 对应波次 / 分支 | 任务卡 |
| --- | --- | --- | --- |
| §〇 | 执行者必读：编号消歧、十条铁律、环境命令、6C 隔离、旧测试保护清单 | 全部波次开工前必读 | — |
| §一 | 统一底座契约：建表 ensure、存档备份白名单、共享 Schema 导出、奖励/扣费包装、富文本清洗与时间工具、浮层挂载与 WP8 页签桥 | 各波次共用基础设施规范（由 P7-00 先行落盘或各分支按白名单共建） | `T7-00-01`、`T7-00-02` |
| §二 | Wave 7A 运行时外围：01 战斗冷却细化、41 木人机关（木人桩）、42 打坐冥想（**本分支施工顺序 `T7-A1` → `T7-A3` → `T7-A2`**） | `feat/phase-7a-runtime`（`worktrees/phase-7a`） | `T7-A1`、`T7-A3`、`T7-A2`（按左列顺序施工） |
| §三 | Wave 7B 洛书专项：06 洛书（阵核拼图） | `feat/phase-7b-formation-core`（`worktrees/phase-7b`） | `T7-B1` |
| §四 | Wave 7C 社交与战报：70 全服战报管理与 URL 回放、63 好友详情/装备/成就查看（同一分支先后提交） | `feat/phase-7c-social-hub`（`worktrees/phase-7c`） | `T7-C2`、`T7-C1`（同一分支先后施工） |
| §五 | Wave 7D 先执行卡：57/58 组队战积分发奖与旧商店收口、59 跨服争霸竞猜（押注+押注商店+助威发奖） | `feat/phase-7d-compete`（`worktrees/phase-7d`，与 §六 同一分支顺序施工） | `T7-D2` → `T7-D3` |
| §六 | Wave 7D 后执行卡：62 校场夺帅（公平 Draft PvP） | `feat/phase-7d-compete`（`worktrees/phase-7d`，必须在 §五 两卡完成后执行） | `T7-D1`（最后执行） |
| §七 | Wave 7E-1 快捷与聚合面板：73 小秘书、72 点将台、71 俱乐部（团购福利会） | `feat/phase-7e1-hub`（`worktrees/phase-7e1`） | `T7-E73` → `T7-E72` → `T7-E71` |
| §八 | Wave 7E-2 合规与语音：74 防沉迷系统（默认关闭的合规开关）、78 核心武将 VO 录制接入 `voice-cues.json` | `feat/phase-7e2-compliance-vo`（`worktrees/phase-7e2`） | `T7-E74`、`T7-E78` |
| §九 | Wave 7E-3 视听美术专项：D-01 三阶独立形态立绘差异化与 Live2D `webgl-rig-v2` 运行时扩展 | `feat/phase-7e3-d01-visual`（`worktrees/phase-7e3`） | `T7-ED01` |
| §十 | 阶段 7 总收口：6C 合并后接缝接线、全量双栈测试、PG16+MuMu 真机 16 项验收、审计 PASS、文档状态更新与合入 `main` | `feat/phase-7-integration`（`worktrees/phase-7-integration`） | `T7-CLOSE` |
| 附录 | 附录 A 一键种子生成离线脚本（已实测） / 附录 B 原版清洗文案快照 / 附录 C 原版协议 cmd 溯源速查 | — | 全部任务卡共用 |

> **关于 Wave 7D 章节编排与施工顺序的说明**：文档为了让**阅读顺序 = 实际施工顺序**，把先施工的 §五（`T7-D2` 57/58 → `T7-D3` 59）排在前面、后施工的 §六（`T7-D1` 62）排在后面。三者同属**同一个分支 `feat/phase-7d-compete`**（worktree `worktrees/phase-7d`），在同一个分支内严格串行执行并分别提交 commit，共享同一个前端浮层宿主 `Wave7dOverlays.tsx` 与抽屉按钮组件 `Wave7dDockButtons.tsx`，严禁拆成多个并行分支争抢这两个共享文件。
| 附录 A | 一键种子生成脚本 `emit-wave7-seeds.mjs`（内嵌全部经 ZigZag 修正的原版真值，复制运行即生成种子 JSON，零手抄误差） | 所有需要原版真值种子的任务卡共用 | — |
| 附录 B | 阶段 7 原版 `texts` 文案清洗后快照（已剥离 `#c=`/`#b=` 控制码，可直接引用） | 所有任务卡文案引用 | — |
| 附录 C | 原版协议命令号（cmd 十进制/十六进制）、请求/响应类名与源码位置速查表 | 排障与审计对照 | — |

---

## §〇 执行者必读（不读完本章严禁动第一行代码）

### 0.1 全项编号消歧与真实玩法映射总表（防止做错玩法或平行重复建设）

BACKLOG / ROADMAP 的部分中文名称与原版真实代码存在**同名异义或翻译歧义**。下表给出经过源码逐行交叉验证后的唯一正确解释。**执行 agent 必须严格按「原版真实定位」列施工**，严禁凭标题字面意思另造一套系统。

| 编号 | 文档原始标题 | 原版真实定位（源码/协议/表铁证） | `js-next` 当前基线（已实测核查） | 归属卡号 | 落地形态与隔离契约 |
| --- | --- | --- | --- | --- | --- |
| **01** | 战斗冷却机制 / 战斗冷却细化 | `cooldowns`（6 行账号级冷却定义）+ `battle_cds`（15 行冷却时长阶梯，秒）+ `campaign_cooldowns`（按关卡 troop 的战役失败冷却）+ `CSCooldownClear_0x20`（cmd 32）清冷却 | 主线 `routes/campaign.ts`、竞技场 `services/arena.ts`、WP13 积分赛均无战斗失败冷却拦截；`wp13` catalog 里虽有 `cooldowns` 但 `gold_consume` 是未反变换的翻倍值 6/2/2，且 `arenaChallengeCooldownCost` 仅读 `name='challenge'` 未做冷却计时拦截 | `T7-A1` | **新建独立冷却账本与 `/cooldowns` 接口**，按原版真值种子接入主线、竞技场、附魔强化、积分赛等失败/触发冷却，元宝清除严格按 `ceil(剩余秒/60)*gold_consume`；协助降妖（id=4）/魔王逆袭（id=5）收口时完成业务接缝 |
| **06** | 洛书（阵核拼图） | 5 个 `db_formation_core_*` 运行时结构存在但 device/APK **0 行配置**、**0 协议**、**0 独立 UI**（`PHASE-7-PREP-06-LUOSHU.md` 已实测），数值与拼图规则必须自研 | 只有 `formations.luoshu_level` 预留列（默认 0）与 `FormationOptionsResponseSchema.luoshu.reserved=true`；另有 `ui_buttons.id=90` `formation_set`「洛书」**指的是 6 槽阵容预设切换（已上线）**，不是阵核拼图！ | `T7-B1` | **新建阵核拼图系统（UI 命名「洛书·阵核」）**，与阵容预设切换「洛书阵容」明确区分文案和入口；拍板棋盘/棋子/消耗/货币 93 全部规则并接入 `FormationEffects` |
| **41** | 木人桩挑战 | `WoodWarUI.cs`（标题「木人机关」，`ui_buttons.id=54` `wood_war`）：Lv.30 开启、每日不限次、10 回合连续波次连斩、击败 5 波升一层（+5 级，32 层对应 30..185 级）、当天最佳战绩每晚 **20:00** 排名日结发奖 | WP11 `dummy` 已有「木人巷」玩法（关卡首通/里程碑/日限 10 次，虽借用 `dummy_challenge_*` 表名但规则完全不同） | `T7-A2` | **独立落地「木人机关」新玩法与独立表/接口/页面**，**绝不修改 WP11「木人巷」** 的次数、奖励或测试；用多段 `simulateBattle` 继承残血/怒气模拟连续波次，产出多段 `BattleReport[]` 依次回放（对应原版 `report: List<byte[]>` + `start_turn_index: List<int>`） |
| **42** | 打坐冥想 | `MeditationUI.cs`：主城右下角挂机冥想经验气泡，按玩家 `level` 查 `meditation_exps` 得每分钟经验，VIP<2 封顶 8h（28800s）、VIP≥2 封顶 24h（86400s），主城解锁即开（`checkUI(1u)`，Lv.1）；`CSMeditationEnd_0x15b`（cmd 347）领奖，`Character.addExp(exp, bGeneral=true)` 同时给玩家角色经验与所有上阵武将加同等经验 | WP9 已有「府邸冥想 / 冥想巡查」（Lv.20 门禁、`player_meditation.lastClaimAt` 计时、发 `HERO_EXP`），与原版主城气泡冥想同名但不同源 | `T7-A3` | **独立新建挂机冥想表与接口**（表名 `wave7_idle_meditation`），主城 Lv.1 即可参与，发放 `PLAYER_EXP` + 上阵武将 `HERO_EXP`；**严禁读写 WP9 的 `player_meditation` 或 `lastClaimAt`**；气泡 + 菜单按钮双入口 |
| **57** | 组队战（组队战积分发奖） | `_teamfight_point.cs` `TYPE` 枚举（1..18）与 `teamfight_points`（18 行积分分值）+ `teamfight_bonuss`（52 行排名奖励，`rank=-2,-1,1..50`） | WP13 `teamfight` 已有周赛季（`teamfightSeasonKey` 为 ISO 周 `YYYY-Www`）报名、指挥 `commandTeamfight`、城池/阵营资源与荣誉点商店 `teamfight_shops`；**无个人积分字段**，且把 `teamfight_bonuss` 的行数/长度误用为 `buffCount`；`wp13` catalog 里 `teamfight_points.type` 是未反变换的偶数 2..36（真实为 1..18） | `T7-D2` | **在 WP13 `commandTeamfight` 流程内挂钩积分事件累积**（用本任务单附录真值 `type 1..18` 种子），新增个人积分表与周结算发奖（`teamfight_bonuss`），**保留既有 API 字段不删**，不平行重建组队战 |
| **58** | 跨服争霸打造 / 跨服竞猜与旧商店 | 考据澄清：原版 `CSCrossCraft*`（10 个 CtoS 协议）与 `CSWorldCraft*`（8 个 CtoS 协议）共 18 个协议**全部是跨服争霸赛事协议**（Enter 进入、Players 选手、Reports 战报、Add、Legion 编组、PlayerSupport/Supports/SupportRank 助威），**没有任何锻造装备协议**。「打造」是早期报告对英文 `Craft` 的误译。BACKLOG L47 与 ROADMAP L60 给出的真实尾巴是**跨服竞猜与旧商店** | WP13 `craft` 已有报名 `signCraft`、阵容 `saveCraftLegion`、助威 `supportCraftPlayer`（但助威 `money_bonus` 被误当属性加成 `bonusRate` 展示）；`simple_shop_items` 中 `shop_type=2` 的天梯旧商店 5 行与 `shop_type=1` 的押注旧商店 1 行尚未作为商店玩法完整落地 | `T7-D2`（天梯旧商店 `shop_type=2`）+ `T7-D3`（押注旧商店 `shop_type=1` 与助威发奖纠偏） | 不新建任何「装备打造」玩法；补齐 `simple_shop_items` 两类旧商店并修正助威文案与获胜发奖逻辑 |
| **59** | 跨服争霸竞猜（下注） | 武道会押注预测 `BetUI.cs`（7 种题型，**免费答题预测，不扣元宝下注**！）+ `craftworld_bets` 4 表 + `simple_shop_items` 押注商店 + 选手助威 `CraftSupportUI.cs`（支持的选手获胜后发铜钱 `bonus` + 金钻 `diamond`） | 0% 落地（`craftworld_bets` 仅在 catalog 中只读投影，无答题提交、无结算、无竞猜奖励、无押注商店） | `T7-D3` | **新建押注竞猜子域（挂在 WP13 跨服争霸面板新页签）**，免费答题、动态窗口替换 2015 过期时间戳、真实 `simulateBattle` 锦标赛模拟产答案与计分、发押注积分 `craft_bet_point` + 指定等级符石 + 金钻、落地押注商店与助威获胜领奖 |
| **62** | 预设武将公平选将切磋（Draft PvP） | 「校场夺帅」`PresetDuel*`（`CSPresetDuelInvite_0x2A7` cmd 679 按昵称邀请、`CSPresetDuel_0x2A8` cmd 680 状态机：接受→选先后手→掷骰→公共池轮流选将→选阵型→布阵→服务端算战报回放），原版无奖励表字段（纯公平切磋） | WP15 已有「预设对决」：`/preset-duels`（`inviteCode` 房间、自由选 3 将可重复、`POSITIONING` 自动摇骰、`placePresetFormation` 发铜钱并写双方 `battle_replays`），表为 `p9_wp15_preset_matches` | `T7-D1` | **在 WP15 同体系内扩展「校场夺帅（Draft）」模式**：保留原 `inviteCode` 经典模式与全部旧接口断言不变；Draft 新增独立会话表与 `/preset-duels/draft/*` 端点（同服务域 `wp15-social`），实现昵称邀请 result 1/2/3/4/6/7/8、公共 81 池去重轮流选将、阶段倒计时与超时托管、`findByIdForUpdate` 行锁 + `version` 乐观锁 |
| **63** | 好友详情/装备/成就查看 / 好友详情侦察 | `InspectUI.cs` 5 页签 `basic/general/startech/spirit/honor`；3 个独立按需拉取协议：`CSInspect_0x159`（cmd 345 名片总览）、`CSInspectGenInfo_0x15a`（cmd 346 武将+装备护符宝石）、`CSInspectAchievement_0x271`（cmd 625 成就称号） | 无 Inspect 查看他人详情服务（WP15 有 `combatPowerBreakdown` 战力拆解但非完整 5 页签侦察；`HeroStagePanel` 自身有 `inspectOpen` 变量是查看自己属性，不是他人侦察） | `T7-C2` | **新建只读侦察服务 `/inspect/:playerId/*` 与 5 页签弹窗**，从好友列表、聊天消息、排行榜挂载「查看详情」入口；只读查询，绝不修改被查看者或查看者的任何存档数据 |
| **70** | 全服战报管理与 URL 回放 | `BattleReportMgrUI.cs`：双页签（最近战报上限 5 / 我的收藏上限 5）+ 三操作（观看 3D 回放、复制战报 URL `/battle/<id>` 并置公开、展示到聊天）+ 战报保留 72h（`battle_report_storages`：`character_recent_limit=5, character_saved_limit=5, store_period_length=259200` 秒） | WP15 已有 `battle_replays`、`p9_wp15_report_links` 与 `/reports`（scope `all/mine/favorites/public`）、收藏（**无 5 条上限**）、分享链接（默认 TTL 7 天、最大 30 天）、`/reports/:id/view?token=`（持有效 token 免登录可看）、`ReportsTab.tsx` 与 `openReportReplay` 工具函数 | `T7-C1` | **扩展 WP15 现有 reports 服务而非另建战报表**：新增 `'recent'` scope（保留全部旧 scope 枚举值）、收藏 5 条上限（同一条重复收藏幂等放行）、「展示到聊天」（写世界聊天战报卡片关联表并广播）、复制前端免登录 URL `/battle/:reportId?token=...` 与公开回放页；72h 与最近 5 条采用**视图过滤**，**绝不物理删除 `battle_replays` 行**（防破坏回放归档与跨玩家引用） |
| **71** | 俱乐部（福利会） | `ClubUI.cs` = 「团购福利会」（GroupOn）：6 页签（VIP、明月、宝石护符、灵兽、豪树、豪宅），`groupon_new_templates`（40 行）/ `groupon_templates`（11 行），分全服进度围观奖（`spectator` / 无个人条件）与个人参与奖（全服指标达标 + 个人 `self_need_num` 达标）免费领取 | P97 已用 `groupon_new_templates` 做「月度全服付费团购」（花 100 元宝参团写 `groupon_pools` 与 `player_event_tier_claims`），性质为付费参团，不是原版免费福利会 | `T7-E71` | **独立落地免费团购福利会**（UI 标题「俱乐部福利会」），独立配置快照（修正后的真值 `id` 1..40）与独立领取账本，全服指标实时确定性 `COUNT` 聚合；与 P97 付费团购账本、扣费、领奖完全隔离 |
| **72** | 点将台 | `DianJiangTaiUI.cs`（139 行，纯三卡聚合导航面板，无独立数值）：卡 0「神将录」(`Open`=`_generalbook_check`)、卡 1「将星录」(`Open`=`checkUI('general_upgrade')`)、卡 2「名将录/圣阶」(`Open`=`_cardlottery_check` 即 Lv.80，点击进入 `GeneralShengJieUI` 将领升阶；未开放显示「敬请期待」占位图不可点)；红点分别为 `_general_book_count()`、`_general_upgrade_count()`（将星挑战剩余次数）、`zhenyaota_challenge_times`（L93 原版绑定镇妖塔挑战次数） | WP8 `Wp8ProgressionPanel.tsx` 已有 6 视图：`'general-book'` 神将录、`'general-upgrades'` 将星录、`'shengjie'` 名将升阶等，整体在 GrowthPanel 的 `'progression'` 页签下受 `wp8-progression`（Lv.30）`FeatureGate` 保护 | `T7-E72` | **新建轻量三卡聚合弹窗「点将台」**，点击卡片经一次性页签导航桥打开 WP8 对应视图（不改 `GrowthPanel.tsx` 里的 `<Wp8ProgressionPanel />` 字符串以保全旧测试）；卡片解锁等级与 WP8 实际面板门禁一致并在卡片上明示 |
| **73** | 小秘书 | `SecretaryUI.cs`（200 行）：**主城快捷功能导航面板（不是 AI 聊天）**，把主城顶部按钮按 `_ButtonMain.btnType` 分 `RESOURCE(1)` / `PLAY(2)` / `ELSE(3)` 三行，仅展示 `checker` 解锁检查通过的按钮（`checker==null || checker(item.name)`），每行可视窗口宽 8 槽、翻页步长 1 槽（每次移动 `79` 像素、平滑过渡 `0.3s`），点击直接执行原按钮 handler；`drawButtonLight` 对 `craft`/`craft_tactic`/`daily_ranking` 画高亮提示框 | 玩法抽屉 `GameplayMenuDock.tsx` 仅含 `MORE_MENU` 13 个入口，无三分类横向翻页导航「小秘书」 | `T7-E73` | **纯前端快捷导航弹窗「小秘书」**：按真实存在的 `openModal` 入参构建三分类目录，按 `GAMEPLAY_UNLOCK_RULES` 过滤未解锁项（对应原版 `checker`），提供 8 槽窗口 + 左右翻页按钮（支持 1 槽步进或按页翻页按钮）与功能高亮框；点击跳转真实存在的 modal 或阶段 7 已落地入口，**严禁跳转到不存在的新路由** |
| **74** | 防沉迷系统 / 防沉迷合规开关 | `anti_addicteds`（4 行健康游戏忠告）+ `Global.anti_addicted_on`（默认 `false`）+ `SCFCM_0x06`（cmd 6，`isfcm`）+ `AntiAddictedUI.cs`（按在线时长弹出提醒、超时锁定界面跳转实名 `fcm_url`） | 无防沉迷模块 | `T7-E74` | **实现完整但默认关闭的合规开关**：服务端 `ANTI_ADDICTION_ENABLED`（默认 `false`）+ 开关查询接口 + 服务端权威在线时长心跳累计（防客户端自报时长）+ 开启时展示 4 句健康忠告与在线提醒/休息提示；**默认关闭时零打扰、零拦截、不影响任何现有测试与玩法** |
| **78** | 角色动作语音（VO）素材 | BACKLOG L48 已查明：原版包 93 条音频全为 SFX/BGM、**0 条人声**；ROADMAP L59 要求外部录制核心武将 VO 接入 `voice-cues.json` | VO 通道**已完全接好**：`AudioManager.playVoice` / `playVoicePlan`（L886–935）含 BGM 闪避、并发 2 路、熔断与静音联动；`battle-store.ts:108–109` 已在每帧动作触发时自动调用 `voiceCuesForHeroAction` 并 `playVoicePlan`；`scripts` 校验器实际位于 `apps/client/scripts/validate-voice-manifest.mjs`；`apps/client/src/audio/voice-cues.json` 当前为 `{schemaVersion:1,cues:[],bindings:[]}` | `T7-E78` | **只生产真实 MP3 语音文件到 `apps/client/public/assets/audio/voice_v2/` 并填充 `voice-cues.json`**（严禁重复往 `battle-store` 再挂一次语音监听造成双播！）；按契约变更流程更新 `voice-channel.test.ts` 中写死空表的两处旧断言；补充 MP3 魔数与磁盘非空测试 |
| **D-01** | 三阶独立形态立绘差异化与 Live2D 运行时扩展 | 规范出处 `docs/art/ART_SEMI_AUTO_REFINEMENT_SPEC.md` L50、L69、L828：D-01 采用开源分层 WebGL 路线，仅 T0 重点档与旗舰女将做真交互 Live2D（T1/T2 静态+粒子/轻视差）；`layer-rig-v1` 升级目标为 `rig-v2`（即运行时枚举中的 `webgl-rig-v2`）：分层变形、眨眼、注视、微表情、次级运动、背景独立；严禁靠同图占位/调色冒充三阶 | `HERO_LIVE2D_RUNTIMES` 已含 `'webgl-rig-v2'` 且导入器 `RUNTIMES` 已放行，但前端**只注册了 `layer-rig-v1`**；`HeroStagePanel.tsx:203-206,212` 三阶预览切换已就绪（按 `getUnlockedAscensionTier(star)` 默认选中并支持手动切换），`portraits/<id>_t{1,2,3}.webp` 索引已齐，但**实测 394 个有 tier 索引的武将中 393 个 `_t1/_t2/_t3` SHA-256 完全相同**（同图复制三份占位） | `T7-ED01` | ① 重制 **12 名核心/旗舰武将**的 `_t2`/`_t3` 立绘为真实造型差异化（甲胄结构/兵器/披风/姿态变化，非调色），走官方 `tools/art-ingest/hero-visual-import.mjs` 运行包流程投放并生成索引，写 SHA-256 两两不同测试；② 实现并注册 `webgl-rig-v2` 运行时适配器（纯函数参数/物理计算与 Three.js 渲染挂载分离，零改 `.strict()` 的 `HeroLive2DBindingSchema`）并导入 1~2 个样板包 |

---

### 0.2 阶段 7 十条工程铁律（违反任意一条，审计直接判 BLOCKED）

#### 铁律 1：原版 ZigZag 字段值翻倍陷阱 —— 只使用本任务单核验真值种子
- **实证**：原版 protobuf 对 `int` / `long` 字段统一使用 `DataFormat.ZigZag`（已全量扫描 `source/dbdata/game/net/data/StoC/db_*.cs` 验证：1046 个 `int` 与 2 个 `long` 全部为 ZigZag；`uint`/`ulong` 全部为 `TwosComplement`）。旧提取工具 `js-origin/scripts/07_decode_tables.py` 对 `ZigZag` 只做了 `read_varint` 未做 `(v >> 1) ^ -(v & 1)` 反变换，且 `all_fields.json` 丢失了格式信息。
- **后果**：`js-origin/extracted/tables/device/*.json` 和 `js-next/data/tables/seed/wp13-guild-nation.json` 中，凡来自原版 `int` 字段的值**全部是真实值的 2 倍**：
  - `wp13-guild-nation.json` 的 `cooldowns` 行 `gold_consume` 存为 `6, 2, 2`，真值是 **`3, 1, 1`**（`idcooldown=4,5` 无此字段，真值缺省 0）；
  - `wp13-guild-nation.json` 的 `teamfight_points` 行 `type` 存为 `2,4,...,36`，真值是 **`1..18`**（而 `point` 是 `uint` TwosComplement 未翻倍）；
  - 另有若干 JSON（如早期 `groupon_new_templates` 的 `id` 显示 2..80）存在同样翻倍或实验后处理污染。
- **执行规则**：
  1. 阶段 7 所需原版配置**一律从本文档附录 A 的 `emit-wave7-seeds.mjs` 脚本生成**（该脚本内嵌数据已按 C# `ProtoMember` tag 与 `DataFormat` 直接从原始 `.bytes` 重新解码并逐表核验主键范围、名称配对与 C# 消费代码交叉验证），生成到 `data/tables/seed/wave7-*.json`。
  2. **严禁修改 WP13 现有 `wp13-guild-nation.json` 中 `cooldowns`、`teamfight_points` 等行**（旧测试或 schema 可能断言其行数/快照；阶段 7 通过自己独立的 `wave7-*.json` 读取真值，旧表保持原样不动）。
  3. `uint`/`bool`/`float`/string 字段未翻倍（例如 `meditation_exps.exp` 就是 `151..260` 真值、`craftworld_bet_choices.choice` 就是 `1204` 等真值），**不要画蛇添足对 `uint` 字段再除 2**。

#### 铁律 2：禁止平行重复建设，也禁止同名玩法串台混改
- 已在 WP15 / WP13 / WP8 存在的骨架，必须在同一领域内扩展（见 §0.1 每行最后一列）。
- 严格保护已上线的同名/近源玩法不被混改：
  - WP11「木人巷」关卡玩法（`services/wp11-pve.ts`）不删、不改次数、不改奖励、不改其既有测试；
  - WP9「府邸冥想」（`player_meditation` / `lastClaimAt`）的计时器与发奖逻辑完全不动；
  - P97 月度付费团购（`groupon_pools` / `player_event_tier_claims` / `P97_GROUPON_JOIN_GOLD_COST`）完全不动；
  - WP4 `formation_set` 阵容预设切换与 WP8 `Wp8ProgressionPanel` 现有六个页签顺序不动；
  - WP15 经典邀请码预设对决接口 `/preset-duels`、`/register`、`/select`、`/formation`、`/cancel` 的状态机与旧测试全部保留。

#### 铁律 3：数据库建表统一走 `ensureWave7*Schema` 幂等模式 —— 禁止追加 Drizzle journal、禁止 `ALTER` 旧表
- **实证约束**：`apps/server/src/__tests__/wave-6-foundation.test.ts:130-133` 断言：
  ```ts
  const sqliteTail = sqliteJournal.entries.slice(-SQLITE_TAGS.length);
  const pgTail = pgJournal.entries.slice(-PG_TAGS.length);
  expect(sqliteTail.map((e) => e.tag)).toEqual(SQLITE_TAGS);
  expect(pgTail.map((e) => e.tag)).toEqual(PG_TAGS);
  ```
  只要往 `apps/server/drizzle/meta/_journal.json` 或 `apps/server/drizzle-pg/meta/_journal.json` **末尾追加任何新条目**，该测试就会立刻失败！
- **仓库已验证的正解（WP13 `p9_wp13_teamfight_*`、`p9_wp13_craft_*` 与 Wave 6 大量表均采用此模式）**：
  1. **不新建 `apps/server/drizzle/*.sql` 或 `apps/server/drizzle-pg/*.sql` 文件，不修改两份 `_journal.json`**（PREP-06 中「SQLite 0030+ / PG 0028+ 迁移续号」的写法经核实会与 `wave-6-foundation` 尾部断言冲突，本文档正式修正为 `ensure` 幂等建表，DDL 列名仍与 Wave 6 表风格一致）。
  2. 所有新表 DDL 集中定义在 `apps/server/src/db/wave7-*.schema.ts`，通过 `ensureWave7...Schema(handle: DatabaseHandle)` 执行 `CREATE TABLE IF NOT EXISTS`（**裸标识符，不加反引号也不加双引号**，表名全小写下划线，列名全小写下划线），并用 `WeakMap<DatabaseHandle, Promise<void>>` 缓存 Promise，失败时从 WeakMap 删除 Promise 以允许重试。
  3. 字段类型分支：整数一律写 `dialect === 'postgres' ? 'BIGINT' : 'INTEGER'`（若要用 `boolean` 语义用整数 0/1，不用 PG `boolean` 与 SQLite `integer` 混用），浮点写 `dialect === 'postgres' ? 'DOUBLE PRECISION' : 'REAL'`，字符串写 `'TEXT'`。
  4. **绝不 `ALTER TABLE` 任何既有表**！需要关联既有行的扩展状态一律新建「1:1 或 1:N 关联表」（例如 Draft 会话存自己的新表、战报聊天卡片存新表并用 `message_id` 关联 `chat_messages.id`），这样旧表结构、旧 Drizzle 类型、旧测试和旧库零影响。
  5. 每个 service 公开入口函数的第一行（或 route handler 调用 service 前）必须 `await ensureWave7...Schema(...)`，保证单测中 `freshSqlite` / 临时目录新建的 SQLite 库不手动跑 SQL 也能直接建表。参照 `apps/server/src/services/wave6b-maze.ts`（或 `services/wp13-guild-nation.ts:5814` `await ensureCraftRuntimeSchema(ctx.db)`）的写法。
  6. `DatabaseHandle` 结构（见 `apps/server/src/db/client.ts`）：`handle.dialect`（`'sqlite' | 'postgres'`）、`handle.db`（Drizzle 句柄）、`handle.withTransaction(fn)`。对裸 SQL 查询，使用 WP13 中已有的 `dbQuery(execOrHandle, sqlText, params)` 辅助函数（写文档时已核实 `services/wp13-guild-nation.ts` 内部大量使用 `dbQuery(tx, 'SELECT ... WHERE ... = ?', [param])`；若新独立 service 不便于引用私有函数，可在 `wave7-db.ts` 内按方言封装参数占位转换：`?` 用于 PG 时替换为 `$1, $2...` 并通过 `handle.db` 执行原生 SQL 或直接用双方言 Drizzle 查询构造器 —— **本任务单推荐：所有运行期查询优先使用 Drizzle 双方言表对象 `wave7-drizzle.schema.ts`（`sqliteTable`/`pgTable` 对应同一表名）配合 `and/eq/gte/inArray/isNull/sql` 查询构造器，天然兼容 SQLite 与 PG 且与 `createRepositories(tx)` 同一事务句柄兼容，只有 `COUNT`/`SUM` 聚合用 `sql` 模板**）。

#### 铁律 4：存档备份只收「可安全回滚的个人养成状态」，领奖防重与竞技榜绝不回滚
- `backup-repository.ts:192-220` 的 `consider` 规则：只有当 Drizzle 表对象含 **`playerId` 属性列**、且其表名不在 `BACKUP_TABLE_EXCLUSIONS`（L70–96）中时，才会自动进入单玩家存档导出/覆盖恢复。被覆盖恢复时，表中该玩家现有行会先被删除再插入备份中的旧行（**这会导致「恢复备份后已领取记录被抹掉 → 可以重复领奖刷奖励」**！）。
- 因此本任务单制定显式白名单函数 `getWave7BackupTables(dialect)`（放在 `apps/server/src/db/wave7-drizzle.schema.ts`）并在 `backup-repository.ts` 的 `listBackupTables()` 末尾（`for (const [key, value] of Object.entries(getOnboardingTables()))...` 这一行之后）加两行：
  ```ts
  for (const [key, value] of Object.entries(getWave7BackupTables('sqlite'))) consider(key, value);
  ```
  注意：`getWave7Tables(dialect)` 需按当前 `schema` 方言返回对应表对象（参照 `getWp10Tables()` 内部如何判断当前方言，写文档时已核实 `getWp10Tables()` 不带参数内部自行判断当前激活方言 —— 执行时照 `getWp10Tables` 的签名风格写 `getWave7Tables()` 与 `getWave7BackupTables()`，不传参、内部复用同一方言判断逻辑，保持与 `backup-repository.ts` 现有调用风格一致！）。
- **分类规则（每张新表在 §一 表清单里已标明 `backup: true/false`）**：
  - `backup: true`（含 `playerId` 列，纳入单人存档恢复）：纯个人养成类状态（如洛书阵核背包与棋盘状态这两张表）。这类数据恢复旧档不会额外多发奖励（其他计时器与领奖账本一律排除备份，详见 §1.3）。
  - `backup: false`（二选一实现：① 列入 `BACKUP_TABLE_EXCLUSIONS` 并附中文理由；② 不使用 `playerId` 作为属性名而用 `memberId`/`ownerId`/`hostId` 存玩家 ID，使 `columns.playerId` 为 undefined 从而不被收录 —— **统一采用方式 ① 更清晰**：将防重账本/竞技榜/会话表加入 `BACKUP_TABLE_EXCLUSIONS` 并在字典值中写明理由，同时它们即使有 `playerId` 也安全，审计可读性最好）：
    - **所有领奖防重账本**（如俱乐部领奖记录、冷却清除账本、积分奖励发放账本、竞猜商店订单幂等表）：回滚不得抹除领奖/消费核销事实；
    - **全服竞技排名与积分表**（团队争霸积分、木人最佳成绩榜、竞猜总榜、争霸对局会话、战报卡片关联）：跨玩家共享或影响他人，回滚会篡改榜单或破坏对手状态。

#### 铁律 5：事务、并发、时钟与消费纪律（血淋淋的审计教训汇总）
1. **严禁嵌套事务**：`apps/server/src/db/client.ts` 注释明确禁止在 `withTransaction` 回调内再调用 `withTransaction`（SQLite 全局串行 Promise 队列会自死锁）。规范做法：路由层 `await ctx.db.withTransaction(async (tx) => { const repos = createRepositories(tx); return await serviceFn(repos, ...); })`，service 函数**接收 `repos`（或其内部 `exec`）参数**，内部绝不自己再开 `ctx.db.withTransaction`。跨步骤的只读元数据（如读种子 JSON、读模板）在事务外准备好传入。
2. **防并发覆盖**：对「先 SELECT 读状态 → 判断 → UPDATE 写状态」的行，必须：
   - 玩家表用 `repos.players.findByIdForUpdate(playerId)`；
   - 自定义新表（Drizzle 表对象）在 PG 下加 `.for('update')`（`handle.dialect === 'postgres'` 分支使用），SQLite 下依赖单写者串行事务 + **唯一索引兜底**；
   - 对状态机切换（如 Draft 选将/接受邀请/领奖）必须做**条件更新或 `version` 乐观锁 + 状态白名单校验**：更新时带 `WHERE id = ? AND status = ? AND version = ?`，检查受影响行数 `changes/rowCount === 0` 时抛 `CONFLICT`（「状态已变更，请刷新后重试」），保证两人同时抢同一状态只有一个成功。
3. **幂等键必备**：所有扣费购买、领取奖励、押注提交、清 CD 接口，请求体 Zod Schema 必须包含 `requestId: z.string().min(8).max(64)`（前端用 `Wp15Shared.tsx:92` 已有的 `makeRequestId(prefix)` 生成），服务端以 `(player_id, action_scope, request_id)` 或业务自然键建**唯一索引**：
   - 元宝扣费：`repos.p97Consume.recordGold(playerId, { amount, productKind, productRefId, idempotencyKey, now })` 返回 `{ amount, idempotent }`（已在 `repositories.ts:891-901` 核实签名）。`idempotent === true` 表示已处理过 → **直接返回之前的成功结果（或只读当前状态），绝不再次扣费或发奖**。
   - 非元宝扣费（铜钱 `COPPER`、灵气 `SPIRIT`、押注积分 `craft_bet_point`、荣誉点 `honor_point`、神赐 `ladder_gift` 等）：**严禁调用 `recordGold` 写 `player_consume_ledger`**（只记元宝消费返利账，污染账本即 P1 级 bug）！铜钱/灵气扣减通过 `applyRewards` 传负向 `WALLET` 奖励前需确认 `applyRewards` 是否支持负向扣款（见 §1.4 核查说明）——**统一稳妥做法：铜钱用 `repos.players` 原子条件扣减或在事务内锁玩家行校验余额后 `repos.players.update`，或优先使用已核实的 `repos.wp7.currencies.trySpend(playerId, currencyKey, amount, now)`（`wp7-repositories.ts:69` 签名已核实：返回 `Promise<boolean>`，`false` 即余额不足未扣款！）扣除对应 `wp7_player_currencies` 货币（押注积分 `craft_bet_point`、荣誉点 `honor_point`、神赐 `ladder_gift`、金钻 `diamond` 等全在这张表里），再用 `applyRewards` 发正向奖励**。铜钱 `players.copper` 扣减：锁玩家行（`findByIdForUpdate`）检查 `player.copper >= amount` 后 `repos.players.update(playerId, { copper: player.copper - amount, updatedAt: now })`，非元宝货币绝不写 `player_consume_ledger`。
4. **时间戳单位统一 Unix 毫秒（ms）**：`ctx.now()` 返回毫秒；所有 `created_at`/`updated_at`/`expires_at`/`until_ms` 列存 ms 整数；只有原版表天然秒级的配置字段（如 `store_period_length=259200`、`refresh_time=72000`、CD 秒数 `cd_time`）在配置里保持秒，计算时乘以 `1000` 转 ms，并在代码注释写明。业务日字符串统一 `'YYYY-MM-DD'`（按 UTC+8 05:00 日切用 §1.5 公式），严禁写 epoch 天数如 `'20453'`。
5. **严禁前端自报数值入账**：客户端只能传「操作意图」（选哪个关卡、选哪几个选项、点哪个按钮）与 `requestId`；战斗结果、伤害、连斩数、积分、排名、在线时长、冥想累计秒数一律服务端按 `ctx.now()` 与数据库/模拟结果计算。
6. **支付开关**：`PAYMENT_CHANNELS_ENABLED=false` 默认 403 fail-closed，不得开启。

#### 铁律 6：先红后绿、反锚定与反作弊测试规范
- 测试中的 `// ref:` 注释**只能**指向真实表字段（例：`// ref: cooldowns.gold_consume`）、原版 C# 文件及行号（例：`// ref: js-origin/source/Assembly-CSharp/WoodWarUI.cs:613-638`）或冻结契约文件；**禁止**写 `// ref: PHASE-7-TASK-LIST.md` 或指向自己刚写的函数输出。
- **每个功能先写测试并运行看到预期失败（RED）**，将失败原因摘要记入任务卡执行记录，再实现代码使其通过（GREEN）。
- 正反向测试成对：每个写操作至少测「成功路径」+「门禁拒绝（等级不足）/ 越权拒绝（非本人、非当前操作方）/ 资源不足 / 上限已满 / 重复 `requestId` 幂等 / 状态冲突（过期状态或错误阶段操作）」。
- **严禁写 `readFileSync` + `toContain` 检查自己写的 JSX 源码字符串的测试**（6C P2-9 审计明确判为源码锚定假测试）。前端测试必须走**真实外层容器 → 点击页签/入口按钮 → 面板挂载 → 点击业务按钮 → 断言 DOM 文本、禁用态、接口调用参数或回放状态变化**的行为路径（用项目现有的 Vitest + React DOM 测试环境渲染，允许对 `apiRequest`/网络层做 mock 注入假响应数据，但组件内部逻辑与状态流转必须真实执行）。
- **配置字段全部生效，零死字段**：写进种子 JSON 的每个参数都必须在代码中被读取参与计算或分支判断，并有测试覆盖；不得写一堆用不到的占位字段。`source: 'origin'`（原版真值）与 `source: 'self-designed'`（原版服务端未下发、本文档自研拍板）在配置说明注释里标清。
- **严禁测试靠直充死货币/假进度伪造玩法闭环**（6C P0-2）：测试里需要玩家有高等级、高货币时，等级用正常角色经验发放（`applyRewards` 发 `PLAYER_EXP` 或 `applyPlayerExpGain` 真曲线升级，或在测试构造初始等级参数时走正常升级逻辑），货币用 `applyRewards` 发**该玩法真实产出且存在对应入账路径的真实货币**（如荣誉点 `honor_point`、押注积分 `craft_bet_point`），严禁发一个任何玩法都不产出的废货币去解锁条件，也不靠直接改库把「不可领取状态」改成「可领取」跳过业务校验。

#### 铁律 7：UI 零黑话、文案清洗与 Android WebView Chrome 110 CSS 红线
- 所有展示给玩家的名称必须是中文名（例如阵型显示「天覆阵」而不是 `1`；灵兽技能显示「破坏波动」而不是 `5`；奖励显示「5级伤害符石×2、金钻×5000」而不是 `treasure_type=60`）。阶段 7 候选名已在附录快照中解析好中文 `name`。
- 原版 `texts` 的富文本控制码（`#c=CC66FF`、`#c=ccffff`、`#b=1`、`#b=0`）必须先经 §1.5 的 `stripOriginalRichText` 清洗，严禁原样输出 `#c=FF0000` 到界面。
- CSS 硬红线（`apps/client/scripts/check-webview-css.mjs` 及 `wp15-social-ui.test.tsx:128-147` 强制检查）：
  - 禁止 `color-mix(`、`:has(`、`dvh` / `svh` 单位、`transition-all`；
  - 禁止 `text-[9px]`、`text-[10px]`（最小字号 `text-[11px]`，推荐 `text-[12px]` 及以上）；
  - 禁止 `<table>` 原生表格标签（用 `div` + CSS Grid 或 flex 列表）；
  - WP8 相关文件禁用 `P5Card` / `P5Shell`；
  - 所有可点按钮最小触控高度 `min-h-[44px]`，带语义化 `data-testid`；
  - 拖拽类操作（如 Draft 摆将、竞猜排序、洛书棋子摆放）**必须同时提供按钮操作**（点选棋子→点目标格放置、上移/下移/置顶按钮、左右旋转按钮），保证 MuMu 模拟器纯点击可完整通关，不能只靠鼠标拖拽。

#### 铁律 8：单文件行数、命名、TS 严格模式与共享契约归属
- 新建 `.ts` / `.tsx` 业务文件**尽量控制在 ≤400 行**（超出时按职责拆分，如 `service` + `settlement` + `battle` 三个文件，组件拆 `Panel` + `ListItem` + `Modal`）；不要去把已有几千行的大文件再扩大几百行（例如把 63 Inspect、62 Draft、59 竞猜分别写成独立 `services/inspect-player.ts`、`services/wp15-draft-duel.ts`、`services/craft-bet.ts`，只在既有 `routes/wp13-guild-nation.ts`、`services/wp15-social.ts` 做必要的挂载或小函数调用）。
- 文件命名 kebab-case，React 组件 PascalCase。TS 严格模式（`strict` + `noUncheckedIndexedAccess`）：访问数组元素 `arr[i]` 类型是 `T | undefined`，必须先判空或使用 `arr[i]!`（仅在已用长度断言保证时）/ `.at()` + 守卫；**禁止滥用 `as any`**。
- 跨前后端共享的 Zod Schema、类型和纯函数公式一律放 `packages/shared/src/`，并在 `packages/shared/src/index.ts` 增加 `export ... from './schemas/wave7-xxx.schema.js';` / `export ... from './formulas/wave7-xxx.js';`（注意 ESM 导入后缀 `.js`，与现有 shared 文件一致）。
- 服务端 API 返回对象必须通过响应 Zod Schema `.parse(response)` 校验（或 TS `satisfies` + 测试解析）；路由请求体用 `parseInput(XxxRequestSchema, request.body)`（`apps/server/src/lib/errors.ts` 提供，自动抛 HTTP 400 `VALIDATION_ERROR` 并带 `details.issues`）。

#### 铁律 9：错误码白名单与统一响应包装
- 后端业务错误只能使用 `appError(code, message, details?)` 且 `code` 必须来自 `packages/shared` 的合法 `ApiErrorCode`（`DEFAULT_ERROR_STATUS` 映射表内的枚举键），常用合法键：
  - `VALIDATION_ERROR`（400 参数不合法）、`UNAUTHORIZED`（401 未登录）、`FORBIDDEN`（403 无权限/非本人）、`NOT_FOUND`（404 目标/战报不存在）；
  - `CONFLICT`（409 状态冲突/冷却中/已被他人选走/重复操作冲突）、`INSUFFICIENT_RESOURCES`（400 元宝/铜钱/积分不足）、`PREREQUISITE_NOT_MET`（400 等级不足或前置未解锁，业务守卫统一抛出的 HTTP 403 亦可按 `requireAuthAndUnlock` 原生行为）；
  - `EVENT_ALREADY_CLAIMED`（409 奖励已领取过）、`SHOP_ITEM_UNAVAILABLE`（400 商品不可购买）、`RATE_LIMITED`（429 频率过快）、`INTERNAL_ERROR`（500 配置损坏或服务端不变量违反）。
  **严禁编造 `CD_NOT_READY` / `SAVED_FULL` 这类不在枚举里的 code**（会导致 TS 编译失败），具体原因放在 `message` 和 `details.reason`（如 `details: { reason: 'SAVED_LIMIT', limit: 5 }`）里返回给前端展示。
- `requireAuthAndUnlock(ctx, feature)`（`apps/server/src/lib/gameplay-unlock.ts`）返回 `[requireAuth, requireGameplayUnlock]` 守卫数组，可直接作为路由 `preHandler`；需要按指定等级而非 feature 表解锁时（如木人机关 Lv.30、竞猜 Lv.41），见 §1.6 的精确守卫写法。

#### 铁律 10：Git/worktree 隔离、串行验证、本地文件不入库
- 严禁直接在 `E:\google\workspace\js\js-next` 主工作区开发！所有阶段 7 开发在 `E:\google\workspace\js\worktrees\` 下独立 worktree + 独立 `feat/phase-7*` 分支进行。
- Conventional Commits（如 `feat(phase7-cd): implement battle cooldown ledger and gold clear`），每个任务卡完成并自测通过后本地提交；**未经审计 PASS 不合并 `main`、不 push 远端**（合入 `main` 且确认后再推）。
- `raw_assets` 与 `js-origin` **只读严禁写入**。`js-next` 仓库内严禁残留 `_scratch_*` 临时文件、本地 `.db`/`.sqlite` 数据库文件、原版解包资源。美术母版 PNG、语音原始 WAV 一律放 git 外的 `E:\google\workspace\js\deliverables\phase7-src\` 下，仓库内只提交压缩后的运行时 `.webp` 和 `.mp3`。
- **同一 worktree 同一时刻只串行运行一个测试或 typecheck 进程**（禁止同时开两个终端跑 `pnpm test` / `tsc`），避免 SQLite 文件锁、CPU/内存争用导致假失败。

---

### 0.3 开发环境、命令与本地验收基线（已核对 package.json 真实脚本）

- **Node / 包管理器**：本机 Node `v22.23.2`，pnpm workspace（根目录存在 `pnpm-lock.yaml` 与 `pnpm-workspace.yaml`），根包名 `js-next`。各包真实 `name` 与 `scripts`（已逐一读取 `package.json` 核对）：
  - `@js/shared`：`typecheck: tsc -p tsconfig.json --noEmit`、`test: vitest run`
  - `@js/server`：`typecheck: tsc -p tsconfig.json --noEmit`、`test: vitest run --passWithNoTests`（Vitest 配置 `testTimeout=30000, hookTimeout=30000`）、`build: tsc -p tsconfig.build.json`
  - `@js/client`：`typecheck: tsc -p tsconfig.json --noEmit`、`test: vitest run --passWithNoTests`、`assets:validate-voice: node scripts/validate-voice-manifest.mjs`、`check:webview-css: node scripts/check-webview-css.mjs`
- **精确串行验证命令（PowerShell，在 worktree 根目录执行）**：
  ```powershell
  # 1) 安装依赖（worktree 首次创建后执行一次；冻结 lockfile，不更新 lock 文件）
  pnpm install --frozen-lockfile

  # 2) 类型检查（严格串行：一条跑完再跑下一条）
  pnpm --filter @js/shared exec tsc -p tsconfig.json --noEmit
  pnpm --filter @js/server exec tsc -p tsconfig.json --noEmit
  pnpm --filter @js/client exec tsc -p tsconfig.json --noEmit

  # 3) 跑单个/指定测试文件（Vitest 参数透传，限制 workers 避免过载；包内路径相对该包根目录）
  pnpm --filter @js/shared exec vitest run --maxWorkers=10 src/__tests__/<your-test>.test.ts
  pnpm --filter @js/server exec vitest run --maxWorkers=10 src/__tests__/<your-test>.test.ts
  pnpm --filter @js/client exec vitest run --maxWorkers=10 src/__tests__/<your-test>.test.tsx

  # 4) 包级全量测试（提交前必跑受影响包全量）
  pnpm --filter @js/shared exec vitest run --maxWorkers=10
  pnpm --filter @js/server exec vitest run --maxWorkers=10
  pnpm --filter @js/client exec vitest run --maxWorkers=10

  # 5) 前端额外门禁脚本（改任何前端 tsx/css 后必跑 CSS 门禁；78 涉及语音时必跑语音门禁）
  pnpm --filter @js/client run check:webview-css
  pnpm --filter @js/client run assets:validate-voice
  pnpm art:test
  ```
  > **注意**：`apps/server/package.json` 的 `test` 脚本已含 `vitest run --passWithNoTests`，若写 `pnpm --filter @js/server test -- src/__tests__/foo.test.ts` 会出现 `vitest run --passWithNoTests run ...` 参数重复风险，**统一使用上面的 `pnpm --filter @js/server exec vitest run --maxWorkers=10 ...` 形式**，干净无歧义。
  > 新增测试文件统一放在各包既有的 `src/__tests__/` 目录（先 `Glob` 确认 `packages/shared/src/__tests__` 是否存在，若 shared 现有测试放在 `src/*.test.ts` 旁或 `src/__tests__` 下，随现有目录惯例放置；下文测试路径以 `src/__tests__/` 书写，若 shared 惯例不同随仓库惯例调整文件名后缀 `.test.ts` 不变）。
- **PostgreSQL 16 与本地真机环境**（参见 `LOCAL_NOTES.md` 私有说明，严禁把其中账号密码硬编码进代码或提交到 git）：
  - 本机 PG16 Docker 容器：`js-next-p6-postgres-1`（端口 `127.0.0.1:55432`）。先检查容器在跑：`docker ps --filter "name=js-next-p6-postgres-1" --format "{{.Names}} {{.Status}}"`。
  - 本地一键联调脚本（启动 PG + `:3001` 后端 + MuMu adb reverse 并拉起自研 App）：`pwsh -File E:\google\workspace\js\start-dev-mumu.ps1`（在工作区根 `E:\google\workspace\js` 下，不在 git 仓库内）。
  - MuMu 12「测试」模拟器 adb 地址：`127.0.0.1:16448`；自研包名 `com.jiangshen.game`（**严禁安装、覆盖或触碰原版包 `com.gmarksoft.JiangShen`**）。
  - 真机验收使用统一本地调试账号（凭据见 `LOCAL_NOTES.md`，不得写入本文档代码或源码）；需要高等级测试玩法时（如 Lv.80 点将台卡 2、Lv.41 竞猜），优先用 `gmEnabled=true` 的开发环境 GM 升级接口/命令，并在验收记录中注明「验收账号等级准备方式」，随后完整测试正常 UI 点击流程。
- **原版数据复现查证**：如果需要复核附录 A 的种子真值来源，可用 Python 按 `db_templates1/2/3.cs` 顶层 tag、`db_*.cs` 的 `ProtoMember` tag + `DataFormat`（ZigZag 反变换 `(raw >> 1) ^ -(raw & 1)`，`TwosComplement` 按原值，`float` 为 wire type 5 `struct.unpack('<f')`）直接解码 `js-origin/extracted/text_assets/files__db_template{1,2,3}.bytes`。**不得使用 `extracted/tables/device/*.json` 里的 `int` 字段直接拷贝**（原因见铁律 1）。

---

### 0.4 与 Wave 6C 的并行隔离、启动顺序与冲突消解协议

编写本文档时，6C 正在独立 worktree `E:\google\workspace\js\worktrees\wave-6c`（`feat/wave-6c-guild-city`）修复审计 BLOCKED 项（涉及建筑怪物协助、公会 BOSS/神树、贵族任务等）。

1. **基线获取规则**：
   - 每个波次开工前，先在主仓库执行 `git fetch --prune`（若有远端）或查看本地 `git log main --oneline -5`，确认最新本地 `main` HEAD。
   - 若 6C 已合并入 `main`：直接从最新 `main` 切本波次分支与 worktree。
   - 若 6C 仍未合并入 `main`：除 `T7-A1` 中标记为「收口时接线的冷却 id=4/5 业务接缝」外，本文档**所有波次均不依赖 6C 的任何代码或表**，可基于当前最新 `main` 立即切分支开工（禁止直接基于 `feat/wave-6c-guild-city` 分支开发，以免被迫继承其未审计通过的代码）。
2. **文件重叠面与合并规则**：阶段 7 各波次之间、阶段 7 与 6C 之间可能共同修改的公共文件只有以下 8 个（其余业务文件均为各任务卡独立新建，零冲突）：
   - `apps/server/src/routes/index.ts`（注册路由）
   - `apps/server/src/db/backup-repository.ts`（备份表枚举与排除列表）
   - `packages/shared/src/index.ts`（导出 shared 模块）
   - `apps/client/src/ui/hud/HudRoot.tsx`（挂载各波次独立浮层宿主）
   - `apps/client/src/ui/hud/GameplayMenuDock.tsx`（玩法抽屉增加入口项）或 `gameplay-menu-data.ts`
   - `apps/client/src/ui/panels/wp13/Wp13CrossServerSection.tsx`（仅 `T7-D2`、`T7-D3` 同一分支内修改，外部波次禁碰）
   - `apps/client/src/ui/panels/wp15/PresetTab.tsx`、`ReportsTab.tsx`（仅对应波次 `T7-D1`、`T7-C1` 各自负责）
   - `apps/client/src/main.tsx`（仅 `T7-C1` 公开回放路由入口或 `T7-ED01` Live2D 运行时副作用 import 可能碰；两者改动行位置不同）
   - **合并纪律**：以上公共文件均采用「**只追加、不重排、不删他人行**」原则修改（新 import 加在 import 区末尾，新 `register` 加在注册区末尾，新 JSX 宿主组件加在末尾相邻独立行）。合并到集成分支时若产生文本冲突，一律**保留双方新增行的并集**，然后重新跑 `typecheck` 和受影响测试验证。
3. **6C 合入后必须补做的两处接缝**（已在 §十 `T7-CLOSE` 中列为强制步骤）：
   - 冷却 `cooldownId=4`（`monster_help` 协助降妖）：原版挂钩在 `BuildingMonsterUI.cs:179` / `BuildingMonsterScript.cs:168`（建筑怪物协助），属 6C 代码域。若 6C 尚未合入 `main`，`T7-A1` 只交付冷却 4 的账本、状态查询、不可元宝清除逻辑与封装好的钩子函数（含单测直接调用钩子验证），并在 `T7-CLOSE` 时（此时 6C 必已合入或明确未上线）将钩子接入 6C 的协助 service 函数；若届时 `main` 确认无建筑怪物协助玩法上线，则在审计报告中显式说明冷却 4 元数据已生效但业务触发源玩法未上线。
   - 不要修改 6C 正在改的建筑/公会/贵族任务逻辑文件来塞冷却代码（避免在 worktree 阶段造成大面积冲突）。

---

### 0.5 旧测试保护清单与计划内契约变更审批表（极重要，改文件前逐项对照）

仓库中已有不少旧测试通过 `readFileSync` 读取源码做字符串断言，或直接断言 JSON 初始形态。**虽然我们新写的测试严禁使用源码字符串断言，但修改被旧测试扫描的文件时，必须保留这些旧断言依赖的字符串/结构，或者在下表明确授权的位置按「契约变更程序」合法更新。** 除下表列出的「计划内契约变更」外，**严禁为了让自己代码通过而修改任何其他旧测试断言**！

#### A 类：必须原样保留、禁止碰坏的旧断言（修改对应文件时自查）

| 被修改文件 | 旧测试文件与精确行号 | 旧测试断言原文 / 依赖字符串 | 保护执行方法 |
| --- | --- | --- | --- |
| `apps/client/src/ui/panels/GrowthPanel.tsx` | `apps/client/src/__tests__/feature-gate-ui.test.tsx:45`；`wp8-progression-ui.test.tsx:16,18,19` | `expect(growthSource).toContain('<Wp8ProgressionPanel />')`；`expect(growth).toContain('兵书·升阶·星盘')`；`expect(growthSource).not.toContain("apiRequest('/p7/progression'")` | **`GrowthPanel.tsx` 一个字都不要改！** 点将台跳转 WP8 指定视图通过 `openModal({ type: 'growth', initialTab: 'progression' })` + §1.7 一次性外部页签导航桥实现（导航桥逻辑写在 `Wp8ProgressionPanel.tsx` 内部），不在 `GrowthPanel` 上加 prop、不包新标签。 |
| `apps/client/src/ui/panels/p7/Wp8ProgressionPanel.tsx` | `wp8-progression-ui.test.tsx:21,22,35,36,63-66,80,83`；`wave6a-wp8-ui.test.tsx:350,376,379-381` | 无参 `createElement(Wp8ProgressionPanel)` 渲染 HTML 含 `data-testid="wp8-progression-panel"`；源码含 `key: '${tab}'`、`data-testid={\`wp8-tab-`、`state.generalStar.pool.map`、`state.shengjie.cards.slice(`、`state.bookCopy.queue.map`、`upgradePage?.rows`；不含 `transition-all`、`P5Card`、`P5Shell`、`<table` | 保留 `export function Wp8ProgressionPanel()` 无必填 props 签名、L124 `useState<Wp8View>('general-star')` 默认初值不改、保留 `VIEWS` 的 `key: '...'` 写法和上述 `state.xxx.map` JSX 代码原文；只在组件内增加一个读取一次性导航桥并 `setView(...)` 的 `useEffect`（SSR `renderToStaticMarkup` 不执行 `useEffect`，SSR 输出完全不变！）。 |
| `apps/client/src/ui/panels/wp15/Wp15ParityPanel.tsx` | `wp15-social-ui.test.tsx:28-40,48-50,130` | SSR HTML 含 `data-testid="wp15-social-panel"`、`多元社交`；6 个 tab 渲染文本（`preset` 含 `81 预设池`、`快速匹配报名`、`邀请码加入`、`双方选将`、`骰子定先手`、`阵位`；`reports` 含 `战报收藏`、`公开分享`、`脱敏 URL`、`过期或版本不兼容`）；源码含 `Wp15ParityPanel`（在 ModalHost 断言）、`case 'wp15-social'`、`initialTab={entry.initialTab}`（在 ModalHost.tsx） | `Wp15ParityPanel` 外层 6 个 tab（`duel/preset/statues/power/reports/settings`）的数量、key、label 全部不动；`ModalHost.tsx` 的 `case 'wp15-social'` 与 `initialTab={entry.initialTab}` 不改；62 的新模式做在 `PresetTab.tsx` 内部二级按钮，默认视图仍渲染原经典模式全部文本；70 的改造在 `ReportsTab.tsx` 内部追加区块，保留原标题与说明文案。 |
| `apps/client/src/ui/panels/wp15/PresetTab.tsx` | `wp15-social-ui.test.tsx:21,133,142-146` | SSR 默认渲染 `initialTab="preset"` 含上述 6 个短语；源码不含 `color-mix(`、`:has(`、`dvh/svh`、`transition-all`、`text-[9px/10px]` | `PresetTab` 顶部新增二级切换按钮时，**默认 state 设为经典模式 `'classic'`**，首屏 SSR 渲染完整原有 JSX（原 6 个短语所在结构原样保留，不折叠进非默认分支）；Draft 区作为点击二级按钮后渲染的条件分支 `<DraftDuelSection />` 单独放新文件。 |
| `apps/client/src/ui/panels/wp15/ReportsTab.tsx` | `wp15-social-ui.test.tsx:24,136,142-146,151-153` | 源码含 `BattleReportView`、`sanitized`；SSR HTML 含 `战报收藏`、`公开分享`、`脱敏 URL`、`过期或版本不兼容`；无禁用 CSS/字号 | 原页面顶部标题、说明段落和原有 4 个 scope 筛选按钮（`all/mine/favorites/public`）全部保留原样；新增的「最近战报 / 我的收藏」原版双页签管理区作为上方或下方独立 `<section data-testid="report-mgr-section">` 追加，不删除 `BattleReportView` 与 `sanitized` 相关调用。 |
| `apps/server/src/__tests__/wp15-social.test.ts`（被运行的旧测试） | L518–715（preset-duels 流程）、L916–997（reports 流程） | `/preset-duels`、`/register`、`/select`、`/formation`、`/cancel` 原有流程断言；对同一 `reportId` 重复 `favorite: true` 断言 `favAgain.favorite === true`（L931–935）；B 玩家收藏他人公开战报断言 `bFav.favorite === true`（L965）；分享返回 `viewPath` 含 `/api/v1/reports/${reportId}/view?token=`（L950） | 1) 62 新 Draft 走 `/preset-duels/draft/*` 新路由，**不改原 5 个经典接口行为**；2) 70 加收藏 5 条上限时，**必须先短路判断「该玩家当前已收藏该 reportId」并直接返回成功（幂等），仅对「新收藏且当前已收藏数 ≥ 5」抛错**（精确代码见 `T7-C1`）；3) 不改变 `viewPath` 原 API 路径格式（新增 `webUrl` 字段放前端回放页 URL，`viewPath` 原字段保留不动！）；4) 不改 `shareReport` 默认 TTL 等旧断言相关行为（72h 过期采用 `recent` 视图过滤与文案提示，不改变旧 `view` 接口契约）。 |
| `apps/server/src/__tests__/wave-6-foundation.test.ts` | L121–145 | 两份 `_journal.json` 的 `when` 严格递增、`cur.idx === prev.idx + 1`、**尾部 `slice(-3)` 必须恰为 Wave 6 的三个 tag** | 严格按铁律 3：**不动任何 `drizzle` / `drizzle-pg` 目录与 `_journal.json` 文件**，所有新表走 `ensureWave7*Schema` 幂等建表。 |
| `apps/server/src/__tests__/backup-coverage.test.ts` | L37–62, L99 起 | 旧 24 个键齐全；指定 WP7~P97 表进度导出→覆盖恢复闭环；非法表/字段/跨玩家行被拒；公共排除表不在备份里 | 新表若纳入备份（§1.2 中 `backup: true` 的表）其字段在导出/导入校验白名单中需同步（先读 `services/backup*.ts` 或 `backup-repository.ts` 中 `PlayerBackupSchema` / 字段校验的实现位置，确保新增表 key 能被导入校验识别；若导入逻辑直接遍历 `listBackupTables()` 则自动兼容），且新增表的外键不能引用会被 `DELETE` 后重建顺序颠倒的表（遵循现有拓扑排序）。执行前先跑一次 `backup-coverage.test.ts` 确认基线绿，接入后再跑必须全绿。 |
| `apps/server/drizzle/meta/_journal.json`、`apps/server/drizzle-pg/meta/_journal.json`、`wp13-guild-nation.json`（`cooldowns`/`teamfight_points` 等行） | `wave-6-foundation.test.ts`、WP13 catalog 相关测试 | 上述已说明 | 保持原样不修改。 |

#### B 类：本文档正式批准的计划内契约变更（仅限以下 5 处，允许修改旧断言，且必须写明「原断言出处 → 新权威出处」）

| 变更编号 | 旧测试位置与原断言 | 新权威依据 | 修改后断言要求（具体代码在各任务卡给出） |
| --- | --- | --- | --- |
| `CC-01`（06 洛书阵核） | `apps/server/src/__tests__/wp4-formations.test.ts` 中断言 `luoshuLevel === 0`、`luoshu.reserved === true` 的用例；`packages/shared/src/schemas/formations.schema.ts` L162–176 附近 `luoshu: { ..., reserved: true, ... }`（具体行号以开工时实读为准） | `docs/REMAINING-PARITY-AND-BACKLOG.md` L86 `06 洛书（阵核拼图）` + `ROADMAP.md` L60 要求阶段 7 实装阵核；`PHASE-7-PREP-06-LUOSHU.md` §三.5 已明确「把 `luoshu.reserved` 从 `true` 改为实际状态，并更新 `wp4-formations.test.ts` 的预留断言」。 | 按 `T7-B1` 指定的精确字段语义把 `reserved` 改为动态值（未开启/未放置时 `reserved: false` 或表示「已实装」的布尔语义 —— 注意 `reserved` 字面意思是「预留中」，实装后应恒为 `false` 并新增 `enabled: true`/`level` 等字段，同步把 Schema `z.literal(true)` 放宽为 `z.boolean()` 以向后兼容解析旧响应）。在测试改动处上方写注释：`// 契约变更 CC-01：原断言 wp4-formations.test.ts luoshu.reserved===true（预留期）→ 新权威 BACKLOG L86 阶段7实装阵核（reserved=false）`。 |
| `CC-02`（78 VO 生产注册表非空） | `apps/client/src/__tests__/voice-channel.test.ts` L148–157：`it('生产注册表保持显式空表，原版无语音资产时不猜测绑定', ...)` 断言 `expect(VOICE_CUE_CATALOG).toEqual({ schemaVersion: 1, cues: [], bindings: [] })` 等；L193–200：断言 `validate-voice-manifest.mjs` 输出 `toContain('0 cues, 0 bindings')` | `docs/REMAINING-PARITY-AND-BACKLOG.md` L48「需外部录制后按清单绑定」与 `docs/ROADMAP.md` L59 阶段 7 要求外部录制核心武将 VO 接入 `voice-cues.json`。 | 按 `T7-E78` 给出的替换代码块更新为：断言生产 `VOICE_CUE_CATALOG` 的 `cues.length` 等于本文档规定的 N 条、`bindings.length` 等于 M 条，校验脚本输出包含 `` `${N} cues, ${M} bindings` ``，并保留「未登记 `skillId` 或他人 heroId 不命中」的安全断言。改动处注释标注：`// 契约变更 CC-02：原断言 voice-channel.test.ts 空注册表/0 cues（未录制期）→ 新权威 BACKLOG L48 / ROADMAP L59 外部录制 VO 入包`。 |
| `CC-03`（59 助威展示文案纠偏，仅当旧测试断言了错误文案时） | 若 `apps/client/src/__tests__` 中存在断言 `加成 +` 或 `bonusRate` 百分比文案的 WP13 争霸助威测试（开工时用 Grep 搜索 `加成 \+|bonusRate` 于 `__tests__` 目录核实是否存在） | 原版 `texts 20738`「支持成功。如果您支持的选手获胜，您将获得支持奖励。」与 `texts 20740`「{0}万钱币」（`CraftSupportUI.cs:100`），证明 `money_bonus` 是获胜后发放的铜钱奖励，不是属性加成百分比。 | 若无旧测试断言该文案，直接改 UI 文本即可；若有，在注释写明 `// 契约变更 CC-03：原断言 WP13 早期误读 bonusRate 为加成百分比 → 原版 texts 20738/20740 助威获胜奖励文案`，改为断言「铜钱」与「金钻」奖励文本。**API 响应里的 `bonusRate` 字段保留不删**，仅 UI 不再将其显示为加成百分比，以兼容响应 Schema 旧断言。 |
| `CC-04`（冷却接入导致旧测试固定时钟连战被拒时的时钟推进） | 仅当 `T7-A1` 接入冷却钩子后，某个旧测试在 `now: () => FIXED_NOW` 固定时钟下连续多次失败战斗并在冷却时长内继续挑战而失败时 | 原版 `battle_cds` / `cooldowns` 战斗失败冷却规则（`cooldown.time > TimeUtil.Now` 时不可挑战，`CampaignTroopUI.cs:99`、`ArenaUI.cs:892`）。 | **绝不放宽服务端冷却规则、绝不在代码里写 `if (isTest) 跳过冷却`**。只在该旧测试中把固定时钟改为可变 `let nowMs = ...; now: () => nowMs` 并在两次触发冷却的战斗之间显式执行 `nowMs += (冷却秒数 + 1) * 1000`（模拟真实时间流逝等冷却结束），或调用游戏内真实清 CD 接口（有元宝时）清除冷却。在测试上方注释写明 `// 契约变更 CC-04：原测试固定时钟瞬时连战 → 新增原版战斗冷却时间流逝语义（推进时钟模拟冷却结束）`。修改后该测试的原有胜负与奖励断言必须保持不变并全部通过。 |
| `CC-05`（58 天梯密店货币闭环：神赐 `ladder_gift` 产出） | 若 `apps/server/src/__tests__/`（含 `wp13-guild-nation.e2e.test.ts` L505/516/561 等位置）存在对 `playLadderMatch` 返回的 `rewards` / `matchRewards` 做精确 `toEqual` 且预期数组只包含铜钱等旧奖励项的断言 | 原版 `ladder_gift`（「神赐」货币）作为天梯商店 `shop_type=2` 结算货币的经济闭环规则（见 `T7-D2` §8：胜利额外发放 `ladder_gift` 50、失败额外发放 15），当原测试精确 `toEqual` 因新增神赐奖励失败时：仅在预期奖励数组中同步补上 `{ type: 'CURRENCY', currencyId: 'ladder_gift', ... amount: 50（胜）/15（败） }`（具体 `Reward` 结构字段以 `@js/shared` `Reward` 类型为准），**必须保留原铜钱等旧奖励断言不删除**，并在该断言上方加一行注释 `// CC-05 契约变更：阶段7 T7-D2 新增天梯神赐 ladder_gift 产出（胜50/败15）`；若原测试是用 `objectContaining` 或按奖励类型查找断言且已通过，则一行都不用改 |

---

---

## §一 统一底座契约与共享代码（各波次强制共用，禁止各自另造一套）

> **落地方式说明**：§一 中的代码是阶段 7 各波次共享的底座契约。
> - **`T7-00-01`（底座卡，先做，约 1~2 小时即可完成）**负责把「与具体业务无关的通用基础设施文件」一次性建好并合入 `main`（或在最先开工的第一个波次分支中一并提交，其他波次 `rebase` / merge 该分支或自行按同一代码落盘同名文件，合并时取并集）：这些文件包括：
>   - `apps/server/src/db/wave7-ddl.ts`（幂等 DDL 执行器）
>   - `apps/server/src/db/wave7-drizzle.schema.ts`（**文件头与 `getWave7Tables`/`getWave7BackupTables` 聚合框架** + 各波次导出的表对象合并；若各波次并行开发，为彻底避免同时改一个文件的冲突，**规定每张表定义在自己模块的 `wave7-<域>.schema.ts` 中，并导出 `WAVE7_<域>_SQLITE_TABLES` / `WAVE7_<域>_PG_TABLES` / `WAVE7_<域>_BACKUP_KEYS` 常量**，由最后合并的 `T7-CLOSE` 在 `wave7-drizzle.schema.ts` 汇总，或在每个模块的 service 中直接 import 自己模块的 Drizzle 表对象读写、`T7-CLOSE` 再把备份白名单汇总进 `getWave7BackupTables`——**本任务单采用后一种「表对象就近定义在各模块 schema 文件、最后汇总备份白名单」方案，彻底消除并行改 `wave7-drizzle.schema.ts` 的冲突**！）
>   - `apps/server/src/services/wave7-rewards.ts`（奖励/扣费/幂等工具）
>   - `apps/server/src/services/wave7-seeds.ts`（种子快照读取器）
>   - `packages/shared/src/formulas/wave7-common.ts`（富文本清洗、05:00 业务日、时间格式化）
>   - `packages/shared/src/index.ts` 增加一行导出 `export * from './formulas/wave7-common.js';`
>   - 前端通用弹窗外壳 `apps/client/src/ui/wave7/Wave7Dialog.tsx` 与 WP8 页签导航桥 `apps/client/src/stores/wp8-view-nav-store.ts`（外加 `Wp8ProgressionPanel.tsx` 的 6 行 `useEffect` 挂载改动）
> - **若某波次在 `T7-00-01` 尚未合入 `main` 时并行开工**：直接从本分支按 §1 原文创建上述同名文件（内容逐字相同，git 合并时内容一致不会冲突），切勿改动其接口签名。

---

### 1.1 幂等 DDL 执行器 `apps/server/src/db/wave7-ddl.ts`

- **文件性质**：新建。
- **铁律依据**：`handle.client.execute(ddl)` 执行单条 DDL（与 `wp13-craft-runtime.schema.ts:56-63` 已验证写法一致）；每个逻辑模块传自己的 `moduleKey` 和 `buildStatements(dialect)` 函数，内部用嵌套 `WeakMap` 缓存，失败自动清除缓存允许下次重试。
- **DDL 编写硬规则**（保证 SQLite 与 PG 16 都能直接执行成功）：
  1. 表名、索引名、约束名、列名一律**小写蛇形裸标识符**（不加双引号/反引号，长度 ≤ 60 字符避免 PG 截断索引名冲突）。
  2. 所有整数列（包括时间戳 ms、数量、状态、布尔 0/1）统一使用占位 `${big}`（PG 下展开为 `BIGINT`、SQLite 下展开为 `INTEGER`）。**布尔语义统一在代码里用 `1`/`0` 整数表示**，Drizzle 列也统一用 `integer`（SQLite）/`bigint(..., { mode: 'number' })`（PG），**不要用 PG `boolean` 配 SQLite `integer` 混写**，杜绝 PG 返回 `true/false` 而 SQLite 返回 `1/0` 的方言分裂。
  3. 小数/比率列统一使用 `${real}`（PG 下 `DOUBLE PRECISION`、SQLite 下 `REAL`）。
  4. 字符串列用 `'TEXT'`，JSON 字符串列用 `'TEXT'` 且默认值 `'{}'` 或 `'[]'`（写单引号时 SQL 字符串里用 `''` 转义或直接 `DEFAULT '{}'` 即可，单引号字符串内 `{`/`}` 无需转义）。
  5. 自增主键：需要自增整数主键时，SQLite 用 `INTEGER PRIMARY KEY AUTOINCREMENT` 会与非 INTEGER 冲突——**统一避免自增主键**，主键优先用业务复合键（如 `player_id + season_key`）或代码生成字符串 `randomUUID()`（`import { randomUUID } from 'node:crypto'`）作为 `TEXT PRIMARY KEY`，彻底消除双方言主键差异。
  6. 外键**不写 `REFERENCES players(id) ON DELETE CASCADE`**：新表若写外键引用 `players` 会让备份恢复的拓扑排序复杂化，且跨服/成员 ID 列本就可能指向非本地行。新表全部**只用逻辑关联列（普通 TEXT/BIGINT 列 + 普通索引），不声明外键约束**，由 service 层负责校验存在性。

**完整代码**（复制保存为 `apps/server/src/db/wave7-ddl.ts`）：

```ts
import type { DatabaseHandle } from './client.js';

export interface Wave7DdlDialectTypes {
  readonly big: string;
  readonly real: string;
}

const cacheByHandle = new WeakMap<DatabaseHandle, Map<string, Promise<void>>>();

/**
 * 幂等建表执行器：同一 handle + moduleKey 只执行一次全部 DDL；
 * 任意一条 DDL 失败时从缓存移除 Promise 并向上抛错，下次调用可重试。
 * 禁止往 drizzle/meta/_journal.json 追加条目（wave-6-foundation.test.ts:130-133 断言尾部 3 条为 Wave 6）。
 */
export async function ensureWave7ModuleSchema(
  handle: DatabaseHandle,
  moduleKey: string,
  buildStatements: (types: Wave7DdlDialectTypes, dialect: DatabaseHandle['dialect']) => readonly string[],
): Promise<void> {
  let moduleMap = cacheByHandle.get(handle);
  if (!moduleMap) {
    moduleMap = new Map<string, Promise<void>>();
    cacheByHandle.set(handle, moduleMap);
  }
  const cached = moduleMap.get(moduleKey);
  if (cached) return cached;

  const types: Wave7DdlDialectTypes =
    handle.dialect === 'postgres'
      ? { big: 'BIGINT', real: 'DOUBLE PRECISION' }
      : { big: 'INTEGER', real: 'REAL' };

  const run = (async () => {
    const statements = buildStatements(types, handle.dialect);
    for (const ddl of statements) {
      await handle.client.execute(ddl);
    }
  })().catch((error: unknown) => {
    moduleMap!.delete(moduleKey);
    throw error;
  });

  moduleMap.set(moduleKey, run);
  return run;
}

/** 仅供单测在重建内存表结构或异常恢复场景显式清理缓存（正常业务禁止调用）。 */
export function resetWave7DdlCacheForTests(handle: DatabaseHandle, moduleKey?: string): void {
  const moduleMap = cacheByHandle.get(handle);
  if (!moduleMap) return;
  if (moduleKey) moduleMap.delete(moduleKey);
  else cacheByHandle.delete(handle);
}
```

> **使用范例**（以某个模块 `wave7-foo.schema.ts` 为例）：
> ```ts
> import type { DatabaseHandle } from './client.js';
> import { ensureWave7ModuleSchema, type Wave7DdlDialectTypes } from './wave7-ddl.js';
>
> function fooStatements({ big }: Wave7DdlDialectTypes): string[] {
>   return [
>     `CREATE TABLE IF NOT EXISTS wave7_foo_states (
>       player_id TEXT NOT NULL,
>       state_key TEXT NOT NULL DEFAULT 'main',
>       level ${big} NOT NULL DEFAULT 1,
>       payload_json TEXT NOT NULL DEFAULT '{}',
>       updated_at ${big} NOT NULL,
>       PRIMARY KEY (player_id, state_key)
>     )`,
>     `CREATE INDEX IF NOT EXISTS idx_wave7_foo_player ON wave7_foo_states (player_id)`,
>   ];
> }
>
> export function ensureWave7FooSchema(handle: DatabaseHandle): Promise<void> {
>   return ensureWave7ModuleSchema(handle, 'wave7-foo', ({ big }) => fooStatements({ big, real: handle.dialect === 'postgres' ? 'DOUBLE PRECISION' : 'REAL' }));
> }
> ```
> 在 service 写入口第一行执行 `await ensureWave7FooSchema(handleOrCtxDb)`（若 service 只拿到 `repos` 而拿不到 `handle`，请在 service 参数中显式传入 `dbHandle: DatabaseHandle`（调用方传 `ctx.db`）或在路由 handler 调用 service 前执行 `await ensureWave7FooSchema(ctx.db)` —— **统一规定：所有 ensure 调用放在路由 handler 调用 service 之前，执行 `await ensureWave7...Schema(ctx.db)`；service 内部纯函数/内部钩子若也可能被其他 service 调用，则在 service 顶部额外接受可选 `dbHandle` 或同样确保已 ensure**。本文档各任务卡采用「路由 handler 首行 `await ensureWave7XxxSchema(ctx.db)` + service 内部要求 `repos` 基于 `ctx.db.withTransaction(tx => ...)`」的标准模式）。

---

### 1.2 双方言 Drizzle 表对象定义规范与存档备份接入

为保证类型安全、利用 Drizzle 查询构造器（自动消除 SQLite `?` 与 PG `$1` 占位符差异、自动处理列名 camelCase↔snake_case 映射），**每张阶段 7 新表都在自己模块的 `apps/server/src/db/wave7-<模块>.schema.ts` 文件中同时定义 SQLite 与 PG 两个 Drizzle 表对象**，并导出 `getWave7<Xxx>Tables(dialect = getActiveSchemaDialect())` 供模块 service 读写（仿照 `wp10-equipment-tech.schema.ts:475-478` 的 `getWp10Tables` 写法）。

**标准模板（所有列类型严格按此映射）**：

```ts
import { bigint, index, integer, pgTable, sqliteTable, text, uniqueIndex } from 'drizzle-orm';
// 注意：pgTable 系列必须从 drizzle-orm/pg-core 导入，sqliteTable 系列从 drizzle-orm/sqlite-core 导入！正确 import 如下：
```

**正确的 import 写法与模板示例**（以冷却账本表 `wave7_player_cooldowns` 为例，实际 `T7-A1` 直接采用此表）：

```ts
import { sql } from 'drizzle-orm';
import {
  integer as sqliteInteger,
  sqliteTable,
  text as sqliteText,
  index as sqliteIndex,
  uniqueIndex as sqliteUniqueIndex,
} from 'drizzle-orm/sqlite-core';
import {
  bigint as pgBigint,
  pgTable,
  text as pgText,
  index as pgIndex,
  uniqueIndex as pgUniqueIndex,
} from 'drizzle-orm/pg-core';
import { getActiveSchemaDialect } from './schema.js';

// 与 schema.pg.ts:16 一致：bigint(mode:'number') 保证 node-postgres 的 int8 读出纯 number 而非 string
const pgInt = (name: string) => pgBigint(name, { mode: 'number' });

const wave7PlayerCooldownsSqlite = sqliteTable(
  'wave7_player_cooldowns',
  {
    playerId: sqliteText('player_id').notNull(),
    scope: sqliteText('scope').notNull().default('ACCOUNT'),
    cooldownId: sqliteInteger('cooldown_id').notNull(),
    subKey: sqliteText('sub_key').notNull().default(''),
    failCount: sqliteInteger('fail_count').notNull().default(0),
    untilMs: sqliteInteger('until_ms').notNull().default(0),
    dayKey: sqliteText('day_key').notNull().default(''),
    updatedAt: sqliteInteger('updated_at').notNull(),
  },
  (t) => [
    sqliteUniqueIndex('uq_wave7_cd_player_scope_key').on(t.playerId, t.scope, t.cooldownId, t.subKey),
    sqliteIndex('idx_wave7_cd_until').on(t.untilMs),
  ],
);

const wave7PlayerCooldownsPg = pgTable(
  'wave7_player_cooldowns',
  {
    playerId: pgText('player_id').notNull(),
    scope: pgText('scope').notNull().default('ACCOUNT'),
    cooldownId: pgInt('cooldown_id').notNull().default(0),
    subKey: pgText('sub_key').notNull().default(''),
    failCount: pgInt('fail_count').notNull().default(0),
    untilMs: pgInt('until_ms').notNull().default(0),
    dayKey: pgText('day_key').notNull().default(''),
    updatedAt: pgInt('updated_at').notNull().default(0),
  },
  (t) => [
    pgUniqueIndex('uq_wave7_cd_player_scope_key').on(t.playerId, t.scope, t.cooldownId, t.subKey),
    pgIndex('idx_wave7_cd_until').on(t.untilMs),
  ],
);

export type Wave7PlayerCooldownRow = typeof wave7PlayerCooldownsSqlite.$inferSelect;

export function getWave7CooldownTables(dialect: ReturnType<typeof getActiveSchemaDialect> = getActiveSchemaDialect()) {
  const sqliteTables = { wave7PlayerCooldowns: wave7PlayerCooldownsSqlite };
  const pgTables = { wave7PlayerCooldowns: wave7PlayerCooldownsPg };
  return (dialect === 'postgres' ? pgTables : sqliteTables) as unknown as typeof sqliteTables;
}
```

> **重要注意事项**：
> 1. `Wave7PlayerCooldownRow` 等行类型一律用 `typeof xxxSqlite.$inferSelect` 推导，插入用 `typeof xxxSqlite.$inferInsert`。由于 PG 版也用了 `pgInt = bigint(..., { mode: 'number' })`，双方言 Row 的 TS 类型都是 `number` 完全一致。
> 2. 写 PG 表定义时，**每个 `.notNull()` 的数值列都补上 `.default(0)`（或明确默认值）**，这样 PG 类型推导与 SQLite 插入对象完全兼容，不会出现 `number | undefined` 赋值报错。
> 3. 查询操作统一用 `repos` 内部的事务句柄（即在 service 函数中通过 `repos` 暴露的执行器执行，或把 `DbExecutor` 作为参数传入 service：`db` 句柄通过 `createRepositories(tx)` 同一份 `tx` 保证在同一事务内！）。为了让外部自建 Drizzle 表对象（不在 `repositories.ts` 里）也能在**当前事务**中执行，**统一做法**：service 函数签名接收 `exec: DbExecutor`（或 `tx: DbExecutor`），路由层这样调用：
>    ```ts
>    await ensureWave7CooldownSchema(ctx.db);
>    return ctx.db.withTransaction(async (tx) => {
>      const repos = createRepositories(tx);
>      return clearCooldownService(tx, repos, ctx.tables, auth.playerId, input, ctx.now());
>    });
>    ```
>    其中 `DbExecutor` 类型**固定从 `'../db/client.js'` 导入**（已核实定义在 `apps/server/src/db/client.ts:46`：`export type DbExecutor = Database | DbTransaction`，两种都是 Drizzle 查询/事务执行器，直接支持 `.select()/.from()`、`.insert()`、`.update()`、`.delete()` 链）；`tx` 本身就是 Drizzle 的数据库/事务执行器，可直接 `tx.select().from(table).where(...)`、`tx.insert(table).values(...)`、`tx.update(table).set(...).where(...)`、`tx.delete(table).where(...)`（WP13 `services/wp13-guild-nation.ts` 中 `tx.select(...).from(...)` 就是这样写的，例如 `assistFriend` `wp14b-social-events.ts:1211` `await tx.select({...}).from(p9Wp14bFriendDailyActions).where(...)` 为证！）。
>    对 PG 需要行锁 `SELECT ... FOR UPDATE` 时：`const q = tx.select().from(table).where(...); const rows = await (handle.dialect === 'postgres' ? q.for('update') : q);`（把 `dbDialect: 'sqlite' | 'postgres'` 作为参数传给 service，或只在核心单行锁走 `repos.players.findByIdForUpdate` 锁玩家行实现串行化——**最简又最稳的办法：凡涉及玩家个人资产/状态变更的 service，进事务后第一件事永远先 `await repos.players.findByIdForUpdate(playerId)` 锁玩家主表行！** 在 PG 下同一玩家的所有并发操作都会被玩家行串行化，对自建表就天然不需要再 `.for('update')`；SQLite 本身 `withTransaction` 串行执行。对于**多人竞争的公共状态**（如 62 双人 Draft 对局行、59 轮次结算行），则使用带 `WHERE status = ? AND version = ?` 的条件 `UPDATE` 并检查受影响行数（`rowCount`/`changes`）保证原子 CAS，彻底杜绝竞态！）。

#### 存档备份汇总函数与 `backup-repository.ts` 修改规范

- **只在最后 `T7-CLOSE` 收口阶段**（或每波次向 `backup-repository.ts` 各自追加独立行）接入备份。**推荐后者（各波次自包含，合并冲突只有相邻行）**：
  - 若某张表属于「个人养成可回滚表」（§一 总表标记 `backup: true`），在它所在模块的 `wave7-<模块>.schema.ts` 中额外导出 `getWave7<模块>BackupTables()`（返回 `{ wave7XxxTable: getWave7<Xxx>Tables().xxx }` 的键值对对象，key 使用 PascalCase 导出名字符串，如 `'wave7PlayerFormationCoreStates'`，避免与现有表 key 重复）。
  - 在 `apps/server/src/db/backup-repository.ts` 顶部 import 该函数，并在 `listBackupTables()` 内 `for (const [key, value] of Object.entries(getOnboardingTables())) consider(key, value);`（L220）**后面紧接着**追加一行：
    `for (const [key, value] of Object.entries(getWave7XxxBackupTables())) consider(key, value);`
  - 若某张表属于「领奖防重账本 / 竞技榜 / 跨玩家会话 / 公共状态」（§一 总表标记 `backup: false` 且含 `playerId` 列）：在 `backup-repository.ts` 的 `BACKUP_TABLE_EXCLUSIONS`（L70–96）字典末尾追加一行 `'表名': '排除理由说明（如：阶段7领奖防重凭证，回滚会抹除已领记录导致重复领奖）',`；对于不含 `playerId` 属性列的表（使用 `memberId`/`ownerId`/`hostId` 命名），`consider` L200 `if (!columns.playerId) return;` 会自动跳过，可不写进排除表，但建议仍写进 `BACKUP_TABLE_EXCLUSIONS` 作为显式文档说明（无害且清晰）。
  - **验证**：每次修改 `backup-repository.ts` 后必须跑：
    `pnpm --filter @js/server exec vitest run --maxWorkers=10 src/__tests__/backup-coverage.test.ts`
    并**额外为新纳入 `backup: true` 的表写一条备份回归断言**（在 `wave-7-foundation.test.ts` 中：玩家产生该表状态 → `POST` 导出备份 → 修改状态 → 导入备份 → 断言恢复为该玩家自己的数据；再断言 `backup: false` 的领奖账本表不在导出结果 `tables` 键集合中）。

---

### 1.3 阶段 7 全部新数据库表总目录（共 22 张，完整列定义在各任务卡给出）

> **口径说明（已与各任务卡实际落码表名、主键、DDL 逐张核对一致）**：
> 1. 下表 22 张新表全部通过 `ensureWave7ModuleSchema` 执行幂等 DDL 创建，**不写 Drizzle journal、不 `ALTER` 既有旧表、不自增主键、不加外键约束**。`T7-C2`（63 Inspect）、`T7-E73`（73 小秘书）、`T7-E72`（72 点将台）、`T7-E78`（78 VO）、`T7-ED01`（D-01）**零新增数据库表**。74 防沉迷的 `wave7_anti_addiction_daily` 仅在开关开启时由 ensure 建表使用，默认关闭时表都不建。
> 2. 各任务卡正文中给出完整 `sqliteTable`/`pgTable` 代码块的（如 59 的 5 张表、71、74），直接照抄该卡代码块；以「字段清单 + 主键/索引列表」给出的表，在落盘所属模块的 `wave7-*.schema.ts` 时**严格按 §1.2 模板规则把字段清单映射为双方言 Drizzle 表对象**（`TEXT` → `sqliteText`/`pgText`；`${big}` 整型毫秒/数量列 → SQLite `sqliteInteger` / PG `pgInt(name)`（即 `pgBigint(name, { mode: 'number' })`），PG 端 `.notNull()` 数值列一律补 `.default(0)` 与 SQLite 对齐），并同步编写 `buildWave7<Xxx>Statements(types)` 与 `ensureWave7<Xxx>Schema(handle)`（用完全相同的 snake_case 列名生成 `CREATE TABLE IF NOT EXISTS` DDL），保证 Drizzle camelCase 属性名与 SQL snake_case 列名一一对应。
> 3. Drizzle 导出的对象 key 名（`getWave7<Xxx>Tables()` 返回对象的属性名）优先用该卡正文「Drizzle 表对象导出」指定的名字；未显式指定的按表名转 camelCase（例如 `wave7_player_cooldowns` → `playerCooldowns` 或 `wave7PlayerCooldowns`，只要与卡内 service 引用一致且在本模块 `get...Tables()` 返回值内自洽即可）。
> 4. 存档备份规则（与 `backup-repository.ts` 真实机制对齐）：仅 #7、#8 两张 06 阵核个人养成表为 **`backup: true`**（通过 `getWave7FormationCoreBackupTables()` 接入 `listBackupTables()`）；**其余 20 张全部 `backup: false` 并写入 `BACKUP_TABLE_EXCLUSIONS`**（含 `playerId` 列的表不加排除会被自动扫进备份，这是硬红线）。`T7-CLOSE` §5 已给出这 20 条排除字典代码可直接粘贴。

| # | 表名（SQL） | 用途与所属任务卡 | 主键 / 唯一键 | 玩家标识属性名（`columns.xxx`） | 存档备份策略 |
| --- | --- | --- | --- | --- | --- |
| 1 | `wave7_player_cooldowns` | `T7-A1`（01 冷却）：冷却账本（`scope`、`cooldown_id` 1..6、`sub_key`、`fail_count`、`until_ms`、`day_key`） | `(player_id, scope, cooldown_id, sub_key)` | `playerId` | **排除**（`BACKUP_TABLE_EXCLUSIONS`：`'战斗冷却计时状态，回档抹除冷却可绕过挑战间隔'`） |
| 2 | `wave7_cooldown_clear_orders` | `T7-A1`（01 冷却）：元宝清冷却幂等订单（`request_id`、消耗与返回快照） | `(player_id, request_id)` | `playerId` | **排除**（`BACKUP_TABLE_EXCLUSIONS`：`'元宝清除冷却订单凭证，资金核销不可随存档回滚'`） |
| 3 | `wave7_wood_war_profiles` | `T7-A2`（41 木人）：个人木人档案（当前待挑战木人等级、今日最佳成绩、`can_take` 领奖状态、快速挑战次数） | `player_id` | `playerId` | **排除**（`BACKUP_TABLE_EXCLUSIONS`：`'木人桩成绩与领奖状态，回档可篡改排行或重复领奖'`） |
| 4 | `wave7_wood_war_daily_best` | `T7-A2`（41 木人）：每日最佳战绩榜（`day_key` 业务日、当日最佳连斩/伤害/成绩） | `(day_key, player_id)` | `playerId` | **排除**（`BACKUP_TABLE_EXCLUSIONS`：`'木人桩跨玩家每日排行榜公共数据，不回滚'`） |
| 5 | `wave7_wood_war_settlements` | `T7-A2`（41 木人）：20:00 日结发奖幂等账本（名次、奖励快照、发放时间） | `(day_key, player_id)` | `playerId` | **排除**（`BACKUP_TABLE_EXCLUSIONS`：`'木人桩日结发奖防重凭证，回滚会导致重复发奖'`） |
| 6 | `wave7_idle_meditation` | `T7-A3`（42 冥想）：主城挂机冥想计时器（`meditationStartMs`、`lastClaimAtMs`、`totalClaimedExp`；Drizzle 对象名 `wave7IdleMeditation`） | `player_id` | `playerId` | **排除**（`BACKUP_TABLE_EXCLUSIONS`：`'打坐冥想挂机计时器，排除回档重置挂机时长重刷经验'`） |
| 7 | `player_formation_core_pieces` | `T7-B1`（06 阵核）：棋子实例表（`piece_uid`、`piece_id` 1..10、`level`、`node_x/y`、`rotated`、`placed`） | `(player_id, piece_uid)` | `playerId` | **`backup: true`（纳入个人备份）** |
| 8 | `player_formation_core_state` | `T7-B1`（06 阵核）：总等级与突破初始化状态（`level`、`active_limit_break`、`initialized`） | `player_id` | `playerId` | **`backup: true`（纳入个人备份）** |
| 9 | `wave7_formation_core_orders` | `T7-B1`（06 阵核）：升级/突破/分解/凝练幂等订单（`request_id`、`action_type`、`result_json`） | `(player_id, request_id)` | `playerId` | **排除**（`BACKUP_TABLE_EXCLUSIONS`：`'洛书阵核扣费/分解/凝练幂等订单凭证，防回档重刷'`） |
| 10 | `wave7_battle_report_chat_cards` | `T7-C1`（70 战报）：世界聊天战报卡片关联（`message_id`、`report_id`、`share_token`、`sender_id`、`title`） | `message_id` | `senderId`（不叫 `playerId`） | **排除**（`BACKUP_TABLE_EXCLUSIONS`：`'聊天战报卡片关联表，聊天消息与战报本身不回滚'`） |
| 11 | `wave7_draft_sessions` | `T7-D1`（62 Draft）：双人公平选将切磋会话（双方昵称/选将池/布阵/状态机/`version`/`report_json`） | `id（UUID）；唯一索引含房主请求键（见 `T7-D1`）` | `hostId` / `guestId`（非 `playerId`） | **排除**（`BACKUP_TABLE_EXCLUSIONS`：`'双人 Draft 实时对局公共状态，单方回档破坏对手对局'`） |
| 12 | `wave7_teamfight_member_points` | `T7-D2`（57 积分）：团队争霸周赛季个人积分与统计 | `(season_key, member_id)` | `memberId` | **排除**（`BACKUP_TABLE_EXCLUSIONS`：`'团队争霸赛季积分公共竞技数据，不随个人存档回滚'`） |
| 13 | `wave7_teamfight_point_logs` | `T7-D2`（57 积分）：积分事件流水与幂等防重（`action_key` 业务防重键、`point_type` 1..18） | `id（UUID）；唯一索引 (season_key, member_id, action_key)` | `memberId` | **排除**（`BACKUP_TABLE_EXCLUSIONS`：`'团队争霸积分事件流水审计，不可回滚重刷'`） |
| 14 | `wave7_teamfight_point_settlements` | `T7-D2`（57 积分）：周赛季排名奖励发放防重账本 | `(season_key, member_id)` | `memberId` | **排除**（`BACKUP_TABLE_EXCLUSIONS`：`'团队争霸赛季奖励发放防重凭证'`） |
| 15 | `wave7_shop_purchase_orders` | `T7-D2` / `T7-D3`（58/59 旧商店）：通用商店购买幂等订单（`shop_kind`、商品 ID、`request_id`、成本与奖励快照） | `(player_id, shop_kind, request_id)` | `playerId` | **排除**（`BACKUP_TABLE_EXCLUSIONS`：`'旧商店购买幂等订单凭证，防回档重买重领'`） |
| 16 | `wave7_craft_bet_seasons` | `T7-D3`（59 竞猜）：周赛季与锦标赛总状态（`tournament_json` 赛程元数据、`settled` 原子结算占位标记） | `season_key` | 无玩家列 | **排除**（`BACKUP_TABLE_EXCLUSIONS`：`'武道会押注赛季赛程与锦标赛公共数据，全服共享不回滚'`） |
| 17 | `wave7_craft_bet_entries` | `T7-D3`（59 竞猜）：玩家押注提交记录（`bet_choice` CSV、`is_auto` 代选标记、得分 `point`） | `(season_key, bet_id, member_id)` | `memberId` | **排除**（`BACKUP_TABLE_EXCLUSIONS`：`'押注竞猜答题记录，绑定公共赛季答案不可回滚篡改'`） |
| 18 | `wave7_craft_bet_matches` | `T7-D3`（59 竞猜）：确定性锦标赛 16 个大场战报、胜负与阵型/武将/灵兽答案统计源 | `(season_key, match_index)` | 无玩家列（`contestant_a_id` 为模拟编号） | **排除**（`BACKUP_TABLE_EXCLUSIONS`：`'押注竞猜锦标赛战报与结果公共数据，不回滚'`） |
| 19 | `wave7_craft_bet_season_settlements` | `T7-D3`（59 竞猜）：赛季总榜结算与排名礼包领取防重账本（`final_rank`、押注积分实发、`gift_claimed`） | `(season_key, member_id)` | `memberId` | **排除**（`BACKUP_TABLE_EXCLUSIONS`：`'押注竞猜赛季结算与礼包领取防重凭证'`） |
| 20 | `wave7_craft_support_reward_claims` | `T7-D3`（59 助威）：助威验证赛结果与奖励领取核销（`support_id` 主键、`won`、`money_bonus`、`diamond_bonus`、`claimed`） | `support_id` | `memberId` | **排除**（`BACKUP_TABLE_EXCLUSIONS`：`'争霸助威获胜奖励核销凭证，防回档重复领奖'`） |
| 21 | `wave7_club_groupon_claims` | `T7-E71`（71 俱乐部）：团购福利会终身一次领奖凭证（`template_id`、`template_scope`、`award_type`、`award_param`） | `(player_id, template_id)` | `playerId` | **排除**（`BACKUP_TABLE_EXCLUSIONS`：`'俱乐部团购福利会领奖凭证，回滚可重复领取团购奖励'`） |
| 22 | `wave7_anti_addiction_daily` | `T7-E74`（74 防沉迷）：每日在线时长与锁定持久化（`active_seconds`、`last_heartbeat_ms`、提醒阶段、`locked`、`lock_code`；开关关闭时不建表不写行） | `(player_id, day_key)` | `playerId` | **排除**（`BACKUP_TABLE_EXCLUSIONS`：`'防沉迷每日在线累计与锁定状态，合规要求不可回档绕过'`） |

---

### 1.4 种子快照加载器 `apps/server/src/services/wave7-seeds.ts`（完整代码）

所有 `data/tables/seed/wave7-*.json` 采用与 `wp13-guild-nation.ts:325-350` `resolveSeedPath` / `loadWp13Catalog` 完全一致的 Promise 缓存与目录回退模式：优先读调用方传入的 `tablesDir`（即 `ctx.tables.dir`，本身就是 `data/tables/seed` 目录），找不到时回退到 `path.resolve(SERVER_ROOT, '../../data/tables/seed')`（`SERVER_ROOT` 已在 `config/table-loader.ts:35` 导出，源码运行时与 `dist` 编译运行时向上两级均为 `apps/server` 包根，目录解析恒定正确）。

```ts
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import type { z } from 'zod';
import { SERVER_ROOT } from '../config/table-loader.js';

const cache = new Map<string, Promise<unknown>>();

async function readJsonFromCandidates(tablesDir: string, filename: string): Promise<unknown> {
  const candidates = [
    path.join(tablesDir, filename),
    path.resolve(SERVER_ROOT, '../../data/tables/seed', filename),
  ];
  let lastErr: unknown = null;
  for (const candidate of candidates) {
    try {
      const text = await readFile(candidate, 'utf8');
      return JSON.parse(text) as unknown;
    } catch (error) {
      lastErr = error;
    }
  }
  throw new Error(`未找到阶段7种子文件 ${filename}: ${String(lastErr)}`);
}

export function loadWave7Seed<S extends z.ZodTypeAny>(
  tablesDir: string,
  filename: string,
  schema: S,
): Promise<z.output<S>> {
  const key = `${path.resolve(tablesDir)}::${filename}`;
  let cached = cache.get(key) as Promise<z.output<S>> | undefined;
  if (!cached) {
    cached = readJsonFromCandidates(tablesDir, filename).then((raw) => schema.parse(raw));
    cached.catch(() => cache.delete(key));
    cache.set(key, cached);
  }
  return cached;
}
```

> 使用方式：路由 handler 或 service 中调用 `await loadWave7Seed(ctx.tables.dir, 'wave7-cooldowns.json', Wave7CooldownsSeedSchema)`（其中 Zod schema 定义在各卡的 `packages/shared/src/schemas/wave7-*.schema.ts` 中并已从 `@js/shared` 导出；`import type { z } from 'zod'` 只用作类型标注，运行时校验由传入的 `schema.parse` 完成，因此服务端无需额外 import zod 运行时也能编译通过 —— 若各卡希望显式用 `z.ZodType` 泛型，直接 `import { z } from 'zod'` 或保持 `import type` 均可编译）。

---

### 1.5 统一奖励、指定符石发放与幂等扣费模块 `apps/server/src/services/wave7-rewards.ts`

**先说明三个已核实的底层事实**（避免写出假货币或重复扣费）：
1. `applyRewards(repos, tables, playerId, rewards, now)`（`services/rewards.ts:57` 已核实签名，第 6 参 `vipConfig` 可选）**已内置**对 `instance:<kind>` 的解析并调用 `grantWp10InstanceRewards` 发真实实例，也支持 `ITEM` 入背包、`PLAYER_EXP` 走经验升级、`HERO_EXP` 等。但 `grantWp10InstanceRewards` 对符石（rune）是**从模板池按哈希随机选模板**（`wp10-instance-grants.ts:275-295`），所以**凡是奖励带 `param0` 指定具体符石模板的（如 59 竞猜排名礼包 `treasure_type=60, param0=45` 指定 5 级符石模板）绝不能走 `resolveOriginalTreasureReward(60, n)`，必须走下面的 `grantSpecificRuneTemplates`**（它按 `idrune_template = param0` 精确插入该模板实例，字段构造与 `wp10-instance-grants.ts:282-294` 一字不差）。
2. `resolveOriginalTreasureReward(treasureType, amount)`（`packages/shared/src/formulas/wp12-content.ts:278`，已从 `@js/shared` 导出）返回 `Reward | null`：`amount <= 0`、`PROGRESS` 类型（如 254）或未映射类型返回 `null`；**本模块遇到 `null` 直接抛 `INTERNAL_ERROR` fail-loud 让外层事务回滚，严禁静默跳过奖励**。
3. 元宝扣费安全顺序（严格对齐 `services/trial-maze.ts` `chargeGold` 范式）：**先锁玩家行 `findByIdForUpdate` → 先校验 `player.gold >= amount` 余额（不足立刻抛错，尚未写流水）→ 调 `repos.p97Consume.recordGold` 写幂等消费账本（内部只向 `player_consume_ledger` 插入 `.onConflictDoNothing()` 记录并返回 `{ idempotent }`，不扣 gold）→ 若 `idempotent` 为 true 返回 `'duplicate'` 不再扣钱 → 最后 `repos.players.update` 扣除 `player.gold`**。因此绝不会重复扣款或双倍扣款。非元宝的 `wp7_player_currencies` 货币用 `repos.wp7.currencies.trySpend(playerId, currency, amount, now)`（已在 `db/wp7-repositories.ts` 核实存在：原子条件 `WHERE amount >= cost` 扣减，余额不足返回 `false`，**绝不写 `player_consume_ledger`**）。
4. 返回值统一为展示摘要类型 `Wave7GrantedRewardView[]`（`{ label, amount }`），只用于奖励弹窗或到账提示的中文展示；所有真实资产入账（`applyRewards` 或 `runes.insert` 或 `players.update` 或 `currencies.trySpend`）均已在函数内部完成，调用方不依赖该数组驱动入账（各卡 59/71/57 调用方均按各自业务文案映射展示，与本返回类型完全兼容）。

**完整代码**（原样复制保存为 `apps/server/src/services/wave7-rewards.ts`，无需任何微调即可通过 strict `tsc`）：

```ts
import { randomUUID } from 'node:crypto';
import { resolveOriginalTreasureReward, type Reward } from '@js/shared';
import type { Repositories } from '../db/repositories.js';
import type { LoadedTables } from '../config/table-loader.js';
import type { Wp10RuneRow } from '../db/wp10-equipment-tech.schema.js';
import { appError } from '../lib/errors.js';
import { loadWp10Tables } from './wp10-equipment-tech.js';
import { applyRewards } from './rewards.js';

/** 一笔原版资源三元组（与 db 表 treasure_type / param0 / param1 对齐）。 */
export interface OriginalTreasureTriple {
  readonly treasureType: number;
  readonly param0?: number;
  readonly param1: number;
}

/** 给前端奖励弹窗/到账提示用的纯展示摘要（真实入账已在函数内部完成）。 */
export interface Wave7GrantedRewardView {
  readonly label: string;
  readonly amount: number;
}

function rewardViewLabel(r: Reward): string {
  if ('currencyLabel' in r && typeof r.currencyLabel === 'string' && r.currencyLabel.length > 0) {
    return r.currencyLabel;
  }
  return r.type;
}

/**
 * 按指定原版 rune_templates.idrune_template（即 treasure_type=60 时的 param0）精确发放符石实例。
 * 依据：原版 Character.cs:1106-1112 runes 以 param0 为键；Global.getRuneName(param0) 直接用 idrune_template 查模板；
 * 文案 texts 33119「5级符石*2」对应 param0=45（rune_templates 中 rank=5 的指定模板）。
 */
export async function grantSpecificRuneTemplates(
  repos: Repositories,
  tables: LoadedTables,
  playerId: string,
  idruneTemplate: number,
  count: number,
  now: number,
): Promise<Wave7GrantedRewardView[]> {
  const n = Math.floor(count);
  if (!Number.isInteger(n) || n <= 0) {
    throw appError('INTERNAL_ERROR', `符石发放数量非法: ${count}`);
  }
  const wp10 = await loadWp10Tables(tables.dir);
  const tpl = wp10.rune_templates.find((row) => row.idrune_template === idruneTemplate);
  if (!tpl) {
    throw appError('INTERNAL_ERROR', `符石模板 ${idruneTemplate} 在 WP10 rune_templates 中不存在`, {
      reason: 'RUNE_TEMPLATE_MISSING',
      idruneTemplate,
    });
  }
  for (let i = 0; i < n; i += 1) {
    const row: Wp10RuneRow = {
      id: randomUUID(),
      playerId,
      templateId: tpl.idrune_template,
      runeType: tpl.rune_type,
      rank: tpl.rank,
      level: 1,
      equippedHeroId: null,
      slotIndex: null,
      createdAt: now,
      updatedAt: now,
    };
    await repos.wp10.runes.insert(row);
  }
  return [{ label: `${tpl.rank}级符石（模板${tpl.idrune_template}）`, amount: n }];
}

/**
 * 批量解析并发放原版资源三元组（任一无法映射立即抛 INTERNAL_ERROR，调用方在 ctx.db.withTransaction 中调用则整事务回滚，绝不静默吞奖）。
 * 注意：本函数内部不开新事务，必须由调用方在外层事务内调用。
 */
export async function grantOriginalTreasureTriples(
  repos: Repositories,
  tables: LoadedTables,
  playerId: string,
  items: readonly OriginalTreasureTriple[],
  now: number,
): Promise<Wave7GrantedRewardView[]> {
  const standard: Reward[] = [];
  const granted: Wave7GrantedRewardView[] = [];
  for (const item of items) {
    if (!Number.isFinite(item.param1) || item.param1 <= 0) continue;
    if (item.treasureType === 60 && item.param0 !== undefined && item.param0 > 0) {
      // 指定模板符石：精确发放对应 idrune_template 实例，不走随机池
      const runeViews = await grantSpecificRuneTemplates(repos, tables, playerId, item.param0, item.param1, now);
      granted.push(...runeViews);
      continue;
    }
    const reward = resolveOriginalTreasureReward(item.treasureType, item.param1);
    if (!reward) {
      throw appError('INTERNAL_ERROR', `原版奖励类型 ${item.treasureType} 未配置可入账映射或禁止发放`, {
        reason: 'UNMAPPED_TREASURE_TYPE',
        treasureType: item.treasureType,
      });
    }
    standard.push(reward);
    granted.push({ label: rewardViewLabel(reward), amount: item.param1 });
  }
  if (standard.length > 0) {
    await applyRewards(repos, tables, playerId, standard, now);
  }
  return granted;
}

/** 71 团购奖励专用：award_type 即原版 treasure_type，award_param 为数量。 */
export async function grantClubAward(
  repos: Repositories,
  tables: LoadedTables,
  playerId: string,
  awardType: number,
  awardParam: number,
  now: number,
): Promise<Wave7GrantedRewardView[]> {
  return grantOriginalTreasureTriples(repos, tables, playerId, [{ treasureType: awardType, param1: awardParam }], now);
}

/**
 * 元宝扣费（带 player_consume_ledger 幂等流水），严格照 trial-maze.ts chargeGold 安全顺序。
 * 返回 'ok'（本次实扣成功）或 'duplicate'（同幂等键已处理过，未重复扣费）。
 * 余额不足抛 INSUFFICIENT_RESOURCES（在写流水之前拦截）。
 */
export async function chargeGoldIdempotent(
  repos: Repositories,
  playerId: string,
  amount: number,
  productKind: string,
  productRefId: string,
  idempotencyKey: string,
  now: number,
): Promise<'ok' | 'duplicate'> {
  const cost = Math.max(0, Math.floor(amount));
  if (cost <= 0) return 'ok';
  const player = await repos.players.findByIdForUpdate(playerId);
  if (!player) throw appError('NOT_FOUND', '玩家不存在');
  if (player.gold < cost) {
    throw appError('INSUFFICIENT_RESOURCES', `元宝不足（需要 ${cost}，当前 ${player.gold}）`, {
      resource: 'GOLD',
      required: cost,
      current: player.gold,
    });
  }
  const ledger = await repos.p97Consume.recordGold(playerId, {
    amount: cost,
    productKind,
    productRefId,
    idempotencyKey,
    now,
  });
  if (ledger.idempotent) return 'duplicate';
  await repos.players.update(playerId, { gold: player.gold - cost, updatedAt: now });
  return 'ok';
}

/** 非元宝 wp7 货币扣费（押注积分 craft_bet_point、荣誉点 honor_point、神赐 ladder_gift 等），绝不写消费账本。 */
export async function spendWp7CurrencyStrict(
  repos: Repositories,
  playerId: string,
  currencyId: string,
  currencyLabel: string,
  amount: number,
  now: number,
): Promise<void> {
  const cost = Math.max(0, Math.floor(amount));
  if (cost === 0) return;
  const ok = await repos.wp7.currencies.trySpend(playerId, currencyId, cost, now);
  if (!ok) {
    throw appError('INSUFFICIENT_RESOURCES', `${currencyLabel}不足（需要 ${cost}）`, {
      currencyId,
      required: cost,
    });
  }
}
```

---

### 1.6 共享公式、富文本清洗与时间工具 `packages/shared/src/formulas/wave7-common.ts`（完整代码）

**富文本清洗规则**（依据原版 `texts` 实测格式 `#c=CC66FF文本#c=ccffff`、`#b=1文本#b=0`）：移除 `#c=` + 6 位十六进制颜色码、移除 `#b=0/1` 加粗开关、把 `#n` 或字面 `\n` 规范为换行、合并多余空行。其余带 `{0}` 的模板在格式化时替换。

**时间换算精确验证**（UTC+8 每日 05:00 日切）：
- 业务日 key 公式：`new Date(nowMs + 3 * 3_600_000).toISOString().slice(0, 10)`。
  验证：UTC+8 `2026-12-29 04:59:59` = UTC `2026-12-28 20:59:59`，加 3h 得 UTC `2026-12-28 23:59:59` → `'2026-12-28'`；UTC+8 `2026-12-29 05:00:00` = UTC `2026-12-28 21:00:00`，加 3h 得 UTC `2026-12-29 00:00:00` → `'2026-12-29'`。**100% 正确**。
- 下一次 UTC+8 指定小时整点（如木人 20:00 日结）公式：先把 `nowMs + 8h` 视为「伪 UTC 北京时间」算当天 `hour:00:00` 的伪 UTC 时间戳，若 `<= nowMs + 8h` 则加 24h，再减回 `8h` 得到真实 epoch ms。

**完整代码**：

```ts
/** 剥离原版 texts 富文本控制码（#c=RRGGBB、#b=0/1 等），保留中文标点与换行。 */
export function stripOriginalRichText(input: unknown): string {
  if (typeof input !== 'string') return '';
  return input
    .replace(/#c=[0-9A-Fa-f]{6}/g, '')
    .replace(/#b=[01]/g, '')
    .replace(/#n/g, '\n')
    .replace(/\r\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/** 把 {0} {1} ... 占位符替换进模板；模板先剥离控制码。 */
export function formatOriginalText(template: string, ...args: Array<string | number>): string {
  const clean = stripOriginalRichText(template);
  return clean.replace(/\{(\d+)\}/g, (match, idx: string) => {
    const n = Number(idx);
    return Number.isInteger(n) && n >= 0 && n < args.length ? String(args[n]) : match;
  });
}

/** UTC+8 每日 05:00 业务日键（YYYY-MM-DD）。 */
export function getUtc8BusinessDayKey(nowMs: number): string {
  return new Date(Math.floor(nowMs) + 3 * 3_600_000).toISOString().slice(0, 10);
}

/** UTC+8 指定 hour:00:00 的「下一次」触发时间戳（ms）；若当前正好整点未过零点按下一秒严格推进。 */
export function nextDailyHourMsUtc8(nowMs: number, hour: number): number {
  const offset = 8 * 3_600_000;
  const pseudoNow = Math.floor(nowMs) + offset;
  const dayMs = 86_400_000;
  const pseudoDayStart = Math.floor(pseudoNow / dayMs) * dayMs;
  let candidatePseudo = pseudoDayStart + hour * 3_600_000;
  if (candidatePseudo <= pseudoNow) candidatePseudo += dayMs;
  return candidatePseudo - offset;
}

/** 当前所属 UTC+8 05:00 日切周期的起点时间戳（ms）。 */
export function currentBusinessDayStartMs(nowMs: number): number {
  const offset = 8 * 3_600_000;
  const pseudoNow = Math.floor(nowMs) + offset;
  const dayMs = 86_400_000;
  const shiftMs = 5 * 3_600_000;
  const pseudoShiftedDayStart = Math.floor((pseudoNow - shiftMs) / dayMs) * dayMs + shiftMs;
  return pseudoShiftedDayStart - offset;
}

/** 把剩余秒数格式化为 HH:MM:SS 或 MM:SS（对齐原版 Global.getFormatTime 风格）。 */
export function formatDurationHms(totalSeconds: number): string {
  const s = Math.max(0, Math.floor(totalSeconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  const pad = (v: number) => String(v).padStart(2, '0');
  return h > 0 ? `${pad(h)}:${pad(m)}:${pad(sec)}` : `${pad(m)}:${pad(sec)}`;
}

/** 大数中文缩写（如木人伤害 ≥10 万显示 X.X 万，对齐 WoodWarUI.cs:499-504 万单位逻辑）。 */
export function formatWoodWarNumber(value: number): string {
  const v = Math.max(0, Math.floor(value));
  if (v >= 100_000_000) return `${(v / 100_000_000).toFixed(2)}亿`;
  if (v >= 100_000) return `${(v / 10_000).toFixed(1).replace(/\.0$/, '')}万`;
  return String(v);
}
```

---

### 1.7 前端通用弹窗外壳、WP8 页签桥与各波浮层挂载规范

#### A. 通用弹窗外壳组件 `apps/client/src/ui/wave7/Wave7Dialog.tsx`（完整代码）

供所有阶段 7 独立弹窗复用（避免每个弹窗重复写遮罩/关闭按钮且容易误触 WebView CSS 红线）。样式类名全部采用仓库现有的 Tailwind 色板（`bg-ink-950`、`text-mist-100`、`border-gold-300/30`、`text-gold-100` 等，已在 `Wp8ProgressionPanel.tsx` 与 `HeroVisualShowcase.tsx` 验证存在），无 `color-mix`/`dvh`/`transition-all`。

```tsx
import type { ReactNode } from 'react';
import { X } from 'lucide-react';
import { FOCUS_RING } from '../lib/styles';

interface Wave7DialogProps {
  readonly title: string;
  readonly subtitle?: string;
  readonly testId: string;
  readonly onClose: () => void;
  readonly children: ReactNode;
  readonly footer?: ReactNode;
  readonly wide?: boolean;
}

export function Wave7Dialog({
  title,
  subtitle,
  testId,
  onClose,
  children,
  footer,
  wide = false,
}: Wave7DialogProps) {
  return (
    <div
      data-testid={testId}
      className="fixed inset-0 z-[120] flex items-center justify-center bg-black/70 p-3 backdrop-blur-sm"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      role="dialog"
      aria-modal="true"
      aria-label={title}
    >
      <div
        className={`flex max-h-[92%] w-full flex-col overflow-hidden rounded-2xl border border-gold-300/30 bg-ink-950 text-mist-100 shadow-2xl ${
          wide ? 'max-w-[920px]' : 'max-w-[680px]'
        }`}
      >
        <div className="flex items-start justify-between gap-3 border-b border-white/10 px-5 py-4">
          <div className="min-w-0">
            <h2 className="text-[18px] font-bold text-gold-100">{title}</h2>
            {subtitle ? <p className="mt-1 text-[12px] text-mist-300">{subtitle}</p> : null}
          </div>
          <button
            type="button"
            data-testid={`${testId}-close`}
            onClick={onClose}
            aria-label="关闭弹窗"
            className={`inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl border border-white/15 bg-white/5 text-mist-100 hover:bg-white/10 ${FOCUS_RING}`}
          >
            <X size={18} aria-hidden="true" />
          </button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">{children}</div>
        {footer ? <div className="border-t border-white/10 px-5 py-3">{footer}</div> : null}
      </div>
    </div>
  );
}
```

> **执行前自检**：确认 `apps/client/src/ui/lib/styles.ts` 是否导出 `FOCUS_RING`（`Wp8ProgressionPanel.tsx:55` 与 `HeroVisualShowcase.tsx:5` 均使用了 `FOCUS_RING`，若它们在各自目录导入路径为 `./lib/styles` / `../lib/styles`，则 `ui/wave7/Wave7Dialog.tsx` 位于 `ui/wave7/`，对应路径就是 `../lib/styles` —— 与 `HeroVisualShowcase.tsx`（位于 `ui/visual/`）的 `import { FOCUS_RING } from '../lib/styles'` 完全一致！）。

#### B. WP8 页签一次性导航桥 `apps/client/src/stores/wp8-view-nav-store.ts`（72 点将台跳转使用）

**目的**：点将台卡片点击后，调用 `openModal({ type: 'growth', initialTab: 'progression' })` 打开 Growth 面板里的 `<Wp8ProgressionPanel />`，并让 `Wp8ProgressionPanel` 自动切到目标 `Wp8View`（如 `'general-book'` / `'general-upgrades'` / `'shengjie'`）。
- **硬约束**：不修改 `GrowthPanel.tsx` 任何字符；`Wp8ProgressionPanel` 的 `useState<Wp8View>('general-star')` 初始值不改（SSR 输出不变，旧测试全过）；`useEffect` 在 `renderToStaticMarkup` 中不执行。
- 若 WP8 面板**已经处于打开状态**，玩家又从点将台点了另一张卡：zustand store 更新 `pendingView` 和自增 `nonce` 触发已挂载的 `Wp8ProgressionPanel` 的 `useEffect` 立即切换，完美支持「面板已开」和「面板未开」两种场景！

**完整代码**（保存为 `apps/client/src/stores/wp8-view-nav-store.ts`）：

```ts
import { create } from 'zustand';

export type Wp8ExternalViewKey =
  | 'general-book'
  | 'general-star'
  | 'shengjie'
  | 'divine'
  | 'book-copy'
  | 'general-upgrades';

interface Wp8ViewNavState {
  readonly pendingView: Wp8ExternalViewKey | null;
  readonly nonce: number;
  requestView: (view: Wp8ExternalViewKey) => void;
  consumeView: () => void;
}

export const useWp8ViewNavStore = create<Wp8ViewNavState>()((set) => ({
  pendingView: null,
  nonce: 0,
  requestView: (view) => set((s) => ({ pendingView: view, nonce: s.nonce + 1 })),
  consumeView: () => set({ pendingView: null }),
}));

/** 统一供外部入口调用：先登记目标视图，再打开成长面板的 progression 页签。 */
export function openWp8ViewFromExternal(
  view: Wp8ExternalViewKey,
  openModal: (input: { type: 'growth'; initialTab: 'progression' }) => string,
): string {
  useWp8ViewNavStore.getState().requestView(view);
  return openModal({ type: 'growth', initialTab: 'progression' });
}
```

**在 `apps/client/src/ui/panels/p7/Wp8ProgressionPanel.tsx` 中的精确插入片段**：
1. 检查文件顶部是否已 import `useEffect`：若没有则把 React 的 import 改为 `import { useEffect, useState } from 'react';`（以文件实际原有 React import 为准合并 `useEffect`）。
2. 在 import 区增加：`import { useWp8ViewNavStore } from '../../../stores/wp8-view-nav-store';`（注意 `Wp8ProgressionPanel.tsx` 在 `ui/panels/p7/` 下，到 `stores/` 的相对路径是 `../../../stores/`；不带 `.js` 后缀以与该文件现有相对 import 风格一致，查看其现有 import 是否有 `.js` 后缀并保持一致）。
3. 找到原 L124 行（一字不动保留）：
   ```ts
   const [view, setView] = useState<Wp8View>('general-star');
   ```
   在该行**下方紧接着**插入：
   ```ts
   const externalPendingView = useWp8ViewNavStore((s) => s.pendingView);
   const externalNavNonce = useWp8ViewNavStore((s) => s.nonce);
   const consumeExternalView = useWp8ViewNavStore((s) => s.consumeView);
   useEffect(() => {
     if (!externalPendingView) return;
     setView(externalPendingView);
     consumeExternalView();
     // eslint-disable-next-line react-hooks/exhaustive-deps
   }, [externalPendingView, externalNavNonce]);
   ```

#### C. 各波次独立浮层挂载规范（零共享状态冲突）

- **不用 `ui-store.ts` 新增 modal 类型**（避免并发修改 `ModalInput` 类型联合与 `ModalHost.tsx` 触发 `wp15-social-ui.test.tsx:48-50` 对 ModalHost 文本的检查）。
- 每个需要全局浮层的波次建立自己的小组件宿主与 Zustand store（都放在 `apps/client/src/ui/wave7/` 下独立文件）：
  - Wave 7A 创建 `apps/client/src/ui/wave7/Wave7aOverlays.tsx`（内部包含木人机关弹窗开关 state、42 常驻 `<MeditationBubble />` 主城气泡、01 冷却状态横幅/提醒浮层挂载），导出 `<Wave7aOverlays />`；
  - Wave 7C 创建 `apps/client/src/ui/wave7/Wave7cOverlays.tsx`（内部渲染 63 的 `<InspectPlayerModal />`，配合同目录 `wave7c-overlay-store.ts` 的 store 供好友列表/聊天/排行榜按钮 `openInspect(playerId, ...)` 调用；**70 战报管理按 `T7-C1` 正文内嵌在 `ReportsTab.tsx` 的 `ReportManagerSection` 并提供 `/battle/:id` 公开 URL 回放页，不在 `Wave7cOverlays.tsx` 中创建或引用任何 `BattleReportManagerModal` 组件**）；
  - Wave 7E-1 创建 `apps/client/src/ui/wave7/Wave7HubOverlays.tsx`（内部根据 store 渲染 `<SecretaryModal />` 小秘书、`<DianJiangTaiModal />` 点将台、`<ClubWelfareModal />` 俱乐部福利会三个互斥弹窗，导出 `useWave7HubModalStore` 含 `openModalKind(kind: 'secretary' | 'dianjiangtai' | 'club' | null)`，**在一个 store 里定义好三种 kind 字面量由 7E-1 同一分支一次写完**，不存在跨分支冲突）。
- 其余波的浮层宿主统一为（全部在 `HudRoot.tsx` 挂一行、菜单兜底按钮在 `GameplayMenuDock.tsx` 挂对应组件，收口合并完整清单见 `T7-CLOSE` §4）：
  - Wave 7B（06 阵核）：独立浮层宿主 `FormationCoreModalHost.tsx`（`<FormationCoreModalHost />` 挂 `HudRoot.tsx`，同时从中导出 `<FormationCoreDockButton />`（`data-testid="wave7-dock-formation-core"`「洛书阵核」）挂到 `GameplayMenuDock.tsx`）；
  - Wave 7D（62/57/58/59）：共用 `Wave7dOverlays.tsx`（内部渲染 57/58 的 `<SimpleShopModalHost />` 与 62 的 `<DraftInvitePopupHost />`，`<Wave7dOverlays />` 挂 `HudRoot.tsx`）与 `Wave7dDockButtons.tsx`（`<Wave7dDockButtons />` 挂 `GameplayMenuDock.tsx`，59 的「武道会押注」按钮也直接加进这个组件文件，不再另建独立的商店/押注按钮组件文件）；
  - Wave 7E-2（74 防沉迷）：`AntiAddictionHost.tsx`（`<AntiAddictionHost />` 挂 `HudRoot.tsx`，默认关闭时返回 `null` 且无定时器）；
- 挂载位置统一在 `apps/client/src/ui/hud/HudRoot.tsx` 末尾 `<GuideSpotlightOverlay />`（L126）**下方**、外层 `</div>` 之前（L127 前）：
  - 7A 加一行 `<Wave7aOverlays />`；
  - 7C 加一行 `<Wave7cOverlays />`；
  - 7E-1 加一行 `<Wave7HubOverlays />`；
  三者各占独立一行、import 各占一行，合并 `HudRoot.tsx` 时保留所有行即可。各波浮层内部自行用 `<FeatureGate>` 或等级判断守卫内容（若整个浮层都加 `FeatureGate` 会导致未解锁时不挂载任何子组件，符合门禁规则；`Wave7aOverlays` 内含 Lv.1 的冥想气泡和 Lv.30 的木人机关，因此**不要**在最外层统一包高等级 `FeatureGate`，而是在各具体面板组件内部分别用 `FeatureGate` / 等级判断包裹，保证冥想气泡 Lv.1 正常显示！）。
- 菜单兜底入口：统一在玩法抽屉 `GameplayMenuDock.tsx` 或其数据源中增加入口按钮（各波次往 `gameplay-menu-data.ts` 的 `MORE_MENU` 追加自己的条目 —— 注意 `MORE_MENU` 的 `MoreMenuEntry` 类型中 `modal: GameplayModalType` 只接受现有 modal key，无法直接表达我们的自定义浮层；因此**不要硬塞进 `MORE_MENU`**！改为：各波次在 `GameplayMenuDock.tsx` 渲染列表下方（或顶部工具区）渲染自己波次的一个独立小组件 `<Wave7XxxDockButtons />`（由该波次自己在 `ui/wave7/` 下实现，内部调用自己的 overlay store 或 `openModal`），在 `GameplayMenuDock.tsx` 中只加一行 `<Wave7XxxDockButtons />`。这样入口 100% 有兜底菜单按钮，满足「UI 必须有菜单/按钮兜底入口，不能只靠场景气泡」的 P0 红线！）。

---

---

## §二 Wave 7A 运行时外围落地任务（01 战斗冷却、41 木人机关、42 打坐冥想）

- **波次分支与 worktree**：分支 `feat/phase-7a-runtime`，工作树 `E:\google\workspace\js\worktrees\phase-7a`
- **波次内执行顺序**：`T7-A1`（01 战斗冷却）→ `T7-A3`（42 打坐冥想）→ `T7-A2`（41 木人机关，战斗代码最重放最后）→ 波次内集成回归与提交（三张卡可先后提交 3 个独立 commit，同一分支按顺序施工即可，避免互相踩 `Wave7aOverlays.tsx`）。
- **白名单外禁碰**：本波次只允许修改 `routes/campaign.ts`、`services/arena.ts`、`services/wp10-equipment-tech.ts`（仅 `enchantEquipment` 函数内 3~6 行挂钩）、`services/wp13-guild-nation.ts`（仅 `challengePointRace` 函数内 3~6 行挂钩）、`routes/index.ts`、`apps/server/src/db/backup-repository.ts`、`packages/shared/src/index.ts`、`HudRoot.tsx`、`GameplayMenuDock.tsx` 与 §一 底座文件、本波次新建文件。**严禁**修改 `services/wp11-pve.ts`（保护 WP11 木人巷）、`services/` 内 WP9 府邸冥想文件与 `player_meditation` 表结构、WP13 `wp13-guild-nation.json` 种子、`drizzle/` 与 `drizzle-pg/` 目录。

---

### `T7-A1` 01 战斗冷却细化（BACKLOG 01 / ROADMAP「01 战斗冷却细化」）

#### 1. 基本信息与文件清单
- **新建文件（10 个）**：
  1. `data/tables/seed/wave7-cooldowns.json`（由附录 A 导出脚本一键生成）
  2. `packages/shared/src/schemas/wave7-cooldown.schema.ts`
  3. `packages/shared/src/formulas/wave7-cooldown.ts`
  4. `apps/server/src/db/wave7-cooldown.schema.ts`
  5. `apps/server/src/services/wave7-cooldowns.ts`
  6. `apps/server/src/routes/wave7-cooldowns.ts`
  7. `apps/server/src/__tests__/wave7-cooldown.test.ts`
  8. `apps/client/src/net/wave7-cooldowns-api.ts`
  9. `apps/client/src/ui/wave7/CooldownStatusWidget.tsx`（含右上角冷却胶囊 + 冷却详情弹窗 + 元宝清除确认弹窗）
  10. `apps/client/src/__tests__/wave7-cooldown-ui.test.tsx`
- **允许修改的既有文件（精确行号锚点，开工先 Read 核对偏移）**：
  - `packages/shared/src/index.ts`：追加 2 行 `export`（schema 与 formula）。
  - `apps/server/src/routes/index.ts`：import 并注册 `wave7CooldownsRoutes`。
  - `apps/server/src/db/backup-repository.ts`：在 `BACKUP_TABLE_EXCLUSIONS` 与 `listBackupTables` 中登记排除项（本卡 2 张表都不纳入个人回滚）。
  - `apps/server/src/routes/campaign.ts`：L151 `/campaign/challenge` handler 内挂钩。
  - `apps/server/src/services/arena.ts`：L344 `challengeArena` 内挂钩。
  - `apps/server/src/services/wp10-equipment-tech.ts`：L2308 `enchantEquipment` 内挂钩。
  - `apps/server/src/services/wp13-guild-nation.ts`：L4312 `challengePointRace` 内挂钩（并确认 `challengePointRace` 的 `repos` / `ctx` 入参形式）。
  - `apps/client/src/ui/wave7/Wave7aOverlays.tsx`（本波次新建浮层宿主）与 `apps/client/src/ui/hud/HudRoot.tsx`（挂 `<Wave7aOverlays />`）。
  - `apps/client/src/ui/hud/GameplayMenuDock.tsx`（加本波次兜底按钮区 `<Wave7aDockButtons />`：含「冷却状态」「木人机关」「打坐冥想」三个入口按钮，随三张卡逐步填充）。

#### 2. 原版真源与证据（逐行核实）

- **表 1：`cooldowns`**（原版 `db_cooldown.cs`，键 `idcooldown`）：`idcooldown, idconsume_tip, name, desc, gold_consume`。
  - 客户端 `_dbs["cooldown"]` 装载：`DBProtoLoader`（按 `idcooldown` 建哈希表）。
  - 修正 ZigZag 后 6 行**真值**（对照 `wp13-guild-nation.json` 旧翻倍值已验证 `gold_consume` 原版为 3/1/1/0/0/1）：

    | `idcooldown` | `idconsume_tip` | `name` | `desc`（中文名） | `gold_consume`（每分钟清除元宝数） | 原版客户端检查位置 |
    | --- | --- | --- | --- | --- | --- |
    | 1 | 1 | `battle` | 战斗 | **3** | `MainUI.cs:1649`（Campaign/Anecdote 场景顶部冷却条，过期移除并画元宝清除按钮，清 CD 调 `ClearBattleCD` L1514–1521 发 `0x20` id=1） |
    | 2 | 2 | `enchant` | 强化 | **1** | 服务端在附魔强化回包下发（`EquipmentReinforceUI.cs:2289-2292`：`if (sCEquipmentEnchant_0x.cooldown != null) character_.cooldowns[cooldown.id] = new Cooldown(...)`） |
    | 3 | 6 | `challenge` | 竞技场 | **1** | `ArenaUI.cs:262,667,892,920`、`ArenaChallengeUI.cs:64`（冷却中禁止直接挑战，弹清 CD 确认 `Math.Ceiling(剩余秒/60)*gold_consume`） |
    | 4 | 0（缺省） | `monster_help` | 协助降妖 | **0（不可元宝清）** | `BuildingMonsterUI.cs:179`、`BuildingMonsterScript.cs:168`（好友/建筑怪物协助冷却，`cooldown.time > Now` 时弹 `battle_cd` 文案） |
    | 5 | 0（缺省） | `demon` | 魔王的逆袭 | **0（不可元宝清）** | `DemonUI.cs:149,165`、`DemonScript.cs:90`（魔王的逆袭冷却，文案用 `demon_cd` 或 `battle_cd`） |
    | 6 | 74 | `pointrace` | 分组积分赛 | **1** | `PointraceUI.cs:246`、`PointraceViewUI.cs:114,195`（积分赛冷却倒计时与清 CD） |

- **表 2：`battle_cds`**（15 行真值，`id` 为 ZigZag 修正后真值 21..35，`cd_time` 为秒）：
  - 客户端无 `getTemplate("battle_cd"` 读取点（纯服务端冷却阶梯配置表），所以客户端代码看不到它的值；数值从原始 protobuf 按 `db_battle_cd` 的 `ProtoMember` 解码得到。
  - 15 行真值（按 `cd_time` 严格递增排序，即 `id` 21..35 顺序）：
    `id` = `21..35`；对应 `cd_time`（秒）= **`[10, 20, 30, 40, 50, 60, 120, 180, 300, 600, 900, 1800, 3600, 5400, 7200]`**。
- **运行时结构 `db_character_cooldown`**（`ProtoMember`）：
  - tag 1 `id`（`uint` TwosComplement）：冷却大类（对应 `cooldowns.idcooldown`）；
  - tag 2 `in_cd`（`bool` Default）：是否处于冷却中；
  - tag 3 `sub_id`（`uint` TwosComplement）：子 ID（关卡 troop 冷却用 `sub_id = (idcampaign << 16) | idtroop`，见 `CampaignTroopUI.cs:92`）；
  - tag 4 `time`（`uint` TwosComplement）：冷却结束秒级时间戳。
  - 客户端 `Character.cs:123-125` 分两个字典存：`cooldowns: Dictionary<byte, Cooldown>`（账号级，键 1..6）与 `campaign_cooldowns: Dictionary<uint, Cooldown>`（关卡子冷却）。`getCooldown(byte id)` 在 L1912–1919。
  - 每日刷新：`RootUI.cs:2025`（05:00 每日刷新处）将 `battle_fail_count = 0` 等失败/购买计数清零。
- **清冷却协议 `CSCooldownClear_0x20` / `SCCooldownClear_0x20`**：
  - `CS` 字段：tag 1 `idcooldown`（`uint`）；cmd = **`32`**（`0x20`，见 `RootBase.cs:483-487`：`Global.m_client.Send(32, ...)`）。
  - `SC` 字段（`RootBase.cs:490-506` 已核实）：tag 1 `result`（`uint`，**`result == 0` 为成功**）、tag 2 `idcooldown`（`uint`）、tag 3 `gold_consume`（`uint`）。客户端收到成功后 `cooldowns.Remove(idcooldown)`、`Global.character_.gold -= gold_consume`、弹出气泡 `-gold_consume`，并触发传入的 `onClose` 回调（例如清完继续挑战 `WantChallenge`）。
  - 费用计算公式原文（`ArenaUI.cs:923-927`）：
    `int num = (int)(cooldown.time - TimeUtil.Now);`
    `int gold = (int)Math.Ceiling((double)num / 60.0) * cooldown.Template.gold_consume;`
    随后弹消费确认 `setConsume(gold, cooldown2.idconsume_tip, ...)`。
- **冷却提示原版文案**（`texts`，已剥离控制码，完整快照见附录 B）：
  - `texts` id **71**（name `battle_cd`）：`你已经在与[{0}]的战斗中连续失败了{1}次。\n你需要等待{2}后才能再次挑战。请耐心等待。\n每天5:00刷新挑战失败累积次数。`
  - `texts` id **74**（name `demon_cd`）：`{0}后可继续攻击复仇的魔王。`
  - `texts` id **20183**：`战斗冷却`

#### 3. 落地规则拍板（原版未下发服务端阈值的部分用配置写死，零随机拍脑袋）

原版客户端只有「检查冷却」和「格式化冷却提示」，「连败第几次开始下发多少秒冷却」在原版服务端内部。为保证**既真实生效、又不破坏旧测试中短时 1~2 次连败的正常断言**，本任务卡采用如下**全部写入种子配置的显式规则**（标注 `self-designed` 阈值 + `origin` 冷却秒数与扣费参数）：

1. **统一账本键**：使用 `(playerId, scope='ACCOUNT', cooldownId, subKey='')` 唯一键记录玩家的冷却状态。主线手动挑战（`cooldownId=1`）在账号级生效并可通过右上角冷却胶囊/战斗冷却弹窗花元宝清除（对应原版 `cooldowns[1]` + `gold_consume=3` 可清路径）；不为同一次失败重复叠加两套冷却。
2. **触发与计数规则**（`counter` 存在表列 `fail_count` 中）：
   - **失败触发型**（`cooldownId` 1、3、6）：当对应战斗**失败**时：若记录中 `dayKey !== getUtc8BusinessDayKey(now)`（跨了每日 05:00），先把 `failCount` 重置为 0 再计；本次 `failCount + 1`。若新 `failCount < hooks.<key>.failThreshold`（默认阈值 **3**，即前 2 次连续失败只累计计数、不进入冷却），只更新 `failCount` 不产生冷却时间；若 `>= failThreshold`，冷却秒数取 `computeFailCooldownSec(battle_cds, failCount, failThreshold)`（第 `failThreshold` 次取第 1 档 **10 秒**，每多连败 1 次升一档 `20, 30, 40, 50, 60, 120, ...`，超过 15 档后封顶 **7200 秒**），写入 `untilMs = now + sec*1000`。**胜利**时将该 `cooldownId` 的 `failCount` 归零并清除对应冷却行（对齐原版胜利后恢复挑战节奏）。
   - **连续成功调息型**（`cooldownId=2` 装备强化 `enchant`）：连续成功强化次数计入 `fail_count`（内部语义为操作计数），达到 `hooks.enchant.successThreshold`（默认 **8** 次）后触发一次 `hooks.enchant.cdTierIndex`（默认 **0**，对应 `battle_cds` 第 1 档 **10 秒**）的「强化调息冷却」，并将计数清零。这样正常强化前 7 次零打扰、零阻断，长连强时产生可感知的冷却与元宝清除点。
   - **不可元宝清除型**（`cooldownId` 4 协助降妖、5 魔王的逆袭）：`gold_consume = 0`，`clearable = false`。冷却账本与清除拒绝逻辑完整实现；其业务触发接缝在 `T7-CLOSE`（6C 合入后）接入对应协助/魔物玩法（若 6C 建筑怪物协助已在执行时合入 `main`，可在本卡直接按 `T7-CLOSE` 给出的模板接入并直接验收）。冷却期间玩家通过自然等待倒计时结束自动恢复。
3. **日切规则**：所有 `fail_count` 跨 `getUtc8BusinessDayKey(now)` 变更时自动失效归零（查询/记录结果时都先检查 `row.dayKey === getUtc8BusinessDayKey(now)`，不一致视为 `failCount=0`），100% 对齐文案「每天5:00刷新挑战失败累积次数」。
4. **清除规则**：只有 `goldConsume > 0` 且当前 `untilMs > now` 的冷却才可元宝清除；费用 = `Math.ceil(remainingSec / 60) * goldConsume`（剩余不足 1 分钟按 1 分钟算；剩余 >60s 且 <=120s 按 2 分钟算，严格验证 `Math.ceil`）。清除成功后**不重置当日已累计的失败计数还是重置失败计数？** 原版 `SCCooldownClear_0x20` 只移除 `cooldowns[idcooldown]`，不改变 `battle_fail_count`（每日 5:00 才清失败计数）—— **照原版执行：清除只删除冷却截止行（`untilMs=0`），保留 `failCount` 直到胜利或 05:00 日切重置**！在测试里专门断言这一点（防错）。
5. **幂等规则**：
   - `/cooldowns/clear` 用 `wave7_cooldown_clear_orders` 存 `(player_id, request_id)` 唯一订单与 `result_json`：重复请求直接返回首次结果（`idempotent: true`）不二次扣元宝；首次请求若当时已无冷却（未扣费），把 `cleared:false, goldConsume:0` 也写入订单快照，后续重放一致。
   - `chargeGoldIdempotent` 的幂等键固定格式：`cd_clear:${playerId}:${requestId}`。

#### 4. 种子文件 `data/tables/seed/wave7-cooldowns.json` 结构

由附录 A 的 `emit-wave7-seeds.mjs` 自动生成（内部包含 `cooldowns` 6 行真值与 `battle_cds` 15 行真值），并合并下列 hooks 配置：

```json
{
  "cooldowns": [
    { "idcooldown": 1, "idconsume_tip": 1, "name": "battle", "desc": "战斗", "gold_consume": 3 },
    { "idcooldown": 2, "idconsume_tip": 2, "name": "enchant", "desc": "强化", "gold_consume": 1 },
    { "idcooldown": 3, "idconsume_tip": 6, "name": "challenge", "desc": "竞技场", "gold_consume": 1 },
    { "idcooldown": 4, "idconsume_tip": 0, "name": "monster_help", "desc": "协助降妖", "gold_consume": 0 },
    { "idcooldown": 5, "idconsume_tip": 0, "name": "demon", "desc": "魔王的逆袭", "gold_consume": 0 },
    { "idcooldown": 6, "idconsume_tip": 74, "name": "pointrace", "desc": "分组积分赛", "gold_consume": 1 }
  ],
  "battleCds": [
    { "id": 21, "cd_time": 10 }, { "id": 22, "cd_time": 20 }, { "id": 23, "cd_time": 30 },
    { "id": 24, "cd_time": 40 }, { "id": 25, "cd_time": 50 }, { "id": 26, "cd_time": 60 },
    { "id": 27, "cd_time": 120 }, { "id": 28, "cd_time": 180 }, { "id": 29, "cd_time": 300 },
    { "id": 30, "cd_time": 600 }, { "id": 31, "cd_time": 900 }, { "id": 32, "cd_time": 1800 },
    { "id": 33, "cd_time": 3600 }, { "id": 34, "cd_time": 5400 }, { "id": 35, "cd_time": 7200 }
  ],
  "hooks": {
    "battle": { "mode": "FAIL_COUNT", "failThreshold": 3 },
    "enchant": { "mode": "SUCCESS_INTERVAL", "successThreshold": 8, "cdTierIndex": 0 },
    "challenge": { "mode": "FAIL_COUNT", "failThreshold": 3 },
    "monster_help": { "mode": "EXTERNAL_TRIGGER", "clearable": false },
    "demon": { "mode": "EXTERNAL_TRIGGER", "clearable": false },
    "pointrace": { "mode": "FAIL_COUNT", "failThreshold": 3 }
  }
}
```

> **注意**：`emit-wave7-seeds.mjs`（附录 A）在写出 `wave7-cooldowns.json` 时已把 `hooks` 对象一并合并写入，所以执行 agent **只需运行脚本即可得到上面完整文件**，无需手工拼接。

#### 5. 共享 Schema 与纯公式代码

**`packages/shared/src/schemas/wave7-cooldown.schema.ts`**：

```ts
import { z } from 'zod';

export const Wave7CooldownIdSchema = z.union([z.literal(1), z.literal(2), z.literal(3), z.literal(4), z.literal(5), z.literal(6)]);
export type Wave7CooldownId = z.infer<typeof Wave7CooldownIdSchema>;

export const Wave7CooldownItemSchema = z.object({
  cooldownId: Wave7CooldownIdSchema,
  name: z.string(),
  desc: z.string(),
  goldConsume: z.number().int().min(0),
  clearable: z.boolean(),
  inCd: z.boolean(),
  remainingSec: z.number().int().min(0),
  untilMs: z.number().int().min(0),
  failCount: z.number().int().min(0),
  clearGoldCost: z.number().int().min(0),
  failThreshold: z.number().int().min(0),
});
export type Wave7CooldownItem = z.infer<typeof Wave7CooldownItemSchema>;

export const Wave7CooldownListResponseSchema = z.object({
  now: z.number().int(),
  items: z.array(Wave7CooldownItemSchema),
});
export type Wave7CooldownListResponse = z.infer<typeof Wave7CooldownListResponseSchema>;

export const Wave7CooldownClearRequestSchema = z.object({
  cooldownId: Wave7CooldownIdSchema,
  requestId: z.string().min(8).max(64),
});
export type Wave7CooldownClearRequest = z.infer<typeof Wave7CooldownClearRequestSchema>;

export const Wave7CooldownClearResponseSchema = z.object({
  cleared: z.boolean(),
  cooldownId: Wave7CooldownIdSchema,
  goldConsume: z.number().int().min(0),
  inCd: z.boolean(),
  remainingSec: z.number().int().min(0),
  idempotent: z.boolean(),
});
export type Wave7CooldownClearResponse = z.infer<typeof Wave7CooldownClearResponseSchema>;
```

**`packages/shared/src/formulas/wave7-cooldown.ts`**（纯函数，无 DB 依赖，`// ref:` 指向真实表字段与原版 C# 行号）：

```ts
// ref: js-origin/source/Assembly-CSharp/ArenaUI.cs:923-924（Math.Ceiling(剩余秒/60) * cooldown.Template.gold_consume）
// ref: cooldowns.gold_consume / battle_cds.cd_time
export function computeCooldownClearGold(remainingSec: number, goldConsumePerMinute: number): number {
  if (remainingSec <= 0 || goldConsumePerMinute <= 0) return 0;
  return Math.ceil(remainingSec / 60) * Math.floor(goldConsumePerMinute);
}

export function sortCooldownTiersAsc<T extends { cd_time: number }>(rows: readonly T[]): T[] {
  return [...rows].sort((a, b) => a.cd_time - b.cd_time);
}

/** 连败达到 failThreshold 才触发冷却；第 failThreshold 次取第 0 档（10s），逐档递增，超过末档封顶。 */
export function computeFailCooldownSec(
  cdRows: readonly { cd_time: number }[],
  failCount: number,
  failThreshold: number,
): number {
  if (failThreshold <= 0 || failCount < failThreshold || cdRows.length === 0) return 0;
  const sorted = sortCooldownTiersAsc(cdRows);
  const idx = Math.min(sorted.length - 1, Math.max(0, failCount - failThreshold));
  return sorted[idx]!.cd_time;
}

/** 外部按指定档位索引取冷却秒数（用于附魔强化定档冷却）。 */
export function resolveCooldownTierSec(cdRows: readonly { cd_time: number }[], tierIndex: number): number {
  if (cdRows.length === 0) return 0;
  const sorted = sortCooldownTiersAsc(cdRows);
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.floor(tierIndex)));
  return sorted[idx]!.cd_time;
}
```

在 `packages/shared/src/index.ts` 追加：
```ts
export * from './schemas/wave7-cooldown.schema.js';
export * from './formulas/wave7-cooldown.js';
```

#### 6. 数据库 Schema 与建表代码 `apps/server/src/db/wave7-cooldown.schema.ts`

两张表完整 DDL（用 §1.1 的 `ensureWave7ModuleSchema`）与双方言 Drizzle 表对象（用 §1.2 模板）：

- `wave7_player_cooldowns`：
  - `player_id TEXT NOT NULL`
  - `scope TEXT NOT NULL DEFAULT 'ACCOUNT'`
  - `cooldown_id` `${big} NOT NULL`（值 1..6）
  - `sub_key TEXT NOT NULL DEFAULT ''`
  - `fail_count` `${big} NOT NULL DEFAULT 0`（存连败计数或强化连击计数）
  - `until_ms` `${big} NOT NULL DEFAULT 0`（冷却截止时间戳 ms，0 表示当前不在冷却）
  - `day_key TEXT NOT NULL DEFAULT ''`（`YYYY-MM-DD` 05:00 业务日键）
  - `updated_at` `${big} NOT NULL`
  - `PRIMARY KEY (player_id, scope, cooldown_id, sub_key)`
  - 索引 `idx_wave7_cd_until (until_ms)`
- `wave7_cooldown_clear_orders`（清 CD 幂等订单）：
  - `player_id TEXT NOT NULL`、`request_id TEXT NOT NULL`、`cooldown_id` `${big} NOT NULL`
  - `gold_consume` `${big} NOT NULL DEFAULT 0`、`result_json TEXT NOT NULL DEFAULT '{}'`
  - `created_at` `${big} NOT NULL`
  - `PRIMARY KEY (player_id, request_id)`

Drizzle 表对象命名 `wave7PlayerCooldowns`、`wave7CooldownClearOrders`，导出 `getWave7CooldownTables()`（按 `getActiveSchemaDialect()` 返回 sqlite 或 pg 表对象映射 `{ wave7PlayerCooldowns, wave7CooldownClearOrders }`）和 `ensureWave7CooldownSchema(handle)`（`moduleKey = 'wave7-cooldown'`）。
在 `backup-repository.ts` 的 `BACKUP_TABLE_EXCLUSIONS` 增加：
```ts
  wave7_player_cooldowns: '阶段7战斗冷却计时：回滚可抹除冷却绕过挑战间隔',
  wave7_cooldown_clear_orders: '阶段7冷却清除扣费订单：核销凭证不可随存档回滚',
```
（两表虽有 `playerId` 属性列，但因为有排除项，`consider` L199 会自动跳过它们。）

#### 7. Service 层 `apps/server/src/services/wave7-cooldowns.ts` 接口与核心实现要求

先定义种子 Zod 结构（模块内部 Schema）并用 §1.4 `loadWave7Seed(ctx.tables.dir, 'wave7-cooldowns.json', Wave7CooldownSeedSchema)` 加载。
**事务与 DB 访问**：所有对 `wave7_player_cooldowns` / `wave7_cooldown_clear_orders` 的读写统一通过传入的 `exec: DbExecutor`（路由层 `withTransaction(async (tx) => ...)` 中的 `tx`）+ `getWave7CooldownTables()` 执行 Drizzle 查询。为了让 `challengeArena`、`enchantEquipment` 等只拿到 `repos` 的函数内也能使用，查询构造器直接基于 `exec` 即可（`exec.select(...).from(...)`），不需要 `handle`；只有路由层开头的 `ensureWave7CooldownSchema(ctx.db)` 需要 `ctx.db`。

**必须实现的导出函数（精确签名）**：

1. `loadWave7CooldownConfig(tablesDir: string): Promise<Wave7CooldownConfig>`（读种子）。
2. `getWave7CooldownOverview(exec: DbExecutor, playerId: string, cfg: Wave7CooldownConfig, now: number): Promise<Wave7CooldownListResponse>`：
   - 查询该玩家所有行；对每行计算：`dayMatched = row.dayKey === getUtc8BusinessDayKey(now)`；`effectiveFailCount = dayMatched ? row.failCount : 0`；`remainingSec = row.untilMs > now ? Math.ceil((row.untilMs - now) / 1000) : 0`（注意向上取整秒，对齐 C# `int num = cooldown.time - Now` 倒计时显示）。
   - 输出 6 个 `cooldownId` 1..6 各一项（按 1..6 升序）：`goldConsume` 取配置真值（0/1/3），`clearable = goldConsume > 0`，`inCd = remainingSec > 0`，`clearGoldCost = computeCooldownClearGold(remainingSec, goldConsume)`，`failThreshold` 取 hooks 对应阈值（外部触发型填 0）。
   - 顺带把已过期或跨日的旧行做只读忽略即可（无需在 GET 里删除，下次写入时覆盖）。
3. `assertWave7CooldownReady(exec: DbExecutor, playerId: string, cooldownId: Wave7CooldownId, cfg: Wave7CooldownConfig, now: number): Promise<void>`：
   - 查 `(playerId, 'ACCOUNT', cooldownId, '')` 行；若存在且 `row.untilMs > now`：
     - `remainingSec = Math.ceil((row.untilMs - now) / 1000)`；
     - `goldConsume = cfg.cooldowns.find(c => c.idcooldown === cooldownId)?.gold_consume ?? 0`；
     - 拼接人类可读中文 message：
       - `cooldownId === 5` 用 `formatOriginalText(' {0}后可继续攻击复仇的魔王。'.trim(), formatDurationHms(remainingSec))`（即 `demon_cd` 模板）；
       - 其他用 `` `${cfg.cooldowns.find(...)?.desc ?? '玩法'}冷却中：还需等待 ${formatDurationHms(remainingSec)}` `` + （`goldConsume > 0` 时追加 `` `（可在右上角冷却栏花元宝立即清除）` ``）；
     - 抛 `appError('CONFLICT', message, { reason: 'COOLDOWN_ACTIVE', cooldownId, remainingSec, untilMs: row.untilMs, clearable: goldConsume > 0, clearGoldCost: computeCooldownClearGold(remainingSec, goldConsume) })`。
   - 未在冷却则正常返回不抛错。
4. `recordWave7CooldownOutcome(exec, playerId, cooldownId, outcome: { kind: 'FAIL' | 'WIN' | 'SUCCESS_OP' }, cfg, now): Promise<{ triggeredSec: number; failCount: number }>`：
   - `FAIL`：查旧行，`baseFail = (旧行 && 旧行.dayKey === todayKey) ? 旧行.failCount : 0`，`nextFail = baseFail + 1`；查 hooks 对应 `failThreshold`（无 `failThreshold` 的外部型直接返回 0）；`sec = computeFailCooldownSec(cfg.battleCds, nextFail, failThreshold)`；`untilMs = sec > 0 ? now + sec*1000 : 0`；upsert 行（`failCount=nextFail, dayKey=todayKey, untilMs, updatedAt=now`）返回 `{ triggeredSec: sec, failCount: nextFail }`。
   - `WIN`：删除该 `(playerId, 'ACCOUNT', cooldownId, '')` 行（清零连败与冷却），返回 `{ triggeredSec: 0, failCount: 0 }`。
   - `SUCCESS_OP`（仅用于 `enchant`）：查 hooks `enchant.successThreshold`、`cdTierIndex`；`nextCount = 当日计数 + 1`；若 `nextCount >= successThreshold`：触发 `sec = resolveCooldownTierSec(cfg.battleCds, cdTierIndex)`，将 `failCount` 重置为 `0`、`untilMs = now + sec*1000` 写回；否则只更新 `failCount = nextCount` 和 `dayKey`（保持 `untilMs=0`）。
5. `triggerExternalWave7Cooldown(exec, playerId, cooldownId, seconds, now): Promise<void>`：供 `T7-CLOSE` 的外部冷却（4/5 及其他）直接按秒数设置冷却（供钩子函数调用和单测验证 4/5 的冷却与不可清除逻辑）。
6. `clearWave7CooldownByGold(exec, repos, playerId, input: Wave7CooldownClearRequest, cfg, now): Promise<Wave7CooldownClearResponse>`：
   - 先查 `wave7_cooldown_clear_orders` 是否存在 `(player_id = playerId, request_id = input.requestId)`：存在则 `JSON.parse(row.result_json)` 返回并强制 `{ ...parsed, idempotent: true }`（**不扣费、不抛错**）。
   - 查当前冷却状态（若 `untilMs <= now` 视为无冷却）：若无冷却，构造结果 `{ cleared: false, cooldownId: input.cooldownId, goldConsume: 0, inCd: false, remainingSec: 0, idempotent: false }`，写订单表保存快照后返回。
   - 查 `cooldowns` 配置 `goldConsume`：若 `<= 0`，抛 `appError('PREREQUISITE_NOT_MET', '该冷却无法通过元宝清除，请等待自然恢复', { reason: 'COOLDOWN_NOT_CLEARABLE', cooldownId: input.cooldownId })`（抛错导致整个事务回滚，不写订单）。
   - 计算 `cost = computeCooldownClearGold(remainingSec, goldConsume)`；调 `await chargeGoldIdempotent(repos, playerId, cost, 'cooldown_clear', String(input.cooldownId), \`cd_clear:${playerId}:${input.requestId}\`, now)`（返回 `'duplicate'` 时说明同一幂等键已在扣费账本中存在但订单快照未建—— 为防这种极端半态，订单表 `request_id` 与扣费同事务提交，理论上不会不同步；若返回 `'duplicate'`，按幂等返回当前冷却已尝试清除结果且不重复扣费）。正常扣费成功后，把该冷却行 `until_ms` 更新为 `0`、`updated_at = now`（**保留 `fail_count` 不变**，符合原版清除逻辑！）。
   - 构造结果 `result = { cleared: true, cooldownId: input.cooldownId, goldConsume: cost, inCd: false, remainingSec: 0, idempotent: false }`，插入 `wave7_cooldown_clear_orders` 保存 `result_json = JSON.stringify(result)`，返回 `result`。

#### 8. REST 路由 `apps/server/src/routes/wave7-cooldowns.ts` 与挂载

- 导出 `export async function wave7CooldownsRoutes(app: FastifyInstance): Promise<void>`（签名参照 `routes/wp15-social.ts` 的路由插件写法，先 Read 该文件头部 20 行确认参数类型 `(app: FastifyInstance, opts?: ...)` 是否带 ctx—— 查看 `routes/index.ts` 里 `app.register(...)` 调用方式以及现有路由怎么拿 `ctx`（例如 `routes/wp15-social.ts` 可能接收 `{ ctx }` 或在插件内 `app.ctx`；**开工前 Read `apps/server/src/routes/index.ts` L40–100 与一个现有简单 route 文件前 40 行，完全照仓库真实路由插件签名写，不要凭空猜参数结构**！）。
- 端点（全部 `preHandler: requireAuth(ctx)` 鉴权，冷却接口对 Lv.1 开放查询，未在冷却时返回空冷却列表）：
  - `GET /cooldowns` → `ensureWave7CooldownSchema(ctx.db)` 后用 `ctx.db.db`（只读无需事务）调 `getWave7CooldownOverview`，返回 `Wave7CooldownListResponseSchema.parse(...)`。
  - `POST /cooldowns/clear` → `parseInput(Wave7CooldownClearRequestSchema, request.body)`；先 `await ensureWave7CooldownSchema(ctx.db)`；然后在 `ctx.db.withTransaction(async (tx) => clearWave7CooldownByGold(tx, createRepositories(tx), auth.playerId, body, cfg, ctx.now()))` 中执行；返回 `Wave7CooldownClearResponseSchema.parse(...)`。
- 在 `apps/server/src/routes/index.ts` 中 import 并注册（参照同文件其他 `await app.register(xxxRoutes)` 行，由 `app.ts` 自动加 `/api/v1` 前缀，所以路由内路径写 `/cooldowns` 和 `/cooldowns/clear`，完整外部 URL 是 `/api/v1/cooldowns`、`/api/v1/cooldowns/clear`）。

#### 9. 接入现有 4 个玩法的精确挂钩步骤（先备份原文件上下文、小步修改）

> **总则**：只加 `assertWave7CooldownReady` 前置拦截和 `recordWave7CooldownOutcome` 事后记录，**不修改任何旧接口的返回 JSON 结构、不修改旧 Zod Schema**；确保种子加载在事务外或事务内缓存（`loadWave7CooldownConfig(ctx.tables.dir)` 有 Promise 缓存，在事务外先 `const cdCfg = await loadWave7CooldownConfig(ctx.tables.dir);` 拿好再进事务，减少事务持有时间）。

1. **主线手动挑战 `POST /campaign/challenge`**（`apps/server/src/routes/campaign.ts` L151 起）：
   - 先 Read L150–165 与 L185–305，找到 handler 开头 `const now = ...`、`withTransaction` 块、`const won = battleReport.summary.winnerSide === 'PLAYER';`（L193）以及事务块 return 的位置。
   - 在 handler 开头（`parseInput` 后）：`await ensureWave7CooldownSchema(ctx.db);` 和 `const cdCfg = await loadWave7CooldownConfig(ctx.tables.dir);`（若 handler 本身不是 transaction 外异步作用域，放在 handler 函数体最外层）。
   - 在事务内 `const repos = createRepositories(tx)` 与玩家行锁获取之后、**扣体力与开始战斗之前**插入：
     `await assertWave7CooldownReady(tx, auth.playerId, 1, cdCfg, now);`
   - 在事务内计算出 `won` 之后、写进度/发奖事务提交之前（注意只在真实战斗分支触发，若 handler 内另有分支或提前 return，确保正常战斗路径到达）插入：
     `await recordWave7CooldownOutcome(tx, auth.playerId, 1, { kind: won ? 'WIN' : 'FAIL' }, cdCfg, now);`
   - `/campaign/sweep`（L305 扫荡）**不挂钩**（扫荡是已通关关卡，无失败概念；保持旧扫荡测试零影响）。
2. **竞技场挑战 `challengeArena`**（`apps/server/src/services/arena.ts:344`）：
   - 先 Read L344–460 找到参数签名（确认是否有 `now: number` 参数以及代表 `ctx.tables` 的 `tables: LoadedTables`）、函数内战斗胜负布尔变量（类似 `won` / `attackerWon`）以及函数结束位置。
   - 在函数体业务校验通过后、执行模拟战斗之前插入：`await assertWave7CooldownReady(<exec参数>, playerId, 3, await loadWave7CooldownConfig(tables.dir), now);`
     - 若 `challengeArena` 只有 `repos` 而没有 `exec`/`tx` 参数：查看 `repos` 对象上是否暴露底层 executor（许多仓库的 `Repositories` 持有内部 `exec` 属性但不导出类型；最稳妥的方式是**给 `challengeArena` 新增一个可选参数或在路由调用它的 handler 处挂钩**！**优先在调用 `challengeArena` 的路由 handler 里挂钩**：用 Grep 搜索 `challengeArena(` 找到 `routes/` 下的调用点（通常在 `routes/arena.ts` 或 `routes/phase5.ts`），路由 handler 里一定有 `ctx` 和 `tx`/`ctx.db.db` —— 在调用 `challengeArena` 前拦截 `assertWave7CooldownReady`，在拿到返回结果后根据返回里的胜负字段（Read `challengeArena` 返回类型确认字段名如 `won` 或 `report.summary.winnerSide`）调 `recordWave7CooldownOutcome`！**统一规定：4 个挂钩点全部优先在「路由 handler」的 `withTransaction` 块内、`tx` 句柄上执行**！这样 100% 拿到 `tx`、`ctx.db`、`ctx.tables`、`ctx.now()`，不需要改 service 函数签名、不会碰坏 service 层旧单测直接调用 service 的行为！**）。
   - **重大优化决策（照此执行）**：为避免给 `services/arena.ts`、`services/wp10-equipment-tech.ts` 修改签名导致其他直接调 service 的旧测试挂掉，**本卡所有拦截与记录统一挂在「路由 handler 层」**，使用 `tx`（或该路由已有事务句柄）：
     - 主线：`routes/campaign.ts` `/campaign/challenge`（L151 路由 handler 已有 `ctx.db.withTransaction`，在块内用 `tx` 插入）。
     - 竞技场：Grep `challengeArena(` 找到 `apps/server/src/routes/` 中的路由 handler（竞技场挑战 POST 路由），先 `Read` 确认该 handler 是否已有 `ctx.db.withTransaction`：有则在其 `tx` 内 `challengeArena` 调用前后插入；若没有事务包裹（直接 `await challengeArena(repos...)`），则用 `ctx.db.withTransaction(async (tx) => { ... })` 包裹「`assertWave7CooldownReady` + 原挑战调用 + `recordWave7CooldownOutcome`」，**确认 `challengeArena` 的第一个参数接受 Drizzle executor 类型**（通常 `repos` 由 `createRepositories(tx)` 生成即可传入），若因类型不兼容不能包进同一 `tx`，则在调用前用 `ctx.db.db` 做拦截检查、拿到战斗结果后用 `ctx.db.db` 记录（记录失败计数非扣费，串行更新在玩家自身操作下安全）。**改完必须跑该路由现有的全部竞技场测试确认无回归**。
     - 附魔强化：Grep `enchantEquipment(` 找到 `apps/server/src/routes/` 中的路由（如 `/equipment/:id/enchant`，见 BACKLOG L55 提到的 `/equipment/:id/enchant`），同样在路由层 `enchantEquipment` 调用前 `assertWave7CooldownReady(tx, playerId, 2, ...)`（注意：只有调用成功了才算 `SUCCESS_OP`，所以放在 `await enchantEquipment(...)` **成功返回之后**再调 `recordWave7CooldownOutcome(..., { kind: 'SUCCESS_OP' }, ...)`！如果这次操作刚好触发冷却，玩家本次强化已经成功落库了，返回成功结果，下一次强化才会被拦截 —— 这符合「强化后进入调息冷却」的语义！）。
     - 分组积分赛：Grep `challengePointRace(` 找到路由（`routes/wp13-guild-nation.ts` 中的 `POST /wp13/pointrace/challenge`），同样处理：调用前 `assertWave7CooldownReady`（cooldownId 6），拿到响应后根据响应/战报中的胜负字段判定 `won`（Read `challengePointRace` 返回结构确认布尔字段名）调 `recordWave7CooldownOutcome`（FAIL/WIN）。
   - 每次挂钩后**立即串行跑该路由对应的现有测试文件**（用 `Grep` 在 `apps/server/src/__tests__/` 中搜索对应 URL 字符串找到所有引用该接口的旧测试文件，全部跑一遍）。若旧测试因「固定时钟连败 3 次/连强 8 次」失败，严格按 §0.5 `CC-04` 流程只给该测试引入推进时钟变量，不放宽服务端规则。

#### 10. 前端实现（零黑话、可清除、双兜底入口）

**API 客户端 `apps/client/src/net/wave7-cooldowns-api.ts`**：
参照 `apps/client/src/net/wp15-social-api.ts` 的 `apiRequest` 与 schema 传参方式：
```ts
import { Wave7CooldownClearResponseSchema, Wave7CooldownListResponseSchema, type Wave7CooldownClearRequest } from '@js/shared';
// apiRequest 的导入路径参照 wp15-social-api.ts 顶部 import（如 import { apiRequest } from './http'; 保持一致）
```
导出 `wave7CooldownsApi.list()`（GET `/cooldowns`）与 `wave7CooldownsApi.clear(body: Wave7CooldownClearRequest)`（POST `/cooldowns/clear`）。

**UI 组件 `apps/client/src/ui/wave7/CooldownStatusWidget.tsx`**：
- 导出两个组件：
  1. `CooldownStatusPill`（常驻胶囊，放在 `Wave7aOverlays.tsx` 中渲染，自身内部判断当前是否处于主城/非全屏战斗场景 —— 简单做法：胶囊显示在右上角偏移区域 `fixed right-3 top-24 z-[60]`，仅当存在任意 `inCd === true` 的冷却项时才渲染，没有冷却时完全不渲染、不占位、不遮挡 UI！轮询：`useEffect` 每 15 秒拉一次 `list()`（在 `document.visibilityState === 'visible'` 时拉取，且组件卸载清理 `setInterval`；当有任何冷却项 `inCd` 时，本地用每秒定时器递减 `remainingSec` 实时显示 `MM:SS` 倒计时）。
  2. `CooldownPanelContent`（冷却详情列表，供胶囊点击展开的弹窗与菜单兜底「冷却状态」弹窗共用）：
     - 标题「战斗与玩法冷却」（不要出现内部英文 `cooldown` 或 `sub_id`）；
     - 6 行卡片（每行 `data-testid="cooldown-item-<cooldownId>"`）：显示 `desc` 中文名、当前状态（冷却中 `剩余 MM:SS` / 状态正常）、失败/连击计数（`累计计数 {failCount}`，对 `failThreshold > 0` 的项显示提示「连续失败达 {failThreshold} 次将触发冷却，每日 5:00 重置累计次数」）；
     - 操作按钮：`inCd && clearable` 时显示「花 {clearGoldCost} 元宝立即清除」（`data-testid="cooldown-clear-btn-<cooldownId>"`，`min-h-[44px]`），点击后调 `clear` 接口（自动生成 `requestId`），成功后 `pushToast({ tone: 'success', title: '冷却已清除', message: \`消耗 \${resp.goldConsume} 元宝\` })` 并重新拉取列表刷新玩家元宝数（调用现有 `usePlayerStore` 的刷新 snapshot 方法或触发全局余额刷新，参照其他元宝消费组件如 `PlayerMall` 成功后怎么刷新玩家货币）；
     - `inCd && !clearable`（id 4/5）时显示灰色提示「该冷却不可元宝清除，请稍候自然恢复」；未在冷却显示「可正常挑战」。

**菜单兜底入口 `Wave7aDockButtons.tsx`**（放在 `apps/client/src/ui/wave7/Wave7aDockButtons.tsx`）：
渲染在 `GameplayMenuDock.tsx` 抽屉列表底部（在 `GameplayMenuDock.tsx` 找到 `MORE_MENU.map(...)` 结束闭合标签位置，在其后加一行 `<Wave7aDockButtons />`），用简洁的分组标题「阶段 7 · 特色玩法」（标题随卡落地逐步加上「木人机关」「打坐冥想」，本卡先写「冷却状态」），按钮 `data-testid="wave7-dock-cooldowns"` 点击打开 `CooldownStatusWidget` 详情弹窗（可通过 `Wave7aOverlays` 内部的 zustand store 或直接 state 控制弹窗开关，把 store 写在 `apps/client/src/ui/wave7/wave7a-ui-store.ts` 新文件中供 `Wave7aDockButtons` 与 `Wave7aOverlays` 共用）。

#### 11. 先红后绿测试清单（必须全部编写并跑通）

**服务端 `apps/server/src/__tests__/wave7-cooldown.test.ts`**（测试顶部 `// ref:` 指向 `cooldowns.gold_consume`、`battle_cds.cd_time` 与 `ArenaUI.cs:923-924`）：
1. **种子真值核验**：加载 `wave7-cooldowns.json`，断言 `cooldowns` 6 行 `gold_consume` 分别为 `3,1,1,0,0,1`；`battle_cds` 15 行 `cd_time` 等于 `[10,20,30,40,50,60,120,180,300,600,900,1800,3600,5400,7200]`；`battle_cds.id` 首末为 21、35。
2. **费用公式边界**：`computeCooldownClearGold(10, 3) === 3`；`(60, 3) === 3`；`(61, 3) === 6`；`(120, 1) === 2`；`(121, 1) === 3`；`(0, 3) === 0`；`(60, 0) === 0`。
3. **连败阈值与阶梯**：阈值 3 时 `failCount` 1、2 不触发冷却（`inCd=false` 但仍累计 `failCount`），第 3 次失败 `inCd=true` 且 `remainingSec ≈ 10`（允许 1 秒误差或直接相等因 `ctx.now()` 固定），第 4 次失败触发 20 秒，第 20 次失败封顶 7200 秒。
4. **胜利清零连败**：连败 2 次后再胜利，再次失败时 `failCount` 从 1 重新计（不会立刻触发冷却）。
5. **每日 05:00 重置失败累计**：先制造 2 次连败（`now` 设为 UTC+8 04:50），然后把注入时钟推进到当日 UTC+8 05:01（跨 05:00），再失败 1 次时 `failCount` 应为 `1` 而非 `3`（不触发冷却）。测试用可控 `now` 变量注入 `buildApp({ now: () => currentNowMs, ... })`。
6. **冷却期间拦截主线手动挑战**：用真实测试武将阵容（先给玩家正常升级与配置阵容，或通过真实连败产生冷却 —— 也可以直接调导出钩子 `recordWave7CooldownOutcome` 制造第 3 连败后通过 HTTP 请求 `/api/v1/campaign/challenge`）断言 HTTP 409 `code='CONFLICT'`、`details.reason='COOLDOWN_ACTIVE'`、`details.remainingSec` 在预期范围，且响应不扣体力（挑战前体力与拒绝后体力相等！）。同时验证「只要清除了冷却或推进时钟超过 10 秒，就能再次正常发起战斗」。
7. **元宝清除成功与扣费**：给玩家真实元宝（通过测试环境充值/GM 元宝发放通道或 `applyRewards` 发 `GOLD`），先触发 `cooldownId=1` 冷却，调用 `POST /api/v1/cooldowns/clear`（`requestId` 长度 ≥8），断言返回 `cleared: true, goldConsume` 符合公式、元宝余额正好减少 `goldConsume`、冷却列表 `inCd=false`、`failCount` **保持不变**（原版只清冷却不清连败计数），再次发起挑战不再被冷却拦截。
8. **元宝不足拒绝**：把玩家元宝设为小于 `clearGoldCost`（注册新号默认元宝为 0 时直接测！新号元宝 0 天然不足），调清除接口断言 HTTP 400 `code='INSUFFICIENT_RESOURCES'`，且冷却仍在 `inCd=true`。
9. **不可清除类型拒绝（id 4/5）**：用 `triggerExternalWave7Cooldown` 给玩家设置 `cooldownId=4` 和 `5` 的 120 秒冷却（模拟外部触发源，测试真实冷却表读写与规则），调 `/cooldowns/clear` 断言 HTTP 400/403 `code='PREREQUISITE_NOT_MET'` 且元宝一分未扣、冷却仍存在；推进时钟 121 秒后冷却自动消失。
10. **清 CD 幂等重放不重复扣费**：用同一个 `requestId` 连续 POST `/cooldowns/clear` 两次（或并发 `Promise.all` 发两次），断言两次 HTTP 200，第二次响应 `idempotent === true`、两次返回的 `goldConsume` 相同，玩家元宝只扣了一次！
11. **不同冷却类型互不干扰**：玩家有 `cooldownId=3` 竞技场冷却时，`cooldownId=1` 主线列表项 `inCd=false`（互不串台）。
12. **附魔 `SUCCESS_INTERVAL` 阈值验证**：单测 `recordWave7CooldownOutcome` 以 `SUCCESS_OP` 连续调用 7 次断言未触发冷却（`triggeredSec=0`），第 8 次调用后触发 10 秒冷却且计数清零；冷却中 `assertWave7CooldownReady(..., 2, ...)` 抛错。

**前端 `apps/client/src/__tests__/wave7-cooldown-ui.test.tsx`**（真实渲染交互测试，mock 网络层响应，禁止 `readFileSync` 断言源码）：
13. 初始无冷却时不渲染浮动冷却胶囊（`queryByTestId('cooldown-status-pill')` 为 null）。
14. 渲染有 2 项冷却的数据后，胶囊显示中文与倒计时；点击胶囊打开冷却详情弹窗，点击某可清项的「花 X 元宝立即清除」按钮，断言调用了清除接口（参数含正确 `cooldownId` 与非空 `requestId`）并出现成功 toast、列表刷新为已清除状态。
15. 不可清除项（协助降妖 / 魔王的逆袭）在弹窗中显示「该冷却不可元宝清除」且不显示清除按钮。

**必须回归运行的旧测试文件（修改 4 个挂钩点后全跑）**：
- 先 Grep 定位引用 `/campaign/challenge`、`challengeArena`、`enchantEquipment`（或 `/enchant`）、`challengePointRace`（或 `/pointrace/challenge`）的全部 `apps/server/src/__tests__/*.ts` 文件，逐一运行；
- 必跑：`wave-6-foundation.test.ts`、`backup-coverage.test.ts`。

#### 12. 执行步骤 Checklist（严格按顺序打勾）

- [ ] Step 1：确认 `main` HEAD（记录 commit），创建分支与 worktree：`git worktree add E:\google\workspace\js\worktrees\phase-7a -b feat/phase-7a-runtime main`（在 `E:\google\workspace\js\js-next` 目录执行），进入 worktree 跑 `pnpm install --frozen-lockfile`。
- [ ] Step 2：按附录 A 落盘并运行 `emit-wave7-seeds.mjs`（本卡只用到其中 `wave7-cooldowns.json`，脚本会生成全部种子但其余任务卡后续各自认领使用，本卡只提交 `wave7-cooldowns.json`！**提交时注意 `git add data/tables/seed/wave7-cooldowns.json` 精确添加本卡文件，不要把其他波次的种子误提交进本卡**，或在导出脚本中加 `--only` 参数只生成指定文件—— 本任务单在附录 A 脚本中内置 `--only=<文件名>` 过滤参数，推荐用 `node scripts/extract/emit-wave7-seeds.mjs --only=wave7-cooldowns.json` 只生成当前卡文件！）。
- [ ] Step 3：落盘 `wave7-cooldown.schema.ts` 与 `wave7-cooldown.ts`（含 shared index 导出），编写测试文件中的**纯公式与 Schema 测试**先跑，确认正常通过（纯公式）+ 编写 service/route 测试在文件不存在时报错/失败（RED 证据截图或日志）。
- [ ] Step 4：实现 `wave7-ddl.ts`（若 `T7-00-01` 未合入则按 §1.1 落盘）、`wave7-cooldown.schema.ts`、`wave7-cooldowns.ts`（service）、`routes/wave7-cooldowns.ts` 与 `routes/index.ts` 注册、`backup-repository.ts` 排除项。
- [ ] Step 5：运行 `pnpm --filter @js/server exec vitest run --maxWorkers=10 src/__tests__/wave7-cooldown.test.ts` 直至 12 条全绿；跑 `pnpm --filter @js/server exec tsc -p tsconfig.json --noEmit` 与 shared tsc 转绿。
- [ ] Step 6：按 §7.9 依次给 4 个路由接入冷却拦截与记录，每接一处跑一遍该处现有路由测试（必要时按 `CC-04` 推进时钟并注明依据）。跑 `wave-6-foundation.test.ts` 与 `backup-coverage.test.ts` 确认绿。
- [ ] Step 7：实现前端 `wave7-cooldowns-api.ts`、`wave7a-ui-store.ts`、`CooldownStatusWidget.tsx`、`Wave7aDockButtons.tsx`、`Wave7aOverlays.tsx`，在 `HudRoot.tsx` 和 `GameplayMenuDock.tsx` 挂载；先写前端测试（RED）再实现（GREEN）；跑 `check:webview-css` 与 client `tsc`。
- [ ] Step 8：跑 server 与 client 受影响测试包全量（串行 `vitest run --maxWorkers=10`），全部全绿。
- [ ] Step 9：本地提交：`git add <精确文件列表>`（禁止 `git add -A` 乱加临时文件），执行 `git commit -m "feat(phase7-cd): implement battle cooldown ledger, tiers and gold clear"`。

#### 13. MuMu + PG16 真机验收标准（DoD）

1. 用 PG16 模式启动后端（`DB_DIALECT=postgres`），连 MuMu `com.jiangshen.game` 登录测试号。
2. 确认玩家无冷却时，右上角没有多余冷却胶囊；打开玩法抽屉看到「冷却状态」按钮，点击弹出「战斗与玩法冷却」6 行面板，无英文内部字段名与控制码。
3. 主线连续挑战一个高难度打不过的关卡（或用低战力阵容挑战高关卡）3 次失败，第 3 次失败后收到提示「战斗冷却中…（可在右上角冷却栏花元宝立即清除）」，右上角出现冷却胶囊倒计时。
4. 冷却倒计时未结束时点「征战」进攻按钮，被拦截且体力不减少；点右上角胶囊展开详情，点「花 3 元宝立即清除」（剩余 <60s 时），提示清除成功、元宝扣 3，立即再次点进攻**可以正常进入战斗**。
5. 若账号有「协助降妖/魔王的逆袭」外部冷却（可在收口后验证），面板显示「该冷却不可元宝清除」，点击无清除按钮。

---

---

### `T7-A3` 42 打坐冥想（主城挂机经验气泡）落地任务卡

#### 1. 基本信息、隔离声明与文件清单
- **对应 BACKLOG 编号**：42「42 打坐冥想（气泡式）」；原版 UI：`MeditationUI.cs`（151 行全文已逐行精读核实）。
- **与 WP9 府邸冥想的严格隔离（铁律，违者一票否决）**：
  - 现有 WP9「府邸冥想」（`wp9`、`player_meditation` 表、`services` 中 `meditation`/`lastClaimAt` 字段、Lv.20 建筑解锁、领取发放 `HERO_EXP` 武将经验）是 ROADMAP 已封版的府邸建筑玩法，**本卡一行代码、一个字段都不改它**。
  - 本卡实现的是**主城场景挂机打坐经验气泡**：解锁等级 **Lv.1**（原版 `MainUI.cs:2753-2757` `_meditation()` → `MeditationUI.StartMeditation` → `Global.character_.checkUI(1u)`，主城门派/主城功能 id=1 基础功能），发奖为**主公经验 `PLAYER_EXP` + 所有上阵武将经验 `HERO_EXP`**（对应原版 `addExp(exp, bGeneral: true)` 同时给主角与上阵武将加经验，`MeditationUI.cs:117`）。
- **门禁等级**：主公 Lv.1（`userOpenLevel = 1`，所有已登录玩家均可使用；只用 `requireAuth(ctx)`，不加新 `GAMEPLAY_FEATURE_KEYS` 键）。
- **数据库表**：新建独立表 `wave7_idle_meditation`（与 `player_meditation` 完全无关；加入 `BACKUP_TABLE_EXCLUSIONS` 防止回档重置计时重刷经验）。

**新建文件（8 个）**：
1. `data/tables/seed/wave7-meditation.json`（由附录 A `--only=wave7-meditation.json` 生成）
2. `packages/shared/src/schemas/wave7-meditation.schema.ts`（响应与状态 Zod Schema + 纯计算类型）
3. `packages/shared/src/formulas/wave7-meditation.ts`（纯函数：VIP 封顶、分钟经验计算、气泡可见性判定、倒计时）
4. `apps/server/src/db/wave7-idle-meditation.schema.ts`
5. `apps/server/src/services/idle-meditation.ts`
6. `apps/server/src/routes/idle-meditation.ts`
7. `apps/server/src/__tests__/wave7-meditation.test.ts`
8. 前端 3 个文件：
   - `apps/client/src/net/wave7-meditation-api.ts`
   - `apps/client/src/ui/wave7/MeditationBubbleHost.tsx`（含主城右下角挂机气泡、手动冥想面板弹窗、经验领取飘字与 120s 无操作自动开始计时器）
   - `apps/client/src/__tests__/wave7-meditation-ui.test.tsx`

**修改既有文件（每处仅加几行）**：
- `packages/shared/src/index.ts`：追加 schema 与 formula 两行导出；
- `apps/server/src/routes/index.ts`：注册 `idleMeditationRoutes`；
- `apps/server/src/db/backup-repository.ts`：把 `wave7_idle_meditation` 加入 `BACKUP_TABLE_EXCLUSIONS`；
- `apps/client/src/ui/wave7/Wave7aOverlays.tsx`：渲染 `<MeditationBubbleHost />`（**不要包在 Lv.30 的 FeatureGate 里**，因为它 Lv.1 开放）；
- `apps/client/src/ui/wave7/Wave7aDockButtons.tsx`：补「打坐冥想」按钮（`data-testid="wave7-dock-meditation"`）点击打开手动冥想面板。

#### 2. 原版真源与证据（全部逐行核实）

1. **配置表 `meditation_exps`**（`DBProtoLoader` 键 `meditation_exp`，查表键为玩家主公等级 `Global.character_.level`）：
   - 共 **110 行**，`id = 1..110`，`exp` 字段 = **`150 + id`**（151..260）—— 已通过 `clean_device` 验证全部 110 行 `exp == 150 + id`（TwosComplement 不翻倍，`id=30` 时 `exp=180`，`id=60` 时 `exp=210`，`id=110` 时 `exp=260`）。
   - 表中 `id` 对应**玩家当前主公等级**（`MeditationUI.cs:72,95`：`Global.getTemplate("meditation_exp", (uint)Global.character_.level).exp`）；若玩家等级超出 110（js-next 等级上限可达 120），取最高可用档 `id=110` 的 `exp`（或线性延伸 `150 + level`，拍板**查表不超过最大 `id`，超过 110 级按最高档 `exp=260` 计**，并在代码注释写明对原版 `getTemplate` 缺失的保护）。
2. **经验与时间封顶公式**（`MeditationUI.cs:63-74` 与 `86-97` 原文）：
   - `num = (int)(TimeUtil.Now - Global.character_.meditation_start)`（已挂机秒数，向下取整）；
   - 若 `VIPLEVEL < 2 && num > 28800` → `num = 28800`（**VIP0/VIP1 封顶 8 小时 = 28,800 秒**）；
   - 若 `VIPLEVEL >= 2 && num > 86400` → `num = 86400`（**VIP2 及以上封顶 24 小时 = 86,400 秒**）；
   - 可领取经验 `num2 = perMinuteExp * (num / 60)`（**`num / 60` 为整数除法向下取整**，未满 60 秒部分不计经验，经验只在整分钟边界增长！）；
   - 气泡 UI 两行文字：第一行黄色显示 `` `${num2}${medExpText}` ``（`med_exp` 即 `texts` id=568，原文为 `'  经验'`，所以显示如 `180  经验`）；第二行绿色显示 `Global.getStringTime(num)`（格式化累计时长，如 `02:15` 或 `12:00:00`）。
3. **自动开始与气泡弹出时机**（`RootUI.cs:736-760` + `MeditationUI.cs:25-44, 133-150` 原文）：
   - **无操作 120 秒自动开始**（`RootUI.cs:736-751`）：`med_countdown` 计时器每次玩家按下鼠标/触屏点击时重置为 `120f`（120 秒），无输入时逐秒递减；当服务端状态 `meditation_start == 0`（未在打坐）且倒计时 `< 0` 时，客户端自动调用 `StartMeditation(showui: false)` 并把倒计时重置回 `120f`。
   - **服务端 Start（cmd 348，`0x15c`）**：`CSMeditationStart_0x15c`（无字段）→ `SCMeditationStart_0x15c { med_starts: uint }`（tag 1，服务端秒级时间戳）。原版语义：若尚未开始（`meditation_start == 0`）则服务端记录开始时刻并返回；若已在打坐中则返回当前已生效的 `med_starts`（**重复 Start 不重置已累计时间**）。客户端收到后设 `meditation_start = med_starts` 并调 `SubLoading(showui)`。
   - **气泡自动显示条件**（`MeditationUI.cs:25-43` `SubLoading(showui)`）：
     - 当前不处于 `Brawl`（乱斗）或 `SealDevil`（封魔）场景、不在场景切屏/全屏战斗进行中；
     - 满足 `showui == true`（手动点开冥想功能时立即显示面板）**或** `Now - meditation_start >= 60`（**已累计满 60 秒**）时，显示右下角气泡。
   - **手动开启入口 `_meditation()`**（`MainUI.cs:2753-2757`）：点击主城冥想入口时调用 `StartMeditation(showui: true)` → 发 348 Start（服务端若未开始则立刻开始计时，已开始则不变），随后 `SubLoading(true)` 立即弹出气泡窗口展示当前累计时长与经验（哪怕只过了 0 秒也立即弹出，供玩家查看）。
4. **领取经验规则**（`MeditationUI.cs:58-62, 101-126` 原文）：
   - 点击气泡本身（整个气泡就是一个大按钮 `b_med.Button`）或气泡面板按钮 → 发 cmd **347**（`0x15b`）`CSMeditationEnd_0x15b`（无字段，发送时回调参数为 `null`，由 `sc_getexp` 接收）；
   - `SCMeditationEnd_0x15b { exp: uint }`（tag 1）回包处理（L114–125）：
     - `if (exp != 0) { Global.character_.addExp((int)exp, bGeneral: true); _drawBubble(exp, ..., _iconExp, ...); }`（若 `exp > 0`，给主公加上述经验并**同步给所有上阵武将加同量经验**，弹出经验图标 + 数值气泡飘字）；
     - **`Global.character_.meditation_start = 0u; toshow = false; Hide();`**（无论 `exp` 是否为 0，本次领取结束都会把计时器清零并关闭气泡；此后回到 `RootUI` 主循环重新进行 120 秒无操作倒计时，120 秒无操作后自动开启下一轮打坐！）。
   - **服务端扣费/消耗**：**零元宝、零铜钱、零体力消耗**，纯免费在线挂机福利。

#### 3. 落地规则汇总表（代码直接按此执行）

| 规则项 | 值与说明 | 来源 |
| --- | --- | --- |
| 解锁等级 | 主公 Lv.1（`userOpenLevel` 配置 1） | `MeditationUI.cs:135` `checkUI(1u)` |
| 每分钟经验 | `meditationExps` 中 `id == player.level` 行的 `exp`（= `150 + id`），超过 110 级取 `exp` 最大值档（260） | `meditation_exps` 表 + `MeditationUI.cs:72` |
| VIP 计时封顶 | `vipLevel < 2`（配置 `vipThreshold`）封顶 `vipBelowCapSec = 28800` 秒（8h）；否则封顶 `vipAtOrAboveCapSec = 86400` 秒（24h） | `MeditationUI.cs:64-71` |
| 自动开始等待 | 玩家在主城**无指针/点击操作满 120 秒**且当前未在计时，自动调 `/start` 开始计时 | `RootUI.cs:736-750`（120s） |
| 气泡自动弹出 | 已在计时中，且已挂机满 `bubbleShowAfterSec = 60` 秒，且当前**不在全屏战斗回放中**（`useSpectateStore` 未打开/未播放）→ 自动显示右下角气泡；玩家点击屏幕任何位置进行其他操作时，气泡可最小化为小图标或保持悬浮不挡按钮（原版在非打坐场景只弹一次、点击领取后关闭；我们设定：挂机满 60 秒且玩家回到主城界面可见时显示悬浮气泡，若玩家手动收起可点「最小化」图标，5 秒后或下次满分钟再提示） | `MeditationUI.cs:31-42`（`Brawl`/`SealDevil` 与战斗判断映射为 js-next 战斗回放中不弹） |
| 手动打开气泡面板 | 点击菜单/抽屉「打坐冥想」按钮：立即调 `/start`（未计时则启动计时、已计时则保留原计时）并打开气泡面板显示当前秒数与经验 | `MainUI.cs:2753-2757` `showui: true` |
| 点击领取 | 调 `/claim`：按当前时刻与 VIP 上限结算 `exp = perMinuteExp * floor(effectiveSec / 60)`；`exp > 0` 时发 `PLAYER_EXP` 与 `HERO_EXP` 各 `exp`；**无论 `exp` 是否为 0，领取成功后都把 `meditation_start_ms` 清零（结束本轮计时）**，前端关闭气泡并重置本地 120s 无操作计时器 | `MeditationUI.cs:115-125` |
| 并发与防重 | `/claim` 必须在 `ctx.db.withTransaction` 内先锁玩家行（`repos.players.findByIdForUpdate(playerId)`）再读 `wave7_idle_meditation` 行，同一事务内结算经验、清零 `meditation_start_ms`；两个并发请求只有一个能读到非 0 计时，第二个进入时 `meditation_start_ms` 已为 0 返回 `exp: 0` 且**不重复发经验**（数据库行锁天然幂等，不需要额外 `requestId` 表！） | 事务行锁原子保证 |

#### 4. 数据库与共享公式代码

**表 `wave7_idle_meditation` DDL**（在 `apps/server/src/db/wave7-idle-meditation.schema.ts` 中定义并用 §1.1 ensure，`moduleKey = 'wave7-idle-meditation'`）：

```sql
CREATE TABLE IF NOT EXISTS wave7_idle_meditation (
  player_id TEXT NOT NULL PRIMARY KEY,
  meditation_start_ms BIGINT NOT NULL DEFAULT 0,   -- 用 ${big} 占位，切勿写死 BIGINT 给 SQLite（SQLite 兼容 BIGINT 也可，但统一用 ${big}）
  last_claim_at_ms BIGINT NOT NULL DEFAULT 0,      -- 同样用 ${big}
  total_claimed_exp BIGINT NOT NULL DEFAULT 0,     -- 累计领取统计（用 ${big}）
  updated_at BIGINT NOT NULL                       -- 用 ${big}
)
```
（正式代码用模板字符串 `` `CREATE TABLE IF NOT EXISTS wave7_idle_meditation (player_id TEXT NOT NULL PRIMARY KEY, meditation_start_ms ${big} NOT NULL DEFAULT 0, last_claim_at_ms ${big} NOT NULL DEFAULT 0, total_claimed_exp ${big} NOT NULL DEFAULT 0, updated_at ${big} NOT NULL)` `` 生成。）
Drizzle 双方言表对象 `wave7IdleMeditation`（字段 camelCase：`playerId, meditationStartMs, lastClaimAtMs, totalClaimedExp, updatedAt`），导出 `getWave7IdleMeditationTables()` 与 `ensureWave7IdleMeditationSchema(handle)`。`BACKUP_TABLE_EXCLUSIONS` 追加 `'wave7_idle_meditation': '阶段7挂机冥想计时器，防止回档重置计时或重刷经验'`。

**共享纯公式 `packages/shared/src/formulas/wave7-meditation.ts`（完整代码）**：

```ts
// ref: js-origin/source/Assembly-CSharp/MeditationUI.cs:63-74（VIP封顶 + exp*(num/60)）
export interface MeditationRuleConfig {
  readonly vipThreshold: number;
  readonly vipBelowCapSec: number;
  readonly vipAtOrAboveCapSec: number;
  readonly bubbleShowAfterSec: number;
}

export function getMeditationCapSec(vipLevel: number, cfg: MeditationRuleConfig): number {
  return vipLevel < cfg.vipThreshold ? cfg.vipBelowCapSec : cfg.vipAtOrAboveCapSec;
}

export function getEffectiveMeditationSeconds(meditationStartMs: number, nowMs: number, vipLevel: number, cfg: MeditationRuleConfig): number {
  if (meditationStartMs <= 0) return 0;
  const rawSec = Math.max(0, Math.floor((nowMs - meditationStartMs) / 1000));
  return Math.min(rawSec, getMeditationCapSec(vipLevel, cfg));
}

/** 每分钟 exp * 完整分钟数（MeditationUI.cs:72 exp * (num / 60)） */
export function computeMeditationExp(effectiveSec: number, perMinuteExp: number): number {
  const mins = Math.max(0, Math.floor(effectiveSec / 60));
  return Math.max(0, Math.floor(perMinuteExp)) * mins;
}

/** 查表得每分钟经验：按玩家当前 level 取 meditationExps 中 id == level 的行；无精确行时取 id <= level 的最大行。 */
export function resolveMeditationPerMinuteExp(level: number, rows: readonly { id: number; exp: number }[]): number {
  if (!rows || rows.length === 0) return 0;
  const lv = Math.max(1, Math.floor(level));
  const sorted = [...rows].sort((a, b) => a.id - b.id);
  const exact = sorted.find((r) => r.id === lv);
  if (exact) return exact.exp;
  let best = sorted[0]!.exp;
  for (const r of sorted) {
    if (r.id <= lv) best = r.exp;
    else break;
  }
  return best;
}
```

**共享 Schema `packages/shared/src/schemas/wave7-meditation.schema.ts`**：

```ts
import { z } from 'zod';

export const MeditationStateResponseSchema = z.object({
  now: z.number().int(),
  active: z.boolean(),
  meditationStartMs: z.number().int().min(0),
  effectiveSec: z.number().int().min(0),
  cappedSec: z.number().int().min(0),
  isCapped: z.boolean(),
  minutesCompleted: z.number().int().min(0),
  perMinuteExp: z.number().int().min(0),
  claimableExp: z.number().int().min(0),
  bubbleReady: z.boolean(),
  idleAutoStartSec: z.number().int().min(1),
  bubbleShowAfterSec: z.number().int().min(1),
});
export type MeditationStateResponse = z.infer<typeof MeditationStateResponseSchema>;

export const MeditationClaimResponseSchema = z.object({
  exp: z.number().int().min(0),
  meditationStartMs: z.literal(0),
  playerLevel: z.number().int().min(1),
  playerExp: z.number().int().min(0),
});
export type MeditationClaimResponse = z.infer<typeof MeditationClaimResponseSchema>;
```

在 `packages/shared/src/index.ts` 导出这两个文件。

#### 5. Service `apps/server/src/services/idle-meditation.ts` 精确规格

所有函数操作 DB 时统一接收 `exec: DbExecutor`（事务句柄 `tx` 或只读 `ctx.db.db`）与 `repos: Repositories`（由 `createRepositories(tx)` 创建以保证同库同事务）。种子用 `loadWave7Seed(tables.dir, 'wave7-meditation.json', Wave7MeditationSeedSchema)` 加载（Zod 校验 `meditationExps` 长度 110 且 `rules.vipThreshold` 等数值存在）。

1. `getMeditationState(exec, playerId, cfg, nowMs): Promise<MeditationStateResponse>`：
   - 查玩家行拿 `level` 与 `vipLevel`（若玩家不存在抛 `appError('NOT_FOUND', '玩家不存在')`）；
   - 查 `wave7_idle_meditation` 行：`meditationStartMs = row?.meditationStartMs ?? 0`（若 `meditationStartMs > nowMs`（时钟回拨异常）视为 `0`）；
   - 计算 `active = meditationStartMs > 0`、`effectiveSec = getEffectiveMeditationSeconds(...)`、`cappedSec = getMeditationCapSec(vipLevel, cfg.rules)`、`isCapped = active && effectiveSec >= cappedSec`、`minutesCompleted = Math.floor(effectiveSec / 60)`、`perMinuteExp = resolveMeditationPerMinuteExp(player.level, cfg.meditationExps)`、`claimableExp = computeMeditationExp(effectiveSec, perMinuteExp)`；
   - `bubbleReady = active && effectiveSec >= cfg.rules.bubbleShowAfterSec`（满 60 秒可自动冒泡）。
2. `startMeditation(exec, playerId, cfg, nowMs): Promise<MeditationStateResponse>`：
   - 先读玩家 `level`；查现有行；若 `row && row.meditationStartMs > 0`（已在计时）→ **不修改 `meditationStartMs`**，直接返回最新状态（幂等 Start）；
   - 否则 upsert 行：`meditationStartMs = nowMs`（保留首次毫秒级时间戳，让前端倒计时更顺滑，公式按 ms 算等价于原版秒级 `TimeUtil.Now - meditation_start`）、`updatedAt = nowMs`（其余字段不存在则给默认 0），返回最新状态。
3. `claimMeditation(exec, repos, tables, playerId, cfg, nowMs): Promise<MeditationClaimResponse>`（**必须在 `ctx.db.withTransaction` 事务内执行，且第一行锁玩家行 `await repos.players.findByIdForUpdate(playerId)`**）：
   - 查 `wave7_idle_meditation` 行；若 `!row || row.meditationStartMs <= 0`（未在计时）：直接返回 `{ exp: 0, meditationStartMs: 0, playerLevel: player.level, playerExp: player.exp }`（不写任何奖励、不报错）。
   - 计算 `effectiveSec`、`perMinuteExp`（按领取前玩家当前等级）、`exp = computeMeditationExp(effectiveSec, perMinuteExp)`；
   - 若 `exp > 0`：调 `await applyRewards(repos, tables, playerId, [{ type: 'PLAYER_EXP', amount: exp }, { type: 'HERO_EXP', amount: exp }], nowMs)`（`PLAYER_EXP` 给主公加经验并按 `exp_require_character` 自动升级，`HERO_EXP` 自动给所有上阵武将加同量经验，100% 还原原版 `addExp(exp, bGeneral: true)`！）；
   - 更新该行：`meditationStartMs: 0`、`lastClaimAtMs: nowMs`、`totalClaimedExp: row.totalClaimedExp + exp`、`updatedAt: nowMs`；
   - 重新读 `player` 最新行（拿升级后的 `level` 与 `exp`），返回 `{ exp, meditationStartMs: 0, playerLevel: updatedPlayer.level, playerExp: updatedPlayer.exp }`。

#### 6. REST 路由 `apps/server/src/routes/idle-meditation.ts`

路由内路径与外部完整路径（含 `/api/v1` 前缀）：
1. `GET /idle-meditation/state`（外部 `/api/v1/idle-meditation/state`）：`preHandler: requireAuth(ctx)`；事务外 `ctx.db.db` 读（或直接包一个只读事务，统一用 `ctx.db.withTransaction` 也可，推荐只读直接 `ctx.db.db`）→ `getMeditationState` → `MeditationStateResponseSchema.parse` 返回。
2. `POST /idle-meditation/start`（外部 `/api/v1/idle-meditation/start`）：`preHandler: requireAuth(ctx)`；`ctx.db.withTransaction(async (tx) => startMeditation(tx, auth.playerId, cfg, ctx.now()))`（`repos` 不需要开额外事务，内部 upsert 安全）→ Schema parse 返回。
3. `POST /idle-meditation/claim`（外部 `/api/v1/idle-meditation/claim`）：`preHandler: requireAuth(ctx)`；`ctx.db.withTransaction(async (tx) => claimMeditation(tx, createRepositories(tx), ctx.tables, auth.playerId, cfg, ctx.now()))` → `MeditationClaimResponseSchema.parse` 返回。

注意：每个 handler 开头先 `await ensureWave7IdleMeditationSchema(ctx.db)`，保证表已幂等建好（不会因未跑 migration 报「表不存在」）。

#### 7. 前端交互与组件实现 `MeditationBubbleHost.tsx`

为了还原原版「挂机计时 + 点击气泡领经验」并在 MuMu 上稳定验收（MuMu 不可能干等 60 秒才能验收？—— 60 秒真机等 1 分钟完全可以接受！而且我们还提供手动入口立即查看累计面板，体验顺畅）：

- **本地状态与计时逻辑**（组件挂载在 `<Wave7aOverlays />` 内，只有玩家已登录进入主城/非战斗场景时才激活逻辑 —— 获取登录态方式：用现有玩家 store（如 `usePlayerStore` 读取当前玩家 ID 或昵称是否非空，参照 `HudRoot.tsx` 如何判断已登录显示 HUD）与 `useSpectateStore` 判断当前是否正在播放全屏战斗回放）：
  - 首次挂载后拉一次 `GET /idle-meditation/state` 获取服务端 `active / meditationStartMs / effectiveSec`，并在每次领取、手动开始、以及每 15 秒（`clientPollIntervalSec = 15`）同步一次服务端状态，其余每秒用本地 `setInterval(1000)` 在 `meditationStartMs + localOffset` 基础上 +1 秒平滑走字（每次拉取服务端 `effectiveSec` 时校准本地计时偏差，防止前端计时漂移）。
- **120 秒无操作自动开始**（对齐 `RootUI.cs:736-750`）：
  - 维护一个 ref `lastActivityAtRef = useRef<number>(Date.now())`；在 `window` 上监听 `'pointerdown'`（或 `'mousedown'` + `'touchstart'`）事件把 `lastActivityAtRef.current = Date.now()`（同时如果当前气泡因手动点击已显示，不强制关，避免误关）；
  - 每秒检查：若当前**未在计时**（`!active`）且处于可挂机界面（非全屏战斗回放中、无全屏阻塞弹窗打开 —— 检查 `useUiStore.getState().modalStack.length === 0`（先 Read `ui-store.ts` 确认弹窗栈字段名是 `modalStack` 还是 `modals`，按实际字段名写）且 `!spectating`），并且 `Date.now() - lastActivityAtRef.current >= idleAutoStartSec * 1000`（120,000ms）：
    - 调 `POST /idle-meditation/start` 开始计时，成功后更新本地 `state`（`active = true`），并重置 `lastActivityAtRef.current = Date.now()`（对齐原版 `med_countdown = 120f` 重置逻辑，防止开始后又立刻重发 Start）。已开始计时后这个自动 Start 分支自然不再触发（因 `!active` 条件不满足），直到领取清零后重新等 120 秒无操作再自动开始！
- **气泡显示条件**（对齐 `SubLoading`）：
  - 自动气泡：当 `state.active && localElapsedSec >= state.bubbleShowAfterSec && !isSpectating` 且玩家没有被其他全屏 modal 遮挡（当 `modalStack` 非空时可隐藏气泡避免盖在 modal 上，或者浮层 z-index 低于 modal 用 `z-[50]` —— 用 `z-[50]` 让它低于 `Wave7Dialog` 的 `z-[120]` 与 modal，不会挡住弹窗！）时，在屏幕右下角渲染挂机气泡按钮；
  - 手动打开面板：点击抽屉菜单「打坐冥想」（`Wave7aDockButtons` 调用 `useWave7aUiStore` 的 `openMeditationManual()`）时，立即调 `/start` 成功后把 `manualPanelOpen` 设为 `true`，直接渲染气泡面板（即使未满 60 秒也立即打开显示「已累计 00:12 · 当前可领 0 经验」，提示「挂机每满 1 分钟结算一次经验，累计越久经验越多，VIP2 以下最多累计 8 小时，VIP2 及以上最多累计 24 小时」）。
- **气泡外观与点击**（`data-testid` 固定）：
  - 容器 `data-testid="meditation-bubble"`（`min-h-[64px] min-w-[168px]`，圆角金色描边卡片，半透明深色底不刺眼）：
    - 第一行黄色大字（`text-gold-100`）：`{claimableExp}` + `  经验`（`data-testid="meditation-bubble-exp"`）；
    - 第二行绿色小字（`text-emerald-300`）：已挂机格式化时长（如 `02:15` 或 `08:00:00` 用 `formatDurationHms` 统一显示 `HH:MM:SS` 或 `MM:SS`）+ 小字「点击领取」；
    - 右上角一个小的收起/关闭图标按钮（`data-testid="meditation-bubble-minimize"`，`min-h-[44px]` 实际点击区域放大到 ≥44px 或放在旁边）用于暂时收起气泡 30 秒（不领经验、不清计时），避免遮挡主城右下按钮；30 秒后若仍满 60s 自动恢复显示。
  - 点击气泡主体 → 调 `POST /idle-meditation/claim`（点击期间禁用重复点击），返回后：
    - 若 `exp > 0`：弹出轻量奖励提示（toast「打坐修炼有成，主公与上阵武将经验 +{exp}！」）并在主城经验条区域显示金色上浮飘字「+{exp} 经验」（用一个绝对定位 CSS 上浮动画 div 持续 2 秒后移除，CSS 动画不用 `transition-all`，用内联 `style` keyframes 或简单 `opacity` 过渡，符合 WebView CSS 规则），刷新玩家主公经验/等级 store（调用现有玩家 snapshot 拉取方法，保证左上角等级进度条立即更新）；
    - 若 `exp === 0`（未满 1 分钟手动领取）：toast 提示「挂机未满 1 分钟，本次暂无经验收益，下一轮继续加油」；
    - 无论哪种情况都把本地 `active` 更新为 `false`、关闭手动面板、重置 `lastActivityAtRef` 为当前时间（进入新一轮 120 秒无操作倒计时，与原版 `meditation_start=0` 完全一致）。

#### 8. 先红后绿测试清单（后端 10 条 + 前端 4 条）

**后端 `apps/server/src/__tests__/wave7-meditation.test.ts`**：
1. **种子真值验证**：`meditationExps` 共 110 行，`id` 1..110 连续，每行 `exp === 150 + id`（第 1 行 151、第 30 行 180、第 110 行 260）。
2. **VIP 封顶与整分钟经验纯函数边界**：
   - VIP0/1 有效秒数超过 28800 被截断为 28800（`getEffectiveMeditationSeconds` 返回值 == 28800）；
   - VIP2/VIP3 有效秒数可达 86400（= 86400），超过 86400 截断为 86400；
   - `computeMeditationExp(59, 180) === 0`（59 秒不满 1 分钟为 0）；`computeMeditationExp(60, 180) === 180`；`computeMeditationExp(119, 180) === 180`（119 秒整除仍为 1 分钟）；`computeMeditationExp(120, 180) === 360`；满 8 小时 180/分 = `86400` 经验（`28800/60*180 = 480*180 = 86400`）。
3. **Lv.1 新号立即可用**：新建 Lv.1 玩家 token 调 `GET /state` 返回 200，`active: false, claimableExp: 0, perMinuteExp: 151`。
4. **Start 幂等不重置计时**：调 `POST /start` 得到 `meditationStartMs = T0`；推进时钟 30 秒后再次调 `POST /start`，断言返回的 `meditationStartMs` **仍然等于 T0**（不重置），`effectiveSec` 为 30。
5. **60 秒气泡阈值标记**：`POST /start` 后推进时钟 59 秒，GET `/state` 返回 `bubbleReady: false, minutesCompleted: 0`；推进到 60 秒整（或 61 秒），返回 `bubbleReady: true, minutesCompleted: 1, claimableExp: 151`（Lv.1 每分钟 151）。
6. **领取经验同时加主公与上阵武将经验**（对应原版 `addExp(exp, bGeneral:true)`）：
   - 给测试玩家配置至少 2 个上阵武将（通过正常招募/布阵或直接创建上阵英雄行并设置 `deployed`/阵容槽位，参照现有武将经验测试怎么准备上阵英雄 —— Grep 现有测试里 `HERO_EXP` 或 `rewards` 给上阵武将加经验的测试用例直接复用它的准备函数！）；
   - 记录主公 `exp`（及 `level`）与所有上阵武将的 `exp` 初始值；
   - `POST /start` 后推进时钟 `3 * 60 + 20`（3 分 20 秒 = 200 秒），调 `POST /claim`；
   - 断言返回 `exp = 3 * 151 = 453`（3 个完整分钟）、`meditationStartMs === 0`；主公经验/等级增加了对应 453 经验（若升级查 `exp` 字段应按累计经验或当前等级经验核算，断言 `player.exp` 变化与预期 `applyPlayerExpGain` 结果一致或直接断言升级/经验增加 >0 且精确匹配计算值），每个上阵武将的 `exp` 均增加了 `453`；数据库 `wave7_idle_meditation` 行 `meditation_start_ms = 0`。
7. **领取后计时清零与再次 Start 开启新轮次**：上一步领取后再调 `POST /start`，返回新的 `meditationStartMs`（等于当前时钟 ms，大于旧 T0），`effectiveSec` 从 0 重新计；未推进时钟直接 `/claim` 返回 `exp: 0` 且不扣任何东西。
8. **并发领取防重（原子行锁）**：玩家在计时中（已积累 10 分钟可领 10*151 经验），同时发起 5 个并发 `POST /idle-meditation/claim`（`Promise.all` 打 5 个请求），断言总共只有**一次**返回 `exp > 0`（其余 4 次全部返回 `exp: 0`），主公累计获得的经验只增加了 `1 * (10 * 151)` 没有翻倍。
9. **跨 8h 上限收益不超过上限**：VIP0 玩家开始计时后，把时钟一次推进 12 小时（43200 秒），调 `/claim` 返回的 `exp` 等于按 8 小时（28800 秒）计算的 `480 * perMinuteExp`（不会按 12 小时发）。
10. **与 WP9 府邸冥想数据隔离**：领取一次本卡挂机冥想经验后，查询 WP9 `player_meditation` 表该玩家的行（若存在）`lastClaimAt` 完全未改变、该表总行数/字段未受影响；服务端 `tsc` 与旧 WP9 冥想测试全部通过。

**前端 `apps/client/src/__tests__/wave7-meditation-ui.test.tsx`**（使用 `vi.useFakeTimers()` 精确推进时间测 120s 与 60s，mock API）：
11. 初始状态 `active=false` 时气泡不显示；在无弹窗、无战斗回放状态下推进 fake timers **121 秒且模拟无任何 pointerdown 事件**，断言自动调用了 `start` API 一次；若期间有 `pointerdown` 事件（`fireEvent.pointerDown(document.body)`），120 秒计时被重置不触发自动 Start。
12. 当 `active=true` 且已挂机时间不足 60 秒时不显示自动气泡；推进至满 60 秒后自动出现 `data-testid="meditation-bubble"`，显示黄色经验数字与 `  经验` 后缀。
13. 点击气泡主体调用 `claim` API，收到 `{ exp: 453 }` 后气泡关闭、出现「+453」或「经验 +453」提示；再次点击（已关闭不渲染）不会重复发请求。
14. 点击抽屉「打坐冥想」按钮立即触发 `start` 并直接显示气泡面板（即使 `active` 刚开启只有几秒也能打开看到「打坐」累计时长），且面板中无内部英文键名或控制码。

#### 9. 执行步骤 Checklist 与 MuMu 真机 DoD

- [ ] Step 1：运行 `node scripts/extract/emit-wave7-seeds.mjs --only=wave7-meditation.json` 生成种子。
- [ ] Step 2：落盘 shared formula + schema + index 导出，写公式与 Schema 测试先跑（RED → GREEN）。
- [ ] Step 3：落盘 DB schema（ensure）、service、routes、路由注册、备份排除；写后端测试 #3~#10（RED → GREEN），命令：
  `pnpm --filter @js/server exec vitest run --maxWorkers=10 src/__tests__/wave7-meditation.test.ts`
  并 Grep 运行 WP9 `player_meditation` / 府邸冥想相关旧测试与 `wave-6-foundation.test.ts`、`backup-coverage.test.ts`。
- [ ] Step 4：实现前端 API、`MeditationBubbleHost.tsx`，修改 `Wave7aOverlays.tsx` 与 `Wave7aDockButtons.tsx` 挂载入口；写前端测试 #11~#14（RED → GREEN），跑 client 测试、`tsc --noEmit` 和 WebView CSS 检查。
- [ ] Step 5：提交独立 commit：`feat(phase7-meditation): implement city idle meditation bubble and exp claim`（精确 `git add` 本卡文件）。

**MuMu + PG16 真机验收步骤与 DoD**：
1. MuMu 登录任意账号（Lv.1 新号也可验证），进入主城界面。
2. 打开右下角「更多/玩法」抽屉，确认有「打坐冥想」按钮，点击后弹出「打坐冥想」气泡卡（标题/面板文字全中文），点击气泡领取（未满 1 分钟给出温和提示），关闭面板。
3. 在主城放置不点击屏幕满 **2 分钟（120 秒）**：观察到自动开始计时（后台 `/start` 请求 200，可通过 logcat/CDP 网络或再次打开面板确认已累计 2 分钟+）。
4. 再等满 **1 分钟（累计满 60 秒）**：屏幕右下角自动冒出黄色「{exp} 经验」+ 绿色时长的**打坐冥想气泡**。
5. 点击该气泡：弹出金色「+{exp} 经验」飘字/提示，主公左上角经验条/等级增长，上阵武将经验同步增加；气泡消失。静置观察，再过约 2 分钟无操作后又自动进入新一轮挂机计时。
6. 打开府邸里的原「府邸冥想」确认 WP9 府邸冥想显示、次数与收益完全没变。

---

---

### `T7-A2` 41 木人桩挑战（原版「木人机关」无限连斩爬层）落地任务卡

#### 1. 基本信息、隔离声明与文件清单
- **对应 BACKLOG 编号**：41「41 木人桩挑战」；原版正式名称：**木人机关**（`WoodWarUI` 窗口标题 `texts 20575`，玩法说明 `texts 20545/20544`）。
- **严格隔离铁律**：现有 WP11 的「木人巷」（`dungeon` mode `'wood_lane'`、`WOOD_LANE_STAGE_IDS`、`services/wp11-pve.ts` L2543–2650、带三星条件和商店 `wp11_shop_goods` `shop_type`）是 **ROADMAP 第 32 项已封版的关卡玩法**，与本玩法**同名不同物**。本任务卡：
  - **零修改** `services/wp11-pve.ts`、零修改 `data/tables/seed/wp11-pve.json` 的 `dungeons`、零复用 `player_dungeon_daily` 次数表；
  - 新 service、新路由、新面板文件、新数据表全部独立命名 `wood-war` / `wave7_wood_war_*`。
- **门禁等级**：**主公 Lv.30 解锁**（来源：`dummy_challenge_settings.user_open_level = 30` 与 `MainUI.cs:2597` `case "dummychallenge"` 按该字段解锁）。
- **体力与次数**：**不消耗体力（`stamina`），每日普通挑战不限次数**（`texts 20544` 原文「玩家每天挑战次数不限，当天最佳战绩参与排名结算」）；仅「快速挑战」有次数限制（VIP≥3 每日 1 次，20:00 刷新）。
- **业务日切换点**：**每日 20:00（UTC+8）** 切换木人业务日（依据：`dummy_challenge_settings.refresh_time = 72000` 即 20:00 的当日秒数，`72000 / 3600 = 20`；`texts 20636`「今日已用完快速挑战，每天20:00刷新快速挑战」；`texts 20544`「每天20:00依据玩家排名发放奖励」）。**不要使用 `getUtc8BusinessDayKey`（那是 05:00 业务日）**，木人专用下面的 `getWoodWarDayKey` 与 `getWoodWarRefreshMs`（公式见 §4 已验证）。

**新建文件（11 个）**：
1. `data/tables/seed/wave7-wood-war.json`（由附录 A 脚本 `--only=wave7-wood-war.json` 生成）
2. `packages/shared/src/schemas/wave7-wood-war.schema.ts`
3. `packages/shared/src/formulas/wave7-wood-war.ts`（纯函数：业务日、层级换算、排序比较、里程碑达成计算）
4. `apps/server/src/db/wave7-wood-war.schema.ts`（DDL + Drizzle + ensure）
5. `apps/server/src/services/wood-war-battle.ts`（纯战斗模拟器：多段连斩 + 木人属性系数 + 跨段残血继承，不依赖数据库）
6. `apps/server/src/services/wood-war.ts`（业务 service：档案、日结结算、普通挑战、快速挑战、里程碑领奖、排行榜）
7. `apps/server/src/routes/wood-war.ts`（5 个 REST 端点）
8. `apps/server/src/__tests__/wave7-wood-war.test.ts`（后端测试）
9. `apps/client/src/net/wood-war-api.ts`
10. `apps/client/src/ui/wave7/WoodWarPanel.tsx`（主面板 + 连续回放衔接器 + 玩法说明弹窗）
11. `apps/client/src/__tests__/wave7-wood-war-ui.test.tsx`

**修改既有文件（仅加行，不改旧逻辑）**：
- `packages/shared/src/index.ts`：追加 2 行导出；
- `apps/server/src/routes/index.ts`：注册 `woodWarRoutes`；
- `apps/server/src/db/backup-repository.ts`：3 张表全部加入 `BACKUP_TABLE_EXCLUSIONS`；
- `apps/client/src/ui/wave7/Wave7aOverlays.tsx`（7A 宿主，添加 `<WoodWarModalHost />` 或本面板浮层 state 分支，使用独立的 `woodWarOpen` 状态由 zustand store 控制）；
- `apps/client/src/ui/wave7/Wave7aDockButtons.tsx`（补「木人机关」菜单按钮，`data-testid="wave7-dock-wood-war"`）；
- **入口挂载到 WP11 副本面板内的独立卡片入口**（让玩家能在高阶副本群面板内一眼找到，同时又不碰 `services/wp11-pve.ts`）：
  - Grep 找到渲染「木人巷」或 WP11 副本列表的前端面板文件（`apps/client/src/ui/panels/` 下搜 `木人巷`，大概率在 `P7PveTowersPanel.tsx` 或 `p7/` 目录某个 Tab 组件中）；
  - **先 Read 该文件并检查其对应 SSR 测试**（Grep 测试目录里的文件名，若 `feature-gate` 或 `p7` UI 测试断言了该文件局部文本），在面板顶部或底部工具栏插一行独立按钮 `<button data-testid="open-wood-war-from-dungeons">木人机关</button>`（点击调用 `useWave7aUiStore.getState().openWoodWar()`）；若该文件被严格全文快照测试锁定不便修改，则保留 `GameplayMenuDock` 的「木人机关」入口为唯一主入口 + 主城玩法抽屉入口并在验收记录说明（不强行改锁死快照）。「木人机关」门禁自身为 Lv.30（与服务端一致）。

#### 2. 原版真源与证据

- **4 个网络协议**（`source/Assembly-CSharp/csp/...` 与 `SCDummyChallenge...` 已核实）：
  1. `CSDummyChallengeInfo_0x264` → cmd **612**（`0x264`），`SCDummyChallengeInfo_0x264` 返回：
     - `status`：`DummyChallengeStatus` → `{ rank: uint, player: CharacterDummyChallenge }`
     - `finish_timestamp: uint`（下一次 20:00 日结刷新的秒级 Unix 时间戳；客户端 `WoodWarUI.cs:532` `t = finish_timestamp - Now` 每秒 -1 倒计时）。
  2. `CSDummyChallengeFight_0x265`（无字段，直接发送）→ cmd **613**（`0x265`），`SCDummyChallengeFight_0x265` 返回：
     - `report: List<byte[]>`（每场波次连续战斗的字节流列表，玩家可依次回放多段战斗！）；
     - `start_turn_index: List<int>`（各段战斗起始回合索引，用于拼接连续战斗的回合编号）；
     - `reward_status: DummyChallengeStatus`（战斗后的最新状态与最佳战绩快照）。
  3. `CSDummyChallengeGetReward_0x266`（无字段）→ cmd **614**（`0x266`），`SCDummyChallengeGetReward_0x266` 返回：
     - `bonuses: List<Treasure>`（获得的奖励列表，`WoodWarUI` 收到后调用 `handle_bonus(p.bonuses)` 展示奖励弹窗并把 `PS_state` 置为 `no`）。
  4. `CSDummyChallengeFastComplete_0x268`（无字段）→ cmd **616**（`0x268`，615 在原版客户端协议注册中未对应木人战斗请求），`SCDummyChallengeFastComplete_0x268` 返回：
     - `status: DummyChallengeStatus`、`result: DummyChallengeResult`（战绩数据）、`level_finished: bool`（本次是否击败足够波次达成升层）、`state: enum { FAILED=0, REWARD=1, FINISH=2 }`、`used_all_turns: bool`（是否耗尽 10 回合）、`lose_num: int`（阵亡/失败统计）；
     - 客户端分支（`WoodWarUI.cs:572-606`）：`state == FAILED` 弹 `texts 20641`「无法进行快速挑战」；`state == REWARD` 直接把界面切到可领奖 `PlayState.ok`；其余打开结算页 `BattleWoodwarResultUI` 展示战绩和升层结果，关闭后刷新状态。

- **`CharacterDummyChallenge` 12 字段**（`csp/CharacterDummyChallenge.cs` 已逐字段核实 ProtoMember tag）：
  `1 rank(uint)`、`2 challenge_level(uint)`、`3 wave_count(uint)`、`4 enemy_count(uint)`、`5 total_damage(uint)`、`6 next_challenge_level(uint)`、`7 level(uint)`、`8 name(string)`、`9 bonuses(List<Treasure>)`、`10 can_take(bool)`、`11 fast_challenge_left_times(uint)`、`12 sid(string)`。
- **三种界面状态（`WoodWarUI.cs:145-160` 的 `refresh()` 状态推导原文逻辑）**：
  - `PlayState.init`：当 `player.rank == 0`（还没有打过木人、暂无排名记录）→ 显示「即将挑战的层级」按钮（`第 X 层` / `挑战等级：N级`），下方按钮为「挑战」（VIP≥3 同时有「快速挑战」）。
  - `PlayState.ok`：当 `player.can_take == true`（有挑战里程碑奖励可领）→ `DrawOK_phone()` 显示当前最佳「消灭敌人 N 斩」「总伤害 X 万」（`total_damage >= 100000` 时显示 `Math.Floor(total_damage/10000) + "万"`，`WoodWarUI.cs:499-504`）与排名文本、倒计时；底部按钮为「领奖」。
  - `PlayState.no`：当 `can_take == false` 且 `rank != 0`（已挑战但当前没有待领奖励）→ `DrawNO_phone()` 同样展示最佳战绩（层数、斩数、总伤害、排名、「X名以外」）与 `finish_timestamp - Now` 倒计时，底部按钮为「挑战」+（VIP≥3）「快速挑战」。
  - 注意 `WoodWarUI.cs:372`：在 `PlayState.no` 和 `PlayState.init` 下显示「挑战」和「快速挑战」按钮，在 `PlayState.ok` 下显示「领奖」按钮 —— **为了玩家随时能继续挑战升层不被「领奖」按钮挡住，本任务单前端 UI 在 `ok` 状态下把「领奖」设为主高亮按钮，同时保留「继续挑战」次按钮**（文案清晰，玩家体验更好，不改后端状态语义）。
- **排行榜前十与名次文本**（`WoodWarUI.cs` `Drawpaihang_phone` L544–590 原文）：
  - 排行数据来自服务端 `character.dummy_challenge_rank`（`List<CharacterDummyChallenge>`，最多展示前 10 名）；
  - 每行显示：`第{i+1}名`、玩家 `name`、`第 {calcChallengeUILevel(challenge_level)} 层`、`{enemy_count}斩`、`{total_damage}` 伤害（`>=100000` 转 `Math.Floor(/10000)+"万"`），未报名玩家也展示自己当前排名（底部或顶部）。
  - 玩家自身排名文案：`rank > 50` 显示 `texts 20579`「{0}名以外」（注意原版 L518 `__BaseUI.format(20579u, (object)rank)` 会显示成「53名以外」，我们保持与文案参数一致传入 `rank`），否则显示「第 {rank} 名」。
- **层级换算函数 `calcChallengeUILevel`**（`WoodWarUI.cs:613-638` 原文精确公式）：
  - 若 `challenge_level == 0` → 返回 `0`；
  - 若 `challenge_level < start_level`（30）→ 返回 `0`；
  - 否则 → `uint num = (challenge_level - start_level) / level_increase + 1`（即 `(level - 30) / 5 + 1`，`30→1层`、`35→2层`、`185→32层`），若结果 `> templates 总数` 则封顶为 `templates 总数`（32 层）。UI 文案 `第{0}层`（`texts 20576`）与 `{0}层({1}级)`（`texts 20578`）：
    - 按钮显示 `{0}层({1}级)`（`texts 20578`，参数为 `(层号, 木人等级)`），挑战等级旁标注 `等级: {0}级`（`texts 20547` + `texts 20469`「等级」）。

- **32 层关卡与副本模板映射真值**（`dummy_challenge_templates` 32 行，已做 ZigZag 修正，`id` 1..32，`challenge_level` 30 起每层 +5，`idcampaign` 对应 `campaign_copy_troops` 副本 ID）：
  - 关键映射规则（已由 `clean_device` 验证）：`idcampaign` 16 个不同值与每两个层级的对应关系为：
    - 第 1–2 层（30/35 级）→ `idcampaign = 201`；
    - 第 3–4 层（40/45 级）→ `191`；
    - 第 5–6 层（50/55 级）→ `200`；
    - 第 7–8 层（60/65 级）→ `196`；
    - 第 9–10 层（70/75 级）→ `197`；
    - 第 11–12 层（80/85 级）→ `199`；
    - 第 13–14 层（90/95 级）→ `198`；
    - 第 15–16 层（100/105 级）→ `242`；
    - 第 17–18 层（110/115 级）→ `243`；
    - 第 19–20 层（120/125 级）→ `244`；
    - 第 21–22 层（130/135 级）→ `245`；
    - 第 23–24 层（140/145 级）→ `358`；
    - 第 25–26 层（150/155 级）→ `359`；
    - 第 27–28 层（160/165 级）→ `360`；
    - 第 29–30 层（170/175 级）→ `361`；
    - 第 31–32 层（180/185 级）→ `362`。
  - **代码不得手写这份映射表**：直接通过种子 `templates` 数组（`id` 1..32 对应 `challenge_level` 与 `idcampaign`）查表获取当前 `challenge_level` 对应的 `idcampaign`（`templates.find(t => t.challenge_level === challengeLevel)`）！

- **守军编队真实来源**：`campaign_copy_troops`（每个 `idcampaign` 有 9 行 `idtroop=0..8` 编队索引行，外加 1 行无 `idtroop` 的汇总行）与 `campaign_copy_troop_armys`（按 `(idcampaign, idtroop)` 分组，每组恰好 8 个木人单位，各带 `location` 位置与 `idarmy`）：
  - 木人种类 `armys` 共 56 个不同 ID，名称如 `木人30甲`、`木人30乙`、`木人30丙`、`木人30丁`、`木人30BOSS铜人1`，更高阶还有 `木人60BOSS火人1` 等；
  - 已通过 Python 从 `clean_device` 按 `(idcampaign, idtroop)` 分组、`location`（空视为 0）升序取前 8 个单位，提取成紧凑数组 `wavesByCampaign`（16 个副本 × 9 组编队 × 8 个 `armyId`）与 `armyCatalog`（56 种木人 `{ id, name, kind }`），**全部内嵌在附录 A 的 `wave7-wood-war.json` 种子中**，运行时直接读种子，无需连原版库！
  - 同一场挑战内所有波次木人的**挑战等级恒等于当前挑战层级的 `challenge_level`**（例如第 1 层 30 级战斗中所有上场的木人都是 30 级，与 `WoodWarUI` 标题「第 X 层（30级）」完全一致），波次按 `wavesByCampaign[String(idcampaign)]` 的 9 组编队**循环无限接续上场**（`texts 20544`「连续不断上场的木人」！）。

- **关键原版文案（`texts` 原文，剥离控制码后直接使用；附录 B 提供 JSON 快照）**：

  | text id | 名称 | 原文（控制码已剥离） |
  | --- | --- | --- |
  | 20544 | `dummy_challenge_help` | `木人机关战斗中，需要与连续不断上场的木人进行战斗，战斗持续10回合。成功击败5波敌人后，下次可挑战更高级的木人，奖励更丰富。\n玩家每天挑战次数不限，当天最佳战绩参与排名结算。\n每天20:00依据玩家排名发放奖励。` |
  | 20545 | — | `玩法说明` |
  | 20576 | — | `第{0}层` |
  | 20577 | — | `{0}斩` |
  | 20578 | — | `第{0}层({1}级)` |
  | 20579 | — | `{0}名以外` |
  | 20580 | — | `恭喜您通关所有木人机关关卡。更多关卡尽请期待。` |
  | 20581 | — | `战绩排名奖励：第{0}名　{1}经验值　{2}声望` |
  | 20582 | — | `挑战等级奖励：第{0}层　{1}经验值` |
  | 20583 | — | `消灭敌人奖励：{0}波敌人　{1}经验值` |
  | 20584 | — | `总奖励：{0}经验值` |
  | 20585 | — | `总奖励：{0}经验值 {1}声望` |
  | 20635 | — | `达到vip{0}以上每天可以使用{1}次快速挑战` |
  | 20636 | — | `今日已用完快速挑战，每天20:00刷新快速挑战` |
  | 20641 | — | `无法进行快速挑战` |
  | 20643 | — | `免费立刻完成一次木人挑战` |

#### 3. 自研奖励与规则拍板（原版服务端未下发部分，数值已校准 `exp_require_characters`）

原版客户端只展示「经验值 + 声望」结构（`texts 20581–20585`），具体奖励数值由原服务端下发未落库。为保证玩法「全字段生效、奖励真实入账、数值合理」，在种子 `rules` 中配置以下数值（经验基准参考原版 `exp_require_characters`：30 级升一级需 135,000 经验、60 级需 3,066,174 经验）：

- **A. 挑战等级里程碑（每日每层限领 1 次，05:00 不重置、20:00 重置）**：
  - 达成条件：玩家当日在某一层（第 `L` 层，对应挑战等级 `challenge_level`）进行的一次挑战中**至少全歼第 1 波（击败该层至少 1 波木人）**（或当日最佳战绩达到 `L` 层后解锁第 1..L 层中玩家在该层至少赢过一波的层）。
  - **更直观可执行的精确判定**（拍板定死，避免歧义）：玩家在挑战等级为 `Lv` 的一场挑战中 `waveCount >= 1`（至少击败 1 整波），即解锁该场 `challengeLevel = Lv` 所属层号 `L = calcChallengeUILevel(Lv)` 的「第 L 层挑战等级奖励」（里程碑键 `L${L}`）。每层经验 = `rules.tierExpBase * L` = **`8000 * L`**（第 1 层 8,000 经验，第 32 层 256,000 经验），对应文案 `20582`「挑战等级奖励：第{0}层　{1}经验值」。每档每日只能领一次，已领过的记录在 `claimed_tier_keys_json` 里。
- **B. 消灭敌人（波次）里程碑（每日每档限领 1 次）**：
  - 玩家当日某场挑战的击败波数 `waveCount` 达到 `rules.waveMilestones` 中某项的 `waves` 门槛，即解锁该波次里程碑（里程碑键 `W${waves}`）：
    - 1 波：10,000 经验；2 波：20,000 经验；3 波：40,000 经验；5 波：80,000 经验（对应升层门槛！）；8 波：120,000 经验；10 波：150,000 经验；15 波：180,000 经验；20 波：200,000 经验。
  - 对应文案 `20583`「消灭敌人奖励：{0}波敌人　{1}经验值」。全部基于 `rules.waveMilestones` 数组读取，代码里零写死数值。
- **`can_take` 与 `bonuses` 计算**：服务端每次生成 `CharacterDummyChallenge` 状态时，计算「当前玩家已达成但尚未领取的层里程碑 + 波次里程碑」列表：
  - 有至少一项可领 → `can_take = true`，`bonuses` 字段返回合并后的奖励预览数组（如 `{ type:'PLAYER_EXP', amount: 88000 }` 结构或原版 `Treasure` 风格 `{ treasure_type: 8, param1: 88000, bonus_type: ... }` —— 在 API JSON 中我们直接返回统一的 `{ treasureType: 8, param0: 0, param1: 数量, name: '经验值' }` 三元组数组，前端展示「经验值 ×88,000」，测试断言 `bonuses.length >= 1` 且总量一致）；
  - 没有可领项 → `can_take = false`、`bonuses = []`。
  - 点「领奖」（对应 614 GetReward）→ 一次性发放当前所有未领里程碑的经验（`applyRewards` 传 `{ type: 'PLAYER_EXP', amount: sumExp }` 走 `applyPlayerExpGain` 自动升级玩家并处理溢出经验，完全复用主线经验结算管线！），并把本次发放的所有里程碑键追加写入 `claimed_tier_keys_json` / `claimed_wave_keys_json`，返回实发奖励列表（奖励含 `{ treasureType: 8, amount: sumExp }` 汇总项与明细，前端弹「恭喜获得 经验值×N」并支持一键确认）。领完后 `can_take` 立即变回 `false`（若此时 `rank > 0` 则界面回到 `no` 状态展示排名与 20:00 倒计时）。**领过的里程碑跨多次挑战不重复发，防刷奖。**
- **C. 每日 20:00 战绩排名结算奖励（前 50 名）**：
  - 排序规则（纯函数比较器，全序无并列歧义）：
    1. `waveCount`（单次最佳击败波数）高者优先（连斩波数直接体现爬塔连斩能力）；
    2. 若相同，`challengeLevel`（达成该最佳战绩时的挑战木人等级）高者优先；
    3. 若仍相同，`totalDamage` 高者优先；
    4. 若仍相同，`enemyCount`（累计单波/连斩击杀木人个体数）高者优先；
    5. 若仍相同，`achievedAt`（达成时间戳）**早者优先**；
    6. 若仍相同，`playerId` 字典序升序。
  - `rank` 从 1 开始编号（无并列跳号，第 1..N 名严格递增）。`player.rank`（`CharacterDummyChallenge.rank`）表示**玩家今日当前在全服日榜中的实时名次**（`rank == 0` 表示今天尚未产生有效战绩记录 —— 注意原版 `WoodWarUI.cs:151` 用 `player.rank == 0` 判断 `PlayState.init`！因此本设计严格对齐：**当天没有任何挑战战绩时 `rank = 0` → UI `init` 状态；一旦完成一次有效挑战（哪怕只打了 1 波甚至 0 波只要参与并记录了成绩），写入当日榜并获得实时名次 `rank >= 1`**）。
  - 20:00 日结（惰性结算，无需常驻定时器）：
    - 每次进入木人读/写接口（在路由事务内）先调 `settleExpiredWoodWarDays(tx, playerId, cfg, now)`：
      - 计算「上一次已结束的 20:00 日结周期日键 `prevWoodWarDayKey(now)`」（若当前 `now` 在今日 20:00 之后，上一期已结束的就是今天之前的那个周期；用函数 `getPreviousEndedWoodWarDayKey(now)` 精确计算）；
      - 查 `wave7_wood_war_daily_best` 中该 `day_key` 的全部记录并按上述比较器排序；
      - 对每个名次 `rank <= rules.maxRankRewarded`（50）的玩家，查是否已在 `wave7_wood_war_settlements` 存在 `(day_key, player_id)` 结算行（已存在跳过，防重）；
      - 未结算者按 `rules.rankRewardTiers` 匹配 `from <= rank <= to` 的档位，发放 `PLAYER_EXP`（`row.exp`）与声望（`resolveOriginalTreasureReward(18, row.reputation)` → 自动入 `reputation` 货币），写结算账本行（存 `rank` 与 `rewards_json`）；
      - 同时给**当前发起请求的玩家本人**检查其最近一期已结束日是否中了奖（刚被他触发的结算或之前已结算的）并在 `state` 响应返回 `lastSettlement: { dayKey, rank, exp, reputation } | null`（若未告知过前端则返回，前端弹出「昨晚 20:00 结算：您获得第 X 名，奖励经验值 N、声望 M」—— 为简化且可重复验证，直接返回「上一结算日该玩家的结算记录 `lastDayRankReward`」字段，前端只在其非空时展示历史昨日奖励卡片，不自动狂弹 toast）。这里最稳妥做法：`state` 响应包含 `lastSettledRankReward: { dayKey, rank, exp, reputation } | null`（读取上一结算日该玩家对应的 settlement 行，没领排名奖或不在前 50 则为 null），前端在「战绩信息卡」里静态展示一行「上一期排名结算：第 X 名（经验 +A，声望 +B）」，清晰直观无骚扰！
  - 跨 20:00 日切时玩家个人当日字段重置（惰性处理）：
    - `profile.day_key !== getWoodWarDayKey(now)` 时：把 `day_key` 更新为新业务日，清零 `best_wave_count`、`best_enemy_count`、`best_damage`、`best_challenge_level`（重置为 `next_challenge_level`），清空 `claimed_tier_keys_json` 与 `claimed_wave_keys_json` 为 `'[]'`，清零 `fast_used` 为 `0`；**保留 `next_challenge_level`（爬层进度跨天不丢）**！
    - `fast_challenge_left_times` 计算：`max(0, settings.fast_challenge_times - profile.fast_used)`。

- **升层与通关规则**：
  - 挑战结束得到 `waveCount`（本局全歼的木人波数）：若 `waveCount >= settings` 对应升层门槛（用 `rules.passWavesRequired = 5`，对应 `texts 20544`「成功击败5波敌人后，下次可挑战更高级的木人」与 `dummy_challenge_templates` `level_increase = 5`）：
    - 若 `profile.nextChallengeLevel < 最高层 challenge_level（185）`：把 `profile.nextChallengeLevel` 提升为 `min(最高层, profile.nextChallengeLevel + settings.level_increase)`（即 +5 级，对应 UI 层号 +1），`level_finished = true`；
    - 若已达最高 185 级且 `waveCount >= 5`：`level_finished = false`，返回提示文案 `texts 20580`「恭喜您通关所有木人机关关卡。更多关卡尽请期待。」；
  - 否则（`waveCount < 5`）：`nextChallengeLevel` 不变（下次继续挑战当前层），`level_finished = false`。
  - 若玩家主动想打低一点的层数？原版协议无参数（`CSDummyChallengeFight_0x265` 空包），始终打服务端当前 `next_challenge_level`。因此本卡普通挑战接口同样**不接受客户端指定关卡等级参数**，严格从服务端档案 `nextChallengeLevel` 读取，防篡改。

- **快速挑战规则**：
  - 门禁：VIP 等级 `player.vipLevel >= settings.fast_challenge_vip`（种子值 `3`，对应 `WoodWarUI.cs:374` 硬编码 VIP≥3）；若不足抛 `PREREQUISITE_NOT_MET`「达到 VIP3 以上每天可以使用快速挑战」。
  - 剩余次数：`fast_challenge_left_times > 0`；若为 0 抛 `PREREQUISITE_NOT_MET` 文案 `texts 20636`「今日已用完快速挑战，每天20:00刷新快速挑战」。
  - 执行：扣减 1 次当日快速次数（`fast_used += 1`），**服务端立刻真实模拟一场当前 `nextChallengeLevel` 的完整连斩战斗（不播放动画）**，把本次战绩与当日榜比较更新玩家档案与 `daily_best`（若优于当日最佳则刷新当日最佳，遵循「当天最佳战绩参与排名结算」），计算 `level_finished`、`used_all_turns`（`roundsUsed >= 10`）、`lose_num`（阵亡玩家单位数 = 初始上阵人数 - 结束时存活人数）、更新 `can_take` 与 `bonuses`：
    - 若本场刷新出新的可领里程碑奖励（`can_take` 变 true）→ `state = 'REWARD'`（对齐原版 `WoodWarUI.cs:587` 分支：前端切到可领奖状态）；否则 `state = 'FINISH'`（对齐原版 `FINISH` 分支：前端弹 `BattleWoodwarResultUI` 风格的结算卡，显示战绩、`level_finished` 是否成功升层、`used_all_turns` 是否打满 10 回合、`lose_num` 阵亡人数，关闭后回到主面板）。

#### 4. 公式模块 `packages/shared/src/formulas/wave7-wood-war.ts` 完整代码

所有时间换算公式已经过数学验证：
- `getWoodWarDayKey(nowMs)`：把「UTC+8 20:00 日切」平移 20h 使其对应 UTC 00:00 边界 → 需给 epoch 加上 `(8 - 20) * 3600_000 = -12 * 3600_000` 再取 ISO 日期：
  - 验证：UTC+8 `2026-12-29 19:59:59` = UTC `11:59:59`，加 `-12h` 得 UTC `2026-12-28 23:59:59` → `'2026-12-28'`；UTC+8 `2026-12-29 20:00:00` = UTC `12:00:00`，加 `-12h` 得 UTC `2026-12-29 00:00:00` → `'2026-12-29'`。**精确无误！**
- 当前木人业务日的起点：今日或昨日的 20:00；下一次 20:00 刷新时间戳用 §1.6 的 `nextDailyHourMsUtc8(nowMs, 20)`（`refresh_time=72000` 对应 20 小时）。`finish_timestamp`（秒级 uint）= `Math.floor(nextDailyHourMsUtc8(now, 20) / 1000)`。

```ts
import { nextDailyHourMsUtc8 } from './wave7-common.js';

export function getWoodWarDayKey(nowMs: number): string {
  return new Date(Math.floor(nowMs) - 12 * 3_600_000).toISOString().slice(0, 10);
}

export function getWoodWarNextRefreshMs(nowMs: number, refreshTimeSec = 72000): number {
  const hour = Math.floor(refreshTimeSec / 3600) % 24; // 72000 -> 20
  return nextDailyHourMsUtc8(nowMs, hour);
}

/** WoodWarUI.cs:613-638 calcChallengeUILevel 原版公式 */
export function calcWoodWarUiLevel(challengeLevel: number, startLevel = 30, levelIncrease = 5, maxTemplates = 32): number {
  if (!Number.isFinite(challengeLevel) || challengeLevel <= 0) return 0;
  if (challengeLevel < startLevel) return 0;
  const n = Math.floor((Math.floor(challengeLevel) - startLevel) / levelIncrease) + 1;
  return Math.min(maxTemplates, n);
}

export interface WoodWarRankEntryLike {
  waveCount: number;
  challengeLevel: number;
  totalDamage: number;
  enemyCount: number;
  achievedAt: number;
  playerId: string;
}

/** 返回负数表示 a 排名高于 b（全序比较器，供 Array.sort 直接使用） */
export function compareWoodWarRank(a: WoodWarRankEntryLike, b: WoodWarRankEntryLike): number {
  if (b.waveCount !== a.waveCount) return b.waveCount - a.waveCount;
  if (b.challengeLevel !== a.challengeLevel) return b.challengeLevel - a.challengeLevel;
  if (b.totalDamage !== a.totalDamage) return b.totalDamage - a.totalDamage;
  if (b.enemyCount !== a.enemyCount) return b.enemyCount - a.enemyCount;
  if (a.achievedAt !== b.achievedAt) return a.achievedAt - b.achievedAt;
  return a.playerId < b.playerId ? -1 : a.playerId > b.playerId ? 1 : 0;
}

export interface WoodWarMilestoneDef {
  tierMilestones: Array<{ key: string; layer: number; exp: number }>;
  waveMilestones: Array<{ key: string; waves: number; exp: number }>;
}

/** 由配置构建当日所有可解锁里程碑定义（所有数值来自种子 rules）。 */
export function buildWoodWarMilestoneCatalog(rules: {
  tierExpBase: number;
  waveMilestones: readonly { waves: number; exp: number }[];
}, maxLayer: number): WoodWarMilestoneDef {
  const tierMilestones: Array<{ key: string; layer: number; exp: number }> = [];
  for (let l = 1; l <= maxLayer; l += 1) {
    tierMilestones.push({ key: `L${l}`, layer: l, exp: rules.tierExpBase * l });
  }
  const waveMilestones = rules.waveMilestones.map((w) => ({ key: `W${w.waves}`, waves: w.waves, exp: w.exp }));
  return { tierMilestones, waveMilestones };
}

/** 给定「当日已击败过的层号集合」和「当日最佳单次波数」，返回已达成里程碑及其未领过滤结果。 */
export function selectWoodWarClaimableMilestones(input: {
  catalog: WoodWarMilestoneDef;
  reachedLayerSet: ReadonlySet<number>;
  bestWavesToday: number;
  claimedTierKeys: readonly string[];
  claimedWaveKeys: readonly string[];
}): { tierExp: number; waveExp: number; totalExp: number; tierKeys: string[]; waveKeys: string[] } {
  const claimedT = new Set(input.claimedTierKeys);
  const claimedW = new Set(input.claimedWaveKeys);
  let tierExp = 0;
  let waveExp = 0;
  const tierKeys: string[] = [];
  const waveKeys: string[] = [];
  for (const m of input.catalog.tierMilestones) {
    if (input.reachedLayerSet.has(m.layer) && !claimedT.has(m.key)) {
      tierExp += m.exp;
      tierKeys.push(m.key);
    }
  }
  for (const m of input.catalog.waveMilestones) {
    if (input.bestWavesToday >= m.waves && !claimedW.has(m.key)) {
      waveExp += m.exp;
      waveKeys.push(m.key);
    }
  }
  return { tierExp, waveExp, totalExp: tierExp + waveExp, tierKeys, waveKeys };
}
```

> **注意 `reachedLayerSet` 的存储**：为了准确知道「当日在哪些层击败过 ≥1 波」（防止玩家先打第 10 层赢了 1 波就直接领第 1..10 层所有层奖 —— 等等，玩家能从第 1 层一路打到第 10 层（每过 5 波升 1 层），说明他前面每层至少打了 5 波！所以当他到达第 L 层时，第 1..L-1 层他必然每一层都至少击败过 5 波才升上来的！除非初始 `nextChallengeLevel` 就是 30 且只能一层一层升 —— 本卡规则就是「击败 5 波才 +5 级升一层」，玩家只能从 30 级第 1 层逐层升到第 L 层，**从未跳层**！因此只要玩家在第 L 层赢过至少 1 波，他就一定把第 1..L-1 层全打通过了！
> 但跨天保留 `nextChallengeLevel` 后，玩家第 2 天从第 10 层开打并赢了 1 波，当日并没有打过第 1..9 层！所以「当日已达成层里程碑」不能简单取 `1..当前层`，而应记录 **`day_reached_layers_json`（当日实际击败过 ≥1 波的层号数组，如 `[10]`）** 存到 `wave7_wood_war_profiles` 表中！
> **增加一列 `reached_layers_json TEXT NOT NULL DEFAULT '[]'`** 到 `wave7_wood_war_profiles`：每次挑战后若本场 `waveCount >= 1`，把本场层号 `L` 加入该 JSON 数组去重；20:00 日切清空为 `'[]'`。这样跨天爬层进度保留，但第 10 层的层里程碑只在第 2 天真的在第 10 层赢过波次后才能领，前 9 层需要重新打通或当日挑战过才解锁 —— 逻辑严密零漏洞！测试里专门断言这一点。

#### 5. 数据库 Schema（`apps/server/src/db/wave7-wood-war.schema.ts`）

3 张表完整列定义（遵循 §1.1 `${big}` 和 TEXT 规范，双方言 Drizzle `getWave7WoodWarTables()` 按 §1.2 模板编写）：

1. `wave7_wood_war_profiles`（主键 `player_id`）：
   - `player_id TEXT NOT NULL PRIMARY KEY`
   - `day_key TEXT NOT NULL`（当前所属 20:00 业务日 key）
   - `next_challenge_level ${big} NOT NULL DEFAULT 30`（下次挑战木人等级 30..185，跨天保留）
   - `best_wave_count ${big} NOT NULL DEFAULT 0`（当日最佳单场击败波数）
   - `best_enemy_count ${big} NOT NULL DEFAULT 0`（当日最佳单场斩敌个体数）
   - `best_damage ${big} NOT NULL DEFAULT 0`（当日最佳单场总伤害）
   - `best_challenge_level ${big} NOT NULL DEFAULT 30`（当日最佳战绩所属挑战等级）
   - `best_achieved_at ${big} NOT NULL DEFAULT 0`（当日最佳战绩达成时间戳 ms）
   - `reached_layers_json TEXT NOT NULL DEFAULT '[]'`（当日击败过 ≥1 波的层号数组）
   - `claimed_tier_keys_json TEXT NOT NULL DEFAULT '[]'`
   - `claimed_wave_keys_json TEXT NOT NULL DEFAULT '[]'`
   - `fast_used ${big} NOT NULL DEFAULT 0`
   - `last_battle_json TEXT NOT NULL DEFAULT ''`（最近一次普通挑战或快速挑战的 `{ reports, startTurnIndices, waveCount, ... }` JSON，用于回放与快速挑战结算展示，非空时存 JSON 字符串）
   - `updated_at ${big} NOT NULL`
2. `wave7_wood_war_daily_best`（主键 `(day_key, player_id)`）：
   - `day_key TEXT NOT NULL`、`player_id TEXT NOT NULL`、`player_name TEXT NOT NULL`
   - `wave_count ${big} NOT NULL DEFAULT 0`、`challenge_level ${big} NOT NULL DEFAULT 30`
   - `enemy_count ${big} NOT NULL DEFAULT 0`、`total_damage ${big} NOT NULL DEFAULT 0`
   - `achieved_at ${big} NOT NULL`
   - `PRIMARY KEY (day_key, player_id)`，索引 `idx_wave7_ww_rank (day_key)`。
3. `wave7_wood_war_settlements`（主键 `(day_key, player_id)`）：
   - `day_key TEXT NOT NULL`、`player_id TEXT NOT NULL`、`rank ${big} NOT NULL`
   - `exp ${big} NOT NULL DEFAULT 0`、`reputation ${big} NOT NULL DEFAULT 0`
   - `rewards_json TEXT NOT NULL DEFAULT '[]'`、`settled_at ${big} NOT NULL`
   - `PRIMARY KEY (day_key, player_id)`。

`backup-repository.ts` 的 `BACKUP_TABLE_EXCLUSIONS` 追加三项（均为防回档刷奖/篡改日榜，`playerId` 属性列自动被排除逻辑识别）：
```ts
  wave7_wood_war_profiles: '阶段7木人机关日榜战绩与领奖进度，回滚会重复领奖',
  wave7_wood_war_daily_best: '阶段7木人机关公共排行榜数据，与竞技场榜一致排除',
  wave7_wood_war_settlements: '阶段7木人机关日结发奖凭证，防止回档重复发奖',
```

#### 6. 多段连斩战斗引擎 `apps/server/src/services/wood-war-battle.ts`（完整核心代码）

依赖：
- `simulateBattle` 与 `BattleInputSchema`（从 `@js/shared` 导入；`apps/server` 里主线 `routes/campaign.ts` 怎么 import `simulateBattle` 就照它写，例如 `import { simulateBattle, type BattleInput, type BattleReport, type BattleUnitSnapshot } from '@js/shared'` 或 `import { simulateBattle } from '../domain/battle.js'` —— 先 Grep `routes/campaign.ts` 里 `simulateBattle` 的 import 行照抄即可！）；
- `buildConfiguredEnemyUnits` 从 `'./arena.js'` 导入（已在 `services/arena.ts:115` 核实为 export 公开函数，签名 `(tables: LoadedTables, entries: readonly { templateId: string; level: number; star: number; slot: number }[], idPrefix: string, nameOverride?: (heroName: string, index: number) => string) => BattleUnitSnapshot[]`）。

**算法要求与完整代码骨架**：

```ts
export interface WoodWarSimResult {
  reports: BattleReport[];
  startTurnIndices: number[];
  waveCount: number;          // 全歼的整波数（用于击败5波升层）
  enemyCount: number;         // 累计击杀的木人个体数（用于 CharacterDummyChallenge.enemy_count / 斩）
  totalDamage: number;        // 累计玩家对木人造成的伤害（用于 total_damage）
  roundsUsed: number;         // 消耗的回合数（0..maxTurn）
  usedAllTurns: boolean;      // roundsUsed >= maxTurn
  loseNum: number;            // 阵亡的玩家单位数（lose_num）
  playerWipedOut: boolean;    // 玩家是否全灭
}

export function deriveWoodWarSegmentSeed(baseSeed: number, segmentIndex: number): number {
  return (baseSeed ^ Math.imul(segmentIndex + 1, 0x9e3779b1)) >>> 0;
}
```

**`simulateWoodWarRun` 执行流程（严格按此实现，保证确定性）**：
1. 入参：
   ```ts
   input: {
     seed: number;                 // 主种子（uint32，由 ctx.nextSeed() 生成）
     maxTurn: number;              // settings.max_turn = 10
     challengeLevel: number;       // 当前挑战木人等级（30..185）
     idcampaign: number;           // 当前层模板对应的 idcampaign
     playerUnits: readonly BattleUnitSnapshot[]; // loadPlayerBattleContext().units
     spiritBeast?: BattleSpiritBeastSnapshot;    // loadPlayerBattleContext().spiritBeast（若有）
     cfg: WoodWarSeedConfig;       // 含 wavesByCampaign / armyCatalog / kindModifiers / enemyBaseTemplateId
     starForLevel: (level: number) => number;     // 由调用方传确定性星级公式（见下）
   }
   ```
   - 玩家若 `playerUnits.length === 0`：抛出 `appError('FORMATION_INVALID', '请先布阵再挑战木人机关')`（照 `campaign.ts:182` 的错误码 `FORMATION_INVALID`！前面 `campaign.ts:182` 已实证 `appError('FORMATION_INVALID', ...)` 是合法错误码！补充进可用错误码清单，放心使用）。
2. 初始化状态：
   - `remainingTurns = maxTurn`；`waveIndex = 0`；`waveCount = 0`；`enemyCount = 0`；`totalDamage = 0`；`cumStartTurn = 0`；
   - `aliveSnapshots: BattleUnitSnapshot[] = playerUnits.map(u => ({ ...u }))`（初始满血）；
   - `initialPlayerUnitCount = playerUnits.length`；
   - 取 `wavePool = cfg.wavesByCampaign[String(idcampaign)]`；若不存在或为空，抛 `appError('INTERNAL_ERROR', '木人关卡缺少副本编队配置', { idcampaign })`（fail-loud 不静默给空波）。
   - 木人星级公式（确定性）：`star = Math.min(6, Math.max(1, 3 + Math.floor((challengeLevel - 30) / 40)))`（30 级星 3、70 级星 4、110 级星 5、150 级起星 6），作为种子规则可放在 `cfg.rules.enemyStar` 公式参数（或直接写成上面纯函数并在注释标明自研星级缩放）。
3. `while (remainingTurns > 0 && aliveSnapshots.length > 0)`：
   - 若 `waveIndex >= 500`（安全阀，10 回合内物理上不可能超过 500 波）`break`（防意外死循环的硬上限）。
   - 取当前波 `armyIds = wavePool[waveIndex % wavePool.length]`（长度 ≤ 8）。
   - 构造 `entries`：`armyIds.map((aid, idx) => ({ templateId: cfg.enemyBaseTemplateId, level: challengeLevel, star: starForLevel(challengeLevel), slot: idx }))`（`slot` 依次 `0..7` 互不重复且在 `0..8` 合法范围）。
   - 调 `buildConfiguredEnemyUnits(tables, entries, \`woodw\${waveIndex}\`, (_name, i) => cfg.armyCatalog[String(armyIds[i])]?.name ?? '机关木人')` 得到基础敌方快照，再对每个快照按 `kind = cfg.armyCatalog[String(armyIds[i])].kind` 查 `cfg.kindModifiers[kind]` 应用倍率：
     ```ts
     const scaledMaxHp = Math.max(1, Math.round(u.maxHp * mod.hpMult));
     const scaled: BattleUnitSnapshot = {
       ...u,
       maxHp: scaledMaxHp,
       initialHp: scaledMaxHp,
       atk: Math.max(1, Math.round(u.atk * mod.atkMult)),
       speed: Math.max(1, Math.round(u.speed * mod.speedMult)),
       ...(u.def !== undefined ? { def: Math.max(0, Math.round(u.def * mod.defMult)) } : {}),
     };
     ```
   - `startTurnIndices.push(cumStartTurn)`。
   - 调用 `simulateBattle`（参数形状严格照 `routes/campaign.ts:187-192`）：
     ```ts
     const report = simulateBattle({
       mode: 'PVE',
       seed: deriveWoodWarSegmentSeed(input.seed, waveIndex),
       maxRounds: remainingTurns,
       units: [...aliveSnapshots, ...waveEnemies],
       ...(input.spiritBeast ? { spiritBeasts: { PLAYER: input.spiritBeast } } : {}),
     });
     ```
     （若 `BattleInputSchema` 对同场单位总数有 `1..18` 上限（8 玩家 + 8 木人 = 16 ≤ 18 ✓ 完全合法！前面 `types.ts:251` `units.min(1).max(18)`，16 个单位完全在 18 以内！注意：玩家上阵最多 5~6 个加主角也才 6~7 个，8 个木人 + 7 个玩家 = 15 ≤ 18，绝不会超 18！））。
   - 统计本段：
     - `const segRounds = Math.max(1, report.summary.roundsPlayed);`
     - `const enemiesLeft = report.summary.enemySurvivors;`（`BattleReportSummary` 字段 `enemySurvivors` 已在 `types.ts:409` 核实存在）；
     - `const killedInSeg = Math.max(0, armyIds.length - enemiesLeft);`
     - `enemyCount += killedInSeg;`
     - `totalDamage += report.summary.playerTotalDamage;`（`playerTotalDamage` 字段已在 `packages/shared/src/battle/types.ts:464` 核实存在（`playerTotalDamage: z.number().int().min(0)`），直接使用。）
     - `reports.push(report)`；
     - `const consumed = Math.min(remainingTurns, segRounds); remainingTurns -= consumed; cumStartTurn += consumed;`
     - 从 `report.finalUnits` 找 `u.side === 'PLAYER'` 的存活状态（`u.hp > 0`）构造下一批 `aliveSnapshots`（按 `id` 从 `input.playerUnits` 找原始快照并加 `initialHp`：`const nextAlive = []; for (const base of playerUnitsBase) { const st = report.finalUnits.find(f => f.id === base.id && f.side === 'PLAYER'); if (st && st.hp > 0) nextAlive.push({ ...base, initialHp: Math.max(1, Math.floor(st.hp)) }); }` —— 注意下一段 `units` 中玩家 ID 和木人 ID 仍不冲突，因为木人 `idPrefix` 用了 `waveIndex` 递增）；
     - 若 `enemiesLeft === 0`（本波全灭）：`waveCount += 1; waveIndex += 1;` 继续下一波循环；若 `enemiesLeft > 0`（回合耗尽仍有活木人）：`break` 结束。
4. 循环结束后计算 `roundsUsed = maxTurn - remainingTurns`、`usedAllTurns = roundsUsed >= maxTurn`、`loseNum = Math.max(0, initialPlayerUnitCount - aliveSnapshots.length)`、`playerWipedOut = aliveSnapshots.length === 0`，返回结果对象。

> **字段名已核实说明**：`summary.winnerSide`、`summary.roundsPlayed`、`summary.enemySurvivors`、`summary.playerTotalDamage` 均已在 `packages/shared/src/battle/types.ts:453-464` 核实存在；`maxRounds` 约束为 `z.number().int().min(1).max(200).optional()`（`types.ts:239`），传入 10 完全合法。

#### 7. Service `apps/server/src/services/wood-war.ts` 与 5 个 REST 端点

**门禁**：在 `routes/wood-war.ts` 的每个端点上使用 `preHandler: requireAuthAndMinLevel(ctx, cfg.settings.user_open_level /* 30 */, '木人机关', 'wp11-pve-dungeons')`（写法参照仓库中其他使用 `requireAuthAndMinLevel` 的路由，Grep `requireAuthAndMinLevel` 看现有路由是 `preHandler: requireAuthAndMinLevel(...)` 还是 `preHandler: [...requireAuthAndMinLevel(...)]` —— 直接照现有文件写法）。`feature` 传 `'wp11-pve-dungeons'` 只是 `details` 携带的功能标识（前面已核实 `requireAuthAndMinLevel` 的等级判定完全用传入的 `minLevel=30` 与 `label='木人机关'`，不会按 `wp11-pve-dungeons` 的 23 级放行 Lv.23 玩家！写一条测试专门验证 **Lv.29 请求返回 403 且提示 Lv.30**，确保这个关键属性被测试锁住）。

**内部公共辅助函数**：
1. `loadWoodWarCfg(tablesDir)`：用 §1.4 `loadWave7Seed` + Zod 严格校验种子（校验 `templates` 长度 32、`settings.user_open_level === 30`、`wavesByCampaign` 非空）。
2. `loadOrInitProfile(tx, playerId, now, cfg)`：先 `await repos.players.findByIdForUpdate(playerId)`（锁玩家行保证串行，由调用方把 `repos` 传入或传入 `tx` + `createRepositories(tx)`），查 `wave7_wood_war_profiles`；不存在则插入初始行（`day_key: getWoodWarDayKey(now), next_challenge_level: cfg.settings.start_level(30), ...`）；存在但 `day_key !== getWoodWarDayKey(now)` 则更新行执行 20:00 日切清零（`day_key` 更新、`best_wave_count=0`、`best_enemy_count=0`、`best_damage=0`、`best_challenge_level = row.nextChallengeLevel`、`best_achieved_at=0`、`reached_layers_json='[]'`、`claimed_tier_keys_json='[]'`、`claimed_wave_keys_json='[]'`、`fast_used=0`，保留 `next_challenge_level` 和 `last_battle_json`）。
3. `settleEndedWoodWarDays(tx, repos, tables, now, cfg)`（幂等惰性全服日结）：
   - 计算「当前已结束且可结算的上一个 20:00 业务日 key」：
     - 当前业务日 key `curDayKey = getWoodWarDayKey(now)`；
     - 上一个业务日 `prevDayKey` = 用 `curDayKey` 往前推 1 天（把 `curDayKey + 'T12:00:00Z'` 解析成 UTC 日期再减 86400s 后取 ISO 前 10 位，纯 UTC 无夏令时问题，100% 精确，写成小函数 `prevDateKey(curDayKey)`）。
   - 同时最多回溯结算最近 7 个已结束周期（防止停服多天后第一次访问只结算 1 天漏掉中间天 —— 循环最近 1..7 天的 `dayKey` 中存在于 `daily_best` 表的日期逐一结算，跳过太古老超过 7 天的数据，或者干脆查询 `daily_best` 所有 `day_key < curDayKey` 的不同日期（`SELECT DISTINCT day_key FROM wave7_wood_war_daily_best WHERE day_key < ?`）全部结算 —— **查询所有 `< curDayKey` 的 distinct `day_key` 全部结算**最干净、零遗漏，数量少！）。
   - 对每个 `targetDayKey`：
     - 先查 `wave7_wood_war_settlements` 中该 `day_key` 已结算的数量或标记 —— 由于结算可能写入部分后中断，**对榜上每个玩家单独判断 settlement 是否存在**（存在跳过，不存在的才发奖插入），天然支持断点续发且绝不重复发奖！
     - 读出该 `targetDayKey` 全部 `daily_best` 行，用 `compareWoodWarRank` 排序，遍历索引 `i`，名次 `rank = i + 1`，若 `rank > cfg.rules.maxRankRewarded`（50）停止发奖；
     - 查 `(targetDayKey, playerId)` 是否已在 settlements：不在则：
       - 按 `cfg.rules.rankRewardTiers` 找 `from <= rank && rank <= to` 档位得 `exp` 与 `reputation`；
       - 构造 `Reward[]`：`[{ type: 'PLAYER_EXP', amount: exp }]` + 声望（用 `resolveOriginalTreasureReward(18, reputation)`，若非 null push 进 `Reward[]`）→ 调 `applyRewards(repos, tables, row.playerId, rewards, now)`（发 `PLAYER_EXP` 走 `applyPlayerExpGain` 升级、`reputation` 入声望货币 —— 注意：`applyRewards` 内部给 `playerId` 加经验会更新 `players` 行，而 `tx` 是事务句柄所以全在同一事务内提交！若全服玩家很多（比如几百人），一次事务更新前 50 名玩家完全在毫秒级完成，无性能问题）；
       - 插入 `wave7_wood_war_settlements` 行保存 `rank, exp, reputation, rewards_json`。
4. 计算单个玩家的 `CharacterDummyChallenge` 视图 `buildPlayerDummyView(...)`（给所有接口共用）：
   - 查 `daily_best` 当前 `day_key` 全部行并用 `compareWoodWarRank` 排序，得到有序数组 `sortedBoard`；
   - 在 `sortedBoard` 中找到 `playerId === 当前玩家` 的索引 `idx`：`rank = idx >= 0 ? idx + 1 : 0`；
   - `challengeLevel`（`CharacterDummyChallenge.challenge_level`）：取玩家今日最佳战绩所属挑战等级（若有 `daily_best` 行则取其 `challenge_level`，否则取 `profile.nextChallengeLevel`）；`level` 字段也填 `challengeLevel`（原版 `level` 与 `challenge_level` 分别存等级，对齐填一致），`wave_count` 取最佳波数或今日最近一次波数（取 `bestWaveCount`）、`enemy_count` 取 `bestEnemyCount`（用于「{0}斩」展示），`total_damage` 取 `bestDamage`；
   - `next_challenge_level` 取 `profile.nextChallengeLevel`；
   - `can_take` 与 `bonuses` 由 `selectWoodWarClaimableMilestones`（入参：`reachedLayerSet` 从 `reached_layers_json` 解析、`bestWavesToday` 取 `profile.bestWaveCount`、`claimedTierKeys`、`claimedWaveKeys`）计算，`can_take = totalExp > 0`；
   - `fast_challenge_left_times = Math.max(0, cfg.settings.fast_challenge_times - profile.fastUsed)`（注意：非 VIP≥3 客户端本来就不显示快速按钮，但仍真实返回剩余次数字段）。

**5 个 REST 端点**（路由文件内路径如下，外部 URL 为 `/api/v1/wood-war/...`）：

| 方法 | 路由内路径 | 对应原版 cmd | 请求体 Zod | 响应关键字段 | 说明 |
| --- | --- | --- | --- | --- | --- |
| GET | `/wood-war/info` | 612 `Info` | 无（query 无参） | `{ status: { rank, player }, finishTimestamp, now, serverDayKey, topRankings: [...前10名 {rank,name,layer,challengeLevel,waveCount,enemyCount,totalDamage}], fastVipRequired, fastTimesPerDay, maxTurn, helpText, lastSettledRankReward }` | 状态接口，事务内先日结再读 profile（只读时不写库除了跨天惰性刷新日切字段） |
| POST | `/wood-war/challenge` | 613 `Fight` | `{ requestId: string(8..64) }` | `{ reportCount: number, startTurnIndex: number[], waveCount: number, enemyCount: number, totalDamage: number, roundsUsed: number, usedAllTurns: boolean, loseNum: number, levelFinished: boolean, nextChallengeLevel: number, allCleared: boolean, noticeText: string, rewardStatus: { rank, player }, replayPayload: { reports, startTurnIndices } }` | 执行普通连斩挑战，不落体力。注意幂等性：战斗本身每次 `seed` 不同，前端用按钮点击 loading 锁防止连点；如果要防弱网重发重复打，可用 `requestId` 存内存/表里快照重放（非扣费非次数消耗玩法，重复打一场免费战斗不刷奖，因为里程碑每日限领 1 次且只记最佳战绩！只需保证前端按钮防连点即可，`requestId` 仅做追踪）。 |
| POST | `/wood-war/claim` | 614 `GetReward` | `{ requestId: string(8..64) }` | `{ claimed: boolean, expGranted: number, bonuses: Array<{ type: string, amount: number, label: string }>, rewardStatus: { rank, player } }` | 领所有已达成未领里程碑经验；若无可领（`can_take=false`）不报错，返回 `claimed: false, expGranted: 0, bonuses: []`（幂等安全，对齐原版无奖励可领时不扣资源） |
| POST | `/wood-war/fast-complete` | 616 `FastComplete` | `{ requestId: string(8..64) }` | `{ state: 'FAILED' | 'REWARD' | 'FINISH', levelFinished: boolean, usedAllTurns: boolean, loseNum: number, waveCount: number, enemyCount: number, totalDamage: number, status: { rank, player } }` | 校验 VIP≥3 与剩余次数；扣 1 次快速次数后真实跑一次连斩模拟更新战绩；若调用失败抛错整个事务回滚次数不扣！（`FAILED` 分支仅在无法组阵等导致无法开战时按业务返回或抛错 —— 组阵为空按 `FORMATION_INVALID` 抛错，前端展示 `20641` 友好文案） |
| GET | `/wood-war/ranking` | 排行数据（原版随 Info/挑战后下发 `dummy_challenge_rank`） | query 可选 `limit`（默认 10，最大 50） | `{ dayKey, finishTimestamp, myRank: number, myEntry: object | null, list: Array<{ rank, playerId, name, layer, challengeLevel, waveCount, enemyCount, totalDamage }> }` | 返回当日实时排行 |

- 所有响应通过 `packages/shared/src/schemas/wave7-wood-war.schema.ts` 中的 Zod Response Schema `.parse()` 后返回。
- 回放数据保存：`challenge` 把 `reports` 与 `startTurnIndices` 以 JSON 存入 `profile.last_battle_json`（仅保留最近一次），并在 `/wood-war/info` 返回 `lastReplaySummary`（`{ hasReplay: true, reportCount, waveCount, challengeLevel }`）+ 提供 `GET /wood-war/last-replay` 返回最近一次的 `replayPayload`（这样前端在结果弹窗关掉后，主面板还有一个「回放上次挑战」按钮可随时重看！返回的 JSON 用宽松 zod `z.record(z.string(), z.unknown())` 或具体 BattleReport 不必强绑 giant schema —— 直接让路由返回 `c.json(parsedJson)` 或在 TS 路由里返回对象即可，因为 `reports` 本身是 `simulateBattle` 产出的标准 `BattleReport`，和 `wp15` `replays` 存 `reportJson` 一致）。

#### 8. 前端实现（`WoodWarPanel.tsx` + API + 挂载）

**设计原则**：全中文、零内部字段名、木桩连斩感强、MuMu 纯点击可玩（不需要键盘或精确鼠标拖拽）、支持多段战斗连续回放。

1. **API 模块 `apps/client/src/net/wood-war-api.ts`**：
   - 参照 `wp15-social-api.ts` 的 `apiRequest` 封装，导出 `woodWarApi.info()`、`challenge(body)`、`claim(body)`、`fastComplete(body)`、`ranking(limit?)`、`lastReplay()`。
2. **面板结构（放在 `Wave7Dialog` 宽版弹窗 `wide` 内，标题「木人机关」，副标题「连斩木人 · 冲击更高层 · 每日20:00排名结算」）**：
   - **顶部信息栏**：玩家当前 VIP 等级徽标、当前木人目标「第 X 层（N 级）」（使用 `formatOriginalText('第{0}层({1}级)', layer, nextLevel)`）、今日快速挑战剩余次数「快速挑战剩余：M 次」（仅 VIP≥3 显示，VIP<3 显示「VIP3 解锁快速挑战」）、下次结算倒计时（根据 `finishTimestamp * 1000 - Date.now()` 每秒本地递减用 `formatDurationHms` 显示「距 20:00 结算 HH:MM:SS」）。
   - **三态主展示区**（严格对应 `PlayState` 并在 `data-testid="wood-war-state"` 暴露 `'init' | 'no' | 'ok'` 文本属性方便测试与验收）：
     - `init`（今日 `rank === 0`）：显示「今日尚未参与挑战，立即出战开启连斩排名！」与当前挑战目标卡片。
     - `no`（今日 `rank > 0` 且 `can_take === false`）：显示当日最佳战绩卡片（当前最佳层 `第 X 层`、连斩 `N 斩`（`{0}斩` 模板）、总伤害（`formatWoodWarNumber` 万单位格式化）、排名（`rank > 50` 显示 `{rank}名以外` 否则 `第 {rank} 名`））以及 20:00 结算倒计时。若有上一期结算奖励 `lastSettledRankReward` 在卡片底部小字展示「上一期20:00结算：第 X 名 · 经验值 +E · 声望 +R」。
     - `ok`（`can_take === true`）：显示醒目的可领取提示卡（与 `no` 类似战绩信息 + 绿色/金色「有可领取奖励！」徽章）以及可领奖励明细预览（如「挑战等级奖励：第3层 24,000经验值」「消灭敌人奖励：5波敌人 80,000经验值」列表，汇总「总奖励：N 经验值」）。
   - **操作按钮区**（每个按钮 `min-h-[44px]` 且带唯一 `data-testid`）：
     - `挑战`（`data-testid="wood-war-btn-challenge"`）：`state === 'ok'` 时副按钮显示「继续挑战」，其余状态为主按钮「挑战」。点击后按钮禁用并显示「战斗中…」，调 `challenge` 接口；返回后弹出**「连斩战绩结算」弹窗**：展示「本次击败 {waveCount} 波 · 连斩 {enemyCount} 人 · 总伤害 {D} · 消耗 {roundsUsed} 回合」，升层提示（若 `levelFinished` 显示金色大字「成功击败5波！下次可挑战第 X+1 层（更高级木人）」，若 `allCleared` 显示 `texts 20580` 文案），以及两个按钮：「观看连斩回放」（主按钮）和「确定」。
     - `领奖`（`data-testid="wood-war-btn-claim"`）：仅当 `can_take === true` 时显示为主按钮（但「继续挑战」仍保留在旁），点击调 `claim` 接口，弹出奖励获得弹窗（列出获得的经验值总量和升级提示），关闭后刷新 `info()`。
     - `快速挑战`（`data-testid="wood-war-btn-fast"`）：仅当 `vipLevel >= 3` 渲染；当 `fast_challenge_left_times === 0` 时**不禁用点击而是提示**（遵循仓库 `AGENTS.md`「尽量不禁用，点击给反馈」原则：点击剩余次数为 0 时 `pushToast` 提示 `texts 20636`「今日已用完快速挑战，每天20:00刷新快速挑战」；次数 >0 时调 `fastComplete`，返回后若 `state === 'REWARD'` 刷新面板到可领奖态并 toast「快速挑战完成，获得可领取奖励！」，若 `state === 'FINISH'` 弹出与上面一致的「快速挑战战绩结算」卡并带「观看本场回放」按钮（快速挑战服务端也保存了 `last_battle_json`，因此直接调 `lastReplay()` 即可回放刚才那场！））。
     - `玩法说明`（`data-testid="wood-war-btn-help"`）：点击弹出帮助浮层，完整显示 `texts 20544` 玩法原文（分段换行）和奖励规则说明（里程碑、前 50 名日结奖励区间表，直接从种子或 info 接口返回的 `rankRewardTiers` 格式化 `texts 20581` 模板生成「战绩排名奖励：第1~50名…」预览，不写死英文）。
   - **右侧/下方「今日前十排行」列表**（`data-testid="wood-war-ranking-list"`）：
     - 表头：名次 | 主公 | 层级 | 斩敌 | 伤害；
     - 前 10 名逐行渲染（1~3 名金色高亮徽章），不足 10 人时有几人显示几人 + 空行提示「虚位以待，快来挑战登榜！」；列表底部固定一行「我的排名：第 X 名 / {rank}名以外」。
3. **多段连斩回放衔接器（不修改全局战斗引擎与 `SpectateBattleOverlay` 代码）**：
   - 现有 `openReportReplay`（`apps/client/src/ui/panels/wp15/Wp15Shared.tsx:62`）接收单场 `report` 并用 `useSpectateStore.getState().open(...)` 打开 `SpectateBattleOverlay`（已全局挂载在 `App.tsx:246`）。
   - 木人的 `replayPayload.reports` 是 `BattleReport[]`（长度 1..10 段），`startTurnIndices` 是各段起始回合。
   - 在 `WoodWarPanel.tsx` 同目录新建一个**回放连播控制浮层 `WoodWarReplayChainBar.tsx`**（或直接内嵌在 `WoodWarPanel.tsx` 底部固定条中，随 `<Wave7aOverlays />` 一起挂在 `HudRoot` 末尾，放在 `z-[130]` 位置高于普通弹窗但不遮挡战斗底部按钮，位置放在屏幕顶部居中偏下 `top-4 left-1/2` 区域）：
     - 当用户点「观看连斩回放」时：把 `{ reports, startTurnIndices, currentIndex: 0, autoNext: true }` 存入组件 state（或 `woodWarReplayChain` 小状态），立即调用 `openReportReplay(reports[0], { won: true, title: \`木人机关 第X层 第1/\${N}段\`, opponentName: '机关木人' })` 打开第 1 段战斗 3D 回放；
     - 顶部悬浮衔接条显示「木人连斩回放：第 {idx+1} / {N} 段」以及两个按钮：「下一段」（`data-testid="wood-war-replay-next"`，仅当 `idx < N - 1` 时显示可点）和「关闭连播」；
     - 点击「下一段」调 `openReportReplay(reports[idx+1], ...)` 重新 `spectateStore.open` 播放下一段（`useSpectateStore.getState().open` 可直接替换当前播放内容，先 Read `useSpectateStore` 的 `open` 签名确认调用参数一致 —— 直接用 `openReportReplay` 辅助函数最省事，它内部已经处理了 `report` 转 viewer perspective 和 title 构造）；
     - 自动连播：检测 `useSpectateStore` 中播放进度是否结束（`const playing = useSpectateStore(s => s...)` —— 如果不确定 spectateStore 字段名，**就不做自动检测，改成手动「下一段」按钮 + 「一键下一段」**，简单可靠 100% 不会卡！把「自动连播」改为提供一个勾选框「自动连播」配合轮询检查 spectateStore 是否关闭（`isOpen === false` 时若还有下一段则自动开下一段），**保底方案：手动点「下一段」按钮一定可以完整看完全部波次回放**。任务卡验收只要求手动「下一段」按钮可用！）。
   - 注意回放视角：`simulateBattle` 返回的 `report` 对玩家方本来就是 `'PLAYER'` 视角，`openReportReplay(report, { won, title, opponentName })` 内部调 `toViewerPerspective` —— 先 Read `Wp15Shared.tsx:62-90` 确认 `openReportReplay` 的参数类型要求（是否需要 `report` 满足 `ReportLike` 特定字段如 `initialUnits`/`meta`）。`replays` 表里的 `reportJson` 就是 `JSON.stringify(battleReport)`（`battleReport` 来自 `simulateBattle`），所以直接把它传给 `openReportReplay` 与 WP15 回放是同一数据格式，完全兼容。

#### 9. 先红后绿测试清单（后端 + 前端，真实断言）

**后端 `apps/server/src/__tests__/wave7-wood-war.test.ts`**：
1. **业务日 20:00 边界测试**：`getWoodWarDayKey` 在 UTC+8 `19:59:59` 与 `20:00:00` 前后值相差 1 天；`getWoodWarNextRefreshMs` 在 `19:00` 时指向当日 `20:00`（差 3600 秒），在 `21:00` 时指向次日 `20:00`（差 23 小时）；`calcWoodWarUiLevel` 断言 `(0)=0, (29)=0, (30)=1, (34)=1, (35)=2, (185)=32`。
2. **种子完整性测试**：32 个模板 `id` 1..32、`challenge_level` 30 到 185 步长 5；`armyCatalog` 覆盖 `wavesByCampaign` 所有引用的 `armyId`（零缺失）；每个 campaign 的 9 波每组恰好 8 个木人 ID。
3. **Lv.30 门禁硬锁测试**：创建 Lv.29 玩家，带有效 token 调 `GET /api/v1/wood-war/info` 断言 HTTP 403、`code === 'PREREQUISITE_NOT_MET'`、`details.requiredLevel === 30`；把等级升到 30 后返回 200，初始状态 `rank === 0`（`init`）、`next_challenge_level === 30`、第 1 层参数对应 `idcampaign = 201`、`fast_challenge_left_times` 为 1 但非 VIP≥3 不可快速挑战。
4. **多段连斩纯模拟确定性测试**：固定 `seed`、固定一套测试玩家 `BattleUnitSnapshot`（例如用 `buildConfiguredEnemyUnits` 造 3 个 50 级 4 星玩家方单位改 `side:'PLAYER'` 作输入）调用两次 `simulateWoodWarRun`：两次返回的 `waveCount, enemyCount, totalDamage, roundsUsed, reports.length, startTurnIndices` **完全一致**（确定性可复现）；断言 `startTurnIndices` 首元素为 0、后续元素严格递增且 `roundsUsed <= 10`；断言每段敌方名字都是「木人」开头（验证 `nameOverride` 生效）；若只全歼部分波次或 10 回合用尽可能产生 `reports.length >= 2`（用超强测试玩家高属性构造一场至少打过 2 波的模拟，断言 `reports.length >= 2` 且跨段玩家 HP 继承：`reports[1]` 初始玩家 HP 不超过前段存活血量，可用断言前段 `finalUnits` 有残血而第二段依然能正常跑通）。
5. **正常挑战写库与三态流转**：Lv.30 玩家配置好上阵武将后 POST `/challenge` 返回 200，含 `startTurnIndex` 和 `rewardStatus`；随后 GET `/info` 返回 `rank >= 1`（`PlayState.no` 或 `PlayState.ok`），且 `GET /wood-war/ranking` 榜单中包含该玩家名字；`stamina`（玩家体力）挑战前后**完全不变**。
6. **里程碑达成、领奖与防重复领取**：通过真实挑战（或先给玩家配置高战力阵容去低层挑战确保击败波数 `>= 1`）产生可领里程碑（如击败至少 1 波解锁第 1 层里程碑），断言 `/info` 中 `can_take === true` 且 `bonuses` 非空；POST `/claim` 返回 `claimed: true, expGranted > 0` 且玩家 `exp` 或 `level` 确实增加；紧接着**再次 POST `/claim`** 断言返回 `claimed: false, expGranted: 0` 且玩家经验**不再增加**；再次 POST `/challenge` 未刷新更高里程碑时不会重复发出已领层奖励。
7. **每日不限次普通挑战**：同一玩家连续发起 5 次 `/challenge` 请求（不传间隔时钟），5 次全部返回 HTTP 200 成功，不因次数限制拒绝（验证与 WP11 木人巷每日次数完全隔离）。
8. **升层规则**：用 `simulateWoodWarRun` 或直接对极强阵容在 Lv.1（30级）层挑战（构造高等级玩家阵容例如 120 级武将去打 30 级木人）验证若击败波数 `waveCount >= 5`，响应 `levelFinished === true` 且下次 `info.player.next_challenge_level` 从 30 变为 35（`calcWoodWarUiLevel(35) === 2` 第 2 层）；反之构造很弱阵容若未达 5 波，`next_challenge_level` 保持 30 不变。
9. **快速挑战 VIP 与次数规则**：VIP0 玩家调 `/fast-complete` 返回 HTTP 403 `PREREQUISITE_NOT_MET`；将玩家 `vipLevel` 更新为 3 后调 `/fast-complete` 成功（消耗 1 次次数，`fast_challenge_left_times` 变为 0，返回 `state` 为 `'REWARD'` 或 `'FINISH'`，且 `/info` 有 `last_battle_json` 可回放）；再次调 `/fast-complete` 返回错误提示含「今日已用完快速挑战，每天20:00刷新快速挑战」。
10. **跨 20:00 日切重置（保留爬层等级）与 20:00 排名日结发奖**：
    - 先在时钟 T1 = UTC+8 某日 `19:30` 让玩家 A 打出有效最佳战绩并领奖/不领奖，同时让玩家 B 也打出战绩（A 排名高于 B），记录玩家 A 此时 `next_challenge_level`（若已升到 35 更好）与当前 `reputation` 货币余额；
    - 把时钟推进到当日 `20:01`（跨 20:00 切换点），调用 `GET /wood-war/info`（带玩家 A token）触发惰性日结；
    - 断言：玩家 A 的 `day_key` 变成新业务日，当日 `best_wave_count` 重置为 0（`rank` 对新的一天回到 0 `init` 态，因为新的一天还没打！），快速挑战剩余次数恢复为 1，但 `next_challenge_level` **保持跨天前的值不变**（爬层进度没丢！）；
    - 断言：玩家 A 收到了第 1 名的日结奖励（`player_reputation` 声望或 `wp7_player_currencies` 的 `reputation` 比日结前增加了配置第 1 名的 `reputation: 1000` —— 用 SQL/仓储查询 `reputation` 数值直接前后对比，同时玩家 `exp`/`level` 也增加）；
    - 再次推进时钟或换另一个玩家请求触发同一日结，验证 `wave7_wood_war_settlements` 中该日该玩家仍**只有 1 行记录**，声望不会重复加第二次！
11. **隔离性测试（与 WP11 木人巷互不干扰）**：玩家挑战一次木人机关后，查询 WP11 `player_dungeon_daily` 表（`dungeons` 相关仓储）确认 WP11 木人巷的 `clears` 次数没有任何变化，且 `wp11-pve` 的关卡/商店测试不受影响。
12. **备份排除测试**：导出玩家备份，`tables` 导出的表键集合中不包含 `wave7_wood_war_profiles` / `wave7_wood_war_daily_best` / `wave7_wood_war_settlements`。

**前端 `apps/client/src/__tests__/wave7-wood-war-ui.test.tsx`**（渲染 `<WoodWarPanel />` 交互测试，mock `woodWarApi`）：
13. 渲染 `init` 状态数据：显示「木人机关」标题、「第1层(30级)」、挑战按钮，不显示领奖按钮；点击「玩法说明」弹出含「战斗持续10回合」与「每天20:00」原文的说明层。
14. 渲染 `ok` 状态数据（`can_take: true`、有 `bonuses`）：显示领奖按钮与奖励预览；点击领奖调用 `woodWarApi.claim` 一次并展示获得经验值提示。
15. 点击「挑战」按钮调用 `challenge` 后弹出本次战绩结算（波数、连斩、伤害、升层提示正确渲染）；模拟点击「观看连斩回放」调用回放打开逻辑（mock `openReportReplay` 断言传入第 1 段 report），出现「下一段」衔接按钮，点击「下一段」调用 `openReportReplay` 传入第 2 段 report。
16. VIP 3 玩家有快速次数时可点击快速挑战；次数为 0 时点击快速挑战显示「今日已用完快速挑战，每天20:00刷新快速挑战」提示而不报错崩溃；面板中不出现任何内部字段名（`idcampaign`、`armyId`、`cooldown_id` 等）或 `#c=` 控制码。

#### 10. 执行步骤 Checklist 与 MuMu 真机 DoD

**Checklist（逐步执行）**：
- [ ] Step 1：确保 §一 底座文件已存在于当前分支（`wave7-ddl.ts`、`wave7-rewards.ts`、`wave7-seeds.ts`、`wave7-common.ts`、`Wave7Dialog.tsx`），缺失则按 §一 落盘。
- [ ] Step 2：在 worktree 根目录运行 `node scripts/extract/emit-wave7-seeds.mjs --only=wave7-wood-war.json`，Read 生成的 `data/tables/seed/wave7-wood-war.json` 头 30 行确认格式正常。
- [ ] Step 3：先写 `wave7-wood-war.ts`（shared 公式）和 `wood-war-battle.ts`（战斗模拟器），写测试 #1、#2、#4（RED：文件未建全先红 → 补全后 GREEN 验证模拟器确定性）。
- [ ] Step 4：落盘 schema、DDL、service、routes、`backup-repository.ts` 排除项与 `routes/index.ts` 注册；先写后端测试 #3、#5~#12（RED → GREEN）逐个跑绿，执行命令：
  `pnpm --filter @js/server exec vitest run --maxWorkers=10 src/__tests__/wave7-wood-war.test.ts`
- [ ] Step 5：跑 `wave-6-foundation.test.ts`、`backup-coverage.test.ts` 与 WP11 副本相关测试（Grep `wood_lane` 或 `/dungeons` 找到的旧测试文件）确保零回归；跑 server 与 shared 的 `tsc --noEmit`。
- [ ] Step 6：实现前端 API、`WoodWarPanel.tsx`、回放衔接组件，修改 `Wave7aOverlays.tsx`、`Wave7aDockButtons.tsx`（以及可选的 WP11 面板独立入口按钮），先写前端测试 #13~#16（RED → GREEN），跑：
  `pnpm --filter @js/client exec vitest run --maxWorkers=10 src/__tests__/wave7-wood-war-ui.test.tsx src/__tests__/wp15-social-ui.test.tsx src/__tests__/feature-gate-ui.test.tsx`
  `pnpm --filter @js/client run check:webview-css`（确认脚本名 `check:webview-css` 存在，若叫其他名以 `apps/client/package.json` 的 scripts 为准，参考 Wave 6 任务单用的 `pnpm --filter @js/client run check:webview-css`）
  `pnpm --filter @js/client exec tsc -p tsconfig.json --noEmit`
- [ ] Step 7：精确 `git add` 本卡涉及文件，`git commit -m "feat(phase7-wood): implement wood-war multi-wave challenge and daily rank settlement"`。

**MuMu + PG16 真机验收步骤与 DoD**：
1. 用 `cdp-eval.mjs` 打开应用内登录页登录一个 Lv.30 以上测试账号（没有则先用 GM/测试种子建 Lv.30 角色），打开玩法抽屉点「木人机关」（或高阶副本面板里的「木人机关」按钮）。
2. 确认窗口标题为「木人机关」，有「第 1 层（30 级）」目标、倒计时、「挑战」「玩法说明」按钮和右侧排行列表，无英文内部字段、无 `#c=` 控制码。
3. 点「玩法说明」截图确认显示原版 `20544` 规则全文（10 回合、5 波升层、不限次数、20:00 发奖）。
4. 点「挑战」，等后端模拟完成后弹出连斩结算框（显示击败几波、连斩数、总伤害、是否升层）；点「观看连斩回放」，确认进入 `SpectateBattleOverlay` 真实 3D 战斗回放且敌人为木人名称；若有多段，点「下一段」成功衔接下一段战斗。
5. 若界面出现「领奖」按钮，点击领取经验值，确认弹出获得经验奖励提示且玩家主公经验/等级提升；再次进入确认已领的里程碑不会重复出现。
6. 回主城打开 WP11「木人巷」确认其关卡、三星和次数保持原样完全未受影响；截图存档到验收目录。

---

---

## §三 Wave 7B 洛书阵核拼图落地任务

- **波次分支与 worktree**：分支 `feat/phase-7b-formation-core`，工作树 `E:\google\workspace\js\worktrees\phase-7b`（从最新 `main` 切出；若底座文件未合入 `main`，先按 §一 落盘同名文件）。
- **波次任务**：`T7-B1`（06 洛书阵核拼图）。

---

### `T7-B1` 06 洛书阵核拼图落地任务卡（基于 `PHASE-7-PREP-06-LUOSHU.md` 定稿）

#### 1. 基本信息、消歧与文件清单
- **对应 BACKLOG 编号**：06「06 洛书阵核拼图」；前置调研文档：`docs/plans/PHASE-7-PREP-06-LUOSHU.md`（本卡在其基础上把 §三「建议设计」与 §四「待确认」全部拍板定死，执行者无需再做任何产品决策）。
- **与已上线「洛书（阵容预设切换）」严格隔离**：
  - `ui_buttons.id=90` 的 `formation_set`「洛书」与 `services/formations.ts` 中的 `listFormationSets / saveFormationSet / activateFormationSet`（L353 / L694 / L813，`formation_sets` 与 `formation_set_heroes` 表）是**多套阵容保存与切换预设**，继续保留原名、原接口、原功能不动；
  - 货币 93 在 `wp7_player_currencies` 中的 `currency_id` 字符串是 `'formation_set'`（中文标签「洛书」）—— 注意：它只是一个**货币字符串 ID**，与「阵容预设」共用字符串不影响数据表隔离！本卡把它定义为**「阵核突破精华」货币**（UI 中展示名称为 **「洛书精华」** 以免和阵容预设功能名混淆；底层 `currencyId` 仍用已注册在 `ORIGINAL_TREASURE_REWARD_SPECS[93]` 的 `'formation_set'`，不改货币映射表，避免影响 `reward-display.ts:111` 等其他模块！UI 展示文字写「洛书精华（突破材料）」即可，文字自解释）。
  - 本卡阵核拼图以**独立弹窗「洛书·阵核」**呈现（与现有「阵容预设/洛书阵容」完全分离，玩家一眼分得清）。正式入口统一为：`HudRoot.tsx` 挂载 `<FormationCoreModalHost />` + `GameplayMenuDock.tsx` 菜单兜底按钮 `FormationCoreDockButton`（`data-testid="wave7-dock-formation-core"`，文本「洛书阵核」）。
- **门禁等级**：主公 **Lv.1**（`unlockFeature: 'formation'`，与布阵功能同解锁门槛；`requireAuthAndMinLevel(ctx, 1, '洛书阵核', 'formation')`）。
- **新建文件（11 个）**：
  1. `data/tables/seed/wave7-formation-core.json`（附录 A 脚本生成）
  2. `packages/shared/src/schemas/wave7-formation-core.schema.ts`
  3. `packages/shared/src/formulas/wave7-formation-core.ts`（纯函数：形状旋转、坐标归一化、摆盘校验、主位共鸣判定、属性加成计算与叠加到单位）
  4. `apps/server/src/db/wave7-formation-core.schema.ts`（3 张新表的 DDL、Drizzle、ensure、备份导出表集合）
  5. `apps/server/src/services/formation-core.ts`
  6. `apps/server/src/routes/wave7-formation-core.ts`（PREP-06 的 5 个接口 + 自循环必需的 `decompose` 分解、`forge` 凝练，共 **7 个端点**）
  7. `apps/server/src/__tests__/wave7-formation-core.test.ts`
  8. `apps/client/src/net/wave7-formation-core-api.ts`
  9. `apps/client/src/ui/wave7/FormationCorePanel.tsx`（阵核棋盘拼图面板，既可作为独立弹窗内容，也可嵌入阵型面板页签）
  10. `apps/client/src/ui/wave7/FormationCoreModalHost.tsx`（独立浮层宿主与 zustand store，供菜单兜底按钮直接打开）
  11. `apps/client/src/__tests__/wave7-formation-core-ui.test.tsx`

**允许修改的既有文件（精确最小改动）**：
- `packages/shared/src/index.ts`：追加 schema 与 formula 两行导出。
- `packages/shared/src/schemas/formations.schema.ts`：仅 L173 `reserved: z.literal(true)` → `reserved: z.boolean()`（契约变更 `CC-01`）。
- `apps/server/src/services/formations.ts`：
  - L165 附近 `luoshu: { level: luoshuLevel, reserved: true, note: LUOSHU_RESERVED_NOTE }` 中的 `reserved: true` 改为 `reserved: false`；
  - L51 `LUOSHU_RESERVED_NOTE` 文案更新为 `'洛书阵核已开放，可在阵容面板「洛书·阵核」页签摆放与升级棋子激活战斗加成。'`（schema 只要求 `note: z.string().min(1)`，旧测试未断言 note 原文，已 Grep 核实全仓仅此两处引用）；
  - **不动** `buildFormationOptions` 的 `luoshuLevel` 来源（继续读 `formationRow?.luoshuLevel ?? 0`，它将由阵核升级同步写入 `formations.luoshu_level` 列，实现 PREP-06「复用 `luoshu_level` 作为总等级」的设计）；不动 `updateFormation`、`saveFormationSet`、`activateFormationSet`（它们都已保留现有 `luoshuLevel`（L266、L853 原代码就是读 `formationRow?.luoshuLevel ?? 0` 写回），因此切阵型或切预设**不会冲掉阵核总等级**！）。
- `apps/server/src/services/battle-context.ts`：仅修改 `loadPlayerBattleContext`（L143–192），把阵核加成叠加到返回的 `context.units` 上（详细代码见 §8），**不改 `buildPlayerBattleContext` 同步纯函数的参数签名**（避免影响直接调它的旧单测）。
- `apps/server/src/routes/index.ts`：注册 `wave7FormationCoreRoutes`。
- `apps/server/src/db/backup-repository.ts`：在 `listBackupTables()` 中接入 `player_formation_core_pieces` 与 `player_formation_core_state`（纯个人养成表，`backup: true`），把 `wave7_formation_core_orders`（订单账本）加入 `BACKUP_TABLE_EXCLUSIONS`。
- `apps/server/src/__tests__/wp4-formations.test.ts`：仅 L119 一行按 `CC-01` 修改（见 §7），其余断言一字不动。
- 前端正式入口（定稿唯一方案）：使用本卡新建的独立浮层 `FormationCoreModalHost.tsx`（内含 zustand store 的 `open` 状态与 `<FormationCorePanel />`）挂到 `HudRoot.tsx`，并从该文件导出 `<FormationCoreDockButton />`（`data-testid="wave7-dock-formation-core"`，文本「洛书阵核」）挂到 `GameplayMenuDock.tsx` 底部抽屉区（`</FloatingDrawer>` 前）。**不修改既有 `apps/client/src/ui/panels/formation/FormationSetsPanel.tsx`**（已核实该文件是 91 行受控 props 子组件且受 `p9-wp4-formations` 测试保护，不动它即可保证旧阵容预设功能零回归）。

#### 2. 原版真源证据与 `PREP-06` §四待确认项拍板

- **原版 5 个运行时镜像结构**（`source/dbdata/game/net/data/StoC/`，PREP-06 已核实，无配置表、无 `FormationCore` 网络协议、无客户端渲染逻辑）：
  - `db_formation_core_initialization`：`idpiece_type, initial_param`；
  - `db_formation_core_piece_info`：`id, pieceid, node_posx, node_posy`；
  - `db_formation_core_piece_template`：`id, piece_type, attribute(string), rank`；
  - `db_formation_core_upgrade`：`idlevel, piece_type, param, active_limit_break`；
  - `db_formation_core_upgrade_resource`：`id, level, need_treasure, param0, param1`。

- **`PREP-06` §四三个待确认项正式拍板（本卡定案，执行时严格照此实现）**：

  **拍板 1：棋子形状与棋盘尺寸（自研，全字段写入种子配置）**
  - 棋盘为 **4×4 共 16 格**（`node_x ∈ {0,1,2,3}`，`node_y ∈ {0,1,2,3}`），与原版阵型 4×4 棋盘概念一致（`BattleUnitSnapshot.gridRow/gridCol` 注释即为「4×4 阵法棋盘行列（0..3）」）。
  - 16 格分为主阵位格（上两行 y=0,1 共 8 格，`isMain = true`，映射 `location` 1..8）与辅阵格（下两行 y=2,3 共 8 格，`isMain = false`，映射 `location = 0`）。映射表在种子 `board.cells` 中逐项给出。
  - **主位共鸣规则**：某棋子所占用的所有格子**全部**落在主阵位格（`isMain` 全 true）时，该棋子的属性贡献乘以 `board.mainNodeMultiplier`（**1.25 倍**，种子字段可配）；只要有任一格在辅阵格，倍率为 1。这鼓励玩家把多格大形状巧妙拼进主位区（拼图策略核心）。
  - 10 种棋子模板（`id` 与 `pieceType` 均 1..10 一一对应）：

    | `id`/`pieceType` | 中文名（自研展示名） | `rank` | `attribute`（合法 `FormationEffectKey` 键） | 中文属性名 | `baseValue`（1级基础小数） | `shape`（相对坐标 `[[x,y],...]`） | 初始发放个数 |
    | --- | --- | --- | --- | --- | --- | --- | --- |
    | 1 | 破军残片 | 1 | `dmgBonus` | 伤害加成 | 0.015（1.5%） | `[[0,0]]`（1格点） | 2 |
    | 2 | 玄龟甲片 | 1 | `dmgReduction` | 伤害减免 | 0.012（1.2%） | `[[0,0],[1,0]]`（横2格） | 2 |
    | 3 | 疾风灵片 | 1 | `hitRate` | 命中率 | 0.015（1.5%） | `[[0,0],[0,1]]`（竖2格） | 2 |
    | 4 | 嗜血魔核 | 2 | `critRate` | 暴击率 | 0.018（1.8%） | `[[0,0],[1,0],[0,1]]`（L形） | 2 |
    | 5 | 金刚盾魂 | 2 | `blockRate` | 格挡率 | 0.018（1.8%） | `[[0,0],[1,0],[1,1]]`（反L） | 2 |
    | 6 | 幻影流光 | 2 | `dodgeRate` | 闪避率 | 0.015（1.5%） | `[[0,0],[0,1],[1,1]]`（旋L） | 2 |
    | 7 | 洞察玄晶 | 2 | `critResist` | 抗暴率 | 0.016（1.6%） | `[[0,0],[1,0],[2,0]]`（横3格） | 2 |
    | 8 | 龙威神玉 | 3 | `initiative` | 先制 | 0.02（2.0%） | `[[0,0],[1,0],[0,1],[1,1]]`（2×2田字） | 1 |
    | 9 | 无双战魂 | 3 | `dmgBonus` | 伤害加成 | 0.024（2.4%） | `[[0,0],[1,0],[2,0],[1,1]]`（T形） | 1 |
    | 10 | 混元道印 | 3 | `counterRate` | 反击率 | 0.022（2.2%） | `[[0,0],[1,0],[0,1],[1,1],[2,0]]`（P形5格） | 1 |

  - 初始发放合计 `7*2 + 3 = 17` 个 1 级棋子（`initialParam = 1` 对应初始等级 1 级），首次开启阵核时一次性发放到背包（不自动摆盘，让玩家自己体验拼图摆放），并额外赠送 **100 个货币 93**（`firstUnlockBonus.formationSetCurrency = 100`，用于让玩家首次即可体验 1 次突破）。只在首次初始化（`initialized` 从 0 变 1）时发一次。

  **拍板 2：`need_treasure` 货币映射（写死在 `upgradeResources` 与 `limitBreakResources` 行结构中）**
  - `need_treasure = 4` → 原版 `treasure_type` 4 铜钱：扣 `players.copper`（扣费代码已验证 `players.copper` 列存在）；
  - `need_treasure = 5` → 原版 `treasure_type` 5 灵气：扣 `players.spirit`（`players.spirit` 列已验证存在，`rewards.ts:110-112` 也是直接加减该字段）；
  - `need_treasure = 93` → 货币 93 洛书精华：调 `repos.wp7.currencies.trySpend(playerId, 'formation_set', amount, now)` 扣 `wp7_player_currencies` 中的 `'formation_set'`；
  - 遇到其他 `need_treasure` 值一律抛 `appError('INTERNAL_ERROR', ...)`（fail-loud，绝不静默漏扣费）。
  - 棋子升级费用（`upgradeResources`）：按当前等级 `level`（1..9）筛选所有匹配行（每级 2 行：铜钱 `8000*level` + 灵气 `200*level`），在事务内一次性检查并扣减两项资源（先锁玩家行，再统一更新 `copper`/`spirit`，任一不足抛 `INSUFFICIENT_RESOURCES` 全部回滚，绝不扣一半！）。
  - 突破费用（`limitBreakResources`）：按目标突破阶 `targetStage`（1..5）筛选匹配行，含 `need_treasure = 93`（货币 93 洛书精华：50/100/180/300/500）与 `need_treasure = 4`（铜钱：50,000/100,000/180,000/300,000/500,000）两行。

  **拍板 3：是否复用货币 93 `formation_set`「洛书」作为材料 —— 是，且建立「产消闭环」绝不成为死货币！**
  - **产出侧**：玩家通过「分解冗余棋子」（`decompose`）产出货币 93 —— 公式来自种子 `decomposeRule`：每个被分解棋子返还 `decomposeRule.baseByRank * piece.rank + decomposeRule.perLevelExtra * piece.level` 个货币 93（即 rank1 的 1 级棋子分解得 `20*1 + 5*1 = 25` 个！rank2 1 级得 `45` 个、rank3 1 级得 `65` 个；10 级 rank1 分解得 `20 + 50 = 70` 个）。发放方式用 `applyRewards` 发 `resolveOriginalTreasureReward(93, amount)`（它返回 `CURRENCY('formation_set')` 真实入账 `wp7_player_currencies`）。加上首次开启赠送的 100 个，玩家一进来分解 2 个冗余棋子或直接用手里的 100 精华就能完成第 1 次突破（耗 50 精华 + 5 万铜钱）！
  - **消耗侧**：所有突破（`limit-break`）都消耗货币 93 与铜钱，把阵核 `active_limit_break` 从 0 提升到最高 5 阶（`maxLimitBreak = 5`）。
  - **突破的两重真实收益**：
    1. **解锁更高棋子等级**：棋子升到目标等级 `targetLv` 时，查 `upgrades` 中 `(piece_type, idlevel=targetLv)` 行的 `active_limit_break` 字段，要求阵核当前 `active_limit_break >= 该行 active_limit_break`（配置：`Lv.1~5` 要求突破 0 阶；`Lv.6~8` 要求突破 1 阶；`Lv.9~10` 要求突破 2 阶）。不突破就无法把棋子升过 5 级！
    2. **全局阵核效果增幅**：每 1 阶突破让所有已放置棋子的属性加成再乘以 `(1 + active_limit_break * limitBreakEffectMultPerStage)`（`limitBreakEffectMultPerStage = 0.1`，即每阶 +10%，满 5 阶 +50%）。

- **升级曲线 `upgrades`（预生成 100 行 = 10 种 `piece_type` × 10 个 `idlevel` 全在种子里）**：
  - 每行 `{ idlevel, piece_type, param, active_limit_break }`，其中 `param` 为该等级的**基础值倍率**：
    `Lv.1..10` 对应 `param` = `[1.0, 1.25, 1.5, 1.8, 2.1, 2.5, 2.9, 3.4, 4.0, 4.7]`；
  - 单个已放置棋子的最终属性加成小数公式（精确、可单测）：
    `finalValue = template.baseValue * upgradeRow.param * (isFullMainNode ? board.mainNodeMultiplier : 1) * (1 + state.activeLimitBreak * cfg.limitBreakEffectMultPerStage)`
  - 汇总该玩家所有已放置棋子的贡献到 9 个 `FormationEffectKey` 键（按 `template.attribute` 累加），每个键汇总结果四舍五入到 4 位小数（`Math.round(v * 10000) / 10000`）消除浮点尾巴（例如 `0.015 + 0.015` 精确存为 `0.03` 而非 `0.030000000000000002`）。

#### 3. 阵核总等级 `level` 与 `formations.luoshu_level` 同步规则（重要：保护旧测试）

- 阵核总等级定义为：**当前所有已放置在棋盘上的棋子的等级之和**（`placed === 1` 的所有行 `level` 求和；一个棋子都没放时为 `0`）。
- `player_formation_core_state.level` 保存这个总等级，同时每次发生摆放/移动、卸下、升级、凝练（不影响）、分解、突破后都在同一事务内把它同步到 `formations.luoshu_level` 列：
  - 读取 `const formRow = await repos.formations.findByPlayerId(playerId);`
  - 若 `formRow` 存在：调用 `await repos.formations.upsert(playerId, formRow.slots, now, { formationTemplateId: formRow.formationTemplateId, luoshuLevel: totalLevel })`（`slots` 与 `formationTemplateId` 原样保留，`formations.ts:267` 已核实 `upsert` 接受第 4 参数 `{ formationTemplateId, luoshuLevel }`；落盘前 Read `formRow` 类型确认 `slots` 字段名与 `upsert` 入参一致）。
  - 若 `formRow` 为 null（新玩家尚未存过阵型）：不用新建 `formations` 行（`luoshuLevel` 本来默认 0），或走 `formations` 原有默认初始化逻辑；等玩家有 `formRow` 后再同步也不迟（阵核 state 表自己有 `level`）。
- **为什么这样能过旧测试**：
  - 新玩家初始未摆放棋子，`totalLevel = 0`，`formations.luoshu_level` 仍为 0 → `wp4-formations.test.ts:104` 和 `:169` 的 `expect(luoshuLevel).toBe(0)` **原样通过不改**！
  - 玩家没摆阵核棋子时，叠加函数对所有加成键为 0 直接返回原 unit → `wp4-formations.test.ts:170` `expect(persisted.formationEffects?.hitRate).toBe(0.2)` **原样通过不改**！（注意：`player/state` 的 `formationEffects` 字段继续由原有阵型投影逻辑计算，我们**不改** `player/state` 的 `formationEffects` 字段结构，阵核额外加成体现在战斗快照与阵核面板属性预览中，避免破坏 L170 类型与值断言。）

#### 4. `CC-01` 契约变更执行步骤（精确 3 处，逐一核对）

- **变更理由**：06 洛书阵核正式实装后，原「洛书仅为预留占位」的描述不再成立，`reserved` 必须变为布尔字段并返回 `false`。
- **修改点 1**：`packages/shared/src/schemas/formations.schema.ts` L171–175：
  ```ts
  luoshu: z.object({
    level: NonNegInt,
    reserved: z.boolean(), // CC-01：阶段7洛书阵核上线，预留标记改为布尔
    note: z.string().min(1),
  }),
  ```
- **修改点 2**：`apps/server/src/services/formations.ts` L165（在 `buildFormationOptions` 中）：
  `luoshu: { level: luoshuLevel, reserved: false, note: LUOSHU_RESERVED_NOTE },`（同步更新 L51 常量文案，见 §1）。
- **修改点 3**：`apps/server/src/__tests__/wp4-formations.test.ts` L119：
  `expect(options.luoshu.reserved).toBe(false);`（紧邻上方加注释 `// CC-01 契约变更：阶段7洛书阵核上线解除 reserved=true 预留标记；下方 luoshuLevel===0 与 formationEffects 断言保持不变`）。
- **前后验证**：改前 Grep 全仓 `luoshu` 相关测试确认其他引用点；改后运行 `pnpm --filter @js/server exec vitest run --maxWorkers=10 src/__tests__/wp4-formations.test.ts` 确认全文件绿。

#### 5. 数据库 3 张表（`apps/server/src/db/wave7-formation-core.schema.ts`）

按 §1.1 DDL ensure（`moduleKey = 'wave7-formation-core'`）与 §1.2 Drizzle 模板编写（主键/唯一索引严格如下）：

1. `player_formation_core_pieces`（**纳入个人存档备份 `backup: true`**）：
   - `player_id TEXT NOT NULL`
   - `piece_uid TEXT NOT NULL`（实例唯一 ID，`randomUUID()`）
   - `piece_id ${big} NOT NULL`（对应模板 `id` 1..10，对齐 `db_formation_core_piece_info.pieceid`）
   - `piece_type ${big} NOT NULL`（1..10）
   - `level ${big} NOT NULL DEFAULT 1`（棋子等级 1..10）
   - `node_x ${big} NOT NULL DEFAULT -1`（在棋盘时 0..3；背包中为 -1）
   - `node_y ${big} NOT NULL DEFAULT -1`
   - `rotated ${big} NOT NULL DEFAULT 0`（顺时针旋转次数 0..3）
   - `placed ${big} NOT NULL DEFAULT 0`（0=背包未放置，1=已放置到棋盘）
   - `created_at ${big} NOT NULL`、`updated_at ${big} NOT NULL`
   - `PRIMARY KEY (player_id, piece_uid)`，索引 `idx_w7_fcp_player_placed (player_id, placed)`。
2. `player_formation_core_state`（**纳入个人存档备份 `backup: true`**）：
   - `player_id TEXT NOT NULL PRIMARY KEY`
   - `level ${big} NOT NULL DEFAULT 0`（总等级 = 已放置棋子等级之和）
   - `active_limit_break ${big} NOT NULL DEFAULT 0`（突破阶 0..5，字段名对齐 `db_formation_core_upgrade.active_limit_break`）
   - `initialized ${big} NOT NULL DEFAULT 0`（是否已发过首次初始棋子与奖励：0 否，1 是）
   - `updated_at ${big} NOT NULL`
3. `wave7_formation_core_orders`（**排除个人备份 `BACKUP_TABLE_EXCLUSIONS`：「阵核扣费/分解/凝练幂等订单凭证，防止回档重复刷奖励」**）：
   - `player_id TEXT NOT NULL`、`request_id TEXT NOT NULL`、`action_type TEXT NOT NULL`（`'upgrade'|'limit-break'|'decompose'|'forge'`）
   - `result_json TEXT NOT NULL DEFAULT '{}'`、`created_at ${big} NOT NULL`
   - `PRIMARY KEY (player_id, request_id)`。

**Drizzle 表对象导出与备份接入**：
- 导出 `getWave7FormationCoreTables(dialect = getActiveSchemaDialect())` 返回 `{ playerFormationCorePieces, playerFormationCoreState, wave7FormationCoreOrders }`。
- 导出 `getWave7FormationCoreBackupTables()` 返回只含前两张个人养成表的对象 `{ playerFormationCorePieces: ..., playerFormationCoreState: ... }`（key 名在全库唯一）。
- 在 `backup-repository.ts` 的 `listBackupTables()` L220 `for (const [key, value] of Object.entries(getOnboardingTables())) consider(key, value);` 之后加一行：
  `for (const [key, value] of Object.entries(getWave7FormationCoreBackupTables())) consider(key, value);`
  并在 `BACKUP_TABLE_EXCLUSIONS` 中把 `wave7_formation_core_orders` 排除登记。前两张表的 Drizzle 属性名就叫 `playerId`，`consider` L200 检查 `columns.playerId` 自然通过，纳入备份！

#### 6. 共享公式 `packages/shared/src/formulas/wave7-formation-core.ts` 完整核心代码

```ts
import type { FormationEffectKey, FormationEffects } from './formations.js';
import type { BattleUnitSnapshot } from '../battle/types.js';

export const FORMATION_CORE_ATTR_LABELS: Readonly<Record<FormationEffectKey, string>> = {
  dmgBonus: '伤害加成',
  dmgReduction: '伤害减免',
  hitRate: '命中率',
  critRate: '暴击率',
  blockRate: '格挡率',
  dodgeRate: '闪避率',
  critResist: '抗暴率',
  initiative: '先制',
  counterRate: '反击率',
};

const ALL_KEYS: readonly FormationEffectKey[] = [
  'critRate', 'hitRate', 'dmgReduction', 'blockRate', 'dodgeRate',
  'dmgBonus', 'critResist', 'counterRate', 'initiative',
];

function round4(v: number): number {
  return Math.round(v * 10000) / 10000;
}

function clamp01(v: number): number {
  return Math.min(1, Math.max(0, v));
}

export type Coord = readonly [number, number];

/** 顺时针旋转 rotated 次（0..3），并归一化使最小 x、最小 y 为 0（屏幕坐标 x 向右、y 向下）。 */
export function rotateShapeOffsets(shape: readonly (readonly [number, number])[], rotated: number): Array<[number, number]> {
  const turns = ((Math.floor(rotated) % 4) + 4) % 4;
  let pts: Array<[number, number]> = shape.map(([x, y]) => [x, y] as [number, number]);
  for (let t = 0; t < turns; t += 1) {
    pts = pts.map(([x, y]) => [-y, x] as [number, number]);
  }
  const minX = Math.min(...pts.map((p) => p[0]));
  const minY = Math.min(...pts.map((p) => p[1]));
  return pts
    .map(([x, y]) => [x - minX, y - minY] as [number, number])
    .sort((a, b) => (a[1] - b[1]) || (a[0] - b[0]));
}

export function computeOccupiedCells(
  nodeX: number,
  nodeY: number,
  shape: readonly (readonly [number, number])[],
  rotated: number,
): Array<[number, number]> {
  return rotateShapeOffsets(shape, rotated).map(([dx, dy]) => [nodeX + dx, nodeY + dy] as [number, number]);
}

export interface BoardCellDef {
  x: number;
  y: number;
  location: number;
  isMain: boolean;
}

export interface PlacedPieceLike {
  pieceUid: string;
  pieceId: number;
  nodeX: number;
  nodeY: number;
  rotated: number;
  placed: number;
}

export type PlacementCheck =
  | { ok: true; cells: Array<[number, number]>; isFullMain: boolean }
  | { ok: false; reason: 'OUT_OF_BOUNDS' | 'CELL_OCCUPIED'; message: string; cells: Array<[number, number]> };

export function validatePlacement(input: {
  nodeX: number;
  nodeY: number;
  rotated: number;
  shape: readonly (readonly [number, number])[];
  ignorePieceUid: string;
  otherPlacedPieces: ReadonlyArray<PlacedPieceLike>;
  shapesByPieceId: Readonly<Record<number, readonly (readonly [number, number])[]>>;
  boardCells: readonly BoardCellDef[];
}): PlacementCheck {
  const cells = computeOccupiedCells(input.nodeX, input.nodeY, input.shape, input.rotated);
  const validSet = new Set(input.boardCells.map((c) => `${c.x},${c.y}`));
  for (const [x, y] of cells) {
    if (!Number.isInteger(x) || !Number.isInteger(y) || !validSet.has(`${x},${y}`)) {
      return { ok: false, reason: 'OUT_OF_BOUNDS', message: '棋子超出洛书棋盘边界，请调整位置', cells };
    }
  }
  const occupiedByOthers = new Set<string>();
  for (const p of input.otherPlacedPieces) {
    if (p.placed !== 1 || p.pieceUid === input.ignorePieceUid) continue;
    const sh = input.shapesByPieceId[p.pieceId];
    if (!sh) continue;
    for (const [cx, cy] of computeOccupiedCells(p.nodeX, p.nodeY, sh, p.rotated)) {
      occupiedByOthers.add(`${cx},${cy}`);
    }
  }
  for (const [x, y] of cells) {
    if (occupiedByOthers.has(`${x},${y}`)) {
      return { ok: false, reason: 'CELL_OCCUPIED', message: '该位置与其他阵核棋子重叠，请换一格放置', cells };
    }
  }
  const mainMap = new Map(input.boardCells.map((c) => [`${c.x},${c.y}`, c.isMain] as const));
  const isFullMain = cells.every(([x, y]) => mainMap.get(`${x},${y}`) === true);
  return { ok: true, cells, isFullMain };
}

export function emptyFormationCoreEffects(): Record<FormationEffectKey, number> {
  return { critRate: 0, hitRate: 0, dmgReduction: 0, blockRate: 0, dodgeRate: 0, dmgBonus: 0, critResist: 0, counterRate: 0, initiative: 0 };
}

export interface CoreTemplateInfo {
  id: number;
  pieceType: number;
  attribute: FormationEffectKey;
  baseValue: number;
  shape: readonly (readonly [number, number])[];
}

export interface CorePieceContributionInput {
  pieceId: number;
  level: number;
  nodeX: number;
  nodeY: number;
  rotated: number;
  placed: number;
}

/** 汇总玩家所有已放置棋子的最终 FormationEffects（9 键，无棋子时全 0）。 */
export function computeFormationCoreEffects(input: {
  pieces: readonly CorePieceContributionInput[];
  piecesById: Readonly<Record<number, CoreTemplateInfo>>;
  upgrades: ReadonlyArray<{ piece_type: number; idlevel: number; param: number }>;
  boardCells: readonly BoardCellDef[];
  mainNodeMultiplier: number;
  activeLimitBreak: number;
  limitBreakEffectMultPerStage: number;
}): FormationEffects {
  const acc = emptyFormationCoreEffects();
  const mainMap = new Map(input.boardCells.map((c) => [`${c.x},${c.y}`, c.isMain] as const));
  const lbMult = 1 + input.activeLimitBreak * input.limitBreakEffectMultPerStage;
  for (const p of input.pieces) {
    if (p.placed !== 1) continue;
    const tpl = input.piecesById[p.pieceId];
    if (!tpl) continue;
    const upRow = input.upgrades.find((u) => u.piece_type === tpl.pieceType && u.idlevel === p.level);
    if (!upRow) continue;
    const cells = computeOccupiedCells(p.nodeX, p.nodeY, tpl.shape, p.rotated);
    const isFullMain = cells.every(([x, y]) => mainMap.get(`${x},${y}`) === true);
    const val = tpl.baseValue * upRow.param * (isFullMain ? input.mainNodeMultiplier : 1) * lbMult;
    const key = tpl.attribute;
    acc[key] = round4(acc[key] + val);
  }
  return Object.freeze(acc);
}

/** 将阵核汇总加成叠加到战斗单位快照（全 0 时原样返回同一引用，字节级不变）。 */
export function applyFormationCoreEffectsToUnit(unit: BattleUnitSnapshot, effects: FormationEffects): BattleUnitSnapshot {
  if (ALL_KEYS.every((k) => effects[k] === 0)) return unit;
  const next: BattleUnitSnapshot = {
    ...unit,
    critRate: clamp01((unit.critRate ?? 0) + effects.critRate),
    blockRate: clamp01((unit.blockRate ?? 0) + effects.blockRate),
    dodgeRate: clamp01((unit.dodgeRate ?? 0) + effects.dodgeRate),
    dmgBonus: Math.max(0, (unit.dmgBonus ?? 0) + effects.dmgBonus),
    dmgReduction: Math.min(0.95, Math.max(0, (unit.dmgReduction ?? 0) + effects.dmgReduction)),
  };
  if (effects.hitRate > 0 || unit.hitRate !== undefined) next.hitRate = clamp01((unit.hitRate ?? 0) + effects.hitRate);
  if (effects.critResist > 0 || unit.critResist !== undefined) next.critResist = clamp01((unit.critResist ?? 0) + effects.critResist);
  if (effects.counterRate > 0 || unit.counterRate !== undefined) next.counterRate = clamp01((unit.counterRate ?? 0) + effects.counterRate);
  return next;
}
```

> **导入路径核对说明**：`FormationEffectKey` 与 `FormationEffects` 与本文件同在 `packages/shared/src/formulas/` 目录下（来自 `./formations.js`）；`BattleUnitSnapshot` 在 `packages/shared/src/battle/types.ts`（已核实 L108 定义），故写 `import type { BattleUnitSnapshot } from '../battle/types.js'` 正确无误。

#### 7. 战斗链路接入 `loadPlayerBattleContext`（`apps/server/src/services/battle-context.ts` L143–192）

- 先 Read `services/battle-context.ts` L1–40 看 import 区、`PlayerBattleContext` 接口定义（`units` 字段类型）与 L170–192 返回部分。
- 在 `battle-context.ts` 中新增一个内部异步函数（或直接 import 本卡 service 里的 `loadPlayerFormationCoreEffects`）：
  - 为避免 `battle-context.ts` 与 `formation-core.ts` 之间形成循环 import（`formation-core.ts` 会 import `rewards` 等但不 import `battle-context`，所以 `battle-context.ts` import `formation-core.js` 里的 `loadPlayerFormationCoreEffects` 是无环的；为更干净，可把「读取阵核效果」放在独立的轻量模块 `services/formation-core-effects-loader.ts` 里，供 `battle-context.ts` 和其他 PvP 装配入口共同 import —— **采用独立轻量文件 `apps/server/src/services/formation-core-effects-loader.ts`**，只依赖 Drizzle 表和 shared 纯函数，绝不 import `battle-context.ts` 或 `services/formations.ts`，彻底无循环依赖！把它计入本卡新建文件第 12 个）。
- 修改 `loadPlayerBattleContext` 末尾（L190–191）：
  原代码：
  ```ts
  const spiritBeast = spiritRow ? buildPlayerSpiritBeastSnapshot(parity, spiritRow) : undefined;
  return spiritBeast ? { ...context, spiritBeast } : context;
  ```
  改为：
  ```ts
  const spiritBeast = spiritRow ? buildPlayerSpiritBeastSnapshot(parity, spiritRow) : undefined;
  const coreEffects = await loadPlayerFormationCoreEffects(repos, playerId);
  const mergedContext = coreEffects
    ? { ...context, units: context.units.map((u) => applyFormationCoreEffectsToUnit(u, coreEffects)) }
    : context;
  return spiritBeast ? { ...mergedContext, spiritBeast } : mergedContext;
  ```
  （`loadPlayerFormationCoreEffects` 在未放置任何棋子时返回 `null`，因此无阵核玩家的所有战斗快照与原来 100% 一致，原有所有 PvE/PvP 测试完全不受影响！）。
- **覆盖范围核查**（执行 agent 跑以下命令并把结果贴进提交说明）：
  - 在 `apps/server/src` Grep `loadPlayerBattleContext(` 和 `buildPlayerBattleContext(` 看所有调用方：凡走 `loadPlayerBattleContext` 的玩家进攻方单位自动获得阵核加成（主线、木人、试炼、武道大会、副本、切磋等）；
  - 如果竞技场（`arena.ts`）或切磋（`wp15-social.ts`）给「玩家进攻方」构造单位时没走 `loadPlayerBattleContext`，而只给防守方走了 `loadOpponentUnits`（`arena.ts:133`）：检查这些函数内部是否也走 `buildPlayerBattleContext` —— 若存在直接调用 `buildPlayerBattleContext` 的异步 service 入口，在那些入口也加上同样的 `coreEffects` 叠加（**严禁改 `buildPlayerBattleContext` 同步签名**，只在它的异步调用方外层对返回 `units` 做 `map(applyFormationCoreEffectsToUnit)`）。确保同一玩家的 PvE 与 PvP 战斗单位获得相同的阵核加成！

#### 8. Service 接口规则与 7 个 REST 端点

**初始化逻辑 `ensureInitializedCore(tx, repos, playerId, cfg, now)`**：
1. 读 `player_formation_core_state` 行；若无行或 `initialized !== 1`：
   - 插入/更新 state 行 `initialized = 1, level = 0, active_limit_break = 0, updated_at = now`；
   - 按 `cfg.initialization` 循环发放棋子到背包（每个模板发 `count` 个，`level = initialParam`（1），`placed = 0, node_x = -1, node_y = -1, rotated = 0`，`piece_uid = randomUUID()`）；
   - 调 `applyRewards(repos, tables, playerId, [resolveOriginalTreasureReward(93, cfg.firstUnlockBonus.formationSetCurrency)!].filter(Boolean) as Reward[], now)`（或更稳：先 `const r = resolveOriginalTreasureReward(93, ...); if (r) await applyRewards(..., [r], now);`）发放初始 100 个洛书精华货币 93；
2. 已有 `initialized === 1` 行 → **直接跳过，绝不重复发初始棋子或精华**！

**棋盘属性计算与同步 `recomputeAndSyncLevelTx(...)`**：
- 查询该玩家所有 `placed = 1` 的棋子，计算 `totalLevel = sum(p.level)`；更新 `player_formation_core_state.level = totalLevel`；同步 `repos.formations`（见 §3 规则，保留 `slots` 与 `formationTemplateId`）。

**7 个 REST 端点**（全部带 `preHandler: requireAuthAndMinLevel(ctx, 1, '洛书阵核', 'formation')`，handler 首行 `await ensureWave7FormationCoreSchema(ctx.db)`，写操作全部在 `ctx.db.withTransaction` 内执行并先 `await repos.players.findByIdForUpdate(playerId)` 锁玩家行）：

| # | 方法与路径（外部 `/api/v1` + 下表路径） | 请求体 Zod 字段 | 核心规则与校验 | 响应字段 |
| --- | --- | --- | --- | --- |
| 1 | `GET /formation/core/state` | 无 | 事务内 `ensureInitializedCore` 后发回完整棋盘与背包（注意 GET 内只做首次初始化写入并同步 level，正常读取不改数据） | `{ now, board: { width:4, height:4, mainNodeMultiplier }, level, activeLimitBreak, maxLimitBreak, formationSetCurrency: number（当前玩家拥有的货币93余额）, copper: number, spirit: number, pieces: Array<{ pieceUid, pieceId, pieceType, name, rank, attribute, attributeLabel, baseValue, currentValue: number（已放棋子显示当前最终属性小数，背包棋子显示按 0 阶/非共鸣基准算预览）, shape: number[][], level, nodeX, nodeY, rotated, placed, occupiedCells: number[][], nextLevelValue: number\|null, upgradeCosts: Array<{needTreasure,label,amount}>, canUpgrade, upgradeBlockReason: string\|null }>, effects: Record<9键,number>, limitBreakNext: { targetStage, costs, canBreak, blockReason } \| null }` |
| 2 | `POST /formation/core/place` | `{ pieceUid: string, nodeX: int, nodeY: int, rotated: int(0..3) }` | 请求自带目标状态天然幂等（重发同样参数结果一致，不扣费不需要 requestId）。校验该 `pieceUid` 属于当前玩家；用 `validatePlacement`（`ignorePieceUid = pieceUid` 允许移动自己！）校验不越界不重叠，失败抛 `VALIDATION_ERROR`（`details.reason` 带 `'OUT_OF_BOUNDS'` 或 `'CELL_OCCUPIED'`，message 用中文原因）；成功后更新该行 `node_x, node_y, rotated, placed=1` 并重算总等级同步 `luoshu_level` | 与 `state` 相同的完整最新快照对象（方便前端一次 setState 刷新棋盘，无需再发一次 GET！） |
| 3 | `POST /formation/core/remove` | `{ pieceUid: string }` | 把该棋子移回背包（`placed=0, node_x=-1, node_y=-1, rotated=0`），重算总等级同步 `luoshu_level`；若本来就在背包则幂等返回当前状态 | 同上完整最新快照 |
| 4 | `POST /formation/core/upgrade` | `{ pieceUid: string, requestId: string(8..64) }` | 先查 `wave7_formation_core_orders` 若有 `(player_id, request_id)` 直接 `JSON.parse(result_json)` 返回（**不扣资源**）。校验棋子属于该玩家；`targetLv = level + 1`，若 `level >= maxPieceLevel` 抛 `PREREQUISITE_NOT_MET`「该棋子已达最高等级」；查 `upgrades` 目标行 `active_limit_break`，若 `state.activeLimitBreak < active_limit_break` 抛 `PREREQUISITE_NOT_MET` 文案 `` `需先将阵核突破至 ${need} 阶才能升到 Lv.${targetLv}` ``；查 `upgradeResources` 当前 `level` 的所有消耗行，统一扣 `copper` / `spirit`（锁玩家行检查 `p.copper` 和 `p.spirit` 都足够后一次 update 扣除，不足抛 `INSUFFICIENT_RESOURCES` 提示缺铜钱还是缺灵气）；棋子 `level` +1，重算总等级同步 `luoshu_level`；写订单快照返回最新快照 | 同上完整最新快照（附加顶层字段如 `upgradedPieceUid` 不必加，前端可比较 level） |
| 5 | `POST /formation/core/limit-break` | `{ requestId: string(8..64) }` | 先查订单表幂等重放；校验 `state.activeLimitBreak < maxLimitBreak`（满阶抛 `PREREQUISITE_NOT_MET`「阵核已达最高突破阶数」）；`targetStage = activeLimitBreak + 1`；查 `limitBreakResources` 中 `targetStage` 所有行，对 `need_treasure=93` 调 `spendWp7CurrencyStrict` 扣 `formation_set`，对 `need_treasure=4` 扣 `copper`（注意统一先查余额都够再扣，或者同一事务内先扣 wp7 再锁 players 扣铜钱，失败整体回滚无风险！），更新 `active_limit_break = targetStage`（重算总等级并触发单位加成全局倍率提升）；写订单返回最新快照 | 同上完整最新快照 |
| 6 | `POST /formation/core/decompose` | `{ pieceUid: string, requestId: string(8..64) }` | 先查订单表幂等重放；查棋子，**若 `placed === 1` 拒绝并抛 `VALIDATION_ERROR`「请先卸下该棋子再分解，避免误分解已上阵棋子」**；删除该棋子行，计算返还精华 `amount = baseByRank * rank + perLevelExtra * piece.level`，通过 `applyRewards` 发 `resolveOriginalTreasureReward(93, amount)` 入账货币 93；写订单（`result_json` 里可额外带 `decomposedAmount: amount`）返回 `{ ...最新快照, lastDecomposedAmount: amount }`（或在快照 schema 加可选字段 `lastActionInfo: z.string().optional()` 用于前端 toast「分解成功，获得洛书精华 ×N」—— 在响应 Schema 加一个可选 `actionMessage: z.string().optional()` 字段最干净，所有写操作返回 `actionMessage` 提示语供前端直接 toast！） | 完整最新快照 + 可选 `actionMessage` |
| 7 | `POST /formation/core/forge` | `{ requestId: string(8..64) }` | 先查订单表幂等重放；统计背包中 `placed = 0` 棋子数量，若 `>= board.maxBagSize`（60）抛 `CONFLICT`「棋子背包已满（60个），请先分解冗余棋子腾出空间」；校验并扣 `forgeCost`（铜钱 30,000 + 灵气 300）；按 `forgeWeights` 权重用种子随机数 `ctx.nextSeed()` 通过确定性权重抽取函数（纯函数 `pickWeightedPieceId(weights, seed)` 放 shared 公式里，方便单测固定 seed 结果确定）选出 `pieceId`，插入 1 个 1 级背包新棋子；写订单返回最新快照 + `actionMessage: '凝练成功：获得「${name}」！'` | 完整最新快照 + `actionMessage` |

> **扣费辅助函数（在 `services/formation-core.ts` 内实现）**：`spendCoreResourceTriples(repos, playerId, triples: { need_treasure, param1 }[], now)`：
> 1. 先聚合计算所需 `totalCopper`（`need_treasure === 4` 累加 `param1`）与 `totalSpirit`（`need_treasure === 5` 累加）和 `totalFormationSet`（`need_treasure === 93` 累加）；其他 `need_treasure` 直接抛 `INTERNAL_ERROR`。
> 2. 调 `repos.players.findByIdForUpdate(playerId)` 锁行（已锁可重复调），检查 `player.copper >= totalCopper`（不足抛 `INSUFFICIENT_RESOURCES`「铜钱不足（需要 X，当前 Y）」）和 `player.spirit >= totalSpirit`（不足抛 `INSUFFICIENT_RESOURCES`「灵气不足（需要 X，当前 Y）」）。
> 3. 若 `totalFormationSet > 0`：调 `repos.wp7.currencies.trySpend(playerId, 'formation_set', totalFormationSet, now)`，返回 false 抛 `INSUFFICIENT_RESOURCES`「洛书精华不足（需要 X）」。
> 4. 若 `totalCopper > 0 || totalSpirit > 0`：`await repos.players.update(playerId, { copper: player.copper - totalCopper, spirit: player.spirit - totalSpirit, updatedAt: now })`。
> 5. 同一事务内任何一步抛错都会整体回滚，绝不会出现扣了铜钱没扣精华的半扣状态！

**Zod 响应 Schema**：把 `state` 返回的完整快照定义成 `FormationCoreStateResponseSchema`，上述 7 个接口全部返回 `FormationCoreStateResponseSchema.parse(snapshot)`（写操作额外把 `actionMessage` 塞进对象再 parse，schema 里加 `actionMessage: z.string().optional()`）。

#### 9. 前端实现（纯点击拼图，MuMu 无障碍可玩）

**API 模块 `apps/client/src/net/wave7-formation-core-api.ts`**：导出 7 个方法对应上面 7 个端点，所有响应经 `FormationCoreStateResponseSchema` parse。

**组件 `apps/client/src/ui/wave7/FormationCorePanel.tsx`**：
- 打开时拉取 `state` 接口，顶部显示三张资源/状态胶囊：
  - 「阵核等级 Lv.{level}」（总等级，同步 `luoshuLevel`）；
  - 「突破 {activeLimitBreak} / {maxLimitBreak} 阶」（下方小字「全局阵核效果 +{activeLimitBreak * 10}%」）；
  - 「洛书精华：{formationSetCurrency}」（铜钱与灵气可在顶栏已有资源栏看到，面板内显示凝练/升级费用旁实时对照是否足够，但只显示中文「铜钱」「灵气」）。
- **左侧/中央 4×4 棋盘**（`data-testid="fc-board"`，CSS `display:grid; grid-template-columns: repeat(4, minmax(64px, 1fr))`）：
  - 16 个格子按钮 `data-testid={`fc-cell-${x}-${y}`}`（每格 ≥64×64px 方便触屏点）：
    - 主位格左上角小标签「主」（或金色内边框 + 文字「主位共鸣」说明图例在棋盘上方）；
    - 被棋子占据的格子渲染该棋子的缩略色块（按 `attribute` 显示不同颜色 class，如伤害加成橙红、减伤蓝绿、暴击紫等），格内显示棋子名称前 2~4 个字（如「破军」）与等级「Lv.X」；
    - 若当前有选中的待放置/移动棋子（`selectedUid` 非空）：根据当前预览位置 `previewPos {x,y}` 与 `previewRotated` 高亮形状格子（合法显示绿色外发光边框 `border-emerald-400`，非法显示红色 `border-rose-400` 并在下方显示冲突中文原因）。
- **当前选中棋子操作条**（选中棋盘上的棋子或背包中的棋子都显示）：
  - 显示棋子名称、品阶（「一阶/二阶/三阶」中文，不直接写英文 rank）、等级 `Lv.{level}`、属性加成中文标签与百分比（如「伤害加成 +1.88%」）；
  - 当棋子来自背包或已在棋盘上时：
    - 「旋转」按钮（`data-testid="fc-btn-rotate"`）：把预览 `previewRotated` 加 1 模 4（更新预览格子，若 `previewPos` 已选好会立即看到旋转后的预览形状）；
    - 「放到此处」/「落位」按钮（`data-testid="fc-btn-place"`）：调 `place` 接口传 `{ pieceUid: selectedUid, nodeX: previewPos.x, nodeY: previewPos.y, rotated: previewRotated }`（如果玩家还没点过棋盘位置，默认用预览 `(0,0)` 若非法则提示先点击棋盘目标格）；
      - **更简单直观的流程（照这个写，减少玩家两步操作）**：玩家点击棋盘上任意一个**空格**（`fc-cell-x-y`）且当前已选中某个棋子时，**立即以点击的 `(x,y)` 为锚点、当前 `previewRotated` 角度直接发 `place` 请求**（若冲突服务端返回中文原因，前端 toast 提示，棋子保持选中可继续换格点！）；而「旋转」按钮直接修改本地 `previewRotated`（若棋子已放在棋盘上，玩家点「旋转」可以直接调 `place` 传当前位置+新角度原地旋转！若因新角度越界失败则 toast 提示换个位置再转，非常直观！）。
    - 「卸下」按钮（`data-testid="fc-btn-remove"`，仅对已放置棋子显示）：调 `remove` 接口收回背包；
    - 「升级」按钮（`data-testid="fc-btn-upgrade"`）：显示费用「铜钱 X · 灵气 Y」，点击调 `upgrade` 接口（生成新 `requestId`）；若 `canUpgrade === false`（如需要突破 1 阶），按钮依然可点，点击后显示 `upgradeBlockReason` 提示（遵循「点击给反馈」原则）；
    - 「分解」按钮（`data-testid="fc-btn-decompose"`，仅对背包棋子显示）：弹内嵌确认小条「分解后将无法找回，返还洛书精华 ×N，确认分解？」点「确认分解」才调 `decompose`。
- **右侧/下方「阵核背包」与「凝练」「突破」区**：
  - 「凝练新棋子」按钮（`data-testid="fc-btn-forge"`）：标注消耗「铜钱 30,000 · 灵气 300」与「背包 {bagCount}/60」，点击调 `forge` 并用 `pushToast` 显示返回的 `actionMessage`（如「凝练成功：获得「嗜血魔核」！」）；成功后新棋子出现在背包列表最前面可立即选中放置；
  - 背包网格：每个未放置棋子一个卡片按钮（`data-testid={`fc-bag-piece-${pieceUid}`}`），显示名称、属性中文标签、`Lv.X` 和缩略形状格子点阵（纯 CSS 小方块拼出形状轮廓，直观展示它是横条还是 L 形！）；点击卡片设为 `selectedUid` 并提示「已选中「XXX」，点击棋盘目标格放置，可先点旋转调整方向」；
  - 阵核总属性加成面板：把 `state.effects` 中非 0 的键用 `FORMATION_CORE_ATTR_LABELS` 转成「伤害加成 +3.75%」「暴击率 +2.25%」等中文行展示（全 0 时显示「摆放棋子到棋盘即可激活全队属性加成」）；
  - 「阵核突破」按钮（`data-testid="fc-btn-limit-break"`）：显示下一阶奖励（「全局效果提升至 +20%，解锁棋子升至更高等级」）与消耗（「洛书精华 ×{cost93} · 铜钱 ×{copper}」），点击调 `limit-break` 并 toast 返回的 `actionMessage`（「突破成功！当前 1 阶」）。

**挂载双通道（保证玩家随时能进）**：
1. 在阵容弹窗内找到页签栏增加「洛书·阵核」页签（Grep `apps/client/src` 找 `formation/options` 的调用方与对应 modal 组件，先 Read 其 tab state 结构，把 `<FormationCorePanel />` 作为其中一个 tab 的渲染分支嵌入，不改动原 8 阵选择与阵容预设保存 JSX）；
2. 独立浮层通道：新建 `apps/client/src/ui/wave7/FormationCoreModalHost.tsx`（内部用 zustand store 存 `open: boolean`，open 时套 `<Wave7Dialog title="洛书·阵核" wide ...>` 渲染 `<FormationCorePanel />`），在 `HudRoot.tsx` 的 `<GuideSpotlightOverlay />` 下加一行 `<FormationCoreModalHost />`（若 7A 已在本分支加了 `<Wave7aOverlays />`，把 `<FormationCoreModalHost />` 也挂在它旁边独立一行即可）；
   - 在 `GameplayMenuDock.tsx` 抽屉底部加一个小型内联按钮（或放在 `Wave7aDockButtons` 同类的独立组件 `<FormationCoreDockButton />` 里）带 `data-testid="wave7-dock-formation-core"`「洛书阵核」，点击 `useFormationCoreModalStore.getState().setOpen(true)` 打开独立弹窗。

#### 10. 先红后绿测试清单（后端 12 条 + 前端 5 条）

**后端 `apps/server/src/__tests__/wave7-formation-core.test.ts`**：
1. **种子合法性与 `FormationEffectKey` 全覆盖**：10 个棋子模板的 `attribute` 全部属于 `FORMATION_EFFECT_KEYS`（9 键）集合，10 种模板合起来覆盖全部 9 个不同属性键（`counterRate` 也在内）；所有 `shape` 归一化后坐标非负且最大 x、y < 4；`upgrades` 恰好 100 行、`upgradeResources` 每级 1..9 都有消耗行；`limitBreakResources` 含 `need_treasure = 93`。
2. **形状旋转与边界纯函数**：`[[0,0],[1,0]]`（横2格）旋转 1 次等于 `[[0,0],[0,1]]`（竖2格），旋转 4 次回到 `[[0,0],[1,0]]`；横 3 格放在 `nodeX=2`（0..3 棋盘）旋转到竖 3 格合法（y=0..2 在界内），而横 3 格放 `nodeX=2` 时 x=2,3,4 越界 → `validatePlacement` 返回 `ok: false, reason: 'OUT_OF_BOUNDS'`。
3. **主位共鸣判定纯函数**：拼在 `(0,0)` 的横 2 格（占 `(0,0),(1,0)` 全在主位 `y=0`）`isFullMain === true`；拼在 `(0,1)` 的竖 2 格（占 `(0,1),(0,2)` 跨了主位行 y=1 和辅位行 y=2）`isFullMain === false`。
4. **首次初始化只发一次**：新玩家第一次 `GET /api/v1/formation/core/state` 返回 200，背包收到 17 个棋子（`7*2 + 1*3` 精确核对）且 `placed` 全 0、`level` 总等级为 0、`formationSetCurrency` 为 100（若新号原来已有 93 货币则精确增加 100）；紧接着连续再 `GET` 3 次，`pieces.length` 始终为 17，货币不重复增加。
5. **摆放/移动/旋转/重叠/越界校验与总等级 `luoshuLevel` 同步**：
   - 把棋子 A（横 2 格 1 级）放 `(0,0)` 成功，`placed=1`，响应 `level === 1`；再 GET `/api/v1/formation/options` 断言 `luoshuLevel === 1` 且 `luoshu.level === 1`、`luoshu.reserved === false`（验证 `CC-01` 与等级同步）；
   - 把棋子 B（横 2 格）放 `(1,0)`（与 A 占的 `(1,0)` 重叠）请求 → HTTP 400 `VALIDATION_ERROR`，棋盘保持原样；
   - 把棋子 B 放到 `(2,3)`（越界）→ HTTP 400；
   - 把棋子 A **自己移动**到 `(2,0)`（新位置只跟自己旧位置无关、与其他棋子不重叠）→ 200 成功，A 的坐标变为 `(2,0)`；
   - 把背包里的 2 级棋子放上棋盘后，总等级 `level` 等于棋盘上所有棋子 `level` 之和；卸下 A（`/remove`）后总等级减少 A 的等级，且 `GET /formation/options` 的 `luoshuLevel` 同步减少。
6. **属性汇入战斗快照与未放棋子时零影响**：
   - 给测试玩家正常上阵若干武将，调用 `loadPlayerBattleContext` 记录基线 `units` 的属性（如 `critRate` 或 `dmgBonus`）；
   - 通过接口把对应属性（如 `dmgBonus` 破军残片或暴击棋子）摆到主位格子上，再次调用 `loadPlayerBattleContext`：断言对应上阵武将 `units` 的 `dmgBonus`（或对应键）严格增加了预期的加成值（基础值 × 等级倍率 × 主位 1.25 × 突破倍率，误差 < 1e-6），其余属性键不受影响；卸下棋子后再次 `loadPlayerBattleContext`，属性恢复与基线**完全相等**（原样引用零残留）。
7. **战斗效果与确定性验证**：构造固定双方阵容与固定 seed，分别在「玩家 A 不摆阵核」与「玩家 A 摆上高等级伤害加成棋子（或突破后）」两种情况下执行 `simulateBattle`：断言两次结果不同（或玩家方总输出/单位 `dmgBonus` 属性不同，直接在单位快照层断言更准确）；再用「相同阵容 + 相同阵核摆放 + 相同 seed」模拟两次，断言两次战报 `JSON.stringify` **字节级完全一致**（证明加入阵核后战斗仍 100% 确定可回放）。同时跑既有 WP4 阵型战斗测试确保回归绿。
8. **升级扣铜钱+灵气、突破门槛拦截与属性成长**：
   - 给玩家充入足够铜钱与灵气（通过测试辅助或 `applyRewards` 发 `{ type: 'COPPER', amount: ... }` 与 `{ type: 'SPIRIT', amount: ... }`），记录升级前铜钱与灵气；把一个 1 级棋子升 Lv.2，断言 `level === 2`、`copper` 减少 8000、`spirit` 减少 200、棋盘总等级 +1；
   - 将该棋子从 Lv.1 连续升到 Lv.5 正常成功；升第 6 级（`targetLv=6` 在种子中 `active_limit_break=1`）在阵核未突破（`activeLimitBreak=0`）时请求 `/upgrade` → HTTP 403/400 `PREREQUISITE_NOT_MET`，提示含「突破至 1 阶」，铜钱/灵气一分未扣、等级仍为 5。
9. **突破产消闭环（分解产货币 93 → 突破耗货币 93）与等级解锁**：
   - 玩家首次初始只有 100 货币 93（已能突破第 1 次），先验证直接花 50 货币 93 + 5 万铜钱突破到第 1 阶成功（`activeLimitBreak === 1`），突破后已放置棋子的属性贡献提升 10%（对比突破前后 `loadPlayerBattleContext` 对应属性值确实放大 10%）；
   - 把背包里未放置的 1 个 rank1 棋子调 `/decompose` 分解：返回成功，背包棋子数 -1，`formationSetCurrency` 增加了 `20*1 + 5*1 = 25`（精确 +25）；重复用同一个 `requestId` 再次 POST `/decompose`：返回相同快照且 `formationSetCurrency` **不再增加 25**（订单幂等！）；
   - 分解棋盘上 `placed === 1` 的棋子被拒绝（400/409）提示先卸下；
   - 突破到第 1 阶后，再去把刚才 Lv.5 的棋子升到 Lv.6 成功！同时验证 `upgradeResources` 与 `limitBreakResources` 里的余额不足场景：清空玩家铜钱或精华后调接口返回 `INSUFFICIENT_RESOURCES` 且资产零扣减。
10. **凝练棋子与背包上限**：正常调 `/forge` 扣 30,000 铜钱和 300 灵气并新增 1 个棋子（总 `pieces.length` +1）；同一 `requestId` 重复提交不重复扣费、不重复加棋子；用固定 seed 单测 `pickWeightedPieceId` 返回权重表内的合法 `pieceId`；当玩家背包未放置棋子填满至 60 个时调 `/forge` 返回 `CONFLICT` 且费用不扣。
11. **`CC-01` 旧测试保护**：`wp4-formations.test.ts` 整文件运行通过（其中 L104/L169 `luoshuLevel` 与 L170 `formationEffects` 均原样未改）。
12. **存档备份往返测试**：玩家摆好 2 个棋子并升到 2 级后导出备份（确认导出结果中包含 `playerFormationCorePieces` 与 `playerFormationCoreState` 数据键），然后把棋盘清空/卸下棋子，执行导入备份恢复，断言棋子重新回到原来的 `(node_x, node_y, level, rotated)`；同时确认 `wave7_formation_core_orders` 不在导出备份数据中（符合排除规则）。

**前端 `apps/client/src/__tests__/wave7-formation-core-ui.test.tsx`**（真实渲染点击测试，mock API）：
13. 打开面板渲染棋盘 16 格、背包棋子卡片（显示中文属性名和品阶），点击某背包棋子显示选中提示，点击棋盘目标格调用 `place` 接口（携带正确 `nodeX/nodeY/rotated`），返回新快照后棋盘上出现该棋子。
14. 点击「旋转」按钮改变预览方向（或已放棋子原地旋转调用 `place` 带新 `rotated`）；`place` 返回 400 重叠错误时显示中文冲突提示 toast 且不崩溃。
15. 点击「升级」按钮调用 `upgrade` 接口（带非空 `requestId`），成功后棋子等级与阵核总等级刷新；`canUpgrade === false`（需突破）时点击显示 `upgradeBlockReason` 中文提示。
16. 对背包棋子点「分解」先弹出二次确认（不立即发请求），点确认后调 `decompose` 并 toast 提示获得的洛书精华数量；棋盘上的已放棋子不显示分解按钮（或点击提示先卸下）。
17. 渲染结果中所有属性文本均为中文（「伤害加成」「暴击率」等），不出现 `dmgBonus`、`pieceType`、`rotated` 等内部英文字段名。

#### 11. 执行步骤 Checklist 与 MuMu 真机 DoD

- [ ] Step 1：生成种子 `node scripts/extract/emit-wave7-seeds.mjs --only=wave7-formation-core.json`。
- [ ] Step 2：落盘 shared 公式与 Schema（含 `index.ts` 导出），先写纯函数测试 #1~#3 并跑绿。
- [ ] Step 3：按 `CC-01` 执行 §4 的 3 处修改，跑 `wp4-formations.test.ts` 确认整文件绿（记录该次运行作为契约变更同步证据）。
- [ ] Step 4：落盘 `formation-core-effects-loader.ts`、DB schema、service、7 个路由并注册到 `routes/index.ts`、配置 `backup-repository.ts`、修改 `loadPlayerBattleContext`；写后端测试 #4~#12（RED → GREEN）全部跑绿；跑 `battle-context`、阵型、主线战斗相关的旧测试文件全量回归（Grep 导入 `loadPlayerBattleContext` 或测 `/campaign/challenge` 的测试文件，全部串行跑一遍）；跑 server/shared `tsc --noEmit`。
- [ ] Step 5：实现前端 API、`FormationCorePanel.tsx`、`FormationCoreModalHost.tsx`，接入独立浮层宿主 `<FormationCoreModalHost />` 到 `HudRoot.tsx` 与 `<FormationCoreDockButton />` 到 `GameplayMenuDock.tsx` 入口；写前端测试 #13~#17（RED → GREEN）；跑 client 测试、`tsc --noEmit` 和 WebView CSS 检查；跑 `wp4` 与 `formation` 相关旧前端测试。
- [ ] Step 6：精确 `git add` 本卡文件，`git commit -m "feat(phase7-luoshu): implement luoshu formation-core board pieces and combat bonuses"`。

**MuMu + PG16 真机验收步骤与 DoD**：
1. MuMu 登录测试账号，打开「排兵布阵 / 阵容」面板，确认存在「洛书·阵核」页签（或在玩法抽屉点「洛书阵核」打开独立弹窗）。
2. 首次进入：背包显示 17 个初始棋子、洛书精华余额 100，棋盘 4×4 空白；连续切换页签再回来，背包棋子不会变多。
3. 选中一个横 2 格棋子（如玄龟甲片），点棋盘左上 `(0,0)` 放置：棋子块出现在棋盘格上，「阵核等级」变成 `Lv.1`，属性加成列表显示「伤害减免 +...%」中文；点「旋转」再移动可正常转方向，重叠放置时弹中文提示不报错。
4. 点「分解」把背包里一个冗余棋子分解（确认弹窗点确认）：背包减少 1 个，洛书精华数量准确增加。
5. 点「阵核突破」：洛书精华足够（初始 100 足够第 1 次 50）且铜钱足够时突破到 1 阶成功，突破阶数与全局加成百分比更新。
6. 用等级足够的棋子（先升级到 2~5 级）点「升级」：铜钱与灵气实时扣减、棋子等级和属性百分比上升；尝试升到需要突破的 Lv.6（若只有 0 阶时）提示需突破，突破 1 阶后可升。
7. 保存/切换原有「洛书」阵容预设或切换 8 大阵型后，阵核棋子摆放位置和 `luoshuLevel` **不被重置**；进入主线打一场战斗回放，阵容单位获得阵核属性加成；打开旧布阵面板一切正常。

---

---

## §四 Wave 7C 社交查看与战报管理落地任务

- **波次分支与 worktree**：分支 `feat/phase-7c-social-hub`，工作树 `E:\google\workspace\js\worktrees\phase-7c`（从最新 `main` 切出；底座文件若未在 `main` 则先按 §一 落盘）。
- **波次内顺序**：`T7-C2`（63 好友详情 Inspect，新文件为主、改动少）与 `T7-C1`（70 战报管理，涉及 `wp15-social.ts`、聊天 schema 与 `ReportsTab`）可按顺序先后在同一分支提交；两卡共用浮层宿主 `apps/client/src/ui/wave7/Wave7cOverlays.tsx` 与 store `apps/client/src/ui/wave7/wave7c-overlay-store.ts`（在同一分支顺序实现，不会冲突）。

---

### `T7-C1` 70 全服战报管理（最近5/收藏5/72h + 展示到聊天 + URL 回放）落地任务卡

#### 1. 基本信息与文件清单
- **对应 BACKLOG 编号**：70「70 全服战报管理 / 复制 / 聊天展示 / URL 回放」。
- **门禁**：已登录玩家（`requireAuth(ctx)`）均可查看与管理自己的战报；URL 回放页凭有效分享 token **免登录可看**（复用现有无鉴权接口 `GET /api/v1/reports/:id/view?token=...`）。
- **新建文件（9 个）**：
  1. `apps/server/src/db/wave7-report-card.schema.ts`（表 `wave7_battle_report_chat_cards` DDL + Drizzle + ensure）
  2. `apps/server/src/services/wave7-report-mgr.ts`（收藏上限检查辅助、`getReportManagerBoard` 最近5/收藏5 查询、`publishReportToChat` 聊天卡片发布）
  3. `packages/shared/src/schemas/wave7-report-mgr.schema.ts`（`ReportManagerBoardResponseSchema`、`PublishReportChatRequestSchema`、`PublishReportChatResponseSchema`、`ChatBattleReportCardSchema`）
  4. `apps/server/src/__tests__/wave7-report-mgr.test.ts`（后端集成与规则测试）
  5. `apps/client/src/net/wave7-report-mgr-api.ts`（前端 API：拉战报管理双栏、发布到聊天，以及公开查看 `viewPublicReport(reportId, token)`）
  6. `apps/client/src/ui/panels/wp15/ReportManagerSection.tsx`（嵌入 `ReportsTab` 顶部的「原版双栏战报管理」卡片：左「最近战报 (N/5)」、右「我的收藏 (M/5)」，每项三个按钮「观看 / 复制链接 / 展示」）
  7. `apps/client/src/ui/wave7/PublicBattleReportPage.tsx`（`/battle/<reportId>?token=...` 免登录回放页面，支持 3D 回放与返回首页按钮）
  8. `apps/client/src/ui/wave7/ChatBattleReportCard.tsx`（世界聊天消息流里的战报卡片渲染组件，带「观看回放」按钮）
  9. `apps/client/src/__tests__/wave7-report-mgr-ui.test.tsx`（前端测试：收藏满 5 提示、复制链接、展示到聊天、聊天卡片点击回放、公开页免登录渲染）

**修改既有文件（精确最小改动）**：
- `apps/server/src/services/wp15-social.ts`：**仅改 `setReportFavorite`（L2331–2359）** 加「已收藏幂等短路 + 最多收藏 5 条上限」。`listReports`（L2263）、`shareReport`（L2361，返回字段 `url/viewPath` 等一字不动）、`viewReport`（L2417）完全不改！
- `packages/shared/src/schemas/formations.schema.ts` 不需要动；聊天类型改这两处：
  - `packages/shared/src/schemas/phase5.schema.ts` L283–290 `ChatMessageStateSchema`：在 `createdAt: TimestampSchema,` 下方加 `battleReport: ChatBattleReportCardSchema.nullable().optional(),`（并在文件顶部 import 或在 `wave7-report-mgr.schema.ts` 定义后注意循环引用 —— **为避免 schema 文件循环 import，直接在 `phase5.schema.ts` 内定义导出 `ChatBattleReportCardSchema` 和类型 `ChatBattleReportCard`，`wave7-report-mgr.schema.ts` 再从 `./phase5.schema.js` import 它！** 同样 `api.schema.ts` 若已 import `phase5.schema.js` 就复用，没 import 就从 `./phase5.schema.js` 导入 —— 先 Grep `api.schema.ts` 顶部 import 看它是否已 import `phase5.schema.js`，如有直接用，没有就加一行 import（两个文件互不反向引用 `api.schema.ts`，无循环！））。
  - `packages/shared/src/schemas/api.schema.ts` L661–669 WS `chat:message` 里的 `message` Zod 对象：同样加一行 `battleReport: ChatBattleReportCardSchema.nullable().optional(),`（**关键**：不加这一行，客户端 `ws.ts:203` `WsServerMessageSchema.safeParse` 会把实时 WS 推送消息里的 `battleReport` 字段剥离掉！）。
- `packages/shared/src/index.ts`：导出 `wave7-report-mgr.schema.js`。
- `apps/server/src/services/social.ts`：修改 `getChatHistory`（L131–143）为**附带查询 `wave7_battle_report_chat_cards` 关联表**，给每条聊天消息填上 `battleReport`（有卡片记录填 `{ reportId, shareToken, title }`，没有填 `null`）。`appendChatMessage`（L145–154）**不改**（普通发言没有卡片关联，`battleReport` 为 undefined/null 即可）。
- `apps/server/src/ws/hub.ts`：
  - 在 `WsHub` 接口（L44–61）的 `broadcast(...)` 声明下方加一行方法声明：`broadcastChatMessage(message: ChatMessageState): number;`（确认文件顶部是否已 import `type ChatMessageState`，若只 import 了 `WsClientMessage` 等则从 `@js/shared` 的类型 import 中补上 `type ChatMessageState`）；
  - 在返回对象 `broadcast(...)` 实现（L366–368）下方加实现：
    ```ts
    broadcastChatMessage(message: ChatMessageState): number {
      let sent = 0;
      for (const entry of [...clients]) {
        if (entry.channels.has('world')) {
          safeSend(entry, { type: 'chat:message', message });
          sent += 1;
        }
      }
      return sent;
    },
    ```
    （注意：`hub.ts` 里的 `clients` 变量名与 `safeSend` 函数名已在 L245–246、L193 代码中亲眼确认存在；给只订阅了 `'world'` 频道的连接发，与 `DEFAULT_SUBSCRIBE_CHANNELS` 对齐。若 `WsServerMessage` 类型对 `{ type:'chat:message', message }` 中的 `message.battleReport` 非空检查过严，确认上面 `api.schema.ts` 已加 `battleReport` 后 `WsServerMessage` 推导类型就包含了该可选字段，自然类型匹配。）
- `apps/server/src/db/backup-repository.ts`：`BACKUP_TABLE_EXCLUSIONS` 追加 `wave7_battle_report_chat_cards: '阶段7聊天战报卡片关联：聊天消息与战报本身不回滚，关联表同步排除'`。
- `apps/server/src/routes/wp15-social.ts`：在 `/* 战报收藏 / 分享 */` 区块末尾（L508 `});` 之前，`GET /reports/:id/view` 之后）新增 2 个端点：
  - `GET /reports/manager`（注意注册顺序！Fastify 路由静态段 `/reports/manager` 与参数段 `/reports/:id/...` 不冲突，但**仍把 `/reports/manager` 放在 `/reports/:id/...` 前面**避免任何匹配歧义）；
  - `POST /reports/:id/publish-chat`（展示到聊天，事务落库，提交后 `app.wsHub.broadcastChatMessage(...)` 实时推送）。

#### 2. 原版真源与证据（逐行核实）

- **配置表 `battle_report_storages`**（1 行，ZigZag 修正后真值）：`{ id: 1, character_recent_limit: 5, character_saved_limit: 5, store_period_length: 259200 }`。
  - 字段含义（`BattleReportMgrUI.cs` 已核实）：
    - `character_recent_limit = 5`：`recent_battle_report` 最近战报最多显示 **5 条**；
    - `character_saved_limit = 5`：`saved_battle_report` 我的收藏（保存战报）最多 **5 条**；
    - `store_period_length = 259200` 秒 = **72 小时（3 天）**：服务端战报只保留 72 小时，过期战报不可继续观看/回放（对应 UI 显示「战报保留 72 小时」提示文案）。
- **4 个网络协议与命令字**（`BattleReportMgrUI.cs` 与 `RootUI.cs` 已核实）：
  1. 拉取战报列表：`CtoS` cmd **608**（`0x260`），服务端回包返回 `{ recent_battle_report: List<T>, saved_battle_report: List<T> }`；列表项结构含 `{ idbattle_report, desc, timestamp, saved }`（`saved: bool` 表示是否已收藏）。
  2. 收藏 / 取消收藏：`CSBattleReportSave`（`{ idbattle_report, saved: bool }`）→ cmd **609**（`0x261`），`SCBattleReportSave` 返回 `{ result: uint（0 成功）, idbattle_report, saved }`；客户端收到成功后：若 `saved == true` 把该项插入到 `saved_battle_report` 列表**最前面**（`Insert(0, ...)`），**不从 `recent_battle_report` 删除该项**，只把它在 recent 里的 `saved` 标志改为 `true`（一条战报可同时出现在左栏「最近」和右栏「收藏」，这正是原版 UI 的双栏结构！）。
  3. 公开战报 cmd **610**（`0x262`）与 **展示到聊天 cmd 611**（`0x263`）：`BattleReportMgrUI.cs:370-382` 中「公开」与「展示」两个按钮**发出同一个协议请求**（服务端把战报发布到公共战报列表并推送到聊天频道）。
  4. 外链 URL 回放：`BattleViewFromURL.cs` 支持通过 `/battle/<id>` 形式的 URL 免登录打开观战页回放战报；错误提示文案：战报不存在（`texts` 20091「战报不存在」）、查看失败（`texts` 20092「查看战报出错」）。
- **原版关键文案（直接用于 UI/错误提示，中文原样）**：
  - `texts` id **745**（name `saved_full`）：`保存战报数量已满，无法继续保存`（收藏已满 5 条时再收藏弹此文案）；
  - `texts` id **759**（name `saved_full2`）：`战斗保存已满，请在战报管理中对此战役进行保存管理。`；
  - `texts` id **756**（name `warning_in_battle`）：`目前正在战斗中，请退出战斗后再点击`（原版在战斗中点观战提示；js-next 回放是浮层，不影响使用，不弹错误，保留按钮正常可用）；
  - `texts` id **20075**：`观看`；id **20076**：`复制`（按钮简写；我们按钮文案用「观看」「复制链接」「展示」清晰易懂，其中包含原版「观看」「展示」字样）；
  - `texts` id **20091**：`战报不存在`；id **20092**：`查看战报出错`（免登录 URL 页面错误提示原文！）。

#### 3. 落地规则设计（与现有 WP15 逻辑精准兼容、零破坏）

1. **旧接口零破坏**：
   - `GET /api/v1/reports`（scope `all / mine / favorites / public`）与 `ReportListResponseSchema` **完全不变**；
   - `POST /reports/:id/share` 与 `viewPath` 字段完全不变（`wp15-social.test.ts:950` 断言保留）；
   - 新增独立接口 `GET /api/v1/reports/manager` 专门返回原版双栏结构 `{ recent, saved, limits }`：
     - `recent`：本人战报中 `createdAt >= now - 72h`（`259200 * 1000` ms）的**最近最多 5 条**（按 `createdAt` 倒序）；
     - `saved`：本人已收藏的战报（`favorite === true`）最多 **5 条**（每条带 `reportId`、标题、对手/模式中文标签、收藏时间/战报时间；收藏的他人公开战报也可以出现在 `saved` 里，与原版「收藏别人的精彩战报」一致）；
     - `limits`：`{ recentLimit: 5, savedLimit: 5, storePeriodHours: 72 }`（数值从配置常量定义，注释 `// ref: battle_report_storages.character_recent_limit / character_saved_limit / store_period_length`）。
2. **收藏上限规则（`setReportFavorite`）**：
   - 取消收藏（`favorite = false`）：**永远成功且不限制**，保持原逻辑；
   - 重复收藏（`favorite = true` 且原本已 `favorite === true`）：**幂等短路返回 `{ reportId, favorite: true, updatedAt: existing.updatedAt }`**，不触发满员报错、不重复插入行（完美兼容旧测试「重复收藏幂等」断言）；
   - 新增收藏（`favorite = true` 且原本未收藏）：先统计当前玩家 `reportLinks` 中 `favorite === true` 的行数 `favCount`，若 `favCount >= 5` 抛 `appError('CONFLICT', '保存战报数量已满，无法继续保存', { reason: 'SAVED_LIMIT', limit: 5, textId: 745 })`（前端捕获 `details.reason === 'SAVED_LIMIT'` 时弹出原版文案 745 与提示去取消不看的收藏）。
   - 战报 72h 过期：收藏夹里 `createdAt < now - 72h*3600*1000` 的战报在「观看」时服务端 `viewReport` 原本只判 `shareExpiresAt` 不判战报年龄 —— 为了忠实体现 `store_period_length = 72h` 而不破坏 WP15 旧 `viewReport` 测试（旧测试不会专门造 72h 前战报测试永不过期，但也别乱改 `viewReport` 核心）：在**新的 `/reports/manager` 查询**中对 `recent` 过滤 72h 内、对 `saved` 保留收藏的链接但给每条附加 `isWithinRetention`？`ReportSummarySchema` 是 `.strict()` 不能加字段！所以：
     - `saved` 返回 `ReportSummary[]` 原类型（严格满足 `ReportSummarySchema`）；
     - 「战报保留 72 小时」规则落在：**收藏上限名额按「近 72h 内的收藏记录」计算** —— 即统计 `favCount` 时也过滤 `link.updatedAt >= now - 72h*3600*1000`（或 `createdAt` 在 72h 内，用收藏记录的 `updatedAt` 或对应 replay 的 `createdAt`？最清晰：用该 link 的 `updatedAt`（收藏时间）在 72h 内视为有效收藏名额占用；超过 72h 的旧收藏在下次玩家操作收藏或拉 manager 列表时自动过滤清理（在 `getReportManagerBoard` 里顺手把 `updatedAt < now - 72h` 且 `favorite=true` 的行更新为 `favorite=false` 过期清理，或仅过滤不物理改 —— **仅过滤不物理改更无副作用**：`saved` 列表过滤展示 72h 内收藏项，`favCount` 统计 72h 内收藏项，超期自动让出名额，不删用户数据！））；
     - 在面板顶部明确文案提示：「最近与收藏战报各保留 5 个位置，战报记录保留 72 小时」。规则简单、可测、无破坏性。
3. **复制链接与 Web URL 格式**：
   - 点击「复制链接」：
     - 若该战报是本人战报且已有未过期 token（`report.share` 或 share 接口返回的 `token`）：优先复用有效 token，避免每次复制都把之前的链接顶失效！（注意 `wp15SocialApi.shareReport` 每次调会换 token，因此在「复制链接」流程里：先读 `getReportManagerBoard` 返回项或已有 `shareToken` 信息—— 若 `report.share?.active === true` 且 summary 里有 share 信息，查看 `ReportShareViewSchema` 是否含 `token`（大概率不含 token 或含 url），简单稳妥的做法：**点「复制链接」时调一个专门的「获取/复用分享链接」逻辑：本人战报走 `/reports/:id/share` 生成链接（或后端在 `publish-chat` 与 manager 中返回 `shareUrl`）**。为避免频繁换 token 导致刚发的聊天卡片链接失效，在 `wave7-report-mgr.ts` 写 `ensureReportShareToken(repos, playerId, reportId, now)`：**如果 `existing` link 已有 `shareToken` 且 `shareExpiresAt > now` 且 `visibility === 'PUBLIC'` 则直接复用旧 token；否则调用 `shareReport(repos, playerId, reportId, { visibility: 'PUBLIC', expiresInSec: 7 * 24 * 3600 }, now)` 创建新 token**，并把这个 token 返回给前端拼 Web URL！）
     - **「复制链接」后端端点直接提供 `POST /api/v1/reports/:id/share-web`（或合并进 manager：前端调一个新的轻量 `POST /reports/:id/ensure-share` 返回 `{ token, webPath, viewUrl, expiresAt }`）** —— 为了少改路由我们提供 **3 个新 REST 端点**：
       1. `GET /reports/manager`：拉双栏列表（每条额外返回对应的可用 Web 链接信息放在一个平行 `links` 数组里：`links: Array<{ reportId, shareToken, webPath }>`，对无有效分享 token 的项 `shareToken` 为 null）；
       2. `POST /reports/:id/ensure-share`：确保该战报有可用的公开分享 token（复用有效或新生成），返回 `{ reportId, token, webPath, viewUrl, expiresAt }`（复制链接、外部发 URL 都用它，幂等复用 token 不顶旧链接！）；
       3. `POST /reports/:id/publish-chat`：展示到世界聊天（请求体 `{ requestId: string }`），返回 `{ messageId, chatMessage: <带 battleReport 的 ChatMessageState>, webPath }`。
     - `webPath` 统一为 `/battle/${reportId}?token=${encodeURIComponent(token)}`（纯前端路径，不带 API 前缀）；`viewUrl` 为 `${webPath}`（前端拼 `window.location.origin + webPath` 得到完整可复制到外部浏览器的 URL）。
     - 收藏的**他人**战报（非本人）：
       - 「观看」直接 `wp15SocialApi.viewReport(reportId)` 或带该战报的公开分享 token；
       - 「复制链接」：非本人战报后端 `ensure-share` 不支持给他人战报生成 token（原版 `shareReport` L2370 限定只能归属者分享）—— 非本人战报的「复制链接」按钮点击后，检查该战报是否有公开链接可用（列表项 `report.share` 非 owner 时存的是 `publicLink` 的视图，可能没有原始 token）；简化：**「复制链接」与「展示」两个按钮只在「最近战报」（本人战报）卡片的每一行显示；「我的收藏」卡片里若 `report.opponentId` 或归属不是本人则不显示这两个按钮（或禁用提示「收藏的好友战报可点击观看，复制与展示请用本人战报」）—— 更简单：UI 上对每条收藏项只有归属本人的显示「复制链接 / 展示」，非本人收藏项只显示「观看」按钮并标注「好友分享」小标签**。判断归属：在 `ReportManagerBoard` 响应中给每条 `recent` 和 `saved` 配一个 `metaByReportId`？不，`ReportManagerSection` 需要知道每条是不是自己的。我们在 `ReportManagerBoardResponseSchema` 中把 `saved` 定义为自定义数组而非严格 `ReportSummarySchema`？**最干净：把 `ReportManagerBoardResponseSchema` 里的每项定义为 `ReportManagerItemSchema`**（在 `ReportSummary` 基础上用 `.extend({ isOwner: z.boolean(), shareToken: z.string().nullable() }).strict()` 包一层返回！`ReportSummarySchema` 是 ZodObject，调用 `.extend(...)` 完全合法保留全部原字段再加 `isOwner` 和 `shareToken` 两个明确有用的字段，纯给新接口 `/reports/manager` 使用，不动旧接口！）—— **就这么办！** `ReportManagerItemSchema = ReportSummarySchema.extend({ isOwner: z.boolean(), shareToken: z.string().nullable() })`！前端拿到的每一项都有 `isOwner` 和可用的 `shareToken`，复制链接直接 `${window.location.origin}/battle/${item.id}?token=${item.shareToken}`（若 `shareToken` 为 null 时先调 `ensure-share` 拿 token 再复制），观看按钮本人战报直接 `viewReport(item.id)`，非本人收藏项有 `shareToken` 时 `viewReport(item.id, item.shareToken)` 否则无 token `viewReport(item.id)`！彻底顺畅！

#### 4. 数据库表与 DDL（`apps/server/src/db/wave7-report-card.schema.ts`）

表名：`wave7_battle_report_chat_cards`（`moduleKey = 'wave7-report-card'`）：

```sql
CREATE TABLE IF NOT EXISTS wave7_battle_report_chat_cards (
  message_id BIGINT NOT NULL PRIMARY KEY,        -- 用 ${big}；关联 chat_messages.id（整数自增主键）
  report_id TEXT NOT NULL,
  share_token TEXT NOT NULL,
  sender_id TEXT NOT NULL,
  title TEXT NOT NULL DEFAULT '',
  created_at BIGINT NOT NULL                     -- 用 ${big}
)
CREATE INDEX IF NOT EXISTS idx_w7_rc_report ON wave7_battle_report_chat_cards (report_id)
CREATE INDEX IF NOT EXISTS idx_w7_rc_sender_created ON wave7_battle_report_chat_cards (sender_id, created_at)
```

- Drizzle 双方言表对象名 `wave7BattleReportChatCards`（属性名：`messageId: integer/bigint mode number`、`reportId`、`shareToken`、`senderId`、`title`、`createdAt` —— **注意 `message_id` 是整数列**（因为 `chat_messages.id` 是 `integer('id').primaryKey({ autoIncrement: true })`，PG 里也是 integer/bigint），所以 Drizzle 属性 `messageId` 用数字类型（SQLite `integer('message_id')` / PG `pgBigint('message_id', { mode: 'number' })`）！查询 `where(inArray(table.messageId, numericIds))` 传入数字数组匹配）。
- 备份：属性名里**故意不叫 `playerId`**（叫 `senderId`）且显式写入 `BACKUP_TABLE_EXCLUSIONS`，100% 不进个人回滚。

#### 5. 共享 Schema（`packages/shared/src/schemas/wave7-report-mgr.schema.ts`）

先在 `packages/shared/src/schemas/phase5.schema.ts` 顶部或合适位置加（放在 `ChatMessageStateSchema` **上方**）：

```ts
export const ChatBattleReportCardSchema = z.object({
  reportId: z.string().min(1),
  shareToken: z.string().min(1),
  title: z.string().min(1),
});
export type ChatBattleReportCard = z.infer<typeof ChatBattleReportCardSchema>;
```
在 `ChatMessageStateSchema` 对象内加 `battleReport: ChatBattleReportCardSchema.nullable().optional(),`；在 `api.schema.ts` 的 WS `chat:message` 的 `message` 对象内加同样一行（并确保 `api.schema.ts` 从 `./phase5.schema.js` 引入了 `ChatBattleReportCardSchema`：先 Read `api.schema.ts` 顶部 1–20 行 import 区，确认是否已有 `from './phase5.schema.js'` 的行，有则合并进该 import 花括号，没有则新加一行 import）。

新建 `packages/shared/src/schemas/wave7-report-mgr.schema.ts`：

```ts
import { z } from 'zod';
import { ChatBattleReportCardSchema } from './phase5.schema.js';
import { ReportSummarySchema } from './wp15-social.schema.js';

export const ReportManagerItemSchema = ReportSummarySchema.extend({
  isOwner: z.boolean(),
  shareToken: z.string().nullable(),
});
export type ReportManagerItem = z.infer<typeof ReportManagerItemSchema>;

export const ReportManagerBoardResponseSchema = z.object({
  now: z.number().int(),
  recent: z.array(ReportManagerItemSchema),
  saved: z.array(ReportManagerItemSchema),
  limits: z.object({
    recentLimit: z.number().int(),
    savedLimit: z.number().int(),
    storePeriodHours: z.number().int(),
  }),
});
export type ReportManagerBoardResponse = z.infer<typeof ReportManagerBoardResponseSchema>;

export const EnsureReportShareResponseSchema = z.object({
  reportId: z.string().min(1),
  token: z.string().min(1),
  webPath: z.string().min(1),
  viewUrl: z.string().min(1),
  expiresAt: z.number().int(),
});
export type EnsureReportShareResponse = z.infer<typeof EnsureReportShareResponseSchema>;

export const PublishReportChatRequestSchema = z.object({
  requestId: z.string().min(8).max(64),
});
export type PublishReportChatRequest = z.infer<typeof PublishReportChatRequestSchema>;

export const PublishReportChatResponseSchema = z.object({
  messageId: z.number().int().positive(),
  webPath: z.string().min(1),
  chatMessage: z.object({
    id: z.number().int().positive(),
    channel: z.literal('world'),
    senderPlayerId: z.string().min(1),
    senderName: z.string().min(1),
    content: z.string().min(1),
    createdAt: z.number().int(),
    battleReport: ChatBattleReportCardSchema.nullable().optional(),
  }),
});
export type PublishReportChatResponse = z.infer<typeof PublishReportChatResponseSchema>;
```
在 `packages/shared/src/index.ts` 加一行 `export * from './schemas/wave7-report-mgr.schema.js';`（确认 `index.ts` 是否已经导出 `phase5.schema.js` 与 `wp15-social.schema.js` —— `routes/wp15-social.ts` 从 `@js/shared` 导入了 `ReportSummarySchema` 相关类型、客户端 `social-store.ts:2` 从 `@js/shared` 导入了 `ChatMessageState`，所以这两个 schema 文件都已经从 `index.ts` 导出，无需重复 export 它们，只 export 新建的 `wave7-report-mgr.schema.js`！）。

#### 6. 服务端实现精确代码逻辑（`apps/server/src/services/wave7-report-mgr.ts` 与路由）

**service 函数 1：`getReportManagerBoard(repos, playerId, now)`**
1. 并行调用 `listReports(repos, playerId, 'mine', now)` 与 `listReports(repos, playerId, 'favorites', now)`（从 `./wp15-social.js` import `listReports` 和 `shareReport`）；
2. 查询玩家所有 `links = await repos.wp15.reportLinks.listByPlayer(playerId)` 建 `Map(reportId -> link)`；同时把 `links` 中 `visibility === 'PUBLIC'` 且带有效 `shareToken`（`shareExpiresAt > now`）的映射到对应 reportId（收藏的他人公开战报也能从 `publicLinks` 拿到 token：`const pubLinks = await repos.wp15.reportLinks.listPublicActive(now, 30)` 建 `publicTokenByReport`）；
3. `recent`：`mineRes.reports.filter(r => r.createdAt >= now - 72 * 3600 * 1000).slice(0, 5)` 映射为 `toItem(r)`（`isOwner: true`；`shareToken` 取 `link` 中有效未过期的 `shareToken` 或 `null`）；
4. `saved`：`favsRes.reports` 过滤对应 `link` 收藏时间（`link.updatedAt >= now - 72*3600*1000` 或 link 不存在时保留 —— 注意若收藏 link 的 `updatedAt` 被后续改 visibility 更新，用 `Math.max(link.createdAt, link.updatedAt)` 即可，过滤 72h 内；若测试想简单验证收藏 5 条列表数量，`link.updatedAt` 就是收藏时间，`now` 与 `updatedAt` 差几秒肯定在 72h 内！）`.slice(0, 5)` 映射为 `toItem(r)`（`isOwner: r` 对应 replay 是否本人 —— `listReports` 的 `ReportSummary` 里没有 `playerId` 字段只有 `opponentId`，怎么判断 `isOwner`？直接查 `repos.replays.findById(r.id)` 太多次，改用：在 service 里先 `const ownReplays = await repos.replays.listByPlayer(playerId, 100)` 建 `ownIdSet = new Set(ownReplays.map(x => x.id))`，`isOwner = ownIdSet.has(r.id)` —— 100% 准确零额外 N+1！）；
5. 返回 `ReportManagerBoardResponseSchema.parse({ now, recent, saved, limits: { recentLimit: 5, savedLimit: 5, storePeriodHours: 72 } })`。

**service 函数 2：`ensureReportShareLink(repos, playerId, reportId, now)`**（供 `ensure-share` 路由与 `publish-chat` 共用）：
- `const replay = await repos.replays.findById(reportId);` 若不存在抛 `appError('REPLAY_NOT_FOUND', '战报不存在', { reportId })`（沿用原错误码 `REPLAY_NOT_FOUND`！）。
- `existing = await repos.wp15.reportLinks.findByReportAndPlayer(reportId, playerId)`：
  - 若 `replay.playerId === playerId`（本人战报）：若 `existing && existing.shareToken && existing.shareExpiresAt && existing.shareExpiresAt > now && existing.visibility === 'PUBLIC'`，直接复用该 `token = existing.shareToken, expiresAt = existing.shareExpiresAt`；否则调 `const res = await shareReport(repos, playerId, reportId, { visibility: 'PUBLIC', expiresInSec: 7 * 24 * 3600 }, now)` 获取 `token = res.token, expiresAt = res.expiresAt`。
  - 若不是本人战报：尝试 `findActivePublicByReportId(reportId, now)`，存在则复用其 `shareToken` 和 `shareExpiresAt`；不存在则抛 `appError('FORBIDDEN', '仅本人战报可创建分享链接，该好友战报请直接在线观看')`。
- 计算 `webPath = '/battle/' + encodeURIComponent(reportId) + '?token=' + encodeURIComponent(token)`，`viewUrl = webPath`（由前端拼 `location.origin`），返回 `{ reportId, token, webPath, viewUrl, expiresAt }`。

**service 函数 3：`publishReportToChat(repos, tables, playerId, reportId, input, now)`**（**在路由的 `withTransaction` 中调用**，内部不开事务）：
1. 防刷屏：先查本玩家最近 10 秒内是否发过战报卡片（用 Drizzle 或 `db` 查询新表 `wave7_battle_report_chat_cards` 中 `sender_id = playerId` 且 `created_at > now - 10_000` 的行，存在则抛 `appError('RATE_LIMITED', '展示战报过于频繁，请 10 秒后再试')`）。
2. 调 `const share = await ensureReportShareLink(repos, playerId, reportId, now)` 拿到 `shareToken`。
3. 构造聊天文本（不超过 `tables.gameConfig.chat.maxLength`）：`const text = '分享了一场精彩对战回放，点击战报卡片观看！'`（玩家名由 senderName 字段展示，文本干净）。
4. `const savedMsg = await appendChatMessage(repos, tables, playerId, text, now)`（从 `./social.js` import `appendChatMessage` —— 它只插 `chat_messages` 不开事务）。
5. 在新表 `wave7_battle_report_chat_cards` 插入一行：`{ messageId: savedMsg.id, reportId, shareToken: share.token, senderId: playerId, title: '精彩对战回放', createdAt: now }`（用 `getWave7ReportCardTables()` 的表对象 + `tx` 句柄 insert；service 签名传 `exec: DbExecutor` 即路由的 `tx`）。
6. 返回：
   ```ts
   {
     messageId: savedMsg.id,
     webPath: share.webPath,
     chatMessage: {
       ...savedMsg,
       battleReport: { reportId, shareToken: share.token, title: '精彩对战回放' },
     },
   }
   ```
   经 `PublishReportChatResponseSchema.parse` 校验。

**修改 `services/social.ts` 的 `getChatHistory`（L131–143）**：
原函数 `rows = await repos.p5.chat.listRecentAsc('world', tables.gameConfig.chat.historyLimit)` 拿到聊天行后：
- 取 `messageIds = rows.map(r => r.id)`；
- 若 `messageIds.length > 0`，用 Drizzle 查询新表：`txOrDb.select().from(wave7BattleReportChatCards).where(inArray(wave7BattleReportChatCards.messageId, messageIds))`（`exec` 可以直接从 `repos` 拿吗？`getChatHistory` 现在只接收 `repos` —— 为避免改 `getChatHistory` 函数签名导致 `routes/phase5.ts:276` 调用报错，**直接把 `getChatHistory(repos, tables, exec?)` 第三个参数设为可选 `exec?: DbExecutor`**（不传时如果拿不到句柄就退化为空 Map 返回 `battleReport: null`，同时把 `routes/phase5.ts:276` 调用改为 `getChatHistory(repos, ctx.tables, ctx.db.db)` 传入句柄！`ws/hub.ts` 没调 `getChatHistory`，只有 `phase5.ts` 和测试可能调它 —— Grep `getChatHistory(` 把其他调用方也顺手传上句柄或靠可选参数兜底）；
- 建 `Map<number, row>`，返回消息对象时附加 `battleReport: cardMap.has(row.id) ? { reportId: c.reportId, shareToken: c.shareToken, title: c.title } : null`（确保 `battleReport` 字段为 `null` 时也合法通过 schema）。

**`wp15-social.ts` 的 `setReportFavorite` 精确改动**（替换 L2345–2357 之间逻辑，保留最外层 try/权限校验）：
```ts
  const existing = await repos.wp15.reportLinks.findByReportAndPlayer(reportId, playerId);
  if (favorite) {
    if (existing?.favorite) {
      // 已收藏重复请求：幂等短路返回，不触发收藏上限（与旧测试幂等语义一致）
      return { reportId, favorite: true, updatedAt: existing.updatedAt };
    }
    // ref: battle_report_storages.character_saved_limit = 5
    const myLinks = await repos.wp15.reportLinks.listByPlayer(playerId);
    const favCount = myLinks.filter((link) => link.favorite).length;
    if (favCount >= 5) {
      throw appError('CONFLICT', '保存战报数量已满，无法继续保存', {
        reason: 'SAVED_LIMIT',
        limit: 5,
        textId: 745,
      });
    }
  }
```
后面的 `if (existing) { updateById(...) } else if (favorite) { insert(...) }` **原封不动保留**。整个函数返回类型 `ReportFavoriteResponse` 不变！

**`routes/wp15-social.ts` 新增 3 个端点**（在 L448 `app.get('/reports', ...)` 附近注册）：
- `app.get('/reports/manager', { preHandler: authOnly }, ...)`（**放在 `app.get('/reports/:id/view', ...)` 之前**）→ `await ensureWave7ReportCardSchema(ctx.db)` → `ReportManagerBoardResponseSchema.parse(await getReportManagerBoard(createRepositories(ctx.db.db), auth.playerId, now))`。
- `app.post('/reports/:id/ensure-share', { preHandler: authOnly }, ...)` → `ctx.db.withTransaction(tx => ensureReportShareLink(createRepositories(tx), auth.playerId, params.id, now))` → `EnsureReportShareResponseSchema.parse(...)` 返回。
- `app.post('/reports/:id/publish-chat', { preHandler: authOnly }, ...)` → `await ensureWave7ReportCardSchema(ctx.db)` → 解析 body `parseInput(PublishReportChatRequestSchema, request.body ?? {})` → `const response = await ctx.db.withTransaction(async (tx) => publishReportToChat(tx, createRepositories(tx), ctx.tables, auth.playerId, params.id, body, now))` → 事务成功返回后：
  ```ts
  try {
    app.wsHub.broadcastChatMessage(response.chatMessage);
  } catch {
    // 广播失败不影响已落库的战报分享，玩家拉历史仍可看到
  }
  ```
  返回 `PublishReportChatResponseSchema.parse(response)`。

#### 7. 前端实现（组件、聊天卡片、免登录 URL 页）

**A. API `apps/client/src/net/wave7-report-mgr-api.ts`**
- 用 `apiRequest`（参照 `wp15-social-api.ts` 顶部 import 方式）+ 上面的 Zod schema：
  - `managerBoard()` → `GET /reports/manager`；
  - `ensureShare(reportId)` → `POST /reports/:id/ensure-share`（body `{}`）；
  - `publishChat(reportId, requestId)` → `POST /reports/:id/publish-chat`；
  - `viewReportWithToken(reportId, token?)` → 调公开接口 `GET /reports/:id/view?token=...`（用 `fetch(`${API_BASE}/api/v1/reports/${encodeURIComponent(reportId)}/view?token=...`)` 或参照 `wp15-social-api.ts` 中 `viewReport(reportId, token?)` 的现有写法 —— **优先直接复用 `wp15SocialApi.viewReport(reportId, token)`**！前面 KEY_FACTS 已核实 `wp15-social-api.ts:219-225` 的 `viewReport(reportId, token?)` 在传 token 时会设置 `auth: false` 免登录请求，直接调用它最省事！），用 `ReportViewResponseSchema.parse` 解析响应。

**B. `ReportManagerSection.tsx` 嵌入战报页签**
- 在 `apps/client/src/ui/panels/wp15/ReportsTab.tsx` 中：
  - import 区加一行：`import { ReportManagerSection } from './ReportManagerSection';`
  - 在 L112 `<Wp15Card>`（顶部标题「战报收藏 · 公开分享 · 脱敏 URL」那张卡）**上方**插入一行：`<ReportManagerSection />`（在 `<div className="space-y-3">` 内部第一行）。
  - 不删改 `ReportsTab.tsx` 任何其他字符（`BattleReportView`、`sanitized` 自然保留，旧 SSR 测试 100% 通过！）。
- `ReportManagerSection.tsx` UI 细节：
  - 使用 `<Wp15Card>` 包裹（与页面风格一致），标题「战报管理」与说明「最近与收藏各保留 5 条位置，记录保留 72 小时（{limits.storePeriodHours} 小时）」；
  - 左右双栏（窄屏单列、宽屏 `grid-cols-2`）：
    - 左栏标题 `最近战报（{recent.length}/{limits.recentLimit}）`（`data-testid="report-mgr-recent-count"`）；
    - 右栏标题 `我的收藏（{saved.length}/{limits.savedLimit}）`（`data-testid="report-mgr-saved-count"`）；
    - 每条卡片显示：胜/负中文徽标（`item.won ? '胜利' : '惜败'`）、`sourceLabel` 或中文玩法名（`item.sourceLabel` 已是中文如「好友切磋」）、对手名（`对手 {item.opponentName}`，无则「关卡/个人战报」）、时间 `formatDateTime(item.createdAt)`；
    - 三个操作按钮（`min-h-[44px]`，普通 `<button>` 或 `SealButton`，新组件里尽量用普通 `<button>` 避免 `SealButton` 禁用态 CSS 规则冲突；`loading` 时用本地 busy 状态防连点但不加 CSS 禁用外观）：
      1. `观看`（`data-testid={`report-mgr-watch-${item.id}`}`）：调 `wp15SocialApi.viewReport(item.id, !item.isOwner && item.shareToken ? item.shareToken : undefined)`，若 `res.status === 'OK' && res.report` 调 `openReportReplay(res.report, { won: res.report.summary.winnerSide === 'PLAYER', title: '精彩战报回放', opponentName: item.opponentName ?? '对手' })`（先 Read `Wp15Shared.tsx:62-90` 确认 `openReportReplay` 接收的 `report` 类型是否需特定字段 —— 若它需要完整 `BattleReport` 直接传 `res.report` 就行，因为 `ReportViewResponse.report` 类型就是 `BattleReport`（`wp15-social.schema.ts:841` 已核实 `report: BattleReportSchema.nullable()`）！`won` 也可以直接传 `item.won`）；若 `res.status !== 'OK'` 弹 toast 显示 `res.message`（过期显示「分享链接已过期」，不存在显示「战报不存在」）。
      2. `复制链接`（仅 `item.isOwner` 或 `item.shareToken` 时显示；`data-testid={`report-mgr-copy-${item.id}`}`）：
         - 确保有 token：`token = item.shareToken ?? (await wave7ReportMgrApi.ensureShare(item.id)).token`；
         - 拼完整链接 `const fullUrl = window.location.origin + '/battle/' + encodeURIComponent(item.id) + '?token=' + encodeURIComponent(token)`；
         - 写剪贴板：优先 `navigator.clipboard.writeText(fullUrl)`（try/catch 包裹，在非安全上下文/无权限降级为创建一个隐藏 `textarea` 执行 `document.execCommand('copy')`，再兜底把链接显示在卡片下方一个只读输入框里供玩家手动长按复制 —— **MuMu WebView 可能没有剪贴板权限，兜底输入框显示链接并提示「链接已生成，可长按复制」非常重要**！）；
         - toast 提示「分享链接已生成」+（复制成功时「并已复制到剪贴板」，失败时「请长按下方链接复制」），并在该卡片下显示链接文本方便玩家验证。
      3. `展示`（仅 `item.isOwner` 显示；`data-testid={`report-mgr-publish-${item.id}`}`）：调 `wave7ReportMgrApi.publishChat(item.id, crypto.randomUUID())`（`crypto.randomUUID()` 在 WebView 可用，或生成随机串兜底），成功后 toast「已展示到世界聊天」（同时若玩家点击菜单打开聊天抽屉可看到卡片）。
  - 取消收藏入口：右栏「我的收藏」每条加一个「取消收藏」小按钮（调 `wp15SocialApi.unfavoriteReport(item.id)` 后刷新 `managerBoard()`），方便玩家满 5 条时腾位置；并在收藏满 5 条时显示提示条「收藏已满 5 条，取消旧收藏后可继续保存新战报」。

**C. 世界聊天卡片渲染（`ChatDrawer.tsx`）**
- 修改 `apps/client/src/ui/panels/ChatDrawer.tsx`：
  - 在 L269 `{messages.map((message) => (` 对应的单条消息 JSX 中、L283 `{message.content}` 的**下方紧邻**插入：
    ```tsx
    {message.battleReport ? (
      <ChatBattleReportCard card={message.battleReport} onWatch={(reportId, token) => void watchChatReport(reportId, token)} />
    ) : null}
    ```
    （把插入位置放在消息气泡容器内部 `message.content` 所在段落/ div 后面，先 Read `ChatDrawer.tsx` L265–291 精确确认闭合标签位置，不要插到 `map` 循环外！）
  - 在 `ChatDrawer.tsx` 内实现小函数 `watchChatReport(reportId: string, token: string)`：调用 `wp15SocialApi.viewReport(reportId, token)`，若 `res.status === 'OK' && res.report` 调 `openReportReplay(res.report, { won: res.report.summary.winnerSide === 'PLAYER', title: '好友分享的战报', opponentName: '对手' })` 并关闭聊天抽屉（或保留抽屉浮在回放上层 —— 回放 `SpectateBattleOverlay` 层级固定全屏，直接播放即可）；失败 toast `res.message || '战报不存在'`。
  - `ChatBattleReportCard.tsx`：渲染一个醒目的横向小卡片（金色描边 + 播放图标 `PlayCircle` + 标题 `card.title` + 副标题「战报回放 · 点击观看」+ 按钮「观看」`data-testid={`chat-report-watch-${card.reportId}`}`），样式干净无内部字段名。

**D. 免登录 URL 回放页 `/battle/<id>?token=...`（`PublicBattleReportPage.tsx` 与 `main.tsx` 分流）**
- 修改 `apps/client/src/main.tsx`（仅 18 行，改动极简且零 hooks 问题）：
  - 加 import：`import { PublicBattleReportPage } from './ui/wave7/PublicBattleReportPage';`
  - 把 L14–18 的 `createRoot(container).render(...)` 改为：
    ```tsx
    const isBattleReportPath = /^\/battle\/[^/]+\/?$/.test(window.location.pathname);
    createRoot(container).render(
      <StrictMode>
        {isBattleReportPath ? <PublicBattleReportPage /> : <App sharedVersion={SHARED_KERNEL_VERSION} />}
      </StrictMode>,
    );
    ```
  - 原理：在 React 根组件渲染前就根据 `window.location.pathname` 决定渲染 `<PublicBattleReportPage />` 还是 `<App />`，**完全不触发 `App.tsx` 内的登录守卫、不建立游戏 WS 连接、不拉玩家主城数据**！无论是未登录游客还是已登录玩家打开 `/battle/<id>?token=...` 都直接进入专属回放页（未登录直接可看！）。
  - 注意：部署时服务端/Nginx 对 `/battle/*` 的 SPA fallback 要返回 `index.html` —— js-next 前端是 Vite 构建的 SPA，检查 dev server 与静态服务是否对未知路径回退到 `index.html`（一般 Vite dev server `appType: 'spa'` 默认自动回退！在验收步骤里用浏览器直接访问完整 URL 验证，无需手动改服务器路由配置）。
- `PublicBattleReportPage.tsx` 完整功能：
  - 从 `window.location.pathname` 正则 `^\/battle\/([^/]+)\/?$` 提取 `reportId`（`decodeURIComponent`），从 `new URLSearchParams(window.location.search).get('token')` 提取 `token`；
  - 页面内**直接渲染内嵌回放预览卡片与「立即播放 3D 战斗回放」主按钮**，进入页面自动调 `viewReport` 拉取战报（不需要登录 token，只带 URL query 的 `token`）：
    - 若成功且 `res.status === 'OK' && res.report`：
      - 页面展示战报摘要（中文标题「将神 · 战报回放」、胜负结果、回合数 `res.report.summary.roundsPlayed`、引擎兼容状态 `compatible`、参战武将名单 `res.report.units` 或 `initialUnits` 中武将中文名 —— 从 `BattleReport` 里安全的字段读取，先用 `console.log` 类型字段确认 `BattleReport` 的单位列表字段名（`types.ts` 里 `initialUnits` 或 `units`），写文档时给「用 `(res.report as unknown as { initialUnits?: Array<{name?:string}> })` 或类型安全读取 `units` 字段」的稳妥方式：直接展示 `summary.roundsPlayed` 与 `mode` 中文（`mode === 'PVP' ? '玩家切磋' : '关卡征战'`）和「观看精彩回放」按钮，避免猜错字段名！）；
      - 自动或点击「播放战斗回放」按钮：通过挂载在页面内的 `<Suspense fallback={...}><LazySpectateOverlay /></Suspense>` 或直接**在 `PublicBattleReportPage` 里也渲染懒加载的 `SpectateBattleOverlay` 并调 `openReportReplay`（或 `useSpectateStore.getState().open(...)`）** 进行 3D 播放（因为 `SpectateBattleOverlay` 组件只依赖 `useSpectateStore` 与战斗舞台模块，不依赖登录态！在 `PublicBattleReportPage.tsx` 底部像 `App.tsx:263` 一样挂载 `<Suspense fallback={<div />}><SpectateBattleOverlay /></Suspense>`，其中 `const SpectateBattleOverlay = lazy(() => import('../overlays/SpectateBattleOverlay').then(m => ({ default: m.SpectateBattleOverlay })))`（注意相对路径：`PublicBattleReportPage.tsx` 在 `ui/wave7/` 下，到 `ui/overlays/SpectateBattleOverlay` 的相对路径是 `../overlays/SpectateBattleOverlay`！））；
      - 播放结束后页面仍在，提供「重新播放」按钮与「返回游戏首页」按钮（点击 `window.location.href = '/'` 回到正常游戏登录页）。
    - 若失败、`res.status !== 'OK'`、无 `token` 且战报非公开：
      - 无 token 或非 OK 状态明确显示中文提示：**战报不存在**（对应 `NOT_FOUND` 或 status `UNAVAILABLE`/`NOT_FOUND`）或 **查看战报出错**（其他错误）+ 副提示（如「链接已过期或分享已取消，请联系分享者重新生成链接」）+ 「返回游戏首页」按钮（`data-testid="public-report-error"`，`data-testid="public-report-play-btn"`）。

#### 8. 先红后绿测试清单（后端 9 条 + 前端 6 条）

**后端 `apps/server/src/__tests__/wave7-report-mgr.test.ts`**（参考 `wp15-social.test.ts` 里怎么创建对局战报/调用接口 —— 先 Read `wp15-social.test.ts` 前 100 行找到现成的「生成一场切磋战报」辅助函数复用它！）：
1. **双栏初始空数据与限制参数**：新玩家请求 `GET /api/v1/reports/manager` 返回 200，`recent` 和 `saved` 均为 `[]`，`limits` 等于 `{ recentLimit: 5, savedLimit: 5, storePeriodHours: 72 }`。
2. **最近战报最多 5 条且只取 72h 内**：给玩家制造 **7 条**本人 `battle_replays`（可通过正常切磋 7 次或直接通过仓储 `repos.replays.create` 造 7 条不同 `createdAt`（其中 6 条在 2 小时前~1 分钟前，1 条在 80 小时前超 72h）的战报记录，`reportJson` 用真实 `simulateBattle` 结果序列化保证兼容），调 `/reports/manager`：断言 `recent.length === 5`（不含那条 80 小时前的记录，且按时间最新优先排序，返回的是 5 条中最新的 5 条）。
3. **收藏满 5 成功、第 6 条报满且文案精确**：用上述 7 条战报，依次对前 5 条调 `POST /api/v1/reports/:id/favorite`（body `{ favorite: true }`）全部返回 200；第 6 条收藏返回 HTTP 409（`CONFLICT` 对应 HTTP 409，若框架映射不同以实际 status 为准并断言非 2xx）且响应 JSON `code === 'CONFLICT'`、`message === '保存战报数量已满，无法继续保存'`、`details.reason === 'SAVED_LIMIT'`；玩家第 6 条 `favorite` 仍为 false。
4. **已收藏重复请求幂等短路不触发满员**：已满 5 条时，对其中第 1 条再次 POST `/favorite`（`favorite: true`）→ 返回 HTTP 200 且 `favorite === true` 不报错；随后对该第 1 条调 `DELETE /favorite` 取消收藏 → 200；再收藏第 6 条 → 成功！验证「取消腾位」闭环。
5. **72h 收藏名额自动释放**：将其中一条收藏 link 的 `updatedAt` 改为 73 小时前，调 `/reports/manager` 后 `saved` 只包含 4 条（73h 前的过滤掉了），此时再收藏第 6 条成功（旧收藏不占用名额）。
6. **原有 `listReports` / `share` / `view` 契约不变**：跑现有 `wp15-social.test.ts` 全文件必须全绿（尤其 `viewPath`、重复收藏幂等、公开查看断言）。
7. **复制链接复用有效 token 不顶掉旧链接**：对本人战报 A 连续调用两次 `POST /reports/:id/ensure-share`：两次返回的 `token` **完全相同**（复用未过期 token），`webPath` 以 `/battle/` 开头且带 `?token=`，且不含 `/api/v1/reports`。
8. **展示到聊天落库、历史关联与 WS 广播帧携带卡片**：
   - 在测试客户端建立 WebSocket 连接并订阅 `'world'` 频道（参照现有 `chat` WS 测试文件怎么连 WS，Grep `'chat:send'` 在 `__tests__` 中找到现成 WS 测试工具复用！）；
   - 调 `POST /api/v1/reports/:id/publish-chat`（body `{ requestId: randomUUID() }`）：断言 HTTP 200，`chatMessage.battleReport` 非空且 `reportId` 等于该战报，`shareToken` 非空；
   - 断言 WS 客户端收到了 `type === 'chat:message'` 且 `msg.message.battleReport.reportId === reportId`（证明 `api.schema.ts` 的 WS Zod 没有把 `battleReport` 剥掉！）；
   - 再调 `GET /api/v1/chat/history`（带玩家 token）：在返回的 `messages` 中找到该 `id` 的消息，断言它的 `battleReport.reportId` 与 `shareToken` 同样正确存在；
   - 10 秒内连续第二次发布同一战报到聊天 → 返回 `RATE_LIMITED`（防刷屏生效）。
9. **URL 免登录回放鉴权测试**：
   - 使用 `ensure-share` 生成的 `token`，**不带任何 `Authorization` 头**直接 `GET /api/v1/reports/${reportId}/view?token=${encodeURIComponent(token)}`：断言 HTTP 200，`status === 'OK'`，`sanitized === true`（公开脱敏回放）且 `report` 非 null；
   - **不带 token** 且无登录头 `GET` 本人私有战报 `/view`：返回非 `OK`（不可看，或状态为拒绝/受限状态 —— 以现有 `viewReport` 未授权行为为准，断言 `report` 为 null 或状态非 `OK`），证明链接 token 是真正凭证；
   - 篡改一个假 token（`token=wrong_token_123`）请求：断言 `status !== 'OK'` 且 `report` 为 null。

**前端 `apps/client/src/__tests__/wave7-report-mgr-ui.test.tsx`**：
10. 渲染 `ReportManagerSection`（mock `managerBoard` 返回各 2 条）：左右双栏计数显示「最近战报（2/5）」「我的收藏（2/5）」，每条有「观看」「复制链接」按钮，本人战报有「展示」按钮；旧 `ReportsTab` 一起渲染时包含 `BattleReportView` 和 `sanitized`（不破坏原文件 token）。
11. 点击「观看」调用 `viewReport` 并调用回放打开函数（mock `openReportReplay` 断言被调用）。
12. 点击「复制链接」生成 `http://localhost:3000/battle/<id>?token=...` 形式的链接（检查不是 `/api/v1/reports/.../view` API 地址！），出现「分享链接已生成」toast，剪贴板不可用时页面显示可长按复制的链接文本。
13. 点击「展示」调用 `publishChat`（带非空 `requestId`），出现「已展示到世界聊天」提示。
14. 渲染 `ChatBattleReportCard` 或含 `battleReport` 消息的聊天项：显示战报卡片按钮，点击触发回放查看回调。
15. `PublicBattleReportPage`（测试中用 `window.history.pushState({}, '', '/battle/rp_123?token=tok_abc')` 设置地址）在**未登录 store 状态**下渲染：调用 mock 的 `viewReport('rp_123', 'tok_abc')`（确认传了 token），成功时显示「播放战斗回放」按钮；模拟接口返回 `status: 'UNAVAILABLE'` 或抛错时显示「战报不存在」或「查看战报出错」中文错误页，不显示登录表单。

#### 9. 执行步骤 Checklist 与 MuMu 真机 DoD

- [ ] Step 1：确认 §一 底座文件就位；Read 核对 `wp15-social.ts` L2331–2360、`social.ts` L129–155、`ws/hub.ts` L39–61 与 L355–375、`phase5.schema.ts` L280–295、`api.schema.ts` L655–671、`ReportsTab.tsx` L1–30 与 L109–115、`main.tsx` 全文、`ChatDrawer.tsx` L265–291，记录准确偏移。
- [ ] Step 2：落盘 `wave7-report-mgr.schema.ts` 并修改 `phase5.schema.ts` 与 `api.schema.ts` 两处可选 `battleReport` 字段；跑 shared 相关旧 schema/WS 测试确认无破坏。
- [ ] Step 3：落盘 DB schema（ensure）、service `wave7-report-mgr.ts`、修改 `wp15-social.ts` 的 `setReportFavorite`、修改 `social.ts` 的 `getChatHistory`（及 `phase5.ts` 调用处传句柄）、`ws/hub.ts` 的 `broadcastChatMessage`、路由 `wp15-social.ts` 3 个新端点、`backup-repository.ts` 排除项。
- [ ] Step 4：先写后端测试 #1~#9（RED → GREEN）全部跑绿；串行跑 `wp15-social.test.ts`、聊天相关测试（Grep `chat/history` 的测试文件）、`wave-6-foundation.test.ts`、`backup-coverage.test.ts`；跑 server/shared `tsc --noEmit`。
- [ ] Step 5：实现前端 API、`ReportManagerSection.tsx`（改 `ReportsTab.tsx` 两行）、`ChatBattleReportCard.tsx`（改 `ChatDrawer.tsx`）、`PublicBattleReportPage.tsx`（改 `main.tsx`）；写前端测试 #10~#15（RED → GREEN）；跑 `wp15-social-ui.test.tsx`、社交/聊天相关旧测试、`tsc --noEmit` 与 WebView CSS 检查。
- [ ] Step 6：提交独立 commit：`feat(phase7-report): implement battle report manager, chat cards and public url replay`（精确 `git add` 本卡文件）。

**MuMu + PG16 真机验收步骤与 DoD**：
1. MuMu 登录主账号 A（并在另一测试设备/模拟器登录玩家 B，或本机浏览器开两个页面分别登录 A、B），两人打一场好友切磋生成战报。
2. 玩家 A 打开战报面板：顶部看到「战报管理」双栏，左栏「最近战报」能看到刚才的战斗；点「收藏」把它加到右栏「我的收藏」，左栏不消失且标记「已收藏」。
3. 把右栏收藏凑满 5 条，再尝试收藏第 6 条：弹出提示「保存战报数量已满，无法继续保存」，收藏数保持 5；对右栏任一条点「取消收藏」后，再收藏第 6 条成功。
4. 在「最近战报」任一条点「复制链接」：提示分享链接已生成并复制成功，页面下方显示 `http://.../battle/<id>?token=...` 链接。
5. 点「展示」：提示「已展示到世界聊天」。打开右上角世界聊天抽屉：消息流中出现**战报卡片（带「观看」按钮）**（不是纯文本链接！）；点击卡片上的「观看」，成功进入 3D 战斗回放播放该场战斗！玩家 B（或另一台在线设备）的世界聊天也实时弹出这条战报卡片，点击同样能看回放！
6. 用一个**完全未登录的浏览器窗口（隐身窗口）**打开刚才复制的 `/battle/<id>?token=...` 完整 URL：页面不要求登录，直接显示「将神 · 战报回放」并可以点击播放 3D 回放；把 URL 里的 `token` 改成乱码再刷新，页面显示「战报不存在」或「查看战报出错」而不是崩溃。

---

---

### `T7-C2` 63 好友详情 Inspect（查看其他玩家资料与养成详情）落地任务卡

#### 1. 基本信息与文件清单
- **对应 BACKLOG 编号**：63「63 好友详情（Inspect）」；原版 UI：`InspectUI.cs`（5 个资料页签）。
- **与自身「武将详情/查看详情」隔离**：`HeroStagePanel.tsx` 或武将详情里的 `inspectOpen` 是看**自己背包里单个武将**的详情页；本卡是从**好友列表、玩家排行、社交列表**点开**另一个玩家 `playerId`** 的完整个人面板，严禁混用 `inspectOpen` 状态。
- **门禁与隐私**：
  - 路由鉴权：`requireAuth(ctx)`（登录玩家可查看其他玩家游戏内公开信息）；
  - **只读铁律**：三个接口绝不修改目标玩家的任何数据（不调用 `settlePlayerState` / `settle` / 签到更新 / 体力结算等会写库的函数）；`loadPlayerBattleContext` 内部已核实全部是 `repos.*.findById/listByPlayer` 只读查询与纯函数 `buildPlayerBattleContext`（`battle-context.ts:150-191`），可以放心调用！
  - **隐私铁律**：绝不返回 `userId`、密码哈希、账号登录名、邮箱、手机号、IP、`player_consume_ledger`、订单号、设备信息；只返回游戏内昵称、等级、战力、阵容属性、装备护符宝石符文名称、灵兽技能中文名、科技节点中文名和已获得的称号名称。
- **新建文件（9 个）**：
  1. `data/tables/seed/wave7-inspect-lookup.json`（附录 A `--only=wave7-inspect-lookup.json` 生成：称号表 14 行、90 个符石模板中文全名、202 个星灵节点中文名、41 个科技树节点中文名、10 个灵兽形态中文名、365 个灵兽技能中文信息 —— 全部预生成好，运行时零手工翻译）
  2. `packages/shared/src/schemas/wave7-inspect.schema.ts`（3 个响应 Zod Schema）
  3. `apps/server/src/services/inspect-player.ts`（3 个只读查询函数）
  4. `apps/server/src/routes/inspect-player.ts`（3 个 REST 端点，挂 `/api/v1/inspect/*`）
  5. `apps/server/src/__tests__/wave7-inspect.test.ts`
  6. `apps/client/src/net/wave7-inspect-api.ts`
  7. `apps/client/src/ui/wave7/InspectPlayerModal.tsx`（5 页签弹窗组件 + 挂载宿主 `<Wave7cOverlays />` 中的分支）
  8. `apps/client/src/ui/wave7/wave7c-overlay-store.ts`（Wave 7C 共用浮层 store，若同波次 70 或其他卡已建则合并添加 `inspectTarget` 字段与 `openInspect` / `closeInspect` 方法）
  9. `apps/client/src/__tests__/wave7-inspect-ui.test.tsx`

**修改既有文件（精确小改动）**：
- `packages/shared/src/index.ts`：加一行导出 `wave7-inspect.schema.js`。
- `apps/server/src/routes/index.ts`：注册 `inspectPlayerRoutes`。
- `apps/client/src/ui/hud/HudRoot.tsx`：挂一行 `<Wave7cOverlays />`（与 70 在同一分支由 Wave 7C 统一建 `apps/client/src/ui/wave7/Wave7cOverlays.tsx`，内部渲染 `<InspectPlayerModal />`（当 `inspectTarget` 非 null 时显示）；本卡新建 `Wave7cOverlays.tsx` 时预留好结构，70 若同分支共用不互相覆盖）。
- 打开「查看详情」按钮的入口（两处，满足玩家从好友列表和发现玩家列表都能看）：
  - `apps/client/src/ui/panels/wp14b/FriendsSection.tsx`：在 L156 `<FriendCardView key={card.playerId} card={card} busyKey={busyKey} onAction={runAction} />` 外层包一个 `<div key={card.playerId} className="space-y-1.5">` 或在 `FriendCardView.tsx` 内部加按钮（**推荐改 `FriendCardView.tsx`**：按钮和卡片排版都在里面，布局最整齐）：
    - 修改 `apps/client/src/ui/panels/wp14b/FriendCardView.tsx`：在卡片右上角名字 `<h4>{card.name}</h4>` 右侧或底部按钮区（L125 按钮行或 L139 `follow` 按钮旁）增加一个普通 `<button type="button" data-testid={`friend-inspect-btn-${card.playerId}`} onClick={() => useWave7cOverlayStore.getState().openInspect(card.playerId, card.name)} className="min-h-[36px] rounded-lg border border-gold-300/30 bg-gold-300/10 px-2.5 text-[12px] text-gold-100">查看详情</button>`；
    - 导入路径：`FriendCardView.tsx` 位于 `apps/client/src/ui/panels/wp14b/`，到 `ui/wave7/` 的相对路径是 `../../wave7/wave7c-overlay-store`（注意 `ui/panels/wp14b` 上溯两级 `../../` 到 `ui/`，再进 `wave7/`，核对文件现有 import `../../kit` 也是上溯两级到 `ui/kit`（`FriendsSection.tsx` L5 `import { SealButton } from '../../kit'` 实证 `../../` 就是 `ui/`！所以写 `'../../wave7/wave7c-overlay-store'` 100% 正确！））。
  - 菜单/社交兜底入口：在 `FriendsSection.tsx` 顶部搜索框旁（L85「关注」按钮旁）已有 `targetId` 输入框（L14 `const [targetId, setTargetId] = useState('')` 用于输入玩家 ID 关注），在旁边加一个「查看该玩家」按钮（`data-testid="social-inspect-by-id-btn"`）：输入目标玩家 ID 后点击直接 `openInspect(targetId.trim(), '')`，即使还没加好友也能先看详情再决定是否关注（完美还原原版 `InspectUI` 搜索/查看任意玩家的用途！）。
  - 另外在排行榜（如神将榜/竞技场排行榜）若方便也可加入口，**非必须**（好友卡 + 玩家 ID 查看两入口已满足验收，避免乱动排行测试）。

#### 2. 原版真源与证据（逐字段核实）

- **协议 1：资料总览 `CSInspect_0x159` → `SCInspect_0x159`（cmd 345 / `0x159`）**
  - 请求字段：`id`（uint，目标角色 ID）、`name`（string，按名字查询时填名字；按 ID 查时 `id` 为准）。
  - 响应 17 字段（ProtoMember tag 已核实）：
    1 `name`(string)、2 `level`(uint)、3 `battle_score`(uint，战力)、4 `arena_rank`(uint，竞技排名)、5 `brawl_rank`(uint，乱斗/天梯排名)、6 `gen_blue`(uint，蓝将数量)、7 `gen_purple`(uint，紫将数量)、8 `gen_orange`(uint，橙/金将数量)、9 `form_general`(List\<int\>，上阵武将列表)、10 `startech`(uint，星灵科技等级/点数)、11 `pet_type`(uint，出战灵兽形态 ID)、12 `pet_level`(uint，灵兽等级)、13 `pet_skills`(List\<uint\>，灵兽技能 ID 列表)、14 `icon`(uint，头像)、15 `battle_initiative`(uint，先制)、16 `active_achievement`(uint，当前佩戴称号 ID)、17 `id`(uint，目标 ID)。
- **协议 2：武将详情与护符宝石 `CSInspectGenInfo_0x15a` → `SCInspectGenInfo_0x15a`（cmd 346 / `0x15a`）**
  - 响应 3 字段：`geninfo: List<GenInfo>`（上阵武将详细信息列表，`GenInfo` 含武将模板/等级/星级/属性/装备槽位等）、`amulets`（护符列表）、`gems`（宝石列表）。
- **协议 3：称号/成就列表 `CSInspectAchievement_0x271` → `SCInspectAchievement_0x271`（cmd 625 / `0x271`）**
  - 响应 2 字段：`achievements: List<{ id, acquired, status0, seconds_left }>`、`active_achievement`（当前佩戴称号 ID）。
- **称号真源表 `achievements`（14 行，已确认即原版称号表）**：
  - 结构：`{ idachievement: 1..14, name: 称号中文名, desc: 获得条件描述, color: 5, param0: 1, time_limit: 2592000或31536000 }`；
  - 示例：`idachievement=1`「天下第一」（desc「赢得争霸赛冠军」，限时 30 天 `2592000` 秒）；`idachievement=2`「万王之王」；`4`「盖世英雄」（获得亚军）；`5`「登峰造极」（第 3~4 名）……（14 行全量已写入种子 `achievements`）。
- **js-next 对应数据源（全部核实真实存在）**：
  - 玩家基础：`repos.players.findById(playerId)`（`name, level, vipLevel, combatPower` 等）；
  - 武将行：`repos.heroes.listByPlayer(playerId)`（每行含 `id, templateId, level, star, exp, isMainHero` 等），`templateId` 对应 `tables.heroesById.get(templateId)` 的 `name`（中文名）和 `quality`（**取值已核实为字符串：`'GOD'` 71 个、`'GOLD'` 64 个、`'PURPLE'` 48 个、`'BLUE'` 235 个、`'RED'` 3 个**！）；
  - 上阵阵容与真实战斗属性：`loadPlayerBattleContext(repos, tables, targetPlayerId, parseTechSpiritRow(await repos.techSpirit.findByPlayerId(targetPlayerId)))`（`arena.ts:162` 已用它给任意 `opponentId` 加载真实阵容属性）：
    - 返回 `ctx.units`（`side: 'PLAYER'` 的上阵单位战斗属性快照：`id` 就是 `heroRow.id`（`battle-context.ts:119` `id: heroRow.id` 已核实！），含 `maxHp, atk, def, speed, critRate, critDamage, blockRate, dodgeRate` 等真实属性）、`ctx.roster`（含 `formation: Array<{ slot, heroId }>`、`statsByHeroId` 等）、`ctx.formationTemplateId`（阵型 ID，用 `getFormationTemplate(ctx.formationTemplateId)?.name` 得「天覆阵」中文名）、`ctx.spiritBeast`（可选出战灵兽快照）；
  - 竞技排名：`repos.p5.arena.findByPlayerId(targetPlayerId)`（`arena.ts:180` 已核实存在，返回含 `rank` 的行，无则 null）；
  - 灵兽状态：`repos.spiritStates.findByPlayerId(targetPlayerId)`（`battle-context.ts:156` 已核实！返回 `beastId, tier, level, exp, equippedSkillsJson` 等），其中 `equippedSkillsJson` 存的是 `spirit_skills.id`（整数数组，空槽为 null，表注释已核实），用种子 `spiritSkillInfo`（键为 `spirit_skills.id` 字符串，如 `'1'` → `{ name: '全军鼓舞', ... }`）映射成中文技能名，`beastId` 用种子 `spiritBeastNames`（`'1'` → `'虬龙'`）映射灵兽中文名；
  - 科技节点：
    - 科技树：`repos.techSpirit.findByPlayerId(targetPlayerId)` 返回的 `techLevelsJson`（对象 `{ "tech_military_atk": 3, ... }`），用种子 `techTreeNodeNames`（`'tech_military_atk'` → `'兵器锻造'`）映射中文名；
    - 星灵节点：同行 `starSpiritNodesJson`（对象 `{ "spirit_qinglong": 2, ... }`），用种子 `starSpiritNodeNames`（`'spirit_qinglong'` → `'青龙星灵'`）映射中文名；
  - 装备 / 护符 / 宝石 / 符文：用 `getWp10Tables()`（从 `'../db/wp10-equipment-tech.schema.js'` import）的 Drizzle 表对象通过 `exec` 查询（**已核实 key 名与列属性名**）：
    - `t.wp10Equipment`（表 `p9_wp10_player_equipment`）：属性 `playerId, name, quality, slot, enhanceLevel, equippedHeroId`（`enhanceLevel` 已核实存在）；
    - `t.wp10Amulets`（表 `p9_wp10_player_amulets`）：属性 `playerId, name, quality, rank, equippedHeroId`；
    - `t.wp10Gems`（表 `p9_wp10_player_gems`）：属性 `playerId, name, quality, level, equippedAmuletId, socketIndex`；
    - `t.wp10Runes`（表 `p9_wp10_player_runes`）：属性 `playerId, templateId, runeType, rank, level, equippedHeroId`（无 `name` 列，用种子 `runeTemplateNames[templateId]`（如 `'5级武力符石'`）显示中文名，取不到时显示 `${rank}级符文`）；
  - 称号：`import { playerTitles } from '../db/schema.js'`（活动方言 facade，自动对应 sqlite/pg）+ `eq(playerTitles.playerId, targetPlayerId)` 查询，列 `titleId, claimedAt, isEquipped`（`isEquipped` 在 SQLite 为 boolean 列（0/1）或 PG boolean —— 用 Drizzle `eq(playerTitles.playerId, ...)` 查回行后代码里判断 `row.isEquipped === true || (row.isEquipped as unknown as number) === 1` 兼容两种布尔返回形式最稳！）。

#### 3. 接口返回 Schema 设计（`packages/shared/src/schemas/wave7-inspect.schema.ts`）

全部用 Zod 定义，所有数字有限非负、所有字符串中文化（不把裸 `GOD/BLUE` 或数字 ID 直接当显示文案，显示字段都有中文名称）：

1. 品质标签映射辅助常量（写在该 schema 文件或单独小常量中并在前端共用）：`export const INSPECT_QUALITY_LABELS: Record<string, string> = { GOD: '神品', GOLD: '金品', PURPLE: '紫品', BLUE: '蓝品', RED: '红品' };`（导出供前端和 service 共用！）。
2. `InspectOverviewResponseSchema`：
   ```ts
   z.object({
     playerId: z.string().min(1),
     name: z.string().min(1),
     level: z.number().int().min(1),
     combatPower: z.number().int().min(0),
     arenaRank: z.number().int().min(0),          // 0 表示未上榜
     brawlRank: z.number().int().min(0),          // 乱斗/天梯未获取到时给 0，UI 显示「未上榜」
     heroCounts: z.object({ blue: z.number().int().min(0), purple: z.number().int().min(0), orange: z.number().int().min(0), total: z.number().int().min(0) }),
     formationTemplateId: z.string(),
     formationName: z.string(),                   // 如「天覆阵」
     formationHeroes: z.array(z.object({
       heroRowId: z.string(), templateId: z.string(), name: z.string(), level: z.number().int(), star: z.number().int(),
       slot: z.number().int(), qualityLabel: z.string(),
       maxHp: z.number(), atk: z.number(), def: z.number(), speed: z.number(),
     })),
     spiritSummary: z.object({ unlocked: z.boolean(), beastId: z.number().int(), name: z.string(), tier: z.number().int(), level: z.number().int() }),
     startech: z.number().int().min(0),           // 已激活科技总等级 + 已激活星灵节点总等级（对应 startech 汇总值）
     activeTitle: z.object({ titleId: z.number().int(), name: z.string() }).nullable(),
     icon: z.string(),                            // 头像标识或主将模板 id（前端不直接展示这串字符，只用于选头像 key）
   })
   ```
3. `InspectGeneralsResponseSchema`（对应 `0x15a`）：
   ```ts
   z.object({
     playerId: z.string(),
     formationName: z.string(),
     heroes: z.array(z.object({
       heroRowId: z.string(), templateId: z.string(), name: z.string(), level: z.number().int(), star: z.number().int(),
       quality: z.string(), qualityLabel: z.string(), deployed: z.boolean(), slot: z.number().int().nullable(),
       maxHp: z.number(), atk: z.number(), def: z.number(), speed: z.number(), combatPower: z.number().int().min(0),
       equipment: z.array(z.object({ id: z.string(), name: z.string(), qualityText: z.string(), slotText: z.string(), enhanceText: z.string() })),
       amulets: z.array(z.object({ id: z.string(), name: z.string(), qualityText: z.string(), rankText: z.string(), gems: z.array(z.object({ id: z.string(), name: z.string(), qualityText: z.string(), levelText: z.string() })) })),
       runes: z.array(z.object({ id: z.string(), name: z.string(), levelText: z.string() })),
     })),
   })
   ```
4. `InspectTechSpiritHonorResponseSchema`：为减少前端请求复杂度，提供第 3、第 4 个只读接口分别对应科技灵兽详情与称号成就：
   - 第 3 个接口 `GET /inspect/:playerId/spirit-tech` 返回 `{ playerId, spirit: { unlocked, beastId, name, tier, level, exp, skills: Array<{ slotIndex, skillId, name, qualityText, typeLabel }> }, techTree: Array<{ techId, name, level }>, starSpiritNodes: Array<{ nodeId, name, level }> }`；
   - 第 4 个接口 `GET /inspect/:playerId/honor` 返回 `{ playerId, activeTitle: { titleId, name } | null, titles: Array<{ titleId, name, desc, acquired, equipped, claimedAt, timeLimitSec }> }`。
   （共 **4 个只读 GET 端点**，对应原版 3 个协议，其中把原版 0x159 的灵兽/科技概要扩展成独立分页懒加载接口让弹窗切换页签时按需拉取，避免一次拉取所有装备列表太慢！）

#### 4. Service `apps/server/src/services/inspect-player.ts` 核心实现要求

**通用函数签名**：所有函数接收 `exec: DbExecutor`（只读句柄 `ctx.db.db` 即可）和 `repos: Repositories`（`createRepositories(ctx.db.db)`）、`tables: LoadedTables`、`targetPlayerId: string`。

**内部公共辅助**：
- `loadInspectSeed(tablesDir)`：用 §1.4 `loadWave7Seed` 读 `wave7-inspect-lookup.json`（Zod 校验字段形状）。
- `ensureTargetExists(repos, targetPlayerId)`：`const p = await repos.players.findById(targetPlayerId); if (!p) throw appError('NOT_FOUND', '玩家不存在', { playerId: targetPlayerId }); return p;`
- 品质映射函数 `qualityLabel(q: string | undefined): string`：按 `INSPECT_QUALITY_LABELS[q]` 返回「神品/金品/紫品/蓝品/红品」，未知返回 `'良品'`。
- WP10 数值 `quality`（整数 1..6 左右）转中文品质档位文字函数 `wp10QualityText(quality: number): string`：映射 `{1:'普通',2:'精良',3:'稀有',4:'史诗',5:'传说',6:'神铸'}`（表驱动写对象查表），缺省返回 `'普通'`（绝不显示 `quality: 4` 这种英文键或裸数字标签）。
- 装备部位 `slot` 英文字符串转中文 `slotLabel(slot: string)`：映射 `{ WEAPON:'武器', ARMOR:'铠甲', HELMET:'头盔', BOOTS:'战靴', NECKLACE:'项链', RING:'戒指', TREASURE:'宝物', ACCESSORY:'饰品', EQUIPMENT:'装备' }`（先读几行 `p9_wp10_player_equipment` 样本数据或在 `clean_device` 中看 `equipment_types`/`slot` 真实值集合再补充映射表，未知值兜底 `'装备部位'` —— 在写代码前用一行 Python 从 `clean_device` 的装备模板表查 `slot` 字段或英文枚举的真实取值写准！执行 agent 可跑 `Select-String -Path apps/server/src/db/wp10-equipment-tech.schema.ts -Pattern 'slot'` 及 Grep `slot:` 在 `services/wp10-equipment-tech.ts` 中的赋值确认字符串值，这里给出映射表及兜底 `'装备部位'` 保证绝不出现裸英文）。

**4 个 service 函数细节**：
1. `getInspectOverview(exec, repos, tables, targetPlayerId)`：
   - 校验玩家存在；加载 `seed`；
   - `heroRows = await repos.heroes.listByPlayer(targetPlayerId)`；
   - 遍历 `heroRows` 按 `tables.heroesById.get(h.templateId)?.quality` 统计：`BLUE` → `blue++`；`PURPLE` → `purple++`；`GOLD`、`GOD`、`RED` → `orange++`（高阶品质合并统计，UI 中文写「金/神将」）；`total = heroRows.length`。
   - 加载战斗上下文：`const techSpirit = parseTechSpiritRow(await repos.techSpirit.findByPlayerId(targetPlayerId));`（`parseTechSpiritRow` 从 `'../domain/player-modifiers.js'` import，`routes/campaign.ts:35` 已核实导出位置）→ `const ctx = await loadPlayerBattleContext(repos, tables, targetPlayerId, techSpirit);`（从 `./battle-context.js` import；若该玩家上阵为 0，`ctx.units` 为空数组不报错，`battle-context.ts` 本身不抛错 —— 只有 `campaign.ts:181` 外部检查了 length 抛错，`loadPlayerBattleContext` 自身对空阵容返回空 `units` 安全！）。**保险起见用 try/catch 包住 `loadPlayerBattleContext`**：若因目标玩家某项配置缺失抛异常，降级为从 `heroRows` 和 `formation` 表基础数据拼 `formationHeroes`（防止单个坏数据导致整个总览打不开）。
   - 计算上阵列表：取 `ctx.roster.formation`（每项 `{ slot, heroId }`）找到 `heroRows` 中 `id === heroId` 的行，再找 `ctx.units.find(u => u.id === heroRow.id)` 取其上阵快照的四维真实属性 `maxHp/atk/def/speed`（若找不到对应快照填 0），总战力只展示数据库权威字段 `player.combatPower`（不伪造单武将战力数字）。
   - `arenaRank`：`const arenaRow = await repos.p5.arena.findByPlayerId(targetPlayerId).catch(() => null);` 取 `arenaRow?.rank ?? 0`。
   - `brawlRank`：0（UI 显示「未参与/未上榜」；若仓库有现成天梯查询可接入真实名次，非必需）。
   - 灵兽概要：`const spiritRow = await repos.spiritStates.findByPlayerId(targetPlayerId).catch(() => null);` 有行则 `unlocked: true, beastId: spiritRow.beastId, name: seed.spiritBeastNames[String(spiritRow.beastId)] ?? '灵兽', tier: spiritRow.tier, level: spiritRow.level`；无行 `unlocked: false` 全 0 字符串「未契约灵兽」。
   - 科技总值 `startech`：解析 `techLevelsJson` 和 `starSpiritNodesJson`（容错 `JSON.parse` try/catch 默认 `{}`），把两个对象所有数值相加取整（非负）。
   - 佩戴称号：查 `playerTitles` 行，`isEquipped` 为 true/1 的行优先，取其 `titleId` 去 `seed.achievements` 找 `idachievement` 对应 `name`（找不到时显示 `'特殊称号'`），无则 `null`。
2. `getInspectGenerals(exec, repos, tables, targetPlayerId)`：
   - 查 `heroRows`（全部拥有武将，按是否上阵优先、等级降序排序展示：上阵武将排最前！）；
   - 调 `loadPlayerBattleContext` 拿 `ctx.units` 和 `ctx.roster`（上阵武将用 `ctx.units` 精确属性；未上阵武将 `statsByHeroId` 若有对应项则用其 `hp/atk/def/speed`，无则用其基础等级星级对应字段或显示 `0` 并在 UI 只给上阵武将展示四维属性条，非上阵武将卡片展示等级/星级/品质与穿戴装备信息 —— 简单做法：未上阵武将 `maxHp/atk/def/speed` 也从 `ctx.roster.statsByHeroId?.get(row.id)` 取，取不到填 `0` 且 UI 对 `!deployed` 的卡片不渲染属性数值行只显示「未上阵」）；
   - 一次性并行查该玩家的 WP10 装备/护符/宝石/符文 4 张表（用 Drizzle `inArray` 或 `eq(table.playerId, targetPlayerId)` 查全部行，在 JS 内存中按 `equippedHeroId` 分组！比在循环里每武将查一次快得多）；
   - 只挂**已穿戴到武将身上**（`equippedHeroId` 非 null 且非空串）的装备/护符/符文；护符下嵌套的宝石按 `gem.equippedAmuletId === amulet.id` 挂到对应护符的 `gems` 数组里；
   - 符文名称：`seed.runeTemplateNames[String(r.templateId)] ?? `${r.rank}级符文``，配 `levelText: \`等级 ${r.level}\``（英文 `Lv` 避免，全中文）。
3. `getInspectSpiritTech(exec, repos, tables, targetPlayerId)`：
   - 读 `spiritRow`：有则解析 `equippedSkillsJson`（`unknown` 类型安全转 `(number | null)[]`），按槽位索引 `slotIndex = 0..4` 过滤出非 null 技能 id，用 `seed.spiritSkillInfo[String(skillId)]` 映射 `name` 与 `typeLabel`（`skillTypeName` 中文如「鼓舞」，缺失给 `'灵兽技能'`），`qualityText` 按 `quality` 数字转中文品阶（如 2→「良品」、3→「上品」、4→「极品」、5→「神品」，用固定小映射函数）。
   - `techTree`：解析 `techLevelsJson`，过滤 `level > 0` 的项，按 `seed.techTreeNodeNames` 映射中文名（找不到对应名的过滤掉不显示裸 ID！保证全中文），按等级降序排列。
   - `starSpiritNodes`：同理解析 `starSpiritNodesJson`，用 `seed.starSpiritNodeNames` 映射中文名（如「青龙星灵」），过滤无中文名项，按等级降序排列。
4. `getInspectHonor(exec, repos, tables, targetPlayerId)`：
   - 查 `playerTitles` 该玩家行；每行用 `titleId` 查 `seed.achievements` 中 `idachievement === titleId` 的项，返回 `{ titleId, name, desc, acquired: true, equipped: 布尔转换, claimedAt: row.claimedAt, timeLimitSec: row 对应 time_limit }`；
   - 不在 `achievements` 14 行里的其他 `titleId`（若游戏其他系统发过自定义 `titleId`）：名称显示「专属纪念称号」并在 `desc` 写「特殊活动荣誉纪念」，**不显示裸数字**；
   - `activeTitle`：取 `equipped === true` 的第一个，或 `null`。

#### 5. 路由 `apps/server/src/routes/inspect-player.ts` 与注册

- 导出 `export const inspectPlayerRoutes: FastifyPluginAsync = async (app) => { ... }`（照 `routes/wp15-social.ts` L5、L107 格式：`const ctx = app.context; const authOnly = requireAuth(ctx);`）。
- 4 个 GET 端点（路径参数 `:playerId` 用 Zod `z.object({ playerId: z.string().min(1).max(64) })` 校验并 `parseInput`）：
  - `GET /inspect/:playerId/overview`
  - `GET /inspect/:playerId/generals`
  - `GET /inspect/:playerId/spirit-tech`
  - `GET /inspect/:playerId/honor`
  每个 handler 内调用对应 service（只读，无需 `withTransaction` 写事务，用 `createRepositories(ctx.db.db)` 直接读即可）并用对应 Zod Schema `.parse()` 后返回。
- 在 `apps/server/src/routes/index.ts` import 并注册（参照 `wp15SocialRoutes` 的注册方式）。外部完整 URL 为 `/api/v1/inspect/<playerId>/...`。

#### 6. 前端弹窗组件 `InspectPlayerModal.tsx` 与挂载

- **store `apps/client/src/ui/wave7/wave7c-overlay-store.ts`**（若不存在则新建）：
  ```ts
  import { create } from 'zustand';

  interface Wave7cOverlayState {
    inspectTarget: { playerId: string; name: string } | null;
    openInspect: (playerId: string, name?: string) => void;
    closeInspect: () => void;
  }

  export const useWave7cOverlayStore = create<Wave7cOverlayState>()((set) => ({
    inspectTarget: null,
    openInspect: (playerId, name) => {
      const id = playerId.trim();
      if (!id) return;
      set({ inspectTarget: { playerId: id, name: (name ?? '').trim() } });
    },
    closeInspect: () => set({ inspectTarget: null }),
  }));
  ```
- **宿主 `apps/client/src/ui/wave7/Wave7cOverlays.tsx`**（若不存在则新建，渲染 `<InspectPlayerModalHost />`；若 70 也往其中加东西，保持 `<InspectPlayerModalHost />` 独立一行即可）：
  内部 `const target = useWave7cOverlayStore(s => s.inspectTarget); if (!target) return null; return <InspectPlayerModal key={target.playerId} playerId={target.playerId} initialName={target.name} onClose={closeInspect} />;`（`key={target.playerId}` 保证从查看玩家 A 直接切换到玩家 B 时组件完全重置状态重新加载，不会串数据！）。
- **弹窗组件 `InspectPlayerModal.tsx`（用 §1.7 `<Wave7Dialog wide title="查看详情" ...>` 包裹）**：
  - 标题：`initialName` 非空时显示 `` `${initialName} 的详情` ``，否则显示「玩家详情」（拉到 overview 后用返回的 `overview.name` 更新标题显示 `` `${overview.name} 的名帖` ``）；
  - 5 个页签按钮（`min-h-[44px]`，`data-testid` 固定）：
    1. `overview`「总览」
    2. `generals`「武将装备」
    3. `spirit-tech`「灵兽与科技」（灵兽与星灵科技合在一页或分两页 —— 前面说 5 页签对应原版：总览、武将装备、星灵科技、灵兽、称号，共 **5 个页签**！那 `spirit-tech` 接口返回的数据可以在「灵兽」页签渲染上半部分灵兽卡、「星灵科技」页签渲染科技树与星灵节点列表（同一接口数据缓存到 modal state 里，切到这两个页签任一首次加载一次后共享渲染，非常高效！）—— 就这么做，5 个页签齐整对应原版！）
       - `star-tech`「星灵科技」
       - `spirit`「灵兽」
       - `honor`「称号」
       合计 5 个：`overview 总览`、`generals 武将装备`、`star-tech 星灵科技`、`spirit 灵兽`、`honor 称号`！
  - **懒加载策略**：`useEffect` 监听 `activeTab`：
    - `overview` 首次进入拉 `overview`；
    - 切到 `generals` 首次拉 `generals`（缓存 state，来回切换不重复请求）；
    - 切到 `star-tech` 或 `spirit` 任一首次拉一次 `spirit-tech` 缓存共享；
    - 切到 `honor` 首次拉 `honor`；
    - 每次拉取中显示「加载中…」占位（无转圈卡死，超时不抛白屏，`catch` 后在内容区显示中文错误提示「暂时无法查看该玩家详情，请稍后再试」和「重试」按钮）。
  - **各页签展示内容（全中文，品质用彩色小徽章文字，不露 ID）**：
    - **总览**：
      - 顶部名片：昵称大字、等级「Lv.{level}」、战力「{combatPower}」、竞技排名（`arenaRank > 0 ? \`第 ${arenaRank} 名\` : '未入榜'`）、佩戴称号徽章（有 `activeTitle` 显示金色「{name}」徽章，无则不显示）；
      - 武将收藏统计条：「蓝品武将 {blue} · 紫品武将 {purple} · 金/神武将 {orange} · 总计 {total}」；
      - 当前阵型：「出战阵型：{formationName}」；
      - 上阵武将阵容卡（按 `slot` 1..N 排列成卡片网格，每张卡显示武将中文名、`Lv.{level}`、星数「{star} 星」、品质中文徽章，点开/直接列出攻/防/血四维数值）。
    - **武将装备**：
      - 顶部显示阵型 `formationName` 和「仅展示该玩家当前养成与穿戴情况」提示；
      - 武将列表（上阵武将有「已上阵」绿色标签排最前，未上阵的显示「未上阵」）：
        - 武将卡片：头像占位首字图标或名称、`Lv.{level}`、`{star} 星`、品质徽章；上阵武将显示属性行「生命 {maxHp} · 攻击 {atk} · 防御 {def} · 速度 {speed}」（取整显示）；
        - 装备列表：逐条显示 `{name}（{slotText}）` + 品质中文 + 强化等级（`enhanceText` 如「强化 +5」）；
        - 护符列表：显示护符 `{name}` + 品质 + `{rankText}`，下方缩进列出镶嵌宝石「宝石：{name}（{levelText}）」；
        - 符文列表：显示「{name}」和等级。
    - **星灵科技**：
      - 上半区「科技研习」：已学科技列表（中文名 + 「{level} 级」进度条），空则显示「该玩家尚未研习科技」；
      - 下半区「星灵星座」：已激活星灵节点列表（如「青龙星灵」+ 等级），空则显示「该玩家尚未激活星灵」。
    - **灵兽**：
      - 若 `spirit.unlocked`：展示灵兽形态名称（如「虬龙」）、「{tier} 阶 · Lv.{level}」、已装配技能列表（每个技能卡显示中文技能名、类型中文 `typeLabel`、品质中文 `qualityText`；未装配的空槽显示「空技能槽」或不显示空槽）；
      - 未解锁显示「该玩家尚未契约出战灵兽」。
    - **称号**：
      - 顶部显示「当前佩戴称号：{activeTitle?.name ?? '未佩戴'}」；
      - 已获得称号卡片列表：称号名称（配金色/紫色边框对应品质）、描述 `desc`、获得时间（`formatDateTime(claimedAt)`，引 `../../../lib/format` 或本组件所在路径 `../../lib/format` —— `InspectPlayerModal.tsx` 在 `ui/wave7/` 下，到 `lib/format` 是 `../../lib/format`！核对 `ui/wave7/` 上溯一级到 `ui/` 再上溯一级到 `src/`，`src/lib/format` 存在（`ReportsTab` 在 `ui/panels/wp15/` 用 `../../../lib/format` 实证 `src/lib/format` 路径！所以 `ui/wave7/` 写 `../../lib/format` 完全正确！））。
- **菜单兜底入口**：玩家通过社交面板「好友」页签好友卡上的「查看详情」或「输入玩家 ID 查看」即可打开，两个入口都有明确按钮（不需要在 `GameplayMenuDock` 再放一个空查询框，好友面板按钮就是最直接稳定的菜单入口）。

#### 7. 先红后绿测试清单（后端 8 条 + 前端 5 条）

**后端 `apps/server/src/__tests__/wave7-inspect.test.ts`**：
1. **鉴权与不存在目标**：不带 token 请求 `/api/v1/inspect/<id>/overview` 返回 HTTP 401；带有效 token 请求一个不存在的 `playerId` 返回 HTTP 404 且 `code === 'NOT_FOUND'`。
2. **总览数据真实准确**：准备目标玩家 B（等级设到 35、有若干 `BLUE`/`PURPLE`/`GOLD` 品质武将（通过 `heroes.json` 实际存在的 `hero_gen_...` ID 招募/插入 `playerHeroes` 并配置上阵阵容），给 B 配好灵兽（`player_spirit_state` 行 `beastId` 与 `equippedSkillsJson` 含合法技能 id）和科技节点等级）→ 用玩家 A 的 token 调 B 的 `/overview`：断言返回的 `name === B.name`、`level === B.level`、`combatPower === B.combatPower`、蓝/紫/金将数量与 B 实际武将品质分布完全一致，`formationHeroes` 的 `name` 都是中文武将名（如「关羽」「明月仙子」）而非 `hero_gen_xx` 字符串，`formationName` 是中文阵型名（如「天覆阵」）。
3. **武将装备接口字段中文化与嵌套正确**：给玩家 B 的某上阵武将穿上 WP10 装备（`p9_wp10_player_equipment` 行 `equippedHeroId` 为该武将 ID，`name` 如 `'青釭剑'`，`quality=4`，`enhanceLevel=5`）、护符（`p9_wp10_player_amulets` 行 `equippedHeroId` 为该武将 ID，`name` 如 `'青龙护符'`）和镶嵌在该护符上的宝石（`p9_wp10_player_gems` 行 `equippedAmuletId` 为该护符 `id`），再给 B 放一个符文实例（`p9_wp10_player_runes` `templateId=45, rank=5`）→ 调 `/generals`：断言该武将的 `equipment[0].name` 含「青釭剑」、`amulets[0].name` 含「青龙护符」且其 `gems` 数组里包含对应宝石名，`runes` 中有名称含「符石」的中文名（如「5级武力符石」）！
4. **灵兽与科技中文映射**：调 B 的 `/spirit-tech`：断言灵兽 `name` 为中文灵兽名（如「虬龙」），`skills` 里的 `name` 是中文技能名（如「全军鼓舞」）而非数字，`techTree` 和 `starSpiritNodes` 非空且每项 `name` 都是中文（不含 `spirit_qinglong` 或 `tech_` 前缀的英文 ID！）。
5. **称号与佩戴状态**：给 B 的 `player_titles` 插入 `titleId = 1`（天下第一）且佩戴 `isEquipped = true`，再插入 `titleId = 4`（盖世英雄）未佩戴 → 调 `/honor`：断言 `activeTitle.name === '天下第一'`，`titles` 有 2 项且分别含「天下第一」「盖世英雄」及对应 `desc` 描述。
6. **绝对只读测试（不写目标玩家任何表）**：记录调 4 个 inspect 接口前后目标玩家 B 的 `players` 行（含 `stamina, lastStaminaAt, exp, copper, updatedAt`）、`player_heroes` 行、`player_spirit_state` 行、`player_titles` 行、WP10 装备表的快照（`JSON.stringify` 对比）—— 断言**调用前后完全一致，零字节变化**！（尤其验证 `lastStaminaAt` 没有被结算更新！）
7. **隐私脱敏测试**：把 4 个接口返回的 JSON 字符串拼起来检查，断言不包含目标玩家 B 的 `userId` 值（查询 B 的 `userId` 字符串，断言响应 JSON `.includes(bUserId) === false`），且不包含 `password` / `hash` / `userId` 字段名。
8. **种子查阅表完整性**：`wave7-inspect-lookup.json` 的 `achievements` 长度 14、`runeTemplateNames` 键数量 90、`spiritBeastNames['1'] === '虬龙'`、`spiritSkillInfo` 非空。

**前端 `apps/client/src/__tests__/wave7-inspect-ui.test.tsx`**（真实点击渲染，mock API）：
9. 打开弹窗默认在「总览」页签并拉取 overview 接口一次：显示目标昵称、战力、阵型名与上阵武将中文名；未佩戴称号时不显示称号徽章。
10. 点击「武将装备」页签：触发 `generals` 接口懒加载，展示武将装备、护符与护符下的宝石名称；切回「总览」再切到「武将装备」**不会重复请求**（验证缓存）。
11. 点击「灵兽」与「星灵科技」页签：两者共享一次 `spirit-tech` 拉取，分别渲染中文灵兽技能名与中文星灵/科技名（页面文本不含 `spirit_` 或 `tech_` 原始键）。
12. 点击「称号」页签：拉取 `honor` 接口并显示「当前佩戴称号：天下第一」和称号描述；API 失败时显示中文错误提示与「重试」按钮。
13. 好友列表集成测试：渲染 `FriendsSection` 或 `FriendCardView`（传一个好友 `playerId`），点击 `查看详情` 按钮后 `useWave7cOverlayStore.getState().inspectTarget.playerId` 等于该好友 ID，挂载的浮层中打开对应玩家弹窗。

#### 8. 执行步骤 Checklist 与 MuMu 真机 DoD

- [ ] Step 1：运行 `node scripts/extract/emit-wave7-seeds.mjs --only=wave7-inspect-lookup.json` 生成种子。
- [ ] Step 2：落盘 `wave7-inspect.schema.ts` 并在 `packages/shared/src/index.ts` 导出；写后端测试 #1~#8（RED），实现 service 与路由（GREEN）。
- [ ] Step 3：跑后端测试命令 `pnpm --filter @js/server exec vitest run --maxWorkers=10 src/__tests__/wave7-inspect.test.ts` 全绿；跑 server/shared `tsc --noEmit`。
- [ ] Step 4：实现前端 API、`wave7c-overlay-store.ts`、`InspectPlayerModal.tsx`、`Wave7cOverlays.tsx`（若不存在则建），修改 `HudRoot.tsx` 挂载、`FriendCardView.tsx` 和 `FriendsSection.tsx` 加「查看详情」与「查看该玩家」按钮；写前端测试 #9~#13（RED → GREEN）；跑 client `tsc --noEmit`、WebView CSS 检查与 WP14b 好友相关旧 UI 测试。
- [ ] Step 5：精确提交本卡文件：`feat(phase7-inspect): implement read-only player inspect modal and endpoints`。

**MuMu + PG16 真机验收步骤与 DoD**：
1. MuMu 登录账号 A，账号 B 提前拥有几个武将、装备、护符宝石和称号（用正常游戏行为打造或测试种子生成）。
2. 玩家 A 打开社交/好友面板：在好友列表中玩家 B 的卡片上点击「查看详情」（或在搜索框输入 B 的 ID 点「查看该玩家」），弹出 B 的个人详情弹窗。
3. 依次点击 5 个页签「总览 / 武将装备 / 星灵科技 / 灵兽 / 称号」：每页都显示 B 真实的数据与中文名称（武将叫「关羽」不叫 `hero_gen_67`、技能叫「全军鼓舞」不叫数字、装备显示中文名、称号显示「天下第一」或对应称号名及描述），无任何英文内部字段名、无 `#c=` 颜色控制码。
4. 在 B 的客户端同时操作 B 强化或领取体力，确认 A 查看 B 详情时不会把 B 的体力结算时间或状态改乱；A 关闭弹窗后好友列表正常可用。

---

---

## §五 Wave 7D 先执行卡：57/58 组队战积分与旧商店、59 跨服争霸竞猜（同分支顺序施工）

- **波次统一分支与 worktree（§五 与 §六 三卡共用同一个分支）**：分支 `feat/phase-7d-compete`，worktree `E:\google\workspace\js\worktrees\phase-7d`。
- **本波次总执行顺序（严格串行，三卡各提交独立 commit）**：**`T7-D2`（57/58，本节）→ `T7-D3`（59，本节）→ `T7-D1`（62，见 §六）**。文档把这三张卡按此物理顺序排列，执行 agent 从上往下依次做即可。
- **共享文件不冲突保障**：`Wave7dOverlays.tsx` 与 `Wave7dDockButtons.tsx` 在 `T7-D2` 中首次创建，后续 `T7-D3`、`T7-D1` 只在同分支内往既有文件追加自己的子组件/按钮行，不并行切分支争抢。

---

### `T7-D2` 57/58 组队战积分发奖与旧商店收口落地任务卡（57 团队争霸个人积分赛季发奖 + 58 天梯密店）

> 本任务卡包含 BACKLOG 第 5 项 **57**（团队争霸个人积分与结算发奖）与第 6 项 **58**（旧商店收口：天梯密店 `simple_shop_items` `shop_type=2`）两部分，**在同一张卡内一起落地**（因为 57/58 在 BACKLOG 里是同一项「57/58 组队战积分发奖与旧商店」，且 58 建立的通用 `simple-shop` 模块会直接被 59 押注商店复用）。验收时两部分都必须单独验收通过。

#### 1. 基本信息与文件清单
- **对应 BACKLOG**：`57/58 组队战积分发奖与旧商店`。
  - **57 目标**：现有 WP13 团队争霸（`teamfight`）只有阵营占领/城池归属/荣誉点商店（`teamfight_shops` 5 行已在 WP13 `buyTeamfightShopItem` L5628 上线，保留不动），缺少原版的**个人积分累计（`teamfight_points` 18 类积分）与赛季末按个人排名发放 `teamfight_bonuss` 52 档奖励**。本卡补齐这一整块。
  - **58 目标**：原版 `simple_shop_items` 中 `shop_type=2`（枚举 `SimpleShopType.ladder = 2`）的 **5 件天梯密店商品**（花 `ladder_gift` 神赐买铜钱/声望/天工宝具）未上线。本卡实现通用 `simple-shop` 购买模块（对应原版唯一购买协议 `CSSimpleShopBuy_0x3D7` cmd **983**）并上线天梯密店 5 行，同时补齐神赐 `ladder_gift` 的天梯对战产出，避免商店上线后货币无来源。

**门禁等级**：
- 57 团队争霸积分与领奖：跟随 WP13 团队争霸自身门禁（先调/沿用 `commandTeamfight` 的报名检查，查询个人积分接口使用 `requireAuth(ctx)` 已登录即可查看；领奖时已参加本赛季产生积分者才可领，未参与无记录返回空列表）。
- 58 天梯密店：与天梯（`ladder`）解锁门槛一致（`GAMEPLAY_UNLOCK_RULES.ladder` minLevel = **18**，用 `requireAuthAndMinLevel(ctx, 18, '天梯密店', 'ladder')`）；注意同一购买接口还服务 59 的押注商店（`shopType=1`），购买接口门禁统一用 `requireAuth(ctx)` 登录即可，**在购买函数内部按商品所属 `shop_type` 校验对应等级**（`shop_type=2` 要求主公 Lv.18 解锁天梯密店；`shop_type=1` 要求主公 Lv.41 解锁竞猜押注商店（原版 `texts 33119`「等级＞40级」），这样买押注商店商品不会被 Lv.18 门禁提前放行，两条业务线互不越权！）。

**新建文件（10 个）**：
1. `data/tables/seed/wave7-teamfight-points.json`（附录 A `--only=wave7-teamfight-points.json` 生成）
2. `data/tables/seed/wave7-simple-shops.json`（附录 A `--only=wave7-simple-shops.json` 生成）
3. `packages/shared/src/schemas/wave7-teamfight-points.schema.ts`
4. `packages/shared/src/schemas/wave7-simple-shop.schema.ts`（`T7-D3` 59 押注商店直接复用这两个 Schema！）
5. `apps/server/src/db/wave7-compete-points-shop.schema.ts`（本卡 4 张新表 DDL + Drizzle + ensure：`wave7_teamfight_member_points`、`wave7_teamfight_point_logs`、`wave7_teamfight_point_settlements`、`wave7_shop_purchase_orders`）
6. `apps/server/src/services/wave7-teamfight-points.ts`（积分发放、流水防重、排行查询、赛季结算领奖）
7. `apps/server/src/services/wave7-simple-shop.ts`（通用 simple-shop 读取、购买、幂等订单重放，供 58 和 59 共用）
8. `apps/server/src/routes/wave7-teamfight-shop.ts`（4 个 REST 端点：57 的 2 个 + 通用 simple-shop 的 2 个）
9. `apps/server/src/__tests__/wave7-teamfight-points-shop.test.ts`
10. 前端 4 个文件：
    - `apps/client/src/net/wave7-teamfight-shop-api.ts`
    - `apps/client/src/ui/panels/wp13/TeamfightPointsCard.tsx`（57 个人积分/排行/规则/赛季领奖卡）
    - `apps/client/src/ui/wave7/SimpleShopSection.tsx`（通用 simple-shop 商品列表组件，`shopType` 为 1 或 2，购买与奖励弹窗）
    - `apps/client/src/ui/wave7/SimpleShopModalHost.tsx`（双商店切换弹窗宿主：标题随当前商店切换为「天梯密店」或「竞猜押注商店」，顶部两个切换按钮让玩家一键在两者间切换，对应原版 `ShopUI` 的 `craftbet`/`ladder` 分类）及 `SimpleShopModalHost` 自带 zustand store `useSimpleShopModalStore`（`open(shopType: 1|2)` / `close()`）
    - 测试文件 `apps/client/src/__tests__/wave7-teamfight-shop-ui.test.tsx`

**修改既有文件（精确小改动）**：
- `packages/shared/src/index.ts`：追加两行导出 schema；
- `apps/server/src/routes/index.ts`：注册 `wave7TeamfightShopRoutes`；
- `apps/server/src/db/backup-repository.ts`：4 张表全部加入 `BACKUP_TABLE_EXCLUSIONS`；
- `apps/server/src/services/wp13-guild-nation.ts`：**只允许以下 3 处局部插入（不修改任何旧函数返回字段）**：
  1. `commandTeamfight` 的 ATTACK 分支（L5428 `await writeTeamfightAction(...)` 之后、L5429 `recordQuestEvent` 附近或 L5433 `return won ? ...` 之前）：插入对 `awardTeamfightAttackPointsTx` 的调用；
  2. `settleTeamfightProfile`（L4907）中 `status === 4`（采集完成 L4937–4942）和 `status === 5`（占领完成 L4943–4965）两个块内：插入完成采集/占领的积分发放调用（注意保存清空前的 `statusUntil` 原值作防重键！）；
  3. `playLadderMatch` 的 `matchRewards`（L2863–2870）组装处：追加 `ladder_gift`（神赐）产出项（若旧测试对 `rewards` 做精确数组匹配导致失败，按新增契约变更 `CC-05` 处理，见 §6）；
- 前端挂载：
  - 找到渲染 WP13 `cross`「团战争霸」页签的组件（Grep `Wp13CrossServerSection` 的挂载位置，确认它在哪个面板分支中被渲染，以及团队争霸 `teamfight` 与跨服争霸 `craft` 分别由哪个组件渲染 —— 本卡把 `<TeamfightPointsCard />` 挂在 `Wp13CrossServerSection.tsx` 中团队争霸（teamfight）卡片下方或顶部，先 Read 该文件找含「团队争霸」或 `teamfight` 字段的卡片位置插入一行独立组件，不动原 JSX；若团队争霸区块在 `Wp13GuildNationPanel.tsx` 的另一子组件中，就挂在真正渲染 `teamfight` 团队争霸的那个组件文件里）；
  - 「天梯密店」入口：在渲染天梯 `ladder` 页签的组件中（`Wp13GuildNationPanel.tsx` 中 `ladder` 分支，Grep `playLadderMatch` 或「天梯」定位具体子组件）加一个独立按钮组件 `<LadderShopEntryButton />`（或直接在页面顶部操作区加一个 `<button data-testid="open-ladder-shop-btn">天梯密店</button>` 调 `useSimpleShopModalStore.getState().open(2)`）；
  - `<SimpleShopModalHost />` 挂载到 `<Wave7dOverlays />` 中（与 62 Draft 的 `<DraftInvitePopupHost />` 并列一行渲染），并在 `GameplayMenuDock` 兜底区域（或 `Wave7dOverlays` 自带一个仅在特定入口显示的小按钮 —— 统一由 `GameplayMenuDock` 加一个独立小按钮组件 `<Wave7dDockButtons />` 挂在 `GameplayMenuDock` 底部，含「密店与押注商店」按钮 `data-testid="wave7-dock-simple-shop"` 打开 `<SimpleShopModalHost />`）。

---

#### 第一部分：`T7-D2-a` 57 组队战积分发奖

### 2. 原版真源与证据（ZigZag 真值与枚举名逐一核对）

- **表 `teamfight_points`（18 行真值）**（原版键 `teamfight_point`，主键字段 `type`）：
  - 原版积分类型枚举在 `_teamfight_point.cs`（L7–27 字段名已核实）与 `teamfight_points.type` 一一对应。**注意**：`wp13-guild-nation.json` 中残留的 `teamfight_points` 因未做 ZigZag 反变换把 `type` 翻倍成了 `2,4,6...36`，**绝对禁止读取那个翻倍字段**！本卡使用附录 A 从原始字节按 `ZigZag` 解码的 `wave7-teamfight-points.json` 中的 `teamfightPoints`（`type` 为 1..18 真值，`point` 为真值积分）：

    | `type` | 原版枚举名（`_teamfight_point.cs`） | 分值 `point`（真值） | 本卡触发规则（全部查表消费 `point` 分值） |
    | --- | --- | --- | --- |
    | 1 | `BOSS_ATTACK` | **10** | 攻击 NPC 守军城池获胜（参与攻城积分）或攻破大本营参与 |
    | 2 | `BOSS_DAMAGE` | **1** | 攻击要塞/城镇等重防 NPC 守军获胜（守军伤害积分）或普通 NPC 守军胜利附加伤害分 |
    | 3 | `BOSS_KILL` | **100** | 攻破敌阵大本营（`BASECAMP` 城类型）胜利（或击杀大本营级首领） |
    | 4 | `MINE_OTHER` | **12** | 采集完成时矿场归属权属于**敌方阵营**（`owner_side` 属于敌方非己非中立）→ 掠夺敌方矿点奖励 |
    | 5 | `MINE_SELF` | **4** | 采集完成时矿场归属己方或中立（`owner_side` 为己方或中立）→ 正常采矿积分 |
    | 6 | `OCCUPY` | **20** | 占领读条完成（`status===5` 结算归属成功）→ 占领城池积分 |
    | 7 | `PLAYER_DAMAGE` | **1** | 攻击有敌方玩家占领的城池获胜（对战玩家伤害积分） |
    | 8 | `PLAYER_DEAD` | **5** | 发起攻击但战斗失败（阵亡参与补偿积分），同时连杀清零 |
    | 9 | `PLAYER_KILL` | **10** | 攻击有敌方玩家占领的城池获胜（击杀敌方驻守玩家积分） |
    | 10 | `STREAK_KILL2` | **2** | 玩家连杀达到 2 连杀时的额外连杀奖励 |
    | 11 | `STREAK_KILL3` | **3** | 3 连杀额外奖励 |
    | 12 | `STREAK_KILL4` | **4** | 4 连杀额外奖励 |
    | 13 | `STREAK_KILL5` | **5** | 5 连杀额外奖励 |
    | 14 | `STREAK_KILL6` | **6** | 6 连杀额外奖励 |
    | 15 | `STREAK_KILL7` | **7** | 7 连杀额外奖励 |
    | 16 | `STREAK_KILL8` | **8** | 8 连杀额外奖励 |
    | 17 | `STREAK_KILL9` | **9** | 9 连杀额外奖励 |
    | 18 | `STREAK_KILL10` | **10** | 10 连杀及以上额外奖励（封顶按第 10 连杀档发） |

  - 验证种子：`teamfightPoints` 长度 18，`type` 恰好为 1..18 整数，`point` 对应 `[10,1,100,12,4,20,1,5,10,2,3,4,5,6,7,8,9,10]`。

- **表 `teamfight_bonuss`（52 行真值，键 `rank`）**：
  - 奖励数值结构：`money`（铜钱）、`reputation`（声望，`treasure_type=18`）、`honor_point`（荣誉点，`treasure_type=68`）。
  - 真值抽样（已由 `clean_device` 核验）：
    - `rank = 1`：`{ money: 200000, reputation: 1000, honor_point: 1600 }`
    - `rank = 2`：`{ money: 160000, reputation: 800, honor_point: 1200 }`（第 2 名声望 800、荣誉点 1200）
    - `rank = 3`：`{ money: 120000, reputation: 600, honor_point: 800 }`
    - `rank = -1`：`{ money: 120000, reputation: 600, honor_point: 600 }`
    - `rank = -2`：`{ money: 40000, reputation: 200, honor_point: 200 }`
    - `rank = 50`：`{ money: 6000, reputation: 30, honor_point: 20 }`（具体 `rank 4..50` 每一行的精确数值都在种子的 52 行里，代码全部直接查表不硬编码！）
  - **档位归属规则（拍板写进种子 `rules`）**：
    - 赛季结束排名第 1..50 名：查 `teamfightBonuses` 中 `rank === 名次` 的行发奖；
    - 第 51 名及以后，但本赛季累计个人积分 `>= rules.honorMinPoints`（默认 **500** 分）：查 `rank === -1`（`rewardRankForHonor`）荣誉参与档行发奖；
    - 第 51 名及以后且积分 `< 500`（但至少有过有效积分记录、points > 0）：查 `rank === -2`（`rewardRankForBase`）基础参与档行发奖；
    - 本赛季从未获得过积分（无记录）的玩家不发赛季奖励（无资格）。
  - **周赛季 key**：沿用 WP13 `teamfightSeasonKey(nowMs)`（`packages/shared/src/formulas/wp13-guild-nation.ts:847`，返回 ISO 周字符串 `'YYYY-Www'`）作为 `season_key`，与 WP13 团队争霸自身赛季周期完全一致（**每周一 UTC 切换 ISO 周** —— 在 UI 文案里告诉玩家「赛季按周结算，每周一刷新新赛季」）。

### 3. 数据库 3 张积分表（`apps/server/src/db/wave7-compete-points-shop.schema.ts` 内与本卡商店表一起定义）

全部用 §1.1 DDL 与 §1.2 Drizzle（`getWave7CompeteTables()` 统一返回本卡 4 张表 + 供 59 使用的其他表可按模块拆 `getWave7TeamfightPointTables()`）：

1. `wave7_teamfight_member_points`（个人周积分汇总）：
   - `season_key TEXT NOT NULL`、`member_id TEXT NOT NULL`（属性名用 `memberId` 而非 `playerId`）、`points ${big} NOT NULL DEFAULT 0`
   - `kill_streak ${big} NOT NULL DEFAULT 0`（当前连续击杀敌营玩家的连杀数）
   - `kill_count ${big} NOT NULL DEFAULT 0`、`occupy_count ${big} NOT NULL DEFAULT 0`、`mine_count ${big} NOT NULL DEFAULT 0`（统计辅助列）
   - `updated_at ${big} NOT NULL`
   - `PRIMARY KEY (season_key, member_id)`，索引 `idx_w7_tf_pts_rank (season_key, points)`。
2. `wave7_teamfight_point_logs`（积分流水与防重账本）：
   - `id TEXT NOT NULL PRIMARY KEY`（`randomUUID()`）
   - `season_key TEXT NOT NULL`、`member_id TEXT NOT NULL`、`action_key TEXT NOT NULL`（业务唯一防重键）
   - `point_type ${big} NOT NULL`（1..18 对应 `teamfight_points.type`）、`points ${big} NOT NULL`（本次发放的积分）
   - `created_at ${big} NOT NULL`
   - `UNIQUE (season_key, member_id, action_key)`（或 `CREATE UNIQUE INDEX IF NOT EXISTS uq_w7_tfp_log ON ... (season_key, member_id, action_key)`）。
3. `wave7_teamfight_point_settlements`（赛季结算发奖账本）：
   - `season_key TEXT NOT NULL`、`member_id TEXT NOT NULL`、`rank ${big} NOT NULL`（实际名次）
   - `bonus_rank ${big} NOT NULL`（命中的 `teamfight_bonuss.rank`，1..50 或 -1/-2）
   - `rewards_json TEXT NOT NULL DEFAULT '[]'`（实际发放成功的奖励快照，重放直接返回）`、settled_at ${big} NOT NULL`
   - `PRIMARY KEY (season_key, member_id)`。

三表均加入 `BACKUP_TABLE_EXCLUSIONS`（理由：竞技积分/赛季排行/发奖凭证，防止回档刷分或重复领赛季奖）。

### 4. Service `services/wave7-teamfight-points.ts` 实现规格

- **核心加分原子函数 `awardPointsTx(exec, { seasonKey, memberId, pointType, actionKey, now, statDelta? }, tablesDir): Promise<number>`**（内部在事务中执行，返回本次实际新增的积分值，重复 `actionKey` 返回 0）：
  1. 从缓存种子 `loadWave7TeamfightPointsSeed(tablesDir)` 读 `teamfightPoints`；查 `row = cfg.teamfightPoints.find(r => r.type === pointType)`，找不到抛 `INTERNAL_ERROR`（配置损坏 fail-loud）；本次分值 `pts = row.point`（若 `pointType` 允许自研修正分默认 0 不用，严格用表 `point`！）。
  2. 往流水表 `wave7_teamfight_point_logs` 插入行（`id: randomUUID(), seasonKey, memberId, actionKey, pointType, points: pts, createdAt: now`）使用 `.onConflictDoNothing().returning({ id: logTable.id })`：
     - 若返回数组为空（同 `(seasonKey, memberId, actionKey)` 流水已存在）→ 直接返回 `0`，**不重复加分**！
  3. 插入流水成功后，对 `wave7_teamfight_member_points` 累加 `points`：先 `insert ... onConflictDoNothing()` 确保汇总行存在，再执行原子自增更新（用 Drizzle `sql` 表达式 `sql\`${t.points} + ${pts}\`` 更新 `points` 列，并按 `statDelta` 同步更新 `killStreak`/`killCount`/`occupyCount`/`mineCount`/`updatedAt`）—— 原子 SQL 自增保证并发多次不同行为加分不会相互覆盖丢分！返回 `pts`。

- **防连杀并发的行锁**：ATTACK 加积分和更新 `kill_streak` 前先 `await repos.players.findByIdForUpdate(playerId)`（把 `repos` 作为参数传入或在 ATTACK 原代码里 L5282 已经执行过 `const player = await repos.players.findByIdForUpdate(playerId);` —— **原代码 L5282 已经在事务最开头锁了当前玩家的 `players` 行！** 因此当前玩家的 ATTACK 积分与连杀更新天然已被玩家行锁串行化，不会并发乱序！把被击败者 `ownerPlayerId` 的 `kill_streak` 清零时只是写一行 `kill_streak = 0`，原子更新无影响）。

- **三个业务挂钩函数（由 WP13 源码中插入调用）**：
  1. `awardTeamfightAttackPointsTx(exec, tablesDir, params: { seasonKey, playerId, actionId, won, opponentPlayerId: string | null, cityType: number, now }, constants: { basecampType: number; fortressType: number; townType: number }): Promise<void>`：
     - 防重 `actionKey = 'attack:' + actionId`（每次攻击指令 `randomUUID()` 唯一）；
     - `!won`（失败）：发 `pointType = 8`（`PLAYER_DEAD`），并将本人 `kill_streak` 重置为 0；
     - `won && opponentPlayerId`（击败驻守玩家）：发 `pointType = 9`（`PLAYER_KILL`）和 `pointType = 7`（`PLAYER_DAMAGE`）（每次 `awardPointsTx` 写不同子后缀流水：`actionKey = 'attack:'+actionId+':kill'` 和 `':dmg'` 防重）；然后计算连杀：读当前 `kill_streak`（首次为 0）→ `newStreak = oldStreak + 1`，更新 `kill_streak = newStreak`，若 `newStreak >= 2`：连杀档 `pointType = newStreak <= 10 ? (8 + newStreak) : 18`（`newStreak=2 → 10`、`3 → 11`……`10 → 18`，大于 10 取 18），发该档连杀分（`actionKey = 'attack:'+actionId+':streak'`）；并把 `opponentPlayerId` 的积分汇总行 `kill_streak` 清零（败者被终结连杀！）；
     - `won && !opponentPlayerId`（击败 NPC 守军）：发 `pointType = 1`（`BOSS_ATTACK` 10 分）和 `pointType = 2`（`BOSS_DAMAGE` 1 分伤害分）；若 `cityType === basecampType`（攻破大本营）再额外发 `pointType = 3`（`BOSS_KILL` 100 分）！（`newStreak` 是否增长？攻打 NPC 不算连杀玩家，连杀只在击败玩家时累加，写进规则说明！）
  2. `awardTeamfightMineCompleteTx(exec, tablesDir, params: { seasonKey, playerId, completedUntil, isEnemyMine, now })`：
     - `actionKey = 'mine:' + seasonKey + ':' + playerId + ':' + completedUntil`（每次采集完成周期唯一）；
     - 发 `pointType = isEnemyMine ? 4 : 5`（敌方矿 `MINE_OTHER` 12 分 / 己方或中立矿 `MINE_SELF` 4 分），`mineCount` +1。
  3. `awardTeamfightOccupyCompleteTx(exec, tablesDir, params: { seasonKey, playerId, completedUntil, now })`：
     - `actionKey = 'occupy:' + seasonKey + ':' + playerId + ':' + completedUntil`；
     - 发 `pointType = 6`（`OCCUPY` 20 分），`occupyCount` +1。

**在 `services/wp13-guild-nation.ts` 中精确插入代码片段（先 Read 原上下文核对行号偏移）**：
1. ATTACK 分支（原 L5418–5435）：
   - 在 `await writeTeamfightAction(...)`（L5419–5428）之后、`await recordQuestEvent(...)` 之前（或 `recordQuestEvent` 之后 `return won ? ...` 之前）插入：
     ```ts
     await awardTeamfightAttackPointsTx(tx, ctx.tables.dir, {
       seasonKey: season.seasonKey,
       playerId,
       actionId,
       won,
       opponentPlayerId: ownerPlayerId,
       cityType: teamfightCityType(targetTemplate),
       now: season.now,
     }, {
       basecampType: WP13_TEAMFIGHT_CITY_TYPE.BASECAMP,
       fortressType: WP13_TEAMFIGHT_CITY_TYPE.FORTRESS,
       townType: WP13_TEAMFIGHT_CITY_TYPE.TOWN,
     });
     ```
     （`teamfightCityType`、`WP13_TEAMFIGHT_CITY_TYPE`、`actionId`、`ownerPlayerId`、`won`、`targetTemplate` 全部在原函数作用域内已存在：L5291 `targetTemplate`、L5344 `ownerPlayerId`、L5360 附近 `won`、`teamfightCityType` L5478 已在同文件使用！加好 import `import { awardTeamfightAttackPointsTx, ... } from './wave7-teamfight-points.js';` 即可！）。
2. `settleTeamfightProfile` 的采集完成块（L4937–4942）：
   - 在 `if (status === 4 && statusUntil !== null && season.now >= statusUntil) {` 内，先保存 `const completedUntilMs = statusUntil;` 再 `statusUntil = null;`，并在块尾 `changed = true;` 前插入：
     ```ts
     // 查询该矿点归属判断是否为敌方矿点（owner_side 非己方且非中立 1）
     const mineCityRows = await dbQuery(tx, 'SELECT owner_side FROM p9_wp13_teamfight_cities WHERE season_key = ? AND city_id = ? LIMIT 1', [season.seasonKey, stationCityId]);
     const mineOwnerSide = mineCityRows[0] ? Math.floor(num(mineCityRows[0], 'owner_side', 0)) : 0;
     const mySide = Math.floor(num(row, 'side'));
     await awardTeamfightMineCompleteTx(tx, ctx.tables.dir, {
       seasonKey: season.seasonKey,
       playerId,
       completedUntil: completedUntilMs,
       isEnemyMine: mineOwnerSide !== 0 && mineOwnerSide !== 1 && mineOwnerSide !== mySide,
       now: season.now,
     });
     ```
     （注意：万一该调用内部抛错会怎样？为防加分异常导致玩家正常采集结算失败，**积分加分绝不应阻断主玩法**？不 —— 铁律「不静默吞错」，这里加分是同事务权威账本，若失败应整体回滚并显式报错（若配置齐全加积分不会抛错），保持事务一致性！同时 `settleTeamfightProfile` 也会被 `getTeamfightState` 等**查询接口**在事务内调用吗？查一下 `getTeamfightState` 是否在只读事务中调用 `settleTeamfightProfile` —— 看 L5544 `settleTeamfightProfile` 本身就会 UPDATE `profiles` 写库，说明所有调它的地方本来就在可写事务里！因此在里面写积分表完全安全兼容！唯一要确保的是 `ensureWave7TeamfightShopSchema(ctx.db)` 已在 WP13 相关入口或积分函数内部做过 ensure（`awardPointsTx` 内部调用一个轻量 `await ensureWave7CompeteTablesSchemaForExec(exec, ...)` 会开 execute DDL？**DDL 不能放在每个事务里重复执行** —— 正确做法：在 WP13 `ensureTeamfightRuntimeSchema` 末尾加一行 `await ensureWave7CompeteTablesSchema(handle)`（在 `commandTeamfight` L5277 `await ensureTeamfightRuntimeSchema(ctx.db)` 之后加一行 `await ensureWave7CompeteTablesSchema(ctx.db)`，以及在查询积分路由 handler 开头 ensure），保证所有走 WP13 的入口表都已建好，`settleTeamfightProfile` 内部纯做 DML 不跑 DDL！对于不走 `commandTeamfight` 直接调 `getTeamfightState` 触发采集结算的路径，在 `getTeamfightState` 路由 handler 也加 ensure 或把 ensure 放进 `ensureTeamfightRuntimeSchema`（它被 `getTeamfightState` 调用吗？让执行 agent Grep `ensureTeamfightRuntimeSchema(` 确认调用点，确保所有进入 `settleTeamfightProfile` 的路由在调用前已执行 `ensureWave7CompeteTablesSchema(ctx.db)`，列一份清单逐一加上 `await ensureWave7CompeteTablesSchema(ctx.db)`，一行代码无副作用幂等缓存只跑一次！）。）
3. 占领完成块（L4943–4965）：
   - 同样在块首 `const completedUntilMs = statusUntil;` 保存原值，在 `status = 0;` 前（城池 UPDATE 之后）调用 `await awardTeamfightOccupyCompleteTx(tx, ctx.tables.dir, { seasonKey: season.seasonKey, playerId, completedUntil: completedUntilMs, now: season.now });`。

### 5. 57 个人积分查询与上赛季奖励领取接口

**路由与 Schema**：
1. `GET /api/v1/teamfight/points/state`（`preHandler: requireAuth(ctx)`）：
   - 返回 `Wave7TeamfightPointsStateResponseSchema`：
     - `seasonKey: string`（当前周赛季 key，`teamfightSeasonKey(now)`）；
     - `myPoints: number`、`myRank: number`（本赛季积分排名，无积分为 0）、`killStreak: number`；
     - `topRankings: Array<{ rank, memberId, name, points, killStreak }>`（本赛季积分前 50 名，昵称从 `players` 表用 `inArray` 批量查出中文昵称）；
     - `rulesPreview: Array<{ pointType, label, point }>`（18 种积分规则说明：中文标签由 `TEAMFIGHT_POINT_LABELS: Record<number, string>` 常量映射（如 1→「攻破守军参战」、3→「攻破大本营」、5→「矿场采集」、9→「击败驻守玩家」、10..18→「连杀奖励（2连杀~10连杀以上）」），分值 `point` 从种子 `teamfightPoints` 读真值！）；
     - `rewardTierPreview: { top3: [{ label, rank, money, reputation, honorPoint }...], note: string }`（奖励档位预览展示前几名和档位规则说明中文文本）；
     - `claimableSeasons: Array<{ seasonKey, rank, bonusRank, rewards: Array<{ label, amount }> }>`（**所有已结束（`season_key < currentSeasonKey`）且玩家本赛季有积分且尚未在 `wave7_teamfight_point_settlements` 中领取过的赛季奖励预览列表**，最多列最近 4 个赛季防无限堆叠；领取前为预览，领取后从列表消失）。
2. `POST /api/v1/teamfight/points/claim-season`（`preHandler: requireAuth(ctx)`）：
   - 请求体 `Wave7TeamfightClaimSeasonRequestSchema = z.object({ seasonKey: z.string().min(4).max(20).optional(), requestId: z.string().min(8).max(64) })`；
   - 在 `ctx.db.withTransaction` 内执行：
     - 先 `const player = await repos.players.findByIdForUpdate(playerId)` **锁玩家主表行**（串行化该玩家全部并发领取）；
     - 确定目标赛季 `targetSeasonKey`：传入的 `input.seasonKey` 校验 `< currentSeasonKey`（不能领当前正在进行的赛季！领当前赛季抛 `PREREQUISITE_NOT_MET`「本赛季尚未结束，赛季结算后才能领取奖励」）；未传则选 `claimableSeasons` 中最新的一个（没有可领赛季抛 `CONFLICT`「暂无可领取的赛季积分奖励」或返回 `claimed: false` 幂等提示 —— 用抛错 `PREREQUISITE_NOT_MET` 明确提示玩家）；
     - **查账本幂等重放**：查 `wave7_teamfight_point_settlements` 是否已有 `(season_key = targetSeasonKey, member_id = playerId)`：有则直接解析 `rewards_json` 返回 `{ claimed: true, idempotent: true, seasonKey, rank: row.rank, rewards: parsed }` **不再发奖**！
     - 计算名次与奖励：
       - 从 `wave7_teamfight_member_points` 取该 `(season_key, member_id)` 行 `myRow`（没有则抛「未参与该赛季积分」）；再查出该赛季全部积分行按 `points DESC, updated_at ASC, member_id ASC` 排序，算出玩家名次 `rank`；
       - 按 §2 档位规则选出 `bonusRank`（1..50 或 -1/-2）和 `teamfightBonuses` 对应行 `bRow`；
       - 调 `grantOriginalTreasureTriples(repos, ctx.tables, playerId, [{ treasureType: 4, param1: bRow.money }, { treasureType: 18, param1: bRow.reputation }, { treasureType: 68, param1: bRow.honor_point }], now)` 真实入账铜钱、声望、荣誉点（返回 `Reward[]`）；
     - 插入 `wave7_teamfight_point_settlements` 行保存 `rewards_json = JSON.stringify(grantedRewards)`（以及用于展示的 labels 数组一并存进 JSON）；
     - 返回 `{ claimed: true, idempotent: false, seasonKey: targetSeasonKey, rank, bonusRank, rewards: grantedRewards, displayRewards: [{ label: '铜钱', amount: bRow.money }, { label: '声望', amount: bRow.reputation }, { label: '荣誉点', amount: bRow.honor_point }] }`（Schema 包含 `displayRewards` 供前端弹窗直接显示中文奖励名与数量！）。

**前端 `TeamfightPointsCard.tsx`**：
- 挂载在团队争霸面板中（与 WP13 团战界面同处）：
  - 顶部一行 3 个小卡：「本赛季个人积分 `{myPoints}`」「当前排名 `{myRank > 0 ? '第 ' + myRank + ' 名' : '未上榜'}`」「当前连杀 `{killStreak}`」；
  - 「领取上赛季奖励」提醒：当 `claimableSeasons.length > 0` 时显示醒目的金色横幅（「上赛季排名奖励可领取！」）及每个可领赛季的奖励预览和「领取奖励」按钮（`data-testid={`tf-points-claim-${s.seasonKey}`}`），点击调 `claim-season` 弹出奖励获得弹窗并刷新列表；
  - 「积分排行榜（前 50 名）」折叠列表（默认显示前 10 名 + 「展开全部」按钮）；
  - 「积分规则说明」折叠按钮点开显示 `rulesPreview`（如「攻破大本营 +100」「击败驻守玩家 +10」「连杀奖励 2~10 连杀 +2~10」「占领城池 +20」「矿场采集 +4~12」等全中文说明，绝不在标签里写 `BOSS_KILL` 英文枚举名）。
- 保留 `teamfight` 商店（荣誉点商店）原入口不动（它在 WP13 `buyTeamfightShopItem` 已上线，不在本卡重做）。

---

#### 第二部分：`T7-D2-b` 58 天梯密店（`shop_type=2` 旧商店收口）+ 通用 simple-shop 购买模块

### 6. 原版真源与证据（全部核实自 `Assembly-CSharp-firstpass/ShopUI.cs` 与 `SimpleShopType.cs`）

- **表 `simple_shop_items`（共 6 行真值，键 `id`）**：
  - `SimpleShopType` 枚举（原版 `Database/SimpleShopType.cs`）：`craftbet = 1`（竞猜押注商店）、`ladder = 2`（天梯密店）、`number = 3`。
  - 行字段：`id, shop_type, treasure_type, param0, param1, cost_type, cost_param0, cost_param1, quality`（`param0/cost_param0` 可能缺省为 0，`param1` 是数量）。
  - **`shop_type = 2`（天梯密店，5 行真值）**：

    | `id` | 商品奖励（`treasure_type` / `param1`） | 中文奖励名 | 价格（`cost_type` / `cost_param1`） | 中文价格 |
    | --- | --- | --- | --- | --- |
    | 1 | `treasure_type=4, param1=200000` | 铜钱 ×200,000（20 万） | `cost_type=99, cost_param1=100` | **100 神赐** |
    | 2 | `treasure_type=4, param1=2000000` | 铜钱 ×2,000,000（200 万） | `cost_type=99, cost_param1=1000` | **1000 神赐** |
    | 3 | `treasure_type=18, param1=200` | 声望 ×200 | `cost_type=99, cost_param1=100` | **100 神赐** |
    | 4 | `treasure_type=18, param1=2000` | 声望 ×2,000 | `cost_type=99, cost_param1=1000` | **1000 神赐** |
    | 5 | `treasure_type=88, param1=1` | 天工宝具 ×1 | `cost_type=99, cost_param1=9000` | **9000 神赐** |

  - **`shop_type = 1`（竞猜押注商店，1 行真值，供 59 使用，本卡通用模块一并支持）**：
    - `id = 6`：`treasure_type = 4, param1 = 20000`（**铜钱 ×20,000**），`cost_type = 79, cost_param1 = 1000`（**1000 争霸竞猜积分**），`quality = 5`。
  - **货币 `treasure_type` 名称铁证（`clean_device` 的 `treasure_types.json` 原表 `name` 与 `desc` 字段已逐行核实）**：
    - `id=4`：`name='money'`、`desc='钱币'`（js-next 中映射为 `COPPER` 铜钱入账 `players.copper`）；
    - `id=18`：`name='reputation'`、`desc='声望'`（映射 `CURRENCY('reputation')`）；
    - `id=79`：`name='craft_bet_point'`、`desc='争霸竞猜积分'`（原版 `Character.addParam` case `"craft_bet_point": craft_bet_point += param1` 独立资源，js-next 存 `wp7_player_currencies` 的 `currency_id='craft_bet_point'`）；
    - `id=88`：`name='amulet_forge_tool'`、`desc='天工宝具'`（原版 `Character.addParam` case `"amulet_forge_tool": amulet_forge_tool += param1`，js-next `SPEC[88]` 映射 `CURRENCY('amulet_forge_tool', '天工宝具')` 完全一致）；
    - `id=99`：`name='ladder_gift'`、`desc='神赐'`、`tooltip='用于天梯密店消费使用'`（这就是官方名称「**天梯密店**」和货币「神赐」的权威出处！原版 `addParam` 按 `name='ladder_gift'` 加减，js-next `SPEC[99]` 为 `CURRENCY('ladder_gift', '神赐')` 一致）。

- **UI 与协议位置**：
  - `ShopUI.cs:734-757`：`ShopCategoryType.craftbet` 遍历 `Global.simpleShops[1].items.Values`；`ShopCategoryType.ladder` 遍历 `Global.simpleShops[2].items.Values`。
  - **购买协议唯一共用**：`ShopUI.cs:909-913` `cs_simple_shop_buy(uint id)` → `CSSimpleShopBuy_0x3D7 { id: uint }` cmd **983**（`0x3D7`）；`sc_simple_shop_buy`（L916–945）回包 `SCSimpleShopBuy_0x3D7 { result: uint, bonus: Treasure, cost: Treasure }`（tag 1 `result` 0 成功、tag 2 `bonus`、tag 3 `cost`）：`result == 0` 时弹出 `BattleResultUI` 奖励展示窗（显示 `bonus`）、本地扣除 `cost`（`remParam` 按 `treasure_type.name` 扣 `ladder_gift` 或 `craft_bet_point`），当 `idtreasure_type == 79` 时额外在积分栏画 `-param1` 气泡飘字。
  - **不限购**：`simple_shop_items` 无 `limit` 字段，购买不限次数（只要货币够就能买）。

### 7. 通用 `simple-shop` Service 与数据库表（58 与 59 共用，一次写全）

**新表 `wave7_shop_purchase_orders`（通用购买幂等订单，在 `wave7-compete-points-shop.schema.ts` 中同文件定义）**：
- `player_id TEXT NOT NULL`
- `shop_kind TEXT NOT NULL`（统一写 `'SIMPLE_SHOP'`，58 和 59 共用同一命名空间，因为原版协议按 `id` 全局唯一购买，订单 `request_id` 在同一玩家下跨商店也唯一最安全！）
- `item_id ${big} NOT NULL`（原版商品 `id` 1..6）
- `request_id TEXT NOT NULL`
- `cost_json TEXT NOT NULL DEFAULT '{}'`、`rewards_json TEXT NOT NULL DEFAULT '[]'`、`result_json TEXT NOT NULL DEFAULT '{}'`
- `created_at ${big} NOT NULL`
- `PRIMARY KEY (player_id, shop_kind, request_id)`。
- 加入 `BACKUP_TABLE_EXCLUSIONS`：`'wave7_shop_purchase_orders': '阶段7商店购买幂等订单凭证，防止回档后重放请求重复扣费/发货'`

**共享 Schema `packages/shared/src/schemas/wave7-simple-shop.schema.ts`**（58 和 59 直接复用）：
- `SimpleShopItemViewSchema`：
  ```ts
  z.object({
    id: z.number().int(),
    shopType: z.union([z.literal(1), z.literal(2)]),
    rewardLabel: z.string(),           // 「铜钱」/「声望」/「天工宝具」
    rewardAmount: z.number().int(),    // param1 数量（例如 200000）
    rewardDisplayText: z.string(),     // 如「铜钱 ×200,000」或「天工宝具 ×1」（带千分位可读格式）
    costLabel: z.string(),             // 「神赐」或「争霸竞猜积分」
    costAmount: z.number().int(),      // cost_param1
    balance: z.number().int().min(0),  // 玩家当前对应货币余额
    canAfford: z.boolean(),
  })
  ```
- `SimpleShopListResponseSchema`：`{ shopType: z.number().int(), title: z.string(), costLabel: z.string(), balance: z.number().int(), items: z.array(SimpleShopItemViewSchema) }`。
- `SimpleShopBuyRequestSchema`：`z.object({ id: z.number().int().min(1).max(1000), requestId: z.string().min(8).max(64) })`（注意字段名就叫 **`id`** 对齐原版 `CSSimpleShopBuy_0x3D7`！）。
- `SimpleShopBuyResponseSchema`：
  ```ts
  z.object({
    result: z.literal(0),
    id: z.number().int(),
    shopType: z.union([z.literal(1), z.literal(2)]),
    bonusLabel: z.string(), bonusAmount: z.number().int(), bonusDisplayText: z.string(),
    costLabel: z.string(), costAmount: z.number().int(),
    balanceAfter: z.number().int().min(0),
    idempotent: z.boolean(),
    message: z.string(),
  })
  ```
  （对应 `SCSimpleShopBuy_0x3D7` 的 `result=0, bonus, cost` 语义，全部提供中文字段方便直接展示，不写英文枚举名！）

**`services/wave7-simple-shop.ts` 关键函数**：
1. `loadSimpleShopSeed(tablesDir)`：用 §1.4 `loadWave7Seed` 读 `wave7-simple-shops.json`（Zod 校验 `items` 长度 6、含 `shop_type` 1 和 2）。
2. `getSimpleShopList(repos, playerId, shopType: 1 | 2, tablesDir)`：
   - 校验 `shopType` 只能是 1 或 2（其他抛 `VALIDATION_ERROR`）；
   - 取 `shopType` 对应的 costLabel（`shop_type=2` → `'神赐'`、`shop_type=1` → `'争霸竞猜积分'`；按商品各自的 `cost_type` 查种子 `rules.currencyByCostType` 也可，直接支持每项读自己的 `cost_type` 查映射得到 `currencyId` 和 `label`，更通用！）；
   - 查玩家当前货币余额（用 `repos.wp7.currencies` 的查询方法 —— 先确认 `wp7.currencies` 上查余额的方法名：`trySpend` 已确认存在，查询单个货币的方法可能是 `get(playerId, currencyId)` 或 `listByPlayer(playerId)` —— **执行前用 Grep 在 `repositories.ts` 或 `wp7-repositories.ts` 找 `currencies` 对象字面量里 `trySpend` 附近的方法名**！若只有 `listByPlayer` 返回所有货币数组，就找 `c.currencyId === 'ladder_gift'` 的项的 `amount`（字段名若叫 `amount` 或 `balance` 先 Read 那一行接口定义确认属性名）！若无任何现成查询方法，直接用 Drizzle 查 `schema.wp7PlayerCurrencies`（`schema.ts` facade 导出 `wp7PlayerCurrencies`，列 `playerId, currencyId, amount` —— 先 Grep `wp7PlayerCurrencies = ` 确认列名属性名再写 select 查询，100% 稳妥）；
   - 过滤种子 `items` 中 `item.shop_type === shopType` 的行按 `id` 升序排列，逐行生成 `SimpleShopItemView`（`rewardLabel` 用映射函数 `treasureRewardLabel(t)`：`4 → '铜钱'`、`18 → '声望'`、`88 → '天工宝具'`、`5 → '灵气'`、`61 → '金钻'`、`60 → '符石'`；`rewardDisplayText` 用 `${rewardLabel} ×${rewardAmount.toLocaleString('en-US')}` 千分位格式），`title` 按 `shopType` 返回 `'天梯密店'`（shopType 2）或 `'竞猜押注商店'`（shopType 1）。
3. `buySimpleShopItem(repos, tables, playerId, input: { id, requestId }, tablesDir, now)`（**必须在路由 `withTransaction` 内调用**）：
   - `await repos.players.findByIdForUpdate(playerId)` 先锁玩家行；
   - 查 `wave7_shop_purchase_orders` 是否已有 `(player_id, shop_kind='SIMPLE_SHOP', request_id = input.requestId)`：
     - 若有：若该行 `item_id !== input.id` 抛 `appError('CONFLICT', '请求编号已用于其他商品，请刷新重试')`；否则解析 `result_json` 并强制 `{ ...parsed, idempotent: true }` 直接返回（**不重复扣费、不重复发货**！）；
   - 查种子 `items` 中 `item.id === input.id`：无则抛 `appError('NOT_FOUND', '商品不存在或已下架', { itemId: input.id })`；
   - **按商品 `shop_type` 做独立等级门禁**：
     - `item.shop_type === 2`：要求 `player.level >= 18`（不足抛 `appError('PREREQUISITE_NOT_MET', '主公达到 Lv.18 解锁天梯后可进入天梯密店', { requiredLevel: 18 })`）；
     - `item.shop_type === 1`：要求 `player.level >= 41`（59 竞猜押注商店门槛，不足抛 `PREREQUISITE_NOT_MET`「主公等级＞40级（达到 Lv.41）才可使用竞猜押注商店」）；
   - 查 `cost_type` 映射 `currencyInfo`（`79` → `'craft_bet_point'`「争霸竞猜积分」、`99` → `'ladder_gift'`「神赐」，未识别抛 `INTERNAL_ERROR`）；
   - 调 `spendWp7CurrencyStrict(repos, playerId, currencyInfo.currencyId, currencyInfo.label, item.cost_param1, now)` 扣费（余额不足自动抛 `INSUFFICIENT_RESOURCES` 中文提示）；
   - 调 `grantOriginalTreasureTriples(repos, tables, playerId, [{ treasureType: item.treasure_type, param0: item.param0 ?? 0, param1: item.param1 }], now)` 发放商品（`treasure_type` 4/18/88 都已在 `ORIGINAL_TREASURE_REWARD_SPECS` 中登记，映射 100% 非 null）；
   - 重新查最新货币余额 `balanceAfter`；构造 `result` 对象（`result: 0`、`id`、`shopType: item.shop_type`、`bonusLabel`、`bonusAmount: item.param1`、`bonusDisplayText`、`costLabel: currencyInfo.label`、`costAmount: item.cost_param1`、`balanceAfter`、`idempotent: false`、`message: '兑换成功！'`）；
   - 插入订单表保存 `cost_json`、`rewards_json`、`result_json` 后返回 `result`。

**路由端点（加在 `routes/wave7-teamfight-shop.ts` 中）**：
- `GET /simple-shop/items?shopType=1` 或 `shopType=2`（query Zod `z.object({ shopType: z.coerce.number().pipe(z.union([z.literal(1), z.literal(2)])) })`；`preHandler: requireAuth(ctx)` 登录即可查看（列表页可以预览，未达购买等级的玩家显示商品列表但购买按钮提示解锁等级 —— 或者列表页不加等级门禁让玩家能预览商品，购买时才卡等级，体验更好！））→ `SimpleShopListResponseSchema.parse` 返回；
- `POST /simple-shop/buy`（body `SimpleShopBuyRequestSchema`；`preHandler: requireAuth(ctx)`）→ `await ensureWave7CompeteTablesSchema(ctx.db)` → `ctx.db.withTransaction(tx => buySimpleShopItem(createRepositories(tx), ctx.tables, auth.playerId, body, ctx.tables.dir, now))` → `SimpleShopBuyResponseSchema.parse` 返回。

### 8. 神赐 `ladder_gift` 产出接入 `playLadderMatch`（58 商店货币闭环）

- **背景与原因**：58 天梯密店消耗 `ladder_gift`（神赐），但 js-next 当前 `playLadderMatch`（`services/wp13-guild-nation.ts:2725`）胜利只发 `COPPER` 铜钱（L2863–2870 `matchRewards` 数组），神赐没有任何日常产出渠道，不补产出商店就成了死店。
- **改动位置**：`services/wp13-guild-nation.ts` L2863–2872（`const matchRewards: Reward[] = won ? [...] : [...];` 之后、`const appliedRewards = await applyRewards(repos, ctx.tables, playerId, matchRewards, now);` 之前）：
  - 先读该函数上下文（L2725–2875）确认 `ctx` 与 `won` 变量在作用域内；
  - 加载 `ladderGiftIncome` 配置（从 `loadSimpleShopSeed(ctx.tables.dir)` 拿 `ladderGiftIncome`）：
    ```ts
    if (simpleShopCfg.ladderGiftIncome.enabled) {
      const giftAmount = won ? simpleShopCfg.ladderGiftIncome.winAmount : simpleShopCfg.ladderGiftIncome.loseAmount;
      if (giftAmount > 0) {
        matchRewards.push({ type: 'CURRENCY', currencyId: 'ladder_gift', currencyLabel: '神赐', amount: giftAmount });
      }
    }
    ```
  - **旧测试影响检查与 `CC-05` 契约变更处理**：
    - 改前 Grep 全仓 `apps/server/src/__tests__/` 中调用 `/wp13/ladder/match` 或 `playLadderMatch` 的测试（已确认 `wp13-guild-nation.e2e.test.ts` L505/516/561 调用），检查是否有 `expect(...rewards).toEqual(...)` 或 `rewards.length` 精确断言；
    - 若只是断言 `rewards.length > 0` 或包含铜钱项则直接通过（多数情况是这种）；若存在精确 `toEqual` 断言只含 1 项铜钱，按 `CC-05`（计划内契约变更：「天梯对战新增神赐货币产出，用于天梯密店消费」）把该旧断言的预期数组补上神赐项（铜钱项原样保留），并在 `part_01.md` §0.5 契约变更表中登记的 `CC-05` 行（合并时已补入）写下变更理由与同步修改位置。
  - 同时检查 `claimLadderReward`（L2947）是否有天梯段位结算奖励配置，不必强改，仅 `playLadderMatch` 日常对战产出神赐（胜 50、败 15）已足够形成可玩可测闭环（赢 2 场即可换第一件 100 神赐的 20 万铜钱，也可攒 9000 神赐换天工宝具）。

### 9. 前端实现（`SimpleShopSection.tsx`、`SimpleShopModalHost.tsx` 与入口）

- **`SimpleShopSection.tsx`**（props `{ shopType: 1 | 2 }`）：
  - 挂载/切换 `shopType` 时调 `listItems(shopType)` 拉取数据；
  - 顶部货币栏：显示「{costLabel}：{balance}」（如「神赐：100」或「争霸竞猜积分：2,500」）+ 右侧「刷新」小按钮；天梯密店额外显示一行小提示「参与天梯对战可获得神赐（胜利 +50 / 失败 +15）」，押注商店显示「参与争霸押注竞猜结算排名奖励可获得争霸竞猜积分」；
  - 商品网格：每件商品一张卡片（品质边框根据 `item.quality` 着色但只展示中文品质文字或不显示品质数字）：
    - 商品图标占位（用中文奖励名首字圆章 + 奖励色）与奖励大字 `item.rewardDisplayText`（如「铜钱 ×200,000」「天工宝具 ×1」）；
    - 价格行「消耗：{item.costAmount} {item.costLabel}」；
    - 「购买」按钮（`data-testid={`simple-shop-buy-${item.id}`}`，`min-h-[44px]`）：点击后 busy 防连点，调 `buy`（`requestId` 用每次点击新生成的 UUID）：
      - 成功返回：弹出内嵌奖励获得弹窗/提示「购买成功！获得 {bonusDisplayText}」（`data-testid="simple-shop-buy-success"`），更新顶部余额为 `balanceAfter` 或重新拉一次列表刷新 `canAfford`；
      - 失败（如 `INSUFFICIENT_RESOURCES` 余额不足）：toast 显示服务端返回的中文 message（如「神赐不足（需要 100）」），不弹奖励弹窗、不崩溃；等级不足（403 `PREREQUISITE_NOT_MET`）同样 toast 中文解锁条件提示。
- **`SimpleShopModalHost.tsx`**：
  - 导出 `useSimpleShopModalStore`：`{ open: boolean, shopType: 1 | 2, openShop: (type: 1 | 2) => void, close: () => void }`；
  - 弹窗用 `<Wave7Dialog>` 包裹，标题显示当前 `shopType === 2 ? '天梯密店' : '竞猜押注商店'`；
  - 标题栏下方放两个页签切换按钮：`竞猜押注商店`（`data-testid="simple-shop-switch-bet"`）和 `天梯密店`（`data-testid="simple-shop-switch-ladder"`），点击切换 store 的 `shopType`（实现原版 `ShopUI` 里 `craftbet` 和 `ladder` 两个分类在同一个购买面板切换的效果）；
  - 内容区渲染 `<SimpleShopSection shopType={shopType} />`（加 `key={shopType}` 切换时干净重挂载拉新数据）。
- **挂载与入口**：
  - `<SimpleShopModalHost />` 放进 `<Wave7dOverlays />`（`apps/client/src/ui/wave7/Wave7dOverlays.tsx`，同时包含 62 的 `<DraftInvitePopupHost />` 和本卡的 `<SimpleShopModalHost />`），并在 `HudRoot.tsx` 末尾挂 `<Wave7dOverlays />`（只挂一次！若 62 已经加过 `<Wave7dOverlays />` 就不要重复加）；
  - 天梯面板入口：在 `Wp13GuildNationPanel` 的 `ladder`（天梯）分支中插入 `<button type="button" data-testid="open-ladder-secret-shop" onClick={() => useSimpleShopModalStore.getState().openShop(2)} ...>天梯密店</button>`（或新建小按钮组件在合适位置插入 1 行 JSX）；
  - 菜单兜底入口：在 `GameplayMenuDock.tsx` 底部挂载一个 `<Wave7dDockButtons />`（新建 `apps/client/src/ui/wave7/Wave7dDockButtons.tsx`）：包含「天梯密店」按钮（`openShop(2)`）、「竞猜押注商店」按钮（`openShop(1)`，59 完成后也可用，本卡已建好可用！）以及 59 的竞猜主面板入口预留位（59 自己往里加按钮）和 62 的「校场夺帅」入口按钮（`openModal({ type: 'wp15-social' })` 后提示切到校场夺帅 —— 若实现了 WP15 tab 导航桥则直接跳到对应 tab）。

### 10. 先红后绿测试清单（57 后端 7 条 + 58 后端 8 条 + 前端 5 条）

**57 测试（后端 `wave7-teamfight-points-shop.test.ts` 上半部分）**（先 Read WP13 团战测试怎么让玩家报名团队争霸（`teamfight` signUp），Grep `teamfight` 在 `__tests__` 中找现成的报名/挑战辅助流程直接复用！）：
1. **种子真值与翻倍防护**：`teamfightPoints` 18 行，`type` 恰好是 1..18（不是 2,4,6...36），`point` 分别为 `[10,1,100,12,4,20,1,5,10,2,3,4,5,6,7,8,9,10]`；`teamfightBonuses` 52 行，`rank` 集合恰好为 `[-2, -1, 1..50]`，第 1 名为 `money=200000, reputation=1000, honor_point=1600`，`-1` 为 `120000/600/600`，`-2` 为 `40000/200/200`。
2. **ATTACK 积分入账与分值读表**：玩家报名团队争霸后对相邻敌方 NPC 城发起 ATTACK（`command: 2`）：
   - 若战斗胜利：积分增加额等于 `teamfight_points` 中 type 1 的 `point(10)` + type 2 的 `point(1)`（或加上大本营 type 3 的 100 分，按城池类型精确核对）；
   - 若战斗失败：积分增加 type 8 的 `point(5)` 且 `kill_streak` 为 0；
   - 调用 `GET /api/v1/teamfight/points/state` 返回的个人积分、榜单列表中的积分与服务端 DB 表 `wave7_teamfight_member_points.points` 一致，且非翻倍值。
3. **击败玩家连杀积分与终结连杀**：通过构造或连续在相邻敌方玩家城胜利，使同一玩家连续击败驻守玩家：
   - 第 1 次杀玩家：得 type 9（10）+ type 7（1）= 11 分（连杀为 1 不发连杀档）；
   - 第 2 次杀玩家：连杀变 2，额外发 type 10 的 2 分（共 +13 分）；
   - 模拟连杀 10 次：第 10 次额外发 type 18 的 10 分（分值严格查种子）；
   - 之后该玩家被别的玩家击败时其 `kill_streak` 被清零。
4. **采集与占领读条完成后才发积分（防发起刷分）**：发起 `MINE`（command 7）指令后**立即（未推进时钟）查询积分不变（未加采矿分）**；把注入时钟推进超过采集秒数 `gatherSeconds` 后再查询状态触发 `settleTeamfightProfile` → 积分增加对应 `MINE_SELF` 或 `MINE_OTHER` 分值；**再重复查询 3 次状态积分不再增加**（同一完成周期绝不重复发！）。对 `OCCUPY`（command 11）同理：发起占领后 30 秒读条期内无占领分，时钟推进 31 秒触发结算后增加 `OCCUPY` 20 分且重复查不加。
5. **积分流水防重**：直接对 service 函数 `awardPointsTx` 用同一个 `actionKey` 连续调用 3 次（以及并发 3 次）：断言汇总积分只加了一次 `pts`，流水表只有 1 行！
6. **跨周赛季结算领奖（档位正确与防重复领取）**：
   - 在赛季 S1 给 3 个测试玩家分别写入积分（如 P1 得 800 分、P2 得 100 分、P3 得 600 分）—— 若本机只有这 3 人上榜则 P1 排名 1 拿第 1 名档；为测试 `-1` 和 `-2` 档可直接向 `wave7_teamfight_member_points` 插入 50 个 `member_id` 为模拟高分的行（确保测试 3 个玩家排 51、52、53 名：其中 P2 积分 100 < 500 应命中 `-2` 档，P3 积分 600 ≥ 500 应命中 `-1` 荣誉档！）；
   - 把注入时钟推进到下一周（`teamfightSeasonKey(nowNext) !== teamfightSeasonKey(nowPrev)`，推进 8 天即可）；
   - 调用 `GET /teamfight/points/state` 确认 `claimableSeasons` 包含上一赛季 `seasonKey` 及正确的奖励预览；P1、P2、P3 分别调 `POST /teamfight/points/claim-season`：
     - P1（第 1 名）获得 `money=200000` 铜钱、`reputation=1000` 声望、`honor_point=1600` 荣誉点（核对 `wp7_player_currencies` 的 `honor_point` 和 `player_reputation` 或声望字段增加，以及 `players.copper` 增加 200000 —— 按 `players` 和 `reputation` 真实存储位置核对，`reputation` 可用 `applyRewards` 对应的存储查询断言前后增加量）；
     - P3 命中 `rank=-1` 拿到 120000 铜钱；P2 命中 `rank=-2` 拿到 40000 铜钱；
     - **重复点击领取**：三人各自再发一次相同或不同 `requestId` 的领取请求，确认不会二次入账（账本重放或提示已领取，奖励余额不变）；
     - **当前进行中的本赛季不可领**：用当前 `seasonKey` 调领取返回非 2xx 错误。
7. **WP13 原荣誉点商店与团队争霸不受影响**：WP13 `buyTeamfightShopItem` 现有测试和 `teamfight` 原有 E2E 测试全绿；备份导出不含本卡 3 张积分表。

**58 测试（后端测试下半部分）**：
8. **天梯密店商品列表精确**：请求 `GET /api/v1/simple-shop/items?shopType=2` 返回 5 件商品（id 1..5），`title === '天梯密店'`、`costLabel === '神赐'`，第 1 件显示「铜钱 ×200,000」价格 100 神赐，第 5 件「天工宝具 ×1」价格 9000 神赐；请求 `shopType=1` 返回的只有 id 6（押注商店 1 件，混不进天梯商品！），而 `shopType=3` 返回 400 参数错误。
9. **天梯密店购买铜钱/声望/天工宝具真实入账**：给测试玩家通过 WP7 货币发放函数/接口发放 `ladder_gift`（神赐）10,000 个：
   - 买 `id=1`（100 神赐换 20 万铜钱）：返回 `result=0`、铜钱增加 200,000、神赐余额减少 100；
   - 买 `id=3`（100 神赐换 200 声望）：声望增加 200、神赐再减 100；
   - 买 `id=5`（9000 神赐换 1 天工宝具）：`amulet_forge_tool` 货币增加 1、神赐正好扣 9000（此时剩余 10000-100-100-9000 = 800 神赐）；
   - **等级门禁**：Lv.17 玩家购买天梯密店商品被拒绝（提示 Lv.18），神赐不扣；Lv.20 玩家购买 `id=6`（押注商店商品，门槛 Lv.41）同样被拒绝（提示需 Lv.41），**说明同一购买接口内部严格按商品类型卡等级，L18 玩家不能用这个通用接口绕过 59 的 Lv.41 门槛！**
10. **购买余额不足与幂等重放**：只剩 50 神赐时买 100 神赐商品返回 `INSUFFICIENT_RESOURCES` 且神赐不变、背包不发货；同一 `requestId` 连续/并发请求 3 次购买 `id=1`：只扣一次 100 神赐、只发一次 200,000 铜钱（3 次响应都返回成功但后两次 `idempotent: true`）；同一 `requestId` 换买 `id=2` 返回冲突报错不扣费。
11. **天梯密店与 WP7 经济商店互不干扰**：原有 WP7 万宝天阁商店购买测试（`wp7-shops-economy.test.ts`）全绿未受影响。
12. **天梯战斗产出神赐闭环**：调用真实 `/api/v1/wp13/ladder/match` 打一场天梯（通过前置解锁条件），结算后玩家 `ladder_gift`（神赐）余额按胜 50 / 败 15 的配置增加，随后用获得的神赐在天梯密店购买成功！（若旧测试 `rewards` 精确断言需同步，走 `CC-05` 已记录并跑全绿。）
13. **错误 `itemId` 拒绝**：买 `id=999` 返回 404 `NOT_FOUND` 不扣任何货币。

**前端测试（`wave7-teamfight-shop-ui.test.tsx`）**：
14. `TeamfightPointsCard` 渲染积分、排名与 Top 榜（全中文，分值显示正确），有 `claimableSeasons` 时点击「领取奖励」调用 `claim-season` 并弹出奖励明细（铜钱、声望、荣誉点中文名）。
15. `SimpleShopSection`（`shopType=2`）显示「天梯密店」5 件商品、神赐余额与中文价格；点击购买调用接口并弹「购买成功！获得 铜钱 ×200,000」提示、更新余额；模拟接口报错「神赐不足」时显示该提示且不显示购买成功弹窗。
16. `SimpleShopModalHost` 顶部可切换「竞猜押注商店」与「天梯密店」两个页签，切换后渲染对应 `shopType` 商品；弹窗和面板文本中不包含 `shopType`、`cost_type`、`treasure_type`、`ladder_gift`、`craft_bet_point` 等英文键名。

#### 11. 执行步骤 Checklist 与 MuMu 真机 DoD

- [ ] Step 1：生成两个种子：`node scripts/extract/emit-wave7-seeds.mjs --only=wave7-teamfight-points.json` 与 `--only=wave7-simple-shops.json`（或一次不带 `--only` 生成全部种子但只 `git add` 本卡这两个 JSON 文件）。
- [ ] Step 2：落盘 `wave7-teamfight-points.schema.ts` 和 `wave7-simple-shop.schema.ts` 及 `index.ts` 导出；Grep 核实 `repos.wp7.currencies` 查询余额方法与列名；Grep `settleTeamfightProfile` 与 `ensureTeamfightRuntimeSchema` 的所有调用路径确认建表 ensure 已覆盖所有入口。
- [ ] Step 3：落盘 DB schema（4 表 ensure + Drizzle + 备份排除），实现 `wave7-teamfight-points.ts` 和 `wave7-simple-shop.ts`、路由注册；完成 WP13 的 3 处挂钩（ATTACK、MINE/OCCUPY 完成、`playLadderMatch` 神赐产出）。
- [ ] Step 4：写后端测试 #1~#13（RED → GREEN）全部跑绿；串行回归运行 `wp13-guild-nation.e2e.test.ts`、WP13 ladder/teamfight 相关测试文件、`wp7-shops-economy.test.ts`、`wave-6-foundation.test.ts`、`backup-coverage.test.ts`；跑 server/shared `tsc --noEmit`。
- [ ] Step 5：实现前端 API、`TeamfightPointsCard.tsx`、`SimpleShopSection.tsx`、`SimpleShopModalHost.tsx`、`Wave7dDockButtons.tsx` 并挂载到 `<Wave7dOverlays />`、`HudRoot.tsx`、`GameplayMenuDock.tsx` 和团队争霸/天梯面板入口；写前端测试 #14~#16（RED → GREEN）；跑 client 相关测试、`tsc --noEmit` 与 WebView CSS 检查。
- [ ] Step 6：精确提交：`git commit -m "feat(phase7-tf-shop): add teamfight personal points season rewards and ladder secret shop"`。

**MuMu + PG16 真机验收步骤与 DoD**：
1. MuMu 登录 Lv.25+ 测试号，进入「九州国战 · 演武争锋」→「团战争霸」里的团队争霸（teamfight）报名页，完成报名。
2. 在团队争霸地图对相邻敌城执行一次「攻击」（无论胜负）：进入积分卡或打开积分面板，确认「本赛季个人积分」按真实规则增加了对应分值，排行榜出现自己的昵称和积分，且显示的是正常分值（例如 10 分、5 分，不是翻倍的 20/10 配置 type 值）。
3. 执行一次矿场采集：刚点击开始时确认积分未马上增加；等读条结束后再看积分卡，确认增加了采矿积分（4 或 12 分），多刷新几次积分不再变。同样对空地占领读条结束后增加 20 分占领积分。
4. （跨周结算验证可在测试环境修改设备/服务时间或调 SQL 把积分记录的 `season_key` 改为上一周键后刷新积分卡）：出现「上赛季排名奖励可领取」提示，点击「领取奖励」弹出铜钱、声望、荣誉点奖励明细，确认账户铜钱、声望、荣誉点都真实增加；再点不再重复发放。
5. 天梯密店：
   - 打 2 场天梯对战（`神将榜/竞技` 页签下的「天梯」页签），确认每场结算后除铜钱外还获得了神赐（胜利 +50 或失败 +15）；或先用测试货币发放接口给账号发 10,000 神赐；
   - 点击天梯页签内的「天梯密店」按钮（或抽屉里的「密店与押注商店」→ 切到「天梯密店」）打开弹窗：显示 5 件商品（20 万铜钱、200 万铜钱、200 声望、2000 声望、天工宝具），顶部显示神赐余额；
   - 买一件「铜钱 ×200,000」：弹购买成功提示，神赐扣 100，铜钱增加 20 万；顶部点「竞猜押注商店」切换页签正常（等级不足 Lv.41 时购买会提示需要等级 Lv.41，等级够时 59 落地后即可正常购买），切回「天梯密店」正常；
   - 确认万宝天阁（主商城）原有「精选推荐 / 特权玉牌 / 限时特惠 / 珍宝坊市」完全正常可用。

---

---

### `T7-D3` 59 跨服争霸竞猜（武道会押注竞猜 + 押注商店 + 助威获胜奖励纠偏）落地任务卡

> **一句话目标**：完整落地原版「武道会押注」5 轮免费竞猜预测（四强选手排序、阵型 Top4、武将 Top4、灵兽第一回合技能 Top4、总决赛 BO5 比分），用**真实 `simulateBattle` 模拟并落库一场全服公开的 16 人淘汰赛锦标赛**（玩家可逐场 3D 回放每场比赛战报验证答案，绝不黑盒发答案），按原版计分公式（满分 69 分）在 5 轮窗口全部关闭后统一排名结算发奖（押注积分 `craft_bet_point` + 指定模板符石 + 金钻）；复用 `T7-D2` 已落地的通用商店模块上线押注商店（`simple_shop_items` `shop_type=1` `id=6`）；修正 WP13 助威「加成 +X%」的误读文案，并实现「支持的选手获胜后发铜钱 `money_bonus` + 金钻 `diamond_bonus`」的真实奖励结算。

#### 1. 基本信息与文件清单

- **对应 BACKLOG / ROADMAP**：BACKLOG 阶段 7 第 5 项「59 跨服争霸竞猜（下注）」；与 §五 `T7-D2`（57/58）及 §六 `T7-D1`（62）**同属 Wave 7D 统一分支 `feat/phase-7d-compete`**。
- **Git 分支与 worktree**：`feat/phase-7d-compete`（worktree `E:\google\workspace\js\worktrees\phase-7d`）。**必须在 `T7-D2`（57/58）已完成 Step 1~6 后再执行本卡（执行完本卡后再执行 §六 `T7-D1`）**（直接复用同分支已落盘的 `wave7-teamfight-shop.ts` 路由、`SimpleShopSection.tsx`（props `{ shopType: 1 | 2 }`）与 `wave7_shop_purchase_orders` 表，本卡**绝不重复创建商店路由、商店订单表或另写扣费购买函数**）。
- **前置底座依赖**：§一 的 `ensureWave7ModuleSchema`、`getActiveSchemaDialect`、`loadWave7Seed`、`grantOriginalTreasureTriples`、`spendWp7CurrencyStrict`、`Wave7Dialog`、`stripOriginalRichText`、`formatOriginalText`、`nextDailyHourMsUtc8` 已就位（若 `T7-00-01` 未先行合入，按 §一 原文在本分支创建同名底座文件，内容逐字一致）。
- **分支与文件白名单**：
  - **新建种子（1 个）**：`data/tables/seed/wave7-craft-bet.json`（通过附录 A 脚本生成，**严禁手抄浮点或时间戳**）。
  - **新建共享契约与纯公式（2 个）**：`packages/shared/src/schemas/wave7-craft-bet.schema.ts`、`packages/shared/src/formulas/wave7-craft-bet.ts`。
  - **新建服务端文件（5 个）**：
    1. `apps/server/src/db/wave7-craft-bet.schema.ts`（6 张表的双方言 Drizzle 对象、DDL 与 `ensureWave7CraftBetSchema`）
    2. `apps/server/src/services/craft-bet-simulator.ts`（确定性 16 人锦标赛 `simulateBattle` 模拟与真实战报/比分/统计生成）
    3. `apps/server/src/services/wave7-craft-bet.ts`（押注提交、轮次惰性结算、赛季统一排名发奖、自动代选、战报回放查询）
    4. `apps/server/src/services/wave7-craft-support-reward.ts`（助威获胜判定、模拟助威赛、奖励核销发放）
    5. `apps/server/src/routes/wave7-craft-bet.ts`（竞猜与助威领奖全部 REST 路由）
  - **新建前端文件（3 个）**：
    1. `apps/client/src/ui/panels/wp13/CraftBetSection.tsx`（竞猜主界面：5 轮页签、倒计时、候选选择与顺序调整、我的答案与得分、排行榜、规则弹窗、赛果战报回放）
    2. `apps/client/src/ui/panels/wp13/CraftSupportRewardCard.tsx`（助威记录获胜奖励结算卡：查看支持结果、领取获胜铜钱与金钻、一键领取、回放助威战报）
    3. `apps/client/src/ui/wave7/Wave7dDockButtons.tsx`（若 `T7-D2` 已建同名组件则直接合并其中的按钮项，不要重复创建同名重复函数：追加「武道会押注」打开入口按钮）
  - **新建测试文件（4 个）**：
    - `packages/shared/src/__tests__/wave7-craft-bet.test.ts`（排期窗口边界、CSV 校验、计分公式、BO5 比分合法性纯函数测试）
    - `apps/server/src/__tests__/wave7-craft-bet.test.ts`（锦标赛模拟幂等与公开透明、窗口拦截、逾期代选、赛季结算发奖防重、指定模板符石入账、商店购买复用）
    - `apps/server/src/__tests__/wave7-craft-support-reward.test.ts`（助威免费原记录兼容、回合结束判定、获胜发铜钱金钻、失败不发、防重领）
    - `apps/client/src/__tests__/wave7-craft-bet-ui.test.tsx`（竞猜面板交互与文案清洗、助威文案纠偏）
  - **修改既有文件（仅限白名单内小改动）**：
    - `packages/shared/src/index.ts`：追加 2 行导出（`wave7-craft-bet.schema.js` 与 `wave7-craft-bet.js`，按文件现有 `./schemas/...` / `./formulas/...` 后缀风格）。
    - `apps/server/src/routes/index.ts`：注册 `wave7CraftBetRoutes`（**注意端点路径不得与 `T7-D2` 的 `/simple-shop/*` 冲突**：本卡统一用 `/craft-bet/*` 前缀）。
    - `apps/server/src/db/backup-repository.ts`：把本卡 5 张新表全部加入 `BACKUP_TABLE_EXCLUSIONS`（本卡无 `backup: true` 个人养成表，全部是公共赛程/竞猜凭证/领奖防重账本）。
    - `apps/server/src/routes/wp13-guild-nation.ts`（先 Grep `supportCraftPlayer` 确认 WP13 争霸相关 REST 路由所在文件，若路由不在此文件则在实际文件内操作）：本卡不改动 WP13 既有 `/wp13/craft/*` 接口返回结构，仅在 `Wp13CrossServerSection.tsx` 挂载助威领奖卡。
    - `apps/client/src/ui/panels/wp13/Wp13CrossServerSection.tsx`：仅做两件事 —— ① 按 `CC-03` 修改 5 处 `bonusRate` 百分比展示文案（**保留 API `bonusRate` 字段不动**）；② 在跨服争霸助威区块末尾插入 `<CraftSupportRewardCard />` 与 `<CraftBetSection />` 两个挂载组件（若嫌页面过长，也可只把 `<CraftSupportRewardCard />` 挂此处，把 `<CraftBetSection />` 挂到独立抽屉弹窗，通过菜单按钮 `Wave7dDockButtons` 与 `Wp13CrossServerSection` 内「武道会押注」按钮打开 `<CraftBetModal />` —— **本文档统一采用「独立弹窗承载竞猜主页 + 争霸面板嵌入助威领奖卡与『武道会押注』入口按钮」**，避免 `Wp13CrossServerSection.tsx` 继续膨胀触发单文件行数红线！）。

#### 2. 原版真源与证据（全部逐行/逐字段核验）

1. **正式玩法名称与核心玩法机制（免费押注预测，不扣元宝！）**：
   - 客户端 UI 脚本 `js-origin/source/Assembly-CSharp/BetUI.cs`（武道会押注面板）与 `CraftWorldUI.cs`（跨服争霸赛主面板 `Global.craft_world`）：
     - 第 1~4 题为「题一选四个候选（每个 1 分，共 4 分）」+「题二对选出的四个按名次排序（每个顺位正确 2 分，共 8 分）」+ 顺位额外加分（`texts 33102`）；
     - 第 5 题为总决赛比分押注（下拉框 6 个比分选项，`BetUI.cs:273-278`：`3:0, 3:1, 3:2, 2:3, 1:3, 0:3`，押对得 5 分，`texts 33118`）；
     - **押注完全免费**，不扣铜钱、不扣元宝、不扣押注积分！（押注积分 `craft_bet_point` 是**赛后按全服排名发放的奖励货币**，只能在「押注商店」里消费，不能拿押注积分去押注）。
2. **`craftworld_bets` 7 行原表真值与「为什么是 1/4/5/6/8 这 5 轮」铁证**（数值来自反序列化字节 ZigZag 解码真值，**不取 device 翻倍假值**）：

   | `id` | `bet_type`（字段名同 `id`） | `choicenum` | `openday` | `starttime` → 北京时间 | `endtime` → 北京时间 | 是否启用 |
   | --- | --- | --- | --- | --- | --- | --- |
   | 1 | 1（四强选手排序） | 32 | 10 | 2015-10-10 **17:00** | 2015-10-11 **17:00**（24h） | **启用（第 1 轮）** |
   | 2 | 2（武将类别） | 4 | `null` | 2015-04-15 19:30 | 2015-04-15 22:17 | **不启用**（`openday` 为 null、4 月测试时间戳） |
   | 4 | 4（阵型 Top4） | 4 | 11 | 2015-10-11 **21:00** | 2015-10-12 **17:00**（20h） | **启用（第 2 轮）** |
   | 5 | 5（武将 Top4） | 4 | 12 | 2015-10-12 **21:00** | 2015-10-13 **17:00**（20h） | **启用（第 3 轮）** |
   | 6 | 6（灵兽技能 Top4） | 4 | 13 | 2015-10-13 **21:00** | 2015-10-14 **17:00**（20h） | **启用（第 4 轮）** |
   | 7 | 7（主角战技） | 4 | `null` | 2015-04-16 14:57 | 2015-04-16 17:43 | **不启用**（`openday` 为 null、4 月测试时间戳） |
   | 8 | 8（总决赛比分） | 4 | 14 | 2015-10-14 **21:00** | 2015-10-15 **17:00**（20h） | **启用（第 5 轮）** |

   - **5 个启用行的 `openday` 严格为 `10, 11, 12, 13, 14` 连续五天**，证明就是正式运营排期的五轮；`id=2`、`id=7` 是无 `openday` 的 2015 年 4 月早期测试残留行，保留在种子 `betDefs` 中（`enabled: false`）供溯源，运行时不开放入口、不接受提交（传 `betId=2` 或 `7` 返回 400 `VALIDATION_ERROR`）。
   - **结束时间绝不是 `startMs + 24h`**：第 1 轮是 17:00~次日 17:00（24 小时），第 2~5 轮是 21:00~次日 17:00（**20 小时**，与原表时间戳差 `1444640400 - 1444568400 = 72,000` 秒完全相等）！结束小时恒为 `endHour = 17`（北京时间），写在种子 `betDefs[].endHour` 里由数据驱动。
3. **`craftworld_bet_choices` 36 行候选真值与字段名陷阱**：
   - 关联列名是 **`idcraftworld_bet`**（不是 `bet_id`！）；字段为 `{ id, idcraftworld_bet, choice, name }`。
   - `idcraftworld_bet = 1`（四强选手）和 `= 8`（比分）各只有 **1 行占位空行**（`choice: null, name: ''`），表示这两题的候选不由静态表给出（第 1 题候选 = 本次武道会 16 名参赛选手；第 5 题候选 = 6 个固定比分）。
   - `idcraftworld_bet = 4`（阵型）共 **8 个候选**（`choice` 1..8，`name` 为天覆阵、鸟翔阵等 8 阵真名，已存种子 `bet4Candidates`）。
   - `idcraftworld_bet = 5`（武将）共 **8 个候选**：`choice` 为原版 `general_templates.id`：`[1204, 2, 1220, 3004, 115, 1208, 271, 1205]`，对应中文名 `灵牙仙 / 哪吒 / 斗姆元君 / 妖狐妲己 / 刘备 / 琼霄 / 龙吉公主 / 虬首仙`。
     - **武将模板 ID 映射（已实测 `heroes.json` 100% 全部存在）**：统一取 `heroTemplateId = 'hero_gen_' + choice`（即 `hero_gen_1204`, `hero_gen_2`, `hero_gen_1220`, `hero_gen_3004`, `hero_gen_115`, `hero_gen_1208`, **`hero_gen_271`**, `hero_gen_1205`）。
     - **防坑提醒**：`heroes.json` 里叫「龙吉公主」的有两个模板（`hero_gen_271` 和蓝色品质 `hero_gen_45`），**严禁按中文名模糊搜索取第一个**（那会错拿到 `hero_gen_45`）！本任务单种子 `bet5Candidates` 已显式写死每个 `choice` 对应的精确 `heroTemplateId`，代码直接读 `candidate.heroTemplateId`！
   - `idcraftworld_bet = 6`（灵兽技能）共 **8 个候选**：`choice` 为原版 `spirit_skills.id`：`[5, 8, 10, 13, 16, 17, 18, 4]`，中文名为 `破坏波动 / 毁灭波动·弎 / 毁灭波动·伍 / 毁灭波动·捌 / 寒冰波动 / 寒冰波动·贰 / 寒冰波动·弎 / 战意高扬`。
     - 战斗引擎铁证：`packages/shared/src/battle/types.ts:407-410` 的 `SpiritActionFrame` 中，**`skillId` 字段存的就是原版 `spirit_skills.id`**（注释原文 `/** 原版 spirit_skills.id */`），而 `originalSkillId` 才是 `idskill`（如 3005）。且 `spirit_skills` 这 8 行 `id` 恰好与 `choice` 完全相等！所以统计第 1 回合灵兽技能时**直接比较 `action.skillId === candidate.choice`**，绝不拿 `originalSkillId`（3005）去比（那样会全部得 0 分）！
4. **原版规则与题干文案原文（`texts` 表，已剥离 `#c=`/`#b=` 控制码，完整内置在种子 `texts` 字段中）**：
   - `texts 33119` 规则全文关键句：
     - 「1、玩家等级＞40级可以参加。」→ **解锁等级 `minPlayerLevel = 41`**（严格 `>40`）；
     - 「a）押注预测为5轮，分别在十六强、八强、四强、半决赛、决赛前开启。b）可进行押注的时间为自武道会决出32强后的每天21：00-次日17：00。c）逾期未进行押注的话系统会自动选出答案。」→ **逾期未提交的系统自动代选**（本卡实现见 §6，只对实际参与过押注的玩家代选，不给从未打开过面板的路人空投排名）；
     - 「a）每一道押注题都有对应的分数，所选出的答案满足押注题的要求即可得到分数。b）在武道会结束后，会对所有玩家按照答题得到分数来排名。c）系统会按照排名发放对应的奖励。」→ **全部 5 轮结束后统一按总得分排名发奖**；
     - 「最终得到的押注积分是根据当前排名以及人数来分配的。排名越靠前，获得的积分越多。」+ 冠军/亚军…第 15 名的奖励说明（5级符石*2 + 金钻*5000 … 1级符石*4 + 金钻*500）—— **奖励只有「押注积分 + 符石 + 金钻」，没有称号！绝不发称号**。
   - 各轮题干原文（种子 `texts` 中已存）：
     - 第 1 轮（betId 1）：`texts 33100`「竞猜本次武道会的四强选手(各1分,共4分)」+ `33101` 排序说明；
     - 第 2 轮（betId 4）：`texts 33106`「在16强至决赛的比赛中,在下列阵型里选出被使用次数最多的四个 (各1分,共4分)」（统计范围：**16 强至决赛**）；
     - 第 3 轮（betId 5）：`texts 33109`「在8强至决赛的比赛中,在下列武将里选出上场次数最多的四名 (各1分,共4分)」（统计范围：**8 强至决赛**）；
     - 第 4 轮（betId 6）：`texts 33112`「在4强至决赛的比赛中,在下列灵兽技能里选出在第一回合被使用次数最多的四个 (各1分,共4分)」（统计范围：**4 强至决赛**，且**只统计第一回合的灵兽技能释放**，不统计后续回合！）；
     - 第 5 轮（betId 8）：`texts 33118`「竞猜本次武道会总决赛的比分（5分）」。
   - 助威相关原版文案与行号（纠偏铁证）：
     - `CraftSupportUI.cs:100`：`__BaseUI.load_str(20740u, craft_support_bonus.bonus / 10000)` 配 `texts 20740`「`{0}万钱币`」—— **证明 `bonus / 10000` 是「万钱币」单位换算（如 `bonus=20000` → `2万钱币` = 20,000 铜钱），根本不是属性加成百分比！** `craft_support_bonuss` 45 行实测 `bonus` **100% 全部为 10000 的整数倍**（范围 20,000~300,000 铜钱 = 2万~30万钱币，`diamond` 10~40 金钻）。
     - `texts 20738`：「支持成功。如果您支持的选手获胜，您将获得支持奖励。」→ **必须选手获胜才发奖**。
     - `texts 20739`：「比赛已经开始，无法支持。」

#### 3. 排期、锦标赛模拟与计分规则完整拍板（自研参数全部写死，零模糊地带）

##### 3.1 周赛季与自然周 5 轮窗口（默认 `'weekly_utc8_monday'`）
- 原版 `openday=10..14` 是相对开服日的 5 个固定日，若强绑定「开服第 10~14 天」，在已经运营超过 14 天的 `js-next` 服务器上将**永远关闭无法游玩**。故落地为**每周循环一届「武道会押注」**（赛季 key 为该周周一的 `YYYY-MM-DD` 北京时间日期字符串 `seasonKey`，纯函数 `craftBetSeasonKey(nowMs)` 计算）：
  - 以每周 **北京时间（UTC+8）周一 00:00** 为本周赛季起点 `seasonStartMs = craftBetSeasonStartMs(seasonKey)`；
  - 第 `idx` 轮（`idx = 0..4` 对应 `enabledBetIds[idx] = [1, 4, 5, 6, 8][idx]`）的押注窗口：
    - `windowStartMs = seasonStartMs + idx * 86_400_000 + startHour * 3_600_000`（`startHour` 取自种子该题 `startHour`：第 1 轮 = **17**，第 2~5 轮 = **21**）；
    - `windowEndMs = seasonStartMs + (idx + 1) * 86_400_000 + endHour * 3_600_000`（`endHour = 17`，即**次日 17:00**）；
    - 校验结果：
      - 第 1 轮：周一 17:00 ~ 周二 17:00（24h）；
      - 第 2 轮：周二 21:00 ~ 周三 17:00（20h）；
      - 第 3 轮：周三 21:00 ~ 周四 17:00（20h）；
      - 第 4 轮：周四 21:00 ~ 周五 17:00（20h）；
      - 第 5 轮：周五 21:00 ~ 周六 17:00（20h）；
      - 五个窗口严格递增、互不重叠，且**全部在周六 17:00 前结束**（当周 24:00 前全部完成发奖，绝不跨周串档）！
- **窗口状态（左闭右开 `[windowStartMs, windowEndMs)`）**：
  - `nowMs < windowStartMs` → `'NOT_OPEN'`（未开启，显示开启倒计时，提交返回 `409 CONFLICT` `details.reason='BET_WINDOW_NOT_OPEN'`）；
  - `windowStartMs <= nowMs < windowEndMs` → `'OPEN'`（押注中，可免费提交与修改答案，重复提交覆盖上一次答案，**不限修改次数**，只要 `nowMs < windowEndMs`）；
  - `nowMs >= windowEndMs` → `'CLOSED'`（已封盘截止，**17:00:00.000 整点起拒绝任何新提交或修改**，返回 `409 CONFLICT` `details.reason='BET_WINDOW_CLOSED'`，对齐原版 `20739` 开赛不可押语义与 `33119`「17:00 截止」）。
- **时钟防作弊纪律**：`now` 一律取服务端 `ctx.now()`（集成测试可注入时钟工厂推进时间）；为便于 MuMu 真机验收演示 5 个不同窗口的开启/封盘状态，**仅服务端环境变量** `WAVE7_BET_CLOCK_OFFSET_MS`（毫秒，默认 `'0'`）允许整体平移「竞猜业务时钟」`betNowMs = ctx.now() + envOffsetMs`；**绝不接受前端请求体传时间戳**！单测与集成测试直接通过 `app` 的 `ctx.now` 或 service 参数 `nowMs` 精确控制时间。

##### 3.2 全服公开锦标赛（16 名参赛选手、5 题共享同一套真实模拟战报）
由于 js-next 的 WP13 `craft`（争霸赛）目前只有报名/阵容快照/赛程阶段与助威（`p9_wp13_craft_contexts` 只有 `status/turn/round`，**没有真实跨服淘汰赛场次表**），本卡按「真实战斗引擎模拟一场武道会」方案落地，做到**过程公开可回放、结果确定不可篡改、答案窗口内绝不泄露**：
1. **参赛名单生成（16 名选手，持久化后全周不变）**：
   - 在本周首次需要模拟赛（例如首次访问竞猜状态或首次提交押注，或第 1 轮窗口开启时）惰性调用 `ensureCraftBetTournamentSimulated`（在 `ctx.db.withTransaction` 内执行，先对 `wave7_craft_bet_seasons` 该 `season_key` 行做 `INSERT ... ON CONFLICT DO NOTHING` 占位，若 `tournament_json` 已非空则直接读取复用，**并发只算一次、永不重算**）：
   - 查询当前周 WP13 报名池：`SELECT player_id, battle_score FROM p9_wp13_craft_signups WHERE season_key = ? AND match_type = 1 ORDER BY battle_score DESC, player_id ASC LIMIT 16`（`season_key` 传 `teamfightSeasonKey(nowMs)` ISO 周键查询报名；即使跨自然周临界也能取到近期报名选手）；
   - 真实报名玩家按 `battle_score` 从高到低排在前面，不足 16 人时**用 16 名种子补满 16 名**：
     - 若真实报名玩家为 0（测试服/新服常见情况），直接用 16 名原版知名武将部曲作为 16 名参赛选手（命名 `${heroName}军团` 或直接用武将中文名作为战队名，UI 更清爽直接显示中文武将名如「关羽」「赵云」「曹操」「诸葛亮」「刘备」「张飞」「吕布」「周瑜」「貂蝉」「华佗」「司马懿」「明月仙子」等）；
     - 若不足 16 人，剩余席位按 `tables` 内固定顺序的高品质武将补位，取名 `${武将名}队`；**同名不重复**。
2. **每名参赛者的出战阵容与阵型（确定性构造，让 4 道统计题都有真实、可统计、非全 0 的数据）**：
   - 16 名选手按种子 `hash('craft-bet-contestants:' + seasonKey)` 洗牌后依次分配固定参赛编号 `contestantId = 1..16`（**`contestantId` 就是第 1 题 TopFour 候选的 `choice` 编号 1..16**，选手池数组顺序即候选展示顺序，存种子/赛季快照 `contestants: [{ contestantId, displayName, isRealPlayer, baseHeroTemplateId, level }]`）。
   - **每名选手每场大场的阵容（4 个上阵单位，`slot` 0..3）**：
     - `slot 0`：选手本体的代表武将（真实玩家若开启 `loadPlayerBattleContext` 快照则取其首个上阵单位属性并缩放至统一基准战力区间，或统一以 `hero_gen_67` 关羽为底座模板构造公平战力；**为保证竞猜结果主要由「策略/模拟」而非某个玩家氪金碾压决定，统一采用公平竞技战力尺度**：所有参赛者单位均以 `buildConfiguredEnemyUnits(tables, entries, idPrefix, nameOverride)` 构造，基准 `level` 取参赛选手自身等级（NPC 取 60）、`star` 取 4，再叠加 `contestantPowerMod`（按 `contestantId` 确定性微调 ±5% 攻防血，使模拟比赛有强弱势之分但保留翻盘悬念））；
     - `slot 1, 2, 3`：从第 3 题 8 个候选武将 `bet5Candidates`（`hero_gen_1204` 等 8 个）中按**确定性轮转分配公式**选 3 个填入：`pickIndex = (contestantId * 3 + stageIndex * 2 + (slot - 1) * 5 + rotationOffset) % 8`（其中 `stageIndex` 为该大场在 16 场中的序号 `0..15`，`rotationOffset` 由本场 `seed % 8` 决定），保证 8 个候选武将在 8 强至决赛的 8 个大场中都有大量且非完全均匀固定（由战斗轮次与淘汰赛晋级不同选手共同决定）的上场次数！
     - 同一方 4 个 `slot` 若出现重复模板（`slot 0` 恰好等于某个候选武将）允许（双方 `slot` 不重复即满足 `BattleInputSchema`：`slot` 0..3 互不重复即可）；`nameOverride` 让候选武将保持其真实武将中文名（`bet5Candidates` 的 `name`，便于玩家看回放时认出「哦，哪吒上场了」）！
   - **大场阵型分配（对应第 2 题 `bet4Candidates` `choice` 1..8）**：
     - 每个大场（淘汰赛 16 场对阵之一）给 `PLAYER` 方分配 `formationA = ((matchIndex * 5 + roundShift) % 8) + 1`、给 `ENEMY` 方分配 `formationB = ((matchIndex * 5 + roundShift + 3) % 8) + 1`（`roundShift = seed % 8`），保证 1..8 阵型都均匀被使用，同时由**真实比赛结果**决定选手晋级、决定后续轮次有哪些选手阵容参与统计 —— 最终 Top4 是「确定性种子 + 真实淘汰晋级赛果」共同作用的产物！
     - 同时尝试将阵型 1..8 映射到 js-next `tables.formations` 中对应 `id` 的阵型模板（若存在对应阵型模板则设置单位阵型效果或 `formationId` 字段；若 `BattleInputSchema` 不含阵型字段则仅记录 `formationChoice` 作为本场双方采用的阵型编号并在 `stats_json` 记录，**绝不强传 `simulateBattle` 不识别的字段导致 Zod `.strict()` 报错** —— 调用 `simulateBattle` 时严格只传 `part_04` 已验证合法的 `{ mode, seed, maxRounds, firstMover, units, spiritBeasts }` 字段！）。
   - **灵兽第一回合技能分配（对应第 4 题 `bet6Candidates` 8 个灵兽技能）**：
     - 每场大场的每一小局都传 `spiritBeasts: { PLAYER: beastA, ENEMY: beastB }`；
     - 其中 `BattleSpiritBeast.skills`（5 槽结构，字段名严格参照 `spirits.test.ts:152` 与 `services/battle-context.ts` 的 `spiritBeast` 结构 —— 落地前 Grep `BattleSpiritBeastSchema` 于 `packages/shared/src/battle/types.ts` 直接照抄该 Schema 的字段名 `{ beastId, beastName, maxRage?, maxCost?, skills: [...] }`，**严禁凭猜测写嵌套字段名**）的 **0 号槽放本场指定的候选技能 `choice`**，其余 4 个槽放 `choice=1`（龙息，消耗 2）等低消耗非候选或候选技能；
     - 关键引擎机制铁证（`engine.ts:1471-1474` + `spirits.test.ts:152-160`）：第 `round` 回合释放槽位 `chosen = castable[(round - 1) % castable.length]`，**第 1 回合（`round = 1`）恒释放 `castable[0]`（即 0 号槽技能，前提是其 `cost <= maxCost`）**！因此只要把 0 号槽放候选技能（最高 `cost` 为 8 的「战意高扬」）、`maxCost` 设为 **30**（灵格消耗上限充足），则**每一小局第 1 回合必定且只会释放该方 0 号槽的候选灵兽技能**！
     - 每个大场的双方 0 号槽候选技能编号 `skillA = bet6Candidates[(matchIndex * 3 + subGame * 2 + seedOffset) % 8].choice`、`skillB = bet6Candidates[(matchIndex * 3 + subGame * 2 + seedOffset + 4) % 8].choice`（第 1 小局 `subGame=0` 双方用 `+0` 与 `+4` 不同技能，BO5 后续小局通过 `subGame` 递增轮换，让候选技能在第 1 回合的出现次数取决于谁打进了半决赛/季军赛/总决赛以及 BO5 打了 3 局还是 5 局 —— 真实有悬念！）。

3. **淘汰赛对阵与 BO5 比分（共 16 个大场，`matchIndex` 固定 0..15）**：
   - 将 16 名选手按 `contestantId` 蛇形分入 16 强签表（`slotOrder = [1, 16, 8, 9, 5, 12, 4, 13, 3, 14, 6, 11, 7, 10, 2, 15]` 映射 `contestantId`），初始 8 场对阵为 `(slotOrder[2k], slotOrder[2k+1])`，`k=0..7`。
   - `matchIndex` 0..7（`stage='R16'` 16 强赛 8 场）：每对打单场 `simulateBattle`（BO1，`maxRounds: 15`），胜者（`report.summary.winnerSide === 'PLAYER'` 则 A 晋级否则 B 晋级；若平局（15 回合未分胜负 `winnerSide` 非 PLAYER 时）按 `playerTotalDamage` 高者胜，仍同则 A 胜 —— 写明平局决胜规则，保证必有胜者）晋级八强 `q8[8]`。
   - `matchIndex` 8..11（`stage='Q8'` 8 强赛 4 场）：`q8` 按 `(0,1), (2,3), (4,5), (6,7)` 配对 BO1，胜者进四强半决赛 `semi4[4]`。
   - `matchIndex` 12..13（`stage='SEMI'` 4 强半决赛 2 场）：`(semi4[0], semi4[1])` 与 `(semi4[2], semi4[3])` 各打 BO1，胜者进总决赛 `finalPair = [winner0, winner1]`，败者进季军赛 `bronzePair = [loser0, loser1]`。
   - `matchIndex` 14（`stage='BRONZE'` 季军赛 1 场）：`bronzePair` BO1，胜者 = 季军（第 3 名），败者 = 殿军（第 4 名）。
   - `matchIndex` 15（`stage='FINAL'` 总决赛 1 个系列赛）：`finalPair` 打**真实 BO5**（最多 5 小局，`maxRounds: 15`）：第 1 小局 `finalPair[0]` 为 `PLAYER`、奇数后续小局双方 `side` 互换模拟交换先手权（构造单位时把 `side` 与单位 `id` 同步交换，`firstMover` 按小局号轮换 `'PLAYER'`/`'ENEMY'`），每小局统计胜负累加 `winA` / `winB`，**一方先达到 3 胜立即结束系列赛**，最终 `scorePair = [winA, winB]`：
     - 数学性质：`winA` 与 `winB` 中必有一个等于 3，另一个在 `0..2` 之间 → `[winA, winB]` **100% 精确落在 `[3,0], [3,1], [3,2]` 或倒序 `[2,3], [1,3], [0,3]` 这 6 种合法比分之内**（已用纯函数单测覆盖全部可能），总比分字符串为 `${winA},${winB}`（注意：**统一从 `finalPair[0]` 的视角记比分还是按「先胜 3 局方 3 : 败方分」？原版 6 个选项 `3:0, 3:1, 3:2, 2:3, 1:3, 0:3` 恰好涵盖所有含 3 的有序比分，无论 `winA` 是 3 还是 `winB` 是 3，`${winA},${winB}` 都必然等于这 6 个选项之一！** 因此直接存 `${winA},${winB}` 即可，前端 6 个选项按钮的值也直接就是 `'3,0'`, `'3,1'`, `'3,2'`, `'2,3'`, `'1,3'`, `'0,3'`，一一对应零转换）！
     - **总决赛冠军 = BO5 大场胜者**（`winA === 3 ? finalPair[0] : finalPair[1]` 为冠军第 1 名，另一人为亚军第 2 名）；季军赛胜者第 3 名、败者第 4 名 → `topFourOrder` 为长度为 4 的 `contestantId` 数组（如 `[7, 3, 12, 1]`）。

4. **5 道题正确答案派生规则（`deriveBetAnswersFromSimulation` 纯函数，全部由持久化的真实模拟赛果计算）**：
   - **betId = 1（四强选手排序，`bet_choice` 4 个 `contestantId`）**：正确答案有序数组 = `[String(冠军contestantId), String(亚军contestantId), String(季军contestantId), String(殿军contestantId)]`。
     - 玩家可选候选池 = 16 名参赛选手列表（长度 16，满足原表 `choicenum` 上限 32：`16 <= 32` 合法）；每个候选在 UI 显示头像（或首字徽章）、选手昵称、`#参赛编号`。
   - **betId = 4（阵型 Top4）**：统计 `stage` 属于 **`['R16', 'Q8', 'SEMI', 'BRONZE', 'FINAL']` 的全部 16 个大场**（即「16 强至决赛」），每场大场把 `formationA` 与 `formationB` **各计 1 次**（双方各用了一个阵型，共 32 次阵型使用记录）；每个候选 `choice`（1..8）统计总次数 `count`，排序规则：**`count DESC, choice ASC`**，取前 4 个 `choice` 的字符串形式（如 `['3', '7', '1', '5']`）。
   - **betId = 5（武将 Top4）**：统计 `stage` 属于 **`['Q8', 'SEMI', 'BRONZE', 'FINAL']` 的 8 个大场**（8 强 4 场 + 半决赛 2 场 + 季军赛 1 场 + 总决赛 1 场 = 8 个大场，与「8 强至决赛」完全对应），统计每个候选武将（按 `heroTemplateId` 匹配 8 个 `bet5Candidates`）在该大场**出战阵容中是否出场**（同一武将同一大场多场小局重复上阵只计 1 次大场出场，保证 BO5 多打的小局不会扭曲「上场次数」的大场口径 —— UI 规则说明中写清「按淘汰赛场次统计各武将上阵场次数」），每个 `choice` 累计次数后按 **`count DESC, choice ASC`** 取前 4 个 `choice`（如 `['1204', '2', '115', '1208']`）。
   - **betId = 6（第一回合灵兽技能 Top4）**：统计 `stage` 属于 **`['SEMI', 'BRONZE', 'FINAL']` 的 4 个大场**（半决赛 2 场 + 季军赛 1 场 + 总决赛 1 场 = 4 强阶段全部 4 个大场，与「4 强至决赛」对应）中**所有小局 `report.rounds[0].spiritActions`（第 1 回合开场灵兽施法帧）**：遍历该帧数组每条 `action`，若 `action.skillId` 属于 8 个 `bet6Candidates` 的 `choice`，则对应 `choice` 计数 **+1**（双方两只灵兽各放 1 次，一局最多计 2 次）；按 **`count DESC, choice ASC`** 取前 4 个 `choice` 字符串。
   - **betId = 8（总决赛比分）**：正确答案为 `[String(winA), String(winB)]`（即 `['3','0']` 等），存储字符串 `'3,0'`。

5. **单题计分公式与赛季总分（原版 `texts 33100~33102` 逐字实现）**：
   - 对排序题（betId 1, 4, 5, 6），设玩家提交的 4 个有序整数为 `P = [p0, p1, p2, p3]`，正确答案 4 个有序整数为 `C = [c0, c1, c2, c3]`（先保证玩家答案 `P` 内无重复且都在该题合法候选集内，提交时校验）：
     - 集合命中数 `hitCount = P.filter(x => C.includes(x)).length`（`0..4`）→ **集合得分 = `hitCount * 1`**（满分 4 分，`texts 33100`「各1分,共4分」）；
     - 顺位精确命中数 `exactPos = P.filter((x, i) => C[i] === x).length`（`0..4`）→ **顺位得分 = `exactPos * 2`**（满分 8 分，`texts 33101`「各2分,共8分」）；
     - 顺位额外加分 `extraPoint`（`texts 33102`「题二顺位排序全对额外加4分,选对3项额外加2分,选对2项额外加1分,选对1项不额外加分」，主语是「题二顺位排序」，故按 **`exactPos`**（顺位完全排对的个数）判定）：`exactPos === 4 ? 4 : exactPos === 3 ? 2 : exactPos === 2 ? 1 : 0`；
     - **单题总分 `point = hitCount + exactPos * 2 + extraPoint`**。
     - 验算示例（写进单测精确断言）：
       - 完全全对 `P === C`：`hitCount=4, exactPos=4, extra=4` → **16 分**（4+8+4，满分）；
       - 集合 4 个全中、仅两两互换位置（如 `C=[1,2,3,4], P=[2,1,4,3]`）：`hitCount=4, exactPos=0, extra=0` → **4 分**（若误用 `hitCount` 判额外分会错给 8 分！单测专门锁死此例证明按 `exactPos`）；
       - 对 3 个位置且第 4 个也在集合内（如 `C=[1,2,3,4], P=[1,2,4,3]`）：`hitCount=4, exactPos=2`（注意此时只有 `1,2` 两个位置对！`P[2]=4≠3, P[3]=3≠4`，所以 `exactPos=2`）→ 得分 `4 + 4 + 1 = 9` 分；
       - 真正 3 个位置精确命中（如 `C=[1,2,3,4], P=[1,2,3,9]` 且 9 在候选池但不在 C 中）：`hitCount=3, exactPos=3, extra=2` → 得分 `3 + 6 + 2 = 11` 分；
       - 全错（集合 0 命中）：`0 + 0 + 0 = 0` 分。
   - 对比分题（betId 8）：`P = [a1, a2]`、`C = [c1, c2]`，完全相等（`a1===c1 && a2===c2`）得 **5 分**，否则 **0 分**（`hitCount`/`exactPos`/`extraPoint` 记 0/1 仅作展示，核心 `point` 为 5 或 0）。
   - **赛季总得分 `totalPoint`** = 5 道题得分之和，理论范围 `0..69`（`16*4 + 5 = 69`）。
6. **逾期自动代选规则（`texts 33119`「c）逾期未进行押注的话系统会自动选出答案」精确落地）**：
   - **触发时机**：赛季统一结算 `ensureSeasonSettled`（第 5 轮窗口结束 `nowMs >= 第5轮windowEndMs` 后首次被查询/领奖触发）。
   - **代选对象**：本赛季 `wave7_craft_bet_entries` 中**至少有 1 条 `is_auto = 0`（本人手动提交过至少一道题）**的玩家 `member_id`（从未参与过任何一轮押注的玩家不参与排名、不代选，保证排行榜都是真实参与者）。
   - **代选算法**：对该玩家缺失提交（`wave7_craft_bet_entries` 无对应 `(season_key, bet_id)` 行）的轮次，用确定性哈希种子 `hashString('craft-bet-auto:' + seasonKey + ':' + memberId + ':' + betId)` 初始化 `mulberry32` 伪随机：
     - 排序题：从该题全部合法候选 ID 数组中 Fisher-Yates 洗牌后取前 4 个作为顺序答案；
     - 比分题：从 `bet8ScoreOptions` 6 个比分中按随机下标取 1 个（如 `3:2`）；
     - 插入 `wave7_craft_bet_entries`（`is_auto = 1`、`submitted_at = 对应轮次的 windowEndMs - 1`、`bet_choice` 为生成的 CSV），随后与普通玩家记录一视同仁地调用 `scoreSingleBet` 算分。

7. **赛季排名、押注积分与发奖规则（100% 使用原表数值与指定模板符石）**：
   - **触发时机**：`nowMs >= 第 5 轮 windowEndMs`（即周六 17:00 后）惰性调用 `ensureSeasonSettled(exec, ctx, seasonKey, nowMs)`：
     - 开启事务前已 `await ensureWave7CraftBetSchema(ctx.db)`；
     - 在事务内**先对赛季行执行条件更新占坑**：`UPDATE wave7_craft_bet_seasons SET settled = 1, settled_at = ? WHERE season_key = ? AND settled = 0`（检查返回的受影响行数或先查 `settled` 字段；若发现 `settled === 1` 直接跳过结算逻辑，**幂等保证并发/重复请求绝不会重复发奖**；同时也在每张赛季结算表用 `(season_key, member_id)` 主键 `ON CONFLICT DO NOTHING` 双保险）；
     - 执行自动代选 → 计算每名参与玩家 5 题得分（把每题得分 `point` 回写到 `wave7_craft_bet_entries.point`）→ 汇总 `totalPoint`；
     - **排名排序键**：`totalPoint DESC, manualSubmittedCount DESC, firstSubmittedAt ASC, memberId ASC`（先比总分，再比手动答题认真度，再比完成时间先后，最后用 playerId 字典序兜底，100% 无并列歧义），从 1 开始连续编号 `finalRank`；
     - **每名玩家的奖励**：
       1. **押注积分（`craft_bet_point`）**（`craftworld_bet_point_params` 15 行 `rank` 1..15 各含 `top` 与 `adjust`）：
          - 当 `finalRank` 在 `1..15` 时：
            - 基础档位积分 `base = Math.round(param.top * (1 + param.adjust))`（同时消费 `top` 与 `adjust` 两列：`rank 1` = `Math.round(3000 * 1.30000001192092896)` = **3900**，`rank 2` = `Math.round(2600 * 1.25...)` 按原表浮点真值计算并用 `Math.round` 取整，单调递减到 `rank 15` 约 550）；
            - **人数加成（落实 `texts 33119`「根据当前排名以及人数来分配」中的「人数」因子）**：`countBonus = Math.floor(participantCount * param.adjust * participantBonusMultiplier)`（`participantCount` 为本赛季有效参赛人数，`participantBonusMultiplier = 1` 存于种子 `rules`；例如本赛季 8 人参赛，第 1 名额外得 `floor(8 * 0.3) = 2` 分，人越多积分池越高）；
            - `earnedBetPoints = base + countBonus`；
          - 当 `finalRank > 15`（但已参与至少 1 题）：发参与鼓励押注积分 `rules.consolationBetPoints`（自研参数 **50**，在规则弹窗中公示「第 15 名以后参与玩家均可获得 50 押注积分鼓励奖」，不让普通玩家空手而归）；
          - 发放方式：**结算时立即入账**（在事务内通过 `grantOriginalTreasureTriples` 发 `{ treasureType: 79, param1: earnedBetPoints }` —— `treasure_type=79` 在 `ORIGINAL_TREASURE_REWARD_SPECS` 中已确认映射 `CURRENCY('craft_bet_point')`，同时也可直接用 `repos.wp7.currencies` 的加分接口或 `applyRewards`，统一走 `grantOriginalTreasureTriples` 最稳），并把 `bet_points_granted` 记录到结算表（`earnedBetPoints`）。
       2. **符石与金钻排名礼包（`craftworld_bet_bonuss` 30 行，`rank` 1..15 每档 2 行）**：
          - 原表每 `rank` 有 2 行：一行 `treasure_type = 60`（符石），`param0` 为符石模板 ID（`45` 5级符石、`44` 4级、`43` 3级、`42` 2级、`41` 1级），`param1` 为数量（如冠军 `param1=2` 枚 5 级符石）；另一行 `treasure_type = 61`（金钻 `diamond`），`param1` 为数量（如冠军 5000 金钻、第 15 名 500 金钻）；
          - **关键铁律（符石指定模板）**：`treasure_type = 60` 必须按 `param0` 精确发放对应等级符石模板实例 —— **统一调用 §1.5 底座 `grantOriginalTreasureTriples(repos, tables, playerId, triples, now)`**（它内部对 `treasureType === 60 && param0 > 0` 自动路由到 `grantSpecificRuneTemplates` 精确生成 `idrune_template = param0` 的符石，不走随机模板池！）！
          - 发放方式：排名 1..15 的实物礼包（指定符石 + 金钻）写入赛季结算账本 `rewards_json`（三元组数组），状态标记为「可领取」（`gift_claimed = 0`），玩家在竞猜面板「我的赛季奖励」区域点击**「领取排名礼包」**按钮手动领取（符合原版活动奖励手动领取体验，且 UI 可弹出华丽奖励预览与获得反馈），后端 `POST /craft-bet/claim-season-gift` 事务内先锁玩家行、再对 `(season_key, member_id)` 行做 `UPDATE ... SET gift_claimed = 1 WHERE gift_claimed = 0` CAS 核销后调 `grantOriginalTreasureTriples` 发放，**重复点击直接返回已领取状态和原快照，绝不重发**！

#### 4. 种子文件 `data/tables/seed/wave7-craft-bet.json`（通过附录 A 生成，字段已 100% 预置核验）

- **生成方式**：执行附录 A 的 `node scripts/extract/emit-wave7-seeds.mjs --only=wave7-craft-bet.json`，脚本内嵌了从 `clean_device`（ZigZag 解码真值表）提取的全部 7 行 `betDefs`、3 组各 8 个的候选（含精确 `heroTemplateId`）、30 行 `betBonusRows`、15 行 `betPointParams`（保留 IEEE-754 float 原值如 `0.30000001192092896`）、45 行 `craftSupportBonusRows` 以及清洗后的全部原版 `texts` 文案。
- **结构总览（与共享 Zod Schema 逐字段一致）**：
  - `version: 1`（number literal `1`）；
  - `sourceNote: string`；
  - `betDefs: Array<{ id: number; betType: number; choiceNum: number; openDay: number | null; startHour: number; endHour: number; sourceStarttime: number; sourceEndtime: number; enabled: boolean }>`（7 项，`enabledBetIds` 为 `[1, 4, 5, 6, 8]`）；
  - `enabledBetIds: number[]`（固定 `[1, 4, 5, 6, 8]`）；
  - `bet4Candidates: Array<{ choice: number; name: string }>`（8 项，`choice` 1..8）；
  - `bet5Candidates: Array<{ choice: number; name: string; heroTemplateId: string }>`（8 项，`choice` 与 `heroTemplateId` 严格一一对应）；
  - `bet6Candidates: Array<{ choice: number; name: string }>`（8 项，`choice` 为 `spirit_skills.id`）；
  - `bet8ScoreOptions: Array<[number, number]>`（6 项：`[3,0], [3,1], [3,2], [2,3], [1,3], [0,3]`）；
  - `betBonusRows: Array<{ rank: number; treasureType: number; param0: number; param1: number }>`（30 项，每 `rank` 1..15 有 2 行）；
  - `betPointParams: Array<{ rank: number; top: number; adjust: number }>`（15 项，`rank` 1..15）；
  - `craftSupportBonusRows: Array<{ id: number; type: number; turn: number; level: number; bonus: number; diamond: number }>`（45 项，`bonus` 全部整万、范围 20000~300000）；
  - `texts: Record<string, string>`（含键：`q1_1`, `q1_2`, `extraRule`, `q4_1`, `q4_2`, `q5_1`, `q5_2`, `q6_1`, `q6_2`, `q8_1`, `ruleFull`, `maxSelectFour`, `roundScoreFmt`, `canClaim`, `supportSuccess`, `supportClosed`, `supportMoneyWan`）；
  - `rules`（对象，字段名精确如下）：
    `minPlayerLevel` (41)、`seasonWeekMode` (`'weekly_utc8_monday'`)、`topFourContestantCount` (16)、`maxRoundsPerGame` (15)、`scorePerSetItem` (1)、`scorePerExactPosItem` (2)、`extraBonusByExactPos` (`{ "4": 4, "3": 2, "2": 1 }`)、`scorelineFullPoint` (5)、`maxSingleBetPoint` (16)、`maxTotalSeasonPoint` (69)、`participantBonusMultiplier` (1)、`consolationBetPoints` (50)、`pointRankThreshold` (15)、`supportMinPlayerLevel` (1)、`clockOffsetEnvVar` (`'WAVE7_BET_CLOCK_OFFSET_MS'`)。

#### 5. 共享 Zod 契约 `packages/shared/src/schemas/wave7-craft-bet.schema.ts`（完整代码，保存后追加导出）

**完整代码**：

```ts
import { z } from 'zod';

export const CraftBetIdSchema = z.union([z.literal(1), z.literal(4), z.literal(5), z.literal(6), z.literal(8)]);
export type CraftBetId = z.infer<typeof CraftBetIdSchema>;

export const CraftBetWindowStatusSchema = z.enum(['NOT_OPEN', 'OPEN', 'CLOSED', 'REWARDED']);
export type CraftBetWindowStatus = z.infer<typeof CraftBetWindowStatusSchema>;

/** 提交格式统一为英文逗号分隔整数：排序题 4 个不重复正整数，比分题 2 个比分数字。 */
export const CraftBetChoiceInputSchema = z.object({
  betId: CraftBetIdSchema,
  betChoice: z.string().trim().min(1).max(64).regex(/^\d+(,\d+){1,3}$/, '押注答案格式不正确'),
});
export type CraftBetChoiceInput = z.infer<typeof CraftBetChoiceInputSchema>;

export const CraftBetCandidateViewSchema = z.object({
  choice: z.number().int(),
  label: z.string().min(1),
  subLabel: z.string().optional(),
});
export type CraftBetCandidateView = z.infer<typeof CraftBetCandidateViewSchema>;

export const CraftBetRoundViewSchema = z.object({
  betId: CraftBetIdSchema,
  roundIndex: z.number().int().min(0).max(4),
  title: z.string().min(1),
  questionText: z.string().min(1),
  orderTipText: z.string().optional(),
  extraTipText: z.string().optional(),
  scopeNote: z.string().min(1),
  windowStatus: CraftBetWindowStatusSchema,
  windowStartMs: z.number().int().min(0),
  windowEndMs: z.number().int().min(0),
  candidates: z.array(CraftBetCandidateViewSchema),
  myChoice: z.string().nullable(),
  isAuto: z.boolean(),
  /** 仅在该题窗口关闭（CLOSED/REWARDED）后才下发正确答案与我的得分；押注窗口 OPEN 时恒为 null，防抓包剧透！ */
  correctChoice: z.string().nullable(),
  myPoint: z.number().int().min(0).max(16).nullable(),
  submittedCount: z.number().int().min(0),
});
export type CraftBetRoundView = z.infer<typeof CraftBetRoundViewSchema>;

export const CraftBetTopRankEntrySchema = z.object({
  rank: z.number().int().min(1),
  memberId: z.string().min(1),
  name: z.string().min(1),
  totalPoint: z.number().int().min(0),
  isMe: z.boolean(),
});
export type CraftBetTopRankEntry = z.infer<typeof CraftBetTopRankEntrySchema>;

export const CraftBetMatchSummarySchema = z.object({
  matchIndex: z.number().int().min(0).max(15),
  stage: z.enum(['R16', 'Q8', 'SEMI', 'BRONZE', 'FINAL']),
  stageLabel: z.string().min(1),
  contestantAId: z.number().int(),
  contestantAName: z.string().min(1),
  contestantBId: z.number().int(),
  contestantBName: z.string().min(1),
  /** 该大场是否已对该玩家公开（窗口未关闭前可展示赛程对阵，也可展示已结束大场；本任务卡规定对应轮次窗口关闭后公开全部赛果战报） */
  revealed: z.boolean(),
  formationA: z.number().int().nullable(),
  formationB: z.number().int().nullable(),
  winnerContestantId: z.number().int().nullable(),
  scoreText: z.string().nullable(),
  reportCount: z.number().int().min(0),
});
export type CraftBetMatchSummary = z.infer<typeof CraftBetMatchSummarySchema>;

export const CraftBetRankBonusPreviewSchema = z.object({
  rank: z.number().int().min(1).max(15),
  betPointPreview: z.number().int().min(0),
  giftText: z.string().min(1),
});
export type CraftBetRankBonusPreview = z.infer<typeof CraftBetRankBonusPreviewSchema>;

export const CraftBetStateResponseSchema = z.object({
  seasonKey: z.string().min(10).max(10),
  unlocked: z.boolean(),
  requiredLevel: z.number().int(),
  currentLevel: z.number().int(),
  seasonStartMs: z.number().int(),
  finalSettleAtMs: z.number().int(),
  seasonSettled: z.boolean(),
  serverTimeMs: z.number().int(),
  betPointsBalance: z.number().int().min(0),
  totalPoint: z.number().int().min(0).nullable(),
  myRank: z.number().int().min(1).nullable(),
  manualSubmittedCount: z.number().int().min(0).max(5),
  participantCount: z.number().int().min(0),
  topRanks: z.array(CraftBetTopRankEntrySchema),
  rankBonusTable: z.array(CraftBetRankBonusPreviewSchema),
  mySeasonGift: z
    .object({
      eligible: z.boolean(),
      rank: z.number().int().min(1).nullable(),
      giftText: z.string(),
      betPointsGranted: z.number().int().min(0),
      claimed: z.boolean(),
      canClaim: z.boolean(),
    })
    .nullable(),
  rulesText: z.string().min(1),
  rounds: z.array(CraftBetRoundViewSchema).length(5),
  matches: z.array(CraftBetMatchSummarySchema).length(16),
});
export type CraftBetStateResponse = z.infer<typeof CraftBetStateResponseSchema>;

export const CraftBetSubmitResponseSchema = z.object({
  ok: z.literal(true),
  betId: CraftBetIdSchema,
  betChoice: z.string(),
  message: z.string(),
});
export type CraftBetSubmitResponse = z.infer<typeof CraftBetSubmitResponseSchema>;

export const CraftBetClaimSeasonGiftResponseSchema = z.object({
  ok: z.literal(true),
  claimed: z.boolean(),
  alreadyClaimed: z.boolean(),
  betPointsGranted: z.number().int().min(0),
  rewardLabels: z.array(z.string()),
  message: z.string(),
});
export type CraftBetClaimSeasonGiftResponse = z.infer<typeof CraftBetClaimSeasonGiftResponseSchema>;

/** 比赛战报回放接口返回：完整 BattleReport 数组（BO5 系列赛返回多局数组，BO1 返回单元素数组）。 */
export const CraftBetMatchReplayResponseSchema = z.object({
  matchIndex: z.number().int(),
  title: z.string(),
  reports: z.array(z.record(z.string(), z.unknown())),
});
export type CraftBetMatchReplayResponse = z.infer<typeof CraftBetMatchReplayResponseSchema>;
```

> **在 `packages/shared/src/index.ts` 中追加导出**：先打开该文件 Grep 看现有 schema 与 formula 导出行格式（形如 `export * from './schemas/xxx.schema.js';` 或 `'./schemas/xxx.js'`），按相同后缀格式追加 `./schemas/wave7-craft-bet.schema` 与 `./formulas/wave7-craft-bet` 两行，并确认不与现有导出重名。

#### 6. 共享纯公式模块 `packages/shared/src/formulas/wave7-craft-bet.ts`（完整可编译代码）

该模块**不依赖任何 Node/DB 模块**（纯函数，可在 `@js/shared` 直接单测）：负责自然周赛季 key 计算、5 轮排期窗口精确计算、CSV 解析与合法性校验、单题计分、自动代选生成、押注积分公式。浮点公式写死精度规则，保证 SQLite 与 PG 两边跑同一测试断言值完全一致。

**完整代码**（复制保存为 `packages/shared/src/formulas/wave7-craft-bet.ts`）：

```ts
export const ENABLED_CRAFT_BET_IDS = [1, 4, 5, 6, 8] as const;
export type EnabledCraftBetId = (typeof ENABLED_CRAFT_BET_IDS)[number];

export type CraftBetWindowState = 'NOT_OPEN' | 'OPEN' | 'CLOSED';

export interface CraftBetTimeRule {
  readonly betId: number;
  readonly startHour: number;
  readonly endHour: number;
}

export interface CraftBetWindowInfo {
  readonly betId: number;
  readonly seasonKey: string;
  readonly dayIndex: number;
  readonly windowStartMs: number;
  readonly windowEndMs: number;
}

export interface SingleBetScoreDetail {
  readonly point: number;
  readonly hitCount: number;
  readonly exactPos: number;
  readonly extraPoint: number;
}

const HOUR_MS = 3_600_000;
const DAY_MS = 86_400_000;
const UTC8_OFFSET_MS = 8 * HOUR_MS;

/** 计算某个 UTC+8 周（周一 00:00 起算）的 seasonKey（周一北京时间日期 YYYY-MM-DD）。 */
export function craftBetSeasonKey(nowMs: number): string {
  const safe = Number.isFinite(nowMs) ? Math.floor(nowMs) : 0;
  const pseudo = safe + UTC8_OFFSET_MS;
  const dayIndexUtc = Math.floor(pseudo / DAY_MS);
  const weekday = new Date(dayIndexUtc * DAY_MS).getUTCDay(); // 0=Sun..6=Sat
  const daysSinceMonday = weekday === 0 ? 6 : weekday - 1;
  const mondayDayIndex = dayIndexUtc - daysSinceMonday;
  return new Date(mondayDayIndex * DAY_MS).toISOString().slice(0, 10);
}

/** 把 seasonKey（周一日期 YYYY-MM-DD）换算成该周一 UTC+8 00:00 的真实 epoch 毫秒。 */
export function craftBetSeasonStartMs(seasonKey: string): number {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(seasonKey);
  if (!m) throw new Error(`非法赛季键 seasonKey: ${seasonKey}`);
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const d = Number(m[3]);
  const utcMs = Date.UTC(y, mo - 1, d, 0, 0, 0, 0);
  return utcMs - UTC8_OFFSET_MS;
}

export function isEnabledCraftBetId(betId: number): betId is EnabledCraftBetId {
  return (ENABLED_CRAFT_BET_IDS as readonly number[]).includes(betId);
}

/** 计算某轮押注窗口（第 1 轮周一 17:00~周二 17:00，其余第 k 天 21:00~次日 17:00，均由 timeRule 驱动）。 */
export function resolveCraftBetWindow(
  betId: number,
  seasonKey: string,
  timeRules: readonly CraftBetTimeRule[],
): CraftBetWindowInfo {
  if (!isEnabledCraftBetId(betId)) {
    throw new Error(`未启用的竞猜轮次 betId=${betId}`);
  }
  const rule = timeRules.find((r) => r.betId === betId);
  if (!rule) throw new Error(`缺少 betId=${betId} 的排期时间规则`);
  const dayIndex = (ENABLED_CRAFT_BET_IDS as readonly number[]).indexOf(betId);
  const seasonStart = craftBetSeasonStartMs(seasonKey);
  const start = seasonStart + dayIndex * DAY_MS + rule.startHour * HOUR_MS;
  // 严格次日 endHour（第 1 轮 17:00~次日 17:00，第 2..5 轮 21:00~次日 17:00 共 20 小时）
  const end = seasonStart + (dayIndex + 1) * DAY_MS + rule.endHour * HOUR_MS;
  return { betId, seasonKey, dayIndex, windowStartMs: start, windowEndMs: end };
}

/** 窗口状态：左闭右开 [windowStartMs, windowEndMs)，nowMs 正好等于 windowEndMs 即为 CLOSED。 */
export function getCraftBetWindowState(
  betId: number,
  seasonKey: string,
  nowMs: number,
  timeRules: readonly CraftBetTimeRule[],
): CraftBetWindowState {
  const w = resolveCraftBetWindow(betId, seasonKey, timeRules);
  if (nowMs < w.windowStartMs) return 'NOT_OPEN';
  if (nowMs >= w.windowEndMs) return 'CLOSED';
  return 'OPEN';
}

/** 解析英文逗号分隔整数数组（非法返回 null，不抛异常）。 */
export function parseCraftBetChoiceCsv(raw: string): number[] | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!/^\d+(,\d+)*$/.test(trimmed)) return null;
  const parts = trimmed.split(',').map((s) => Number(s));
  if (parts.some((n) => !Number.isSafeInteger(n) || n < 0)) return null;
  return parts;
}

export function serializeCraftBetChoice(values: readonly number[]): string {
  return values.map((v) => String(Math.floor(v))).join(',');
}

export interface CraftBetValidationPool {
  /** 第 1 题为合法 contestantId 列表，2/3/4 题为对应 choice 列表 */
  readonly validChoices: readonly number[];
  readonly scoreOptions?: readonly (readonly [number, number])[];
}

export interface CraftBetValidationResult {
  readonly ok: boolean;
  readonly normalizedChoice: string;
  readonly values: number[];
  readonly reason?: string;
}

/** 校验玩家提交：排序题必须恰好 4 个不重复且属于候选池；比分题必须恰好等于 6 个合法比分之一。 */
export function validateCraftBetSubmission(
  betId: number,
  rawChoice: string,
  pool: CraftBetValidationPool,
): CraftBetValidationResult {
  const values = parseCraftBetChoiceCsv(rawChoice);
  if (!values) {
    return { ok: false, normalizedChoice: '', values: [], reason: '答案格式不正确，请按规则选择选项' };
  }
  if (betId === 8) {
    if (values.length !== 2) {
      return { ok: false, normalizedChoice: '', values: [], reason: '请选择一组总决赛比分' };
    }
    const opts = pool.scoreOptions ?? [[3, 0], [3, 1], [3, 2], [2, 3], [1, 3], [0, 3]];
    const hit = opts.some((pair) => pair[0] === values[0] && pair[1] === values[1]);
    if (!hit) {
      return { ok: false, normalizedChoice: '', values: [], reason: '总决赛比分不在可选范围内' };
    }
    return { ok: true, normalizedChoice: serializeCraftBetChoice(values), values };
  }
  if (!isEnabledCraftBetId(betId) || betId === 8) {
    return { ok: false, normalizedChoice: '', values: [], reason: '该竞猜题目未开放' };
  }
  if (values.length !== 4) {
    return { ok: false, normalizedChoice: '', values, reason: '请选满 4 个答案并按名次排序（最多选取四个）' };
  }
  if (new Set(values).size !== 4) {
    return { ok: false, normalizedChoice: '', values, reason: '所选答案不能重复' };
  }
  const allowed = new Set(pool.validChoices);
  if (!values.every((v) => allowed.has(v))) {
    return { ok: false, normalizedChoice: '', values, reason: '所选答案包含不在候选列表中的选项' };
  }
  return { ok: true, normalizedChoice: serializeCraftBetChoice(values), values };
}

/** 单题计分：排序题 hitCount*1 + exactPos*2 + (exactPos===4?4:exactPos===3?2:exactPos===2?1:0)；比分题中 5 分否则 0。 */
export function scoreCraftBetAnswer(betId: number, playerCsv: string, correctCsv: string): SingleBetScoreDetail {
  const p = parseCraftBetChoiceCsv(playerCsv) ?? [];
  const c = parseCraftBetChoiceCsv(correctCsv) ?? [];
  if (betId === 8) {
    const hit = p.length === 2 && c.length === 2 && p[0] === c[0] && p[1] === c[1];
    return { point: hit ? 5 : 0, hitCount: hit ? 1 : 0, exactPos: hit ? 1 : 0, extraPoint: 0 };
  }
  if (p.length !== 4 || c.length !== 4) {
    return { point: 0, hitCount: 0, exactPos: 0, extraPoint: 0 };
  }
  let hitCount = 0;
  let exactPos = 0;
  for (let i = 0; i < 4; i += 1) {
    const pv = p[i]!;
    if (c.includes(pv)) hitCount += 1;
    if (c[i] === pv) exactPos += 1;
  }
  const extraPoint = exactPos === 4 ? 4 : exactPos === 3 ? 2 : exactPos === 2 ? 1 : 0;
  return { point: hitCount + exactPos * 2 + extraPoint, hitCount, exactPos, extraPoint };
}

/** 确定性字符串哈希（FNV-1a 32bit），用于自动代选种子。 */
export function hashCraftBetSeed(text: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i += 1) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h >>> 0;
}

export function mulberry32CraftBet(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** 逾期未押注自动代选（确定性：同 seasonKey+memberId+betId 永远生成同一答案）。 */
export function autoPickCraftBetChoice(
  seasonKey: string,
  memberId: string,
  betId: number,
  pool: CraftBetValidationPool,
): string {
  const seed = hashCraftBetSeed(`craft-bet-auto:${seasonKey}:${memberId}:${betId}`);
  const rand = mulberry32CraftBet(seed);
  if (betId === 8) {
    const opts = pool.scoreOptions ?? [[3, 0], [3, 1], [3, 2], [2, 3], [1, 3], [0, 3]];
    const picked = opts[Math.floor(rand() * opts.length) % opts.length]!;
    return serializeCraftBetChoice(picked);
  }
  const arr = [...pool.validChoices];
  for (let i = arr.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rand() * (i + 1));
    const tmp = arr[i]!;
    arr[i] = arr[j]!;
    arr[j] = tmp;
  }
  return serializeCraftBetChoice(arr.slice(0, 4));
}

/** 押注积分公式：rank 1..15 取 betPointParams 的 top 与 adjust 计算 base，并叠加参赛人数 countBonus。 */
export function computeBetPointsForRank(
  finalRank: number,
  betPointParams: readonly { readonly rank: number; readonly top: number; readonly adjust: number }[],
  participantCount: number,
  options: { readonly pointRankThreshold: number; readonly consolationBetPoints: number; readonly participantBonusMultiplier: number },
): number {
  if (finalRank >= 1 && finalRank <= options.pointRankThreshold) {
    const row = betPointParams.find((r) => r.rank === finalRank);
    if (!row) throw new Error(`押注积分参数缺少 rank=${finalRank}`);
    const base = Math.round(row.top * (1 + row.adjust));
    const countBonus = Math.floor(
      Math.max(0, Math.floor(participantCount)) * row.adjust * options.participantBonusMultiplier,
    );
    return Math.max(0, Math.floor(base + countBonus));
  }
  return Math.max(0, Math.floor(options.consolationBetPoints));
}

/** 通用 TopK 排序（次数降序、choice 升序稳定 tie-break，保证永远确定）。 */
export function topKChoicesByCount(countByChoice: Readonly<Record<number, number>>, k = 4): string[] {
  return Object.entries(countByChoice)
    .map(([key, count]) => ({ choice: Number(key), count: Number(count) || 0 }))
    .sort((a, b) => b.count - a.count || a.choice - b.choice)
    .slice(0, k)
    .map((x) => String(x.choice));
}
```

---

#### 7. 锦标赛模拟器 `apps/server/src/services/craft-bet-simulator.ts`（完整可编译代码）

**模拟器纪律**：
1. 所有武将单位通过已核实的 `buildConfiguredEnemyUnits(tables, entries, idPrefix, nameOverride)`（`services/arena.ts:115`）构造；灵兽通过现成的 `buildPlayerSpiritBeastSnapshot(parity, row)`（`services/spirits-config.ts:156`）构造，其中 `row` 只传其 `Pick` 声明的 6 个字段：`beastId: 1`（虬龙）、`tier: 10`、`level: 80`、`energyLevelsJson: '[10,10,10,10,10]'`（5 槽满灵格等级，灵格消耗总上限充裕，最大 cost=8 的技能也必在可施放列表中）、`equippedSkillsJson`（0 号位放本场指定的候选灵兽技能 `spirit_skills.id`，后 4 位放基础低耗技能 `[2, 3, 1, 1]` 兜底）、`skillUpgradesJson: '{}'`。
2. 引擎铁证（`packages/shared/src/battle/engine.ts:1471-1474`）：第 `round` 回合释放 `castable[(round - 1) % castable.length]`，因此第 1 回合（`round=1`）固定施放 `castable[0]`，即 `equippedSkillsJson[0]` 的那个候选技能！统计时直接从返回的真实战报 `report.rounds[0]?.spiritActions` 读取 `action.skillId`（`types.ts:408` 已证实该字段就是原版 `spirit_skills.id`，与 `choice` 完全一致），**绝不靠手工记录猜次数**。
3. `BattleInputSchema`（`types.ts:233-255`）支持的字段精确为 `{ mode: 'PVP', seed, firstMover, maxRounds, units, spiritBeasts }`（不传可选 `formations`/`battleField` 字段，保持引擎输入最简稳定；`winnerSide` 类型为 `'PLAYER' | 'ENEMY'`，引擎内部保证必有胜负方）。阵型编号 `formationA` / `formationB`（`1..8`）作为该大场双方采用的阵型记录入库并用于第 2 题统计。
4. 整个锦标赛（16 大场，总决赛最多 5 小局，合计约 22~24 局 4v4、单局限 15 回合）为**纯同步计算**，平均耗时 < 200ms，在事务内执行一次并落库持久化，之后全周所有玩家只读结果，不重算、不漂移。

**完整代码**（复制保存为 `apps/server/src/services/craft-bet-simulator.ts`）：

```ts
import {
  simulateBattle,
  hashCraftBetSeed,
  mulberry32CraftBet,
  serializeCraftBetChoice,
  topKChoicesByCount,
  type BattleReport,
  type BattleUnitSnapshot,
  type SpiritsParityData,
} from '@js/shared';
import type { LoadedTables } from '../config/table-loader.js';
import { buildConfiguredEnemyUnits } from './arena.js';
import { buildPlayerSpiritBeastSnapshot } from './spirits-config.js';

export interface Bet4CandidateInput {
  readonly choice: number;
  readonly name: string;
}
export interface Bet5CandidateInput {
  readonly choice: number;
  readonly name: string;
  readonly heroTemplateId: string;
}
export interface Bet6CandidateInput {
  readonly choice: number;
  readonly name: string;
}

export interface CraftBetSeedForSim {
  readonly bet4: readonly Bet4CandidateInput[];
  readonly bet5: readonly Bet5CandidateInput[];
  readonly bet6: readonly Bet6CandidateInput[];
  readonly maxRoundsPerGame: number;
}

export interface TournamentContestant {
  readonly contestantId: number;
  readonly displayName: string;
  readonly isRealPlayer: boolean;
  readonly playerId: string | null;
  readonly baseHeroTemplateId: string;
  readonly level: number;
}

export type CraftBetMatchStage = 'R16' | 'Q8' | 'SEMI' | 'BRONZE' | 'FINAL';

export interface TournamentMatchRecord {
  readonly matchIndex: number;
  readonly stage: CraftBetMatchStage;
  readonly contestantAId: number;
  readonly contestantBId: number;
  readonly formationA: number;
  readonly formationB: number;
  readonly winnerContestantId: number;
  readonly winA: number;
  readonly winB: number;
  readonly reports: BattleReport[];
  readonly usedBet5ChoicesA: readonly number[];
  readonly usedBet5ChoicesB: readonly number[];
}

export interface CraftBetSimulationResult {
  readonly seasonKey: string;
  readonly contestants: TournamentContestant[];
  /** 冠军、亚军、季军、殿军（第 4 名）对应的 contestantId 顺序数组 */
  readonly topFourContestantIds: number[];
  readonly finalScorePair: [number, number];
  readonly matches: TournamentMatchRecord[];
  readonly answers: Record<string, string>;
  readonly stats: {
    readonly formationCounts: Record<number, number>;
    readonly heroCounts: Record<number, number>;
    readonly spiritFirstRoundCounts: Record<number, number>;
  };
}

/** 16 强标准蛇形种子签表（按 contestantId 顺序填充对阵槽位，1..16） */
const SNAKE_SEED_ORDER: readonly number[] = [1, 16, 8, 9, 5, 12, 4, 13, 3, 14, 6, 11, 7, 10, 2, 15];

/** 已核验存在于 heroes.json 的补位武将池（仅用于报名不足 16 人时的 NPC 选手代表武将） */
const FALLBACK_HERO_POOL: ReadonlyArray<{ readonly templateId: string; readonly name: string }> = [
  { templateId: 'hero_gen_67', name: '关羽' },
  { templateId: 'hero_gen_69', name: '赵云' },
  { templateId: 'hero_gen_101', name: '诸葛亮' },
  { templateId: 'hero_gen_102', name: '曹操' },
  { templateId: 'hero_gen_115', name: '刘备' },
  { templateId: 'hero_gen_68', name: '张飞' },
  { templateId: 'hero_gen_77', name: '周瑜' },
  { templateId: 'hero_gen_86', name: '吕布' },
  { templateId: 'hero_gen_99', name: '貂蝉' },
  { templateId: 'hero_gen_91', name: '华佗' },
  { templateId: 'hero_gen_98', name: '司马懿' },
];

function buildSimSpiritBeast(parity: SpiritsParityData, firstSkillChoice: number) {
  const equipped = [firstSkillChoice, 2, 3, 1, 1];
  const snapshot = buildPlayerSpiritBeastSnapshot(parity, {
    beastId: 1,
    tier: 10,
    level: 80,
    energyLevelsJson: '[10,10,10,10,10]',
    equippedSkillsJson: JSON.stringify(equipped),
    skillUpgradesJson: '{}',
  });
  if (!snapshot) {
    throw new Error(`模拟赛灵兽快照构造失败，技能池缺少基础技能（firstSkillChoice=${firstSkillChoice}）`);
  }
  // 替换 id 防止双方使用同 beastId 时出现相同灵兽标识（SpiritActionFrame.spiritId 带 side 前缀由引擎处理，此处保持唯一可读）
  return { ...snapshot, id: `${snapshot.id}:${firstSkillChoice}` };
}

/** 计算一个大场双方选定的候选灵兽 0 号槽技能（确定性函数，BO5 各小局按 subGame 轮换） */
export function resolveMatchSpiritSkillPair(
  bet6: readonly Bet6CandidateInput[],
  matchIndex: number,
  subGame: number,
  seasonSeed: number,
): [number, number] {
  if (bet6.length === 0) throw new Error('bet6 灵兽技能候选池不能为空');
  const base = (seasonSeed % bet6.length) + matchIndex * 3 + subGame * 2;
  const a = bet6[((base % bet6.length) + bet6.length) % bet6.length]!.choice;
  const b = bet6[(((base + Math.floor(bet6.length / 2)) % bet6.length) + bet6.length) % bet6.length]!.choice;
  return [a, b];
}

/** 计算某名参赛者某大场的候选武将槽（slot 1..3）分配 */
function resolveSlotHeroes(
  contestant: TournamentContestant,
  bet5: readonly Bet5CandidateInput[],
  stageSlot: number,
  formationChoice: number,
): Array<{ slot: number; templateId: string; displayName: string; bet5Choice: number | null }> {
  const result: Array<{ slot: number; templateId: string; displayName: string; bet5Choice: number | null }> = [
    {
      slot: 0,
      templateId: contestant.baseHeroTemplateId,
      displayName: contestant.displayName,
      bet5Choice: null,
    },
  ];
  for (let slot = 1; slot <= 3; slot += 1) {
    const idx = (contestant.contestantId * 3 + stageSlot * 2 + (slot - 1) * 5 + formationChoice) % bet5.length;
    const picked = bet5[idx]!;
    result.push({
      slot,
      templateId: picked.heroTemplateId,
      displayName: picked.name,
      bet5Choice: picked.choice,
    });
  }
  return result;
}

function buildContestantUnits(
  tables: LoadedTables,
  contestant: TournamentContestant,
  side: 'PLAYER' | 'ENEMY',
  idScope: string,
  slotEntries: ReadonlyArray<{ slot: number; templateId: string; displayName: string }>,
): BattleUnitSnapshot[] {
  const level = Math.max(30, Math.min(120, Math.floor(contestant.level) || 60));
  const snapshots = buildConfiguredEnemyUnits(
    tables,
    slotEntries.map((s) => ({
      templateId: s.templateId,
      level,
      star: 4,
      slot: s.slot,
    })),
    `cb_${idScope}_${contestant.contestantId}_${side}`,
    (_heroName, idx) => slotEntries[idx]?.displayName ?? _heroName,
  );
  // 选手实力微差（contestantId 尾数 0/1 略强、3/4 略弱，幅度 ±6%，保留战术翻盘空间）
  const powerMult = 1 + ((contestant.contestantId % 5) - 2) * 0.03;
  return snapshots.map((u) => {
    const maxHp = Math.max(1, Math.round(u.maxHp * powerMult));
    return {
      ...u,
      side,
      maxHp,
      initialHp: maxHp,
      atk: Math.max(1, Math.round(u.atk * powerMult)),
    };
  });
}

export function simulateCraftBetTournament(
  tables: LoadedTables,
  parity: SpiritsParityData,
  seasonKey: string,
  realPlayers: ReadonlyArray<{ playerId: string; name: string; level: number }>,
  cfg: CraftBetSeedForSim,
): CraftBetSimulationResult {
  if (cfg.bet4.length === 0 || cfg.bet5.length === 0 || cfg.bet6.length === 0) {
    throw new Error('竞猜候选池配置不完整（bet4/bet5/bet6 均须非空）');
  }
  // 1. 组装并洗牌 16 名参赛选手（真实报名玩家优先，不足由武将 NPC 补满）
  const rawContestants: Array<Omit<TournamentContestant, 'contestantId'>> = [];
  for (const rp of realPlayers.slice(0, 16)) {
    rawContestants.push({
      displayName: rp.name || `主公${rp.playerId.slice(0, 4)}`,
      isRealPlayer: true,
      playerId: rp.playerId,
      baseHeroTemplateId: 'hero_gen_67',
      level: Math.max(41, rp.level || 60),
    });
  }
  let fallbackCursor = 0;
  while (rawContestants.length < 16) {
    const fb = FALLBACK_HERO_POOL[fallbackCursor % FALLBACK_HERO_POOL.length]!;
    rawContestants.push({
      displayName: fb.name,
      isRealPlayer: false,
      playerId: null,
      baseHeroTemplateId: fb.templateId,
      level: 65,
    });
    fallbackCursor += 1;
  }
  // 避免 NPC 与真实玩家名字撞车：NPC 若与已占名重复则加「统领」后缀
  const usedNames = new Set<string>();
  const rand = mulberry32CraftBet(hashCraftBetSeed(`craft-bet-contestants:${seasonKey}`));
  for (let i = rawContestants.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rand() * (i + 1));
    const tmp = rawContestants[i]!;
    rawContestants[i] = rawContestants[j]!;
    rawContestants[j] = tmp;
  }
  const contestants: TournamentContestant[] = rawContestants.map((c, idx) => {
    let name = c.displayName.trim() || `选手${idx + 1}`;
    while (usedNames.has(name)) name = `${name}·将`;
    usedNames.add(name);
    return { ...c, displayName: name, contestantId: idx + 1 };
  });
  const byContestantId = new Map<number, TournamentContestant>(contestants.map((c) => [c.contestantId, c]));
  const seasonSeed = hashCraftBetSeed(`craft-bet-season-seed:${seasonKey}`);

  const matches: TournamentMatchRecord[] = [];

  const runSubGame = (
    matchIndex: number,
    A: TournamentContestant,
    B: TournamentContestant,
    formationA: number,
    formationB: number,
    subGame: number,
  ): { report: BattleReport; winnerIsA: boolean } => {
    // 奇偶小局交换 A/B 所在 side，模拟主客场与先后手轮换
    const aOnPlayer = subGame % 2 === 0;
    const playerContestant = aOnPlayer ? A : B;
    const enemyContestant = aOnPlayer ? B : A;
    const playerFormation = aOnPlayer ? formationA : formationB;
    const enemyFormation = aOnPlayer ? formationB : formationA;

    const playerSlots = resolveSlotHeroes(playerContestant, cfg.bet5, matchIndex, playerFormation);
    const enemySlots = resolveSlotHeroes(enemyContestant, cfg.bet5, matchIndex, enemyFormation);
    const playerUnits = buildContestantUnits(
      tables,
      playerContestant,
      'PLAYER',
      `m${matchIndex}g${subGame}`,
      playerSlots,
    );
    const enemyUnits = buildContestantUnits(
      tables,
      enemyContestant,
      'ENEMY',
      `m${matchIndex}g${subGame}`,
      enemySlots,
    );
    const [skillA, skillB] = resolveMatchSpiritSkillPair(cfg.bet6, matchIndex, subGame, seasonSeed);
    const playerSkillChoice = aOnPlayer ? skillA : skillB;
    const enemySkillChoice = aOnPlayer ? skillB : skillA;
    const beastP = buildSimSpiritBeast(parity, playerSkillChoice);
    const beastE = buildSimSpiritBeast(parity, enemySkillChoice);
    const seed = hashCraftBetSeed(`craft-bet-battle:${seasonKey}:${matchIndex}:${subGame}`);

    const report = simulateBattle({
      mode: 'PVP',
      seed,
      firstMover: subGame % 2 === 0 ? 'PLAYER' : 'ENEMY',
      maxRounds: cfg.maxRoundsPerGame,
      units: [...playerUnits, ...enemyUnits],
      spiritBeasts: { PLAYER: beastP, ENEMY: beastE },
    });
    const winnerIsPlayer = report.summary.winnerSide === 'PLAYER';
    const winnerIsA = aOnPlayer ? winnerIsPlayer : !winnerIsPlayer;
    return { report, winnerIsA };
  };

  const runBo1Match = (
    matchIndex: number,
    stage: Exclude<CraftBetMatchStage, 'FINAL'>,
    A: TournamentContestant,
    B: TournamentContestant,
  ): TournamentMatchRecord => {
    const formationA = ((matchIndex * 5 + (seasonSeed % 8)) % 8) + 1;
    const formationB = ((matchIndex * 5 + (seasonSeed % 8) + 3) % 8) + 1;
    const { report, winnerIsA } = runSubGame(matchIndex, A, B, formationA, formationB, 0);
    const winnerContestant = winnerIsA ? A : B;
    const toChoices = (c: TournamentContestant): number[] => {
      const slots = resolveSlotHeroes(c, cfg.bet5, matchIndex, c.contestantId === A.contestantId ? formationA : formationB);
      return [...new Set(slots.map((s) => s.bet5Choice).filter((x): x is number => x !== null))];
    };
    const usedA = toChoices(A);
    const usedB = toChoices(B);
    const rec: TournamentMatchRecord = {
      matchIndex,
      stage,
      contestantAId: A.contestantId,
      contestantBId: B.contestantId,
      formationA,
      formationB,
      winnerContestantId: winnerContestant.contestantId,
      winA: winnerIsA ? 1 : 0,
      winB: winnerIsA ? 0 : 1,
      reports: [report],
      usedBet5ChoicesA: usedA,
      usedBet5ChoicesB: usedB,
    };
    matches.push(rec);
    return rec;
  };

  // 2. 16 强赛 matchIndex 0..7（初始 16 人按 SNAKE_SEED_ORDER 排签）
  const initialBracket = SNAKE_SEED_ORDER.map((id) => byContestantId.get(id)!);
  const q8Contestants: TournamentContestant[] = [];
  for (let k = 0; k < 8; k += 1) {
    const A = initialBracket[2 * k]!;
    const B = initialBracket[2 * k + 1]!;
    const rec = runBo1Match(k, 'R16', A, B);
    q8Contestants.push(byContestantId.get(rec.winnerContestantId)!);
  }

  // 3. 8 强赛 matchIndex 8..11
  const semiContestants: TournamentContestant[] = [];
  for (let k = 0; k < 4; k += 1) {
    const A = q8Contestants[2 * k]!;
    const B = q8Contestants[2 * k + 1]!;
    const rec = runBo1Match(8 + k, 'Q8', A, B);
    semiContestants.push(byContestantId.get(rec.winnerContestantId)!);
  }

  // 4. 半决赛 matchIndex 12..13
  const finalists: TournamentContestant[] = [];
  const bronzeContestants: TournamentContestant[] = [];
  for (let k = 0; k < 2; k += 1) {
    const A = semiContestants[2 * k]!;
    const B = semiContestants[2 * k + 1]!;
    const rec = runBo1Match(12 + k, 'SEMI', A, B);
    if (rec.winnerContestantId === A.contestantId) {
      finalists.push(A);
      bronzeContestants.push(B);
    } else {
      finalists.push(B);
      bronzeContestants.push(A);
    }
  }

  // 5. 季军赛 matchIndex 14（胜者为季军，败者为殿军第 4 名）
  const bronzeRec = runBo1Match(14, 'BRONZE', bronzeContestants[0]!, bronzeContestants[1]!);
  const thirdPlace = byContestantId.get(bronzeRec.winnerContestantId)!;
  const fourthPlace = byContestantId.get(
    bronzeRec.winnerContestantId === bronzeContestants[0]!.contestantId
      ? bronzeContestants[1]!.contestantId
      : bronzeContestants[0]!.contestantId,
  )!;

  // 6. 总决赛 BO5 系列赛 matchIndex 15（双方 A/B 主客场轮换，先到 3 胜立即结束）
  const finalA = finalists[0]!;
  const finalB = finalists[1]!;
  const fFormationA = ((15 * 5 + (seasonSeed % 8)) % 8) + 1;
  const fFormationB = ((15 * 5 + (seasonSeed % 8) + 3) % 8) + 1;
  const finalReports: BattleReport[] = [];
  let winA = 0;
  let winB = 0;
  for (let subGame = 0; subGame < 5; subGame += 1) {
    if (winA >= 3 || winB >= 3) break;
    const { report, winnerIsA } = runSubGame(15, finalA, finalB, fFormationA, fFormationB, subGame);
    finalReports.push(report);
    if (winnerIsA) winA += 1;
    else winB += 1;
  }
  if (winA !== 3 && winB !== 3) {
    throw new Error(`总决赛 BO5 比分异常：winA=${winA}, winB=${winB}（双方均未达 3 胜）`);
  }
  const finalWinnerId = winA === 3 ? finalA.contestantId : finalB.contestantId;
  const finalLoserId = winA === 3 ? finalB.contestantId : finalA.contestantId;
  const toChoicesFinal = (c: TournamentContestant, form: number): number[] => {
    const slots = resolveSlotHeroes(c, cfg.bet5, 15, form);
    return [...new Set(slots.map((s) => s.bet5Choice).filter((x): x is number => x !== null))];
  };
  matches.push({
    matchIndex: 15,
    stage: 'FINAL',
    contestantAId: finalA.contestantId,
    contestantBId: finalB.contestantId,
    formationA: fFormationA,
    formationB: fFormationB,
    winnerContestantId: finalWinnerId,
    winA,
    winB,
    reports: finalReports,
    usedBet5ChoicesA: toChoicesFinal(finalA, fFormationA),
    usedBet5ChoicesB: toChoicesFinal(finalB, fFormationB),
  });

  const topFourContestantIds = [finalWinnerId, finalLoserId, thirdPlace.contestantId, fourthPlace.contestantId];

  // 7. 三项统计：阵型计全部 16 大场双方各 1 次；武将计 Q8 起 8 大场双方各计 1 次；灵兽计 SEMI/BRONZE/FINAL 全部小局第 1 回合帧
  const formationCounts: Record<number, number> = {};
  for (const c of cfg.bet4) formationCounts[c.choice] = 0;
  for (const m of matches) {
    formationCounts[m.formationA] = (formationCounts[m.formationA] ?? 0) + 1;
    formationCounts[m.formationB] = (formationCounts[m.formationB] ?? 0) + 1;
  }

  const heroCounts: Record<number, number> = {};
  for (const c of cfg.bet5) heroCounts[c.choice] = 0;
  const spiritFirstRoundCounts: Record<number, number> = {};
  for (const c of cfg.bet6) spiritFirstRoundCounts[c.choice] = 0;

  for (const m of matches) {
    if (m.stage !== 'R16') {
      for (const ch of m.usedBet5ChoicesA) {
        if (ch in heroCounts) heroCounts[ch] = (heroCounts[ch] ?? 0) + 1;
      }
      for (const ch of m.usedBet5ChoicesB) {
        if (ch in heroCounts) heroCounts[ch] = (heroCounts[ch] ?? 0) + 1;
      }
    }
    if (m.stage === 'SEMI' || m.stage === 'BRONZE' || m.stage === 'FINAL') {
      for (const report of m.reports) {
        const actions = report.rounds[0]?.spiritActions ?? [];
        for (const act of actions) {
          if (act.skillId in spiritFirstRoundCounts) {
            spiritFirstRoundCounts[act.skillId] = (spiritFirstRoundCounts[act.skillId] ?? 0) + 1;
          }
        }
      }
    }
  }

  const answers: Record<string, string> = {
    '1': serializeCraftBetChoice(topFourContestantIds),
    '4': topKChoicesByCount(formationCounts, 4).join(','),
    '5': topKChoicesByCount(heroCounts, 4).join(','),
    '6': topKChoicesByCount(spiritFirstRoundCounts, 4).join(','),
    '8': serializeCraftBetChoice([winA, winB]),
  };

  return {
    seasonKey,
    contestants,
    topFourContestantIds,
    finalScorePair: [winA, winB],
    matches,
    answers,
    stats: { formationCounts, heroCounts, spiritFirstRoundCounts },
  };
}
```

> **类型说明（无需执行 agent 修改，供审阅理解）**：
> - `buildConfiguredEnemyUnits` 返回类型为 `BattleUnitSnapshot[]`（`@js/shared` 导出该类型），`side` 在 `BattleSide` 联合中允许 `'PLAYER'`，`...u` 展开后覆写 `side, maxHp, initialHp, atk` 类型完全兼容；
> - `simulateBattle` 参数中 `mode: 'PVP'`、`spiritBeasts: { PLAYER, ENEMY }` 的 shape 与 `battle-context.ts` / `routes/campaign.ts:191` 一致（注意 `PlayerBattleContext.spiritBeast` 传给 `spiritBeasts` 时键名是 `PLAYER` / `ENEMY` 复数容器键，本代码已严格使用 `spiritBeasts: { PLAYER: beastP, ENEMY: beastE }`）；
> - `simulateCraftBetTournament` 是**纯同步函数**，输入同一 `seasonKey`、同一 `realPlayers` 顺序与同一 `parity` 配置，两次调用产出的 `topFourContestantIds`、`finalScorePair`、全部 `reports` JSON **字节级完全一致**（单测会断言 `JSON.stringify(sim1) === JSON.stringify(sim2)`）。


#### 8. 数据库表与 Schema 文件（`apps/server/src/db/wave7-craft-bet.schema.ts`）

**本卡共 5 张新表（无冗余轮次状态表，窗口状态与答案由 `seasons` 行 + 纯函数实时精确推导；全部 `backup: false` 不纳入存档备份，并加入 `BACKUP_TABLE_EXCLUSIONS`）**：

| # | 表名 | 主键 | 用途与关键列 | 备份策略（写入 `BACKUP_TABLE_EXCLUSIONS` 中文理由） |
| --- | --- | --- | --- | --- |
| 1 | `wave7_craft_bet_seasons` | `(season_key)` | 赛季元数据与锦标赛快照：`tournament_json` 存 `{ contestants, topFourContestantIds, finalScorePair, answers, stats }`；`settled`（0/1 是否已完成全服统一结算）、`settled_at`、`created_at` | 排除：「武道会竞猜公共赛季与赛果快照，全服共享不可按个人回档」 |
| 2 | `wave7_craft_bet_entries` | `(season_key, bet_id, member_id)` | 玩家各轮押注记录：`bet_choice`（CSV 字符串）、`is_auto`（0 手动 / 1 逾期系统代选）、`point`（结算回写单题得分）、`submitted_at`、`updated_at` | 排除：「竞猜押注记录与公共赛果绑定，回档篡改可刷排名奖励」 |
| 3 | `wave7_craft_bet_matches` | `(season_key, match_index)` | 16 个淘汰大场详情与战报：`stage`、`formation_a/b`、`winner_contestant_id`、`win_a/b`、`reports_json`（完整 `BattleReport[]` JSON，供 3D 回放验证赛果） | 排除：「公共锦标赛对阵与战报录像，不按个人回档」 |
| 4 | `wave7_craft_bet_season_settlements` | `(season_key, member_id)` | 赛季总榜发奖与实物礼包核销账本：`final_rank`、`total_point`、`bet_points_granted`（结算时已发押注积分）、`gift_triples_json`（符石+金钻三元组快照）、`gift_labels_json`（领取后中文奖励明细）、`gift_claimed`（0/1 礼包是否已领）、`claimed_at` | 排除：「竞猜赛季奖励与积分发放凭证，回档可导致重复领奖」 |
| 5 | `wave7_craft_support_reward_claims` | `(support_id)`（关联 `p9_wp13_craft_supports.id`） | 助威获胜奖励判定与核销：`member_id`、`target_player_id`、`turn`、`battle_status`、`won`（支持选手是否获胜 0/1）、`claimed`（赢时初始 0 待领、输时 1 不可领）、`money_bonus`/`diamond_bonus` 奖励快照、`report_json` 验证赛战报 | 排除：「争霸助威获胜奖励核销凭证，防止重复领取铜钱金钻」 |

> 这 5 张表全部没有 `playerId` 属性命名（玩家列统一叫 `memberId`），加上全部写入 `BACKUP_TABLE_EXCLUSIONS` 双保险，`backup-coverage.test.ts` 必然全绿。
> **跨 dialect 纪律**：本文件 Drizzle 查询一律用 `getWave7CraftBetTables().xxx`（运行时按 `getActiveSchemaDialect()` 取 sqlite 或 pg 表对象）配合 `tx.select/insert/update`；读取 WP13 原生的 `p9_wp13_craft_signups` / `p9_wp13_craft_supports` 两张表时用本文件底部提供的 `queryCraftBetRaw(exec, sqlWithQuestionMarks, params)`（内部用 drizzle `sql` 参数绑定，自动消除 SQLite `?` 与 PG `$1` 差异）。

**完整 Schema 与 DDL 代码**（Python 由同一份列元数据生成，Drizzle 字段与 DDL 列 100% 一一对应，复制保存为 `apps/server/src/db/wave7-craft-bet.schema.ts`）：

```ts
import { sql } from 'drizzle-orm';
import {
  integer as sqliteInteger,
  sqliteTable,
  text as sqliteText,
  index as sqliteIndex,
  primaryKey as sqlitePrimaryKey,
} from 'drizzle-orm/sqlite-core';
import {
  bigint as pgBigint,
  pgTable,
  text as pgText,
  index as pgIndex,
  primaryKey as pgPrimaryKey,
} from 'drizzle-orm/pg-core';
import type { SQL } from 'drizzle-orm';
import { getActiveSchemaDialect } from './schema.js';
import { ensureWave7ModuleSchema, type Wave7DdlDialectTypes } from './wave7-ddl.js';
import type { DatabaseHandle, DbExecutor } from './client.js';

const pgInt = (name: string) => pgBigint(name, { mode: 'number' });

const Wave7CraftBetSeasonsSqlite = sqliteTable('wave7_craft_bet_seasons', {
    seasonKey: sqliteText('season_key').primaryKey().notNull(),
    tournamentJson: sqliteText('tournament_json').default('{}').notNull(),
    settled: sqliteInteger('settled').default(0).notNull(),
    settledAt: sqliteInteger('settled_at').default(0).notNull(),
    createdAt: sqliteInteger('created_at').notNull(),
  }, (t) => [
  ],
);

const Wave7CraftBetSeasonsPg = pgTable('wave7_craft_bet_seasons', {
    seasonKey: pgText('season_key').primaryKey().notNull(),
    tournamentJson: pgText('tournament_json').default('{}').notNull(),
    settled: pgInt('settled').default(0).notNull(),
    settledAt: pgInt('settled_at').default(0).notNull(),
    createdAt: pgInt('created_at').notNull(),
  }, (t) => [
  ],
);

const Wave7CraftBetEntriesSqlite = sqliteTable('wave7_craft_bet_entries', {
    seasonKey: sqliteText('season_key').notNull(),
    betId: sqliteInteger('bet_id').notNull(),
    memberId: sqliteText('member_id').notNull(),
    betChoice: sqliteText('bet_choice').default('').notNull(),
    isAuto: sqliteInteger('is_auto').default(0).notNull(),
    point: sqliteInteger('point').default(0).notNull(),
    submittedAt: sqliteInteger('submitted_at').default(0).notNull(),
    updatedAt: sqliteInteger('updated_at').default(0).notNull(),
  }, (t) => [
    sqlitePrimaryKey({ columns: [t.seasonKey, t.betId, t.memberId] }),
    sqliteIndex('idx_wave7_cb_entries_member').on(t.seasonKey, t.memberId),
  ],
);

const Wave7CraftBetEntriesPg = pgTable('wave7_craft_bet_entries', {
    seasonKey: pgText('season_key').notNull(),
    betId: pgInt('bet_id').notNull(),
    memberId: pgText('member_id').notNull(),
    betChoice: pgText('bet_choice').default('').notNull(),
    isAuto: pgInt('is_auto').default(0).notNull(),
    point: pgInt('point').default(0).notNull(),
    submittedAt: pgInt('submitted_at').default(0).notNull(),
    updatedAt: pgInt('updated_at').default(0).notNull(),
  }, (t) => [
    pgPrimaryKey({ columns: [t.seasonKey, t.betId, t.memberId] }),
    pgIndex('idx_wave7_cb_entries_member').on(t.seasonKey, t.memberId),
  ],
);

const Wave7CraftBetMatchesSqlite = sqliteTable('wave7_craft_bet_matches', {
    seasonKey: sqliteText('season_key').notNull(),
    matchIndex: sqliteInteger('match_index').notNull(),
    stage: sqliteText('stage').notNull(),
    contestantAId: sqliteInteger('contestant_a_id').default(0).notNull(),
    contestantBId: sqliteInteger('contestant_b_id').default(0).notNull(),
    formationA: sqliteInteger('formation_a').default(0).notNull(),
    formationB: sqliteInteger('formation_b').default(0).notNull(),
    winnerContestantId: sqliteInteger('winner_contestant_id').default(0).notNull(),
    winA: sqliteInteger('win_a').default(0).notNull(),
    winB: sqliteInteger('win_b').default(0).notNull(),
    reportsJson: sqliteText('reports_json').default('[]').notNull(),
    createdAt: sqliteInteger('created_at').default(0).notNull(),
  }, (t) => [
    sqlitePrimaryKey({ columns: [t.seasonKey, t.matchIndex] }),
  ],
);

const Wave7CraftBetMatchesPg = pgTable('wave7_craft_bet_matches', {
    seasonKey: pgText('season_key').notNull(),
    matchIndex: pgInt('match_index').notNull(),
    stage: pgText('stage').notNull(),
    contestantAId: pgInt('contestant_a_id').default(0).notNull(),
    contestantBId: pgInt('contestant_b_id').default(0).notNull(),
    formationA: pgInt('formation_a').default(0).notNull(),
    formationB: pgInt('formation_b').default(0).notNull(),
    winnerContestantId: pgInt('winner_contestant_id').default(0).notNull(),
    winA: pgInt('win_a').default(0).notNull(),
    winB: pgInt('win_b').default(0).notNull(),
    reportsJson: pgText('reports_json').default('[]').notNull(),
    createdAt: pgInt('created_at').default(0).notNull(),
  }, (t) => [
    pgPrimaryKey({ columns: [t.seasonKey, t.matchIndex] }),
  ],
);

const Wave7CraftBetSeasonSettlementsSqlite = sqliteTable('wave7_craft_bet_season_settlements', {
    seasonKey: sqliteText('season_key').notNull(),
    memberId: sqliteText('member_id').notNull(),
    finalRank: sqliteInteger('final_rank').default(0).notNull(),
    totalPoint: sqliteInteger('total_point').default(0).notNull(),
    betPointsGranted: sqliteInteger('bet_points_granted').default(0).notNull(),
    giftTriplesJson: sqliteText('gift_triples_json').default('[]').notNull(),
    giftLabelsJson: sqliteText('gift_labels_json').default('[]').notNull(),
    giftClaimed: sqliteInteger('gift_claimed').default(0).notNull(),
    settledAt: sqliteInteger('settled_at').default(0).notNull(),
    claimedAt: sqliteInteger('claimed_at').default(0).notNull(),
  }, (t) => [
    sqlitePrimaryKey({ columns: [t.seasonKey, t.memberId] }),
    sqliteIndex('idx_wave7_cb_settle_member').on(t.memberId),
  ],
);

const Wave7CraftBetSeasonSettlementsPg = pgTable('wave7_craft_bet_season_settlements', {
    seasonKey: pgText('season_key').notNull(),
    memberId: pgText('member_id').notNull(),
    finalRank: pgInt('final_rank').default(0).notNull(),
    totalPoint: pgInt('total_point').default(0).notNull(),
    betPointsGranted: pgInt('bet_points_granted').default(0).notNull(),
    giftTriplesJson: pgText('gift_triples_json').default('[]').notNull(),
    giftLabelsJson: pgText('gift_labels_json').default('[]').notNull(),
    giftClaimed: pgInt('gift_claimed').default(0).notNull(),
    settledAt: pgInt('settled_at').default(0).notNull(),
    claimedAt: pgInt('claimed_at').default(0).notNull(),
  }, (t) => [
    pgPrimaryKey({ columns: [t.seasonKey, t.memberId] }),
    pgIndex('idx_wave7_cb_settle_member').on(t.memberId),
  ],
);

const Wave7CraftSupportRewardClaimsSqlite = sqliteTable('wave7_craft_support_reward_claims', {
    supportId: sqliteText('support_id').primaryKey().notNull(),
    memberId: sqliteText('member_id').notNull(),
    targetPlayerId: sqliteText('target_player_id').default('').notNull(),
    turn: sqliteInteger('turn').default(0).notNull(),
    battleStatus: sqliteInteger('battle_status').default(6).notNull(),
    won: sqliteInteger('won').default(0).notNull(),
    claimed: sqliteInteger('claimed').default(1).notNull(),
    moneyBonus: sqliteInteger('money_bonus').default(0).notNull(),
    diamondBonus: sqliteInteger('diamond_bonus').default(0).notNull(),
    reportJson: sqliteText('report_json').default('{}').notNull(),
    settledAt: sqliteInteger('settled_at').default(0).notNull(),
  }, (t) => [
    sqliteIndex('idx_wave7_cs_claim_member').on(t.memberId),
  ],
);

const Wave7CraftSupportRewardClaimsPg = pgTable('wave7_craft_support_reward_claims', {
    supportId: pgText('support_id').primaryKey().notNull(),
    memberId: pgText('member_id').notNull(),
    targetPlayerId: pgText('target_player_id').default('').notNull(),
    turn: pgInt('turn').default(0).notNull(),
    battleStatus: pgInt('battle_status').default(6).notNull(),
    won: pgInt('won').default(0).notNull(),
    claimed: pgInt('claimed').default(1).notNull(),
    moneyBonus: pgInt('money_bonus').default(0).notNull(),
    diamondBonus: pgInt('diamond_bonus').default(0).notNull(),
    reportJson: pgText('report_json').default('{}').notNull(),
    settledAt: pgInt('settled_at').default(0).notNull(),
  }, (t) => [
    pgIndex('idx_wave7_cs_claim_member').on(t.memberId),
  ],
);

export function getWave7CraftBetTables(
  dialect: ReturnType<typeof getActiveSchemaDialect> = getActiveSchemaDialect(),
) {
  const sqliteTables = {
      wave7CraftBetSeasons: Wave7CraftBetSeasonsSqlite,
      wave7CraftBetEntries: Wave7CraftBetEntriesSqlite,
      wave7CraftBetMatches: Wave7CraftBetMatchesSqlite,
      wave7CraftBetSeasonSettlements: Wave7CraftBetSeasonSettlementsSqlite,
      wave7CraftSupportRewardClaims: Wave7CraftSupportRewardClaimsSqlite,
  };
  const pgTables = {
      wave7CraftBetSeasons: Wave7CraftBetSeasonsPg,
      wave7CraftBetEntries: Wave7CraftBetEntriesPg,
      wave7CraftBetMatches: Wave7CraftBetMatchesPg,
      wave7CraftBetSeasonSettlements: Wave7CraftBetSeasonSettlementsPg,
      wave7CraftSupportRewardClaims: Wave7CraftSupportRewardClaimsPg,
  };
  return (dialect === 'postgres' ? pgTables : sqliteTables) as unknown as typeof sqliteTables;
}

export type Wave7CraftBetSeasonsRow = typeof Wave7CraftBetSeasonsSqlite.$inferSelect;
export type Wave7CraftBetEntriesRow = typeof Wave7CraftBetEntriesSqlite.$inferSelect;
export type Wave7CraftBetMatchesRow = typeof Wave7CraftBetMatchesSqlite.$inferSelect;
export type Wave7CraftBetSeasonSettlementsRow = typeof Wave7CraftBetSeasonSettlementsSqlite.$inferSelect;
export type Wave7CraftSupportRewardClaimsRow = typeof Wave7CraftSupportRewardClaimsSqlite.$inferSelect;

function craftBetStatements({ big }: Wave7DdlDialectTypes): string[] {
  return [
    `CREATE TABLE IF NOT EXISTS wave7_craft_bet_seasons (
      season_key TEXT NOT NULL PRIMARY KEY,
      tournament_json TEXT DEFAULT '{}' NOT NULL,
      settled ${big} DEFAULT 0 NOT NULL,
      settled_at ${big} DEFAULT 0 NOT NULL,
      created_at ${big} NOT NULL
    )`,
    `CREATE TABLE IF NOT EXISTS wave7_craft_bet_entries (
      season_key TEXT NOT NULL,
      bet_id ${big} NOT NULL,
      member_id TEXT NOT NULL,
      bet_choice TEXT DEFAULT '' NOT NULL,
      is_auto ${big} DEFAULT 0 NOT NULL,
      point ${big} DEFAULT 0 NOT NULL,
      submitted_at ${big} DEFAULT 0 NOT NULL,
      updated_at ${big} DEFAULT 0 NOT NULL,
      PRIMARY KEY (season_key, bet_id, member_id)
    )`,
    `CREATE INDEX IF NOT EXISTS idx_wave7_cb_entries_member ON wave7_craft_bet_entries (season_key, member_id)`,
    `CREATE TABLE IF NOT EXISTS wave7_craft_bet_matches (
      season_key TEXT NOT NULL,
      match_index ${big} NOT NULL,
      stage TEXT NOT NULL,
      contestant_a_id ${big} DEFAULT 0 NOT NULL,
      contestant_b_id ${big} DEFAULT 0 NOT NULL,
      formation_a ${big} DEFAULT 0 NOT NULL,
      formation_b ${big} DEFAULT 0 NOT NULL,
      winner_contestant_id ${big} DEFAULT 0 NOT NULL,
      win_a ${big} DEFAULT 0 NOT NULL,
      win_b ${big} DEFAULT 0 NOT NULL,
      reports_json TEXT DEFAULT '[]' NOT NULL,
      created_at ${big} DEFAULT 0 NOT NULL,
      PRIMARY KEY (season_key, match_index)
    )`,
    `CREATE TABLE IF NOT EXISTS wave7_craft_bet_season_settlements (
      season_key TEXT NOT NULL,
      member_id TEXT NOT NULL,
      final_rank ${big} DEFAULT 0 NOT NULL,
      total_point ${big} DEFAULT 0 NOT NULL,
      bet_points_granted ${big} DEFAULT 0 NOT NULL,
      gift_triples_json TEXT DEFAULT '[]' NOT NULL,
      gift_labels_json TEXT DEFAULT '[]' NOT NULL,
      gift_claimed ${big} DEFAULT 0 NOT NULL,
      settled_at ${big} DEFAULT 0 NOT NULL,
      claimed_at ${big} DEFAULT 0 NOT NULL,
      PRIMARY KEY (season_key, member_id)
    )`,
    `CREATE INDEX IF NOT EXISTS idx_wave7_cb_settle_member ON wave7_craft_bet_season_settlements (member_id)`,
    `CREATE TABLE IF NOT EXISTS wave7_craft_support_reward_claims (
      support_id TEXT NOT NULL PRIMARY KEY,
      member_id TEXT NOT NULL,
      target_player_id TEXT DEFAULT '' NOT NULL,
      turn ${big} DEFAULT 0 NOT NULL,
      battle_status ${big} DEFAULT 6 NOT NULL,
      won ${big} DEFAULT 0 NOT NULL,
      claimed ${big} DEFAULT 1 NOT NULL,
      money_bonus ${big} DEFAULT 0 NOT NULL,
      diamond_bonus ${big} DEFAULT 0 NOT NULL,
      report_json TEXT DEFAULT '{}' NOT NULL,
      settled_at ${big} DEFAULT 0 NOT NULL
    )`,
    `CREATE INDEX IF NOT EXISTS idx_wave7_cs_claim_member ON wave7_craft_support_reward_claims (member_id)`,
  ].flat();
}

export function ensureWave7CraftBetSchema(handle: DatabaseHandle): Promise<void> {
  return ensureWave7ModuleSchema(handle, 'wave7-craft-bet-v1', (types) => craftBetStatements(types));
}

/* -------------------- 通用参数化查询（供读取 WP13 p9_wp13_craft_* 原生运行期表） -------------------- */
/* 与 services/wp13-guild-nation.ts:224-247 的 buildParameterizedSql + dbQuery 逻辑逐行等价，
   把 ? 占位符通过 drizzle-orm sql 模板绑定为参数，自动兼容 SQLite 与 PostgreSQL。 */

type RawExecutorLike = {
  execute?: (query: SQL) => Promise<{ rows: Array<Record<string, unknown>> }>;
  run?: (query: SQL) => Promise<{ rows: Array<Record<string, unknown>> }>;
};

export async function queryCraftBetRaw<T extends Record<string, unknown> = Record<string, unknown>>(
  exec: DbExecutor,
  text: string,
  params: readonly unknown[] = [],
): Promise<T[]> {
  const chunks = text.split('?');
  let query: SQL = sql.raw(chunks[0] ?? '');
  for (let index = 0; index < params.length; index += 1) {
    const value = params[index] === undefined ? null : params[index];
    query = sql`${query}${value}${sql.raw(chunks[index + 1] ?? '')}`;
  }
  const rawExec = exec as unknown as RawExecutorLike;
  const result =
    typeof rawExec.execute === 'function' ? await rawExec.execute(query) : await rawExec.run!(query);
  return result.rows as T[];
}

```

**在 `apps/server/src/db/backup-repository.ts` 中登记排除**：在 `BACKUP_TABLE_EXCLUSIONS` 对象内追加以下 5 行：
```ts
  wave7_craft_bet_seasons: '武道会竞猜公共赛季与赛果快照，全服共享不可按个人回档',
  wave7_craft_bet_entries: '竞猜押注记录与公共赛果绑定，回档篡改可刷排名奖励',
  wave7_craft_bet_matches: '公共锦标赛对阵与战报录像，不按个人回档',
  wave7_craft_bet_season_settlements: '竞猜赛季奖励与积分发放凭证，回档可导致重复领奖',
  wave7_craft_support_reward_claims: '争霸助威获胜奖励核销凭证，防止重复领取铜钱金钻',
```
（先确认对象 key 写法是带引号 `'table_name': '...'` 还是裸标识符，跟随该字典现有行的引号风格；改后立即跑 `pnpm --filter @js/server exec vitest run --maxWorkers=10 src/__tests__/backup-coverage.test.ts` 验证全绿。）

#### 9. 种子 Zod Schema 与共享助威响应契约

##### 9.1 服务端种子 Zod Schema（放在 `apps/server/src/services/wave7-craft-bet.ts` 顶部或单独导出，字段名与 `wave7-craft-bet.json` 逐字一致）

```ts
const CraftBetSeedSchema = z.object({
  version: z.literal(1),
  sourceNote: z.string(),
  betDefs: z.array(
    z.object({
      id: z.number().int(),
      betType: z.number().int(),
      choiceNum: z.number().int(),
      openDay: z.number().int().nullable(),
      startHour: z.number().int(),
      endHour: z.number().int(),
      sourceStarttime: z.number().int(),
      sourceEndtime: z.number().int(),
      enabled: z.boolean(),
    }),
  ).length(7),
  enabledBetIds: z.array(z.number().int()).length(5),
  bet4Candidates: z.array(z.object({ choice: z.number().int(), name: z.string().min(1) })).length(8),
  bet5Candidates: z
    .array(z.object({ choice: z.number().int(), name: z.string().min(1), heroTemplateId: z.string().min(1) }))
    .length(8),
  bet6Candidates: z.array(z.object({ choice: z.number().int(), name: z.string().min(1) })).length(8),
  bet8ScoreOptions: z.array(z.tuple([z.number().int(), z.number().int()])).length(6),
  betBonusRows: z
    .array(
      z.object({
        rank: z.number().int().min(1).max(15),
        treasureType: z.number().int(),
        param0: z.number().int(),
        param1: z.number().int(),
      }),
    )
    .length(30),
  betPointParams: z
    .array(z.object({ rank: z.number().int().min(1).max(15), top: z.number().positive(), adjust: z.number().nonnegative() }))
    .length(15),
  craftSupportBonusRows: z
    .array(
      z.object({
        id: z.number().int(),
        type: z.number().int(),
        turn: z.number().int(),
        level: z.number().int(),
        bonus: z.number().int().nonnegative(),
        diamond: z.number().int().nonnegative(),
      }),
    )
    .length(45),
  texts: z.object({
    q1_1: z.string(),
    q1_2: z.string(),
    extraRule: z.string(),
    q4_1: z.string(),
    q4_2: z.string(),
    q5_1: z.string(),
    q5_2: z.string(),
    q6_1: z.string(),
    q6_2: z.string(),
    q8_1: z.string(),
    ruleFull: z.string(),
    maxSelectFour: z.string(),
    roundScoreFmt: z.string(),
    canClaim: z.string(),
    supportSuccess: z.string(),
    supportClosed: z.string(),
    supportMoneyWan: z.string(),
  }),
  rules: z.object({
    minPlayerLevel: z.number().int(),
    seasonWeekMode: z.string(),
    topFourContestantCount: z.number().int(),
    maxRoundsPerGame: z.number().int().min(1).max(200),
    scorePerSetItem: z.number().int(),
    scorePerExactPosItem: z.number().int(),
    extraBonusByExactPos: z.record(z.string(), z.number().int()),
    scorelineFullPoint: z.number().int(),
    maxSingleBetPoint: z.number().int(),
    maxTotalSeasonPoint: z.number().int(),
    participantBonusMultiplier: z.number().positive(),
    consolationBetPoints: z.number().int().nonnegative(),
    pointRankThreshold: z.number().int(),
    supportMinPlayerLevel: z.number().int(),
    clockOffsetEnvVar: z.string(),
  }),
});
export type CraftBetSeed = z.infer<typeof CraftBetSeedSchema>;

export function loadCraftBetSeed(tablesDir: string): Promise<CraftBetSeed> {
  return loadWave7Seed(tablesDir, 'wave7-craft-bet.json', CraftBetSeedSchema);
}
```
（`loadWave7Seed` 从 `'./wave7-seeds.js'` 导入，`z` 从 `'zod'` 导入。）

##### 9.2 助威领奖相关共享 Schema（追加到 `packages/shared/src/schemas/wave7-craft-bet.schema.ts` 末尾，并已在 §5 的 `export *` 中一并导出）

```ts
export const CraftSupportRewardItemSchema = z.object({
  supportId: z.string().min(1),
  targetPlayerId: z.string().min(1),
  targetName: z.string().min(1),
  turn: z.number().int().min(0).max(4),
  battleStatus: z.number().int(),
  moneyBonus: z.number().int().min(0),
  diamondBonus: z.number().int().min(0),
  /** 是否本轮比赛已结束并可查看胜负结果 */
  roundSettled: z.boolean(),
  /** 未结算为 null；已结算 true=选手获胜可领奖励，false=选手未获胜无奖励 */
  won: z.boolean().nullable(),
  claimed: z.boolean(),
  canClaim: z.boolean(),
  statusLabel: z.string().min(1),
  rewardPreviewText: z.string().min(1),
  settledAt: z.number().int().min(0),
});
export type CraftSupportRewardItem = z.infer<typeof CraftSupportRewardItemSchema>;

export const CraftSupportRewardListResponseSchema = z.object({
  items: z.array(CraftSupportRewardItemSchema),
  claimableCount: z.number().int().min(0),
  summaryText: z.string(),
});
export type CraftSupportRewardListResponse = z.infer<typeof CraftSupportRewardListResponseSchema>;

export const CraftSupportRewardClaimRequestSchema = z
  .object({
    requestId: z.string().min(8).max(64),
    supportIds: z.array(z.string().min(1)).max(50).optional(),
    claimAll: z.boolean().optional(),
  })
  .refine((v) => v.claimAll === true || (Array.isArray(v.supportIds) && v.supportIds.length > 0), {
    message: '请指定要领取的助威奖励或选择一键领取',
  });
export type CraftSupportRewardClaimRequest = z.infer<typeof CraftSupportRewardClaimRequestSchema>;

export const CraftSupportRewardClaimResponseSchema = z.object({
  ok: z.literal(true),
  claimedCount: z.number().int().min(0),
  totalMoneyGranted: z.number().int().min(0),
  totalDiamondGranted: z.number().int().min(0),
  rewardLabels: z.array(z.string()),
  message: z.string(),
});
export type CraftSupportRewardClaimResponse = z.infer<typeof CraftSupportRewardClaimResponseSchema>;

export const CraftSupportRewardReplayResponseSchema = z.object({
  supportId: z.string(),
  won: z.boolean(),
  report: z.unknown(),
});
export type CraftSupportRewardReplayResponse = z.infer<typeof CraftSupportRewardReplayResponseSchema>;
```

#### 10. Service `apps/server/src/services/wave7-craft-bet.ts` 精确实现规格

**导出函数与内部 helper（严格按下列名称实现，供路由与测试直接 import）**：
- 内部 `timeRulesOf(seed: CraftBetSeed): CraftBetTimeRule[]`：返回 `seed.betDefs.filter(b => b.enabled).map(b => ({ betId: b.id, startHour: b.startHour, endHour: b.endHour }))`（天然就是 `[1, 4, 5, 6, 8]` 五项）。
- 导出 `getCraftBetClockOffsetMs(): number`：读取 `Number(process.env.WAVE7_BET_CLOCK_OFFSET_MS ?? '0')`，若 `!Number.isFinite(n)` 返回 `0`，否则 `Math.floor(n)`。
- 导出 `resolveCraftBetSeasonKeyForNow(nowMs: number): string`：`craftBetSeasonKey(nowMs + getCraftBetClockOffsetMs())`。

**内部 `ensureTournamentSimulatedTx(exec, repos, tables, seed, parity, seasonKey, nowMs)`（必须在已开启的 `withTransaction` 内调用，调用方负责事先在事务外 `await` 好 `seed` 与 `parity` 文件读取）**：
1. 用 `getWave7CraftBetTables()` 取 `t = tablesWave7.wave7CraftBetSeasons`，`tx.select().from(t).where(eq(t.seasonKey, seasonKey)).limit(1)`：若存在行直接返回解析后的 `tournament` 对象（并附 `settled` 标志）。
2. 不存在则查询当前 ISO 周报名选手池（`teamfightSeasonKey` 从 `@js/shared` 导入）：
   ```ts
   const signRows = await queryCraftBetRaw(
     exec,
     `SELECT s.player_id AS "player_id", s.battle_score AS "battle_score", p.name AS "name", p.level AS "level"
      FROM p9_wp13_craft_signups s JOIN players p ON p.id = s.player_id
      WHERE s.season_key = ? AND s.match_type = 1
      ORDER BY s.battle_score DESC, s.player_id ASC LIMIT 16`,
     [teamfightSeasonKey(nowMs)],
   );
   ```
   （注意：PG 下 SQL 中不带双引号的别名 `AS player_id` 本来也就是小写下划线 `player_id`，**统一写小写蛇形不带双引号** `AS player_id`，避免 PG 把驼峰别名变小写导致读不到！上面示例把 `AS "player_id"` 改成 `AS player_id` 后使用，读 `r['player_id']` 和 `r['name']`、`r['level']`；数字用 `Number(r.battle_score ?? 0)` 归一，防止 PG `BIGINT` 返回 string！）
   同时若 `p9_wp13_craft_signups` 表尚未建（极早期空服从未进入过 WP13），用 `try/catch` 捕获「表不存在」类错误并降级为空数组 `[]`（让 NPC 补满 16 人，不能因 WP13 报名表没建就让竞猜 500），或者**更稳的做法**：路由和 service 调用前执行一次 WP13 已有的 `ensureCraftRuntimeSchema(ctx.db)`（在 `services/wp13-guild-nation.ts` 中检查 `ensureCraftRuntimeSchema` 是否已 export，若未 export 则直接按 `try/catch` 降级或查询 `signups` 失败返回空数组），采用 `try { signRows = await queryCraftBetRaw(...) } catch { signRows = []; }` 即可稳妥处理未初始化的空服环境（注释说明「尚未有任何跨服争霸报名的空服降级为纯武将 NPC 赛」）。
3. 将 `signRows` 映射为 `{ playerId: String(r.player_id), name: String(r.name ?? ''), level: Number(r.level ?? 60) }[]`（过滤掉空 `playerId`），调用 `simulateCraftBetTournament(tables, parity, seasonKey, realPlayers, { bet4: seed.bet4Candidates, bet5: seed.bet5Candidates, bet6: seed.bet6Candidates, maxRoundsPerGame: seed.rules.maxRoundsPerGame })` 得到 `sim`。
4. 插入 `wave7_craft_bet_seasons` 行（`.onConflictDoNothing({ target: t.seasonKey })`），插入后**重新 `SELECT` 一次该行**解析 `tournament_json` 返回（这样即使两个并发事务同时模拟，落库后全服永远读的是最终胜出的那一份同一行 `tournament_json`，绝不可能 A 玩家读到自己的模拟而 B 玩家读到另一个模拟！）。
5. 插入 16 行 `wave7_craft_bet_matches`（`reportsJson: JSON.stringify(m.reports)`，`.onConflictDoNothing`）。为了极致节省存储与提升查询速度，只把 `m.reports` 存进 `matches` 表，其余 `m` 字段同步入库；`season.tournament_json` 只存 `{ contestants: sim.contestants, topFourContestantIds: sim.topFourContestantIds, finalScorePair: sim.finalScorePair, answers: sim.answers, stats: sim.stats }`（不含 `reports`，保持赛季主行只有几十 KB）。

**内部 `ensureSeasonSettled(ctx, repos, tables, seed, seasonKey, nowMs)`**：
1. 先取 `window5End = resolveCraftBetWindow(8, seasonKey, timeRulesOf(seed)).windowEndMs`；若 `nowMs < window5End` 直接返回（未到统一结算时点）。
2. 在 `ctx.db.withTransaction` 内：
   - 读 `seasons` 行，若不存在则抛错（调用方已 ensure simulated，正常不会不存在）；若 `row.settled === 1` 直接返回；
   - 执行原子占位更新：用 Drizzle `tx.update(t).set({ settled: 1, settledAt: nowMs }).where(and(eq(t.seasonKey, seasonKey), eq(t.settled, 0)))`，若环境支持 `.returning({ seasonKey: t.seasonKey })` 则检查返回数组为空直接 return（已有并发请求结算过）。若 `.returning` 在事务 `tx` 类型上受限，改为**先把 `settled` 保持 0、依赖 `wave7_craft_bet_season_settlements` 主键 `(season_key, member_id)` 的 `onConflictDoNothing` 逐行防重**？**不行，押注积分是即时 `applyRewards` 发放的，必须保证同一人只发一次押注积分！** 因此**强制使用 `.returning({ seasonKey: t.seasonKey })` 或 `queryCraftBetRaw` 执行带返回的 `UPDATE ... RETURNING season_key`**（`queryCraftBetRaw` 走 `rawExec.execute` 底层驱动，SQLite libsql 与 PG 都支持 `RETURNING`，返回 `rows` 数组！统一用 `queryCraftBetRaw(exec, \`UPDATE wave7_craft_bet_seasons SET settled = 1, settled_at = ? WHERE season_key = ? AND settled = 0 RETURNING season_key\`, [nowMs, seasonKey])`，检查返回 `rows.length === 0` 则直接 `return`！SQLite 与 PG 原生 SQL 的 `RETURNING` 语法完全一致，100% 可靠！）。
   - 读全部本赛季押注记录（`entries` 中该 `seasonKey` 的行）→ 找出手动提交过的玩家集合 `participants = unique(member_id where is_auto === 0)`；若无参与者直接返回（事务提交 `settled=1` 即可）。
   - 对每个 `memberId ∈ participants`：
     - 对该玩家本赛季缺失提交的每个 `betId ∈ [1, 4, 5, 6, 8]`：用 `autoPickCraftBetChoice(seasonKey, memberId, betId, validationPoolForBet(seed, tournament, betId))` 生成答案，插入 `wave7_craft_bet_entries`（`isAuto: 1, submittedAt: windowEndMs - 1, point: 0`），并用新 Map 同步更新内存记录；
     - 对 5 题逐个用 `scoreCraftBetAnswer(betId, entry.betChoice, tournament.answers[String(betId)]).point` 算分，回写 `entries.point`，累加得 `totalPoint`；统计该玩家 `manualCount`（`is_auto === 0` 的题数）与最早 `submittedAt`；
     - 按 `(totalPoint DESC, manualCount DESC, firstSubmittedAt ASC, memberId ASC)` 排序后依次赋 `finalRank = 1..N`；
     - 对每位玩家 `finalRank`：
       - 计算押注积分 `earnedBetPoints = computeBetPointsForRank(finalRank, seed.betPointParams, participants.length, seed.rules)`；
       - 用 `grantOriginalTreasureTriples(repos, tables, memberId, [{ treasureType: 79, param1: earnedBetPoints }], nowMs)` **立即发放押注积分**（`treasure_type=79` → `craft_bet_point` 货币）；
       - 若 `finalRank <= seed.rules.pointRankThreshold`（1..15）：从 `seed.betBonusRows.filter(r => r.rank === finalRank)` 生成 `triples`（2 行：`{ treasureType: row.treasureType, param0: row.param0, param1: row.param1 }`，符石行 `param0` 为 41..45，金钻行 `treasureType=61, param0=0`）；生成中文礼包文案 `giftText`（例如第 1 名：`5级符石×2、金钻×5000` —— 用 `seed.betBonusRows` 中的 `treasureType === 60` 映射 `${rankLevelMap[param0]}级符石×${param1}`（`41:1, 42:2, 43:3, 44:4, 45:5`）与 `treasureType === 61` 映射 `金钻×${param1}`），`giftClaimed` 初始 `0`；
       - 若 `finalRank > 15`：`triples = []`、`giftText = '未进前 15 名，已发放参与鼓励押注积分'`、`giftClaimed = 1`（不参与实物礼包领取）；
       - 插入 `wave7_craft_bet_season_settlements` 行（含 `giftTriplesJson: JSON.stringify(triples)`、`giftLabelsJson: JSON.stringify(giftText ? [giftText] : [])` 初始预览，`giftClaimed` 如上），`onConflictDoNothing`（配合上面的 `UPDATE ... RETURNING` 锁，正常绝不会冲突）。

**对外导出 4 个主 service 函数**：

1. `export async function getCraftBetState(ctx: AppContext, playerId: string, nowMsOverride?: number): Promise<CraftBetStateResponse>`
   - `await ensureWave7CraftBetSchema(ctx.db);`
   - 读 `seed = await loadCraftBetSeed(ctx.tables.dir)`，`parity = await loadSpiritsParity(ctx.tables.dir)`，`nowMs = nowMsOverride ?? (ctx.now() + getCraftBetClockOffsetMs())`；
   - `seasonKey = craftBetSeasonKey(nowMs)`；在 `ctx.db.withTransaction` 内调 `ensureTournamentSimulatedTx` 确保赛季锦标赛已模拟落库（并在里面惰性调用 `ensureSeasonSettled`：为免嵌套 `withTransaction` 错误，**调用方路由/外层函数统一顺序执行两个独立事务**：先 `withTransaction` 做 `ensureTournamentSimulatedTx` 并提交，若 `nowMs >= 第5轮windowEndMs` 再调用 `await ensureSeasonSettled(ctx, seed, seasonKey, nowMs)`（它内部自己开 `withTransaction` 做结算）——**严禁在 `withTransaction` 回调里再调一个内部含 `ctx.db.withTransaction` 的函数！** 这条纪律贯穿本卡全部代码！）；
   - 组装 5 个 `rounds` 视图：
     - `betId=1` 的 `candidates`：来自 `tournament.contestants.map(c => ({ choice: c.contestantId, label: c.displayName, subLabel: c.isRealPlayer ? '参赛主公' : '武道会参赛名将' }))`；
     - `betId=4`：`seed.bet4Candidates.map(c => ({ choice: c.choice, label: c.name, subLabel: '八种阵型之一' }))`；
     - `betId=5`：`seed.bet5Candidates.map(c => ({ choice: c.choice, label: c.name, subLabel: '候选上阵武将' }))`；
     - `betId=6`：`seed.bet6Candidates.map(c => ({ choice: c.choice, label: c.name, subLabel: '灵兽技能' }))`；
     - `betId=8`：`seed.bet8ScoreOptions.map((pair, idx) => ({ choice: idx, label: \`\${pair[0]} : \${pair[1]}\`, subLabel: '总决赛大场比分' }))`（注意 `choice` 只是候选序号，`betChoice` 提交值用 `'3,0'` 字符串，前端处理）；
     - 文案映射（`questionText` / `orderTipText` / `extraTipText` / `scopeNote`）：
       - 1：`questionText = seed.texts.q1_1`，`orderTipText = seed.texts.q1_2`，`extraTipText = seed.texts.extraRule`，`scopeNote = '从本届武道会 16 名参赛选手中选出最终四强并排列名次'`；
       - 4：`questionText = seed.texts.q4_1`，`orderTipText = seed.texts.q4_2`，`extraTipText = seed.texts.extraRule`，`scopeNote = '统计范围：16 强赛至总决赛全部 16 个淘汰大场双方采用的阵型使用次数（并列时按阵型序号升序排前）'`；
       - 5：`questionText = seed.texts.q5_1`，`orderTipText = seed.texts.q5_2`，`extraTipText = seed.texts.extraRule`，`scopeNote = '统计范围：8 强赛、半决赛、季军赛与总决赛共 8 个大场中各候选武将的上场场次数（同一大场多小局重复上阵计 1 场）'`；
       - 6：`questionText = seed.texts.q6_1`，`orderTipText = seed.texts.q6_2`，`extraTipText = seed.texts.extraRule`，`scopeNote = '统计范围：半决赛、季军赛与总决赛（4 强阶段）所有小局第一回合灵兽开场技能释放次数'`；
       - 8：`questionText = seed.texts.q8_1`，`scopeNote = '总决赛采用五局三胜（BO5）赛制，率先取得 3 胜的一方夺得总冠军'`；
     - `windowStatus`：`seasonRow.settled === 1 ? 'REWARDED' : getCraftBetWindowState(betId, seasonKey, nowMs, timeRules)`；
     - **防剧透硬规则**：仅当 `windowState === 'CLOSED'`（含 `'REWARDED'`）时返回 `correctChoice: tournament.answers[String(betId)]` 与 `myPoint: entry ? scoreCraftBetAnswer(betId, entry.betChoice, tournament.answers[String(betId)]).point : 0`；`OPEN` / `NOT_OPEN` 时这两个字段**必须为 `null`**！同时 `GET /craft-bet/state` 整个响应 JSON 序列化后**不得包含正确答案 CSV 子串**（除非该轮已封盘）—— 写进测试断言！
     - `submittedCount`：该轮 `entries` 总条数（全服参与该轮人数）。
   - `matches` 摘要（16 项）：`revealed` 统一取 `nowMs >= 第5轮windowEndMs`（即只有总决赛封盘后全部揭晓！）；`revealed === false` 时 `winnerContestantId: null, scoreText: null, formationA: null, formationB: null, reportCount: 0`，只返回 `contestantAName` / `contestantBName` / `stageLabel`（`R16: '16 强赛'`, `Q8: '8 强赛'`, `SEMI: '半决赛'`, `BRONZE: '季军赛'`, `FINAL: '总决赛'`）；`revealed === true` 时填真实值（`FINAL` 的 `scoreText = \`\${winA}:\${winB}\``，其余 BO1 填 `'胜'` 或胜者比分 `'1:0'`）。
   - 其余字段：`betPointsBalance` 读 `wp7` 货币（通过 `repos` 或 `grant` 同套查询：`applyRewards` 写入的是 `wp7_player_currencies`，读余额可用 `repos.wp7.currencies.getBalance?` —— 在 `T7-D2` 的 `listSimpleShopItems` 里已经有读取 `craft_bet_point`/`ladder_gift` 余额的现成代码，**直接看 `part_10` 第 7 节 `listSimpleShopItems` 怎么读 `cost_type` 对应的余额（它已支持 `cost_type=79` `craft_bet_point`！），调用同一个 helper 或 `applyRewards` 配套的查询方法读 `craft_bet_point` 余额**，确保读到的就是真实可消费余额！）；`topRanks` 在 `seasonSettled` 为 true 时按 `finalRank` 升序取前 100 名（联 `players` 表拿昵称 `name`，`isMe` 标记当前玩家）；`rankBonusTable` 用 `seed.betPointParams` 与当前 `participantCount` 生成 15 项预览。

2. `export async function submitCraftBet(ctx: AppContext, playerId: string, input: { betId: number; betChoice: string }, nowMsOverride?: number): Promise<CraftBetSubmitResponse>`
   - 先 `await ensureWave7CraftBetSchema(ctx.db)`，事务外加载 `seed` 与 `parity`；先算 `nowMs`（`nowMsOverride ?? ctx.now() + offset`）与 `seasonKey`；在事务外先调一次只读/初始化事务确保 `season` 与 `tournament` 已模拟（`ensureSeasonSimulatedOnly`），并校验 `betId` 在 `seed.enabledBetIds` 内（不在则抛 `appError('VALIDATION_ERROR', '该轮竞猜题目暂未开放')`）。
   - 进入 `ctx.db.withTransaction(async (tx) => { ... })`（所有写库都在此单事务内）：
     1. `const player = await repos.players.findByIdForUpdate(playerId)`；不存在抛 `NOT_FOUND`；`player.level < seed.rules.minPlayerLevel` 抛 `appError('PREREQUISITE_NOT_MET', \`需要主公达到 Lv.\${seed.rules.minPlayerLevel} 解锁武道会押注（等级需＞40级）\`, { requiredLevel: seed.rules.minPlayerLevel, currentLevel: player.level, feature: 'craft' })`；
     2. 读 `seasons` 行拿 `tournament`；按 `betId` 构造 `validationPool`（`betId=1` → `tournament.contestants.map(c => c.contestantId)`；`4` → `bet4Candidates` choice；`5` → `bet5Candidates` choice；`6` → `bet6Candidates` choice；`8` → `validChoices: []` 加 `scoreOptions: seed.bet8ScoreOptions`）；
     3. `const v = validateCraftBetSubmission(input.betId, input.betChoice, pool)`；若 `!v.ok` 抛 `appError('VALIDATION_ERROR', v.reason ?? '押注内容不合法')`；
     4. 判窗口：`state = getCraftBetWindowState(betId, seasonKey, nowMs, timeRules)`；`state === 'NOT_OPEN'` 抛 `appError('CONFLICT', '本轮押注尚未开启，请留意开启倒计时', { reason: 'BET_WINDOW_NOT_OPEN', betId })`；`state !== 'OPEN'` 抛 `appError('CONFLICT', '本轮押注已截止，无法提交或修改答案', { reason: 'BET_WINDOW_CLOSED', betId })`；
     5. 用 Drizzle `tx.insert(entries).values({ seasonKey, betId: input.betId, memberId: playerId, betChoice: v.normalizedChoice, isAuto: 0, point: 0, submittedAt: nowMs, updatedAt: nowMs }).onConflictDoUpdate({ target: [entries.seasonKey, entries.betId, entries.memberId], set: { betChoice: v.normalizedChoice, isAuto: 0, point: 0, submittedAt: nowMs, updatedAt: nowMs } })` 落库（重复提交直接覆盖为最新答案，免费不扣费）；
     6. 返回 `{ ok: true, betId: input.betId as CraftBetId, betChoice: v.normalizedChoice, message: '押注提交成功，封盘前可再次修改答案' }`。

3. `export async function claimCraftBetSeasonGift(ctx: AppContext, playerId: string, input: { seasonKey: string; requestId: string }, nowMsOverride?: number): Promise<CraftBetClaimSeasonGiftResponse>`
   - `await ensureWave7CraftBetSchema(ctx.db)`；加载 `seed`；`nowMs` 同上；若当前 `nowMs >= 第5轮windowEndMs` 先调 `await ensureSeasonSettled(ctx, seed, input.seasonKey, nowMs)`（若结算后无该玩家账本说明未获奖/未参与，下面查不到行返回 404 友好提示）；
   - 在 `ctx.db.withTransaction` 内：
     1. `player = await repos.players.findByIdForUpdate(playerId)`；
     2. 查 `(seasonKey, memberId = playerId)` 的 `wave7_craft_bet_season_settlements` 行；无行抛 `appError('NOT_FOUND', '本赛季没有可领取的排名实物礼包（仅赛季总榜前 15 名有符石与金钻礼包，押注积分已在结算时自动发放）')`；
     3. 若 `row.giftClaimed === 1`：返回 `{ ok: true, claimed: true, alreadyClaimed: true, betPointsGranted: row.betPointsGranted, rewardLabels: JSON.parse(row.giftLabelsJson), message: '本赛季排名礼包已领取过，请勿重复操作' }`（**注意 `giftLabelsJson` 初始存的是 `[giftText]` 预览文案，领取成功后更新为真实到账的中文奖励标签数组**）；
     4. CAS 更新：`res = await queryCraftBetRaw(tx, \`UPDATE wave7_craft_bet_season_settlements SET gift_claimed = 1, claimed_at = ? WHERE season_key = ? AND member_id = ? AND gift_claimed = 0 RETURNING season_key\`, [nowMs, input.seasonKey, playerId])`；若 `res.length === 0` 返回已领取分支（并发下另一请求已领，事务内不重复发奖）；
     5. `const triples = JSON.parse(row.giftTriplesJson)` 转为 `OriginalTreasureTriple[]`；调 `await grantOriginalTreasureTriples(repos, tables, playerId, triples, nowMs)` 发实物（内部 `treasureType=60` 精确发 `param0` 指定等级符石实例、`treasureType=61` 发金钻）；
     6. 生成真实到账中文标签数组 `rewardLabels`（遍历 `triples`：符石行 `` `${rankMap[row.param0]}级符石×${row.param1}` ``、金钻行 `` `金钻×${row.param1}` ``），把 `gift_labels_json` 更新为 `JSON.stringify(rewardLabels)`；
     7. 返回 `{ ok: true, claimed: true, alreadyClaimed: false, betPointsGranted: row.betPointsGranted, rewardLabels, message: '领取成功！排名实物奖励已发放至背包与货币' }`。

4. `export async function getCraftBetMatchReplay(ctx: AppContext, playerId: string, matchIndex: number, seasonKeyInput?: string): Promise<CraftBetMatchReplayResponse>`
   - 校验 `matchIndex` 为 `0..15` 整数（否则 `VALIDATION_ERROR`）；`seasonKey = seasonKeyInput ?? craftBetSeasonKey(ctx.now() + offset)`；`nowMs = ctx.now() + offset`；
   - 检查 `nowMs >= resolveCraftBetWindow(8, seasonKey, timeRulesOf(seed)).windowEndMs`：若不满足抛 `appError('CONFLICT', '武道会尚未结束，全部赛果与战报将在总决赛竞猜封盘后统一公开观战', { reason: 'BET_TOURNAMENT_NOT_FINISHED' })`；
   - 从 `wave7_craft_bet_matches` 查 `(seasonKey, matchIndex)` 行，不存在抛 `REPLAY_NOT_FOUND`（合法错误码白名单内已有 `REPLAY_NOT_FOUND`）；解析 `reportsJson` 并逐局用 `BattleReportSchema.parse` 校验后返回 `{ matchIndex, title: \`武道会 · \${stageLabel} 第\${matchIndex+1}场\`, reports: parsedReports }`。

#### 11. 助威获胜奖励纠偏与结算 Service `apps/server/src/services/wave7-craft-support-reward.ts`

**为什么原版这样设计**：`texts 20738` 明确写「支持成功。如果您支持的选手获胜，您将获得支持奖励。」；`texts 20740`「{0}万钱币」配 `bonus/10000` 证明 `money_bonus` 是铜钱奖励额度。js-next WP13 现有 `supportCraftPlayer`（`services/wp13-guild-nation.ts:6234-6345`）免费助威并把 `money_bonus`/`diamond_bonus` 记入 `p9_wp13_craft_supports`，但没有任何赛后发奖逻辑。**本卡不改 `supportCraftPlayer` 函数签名与返回字段**（保护旧测试），只**新增独立的助威奖励结算与领取模块**，读取既有 `p9_wp13_craft_supports` 记录完成「回合结束判定 → 支持选手模拟本轮比赛 → 胜者可领奖、负者不获奖 → 防重领发放」闭环。

**核心判定纯函数（写在 `wave7-craft-support-reward.ts` 并 export 供单测）**：
```ts
export function isSupportRoundSettledForSchedule(
  supportBattleStatus: number,
  supportTurn: number,
  currentStage: { readonly status: number; readonly turn: number },
): boolean {
  // WP13 craft 助威阶段：status=6（本服助威 turn 0..4）→ status=12（跨服淘汰助威 turn 0..4）
  if (currentStage.status > supportBattleStatus) return true;
  if (currentStage.status === supportBattleStatus) return currentStage.turn > supportTurn;
  return false;
}
```
（举例单测断言：`isSupportRoundSettledForSchedule(6, 0, { status: 6, turn: 0 }) === false`；`{ status: 6, turn: 1 }` 时为 `true`；`{ status: 12, turn: 0 }` 时对所有 `status=6` 的助威都为 `true`；`{ status: 6, turn: 3 }` 下 `supportBattleStatus=12` 尚未发生，返回 `false`。用 `resolveCraftSchedule(nowMs, timeRow)` 计算当前阶段，`timeRow` 从 WP13 catalog（`loadWp13Catalog`）里取正常的 `craft_times` 行 —— Grep `normalCraftTimeRow` 于 `services/wp13-guild-nation.ts` 看它怎么取（它是私有函数），直接照它的逻辑取 `craft_times` 第一行或用 `resolveCraftSchedule(nowMs)` 默认参数（`craftTimeRow` 参数是可选 `craftTimeRow?: Row | null`，不传时用默认 270000/273600/468000 秒阈值，与 WP13 `normalCraftTimeRow` 若一致则完全一致；为严格与 WP13 助威判断同一基准，`supportCraftPlayer` L6257 直接读 `p9_wp13_craft_contexts` 表中的 `status, turn`！**本卡也直接查 `p9_wp13_craft_contexts` 表中 `season_key = teamfightSeasonKey(nowMs) AND match_type = ?` 的当前 `status, turn` 作为 `currentStage`**（表不存在/无行时回退 `resolveCraftSchedule(nowMs)`），这样判定用的 `status/turn` 与玩家助威时读的上下文 100% 同源！））

**惰性结算已结束回合（内部 `ensureSettledSupportRewardsTx`）**：
1. 查该玩家 `p9_wp13_craft_supports` 最近 50 条记录：
   `SELECT id, season_key, match_type, player_id, target_player_id, target_name, craft_type, turn, battle_status, money_bonus, diamond_bonus, idcraft, created_at FROM p9_wp13_craft_supports WHERE player_id = ? ORDER BY created_at DESC LIMIT 50`
   （`try/catch` 表不存在返回 `[]`）。
2. 过滤出 `isSupportRoundSettledForSchedule(r.battle_status, r.turn, currentStageForMatchType) === true` 的记录（每个 `match_type` 的当前阶段分别查 `p9_wp13_craft_contexts` 对应行确定），再过滤掉在 `wave7_craft_support_reward_claims` 中已经存在的 `support_id`；
3. 对每条待结算记录模拟一场「支持选手本轮出征验证赛」（结果一次算定并落库持久化，后续永不重算）：
   - 用 `loadPlayerBattleContext(repos, tables, targetPlayerId, techSpirit)` 加载被支持选手的真实上阵快照（`repos` 为当前事务 `createRepositories(tx)`；`techSpirit = parseTechSpiritRow(await repos.techSpirit.findByPlayerId(targetPlayerId))`）：
     - 取其 `context.units`（前 8 个以内、保证 slot 唯一、side 统一设 `'PLAYER'`）；若被支持玩家已注销或上阵为空，兜底用 `buildConfiguredEnemyUnits(tables, [{ templateId: 'hero_gen_67', level: 60, star: 4, slot: 0 }, { templateId: 'hero_gen_69', level: 60, star: 4, slot: 1 }, { templateId: 'hero_gen_68', level: 60, star: 4, slot: 2 }], \`sup_t_\${supportId.slice(0,8)}\`)` 作为该选手出战阵容，并把 `id` 保持不变（`buildConfiguredEnemyUnits` 给的是 `ENEMY` 侧，`map` 成 `side: 'PLAYER'`）；
   - 对手阵容：从 `p9_wp13_craft_signups` 找一名同赛季 `player_id != target_player_id` 的报名玩家，用 `loadPlayerBattleContext` 取其上阵快照并 `map(u => ({ ...u, side: 'ENEMY' }))`（若其上阵含 `slot` 与 `target` 不冲突，只要两侧 `side` 不同即可，`BattleInputSchema.superRefine` 是按 `side:slot` 判重的，两侧 `slot` 各 0..3 合法！）且 `id` 加前缀区分（`id` 若两边都来自各自 `player_hero` 的 uuid 本就不重复，NPC 兜底时用不同 `idPrefix` 也不重复）；找不到报名对手则用 NPC 守军（等级取被支持选手平均等级的 0.95 倍取整，3 名 `hero_gen_69 / hero_gen_101 / hero_gen_68`）；
   - 调 `simulateBattle({ mode: 'PVP', seed: hashCraftBetSeed(\`craft-support-verify:\${supportId}\`), maxRounds: 20, units: [...targetUnits, ...oppUnits] })`；
   - `const won = report.summary.winnerSide === 'PLAYER';`（`target` 被支持选手胜则 `won=true`）；
   - 插入 `wave7_craft_support_reward_claims`：
     - `won === true` 时：`won: 1, claimed: 0`（待玩家领取），`moneyBonus: Number(r.money_bonus)`（**原值铜钱数额，不除以 10000！**），`diamondBonus: Number(r.diamond_bonus)`，`reportJson: JSON.stringify(report)`；
     - `won === false` 时：`won: 0, claimed: 1`（未获胜不可领），同样保存 `moneyBonus/diamondBonus` 与 `reportJson`；
   - 全部插入 `.onConflictDoNothing({ target: claimsTable.supportId })`。

**导出函数**：
1. `listCraftSupportRewards(ctx, playerId): Promise<CraftSupportRewardListResponse>`
   - `await ensureWave7CraftBetSchema(ctx.db)`；
   - 在 `ctx.db.withTransaction` 内先执行上述惰性结算（把已结束回合的结果落库），再读该玩家 `wave7_craft_support_reward_claims` 全量（按 `settledAt DESC`）+ 读未结算的 `p9_wp13_craft_supports` 记录合并返回列表（按助威时间倒序前 30 条）；
   - 每行 `rewardPreviewText` 用 `` `${Math.floor(moneyBonus / 10000)}万钱币（${moneyBonus.toLocaleString('en-US')} 铜钱）+ 金钻 ${diamondBonus}` ``（纯字符串模板，无控制码）；
   - `statusLabel`：`!roundSettled` → `'本轮比赛进行中，结束后揭晓胜负'`；`won === true && !claimed` → `texts 20738` 精简版「选手获胜！奖励待领取」；`won === false` → `'选手本轮惜败，未获支持奖励'`；`won === true && claimed` → `'奖励已领取'`；
   - `canClaim`：`roundSettled && won === true && !claimed`；`claimableCount` 统计 `canClaim === true` 的条数；`summaryText` 如 `'已支持 N 位次，获胜奖励可领取 M 笔'`。

2. `claimCraftSupportRewards(ctx, playerId, input: CraftSupportRewardClaimRequest): Promise<CraftSupportRewardClaimResponse>`
   - `await ensureWave7CraftBetSchema(ctx.db)`；先开事务跑一遍惰性结算提交（确保最新结束回合已入账本），再开第二个写事务执行领取（或合并到一个事务里先跑惰性结算再领取，省去两次事务开销 —— **合并到一个 `ctx.db.withTransaction` 内顺序执行即可**，无嵌套事务！）：
     1. `await repos.players.findByIdForUpdate(playerId)` 锁玩家行；
     2. 执行惰性结算（同上）；
     3. 查询该玩家 `claims` 表中 `memberId = playerId AND won = 1 AND claimed = 0` 的行，若 `input.claimAll !== true` 则用 `input.supportIds` 集合过滤（**强制 `memberId === playerId` 条件在 SQL/Drizzle where 中写死，越权传别人的 `supportId` 时自动忽略不发放也不报错暴露他人信息**）；
     4. 逐行 CAS 核销：`UPDATE wave7_craft_support_reward_claims SET claimed = 1 WHERE support_id = ? AND member_id = ? AND won = 1 AND claimed = 0 RETURNING support_id`（用 `queryCraftBetRaw(tx, ...)`），只有返回 `rows.length === 1` 的行才计入 `sumMoney` 与 `sumDiamond`；
     5. 若 `claimedCount > 0`：构造 `triples = [{ treasureType: 4, param1: sumMoney }, { treasureType: 61, param1: sumDiamond }].filter(t => t.param1 > 0)` 调 `grantOriginalTreasureTriples(repos, tables, playerId, triples, now)` 一次性入账（`4` 为铜钱 `players.copper`、`61` 为金钻货币 `diamond`）；
     6. 返回 `{ ok: true, claimedCount, totalMoneyGranted: sumMoney, totalDiamondGranted: sumDiamond, rewardLabels: sumMoney > 0 ? ['铜钱 ×' + sumMoney.toLocaleString('en-US')] : [] ... , message: claimedCount > 0 ? '助威获胜奖励领取成功！' : '当前没有可领取的助威获胜奖励' }`。

3. `getCraftSupportRewardReplay(ctx, playerId, supportId): Promise<CraftSupportRewardReplayResponse>`
   - 查 `wave7_craft_support_reward_claims` 中 `supportId` 的行，若不存在抛 `REPLAY_NOT_FOUND`「该助威场次尚未产生结果记录」；若 `row.memberId !== playerId` 抛 `FORBIDDEN`（**确认合法错误码名：先 Grep `appError('FORBIDDEN'` 或 `'UNAUTHORIZED'` 于 `apps/server/src/lib/errors.ts` 的错误码联合类型！** 若不叫 `FORBIDDEN`，改用 `appError('NOT_FOUND', '助威记录不存在')`（不泄露他人记录存在性，最安全且不挑错误码枚举！）—— **本任务单统一规定：越权访问他人助威记录统一抛 `appError('NOT_FOUND', '助威记录不存在或尚未结算')`**，无需猜错误码名！）；
   - 返回 `{ supportId, won: row.won === 1, report: BattleReportSchema.parse(JSON.parse(row.reportJson)) }`（返回强类型 `report`，Zod 响应 Schema 中 `report` 用 `z.record(z.string(), z.unknown())` 兼容或直接用 `BattleReportSchema` 更好：`CraftSupportRewardReplayResponseSchema` 里把 `report` 类型写成 `z.record(z.string(), z.unknown())`，TS 侧把 `BattleReport` cast 为 `Record<string, unknown>` 时用 `JSON.parse(JSON.stringify(...))` 或直接声明 `report: unknown` 并 Schema `z.unknown()` 省掉强转 —— **统一把这两个 replay 响应 Schema 的 `report`/`reports` 字段定义为 `z.unknown()` / `z.array(z.unknown())`**，前端拿到后用 `BattleReportSchema.parse` 解析成强类型再传给 `openReportReplay`！执行 agent 写 Schema 时就用 `z.unknown()`，彻底无 cast 烦恼！）。

#### 12. REST 路由 `apps/server/src/routes/wave7-craft-bet.ts` 与注册

- **文件风格**：仿照 `routes/wp15-social.ts` 顶部写法：`import type { FastifyPluginAsync } from 'fastify';` → `export const wave7CraftBetRoutes: FastifyPluginAsync = async (app) => { const ctx = app.context; ... }`（先 Read `routes/index.ts` 与 `routes/wp15-social.ts` 前 40 行确认插件签名 `FastifyPluginAsync` 或 `FastifyPluginAsyncTypebox`、以及 `ctx` 的获取方式是 `app.context` 还是路由参数 —— 与 `routes/wp15-social.ts` 完全一致照抄！）。
- **端点清单**（外部自动带 `/api/v1` 前缀）：

| # | 方法 | 路径 | 鉴权 `preHandler` | 入参（Zod `parseInput` 解析） | 处理与返回 |
| --- | --- | --- | --- | --- | --- |
| 1 | GET | `/craft-bet/state` | `requireAuth(ctx)`（玩家自行看 Lv.41 门禁提示；若要直接 Lv.41 拦截也可换 `requireAuthAndMinLevel`，本卡用 `requireAuth` 让未解锁玩家也能看到预览与解锁等级提示） | 无 | `getCraftBetState(ctx, auth.playerId)` → `CraftBetStateResponseSchema.parse` |
| 2 | POST | `/craft-bet/submit` | `requireAuth(ctx)` | body `CraftBetChoiceInputSchema` | `submitCraftBet(ctx, auth.playerId, body)` → `CraftBetSubmitResponseSchema.parse` |
| 3 | POST | `/craft-bet/claim-season-gift` | `requireAuth(ctx)` | body `z.object({ seasonKey: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), requestId: z.string().min(8).max(64) })` | `claimCraftBetSeasonGift(ctx, auth.playerId, body)` → `CraftBetClaimSeasonGiftResponseSchema.parse` |
| 4 | GET | `/craft-bet/matches/:matchIndex/replay` | `requireAuth(ctx)` | `params: { matchIndex: z.coerce.number().int().min(0).max(15) }`，`query: { seasonKey: z.string().optional() }` | `getCraftBetMatchReplay(ctx, auth.playerId, Number(params.matchIndex), query.seasonKey)` → `CraftBetMatchReplayResponseSchema.parse`（其中 `reports` 用 `z.array(z.unknown())`） |
| 5 | GET | `/craft-bet/support-rewards` | `requireAuth(ctx)` | 无 | `listCraftSupportRewards(ctx, auth.playerId)` → `CraftSupportRewardListResponseSchema.parse` |
| 6 | POST | `/craft-bet/support-rewards/claim` | `requireAuth(ctx)` | body `CraftSupportRewardClaimRequestSchema` | `claimCraftSupportRewards(ctx, auth.playerId, body)` → `CraftSupportRewardClaimResponseSchema.parse` |
| 7 | GET | `/craft-bet/support-rewards/:supportId/replay` | `requireAuth(ctx)` | `params: { supportId: z.string().min(1) }` | `getCraftSupportRewardReplay(ctx, auth.playerId, params.supportId)` → `CraftSupportRewardReplayResponseSchema.parse` |

- **注册步骤**（`apps/server/src/routes/index.ts`）：按该文件现有插件 import 与 `app.register(...)` 格式，import `wave7CraftBetRoutes` from `'./wave7-craft-bet.js'` 并 `await app.register(wave7CraftBetRoutes);`（或 `app.register(...)` 无 `await` 跟随该文件其他行的写法 —— 照抄相邻一行即可）。不与 `T7-D2` 的 `/simple-shop/*` 有任何路由冲突。
- **押注商店说明**：押注商店后端**零新增接口**，直接由 `T7-D2` 的 `GET /simple-shop/items?shopType=1` 与 `POST /simple-shop/buy`（body `{ id: 6, requestId }`）提供（商品 `id=6` 消耗 `1000` `craft_bet_point` 兑换 `20,000` 铜钱，Lv.41 门禁已在 `buySimpleShopItem` 内实现；`craft_bet_point` 来源于本卡赛季结算发放的押注积分，货币 ID 完全一致，经济闭环天然打通！）。

#### 13. 前端实现（竞猜主面板、助威领奖卡、入口与 `CC-03` 助威文案纠偏）

##### 13.1 API 封装 `apps/client/src/net/wave7-craft-bet-api.ts`（新建）

参考 `apps/client/src/net/wp13-api.ts` 顶部的请求封装方式（Grep `requestJson` / `apiFetch` / `fetch(` 于 `apps/client/src/net/` 找统一 http 客户端 helper，照抄其 import 与鉴权 header 处理，不要裸写不带 token 的 `fetch`）：
导出 `craftBetApi` 对象：
- `state: () => Promise<CraftBetStateResponse>`（调 `GET /craft-bet/state` 并用 `CraftBetStateResponseSchema.parse` 解析，失败抛出中文可读错误）；
- `submit: (input: CraftBetChoiceInput) => Promise<CraftBetSubmitResponse>`；
- `claimSeasonGift: (seasonKey: string) => Promise<CraftBetClaimSeasonGiftResponse>`（`requestId` 用 `makeRequestId()` 生成：`import { makeRequestId } from '../ui/panels/wp15/Wp15Shared';`（文件已核实名为 `Wp15Shared.tsx`，从 `apps/client/src/ui/panels/wp13/` 下引用路径为 `'../wp15/Wp15Shared'`，从 `apps/client/src/ui/wave7/` 下引用路径为 `'../panels/wp15/Wp15Shared'` —— 按所在文件位置算准相对路径；若 `makeRequestId` 未从该文件 export，直接自己写一个 4 行 `const makeReqId = () => 'cb_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 10);` 即可）；
- `matchReplay: (matchIndex: number, seasonKey?: string) => Promise<CraftBetMatchReplayResponse>`；
- `supportRewards: () => Promise<CraftSupportRewardListResponse>`；
- `claimSupportRewards: (input: CraftSupportRewardClaimRequest) => Promise<CraftSupportRewardClaimResponse>`；
- `supportReplay: (supportId: string) => Promise<CraftSupportRewardReplayResponse>`。

##### 13.2 竞猜主弹窗与入口卡片 `apps/client/src/ui/panels/wp13/CraftBetSection.tsx`（新建，单文件承载全部导出）

导出 3 个组件（避免多波次改同一个全局 store）：
1. `<CraftBetModal open onClose />`（props `{ open: boolean; onClose: () => void }`）：
   - 若 `!open` 返回 `null`；否则渲染 `<Wave7Dialog title="武道会押注" subtitle="每周一届·五轮免费竞猜·赛后按总得分排名发奖" testId="craft-bet-modal" onClose={onClose} wide>`；
   - 内部状态：`activeTab: 'bet' | 'shop'`（默认 `'bet'`），`selectedBetId: CraftBetId`（默认当前处于 `OPEN` 的第一轮，若全未开或全封盘默认 `1`），`orderedPicks: number[]`（排序题当前选中的 4 个有序 `choice` 数字数组），`scorePick: string`（比分题选中值如 `'3,0'`），`busy: boolean`，`toast: string | null`（操作反馈横幅，**禁止只用 `window.alert`**，显示在弹窗顶部绿色/红色横幅中并自动 4 秒淡出），`state: CraftBetStateResponse | null`；
   - 数据加载：`useEffect` 在 `open` 变为 true 时调 `craftBetApi.state()` 填充 `state`；切换 `selectedBetId` 时把当前轮次的 `myChoice` 解析回 `orderedPicks`（排序题 `parseInt` 数组）或 `scorePick`（比分题 CSV 字符串）回填到编辑器（方便玩家在已提交答案基础上改顺序再提交！）；本地每秒 `setNowTick` 刷新倒计时（只更新一个数字 tick state，不要每秒重拉接口！每隔 30 秒自动拉一次 `state()` 或窗口跨界时重拉）；
   - **弹窗内 3 个二级页签按钮**（`min-h-[44px]`）：「押注竞猜」（`data-testid="craft-bet-tab-bet"`）、「押注商店」（`data-testid="craft-bet-tab-shop"`）、「赛况与战报」（`data-testid="craft-bet-tab-matches"`）；
   - 顶部常驻信息条：押注积分余额 `押注积分：{state.betPointsBalance.toLocaleString('en-US')}`、本赛季状态（`未结算 · 已参与 {state.participantCount} 人` 或 `已结算 · 我的总分 {state.totalPoint} 分 · 第 {state.myRank ?? '-'} 名`）、右侧「规则说明」按钮（`data-testid="craft-bet-rules-btn"`，点击展开/收起规则文本框 `<pre>` 样式卡片显示 `state.rulesText` 原文 + 下方追加拍板排期与计分说明中文段落：「第 1 轮周一 17:00 开启、其余轮次每日 21:00 开启，均于次日 17:00 封盘；逾期未提交且参与过任一轮的玩家将由系统自动补选；排序题满分 16 分（集合 4 分 + 顺位 8 分 + 顺位全对额外 4 分），比分题 5 分，五题满分 69 分。所有赛果战报将在总决赛封盘后统一公开回放验证！」）；
   - 若 `!state.unlocked`（玩家等级 < 41）：仍然显示预览题干，但在提交按钮位置显示红色/金色提示「主公达到 Lv.41（等级＞40级）即可参与武道会押注，当前 Lv.{state.currentLevel}」并禁用提交按钮；
   - **「押注竞猜」页签**：
     - 5 轮横向切换条：按钮 `data-testid="craft-bet-round-tab-${betId}"`，文字如「第1轮·四强」「第2轮·阵型」「第3轮·武将」「第4轮·灵兽」「第5轮·比分」，按钮下方或角标显示状态小圆点（`OPEN` 金色闪烁、`CLOSED` 绿勾、`NOT_OPEN` 灰点）；
     - 当前轮信息卡（`data-testid="craft-bet-round-panel-${selectedBetId}"`）：`questionText`、`scopeNote`（小字灰色）、`extraTipText`（若存在）、窗口状态徽章与倒计时文本（用 `@js/shared` 的 `formatDurationHms`，或本地写 3 行格式化函数避免 import 额外依赖 —— 直接从 `@js/shared` 导入 `formatDurationHms`（§1.6 已在 `wave7-common.ts` 导出）即可）；
     - 候选池渲染（仅排序题）：`div` 网格 `grid grid-cols-2 sm:grid-cols-3 gap-2` 渲染 `round.candidates`，每个按钮 `min-h-[44px]`、`data-testid="craft-bet-cand-${betId}-${c.choice}"`，显示候选中文名 `c.label`；若 `orderedPicks.includes(c.choice)` 显示序号徽章「已选第{orderedPicks.indexOf(c.choice)+1}位」并高亮边框；
       - 点击未选候选：若 `orderedPicks.length >= 4` 设 toast 为 `state` 种子的 `texts.maxSelectFour`（文案「最多选取四个」），否则 `setOrderedPicks([...orderedPicks, c.choice])`；
       - 点击已选候选：从 `orderedPicks` 中移除该 `choice`；
     - 「我的排序」区（`data-testid="craft-bet-order-box"`）：4 个位置卡槽（第 1 名 / 第 2 名 / 第 3 名 / 第 4 名），每个已填槽显示候选中文名与三个小按钮（`min-h-[44px]`）：「上移」（`disabled` 当 index===0，`data-testid="craft-bet-move-up-${idx}"`）、「下移」（`disabled` 当 index===orderedPicks.length-1，`data-testid="craft-bet-move-down-${idx}"`）、「移除」（`data-testid="craft-bet-remove-${idx}"`）；相邻交换纯函数 `moveItem(arr, from, to)` 直接写在组件内方便单测；
     - 比分题渲染（`betId === 8`）：6 个大按钮 `data-testid="craft-bet-score-opt-${idx}"`，文字 `${pair[0]} : ${pair[1]}`，点击 `setScorePick(`${pair[0]},${pair[1]}`)`，选中态高亮；
     - 提交按钮：`data-testid="craft-bet-submit-btn"`，`disabled={busy || !state.unlocked || round.windowStatus !== 'OPEN'}`，`min-h-[44px]`；点击后组装 `betChoice`（排序题 `orderedPicks.join(',')` 且检查长度 === 4，不足弹 toast「请先选满 4 个答案并调整顺序」；比分题用 `scorePick`），调 `craftBetApi.submit({ betId: selectedBetId, betChoice })`，成功后 toast 显示返回的 `message` 并重新拉 `craftBetApi.state()`；
     - **已封盘结果区**（当 `round.correctChoice !== null` 时显示，`data-testid="craft-bet-result-box"`）：
       - 把 `round.correctChoice.split(',').map(Number)` 映射为中文标签列表（辅助函数 `formatChoiceLabels(csv, round)`：按 `round.candidates.find(c => c.choice === Number(token))?.label ?? token` 映射；对比分题把 `'3,0'` 转成 `'3 : 0'`）：显示「正确答案：第1名 XX → 第2名 XX → 第3名 XX → 第4名 XX」（或比分「正确答案比分：3 : 0」）；
       - 显示「我的答案：…」（若 `round.myChoice` 为 null 且窗口已封盘则显示「未提交（系统将按规则补选或未参与该题）」，若已有代选 `round.myChoice` 且 `isAuto` 为 true 显示「（系统代选）」）；
       - 显示得分文案 `formatOriginalText(state 对应 roundScoreFmt? 用后端没有直接给 fmt，直接格式化：'第' + (round.roundIndex + 1) + '轮题共获得' + round.myPoint + '分。'`，加外层括注来源 `texts 33122`，或把 `texts.roundScoreFmt` 通过 `rulesText`? 更干净：前端直接写 `` `第${round.roundIndex + 1}轮题共获得${round.myPoint}分。` `` —— 与 `texts 33122`「第{0}轮题共获得{1}分。」模板生成结果逐字相等！），`data-testid="craft-bet-my-point"`；
   - **「押注商店」页签**（`activeTab === 'shop'`）：
     - 直接 `import { SimpleShopSection } from '../../wave7/SimpleShopSection';`（本文件在 `ui/panels/wp13/` 下，到 `ui/wave7/` 的相对路径就是 `../../wave7/SimpleShopSection`），渲染 `<SimpleShopSection shopType={1} />` 并在上方加一行说明：「使用赛季结算获得的押注积分兑换奖励（消耗 1,000 押注积分兑换铜钱 ×20,000，可重复兑换）。」；购买后自动重新拉一次 `state()` 刷新顶部押注积分余额（可给 `SimpleShopSection` 包一层 `onClick` 冒泡监听或简单加「购买后点此刷新余额」小按钮 `data-testid="craft-bet-refresh-balance-btn"`，简单可靠）。
   - **「赛况与战报」页签**（`activeTab === 'matches'`）：
     - 顶部显示赛季总榜（`state.topRanks` 非空时渲染前 20 名表格：名次 / 玩家昵称 / 总得分（保留 `isMe` 高亮「（我）」），为空时显示「全部五轮押注封盘后公布总排名榜」）；
     - 赛季排名奖励预览表（折叠展示 `state.rankBonusTable` 1..15 名：「第 X 名：押注积分 Y + Z 礼包」）；
     - 我的赛季奖励卡（`state.mySeasonGift` 非空时）：显示 `giftText` 与「结算已发放押注积分：{betPointsGranted}」，若 `canClaim` 显示「领取排名礼包」按钮（`data-testid="craft-bet-claim-gift-btn"`，`min-h-[44px]`），点击调 `craftBetApi.claimSeasonGift(state.seasonKey)`，把返回的 `rewardLabels` 拼成 toast 弹出，然后重新拉 `state()`；
     - 16 场淘汰赛列表（`state.matches`）：每行 `data-testid="craft-bet-match-row-${m.matchIndex}"`，显示 `[{m.stageLabel}] {m.contestantAName} VS {m.contestantBName}`；若 `m.revealed` 追加 `胜者：{winnerName}` 与 `比分：{m.scoreText}` 和「观看回放」按钮（`data-testid="craft-bet-replay-btn-${m.matchIndex}"`，`min-h-[44px]`）：
       - 点击「观看回放」调 `craftBetApi.matchReplay(m.matchIndex, state.seasonKey)` 拿到 `reports`（`unknown[]`），若 `reports.length > 1`（BO5）弹出小对话框或行内展开「第1局」「第2局」…按钮让用户选择第几局（`data-testid="craft-bet-subgame-btn-${m.matchIndex}-${idx}"`），选定后用 `BattleReportSchema.parse(reports[idx])`（`BattleReportSchema` 从 `@js/shared` 导入）得到强类型战报 `report`，调用现成的 `openReportReplay(report, { won: report.summary.winnerSide === 'PLAYER', title: ..., opponentName: '武道会对手', source: 'wp13', chapterName: '武道会押注赛况' })`（从 `'../wp15/Wp15Shared'` 导入 `openReportReplay`）直接播放 3D 战斗回放！

2. `<CraftBetEntrySection />`（无 props，供嵌入 `Wp13CrossServerSection.tsx` 跨服争霸区块）：
   - 渲染一张紧凑卡片（`data-testid="craft-bet-entry-card"`）：标题「武道会押注 · 免费竞猜」、副标题「猜四强、猜阵型、猜武将、猜灵兽首回合技能与决赛比分，赢押注积分与高级符石！」、两个并排按钮（`min-h-[44px]`）：「进入武道会押注」（`data-testid="craft-bet-open-btn"`，点击 `setOpen(true)`）和「查看助威获胜奖励」（滚动定位或直接展开助威领奖卡，简单起见就是打开竞猜弹窗并在助威卡自身提供展开按钮，避免跨组件 DOM id 耦合）；
   - 内部维护 `const [open, setOpen] = useState(false)` 并渲染 `<CraftBetModal open={open} onClose={() => setOpen(false)} />`。

3. `<CraftBetStandaloneLauncher />`（导出给 `Wave7dDockButtons.tsx` 调用）：
   - 渲染一个 `min-h-[44px]` 按钮「武道会押注」（`data-testid="craft-bet-dock-launcher-btn"`），内部自带 `open` state 渲染 `<CraftBetModal />`。把它加到 `T7-D2` 的 `Wave7dDockButtons.tsx` 返回值里作为第三个按钮（若 `T7-D2` 的 `Wave7dDockButtons` 结构是 `<>...</>` 就直接放内部并列位置），实现「菜单抽屉随时可打开武道会押注」的兜底入口。

##### 13.3 助威获胜奖励卡 `apps/client/src/ui/panels/wp13/CraftSupportRewardCard.tsx`（新建）

- Props：`{ seasonKeyHint?: string }`（可选，默认不用传，组件自己拉接口）；
- 导出组件 `export function CraftSupportRewardCard()`：
  - 挂载时与每 15 秒轮询调 `craftBetApi.supportRewards()`（只在该卡片可见于页面时轮询，或在按钮点击「刷新奖励状态」手动拉 + 初始挂载拉一次即可，避免过多请求 —— 采用「挂载拉一次 + 提供『刷新状态』按钮手动拉」最清爽）；
  - 顶部显示 `summaryText` 与「一键领取获胜奖励（{claimableCount}）」按钮（`data-testid="craft-support-claim-all-btn"`，`disabled={busy || claimableCount === 0}`，`min-h-[44px]`）与「刷新」按钮（`data-testid="craft-support-refresh-btn"`）；
  - 列表最多显示前 10 条（`items.slice(0, 10)`）：每行 `data-testid="craft-support-item-${item.supportId}"` 显示「第 {item.turn + 1} 回合 · 支持 {item.targetName}」、奖励预览 `item.rewardPreviewText`、状态标签 `item.statusLabel`；若 `item.canClaim` 显示单条「领取」按钮（`data-testid="craft-support-claim-btn-${item.supportId}"`）；若 `item.roundSettled` 显示「回放本轮验证赛」按钮（`data-testid="craft-support-replay-btn-${item.supportId}"`）；
  - 点击「领取」/「一键领取」调 `craftBetApi.claimSupportRewards({ requestId: 生成新ID, claimAll: true })`（或 `{ requestId, supportIds: [item.supportId] }`），成功后弹出中文奖励横幅显示 `message` 与 `rewardLabels.join('、')`（例如「助威获胜奖励领取成功！铜钱 ×20,000、金钻 ×10」）并重新拉 `supportRewards()`；领取成功后调用 `void usePlayerStore.getState().fetchState({ silent: true });`（`fetchState` 支持 `{ silent: true }` 已在 `stores/player-store.ts` 实证存在；在 `CraftSupportRewardCard.tsx`（位于 `ui/panels/wp13/`）顶部添加 `import { usePlayerStore } from '../../../stores/player-store';`），让主城顶部铜钱与资源数字立即刷新。
  - 点击「回放本轮验证赛」调 `craftBetApi.supportReplay(item.supportId)`，`BattleReportSchema.parse(res.report)` 后调 `openReportReplay(parsed, { won: parsed.summary.winnerSide === 'PLAYER', title: '争霸助威 · 支持选手验证赛', opponentName: item.targetName, source: 'wp13', chapterName: '跨服争霸助威' })` 播放 3D 回放。

##### 13.4 挂载到 `Wp13CrossServerSection.tsx` 与 `Wave7dDockButtons.tsx`（精确位置与插入行）

1. 在 `apps/client/src/ui/panels/wp13/Wp13CrossServerSection.tsx`：
   - 顶部 import 区追加 2 行：
     ```tsx
     import { CraftBetEntrySection } from './CraftBetSection';
     import { CraftSupportRewardCard } from './CraftSupportRewardCard';
     ```
   - 找到渲染 `craft` 区块的位置（前面调研已确认：`Wp13SectionTitle` `title="跨服争霸赛 & 助威"` 在 **L490–491** 行，`{(craft.mySupports ?? []).slice(0, 6).map((support) => (` 在 **L604** 行）：
     - 在 L604 的 `{(craft.mySupports ?? []).slice(0, 6).map(...)}` 所在容器块**结束之后**（即我的助威记录渲染列表闭合标签后、`supportRank` 列表前，或 `craft.times.map` 之前的空白行 —— 用 Read 读 L600–635 确定 JSX 树边界），插入 2 行独立 JSX（不包裹修改原有 `craft` 条件分支以外的内容，确保 `craft` 非 null 的分支内渲染）：
       ```tsx
       <CraftSupportRewardCard />
       <CraftBetEntrySection />
       ```
       （若这两行落在 `craft ? (...)` 条件渲染块内最好；若 `craft` 为 null 加载中则不显示，不影响加载流程。）

2. 在 `apps/client/src/ui/wave7/Wave7dDockButtons.tsx`（`T7-D2` 已创建）：
   - 顶部 import `import { CraftBetStandaloneLauncher } from '../panels/wp13/CraftBetSection';`（若 `Wave7dDockButtons.tsx` 位于 `ui/wave7/`，到 `ui/panels/wp13/` 的路径正是 `'../panels/wp13/CraftBetSection'`）；
   - 在组件返回的 Fragment 内原有按钮下方加一行 `<CraftBetStandaloneLauncher />`（不要改动 `T7-D2` 原有按钮的 `data-testid` 与点击行为）。

##### 13.5 `CC-03` 助威文案纠偏：`Wp13CrossServerSection.tsx` 中 5 处 `bonusRate` 误读展示全部修正（API 字段不删）

- **契约依据**：`CC-03`（见 §0.5）。`CraftSupportUI.cs:100` 铁证 `bonus / 10000` 的单位是「万钱币」（2 万钱币 = 20,000 铜钱），不是「+2.0% 属性加成」。`p9_wp13_craft_supports` 与 `Wp13CraftSupportRecord` 本就返回 `moneyBonus` 与 `diamondBonus`（`craftSupportRecordView` L5984–5985 已证实返回这两个字段），`bonusRate` 字段保留在 API 与类型中不动，**只改 UI 文案显示**。
- 先执行 `pnpm --filter @js/client exec vitest run --maxWorkers=10` 或 Grep 检查 `apps/client/src/__tests__/` 中是否有测试断言 `加成 +` / `bonusRate.toFixed`：若有按 `CC-03` 同步把断言更新为「万钱币」文案并加注释 `// 契约变更 CC-03：原断言 WP13 早期误读 bonusRate 为加成百分比 → 原版 texts 20738/20740 助威获胜奖励文案`。
- **5 处精确修改清单**（改前先 Read 确认行内容一致，下面给出精确 `old` 子串与 `new` 子串，Edit 工具逐处替换）：

  | # | 位置（当前行号） | `old`（精确匹配文本） | `new`（替换后文本） | 说明 |
  | --- | --- | --- | --- | --- |
  | 1 | L300 附近（助威成功 toast message） | ``message: `第 ${response.support.turn + 1} 回合助威 ${response.support.targetName} · 加成 +${response.support.bonusRate.toFixed(1)}%`,`` | ``message: `第 ${response.support.turn + 1} 回合助威 ${response.support.targetName} · 支持成功，获胜奖励 ${Math.floor(response.support.moneyBonus / 10000)}万钱币`,`` | 用真实 `moneyBonus` 转万钱币；完整提示语再拼 `texts 20738` 含义：可写成 `` `支持成功。如果您支持的选手获胜，您将获得支持奖励（${Math.floor(response.support.moneyBonus / 10000)}万钱币 + 金钻 ${response.support.diamondBonus}）。` ``（**推荐这一版**，直接体现原版规则文案！） |
  | 2 | L507 附近（助威预览文案） | ``: `阶段 ${context.status} · 预览加成 +${context.bonusRate.toFixed(1)}%`}`` | ``: `阶段 ${context.status} · 预览获胜奖励约 ${Number(context.bonusRate.toFixed(1))}万钱币`}`` | 此处上下文变量若名为 `context`（先 Read L495–510 确认变量名，若不是 `context` 替换为实际变量名），`bonusRate` 数值本身就是万钱币数，去掉「加成 +%」换成「万钱币」即恢复物理真义 |
  | 3 | L599–602 整块（`lastCraftSupport` 本次助威展示） | `本次助威：{lastCraftSupport.targetName}` 与下一行 `{lastCraftSupport.targetPlayerId} · +{lastCraftSupport.bonusRate.toFixed(1)}%` | 合并为单行：``本次助威：{lastCraftSupport.targetName} · 获胜奖励 {Math.floor(lastCraftSupport.moneyBonus / 10000)}万钱币 + 金钻 {lastCraftSupport.diamondBonus}`` | 去掉裸显的内部 `targetPlayerId` 字符串 ID，改显真实铜钱与金钻奖励 |
  | 4 | L604–609 整块（`craft.mySupports` 历史助威行） | 原 4 行 `<div key={support.id} ...>回合 {support.turn + 1} · {support.targetName} · +{support.bonusRate.toFixed(1)}% · {formatDateTime(support.supportedAt)}</div>`（Read 确认原 JSX 结构） | 保留外层 `<div key={support.id} className="text-[11px] text-mist-400">`，内部文本改为 ``回合 {support.turn + 1} · {support.targetName} · 获胜奖励 {Math.floor(support.moneyBonus / 10000)}万钱币 · {formatDateTime(support.supportedAt)}`` | 消除 `+%` 误导 |
  | 5 | L620 附近（`craft.supportRank` 助威人气榜条目） | `+{entry.bonusRate.toFixed(1)}% · {entry.supportCount} 次助威` | `支持热度 {Number(entry.bonusRate.toFixed(1)).toLocaleString('en-US')} · {entry.supportCount} 次助威` | 该处是**全服助威人气排行榜**聚合条目（非本人某笔可领奖金），显示「支持热度」最准确，不再是属性百分比 |

- **修改后全文自检**：在 `Wp13CrossServerSection.tsx` 中 Grep `加成 +` 必须为 **0 处**；Grep `bonusRate` 在 JSX/模板字符串显示中不得再带 `%` 号（`bonusRate` 字段本身允许继续存在于类型和 API 中，但若 5 处全改完后该文件已无任何 `bonusRate` 引用，也无需刻意保留未使用的变量引用 —— 若 ESLint 报 `context.bonusRate` 等属性读取残留就删干净，只要**后端 API 与 `Wp13CraftSupportRecord` Schema 中的 `bonusRate` 字段保留**即可满足 `CC-03` 的「API 不删字段」承诺！）。

#### 14. 隔离声明与跨卡边界（红线）

1. **与 WP13 现有争霸助威隔离**：不修改 `supportCraftPlayer` 的扣费/免费行为、回合限制、幂等逻辑与返回字段；不修改 `craftSupportRecordView` 的返回结构；玩家原有的 `p9_wp13_craft_supports` 历史助威记录在本卡上线后同样能按本规则参与结算（只要回合已结束且未在 `wave7_craft_support_reward_claims` 结算过）。
2. **与 WP15 切磋战报 / 战报分享隔离**：模拟赛战报只保存在 `wave7_craft_bet_matches.reports_json` 与内存回放流中，**不写入 `battle_replays` 表、不占玩家的战报存储名额、不生成分享 token、不发聊天消息**（避免 16 场 × 全服玩家模拟污染全服战报列表！）。
3. **与 `T7-D2` 商店和经济隔离**：押注积分 `craft_bet_point`（`treasure_type=79`）由 `applyRewards` 正常入账 `wp7_player_currencies`，购买商店走 `T7-D2` 的 `POST /simple-shop/buy`（内部扣 `craft_bet_point`），两套账本同源一致；本卡绝不修改 `ladder_gift` 神赐逻辑。
4. **与 WP13 `craft` 阵容锁定期隔离**：模拟锦标赛用的是冻结在比赛生成时刻的构造阵容快照（存进 `wave7_craft_bet_matches`），玩家后续换装或升级不影响已模拟赛果，确保全服公平一致。

#### 15. 先红后绿测试清单（严格先写测试跑出 RED，再实现代码转 GREEN）

##### 15.1 共享公式测试 `packages/shared/src/__tests__/wave7-craft-bet.test.ts`
> 目录惯例按 `part_01` §0.3 说明：先看 `packages/shared/src` 下现有测试目录（若 shared 测试放在 `src/__tests__/` 就放这里，否则随现有目录）。

1. `craftBetSeasonKey 与 craftBetSeasonStartMs 往返精确一致（周一为界）`：
   - 构造 UTC+8 周一 `2027-01-04 00:00:00`（计算对应 epoch ms：用 `Date.parse('2027-01-03T16:00:00.000Z')`）→ `craftBetSeasonKey(ms)` 为 `'2027-01-04'`，`craftBetSeasonStartMs('2027-01-04') === ms`；
   - 周日边界：UTC+8 周日 `2027-01-10 23:59:59`（`Date.parse('2027-01-10T15:59:59.000Z')`）仍属于 `'2027-01-04'`；下一秒 UTC+8 周一 `2027-01-11 00:00:00` 变为 `'2027-01-11'`。
2. `5 轮押注窗口起止时间精确匹配原表小时（第 1 轮 17:00~次日 17:00，其余 21:00~次日 17:00）`：
   - 传入 `timeRules = [{ betId: 1, startHour: 17, endHour: 17 }, { betId: 4, startHour: 21, endHour: 17 }, { betId: 5, ... }, { betId: 6, ... }, { betId: 8, ... }]`，`seasonKey = '2027-01-04'`：
   - 第 1 轮 `windowEndMs - windowStartMs === 24 * 3_600_000`（24 小时），开启为周一 17:00、封盘为周二 17:00；第 2 轮 `windowEndMs - windowStartMs === 20 * 3_600_000`（20 小时），周二 21:00 ~ 周三 17:00；第 5 轮周五 21:00 ~ 周六 17:00；相邻窗口互不重叠（第 1 轮 `endMs` 周二 17:00 < 第 2 轮 `startMs` 周二 21:00）。
3. `窗口状态左闭右开边界（开启前 1ms 为 NOT_OPEN，开启瞬间 OPEN，封盘前 1ms OPEN，封盘整点 CLOSED）`：对第 1 轮分别断言四个精确时间点的 `getCraftBetWindowState` 结果。
4. `validateCraftBetSubmission 校验数量/重复/非候选/比分合法性`：
   - 排序题传 `'3,1,7'`（3 个）→ `ok: false`；传 `'3,3,7,9'`（重复）→ `ok: false`；传 `'3,1,7,99'`（`99` 不在 `validChoices`）→ `ok: false`；传 `'1,4,5,8'` 合法 → `ok: true, normalizedChoice: '1,4,5,8'`；
   - 比分题传 `'3,0'` → `ok: true`；传 `'3,4'`、`'4,3'`、`'1,1'` → 全部 `ok: false`（只有 6 个合法比分可选）。
5. `scoreCraftBetAnswer 原版计分公式精确断言（含防误用 hitCount 陷阱用例）`：
   - `P='1,2,3,4', C='1,2,3,4'` → `{ point: 16, hitCount: 4, exactPos: 4, extraPoint: 4 }`；
   - `C='1,2,3,4', P='2,1,4,3'`（集合全对但顺序两两互换，`exactPos=0`）→ **`point` 必须为 `4`（`extraPoint` 为 0，绝不能是 8 或 12）**；
   - `C='1,2,3,4', P='1,2,4,3'`（前两个位置对，`hitCount=4, exactPos=2`）→ `point = 4 + 4 + 1 = 9`；
   - `C='1,2,3,4', P='1,2,3,9'`（3 个位置精确对且第 4 个不在答案集合）→ `hitCount=3, exactPos=3, extraPoint=2, point = 11`；
   - 比分题 `scoreCraftBetAnswer(8, '3,2', '3,2').point === 5`、`scoreCraftBetAnswer(8, '2,3', '3,2').point === 0`。
6. `autoPickCraftBetChoice 确定性与合法性`：同参数调用两次结果字符串完全相等；生成排序题答案必为 4 个不重复合法候选；生成 200 个不同 `memberId` 的比分答案**每一个**都通过 `validateCraftBetSubmission` 校验为 `ok: true`。
7. `computeBetPointsForRank 押注积分随名次递减且消费 top/adjust 与人数`：
   - 传入原表 15 行 `betPointParams`（用附录种子值）：`rank 1` 结果严格大于 `rank 2`，`rank 2 > rank 3` … `rank 14 > rank 15`（单调递减）；
   - 同样 `rank 1` 下 `participantCount = 50` 的结果大于 `participantCount = 1` 的结果（人数因子生效）；`finalRank = 16` 时等于 `consolationBetPoints`（50）。

##### 15.2 服务端竞猜测试 `apps/server/src/__tests__/wave7-craft-bet.test.ts`

> 测试基建参照 `apps/server/src/__tests__/wp13-guild-nation.e2e.test.ts` 或 `wp4-formations.test.ts` 的 `createTestApp` / 测试上下文创建方式（Grep 现有 WP4/WP11 测试头部 30 行，复用项目标准的内存 SQLite 测试 app 启动器与 `authToken` 获取 helper；通过自定义时钟或 `nowMsOverride` / 可变 `let nowMs` 注入控制时间）。

1. **`16 人锦标赛模拟器确定性与赛果结构完整**：
   - 用 `simulateCraftBetTournament` 跑两次相同输入：`expect(JSON.stringify(sim1)).toBe(JSON.stringify(sim2))`；
   - `contestants.length === 16` 且 `contestantId` 集合恰为 `1..16`；`matches.length === 16`（索引 0..15 完整）；`topFourContestantIds` 长度为 4 且无重复；
   - `finalScorePair` 排序后最大值恒为 3，且 `${winA},${winB}` 属于 `['3,0','3,1','3,2','2,3','1,3','0,3']` 之一；总决赛 `FINAL` 行的 `reports.length` 在 `3..5` 之间（BO5 至少 3 局最多 5 局）且最后累计胜者胜场为 3；
   - 所有 `betId` 的 `answers` 都通过 `validateCraftBetSubmission` 自校验 `ok: true`；`spiritFirstRoundCounts` 的总计数之和 `> 0`（证明半决赛/季军赛/决赛所有小局第 1 回合确实释放了候选灵兽技能，统计不是空表全 0！）。
2. **`押注窗口拦截与 Lv.41 门禁**：
   - Lv.40 玩家在窗口开启时 POST `/craft-bet/submit` → HTTP **403** `error.code === 'PREREQUISITE_NOT_MET'`（或响应包装器对应的错误字段名，与现有 e2e 测试读取错误码的写法一致）；
   - Lv.41 玩家在窗口开启前（`nowMs = windowStartMs - 1`）提交 → HTTP **409**，且玩家铜钱/元宝/押注积分余额均不变；
   - 窗口开启瞬间（`windowStartMs`）提交 → HTTP **200** 成功，且返回 `message` 不含英文内部字段；
   - 提交 `'1,2,3'`（数量不足）、`'1,1,2,3'`（重复）→ HTTP **400**；
   - 同一玩家在窗口内再次提交不同顺序答案 → HTTP **200**，数据库 `wave7_craft_bet_entries` 该 `(season_key, bet_id, member_id)` 仍只有 **1 行**（覆盖而非新增），`is_auto` 为 `0`。
3. **`窗口 OPEN 时接口响应绝不泄露正确答案，封盘后才下发正确答案与个人得分**：
   - 在第 1 轮窗口 OPEN 期间 GET `/craft-bet/state`：断言第 1 轮 `correctChoice === null` 且 `myPoint === null`；把响应 JSON 字符串 `JSON.stringify(res)` 中 `correctChoice` 字段全为 null；
   - 推进时钟到第 1 轮 `windowEndMs`（整点）：POST `/craft-bet/submit` 提交任意答案 → 断言 HTTP **409** `CONFLICT`（`17:00:00.000` 已封盘！）；GET `/craft-bet/state` → 第 1 轮 `correctChoice` 为非空字符串，`myPoint` 为 `0..16` 的整数。
4. **`总决赛封盘后触发统一排名结算：押注积分实时入账、逾期玩家自动代选、实物礼包领取与防重**：
   - 准备 2 个 Lv.45 测试玩家 A、B：A 手动提交 5 题，B 只手动提交第 1 题（其余 4 题故意不交）；
   - 把时钟推进到第 5 轮 `windowEndMs + 1000`：调 GET `/craft-bet/state` 触发惰性结算；
   - 断言：
     - `seasonSettled === true`；`wave7_craft_bet_season_settlements` 恰好有 **2 行**（B 也被代选参赛了），而从未参与的第三个 Lv.45 玩家 C **不在结算表中**（没有参与的人不被代选空投）；
     - B 的 `wave7_craft_bet_entries` 总条数为 **5 条**，其中 4 条 `is_auto === 1`、1 条 `is_auto === 0`；
     - 排名靠前的玩家（`finalRank <= 15`）的 `craft_bet_point`（`79`）余额**严格大于 0**（例如第 1 名约 3900+ 押注积分），`bet_points_granted` 字段与 `wp7` 货币余额一致；
     - 进入前 15 名的玩家 `mySeasonGift.canClaim === true`；调用 `POST /craft-bet/claim-season-gift` → HTTP 200 `claimed: true, alreadyClaimed: false`；查 `p9_wp10_player_runes`（或 `repos.wp10.runes` 列表）断言新增符石实例的 `templateId`（`idrune_template`）**恰好等于**该名次 `betBonusRows` 中的 `param0`（如第 1 名为 `45`、数量为 `2` 枚），**证明是精确指定模板符石而非随机模板**！同时金钻余额增加对应 `param1`；
     - 再次 POST 领取同一赛季礼包 → HTTP 200 `alreadyClaimed: true`，符石数量与金钻余额**不再增加**；
   - 再用第 1 名获得的押注积分去调 `T7-D2` 的 `POST /simple-shop/buy`（`body: { id: 6, requestId: ... }`）购买押注商店 `id=6` 商品（1000 押注积分换 20,000 铜钱）→ HTTP 200，押注积分减少 1000、铜钱增加 20000！**完整打通「竞猜赢积分 → 押注商店消费」经济闭环**！
5. **`比赛战报回放公开时点门禁**：
   - 第 5 轮窗口未结束时 GET `/craft-bet/matches/0/replay` → HTTP **409**（防止提前看比赛剧透其他题）；`state.matches` 中 `revealed` 全为 false、`winnerContestantId` 全为 null；
   - 第 5 轮窗口结束后 GET `/craft-bet/matches/15/replay` → HTTP **200**，`reports` 长度在 `3..5` 之间，每个元素通过 `BattleReportSchema.safeParse` 校验 `success === true`（战报完全合法可直接 3D 回放）。
6. **`PG 方言冒烟 / 备份排除验证**（本地 SQLite 主跑 + PG16 环境变量切换时全绿）：
   - 断言 5 张新表均不在备份导出结果 `tables` 键集合内（调备份导出接口或 `listBackupTables` 相关测试断言方式），跑 `backup-coverage.test.ts` 通过。

##### 15.3 助威奖励测试 `apps/server/src/__tests__/wave7-craft-support-reward.test.ts`

1. **`isSupportRoundSettledForSchedule` 纯函数边界**：`{status:6,turn:0}` 在 `{status:6,turn:0}` 下为 false、在 `{status:6,turn:1}` 下为 true、在 `{status:12,turn:0}` 下为 true；`{status:12,turn:2}` 在 `{status:6,turn:4}` 下为 false、在 `{status:12,turn:3}` 下为 true。
2. **`助威免费与记录写入兼容**：调用 WP13 现有助威接口（或直接调 `supportCraftPlayer`，通过前置条件让玩家到达可助威阶段 `status=6` 并给足上阵与报名目标），断言助威后 `p9_wp13_craft_supports` 产生 1 行且玩家铜钱未减少（原逻辑免费），原 `/wp13/craft` 接口返回的 `bonusRate` 字段仍然存在。
3. **`回合未结束时助威奖励不结算不可领**：在刚完成助威的同一 `turn`（`status=6, turn=0`）下调用 `GET /craft-bet/support-rewards`：断言该记录 `roundSettled: false`、`won: null`、`canClaim: false`，`claimableCount` 为 `0`；`POST /craft-bet/support-rewards/claim` 返回 `claimedCount: 0`、铜钱金钻不变。
4. **`回合推进后惰性结算，若胜则按原值发放 money_bonus 铜钱与 diamond_bonus 金钻且防重领`：
   - 构造确定获胜的场景：把被支持的目标账号（另一个测试玩家）阵容配成极强高等级武将（或直接把验证赛对手挑弱时断言 `won` 的布尔值与实际发放一致 —— 最稳断言方式：**分支无关的精确一致性断言**：先读取 `support-rewards` 返回的 `item.won`，若 `item.won === true` 断言 `canClaim` 为 true、记录 `moneyBonus` 等于 `p9_wp13_craft_supports.money_bonus` 原值，点击领取后断言玩家 `copper` **增加 `moneyBonus` 原值**（例如 20000 而不是 2！）、`diamond` 增加 `diamondBonus`；再次领取断言 `totalMoneyGranted === 0` 且铜钱不再增加；若 `item.won === false` 断言 `canClaim === false`、领取返回 `claimedCount: 0` 铜钱不变）。同时**写一个可控胜负的单测**：通过 mock/stub 或在测试中构造支持方 5 个 150 级高属性武将 vs 1 级弱对手（调整 `craft-bet-simulator` 或 `wave7-craft-support-reward` 的验证赛函数签名允许注入 `battleRunner?: typeof simulateBattle` 可选依赖，单测注入固定返回 `winnerSide: 'PLAYER'` 的假战报以 100% 稳定复现「胜」分支，注入 `'ENEMY'` 复现「负」分支 —— **把 `runVerifyBattle` 设为模块内可替换或通过 options 参数注入 `simulate?: typeof simulateBattle` 默认 `simulateBattle`**，这样测试 100% 确定性，不靠运气赌真实战斗结果！）；
   - 在「胜」分支：断言玩家 `copper` 精确增加 `money_bonus`（如 20000），`diamond` 增加 `diamond_bonus`（如 10）；领取后再次调用 `claim` 返回 `claimedCount: 0`，铜钱分毫未加；
   - 在「负」分支：断言 `won === false, canClaim === false`，调用领取 `claimedCount: 0`，铜钱与金钻分毫未加；
   - 越权测试：玩家 A 拿着玩家 B 的已获胜未领取 `supportId` 调 `claim`（传 `supportIds: [B的支持ID]`）→ A 的铜钱金钻**不增加**，B 的记录仍保持 `claimed: 0` 未被误核销！
5. **`助威回放接口返回合法战报且保护隐私**：本人调 `GET /craft-bet/support-rewards/:supportId/replay` 返回 200 且 `BattleReportSchema.safeParse(res.report).success` 为 true；他人调该 `supportId` 返回 404 `NOT_FOUND`。

##### 15.4 前端测试 `apps/client/src/__tests__/wave7-craft-bet-ui.test.tsx`

> 运行方式 `pnpm --filter @js/client exec vitest run --maxWorkers=10 src/__tests__/wave7-craft-bet-ui.test.tsx`；使用项目现有 `@testing-library/react` `render` / `fireEvent` / `screen` 或 `renderToStaticMarkup` + mock fetch（参考 `apps/client/src/__tests__` 中现有的 WP13/面板 UI 测试写法，若用 `renderToStaticMarkup` 则通过传入 mock 初始 props 或 mock `craftBetApi` 模块用 `vi.mock` 实现，**禁止对源码字符串做 `readFileSync` 断言** —— 除了 `CC-03` 验证旧文件替换可使用 `render` 渲染结果断言不含「加成 +」）。

1. **`武道会押注弹窗全流程交互与中文渲染**：
   - mock `craftBetApi.state` 返回一份构造的 `CraftBetStateResponse`（第 1 轮 `OPEN`、16 名中文候选 `选手甲/乙...`、其余 `NOT_OPEN`）；
   - 渲染 `<CraftBetModal open onClose={fn} />`，断言出现题干文本「竞猜本次武道会的四强选手」；选中 5 个候选时 toast 提示「最多选取四个」，`orderedPicks` 最多 4 个；
   - 点第 1、2 个候选后用「上移/下移」按钮调整顺序，`craft-bet-order-box` 文本顺序与点击顺序一致；点「提交押注」（`craft-bet-submit-btn`）断言 mock `submit` 以正确 CSV 顺序字符串（如 `'2,1,...'`）被调用，且页面展示「押注提交成功」提示；
   - 模拟 `round.correctChoice` 非空（已封盘）渲染时，断言页面展示的是候选中文名（如「选手丙」）而**不裸显数字逗号串**（`screen.queryByText(/\d+,\d+,\d+/)` 为 null），且显示「第1轮题共获得X分。」格式文案。
2. **`押注商店页签复用组件与余额显示**：
   - 切到「押注商店」页签（`craft-bet-tab-shop`）断言渲染出 `shopType=1` 的商品列表内容（mock `SimpleShopSection` 或 mock `/simple-shop/items?shopType=1` 响应），文案含「押注积分」而不含 `craft_bet_point`。
3. **`助威文案纠偏（CC-03）与助威领奖卡`：
   - 渲染 `CraftSupportRewardCard`（mock `supportRewards` 返回 1 条获胜可领与 1 条惜败记录）：断言显示「万钱币」与「铜钱」字样，且**整个渲染结果 HTML/文本中不包含「加成 +」也不包含 `%` 紧跟数字的误导文案**；点击「一键领取」调用 mock `claimSupportRewards` 并展示返回的奖励明细。
   - 若项目允许对 `Wp13CrossServerSection` 做组件级渲染（传 `initialTeamfight`/`initialCraft` mock 对象），直接渲染 `<Wp13CrossServerSection initialTeamfight={...} initialCraft={...} />` 断言渲染文本中**不含「加成 +」**且包含「万钱币」；若不便构造完整 `initialTeamfight` 复杂对象，则用 `Grep` 检查源码确认 5 处全部无 `%` 百分比展示，并在 PR 描述附上 Grep 结果。

#### 16. 按序执行 Step Checklist（执行 agent 逐项打勾推进，不得跳步）

> **工作目录**：所有命令在 `E:\google\workspace\js\worktrees\phase-7d` 根目录执行（PowerShell 7）。前置条件：`T7-00-01` 底座文件与本卡依赖的 `T7-D2`（商店模块）已在本分支落盘，`pnpm install --frozen-lockfile` 已执行。

- [ ] **Step 1（种子生成与核对）**：
  - 按附录 A 保存 `scripts/extract/emit-wave7-seeds.mjs`（若已在前面任务卡保存则跳过保存），运行：
    `node scripts/extract/emit-wave7-seeds.mjs --only=wave7-craft-bet.json`
  - 断言文件存在：`Test-Path data/tables/seed/wave7-craft-bet.json` 输出 `True`；用 `Get-Content data/tables/seed/wave7-craft-bet.json -Raw | ConvertFrom-Json` 检查 `enabledBetIds` 为 5 项、`betBonusRows` 30 项、`craftSupportBonusRows` 45 项。
- [ ] **Step 2（先写 shared 公式与契约测试，跑出 RED）**：
  - 写 `packages/shared/src/schemas/wave7-craft-bet.schema.ts` 空壳或不写，先写 `packages/shared/src/__tests__/wave7-craft-bet.test.ts` 的 §15.1 全部 7 个用例；
  - 运行：`pnpm --filter @js/shared exec vitest run --maxWorkers=10 src/__tests__/wave7-craft-bet.test.ts` → **预期失败（模块不存在，RED）**。
- [ ] **Step 3（实现共享纯公式转 GREEN）**：
  - 落盘 §6 的 `packages/shared/src/formulas/wave7-craft-bet.ts` 完整代码，并在 `packages/shared/src/index.ts` 追加导出（schema 也一并落盘 §5 + §9.2 代码并导出）；
  - 重跑 Step 2 测试命令 → **预期全部 PASS（GREEN）**；再跑 shared 全量 `pnpm --filter @js/shared exec vitest run --maxWorkers=10` 与 `pnpm --filter @js/shared exec tsc -p tsconfig.json --noEmit` 全绿。
- [ ] **Step 4（落库 Schema 与服务端失败测试 RED）**：
  - 落盘 `apps/server/src/db/wave7-craft-bet.schema.ts`（§8 完整代码）与 `backup-repository.ts` 5 行排除登记；
  - 跑备份保护测试：`pnpm --filter @js/server exec vitest run --maxWorkers=10 src/__tests__/backup-coverage.test.ts` → **必须全绿**；
  - 编写 §15.2 `apps/server/src/__tests__/wave7-craft-bet.test.ts` 与 §15.3 `wave7-craft-support-reward.test.ts`（先写模拟器确定性测试与纯函数测试，再写接口 e2e 测试）；
  - 运行：`pnpm --filter @js/server exec vitest run --maxWorkers=10 src/__tests__/wave7-craft-bet.test.ts src/__tests__/wave7-craft-support-reward.test.ts` → **预期失败（service 不存在，RED）**。
- [ ] **Step 5（实现锦标赛模拟器与服务端业务转 GREEN）**：
  - 落盘 `apps/server/src/services/craft-bet-simulator.ts`（`part_11a` §7 完整代码）；
  - 实现 `apps/server/src/services/wave7-craft-bet.ts` 与 `apps/server/src/services/wave7-craft-support-reward.ts`（按 §10、§11 规格逐步落盘；注意两个 service 外层函数之间不要互相嵌套调用 `withTransaction`，跨函数调用统一在事务外层串行调用或由外层传入同一个 `tx` 执行器 —— 内部拆成 `xxxTx(tx, ...)` 私有函数供同事务复用、导出的 async 主函数各自 `withTransaction(tx => xxxTx(tx, ...))` 是最稳的拆分方式，**直接按这个 `xxxTx` 模式组织代码，彻底避免嵌套事务**）；
  - 落盘 `apps/server/src/routes/wave7-craft-bet.ts` 并注册到 `routes/index.ts`；
  - 重跑 Step 4 的两个测试文件命令 → **预期全部 PASS（GREEN）**；再跑 `pnpm --filter @js/server exec tsc -p tsconfig.json --noEmit` 与受影响旧测试（`wp13-guild-nation.e2e.test.ts`、`backup-coverage.test.ts`、`wp15` 战报相关测试）确保无回归。
- [ ] **Step 6（前端实现与 UI 测试 GREEN）**：
  - 落盘 `apps/client/src/net/wave7-craft-bet-api.ts`、`CraftBetSection.tsx`、`CraftSupportRewardCard.tsx`；
  - 修改 `Wp13CrossServerSection.tsx`：先改 5 处 `CC-03` 文案，再插入 `<CraftSupportRewardCard />` 与 `<CraftBetEntrySection />` 两行；
  - 在 `Wave7dDockButtons.tsx` 追加 `<CraftBetStandaloneLauncher />`；
  - 写 §15.4 `apps/client/src/__tests__/wave7-craft-bet-ui.test.tsx`，运行：
    `pnpm --filter @js/client exec vitest run --maxWorkers=10 src/__tests__/wave7-craft-bet-ui.test.tsx` → 跑通后若有失败修正至 GREEN；
  - 跑 `pnpm --filter @js/client exec tsc -p tsconfig.json --noEmit` 与 `pnpm --filter @js/client run check:webview-css` → **必须 0 错误**；跑 client 全量测试 `pnpm --filter @js/client exec vitest run --maxWorkers=10` 确认无旧断言破坏（若有 `加成 +` 旧断言按 `CC-03` 修改并加注释）。
- [ ] **Step 7（提交前包级回归与独立提交）**：
  - 串行跑：
    ```powershell
    pnpm --filter @js/shared exec tsc -p tsconfig.json --noEmit
    pnpm --filter @js/server exec tsc -p tsconfig.json --noEmit
    pnpm --filter @js/client exec tsc -p tsconfig.json --noEmit
    pnpm --filter @js/server exec vitest run --maxWorkers=10
    pnpm --filter @js/client exec vitest run --maxWorkers=10
    ```
  - 确认全部通过后执行下面的独立 git commit（**严禁 `git add -A` / `git add .`**）：
    ```powershell
    git add data/tables/seed/wave7-craft-bet.json `
      packages/shared/src/index.ts `
      packages/shared/src/schemas/wave7-craft-bet.schema.ts `
      packages/shared/src/formulas/wave7-craft-bet.ts `
      packages/shared/src/__tests__/wave7-craft-bet.test.ts `
      apps/server/src/db/wave7-craft-bet.schema.ts `
      apps/server/src/db/backup-repository.ts `
      apps/server/src/services/craft-bet-simulator.ts `
      apps/server/src/services/wave7-craft-bet.ts `
      apps/server/src/services/wave7-craft-support-reward.ts `
      apps/server/src/routes/wave7-craft-bet.ts `
      apps/server/src/routes/index.ts `
      apps/server/src/__tests__/wave7-craft-bet.test.ts `
      apps/server/src/__tests__/wave7-craft-support-reward.test.ts `
      apps/client/src/net/wave7-craft-bet-api.ts `
      apps/client/src/ui/panels/wp13/CraftBetSection.tsx `
      apps/client/src/ui/panels/wp13/CraftSupportRewardCard.tsx `
      apps/client/src/ui/panels/wp13/Wp13CrossServerSection.tsx `
      apps/client/src/ui/wave7/Wave7dDockButtons.tsx `
      apps/client/src/__tests__/wave7-craft-bet-ui.test.tsx
    git commit -m "feat(phase-7d2): T7-D3 武道会竞猜5轮押注结算、押注商店复用与争霸助威获胜奖励纠偏"
    ```
    （若 `Wave7dDockButtons.tsx` 与 `T7-D2` 同一 commit 未提交前合并了，同样精确 `git add` 该文件即可。）

#### 17. MuMu + PG16 真机验收 DoD（逐项实测、留截图与日志证据）

**环境准备**：
1. `docker ps --filter "name=js-next-p6-postgres-1" --format "{{.Names}} {{.Status}}"` 确认 PG16 容器运行中；后端以 PG 方言启动（`DB_DIALECT=postgres`，连接串见私有 `LOCAL_NOTES.md`），MuMu 12 测试包 `com.jiangshen.game` 通过 `pwsh -File E:\google\workspace\js\start-dev-mumu.ps1` 或已运行的后端正常连接 `:3001`（严禁触碰原版包 `com.gmarksoft.JiangShen`）。
2. 测试账号准备：用开发环境 GM 指令/接口将测试账号升至 **Lv.45**（满足 `>40` 门槛），准备 2~3 个测试账号（或利用现有报名玩家 + NPC 补足 16 人）。确认已开启过跨服争霸助威入口（若当前赛程非助威期，助威测试可直接在数据库把 `p9_wp13_craft_contexts` 对应测试赛季行 `turn` 调后 1 格或在非生产库用环境/时钟推进演示，并在验收记录注明）。

**功能验收清单（全部满足才判 DoD 通过）**：
- [ ] **DoD-1 门禁与入口可达**：Lv.40 账号点击「武道会押注」能看到 Lv.41 解锁提示且提交按钮禁用；升至 Lv.41 后从「跨服争霸赛 & 助威」面板入口卡和玩法抽屉「武道会押注」按钮两处均可正常打开竞猜弹窗（按钮可点、高度正常、无 `color-mix` 渲染异常）。
- [ ] **DoD-2 窗口排期与免费押注**：若当前时间不在任一押注窗口内，弹窗显示对应轮次的「尚未开启」与倒计时且提交按钮禁用、不扣任何货币；用临时环境变量 `WAVE7_BET_CLOCK_OFFSET_MS`（按毫秒数把当前时间平移到本周第 1 轮周一 17:00~周二 17:00 区间内，重启后端进程生效）进入第 1 轮窗口，选 4 名选手排好顺序点「提交押注」→ 弹出成功提示，查询玩家元宝/铜钱余额证明**完全免费**；再改一次顺序提交覆盖成功。
- [ ] **DoD-3 防剧透与封盘拦截**：窗口 OPEN 期间刷新面板，不显示正确答案和我的得分；通过偏移环境变量把时钟调到该轮 17:00:01 之后重启后端，再点提交按钮确认前端禁用、直接调接口返回 409 拒绝；此时面板出现「正确答案（中文选手名/阵型名/武将名/技能名或比分）」和「第1轮题共获得X分。」。
- [ ] **DoD-4 五轮全部封盘自动结算与发奖**：用环境变量把时钟平移到本周六 17:00:05 之后重启后端（模拟本周五轮全部封盘结束），打开「武道会押注」面板：
  - 赛季状态变为「已结算」，显示「我的总分 X 分、排名第 N 名」和 Top 排行榜（仅参与过押注的测试账号上榜，未参与的账号不在榜上）；
  - 玩家的「押注积分」余额增加（第 1 名约 3900+）；前 15 名玩家出现「领取排名礼包」按钮，点击弹出「5级符石×2、金钻×5000」（以实际名次对应礼包为准）中文奖励明细；
  - 打开背包/符石栏确认获得的是**对应等级的符石**（如第 1 名是 2 枚 5 级符石 `idrune_template=45`）与金钻增加；再次点击领取按钮显示已领取，数量不再增加。
- [ ] **DoD-5 押注商店闭环消费**：在竞猜弹窗切到「押注商店」页签（也可从跨服争霸弹出的双商店弹窗切到「竞猜押注商店」页签），显示商品「铜钱 ×20,000 / 价格 1,000 押注积分」，点击购买成功 → 押注积分减少 1,000、铜钱增加 20,000；把积分花光后再买提示「押注积分不足」，不扣成负数。
- [ ] **DoD-6 赛况战报公开可回放验证**：总决赛封盘后切到「赛况与战报」页签，16 场比赛全部显示胜负与比分（总决赛显示如 `3:2`）；任点一场「观看回放」能正常打开 3D 战斗回放并播放完整过程（BO5 总决赛可切换观看第 1~N 局）；回看第 1 题的正确答案冠军/亚军/季军/殿军与「16 强至决赛」实际晋级结果**完全一致**（抽查第 1 场对阵胜者与 8 强赛名单对应）。
- [ ] **DoD-7 助威文案纠偏与获胜奖励领取**：
  - 打开 WP13「跨服争霸赛 & 助威」面板，全页搜索**不再出现任何「加成 +X%」字样**；预览显示「万钱币」，本次助威与历史助威记录显示「万钱币」与金钻奖励，助威人气榜显示「支持热度」；
  - 对一个参赛选手完成一次助威（看到「支持成功。如果您支持的选手获胜，您将获得…」提示），助威领奖卡中出现该条记录，初始状态为「本轮比赛进行中，结束后揭晓胜负」；
  - 通过非生产 PG 测试库把 `p9_wp13_craft_contexts` 当前 `match_type` 行的 `turn` 更新为 `当前 turn + 1`（模拟本轮比赛结束，记录 SQL 备查）后点击助威领奖卡的「刷新」：
    - 卡片状态变为「选手获胜！奖励待领取」或「选手本轮惜败，未获支持奖励」，且可点「回放本轮验证赛」观看刚才支持选手的那场比赛回放；
    - 若显示可领取，记录当前铜钱与金钻数值，点击「一键领取获胜奖励」→ 铜钱按 `moneyBonus` 原值（如 +20,000，绝不少 4 个 0 变成 +2！）与金钻按 `diamondBonus`（+10）增加，按钮变禁用；再点一次无新增奖励，证明无重复领取。
- [ ] **DoD-8 跨方言一致性**：同一套后端代码在默认 SQLite 开发模式下跑 `wave7-craft-bet.test.ts` 与 `wave7-craft-support-reward.test.ts` 全绿，并在 `DB_DIALECT=postgres` 指向 `127.0.0.1:55432` 的测试库跑同样测试全部通过（验证 `queryCraftBetRaw` 的 `?` 参数化与 `RETURNING` 在 PG16 下零方言故障）。

---

## §六 Wave 7D 后执行卡：62 校场夺帅公平 Draft（本波最后一张卡）

> 完成 §五 的 `T7-D2`、`T7-D3` 并在分支 `feat/phase-7d-compete` 提交后，紧接着在同一个分支执行本节 `T7-D1`（62 校场夺帅）。

---

### `T7-D1` 62 校场夺帅（公平 Draft PvP：公共将池轮流选将 + 先后手掷骰 + 布阵切磋）落地任务卡

- **波次分支与 worktree（与 §五 的 `T7-D2`、`T7-D3` 同一分支串行施工）**：分支 `feat/phase-7d-compete`，工作树 `E:\google\workspace\js\worktrees\phase-7d`（从最新 `main` 切出；若底座文件未合入 `main`，先按 §一 落盘同名文件）。
- **波次内强制执行顺序（严禁颠倒）**：`T7-D2`（57/58 积分与旧商店，§五）→ `T7-D3`（59 武道会押注，§五）→ **本卡 `T7-D1`（62 校场夺帅，最后执行）**。原因：`T7-D3` 强依赖 `T7-D2` 落盘的 `<SimpleShopSection>` 与商店接口；三张卡共享同一个浮层宿主 `apps/client/src/ui/wave7/Wave7dOverlays.tsx` 和菜单按钮组件 `Wave7dDockButtons.tsx`，放在**同一个分支内顺序修改、分别提交 3 个独立 commit** 可彻底避免跨分支争抢这两个文件。不要为 7D 三张卡另切并行分支。

#### 1. 基本信息、隔离声明与文件清单
- **对应 BACKLOG 编号**：62「62 校场夺帅」；原版玩法名：**校场夺帅**（`PresetDuelPrepareUI.cs`、`texts 21298`「%s在切磋【校场夺帅】中战胜了%s！」），与「一战胜负」（好友切磋）并列。
- **与现有 WP15「预设对决（Preset Duel）」的关系**：
  - WP15 现有预设对决在 `PresetTab.tsx`、`routes/wp15-social.ts` `/preset-duels/*`、`services/wp15-social.ts` 的 `registerPresetDuel` / `selectPresetGeneral` / `rollPresetDuel` / `placePresetFormation` —— **全部保持原样运行不删不改**！
  - 原版 `62 校场夺帅` 的完整状态流（`0x2A7` 邀请 + `0x2A8` 双向推拉：先后手选择 → 掷骰 → 轮流从公共池选将（公共将不能重复）→ 选阵型 → 布阵 → 自动战斗）在 WP15 现有预设对决中只实现了片段（开房、选将、掷骰、布阵是预约匹配房模式，没有「好友点名邀请 + 完整公平 Draft 轮流选将 1-2-2-1 状态机 + 自动超时托管选将」）。
  - 本卡在 **WP15 预设对决资产基础上扩展公平 Draft 模式**：
    - **复用** `buildPresetPool(tables, seedConfig)`（`services/wp15-social.ts:1102` 导出的 81 将池构建函数，返回 `PresetGeneralView[]`，字段含 `id, name, heroTemplateId, level, star, power, role`）、WP15 种子 `loadWp15SocialSeed(ctx.tables.dir)`（若它是 `wp15-social.ts` 内部非 export 函数，则在 `routes/wp15-social.ts` L109 看到它被 import —— 查它是从哪个 config 文件 import 的，直接从同一模块 import `loadWp15SocialSeed`）；
    - **复用** WP15 同款单位属性计算 `computeHeroStats` + `createBattleUnitSnapshot`（`domain/battle-units.ts`）构造公平单位（数值与 WP15 预设完全一致）；
    - **复用** `repos.replays.create` 写双方战报（`mode: 'PVP'`，`stageId: 'draft_duel'`），使双方都能在原版战报管理和我们的「战报管理」里查看回放；
    - **独立会话表、独立 REST 路由前缀 `/api/v1/draft-duels`**（不挂在 `/preset-duels` 下，彻底避开与 `/preset-duels/:id` 参数路由冲突），UI 作为 `PresetTab` 内的二级页签「校场夺帅」（默认页签仍为原「经典预设」，原界面一字不动）。
- **门禁与门槛**：
  - 邀请、操作均需登录（`requireAuth(ctx)`）；
  - 参与最低主公等级 `minPlayerLevel`（种子配置默认 **20** 级，自研拍板字段；不足时不走 HTTP 403 而按原版 `result` 语义在 HTTP 200 返回 `{ result: 7 或 8, minLvl, ... }` 对应文案）；
  - 黑产防控：普通邀请业务失败**返回 HTTP 200 且 `result` 为原版枚举码**（1/2/3/4/6/7/8），前端按码弹出对应原版文案（对齐原版 `PresetDuelPrepareUI.cs:70-96` 的 `switch (result)`）；状态非法操作（如非自己回合选将、重复选已被选走的将、未选满就布阵、已取消后操作）返回标准 HTTP 400/409 错误码（`VALIDATION_ERROR` / `CONFLICT` / `FORBIDDEN` / `PREREQUISITE_NOT_MET`）。

**新建文件（11 个）**：
1. `data/tables/seed/wave7-draft-duel.json`（附录 A 生成：含规则参数、超时秒数、81 将池复用说明与文案映射文本）
2. `packages/shared/src/schemas/wave7-draft-duel.schema.ts`
3. `packages/shared/src/formulas/wave7-draft-duel.ts`（纯函数：`draftTurnSide` 1-2-2-1 顺序、骰子派生、超时托管纯计算、布阵默认位置计算 —— 纯逻辑可脱离数据库直接单测）
4. `apps/server/src/db/wave7-draft-duel.schema.ts`（表 `wave7_draft_sessions` DDL + Drizzle + ensure）
5. `apps/server/src/services/wave7-draft-duel.ts`（状态机、超时推进、邀请/接受/选将/阵型/布阵/战斗结算）
6. `apps/server/src/routes/wave7-draft-duel.ts`（10 个 REST 端点，含 WS 推送）
7. `apps/server/src/__tests__/wave7-draft-duel.test.ts`
8. `apps/client/src/net/wave7-draft-duel-api.ts`
9. `apps/client/src/ui/panels/wp15/DraftDuelSection.tsx`（Draft 完整对局房间界面：邀请、等待、先后手、掷骰结果、公共池选将、阵型选择、3 将布阵、战果与回放）
10. `apps/client/src/ui/wave7/DraftInvitePopupHost.tsx`（全局邀请弹窗宿主：收到他人邀请时即使不在预设对决页也能弹「接受/拒绝」弹窗）
11. `apps/client/src/__tests__/wave7-draft-duel-ui.test.tsx`

**修改既有文件（精确小改动）**：
- `packages/shared/src/index.ts`：导出 schema 与 formula 两行；
- `apps/server/src/routes/index.ts`：注册 `wave7DraftDuelRoutes`；
- `apps/server/src/db/backup-repository.ts`：`wave7_draft_sessions` 加入 `BACKUP_TABLE_EXCLUSIONS`；
- `apps/server/src/services/wp15-social.ts`：仅在 `describeReportSource` 函数（L2195–2206）中 `if (stageId === WP15_PRESET_DUEL_STAGE_ID) ...` 那行下方加一行：
  `if (stageId && stageId.startsWith('draft_duel')) return { source: 'wp15_draft_duel', label: '校场夺帅' };`
  （其余 2400+ 行一律不碰！战报列表显示来源即为「校场夺帅」。）
- `apps/client/src/ui/panels/wp15/PresetTab.tsx`（540 行）：
  - 把 L40 `export function PresetTab() {` 改名为 `function ClassicPresetTab() {`（函数体内部**一行代码都不动**！）；
  - 在文件末尾追加导出包装组件 `export function PresetTab()`（完整代码见 §8），内部二级页签默认 `'classic'` 渲染 `<ClassicPresetTab />`，切到 `'draft'` 渲染新组件 `<DraftDuelSection />`；
  - 这样 `wp15-social-ui.test.tsx` 对 `PresetTab.tsx` 文件的所有源码 token 断言（L133 读取 `PresetTab.tsx`）和 CSS 禁用正则（L142–146 禁 `color-mix`、`:has(`、`dvh/svh`、`transition-all`、`text-[9px]`/`text-[10px]`）全部原样通过！
- `apps/client/src/ui/hud/HudRoot.tsx`：在末尾 `<GuideSpotlightOverlay />` 下方加一行 `<Wave7dOverlays />`（新建 `apps/client/src/ui/wave7/Wave7dOverlays.tsx` 宿主，本卡先在里面渲染 `<DraftInvitePopupHost />`，同波次其他卡也可往里放自己的浮层）。

#### 2. 原版真源与证据（协议、字段、文案全部核实）

- **邀请协议 `CSPresetDuelInvite_0x2A7` → `SCPresetDuelInvite_0x2A7`（cmd 679 / `0x2A7`）**：
  - `CS` 字段：`name`（string，目标玩家昵称）；`SC` 字段：`result`（uint）、`duel_id`（uint）、`min_lvl`（uint）。
  - 客户端 `PresetDuelPrepareUI.cs:70-96` 对 `result` 的精确处理（原文已读）：
    - `case 1`：成功进入 `STATUS.INVITING`（记下 `duel_id` 等待对方回应）；
    - `case 2`：`STATUS.BUSY`（对方正忙，对应文案 `texts 21258`「对方正忙」）；
    - `case 3`：`STATUS.BLOCKED`（屏蔽/拉黑关系）；
    - `case 4`：`STATUS.NO_MATCH`（未找到匹配玩家/无此人）；
    - `case 6`：`STATUS.OFFLINE`（对方离线，对应 `texts 21301`「对方已下线」）；
    - `case 7`：`STATUS.UNDER_LEVEL`，弹 `texts 21299`「你的等级未到{0}级，{0}级后才可进行校场夺帅切磋。」（参数传 `min_lvl`）；
    - `case 8`：`STATUS.UNDER_LEVEL`，弹 `texts 21300`「对方的等级未到{0}级，{0}级后才可进行校场夺帅切磋。」（参数传 `min_lvl`）；
    - 原版枚举中**没有 `result=5`**，实现时绝不使用 5。
- **对局推拉协议 `CSPresetDuel_0x2A8` / `SCPresetDuel_0x2A8`（cmd 680 / `0x2A8`）**：
  - 客户端 `CtoS` action 编号（与 StoC 服务端下发 action **编号不同**！原版就是这么设计的，文档如实区分）：
    - CtoS：`1` 接受邀请、`2` 取消/拒绝邀请、`3` 选择先后手（`order`: 1 先手 / 2 后手）、`5` 选将（`pick_index` 将池索引、`pick_flag`、`pick_confirm`）、`6` 选阵型、`7` 布阵确认。
  - 服务端 `SCPresetDuel_0x2A8` 包结构：`result`（**`result == 1` 为正常数据包**；非 1 时客户端处理：`2` 弹「对方正忙」（`texts 21258`），其他值弹「切磋已取消」（`texts 21295`）并关闭界面）。
  - 正常包（`result == 1`）中的 `action` 阶段号与关键字段（客户端 `PresetDuelUI` 按 `action` 驱动状态界面）：
    - `1`：收到邀请（携带邀请者名字 `name`）；
    - `3`：`INIT` 初始化进入准备；
    - `4`：`SELECT_ORDER` 选择先后手阶段（`count_down` 倒计时）；
    - `5`：`ORDER_DICE` 掷骰过程展示（`dice[2]` 双方骰子点数）；`6`：`ORDER_RESULT` 先后手结果（确定谁先选将）；
    - `7`：`PICK_GENERAL` 选将阶段（`picking_side` 当前哪一方选将、`picking_num` 当前手需要选几个将（服务端动态下发，客户端不写死固定值！）、`gen_pick` 已选将信息、`selected_gen0` / `selected_gen1` 双方已选列表）；
    - `8`：`PICK_FORMATION` 选阵型阶段（倒计时）；
    - `9`：`SET_FORMATION` 布阵确认阶段（倒计时）；
    - `10`：`FIGHT` 战斗阶段（携带 `report` 战斗数据）。
  - **取消/异常文案**：
    - `texts 21258`「对方正忙」；`texts 21295`「切磋已取消」；`texts 21296`「当前状态不能发起切磋」；`texts 21258`「对方正忙」；
    - 结果广播模板 `texts 21298`：`%s#c=CCFFFF在切磋#c=00CCFF【校场夺帅】#c=CCFFFF中战胜了%s#c=CCFFFF！`（**注意占位符是 `%s` 不是 `{0}`**！清洗控制码后用 `.replace` 依次替换第一个和第二个 `%s`：第一个 `%s` = 胜者昵称，第二个 `%s` = 败者昵称，得到「A在切磋【校场夺帅】中战胜了B！」）。

#### 3. 自研拍板参数与规则闭环（写入种子 `data/tables/seed/wave7-draft-duel.json`）

- **公共将池**：直接使用 WP15 `buildPresetPool(tables, seedConfig)` 生成的 **81 个预设公平武将**（`id` 1..81，固定 `level` 与 `star`，属性由 `computeHeroStats({ hero, level: entry.level, star: entry.star })` 决定，双方都不用自己背包武将，绝对公平）。
- **选将人数与顺序**：每方选 **3 名**武将（配置 `pickCountPerPlayer: 3`），双方共选 6 手，采用 **1-2-2-1** 补偿顺序（`picking_num` 按手数推进，对应原版 `picking_num` 由服务端动态下发的字段）：
  - 第 1 手（`step = 0`）：先手方选 **1** 个；
  - 第 2、3 手（`step = 1, 2`）：后手方**连续选 2** 个（每选 1 个推进 `step + 1`，`picking_num` 表示当前这一小步选 1 个；或用「手」概念让后手方一次提交 2 个？**最简状态机：每次操作只选 1 个将（`pickIndex` 选一个 `presetGeneralId`）**，`picking_num` 在 API 中返回当前该方在剩余总配额内还需选几个（当前该方已选数 < 3 时为 `3 - 该方已选数`），`turnSide` 由 `draftTurnSide(step, firstSide)` 决定当前该谁操作。这样每次请求只选一个将，清晰防错、移动端点一下选一个！）。
  - `draftTurnSide` 纯函数：6 步归属为：
    - `step` 0 → `firstSide`
    - `step` 1、2 → 对方（后手方）
    - `step` 3、4 → `firstSide`
    - `step` 5 → 对方（后手方）
    - 验证计数：`firstSide` 出现在 0,3,4 = **3 次**；另一方出现在 1,2,5 = **3 次**！各选满 3 个将，顺序 1-2-2-1 完全平衡。
- **先后手选择（`SELECT_ORDER`）与掷骰**：
  - 邀请被接受后进入 `SELECT_ORDER`（截止 `now + selectOrderSec*1000`，默认 30 秒）：双方各自提交倾向 `wish`（`1` = 先手，`2` = 后手），存 `host_order_wish` / `guest_order_wish`；
  - 当双方都已提交（或超时未提交视为缺省 `0` 无倾向）：
    - 若一方选了 1（先手）另一方选了 2（后手）→ **直接尊重双方意愿**：选 1 的一方为 `firstSide`（先手），双方骰子仍用种子各掷一次展示娱乐结果或记为默认 `diceHost/diceGuest`（若直接按意愿定则不依赖骰子，骰子点数仍生成供前端展示）；
    - 否则（都想先手、都想后手或没人选）→ **双方掷骰比大小**：`diceHost`、`diceGuest` 为 1..6 整数（由 `session.seed` 派生），若相等用新派生种子重掷直到不等（最多 10 次，极端仍等按哈希奇偶裁定）→ 点数大的一方获得先手权（`firstSide` = 点数大的一方；若点数大的一方在 `wish` 里明确填了 `2` 后手，则尊重其已选后手意愿：`firstSide` = 另一方 —— 规则统一：**先结算意愿冲突或掷骰决定谁拥有「先后手选择权」？太复杂！** 定死简单直白规则：**若双方意愿相反（一个选 1 一个选 2）按意愿；否则掷骰，点数大的一方当「先手方 `firstSide`」且 `firstMover` 也归先手方** —— 把这条规则原文写进游戏内「玩法说明」，玩家一看就懂，代码 5 行写完零歧义！）；
  - 确定 `firstSide` 后进入 `PICK_HERO` 阶段，`pickStep = 0`，设置本手倒计时 `now + pickHeroSec*1000`（默认每选 1 个将 25 秒）。
- **选阵型（`PICK_FORMATION`）**：8 阵（`'1'` 天覆阵 … `'8'` 云垂阵）双方各选一个 `formationTemplateId`（可以相同也可以不同，互不影响）；双方都提交后进入 `SET_FORMATION`（默认超时各 30 秒 / 45 秒）。
- **布阵（`SET_FORMATION`）**：双方把自己选中的 3 个将安排到 3 个槽位（默认推荐槽位 `[0, 1, 3]`，与 WP15 `DEFAULT_SLOTS` 一致；允许使用 `0..8` 中任意 3 个互不相同的槽位）。双方提交后（或超时补默认）触发战斗。
- **战斗结算与奖励**：
  - 以 **HOST = `'PLAYER'` 侧、GUEST = `'ENEMY'` 侧**构造双方单位（各自用自己的 `formationTemplateId` 应用阵型效果！用 WP15 原版同款 `buildPresetUnitSnapshot` 逻辑生成基础快照后，HOST 的单位调用 `applyFormationToBattleUnit(u, hostFormationId)` 叠加 HOST 选的阵型效果、GUEST 的单位调 `applyFormationToBattleUnit(u, guestFormationId)` 叠加 GUEST 阵型效果 —— 这样选不同阵型有真实的战斗意义！对应原版 `PICK_FORMATION` 选阵型阶段的价值！在代码里实现这点，测试验证不同阵型对结果有影响或 `critRate` 等属性不同）。
  - `simulateBattle` 入参：`{ mode: 'PVP', seed: session.seed >>> 0, firstMover: firstSide === 'HOST' ? 'PLAYER' : 'ENEMY', units: [...hostUnits, ...guestUnits] }`（不传私人灵兽，纯公平 PVP）。
  - 胜负：`hostWon = report.summary.winnerSide === 'PLAYER'`；`winnerSide = hostWon ? 'HOST' : 'GUEST'`。
  - 写双方 `battle_replays`（2 行：`playerId = hostId, opponentId = guestId, won = hostWon` 和 `playerId = guestId, opponentId = hostId, won = !hostWon`，`id` 分别存进 session 的 `host_replay_id` / `guest_replay_id` 字段方便接口直接返回给对应玩家他自己的 `myReplayId`！`mode = 'PVP'`，`stageId = 'draft_duel'`，`seed = session.seed`，`reportJson = JSON.stringify(report)`，`rewardsJson = '[]'`）。
  - 奖励：原版无奖励字段配置，**默认 `rewardCopper = 0` 不发任何铜钱/元宝/经验奖励**（纯荣誉切磋与战报回放；种子字段 `rewardCopper: 0` 保留，若未来产品想发少量铜钱设为正整数时再通过 `applyRewards` 发 `{ type: 'COPPER', amount: rewardCopper }`，本期默认 0 完全防刷）。
  - 状态置 `status = 'FIGHT'`（终态），清空 `stage_deadline_ms`（设 0），返回胜利广播文案（用清洗后的 `texts 21298` 把两个 `%s` 替换为胜者与败者昵称，存入 `resultBanner`）。

- **超时阶段参数（全部写在种子 `timeouts` 字段）**：
  - `inviteWaitSec: 90`（`INVITED` 邀请等待 90 秒）
  - `selectOrderSec: 30`（`SELECT_ORDER` 选先后手 30 秒）
  - `pickHeroTurnSec: 25`（`PICK_HERO` 每一手选 1 个将 25 秒，每完成一手重新倒计时）
  - `pickFormationSec: 30`（`PICK_FORMATION` 选阵型 30 秒）
  - `setFormationSec: 45`（`SET_FORMATION` 布阵 45 秒）
- **超时托管（服务端权威惰性推进，无需常驻定时器）**：
  - 在 service 中实现 `advanceDraftSessionToNowTx(exec, session, cfg, now): Promise<DraftSessionRow>`：用 `while` 循环（安全上限 40 次迭代）检查「当前非终态且 `session.stageDeadlineMs > 0 && now > session.stageDeadlineMs`」：
    - 每次触发一步超时默认动作并把 `version` 用乐观锁 `WHERE id = ? AND version = ?` 更新写库，更新内存中的 `session` 局部变量（`version + 1`、最新 `stageDeadlineMs`）继续循环检查下一个阶段是否也已超时（例如玩家长时间没回来，`now` 已超过整个选将+阵型+布阵时间，循环会一口气把所有超时步骤自动补完直到 `status === 'FIGHT'` 或 `now <= stageDeadlineMs`！）；
    - 写库 CAS 冲突（并发请求同时推进）时：捕获 `CONFLICT` 冲突后重新 `SELECT` 最新行再循环，最多重试 3 次；若 3 次仍冲突抛 `appError('CONFLICT', '对局状态正在更新，请稍后刷新', { reason: 'DRAFT_BUSY' })`。
  - **所有对外的查询接口和动作接口在事务内第一步都先调它**，保证玩家在任何时刻看到的会话状态都 100% 与 `now` 一致（挂机回来直接看到「你超时未操作，系统已自动选将并完成布阵」的战果！）。
  - **超时自动动作细节**：
    - `INVITED` 超时 → `status = 'CANCELED'`，`cancelReason = '对方超时未接受邀请，切磋已取消'`（对应 `texts 21295`「切磋已取消」语义）；
    - `SELECT_ORDER` 超时 → 对未填 `wish` 方按 0 处理，执行与正常双方提交一致的「按意愿或掷骰定 `firstSide`」逻辑，转入 `PICK_HERO`；
    - `PICK_HERO` 超时 → 当前应选手方（`draftTurnSide(pickStep, firstSide)`）从剩余未被选走的将池索引中，用确定性函数 `autoPickPoolIndex(availableIds, session.seed, pickStep)` 自动挑一个补上，写入选将 JSON，`pickStep + 1`；若 `pickStep` 达到 6（双方各满 3 个）则转入 `PICK_FORMATION` 设新 deadline，否则重设 `now + pickHeroTurnSec*1000`；
    - `PICK_FORMATION` 超时 → 未选方自动填 `'1'`（天覆阵），双方都填好后转 `SET_FORMATION` 设新 deadline；
    - `SET_FORMATION` 超时 → 未布阵方自动按自己已选将顺序映射到槽位 `[0, 1, 3]`，双方都齐后**立即执行战斗结算函数**转入 `FIGHT`。
  - **注意：非超时时间内的「双方都已主动提交」也立即推进，不让玩家干等倒计时**（双方阵型都选了马上进布阵，双方布阵都确认了马上开打！）。这条纯函数/事务内 `advanceOnBothReady` 逻辑在每个动作后都执行一遍。

#### 4. 数据库表 `wave7_draft_sessions`（`apps/server/src/db/wave7-draft-duel.schema.ts`）

列清单（DDL 用 §1.1 `${big}` 占位，Drizzle 按 §1.2 双方言定义 `wave7DraftSessions`）：
- `id TEXT NOT NULL PRIMARY KEY`（UUID `randomUUID()`）
- `request_id TEXT NOT NULL`（邀请请求的幂等 ID）
- `host_id TEXT NOT NULL`（邀请方玩家 ID）
- `guest_id TEXT NOT NULL`（被邀请方玩家 ID）
- `host_name TEXT NOT NULL`、`guest_name TEXT NOT NULL`（昵称快照）
- `host_level ${big} NOT NULL DEFAULT 1`、`guest_level ${big} NOT NULL DEFAULT 1`
- `min_lvl ${big} NOT NULL DEFAULT 20`
- `status TEXT NOT NULL`（`'INVITED'` | `'SELECT_ORDER'` | `'PICK_HERO'` | `'PICK_FORMATION'` | `'SET_FORMATION'` | `'FIGHT'` | `'CANCELED'`）
- `version ${big} NOT NULL DEFAULT 1`（乐观锁版本号）
- `pick_step ${big} NOT NULL DEFAULT 0`（0..6 已完成选将手数）
- `first_side TEXT NOT NULL DEFAULT ''`（`'HOST'` | `'GUEST'` 或空）
- `host_order_wish ${big} NOT NULL DEFAULT 0`（0 未选 / 1 先手 / 2 后手）
- `guest_order_wish ${big} NOT NULL DEFAULT 0`
- `dice_host ${big} NOT NULL DEFAULT 0`、`dice_guest ${big} NOT NULL DEFAULT 0`
- `host_picks_json TEXT NOT NULL DEFAULT '[]'`（`number[]` 已选 `presetGeneralId` 列表）
- `guest_picks_json TEXT NOT NULL DEFAULT '[]'`
- `host_formation_id TEXT NOT NULL DEFAULT ''`（`'1'..'8'`）
- `guest_formation_id TEXT NOT NULL DEFAULT ''`
- `host_place_json TEXT NOT NULL DEFAULT '[]'`（`Array<{ presetGeneralId: number, slot: number }>`）
- `guest_place_json TEXT NOT NULL DEFAULT '[]'`
- `stage_deadline_ms ${big} NOT NULL DEFAULT 0`
- `seed ${big} NOT NULL`（uint32 会话种子）
- `winner_side TEXT NOT NULL DEFAULT ''`（`'HOST'` | `'GUEST'`）
- `host_replay_id TEXT NOT NULL DEFAULT ''`、`guest_replay_id TEXT NOT NULL DEFAULT ''`
- `cancel_reason TEXT NOT NULL DEFAULT ''`
- `created_at ${big} NOT NULL`、`updated_at ${big} NOT NULL`、`finished_at ${big} NOT NULL DEFAULT 0`
- **约束与索引**：
  - `CREATE UNIQUE INDEX IF NOT EXISTS uq_w7_draft_host_req ON wave7_draft_sessions (host_id, request_id)`（邀请幂等防重）；
  - 普通索引 `idx_w7_draft_host_status (host_id, status)`、`idx_w7_draft_guest_status (guest_id, status)`。
- **备份**：在 `BACKUP_TABLE_EXCLUSIONS` 添加 `'wave7_draft_sessions': '阶段7校场夺帅跨玩家对局会话：多方状态不可单方回档破坏对手对局'`（玩家列名用 `hostId/guestId` 也不进 `consider`，双保险）。

#### 5. 共享纯公式 `packages/shared/src/formulas/wave7-draft-duel.ts` 完整代码

```ts
export type DraftSideKey = 'HOST' | 'GUEST';
export type DraftStatusKey =
  | 'INVITED'
  | 'SELECT_ORDER'
  | 'PICK_HERO'
  | 'PICK_FORMATION'
  | 'SET_FORMATION'
  | 'FIGHT'
  | 'CANCELED';

export const DRAFT_TERMINAL_STATUSES: readonly DraftStatusKey[] = ['FIGHT', 'CANCELED'];
export const DRAFT_PICK_STEPS_TOTAL = 6; // 1-2-2-1 共 6 手，每手选 1 个将，双方各 3 个
export const DRAFT_DEFAULT_SLOTS: readonly number[] = [0, 1, 3];

export function isDraftTerminal(status: string): boolean {
  return status === 'FIGHT' || status === 'CANCELED';
}

export function otherDraftSide(side: DraftSideKey): DraftSideKey {
  return side === 'HOST' ? 'GUEST' : 'HOST';
}

/** 1-2-2-1 公平 Draft 顺序：第 0 手先手，第 1~2 手后手，第 3~4 手先手，第 5 手后手（双方各 3 个将）。 */
export function draftTurnSide(step: number, firstSide: DraftSideKey): DraftSideKey {
  const s = Math.floor(step);
  const belongsFirst = s === 0 || s === 3 || s === 4;
  return belongsFirst ? firstSide : otherDraftSide(firstSide);
}

/** 确定性 uint32 哈希（Murmur 风格整数混合），保证同 seed+salt 结果完全一致。 */
export function hashDraftSeed(seed: number, salt: number): number {
  let h = (seed ^ Math.imul(salt + 1, 0x9e3779b1)) >>> 0;
  h = Math.imul(h ^ (h >>> 16), 0x85ebca6b) >>> 0;
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35) >>> 0;
  return (h ^ (h >>> 16)) >>> 0;
}

/** 掷两个 1..6 的骰子并分胜负（平局自动派生新 salt 重掷，最多 12 次；仍平按哈希奇偶裁）。返回双方骰点与点数大者。 */
export function rollDraftDice(seed: number): { diceHost: number; diceGuest: number; winnerSide: DraftSideKey } {
  for (let attempt = 0; attempt < 12; attempt += 1) {
    const h = hashDraftSeed(seed, 100 + attempt * 2);
    const g = hashDraftSeed(seed, 101 + attempt * 2);
    const diceHost = (h % 6) + 1;
    const diceGuest = (g % 6) + 1;
    if (diceHost !== diceGuest) {
      return { diceHost, diceGuest, winnerSide: diceHost > diceGuest ? 'HOST' : 'GUEST' };
    }
  }
  const tie = hashDraftSeed(seed, 999) % 2 === 0 ? 'HOST' : 'GUEST';
  return { diceHost: 6, diceGuest: 6, winnerSide: tie };
}

/** 计算先后手结果：双方意愿相反按意愿；其余掷骰，点数大者为先手方。 */
export function resolveFirstSide(input: {
  hostWish: number;
  guestWish: number;
  seed: number;
}): { firstSide: DraftSideKey; diceHost: number; diceGuest: number; reason: 'WISH' | 'DICE' } {
  if (input.hostWish === 1 && input.guestWish === 2) {
    return { firstSide: 'HOST', ...rollDicePointsOnly(input.seed), reason: 'WISH' };
  }
  if (input.guestWish === 1 && input.hostWish === 2) {
    return { firstSide: 'GUEST', ...rollDicePointsOnly(input.seed), reason: 'WISH' };
  }
  const d = rollDraftDice(input.seed);
  return { firstSide: d.winnerSide, diceHost: d.diceHost, diceGuest: d.diceGuest, reason: 'DICE' };
}

function rollDicePointsOnly(seed: number): { diceHost: number; diceGuest: number } {
  return { diceHost: hashDraftSeed(seed, 777) % 6 + 1, diceGuest: hashDraftSeed(seed, 778) % 6 + 1 };
}

/** 超时自动选将：从可用未占用池 id 列表中按种子+手数确定性挑选一个。 */
export function autoPickPoolId(availableIds: readonly number[], seed: number, step: number): number | null {
  if (availableIds.length === 0) return null;
  const sorted = [...availableIds].sort((a, b) => a - b);
  const idx = hashDraftSeed(seed, 3000 + step) % sorted.length;
  return sorted[idx]!;
}

/** 超时默认布阵：把已选将按顺序落到 [0, 1, 3] 三个槽位。 */
export function defaultDraftPlacement(picks: readonly number[]): Array<{ presetGeneralId: number; slot: number }> {
  return picks.slice(0, 3).map((presetGeneralId, i) => ({ presetGeneralId, slot: DRAFT_DEFAULT_SLOTS[i] ?? i }));
}

/** 校验布阵 assignments 是否与该玩家已选 3 将集合完全一致且槽位为 3 个不同合法槽位（0..8）。 */
export function validateDraftPlacement(
  assignments: ReadonlyArray<{ presetGeneralId: number; slot: number }>,
  ownPicks: readonly number[],
): { ok: true } | { ok: false; message: string } {
  if (!Array.isArray(assignments) || assignments.length !== 3) {
    return { ok: false, message: '上阵数量必须为 3 名武将' };
  }
  const slots = assignments.map((a) => a.slot);
  if (slots.some((s) => !Number.isInteger(s) || s < 0 || s > 8) || new Set(slots).size !== 3) {
    return { ok: false, message: '布阵位置无效或存在重复位置' };
  }
  const ids = assignments.map((a) => a.presetGeneralId).sort((a, b) => a - b);
  const expected = [...ownPicks].sort((a, b) => a - b);
  if (ids.length !== 3 || ids.some((id, i) => id !== expected[i])) {
    return { ok: false, message: '只能使用本场已选定的 3 名武将上阵' };
  }
  return { ok: true };
}
```

#### 6. 共享 Zod Schema（`packages/shared/src/schemas/wave7-draft-duel.schema.ts`）要点

- `DraftSessionStatusSchema = z.enum(['INVITED', 'SELECT_ORDER', 'PICK_HERO', 'PICK_FORMATION', 'SET_FORMATION', 'FIGHT', 'CANCELED'])`。
- `DraftPoolItemViewSchema`：`{ id: int, name: string, role: string, level: int, star: int, power: int, heroTemplateId: string, pickedBy: z.enum(['NONE', 'HOST', 'GUEST']) }`（**重要**：前端永远显示 `name`（如「关羽」）和 `role` 兵种定位，不要把 `heroTemplateId` 字符串直接当文本显示；头像可通过内部 `heroTemplateId` 查前端已有的武将头像映射（如有）或显示名称首字徽章，`heroTemplateId` 作为可选数据字段保留但不直接渲染文本）。
- `DraftSessionViewSchema`（返回给当前请求玩家的完整会话视图 —— **视角已转换，前端无需关心自己是 HOST 还是 GUEST 的英文字段**：同时返回 `mySide: 'HOST'|'GUEST'`，并给出通用视角字段方便前端直接渲染）：
  ```ts
  {
    id: z.string(), status: DraftSessionStatusSchema, version: z.number().int(),
    now: z.number().int(), stageDeadlineMs: z.number().int(), remainingSec: z.number().int().min(0),
    mySide: z.enum(['HOST', 'GUEST']),
    opponentName: z.string(), myName: z.string(), hostName: z.string(), guestName: z.string(),
    minLvl: z.number().int(),
    isMyTurn: z.boolean(),                       // 当前是否轮到我操作（选将轮到我方、或选阵型/布阵轮到我且尚未提交）
    turnSide: z.enum(['HOST', 'GUEST', '']).default(''), // 当前选将阶段轮哪方
    pickStep: z.number().int(), pickingNum: z.number().int().min(0), // pickingNum: 当前阶段方还需选几个（3 - 当前方已选数）
    firstSide: z.enum(['HOST', 'GUEST', '']),
    myOrderWish: z.number().int(), opponentOrderWishSubmitted: z.boolean(), // 不泄露对方未公开秘密倾向具体值？选先后手本来就是公开博弈，原版双方都可见或结算可见，返回提交状态即可
    diceHost: z.number().int(), diceGuest: z.number().int(),
    myPicks: z.array(z.number().int()), opponentPicks: z.array(z.number().int()),
    myFormationId: z.string(), opponentFormationId: z.string(), opponentFormationSubmitted: z.boolean(),
    myPlacement: z.array(z.object({ presetGeneralId: z.number().int(), slot: z.number().int() })),
    opponentPlacementSubmitted: z.boolean(),
    winnerSide: z.string(),                       // 'HOST' | 'GUEST' | ''
    iWon: z.boolean(),                            // status==='FIGHT' 时 winnerSide === mySide
    myReplayId: z.string(),                       // 当前玩家自己的 replay id（用于 viewReport 回放），无则 ''
    resultBanner: z.string(),                     // 清洗并替换好名字的「A在切磋【校场夺帅】中战胜了B！」文案
    cancelReason: z.string(),
    pool: z.array(DraftPoolItemViewSchema).length(81),
  }
  ```
- `DraftInviteResponseSchema`：`{ result: z.union([z.literal(1), z.literal(2), z.literal(3), z.literal(4), z.literal(6), z.literal(7), z.literal(8)]), minLvl: z.number().int(), duelId: z.string().nullable(), message: z.string(), session: DraftSessionViewSchema.nullable() }`。
- 各动作请求 Schema（全部带 `requestId: z.string().min(8).max(64)` 字段用于追踪与防连点，动作幂等由状态校验保证）：
  - Invite：`{ requestId, name: z.string().optional(), targetPlayerId: z.string().optional() }`（refine 二选一必填，错误抛 `VALIDATION_ERROR`）；
  - 通用无参动作（`accept` / `cancel`）：`{ requestId, expectedVersion?: z.number().int().optional() }`（若传了 `expectedVersion` 且与会话当前 `version` 不一致抛 `CONFLICT` 提示刷新 —— 防客户端旧页面误操作新阶段！强烈建议前端每次请求都带 `expectedVersion: currentSession.version`！）；
  - `order`：`{ requestId, order: z.union([z.literal(1), z.literal(2)]), expectedVersion? }`；
  - `pick-hero`：`{ requestId, pickIndex: z.number().int().min(1).max(81), expectedVersion? }`（对应原版 `pick_index` 池编号 1..81）；
  - `pick-formation`：`{ requestId, formationId: z.enum(['1','2','3','4','5','6','7','8']), expectedVersion? }`；
  - `place`：`{ requestId, assignments: z.array(z.object({ presetGeneralId: z.number().int(), slot: z.number().int().min(0).max(8) })).length(3), expectedVersion? }`。
- `DraftCurrentResponseSchema`：`{ session: DraftSessionViewSchema.nullable() }`（返回当前与 `auth.playerId` 相关且**非终态**（不在 FIGHT/CANCELED 中）的最新一场会话 —— 若刚打完 FIGHT 玩家还需要看战果，可以让 `GET /draft-duels/current` 把「最近 5 分钟内刚结束的 FIGHT 会话」也返回？更好：`current` 只返回活跃未终态会话供邀请弹窗轮询；`GET /draft-duels/:id` 专门查指定会话（含 FIGHT 战果与 replayId）。前端在 Draft 页签内存住当前 `sessionId` 轮询详情直到 `FIGHT` 显示战果；玩家中途关掉弹窗再打开 Draft 页签时若 `sessionId` 丢了，调一个 `GET /draft-duels/recent`（或让 `current` 返回 `{ activeSession, lastFinishedSession }`）—— **把 `DraftCurrentResponseSchema` 定为 `{ active: DraftSessionViewSchema.nullable(), lastFinished: DraftSessionViewSchema.nullable() }`**，一次返回「进行中的会话」和「最近一场已结束会话」，玩家关掉重开也能立刻看到刚才打完的战果与回放按钮！完美！）。

#### 7. Service 实现细节（`apps/server/src/services/wave7-draft-duel.ts`）

**核心校验辅助**：
- `isDraftBlocked(repos, a, b)`：用前面已核实的 `repos.wp15.friendLinks.listBetween(a, b)` 查 `kind === 'BLOCK'` 双向关系 + `repos.wp15.profiles.findByPlayerId` 读 `blockedIdsJson`（容错 JSON.parse）检查 `sourceBlocked.has(targetId) || targetBlocked.has(sourceId)`（与 `wp15-social.ts:429-447` 完全一致，纯只读）。
- `buildPoolViews(presetPool, hostPicks, guestPicks)`：把 `buildPresetPool` 的 81 项映射为 `pool` 视图，给 `pickedBy` 标 `'HOST'`（在 `hostPicks` 中）、`'GUEST'`（在 `guestPicks` 中）或 `'NONE'`。
- `toSessionView(session, viewerPlayerId, pool)`：计算 `mySide = session.hostId === viewerPlayerId ? 'HOST' : 'GUEST'`，非参与者（既不是 host 也不是 guest）直接抛 `appError('FORBIDDEN', '你不是本场校场夺帅的参与者')`（保护对局隐私，其他玩家不能偷看别人的选将状态）。
- 乐观锁写回函数 `saveDraftSessionCas(exec, session, patch): Promise<void>`：
  ```ts
  const t = getWave7DraftTables().wave7DraftSessions;
  const updated = await exec.update(t).set({ ...patch, version: session.version + 1, updatedAt: now }).where(and(eq(t.id, session.id), eq(t.version, session.version))).returning({ id: t.id });
  if (updated.length === 0) throw appError('CONFLICT', '对局状态已变化，请刷新后重试', { reason: 'VERSION_CONFLICT' });
  Object.assign(session, patch, { version: session.version + 1, updatedAt: now });
  ```
  （注：`DbExecutor` 若是事务对象 `tx` 支持 `.update().set().where().returning()`，前面 `repositories.ts` 也是用 Drizzle 链式 API，完全支持。）

**邀请函数 `inviteDraftDuel(repos, tables, seedConfig, appOrOnlineCheck, inviterId, input, now, requestId)`**（`withTransaction` 中执行）：
1. 检查 `(host_id = inviterId, request_id = input.requestId)` 是否已有会话：有则直接返回 `result=1` 及该会话视图（幂等）；
2. 查邀请者 `inviter = await repos.players.findByIdForUpdate(inviterId)`；若不存在抛 `NOT_FOUND`；
3. 先对自己已有的会话跑一次 `expireOwnStaleDraftsTx`（把自己参与的非终态但 `stage_deadline_ms < now` 的会话推进掉，避免「过期的老邀请」把自己卡成永远 BUSY！）；
4. 查邀请者等级：`inviter.level < minPlayerLevel` → 返回 `result: 7, minLvl, message: formatOriginalText('你的等级未到{0}级，{0}级后才可进行校场夺帅切磋。', minPlayerLevel), session: null`；
5. 解析目标玩家：
   - 若 `input.targetPlayerId` 提供：`target = await repos.players.findById(input.targetPlayerId)`，找不到 → 返回 `result: 4`；
   - 否则用 `name` 查玩家（在 `players` 表上按 `name` 精确查找：用 Drizzle `eq(playersTable.name, input.name.trim())` 查 `players` 表，表对象从 `'../db/schema.js'` 导入 `players`）；找不到 → 返回 `result: 4, message: '未找到该玩家，请确认昵称是否正确'`；
6. 目标检查（按以下顺序依次短路，对齐原版 result 码）：
   - `target.id === inviterId`（邀请自己）→ 返回 `result: 4`（或 `VALIDATION_ERROR` 提示「不能邀请自己切磋」，用 `result: 4` message「不能邀请自己」或 400 —— 自己选 `result: 4` message「不能邀请自己参与切磋」明确即可）；
   - 目标等级不足 `target.level < minPlayerLevel` → `result: 8`，message 用 `texts 21300`「对方的等级未到{0}级，{0}级后才可进行校场夺帅切磋。」；
   - 拉黑关系 `await isDraftBlocked(repos, inviterId, target.id)` → `result: 3, message: '无法邀请该玩家（存在屏蔽或黑名单关系）'`；
   - 目标忙：查目标参与的非终态会话（排除本次将建的）是否有未结束且未超时的，或者 `isInPvpBattle(target.id)`（通过参数传入的回调 `() => app.wsHub.isPlayerInPvpBattle(target.id)` 防止 service 依赖 app 类型）→ `result: 2, message: '对方正忙'`（`texts 21258` 原文）；
   - 邀请者自己已有进行中的会话（`activeOwnSessions` 非空）→ `result: 2, message: formatOriginalText('当前状态不能发起切磋', ...)`（`texts 21296` 原文「当前状态不能发起切磋」！）；
   - 目标离线（当配置 `rejectOfflineInvite === true` 且 `!isOnline(target.id)`）→ `result: 6, message: '对方已下线'`（`texts 21301` 原文）；默认 `rejectOfflineInvite: false` 时不检查在线直接创建邀请（对方上线轮询 `current` 会弹出邀请窗，离线也能收留言邀请，兼容性最好）。
7. 全部通过 → 插入 `wave7_draft_sessions` 新行：`status = 'INVITED'`，`version = 1`，`seed = ctx.nextSeed() >>> 0`（由路由把 `ctx.nextSeed()` 种子作为参数传进来保证服务端种子源注入一致），`stage_deadline_ms = now + cfg.timeouts.inviteWaitSec * 1000`，双方昵称与等级快照；返回 `result: 1`、最新会话视图和 `duelId`。
8. **WS 推送**：路由层在事务成功后向双方发送 `app.wsHub.sendToPlayer(playerId, 'notifications', 'wp15:draft:update', { sessionId, status, version })`（`try/catch` 包裹，参照 `routes/wp15-social.ts:93-104` `notifyPreset` 的 `try/catch` 写法！）。前端在 Draft 页签打开期间**每 2 秒轮询一次** `GET /draft-duels/:id`（或 `current`）作为兜底（即使 WS 没连上或 MuMu WebView 断线，2 秒轮询也能顺畅推进所有界面状态！**验收测试以轮询兜底保证 100% 可用**）。

**其余动作校验（都在 `withTransaction` 内先 `advanceDraftSessionToNowTx` 再校验操作合法性）**：
- `accept`：仅 `guestId === playerId`（被邀请者才能接受，邀请者自己点 accept 抛 `FORBIDDEN`），仅 `status === 'INVITED'`；若 `expectedVersion` 不符抛 `CONFLICT`；成功后 `status` 转 `'SELECT_ORDER'`，`stage_deadline_ms = now + selectOrderSec*1000`。
- `cancel`（拒绝/取消）：参与者双方任一方都可在非终态（`INVITED`、`SELECT_ORDER`、`PICK_HERO` 等所有未 `FIGHT` 状态）下取消：`status = 'CANCELED'`，`cancelReason = 取消者昵称 + '取消了本次切磋'`（前端显示 `texts 21295`「切磋已取消」），`stage_deadline_ms = 0`。`FIGHT` 已结束的对局调取消是幂等返回当前 FIGHT 状态还是拒绝？返回 `CONFLICT`「对局已结束」或幂等返回原状态 —— 幂等返回当前状态（不报错）更友好。
- `order`：仅 `SELECT_ORDER` 状态；只有参与者能调；把 `order`（1 或 2）写入自己的 `host_order_wish` 或 `guest_order_wish`；随后检查是否双方都填了非 0 wish（`hostWish !== 0 && guestWish !== 0`）：是则调 `resolveFirstSide` 算出 `firstSide, diceHost, diceGuest`，写入 session，`status = 'PICK_HERO'`，`pickStep = 0`，`stage_deadline_ms = now + pickHeroTurnSec*1000`。单方先提交时状态仍为 `SELECT_ORDER`，对方界面显示「对方已选择，请尽快做出你的选择」或「等待对方选择先后手」。
- `pick-hero`：仅 `PICK_HERO` 状态；
  - 先确认 `draftTurnSide(session.pickStep, firstSide) === mySide`（当前轮到我方选将，否则抛 `FORBIDDEN`「还没轮到您选将，请等待对方选择」）；
  - 校验 `pickIndex` 在 1..81 范围内（找不到池项抛 `NOT_FOUND`「所选武将不在将池中」）；
  - **校验该将未被任何一方选走**（不在 `hostPicks` 且不在 `guestPicks` 中，否则抛 `CONFLICT`「该武将已被选用，请从剩余武将中选择其他武将」）；
  - 把 `pickIndex` push 到对应方的 `picks` JSON 数组（更新前检查该方已选数 `< 3`）；`pickStep + 1`；
  - 若 `pickStep === 6`（双方各选满 3 个）：`status = 'PICK_FORMATION'`，`stage_deadline_ms = now + pickFormationSec*1000`；否则 `stage_deadline_ms = now + pickHeroTurnSec*1000`（重置下一手倒计时）。
- `pick-formation`：仅 `PICK_FORMATION` 状态；写入己方 `formationId`；若双方 `formationId` 都非空则立即转 `status = 'SET_FORMATION'`，`stage_deadline_ms = now + setFormationSec*1000`。
- `place`：仅 `SET_FORMATION` 状态；
  - 先检查己方是否已提交过布阵（若 `myPlacement` 已非空且长度 3，允许在对方未提交且自己阶段内重复修改覆盖？或者提交后锁定不可改？简单：若对方已提交锁定己方不可再改（抛 `CONFLICT`「对方已完成布阵，对局即将开始」），若对方未提交允许己方修改自己的布阵 —— 友好且安全！）；
  - 校验 `validateDraftPlacement(input.assignments, myPicks)` 通过（只能用自己选的 3 个将、3 个不同槽位）；
  - 写入己方 `place_json`；若双方 `place_json` 均长度 3 → **立即调用 `settleDraftBattleTx(...)`** 执行模拟战斗、写双方 `battle_replays`、更新 `status='FIGHT'`、`winner_side`、`myReplayId` 对应字段、`finished_at = now`、`stage_deadline_ms = 0`！

#### 8. 前端实现（`DraftDuelSection.tsx` 与包装 `PresetTab`）

**API 客户端 `apps/client/src/net/wave7-draft-duel-api.ts`**：封装上述全部 REST 端点调用，并用对应 Zod schema parse。请求失败（HTTP 非 2xx）时 `apiRequest` 会抛出带中文 message 的错误，组件统一 `pushToast({ tone: 'error', title: '提示', message })` 展示（不弹英文代码）。

**`PresetTab.tsx` 末尾追加的包装组件（完整代码）**：
```tsx
export function PresetTab() {
  const [subMode, setSubMode] = useState<'classic' | 'draft'>('classic');
  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex items-center gap-2 border-b border-gold-300/15 px-3 pb-2 pt-2">
        <button
          type="button"
          data-testid="preset-subtab-classic"
          onClick={() => setSubMode('classic')}
          className={`min-h-[44px] rounded-xl border px-4 text-[14px] font-semibold ${
            subMode === 'classic'
              ? 'border-gold-300/50 bg-gold-300/15 text-gold-100'
              : 'border-white/10 bg-white/[0.04] text-mist-300'
          }`}
        >
          经典预设对决
        </button>
        <button
          type="button"
          data-testid="preset-subtab-draft"
          onClick={() => setSubMode('draft')}
          className={`min-h-[44px] rounded-xl border px-4 text-[14px] font-semibold ${
            subMode === 'draft'
              ? 'border-gold-300/50 bg-gold-300/15 text-gold-100'
              : 'border-white/10 bg-white/[0.04] text-mist-300'
          }`}
        >
          校场夺帅（公平夺将）
        </button>
      </div>
      <div className="min-h-0 flex-1">{subMode === 'classic' ? <ClassicPresetTab /> : <DraftDuelSection />}</div>
    </div>
  );
}
```
（在 `PresetTab.tsx` 顶部 import 区加一行 `import { DraftDuelSection } from './DraftDuelSection';`，把 L40 函数名改为 `ClassicPresetTab`，其余原代码一个字符不动！）

**`DraftDuelSection.tsx` 界面状态机渲染（按 `session.status` 分支，全部中文）**：
- **无对局（空闲态）**：
  - 大标题卡「校场夺帅 · 公平夺将切磋」与规则简介（「双方从 81 名公平武将池中按先后手轮流选将，各选 3 名，比拼排兵布阵！不使用自身背包属性，公平公正」）；
  - 输入框「输入对方昵称」+「发起夺帅邀请」按钮（`data-testid="draft-invite-btn"`）或输入对方玩家 ID（支持昵称或 ID 两个输入框太乱，**只保留一个「对方昵称或玩家ID」输入框**：前端先尝试把输入当昵称传给 `name` —— 为支持精确邀请同时界面简单：提供两个清晰输入框「对方昵称」（name）和「对方玩家ID（可选）」（targetPlayerId），填了 ID 优先用 ID，否则用昵称，提示文字写清楚）；
  - 点邀请后调 `invite`：若 `result === 1` 进入房间视图；若 `result` 为 2/3/4/6/7/8 弹出对应原版文案提示（`message` 直接 toast/弹窗展示，如「对方正忙」「你的等级未到20级，20级后才可进行校场夺帅切磋。」）。
  - 若 `current.lastFinished` 非空：底部显示「上一场对局结果」卡片（`resultBanner` 文案、「观看上一场回放」按钮调 `openReplay(session.myReplayId)`）。
- **`INVITED`（我作为 host 发出的邀请）**：
  - 显示「已向 {opponentName} 发出校场夺帅邀请」、等待接受倒计时（`remainingSec`）、「取消邀请」按钮（调 `cancel`）。
- **`SELECT_ORDER`（选择先后手）**：
  - 显示当前阶段标题「第一步：选择先后手」、倒计时；
  - 两个大按钮「抢先手（先选将先出手）」（`data-testid="draft-order-1"`）与「选后手（后手补偿选将）」（`data-testid="draft-order-2"`）；
  - 若我已提交显示「你已选择：{先手/后手}，等待对方选择…」；
  - 顶部/底部始终显示当前骰点（`diceHost`/`diceGuest` 非 0 时展示骰子点数「我方掷出 X 点 · 对方掷出 Y 点」和掷骰结果说明）。
- **`PICK_HERO`（轮流选将 —— 核心界面）**：
  - 顶部对战条：左「我方已选（{myPicks.length}/3）」显示已选武将中文名卡片；中间「当前轮到：{turnSide === mySide ? '我方选将（请点选一个武将）' : '对方选将中…'}」与倒计时 `{remainingSec}s`；右「对方已选（{opponentPicks.length}/3）」显示对方已选武将中文名；
  - **公共将池网格**（81 个将，`grid` 多列排列，带滚动容器）：每个武将一张卡片按钮 `data-testid={`draft-pool-item-${item.id}`}`（`min-h-[64px]`，显示武将中文名 `item.name`、兵种定位中文 `item.role`、战力行/星级小字）：
    - 已被选走的（`pickedBy !== 'NONE'`）：卡片显示「我方已选」或「对方已选」徽标，背景变暗但**按钮仍可点（点击弹出提示「该武将已被选用」或不弹仅提示）** —— 遵循「不禁用而是给反馈」：点击已占用将 toast「该武将已被选用，请选择其他武将」；
    - 未占用但当前**不是我的回合**（`!isMyTurn`）：点击 toast「请等待对方完成选将」；
    - 轮到己方（`isMyTurn === true`）点击未占用将：立即调 `pickHero({ pickIndex: item.id, ... })` 完成选将，更新本地 `session`（若切换到自己/对方界面自然刷新）。
  - 提供「自动帮我选将」辅助按钮？超时服务端已自动托管，界面再加一个「剩余时间内系统会自动帮我选将」提示文字即可，无需额外接口。
- **`PICK_FORMATION`（选阵型）**：
  - 8 个阵型卡片（写死 8 个中文名称数组或用 `getFormationTemplate(String(id))?.name`（从 `@js/shared` 导出的阵型工具拿中文名与效果说明文字，已在前文验证 `getFormationTemplate` 存在于 shared））：
    - 每张卡片显示阵型中文名（「天覆阵」「鸟翔阵」「地载阵」「蛇蟠阵」「风扬阵」「龙飞阵」「虎翼阵」「云垂阵」）和它的特性说明（`template.effectText` 如「暴击率+15%」等中文）；
    - 点击调 `pickFormation`；已选后高亮显示「已选」并等待对方（若双方都已选会自动进入布阵）。
- **`SET_FORMATION`（布阵）**：
  - 显示「第三步：排兵布阵」倒计时；
  - 我方已选的 3 个武将卡片与 3 个出战位置槽（前军槽（默认 slot 0）、中军槽（默认 slot 1）、后军槽（默认 slot 3），如果玩家想改槽位就提供「自动排布」默认三个位置即可满足游戏性与可玩性 —— **简化交互为「站位顺序交换」**：3 个位置卡片从左到右展示当前槽位上的武将，点击两个位置上的武将即可互换位置（点第一个位置高亮选中 → 点第二个位置交换两者）+「恢复默认站位」按钮 +「确认布阵」按钮！纯点击 2 下交换位置，MuMu 触屏完美可玩！内部维护本地 `assignments` 数组 `{ presetGeneralId, slot }` 初始为 `myPicks` 映射 `[0,1,3]`，交换时交换两个项的 `slot` 值，提交时调 `place` 传 `assignments`）；
  - 已提交布阵后显示「已确认布阵，等待对方排兵…」。
- **`FIGHT`（战果展示）**：
  - 大字胜负横幅（胜：「切磋胜利！」金色；负：「切磋惜败」柔和色）与 `resultBanner`（「A在切磋【校场夺帅】中战胜了B！」）；
  - 「观看完整战斗回放」按钮（`data-testid="draft-watch-replay"`）：调 `wp15SocialApi.viewReport(session.myReplayId)` 拿 `report` 后调 `openReportReplay(res.report, { won: session.iWon, title: '校场夺帅', opponentName: session.opponentName })`；
  - 「再来一场」按钮：清空当前会话回到空闲邀请页。

**全局邀请弹窗 `<DraftInvitePopupHost />`**（放在 `<Wave7dOverlays />` 中挂在 `HudRoot`）：
- 当玩家已登录且不在全屏战斗回放中时，每 **3 秒**轮询一次 `GET /draft-duels/current`（页面隐藏 `document.visibilityState === 'hidden'` 时跳过请求省资源）；
- 若返回的 `active` 会话满足 `status === 'INVITED'` 且 `mySide === 'GUEST'`（我是被邀请人）且当前没有因「刚拒绝过该会话」而屏蔽弹窗（本地记住已拒绝/忽略的 `sessionId` 集合，防止拒绝后又弹出来）→ 弹出居中小卡片弹窗（`Wave7Dialog` 非 wide）：标题「校场夺帅邀请」、正文「主公 {myName? 不，用 opponentName 显示邀请人！注意视角：被邀请人视角 `opponentName` 就是邀请者 hostName！显示「{opponentName} 邀请您进行校场夺帅切磋，是否应战？」」、剩余倒计时、`接受应战`（调 `accept` 成功后关闭弹窗并用 `openModal({ type: 'wp15-social', initialTab: 'preset' })`？检查 `Wp15SocialTab` 枚举是否有 `'preset'` —— Grep `Wp15SocialTab` 类型确认值（例如 `'duel' | 'preset' | 'statues' | 'reports'`），若 `initialTab` 不含 `'preset'` 就不传 `initialTab` 直接 `openModal({ type: 'wp15-social' })` 再 toast「请在预设对决页签切到校场夺帅」或写一个 `preset` 子页签桥（参照 WP8 桥模式，3 行小 store 或直接 `openModal({ type: 'wp15-social' })` 并提示，更稳：先 Read `ui-store.ts` 中 `Wp15SocialTab` 联合类型，若包含 `'preset'` 则传 `{ type: 'wp15-social', initialTab: 'preset' }`））和 `婉拒`（调 `cancel` 并把该 `sessionId` 加入本地已忽略集合关闭弹窗）。

#### 9. 先红后绿测试清单（后端 12 条 + 前端 5 条）

**后端 `apps/server/src/__tests__/wave7-draft-duel.test.ts`**（用两个注册测试玩家 A、B，都把等级设为 ≥20（如 30 级），用 `buildApp` 注入可控时钟 `currentNowMs` 和固定种子源测试）：
1. **纯函数 `draftTurnSide` 与 1-2-2-1 顺序**：`firstSide = 'HOST'` 时步数 0..5 的归属依次为 `['HOST','GUEST','GUEST','HOST','HOST','GUEST']`；统计双方各恰好 3 次；`rollDraftDice` 对固定 seed 两次结果一致且两个骰子值都在 1..6 且不等（非平局分支）或 `winnerSide` 合法。
2. **邀请 result 全码覆盖**：
   - 成功邀请返回 `result: 1` 与 `session.status === 'INVITED'`；
   - 邀请不存在的玩家名 → `result: 4`；
   - 邀请自己等级不足（邀请者 Lv.15 < min 20）→ `result: 7` 且 `message` 含「20级后才可进行校场夺帅切磋」；
   - 对方等级不足（对方 Lv.15，邀请者 Lv.30）→ `result: 8`；
   - 给目标制造屏蔽关系（向 `friend_links` 插 `kind: 'BLOCK'` 行或用现有社交拉黑接口拉黑）→ 邀请返回 `result: 3`；
   - 对方正忙（目标已有一个未超时的 Draft 会话进行中）→ 再次邀请他返回 `result: 2` 且 `message` 为「对方正忙」；
   - 离线测试：通过配置 `rejectOfflineInvite: true`（测试环境注入或构造无 WS 连接）验证未在线时返回 `result: 6`（或在测试中直接调用核心判定函数验证离线分支逻辑）。全程断言**从不返回 `result = 5`**！
3. **邀请幂等与越权操作保护**：相同 `requestId` 重复发 `invite` 返回同一个 `duelId` 不重复建会话；`guest` 未接受时 `accept` 调两次第二次报错；非参与者玩家 C 调 `GET /draft-duels/:id` 返回 403 `FORBIDDEN`；邀请者在 `INVITED` 状态自己调 `accept` 返回 403。
4. **接受 → 先后手选择 → 掷骰结果**：
   - B 调 `accept` 后状态变 `SELECT_ORDER`；
   - A 提交 `order: 1`（先手）状态仍为 `SELECT_ORDER`，B 提交 `order: 2`（后手）后状态立即变 `PICK_HERO`，`firstSide === 'HOST'`（A 是先手方），双方 `isMyTurn` 分别为 `true` / `false`；
   - 另一场双方都选 `1`（都想先手）→ 走掷骰分支，结果 `firstSide` 由 `rollDraftDice(seed)` 决定且 `diceHost`/`diceGuest` 在 1..6 范围内，双方看到的 `diceHost/diceGuest/firstSide` 一致。
5. **公平轮流选将与去重校验**：
   - 当前轮到 `turnSide` 的一方操作：非回合方抢先调 `pick-hero` → HTTP 403/409 拒绝；
   - 回合方选池 `id=10` 成功，`pickStep` 变 1，`turnSide` 切到对方；轮到对方再选 `id=10`（已被选走）→ 返回 `CONFLICT` 且 message 含「已被选用」，状态不变；
   - 按 1-2-2-1 顺序双方交替选完 6 个不同的将（id 10, 20, 21, 11, 12, 22）：`hostPicks` 为 `[10, 11, 12]`（顺序 10 后 11、12 —— 具体顺序按 1-2-2-1：先手方在第 0 步选 10、第 3 步选 11、第 4 步选 12 → `[10,11,12]`，后手方在第 1 步选 20、第 2 步选 21、第 5 步选 22 → `[20,21,22]`！测试精确断言这两个数组），自动进入 `PICK_FORMATION`。
6. **选阵型与布阵校验**：
   - `PICK_FORMATION` 阶段选非法阵型（传 `'9'`）被 Zod 拒绝返回 400；
   - A 选 `'1'` 天覆阵、B 选 `'2'` 鸟翔阵后自动进入 `SET_FORMATION`；
   - 布阵越权测试：A 提交包含对方所选武将 `20` 的 `assignments` → 拒绝（400）且提示「只能使用本场已选定的 3 名武将上阵」；A 提交重复 `slot`（如两个都是 slot 0）→ 拒绝；
   - A 提交合法布阵后 B 未提交前状态仍是 `SET_FORMATION`（但 A 的 `myPlacement` 已保存），B 再提交合法布阵后**立即自动完成战斗**进入 `status === 'FIGHT'`。
7. **战斗结算与双方视角战报回放**：
   - 双方选相同池将镜像阵容或确定阵容在固定 seed 下打一场，断言 session `winner_side` 为 `'HOST'` 或 `'GUEST'`，`resultBanner` 包含胜者与败者中文昵称且包含「校场夺帅」（无 `#c=` 控制码、无 `%s` 残留！）；
   - A 的 `GET /draft-duels/:id` 返回 `iWon` 与 `myReplayId`（HOST 视角），B 的返回与 A **相反的 `iWon`** 和**不同的 `myReplayId`**（B 自己的 replay 行）；
   - 用 A 的 token 和 B 的 token 分别调 `GET /api/v1/reports/:myReplayId/view`：双方都能查看各自的战报（HTTP 200），且战报管理 `/reports/manager` 的 `recent` 里能看到这场战报（`sourceLabel` 含「校场夺帅」或 `stageId` 含 `draft_duel`）；
   - 验证奖励防刷：双方 `gold`（元宝）与 `copper` 在对战后**不增加**（默认 `rewardCopper = 0`）。
8. **超时托管自动推进（推进 `ctx.now()` 时钟，无需真实等待）**：
   - A 发邀请后 B 一直不接受：时钟推进 `inviteWaitSec + 5`（95 秒）后任一方请求 `current` 或 `:id`，断言会话已被惰性置为 `status === 'CANCELED'`，且双方都不再有 active 会话可以重新邀请！
   - B 接受后双方都放任不管：时钟一次推进 **600 秒（10 分钟，超过全部阶段超时总和）** 后调用 `GET /draft-duels/:id`：服务端循环自动托管依次完成超时掷骰定先后手 → 6 手自动选将（从 81 池选出不重复的 6 个将）→ 自动选默认阵型天覆阵 → 自动按 `[0,1,3]` 布阵 → 自动模拟战斗结算，最终直接返回 **`status === 'FIGHT'`** 且 `myReplayId` 非空、双方各 3 个将不重复！（这条测试证明状态机闭环 100% 健壮！）
9. **中途部分超时精确恢复**：只推进选将阶段的部分时间（例如让第 1 手 25 秒超时但停在第 2 手未超时点）：时钟推进到第 1 手截止后 + 10 秒（共 35 秒），调用 `GET` 后断言 `pickStep` 恰好变成 `1`（只自动补了超时的第 1 手，第 2 手还有 15 秒时间让真人手动选！），且 `stageDeadlineMs - now` 在 `15` 秒左右。
10. **取消后不可再操作**：`SELECT_ORDER` 中一方调 `cancel` → `status === 'CANCELED'`；之后调 `order` / `pick-hero` 返回非 2xx 错误，不能再选将。
11. **同 `requestId` 动作幂等与版本号 CAS**：并发发出两个完全相同 `expectedVersion` 的 `pick-hero` 请求（用不同 `pickIndex` 抢同一个将或各选一个将）：`Promise.all` 后只有一个能成功推进该版本（另一个因版本冲突或已被选用返回 409），不会出现同一步选进 2 个将导致双方人数为 2 和 3 而 `pickStep` 混乱的情况（验证后 `pickStep` 精确递增 1 或当前状态合法一致）。
12. **隔离性回归**：WP15 原有 `/preset-duels` 预设对决测试（`wp15-social.test.ts` 与 `wp15-social-api` 相关测试）全部全绿未受影响；`wave-6-foundation.test.ts` 与 `backup-coverage.test.ts` 全绿。

**前端 `apps/client/src/__tests__/wave7-draft-duel-ui.test.tsx`**（渲染 `<DraftDuelSection />` 交互测试，mock API）：
13. 空闲态输入对方昵称点「发起夺帅邀请」：接口返回 `result=2`（「对方正忙」）时显示「对方正忙」中文提示，不进入房间；返回 `result=1` 时进入 `INVITED` 等待界面显示「等待对方接受」和倒计时。
14. 渲染 `SELECT_ORDER` 状态：点击「抢先手」调用 `order` 接口传 `order: 1` 和 `expectedVersion`，提交后显示等待对方提示；渲染返回的 `PICK_HERO` 且 `isMyTurn=true` 状态：81 个将池卡片渲染中文武将名，已被对方选走的将点击不发送选将请求（提示已占用），点击未占用将调用 `pickHero` 传正确 `pickIndex`；非我的回合点击提示等待对方。
15. 渲染 `PICK_FORMATION`：显示 8 个中文阵型名，点击「鸟翔阵」调用 `pickFormation` 传 `formationId: '2'`。
16. 渲染 `SET_FORMATION`：3 个位置卡片渲染已选 3 将名，点击两个位置交换站位后点「确认布阵」，调用 `place` 时携带交换后的 `assignments`（slot 值对应交换正确）；进入 `FIGHT` 后显示 `resultBanner` 与「观看完整战斗回放」按钮，点击回放调用 `viewReport(myReplayId)`。
17. 渲染全局 `<DraftInvitePopupHost />`：当轮询 `current` 返回 `active.status === 'INVITED'` 且 `mySide === 'GUEST'` 时弹出「校场夺帅邀请」弹窗；点「婉拒」调用 `cancel` 并关闭弹窗且不再重复弹出同一 `sessionId`；点「接受应战」调用 `accept`。面板中不出现 `INVITED`、`pickStep`、`presetGeneralId` 等英文状态值或字段名（状态全用中文显示）。

#### 10. 执行步骤 Checklist 与 MuMu 真机 DoD

- [ ] Step 1：生成种子 `node scripts/extract/emit-wave7-seeds.mjs --only=wave7-draft-duel.json`；Read `services/wp15-social.ts` 确认 `loadWp15SocialSeed` 与 `WP15_PRESET_POOL_SIZE` 的真实导出位置（若 `loadWp15SocialSeed` 定义在 `config/` 目录，按真实文件路径 import）。
- [ ] Step 2：落盘 shared 公式与 Schema（`index.ts` 导出），先写纯函数测试（`draftTurnSide` 1-2-2-1、`rollDraftDice` 确定性、`validateDraftPlacement`）跑绿。
- [ ] Step 3：落盘 DB schema、service、路由并在 `routes/index.ts` 注册、`backup-repository.ts` 排除、`wp15-social.ts` `describeReportSource` 加一行来源标签。
- [ ] Step 4：写后端测试 #1~#12（RED → GREEN），运行：
  `pnpm --filter @js/server exec vitest run --maxWorkers=10 src/__tests__/wave7-draft-duel.test.ts src/__tests__/wp15-social.test.ts src/__tests__/wave-6-foundation.test.ts src/__tests__/backup-coverage.test.ts`
  跑 server/shared `tsc --noEmit`。
- [ ] Step 5：实现前端 API、`DraftDuelSection.tsx`、`PresetTab.tsx` 改名与包装、`DraftInvitePopupHost.tsx`、`Wave7dOverlays.tsx` 并挂到 `HudRoot.tsx`；写前端测试 #13~#17（RED → GREEN）；跑 `wp15-social-ui.test.tsx`、client 全量相关测试、`tsc --noEmit` 与 WebView CSS 检查。
- [ ] Step 6：精确提交：`git commit -m "feat(phase7-draft): implement fair draft pvp preset duel flow with auto-timeout"`（`git add` 精确列出文件）。

**MuMu + PG16 真机验收步骤与 DoD**：
1. 两台 MuMu（或一台 MuMu + 一台电脑浏览器）分别登录测试玩家 A 和玩家 B（等级均 ≥20，默认 20 可在种子配置或测试号预设）；双方进入「预设对决 / 竞技切磋」面板，切到顶部新页签「校场夺帅（公平夺将）」。
2. A 输入 B 的昵称点「发起夺帅邀请」：A 界面进入「等待对方接受」倒计时；**即使 B 当前停留在主城界面**，3 秒内 B 的屏幕上也会自动弹出「校场夺帅邀请」弹窗显示 A 的昵称与「接受应战 / 婉拒」按钮。
3. B 点「婉拒」→ 双方显示切磋已取消，A 可重新发起；A 再发一次，B 点「接受应战」→ 双方进入「选择先后手」界面。
4. A 点「抢先手」、B 点「选后手」→ 双方同时进入「轮流选将」界面：顶部正确显示轮到哪一方，81 个武将卡片显示中文名；A 选 1 个后轮到 B，B 连选 2 个后轮到 A 连选 2 个，最后 B 选 1 个（1-2-2-1）；已被选走的将不能重复选。双方各凑齐 3 个不同的将后自动进入「选阵型」。
5. A 选「天覆阵」、B 选「鸟翔阵」→ 自动进入「布阵」界面，双方调整 3 个将的位置后点「确认布阵」→ 立即显示胜负结果与「A在切磋【校场夺帅】中战胜了B！」横幅。
6. 双方各自点「观看完整战斗回放」：都能看到刚才那 3 将阵容的战斗 3D 回放且各自视角正确；在「战报管理 / 最近战报」里也能看到这场来源为「校场夺帅」的战报。
7. 另开一局让一方接受邀请后**挂机不做任何操作超过 2~3 分钟**（或推进测试时钟），再次进入时确认系统自动托管选将、布阵并给出了完整的对局结果，不会卡死在某个阶段。

---

---

## §七 Wave 7E-1 快捷与聚合面板落地任务（73 小秘书、72 点将台、71 俱乐部福利会）

> **Wave 7E-1 共用说明（三卡同属一个分支 `feat/phase-7e1-hub`、一个 worktree `E:\google\workspace\js\worktrees\phase-7e1`）**：
> - **落地顺序**：按任务卡编号顺序在同一分支内依次执行 **`T7-E73`（73 小秘书）→ `T7-E72`（72 点将台）→ `T7-E71`（71 俱乐部团购福利会）**。后一张卡可以 import 前一张卡已落盘的组件与 store，**绝不并行开发**。
> - **共享浮层宿主与导航 store（在 `T7-E73` 首次创建，后续两卡各追加 3 行）**：
>   - `apps/client/src/ui/wave7/wave7-hub-modal-store.ts`：统一 zustand store `useWave7HubModalStore`，状态字段 `kind: 'secretary' | 'dianjiangtai' | 'club' | null`，动作 `openModalKind(kind)`、`close()`；**同一时刻最多只打开一个弹窗**（点开任意卡片即互斥关闭小秘书等其它弹窗，避免多层 `z-[120]` 遮罩叠罗汉）。
>   - `apps/client/src/ui/wave7/Wave7HubOverlays.tsx`：浮层宿主组件，挂在 `HudRoot.tsx`（`<GuideSpotlightOverlay />` 下方一行，与 §1.7 规范一致）。
>   - `apps/client/src/ui/wave7/Wave7HubDockButtons.tsx`：玩法抽屉内的兜底入口按钮组，挂在 `GameplayMenuDock.tsx` 抽屉内部（`</FloatingDrawer>` 闭合标签**上方**一行），满足「不能只有场景图标，必须有菜单/按钮兜底入口」的 P0 红线。
>   - 每完成一张卡，宿主、store、抽屉按钮组都会增加对应的那一项，但**每一步结束时 TypeScript 都能独立编译通过**（`T7-E73` 初版的 `Wave7HubOverlays` 只 import 当时已存在的 `<SecretaryModal />`，不会提前 import 还不存在的组件导致编译报错！）。

### `T7-E73` 73 小秘书（主城功能快捷聚合面板）落地任务卡

#### 1. 基本信息与文件清单

- **对应 BACKLOG**：`73 小秘书`（快捷功能导航面板）。
- **分支与 worktree**：`feat/phase-7e1-hub`（`E:\google\workspace\js\worktrees\phase-7e1`）。
- **建设规模**：**纯前端功能聚合与跳转面板，零新增数据库表、零新增后端接口**。所有功能跳转直接调用仓库现成的 `useUiStore` `openModal(entry: ModalInput)`（签名已在 `apps/client/src/stores/ui-store.ts:179` 实证：`openModal: (entry: ModalInput) => string;`），解锁过滤直接调用原版/仓库现成的 `getGameplayUnlockLevel(feature)`。
- **文件白名单**：
  - **新建（5 个）**：
    1. `apps/client/src/ui/wave7/wave7-hub-modal-store.ts`（Wave 7E-1 共享浮层状态）
    2. `apps/client/src/ui/wave7/secretary-entries.ts`（小秘书三分类条目纯数据表与过滤纯函数，方便单测不依赖 DOM 直接测逻辑）
    3. `apps/client/src/ui/wave7/SecretaryModal.tsx`（小秘书三行横滑面板完整组件）
    4. `apps/client/src/ui/wave7/Wave7HubOverlays.tsx`（Wave 7E-1 浮层宿主，初版只渲染小秘书）
    5. `apps/client/src/ui/wave7/Wave7HubDockButtons.tsx`（Wave 7E-1 玩法抽屉兜底按钮组，初版只放「小秘书」按钮）
    6. `apps/client/src/__tests__/wave7-secretary.test.tsx`（小秘书逻辑与交互测试）
    （共 6 个新建文件）
  - **修改既有文件（仅追加少量行，不改旧逻辑）**：
    - `apps/client/src/ui/hud/HudRoot.tsx`：加 1 行 import + 1 行 `<Wave7HubOverlays />`；
    - `apps/client/src/ui/hud/GameplayMenuDock.tsx`：加 1 行 import + 在 `</FloatingDrawer>` 前加 1 行 `<Wave7HubDockButtons />`。
- **绝对不改的文件**：`ui-store.ts`（不新增 modal 类型）、`ModalHost.tsx`、`GAMEPLAY_UNLOCK_RULES` 配置文件、任何后端文件。

#### 2. 原版真源与证据（`SecretaryUI.cs` 逐行核实）

原版脚本 `js-origin/source/Assembly-CSharp/SecretaryUI.cs`（共 200 行，全文已读取）：

| 原版行号 | 源码事实 | 对本卡落地的约束 |
| --- | --- | --- |
| L6 `private const int btnstep = 79;` | 每个功能图标水平步距 **79px** | 横移轨道中每个槽位占位宽固定 `79px`，位移公式 `translateX(-btnIdx * 79px)` |
| L8 `private const float paging_time = 0.3f;` | 翻页过渡时长 **0.3 秒** | CSS `transition: transform 0.3s linear`（线性插值，与 L47 `±79 * deltaTime / 0.3` 完全等价） |
| L20–26 | `btnIdx`、`btnCount`、`paging_timer`、`posX` 均为长度 3 的数组，3 行各自独立翻页 | React state 用长度为 3 的数组（或 3 个独立 state）分别记录第 0/1/2 行的 `btnIdx`（初始均为 0） |
| L33–52 `Update()` | 动画结束时 `posX[i] = btnIdx[i] * -79`；动画过程中按 `±79 * dt / 0.3` 插值移动 | 用 CSS `transform: translateX(...)` + `0.3s linear` 平滑过渡；快速连点翻页键时通过 disabled 防抖或 CSS 过渡自然追赶，最终稳定停在 `-btnIdx * 79` |
| L74–79 `Show()` | 每次打开面板时 `btnIdx[j] = 0`、`posX[j] = 0` 重置回第一页 | 每次弹窗从关闭变为打开（或组件挂载）时三行 `btnIdx` 重置为 `[0, 0, 0]` |
| L96–105 | 窗口尺寸 `784 × 500`；三行容器 y 坐标 `90 + i * 123`（行间距 **123px**）、行框高 `105` | 弹窗内三行区域垂直间距按 `123px` 节奏排布（每行卡片高约 `105px`，行间距 `18px`，`105 + 18 = 123`） |
| L105–117 `BeginGroup` | 裁剪视口宽 `630`（`rect(315, ..., 630, 105)`），轨道宽 `23 + 79 * btnCount`；每个按钮矩形 `rect(10 + num*79, 29, 59, 59)`（图标 **59×59**，起始 x=10，步距 79） | 视口容器固定 `width: 630px; overflow: hidden`（在窄屏下用 `max-w-full` 包裹外层缩放容器或 `overflow-x-hidden`，保持内部 630 逻辑宽度）；每个槽位固定 `w-[79px]` 内放一个 `h-[59px] w-[59px]` 图标按钮；**可视槽数恰好 8 个**（第 8 个图标右边缘 `10 + 7*79 + 59 = 622 <= 630`） |
| L131–160 `getBtnCount()` | **先判断 `item.checker == null || item.checker(item.name)`（即只收录当前玩家已解锁可见的按钮！）**，再按 `item.btnMain_type` 分为 `RESOURCE`（第 0 行 `btnCount[0]`）、`PLAY`（第 1 行 `btnCount[1]`）、`ELSE`（第 2 行 `btnCount[2]`）三类 | **未解锁的功能一律不显示在该行列表中**（不是置灰，是直接过滤掉，与原版 `checker` 一致）；三行分类对应原版枚举 `RESOURCE`（type=1，中文标题「资源福利」，原版用贴图 `ui_zi1`）、`PLAY`（type=2，「竞技玩法」，贴图 `ui_zi2`）、`ELSE`（type=3，「其他功能」，贴图 `ui_zi3`） |
| L162–176 `drawPageTurning` | 左翻按钮：`if (btnIdx[idx] > 0)` 才可点，`btnIdx[idx]--`（步长 **1 槽 = 79px**，不是整页 8 槽跳！）；右翻按钮：`if (btnIdx[idx] < btnCount[idx] - 8)` 才可点，`btnIdx[idx]++` | **步长严格为 1 槽**（左 `btnIdx-1`，右 `btnIdx+1`）；左按钮禁用条件 `btnIdx <= 0`，右按钮禁用条件 `btnIdx >= count - 8`（`btnIdx < count - 8` 的否定形式，当 `count <= 8` 时右按钮恒禁用） |
| L178–198 `drawButtonLight()` | 三处特殊光圈高亮：`craft`（跨服争霸，`_craft_check` 且 `status != 7 && status < 14`）、`craft_tactic`（战术争霸同类条件）、`daily_ranking`（`DailyRankingUI.showLight`） | 对对应入口项提供金色呼吸外框高亮效果（`animate-pulse` 外发光边框）：跨服争霸/团战争霸可参与期高亮、积分赛有可参与次数时高亮；高亮只是视觉提示，不影响点击跳转 |

**弹窗标题贴图证据**：L67 `ui_biaoti_xiaozhushou`（原版标题美术字「小助手/小秘书」，游戏内菜单与文档统一称「小秘书」）。

#### 3. 落地规则拍板与合法跳转映射（100% 经过 `ui-store.ts` 编译级核验）

**`ModalInput` 无 `id` 联合核验（`apps/client/src/stores/ui-store.ts` L129–156 原文核对）**：
- 合法可用的 `type` 与可选字段（**严禁传该联合之外的字段或 `checkin` 等不存在的 type**）：
  - `{ type: 'campaign'; initialMode?: 'map' | 'formation' }`
  - `{ type: 'recruit' }`、`{ type: 'roster' }`、`{ type: 'equipment' }`
  - `{ type: 'growth'; initialTab?: 'star' | 'fairy' | 'tech' | 'progression' | 'practice-exchange' }`（`GrowthTabKey` 已核实含这 5 个字面量）
  - `{ type: 'arena' }`、`{ type: 'pvp' }`
  - `{ type: 'social'; initialTab?: 'chat' | 'welfare' }`
  - `{ type: 'adventure'; initialTab?: 'maze' | 'yabiao' | 'quiz' | 'dongtian' | 'guildnation' }`
  - `{ type: 'artifact-gem' }`、`{ type: 'wp10-equipment' }`
  - `{ type: 'p7-pve-towers'; initialTab?: 'tower' | 'sealDevil' | 'trials' | 'dungeons' }`
  - `{ type: 'heaven-expedition' }`、`{ type: 'trial-maze' }`、`{ type: 'anecdote' }`、`{ type: 'mail' }`
  - `{ type: 'shop'; initialTab?: 'featured' | 'privilege' | 'limited' | 'market' | 'vault' | 'exchange' | 'mystery' | 'diamond' | 'vip' | 'workshop' | 'back' }`
  - `{ type: 'player-mall'; initialTab?: 'goods' | 'recharge' | 'privilege' | 'vip' | 'activity' | 'egg' }`
  - `{ type: 'wp9-hub' }`
  - `{ type: 'wp12'; initialTab?: 'codex' | 'guides' | 'story' | 'city' | 'patrol' }`
  - `{ type: 'wp15-social'; initialTab?: ... }`（本卡不依赖其 tab 字面量，只传 `{ type: 'wp15-social' }` 不带 `initialTab` 最稳，可选字段不传合法！）
  - `{ type: 'wp13'; initialTab?: 'guild' | 'nation' | 'arena' | 'ladder' | 'brawl' | 'assault' | 'pointrace' | 'rescue' | 'cross' }`（`WP13_PANEL_TABS` 9 个值已在 `Wp13GuildNationPanel.tsx:8-20` 核实）
  - `{ type: 'god-list'; initialTab?: 'god' | 'divinity' }`
  - `{ type: 'world-map' }`、`{ type: 'convoy' }`、`{ type: 'more' }`

- **解锁过滤数据源**：`@js/shared` 已通过 `index.ts` 导出 `getGameplayUnlockLevel`、`GAMEPLAY_FEATURE_KEYS`、`GAMEPLAY_FEATURE_LABELS`、`GameplayFeatureKey`，前端直接从 `@js/shared` 导入即可。
  - 对声明了 `featureKey` 的条目，仅当 `playerLevel >= getGameplayUnlockLevel(featureKey)` 时收录进当前分类数组（等价原版 `item.checker(item.name)` 返回 true）；
  - 对点将台、俱乐部福利会等本 Wave 自定义浮层入口，用显式 `minLevel` 数值过滤（点将台小秘书入口不设独立门槛或设 Lv.30 与 WP8 一致；俱乐部福利会设 **Lv.20** —— 与 `T7-E71` 团购福利会解锁等级拍板值保持一致！）；
  - 高亮状态 `highlight`：
    - `'craft'`（跨服争霸/团战争霸）：当 `playerLevel >= getGameplayUnlockLevel('craft')` 时给小秘书中的「团战争霸」按钮加金色呼吸光环提示可参与（对应原版 `craft` 高亮位）；
    - `'daily_ranking'`（每日排行/积分赛）：当 `playerLevel >= getGameplayUnlockLevel('pointrace')` 时给「积分赛」按钮加金色呼吸光环（对应原版 `daily_ranking` 高亮位；说明：前端无需在每次打开小秘书时额外发请求查争霸赛程 `status`，以功能解锁 + 可参与基础提示做高亮即可，不引入多余后端请求）。

- **小秘书完整条目清单（共 25 项，全部有合法 `openModal` 或本波浮层跳转目标，点击 100% 有真实响应）**：

  | 行（category） | 条目标题（中文） | `key` | `featureKey`（解锁过滤依据） | 点击行为（精确参数） |
  | --- | --- | --- | --- | --- |
  | 1 资源福利（RESOURCE） | 飞书传信 | `mail` | `'mail'` | `openModal({ type: 'mail' })` |
  | 1 资源福利 | 坊市采购 | `shop` | `'shop'` | `openModal({ type: 'shop', initialTab: 'featured' })` |
  | 1 资源福利 | 坊市特惠 | `mall_featured` | `'shop'` | `openModal({ type: 'shop', initialTab: 'limited' })` |
  | 1 资源福利 | 仙缘福利 | `welfare` | `'social'` | `openModal({ type: 'social', initialTab: 'welfare' })` |
  | 1 资源福利 | 聚贤招贤 | `recruit` | `'recruit'` | `openModal({ type: 'recruit' })` |
  | 1 资源福利 | 完整押镖 | `convoy` | `'convoy'` | `openModal({ type: 'convoy' })` |
  | 1 资源福利 | 历练奇遇 | `adventure` | `'adventure'` | `openModal({ type: 'adventure', initialTab: 'maze' })` |
  | 1 资源福利 | 福利商城 | `player_mall` | `'shop'` | `openModal({ type: 'player-mall', initialTab: 'goods' })` |
  | 1 资源福利 | 俱乐部福利会 | `club_welfare` | 自定义 `minLevel: 20` | 关闭小秘书并 `openModalKind('club')`（本波自有浮层） |
  | 2 竞技玩法（PLAY） | 征战天下 | `campaign` | `'campaign'` | `openModal({ type: 'campaign' })`（`initialMode` 可选，不传即用默认地图模式） |
  | 2 竞技玩法 | 神将榜 | `arena` | `'arena'` | `openModal({ type: 'arena' })` |
  | 2 竞技玩法 | 实时对决 | `pvp` | `'pvp'` | `openModal({ type: 'pvp' })` |
  | 2 竞技玩法 | 天梯赛 | `ladder` | `'ladder'` | `openModal({ type: 'wp13', initialTab: 'ladder' })` |
  | 2 竞技玩法 | 大乱斗 | `brawl` | `'brawl'` | `openModal({ type: 'wp13', initialTab: 'brawl' })` |
  | 2 竞技玩法 | 跨服争霸 | `cross_craft`（高亮 `'craft'`） | `'craft'` | `openModal({ type: 'wp13', initialTab: 'cross' })`（跨服争霸与竞猜所在页签） |
  | 2 竞技玩法 | 分组积分赛 | `pointrace`（高亮 `'daily_ranking'`） | `'pointrace'` | `openModal({ type: 'wp13', initialTab: 'pointrace' })` |
  | 2 竞技玩法 | 世界十六城 | `world_map` | `'world-map'` | `openModal({ type: 'world-map' })` |
  | 2 竞技玩法 | 九州国战 | `nation` | `'nation'` | `openModal({ type: 'wp13', initialTab: 'nation' })` |
  | 3 其他功能（ELSE） | 点将台 | `dianjiangtai` | 自定义 `minLevel: 1` | 关闭小秘书并 `openModalKind('dianjiangtai')`（本波自有浮层，点将台内部再细分 Lv.30/Lv.80 卡门禁） |
  | 3 其他功能 | 神兵行囊 | `equipment` | `'equipment'` | `openModal({ type: 'equipment' })` |
  | 3 其他功能 | 神铸护符 | `wp10_equipment` | `'wp10-equipment-tech'` | `openModal({ type: 'wp10-equipment' })` |
  | 3 其他功能 | 神器符石 | `artifact_gem` | `'artifact-gem'` | `openModal({ type: 'artifact-gem' })` |
  | 3 其他功能 | 将谱图鉴 | `roster` | `'roster'` | `openModal({ type: 'roster' })` |
  | 3 其他功能 | 府邸养成 | `wp9_hub` | `'wp9-hero-depth'` | `openModal({ type: 'wp9-hub' })` |
  | 3 其他功能 | 封神榜 | `god_list` | `'god-list'` | `openModal({ type: 'god-list', initialTab: 'god' })` |

  > 数量核对：第 1 行 **9 项**（资源福利，> 8 个！玩家 Lv.20+ 解锁全部后右侧翻页按钮激活可翻页体验 `btnCount - 8` 逻辑），第 2 行 **9 项**（竞技玩法，高级账号下 > 8 个可翻页），第 3 行 **7 项**（其他功能，< 8 个不可右翻，刚好验证「不足 8 项时右翻禁用」边界）！条目数量分布有意覆盖了「超过 8 个可翻页」与「不足 8 个不可翻页」两种原版分支，测试与真机验收都有得看！
  > 注意 `openModal` 类型调用时的 TS 推断问题：如果 `openModal` 的类型是 `(entry: ModalInput) => string`，写一个 `action: (openModal: (entry: ModalInput) => string) => void` 数组时，回调参数直接写 `(openModal) => openModal({ type: 'shop', initialTab: 'featured' })`（`ModalInput` 类型从 `../../stores/ui-store` 导入：`import type { ModalInput } from '../../stores/ui-store';`，若 `ui-store.ts` 中该类型未 export 而是用 `Parameters<ReturnType<typeof useUiStore>['openModal']>[0]` 推导 —— **用类型推导最保险**：在 `secretary-entries.ts` 顶部写 `type OpenModalFn = ReturnType<typeof useUiStore.getState>['openModal'];`（zustand hook 有 `.getState` 静态方法！`useUiStore.getState().openModal` 的类型就是真实的 `openModal` 签名，**无需 import 任何未导出的 `ModalInput` 类型别名**！），然后 `type OpenModalFn = typeof useUiStore.getState extends () => infer S ? (S extends { openModal: infer F } ? F : never) : never` 太绕，直接写 `type OpenModalFn = ReturnType<typeof useUiStore.getState>['openModal'];` 在 TS 中完全合法！然后用 `OpenModalFn` 作为 `action` 参数类型，`openModal({ type: 'shop', initialTab: 'featured' })` 在对象字面量位置直接被上下文类型检查，TS 自动收窄 discriminated union 100% 编译通过！**推荐此写法，零类型导出依赖**）。

#### 4. 共享浮层 Store `apps/client/src/ui/wave7/wave7-hub-modal-store.ts`（完整代码）

在 `T7-E73` 创建时就一次写全三种 `kind` 的联合字面量，后续卡片不改本文件！

```ts
import { create } from 'zustand';

export type Wave7HubModalKind = 'secretary' | 'dianjiangtai' | 'club' | null;

interface Wave7HubModalState {
  readonly kind: Wave7HubModalKind;
  openModalKind: (kind: Exclude<Wave7HubModalKind, null>) => void;
  close: () => void;
}

export const useWave7HubModalStore = create<Wave7HubModalState>()((set) => ({
  kind: null,
  openModalKind: (kind) => set({ kind }),
  close: () => set({ kind: null }),
}));
```

#### 5. 小秘书纯逻辑条目表 `apps/client/src/ui/wave7/secretary-entries.ts`（完整可编译代码）

```ts
import { getGameplayUnlockLevel } from '@js/shared';
type GameplayFeatureKey = Parameters<typeof getGameplayUnlockLevel>[0];
import { useUiStore } from '../../stores/ui-store';
import { useWave7HubModalStore } from './wave7-hub-modal-store';

export type SecretaryCategory = 1 | 2 | 3;

export type SecretaryHighlightKind = 'craft' | 'craft_tactic' | 'daily_ranking';

type OpenModalFn = ReturnType<typeof useUiStore.getState>['openModal'];

export interface SecretaryEntryDef {
  readonly key: string;
  readonly label: string;
  readonly shortLabel: string;
  readonly category: SecretaryCategory;
  readonly featureKey?: GameplayFeatureKey;
  readonly minLevel?: number;
  readonly highlight?: SecretaryHighlightKind;
  readonly iconText: string;
  readonly action: (openModal: OpenModalFn) => void;
}

export const SECRETARY_CATEGORY_TITLES: Readonly<Record<SecretaryCategory, string>> = {
  1: '资源福利',
  2: '竞技玩法',
  3: '其他功能',
};

/** 原版 SecretaryUI.cs 常量 */
export const SECRETARY_LAYOUT = {
  btnStepPx: 79,
  pagingTimeSec: 0.3,
  viewportWidthPx: 630,
  iconSizePx: 59,
  visibleSlots: 8,
  rowGapPx: 123,
} as const;

export const SECRETARY_ENTRIES: readonly SecretaryEntryDef[] = [
  // 第 1 行 RESOURCE（资源福利，9 项）
  { key: 'mail', label: '飞书传信', shortLabel: '邮件', category: 1, featureKey: 'mail', iconText: '信', action: (openModal) => openModal({ type: 'mail' }) },
  { key: 'shop', label: '坊市采购', shortLabel: '坊市', category: 1, featureKey: 'shop', iconText: '市', action: (openModal) => openModal({ type: 'shop', initialTab: 'featured' }) },
  { key: 'shop_limited', label: '限时坊市', shortLabel: '特惠', category: 1, featureKey: 'shop', iconText: '惠', action: (openModal) => openModal({ type: 'shop', initialTab: 'limited' }) },
  { key: 'welfare', label: '仙缘福利', shortLabel: '福利', category: 1, featureKey: 'social', iconText: '福', action: (openModal) => openModal({ type: 'social', initialTab: 'welfare' }) },
  { key: 'recruit', label: '聚贤招贤', shortLabel: '招贤', category: 1, featureKey: 'recruit', iconText: '贤', action: (openModal) => openModal({ type: 'recruit' }) },
  { key: 'convoy', label: '完整押镖', shortLabel: '押镖', category: 1, featureKey: 'convoy', iconText: '镖', action: (openModal) => openModal({ type: 'convoy' }) },
  { key: 'adventure', label: '历练奇遇', shortLabel: '历练', category: 1, featureKey: 'adventure', iconText: '历', action: (openModal) => openModal({ type: 'adventure', initialTab: 'maze' }) },
  { key: 'player_mall', label: '福利商城', shortLabel: '商城', category: 1, featureKey: 'shop', iconText: '商', action: (openModal) => openModal({ type: 'player-mall', initialTab: 'goods' }) },
  { key: 'club_welfare', label: '俱乐部福利会', shortLabel: '福利会', category: 1, minLevel: 20, iconText: '团', action: () => useWave7HubModalStore.getState().openModalKind('club') },
  // 第 2 行 PLAY（竞技玩法，9 项）
  { key: 'campaign', label: '征战天下', shortLabel: '征战', category: 2, featureKey: 'campaign', iconText: '征', action: (openModal) => openModal({ type: 'campaign' }) },
  { key: 'arena', label: '神将榜', shortLabel: '神将榜', category: 2, featureKey: 'arena', iconText: '神', action: (openModal) => openModal({ type: 'arena' }) },
  { key: 'pvp', label: '实时对决', shortLabel: '对决', category: 2, featureKey: 'pvp', iconText: '斗', action: (openModal) => openModal({ type: 'pvp' }) },
  { key: 'ladder', label: '天梯赛', shortLabel: '天梯', category: 2, featureKey: 'ladder', iconText: '梯', action: (openModal) => openModal({ type: 'wp13', initialTab: 'ladder' }) },
  { key: 'brawl', label: '大乱斗', shortLabel: '乱斗', category: 2, featureKey: 'brawl', iconText: '乱', action: (openModal) => openModal({ type: 'wp13', initialTab: 'brawl' }) },
  { key: 'cross_craft', label: '跨服争霸', shortLabel: '争霸', category: 2, featureKey: 'craft', highlight: 'craft', iconText: '霸', action: (openModal) => openModal({ type: 'wp13', initialTab: 'cross' }) },
  { key: 'pointrace', label: '分组积分赛', shortLabel: '积分赛', category: 2, featureKey: 'pointrace', highlight: 'daily_ranking', iconText: '榜', action: (openModal) => openModal({ type: 'wp13', initialTab: 'pointrace' }) },
  { key: 'world_map', label: '世界十六城', shortLabel: '十六城', category: 2, featureKey: 'world-map', iconText: '城', action: (openModal) => openModal({ type: 'world-map' }) },
  { key: 'nation', label: '九州国战', shortLabel: '国战', category: 2, featureKey: 'nation', iconText: '国', action: (openModal) => openModal({ type: 'wp13', initialTab: 'nation' }) },
  // 第 3 行 ELSE（其他功能，7 项）
  { key: 'dianjiangtai', label: '点将台', shortLabel: '点将台', category: 3, minLevel: 1, iconText: '将', action: () => useWave7HubModalStore.getState().openModalKind('dianjiangtai') },
  { key: 'equipment', label: '神兵行囊', shortLabel: '装备', category: 3, featureKey: 'equipment', iconText: '装', action: (openModal) => openModal({ type: 'equipment' }) },
  { key: 'wp10_equipment', label: '神铸护符', shortLabel: '护符', category: 3, featureKey: 'wp10-equipment-tech', iconText: '符', action: (openModal) => openModal({ type: 'wp10-equipment' }) },
  { key: 'artifact_gem', label: '神器符石', shortLabel: '符石', category: 3, featureKey: 'artifact-gem', iconText: '宝', action: (openModal) => openModal({ type: 'artifact-gem' }) },
  { key: 'roster', label: '将谱图鉴', shortLabel: '图鉴', category: 3, featureKey: 'roster', iconText: '谱', action: (openModal) => openModal({ type: 'roster' }) },
  { key: 'wp9_hub', label: '府邸养成', shortLabel: '府邸', category: 3, featureKey: 'wp9-hero-depth', iconText: '府', action: (openModal) => openModal({ type: 'wp9-hub' }) },
  { key: 'god_list', label: '封神榜', shortLabel: '封神', category: 3, featureKey: 'god-list', iconText: '封', action: (openModal) => openModal({ type: 'god-list', initialTab: 'god' }) },
];

/** 对应原版 SecretaryUI.cs getBtnCount() 的 checker 过滤与三行分类：只返回已解锁条目。 */
export function filterSecretaryEntriesByLevel(playerLevel: number): Record<SecretaryCategory, SecretaryEntryDef[]> {
  const level = Number.isFinite(playerLevel) ? Math.max(1, Math.floor(playerLevel)) : 1;
  const rows: Record<SecretaryCategory, SecretaryEntryDef[]> = { 1: [], 2: [], 3: [] };
  for (const item of SECRETARY_ENTRIES) {
    const unlockLevel = item.featureKey ? getGameplayUnlockLevel(item.featureKey) : (item.minLevel ?? 1);
    if (level >= unlockLevel) rows[item.category].push(item);
  }
  return rows;
}

/** 原版 drawPageTurning 翻页纯函数：左翻 btnIdx > 0 时 -1，右翻 btnIdx < count - 8 时 +1，步长严格为 1 槽。 */
export function stepSecretaryPage(currentBtnIdx: number, count: number, direction: -1 | 1): number {
  if (direction === -1) {
    return currentBtnIdx > 0 ? currentBtnIdx - 1 : currentBtnIdx;
  }
  return currentBtnIdx < count - SECRETARY_LAYOUT.visibleSlots ? currentBtnIdx + 1 : currentBtnIdx;
}

export function canStepSecretaryPage(currentBtnIdx: number, count: number, direction: -1 | 1): boolean {
  return stepSecretaryPage(currentBtnIdx, count, direction) !== currentBtnIdx;
}

export function secretaryTrackOffsetPx(btnIdx: number): number {
  return -(Math.max(0, Math.floor(btnIdx)) * SECRETARY_LAYOUT.btnStepPx);
}
```

> **类型说明（已按上方代码块直接写死，复制即可编译）**：上面 `featureKey` 字段的类型别名已在代码块 import 下方定义为 `type GameplayFeatureKey = Parameters<typeof getGameplayUnlockLevel>[0];`（不依赖 `@js/shared` 是否单独导出 `GameplayFeatureKey` 类型名），所有 21 个 `featureKey` 字面量（`'mail'`、`'shop'`、`'social'`、`'recruit'`、`'convoy'`、`'adventure'`、`'campaign'`、`'arena'`、`'pvp'`、`'ladder'`、`'brawl'`、`'craft'`、`'pointrace'`、`'world-map'`、`'nation'`、`'equipment'`、`'wp10-equipment-tech'`、`'artifact-gem'`、`'roster'`、`'wp9-hero-depth'`、`'god-list'`）均已核对存在于 `GAMEPLAY_FEATURE_KEYS` 内，零类型报错。

#### 6. 小秘书弹窗组件 `apps/client/src/ui/wave7/SecretaryModal.tsx`（完整代码骨架与交互细节）

**Props**：`{ open: boolean; onClose: () => void }`。

**实现要求**：
1. 外层使用 `<Wave7Dialog title="小秘书" subtitle="已解锁功能快捷直达（与原版一致按解锁状态筛选显示）" testId="secretary-modal" onClose={onClose} wide>`（`Wave7Dialog` 从 `'./Wave7Dialog'` 导入，同在 `ui/wave7/` 目录）。
2. 玩家等级读取：`const playerLevel = usePlayerStore((s) => s.snapshot?.player?.level ?? 1);`（`import { usePlayerStore } from '../../stores/player-store';`，已核实 `player-store.ts` 快照字段名为 `snapshot`、`fetchState` 支持 `{ silent: true }`；打开弹窗时在 `useEffect` 中调 `void usePlayerStore.getState().fetchState({ silent: true });` 刷新一次最新等级快照）。
3. 三行页码 state：`const [btnIdxs, setBtnIdxs] = useState<[number, number, number]>([0, 0, 0]);`，并在 `useEffect(() => { if (open) setBtnIdxs([0, 0, 0]); }, [open]);` 中实现原版 `Show()` L74–79 的每次打开归零语义。
4. 三行渲染：按 `[1, 2, 3]` 遍历三行，行容器（`data-testid="secretary-row-${cat}"`）布局为 flex 横向排列：左侧行标题徽章（宽 `92px` 固定，中文标题 `SECRETARY_CATEGORY_TITLES[cat]`）+ 左翻按钮（`min-h-[44px] min-w-[44px]`，`aria-label="向左翻页"`，`data-testid="secretary-prev-${cat}"`）+ **630px 裁剪视口**（外层 `overflow-hidden` 且 `max-w-full` 自适应包裹，内部固定 `w-[630px]` 逻辑宽 div 用 `style={{ width: SECRETARY_LAYOUT.viewportWidthPx }}` 或直接 Tailwind `w-[630px]`，`overflow-hidden`）+ 右翻按钮（`data-testid="secretary-next-${cat}"`）。
5. 轨道横移与过渡（严格按原版公式）：
   - 轨道 div：`data-testid="secretary-track-${cat}"`，`style={{ width: `${23 + 79 * items.length}px`, transform: `translateX(${secretaryTrackOffsetPx(btnIdx)}px)`, transition: 'transform 0.3s linear' }}`，Tailwind 类 `relative h-[105px]`；
   - 每个条目槽位：外层槽位 div `style={{ width: `${SECRETARY_LAYOUT.btnStepPx}px` }}`（用 flex 横向排列每个固定 `79px` 宽的槽，槽内按钮居中），内部 `<button type="button" data-testid={`secretary-entry-${item.key}`} className="flex min-h-[44px] flex-col items-center justify-start ...">`：
     - 59×59 图标徽章：用 `style={{ width: 59, height: 59 }}` 固定尺寸，显示 `item.iconText` 大字（`text-[20px]`，配合不同分类的渐变/色块 Tailwind 背景类，全中文首字图标，无需外部图片素材）；
     - 图标下方显示 `item.shortLabel`（`text-[11px]` 白色中文，**严禁用 `text-[10px]`/`text-[9px]`**）；
     - **高亮光圈**：若 `item.highlight === 'craft' || item.highlight === 'daily_ranking'`（对应原版 `craft` 与 `daily_ranking` 光圈位），给 59×59 图标外框加 `ring-2 ring-gold-300 animate-pulse`（不用 `transition-all`）；`craft_tactic` 类型本清单未单独列项，保留类型支持即可；
     - 点击行为：先调用 `onClose()` 关闭小秘书（`Wave7HubModalStore` 的 `kind` 也应同步关闭为 null —— 若小秘书是由 `Wave7HubOverlays` 渲染的，`onClose` 回调直接就是 `() => useWave7HubModalStore.getState().close()`，则先调 `onClose()` 再调 `item.action(openModal)`，这样 `club_welfare`/`dianjiangtai` 条目的 `action` 再调 `openModalKind('club')` 会立刻打开目标弹窗，顺序正确不冲突！**注意顺序必须是先 `onClose()` 再 `item.action(openModal)`**，不能反过来导致刚打开的 club 弹窗又被 `onClose()` 关掉！），然后执行 `item.action(openModal)`（其中 `const openModal = useUiStore((s) => s.openModal);`）。对于跳 `ui-store` modal 的条目，`onClose()` 只关 Wave7Hub store，再 `openModal(...)` 开目标面板，互不干扰；对于跳 club/dianjiangtai 的条目，先 `close()` 清空 store 再 `openModalKind('club')` 切换过去，完美互斥！
6. 翻页按钮禁用态：`disabled={!canStepSecretaryPage(btnIdx, items.length, -1)}` / `disabled={!canStepSecretaryPage(btnIdx, items.length, 1)}`，点击调 `setBtnIdxs` 不可变更新对应下标 `btnIdxs[cat - 1] = stepSecretaryPage(...)`。

#### 7. 宿主、抽屉按钮与挂载（`T7-E73` 首次建立，含后续卡追加规范）

**A. `apps/client/src/ui/wave7/Wave7HubOverlays.tsx`（`T7-E73` 版本完整代码，后续卡按指定方式扩展）**

```tsx
import { useWave7HubModalStore } from './wave7-hub-modal-store';
import { SecretaryModal } from './SecretaryModal';

export function Wave7HubOverlays() {
  const kind = useWave7HubModalStore((s) => s.kind);
  const close = useWave7HubModalStore((s) => s.close);

  return (
    <>
      <SecretaryModal open={kind === 'secretary'} onClose={close} />
    </>
  );
}
```

> **后续卡扩展约定（保证每步编译绿）**：
> - 在 `T7-E72` 落盘 `DianJiangTaiModal.tsx` 后：在本文件顶部加 `import { DianJiangTaiModal } from './DianJiangTaiModal';`，并在 `<SecretaryModal ... />` 下方加一行 `<DianJiangTaiModal open={kind === 'dianjiangtai'} onClose={close} />`（props 设计为 `{ open: boolean; onClose: () => void }`，与小秘书签名一致）；
> - 在 `T7-E71` 落盘 `ClubWelfareModal.tsx` 后：同样加 `import { ClubWelfareModal } from './ClubWelfareModal';` 与一行 `<ClubWelfareModal open={kind === 'club'} onClose={close} />`（props 同样为 `{ open: boolean; onClose: () => void }`）。三弹窗统一 `{ open, onClose }` props 接口，`Wave7HubOverlays` 永远无类型错误！

**B. `apps/client/src/ui/wave7/Wave7HubDockButtons.tsx`（`T7-E73` 版本完整代码，后续卡按指定方式追加按钮）**

```tsx
import { useWave7HubModalStore } from './wave7-hub-modal-store';

export function Wave7HubDockButtons() {
  const openModalKind = useWave7HubModalStore((s) => s.openModalKind);

  return (
    <section className="mt-3 rounded-xl border border-gold-300/25 bg-ink-950/60 p-3" data-testid="wave7-hub-dock-buttons">
      <h3 className="mb-2 text-[12px] font-semibold text-gold-200">阶段七快捷入口</h3>
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          data-testid="dock-btn-secretary"
          onClick={() => openModalKind('secretary')}
          className="min-h-[44px] rounded-lg border border-gold-300/40 bg-gold-500/15 px-3 py-2 text-[13px] font-semibold text-gold-100 hover:bg-gold-500/25"
        >
          小秘书
        </button>
      </div>
    </section>
  );
}
```

> 后续在 `T7-E72` 往 `<div className="flex flex-wrap gap-2">` 内 `<button ...小秘书...</button>` 下方追加 `<button data-testid="dock-btn-dianjiangtai" ... onClick={() => openModalKind('dianjiangtai')} ...>点将台</button>`；在 `T7-E71` 追加 `data-testid="dock-btn-club-welfare"` 的「俱乐部福利会」按钮（`min-h-[44px]` 相同样式类），分别精确写在对应卡的代码块中。

**C. 挂载修改（`T7-E73` 一次挂好宿主与抽屉组件，后续两卡无需再碰 `HudRoot.tsx` 与 `GameplayMenuDock.tsx`！）**

1. `apps/client/src/ui/hud/HudRoot.tsx`：
   - 顶部 import 区加一行：`import { Wave7HubOverlays } from '../wave7/Wave7HubOverlays';`（`HudRoot.tsx` 位于 `ui/hud/`，到 `ui/wave7/` 是 `../wave7/`，路径正确）；
   - 找到 L126 `      <GuideSpotlightOverlay />`（已核实文件共 129 行，L127 为 `    </div>`），在 L126 **下方**、L127 `</div>` **上方**插入一行：
     `      <Wave7HubOverlays />`
2. `apps/client/src/ui/hud/GameplayMenuDock.tsx`：
   - 顶部 import 区加一行：`import { Wave7HubDockButtons } from '../wave7/Wave7HubDockButtons';`；
   - 找到文件末尾（已核实共 469 行）L465 `        </div>` 与 **L466 `      </FloatingDrawer>`**，在 `</FloatingDrawer>` **前一行**（L465 的 `</div>` 后）插入一行：
     `          <Wave7HubDockButtons />`
     （先 Read L455–469 确认该处 JSX 结构：L463–465 是最后一个 `</section>` 和外层容器 `</div>`，在 `</div>` 与 `</FloatingDrawer>` 之间插入 `<Wave7HubDockButtons />` 作为 `FloatingDrawer` 的合法子元素；同时确认 `FloatingDrawer` 允许多个子节点 —— 用 Fragment `<>` 无需包裹，直接放子节点即可。若 `FloatingDrawer` 要求单个 child（`children: ReactNode` 不限制数量），直接并列渲染合法！）

#### 8. 测试清单（先红后绿）

**`apps/client/src/__tests__/wave7-secretary.test.tsx`**（命令：`pnpm --filter @js/client exec vitest run --maxWorkers=10 src/__tests__/wave7-secretary.test.tsx`）：

1. **纯函数分类与解锁过滤（无需渲染）**：
   - `filterSecretaryEntriesByLevel(1)`：所有带高等级 `featureKey` 的条目都被过滤掉，`rows[3]` 中包含 `'dianjiangtai'`（`minLevel: 1`），且所有返回项都满足其对应 `unlockLevel <= 1`；绝不包含未解锁的高等级玩法（对应原版 `checker` 过滤语义）；
   - `filterSecretaryEntriesByLevel(100)`：返回三行长度分别为第 1 行 **9 项**、第 2 行 **9 项**、第 3 行 **7 项**（总数 **25 项**），即单测断言 `expect(rows[1].length).toBe(9); expect(rows[2].length).toBe(9); expect(rows[3].length).toBe(7);`，并断言 `rows[1].some(e => e.key === 'mail')` 与 `rows[3].some(e => e.key === 'god_list')` 为 true；
2. **原版翻页纯函数边界（`btnCount - 8` 与步长 1）**：
   - `stepSecretaryPage(0, 7, 1) === 0`（7 项小于 8，右翻不动，`canStepSecretaryPage` 为 false）；
   - `stepSecretaryPage(0, 8, 1) === 0`（恰好 8 项，`8 - 8 = 0`，右翻条件 `0 < 0` 为 false，不能右翻！）；
   - `stepSecretaryPage(0, 9, 1) === 1`（9 项可右翻 1 槽，步长为 1 而非跳到 8），再右翻一次 `stepSecretaryPage(1, 9, 1) === 1`（到达 `count - 8 = 1` 后禁止继续右翻）；
   - `stepSecretaryPage(0, 9, -1) === 0`（左边界不越界）；
   - `secretaryTrackOffsetPx(3) === -237`（`-3 * 79 = -237`，精确对应原版 `posX = btnIdx * -79`）。
3. **组件交互与 openModal 跳转（用 `render` + `fireEvent`）**：
   - mock `player-store`（`vi.mock('../stores/player-store', ...)` 使 `usePlayerStore` 返回 `snapshot: { player: { level: 100 } }` 并 mock `useUiStore` 的 `openModal` 为 `vi.fn()`，或者 spy `useUiStore.getState().openModal`）：
     - 渲染 `<SecretaryModal open onClose={onCloseSpy} />`，断言标题「小秘书」可见、三行分类标题「资源福利」「竞技玩法」「其他功能」均渲染；`secretary-prev-1` 初始为 `disabled`；第 1 行 `secretary-next-1` 初始为**可用**（9 项 > 8）；
     - 点击 `secretary-next-1` 后，`secretary-track-1` 的 `style.transform` 变为 `'translateX(-79px)'`；再点一次变 `'translateX(-158px)'`（9 项最多到 `-79 * (9-8) = -79px`！**注意 9 项只能右翻 1 次到 index=1**（因为 `btnIdx < 9 - 8` 只在 `btnIdx=0` 时为 true，翻一次后 `btnIdx=1` 就不 `< 1` 了，所以第二次点 `next-1` 不会动，停在 `-79px`！断言时要按 `count - 8` 真实规则写：点击一次后 `transform` 为 `translateX(-79px)` 且 `secretary-next-1` 变为 `disabled`！想测多次翻页可以在测试中给 16 项造纯函数测试或把条目 mock 多 —— **测试直接断言 9 项翻一次后停在 `translateX(-79px)` 且 next 禁用，再点 `secretary-prev-1` 回到 `translateX(0px)`**，100% 精确符合原版规则！）；
     - 点击 `secretary-entry-mail`：断言 `onCloseSpy` 被调用且 `openModal` 以 `{ type: 'mail' }` 被调用；
     - 点击 `secretary-entry-cross_craft`：断言 `openModal` 以 `{ type: 'wp13', initialTab: 'cross' }` 被调用；
     - 点击 `secretary-entry-club_welfare`：断言 `useWave7HubModalStore.getState().kind` 最终等于 `'club'`（且小秘书的 `onClose` 先执行过、没有覆盖掉 `'club'`）；
     - 点击 `secretary-entry-dianjiangtai`：断言 `useWave7HubModalStore.getState().kind` 为 `'dianjiangtai'`。
   - 全程断言渲染文本中不包含 `featureKey` 英文内部键名（如页面文本中不出现 `wp10-equipment-tech`、`pointrace`、`bonusRate`）。

#### 9. Step Checklist 与 DoD、提交命令

- [ ] Step 1：在 worktree `phase-7e1`（分支 `feat/phase-7e1-hub`，执行 `pnpm install --frozen-lockfile`）中先写 `wave7-secretary.test.tsx` 纯函数部分（§8 用例 1、2），运行测试确认 RED（模块不存在）。
- [ ] Step 2：落盘 `wave7-hub-modal-store.ts`、`secretary-entries.ts`，重跑纯函数测试确认 GREEN；若 TS 报 `GameplayFeatureKey` 导入问题，按 §5 提示改用 `Parameters<typeof getGameplayUnlockLevel>[0]` 别名。
- [ ] Step 3：落盘 `SecretaryModal.tsx`、`Wave7HubOverlays.tsx`、`Wave7HubDockButtons.tsx`，并修改 `HudRoot.tsx` 与 `GameplayMenuDock.tsx`（各 2 行改动），补全 §8 用例 3 组件测试并跑至全绿。
- [ ] Step 4：串行执行门禁与测试：
  ```powershell
  pnpm --filter @js/client exec tsc -p tsconfig.json --noEmit
  pnpm --filter @js/client run check:webview-css
  pnpm --filter @js/client exec vitest run --maxWorkers=10 src/__tests__/wave7-secretary.test.tsx
  ```
  全部通过后精确提交：
  ```powershell
  git add apps/client/src/ui/wave7/wave7-hub-modal-store.ts `
    apps/client/src/ui/wave7/secretary-entries.ts `
    apps/client/src/ui/wave7/SecretaryModal.tsx `
    apps/client/src/ui/wave7/Wave7HubOverlays.tsx `
    apps/client/src/ui/wave7/Wave7HubDockButtons.tsx `
    apps/client/src/ui/hud/HudRoot.tsx `
    apps/client/src/ui/hud/GameplayMenuDock.tsx `
    apps/client/src/__tests__/wave7-secretary.test.tsx
  git commit -m "feat(phase-7e1): T7-E73 原版三分类小秘书快捷面板（79px步距/0.3s翻页/解锁过滤）与Wave7Hub共享浮层底座"
  ```

**MuMu + PG16 真机 DoD**：
- [ ] 主城右上/右侧「更多（玩法抽屉）」打开后底部出现「阶段七快捷入口 → 小秘书」按钮，点击正常弹出「小秘书」弹窗；
- [ ] 低等级账号（Lv.10）打开小秘书：三行中不显示未解锁功能（如无跨服争霸、积分赛、护符等），第 1 行与第 2 行若条目不足 9 个则右翻按钮自动禁用；
- [ ] Lv.100 账号打开：三行分别显示 9、9、7 项；第 1 行和第 2 行可点右翻按钮横移 79px 后右翻变禁用，点左翻恢复原位，0.3s 过渡平滑无卡顿；第 3 行仅 7 项右翻按钮保持禁用；
- [ ] 「跨服争霸」与「积分赛」图标有金色光圈高亮提示；点击「天梯赛」直接打开 WP13 面板且停在「天梯」页签；点击「团战争霸」直接打开「团战争霸」页签；点击「邮件/飞书传信」打开邮箱；点击「点将台」关闭小秘书并切换到点将台弹窗（`T7-E72` 完成后验收互斥切换）。

---

### `T7-E72` 72 点将台（神将录 / 将星录 / 名将录三卡聚合入口）落地任务卡

#### 1. 基本信息与文件清单

- **对应 BACKLOG**：`72 点将台`（神将录、将星录、名将录三合一点将入口）。
- **分支与 worktree**：同 Wave 7E-1 `feat/phase-7e1-hub`（`worktrees/phase-7e1`）。**必须在 `T7-E73` 完成后执行**（复用 `wave7-hub-modal-store.ts`、`Wave7HubOverlays.tsx`、`Wave7HubDockButtons.tsx`、`Wave7Dialog.tsx` 和 §1.7 已建好的 `wp8-view-nav-store.ts` 页签桥 `openWp8ViewFromExternal`）。
- **原版定位与跳转映射（已逐行核对 `Wp8ProgressionPanel.tsx` L46–51 真实子页签中文标签）**：
  1. 卡 0「**神将录**」（原版贴图 `button_shenjianglu_normal`）→ 对应 WP8 子页签 **`'general-book'`**（`Wp8ProgressionPanel.tsx:46` 标签正是 `{ key: 'general-book', label: '神将录', icon: BookOpen }`，中文名与原版 100% 一致！）；
  2. 卡 1「**将星录**」（原版贴图 `button_jiangxinglu_normal`）→ 对应 WP8 子页签 **`'general-upgrades'`**（`Wp8ProgressionPanel.tsx:51` 标签正是 `{ key: 'general-upgrades', label: '将星录', icon: Star }`，同样中文名 100% 对应！**注意区分**：WP8 里的 `'general-star'` 中文标签叫「将星挑战」（L47），卡 1「将星录」点击后跳的是 `'general-upgrades'`（将星录），而卡 1 的红点数字按原版规则取**将星挑战的剩余次数**（`generalStar.dailyLimit - generalStar.dailyUsed`）—— 原版红点和跳转目标本就属于将星体系的两个字段，不要混为一谈！）；
  3. 卡 2「**名将录**」→ 原版 `_cardlottery_check` 硬编码要求主公 **Lv.80**（`level >= 80`），且 js-next 当前没有独立的「名将录」抽卡/集录面板与之对应（WP8 `'shengjie'` 叫「名将升阶」、PvE 无名将录）。为严格遵循「防平行重复建设、点进去不是锁、不强行串台」铁律，**本卡点将台卡 2 保持原版 Lv.80 展示门槛但标记 `playable: false`（当前版本未开放，显示「敬请期待」不可点击跳转）**；`redCount` 恒为 `0`（未开放不亮红点误导玩家点击）。
- **文件白名单**：
  - **新建（5 个）**：
    1. `packages/shared/src/schemas/wave7-dianjiangtai.schema.ts`（共享 Zod 响应 Schema，并在 `packages/shared/src/index.ts` 加一行导出）
    2. `apps/server/src/services/dianjiangtai.ts`（三卡状态与红点聚合纯只读 service）
    3. `apps/server/src/routes/dianjiangtai.ts`（`GET /dianjiangtai/summary`）
    4. `apps/client/src/ui/wave7/DianJiangTaiModal.tsx`（三卡弹窗组件）
    5. `apps/server/src/__tests__/wave7-dianjiangtai.test.ts` 与 `apps/client/src/__tests__/wave7-dianjiangtai-ui.test.tsx`（共 6 个新建文件）
  - **修改既有文件（极小改动）**：
    - `packages/shared/src/index.ts`：追加 1 行 schema 导出；
    - `apps/server/src/routes/index.ts`：注册 `wave7DianjiangtaiRoutes`；
    - `apps/client/src/ui/wave7/Wave7HubOverlays.tsx`：加 1 行 import + 1 行 `<DianJiangTaiModal open={kind === 'dianjiangtai'} onClose={close} />`；
    - `apps/client/src/ui/wave7/Wave7HubDockButtons.tsx`：加 1 个「点将台」按钮（`data-testid="dock-btn-dianjiangtai"`）。
  - **绝对不改**：`Wp8ProgressionPanel.tsx` 的任何业务代码（§1.7 的 7 行导航桥 `useEffect` 已由 `T7-00-01` 加好；若未加则按 §1.7 原样加那 7 行，不改 L124 `useState<Wp8View>('general-star')` 初始值！）、`GrowthPanel.tsx`、WP8 后端任何文件（只 import 调用现成只读函数）。零新增数据库表。

#### 2. 原版证据与规则拍板

1. **原版 `DianJiangTaiUI.cs` 三卡结构与门禁**：
   - 面板共三张并列大卡：`card 0` 神将录（贴图 `button_shenjianglu_normal`，未解锁显示 `button_qingqidai_normal`「敬请期待」占位贴图语义）、`card 1` 将星录、`card 2` 名将录；
   - 原版红点刷新逻辑（三个分支）：卡 0 红点对应神将录内可领项（本实现中 WP8 `generalBook` 返回 `{ ownedCount, deployedCount, deployedSlots }` 只有统计字段无里程碑领奖状态，故红点恒 0）；卡 1 红点 = 将星挑战今日剩余次数（`max(0, dailyLimit - dailyUsed)`）；卡 2 红点对应原版镇妖塔剩余次数（卡 2 未开放统一为 0）；
   - 原版卡 2 开启等级由 `_cardlottery_check` 硬编码 `level >= 80`（Lv.80），卡 0/1 走系统开启条件；js-next 中 WP8 将星圣阶/神将录面板的官方功能解锁键是 `GAMEPLAY_FEATURE_KEYS` 中的 **`'wp8-progression'`**（`getGameplayUnlockLevel('wp8-progression')` 为 **Lv.30**，且 `GrowthPanel.tsx:570` 渲染 `<Wp8ProgressionPanel />` 时外层正是 `<FeatureGate feature="wp8-progression">`）。
2. **防「点进去是锁」硬规则（拍板）**：
   - 卡 0 与卡 1 的 `unlocked`（是否可点）严格等于 `player.level >= getGameplayUnlockLevel('wp8-progression')`（Lv.30），与目标页面 `GrowthPanel` 内 `<FeatureGate feature="wp8-progression">` 的判定条件**完全同源**（都用 `getGameplayUnlockLevel('wp8-progression')`，绝不手写魔法数字 30，即使以后运营改解锁等级也不会出现「点将台说开了、点进去被 FeatureGate 拦住」的 bug！）；
   - `playable` 字段：`card 0` 恒 `true`、`card 1` 恒 `true`、`card 2` 恒 `false`；前端可点击条件 = `card.unlocked && card.playable`；点击 `card.unlocked === false` 的卡片显示解锁提示「主公达到 Lv.X 解锁」，点击 `unlocked === true && playable === false` 的卡 2 显示「名将录暂未开放，敬请期待」；
   - 红点返回结构：`redCount`（整数）与 `redLabel`（中文提示，如 `'将星挑战今日剩余可挑战次数'` 或空串），UI 在卡片右上角画金色数字角标（`redCount > 0` 才显示，为 0 不显示红点）。
3. **卡 1 红点数据精确同源获取**：
   - `Wp8ProgressionState` 中 `generalStar.dailyLimit` 与 `generalStar.dailyUsed`（已在 `services/wp8-progression.ts:662-666` 核实：`dailyUsed: star.dailyUsed`、`dailyLimit: params.challenge_free_times + params.challenge_times`）；
   - **后端 `services/dianjiangtai.ts` 精确获取方式（已核实源码签名与只读性，直接照写）**：从 `../services/wp8-progression.js` 导入已导出的函数 `getWp8ProgressionState`（定义在 `services/wp8-progression.ts:569`，签名为 `getWp8ProgressionState(repos: Repositories, loadedTables: LoadedTables, playerId: string, now: number, executor?: DbExecutor): Promise<Wp8ProgressionState>`，内部用 `normalizeStar` 做纯内存跨日归一化、不执行重置写库，第 5 参 `executor` 支持传入事务执行器）。在 `getDianjiangtaiSummary` 的数据库读事务内统一查出玩家等级与卡 1 红点剩余次数：

   ```ts
   import { getWp8ProgressionState } from '../services/wp8-progression.js';
     import { createRepositories } from '../db/repositories.js';
     // 在 getDianjiangtaiSummary(ctx, playerId) 内：
     const { playerLevel, redCount1 } = await ctx.db.withTransaction(async (tx) => {
       const repos = createRepositories(tx);
       const player = await repos.players.findById(playerId);
       const wp8State = await getWp8ProgressionState(repos, ctx.tables, playerId, nowMs, tx);
       const playerLv = player?.level ?? 1;
       return {
         playerLevel: playerLv,
         redCount1: Math.max(0, wp8State.generalStar.dailyLimit - wp8State.generalStar.dailyUsed),
       };
     });
     ```

     上面得到的 `playerLevel` 直接用于下方三卡 `unlocked` 计算（`card 0`/`card 1` 用 `playerLevel >= wp8UnlockLevel`，`card 2` 用 `playerLevel >= 80`），`redCount1` 直接作为卡 1 的 `redCount`（`redLabel` 为 `'将星挑战今日剩余可挑战次数'`）。

#### 3. 共享 Schema `packages/shared/src/schemas/wave7-dianjiangtai.schema.ts`（完整代码）

```ts
import { z } from 'zod';

export const DianJiangTaiCardKeySchema = z.enum(['shenjianglu', 'jiangxinglu', 'mingjianglu']);
export type DianJiangTaiCardKey = z.infer<typeof DianJiangTaiCardKeySchema>;

export const DianJiangTaiCardViewSchema = z.object({
  key: DianJiangTaiCardKeySchema,
  title: z.string().min(1),
  subtitle: z.string().min(1),
  cardIndex: z.union([z.literal(0), z.literal(1), z.literal(2)]),
  unlockLevel: z.number().int().min(1),
  unlocked: z.boolean(),
  playable: z.boolean(),
  redCount: z.number().int().min(0),
  redHint: z.string(),
  statusText: z.string().min(1),
  targetLabel: z.string().min(1),
});
export type DianJiangTaiCardView = z.infer<typeof DianJiangTaiCardViewSchema>;

export const DianJiangTaiSummaryResponseSchema = z.object({
  playerLevel: z.number().int().min(1),
  cards: z.array(DianJiangTaiCardViewSchema).length(3),
  serverTimeMs: z.number().int(),
});
export type DianJiangTaiSummaryResponse = z.infer<typeof DianJiangTaiSummaryResponseSchema>;
```

在 `packages/shared/src/index.ts` 按现有 schema 导出格式追加一行导出该文件。

#### 4. Service、路由与前端组件精确规格

**A. `apps/server/src/services/dianjiangtai.ts`**：
- 导出 `export async function getDianjiangtaiSummary(ctx: AppContext, playerId: string): Promise<DianJiangTaiSummaryResponse>`（`AppContext` 类型按现有 service 文件的 import 路径导入，如 `from '../lib/types.js'` 或 `from '../context.js'` —— 先 Grep `export interface AppContext` 或 `export type AppContext` 确认其文件位置再 import；也可直接用参数解构 `{ tables, db, now }: { tables: AppContext['tables']; db: AppContext['db']; now: () => number }` 减少类型耦合）。
- 步骤：
  1. `const player = await ctx.db.withTransaction(async (tx) => createRepositories(tx).players.findById(playerId));`（纯只读，用 `findById` 不加 `ForUpdate` 锁）或直接复用 `repos` 查询，确保玩家存在；`playerLevel = player?.level ?? 1`；
  2. 计算 `wp8UnlockLevel = getGameplayUnlockLevel('wp8-progression')`（从 `@js/shared` 导入），`wp8Unlocked = playerLevel >= wp8UnlockLevel`；
  3. 取将星挑战剩余次数：`starRemaining`（按 §2 第 3 条调用 WP8 现成的 state 读取函数得到 `generalStar` 计算 `Math.max(0, dailyLimit - dailyUsed)`，仅当 `wp8Unlocked` 为 true 时才调用该 state 函数（未解锁玩家直接 `starRemaining = 0`，减少无意义查询））；
  4. 组装 3 张卡：
     - `cardIndex: 0, key: 'shenjianglu', title: '神将录', subtitle: '神将图鉴收录与上阵位一览'`，`unlockLevel: wp8UnlockLevel`，`unlocked: wp8Unlocked`，`playable: true`，`redCount: 0`，`redHint: ''`，`statusText: wp8Unlocked ? '已开启' : \`Lv.\${wp8UnlockLevel} 解锁\``，`targetLabel: '前往神将录'`；
     - `cardIndex: 1, key: 'jiangxinglu', title: '将星录', subtitle: '将星进阶培养与挑战次数提醒'`，`unlockLevel: wp8UnlockLevel`，`unlocked: wp8Unlocked`，`playable: true`，`redCount: starRemaining`，`redHint: starRemaining > 0 ? \`今日将星挑战还可进行 \${starRemaining} 次\` : ''`，`statusText: wp8Unlocked ? (starRemaining > 0 ? \`今日还可挑战 \${starRemaining} 次\` : '已开启') : \`Lv.\${wp8UnlockLevel} 解锁\``，`targetLabel: '前往将星录'`；
     - `cardIndex: 2, key: 'mingjianglu', title: '名将录', subtitle: '原版 Lv.80 开放的名将集录'`，`unlockLevel: 80`（原版 `_cardlottery_check` 硬编码 Lv.80 真值），`unlocked: playerLevel >= 80`，`playable: false`（当前版本未开放独立名将录入口，防平行重复建设），`redCount: 0`，`redHint: ''`，`statusText: playerLevel >= 80 ? '敬请期待' : 'Lv.80 解锁'`，`targetLabel: '敬请期待'`；
  5. 返回 `{ playerLevel, cards: [c0, c1, c2], serverTimeMs: ctx.now() }` 并用 `DianJiangTaiSummaryResponseSchema.parse` 校验后返回。

**B. 路由 `apps/server/src/routes/dianjiangtai.ts`**：
- `export const wave7DianjiangtaiRoutes: FastifyPluginAsync = async (app) => { ... }`（写法同其他 `routes/*.ts`）；
- 注册 `GET /dianjiangtai/summary`（外部完整路径 `/api/v1/dianjiangtai/summary`），`preHandler: requireAuth(ctx)`，`handler` 直接返回 `await getDianjiangtaiSummary(ctx, auth.playerId)`（由框架/现有 `preHandler` 鉴权注入 `auth` 对象，鉴权玩家 ID 的获取方式与 `T7-C2`（63 Inspect）的路由完全一致 —— 看 `routes/inspect-player.ts` 或 `routes/wp15-social.ts` 怎么拿 `auth.playerId`，照抄同款写法）；
- 在 `apps/server/src/routes/index.ts` 中注册 `wave7DianjiangtaiRoutes`（照抄相邻插件的 import 和 `register` 写法）。

**C. 前端 `DianJiangTaiModal.tsx`（`apps/client/src/ui/wave7/DianJiangTaiModal.tsx`）**：
- Props `{ open: boolean; onClose: () => void }`；
- 用 `<Wave7Dialog title="点将台" subtitle="神将录 · 将星录 · 名将录" testId="dianjiangtai-modal" onClose={onClose} wide>` 包裹；
- 打开时（`useEffect` 监听 `open` 变为 true）拉取 `GET /dianjiangtai/summary`（用项目统一 net helper 发请求并用 `DianJiangTaiSummaryResponseSchema.parse` 解析），同时拉取当前玩家等级刷新 `usePlayerStore`；
- 三张卡片以横向三列网格展示（窄屏自动换行 `grid-cols-1 sm:grid-cols-3 gap-4`），每张卡 `data-testid="djt-card-${card.key}"`：
  - 卡片顶部大字徽章（用神/将/名/ 三字中文艺术字块 + 对应图标 lucide `BookOpen` / `Star` / `Award`）；
  - 标题 `card.title`（`text-[16px] font-bold`）、副标题 `card.subtitle`（`text-[12px] text-mist-300`）；
  - **红点角标**：`card.redCount > 0` 时右上角渲染红色/金色圆角角标（`data-testid="djt-red-dot-${card.key}"`）显示 `card.redCount` 数字，并在卡片底部显示 `card.redHint` 提示；
  - 状态标签 `card.statusText` 与操作按钮（`min-h-[44px]`，`data-testid="djt-open-card-${card.key}"`）：
    - `!card.unlocked`：按钮 `disabled={true}`，文字显示 `card.statusText`（如「Lv.30 解锁」「Lv.80 解锁」），卡片整体稍降低透明度但仍可看清文字；
    - `card.unlocked && !card.playable`（卡 2 已达 Lv.80 但未开放）：按钮不禁用（可点击给明确反馈！铁律「可点按钮必须给反馈」的反义应用：**设为可点但点击只弹提示而非无反应** —— 设为 `disabled={false}`，点击后设置本地提示 `tipText = '名将录暂未开放，敬请期待'`），按钮文字显示「敬请期待」，卡片显示 `card.statusText`；
    - `card.unlocked && card.playable`：按钮文字为 `card.targetLabel`（「前往神将录」「前往将星录」）高亮金色；
      - **点击行为（严格按顺序）**：
        1. 先调 `onClose()` 关闭点将台弹窗（清空 `Wave7HubModalStore` 的 `kind`，避免点将台浮层盖在 Growth 面板上）；
        2. 再调用 `openWp8ViewFromExternal(targetView, openModal)`（`import { openWp8ViewFromExternal } from '../../stores/wp8-view-nav-store';`，`import { useUiStore } from '../../stores/ui-store';` 取 `openModal`）：
           - 卡 0（`shenjianglu`）传 `'general-book'`；
           - 卡 1（`jiangxinglu`）传 `'general-upgrades'`；
        3. `openWp8ViewFromExternal`（已在 §1.7 实现）内部会先 `requestView(view)` 写入 `useWp8ViewNavStore`（`nonce` 自增），再调 `openModal({ type: 'growth', initialTab: 'progression' })` 打开 Growth 面板的「兵书·升阶·星盘」页签（`GrowthPanel.tsx:38, 569-573` 中 `tab === 'progression'` 渲染 `<FeatureGate feature="wp8-progression"><Wp8ProgressionPanel /></FeatureGate>`），`Wp8ProgressionPanel` 挂载或已挂载时通过 §1.7 的 `useEffect` 自动把 `view` 切到 `'general-book'` 或 `'general-upgrades'`！
        - **关键时序验证（`T7-00-01` 底座 `wp8-view-nav-store.ts` 的 `consumeView` 时序）**：若 `GrowthPanel` 原本不在 `'progression'` 页签，`openModal({ type: 'growth', initialTab: 'progression' })` 会挂载新的 `Wp8ProgressionPanel`；若此时 `pendingView` 在组件首次 `useEffect` 中被消费（`consumeView()` 清空），由于 `requestView` 先于 `openModal` 执行，首次挂载 `useEffect` 就能读到 `pendingView` 并 `setView` 后消费，**时序 100% 正确**！测试需专门断言「先点击点将台卡片、`openModal` 被以 `{ type: 'growth', initialTab: 'progression' }` 调用，且 `useWp8ViewNavStore.getState().pendingView` 在调用 `openModal` 那一刻已经是 `'general-book'`/`'general-upgrades'`」！
- 弹窗底部加一行小字说明：「点将台聚合神将录、将星录与名将录入口；将星挑战剩余次数每日 05:00 重置。」

#### 5. 测试清单（先红后绿）

**后端 `apps/server/src/__tests__/wave7-dianjiangtai.test.ts`**：
1. `低等级玩家三卡门禁与防点进去是锁`：创建 Lv.10 玩家调 `GET /api/v1/dianjiangtai/summary` → HTTP 200，`playerLevel` 为 10；卡 0/1 的 `unlocked === false`、`playable === true`、`redCount === 0`、`statusText` 含 `Lv.30 解锁`；卡 2 的 `unlockLevel === 80`、`unlocked === false`、`playable === false`、`statusText` 为 `'Lv.80 解锁'`。
2. `Lv.30 玩家卡 0/1 解锁且红点次数计算准确`：将测试玩家等级设为 Lv.30（与 `getGameplayUnlockLevel('wp8-progression')` 一致）并准备好 WP8 初始数据 → 调接口断言卡 0/1 `unlocked === true`、`playable === true`；卡 0 `redCount === 0`；卡 1 `redCount` 为整数且 `>= 0`，与后端 WP8 `generalStar` 的 `max(0, dailyLimit - dailyUsed)` 计算值完全相等；卡 2 仍 `playable === false, redCount === 0`。
3. `Lv.85 高等级玩家卡 2 返回 unlocked=true 但 playable=false 且不发红点`：Lv.85 玩家 `redCount` 卡 2 为 0，`statusText` 为 `'敬请期待'`，`unlocked === true`（满足原版 Lv.80 展示逻辑），`playable === false`（防跳错目标）。
4. `只读无副作用与鉴权`：未登录（无 token）请求 `/api/v1/dianjiangtai/summary` 返回 401；调用前后该玩家 `players` 表与 WP8 核心状态数据（将星经验、卡片数量等）无非法变更。

**前端 `apps/client/src/__tests__/wave7-dianjiangtai-ui.test.tsx`**：
1. **三卡渲染与红点显示**：mock summary 返回 3 张卡（卡 1 `redCount: 4`），渲染 `<DianJiangTaiModal open onClose={spy} />`：显示「神将录」「将星录」「名将录」标题；`djt-red-dot-jiangxinglu` 文本为 `'4'`，卡 0 和卡 2 无 `djt-red-dot` 元素。
2. **点击跳转目标页签精确无误且先关弹窗**：mock `useUiStore` 的 `openModal`（或包装 spy），点击「前往神将录」（`djt-open-card-shenjianglu`）：断言 `onClose` 被调用、`openModal` 被以 `{ type: 'growth', initialTab: 'progression' }` 调用、且 `openModal` 被调用时 `useWp8ViewNavStore.getState().pendingView === 'general-book'`（测试完手动 `consumeView()` 清理）；点击「前往将星录」时对应 `pendingView === 'general-upgrades'`。
3. **未开放卡 2 可点给中文反馈不跳转**：mock 卡 2 `unlocked: true, playable: false, statusText: '敬请期待'`：点击 `djt-open-card-mingjianglu` 后断言 `openModal` **没有被调用**，弹窗内出现提示文字「名将录暂未开放，敬请期待」。
4. **未达等级按钮禁用**：`unlocked: false` 的卡按钮带 `disabled` 属性。

#### 6. Step Checklist、MuMu DoD 与提交

- [ ] Step 1：先写 §3 Schema 并在 `packages/shared/src/index.ts` 导出，跑 `pnpm --filter @js/shared exec tsc -p tsconfig.json --noEmit`。
- [ ] Step 2：先写后端 `wave7-dianjiangtai.test.ts` 4 个用例，运行 `pnpm --filter @js/server exec vitest run --maxWorkers=10 src/__tests__/wave7-dianjiangtai.test.ts` → RED；再实现 `services/dianjiangtai.ts` 和 `routes/dianjiangtai.ts` 并注册路由，重跑测试至全绿。
- [ ] Step 3：实现 `DianJiangTaiModal.tsx` 与 `wave7-dianjiangtai-ui.test.tsx`，按 §7（`T7-E73` §7）扩展约定修改 `Wave7HubOverlays.tsx`（加 2 行）和 `Wave7HubDockButtons.tsx`（加 1 个「点将台」按钮，`data-testid="dock-btn-dianjiangtai"`，`onClick={() => openModalKind('dianjiangtai')}`）；确认 §1.7 的 `wp8-view-nav-store.ts` 与 `Wp8ProgressionPanel.tsx` 的 `useEffect` 桥已存在（若不存在按 §1.7 原文精确落盘，**不碰 L124 初始值**），并跑一个测试验证挂载 `<Wp8ProgressionPanel />` 后触发 `requestView('general-book')` 能切换到对应内容（或用现有 WP8 测试验证旧行为未破坏：`pnpm --filter @js/client exec vitest run --maxWorkers=10` 跑 WP8 相关测试文件全绿）。
- [ ] Step 4：跑门禁与全量回归：
  ```powershell
  pnpm --filter @js/shared exec tsc -p tsconfig.json --noEmit
  pnpm --filter @js/server exec tsc -p tsconfig.json --noEmit
  pnpm --filter @js/client exec tsc -p tsconfig.json --noEmit
  pnpm --filter @js/client run check:webview-css
  pnpm --filter @js/server exec vitest run --maxWorkers=10 src/__tests__/wave7-dianjiangtai.test.ts
  pnpm --filter @js/client exec vitest run --maxWorkers=10 src/__tests__/wave7-dianjiangtai-ui.test.tsx
  ```
  全绿后精确提交：
  ```powershell
  git add packages/shared/src/index.ts `
    packages/shared/src/schemas/wave7-dianjiangtai.schema.ts `
    apps/server/src/services/dianjiangtai.ts `
    apps/server/src/routes/dianjiangtai.ts `
    apps/server/src/routes/index.ts `
    apps/server/src/__tests__/wave7-dianjiangtai.test.ts `
    apps/client/src/ui/wave7/DianJiangTaiModal.tsx `
    apps/client/src/ui/wave7/Wave7HubOverlays.tsx `
    apps/client/src/ui/wave7/Wave7HubDockButtons.tsx `
    apps/client/src/__tests__/wave7-dianjiangtai-ui.test.tsx
  git commit -m "feat(phase-7e1): T7-E72 点将台三卡聚合面板与神将录/将星录精准页签跳转及将星次数红点"
  ```
  （若本卡补做了 §1.7 的 `wp8-view-nav-store.ts` 或 `Wp8ProgressionPanel.tsx` 桥接，把这两个文件也加入 `git add` 列表。）

**MuMu + PG16 真机 DoD**：
- [ ] 从玩法抽屉底部「点将台」按钮和小秘书第 3 行「点将台」按钮均可打开点将台弹窗；两者打开时点将台正常显示，且不会与小秘书重叠。
- [ ] 用 Lv.25 账号查看：卡 0「神将录」与卡 1「将星录」按钮显示禁用态「Lv.30 解锁」，卡 2 显示「Lv.80 解锁」，均无红点。
- [ ] 将测试账号升到 Lv.30 后重新打开点将台：卡 0、卡 1 变为可点「前往神将录」「前往将星录」；若当日将星挑战有剩余次数，卡 1 右上角出现数字红点角标并显示剩余次数提示；卡 2 仍显示「Lv.80 解锁」。
- [ ] 点击卡 0「前往神将录」：点将台弹窗自动关闭，打开「兵书·升阶·星盘」面板，且 `Wp8ProgressionPanel` 内高亮激活的子页签为「**神将录**」（不是默认的「将星挑战」！）；再打开点将台点卡 1「前往将星录」：面板内自动切到「**将星录**」子页签（即便面板先前已经打开着也立即响应切换！）。
- [ ] 将测试账号升到 Lv.80 后重新打开点将台：卡 2 显示「敬请期待」与「Lv.80」说明文案，点击后弹出/显示「名将录暂未开放，敬请期待」中文提示，不跳转到任何错误页面、不白屏。

---

### `T7-E71` 71 俱乐部团购福利会（VIP / 明月仙子 / 紫护符 / 紫宝石 / 灵兽 / 灵气树 / 商铺 七类全服团购福利）落地任务卡

> **一句话目标**：严格按原版 `ClubUI.cs` 的七类团购分支与双门槛（全服指标 `need_num` + 个人条件 `self_need_num` / `spectator` 旁观共享规则）落地原版「福利会团购」活动：完整上线新版 `groupon_new_templates` 40 档（并支持通过种子 `activeEdition` 切换到经典 `groupon_templates` 11 档，与原版 `Global.isNewNewbieActivity` 二选一开关一致），实现 10 种 `award_type` 真实奖励发放与终身一次防重复领取（对应原版 `Character.getGroupOnGot(idgroupon)`），提供 7 个分类页签的福利会弹窗并与 P97 团购商城彻底隔离。

#### 1. 基本信息与文件清单

- **对应 BACKLOG**：`71 俱乐部`（BACKLOG 编号 71「俱乐部」，经原版 `ClubUI.cs` 逐行核实，其团购福利模块真实形态为**七类全服团购福利会**（VIP、明月仙子、紫护符、紫宝石、灵兽、灵气树/豪树、商铺/豪宅）—— 注意原版客户端文件名 `ClubUI.cs` 的英文 Club 对应「福利会/俱乐部福利」，**不是同盟公会（Guild）系统**！本卡落地名为「俱乐部福利会」，不改动 WP13/WP14 的同盟 `guild` 系统！）。
- **分支与 worktree**：`feat/phase-7e1-hub`（`E:\google\workspace\js\worktrees\phase-7e1`）。**必须在 `T7-E73` 和 `T7-E72` 完成后在同一分支顺序执行**（复用 `wave7-hub-modal-store.ts` 的 `'club'` kind、`Wave7HubOverlays.tsx` 和 `Wave7HubDockButtons.tsx`）。
- **文件白名单**：
  - **新建种子（1 个）**：`data/tables/seed/wave7-club-groupon.json`（附录 A `--only=wave7-club-groupon.json` 生成）。
  - **新建共享契约与纯逻辑（2 个）**：
    1. `packages/shared/src/schemas/wave7-club-groupon.schema.ts`（在 `packages/shared/src/index.ts` 加导出）
    2. `packages/shared/src/formulas/wave7-club-groupon.ts`（窗口计算、单档资格判定、中文文案格式化纯函数，无 DB 依赖，在 `packages/shared/src/index.ts` 加导出）
  - **新建服务端（3 个）**：
    1. `apps/server/src/db/wave7-club-groupon.schema.ts`（1 张领奖记录表双方言 Drizzle + DDL + `ensureWave7ClubGrouponSchema`）
    2. `apps/server/src/services/wave7-club-groupon.ts`
    3. `apps/server/src/routes/wave7-club-groupon.ts`
  - **新建前端（1 个）**：`apps/client/src/ui/wave7/ClubWelfareModal.tsx`（7 分类页签福利会弹窗）。
  - **新建测试（3 个）**：
    1. `packages/shared/src/__tests__/wave7-club-groupon.test.ts`
    2. `apps/server/src/__tests__/wave7-club-groupon.test.ts`
    3. `apps/client/src/__tests__/wave7-club-groupon-ui.test.tsx`
  - **修改既有文件（精确小改动）**：
    - `packages/shared/src/index.ts`：追加 2 行导出（schema 与 formula）；
    - `apps/server/src/routes/index.ts`：注册 `wave7ClubGrouponRoutes`；
    - `apps/server/src/db/backup-repository.ts`：把 `wave7_club_groupon_claims` 加入 `BACKUP_TABLE_EXCLUSIONS`；
    - `apps/client/src/ui/wave7/Wave7HubOverlays.tsx`：加 1 行 import + 1 行 `<ClubWelfareModal open={kind === 'club'} onClose={close} />`；
    - `apps/client/src/ui/wave7/Wave7HubDockButtons.tsx`：追加 1 个「俱乐部福利会」按钮（`data-testid="dock-btn-club-welfare"`）。
- **不改的文件**：`ClubUI` 对应的 P97 商城/限时团购文件、`ui-store.ts`、同盟 `guild` 相关表与服务。

#### 2. 原版真源与证据（`ClubUI.cs` 逐行核实与文案铁证）

1. **协议命令号与结构（原版客户端真实网络协议）**：
   - 刷新请求：`ClubUI.cs:1492-1493` → `CSGroupOnRefresh_0x396`，cmd **918**（`0x396`）；回包 `SCGroupOnRefresh_0x396` 含 `isOpen: bool` 与全服计数字段 `serverVipNum, serverMingyueNum, serverPurpleAmulet, serverPurpleGem, serverSpirit3, serverSpirit4, serverSpirit5, serverGoldTree, serverGoldShop`（`ClubUI.cs:1505-1518` 逐一赋值到 `m_server...` 字段；登录时 `LoginUI.cs:1461-1471` 也从 `sCPlayerInfo.grouponnums[0..8]` 这 **9 个槽**初始化这 9 个全服计数，`grouponnums` 长度 9 与这 9 个指标一一对应！）。
   - 旧版领奖：`ClubUI.cs:1524-1531` → `cs_groupon_get_award(idgroupon)`，包类 `CSGroupOnGetAward_0x397`，cmd **919**（`0x397`）。
   - 新版领奖：`ClubUI.cs:1556-1563` → `cs_groupon_new_get_award(idgroupon)`，包类 `CSGroupOnNewGetAward_0x3B7`（字段仅 `idgroupon: uint`），cmd **951**（`0x3B7`）。
   - 领奖防重：客户端判断 `Global.character_.getGroupOnGot(idgroupon)`（`ClubUI.cs` L634/650/669/696/711/764 等），为 true 即显示「已领取」不可再领 —— 原版按 `idgroupon` **布尔终身位图**防重，不在每天重置！
2. **`Global.isNewNewbieActivity` 新旧模板二选一开关（关键！）**：
   - `ClubUI.cs:395` `if (Global.isNewNewbieActivity)`、`L617 New_Iphone_DrawVip()`（遍历新版 4 档 + 4 档）对比 `L684 Iphone_DrawVip()`（遍历 `groupon_template` 旧表）—— **同一个玩家同一时刻只会看到其中一套模板**，原版绝不会同时展示两套 `id=1..11` 的表！
   - 本任务单落地方式：种子字段 `activeEdition`（默认 `'new'`，用 `newTemplates` 40 行；若改为 `'legacy'` 则全服切换为 `legacyTemplates` 11 行）。前端只渲染当前激活版本 `edition` 返回的页签和档位，**不做新旧两套并列混领**，与原版 `isNewNewbieActivity` 逻辑 100% 一致。
3. **七类 `groupon_type` 的官方语义与判定源码行号**（全部在 `ClubUI.cs` 找到铁证，不是拍脑袋猜）：

   | `groupon_type` | 活动名称（原版字段/方法 + 文案依据） | 全服计数字段（`grouponnums` 下标） | 个人条件（`spectator=false` 普通档） | 原版行号与文案证据 |
   | --- | --- | --- | --- | --- |
   | 1 | **VIP 福利团** | `m_serverVipNum`（`grouponnums[0]`）：全服 VIP 玩家人数 | 本人 `VIPLEVEL > 0`（js-next `players.vipLevel > 0`） | L654 `if (Global.character_.VIPLEVEL > 0)`；`texts 21488`「已成为」/`21489`「未成为VIP」；不满足时 L661 弹 `21503`「此奖励需通过充值成为VIP方可获得…」 |
   | 2 | **明月仙子福利团** | `m_serverMingyueNum`（`grouponnums[1]`）：全服拥有明月仙子的玩家人数 | 已招募明月仙子（SP）（js-next 拥有 `templateId === 'hero_gen_211'` 的武将） | `texts 21490`「已招募明月仙子(SP)」/`21491`「未招募明月仙子(SP)」、L808 显示绿色「已拥有」(`21651`)；L791 弹 `21504`「此奖励需通过招募明月仙子方可领取…」 |
   | 3 | **紫护符福利团** | `m_serverPurpleAmulet`（`grouponnums[2]`）：全服已镶嵌紫品及以上护符总件数 | 个人已装备紫护符件数 `GetAmuletCount()` ≥ `self_need_num` | L889–900 `GetAmuletCount()`：遍历护符 `quality >= 4` 且 `slot != 254 && slot != byte.MaxValue`（已镶嵌在槽位上）；L938–939 显示 `min(count, self_need_num)/self_need_num`；L979 检查 `GetAmuletCount() >= self_need_num`，不满足弹 `21505`「此奖励需通过满足所需护符数量的条件方可领取…」 |
   | 4 | **紫宝石福利团** | `m_serverPurpleGem`（`grouponnums[3]`）：全服已镶嵌紫品及以上宝石总颗数 | 个人已镶嵌紫宝石颗数 `GetGemCount()` ≥ `self_need_num` | L902–912 `GetGemCount()`：`quality >= 4` 且 `slot` 非未镶嵌标记；L947–952 双进度展示；L991 检查 `GetGemCount() >= self_need_num`，不满足弹 `21507`「此奖励需通过满足所需宝石数量的条件…」 |
   | 5 | **灵兽福利团** | `m_serverSpirit3 / 4 / 5`（`grouponnums[4..6]`）：全服灵兽达到对应阶位的玩家人数（按 `self_need_num` 区分 3/4/5 阶档） | 灵兽形态阶位 `idspirit_beast >= self_need_num`（`self_need_num` 此处是 **`spirit_beast` 主键 ID = 灵兽阶位**：`3`=角龙、`4`=蟠龙、`5`=应龙，**不是数量**！） | L1131 `Global.getTemplate("spirit_beast", (uint)self_need_num)` 取 `spirit_beast.name` 显示目标灵兽名；L1150 `if (Global.character_.spirit.idspirit_beast >= self_need_num)` 显示绿色 `texts 21651`「已拥有」；不满足提示文案 `21652`「此奖励需通过升级灵兽至所需等级方可领取…」；`CheckLingShouAward` L525–551 |
   | 6 | **灵气树福利团（原表字段名 GoldTree / 方法 `CheckHaoShuAward`）** | `m_serverGoldTree`（`grouponnums[7]`）：全服灵气树达标人数/数量 | 个人灵气树扩建达标（原版 `self_need_num` 普通档均为 1，即拥有灵气树/完成灵气树扩建即可） | L554 `CheckHaoShuAward()`（遍历 `id = i+29` 普通档与 `i+32` 旁观档）与 L1279–1318；未达标提示 **`texts 21653`「请前往主城点击灵气树进行豪华灵气树的扩容」** —— 铁证证明原版该福利叫**灵气树扩容**！js-next 主城对应建筑：**灵泉 `SPIRIT_SPRING`**（中文标签「灵泉」） |
   | 7 | **商铺福利团（原表字段名 GoldShop / 方法 `CheckHaoZhaiAward`）** | `m_serverGoldShop`（`grouponnums[8]`）：全服商铺达标人数/数量 | 个人商铺扩建达标（普通档 `self_need_num` 均为 1） | L570 `CheckHaoZhaiAward()`（遍历 `id = i+35` 普通档与 `i+38` 旁观档）与 L1346–1385；未达标提示 **`texts 21654`「请前往主城点击商铺进行豪华商铺的扩容」** —— 铁证证明原版该福利是**商铺扩容**（`CheckHaoZhai` 名字是历史命名，实际文案为「商铺」）！js-next 主城对应商业建筑：**钱庄 `BANK`**（中文标签「钱庄」，自研明确映射并写进种子 `rules`） |

4. **`spectator` 字段的官方真实含义（从 `ClubUI.cs` 代码分支逐行证实，极其关键！）**：
   - 40 行新版模板按 `spectator` 分为两组（每类前 N 行 `spectator=false` 普通档 + 后 M 行 `spectator=true` 旁观共享档）：
     - 例如 type 1：`id 1..4`（`spectator=false`，奖励为强化石/铜钱/铭石/灵气）与 `id 12..15`（`spectator=true`，奖励为 2万/4万/6万/8万铜钱）。
   - 看 `ClubUI.cs` L634 vs L650–661 的按钮逻辑差异：
     - L634 对应 `id = i + 12`（**`spectator=true` 组**）：`if (!Global.character_.getGroupOnGot(num2) && m_serverVipNum >= groupon_new_template2.need_num)` 即可调 `cs_groupon_new_get_award(num2)` —— **没有 `VIPLEVEL > 0` 个人门槛！** 全服人数达标，非 VIP 玩家也能领这档全服共享奖励！
     - L650 对应 `id = i + 1`（**`spectator=false` 组**）：先判全服 `m_serverVipNum >= need_num`，进入后 **L654 还要 `if (Global.character_.VIPLEVEL > 0)` 才发奖**，否则弹 `21503` 提示！
   - 同理 `CheckLingShou` L1156（普通档在别处还要求灵兽个人条件）、护符 L977–991（先判 `m_server... >= need_num` 再判 `GetAmuletCount() >= self_need_num`）—— 全部印证 **`spectator=true` = 全服达标即可领的「全服共享旁观档」；`spectator=false` = 需「全服达标 + 个人门槛达标」双满足的「个人进阶档」**！
   - 本任务单严格按此规则实现，UI 上对 `spectator=true` 的卡片标一个「全服共享」金色小标签，并注明「无需个人门槛，全服进度达成即可领取」；对 `spectator=false` 的卡片同时显示两条进度（上方「全服进度 `min(serverVal, needNum)/needNum`」，下方「个人条件：当前值/需求值 或 已达成/未达成」），进度条清晰可见、一目了然。
5. **原版开服活动时间窗（`DrawTime` L586–615）**：
   - 原版活动绑定开服时间 `Global.serverOpenTimeTest` 与 `CalcServerOpenRefreshDaysTest()`（L386）：灵气树/商铺/灵兽在 `Global.isNewNewbieActivity` 下开服前 3 天开放（`CalcServerOpenRefreshDaysTest() < 3`），`DrawTime` 中灵兽窗口为开服 + 3 天至 + 6 天，其余普通窗口为开服起 2 天（`L602-603: num = serverOpenTime, num2 = serverOpenTime + 172800`），时间展示模板 `texts 21437`「{0}月{1}日5点——{2}月{3}日5点」。
   - **本任务单落地拍板**：种子 `rules.scheduleMode` 默认 **`'all_open'`**（长期开放随时可玩，保证任何已开服多日的测试服和玩家都能完整体验，UI 活动期栏显示「福利活动长期开放中」），同时实现纯函数 `resolveGrouponWindow(nowMs, openServerTimeMs, grouponType, scheduleMode)` 支持 `'origin'` 开服窗口模式（当 `scheduleMode === 'origin'` 时按开服天数窗口限制领取并在 UI 显示对应活动期限与倒计时），纯函数单测覆盖 `'origin'` 的边界。
6. **奖励类型 `award_type` 映射核验（40 行 + 11 行全部出现的 `award_type`）**：
   - 出现值集合为 `{4, 5, 6, 9, 10, 30, 50, 51, 52, 65}`：
     - `4` 铜钱（`COPPER`）、`5` 灵气（`SPIRIT`）、`6` 战魂（`ORIGINAL_TREASURE_REWARD_SPECS[6]` 已核实为 `CURRENCY('practice')` 修炼/战魂值，UI 展示标签用「战魂」并注原值数量）、`9` 仙果、`10` 强化石、`30` 铭石、`50` 青龙珠、`51` 黑龙珠、`52` 黄龙珠、`65` 建材；
   - 发奖统一走 §1.5 底座 `grantClubAward(repos, tables, playerId, awardType, awardParam, now)`（`apps/server/src/services/wave7-rewards.ts` 已提供，`grantOriginalTreasureTriples` 对未映射类型 fail-loud 抛错回滚，绝不静默吞奖）；
   - 展示中文标签映射函数 `clubAwardLabel(type, param)` 写死在共享公式模块（前端预览与后端到账消息共用同一函数，保证预览文本与领取后弹出的文本一字不差）：
     `4 → '铜钱'`、`5 → '灵气'`、`6 → '战魂'`、`9 → '仙果'`、`10 → '强化石'`、`30 → '铭石'`、`50 → '青龙珠'`、`51 → '黑龙珠'`、`52 → '黄龙珠'`、`65 → '建材'`（格式 `` `${label} ×${param.toLocaleString('en-US')}` ``）。
   - 写进后端集成测试第 1 条：**遍历种子所有 `awardType` 的 10 种不同值，逐个真实调用 `grantClubAward` 发放，断言全部成功不抛 `UNMAPPED_TREASURE_TYPE`、且对应玩家资产字段真实增加**（若发现某一种奖励类型在原版映射中是特殊容器如灵兽仙果在 `player_spirit_state.spirit_fruit` 而非 `wp7_player_currencies`，按实际 `applyRewards` 落点断言对应字段增量，并在 `clubAwardLabel` 保持中文名「仙果」不变！）。

#### 3. 自研参数拍板与周期/防重规则汇总

| 规则项 | 拍板定值 | 说明与依据 |
| --- | --- | --- |
| 解锁等级 `minPlayerLevel` | **20** | 原版 `texts 21506`「请通关更多关卡来获取相关系统的开启条件」（护符/宝石等系统需一定进度解锁），js-next 取主公 Lv.20 作为福利会开启门槛（种子 `rules.minPlayerLevel` 可配置，与 73 小秘书「俱乐部福利会」`minLevel: 20` 完全对齐！）；未登录拦截走 `requireAuth`，等级不足返回 403 `PREREQUISITE_NOT_MET` |
| 开放模式 `scheduleMode` | `'all_open'`（默认）/ `'origin'`（可选） | `'all_open'` 随时开放；`'origin'` 按原版开服时间窗口（前 3 天灵气树/商铺类开放、灵兽开服+3 天至+6 天等规则在 `resolveGrouponWindow` 纯函数中写死，单测覆盖） |
| 主键与周期 | `wave7_club_groupon_claims` 主键 `(player_id, template_id)` | 与原版 `getGroupOnGot(idgroupon)` 终身布尔位图一致：**同一 `template_id` 每个玩家只能领取一次**，跨天不重置（不引入每日刷新，防止每天白嫖无限刷建材与龙珠宝珠破坏经济！）；`template_scope` 列只作审计记录当前 `activeEdition` |
| 全服统计口径 | `type 1` VIP 人数；`type 2` 拥有 `hero_gen_211` 的去重玩家数；`type 3` 全服紫护符件数（`quality>=4 AND equippedHeroId != null`）；`type 4` 全服紫宝石颗数（`quality>=4 AND equippedAmuletId != null AND socketIndex != null`）；`type 5` 灵兽 `tier >= selfNeedNum` 的去重玩家数；`type 6` 拥有 `SPIRIT_SPRING` 建筑且 `level >= Math.max(1, selfNeedNum)` 的玩家数；`type 7` 拥有 `BANK` 建筑且 `level >= Math.max(1, selfNeedNum)` 的玩家数 | 全部基于 js-next **真实表列**（`players.vipLevel`、`player_heroes.templateId`、`getWp10Tables().wp10Amulets/wp10Gems`、`player_spirit_state.tier`、`player_buildings.buildingType/level`）；type 6/7 的 `selfNeedNum` 在 `spectator=false` 普通档为 `1`、在 `spectator=true` 旁观档为 `0`（旁观档不校验个人条件，因此聚合时用 `Math.max(1, selfNeedNum)` 统计达标玩家人数，保证全服分母口径一致不随 `rank` 混淆） |
| 个人条件文案与映射 | 灵兽 `type 5` 个人判定用 `tier >= selfNeedNum`（`tier` 为 `player_spirit_state.tier` 已解锁最高灵兽阶，默认 1） | 原版 `Global.character_.spirit.idspirit_beast >= self_need_num` 对应灵兽形态阶位，js-next 用已解锁最高阶 `tier` 判定（避免切到低阶出战皮肤导致已拥有高阶灵兽的玩家反而显示未达成），UI 文案显示目标灵兽中文名（`spiritBeastNames[selfNeedNum]`：「角龙」「蟠龙」「应龙」）与「已拥有/未拥有」 |
| 全服缓存策略 | 仅展示查询（`GET /club-groupon/state`）可用 5 秒 TTL 进程内缓存全服统计（种子 `rules.statsCacheTtlMs = 5000`）；**领取接口在事务内实时重新查询全服指标（`bypassCache`），绝不使用缓存值判奖** | 防止玩家利用缓存过期窗口在已掉出条件时仍领到奖励（例如护符临时卸下再秒领） |

#### 4. 种子文件 `data/tables/seed/wave7-club-groupon.json` 与 Schema

- **生成命令**：`node scripts/extract/emit-wave7-seeds.mjs --only=wave7-club-groupon.json`。
- **顶层字段与结构（与后端 Zod 严格一致）**：
  - `version: 1`
  - `sourceNote: string`
  - `activeEdition: 'new'`（`'new' | 'legacy'`）
  - `newTemplates`: 40 项 `{ id: number, grouponType: number (1..7), rank: number, awardType: number, awardParam: number, needNum: number, selfNeedNum: number, spectator: boolean }`
  - `legacyTemplates`: 11 项（同结构；legacy 的 `spectator` 全为 `false`）
  - `spiritBeastNames`: `Record<string, string>`（`{ "3": "角龙", "4": "蟠龙", "5": "应龙" }`）
  - `rules`: `{ minPlayerLevel: 20, scheduleMode: 'all_open' | 'origin', buildingTypeForTree: 'SPIRIT_SPRING', buildingTypeForShop: 'BANK', mingyueHeroTemplateId: 'hero_gen_211', statsCacheTtlMs: 5000 }`

**共享 Schema `packages/shared/src/schemas/wave7-club-groupon.schema.ts`（完整代码）**：

```ts
import { z } from 'zod';

export const GrouponEditionSchema = z.enum(['new', 'legacy']);
export type GrouponEdition = z.infer<typeof GrouponEditionSchema>;

export const ClubGrouponTabViewSchema = z.object({
  grouponType: z.number().int().min(1).max(7),
  title: z.string().min(1),
  description: z.string().min(1),
  serverValue: z.number().int().min(0),
  // 该分类下按 id 升序排列的档位列表（普通档在前或按模板 id 原序展示均可，这里按模板 id 升序原序展示）
  items: z
    .array(
      z.object({
        templateId: z.number().int(),
        rank: z.number().int(),
        awardType: z.number().int(),
        awardParam: z.number().int(),
        rewardLabel: z.string().min(1),
        needNum: z.number().int().min(0),
        selfNeedNum: z.number().int().min(0),
        spectator: z.boolean(),
        serverCurrent: z.number().int().min(0),
        serverDone: z.boolean(),
        selfLabel: z.string().min(1),
        selfCurrentText: z.string().min(1),
        selfDone: z.boolean(),
        claimed: z.boolean(),
        canClaim: z.boolean(),
        buttonLabel: z.string().min(1),
        windowOpen: z.boolean(),
      }),
    )
    .min(1),
});
export type ClubGrouponTabView = z.infer<typeof ClubGrouponTabViewSchema>;

export const ClubGrouponStateResponseSchema = z.object({
  unlocked: z.boolean(),
  requiredLevel: z.number().int(),
  currentLevel: z.number().int(),
  edition: GrouponEditionSchema,
  scheduleMode: z.enum(['all_open', 'origin']),
  scheduleBannerText: z.string().min(1),
  rulesText: z.string().min(1),
  tabs: z.array(ClubGrouponTabViewSchema).length(7),
  serverTimeMs: z.number().int(),
});
export type ClubGrouponStateResponse = z.infer<typeof ClubGrouponStateResponseSchema>;

export const ClubGrouponClaimRequestSchema = z.object({
  templateId: z.number().int().min(1).max(100),
  requestId: z.string().min(8).max(64),
});
export type ClubGrouponClaimRequest = z.infer<typeof ClubGrouponClaimRequestSchema>;

export const ClubGrouponClaimResponseSchema = z.object({
  ok: z.literal(true),
  templateId: z.number().int(),
  claimed: z.boolean(),
  alreadyClaimed: z.boolean(),
  rewardLabels: z.array(z.string()),
  message: z.string(),
});
export type ClubGrouponClaimResponse = z.infer<typeof ClubGrouponClaimResponseSchema>;
```

#### 5. 共享纯逻辑 `packages/shared/src/formulas/wave7-club-groupon.ts`（完整可编译代码）

负责 7 个分类标题/说明、奖励中文标签映射、原版提示文案映射、`scheduleMode` 窗口计算与单档资格判定（纯函数，供后端组装视图与前端本地预检查共用，避免前后端文案不一致）：

```ts
export type GrouponEditionKey = 'new' | 'legacy';
export type GrouponScheduleMode = 'all_open' | 'origin';

export interface GrouponTemplateLike {
  readonly id: number;
  readonly grouponType: number;
  readonly rank: number;
  readonly awardType: number;
  readonly awardParam: number;
  readonly needNum: number;
  readonly selfNeedNum: number;
  readonly spectator: boolean;
}

export const CLUB_GROUPON_TAB_META: Readonly<Record<number, { title: string; description: string }>> = {
  1: { title: 'VIP福利', description: '全服VIP主公人数达标解锁，个人已成为VIP可领进阶礼包，全服共享档人人可领。' },
  2: { title: '明月仙子', description: '全服招募明月仙子(SP)的主公人数达标解锁，招募明月仙子可领个人进阶档。' },
  3: { title: '紫护符福利', description: '全服镶嵌的紫品及以上护符总数达标解锁，个人已镶嵌护符数量满足条件可领进阶档。' },
  4: { title: '紫宝石福利', description: '全服镶嵌的紫品及以上宝石总数达标解锁，个人已镶嵌宝石颗数满足条件可领进阶档。' },
  5: { title: '灵兽福利', description: '全服高阶灵兽主公人数达标解锁，个人已拥有对应阶灵兽（角龙/蟠龙/应龙）可领进阶档。' },
  6: { title: '灵气树福利', description: '全服灵气树（灵泉）扩建人数达标解锁，扩建个人灵气树后可领进阶档与建材奖励。' },
  7: { title: '商铺福利', description: '全服商铺（钱庄）扩建人数达标解锁，扩建个人商铺后可领进阶档与建材奖励。' },
};

const AWARD_LABELS: Readonly<Record<number, string>> = {
  4: '铜钱',
  5: '灵气',
  6: '战魂',
  9: '仙果',
  10: '强化石',
  30: '铭石',
  50: '青龙珠',
  51: '黑龙珠',
  52: '黄龙珠',
  65: '建材',
};

export function clubAwardLabel(awardType: number, awardParam: number): string {
  const label = AWARD_LABELS[awardType] ?? `奖励(${awardType})`;
  return `${label} ×${Math.max(0, Math.floor(awardParam)).toLocaleString('en-US')}`;
}

export function clubSelfFailMessage(grouponType: number): string {
  switch (grouponType) {
    case 1:
      return '此奖励需成为VIP方可领取（需满足全服进度且个人已成为VIP）。';
    case 2:
      return '此奖励需招募明月仙子方可领取（需满足全服进度且个人已招募明月仙子）。';
    case 3:
      return '此奖励需通过满足所需护符数量的条件方可领取，请镶嵌更多紫品护符。';
    case 4:
      return '此奖励需通过满足所需宝石数量的条件方可领取，请镶嵌更多紫品宝石。';
    case 5:
      return '此奖励需通过升级灵兽至所需阶段方可领取，请前往灵兽养成提升灵兽阶位。';
    case 6:
      return '请前往主城灵泉（灵气树）进行灵气树扩建后再来领取。';
    case 7:
      return '请前往主城钱庄（商铺）进行商铺扩建后再来领取。';
    default:
      return '尚未满足该奖励的领取条件。';
  }
}

/** 原版开服窗口：grouponType 5（灵兽）在开服后第 3 天到第 6 天；其余类型在开服后第 0~2 天（参照 DrawTime 与 CalcServerOpenRefreshDaysTest<3）。 */
export function resolveGrouponWindow(
  nowMs: number,
  openServerTimeMs: number,
  grouponType: number,
  scheduleMode: GrouponScheduleMode,
): { open: boolean; windowStartMs: number; windowEndMs: number | null } {
  const dayMs = 86_400_000;
  if (scheduleMode === 'all_open' || openServerTimeMs <= 0) {
    return { open: true, windowStartMs: 0, windowEndMs: null };
  }
  const offsetDays = grouponType === 5 ? 3 : 0;
  const spanDays = 3; // 覆盖原版 L597/L603 +2天/+3天及天数取整刷新窗口，取安全 3 天周期并在测试锁死
  const windowStartMs = openServerTimeMs + offsetDays * dayMs;
  const windowEndMs = windowStartMs + spanDays * dayMs;
  return { open: nowMs >= windowStartMs && nowMs < windowEndMs, windowStartMs, windowEndMs };
}

/** 单档是否可领纯判定：窗口开 + 全服达标 + （spectator 或 个人达标） + 未领。 */
export function isGrouponItemClaimable(input: {
  readonly spectator: boolean;
  readonly serverDone: boolean;
  readonly selfDone: boolean;
  readonly claimed: boolean;
  readonly windowOpen: boolean;
}): boolean {
  if (input.claimed || !input.windowOpen || !input.serverDone) return false;
  if (!input.spectator && !input.selfDone) return false;
  return true;
}

export function grouponButtonLabel(input: {
  readonly claimed: boolean;
  readonly canClaim: boolean;
  readonly windowOpen: boolean;
  readonly serverDone: boolean;
  readonly selfDone: boolean;
  readonly spectator: boolean;
}): string {
  if (input.claimed) return '已领取';
  if (!input.windowOpen) return '活动未开放';
  if (input.canClaim) return '领取奖励';
  if (!input.serverDone) return '全服未达成';
  if (!input.spectator && !input.selfDone) return '个人未达成';
  return '暂不可领';
}
```

> **关于 `resolveGrouponWindow` 的窗口天数取值**：原版 `DrawTime` L603 普通窗口终点为 `+172800`（2 天）或 L598 `+259200`（3 天，代码里 `num3` 被反编译器折叠成了常量分支），且判断函数用 `CalcServerOpenRefreshDaysTest() < 3`（开服第 0/1/2 天共 3 天，`05:00` 刷新日切）。为避免把边界做成模棱两可的 2 天/3 天二选一，本卡统一规定 `'origin'` 模式按 `CalcServerOpenRefreshDaysTest() < 3`（开服 0~2 天，跨度 3 天）+ 灵兽第 3~5 天（`offsetDays=3, spanDays=3`，即第 3~5 天至第 6 天 00:00 前），在单测中按 `spanDays = 3` 断言边界（第 0 天开、第 2 天 23:59 开、第 3 天整点普通档关闭而灵兽档开启、第 6 天整点灵兽档也关闭），明确一致可测！UI 默认 `'all_open'` 不受影响。

#### 6. 数据库 Schema `apps/server/src/db/wave7-club-groupon.schema.ts`（完整代码）

**1 张表 `wave7_club_groupon_claims`**：
- 列：`player_id` TEXT、`template_id` INTEGER（ `${big}` ）、`template_scope` TEXT（`'new'`/`'legacy'`）、`award_type` INTEGER、`award_param` INTEGER、`claimed_at` INTEGER；
- 主键：`(player_id, template_id)`；普通索引：`idx_wave7_club_groupon_player (player_id)`；
- 备份策略：`backup: false` —— 加入 `BACKUP_TABLE_EXCLUSIONS`：`'wave7_club_groupon_claims'` → `'俱乐部福利会领奖凭证，回滚可重复领取团购奖励'`（并在测试中断言它不出现在备份导出 `tables` 里）。

**完整代码**（复制保存为 `apps/server/src/db/wave7-club-groupon.schema.ts`）：

```ts
import {
  integer as sqliteInteger,
  sqliteTable,
  text as sqliteText,
  primaryKey as sqlitePrimaryKey,
} from 'drizzle-orm/sqlite-core';
import {
  bigint as pgBigint,
  pgTable,
  text as pgText,
  primaryKey as pgPrimaryKey,
} from 'drizzle-orm/pg-core';
import { getActiveSchemaDialect } from './schema.js';
import { ensureWave7ModuleSchema, type Wave7DdlDialectTypes } from './wave7-ddl.js';
import type { DatabaseHandle } from './client.js';

const pgInt = (name: string) => pgBigint(name, { mode: 'number' });

const wave7ClubGrouponClaimsSqlite = sqliteTable(
  'wave7_club_groupon_claims',
  {
    playerId: sqliteText('player_id').notNull(),
    templateId: sqliteInteger('template_id').notNull(),
    templateScope: sqliteText('template_scope').notNull().default('new'),
    awardType: sqliteInteger('award_type').notNull().default(0),
    awardParam: sqliteInteger('award_param').notNull().default(0),
    claimedAt: sqliteInteger('claimed_at').notNull().default(0),
  },
  (t) => [
    sqlitePrimaryKey({ columns: [t.playerId, t.templateId] }),
  ],
);

const wave7ClubGrouponClaimsPg = pgTable(
  'wave7_club_groupon_claims',
  {
    playerId: pgText('player_id').notNull(),
    templateId: pgInt('template_id').notNull(),
    templateScope: pgText('template_scope').notNull().default('new'),
    awardType: pgInt('award_type').notNull().default(0),
    awardParam: pgInt('award_param').notNull().default(0),
    claimedAt: pgInt('claimed_at').notNull().default(0),
  },
  (t) => [
    pgPrimaryKey({ columns: [t.playerId, t.templateId] }),
  ],
);

export type Wave7ClubGrouponClaimRow = typeof wave7ClubGrouponClaimsSqlite.$inferSelect;

export function getWave7ClubGrouponTables(
  dialect: ReturnType<typeof getActiveSchemaDialect> = getActiveSchemaDialect(),
) {
  const sqliteTables = { wave7ClubGrouponClaims: wave7ClubGrouponClaimsSqlite };
  const pgTables = { wave7ClubGrouponClaims: wave7ClubGrouponClaimsPg };
  return (dialect === 'postgres' ? pgTables : sqliteTables) as unknown as typeof sqliteTables;
}

function clubGrouponStatements({ big }: Wave7DdlDialectTypes): string[] {
  return [
    `CREATE TABLE IF NOT EXISTS wave7_club_groupon_claims (
      player_id TEXT NOT NULL,
      template_id ${big} NOT NULL,
      template_scope TEXT NOT NULL DEFAULT 'new',
      award_type ${big} NOT NULL DEFAULT 0,
      award_param ${big} NOT NULL DEFAULT 0,
      claimed_at ${big} NOT NULL DEFAULT 0,
      PRIMARY KEY (player_id, template_id)
    )`,
    `CREATE INDEX IF NOT EXISTS idx_wave7_club_groupon_player ON wave7_club_groupon_claims (player_id)`,
  ];
}

export function ensureWave7ClubGrouponSchema(handle: DatabaseHandle): Promise<void> {
  return ensureWave7ModuleSchema(handle, 'wave7-club-groupon-v1', (types) =>
    clubGrouponStatements({ big: types.big, real: types.real }),
  );
}

```

#### 7. Service `apps/server/src/services/wave7-club-groupon.ts` 精确规格

**种子加载**：用 §1.4 的 `loadWave7Seed(tablesDir, 'wave7-club-groupon.json', ClubGrouponSeedSchema)`（`ClubGrouponSeedSchema` 为 `z.object({ ... })` 按 §4 结构写全：40 行 `newTemplates` 用 `.length(40)`、11 行 `legacyTemplates` 用 `.length(11)`、`rules` 字段类型一一对应，先 `z.object` 所有字段再 `.passthrough()` 或 `.strict()` —— 用默认非 strict 的 `z.object` 即可容忍未来新增字段，同时保证所有必需字段类型正确）。

**内部 `loadServerCountersTx(exec, templates)`（事务内实时执行，绝不走缓存，返回全服 9 项指标快照供各 `groupon_type` 取用）**：
为避免重复扫描，一次性按类别做批量聚合（所有表均用真实 Drizzle 表对象）：
- 导入：
  - `import { and, count, eq, gte, isNotNull, sql } from 'drizzle-orm';`
  - `import { playerBuildings, playerHeroes, playerSpiritState, players } from '../db/schema.js';`（已在 facade `schema.ts` 确认这 4 个符号全部导出！）
  - `import { getWp10Tables } from '../db/wp10-equipment-tech.schema.js';`（先 Grep `export function getWp10Tables` 确认其导出文件路径是 `db/wp10-equipment-tech.schema.ts` 还是 `services/wp10-equipment-tech.ts` —— 前面已实证在 **`apps/server/src/db/wp10-equipment-tech.schema.ts`** 导出！按此路径 import）。
- 计算以下数值（每个 `tx.select({ n: count() }).from(...).where(...)` 返回 `Array<{ n: number }>`，取 `rows[0]?.n ?? 0`）：
  1. `serverVipCount`：`players` 表 `gte(players.vipLevel, 1)` 的 `count()`；
  2. `serverMingyuePlayerCount`：`playerHeroes` 表 `eq(playerHeroes.templateId, rules.mingyueHeroTemplateId)` 的 **`COUNT(DISTINCT player_id)`**（用 `sql<number>`count(distinct ${playerHeroes.playerId})`` 或 `countDistinct`（若 drizzle 版本支持 `import { countDistinct } from 'drizzle-orm'`）—— 最稳妥跨版本写法：`tx.select({ n: sql<number>`count(distinct ${playerHeroes.playerId})` }).from(playerHeroes).where(eq(playerHeroes.templateId, mingyueId))`，取 `Number(rows[0]?.n ?? 0)`（PG 可能返回 string 所以用 `Number(...)` 包一层！））；
  3. `serverAmuletPieces`：`wp10.wp10Amulets` 表 `and(gte(wp10.wp10Amulets.quality, 4), isNotNull(wp10.wp10Amulets.equippedHeroId))` 的 `count()`（全服已镶嵌紫护符总件数，对应原版 `serverPurpleAmulet`）；
  4. `serverGemPieces`：`wp10.wp10Gems` 表 `and(gte(wp10.wp10Gems.quality, 4), isNotNull(wp10.wp10Gems.equippedAmuletId), isNotNull(wp10.wp10Gems.socketIndex))` 的 `count()`；
  5. 灵兽三档人数（`tier3`、`tier4`、`tier5`）：分别对 `playerSpiritState` 执行 `gte(playerSpiritState.tier, 3)` / `gte(..., 4)` / `gte(..., 5)` 的 `count()`（因为 `self_need_num` 在 type 5 的 40 行里固定就是 3、4、5 三种值（id 23/26 是 3，id 24/27 是 4，id 25/28 是 5），直接预查这三个数字存入 map `{ 3: tier3Count, 4: tier4Count, 5: tier5Count }` 供同档位所有行共用！如果未来种子新增其它 `selfNeedNum` 值，用 `Map` 缓存按需按实际出现的 `selfNeedNum` 集合批量查 `gte(tier, val)` 人数 —— **用 `Set` 收集当前模板里 type 5 出现的所有不同 `selfNeedNum` 循环查 `count()` 最通用**，不硬编码只有 3/4/5 三个键！）；
  6. 灵气树人数（`treeCountByNeed`）：按 type 6 模板中出现的不同 `Math.max(1, selfNeedNum)`（默认只有 1）查 `playerBuildings` 中 `and(eq(playerBuildings.buildingType, rules.buildingTypeForTree), gte(playerBuildings.level, minLv))` 的 `count()`（`player_buildings` 有唯一索引 `(player_id, building_type)` 一玩家一类型一行，所以 `count()` 就是去重玩家人数！）；
  7. 商铺人数（`shopCountByNeed`）：同理查 `playerBuildings` 中 `and(eq(playerBuildings.buildingType, rules.buildingTypeForShop), gte(playerBuildings.level, minLv))` 的 `count()`。

**个人条件计算 helper（`computeSelfConditionForRow`）**：
先在事务内一次性查好当前玩家自身的 4 项基础数据（每个玩家只查一次，不要循环 40 行查 40 次 DB！）：
- `player`：`player.vipLevel`；
- 是否拥有明月仙子：查 `playerHeroes` `where(and(eq(playerHeroes.playerId, playerId), eq(playerHeroes.templateId, mingyueId))).limit(1)` 存在即 `hasMingyue = true`；
- 个人已镶嵌紫护符件数 `selfAmuletPieces`：`count()` 查 `wp10Amulets` `and(eq(wp10Amulets.playerId, playerId), gte(wp10Amulets.quality, 4), isNotNull(wp10Amulets.equippedHeroId))`（与原版 `GetAmuletCount()` 完全对齐）；
- 个人已镶嵌紫宝石颗数 `selfGemPieces`：同理 `count()` 查 `wp10Gems`（与原版 `GetGemCount()` 完全对齐）；
- 本人灵兽已解锁最高阶 `selfSpiritTier`：查 `playerSpiritState` `where(eq(playerSpiritState.playerId, playerId))` 得 `tier ?? 1`（未初始化默认 `1`）；
- 本人灵泉等级 `selfTreeLevel`：查 `playerBuildings` `where(and(eq(playerBuildings.playerId, playerId), eq(playerBuildings.buildingType, rules.buildingTypeForTree)))` 得 `level ?? 0`；
- 本人钱庄等级 `selfShopLevel`：同理得 `level ?? 0`。

然后对单个模板行 `row` 计算个人展示文本与 `selfDone`（仅 `spectator === false` 时 `selfDone` 影响领奖；`spectator === true` 时 `selfDone` 恒为 `true` 或填 `true` 并在 UI 显示「全服共享奖励」）：
- `type 1`：`selfDone = player.vipLevel > 0`；`selfLabel = '个人身份：VIP'`；`selfCurrentText = selfDone ? '已成为' : '未成为VIP'`（直接用 `texts 21488`「已成为」/ `21489`「未成为VIP」原文！）；
- `type 2`：`selfDone = hasMingyue`；`selfLabel = '明月仙子(SP)'`；`selfCurrentText = selfDone ? '已招募明月仙子(SP)' : '未招募明月仙子(SP)'`（`texts 21490 / 21491` 原文！）；
- `type 3`：`selfDone = selfAmuletPieces >= row.selfNeedNum`；`selfLabel = '已镶嵌紫护符'`；`selfCurrentText = \`\${Math.min(selfAmuletPieces, row.selfNeedNum)}/\${row.selfNeedNum}\``；
- `type 4`：`selfDone = selfGemPieces >= row.selfNeedNum`；`selfLabel = '已镶嵌紫宝石'`；`selfCurrentText = \`\${Math.min(selfGemPieces, row.selfNeedNum)}/\${row.selfNeedNum}\``；
- `type 5`：目标灵兽名 `beastName = seed.spiritBeastNames[String(row.selfNeedNum)] ?? \`\${row.selfNeedNum}阶灵兽\``；`selfDone = selfSpiritTier >= row.selfNeedNum`；`selfLabel = \`灵兽：\${beastName}\``；`selfCurrentText = selfDone ? '已拥有' : '未拥有'`（`texts 21651`「已拥有」原文！）；
- `type 6`：`minLv = Math.max(1, row.selfNeedNum)`；`selfDone = selfTreeLevel >= minLv`；`selfLabel = '灵泉（灵气树）扩建'`；`selfCurrentText = selfDone ? '已扩建达标' : (selfTreeLevel > 0 ? \`当前 Lv.\${selfTreeLevel}（需 Lv.\${minLv}）\` : '未扩建')`；
- `type 7`：`minLv = Math.max(1, row.selfNeedNum)`；`selfDone = selfShopLevel >= minLv`；`selfLabel = '钱庄（商铺）扩建'`；`selfCurrentText = selfDone ? '已扩建达标' : (selfShopLevel > 0 ? \`当前 Lv.\${selfShopLevel}（需 Lv.\${minLv}）\` : '未扩建')`；
- 对 `spectator === true` 的行：`selfLabel = '全服共享福利'`，`selfCurrentText = '无个人门槛'`，`selfDone = true`。

**全服当前值 `serverCurrent` 取值映射（`serverValueForRow(row)`）**：
- `type 1` → `serverVipCount`；
- `type 2` → `serverMingyuePlayerCount`；
- `type 3` → `serverAmuletPieces`；
- `type 4` → `serverGemPieces`；
- `type 5` → `spiritCountMap.get(row.selfNeedNum) ?? 0`（按该行的 `self_need_num` 阶位取对应全服人数，如角龙行取全服 tier≥3 人数 20 门槛、蟠龙行取 tier≥4 人数 10 门槛、应龙行取 tier≥5 人数 2 门槛 —— 这正好解释了原表 type 5 的 `need_num` 为什么是 `20, 10, 2` 递减！妙！）；
- `type 6` → `treeCountByNeed.get(Math.max(1, row.selfNeedNum)) ?? 0`；
- `type 7` → `shopCountByNeed.get(Math.max(1, row.selfNeedNum)) ?? 0`。
`serverDone = serverCurrent >= row.needNum`。

**窗口计算 `openServerTimeMs` 来源**：当 `scheduleMode === 'origin'` 时，从服务端环境/配置读开服时间（Grep `serverOpenTime` 或 `openServer` 于 `apps/server/src/config` 与 `services` 找现成开服时间配置，若项目无现成配置则读环境变量 `SERVER_OPEN_TIME_MS`（默认 0 视为 `'all_open'` 不限制），并在文档写明 `SERVER_OPEN_TIME_MS` 环境变量读取即可，单测直接给 `resolveGrouponWindow` 传参测试不依赖环境变量）。`scheduleBannerText`：`'all_open'` 显示 `'福利活动长期开放中（每档奖励每位主公限领一次）'`；`'origin'` 且 `windowOpen` 时显示原版格式 `texts 21437`「{0}月{1}日5点——{2}月{3}日5点」格式化日期。

**导出主函数**：
1. `export async function getClubGrouponState(ctx: AppContext, playerId: string): Promise<ClubGrouponStateResponse>`：
   - `await ensureWave7ClubGrouponSchema(ctx.db)`；加载 `seed`；`nowMs = ctx.now()`；
   - 在 `ctx.db.withTransaction` 内：查 `player`（不存在抛 `NOT_FOUND`）；若 `player.level < seed.rules.minPlayerLevel`：可以直接返回 `unlocked: false, currentLevel: player.level, tabs: 7 个空态结构?` —— **注意 Schema 规定 `tabs` 为 `z.array(...).length(7)` 且每个 tab `items.min(1)`！** 未解锁时返回 `tabs` 会造成「未解锁还展示全部可领物品」或 Schema `min(1)` 校验麻烦。**最简干净处理**：未解锁时不调 state 组装，而是在路由和 service 都直接抛 `appError('PREREQUISITE_NOT_MET', \`主公达到 Lv.\${minLevel} 解锁俱乐部福利会\`, { requiredLevel: minLevel, currentLevel: player.level })`（HTTP 403）—— 前端未达 Lv.20 时**根本不请求该接口**，而是根据本地 `playerLevel` 显示解锁占位卡片「主公达到 Lv.20 解锁俱乐部福利会（当前 Lv.X）」，这样 `ClubGrouponStateResponseSchema` 的 `unlocked` 字段可恒为 `true`（或保留字段恒 true 满足类型），弹窗在未解锁时渲染本地解锁提示不弹报错！在 Schema 中 `unlocked` 保留 `z.boolean()`，后端返回时恒为 `true`（因为未解锁已抛 403 不会走到这里），单测断言 Lv.19 请求接口返回 403 `PREREQUISITE_NOT_MET`！清晰无歧义！
   - 查 `claims` 中当前玩家所有已领记录得 `claimedSet = Set<number>(templateId)`；
   - 计算当前生效模板列表 `templates = seed.activeEdition === 'new' ? seed.newTemplates : seed.legacyTemplates`（按 `id` 升序）；
   - 计算全服计数（可带 5 秒缓存，但测试和一致性优先：直接事务内实时算也很快，建议直接实时算保证测试 100% 实时准确，缓存可选不做；**拍板：实时算不加缓存，代码最简单、测试零缓存干扰、单服几千行 COUNT 索引查询耗时不超 5ms** —— 种子保留 `statsCacheTtlMs` 字段不用于强制缓存即可，或者干脆代码不读它无影响）；
   - 按 `grouponType` 1..7 分 7 组生成 `tabs`（每个 tab 的 `items` 是该 `grouponType` 下全部模板行按 `id` 升序；注意普通档与 `spectator` 共享档在同一分类下按 `id` 升序排列（例如 type 1 顺序为 1,2,3,4（普通档）然后 12,13,14,15（全服共享档） —— 正好自然分成前半段普通档、后半段共享档，UI 在渲染到第一条 `spectator === true` 时插一个分隔标题「—— 以下为全服共享奖励（无个人门槛）——」即可视觉分组，**完全按 `id` 升序且奖励分组清晰！**））；
   - 返回 `ClubGrouponStateResponseSchema.parse({ unlocked: true, requiredLevel: seed.rules.minPlayerLevel, currentLevel: player.level, edition: seed.activeEdition, scheduleMode: seed.rules.scheduleMode, scheduleBannerText, rulesText: 组装玩法说明（含原版 texts 规则 + 7 类条件说明 + spectator 共享规则说明 + 每人每档终身限领一次说明）, tabs, serverTimeMs: nowMs })`。

2. `export async function claimClubGrouponAward(ctx: AppContext, playerId: string, input: { templateId: number; requestId: string }): Promise<ClubGrouponClaimResponse>`：
   - `await ensureWave7ClubGrouponSchema(ctx.db)`；加载 `seed`；`nowMs = ctx.now()`；
   - 在 `ctx.db.withTransaction(async (tx) => { ... })` 内（**全部逻辑在这一个事务里，严禁内层再调 `ctx.db.withTransaction`**）：
     1. `const repos = createRepositories(tx);` `const player = await repos.players.findByIdForUpdate(playerId);`（**先锁玩家行串行化同一玩家的所有领奖请求**，PG 下并发双点只有一个事务能先拿到锁，另一个排队后读到 `claims` 已存在记录直接走 `alreadyClaimed` 分支返回，绝不会双发！）；
     2. 校验 `player.level >= seed.rules.minPlayerLevel`（否则 `PREREQUISITE_NOT_MET`）；
     3. 查 `wave7_club_groupon_claims` 是否已存在 `(playerId, templateId)` 行：若存在返回 `{ ok: true, templateId, claimed: true, alreadyClaimed: true, rewardLabels: [clubAwardLabel(row.awardType, row.awardParam)], message: '该档奖励已领取过，每位主公限领一次' }`（**不重新发奖、不抛 500**）；
     4. 在当前激活模板列表（`seed.activeEdition === 'new' ? newTemplates : legacyTemplates`）中找 `row.id === input.templateId`：找不到抛 `appError('NOT_FOUND', '该奖励档位不存在或未在当前福利版本开放', { templateId: input.templateId })`（**防止跨版本领取未激活版本的模板 ID！**）；
     5. 计算窗口 `windowOpen`（`resolveGrouponWindow`），`!windowOpen` 抛 `appError('CONFLICT', '当前不在该福利活动开放时间内')`；
     6. **事务内实时重算**全服指标 `serverCurrent` 和个人条件（使用上面同一套 helper 函数，不传缓存）：
        - `serverCurrent < row.needNum` 抛 `appError('CONFLICT', \`全服进度尚未达成（当前 \${serverCurrent}/\${row.needNum}），暂不能领取该奖励\`, { reason: 'SERVER_TARGET_NOT_MET' })`；
        - 若 `!row.spectator` 且个人条件未达标：抛 `appError('PREREQUISITE_NOT_MET', clubSelfFailMessage(row.grouponType), { reason: 'SELF_TARGET_NOT_MET', grouponType: row.grouponType })`；
     7. 调 `await grantClubAward(repos, tables, playerId, row.awardType, row.awardParam, nowMs)` 发放奖励（`tables` 传 `ctx.tables`）；
     8. 插入 `wave7_club_groupon_claims`（`playerId, templateId: row.id, templateScope: seed.activeEdition, awardType: row.awardType, awardParam: row.awardParam, claimedAt: nowMs`）—— 因为已锁玩家行，主键不可能冲突（若仍因异常冲突抛出则整事务回滚，`grantClubAward` 同步回滚，绝不出现「扣了/发了奖励没记账」或反之！）；
     9. 返回 `{ ok: true, templateId: row.id, claimed: true, alreadyClaimed: false, rewardLabels: [clubAwardLabel(row.awardType, row.awardParam)], message: \`领取成功：\${clubAwardLabel(row.awardType, row.awardParam)}\` }`。

#### 8. REST 路由 `apps/server/src/routes/wave7-club-groupon.ts`

| 方法 | 路径（外部 `/api/v1` 前缀） | `preHandler` | 请求参数 | 逻辑与返回 |
| --- | --- | --- | --- | --- |
| GET | `/club-groupon/state` | `requireAuth(ctx)` | 无 | `getClubGrouponState(ctx, auth.playerId)` → `ClubGrouponStateResponseSchema.parse`（等级不足时抛 403 `PREREQUISITE_NOT_MET`） |
| POST | `/club-groupon/claim` | `requireAuth(ctx)` | body `ClubGrouponClaimRequestSchema`（用 `parseInput` 解析，写法与项目其他 POST 路由一致） | `claimClubGrouponAward(ctx, auth.playerId, body)` → `ClubGrouponClaimResponseSchema.parse` |

在 `apps/server/src/routes/index.ts` 注册 `wave7ClubGrouponRoutes`（注意与 `T7-E73` / `T7-E72` 分别添加各自的 `register` 行，合并时保留全部新注册行即可）。路由前缀 `/club-groupon` 与 P97 商城、WP13 同盟路由完全不重叠。

#### 9. 前端弹窗 `apps/client/src/ui/wave7/ClubWelfareModal.tsx`

- **Props**：`{ open: boolean; onClose: () => void }`（与 `Wave7HubOverlays` 统一签名）。
- **外壳**：`<Wave7Dialog title="俱乐部福利会" subtitle="全服齐心达成目标 · 七类团购福利免费领" testId="club-welfare-modal" onClose={onClose} wide>`。
- **等级门禁（前置本地判断不发多余请求）**：读取 `const playerLevel = usePlayerStore((s) => s.snapshot?.player?.level ?? 1);`，若 `playerLevel < 20` 则在弹窗内直接渲染解锁卡片（`data-testid="club-welfare-locked"`）：「主公达到 Lv.20 解锁俱乐部福利会（当前 Lv.{playerLevel}）」+ 关闭按钮，**不调用 `/club-groupon/state`**。
- **已解锁（`playerLevel >= 20`）**：
  - 打开时调 `GET /club-groupon/state`（用统一 net helper，封装在 `ClubWelfareModal.tsx` 内部或 `net/wave7-club-groupon-api.ts` 小文件里）；
  - 顶部显示 `scheduleBannerText` 与「玩法规则」折叠区（点击展开显示 `rulesText` 中文说明）；
  - 7 个分类页签（横向可滚动 flex 按钮条，`data-testid="club-tab-${grouponType}"`，文字用 `tab.title` 中文如「VIP福利」「明月仙子」「紫护符福利」「紫宝石福利」「灵兽福利」「灵气树福利」「商铺福利」，按钮 `min-h-[44px]`）：默认选中 `grouponType = 1`；
  - 当前分类页签顶部展示分类说明 `tab.description` 和全服总进度概览；
  - 档位列表卡片渲染（`data-testid="club-item-${item.templateId}"`）：
    - 遇到 `spectator === true` 的第一条前插入分组小标题「全服共享福利（无个人门槛，全服进度达成即可领）」；普通档区域顶部标题「个人进阶福利（需全服达标且个人条件达成）」；
    - 奖励图标位（显示 `awardType` 对应的首字徽章如「铜」「灵」「魂」「果」「石」或通用礼盒图标）+ 奖励名 `item.rewardLabel`（中文 + 数量千分位）；
    - **进度行 1（全服进度）**：`全服进度 {item.serverCurrent}/{item.needNum}`（`min(serverCurrent, needNum)` 用后端已给 `serverCurrent` 原值，UI 显示 `${Math.min(item.serverCurrent, item.needNum)}/${item.needNum}` 与原版 L935 一致，同时可括号显示实际总值），达成时文字变绿 `text-emerald-300` 并显示「已达成」，未达成显示「未达成」（`data-testid="club-server-progress-${item.templateId}"`）；
    - **进度行 2（个人条件）**：若非 `spectator` 显示 `{item.selfLabel}：{item.selfCurrentText}`（`data-testid="club-self-progress-${item.templateId}"`）；若是 `spectator` 显示 `全服共享：{item.selfCurrentText}`；
    - **右侧领取按钮**（`min-h-[44px]`，`data-testid="club-claim-btn-${item.templateId}"`）：
      - 文本用 `item.buttonLabel`（「领取奖励」「已领取」「全服未达成」「个人未达成」「活动未开放」）；
      - **可点击反馈原则**：`item.claimed` 时按钮 `disabled`（已领不可再点）；其余状态按钮允许点击（未满足条件时点击调接口或直接本地提示原因），为统一严谨防误发，推荐 `disabled={item.claimed || busy}`：当 `!item.canClaim` 时按钮视觉置灰但点击（或 `onClick` 拦截）给出中文原因提示 —— 若设了 `disabled` 浏览器不触发 `onClick`，所以**仅对 `claimed` 禁用，未达成条件时按钮保持可点并在点击时直接弹出对应原因**（若 `!item.serverDone` 提示「全服进度未达成（当前 X/Y），大家一起加油！」；若个人未达成调接口或本地提示 `clubSelfFailMessage` 同款文案），达到 `canClaim` 时点击才真实调 `POST /club-groupon/claim`！这样 100% 满足「按钮可点必有反馈」且未达标绝不发奖！
      - 领取成功后：弹出顶部奖励横幅显示 `message`（如「领取成功：铜钱 ×100,000」），重新拉取 `state()` 刷新进度与 `claimed` 状态，并调用 `void usePlayerStore.getState().fetchState({ silent: true });` 刷新主城资源条数字（`usePlayerStore` 的 `fetchState({ silent: true })` 已在 `player-store.ts` 实证存在！import 路径 `../../stores/player-store`）。
  - 空态与错误态：接口抛 403（例如本地快照等级滞后导致后端判未解锁）时展示接口返回的中文错误消息与「刷新等级重试」按钮，不白屏不抛未捕获异常。

#### 10. 修改 `Wave7HubOverlays.tsx` 与 `Wave7HubDockButtons.tsx`（`T7-E71` 收尾完整形态）

- `Wave7HubOverlays.tsx` 追加 import `import { ClubWelfareModal } from './ClubWelfareModal';`，并在 Fragment 内加 `<ClubWelfareModal open={kind === 'club'} onClose={close} />`（改完后该文件包含小秘书、点将台、福利会 3 个弹窗全部挂载）。
- `Wave7HubDockButtons.tsx` 在「小秘书」「点将台」按钮下方追加第 3 个按钮：
  ```tsx
  <button
    type="button"
    data-testid="dock-btn-club-welfare"
    onClick={() => openModalKind('club')}
    className="min-h-[44px] rounded-lg border border-gold-300/40 bg-gold-500/15 px-3 py-2 text-[13px] font-semibold text-gold-100 hover:bg-gold-500/25"
  >
    俱乐部福利会
  </button>
  ```

#### 11. 隔离声明（与 P97 团购商城、WP13 同盟严格隔离）

1. **与 P97 商城团购隔离**：P97 的团购/限时商城走真实货币扣费购买；本卡 71「俱乐部福利会」**全部免费领取**（唯一门槛是全服进度与个人养成条件），不调用 P97 扣费/支付接口、不写 P97 订单表、不出现在 P97 商城商品列表中。测试包含「领取前后 `players.gold`（元宝）与 `player_consume_ledger` 消费账本条数完全不变」的零扣费断言！
2. **与同盟（Guild）隔离**：本卡名虽含「俱乐部」（还原 `ClubUI.cs` 命名），但数据**不依赖玩家是否加入同盟**，无同盟的玩家照样可以正常参与和领取；不修改 WP13 `guild` 表或贡献度。
3. **经济防刷**：同档奖励终身每人仅 1 次（`PRIMARY KEY (player_id, template_id)`），且该表加入 `BACKUP_TABLE_EXCLUSIONS` 不参与存档回滚，无法通过导入旧存档重复领取；由于奖励含 `30` 铭石、`50/51/52` 龙珠、`65` 建材等高价值物品，终身一次的防重设计对游戏经济至关重要（文档与测试双重锁死）。

#### 12. 测试清单（先红后绿）

**共享纯函数测试 `packages/shared/src/__tests__/wave7-club-groupon.test.ts`**：
1. `clubAwardLabel 覆盖全部 10 种原版 award_type 中文标签`：遍历 `[4,5,6,9,10,30,50,51,52,65]`，断言返回字符串不以 `奖励(` 开头、包含 `×` 且包含对应中文名（4→铜钱、5→灵气、6→战魂、9→仙果、10→强化石、30→铭石、50→青龙珠、51→黑龙珠、52→黄龙珠、65→建材）。
2. `isGrouponItemClaimable 原版 spectator 双门槛真值表`：
   - `spectator=true` 且全服达标、个人未达标（`selfDone: false`）、未领、窗口开 → **true**（验证原版旁观共享档无个人门槛！）；
   - `spectator=false` 全服达标但个人未达标 → **false**；
   - `spectator=false` 全服未达标即使个人达标 → **false**；
   - 已领取（`claimed: true`）→ 任意情况 **false**。
3. `resolveGrouponWindow origin 窗口边界`：`openServerTimeMs = 1_000_000_000_000`（固定基准），普通 `grouponType=1` 在 `+0h`、`+2d23h59m` 为 `open: true`，在 `+3d0h` 为 `open: false`；灵兽 `grouponType=5` 在 `+2d23h59m` 为 `open: false`，在 `+3d0h` 为 `open: true`，在 `+6d0h` 为 `open: false`；`scheduleMode='all_open'` 时任意时间均 `open: true`。

**服务端测试 `apps/server/src/__tests__/wave7-club-groupon.test.ts`**：
1. **10 种 `award_type` 发奖映射全通**：遍历种子里出现的全部 10 种不同 `awardType`，调用 `grantClubAward` 发放对应 `awardParam`，断言无一种抛错，且每种奖励确实使玩家对应资产增加（验证 `6` 战魂、`9` 仙果、`50/51/52` 龙珠等不在 `CURRENCY` 映射里的类型也能正确入账到各自的资产列/容器）。
2. **未解锁等级拦截**：Lv.19 玩家调 `GET /club-groupon/state` 返回 HTTP 403 `PREREQUISITE_NOT_MET`；Lv.20 玩家返回 HTTP 200，`tabs.length === 7`，7 个分类页签的非空 `items` 总数为 **40**（`newTemplates` 40 行全部出现在对应分类中），所有奖励文本不含 `award_type` 或 `#c=`。
3. **VIP 普通档 vs 全服共享档（`spectator`）分支实测**：
   - 准备非 VIP 玩家 N（`vipLevel = 0`）和 VIP 玩家 V（把 `players.vipLevel` 改为 1）：
   - 初始全服 VIP 人数若 < 10（`id=1` 与 `id=12` 的 `need_num` 都是 10），直接调 `claim` 领取 `templateId=12`（旁观档）返回错误（全服未达成 `SERVER_TARGET_NOT_MET`），不发放奖励；
   - 在测试中向数据库插入足够的测试 VIP 玩家行（或直接 SQL `UPDATE players SET vip_level = 1 WHERE ...` 把至少 10 个测试玩家刷成 VIP）使全服 VIP 人数 `>= 10`：
     - 非 VIP 玩家 N 调 `POST /club-groupon/claim` 领 **`templateId=1`（普通档，需个人 VIP）**：返回 `PREREQUISITE_NOT_MET`（个人未达标），N 的强化石不增加；
     - 非 VIP 玩家 N 领 **`templateId=12`（`spectator=true` 全服共享档）**：返回 HTTP 200 `claimed: true`，N 的铜钱 `copper` **增加 20,000**（`award_type=4, award_param=20000`）！
     - 再次领 `templateId=12`：返回 200 `alreadyClaimed: true`，铜钱不再增加；玩家 N 的元宝 `gold` 全程不变！
4. **灵兽 `self_need_num` 为阶位 ID 而非数量的判定测试**：
   - 构造玩家 `player_spirit_state` 的 `tier = 3`（角龙阶），并确保全服 `tier >= 3` 玩家人数达到 `need_num = 20`（批量造 20 个 tier≥3 测试玩家数据或更新 20 个既有测试玩家行 `tier = 3`）：
     - 领 `templateId = 23`（type 5，`selfNeedNum = 3` 普通档）→ 成功领取，玩家获得 `awardType=50` 青龙珠 ×30（`spirit` 对应青龙珠资产或龙珠容器正确增加），UI 文本中灵兽名为「角龙」而非显示「需求 3 只角龙」；
   - 将另一玩家 `tier = 2` 时领 `templateId = 23` 返回个人未达标（`SELF_TARGET_NOT_MET`），但其领 `templateId = 26`（同阶的 `spectator=true` 旁观档，`selfNeedNum=3, needNum=20`）在本人 tier=2 时也**能成功领取**铜钱 ×20,000（再次验证 `spectator` 跨灵兽档位生效）。
5. **护符/宝石/灵泉/钱庄条件挂钩真实表**：
   - 给玩家插一条 `quality = 4, equippedHeroId = 某武将id` 的 WP10 护符记录（`getWp10Tables().wp10Amulets` 插入测试行），全服该护符数未达 30 时领 `id=8` 报全服未达标；
   - 给玩家在 `player_buildings` 建一条 `buildingType = 'SPIRIT_SPRING', level = 1` 的记录，并将全服 `SPIRIT_SPRING` 拥有人数补足 ≥ 5，领 `templateId = 29`（灵气树普通档）成功领取建材 ×500（验证映射的是 `SPIRIT_SPRING` 而非不存在的字符串）；
   - 同理建 `buildingType = 'BANK'` 并补足全服 5 人，领 `templateId = 35`（商铺普通档）成功领取建材 ×500。
6. **防回档刷奖与并发防重**：模拟两个并发 `Promise.all` 对同一玩家同一 `templateId` 同时发 10 个领取请求 → 只有 1 个响应 `alreadyClaimed: false`，其余 9 个全部 `alreadyClaimed: true`，玩家最终只收到 1 份奖励（严格检查铜钱或建材增量恰好等于单份数量！）；断言 `wave7_club_groupon_claims` 不在备份导出中，跑 `backup-coverage.test.ts` 全绿。
7. **与 P97 商城隔离**：检查 P97 团购相关表/订单数在福利会领取前后无任何新增行。

**前端测试 `apps/client/src/__tests__/wave7-club-groupon-ui.test.tsx`**：
1. 未达 Lv.20（mock `playerLevel = 15`）时渲染弹窗显示 `club-welfare-locked`「Lv.20 解锁俱乐部福利会」且不发起 `state` 请求。
2. 已达 Lv.20：mock `state` 返回 7 个页签（含 type 1 的 `id=1` 普通档 `canClaim: false, selfDone: false` 和 `id=12` 旁观共享档 `canClaim: true`），渲染后显示「全服共享福利」分组标题与「个人未达成」按钮文案；点击 `club-claim-btn-12` 调 mock `claim` 后展示「领取成功：…」横幅并重新拉取 `state`。
3. 点击未满足条件按钮给出中文提示而非静默无反应；全弹窗文本不包含 `spectator`、`needNum`、`grouponType` 英文内部字段名。

#### 13. Step Checklist、MuMu DoD 与独立提交

- [ ] Step 1：生成种子 `node scripts/extract/emit-wave7-seeds.mjs --only=wave7-club-groupon.json` 并确认 `data/tables/seed/wave7-club-groupon.json` 含 `newTemplates` 40 项、`legacyTemplates` 11 项。
- [ ] Step 2：落盘 §4 Schema 与 §5 公式，先写 shared 3 个纯函数测试跑至 GREEN，在 `packages/shared/src/index.ts` 导出后跑 `pnpm --filter @js/shared exec tsc -p tsconfig.json --noEmit` 与 shared 测试全绿。
- [ ] Step 3：落盘 `db/wave7-club-groupon.schema.ts` 与 `backup-repository.ts` 排除行，先跑 `backup-coverage.test.ts` 验证全绿；写服务端 7 个测试用例跑出 RED 后实现 `services/wave7-club-groupon.ts` 与 `routes/wave7-club-groupon.ts` 并注册路由，重跑至全绿；跑 `pnpm --filter @js/server exec tsc -p tsconfig.json --noEmit`。
- [ ] Step 4：实现 `ClubWelfareModal.tsx` 与前端测试，按 §10 修改 `Wave7HubOverlays.tsx` 与 `Wave7HubDockButtons.tsx`，跑前端测试、`tsc --noEmit` 与 `check:webview-css` 全绿。
- [ ] Step 5：串行跑三包 `tsc --noEmit` 和 server/client 全量 vitest（`--maxWorkers=10`）确认零回归后精确提交：
  ```powershell
  git add data/tables/seed/wave7-club-groupon.json `
    packages/shared/src/index.ts `
    packages/shared/src/schemas/wave7-club-groupon.schema.ts `
    packages/shared/src/formulas/wave7-club-groupon.ts `
    packages/shared/src/__tests__/wave7-club-groupon.test.ts `
    apps/server/src/db/wave7-club-groupon.schema.ts `
    apps/server/src/db/backup-repository.ts `
    apps/server/src/services/wave7-club-groupon.ts `
    apps/server/src/routes/wave7-club-groupon.ts `
    apps/server/src/routes/index.ts `
    apps/server/src/__tests__/wave7-club-groupon.test.ts `
    apps/client/src/ui/wave7/ClubWelfareModal.tsx `
    apps/client/src/ui/wave7/Wave7HubOverlays.tsx `
    apps/client/src/ui/wave7/Wave7HubDockButtons.tsx `
    apps/client/src/__tests__/wave7-club-groupon-ui.test.tsx
  git commit -m "feat(phase-7e1): T7-E71 俱乐部七类团购福利会（40档真值/旁观共享与双门槛/终身防重领奖）"
  ```

**MuMu + PG16 真机 DoD**：
- [ ] 从玩法抽屉「俱乐部福利会」和小秘书第 1 行「福利会」（需 Lv.20）均可打开弹窗；Lv.15 账号打开显示 Lv.20 解锁提示不发报错。
- [ ] 弹窗顶部 7 个中文分类页签齐全：「VIP福利」「明月仙子」「紫护符福利」「紫宝石福利」「灵兽福利」「灵气树福利」「商铺福利」，切换页签渲染对应档位，无英文参数名泄露。
- [ ] 在测试服数据库给 10 个测试玩家账号设置 `vip_level = 1`（或真实给测试号开 VIP）使全服 VIP 人数 ≥ 10 后，重新打开「VIP福利」页签：前 4 档显示全服进度已达 10/10，普通档对非 VIP 号显示「未成为VIP」与「个人未达成」；下方的「全服共享福利」区 4 档变成金色「领取奖励」可点。
- [ ] 非 VIP 账号点击全服共享第 1 档（2万铜钱）：弹出「领取成功：铜钱 ×20,000」，主城铜钱栏数字立刻增加 20,000，按钮变「已领取」，再点不会重复加钱；点上方普通档提示「此奖励需成为VIP方可领取…」中文说明，不扣任何元宝。
- [ ] 在「灵兽福利」页签确认目标灵兽名显示为「角龙」「蟠龙」「应龙」中文名；给测试号灵兽升到角龙阶（`tier>=3`）并在全服补足 20 人达 3 阶后，个人角龙档显示「已拥有」与「领取奖励」，领取后获得青龙珠。
- [ ] 灵气树福利与商铺福利页签：拥有灵泉/钱庄建筑后个人扩建进度正确显示，全服人数达标时可领取建材（`建材 ×500` 等），且福利会领奖后 P97 商城里的元宝商品价格与限购次数毫无变化（与 P97 完全隔离）。

---

## §八 Wave 7E-2 合规与语音落地任务（74 防沉迷系统、78 核心武将 VO）

> **Wave 7E-2 分支信息**：分支 `feat/phase-7e2-compliance-vo`，worktree `E:\google\workspace\js\worktrees\phase-7e2`。本波包含两个相互独立的任务卡：`T7-E74`（74 防沉迷系统，默认关闭的合规开关）与 `T7-E78`（78 核心武将 VO 录制接入 `voice-cues.json`）。两卡**业务代码与数据库表完全不耦合**，但共用同一分支，请按先 `T7-E74` 后 `T7-E78` 的顺序串行执行并分别独立提交（`T7-E74` 修改 `HudRoot.tsx`，`T7-E78` 完全不碰 `HudRoot.tsx`，两者零文件重叠）。

### `T7-E74` 74 防沉迷系统（默认关闭的合规开关）落地任务卡

#### 1. 基本信息与文件清单

- **对应 BACKLOG / ROADMAP**：`74 防沉迷`（合规防沉迷开关，默认关闭不对现有玩家产生任何打扰）。
- **分支与 worktree**：`feat/phase-7e2-compliance-vo`（`E:\google\workspace\js\worktrees\phase-7e2`）。
- **最高优先级铁律 —— 默认关闭零副作用**：
  - 环境变量 `ANTI_ADDICTION_ENABLED` **默认 `false`**（只有精确值 `'true'` 或 `'1'`（大小写不敏感）才开启；未设置、空串、`'false'`、`'0'` 一律视为关闭）。
  - 关闭状态下：后端 `/anti-addiction/status` 与 `/anti-addiction/heartbeat` **第一行判断开关后直接返回静态关闭响应，绝不执行任何建表 DDL 或查询/写入 `wave7_anti_addiction_daily` 表**（即使数据库里根本没建这张表也照常 200 秒回！）；前端 `<AntiAddictionHost />` 挂载时请求一次 `/status` 收到 `enabled: false` 后**返回 `null` 不渲染任何 DOM、不启动任何 `setInterval` 心跳、不弹任何提示**！
  - 只有运营显式开启 `ANTI_ADDICTION_ENABLED=true` 时，才启用心跳累计、提醒弹窗与宵禁/疲劳锁定逻辑。
- **文件白名单**：
  - **新建种子（1 个）**：`data/tables/seed/wave7-anti-addiction.json`（附录 A `--only=wave7-anti-addiction.json` 生成）。
  - **新建共享契约与纯公式（2 个）**：`packages/shared/src/schemas/wave7-anti-addiction.schema.ts`、`packages/shared/src/formulas/wave7-anti-addiction.ts`（在 `packages/shared/src/index.ts` 各加一行导出）。
  - **新建服务端（3 个）**：`apps/server/src/db/wave7-anti-addiction.schema.ts`、`apps/server/src/services/wave7-anti-addiction.ts`、`apps/server/src/routes/wave7-anti-addiction.ts`。
  - **新建前端（2 个）**：`apps/client/src/ui/wave7/AntiAddictionHost.tsx`、`apps/client/src/net/wave7-anti-addiction-api.ts`（或把 API 两个函数写在前者内部同一个文件，本卡统一写进 `apps/client/src/net/wave7-anti-addiction-api.ts`）。
  - **新建测试（3 个）**：`packages/shared/src/__tests__/wave7-anti-addiction.test.ts`、`apps/server/src/__tests__/wave7-anti-addiction.test.ts`、`apps/client/src/__tests__/wave7-anti-addiction-ui.test.tsx`。
  - **修改既有文件（极小改动）**：`packages/shared/src/index.ts`（+2 行导出）、`apps/server/src/routes/index.ts`（注册插件）、`apps/server/src/db/backup-repository.ts`（`BACKUP_TABLE_EXCLUSIONS` +1 行）、`apps/client/src/ui/hud/HudRoot.tsx`（+1 行 import、+1 行 `<AntiAddictionHost />`，放在 `<GuideSpotlightOverlay />` 附近末尾，合并时与其它波次挂载行保留并存）。

#### 2. 原版真源与证据（协议、行号与文案原文全部核实）

1. **全局开关与协议**：
   - 原版客户端 `Global.anti_addicted_on` **默认 `false`**；服务端通过 `SCFCM_0x06 { isfcm: bool }`（cmd **6**）下发是否开启，`RootUI.cs:1988` 收到包后赋值 `Global.anti_addicted_on`。这证明原版防沉迷**天然就是一个由服务端开关控制、默认关闭的系统**—— 与本任务卡「环境变量 `ANTI_ADDICTION_ENABLED` 默认 `false`」的设计完全同源！
   - 主城左上角实名认证按钮 `btnAntiAddict`：点击后打开外部实名认证链接 `game_data["fcm_url"]`（本卡用环境变量 `ANTI_ADDICTION_FCM_URL` 映射，默认 `''` 空字符串）。
2. **客户端逻辑 `AntiAddictedUI.cs`（全文 225 行已读取）与 `texts` 表原文核验**：

   | 场景（原版分支） | 触发条件 | 原版文案 ID 与清洗后原文 | 本任务卡精确映射 |
   | --- | --- | --- | --- |
   | 健康忠告（登录/提示展示） | 防沉迷提示底部忠告 | `anti_addicteds` 4 行：`1: 抵制不良游戏  拒绝盗版游戏`、`2: 注意自我保护  谨防上当受骗`、`3: 适度游戏益脑  沉迷游戏伤身`、`4: 合理安排时间  享受健康生活` | 存种子 `adviceRows`，锁定遮罩与提醒弹窗底部以 2×2 或 4 行小字展示这 4 条原版忠告 |
   | 普通提醒（`fcm==1`） | 在线满 `3600s`（1 小时） | 原版读 `texts 914` —— **已实测 `texts` 表中 `id=914` 是空行（`text_chs` 为空字符串）**！ | 因 `texts 914` 为空，本卡统一使用非空的原版 `texts 20004`（见下行）代入小时数 `1` 作为 1 小时提醒文本，并保留种子 `texts.fallbackOneHourText` 作为万一模板为空时的自研兜底（写进种子 `texts.source914IsEmpty: true` 备查） |
   | 宵禁锁定（`fcm==2` 未成年模式） | 北京时间 `22:00`（当日秒数 `79200`）至次日 `08:00`（次日秒数 `28800`） | `texts 21660`：「未成年人在22:00到次日8:00之间无法进行游戏，请下线休息」 | 仅 `ANTI_ADDICTION_MODE='minor'`（未成年人模式）开启宵禁锁（`lockCode='CURFEW'`），`22:00:00` 含、`08:00:00` 不含；**到次日 08:00 自动解除该锁** |
   | 节假日累计（周末/节假日） | 累计满 1h（3600s）、2h（7200s） | `texts 20004`：「您累计在线时间已满{0}小时。」（格式化代入 `1`、`2`） | 提醒弹窗（标题「防沉迷」，不锁死操作，玩家可点唯一「确定」按钮关闭继续玩，当日同档位不重复弹） |
   | 节假日疲劳锁定 | 累计满 **3h（10800s）** | `texts 20005`：「您已经进入疲劳游戏时间，您的游戏收益将降为正常值的50％，为了您的健康，请尽快下线休息，做适当身体活动，合理安排学习生活。」 | **触发强制锁定遮罩**（`lockCode='DAILY_LIMIT'`）—— 拍板说明：原版 `AntiAddictedUI` 锁屏/限制游戏操作，文案里的「收益 50%」原版由服务端结算层实现；本卡防沉迷模块按 `AntiAddictedUI` 锁定交互做**全屏防沉迷锁定遮罩**（不修改现有玩法收益公式，避免跨系统暗改经济），玩家无法继续点击游戏 UI |
   | 非节假日累计与锁定 | 累计满 **1h（3600s）** 提醒；满 **1.5h（5400s）** 疲劳锁定 | 1h 弹 `20004`（代入 `1`），1.5h 弹 `texts 20005` | 1h 提醒不锁（可点确定关闭），1.5h 锁定（`lockCode='DAILY_LIMIT'`），跨自然日（UTC+8 24:00）后新 `day_key` 行自动清零恢复 |
   | 弹窗标题与按钮 | 所有防沉迷弹窗 | `texts 20006`：「防沉迷」 | 弹窗标题固定显示「防沉迷」，**只给「确定」无「取消」**；锁定遮罩点击打开 `fcm_url`（若无配置 `fcm_url` 则提示未配置，不开空白页） |

#### 3. 自研拍板参数与边界规则（写入种子 `rules`）

- **模式**：`ANTI_ADDICTION_MODE` 环境变量取值 `'standard'`（普通/成年人模式：无宵禁，按非节假日/节假日在线时长规则提醒与疲劳锁定）或 `'minor'`（未成年人模式：额外启用 `22:00~08:00` 宵禁），默认 `'standard'`；开关关闭时返回的 `mode` 字段统一为 `'off'`。
- **节假日定义（透明可测）**：UTC+8 的**周六、周日**或日期字符串在种子 `rules.holidayDates`（`string[]`，`YYYY-MM-DD` 格式，默认 `[]`，运营可往种子填入春节/国庆等法定节假日日期）内的日子算节假日，其余为工作日。
- **时钟与心跳累计规则（服务端权威，防改包防刷）**：
  - 客户端每 **20 秒**（`rules.clientHeartbeatIntervalSec`）发一次 `POST /anti-addiction/heartbeat`（请求体只需可选 `{ clientEventId?: string }`，**绝不接收客户端上报的时长秒数**）；
  - 服务端按数据库里存的 `last_heartbeat_ms` 与当前服务端时间 `nowMs` 的差值计算增量 `rawDeltaSec`，**clamp 到 `[0, rules.maxHeartbeatDeltaSec]`（`0..60` 秒）**：即使客户端 10 分钟才发一次心跳（如浏览器后台定时器被节流），单次最多也只累计 60 秒（保守合规防刷，宁可少计不多计）；客户端时钟回拨导致负差值归 0 不计；
  - **建行起点保护（极关键！）**：当天第一次创建 `(player_id, day_key)` 行时，`last_heartbeat_ms` **必须初始化为当前 `nowMs`**，`active_seconds` 初始化为 `0`！（若错把 `last_heartbeat_ms` 初始化为 0，第一次心跳会瞬间累加 60 秒或从 1970 年起算，测试专门断言首次心跳后 `activeSeconds` 小于等于 60 且首次建行瞬间 `activeSeconds === 0`！）；
  - 日切：`dayKey = antiAddictionDayKeyUtc8(nowMs)`（UTC+8 自然日 `YYYY-MM-DD`），跨午夜后心跳自动写入**新的一天行**（`active_seconds=0, last_remind_stage=0, locked=0`），旧的 `DAILY_LIMIT` 锁只在旧行存在不影响新的一天；
  - **锁定持久化与防重登绕过**：锁定状态存数据库，刷新页面/退出重登后前端挂载第一次调 `GET /status` 就立即返回 `locked: true` 并弹出全屏遮罩，无法靠刷新浏览器绕过疲劳休息。
- **`fcm_url` 安全白名单**：仅当 `ANTI_ADDICTION_FCM_URL` 的值以 `'https://'` 开头（字符串以 `https://` 起头且长度 > 8）时，前端锁定按钮点击才执行 `window.open(fcmUrl, '_blank', 'noopener,noreferrer')`；否则在弹窗内显示红色提示「实名认证入口暂未配置（请联系管理员配置 ANTI_ADDICTION_FCM_URL）」，不打开 `about:blank`、不执行 `javascript:`。

#### 4. 种子与数据库 Schema

**种子 `data/tables/seed/wave7-anti-addiction.json`**（通过附录 A 生成）字段结构：
- `version: 1`、`sourceNote: string`；
- `adviceRows`: 4 项 `{ id: number, content: string }`（1~4 号忠告原文）；
- `texts`: `{ title, curfew, onlineHourFmt, fatigue, fallbackOneHourText: string, source914IsEmpty: boolean }`（`title='防沉迷'`、`curfew='未成年人在22:00到次日8:00之间无法进行游戏，请下线休息'`、`onlineHourFmt='您累计在线时间已满{0}小时。'`、`fatigue='您已经进入疲劳游戏时间，您的游戏收益将降为正常值的50％，为了您的健康，请尽快下线休息，做适当身体活动，合理安排学习生活。'`）；
- `rules`：`{ defaultEnabled: false, defaultMode: 'standard', envEnabledVar: 'ANTI_ADDICTION_ENABLED', envModeVar: 'ANTI_ADDICTION_MODE', envFcmUrlVar: 'ANTI_ADDICTION_FCM_URL', curfewStartSec: 79200, curfewEndSec: 28800, nonHolidayRemindSec: 3600, nonHolidayLockSec: 5400, holidayRemindStage1Sec: 3600, holidayRemindStage2Sec: 7200, holidayLockSec: 10800, maxHeartbeatDeltaSec: 60, maxActiveSecondsCap: 86400, clientHeartbeatIntervalSec: 20, holidayDates: [] }`。

**共享 Zod Schema `packages/shared/src/schemas/wave7-anti-addiction.schema.ts`（完整代码）**：

```ts
import { z } from 'zod';

export const AntiAddictionModeSchema = z.enum(['off', 'standard', 'minor']);
export type AntiAddictionMode = z.infer<typeof AntiAddictionModeSchema>;

export const AntiAddictionStatusResponseSchema = z.object({
  enabled: z.boolean(),
  mode: AntiAddictionModeSchema,
  dayKey: z.string(),
  activeSeconds: z.number().int().min(0),
  isHoliday: z.boolean(),
  lastRemindStage: z.number().int().min(0),
  remindDue: z.boolean(),
  remindText: z.string().nullable(),
  locked: z.boolean(),
  lockCode: z.string().nullable(),
  lockMessage: z.string().nullable(),
  fcmUrl: z.string(),
  adviceLines: z.array(z.string()),
  serverTimeMs: z.number().int(),
});
export type AntiAddictionStatusResponse = z.infer<typeof AntiAddictionStatusResponseSchema>;

export const AntiAddictionHeartbeatRequestSchema = z.object({
  clientEventId: z.string().min(4).max(64).optional(),
});
export type AntiAddictionHeartbeatRequest = z.infer<typeof AntiAddictionHeartbeatRequestSchema>;

export const AntiAddictionHeartbeatResponseSchema = AntiAddictionStatusResponseSchema.extend({
  counted: z.boolean(),
  deltaSeconds: z.number().int().min(0).max(60),
});
export type AntiAddictionHeartbeatResponse = z.infer<typeof AntiAddictionHeartbeatResponseSchema>;

```

**共享纯公式 `packages/shared/src/formulas/wave7-anti-addiction.ts`（完整代码，保存后确认 `index.ts` 导出）**：

```ts
export type AntiAddictionRuntimeMode = 'standard' | 'minor';

export interface AntiAddictionRuleSet {
  readonly curfewStartSec: number;
  readonly curfewEndSec: number;
  readonly nonHolidayRemindSec: number;
  readonly nonHolidayLockSec: number;
  readonly holidayRemindStage1Sec: number;
  readonly holidayRemindStage2Sec: number;
  readonly holidayLockSec: number;
  readonly maxHeartbeatDeltaSec: number;
  readonly maxActiveSecondsCap: number;
}

export interface AntiAddictionTextSet {
  readonly title: string;
  readonly curfew: string;
  readonly onlineHourFmt: string;
  readonly fatigue: string;
  readonly fallbackOneHourText: string;
}

export interface AntiAddictionEvalInput {
  readonly enabled: boolean;
  readonly mode: AntiAddictionRuntimeMode;
  readonly nowMs: number;
  readonly activeSeconds: number;
  readonly lastRemindStage: number;
  readonly locked: boolean;
  readonly lockCode: string;
  readonly lockMessage: string;
  readonly holidayDates: readonly string[];
  readonly rules: AntiAddictionRuleSet;
  readonly texts: AntiAddictionTextSet;
}

export interface AntiAddictionEvalResult {
  readonly activeSeconds: number;
  readonly lastRemindStage: number;
  readonly isHoliday: boolean;
  readonly locked: boolean;
  readonly lockCode: string | null;
  readonly lockMessage: string | null;
  readonly remindDue: boolean;
  readonly remindStage: number;
  readonly remindText: string | null;
}

const DAY_MS = 86_400_000;
const OFFSET_UTC8_MS = 8 * 3_600_000;

export function antiAddictionDayKeyUtc8(nowMs: number): string {
  return new Date(Math.floor(nowMs) + OFFSET_UTC8_MS).toISOString().slice(0, 10);
}

export function secondsOfDayUtc8(nowMs: number): number {
  const pseudo = Math.floor(nowMs) + OFFSET_UTC8_MS;
  const rem = ((pseudo % DAY_MS) + DAY_MS) % DAY_MS;
  return Math.floor(rem / 1000);
}

/** 宵禁左闭右开：[curfewStartSec(22:00), 24:00) ∪ [0:00, curfewEndSec(08:00))。 */
export function isCurfewTime(nowMs: number, rules: Pick<AntiAddictionRuleSet, 'curfewStartSec' | 'curfewEndSec'>): boolean {
  const sec = secondsOfDayUtc8(nowMs);
  return sec >= rules.curfewStartSec || sec < rules.curfewEndSec;
}

export function isAntiAddictionHoliday(nowMs: number, holidayDates: readonly string[]): boolean {
  const key = antiAddictionDayKeyUtc8(nowMs);
  if (holidayDates.includes(key)) return true;
  const weekday = new Date(Math.floor(nowMs) + OFFSET_UTC8_MS).getUTCDay(); // 0 Sun .. 6 Sat
  return weekday === 0 || weekday === 6;
}

/** 心跳增量累加（clamp 0..maxHeartbeatDeltaSec，时钟回拨不计负值，单日封顶 maxActiveSecondsCap）。 */
export function accumulateHeartbeatSeconds(
  activeSeconds: number,
  lastHeartbeatMs: number,
  nowMs: number,
  maxDeltaSec: number,
  maxActiveCapSec: number,
): { nextActiveSeconds: number; nextLastHeartbeatMs: number; deltaSeconds: number; counted: boolean } {
  const rawDelta = Math.floor((Math.floor(nowMs) - Math.floor(lastHeartbeatMs)) / 1000);
  const delta = Math.min(Math.max(0, maxDeltaSec), Math.max(0, rawDelta));
  if (delta <= 0) {
    return {
      nextActiveSeconds: activeSeconds,
      nextLastHeartbeatMs: nowMs > lastHeartbeatMs ? Math.floor(nowMs) : lastHeartbeatMs,
      deltaSeconds: 0,
      counted: false,
    };
  }
  const nextActive = Math.min(maxActiveCapSec, Math.max(0, Math.floor(activeSeconds)) + delta);
  return {
    nextActiveSeconds: nextActive,
    nextLastHeartbeatMs: Math.floor(nowMs),
    deltaSeconds: delta,
    counted: true,
  };
}

function fillTemplate(template: string, arg: string | number): string {
  return template.replace(/\{0\}/g, String(arg));
}

/** 纯状态迁移（锁定状态优先于提醒弹窗；一次跨多档只弹当前最高档提醒一次，记录 lastRemindStage 防重复弹）。 */
export function evaluateAntiAddiction(input: AntiAddictionEvalInput): AntiAddictionEvalResult {
  const isHoliday = isAntiAddictionHoliday(input.nowMs, input.holidayDates);
  if (!input.enabled) {
    return {
      activeSeconds: 0,
      lastRemindStage: 0,
      isHoliday,
      locked: false,
      lockCode: null,
      lockMessage: null,
      remindDue: false,
      remindStage: 0,
      remindText: null,
    };
  }

  const r = input.rules;
  let locked = input.locked;
  let lockCode = input.lockCode || null;
  let lockMessage = input.lockMessage || null;

  // 1) 宵禁判定（仅 minor 模式）：宵禁时段强制锁 CURFEW；离开宵禁时段若锁类型为 CURFEW 自动解除，不影响 DAILY_LIMIT。
  if (input.mode === 'minor') {
    if (isCurfewTime(input.nowMs, input.rules)) {
      locked = true;
      lockCode = 'CURFEW';
      lockMessage = input.texts.curfew;
    } else if (lockCode === 'CURFEW') {
      locked = false;
      lockCode = null;
      lockMessage = null;
    }
  }

  // 2) 计算时长对应的档位与档位文案（1..N）
  const stage1Sec = isHoliday ? r.holidayRemindStage1Sec : r.nonHolidayRemindSec;
  const stage2Sec = isHoliday ? r.holidayRemindStage2Sec : r.nonHolidayLockSec;
  const stage3Sec = isHoliday ? r.holidayLockSec : null;

  const oneHourText = input.texts.onlineHourFmt
    ? fillTemplate(input.texts.onlineHourFmt, 1)
    : input.texts.fallbackOneHourText;

  let reachedStage = 0;
  let currentStageText: string | null = null;
  let limitReached = false;
  let limitText = input.texts.fatigue;

  if (input.activeSeconds >= stage1Sec) {
    reachedStage = 1;
    currentStageText = oneHourText;
  }
  if (isHoliday) {
    if (input.activeSeconds >= stage2Sec) {
      reachedStage = 2;
      currentStageText = fillTemplate(input.texts.onlineHourFmt, 2);
    }
    if (stage3Sec !== null && input.activeSeconds >= stage3Sec) {
      reachedStage = 3;
      currentStageText = input.texts.fatigue;
      limitReached = true;
      limitText = input.texts.fatigue;
    }
  } else {
    // 非节假日 stage 2 即 1.5h（5400s）锁定
    if (input.activeSeconds >= stage2Sec) {
      reachedStage = 2;
      currentStageText = input.texts.fatigue;
      limitReached = true;
      limitText = input.texts.fatigue;
    }
  }

  // 3) 应用日累计疲劳锁（当日不自动解除，跨日新行自然清零；CURFEW 与 DAILY_LIMIT 互斥记录当前锁因，若同时满足优先展示日疲劳锁）
  if (limitReached) {
    locked = true;
    lockCode = 'DAILY_LIMIT';
    lockMessage = limitText;
  }

  // 4) 提醒弹窗：仅当比上次已提醒档位更高且当前未锁定时弹出，并一次性推进 lastRemindStage
  let remindDue = false;
  let remindText: string | null = null;
  if (!locked && reachedStage > input.lastRemindStage && currentStageText) {
    remindDue = true;
    remindText = currentStageText;
  }

  const nextLastRemindStage = Math.max(input.lastRemindStage, reachedStage);

  return {
    activeSeconds: input.activeSeconds,
    lastRemindStage: nextLastRemindStage,
    isHoliday,
    locked,
    lockCode,
    lockMessage,
    remindDue,
    remindStage: nextLastRemindStage,
    remindText,
  };
}

```

**数据库表 Schema `apps/server/src/db/wave7-anti-addiction.schema.ts`（完整代码）**：
- 1 张表 `wave7_anti_addiction_daily`，PK `(player_id, day_key)`；备份策略 **排除**：在 `BACKUP_TABLE_EXCLUSIONS` 中加入 `'wave7_anti_addiction_daily': '防沉迷每日在线时长与锁定状态，合规记录不可回滚绕过'`。

```ts
import {
  integer as sqliteInteger,
  sqliteTable,
  text as sqliteText,
  primaryKey as sqlitePrimaryKey,
} from 'drizzle-orm/sqlite-core';
import {
  bigint as pgBigint,
  pgTable,
  text as pgText,
  primaryKey as pgPrimaryKey,
} from 'drizzle-orm/pg-core';
import { getActiveSchemaDialect } from './schema.js';
import { ensureWave7ModuleSchema, type Wave7DdlDialectTypes } from './wave7-ddl.js';
import type { DatabaseHandle } from './client.js';

const pgInt = (name: string) => pgBigint(name, { mode: 'number' });

const wave7AntiAddictionDailySqlite = sqliteTable(
  'wave7_anti_addiction_daily',
  {
    playerId: sqliteText('player_id').notNull(),
    dayKey: sqliteText('day_key').notNull(),
    activeSeconds: sqliteInteger('active_seconds').notNull().default(0),
    lastHeartbeatMs: sqliteInteger('last_heartbeat_ms').notNull().default(0),
    lastRemindStage: sqliteInteger('last_remind_stage').notNull().default(0),
    locked: sqliteInteger('locked').notNull().default(0),
    lockCode: sqliteText('lock_code').notNull().default(''),
    lockMessage: sqliteText('lock_message').notNull().default(''),
    updatedAt: sqliteInteger('updated_at').notNull().default(0),
  },
  (t) => [sqlitePrimaryKey({ columns: [t.playerId, t.dayKey] })],
);

const wave7AntiAddictionDailyPg = pgTable(
  'wave7_anti_addiction_daily',
  {
    playerId: pgText('player_id').notNull(),
    dayKey: pgText('day_key').notNull(),
    activeSeconds: pgInt('active_seconds').notNull().default(0),
    lastHeartbeatMs: pgInt('last_heartbeat_ms').notNull().default(0),
    lastRemindStage: pgInt('last_remind_stage').notNull().default(0),
    locked: pgInt('locked').notNull().default(0),
    lockCode: pgText('lock_code').notNull().default(''),
    lockMessage: pgText('lock_message').notNull().default(''),
    updatedAt: pgInt('updated_at').notNull().default(0),
  },
  (t) => [pgPrimaryKey({ columns: [t.playerId, t.dayKey] })],
);

export type Wave7AntiAddictionDailyRow = typeof wave7AntiAddictionDailySqlite.$inferSelect;

export function getWave7AntiAddictionTables(
  dialect: ReturnType<typeof getActiveSchemaDialect> = getActiveSchemaDialect(),
) {
  const sqliteTables = { wave7AntiAddictionDaily: wave7AntiAddictionDailySqlite };
  const pgTables = { wave7AntiAddictionDaily: wave7AntiAddictionDailyPg };
  return (dialect === 'postgres' ? pgTables : sqliteTables) as unknown as typeof sqliteTables;
}

function antiAddictionStatements({ big }: Wave7DdlDialectTypes): string[] {
  return [
    `CREATE TABLE IF NOT EXISTS wave7_anti_addiction_daily (
      player_id TEXT NOT NULL,
      day_key TEXT NOT NULL,
      active_seconds ${big} NOT NULL DEFAULT 0,
      last_heartbeat_ms ${big} NOT NULL DEFAULT 0,
      last_remind_stage ${big} NOT NULL DEFAULT 0,
      locked ${big} NOT NULL DEFAULT 0,
      lock_code TEXT NOT NULL DEFAULT '',
      lock_message TEXT NOT NULL DEFAULT '',
      updated_at ${big} NOT NULL DEFAULT 0,
      PRIMARY KEY (player_id, day_key)
    )`,
    `CREATE INDEX IF NOT EXISTS idx_wave7_anti_add_player ON wave7_anti_addiction_daily (player_id)`,
  ];
}

export function ensureWave7AntiAddictionSchema(handle: DatabaseHandle): Promise<void> {
  return ensureWave7ModuleSchema(handle, 'wave7-anti-addiction-v1', (types) =>
    antiAddictionStatements(types),
  );
}

```

#### 5. Service `apps/server/src/services/wave7-anti-addiction.ts` 精确规格

- 导出 `isAntiAddictionEnabled(): boolean`：
  `const raw = String(process.env.ANTI_ADDICTION_ENABLED ?? '').trim().toLowerCase(); return raw === 'true' || raw === '1';`
- 导出 `resolveAntiAddictionMode(): 'standard' | 'minor'`：
  `String(process.env.ANTI_ADDICTION_MODE ?? '').trim().toLowerCase() === 'minor' ? 'minor' : 'standard'`。
- 导出 `resolveFcmUrlFromEnv(): string`：读 `process.env.ANTI_ADDICTION_FCM_URL`，若 `typeof val === 'string'` 且 `val.trim().startsWith('https://')` 则返回 `val.trim()`，否则返回 `''`（把白名单校验直接收在服务端下发值里，前端再判一次双保险！）。
- 种子加载 `loadAntiAddictionSeed(tablesDir)`（用 `loadWave7Seed` + Zod Schema 对应 §4 字段），将 `seed.texts` 映射成公式模块的 `AntiAddictionTextSet`（`{ title, curfew, onlineHourFmt, fatigue, fallbackOneHourText }`），`seed.rules` 映射 `AntiAddictionRuleSet`（`rules` 中字段名已和 `AntiAddictionRuleSet` 完全一致，直接展开即可）。
- **导出静态关闭响应构造器 `buildDisabledStatusResponse(nowMs: number)`**：返回满足 `AntiAddictionStatusResponseSchema` 的对象：`{ enabled: false, mode: 'off', dayKey: antiAddictionDayKeyUtc8(nowMs), activeSeconds: 0, isHoliday: false, lastRemindStage: 0, remindDue: false, remindText: null, locked: false, lockCode: null, lockMessage: null, fcmUrl: '', adviceLines: [], serverTimeMs: nowMs }`（`fcmUrl` 返回 `''` 或 `resolveFcmUrlFromEnv()` 均可，这里返回 `resolveFcmUrlFromEnv()` 保持一致性，反正关闭时前端不渲染）。

**`export async function getAntiAddictionStatus(ctx: AppContext, playerId: string, nowMsOverride?: number): Promise<AntiAddictionStatusResponse>`**：
1. 计算 `nowMs = nowMsOverride ?? ctx.now()`；
2. **第一行开关判断**：若 `!isAntiAddictionEnabled()` 直接 `return buildDisabledStatusResponse(nowMs);`（**绝不调用 `ensureWave7AntiAddictionSchema`、绝不查库！**）；
3. 开关开启时：`await ensureWave7AntiAddictionSchema(ctx.db)`，加载 `seed`；`dayKey = antiAddictionDayKeyUtc8(nowMs)`；
4. 在 `ctx.db.withTransaction` 内读取 `(playerId, dayKey)` 行：
   - 若行不存在：**只读查询不建行**（或者首次建行 `active_seconds=0, last_heartbeat_ms=nowMs` 均可；规定：`status` 查询若行不存在返回 `activeSeconds: 0` 且 `last_remind_stage=0`，不写入 DB，真正的建行由第一次心跳或定时刷新时惰性 upsert 完成 —— 简单起见 `status` 也执行 `INSERT ... ON CONFLICT DO NOTHING`（`last_heartbeat_ms = nowMs, active_seconds = 0`）建行，保证后续 `GET` 与 `POST` 逻辑统一简单，测试断言建出来的首行 `active_seconds = 0` 即可！）；
   - 对已有行调用纯函数 `evaluateAntiAddiction({ enabled: true, mode: resolveAntiAddictionMode(), nowMs, activeSeconds: row.activeSeconds, lastRemindStage: row.lastRemindStage, locked: row.locked === 1, lockCode: row.lockCode, lockMessage: row.lockMessage, holidayDates: seed.rules.holidayDates, rules, texts })`：
     - **注意**：`status` 接口如果返回了 `remindDue: true` 并同步把 `lastRemindStage` 更新写库，那么前端挂载第一次拉 `status` 弹出提醒后，下一次 `heartbeat` 就不会再重复弹同一档 —— 逻辑正确！但为了避免玩家刚打开页面只调了 `status` 就被标记「已提醒」而没看到弹窗（例如前端组件被卸载又挂载），规定：**`status` 接口也正常触发一次提醒并在同一事务里推进 `last_remind_stage`（持久化状态即真实消费）**，前端只要收到 `remindDue: true` 必弹窗，除非用户手动关了页面（那这次提醒已展示过），下次 1.5h 锁定或 2h 提醒照样触发，体验合理无死循环。
   - 若计算出的 `locked / lockCode / lockMessage / lastRemindStage` 与数据库行不同，在同一事务内 `UPDATE` 回写 `wave7_anti_addiction_daily`；组装返回 `AntiAddictionStatusResponseSchema.parse`（其中 `adviceLines` 取 `seed.adviceRows.map(r => r.content)`、`fcmUrl` 取 `resolveFcmUrlFromEnv()`、`enabled: true`、`mode: resolveAntiAddictionMode()`）。

**`export async function postAntiAddictionHeartbeat(ctx: AppContext, playerId: string, nowMsOverride?: number): Promise<AntiAddictionHeartbeatResponse>`**：
1. `nowMs = nowMsOverride ?? ctx.now()`；
2. **第一行开关判断**：若 `!isAntiAddictionEnabled()` 直接 `return { ...buildDisabledStatusResponse(nowMs), counted: false, deltaSeconds: 0 };`（**不写库不建表！**）；
3. 开启时：`await ensureWave7AntiAddictionSchema(ctx.db)`，加载 `seed`；`dayKey = antiAddictionDayKeyUtc8(nowMs)`；
4. 在 `ctx.db.withTransaction` 内：
   - 查 `(playerId, dayKey)` 行；无行则用 `activeSeconds: 0, lastHeartbeatMs: nowMs, lastRemindStage: 0, locked: 0, lockCode: '', lockMessage: ''` 先插入一行（`onConflictDoNothing`）并重新 SELECT 读取最新行（处理并发首跳）；
   - 调 `accumulateHeartbeatSeconds(row.activeSeconds, row.lastHeartbeatMs, nowMs, rules.maxHeartbeatDeltaSec, rules.maxActiveSecondsCap)` 得到 `{ nextActiveSeconds, nextLastHeartbeatMs, deltaSeconds, counted }`；
   - 用 `nextActiveSeconds` 作为 `activeSeconds` 调 `evaluateAntiAddiction({...})`；
   - 把 `nextActiveSeconds, nextLastHeartbeatMs, ev.lastRemindStage, ev.locked ? 1 : 0, ev.lockCode ?? '', ev.lockMessage ?? '', updatedAt: nowMs` 回写该行；
   - 返回完整 `AntiAddictionHeartbeatResponse`（`enabled: true, mode: resolveAntiAddictionMode(), dayKey, activeSeconds: ev.activeSeconds, isHoliday: ev.isHoliday, lastRemindStage: ev.lastRemindStage, remindDue: ev.remindDue, remindText: ev.remindText, locked: ev.locked, lockCode: ev.lockCode, lockMessage: ev.lockMessage, fcmUrl: resolveFcmUrlFromEnv(), adviceLines: seed.adviceRows.map(r => r.content), serverTimeMs: nowMs, counted, deltaSeconds`）。

#### 6. 路由与前端组件

**路由 `apps/server/src/routes/wave7-anti-addiction.ts`**（导出 Fastify 插件常量 `export const wave7AntiAddictionRoutes: FastifyPluginAsync = async (app) => { const ctx = app.context; ... }`（顶部 `import type { FastifyPluginAsync } from 'fastify';`），并在 `apps/server/src/routes/index.ts` 中 `import { wave7AntiAddictionRoutes } from './wave7-anti-addiction.js';` 且在 `apiRoutes` 内 `await app.register(wave7AntiAddictionRoutes);`）：
- `GET /anti-addiction/status`：`preHandler: requireAuth(ctx)` → `getAntiAddictionStatus(ctx, auth.playerId)`；
- `POST /anti-addiction/heartbeat`：`preHandler: requireAuth(ctx)` → body 用 `AntiAddictionHeartbeatRequestSchema.parse`（或 `parseInput`）解析（允许空 body `{}`：调用时 `req.body ?? {}` 传给 Zod `.default({})` 处理，`body` 为空对象完全合法）→ `postAntiAddictionHeartbeat(ctx, auth.playerId)`；
- 不建任何后台定时任务、不主动推送 WS（心跳轮询足够轻量，开关默认关闭时 20 秒定时器根本不存在）。

**前端 API `apps/client/src/net/wave7-anti-addiction-api.ts`**：按项目统一 http 客户端（参照 `wp13-api.ts` 的 `requestJson`/`apiClient` 封装）封装 `getStatus()` 与 `heartbeat()`，返回 `AntiAddictionStatusResponseSchema.parse` / `AntiAddictionHeartbeatResponseSchema.parse` 结果。

**前端宿主 `apps/client/src/ui/wave7/AntiAddictionHost.tsx`**：
- 状态：
  - `const [status, setStatus] = useState<AntiAddictionStatusResponse | null>(null);`
  - `const [remindVisible, setRemindVisible] = useState(false);`
  - `const [actionNotice, setActionNotice] = useState<string | null>(null);`
  - `const timerRef = useRef<number | null>(null);`（或 `ReturnType<typeof setInterval>` 类型，兼容浏览器与 Vitest fake timers）；
- 副作用与轮询生命周期：
  - `useEffect`（依赖 `[]`）挂载时调 `void getStatus().then(res => { setStatus(res); if (res.enabled) { applyStatusToUi(res); startHeartbeatTimer(); } else { setStatus(null); } }).catch(() => { setStatus(null); /* 接口异常不阻塞游戏 */ })`；卸载时 `clearInterval` 清理定时器；
  - `startHeartbeatTimer` 只在 `status?.enabled === true` 时启动（用另一个 `useEffect` 监听 `status?.enabled` 启动/清理 `setInterval(() => { void heartbeat().then(applyStatusToUi).catch(() => {}); }, 20000)` 更声明式、React 最规范！直接写 `useEffect(() => { if (!status?.enabled) return; const t = setInterval(..., 20000); return () => clearInterval(t); }, [status?.enabled]);`，保证关闭时绝不会创建 interval！）；
  - `applyStatusToUi(res)`：`setStatus(res)`；若 `res.remindDue && res.remindText` 则 `setRemindVisible(true)`（存当前 `remindText` 显示在弹窗内）；若 `res.locked` 则 `setRemindVisible(false)`（锁定遮罩优先）；
- **渲染规则**：
  - 若 `!status || !status.enabled` 返回 `null`（关闭时 DOM 中连外层 wrapper 都不存在，写测试断言 `container.firstChild === null`！）；
  - 开启时若 `status.locked`：渲染全屏锁定遮罩（`fixed inset-0 z-[200] flex items-center justify-center bg-black/90 p-4`，`data-testid="anti-addiction-lock-overlay"`，**没有右上角关闭 X，点背景不关闭**），卡片内显示：标题 `防沉迷`（`status.texts`? 直接用 `'防沉迷'` 常量中文，与 `texts.title` 一致）、正文 `status.lockMessage`、4 条忠告列表（`status.adviceLines`）、底部一个主按钮（`min-h-[44px]`，`data-testid="anti-addiction-lock-btn"`）文字根据 `status.lockCode` 显示：`status.lockCode === 'CURFEW' ? '前往实名认证' : '前往实名认证'`（统一「前往实名认证」），点击后：若 `status.fcmUrl.startsWith('https://')` 则 `window.open(status.fcmUrl, '_blank', 'noopener,noreferrer')`，否则 `setActionNotice('实名认证入口暂未配置，请合理安排休息或联系管理员')`；若 `actionNotice` 非空在按钮下方红色显示；若 `lockCode === 'CURFEW'` 额外显示小字「请在次日 08:00 后再次进入游戏」。
  - 若 `!status.locked && remindVisible`：渲染「防沉迷提醒」弹窗（复用 `<Wave7Dialog title="防沉迷" testId="anti-addiction-remind-dialog" onClose={() => setRemindVisible(false)}>` —— `Wave7Dialog` 自带右上角关闭 X，也提供唯一「确定」主按钮 `data-testid="anti-addiction-remind-ok"` 文字「确定」，点击 `setRemindVisible(false)`；虽然 `Wave7Dialog` 有个 X 按钮也是关闭提醒继续游戏，与「确定」语义一致（提醒弹窗不锁定游戏），符合规则）。弹窗底部显示 4 条健康忠告。
  - **禁止行为**：`<AntiAddictionHost />` 任何情况下都不渲染原版 `texts 914` 空字符串作为正文（保证 `remindText` 非空非空白！），不在关闭时显示健康忠告横幅占用主城 UI。

#### 7. 隔离声明

- 与 42 打坐冥想、WP13 活动状态完全隔离：防沉迷是独立的全局遮罩层与计时表，不改 `players` 表结构、不拦截任何游戏内 REST 路由（原版疲劳 50% 收益经济规则不在本卡改动，锁定通过前端全屏遮罩阻断交互，后端接口正常保留避免玩家请求 500）。
- 默认关闭时不触碰数据库、不写账本、不干扰任何现有测试的鉴权与时钟（`wave7-anti-addiction.test.ts` 专门验证默认关闭下请求 100 次心跳后数据库中不存在 `wave7_anti_addiction_daily` 表或表内行数为 0！）。

#### 8. 测试清单（先红后绿）

**共享纯公式测试 `packages/shared/src/__tests__/wave7-anti-addiction.test.ts`**（用非周末工作日与周六日期构造 `nowMs`）：
1. `宵禁时间左闭右开边界`：构造 UTC+8 某日 `21:59:59`（`isCurfewTime` 为 false）、`22:00:00`（true）、次日 `07:59:59`（true）、`08:00:00`（false）四个精确 epoch ms 断言。
2. `节假日判定`：选一个已知 UTC+8 周六日期（如 `'2027-01-09T16:00:00.000Z'` 是 UTC+8 周日凌晨？直接用 UTC 计算验证：`Date.UTC(2027, 0, 9, 12, 0, 0)` 是 2027-01-09，用 `getUTCDay()` 先确认它是周六（`2027-01-09` 是周六）→ 断言 `isAntiAddictionHoliday` 为 true；`2027-01-11`（周一）为 false；把 `'2027-01-11'` 放进 `holidayDates` 列表则 `'2027-01-11'` 变为 true。
3. `心跳增量 clamp 0..60 与时钟回拨归零`：
   - `lastHeartbeatMs = 1_000_000`，`nowMs = 1_000_000 + 3_600_000`（差 1 小时）→ `deltaSeconds === 60`（最多加 60 秒，绝不加 3600！）；
   - 时钟回拨 `nowMs = lastHeartbeatMs - 5000` → `deltaSeconds === 0, counted === false`；
   - 间隔 23.7 秒 → `deltaSeconds === 23, counted === true`。
4. `evaluateAntiAddiction 非节假日与节假日档位及自动解锁`：
   - 非工作日（周一）、`mode='standard'`：`activeSeconds = 3599` 无提醒不锁；`3600` 时 `remindDue === true` 且 `remindText` 含「1小时」且 `locked === false`；把返回的 `lastRemindStage`（=1）再传回去以 `activeSeconds = 3700` 调用 → `remindDue === false`（同一档不重复弹）；`activeSeconds = 5400` 时 `locked === true, lockCode === 'DAILY_LIMIT'`，即使 `lastRemindStage` 传 1 也锁定；
   - 周六节假日：`activeSeconds = 3600`（1h）与 `7200`（2h，`remindText` 含「2小时」）分别只提醒不锁，`activeSeconds = 10800`（3h）锁定 `DAILY_LIMIT` 且 `remindText` 含「50％」（疲劳文案原文包含 `50％` 全角百分号，测试断言用 `.toContain('疲劳游戏时间')` 避开全半角歧义，同时另断言包含 `'防沉迷'` 标题）；
   - `mode='minor'` 宵禁：22:00 时 `locked === true, lockCode === 'CURFEW'`、`lockMessage` 含「22:00」与「8:00」；同一锁定状态传 `lastRemindStage` 在次日 08:00（白天非宵禁、累计 10 秒）调用 → 自动解除为 `locked === false, lockCode === null`；而若锁类型是 `DAILY_LIMIT` 在非宵禁时段仍保持 `locked === true`（不被误解除）。

**服务端测试 `apps/server/src/__tests__/wave7-anti-addiction.test.ts`**（测试内通过修改 `process.env.ANTI_ADDICTION_ENABLED` 切换开关，`afterEach` 恢复 `delete process.env.ANTI_ADDICTION_ENABLED`）：
1. **`默认关闭零副作用（最重要）`**：不设环境变量（或设 `'false'`），创建测试玩家并登录 token → 调 `GET /anti-addiction/status` 返回 `enabled: false, mode: 'off', locked: false`；连发 10 次 `POST /anti-addiction/heartbeat`（每次推进可变测试时钟 +30 秒）全部返回 `counted: false, enabled: false`；用 SQL 查询 sqlite `SELECT name FROM sqlite_master WHERE name = 'wave7_anti_addiction_daily'` 或 Drizzle 检查表内行数：**表要么根本未被创建（0 行 DDL），要么存在时行数严格为 0**（证明关闭时一行都没写！）—— 断言用「表若存在则 `SELECT COUNT(*) = 0`」写法最稳（不依赖 sqlite_master 细节，直接 try 查询表行数，若报「表不存在」错误也视为通过！）。
2. **`开启后心跳累计、防刷 clamp、首次建行不偷加 60 秒`**：设 `ANTI_ADDICTION_ENABLED='true'`，注入可变时钟 `let nowMs = 工作日某时刻`：第一次 `heartbeat` → 返回 `activeSeconds === 0`（首跳建行 `last_heartbeat_ms = nowMs`，累计 0 秒！）；推进时钟 `nowMs += 20_000`（20 秒）再跳 → `activeSeconds === 20, counted: true`；推进 `nowMs += 600_000`（10 分钟）再跳 → 本次只加 `60`（`activeSeconds === 80`），证明 clamp 生效；将时钟推进跨过 UTC+8 午夜到第二天，再跳 → 新 `day_key` 行 `activeSeconds` 重新从小的增量开始（`< 100`），前一天的锁定（若前一天已锁）不影响新的一天。
3. **`疲劳锁定持久化防刷新绕过与宵禁模式`**：开启环境变量后，通过连续推进时钟并多次心跳（或直接把累计推到 5400 秒）触发 `locked: true, lockCode: 'DAILY_LIMIT'`；随后模拟玩家「重新登录」重新调用 `GET /anti-addiction/status`（不经过心跳）断言返回**依然 `locked: true`**（持久化在 DB 生效）；切换 `ANTI_ADDICTION_MODE='minor'`，将时钟设到北京时间 `23:30` 调 `heartbeat` → 返回 `locked: true, lockCode: 'CURFEW'`，文案含「22:00」；推进时钟到次日 `08:30`（且累计时长未达锁定线）再调 `heartbeat` → `CURFEW` 自动解除为 `locked: false`！
4. **`fcm_url 白名单过滤`**：设 `ANTI_ADDICTION_FCM_URL='javascript:alert(1)'` 时接口返回 `fcmUrl` 为 `''`（拒绝非 https 协议）；设为 `'https://auth.example.com/fcm'` 时原样返回该 https URL。
5. **备份排除验证**：跑 `backup-coverage.test.ts` 通过。

**前端测试 `apps/client/src/__tests__/wave7-anti-addiction-ui.test.tsx`**（mock `../net/wave7-anti-addiction-api`）：
1. **关闭时零 DOM 零定时器**：mock `getStatus` resolve `{ enabled: false, mode: 'off', ... }` → 用 `vi.useFakeTimers()` 渲染 `<AntiAddictionHost />`，刷新微任务（`await act(async () => {})`）后断言 `container.firstChild` 为 `null`（页面无任何防沉迷元素）；推进定时器 `vi.advanceTimersByTime(120_000)` → `heartbeat` mock **一次都没被调用**！
2. **开启时心跳启动与「防沉迷」单按钮提醒**：mock `getStatus` 返回 `enabled: true, locked: false, activeSeconds: 3600, remindDue: true, remindText: '您累计在线时间已满1小时。'` → 渲染后显示标题「防沉迷」、正文含「满1小时」，存在「确定」按钮且**不存在文字为「取消」的按钮**；点击「确定」弹窗关闭；定时器推进 20 秒触发一次 `heartbeat` mock。
3. **锁定遮罩无法绕过与 fcm_url 安全行为**：mock 返回 `locked: true, lockCode: 'DAILY_LIMIT', lockMessage: '...疲劳游戏时间...', fcmUrl: ''` → 显示 `anti-addiction-lock-overlay` 和 4 条忠告；点击 `anti-addiction-lock-btn` 不打开窗口（spy `window.open` 断言未调用）并显示「实名认证入口暂未配置」提示；把 `fcmUrl` 设为 `'https://example.com/auth'` 时点击 `window.open` 被以该 https URL 调用。

#### 9. Step Checklist、MuMu DoD 与独立提交

- [ ] Step 1：生成种子 `node scripts/extract/emit-wave7-seeds.mjs --only=wave7-anti-addiction.json`；落盘 Schema、公式、后端 DB schema，先写并跑 shared 纯公式测试至全绿（在 `index.ts` 导出，跑 `pnpm --filter @js/shared exec tsc -p tsconfig.json --noEmit`）。
- [ ] Step 2：写 `wave7-anti-addiction.test.ts` 5 个用例（先跑 RED 确认默认关闭用例在尚未实现时失败），实现 `services/wave7-anti-addiction.ts`、`routes/wave7-anti-addiction.ts` 和 `backup-repository.ts` 排除行，跑至全绿（重点确认「默认关闭时表都不创建或 0 行写入」测试通过），跑 `backup-coverage.test.ts` 与 `pnpm --filter @js/server exec tsc -p tsconfig.json --noEmit` 全绿。
- [ ] Step 3：写前端 `wave7-anti-addiction-api.ts`、`AntiAddictionHost.tsx` 并在 `HudRoot.tsx` 挂载 `<AntiAddictionHost />`（仅各 1 行），写 `wave7-anti-addiction-ui.test.tsx` 跑至全绿；跑 `pnpm --filter @js/client exec tsc -p tsconfig.json --noEmit` 与 `check:webview-css` 全绿。
- [ ] Step 4：跑三包全量测试与类型检查确认默认关闭下无任何旧测试受影响（例如 `HudRoot` 挂载了 `AntiAddictionHost` 后，在测试环境 `ANTI_ADDICTION_ENABLED` 未设置，组件拉一次 `/status` 若测试中 mock 的 fetch 对未知路径返回默认错误也已被 `.catch` 捕获静默处理返回 `null`，**绝不导致任何旧 UI 测试出现 unhandled rejection！** —— 为了彻底零打扰旧测试，在 `AntiAddictionHost` 的首次 `getStatus` 请求加 3 秒超时保护并 `.catch(() => setStatus(null))`，且 `useEffect` 用 `let cancelled = false` 卸载保护，确保测试组件卸载后 setState 不告警！）。
- [ ] Step 5：全绿后精确提交：
  ```powershell
  git add data/tables/seed/wave7-anti-addiction.json `
    packages/shared/src/index.ts `
    packages/shared/src/schemas/wave7-anti-addiction.schema.ts `
    packages/shared/src/formulas/wave7-anti-addiction.ts `
    packages/shared/src/__tests__/wave7-anti-addiction.test.ts `
    apps/server/src/db/wave7-anti-addiction.schema.ts `
    apps/server/src/db/backup-repository.ts `
    apps/server/src/services/wave7-anti-addiction.ts `
    apps/server/src/routes/wave7-anti-addiction.ts `
    apps/server/src/routes/index.ts `
    apps/server/src/__tests__/wave7-anti-addiction.test.ts `
    apps/client/src/net/wave7-anti-addiction-api.ts `
    apps/client/src/ui/wave7/AntiAddictionHost.tsx `
    apps/client/src/ui/hud/HudRoot.tsx `
    apps/client/src/__tests__/wave7-anti-addiction-ui.test.tsx
  git commit -m "feat(phase-7e2): T7-E74 防沉迷合规开关（默认关闭零DB写入零打扰，开启支持心跳累计/宵禁/疲劳锁定）"
  ```

**MuMu + PG16 真机 DoD**：
- [ ] **默认关闭验证**：不设置 `ANTI_ADDICTION_ENABLED` 启动后端并打开游戏：主城界面无任何新增横幅或弹窗，Network 面板除了一次 `/api/v1/anti-addiction/status` 外**没有任何周期性 `/heartbeat` 请求**；查 PG 库 `wave7_anti_addiction_daily` 无数据行（或表未创建）。
- [ ] **开启提醒与锁定演示（仅限本地测试环境）**：临时设置 `ANTI_ADDICTION_ENABLED=true`、`ANTI_ADDICTION_MODE='standard'` 重启本地后端，进入游戏后开始每 20 秒一次心跳；为缩短实测时间，在非生产 PG 测试库把测试账号当天行的 `last_heartbeat_ms` 手工改小（如减 3600000ms）后等待一次心跳（受 clamp 60s 单次上限保护，故也可直接 SQL 把 `active_seconds` 改为 `3590` 并把 `last_heartbeat_ms` 设为 `当前时间 - 20000`）→ 下一次心跳累计 20 秒跨过 3600s，**弹出标题为「防沉迷」的提醒框**（文案「您累计在线时间已满1小时。」，底部显示 4 条健康忠告，只有「确定」无取消），点「确定」关闭后可正常继续游戏且不会反复弹同一档；
- [ ] **疲劳锁定与重登防绕过**：SQL 把测试账号当天行 `active_seconds` 改为 `5395` 并设 `last_heartbeat_ms` 为当前时刻减 20 秒后等待心跳 → 跨过 5400s 触发**全屏「防沉迷」锁定遮罩**（疲劳提示文案，无关闭按钮），刷新游戏/重新进入后遮罩**依然立刻出现**；点击「前往实名认证」在未配置 `ANTI_ADDICTION_FCM_URL` 时提示未配置而不跳空白页；若配置了 `https://` 测试链接则正常在新窗口打开该链接。
- [ ] **日切恢复或宵禁演示**：在 `minor` 模式下将本地系统/服务时钟测试条件验证 23:00 触发宵禁锁定（文案含「未成年人在22:00到次日8:00之间无法进行游戏」），次日 08:30 自动解锁可玩（可用修改测试库时间锚点或调整测试环境时钟验证，记录操作步骤）。

---

### `T7-E78` 78 核心武将 VO 录制接入 `voice-cues.json` 落地任务卡

> **目标**：原版 APK 不含中文武将语音资产（经核查原版资产目录无 VO 音频），js-next 的语音通道、匹配函数 `voiceCuesForHeroAction`、播放管理 `AudioManager.playVoice` 与帧调度钩子（`stores/battle-store.ts:106-109`）**早已完整就绪**，唯一缺口就是「没有录制好的 MP3 资产、注册表 `voice-cues.json` 为空表」。本卡使用 AI 语音合成（TTS `text_to_audio_plus`）为 **12 名核心武将**录制 **48 条原创中文战斗语音**（每人 4 种动作类型各 1 条），转为合规 MP3 放入 `public/assets/audio/voice_v2/`，自动写入 `apps/client/src/audio/voice-cues.json`，按 `CC-02` 更新旧空表测试断言，并通过官方校验脚本与真机战斗实听验收。

#### 1. 基本信息与文件清单

- **对应 BACKLOG / ROADMAP**：BACKLOG `78`（VO 语音需外部录制后按清单绑定）与 `ROADMAP.md` §四阶段 7 补充项 `78 核心武将 VO`。
- **分支与 worktree**：`feat/phase-7e2-compliance-vo`（worktree `E:\google\workspace\js\worktrees\phase-7e2`）。**在 `T7-E74` 完成并提交后再执行本卡**（本卡不碰 `T7-E74` 的任何文件）。
- **已核实的运行时与契约事实（逐行实证，严禁按旧经验改错）**：
  1. **注册表文件位置**：`apps/client/src/audio/voice-cues.json`（当前内容为 `{"schemaVersion": 1, "cues": [], "bindings": []}`）。类型定义在 `apps/client/src/audio/cues.ts`：
     - `VoiceCueAsset`：`{ cueId: string; assetPath: string; format: 'mp3'; gainDb?: number }`；
     - `VoiceCueBinding`：`{ heroId: string; actionType: VoiceBindingActionType; skillId?: string; cueId: string; delayMs?: number; volumeScale?: number }`；
     - `VoiceBindingActionType` **严格只有 4 种**：`'NORMAL_ATTACK' | 'ULTIMATE_SKILL' | 'STUN_SKIP' | 'DEFEATED_BY_DOT'`（**没有受击 `HIT` 或普通死亡类型，只有这 4 种，绝不写 `'HIT'` 等非法值**！）。
  2. **资产路径硬规则（极重要，写错百分百校验失败）**：
     - `cues.ts` 常量 `VOICE_ASSET_PREFIX = 'audio/voice_v2/'`；
     - `isSafeVoiceAssetPath`（`cues.ts`）和 `scripts/validate-voice-manifest.mjs` 中共同的正则表达式是：
       **`/^audio\/voice_v2\/[a-z0-9][a-z0-9/_-]*\.mp3$/`** 且 `assetPath` **不包含 `..`、不包含 `\`、必须带 `.mp3` 后缀**！
     - **注意路径开头不带 `/`、不带 `assets/`**：正确写法是 `'audio/voice_v2/hero_gen_67_normal.mp3'`（相对 `public/assets` 的路径，`AudioManager` 内部会统一经 `resolveAssetUrl` 补全为 `/assets/audio/voice_v2/...` 请求 URL）！**严禁写成 `/assets/audio/voice_v2/...` 或 `assets/audio/...`**（那样 `isSafeVoiceAssetPath` 返回 false，`resolveVoiceCueAsset` 找不到资源，语音静默不响且官方脚本直接报错退出！）。
     - MP3 物理文件存放目录：**`apps/client/public/assets/audio/voice_v2/`**（对应 `assetPath` 去掉 `'audio/'` 前面拼上 `public/assets/` —— 脚本里用 `CLIENT_ROOT / 'public' / 'assets' / assetPath` 直接拼接，数学关系 `public/assets` + `audio/voice_v2/xx.mp3` = `public/assets/audio/voice_v2/xx.mp3` 完全正确！）。
  3. **匹配规则防叠音（`cues.ts` `voiceCuesForHeroAction` 源码实证）**：
     ```ts
     binding.heroId === templateId (或 '*')
     && binding.actionType === action.actionType
     && (!binding.skillId || binding.skillId === action.skillId)
     && resolveVoiceCueAsset(binding.cueId, catalog) !== null
     ```
     - 返回值是一个数组 `VoiceLineCue[]`，所有匹配的 binding **都会被同时投递播放**！所以同一个 `(heroId, actionType)` 下**只能有 1 条可能同时命中的 binding**，否则两句台词会叠在一起变成乱音！
     - **普通攻击（`NORMAL_ATTACK`）**：binding **不写 `skillId`**（`TurnActionFrame` 普攻的 `skillId` 为 `null` 时，`!binding.skillId` 为 true 命中；由于普通武将普攻只有一个动作类型匹配项，不写 `skillId` 恰好命中一次且不重叠）。
     - **大招（`ULTIMATE_SKILL`）**：binding **必须写该武将精确的大招 `skillId`**（字符串，例如 `'skill_gen_ult_67'`），确保只有真正释放该武将大招技能时才喊大招语音，绝不误命中其它技能也不叠音。
     - **眩晕跳过（`STUN_SKIP`）与持续伤害阵亡（`DEFEATED_BY_DOT`）**：各写 1 条不带 `skillId` 的 binding。
     - 汇总：12 名武将 × 4 种动作类型 = **48 个 `cues`（48 个唯一 `cueId`、48 个唯一 `assetPath`）+ 48 条 `bindings`**（每个 `(heroId, actionType)` 恰好 1 条 binding，数学上任意单帧 `action` 最多命中 1 条该武将语音，零叠音！）。
  4. **触发链路与单位模板 ID**：`apps/client/src/stores/battle-store.ts:106-109` 在每帧动作推进时已经调用：
     `const tplId = templateByUnitId[nextFrame.action.actorId] ?? 'hero_main';` → `voiceCuesForHeroAction(nextFrame.action, tplId)` → `audioManager.playVoicePlan(voicePlan, next.speed)`。所以 `binding.heroId` 填 `heroes.json` 的武将模板 `id`（如 `'hero_gen_67'`、`'hero_main'`）即可，**无需修改 `battle-store.ts`、`cues.ts` 或 `AudioManager.ts` 任何一行代码**！
  5. **官方校验脚本**：`apps/client/scripts/validate-voice-manifest.mjs`（`package.json` 脚本 `"assets:validate-voice": "node scripts/validate-voice-manifest.mjs"`）：
     - 校验 `schemaVersion === 1`、`cues`/`bindings` 为数组、`cueId` 非空不重复、`assetPath` 正则合法不重复且物理文件存在于 `apps/client/public/assets/<assetPath>` 且为常规文件且 `size > 0`、`format === 'mp3'`、`gainDb` 若存在为有限数字；`binding.heroId` 非空、`actionType` 属于 4 值集合、`cueId` 在 `cues` 中已登记、`skillId` 若存在为非空 string、`delayMs` 若存在为 `>= 0` 有限数、`volumeScale` 若存在在 `0..1` 之间；
     - 成功时标准输出 **`voice manifest valid: 48 cues, 48 bindings`**！
  6. **契约变更 `CC-02`（必须同步改旧测试，已在 §0.5 B 类审批）**：`apps/client/src/__tests__/voice-channel.test.ts` L148–157（断言生产 `VOICE_CUE_CATALOG` 是 `{ schemaVersion: 1, cues: [], bindings: [] }` 空表）与 L193–200（断言校验脚本输出包含 `'0 cues, 0 bindings'`）必须同步更新为断言 **48 cues / 48 bindings**（保留负向安全测试：例如构造不存在的 `skillId`、他人 `heroId` 或未知 `cueId` 时 `voiceCuesForHeroAction` 返回空数组）。

- **文件白名单**：
  - **新建音频资产（48 个 `.mp3`，全部纳入 git LFS 或普通 git —— 先检查仓库 `.gitattributes` 是否对 `*.mp3` 或 `public/assets` 配了 LFS filter：用 `git check-attr filter -- apps/client/public/assets/audio/bgm_v2/bgm_battle_base.mp3` 查询现有 MP3 的存储方式并跟随仓库既有惯例！若现有 MP3 走普通 git 就直接普通 git add，若走 LFS 确保 `git lfs` 可用后正常 `git add`，不要擅自改动 `.gitattributes`！）**：
    - `apps/client/public/assets/audio/voice_v2/<heroTemplateId>_<kind>.mp3` 共 48 个（`<kind>` 为 `normal` / `ult` / `stun` / `defeat` 四个小写后缀）。
  - **新建转换与生成脚本（1 个）**：`scripts/audio/convert-voice-wav-to-mp3.py`（本卡下文提供**已在本机 Python 3.13 实测通过**的完整代码；脚本执行后自动写入 48 个 MP3 和 `voice-cues.json`）。
  - **覆盖更新（由脚本自动重写）**：`apps/client/src/audio/voice-cues.json`。
  - **修改旧测试（按 `CC-02`）**：`apps/client/src/__tests__/voice-channel.test.ts`。
  - **不改的文件**：`apps/client/src/audio/cues.ts`、`AudioManager.ts`、`battle-store.ts`（运行时逻辑已 100% 支持）。

#### 2. 首批 12 名核心武将名单与 48 条中文台词（全部核对 `heroes.json` 与 `skills.json`）

**12 名武将选定依据**：主角云策 + 11 名高人气代表名将（涵盖肉盾/近战/法系/辅助/治疗/SP 女将全类型，是新手到后期最常上阵的面孔）。**所有 `heroId`、`heroName` 和大招 `skillId` 均已逐个从 `data/tables/seed/heroes.json`（`skillIds` 第二个元素）与 `skills.json`（`type === 'ULTIMATE'`）核实无误**（例如 `skill_gen_ult_67` 在 `skills.json` 中 `name: '长驱直入'`、`skill_main_ult` 名字 `'天命·万剑归宗'`、`skill_gen_ult_101` 名字 `'五行封禁'`）：

| 武将名 | `heroId`（`heroId` 绑定值） | 大招 `skillId`（仅大招 binding 填写） | 普攻台词（`NORMAL_ATTACK`） | 大招台词（`ULTIMATE_SKILL`） | 眩晕跳过台词（`STUN_SKIP`） | DOT 阵亡台词（`DEFEATED_BY_DOT`） |
| --- | --- | --- | --- | --- | --- | --- |
| 云策 | `hero_main` | `skill_main_ult` | 剑来，破敌！ | 天命所归，万剑归宗！ | 糟了，被封住了！ | 是我，大意了吗。 |
| 关羽 | `hero_gen_67` | `skill_gen_ult_67` | 关某在此，谁敢上前！ | 青龙偃月，长驱直入！ | 哼，竟使阴招。 | 兄弟情义，来世再续。 |
| 赵云 | `hero_gen_69` | `skill_gen_ult_69` | 枪出如龙！ | 龙胆亮银，一往无前！ | 手脚不听使唤了！ | 吾主，保重。 |
| 张飞 | `hero_gen_68` | `skill_gen_ult_68` | 燕人张翼德在此！ | 蛇矛裂地，随我破阵！ | 头好晕，怎么回事！ | 俺不服，俺不服啊！ |
| 诸葛亮 | `hero_gen_101` | `skill_gen_ult_101` | 奇门遁甲，去。 | 五行逆转，封禁乾坤！ | 且容亮调息片刻。 | 鞠躬尽瘁，死而后已。 |
| 刘备 | `hero_gen_115` | `skill_gen_ult_115` | 双股剑，诛邪！ | 仁义之师，天下归心！ | 诸位当心，敌军有诈！ | 汉室基业，托付于卿。 |
| 曹操 | `hero_gen_102` | `skill_gen_ult_102` | 挡我者，死！ | 天下枭雄，唯我独尊！ | 区区小技，也想困住我？ | 大业未竟，心有不甘。 |
| 吕布 | `hero_gen_86` | `skill_gen_ult_86` | 鼠辈，受死！ | 赤兔踏云，画戟灭世！ | 竟能困住本将军？！ | 我怎会败在这里。 |
| 周瑜 | `hero_gen_77` | `skill_gen_ult_77` | 琴音为刃，着！ | 赤壁烈火，焚尽八荒！ | 弦音骤断，可恶！ | 既生瑜，何生亮。 |
| 貂蝉 | `hero_gen_99` | `skill_gen_ult_99` | 妾身献丑了。 | 闭月羞花，倾世之舞！ | 哎呀，动不了了。 | 乱世浮生，终得解脱。 |
| 华佗 | `hero_gen_91` | `skill_gen_ult_91` | 青囊济世，去病！ | 五禽戏动，妙手回春！ | 老夫竟也中招了。 | 医者，难自医啊。 |
| 明月仙子 | `hero_gen_211` | `skill_gen_ult_211` | 月华如练，涤荡尘心。 | 九天揽月，仙辉普照！ | 月华凝滞，不可大意。 | 明月终将再升起。 |

> 司马懿（`hero_gen_98`）等其余武将后续扩展时，只需往脚本 `HERO_VO_LINES` 按同样 4 条格式追加并重新生成 WAV/MP3、同步更新测试预期数量即可；首批固定 **12 名 × 4 = 48 条**，`CC-02` 断言数字锁定为 **`48`**。

#### 3. Step 1：调用 `text_to_audio_plus` 生成 48 条中文干声 WAV（执行 agent 必须真实生成，严禁合成假音或静音冒充！）

**硬性规定**：
- **必须真实调用平台的语音合成工具生成人声语音**，**绝对禁止**用 Python 正弦波/噪声合成电子音或静音来伪造 MP3 通过文件大小检查（测试用合成波只在本文档编写阶段用于验证转码器数学正确性，落地交付给玩家的必须是真人感中文台词语音！真机验收 DoD 会抽听确认台词可辨识！）。
- **工具发现**：`text_to_audio_plus` 是延迟加载工具（不在初始工具列表里），执行 agent 必须先调用 `tool_search`（`query: "text_to_audio_plus"`）获取该工具的实时参数 Schema，再严格按返回 Schema 的参数名与要求调用（例如传入文本提示词 `prompt` 等，**参数名一律以 `tool_search` 返回的 schema 为准**）。
- **输出文件命名**：把每条生成的 WAV 保存（下载/移动）到统一临时目录，例如：
  `C:\Users\Administrator\AppData\Local\Temp\phase7_voice_wav\<cueId>.wav`
  （若 `tool_search` 返回的是音频 URL 则用 PowerShell `Invoke-WebRequest -Uri <url> -OutFile <路径>` 下载为 `.wav`；若直接返回本地文件路径则 `Copy-Item` 复制为该命名）。
- **文件名 `<cueId>` 严格规则**：`'vo_' + heroId + '_' + kind`（`kind` ∈ `normal`, `ult`, `stun`, `defeat`）：
  - 示例：云策普攻 = `vo_hero_main_normal.wav`，关羽大招 = `vo_hero_gen_67_ult.wav`，明月仙子 DOT 阵亡 = `vo_hero_gen_211_defeat.wav`；48 个文件名必须与下面转码脚本自动推导的 `<cueId>.wav` **一字不差**！
- **每条的 TTS 提示词（prompt）构造模板**：
  从 `scripts/audio/convert-voice-wav-to-mp3.py` 内置的 `HERO_VO_LINES` 数组中（或直接从下表）取该项的 `text`（台词原文）和 `voice`（声线与情绪描述），拼成如下自然语言提示词传给 TTS：
  > `请用中文配音朗读一句游戏武将战斗台词。声线与情绪要求：{voice}。要求纯人声干声、无背景音乐、无环境音效、无掌声杂音，普通话清晰字正腔圆，语速自然，整句时长控制在 1 到 3 秒之间。台词内容：“{text}”`
  - 批量建议：每次调用生成 1 条（单句最稳，不会把两句连读在一起）；可以并行分批发起（例如每批 8~12 条并发调用，分 4~5 批完成全部 48 条），避免单批 48 条触发限流。
- **质量自检与失败重试**：
  - 生成完 48 条后用 PowerShell 检查数量与大小：
    `Get-ChildItem "C:\Users\Administrator\AppData\Local\Temp\phase7_voice_wav\vo_*.wav" | Measure-Object` 的 `Count` 必须为 **48**，且每个文件大小 `Length > 2000` 字节；
  - 若某个文件缺失、损坏或生成失败：针对该 `cueId` 单独重新调用 `text_to_audio_plus` 重试（每个文件最多重试 2 次；若 TTS 平台持续不可用或额度耗尽，**立即停止并向用户如实报告已完成多少条、剩余哪些，绝不伪造静音文件蒙混过关！**）。

#### 4. Step 2：纯 Python 解码重采样 + `lameenc` 转码并自动生成 `voice-cues.json`（本机 Python 3.13 实测通过）

**为什么这样转码（已实测）**：
- 本机系统没有 `ffmpeg`（`shutil.which('ffmpeg')` 返回 `None`），但工作区 `E:\google\workspace\js\tools_audio\_vendor` 下存在 **Python 3.13 原生编译的 `lameenc.cp313-win_amd64.pyd`**（Python 3.13 解释器 `E:\google\workspace\js\.venv\Scripts\python.exe` 已实测 `import lameenc` 成功并编码出 `0xFFFB` MP3 同步头字节！）；
- Python 3.13 已移除标准库 `audioop`，因此**严禁 `import audioop`**！本脚本自带纯标准库 RIFF WAV 解码器（支持整数 PCM `format=1` 的 8/16/24/32-bit 以及 IEEE float `format=3` 的 32-bit、支持 `WAVE_FORMAT_EXTENSIBLE` 子格式识别、多声道均值混单声道、`math` 线性插值重采样到 44100Hz、截幅写入 16-bit PCM），再调用 `lameenc` 编码成 **44.1kHz、单声道、128kbps MP3**；
- **本脚本已在编写文档阶段用 48 个覆盖上述全部位深/采样率/声道组合的真实合成 RIFF WAV 文件做过端到端实跑测试，48 个 MP3 全部成功生成且全部通过官方 `validate-voice-manifest.mjs` 同款校验规则！**

**完整代码**（保存为 `scripts/audio/convert-voice-wav-to-mp3.py`；若 `scripts/audio/` 目录不存在先 `New-Item -ItemType Directory -Force scripts/audio` 创建；注意 `git add` 时只加这个 `.py` 脚本，**不要提交任何临时 WAV 文件**）：

```python
#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
阶段 7 · 78 核心武将 VO 转码与清单生成脚本（Python 3.13 实测通过，零第三方音频处理库依赖除 lameenc）。

用法（在 js-next 仓库根目录或任意目录执行）：
  python scripts/audio/convert-voice-wav-to-mp3.py --wav-dir "C:/Users/.../AppData/Local/Temp/phase7_voice_wav"

输入约定：
  --wav-dir 目录下必须存在全部 48 个 <cueId>.wav 文件（由 text_to_audio_plus 生成，文件名严格等于 cueId + '.wav'）。
  缺任何一条立即报错退出，绝不生成静音占位文件冒充语音。

输出：
  1. MP3 写入 apps/client/public/assets/audio/voice_v2/<...>.mp3（44100Hz、单声道、128kbps CBR）；
  2. 自动生成并覆盖 apps/client/src/audio/voice-cues.json（48 cues + 48 bindings，字段严格符合 cues.ts 与 validate-voice-manifest.mjs）。
"""
import argparse
import json
import math
import os
import struct
import sys
from pathlib import Path

SCRIPT_PATH = Path(__file__).resolve()
CLIENT_ROOT = SCRIPT_PATH.parents[2] / 'apps' / 'client'
DEFAULT_OUT_MP3_DIR = CLIENT_ROOT / 'public' / 'assets' / 'audio' / 'voice_v2'
DEFAULT_MANIFEST_PATH = CLIENT_ROOT / 'src' / 'audio' / 'voice-cues.json'

# lameenc 搜索路径：优先环境变量 LAMEENC_VENDOR_DIR，其次工作区 tools_audio/_vendor，再其次脚本上溯同级 tools_audio/_vendor
def load_lameenc():
    candidates = []
    env_dir = os.environ.get('LAMEENC_VENDOR_DIR')
    if env_dir:
        candidates.append(Path(env_dir))
    # E:/google/workspace/js/js-next/scripts/audio/ -> 上溯 4 级为 E:/google/workspace（再上一层 js 目录）
    # 直接用常见绝对路径候选保底（用户机器固定工作区在 E:\google\workspace\js）：
    candidates.append(Path(r'E:\google\workspace\js\tools_audio\_vendor'))
    for anc in SCRIPT_PATH.parents:
        candidates.append(anc / 'tools_audio' / '_vendor')
        candidates.append(anc / 'js' / 'tools_audio' / '_vendor')
    for d in candidates:
        if d and d.is_dir() and str(d) not in sys.path:
            sys.path.insert(0, str(d))
    try:
        import lameenc  # type: ignore
        return lameenc
    except Exception as exc:
        raise SystemExit(
            f'无法加载 lameenc（已尝试路径：{[str(c) for c in candidates]}）。'
            '请确认本机存在 tools_audio/_vendor/lameenc.cp313-win_amd64.pyd，'
            '或设置环境变量 LAMEENC_VENDOR_DIR 指向其所在目录。原始错误：' + repr(exc)
        )


# 12 名武将 × 4 场景 = 48 条台词（heroTemplateId 与 ultSkillId 均已核对 heroes.json 与 skills.json）
HERO_VO_LINES = [
    # 云策 hero_main
    dict(heroId='hero_main', heroName='云策', kind='normal', actionType='NORMAL_ATTACK', skillId=None, text='剑来，破敌！', voice='少年英武男声，清亮坚定，短促有力喊出'),
    dict(heroId='hero_main', heroName='云策', kind='ult', actionType='ULTIMATE_SKILL', skillId='skill_main_ult', text='天命所归，万剑归宗！', voice='少年英武男声，高亢激昂，气势磅礴地呐喊'),
    dict(heroId='hero_main', heroName='云策', kind='stun', actionType='STUN_SKIP', skillId=None, text='糟了，被封住了！', voice='少年英武男声，惊愕急切，低声短促'),
    dict(heroId='hero_main', heroName='云策', kind='defeat', actionType='DEFEATED_BY_DOT', skillId=None, text='是我，大意了吗。', voice='少年英武男声，虚弱不甘，气息渐弱地低语'),
    # 关羽 hero_gen_67（ult: skill_gen_ult_67 长驱直入）
    dict(heroId='hero_gen_67', heroName='关羽', kind='normal', actionType='NORMAL_ATTACK', skillId=None, text='关某在此，谁敢上前！', voice='中年低沉威严男声，浑厚沉稳，威压十足'),
    dict(heroId='hero_gen_67', heroName='关羽', kind='ult', actionType='ULTIMATE_SKILL', skillId='skill_gen_ult_67', text='青龙偃月，长驱直入！', voice='中年低沉威严男声，震喝怒吼，威风凛凛'),
    dict(heroId='hero_gen_67', heroName='关羽', kind='stun', actionType='STUN_SKIP', skillId=None, text='哼，竟使阴招。', voice='中年低沉威严男声，愠怒冷哼，压抑不悦'),
    dict(heroId='hero_gen_67', heroName='关羽', kind='defeat', actionType='DEFEATED_BY_DOT', skillId=None, text='兄弟情义，来世再续。', voice='中年低沉威严男声，悲壮沧桑，缓慢低沉'),
    # 赵云 hero_gen_69
    dict(heroId='hero_gen_69', heroName='赵云', kind='normal', actionType='NORMAL_ATTACK', skillId=None, text='枪出如龙！', voice='青年英武男声，清越锐利，迅捷利落'),
    dict(heroId='hero_gen_69', heroName='赵云', kind='ult', actionType='ULTIMATE_SKILL', skillId='skill_gen_ult_69', text='龙胆亮银，一往无前！', voice='青年英武男声，热血高燃，坚定呐喊'),
    dict(heroId='hero_gen_69', heroName='赵云', kind='stun', actionType='STUN_SKIP', skillId=None, text='手脚不听使唤了！', voice='青年英武男声，急迫惊讶，克制沉稳'),
    dict(heroId='hero_gen_69', heroName='赵云', kind='defeat', actionType='DEFEATED_BY_DOT', skillId=None, text='吾主，保重。', voice='青年英武男声，气息微弱，忠贞不舍地轻叹'),
    # 张飞 hero_gen_68
    dict(heroId='hero_gen_68', heroName='张飞', kind='normal', actionType='NORMAL_ATTACK', skillId=None, text='燕人张翼德在此！', voice='粗犷豪放男声，嗓门洪亮如雷，大大咧咧'),
    dict(heroId='hero_gen_68', heroName='张飞', kind='ult', actionType='ULTIMATE_SKILL', skillId='skill_gen_ult_68', text='蛇矛裂地，随我破阵！', voice='粗犷豪放男声，震天怒吼，狂暴热血'),
    dict(heroId='hero_gen_68', heroName='张飞', kind='stun', actionType='STUN_SKIP', skillId=None, text='头好晕，怎么回事！', voice='粗犷豪放男声，迷糊烦躁，大声嚷嚷'),
    dict(heroId='hero_gen_68', heroName='张飞', kind='defeat', actionType='DEFEATED_BY_DOT', skillId=None, text='俺不服，俺不服啊！', voice='粗犷豪放男声，不甘咆哮后虚弱收尾'),
    # 诸葛亮 hero_gen_101（ult: skill_gen_ult_101 五行封禁）
    dict(heroId='hero_gen_101', heroName='诸葛亮', kind='normal', actionType='NORMAL_ATTACK', skillId=None, text='奇门遁甲，去。', voice='儒雅沉稳男中音，从容淡定，胸有成竹'),
    dict(heroId='hero_gen_101', heroName='诸葛亮', kind='ult', actionType='ULTIMATE_SKILL', skillId='skill_gen_ult_101', text='五行逆转，封禁乾坤！', voice='儒雅沉稳男中音，不怒自威，清冷肃穆地吟诵'),
    dict(heroId='hero_gen_101', heroName='诸葛亮', kind='stun', actionType='STUN_SKIP', skillId=None, text='且容亮调息片刻。', voice='儒雅沉稳男中音，略显惊讶但仍保持风度，语速放缓'),
    dict(heroId='hero_gen_101', heroName='诸葛亮', kind='defeat', actionType='DEFEATED_BY_DOT', skillId=None, text='鞠躬尽瘁，死而后已。', voice='儒雅沉稳男中音，苍凉释然，缓慢低叹'),
    # 刘备 hero_gen_115
    dict(heroId='hero_gen_115', heroName='刘备', kind='normal', actionType='NORMAL_ATTACK', skillId=None, text='双股剑，诛邪！', voice='成熟温润男声，仁厚坚定，稳健有力'),
    dict(heroId='hero_gen_115', heroName='刘备', kind='ult', actionType='ULTIMATE_SKILL', skillId='skill_gen_ult_115', text='仁义之师，天下归心！', voice='成熟温润男声，激昂慷慨，王者号召之声'),
    dict(heroId='hero_gen_115', heroName='刘备', kind='stun', actionType='STUN_SKIP', skillId=None, text='诸位当心，敌军有诈！', voice='成熟温润男声，关切急切，大声提醒'),
    dict(heroId='hero_gen_115', heroName='刘备', kind='defeat', actionType='DEFEATED_BY_DOT', skillId=None, text='汉室基业，托付于卿。', voice='成熟温润男声，悲怆沉重，气息微弱'),
    # 曹操 hero_gen_102
    dict(heroId='hero_gen_102', heroName='曹操', kind='normal', actionType='NORMAL_ATTACK', skillId=None, text='挡我者，死！', voice='成熟霸气男低音，深沉果决，冷酷威严'),
    dict(heroId='hero_gen_102', heroName='曹操', kind='ult', actionType='ULTIMATE_SKILL', skillId='skill_gen_ult_102', text='天下枭雄，唯我独尊！', voice='成熟霸气男低音，狂傲大笑后爆喝，睥睨天下'),
    dict(heroId='hero_gen_102', heroName='曹操', kind='stun', actionType='STUN_SKIP', skillId=None, text='区区小技，也想困住我？', voice='成熟霸气男低音，不屑冷笑，傲然讥讽'),
    dict(heroId='hero_gen_102', heroName='曹操', kind='defeat', actionType='DEFEATED_BY_DOT', skillId=None, text='大业未竟，心有不甘。', voice='成熟霸气男低音，压抑不甘，低沉喘息'),
    # 吕布 hero_gen_86
    dict(heroId='hero_gen_86', heroName='吕布', kind='normal', actionType='NORMAL_ATTACK', skillId=None, text='鼠辈，受死！', voice='狂野傲慢男声，狂放不羁，狠厉凌厉'),
    dict(heroId='hero_gen_86', heroName='吕布', kind='ult', actionType='ULTIMATE_SKILL', skillId='skill_gen_ult_86', text='赤兔踏云，画戟灭世！', voice='狂野傲慢男声，仰天狂吼，天下无双的气势'),
    dict(heroId='hero_gen_86', heroName='吕布', kind='stun', actionType='STUN_SKIP', skillId=None, text='竟能困住本将军？！', voice='狂野傲慢男声，错愕暴怒，咬牙切齿'),
    dict(heroId='hero_gen_86', heroName='吕布', kind='defeat', actionType='DEFEATED_BY_DOT', skillId=None, text='我怎会败在这里。', voice='狂野傲慢男声，震惊不甘，声音逐渐嘶哑微弱'),
    # 周瑜 hero_gen_77
    dict(heroId='hero_gen_77', heroName='周瑜', kind='normal', actionType='NORMAL_ATTACK', skillId=None, text='琴音为刃，着！', voice='清俊优雅男声，从容自信，温润中带锋芒'),
    dict(heroId='hero_gen_77', heroName='周瑜', kind='ult', actionType='ULTIMATE_SKILL', skillId='skill_gen_ult_77', text='赤壁烈火，焚尽八荒！', voice='清俊优雅男声，意气风发，凌厉高昂地号令'),
    dict(heroId='hero_gen_77', heroName='周瑜', kind='stun', actionType='STUN_SKIP', skillId=None, text='弦音骤断，可恶！', voice='清俊优雅男声，意外受挫，轻咬牙关'),
    dict(heroId='hero_gen_77', heroName='周瑜', kind='defeat', actionType='DEFEATED_BY_DOT', skillId=None, text='既生瑜，何生亮。', voice='清俊优雅男声，苦涩无奈，长叹一声气息渐弱'),
    # 貂蝉 hero_gen_99
    dict(heroId='hero_gen_99', heroName='貂蝉', kind='normal', actionType='NORMAL_ATTACK', skillId=None, text='妾身献丑了。', voice='柔美灵动女声，婉转轻柔，妩媚带俏'),
    dict(heroId='hero_gen_99', heroName='貂蝉', kind='ult', actionType='ULTIMATE_SKILL', skillId='skill_gen_ult_99', text='闭月羞花，倾世之舞！', voice='柔美灵动女声，清亮婉转，如泣如诉地吟唱'),
    dict(heroId='hero_gen_99', heroName='貂蝉', kind='stun', actionType='STUN_SKIP', skillId=None, text='哎呀，动不了了。', voice='柔美灵动女声，娇嗔惊讶，轻声细语'),
    dict(heroId='hero_gen_99', heroName='貂蝉', kind='defeat', actionType='DEFEATED_BY_DOT', skillId=None, text='乱世浮生，终得解脱。', voice='柔美灵动女声，凄美轻柔，气息悠悠散去'),
    # 华佗 hero_gen_91
    dict(heroId='hero_gen_91', heroName='华佗', kind='normal', actionType='NORMAL_ATTACK', skillId=None, text='青囊济世，去病！', voice='慈祥老者男声，温和宽厚，气息饱满'),
    dict(heroId='hero_gen_91', heroName='华佗', kind='ult', actionType='ULTIMATE_SKILL', skillId='skill_gen_ult_91', text='五禽戏动，妙手回春！', voice='慈祥老者男声，铿锵有力，浩然正气'),
    dict(heroId='hero_gen_91', heroName='华佗', kind='stun', actionType='STUN_SKIP', skillId=None, text='老夫竟也中招了。', voice='慈祥老者男声，意外自嘲，呵呵苦笑'),
    dict(heroId='hero_gen_91', heroName='华佗', kind='defeat', actionType='DEFEATED_BY_DOT', skillId=None, text='医者，难自医啊。', voice='慈祥老者男声，沧桑感叹，缓缓低叹'),
    # 明月仙子 hero_gen_211
    dict(heroId='hero_gen_211', heroName='明月仙子', kind='normal', actionType='NORMAL_ATTACK', skillId=None, text='月华如练，涤荡尘心。', voice='清冷空灵女声，仙气缥缈，宁静悠远'),
    dict(heroId='hero_gen_211', heroName='明月仙子', kind='ult', actionType='ULTIMATE_SKILL', skillId='skill_gen_ult_211', text='九天揽月，仙辉普照！', voice='清冷空灵女声，空灵圣洁，恢宏而澄澈地吟唱'),
    dict(heroId='hero_gen_211', heroName='明月仙子', kind='stun', actionType='STUN_SKIP', skillId=None, text='月华凝滞，不可大意。', voice='清冷空灵女声，微蹙轻语，冷静提醒'),
    dict(heroId='hero_gen_211', heroName='明月仙子', kind='defeat', actionType='DEFEATED_BY_DOT', skillId=None, text='明月终将再升起。', voice='清冷空灵女声，缥缈释然，如月光散去般轻柔'),
]


def decode_wav_to_mono_pcm16(path: Path, target_rate: int = 44100) -> bytes:
    """纯标准库解析 RIFF WAV（支持 PCM format=1 的 8/16/24/32bit 与 IEEE float format=3 的 32bit），
    多声道混为单声道并线性插值重采样到 target_rate，返回 16-bit 小端 PCM 字节。不使用 audioop（Python 3.13 已移除）。"""
    raw = path.read_bytes()
    if len(raw) < 12 or raw[0:4] != b'RIFF' or raw[8:12] != b'WAVE':
        raise ValueError(f'{path.name} 不是合法 RIFF/WAVE 文件')
    pos = 12
    audio_format = None
    channels = None
    sample_rate = None
    bits_per_sample = None
    data_chunk = None
    while pos + 8 <= len(raw):
        cid = raw[pos:pos + 4]
        csize = struct.unpack('<I', raw[pos + 4:pos + 8])[0]
        body_start = pos + 8
        body_end = min(len(raw), body_start + csize)
        body = raw[body_start:body_end]
        if cid == b'fmt ' and len(body) >= 16:
            audio_format, channels, sample_rate, _byte_rate, _block_align, bits_per_sample = struct.unpack('<HHIIHH', body[:16])
            # WAVE_FORMAT_EXTENSIBLE (0xFFFE)：子格式 GUID 前 2 字节即真实格式（1=PCM, 3=float）
            if audio_format == 0xFFFE and len(body) >= 26:
                audio_format = struct.unpack('<H', body[24:26])[0]
        elif cid == b'data':
            data_chunk = body
        pos = body_start + csize + (csize % 2)  # RIFF chunk 偶字节对齐

    if audio_format not in (1, 3):
        raise ValueError(f'{path.name} 不支持的音频编码格式 {audio_format}（支持整数 PCM 与 32bit float）')
    if not channels or channels < 1 or not sample_rate or sample_rate < 8000:
        raise ValueError(f'{path.name} fmt 参数异常: channels={channels}, sample_rate={sample_rate}')
    if data_chunk is None or len(data_chunk) == 0:
        raise ValueError(f'{path.name} 音频 data 块为空（TTS 生成失败或文件损坏）')

    bps = bits_per_sample // 8
    if bps not in (1, 2, 3, 4):
        raise ValueError(f'{path.name} 不支持的采样位深 {bits_per_sample} bit')

    # 解码为每帧浮点标量（范围约 -1.0 ~ 1.0）
    frame_size = bps * channels
    total_frames = len(data_chunk) // frame_size
    if total_frames <= 0:
        raise ValueError(f'{path.name} 帧数为 0')
    floats = []
    mv = memoryview(data_chunk)
    for i in range(total_frames):
        base = i * frame_size
        acc = 0.0
        for ch in range(channels):
            off = base + ch * bps
            if audio_format == 3:
                val = struct.unpack('<f', bytes(mv[off:off + 4]))[0]
            elif bits_per_sample == 16:
                val = struct.unpack('<h', bytes(mv[off:off + 2]))[0] / 32768.0
            elif bits_per_sample == 24:
                b0, b1, b2 = mv[off], mv[off + 1], mv[off + 2]
                ival = b0 | (b1 << 8) | (b2 << 16)
                if ival & 0x800000:
                    ival -= 0x1000000
                val = ival / 8388608.0
            elif bits_per_sample == 32:
                val = struct.unpack('<i', bytes(mv[off:off + 4]))[0] / 2147483648.0
            else:  # 8-bit unsigned PCM
                val = (mv[off] - 128) / 128.0
            acc += val
        floats.append(acc / channels)

    # 线性重采样到 target_rate
    if sample_rate != target_rate:
        out_len = max(1, int(round(len(floats) * target_rate / sample_rate)))
        resampled = []
        ratio = sample_rate / float(target_rate)
        for j in range(out_len):
            src_pos = j * ratio
            idx = int(src_pos)
            frac = src_pos - idx
            s0 = floats[idx] if idx < len(floats) else 0.0
            s1 = floats[idx + 1] if (idx + 1) < len(floats) else s0
            resampled.append(s0 + (s1 - s0) * frac)
        floats = resampled

    pcm_bytes = bytearray()
    for v in floats:
        clipped = max(-1.0, min(1.0, v))
        pcm_bytes += struct.pack('<h', int(round(clipped * 32767.0)))
    return bytes(pcm_bytes)


def encode_mp3(lameenc, pcm: bytes, sample_rate: int = 44100, bitrate: int = 128) -> bytes:
    enc = lameenc.Encoder()
    enc.set_bit_rate(bitrate)
    enc.set_in_sample_rate(sample_rate)
    enc.set_channels(1)
    enc.set_quality(2)
    out = enc.encode(pcm) + enc.flush()
    if len(out) < 100 or not (out[0] == 0xFF or out[:3] == b'ID3'):
        raise ValueError('lameenc 编码结果异常或为空（文件头非 MP3 同步字）')
    return out


def main():
    ap = argparse.ArgumentParser(description='阶段7 78 武将 VO 批量转码 MP3 并生成 voice-cues.json')
    ap.add_argument('--wav-dir', required=True, help='存放 48 个 <cueId>.wav 源文件的临时目录')
    args = ap.parse_args()

    wav_dir = Path(args.wav_dir).resolve()
    lameenc = load_lameenc()
    DEFAULT_OUT_MP3_DIR.mkdir(parents=True, exist_ok=True)
    DEFAULT_MANIFEST_PATH.parent.mkdir(parents=True, exist_ok=True)

    # 先全部检查源 WAV 是否存在再开始写任何输出，杜绝半成品清单
    missing = []
    for item in HERO_VO_LINES:
        cue_id = f"vo_{item['heroId']}_{item['kind']}"
        p = wav_dir / f'{cue_id}.wav'
        if not p.is_file() or p.stat().st_size < 1000:
            missing.append(str(p))
    if missing:
        raise SystemExit('缺少以下 TTS WAV 源文件（请先调用 text_to_audio_plus 生成全部 48 条再运行本脚本）：\n  ' + '\n  '.join(missing))

    cues = []
    bindings = []
    for item in HERO_VO_LINES:
        hero_id = item['heroId']
        kind = item['kind']
        cue_id = f'vo_{hero_id}_{kind}'
        rel_asset = f'audio/voice_v2/{hero_id}_{kind}.mp3'
        pcm = decode_wav_to_mono_pcm16(wav_dir / f'{cue_id}.wav', 44100)
        mp3_bytes = encode_mp3(lameenc, pcm)
        (DEFAULT_OUT_MP3_DIR / f'{hero_id}_{kind}.mp3').write_bytes(mp3_bytes)
        cues.append({'cueId': cue_id, 'assetPath': rel_asset, 'format': 'mp3'})

        binding = {
            'heroId': hero_id,
            'actionType': item['actionType'],
            'cueId': cue_id,
            'volumeScale': 0.95 if kind == 'normal' else 1.0,
        }
        if item['skillId'] is not None:
            binding['skillId'] = item['skillId']
        if kind == 'ult':
            binding['delayMs'] = 80
        bindings.append(binding)

    manifest = {'schemaVersion': 1, 'cues': cues, 'bindings': bindings}
    DEFAULT_MANIFEST_PATH.write_text(json.dumps(manifest, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
    print(f'OK: 已生成 {len(cues)} 个 MP3 与 {len(bindings)} 条 bindings -> {DEFAULT_MANIFEST_PATH}')


if __name__ == '__main__':
    main()

```

**执行命令（PowerShell，在 `js-next` worktree 根目录运行）**：
```powershell
& "E:\google\workspace\js\.venv\Scripts\python.exe" scripts/audio/convert-voice-wav-to-mp3.py --wav-dir "C:\Users\Administrator\AppData\Local\Temp\phase7_voice_wav"
# 随后立即运行官方校验脚本验证：
pnpm --filter @js/client run assets:validate-voice
```
**预期标准输出**：转码脚本输出 `OK: 已生成 48 个 MP3 与 48 条 bindings -> ...`，官方校验脚本输出 `voice manifest valid: 48 cues, 48 bindings`（退出码 `0`）！

**抽查生成的 `voice-cues.json` 片段形态**（脚本自动写入 `apps/client/src/audio/voice-cues.json`，供核对理解，无需手改）：
```json
{
  "schemaVersion": 1,
  "cues": [
    { "cueId": "vo_hero_main_normal", "assetPath": "audio/voice_v2/hero_main_normal.mp3", "format": "mp3" },
    { "cueId": "vo_hero_main_ult", "assetPath": "audio/voice_v2/hero_main_ult.mp3", "format": "mp3" }
  ],
  "bindings": [
    { "heroId": "hero_main", "actionType": "NORMAL_ATTACK", "cueId": "vo_hero_main_normal", "volumeScale": 0.95 },
    { "heroId": "hero_main", "actionType": "ULTIMATE_SKILL", "cueId": "vo_hero_main_ult", "volumeScale": 1, "skillId": "skill_main_ult", "delayMs": 80 }
  ]
}
```
（上面 JSON 仅为前 2 项格式示意，**正式文件由 Python 脚本一次性生成完整的 48 项，不要手工复制这个只有 2 项的片段去覆盖正式文件**！若需手工确认内容，直接 `Get-Content apps/client/src/audio/voice-cues.json -Raw` 查看脚本生成的完整文件。）

#### 5. Step 3：按 `CC-02` 更新旧测试 `apps/client/src/__tests__/voice-channel.test.ts`

先 Read `apps/client/src/__tests__/voice-channel.test.ts` 全文（重点 L130–210 区域），确认旧测试写法（它通过 `VOICE_CUE_CATALOG` 和 `voiceCuesForHeroAction` 以及 `execFileSync` 调 `validate-voice-manifest.mjs` 做断言），然后做以下精确更新（保留该文件中**所有其他旧测试原样不动**！例如 SFX/BGM 目录、负向匹配安全测试等）：

1. 在 L148–157 附近的「生产注册表保持显式空表」用例处：
   - 原断言（形如 `expect(VOICE_CUE_CATALOG).toEqual({ schemaVersion: 1, cues: [], bindings: [] })` 或 `expect(VOICE_CUE_CATALOG.cues).toHaveLength(0)`）改为：
     ```ts
     // 契约变更 CC-02：原断言 voice-channel.test.ts 空注册表/0 cues（未录制期）→ 新权威 BACKLOG L48 / ROADMAP L59 外部录制 VO 入包
     expect(VOICE_CUE_CATALOG.schemaVersion).toBe(1);
     expect(VOICE_CUE_CATALOG.cues).toHaveLength(48);
     expect(VOICE_CUE_CATALOG.bindings).toHaveLength(48);
     // 校验 12 名核心武将每人恰好有 4 种合法动作绑定，且普攻无 skillId、大招有精确 skillId
     const coreHeroIds = [
       'hero_main', 'hero_gen_67', 'hero_gen_69', 'hero_gen_68', 'hero_gen_101', 'hero_gen_115',
       'hero_gen_102', 'hero_gen_86', 'hero_gen_77', 'hero_gen_99', 'hero_gen_91', 'hero_gen_211',
     ];
     for (const heroId of coreHeroIds) {
       const mine = VOICE_CUE_CATALOG.bindings.filter((b) => b.heroId === heroId);
       expect(mine).toHaveLength(4);
       expect(mine.map((b) => b.actionType).sort()).toEqual(
         ['DEFEATED_BY_DOT', 'NORMAL_ATTACK', 'STUN_SKIP', 'ULTIMATE_SKILL'].sort(),
       );
     }
     // 负向安全断言仍然成立：非 12 名核心武将的其他武将或未匹配动作不会命中我们的专属绑定
     const outsiderHero = { actionType: 'NORMAL_ATTACK', skillId: null } as Parameters<typeof voiceCuesForHeroAction>[0];
     expect(voiceCuesForHeroAction(outsiderHero, 'hero_gen_999999_nonexistent')).toEqual([]);
     ```
   - 把该测试用例标题从「生产注册表保持显式空表，原版无语音资产时不猜测绑定」改为「生产注册表已登记阶段7核心12武将VO资产（48 cues / 48 bindings）」（保持 `it(...)` 结构合法，若别处依赖测试名字符串（通常不会）保持唯一）。
2. 在 L193–200 附近运行校验脚本的断言处：
   - 原 `expect(...).toContain('0 cues, 0 bindings')` 改为：
     ```ts
     // 契约变更 CC-02：空表校验输出断言更新为阶段7核心VO入包后的精确数量
     expect(output).toContain('voice manifest valid: 48 cues, 48 bindings');
     ```
     （变量名以该文件实读时的实际变量名为准，例如 `result` / `stdout` / `output`；同时确认测试辅助函数里不再断言 `toContain('0 cues')`。）
3. **补充真实资产匹配测试（可新增到 `voice-channel.test.ts` 末尾或单独测试）**：
   - 用 `voiceCuesForHeroAction` 模拟一帧关羽大招动作（`{ actionType: 'ULTIMATE_SKILL', skillId: 'skill_gen_ult_67', actorId: 'u1', ... }` 满足 `TurnActionFrame` 必填字段 —— 参考该测试文件 L130 附近已有的 `TurnActionFrame` mock 对象写法直接复用其工厂函数！）：传入 `templateId = 'hero_gen_67'` 断言返回数组长度为 **1** 且 `cueId === 'vo_hero_gen_67_ult'`；
   - 关羽普攻帧（`actionType: 'NORMAL_ATTACK', skillId: null`）断言返回 `['vo_hero_gen_67_normal']` 对应 cueId 的 1 个元素；若给关羽传别人的大招 `skillId`（如 `'skill_gen_ult_69'`）且 `actionType` 是 `'ULTIMATE_SKILL'`，断言返回 **`[]`（精确 `skillId` 门禁生效，不串武将台词）**！

#### 6. 先红后绿执行顺序与 Step Checklist

> 本卡特殊之处在于：代码逻辑（`cues.ts`、`battle-store.ts`）已存在，新功能全靠「录制资产 + 注册清单」实现。因此「先红」体现为：**先把 `voice-channel.test.ts` 的预期改为 48 cues / 48 bindings 并运行，看到测试因当前注册表为空而失败（RED）**，然后再生成 WAV、转码 MP3、写入清单使其转绿（GREEN）！

- [ ] **Step 1（先改测试跑 RED）**：
  - 在 worktree `phase-7e2` 中按 §5 修改 `apps/client/src/__tests__/voice-channel.test.ts` 的预期为 48 cues / 48 bindings；
  - 运行 `pnpm --filter @js/client exec vitest run --maxWorkers=10 src/__tests__/voice-channel.test.ts` → **预期失败（RED，显示实际为 0 条或校验脚本失败）**。
- [ ] **Step 2（真实 TTS 录制 48 条 WAV）**：
  - 用 `tool_search` 查 `text_to_audio_plus` 并按 §3 生成全部 48 个 `<cueId>.wav` 到 `%TEMP%\phase7_voice_wav\`；
  - 用 PowerShell 核对 48 个文件全部存在且非空（缺一则补齐，绝不跳过）。
- [ ] **Step 3（落盘转码脚本并生成 MP3 与清单转 GREEN）**：
  - 保存 `scripts/audio/convert-voice-wav-to-mp3.py`（§4 完整代码），执行：
    `& "E:\google\workspace\js\.venv\Scripts\python.exe" scripts/audio/convert-voice-wav-to-mp3.py --wav-dir "$env:TEMP\phase7_voice_wav"`
  - 运行官方校验：`pnpm --filter @js/client run assets:validate-voice` → 输出 `voice manifest valid: 48 cues, 48 bindings`；
  - 重跑 `pnpm --filter @js/client exec vitest run --maxWorkers=10 src/__tests__/voice-channel.test.ts` → **全部 PASS（GREEN）**。
- [ ] **Step 4（清理临时 WAV 与仓库安全检查）**：
  - 确认 48 个 `.wav` **没有被复制进 git 仓库目录**（MP3 体积很小，44.1kHz 单声道 128kbps 下每秒约 16KB，2 秒语音约 32KB，48 个总共约 1.5MB，非常轻量，完全适合直接随包分发）；删除临时目录 `%TEMP%\phase7_voice_wav`（可选，非 git 目录不影响 git 状态）；
  - 运行 `git status --short` 核对变动文件**只包含** `scripts/audio/convert-voice-wav-to-mp3.py`、`apps/client/src/audio/voice-cues.json`、`apps/client/src/__tests__/voice-channel.test.ts` 与 `apps/client/public/assets/audio/voice_v2/` 下 48 个新 `.mp3`（共 51 个路径），没有任何多余临时文件！
- [ ] **Step 5（包级回归与独立提交）**：
  - 串行跑：
    ```powershell
    pnpm --filter @js/client exec tsc -p tsconfig.json --noEmit
    pnpm --filter @js/client run assets:validate-voice
    pnpm --filter @js/client exec vitest run --maxWorkers=10
    pnpm --filter @js/client run check:webview-css
    ```
  - 全部通过后精确 `git add`（只加具体路径，不用 `git add .`）并 commit：
    ```powershell
    git add scripts/audio/convert-voice-wav-to-mp3.py `
      apps/client/src/audio/voice-cues.json `
      apps/client/src/__tests__/voice-channel.test.ts `
      apps/client/public/assets/audio/voice_v2
    git commit -m "feat(phase-7e2): T7-E78 录制12名核心武将48条中文战斗VO并接入voice-cues.json（CC-02）"
    ```
    （`git add apps/client/public/assets/audio/voice_v2` 指定新增目录是精确的，仅包含本卡新增的 48 个 MP3，不会误加其它未跟踪目录。）

#### 7. MuMu 真机实听 DoD（最终必须听到人说出对应中文台词）

- [ ] 运行 `pnpm --filter @js/client run assets:validate-voice` 输出 `voice manifest valid: 48 cues, 48 bindings`；48 个 MP3 在 `apps/client/public/assets/audio/voice_v2/` 下逐个存在且大小均在 10KB~150KB 合理语音区间（没有只有几百字节的空音频）。
- [ ] 用本地联调环境启动后端（`:3001`）和 MuMu 客户端（包名 `com.jiangshen.game`），进入一场包含**关羽（`hero_gen_67`）和云策主角**的战斗（若测试账号没有关羽，可在战斗回放或战役守军/切磋对手中使用关羽，或在测试环境给账号发放关羽上阵）：
  - 打开游戏音效音量（确保游戏设置里音效/语音通道未静音），进入战斗播放；
  - **普攻语音**：关羽或云策执行普通攻击时能听到对应的中文喊招声（如「关某在此，谁敢上前！」「剑来，破敌！」），而不是完全无声（若浏览器/模拟器首次加载音频有自动播放限制，先点击一下战斗画面解锁 WebAudio）；
  - **大招语音**：怒气满 100 释放大招时，能听到对应武将的**大招专属台词**（如关羽「青龙偃月，长驱直入！」、云策「天命所归，万剑归宗！」），且与普攻语音明显不同、不是每次出招都重复同一句；
  - **不同武将区分**：赵云（若上阵 `hero_gen_69`）放技能和关羽放技能说出的台词不同，证明 `heroId` 与 `skillId` 精准匹配、没有串线或全员共用一句；
  - **播放性能与兼容**：语音播放时战斗 3D 动画流畅、背景音乐正常压低或共存（`VOICE_BUS_RESERVATION` 总线正常），无爆音、无报错日志（logcat 中无 `NotAllowedError` 未捕获崩溃或 MP3 解码 404/500 网络错误 —— 用浏览器 DevTools Network 或 adb logcat 过滤 `voice_v2` 确认 48 个 MP3 请求返回 HTTP 200 而不是 404！**这是路径写错最直观的验证**：若请求 URL 出现 `/assets/assets/audio/...` 双重路径导致 404，立即检查 `assetPath` 是否多写了前缀）。

---

---

## §九 Wave 7E-3 视听美术专项

> 本节包含 1 个执行任务：`T7-ED01`（D-01 三阶立绘差异化与 Live2D `webgl-rig-v2` 动态立绘运行时扩展）。
> 本任务属「美术资产生产 + 自研 WebGL2 分层网格动态立绘运行时」专项，**零数据库新表、零游戏业务逻辑改动、零货币/协议变更**。执行前必须完整阅读本卡「§1 规范裁决与实测基线」「§2 白名单边界」与「§5 硬门禁约束」，严禁把「复制同图 / 只换背景色 / 只加光环或调色」当作升阶立绘，也严禁给非白名单武将批量强塞低质量动态立绘。

---

### `T7-ED01` D-01：三阶立绘差异化（首批 12 将）与 Live2D `webgl-rig-v2` 运行时扩展（首批 4 旗舰将）

#### 1. 基本信息、分支与文件白名单

| 项目 | 值 |
|---|---|
| 任务 ID / 来源 | `T7-ED01`（BACKLOG D-01 视听美术线，`docs/art/ART_SEMI_AUTO_REFINEMENT_SPEC.md` D-01 / D-03 / D-06 / D-07 / L40 / L69 / L312 裁决项） |
| 执行分支 / worktree | 分支 `feat/phase-7e3-d01-visual`；worktree `E:\google\workspace\js\worktrees\phase-7e3` |
| 前置依赖 | 与 01~74 玩法逻辑零耦合；建议在 Wave 7A～7D 合并主干后再执行（或并行独立 worktree 开发，最后由 `T7-CLOSE` 统一合并，因只改 `apps/client/src/main.tsx` 1 行 import 与立绘资产目录，冲突面极小） |
| 预估工作量 | 前端运行时 + 单测（0.5 人日）+ 12 将三阶立绘生产与像素硬门（2~3 人日）+ 4 将拆层补洞与 `rig.json` 绑定（1~2 人日）+ 导入与真机验收（0.5 人日） |
| 新增依赖 / 新表 | **零新增 npm 依赖**（复用客户端已有 `three: 0.187.0` 与 `@types/three: 0.187.0`，用 `await import('three')` 动态懒加载拆包）；**零数据库表** |

**允许新增或修改的文件（文件白名单，超出范围一律需说明理由）**：

1. 新增 `apps/client/src/assets/hero-live2d-webgl-rig-v2-manifest.ts`（`rig.json` 严格校验与眼部/嘴部独立运动曲线纯函数）；
2. 新增 `apps/client/src/assets/hero-live2d-webgl-rig-v2.ts`（基于 Three.js WebGL2 的多层独立网格动态立绘 loader 与运行时自注册）；
3. 修改 `apps/client/src/main.tsx`（仅加 **1 行** 副作用 import，位置精确见 §4）；
4. 新增 `apps/client/src/__tests__/hero-live2d-webgl-rig-v2.test.ts`（Vitest 单测）；
5. 新增 `scripts/art/check-d01-portrait-delta.py`（三阶立绘差异化纯 CPU 硬门脚本，本卡提供完整可运行代码）；
6. 新增 `scripts/art/build-d01-runtime-bundles.py`（一键生成 `runtime-bundle.json` 与 `rig.json` 打包脚本，本卡提供完整可运行代码）；
7. 正式导入产物（通过官方 `tools/art-ingest/hero-visual-import.mjs` 导入，不手工乱改索引）：
   - `apps/client/public/anime-heroes/portraits/<templateId>_t1.webp`、`_t2.webp`、`_t3.webp`（仅 12 个白名单武将，共 36 张）；
   - `apps/client/public/anime-heroes/live2d/<templateId>/rig.json` 与 `.../layers/*.webp`（仅 4 个 Live2D 白名单武将）；
   - `apps/client/src/assets/hero-visual-index.generated.json`（由导入器自动更新）；
8. 备份证据（**放在仓库外的备份目录，不进 git 提交**，路径见 §9）。

**不在本卡修改范围内**：`hero-visual-policy.json`（现有优先级已经够用，见 §3）、`hero-visual.schema.ts`（`HERO_LIVE2D_RUNTIMES` 已包含 `'webgl-rig-v2'`，见 §1）、业务战斗引擎、任何服务端表结构。执行结束后 `git status` 若出现白名单以外的改动必须清理或单独说明。

#### 2. 规范裁决、源码事实与现场实测基线（全部已核对）

**（1）`docs/art/ART_SEMI_AUTO_REFINEMENT_SPEC.md`（v0.2 已由负责人裁决）的硬约束原文**

| 行号 | 裁决原文/要点 | 本任务的强制执行方式 |
|---|---|---|
| L50（D-01） | 「采用 ComfyUI SeeThrough 自动拆层补洞 + 开源 MIT 绑定器与 WebGL2 运行时……零商业 SDK 授权费；**仅 T0 重点档与旗舰女将**做真交互 Live2D，T1/T2 保持静态立绘加粒子氛围」 | 用 Three.js（MIT 协议）自研 `webgl-rig-v2` WebGL2 渲染器，不引入 Cubism 商业 SDK；**只有 4 个旗舰/T0 白名单武将配 `live2d`**，其余 8 将只做三阶静态立绘差异化 |
| L40 | 「**Live2D 仍为整张图/五层同变换刚性晃动，或眼部/嘴部/背景无独立运动 → 拒绝**」 | 在 `parseWebglRigV2Manifest` 中设**硬门禁**：图层数 `< 4` 直接拒绝；缺少独立 `role === 'eyes'` 或 `role === 'mouth'` 图层直接拒绝；渲染器对眼部施加独立眨眼曲线、嘴部独立微张曲线、发丝/衣袖顶点柔性形变（非整图刚性平移） |
| L52（D-03） | 「先生成干净纯底无特效的角色本体 `core` 图（**T1/T2/T3 独立换装换姿**，同步供下游 Live2D/3D 无损复用），再叠加独立背景与特效层；日常以 `data/tables/seed/hero-design-cards.json` 为 395 将唯一主表」 | 先定每将 T1/T2/T3 独立换装与姿态设计稿再生成 `core` 本体图，禁止同一底图叠不同光效交付三档 |
| L55（D-06） | 「区分男女与长者体型，统一 7.5 头身清透东方仙侠半厚涂，**正式废止旧 `ART_DIRECTION.md` §4.1 全员性转御姐口径**；旗舰女性角色保留古风仙灵魅力」 | 生图提示词明确按角色真实性别（男将保持男性武人骨架/面部/须发特征，禁止画成御姐；女将保持古风仙灵女性特征），头身比 7.5 |
| L69 | 三阶立绘反例：`t1/t2/t3` 三个文件字节数与 SHA-256 完全相同，原因是「生产流程没有分档设计稿 + 档间差异作为前置产物，直接拿同图占位」→「**三档必须重做，禁止靠叠加环/背景/调色冒充升阶**」 | 用本卡提供的 `check-d01-portrait-delta.py` 做 SHA-256 两两互异 + 主体轮廓蒙版 IoU（`0.35~0.92`）+ 蒙版交集颜色 MAE（`>= 6.0`）三重硬门拦截 |
| L312 / L723 / L819 | `webgl-rig-v2` 为推荐默认自研通用 WebGL2 分层网格动态立绘路线，区别于官方 Cubism 原生格式 | 运行时 ID 固定使用 schema 已定义的 `'webgl-rig-v2'`，文档与代码中不得把它称作官方 Cubism Live2D 格式 |

**（2）前端与导入器源码事实（行号已逐一核对）**

- `packages/shared/src/schemas/hero-visual.schema.ts`：
  - `HERO_LIVE2D_RUNTIMES = ['cubism4', 'layer-rig-v1', 'webgl-rig-v2'] as const` —— **`'webgl-rig-v2'` 已在运行时枚举中**，无需改 schema；
  - `HeroLive2DBindingSchema` 为 `.strict()`，仅允许字段 `{ runtime, entry, fit? }`（`entry` 为 `PublicAssetUrlSchema`，必须是安全的公开静态资源 URL 路径）—— 因此 `webgl-rig-v2` 的自定义图层参数**全部放在 `entry` 指向的 `rig.json` 里**，不能塞进 `binding` 对象。
- `apps/client/src/assets/hero-live2d-runtime.ts`（全文 59 行）：
  - `HeroLive2DMountHandle = { destroy(): void }`；
  - `HeroLive2DMountResult = { ok: true; handle: HeroLive2DMountHandle } | { ok: false; reason: string }`；
  - `HeroLive2DRuntimeLoader = (host: HTMLElement, binding: HeroLive2DBinding) => Promise<HeroLive2DMountResult>`；
  - `mountHeroLive2D` 在找不到 loader 时返回 `{ ok: false, reason: 'runtime-not-installed:' + runtime }`，在 loader 抛异常时捕获并返回 `{ ok: false, reason }`，**调用方拿到 `ok:false` 自动降级静态立绘** —— 所以本卡 loader 在 WebGL 不可用或资产加载失败时返回 `{ ok:false, reason }` 就能无缝降级，绝不白屏卡死。
- `apps/client/src/assets/hero-live2d-layer-rig.ts:456-461` 注册范式：调用 `registerHeroLive2DRuntime('layer-rig-v1', (host, binding) => mountLayerRig(host, binding))` 导出 `installLayerRigRuntime()`，并在模块末尾直接调用 `installLayerRigRuntime()`；`apps/client/src/main.tsx:5-6` 通过 `import './assets/hero-live2d-layer-rig';` 副作用导入完成注册。本卡完全照此模式注册 `webgl-rig-v2`。
- 三阶立绘前端展示链路**已经完整存在，本卡无需重写面板**：
  - `apps/client/src/ui/panels/HeroStagePanel.tsx:203-213`：`const unlockedTier = getUnlockedAscensionTier(current.star)`，用户可切换 `previewTier`（三阶预览按钮），`const stageTier = \`tier${previewTier}\` as HeroPortraitTier`，传入 `useHeroShowcase(visualHeroId, stageTier, requestedStageMode, STAGE_DEFAULT_ORDER)`；
  - `data/tables/seed/hero-visual-policy.json` 的 `surfaces` 策略已经配置好：
    - `"stage": ["live2d", "portrait2d", "model3d"]`（舞台展示优先动态立绘，无 Live2D 时自动落到静态三阶立绘）；
    - `"portrait": ["portrait2d", "live2d", "model3d"]`（立绘模式优先静态立绘）；
  - 因此玩家在前端通过形态切换按钮（`HeroVisualModeSwitch`）切到「立绘」形态时，看到的就是当前选中 `tier1/tier2/tier3` 对应的 `<id>_t1/_t2/_t3.webp`；切到「Live2D」形态时看到 `webgl-rig-v2` 动态立绘（若该武将配了 Live2D 且 WebGL 可用）。**不需要改 `hero-visual-policy.json` 或 `HeroStagePanel.tsx`。**

**（3）官方导入器 `tools/art-ingest/hero-visual-import.mjs` 严格校验规则（违反任一条即 fail 退出）**

| 行号 | 规则 | 本卡对应写法 |
|---|---|---|
| L137-141 | 顶层只允许 `['schemaVersion','templateId','revision','status','generatedAt','variants','files','approvals','qcSummary']`，`schemaVersion` 为 `1` 或 `2` | 打包脚本写 `schemaVersion: 1` |
| L151-158 | `variants` **只允许键 `'live2d'` 和 `'model3d'`**（**不允许写 `variants.portrait2d`！**），`variants.live2d` 只允许 `{ runtime, entry, fit }` | 静态三阶立绘只写在 `files` 里；只有 4 个 Live2D 武将的 `variants` 才写 `{ "live2d": { "runtime": "webgl-rig-v2", "entry": "live2d/rig.json" } }` |
| L172-176 | `files[]` 每项严格只允许 `{ role, path, sha256, bytes }`，`sha256` 必须 64 位小写 hex，`bytes` 为精确字节数 | 打包脚本用 Python `hashlib.sha256` 与 `Path.stat().st_size` 自动计算填入，导入器还会复算核对 |
| L181-182 | `variants.live2d.entry` 必须指向 `files` 中 `role === 'live2d'` 的文件路径 | `entry` 为 `'live2d/rig.json'`，且 `files` 中有 `{ role:'live2d', path:'live2d/rig.json', ... }` |
| L355-363 | `portrait2dTier1/2/3` 的 `file.path` 的 **basename 必须严格为 `${templateId}_t1.webp` / `_t2.webp` / `_t3.webp`**，导入后投放到 `anime-heroes/portraits/<文件名>` | 打包脚本输出 `<hid>_t1.webp` 等标准文件名，`path` 直接写文件名 |
| L370-374 | `role === 'live2d'` 的 `file.path` **必须以 `'live2d/'` 开头**，导入后投放到 `anime-heroes/live2d/<templateId>/<去掉 live2d/ 前缀的相对路径>` | 所有 Live2D 文件写 `'live2d/rig.json'` 与 `'live2d/layers/xxx.webp'`，`rig.json` 中图层 `src` 写 `'layers/xxx.webp'`（loader 用 `new URL(layer.src, resolvedRigUrl)` 解析到同目录 `layers/` 下，已验证对应关系） |
| L107-129 | `approvals` 若提供，每个 kind 必须含非空 `revision`、`reviewer`、`decidedAt`；`approvals.portrait2d` 要求 `files` 有 2D 资产；`approvals.live2d` 要求 `variants.live2d` 存在 | 打包脚本按此生成；静态武将只写 `approvals.portrait2d`，Live2D 武将加写 `approvals.live2d` |
| L404、L566-604 | `manifest.status` 必须为 `'approved'`（否则会被 skip 不导入！）；CLI 支持 `--bundles <目录> --public <目录> --out <索引JSON路径> --dry-run --now <iso>` | 写 `status: 'approved'`、`revision: 'phase7-d01-v1'`；先跑 `--dry-run` 验证再正式导入 |

**（4）立绘同图占位现场实测基线（2026-12-29 现场用 Python 重算，数字准确可复核）**

- `apps/client/public/anime-heroes/portraits/` 目录当前共有 **1191** 个文件；
- `data/tables/seed/heroes.json` 共 **421** 条记录，其中 **394** 个 `id` 在 portraits 目录下 `_t1.webp / _t2.webp / _t3.webp` 三个文件全部存在（27 个三文件未全齐）；
- **这 394 个三阶文件齐全的武将中，有 393 个的 `_t1/_t2/_t3.webp` 三张文件 SHA-256 完全相同**，仅 1 个三张互不相同、0 个部分相同（即同图占位率 393/394 = **99.75%**）；
- 抽样铁证：`hero_gen_102`（曹操）的 `_t1.webp / _t2.webp / _t3.webp` 三张文件均为 **117,562 字节**，SHA-256 前 16 位均为 **`ec4e1c888e5cea97`**，尺寸均为 **`1024 × 1536` RGBA WebP**。

执行 agent 开始本卡时，先用下面这条只读命令复核现场基线并把输出贴进完成报告（证明基线确实被消除）：

```powershell
& 'E:\google\workspace\js\.venv\Scripts\python.exe' -c "import os,hashlib,json; p=r'apps/client/public/anime-heroes/portraits'; ids=[h['id'] for h in json.load(open(r'data/tables/seed/heroes.json',encoding='utf-8')) if isinstance(h,dict) and 'id' in h]; fs=[(hashlib.sha256(open(os.path.join(p,f'{i}_t1.webp'),'rb').read()).hexdigest(),hashlib.sha256(open(os.path.join(p,f'{i}_t2.webp'),'rb').read()).hexdigest(),hashlib.sha256(open(os.path.join(p,f'{i}_t3.webp'),'rb').read()).hexdigest()) for i in ids if all(os.path.exists(os.path.join(p,f'{i}_t{k}.webp')) for k in (1,2,3))]; print('tripletReady=',len(fs),'allSame=',sum(1 for a,b,c in fs if a==b==c),'allDistinct=',sum(1 for a,b,c in fs if a!=b and b!=c and a!=c))"
```

#### 3. 覆盖范围白名单（严格遵守 SPEC D-01，不扩不缩）

**（A）三阶独立立绘差异化白名单：12 将（36 张立绘）**

均为 `heroes.json` 中存在、`GOLD`/`GOD` 高品质且当前三阶立绘为同图占位的核心武将（含 SPEC 指定样板「琼霄」与后续语音联动核心将）：

| 序号 | `templateId` | 武将名 | 性别与体型锚点（SPEC D-06） | 标志性本体特征（必须跨三阶保留的身份锚点） |
|---|---|---|---|---|
| 1 | `hero_gen_67` | 关羽 | 男性，魁梧武圣骨架，美髯长须 | 丹凤眼、卧蚕眉、长髯、青龙偃月刀 |
| 2 | `hero_gen_69` | 赵云 | 男性，矫健英挺青年武将体态 | 银枪（龙胆枪）、白/银蓝铠甲、束发英气 |
| 3 | `hero_gen_68` | 张飞 | 男性，粗犷壮硕猛将体格 | 燕颔虎须、丈八蛇矛、玄黑/深铁重甲 |
| 4 | `hero_gen_101` | 诸葛亮 | 男性，清瘦儒雅谋士体态 | 羽扇、纶巾、清雅长袍、智者神态 |
| 5 | `hero_gen_115` | 刘备 | 男性，沉稳仁君中年体态 | 双股剑/雌雄双股剑意象、仁厚冠冕与宽袖帝袍 |
| 6 | `hero_gen_102` | 曹操 | 男性，威严枭雄体态 | 倚天剑/佩剑、深紫玄金魏武袍铠、锐利眼神 |
| 7 | `hero_gen_86` | 吕布 | 男性，高大威猛战神体态 | 方天画戟、兽面吞头铠、束发金冠/翎羽元素 |
| 8 | `hero_gen_77` | 周瑜 | 男性，俊朗儒雅儒将体态 | 长剑/古琴音律元素、红白/朱锦东吴都督战袍 |
| 9 | `hero_gen_99` | 貂蝉 | 女性，高挑窈窕古风女性体态 | 闭月发髻、长袖飘带、精致古典舞衣（旗舰女将保留古风仙灵魅力） |
| 10 | `hero_gen_91` | 华佗 | 男性（长者医者体态） | 药囊/银针/青囊书、草木青白医者长袍、清癯长须 |
| 11 | `hero_gen_211` | 明月仙子 | 女性，清冷出尘仙灵体态 | 明月/月华意象配饰、月白冰蓝轻纱仙裙、飘逸长发 |
| 12 | `hero_gen_1208` | 琼霄 | 女性（SPEC P1 指定样板 `SPEC L656`） | 先读取 `data/tables/seed/hero-design-cards.json` 与现有立绘确认琼霄原版造型/武器/配色锚点，保持角色辨识度不变 |

> **执行前必做角色考据**：对 12 个武将逐一打开现有 `apps/client/public/anime-heroes/portraits/<id>_t1.webp`（可用图片查看工具或读取尺寸预览）并查 `data/tables/seed/hero-design-cards.json` 中该 `templateId` 的设计卡字段，提取「发色/发型、面部特征、主配色、专属武器、服装制式」写入每张提示词的「角色不变锚点段」，保证三阶看起来像「同一个角色在升阶换装变强」，而不是三个陌生人！

**（B）首批真交互 Live2D（`webgl-rig-v2`）白名单：仅 4 将**

严格遵循 SPEC D-01「仅 T0 重点档与旗舰女将做真交互 Live2D」：

1. `hero_gen_1208`（琼霄）—— SPEC L656 P1 阶段指定样板将；
2. `hero_gen_211`（明月仙子）—— 旗舰女将；
3. `hero_gen_99`（貂蝉）—— 旗舰女将；
4. `hero_gen_67`（关羽）—— T0 级人气武圣男将代表（验证男性重甲/长须/长兵器的 `webgl-rig-v2` 分层表现）。

其余 8 将（赵云、张飞、诸葛亮、刘备、曹操、吕布、周瑜、华佗）本批**只做三阶静态立绘差异化**，`variants` 中**不写 `live2d`**。前端在展示这 8 将时，`useHeroShowcase` 会按策略表自然落到 `portrait2d` 三阶立绘，无任何报错。

#### 4. Step 1：落地 `webgl-rig-v2` 前端运行时与单测

> 本步两份源码已用项目自身的 TypeScript 5.9 在 `strict: true` 下实测 `tsc --noEmit` **零错误通过**，并在 Node 22 实测了校验与曲线函数返回值。执行 agent 原样落盘，不要删减校验规则。

**4.1 新建 `apps/client/src/assets/hero-live2d-webgl-rig-v2-manifest.ts`（完整内容如下）**

```ts
export interface WebglRigV2Layer {
  id: string;
  role: string;
  src: string;
  z: number;
  opacity: number;
  /** 归一化画布 pivot（0..1，左上角为 0,0；旋转/缩放围绕此点进行） */
  pivot: [number, number];
  mesh: { cols: number; rows: number };
  /** 呼吸缩放振幅（比例，如 0.012 表示 ±1.2%） */
  breathAmp: number;
  /** 柔性摆幅（像素，仅对发丝/衣袖/飘带类图层生效） */
  swayAmp: number;
  /** 指针视差跟随幅度（像素） */
  followPointer: number;
}

export interface WebglRigV2Manifest {
  schemaVersion: 1;
  runtime: 'webgl-rig-v2';
  templateId: string;
  canvas: { width: number; height: number };
  motions: { idle: { breathPeriodSec: number; swayPeriodSec: number; blinkPeriodSec: number } };
  layers: WebglRigV2Layer[];
}

export type WebglRigV2ParseResult =
  | { ok: true; manifest: WebglRigV2Manifest }
  | { ok: false; reason: string };

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function isSafeRelativeAssetPath(p: unknown): p is string {
  if (typeof p !== 'string' || p.length === 0 || p.length > 200) return false;
  if (p.startsWith('/') || p.startsWith('\\') || p.includes('..') || /^[a-z][a-z0-9+.-]*:/i.test(p)) return false;
  return /\.(webp|png)$/i.test(p);
}

function numInRange(v: unknown, min: number, max: number): v is number {
  return typeof v === 'number' && Number.isFinite(v) && v >= min && v <= max;
}

/**
 * 严格解析并校验 webgl-rig-v2 的 rig.json。
 * SPEC D-01 / L40 红线：拒绝「整张图/五层同变换刚性晃动」，
 * 强制要求独立眼部层（role=eyes）、独立嘴部层（role=mouth）和身体层，总层数 >= 4。
 */
export function parseWebglRigV2Manifest(raw: unknown): WebglRigV2ParseResult {
  if (!isRecord(raw)) return { ok: false, reason: 'rig-root-not-object' };
  if (raw.schemaVersion !== 1) return { ok: false, reason: 'unsupported-rig-schema-version' };
  if (raw.runtime !== 'webgl-rig-v2') return { ok: false, reason: `rig-runtime-mismatch:${String(raw.runtime)}` };
  if (typeof raw.templateId !== 'string' || raw.templateId.length === 0) {
    return { ok: false, reason: 'missing-template-id' };
  }
  if (!isRecord(raw.canvas) || !Number.isInteger(raw.canvas.width) || !Number.isInteger(raw.canvas.height)
    || (raw.canvas.width as number) < 256 || (raw.canvas.height as number) < 256) {
    return { ok: false, reason: 'invalid-canvas-size' };
  }
  if (!Array.isArray(raw.layers)) return { ok: false, reason: 'layers-not-array' };

  const motionsRaw = isRecord(raw.motions) && isRecord(raw.motions.idle) ? raw.motions.idle : {};
  const breathPeriodSec = numInRange(motionsRaw.breathPeriodSec, 1, 20) ? motionsRaw.breathPeriodSec : 4.6;
  const swayPeriodSec = numInRange(motionsRaw.swayPeriodSec, 1, 30) ? motionsRaw.swayPeriodSec : 5.8;
  const blinkPeriodSec = numInRange(motionsRaw.blinkPeriodSec, 1.5, 15) ? motionsRaw.blinkPeriodSec : 3.7;

  const layers: WebglRigV2Layer[] = [];
  const seenIds = new Set<string>();
  const seenZ = new Set<number>();

  for (let i = 0; i < raw.layers.length; i += 1) {
    const item: unknown = raw.layers[i];
    if (!isRecord(item)) return { ok: false, reason: `layer-${i}-not-object` };
    if (typeof item.id !== 'string' || item.id.length === 0 || seenIds.has(item.id)) {
      return { ok: false, reason: `invalid-or-duplicate-layer-id:${String(item.id)}` };
    }
    if (typeof item.role !== 'string' || item.role.length === 0) {
      return { ok: false, reason: `invalid-layer-role:${item.id}` };
    }
    if (!isSafeRelativeAssetPath(item.src)) return { ok: false, reason: `unsafe-layer-src:${String(item.src)}` };
    if (typeof item.z !== 'number' || !Number.isInteger(item.z) || seenZ.has(item.z)) {
      return { ok: false, reason: `invalid-or-duplicate-layer-z:${item.id}` };
    }
    if (!Array.isArray(item.pivot) || item.pivot.length !== 2
      || !numInRange(item.pivot[0], 0, 1) || !numInRange(item.pivot[1], 0, 1)) {
      return { ok: false, reason: `invalid-pivot:${item.id}` };
    }
    seenIds.add(item.id);
    seenZ.add(item.z);

    const meshRaw = isRecord(item.mesh) ? item.mesh : {};
    const cols = Number.isInteger(meshRaw.cols) && numInRange(meshRaw.cols, 1, 32) ? meshRaw.cols : 8;
    const rows = Number.isInteger(meshRaw.rows) && numInRange(meshRaw.rows, 1, 48) ? meshRaw.rows : 12;

    layers.push({
      id: item.id,
      role: item.role,
      src: item.src,
      z: item.z,
      opacity: numInRange(item.opacity, 0, 1) ? item.opacity : 1,
      pivot: [item.pivot[0], item.pivot[1]],
      mesh: { cols, rows },
      breathAmp: numInRange(item.breathAmp, 0, 0.05) ? item.breathAmp : 0.012,
      swayAmp: numInRange(item.swayAmp, 0, 60) ? item.swayAmp : 2,
      followPointer: numInRange(item.followPointer, 0, 80) ? item.followPointer : 4,
    });
  }

  const roles = new Set(layers.map((l) => l.role));
  if (layers.length < 4) {
    return { ok: false, reason: `insufficient-independent-layers:${layers.length}<4` };
  }
  if (!roles.has('eyes') || !roles.has('mouth')) {
    return { ok: false, reason: 'missing-independent-eye-or-mouth-layer' };
  }
  if (!roles.has('body') && !roles.has('clothes') && !roles.has('faceBase')) {
    return { ok: false, reason: 'missing-body-layer' };
  }

  layers.sort((a, b) => a.z - b.z);
  return {
    ok: true,
    manifest: {
      schemaVersion: 1,
      runtime: 'webgl-rig-v2',
      templateId: raw.templateId,
      canvas: { width: raw.canvas.width as number, height: raw.canvas.height as number },
      motions: { idle: { breathPeriodSec, swayPeriodSec, blinkPeriodSec } },
      layers,
    },
  };
}

/** 眼部独立眨眼曲线：每个 blinkPeriodSec 末尾 0.18 秒快速闭眼再睁开，其余时间睁开（返回 0.08~1.0 的 scaleY）。 */
export function computeEyeBlinkScaleY(timeSec: number, blinkPeriodSec: number): number {
  if (blinkPeriodSec <= 0) return 1;
  const phase = ((timeSec % blinkPeriodSec) + blinkPeriodSec) % blinkPeriodSec;
  const startClose = blinkPeriodSec - 0.18;
  if (phase < startClose) return 1;
  const progress = (phase - startClose) / 0.18; // 0..1
  const closeness = progress < 0.5 ? progress / 0.5 : (1 - progress) / 0.5;
  return 1 - closeness * 0.92; // 最低 0.08（闭合），随后睁开回 1.0
}

/** 嘴部独立微张曲线：与呼吸相位关联但振幅独立于身体缩放（返回约 0.94~1.06 的 scaleY）。 */
export function computeMouthMotionScaleY(timeSec: number, breathPeriodSec: number): number {
  const safePeriod = breathPeriodSec > 0 ? breathPeriodSec : 4.6;
  return 1 + 0.06 * Math.sin((2 * Math.PI * timeSec) / safePeriod + 0.7);
}
```

**4.2 新建 `apps/client/src/assets/hero-live2d-webgl-rig-v2.ts`（完整内容如下）**

```ts
import type { HeroLive2DBinding } from '@js/shared';
import { registerHeroLive2DRuntime, type HeroLive2DMountResult } from './hero-live2d-runtime';
import {
  parseWebglRigV2Manifest,
  computeEyeBlinkScaleY,
  computeMouthMotionScaleY,
  type WebglRigV2Manifest,
  type WebglRigV2Layer,
} from './hero-live2d-webgl-rig-v2-manifest';

interface MountedLayer {
  config: WebglRigV2Layer;
  mesh: import('three').Mesh<import('three').PlaneGeometry, import('three').MeshBasicMaterial>;
  basePositions: Float32Array;
  pivotX: number;
  pivotY: number;
  phaseOffset: number;
}

/**
 * 挂载自研 WebGL2 分层网格动态立绘运行时 `webgl-rig-v2`（SPEC D-01，零商业 SDK 授权费）。
 * - 使用项目已有依赖 three（动态 import 按需分包，不增大首屏 bundle）；
 * - 各图层独立 pivot/呼吸/发丝裙摆柔性摆动/眼部独立眨眼/嘴部微动/指针视差；
 * - 缺独立眼嘴层或 WebGL 不可用时不留任何 DOM 节点，返回 { ok:false, reason } 由前端自动降级静态立绘。
 */
export async function mountWebglRigV2(
  host: HTMLElement,
  binding: HeroLive2DBinding,
): Promise<HeroLive2DMountResult> {
  if (binding.runtime !== 'webgl-rig-v2') {
    return { ok: false, reason: `runtime-mismatch:${binding.runtime}` };
  }

  let destroyed = false;
  let root: HTMLDivElement | null = null;
  const abort = new AbortController();
  let rafId: number | null = null;
  let resizeObserver: ResizeObserver | null = null;
  const cleanupFns: Array<() => void> = [];

  const disposeResources = (disposables: {
    geometries?: Array<{ dispose(): void }>;
    materials?: Array<{ dispose(): void; map?: { dispose(): void } | null }>;
    renderer?: { dispose(): void };
  } | null) => {
    if (!disposables) return;
    for (const g of disposables.geometries ?? []) {
      try { g.dispose(); } catch { /* ignore */ }
    }
    for (const m of disposables.materials ?? []) {
      try { m.map?.dispose(); } catch { /* ignore */ }
      try { m.dispose(); } catch { /* ignore */ }
    }
    try { disposables.renderer?.dispose(); } catch { /* ignore */ }
  };

  const disposeDomAndTimers = () => {
    if (destroyed) return;
    destroyed = true;
    abort.abort();
    if (rafId !== null) {
      cancelAnimationFrame(rafId);
      rafId = null;
    }
    if (resizeObserver) {
      try { resizeObserver.disconnect(); } catch { /* ignore */ }
      resizeObserver = null;
    }
    for (const off of cleanupFns.splice(0)) {
      try { off(); } catch { /* ignore */ }
    }
    if (root && root.parentNode) {
      root.parentNode.removeChild(root);
    }
    root = null;
  };

  let resources: Parameters<typeof disposeResources>[0] = null;

  try {
    // 1. 拉取并严格校验 rig.json（含 SPEC L40 独立眼/嘴层硬门）
    const res = await fetch(binding.entry, { signal: abort.signal });
    if (!res.ok) {
      disposeDomAndTimers();
      return { ok: false, reason: `rig-fetch-failed:${res.status}` };
    }
    const raw: unknown = await res.json();
    if (destroyed) {
      disposeDomAndTimers();
      return { ok: false, reason: 'destroyed' };
    }
    const parsed = parseWebglRigV2Manifest(raw);
    if (!parsed.ok) {
      disposeDomAndTimers();
      return { ok: false, reason: parsed.reason };
    }
    const manifest: WebglRigV2Manifest = parsed.manifest;

    // 2. 按需动态加载 three（Vite 自动拆包，主入口零 Three 体积）
    const THREE = await import('three');
    if (destroyed) {
      disposeDomAndTimers();
      return { ok: false, reason: 'destroyed' };
    }

    const cw = manifest.canvas.width;
    const ch = manifest.canvas.height;

    root = document.createElement('div');
    root.dataset.testid = `webgl-rig-v2-${manifest.templateId}`;
    root.style.cssText = 'position:relative;width:100%;height:100%;overflow:hidden;touch-action:none;';
    host.appendChild(root);

    let renderer: InstanceType<typeof THREE.WebGLRenderer>;
    try {
      renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true, powerPreference: 'low-power' });
    } catch (err) {
      disposeDomAndTimers();
      return { ok: false, reason: `webgl2-unavailable:${err instanceof Error ? err.message : 'context-error'}` };
    }

    renderer.setClearColor(0x000000, 0);
    const canvas = renderer.domElement as HTMLCanvasElement;
    canvas.style.cssText = 'display:block;width:100%;height:100%;';
    root.appendChild(canvas);

    const scene = new THREE.Scene();
    const camera = new THREE.OrthographicCamera(-cw / 2, cw / 2, ch / 2, -ch / 2, -2000, 2000);
    camera.position.z = 100;

    const geometries: Array<InstanceType<typeof THREE.PlaneGeometry>> = [];
    const materials: Array<InstanceType<typeof THREE.MeshBasicMaterial>> = [];
    resources = { geometries, materials, renderer };

    // 3. 预加载所有图层纹理（失败整批降级并清理）
    const textureLoader = new THREE.TextureLoader();
    const resolvedRigUrl = new URL(binding.entry, window.location.href).href;
    const loadedTextures: Array<InstanceType<typeof THREE.Texture>> = [];
    try {
      await Promise.all(manifest.layers.map(async (layer) => {
        const texUrl = new URL(layer.src, resolvedRigUrl).href;
        const tex = await textureLoader.loadAsync(texUrl);
        tex.colorSpace = THREE.SRGBColorSpace;
        loadedTextures.push(tex);
      }));
    } catch {
      for (const t of loadedTextures) t.dispose();
      disposeResources(resources);
      disposeDomAndTimers();
      return { ok: false, reason: 'layer-texture-load-failed' };
    }
    if (destroyed) {
      for (const t of loadedTextures) t.dispose();
      disposeResources(resources);
      disposeDomAndTimers();
      return { ok: false, reason: 'destroyed' };
    }

    const mounted: MountedLayer[] = [];
    manifest.layers.forEach((layer, index) => {
      const geo = new THREE.PlaneGeometry(cw, ch, layer.mesh.cols, layer.mesh.rows);
      // 将局部原点平移到 pivot 点：geometry 顶点坐标以 pivot 为原点
      const pivotX = (layer.pivot[0] - 0.5) * cw;
      const pivotY = (0.5 - layer.pivot[1]) * ch;
      geo.translate(-pivotX, -pivotY, 0);

      const mat = new THREE.MeshBasicMaterial({
        map: loadedTextures[index],
        transparent: true,
        opacity: layer.opacity,
        depthTest: false,
        depthWrite: false,
      });
      const mesh = new THREE.Mesh(geo, mat);
      mesh.position.set(pivotX, pivotY, index * 1.0 - manifest.layers.length);
      mesh.renderOrder = index;
      scene.add(mesh);

      const posAttr = geo.getAttribute('position');
      geometries.push(geo);
      materials.push(mat);
      mounted.push({
        config: layer,
        mesh,
        basePositions: new Float32Array(posAttr.array as ArrayLike<number>),
        pivotX,
        pivotY,
        phaseOffset: index * 0.83,
      });
    });

    // 4. 视口自适应（保持画布宽高比居中完整显示）
    const applyViewport = () => {
      const hw = host.clientWidth || cw;
      const hh = host.clientHeight || ch;
      const targetAspect = cw / ch;
      let viewW = hw;
      let viewH = hh;
      if (hw / hh > targetAspect) viewW = hh * targetAspect;
      else viewH = hw / targetAspect;
      renderer.setSize(Math.max(1, Math.round(viewW)), Math.max(1, Math.round(viewH)), false);
      camera.left = -cw / 2;
      camera.right = cw / 2;
      camera.top = ch / 2;
      camera.bottom = -ch / 2;
      camera.updateProjectionMatrix();
    };
    applyViewport();
    if (typeof ResizeObserver !== 'undefined') {
      resizeObserver = new ResizeObserver(applyViewport);
      resizeObserver.observe(host);
    }

    // 5. 指针视差平滑跟随
    let targetNx = 0;
    let targetNy = 0;
    let curNx = 0;
    let curNy = 0;
    const onPointerMove = (ev: PointerEvent) => {
      const rect = host.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;
      targetNx = Math.max(-1, Math.min(1, ((ev.clientX - rect.left) / rect.width) * 2 - 1));
      targetNy = Math.max(-1, Math.min(1, ((ev.clientY - rect.top) / rect.height) * 2 - 1));
    };
    const onPointerLeave = () => {
      targetNx = 0;
      targetNy = 0;
    };
    host.addEventListener('pointermove', onPointerMove);
    host.addEventListener('pointerleave', onPointerLeave);
    cleanupFns.push(() => {
      host.removeEventListener('pointermove', onPointerMove);
      host.removeEventListener('pointerleave', onPointerLeave);
    });

    // 6. 逐帧驱动：呼吸 / 柔性摆动 / 眼部眨眼 / 嘴部微动 / 指针视差（各层解耦独立计算）
    const { breathPeriodSec, swayPeriodSec, blinkPeriodSec } = manifest.motions.idle;
    const startMs = performance.now();
    const tick = (nowMs: number) => {
      if (destroyed) return;
      const t = (nowMs - startMs) / 1000;
      curNx += (targetNx - curNx) * 0.12;
      curNy += (targetNy - curNy) * 0.12;
      const breathSin = Math.sin((2 * Math.PI * t) / breathPeriodSec);
      const swaySin = Math.sin((2 * Math.PI * t) / swayPeriodSec);

      for (const item of mounted) {
        const { config, mesh } = item;
        const role = config.role;
        const parallaxX = curNx * config.followPointer * (cw / 1024);
        const parallaxY = -curNy * config.followPointer * (ch / 1536);
        mesh.position.x = item.pivotX + parallaxX;
        mesh.position.y = item.pivotY + parallaxY;

        if (role === 'eyes') {
          // 眼部层：独立眨眼 + 视线微移（眼球层独立平移更逼真）
          mesh.scale.y = computeEyeBlinkScaleY(t, blinkPeriodSec);
          mesh.position.x += curNx * 3.5 * (cw / 1024);
          mesh.position.y += -curNy * 2.0 * (ch / 1536);
        } else if (role === 'mouth') {
          mesh.scale.y = computeMouthMotionScaleY(t, breathPeriodSec);
        } else if (role === 'body' || role === 'clothes' || role === 'faceBase') {
          mesh.scale.y = 1 + config.breathAmp * breathSin;
          mesh.rotation.z = (swaySin * 0.4 * Math.PI) / 180;
        } else {
          // 发丝 / 衣袖 / 飘带：网格顶点柔性摆动（底部位移大、顶部 pivot 附近位移小）
          mesh.scale.y = 1 + config.breathAmp * breathSin;
          if (config.swayAmp > 0) {
            const posAttr = mesh.geometry.getAttribute('position');
            for (let vi = 0; vi < posAttr.count; vi += 1) {
              const bx = item.basePositions[vi * 3];
              const by = item.basePositions[vi * 3 + 1];
              // 局部 y 越小（越靠下方衣摆/发梢），摆动权重越大
              const downWeight = Math.max(0, Math.min(1, (ch * 0.45 - by) / (ch * 0.75)));
              const wave = Math.sin((2 * Math.PI * t) / swayPeriodSec + item.phaseOffset + (bx * 3) / cw);
              posAttr.setX(vi, bx + wave * config.swayAmp * downWeight * (cw / 1024));
            }
            posAttr.needsUpdate = true;
          }
        }
      }

      renderer.render(scene, camera);
      rafId = requestAnimationFrame(tick);
    };
    rafId = requestAnimationFrame(tick);

    return {
      ok: true,
      handle: {
        destroy: () => {
          disposeResources(resources);
          disposeDomAndTimers();
        },
      },
    };
  } catch (error) {
    disposeResources(resources);
    disposeDomAndTimers();
    return { ok: false, reason: error instanceof Error ? error.message : 'webgl-rig-v2-mount-failed' };
  }
}

/** 把 webgl-rig-v2 适配器注册进 hero-live2d-runtime 注册表；返回卸载函数供测试隔离。 */
export function installWebglRigV2Runtime(): () => void {
  return registerHeroLive2DRuntime('webgl-rig-v2', (host, binding) => mountWebglRigV2(host, binding));
}

// 模块被导入即完成注册（与 hero-live2d-layer-rig.ts 相同的入口副作用模式）。
installWebglRigV2Runtime();
```

**4.3 修改 `apps/client/src/main.tsx`（仅加 1 行副作用 import）**

打开 `apps/client/src/main.tsx`，当前第 5–6 行为：

```ts
// 副作用导入：向 hero-live2d-runtime 注册 layer-rig-v1 运行时（无新依赖，按需拉取 rig.json）。
import './assets/hero-live2d-layer-rig';
```

在这行下方紧接着加 2 行（1 行注释 + 1 行 import）：

```ts
// 副作用导入：向 hero-live2d-runtime 注册 webgl-rig-v2 自研 WebGL2 分层网格动态立绘运行时。
import './assets/hero-live2d-webgl-rig-v2';
```

其余内容完全不动。（注意：模块文件末尾已执行 `installWebglRigV2Runtime()`，`main.tsx` 这行副作用 import 就是触发它执行的钩子；若有人手动再调 `installWebglRigV2Runtime()` 也只会覆盖 `Map` 中同一个 key，幂等安全。）

**4.4 新建单测 `apps/client/src/__tests__/hero-live2d-webgl-rig-v2.test.ts`（完整代码）**

> 测试设计原则：jsdom 默认没有真实 WebGL2 GPU 上下文，所以**不**在单测里断言真实 GPU 渲染成功；单测验证：① 注册表已自动注册/可卸载/可重装；② `rig.json` 严格校验（拒绝整图单图冒充、拒绝缺独立眼部/嘴部层、拒绝 `..` 恶意路径、合法 rig 排序与默认值正确）；③ 眼部眨眼与嘴部曲线确实随时间独立变化（防刚性同变换）；④ `mountWebglRigV2` 在运行时参数不匹配时立即拒绝且不发请求；⑤ 在 WebGL 不可用环境下返回 `{ ok:false }` 并**清空所有临时 DOM 节点**（验证失败降级无残留）；⑥ 卸载函数 `unregister()` 生效。所有用到的精确返回值已用 Node 实跑验证。

```ts
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  hasHeroLive2DRuntime,
  mountHeroLive2D,
  unregisterHeroLive2DRuntime,
} from '../assets/hero-live2d-runtime';
import {
  parseWebglRigV2Manifest,
  computeEyeBlinkScaleY,
  computeMouthMotionScaleY,
} from '../assets/hero-live2d-webgl-rig-v2-manifest';
import { installWebglRigV2Runtime, mountWebglRigV2 } from '../assets/hero-live2d-webgl-rig-v2';

const makeValidRig = () => ({
  schemaVersion: 1,
  runtime: 'webgl-rig-v2',
  templateId: 'hero_gen_1208',
  canvas: { width: 1024, height: 1536 },
  layers: [
    { id: 'body', role: 'body', src: 'layers/body.webp', z: 10, pivot: [0.5, 0.86] },
    { id: 'mouth', role: 'mouth', src: 'layers/mouth.webp', z: 21, pivot: [0.5, 0.3] },
    { id: 'eyes', role: 'eyes', src: 'layers/eyes.webp', z: 23, pivot: [0.5, 0.248] },
    { id: 'frontHair', role: 'frontHair', src: 'layers/frontHair.webp', z: 30, pivot: [0.5, 0.16], swayAmp: 13 },
  ],
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  // 每个测试后保证 webgl-rig-v2 恢复已注册状态，避免影响同文件其他测试
  installWebglRigV2Runtime();
});

describe('webgl-rig-v2 runtime registration', () => {
  it('模块导入后自动在注册表中注册 webgl-rig-v2', () => {
    expect(hasHeroLive2DRuntime('webgl-rig-v2')).toBe(true);
  });

  it('installWebglRigV2Runtime 返回的卸载函数与 unregister 均可生效', () => {
    const uninstall = installWebglRigV2Runtime();
    expect(hasHeroLive2DRuntime('webgl-rig-v2')).toBe(true);
    uninstall();
    expect(hasHeroLive2DRuntime('webgl-rig-v2')).toBe(false);
    installWebglRigV2Runtime();
    unregisterHeroLive2DRuntime('webgl-rig-v2');
    expect(hasHeroLive2DRuntime('webgl-rig-v2')).toBe(false);
    installWebglRigV2Runtime();
    expect(hasHeroLive2DRuntime('webgl-rig-v2')).toBe(true);
  });

  it('未安装运行时时 mountHeroLive2D 返回 runtime-not-installed 而不抛异常', async () => {
    unregisterHeroLive2DRuntime('webgl-rig-v2');
    const host = document.createElement('div');
    const res = await mountHeroLive2D(host, { runtime: 'webgl-rig-v2', entry: '/anime-heroes/live2d/hero_gen_1208/rig.json' });
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.reason).toContain('runtime-not-installed');
  });
});

describe('parseWebglRigV2Manifest (SPEC L40 反刚性晃动硬门)', () => {
  it('合法 rig 解析通过、按 z 升序排列并补齐默认运动参数', () => {
    const raw = makeValidRig();
    raw.layers.reverse();
    const res = parseWebglRigV2Manifest(raw);
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.manifest.layers.map((l) => l.z)).toEqual([10, 21, 23, 30]);
      expect(res.manifest.motions.idle).toEqual({ breathPeriodSec: 4.6, swayPeriodSec: 5.8, blinkPeriodSec: 3.7 });
      expect(res.manifest.layers[0].mesh).toEqual({ cols: 8, rows: 12 });
    }
  });

  it('拒绝单张整图（图层数 < 4）刚性晃动冒充动态立绘', () => {
    const raw = makeValidRig();
    raw.layers = [raw.layers[0]];
    const res = parseWebglRigV2Manifest(raw);
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.reason).toBe('insufficient-independent-layers:1<4');
  });

  it('拒绝缺少独立嘴部层（即使总图层数 >= 4）', () => {
    const raw = makeValidRig();
    raw.layers = raw.layers.filter((l) => l.role !== 'mouth');
    raw.layers.push({ id: 'weapon', role: 'weapon', src: 'layers/weapon.webp', z: 40, pivot: [0.5, 0.5] });
    const res = parseWebglRigV2Manifest(raw);
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.reason).toBe('missing-independent-eye-or-mouth-layer');
  });

  it('拒绝缺少独立眼部层（即使总图层数 >= 4）', () => {
    const raw = makeValidRig();
    raw.layers = raw.layers.filter((l) => l.role !== 'eyes');
    raw.layers.push({ id: 'ornament', role: 'ornament', src: 'layers/ornament.webp', z: 50, pivot: [0.5, 0.5] });
    const res = parseWebglRigV2Manifest(raw);
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.reason).toBe('missing-independent-eye-or-mouth-layer');
  });

  it('拒绝越界路径 src、重复 z 值与非本运行时 rig', () => {
    const badPath = makeValidRig();
    (badPath.layers[0] as { src: string }).src = '../secret.png';
    expect(parseWebglRigV2Manifest(badPath).ok).toBe(false);

    const dupZ = makeValidRig();
    dupZ.layers[1].z = 10;
    expect(parseWebglRigV2Manifest(dupZ).ok).toBe(false);

    const wrongRuntime = { ...makeValidRig(), runtime: 'layer-rig-v1' };
    expect(parseWebglRigV2Manifest(wrongRuntime).ok).toBe(false);
  });
});

describe('眼部与嘴部独立运动曲线（非整体同变换）', () => {
  it('眼睛在大部分周期睁开=1.0，在眨眼峰值瞬间闭合到约 0.08', () => {
    expect(computeEyeBlinkScaleY(1.0, 3.7)).toBe(1);
    expect(computeEyeBlinkScaleY(3.61, 3.7)).toBeCloseTo(0.08, 5);
    expect(computeEyeBlinkScaleY(1.0, 3.7)).not.toBeCloseTo(computeEyeBlinkScaleY(3.61, 3.7), 2);
  });

  it('嘴部微张随时间连续独立变化', () => {
    const v0 = computeMouthMotionScaleY(0, 4.6);
    const v1 = computeMouthMotionScaleY(1.15, 4.6);
    expect(v0).toBeCloseTo(1.0387, 3);
    expect(v1).toBeGreaterThan(v0);
    expect(Math.abs(v1 - v0)).toBeGreaterThan(0.001);
  });
});

describe('mountWebglRigV2 挂载健壮性与降级清理', () => {
  it('binding.runtime 非 webgl-rig-v2 时直接返回 runtime-mismatch 且不请求网络', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    const host = document.createElement('div');
    const res = await mountWebglRigV2(host, { runtime: 'layer-rig-v1', entry: '/anime-heroes/live2d/hero_gen_1208/rig.json' });
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.reason).toBe('runtime-mismatch:layer-rig-v1');
    expect(fetchMock).not.toHaveBeenCalled();
    expect(host.childElementCount).toBe(0);
  });

  it('rig.json 不符合独立眼嘴层规范时返回 ok:false 且 host 无残留 DOM', async () => {
    const badRig = { ...makeValidRig(), layers: [makeValidRig().layers[0]] };
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify(badRig), { status: 200 })));
    const host = document.createElement('div');
    const res = await mountHeroLive2D(host, { runtime: 'webgl-rig-v2', entry: '/anime-heroes/live2d/hero_gen_1208/rig.json' });
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.reason).toContain('insufficient-independent-layers');
    expect(host.childElementCount).toBe(0);
  });

  it('rig.json HTTP 404 时返回 ok:false 且 host 无残留 DOM', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('not found', { status: 404 })));
    const host = document.createElement('div');
    const res = await mountHeroLive2D(host, { runtime: 'webgl-rig-v2', entry: '/anime-heroes/live2d/hero_gen_1208/rig.json' });
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.reason).toBe('rig-fetch-failed:404');
    expect(host.childElementCount).toBe(0);
  });

  it('合法 rig 在 jsdom 无 WebGL 环境下优雅返回 ok:false（不抛出未捕获异常）且不残留 DOM', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify(makeValidRig()), { status: 200 })));
    const host = document.createElement('div');
    document.body.appendChild(host);
    // jsdom 下 canvas.getContext('webgl2') 默认返回 null 或抛错，loader 必须内部捕获转成 ok:false 降级
    const res = await mountHeroLive2D(host, { runtime: 'webgl-rig-v2', entry: '/anime-heroes/live2d/hero_gen_1208/rig.json' });
    if (res.ok) {
      // 若未来测试环境配置了 headless-gl 支持真 WebGL，也应能正常销毁
      res.handle.destroy();
      res.handle.destroy(); // destroy 必须幂等
    } else {
      expect(res.reason.length).toBeGreaterThan(0);
      expect(host.childElementCount).toBe(0);
    }
    host.remove();
  });
});
```

**4.5 运行前端测试与类型检查（在 worktree 根目录执行）**

```powershell
# 若提示找不到 @js/shared 的 dist 类型入口，先构建 shared（本仓库 @js/shared types 指向 dist/index.d.ts）
pnpm --filter @js/shared build

# 运行新增单测与现有视觉相关测试（确认没有破坏 layer-rig-v1 / 立绘解析）
pnpm --filter @js/client exec vitest run src/__tests__/hero-live2d-webgl-rig-v2.test.ts src/__tests__/hero-visual-pipeline.test.ts --maxWorkers=10

# 客户端类型检查（三包 tsc 在收口阶段还会统一跑，本卡先确保 client 编译无错）
pnpm --filter @js/client typecheck
```

> 若旧文件 `src/__tests__/hero-visual-pipeline.test.ts` 中有 `beforeEach` 仅清理 `'cubism4'` 和 `'layer-rig-v1'` 的代码，本卡新增的测试文件自带 `afterEach` 恢复注册状态，且独立测试文件在 Vitest 默认隔离环境下互不影响；先跑上面命令看结果，若有个别旧断言检查「全局已注册运行时数量」之类的隐式假设，按 §0.5 契约变更规范评估并在报告中记录（不得为了让测试过而删掉运行时注册）。

---

#### 5. Step 2：12 将三阶立绘生产规范、分档设计表与像素硬门

**5.1 三阶换装换姿设计铁律（防止「同图改色冒充升阶」）**

- **每档独立设计稿**：先写每将的 T1 / T2 / T3「纯底无特效角色本体 `core`」设计方案（服饰制式、肩甲/衣摆结构、头冠配饰、武器形态、站姿/手势必须随档位递进变化），**再**生成图像，不是拿一张图后期加环；
- **身份锚点守恒**：跨三阶保持同一张脸的气质特征、发色、核心主色调方向与专属武器类型不变，但**服装结构与轮廓必须有明显升级**（这也是 §5.3 硬门要求轮廓蒙版 IoU 落在 `0.35~0.92` 的原因）；
- **画风统一（SPEC D-06）**：7.5 头身清透东方仙侠半厚涂、立绘感干净光影、高质量商业级游戏武将立绘、细节清晰；男性武将**必须是男性**（禁止画成女性/御姐），女性武将保留古风仙灵魅力；长者（华佗等）符合长者体态与须发特征；
- **出图底与尺寸**：纯底或干净透明底 `core` 本体图（立绘全身完整入画，头顶留约 4%~8% 边距，脚下不裁切武器/靴子，**严禁把人物横向拉变形**），最终统一导出为 **`1024×1536` RGBA WebP**（与仓库现有立绘尺寸完全一致，`quality=92`）；
- **命名与暂存目录**：先在 worktree 外或仓库的忽略暂存目录（如 `E:\google\workspace\js\art-phase7-d01\staging\<templateId>\`）产出三个固定文件名：`portrait_t1.webp`、`portrait_t2.webp`、`portrait_t3.webp`（**不要把未过硬门的图直接覆盖进 `apps/client/public/`**！）。

**5.2 12 将三阶分档差异化设计表（执行 agent 生成提示词时直接按下表扩写）**

| 武将（ID） | T1（初阶 · 起步造型） | T2（中阶 · 进阶换装） | T3（高阶 · 巅峰神将换装） |
|---|---|---|---|
| 关羽 `hero_gen_67` | 绿锦战袍外罩轻皮甲、腰束革带、持长柄大刀初试锋芒站姿、青巾束发 | 绿缎镶金战袍+兽首肩甲、披风加宽、双手横刀威压姿态、头盔显形 | 武圣神威重铠配赤金纹饰、宽大绿云纹披风猎猎、青龙偃月刀高举过头、赤面长髯更威严 |
| 赵云 `hero_gen_69` | 银白轻甲劲装、蓝边护腕、单手持银枪斜立身侧、英姿飒爽青年站姿 | 白银连环铠+龙纹胸甲、蓝白披风、银枪前指突进起手式、肩甲更厚重 | 龙胆神将白金战甲、飘逸银蓝披风、龙纹亮银枪高举腾龙之势、战意昂扬 |
| 张飞 `hero_gen_68` | 玄色劲装皮甲、粗布护肩、环眼怒睁持矛而立 | 玄铁重甲+兽面护肩、酒坛/战袍束腰细节、弓步挺矛咆哮姿态 | 雷霆猛将黑金重铠、倒竖钢须、丈八蛇矛斜指苍穹、霸气震场姿态 |
| 诸葛亮 `hero_gen_101` | 素色青灰道袍、简易纶巾、轻摇羽扇从容站姿 | 八卦纹鹤氅+玉带、云纹袖口更宽、羽扇半收微抬手指点江山姿态 | 卧龙仙尊紫金八卦鹤氅、宽袖飘举、羽扇与星盘灵光意象（本体服饰纹理为主）、超然睿智姿态 |
| 刘备 `hero_gen_115` | 素锦王侯常服、暖金腰带、温和抱拳/按剑站姿 | 赤金镶边帝王锦袍、双肩云龙纹护甲、手扶剑柄沉稳迈步 | 昭烈帝尊玄赤十二章纹冕袍、垂旒冕冠、双股剑意象庄严亮相、仁威并济 |
| 曹操 `hero_gen_102` | 深紫暗纹锦袍配铁护肩、按剑侧身审视姿态 | 玄紫鎏金魏武战袍+兽纹肩吞、披风垂地、拔剑半出鞘姿态 | 魏武霸业玄黑赤金帝铠王袍、高耸金冠、倚天剑横指天下、枭雄霸气全开 |
| 吕布 `hero_gen_86` | 赤红战袍配铁甲、束发髻、斜扛长戟桀骜站姿 | 兽面吞头连环铠+赤金护肩、红色大氅、跃马提戟前刺姿态 | 人中吕布魔神赤金重铠、长翎金冠高耸、方天画戟横舞劈斩巅峰姿态、霸气绝伦 |
| 周瑜 `hero_gen_77` | 朱红锦袍配白衬领、束玉冠、佩长剑从容站立 | 红白相间的东吴都督鱼鳞甲战袍、袖摆金线云纹、按剑回眸自信浅笑 | 美周郎烈焰朱雀纹帅袍+赤羽披风、金冠璀璨、长剑出鞘剑锋映光、儒将风华绝代 |
| 貂蝉 `hero_gen_99` | 淡粉素雅舞裙、双鬟发髻、轻舒广袖含羞侧身 | 绯粉与月白渐层广袖罗裙、金丝披帛环绕、长袖轻扬旋舞回眸 | 闭月倾城霓裳羽衣华服、流金凤凰步摇与繁复花钿、衣袂飘飞舞姿巅峰、倾国仙姿（古风女性体态，不媚俗） |
| 华佗 `hero_gen_91` | 灰青粗布医者长衫、背负药篓、手持银针、慈眉善目长者站姿 | 青白织纹医袍、腰悬多个锦囊葫芦、手持青囊书卷侧身讲授姿态 | 青囊仙医百草云纹鹤氅、白发道髻配灵木簪、银针与药葫芦随身、仙风道骨济世姿态 |
| 明月仙子 `hero_gen_211` | 月白素纱长裙、银丝发带、手托微光（光效后期分离、本体仅手势） | 冰蓝与月白层叠轻纱仙裙、广袖流云纹、月桂/银饰发冠、长袖迎风飘举 | 广寒月华神女云锦霓裳、冰晶月轮头饰与银河飘带、银蓝轻纱裙摆层叠繁复、清冷出尘九天玄女之姿 |
| 琼霄 `hero_gen_1208` | 根据 `hero-design-cards.json` 与现有立绘提取其基础主色与武器：初阶简练修行服饰、基础法器在手 | 进阶门人华服、衣摆绣纹增多、法器进阶形态、身法灵动 | 高阶仙君华服神装、头饰与衣袍层次最繁复、法器全解放姿态、仙气凛然（保持琼霄原版脸型/发色/核心配色辨识度） |

**通用提示词模板（执行 agent 用图像生成工具生产时套用）**：

- 正向提示词骨架：
  > 全身游戏武将立绘，单人，7.5 头身比例，清透东方仙侠半厚涂画风，细节精致，轮廓清晰，`[性别与体型锚点]`，`[该武将固定身份锚点：发色发型/面部特征/武器类型]`，`[该档位对应的服装制式、配色、肩甲披风、头冠配饰、姿态动作描述]`，站姿完整全身入画，头顶留白约 5%，脚下完整，干净纯色/透明背景，**无任何背景场景、无地面法阵、无环绕光效光环、无文字水印**。
- 负向约束（提示词中明确规避）：
  > 不要半身像、不要 Q 版、不要现代服装、不要赛博朋克、不要西式板甲骑士（保持东方仙侠）、不要男性性转为女性（男性角色必须是男性武人/文士）、不要背景山水楼阁、不要外圈发光法阵或大片光晕（特效后期独立层叠加，本体保持干净）、不要模糊糊脸、不要多余手指或多余肢体。

> **生成工具执行方式**：使用当前环境可用的图像生成/图生图工具（`image_gen` 或项目 ComfyUI 产线）。建议先生成该武将最满意的 **T2 或 T1 作为角色面部与气质参考图**，再以参考图方式生成另外两档（提示词中给出明确不同的服装结构与姿势指令，要求改变服装廓形与动作，而不只是改颜色），三阶都生成后先人工肉眼看一眼三张小图拼排：**若三张站在一起像是同一个人换了三套不同级别的衣服，才是合格方向；若一眼看去只是同一张图换了个色调/背景，直接打回重生成。**

**5.3 三阶立绘纯 CPU 硬门脚本 `scripts/art/check-d01-portrait-delta.py`**

将下面完整代码原样保存到 `scripts/art/check-d01-portrait-delta.py`（依赖本机 `E:\google\workspace\js\.venv\Scripts\python.exe` 中已实装验证的 `Pillow 13.0.0`，零额外安装）。
**本脚本逻辑已在本地用正反例实测验证**：
- 完全复制同图：`maskIoU=1.0` → **拒绝**；
- 只换背景色：`interiorColorMae` 极低（实测 1.276） → **拒绝**；
- 只加整体调色滤镜：`maskIoU` 接近 1（实测 0.9953） → **拒绝**；
- 偷换成完全不相干的另一人物立绘：`maskIoU < 0.35` → **拒绝**；
- 真实独立换装换姿的 T1→T2 与 T2→T3：稳定 **PASS**。

```python
#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""D-01 三阶立绘独立换装换姿硬门检查（纯 CPU、确定性、零显卡依赖）。

检查规则（对应 SPEC L69 / D-03，禁止复制同图、只换背景、只调色冒充升阶）：
1. 每个目标武将的 portrait_t1.webp / portrait_t2.webp / portrait_t3.webp 存在，尺寸严格 1024x1536；
2. 三阶文件 SHA-256 两两互不相同；
3. 相邻档位（T1->T2、T2->T3）人物主体蒙版 IoU 必须落在 [0.35, 0.92]：
   - 接近 1.0 说明只是复制同图、只换背景或只整体调色（外轮廓没变）；
   - 低于 0.35 说明人物轮廓完全不一致，疑似偷换其他角色立绘；
4. 两图主体蒙版交集区域内的 RGB 平均绝对差（interiorColorMae）必须 >= 6.0，证明服饰配色/纹样本体已重绘。

用法：
  E:\\google\\workspace\\js\\.venv\\Scripts\\python.exe scripts/art/check-d01-portrait-delta.py \
      --staging <暂存目录> --out <报告JSON路径>
退出码：全部通过为 0，任一不达标为 1。
"""
from __future__ import annotations

import argparse
import hashlib
import json
import sys
from pathlib import Path
from PIL import Image

TARGET_HEROES = [
    "hero_gen_67",   # 关羽
    "hero_gen_69",   # 赵云
    "hero_gen_68",   # 张飞
    "hero_gen_101",  # 诸葛亮
    "hero_gen_115",  # 刘备
    "hero_gen_102",  # 曹操
    "hero_gen_86",   # 吕布
    "hero_gen_77",   # 周瑜
    "hero_gen_99",   # 貂蝉
    "hero_gen_91",   # 华佗
    "hero_gen_211",  # 明月仙子
    "hero_gen_1208", # 琼霄
]

MIN_MASK_IOU = 0.35
MAX_MASK_IOU = 0.92
MIN_INTERIOR_COLOR_MAE = 6.0
EXPECTED_SIZE = (1024, 1536)


def sha256_file(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


def get_flat_pixels(img: Image.Image) -> list[tuple[int, int, int, int]]:
    if hasattr(img, "get_flattened_data"):
        return list(img.get_flattened_data())  # Pillow >= 12 新接口，避免弃用告警
    return list(img.getdata())


def extract_mask_and_pixels(img: Image.Image, size=(256, 384)):
    rgba = img.convert("RGBA").resize(size, Image.BILINEAR)
    px = get_flat_pixels(rgba)
    w, h = size
    non_opaque = sum(1 for p in px if p[3] < 245)
    mask: list[int] = []
    if non_opaque > len(px) * 0.05:
        for p in px:
            mask.append(1 if p[3] > 128 else 0)
    else:
        corners = [px[0], px[w - 1], px[(h - 1) * w], px[h * w - 1]]
        bg = tuple(sum(c[i] for c in corners) / 4.0 for i in range(3))
        for p in px:
            dist = abs(p[0] - bg[0]) + abs(p[1] - bg[1]) + abs(p[2] - bg[2])
            mask.append(1 if dist > 60 else 0)
    return px, mask, w, h


def compare_pair(pa_path: Path, pb_path: Path) -> dict:
    with Image.open(pa_path) as ia, Image.open(pb_path) as ib:
        if ia.size != EXPECTED_SIZE or ib.size != EXPECTED_SIZE:
            return {"pass": False, "reason": f"尺寸必须为 {EXPECTED_SIZE}，实际 {ia.size} / {ib.size}"}
        pa, ma, w, h = extract_mask_and_pixels(ia)
        pb, mb, _, _ = extract_mask_and_pixels(ib)

    inter = 0
    union = 0
    color_diff_sum = 0.0
    for i in range(w * h):
        a_on = ma[i] == 1
        b_on = mb[i] == 1
        if a_on or b_on:
            union += 1
        if a_on and b_on:
            inter += 1
            ca, cb = pa[i], pb[i]
            color_diff_sum += (abs(ca[0] - cb[0]) + abs(ca[1] - cb[1]) + abs(ca[2] - cb[2])) / 3.0

    if union == 0 or inter == 0:
        return {"pass": False, "reason": "人物主体蒙版为空或完全不重叠"}

    mask_iou = inter / float(union)
    interior_color_mae = color_diff_sum / float(inter)
    ok_iou = MIN_MASK_IOU <= mask_iou <= MAX_MASK_IOU
    ok_color = interior_color_mae >= MIN_INTERIOR_COLOR_MAE
    reason = ""
    if not ok_iou:
        reason = f"蒙版 IoU={mask_iou:.4f} 不在 [{MIN_MASK_IOU}, {MAX_MASK_IOU}] 内（偏高=同图/换背景/调色冒充，偏低=疑似串图）"
    elif not ok_color:
        reason = f"蒙版交集颜色差 MAE={interior_color_mae:.3f} 小于 {MIN_INTERIOR_COLOR_MAE}（人物本体重绘不足）"
    return {
        "pass": ok_iou and ok_color,
        "maskIoU": round(mask_iou, 4),
        "interiorColorMae": round(interior_color_mae, 3),
        "reason": reason,
    }


def main() -> int:
    parser = argparse.ArgumentParser(description="D-01 三阶立绘差异化纯 CPU 硬门")
    parser.add_argument("--staging", required=True, help="暂存根目录，子目录为 <heroId>/{portrait_t1,portrait_t2,portrait_t3}.webp")
    parser.add_argument("--out", required=True, help="检查结果 JSON 输出路径")
    args = parser.parse_args()

    staging = Path(args.staging)
    heroes_report: dict[str, dict] = {}
    all_ok = True

    for hid in TARGET_HEROES:
        hdir = staging / hid
        p1, p2, p3 = hdir / "portrait_t1.webp", hdir / "portrait_t2.webp", hdir / "portrait_t3.webp"
        entry: dict = {"files": {}, "pairs": {}, "pass": True}
        missing = [str(p) for p in (p1, p2, p3) if not p.is_file()]
        if missing:
            entry["pass"] = False
            entry["reason"] = f"缺少文件: {missing}"
            heroes_report[hid] = entry
            all_ok = False
            print(f"[FAIL] {hid}: 缺少立绘文件 {missing}")
            continue

        shas = [sha256_file(p) for p in (p1, p2, p3)]
        for idx, p in enumerate((p1, p2, p3), start=1):
            with Image.open(p) as im:
                entry["files"][f"t{idx}"] = {"sha256": shas[idx - 1], "bytes": p.stat().st_size, "size": list(im.size)}
        if len(set(shas)) != 3:
            entry["pass"] = False
            entry["reason"] = "三阶立绘存在相同 SHA-256"

        pair12 = compare_pair(p1, p2)
        pair23 = compare_pair(p2, p3)
        entry["pairs"] = {"t1_vs_t2": pair12, "t2_vs_t3": pair23}
        if not pair12["pass"] or not pair23["pass"]:
            entry["pass"] = False
            reasons = [r for r in (pair12.get("reason", ""), pair23.get("reason", "")) if r]
            entry.setdefault("reason", "；".join(reasons))

        heroes_report[hid] = entry
        if entry["pass"]:
            print(f"[PASS] {hid}: T1-T2 IoU={pair12['maskIoU']} MAE={pair12['interiorColorMae']} | T2-T3 IoU={pair23['maskIoU']} MAE={pair23['interiorColorMae']}")
        else:
            all_ok = False
            print(f"[FAIL] {hid}: {entry['reason']}")

    out_path = Path(args.out)
    out_path.parent.mkdir(parents=True, exist_ok=True)
    out_path.write_text(json.dumps({"allPass": all_ok, "heroes": heroes_report}, ensure_ascii=False, indent=2), encoding="utf-8")
    print(f"[D-01] 三阶立绘硬门结果 allPass={all_ok}，报告已写入 {out_path}")
    return 0 if all_ok else 1


if __name__ == "__main__":
    sys.exit(main())
```

**硬门执行命令**（假设暂存目录为 `E:\google\workspace\js\art-phase7-d01\staging`）：

```powershell
& 'E:\google\workspace\js\.venv\Scripts\python.exe' scripts/art/check-d01-portrait-delta.py --staging 'E:\google\workspace\js\art-phase7-d01\staging' --out 'E:\google\workspace\js\art-phase7-d01\gate-report.json'
```

- **退出码必须为 0**，终端 12 行全部 `[PASS]`、`allPass=True`，否则**禁止进入下一步打包导入**！
- 若某将因「服装变化幅度太大导致轮廓 IoU < 0.35」或「风格太接近导致 IoU > 0.92」被拦：先人工打开该将三阶图对比 —— 若确实只是差异不足，重做中间档服装廓形；若确为同一角色夸张蜕变（如 armor 大变）导致 IoU 在 `0.30~0.35`，**不得私自改宽阈值了事**，需在报告中附三图对比截图/路径并说明理由经复核后再调整，正常设计下 `0.35~0.92` 区间覆盖绝大多数合理换装。

---

#### 6. Step 3：4 将 Live2D 拆层补洞与一键运行包构建

**6.1 拆层规范（必须满足 `SPEC L40` 独立眼部与嘴部运动硬门）**

仅对 **4 个 Live2D 白名单武将**（`hero_gen_1208` 琼霄、`hero_gen_211` 明月仙子、`hero_gen_99` 貂蝉、`hero_gen_67` 关羽）制作 Live2D 分层素材：

1. 基底图：选用该将已通过硬门的 **T1 或 T2 纯净本体图 `core`**（推荐 T2 造型最均衡）；
2. 拆层方式：
   - 优先按 SPEC D-01 指定的 `ComfyUI SeeThrough` 自动拆层补洞产线（若本机该工作流已部署可用）；
   - 若当前环境未部署 SeeThrough，允许用图像编辑/分层抠图工具人工辅助拆层，**但必须人工补齐被遮挡区域像素（inpaint 补洞）**，防止层移动时露出空洞；
3. **图层画布尺寸铁律（极重要）**：拆出的**每一个图层都必须是完整原画布 `1024 × 1536` 的 RGBA 透明底 WebP/PNG**（部件已摆在它在整幅立绘中的正确位置，部件之外区域 alpha 必须为 0），**严禁把每层各自裁成大小不一的小矩形直接叠在一起**（小矩形叠放会因丢失原始坐标而错位）！如果拆层工具导出的是带 offset 的小切片，先在 `1024×1536` 透明画布上按原 offset 贴回原位再导出整画布 WebP。
4. 图层文件命名与建议清单（放在 `<staging>/<templateId>/layers/` 下）：

| 建议文件名（不含扩展名） | 自动推断的 `role` | 作用与 z 序（脚本自动分配） | 制作要求 |
|---|---|---|---|
| `back_hair` | `backHair` | 后发/背后长发，z≈0 最底层 | 含被身体挡住部分补洞 |
| `body`（或 `torso`） | `body` | 躯干身体基础，z≈10 | 含肩胸与腰胯主体，**必填**（缺 `body/clothes/faceBase` 会被拒） |
| `clothes`（或 `robe/skirt`） | `clothes` | 主衣袍/裙摆，z≈11 | 宽袖或裙摆摆动层 |
| `sleeve_l` / `sleeve_r` | `sleeveL` / `sleeveR` | 左右衣袖，z≈12/13 | 建议与躯干分开便于独立摆动 |
| `face_base` | `faceBase` | 面部皮肤底（**把眼睛、嘴部所在位置的皮肤补全！**） | 防眨眼/张嘴时露出下方衣服或空白！**关键补洞点** |
| `mouth` | `mouth` | 嘴部独立层，z≈21 | **必须独立！** 只含嘴唇/口部像素，透明度外部全 0 |
| `brows` | `brows` | 眉毛独立层，z≈22（可选但推荐） | 随眼睛微动 |
| `eyes` | `eyes` | 眼部独立层（瞳孔/眼球/眼白），z≈23 | **必须独立！** `face_base` 上对应位置要补肤色；本层做成「睁眼」形态，运行时通过眼部 `scaleY` 快速闭合模拟眨眼（因此 `face_base` 皮肤补全即可无缝闭眼，不会露空洞） |
| `front_hair` | `frontHair` | 前发刘海/鬓发，z≈30 | 顶部发根为摆动支点 |
| `weapon` | `weapon` | 手持武器（关羽青龙偃月刀等），z≈50 | 与手部交界自然 |
| `ornament` | `ornament` | 头饰/发冠/装饰飘带，z≈40 | 轻微跟随摆动 |

- 若某张分层文件名不能按上表关键词推断（例如拆层工具默认导出 `layer_00.png`），在该武将目录下加一个 `layer_roles.json`，把「文件名（不含扩展名）→ 标准 role」显式写出来即可，打包脚本优先读取它。例如：
  ```json
  {
    "layer_00": "backHair",
    "layer_01": "body",
    "layer_02": "faceBase",
    "layer_03": "mouth",
    "layer_04": "eyes",
    "layer_05": "frontHair"
  }
  ```
- **最少图层底线**：即使精简到最基础，也必须至少有 **4 个语义图层且包含 `body`（或 `clothes/faceBase`）+ `eyes` + `mouth`**，否则打包后的 `rig.json` 会被前端 `parseWebglRigV2Manifest` 以 `missing-independent-eye-or-mouth-layer` 拒绝、无法挂载！

**6.2 打包脚本 `scripts/art/build-d01-runtime-bundles.py`**

将下面完整代码原样保存到 `scripts/art/build-d01-runtime-bundles.py`。
**本脚本已实跑验证**：自动按各层非透明像素质心计算 pivot（实测眼睛层 pivot 精确落在眼部中心 `[0.5008, 0.2479]`、嘴部落在 `[0.502, 0.3008]`、躯干落在胸腹支点 `[0.5, 0.86]`、发丝支点在发根上部），生成的 `rig.json` 全部通过 TS `parseWebglRigV2Manifest` 校验，12 个 bundle 全部通过官方 `hero-visual-import.mjs --dry-run`（`approvedBundles=12 skipped=0`）。

```python
#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""D-01 runtime-bundle 一键打包脚本（生成符合 hero-visual-import.mjs 严格契约的运行包）。

输入暂存目录结构（<staging>/<templateId>/）：
  - portrait_t1.webp / portrait_t2.webp / portrait_t3.webp （12 将必填，1024x1536 RGBA WebP，须先通过 check-d01-portrait-delta.py）
  - layers/<layerName>.webp （仅 4 个 Live2D 白名单武将需要，必须是 1024x1536 原画布透明底图层，不在本层区域像素 alpha=0）
    建议文件名含角色语义（脚本按 role 推断运动参数与 pivot）：
      back_hair.webp / body.webp / clothes.webp / face_base.webp / mouth.webp / brows.webp / eyes.webp / front_hair.webp / sleeve_l.webp / sleeve_r.webp / weapon.webp
  - layer_roles.json （可选，若文件名不能直观推断 role，用 {"eyes":"eyes","mouth":"mouth",...} 显式指定文件名(不含扩展名)->role 映射）

输出：每个武将在 <out-dir>/<templateId>/ 下生成：
  - <templateId>_t1.webp / _t2.webp / _t3.webp
  - live2d/rig.json 与 live2d/layers/<name>.webp（仅 Live2D 白名单）
  - runtime-bundle.json（schemaVersion=1，status='approved'，自动计算真实 sha256 与 bytes）

用法：
  python scripts/art/build-d01-runtime-bundles.py --staging <暂存目录> --out-dir <bundles输出目录> [--revision phase7-d01-v1]
"""
from __future__ import annotations

import argparse
import hashlib
import json
import shutil
import sys
from datetime import datetime, timezone, timedelta
from pathlib import Path
from PIL import Image

LIVE2D_WHITELIST = ["hero_gen_1208", "hero_gen_211", "hero_gen_99", "hero_gen_67"]
ALL_TARGETS = [
    "hero_gen_67", "hero_gen_69", "hero_gen_68", "hero_gen_101", "hero_gen_115", "hero_gen_102",
    "hero_gen_86", "hero_gen_77", "hero_gen_99", "hero_gen_91", "hero_gen_211", "hero_gen_1208",
]
EXPECTED_SIZE = (1024, 1536)

# role -> (默认 z, breathAmp, swayAmp, followPointer, meshCols, meshRows, 运动参数风格)
ROLE_PROFILE = {
    "backHair":    (0,  0.004, 14.0, 3.0, 12, 16, "hair"),
    "weaponBack":  (1,  0.003, 5.0,  2.0, 8,  12, "hair"),
    "backCloth":   (2,  0.004, 12.0, 3.0, 12, 16, "hair"),
    "body":        (10, 0.012, 2.0,  3.0, 8,  12, "body"),
    "clothes":     (11, 0.012, 8.0,  3.5, 12, 16, "hair"),
    "sleeveL":     (12, 0.008, 11.0, 5.0, 10, 14, "hair"),
    "sleeveR":     (13, 0.008, 11.0, 5.0, 10, 14, "hair"),
    "faceBase":    (20, 0.003, 0.0,  4.0, 4,  6,  "body"),
    "mouth":       (21, 0.0,   0.0,  4.5, 4,  4,  "mouth"),
    "brows":       (22, 0.0,   0.0,  5.5, 4,  4,  "brow"),
    "eyes":        (23, 0.0,   0.0,  6.0, 4,  4,  "eyes"),
    "faceAcc":     (24, 0.002, 0.0,  5.0, 4,  4,  "brow"),
    "frontHair":   (30, 0.004, 13.0, 7.0, 12, 16, "hair"),
    "ornament":    (40, 0.004, 6.0,  8.0, 8,  10, "hair"),
    "weapon":      (50, 0.004, 4.0,  6.0, 8,  12, "body"),
}


def sha256_file(p: Path) -> str:
    return hashlib.sha256(p.read_bytes()).hexdigest()


def infer_role(stem: str, explicit: dict[str, str]) -> str:
    if stem in explicit:
        return explicit[stem]
    s = stem.lower()
    if "eye" in s:
        return "eyes"
    if "mouth" in s or "lip" in s:
        return "mouth"
    if "brow" in s:
        return "brows"
    if "face" in s or "skin" in s:
        return "faceBase"
    if "back" in s and "hair" in s:
        return "backHair"
    if "hair" in s:
        return "frontHair"
    if "sleeve" in s and ("l" in s.split("_") or s.endswith("left")):
        return "sleeveL"
    if "sleeve" in s:
        return "sleeveR"
    if "cloth" in s or "dress" in s or "robe" in s or "skirt" in s:
        return "clothes"
    if "weapon" in s or "sword" in s or "spear" in s or "blade" in s:
        return "weapon"
    if "body" in s or "torso" in s:
        return "body"
    if "ornament" in s or "crown" in s or "hat" in s:
        return "ornament"
    return "clothes"


def centroid_and_pivot(rgba: Image.Image, mode: str) -> tuple[list[float], str]:
    w, h = rgba.size
    small = rgba.resize((256, 384), Image.BILINEAR)
    if hasattr(small, "get_flattened_data"):
        px = list(small.get_flattened_data())
    else:
        px = list(small.getdata())
    sx = 0.0
    sy = 0.0
    cnt = 0
    for y in range(384):
        for x in range(256):
            if px[y * 256 + x][3] > 128:
                sx += x
                sy += y
                cnt += 1
    if cnt == 0:
        raise ValueError("图层透明像素为空，无法计算 pivot")
    cx = round((sx / cnt + 0.5) / 256.0, 4)
    cy = round((sy / cnt + 0.5) / 384.0, 4)
    if mode in ("eyes", "mouth", "brow"):
        # 眨眼/张嘴围绕五官自身中心缩放，避免偏移穿帮
        return [min(0.99, max(0.01, cx)), min(0.99, max(0.01, cy))], "self-center"
    if mode == "body":
        # 呼吸支点放在胸腹下方（0.86），身体以上自然起伏、下摆稳定
        return [min(0.99, max(0.01, cx)), 0.86], "lower-torso"
    # 发丝/衣袖柔性摆动支点取图层上部（发根/肩口），使下摆摆幅最大
    top_y = max(0.04, cy - 0.1)
    return [min(0.99, max(0.01, cx)), round(top_y, 4)], "upper-hinge"


def main() -> int:
    parser = argparse.ArgumentParser(description="打包 D-01 运行包（三阶立绘 + webgl-rig-v2 Live2D）")
    parser.add_argument("--staging", required=True)
    parser.add_argument("--out-dir", required=True)
    parser.add_argument("--revision", default="phase7-d01-v1")
    args = parser.parse_args()

    staging = Path(args.staging)
    out_root = Path(args.out_dir)
    if out_root.exists():
        shutil.rmtree(out_root)
    out_root.mkdir(parents=True, exist_ok=True)

    cst = timezone(timedelta(hours=8))
    decided_at = datetime.now(cst).replace(microsecond=0).isoformat()
    generated_at = datetime.now(timezone.utc).isoformat()

    count = 0
    for hid in ALL_TARGETS:
        sdir = staging / hid
        bdir = out_root / hid
        bdir.mkdir(parents=True, exist_ok=True)

        files_entries = []
        for tier in (1, 2, 3):
            src = sdir / f"portrait_t{tier}.webp"
            if not src.is_file():
                print(f"[ERROR] 缺少 {src}", file=sys.stderr)
                return 1
            dest_name = f"{hid}_t{tier}.webp"
            dest = bdir / dest_name
            with Image.open(src) as im:
                rgba = im.convert("RGBA")
                if rgba.size != EXPECTED_SIZE:
                    print(f"[ERROR] {src} 尺寸为 {rgba.size}，必须 {EXPECTED_SIZE}", file=sys.stderr)
                    return 1
                rgba.save(dest, format="WEBP", quality=92, method=6)
            files_entries.append({
                "role": f"portrait2dTier{tier}",
                "path": dest_name,
                "sha256": sha256_file(dest),
                "bytes": dest.stat().st_size,
            })

        variants: dict = {}
        approvals: dict = {
            "portrait2d": {
                "revision": args.revision,
                "reviewer": "phase7-d01-art-pipeline",
                "decidedAt": decided_at,
            }
        }

        if hid in LIVE2D_WHITELIST:
            ldir = sdir / "layers"
            if not ldir.is_dir():
                print(f"[ERROR] Live2D 白名单武将 {hid} 缺少 layers/ 目录", file=sys.stderr)
                return 1
            explicit: dict[str, str] = {}
            roles_cfg = sdir / "layer_roles.json"
            if roles_cfg.is_file():
                explicit = json.loads(roles_cfg.read_text(encoding="utf-8"))

            layer_files = sorted(list(ldir.glob("*.webp")) + list(ldir.glob("*.png")))
            if not layer_files:
                print(f"[ERROR] {hid}/layers 下没有 webp/png 图层", file=sys.stderr)
                return 1

            live_layers_dir = bdir / "live2d" / "layers"
            live_layers_dir.mkdir(parents=True, exist_ok=True)

            rig_layers = []
            used_z = set()
            for idx, lf in enumerate(layer_files):
                stem = lf.stem
                role = infer_role(stem, explicit)
                if role not in ROLE_PROFILE:
                    role = "clothes"
                base_z, breath_amp, sway_amp, follow_ptr, cols, rows, mode = ROLE_PROFILE[role]
                z = base_z
                while z in used_z:
                    z += 1
                used_z.add(z)

                out_rel = f"live2d/layers/{stem}.webp"
                dest_lp = bdir / out_rel
                with Image.open(lf) as im:
                    rgba = im.convert("RGBA")
                    if rgba.size != EXPECTED_SIZE:
                        print(f"[ERROR] 图层 {lf} 尺寸为 {rgba.size}，必须为原画布尺寸 {EXPECTED_SIZE}（透明区域 alpha=0）", file=sys.stderr)
                        return 1
                    rgba.save(dest_lp, format="WEBP", quality=95, method=6, lossless=False)
                    pivot, _pstyle = centroid_and_pivot(rgba, mode)

                files_entries.append({
                    "role": "live2d",
                    "path": out_rel,
                    "sha256": sha256_file(dest_lp),
                    "bytes": dest_lp.stat().st_size,
                })
                rig_layers.append({
                    "id": stem,
                    "role": role,
                    "src": f"layers/{stem}.webp",
                    "z": z,
                    "opacity": 1.0,
                    "pivot": pivot,
                    "mesh": {"cols": cols, "rows": rows},
                    "breathAmp": breath_amp,
                    "swayAmp": sway_amp,
                    "followPointer": follow_ptr,
                })

            rig_layers.sort(key=lambda l: l["z"])
            rig_obj = {
                "schemaVersion": 1,
                "runtime": "webgl-rig-v2",
                "templateId": hid,
                "canvas": {"width": EXPECTED_SIZE[0], "height": EXPECTED_SIZE[1]},
                "motions": {
                    "idle": {"breathPeriodSec": 4.6, "swayPeriodSec": 5.8, "blinkPeriodSec": 3.7}
                },
                "layers": rig_layers,
            }
            rig_path = bdir / "live2d" / "rig.json"
            rig_path.write_text(json.dumps(rig_obj, ensure_ascii=False, indent=2), encoding="utf-8")
            files_entries.append({
                "role": "live2d",
                "path": "live2d/rig.json",
                "sha256": sha256_file(rig_path),
                "bytes": rig_path.stat().st_size,
            })
            variants["live2d"] = {"runtime": "webgl-rig-v2", "entry": "live2d/rig.json"}
            approvals["live2d"] = {
                "revision": args.revision,
                "reviewer": "phase7-d01-art-pipeline",
                "decidedAt": decided_at,
            }

        manifest = {
            "schemaVersion": 1,
            "templateId": hid,
            "revision": args.revision,
            "status": "approved",
            "generatedAt": generated_at,
            "variants": variants,
            "files": files_entries,
            "approvals": approvals,
        }
        (bdir / "runtime-bundle.json").write_text(json.dumps(manifest, ensure_ascii=False, indent=2), encoding="utf-8")
        count += 1
        print(f"[BUNDLE] {hid} 打包完成（{'含 webgl-rig-v2 Live2D' if variants else '仅三阶立绘'}，files={len(files_entries)}）")

    print(f"[D-01] 共生成 {count} 个运行包到 {out_root}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
```

**执行打包与预检、正式导入命令**（在 worktree 根目录执行，假设暂存目录与运行包输出目录在仓库外或 `art-phase7-d01` 目录下，避免把中间打包产物提交进 git）：

```powershell
# 1) 再次确认三阶立绘硬门 100% 通过（退出码必须 0）
& 'E:\google\workspace\js\.venv\Scripts\python.exe' scripts/art/check-d01-portrait-delta.py --staging 'E:\google\workspace\js\art-phase7-d01\staging' --out 'E:\google\workspace\js\art-phase7-d01\gate-report.json'
if ($LASTEXITCODE -ne 0) { throw '三阶立绘硬门未通过，禁止打包！' }

# 2) 一键打包生成 12 个 runtime-bundle 目录
& 'E:\google\workspace\js\.venv\Scripts\python.exe' scripts/art/build-d01-runtime-bundles.py --staging 'E:\google\workspace\js\art-phase7-d01\staging' --out-dir 'E:\google\workspace\js\art-phase7-d01\bundles' --revision 'phase7-d01-v1'
if ($LASTEXITCODE -ne 0) { throw '运行包打包失败！' }

# 3) 用官方导入器做 dry-run 预检（不写任何业务文件；期望 approvedBundles=12 skipped=0）
node tools/art-ingest/hero-visual-import.mjs --bundles 'E:\google\workspace\js\art-phase7-d01\bundles' --public 'apps/client/public' --out 'apps/client/src/assets/hero-visual-index.generated.json' --dry-run
```

#### 7. Step 4：备份原立绘与正式导入

**7.1 正式导入前强制备份（进仓库外目录，保证 5 秒可回滚）**

```powershell
$backupDir = 'E:\google\workspace\js\art-phase7-d01\backup-before-import'
New-Item -ItemType Directory -Force -Path "$backupDir\portraits" | Out-Null
$targets = @('hero_gen_67','hero_gen_69','hero_gen_68','hero_gen_101','hero_gen_115','hero_gen_102','hero_gen_86','hero_gen_77','hero_gen_99','hero_gen_91','hero_gen_211','hero_gen_1208')
foreach ($id in $targets) {
  foreach ($t in 1,2,3) {
    $rel = "anime-heroes/portraits/${id}_t${t}.webp"
    $src = Join-Path 'apps/client/public' $rel
    if (Test-Path $src) { Copy-Item $src "$backupDir\portraits\${id}_t${t}.webp" -Force }
  }
}
Copy-Item 'apps/client/src/assets/hero-visual-index.generated.json' "$backupDir\hero-visual-index.generated.json" -Force
# 记录 4 个 Live2D 武将导入前是否已有 live2d 目录（如有也整体备份）
foreach ($id in @('hero_gen_1208','hero_gen_211','hero_gen_99','hero_gen_67')) {
  $lDir = "apps/client/public/anime-heroes/live2d/$id"
  if (Test-Path $lDir) {
    New-Item -ItemType Directory -Force -Path "$backupDir\live2d" | Out-Null
    Copy-Item $lDir "$backupDir\live2d\$id" -Recurse -Force
  }
}
```

> 注：4 个 Live2D 白名单武将中，`hero_gen_1208` 原仓库可能已存在 `layer-rig-v1` 的 `live2d/rig.json`（我们前面实测过它有一个 `layer-rig-v1` 的 rig）。导入 `webgl-rig-v2` 的 bundle 会把 `live2d/rig.json` 覆盖为新的 `webgl-rig-v2` 版本，而旧版的 `live2d/layers/*.webp` 若与新图层同名也会被覆盖、不同名则残留为未引用文件（不影响运行，因为 `webgl-rig-v2` 只加载自己 `rig.json` 里声明的图层）。**7.1 的备份会把旧 `live2d/<id>` 整个目录备份下来**，所以完全可逆。另外 `hero_gen_1208` 若之前由其他 `runtime-bundle.json` 导入过，导入器对同一 `templateId` 采用新版本 `revision` 的 manifest 更新 `hero-visual-index.generated.json` 中的条目 —— 确认正式导入后检查索引中这 12 个武将的 `portrait2d.tier1/tier2/tier3` 与 4 个武将的 `live2d.runtime === 'webgl-rig-v2'` 均指向正确 URL（见 §7.2 校验脚本）。

**7.2 正式导入与索引核验**

> 导入器 CLI 合法参数严格限定为 `--public`、`--bundles`、`--out`、`--now`、`--dry-run`（`hero-visual-import.mjs:562-574`），**不要传 `--revision` 等未知参数**（版本号已在打包脚本生成 `runtime-bundle.json` 时写入 `revision` 字段）。正式导入命令：

```powershell
# 正式导入（不加 --dry-run，写入 public 与 generated.json）
node tools/art-ingest/hero-visual-import.mjs --bundles 'E:\google\workspace\js\art-phase7-d01\bundles' --public 'apps/client/public' --out 'apps/client/src/assets/hero-visual-index.generated.json'
```

导入完成后，执行下面这条只读 PowerShell 校验索引结果与磁盘文件哈希一致性：

```powershell
node -e "const fs=require('fs');const idx=JSON.parse(fs.readFileSync('apps/client/src/assets/hero-visual-index.generated.json','utf8'));const arr=Array.isArray(idx)?idx:(idx.heroes||idx.items||[]);const list=Array.isArray(arr)?arr:Object.values(arr);const want=['hero_gen_67','hero_gen_69','hero_gen_68','hero_gen_101','hero_gen_115','hero_gen_102','hero_gen_86','hero_gen_77','hero_gen_99','hero_gen_91','hero_gen_211','hero_gen_1208'];const live=new Set(['hero_gen_1208','hero_gen_211','hero_gen_99','hero_gen_67']);for(const id of want){const e=list.find(x=>x.templateId===id);if(!e){console.error('missing index entry',id);process.exit(1);}const p2=e.portrait2d||e.variants?.portrait2d||{};console.log(id,'portrait keys:',Object.keys(p2).join(','),'live2d runtime:',e.live2d?.runtime||e.variants?.live2d?.runtime||null);if(live.has(id)){const l=e.live2d||e.variants?.live2d;if(!l||l.runtime!=='webgl-rig-v2'){console.error('live2d not webgl-rig-v2 for',id,JSON.stringify(l));process.exit(1);}}}"
```

（说明：索引 JSON 的具体嵌套形状以 `hero-visual-import.mjs` 写出的结构为准，上面脚本兼容顶层数组或 `{heroes:[]}` 结构并打印每个武将的 `portrait` 与 `live2d` 字段供肉眼核对；最终断言看输出的 12 行中 4 个 Live2D 武将 `live2d runtime` 均为 `webgl-rig-v2`、其余 8 个为原状或 `null`。）

**7.3 导入器测试与客户端视觉测试回归**

```powershell
# 官方导入器自测（确认导入器规则未被破坏，本卡不改导入器，预期全绿）
pnpm art:test

# 客户端视觉相关测试 + 本卡新增测试
pnpm --filter @js/client exec vitest run src/__tests__/hero-live2d-webgl-rig-v2.test.ts src/__tests__/hero-visual-pipeline.test.ts --maxWorkers=10
pnpm --filter @js/client typecheck
```

---

#### 8. 回滚方案（发生显示异常时 1 分钟内恢复）

如果导入后出现立绘变形、索引异常或动态立绘渲染异常：

1. **立即回滚静态立绘与索引**：
   ```powershell
   $backupDir = 'E:\google\workspace\js\art-phase7-d01\backup-before-import'
   $targets = @('hero_gen_67','hero_gen_69','hero_gen_68','hero_gen_101','hero_gen_115','hero_gen_102','hero_gen_86','hero_gen_77','hero_gen_99','hero_gen_91','hero_gen_211','hero_gen_1208')
   foreach ($id in $targets) {
     foreach ($t in 1,2,3) {
       Copy-Item "$backupDir\portraits\${id}_t${t}.webp" "apps/client/public/anime-heroes/portraits/${id}_t${t}.webp" -Force
     }
   }
   Copy-Item "$backupDir\hero-visual-index.generated.json" 'apps/client/src/assets/hero-visual-index.generated.json' -Force
   ```
2. **恢复原有 `live2d` 目录**：若 `backup-before-import\live2d\` 下备份了某武将原目录，先删除当前 `apps/client/public/anime-heroes/live2d/<id>` 再把备份的 `<id>` 文件夹复制回去（恢复原 `layer-rig-v1` 或无 live2d 的状态）；
3. 若仅想临时停用前端 `webgl-rig-v2` 运行时而不回滚立绘：把 `apps/client/src/main.tsx` 中 `import './assets/hero-live2d-webgl-rig-v2';` 一行注释掉，`mountHeroLive2D` 就会返回 `runtime-not-installed` 并自动降级到静态立绘，玩家完全不受影响（这正是运行时注册表设计的安全兜底机制）。

---

#### 9. MuMu 真机验收步骤与通过判据（DoD）

前置：按仓库标准流程在 worktree 构建并用 `start-dev-mumu.ps1`（或手动指定 adb `127.0.0.1:16448`、包名 `com.jiangshen.game`）启动 MuMu 测试服与客户端（**严禁碰 `com.gmarksoft.JiangShen`**）。登录测试账号，进入武将/点将舞台面板（`HeroStagePanel`）。

| # | 验收步骤 | 通过判据（必须全部满足） | 证据留存 |
|---|---|---|---|
| 1 | 静态基线消除检查：对 12 个白名单武将跑 §2 末尾的 PowerShell 统计脚本 | 输出中这 12 个武将的 `_t1/_t2/_t3` SHA-256 **两两互不相同**；`gate-report.json` 中 `allPass: true` | 命令输出文本 + `gate-report.json` 归档（不进 git 大文件，报告中贴摘要） |
| 2 | 在武将展示台选中关羽 `hero_gen_67`，用形态切换按钮（`HeroVisualModeSwitch`）切到**静态立绘（portrait2d）**模式，依次点三阶预览切换按钮切到一阶、二阶、三阶 | 三阶立绘**肉眼可见服装款式、肩甲/披风体量与姿态不同**（例如 T1 轻装 → T2 兽首肩甲披风 → T3 武圣重铠横刀），脸/长髯/青龙刀辨识度保持一致；切档过程图片清晰不变形 | 三张不同档位游戏内截图 |
| 3 | 对貂蝉 `hero_gen_99`、明月仙子 `hero_gen_211`、琼霄 `hero_gen_1208` 重复步骤 2 | 三位女性武将三阶服装与姿态均明显递进不同，无男性性转或画风突变，仍为古风仙侠女性形象 | 每人至少 2 张对比截图 |
| 4 | 任选其余 8 名仅做立绘白名单的武将（如诸葛亮 `hero_gen_101`、吕布 `hero_gen_86`）切换三阶静态立绘 | 三阶静态立绘差异明显；切到动态立绘（Live2D）模式时因无 Live2D 配置自然回退静态立绘或正常提示，不白屏不报错 | 截图 |
| 5 | 切回 Live2D / 动态立绘形态，查看 **4 名 Live2D 武将**（琼霄 `hero_gen_1208`、明月仙子 `hero_gen_211`、貂蝉 `hero_gen_99`、关羽 `hero_gen_67`） | 动态立绘成功显示在舞台中；**不同部件独立运动**：身体有呼吸起伏、发丝/衣摆柔性飘动（不是一整张图死板左右平移）、**眼睛能看到周期性眨眼闭合再睁开**、嘴部微动；手指在屏幕上左右滑动时有轻微视线/图层视差跟随 | 录屏（≥10 秒覆盖至少 2 次眨眼）或连续多帧截图 |
| 6 | 非白名单（未做任何改动的普通武将）查看展示台与立绘 | 原有立绘/模型展示正常无串图、无破图图标 | 截图 1 张 |
| 7 | 在 4 名 Live2D 武将详情页快速来回切换形态（Live2D ↔ 立绘 ↔ 3D 模型）各 5 次，再切换武将 10 次 | 每次切换都流畅响应、无黑屏卡死、无叠影（前一个立绘未销毁干净导致多个重叠）、游戏日志无 `webgl-rig-v2` 未捕获异常 | 操作录屏 + 日志无异常截图 |

**本任务硬 DoD 清单**：

- [ ] `hero-live2d-webgl-rig-v2-manifest.ts` 与 `hero-live2d-webgl-rig-v2.ts` 落盘，`main.tsx` 仅新增 1 行副作用 import；
- [ ] `hero-live2d-webgl-rig-v2.test.ts` 全部通过，`hero-visual-pipeline.test.ts` 回归通过，`@js/client` typecheck 通过，`pnpm art:test` 通过；
- [ ] 12 个白名单武将三阶立绘全部通过 `check-d01-portrait-delta.py`（`allPass=true`），SHA-256 互异且像素轮廓与本体色差达标；
- [ ] 仅 4 个 Live2D 白名单武将的索引 `live2d.runtime === 'webgl-rig-v2'`，其余 8 将无 `live2d` 配置；
- [ ] 所有导入前资产已按 §7.1 备份到仓库外目录，回滚命令经验证可用；
- [ ] MuMu 真机 7 项验收全部通过，证据截图/录屏整理完毕；
- [ ] `git status` 核对改动文件严格落在本卡文件白名单内（若立绘二进制或生成索引由官方导入器写入属于白名单第 7 项，正常提交；提交信息与代码分开或按团队规范一次美术提交）。

---

---

## §十 阶段 7 总收口与验收

> 本节是阶段 7 唯一收口任务卡 **`T7-CLOSE`**。只有当前面 16 个功能/美术任务卡各自在其分支完成自测后，才执行本卡。本卡负责：把 7 个功能波次分支按正确顺序合并到集成分支、对齐 `6C` 接缝、核对全部路由/浮层宿主/菜单入口/共享导出/存档备份零遗漏，跑通三包类型检查与全量单测、WebView CSS 与语音清单校验、PG16 真实数据库测试，并在 MuMu 模拟器上逐项完成 **16 项真机验收** 后更新 BACKLOG 与 ROADMAP 状态、合回 `main`。

---

### `T7-CLOSE` 阶段 7 总收口、6C 接缝接线、全量双栈测试与 MuMu 真机验收

#### 1. 基本信息、前置硬门与分支总表

| 项目 | 值 |
|---|---|
| 任务 ID | `T7-CLOSE`（阶段 7 总收口） |
| 集成 worktree / 分支 | worktree：`E:\google\workspace\js\worktrees\phase-7-integration`；集成分支：`feat/phase-7-integration`（**从合并开始时的最新 `main` 切出**） |
| 主仓库根目录 | `E:\google\workspace\js\js-next`（**收口操作不在主工作区直接做合并实验**，统一在 `worktrees\phase-7-integration` 完成并通过全部门禁后，最后一步回主工作区做无冲突 fast-forward / `--no-ff` 合入） |
| 原版源码参考（只读） | `E:\google\workspace\js\js-origin`（严禁修改） |
| Python 解释器 | `E:\google\workspace\js\.venv\Scripts\python.exe`（已实装 `Pillow 13.0.0`；Python 3.13 无 `audioop`） |
| Node / 包管理 | Node `v22`、pnpm workspace；执行任何跨包测试前先 `pnpm install --frozen-lockfile`（若各分支都没加依赖，lockfile 应零 diff） |

**统一分支与 worktree 对照总表（全文以此表为准，执行者按此核对各分支实际状态）**：

| 波次 | 分支名 | worktree 路径 | 包含任务卡与本分支内严格执行顺序 |
|---|---|---|---|
| Wave 7A | `feat/phase-7a-runtime` | `E:\google\workspace\js\worktrees\phase-7a` | `T7-A1`（01 战斗冷却）→ `T7-A3`（42 打坐冥想）→ `T7-A2`（41 木人桩，战斗最重放最后） |
| Wave 7B | `feat/phase-7b-formation-core` | `E:\google\workspace\js\worktrees\phase-7b` | `T7-B1`（06 洛书阵核拼图，含 `CC-01`） |
| Wave 7C | `feat/phase-7c-social-hub` | `E:\google\workspace\js\worktrees\phase-7c` | `T7-C2`（63 好友详情 Inspect）与 `T7-C1`（70 战报管理与 URL 回放）同一分支先后提交 |
| Wave 7D | `feat/phase-7d-compete` | `E:\google\workspace\js\worktrees\phase-7d` | `T7-D2`（57/58 团队积分与旧商店）→ `T7-D3`（59 武道会押注竞猜+押注商店+助威领奖，`CC-03`）→ `T7-D1`（62 校场夺帅 Draft） |
| Wave 7E-1 | `feat/phase-7e1-hub` | `E:\google\workspace\js\worktrees\phase-7e1` | `T7-E73`（73 小秘书）→ `T7-E72`（72 点将台）→ `T7-E71`（71 俱乐部团购福利会） |
| Wave 7E-2 | `feat/phase-7e2-compliance-vo` | `E:\google\workspace\js\worktrees\phase-7e2` | `T7-E74`（74 防沉迷，默认关闭）与 `T7-E78`（78 武将 VO，`CC-02`）同一分支先后完成 |
| Wave 7E-3 | `feat/phase-7e3-d01-visual` | `E:\google\workspace\js\worktrees\phase-7e3` | `T7-ED01`（D-01 三阶立绘差异化 + Live2D `webgl-rig-v2` 运行时） |
| 总收口 | `feat/phase-7-integration` | `E:\google\workspace\js\worktrees\phase-7-integration` | `T7-CLOSE`（本卡） |

**开工前 5 项硬门检查（PowerShell 逐条执行，任一不满足先停下来处理再合并）**：

```powershell
$JS = 'E:\google\workspace\js\js-next'
Set-Location $JS

# 1) 确认主分支与所有分支/worktree 现状（只读）
git status --short
git worktree list
git branch --list 'feat/phase-*' 'feat/wave-6c*'

# 2) 检查是否存在未提交改动（逐个功能 worktree 检查；输出应为空或仅有明确说明的未跟踪临时文件）
$wtNames = @('phase-7a','phase-7b','phase-7c','phase-7d','phase-7e1','phase-7e2','phase-7e3')
foreach ($w in $wtNames) {
  $p = "E:\google\workspace\js\worktrees\$w"
  if (Test-Path $p) {
    Write-Host "=== $w status ==="
    git -C $p status --short
    git -C $p log --oneline -3
  }
}
```

硬门规则：
- 每个功能分支的工作区必须已 `git commit` 干净（未跟踪的大体积美术中间产物应放在仓库外或 `.gitignore` 覆盖目录，不得混入 git）；
- 若某功能分支与最新 `main` 相差大量提交（例如 `main` 在此期间合入了 Wave 6C），**不要直接在功能分支里 rebase 折腾历史**：直接按 §2 顺序把各功能分支合入新建的 `feat/phase-7-integration`（它已经基于最新 `main`），合并冲突统一在集成分支内按本卡 §3~§6 规则解决一次到位。

#### 2. 6C 分支状态核实与合并顺序（严格按顺序执行）

**2.1 先查清 Wave 6C（`feat/wave-6c-guild-city`）的真实合并状态**

Wave 6C（45 巡查槽位、47 主城驱怪与好友助战、49 军团副本、50 军团神树、51 军团抽奖、67 明月/赵云专属任务）与 01 冷却机制的 `monster_help`（协助降妖）冷却存在外部触发接缝，因此必须先确认它是否已在 `main` 中：

```powershell
Set-Location 'E:\google\workspace\js\js-next'
# 查看 6C 分支是否存在、是否已合入 main、有多少未合入 commit
git rev-parse --verify feat/wave-6c-guild-city 2>$null
git branch --merged main --list 'feat/wave-6c-guild-city'
git log --oneline main..feat/wave-6c-guild-city 2>$null | Select-Object -First 20
# 检查 main 代码里是否已含 6C 的巡查槽位/驱怪接口特征（例如 buy_patrol_slots / monster_help / 主城驱怪）
git grep -n -E 'buy_patrol_slots|BuildingMonster|monster_help|helpMonster' main -- apps/server/src packages/shared/src | Select-Object -First 20
```

按三种事实状态分别处理（**以 `git` 和源码事实为准，严禁假装 6C 已完成**）：

| 6C 状态判定 | 收口处理策略 |
|---|---|
| **情况 A：`feat/wave-6c-guild-city` 已合入最新 `main`** | 直接执行本卡 §2.2 顺序把 7 个阶段 7 功能分支合入 `feat/phase-7-integration`，然后执行 **§6「6C 接缝接线」** 把 01 冷却 `monster_help` hook 接入 6C 驱怪代码路径，并跑 6C 相关测试回归 |
| **情况 B：6C 分支代码已完成且已独立通过其自身验收，但尚未合入 `main`** | **先**按团队流程把 `feat/wave-6c-guild-city` 合入本地 `main`（在主 worktree 执行 `git checkout main && git merge --no-ff feat/wave-6c-guild-city` 并在 `main` 跑一次 server/shared 冒烟测试全绿），再从最新 `main` 切出 `feat/phase-7-integration` 执行 §2.2 和 §6。若团队明确要求 6C 另行评审不合入本次，则退回按「情况 C」处理并在报告中显式记录 |
| **情况 C：6C 分支尚未完成 / 仍有未通过的阻塞项 / 没有可用分支** | **绝不把未完成的 6C 代码强行并入阶段 7**！直接基于当前最新 `main` 执行阶段 7 收口。此时 01 冷却账本中的 `monster_help`（`cooldowns.id=4`）与 `demon` 条目**仅保留 01 冷却账本自身的 hook 元数据与 `EXTERNAL_TRIGGER` 配置**（01 卡本身已支持外部触发钩子、不依赖 6C 代码即可编译与通过单测，见 `T7-A1` 单测），并在最终交付报告的「遗留外部接缝」一节如实写明：`6C 未合并，01 中 monster_help 外部触发 hook 待 6C 合入后调用 triggerExternalWave7Cooldown 对接`（这不是 01 功能缺陷，是 6C 侧外部触发源尚未上线） |

**2.2 创建集成分支并严格按以下顺序合并 7 个功能分支**

推荐顺序：`7A → 7B → 7C → 7D → 7E-1 → 7E-2 → 7E-3`（每个合并步骤若产生冲突，**当场只解决当前这一个分支的冲突并跑一次局部编译检查后再合下一个**，不要把 7 个分支冲突攒成一锅）。

在 PowerShell 执行：

```powershell
Set-Location 'E:\google\workspace\js\js-next'
# 确保从最新 main 创建（若 worktree 目录尚不存在）
if (-not (Test-Path 'E:\google\workspace\js\worktrees\phase-7-integration')) {
  git worktree add 'E:\google\workspace\js\worktrees\phase-7-integration' -b feat/phase-7-integration main
}
Set-Location 'E:\google\workspace\js\worktrees\phase-7-integration'
pnpm install --frozen-lockfile

# 依次合并（每行执行后检查是否冲突；无冲突自动 --no-ff 生成合并提交）
$branches = @(
  'feat/phase-7a-runtime',
  'feat/phase-7b-formation-core',
  'feat/phase-7c-social-hub',
  'feat/phase-7d-compete',
  'feat/phase-7e1-hub',
  'feat/phase-7e2-compliance-vo',
  'feat/phase-7e3-d01-visual'
)
foreach ($b in $branches) {
  Write-Host ">>> merging $b ..."
  git merge --no-ff --no-commit $b
  if ($LASTEXITCODE -ne 0) {
    Write-Host "!! $b 出现冲突，请按文档 §3~§6 白名单与并集规则解决后 git add，再执行 git commit 完成本次合并" -ForegroundColor Yellow
    break
  }
  git commit -m "merge(phase-7): integrate $b into phase-7 integration branch"
}
```

**冲突解决四条铁律（适用于整个收口过程）**：

1. **严禁 `git checkout --ours <file>` 或 `git checkout --theirs <file>` 整文件覆盖共享入口文件**！本阶段的共享冲突热点文件就下面 7 个，必须手工做**并集合并**（两边的 import 保留、两边的注册行保留、两边的联合成员保留）：
   - `packages/shared/src/index.ts`（纯 export 列表，所有分支新增的 export 行**一行不漏全部保留**）；
   - `apps/server/src/routes/index.ts`（Fastify 插件注册中心，所有新增 `import` 和 `await app.register(...)` **全部保留**）；
   - `apps/server/src/db/backup-repository.ts`（`BACKUP_TABLE_EXCLUSIONS` 字典项和 `listBackupTables()` 中的 `for (const ... of Object.entries(...)) consider(key, value);` 行**全部保留**，注意去重）；
   - `apps/client/src/ui/hud/HudRoot.tsx`（浮层宿主 JSX 行**全部保留**，见 §4.1）；
   - `apps/client/src/ui/hud/GameplayMenuDock.tsx`（菜单兜底按钮 JSX 行**全部保留**，见 §4.2）；
   - `apps/client/src/main.tsx`（含 70 的公开 URL 回放分流与 78/资产初始化、以及 D-01 的 `import './assets/hero-live2d-webgl-rig-v2';` **全部保留**，见 §4.3）；
   - `pnpm-lock.yaml` / 根与各包 `package.json`：本阶段除 D-01 复用已有 `three` 外**零新增 npm 依赖**，若 `pnpm-lock.yaml` 出现冲突，直接取 `main` 版本（`git checkout --ours pnpm-lock.yaml`）后跑 `pnpm install --frozen-lockfile` 验证一致即可。
2. **底座文件冲突（如 `wave7-rewards.ts` / `wave7-ddl.ts` / `wave7-common.ts`）**：各分支按本文档 §一 落盘的底座文件源码应当完全相同；若出现细微差异，统一以本文档 §一 的「总装定稿版」原文为准覆盖，所有引用这些底座函数的代码都已经按 §一 签名对齐。
3. **契约变更白名单（`CC-01` ~ `CC-05`）以外的既有测试修改一律退回**：检查各分支 `git diff main...<branch> -- '*test*.ts*'` 是否擅自放宽了旧断言（详见 §0.5 B 类 5 处契约变更表）。阶段 7 正式批准的旧测试修改只有：
   - `CC-01`（`wp4-formations.test.ts` L119 将 `luoshu.reserved` 改断言为 `false` + `formations.schema.ts` `reserved: z.boolean()`）；
   - `CC-02`（`voice-channel.test.ts` L148–157 与 L193–200 把空生产目录断言更新为 48 条 cue / 12 名武将的非空校验，见 `T7-E78`）；
   - `CC-03`（若存在断言 WP13 助威错误「加成 +X%」文案的旧测试，同步改为正确「{0}万钱币」文案断言，见 `T7-D3` §13.5）；
   - `CC-04`（冷却接入导致旧测试固定时钟连续挑战被拒时，仅在测试中推进模拟时钟或隔离冷却范围，不改生产冷却逻辑）；
   - `CC-05`（58 `playLadderMatch` 的 `matchRewards` 新增 `ladder_gift` 神赐胜 50/败 15 产出，若 `wp13-guild-nation.e2e.test.ts` 等旧测试用精确 `toEqual` 只断言了铜钱奖励，在预期数组中补上神赐项并保留铜钱断言，见 `T7-D2`）。
4. **解完冲突后先跑一次类型检查把编译问题清零再进入下一阶段**，不要在 tsc 一堆报错的情况下直接跑上千个 vitest 用例。

---

#### 3. 后端路由注册与启动冒烟核对（防漏注册、防 `FST_ERR_DUPLICATED_ROUTE`）

##### 3.1 路由插件合并清单（`apps/server/src/routes/index.ts`）

本项目服务端为 **Fastify**，`apps/server/src/app.ts:353` 通过 `await app.register(apiRoutes, { prefix: '/api/v1' })` 统一挂载 `/api/v1` 前缀，`app.ts:338` 通过 `app.decorate('context', ctx)` 注入 `ctx`（路由插件内 `const ctx = app.context;`，与 `routes/spirits.ts:40` 完全一致）。

因此：**所有新增路由插件文件内部 `app.get('/xxx', ...)` 写的都是不含 `/api/v1` 的子路径**，在 `routes/index.ts` 的 `apiRoutes`（第 49 行 `export const apiRoutes: FastifyPluginAsync = async (app) => {`）中 `await app.register(...)` 即可，**禁止在插件内部再写一层 `/api/v1` 或再调 `app.register(apiRoutes)`**。

合并完成后，打开 `apps/server/src/routes/index.ts`，**逐项核对下表中的每一个路由插件是否都已 import 且在 `apiRoutes` 内 `await app.register(...)`**（下表插件导出名已在各任务卡正文中指定）：

| 来源任务卡 | 路由文件（`apps/server/src/routes/` 下） | 插件导出名（import 名） | 收口核对要求 |
|---|---|---|---|
| `T7-A1`（01 冷却） | `wave7-cooldowns.ts` | `wave7CooldownsRoutes` | `import { wave7CooldownsRoutes } from './wave7-cooldowns.js';` + `await app.register(wave7CooldownsRoutes);` |
| `T7-A3`（42 冥想） | `idle-meditation.ts` | `idleMeditationRoutes` | `import { idleMeditationRoutes } from './idle-meditation.js';` + `await app.register(idleMeditationRoutes);` |
| `T7-A2`（41 木人） | `wood-war.ts` | `woodWarRoutes` | `import { woodWarRoutes } from './wood-war.js';` + `await app.register(woodWarRoutes);` |
| `T7-B1`（06 阵核） | `wave7-formation-core.ts` | `wave7FormationCoreRoutes` | `import { wave7FormationCoreRoutes } from './wave7-formation-core.js';` + `await app.register(wave7FormationCoreRoutes);` |
| `T7-C1`（70 战报管理） | **内嵌于既有 `wp15-social.ts`**（已在 `routes/index.ts:22` import、`:75` 注册） | **不新增插件**（在 `wp15-social.ts` 内部新增 3 个端点） | 确认 `wp15-social.ts` 中新增的 3 个战报管理端点代码已在合并结果中，且 `routes/index.ts` 里 `wp15SocialRoutes` **仍然只注册一次** |
| `T7-C2`（63 Inspect） | `inspect-player.ts` | `inspectPlayerRoutes` | `import { inspectPlayerRoutes } from './inspect-player.js';` + `await app.register(inspectPlayerRoutes);` |
| `T7-D1`（62 Draft） | `wave7-draft-duel.ts` | `wave7DraftDuelRoutes` | `import { wave7DraftDuelRoutes } from './wave7-draft-duel.js';` + `await app.register(wave7DraftDuelRoutes);`（若与 WP15 既有 `/preset-duels/*` 同前缀则走独立 `/draft-duel/*` 前缀，确认无重复 method+url） |
| `T7-D2`（57/58 积分与旧商店） | `wave7-teamfight-shop.ts` | `wave7TeamfightShopRoutes` | `import { wave7TeamfightShopRoutes } from './wave7-teamfight-shop.js';` + `await app.register(wave7TeamfightShopRoutes);` |
| `T7-D3`（59 押注竞猜） | `wave7-craft-bet.ts` | `wave7CraftBetRoutes` | `import { wave7CraftBetRoutes } from './wave7-craft-bet.js';` + `await app.register(wave7CraftBetRoutes);` |
| `T7-E72`（72 点将台） | `dianjiangtai.ts` | `wave7DianjiangtaiRoutes` | `import { wave7DianjiangtaiRoutes } from './dianjiangtai.js';` + `await app.register(wave7DianjiangtaiRoutes);` |
| `T7-E71`（71 俱乐部） | `wave7-club-groupon.ts` | `wave7ClubGrouponRoutes` | `import { wave7ClubGrouponRoutes } from './wave7-club-groupon.js';` + `await app.register(wave7ClubGrouponRoutes);` |
| `T7-E74`（74 防沉迷） | `wave7-anti-addiction.ts` | `wave7AntiAddictionRoutes` | `import { wave7AntiAddictionRoutes } from './wave7-anti-addiction.js';` + `await app.register(wave7AntiAddictionRoutes);` |
| `T7-E73`（73 小秘书）、`T7-E78`（78 VO）、`T7-ED01`（D-01） | **零新增后端路由文件** | — | 无需注册（73 纯前端跳 `openModal`；78 纯音频清单；D-01 纯运行时与资产导入） |

**合并后执行这两条检查（保证插件名与实际导出完全一致、且服务能启动不抛重复路由错）**：

```powershell
Set-Location 'E:\google\workspace\js\worktrees\phase-7-integration'

# 1) 直接通过 TypeScript 类型检查验证所有 import 插件名存在且类型正确（见下方 pnpm typecheck）
# 若想用只读 Grep 快速列出所有已注册的 phase-7 插件，执行：
Select-String -Path 'apps/server/src/routes/index.ts' -Pattern 'wave7|woodWar|idleMeditation|inspectPlayer' | ForEach-Object { $_.Line.Trim() }
```

```powershell
# 2) 先 build @js/shared，再跑 server 类型检查与已有 app 启动相关冒烟测试（会真实构建 Fastify 实例，若有重复路由会立刻失败）
pnpm --filter @js/shared build
pnpm --filter @js/server typecheck
pnpm --filter @js/server exec vitest run src/__tests__/wp15-social.test.ts src/__tests__/wave7-cooldowns.test.ts --maxWorkers=10
```

#### 4. 前端挂载合并核对（`HudRoot.tsx`、`GameplayMenuDock.tsx`、`main.tsx`、`packages/shared/src/index.ts`）

> 底座 §1.7 C 定下的核心规则：**不使用 `ui-store.ts` 新增 `ModalInput` modal 类型、不把自定义浮层硬塞进 `MORE_MENU`**（避免破坏 `wp15-social-ui.test.tsx:48-50` 对 ModalHost 文本的检查与 `MORE_MENU` 类型约束）。各波次用自己的浮层宿主组件挂 `HudRoot.tsx`、用自己的按钮组组件挂 `GameplayMenuDock.tsx`。

##### 4.1 `apps/client/src/ui/hud/HudRoot.tsx` 最终合并结果核对

`HudRoot.tsx` 位于 `apps/client/src/ui/hud/HudRoot.tsx`。合并完所有分支后，该文件应同时包含以下 **6 个浮层宿主** 的 import 与渲染（组件路径以各卡实际落盘文件为准，位置在 `<GuideSpotlightOverlay />` 下方、最外层 `</div>` 上方，各占独立一行）：

```tsx
// 顶部 import 区合并后必须包含以下 6 行（保留原有所有 import，不删除）：
import { Wave7aOverlays } from '../wave7/Wave7aOverlays';
import { FormationCoreModalHost } from '../wave7/FormationCoreModalHost';
import { Wave7cOverlays } from '../wave7/Wave7cOverlays';
import { Wave7dOverlays } from '../wave7/Wave7dOverlays';
import { Wave7HubOverlays } from '../wave7/Wave7HubOverlays';
import { AntiAddictionHost } from '../wave7/AntiAddictionHost';
```

在 JSX 中 `<GuideSpotlightOverlay />` 下方合并为（若某组件本身内部渲染在 Portal 中或普通 div 中，直接作为兄弟节点放在这里即可）：

```tsx
      <GuideSpotlightOverlay />
      <Wave7aOverlays />
      <FormationCoreModalHost />
      <Wave7cOverlays />
      <Wave7dOverlays />
      <Wave7HubOverlays />
      <AntiAddictionHost />
```

**宿主内部子组件自检（打开这 5 个宿主 `.tsx` 文件逐一确认其 `return` 中渲染了对应子组件）**：

| 宿主文件 | 内部必须渲染的子组件 | 对应任务卡 | 禁止事项 |
|---|---|---|---|
| `ui/wave7/Wave7aOverlays.tsx` | 01 冷却提醒/横幅（`CooldownStatusWidget` 或等价状态组件）+ `<MeditationBubbleHost />`（42 气泡，Lv.1 可显示，**外层禁止包高等级 `<FeatureGate>`**）+ 41 木人弹窗分支（木人内部用 `<FeatureGate feature="...">` 或等级守卫） | `T7-A1` / `T7-A3` / `T7-A2` | 不要把整个 `Wave7aOverlays` 包在一个 Lv.30 门槛的 `FeatureGate` 里导致 Lv.1 冥想气泡消失 |
| `ui/wave7/FormationCoreModalHost.tsx` | open 状态为 true 时渲染 `<Wave7Dialog title="洛书·阵核" ...><FormationCorePanel /></Wave7Dialog>` | `T7-B1`（06） | — |
| `ui/wave7/Wave7cOverlays.tsx` | `<InspectPlayerModal />`（63 Inspect 弹窗分支） | `T7-C2`（63） | **不要**挂载或 import 名为 BattleReportManagerModal 的组件（70 实际按 `T7-C1` 内嵌在 `ReportsTab`，不创建该独立弹窗文件） |
| `ui/wave7/Wave7dOverlays.tsx` | `<SimpleShopModalHost />`（57/58/59 旧商店弹窗）+ `<DraftInvitePopupHost />`（62 Draft 收到切磋邀请时的全局邀请弹窗，以及 62 对局中的全局浮层分支） | `T7-D2` / `T7-D3` / `T7-D1` | 同一分支内顺序开发已共同写好此文件，合并时若与别的分支冲突，保留两边的子组件渲染行 |
| `ui/wave7/Wave7HubOverlays.tsx` | 根据 `useWave7HubModalStore` 的 `kind` 渲染 `<SecretaryModal />`（`'secretary'`）、`<DianJiangTaiModal />`（`'dianjiangtai'`）、`<ClubWelfareModal />`（`'club'`） | `T7-E73` / `T7-E72` / `T7-E71` | 三个组件与 props（`open={kind === '...'} onClose={close}`）以各卡最终完整代码块为准 |
| `ui/wave7/AntiAddictionHost.tsx` | 默认 `ANTI_ADDICTION_ENABLED=false` 时**直接 `return null`** 且不启动任何 `setInterval` 心跳；开启时才渲染提醒 toast 与强制休息遮罩 | `T7-E74`（74） | 确认默认关闭分支在组件顶层 `useEffect` 提前 return，不产生后台轮询 |

##### 4.2 `apps/client/src/ui/hud/GameplayMenuDock.tsx` 菜单兜底入口核对（P0 红线：UI 必须有菜单/按钮兜底入口，不能只靠场景气泡）

在 `apps/client/src/ui/hud/GameplayMenuDock.tsx` 中，保留原有所有抽屉条目，在抽屉按钮区底部（`</FloatingDrawer>` 之前，参考原文件 L466 附近）确保挂载以下按钮组（每组各占一行、顶部 import 对应保留）：

```tsx
// import 区：
import { Wave7aDockButtons } from '../wave7/Wave7aDockButtons';
import { FormationCoreDockButton } from '../wave7/FormationCoreModalHost';
import { Wave7dDockButtons } from '../wave7/Wave7dDockButtons';
import { Wave7HubDockButtons } from '../wave7/Wave7HubDockButtons';
```

```tsx
// </FloatingDrawer> 闭合标签之前：
      <Wave7aDockButtons />
      <FormationCoreDockButton />
      <Wave7dDockButtons />
      <Wave7HubDockButtons />
```

**执行核对细则**：
- 若 `FormationCoreDockButton` 在 `T7-B1` 中未从 `FormationCoreModalHost.tsx` 导出而是内联写在了 `GameplayMenuDock.tsx`（只要带有 `data-testid="wave7-dock-formation-core"` 且文本「洛书阵核」、点击打开阵核浮层 store），**两种方式保留其一即可**（不要既渲染 `<FormationCoreDockButton />` 又保留一段内联按钮导致菜单里出现两个「洛书阵核」重复按钮！以菜单中恰好一个 `data-testid="wave7-dock-formation-core"` 为准）。
- 同理检查菜单中以下按钮各**只出现一次**、无重名重复：
  - `<Wave7dDockButtons />`（位于 `apps/client/src/ui/wave7/Wave7dDockButtons.tsx`）：包含「天梯密店」（`openShop(2)`）、「竞猜押注商店」（`openShop(1)`）以及 `T7-D3` 追加的「武道会押注」按钮（`CraftBetStandaloneLauncher` 或 `data-testid="craft-bet-dock-launcher-btn"`，若 `T7-D3` 把 `CraftBetStandaloneLauncher` 直接放进了 `Wave7dDockButtons` 的 JSX 返回值里，确保它在 `Wave7dDockButtons.tsx` 中只被渲染一次）。
- **62 Draft 入口核对**：62 的主交互界面在 WP15 的 `PresetTab.tsx`（原 L40 组件改名 `ClassicPresetTab`，文件末尾追加导出包装组件 `PresetTab`：默认二级页签 `'classic'` 渲染 `<ClassicPresetTab />`，切到 `'draft'` 渲染 `<DraftDuelSection />`）。在 WP15 社交面板（`openModal({ type: 'wp15-social' })`）中打开对应预设对决页签即可切到「公平选将 / Draft」二级页签；同时全局邀请弹窗 `<DraftInvitePopupHost />` 已由 `<Wave7dOverlays />` 挂载。若 WP15 默认落在非 `PresetTab` 页签，确认 `GameplayMenuDock` 或 `Wave7dDockButtons` 中有能直接打开该面板的入口（若没有，`openModal({ type: 'wp15-social', ... })` 按 `ui-store.ts` `ModalInput` 支持的字段调用即可，禁止硬塞新 modal type）。

##### 4.3 `apps/client/src/main.tsx` 合并核对（70 公开页路由 + D-01 运行时注册同时存在）

合并完成后 `apps/client/src/main.tsx` 必须同时满足以下两点：

1. **顶部副作用 import 区同时包含**（原有 `import './assets/hero-live2d-layer-rig';` 继续保留）：
   ```tsx
   import './assets/hero-live2d-layer-rig';
   import './assets/hero-live2d-webgl-rig-v2';
   import { PublicBattleReportPage } from './ui/wave7/PublicBattleReportPage';
   ```
2. **`createRoot(container).render(...)` 部分**按 `T7-C1` §D 的公开页分流保留（参考结构：先判断 `const isBattleReportPath = /^\/battle\/[^/]+\/?$/.test(window.location.pathname);`，`render` 中 `isBattleReportPath ? <StrictMode><PublicBattleReportPage /></StrictMode> : <StrictMode><App /></StrictMode>` —— 具体 JSX 以 `T7-C1` 正文 §D 给出的完整替换块为准），保证普通访问 `/` 打开 `<App />` 完全不受影响，访问 `/battle/<reportId>?token=...` 直接免登录渲染公开战报页。

##### 4.4 `packages/shared/src/index.ts` 导出与构建核对

`@js/shared` 的 `package.json` 中 `types` 与 `exports.types` 均指向 `./dist/index.d.ts`（主入口 `./dist/index.js`）。因此：

1. 合并完所有分支后，检查 `packages/shared/src/index.ts` 中**所有**新增的 `export ... from './...'` 行全部保留（含底座 `./formulas/wave7-common.js` 与各卡新增的 schema/formulas 文件，如 `./schemas/wave7-dianjiangtai.schema.js`、`./formulas/wave7-formation-core.js`、`./formulas/wave7-anti-addiction.js` 等）。若有重复 export 同名符号导致 TS `Module has already exported a member named ...` 报错，删除重复的那一行（保留同一来源路径的一行即可）。
2. 每次跑 server/client typecheck **之前先执行** `pnpm --filter @js/shared build`，确保 `packages/shared/dist` 最新（否则 server/client 会按旧 `dist/index.d.ts` 报找不到新导出的 `stripOriginalRichText`、`formatOriginalText`、`getUtc8BusinessDayKey`、`nextDailyHourMsUtc8`、`formatDurationHms` 等符号）。

---

#### 5. 存档备份与 22 张新表最终接线核对（`backup-repository.ts`）

`apps/server/src/db/backup-repository.ts` 的机制（源码 L187–233 实证）：`listBackupTables()` 扫描 `./schema.js` 导出以及下方手动枚举的 `get...Tables()` 返回对象，凡 Drizzle 列中存在 `playerId` 属性（SQL 列名 `player_id`）且**未在 `BACKUP_TABLE_EXCLUSIONS` 中列出**的表，会被自动纳入个人存档导出/恢复；`playerId` 命名列（如 `memberId`/`hostId`/`supportId` 或不含玩家列的表）不满足 `columns.playerId` 天然不会被自动纳入。

收口时按下表完成最终配置（与 §1.3 的 22 张表一一对应）：

**（1）纳入个人存档备份的 2 张表（均为 06 阵核个人养成表，`backup: true`）**：
- `player_formation_core_pieces`（Drizzle key：`playerFormationCorePieces`）
- `player_formation_core_state`（Drizzle key：`playerFormationCoreState`）

核对 `wave7-formation-core.schema.ts` 导出了 `getWave7FormationCoreBackupTables()`（只返回上述两个 key），并在 `backup-repository.ts`：
- 顶部 import：`import { getWave7FormationCoreBackupTables } from './wave7-formation-core.schema.js';`（放在其他 schema import 一起）；
- 在 `listBackupTables()` 中 `for (const [key, value] of Object.entries(getOnboardingTables())) consider(key, value);`（原 L220）下方加：
  `for (const [key, value] of Object.entries(getWave7FormationCoreBackupTables())) consider(key, value);`

**（2）其余 20 张新表全部加入 `BACKUP_TABLE_EXCLUSIONS`**（其中含 `playerId` 属性名的表是必须加，否则会被自动扫进备份；其余表同时写入作为显式审计注释）。确认 `BACKUP_TABLE_EXCLUSIONS`（L70 起）字典中包含以下全部键（每条都有简洁中文排除理由，无重复键）：

```ts
// 阶段 7 新增表存档备份排除项（防回档刷冷却/重复领奖/篡改竞技与公共赛季状态）
'wave7_player_cooldowns': '战斗冷却计时状态，回档抹除冷却可绕过挑战间隔',
'wave7_cooldown_clear_orders': '元宝清除冷却订单凭证，资金核销不可随存档回滚',
'wave7_wood_war_profiles': '木人桩日榜成绩与领奖状态，回档可篡改排行或重复领奖',
'wave7_wood_war_daily_best': '木人桩跨玩家每日排行榜公共数据，不回滚',
'wave7_wood_war_settlements': '木人桩日结发奖防重凭证，回滚会导致重复发奖',
'wave7_idle_meditation': '打坐冥想挂机计时器，排除回档重置挂机时长重刷经验',
'wave7_formation_core_orders': '洛书阵核扣费/分解/凝练幂等订单凭证，防回档重刷',
'wave7_battle_report_chat_cards': '聊天战报卡片关联表，聊天消息与战报本身不回滚',
'wave7_draft_sessions': '双人 Draft 实时对局公共状态，单方回档破坏对手对局',
'wave7_teamfight_member_points': '团队争霸赛季积分公共竞技数据，不随个人存档回滚',
'wave7_teamfight_point_logs': '团队争霸积分事件流水审计，不可回滚重刷',
'wave7_teamfight_point_settlements': '团队争霸赛季奖励发放防重凭证',
'wave7_shop_purchase_orders': '旧商店购买幂等订单凭证，防回档重买重领',
'wave7_craft_bet_seasons': '武道会押注赛季赛程与锦标赛公共数据，全服共享不回滚',
'wave7_craft_bet_entries': '押注竞猜答题记录，绑定公共赛季答案不可回滚篡改',
'wave7_craft_bet_matches': '押注竞猜锦标赛战报与结果公共数据，不回滚',
'wave7_craft_bet_season_settlements': '押注竞猜赛季结算与礼包领取防重凭证',
'wave7_craft_support_reward_claims': '争霸助威获胜奖励核销凭证，防回档重复领奖',
'wave7_club_groupon_claims': '俱乐部团购福利会领奖凭证，回滚可重复领取团购奖励',
'wave7_anti_addiction_daily': '防沉迷每日在线累计与锁定状态，合规要求不可回档绕过',
```

注意：
- 若某卡自己在波次分支中已经把部分上述键写进了 `BACKUP_TABLE_EXCLUSIONS`，合并后检查键名**不重复**（JS 对象字面量重复 key 虽不会崩但 TS/ESLint 可能告警，且应整洁，手动去重保留一条）；
- `player_formation_core_pieces` 与 `player_formation_core_state` **绝不能**出现在 `BACKUP_TABLE_EXCLUSIONS` 中（否则 `consider` 的 L199 会把它们过滤掉，违背 `backup: true` 要求）。

**（3）备份测试验证**：

```powershell
pnpm --filter @js/server exec vitest run src/__tests__/backup-coverage.test.ts --maxWorkers=10
# 若某卡新增了 wave-7-foundation.test.ts（底座存档回归测试），一并执行：
if (Test-Path 'apps/server/src/__tests__/wave-7-foundation.test.ts') {
  pnpm --filter @js/server exec vitest run src/__tests__/wave-7-foundation.test.ts --maxWorkers=10
}
```

---

#### 6. 6C 合并后接缝接线（01 冷却 `monster_help` / `demon` 外部触发）

仅当 §2.1 判定为 **情况 A 或情况 B（6C 已在 `main` / 已先合入 `main`）** 时执行本节；否则跳过代码接线并在最终报告中按「情况 C」如实记录遗留说明。

**（1）01 冷却账本对外提供的权威接口（已在 `T7-A1` 实现并测试）**

在 `apps/server/src/services/cooldowns.ts`（或 `T7-A1` 指定的 service 文件名，函数名已在 `T7-A1` 正文确定）中，外部玩法对接使用以下两个核心函数：

- `assertWave7CooldownReady(...)`：挑战/发起动作前检查冷却是否就绪，冷却未结束时抛出业务错误（带中文冷却提示），就绪时静默通过；
- `triggerExternalWave7Cooldown(...)`：外部系统（非普通 PVE/PVP 战斗失败自动结算链路）在动作成功发起后触发 `EXTERNAL_TRIGGER` 类型的冷却项写入冷却账本（01 种子 `wave7-cooldowns.json` 中 `hooks.monster_help` 为 `{ "mode": "EXTERNAL_TRIGGER", "clearable": false }`，对应 `cooldowns` 表 `idcooldown=4`、`name='monster_help'`、`gold_consume=0`（不可花元宝清冷却））。

> 执行时先打开 `apps/server/src/services/` 中 `T7-A1` 落盘的冷却 service 文件，Grep 上述两个函数名复制它们的**精确形参列表**（`repos` / `db` / `playerId` / `hookKey` / `now` / `contextKey` 等），按函数实际签名调用，不要凭猜传参。

**（2）在 6C 代码中找到 `monster_help` 的触发源并接线**

用 Grep 在 `apps/server/src/services` 中搜索 6C 的「主城驱怪 / 好友助战打怪」（原版 `BuildingMonsterUI` / `0x48B..0x48E` / 6C 接口路由如 `/patrol`、`/city-monster`、`/monster-help`、`monster_help` 等）：

1. **定位到「玩家发起协助好友/主城降妖攻击」的服务端入口函数**（即真正发起战斗模拟 `simulateBattle` 并写战斗结果的那个事务函数）：
   - 在战斗开始前（已做等级/次数基础校验之后）：调用 `assertWave7CooldownReady` 检查该玩家在 `monster_help` hook 下对应的冷却项是否仍在冷却中（若原版 `monster_help` 冷却 scope 为账号级，则对玩家全局冷却检查；若按目标怪物/好友维度区分，传对应 `contextKey` 与 01 实现的 scope 规则一致）；
   - 在战斗成功结束并写入结算之后（**同一事务内**）：调用 `triggerExternalWave7Cooldown` 启动 `monster_help` 冷却计时（冷却时长读取 `wave7-cooldowns.json` 中 `battleCds` 或 `hooks` 对应数值，不在 6C 代码里另写死秒数）。
2. **只给成功发起且未失败回滚的协助战斗加冷却**；若战斗前校验被拦截抛错，整事务回滚不写冷却。
3. **测试验证**：
   - 在 6C 对应的测试文件（Grep 6C 新增的服务端测试文件名）中补充一条接缝测试：模拟两次紧邻的协助降妖请求 → 第一次成功并启动冷却 → 第二次立即发起被 01 冷却拦截（返回冷却提示错误码）→ 推进 `now` 超过冷却时长后第三次成功；
   - 跑 6C 全量测试文件 + 01 冷却测试文件确认无回归：
     `pnpm --filter @js/server exec vitest run --maxWorkers=10 src/__tests__/wave7-cooldowns.test.ts`（外加 Grep 找到的 6C 测试文件路径）。
4. **`demon`（心魔/妖王）hook**：若 6C 或现有主线中不存在独立的 `demon` 外部挑战入口（01 种子 `hooks.demon` 同样作为冷却管理器支持项存在），保持 01 通用冷却能力就绪即可，不凭空新造一个「心魔玩法」；在报告中注明 `demon` 作为 01 冷却管理器的内置支持 hook 已完成单测，当前版本暂无额外外部玩法调用点。

---

#### 7. 全量静态与自动化质量门禁（所有命令均已核对 `package.json` 真实 script）

**注意脚本所在位置**：`check:webview-css` 和 `assets:validate-voice` **只定义在 `apps/client/package.json` 中**（根 `package.json` 里没有这两个 script！），因此**必须加 `--filter @js/client run` 运行**，直接在根目录跑 `pnpm check:webview-css` 会报 `Command failed / Missing script`。`art:test` 定义在根 `package.json`，直接在根目录跑 `pnpm art:test`。

在集成 worktree 根目录按顺序执行以下命令块（建议一个块跑完确认全部 PASS 再进行下一块，或记录每块退出码）：

**7.1 依赖与 lockfile 一致性**

```powershell
Set-Location 'E:\google\workspace\js\worktrees\phase-7-integration'
pnpm install --frozen-lockfile
if ($LASTEXITCODE -ne 0) { throw 'pnpm install --frozen-lockfile 失败：lockfile 与 package.json 不一致' }
```

**7.2 构建 `@js/shared` + 三包 `tsc --noEmit` 类型检查**

```powershell
pnpm --filter @js/shared build
if ($LASTEXITCODE -ne 0) { throw 'shared build failed' }
pnpm --filter @js/shared typecheck
if ($LASTEXITCODE -ne 0) { throw 'shared typecheck failed' }
pnpm --filter @js/server typecheck
if ($LASTEXITCODE -ne 0) { throw 'server typecheck failed' }
pnpm --filter @js/client typecheck
if ($LASTEXITCODE -ne 0) { throw 'client typecheck failed' }
```

> 若 typecheck 报错，常见只有以下 4 类（按提示直接修，不通过 `as any` 压错）：
> 1. 找不到从 `@js/shared` 导入的新符号 → 确认 `packages/shared/src/index.ts` 导出了对应文件并重新跑 `pnpm --filter @js/shared build`；
> 2. Drizzle 插入对象数值列报 `number | undefined` → 检查 `wave7-*.schema.ts` 的 PG 表数值列是否写了 `.default(0)`（见 §1.2 规则 2），行类型一律用 `typeof xxxSqlite.$inferInsert` 且插入对象显式给全必填字段；
> 3. `noUncheckedIndexedAccess` 下 `arr[i]` 可能为 `undefined` → 用 `arr[i]?.xxx` 判空或先 `const row = list[0]; if (!row) ...` 收窄后再用；
> 4. `import type` 缺失（`verbatimModuleSyntax`） → 纯类型导入一律写 `import type { Xxx } from ...`（或 `import { fn, type Xxx }`）。

**7.3 三包全量 Vitest 测试（`--maxWorkers=10`）**

```powershell
pnpm --filter @js/shared exec vitest run --maxWorkers=10
if ($LASTEXITCODE -ne 0) { throw 'shared vitest failed' }

pnpm --filter @js/server exec vitest run --maxWorkers=10
if ($LASTEXITCODE -ne 0) { throw 'server vitest failed' }

pnpm --filter @js/client exec vitest run --maxWorkers=10
if ($LASTEXITCODE -ne 0) { throw 'client vitest failed' }
```

失败处理纪律：
- **先看失败的是不是 `CC-01`~`CC-05` 已批准契约变更覆盖的旧测试**：是 → 按 §2 铁律 3 更新对应断言并加契约变更注释；不是 → **不允许修改旧断言放行**，回到对应任务卡定位是实现漏了还是合并时丢了代码，修实现；
- 若失败是超时抖动（`vitest.config.ts` 已配 `testTimeout: 30_000, hookTimeout: 30_000`），**先单独串行重跑该测试文件确认可复现**，确属 flaky 要在报告中记录文件名与次数，不得直接跳过整个测试文件。

**7.4 WebView CSS 兼容硬门、语音资源清单校验与美术导入器测试**

```powershell
pnpm --filter @js/client run check:webview-css
if ($LASTEXITCODE -ne 0) { throw 'check:webview-css failed' }

pnpm --filter @js/client run assets:validate-voice
if ($LASTEXITCODE -ne 0) { throw 'assets:validate-voice failed' }

pnpm art:test
if ($LASTEXITCODE -ne 0) { throw 'art:test failed' }
```

**78 VO 额外硬核对**（配合 `assets:validate-voice` 通过后再人工抽查）：
- 确认 `apps/client/src/audio/voice-cues.json` 中首批 12 名武将共 **48 条** cue 文件（12 人 × 普攻/大招/受击或对应动作，具体 4 条/人以 `T7-E78` 定稿的 `HERO_VO_LINES` 表为准）**每一个对应的 MP3 文件都真实存在于 `apps/client/public/assets/audio/voice_v2/` 目录**且非 0 字节（可跑一行 PowerShell 检查：`Get-ChildItem apps/client/public/assets/audio/voice_v2/*.mp3 | Measure-Object` 文件数与清单一致）；
- 确认 **48 个 MP3 均由真人感中文 TTS（`text_to_audio_plus`）合成后转码**，无任何用正弦波/蜂鸣/静音伪造的音频（抽查播放 2~3 个 MP3 试听确认是清晰人声普通话台词）；
- 确认 `packages/shared` 或客户端 `assets:validate-voice` 的路径正则 `/^audio\/voice_v2\/[a-z0-9][a-z0-9/_-]*\.mp3$/` 全部满足（`assetPath` 不以 `/assets/` 开头）。

**7.5 PG16 真实数据库双方言集成验证**

本项目默认单测使用 SQLite（`DB_DIALECT=sqlite`），上线主开发库使用 PG16（Docker 容器 `js-next-p6-postgres-1`，端口 `55432`）。所有 22 张新表采用 `ensureWave7ModuleSchema` 运行时幂等 DDL（不依赖 drizzle journal），**必须在 PG16 上真实建表并跑通写链路**，确认 `${big}` 在 PG 下解析为 `BIGINT`、SQLite 下为整数，Drizzle 查询与 `?` 参数绑定 SQL 在 PG 方言下均正常。

**步骤 A：启动并确认 PG16 容器健康**

```powershell
docker ps --filter "name=js-next-p6-postgres-1" --format "{{.Names}} {{.Status}} {{.Ports}}"
# 若未运行则启动（不删除数据卷）
docker start js-next-p6-postgres-1
```

**步骤 B：准备独立 PG 测试库（强烈建议新建专用库，不污染现有开发档数据）**

> 密码安全规则：PG 密码存放于本机私有说明 `LOCAL_NOTES.md`（严禁把真实密码写入本文档、git 提交或任何会提交的文件）。下面用环境变量占位读取。

```powershell
# 先阅读 js-next 或上级目录的 LOCAL_NOTES.md 获取本机 PG 密码（人工或私有脚本读取，勿打印密码到日志）
$PgPass = Read-Host -Prompt '请输入 js-next PG16 数据库密码（输入不回显或仅本机终端使用）' -AsSecureString
# 或直接在本会话临时设置明文变量（用完即清，不写入文件）：
# $PgPassPlain = '<从 LOCAL_NOTES.md 读取的本机密码>'
$PgPassPlain = [Runtime.InteropServices.Marshal]::PtrToStringAuto([Runtime.InteropServices.Marshal]::SecureStringToBSTR($PgPass))

# 在容器内创建独立测试数据库 jsnext_p7_close_test（若已存在则忽略报错）
docker exec -e PGPASSWORD=$PgPassPlain js-next-p6-postgres-1 psql -U postgres -c "SELECT 1 FROM pg_database WHERE datname='jsnext_p7_close_test'" | Out-String | Out-Null
docker exec -e PGPASSWORD=$PgPassPlain js-next-p6-postgres-1 psql -U postgres -c "CREATE DATABASE jsnext_p7_close_test" 2>$null

$testDbUrl = "postgresql://postgres:$PgPassPlain@127.0.0.1:55432/jsnext_p7_close_test"
```

> 若容器内 PG 用户名不是 `postgres`（例如 `jsnext`），用 `docker exec js-next-p6-postgres-1 env | Select-String 'POSTGRES_USER|POSTGRES_DB'` 查看容器自身的初始化环境变量确认用户名与库名（该命令只查用户名，不要打印到公开报告里）。

**步骤 C：运行仓库自带的 PG16 实连集成测试**

`apps/server/src/__tests__/postgres.integration.test.ts`（L1–43 实证）通过环境变量 `TEST_DATABASE_URL` 驱动（不设置该变量时自动 `describe.skipIf` 跳过），文件内部自动设 `process.env.DB_DIALECT = 'postgres'` 并 `buildApp({ dialect: 'postgres', databaseUrl: PG_URL, ... })`：

```powershell
$env:TEST_DATABASE_URL = $testDbUrl
# 如有本地 redis 在 56379 可设，不设则验证 disabled 分支：
# $env:TEST_REDIS_URL = 'redis://127.0.0.1:56379/0'
pnpm --filter @js/server exec vitest run src/__tests__/postgres.integration.test.ts --maxWorkers=1
if ($LASTEXITCODE -ne 0) { throw 'PG16 integration test failed' }
Remove-Item Env:TEST_DATABASE_URL -ErrorAction SilentlyContinue
```

**步骤 D：阶段 7 新增模块在 PG16 方言下的专项冒烟（新增一个测试文件，跑完即提交作为长期回归）**

新建 `apps/server/src/__tests__/wave7-pg-dialect.test.ts`（仿照 `postgres.integration.test.ts` 的「先设 `process.env.DB_DIALECT = 'postgres'` 再动态 import `../app.js` / `../db/client.js`」模式，避免静态 import 提前锁定 schema.ts 方言），覆盖以下最小核心断言：

1. 未设置 `TEST_DATABASE_URL` 时 `describe.skipIf(true)` 跳过（保证本地默认 SQLite 测试不失败）；
2. 设置后 `buildApp({ dialect: 'postgres', databaseUrl: process.env.TEST_DATABASE_URL, ... })` 成功启动（同时证明所有新路由插件在 PG 方言下注册无冲突）；
3. 在 app 的 `app.context.db` 上逐个调用各模块 `ensureWave7...Schema(db)`，然后用 `pg` 客户端查询 `information_schema.tables WHERE table_schema='public' AND (table_name LIKE 'wave7_%' OR table_name LIKE 'player_formation_core_%')`，断言查到的**阶段 7 新表恰好覆盖 §1.3 全部 22 张表**（74 防沉迷表注意：`ensureWave7AntiAddictionSchema` 在开关关闭时可能不建表 —— 本测试里先显式调用各 `build...Statements` / `ensure` 函数测试 DDL 在 PG 能执行，再核对 22 张表均已真实存在于 PG，开关运行行为与 DDL 可执行性分开测）；
4. 至少抽查 4 个跨方言高风险模块在 PG 上的真实 service 事务写入与回滚：
   - 01 冷却写入与读取；
   - 59 押注幂等提交（验证 `queryCraftBetRaw` 中 `?` 参数经 `buildParameterizedSql` 转 `$1/$2` 后在 PG 正常执行，且 `?` 不会漏转成字面问号）；
   - 06 阵核初始化发棋子与订单唯一键幂等；
   - 71 俱乐部团购领奖防重（第二次领取同档位被主键唯一约束拦截）；
5. 测试结束在 `afterAll` 关闭 `app.close()` 并 `delete process.env.DB_DIALECT`。

运行方式：

```powershell
$env:TEST_DATABASE_URL = $testDbUrl
pnpm --filter @js/server exec vitest run src/__tests__/wave7-pg-dialect.test.ts --maxWorkers=1
if ($LASTEXITCODE -ne 0) { throw 'wave7 PG dialect smoke failed' }
Remove-Item Env:TEST_DATABASE_URL -ErrorAction SilentlyContinue
```

（测试完成后如想清理测试库，可执行 `docker exec ... psql -U postgres -c "DROP DATABASE jsnext_p7_close_test"`，确认名字绝对是 `jsnext_p7_close_test` 再删，**绝不删默认开发库**！）

---

#### 8. MuMu 真机 16 项验收（全部在真实客户端上操作验证，不接受只跑接口测试代替）

**8.1 真机启动前置**

| 项目 | 精确要求 |
|---|---|
| 模拟器与连接 | MuMu，ADB 地址 `127.0.0.1:16448`（连接前先 `adb connect 127.0.0.1:16448` 并 `adb devices` 确认在线） |
| 测试包名 | **`com.jiangshen.game`**（**严禁启动/卸载/清数据 `com.gmarksoft.JiangShen`**，那是线上正式包） |
| 联调启动脚本 | `E:\google\workspace\js\start-dev-mumu.ps1`（或在集成 worktree 内按该脚本启动 server 指向集成 worktree 并热更/安装 MuMu 客户端） |
| 证据目录 | 在仓库外建目录 `E:\google\workspace\js\art-phase7-d01\phase7-evidence\`（或在集成 worktree 内 `.gitignore` 的目录，提交报告中只写路径，不把大量截图/录屏二进制塞进 git 仓） |
| 测试账号准备 | 准备主测试号 A（建议 Lv.90+，解锁全部玩法；**建议战力适中或准备专用切磋对手号 B**，保证 62/57 切磋能打）与低等级小号 B（用于验证 Lv.20/30/40/41/80 门槛提示） |

**8.2 16 项真机逐项 DoD 总表（16/16 全部 PASS 才允许进入 §9 勾选文档状态）**

| # | 玩法编号 / 名称（任务卡） | 真机操作步骤（要点） | 核心通过判据（缺一不可） | 证据命名示例 |
|---|---|---|---|---|
| 1 | **01 战斗冷却**（`T7-A1`） | 进入主线/副本连续挑战触发失败冷却（或按 `wave7-cooldowns.json` 配置的触发场景），查看主界面/副本入口冷却倒计时提示；对可元宝清除的项点击「元宝清除」；对 `gold_consume=0` 的项确认不显示元宝清除或按钮禁用 | ① 冷却中再次挑战被拦截并显示剩余秒数中文提示；② 元宝清除扣元宝精确（只扣一次，重复点不重复扣）、清除后立即可挑战；③ 不可元宝清除的项无法花元宝绕过；④ 时钟推进后自然解除冷却 | `01-cooldown-banner.png`、`01-cooldown-clear.mp4` |
| 2 | **06 洛书阵核**（`T7-B1`） | 打开玩法抽屉点击「洛书阵核」菜单按钮打开「洛书·阵核」弹窗，查看首次初始化发放棋子与奖励，拖动/摆放棋子上 4×4 棋盘（测试主位/辅位摆放、旋转），执行升级与突破/分解/凝练 | ① 「洛书·阵核」与旧「洛书阵容预设」入口分开、互不串数据；② 棋子形状旋转与占格校验正确（重叠/越界禁止落子），全部落在主阵位格的棋子有 1.25 倍主位共鸣标识；③ 升级同步更新 `formations.luoshu_level`，战斗属性加成在 PVE 属性面板/战报中生效；④ 元宝/材料扣费与幂等防连点正常；⑤ 保存战报前旧「洛书阵容预设」功能完全正常 | `06-core-board.png`、`06-core-battle-bonus.mp4` |
| 3 | **41 木人桩挑战**（`T7-A2`） | 菜单「木人机关/木人桩」入口（需 Lv.30）进入面板，进行普通挑战与快速挑战，查看当日最佳战绩榜、领奖与 20:00 日结规则文案 | ① Lv.29 小号点击显示 Lv.30 解锁提示，Lv.30 正常进入；② 战斗按原版木人机制进行，结算展示战绩与是否升层，符合失败/领奖/重开状态分支（对应 `texts 20641` 等提示）；③ 快速挑战未满足条件时提示「无法进行快速挑战」，满足时直接展示结算奖励；④ 日榜仅展示真实成绩，不出现负数/刷榜 | `41-wood-war-panel.png`、`41-wood-war-fight.mp4` |
| 4 | **42 打坐冥想**（`T7-A3`） | 主城界面寻找冥想气泡/菜单冥想入口（Lv.1 可见），进入冥想状态，挂机观察气泡冒泡与累计时间，执行结束/领取冥想经验；用 VIP<2 与 VIP≥2 两个号（或用服务端可测时间参数辅助验证）核对时长上限规则 | ① 主城气泡按原版节奏出现（开始门槛 120s 无操作/或按 `T7-A3` 定稿规则、冒泡 60s 间隔）且不遮挡主城关键按钮；② 领取经验真实加到主公经验并触发升级检查，不发放假货币；③ VIP<2（8h）与 VIP≥2（24h）计时规则按种子 `rules` 生效；④ 切后台再回来自动按服务端时间戳差值结算、不丢时长也不双倍计算 | `42-meditation-bubble.png`、`42-meditation-claim.png` |
| 5 | **57 团队争霸积分**（`T7-D2`） | 进入 WP13「团战争霸」（`cross` 页签内团队争霸区块）执行一次攻城/攻击指令（消耗指令次数），查看 `TeamfightPointsCard` 积分、积分变动流水与赛季排名奖励预览 | ① 攻击指令发出后按 `teamfight_points`（18 项真值 `type`）中对应事件**真实发放积分**（不再是 0），玩家积分与积分流水（`wave7_teamfight_point_logs`）同时增加且 action_key 幂等（同请求重发不重复加分）；② 个人周积分榜按 `points DESC` 排序展示；③ 赛季排名奖励配置（`teamfight_bonuses` 52 行）预览中文正常显示，不发称号伪造项 | `57-teamfight-points.png`、`57-teamfight-points-flow.mp4` |
| 6 | **58 旧商店收口（天梯密店与神赐产出）**（`T7-D2`） | 进入天梯 `ladder` 页签点击「天梯密店」（或菜单兜底「天梯密店」按钮），查看 `shopType=2` 商品列表（5 行）并购买 1 件可负担商品；同时查看「竞猜押注商店」页签（`shopType=1`）商品展示 | ① `simple_shop_items` 中 `shop_type=2` 的 5 行商品完整显示（价格、货币中文名、限购/等级提示按配置）；② 购买扣对应货币发对应道具，`wave7_shop_purchase_orders` 幂等防重（同请求双击只扣一次）；③ 天梯战斗胜利/失败按 `ladderGiftIncome` 真实产出 `ladder_gift` 神赐（胜 50/败 15），与货币明细一致（`CC-05`） | `58-ladder-shop.png`、`58-ladder-shop-buy.mp4` |
| 7 | **59 跨服争霸竞猜（武道会押注）与助威领奖**（`T7-D3`） | 用 Lv.40 号点击「武道会押注」验证门槛，再用 Lv.41 号从「跨服争霸赛 & 助威」面板入口卡或菜单「武道会押注」按钮进入弹窗；完成至少 1 题手动押注（测「最多选取四个」「顺位拖拽/选择」校验），浏览押注商店与「赛况与战报」；用 `WAVE7_BET_CLOCK_OFFSET_MS` 在**测试服务端**平移时间验证封盘后自动代选、赛季结算、排名礼包领取与积分商店消费；同时检查助威区块文案 | ① Lv.40 显示 Lv.41 解锁提示且提交禁用，Lv.41 正常押注；② 5 个正式轮次（`betIds=[1,4,5,6,8]`）时间窗口准确（第 1 轮 24h、第 2~5 轮 21:00~次日 17:00 共 20h），非窗口期不可提交；③ 排序题「最多选取四个」超额选择弹中文 toast 拦截；④ OPEN 状态下**抓包响应不含正确答案**（`correctChoice`/`myPoint` 为 null），封盘结算后正确揭示答案与得分（满分 16 分题一、`betId=8` 押对 5 分）；⑤ 从未参与玩家不被代选不上榜；至少手动提交过 1 题的玩家逾期缺题被系统自动代选（`is_auto=1`）；⑥ 结算后押注积分入账 `craft_bet_point`（`treasure_type=79`）且可在押注商店用 1000 积分换 20,000 铜钱（扣积分发铜钱精确、余额不足中文提示）；⑦ 排名前 15 名可领取指定等级符石（如 5 级符石 `param0=45` 在符石背包中**精确为该模板等级**，不是随机低级符石）与金钻且不可重复领；⑧ 助威区块 `bonusRate` 不再错误显示成「加成 +200000%」，改为按 `texts 20740`「{0}万钱币」显示（如 `bonus=20000` 显示「2万钱币」），助威成功/已开始提示用 `20738`/`20739`；助威奖励在支持回合结束后可正确结算并领取（胜发 `moneyBonus` 铜钱+`diamondBonus` 金钻，负不发），同 `support_id` 不可重复领 | `59-bet-open.png`、`59-bet-submit-guard.mp4`、`59-bet-settle-gift.png`、`59-support-bonus-fix.png` |
| 8 | **62 校场夺帅（Draft 公平选将）**（`T7-D1`） | 两个测试号 A、B 同时在线，从 WP15 社交面板「预设对决」页签切到「Draft / 校场夺帅」二级页签，发起邀请，B 收到全局邀请弹窗并接受，双方完成 81 将池轮流选将/选阵/摆位与战斗 | ① A 发起后 B 客户端弹出 `<DraftInvitePopupHost />` 邀请弹窗，接受后双方进入对局；② 选将池为 81 名公平武将池，已选将不可被对手重复选（池占用标记实时同步），倒计超时按规则处理；③ 双方布阵完成后使用模拟器战报真实结算，结果页「观看回放」可打开回放；④ 任意一方断线/超时按超时规则处理不卡死会话；⑤ 原有 `ClassicPresetTab`（经典预设对决）全部测试与手动操作正常（`PresetTab` 包装未破坏旧功能） | `62-draft-lobby.png`、`62-draft-pick-fight.mp4` |
| 9 | **63 好友详情/装备/成就查看（Inspect）**（`T7-C2`） | 在好友列表（`FriendsSection` / `FriendCardView`）或排行榜点击好友头像/「查看详情」按钮，打开 `<InspectPlayerModal />`，切换 5 个页签查看武将、装备、成就、星灵/阵核、灵兽等详情 | ① 弹窗成功打开，展示的是**被查看目标玩家 B 的真实数据**（不是查看者自己的面板缓存）；② 5 个页签都能正常加载对应数据（配置名称、星级、符文模板名、星灵节点名等从 `wave7-inspect-lookup.json` 正确解析中文名，不显示裸数字 ID）；③ 只能看不能改（不显示「卸下/分解/出售」等写操作按钮，或点击不写对方数据）；④ 查看对方符石/装备时不泄露不属于公开面的内部字段 | `63-inspect-tabs.png` |
| 10 | **70 全服战报管理与 URL 回放**（`T7-C1`） | 在 WP15 社交面板战报 `ReportsTab` 中找到管理区（`ReportManagerSection`），测试「收藏（满 5 条上限与取消收藏）」「分享」「复制回放链接」「观看回放」；在世界/频道聊天中查看战报卡片（`ChatBattleReportCard`），点击卡片观看；在 PC/手机浏览器（或 WebView 内新开）直接打开分享的 `/battle/<id>?token=...` 免登录 URL | ① 战报管理收藏上限 5 条生效，满 5 条再收藏给出提示且可取消收藏腾位；② 分享到聊天频道的消息附带战报卡片关联（`wave7_battle_report_chat_cards`），好友在聊天里点击卡片能直接播放战斗回放（复用 `openReportReplay` / `SpectateBattleOverlay`）；③ `/battle/<id>?token=<shareToken>` **未登录/免登录状态直接打开就能看到对应战斗回放**，数据脱敏无内部敏感字段；④ 伪造/篡改 `token` 或无效 `reportId` 返回友好「战报不存在或分享已失效」中文提示而非白屏；⑤ 原 `listReports` / 重复收藏幂等契约全部回归通过 | `70-report-manager.png`、`70-url-public-replay.mp4` |
| 11 | **71 俱乐部（团购福利会）**（`T7-E71`） | 菜单「小秘书 / 俱乐部入口」或直接点 `Wave7HubDockButtons` 的「俱乐部/福利会」按钮打开 `<ClubWelfareModal />`；查看 7 类 `grouponType` 档位列表、全服进度条、个人条件文案、旁观共享档与普通档区分，满足条件时点击领取 | ① 面板展示新版 `groupon_new_templates`（40 档，`activeEdition='new'`），按 `grouponType` 1..7 分组/分卡正确；② 类型 5（灵兽）档位条件展示的是灵兽名称（角龙/蟠龙/应龙）与「已拥有」口径（按 `tier >= self_need_num`），不是把 3/4/5 当作「需要 3 只灵兽」的错误数量；③ 类型 6/7 跳转/提示对应「灵气树（灵泉）」「商铺（钱庄）」扩容；④ `spectator=true` 旁观共享档在全服达标即可领（不要求个人 VIP/拥有条件），`spectator=false` 普通档必须全服达标 **且** 个人门槛达标才可领；⑤ 领取后对应 10 种奖励类型（`4` 铜钱、`5` 灵气、`6` 战魂、`9` 仙果、`10` 强化石、`30` 铭石、`50/51/52` 龙珠、`65` 建材）真实入账，按钮变为「已领取」，重登游戏再进仍为已领取，刷新/导入旧备份不能重领 | `71-club-groupon-list.png`、`71-club-groupon-claim.mp4` |
| 12 | **72 点将台**（`T7-E72`） | 菜单兜底区点击「点将台」按钮打开 `<DianJiangTaiModal />`，查看「神将录」「将星录」「名将录」三卡红点与等级状态；用小号验证 Lv.30 以下锁定提示、Lv.30~79 卡 0/1 可跳、卡 2 Lv.80 锁定与 Lv.80 后「敬请期待」行为 | ① 三卡文案准确（卡 0「神将录」→ WP8 `'general-book'`、卡 1「将星录」→ WP8 `'general-upgrades'`（**不是 `'general-star'` 将星挑战标签**））；② Lv.30 以下卡 0/1 显示 Lv.30 解锁提示且不跳转到锁定页；③ Lv.30 后点卡 0/1 直接打开成长面板对应子页签（页面无锁可正常操作）；④ 卡 2 在 Lv.80 以下显示 Lv.80 解锁提示，达到 Lv.80 后点击提示「敬请期待」不跳转死路；⑤ 卡 1 红点/角标数值等于将星挑战今日剩余次数 `max(0, dailyLimit - dailyUsed)` | `72-dianjiangtai-cards.png`、`72-dianjiangtai-jump.mp4` |
| 13 | **73 小秘书**（`T7-E73`） | 菜单或入口点击「小秘书」打开 `<SecretaryModal />`，观察 3 行图标横滑列表，测试左翻/右翻按钮步长、未解锁条目隐藏、点击多个条目跳转 | ① 按 `RESOURCE` / `PLAY` / `ELSE` 三类分 3 行渲染，过滤后条数与解锁等级正确（未解锁条目不出现在该行 `getBtnCount` 计数中）；② 每行图标间距/尺寸不重叠不溢出裁剪视口（参考步距 79、视口宽 630 比例自适应），左翻在 `btnIdx=0` 时不可用或不动，右翻在剩余不足 8 个时禁止继续右翻露出大片空白；③ 点击小秘书内任意已解锁图标，直接跳转到对应玩法面板（武将/装备/试炼/社交等真实目标弹窗打开，不是提示「未开发」）；④ 高亮推荐标记（争霸/战术/每日排行项）正常显示 | `73-secretary-3rows.png`、`73-secretary-jump.mp4` |
| 14 | **74 防沉迷**（`T7-E74`） | **第一步（默认关闭态验收）**：不传 `ANTI_ADDICTION_ENABLED`（或设为 `false`）启动服务端，进游戏玩 3 分钟并查看网络请求/数据库；**第二步（开启态测试）**：测试服务端设置 `ANTI_ADDICTION_ENABLED=true` 与 `ANTI_ADDICTION_MODE=minor`（服务端 `resolveAntiAddictionMode` 读取的环境变量名 `ANTI_ADDICTION_MODE`，已在 `T7-E74` §5 源码中核实；仅用于测试开启态验证），重启服务端后登录测试 | ① **默认关闭态**：客户端 `<AntiAddictionHost />` 完全不渲染弹窗、不发任何 `/anti-addiction/heartbeat` 请求，服务端调用状态接口秒回关闭状态且不创建/写入任何行（数据库 `wave7_anti_addiction_daily` 无新增行），玩家游戏完全不受干扰；② **开启态**：客户端每间隔按规则发心跳，`active_seconds` 服务端按差值（单次最多计 60 秒）累计并切日；修改请求伪造一次跳 10 万秒被拒绝只计最多 60 秒；累计满 1h 弹出 `20004`「您累计在线时间已满1小时。」提醒，满疲劳时长弹出 `20005`（含 `50％` 文案）并锁定强制休息界面，刷新页面重登**仍处于锁定状态**（持久化在服务端）；③ 宵禁时段（22:00~次日 08:00）`minor` 模式弹出 `21660` 宵禁提示，`08:00` 后自动解除 `CURFEW` 锁；④ 实名/认证跳转链接若不是 `https://` 开头则不打开空白页而提示未配置 | `74-disabled-zero-sideeffect.png`、`74-enabled-lock-screen.png` |
| 15 | **78 核心武将 VO 语音**（`T7-E78`） | 在测试战斗中派上至少 4 名已录 VO 的武将（关羽 `hero_gen_67`、赵云 `hero_gen_69`、貂蝉 `hero_gen_99`、明月仙子 `hero_gen_211` 等，必须包含主角云策或吕布做交叉比对），打开游戏音效/语音音量，观察普攻、大招技能释放时的配音 | ① 关羽释放大招时播放关羽的性格化中文台词 MP3，**不串到赵云或通用男声**（关闭画面盲听或通过日志校验当前播放 cueId 与武将 `heroId`+`skillId` 匹配）；② 普攻与大招触发各自对应的语音，不因一次动作匹配多条 binding 而叠音重影（音量正常不爆音）；③ 未配语音的其余武将战斗时不报错、静音回退正常；④ `assets:validate-voice` 校验通过，客户端控制台无音频 404 加载失败日志 | `78-vo-battle-voice.mp4`（带声音录屏） |
| 16 | **D-01 三阶立绘差异化与 Live2D `webgl-rig-v2`**（`T7-ED01`） | 按 `T7-ED01` §9 表 1~7 项完整执行：在武将展示台 `HeroStagePanel` 切静态立绘模式查看 12 个白名单武将三阶立绘切换；切 Live2D 形态查看 4 个 Live2D 武将动态效果与鼠标跟随；快速来回切形态测试销毁与降级 | ① 12 个白名单武将 `_t1/_t2/_t3` 三张图 SHA-256 互异且通过像素硬门，肉眼造型/服装/姿态明显不同（不是同图换背景）；② 4 个 Live2D 白名单武将展示 `webgl-rig-v2` 分层动态效果（呼吸、发丝/衣袖柔性摆动、**眼部独立眨眼**、嘴部微动、指针视差），**非整张图刚性晃动**；③ 其余未配 Live2D 的武将自然降级静态立绘无报错；④ 形态来回切换无叠影残留、无白屏无 WebGL 上下文泄漏报错 | `d01-tier123-diff.png`、`d01-webgl-rig-v2.mp4` |

**证据留存与验收记录要求**：

1. 每一项验收完成后，在 `phase7-evidence/ACCEPTANCE-RECORD.md`（仓库外目录）写一行：`序号 | 玩法编号 | 测试账号等级/昵称 | 结果(PASS/FAIL) | 证据文件名 | 验收人/时间`；
2. 若 16 项中出现任何一项 FAIL：先在 `feat/phase-7-integration` 分支修复对应代码 → 重新跑受影响模块的单测与三包 `tsc` → 再对该项及关联项重新做 MuMu 真机复验，直到 16/16 PASS。**严禁 FAIL 状态下进入下一步打勾。**
3. 特别注意真机热更缓存：更新完 `hero-visual-index.generated.json` 或前端代码后，若 MuMu 中仍显示旧立绘/旧代码，重启客户端进程或清除 `com.jiangshen.game` 的应用缓存后重进再截图，确认看到的是新包效果（不要清错成 `com.gmarksoft.JiangShen` 的数据！）。

---

#### 9. 文档状态更新（按文件真实格式精确修改，不篡改原描述）

> **只在 §8 的 MuMu 16 项全部 PASS 且 §7 全部门禁通过后执行本节。** 两处目标文件都在 `js-next/docs/` 下，已在开工前读取过真实内容，格式如下：

##### 9.1 `docs/REMAINING-PARITY-AND-BACKLOG.md`（原格式为普通 bullet `- **编号 ...**`，**不是** `- [ ]`）

- **（A）§三 延期项表格中的 57/58 与 78 行**（原文件 L47–48 附近，行首为 `| 57 / 58 |` 和 `| 78 |`）：
  将这两行的最后一列（「归属阶段」或对应状态列）在保留原意基础上更新为「已在阶段 7 落地（`T7-D2` / `T7-D3` / `T7-E78`）」，若「处理结论」列写有「当前保留只读/零发奖」「需外部录制」等过期状态描述，将状态措辞更新为「已接入真实积分发奖/押注商店/竞猜结算」与「已录制 12 名核心武将 48 条中文 VO 并接入 `voice-cues.json`」，保留原说明作为历史背景。改前先 Read 该行确认列索引，保证 Markdown 表格 `|` 竖线列数不变（仍是 4 列，不串列！）。
- **（B）`### 阶段 7（v1.2+ 远期外围、低频机制与按需合规 · 12 项）` 小节**（原文件 L84–96 附近）：
  保持原标题和 12 条 `- **01 ...**` ~ `- **74 ...**` 原文一字不改，在 `74 防沉迷系统` 那一行下方紧接着追加一段阶段 7 完成登记块（模板如下，日期填实际验收完成日期，`YYYY-MM-DD`）：

```markdown

> **阶段 7 落地状态（YYYY-MM-DD MuMu 真机 16/16 项验收 PASS）**：本阶段 12 项已全部落地并完成双栈测试与真机验收。
> - 12 项对应任务卡与详细验收步骤见 [`plans/PHASE-7-TASK-LIST.md`](./plans/PHASE-7-TASK-LIST.md)：`01 → T7-A1`、`06 → T7-B1`、`41 → T7-A2`、`42 → T7-A3`、`59 → T7-D3`、`62 → T7-D1`、`63 → T7-C2`、`70 → T7-C1`、`71 → T7-E71`、`72 → T7-E72`、`73 → T7-E73`、`74 → T7-E74`。
> - 同阶段补充项（见 `docs/ROADMAP.md` §四）：`57/58 → T7-D2`（含 `59` 联动与 `CC-03` 助威文案纠偏、`CC-05` 神赐产出）、`78 语音 → T7-E78`（`CC-02` 非空生产目录）、`D-01 视听专项 → T7-ED01`（三阶立绘差异化 + `webgl-rig-v2` Live2D 运行时扩展，严格按 SPEC D-01 白名单落地首批样板）。
> - 6C 外部触发接缝状态：<按 §2.1 实际情况二选一填写：「已与 6C 完成 monster_help 冷却接缝接线」或「6C 尚未合入主干，01 已提供 triggerExternalWave7Cooldown 外部触发能力，待 6C 合入后对接（不影响 01 本身功能）」>。
```

（用 PowerShell 编辑或 Python 脚本按锚点行 `'### 阶段 7（'` 定位、找到其下的 `74 防沉迷系统` 那一行，在下一行插入上述块，比手工滚动鼠标精确可靠。插入前把文件先备份一份到 `%TEMP%\REMAINING-PARITY-AND-BACKLOG.before-phase7.md`，改后用 `git diff docs/REMAINING-PARITY-AND-BACKLOG.md` 肉眼核对只改了预期行。）

##### 9.2 `docs/ROADMAP.md`（§四 L57–60，真实是 `- [ ]` 复选框）

原文件 `## 四、阶段 7：v1.2+ 远期外围体验与专项升级` 下两条真实原文为：

```markdown
- [ ] **视听专项升级**：78 外部录制核心武将 VO 并接入 `voice-cues.json`；按需推进 D-01 三阶独立形态立绘差异化与 Live2D 运行时扩展。
- [ ] **远期低频外围与按需合规**：01 战斗冷却细化、06 洛书阵核（待确认服务端数据）、41 木人桩、42 打坐冥想、57/58 组队战积分与跨服竞猜、62 公平选将切磋、63 好友详情侦察、70 全服战报管理、71 俱乐部、72 点将台、73 小秘书、74 防沉迷合规开关。
```

将这两行的 `- [ ]` 改为 `- [x]`（**只改方括号中的空格和必要的过期括注**，保留原文字说明，把 `06 洛书阵核（待确认服务端数据）` 中的过期括注更新为 `06 洛书阵核（已在 T7-B1 定案落地）`，并在行尾加上任务单引用链接）：

```markdown
- [x] **视听专项升级**：78 外部录制核心武将 VO 并接入 `voice-cues.json`；按需推进 D-01 三阶独立形态立绘差异化与 Live2D 运行时扩展。（已于 YYYY-MM-DD 完成首批落地验收，详见 [`plans/PHASE-7-TASK-LIST.md`](./plans/PHASE-7-TASK-LIST.md) `T7-E78` / `T7-ED01`）
- [x] **远期低频外围与按需合规**：01 战斗冷却细化、06 洛书阵核（已在 T7-B1 定案落地）、41 木人桩、42 打坐冥想、57/58 组队战积分与跨服竞猜、62 公平选将切磋、63 好友详情侦察、70 全服战报管理、71 俱乐部、72 点将台、73 小秘书、74 防沉迷合规开关。（已于 YYYY-MM-DD 完成落地验收，详见 [`plans/PHASE-7-TASK-LIST.md`](./plans/PHASE-7-TASK-LIST.md)）
```

（若 `docs/art/ART_SEMI_AUTO_REFINEMENT_SPEC.md` 中有对应的 P1/P2 阶段进度状态列且团队要求同步，可在对应行备注「P1 琼霄样板等 4 将 `webgl-rig-v2` 运行时与首批 12 将三阶立绘已在阶段 7 完成落地」，不改 D-01~D-08 裁决原文。）

##### 9.3 提交文档与收口代码

在集成 worktree 中：

```powershell
Set-Location 'E:\google\workspace\js\worktrees\phase-7-integration'
# 核对改动文件清单，确保没有临时调试脚本、没有 LOCAL_NOTES 密码文件、没有 node_modules 或临时打包大目录混入
git status --short
# 确认 docs/plans 下原有的 7 个文件一个没少、没被误删：
Get-ChildItem docs/plans/*.md | Select-Object -ExpandProperty Name

git add -A
git status --short
git commit -m "feat(phase-7): complete phase-7 integration, gates, PG16 and MuMu acceptance"

# 若 main 在我们施工期间又有新提交，先拉取并把最新 main 合入集成分支再验一遍冒烟
git fetch origin 2>$null
git log --oneline -1 main
```

---

#### 10. 合回 `main`、清理 worktree 与最终交付 Checklist

**10.1 合回 `main`（在主工作区执行，先确认主工作区干净）**

```powershell
Set-Location 'E:\google\workspace\js\js-next'
git status --short
if ($LASTEXITCODE -ne 0) { throw 'git status failed' }

# 若主工作区存在未提交的用户改动：不要强切分支或 stash 丢弃！停下来保留主工作区原样，报告用户/项目负责人当前集成成果已在 feat/phase-7-integration 分支就绪。
git checkout main
if ($LASTEXITCODE -ne 0) { throw 'checkout main failed' }

# --no-ff 保留清晰的阶段 7 合并节点；由于主工作区干净，若本地 main 就是集成起点则不会产生冲突
git merge --no-ff feat/phase-7-integration -m "merge: Phase 7 complete (12 backlog items + 57/58/59/78 VO/D-01)"
if ($LASTEXITCODE -ne 0) { throw 'merge to main failed' }

# 在 main 上做最终 60 秒冒烟（确保合并结果本身可直接构建）
pnpm install --frozen-lockfile
pnpm --filter @js/shared build
pnpm typecheck
```

（`pnpm typecheck` 在根 `package.json` 中存在：`turbo run typecheck`，可一次性跑三包类型检查。若个别共享包在 turbo 中无 typecheck 脚本导致 turbo 报错，改用 §7.2 的三条 `pnpm --filter ... typecheck` 逐包执行即可。）

**10.2 worktree 清理（合回 `main` 成功后再执行，分支保留备查）**

```powershell
# 只移除已完全合入 main 的阶段 7 worktree（不删除分支引用，不碰 wave-6c 或主 worktree）
$wtList = @('phase-7a','phase-7b','phase-7c','phase-7d','phase-7e1','phase-7e2','phase-7e3','phase-7-integration')
foreach ($w in $wtList) {
  $p = "E:\google\workspace\js\worktrees\$w"
  if (Test-Path $p) {
    git -C 'E:\google\workspace\js\js-next' worktree remove $p
    if ($LASTEXITCODE -ne 0) {
      Write-Host "worktree $p 有未清理文件，保留不强行删除，请人工确认后处理"
    }
  }
}
git -C 'E:\google\workspace\js\js-next' worktree prune
git -C 'E:\google\workspace\js\js-next' worktree list
```

**10.3 最终交付硬 DoD Checklist（逐项打勾确认）**

- [ ] 7 个功能波次分支全部按 §2.2 顺序合入 `feat/phase-7-integration`（或合回 `main`），7 处共享冲突文件均做了并集合并，`git diff main...HEAD` 无意外删减旧功能代码；
- [ ] `apps/server/src/routes/index.ts` 已按 §3.1 表注册全部 **11 个**新增路由插件，`wp15SocialRoutes` 仍只注册一次且含 70 新增 3 个端点，无重复路由、无 `/api/v1` 双层前缀；
- [ ] `HudRoot.tsx` 已挂齐 **6 个**全局浮层宿主（`Wave7aOverlays`、`FormationCoreModalHost`、`Wave7cOverlays`、`Wave7dOverlays`、`Wave7HubOverlays`、`AntiAddictionHost`），`Wave7aOverlays` 外层未包高等级 `FeatureGate` 导致冥想气泡消失；
- [ ] `GameplayMenuDock.tsx` 菜单兜底按钮齐全且无重复项（含 `data-testid="wave7-dock-formation-core"` 恰好一个、`Wave7dDockButtons` 含商店与武道会押注入口、`Wave7HubDockButtons` 含小秘书/点将台/俱乐部三个入口）；
- [ ] `main.tsx` 同时包含公开页 `/battle/<id>` 分流（`PublicBattleReportPage`）与 `import './assets/hero-live2d-webgl-rig-v2';`；
- [ ] 22 张新表中只有 `player_formation_core_pieces` 和 `player_formation_core_state` 纳入存档备份（已接入 `getWave7FormationCoreBackupTables()`），其余 20 张全部在 `BACKUP_TABLE_EXCLUSIONS` 中，`backup-coverage.test.ts` 全绿；
- [ ] 6C 接缝已按 §2.1 实际状态处理并记录（情况 A/B 已接 `monster_help` 外部冷却触发并测试通过；情况 C 已在报告中明确写明遗留说明，未伪造 6C 完成）；
- [ ] `CC-01` ~ `CC-05` 5 处契约变更均只在规定位置修改并带注释，其他旧测试无擅自放宽断言；
- [ ] 三包 `typecheck` 全绿、三包全量 Vitest（`--maxWorkers=10`）全绿、`pnpm --filter @js/client run check:webview-css` 通过、`pnpm --filter @js/client run assets:validate-voice` 通过、`pnpm art:test` 通过；
- [ ] PG16 容器 `js-next-p6-postgres-1` 实连测试通过，`wave7-pg-dialect.test.ts` 验证 22 张新表 DDL 可在 PG 建表且核心写链路（含 59 `?` 参数 SQL 转换）在 PG 正常运行；
- [ ] 78 VO 的 48 个 MP3 全部由真人感中文 TTS 生成、非合成蜂鸣/静音，全部武将绑定无串台；
- [ ] MuMu 真机 **16 项 DoD 全部 PASS**（`com.jiangshen.game` 测试包，`com.gmarksoft.JiangShen` 全程未触碰），截图/录屏与 `ACCEPTANCE-RECORD.md` 已整理到仓库外证据目录；
- [ ] `REMAINING-PARITY-AND-BACKLOG.md`（保持原 bullet 结构追加状态登记块、更新 57/58 与 78 行状态）与 `ROADMAP.md`（L59–60 两条 `- [ ]` 改 `- [x]`）已按实际完成结果更新，`docs/plans/` 原有调研文档（含 `PHASE-7-PREP-06-LUOSHU.md`）完整保留未覆盖；
- [ ] 集成成果已成功合回本地 `main` 且 `main` 上冒烟构建/类型检查通过，本文档与代码一并提交（文档本身在收口早期即可先提交进分支，状态更新按 §9 放在验收后提交）。

---

---

## 附录

> 附录 A 提供**一键生成全部 11 个原版真值种子 JSON** 的自包含 Node 脚本（内嵌经真值解码与 ZigZag/`DataFormat` 交叉核验的种子快照压缩包，零外部依赖），执行 agent 无需手抄任何大段 JSON 或自行写 Protobuf 解码器。
> 附录 B、附录 C 分别汇总正文引用的原版清洗文案与原版协议命令字速查，供核对溯源使用。

---

### 附录 A 一键生成 11 个原版种子 JSON 的离线脚本（`scripts/extract/emit-wave7-seeds.mjs`）

**（1）使用说明**

- 将下方完整代码保存为 `scripts/extract/emit-wave7-seeds.mjs`（在阶段 7 任意分支第一次需要种子时落盘，重复执行幂等覆盖生成同内容，输出格式固定为 `JSON.stringify(obj, null, 2) + '\n'`）。
- 本脚本**只用 Node 内置模块**（`node:zlib` 的 `inflateSync` 解压内嵌 base64 数据，`node:fs` 写文件，`node:path` 拼路径），不需要安装任何 npm 包。
- 三种用法（均已在本机 Node `v22.23.2` 上**实测通过**）：
  1. `node scripts/extract/emit-wave7-seeds.mjs` → 在仓库根生成全部 11 个 `data/tables/seed/wave7-*.json`；
  2. `node scripts/extract/emit-wave7-seeds.mjs --only=wave7-craft-bet.json` → 只生成某一个种子（文件名必须在下方 11 个白名单内，不在则抛错退出码 1，**不会创建输出目录**）；
  3. `node scripts/extract/emit-wave7-seeds.mjs --out-dir=<自定义目录>` → 输出到指定目录（用于测试或核对，不会触碰仓库 `data/tables/seed`）。

**（2）11 个种子清单与条数自检对照表**

| 种子文件名 | 使用任务卡 | 关键内容条数自检 |
| --- | --- | --- |
| `wave7-anti-addiction.json` | `T7-E74`（74 防沉迷） | `adviceRows` 4 条 |
| `wave7-club-groupon.json` | `T7-E71`（71 俱乐部） | `newTemplates` 40 条、`legacyTemplates` 11 条 |
| `wave7-cooldowns.json` | `T7-A1`（01 冷却） | `cooldowns` 6 条、`battleCds` 15 条 |
| `wave7-craft-bet.json` | `T7-D3`（59 竞猜/助威） | `betDefs` 7 条、`betBonusRows` 30 条、`betPointParams` 15 条、`craftSupportBonusRows` 45 条 |
| `wave7-draft-duel.json` | `T7-D1`（62 Draft） | `sourceNote`、`pickCountPerPlayer`=3、`minPlayerLevel`=20、`rewardCopper`=0、`rejectOfflineInvite`=False |
| `wave7-formation-core.json` | `T7-B1`（06 洛书阵核） | `pieces` 10 条、`upgrades` 100 条、`upgradeResources` 18 条 |
| `wave7-inspect-lookup.json` | `T7-C2`（63 Inspect） | `achievements` 14 条 |
| `wave7-meditation.json` | `T7-A3`（42 冥想） | `meditationExps` 110 条 |
| `wave7-simple-shops.json` | `T7-D2`（57/58 商店）与 `T7-D3`（59 押注商店） | `items` 6 条 |
| `wave7-teamfight-points.json` | `T7-D2`（57 积分） | `teamfightPoints` 18 条、`teamfightBonuses` 52 条 |
| `wave7-wood-war.json` | `T7-A2`（41 木人桩） | `templates` 32 条 |

> 注：未列入「关键内容条数」的其他顶层键（如 `rules`、`settings`、`texts`、`board`、`initialization`、`timeouts`、`ladderGiftIncome` 等配置对象）均已完整内嵌在脚本中，生成后由下方自检脚本一起通过 `JSON.parse` 验证。

**（3）完整脚本代码（原样复制保存）**

```javascript
#!/usr/bin/env node
// scripts/extract/emit-wave7-seeds.mjs
// 阶段 7 原版配置种子一键生成脚本（零外部依赖：仅使用 Node 内置 node:zlib / node:fs / node:path / node:url）。
// 内嵌数据由 clean_device（按 C# ProtoMember tag 与 DataFormat 从原始 .bytes 重新解码并交叉核验后的真值）打包压缩而成。
//
// 用法（在仓库根目录执行）：
//   node scripts/extract/emit-wave7-seeds.mjs                            # 生成全部 11 个种子到 data/tables/seed
//   node scripts/extract/emit-wave7-seeds.mjs --only=wave7-cooldowns.json # 只生成指定种子（文件名必须在白名单内）
//   node scripts/extract/emit-wave7-seeds.mjs --out-dir=<目录>             # 输出到自定义目录（用于测试或隔离验证）
import { inflateSync } from 'node:zlib';
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const PAYLOAD_B64 = [
  'eNrtfXtvFMe271exLF3pPpzs7uqqfkQ6RwqE7I1OXgL22VcnB1mD3cDsjGe8Z8ZJOFEkm2BjA7aBEJ7mDYEkPAMEYxuQ9lfZ0/P4K1/h1qO7urqq+sXsve+V',
  'bqJo8FTV+q31W7VWdXVXdc1Xo19UPvedtyr1dvWtyuRkdaJdbdTf/nOrUR9956vRz/1mq0r+NMdGW42Z5oT/UaPtj74z6sCRwfmfuz8v9V8/7z3Z7G1e/XVr',
  'kYCMMxB/sjUC+9dPBK+vBaeOjfyvkbb/Zbs1AgzDgL8jn4h+2r8Dpm0bI8HK1e7Zo79uXeo+uds9soq/9pYWQxnPhCOd9Y3eDxsYr/vdfHf1ZOfVpZH9lVpt',
  'X2Xis4/r/h+wZXtw25Fgfi3Y+O7XraXRsdHK5OfVCX9X44vW6DuffjVanaQkJhr1tl9vYwbdY8+CxV8668v9pYfd9fXu4urISPf46d7m5d6lc1g7Kxv9eozJ',
  'goQstbJ/9Mfu4qnO68vdY7dGRvqP7mKPdNaPBS+/DVbPDX48x2UtUXYwezjY+J6h9y4d6x85hfVSP7Kyztat/sZPXBaKssHJxd7JheDBUnfldPfcL4NzT0dG',
  'Ohs/YXXB3O1g43nvzNXu083Rr/eOjVLfkS5sV9s10mO8u7BvJmaa+/0vCJE1TOFk8OJpZ2MjWLsLwDuGESw+6t673j1328VfOi+OYy3dc9e6T77rv75EeoBa',
  '+evWif7D5531472N152tU925hxi2Ua9VWW+8P0XddPhu7+nD/oPrGBq3YxYHz3/ubl7/yvg6eLSKS/42exhL7q+0qwdmfCaDW/Q2V7G2YP527+zPwbEnTCeT',
  'x5oJ7sUjYeGZX7AXg0cLgwvLOEq6928G6+vB7BZugIxft+Zxc1zc2VhgQsxPzPrg0cvg9U8iB1wezF0kPfTyW9wJnZffYncGx+6ScsH1wf3vOy+uMWdH9ivB',
  'yLn0X1/pbd4PXbB53WS8mQkskJhCbgKLKKw/eP0Ns5cpYQmI02Fna8fUdPvQ6Dvt5oz/9dhoc6bm076e9PdXZmrtHfXKvpqPgweb1fLHouIPG5PEw612pT5Z',
  'aU5iRL/+edj23ytNXPXuR3t2jr/73ns7t+/Z+fFH4zs+enfbBzveYw2JtLbVhx+/t4M1eX9i6o/NmrbR+9s/HP/jrg947O1uV5rt3f7E6DuOhweCqHhHfZIW',
  'AtclhfVG/Q+NWnWycmiXP1UN6yw7WfVBY+IzWoEgqTiYEGhXDvimIKbWAmYFEGo5omlQM6YqX/7Bx/bu8yvt9/xau0IrbVbzLh4xP/dxSaM+2dpemR59x7Wp',
  'IRO1Ks5aLrgTJ3Hz80qN8YuVvVdpk877dO/XuCfZYDxRm9n31oFmY2a60FBsjnReP+68ODn45m7v+9Vg8YfO1kU8GocA43X/i/G2PzVdI4pGoIFzGI/HUW1c',
  'Y5q4Bofff1QP/EflwEhv7SpOIzwk9+8cCRYvBIsL3TMPO68ud5cfjGzHBv5x59sTrZHB7EkyJlxbDx5cCcdd6o8dk9U2tXYUq8el+HNPpEkcj0Mz9hya9un3',
  'ZqX+Gf2j8gUO0bDYCL9+UmlWpsh30v++P/nRzBSrbfm1/R9FBeT7tD/RrrQbzTAFhEFcrxAkFEJFn5FQCUqotNJUWgmVlsTRSmpEJTTCNI0woRElFSJD8moJ',
  'jUjSCPT96MkURX2SNjNdm52mLdmJyEyqA6I6q7g6J01dsgMRkPwpaLOLa3MlbZbelXZSGUz0nSV3HUjX56XpA1n6UEIfRJI+K10fydaEQliI4BAKzTSFmQzt',
  'hEJb9ijMUAiKjWpQDk+jzLDGrvyhRuuNhjVYblRLaITFRjWoOLXMqJbQiIqNapJG1yg3rCVU2sWGtbyOLK7QKTay5fSjVVyhW2xsy+lGu7hCr9jwBtWLYeYA',
  'l64RGMUGuByKyoiTodEsNsLlcCyjERQb4vK6sYRX5REH6TkiI+OSr4w3GaM4gGkKS1z0zRKjOEBpCotf9oGkDmWos4s5NGesyXFpogudYh7NGWxyfJrQ6BZz',
  'aU6YZns1oVAebeyUuQbKmmyg4pM3y0hTCDIVmjk+zVJppqm0MlWCnMDJUgmKuTVngCs+vllWMbfmBE6JGZUFi3lV0ui9+YzKkscb5x8dq3aawn9crDppKv9x',
  'seoWc+vfL1a9Ym79+8UqNIp59e8Qq3vHRmv+gcrEod8e5fx//ignc2JnFlf3j3iWY/xTn+UY/9hnOeif/CzH+Wc/y3H+2c9y1HTQ3QbsJWXVZrW9za+02h9V',
  'ptgCizX6zmj/zunBqwujY6OQfLl6jX1BZHlu4wz5Iq7ITFXrn9Qqh/zmB/7nfi0cbyYO+pO4QbgeU6nVxhvTfh2D7Jup1iar9QOExvuN5p6mTxrs/mTnrp17',
  'xnd/smvnR79XW+0+2JjGrba9+9G/4Uqs8MChGf8PfrMRjdI7setGD+KC8QN+fRyYJllLwmxb2yvYkj3t2octNmgIKxCNRm2y8UW9xZcfeEk45EffaWeTr/XW',
  'zJQ/3q5O05I69hjWuq/SJquPZAmqNUFWxBbPd8+ew98PYOnxUAj3OevhGBMomIBj+vWJg5V6OwYNtjaCE2cVUFMGtRRQm4NiyFrNrx8QbO39dKV7bDZY28hH',
  'hgpyfaZW4+BTuKbtN8cP+rVpwezl1eDYD4MLy8H3qvFEXtaCsrVM+lhPDD+4f6a3crx38chgdqF/434hDbaiwYEcf7pRrbeblQnBRcHiQm/zSO/OQ/xH/9kl',
  'jaNwHrEY2D4ZTxbII5KJSayAtjHE5xi8GBjiwwZebBniIwFeDA3xxp0XI0O8webFtiHeBceWCDpdsdw1xFtKwRZDvPMT4A3x9oyXe0I5SOIb4r1OrEBEEumS',
  'lU7xzoFXkGVM4vODjcZndPwJE5CMRGy0ef/dnR+Mb//4jx/tocvW1dqeg02/dRB3G01Dnl2xxO4/bt++Y/fu8Z0f7dmx69/fJWu4rZmJCb/VEkSpv/ZU/ebO',
  '+qT/Jb4sYqg4p4qrT6RKLLbjf2PdH737wfieXTt///sdu8g6cs3Hw/s+Qi68SIQZUFYqjuuiZgrjZLOyv/3WPr+dv0yLvJHu/e8Hc992ti52j211n9zFA0zv',
  'xNqvW4sU5YtGE6cOhmqN/G4kWTI+cbBRxQ5XK/Y16jMtTTnlND5Nrn+8drw1Mz3daEZCmpXe7tmj3bV73cu3+0d/TGzBCZ7/HCzd7n2/2V25Eyz+0rs2x9Z6',
  'sar3/P2JuwBcxOeqzGx2VccBTy5y71UOhfN8sgGA7JVgz739+mT8hfmNbhEIMwTi/2yHXshZ5Y76ZFyFSD4YBCTc95B4CiTYBBI2QcEkNpKKRnmCUWRk0hgF',
  'PMNzIElAxSjgmQar8hObMYSZPbcKplpFJjyCTWTczHcUsl2Y4igbGjDVUUgwCaWbBN7AJBtBN8UkB9huqkm2YJKdbpL1BiY50AQpJrmmBVJNcgSTnBLhBPON',
  'wjFjp4eTkxVOrmCVm+4o+AaOckFq3rmeZ6uO2ssLtvntnfSyb47BMTRmj7l7qZ1we6U+WZ3kDxCYueK8Mbj1Q//7hcH5Z3QfXFQfzwEH61d7r8/I9VYsv/ao',
  '//KlXB/PZfqXjpKZu1SPYvybK92le3J9PF3E0/zBzStyvRPjX1jpvd6S611e39k4FVw5TOuZS1CaS4ARW92be9ZbutDZJPcbB1Mn+EQkxW3Btz8GJ09nSoOE',
  'qAnorTaTxjP34M5CMP9NcPJSjgXASHaMIbDA093e8ZPB9z8Hzx9nwhCppDVm3EPB4vng1tFsM0wkkTHiHuid3BqsHclzpJt0pGOKERCcXArm73XWN7Md6piy',
  'FUiIk3uD788W6FEUBYqdEigxZu/a0+DyavfJjeDY3ZTw6z6c683dZ03++jzYWklaaKQ07GwtJxtaKQ27yyeSDePMCR6eDhYeaawzHW2bvz7vP32UbOimNJR5',
  'xCFHbjuPrA5+Oo+TOnKku3ui0fQ/nibb1IgrP7XGjL1j+NOknwB/gjELf5r008CfTHAbmT7xfcX8gUe76VdaM00/vFphH9Lpl8GWcunfJg4hYmCajBnLGLEI',
  'vTPnUqCoJjNLRq8JJjRZmZqgIJYlo9dkIVETLKrJypJJ0ZTghIpqAlkyek0gwckuqsnMkknRlODkZGqytP3kFNQU3ZoyKbeoJitLJkWTLWryimoCWTIpmqCo',
  'iQx2xVSZmUIpukBCV/YwAbRdZRYdJ8xEVJigqC4rU0ivKxEWplVUFcgU0qtyEqpgUVVmppBeVSIEzeyxwtR3Fio+qIfXoU/IrTp9Ui1fUMhjXTJ8vU0WWyb/',
  'PNNqY4i36dqkYZimBwwPuJ6dHOeJELBlIYCSYzRtBZVWITY0HWABZErDLRUCipDh0f8sCC18R2A4yZGTChmqEPsPeK6BVQGYHASJEBl6kkKmyzQ5tolcfE+U',
  'HM6ojK3KMEWOiQBCjuUkRyYqpPjBdEIfOy6+F8TMkoMMFVL8YCJmnQ2B5QDRd3S0oEKGKsQ0IXwjhe/OoSvlPZHyFCFoJKSQlMBESHUeYOYhYJk2cKGcikTI',
  'UYTM0OMWvv30cEdLSUWEVJeHAeFBw/KQhZCUHkQIqUKhy6GHQ9s2AckO+thqN3tqlZx1hQ+b2tGTpvZMs07zq8aWWciiOH3MxfdITVYrU436ZOJ5swJg6gCs',
  'VABLAQA6AJgKABUASweAUgGQAgB1ANGytwbBzvCiXcQJToYX7SJOcDO8aBdxgpfhRQHATgWgCZrmRgHBTI8lMysabYTIo5tcT5hZEZkESfeGmRWVSZAMj2RF',
  'ZhLESQfJis4kiJnBh0coeMM8Nx0FoWSim66CUDLTTU9BKJnqwFAQyuY6MDNcWSjZAchwZaFsB1aGKwulO4AZriyU7wBluLJYvoOsqCya7yArMIvmO8iKzaL5',
  'DrLCs2i+W1kRWjjfLR6kVma+y26FicVVCUGb73Y6gqUgaPPdTUeACoJVKFthYmFXgoCpA18KhJ3hS7uQJ5wMX9qFPOFm+NIu5gkvw5lZ+RpDQCPDmQIESA8r',
  'mBWYyfBO9wbMik0pR9IdArPiU0LJ8ElWjEooGW7JCtMkiqVhJB5V8Bdz3GQbb3on1shK9L3rfMmcvLt/6VKwtTGYXeouHf/vwckjZrC4MBbMP4b43/8xOkbE',
  'ARE//CI4ujm4cb6zPttZv093wBARdnwBAwlOLmNwcojAyulgg55m8Pp8sPowPOLg+Nng2N3upafd5RvB/HNyDMDK6c7LZaIUhErdUCm2vVnZNcOOWMA6N04M',
  'rm/gtgw4mL8bPHwxuHE5uIUhrxFLx7A1uMwaXI/LQVwOxHIzLjdxeWd9mVfhGkIZUo8Fa3dNG9PqH30SLDzpP7tEmD08g//ADhjDtZ3148HiucH5Z8GV44Oj',
  'Jwjk0Y3+jZ86L1/3ztwlfv7uUXdtNrgV+rmz/uOI1sUwxcVMhinonljqzd8RoUPXU6czx4y9qb//giLGbj5hHD3kZIiIMDmcY21DZYsN07NF6WwJGYoeshWg',
  '/55s7YgtzGfbm3sWzL/sHpvtf/OScybnTty7hy0PLl0JTi6+SZ/bmX0uav3H9rybPjp0ZzdFz2CJX7cWEf2H7FMh2zHfn6nVyFJQcg8OU8qOOPh16+J/1s2/',
  'zc71Vn4IHvzSu7/U27jz69YVaOB/scmdzdvB6mGce3+bPfyfdYAbMozBjSPdZ8eDrdng5EN2Rsl/1itYsVjbWd9A/ZcPyEEiiwvB4k+4W4LluWD+Pu5WDBTM',
  '/xT+QYcn8sfyMcaI/E3/CJaWmQ6qfh9WELuR7SfC3Kl6rIycTRMxxeI4ECxAx70V6qHV4NYPwMSEDeMtdtiL6dBvFHsCYw9mX3XXrnbXfpQ09B9eZuf9YGCy',
  'TejYXRZnvftnutcXqbhFTF5cwL3f2/y29+Bc6I2HqzhysEWRW84PcMCskbEt2DhDwomKkONdlmZDzItHGGx383r/lydckJjx/Vz38eFg+Qn2QfDqXLD4iInH',
  'vlm7G187Nr/tXr6KuZPDVbA/Hr7AKrBq1s8saLEijCxCdS/fJhF7cpn7hBNnIqw2WD3VPfMqZnEbR/RjKgLlCKFV/1nHSdfbXGSqSG8w19JNlN3zD7vXXnSX',
  'H5BDhJaWmQYad8c6GxvMKNxsML+MBbES1qD/y7HB5Wu4PbmOrTzHyMRzbFfmL8dwglNzRvB/wcK1YOES7ung1p3B0VVRNU4Y4kvsNpYY3y0EG+eC+VMkM/Hf',
  '35ItX5gQwrnQu/d97+qT/0kyYHD01OD05v8k03mmobNxkWnAY4SkISltxtKQSwf3b2ZIw1gaxtJkLZFJdx+8LiZtCdJcNx4mEXYmcc6jU5niAnGABHG7mLjA',
  'HIjanQxxS0udPN3m4m4xcYE7eVzOxb1i4gJ3Mink4qZRTF4gT6amsbyZIQ/07EXnmaCYvEBfdJ5pFRMX6DuiOCwmLrAXfW9mBZ6pJY/jbpSeP7Tbr/kT7ffp',
  'Jq5Rdj0no+fqWXZ5Jle/xkx9ku52YMdyYYVfGV/jqxEZ8OYfsxHjK/Nrqo4cNDVRqW+vVapTZOax+nBwYwGj0V2/9En8brb5l2g787B7Yo4cIHbsKpYMvj/c',
  'vbLWPXyXlccT75Xn/W/W2LldeMLE9LE2fLSM4bfXGi2yl2yUzXDYYWDkwnfnOIGgJ5Ex4YTYh426f+hPFXLiECbXWT86OP04WJ/LfBkD0jeVKq1G/U++/1n4',
  'OsYX+M/aofGZ9oQ7Tu5SKodG6aIF8fB2chIbOT+rvR37tM0eTuI+2EU83PrEb/6e7jchDz5bxN+4ZLff3tn2w7eiwrIdX1Ym2p80WqwChDcRdIVj26GokhgM',
  '6b2URdsAuqbJMMgxa2Q+Q9cO6SoACYRq/UDN3xauKHLb9jTa5NApwjKssD26DtmuTlSnMRWq98OZWrs6Xav6zeiYvFajViF7YyLAFnsZie4s3lWpfybsiKZ8',
  'w26QXEywao2Jzz7ev7/lt3fUP2eng/3p3X/f4Yxv27FnfPsHH2//t/GP339/N/7y4e7ReG/1JN1bPTnj1/jm6sSGahuMdK9dx7Pu4NZGsD5PL2rLeOI58qdP',
  'TDQyja3z2+9h6d/7db9ZqbVGXJNM1x9f66yvjEw0pqZn2vQ1md3kVZiRYP5e8OJJ8PhKdxbP+S6F25+NL8G7zu/IpzsSLK/2HzwI7p/rPnhGrsrrK93Vk71b',
  'G2TX9PVFMh84doRGKJmCDc4vBrNbpM3abOflCptLsnlZ79oZcv1++QBPJtmMBQfYdHXiMxpTODyYA+n9tO71oaZP3m3a3pieJo1owZ/xCIA9TMJiZ/3zatvn',
  'R7+RzZqNGXZ7XaVVf6pU2cFrHnsPiog2J0mgTrBHeMQU+voQvpdnh5UhVvh+ozlFQ4I3xR5OFpK1yPh+ft9M6xDdpfWie/YFOZnv9QU2ukz4dLvoaLB4tHfz',
  'ONldvnq2+8siq6w32nQLKqmns6DesV+6s3PkpMZvXuLZVv/ZcyaHm+O0C32Dh8H9ZGPly2t01kjcjSeveIaFRwM6jT/B/sCzwC6eSPOZsxBBDJX1Rwz8cfsg',
  '8XPI4u8C3mBdxUGxA9gphLjui2p9G/YBVfnfWuQ2IRQ8KaL9bfYUnuN0F8/jgbWzsfDfWr9uzQmpsz/qlLfIaKFPn/BhwPln3Wvr3eNbwaVXPDzxvBgPsmRC',
  'SLOgszmP8JVkct/gu7Xgm1Xy+tpUBQ/ELIrxHywz8PwQJ06l3W5W9+HUGpx50Fm/3b22RR6AvDz559ZbdXJEJ4+XHfv349D7N//QiIebkpnr0zt4wPYsbAaZ',
  'uN652cEOPbrx1r/2fpzrXXuK46M/Sya23aeXOi++7/38KlheYf7c1yDHGWKCX1Qn2wfpmHnQrx442KZ/4jFwW+XA7up/+dGZfdX6R3isTwx5b9P3hvxaja0v',
  'f0kT6xB7wteYqLSjVzqqrQ+xeLwl/EtaKjcE2oZAbWhpG1pqQ6htyGw0xYYow8ZEQzvDxkRDJ8PGREM3w0YgNjTihnwXOzeySEtQuKVVuCWz0ypsp1XYTquw',
  'ndkt95KXlar+RPK1e1qivnQvbAZeuNR9cLy3RDZL8+wk7wtOHaCXfpJAlZb/75UaOYDVeNugl/ODFYL46afGmLF3r7BjQlAHNOpWjgxeXe2d+Vmrbpc/OUPP',
  'F1ZVAkkl2XYrKLYSii2N4rOvBjdX6AZ5WfHBKp6vtP18mmSTrxnrhAmd4qvG0e7jc2v967OD+2fwCCrpnGimKXW1RCXVKKEaqarxTUCweLF36dXg/mFJ9T4y',
  '3Sqn2xR12wndtob2i83g5ePus7lgfknu48bkAb+MsyXdTkK3o+ruPr0SPLyKo6x74Redy/1WtdVWldspxIEYY25CuSscDSBs+b8717t9pbciE6/Wq+1qhRx8',
  'qigHGR0u0fcSFniqBeRau3oCX/bVbk/NZrJcnkpeMsA0kuOJoTHh+fNg/pvB3LfB8iO5B8j81W9q+x/kuyHqjr1joTtr1f8Kh0I82iWHubBBdKrHGNMdbjBN',
  'DlFFm1rFm8LiTVHxpnbxpk7xpm56U1Nq6hVvSiIjvS3uwf3VZqv9xzoZi1hY4tnZ/vhWob19ptn06xP0ZVDyrvDM9IFmZZJf2Wr87pEqHefbiKZDbXT3ID1p',
  'eLxWnaq2x/c1/cpn9L1jQR6ky5P5Xj6AlQ5QSB6my7tF5FGaPHjbLCJvp8un2G8m5J10ea+IvJsmb70Ni8h7afIwLQBAQp4PaBoApxBAUh4MGYFg2AgEQ0Yg',
  'GDICwZARCIaMQDBkBIIhIxAMG4FgyAi0hoxAa9gItIaMQGvICLSGjEBryAi0hoxAa8gItIaNQGvICIRDRiAcNgLhkBEIh4xAOGQEwiEjEA4ZgXDICITDRiAc',
  'MgLRkBGIho1ANGQEoiEjEA0ZgWjICERDRiAaMgLRsBGIhoxAe8gItIeNQHvICLSHjEB7yAi0h4xAe8gItIeMQHvYCLSHjEBnyAh0ho1AZ8gIdIaMQGfICHSG',
  'jEBnyAh0hoxAZ9gIdIaMQHfICHSHjUB3yAh0h4xAd8gIdIeMQHfICHSHjEB32Ah0h4xAb8gI9IaNQG/ICPSGjEBvyAj0hoxAb8gI9IaMQG/YCPSGjEDTGPaR',
  'tDH0M2lj2IfSxrBPpY1hH0sbwz6XNoZ9MG0M+2TaGPrRtFEkFvfypZJdPtvOk9gMEEcpOe96PDqKJL7lVo5xEU9DSJVGaccQCevzcXwXUk32HovnIKSKo7Sj',
  'qoTF8jgzCukGUNBtZ4ijrGNiwgXrOKkK6baAoNvNEEdZB++Eq8VxPhbSTV/iE9d6U+VR5glD0YEHcTYXUy+Gmwky5FHmYUrRKQfxWFBIPRIjzoQZ8ijz3Kjo',
  'aIN4JCmk3haDzrQz5FHmAVnRiQbxOFRIvSPGnelmyKP0k8D20t10n5BR64N4FMNFH5BRahsbpIhr+Fe2y49stSN7ocnv7dLTXsQmmoHMIK/aVpoH/HYoog5J',
  'npVyrlIc3yAXBKYeuCfAWBIMKGqLKaLAXBSYmnMiDpJwrMLWuAKKnYsCU6NAtMaRcGBRaywRxc1Fgaln+4k4noSDikeNMK4ZuSgZYUNzZNIn28sbLZ+9F/wV',
  '3Quz7dAutpmJiIR7i3eQff9Y8usxsjnigL+90WqzH1tgm7vDgzjYL1GETmMt/0T3t7birTE72QTgi3Dfq+nyHRs72cU9pcZKrYFCDUjUoNQaO7XGEWqMRI0b',
  '1yQN8OIKJ1FBuiiqQXRKRDeavO9X2rR/4p0mo1Hdh9V6NGLxXdLVOv3Zj7dqjcZnM9N8l3Rl4mAVN53y6+1oSBKKpFOKyb5t+npt/KMI/Wc3glfnOhtLg7V1',
  '8gILfeWObG1v1MjviwjDq8n257M5Htln78WDdEJlvAGus360t3K88+I4/hR+h2HtrmgLf/Gxs34/OLrZf3qbnenO3nrsri0Hx64HF8jbnJKVnc175A3VWxvk',
  'BR3ySi0pxFL9ledk4/vmYvfKXO/Oo2D1+XB8hIOaHy2QDXX4//tnk3xoBTm4de1h7+dX/eOP2evO/0/yEY5ovnS2s34WWzu4dKRQ/7C3odhbk8MZIZwAfGEz',
  'ePJoMHsN0ythBC63yCup9+6Rt9mGMyY+8Lf/y3xw9HowfztYu1nOGMSMcYc2RjhZ+O7cYO1oMP9T9+yLcsZ4zBjTHtoa4QzqleP92XmczMH6YjlrTIeZY4Gh',
  'zfFi5zyfx2HTWd8MHjxKmjN/t/fyFKv+v56FloksW09FOLi6d/ze4MbC4ObK4MeLOVzKZmCWAaYcaQ8fBQ+OFjKgfPZlGSJsmT73nI1I/cc/FjWkZOZlGWIJ',
  'l67ZzuZNbEX38qOihpTNuixLoHjdHlxYxiN07/iDopaUzjhuyl7yBmrdj452578lRg6zIO/2drZuBQ+esDd8R+l7nqNALSa/PGapxeQ3yKBaTH6NDKnFNnlt',
  'Ui12cLGjFru42FWLPVzsqcWmQfgYmoqIaDC/jKvi8oipXB5RlcsjrnJ5RFYuj9jK5RFduTziK5dHhKVywAnLFZzwpY1EOScslXPCUjknLJVzwlI5JyyVc8JS',
  'OScslXPCyXIrJixVCISxL+JygXCiXCCcKBcIJ8oFwolygXCiXCCcKBcIJ8oFwmI5FAknKiLC5AigY5fi8oiwXB4RlssjwnJ5RFgujwjL5RFhuTwiLJdHhKVy',
  'xAnLFRHh3ubVYH0+Lo8Iy+URYbk8IiyXR4Tl8oiwXB4RlssjwnJ5RFgqtzlhuYL38IUN0RE272GpnPewVM57WCrnPSyV8x6WynkPS+W8h6Vy3sPJcifuYaki',
  'IoxnCsHxo3F5RFgujwjL5RFhuTwiLJdHhOXyiLBcHhGWyyPCUrnLCcsVEeHB1Tvd2TtxeURYLo8Iy+URYbk8IiyXR4Tl8oiwXB4RlssjwlK5xwknKr5mP/20',
  'mz5KIq8/83kIe7o0/hdyfESjfoC86HaZ/MJp9/zV3tyz0ejx0/i+SvXgDL27fNm/sCLX/tfBmb/M0PnmGr73nZWrv5yp1L+YYW+I4rFFro6Uj5P31bkFf30e',
  'vP4mePBaholaMay/Pic/TCS2ajSrB+iZZf07p3EFezoj1sG4buOEVGcLcktSncvrgkuXpDo6/4lAz8iVsTXB/H25UjBn/Ru50qY/F3VDy4NOWcJKhQidn0SS',
  'MhM6F2GVKhU68YhgZSogNkilAgSDFCp0/tB9dFJLhc4VwkqFCp0YRJIyFToLYJUqFXrJj2BlKjA2SKUCBYMUKvTC3V18rY8uO65UqNBLciQpU6HXX1apUqHX',
  '2ghWpoJig1QqSDBIoUIvmSzPVCr0+hhWqpkCBEmZCr3wsUqVCr3KRbAyFTs2SKXiCAYpVOi1Knj0SkuFXpjCSoUKvQpFkjIVeslhlSoVen2JYGUqbmyQSsUV',
  'DFKo0KtE78F3Wir0khBWKlTo+B9JylQ8wCtVKh4UYGUqXmyQSsUTDFJHMMMIfzxOO4QZIK5VyJgGFGSXlFqb1+oGZFdAVkZkM7ZKMySbglUqIzpi95Yu6RnR',
  'ITusVRnRMTuSVRjRQZvVahjRUTtCVq8xsVUaRkCwSmVEB+7g9hM9Izpyh7UqIzp0R7IKIzp2s1oNIzp4R8gKIyu2SnfZFKxSGdHxu3/hop4RHcDDWpURHcEj',
  'WYURHcJZrYYRHcMjZIURiq3SMEKCVSojOowHy4/1jNg4zmpVRmwgD2UVRmwkp7UaRmwoD5EVRnZslYaRLVilMmKj+YNbekZsOGe1KiM2noeyCiM2oNNaDSM2',
  'oofICiM3tkrDyBWsUhmxQf3mXMp0zY5rVUZ0WI9kFUZ0XGe1GkZ0YI+QFUZebJWGkSdYpTLyWA6uaBkBw4hrNTNQIMgqU1AD8lrNHNSwBWRlEmrEVmlmoaZg',
  'lcII0LE9uHtEz4iO7WGtyoiO7ZGswoiO7axWw4iO7RGywgjEVmkYAcEqlREd2/vf6OdwgI7tYa3KiI7tkazCiI7trFbDiI7tEbLCyIqt0jCyBKtURmxqfv6p',
  'nhGbm7NalRGbnIeyCiM2O6e1ujsfV0BWGKHYKg0jJFilMmIz9If6GR1gU/SH+ikdoGN7JKswomM7q9UwomN7hKzezMVWaRjZglUqI5vdDq/pGTlGXKsycoAg',
  'qzByIK/VMHJsAVlh5MRW6e5PBatURmxsXz2sZ8TGdlarMmJjeyirMGJjO63VMGJje4isMPJiqzSMPMEqlZHH7tZTos5z41r1ptswBFnlrtsAvFZz221AAfmM',
  'UhtbpTKyDMEq9SECHdsH97b0TxHo2B7Wqozo2B7JKozo2M5qNYzo2B4hK4xAbJWGERCsUhnRsb179UnKcxE7rlUZ0bE9klUYsScuV/Vzb4s9crmqn3tbVmyV',
  'hpElWKUyYk9dzl/VMwrH9qspj3qAIKswCsf2q3pG4dh+Vc8IxlZpGCHBKpURHduDrWt6RnRsD2tVRmzeHsoqjNi8ndZqGLF5e4isMLJjqzSMbMEqlREd23uv',
  'U/KIju1hrcqIju2RrMKIju2sVsOIju0RssLIia3SMHIEq1RGbGx/ua5nRMf2sFZlRMf2SFZhRMd2Vqt7xOgKyAojL7ZKw8gTrMKM6Om5Ewf3NH0/8YyeFI5P',
  'VWvVdqV5aLzS/oz07Pyz4MLdwZnNwey10TGpyaRPTsPtnfm5/82R4Pnt/tKG0uTgdAhy6nz3u6e9rbNRC3+iUW9MHRqPdqGODmYvBt8t9E4u9J/ekBtFe1NH',
  '+3MXe3PPBuefRS1CnhOsGmdW/9VS9/m9zstvpRZNus12NDh6uXf7CobpPjoTtWC3IET82K3g1Mveve8TNTTQbt7tXdtgzkhUkvUa8kM5Kxd7l85gTyQqaRD+',
  '/Aq7pvvkO1kS0YOEfxjcfjS4cGRwP2mNzX5EhLherXToFkCiTVNJhx+qTVNJVnN6P86RjVUP7vc2v0l6gObb5rfYu7pak5nUXXuYLAesg7HOZDnxTGfzgtKe',
  '3ed/Mzh6ore2lawiLhlcejW4eFKRstmOmv73C0Lnh/fZdFvNo/7Ll0qVyw5UHNy8olQRV/QvHe1fvSZXsavszZXu0j2lyqSPTlbw6KBU0avv+tXe6zNKFXXF',
  'xqngymG5ij3VuvUDjkkcRTj+krVEsHv6dP/xAjn/fl6SZbOf48Hr+c7Gz/2Ne8laRFfRXnUXz3fWl7sPFpK11J8Pv+1+d6GzsYLbJGuJS/sPN8kJyBdeBcvP',
  'k7U0xNbuDubmglt35H6n2xx6a1d7cz/hEJJr2dM0zHdtC+d798JGspb+DNHz692rt8nPyJw4m6yl1+xnz3sbT4hVzy/T5Uaa3dv8Squd2PPUv3APd3y406l/',
  '6Sr7YrE1MPaFDsa4++kX4q1g4wz7Qqdom6fYF4etRrIv9NKwcYN98fgaYrQzabB5hHzjdu3+rFqr7azvb4RmfcU3h83fDRYuDba+7S9eIaM1bUd/3ZC8lfKX',
  'mQoePtmRwrSKnIf4UXg+KJP5mjLjeN2Hc725+90nN4JjdyU8kI1HNp08uMh2UxFUS7RyYbl35irZIU3TUUS1clDn7+IhOLh0pX99lqBC0dbF890jq4OfzuME',
  'k1ChgGqpqN0TD4PbxwkeEvDI6cOXV7XcUbaVvRsreBCNuTspHv3r8/7TR0los6Rb3VToYGtFgrayvSBDe+lWH16QoGE5aBLUKdidrWUJW3Q2LIBtpmIPLsh2',
  '2yWxQSp29+ppCdspiW2lYy+fkLBdARsVwIap2L2VsxK2VxIbpdt9/FUSm7w+VArbFkeNh6eDhUe6fAQ5Yxv50ZW1hwKskwKrSUgASmK7qdhKRoKcjFSwvXS7',
  '5ZQEsBw2MFKxlZQEOSmpYJup2EpKArskNkjFVlISOCWxrXRsOSVBTkoq2DAVW0lJ4JXERul2yylpGSWxxZTEE+Duzxf6zx6x3VsibE5K9pZ+wLdkAqyTAqtJ',
  'SQuUxHZTsZWUtHJSUsH20u2WU9KC5bAtIxVbSUkrJyUVbDMVW0lJyy6JDVKxlZS0nJLYVjq2nJJWTkoq2DAVW0lJyyuJjdLtllMSGiWx7eQVmNwHzd3Ht64S',
  'rFlyxu6kwGpSEpa9G3BTsZWUhCXnrZaXbreckrDkxBUaqdhKSsKSE1dopmIrKQlLTlwhSMVWUhKWnLhCKx1bTklYcuIKYSq2kpKw5MQVonS75ZREJSeuUExJ',
  'fKOL7957WxclTDMn9h7NdY+xu1xHh6ZJQwQKQ7p6SCX7kFUY0kuxUk46BItCIkMPqeQaysu1GNLUQyophuzCkEAPqWQWcgpDWimQckKhvISKIaEeUskj5BWG',
  'RClWyuljG4UhnZQnMJpot0G5xzDITcVWwt7OmwfK2F663XL827Actm2kYiuJYOfNA2VsMxVbyQjbLokNUrGV1LCdkthWOracI3bePFDGhqnYSrLYXklslG63',
  'nDWOURLbTmKTWzfN0xIn79aMSgqwTgqsJiUdUBLbTcVWUtLJS0kZ20u3W05JB5bDdoxUbCUlnbyUlLHNVGwlJR27JDZIxVZS0nFKYlvp2HJKOnkpKWPDVGwl',
  'JR2vJDZKt1tOSdcoiS2mZOfF5cEaWcgJTl6VYM2cB1NLN7uzpwVYJwVWk5IuKIntpmIrKelaJbG9dLvllHRhzoMpCds1UrGVlHRRSWwzFVtJSdcuiQ1SsZWU',
  'dJ2S2FY6tpySrlsSG6ZiKynpeiWxUbrdckp6RklsJ2UlUpM7Hii3HOm6qdhK7nh5N1Yytpdut5w7HiyH7Rmp2ErueHm3WjK2mYqt5I5nl8QGqdhK7nhOSWwr',
  'HVvOHS/vLkzGhqnYSu54XklslG63lDumYZTEthVsmpdbEmzOkw2210CAdVJg1ZQ0DVAS203FllPSNKyS2F663VJKmnl7EGRs+uJhCrick6aRk5MquJkKLicl',
  'PW+zHDhIBZezkh7CWQ7cSgeX0pKezZkV3io4TAWX85Ie2FkOHKVbLiemaZQFVx84dk8tBI9k3LzMPPfjYO61iOuk4GpS0wRlwd1UcCU383avqOBeuuVycubt',
  'X1HATSMVXEnOvA0sKriZCq4kZ94OFhUcpIIryZm3hUUFt9LB5eTM28OigsNUcCU58zaxqOAo3XI5OfN2sajgicvmg8XusVuazW8myEnO/o2f8F1pcHQVT2YZ',
  'rpOCq0lOAMqCu6ngSnLmbWRRwb10y+XkzNvJooAnt7IkwJXkzNvKooKbqeBKcubtZVHBQSq4kpx5m1lUcCsdXE7OvN0sKjhMBVeSM287iwqO0i2XkzNvP4sK',
  'ntjQgi/Id+e651/1n/0k4eYkJzl5NInrpOBqktMCZcHdVHAlOfO2tKjgXrrlcnLm7WlRwJObWhLgSnLmbWpRwc1UcCU583a1qOAgFVxJzrxtLSq4lQ4uJ2fe',
  'vhYVHKaCK8mZt7FFBUfplsvJmbezRQVXp7WD2YXBkysSbs6SRv+bE91HTxmik4KoScu8XS0irJsKqyRk3oYWEdZLt1ZOxby9LAIsNFJhlSTM28YiwpqpsEr6',
  '5e1gEWFBKqySeHmbV0RYKx1WTrm8fSsiLEyFVZItb8uKCIvSrZXTLG+3igibmJqeW8NTVvLO0GnJrShv79jJ9Wiym9isIiJqEgyB4rBuKqySYLl7VgRYL91a',
  'OcFy963EsImNK0lYJcFy964IsGYqrJJguftXBFiQCqskWO4eFgHWSoeVEyx3H4sAC1NhlQTL3csiwKJ0a+UEy93PIsAmEuzobHDirO7ez85ZAWSSDDExsfzh',
  'cfe7m5plftPOWfdjkgwxseS3cYLc/C6u9lavSYg5q33BwjKxgr63YaS8mKUZBOy8xTj+dpaZ2K2ShFUGAdsuDmulvEKns7bQM0UGC1NhVWu94rAopf9x/F97',
  '2pu7n0RObMnQzbnoypgQDYltJP1f5vXbF0238J4uM7GDRETU+NcFxWHdVNhgdU6ChYVhEwvJ5AdA0tY5gFH2KW1iHVmCVn0BDFAWH2Thy04BBiyLn5gyHT+s',
  'esTOuUQeu9a9+DQ4usngoAKn84JTChNpMOV0A4mVgXxMW2enND0AiQWBfExHgynPDUBiHQDmYroaTHliAEyzFKanwZRnBcAEZTATy80cU5oSgMQTf5SLaWow',
  '5fkAMGEpTKCzU5oMABOVwkxcay5f7D6cl+DyU4ic5r+4wOCgAqdJIdMphYk0mEoKmW4pTFtnp5xCplcK09FgKikE8lNIxHQ1mEoKAbMUpqfBVFIIgBKYILk6',
  'HGHKKQTyU0jENDWYSgoBWAoT6OyUUwigUpiJF05mTytXIVDgKnRmM8xIkFj0ZXCaFAJOKUykwVRSCLilMG2dnXIKAa8UpqPBVFLIKnAVEjBdDaaSQpZZCtPT',
  'YCopZIEymMlDCCJMOYWsAlchAdPUYCopZMFSmEBnp5xCFiqFmXjcvHGVnTAkwhW6CoWPaUFiaZbBaVLIckphIg2mkkKWWwrT1tkpp5DllcJ0NJhKCsFCVyGO',
  '6WowlRSCZilMT4OppBAEZTATK60cU04hWOgqxDFNDaaSQhCWwgQ6O+UUgqgUZmIit3GUHbIkwuWnEHnGtPRD79IrhggVRE0WQacsLNLAKokE3bKwts5aOZeg',
  'VxbW0cAq6YTy00mCdTWwSkYhsyysp4FVkgqBkrCJRVIOK+cVys8rCdbUwCqphWBZWKCzVs4uhMrCSgnWeXlKQiyUYN0n33FEqCBqEgw5ZWGRBlZJMOSWhbV1',
  '1soJhryysI4GVkkwu1CCibCuBlZJMNssC+tpYJUEs0FJWGjoYOUEswslmAhramCVBLNhWVigs1ZOMBuVhRUTrL+80L15XkK0ixxYEqwuB1svGCJUEDUJZjtl',
  'YZEGVkkw2y0La+uslRPM9srCOhpYJcEco8jBJyKsq4FVEswxy8J6GlglwRxQEjaxAMph5QRzrCInnYiwpgZWSTAHloUFOmvlBHNQWdjEFQyXPzoiIdpFDukS',
  'EaGCqEkwxykLizSwSoI5bllYW2etnGCOVxbW0cAqCeYaRQ77EmFdDaySYLmvaiqwngZWSbDctzRl2MQKK4eVE8y1ipzuJcKaGlglwXLfzVRggc5aOcFyX8tU',
  'YBMJdvt4/9lzCTEvwc4+ijfDgOSCLYXTZJfrlMJEGkwltVy3FKats1POK9crheloMJWk8vKSKonpajCVjPLMUpieBlNJJw+UwUy8zc8x5Vzy8nIpiWlqMJVE',
  '8mApTKCzU84iD5XCVDfpSHD5KRRvdwGOujlHk0KeUwoTaTCVFPLcUpi2zk45hTyvFKajwZRTyDLyU0jEdDWYcgpZhlkK09NgyilkGaAMpmvoMKUUsoz8FBIx',
  'TQ2mnEKWAUthAp2dUgpZBiqFaSlbvCQ4Ox+O7+8CiV0R4b6cJJyTCxdv5wGudLyF/KjfytsLEcpQLFvBUrPbytsIIQI6GkA5ta3ELogcQFdnoZTXVt5rkCKg',
  'pwFUkjpv/4MA6BkaQCWjTas4oKkBVNI5sfMhBxDoAOVcztv2IAJaGkAlkU27OCDUWShnsekUB1TPgJGw3CIHBDEs9RgmTZKYXnFARwOoJAkwigO6OgvlJAFm',
  'cUBPA6gkCQBFDhRiJ98aGkAlSYBVHNDUACpJAmBxQKADlJMEoCLnBTFASwOoJAmwiwNCnYVykgCnOGBiU8PPF7oXn0pYOUnCzr1lWLaCpUmSvM0MIqCjAVSS',
  'xDKKA7o6C+UkyXstUAT0NIBKkuTtYRAAkxsYQkAlSSyrOKCpAVSSxILFAYEOUE6SvK0LIqClAVSSxLKLA0KdhXKSWE5xwESSXJkb3JRDMG8diJ7XzrBsBUuT',
  'JLnbFQRARwOoJAk0igO6OgvlJIFmcUBPA6gkSe4uhRgwsUUhAlSSBFrFAU0NoJIkEBYHBDpAOUlyNycIgJYGUEkSaBcHhDoL5SSBTnHARJIcOx8sfiNh5SUJ',
  'f0XUSuxDYFiaJMndhyAAOhpAJUmQURzQ1VkoJ0nucdACoKcBVJIkd9dBDJjYbxABKkmCrOKApgZQSRIEiwMCHaCcJLl7DARASwOoJAmyiwNCnYVykiCnOGDy',
  'fPLT3V+kG/e8HQVEhm/5s6RfCSBwmjzJ204gYToaTCVVbKMUpquzU84W2yyF6WkwlYTJ20WQxJR+CoBhKjmT986chGlqMJW0sWEpTKDDlDMn9yW8JKalwVSS',
  'J/cNvCQm1Nkp54/tlMKUbuv738jdk5NC/QsXg63HDMtWsDT5k7dbQAR0NIBK8jhGcUBXZ6GcOY5ZHNDTACppk7c3QABEhgZQyRkHFgc0NYBKwuSdkiwCAh2g',
  'nC15xxeLgJYGUEmVxKpyDiDUWSjnSd4KrQiYSJLv5wZnbkhYeas1l6+St0Mplq1gaZIkd7VTAHQ0gEqS5C51CoCuzkI5STyjOKCnAVSSJHeRMwZMHvcfAipJ',
  '4lnFAU0NoJIkeee6ioBABygniZc3VAuAlgZQThKY97qtCAh1FkpJAnOXowRApHuzVvMmP8xb7JHPVLXk962zzySGeas/Kr6ThS+/FAwNtyy+9jVszemT0Ch5',
  'Kp+VWOyXoDWuMUsezGc5Rha+4hrTLIufmM+d/q5/87CEmHPwV/f8t9HtQGLxn2HpXGAVB7Q0gPLQCvOOxhQBoc5CaWiFiXWjHECkAZSHVph3BKYIaGsA5aEV',
  '5h17KQI6GkB5aIWJxaMcQFcHKA2tMO94SxHQ0wAqQ2vekZYCYGKln1soD63ALA6Y/AHr5d7Zn7rPn3dePBYRXSP3rOoHS4P7h0e//hpjflH53HfemvInq+1K',
  'u9qov/3nVqNOtMRFO76cbo2+8+lXo1WMjo31v5zG/yLz6zFWBHgRiIosXmRFRZAXwagI8SIUFdm8yI6KHF7kREUuL3KjIo8XeVERGeNYmW3wMm6/ze03OQGb',
  'EzA5A5szMDkFm1MwOQebczA5CZuTMDkLm7MwOQ2b0zA5D5vzAJyHw3kAzsOJ+4HzcDgPwHk4nAfgPBzOA3AeDucBOA+H8wCch8N5AM7D4TwA5+FwHhbn4XIe',
  'Fufhch4W5+HGAcV5uJyHxXm4nIfFebich8V5uJyHxXm4nIfFebich8V5uJwH5Dw8zgNyHh7nATkPj/OAnIcXZwbn4XEekPPwOA/IeXicB+Q8PM4Dch4e5wE5',
  'D4/zQBEPYHAeyORlnAcCvIzzQBYv4zwQ5GVxiiNexnkgm5dxHsjhZZwHcnkZ54E8XsZ52JyHyXnYnIfJedich8l52JyHyXnYnIfJedichxmPVZyHyXnYnIfJ',
  'edich8l52JyHyXk4nAfgPBzOA3AeDucBOA+H8wCch8N5AM7D4TwA5+FwHiAedDkPwHk4nAfgPBzOA3AeLudhcR4u52FxHi7nYXEeLudhcR4u52FxHi7nYXEe',
  'LudhcR4u52HFVw/Ow+I8XM7D4jw8zgNyHh7nATkPj/OAnIfHeUDOw+M8IOfhcR6Q8/A4D8h5eJwH5Dw8zgPGl0HOAwrXQU4ExRdCgzOJr+T0JyPCwvhSaHAu',
  '8dWc/khDWBhfDA3OJr6i0x9FCAvjy6HB+cRXdfojBGFhfEE0OCPhys4v7QBf2veOjTZnan6LzFpmWn7z42m//oH/uV+js5XPq9N7Djb91sFGjc1VcME2v9b4',
  'Yntlerc/QS5fLnEQLn63/XHz3X2Nz/2oyrXpnfS+mX37av7ug40v3t3f9pu0igw67erEZzvruOTzSo0WmvGMqlWdmq75b2G10y0+p6q2/anEVIpUj7fxzIxa',
  '1m76ldZM0w9LsIenK83KlElHaDqrm2i02mEt6Wn6NWoj/USJMDsrpyVfjVaPlaOHzHYERW/EBZbT8YZMUI4WV9BiZqvwUlTYCRVmbqcktDi5RMSM2Oe3ceRO',
  '74k01SqTkziGeRHmNzHTbPr1iUPbDm3HsKz4q/AXyKI6cmcxOtGs7G+PY8Tx6Ua13h4laPtIno12NpYGa+u9n670Tqz17jwM2PkzngrB1I8fqO4XxXu3r/Sf',
  'nWR3JKzF73GDnfWJxhS1xa9XcAZi+XZzxscpVq2/O9WYwRbQSUyt0fKj72RCXm+02RHJGyOCul+3FpmaX7dOJNz9L573t9kTvTN3Oxsrwa0fujceBg8Xgo1z',
  '3V8W+09fdF6+xlV/m13+dWupu3qy8+pS99ztYH09avmiu3i+s3EnOLqBFfy59Vbd/7I9EqxcHZmuVQ59QNV/WGlPHBzpbM4Hq6cG364NTj/GWH+bJXdg0XDR',
  '9itT+6sHDrbfop6Nhwxe8Qktp4MHjxrWC++waQ8P16g0LrSEpkJbGBeDuBTxUhgX2rwQCACOTpnLC1Fc6GmNJcN4BCuUxswsoRTo7DItnTYzZmYLpTEzRyiN',
  'qblCaUzNE0pdkQbOMt472xp1fOlh3dOs1D8bfectbO9Uo+6T5xgshZv+9Ay7ow5HwIONeqM5zv1KHRMKm1zYBKq0rUjbonQsHF03RGE2WiSkzYR4bDgpl8Vd',
  'VTphulXSclcUhrEw1Z0URm4mbSQIA1XYloWhKwjbsbDhqsJQEYaCsCMIQ1UYKMKi2a4grDoMKQ6zbEHY48Ke6i+o+MsCYpgYsbDqL6j4C4j+MuMgc1V/QcVf',
  'QPSXGYeYq/oLgszcMOMIc1V/QTU8E2bHEeaoZtPFLDkzBOE4whzV25bibTPBOY4wR+VMF6/lrBKE4whz1K6ylK4yEw6LI8xRHUa3Z0kZKcjGAWZr/AXVhBTG',
  'kTi+bI27LDUrBNk4vGyNtzQRIsjG0WVrnGVmysbBpRn7LCNTNo4tpPoKeJmycWgh1VfAzZSNIwupvgJOpmwcWEj1FbAzZeO4QporHMqUjeMKanwFs2StOK6g',
  'xldWpmwcV1Djq8y4soQrusZXmXFlWWVnA4JsHFeW6iszM66sOK4s1VdmZlxZcVxZqq/MzLiy4riyVF+ZmXFlxXFlaaYvmXFlxXEFNL7KjCsYxxXQ+CozrqAw',
  '59L4KjOuYBxXQOOrzLiCVnKup0z1smSF2Zbqq8ywgig5R5SniFmiwkxL9VRmUEEnObeUp5ZZotIsS55kZYl6ifmGPN3IkERG4mIiX0tUSfG+fary5S6M8n6j',
  'Sf7Z5X9RaU4Kln5YrUd3hIhBkwahxB9IC3YXkSjfVmn57M6kXfWbH7Hb5GBpGRnByeXuiSXyee969+rtEULgX8y330YGuZftX7/769al3r17yMRNgtVjnc3b',
  'wckVdqP/r/+SNOi/Y3v+R3+W3OwymLfMkf7yzf6PS93rN/G9dzD/S+flhWD1cGd9pbfyQ/Dgl7glGGHltOXiW+B3WBb/3Xm5HJz8qfNiCd/S94/+2Lt2pnt8',
  'uXv5dW/j++DBRYJ5+2xw7HH3u0fB7FZn/Xb32laweha3jGyX7ra/aDQm38J+4XfZLb/drtYPUMeHj+bIk8TxxrRfH6+xZ4mkw1rtSrMtFuBeGm/PNOtsNk0r',
  'xqv1CfJ4gd1KN/395OHjeLtKnmSEk7f9lVZ7fOJgpVbz6wd8WteiSqWKz6vT9B4Y32dOTdcqbT/x8DBuJxhUnZyoTE1XqgfqiTUcoGuOUptbmuZQQhdXunTN',
  'UWpzpGmOFNsN4WGZ2hylNnc0zW3FdltYS1abo9Tmnqa5o6A74hq02h6lt9f1q6vge+LatdoepbfX9ayn4LvimrfaHqW31/UtvQwleiteKDFtrQBKF9D1L71I',
  'JgUscZldI4DSBXR9TC/hSQEoLtBrBFC6gK6XTSV94yUhALQCKF1A18+mnMJWvM4CoFYApQtoexopGjxxO4FGAKULaHtaTmUr3twBtD0tJ7MooO1pR9FgilsY',
  'NAIoXUDb066iAYibHzQCSBXAkwW/7k8dIhf1PeH1gT5iP+g3G+MH8IXLdkbHRivNqUPbK+1KrXGAXN0sxHbns80SZDIW7U9au9vZ2IAGO/Tis2qdQH308a4P',
  '3/1g/F1cMlGZbleq9ff8/ZWZGp6u7K/UWj7bZQ0EQKAAbvt49+7Bt2v4bzMGJoXj2z/+5JMduzTY5Ck/g3YEaEeB7ry4oNi6LdtWJAAiFXB9TgF8LxsQCoBQ',
  'A6hauD0LELITB9j+FrLCmwBEhQEjF0LPEfAcFa+sCyFb1AkBPQWwfPywEwyYC8mVQmFctk8MIWoMmbL9BhayN+AYILmTlwBJMPfmftJE+Ps7d+3Iim9DCEcD',
  'KcBlOxsZQm4btgavtCtdAdBVAUsnoCkMFqY8WDhvAGgJlC1bAXzzvmGv+IeWmgpw0SiK8YQwNw2Vefm+8YS+8TSAJYceBITOBnJne29yZRAoQ0MBfPO+AUKn',
  'A1sBLu9LIAzjAGoAy/rSEqhbKvXycQ6EMQjIY5D7JhYKvW25CuAwl20gDMDAUaDLBxIQxkmANORL97eQO8BTAcsPQ8K4ZgHlIjaMN5EAjWRo603SUiAPPQVw',
  'KFuFsEeGAl36goaEQRiZGryyHY+ENEKWCliy46ERT6fJ3xIgvvMtayJGgQIiVBHfdNiERhxJ5G8Z2SwdStg+T7DVUxFjW8uaigRT5YzHN+NlxzuMIrgVQRXx',
  'jU21jRjYlmPetN7EVMGryFMR39BUG7o8ncjfMnD52xWMAgREoEMsF/4YBQqIUINYMkUxiiUgWipi2bDHKIaAaKiIb95BngCs9Dx6gw6K7/9s9f7PHObKhPEE',
  'N3iKG+w3CSdb4G+riG/sWE+IfE+JfOdNHOsKiK6KOJRjhazylKxy38SxgrWuqyK+kWPDBZXWtkPb+aOpr9gPjH76KX26pH4AqWzvGG/pjNGHMvRBSvQRlzms',
  'ZVwVy0AtpsMLIAdB6drtpE4dJulnoZTkU/ThjdGHF6QJw0QaE2MTWFm6dicprfdS3Ej4undv+BuipAcMUiZ9WJZURrENAmHYvJT+RdgKFYi1jEXduCopYwuY',
  'cSM7+dWRMd0kMEqiO1pMV2exzCgGcZPcWV9pDZOBWcu4FKVazHrAYT1gkniXPixbKqPYpjlGHwwkquIy9hdraYwpzQ0v+sr+AjktBRnGzBtTm5u6loISIwHH',
  'mpvaljrFJv1L4A7UlswOQ4uZKmOyHnBZDwDSNdIHNPhX0heAZSIrgMmq5IfFrJAaWUZCkH1lOWAZyVJXg+4K2m2OlAQWMaV6ARhKdsraYdJYUbsGLtQpeUki',
  'K9gp2M56wAt7gIw40odFZUnqAETLmBUWL6BVHpeJWzrallZShn2wlk5SHulUCC2lRhKwqN1LbSRojwskdKWlxAglHSDaKYFIxrIK0gP0t48//ZRdnqQP8pQi',
  'WcaucPRvN1nlhpe58ArnsJaOeAWkVWG9F1cImF4SxI3h6F8CpqTYE2VETFFdws4Ih1+zRXVxS1djZ8KmNO1xIx2tSIb1QDgXQmRkkj6gJ5VRbEQciUy1ObL4',
  'Xyy7hUYW/5ClBcz4Q4YTMEESxNLYAYSWUn0sY8p2GskqmZaACcayvABk7saY3r245d7wJ+E+/ZQ+nJGuA/Txym/XgX/0dYD+eh7pAdorcg94v/XAP6EHYNgD',
  'SO0B9FsO/DN6ALEesI0x5QN5UhnG1rdUPn5rWajl3vA4u08/pc896aNK+nSRPhCkz/ASX02MnSigzc0xtQyylhKcyf+C2paxCVYSGAjadTol20G6diipYC0l',
  'w3SugDnc9ZhAw1iwnfWAF/aAN6Z84ClUsoxha1oqH7+1LNRyb3hgIukBj8S79OHaUhnF1rVUPn5rWajl3vCESdoDJDnkD1cqY9i6luZvLd+k5d7wSE7aA2SM',
  'kj5cVypj2JqWysdvLQu13Ps1W174sDFZ3V/1m/SVC77mhv8+OP0hXWAw3zbGRivtz9g3422yBXbS3y9UtqZ9f5J/x7h8MVCAMd72EjCegIK/IQnGjGG2S9ag',
  'JI5kDkq3570kkJmk5WbQwmpcjCMuGglQQPZQAgnJSCBCois6CZNEaubbIIFjysQQWfYRX1Paw99/ma60Wn8iC0K7/L/MVJs+e9eDvGu048tp9vIRe4WKrBp9',
  'WMUQ7UY9fKmFLiQJ5wuSt7TIpuiwPD6DLFkenU0EpfLoJCJXKudno8lA8WmBSK6Jz5STjTJEq9j7W/xlrT0sujG1/c3GFDvlpRETtFKOZiDwTAAwgfh0Ke1h',
  'DHF7i7W3EtYqxy/E7SFrjxIekV5vQ0J7OyRgiK5VXpCO25shY+4lpH3zVSAcCvCD6Syti4ibw7fjmKdpnBlff/31/wHewMJz'
].join('');

const EXPECTED_FILES = [
  'wave7-anti-addiction.json',
  'wave7-club-groupon.json',
  'wave7-cooldowns.json',
  'wave7-craft-bet.json',
  'wave7-draft-duel.json',
  'wave7-formation-core.json',
  'wave7-inspect-lookup.json',
  'wave7-meditation.json',
  'wave7-simple-shops.json',
  'wave7-teamfight-points.json',
  'wave7-wood-war.json',
];

function parseArgs(argv) {
  const opts = { only: null, outDir: null };
  for (const arg of argv) {
    if (arg.startsWith('--only=')) opts.only = arg.slice('--only='.length).trim();
    else if (arg.startsWith('--out-dir=')) opts.outDir = arg.slice('--out-dir='.length).trim();
    else throw new Error(`未知参数：${arg}（支持 --only=<文件名> 与 --out-dir=<目录>）`);
  }
  return opts;
}

function main() {
  const opts = parseArgs(process.argv.slice(2));
  const bundle = JSON.parse(inflateSync(Buffer.from(PAYLOAD_B64, 'base64')).toString('utf8'));
  const keys = Object.keys(bundle).sort();

  if (JSON.stringify(keys) !== JSON.stringify(EXPECTED_FILES)) {
    throw new Error(`内嵌种子清单与期望 11 个文件不一致：${JSON.stringify(keys)}`);
  }
  if (opts.only !== null && !EXPECTED_FILES.includes(opts.only)) {
    throw new Error(`--only 指定的文件名不在白名单内：${opts.only}（合法值：${EXPECTED_FILES.join(', ')}）`);
  }

  const scriptDir = path.dirname(fileURLToPath(import.meta.url));
  const outDir = opts.outDir
    ? path.resolve(process.cwd(), opts.outDir)
    : path.resolve(scriptDir, '..', '..', 'data', 'tables', 'seed');

  mkdirSync(outDir, { recursive: true });
  const targets = opts.only !== null ? [opts.only] : EXPECTED_FILES;
  for (const filename of targets) {
    const content = JSON.stringify(bundle[filename], null, 2) + '\n';
    const dest = path.join(outDir, filename);
    writeFileSync(dest, content, 'utf8');
    process.stdout.write(`[emit-wave7-seeds] wrote ${dest} (${Buffer.byteLength(content, 'utf8')} bytes)\n`);
  }
  process.stdout.write(`[emit-wave7-seeds] 完成：共写出 ${targets.length} 个种子文件。\n`);
}

main();
```

**（4）生成后自检命令（在 worktree 根目录 PowerShell 执行，必须全部 PASS）**

```powershell
# 1) 执行生成（正式写进仓库 data/tables/seed）
node scripts/extract/emit-wave7-seeds.mjs
if ($LASTEXITCODE -ne 0) { throw '种子生成脚本执行失败' }

# 2) 核对 11 个文件全部存在、可解析且核心数组条数与真值表一致
node -e "
const fs = require('fs');
const path = require('path');
const dir = path.join(process.cwd(), 'data', 'tables', 'seed');
const expectLengths = {"wave7-anti-addiction.json": {"adviceRows": 4}, "wave7-club-groupon.json": {"newTemplates": 40, "legacyTemplates": 11}, "wave7-cooldowns.json": {"cooldowns": 6, "battleCds": 15}, "wave7-craft-bet.json": {"betDefs": 7, "betBonusRows": 30, "betPointParams": 15, "craftSupportBonusRows": 45}, "wave7-draft-duel.json": {}, "wave7-formation-core.json": {"pieces": 10, "upgrades": 100, "upgradeResources": 18}, "wave7-inspect-lookup.json": {"achievements": 14}, "wave7-meditation.json": {"meditationExps": 110}, "wave7-simple-shops.json": {"items": 6}, "wave7-teamfight-points.json": {"teamfightPoints": 18, "teamfightBonuses": 52}, "wave7-wood-war.json": {"templates": 32}};
const files = Object.keys(expectLengths);
for (const f of files) {
  const p = path.join(dir, f);
  if (!fs.existsSync(p)) throw new Error('缺少种子文件 ' + p);
  const obj = JSON.parse(fs.readFileSync(p, 'utf8'));
  for (const [k, n] of Object.entries(expectLengths[f])) {
    if (!Array.isArray(obj[k]) || obj[k].length !== n) throw new Error(f + ' 的 ' + k + ' 长度异常：期望 ' + n + ' 实际 ' + (obj[k] ? obj[k].length : '非数组'));
  }
  console.log('[OK]', f);
}
console.log('ALL 11 SEED FILES VERIFIED OK');
"
```

> **铁律提醒**：种子 JSON 是运行时配置真值，**允许提交进 git**（各卡读取依赖它们），提交前确认这 11 个文件都在 `git status` 的新增/修改清单中且没被误加到 `.gitignore`。不要在各分支上手工编辑这 11 个 JSON 里的数值 —— 若发现需要调整产品拍板参数（如竞猜时间窗偏移测试），测试偏移用服务端环境变量（如 `WAVE7_BET_CLOCK_OFFSET_MS`）或测试代码 mock 时间实现，不改真值种子本体。

---

### 附录 B 正文引用的原版 `texts` 清洗文案快照

> 数据来源：`js-origin` 解码真值表 `texts`（`id` + `text_chs` 字段），下表「清洗后中文原文」已剥离原版富文本颜色控制码（如 `#c=CC66FF`、`#c=ccffff`、`#b0`/`#b1` 等），换行在表格中用 `<br>` 表示。
> 各任务卡运行时通过 `stripOriginalRichText` / `formatOriginalText` 处理种子中或表中的文案，或直接使用各卡种子 `texts` 字典中已清洗的快照。执行 agent 在写 toast/提示语时直接对照本表引用中文原文，**不要照抄带 `#c=` 的未清洗字符串**（后端或前端展示前必须经清洗，种子中 `wave7-craft-bet.json` 的 `texts` 已是清洗后版本）。

| 文案 ID | 原表 `name` 标识 | 清洗后中文原文（已剥离 `#c=` 等富文本控制码） |
| --- | --- | --- |
| 100 | `—` | `玩家{0}还不是你的好友，你不能与他交互。` |
| 110 | `—` | `恭喜%s将%s升阶至%s` |
| 119 | `—` | `%s在比武大会中获得了%d连胜，已经主宰了整场比武！！！` |
| 150 | `—` | `法宝降级` |
| 152 | `—` | `主城协助降妖奖励` |
| 156 | `—` | `宝箱去除` |
| 191 | `—` | `建筑拆除` |
| 192 | `—` | `蓝魂换紫魂` |
| 200 | `—` | `采石金镐` |
| 225 | `—` | `宝石卸下` |
| 256 | `—` | `(已激活)` |
| 300 | `—` | `#b=1页面#b=0被您的浏览器拦截！#大哭<br>请按住ctrl键再次点击，或关闭浏览器拦截功能。#害羞` |
| 338 | `—` | `Vàng tam phát` |
| 400 | `—` | `等 级` |
| 568 | `med_exp` | `经验` |
| 606 | `—` | `（原表为空字符串）` |
| 745 | `saved_full` | `保存战报数量已满，无法继续保存` |
| 756 | `warning_in_battle` | `目前正在战斗中，请退出战斗后再点击` |
| 759 | `saved_full2` | `战斗保存已满，请在战报管理中对此战役进行保存管理。` |
| 914 | `—` | `（原表为空字符串）`（空行，故 74 防沉迷 1h 提醒改用 `texts 20004`） |
| 20004 | `—` | `您累计在线时间已满{0}小时。` |
| 20005 | `—` | `您已经进入疲劳游戏时间，您的游戏收益将降为正常值的50％，为了您的健康，请尽快下线休息，做适当身体活动，合理安排学习生活。` |
| 20006 | `—` | `防沉迷` |
| 20075 | `—` | `观看` |
| 20076 | `—` | `复制` |
| 20091 | `—` | `战报不存在` |
| 20092 | `—` | `查看战报出错` |
| 20183 | `—` | `战斗冷却` |
| 20469 | `—` | `激活需要{0}战魂` |
| 20544 | `—` | `木人机关战斗中，需要与连续不断上场的木人进行战斗，战斗持续10回合。成功击败5波敌人后，下次可挑战更高级的木人，奖励更丰富。<br>  玩家每天挑战次数不限，当天最佳战绩参与排名结算。每天20:00依据玩家排名发放奖励。` |
| 20545 | `—` | `玩法说明` |
| 20547 | `—` | `等级:` |
| 20575 | `—` | `您将成为` |
| 20576 | `—` | `第{0}层` |
| 20578 | `—` | `第{0}层({1}级)` |
| 20579 | `—` | `{0}名以外` |
| 20580 | `no_dummy_troop` | `恭喜您通关所有木人机关关卡。更多关卡尽请期待。` |
| 20581 | `—` | `战绩排名奖励:<br>第{0}名　　{1}经验值　　{2}声望` |
| 20582 | `—` | `挑战等级奖励：<br>第{0}层　　{1}经验值` |
| 20583 | `—` | `消灭敌人奖励：<br>{0}波敌人　　{1}经验值` |
| 20585 | `—` | `总奖励:<br>{0}经验值` |
| 20636 | `—` | `今日已用完快速挑战，每天20:00刷新快速挑战` |
| 20641 | `—` | `无法进行快速挑战` |
| 20738 | `—` | `支持成功。如果您支持的选手获胜，您将获得支持奖励。` |
| 20739 | `—` | `比赛已经开始，无法支持。` |
| 20740 | `—` | `{0}万钱币` |
| 21258 | `—` | `对方正忙` |
| 21295 | `—` | `切磋已取消` |
| 21296 | `—` | `当前状态不能发起切磋` |
| 21298 | `—` | `%s在切磋【校场夺帅】中战胜了%s！` |
| 21299 | `—` | `你的等级未到{0}级，{0}级后才可进行校场夺帅切磋。` |
| 21300 | `—` | `对方的等级未到{0}级，{0}级后才可进行校场夺帅切磋。` |
| 21301 | `—` | `对方已下线` |
| 21437 | `—` | `{0}月{1}日5点——{2}月{3}日5点` |
| 21488 | `—` | `已成为` |
| 21489 | `—` | `未成为VIP` |
| 21490 | `—` | `已招募明月仙子(SP)` |
| 21491 | `—` | `未招募明月仙子(SP)` |
| 21506 | `—` | `请通关更多关卡来获取相关系统的开启条件` |
| 21651 | `—` | `已拥有` |
| 21652 | `—` | `此奖励需通过升级灵兽至所需等级方可领取，是否前往升级灵兽获取相关奖励` |
| 21653 | `—` | `请前往主城点击灵气树进行豪华灵气树的扩容` |
| 21654 | `—` | `请前往主城点击商铺进行豪华商铺的扩容` |
| 21660 | `—` | `未成年人在22:00到次日8:00之间无法进行游戏，请下线休息` |
| 33100 | `—` | `竞猜本次武道会的四强选手(各1分,共4分)` |
| 33101 | `—` | `点击题一中的选手进行四强名次的排序，还可进行拖动更换具体排位(各2分,共8分)` |
| 33102 | `—` | `题二顺位排序全对额外加4分,选对3项额外加2分,选对2项额外加1分,选对1项不额外加分` |
| 33106 | `—` | `在16强至决赛的比赛中,在下列阵型里选出被使用次数最多的四个  (各1分,共4分)` |
| 33109 | `—` | `在8强至决赛的比赛中,在下列武将里选出上场次数最多的四名        (各1分,共4分)` |
| 33112 | `—` | `在4强至决赛的比赛中,在下列灵兽技能里选出在第一回合被使用次数最多的四个 (各1分,共4分)` |
| 33118 | `—` | `竞猜本次武道会总决赛的比分（5分）` |
| 33119 | `—` | `武道会押注具体规则：<br>1、玩家等级＞40级可以参加。<br>2、押注预测开启时间<br>a）押注预测为5轮，分别在十六强、八强、四强、半决赛、决赛前开启。<br>b）可进行押注的时间为自武道会决出32强后的每天21：00-次日17：00。<br>c）逾期未进行押注的话系统会自动选出答案。<br>3、分数结算<br>a）每一道押注题都有对应的分数，所选出的答案满足押注题的要求即可得到分数。<br>b）在武道会结束后，会对所有玩家按照答题得到分数来排名。<br>c）系统会按照排名发放对应的奖励。<br>4、押注预测奖励<br>最终得到的押注积分是根据当前排名以及人数来分配的。排名越靠前，获得的积分越多。<br>    冠军：大量押注积分（可在押注商店兑换商品）、5级符石*2、金钻*5000<br>    亚军：中量押注积分、5级符石*1、金钻*4000<br>    季军：中量押注积分、4级符石*4、金钻*3500<br>    殿军：中量押注积分、4级符石*3、金钻*3000<br>    第5名：少量押注积分、4级符石*2、金钻*2500<br>    第6名：少量押注积分、4级符石*1、金钻*2000<br>    第7名：少量押注积分、3级符石*4、金钻*1800<br>    第8名：少量押注积分、3级符石*3、金钻*1600<br>    第9名：少量押注积分、3级符石*2、金钻*1400<br>    第10名：少量押注积分、3级符石*1、金钻*1200<br>    第11名：少量押注积分、2级符石*4、金钻*1000<br>    第12名：少量押注积分、2级符石*3、金钻*800<br>    第13名：少量押注积分、2级符石*2、金钻*700<br>    第14名：少量押注积分、2级符石*1、金钻*600<br>    第15名：少量押注积分、1级符石*4、金钻*500` |
| 33122 | `—` | `第{0}轮题共获得{1}分。` |

---

### 附录 C 原版协议 `cmd` 溯源速查表

> **极其重要的架构边界声明**：本重制版客户端与服务端通信**全部走 HTTP REST `/api/v1/*` + JSON（Zod 校验）**，**不使用、不实现原版的 TCP 二进制 Protobuf 长连接协议**。
> 下表仅用于：
> 1. 溯源理解原版某个玩法「上行请求了什么命令 / 服务器下发了什么结果」；
> 2. 需要查阅原版请求/响应字段含义时，直接按「原版 `.cs` 文件路径」列到 `E:\google\workspace\js\js-origin\<相对路径>` 用只读方式打开查看。
>
> **严禁执行 agent 根据本表去编写 socket 二进制封包、cmd 号分发器或把 `0x` 命令字写进前端 HTTP 请求头当路由用！** 下表所有命令字与十进制换算均由脚本 `int(hex, 16)` 计算并与磁盘真实 `.cs` 文件逐一核对（十进制列 = 十六进制列的真实十进制值；含 `Debug` 的 GM 调试协议已主动剔除）。

#### 01 战斗冷却（`T7-A1`）

对应重制版：冷却查询/元宝清除走 01 的 REST 接口与冷却账本 service（`wave7-cooldowns.json`）；原版 `CSCooldownClear` 用于「元宝清除冷却」，清冷却请求必须带幂等 `requestId` 并走 `player_consume_ledger` 幂等流水。

| 命令字（十六进制） | 十进制 cmd | 原版协议类名 | 方向 | 原版 `.cs` 文件路径（相对 `js-origin`） |
| --- | --- | --- | --- | --- |
| `0x20` | 32 | `CSCooldownClear` | 客户端 → 服务器 | `source/pbdata/game/net/data/CtoS/CSCooldownClear_0x20.cs` |
| `0x20` | 32 | `SCCooldownClear` | 服务器 → 客户端 | `source/pbdata/game/net/data/StoC/SCCooldownClear_0x20.cs` |
#### 41 木人桩挑战（`T7-A2`）

对应重制版：木人信息/挑战/领奖/快速挑战全部走 `T7-A2` 的 6 个 REST 端点（`routes/wood-war.ts`），战斗使用服务端权威种子，不发送二进制协议。

| 命令字（十六进制） | 十进制 cmd | 原版协议类名 | 方向 | 原版 `.cs` 文件路径（相对 `js-origin`） |
| --- | --- | --- | --- | --- |
| `0x264` | 612 | `CSDummyChallengeInfo` | 客户端 → 服务器 | `source/pbdata/game/net/data/CtoS/CSDummyChallengeInfo_0x264.cs` |
| `0x264` | 612 | `SCDummyChallengeInfo` | 服务器 → 客户端 | `source/pbdata/game/net/data/StoC/SCDummyChallengeInfo_0x264.cs` |
| `0x265` | 613 | `CSDummyChallengeFight` | 客户端 → 服务器 | `source/pbdata/game/net/data/CtoS/CSDummyChallengeFight_0x265.cs` |
| `0x265` | 613 | `SCDummyChallengeFight` | 服务器 → 客户端 | `source/pbdata/game/net/data/StoC/SCDummyChallengeFight_0x265.cs` |
| `0x266` | 614 | `CSDummyChallengeGetReward` | 客户端 → 服务器 | `source/pbdata/game/net/data/CtoS/CSDummyChallengeGetReward_0x266.cs` |
| `0x266` | 614 | `SCDummyChallengeGetReward` | 服务器 → 客户端 | `source/pbdata/game/net/data/StoC/SCDummyChallengeGetReward_0x266.cs` |
| `0x268` | 616 | `CSDummyChallengeFastComplete` | 客户端 → 服务器 | `source/pbdata/game/net/data/CtoS/CSDummyChallengeFastComplete_0x268.cs` |
| `0x268` | 616 | `SCDummyChallengeFastComplete` | 服务器 → 客户端 | `source/pbdata/game/net/data/StoC/SCDummyChallengeFastComplete_0x268.cs` |
#### 42 打坐冥想（`T7-A3`）

对应重制版：开始/结束与领取冥想经验走 `routes/idle-meditation.ts` REST 接口，与既有 WP9 府邸 `player_meditation` 完全隔离。

| 命令字（十六进制） | 十进制 cmd | 原版协议类名 | 方向 | 原版 `.cs` 文件路径（相对 `js-origin`） |
| --- | --- | --- | --- | --- |
| `0x15B` | 347 | `CSMeditationEnd` | 客户端 → 服务器 | `source/pbdata/game/net/data/CtoS/CSMeditationEnd_0x15b.cs` |
| `0x15B` | 347 | `SCMeditationEnd` | 服务器 → 客户端 | `source/pbdata/game/net/data/StoC/SCMeditationEnd_0x15b.cs` |
| `0x15C` | 348 | `CSMeditationStart` | 客户端 → 服务器 | `source/pbdata/game/net/data/CtoS/CSMeditationStart_0x15c.cs` |
| `0x15C` | 348 | `SCMeditationStart` | 服务器 → 客户端 | `source/pbdata/game/net/data/StoC/SCMeditationStart_0x15c.cs` |
#### 62 预设武将公平选将切磋（`T7-D1`）

对应重制版：既有经典预设对决走 WP15 `/preset-duels/*`；新 Draft 公平选将切磋走 `routes/wave7-draft-duel.ts`（邀请/接受/选将/布阵/结算 REST + 会话状态轮询/推送）。

| 命令字（十六进制） | 十进制 cmd | 原版协议类名 | 方向 | 原版 `.cs` 文件路径（相对 `js-origin`） |
| --- | --- | --- | --- | --- |
| `0x2A7` | 679 | `CSPresetDuelInvite` | 客户端 → 服务器 | `source/pbdata/game/net/data/CtoS/CSPresetDuelInvite_0x2A7.cs` |
| `0x2A7` | 679 | `SCPresetDuelInvite` | 服务器 → 客户端 | `source/pbdata/game/net/data/StoC/SCPresetDuelInvite_0x2A7.cs` |
| `0x2A8` | 680 | `CSPresetDuel` | 客户端 → 服务器 | `source/pbdata/game/net/data/CtoS/CSPresetDuel_0x2A8.cs` |
| `0x2A8` | 680 | `SCPresetDuel` | 服务器 → 客户端 | `source/pbdata/game/net/data/StoC/SCPresetDuel_0x2A8.cs` |
#### 63 好友详情侦察 Inspect（`T7-C2`）

对应重制版：Inspect 聚合走 `routes/inspect-player.ts` 只读接口，一次拉取被查看玩家多页签公开信息（对应原版 `CSInspect` 系列多协议合并为强类型 Zod 响应）。

| 命令字（十六进制） | 十进制 cmd | 原版协议类名 | 方向 | 原版 `.cs` 文件路径（相对 `js-origin`） |
| --- | --- | --- | --- | --- |
| `0x159` | 345 | `CSInspect` | 客户端 → 服务器 | `source/pbdata/game/net/data/CtoS/CSInspect_0x159.cs` |
| `0x159` | 345 | `SCInspect` | 服务器 → 客户端 | `source/pbdata/game/net/data/StoC/SCInspect_0x159.cs` |
| `0x15A` | 346 | `CSInspectGenInfo` | 客户端 → 服务器 | `source/pbdata/game/net/data/CtoS/CSInspectGenInfo_0x15a.cs` |
| `0x15A` | 346 | `SCInspectGenInfo` | 服务器 → 客户端 | `source/pbdata/game/net/data/StoC/SCInspectGenInfo_0x15a.cs` |
| `0x271` | 625 | `CSInspectAchievement` | 客户端 → 服务器 | `source/pbdata/game/net/data/CtoS/CSInspectAchievement_0x271.cs` |
| `0x271` | 625 | `SCInspectAchievement` | 服务器 → 客户端 | `source/pbdata/game/net/data/StoC/SCInspectAchievement_0x271.cs` |
#### 70 战报管理与分享（`T7-C1`）

对应重制版：战报列表、收藏、分享 token、带 token 查看与公开 URL 回放走 `routes/wp15-social.ts` 内新增/既有 REST 端点，不回滚聊天与战报表。

| 命令字（十六进制） | 十进制 cmd | 原版协议类名 | 方向 | 原版 `.cs` 文件路径（相对 `js-origin`） |
| --- | --- | --- | --- | --- |
| `0x260` | 608 | `CSBattleReportList` | 客户端 → 服务器 | `source/pbdata/game/net/data/CtoS/CSBattleReportList_0x260.cs` |
| `0x260` | 608 | `SCBattleReportList` | 服务器 → 客户端 | `source/pbdata/game/net/data/StoC/SCBattleReportList_0x260.cs` |
| `0x261` | 609 | `CSBattleReportSave` | 客户端 → 服务器 | `source/pbdata/game/net/data/CtoS/CSBattleReportSave_0x261.cs` |
| `0x261` | 609 | `SCBattleReportSave` | 服务器 → 客户端 | `source/pbdata/game/net/data/StoC/SCBattleReportSave_0x261.cs` |
| `0x262` | 610 | `CSBattleReportPublic` | 客户端 → 服务器 | `source/pbdata/game/net/data/CtoS/CSBattleReportPublic_0x262.cs` |
| `0x263` | 611 | `CSBattleReportShow` | 客户端 → 服务器 | `source/pbdata/game/net/data/CtoS/CSBattleReportShow_0x263.cs` |
#### 57/58 组队积分与旧商店（`T7-D2`）

对应重制版：团队争霸信息走 WP13 既有 `/wp13/...` 接口（本卡在其中接入积分发放），旧商店走 `routes/wave7-teamfight-shop.ts` 的 `/simple-shop/items` 与 `/simple-shop/buy`（内部参数 `shopType=1|2`）。

| 命令字（十六进制） | 十进制 cmd | 原版协议类名 | 方向 | 原版 `.cs` 文件路径（相对 `js-origin`） |
| --- | --- | --- | --- | --- |
| `0x3D7` | 983 | `CSSimpleShopBuy` | 客户端 → 服务器 | `source/pbdata/game/net/data/CtoS/CSSimpleShopBuy_0x3D7.cs` |
| `0x3D7` | 983 | `SCSimpleShopBuy` | 服务器 → 客户端 | `source/pbdata/game/net/data/StoC/SCSimpleShopBuy_0x3D7.cs` |
| `0x640` | 1600 | `CSCrossTeamFightInfo` | 客户端 → 服务器 | `source/pbdata/game/net/data/CtoS/CSCrossTeamFightInfo_0x640.cs` |
| `0x640` | 1600 | `SCCrossTeamFightInfo` | 服务器 → 客户端 | `source/pbdata/game/net/data/StoC/SCCrossTeamFightInfo_0x640.cs` |
| `0x64D` | 1613 | `CSCrossTeamFightCityInfo` | 客户端 → 服务器 | `source/pbdata/game/net/data/CtoS/CSCrossTeamFightCityInfo_0x64D.cs` |
| `0x64D` | 1613 | `SCCrossTeamFightCityInfo` | 服务器 → 客户端 | `source/pbdata/game/net/data/StoC/SCCrossTeamFightCityInfo_0x64D.cs` |
| `0x653` | 1619 | `CSCrossTeamFightRankList` | 客户端 → 服务器 | `source/pbdata/game/net/data/CtoS/CSCrossTeamFightRankList_0x653.cs` |
| `0x653` | 1619 | `SCCrossTeamFightRankList` | 服务器 → 客户端 | `source/pbdata/game/net/data/StoC/SCCrossTeamFightRankList_0x653.cs` |
#### 59 跨服争霸竞猜与助威（`T7-D3`）

对应重制版：押注提交、赛季状态、答案揭晓、排名礼包领取与助威领奖全部走 `routes/wave7-craft-bet.ts`；助威动作本身复用 WP13 既有 `supportCraftPlayer`（原版 `CSWorldCraftPlayerSupport` / `CSCrossCraftPlayerSupport` 对应语义）。

| 命令字（十六进制） | 十进制 cmd | 原版协议类名 | 方向 | 原版 `.cs` 文件路径（相对 `js-origin`） |
| --- | --- | --- | --- | --- |
| `0x3D4` | 980 | `SCCraftWorldBetOpen` | 服务器 → 客户端 | `source/pbdata/game/net/data/StoC/SCCraftWorldBetOpen_0x3D4.cs` |
| `0x3D5` | 981 | `CSCraftWorldBetDoChoice` | 客户端 → 服务器 | `source/pbdata/game/net/data/CtoS/CSCraftWorldBetDoChoice_0x3D5.cs` |
| `0x3D5` | 981 | `SCCraftWorldBetDoChoice` | 服务器 → 客户端 | `source/pbdata/game/net/data/StoC/SCCraftWorldBetDoChoice_0x3D5.cs` |
| `0x3D6` | 982 | `SCCraftWorldBetWinInfo` | 服务器 → 客户端 | `source/pbdata/game/net/data/StoC/SCCraftWorldBetWinInfo_0x3D6.cs` |
| `0x607` | 1543 | `CSCrossCraftSupports` | 客户端 → 服务器 | `source/pbdata/game/net/data/CtoS/CSCrossCraftSupports_0x607.cs` |
| `0x607` | 1543 | `SCCrossCraftSupports` | 服务器 → 客户端 | `source/pbdata/game/net/data/StoC/SCCrossCraftSupports_0x607.cs` |
| `0x608` | 1544 | `CSCrossCraftSupportRank` | 客户端 → 服务器 | `source/pbdata/game/net/data/CtoS/CSCrossCraftSupportRank_0x608.cs` |
| `0x608` | 1544 | `SCCrossCraftSupportRank` | 服务器 → 客户端 | `source/pbdata/game/net/data/StoC/SCCrossCraftSupportRank_0x608.cs` |
| `0x609` | 1545 | `CSCrossCraftPlayerSupport` | 客户端 → 服务器 | `source/pbdata/game/net/data/CtoS/CSCrossCraftPlayerSupport_0x609.cs` |
| `0x609` | 1545 | `SCCrossCraftPlayerSupport` | 服务器 → 客户端 | `source/pbdata/game/net/data/StoC/SCCrossCraftPlayerSupport_0x609.cs` |
| `0x60B` | 1547 | `SCCrossCraftPlayerSupportResult` | 服务器 → 客户端 | `source/pbdata/game/net/data/StoC/SCCrossCraftPlayerSupportResult_0x60B.cs` |
| `0x637` | 1591 | `CSWorldCraftSupports` | 客户端 → 服务器 | `source/pbdata/game/net/data/CtoS/CSWorldCraftSupports_0x637.cs` |
| `0x637` | 1591 | `SCWorldCraftSupports` | 服务器 → 客户端 | `source/pbdata/game/net/data/StoC/SCWorldCraftSupports_0x637.cs` |
| `0x639` | 1593 | `CSWorldCraftPlayerSupport` | 客户端 → 服务器 | `source/pbdata/game/net/data/CtoS/CSWorldCraftPlayerSupport_0x639.cs` |
| `0x639` | 1593 | `SCWorldCraftPlayerSupport` | 服务器 → 客户端 | `source/pbdata/game/net/data/StoC/SCWorldCraftPlayerSupport_0x639.cs` |
#### 71 俱乐部团购福利会（`T7-E71`）

对应重制版：状态聚合查询与领奖走 `routes/wave7-club-groupon.ts`；`CSGroupOnRefresh` 对应拉取面板状态，`CSGroupOnGetAward`（旧版）与 `CSGroupOnNewGetAward`（新版）由本卡统一按 `activeEdition` 映射到同一防重领奖 service。

| 命令字（十六进制） | 十进制 cmd | 原版协议类名 | 方向 | 原版 `.cs` 文件路径（相对 `js-origin`） |
| --- | --- | --- | --- | --- |
| `0x396` | 918 | `CSGroupOnRefresh` | 客户端 → 服务器 | `source/pbdata/game/net/data/CtoS/CSGroupOnRefresh_0x396.cs` |
| `0x396` | 918 | `SCGroupOnRefresh` | 服务器 → 客户端 | `source/pbdata/game/net/data/StoC/SCGroupOnRefresh_0x396.cs` |
| `0x397` | 919 | `CSGroupOnGetAward` | 客户端 → 服务器 | `source/pbdata/game/net/data/CtoS/CSGroupOnGetAward_0x397.cs` |
| `0x397` | 919 | `SCGroupOnGetAward` | 服务器 → 客户端 | `source/pbdata/game/net/data/StoC/SCGroupOnGetAward_0x397.cs` |
| `0x398` | 920 | `SCGroupOnServerRefresh` | 服务器 → 客户端 | `source/pbdata/game/net/data/StoC/SCGroupOnServerRefresh_0x398.cs` |
| `0x3B7` | 951 | `CSGroupOnNewGetAward` | 客户端 → 服务器 | `source/pbdata/game/net/data/CtoS/CSGroupOnNewGetAward_0x3B7.cs` |
| `0x3B7` | 951 | `SCGroupOnNewGetAward` | 服务器 → 客户端 | `source/pbdata/game/net/data/StoC/SCGroupOnNewGetAward_0x3B7.cs` |
#### 74 防沉迷（`T7-E74`）

对应重制版：默认关闭；开启时通过 `GET /anti-addiction/status` 与 `POST /anti-addiction/heartbeat` 驱动客户端 `<AntiAddictionHost />` 弹窗（对应原版 `SCFCM` 服务端主动下发防沉迷指令的语义，此处改为客户端心跳驱动、服务端权威裁决）。

| 命令字（十六进制） | 十进制 cmd | 原版协议类名 | 方向 | 原版 `.cs` 文件路径（相对 `js-origin`） |
| --- | --- | --- | --- | --- |
| `0x06` | 6 | `SCFCM` | 服务器 → 客户端 | `source/pbdata/game/net/data/StoC/SCFCM_0x06.cs` |

#### 无专属玩法协议的 4 项说明（06 / 72 / 73 / 78 与 D-01）

| 项目 | 原版协议事实（已核实） | 本重制版网络层落地方式 |
| --- | --- | --- |
| **06 洛书阵核（`T7-B1`）** | **原版无 `FormationCore` 网络协议**（`part_06` §2 实证：仅 `source/dbdata/game/net/data/StoC/` 下有 `db_formation_core_initialization` 等 5 个运行时镜像结构表，无 `FormationCore` 请求/响应协议类，客户端逻辑也未在包内） | 本重制版在阵型接口之外新增 `routes/wave7-formation-core.ts`（7 个 REST 端点：初始化/状态查询/摆放/卸下或移动/升级/突破或凝练/分解等，具体端点列表以 `T7-B1` §5/§6 为准） |
| **72 点将台（`T7-E72`）** | 原版 `DianJiangTaiUI` 三卡（神将录/将星录/名将录）跳转已有养成子系统；`_cardlottery_check` 仅作为开启等级（Lv.80）条件字段；协议目录无 `Dianjiang`/`CardLottery` 命名协议类 | 新增唯一只读聚合接口 `GET /api/v1/dianjiangtai/summary`（返回三卡解锁/红点状态）；点击卡片直接跳转前端 WP8 已有面板（复用 WP8 现有 REST 接口），零新增写协议 |
| **73 小秘书（`T7-E73`）** | 原版 `SecretaryUI.cs` 为纯客户端本地功能入口聚合面板（按功能开启等级过滤图标并跳转对应 UI），**无专属玩法网络协议** | 本重制版同样 **零新增后端接口、零数据库表**，纯前端 `openModal` 跳转已有面板 |
| **78 武将 VO / D-01 视听专项（`T7-E78` / `T7-ED01`）** | 音频资源与立绘/动态立绘均为本地静态资产与资源加载，不属于玩法逻辑网络命令（原版 93 个音频文件全是 SFX/BGM，无武将语音 cmd） | 纯前端静态资源加载：`apps/client/src/audio/voice-cues.json` 指向 `/assets/audio/voice_v2/*.mp3`；立绘由 `hero-visual-index.generated.json` 指向 `/anime-heroes/...`；均经 CDN/Vite 静态服务分发，零新 REST 接口 |
