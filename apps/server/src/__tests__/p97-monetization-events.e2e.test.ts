import { afterEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import {
  AuthResponseSchema,
  P97ActionResponseSchema,
  P97LiveOpsStateResponseSchema,
  PAYMENT_CHANNEL_DISABLED_CODE,
  PaymentOrderIntentSchema,
} from '@js/shared';
import { buildApp } from '../app.js';
import { p97MonetizationEventsRoutes } from '../routes/p97-monetization-events.js';
import { createCdkCode } from '../services/cdk.js';
import { recordPlayerConsume } from '../services/p97-monetization-events.js';

const TEST_JWT_SECRET = 'p97-wp18-monetization-e2e-secret-0123456789';
const ADMIN_KEY = 'p97-wp18-admin-key';
const openApps: FastifyInstance[] = [];

interface TestEnv {
  app: FastifyInstance;
  getNow: () => number;
  setNow: (value: number) => void;
}

async function createTestApp(enabled: boolean): Promise<TestEnv> {
  let now = Date.UTC(2026, 11, 23, 8, 0, 0);
  let seed = 900;
  const app = await buildApp({
    logger: false,
    databaseUrl: ':memory:',
    jwtSecret: TEST_JWT_SECRET,
    jwtTtlSec: 30 * 86_400,
    now: () => now,
    seedGenerator: () => {
      seed += 1;
      return seed;
    },
    authRateLimit: false,
    gmAccount: false,
    redisUrl: null,
    paymentChannelsEnabled: enabled,
  });
  if (!app.hasRoute({ method: 'GET', url: '/api/v1/events/liveops/state' })) {
    await app.register(p97MonetizationEventsRoutes, { prefix: '/api/v1' });
  }
  openApps.push(app);
  return {
    app,
    getNow: () => now,
    setNow: (value: number) => {
      now = value;
    },
  };
}

afterEach(async () => {
  delete process.env.ADMIN_CONSOLE_KEY;
  delete process.env.PAYMENT_CALLBACK_SECRET;
  while (openApps.length > 0) {
    const app = openApps.pop();
    if (app) await app.close();
  }
});

async function createGuest(app: FastifyInstance): Promise<{ token: string; playerId: string }> {
  const response = await app.inject({ method: 'POST', url: '/api/v1/auth/guest', payload: {} });
  expect(response.statusCode, response.body).toBe(201);
  const parsed = AuthResponseSchema.parse(response.json());
  return { token: parsed.token, playerId: parsed.playerId };
}

function headers(token: string): Record<string, string> {
  return { authorization: `Bearer ${token}` };
}

async function execute(
  app: FastifyInstance,
  sql: string,
  args: Array<string | number | null> = [],
): Promise<void> {
  await app.context.db.client.execute({ sql, args });
}

describe('P9.7 WP18 商业化活动全集 E2E', () => {
  it('默认支付关闭：完整预览可读、付费入口 403、免费游戏内活动可领且防重', async () => {
    const { app } = await createTestApp(false);
    const guest = await createGuest(app);

    const stateRes = await app.inject({
      method: 'GET',
      url: '/api/v1/events/liveops/state',
      headers: headers(guest.token),
    });
    expect(stateRes.statusCode, stateRes.body).toBe(200);
    const state = P97LiveOpsStateResponseSchema.parse(stateRes.json());
    expect(state.paymentChannelsEnabled).toBe(false);
    expect(state.paymentDisabledReason).toContain('付费通道暂未开放');
    expect(state.windows).toHaveLength(10);
    expect(state.offers.length).toBeGreaterThan(120);
    expect(state.funds).toHaveLength(2);
    expect(state.giftBags).toHaveLength(5);
    expect(state.rechargeChests).toHaveLength(6);
    expect(state.consumeRanks).toHaveLength(6);
    expect(state.consumeLottery.chances).toHaveLength(8);
    expect(state.costTimes).toHaveLength(6);
    expect(state.costTimes.reduce((sum, wave) => sum + wave.tiers.length, 0)).toBe(108);
    expect(state.groupon).toHaveLength(7);
    expect(state.groupon.reduce((sum, pool) => sum + pool.tiers.length, 0)).toBe(40);
    expect(state.spGeneral.chances).toHaveLength(4);
    expect(state.lottery.chances).toHaveLength(4);
    expect(state.funds.find((fund) => fund.id === 1)).toMatchObject({
      purchased: false,
      activationAvailable: false,
    });
    expect(state.packgeneral).toMatchObject({
      purchased: false,
      purchaseAvailable: false,
      generalTemplateId: 'hero_gen_1284',
      generalName: '刑天',
    });
    expect(state.packgeneral.unavailableReason).toContain('元宝不足');

    const lowVipGift = await app.inject({
      method: 'POST',
      url: '/api/v1/events/liveops/gift-bags/2/purchase',
      headers: headers(guest.token),
      payload: { requestId: 'gift-bag-low-vip-1' },
    });
    expect(lowVipGift.statusCode).toBe(400);
    expect(lowVipGift.json().code).toBe('PREREQUISITE_NOT_MET');

    await execute(app, 'UPDATE players SET vip_growth = 50000 WHERE id = ?', [
      guest.playerId,
    ]);
    const buyGift = await app.inject({
      method: 'POST',
      url: '/api/v1/events/liveops/gift-bags/2/purchase',
      headers: headers(guest.token),
      payload: { requestId: 'gift-bag-disabled-2' },
    });
    expect(buyGift.statusCode).toBe(403);
    expect(buyGift.json()).toMatchObject({
      code: 'PAYMENT_CHANNEL_DISABLED',
      message: '付费通道暂未开放，当前仅支持活动预览与免费/元宝/CDK 参与',
    });

    const activateFund = await app.inject({
      method: 'POST',
      url: '/api/v1/events/liveops/funds/1/activate',
      headers: headers(guest.token),
      payload: { requestId: 'fund-disabled-1' },
    });
    expect(activateFund.statusCode).toBe(403);
    expect(activateFund.json().code).toBe('PAYMENT_CHANNEL_DISABLED');

    const template = state.offers.find(
      (entry) => entry.eventKey === 'gift_template' && entry.periodKey === 'account:3',
    );
    expect(template).toBeDefined();
    expect(template).toMatchObject({
      eligible: false,
      claimable: false,
    });
    expect(template?.reason).toContain('官方 CDK');
    const directTemplateClaim = await app.inject({
      method: 'POST',
      url: '/api/v1/events/liveops/gift-templates/3/claim',
      headers: headers(guest.token),
      payload: {},
    });
    expect(directTemplateClaim.statusCode).toBe(404);
    const wrongTemplateClaim = await app.inject({
      method: 'POST',
      url: '/api/v1/events/liveops/gift-templates/999/claim',
      headers: headers(guest.token),
      payload: {},
    });
    expect(wrongTemplateClaim.statusCode).toBe(404);

    const registered = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/register',
      payload: { username: 'p97_cdk_secure', password: 'Passw0rd!234', name: '兑换测试' },
    });
    expect(registered.statusCode, registered.body).toBe(201);
    const cdkAuth = AuthResponseSchema.parse(registered.json());
    const cdkCode = 'P97-CDK-SECURE-0001';
    await createCdkCode(app.context.db, app.context.jwtSecret, {
      code: cdkCode,
      batchId: 'p97_security',
      rewards: [{ type: 'GOLD', amount: 7 }],
      maxRedemptions: 1,
      now: app.context.now(),
    });
    const redeemed = await app.inject({
      method: 'POST',
      url: '/api/v1/cdk/redeem',
      headers: headers(cdkAuth.token),
      payload: { code: cdkCode, requestId: 'cdk-redeem-0001' },
    });
    expect(redeemed.statusCode, redeemed.body).toBe(200);
    const redeemDuplicate = await app.inject({
      method: 'POST',
      url: '/api/v1/cdk/redeem',
      headers: headers(cdkAuth.token),
      payload: { code: cdkCode, requestId: 'cdk-redeem-0002' },
    });
    expect(redeemDuplicate.statusCode).toBe(409);
    expect(redeemDuplicate.json().code).toBe('CDK_ALREADY_REDEEMED');
    const afterRedeemDirectClaim = await app.inject({
      method: 'POST',
      url: '/api/v1/events/liveops/gift-templates/3/claim',
      headers: headers(cdkAuth.token),
      payload: {},
    });
    expect(afterRedeemDirectClaim.statusCode).toBe(404);
  });

  it('GM mock-credit 幂等入账、窗口覆盖实时生效，并解锁首充/首单领奖链路', async () => {
    process.env.ADMIN_CONSOLE_KEY = ADMIN_KEY;
    const { app } = await createTestApp(false);
    const guest = await createGuest(app);
    await execute(app, 'UPDATE players SET level = 10 WHERE id = ?', [guest.playerId]);

    const creditPayload = {
      playerId: guest.playerId,
      amountCents: 2000,
      productKind: 'direct_recharge',
      productRefId: 'mock-first',
      idempotencyKey: 'mock-credit-0001',
    };
    const credit = await app.inject({
      method: 'POST',
      url: '/api/v1/admin/events/mock-credit',
      headers: { 'x-admin-key': ADMIN_KEY },
      payload: creditPayload,
    });
    expect(credit.statusCode, credit.body).toBe(201);
    const repeated = await app.inject({
      method: 'POST',
      url: '/api/v1/admin/events/mock-credit',
      headers: { 'x-admin-key': ADMIN_KEY },
      payload: creditPayload,
    });
    expect(repeated.statusCode, repeated.body).toBe(200);
    expect(repeated.json().idempotent).toBe(true);

    const before = P97LiveOpsStateResponseSchema.parse(
      (
        await app.inject({
          method: 'GET',
          url: '/api/v1/events/liveops/state',
          headers: headers(guest.token),
        })
      ).json(),
    );
    expect(before.wallet).toMatchObject({ rechargeCents: 2000, rechargeCount: 1 });
    expect(before.funds.find((fund) => fund.id === 1)?.activationAvailable).toBe(false);
    expect(
      before.offers.find(
        (entry) =>
          entry.eventKey === 'first_recharge' &&
          entry.periodKey === 'account:news' &&
          entry.slotKey === 'tier:1',
      )?.claimable,
    ).toBe(true);

    const firstOrder = await app.inject({
      method: 'POST',
      url: '/api/v1/events/liveops/first-order/claim',
      headers: headers(guest.token),
      payload: {},
    });
    expect(firstOrder.statusCode, firstOrder.body).toBe(200);
    expect(P97ActionResponseSchema.parse(firstOrder.json()).rawRewards).toHaveLength(8);

    const rechargeChest = await app.inject({
      method: 'POST',
      url: '/api/v1/events/liveops/recharge-activity/claim',
      headers: headers(guest.token),
      payload: { chestId: 2 },
    });
    expect(rechargeChest.statusCode, rechargeChest.body).toBe(200);
    const rechargeChestDup = await app.inject({
      method: 'POST',
      url: '/api/v1/events/liveops/recharge-activity/claim',
      headers: headers(guest.token),
      payload: { chestId: 2 },
    });
    expect(rechargeChestDup.statusCode).toBe(409);

    const insufficientFundCredit = await app.inject({
      method: 'POST',
      url: '/api/v1/admin/events/mock-credit',
      headers: { 'x-admin-key': ADMIN_KEY },
      payload: {
        playerId: guest.playerId,
        amountCents: 1000,
        productKind: 'growth_fund',
        productRefId: '1',
        idempotencyKey: 'mock-fund-credit-insufficient-0001',
      },
    });
    expect(insufficientFundCredit.statusCode, insufficientFundCredit.body).toBe(201);
    const blockedActivate = await app.inject({
      method: 'POST',
      url: '/api/v1/events/liveops/funds/1/activate',
      headers: headers(guest.token),
      payload: { requestId: 'fund-activate-insufficient-1' },
    });
    expect(blockedActivate.statusCode).toBe(403);
    expect(blockedActivate.json().code).toBe(PAYMENT_CHANNEL_DISABLED_CODE);

    const fundCredit = await app.inject({
      method: 'POST',
      url: '/api/v1/admin/events/mock-credit',
      headers: { 'x-admin-key': ADMIN_KEY },
      payload: {
        playerId: guest.playerId,
        amountCents: 19000,
        productKind: 'growth_fund',
        productRefId: '1',
        idempotencyKey: 'mock-fund-credit-0001',
      },
    });
    expect(fundCredit.statusCode, fundCredit.body).toBe(201);
    const fundReady = P97LiveOpsStateResponseSchema.parse(
      (
        await app.inject({
          method: 'GET',
          url: '/api/v1/events/liveops/state',
          headers: headers(guest.token),
        })
      ).json(),
    );
    expect(fundReady.paymentChannelsEnabled).toBe(false);
    expect(fundReady.funds.find((fund) => fund.id === 1)).toMatchObject({
      purchased: false,
      activationAvailable: true,
    });
    expect(fundReady.funds.find((fund) => fund.id === 1)?.activationReason).toContain(
      'GM 测试额度',
    );
    expect(fundReady.funds.find((fund) => fund.id === 2)?.activationAvailable).toBe(false);
    const activateMockFund = await app.inject({
      method: 'POST',
      url: '/api/v1/events/liveops/funds/1/activate',
      headers: headers(guest.token),
      payload: { requestId: 'mock-fund-activate-0001' },
    });
    expect(activateMockFund.statusCode, activateMockFund.body).toBe(200);
    const fundActivated = P97LiveOpsStateResponseSchema.parse(
      (
        await app.inject({
          method: 'GET',
          url: '/api/v1/events/liveops/state',
          headers: headers(guest.token),
        })
      ).json(),
    );
    expect(fundActivated.funds.find((fund) => fund.id === 1)?.purchased).toBe(true);

    const override = await app.inject({
      method: 'POST',
      url: '/api/v1/admin/events/windows/override',
      headers: { 'x-admin-key': ADMIN_KEY },
      payload: { eventKey: 'gift_bag', enabled: false },
    });
    expect(override.statusCode, override.body).toBe(200);
    const blockedByWindow = await app.inject({
      method: 'POST',
      url: '/api/v1/events/liveops/gift-bags/1/purchase',
      headers: headers(guest.token),
      payload: { requestId: 'gift-bag-window-closed-1' },
    });
    expect(blockedByWindow.statusCode).toBe(400);
    expect(blockedByWindow.json().code).toBe('EVENT_EXPIRED');
    const closedState = P97LiveOpsStateResponseSchema.parse(
      (
        await app.inject({
          method: 'GET',
          url: '/api/v1/events/liveops/state',
          headers: headers(guest.token),
        })
      ).json(),
    );
    expect(closedState.giftBags.find((bag) => bag.id === 1)).toMatchObject({
      purchaseAvailable: false,
      unavailableReason: '活动当前未开放',
    });

    const cleared = await app.inject({
      method: 'DELETE',
      url: '/api/v1/admin/events/windows/override/gift_bag',
      headers: { 'x-admin-key': ADMIN_KEY },
    });
    expect(cleared.statusCode, cleared.body).toBe(200);
    const afterClear = await app.inject({
      method: 'POST',
      url: '/api/v1/events/liveops/gift-bags/1/purchase',
      headers: headers(guest.token),
      payload: { requestId: 'gift-bag-window-open-1' },
    });
    expect(afterClear.statusCode, afterClear.body).toBe(200);
  });

  it('支付开启：服务端定价、待支付订单、受信回调履约与游戏内元宝礼包全链路', async () => {
    process.env.PAYMENT_CALLBACK_SECRET = ADMIN_KEY;
    const { app } = await createTestApp(true);
    const guest = await createGuest(app);
    await execute(
      app,
      'UPDATE players SET level = 10, vip_growth = 50000, gold = 50000 WHERE id = ?',
      [guest.playerId],
    );
    const callback = (orderId: string, secret = ADMIN_KEY) =>
      app.inject({
        method: 'POST',
        url: '/api/v1/payments/callback/fulfill',
        headers: { 'x-payment-callback-secret': secret },
        payload: { orderId },
      });
    const readState = async () =>
      P97LiveOpsStateResponseSchema.parse(
        (
          await app.inject({
            method: 'GET',
            url: '/api/v1/events/liveops/state',
            headers: headers(guest.token),
          })
        ).json(),
      );

    const orderRes = await app.inject({
      method: 'POST',
      url: '/api/v1/payments/orders',
      headers: headers(guest.token),
      payload: {
        productKind: 'direct_recharge',
        productRefId: 'pack_60',
        amountCents: 1,
        currency: 'CNY',
        idempotencyKey: 'real-order-0001',
      },
    });
    expect(orderRes.statusCode, orderRes.body).toBe(201);
    const order = PaymentOrderIntentSchema.parse(orderRes.json());
    expect(order).toMatchObject({
      status: 'pending',
      amountCents: 600,
      productKind: 'direct_recharge',
    });
    expect((await readState()).wallet.rechargeCount).toBe(0);

    const unauthorized = await callback(order.orderId, 'wrong-secret');
    expect(unauthorized.statusCode).toBe(401);
    expect((await readState()).wallet.rechargeCount).toBe(0);

    // 独立密钥边界：仅配置 ADMIN_CONSOLE_KEY 且未配置 PAYMENT_CALLBACK_SECRET 时，回调必须 fail-closed 403
    delete process.env.PAYMENT_CALLBACK_SECRET;
    process.env.ADMIN_CONSOLE_KEY = ADMIN_KEY;
    const adminKeyFallbackBlocked = await app.inject({
      method: 'POST',
      url: '/api/v1/payments/callback/fulfill',
      headers: { 'x-admin-key': ADMIN_KEY },
      payload: { orderId: order.orderId },
    });
    expect(adminKeyFallbackBlocked.statusCode).toBe(403);
    process.env.PAYMENT_CALLBACK_SECRET = ADMIN_KEY;

    const stateBeforeFulfill = await readState();
    const goldBeforeFulfill = stateBeforeFulfill.wallet.gold;
    const fulfilled = await callback(order.orderId);
    expect(fulfilled.statusCode, fulfilled.body).toBe(200);
    expect(fulfilled.json()).toMatchObject({
      order: { orderId: order.orderId, status: 'fulfilled' },
      idempotent: false,
      effects: { goldCredited: 60, vipGrowthCredited: 60 },
    });
    const fulfilledAgain = await callback(order.orderId);
    expect(fulfilledAgain.statusCode, fulfilledAgain.body).toBe(200);
    expect(fulfilledAgain.json()).toMatchObject({
      order: { orderId: order.orderId, status: 'fulfilled' },
      idempotent: true,
    });
    expect((await readState()).wallet).toMatchObject({
      gold: goldBeforeFulfill + 60,
      rechargeCents: 600,
      rechargeCount: 1,
    });
    const playerAfterRecharge = await app.context.db.client.execute({
      sql: 'SELECT gold, vip_growth FROM players WHERE id = ?',
      args: [guest.playerId],
    });
    expect(playerAfterRecharge.rows[0]).toMatchObject({
      gold: goldBeforeFulfill + 60,
      vip_growth: 50000 + 60,
    });

    const firstRecharge = await app.inject({
      method: 'POST',
      url: '/api/v1/events/liveops/first-recharge/claim',
      headers: headers(guest.token),
      payload: { tierId: 1, track: 'news' },
    });
    expect(firstRecharge.statusCode, firstRecharge.body).toBe(200);
    const firstRechargeDup = await app.inject({
      method: 'POST',
      url: '/api/v1/events/liveops/first-recharge/claim',
      headers: headers(guest.token),
      payload: { tierId: 1, track: 'news' },
    });
    expect(firstRechargeDup.statusCode).toBe(409);

    // ref: C-P0-1 device/first_recharge_award_news.json id=3 {treasure1_type:36, param0:26, param1:1, treasure2_type:-1, treasure2_param1:1, require_level:20}
    // treasure2_type=-1 为空奖励槽哨兵，领奖必须跳过而非抛 500 INTERNAL_ERROR。
    const levelUpRes = await app.inject({
      method: 'POST',
      url: '/api/v1/admin/grant',
      headers: { 'x-admin-key': ADMIN_KEY },
      payload: { playerId: guest.playerId, rewards: [{ type: 'PLAYER_EXP', amount: 5_000_000 }] },
    });
    expect(levelUpRes.statusCode, levelUpRes.body).toBe(200);
    const firstRechargeTier3 = await app.inject({
      method: 'POST',
      url: '/api/v1/events/liveops/first-recharge/claim',
      headers: headers(guest.token),
      payload: { tierId: 3, track: 'news' },
    });
    expect(firstRechargeTier3.statusCode, firstRechargeTier3.body).toBe(200);
    const tier3Body = P97ActionResponseSchema.parse(firstRechargeTier3.json());
    expect(tier3Body.rawRewards).toHaveLength(1);
    expect(tier3Body.rawRewards[0]).toMatchObject({ treasureType: 36, param0: 26, amount: 1 });

    const activate = await app.inject({
      method: 'POST',
      url: '/api/v1/events/liveops/funds/1/activate',
      headers: headers(guest.token),
      payload: { requestId: 'fund-buy-0001' },
    });
    expect(activate.statusCode, activate.body).toBe(200);
    const activateBody = P97ActionResponseSchema.parse(activate.json());
    expect(activateBody).toMatchObject({
      paymentStatus: 'pending',
      rawRewards: [],
    });
    expect(activateBody.paymentOrderId).toBeTruthy();
    const activateRetry = await app.inject({
      method: 'POST',
      url: '/api/v1/events/liveops/funds/1/activate',
      headers: headers(guest.token),
      payload: { requestId: 'fund-buy-retry-0002' },
    });
    expect(activateRetry.statusCode, activateRetry.body).toBe(200);
    expect(P97ActionResponseSchema.parse(activateRetry.json()).paymentOrderId).toBe(
      activateBody.paymentOrderId,
    );
    const fundPendingState = await readState();
    expect(fundPendingState.funds.find((fund) => fund.id === 1)).toMatchObject({
      purchased: false,
      paymentPending: true,
      activationAvailable: false,
    });
    const fundCallback = await callback(activateBody.paymentOrderId!);
    expect(fundCallback.statusCode, fundCallback.body).toBe(200);
    expect(fundCallback.json().effects).toMatchObject({ fundActivated: true });
    const fundActiveState = await readState();
    expect(fundActiveState.funds.find((fund) => fund.id === 1)).toMatchObject({
      purchased: true,
      paymentPending: false,
    });
    const fundDay = await app.inject({
      method: 'POST',
      url: '/api/v1/events/liveops/funds/1/claim',
      headers: headers(guest.token),
      payload: { day: 1 },
    });
    expect(fundDay.statusCode, fundDay.body).toBe(200);
    const fundDayDup = await app.inject({
      method: 'POST',
      url: '/api/v1/events/liveops/funds/1/claim',
      headers: headers(guest.token),
      payload: { day: 1 },
    });
    expect(fundDayDup.statusCode).toBe(409);

    const giftBag = await app.inject({
      method: 'POST',
      url: '/api/v1/events/liveops/gift-bags/2/purchase',
      headers: headers(guest.token),
      payload: { requestId: 'gift-buy-0001' },
    });
    expect(giftBag.statusCode, giftBag.body).toBe(200);
    const giftBody = P97ActionResponseSchema.parse(giftBag.json());
    expect(giftBody).toMatchObject({
      paymentStatus: 'pending',
      rawRewards: [],
    });
    expect(giftBody.paymentOrderId).toBeTruthy();
    const giftRetry = await app.inject({
      method: 'POST',
      url: '/api/v1/events/liveops/gift-bags/2/purchase',
      headers: headers(guest.token),
      payload: { requestId: 'gift-buy-retry-0002' },
    });
    expect(giftRetry.statusCode, giftRetry.body).toBe(200);
    expect(P97ActionResponseSchema.parse(giftRetry.json()).paymentOrderId).toBe(
      giftBody.paymentOrderId,
    );
    const giftPendingState = await readState();
    expect(giftPendingState.giftBags.find((bag) => bag.id === 2)).toMatchObject({
      purchased: false,
      paymentPending: true,
      purchaseAvailable: false,
    });
    const giftCallback = await callback(giftBody.paymentOrderId!);
    expect(giftCallback.statusCode, giftCallback.body).toBe(200);
    expect(giftCallback.json().effects).toMatchObject({ giftBagClaimed: true });
    const giftPurchasedState = await readState();
    expect(giftPurchasedState.giftBags.find((bag) => bag.id === 2)).toMatchObject({
      purchased: true,
      paymentPending: false,
    });
    const giftDuplicate = await app.inject({
      method: 'POST',
      url: '/api/v1/events/liveops/gift-bags/2/purchase',
      headers: headers(guest.token),
      payload: { requestId: 'gift-buy-0002' },
    });
    expect(giftDuplicate.statusCode).toBe(409);
    const packGeneral = await app.inject({
      method: 'POST',
      url: '/api/v1/events/liveops/packgeneral/buy',
      headers: headers(guest.token),
      payload: { requestId: 'pack-buy-0001' },
    });
    expect(packGeneral.statusCode, packGeneral.body).toBe(200);
    expect(P97ActionResponseSchema.parse(packGeneral.json()).paymentStatus).toBeUndefined();

    const heroRows = await app.context.db.client.execute({
      sql: "SELECT template_id FROM player_heroes WHERE player_id = ? AND template_id = 'hero_gen_1284'",
      args: [guest.playerId],
    });
    expect(heroRows.rows).toHaveLength(1);

    const state = P97LiveOpsStateResponseSchema.parse(
      (
        await app.inject({
          method: 'GET',
          url: '/api/v1/events/liveops/state',
          headers: headers(guest.token),
        })
      ).json(),
    );
    // ref: fund_templates.id=1 cost=1000→10000分; gift_bags.id=2 cost=500→5000分; pack_60=600分 → 15600分
    // gold: 50000 +60(pack_60) -10000(packgeneral_shops.id=1 price) +300(fund_returns.id=1 day1 元宝) = 40360
    expect(state.wallet).toMatchObject({
      rechargeCount: 3,
      rechargeCents: 15600,
      gold: 40360,
      periodConsumeUnits: 10000,
      periodConsumeCount: 1,
    });
    expect(state.giftBags.find((bag) => bag.id === 2)?.purchased).toBe(true);
    expect(state.funds.find((fund) => fund.id === 1)?.purchased).toBe(true);
    expect(state.packgeneral).toMatchObject({
      purchased: true,
      purchaseAvailable: false,
      generalTemplateId: 'hero_gen_1284',
      generalName: '刑天',
    });
    const consumeRows = await app.context.db.client.execute({
      sql: "SELECT amount, spend_kind, product_kind, idempotency_key FROM player_consume_ledger WHERE player_id = ?",
      args: [guest.playerId],
    });
    expect(consumeRows.rows).toEqual([
      expect.objectContaining({
        // ref: packgeneral_shops.id=1 price=10000
        amount: 10000,
        spend_kind: 'gold',
        product_kind: 'packgeneral',
        idempotency_key: 'packgeneral:1',
      }),
    ]);
  });

  it('消费回馈、团购全服进度、限时神将与皇彩抽奖均由服务端权威结算', async () => {
    const { app } = await createTestApp(false);
    const guest = await createGuest(app);
    await execute(
      app,
      'UPDATE players SET gold = 500000, vip_growth = 50000 WHERE id = ?',
      [guest.playerId],
    );

    await recordPlayerConsume(app.context, guest.playerId, {
      amount: 200,
      spendKind: 'gold',
      idempotencyKey: 'consume-ledger-0001',
    });
    const repeatedConsume = await recordPlayerConsume(app.context, guest.playerId, {
      amount: 200,
      spendKind: 'gold',
      idempotencyKey: 'consume-ledger-0001',
    });
    expect(repeatedConsume).toMatchObject({ amount: 0, total: 200, idempotent: true });
    const consumedState = P97LiveOpsStateResponseSchema.parse(
      (
        await app.inject({
          method: 'GET',
          url: '/api/v1/events/liveops/state',
          headers: headers(guest.token),
        })
      ).json(),
    );
    expect(consumedState.wallet).toMatchObject({
      periodConsumeUnits: 200,
      periodConsumeCount: 1,
      dayConsumeUnits: 200,
      dayConsumeCount: 1,
    });

    const consumeLottery = await app.inject({
      method: 'POST',
      url: '/api/v1/events/liveops/consume-lottery/draw',
      headers: headers(guest.token),
      payload: {},
    });
    expect(consumeLottery.statusCode, consumeLottery.body).toBe(200);
    expect(P97ActionResponseSchema.parse(consumeLottery.json()).rawRewards).toHaveLength(1);
    const consumeLotteryDup = await app.inject({
      method: 'POST',
      url: '/api/v1/events/liveops/consume-lottery/draw',
      headers: headers(guest.token),
      payload: {},
    });
    expect(consumeLotteryDup.statusCode).toBe(409);

    const costClaim = await app.inject({
      method: 'POST',
      url: '/api/v1/events/liveops/cost-times/claim',
      headers: headers(guest.token),
      payload: { tierId: 300 },
    });
    expect(costClaim.statusCode, costClaim.body).toBe(200);
    const costDup = await app.inject({
      method: 'POST',
      url: '/api/v1/events/liveops/cost-times/claim',
      headers: headers(guest.token),
      payload: { tierId: 300 },
    });
    expect(costDup.statusCode).toBe(409);

    const consumeClaim = await app.inject({
      method: 'POST',
      url: '/api/v1/events/liveops/consume-activity/claim',
      headers: headers(guest.token),
      payload: { tierId: 1 },
    });
    expect(consumeClaim.statusCode, consumeClaim.body).toBe(200);
    const consumeRewards = P97ActionResponseSchema.parse(consumeClaim.json()).rewards;
    expect(consumeRewards).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          type: 'CURRENCY',
          // ref: consume_activity_bonuss.id=1 (treasure_type=18, param1=2000) → 声望×2000
          currencyId: 'reputation',
          amount: 2000,
        }),
        expect.objectContaining({
          type: 'CURRENCY',
          // ref: consume_activity_bonuss.id=2 (treasure_type=60, param0=2, param1=1 → 符石×1)
          currencyId: 'instance:rune',
          amount: 1,
        }),
      ]),
    );
    const appliedRows = await app.context.db.client.execute({
      sql: "SELECT applied_rewards_json FROM player_event_tier_claims WHERE player_id = ? AND event_key = 'consume_activity'",
      args: [guest.playerId],
    });
    expect(JSON.parse((appliedRows.rows[0] as unknown as { applied_rewards_json: string }).applied_rewards_json))
      .toEqual(consumeRewards);

    // 校验 GET /state 不会产生 Write-on-GET 写入 groupon_pools
    const poolsBeforeJoin = await app.context.db.client.execute({
      sql: 'SELECT COUNT(*) AS count FROM groupon_pools',
      args: [],
    });
    expect(Number((poolsBeforeJoin.rows[0] as unknown as { count: number }).count)).toBe(0);

    // 校验团购参与必须消耗元宝，余额不足时拒绝免费刷池
    await execute(app, 'UPDATE players SET gold = 50 WHERE id = ?', [guest.playerId]);
    const joinInsufficient = await app.inject({
      method: 'POST',
      url: '/api/v1/events/liveops/groupon/join',
      headers: headers(guest.token),
      payload: { grouponType: 6 },
    });
    expect(joinInsufficient.statusCode).toBe(400);
    expect(joinInsufficient.json().code).toBe('INSUFFICIENT_RESOURCES');

    await execute(app, 'UPDATE players SET gold = 30000 WHERE id = ?', [guest.playerId]);
    // ref: groupon_new_templates.json groupon_type=6 各档 self_need_num 最大值为 1
    const join = await app.inject({
      method: 'POST',
      url: '/api/v1/events/liveops/groupon/join',
      headers: headers(guest.token),
      payload: { grouponType: 6 },
    });
    expect(join.statusCode, join.body).toBe(200);
    const grouponReady = P97LiveOpsStateResponseSchema.parse(
      (
        await app.inject({
          method: 'GET',
          url: '/api/v1/events/liveops/state',
          headers: headers(guest.token),
        })
      ).json(),
    ).groupon.find((pool) => pool.grouponType === 6);
    expect(grouponReady).toMatchObject({
      selfContribution: 1,
      maxContribution: 1,
      canJoin: false,
    });
    const joinAtLimit = await app.inject({
      method: 'POST',
      url: '/api/v1/events/liveops/groupon/join',
      headers: headers(guest.token),
      payload: { grouponType: 6 },
    });
    expect(joinAtLimit.statusCode).toBe(409);
    await execute(
      app,
      "UPDATE groupon_pools SET participant_count = 100 WHERE groupon_type = 6 AND period_key = 'month:2026-12'",
    );
    const grouponClaim = await app.inject({
      method: 'POST',
      url: '/api/v1/events/liveops/groupon/claim',
      headers: headers(guest.token),
      // ref: groupon_new_templates.json id=29（groupon_type=6, rank=1, need_num=5, self_need_num=1）
      payload: { grouponType: 6, tierId: 29 },
    });
    expect(grouponClaim.statusCode, grouponClaim.body).toBe(200);
    const grouponDup = await app.inject({
      method: 'POST',
      url: '/api/v1/events/liveops/groupon/claim',
      headers: headers(guest.token),
      payload: { grouponType: 6, tierId: 29 },
    });
    expect(grouponDup.statusCode).toBe(409);

    // 校验客户端不可指定 eventType 白嫖免费大奖
    const spClientSelectBlocked = await app.inject({
      method: 'POST',
      url: '/api/v1/events/liveops/sp-general/draw',
      headers: headers(guest.token),
      payload: { eventType: 1 },
    });
    expect(spClientSelectBlocked.statusCode).toBe(400);

    const spDraw = await app.inject({
      method: 'POST',
      url: '/api/v1/events/liveops/sp-general/draw',
      headers: headers(guest.token),
      payload: {},
    });
    expect(spDraw.statusCode, spDraw.body).toBe(200);
    const spDrawBody = P97ActionResponseSchema.parse(spDraw.json());
    expect([1, 2, 3]).toContain(spDrawBody.draw?.outcomeType);
    const spDrawDup = await app.inject({
      method: 'POST',
      url: '/api/v1/events/liveops/sp-general/draw',
      headers: headers(guest.token),
      payload: {},
    });
    expect(spDrawDup.statusCode).toBe(409);
    const spHero = await app.context.db.client.execute({
      sql: "SELECT COUNT(*) AS count FROM player_heroes WHERE player_id = ? AND template_id = 'hero_gen_84'",
      args: [guest.playerId],
    });
    expect(Number((spHero.rows[0] as unknown as { count: number }).count)).toBe(1);
    const afterSp = P97LiveOpsStateResponseSchema.parse(
      (
        await app.inject({
          method: 'GET',
          url: '/api/v1/events/liveops/state',
          headers: headers(guest.token),
        })
      ).json(),
    );
    expect(
      afterSp.spGeneral.chances.every((chance) => chance.claimed && !chance.claimable),
    ).toBe(true);

    // 校验皇彩抽奖同样禁止客户端指定 eventType；先补足珠宝余额以覆盖服务端随机命中付费档位
    await execute(
      app,
      `INSERT INTO wp7_player_currencies (player_id, currency, amount, updated_at)
       VALUES (?, 'jewel', 20000, ?)
       ON CONFLICT(player_id, currency) DO UPDATE SET amount = 20000, updated_at = excluded.updated_at`,
      [guest.playerId, app.context.now()],
    );
    const lotteryClientSelectBlocked = await app.inject({
      method: 'POST',
      url: '/api/v1/events/liveops/lottery/draw',
      headers: headers(guest.token),
      payload: { eventType: 1 },
    });
    expect(lotteryClientSelectBlocked.statusCode).toBe(400);

    const lottery = await app.inject({
      method: 'POST',
      url: '/api/v1/events/liveops/lottery/draw',
      headers: headers(guest.token),
      payload: {},
    });
    expect(lottery.statusCode, lottery.body).toBe(200);
    const lotteryBody = P97ActionResponseSchema.parse(lottery.json());
    expect([1, 2, 3]).toContain(lotteryBody.draw?.outcomeType);
    const lotteryDup = await app.inject({
      method: 'POST',
      url: '/api/v1/events/liveops/lottery/draw',
      headers: headers(guest.token),
      payload: {},
    });
    expect(lotteryDup.statusCode).toBe(409);
    // ref: lottery_event_settings.json id=1 (bonus_type=54 → 宝石实例, bonus_param1=43) → 43 个宝石实例
    expect(lotteryBody.rewards).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ type: 'CURRENCY', currencyId: 'instance:gem', amount: 43 }),
      ]),
    );
    const gems = await app.context.db.client.execute({
      sql: 'SELECT COUNT(*) AS count FROM p9_wp10_player_gems WHERE player_id = ?',
      args: [guest.playerId],
    });
    expect(Number((gems.rows[0] as unknown as { count: number }).count)).toBe(43);
    const afterLottery = P97LiveOpsStateResponseSchema.parse(
      (
        await app.inject({
          method: 'GET',
          url: '/api/v1/events/liveops/state',
          headers: headers(guest.token),
        })
      ).json(),
    );
    expect(
      afterLottery.lottery.chances.every((chance) => chance.claimed && !chance.claimable),
    ).toBe(true);
  });

  it('月/日周期切换后充值、消费与次数阈值从新周期重新计算', async () => {
    process.env.ADMIN_CONSOLE_KEY = ADMIN_KEY;
    const { app, getNow, setNow } = await createTestApp(false);
    const guest = await createGuest(app);

    await recordPlayerConsume(app.context, guest.playerId, {
      amount: 200,
      spendKind: 'gold',
      idempotencyKey: 'period-consume-dec',
    });
    const credit = await app.inject({
      method: 'POST',
      url: '/api/v1/admin/events/mock-credit',
      headers: { 'x-admin-key': ADMIN_KEY },
      payload: {
        playerId: guest.playerId,
        amountCents: 200,
        productKind: 'direct_recharge',
        productRefId: 'period-dec',
        idempotencyKey: 'period-credit-dec-0001',
      },
    });
    expect(credit.statusCode, credit.body).toBe(201);

    const december = P97LiveOpsStateResponseSchema.parse(
      (
        await app.inject({
          method: 'GET',
          url: '/api/v1/events/liveops/state',
          headers: headers(guest.token),
        })
      ).json(),
    );
    expect(december.wallet).toMatchObject({
      rechargeCents: 200,
      periodRechargeCents: 200,
      periodRechargeCount: 1,
      consumeUnits: 200,
      periodConsumeUnits: 200,
      periodConsumeCount: 1,
      dayConsumeCount: 1,
    });

    const override = await app.inject({
      method: 'POST',
      url: '/api/v1/admin/events/windows/override',
      headers: { 'x-admin-key': ADMIN_KEY },
      payload: {
        eventKey: 'consume_activity',
        enabled: true,
        startsAt: getNow() + 3_600_000,
        endsAt: getNow() + 3 * 3_600_000,
      },
    });
    expect(override.statusCode, override.body).toBe(200);
    setNow(getNow() + 2 * 3_600_000);
    const windowStarted = P97LiveOpsStateResponseSchema.parse(
      (
        await app.inject({
          method: 'GET',
          url: '/api/v1/events/liveops/state',
          headers: headers(guest.token),
        })
      ).json(),
    );
    expect(windowStarted.wallet).toMatchObject({
      consumeUnits: 200,
      periodConsumeUnits: 0,
      periodConsumeCount: 0,
    });
    const beforeWindowConsume = await app.inject({
      method: 'POST',
      url: '/api/v1/events/liveops/consume-activity/claim',
      headers: headers(guest.token),
      payload: { tierId: 1 },
    });
    expect(beforeWindowConsume.statusCode).toBe(400);

    setNow(Date.UTC(2027, 0, 1, 0, 1, 0));
    const january = P97LiveOpsStateResponseSchema.parse(
      (
        await app.inject({
          method: 'GET',
          url: '/api/v1/events/liveops/state',
          headers: headers(guest.token),
        })
      ).json(),
    );
    expect(january.wallet).toMatchObject({
      rechargeCents: 200,
      periodRechargeCents: 0,
      periodRechargeCount: 0,
      consumeUnits: 200,
      periodConsumeUnits: 0,
      periodConsumeCount: 0,
      dayConsumeUnits: 0,
      dayConsumeCount: 0,
    });

    const rechargeClaim = await app.inject({
      method: 'POST',
      url: '/api/v1/events/liveops/recharge-activity/claim',
      headers: headers(guest.token),
      payload: { chestId: 2 },
    });
    expect(rechargeClaim.statusCode).toBe(400);
    const consumeClaim = await app.inject({
      method: 'POST',
      url: '/api/v1/events/liveops/consume-activity/claim',
      headers: headers(guest.token),
      payload: { tierId: 1 },
    });
    expect(consumeClaim.statusCode).toBe(400);
    const consumeLottery = await app.inject({
      method: 'POST',
      url: '/api/v1/events/liveops/consume-lottery/draw',
      headers: headers(guest.token),
      payload: {},
    });
    expect(consumeLottery.statusCode).toBe(400);
  });
});
