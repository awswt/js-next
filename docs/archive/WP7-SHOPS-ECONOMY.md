# Phase 9.5 WP7 · 多商店体系 + 招财/战魂兑换 + 天神赐宝 + 回购/仓库/VIP 权益

> 数据源（只读）：`raw_assets/_decoded_tables.pkl`；输出：`data/tables/seed/wp7-shops-economy.json`（27 张原版表，idempotent 提取）。
> 契约：`packages/shared/src/schemas/wp7-shops-economy.schema.ts` + `packages/shared/src/formulas/wp7-economy.ts`。
> 服务端：`apps/server/src/services/wp7-shops.ts`、`apps/server/src/routes/shop.ts`、`apps/server/src/db/wp7-repositories.ts`。
> 客户端：`apps/client/src/ui/panels/ShopPanel.tsx`、`apps/client/src/net/wp7-shop-api.ts`。

## 数据提取

```powershell
E:\google\workspace\js\.venv\Scripts\python.exe -X utf8 tools/extractor/extract_wp7_shops_economy.py
```

覆盖表：`shops(105)`、`simple_shop_items(6)`、`special_item_shops(1)`、`mystery_shop_item_templates(112)`、
`mystery_shop_special_days(42)`、`mystery_shop_special_item_templates(168)`、`exchange_shops(56)`、
`exchange_shop_item_lefts(68)`、`exchange_shop_item_rights(56)`、`vip_daily_shops(38)`、
`practice_money_exchanges(460)`、`practice_exchanges(51)`、`practice_exchange_golds(10)`、`god_yields(48)`、
`god_bonuss(5)`、`depot_slots(10)`、`buy_templates(56)`、`high_stone_buy_templates(6)`、
`buy_challenge_gold_costs(20)`、`buy_general_slot_costs(6)`、`buy_patrol_slots(4)`、
`vip_templates(11)`、`vip_daily_gifts(21)`、`vip_level_patchs(10)`、`vip_rewards_news(40)`、`vip_rewardss(29)`、
`treasure_types(100)`（映射字典）。

## 数据库（SQLite + PostgreSQL 双端迁移）

- SQLite：`apps/server/drizzle/0006_p9_5_wp7_shops_economy.sql`
- PostgreSQL：`apps/server/drizzle-pg/0004_p9_5_wp7_shops_economy.sql`
- 表：`wp7_player_currencies`、`wp7_shop_purchases`（`request_id` 幂等账本 + `result_json` 重放快照）、
  `wp7_daily_counters`（购买限额 / 招财 / 战魂兑换 / 天神赐宝每日计数）、`wp7_mystery_shop_state`、
  `wp7_buyback`、`wp7_god_collects`、`wp7_depot`。VIP 礼包领取沿用既有 `vip_claims`。

## 接口（均在 `/api/v1`，`requireAuthAndUnlock(ctx, 'shop')`）

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| GET | `/shop/:shopType` | 商店目录：`market` / `simple` / `diamond` / `mystery` / `exchange` / `special` / `vip_daily` |
| POST | `/shop/:shopType/buy` | 购买（`offerId`、`quantity`、`optionIndex`、`auto`、`requestId`），同 `requestId` 幂等重放 |
| POST | `/shop/mystery/refresh` | 神秘商店刷新（每日 5 次，seed 来自 `ctx.nextSeed()` 并持久化） |
| POST | `/shop/mystery/special-day` | 开启下一个/指定 `dayOffset` 特殊日限定池（3 件） |
| GET / POST | `/shop/back` | 回购列表 / 按折价窗口回购（出售动作由 `sellFromInventory` 自动登记） |
| GET / POST | `/exchange/wealth` | 招财状态 / 金币→铜钱（每日 VIP `changegold_times` 次，seed 确定性暴击） |
| GET / POST | `/exchange/practice` | 战魂兑换目录 / 铜钱・经验・金币三种模式换战魂 |
| GET / POST | `/god-collect` | 天神赐宝状态 / 领取铭石（Lv.26 开放，每日 VIP `godharvest_times` 次） |
| GET / POST | `/depot`, `/depot/expand` | 仓库格位 / 金币扩容（`depot_slots` 10 档，每档 +5 格） |
| GET | `/vip/privileges` | `vip_templates` 11 档特权、`vip_rewards_news` / `vip_rewardss` / `vip_daily_gifts` / `vip_level_patchs` 映射（无充值来源） |

既有 `/vip/me`、`/vip/claim-level`、`/vip/claim-daily`（P9 Sprint 5）保持不变。

## 关键规则与假设

- 原版 `treasure_types` → 重制版奖励映射见 `WP7_TREASURE_SPECS`；未映射的模板类型（装备/护符/宝石/符文/法宝/封神位及 100+ 旧类型）
  在目录中显式 `available=false` 并给出原因，购买返回 `SHOP_ITEM_UNAVAILABLE`，不会伪造发放。
- `market` 分类 = `shops` 中 category 1/2 与无 category 行；`diamond` = category 101/102/103（支付类型 61 金钻）。
- 战魂兑换：`practice_money_exchanges` 按“不超过当前等级的最高档 + 第 N 次（每日 1..20）”消耗铜钱；
  `practice_exchanges` 解释为同一档位可用 `exp`（经验）或 `practice_gold`（金币）换取 `practice` 战魂；
  `practice_exchange_golds` 作为金币档位表透出并对应每日 10 次上限。
- 招财：固定 50 金币 → 基础 100,000 铜钱；`changegold_mode=2`（VIP6+）提升暴击率 20%→35%、暴击倍率 ×2→×3。
- 回购：卖出道具返 40% 原价，24 小时内可按 60% 原价回购。
- 新增错误码：`SHOP_ITEM_UNAVAILABLE`、`SHOP_LIMIT_REACHED`、`SHOP_REFRESH_LIMIT_REACHED`、`BUYBACK_EXPIRED`、`BUYBACK_ALREADY_PURCHASED`。

## 尚未接入（Gaps）

- 原版宝石 / 护符 / 符文 / 神器 / 装备模板与重制版 P7 实例模板的映射；`market` 与 `special` 商品因此暂不可购。
- 100+ 宝藏类型（`exchange` 右栏 102/108/120/122/126、`vip_daily` 的 20/60/138 等）尚未解码，对应商品标注不可用。
- `buy_templates` / `high_stone_buy_templates` / `buy_challenge_gold_costs` / `buy_general_slot_costs` / `buy_patrol_slots`
  仅完成提取与契约校验，尚未接购买路由（对应体力/铭石/竞技次数/武将位/巡逻位系统）。
- `god_bonuss` 5 档加成仅透出为 `bonusTiers`，领奖暂按 `god_yields` 基础产量结算。
- VIP 专属法宝 `CSGetVipArtifact`、`vip_level_patchs` 各补丁项的逐一服务端生效（当前透出数据与已接的招财/天神/VIP 商店/神秘 VIP 区间硬锁）。
