# PARITY-F03 · 强袭商店（`assault_shop_items` 4,653 行 / `AssaultShopUI` / `cs_assault_shop_buy`）落地任务单

- **来源**：`audit/bugs/2026-12-30-special-old-gameplay-activity-parity-gap-audit.md` §F-03（P0）
- **基线**：`js-next` `main` HEAD `4287106`（已含 `feat/backlog-v2-parity-closure`）
- **建议分支**：`feat/parity-f03-assault-shop`（独立 worktree；只改 `wp13` 强袭相关文件 + 共享 schema，不碰 `wp13-guild-nation.ts` 国战/军团分支）
- **原版查证真源**：`js-origin`（`origin_query.py table assault_shop_items --all-fields/--rows/--group-by idassault_shop`、`sem ui AssaultShopUI`、`proto` 0x71B）
- **预估改动面**：wp13 种子复用 + 共享 schema、双栈迁移（新增兑换记录表）、`services/wp13-guild-nation.ts` 强袭段、`routes/wp13-guild-nation.ts`、`Wp13AssaultSection.tsx`、测试

---

## 一、目标与范围

补齐强袭（要塞征伐）玩法的积分兑换出口：按原版 `assault_shop_items`（73 组，共 4,653 行；含 1 条字段完整的 `id=0` 行，需核对后决定保留/稳定映射，不得盲目删除）按**当前期数 `idassault_shop`** 过滤展示商品（单组行数不一，如 group 27 为 55 行，按实际分组返回），消耗**可消费强袭积分**购买，支持单买 / 批量 10 连（`cs_assault_shop_buy(itemid, count)`）、`purchase_limit` 限购（按强袭赛季窗口重置）、`req_level` 等级门槛。

**不在本单范围**：不修改强袭战斗、买体力、买双倍、复活、刷新、结算等既有链路（`wp13-guild-nation.ts:3723-4430` 附近）；不重做 `wp13` 其他商店（团战商店 `/wp13/teamfight/shop/buy` 已有）。

---

## 二、原版真源与规则（observed）

### 2.1 表 `assault_shop_items`（device 4,653 / apk 2,032，两版不同）

字段（`--all-fields` 已核对）：

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| `id` | uint/T 主键 | 商品 id |
| `idassault_shop` | uint/T | 商店分组；device 共 **73 组**（组内 91~99 件），推测为强袭赛季/期数分组（旧客户端无直接读取，属服务端按当前 `assault_setting` 过滤的口径，`inferred`） |
| `treasure_type` | int/Z | 奖励类型（`treasure_types` 逻辑 id；如 36=法宝、60=符石、54=特殊宝石） |
| `param0` / `param1` | int/Z | 奖励参数 0 / 数量参数 |
| `cost_assault_score` | uint/T | 消耗强袭积分 |
| `req_level` | int/Z | 购买等级门槛（旧客户端未见判断，推测服务端校验，`inferred`） |
| `quality` | uint/T | 品质分组（客户端按品质分 tab，`AssaultShopUI.cs:206-260`） |
| `purchase_limit` | int/Z | 限购次数；`0` 表示不限购（`AssaultShopUI.cs:236-243`） |

样例（`--rows --limit 4`）：
- `{"id":1, "idassault_shop":1, "treasure_type":36, "param0":36, "param1":1, "cost_assault_score":150000, "req_level":10, "quality":5, "purchase_limit":1}`
- `{"id":2, "idassault_shop":1, "param0":3003, "param1":1, "cost_assault_score":90000, "req_level":10, "quality":4, "purchase_limit":1}`（`treasure_type` 缺省=0=将领，`param0=3003` 武将模板）
- `{"id":3, "idassault_shop":1, "treasure_type":36, "param0":35, "param1":1, "cost_assault_score":50000, "req_level":10, "quality":4, "purchase_limit":1}`
- 另有一条 `idassault_shop=27`、`treasure_type=60,param0=81,param1=1,cost_assault_score=2000,quality=1`（缺 `id` 缺省=0 行需核对，禁止直接当真实商品 id）

### 2.2 客户端行为（`AssaultShopUI.cs`）

- 商品按 `quality` 分 tab 分页展示（3 列/页，`AssaultShopUI.cs:206-260`），显示图标、名称、`param[1]`、强袭积分图标 + `cost_assault_score`。
- 点击兑换：`cs_assault_shop_buy(item.id, 1u)`（`:221`）；子窗口另有「兑换 1 个 / 批量兑换 10 个」：`cs_assault_shop_buy(m_buyid, 1u)` / `(m_buyid, 10u)`（`:279-283`）；发送 `CSUAssaultShopBuy_0x71B`（端口 1819=0x71B，`AssaultShopUI.cs:389-397`）。
- 限购状态：`Global.character_.assaultShopPurchasedItems[item.id]` 记录 `{timestamp, got}`；若 `assault_setting.start_time <= timestamp <= assault_setting.end_time + 86400` 且 `got >= purchase_limit`（且 `purchase_limit != 0`）显示「已兑换」（`:236-243`）。即限购按 `assault_setting` 时间窗（强袭赛季）重置。
- 限购角标：`purchase_limit != 0` 显示角标（`:240-243`）。
- `texts#21069`「× {0}」用于数量标签。

### 2.3 未证实边界

- `idassault_shop` 73 组已证实由服务端筛选后经登录包 `SCPlayerInfo_0x10.assaultshop`（`Assembly-CSharp-firstpass/Database/AssaultShop.cs:12-25`）下发**当前单期**商品列表给客户端（因此 `AssaultShopUI.cs:206-214` 才无需再按 `idassault_shop` 过滤）；新版**严禁**将 73 期全部 4,653 行混在一个商店售卖，必须按当期 `idassault_shop`（赛季轮换或配置指定）过滤；实测存在 1 条 `id=0` 行（`idassault_shop=27`，`{treasure_type:60, param0:81, param1:1, cost_assault_score:2000, quality:1, req_level:0, purchase_limit:0}`），字段完整且更可能是旧表首行/默认主键，**不得盲目按 `id=0` 删除**，需核对商品有效性并用 `(idassault_shop, id)` 复合键或内部稳定 ID 承接。
- **强袭积分架构隔离（必须）**：当前 `apps/server/src/services/wp13-guild-nation.ts:3669,3951,4365` 直接用强袭 profile 的 `score` 判定 `newScore >= assaultScoreTarget(unlockedLevel)`（据点解锁/通关条件）。商店扣分**不得**直接扣减该累计 `score`，否则买完商品会导致据点进度倒退；必须在 DB 拆分「累计强袭积分（解锁据点）」与「可消费强袭积分（商店扣除）」。
- `req_level` 校验位置与错误文案（服务端常见：等级不足拒绝）。
- `treasure_type=0` 缺省时按「将领」发 `param0` 模板（与 `_Treasure.make` 规则一致）；`param0=3003` 已核对为 `general_templates` 孙尚香（旧表），映射到 `js-next` `hero_gen_3003` 时需走既有 `hero-dedupe-map` 规则。
- `purchase_limit` 的按窗重置基准时间（`assault_setting.start_time/end_time` 的来源与当前 wp13 强袭赛季 key 的对应关系）。

---

## 三、当前 js-next 现状（observed）

- `data/tables/seed/wp13-guild-nation.json` 已含 `tables.assault_shop_items`（4,653 行），但运行时 0 引用（`git grep` 仅 `scripts/extract/build-wp13-guild.py`）。
- `apps/server/src/services/wp13-guild-nation.ts` 仅用 `assault_stronghold_levels` / `assault_stronghold_monster_rates` / `assault_stronghold_monsters` 实现强袭（`getAssaultState:3723`、`battleAssault:3735`、`buyAssaultStamina:4094`、`buyAssaultDouble:4154`、`reviveAssaultHero:4212` 等）；无 shop 相关函数。
- `apps/server/src/routes/wp13-guild-nation.ts:288-322` 仅注册 `state / battle / buy-stamina / buy-double / revive / refresh / finish / claim`，无商店路由。
- 客户端 `apps/client/src/ui/panels/wp13/Wp13AssaultSection.tsx` 无商店页签/入口。
- `apps/server/src/services/wp13-guild-nation.ts` 中强袭积分字段的现有存储/货币名（如 `assault_score`）需在开工时检索 `p9_wp13_assault_*` 相关 schema 确认（`apps/server/src/db/wp13-assault-runtime.schema.ts`）。

---

## 四、落地方案

### 4.1 数据 / Schema

- seed：直接复用 `wp13-guild-nation.json` 的 `assault_shop_items`；在 `packages/shared/src/schemas/wp13-guild-nation.schema.ts` 为 `assault_shop_items` 补显式 Zod 数组 schema（length 4653）与字段类型（如尚未约束）。
- 新增共享公式 `packages/shared/src/formulas/wp13-assault-shop.ts`：
  - `resolveAssaultShopItems(rows, { assaultShopId?, currentLevel, currentScore })`：过滤当前赛季组（待拍板）、`req_level <= level`、按 `quality` 分组；
  - `resolveAssaultShopBuy(rows, itemId, count, gotInWindow, score)`：校验 `count ∈ {1,10}`（对齐客户端 `1u/10u`，其它数量拒绝）、`purchase_limit==0 || got + count <= purchase_limit`、`score >= cost_assault_score * count`；返回 `{ item, totalCost, newGot }`；
  - 奖励映射：`treasure_type` + `param0/param1` → `Reward`（复用 `wp10`/`rewards.ts` 的 `treasure_type` 映射；`treasure_type=0` 走将领模板 `hero_gen_{param0}` 发将或重复转碎片，规则复用既有 `grantPremiumGeneralAward`/重复武将转碎片实现，不自造碎片数）。

### 4.2 数据库（双栈）

新增迁移（SQLite `apps/server/drizzle/00XX_*.sql` / PG `apps/server/drizzle-pg/00XX_*.sql`，按开工最新号顺延）+ `wp13-assault-runtime.schema.ts` 扩展：

- 强袭 profile 扩列：`shop_score`（可消费强袭积分，强袭战斗/结算加分时同步递增 `score` 与 `shop_score`，商店购买仅扣 `shop_score`，绝不回退用于据点解锁的累计 `score`）；存量迁移初始化 `shop_score = score`。
- `p9_wp13_assault_shop_purchases`：
  - `id` PK（uuid）、`player_id`、`item_id` int、`assault_shop_id` int、`window_key` text（强袭赛季/`assault_setting` 窗口 key，决定限购重置）、`count` int、`cost` int、`created_at` bigint；
  - 唯一索引/查询索引 `(player_id, item_id, window_key)` 便于累计 `got`；
  - 若 `purchase_limit=0` 也可写记录用于审计（或仅写 consume ledger）。
- 可选：直接在玩家强袭状态表存 `shop_got_json`（但赛季窗口切换需清理，推荐独立表 + `window_key`）。

### 4.3 服务端（`services/wp13-guild-nation.ts` + `routes/wp13-guild-nation.ts`）

1. `getAssaultShopState(ctx, playerId)`：
   - 读取玩家等级、强袭积分（当前账户余额或强袭 profile 内积分，先核对现有字段）、当前 `window_key`；
   - 计算每件商品 `{ id, quality, treasureType, param0, param1, costAssaultScore, reqLevel, purchaseLimit, bought, remaining, affordable, locked }`（按 `quality` 分组输出 + 顶部 `windowKey/windowEndsAt`）；
   - 响应可从 `/wp13/assault/state` 合并返回，也提供独立 `GET /wp13/assault/shop`（推荐独立端点，减少主状态体积）。
2. `buyAssaultShopItem(ctx, playerId, { itemId, count })`：
   - 事务内锁玩家状态（复用现有强袭锁/`player-locks` 约定），按 `resolveAssaultShopBuy` 校验（商品存在、`req_level`、余量、`purchase_limit`、积分足够）；
   - 扣强袭积分、写购买记录（`got += count`）、发奖（`grantRewards`/统一发奖函数；将领走库存/重复转碎片）、写审计/流水（如现有 `p97_consume_ledger` 只记元宝类则**不得**写入非元宝消耗，按项目既有 `spendKind` 过滤规则处理）；
   - 返回最新 state（或 `{ operate:'OK', cost, rewards, shop }`）；
   - 幂等：请求携带 `requestId` 或依赖唯一键防并发重复扣分。
3. 路由：
   - `GET /wp13/assault/shop`（authGuard）
   - `POST /wp13/assault/shop/buy`（authGuard；Zod：`{ itemId: int>0, count: 1|10, requestId?: string }`）
4. 建议在强袭响应或商店响应带上 `assaultScore` 余额，前端可即时刷新；与既有 `buyAssaultStamina` / `buyAssaultDouble` 的扣分货币保持一致（若强袭积分不是玩家钱包而是 profile 字段，统一从 profile 扣）。

### 4.4 前端（`apps/client/src/ui/panels/wp13/Wp13AssaultSection.tsx`）

- 新增「强袭商店」tab/区块：按 `quality` 分页网格（复刻原版 3 列分页可简化为响应式网格），卡片展示图标、名称、数量 `×param1`、`cost_assault_score`、`remaining/purchaseLimit`（`purchase_limit=0` 显示∞/不限购）、「已兑换」遮罩；按钮「兑换」与「批量×10」；不足等级/积分/限购置灰并提示。
- API 客户端在 `apps/client/src/net/wp13-api.ts`（或现有 wp13 api 文件）增加 `assaultShop()` / `assaultShopBuy()`。

---

## 五、接口契约（建议）

```ts
// GET /wp13/assault/shop
{
  windowKey: string;
  windowEndsAt: number | null;
  assaultScore: number;
  groups: Array<{
    quality: number;
    items: Array<{
      id: number; treasureType: number; param0: number; param1: number;
      costAssaultScore: number; reqLevel: number; purchaseLimit: number;
      bought: number; remaining: number | null;
      affordable: boolean; levelLocked: boolean; soldOut: boolean;
      rewardPreview: Reward;
    }>;
  }>;
}

// POST /wp13/assault/shop/buy  body: { itemId, count: 1|10, requestId }
// 200: { operate: 'OK', itemId, count, cost, rewards: Reward[], assaultScore, remaining }
```

---

## 六、验收标准（字面值反锚定）

1. `/wp13/assault/shop` 仅返回**当前期 `idassault_shop`** 的商品（单组行数按实际分组返回，如 group 27 为 55 行；严禁返回全表 4,653 件），`groups` 按 `quality` 分组；若当期包含 group 27 的 `id=0` 行，按拍板结果保留且以复合键返回（不得因 `id=0` 崩溃或静默过滤）；在 `idassault_shop=1` 下对 `id=1` 断言 `{ treasure_type:36, param0:36, param1:1, cost_assault_score:150000, req_level:10, quality:5, purchase_limit:1 }`、`id=3` 断言 `{ cost_assault_score:50000, quality:4, purchase_limit:1 }`（附 `// ref: js-origin device/assault_shop_items.json id=1/3`）。
2. 购买 `id=1`：可消费积分 `shop_score >= 150000`、玩家等级 ≥10 时可买 1 次，且购买后**累计 `score` 与已解锁据点等级不变**；再次购买返回限购拒绝；`count=10` 对 `purchase_limit=1` 商品被拒绝；积分不足返回 `INSUFFICIENT_RESOURCES` 且不扣分。
3. `count=10` 对 `purchase_limit=0` 商品成功扣 10 倍积分、发 10 倍奖励；非法 `count`（如 2/3）返回 `VALIDATION_ERROR`。
4. 赛季窗口切换（`window_key` 变更）后限购重置（新窗口可再买 1 次）。
5. 并发两请求同时购买同一限购商品：仅一笔成功、积分只扣一次（SQLite/PG 双栈并发测试）。
6. 前端测试：品质 tab 切换、按钮禁用态（等级不足 / 积分不足 / 已售罄）、兑换成功 toast 与余额刷新。
7. 三包串行门禁全绿、反锚定符合 `docs/AGENTS.md` §5.7。

---

## 七、待拍板 / 风险

- 当前开放的 `idassault_shop` 选取策略（已证实现有原版由服务端下发单期，**禁止**展示全表 4,653 行）：
  - 方案 A（推荐）：按强袭赛季序号轮换 `idassault_shop`（或运营配置指定当期 `idassault_shop`，默认取最新一期或第 1 期；若含 `id=0` 行按上文核对结论处理，不得盲目剔除）；
  - 方案 B：如产品希望多期自选，也必须做显式赛季切页而非平铺 73 期重复限购商品。
- `req_level` 的错误码/提示文案（可用现成等级不足文案）。
- 奖励中 `param0=3003` 的旧武将模板在当前 `heroes.json` 去重后的真实 id（使用既有 `hero-dedupe-map`）。

---

## 八、实施步骤与门禁

1. 先核对 `AssaultShop` 领域类（`origin_query.py sem search AssaultShop`）与 `assault_setting` 来源，补齐 §7 拍板。
2. 先写 shared 公式 + 单测（字面断言 4 条原表行），再写 DB 迁移 + service + routes + 前端。
3. 门禁：`packages/shared` / `apps/server` / `apps/client` 逐包 `typecheck` 与 `vitest run`（`--maxWorkers=16` 串行）。
