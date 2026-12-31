import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { FastifyInstance } from 'fastify';
import {
  AuthResponseSchema,
  Wp13NationPhantomStateResponseSchema,
  Wp13NationPhantomSummonResponseSchema,
  arenaSeasonKey,
} from '@js/shared';
import { buildApp } from '../app.js';

const TEST_JWT_SECRET = 'wp13-nation-phantom-e2e-secret-0123456789abcdef';
const NOW = Date.UTC(2026, 11, 22, 8, 0, 0);
const SEASON_KEY = arenaSeasonKey(NOW);
let app: FastifyInstance;
let tempDir: string;
let seedCounter = 20_000;

interface Guest {
  token: string;
  playerId: string;
  headers: Record<string, string>;
}

function parse<T>(schema: { parse: (value: unknown) => T }, res: { statusCode: number; body: string }, expected = 200): T {
  if (res.statusCode !== expected) {
    throw new Error(`期望 HTTP ${expected}，实际 ${res.statusCode}: ${res.body}`);
  }
  return schema.parse(JSON.parse(res.body) as unknown);
}

async function createGuest(level = 30): Promise<Guest> {
  const res = await app.inject({ method: 'POST', url: '/api/v1/auth/guest', payload: {} });
  expect(res.statusCode).toBe(201);
  const auth = AuthResponseSchema.parse(JSON.parse(res.body) as unknown);
  await app.context.db.client.execute({
    sql: `UPDATE players
          SET level = ?, copper = 500000, gold = 50000, spirit = 50000, stamina = 500, max_stamina = 500
          WHERE id = ?`,
    args: [level, auth.playerId],
  });
  return { token: auth.token, playerId: auth.playerId, headers: { authorization: `Bearer ${auth.token}` } };
}

async function phantomState(guest: Guest) {
  return parse(
    Wp13NationPhantomStateResponseSchema,
    await app.inject({ method: 'GET', url: '/api/v1/wp13/nation/phantoms', headers: guest.headers }),
  );
}

async function summon(guest: Guest, cityId: number) {
  return app.inject({
    method: 'POST',
    url: '/api/v1/wp13/nation/phantoms/summon',
    headers: guest.headers,
    payload: { cityId },
  });
}

async function clearCooldown(guest: Guest): Promise<void> {
  await app.context.db.client.execute({
    sql: 'UPDATE p9_wp13_nation_phantom_state SET next_phantom_time = 0 WHERE player_id = ? AND season_key = ?',
    args: [guest.playerId, SEASON_KEY],
  });
}

async function goldOf(guest: Guest): Promise<number> {
  const res = await app.inject({ method: 'GET', url: '/api/v1/player/state', headers: guest.headers });
  expect(res.statusCode).toBe(200);
  return (JSON.parse(res.body) as { player: { gold: number } }).player.gold;
}

beforeAll(async () => {
  tempDir = await mkdtemp(path.join(tmpdir(), 'js-wp13-phantom-e2e-'));
  seedCounter = 20_000;
  app = await buildApp({
    logger: false,
    databaseUrl: `file:${path.join(tempDir, 'wp13-phantom.db')}`,
    jwtSecret: TEST_JWT_SECRET,
    now: () => NOW,
    seedGenerator: () => {
      seedCounter += 7919;
      return seedCounter >>> 0;
    },
    authRateLimit: false,
    gmAccount: false,
    redisUrl: null,
  });
}, 30_000);

afterAll(async () => {
  try {
    await app.close();
  } catch {
    // ignore
  }
  await new Promise((resolve) => setTimeout(resolve, 100));
  await rm(tempDir, { recursive: true, force: true, maxRetries: 3 }).catch(() => undefined);
}, 30_000);

describe('WP13 幻影部队（NationPhantomCallUI）E2E', () => {
  it('状态接口：47 城上限 3、首次价格 100、无冷却无幻影', async () => {
    const guest = await createGuest();
    const state = await phantomState(guest);
    expect(state.seasonKey).toBe(SEASON_KEY);
    // ref: NationPhantomCallUI.cs:53-79 首次价格 100+20*0=100；每城最多 3 个；next_phantom_time 600s 冷却
    expect(state).toMatchObject({
      phantomTimes: 0, nextPhantomTime: 0, cost: 100, cooldownRemainingMs: 0, maxPerCity: 3, gold: 50000,
    });
    // ref: nation_city_templates 47 城
    expect(state.cities).toHaveLength(47);
    expect(state.cities.every((city) => city.maxCount === 3 && city.myCount === 0)).toBe(true);
    expect(state.phantoms).toEqual([]);
  });

  it('GET 状态为无锁只读投影：不开写事务、不建 phantom_state 行、不 settle 写玩家/事件/引导', async () => {
    const guest = await createGuest();
    const playerBefore = await app.context.db.client.execute({
      sql: 'SELECT updated_at, stamina, combat_power FROM players WHERE id = ?',
      args: [guest.playerId],
    });
    const countOf = async (table: string, col = 'player_id') => {
      const res = await app.context.db.client.execute({
        sql: `SELECT COUNT(*) AS c FROM ${table} WHERE ${col} = ?`,
        args: [guest.playerId],
      });
      return Number((res.rows[0] as Record<string, unknown> | undefined)?.c);
    };
    const before = {
      phantoms: await countOf('p9_wp13_nation_phantom_state'),
      events: await countOf('player_city_events'),
      onboarding: await countOf('player_onboarding_state'),
    };
    const txSpy = vi.spyOn(app.context.db, 'withTransaction');
    const state = await phantomState(guest);
    expect(state.playerState.player.gold).toBe(50000);
    expect(txSpy).not.toHaveBeenCalled();
    txSpy.mockRestore();
    expect(await countOf('p9_wp13_nation_phantom_state')).toBe(before.phantoms);
    expect(await countOf('player_city_events')).toBe(before.events);
    expect(await countOf('player_onboarding_state')).toBe(before.onboarding);
    const playerAfter = await app.context.db.client.execute({
      sql: 'SELECT updated_at, stamina, combat_power FROM players WHERE id = ?',
      args: [guest.playerId],
    });
    expect(playerAfter.rows[0]).toEqual(playerBefore.rows[0]);
  });

  it('召唤扣金币写消费账本、写 600s 冷却与次数递增，冷却中再次召唤被拒', async () => {
    const guest = await createGuest();
    // ref: NationPhantomCallUI.cs:53-79 / consume_tips#60 召唤扣金币 100；NationUI.cs:1955-1969,2341-2362 command11 扣 gold 并更新 next_phantom_time/phantom_times
    const first = parse(Wp13NationPhantomSummonResponseSchema, await summon(guest, 1));
    expect(first.cost).toBe(100);
    expect(first.phantomTimes).toBe(1);
    expect(first.nextPhantomTime).toBe(NOW + 600_000);
    expect(first.gold).toBe(49900);
    expect(first.playerState.player.gold).toBe(49900);
    expect(first.phantom).toMatchObject({
      cityId: 1, phantomTimesBefore: 0, createdAt: NOW, expiresAt: NOW + 3_600_000, status: 'active',
    });
    expect(await goldOf(guest)).toBe(49900);
    const ledger = await app.context.db.client.execute({
      sql: `SELECT amount, spend_kind, product_kind, product_ref_id FROM player_consume_ledger
            WHERE player_id = ? ORDER BY created_at`,
      args: [guest.playerId],
    });
    expect(ledger.rows).toHaveLength(1);
    expect(Number(ledger.rows[0]?.amount)).toBe(100);
    expect(String(ledger.rows[0]?.spend_kind)).toBe('gold');
    expect(String(ledger.rows[0]?.product_kind)).toBe('wp13_nation_phantom');
    expect(String(ledger.rows[0]?.product_ref_id)).toBe('city_1');
    const state = await phantomState(guest);
    expect(state).toMatchObject({
      phantomTimes: 1, nextPhantomTime: NOW + 600_000, cost: 120, cooldownRemainingMs: 600_000, gold: 49900,
    });
    expect(state.cities.find((city) => city.cityId === 1)).toEqual({ cityId: 1, myCount: 1, maxCount: 3 });
    expect(state.phantoms).toHaveLength(1);
    // 反向：冷却中拒绝，不扣金币
    // ref: NationPhantomCallUI.cs:63-67 / texts#21030 冷却中文案
    const cooling = await summon(guest, 1);
    expect(cooling.statusCode).toBe(409);
    expect(cooling.body).toContain('冷却');
    expect(await goldOf(guest)).toBe(49900);
    expect((await phantomState(guest)).phantoms).toHaveLength(1);
  });

  it('价格随次数递增 100→120→140→160、每城上限 3 拒绝第 4 个、其他城市可召唤', async () => {
    const guest = await createGuest();
    parse(Wp13NationPhantomSummonResponseSchema, await summon(guest, 1));
    await clearCooldown(guest);
    // ref: NationPhantomCallUI.cs:53-79 价格 min(500, 100+20*times)：times=1 → 120
    const second = parse(Wp13NationPhantomSummonResponseSchema, await summon(guest, 1));
    expect(second.cost).toBe(120);
    expect(second.phantomTimes).toBe(2);
    expect(second.gold).toBe(49780);
    expect(second.phantom.phantomTimesBefore).toBe(1);
    await clearCooldown(guest);
    const third = parse(Wp13NationPhantomSummonResponseSchema, await summon(guest, 1));
    expect(third.cost).toBe(140);
    expect(third.phantomTimes).toBe(3);
    expect(third.gold).toBe(49640);
    await clearCooldown(guest);
    // 反向：同城第 4 个被拒
    // ref: NationPhantomCallUI.cs:71-79 / texts#20959 每城最多 3 个自己的幻影
    const fourth = await summon(guest, 1);
    expect(fourth.statusCode).toBe(409);
    expect(fourth.body).toContain('3个');
    expect(await goldOf(guest)).toBe(49640);
    const capped = await phantomState(guest);
    expect(capped.phantomTimes).toBe(3);
    expect(capped.cities.find((city) => city.cityId === 1)).toEqual({ cityId: 1, myCount: 3, maxCount: 3 });
    expect(capped.phantoms).toHaveLength(3);
    // 其他城市不受上限影响：times=3 → 160
    const otherCity = parse(Wp13NationPhantomSummonResponseSchema, await summon(guest, 2));
    expect(otherCity.cost).toBe(160);
    expect(otherCity.phantom.cityId).toBe(2);
    expect(otherCity.phantomTimes).toBe(4);
    expect(otherCity.gold).toBe(49480);
    const ledger = await app.context.db.client.execute({
      sql: 'SELECT amount FROM player_consume_ledger WHERE player_id = ? ORDER BY created_at',
      args: [guest.playerId],
    });
    expect(ledger.rows.map((row) => Number(row.amount))).toEqual([100, 120, 140, 160]);
    // 反向：不存在的城市 404
    expect((await summon(guest, 999)).statusCode).toBe(404);
  });

  it('金币不足拒绝且不落幻影/不写冷却；过期幻影不再占每城名额', async () => {
    const guest = await createGuest();
    parse(Wp13NationPhantomSummonResponseSchema, await summon(guest, 1));
    await app.context.db.client.execute({
      sql: 'UPDATE players SET gold = 50 WHERE id = ?',
      args: [guest.playerId],
    });
    await clearCooldown(guest);
    // 反向：times=1 → 价格 120 > 余额 50 → 400
    // ref: ConsumeUI.cs:89-121 金币不足拒绝
    const poor = await summon(guest, 2);
    expect(poor.statusCode).toBe(400);
    const afterPoor = await phantomState(guest);
    expect(afterPoor.phantomTimes).toBe(1);
    expect(afterPoor.phantoms).toHaveLength(1);
    expect(afterPoor.nextPhantomTime).toBe(0);
    const ledger = await app.context.db.client.execute({
      sql: 'SELECT amount FROM player_consume_ledger WHERE player_id = ?',
      args: [guest.playerId],
    });
    expect(ledger.rows).toHaveLength(1);
    // 过期后不再计入每城名额：把 city1 的幻影 expires_at 拨到过去，并补足金币
    await app.context.db.client.execute({
      sql: 'UPDATE players SET gold = 50000 WHERE id = ?',
      args: [guest.playerId],
    });
    await app.context.db.client.execute({
      sql: 'UPDATE p9_wp13_nation_phantoms SET expires_at = ? WHERE owner_player_id = ? AND city_id = 1',
      args: [NOW - 1, guest.playerId],
    });
    const expired = await phantomState(guest);
    expect(expired.cities.find((city) => city.cityId === 1)).toEqual({ cityId: 1, myCount: 0, maxCount: 3 });
    // 过期幻影在状态接口中应标记为 expired，而不是继续显示 active
    expect(expired.phantoms.find((phantom) => phantom.cityId === 1)?.status).toBe('expired');
    const again = parse(Wp13NationPhantomSummonResponseSchema, await summon(guest, 1));
    expect(again.cost).toBe(120);
    expect(again.phantomTimes).toBe(2);
    expect(again.gold).toBe(49880);
    expect(again.phantom.expiresAt).toBe(NOW + 3_600_000);
  });

  it('并发召唤只成功一次：冷却与扣费在同一事务内生效', async () => {
    const guest = await createGuest();
    const [first, second] = await Promise.all([summon(guest, 1), summon(guest, 1)]);
    const codes = [first.statusCode, second.statusCode].sort((a, b) => a - b);
    expect(codes).toEqual([200, 409]);
    const state = await phantomState(guest);
    expect(state.phantomTimes).toBe(1);
    expect(state.phantoms).toHaveLength(1);
    expect(await goldOf(guest)).toBe(49900);
    const ledger = await app.context.db.client.execute({
      sql: 'SELECT amount FROM player_consume_ledger WHERE player_id = ?',
      args: [guest.playerId],
    });
    expect(ledger.rows).toHaveLength(1);
    expect(Number(ledger.rows[0]?.amount)).toBe(100);
  });
});
