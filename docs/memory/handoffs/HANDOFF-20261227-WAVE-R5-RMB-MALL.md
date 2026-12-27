# HANDOFF — Wave R5（阶段 5）RMB 直购礼包配置框架交付记录（2026-12-27）

> 对应 [`FULL-GAMEPLAY-PARITY-DIFF-REPORT-20261225.md`](../../FULL-GAMEPLAY-PARITY-DIFF-REPORT-20261225.md) 阶段 5 / 附录 B 第 3 项「RMB 直购礼包配置框架」。
> 工作树 `E:\google\workspace\js\worktrees\wave-r5`，分支 `feat/wave-r5-mall-release`（基线 `main c4c9c82`），本地提交 `0a81eb5`（RMB 礼包框架）、`ed94961`（至尊任务 id=6），**尚未审计、合并或推送**。未触碰 `r4-art` 所在主仓库工作树，也未改动 `models/heroes/`、`raw_assets/` 等美术资源。

## 1. 交付摘要

| 项 | 状态 | 说明 |
| --- | --- | --- |
| 礼包价格币种扩展 | ✅ 完成 | `MALL_GOOD_PRICE_CURRENCIES` 在 `gold/copper/spirit/friendship` 基础上新增 `rmb`（单位：分，`600 = ¥6.00`），仅用于玩家商城礼包配置与购买响应；钱包/特权卡仍使用原 `MALL_CURRENCY_TYPES`。 |
| 直购下单（支付订单） | ✅ 完成 | 支付商品类型新增 `mall_good`；`POST /api/v1/payments/orders` 以服务端配置的礼包 `price` 为权威金额，客户端传入金额不参与计价；按玩家 + `idempotencyKey` 幂等，同一礼包存在待支付订单时复用。 |
| 下单前校验 | ✅ 完成 | 礼包存在且为 `rmb` 售卖 → 活动开关 `playerMallEnabled` → 上架时段 → 主公等级 → 本周期限购（日/周/终身），失败码沿用 `SHOP_ITEM_UNAVAILABLE` / `PREREQUISITE_NOT_MET` / `SHOP_LIMIT_REACHED` / `FORBIDDEN`。 |
| 回调履约发奖 | ✅ 完成 | `POST /api/v1/payments/callback/fulfill` 的 `mall_good` 分支在支付订单履约事务内锁定玩家、复核限购、发奖并写入 `player_mall_purchases`（`requestId = pay:<orderId>`），回调响应 `effects.mallGoodPurchased: true`；重复回调保持幂等；履约失败整事务回滚，订单保持待支付，不丢钱不丢奖。 |
| fail-closed 开关 | ✅ 完成 | 下单入口沿用 `assertPaymentChannelEnabled(ctx)`，`PAYMENT_CHANNELS_ENABLED` 默认 `false` 时返回 `403 PAYMENT_CHANNEL_DISABLED` 且不产生订单；未新增任何支付渠道或绕过开关的充值路径。 |
| 游戏内货币购买隔离 | ✅ 完成 | `POST /api/v1/mall/buy` 对 `rmb` 礼包返回 `VALIDATION_ERROR`（「该礼包为人民币直购，请通过支付订单购买」），不会走钱包扣费；游戏内货币礼包行为不变。 |
| 客户端展示 | ✅ 完成 | `mall-v2`（`WanbaoMallPanel` / `MallFeaturedView` / `mall-v2-shared.ts`）与旧 `mall` 面板（`PlayerMallPanel` / `MallGoodsTab` / `mall-shared.ts`）统一 `formatMallPrice`：`rmb` 显示 `¥6.00 直购`，数量固定 1 份，确认按钮为「生成支付订单」/「直购订单已创建」；服务端不可购时（含支付通道关闭）继续展示奖励预览并置灰按钮与原因文案。 |
| 运营后台配置 | ✅ 完成 | `apps/admin` 的 `MallGoodsEditor` 售价货币下拉新增「人民币（¥，单位：分）」，`rmb` 售价输入提示单位换算；`PRODUCT_KIND_LABELS` 增加 `mall_good: 商城礼包`；特权卡编辑器不变。 |

## 2. 关键文件

- `packages/shared/src/schemas/p10-player-mall.schema.ts`：`MALL_GOOD_PRICE_CURRENCIES` / `MallGoodPriceCurrencySchema`，`MallGoodConfigSchema.priceCurrency`、`MallBuyResponseSchema.priceCurrency`。
- `packages/shared/src/schemas/p97-payment-events.schema.ts`：`P97_PAYMENT_PRODUCT_KINDS` 新增 `mall_good`；`PaymentFulfillCallbackResponseSchema.effects.mallGoodPurchased`。
- `apps/server/src/services/p10-player-mall.ts`：导出 `isGoodInWindow`、`readMallGoodQuotaInTx`、`settleMallGoodPurchaseInTx`；`getMallOverview` 对 `rmb` 礼包在支付关闭时给出 `PAYMENT_DISABLED_REASON`；`buyMallGood` 拒绝 `rmb`。
- `apps/server/src/services/p97-monetization-events.ts`：`resolveP97PaymentSku` / `createP97PaymentOrder` / `fulfillP97PaymentOrder` 新增 `mall_good` 分支。
- `apps/client/src/ui/panels/mall-v2/{mall-v2-shared.ts,MallFeaturedView.tsx,WanbaoMallPanel.tsx}`、`apps/client/src/ui/panels/mall/{mall-shared.ts,MallGoodsTab.tsx,PlayerMallPanel.tsx}`。
- `apps/admin/src/lib/types.ts`、`apps/admin/src/pages/ops-editors/MallGoodsEditor.tsx`。
- 测试：`apps/server/src/__tests__/p10-player-mall-rmb.test.ts`（3 项）、`apps/client/src/__tests__/p10-player-mall-rmb-ui.test.tsx`（4 项）。

## 3. 验证记录

- 类型检查：`pnpm --filter @js/shared typecheck`、`@js/server`、`@js/client`、`@js/admin` 均通过。
- 构建：`@js/shared build`、`@js/server build`、`@js/admin build`、`@js/client build` 均通过（客户端仅有既有 chunk 体积警告）。
- 服务端定向回归（`vitest run --maxWorkers=2`）：`p10-player-mall-rmb` 3/3、`p10-player-mall` 4/4、`p97-monetization-events.e2e` 5/5、`p10-ops-admin` 2/2、`p97-payment-channels` 9/9。
- 客户端定向回归：`p10-player-mall-rmb-ui` 4/4、`p10-player-mall-ui` 4/4、`wave-d-mall-light-ux` 7/7。
- 新增服务端测试覆盖：支付开启时直购下单 → 幂等重放 → 未支付不发奖 → 回调发奖与账本落库 → 重复回调幂等 → 限购上限拦截 → 新订单被限购拒绝；支付关闭时 overview 原因、下单 403 且订单表 0 行、`mall/buy` 拒绝；`playerMallEnabled=false` 时下单 403。
- 未执行：完整串行全量测试门禁、浏览器 / MuMu 12 真机目击验收（留待阶段收尾）。

## 4. 阶段 5 剩余项（未在本分支完成）

1. 阶段 3 转入的数据与长尾治理：14 全量武将表 448 将同名去重清洗（12 组手写种子撞车 + 8 组占位/脏数据，需带存量存档映射迁移）；31/32 地宫与洞天协议深度（地宫 3D 回放、12 条原版协议、洞天时间加速/突发事件）；07–12 养成长尾（橙宝石摘除、法宝降级返还）；13 主角星宿扣费 + 760 行 `army_stars` 天赋表。（17 至尊任务 `id=6` 映射已在 `ed94961` 交付，见 §5。）
2. 性能与发版门禁：主城/战场 DrawCall ≤ 80；超大前端面板拆分；Chrome 110 WebView 内存/CSS 检查；评估退役 `models/heroes/`（397 文件 172.41 MB）；无缓存全量门禁（typecheck / vitest `--maxWorkers=2` / build 串行）；Release APK + MuMu 12 全链路验收；清理已合并分支并打 `v1.0.0-ts` tag。
3. 本分支尚待独立审计、合入 `main` 并推送；合入时可将本文件与报告条目标记为 `main <merge-sha>`。

## 5. 追加交付：至尊任务 `id=6` 武将奖励映射（`ed94961`，报告阶段 5 第 17 项）

### 原表与反编译依据

- `premium_quests#6`：`{award_param: 422, award_amount: 2, need_treasure: 39, need_amount: 12000, desc: 41254, friendship: 20, gold_cost: 3200}`，原表**无 `award_treasure`**（`premium_quest_news#16` 同款 `award_param: 468, award_amount: 2`，无 `award_treasure`）。
- 反编译 `PremiumUI.cs` `cs_mingyue_quest` / `sc_mingyue_quest_gold`：`treasure.make((byte)premium_quest.award_treasure, premium_quest.award_param, premium_quest.award_amount)`；`award_treasure != 0` 走 `BattleResultUI`，否则 `SpecialGetUI.ShowSPGet_General((uint)treasure.param[0])`——缺省 `award_treasure` 按 `0 = general`（`treasure_types#0` `table_name: general_template`）读取，`param0` 是武将模板 id。
- `general_templates` 中不存在 id 422 / 468（400–999 为空档）；全表扫 `id == 422` 只命中 `army_templates#422`（孙尚香），而 `general_templates#3003`（孙尚香 GOD）`idarmy_template == 422` → `422 → general_templates#3003` → `hero_gen_3003`。
- `premium_quest_news#16` 的 `award_param: 468` 在所有 `general_templates` / `army_templates` 均无对应行，保持既有显式空处理（不捏造奖励；`unappliedRewards` 为空）。

### 行为

- `apps/server/src/services/hero-systems.ts`：新增 `PREMIUM_GENERAL_AWARDS`（`422 → { templateId: 3003, label: '孙尚香' }`）与 `PremiumGeneralAward`；`analyzePremiumReward` 返回 `generals[]`（`award_treasure` 缺省/0 且 `award_param` 命中映射、`award_amount > 0`），`describePremiumQuestText` 显示 `武将 孙尚香 ×2`（不再是 `额外奖励 #422 ×2`）。
- 新 `grantPremiumGeneralAward`：未拥有 → `unlockGeneralTemplate` 解锁 `hero_gen_3003`，`award_amount = 2` 的第 2 份折算 `1` 个碎片（`repos.p5.fragments.add(playerId, templateId, amount - 1, now)`），reward 记 `{ type: 'CURRENCY', currencyId: 'hero:hero_gen_3003', currencyLabel: '孙尚香', amount: 1 }`；已拥有 → 全部份数转碎片，`{ currencyId: 'hero_fragment:hero_gen_3003', currencyLabel: '孙尚香碎片', amount }`。
- 至尊任务领取（`premium_quests` 100006）与精彩活动领取（`premium_quest_news`）均走该发奖；`unlockedHeroTemplateId` 随领取回传，末章橙将解锁顺序不变。
- `apps/client/src/ui/panels/wp9/Wp9HeroGrowthSections.tsx`：`unlockedHeroTemplateId` 的 toast 文案优先取本次 `hero:` 奖励的 `currencyLabel`（`解锁武将 孙尚香`），避免误显示至尊链默认橙将名（赵子龙）。

### 文件与验证

- 改动：`apps/server/src/services/hero-systems.ts`、`apps/server/src/__tests__/p97-wp21-creation-quests.e2e.test.ts`、`apps/client/src/ui/panels/wp9/Wp9HeroGrowthSections.tsx`。
- 测试更新：`p97-wp21-creation-quests.e2e.test.ts` step3 断言改为 `unappliedRewards: []`、`unlockedHeroTemplateId: 'hero_gen_3003'`、`hero:hero_gen_3003` reward、`ownedGeneralIds` 含 3003、`rewardText` 含 `武将 孙尚香 ×2` 且不含 `额外奖励 #422`；新增「已拥有孙尚香时两份全转碎片」用例。
- 验证（全绿）：`@js/server typecheck`、`@js/client typecheck`；server `p97-wp21-creation-quests.e2e.test.ts` 3/3、`wp9-hero-systems.e2e.test.ts` 3/3；client `p97-wp21-ui.test.tsx` + `wp9-ui.test.tsx` 9/9（均 `--maxWorkers=2`）。
- 未执行：完整全量门禁、浏览器 / MuMu 12 实机验收（留待阶段收尾）。
