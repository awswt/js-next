# 服务端技术债登记册

- **最后更新**：2027-01-01（基线升级至 `main` `4316fdf`，`PARITY-F01`～`F12` 已全部合入；补登五层穿透审计新增项 `TD-SRV-054`～`TD-SRV-066`；**Wave M0 后端止血落地**：`TD-SRV-017/038/052/054`～`060` 转 `VERIFIED_CLOSED`，新增遗留项 `TD-SRV-067`～`072`，详见 [JS_ORIGIN_MIGRATION_GAP_AND_PLAN.md](./JS_ORIGIN_MIGRATION_GAP_AND_PLAN.md) 与 [ADR-20261231-07/08](./memory/DECISIONS.md)）
- **权威声明**：本册与实际代码仓库为服务端技术债的**唯一权威真源**；`docs/archive/` 下历史任务单与旧差异总账已归档禁读，凡冲突一律以本册及实际代码为准。
- **范围**：所有待定、暂缓、未证实、推断实现、未接入公式、未消费数据、未实测迁移或与产品口径不一致的**服务端 / 共享权威逻辑**问题，覆盖玩法-功能、奖励发放、扣费/次数、解锁门禁、资源账本、数据表与迁移。
- **维护规则**：新增发现必须登记编号；关闭时更新状态与关闭证据，**不删除历史条目**。任务单、提交说明、审计报告须引用本册编号。

## 状态图例

| 状态 | 含义 |
| --- | --- |
| `OPEN` | 待产品/原版核实，或待补齐实现；对应规则未闭环 |
| `DEFERRED` | 已拍板暂缓/暂不排期，保留登记，恢复时须重新评估 |
| `ACCEPTED` | 已拍板保留现状，作为已知差异跟踪，不得在未复核时改动 |
| `PENDING_IMPL` | 已拍板待实现（决策已定，代码/数据未落地） |
| `VERIFIED_CLOSED` | 已核实无债务或已完成关闭，仅作历史记录 |

## 统计概览

| 模块 | 编号区间 | 条目数 | 主要状态 |
| --- | --- | --- | --- |
| F-05 驰援（已合入） | TD-SRV-001～007 | 7 | OPEN 6 / ACCEPTED 1 |
| F-06 国战子系统（已合入） | TD-SRV-008～017 | 10 | OPEN 1 / DEFERRED 4 / ACCEPTED 4 / VERIFIED_CLOSED 1 |
| F-01 练功/试炼（在研） | TD-SRV-018～022 | 5 | OPEN 5 |
| F-02 活跃活动任务（在研） | TD-SRV-023～028 | 6 | OPEN 6 |
| F-03 强袭商店（在研） | TD-SRV-029～034 | 6 | OPEN 6 |
| F-04 珍宝阁/英雄帖（在研） | TD-SRV-035～040 | 6 | OPEN 5 / VERIFIED_CLOSED 1 |
| 跨域数据/产品口径/尾项 | TD-SRV-041～053 | 13 | CLOSED 6 / OPEN 4 / ACCEPTED 1 / DEFERRED 1 / VERIFIED_CLOSED 1 |
| 五层穿透审计新增（Wave M0–M3） | TD-SRV-054～066 | 13 | OPEN 4 / PENDING_IMPL 2 / VERIFIED_CLOSED 7（按 ADR-20261231-07 分波次清零） |
| Wave M0 遗留项 | TD-SRV-067～072 | 6 | OPEN 6 |
| **合计** |  | **72** |  |

---

## 一、F-05 驰援（已合入 `main`）

| 编号 | 玩法/功能 | 类型 | 问题与现状 | 证据 | 状态 / 关闭条件 |
| --- | --- | --- | --- | --- | --- |
| TD-SRV-001 | 驰援活动日历 | 玩法/门禁 | 服务端固定 `RESCUE_DEFAULT_SHOP_ID = 3`，没有活动日历/期次选择；所有玩家始终读取同一期商店与活动配置。 | `packages/shared/src/formulas/wp13-rescue.ts:35`；`apps/server/src/services/wp13-guild-nation.ts` 中 `periodKey = String(RESCUE_DEFAULT_SHOP_ID)`（`buyRescueShopItem`，约 :5713） | `OPEN`：确认原版 `rescue` 活动是否有期次/开关；若只有常驻则登记为已确认，否则补日历门禁与期次数据。 |
| TD-SRV-002 | 驰援升星抽样 | 奖励/玩法 | `rollRescueLevelup` 把 `rescue_refresh_levelup_chances` 的 `id_levelup` 当升星增量、`chance` 当权重抽样，注释标 `inferred`；未用原版 C# 证实。 | `packages/shared/src/formulas/wp13-rescue.ts:206`；`nextRescueBonusLevel` 钳制 12 | `OPEN`：用 `origin_query.py` 核对 `RescueUI`/升级表消费点；补齐正反用例（概率边界、满级钳制）。 |
| TD-SRV-003 | 驰援活动天推进/日切 | 门禁/时间 | `ensureRescueProgress` 按 UTC 日切 `dateKey` 推进 `event_day` 并钳制 1..9，注释标 `inferred`；原版 `Database/Rescue.cs` 为每日五更 05:00 重置，时区口径未对齐。 | `apps/server/src/services/wp13-guild-nation.ts:5021`；`packages/shared/src/formulas/wp13-rescue.ts:299`（`resolveRescueDailyBonus` day 钳制） | `OPEN`：确认活动天起点、时区（UTC vs 本地 05:00）、跨日/断签处理；补跨日 e2e。 |
| TD-SRV-004 | 驰援购买任务重置 | 玩法/门禁 | `buyRescueQuest` 注释 `inferred`：需 10 个普通关全通，取同品质已通关关卡中 `id` 最小者重置；原版具体重置目标与门槛未逐行核对。 | `apps/server/src/services/wp13-guild-nation.ts:5538` | `OPEN`：核对原版购买任务选择逻辑与品质/关卡门槛；补未满足门槛拒绝用例。 |
| TD-SRV-005 | 驰援每日嘉奖 | 奖励 | 每日嘉奖按活动天（1..9）发信物且每日一次；活动天推进口径受 TD-SRV-003 影响，`day` 越界钳制为推断。 | `apps/server/src/services/wp13-guild-nation.ts:5658`（`claimRescueDaily`）；`packages/shared/src/formulas/wp13-rescue.ts:299` | `OPEN`：与 TD-SRV-003 一并关闭；确认每日嘉奖档位与重复领取幂等。 |
| TD-SRV-006 | `rescue_user_armys` 数据表 | 数据 | 表仅在共享 schema 声明（`wp13-guild-nation.schema.ts:980`，字段 `rescue_user_armys: 184`），服务端运行时 0 消费；是未接入还是废弃数据未判定。 | `packages/shared/src/schemas/wp13-guild-nation.schema.ts:980`；服务端 grep 0 消费 | `OPEN`：核对原版 `rescue_user_armys` 用途；接入或按 F-08 清理流程删除 seed/schema 并同步测试。 |
| TD-SRV-007 | GOLD 注释漂移 | 文档/口径 | `wp13-rescue.ts:230` 注释写“GOLD（元宝）”，但 `wp7-economy.ts:53/150` 与 `enums.ts:185` 标签 `GOLD=金币`；代码扣 `GOLD` 与金币口径一致，仅注释错误，非逻辑债务。 | `packages/shared/src/formulas/wp13-rescue.ts:230`；`packages/shared/src/formulas/wp7-economy.ts:53,150`；`packages/shared/src/enums.ts:185` | `ACCEPTED`：仅修注释，不改扣费资源；下次触及该文件时顺手修正。 |

---

## 二、F-06 国战子系统（已合入 `main`）

| 编号 | 玩法/功能 | 类型 | 问题与现状 | 证据 | 状态 / 关闭条件 |
| --- | --- | --- | --- | --- | --- |
| TD-SRV-008 | 国战事件 `type1` 全国击杀里程碑 | 奖励/玩法 | 原版 `nation_event_bonuss` 的 `type1` 为全国击杀里程碑（阈值 10M..4294967295），阈值乘 `level_fix * soldier_ratio`；新版无 nation level、`soldier_ratio` 与全国击杀聚合基础设施，当前服务端只处理 `type2`。 | `nation_event_bonuss` 20 行；`NationEventUI.cs:153-169`；`apps/server/src/services/wp13-guild-nation.ts:2424` 仅 `type: 2` | `DEFERRED`（2026-12-31 拍板暂缓）：补齐国家等级/兵种比例/全国击杀聚合后再接入。 |
| TD-SRV-009 | 国战事件 `type3` 阶段奖 / `type4` 参与奖 | 奖励/门禁 | 原版 `type3`（id15-19，`param0` 0..4）按 `event_phase` 与 `city_count` 计算阶段奖，`type4`（id20）为参与奖；新版无阶段状态与城市计数结算基础设施，未接入。 | `NationEventUI.cs:469-503`；`nation_event_bonuss` id15-20；服务端只接入 `type2` | `DEFERRED`（2026-12-31 拍板暂缓）：补事件阶段与城市计数后接入，并补阶段边界用例。 |
| TD-SRV-010 | 国战事件 `type2` 个人击杀里程碑阈值 | 奖励/门禁 | 服务端按当日累计 `kills` 应用 `type2`，但使用原始 `param0/param1`，**未乘 `level_fix`**；原版 `type2` 阈值乘 `level_fix = ((int)level/10-8)*0.05+1`。新版缺 nation level 来源。 | `apps/server/src/services/wp13-guild-nation.ts:2395-2474`（`resolveNationEventBonus` 调用 :2424）；`NationEventUI.cs:153-169` | `OPEN`：确认 nation level 来源后补 `level_fix` 与阈值缩放；补边界与重复发奖幂等用例。 |
| TD-SRV-011 | `nation_kill_bonuss` 日结排行奖 | 奖励 | 原版按击杀排行 `rank` 发声望（rank1→4000…rank21→100）；共享公式 `resolveNationKillBonus` 已实现但服务端未接入，无日切排行结算任务。 | `packages/shared/src/formulas/wp13-nation-rewards.ts:66`；`NationDailyQuestUI.cs:185-242`；服务端 grep 仅共享公式+测试引用 | `DEFERRED`（2026-12-31 拍板暂缓）：补日切排行快照/结算与幂等后再接入。 |
| TD-SRV-012 | `resolveNationEventSpecial` 特殊奖励公式 | 奖励 | 共享公式按 `level` 匹配 `damage/relive_time/contribution`，但服务端未 import/未调用；仅共享公式与测试存在。 | `packages/shared/src/formulas/wp13-nation-rewards.ts:89`；服务端无引用 | `DEFERRED`（随 TD-SRV-009 阶段/参与奖一并处理）：确认对应原版事件类型后接入或归档。 |
| TD-SRV-013 | 卡牌套装加成 | 玩法/数值 | 服务端 `cardSets` 仅输出 `{setId, cardIds}` 供展示，未给战斗/属性加成；用户已拍板卡牌套装不加战斗数值。 | `apps/server/src/services/wp13-guild-nation.ts:2142-2154` | `ACCEPTED`：若后续改口需补套装数值模型与战斗接入；当前仅展示，不产生数值债务。 |
| TD-SRV-014 | 幻影部队响应接口 | 玩法/协议 | 服务端只实现己方召唤，未实现 `respond`（响应/协防）接口；用户已拍板幻影不做 `respond`、仅己方召唤。 | `apps/server/src/services/wp13-nation-subsystems.ts:536-664` | `ACCEPTED`：如需响应玩法另立任务单；当前按拍板无接口。 |
| TD-SRV-015 | 幻影有效期 1 小时 | 玩法/时间 | `PHANTOM_LIFETIME_MS = 60*60*1000` 为推断值（原版未逐行证实）；用户已拍板保留 1 小时。 | `apps/server/src/services/wp13-nation-subsystems.ts:53,630` | `ACCEPTED`：保留 1 小时；如原版证据更新再评估。 |
| TD-SRV-016 | 幻影部队战斗效果 | 玩法/数值 | 幻影仅写入 `p9_wp13_nation_phantoms` 状态表，无战斗效果/无战斗接入；用户已拍板保留现状。 | `apps/server/src/services/wp13-nation-subsystems.ts:536-664` | `ACCEPTED`：当前仅召唤记录；若后续接入战斗另立任务单。 |
| TD-SRV-017 | F-06 双栈迁移未实测 | 迁移 | F-06 新增 SQLite `0031_wave_f06_nation_subsystems.sql` 与 PG `0029_wave_f06_nation_subsystems.sql`（5 表 2 索引），仅 SQLite e2e 已跑，PG 迁移未在 PG16 实测。 | `apps/server/drizzle/0031_wave_f06_nation_subsystems.sql`；`apps/server/drizzle-pg/0029_wave_f06_nation_subsystems.sql` | `VERIFIED_CLOSED`（2027-01-01，Wave M0）：PG16 实库新库 `jsnext_wave_m0_mig` 执行 drizzle-pg 全量迁移（含 `0029_wave_f06_nation_subsystems.sql` 5 表 2 索引）并跑 `postgres.integration.test.ts` 4/4、`wave7-pg-dialect.test.ts` 6/6、`wave-m0-pg-integration.test.ts` 5/5（含 ensure*Schema 多 handle 重复幂等）、`wave-m0-wp13-idempotency.e2e.test.ts` 7/7 全绿（提交 `4b57b11` / `541bbb2`）。 |

---

## 三、F-01 练功/试炼（在研分支 `feat/parity-f01-trial`，未合入 `main`）

| 编号 | 玩法/功能 | 类型 | 问题与现状 | 证据 | 状态 / 关闭条件 |
| --- | --- | --- | --- | --- | --- |
| TD-SRV-018 | 试炼公式变量 `l` | 奖励/数值 | 试炼奖励公式中的变量 `l` 取值口径未确认，影响奖励计算。 | `docs/plans/PARITY-F01-TRIAL-TASK-LIST.md:56-61,163-166` | `OPEN`：核对原版 C# 公式与调用点，补断言出处。 |
| TD-SRV-019 | 试炼奖励抽取规则 | 奖励 | `enchant(45)/money(50)/fruit(5)` 是权重三选一还是独立概率，以及 `amount..amount_max` 区间规则未证实。 | `docs/plans/PARITY-F01-TRIAL-TASK-LIST.md:56-61,163-166` | `OPEN`：核对原版随机逻辑与表字段；补概率/区间正反用例。 |
| TD-SRV-020 | 试炼日切/层数状态 | 门禁/时间 | 日切是否 05:00、`cur_level` 初始值是否 1、次日是否重置/升层、`trial_rank` 来源均未确定。 | `docs/plans/PARITY-F01-TRIAL-TASK-LIST.md:56-61,163-166` | `OPEN`：确认状态机与日切时区；补跨日与初始状态用例。 |
| TD-SRV-021 | `server_open_trial_awards` 首日/兜底 | 奖励/门禁 | `server_open_trial_awards` 的 `day=0` 是首日还是兜底档位未确认。 | `docs/plans/PARITY-F01-TRIAL-TASK-LIST.md:56-61,163-166` | `OPEN`：核对原版发奖日索引规则。 |
| TD-SRV-022 | 试炼宝箱初始体力 | 玩法/资源 | 宝箱初始 `stamina` 是 4 还是 5 未确认。 | `docs/plans/PARITY-F01-TRIAL-TASK-LIST.md:56-61,163-166` | `OPEN`：核对原版初始值与表行。 |

---

## 四、F-02 活跃活动任务（在研分支 `feat/parity-f02-activity-quests`，未合入 `main`）

| 编号 | 玩法/功能 | 类型 | 问题与现状 | 证据 | 状态 / 关闭条件 |
| --- | --- | --- | --- | --- | --- |
| TD-SRV-023 | 活动任务过窗补领 | 奖励/门禁 | 活动窗口结束后，已达成但未领取的任务能否补领未确定。 | `docs/plans/PARITY-F02-ACTIVITY-QUEST-TASK-LIST.md:65-69,171-176` | `OPEN`：核对原版窗口判定与领奖校验。 |
| TD-SRV-024 | 老账号任务起算点 | 玩法/数据 | 老账号的计数起点是功能上线时间还是账号 `createdAt` 未确定。 | `docs/plans/PARITY-F02-ACTIVITY-QUEST-TASK-LIST.md:65-69,171-176` | `OPEN`：确认起算口径并补存量账号迁移/回填方案。 |
| TD-SRV-025 | 21 条活动任务计数来源 | 玩法/数据 | 21 条任务进度计数是与 `activitys` 同源还是需专用 `conditionType` 未确定。 | `docs/plans/PARITY-F02-ACTIVITY-QUEST-TASK-LIST.md:65-69,171-176` | `OPEN`：逐条核对原版任务条件与事件源。 |
| TD-SRV-026 | 活动任务日切时区 | 时间/门禁 | 日切按 UTC 还是本地 05:00 未确定。 | `docs/plans/PARITY-F02-ACTIVITY-QUEST-TASK-LIST.md:65-69,171-176` | `OPEN`：统一时区口径并补跨日用例。 |
| TD-SRV-027 | `award_type=18` 声望映射 | 奖励/口径 | `award_type=18` 的“声望”当前映射为 `FRIENDSHIP`（友情点），原版语义待确认。 | `packages/shared/src/formulas/quests.ts:233-234`；`docs/plans/PARITY-F02-ACTIVITY-QUEST-TASK-LIST.md` | `OPEN`：核对原版 `treasure_type`/奖励类型语义，避免误发友情点。 |
| TD-SRV-028 | 任务 17「明月 3 星英雄难度通关」 | 玩法/门禁 | 任务 17 对应的具体玩法与“英雄难度”判定未确定。 | `docs/plans/PARITY-F02-ACTIVITY-QUEST-TASK-LIST.md:65-69,171-176` | `OPEN`：核对原版任务表与玩法入口。 |

---

## 五、F-03 强袭商店（在研分支 `feat/parity-f03-assault-shop`，未合入 `main`）

| 编号 | 玩法/功能 | 类型 | 问题与现状 | 证据 | 状态 / 关闭条件 |
| --- | --- | --- | --- | --- | --- |
| TD-SRV-029 | 当期 `idassault_shop` 选取策略 | 玩法/数据 | `assault_shop_items` 共 73 组 4,653 行，服务端需确定当期组选取规则；禁止全表直接消费。 | `docs/plans/PARITY-F03-ASSAULT-SHOP-TASK-LIST.md:50-56,152-158` | `OPEN`：核对原版期次/开服天数选取逻辑并固化查询。 |
| TD-SRV-030 | 累计强袭积分与可消费积分拆分 | 资源账本/门禁 | 当前 `wp13-guild-nation.ts:3669,3951,4365` 直接用 `profile.score` 判据点解锁；累计积分与可消费积分未拆分，可能导致解锁与消费口径混用。 | `apps/server/src/services/wp13-guild-nation.ts:3669,3951,4365` | `OPEN`：拆分累计/可消费字段并迁移存量，补扣费与解锁用例。 |
| TD-SRV-031 | `idassault_shop=27` 的 `id=0` 行 | 数据/奖励 | `id=0` 行（`treasure_type 60, param0 81, param1 1, cost 2000, quality 1, req_level 0, purchase_limit 0`）可能是有效商品或占位，不得盲删。 | `docs/plans/PARITY-F03-ASSAULT-SHOP-TASK-LIST.md:50-56,152-158` | `OPEN`：核对原版表与客户端消费，判定保留/剔除。 |
| TD-SRV-032 | 强袭商店 `req_level` 校验文案 | 门禁/文案 | 等级不足时的校验文案/错误码未确定。 | `docs/plans/PARITY-F03-ASSAULT-SHOP-TASK-LIST.md:50-56,152-158` | `OPEN`：对齐原版提示并补拒绝用例。 |
| TD-SRV-033 | `param0=3003` 旧武将映射 | 奖励/数据 | `param0=3003` 的旧武将 ID 需经 `hero-dedupe-map` 映射，映射缺失时奖励错误。 | `docs/plans/PARITY-F03-ASSAULT-SHOP-TASK-LIST.md:50-56,152-158` | `OPEN`：核对全量旧 ID 映射并补未命中 fail-loud。 |
| TD-SRV-034 | `purchase_limit` 重置基准 | 门禁/时间 | 限购按 `assault_setting` 的哪个窗口/期次重置未确定。 | `docs/plans/PARITY-F03-ASSAULT-SHOP-TASK-LIST.md:50-56,152-158` | `OPEN`：核对原版重置周期并补跨窗重置用例。 |

---

## 六、F-04 珍宝阁/英雄帖商店（在研分支 `feat/parity-f04-hero-treasure`，未合入 `main`）

| 编号 | 玩法/功能 | 类型 | 问题与现状 | 证据 | 状态 / 关闭条件 |
| --- | --- | --- | --- | --- | --- |
| TD-SRV-035 | `craft_match` 对应赛季轮次 | 玩法/门禁 | `hero_shop` 商品开放条件 `craft_match` 与赛季轮次的对应关系未确定。 | `docs/plans/PARITY-F04-HERO-SHOP-TASK-LIST.md:54-59,156-161` | `OPEN`：核对原版 `Global.character_.craft_match` 与开服天数/赛季判定。 |
| TD-SRV-036 | `twomonth_time` 服务端校验 | 门禁/时间 | `twomonth_time` 是否由服务端校验、以及按什么时间口径校验未确定。 | `docs/plans/PARITY-F04-HERO-SHOP-TASK-LIST.md:54-59,156-161` | `OPEN`：核对原版并补服务端拒绝用例，禁止仅前端隐藏。 |
| TD-SRV-037 | 宝石槽位上限 | 门禁/资源 | 珍宝阁商品涉及的宝石槽位上限口径（`wp10 gem_sockets/gem_slot_opens` vs 珍宝阁 `gem_slot_count/max`）未确定。 | `docs/plans/PARITY-F04-HERO-SHOP-TASK-LIST.md:54-59,156-161` | `OPEN`：确认槽位上限归属与超限拒绝。 |
| TD-SRV-038 | 英雄帖 `hero_token` 产出路径 | 资源/奖励 | 英雄帖的产出路径（掉落/任务/其他）未接入或未确认。 | `docs/plans/PARITY-F04-HERO-SHOP-TASK-LIST.md:54-59,156-161` | `VERIFIED_CLOSED`（2027-01-01，Wave M0，提交 `c51c873`）：原版 `treasure_types#56=hero_token`（英雄帖）无产出表；已在强袭关卡/日常、大乱斗胜/连胜/排名、争霸竞猜排名礼包、争霸助威接入 `hero_token`，统一走 `grantOriginalTreasureTriples→resolveOriginalTreasureReward→applyRewards`；`wave-m0-hero-token.test.ts` 3/3 通过（红→绿）。产出数量为设计值，另见 TD-SRV-068。 |
| TD-SRV-039 | 珍宝阁 `quality`/`icon` 映射 | 数据/展示 | 商品 `quality`/`icon` 与原版字段的映射未完全确认。 | `docs/plans/PARITY-F04-HERO-SHOP-TASK-LIST.md:54-59,156-161` | `OPEN`：核对表值与客户端图标映射。 |
| TD-SRV-040 | `craft_shop_items` 9 行 | 数据 | 该表 9 行在 F-04 任务中并入评估，是否接入/清理未定。 | `docs/plans/PARITY-F04-HERO-SHOP-TASK-LIST.md`；F-08 清单 | `OPEN`：随 F-04 评估后决定接入或清理。 |

---

## 七、跨域数据、产品口径与已拍板待实现

| 编号 | 玩法/功能 | 类型 | 问题与现状 | 证据 | 状态 / 关闭条件 |
| --- | --- | --- | --- | --- | --- |
| TD-SRV-041 | D-05 剩余 12 个 pkl 提取脚本 | 数据 | `scripts/extract/build-{battle-parity,campaign-parity,formations-parity,p97-creation,p97-festivals,wp10-equipment-tech,wp12-content,wp13-guild,wp14a-godlist-world,wp14b-social-events}.py` 与 `tools/extractor/extract_p7_{pve_towers,scenarios}.py` 仍直读未解码 `raw_assets/_decoded_tables.pkl`，对应 Zod schema 写死 `source` 字面量；服务端种子真源存在漂移风险。 | `docs/REMAINING-PARITY-AND-BACKLOG.md:42`；`docs/REMAINING-PARITY-AND-BACKLOG-v2.md` D-05 | `OPEN`：逐域独立 PR 迁移脚本/种子/schema/消费代码。 |
| TD-SRV-042 | C-P2-1 旧 raw 键清理 | 数据 | `ORIGINAL_TREASURE_REWARD_SPECS` 中 26 个 `>99` 旧 raw 键待 12 个脚本全部迁移后统一清理。 | `docs/REMAINING-PARITY-AND-BACKLOG.md:43` | `OPEN`：依赖 TD-SRV-041 完成后清理并跑奖励映射审计。 |
| TD-SRV-043 | B-P1-2 赵云线 `id=9`（31 号法宝） | 奖励/门禁 | 原版 `PremiumUI.cs:6078-6090,6656-6670` 为 `quest69 == 5 && VIP >= 7` 独立领子龙法宝；当前主线 `totalSteps=5` 契约未接独立入口，待产品确认入口形态。 | `docs/REMAINING-PARITY-AND-BACKLOG.md:44` | `OPEN`：产品确认独立入口后接入并补 VIP/进度门槛正反用例。 |
| TD-SRV-044 | C-P1-3 `quests.id=46` `condition_type=53` | 门禁/口径 | 现行按 2026-12-30 产品口径判竞技场前 10 名；原版 `rank_templates#10` 为声望爵位第 10 阶。已备案为产品口径差异。 | `docs/REMAINING-PARITY-AND-BACKLOG.md:46` | `ACCEPTED`：若恢复原版需同步服务端判定与单测。 |
| TD-SRV-045 | Q-04 幻境其余 3 页签 | 玩法/门禁 | 外传幻境（37 部）、节日幻境（63 部，与 F-10 联动）、活动幻境（1 部）已拍板暂不排期。 | `docs/REMAINING-PARITY-AND-BACKLOG.md:45` | `DEFERRED`：恢复排期时按原版数据接入服务端开放/发奖门禁。 |
| TD-SRV-046 | F-08 剩余 21 张未消费表分诊 | 数据 | 36 张未消费表（15 张已认领 + 21 张待分诊）已完成全量只读分诊：EQUIVALENT 16（8,095 行）/ ADOPT 3（97 行）/ DEFER 17（595 行）/ CLEANUP 0（详见 `F08-WP13-UNUSED-TABLES-TRIAGE.md`）。 | `docs/plans/F08-WP13-UNUSED-TABLES-TRIAGE.md`；`docs/plans/PARITY-F08-WP13-UNUSED-TABLES-TASK-LIST.md` | `CLOSED`（P2 收口）：3 张 ADOPT 已另开 `PARITY-F08a/b/c` 任务单后续实现；`craft_shop_items` 并入 F-04 评估；注意 `build-wp13-guild.py` 中 6 张表未解码 ZigZag 副本待启用前核对。 |
| TD-SRV-047 | F-07 八卦双倍配置清理 | 数据/玩法 | 已按 D-F07-1 清理 `bagua_activitys`（9 行）及 `config.baguaActivities` 并同步 schema/测试。 | `scripts/extract/build-wp11-pve.py`；`data/tables/seed/wp11-pve.json`（提交 `619b070`） | `CLOSED`（P2 收口）：60→58 表（-86 行），全仓 0 残留引用。 |
| TD-SRV-048 | F-09 区域化下线 | 玩法/门禁 | 已按 D-F09-1 登记区域化下线（含越南相关配置）；经全仓检索无独立开关/越南配置残留。 | `docs/plans/PARITY-P2-PRODUCT-DECISIONS.md`（提交 `3cc99bf`） | `CLOSED`（P2 收口）：维持下线登记，无需改码。 |
| TD-SRV-049 | F-10 节日关卡/幻境归档 | 数据/玩法 | 已按 D-F10 归档清理 `campaign_festivals`（77 行），节日幻境（63 部）暂不排期。 | `scripts/extract/build-wp11-pve.py`；`data/tables/seed/wp11-pve.json`（提交 `619b070`） | `CLOSED`（P2 收口）：全仓 0 残留引用。 |
| TD-SRV-050 | F-11 战役掉落表 | 数据 | 已扫描 72 个 seed 确认无未消费 `campaign_troop_drops` / `campaign_drops` 副本；保留 `build-orange-fairy.py` / `build-anecdote-elite.py` 在用提取脚本。 | `docs/plans/PARITY-P2-PRODUCT-DECISIONS.md`（提交 `619b070`） | `CLOSED`（P2 收口）：无误删风险，保持现状。 |
| TD-SRV-051 | F-12 答题结算 S1 最小落地 | 奖励/玩法 | 已完成 S1 前后端落地（`p9_quiz_session` 双栈迁移、三档映射、单领幂等、VIP≥3 全领扣 50 金币发 3×），并完成两轮审计修复（`POST /p7/quiz/round` 显式开局锁 10 题且每日 1 轮正式结算、`GET /p7/quiz/questions` 纯只读且排除当日已答题、`POST /p7/quiz/answer` 单事务先锁玩家行、跨日 `pending` 可见、待领态禁重抽；补修 `ensureQuizDailyTable` `WeakMap + serializeWrite` 防 PG16 冷并发建表 `23505`、`AdventurePanel` 练习清旧会话/零题配额文案/待领态隐藏换一组/领奖后同步 `dailyBonusClaimed`）。 | `docs/plans/PARITY-P2-PRODUCT-DECISIONS.md`；`docs/plans/PARITY-F12-QUIZ-BONUS-TASK-LIST.md`；`apps/server/src/routes/p7-quiz.ts`；`apps/client/src/ui/panels/AdventurePanel.tsx` | `CLOSED`（P2 收口，2026-12-31）：PG16 实库 `0030` 迁移、PG16 冷/热并发全链路探针、双栈单测与二次复审均已通过。 |
| TD-SRV-052 | F-05/F-06 写接口缺请求级幂等 | 资源账本/门禁 | 驰援 `refresh`/`quests/buy`/`one-click`/`refight`/`shop/buy`/`exchange` 与国战 `fame/start`/`fame/draw`/`phantoms/summon` 均未接收 `requestId` 幂等键；有状态门槛的接口可依赖唯一约束防重（fame 活动局、召唤冷却、一键全通），但超时重试可能重复消耗免费次数/金币或重复兑换（不限购商店与信物兑换无业务幂等键）。 | `apps/server/src/routes/wp13-guild-nation.ts`（新增 POST 路由）；`apps/server/src/services/wp13-guild-nation.ts`；`apps/server/src/services/wp13-nation-subsystems.ts` | `VERIFIED_CLOSED`（2027-01-01，Wave M0，提交 `541bbb2` + `4b57b11`）：新增事务级幂等表 `p9_wp13_write_requests`（`ensureWp13RequestSchema`/`readWp13Request`/`saveWp13Request`），覆盖驰援 challenge/refight/refresh/quests-buy/one-click/claim-daily/shop-buy/exchange 与国战 fame-start/fame-draw/phantom-summon/settle；均在玩家行锁后读缓存、完成后写响应；`settleNationCity` 补玩家行锁修复 PG 并发重放 409。测试 `wave-m0-wp13-idempotency.e2e.test.ts` SQLite 7/7 + PG16 7/7（红测：`ad7bae1` 旧代码 7/7 失败 `Unrecognized key: requestId`）。 |
| TD-SRV-053 | 国家荣耀抽卡槽位与碎片收藏口径 | 玩法/数据 | 原版 `cs_nation_fame_lottery_draw(removecards, n)` 的 `n` 是 `CardItems` 下标，回包 `iddraw` 可被客户端换位展示（FameHallUI.cs:856-863,1228-1253），当前服务端把 `n` 当 1..9 槽位 id 并直接发放所选候选；另碎片/收藏按 `season_key` 隔离，而原版 `character.nationrankitems` 是角色持久数据。 | `apps/server/src/services/wp13-nation-subsystems.ts` `drawNationFameLottery`；`FameHallUI.cs:1194-1255` | `OPEN`：抓包/原版服务端确认随机抽取目标、`iddraw` 语义与收藏跨赛季保留口径。 |

### 7.1 F-08 剩余 21 张未消费表（TD-SRV-046 明细）

| 表名（行数） | 分诊状态 | 备注 |
| --- | --- | --- |
| `ladder_stamina_recovers`(12) | `ADOPT` | 另开 `PARITY-F08a-LADDER-STAMINA-RECOVERY-TASK-LIST.md`，不在 P2 实现 |
| `craftworld_bet_choices`(36) | `EQUIVALENT` | 已被 `wave7-craft-bet.json` 等价覆盖 |
| `craft_shop_items`(9) | `DEFER`（并入 F-04） | 随 TD-SRV-040 协同评估；含 `treasure_type=88` 天工宝具 |
| `brawl_win_spiritbonuss`(29) | `DEFER` | 保留不删；含龙珠奖励，待确认是否叠加发放 |
| `brawl_streak_spiritbonuss`(33) | `DEFER` | 保留不删；含龙珠奖励，待确认经济口径 |
| `brawl_break_bonuss`(25) | `DEFER` | 保留不删；疑似终结连胜奖励，缺触发条件证据 |
| `ladder_bonusrank_bonuss`(50) | `DEFER` | 保留不删；依赖缺失的 `ladder_gift` 与排名结算规则 |
| `ladder_match_types`(80) | `DEFER` | 保留不删；纯服务端赛程编排表，待确认枚举 |
| `craft_bonuss`(42) | `DEFER` | 保留不删；纯服务端争霸赛发奖表，待确认枚举 |
| `craftworld_bet_bonuss`(30) | `EQUIVALENT` | 解码 ZigZag 后与 `wave7-craft-bet.json` 30/30 一致 |
| `craftworld_bet_point_params`(15) | `EQUIVALENT` | 解码 ZigZag 后与 `wave7-craft-bet.json` 15/15 一致 |
| `guild_shops`(8) | `DEFER` | 保留不删；含明确经济配置，待确认是否启用军团商店 |
| `guild_shop_bonuss`(62) | `DEFER` | 保留不删；随 `guild_shops` 一并待确认 |
| `guild_salary_mods`(5) | `DEFER` | 保留不删；疑似军团俸禄/排行福利表，待确认 |
| `guild_reputations`(10) | `DEFER` | 保留不删；疑似军团战声望差结算表，待确认 |
| `guild_war_bonuss`(10) | `DEFER` | 保留不删；随军团战体系待确认 |
| `guild_babges`(10) | `DEFER` | 保留不删；待确认是否启用军团徽章扩容 |
| `guild_classs`(5) | `EQUIVALENT` | 已由 `guildMemberCan()` 硬编码权限矩阵等价覆盖 |
| `guild_message_types`(8) | `ADOPT` | 另开 `PARITY-F08b-GUILD-MESSAGE-TYPES-TASK-LIST.md`，不在 P2 实现 |
| `bonus_templates`(6) | `DEFER` | 保留不删；含 40/60 级奖励数值，疑似服务端/下线配置 |
| `bonuslists`(77) | `ADOPT` | 另开 `PARITY-F08c-BONUSLISTS-UI-TASK-LIST.md`（已归档并并入 Wave M2） |

---

## 七之二、2026-12-31 五层穿透审计新增服务端债务（`TD-SRV-054`～`TD-SRV-066`）

> 以下条目由原版 `js-origin` 与 `js-next`（`main` `4316fdf`）五层穿透审计实证发现，完整上下文与分波次消债路线见 [`JS_ORIGIN_MIGRATION_GAP_AND_PLAN.md`](./JS_ORIGIN_MIGRATION_GAP_AND_PLAN.md) 与 [`memory/DECISIONS.md`](./memory/DECISIONS.md)（`ADR-20261231-07` / `08`）。

| 编号 | 玩法/功能 | 类型 | 问题与现状 | 证据 | 状态 / 关闭条件 |
| --- | --- | --- | --- | --- | --- |
| TD-SRV-054 | 主城建筑加速扣费漏洞 | 扣费/安全 | `accelerate: true` 直接秒完工建筑升级且未扣元宝；前端未放加速按钮（`GAP-001`）。 | `apps/server/src/routes/capital.ts:144`；`BuildingModal.tsx` | `VERIFIED_CLOSED`（2027-01-01，Wave M0，提交 `1da85e8`）：shared 新增 `calcBuildingAccelerateGoldCost(timeSec)=ceil(timeSec/1800)`（原版 `Building.cs:122-141`，timeSec=0→0）；`capital.ts` 加速校验 `player.gold` 不足抛 `INSUFFICIENT_RESOURCES resource:'gold'` 并同事务扣 copper+gold。测试 `economy.test.ts` 2/2、`wave-m0-capital-accelerate.test.ts` 4/4（正向扣 copper800+gold1、差 1 金拒绝且状态不变、timeSec=0 不扣金、普通升级不扣金）、PG16 `wave-m0-pg-integration.test.ts` 2 例。 |
| TD-SRV-055 | 灵兽技能购买 2 倍价格差 | 扣费/数值 | 服务端扣 `skill.price * 30`（挪用 `spirit_exchanges.price=30`），前端硬编码展示 `price * 60`（`GAP-002`）。 | `apps/server/src/services/spirits.ts:825`；`SpiritPanel.tsx:480` | `VERIFIED_CLOSED`（2027-01-01，Wave M0，提交 `ad7bae1`）：原版 `SpiritBuySkillUI.cs:233-241/424-444` 价格即 `spirit_skill.price` 原价、扣 `spirit.skill_money`（`spirit_exchange.price=30` 仅用于龙珠兑换）；shared 导出唯一 `calcSpiritSkillBuyCost(skill, parity)`，`spirits.ts` 与 `SpiritPanel.tsx:480` 共同调用；`wave-m0-spirit-skill-cost.e2e.test.ts` 正向 skillId=4 price=20 扣 20 铜钱（1500→1480）、负向 19 铜钱拒绝且重复购买幂等拒绝；`spirits.e2e.test.ts` 同步断言。残留口径差异（未建模 skill_money 钱包，暂以铜钱 1:1 收取）登记 TD-SRV-072。 |
| TD-SRV-056 | 主线战役任务 `ct=3` 跳关 | 玩法/门禁 | 47 条 `condition_type=3` 主线任务忽略 `condition_param0` 指定战役 ID，仅按总通关数结算（`GAP-003`）。 | `apps/server/src/services/quests.ts:370-372` | `VERIFIED_CLOSED`（2027-01-01，Wave M0，提交 `d1e30a5`）：`deriveQuestProgress` case 3 按 `condition_param0` 指定原版战役→章节节点精确校验（`condition_param1` 为 `campaign_troops.idtroop` 节点），`recordQuestEvent` 跳过 ct=3；`wave-m0-quest-conditions.test.ts` 10/10（负向刷第1章第1关 20 次后高章 ct=3 任务 5019 进度 0 不可领；正向通关目标关后达标可领奖一次、重复领奖幂等拒绝）+ `wave-m0-quest-coverage.test.ts` 2/2。 |
| TD-SRV-057 | 14 条死任务与 5 项活跃度断链 | 玩法/奖励 | `ct=2,5,6,7,66` 共 14 条任务 0 快照 0 埋点；活跃度 `4/19/24` 0 埋点、`7/8` 错挂路由、宝箱奖励硬编码（`GAP-004/005`）。 | `apps/server/src/services/quests.ts:280-286`；`wp10/wp11` 错挂点 | `VERIFIED_CLOSED`（2027-01-01，Wave M0，提交 `d1e30a5` + `4c23798`）：ct=2/5/6/7 新增 `POST /quests/:id/donate` 按原版资源扣减并埋点；ct=66 六项埋点 5003/5007/5008/5010/5015/5016；守卫测试遍历 `quests-parity.json` 全部 159 条；活跃度 4/19/24 真实事务埋点、7/8 迁至 `divinity-mine.ts` 并移除 `wp10` 符石路由与 `wp11-pve` 兑泽寺错挂；宝箱奖励改由 quests id=69-72 + quest_rewards(reward_type=11,param1=1) 原表驱动（`activityChestRewards`，`quests.ts:287`）。测试 `wave-m0-quest-conditions` 10/10、`wave-m0-quest-coverage` 2/2、活跃度受影响回归全绿。 |
| TD-SRV-058 | 英雄宝库 `hero_token` 0 产出与届次锁死 | 经济/门禁 | 游戏中无 `hero_token` 常规产出，且默认 `craftMatch=1 < 3` 锁死全部商品（`GAP-006`）。 | `apps/server/src/services/hero-treasure.ts:116-146` | `VERIFIED_CLOSED`（2027-01-01，Wave M0，提交 `c51c873`）：`hero_token` 接入大乱斗/强袭/争霸竞猜/助威产出；`heroTreasureCraftMatchForOpen(nowMs, serverOpenTimeSec)=floor((now-open)/(7d))`，`readSnapshot` 取 max(1, 开服周数, MAX(idcraft), COUNT(DISTINCT season_key)) 解除锁死；新增 `advanceHeroTreasureCraftSeason` 与 `POST /api/v1/admin/wp13/craft-season/advance`（`requireAdminAccess`）；`wave-m0-hero-token.test.ts` 3/3（红→绿）+ `parity-f04-hero-treasure.test.ts` 12/12 通过。 |
| TD-SRV-059 | 铁匠铺强化属性僵尸化 | 数值/清理 | `EQUIP_ENHANCE_CAP` 全服 0 消费；`EQUIP_ENHANCE_PCT` 仅作用于退役 404 旧装备，对 WP10 装备 0 生效（`GAP-007`）。 | `apps/server/src/domain/player-modifiers.ts:338-341` | `VERIFIED_CLOSED`（2027-01-01，Wave M0，提交 `4c23798`）：`resolveForgeEnhanceCap(tables, forgeLevel)=forgeLevel×maxEnhancePerForgeLevel` 接入 `enchantEquipment` 上限校验（超限 `CONFLICT '强化等级不能超过铁匠铺强化上限'` 且不扣资源）；`computeWp10Bonuses` 按 `equipEnhancePct` 放大强化成长（full+(full-base)×pct/100）并接入 `battle-context/player-state/arena/wp15-social/hero-switch`；删除 `itemBonuses`/`collectHeroEquipmentBonuses` 旧 `equipmentJson` 死喂入。测试 `wave-m0-forge-equip-enhance.test.ts` 3/3 + `wp10-equipment-tech.test.ts` 28/28（红→绿）。 |
| TD-SRV-060 | 限时限购部分 `treasure_type` 未入账 | 奖励 | `shop_limit_items`（15,096 行）中部分原版奖励枚举尚未映射入账（`GAP-008`）。 | `apps/server/src/services/p97-limited-shops.ts:223` | `VERIFIED_CLOSED`（2027-01-01，Wave M0，提交 `c51c873`）：`shop_limit_items` 15,096 行唯一 `treasure_type` 9 种 `{4,8,10,40,45,54,55,60,92}` 在基线 `ORIGINAL_TREASURE_REWARD_SPECS` 已 100% 命中（0 未映射），无需改生产映射；新增 `wave-m0-p97-treasure-mapping.test.ts` 2/2 全表守卫 + 9 类枚举逐类真实购买入账、同 requestId 幂等重放、新 requestId 重复购买 `409 SHOP_LIMIT_REACHED`、余额不足 `400` 不落已购（该测试在旧实现直接绿，无红，已如实记录）。细分模板保真另见 TD-SRV-067。 |
| TD-SRV-061 | 5 套系统多轨并存与科技树双重叠加 | 架构/数据 | 通天塔/八卦图、木人巷、名将试炼、打坐各存在 2~3 套独立存档；旧简版科技与 WP10 1200 节点在战力中双重叠加（`GAP-201/202`）。 | `apps/server/src/services/battle-context.ts:162,178`；`p7/wave7/wp11` | `PENDING_IMPL`（Wave M1）：随新 UI 重构收口唯一数据源并物理删除旧轨。 |
| TD-SRV-062 | 背包使用/开箱/合成/分解与私信发信缺失 | 玩法/接口 | 后端仅查/排/卖，缺物品使用/开箱/合成/分解与 `material_types` 过滤；邮件缺 `POST /mails/send`；`craft_shop_items` 缺购买接口；聊天硬编码只开 4/10 频道（`GAP-101/102/104/108`）。 | `routes/phase5.ts:129-149`；`routes/mail.ts:30-75`；`wp14b-social-events.ts:608` | `PENDING_IMPL`（Wave M1）：随 110 屏 UI 重构一并补齐接口并接通新面板。 |
| TD-SRV-063 | 军团四大件与国战 8 子系统空白 | 玩法 | 缺军团战/军团商店/俸禄/徽章、国战每日任务/指令/事件/在线队列/情报结算/击杀榜、外传幻境 37 部与 `campaign_fk_bonuss`（`GAP-302/303/304`）。 | `js-origin` `GuildWar`/`Nation*UI`/`type=12` | `OPEN`（Wave M2）：单服版本分模块补齐并直挂新 UI 原型。 |
| TD-SRV-064 | 战斗被动特技仅覆盖 45/84 与 `battle_buffers` 死索引 | 战斗/数据 | `passive_effect_types` 39 种未实现；`battle_buffers`(19)+`battle_buffer_effects`(48) 0 消费；`cooldowns#5` 0 调用；主角未切形态回退旧技能组（`GAP-203`）。 | `packages/shared/src/battle/parity-effects.ts:40-84`；`parity.ts:259-361` | `OPEN`（Wave M3）：补齐特技覆盖 ≥95% 并激活 `battle_buffers`。 |
| TD-SRV-065 | 主线 2100 星上限与天赋/灵兽节点裁剪 | 玩法/数值 | 主线 450 关满星 1350 致 >1350~2100 星奖不可达（按 `ADR-20261231-08` 并入外传星数）；天赋 300 节点与灵兽飞升 125 节点缩为每阶 1 场（`GAP-204/205`）。 | `campaign-parity.ts:138`；`hero-systems.ts:482`；`spirits-ascend-enemies.ts:34` | `OPEN`（Wave M3）：并入外传星数统计并还原多节点敌阵。 |
| TD-SRV-066 | 炼器阁 7 张死表与灵兽子功能缺口 | 数据/玩法 | `artifact_upgrade_advanced*`(3)、`artifact_forge_info/growup/requirement`(3)、`gem_slot_opens`(1) 进 catalog 0 消费；缺 `SpiritExchangeUI`、龙仙界独立体力/金币聚灵、二代批量上供（`GAP-206/207`）。 | `wp10-equipment-tech.ts:200-216`；`spirits.ts:917-1074` | `OPEN`（Wave M3）：核对原版协议补齐消费逻辑或清理死加载。 |

## 七之三、Wave M0 后端止血新增遗留债务（`TD-SRV-067`～`TD-SRV-072`，2027-01-01）

> 以下条目为 Wave M0（分支 `fix/wave-m0-backend-hotfix`）实施过程中发现的残留口径差异与设计值，已按 `ADR-20261231-08` 先保证权威扣费/发奖与测试闭环，残留项登记待后续波次处理。

| 编号 | 玩法/功能 | 类型 | 问题与现状 | 证据 | 状态 / 关闭条件 |
| --- | --- | --- | --- | --- | --- |
| TD-SRV-067 | 限时商店 `special_gem`/`rune` 模板细分 | 奖励 | `shop_limit_items` 的 `treasure_type=54 special_gem` 与 `60 rune` 现折叠为通用 `instance:gem`/`instance:rune`（数量=param1），未按 `param0` 细分 `gem_type`/`gem_template`/`rune_type`。 | `apps/server/src/services/p97-limited-shops.ts:179-182`；原版 `_Treasure.cs:225/353/519`、`Gem.cs:108`、`Character.cs:1106-1128` | `OPEN`（Wave M1+）：按原版模板字段拆分实例入账并补逐类测试；当前数量与类型大类已可入账。 |
| TD-SRV-068 | 英雄帖 `hero_token` 产出数量为设计值 | 数值/口径 | 原版全表无 `treasure_type=56` 产出表，M0-06 新增的产出数量（大乱斗胜/连胜各 1、排名 2；强袭关卡/日常各 1；争霸竞猜排名礼包 1；争霸助威每份 1）为按玩法接入的设计值，未经原表证实。 | `packages/shared/src/formulas/wp13-guild-nation.ts:586-619,742-752`；`apps/server/src/services/wave7-craft-bet.ts:908`；`wave7-craft-support-reward.ts:405-406`；提交 `c51c873` | `OPEN`：待产品/数值确认后固化或调整，并同步测试断言。 |
| TD-SRV-069 | 英雄宝库 `craft_match` 届次推进口径 | 门禁/数据 | 原版 `craft_match` 由服务端下发（`LoginUI.cs:1148`），客户端无推进逻辑；当前以开服周数 `floor(openDays/7)` 与 DB 赛季数/`idcraft` 取 max 兜底，管理员推进写入合成行 `season_key='hero-treasure-craft-override'`。 | `packages/shared/src/formulas/hero-treasure.ts:123`；`apps/server/src/services/hero-treasure.ts:145,245`；`ChestRoomUI.cs:145-155,175` | `OPEN`：待正式争霸赛季引擎产出权威 `craft_match` 后以其为准，并评估移除开服周数兜底与合成行。 |
| TD-SRV-070 | 主线任务 ct=2/5/6/7 捐献与 ct=3 战役映射精度 | 玩法/口径 | 原版师门/国家捐献服务端实现不可见，新增 `POST /quests/:id/donate` 一次性扣满 `condition_param1`（不支持分次累计）；原版战役 2/3/7 在 parity 报告均映射到 js-next 第 27 章（ct=3 任务 12 等共用 `stage_27_1` 语义重叠），战役 57/58 的 12 节点按序数均分 6 关有精度折损；ct=66 的 5016 仅计地宫自动探索（`0x345`）未覆盖洞天派遣/驻守；5003 以 `enchant` 路由作为装备强化消费点。 | `apps/server/src/services/quests.ts`（`deriveQuestProgress` case 3 / `donateQuest` / ct=66 埋点）；提交 `d1e30a5` | `OPEN`（Wave M1+）：补原版分次捐献协议与战役节点精确映射，并复核 5016/5003 消费点口径。 |
| TD-SRV-071 | 活跃度 id=24 暂挂主城魔王与宝箱文案不一致 | 玩法/数据 | 活跃度 id=24「击败复仇魔王」暂挂主城魔王/变异魔王清剿（typeId 2/3），原版为家园 DemonScript 复仇魔王玩法与 `campaigns id=122` 逆袭的魔王（M2 未落地）；活跃度宝箱 `quest_rewards` 为 `STAMINA×1` 而 `activity_ranks.desc` 写「大量钱币/金币/强化石/5点体力」，按表值结算；`game-config.equipment.maxEnhanceLevel=20` 已无服务端消费（旧 P5 四槽装备遗留）。 | `apps/server/src/services/wave6c-capital-monsters.ts:730`；`apps/server/src/services/quests.ts:287`；`data/tables/seed/game-config.json:198-199`；提交 `4c23798` | `OPEN`（Wave M1/M2）：M2 复仇魔王/逆袭的魔王落地后切回 id=24 埋点；清理 `maxEnhanceLevel` 旧字段并核对宝箱文案。 |
| TD-SRV-072 | 灵兽技能购买未建模 `spirit.skill_money` 钱包 | 资源/口径 | 原版 `SpiritBuySkillUI.cs:233-241/424-444` 扣 `spirit.skill_money`（技能碎片/英雄帖类专用钱包），价格取 `spirit_skill.price` 原价；js-next `player_spirit_state` 无 `skill_money` 列，M0-02 按 1:1 原价以铜钱收取（`calcSpiritSkillBuyCost`），资源类型与原版不一致。 | `apps/server/src/services/spirits.ts:824-825`；`apps/client/src/ui/panels/spirit/SpiritPanel.tsx:480`；`packages/shared/src/formulas/spirits.ts`；提交 `ad7bae1` | `OPEN`（Wave M1+）：建模 `spirit_skill_money` 钱包与产出（龙珠果实等）后切换扣费资源类型并更新前后端文案与测试。 |

---

## 八、已核实关闭 / 无债务记录（归档，不删除）

| 编号 | 事项 | 结论与证据 | 状态 |
| --- | --- | --- | --- |
| TD-SRV-C01 | 驰援商店 41 项 `treasure_type` 映射 | `shopid=3` 的 41 项分布：1:1,10:1,30:1,36:1,38:1,4:7,53:4,57:1,60:13,69:1,88:1,91:6,92:2,94:1；全部命中 `ORIGINAL_TREASURE_REWARD_SPECS`（`packages/shared/src/formulas/wp12-content.ts:103-233`），无未映射类型。 | `VERIFIED_CLOSED` |
| TD-SRV-C02 | 国战 `nation_rank_chests.require_rank` / `cost` | `require_rank` 与 `cost=contribution` 已按原版 `FameHallUI.cs:613-614,663-666,1161,1170` 证实并实现。 | `VERIFIED_CLOSED` |
| TD-SRV-C03 | `GOLD` 资源语义 | `GOLD` 在 `wp7-economy.ts:53,150` 与 `enums.ts:185` 均为金币，不是元宝；驰援/幻影扣 `GOLD` 正确，仅 TD-SRV-007 注释漂移。 | `VERIFIED_CLOSED` |
| TD-SRV-C04 | F-12 S1 决策 | 已拍板 S1 口径，属 `PENDING_IMPL`（见 TD-SRV-051），不再作为“未决问题”重复登记。 | `VERIFIED_CLOSED` |

## 九、明确不在本册范围（非服务端）

- 阶段 7 MuMu 12 的 16 项真机截图证据与 `ACCEPTANCE-RECORD.md` 补录（验收证据类，另按阶段 7 文档跟踪）。
- 旧 15 骨退场（`apps/client/public/assets/models/heroes/` 396 文件）、核心武将 VO 48→312 条、D-01 三阶立绘与 Android APK 重建（美术/发版类，另按美术与发版文档跟踪）。
- 纯前端视觉、动效、图标映射展示问题；一旦涉及服务端结算、发奖、扣费、解锁、库存/次数、迁移或数据一致性，仍须登记本册。

---

## 附：登记与关闭流程

1. 开发/审计发现服务端待定问题，先查本册是否已有编号；无则追加 `TD-SRV-NNN`（连续编号，不复用）。
2. 条目必须写清：玩法/功能、类型、现状、证据（原版表/文件行号或仓库 `file:line`）、状态与关闭条件。
3. 派发任务单/提交说明/审计报告引用编号；实现关闭时更新状态、关闭证据与日期，禁止删除旧条目。
4. 关闭后仍需保留“已核实关闭”记录，防止后续重复排查或误改。