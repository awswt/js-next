# PARITY-F04 · 珍宝阁 / 英雄帖商店（`hero_shops` 100 行 / `ChestRoomUI` / `CSHeroTokenBuy_0x37C`）落地任务单

- **来源**：`audit/bugs/2026-12-30-special-old-gameplay-activity-parity-gap-audit.md` §F-04（P0）
- **基线**：`js-next` `main` HEAD `4287106`（已含 `feat/backlog-v2-parity-closure`）
- **建议分支**：`feat/parity-f04-hero-treasure`（独立 worktree；只涉及 wp13 跨服争霸展示、英雄帖钱包映射、珍宝阁购买）
- **原版查证真源**：`js-origin`（`origin_query.py table hero_shops --all-fields --rows`、`table treasure_types --id 54,56`、`sem ui ChestRoomUI`、`proto 0x37C`）
- **预估改动面**：共享公式 / schema 映射、双栈迁移、`services/wp13-guild-nation.ts`（或新 `services/hero-treasure.ts` 挂 wp13 路由）、`routes/wp13-guild-nation.ts`、客户端 `Wp13CrossServerSection.tsx` / 独立面板、测试

---

## 一、目标与范围

补齐「珍宝阁」——用 `hero_token`（英雄帖）兑换跨服争霸绝版秘宝（特殊宝石）的商店：100 件商品、按 `open_time` 与开服天数窗口解锁、每件一次性购买、校验英雄帖余额与宝石槽位容量、按 `treasure_type/param0/param1` 发放特殊宝石。

**不在本单范围**：不重做 `hero_token` 的获取途径（争霸/竞猜/神赐产出）——只在本单核对是否已有产出；不修改 wp13 跨服争霸赛主流程。

---

## 二、原版真源与规则（observed）

### 2.1 表 `hero_shops`（100 行，device/apk 一致）

字段（`--all-fields`）：

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| `id` | uint/T 主键 | 商品 id（1..100） |
| `treasure_type` | uint/T | 全部为 `54`（`treasure_types#54 special_gem 特殊宝石`，`param0_name=宝石类型 gem_type`，`param1_name=宝石模板 gem_template`） |
| `param0` | int/Z | 宝石类型（gem_type） |
| `param1` | int/Z | 宝石模板（gem_template），样例恒为 `43` |
| `open_time` | uint/T | 与 `Global.character_.craft_match` 比较的解锁门槛（样例 3/4/5…） |
| `twomonth_time` | uint/T | 两月周期时间戳（样例 `id=2 → 1371225600`，`id=3 → 1373817600`） |
| `cost` | uint/T | 英雄帖消耗；100 行**全部为 1**（`--group-by cost`：`1: 100`） |
| `quality` | uint/T | 品质（样例 id 1..3 均为 5） |

样例（`--rows --limit 3`）：
- `{"id":1, "treasure_type":54, "param0":7, "param1":43, "open_time":3, "cost":1, "quality":5}`
- `{"id":2, "treasure_type":54, "param0":263, "param1":43, "open_time":4, "twomonth_time":1371225600, "cost":1, "quality":5}`
- `{"id":3, "treasure_type":54, "param0":519, "param1":43, "open_time":5, "twomonth_time":1373817600, "cost":1, "quality":5}`

### 2.2 客户端行为（`Assembly-CSharp-firstpass/ChestRoomUI.cs`）

- 遍历 `Global.getTemplates("hero_shop")` 生成条目（`:157-188`）：`treasures.make(treasure_type, param0, param1)`、`cost = hero_shop.cost`、`quality`、`type = treasure_type`。
- 解锁条件（`:175`）：`Global.character_.craft_match >= hero_shop.open_time && Global.CalcServerOpenDays() >= Getdays(Global.character_.server_open_time) && !Global.character_.herotreasures.ContainsKey(hero_shop.id)`；
  - `Getdays(seconds)`（`:145-155`）：解析开服时间戳后返回「下个月天数 + 下下个月天数」（即开服满约 2 个月窗口；具体月份天数按当月长度计算）。
  - `herotreasures` 记录已兑换的 `hero_shop.id`，每件**仅可兑换一次**。
- 点击兑换（`:299-313`）：
  - `Global.character_.hero_token < 1` → `load_str(21067u)`「所需英雄帖不足，是否前往获取」；
  - `Global.character_.gem_slot_count() < Global.character_.gem_slot_max()`（宝石槽位有余）才发送；
  - 否则 `load_str(21068u)`「宝石背包已满！无法进行兑换」。
- 发送 `CSHeroTokenBuy_0x37C{ id }`（`:341-350`，端口 892=0x37C）→ `SCHeroTokenBuy_0x37C{ operate, cost, bonus }`（`:352-360`）。
- `texts#21069`「× {0}」；`treasure_types#56` 英雄帖 tooltip：「英雄帖可以在珍宝阁中兑换跨服争霸赛绝版秘宝。」

### 2.3 未证实边界

- `open_time` 与 `craft_match` 在 `js-next` 对应字段（跨服争霸赛季轮次 / `craft_times` 的 id / 已结束赛季计数）需核对 `wp13` 现有 `craft` 状态。
- `twomonth_time` 与 `Getdays`/开服时间之间如何共同决定周期展示（客户端仅在绘制/排序可能用到 `Getdays`）；服务端是否校验 `twomonth_time` 未知（`inferred`）。
- 宝石槽位上限 `gem_slot_count()/gem_slot_max()`：`apps/server/src/services/wp10-equipment-tech.ts:208-221` 已有宝石槽位配置（`gem.sockets: t.gem_sockets`、`gem.slotOpens: t.gem_slot_opens`），但全仓无珍宝阁同名的 `gem_slot_count()/gem_slot_max()` 校验；开工前需核对能否复用 wp10 槽位模型，若产品决定不复用则明确 `slotAvailable` 恒为 `true`。
- 另实测 F-08 中 `craft_shop_items`（9 行）前 8 行售卖与 `hero_shops` 相同的特殊宝石（`treasure_type=54, param0=7/263/.../1799, param1=43`，`cost=1200`），后续可协同评估是否一并接入。

---

## 三、当前 js-next 现状（observed）

- `data/tables/seed/wp13-guild-nation.json` 已含 `tables.hero_shops`（100 行）。
- `apps/server/src/services/wp13-guild-nation.ts:6497`：`shopItemCount: rowsOf(catalog, 'hero_shops').length` 仅作为统计数字进入 craft 状态；
- `apps/client/src/ui/panels/wp13/Wp13CrossServerSection.tsx:340, 497` 仅展示「英雄帖商店 · 100」统计卡（`formatNumber(craft.shopItemCount)`）；
- `apps/server/src/routes/wp13-guild-nation.ts` 无 `hero_shops` 购买或列表路由；`git grep hero_token` 仅见于 `packages/shared/src/formulas/wp7-economy.ts:100`（货币字典）与 `wp12-content.ts:159`、提取脚本——**无任何扣减/发放逻辑**；
- 全仓无 `herotroasures` / `heroTreasure` 状态或表。

---

## 四、落地方案

### 4.1 数据 / 共享公式

- seed 复用 `wp13-guild-nation.json` 的 `hero_shops`；在 `packages/shared/src/schemas/wp13-guild-nation.schema.ts` 给 `hero_shops` 补显式 Zod 校验（length 100、`treasure_type=54`、`cost=1`、`open_time` 正整数）。
- 新增共享公式 `packages/shared/src/formulas/hero-treasure.ts`：
  - `HERO_TREASURE_EXPECTED_COUNT = 100`；
  - `resolveHeroTreasureAvailability(row, { craftMatch, serverOpenDays, serverOpenTimeSec, purchasedIds })` → `{ unlocked, reason: 'OK'|'CRAFT_LOCKED'|'SERVER_DAYS_LOCKED'|'PURCHASED' }`（`getDays` 按 `ChestRoomUI.cs:145-155` 原样实现并写单测）；
  - `resolveHeroTreasureBuy(row, { heroToken, gemSlotUsed, gemSlotMax, purchased })`：校验（已购 / 英雄帖不足 / 槽位已满）返回对应错误码/文案 id；
  - `heroTreasureReward(row)`：`treasure_type=54, param0, param1` → 特殊宝石 `Reward`/实例描述（按 wp10 宝石发放接口的参数结构）。

### 4.2 数据库（双栈）

新增迁移（SQLite `00XX_*` / PG `00XX_*`，按最新号顺延）+ schema 扩展：

- `p9_wp13_hero_treasure_purchases`：`player_id`、`hero_shop_id` int、`purchased_at` bigint、`cost` int；主键 `(player_id, hero_shop_id)`（一次性购买天然幂等）；
- `hero_token` 余额：优先使用现有 wp7 货币仓库（`wp7.currencies.get(playerId, 'hero_token')`，若该仓库支持字符串 key），否则新增专用字段/表并在 rewards 中打通；**禁止**在未核对的情况下从 0 开始扣导致永远不够（需核对发放入口）。

### 4.3 服务端

建议将珍宝阁独立为 `apps/server/src/services/hero-treasure.ts` + 挂到 `routes/wp13-guild-nation.ts`（或新路由文件 `routes/hero-treasure.ts` 并在 `routes/index.ts` 注册）：

1. `getHeroTreasureState(ctx, playerId)`：
   - 读取 `hero_shops` 100 行、玩家 `craftMatch`（跨服争霸赛当前值）、`serverOpenTime`/开服天数、`hero_token` 余额、宝石槽位 `used/max`、已购集合；
   - 返回 `{ heroToken, gemSlot: { used, max }, items: [{ id, quality, gemType: param0, gemTemplate: param1, cost, openTime, unlocked, purchased, affordable, slotAvailable, rewardLabel }] }`（按 `quality`/解锁状态排序，建议按 id 升序）。
2. `buyHeroTreasure(ctx, playerId, { id })`：
   - 事务内锁玩家、查 `hero_shops[id]`，校验 `unlocked`（`craft_match >= open_time` + 开服天数条件）、未购买、`hero_token >= cost`、槽位有余；
   - 扣 `hero_token`（写货币流水/审计，按非元宝消耗规则）、插购买记录、发特殊宝石（走 wp10 宝石实例发放，槽位计算同步）；单事务原子；
   - 任一条件失败返回既有错误码（`PREREQUISITE_NOT_MET` / `INSUFFICIENT_RESOURCES` / `CONFLICT`）与对应文案；
   - 返回最新 state。
3. 路由：
   - `GET /wp13/hero-treasure/state`（authGuard）
   - `POST /wp13/hero-treasure/buy`（authGuard；Zod `{ id: int 1..100 }`）
4. 核对 `hero_token` 产出：在 `wp13` 跨服争霸 / 竞猜 / 神赐奖励查询是否存在发放 `hero_token` 的调用（`packages/shared/src/formulas/wp7-economy.ts:100` 已有代号）；若无，补发放入口或在文档确认由 LiveOps 补发，避免商店不可用。

### 4.4 前端

- 在 `apps/client/src/ui/panels/wp13/Wp13CrossServerSection.tsx` 的「英雄帖商店」统计卡处增加「进入珍宝阁」按钮，或新增 `HeroTreasurePanel.tsx`（弹窗/子面板）展示：
  - 顶部英雄帖余额、宝石槽位 `used/max`；
  - 按品质分组的 100 件商品网格：图标、宝石类型/名称（`treasure_type#54` 的 `param0`→`gem_type`、`param1`→`gem_template` 名称解析按 wp10 宝石表）、价格 `cost ×英雄帖`、解锁状态（未解锁：`craft_match` 不足 / 开服天数不足；已购：已兑换；可买：兑换按钮）；
  - 按钮置灰原因提示（对齐 `texts#21067` / `#21068`）。
- API 客户端：`apps/client/src/net/wp13-api.ts` 增加 `heroTreasureState()` / `buyHeroTreasure(id)`。

---

## 五、接口契约（建议）

```ts
// GET /wp13/hero-treasure/state
{
  heroToken: number;
  gemSlot: { used: number; max: number };
  craftMatch: number;
  serverOpenDays: number;
  items: Array<{
    id: number; quality: number; gemType: number; gemTemplate: number;
    cost: number; openTime: number;
    unlocked: boolean; purchased: boolean; affordable: boolean; slotAvailable: boolean;
    state: 'PURCHASED' | 'LOCKED_CRAFT' | 'LOCKED_SERVER_DAYS' | 'BUYABLE' | 'NO_TOKEN' | 'SLOT_FULL';
  }>;
}

// POST /wp13/hero-treasure/buy  body: { id }
// 200: { operate:'OK', id, cost, rewards: Reward[], state: HeroTreasureState }
```

---

## 六、验收标准（字面值反锚定）

1. `/wp13/hero-treasure/state` 返回 100 件商品，逐条字面断言：
   - `id=1` → `{ treasureType:54, param0:7, param1:43, openTime:3, cost:1, quality:5 }`；
   - `id=2` → `{ param0:263, openTime:4, twomonthTime:1371225600, cost:1, quality:5 }`；
   - `id=3` → `{ param0:519, openTime:5, twomonthTime:1373817600, cost:1, quality:5 }`（`// ref: js-origin device/hero_shops.json`）。
2. 未满足 `craftMatch >= openTime` 时购买返回 `PREREQUISITE_NOT_MET`（不扣英雄帖）；开服天数条件同样单独覆盖。
3. 英雄帖为 0 时购买返回 `INSUFFICIENT_RESOURCES`（文案对应 `texts#21067`）；宝石槽位已满时返回 `CONFLICT`（文案对应 `texts#21068`）。
4. 成功购买：`hero_token` 减少 1、写入购买记录、发放 `treasure_type=54,param0,param1` 对应特殊宝石、同一 `id` 第二次购买返回已购买（`CONFLICT`）且不重复扣/发。
5. 并发两次购买同一 `id`（SQLite + PG 双栈）：仅一次成功。
6. 前端：100 件商品、状态枚举与按钮禁用/提示文案测试。
7. 三包串行门禁全绿、反锚定符合 `docs/AGENTS.md` §5.7。

---

## 七、待拍板 / 风险

- `craft_match` 在 `js-next` 的对应值（赛季轮次）与 `twomonth_time` 是否参与服务端校验。
- 宝石槽位容量：wp10 已有 `gem_sockets/gem_slot_opens` 配置但无珍宝阁 `gem_slot_count()/gem_slot_max()` 口径，需产品确认「复用 wp10 槽位模型」「不设槽位拦截」或「新增统一宝石背包上限」。
- 英雄帖是否已有产出路径：已核对 `wp13` 跨服争霸 / 竞猜 / 神赐奖励、`treasure_types#56` 映射与现有 seed，仓内无内置 `hero_token` 产出行；本期按非目标不新增获取玩法，由 LiveOps 通过 `POST /api/v1/admin/grant` 发放 `{ type:'CURRENCY', currencyId:'hero_token', amount:n }` 补足（已记录于 `apps/server/src/services/hero-treasure.ts`）。
- `quality` 与图标：`ChestRoomUI.cs:170` 使用 `ui_icon_baoshi{id%4+1}`，`js-next` 宝石图标可沿用 wp10 宝石资源映射。

---

## 八、实施步骤与门禁

1. 先核对 `craft_match` / 英雄帖钱包 / 宝石槽位三处现有实现并写入本单补充；再写 shared 公式 + schema 单测。
2. 落 DB 迁移 → service + routes → 前端面板/入口 → 产出核对。
3. 门禁：`packages/shared` / `apps/server` / `apps/client` 逐包 `typecheck` 与 `vitest run`（`--maxWorkers=16` 串行）。
