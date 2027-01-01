/**
 * Wave M0 PG16 实库集成（默认跳过；仅在提供 TEST_DATABASE_URL 时运行）。
 *
 * 运行方式（仓库根）：
 *   $env:TEST_DATABASE_URL = 'postgresql://jsnext:<password>@127.0.0.1:55432/jsnext_wave_m0_test'
 *   pnpm --filter @js/server exec vitest run --maxWorkers=1 src/__tests__/wave-m0-pg-integration.test.ts
 *
 * 覆盖（TD-SRV-017 / TD-SRV-052）：
 * 1) drizzle-pg 全量迁移后 ensureWp13RequestSchema 在多 handle 上重复执行幂等（幂等键表真实存在于 public schema）；
 * 2) M0-01 建筑加速扣元宝（原版 Building.cs:122-141 ceil(timeSec/1800)）在 PG 事务内生效；
 * 3) M0-02 灵兽技能购买按原版 spirit_skill.price 原价扣费在 PG 事务内生效。
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import {
  AuthResponseSchema,
  BuildingUpgradeResponseSchema,
  PlayerStateResponseSchema,
  SpiritMutationResponseSchema,
} from '@js/shared';

const PG_URL = process.env.TEST_DATABASE_URL ?? '';
const enabled = PG_URL.length > 0;
const describePg = enabled ? describe : describe.skip;
const JWT_SECRET = 'wave-m0-pg-integration-secret-0123456789';
const NOW = Date.UTC(2027, 0, 1, 8, 0, 0);

describePg('M0 PG16 实库集成（TD-SRV-017/052）', () => {
  let app: FastifyInstance;
  let createRepositories: typeof import('../db/repositories.js').createRepositories;

  beforeAll(async () => {
    process.env.DB_DIALECT = 'postgres';
    const { buildApp } = await import('../app.js');
    createRepositories = (await import('../db/repositories.js')).createRepositories;
    app = await buildApp({
      logger: false,
      dialect: 'postgres',
      databaseUrl: PG_URL,
      jwtSecret: JWT_SECRET,
      now: () => NOW,
      authRateLimit: false,
      gmAccount: false,
      gmEnabled: false,
      redisUrl: null,
      tablesDir: '../../data/tables/seed',
    });
  });

  afterAll(async () => {
    await app?.close();
  });

  async function register(username: string) {
    const response = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/register',
      payload: { username, password: 'wave-m0-pg-pass' },
    });
    expect(response.statusCode, response.body).toBe(201);
    const auth = AuthResponseSchema.parse(response.json());
    return { playerId: auth.playerId, headers: { authorization: `Bearer ${auth.token}` } };
  }

  async function setPlayer(
    playerId: string,
    patch: { level?: number; copper?: number; gold?: number },
  ): Promise<void> {
    await app.context.db.withTransaction(async (tx) => {
      await createRepositories(tx).players.update(playerId, { ...patch, updatedAt: NOW });
    });
  }

  async function readState(headers: Record<string, string>) {
    const response = await app.inject({ method: 'GET', url: '/api/v1/player/state', headers });
    expect(response.statusCode, response.body).toBe(200);
    return PlayerStateResponseSchema.parse(response.json());
  }

  it('ensureWp13RequestSchema 在多 handle 上重复执行幂等，p9_wp13_write_requests 与核心业务表真实落库', async () => {
    const clientMod = await import('../db/client.js');
    const { ensureWp13RequestSchema } = await import('../services/wp13-guild-nation.js');
    for (let round = 0; round < 2; round += 1) {
      const handle = await clientMod.createDatabase({ dialect: 'postgres', url: PG_URL });
      try {
        await ensureWp13RequestSchema(handle);
        await ensureWp13RequestSchema(handle);
      } finally {
        if (typeof handle.close === 'function') await handle.close();
      }
    }
    const rows = await app.context.db.client.execute({
      sql: "SELECT table_name FROM information_schema.tables WHERE table_schema = 'public' AND table_name IN ('p9_wp13_write_requests','users','players','player_buildings','p9_wp13_rescue_profiles') ORDER BY table_name",
      args: [],
    });
    const names = rows.rows.map((row) => String((row as Record<string, unknown>).table_name));
    expect(names).toEqual([
      'p9_wp13_rescue_profiles',
      'p9_wp13_write_requests',
      'player_buildings',
      'players',
      'users',
    ]);
  });

  it('M0-01 正向：PG 事务内加速 MAIN_HALL L1→L2 精确扣 copper 800 + gold 1', async () => {
    const guest = await register('m0_pg_capital_ok');
    await setPlayer(guest.playerId, { copper: 2000, gold: 10 });
    const response = await app.inject({
      method: 'POST',
      url: '/api/v1/capital/buildings/MAIN_HALL/upgrade',
      headers: guest.headers,
      payload: { accelerate: true },
    });
    expect(response.statusCode, response.body).toBe(200);
    const parsed = BuildingUpgradeResponseSchema.parse(response.json());
    // ref: data/tables/seed/buildings.json bld_main_hall level=2 copper=800 time=120；Building.cs:139 ceil(120/1800)=1 元宝
    expect(parsed.cost).toEqual({ copper: 800, timeSec: 120, finishAt: NOW });
    expect(parsed.building).toMatchObject({ buildingType: 'MAIN_HALL', level: 2, isUpgrading: false, upgradeFinishAt: null });
    const state = await readState(guest.headers);
    expect(state.player.copper).toBe(1200);
    expect(state.player.gold).toBe(9);
  });

  it('M0-01 负向：PG 事务内 gold=0 时拒绝加速且铜钱/金币/建筑等级不变', async () => {
    const guest = await register('m0_pg_capital_broke');
    await setPlayer(guest.playerId, { copper: 2000, gold: 0 });
    const response = await app.inject({
      method: 'POST',
      url: '/api/v1/capital/buildings/MAIN_HALL/upgrade',
      headers: guest.headers,
      payload: { accelerate: true },
    });
    expect(response.statusCode, response.body).toBe(400);
    const body = response.json() as { code: string; details: { resource: string; required: number; current: number } };
    expect(body.code).toBe('INSUFFICIENT_RESOURCES');
    expect(body.details).toMatchObject({ resource: 'gold', required: 1, current: 0 });
    const state = await readState(guest.headers);
    expect(state.player.copper).toBe(2000);
    expect(state.player.gold).toBe(0);
    expect(state.buildings.find((item) => item.buildingType === 'MAIN_HALL')).toMatchObject({
      level: 1,
      upgradeFinishAt: null,
      isUpgrading: false,
    });
  });

  it('M0-02 正向：PG 事务内购买 skillId=4（原版 price=20）精确扣 20 铜钱并写入已拥有技能', async () => {
    const guest = await register('m0_pg_spirit_ok');
    await setPlayer(guest.playerId, { level: 10, copper: 1500 });
    const response = await app.inject({
      method: 'POST',
      url: '/api/v1/spirits/skills/buy',
      headers: guest.headers,
      payload: { skillId: 4 },
    });
    expect(response.statusCode, response.body).toBe(200);
    const parsed = SpiritMutationResponseSchema.parse(response.json());
    expect(parsed.state.ownedSkillIds).toContain(4);
    // ref: js-origin extracted/tables/device/spirit_skills.json id=4 price=20；SpiritBuySkillUI.cs:238/442 原价扣费
    const state = await readState(guest.headers);
    expect(state.player.copper).toBe(1480);
  });

  it('M0-02 负向：PG 事务内铜钱 19 不足支付 20 时拒绝，余额与技能均不变', async () => {
    const guest = await register('m0_pg_spirit_broke');
    await setPlayer(guest.playerId, { level: 10, copper: 19 });
    const response = await app.inject({
      method: 'POST',
      url: '/api/v1/spirits/skills/buy',
      headers: guest.headers,
      payload: { skillId: 4 },
    });
    expect(response.statusCode, response.body).toBe(400);
    expect((response.json() as { code: string }).code).toBe('INSUFFICIENT_RESOURCES');
    const state = await readState(guest.headers);
    expect(state.player.copper).toBe(19);
    const spirit = await app.inject({ method: 'GET', url: '/api/v1/spirits/state', headers: guest.headers });
    expect(spirit.statusCode, spirit.body).toBe(200);
    const spiritBody = spirit.json() as { ownedSkillIds?: number[]; state?: { ownedSkillIds?: number[] } };
    const owned = spiritBody.ownedSkillIds ?? spiritBody.state?.ownedSkillIds ?? [];
    expect(owned).not.toContain(4);
  });
});
