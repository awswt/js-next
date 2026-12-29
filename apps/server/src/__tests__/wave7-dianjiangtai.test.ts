/**
 * Wave 7E-1 · T7-E72 点将台服务端验收测试。
 * 期望值来自任务单 T7-E72 §2/§4/§5 冻结契约与共享解锁门槛（wp8-progression Lv.30、名将录原版 Lv.80）。
 * ref: 任务单 T7-E72；packages/shared/src/formulas/gameplay-unlocks.ts
 */
import { afterEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { AuthResponseSchema, DianJiangTaiSummaryResponseSchema } from '@js/shared';
import { buildApp } from '../app.js';
import { createRepositories } from '../db/repositories.js';
import { getWp8ProgressionState } from '../services/wp8-progression.js';

const TEST_SECRET = 'wave7-dianjiangtai-test-secret-0123456789';
const BASE_NOW = Date.UTC(2026, 11, 29, 10, 0, 0);

const apps = new Set<FastifyInstance>();

interface Harness {
  app: FastifyInstance;
  playerId: string;
  headers: Record<string, string>;
}

async function openHarness(): Promise<Harness> {
  const app = await buildApp({
    logger: false,
    databaseUrl: ':memory:',
    jwtSecret: TEST_SECRET,
    now: () => BASE_NOW,
    authRateLimit: false,
    gmEnabled: false,
    gmAccount: false,
    redisUrl: null,
  });
  apps.add(app);
  const res = await app.inject({ method: 'POST', url: '/api/v1/auth/guest', payload: {} });
  expect(res.statusCode).toBe(201);
  const auth = AuthResponseSchema.parse(res.json());
  return { app, playerId: auth.playerId, headers: { authorization: `Bearer ${auth.token}` } };
}

async function setLevel(h: Harness, level: number): Promise<void> {
  await h.app.context.db.client.execute({
    sql: 'UPDATE players SET level = ? WHERE id = ?',
    args: [level, h.playerId],
  });
}

async function fetchSummary(h: Harness) {
  return h.app.inject({ method: 'GET', url: '/api/v1/dianjiangtai/summary', headers: h.headers });
}

afterEach(async () => {
  for (const app of [...apps]) {
    apps.delete(app);
    await app.close().catch(() => undefined);
  }
});

describe('T7-E72 点将台服务端', () => {
  // ref: 任务单 T7-E72 §2.2/§5：WP8 解锁 Lv.30；未解锁卡0/1 unlocked=false、playable=true、redCount=0；名将录 Lv.80
  it('Lv.10 玩家：神将录/将星录未解锁，名将录 Lv.80 未解锁且不可进入', async () => {
    const h = await openHarness();
    await setLevel(h, 10);
    const res = await fetchSummary(h);
    expect(res.statusCode, res.body).toBe(200);
    const body = DianJiangTaiSummaryResponseSchema.parse(res.json());
    expect(body.playerLevel).toBe(10);
    expect(body.cards).toHaveLength(3);
    expect(body.cards[0]).toMatchObject({
      key: 'shenjianglu',
      cardIndex: 0,
      unlockLevel: 30,
      unlocked: false,
      playable: true,
      redCount: 0,
    });
    expect(body.cards[0]?.statusText).toContain('Lv.30 解锁');
    expect(body.cards[1]).toMatchObject({
      key: 'jiangxinglu',
      cardIndex: 1,
      unlockLevel: 30,
      unlocked: false,
      playable: true,
      redCount: 0,
    });
    expect(body.cards[1]?.statusText).toContain('Lv.30 解锁');
    expect(body.cards[2]).toMatchObject({
      key: 'mingjianglu',
      cardIndex: 2,
      unlockLevel: 80,
      unlocked: false,
      playable: false,
      redCount: 0,
    });
    // ref: 任务单 T7-E72 §5 名将录未解锁状态文案
    expect(body.cards[2]?.statusText).toBe('Lv.80 解锁');
  });

  // ref: 任务单 T7-E72 §2.2：将星录红点 = max(0, dailyLimit - dailyUsed)，神将录无红点
  it('Lv.30 玩家：神将录/将星录解锁，将星录红点等于 WP8 今日剩余挑战次数', async () => {
    const h = await openHarness();
    await setLevel(h, 30);
    const res = await fetchSummary(h);
    expect(res.statusCode, res.body).toBe(200);
    const body = DianJiangTaiSummaryResponseSchema.parse(res.json());
    expect(body.playerLevel).toBe(30);
    expect(body.cards[0]).toMatchObject({ unlocked: true, playable: true, redCount: 0 });
    expect(body.cards[1]).toMatchObject({ unlocked: true, playable: true });

    const wp8 = await h.app.context.db.withTransaction(async (tx) => {
      const repos = createRepositories(tx);
      return getWp8ProgressionState(repos, h.app.context.tables, h.playerId, BASE_NOW, tx);
    });
    // ref: apps/server/src/services/wp8-progression.ts:666 dailyLimit = challenge_free_times + challenge_times
    const expectedRemaining = Math.max(0, wp8.generalStar.dailyLimit - wp8.generalStar.dailyUsed);
    expect(body.cards[1]?.redCount).toBe(expectedRemaining);
    expect(expectedRemaining).toBeGreaterThan(0);
    expect(body.cards[1]?.redHint).toBe(`今日将星挑战还可进行 ${expectedRemaining} 次`);
    expect(body.cards[2]).toMatchObject({ unlocked: false, playable: false, redCount: 0 });
    expect(body.cards[2]?.statusText).toBe('Lv.80 解锁');
  });

  // ref: 任务单 T7-E72 §5：Lv.85 解锁名将录但仍不可玩，等待原版开放
  it('Lv.85 玩家：名将录解锁但暂不可进入（敬请期待）', async () => {
    const h = await openHarness();
    await setLevel(h, 85);
    const res = await fetchSummary(h);
    expect(res.statusCode, res.body).toBe(200);
    const body = DianJiangTaiSummaryResponseSchema.parse(res.json());
    expect(body.playerLevel).toBe(85);
    expect(body.cards[2]).toEqual({
      key: 'mingjianglu',
      title: '名将录',
      subtitle: '原版 Lv.80 开放的名将集录',
      cardIndex: 2,
      unlockLevel: 80,
      unlocked: true,
      playable: false,
      redCount: 0,
      redHint: '',
      statusText: '敬请期待',
      targetLabel: '敬请期待',
    });
  });

  // ref: 任务单 T7-E72 §5：未登录拒绝；查询只读不修改玩家与 WP8 进度
  it('未登录返回 401，且摘要接口为只读不改变玩家与 WP8 状态', async () => {
    const h = await openHarness();
    await setLevel(h, 30);
    const anon = await h.app.inject({ method: 'GET', url: '/api/v1/dianjiangtai/summary' });
    expect(anon.statusCode).toBe(401);

    const before = await h.app.context.db.client.execute({
      sql: 'SELECT level FROM players WHERE id = ?',
      args: [h.playerId],
    });
    const first = await fetchSummary(h);
    const second = await fetchSummary(h);
    expect(first.statusCode).toBe(200);
    expect(second.statusCode).toBe(200);
    expect(second.json()).toEqual(first.json());
    const after = await h.app.context.db.client.execute({
      sql: 'SELECT level FROM players WHERE id = ?',
      args: [h.playerId],
    });
    expect(after.rows).toEqual(before.rows);

    const wp8 = await h.app.context.db.withTransaction(async (tx) => {
      const repos = createRepositories(tx);
      return getWp8ProgressionState(repos, h.app.context.tables, h.playerId, BASE_NOW, tx);
    });
    // ref: 只读查询后将星当日消耗仍为 0（wp8-progression.ts:155 默认 dailyUsed=0）
    expect(wp8.generalStar.dailyUsed).toBe(0);
  });
});
