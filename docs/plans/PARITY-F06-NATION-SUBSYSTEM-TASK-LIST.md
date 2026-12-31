# PARITY-F06 · 国战子系统缺口（国家荣耀抽卡 / 幻影部队 / 事件·击杀奖励 / 卡牌套装）落地任务单

- **来源**：`audit/bugs/2026-12-30-special-old-gameplay-activity-parity-gap-audit.md` §F-06（P1）
- **基线**：`js-next` `main` HEAD `4287106`（已含 `feat/backlog-v2-parity-closure`）
- **建议分支**：`feat/parity-f06-nation-subsystems`（独立 worktree；只动 wp13 国战段 `services/wp13-guild-nation.ts` 国战函数群、`routes/wp13-guild-nation.ts` 国战路由、`Wp13NationSection.tsx` 与 nation runtime schema）
- **原版查证真源**：`js-origin`（`origin_query.py table nation_*`、`sem ui FameHallUI`/`NationPhantomCallUI`、`proto 0x379/0x37A`、`Read FameHallUI.cs` 单方法 40~150 行）
- **预估改动面**：wp13 种子 7 张 nation 表激活、共享公式 / schema、双栈迁移（国家抽卡碎片 / 幻影部队状态）、4 组服务端接口、客户端国战面板扩展、测试

---

## 一、目标与范围

补齐 wp13 国战（`getNationState` 等主链路）之外原版已有的 4 个子系统：

1. **国家荣耀抽卡（FameHallUI）**：`nation_rank_chests`（7 档宝箱）+ `nation_rank_chest_items`（136 项奖池，含整卡/碎片/道具）+ `nation_fame_remove_costs`（弃牌消耗 10 档）；
2. **幻影部队（NationPhantomUI / NationPhantomCallUI）**：城市驻守幻影部队（每城最多 3 支、购买价格递增 `100 + 20*phantom_times` 上限 500、冷却 `next_phantom_time` 10 分钟、响应召唤）；
3. **国家事件 / 击杀奖励**：`nation_event_bonuss`（20 行区间→贡献/声望）、`nation_event_specials`（11 行事件修正）、`nation_kill_bonuss`（21 行 rank→声望）；
4. **国家卡牌套装**：`nation_card_sets`（5 行，`idset=1` 卡牌 1..5）。

**不在本单范围**：不改现有国战地图、攻城战斗、行军、制卡/用卡、驻防、每日结算主链路（`wp13-guild-nation.ts:2014-2925`）；不重做国家事件名目本身（`nation_events` / `nation_event_templates` 已读）。

---

## 二、原版真源与规则（observed）

### 2.1 国家荣耀抽卡

- 客户端：`Assembly-CSharp-firstpass/FameHallUI.cs`
  - `GetChest()`（`:238-296`）：遍历 `getTemplates("nation_rank_chest")`，只展示 `isopen` 的宝箱；`chest.cost = nation_rank_chest.cost`、`chest.needrank = nation_rank_chest.require_rank`、`chest.basetreasure = load_str(desc)`；再遍历 `nation_rank_chest_item`，按 `idchest == chest.id && isvisible` 装入奖池（`treasure.make(idtreasure_type, param0, param1)`，`idtreasure_type==0` 时为武将 `general_id = param0`；记录 `fragment` / `fragment_max` / `iswhole` / `weight` / `quality`）。
  - `:708-723`：弃牌时按 `DropCards.Count` 查 `nation_fame_remove_cost` 的 `cost` 并调用 `setConsume(cost, 56, ...)`；已实测 `ConsumeUI.cs:89-121` 与 `consume_tips#56`（`name="famefall_gold", message="荣誉大厅宝物筛选"`）：`setConsume` 第 1 参数恒扣 **金币 `gold`**，第 2 参数 `56` 仅为弹窗提示 ID（**不是** `treasure_types#56` 英雄帖），对应回包 `SCNationFameLotteryDraw_0x37A.goldcost` 扣金币。
  - 协议：`CSNationFameLotteryStart_0x379{ id: chestid }`（端口 889，`:1138-1145`）→ `SCNationFameLotteryStart_0x379{ operate, cost, cards: List<db_character_nationrank_item_temp> }`；成功时客户端扣 `Global.character_.nation_contribution -= cost`（`:1161`）并保存临时卡牌池。
  - `CSNationFameLotteryDraw_0x37A{ removecards: List<byte>, n }`（端口 890，`:1172-1184`）→ `SCNationFameLotteryDraw_0x37A{ operate, goldcost, iddraw, ... }`；成功扣 `gold -= goldcost`，将抽中卡转为 `nationrankitems`（整卡或 `fragment` 碎片累计，碎片达 `fragment_max` 合成，`:1201-1214`）。
  - `texts#20975`「所需战功不足。战功和军衔可通过参加每月举行的跨服国战玩法中获取。」、`texts#20915`「{0}战功」、`texts#20914`「强化石，铭石，钱币」。
- 表真值（`origin_query.py table`）：
  - `nation_rank_chests` 7 行：`{id:1, cost:1000, isopen:true, desc:20914}`、`{id:2, require_rank:50000, cost:1500, isopen:true, desc:20914}`、`{3, require_rank:120000, cost:2000}`、`{4, require_rank:250000, cost:2500}`、`{5, require_rank:500000, cost:3000}`、`{6, require_rank:1000000, cost:4000}`、`{7, require_rank:2000000, cost:5000}`。
  - `nation_rank_chest_items` 136 行：字段 `id / idchest / idtreasure_type / param0 / param1 / fragment / fragment_max / iswhole / isspecial / isvisible / weight / quality`；样例：`{id:1, idchest:1, param0:235, param1:1, fragment:1, fragment_max:10, isspecial:true, isvisible:true, weight:10, quality:4}`、`{id:4, idchest:1, idtreasure_type:19, param1:1000, iswhole:true, isvisible:true, weight:10, quality:4}`（`idtreasure_type` 缺省 0 = 将领，`param0` 为将领模板）。
  - `nation_fame_remove_costs` 10 行（主键 id；id=0 行 `{}`，id=1..9 `cost=5/15/30/60/100/150/200/250/300`）。

### 2.2 幻影部队

- 客户端：`Assembly-CSharp/NationPhantomUI.cs`、`NationPhantomCallUI.cs`、`NationCommandUI.cs:482-485`（`Nation.COMMAND.CALLPHANTOM` 打开 `NationPhantomCallUI`）、`NationOpponentUI.cs:434,524`（`isphantom` 字段）。
- 规则（`NationPhantomCallUI.cs:53-73`）：
  - 购买/召唤花费 `num = min(500, 100 + 20 * Global.nation_.me.phantom_times)`（随 `phantom_times` 递增，封顶 500），`setConsume(num, 60, NationUI.CallPhantomOK, idcity)`；已实测 `ConsumeUI.cs:89-121` 与 `consume_tips#60`（`name="nation_call_phan", message="召唤幻影部队"`）：扣除货币为 **金币 `gold`**，`60` 仅为弹窗提示 ID。
  - 城市内已有幻影数 `getCityPhantomsCount(idcity) < 3` 才可召唤（`texts#20959`「本城市已存在3个你的幻影部队，无法召唤更多幻影部队。」）；
  - 冷却：`next_phantom_time > now && next_phantom_time - now > 600` 时只倒计时（`:63-67`）；响应召唤 10 分钟内不可再次响应（`texts#20957`）；
  - 状态字段：`Global.nation_.me.phantom_times`、`next_phantom_time`；`texts#20962`「幻影部队{0}」、`#20459`「{0}次」、`#21238`「（每次购买价格增加）」。
- `isphantom` 已核对归属协议 `CSCrossNationCommand_0x612`（端口 **1554 = 0x612**，字段 `1 command / 2 idcity / 3 idother / 4 idcard / 5 used_cards / 6 idsummon / 7 isphantom:bool / 8 isgold:bool / 9 card_make_count`）。
- 未证实：幻影部队的战斗属性/持续时长/是否可下阵及响应奖励未知（`inferred`）。

### 2.3 事件奖励 / 击杀奖励 / 卡牌套装

- `nation_event_bonuss` 20 行：字段 `id, type, param0, param1, contribution, reputation`；样例 `{id:1, type:1, param0:10000000, param1:19999999, contribution:50, reputation:50}`、`{2, type:1, 20000000~39999999, 150,150}`、`{3, type:1, 40000000~69999999, 350,350}`、`{4, type:1, 70000000~109999999, 700,700}`（区间 → 贡献/声望）。
- `nation_event_specials` 11 行：`id, level, damage, relive_time, contribution`；样例 `{1, level:-5, damage:2.0, relive_time:-600, contribution:1.0}`、`{2, -4, 1.7, -480, 1.0}`、`{3, -3, 1.5, -420, 1.0}`（事件特殊效果/倍率表，具体挂接点需对照 `NationEventUI`）。
- `nation_kill_bonuss` 21 行（主键 `rank`）：`rank 1 → reputation 4000`、`2 → 3500`、`3 → 3000`、`4 → 2500`、`5 → 2000`…（击杀排行奖励，旧客户端未见直接引用，需对照 `NationDailyQuestUI` / `NationEventUI` 原文）。
- `nation_card_sets` 5 行：`{id:1, idset:1, idcard:1}`、`{2,1,2}`、`{3,1,3}`、`{4,1,4}`、`{5,1,5}`（`NationCardMakeUI.cs` / `NationUI.cs` 引用该表，`NationUI` 使用卡牌套装）。
- 未证实：`type` 字段枚举含义、`nation_event_specials.level` 负数语义、`nation_kill_bonuss` 的 rank 是击杀榜还是国家排名，需 `Read NationEventUI.cs` / `NationCardMakeUI.cs` 相关方法核对（`inferred`）。

---

## 三、当前 js-next 基线（observed）

- `wp13-guild-nation.ts` 国战：`getNationState(2014)`、`attackNationCity(2114)`、`marchNationCity(2427)`、`craftNationCard(2491)`、`useNationCard(2561)`、`garrisonNationCity(2661)`、`settleNationCity(2711)`；事件名目读 `nation_event_templates` / `nation_events`（`:2057, 2072, 2349`）。
- `routes/wp13-guild-nation.ts:199-243` 仅 `/wp13/nation/state`、`/cities/:cityId/battle`、`/march`、`/cards/craft`、`/cards/:cardId/use`、`/cities/:cityId/garrison`、`/cities/:cityId/settle`；无国家荣耀抽卡、幻影、击杀奖励 / 事件奖励 / 卡牌套装路由。
- 前端 `Wp13NationSection.tsx`（约 400 行）只有 47 城地图、城池行动（宣战/行军/驻防/结算）、国战统计；无上述子系统 UI。
- 7 张相关表（`nation_rank_chests` 7、`nation_rank_chest_items` 136、`nation_fame_remove_costs` 10、`nation_event_bonuss` 20、`nation_event_specials` 11、`nation_kill_bonuss` 21、`nation_card_sets` 5）在运行时 0 引用（`git grep` 仅 `build-wp13-guild.py`）；全仓无 `phantom` / `幻影` 相关玩法代码。

---

## 四、落地方案（建议拆 3 个独立 PR / 子任务）

### 4.1 子任务 A（低风险，先做）：事件 / 击杀奖励与卡牌套装数据接入

- 共享公式 `packages/shared/src/formulas/wp13-nation-rewards.ts`：
  - `resolveNationEventBonus(rows, { type, value })`：按 `type` 与 `param0 <= value <= param1` 返回 `{ contribution, reputation }`（区间边界测试：10000000→50/50、19999999→50/50、20000000→150/150）；
  - `resolveNationKillBonus(rows, rank)`：`rank` 1..21 → `reputation`（1→4000、2→3500…）；超出返回 0；
  - `resolveNationEventSpecial(rows, level?)`：按 `level` 匹配修正 `damage/relive_time/contribution`（用途待核对 NationEventUI 后确定）；
  - `resolveNationCardSetBonus(cardIds: number[])`：按 `nation_card_sets` 判断套装（当前仅 `idset=1` 1..5 卡）是否齐。
- 服务端：
  - 在 `wp13-guild-nation.ts` 国战事件结算处（读 `nation_events` / 现有事件循环）接入 `nation_event_bonuss` 发贡献/声望；在击杀/排行结算（`attackNationCity` 击杀结算或 `getNationState` 日结）接入 `nation_kill_bonuss`；`craftNationCard` / `useNationCard` 读取 `nation_card_sets` 判定套装效果并挂到战斗修正（`nationCardBattleModifiers` 现有函数扩展）。
  - 需先 `Read` 老客户端 `NationEventUI.cs` / `NationCardMakeUI.cs` 对应方法核对触发时机（开工前置）。
- 验收：字面断言 4 条 row（id1/2/3/4 event bonus、rank1/2 kill bonus、card set 5 行）→ 结算接口贡献/声望增量与表一致。

### 4.2 子任务 B：国家荣耀抽卡（FameHallUI）

- DB（SQLite `00XX_*` / PG `00XX_*`，按最新号顺延）：新增 `p9_wp13_nation_fame_state`（`player_id` PK、`contribution` 或复用玩家国家贡献字段、`draw_session_json`（当前宝箱候选卡池）、`rank_items_json`（已获得整卡/碎片 `{itemId, fragment, finished}`）、`updated_at`）；若现有玩家对象已有 `nation_contribution` / `nation_reputation` 字段则复用。
- 服务端（`services/wp13-guild-nation.ts` 国战段或新 `services/wp13-nation-fame.ts`）：
  - `getNationFameState(ctx, playerId)`：返回 7 个宝箱（`isopen`、`cost`、`require_rank`、`descText`）、136 项奖池按 `idchest` 分组（`isvisible` 才展示）、已获得碎片进度、当前是否已有未完成抽卡 session（`TempChests`）。
  - `startNationFameLottery(ctx, playerId, { chestId })`：校验 `isopen`、`require_rank` / 战功门槛、`nation_contribution >= cost` → 扣贡献（写流水）→ 从该 `idchest` 的 `isvisible` 奖池按 `weight` 抽 N 张候选卡（数量按 `SCNationFameLotteryStart` 下发的 `cards` 长度；`N` 推测按奖池/客户端 `ChestGood` 数量，需核对 `FameHallUI` 方法）→ 保存 session → 返回候选卡。
  - `drawNationFameLottery(ctx, playerId, { removecards: number[], n })`：校验 `removecards` 属于本 session 候选卡（或被 `nation_fame_remove_costs` 允许弃牌数量，消耗按 `nation_fame_remove_costs[removecards.length].cost` 扣对应货币/goldcost）；抽取 1 张（或 `n` 张）→ 整卡入库存（`param0` 为 `general_templates` 模板，`treasure_type==0` 走 `hero_gen_{param0}`），碎片按 `fragment` 累加至 `fragment_max` 合成/`finished`；写 `p9_wp13_nation_fame_state`，事务 + 幂等。
  - 路由：`GET /wp13/nation/fame/state`、`POST /wp13/nation/fame/start`（`{ chestId: 1..7 }`）、`POST /wp13/nation/fame/draw`（`{ removecards: number[], n: 1 }`）。
- 前端：`Wp13NationSection.tsx` 增加「国家荣耀」页签：7 档宝箱、奖池预览（整卡/碎片/道具）、当前候选卡翻牌/弃牌交互、碎片进度条。
- 验收：`nation_rank_chests` 7 行字面断言（id1 `{cost:1000,isopen:true,desc:20914}`、id2 `{require_rank:50000,cost:1500}`…id7 `{require_rank:2000000,cost:5000}`）；`nation_rank_chest_items` 136 行；`idchest=1` 奖池 `id=1` 碎片 `{fragment:1,fragment_max:10,weight:10,quality:4}`、`id=4` 整卡 `{idtreasure_type:19,param1:1000,iswhole:true,weight:10}`；扣贡献/发碎片/满碎片合成/重复领取幂等测试；概率抽卡用注入 RNG 确定性测试。

### 4.3 子任务 C：幻影部队（NationPhantom）

- **开工前置核对**：`NationUI.CallPhantomOK` 与 `nation_.phantoms` / `phantom_times` / `next_phantom_time` 数据结构（`CSCrossNationCommand_0x612` 端口 1554 与召唤扣 `gold` 已核实）。
- 状态存储（双栈）：`p9_wp13_nation_phantoms`（`id` PK、`owner_player_id`、`city_id`、`phantom_times_before`、`created_at`、`expires_at`、`status`）或 nation runtime schema 扩列；玩家级 `phantom_times`、`next_phantom_time` 字段。
- 服务端：
  - `getNationPhantomState(ctx, playerId)`：返回各城自己的幻影数（上限 3）、`phantomTimes`、`nextSummonCost = min(500, 100 + 20*phantomTimes)`、`nextPhantomTime` 冷却、可响应召唤列表（`nation_phantoms` 中 status=可响应）；
  - `summonNationPhantom(ctx, playerId, { cityId })`：校验城市归属/存在、城市内自己幻影数 <3（`texts#20959`）、冷却（10 分钟内不可再次召唤 / `next_phantom_time` 规则）、扣 `min(500, 100+20*phantom_times)`（货币按前置核对结果；写消费/流水规则）、写入 phantom、`phantom_times++`、设置 `next_phantom_time = now + 600s`；
  - `respondNationPhantom(ctx, playerId, { phantomId })`：响应他人召唤（10 分钟冷却 `texts#20957`、忙碌状态检查 `texts#20956`），按需记录状态/奖励（待核对原版奖励）。
  - 路由：`GET /wp13/nation/phantoms`、`POST /wp13/nation/phantoms/summon`、`POST /wp13/nation/phantoms/:id/respond`（或并入 `/wp13/nation/state`）。
- 前端：`Wp13NationSection` 增加幻影部队页签/城市详情角标（每城 0~3 幻影、召唤价格预览 `min(500,100+20*n)`、冷却倒计时、响应召唤入口）。
- 验收：价格公式 `100→120→140…→500` 字面测试（`phantom_times=0→100`，`20→500`）；每城第 4 个幻影被拒；同玩家 10 分钟内二次召唤被拒；并发召唤计数准确；货币扣除按核对后的真实钱包断言。

---

## 五、接口契约（建议汇总）

```ts
// GET /wp13/nation/fame/state
{
  chests: Array<{ id, cost, requireRank, descText, open, items: NationRankChestItemView[] }>;
  contribution: number;
  rankItems: Array<{ itemId, fragment, fragmentMax, finished }>;
  session: { chestId, cards: Array<{ id, itemId, ... }> } | null;
}
// POST /wp13/nation/fame/start { chestId }
// POST /wp13/nation/fame/draw { removecards: number[], n: 1 }

// GET /wp13/nation/phantoms
{ phantomTimes: number; nextSummonCost: number; nextPhantomTime: number; cities: Array<{ cityId, myCount, maxCount, phantoms: [...] }> }
// POST /wp13/nation/phantoms/summon { cityId }
// POST /wp13/nation/phantoms/:id/respond
```

---

## 六、验收与测试清单

- `packages/shared`：`wp13-nation-rewards.test.ts`（event_bonuss 区 间边界、kill_bonuss、card_sets、幻影价格公式）；`wp13-nation-fame` 抽卡权重/碎片数学（注入 rng）。
- `apps/server`：`wp13-nation-fame.e2e.test.ts`、`wp13-nation-phantom.e2e.test.ts`、`wp13-nation-rewards.e2e.test.ts`（SQLite + PG 双栈、并发/幂等、失败分支）。
- `apps/client`：`Wp13NationSection` 扩展 UI 测试。
- 反锚定：期望值全部写死表字面值 / `FameHallUI.cs` 行号注释，禁止用被测服务 helper 反算期望。

---

## 七、待拍板 / 未证实边界

- `nation_rank_chests.cost` 的扣除来源：客户端在 `SCNationFameLotteryStart` 回包后扣 `Global.character_.nation_contribution`（`FameHallUI.cs:1161`），需确认 `js-next` 国战 profile 中「国家贡献」对应字段；`require_rank` 语义（最低战功 / 军衔积分门槛）需对照 `FameHallUI` 按钮禁用判断。
- `nation_fame_remove_costs` 与幻影召唤消耗已证实均为 **金币 `gold`**（`ConsumeUI.cs:89-121` + `consume_tips#56/#60`），扣费必须写入元宝消费账本；幻影属性/有效期/响应奖励仍需产品拍板。
- `nation_event_bonuss.type` 枚举、`nation_event_specials.level` 语义、`nation_kill_bonuss.rank` 的具体榜单口径（读 `NationEventUI.cs` / `NationDailyQuestUI.cs` 原文确认）。
- 卡牌套装当前仅 1 套 5 张（`idset=1`），是否有额外套装加成数值表（可能由 `nation_card_templates` 字段承载，需核对）。

---

## 八、实施步骤与门禁

1. 按 4.1（事件/击杀/卡牌套装）→ 4.2（荣耀抽卡）→ 4.3（幻影）顺序拆 3 个 PR；每个 PR 内先补共享公式 + 字面单测，再落 DB/服务端/前端。
2. 开工前对每个「未证实边界」用 `origin_query.py` 的 `table --all-fields` / `proto` / `Read` 单方法与原版 C# 对照，把结论补进本单对应小节（不改动本单外部文件）。
3. 门禁：三包逐包 `typecheck` + `vitest run`（`--maxWorkers=16` 串行）全绿，反锚定合规。
