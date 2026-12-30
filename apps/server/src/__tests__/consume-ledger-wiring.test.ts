import { eq } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { afterEach, describe, expect, it } from 'vitest';
import {
  AuthResponseSchema,
  PracticeExchangeActionResponseSchema,
  RecruitResponseSchema,
  Wp10MutationResponseSchema,
  Wp14aConvoyClearCdResponseSchema,
  Wp14aConvoyEscortResponseSchema,
  Wp14aConvoyRefreshNpcResponseSchema,
  Wp14aConvoyStartResponseSchema,
  Wp7WealthExchangeResponseSchema,
} from '@js/shared';
import { buildApp } from '../app.js';
import { createRepositories } from '../db/repositories.js';
import { p97PlayerConsumeLedger as playerConsumeLedger } from '../db/schema.js';

const JWT_SECRET = 'p97-consume-ledger-wiring-secret-0123456789';
const NOW = Date.UTC(2026, 0, 1, 8, 0, 0);

const apps: FastifyInstance[] = [];

afterEach(async () => {
  while (apps.length > 0) {
    await apps.pop()?.close();
  }
});

async function setup(username: string) {
  const app = await buildApp({
    logger: false,
    databaseUrl: ':memory:',
    jwtSecret: JWT_SECRET,
    now: () => NOW,
    authRateLimit: false,
    gmAccount: false,
    gmEnabled: false,
    redisUrl: null,
  });
  apps.push(app);
  const response = await app.inject({
    method: 'POST',
    url: '/api/v1/auth/register',
    payload: { username, password: 'consume-ledger-pass' },
  });
  expect(response.statusCode).toBe(201);
  const auth = AuthResponseSchema.parse(response.json());
  return {
    app,
    auth,
    headers: { authorization: `Bearer ${auth.token}` },
  };
}

async function setPlayer(
  app: FastifyInstance,
  playerId: string,
  patch: { level?: number; exp?: number; gold?: number; copper?: number },
): Promise<void> {
  await app.context.db.withTransaction(async (tx) => {
    await createRepositories(tx).players.update(playerId, { ...patch, updatedAt: NOW });
  });
}

async function readConsumes(app: FastifyInstance, playerId: string) {
  return app.context.db.db
    .select()
    .from(playerConsumeLedger)
    .where(eq(playerConsumeLedger.playerId, playerId));
}

describe('P9.7 消费流水：真实扣元宝入口接线', () => {
  it('元宝招募成功记一条，余额不足不记账', async () => {
    const { app, auth, headers } = await setup('p97_consume_recruit');
    await setPlayer(app, auth.playerId, { level: 10, gold: 500 });

    const recruit = await app.inject({
      method: 'POST',
      url: '/api/v1/recruit',
      headers,
      payload: { poolId: 'pool_gold', count: 1 },
    });
    expect(recruit.statusCode, recruit.body).toBe(200);
    expect(RecruitResponseSchema.parse(recruit.json()).cost).toEqual([
      { type: 'GOLD', amount: 88 },
    ]);

    const afterSuccess = await readConsumes(app, auth.playerId);
    expect(afterSuccess).toHaveLength(1);
    expect(afterSuccess[0]).toMatchObject({
      amount: 88,
      spendKind: 'gold',
      productKind: 'recruit',
      productRefId: 'pool:pool_gold:count:1',
    });

    await setPlayer(app, auth.playerId, { gold: 10 });
    const failed = await app.inject({
      method: 'POST',
      url: '/api/v1/recruit',
      headers,
      payload: { poolId: 'pool_gold', count: 1 },
    });
    expect(failed.statusCode).toBe(400);
    expect(failed.json()).toMatchObject({ code: 'INSUFFICIENT_RESOURCES' });
    expect(await readConsumes(app, auth.playerId)).toHaveLength(1);
  });

  it('修为元宝兑换（Wave 6A 权威入口）写入 ledger，元宝不足失败不落账', async () => {
    const { app, auth, headers } = await setup('p97_consume_practice');
    await setPlayer(app, auth.playerId, {
      level: 90,
      exp: 500_000,
      copper: 5_000_000,
      gold: 50_000,
    });

    const first = await app.inject({
      method: 'POST',
      url: '/api/v1/practice-exchange/gold',
      headers,
      payload: {},
    });
    expect(first.statusCode, first.body).toBe(200);
    const parsed = PracticeExchangeActionResponseSchema.parse(first.json());
    expect(parsed.goldCost).toBeGreaterThan(0);

    // 余额不足失败不应新增账本记录
    await setPlayer(app, auth.playerId, { gold: 0 });
    const poor = await app.inject({
      method: 'POST',
      url: '/api/v1/practice-exchange/gold',
      headers,
      payload: {},
    });
    expect(poor.statusCode).toBe(400);

    const rows = await readConsumes(app, auth.playerId);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      amount: parsed.goldCost,
      spendKind: 'gold',
      productKind: 'practice_exchange_gold',
      productRefId: '2026-01-01:1',
    });
  });

  it('招财独立 GOLD 扣费写入 ledger，失败与重放不重复', async () => {
    const { app, auth, headers } = await setup('p97_consume_wealth');
    // ref: data/tables/seed/wp7-shops-economy.json vip_templates（解码真值）：VIP0 招财每日上限
    // dailyLimit=1、首档 goldCost=50。故先验证余额不足失败不记账本，再做当日唯一一次成功扣费与重放。
    await setPlayer(app, auth.playerId, { gold: 10, copper: 0 });
    const failed = await app.inject({
      method: 'POST',
      url: '/api/v1/exchange/wealth',
      headers,
      payload: { requestId: 'consume-wealth-failed' },
    });
    expect(failed.statusCode, failed.body).toBe(400);
    expect(await readConsumes(app, auth.playerId)).toHaveLength(0);

    await setPlayer(app, auth.playerId, { gold: 10_000 });
    const requestId = 'consume-wealth-0001';
    const first = await app.inject({
      method: 'POST',
      url: '/api/v1/exchange/wealth',
      headers,
      payload: { requestId },
    });
    expect(first.statusCode, first.body).toBe(200);
    const parsed = Wp7WealthExchangeResponseSchema.parse(first.json());
    expect(parsed.goldCost).toBe(50);

    const replay = await app.inject({
      method: 'POST',
      url: '/api/v1/exchange/wealth',
      headers,
      payload: { requestId },
    });
    expect(replay.statusCode, replay.body).toBe(200);
    expect(Wp7WealthExchangeResponseSchema.parse(replay.json()).idempotentReplay).toBe(true);

    const rows = await readConsumes(app, auth.playerId);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      amount: 50,
      spendKind: 'gold',
      productKind: 'wp7_wealth',
      productRefId: 'wealth',
      idempotencyKey: 'wp7:wealth:consume-wealth-0001',
    });
  });

  it('WP12 元宝抽拼图与主城区域解锁写入 ledger，失败及重复解锁不记', async () => {
    const { app, auth, headers } = await setup('p97_consume_wp12');
    await setPlayer(app, auth.playerId, { level: 40, gold: 500, copper: 0 });

    const draw = await app.inject({
      method: 'POST',
      url: '/api/v1/wp12/codex/draw',
      headers,
      payload: { currency: 'GOLD', templateId: 2 },
    });
    expect(draw.statusCode, draw.body).toBe(200);
    expect(draw.json()).toMatchObject({ currency: 'GOLD', cost: 200 });

    const unlock = await app.inject({
      method: 'POST',
      url: '/api/v1/wp12/city/areas/2/unlock',
      headers,
    });
    expect(unlock.statusCode, unlock.body).toBe(200);
    expect(unlock.json()).toMatchObject({ goldSpent: 50 });

    const unlockAgain = await app.inject({
      method: 'POST',
      url: '/api/v1/wp12/city/areas/2/unlock',
      headers,
    });
    expect(unlockAgain.statusCode).toBe(409);

    await setPlayer(app, auth.playerId, { gold: 10 });
    const poorDraw = await app.inject({
      method: 'POST',
      url: '/api/v1/wp12/codex/draw',
      headers,
      payload: { currency: 'GOLD', templateId: 2 },
    });
    expect(poorDraw.statusCode).toBe(400);
    expect(poorDraw.json()).toMatchObject({ code: 'INSUFFICIENT_RESOURCES' });

    const rows = await readConsumes(app, auth.playerId);
    expect(rows).toHaveLength(2);
    const drawRow = rows.find((row) => row.productKind === 'wp12_codex_draw');
    const areaRow = rows.find((row) => row.productKind === 'wp12_city_area');
    expect(drawRow).toMatchObject({
      amount: 200,
      spendKind: 'gold',
      productRefId: 'template:2',
    });
    expect(areaRow).toMatchObject({
      amount: 50,
      spendKind: 'gold',
      productRefId: 'area:2',
      idempotencyKey: 'p97-consume:wp12:area:2',
    });
  });

  it('WP10 科技队列扩容真实扣元宝写 ledger，余额不足不记', async () => {
    const { app, auth, headers } = await setup('p97_consume_wp10');
    await setPlayer(app, auth.playerId, { level: 25, gold: 1000 });

    const buy = await app.inject({
      method: 'POST',
      url: '/api/v1/tech-tree/queue-buy',
      headers,
      payload: {},
    });
    expect(buy.statusCode, buy.body).toBe(200);
    const parsed = Wp10MutationResponseSchema.parse(buy.json());
    expect(parsed.result).toMatchObject({ kind: 'tech-queue-buy', goldCost: 200 });

    await setPlayer(app, auth.playerId, { gold: 10 });
    const poor = await app.inject({
      method: 'POST',
      url: '/api/v1/tech-tree/queue-buy',
      headers,
      payload: {},
    });
    expect(poor.statusCode).toBe(400);
    expect(poor.json()).toMatchObject({ code: 'INSUFFICIENT_RESOURCES' });

    const rows = await readConsumes(app, auth.playerId);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      amount: 200,
      spendKind: 'gold',
      productKind: 'wp10_tech_queue_slot',
      productRefId: 'buy:1',
    });
  });

  it('WP14A 押镖刷新/清冷却/自动发车/护卫均按动作记元宝流水且失败不重复', async () => {
    const { app, auth, headers } = await setup('p97_consume_wp14a');
    await setPlayer(app, auth.playerId, { level: 100, gold: 10_000 });

    const refresh = await app.inject({
      method: 'POST',
      url: '/api/v1/convoy/refresh-npc',
      headers,
      payload: {},
    });
    expect(refresh.statusCode, refresh.body).toBe(200);
    const refreshBody = Wp14aConvoyRefreshNpcResponseSchema.parse(refresh.json());
    expect(refreshBody.costGold).toBeGreaterThan(0);

    const refreshAgain = await app.inject({
      method: 'POST',
      url: '/api/v1/convoy/refresh-npc',
      headers,
      payload: {},
    });
    expect(refreshAgain.statusCode).toBe(409);

    const clear = await app.inject({
      method: 'POST',
      url: '/api/v1/convoy/clear-cd',
      headers,
      payload: {},
    });
    expect(clear.statusCode, clear.body).toBe(200);
    const clearBody = Wp14aConvoyClearCdResponseSchema.parse(clear.json());
    expect(clearBody.costGold).toBeGreaterThan(0);

    const start = await app.inject({
      method: 'POST',
      url: '/api/v1/convoy/start',
      headers,
      payload: { auto: true },
    });
    expect(start.statusCode, start.body).toBe(200);
    const startBody = Wp14aConvoyStartResponseSchema.parse(start.json());
    expect(startBody.costGold).toBeGreaterThan(0);

    const escort = await app.inject({
      method: 'POST',
      url: '/api/v1/convoy/escort',
      headers,
      payload: {},
    });
    expect(escort.statusCode, escort.body).toBe(200);
    const escortBody = Wp14aConvoyEscortResponseSchema.parse(escort.json());
    expect(escortBody.costGold).toBeGreaterThan(0);

    const escortAgain = await app.inject({
      method: 'POST',
      url: '/api/v1/convoy/escort',
      headers,
      payload: {},
    });
    expect(escortAgain.statusCode).toBe(409);

    const rows = await readConsumes(app, auth.playerId);
    expect(rows).toHaveLength(4);
    expect(rows.map((row) => row.productKind).sort()).toEqual([
      'wp14a_convoy_clear_cd',
      'wp14a_convoy_guard',
      'wp14a_convoy_refresh',
      'wp14a_convoy_start',
    ]);
    expect(rows.every((row) => row.spendKind === 'gold' && row.amount > 0)).toBe(true);
  });
});
