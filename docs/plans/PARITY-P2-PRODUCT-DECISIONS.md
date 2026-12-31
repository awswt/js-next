# P2（F-07～F-12）产品拍板备忘录

- **用途**：把 P2 阶段需产品拍板的 8 项决策（含 F-12 S1 的 4 个细节子项）一次写清；本文件已由用户于 2026-12-31 拍板，**Q1～Q8 及 F-12 S1 细节 4 项全部按「推荐默认」生效**，执行方无需再逐项追问。
- **拍板状态**：**已拍板（2026-12-31，用户确认第一轮 Q1～Q8 与第二轮 F-12 S1 细节 4 项全部按推荐默认）**；后续如需变更，在末尾「拍板记录」追加日期与结论，不改历史行。
- **关联任务单**：[`PARITY-GAP-AUDIT-PLANS-INDEX.md`](./PARITY-GAP-AUDIT-PLANS-INDEX.md)（F-07～F-12）
- **原版真源**：`E:\google\workspace\js\js-origin`（只读；检索走 `js-origin` skill `origin_query.py`）

---

## D-F07 · 八卦双倍活动日配置

| 项 | 内容 |
|---|---|
| 任务单 | [PARITY-F07-BAGUA-ACTIVITY-TASK-LIST.md](./PARITY-F07-BAGUA-ACTIVITY-TASK-LIST.md) |
| 事实 | `bagua_activitys` 9 行 `day` 全为 0；原版 `Global.cs:1162-1200` 恒返回 1（无任何双倍日生效）；`js-next` 运行时 0 消费。 |
| **拍板结论** | **选 A：保持原版当前行为，清理未消费配置**。从 `build-wp11-pve.py`、`wp11-pve.schema.ts`、`wp11-pve.json` 与测试移除 `baguaActivities`；不启用双倍日（不涉及星期排期、时区与倍率口径）。 |
| 备选（未采纳） | B：启用双倍（需产品提供 type1/2/3 星期排期、时区、倍率作用对象，并改变八卦塔/地阁/八卦图产出）。 |
| 影响面 | `scripts/extract/build-wp11-pve.py`、`packages/shared/src/schemas/wp11-pve.schema.ts`、`data/tables/seed/wp11-pve.json`、`wp11-pve` 测试。 |

## D-F08 · wp13 剩余 21 张未消费表分诊与清理

| 项 | 内容 |
|---|---|
| 任务单 | [PARITY-F08-WP13-UNUSED-TABLES-TASK-LIST.md](./PARITY-F08-WP13-UNUSED-TABLES-TASK-LIST.md) |
| 事实 | 36 张表/8,787 行未消费；15 张已由 F-03(1)/F-05(7)/F-06(7) 认领，剩 21 张待分诊。 |
| **拍板结论** | ① 分诊时机：等 F-03 / F-05 / F-06 合入后收口分诊（P2 不提前开工）；② `ADOPT`：只登记并另开任务单排期，不在 P2 内实现；③ `CLEANUP`：直接从 seed、提取脚本与 schema 删除并同步测试（文档保留审计记录）；④ `craft_shop_items`（9 行）并入 F-04 协同评估处理，不单列（前 8 行 `treasure_type=54` 随 F-04 珍宝阁特殊宝石；第 9 行 `treasure_type=88` 由 F-04 评估是否纳入）。 |
| 备选（未采纳） | ADOPT 在 P2 内实现；CLEANUP 仅文档标注保留只读；`craft_shop_items` 单列。 |
| 影响面 | `data/tables/seed/wp13-guild-nation.json`、`scripts/extract/build-wp13-guild.py`、`packages/shared/src/schemas/wp13-guild-nation.schema.ts`、F-08 结论表、F-04 任务单。 |

## D-F09 · 区域化内容与手机绑定

| 项 | 内容 |
|---|---|
| 任务单 | [PARITY-F09-REGIONAL-MOBILEBIND-TASK-LIST.md](./PARITY-F09-REGIONAL-MOBILEBIND-TASK-LIST.md) |
| 事实 | `ui_buttons` 68 `charge_first_time`（越南首充）、69 `internet_cafe_bonus`（越南网吧）、79 `mobile_bind`（手机绑定）与 `vietnam_pc_online_awards`（3 行）均未接入；越南项旧客户端 0 命中；手机绑定奖励/URL/回调由服务端下发、客户端无表。 |
| **拍板结论** | **选 D-F09-1：标记为区域化/历史运营下线，不补实现**。在审计报告与本总账登记，无代码改动。 |
| 备选（未采纳） | D-F09-2 国内手机绑定（需 URL/渠道/回调/奖励/失败码）；D-F09-3 越南版内容（需在线时长口径与业务方规则）。 |
| 影响面 | 仅文档登记（审计报告、backlog、本备忘）。 |

## D-F10 · 节日活动关卡与 `campaign_festivals` 时间窗

| 项 | 内容 |
|---|---|
| 任务单 | [PARITY-F10-FESTIVAL-CAMPAIGN-TASK-LIST.md](./PARITY-F10-FESTIVAL-CAMPAIGN-TASK-LIST.md) |
| 事实 | `campaign_festivals` 77 行（2014–2026，device 为准）；type1 9 部节日关卡、type14 63 部节日幻境、type22 1 部活动幻境、type0 4 部；Q-04 已落地幻境框架与橙将幻境 9 部，剩余 3 页签待拍板。 |
| **拍板结论** | **选 A：归档不接入**。`campaign_festivals` 与 type1 9 部节日关卡归档为「历史/周期性节日运营内容，不接入」；P2 不接入、不补实现；Q-04 维持现状（橙将幻境 9 部），外传幻境 37 部 / 节日幻境 63 部 / 活动幻境 1 部 3 个剩余页签暂不排期。年份口径（固定历史年 vs 月日循环）与时区（UTC+8 vs UTC）问题随之关闭；跨年窗口 `738` 若未来启用，仍按标准区间修复、不复刻原版 Bug。 |
| 备选（未采纳） | B：并入 Q-04 做完整 4 页签 + 9 部节日关卡（需年份口径与时区拍板）。 |
| 影响面 | 文档归档登记；`data/tables/seed/wp11-pve.json` 中 `campaign_festivals` 等未消费配置按统一清理口径处理（共享数据源不误删）。 |

## D-F11 · 战役掉落表

| 项 | 内容 |
|---|---|
| 任务单 | [PARITY-F11-CAMPAIGN-DROP-TABLES-TASK-LIST.md](./PARITY-F11-CAMPAIGN-DROP-TABLES-TASK-LIST.md) |
| 事实 | `campaign_troop_drops` 5,314 行 + `campaign_drops` 2,060 行；旧客户端仅展示 `show`/`star_level`，结算语义不可见；新版主线 450 关用 `stages.json` 自研 `firstClearRewards`/`clearRewards`。 |
| **拍板结论** | **选 A：主线保持 `stages.json` 自研数值，旧表不接入**。保留 `build-anecdote-elite.py` 对 `campaign_drops` 的现有引用；清理 `wp11-pve.json` 等 seed 中未消费的旧表副本并更新 schema 测试；B1 展示层与 B2 结算层均不执行，`ratio`/`reserve`/`certain`/`research`/`data` 语义问题随之关闭。 |
| 备选（未采纳） | B1 展示层接入；B2 结算层接入（需确认替换/叠加与字段语义，禁止确认前上线）。 |
| 影响面 | 文档标注 + seed 未消费副本清理 + schema 测试；不改经济数值。 |

## D-F12 · 答题结算奖励

| 项 | 内容 |
|---|---|
| 任务单 | [PARITY-F12-QUIZ-BONUS-TASK-LIST.md](./PARITY-F12-QUIZ-BONUS-TASK-LIST.md) |
| 事实 | `quiz_bonuss` 5 行（1~3 档 钱币 50000+声望 20；4~10 档 钱币 20000+声望 10；11~1000 档 钱币 5000）；三选一宝箱；VIP≥3 可全领扣 50 金币 `gold`（已核实）。 |
| **拍板结论** | **选 S1 最小落地**：本地分数映射名次（1..1000）+ 按档位发奖，不做完整排行榜；不选 S2。S1 细节已拍板（2026-12-31 第二轮）：① 正确率映射档位：满分 100% → 1~3 档、70%~99% → 4~10 档、其余 0~69% → 11~1000 档，同档内固定取档位下限（1 / 4 / 11）；② VIP≥3 全领 = 三箱全开 = 该档奖励 ×3（如 1~3 档：钱币 150,000 + 声望 60）；③ 单次领取三箱同奖，`pick`（0/1/2）仅记录审计，不影响奖励；④ 保留每题 `rewardCopper`/`rewardSpirit`，答题结束叠加档位奖，同一轮结算奖幂等不可重复领。 |
| 备选（未采纳） | 不做；S2 完整排行榜（日/周榜、定时结算、防刷，工作量 2~3 倍）。 |
| 影响面 | `data/tables/seed`（激活 `quiz_bonuss` 5 行）、`packages/shared/src/formulas/p7-quiz-bonus.ts`、`apps/server/src/routes/p7-quiz.ts` + 服务 + 双栈迁移、`apps/client` 答题结算 UI、测试。 |

## 统一清理口径（跨 F-07/F-08/F-10/F-11）

对拍板「不接入/未消费」的死配置与死表，**统一直接从 seed、提取脚本与 schema 删除并同步测试**，文档保留审计记录；原版对照价值保留在 `js-origin`，不在 `js-next` seed 留只读副本。

---

## 第二轮拍板（F-12 S1 细节，2026-12-31 已拍板）

| 子项 | 拍板结论 |
|---|---|
| ① 分数→名次阈值 | 按本轮正确率映射档位：满分 100% → 1~3 档；70%~99% → 4~10 档；其余 0~69% → 11~1000 档；同档内固定取档位下限（1 / 4 / 11），同档名次不影响奖励。 |
| ② VIP≥3 全领奖励内容 | `rate=1` 全领 = 三箱全开 = 该档奖励 ×3（如 1~3 档：钱币 150,000 + 声望 60）。 |
| ③ 单次领取三箱同奖 `pick` | 三箱奖励相同；`pick`（0/1/2）仅记录审计，不影响奖励。 |
| ④ 每题基础奖励与档位奖 | 保留现有每题 `rewardCopper`/`rewardSpirit`，答题结束时再叠加发放档位奖；同一轮结算奖幂等，不可重复领。 |

---

## 拍板记录

| 项 | 结论 | 日期 | 备注 |
|---|---|---|---|
| D-F07 | ✅ 选 A：清理未消费配置，保持原版无任何双倍日 | 2026-12-31 | 用户确认 Q1~Q8 全按推荐默认 |
| D-F08 | ✅ 等三单合入后分诊；ADOPT 只登记开单；CLEANUP 直接删；`craft_shop_items` 并入 F-04 | 2026-12-31 | 同上 |
| D-F09 | ✅ 选 D-F09-1：标记区域化/历史运营下线，仅文档 | 2026-12-31 | 同上 |
| D-F10 | ✅ 选 A：归档不接入；Q-04 维持橙将幻境 9 部，剩余 3 页签暂不排期 | 2026-12-31 | 同上 |
| D-F11 | ✅ 选 A：保持 `stages.json` 自研数值，旧表不接入 | 2026-12-31 | 同上 |
| D-F12 | ✅ 选 S1：本地分数映射名次 + 档位奖，不做完整排行榜 | 2026-12-31 | 细节子项见下 4 行 |
| D-F12 细节① | ✅ 正确率映射：满分→1~3、70%~99%→4~10、其余→11~1000；同档取档位下限 | 2026-12-31 | 用户确认全按推荐（第二轮） |
| D-F12 细节② | ✅ VIP≥3 全领 = 三箱全开 = 该档奖励 ×3 | 2026-12-31 | 同上 |
| D-F12 细节③ | ✅ 三箱同奖，pick 仅记录审计 | 2026-12-31 | 同上 |
| D-F12 细节④ | ✅ 每题基础奖励保留，与档位奖叠加；同轮结算奖幂等 | 2026-12-31 | 同上 |

---

## P2 执行回填（2026-12-31，分支 `feat/parity-p2-f07-f12`）

- **F-07 / F-10 / F-11**（提交 `619b070`）：`wp11-pve.json` 60→58 表（移除 `bagua_activitys` 9 行、`campaign_festivals` 77 行、`config.baguaActivities` 9 行，二次生成字节级幂等）；扫描 72 个 seed 确认无未消费 `campaign_troop_drops` / `campaign_drops` 副本，保留 `build-orange-fairy.py` 与 `build-anecdote-elite.py`。
- **F-08**（提交 `008bc8b`）：36 表 / 8,787 行全量分诊完成（`EQUIVALENT` 16 / `ADOPT` 3 / `DEFER` 17 / `CLEANUP` 0），结论见 [`F08-WP13-UNUSED-TABLES-TRIAGE.md`](./F08-WP13-UNUSED-TABLES-TRIAGE.md)；新增 `PARITY-F08a`/`F08b`/`F08c` 任务单（不在 P2 实现）；`craft_shop_items` 并入 F-04；另记录 `build-wp13-guild.py` 部分表未覆盖 ZigZag 与 `wave7-craft-bet.test.ts:38-51` 夹具差异。
- **F-09**：按 D-F09-1 仅文档登记区域化/历史运营下线，无代码改动。
- **F-12**（提交 `b2e1fcf`）：S1 最小落地完成（`quiz-bonus.json` 5 行、SQLite `0032` / PG `0030` 双栈迁移、`p7-quiz-bonus.ts` 只读 state 与原子幂等 3× 领奖、`QuizBonusSettlement.tsx` 三箱结算 UI）。
