# PARITY-F02 · 活跃活动任务（`activity_quest_templates` 21 条 + `CSActivityQuestAwardGet_0x722`）落地任务单

- **来源**：`audit/bugs/2026-12-30-special-old-gameplay-activity-parity-gap-audit.md` §F-02（P0）
- **基线**：`js-next` `main` HEAD `4287106`（已含 `feat/backlog-v2-parity-closure`）
- **建议分支**：`feat/parity-f02-activity-quests`（独立 worktree；只动 `quests` 域 + `WelfarePanel`，避开 `hero-systems.ts` 与 `wp13` 在研分支）
- **原版查证真源**：`js-origin`（`origin_query.py table activity_quest_templates --rows`、`table activitys --id 14`、`table texts`、`sem ui ActivityUI` / `PremiumUI` 片段）
- **预估改动面**：共享公式 / schema、双栈迁移（新增 1 张领取表 + 可选进度表）、`services/quests.ts`、`routes/quests.ts`、`WelfarePanel.tsx`、若干事件埋点补齐、测试

---

## 一、目标与范围

将原版 `PremiumUI` 中「活跃任务（基于注册时间的 2 天 / 4 天 / 7 天三批次限时新手活动：每批 6 条 + 全清奖励 1 条 = 21 条）」的进度统计与领奖链路完整落地到 `js-next`：把 `activity_quest_templates` 从只读模板变成可统计进度、可领取奖励的权威接口。

**不在本单范围**：
- 现有 `activitys`（24 条）每日活跃度、活跃奖励轨道（`/activity/rewards/:id/claim`）与活跃度宝箱（`/activity/chests/:rankId/claim`）保持不变。
- 新手任务（`newbie_quests` / `/newbie-quests`）不在本单范围。

---

## 二、原版真源与规则（observed）

### 2.1 表 `activity_quest_templates`（21 行，device/apk 一致）

字段语义：`id(uint主键)`、`questday_index(int, 1~3)`、`need_clear_times(int, 需要完成次数)`、`award_type(int, treasure_types 逻辑 id)`、`award_param(int, 数量)`、`tips(string, 任务提示)`、`desc(uint → texts 行 id)`。

| id | day | need | award_type → 奖励名（treasure_types） | award_param | tips | desc(texts) |
| ---: | ---: | ---: | --- | ---: | --- | ---: |
| 1 | 1 | 5 | 66 → friend_point 友情点 | 20 | 添加好友 | 30165 |
| 2 | 1 | 3 | 5 → mana 灵气 | 240 | 击杀主城妖魔 | 30166 |
| 3 | 1 | 1 | 6 → practice 战魂 | 200 | 升级星灵-青龙5层 | 30167 |
| 4 | 1 | 1 | 18 → reputation 声望 | 160 | 同盟高级捐献 | 30168 |
| 5 | 1 | 1 | 18 → reputation 声望 | 100 | 送鲜花99朵 | 30169 |
| 6 | 1 | 1 | 8 → experience 经验值 | 40000 | 参加比武大会 | 30170 |
| 7 | 2 | 1 | 18 → reputation 声望 | 100 | 送花99朵 | 30171 |
| 8 | 2 | 1 | 18 → reputation 声望 | 160 | 同盟高级捐献 | 30172 |
| 9 | 2 | 1 | 5 → mana 灵气 | 480 | 击杀复仇魔王 | 30173 |
| 10 | 2 | 1 | 38 → generalsoul_blue 蓝魂 | 200 | 通关四象封魔-普通白虎 | 30174 |
| 11 | 2 | 2 | 4 → money 钱币 | 100000 | 强化两件装备至40级 | 30175 |
| 12 | 2 | 1 | 8 → experience 经验值 | 80000 | 神将录-明月联军 | 30176 |
| 13 | 3 | 1 | 18 → reputation 声望 | 100 | 送花99朵 | 30177 |
| 14 | 3 | 1 | 18 → reputation 声望 | 160 | 同盟高级捐献 | 30178 |
| 15 | 3 | 1 | 45 → gem_shard 宝石碎片 | 200 | 地宫打通第一关 | 30179 |
| 16 | 3 | 1 | 8 → experience 经验值 | 120000 | 木人等级突破第二层 | 30180 |
| 17 | 3 | 1 | 4 → money 钱币 | 100000 | 挑战-明月3星英雄难度通关 | 30181 |
| 18 | 3 | 1 | 37 → enchant_pick 银采石镐 | 20 | 寻游25级通关 | 30182 |
| 19 | 1 | 1 | 61 → diamond 金钻 | 100 | 第一批任务全部完成 | 0 |
| 20 | 2 | 1 | 61 → diamond 金钻 | 100 | 第二批任务全部完成 | 0 |
| 21 | 3 | 1 | 61 → diamond 金钻 | 100 | 第三批任务全部完成 | 0 |

- `texts#30165`「聊天频道或好友界面点击“添加关注”，可加为好友。」、`texts#30166`「在主城击杀小妖、老妖等任意主城三头怪。」等为每条的详细说明。
- 奖励类型解析样例：`treasure_types#4 money 钱币`、`#5 mana 灵气`、`#6 practice 战魂`、`#8 experience 经验值`、`#18 reputation 声望`、`#37 enchant_pick 银采石镐`、`#38 generalsoul_blue 蓝魂`、`#45 gem_shard 宝石碎片`、`#61 diamond 金钻`、`#66 friend_point 友情点`。
- id 19/20/21 的 `need_clear_times=1` 语义为「该批 6 条普通任务全部**达成**后可领」（`ActivityQuestManager.cs:65-82` `checkSettleQuest` 校验同批 6 条均满足 `checkQuestFinish`，不要求先领完 6 条奖励）。

### 2.2 客户端链路

- `ActivityQuestManager.cs:93-115`（`Assembly-CSharp-firstpass/Database/ActivityQuestManager.cs`）：`getActivityQuestTimeLeft(questday_index)` 以 `num = Global.get_Last_RefreshTime(Global.character_.register_time)` 为基准计算三批截止时间，**并非 3 天循环，而是账号注册后一次性 7 天三批限时目标**：
  - `questday_index = 1`：`num + 172800`（注册起 2 天 / 48h）；
  - `questday_index = 2`：`num + 345600`（注册起 4 天 / 96h）；
  - `questday_index = 3`：`num + 604800`（注册起 7 天 / 168h）。
- `PremiumUI.cs:3168-3250`：遍历 `Global.getTemplates("activity_quest_template")`，按 `questday_index` 分 3 批展示；进度调用 `Global.character_.activity_quest_mgr.getQuestClearTimes(id)`，上限 `need_clear_times`；`checkQuestFinish(id)` / `checkQuestAwardGot(id)` 决定按钮态；`id == 19/20/21` 作为每批全清奖励单独处理（`PremiumUI.cs:3101-3121` 的三个 `checkAcitivityQuestAward(1u/2u/3u)`）。
- 发送/回包：`CSActivityQuestAwardGet_0x722{ questid }`（端口 1826，`PremiumUI.cs:3518-3520`）→ `SCActivityQuestAwardGet_0x722{ operate, activityquests: List<db_character_activity_quest>, bonus: List<Treasure> }`（回包成功会全量覆盖 `Global.character_.activity_quest_mgr.m_activityquests`，再弹 `BonusGetUI` 奖励窗）。
- 登录包 `SCPlayerInfo.activityquests`（`LoginUI.cs:1667-1672`）同步 `ActivityQuest` 列表（`db_character_activity_quest`）。

### 2.3 未证实边界

- 窗口过期后「已达成但未领」的奖励是否允许补领（服务端校验口径未在客户端体现，`inferred`，建议过期后不可再触发进度、是否允许补领由产品拍板）。
- 老账号迁移兼容：线上已注册超过 7 天的存量测试/老账号是否以「功能上线时间」或「账号 `createdAt`」作为起算点，需产品拍板。
- 每条任务的计数来源（是否与 `activitys` 每日事件同源、是否使用专门 `conditionType` 计数）：客户端只调 `ActivityQuestManager.getQuestClearTimes`，服务端计数口径未在静态源码中给出（`inferred`，需用 `activity_quest_templates` 的 tips 与现有 `recordQuestEvent` 埋点逐条对齐）。

---

## 三、当前 js-next 现状（observed）

- `apps/server/src/services/quests.ts:773-797`：`buildActivityResponse` 仅将 21 条映射为 `questTemplates: ActivityQuestTemplateView[]`（`id/dayIndex/needClearTimes/tips/rewardType/awardParam`）。
- `apps/client/src/ui/panels/WelfarePanel.tsx:738-752`：仅渲染只读「活跃任务模板 · 21 项」标签（`{template.tips} · {template.needClearTimes}次`）。
- `apps/server/src/routes/quests.ts` 现有路由：`/quests`、`/quests/activity-chest/:rankId/claim`、`/quests/:id/claim`、`/activity`、`/activity/rewards/:id/claim`、`/activity/chests/:rankId/claim`、`/newbie-quests`、`/newbie-quests/:id/claim`、`/titles` 等——**无** `activity_quest_templates` 的进度查询或领奖端口。
- 全仓无 `activity_quest` 领取状态表、无 `activity_quest_claims` 持久化。
- `recordQuestEvent(repos, tables, playerId, { activityId?, conditionType?, delta?, now })` 已存在（`apps/server/src/services/quests.ts:863-940`），已有 29 种 `conditionType` 埋点（见 v1 总账阶段 4 记录），可优先复用/扩展其事件累计表。

---

## 四、落地方案

### 4.1 数据与协议

- seed：`activity_quest_templates` 21 条**已在** `data/tables/seed/quests-parity.json`（`activityQuestTemplates`），无需新提脚本；只补齐 `packages/shared` 的视图类型与校验（确认 21 行 schema 已有 `packages/shared/src/schemas/quests-mail.schema.ts:183,199`，无需改行数）。
- 奖励映射：统一走 `mapOriginalReward(tables, award_type, award_param, award_param)`（`quests.ts:208`）；**注意核查两点**：① 当前 `quests.ts:233-234` 将 `case 18`（声望）与 `case 12` 合并映射成了 `FRIENDSHIP`，而本表 6 条任务（id 4/5/7/8/13/14）发 `award_type=18`，开工前必须确认是独立走 `reputation` 钱包还是沿用 `FRIENDSHIP`；② `61(diamond)`、`66(friend_point)`、`37/38/45` 走 `resolveOriginalTreasureReward`，需核实均能正确入账。

### 4.2 数据库（双栈）

新增迁移（SQLite `apps/server/drizzle/00XX_*.sql` / PG `apps/server/drizzle-pg/00XX_*.sql`，按开工最新号顺延）+ repository 方法（**账号级一次性任务，不做 `period_key` 循环重置**）：

- `p9_activity_quest_claims`：`player_id`、`template_id` int（1..21）、`claimed_at` bigint；唯一索引 `(player_id, template_id)` 防重复领奖。
- `p9_activity_quest_progress`：`player_id`、`template_id` int、`count` int、`updated_at` bigint；唯一键 `(player_id, template_id)`，由 §4.3 埋点维护，窗口截止时间按 `getLastRefreshTime(player.createdAt) + {1: 172800, 2: 345600, 3: 604800}` 计算。

### 4.3 服务端（`apps/server/src/services/quests.ts` 扩展）

1. 新增 `getActivityQuestTemplatesState(ctx, playerId)`：返回 3 批各自的截止时间/剩余秒数（基于 `register_time` + 2d/4d/7d）、每条 `{ id, dayIndex, needClearTimes, tips, descText, reward, progress, finished, claimed, claimable }`、以及 19/20/21 的全清条件（对齐 `ActivityQuestManager.cs:65-82`：同批 6 条普通任务 `finished === true` 且未过窗口即 `claimable`）。
2. 新增 `claimActivityQuestTemplate(ctx, playerId, templateId, requestId)`：
   - 事务内校验 `templateId ∈ 1..21`、对应批次未过 2d/4d/7d 截止窗、进度 `>= need_clear_times`（普通任务）或同批 6 条均已达成（全清任务）；
   - 幂等：同一 `(player_id, template_id)` 第二次返回 `CONFLICT/ALREADY_CLAIMED` 且不发奖；
   - 发奖走 `grantClaim`/`rewards.ts` 统一资源与消费流水规则；返回 `{ operate: 'OK', activityQuests, bonus }` 等价视图（对齐 `SCActivityQuestAwardGet_0x722` 语义，HTTP 化可简化字段但保留 `claimedId/rewards`）。
3. 进度来源（逐条映射，开工前需逐条核对现有埋点，缺的补 `recordQuestEvent`/专用钩子）：
   - id1 添加好友 → 好友系统 `followPlayer` 成功计数（`wp14b-social-events.ts` 关注逻辑，需确认「添加好友」是否等同互关/关注）；
   - id2 击杀主城妖魔 → `wave6c-capital-monsters` 击杀成功事件（×3 次）；
   - id3 升级星灵-青龙5层 → 主角星灵科技升级（`main-hero.ts` / `r3c-tech-tree.ts`，需按青龙层数判定）；
   - id4/8/14 同盟高级捐献 → 军团捐献高级档（`wp13-guild-nation.ts donateGuild`）；
   - id5/7/13 送花99朵 → 社交送花 `sendFlower` 累计 99（注意 `need_clear_times=1` 但 tips 是 99 朵，计数需按花朵数累计，核对 `p9_wp14b_flower_gifts`）；
   - id6 参加比武大会 → `wp13` 竞技/比武（`arena` / `brawl` 入口事件，核对旧「比武大会」对应 `arena` 还是 `brawl`）；
   - id9 击杀复仇魔王 → 主城复仇魔王（wave6c 主城驱怪/复仇魔王活动）事件；
   - id10 通关四象封魔-普通白虎 → `p7-pve-towers` sealDevil 通关普通白虎；
   - id11 强化两件装备至40级 → `wp10-equipment-tech` 装备强化/精炼（需核对是否按「强化至 40 级」的累计件数）；
   - id12 神将录-明月联军 → `general_book`（wp8 general_book_templates 中的明月联军关卡通关）；
   - id15 地宫打通第一关 → `p7-dongtian-grave` 地宫首关通关；
   - id16 木人等级突破第二层 → `wp11-pve` dummy 木人巷里程碑/层数；
   - id17 挑战-明月3星英雄难度通关 → 精英试炼/外传（需核对 `p7-pve-towers` trials 或 anecdote-elite 哪套是「明月 3 星英雄难度」的对应关）；
   - id18 寻游25级通关 → `trial-maze` 寻游迷宫 25 级/25 层关卡通关（`trial_maze_infos`）；
   - 19/20/21 → 同批全清派生，不单独计数。
4. 路由（`apps/server/src/routes/quests.ts`）：
   - `GET /activity/quest-templates`（或并入 `/activity` 响应新增 `activityQuests` 字段，推荐并入 `/activity` 以减少一次请求）；
   - `POST /activity/quest-templates/:id/claim`（authGuard，Zod 校验 `:id` 为 1..21 整数）。
5. 若 `mapOriginalReward` 不支持 `friend_point(66)` 或 `diamond(61)` 等新钱包类型，按 `treasure_types` 名称补齐映射，并在 `rewards.ts` 既有钱包/货币字典中确认可入账。

### 4.4 前端（`apps/client/src/ui/panels/WelfarePanel.tsx`）

- 将「活跃任务模板 · 21 项」只读标签区改为可交互「活跃任务」列表：按 `dayIndex` 分组 tab（第 1/2/3 批），每条显示 `tips`、`descText`、`progress/needClearTimes`、奖励图标/数量、可领按钮（点击调 claim API 并刷新 `/activity`）；19/20/21 全清条显示「完成本批全部任务后领取 100 金钻」。
- 顶部显示当前批次与周期剩余时间（按拍板后的周期规则）。
- 客户端 API 在 `apps/client/src/net/` 现有 quests api 文件中增加 `claimActivityQuestTemplate(id)`。

---

## 五、接口契约（建议）

```ts
// GET /activity 响应新增（或 GET /activity/quest-templates）
activityQuests: {
  dayIndex: 1 | 2 | 3;
  periodKey: string;
  items: Array<{
    id: number;               // 1..21
    dayIndex: number;
    needClearTimes: number;
    progress: number;
    tips: string;
    descText: string;
    reward: Reward;           // mapOriginalReward 结果
    claimed: boolean;
    claimable: boolean;
  }>;
};

// POST /activity/quest-templates/:id/claim
// 200: { operate: 'OK', templateId, rewards: Reward[], activityQuests: ... }
// 409/400: 已达上限/未达成/已领取（按仓库 appError 码约定）
```

---

## 六、验收标准

1. `/activity` 返回的 `activityQuests.items` 共 21 条，逐条字段与 `activity_quest_templates` 字面值一致（如 `id=1 → needClearTimes=5, tips='添加好友', award_type=66, award_param=20`；`id=21 → award_type=61, award_param=100`）。
2. 奖励映射字面校验：id1 发 20 友情点、id2 发 240 灵气、id4 发 160 声望、id15 发 200 宝石碎片、id18 发 20 银采石镐、id19-21 各发 100 金钻（测试断言字面值并附 `// ref: js-origin device/activity_quest_templates.json`）。
3. 未达 `need_clear_times` 时领奖返回 `PREREQUISITE_NOT_MET` 且不扣不发；同批 6 条未全部达成时领 19/20/21 被拒；达成同批 6 条后 19/20/21 可领；超过对应批次 2d/4d/7d 窗口按拍板规则拒绝。
4. 重复领奖（同 `player_id + template_id`）第二次返回已领取且不重复发奖（SQLite + PG 双栈并发测试）。
5. 各进度来源与 `recordQuestEvent` / 对应事件钩子接通：至少覆盖每类任务一条 e2e 用例（触发事件 → progress 增加 → 达标可领）。
6. 三包 typecheck + vitest 串行全绿；反锚定：断言直接写死原表真值与 C# 行号注释，不得用被测 helper 反推期望。

---

## 七、风险与待拍板

- `get_Last_RefreshTime(register_time)` 基准时区（UTC 日切 vs 本地 05:00）以及线上存量老账号（已注册超 7 天）的兼容起算点。
- `mapOriginalReward` 中 `award_type=18`（声望）目前映射为 `FRIENDSHIP`（`quests.ts:233-234`），需拍板是切回真实声望钱包还是保持现状。
- 任务 17「挑战-明月3星英雄难度通关」对应具体玩法（精英试炼 trials / 外传）需核对原版 `PremiumUI` 或任务系统 `conditionType` 后确定，禁止凭名字猜。
- 窗口过期后「已达成未领」是否允许补领（建议：过窗即关闭不可再领）。

---

## 八、实施步骤与门禁

1. 先核对 `ActivityQuestManager`（`origin_query.py sem search ActivityQuestManager` + `Read` 单方法）与 21 条任务对应事件源，写进本单附录后再开工。
2. 落 DB 迁移 + repo → 服务端 state/claim + 路由 → 前端列表 → 逐条埋点接通。
3. 门禁：`packages/shared` / `apps/server` / `apps/client` 逐包 `typecheck` 与 `vitest run`（`--maxWorkers=10`），反锚定按 `docs/AGENTS.md` §5.7。

---

## 九、实施记录与已知缺口（2026-12-31）

- 21 条模板字面值、奖励映射、进度视图、领奖幂等、批次全清 19/20/21 与 2d/4d/7d 窗口过期拒绝均已实现并通过 `apps/server/src/__tests__/parity-f02-activity-quest.test.ts`。
- 进度埋点（均落在权威成功点，通过 `recordActivityQuestEvent` 写入 `p9_activity_quest_progress`）：
  - id2 主城妖魔 → `wave6c-capital-monsters.ts clearCapitalMonster`（已清剿幂等分支不重复计数）；
  - id4/8/14 同盟高级捐献 → `wp13-guild-nation.ts donateGuild` 的 `resource === 'GOLD'` 档；
  - id10 四象封魔-普通白虎 → `routes/p7-pve-towers.ts` 单人 `seal_boss_2` 波次 1 与组队 `seal_boss_2` step 1（组队按成员逐个计数）；
  - id11 强化两件装备至 40 级 → `routes/wp10-equipment-tech.ts` 附魔结果 `enhanceLevel === 40`（仅 39→40 计一次）；
  - id12 神将录-明月联军 → `wp8-progression.ts acquireGeneralBook`（origId 22 明月守卫）；
  - id15 地宫打通第一关 → `p7-dongtian-grave.ts challengeGrave`（index 0）与 `p7-grave-ops.ts battleGraveTroop`（首冢全清）；
  - id16 木人等级突破第二层 → `wood-war.ts runSuccessfulWoodWarBattle`（通关后 `nextChallengeLevel` 层数 ≥ 2）；
  - id17 挑战-明月 3 星英雄难度通关 → `anecdote-elite.ts challengeAnecdote`（campaign 457 取胜）；
  - id18 寻游 25 级通关 → `trial-maze.ts applyTrialMazeAction`（type=1 level=25 的 FINISHED）。
- **已知缺口：id9「击杀复仇魔王」暂未接线。** 原版 `DemonScript.cs` 的复仇魔王是家园复仇魔王玩法（`DemonAction` 需 level ≥ 25、5 冷却、每日 12:00-14:00，texts 75/124/20215，activitys#24），与主城妖魔（wave6c 小妖/老妖/魔王/变异魔王）不是同一玩法；js-next 当前没有家园复仇魔王实现。服务端已保留 `SPECIAL_EVENT_TEMPLATE_IDS.revenge_demon_kill`（template id 9）与 `recordActivityQuestEvent({ specialEvent: 'revenge_demon_kill' })` 入口，待该玩法落地后在击杀成功点接入。
- 原 `recordActivityQuestFromQuestEvent` 中 `activityId 15 → id2` 已删除（原映射把岛屿妖兽 BEAST 事件误当主城妖魔），`activityId 20 → id4/8/14` 已删除（改由 GOLD 档精确埋点），仅保留 `activityId 13 → id6`。
