# HANDOFF · WP23 玩家商城、支付通道与 CDK 专项核对

- **日期 / 执行者 / 审阅者**：2026-12-24 / Antigravity / 待独立审计确认
- **分支 / 基线**：`main` / `4ee183c`
- **当前状态**：`开发自检通过（待审计）`

## 1. 逐项核对矩阵（源码实证）

| 核对项 | 核心文件与行号 | 结论 | 说明 |
| --- | --- | --- | --- |
| 常规/神秘/兑换/VIP 每日商店入参与价格权威性 | `apps/server/src/routes/shop.ts` L74–L92；`apps/server/src/services/wp7-shops.ts` L1–L10, L230–L350 | 通过 | 路由仅接收 `shopType` 与 `Wp7BuyRequestSchema`（`offerId`/`quantity`/`costOptionIndex`/`requestId`），全部价格与货币类型由服务端查表决定并在 `withTransaction` 内先锁玩家行再扣费发奖。 |
| 神秘商店刷新、特殊日与并发防重 | `apps/server/src/routes/shop.ts` L94–L106；`apps/server/src/services/wp7-shops.ts` L780+ | 通过 | 均要求 `requestId` 幂等键，受 `MYSTERY_DAILY_REFRESH_LIMIT` 约束。 |
| 招财 / 战魂兑换 / 天神赐宝 / 仓库扩容 / 回购 | `apps/server/src/routes/shop.ts` L108–L164 | 通过 | 全部挂 `requireAuthAndUnlock(ctx, 'shop')` 与 Zod 严格校验；回购支持 `GET/POST /shop/back` 与 `BUYBACK_EXPIRED` / `BUYBACK_ALREADY_PURCHASED` 状态码。 |
| 限时商店波次与防超买 | `apps/server/src/services/p97-limited-shops.ts` L76–L101, L355–L460 | 通过 | 波次完全基于 `ctx.now()` 与 `event_window_overrides`；循环排期基于 `firstWaveStartSeconds`/`lastWaveEndSeconds` 自动回绕；购买在事务内通过 `(playerId, shopLimitId, itemId)` 与 `requestId` 双重防重并记入消费账本。 |
| 支付通道 fail-closed 与回调密钥限流 | `apps/server/src/routes/p97-payment.ts` L28–L118 | 通过 | `PAYMENT_CALLBACK_SECRET` 缺失即返回 `403 FORBIDDEN`；使用 `timingSafeEqual` + 10 分钟 10 次失败限流。 |
| CDK 兑换安全与防重放 | `apps/server/src/services/cdk.ts` L36–L359 | 通过 | 数据库仅存 HMAC-SHA256 哈希与脱敏码，禁止通过模板 ID 直领；强查库校验 `users.isGuest === false`；大小写归一化（`normalizeCdkCode`）；账号维度限流（5 次/10 分钟）；支持 `requestId` 幂等重放。 |
| 客户端 `ShopPanel.tsx` 防连点与禁用态 | `apps/client/src/ui/panels/ShopPanel.tsx` L121–L281, L329, L428–L464, L624 | 通过 | 具备全局 `busyKey` 锁（`if (busyKey !== null) return`），购买/刷新/招财/扩容/限时购/关闭按钮均绑定禁用态与处理中文案。 |

## 2. 发现的改进建议（不阻塞 WP23，已纳入后续 WP）

1. **Admin 鉴权与限流重复**：`admin-vip.ts` 与 `p97-event-admin.ts` 各复制了一份 `adminAuthFailureBuckets` 与 `safeKeyEquals`（将在 **WP24** 统一抽离为 `lib/admin-auth.ts`）。
2. **错误码缺口**：`API_ERROR_CODES` 尚无 `ACCOUNT_BANNED`（将在 **WP25** 补齐并映射到 HTTP `403`）。
3. **限时商店与玩家商城边界**：当前 `ShopPanel.tsx` 偏游戏内玩法坊市（常规/神秘/兑换/回购/招财），独立商业化中心（充值/礼包/周卡月卡/VIP 流水/砸金蛋/冠名）将在 **WP30** 原生横屏重构直嵌。
4. **CDK 尚未生效错误码**：`cdk.ts` 中 `now < startsAt` 当前抛 `CDK_INVALID`（提示“尚未生效”并计入失败限流），可维持现状防止探测未来活动码。

## 3. 已实测通过

- `pnpm -C js-next --filter @js/server exec vitest run src/__tests__/wp7-shops-economy.test.ts src/__tests__/p97-limited-shops.test.ts src/__tests__/cdk-vip.test.ts src/__tests__/p97-payment-channels.test.ts`：PASS（4 test files, **28 passed**, 0 skipped, 8.84s）

## 4. 未验证 / 跳过项

- MuMu 12（WebView 110）真实触控点击验证归入 **WP27**。
- 真实法币支付通道（`PAYMENT_CHANNELS_ENABLED=true`）当前按安全红线保持关闭。

## 5. 接手者下一步

1. 推进 **WP24**：新建 `apps/server/src/lib/admin-auth.ts`，重构 `admin-vip.ts` 与 `p97-event-admin.ts`。
2. 推进 **WP25**：新增 `0021_p10_ops_admin.sql` / `0019_p10_ops_admin.sql` 与运维后台完整 API。
