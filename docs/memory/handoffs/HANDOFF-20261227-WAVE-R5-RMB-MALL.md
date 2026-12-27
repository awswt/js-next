# HANDOFF — Wave R5（阶段 5）RMB 直购礼包配置框架交付记录（2026-12-27）

> 对应 [`FULL-GAMEPLAY-PARITY-DIFF-REPORT-20261225.md`](../../FULL-GAMEPLAY-PARITY-DIFF-REPORT-20261225.md) 阶段 5 / 附录 B 第 3 项「RMB 直购礼包配置框架」。
> 工作树 `E:\google\workspace\js\worktrees\wave-r5`，分支 `feat/wave-r5-mall-release`（基线 `main c4c9c82`），本地提交 `5bd23f1`（RMB 礼包框架）、`30dee76`（至尊任务 id=6）、`cc1286b`（主角星灵科技与 army_stars 天赋表），**尚未审计、合并或推送**。未触碰 `r4-art` 所在主仓库工作树，也未改动 `models/heroes/`、`raw_assets/` 等美术资源。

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

1. 阶段 3 转入的数据与长尾治理：14 全量武将表 448 将同名去重清洗（12 组手写种子撞车 + 8 组占位/脏数据，需带存量存档映射迁移）；31/32 地宫与洞天协议深度（地宫 3D 回放、12 条原版协议、洞天时间加速/突发事件）；07–12 养成长尾（橙宝石摘除、法宝降级返还）。（13 主角星宿扣费 + 760 行 `army_stars` 天赋表已在 `cc1286b` 交付，见 §6；17 至尊任务 `id=6` 映射已在 `30dee76` 交付，见 §5。）
2. 性能与发版门禁：主城/战场 DrawCall ≤ 80；超大前端面板拆分；Chrome 110 WebView 内存/CSS 检查；评估退役 `models/heroes/`（397 文件 172.41 MB）；无缓存全量门禁（typecheck / vitest `--maxWorkers=2` / build 串行）；Release APK + MuMu 12 全链路验收；清理已合并分支并打 `v1.0.0-ts` tag。
3. 本分支尚待独立审计、合入 `main` 并推送；合入时可将本文件与报告条目标记为 `main <merge-sha>`。

## 5. 追加交付：至尊任务 `id=6` 武将奖励映射（`30dee76`，报告阶段 5 第 17 项）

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

## 6. 追加交付：主角星灵科技修为扣费与 `army_stars` 760 行完整天赋表（`cc1286b`，报告阶段 5 第 13 项）

### 原版依据与口径

- 反编译 `StarTechUI.cs` `cs_upgrade_startech`（opcode 514）→ `SCStarTechUpgrade {level, practice}`，`practice` 为扣费后的修为余额；`Character.cs` `NextStarTechPractice = star_tech+1` 行的 `require_practice`，`scanStarTech` 以 `star_tech >= id` 判定已点亮。对应我方 `star_techs` 行 `value = id/2`（1..196），「星灵科技 Lv.N」取节点 `id`（2..392，即形态解锁表的 `unlock.level` 70/84/98）。
- `star_techs` 196 行消耗：`value=1` 为 5；`value=35`（id 70）累计 3705，解锁形态 1002；`value=42`（id 84）累计 5000，解锁 1003；`value=49`（id 98）累计 6365，解锁 1004；全表累计 51200。战技节点 `value` → 技能：1→2188、14→2147、21→2148、63→2194、77→2195、91→2196、112→2197、126→2198、140→2199、161→2175、175→2176、189→2200。
- 反编译 `GeniusUI.cs` `cs_army_star_up`（opcode 862）→ `SCArmyStarUp {operate, practice, divine_soul}` 为扣费后余额；门槛 `level >= relevel.reqlevel`、`practice >= relevel.practice`、`divine_soul >= relevel.divine_soul`。`army_stars` 760 行 = 4 形态（2002/2004/2006/2008）各 190 行（`value` 1..190，按 `army_star_starts.start_id/max_id` 2..380 / 382..760 / 762..1140 / 1142..1520 分块）；每形态消耗合计 4,950,000，`value=1` 为 2000，`value=21` 为 2800 且 `reqlevel=120`，`value=110` 为 10000 且 `divine_soul=2`、`reqlevel=180`，`value=190` 为 120000、`divine_soul=14`、`reqlevel=214`；`isall` 每形态 10 行（`value` 9,19,…,99）。
- `FormGeneral.cs` `apply_army_star`：仅 `i == 当前形态 || army_star.isall` 生效且 `type != 'skill'`；`spec_*` 走 `calc_spec_mod`。沿用 WP10 既有 `spec_*` 口径：`spec_attack/spec_spell` → 攻击固定值、`spec_defence` → 防御固定值、`spec_hp` → 生命固定值、`spec_strength` → 攻击百分比（`param/100`）、`spec_leadership` → 生命百分比、`spec_power` → 防御百分比、`spec_fixeddamage` → `dmgBonus`（`param/100`）、`spec_fixedprotection` → `dmgReduction`（上限 0.95）、`spec_heroic` → `critDamageBonus`（`param/100`）；`spec`、`spec_resilience` 忽略。星灵科技 `army_type` 节点作为形态解锁门槛、`skill` 节点授予战技、其余 `spec_*` 仍按原累计汇总口径计入 `starTech` 加成。

### 行为

- 数据：`data/tables/seed/main-hero-progression.json` 追加 `armyStarStarts`（4 行）与 `armyStars`（760 行），逐行镜像 `battle-parity.json`；`MainHeroProgressionConfigSchema` 增加两字段及 `MainHeroArmyStarStartSchema` / `MainHeroArmyStarRowSchema`。
- 迁移：`player_main_hero_currencies` 新增 `star_tech_level integer NOT NULL DEFAULT 0`（`schema.sqlite.ts` / `schema.pg.ts`，Drizzle `0026_wave_r5_main_hero_star_tech_level.sql`、`drizzle-pg/0024_...sql` 及 journal）；`mainHeroRepo.upsertCurrencies(playerId, practice, divineSoul, updatedAt, starTechLevel?)` 第 5 参可选，旧 4 参调用保持原 `star_tech_level`。
- 星灵科技（`packages/shared/src/formulas/main-hero-star-progression.ts`、`apps/server/src/services/main-hero-star-progression.ts`、`main-hero.ts`、`routes/main-hero.ts`）：`starTechLevel` 记录最高已点亮节点 `id`（0,2,…,392），初始 0；`GET /api/v1/main-hero/forms` 的 `progression` 返回 `practice`（修为余额）、`starTechLevel`、`starTechValue`（已参悟节点数）、`starTechNextName`、`starTechNextRequirePractice` 等；新 `POST /api/v1/main-hero/star-tech/upgrade` 在事务内锁定玩家 → 取下一节点 → 校验修为（不足 `400 INSUFFICIENT_RESOURCES`「修为不足：需要 X，当前仅有 Y」）→ 扣减修为并写入 `star_tech_level = 节点 id` → 重新同步解锁（形态 / 战技）→ 返回 `MainHeroStarTechUpgradeResponse`（`level/value/nodeId/nodeName/nodeValue/cost/currencies/starTech/newlyUnlockedFormIds/newlyUnlockedSkillIds`）；全部点亮后 `409 CONFLICT`「星灵科技已全部点亮（196/196）」；实时对决中 `409 CONFLICT`。神魂不受星灵科技影响。
- 形态解锁（`packages/shared/src/formulas/main-hero-forms.ts`、`calcMainHeroFormUnlockProgress`）：`starTechLevel >= unlock.level` 即解锁（1002/1003/1004 对应 Lv.70/84/98），不再看主公等级或累计修为；`unlockProgress = min(1, starTechLevel / unlock.level)`，`previewUnlocked = owned || progress >= talentPagePreviewThreshold(0.75)`；`collectStarTechGrantedSkillIds(rows, starTechLevel)` 收敛已点亮节点的 `skill` 奖励。
- 天赋页（`packages/shared/src/formulas/main-hero-talents.ts`、`apps/server/src/services/main-hero-talents.ts`）：`stars`（0..190）复用 `player_main_hero_talents.stars` 表示已激活行数；下一星取 `value = stars + 1` 行，`cost = { practice: row.practice, divineSoul: row.divine_soul ?? 0 }`，`reqlevel` 不满足 → `400 PREREQUISITE_NOT_MET`「主公等级不足：需要 Lv.X，当前 Lv.Y，无法继续星阶突破」；修为 / 神魂不足分别 `INSUFFICIENT_RESOURCES`；满 190 星 `409 CONFLICT`「该形态天赋已达满星（190/190）」；未拥有形态 `PREREQUISITE_NOT_MET`「尚未解锁该英雄形态，无法进行天赋升星」。`GET /api/v1/main-hero/talents` 返回四形态 `pages`（`stars/tier/starInTier/nextCost/bonuses/unlockProgress/previewUnlocked/requiredLevel/requiredPractice`）与 `totalBonuses`（当前形态全部行 + 四形态全部 `isall` 行的共鸣），`loadMainHeroTalentBonuses` 同口径叠加星灵科技汇总加成后进入 `player-modifiers`。
- 战斗属性（`apps/server/src/domain/player-modifiers.ts`）：主角行除固定 `hpFlat/atkFlat/defFlat/spdFlat` 与百分比外，新增 `dmgBonus` 累加、`dmgReduction` 累加并夹 0.95、`critDamageBonus` 累加。
- 客户端（`apps/client/src/net/http.ts` `mainHeroApi.upgradeStarTech`；`MainHeroFormSection.tsx`）：形态页新增「星灵科技」卡片（`main-hero-star-tech-level`：`Lv.N · 已参悟 x/196`；下一节点名称与修为消耗；`main-hero-star-tech-btn`「参悟星灵」，未同步 / 无下一节点 / 修为不足时禁用），成功后 toast「星灵节点「X」已点亮」并刷新形态与天赋；天赋详情补充固定值与 `dmgBonus/dmgReduction/critDamageBonus` 展示，总加成标题改为「当前生效总加成（当前形态 + 四形态共鸣）」。

### 文件与验证

- 改动：`data/tables/seed/main-hero-progression.json`；`packages/shared/src/schemas/{main-hero-star-progression.schema.ts,api.schema.ts}`、`packages/shared/src/formulas/{main-hero-star-progression.ts,main-hero-forms.ts,main-hero-talents.ts}`；`apps/server/src/db/{schema.sqlite.ts,schema.pg.ts,repositories.ts}`、`apps/server/drizzle/0026_wave_r5_main_hero_star_tech_level.sql`、`apps/server/drizzle-pg/0024_wave_r5_main_hero_star_tech_level.sql`（含两份 journal）、`apps/server/src/{domain/player-modifiers.ts,routes/main-hero.ts,services/main-hero.ts,services/main-hero-star-progression.ts,services/main-hero-talents.ts}`；`apps/client/src/net/http.ts`、`apps/client/src/ui/panels/hero/MainHeroFormSection.tsx`。
- 测试：新增 `apps/server/src/__tests__/wave-r5-main-hero-star-tech.test.ts`（4 项：760 行配表/公式与 `isall` 共鸣、星灵等级解锁/预览 0.75 边界、49 次参悟全流程与非法/满级分支、天赋等级/神魂门槛与四形态独立结算）；改写 `apps/server/src/__tests__/main-hero-forms.test.ts`（初始修为余额 200、星灵科技逐级扣费解锁 1002 与战技 2190、修为不足与重复升级、天赋升级不改变 `starTechLevel`）与 `apps/server/src/__tests__/sprint5-talents-vip.test.ts`（`army_stars` 成本 2000/星、固定值加成与余额不足）。
- 验证（全绿）：`@js/shared`、`@js/server`、`@js/client` typecheck 通过；`@js/shared build`、`@js/server build`、`@js/client build` 通过（客户端仅有既有 chunk 体积警告）；server vitest `--maxWorkers=2`：`wave-r5-main-hero-star-tech` 4/4、`main-hero-forms` 9/9、`sprint5-talents-vip` 2/2、`campaign-parity` 3/3、`wp15-social` 10/10、`wave-r3-closure` 3/3；client：`p9-sprint4-main-hero.test.tsx` 2/2；`@js/shared` 全量 suite 33 文件通过 / 1 跳过（306 passed / 7 skipped）。
- 未执行：完整串行全量门禁、浏览器 / MuMu 12 实机验收（留待阶段收尾）。
