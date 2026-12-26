/**
 * Phase 7.5 服务端路由集成测试：
 * 覆盖科举答题（抽题/答题发奖/防重放/每日上限）、主角性别持久化、
 * 洞天福地/皇陵探宝（minLevel 阶梯缩放与每日次数上限）以及 Wave 5 只读配置接口。
 */
import { afterEach, describe, expect, it } from 'vitest';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { FastifyInstance } from 'fastify';
import { AuthResponseSchema } from '@js/shared';
import { buildApp } from '../app.js';

const TEST_JWT_SECRET = 'p7-5-routes-test-secret-0123456789abcdef';
const cleanupApps = new Set<FastifyInstance>();
const cleanupDirs = new Set<string>();

async function openTestApp(): Promise<FastifyInstance> {
  const dir = await mkdtemp(path.join(tmpdir(), 'js-p7-5-routes-'));
  cleanupDirs.add(dir);
  const app = await buildApp({
    logger: false,
    databaseUrl: `file:${path.join(dir, 'p7-5.db')}`,
    jwtSecret: TEST_JWT_SECRET,
    seedGenerator: () => 1,
    heartbeatIntervalMs: 40,
  });
  cleanupApps.add(app);
  return app;
}

async function loginGuest(app: FastifyInstance) {
  const res = await app.inject({ method: 'POST', url: '/api/v1/auth/guest', payload: {} });
  expect(res.statusCode).toBe(201);
  return AuthResponseSchema.parse(JSON.parse(res.body) as unknown);
}

afterEach(async () => {
  for (const app of [...cleanupApps]) {
    cleanupApps.delete(app);
    await app.close().catch(() => undefined);
  }
  await new Promise((resolve) => setTimeout(resolve, 100));
  for (const dir of [...cleanupDirs]) {
    cleanupDirs.delete(dir);
    await rm(dir, { recursive: true, force: true }).catch(() => undefined);
  }
}, 30_000);

describe('Phase 7.5 权威路由（科举、性别、秘境与 Wave 5 配置）', () => {
  it('科举答题：支持抽题与作答发奖，拒绝同日重复作答同一题', async () => {
    const app = await openTestApp();
    const auth = await loginGuest(app);
    await app.context.db.client.execute({
      sql: 'UPDATE players SET level = 18 WHERE id = ?',
      args: [auth.playerId],
    });
    const headers = { authorization: `Bearer ${auth.token}` };

    // Ch.76：科举抽题纳入登录门禁（未带 JWT 401）。
    const anonQuiz = await app.inject({ method: 'GET', url: '/api/v1/p7/quiz/questions?count=5' });
    expect(anonQuiz.statusCode).toBe(401);
    const qRes = await app.inject({ method: 'GET', url: '/api/v1/p7/quiz/questions?count=5', headers });
    expect(qRes.statusCode).toBe(200);
    const qBody = JSON.parse(qRes.body) as { totalBank: number; questions: Array<{ id: string }> };
    expect(qBody.totalBank).toBeGreaterThanOrEqual(400);
    expect(qBody.questions.length).toBe(5);

    const invalidQuery = await app.inject({ method: 'GET', url: '/api/v1/p7/quiz/questions?count=99', headers });
    expect(invalidQuery.statusCode).toBe(400);

    // quiz_1 正确答案为 4（虎牢关之战）
    const firstAns = await app.inject({
      method: 'POST',
      url: '/api/v1/p7/quiz/answer',
      headers,
      payload: { questionId: 'quiz_1', aid: 4 },
    });
    expect(firstAns.statusCode).toBe(200);
    const ansBody = JSON.parse(firstAns.body) as {
      correct: boolean;
      rewardCopper: number;
      rewardSpirit: number;
      dailyAnswered: number;
      dailyLimit: number;
    };
    expect(ansBody.correct).toBe(true);
    expect(ansBody.rewardCopper).toBeGreaterThan(0);
    expect(ansBody.rewardSpirit).toBeGreaterThan(0);
    expect(ansBody.dailyAnswered).toBe(1);
    expect(ansBody.dailyLimit).toBe(20);

    // 同一日重复提交同一题必须被拦截，防刷资源
    const replayAns = await app.inject({
      method: 'POST',
      url: '/api/v1/p7/quiz/answer',
      headers,
      payload: { questionId: 'quiz_1', aid: 4 },
    });
    expect(replayAns.statusCode).toBe(409);
  });

  it('主角性别持久化切换：默认 MALE，切为 FEMALE 后可持久读回', async () => {
    const app = await openTestApp();
    const auth = await loginGuest(app);
    const headers = { authorization: `Bearer ${auth.token}` };

    const initRes = await app.inject({ method: 'GET', url: '/api/v1/p7/hero-main/gender', headers });
    expect(initRes.statusCode).toBe(200);
    expect(JSON.parse(initRes.body)).toEqual({ gender: 'MALE' });

    const setRes = await app.inject({
      method: 'POST',
      url: '/api/v1/p7/hero-main/gender',
      headers,
      payload: { gender: 'FEMALE' },
    });
    expect(setRes.statusCode).toBe(200);
    expect((JSON.parse(setRes.body) as { gender: string }).gender).toBe('FEMALE');

    const readBack = await app.inject({ method: 'GET', url: '/api/v1/p7/hero-main/gender', headers });
    expect(readBack.statusCode).toBe(200);
    expect(JSON.parse(readBack.body)).toEqual({ gender: 'FEMALE' });
  });

  it('洞天福地/皇陵探宝：等级门槛拒绝低等级越级探宝，洞天探索执行每日 10 次上限', async () => {
    const app = await openTestApp();
    const auth = await loginGuest(app);
    await app.context.db.client.execute({
      sql: 'UPDATE players SET level = 18 WHERE id = ?',
      args: [auth.playerId],
    });
    const headers = { authorization: `Bearer ${auth.token}` };

    // Ch.76：洞天/皇陵配置纳入登录门禁（未带 JWT 401）。
    const anonDg = await app.inject({ method: 'GET', url: '/api/v1/p7/dongtian-grave' });
    expect(anonDg.statusCode).toBe(401);
    const dgRes = await app.inject({ method: 'GET', url: '/api/v1/p7/dongtian-grave', headers });
    expect(dgRes.statusCode).toBe(200);
    const dg = JSON.parse(dgRes.body) as {
      dongtians: Array<{ id: string; unlockLevel: number }>;
      graves: Array<{ id: string; minLevel: number }>;
    };
    expect(dg.dongtians.length).toBeGreaterThanOrEqual(14);
    expect(dg.graves.length).toBeGreaterThanOrEqual(23);

    // R3-B：皇陵探宝改为真实地宫挑战（需达到 minLevel 且逐冢解锁），Lv.18 挑战 minLevel=80 的 grave_4 必须被门槛拒绝
    const lockedGraveRes = await app.inject({
      method: 'POST',
      url: '/api/v1/p7/dongtian-grave/explore',
      headers,
      payload: { kind: 'grave', id: 'grave_4' },
    });
    expect(lockedGraveRes.statusCode).toBe(403);
    const lockedBody = JSON.parse(lockedGraveRes.body) as { code?: string; error?: { code?: string } };
    expect(lockedBody.code ?? lockedBody.error?.code).toBe('PREREQUISITE_NOT_MET');

    // 洞天探索（每日限 10 次）：第 1 次返回奖励与次数
    const firstExplore = await app.inject({
      method: 'POST',
      url: '/api/v1/p7/dongtian-grave/explore',
      headers,
      payload: { kind: 'dongtian', id: 'dongtian_1' },
    });
    expect(firstExplore.statusCode).toBe(200);
    const firstBody = JSON.parse(firstExplore.body) as {
      kind: string;
      rewardCopper: number;
      rewardSpirit: number;
      dailyUsed: number;
      dailyLimit: number;
    };
    expect(firstBody.kind).toBe('dongtian');
    expect(firstBody.rewardCopper).toBeGreaterThan(0);
    expect(firstBody.rewardSpirit).toBeGreaterThan(0);
    expect(firstBody.dailyUsed).toBe(1);
    expect(firstBody.dailyLimit).toBe(10);

    // 再探索 9 次到达每日上限 10 次
    for (let i = 0; i < 9; i += 1) {
      const r = await app.inject({
        method: 'POST',
        url: '/api/v1/p7/dongtian-grave/explore',
        headers,
        payload: { kind: 'dongtian', id: 'dongtian_1' },
      });
      expect(r.statusCode).toBe(200);
    }

    // 第 11 次必须被拦截
    const overLimit = await app.inject({
      method: 'POST',
      url: '/api/v1/p7/dongtian-grave/explore',
      headers,
      payload: { kind: 'dongtian', id: 'dongtian_1' },
    });
    expect(overLimit.statusCode).toBe(409);

    // Lv.18 满足 grave_1 minLevel=20？不满足：门槛同样为 403（逐冢解锁前置不在等级不足时暴露）
    const lowLevelGrave = await app.inject({
      method: 'POST',
      url: '/api/v1/p7/dongtian-grave/explore',
      headers,
      payload: { kind: 'grave', id: 'grave_1' },
    });
    expect(lowLevelGrave.statusCode).toBe(403);
  });

  it('Wave 5 只读配置路由返回完整数据', async () => {
    const app = await openTestApp();
    const auth = await loginGuest(app);
    // Ch.75：/p7/progression 归入 WP8 深度养成等级门禁（Lv.30），此处同时发放足够等级。
    await app.context.db.client.execute({
      sql: 'UPDATE players SET level = 30 WHERE id = ?',
      args: [auth.playerId],
    });
    const headers = { authorization: `Bearer ${auth.token}` };
    for (const url of [
      '/api/v1/p7/progression',
      '/api/v1/p7/guild-nation',
      '/api/v1/p7/pvp-coop',
      '/api/v1/p7/items-codex',
    ]) {
      // Ch.76：只读配置路由未登录一律 401。
      const anon = await app.inject({ method: 'GET', url });
      expect(anon.statusCode).toBe(401);
      const res = await app.inject({ method: 'GET', url, headers });
      expect(res.statusCode).toBe(200);
      if (url !== '/api/v1/p7/items-codex') {
        const parsed = JSON.parse(res.body) as { schemaVersion?: number };
        expect(parsed.schemaVersion).toBe(1);
      }
    }

    const codexRes = await app.inject({ method: 'GET', url: '/api/v1/p7/items-codex', headers });
    expect(codexRes.statusCode).toBe(200);
    const codex = JSON.parse(codexRes.body) as { summary: { total: number }; items: Array<{ id: string; name: string }> };
    expect(codex.summary.total).toBeGreaterThanOrEqual(690);
    expect(codex.items.some((item) => /^饰品\d+$/.test(item.name))).toBe(false);
    expect(codex.items.find((i) => i.id === 'item_mat_xuantie')?.name).toBe('玄铁');
  });
});
