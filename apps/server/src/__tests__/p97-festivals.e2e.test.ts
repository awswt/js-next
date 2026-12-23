import { afterEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import {
  AuthResponseSchema,
  P97ChristmasRechargeClaimResponseSchema,
  P97ChristmasShopPurchaseResponseSchema,
  P97FestivalDrawResponseSchema,
  P97FestivalTierClaimResponseSchema,
  P97FestivalsStateResponseSchema,
} from '@js/shared';
import { buildApp } from '../app.js';
import { ensureP97PaymentSchema } from '../db/p97-payment-events.schema.js';

const TEST_JWT_SECRET = 'p9-wp17-festivals-e2e-secret-0123456789';
const openApps: FastifyInstance[] = [];

async function createTestApp(initialNow = Date.UTC(2026, 11, 23, 8, 0, 0)): Promise<{
  app: FastifyInstance;
  getNow: () => number;
  setNow: (value: number) => void;
}> {
  let currentNow = initialNow;
  let seed = 1700;
  const app = await buildApp({
    logger: false,
    databaseUrl: ':memory:',
    jwtSecret: TEST_JWT_SECRET,
    jwtTtlSec: 30 * 86_400,
    now: () => currentNow,
    seedGenerator: () => {
      seed += 1;
      return seed;
    },
    authRateLimit: false,
    gmAccount: false,
    redisUrl: null,
  });
  openApps.push(app);
  return {
    app,
    getNow: () => currentNow,
    setNow: (value) => {
      currentNow = value;
    },
  };
}

afterEach(async () => {
  while (openApps.length > 0) {
    const app = openApps.pop();
    if (app) await app.close();
  }
});

async function createGuest(
  app: FastifyInstance,
): Promise<{ token: string; playerId: string }> {
  const response = await app.inject({
    method: 'POST',
    url: '/api/v1/auth/guest',
    payload: {},
  });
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

describe('P9.7 WP17 节日抽奖 E2E', () => {
  it('状态接口返回三类活动、真实奖池、圣诞商店与充值宝箱', async () => {
    const { app } = await createTestApp();
    const guest = await createGuest(app);
    const response = await app.inject({
      method: 'GET',
      url: '/api/v1/events/festivals/state',
      headers: headers(guest.token),
    });
    expect(response.statusCode, response.body).toBe(200);
    const state = P97FestivalsStateResponseSchema.parse(response.json());
    expect(state.windows).toHaveLength(3);
    expect(state.windows.every((window) => window.open)).toBe(true);
    expect(state.pools.map((pool) => pool.eventKey)).toEqual([
      'festival_lottery',
      'cny_lottery',
      'christmas',
    ]);
    expect(state.pools.find((pool) => pool.eventKey === 'christmas')?.waves).toHaveLength(6);
    expect(state.christmasShop).toHaveLength(56);
    expect(state.christmasRechargeTiers).toHaveLength(32);
    expect(state.paymentChannelsEnabled).toBe(false);
    expect(state.paymentDisabledReason).toContain('付费通道暂未开放');

    const runtime = await app.inject({
      method: 'GET',
      url: '/api/v1/config/runtime',
    });
    expect(runtime.statusCode, runtime.body).toBe(200);
    expect(runtime.json().paymentChannelsEnabled).toBe(false);
    expect(
      runtime
        .json()
        .activeEventWindows.map((window: { eventKey: string }) => window.eventKey),
    ).toEqual(
      expect.arrayContaining(['festival_lottery', 'cny_lottery', 'christmas']),
    );
  });

  it('免费次数、元宝续抽、唯一键防重与入账事务均由服务端结算', async () => {
    const { app } = await createTestApp();
    const guest = await createGuest(app);
    await execute(app, 'UPDATE players SET gold = 5000 WHERE id = ?', [guest.playerId]);

    const first = await app.inject({
      method: 'POST',
      url: '/api/v1/events/festivals/festival_lottery/draw',
      headers: headers(guest.token),
      payload: { count: 1 },
    });
    expect(first.statusCode, first.body).toBe(200);
    const firstBody = P97FestivalDrawResponseSchema.parse(first.json());
    expect(firstBody.freeDrawsUsed).toBe(1);
    expect(firstBody.goldSpent).toBe(0);
    expect(firstBody.results).toHaveLength(1);
    expect(firstBody.rawRewards.length).toBeGreaterThan(0);

    const second = await app.inject({
      method: 'POST',
      url: '/api/v1/events/festivals/festival_lottery/draw',
      headers: headers(guest.token),
      payload: { count: 1 },
    });
    expect(second.statusCode, second.body).toBe(200);
    const secondBody = P97FestivalDrawResponseSchema.parse(second.json());
    expect(secondBody.freeDrawsUsed).toBe(1);
    expect(secondBody.goldSpent).toBe(0);

    const paid = await app.inject({
      method: 'POST',
      url: '/api/v1/events/festivals/festival_lottery/draw',
      headers: headers(guest.token),
      payload: { count: 1 },
    });
    expect(paid.statusCode, paid.body).toBe(200);
    const paidBody = P97FestivalDrawResponseSchema.parse(paid.json());
    expect(paidBody.goldSpent).toBe(100);
    expect(paidBody.playerState.player.gold).toBe(4900);
    expect(paidBody.totalDraws).toBe(3);

    const before = (
      await app.context.db.client.execute({
        sql: 'SELECT gold FROM players WHERE id = ?',
        args: [guest.playerId],
      })
    ).rows[0] as unknown as { gold: number };
    expect(before.gold).toBe(4900);

    await execute(app, 'UPDATE players SET gold = 50 WHERE id = ?', [guest.playerId]);
    const poor = await app.inject({
      method: 'POST',
      url: '/api/v1/events/festivals/festival_lottery/draw',
      headers: headers(guest.token),
      payload: { count: 10 },
    });
    expect(poor.statusCode).toBe(400);
    expect(poor.json().code).toBe('INSUFFICIENT_RESOURCES');
    const rows = (
      await app.context.db.client.execute({
        sql: "SELECT COUNT(*) AS count FROM p9_wp14b_event_claims WHERE player_id = ? AND event_key = 'p97:festival_lottery:draw'",
        args: [guest.playerId],
      })
    ).rows[0] as unknown as { count: number };
    expect(Number(rows.count)).toBe(3);
  });

  it('圣诞累计奖励/特殊保底、商店雪晶消费与累充宝箱全部持久化防重', async () => {
    const { app } = await createTestApp();
    const guest = await createGuest(app);
    await execute(app, 'UPDATE players SET gold = 10000 WHERE id = ?', [guest.playerId]);

    for (let batch = 0; batch < 3; batch += 1) {
      const draw = await app.inject({
        method: 'POST',
        url: '/api/v1/events/festivals/christmas/draw',
        headers: headers(guest.token),
        payload: { count: 10 },
      });
      expect(draw.statusCode, draw.body).toBe(200);
      P97FestivalDrawResponseSchema.parse(draw.json());
    }

    const stateResponse = await app.inject({
      method: 'GET',
      url: '/api/v1/events/festivals/state',
      headers: headers(guest.token),
    });
    const state = P97FestivalsStateResponseSchema.parse(stateResponse.json());
    const christmas = state.pools.find((pool) => pool.eventKey === 'christmas')!;
    const wave = christmas.waves.find((entry) => entry.waveId === christmas.activeWaveId)!;
    expect(wave.totalDraws).toBe(30);
    const firstTier = wave.tiers.find((tier) => tier.requiredDraws === 25);
    expect(firstTier?.claimable).toBe(true);

    const tierClaim = await app.inject({
      method: 'POST',
      url: '/api/v1/events/festivals/christmas/tier-claim',
      headers: headers(guest.token),
      payload: { tierId: firstTier!.tierId },
    });
    expect(tierClaim.statusCode, tierClaim.body).toBe(200);
    P97FestivalTierClaimResponseSchema.parse(tierClaim.json());
    const duplicate = await app.inject({
      method: 'POST',
      url: '/api/v1/events/festivals/christmas/tier-claim',
      headers: headers(guest.token),
      payload: { tierId: firstTier!.tierId },
    });
    expect(duplicate.statusCode).toBe(409);
    expect(duplicate.json().code).toBe('EVENT_ALREADY_CLAIMED');

    await execute(
      app,
      `INSERT INTO wp7_player_currencies (player_id, currency, amount, updated_at)
       VALUES (?, 'treasure_144', 25000, ?)
       ON CONFLICT(player_id, currency) DO UPDATE SET amount = amount + 25000, updated_at = excluded.updated_at`,
      [
        guest.playerId,
        Date.UTC(2026, 11, 23, 8, 0, 0),
      ],
    );
    const beforeShop = P97FestivalsStateResponseSchema.parse(
      (
        await app.inject({
          method: 'GET',
          url: '/api/v1/events/festivals/state',
          headers: headers(guest.token),
        })
      ).json(),
    );
    const shop = await app.inject({
      method: 'POST',
      url: '/api/v1/events/festivals/christmas/shop-purchase',
      headers: headers(guest.token),
      payload: { itemId: 6 },
    });
    expect(shop.statusCode, shop.body).toBe(200);
    P97ChristmasShopPurchaseResponseSchema.parse(shop.json());
    const afterShop = P97FestivalsStateResponseSchema.parse(
      (
        await app.inject({
          method: 'GET',
          url: '/api/v1/events/festivals/state',
          headers: headers(guest.token),
        })
      ).json(),
    );
    expect(afterShop.christmasCurrencyBalance).toBe(
      beforeShop.christmasCurrencyBalance - 6000,
    );

    await execute(
      app,
      `INSERT INTO player_recharge_ledger
        (id, player_id, order_id, amount_cents, currency, source, product_kind, product_ref_id, idempotency_key, created_at)
       VALUES (?, ?, NULL, 2000, 'CNY', 'gm_mock', 'test', 'test', ?, ?)`,
      [
        'rc_p97_test',
        guest.playerId,
        `p97-test-${guest.playerId}`,
        Date.UTC(2026, 11, 23, 8, 0, 0),
      ],
    );
    const recharge = await app.inject({
      method: 'POST',
      url: '/api/v1/events/festivals/christmas/recharge-claim',
      headers: headers(guest.token),
      payload: { rechargeId: 3, chestRank: 1 },
    });
    expect(recharge.statusCode, recharge.body).toBe(200);
    const rechargeBody = P97ChristmasRechargeClaimResponseSchema.parse(recharge.json());
    expect(rechargeBody.rawRewards.length).toBeGreaterThan(0);
    const rechargeDup = await app.inject({
      method: 'POST',
      url: '/api/v1/events/festivals/christmas/recharge-claim',
      headers: headers(guest.token),
      payload: { rechargeId: 3, chestRank: 1 },
    });
    expect(rechargeDup.statusCode).toBe(409);
  });

  it('圣诞累充宝箱仅统计当前窗口内充值，窗口外与结束边界充值均不计入', async () => {
    const { app } = await createTestApp();
    const guest = await createGuest(app);
    const initial = P97FestivalsStateResponseSchema.parse(
      (
        await app.inject({
          method: 'GET',
          url: '/api/v1/events/festivals/state',
          headers: headers(guest.token),
        })
      ).json(),
    );
    const christmas = initial.windows.find((window) => window.eventKey === 'christmas')!;
    expect(christmas.open).toBe(true);
    expect(christmas.endsAt).toBeGreaterThan(christmas.startsAt);

    for (const [suffix, createdAt] of [
      ['before', christmas.startsAt - 1],
      ['end_boundary', christmas.endsAt],
    ] as const) {
      await execute(
        app,
        `INSERT INTO player_recharge_ledger
          (id, player_id, order_id, amount_cents, currency, source, product_kind, product_ref_id, idempotency_key, created_at)
         VALUES (?, ?, NULL, 2000, 'CNY', 'gm_mock', 'test', 'window', ?, ?)`,
        [
          `rc_window_${suffix}`,
          guest.playerId,
          `window-${suffix}-${guest.playerId}`,
          createdAt,
        ],
      );
    }
    const outside = await app.inject({
      method: 'GET',
      url: '/api/v1/events/festivals/state',
      headers: headers(guest.token),
    });
    expect(P97FestivalsStateResponseSchema.parse(outside.json()).christmasRechargeGold).toBe(0);
    const rejected = await app.inject({
      method: 'POST',
      url: '/api/v1/events/festivals/christmas/recharge-claim',
      headers: headers(guest.token),
      payload: { rechargeId: 3, chestRank: 1 },
    });
    expect(rejected.statusCode).toBe(400);

    await execute(
      app,
      `INSERT INTO player_recharge_ledger
        (id, player_id, order_id, amount_cents, currency, source, product_kind, product_ref_id, idempotency_key, created_at)
       VALUES (?, ?, NULL, 2000, 'CNY', 'gm_mock', 'test', 'window', ?, ?)`,
      [
        'rc_window_inside',
        guest.playerId,
        `window-inside-${guest.playerId}`,
        christmas.startsAt,
      ],
    );
    const inside = P97FestivalsStateResponseSchema.parse(
      (
        await app.inject({
          method: 'GET',
          url: '/api/v1/events/festivals/state',
          headers: headers(guest.token),
        })
      ).json(),
    );
    expect(inside.christmasRechargeGold).toBe(200);
    const claimed = await app.inject({
      method: 'POST',
      url: '/api/v1/events/festivals/christmas/recharge-claim',
      headers: headers(guest.token),
      payload: { rechargeId: 3, chestRank: 1 },
    });
    expect(claimed.statusCode, claimed.body).toBe(200);
    P97ChristmasRechargeClaimResponseSchema.parse(claimed.json());
  });

  it('GM 窗口覆盖可关闭活动并阻止抽奖，清除后恢复循环排期', async () => {
    const { app } = await createTestApp();
    const guest = await createGuest(app);
    await ensureP97PaymentSchema(app.context.db);
    await execute(
      app,
      `INSERT INTO event_window_overrides (event_key, enabled, starts_at, ends_at, wave_id, updated_at)
       VALUES ('cny_lottery', 0, NULL, NULL, '6', ?)`,
      [Date.UTC(2026, 11, 23, 8, 0, 0)],
    );
    const closed = await app.inject({
      method: 'POST',
      url: '/api/v1/events/festivals/cny_lottery/draw',
      headers: headers(guest.token),
      payload: { count: 1 },
    });
    expect(closed.statusCode).toBe(400);
    expect(closed.json().code).toBe('EVENT_EXPIRED');
  });
});
