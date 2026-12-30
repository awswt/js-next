# Wave 6 产品拍板备忘录（推荐默认 + 备选）

- **用途**：把阶段 6 前置需拍板的 6 项产品规则一次写清；本文件已由用户当场拍板，**全部按「推荐默认」生效**，执行方无需再逐项追问。
- **拍板状态**：**已拍板（2026-12-27，用户当场签认 7/7 项均取推荐默认）**；后续如需变更，在末尾「拍板记录」追加日期与结论，不改历史行。
- **原版真源**：`E:\google\workspace\js\js-origin`（`source/` 反编译 C# 与 `extracted/tables/device/` 551 张表）

---

## D1a · Ch.09 橙宝石特殊摘除（对应 6A `T6A-9`）

| 项 | 内容 |
|---|---|
| 原版真源 | `AmuletUI.cs` L1957–1981 调用 `CSRemoveOrangeGem_0x3E0(id_gem, use_gold)`；回包 `SCRemoveOrangeGem_0x3E0 { result, return_bonus, id_gem, gold_cost }`。语义为**双分支**：免费摘除只返还 90%，花元宝（`gold_cost`）100% 返还。 |
| js-next 现状 | 橙宝石基础拆解/降级链路已通，但无「免费 90% / 元宝 100%」双分支。 |
| **推荐默认** | **对齐原版双分支**。① 共享公式：`wp10-equipment-tech` 新增 `quoteOrangeGemRemove(useGold)` 返回 `{ returnBonus, goldCost }`；② 参数进配置表 `data/tables/seed/wp10-equipment-tech.json` 新键 `orangeGemRemove: { freeReturnRate: 0.9, paidReturnRate: 1.0, goldCost: <原版数值> }`；`goldCost` 与元宝/返还比例须在实施时从 `AmuletUI.cs` 与回包读取原版显示值后写入，**不得臆造**；③ 服务端权威扣元宝、写消费账本、发返还；④ 前端确认框明示「免费返还 90% / 花 X 元宝全额返还」；⑤ 单测覆盖免费、元宝、元宝不足、重复摘除。 |
| 备选 | 仅改前端文案与提示，数值不动（低优先）；或整体顺延阶段 7。 |
| 影响面 | `packages/shared`（wp10 公式）、`apps/server`（路由 + 账本 + 单测）、`apps/client`（文案与确认框）、`data/tables/seed/wp10-equipment-tech.json`。 |

## D1b · Ch.12 法宝降级（对应 6A `T6A-9`）

| 项 | 内容 |
|---|---|
| 原版真源 | `ArtifactDowngradeUI.cs`：降级后**重置到 1 级**；免费降级返还 `GetCost(0, currentLevel)` 强化石的 **90%**；花 **10 元宝** 返还 **100%**。 |
| js-next 现状 | `wp10-equipment-tech.ts` 已有 `getArtifactDowngradeQuote`（约 L1051）与 `downgradeArtifact`（约 L1494），返还口径未按原版比例/元宝分支。 |
| **推荐默认** | **对齐原版**：降级重置到 1 级；免费 90%、10 元宝 100%；`10` 元宝与 `0.9/1.0` 比例写入 `wp10-equipment-tech.json` 新键 `artifactDowngrade: { freeReturnRate: 0.9, paidReturnRate: 1.0, goldCost: 10 }`；`getArtifactDowngradeQuote` 返回 `{ levelAfter: 1, stonesFree, stonesPaid, goldCost }`，`downgradeArtifact` 按 `useGold` 分支扣元宝/发强化石并写账本；单测覆盖边界（1 级不可降、元宝不足、当前等级取价）。 |
| 备选 | 维持现状，仅补提示文案。 |
| 影响面 | 同 D1a（共享公式 + 服务端 + 前端 + 配置表 + 单测）。 |

## D2 · Ch.13 主角星宿与 760 行天赋表

| 项 | 内容 |
|---|---|
| 现状 | `feat/wave-r5-mall-release` 的 `cc1286b` 已交付：星灵科技修为扣费改为 level 驱动并扣 `require_practice`；天赋页切换为 760 行原版 `army_stars`（23 files，+8213/-395）。 |
| **推荐默认** | **已决，无需另拍板**：以 wave-r5 合入 `main` 后的实现为准；6A `T6A-10` 由「开发项」改为「复核项」，并确认修为余额在「`T6A-2` 兑换产出 → 星灵科技/天赋消耗」之间共用同一账本。 |
| 备选 | 若产品希望回退累计修为只读解锁，需单开专项 PR，不纳入 6A。 |
| 影响面 | 仅 6A 任务单修订（见 `WAVE-6-PREP-REVIEW.md` R1）。 |

## D3 · 45 巡查槽位 / 特训符 / 黑市商人（对应 6C `T6C-1`、`T6C-2`）

| 项 | 内容 |
|---|---|
| 原版真源 | `buy_patrol_slots`（4 行：`slot, cost`）；`general_patrol_templates`（6 行：`level, xuncha_name, xuncha_desc, xunlian_name, xunlian_desc`，区分「巡查」与「训练」）；`patrol_events`（13 行）；`area_patrol_bonuss`（6 行）；协议 `CSGeneralPatrolBuySlot_0x307`、`CSGeneralPatrolOneCD_0x308`、`CSGeneralAutoPatrol_0x312`、`CSGeneralDoPatrol_0x309`、`CSGeneralRefreshOnePatrol_0x306`、`CSGeneralRefreshPatrol_0x305`。**原版 551 表无「特训符」道具表与「黑市商人」独立表**。 |
| js-next 现状 | `wp12-content.ts` 已有巡查/训练基础逻辑，但未接 `buy_patrol_slots`；无特训符与黑市商人。 |
| **推荐默认** | **巡查槽位按原版表对齐；特训符与黑市商人走自研配置表闭环（参数全进表、不硬编码）**：① 新增 `data/tables/seed/wave6c-patrol.json`：`buyPatrolSlots`（由 `buy_patrol_slots` 原样导出 4 档 `slot→cost`）、`trainingTalisman: { itemId, name, desc, sourceQuestId: 2006, perTrainingCost: 1 }`、`blackMarket: { enabled, trigger: 'shop-refresh', discountRate, stockLimit, refreshHours }`；② 巡查槽位购买：`POST /wp12/patrol/slots/buy` 按档位扣费开槽（幂等、账本、槽位上限 4）；③ 特训符：道具形式，由历练兑换（quest 2006）产出，在练功房训练时每次消耗 1 个，原有免费次数保留为「前 N 次 0 消耗」，N 取表；④ 黑市商人：wp7 商店刷新时按 `blackMarket` 配置触发一次限时折扣，不新增独立货币与独立入口。 |
| 备选 | 特训符仅作展示道具不接玩法；黑市商人整体顺延阶段 7。 |
| 影响面 | `data/tables/seed/wave6c-patrol.json`、`services/wp12-content.ts`、`routes/wp12-content.ts`、wp7 商店服务、前端巡查/训练/商店面板、单测。 |

## D4 · 48 军团任务（对应 6C `T6C-4`）

| 项 | 内容 |
|---|---|
| 原版真源 | 551 张 device 表**无** `guild_task*` 表（guild 前缀共 16 张：babges/campaign_bosss/campaigns/classs/exps/lotterys/message_types/raid_bonuss/raid_win_bonuss/reputations/salary_mods/shop_bonuss/shops/tech_templates/tech_upgrade_requirements/war_bonuss）。 |
| js-next 现状 | `apps/server/src/services/wp13-guild-nation.ts` L616 `buildGuildTasks` 硬编码 4 条：`donate_1`、`donate_3`、`tech_1`、`nation_win_1`；进度读 `p9_wp13_guild_techs`、`p9_wp13_nation_participants`、成员当日捐献计数。 |
| **推荐默认** | **自研配置表驱动**：新增 `data/tables/seed/guild-tasks.json`，字段 `{ id, title, description, metric, target, rewards[], resetPeriod }`；`metric` 枚举先支持 `donations_today`、`max_tech_level`、`nation_wins`，再按 6C 新玩法追加 `guild_lottery_draws`、`guild_tree_water`、`guild_boss_hits`；`buildGuildTasks` 改为读表，现有 4 条原样迁入为默认种子，行为与既有单测保持不变。 |
| 备选 | 维持硬编码 4 条不动（零风险，但不可扩）。 |
| 影响面 | `data/tables/seed/guild-tasks.json`、`wp13-guild-nation.ts`（仅 `buildGuildTasks` 段）、既有 wp13 单测。 |

## D5 · 06 洛书阵核

| 项 | 内容 |
|---|---|
| **推荐默认** | **留阶段 7**，本次只出调研结论（历史调研 `PHASE-7-PREP-06-LUOSHU.md`，已由 `PHASE-7-TASK-LIST.md` `T7-B1` 定案并清理）：原版无配置表真源，仅 5 个运行时 db 结构，数值需自研。 |
| 备选 | 阶段 7 开工前单独立项评估。 |

## D6 · 视听素材：78 将角色动作语音范围

| 项 | 内容 |
|---|---|
| 数据口径 | `data/tables/seed/heroes.json` 448 将：GOD 73（含主角 `hero_main`）+ RED 5 = **78**，与「78 个角色动作语音」一致。 |
| **推荐默认** | 范围 = **RED 5 + GOD 73 共 78 将**；每将 4 个动作 `NORMAL_ATTACK / ULTIMATE_SKILL / STUN_SKIP / DEFEATED_BY_DOT` → **312 条 cue**；台词脚本落盘 `docs/audio/voice/voice-script.json`，录制与绑定规范见 [`VOICE-RECORDING-SPEC.md`](../audio/voice/VOICE-RECORDING-SPEC.md)。 |
| 备选 | 首批只录 RED 5 + 主角 4 形态（约 9 将 36 条），其余按版本追加。 |
| 影响面 | 仅文档与素材规范；不改业务代码、不改 `voice-cues.json`（保持 0/0 直到 mp3 落地）。 |

---

## 拍板记录

| 项 | 结论 | 日期 | 备注 |
|---|---|---|---|
| D1a | ✅ 对齐原版双分支：免费 90% / 花元宝 100% | 2026-12-27 | 用户当场拍板（推荐默认） |
| D1b | ✅ 对齐原版：重置 1 级；免费 90% / 10 元宝 100% | 2026-12-27 | 用户当场拍板（推荐默认） |
| D2 | ✅ 以 wave-r5 已交付为准，6A `T6A-10` 改为复核项 | 2026-12-27 | 用户当场拍板（推荐默认） |
| D3 | ✅ 巡查按原版 `buy_patrol_slots`；特训符 = 历练兑换产出的道具、训练每次耗 1；黑市 = 商店刷新按表概率触发的限时折扣 | 2026-12-27 | 用户当场拍板（推荐默认） |
| D4 | ✅ 新增 `data/tables/seed/guild-tasks.json`，现有 4 条原样迁入为默认种子，`buildGuildTasks` 改读表 | 2026-12-27 | 用户当场拍板（推荐默认） |
| D5 | ✅ 留阶段 7，本次只出调研结论 | 2026-12-27 | 用户当场拍板（推荐默认） |
| D6 | ✅ 78 将 × 4 动作 = 312 条 cue，台词脚本与录制规范本次全量产出 | 2026-12-27 | 用户当场拍板（推荐默认） |
