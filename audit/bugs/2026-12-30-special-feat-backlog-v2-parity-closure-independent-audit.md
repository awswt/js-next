# 专项独立只读审计报告：`feat/backlog-v2-parity-closure`（v2 专属任务与数据解码闭环）

- **审计日期**：2026-12-30
- **专项说明**：用户特殊要求专项审查——对分支 `feat/backlog-v2-parity-closure` 相对 `main` 的全部改动做多域并行只读独立审计，覆盖 `docs/REMAINING-PARITY-AND-BACKLOG-v2.md` 的 `Q-01~Q-04`（神将专属任务链与橙将幻境）、`P-01~P-05`（高级招募明月/赵云统一线与 6C 遗留阻断项）、`D-01~D-07`（ZigZag 数据解码治理），并复核测试反锚定（`docs/AGENTS.md` §5.7）与三包类型/测试门禁。
- **审计模式**：只读独立审计（未修改仓库任何代码/种子/文档/测试；未执行任何 git 写操作；仅产出本报告）
- **目标范围**：仓库 `E:\google\workspace\js\js-next`，`main` 基线 `d53a13d` → 提交 `9919934`（`feat(parity): 补齐 v2 专属任务与数据解码闭环`）的 `git diff d53a13d..HEAD`，共 **112 个文件**（+93,160 / −84,545，含 12 个重生成种子 JSON）；审计开始瞬间工作区为同一批改动的未提交状态，随后被提交为 `9919934`，审计对象与内容一致。未跟踪的 `audit/bugs/*.md` 与 `docs/plans/PHASE-7-TASK-LIST.md` 仅作参考，不计入本批改动。
- **问题严重度统计**：**P0 = 0，P1 = 3，P2 = 24**（另列观察项 10 条，不计入统计）
- **最终结论**：**BLOCKED**
  - 主目标闭环（`Q-01/Q-02/Q-03/Q-04`、`P-01/P-03/P-04`、`P-02` 数值真值、`P-05` 账本/巡查/捐献/埋点四项、`D-01/D-02/D-03/D-04/D-06/D-07` 已迁移域）经对照 `js-origin` 已解码原表与 C# 原文核验成立，门禁三包 `typecheck` 全绿、测试通过；
  - 阻塞点为 3 个 P1：① 解码重生成后 `quests.ts` 爵位条件 `condition_type=53` 仍残留 `/2`，任务 46 在当前工程永远不可完成（本分支种子解码引入的回归）；② `extract_wp7_shops_economy.py` 已切到解码真源但 `wp7-shops-economy.json` 未同批重生成（§零 明令禁止的单边切源，线上 WP7 商店/VIP 数值仍为旧翻倍值）；③ 赵云线 `id=5`「拥有赵云」未按原版 `doHaveGeneral` 同源进阶口径判定且缺行号注释。
- **证据等级约定**：`observed`（源码/原表原文直读）、`derived`（由真值推导）、`inferred`（推测服务端行为，客户端源码不可证）。
- **原版核对方式**：按 `js-origin` skill 工作流，以 `origin_query.py`（`sem`/`table`/`code`）与 `js-origin/extracted/tables/device/*.json`（manifest `zigzagDecoded: true`，已解码真值，不再 `*2`/`/2`）及 C# 原文行号交叉核对；Python 使用 `E:\google\workspace\js\.venv\Scripts\python.exe`；未自写脚本扫描 `js-origin`，未修改 `js-origin` / `raw_assets`。

---

## 一、门禁实测结果（单包串行，`--maxWorkers=10`）

| 包 | typecheck | vitest 结果 | 耗时 | 备注 |
| --- | --- | --- | --- | --- |
| `@js/shared` | ✅ exit 0（35.6s） | ✅ 41 文件 / 357 用例全绿（67.1s） | — | 无报错 |
| `@js/server` | ✅ exit 0（64.8s） | ✅ 88 通过 + 3 跳过（91 文件）/ 643 通过 + 13 跳过（656 用例），0 失败 | 1149.7s | 3 个 skipped 为 PG 集成/方言/并发测试，本机无 PG 环境，预期跳过 |
| `@js/client` | ✅ exit 0（85.1s） | 首轮 104 通过 / 2 失败（106 文件），744/746 用例通过 | 381.4s | 两例失败均为满载并发超时：`wave6c-capital-monsters-ui.test.tsx`（动态 import 20s 超时）、`wave-a2-vfx-sfx.test.ts`（资产扫描 5s 超时）；两文件及其源码依赖均不在本分支 diff；**隔离复跑分别 33/33、16/16 全绿**，判定环境性非回归 |

其他门禁：`git diff --check d53a13d..HEAD` 有 1 处空白告警（`packages/shared/src/index.ts:118` EOF 空行，见 P2-22）；禁止文件扫描（`raw_assets|js-origin|\.env|\.db$|signing|secret|_scratch`）0 命中；Python 改动脚本 16 个全部通过 `py_compile`；可指定输出路径的 7 个脚本在 TEMP 连续两遍输出 SHA-256 字节级一致且与已提交 seed 一致（固定写仓库路径的 5 个脚本与 2 个 Node mjs 为遵守只读纪律未实跑，语法编译通过）。

---

## 二、P1 阻断发现

### P1-1 ｜ `quests.ts` condition_type 53 仍对已解码 `condition_param1` 除 2，爵位任务不可完成
- **位置**：`apps/server/src/services/quests.ts:397-399`（`deriveQuestProgress` case 53）
- **根因**：本分支已重生成解码后的 `quests-parity.json`，并把共享公式 `questTargetFromCondition` 从 `ceil(p1/2)` 改为 `floor(p1)`（`packages/shared/src/formulas/quests.ts:99-101`），但 `deriveQuestProgress` 的 case 53（爵位/竞技场排名）漏改，仍写 `Math.floor((row.condition_param1 ?? 2) / 2) - snapshot.arenaRank.rank + 1`。
- **证据**：`observed` — `device/quests.json` id=46：`condition_type: 53, condition_param1: 10, name: 爵位达成`；seed `quests-parity.json` 同值（10）。`derived` — 视图目标 `target = questTargetFromCondition(10) = 10`，内部上界 `floor(10/2) − rank + 1 = 6 − rank ≤ 6 < 10`，`progress >= target` 恒不成立 → 任务 46 永远无法完成；其余 type 53 任务同受影响。`inferred` — 原版服务端权威排名口径不在客户端源码内，最终阈值方向（是否 `rank <= param1`）需按服务端规则确认。
- **影响**：主线/成就类任务 46（及同类型任务）在本次种子解码上线后由"可完成"退化为"永不完成"，属于本分支同域清理遗漏引入的功能回归。
- **最小修复建议**：改为 `Math.max(0, Math.floor(row.condition_param1 ?? 1) - snapshot.arenaRank.rank + 1)`（去掉 `/2`，同时核对排名方向语义），并补一条正反用例（达标完成 / 未达门槛拒绝），断言出处注明原表 `quests.id=46, condition_param1=10`。同时全仓复扫其他消费 `condition_param1` 的 `/2` 残留（如本报告已核实的 `hero-systems.ts:488` 仅属 fallback 合成守军等级，非解码补偿，可不改）。
- **反锚定核查**：该 case 当前无任何测试覆盖，属覆盖缺口。

### P1-2 ｜ WP7 经济提取脚本已切解码真源，但 `wp7-shops-economy.json` 未同批重生成（§零 单边半切换）
- **位置**：`tools/extractor/extract_wp7_shops_economy.py:1-50, 796-826`（已改用 `scripts/extract/lib/origin_tables.py` 的 `load_table/resolve_origin_dir` 读 `js-origin/extracted/tables/device`）；种子 `data/tables/seed/wp7-shops-economy.json`（本提交未改）
- **根因**：违反 `docs/REMAINING-PARITY-AND-BACKLOG-v2.md` §零「严禁只换脚本/seed 单边修改」的原子切换纪律：脚本已迁到解码源，但 committed seed 仍是旧 pkl 未解码（ZigZag 翻倍）数值，且消费侧 `apps/server/src/services/wp7-shops.ts` 直接使用 seed 的 cost/amount/限额、无 `/2` 补偿。
- **证据**（`observed`，原表 `origin_query.py table shops --id 1`）：
  - 原表 `shops` id=1：`{id:1, idtreasure_type:3, param0:1, param1:1, cost_type:4, cost:1000}`；committed seed `shops[0]` 为 `{"id":2,"treasureType":3,"param1":2,"costType":4,"cost":2000,"param0":2}`（整表 id/param/cost 均为翻倍原值）。
  - committed seed `vipTemplates[0]`：`changeGoldTimes:2, staminaBuyTimes:4, energyBuyTimes:4, challengeBuyTimes:6, generalSlot:12, trainingSlot:2, trainingTimes:40, patrolTimes:6`；原表 `vip_templates[0]` 真值为 `1/2/2/3/6/1/20/3`。
  - committed seed `godBonuss`：`levelDown 16/12/8/4/0, idTroop 0/2/4/6/8`（真值 `8/6/4/2/0, 0/1/2/3/4`）；`practiceExchangeGolds`：`times 2/4/6, gold 50/100/100`（真值 `1/2/3, 25/50/50`）。
- **影响**：当前线上 WP7 商店价格/兑换数量、VIP 购买次数与武将槽位上限等均为原版真值的 2 倍；本分支只改脚本不改 seed，使"重跑脚本即整域改值"成为未声明的隐性炸弹，并阻断 D-05 单域闭环。
- **最小修复建议**：二选一并在 PR 说明登记——(a) 本域内同批用新脚本重生成 `wp7-shops-economy.json`，逐项核对 `wp7-shops.ts` 消费口径与测试期望（附新旧 diff 摘要）；(b) 将 `extract_wp7_shops_economy.py` 切源改动回退到 WP7 专项批次，不在本分支单独切源。
- **存量兼容**：重生成后 VIP 权益/已购次数/当日兑换计数需评估既有存档口径（§6.2 决策 4）。

### P1-3 ｜ 赵云线 `id=5`「拥有赵云」仅精确匹配 `hero_gen_69`，未按原版 `doHaveGeneral` 同源进阶口径
- **位置**：`apps/server/src/services/premium-quests.ts:433-439`；测试 `apps/server/src/__tests__/premium-quests-unified.test.ts:329-336`
- **根因**：原版 `PremiumUI.doHaveGeneral`（`PremiumUI.cs:5760-5792`）按 `general_origin` 把同 origin 更高 `form` 的进阶形态一并视为拥有，并同时检查 `form_generals_` 与 `GeneralsOutSquad`；实现仅 `findByPlayerAndTemplate(playerId, 'hero_gen_69')` 精确匹配，且未按任务卡要求"在代码注释写明行号"。
- **证据**：`observed` — `PremiumUI.cs:5760-5792` 原文循环 `general_origin` 同源更高 `form`；`device/general_origins.json` 中 69 赵云与 234 赵子龙同 `origin=66`。`derived` — js-next 英雄/玩家模型无 origin/form 字段，未做族回退。`inferred` — 服务端是否同样按同源族判定未证实。
- **影响**：已持有进阶形态 234（同源 66）的玩家在 `quest69=1`（id=5）步会被误拒 `PREREQUISITE_NOT_MET`，与原版口径不符（常规流程中 234 是 id=8 终奖，前置先持有概率低，属确定性口径缺口）。
- **最小修复建议**：按 `general_origins` 同源族（69 ↔ 234）回退查询（或明确在产品/任务单中记录"本工程按精确模板 69 判定"的差异决策），并在 `premium-quests.ts:433` 注释注明 `PremiumUI.cs:5760-5792`；补一条"持有进阶形态 234 亦可通过 id=5"的正向用例，保留"仅持有其它模板拒绝"负向用例。
- **反锚定/事务**：该分支为前置校验，失败不扣资源不写 claim（已有反向断言 progress 保持 1）；单事务与幂等见 §四已核实项。

---

## 三、P2 发现清单

### A 域（神将任务链 / 橙将幻境）

- **P2-1 节点档位奖励无 claim 账本，缺并发 e2e**
  - 位置：`apps/server/src/services/orange-fairy.ts:733-790`（`challengeOrangeFairyNode`），对照宝箱 `:804-856`。
  - 根因/影响：节点挑战只按位掩码 `previousStar & bit === 0` 判新达成并发奖，未写 `wp9_claims` 或进度行已发档位记录；并发双胜请求若在隔离下读到同一旧 `previousStar`，理论上可重复发档位奖励，当前仅靠 `findByIdForUpdate` 玩家行锁与读已提交兜底，无用例验证。`observed/inferred`。
  - 建议：节点档位发奖落 claim 账本（`claimKind='orange_fairy_node_reward'`，键 `campaign:troop:bit`）或在进度行记录 `rewardedBits`；补节点挑战 `Promise.all` 并发 e2e。
- **P2-2 测试直写 DB 夹具（claim/进度/魂行）需按 §5.7 口径复核**
  - 位置：`orange-fairy.e2e.test.ts:102-127, 234-257`（`insertQuestClaim` 直接插 15 条 `wp9_claims` 验证 `buildChainStates`；`setNodeStar` 直写 `orange_fairy_progress`）、`orange-quest-chain-parity.e2e.test.ts:134-188`（`setAllNodesStar` / `addOrangeSouls` 直写魂行）、`premium-quests-unified.test.ts`（`INSERT player_heroes/player_souls`）、`anecdote-elite.e2e.test.ts:129`、`p97-monetization-events.e2e.test.ts:~784`、`wave6c-patrol.test.ts:839+`（planted 历史账本行）。
  - 判定：均为前置状态构造，未把服务端应发奖励直接写成断言成果，也未回填实现输出；但按 §5.7 第 1/3 条"验收必须走真实可达路径"属需复核模式（链状态已另有真实 claim 路径覆盖）。
  - 建议：链流转尽量走真实 claim 接口；保留的直写夹具加显式注释"测试夹具，非生产可达路径"，并补齐对应真实入口断言。
- **P2-3 验收覆盖缺口：雷铜 134 负向、余额少 1 点边界、链 2/3 终步 `endgen` 端到端**
  - 位置：`orange-quest-chain-parity.e2e.test.ts`。
  - 缺口：未断言仅拥有 `hero_gen_134` 雷铜时任务 1 拒绝；type=1 缴纳仅测 0 余额未测"差 1 点拒绝且不扣费"；任务 10（5000 橙魂，endgen=1220）与任务 15（7000 橙魂，endgen=0）未走真实 claim 端到端断言（终奖 247/1220 与解锁状态未全链验证）。`observed`。
  - 建议：按 `general_quest_conditions` 原表真值（1/6/11 param0=67/15/277；5/10/15 param1=3000/5000/7000）补三条用例。
- **P2-4 任务面板「前往幻境」深链未定位到具体战役**
  - 位置：`apps/client/src/ui/panels/wp9/Wp9HeroGrowthSections.tsx:434-440`、`ui-store.ts:114/156`、`ModalHost.tsx:415-417`。
  - 影响：`openModal({type:'orange-fairy'})` 不携带 campaignId，仅打开默认页签，不预选 258/259/… 对应战役；不满足 Q-02"跳转到对应橙将幻境战役界面"。
  - 建议：模态条目支持 `initialCampaignId`，进入后滚动/高亮目标战役。
- **P2-5 幻境链展示名用前置将别名（关羽/杨戬），与终奖神将真名（关圣帝君/二郎真君）不一致**
  - 位置：`scripts/extract/build-orange-fairy.py:43/51`（硬编码 `name: "关羽"/"杨戬"`）→ `data/tables/seed/orange-fairy.json` chains[0/1].name → `orange-fairy.ts:434` 视图直出 `chain.name`；`FairySelectUI.tsx:447` 渲染。
  - 证据：`observed` — `general_templates` id=212 name=`关圣帝君`、id=247 name=`二郎真君`、id=1220 name=`斗姆元君`；与 `hero-systems.ts` WP21 展示名不一致。
  - 建议：脚本与视图改取 `general_templates.name`（或显式区分"前置将/终奖神将"）。
- **P2-6 条件类型 4（无伤+指定武将出战）判定不完整、type=3（主角兵种）恒 false（本批休眠）**
  - 位置：`apps/server/src/services/orange-fairy.ts:685-691`；对照 `campaign_condition_types` 行 4 与 `TooltipDraw_FairyCond.cs:30-32`。
  - 影响：9 部 46 节点全为 type=2 暂不触发；后续接入含 type 3/4 的战役会误判徽章。`observed`。
  - 建议：type4 补"param0 指定武将同时出战 + 我方无阵亡"；type3 预留主角兵种映射并在种子出现时启用。
- **P2-7 节点挑战未扣体力**
  - 位置：`orange-fairy.ts:733-790`。原版战役战斗扣 `stamina_consume`（`CampaignBaseUI.cs:500`、`CampaignUI.cs:942`，数值由服务端回包下发，客户端静态表无幻境体力字段）。`observed/inferred`。
  - 建议：产品/服务端确认幻境体力成本后补扣减与不足拒绝；未定稿前在代码注释标注"待拍板"。
- **P2-8 橙将幻境敌方阵容为兵种/NPC 名启发式映射，非原版阵容真值**
  - 位置：`scripts/extract/build-orange-fairy.py`（`ARMY_ROLE_HERO_NAMES` 名表与槽位回退）→ seed 46 节点 `enemies[].heroId`。
  - 证据：原版 `campaign_troop_armys` 仅含 `idarmy/captain/location_random/army_random/army_categorys`，名称与属性在 `army_templates` 兵种表；脚本把兵种名映射为本工程武将模板，等级取 troop 等级 68、星级默认。`derived`。
  - 建议：按 `army_templates` 兵种属性复核映射强度，seed 注释标明推导依据。
- **P2-9 决策 1「产品拍板默认」注释口径偏弱**
  - 位置：`packages/shared/src/schemas/orange-fairy.ts:16-17, 31-39`、`orange-fairy.ts:453-457`。
  - 影响：顺序（关圣帝君→二郎真君→斗姆元君）已固化到 seed/schema，行为正确；注释仅写"产品默认"，未显式写"产品拍板默认，非原包静态值"（§6.2 决策 1 要求）。
  - 建议：注释补足该措辞。

### B 域（高级招募明月/赵云统一线）

- **P2-10 明月线入口未按原版 `checkMingyue` 做「拥有 22」门禁**
  - 位置：`apps/server/src/services/premium-quests.ts:607-609, 630-668`；原版 `PremiumUI.cs:4933-4940`（`quest22==3` 隐藏，否则 `doHaveGeneral(22u)` 才开放）。`observed/derived`。
  - 影响：未持有 22 明月的玩家也能看到并推进明月线（不影响步骤扣费发奖正确性）。
  - 建议：state 视图按拥有 22（含同源进阶口径）过滤 mingyue 线可见性，服务端是否二次校验随产品口径确定。
- **P2-11 赵云 `id=9`（254×7 → 法宝 31）特殊档未接入且未显式标注待拍板**
  - 位置：`premium-quests.ts:143-153`（按 `quest_maxstep=5` 只取 id 4..8，id=8 后即 `completed=true`）；原版 `PremiumUI.cs:3410-3413` 在 `quest69==4 || VIP>=7` 另渲染第 5 条并走 `cs_zhaoyun_quest_new`。
  - 判定：未自造 `premium_quest_progress` 钱包或伪造计数（符合禁止项）；但代码/文档未显式注释"id=9 计数来源待产品拍板"。`observed/inferred`。
  - 建议：补注释/文档登记待拍板；接入时从 `SCZhaoyunQuest*` 回包字段取计数，不得新造钱包键。
- **P2-12 旧独立表 `player_premium_quests` DDL 残留（无任何服务读写）**
  - 位置：`apps/server/src/db/wave6c-guild-city.schema.ts:21,132-142`；迁移文件 `drizzle/0029_*.sql`、`drizzle-pg/0027_*.sql` 仍 `CREATE TABLE player_premium_quests`。
  - 判定：全仓 Grep 仅 DDL 2 处命中，服务代码 0 处读写（`observed`）；历史迁移不可删改，但新库建表语句属死代码。
  - 建议：从当前 schema 定义移除建表语句与注释（迁移历史保留），复核 `wave-6-foundation.test.ts` 期望表清单。
- **P2-13 赵云新/旧表切换用进程级 env，未建模原版角色级标志**
  - 位置：`premium-quests.ts:111-121`（`process.env.PREMIUM_ZHAOYUN_NEW_TABLE`）；原版 `PremiumUI.cs:2170/2175/3562/3583` 为 `isNewNewbieActivity` 与 `isNewerZhaoYunQuest` 角色级标志。`observed/derived`。
  - 影响：当前两表仅 id=6 奖励差异（声望 5000 vs 铭石 5000），短期影响有限；按账号分流需求无法满足。
  - 建议：注释注明 env 为临时适配；需要时落玩家状态字段。
- **P2-14 客户端文案「紫品及以上」与实际资格口径不符**
  - 位置：`apps/client/src/ui/panels/premium/PremiumQuestPanel.tsx:482, 526`；服务端 `premium-quests.ts:59` 为 `{GOLD, RED, GOD}` 对应原版 `template.color >= 4`（橙将及以上，`PremiumUI.cs:4372-4378`；`general_templates` 67/68/69 color=4）。`observed`。
  - 建议：文案改「橙将及以上」。
- **P2-15 `claimPremiumPurple` 残留死代码**
  - 位置：`premium-quests.ts:737-791`（为取 `def` 仍调 `resolveLineDef`/`readProgress`，兼容路由 `/:line/claim` 忽略 line）；`routes/premium-quests.ts:51-65`。
  - 建议：移除 line 相关调用，响应改里程碑语义，兼容路由注释标明 line 被忽略。
- **P2-16 缺并发双请求专项测试；赵云 id=6 扣费硬编码 treasure=10 未读行字段**
  - 位置：`premium-quests.ts:441-446`（对照明月分支 `:465-467` 读 `row.need_treasure`）；`premium-quests-unified.test.ts` 仅有重复请求 409 用例（`:391-394, :451-454, :602-606`）。`observed`。
  - 建议：id=6 改读 `row.need_treasure`；补同 line 连打两次/并发不双发用例。
- **P2-17 `wp11-pve` 仍向消费账本写 `spendKind='item'` 非元宝行（纵深防御残留）**
  - 位置：`apps/server/src/services/wp11-pve.ts:1872-1880`。统计侧已按 `spendKind='gold'` 过滤（`p97-monetization-events.ts:461-462, 783-784, 2511`），不会再刷返利；但非元宝写入入口未清理。`observed`。
  - 建议：评估镇妖塔体力兑换是否仍需记账，不需则移除调用。

### C 域（数据解码治理）

- **P2-18 P7 通天塔/封魔/试炼与剧情场景：提取脚本已切解码源，seed 未重生成（同 P1-2 半切换）**
  - 位置：`tools/extractor/extract_p7_pve_towers.py:708-716`、`extract_p7_scenarios.py`；`data/tables/seed/p7-pve-towers.json`、`p7-scenarios.json`（未在本提交重生成，source 仍标 `raw_assets/_decoded_tables.pkl`）。
  - 证据：`observed` — 原表 `skytower_reward_chest_items` type 4 param1=8000、type 57 param1=50/25，committed seed 为 16000/5/2；原表 `skytower_settings.challenge_times=3`，seed `dailyFreeChallenges=6`；部分 `enemies[0].heroId` 映射漂移（如 `hero_gen_9` vs 重生成 `hero_gen_216`）；`p7-scenarios.json` 与重生成产物差异仅为台词 `side` LEFT/RIGHT（纯展示层）。
  - 建议：随 P7 批次重生成并核对守军映射命中率与场景站位口径，或回退脚本切源改动。
- **P2-19 外传/精英战役缺省奖励数量兜底未按解码中位数重取**
  - 位置：`scripts/extract/build-anecdote-elite.py:82-87`（`MISSING_AMOUNT_DEFAULT`），消费点 `:422-426`；D-04 明确要求按同类型解码后中位数重取。
  - 证据：`observed` — 本 seed 427 战役子集内 type 6 practice 425 行 param1 全缺失、兜底 500（全表中位数 192）；type 57 玄铁兜底 20（中位数 2000）；type 46 精华兜底 10（中位数 1000）；type 30 铭石兜底 100（子集 600/全表 4000）；type 9 兜底 16（中位数 10）；type 10 兜底 100（中位数 150）等，偏差最大约 10×。
  - 建议：按子集/全表解码中位数重算兜底，或在 seed/schema 标注缺省而不填固定数量。
- **P2-20 wp8 四张缺失表依赖旧 seed 沿用，无法从解码真源可重复生成**
  - 位置：`scripts/extract/build-wp8-progression.py:70-75, 129-147`（`LEGACY_SEED_CARRYOVER_TABLES`：`general_book_guards`、`divine_trial_stages`、`divine_general_settings`、`divine_general_training` 在 `device` 目录不存在，从已存在 OUTPUT_PATH 整表沿用）。
  - 影响：干净 checkout 下重跑脚本丢 4 表；沿用值解码状态无法在 device 真值上复核。`observed`。
  - 建议：确认真值来源（pkl/sqlite/表别名）并补解码映射；过渡期在 meta 标注 `carried_from_previous_seed`。
- **P2-21 神格采矿旧 `idtroop`（0/2/4/6/8）无显式迁移或重置策略**
  - 位置：`divinity-config.ts` 已按解码 idtroop 0..4 精确匹配；`apps/server/src/db/wave6a-growth.schema.ts:46` 按 `date_key` 每日行 + `defeatedMask` 位掩码；未发现 migration journal 中矿区/外传/修为计数的迁移或重置语句。
  - 判定：DB 不持久化旧 idtroop，槽位 bit 对齐，旧值 6/8 请求安全落空，日切自动重置缓解风险；但 §6.2 决策 4 / D-03 要求显式 old/2 映射或一次性重置说明，当前缺失（anecdote 按 campaignId、practice 按日计数，键不受影响）。`observed/inferred`。
  - 建议：上线说明明确"矿区当日进度随版本重置"，或补 old/2 兼容映射。

### D 域（跨模块 / 卫生 / 反锚定）

- **P2-22 `packages/shared/src/index.ts:118` EOF 多一空行**
  - 证据：`git diff --check d53a13d..HEAD` 报 `new blank line at EOF`。`observed`。建议删除多余空行。
- **P2-23 头像 schema 默认值 2000/2002→1000/1001 未补 drizzle 迁移**
  - 位置：`apps/server/src/db/schema.pg.ts:1303-1305`、`schema.sqlite.ts:1426-1428`；本分支未改 `drizzle/`、`drizzle-pg/`。
  - 影响：仅对新建库/新玩家生效，存量库旧行仍 2000/2002。`observed/derived`。
  - 建议：如需存量一致补幂等迁移；否则交接文档注明仅新服默认值。
- **P2-24 被触及测试文件内历史遗留弱断言（>0/非空）**
  - 位置（抽样，非本分支新增行）：`spirits.e2e.test.ts`、`wave6a-wp8-alignment.e2e.test.ts`、`wp11-pve.test.ts`、`wp14b-social-events.e2e.test.ts`、`wp9-hero-systems.e2e.test.ts`、`packages/shared/src/schemas/wp8-progression.test.ts:115`。
  - 判定：本分支新增/修改断言已逐项带 `// ref:` 与精确冻结值（D 域抽样 15 个测试文件全部与原表一致）；上述弱断言多为未改动历史行。`observed`。
  - 建议：后续波次把涉及发奖/扣费的弱断言补成精确数值 + 正反用例。

---

## 四、已核实通过项（observed / derived）

### Q-01~Q-04（域 A）
- **Q-01**：`hero-systems.ts:2173-2178` condition1/2/3 直接等值查 `general_quest_conditions.id`（1..15），无 `*2` 残留；type=1 `param1` 未 `/2`（条件 5/10/15 = `param0=40, param1=3000/5000/7000`），`param0` 区分钱币/蓝/紫/橙/红魂（对照 `GeneralQuestUI.cs:255-275`）；type=2 按 `param0=67/15/277` 匹配 `hero_gen_*`（不按品质/颜色）；type=3 全节点 `star_level & 2`（对齐 `check_camp` `GeneralQuestUI.cs:221-238`）；`WP21_ORANGE_QUEST_CHAINS`（`:1486-1560`）三条链展示名"关圣帝君/二郎真君/斗姆元君"，`zhaozilong(234)` 已拆离；终奖 `general_quest_rewards` param0=212/247/1220 逐行一致（`:2303-2318`）。
- **Q-02**：`seed/orange-fairy.json` 9 战役 258/259/260/343/344/345/723/725/726、节点 6/6/5、5/3/4、8/6/3（46 节点）、46 节点条件（全 type=2）、138 行节点三档奖励（`campaign_troop_drops`）、27 行宝箱奖励（`campaign_drops`）与原表全量比对 0 处不符；战斗经 `loadPlayerBattleContext` + `simulateBattle` 服务端权威（`orange-fairy.ts:750-763`）；位掩码 `旧值 | 新达成位`（`:268-273`），聚合星数对齐 `Campaign.cs:164-190 makeStarLevel`；未全 bit1 时 claim 拒绝（`hero-systems.ts:2239-2244`）；旧假 `challenge` 分支已移除（非 claim 动作返回 409）。
- **Q-03**：链状态由 `wp9_claims(claimKind='general_quest')` 终步推导（`orange-fairy.ts:405-450`）；未开放链服务端拒绝（`hero-systems.ts:2181-2186`）；终步同事务发将+解锁+写 claim（`:2269-2327`），重复领取 `EVENT_ALREADY_CLAIMED` + 唯一索引兜底；顺序固化 `productChainOrder=[guanyu,yangjian,doumuyuanjun]`、`defaultOpenChainId=guanyu`。
- **Q-04**：`FairySelectUI.tsx:47-52` 四页签（12/13/14/22，仅 13 可用，对照 `FairySelectUI.cs:8-14`）；三宝箱 `1<<index` 校验、未达成拒绝/重复领 409/并发双请求只成功一个（`orange-fairy.e2e.test.ts:340-505`），同事务发奖；奖励来自原版 `campaign_drops` 静态表，未见编造。
- **通用**：路由以 `getAuth(request).playerId` 绑定身份，请求 schema `strict()` 不含 playerId；SQLite/PG 双 schema 同步；`ensureOrangeFairySchema` 在路由入口注册。

### P-01~P-05（域 B）
- **P-01**：6C 独立服务/路由/测试/schema/客户端 API 均删除（`Test-Path` 全 False）；旧 `/general-quests` 对 `questId > 100000` 一律 409（`hero-systems.ts:2154-2160`），新线唯一写路径 `/api/v1/premium-quests/*`，状态落 `wp9_quests(22/69)` + `wp9_claims(premium_line_step)` + `wp7.currencies.purple_gen_award`；测试 `p97-wp21-creation-quests.e2e.test.ts:156-181` 实证旧路由被拒。
- **P-02 数值**：种子 4 表（`premium_general_quests` 22/69、`quest_startid` 1/4、`quest_maxstep` 3/5；`premium_quests` id 1..9；`premium_quest_news` id 4..9 且 id=6 为 30 铭石×5000；`premium_purple_gens` 1→9×10 / 2→10×100 / 3→30×1000）与原表逐行一致；`award_treasure=255` 空奖励直接返回空不查 `treasure_types`（`premium-quests.ts:361`、`hero-systems.ts:1565-1566`，对齐 `_Treasure.cs:71-77`）；VIP3/VIP5 元宝直领门槛有原版依据（`PremiumUI.cs:5854 / :3443,:3457`），非新增拒绝条件；gold_cost=0 末段（id=8）拒绝元宝直领（`premium-quests.ts:690-692`）；id=4 等级≥70；id=6 扣 3000 强化石（硬编码见 P2-16）；id=7 扣 2000 橙魂空奖励推进；id=8 发 `hero_gen_234`×1；重复武将转化复用既有 `p5.fragments` 入账（`hero-systems.ts:2036-2077`）。
- **P-03**：`claimPremiumNews`、`/general-quests/premium-news/claim`、客户端 `claimPremiumNews`、旧 schema/API/测试全部移除；全仓 Grep 无 `wave6c-premium` / `claimPremiumNews` / `premium-news` / `premium_news_claim` / "精彩活动新闻" 残留；`hero-systems.ts` 无 422/468/3003/孙尚香 残留；旧 `premium_news_claim` 行不卡新线（claim kind 键空间独立）。
- **P-04**：账号单字段 `purple_gen_award`（0..3），`color>=4` 资格，每次仅推进一档、多线共享、单事务 + claim 键 `premium_purple_award:<num>` 幂等。
- **P-05 关闭复核**：① 消费账本：`p97-monetization-events.ts:783-784`（`consumeStatsInTx`）、`:461-462`（`buildWallet`）、`:2511`（`claimConsumeRank`）均过滤 `spendKind='gold'`，`wave6c-patrol.test.ts:839+` 正反夹具；② 巡查上限：`wp12-content.ts:1618-1637` 未购不限次、已购按档位上限；③ 捐献：`wp13-guild-nation.ts:1422-1473` `donateGuild` 仅 `activityId 20`，不再用元宝数推珠宝、不再双推 29/31；④ T6C-9：`wp12-content.ts:2449-2454` type39 定向 `questIds:[2006]`，旧自证常量数组移除，`wave6c-quest-conditions.test.ts:170-248` 正反覆盖。**未复核**：P0-1 主城驱怪属前端大场景域，不在本批三域审查范围，应由对应域独立复核。
- **事务/幂等/权限**：`advancePremiumQuest`/`payPremiumQuestWithGold`/`claimPremiumPurple` 均在 `db.withTransaction` 内；`wp9_claims` 唯一索引 `(player_id, claim_kind, claim_key)`（`db/wp9-hero-systems.schema.ts:199`）；四路由全部 `preHandler: guard` + `getAuth(request).playerId`；`line` 由枚举 schema 校验，步进 step 服务端推导不可传。

### D-01~D-07（域 C）
- **D-01**：`wp9-hero-systems.json` 全组表（general_quests 15 / general_quest_conditions 15 / general_quest_condition_types 3 / general_quest_rewards 15 / premium_quests 9 / premium_quest_news 6 / premium_purple_gens 3 / premium_general_quests 2）与 device 解码真值 0 字段不一致；`build-wp9-hero-systems.py` 旧 `qid*2` 与伪关卡构造已删除；`hero_battle_stages` 假 `campaign:516…` 条目已清理。
- **D-02**：`practice-exchange.json` 0 不一致（times 1..10 gold 25/50/50/…；rate 10/30/50/…）；`practice-exchange.ts` 改为按 id/times 显式查找；`export-practice-exchange.mjs` 与 `export-divinity-mine.mjs` 默认路径已修正（`path.resolve(ROOT,'../js-origin/...')`）。
- **D-03**：`divinity-mine.json` 0 不一致（godBonuss idtroop 0/1/2/3/4、levelDown 8/6/4/2/0）；`divinity-config.ts` 精确匹配无模糊回退。
- **D-04**：`anecdote-elite.json` 427 战役 level 与 `campaign_troops` 全量一致（427/427）；奖励类型映射键与 `treasure_types` 解码名一一对应（含 18 声望等）；`build-anecdote-elite.py` 在已解码源可生成并 exit 0（幂等两遍一致，与 committed seed 字节级一致）。
- **D-05**：本次迁移的 p97-limited-shops（3774+15096 行 0 不一致）、p97-monetization-events（29 表 885 行 0 不一致）、wp11-pve（60 表 0 实质不一致，仅 float32 序列化 epsilon）、wp15（雕像 1..4→137..140 一致）、quests-parity（14 表 0 不一致）、spirits（抽样一致）、wp8（present 表一致）均与原表真值一致；`build-wp11-pve.py` 局部 zigzag 补偿已删除；`build-trial-maze.py` 按 manifest 单一解码路径且产物与已提交一致；schema source 字面量（p97-limited-shops:52、p97-monetization-events:331、wp11-pve:362、wp15-social:218）与 seed meta 一致；共享入口 `scripts/extract/lib/origin_tables.py` 优先读 device JSON 并校验 manifest `zigzagDecoded===true`。
- **D-06**：`export-practice-exchange.mjs`、`export-divinity-mine.mjs` 错误注释与 `2*i` 补偿已删除；`hero-systems.ts` 422/468 错误注释与 6C 审核文案已清理。
- **D-07**：`build-trial-maze.py` 防二次解码更新已在提交内；本分支未对 worktree 分支做清理（属流程收尾，非代码缺陷）。
- **卫生**：`git ls-files` 无 `__pycache__`/`.pyc`/`_scratch_*`/`data/tables/extracted` 被追踪；`data/tables/extracted` 已忽略；提交未夹带 `raw_assets`/`js-origin`/`.env`/`.db`/密钥。

### 跨模块（域 D）
- `spirits.ts`（精魄/技能宝物 ID 74/75/76/77、训练 type1/2、`nextId` 链需求等级，对齐 `SpiritSkillUpgradeUI.cs:406-414, 467-480`）、`wp15-social.ts`（雕像键 1..4）、`wp12-content.ts`（255 空奖励，254 为只读展示残留观察项）、`p97-monetization-events.ts`（-1 空槽哨兵过滤）、`formulas/quests.ts`（`questTargetFromCondition` 去 `/2`，但服务端 case 53 漏改见 P1-1）均与解码原表一致；`docs/AGENTS.md` 仅增补 §5.4 检索强制约束块，与既有规则无冲突；依赖新增仅 `happy-dom ^21.0.4`（devDependency，锁文件已同步）。
- 反锚定：本分支新增/修改断言抽样 15 个测试文件（spirits/spirit-spec/wave6a-practice/wave6a-divinity/quests-mail/wp8/wp8-r3c/wp11/wp14b/p97-limited-shops/p97-monetization/anecdote/wave6a-wp8/wp9 schema/wp12）均带 `// ref:` 且期望值与原表解码真值一致；未发现自证循环或实现输出回填快照；前置直接 SQL 夹具见 P2-2。

---

## 五、观察项（不计入统计）

1. D-05 延后批次仍走 pkl：battle-parity、campaign-parity、formations-parity、p7-grave-troops、p97-creation、p97-festivals、wp10-equipment-tech、wp12-content、wp13-guild-nation、wp14a、wp14b 的 seed 仍标 `_decoded_tables.pkl`，对应脚本未迁移，与 backlog「分批独立 PR」声明一致，非本提交引入。
2. `extract_wp7_shops_economy.py:817-822` 保留 legacy `--pkl` 参数名（help 文案已改为 device JSON）。
3. `export-practice-exchange.mjs` 缺 manifest 解码断言（Node 脚本未复用 Python loader）；practice 四表无 ZigZag int 字段，风险低。
4. 共享 loader `origin_tables.py` 无独立单测（仅间接经 7 个脚本跑通验证）。
5. `build-orange-fairy.py` 重复实现 manifest 校验，未复用 `lib/origin_tables.py`。
6. `hero-systems.ts:488` `require_level/2` 为 fallback 合成守军等级公式，非解码补偿，建议补注释。
7. `wp12-content.ts` 仍保留 `254: PROGRESS(...)` 奖励映射，无实际发放路径命中，属展示/配置残留。
8. 5 个固定输出路径脚本（quests-parity/spirits-parity/spirits-ascend-enemies/wp8-progression/wp9-hero-systems）与 2 个 Node mjs 未实跑幂等（只读纪律），仅通过 `py_compile`。
9. `happy-dom` 仅 `orange-quest-ui.test.tsx` 单文件 pragma 启用；后续若更多 .tsx 测试需 DOM 应在 vitest 配置统一声明。
10. `docs/AGENTS.md` §5.4 写的 skill 脚本路径 `C:\Users\Administrator\.dsh\skills\js-origin\scripts\origin_query.py` 本机存在，与 Doubao 用户目录副本均可运行。

---

## 六、修复与复审建议

1. **必须关闭（阻断）**：
   - P1-1：`quests.ts:397-399` 去掉 `/2`，补 type53 正反用例（ref: `quests.id=46, condition_param1=10`）。
   - P1-2：WP7 经济重生成 `wp7-shops-economy.json` 并核对 `wp7-shops.ts` 与测试，或回退脚本切源。
   - P1-3：赵云 id=5 按 `doHaveGeneral`（`PremiumUI.cs:5760-5792`）同源进阶口径判定并补行号注释与正反用例（或显式记录差异决策）。
2. **建议同批处理**：P2-12（死表 DDL）、P2-18（P7 seed 半切换）、P2-22（EOF 空行）、P2-23（迁移说明）、P2-5（链名真名）、P2-21（矿区迁移/重置说明）、P2-19（外传兜底数量）。
3. **复审门槛**：修复后需重新执行三包 `typecheck` 与各包 `vitest run --maxWorkers=10`（单包串行），并对上述 P1 做独立只读复审，结论由 `BLOCKED` 转为 `PASS` 后方可合入 `main`。未复核的 6C P0-1 主城驱怪须由前端大场景域单独出具关闭证据。