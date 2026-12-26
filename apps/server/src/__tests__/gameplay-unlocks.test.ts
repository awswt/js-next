import { describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { AuthResponseSchema, GAMEPLAY_UNLOCKS } from '@js/shared';
import { buildApp } from '../app.js';
import { createRepositories } from '../db/repositories.js';

const TEST_JWT_SECRET = 'p9-wp5a-gameplay-unlocks-test-secret-0123';

async function createTestApp(): Promise<FastifyInstance> {
  return buildApp({
    logger: false,
    databaseUrl: ':memory:',
    jwtSecret: TEST_JWT_SECRET,
    jwtTtlSec: 30 * 86_400,
    now: () => Date.UTC(2026, 11, 22, 8, 0, 0),
    authRateLimit: false,
    gmAccount: false,
    redisUrl: null,
  });
}

async function createGuest(app: FastifyInstance) {
  const res = await app.inject({ method: 'POST', url: '/api/v1/auth/guest', payload: {} });
  expect(res.statusCode).toBe(201);
  return AuthResponseSchema.parse(res.json());
}

async function setPlayerLevel(app: FastifyInstance, playerId: string, level: number) {
  await app.context.db.withTransaction(async (tx) => {
    await createRepositories(tx).players.update(playerId, { level, updatedAt: Date.now() });
  });
}

describe('Phase 9 WP5a: Gameplay level hard-lock enforcement', () => {
  it('blocks locked gameplay routes with HTTP 403 PREREQUISITE_NOT_MET below threshold and allows at threshold', async () => {
    const app = await createTestApp();
    try {
      const auth = await createGuest(app);
      const headers = { authorization: `Bearer ${auth.token}` };

      const cases: Array<{
        feature: keyof typeof GAMEPLAY_UNLOCKS;
        method: 'GET' | 'POST';
        url: string;
        payload?: Record<string, unknown>;
      }> = [
        { feature: 'roster', method: 'GET', url: '/api/v1/codex' },
        { feature: 'growth', method: 'GET', url: '/api/v1/spirits/state' },
        { feature: 'adventure', method: 'GET', url: '/api/v1/maze' },
        { feature: 'equipment', method: 'GET', url: '/api/v1/inventory' },
        { feature: 'recruit', method: 'POST', url: '/api/v1/recruit', payload: { poolId: 'normal', count: 1 } },
        { feature: 'social', method: 'GET', url: '/api/v1/welfare' },
        { feature: 'social', method: 'POST', url: '/api/v1/player/checkin', payload: {} },
        { feature: 'arena', method: 'GET', url: '/api/v1/arena/ranking' },
        // Wave R3 S1-5：旧 /api/v1/p7/state 已随旧神器/宝石/符文双轨下线，法宝/宝石/符石统一由 WP10 /api/v1/wp10/state 守卫。
        { feature: 'p7-pve-towers', method: 'GET', url: '/api/v1/p7/pve-towers/state' },
        { feature: 'convoy', method: 'GET', url: '/api/v1/convoy/state' },
        { feature: 'world-map', method: 'GET', url: '/api/v1/world/map' },
        { feature: 'god-list', method: 'GET', url: '/api/v1/god-list/state' },
      ];

      for (const tc of cases) {
        const required = GAMEPLAY_UNLOCKS[tc.feature];
        await setPlayerLevel(app, auth.playerId, required - 1);
        const lockedRes = await app.inject({
          method: tc.method,
          url: tc.url,
          headers,
          payload: tc.payload,
        });
        expect(lockedRes.statusCode, `${tc.url} at Lv.${required - 1}`).toBe(403);
        const body = lockedRes.json() as {
          code: string;
          details?: { feature?: string; requiredLevel?: number; currentLevel?: number };
        };
        expect(body.code).toBe('PREREQUISITE_NOT_MET');
        expect(body.details).toEqual({
          feature: tc.feature,
          requiredLevel: required,
          currentLevel: required - 1,
        });

        await setPlayerLevel(app, auth.playerId, required);
        const unlockedRes = await app.inject({
          method: tc.method,
          url: tc.url,
          headers,
          payload: tc.payload,
        });
        // At threshold, middleware passes (may be 200 or domain error like INSUFFICIENT_RESOURCES, never 403 PREREQUISITE_NOT_MET)
        expect(unlockedRes.statusCode, `${tc.url} at Lv.${required}`).not.toBe(403);
      }

      // Phase 9.6 WP1: 主城建筑升级与单建筑收菜同样执行等级硬锁
      await setPlayerLevel(app, auth.playerId, 7);
      const lockedForge = await app.inject({
        method: 'POST',
        url: '/api/v1/capital/buildings/FORGE/upgrade',
        headers,
        payload: {},
      });
      expect(lockedForge.statusCode).toBe(403);
      expect((lockedForge.json() as { code: string }).code).toBe('PREREQUISITE_NOT_MET');

      await setPlayerLevel(app, auth.playerId, 9);
      const lockedRecruitHall = await app.inject({
        method: 'POST',
        url: '/api/v1/capital/buildings/RECRUIT_HALL/upgrade',
        headers,
        payload: {},
      });
      expect(lockedRecruitHall.statusCode).toBe(403);
      expect((lockedRecruitHall.json() as { code: string }).code).toBe('PREREQUISITE_NOT_MET');
    } finally {
      await app.close();
    }
  });
});
