import type { FastifyInstance } from 'fastify';
import { afterEach, describe, expect, it } from 'vitest';
import {
  AuthResponseSchema,
  P97ActionResponseSchema,
  P97LimitedShopBuyResponseSchema,
  P97LimitedShopCatalogResponseSchema,
} from '@js/shared';
import { buildApp } from '../app.js';
import { createRepositories } from '../db/repositories.js';
import { createWp7Repositories } from '../db/wp7-repositories.js';
import {
  buildLimitedShopDefaultWindow,
  loadP97LimitedShopSeed,
  resolveScheduledLimitedShopWave,
} from '../services/p97-limited-shops.js';
import { upsertEventWindowOverride } from '../services/p97-payment-channels.js';

const TEST_JWT_SECRET = 'p97-wp16-limited-shops-test-secret-0123456789';
const WAVE_623_START = Date.UTC(2016, 7, 31, 21, 0, 0);
const WAVE_624_NOW = Date.UTC(2016, 8, 2, 20, 0, 0);

async function createTestApp(now = WAVE_624_NOW): Promise<FastifyInstance> {
  return buildApp({
    logger: false,
    databaseUrl: ':memory:',
    jwtSecret: TEST_JWT_SECRET,
    jwtTtlSec: 86_400,
    now: () => now,
    authRateLimit: false,
    gmAccount: false,
    gmEnabled: false,
    redisUrl: null,
  });
}

async function register(app: FastifyInstance, username: string) {
  const response = await app.inject({
    method: 'POST',
    url: '/api/v1/auth/register',
    payload: { username, password: 'limited-shop-password' },
  });
  expect(response.statusCode).toBe(201);
  return AuthResponseSchema.parse(response.json());
}

function authHeaders(token: string): Record<string, string> {
  return { authorization: `Bearer ${token}` };
}

const apps: FastifyInstance[] = [];
afterEach(async () => {
  while (apps.length > 0) await apps.pop()?.close();
});

describe('P9.7 WP16 限时特惠商店', () => {
  it('原版 3774 日波次按循环排期，2016-09-02T20:00Z 命中第 624 期', async () => {
    const seed = await loadP97LimitedShopSeed();
    const scheduled = resolveScheduledLimitedShopWave(seed, WAVE_624_NOW);
    expect(scheduled).toEqual({
      waveId: 624,
      startsAt: WAVE_623_START + 86_400_000,
      endsAt: WAVE_623_START + 2 * 86_400_000,
    });
    expect(buildLimitedShopDefaultWindow(seed, WAVE_624_NOW)).toMatchObject({
      eventKey: 'shop_limit',
      enabled: true,
      waveId: '624',
      startsAt: scheduled.startsAt,
      endsAt: scheduled.endsAt,
    });
  });

  it('目录展示 4 件原版折扣商品，金币购买事务入账且 requestId 幂等', async () => {
    const app = await createTestApp();
    apps.push(app);
    const auth = await register(app, 'p97_limited_buyer');
    const h = authHeaders(auth.token);
    await app.context.db.withTransaction(async (tx) => {
      await createRepositories(tx).players.update(auth.playerId, {
        gold: 10_000,
        updatedAt: WAVE_624_NOW,
      });
    });

    const catalogRes = await app.inject({
      method: 'GET',
      url: '/api/v1/events/limited-shop',
      headers: h,
    });
    expect(catalogRes.statusCode).toBe(200);
    const catalog = P97LimitedShopCatalogResponseSchema.parse(catalogRes.json());
    expect(catalog).toMatchObject({
      eventKey: 'shop_limit',
      active: true,
      waveId: 624,
      wallet: { gold: 10_000, copper: 1500 },
      window: { source: 'schedule', waveId: 624 },
    });
    expect(catalog.items).toHaveLength(4);
    expect(catalog.items.every((item) => item.available)).toBe(true);
    const ironOffer = catalog.items.find((item) => item.itemId === 2493)!;
    expect(ironOffer).toMatchObject({
      price: 888,
      originalPrice: 1000,
      quality: 5,
      available: true,
      purchased: false,
      canAfford: true,
      // ref: js-origin/extracted/tables/device/shop_limit_items.json id=2493 (treasure_type=8, param1=5000000)
      reward: { kind: 'PLAYER_EXP', key: 'exp', amount: 5_000_000 },
    });

    const buyRes = await app.inject({
      method: 'POST',
      url: '/api/v1/events/limited-shop/buy',
      headers: h,
      payload: { itemId: 2493, requestId: 'limited-shop-buy-0001' },
    });
    expect(buyRes.statusCode).toBe(200);
    const bought = P97LimitedShopBuyResponseSchema.parse(buyRes.json());
    expect(bought).toMatchObject({
      itemId: 2493,
      pricePaid: 888,
      idempotentReplay: false,
      wallet: { gold: 9112, copper: 1500 },
      rewards: [
        { type: 'PLAYER_EXP', amount: 5_000_000 },
      ],
    });
    const wallets = await app.context.db.withTransaction(async (tx) =>
      createWp7Repositories(tx).currencies.listByPlayer(auth.playerId),
    );
    expect(wallets.iron ?? 0).toBe(0);
    const consumedRows = await app.context.db.client.execute({
      sql: "SELECT amount, spend_kind, product_kind, product_ref_id, idempotency_key FROM player_consume_ledger WHERE player_id = ?",
      args: [auth.playerId],
    });
    expect(consumedRows.rows).toEqual([
      expect.objectContaining({
        amount: 888,
        spend_kind: 'gold',
        product_kind: 'limited_shop',
        product_ref_id: '624:2493',
        idempotency_key: 'limited-shop:limited-shop-buy-0001',
      }),
    ]);
    const rebate = await app.inject({
      method: 'POST',
      url: '/api/v1/events/liveops/consume-activity/claim',
      headers: h,
      payload: { tierId: 1 },
    });
    expect(rebate.statusCode, rebate.body).toBe(200);
    expect(P97ActionResponseSchema.parse(rebate.json()).rewards).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          type: 'CURRENCY',
          // ref: consume_activity_bonuss.id=1 (treasure_type=18, param1=2000) → 声望×2000
          currencyId: 'reputation',
          amount: 2000,
        }),
        expect.objectContaining({
          type: 'CURRENCY',
          // ref: consume_activity_bonuss.id=2 (treasure_type=60, param0=2, param1=1) → 符石×1
          currencyId: 'instance:rune',
          amount: 1,
        }),
      ]),
    );

    const replayRes = await app.inject({
      method: 'POST',
      url: '/api/v1/events/limited-shop/buy',
      headers: h,
      payload: { itemId: 2493, requestId: 'limited-shop-buy-0001' },
    });
    expect(replayRes.statusCode).toBe(200);
    const replay = P97LimitedShopBuyResponseSchema.parse(replayRes.json());
    expect(replay.idempotentReplay).toBe(true);
    expect(replay.purchaseId).toBe(bought.purchaseId);
    expect(replay.wallet.gold).toBe(9112);
    const consumeAfterReplay = await app.context.db.client.execute({
      sql: 'SELECT COUNT(*) AS count FROM player_consume_ledger WHERE player_id = ?',
      args: [auth.playerId],
    });
    expect(Number((consumeAfterReplay.rows[0] as unknown as { count: number }).count)).toBe(1);

    const replayConflictRes = await app.inject({
      method: 'POST',
      url: '/api/v1/events/limited-shop/buy',
      headers: h,
      payload: { itemId: 2494, requestId: 'limited-shop-buy-0001' },
    });
    expect(replayConflictRes.statusCode).toBe(409);
    expect(replayConflictRes.json().code).toBe('CONFLICT');

    const duplicateRes = await app.inject({
      method: 'POST',
      url: '/api/v1/events/limited-shop/buy',
      headers: h,
      payload: {
        itemId: 2493,
        requestId: 'limited-shop-buy-0002',
      },
    });
    expect(duplicateRes.statusCode).toBe(409);
    expect(duplicateRes.json().code).toBe('SHOP_LIMIT_REACHED');
  });

  it('金币不足整单拒绝，GM 窗口覆盖关闭后目录只保留预览态', async () => {
    const app = await createTestApp();
    apps.push(app);
    const auth = await register(app, 'p97_limited_override');
    const h = authHeaders(auth.token);

    const poorRes = await app.inject({
      method: 'POST',
      url: '/api/v1/events/limited-shop/buy',
      headers: h,
      payload: { itemId: 2496, requestId: 'limited-shop-poor-0001' },
    });
    expect(poorRes.statusCode).toBe(400);
    expect(poorRes.json().code).toBe('INSUFFICIENT_RESOURCES');

    await upsertEventWindowOverride(
      app.context,
      {
        eventKey: 'shop_limit',
        enabled: false,
        startsAt: WAVE_624_NOW - 1000,
        endsAt: WAVE_624_NOW + 86_400_000,
        waveId: '624',
      },
      WAVE_624_NOW,
    );
    const catalogRes = await app.inject({
      method: 'GET',
      url: '/api/v1/events/limited-shop',
      headers: h,
    });
    expect(catalogRes.statusCode).toBe(200);
    const catalog = P97LimitedShopCatalogResponseSchema.parse(catalogRes.json());
    expect(catalog.active).toBe(false);
    expect(catalog.window?.source).toBe('gm_override');
    expect(catalog.items).toHaveLength(4);
    expect(catalog.items.every((item) => !item.available)).toBe(true);

    await app.context.db.withTransaction(async (tx) => {
      await createRepositories(tx).players.update(auth.playerId, {
        gold: 10_000,
        updatedAt: WAVE_624_NOW,
      });
    });
    const closedBuyRes = await app.inject({
      method: 'POST',
      url: '/api/v1/events/limited-shop/buy',
      headers: h,
      payload: { itemId: 2496, requestId: 'limited-shop-closed-0001' },
    });
    expect(closedBuyRes.statusCode).toBe(400);
    expect(closedBuyRes.json().code).toBe('EVENT_EXPIRED');
  });

  it('支付开关默认 fail-closed，runtime 契约下发统一禁用说明', async () => {
    const previous = process.env.PAYMENT_CHANNELS_ENABLED;
    delete process.env.PAYMENT_CHANNELS_ENABLED;
    try {
      const app = await createTestApp();
      apps.push(app);
      const response = await app.inject({
        method: 'GET',
        url: '/api/v1/config/runtime',
      });
      expect(response.statusCode).toBe(200);
      expect(response.json()).toMatchObject({
        paymentChannelsEnabled: false,
        paymentDisabledReason:
          '付费通道暂未开放，当前仅支持活动预览与免费/元宝/CDK 参与',
      });
      expect(response.json().activeEventWindows).toContainEqual({
        eventKey: 'shop_limit',
        startsAt: WAVE_623_START + 86_400_000,
        endsAt: WAVE_623_START + 2 * 86_400_000,
        source: 'schedule',
      });
    } finally {
      if (previous === undefined) delete process.env.PAYMENT_CHANNELS_ENABLED;
      else process.env.PAYMENT_CHANNELS_ENABLED = previous;
    }
  });
});
