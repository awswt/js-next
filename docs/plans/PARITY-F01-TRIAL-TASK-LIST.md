# PARITY-F01 · 主界面「练功 / 试炼」（TrialUI · 战役类型 3「试炼」）落地任务单

- **来源**：`audit/bugs/2026-12-30-special-old-gameplay-activity-parity-gap-audit.md` §F-01（P0）
- **基线**：`js-next` `main` HEAD `4287106`（已含 `feat/backlog-v2-parity-closure`）
- **建议分支与拆单**：体量较大，建议拆 2 个串行 PR：`feat/parity-f01a-trial-data`（提取脚本 + `trial.json` + Schema + 共享公式与单测）→ `feat/parity-f01b-trial-runtime`（双栈迁移 + 服务端服务/路由 + 前端面板 + `activityId 14` 埋点迁移）；不修改 `hero-systems.ts` 的 training 既有链路
- **原版查证真源**：`js-origin`（只读，经 `origin_query.py`：`table` / `sem ui TrialUI` / `proto 0x330..0x337`）
- **预估改动面**：新增 seed + schema + 服务端服务/路由 + 双栈迁移 + 前端面板/入口 + 测试；不改动现有 `p7-pve-towers` `trials`（精英试炼）与 `wp11-pve` `trials`（试炼塔）模式

---

## 一、目标与范围

把原版主界面「主界面练功」（`ui_buttons#44 training`）→ `TrialUI` / `TrialLevelUI` 的日常试炼玩法完整移植到 `js-next`：7 部「试炼」战役（type 3）下的名将分类关卡、每日体力次数、可连续攻击/兵力保留的试炼战斗、5 档经验宝箱、BOSS 试炼、金币快速通关，以及开服 14 天试炼嘉奖。

**不在本单范围**：
- 现有 `hero-systems.ts` 的「练功房」（`getTrainingState` / `handleTrainingAction`，训练 `training_templates` 表）保持不动；本单新增独立玩法，不复用该入口，不做覆盖删除。
- `p7-pve-towers.trials`（精英试炼）与 `wp11-pve.trials`（试炼塔 46 关）保持现有行为，只调整 `activityId 14` 的事件归属（见 §4.5）。

---

## 二、原版真源与规则（observed）

### 2.1 入口与状态

- 入口：`ui_buttons` id=44 `name=training`、`desc=主界面练功`、`main=true`；`MainUI.cs:888` 构造按钮，`MainUI.cs:2120-2127` `_training()` 打开 `TrialUI`；`MainUI.cs:2100-2105` 红点计数 `trialinfo.cur_level <= 5 ? stamina : 0`。
- 运行态状态 `TrialInfo`（`source/Assembly-CSharp-firstpass/TrialInfo.cs`）：
  - `idcampaign[5]`、`idcategory[5]`、`icon[5]`、`name[5]`、`exp[5]`（5 个当前试炼槽）
  - `cur_level`（当前试炼层，红点在 `<=5` 时显示）、`trial_rank`（名将等级参数，用于敌方等级 `trial_rank + cur_level * 2 - 2`，见 `TrialCampaign.cs:58`）、`chest_got`、`refresh_time`、`bossid`、`bosskilled`、`bosslosetimes`、`bosscd`、`stamina`
- 关键文案（`texts`）：
  - `454`「每次攻击敌人消耗1点体力。\n消灭关卡内所有敌人可获得经验宝箱。\n攻击敌人如果战败，敌人不回复兵力。」
  - `428`「此部队战斗后兵力保留不会回复，可连续攻击将其击败。」
  - `20563`「可获得{0}经验，有几率获得」、`20564`「银采石镐、」、`20565`「金币、」、`20566`「钱币、」、`20567`「铭石、」、`20568`「。」、`20569`「明天可进行更高难度的试炼，获得更多奖励」、`20570`「今日试炼已全部完成。#c=ffcc00你可以在家园的府邸进行修炼，挂机获取经验。」、`20571`「今天的所有试炼都已完成」、`432`「消耗40金币和{0}点体力自动通关领取宝箱」。

### 2.2 配置表

| 表 | 行数 | 关键字段（device 已解码真值） | 用途 |
| --- | ---: | --- | --- |
| `campaigns`（type=3） | 7 | `id / name / troop_count`：`123 26~35(3)`、`124 36~45(3)`、`125 晋级挑战(56)`、`126 46~59(3)`、`127 60~65(3)`、`218 66~75(3)`、`273 76~85(3)` | 试炼 7 部战役（`idcampaign_type=3`） |
| `campaign_copy_categorys` | 118（type 3 占 60） | `id(uint) / idcampaign(uint) / idcategory(uint) / name(string)`；例：`123` 下 `1538 夏侯惇(idcategory=0)`、`1539 张郃(1)`、`1540 夏侯渊(2)`、`1541 小乔(3)`、`1542 程昱(4)`、`1543 关羽(5)`、`1544 张飞(6)`、`1545 赵云(7)`…（同战役共 13 个分类） | 试炼名将分类；`post_load` 后并入 `campaign.m_copy.m_categorys` |
| `campaign_copy_troops` | 1,396（type 3 占 600） | `id / idcampaign / idcategory / idtroop / name / difficulty / ratio`；例 `123` 共 130 行：`14794 护卫(idcategory=0,idtroop=0,difficulty=0,ratio=1)`、`14795 护卫(0,1)`、`14796 护卫(0,2)`… | 每个「战役×名将分类」下的 3 个 troop（`TrialCampaign` 取 `idtroop1..3`）；`difficulty==5` 为主将（`TrialInfo.setParam` 图标取值） |
| `campaign_copy_troop_armys` | 10,198 | `id / idcampaign / location / captain / idarmy / army_name / idname`；例 `123`：`97700 location=1 captain=true idarmy=2563 长枪兵 idname=34`、`97701 location=4 idarmy=2565`… | 每个 troop 的敌方士兵配置（`idarmy` 需映射到 `js-next` hero/兵种） |
| `trial_battle_bonuss` | 5 | `level(主键 1..5)`、`exp="4*l*5*l"`、`stone_amount="0"`、`stone_amount_max="0"`、`enchant=45`、`enchant_amount="3"`、`enchant_amount_max="7"`、`money=50`、`money_amount="100*l+3600"`、`money_amount_max="200*l+7200"`、`fruit=5`、`fruit_amount="5"`、`fruit_amount_max="15"`（5 行数值/公式完全一致） | 5 档试炼宝箱奖励公式；`enchant(45) + money(50) + fruit(5) = 100` 为概率权重（非 `treasure_types` ID），真实 `treasure_type` 已在 `TrialUI.cs:535-561` 证实：`exp→8`、`stone→30`、`enchantpick→37`、`money→4`、`gold(对应 fruit)→7` |
| `server_open_trial_awards` | 14 | 主键 `day`（缺省 0）：`day=0 exp=50000`、`day=1 100000`、`day=2 150000` … `day=13 700000`（每档 +50000）；触发：`TrialUI.cs:494,592` 在 `chest_got == 5` 时调用 `MainUI.CalcServerOpenRefreshDays()`（`MainUI.cs:5525-5530`：`int((get_Last_RefreshTime(Now) - server_open_time) / 86400 + 1)`，日切点 05:00 = `ThisDay + 18000`）取 `day`，若该行存在则记录 `trialawards[day]={finished:1,day}` | 开服试炼嘉奖（经验） |

### 2.3 协议链

| 协议 | 端口 | 字段 | 用途 |
| --- | ---: | --- | --- |
| `CSTrialLoadAll_0x330` → `SCTrialLoadAll_0x330` | 0x330=816 | SC: `trialinfo:TrialInfo` | 拉取试炼状态 |
| `CSTrialLoadCampaign_0x331` → `SCTrialLoadCampaign_0x331` | 0x331=817 | SC: `idcampaign / idtroop1 / idtroop2 / idtroop3 / finish / armys:List<db_character_trial_army> / idcategory` | 拉取当前试炼关卡（3 个 troop + 驻留兵力 + 完成度） |
| `CSTrialBattle_0x334` → `SCTrialBattle_0x334` | 0x334=820 | CS: `idtroop`；SC: `result / idtroop / iswin / report:byte[] / exp / killall / cooldown / soldiers:List<DemonArmySoldier> / stamina` | 攻击单个 troop（消耗 1 体力），战败保留敌方兵力 |
| `CSTrialChest_0x335` → `SCTrialChest_0x335` | 0x335=821 | SC: `exp / stone / enchantpick / money / gold / operate` | 领取经验宝箱（使用 `trial_battle_bonuss` 对应层） |
| `CSTrialBossBattle_0x336` → `SCTrialBossBattle_0x336` | 0x336=822 | CS: 空；SC: `result / idtroop / iswin / report / cooldown` | BOSS 试炼 |
| `CSTrialRapid_0x337` → `SCTrialRapid_0x337` | 0x337=823 | SC: `exp / stone / enchantpick / money / gold / operate / stamina` | 快速通关（`TrialUI.cs:562-576`：VIP<5 扣 40 金币；同时扣玩家大体力 `character_.stamina -= sc.stamina`；`chest_got++`、`cur_level++` 并重置试炼体力 `trialinfo.stamina = 4u`） |

### 2.4 未证实边界（服务端权威、静态源码未给出）

- 公式变量 `l` 的实际取值（推测为当前试炼层/关卡等级，`derived`，需产品/抓包确认）。
- `enchant(45) / money(50) / fruit(5)` 已确认和为 100（概率权重，对应 `treasure_type` 37/4/7，见 `TrialUI.cs:535-561`），但单次开箱是「三选一按权重抽一项」还是「独立概率判定」以及 `*_amount..*_amount_max` 区间随机规则属服务端逻辑（`inferred`，需确认）。
- 每日刷新时间（原版日切基准 `05:00`，见 `MainUI.cs:5539`）、`cur_level` 初始值（按 `TrialUI.cs:220 if (i > cur_level - 1)` 的 UI 判定反推为 `1`，属 `derived`，服务端下发初始值未证实）与次日重置/升层条件、`trial_rank` 的计算来源（推测按开服天数/玩家等级，`inferred`）。
- `MainUI.CalcServerOpenRefreshDays()`（`MainUI.cs:5525-5530`）返回值从 `1` 起算，需确认 `server_open_trial_awards` 中 `day=0`（50000 经验）是否为开服首日（0-based）或兜底行。

---

## 三、当前 js-next 现状（observed）

- `packages/shared/src/schemas/wp11-pve.schema.ts:290-295` 仅声明 `config.baguaActivities / trialBattleBonuss / serverOpenTrialAwards`，运行时 0 读取；`data/tables/seed/wp11-pve.json` 的 `config.trialBattleBonuss` / `config.serverOpenTrialAwards` 是唯一落点（由 `scripts/extract/build-wp11-pve.py:944-958` 生成）。
- `campaign_copy_categorys` / `campaign_copy_troops` / `campaign_copy_troop_armys` 在全仓运行时 0 引用（仅 `build-wp11-pve.py:53-60` 的 `tables` 清单带入 seed）。
- `p7-pve-towers` 的 `trials` 来自 `tools/extractor/extract_p7_pve_towers.py:585-592`（只筛 type 2 / 4 精英/英雄外传，24 关），与 type 3 无关。
- `wp11-pve` 的 `trials` 来自 `scripts/extract/build-wp11-pve.py:525` `build_trials()` 读 `trial_maze_infos`（寻游迷宫 46 关），与体 `trial_battle_bonuss` 无关。
- `routes/p7-pve-towers.ts:322` 与 `routes/wp11-pve.ts:55` 将 `activityId: 14`（名将试炼）记到上述两个替代模式上。
- 现有「练功房」：`apps/server/src/services/hero-systems.ts:1007-1178`（`getTrainingState` / `handleTrainingAction`）消费 `training_templates` / `training_slot_buys` / `training_events` 等；这些表在旧客户端 0 引用（`origin_query.py table training_templates` 取表 0 次），与 `TrialUI` 不是同一系统。

---

## 四、落地方案

### 4.1 数据与 Schema

1. 新增提取脚本 `scripts/extract/build-trial.py`（复用 `scripts/extract/lib/origin_tables.py` 读已解码 `js-origin/extracted/tables/device`；禁止再手写 ZigZag 二次解码），产出 `data/tables/seed/trial.json`（目标 < 1 MB；只保留 type 3 相关子集）：
   - `meta`: `{ source, sourceSha256, tableCounts }`
   - `campaigns`: 7 行（原样保留 `id/name/troopCount`）
   - `categories`: `{ campaignId, categoryId, name }[]`（60 行）
   - `stages`（或 `categoryTroops`）：按 `campaignId + categoryId` 分组，每组 3 个 troop：`{ id, idtroop, name, difficulty, ratio, armys: [{ location, captain, idarmy, armyName, idname }] }`；
     - 敌方阵容派生可复用 `extract_p7_pve_towers.py` 的 `resolve_hero_id` 思路（`idarmy → armys/army_templates → 对应武将模板 → heroes.json heroId`）；提取阶段做全量引用校验，缺失即失败（沿用 `anecdote-elite` 的「未登记即拒绝生成」策略）。
   - `bonusLevels`: 5 行原样（保留公式字符串）+ 提取时先解析并校验表达式合法性；
   - `serverOpenAwards`: 14 行（day→exp，day 0 缺省补齐）。
2. 新增 Zod Schema `packages/shared/src/schemas/trial.schema.ts`：严格校验行数（7 / 60 / 5 / 14）、外键（`idcampaign` ∈ campaigns、`idcategory` 唯一、troop 数=3）、`idarmy` 能映射到 `heroesById`；导出类型 `TrialSeed`。
3. 新增共享公式 `packages/shared/src/formulas/trial.ts`：
   - `evalTrialFormula(expr: string, levelVar: number): number`：仅支持数字、`+ - * / ( )` 与变量 `l`（禁止 `eval`/`new Function`）；对 `4*l*5*l`、`100*l+3600`、`200*l+7200` 写死单元测试；
   - `resolveTrialBonus(levelRow, rng)`: 按 `amount`/`amount_max` 生成 `{ exp, money, stone, enchantpick, gold }`（区间语义待确认前，先实现为 `min..max` 闭区间均匀随机并标 `// TODO confirm`）；
   - `resolveServerOpenTrialExp(rows, serverOpenDay)`：返回匹配 `day` 的 `exp` 或 `null`。

### 4.2 数据库（双栈）

新增迁移（SQLite `apps/server/drizzle/00XX_*.sql`、PG `apps/server/drizzle-pg/00XX_*.sql`，按开工时最新号顺延）与 Drizzle schema `apps/server/src/db/trial.schema.ts`：

- `p9_trial_profiles`（每人一行）：
  - `player_id` PK、`cur_level` int default 1（1..5，初始 1 为按 `TrialUI.cs:220` UI 反推的 `derived` 假设，待确认）、`trial_rank` int default 0、`chest_got` int default 0、`stamina` int default 4（与 `TrialUI.cs:575` 保持一致；若首进给 5 需产品确认）、`boss_id` int、`boss_killed` int default 0、`boss_cd` int default 0、`boss_lose_times` int default 0、`refresh_date_key` text、`server_open_award_days_json` text、`updated_at`。
- `p9_trial_enemy_state`（持久化每个 troop 的战损兵力，以便战败不回复、连续攻击）：
  - `player_id + campaign_id + category_id + idtroop` 唯一、`soldiers_json`、`finished` bool、`updated_at`。
- 也可以按「每日」维度拆 `p9_trial_daily`（`player_id + date_key`：`stamina`、`cur_level`、`chest_got`、`boss_killed`、`bosscd`）——**推荐**：`p9_trial_profiles` 存长期状态（`trial_rank`、已领开服嘉奖日集合、`herotreasures` 无），`p9_trial_daily` 存每日状态；具体字段以开工时对 `TrialUI` 刷新逻辑的核对为准。

### 4.3 服务端

新增 `apps/server/src/services/trial.ts` + `apps/server/src/routes/trial.ts`（在 `routes/index.ts` 注册 `trialRoutes`；路由 `preHandler: authGuard`）：

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| GET | `/trial/state` | 返回 `curLevel`、`trialRank`、`stamina`、`chestGot`、`bossId/bossKilled/bossCd`、当前 5 个 `idcampaign/idcategory/name/icon`、`bonusPreview`（按 `trial_battle_bonuss` 当前层）、`serverOpenAwardClaimable` |
| GET | `/trial/campaigns/:campaignId/categories/:categoryId` | 返回 3 个 troop 与 armys 当前兵力（对应 `SCTrialLoadCampaign` 的语义） |
| POST | `/trial/battle` | body `{ campaignId, categoryId, idtroop }`；校验体力 ≥1 → 扣 1 体力 → `loadPlayerBattleContext` + `simulateBattle`（敌方为持久化兵力）→ 写战报/兵力/`exp` → 若 `killall` 置 `finish`；`activityId: 14` 事件在此记录 |
| POST | `/trial/chest` | 领取当前层经验宝箱：按 `trial_battle_bonuss` 当前 `chest_got+1` 行结算→发经验与随机道具→`chest_got++`；`chest_got == 5` 时记录开服试炼嘉奖资格（按 `CalcServerOpenRefreshDays` 等价算法） |
| POST | `/trial/boss-battle` | BOSS 试炼：冷却 `bosscd` / 胜负记录；失败累计 `bosslosetimes`；规则按 `TrialUI.cs` 的 `sc_trial_battle_boss` 分支补齐 |
| POST | `/trial/rapid` | 快速通关：VIP<5 扣 40 金币（`routes` 写消费账本），发当前关卡奖励并推进 `chest_got`；对应 `CSTrialRapid_0x337` |

所有写操作单事务（`ctx.db.withTransaction`），带幂等键（请求 ID / 每日唯一约束）；奖励发放统一走 `rewards.ts` 资源映射（货币类型 `COPPER/PLAYER_EXP/ITEM` 等按 `treasure_types` 映射）。

### 4.4 前端

- 新增 `apps/client/src/ui/panels/TrialPanel.tsx`（含 5 个战役页签 + 60 名将分类选择、3 个 troop 兵力条、体力/宝箱/BOSS/快速通关按钮、开服嘉奖提示）。
- 在 `gameplay-menu-data.ts` / `ModalHost.tsx` 挂新入口「练功 · 试炼」（不要覆盖或删除 `Wp9HubPanel` 的「练功房」标签；主界面图标语义对应原版 `ui_button 44`，入口按 `growth` 或独立 modal 类型挂载）。
- 前端 API 客户端 `apps/client/src/net/trial-api.ts`；Zod 类型从 shared 引用。

### 4.5 清理与埋点纠偏

- `routes/p7-pve-towers.ts:322`、`routes/wp11-pve.ts:55` 的 `activityId: 14`（名将试炼）改为由新 `/trial/battle` / 试炼通关触发，避免「精英试炼/试炼塔」冒充名将试炼；同步检查并更新 `apps/server/src/__tests__/quests-mail.test.ts:237,245,257` 中对 `activityId: 14` 的既有断言。
- `wp11-pve.json` 的 `config.trialBattleBonuss`、`config.serverOpenTrialAwards` 如新 seed 已接管，则从 `wp11-pve` 提取脚本与 schema 中移除（`campaign_copy_*` 保留给 Q-04 幻境/试炼复用）。

---

## 五、接口契约（建议字段）

- `TrialStateResponse`：`{ curLevel, trialRank, stamina, staminaMax, chestGot, boss: { id, killed, cd, loseTimes } | null, slots: TrialSlotView[5], bonus: TrialBonusPreview, serverOpen: { day, exp, claimable } | null }`
- `TrialCampaignResponse`：`{ campaignId, categoryId, name, troops: [{ idtroop, name, difficulty, ratio, armys: [{ location, captain, armyName, heroId, currentSoldiers }] }], finish }`
- 其余请求/响应 schema 均放 `packages/shared/src/schemas/trial.schema.ts` 并在 `apps/client` 复用。

---

## 六、验收标准（原表字面值反锚定）

1. `data/tables/seed/trial.json`：`campaigns.length === 7`、`categories.length === 60`、`bonusLevels.length === 5`、`serverOpenAwards.length === 14`；写死断言 `campaigns[2] = { id: 125, name: '晋级挑战', troopCount: 56 }`、`bonusLevels[0].exp === '4*l*5*l'`、`serverOpenAwards[0] = { day: 0, exp: 50000 }`、`serverOpenAwards[13] = { day: 13, exp: 700000 }`（附 `// ref: js-origin device/trial_battle_bonuss.json` 注释）。
2. `evalTrialFormula('4*l*5*l', 10) === 2000`、`evalTrialFormula('100*l+3600', 10) === 4600`、`evalTrialFormula('200*l+7200', 10) === 9200`。
3. 进入 `/trial/state` 初始 `curLevel = 1`（第 1 关解锁；初始值属 `derived` 假设，产品/抓包确认后固化）、试炼体力按拍板初始值（默认 `4`）；`POST /trial/battle` 每次扣 1 试炼体力并返回战报；体力 0 返回 `CONFLICT`；战败后再次请求同一 troop 时敌方 `currentSoldiers` 保持上次剩余（不回复）；全部击杀后 `finish = true`。
4. `/trial/chest` 连续 5 次领取后 `chestGot === 5`，第 6 次拒绝；经验/道具产出与 `trial_battle_bonuss` 5 行公式及 `treasure_type`（`8/30/37/4/7`）一致（测试写死原表字面值，不调用被测 helper 反推期望）。
5. `/trial/rapid`：VIP<5 扣 40 金币并写 `p97_consume_ledger`（`spendKind` 必须为元宝类且不与返利统计混淆），VIP≥5 不扣金币；同时扣玩家大体力 `stamina` 并将试炼体力重置为 `4`、`curLevel++`、`chestGot++`（对齐 `TrialUI.cs:562-576`）。
6. `activityId 14` 事件仅由 `/trial/*` 产生；移除 `p7-pve-towers` / `wp11-pve` 的 `activityId 14` 埋点后，原活动计数不再增长。
7. 三包串行门禁：`packages/shared`、`apps/server`、`apps/client` `typecheck` + `vitest run`（`--maxWorkers=16` 串行）通过；新增/修改测试符合 `docs/AGENTS.md` §5.7 反锚定规则。

---

## 七、测试清单

- `packages/shared/src/schemas/trial.test.ts`：schema 行数、外键、非法 `idarmy` 拒绝、公式非法字符拒绝（`eval` 注入防护）。
- `packages/shared/src/formulas/trial.test.ts`：5 行 formula 全部字面断言、`min/max` 区间边界（rng=0 / rng=1）。
- `apps/server/src/__tests__/trial.e2e.test.ts`：state / battle（胜/败/无体力/无次数）/ chest 5 档 / boss / rapid（VIP 分支）/ 并发双击扣体力不重复 / 开服嘉奖按 day 发放一次；SQLite 与 PG 双栈。
- `apps/client/src/__tests__/trial-panel.test.tsx`：入口、5 页签、兵力条、按钮禁用态。

---

## 八、待产品 / 抓包拍板项

1. 公式变量 `l` 取值口径（当前按「试炼层数/关卡等级」实现前先确认）。
2. 试炼体力初始值（`4` vs `5`）与 `cur_level` 初始值（当前按 UI 反推 `1`）及次日重置/升层条件（原版日切点 `05:00`）。
3. `trial_battle_bonuss` 权重 `enchant(45)/money(50)/fruit(5)` 是单次三选一抽取还是独立概率判定，以及 `*_amount..*_amount_max` 区间随机规则。
4. `trial_rank` 计算口径与 `server_open_trial_awards` 中 `day=0` 行的触发边界（`CalcServerOpenRefreshDays` 已证实从 1 起算）。

---

## 九、实施步骤与门禁

1. 先补 `build-trial.py` + `trial.schema.ts` + 单测（schema 先行），再落 DB 迁移与 `trial.ts` 服务、路由。
2. 再落前端面板与入口，最后迁移 `activityId 14` 埋点并清理 wp11 冗余 config。
3. 用 `E:\google\workspace\js\.venv\Scripts\python.exe -m py_compile scripts/extract/build-trial.py` 校语法，二次生成确认种子字节级幂等。
4. 提交前按 `docs/AGENTS.md` §5.6 单包串行跑三门禁，并附 `origin_query.py` 查证记录（`table campaigns --where idcampaign_type=3` 等）。
