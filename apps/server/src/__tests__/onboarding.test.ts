import { eq } from 'drizzle-orm';
import { afterEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../app.js';
import { players } from '../db/schema.js';

describe('Phase 9.6 WP3: 服务端渐进解锁检测与操作指引持久化', () => {
  const apps: FastifyInstance[] = [];

  afterEach(async () => {
    while (apps.length > 0) {
      const app = apps.pop();
      if (app) await app.close();
    }
  });

  async function createTestApp(): Promise<FastifyInstance> {
    const app = await buildApp({
      databaseUrl: ':memory:',
      logger: false,
      gmAccount: false,
      redisUrl: null,
      authRateLimit: false,
    });
    apps.push(app);
    return app;
  }

  async function registerPlayer(app: FastifyInstance, username: string) {
    const res = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/register',
      payload: { username, password: 'Password123!', name: username },
    });
    expect(res.statusCode).toBe(201);
    const body = res.json() as { token: string; playerId: string };
    return body;
  }

  it('新账号 Lv.1 首次拉取快照返回 guide_first_battle，升级到 Lv.4 与 Lv.8 精准捕获新解锁并支持 ack 持久化', async () => {
    const app = await createTestApp();
    const { token, playerId } = await registerPlayer(app, 'p96_newbie_1');

    // 1. Lv.1 首次拉取快照
    const res1 = await app.inject({
      method: 'GET',
      url: '/api/v1/player/state',
      headers: { authorization: `Bearer ${token}` },
    });
    expect(res1.statusCode).toBe(200);
    const state1 = res1.json();
    expect(state1.onboarding).toBeDefined();
    expect(state1.onboarding.newlyUnlocked).toEqual([]);
    expect(state1.onboarding.unseenFeatures).toEqual([]);
    expect(state1.onboarding.pendingGuideId).toBe('guide_first_battle');

    // 2. 升级至 Lv.4（跨过 roster Lv.3 与 growth Lv.4）
    await app.context.db.db.update(players).set({ level: 4 }).where(eq(players.id, playerId));
    const res4 = await app.inject({
      method: 'GET',
      url: '/api/v1/player/state',
      headers: { authorization: `Bearer ${token}` },
    });
    expect(res4.statusCode).toBe(200);
    const state4 = res4.json();
    expect(state4.onboarding.newlyUnlocked).toContain('roster');
    expect(state4.onboarding.newlyUnlocked).toContain('growth');
    expect(state4.onboarding.unseenFeatures).toContain('growth');

    // 3. ackUnlock + markSeen + skipGuide
    const ackRes = await app.inject({
      method: 'POST',
      url: '/api/v1/onboarding/ack',
      headers: { authorization: `Bearer ${token}` },
      payload: {
        ackUnlock: 'growth',
        markSeen: 'growth',
        skipGuide: 'guide_first_battle',
      },
    });
    expect(ackRes.statusCode).toBe(200);
    const ackBody = ackRes.json();
    expect(ackBody.onboarding.newlyUnlocked).not.toContain('growth');
    expect(ackBody.onboarding.unseenFeatures).not.toContain('growth');
    expect(ackBody.onboarding.completedGuides).toContain('guide_first_battle');
    expect(ackBody.onboarding.pendingGuideId).toBe('guide_formation_slot');

    // 4. 再次升级至 Lv.8（跨过 equipment Lv.8，且不混入无独立入口的子功能 city-patrol/puzzle）
    await app.context.db.db.update(players).set({ level: 8 }).where(eq(players.id, playerId));
    const res8 = await app.inject({
      method: 'GET',
      url: '/api/v1/player/state',
      headers: { authorization: `Bearer ${token}` },
    });
    const state8 = res8.json();
    expect(state8.onboarding.newlyUnlocked).toContain('equipment');
    expect(state8.onboarding.newlyUnlocked).not.toContain('growth');
    expect(state8.onboarding.newlyUnlocked).not.toContain('city-patrol');
    expect(state8.onboarding.newlyUnlocked).not.toContain('puzzle');
    expect(state8.onboarding.unseenFeatures).not.toContain('city-patrol');
    expect(state8.onboarding.unseenFeatures).not.toContain('puzzle');
  });

  it('存量老账号（首次同步已达 Lv.20）静默回填不刷屏，后续升至 Lv.23 时正常触发通天降魔解锁与指引', async () => {
    const app = await createTestApp();
    const { token, playerId } = await registerPlayer(app, 'p96_legacy_20');

    // 模拟老账号在 P9.6 上线前已达到 Lv.20（此前无 player_onboarding_state 记录）
    await app.context.db.db.update(players).set({ level: 20 }).where(eq(players.id, playerId));

    const res20 = await app.inject({
      method: 'GET',
      url: '/api/v1/player/state',
      headers: { authorization: `Bearer ${token}` },
    });
    expect(res20.statusCode).toBe(200);
    const state20 = res20.json();
    expect(state20.onboarding.newlyUnlocked).toEqual([]);
    expect(state20.onboarding.unseenFeatures).toEqual([]);
    expect(state20.onboarding.pendingGuideId).toBeNull();

    // 老账号继续升级到 Lv.23（通天降魔解锁）
    await app.context.db.db.update(players).set({ level: 23 }).where(eq(players.id, playerId));
    const res23 = await app.inject({
      method: 'GET',
      url: '/api/v1/player/state',
      headers: { authorization: `Bearer ${token}` },
    });
    expect(res23.statusCode).toBe(200);
    const state23 = res23.json();
    expect(state23.onboarding.newlyUnlocked).toContain('p7-pve-towers');
    expect(state23.onboarding.unseenFeatures).toContain('p7-pve-towers');
    expect(state23.onboarding.pendingGuideId).toBe('guide_pve_tower');
  });
});
