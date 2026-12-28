import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import {
  AuthResponseSchema,
  PAYMENT_CHANNEL_DISABLED_CODE,
  PAYMENT_DISABLED_REASON,
  PaymentOrderIntentSchema,
} from '@js/shared';
import { buildApp } from '../app.js';
import { resetAdminAuthRateLimitsForTests } from '../lib/admin-auth.js';

const ADMIN_KEY = 'wave-r5-mall-rmb-admin-key';
const CALLBACK_SECRET = 'wave-r5-mall-rmb-callback-secret';
const RMB_GOOD_ID = 'rmb_growth_pack';
const GOLD_GOOD_ID = 'gold_only_pack';

const openApps: FastifyInstance[] = [];
let clock = 1_800_000_000_000;

function mallGoodsConfig() {
  return {
    goods: [
      {
        id: RMB_GOOD_ID,
        name: '人民币成长礼包',
        description: '直购',
        category: 'limited',
        priceCurrency: 'rmb',
        price: 600,
        rewards: [{ type: 'GOLD', amount: 120 }],
        limitCycle: 'lifetime',
        limitCount: 1,
        minLevel: 1,
        sortOrder: 10,
        enabled: true,
      },
      {
        id: GOLD_GOOD_ID,
        name: '元宝礼包',
        description: '游戏内货币',
        category: 'daily_boost',
        priceCurrency: 'gold',
        price: 60,
        rewards: [{ type: 'COPPER', amount: 5000 }],
        limitCycle: 'daily',
        limitCount: 1,
        minLevel: 1,
        sortOrder: 20,
        enabled: true,
      },
    ],
  };
}

async function createApp(paymentChannelsEnabled: boolean): Promise<FastifyInstance> {
  const app = await buildApp({
    logger: false,
    databaseUrl: ':memory:',
    jwtSecret: 'wave-r5-jwt-secret-for-testing-only',
    now: () => clock,
    authRateLimit: false,
    gmAccount: false,
    paymentChannelsEnabled,
  });
  openApps.push(app);
  return app;
}

async function createGuest(app: FastifyInstance): Promise<{ token: string; playerId: string }> {
  const response = await app.inject({ method: 'POST', url: '/api/v1/auth/guest', payload: {} });
  expect(response.statusCode, response.body).toBe(201);
  const parsed = AuthResponseSchema.parse(response.json());
  return { token: parsed.token, playerId: parsed.playerId };
}

async function configureMallGoods(app: FastifyInstance): Promise<void> {
  const res = await app.inject({
    method: 'PUT',
    url: '/api/v1/admin/ops-config/mall_goods',
    headers: { 'x-admin-key': ADMIN_KEY },
    payload: { expectedVersion: 0, config: mallGoodsConfig() },
  });
  expect(res.statusCode, res.body).toBe(200);
}

describe('Wave R5 RMB 直购礼包配置框架（mall_good 支付商品）', () => {
  let savedAdminKey: string | undefined;
  let savedCallbackSecret: string | undefined;

  beforeEach(() => {
    savedAdminKey = process.env.ADMIN_CONSOLE_KEY;
    savedCallbackSecret = process.env.PAYMENT_CALLBACK_SECRET;
    process.env.ADMIN_CONSOLE_KEY = ADMIN_KEY;
    process.env.PAYMENT_CALLBACK_SECRET = CALLBACK_SECRET;
    resetAdminAuthRateLimitsForTests();
    clock = 1_800_000_000_000;
  });

  afterEach(async () => {
    while (openApps.length > 0) {
      const app = openApps.pop();
      if (app) await app.close();
    }
    if (savedAdminKey === undefined) delete process.env.ADMIN_CONSOLE_KEY;
    else process.env.ADMIN_CONSOLE_KEY = savedAdminKey;
    if (savedCallbackSecret === undefined) delete process.env.PAYMENT_CALLBACK_SECRET;
    else process.env.PAYMENT_CALLBACK_SECRET = savedCallbackSecret;
    resetAdminAuthRateLimitsForTests();
  });

  it('支付开启：rmb 礼包只能走支付订单，服务端定价、回调发奖、幂等与限购闭环', async () => {
    const app = await createApp(true);
    await configureMallGoods(app);
    const guest = await createGuest(app);
    const auth = { authorization: `Bearer ${guest.token}` };

    const overviewBefore = await app.inject({
      method: 'GET',
      url: '/api/v1/mall/overview',
      headers: auth,
    });
    expect(overviewBefore.statusCode, overviewBefore.body).toBe(200);
    const beforeJson = overviewBefore.json();
    expect(beforeJson.paymentChannelsEnabled).toBe(true);
    const rmbGoodBefore = beforeJson.goods.find((g: { id: string }) => g.id === RMB_GOOD_ID);
    expect(rmbGoodBefore).toMatchObject({
      priceCurrency: 'rmb',
      price: 600,
      canBuy: true,
      remainingCount: 1,
      purchasedCount: 0,
    });

    // 游戏内货币购买接口不得结算 rmb 礼包
    const directBuy = await app.inject({
      method: 'POST',
      url: '/api/v1/mall/buy',
      headers: auth,
      payload: { goodId: RMB_GOOD_ID, quantity: 1, requestId: 'mall-rmb-buy-0001' },
    });
    expect(directBuy.statusCode, directBuy.body).toBe(400);
    expect(directBuy.json().code).toBe('VALIDATION_ERROR');

    // 游戏内货币礼包不得走人民币直购下单
    const goldGoodOrder = await app.inject({
      method: 'POST',
      url: '/api/v1/payments/orders',
      headers: auth,
      payload: {
        productKind: 'mall_good',
        productRefId: GOLD_GOOD_ID,
        amountCents: 600,
        currency: 'CNY',
        idempotencyKey: 'mall-rmb-gold-good-0001',
      },
    });
    expect(goldGoodOrder.statusCode, goldGoodOrder.body).toBe(400);
    expect(goldGoodOrder.json().code).toBe('VALIDATION_ERROR');

    const goldBeforeRows = await app.context.db.client.execute({
      sql: 'SELECT gold FROM players WHERE id = ?',
      args: [guest.playerId],
    });
    const goldBefore = Number(
      (goldBeforeRows.rows[0] as unknown as { gold: number } | undefined)?.gold ?? 0,
    );

    // 客户端传入的 amountCents 会被服务端配置价覆盖
    const orderRes = await app.inject({
      method: 'POST',
      url: '/api/v1/payments/orders',
      headers: auth,
      payload: {
        productKind: 'mall_good',
        productRefId: RMB_GOOD_ID,
        amountCents: 1,
        currency: 'CNY',
        idempotencyKey: 'mall-rmb-order-0001',
      },
    });
    expect(orderRes.statusCode, orderRes.body).toBe(201);
    const order = PaymentOrderIntentSchema.parse(orderRes.json());
    expect(order).toMatchObject({
      productKind: 'mall_good',
      productRefId: RMB_GOOD_ID,
      amountCents: 600,
      currency: 'CNY',
      status: 'pending',
    });

    const replayOrderRes = await app.inject({
      method: 'POST',
      url: '/api/v1/payments/orders',
      headers: auth,
      payload: {
        productKind: 'mall_good',
        productRefId: RMB_GOOD_ID,
        amountCents: 600,
        currency: 'CNY',
        idempotencyKey: 'mall-rmb-order-0001',
      },
    });
    expect(replayOrderRes.statusCode, replayOrderRes.body).toBe(201);
    expect(replayOrderRes.json().orderId).toBe(order.orderId);

    // 未回调前不得发奖
    const beforeFulfillRows = await app.context.db.client.execute({
      sql: 'SELECT gold FROM players WHERE id = ?',
      args: [guest.playerId],
    });
    expect(Number((beforeFulfillRows.rows[0] as unknown as { gold: number }).gold)).toBe(goldBefore);

    const callback = (orderId: string) =>
      app.inject({
        method: 'POST',
        url: '/api/v1/payments/callback/fulfill',
        headers: { 'x-payment-callback-secret': CALLBACK_SECRET },
        payload: { orderId },
      });

    const fulfilled = await callback(order.orderId);
    expect(fulfilled.statusCode, fulfilled.body).toBe(200);
    expect(fulfilled.json()).toMatchObject({
      order: { orderId: order.orderId, status: 'fulfilled' },
      idempotent: false,
      effects: { mallGoodPurchased: true },
    });

    const afterFulfillRows = await app.context.db.client.execute({
      sql: 'SELECT gold FROM players WHERE id = ?',
      args: [guest.playerId],
    });
    expect(Number((afterFulfillRows.rows[0] as unknown as { gold: number }).gold)).toBe(
      goldBefore + 120,
    );

    const purchaseRows = await app.context.db.client.execute({
      sql: 'SELECT good_id, quantity, price_currency, total_cost, period_key, request_id FROM player_mall_purchases WHERE player_id = ?',
      args: [guest.playerId],
    });
    expect(purchaseRows.rows).toHaveLength(1);
    expect(purchaseRows.rows[0]).toMatchObject({
      good_id: RMB_GOOD_ID,
      quantity: 1,
      price_currency: 'rmb',
      total_cost: 600,
      period_key: 'LIFETIME',
      request_id: `pay:${order.orderId}`,
    });

    // 重复回调幂等，不重复发奖
    const fulfilledAgain = await callback(order.orderId);
    expect(fulfilledAgain.statusCode, fulfilledAgain.body).toBe(200);
    expect(fulfilledAgain.json()).toMatchObject({
      order: { orderId: order.orderId, status: 'fulfilled' },
      idempotent: true,
    });
    const afterReplayRows = await app.context.db.client.execute({
      sql: 'SELECT gold FROM players WHERE id = ?',
      args: [guest.playerId],
    });
    expect(Number((afterReplayRows.rows[0] as unknown as { gold: number }).gold)).toBe(
      goldBefore + 120,
    );

    const overviewAfter = await app.inject({
      method: 'GET',
      url: '/api/v1/mall/overview',
      headers: auth,
    });
    expect(overviewAfter.statusCode).toBe(200);
    const rmbGoodAfter = overviewAfter
      .json()
      .goods.find((g: { id: string }) => g.id === RMB_GOOD_ID);
    expect(rmbGoodAfter).toMatchObject({
      purchasedCount: 1,
      remainingCount: 0,
      canBuy: false,
      unavailableReason: '已达本周期限购上限',
    });

    // 已达终身限购：再次下单直接 409
    const overLimitOrder = await app.inject({
      method: 'POST',
      url: '/api/v1/payments/orders',
      headers: auth,
      payload: {
        productKind: 'mall_good',
        productRefId: RMB_GOOD_ID,
        amountCents: 600,
        currency: 'CNY',
        idempotencyKey: 'mall-rmb-order-0002',
      },
    });
    expect(overLimitOrder.statusCode, overLimitOrder.body).toBe(409);
    expect(overLimitOrder.json().code).toBe('SHOP_LIMIT_REACHED');
  });

  it('支付关闭：rmb 礼包预览可读但不可购，下单 403 fail-closed，不生成订单', async () => {
    const app = await createApp(false);
    await configureMallGoods(app);
    const guest = await createGuest(app);
    const auth = { authorization: `Bearer ${guest.token}` };

    const overview = await app.inject({
      method: 'GET',
      url: '/api/v1/mall/overview',
      headers: auth,
    });
    expect(overview.statusCode, overview.body).toBe(200);
    const json = overview.json();
    expect(json.paymentChannelsEnabled).toBe(false);
    expect(json.paymentDisabledReason).toBe(PAYMENT_DISABLED_REASON);
    const rmbGood = json.goods.find((g: { id: string }) => g.id === RMB_GOOD_ID);
    expect(rmbGood).toMatchObject({
      priceCurrency: 'rmb',
      price: 600,
      canBuy: false,
      unavailableReason: PAYMENT_DISABLED_REASON,
    });
    // 奖励预览仍完整可见
    expect(rmbGood.rewards).toEqual([{ type: 'GOLD', amount: 120 }]);
    expect(rmbGood.remainingCount).toBe(1);

    const orderRes = await app.inject({
      method: 'POST',
      url: '/api/v1/payments/orders',
      headers: auth,
      payload: {
        productKind: 'mall_good',
        productRefId: RMB_GOOD_ID,
        amountCents: 600,
        currency: 'CNY',
        idempotencyKey: 'mall-rmb-disabled-0001',
      },
    });
    expect(orderRes.statusCode, orderRes.body).toBe(403);
    expect(orderRes.json().code).toBe(PAYMENT_CHANNEL_DISABLED_CODE);

    const buyRes = await app.inject({
      method: 'POST',
      url: '/api/v1/mall/buy',
      headers: auth,
      payload: { goodId: RMB_GOOD_ID, quantity: 1, requestId: 'mall-rmb-disabled-buy-0001' },
    });
    expect(buyRes.statusCode, buyRes.body).toBe(400);

    const orders = await app.context.db.client.execute({
      sql: 'SELECT COUNT(*) AS count FROM payment_order_intents WHERE player_id = ?',
      args: [guest.playerId],
    });
    expect(Number((orders.rows[0] as unknown as { count: number }).count)).toBe(0);
  });

  it('商城总开关关闭时即使支付开启也禁止 rmb 礼包下单', async () => {
    const app = await createApp(true);
    await configureMallGoods(app);
    const guest = await createGuest(app);
    const auth = { authorization: `Bearer ${guest.token}` };

    const disableMall = await app.inject({
      method: 'PUT',
      url: '/api/v1/admin/ops-config/ops_feature_flags',
      headers: { 'x-admin-key': ADMIN_KEY },
      payload: {
        expectedVersion: 0,
        config: {
          playerMallEnabled: false,
          eggEventEnabled: true,
          fissionPromoEnabled: false,
          crownApplyEnabled: true,
          maintenanceNotice: '',
          maintenanceWindowHint: '',
        },
      },
    });
    expect(disableMall.statusCode, disableMall.body).toBe(200);

    const orderRes = await app.inject({
      method: 'POST',
      url: '/api/v1/payments/orders',
      headers: auth,
      payload: {
        productKind: 'mall_good',
        productRefId: RMB_GOOD_ID,
        amountCents: 600,
        currency: 'CNY',
        idempotencyKey: 'mall-rmb-mall-closed-0001',
      },
    });
    expect(orderRes.statusCode, orderRes.body).toBe(403);
    expect(orderRes.json().code).toBe('FORBIDDEN');
  });

  it('存在未支付挂单时，商城关停禁止复用旧单；调价后取消旧挂单并按新价建单', async () => {
    const app = await createApp(true);
    await configureMallGoods(app);
    const guest = await createGuest(app);
    const auth = { authorization: `Bearer ${guest.token}` };

    const first = await app.inject({
      method: 'POST',
      url: '/api/v1/payments/orders',
      headers: auth,
      payload: {
        productKind: 'mall_good',
        productRefId: RMB_GOOD_ID,
        amountCents: 600,
        currency: 'CNY',
        idempotencyKey: 'mall-rmb-stale-0001',
      },
    });
    expect(first.statusCode, first.body).toBe(201);
    const firstOrder = first.json() as { orderId: string; amountCents: number };
    expect(firstOrder.amountCents).toBe(600);

    // 关闭商城总开关后，即使已有 pending 订单也不得绕过门禁复用旧单
    const disableMall = await app.inject({
      method: 'PUT',
      url: '/api/v1/admin/ops-config/ops_feature_flags',
      headers: { 'x-admin-key': ADMIN_KEY },
      payload: {
        expectedVersion: 0,
        config: {
          playerMallEnabled: false,
          eggEventEnabled: true,
          fissionPromoEnabled: false,
          crownApplyEnabled: true,
          maintenanceNotice: '',
          maintenanceWindowHint: '',
        },
      },
    });
    expect(disableMall.statusCode, disableMall.body).toBe(200);
    const blocked = await app.inject({
      method: 'POST',
      url: '/api/v1/payments/orders',
      headers: auth,
      payload: {
        productKind: 'mall_good',
        productRefId: RMB_GOOD_ID,
        amountCents: 600,
        currency: 'CNY',
        idempotencyKey: 'mall-rmb-stale-0002',
      },
    });
    expect(blocked.statusCode, blocked.body).toBe(403);

    // 重新开启商城并将礼包价格从 600 分调整为 1200 分
    await app.inject({
      method: 'PUT',
      url: '/api/v1/admin/ops-config/ops_feature_flags',
      headers: { 'x-admin-key': ADMIN_KEY },
      payload: {
        expectedVersion: 1,
        config: {
          playerMallEnabled: true,
          eggEventEnabled: true,
          fissionPromoEnabled: false,
          crownApplyEnabled: true,
          maintenanceNotice: '',
          maintenanceWindowHint: '',
        },
      },
    });
    const reprice = await app.inject({
      method: 'PUT',
      url: '/api/v1/admin/ops-config/mall_goods',
      headers: { 'x-admin-key': ADMIN_KEY },
      payload: {
        expectedVersion: 1,
        config: {
          goods: [
            {
              id: RMB_GOOD_ID,
              name: '六元直购元宝袋',
              description: '调价测试',
              category: 'daily_boost',
              priceCurrency: 'rmb',
              price: 1200,
              rewards: [{ type: 'GOLD', amount: 120 }],
              limitCycle: 'daily',
              limitCount: 1,
              minLevel: 1,
              sortOrder: 10,
              enabled: true,
            },
          ],
        },
      },
    });
    expect(reprice.statusCode, reprice.body).toBe(200);

    const repricedOrderRes = await app.inject({
      method: 'POST',
      url: '/api/v1/payments/orders',
      headers: auth,
      payload: {
        productKind: 'mall_good',
        productRefId: RMB_GOOD_ID,
        amountCents: 1200,
        currency: 'CNY',
        idempotencyKey: 'mall-rmb-stale-0003',
      },
    });
    expect(repricedOrderRes.statusCode, repricedOrderRes.body).toBe(201);
    const repricedOrder = repricedOrderRes.json() as { orderId: string; amountCents: number };
    expect(repricedOrder.orderId).not.toBe(firstOrder.orderId);
    expect(repricedOrder.amountCents).toBe(1200);
  });
});
