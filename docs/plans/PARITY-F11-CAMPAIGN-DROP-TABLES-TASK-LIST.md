# PARITY-F11 · 战役掉落表（`campaign_troop_drops` 5,314 行 / `campaign_drops` 2,060 行）接入与对齐任务单（P2）

- **来源**：`audit/bugs/2026-12-30-special-old-gameplay-activity-parity-gap-audit.md` §F-11（P2）
- **基线**：`js-next` `main` HEAD `4287106`（已含 `feat/backlog-v2-parity-closure`）
- **建议分支**：`feat/parity-f11-campaign-drops`（独立 worktree；涉及抽取脚本 + 共享掉落公式 + 主线战斗结算）
- **原版查证真源**：`js-origin`（`origin_query.py sem table campaign_troop_drops`、`sem table campaign_drops`、`code 'campaign_troop_drop'`、`code 'm_drops'`、`Read CampaignTroop.cs:175-213` / `Campaign.cs:122-155`）
- **预估改动面**：`scripts/extract/*`、`data/tables/seed/stages.json`（或新 drop seed）、`packages/shared` 掉落公式/schema、`apps/server` 战斗结算、客户端关卡掉落展示、测试
- **产品拍板（2026-12-31）**：选 **A** —— 主线继续使用 `stages.json` 自研数值，不接入 `campaign_troop_drops` / `campaign_drops`；保留 `build-anecdote-elite.py` 对 `campaign_drops` 的现有引用，清理 `wp11-pve.json` 等 seed 中未消费的旧表副本并更新 schema 测试；B1/B2 均不执行，`ratio`/`reserve`/`certain`/`research`/`data` 语义问题随之关闭。详见 [`PARITY-P2-PRODUCT-DECISIONS.md`](./PARITY-P2-PRODUCT-DECISIONS.md) D-F11。

---

## 一、原版真源（observed）

### 1.1 表结构与覆盖

- `campaign_troop_drops`：device **5,314 行** / apk 4,963 行；13 字段：
  `id / idcampaign / idtroop / idtreasure_type / param0 / param1 / ratio / reserve / certain / research / show / data / star_level`
  - 覆盖 **766 部战役**：type 0（94）、type 2（108）、type 4（319）、type 14（63）、type 12（37）、type 17（36）、type 255（35）等；
  - 样例：`{id:115, idcampaign:34, idtroop:10, idtreasure_type:4, param1:16000, ratio:1, reserve:true}`（打 troop 10 掉钱币 16000，`ratio:1`）；
  - `post_load` 后并入 `CampaignTroop.m_drops`（`_campaign_troop_drop`，运行时键 `campaign_troop_drop`、主键 `id`）。
- `campaign_drops`：device **2,060 行** / apk 1,941 行；6 字段：
  `id / idcampaign / idtreasure_type / param0 / param1 / star_level`；
  - `post_load` 后并入 `Campaign.m_drops`（`_campaign_drop`，主键 `id`）。
- `treasure_types` 对齐：`idtreasure_type` 含义同全局宝物类型（4=钱币、10=强化石、6=战魂、19 等；`param0`/`param1` 按 `_Treasure.make` 口径，涉及宝物先核对 `_Treasure.cs:61-90` 与 `treasure_types.param0_name/param1_name`）。

### 1.2 旧客户端对掉落表的使用（observed）

- `Assembly-CSharp-firstpass/Database/CampaignTroop.cs:187-212` `remakeBonuses()`：
  - 遍历 `m_drops`，**仅 `drop.show == true`** 的条目构造 `_Treasure.make(idtreasure_type, param0, param1)` 并 `treasure.star_level = drop.star_level`，加入 `bonuses` 供界面展示「击杀该部队/首通可获得」；
  - 另有固定展示项：非幻境且未击杀且 `practice > 0` 时插入战魂(6)；非幻境且非轶事时插入经验(8)。
- `Assembly-CSharp-firstpass/Database/Campaign.cs:122-155` 构造：遍历 `m_drops` 生成 `drops` 列表（同样 `_Treasure.make` + `star_level`），用于战役级掉落展示/章节界面；
- `CampaignUI.cs:757,825` 调用 `campaignTroop.remakeBonuses()` 刷新部队掉落展示；`CampaignChapterUI.cs:274-276` 解析 `campaign_drop` 文案索引提示；
- **未在客户端代码中读到字段使用**（`origin_query.py code '.ratio'` / `.reserve` / `.certain` 均 0 命中；`drop.show` 有命中）：`ratio`、`reserve`、`certain`、`research`、`data` 的掷骰/保底/首通/研究语义**只在服务端结算（不可见）**，属 `inferred`；客户端只负责 `show` 与 `star_level` 展示。

### 1.3 当前 js-next 现状（observed）

- 全仓 `campaign_troop_drops` 运行时 **0 引用**；`campaign_drops` 仅在 `scripts/extract/build-anecdote-elite.py:11,374,386` 被读取（用于轶事精英关）；主线 `data/tables/seed/stages.json`（450 关）使用**手写** `firstClearRewards` / `clearRewards`，并有 `data/tables/seed/campaign-parity.json` 作为对照；
- 现有 `stages.json` 的奖励与旧表数值不一定一致（例如旧表 `idcampaign=34` 部队掉落钱币 16000 等需逐关对照），且旧表的 5,314 条部队掉落完全未消费；
- 无任何「按部队击杀弹掉落/星级掉落」的运行时逻辑。

---

## 二、处置选项（需产品 / 制作人拍板，已拍板选 A）

### 方案 A（推荐主线保持自研数值，清理旧表引用）

- 若 `js-next` 主线 450 关的奖励由当前手写配置 `stages.json` 承载且已策划确认：
  1. 在 `audit/bugs/2026-12-30-special-old-gameplay-activity-parity-gap-audit.md` 与 F-08 核对表标注 `campaign_troop_drops` / `campaign_drops` 为「旧版掉落表，新版以 stages.json 自研数值替代，不接入」；
  2. 保留 `build-anecdote-elite.py` 对 `campaign_drops` 的现有引用（轶事精英关），其余不新增提取；
  3. 清理 `wp11-pve.json` / 其它 seed 中未消费的 `campaign_troop_drops` / `campaign_drops` 副本（如存在）并更新 schema 测试；
  4. 验收：`git grep campaign_troop_drops` 仅剩 build 脚本/文档；三包测试全绿。

### 方案 B（完整接入旧掉落体系：按表驱动主线掉落）

若产品要求与旧版掉落逐条对齐，按下面落地（建议拆两步，先展示后结算）：

#### B1. 数据抽取与展示（observed 部分，低风险）

- 抽取脚本：新增/扩展现有 `scripts/extract/build-wp11-pve.py`（或新 `build-campaign-drops.py`），从 `js-origin` device 表生成：
  - `data/tables/seed/campaign-drops.json`：`troopDrops`（5,314 行，按 `idcampaign`/`idtroop` 分组）+ `campaignDrops`（2,060 行，按 `idcampaign`/`star_level` 分组）；保留字段原值（已解码真值，禁 `*2`/`/2`）；
  - 体积预估：5,314 行 JSON 约 0.6–0.9MB，可接受；与现有 seed 同目录，不新增构建期网络依赖。
- 共享 schema `packages/shared/src/schemas/campaign-drops.schema.ts`：校验字段类型（`idcampaign` number、`idtroop` number、`idtreasure_type` number、`param0/param1/ratio/star_level` number、`reserve/certain/research/show` boolean、`data` string 默认 `""`）。
- 展示接入（与旧客户端一致）：
  - 关前/战斗准备界面：对每个 troop 返回 `show=true` 的掉落 `_Treasure` 投影（含 `star_level`）+ 固定展示项（非幻境且未击杀且 `practice>0` → 战魂 6；非幻境且非轶事 → 经验 8，对应 `CampaignTroop.cs:200-211`）；
  - 战役详情：`campaign_drops` 按 `star_level` 分档展示。

#### B2. 结算接入（需先确认字段语义，禁止猜测）

- **开工前置（必须）**：对 `ratio`、`reserve`、`certain`、`research`、`data` 做证据核对：
  1. `origin_query.py proto` 搜索掉落相关协议/回包字段（如 `db_character_campaign_troop` 是否有 drop 记录字段）；
  2. 运行时抓包（战斗结算回包是否直接下发掉落宝物列表，若服务端下发则客户端不参与掷骰，`js-next` 只需保证**产出期望与 JSON 对等**即可，可自定可复现的随机算法并在文档声明）；
  3. 通过样本分布反推（如 `ratio:1` 在样例中普遍出现，猜测 1=必掉或万分比；`reserve` 可能是保底/保留；`certain` 可能为必掉；`research` 可能为首次研究/图鉴；`data` 可能是额外参数——均标 `inferred`，需产品/策划确认后写死进实现注释）。
- 服务端（`apps/server/src/services/wp11-pve.ts` / 战斗结算）：
  - 在 `simulateBattle` / `settleCampaignStage` 结算路径增加「部队击杀掉落」：击杀 troop 时按其 `m_drops` 记录掷骰（算法参数化、RNG 可注入）发奖；
  - 在 `star_level` 结算时按 `campaign_drops` 分档发奖；
  - 与现有 `stages.json` `firstClearRewards`/`clearRewards` 的合并策略需产品确认：**替换**（完全按旧表）或 **叠加**（旧表掉落为战斗过程额外掉落 + 首通/通关保留手写奖励），避免双重发奖导致经济膨胀；
  - 奖励发放统一走现有 `grantTreasure`/钱包流水，写审计日志。
- 前端：战斗结算弹窗按 `show` 或实际掉落展示；星级宝箱展示按 `campaign_drops`。

#### B3. 测试

- 抽取校验：`campaign_troop_drops` device 5,314 行、`campaign_drops` 2,060 行；按战役分组数与报告一致（766 部战役；新表按 `idcampaign` 去重断言）；
- 字面断言样例行：`campaign_troop_drops` id115（`idcampaign:34, idtroop:10, idtreasure_type:4, param1:16000, ratio:1, reserve:true`）；`campaign_drops` 抽样样本（`origin_query.py table campaign_drops --id 1` 取字面值）；
- 展示测试：`show=true` 才出现在部队掉落预览；`show=false` 不展示；战魂/经验固定展示规则按 `!fairy && ...` 断言；
- 结算测试（语义确认后）：必掉/概率/保底分支单测 + 注入 RNG 的期望值测试；与 `stages.json` 去重合并策略测试；幂等（同一部队重复结算不重复发奖）。

---

## 三、验收与门禁

- 方案 A：文档/清理 + 三包测试全绿；不改经济数值。
- 方案 B：抽取脚本 `python -m py_compile` + 二次生成字节级幂等；共享公式字面单测；服务端 e2e（SQLite + PG 双栈）；门禁三包串行 `typecheck` + `vitest run`（`--maxWorkers=16`）。
- 未证实字段（`ratio/reserve/certain/research/data`）未获确认前，不得上线 B2 结算逻辑，只能先合 B1 展示层。

---

## 四、待拍板 / 未证实边界（2026-12-31 已拍板选 A，以下待确认项随 A 关闭）

| 项 | 现状 | 需确认方 |
| --- | --- | --- |
| 主线奖励口径 | `stages.json` 手写 450 关 `firstClearRewards/clearRewards`；旧表 5,314+2,060 行 | 产品/策划：替换 / 叠加 / 不接入 |
| `ratio` 语义 | 样例常见 `1`；客户端 0 读取 | 策划/抓包（是否万分比/次数/概率） |
| `reserve` / `certain` / `research` / `data` | 客户端 0 读取 | 策划/抓包 |
| `campaign_troop_drops` 与轶事/幻境/骰子轮 | 现有 `build-anecdote-elite.py` 仅用 `campaign_drops` | 核对轶事精英关是否需要 `campaign_troop_drops` |
| 旧表 apk vs device 差异 | 行数不同（4,963 vs 5,314） | 以 device 热更为准（与全仓口径一致） |
