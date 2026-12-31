/**
 * F-12 科举答题结算奖励权威服务端集成测试（SQLite 迁移 + 三档阈值 + 单领幂等 + VIP3 全领扣金 + 并发防双领）。
 */
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { FastifyInstance } from 'fastify';
import { afterEach, describe, expect, it } from 'vitest';
import {
  AuthResponseSchema,
  QUIZ_TAKE_ALL_COST,
  QuizAnswerResponseSchema,
  QuizBonusResponseSchema,
  QuizQuestionsResponseSchema,
  QuizStateResponseSchema,
} from '@js/shared';
import { buildApp } from '../app.js';

interface QuizSeedRow {
  id: string;
  correctAid: number;
  rewardCopper: number;
  rewardSpirit: number;
}

const TEST_JWT_SECRET = 'parity-f12-quiz-bonus-secret-0123456789abcdef';
const cleanupApps = new Set<FastifyInstance>();
const cleanupDirs = new Set<string>();

let cachedSeedPromise: Promise<Map<string, QuizSeedRow>> | null = null;
async function getQuizSeedMap(): Promise<Map<string, QuizSeedRow>> {
  if (!cachedSeedPromise) {
    cachedSeedPromise = (async () => {
      const seedPath = path.resolve(import.meta.dirname, '../../../../data/tables/seed/p7-quiz.json');
      const rows = JSON.parse(await readFile(seedPath, 'utf8')) as QuizSeedRow[];
      return new Map(rows.map((row) => [row.id, row]));
    })();
  }
  return cachedSeedPromise;
}

async function openTestApp(): Promise<FastifyInstance> {
  const dir = await mkdtemp(path.join(tmpdir(), 'js-parity-f12-'));
  cleanupDirs.add(dir);
  const app = await buildApp({
    logger: false,
    databaseUrl: `file:${path.join(dir, 'f12.db')}`,
    jwtSecret: TEST_JWT_SECRET,
    seedGenerator: () => 42,
    heartbeatIntervalMs: 40,
  });
  cleanupApps.add(app);
  return app;
}

async function createQuizPlayer(
  app: FastifyInstance,
  options: { vipLevel?: number; gold?: number; copper?: number } = {},
) {
  const res = await app.inject({ method: 'POST', url: '/api/v1/auth/guest', payload: {} });
  expect(res.statusCode).toBe(201);
  const auth = AuthResponseSchema.parse(JSON.parse(res.body) as unknown);
  await app.context.db.client.execute({
    sql: 'UPDATE players SET level = 18, vip_level = ?, gold = ?, copper = ? WHERE id = ?',
    args: [options.vipLevel ?? 0, options.gold ?? 100, options.copper ?? 0, auth.playerId],
  });
  return {
    playerId: auth.playerId,
    headers: { authorization: `Bearer ${auth.token}` },
  };
}

async function playRound(
  app: FastifyInstance,
  headers: Record<string, string>,
  count: number,
  targetCorrect: number,
) {
  const seedMap = await getQuizSeedMap();
  const qRes = await app.inject({
    method: 'GET',
    url: `/api/v1/p7/quiz/questions?count=${count}`,
    headers,
  });
  expect(qRes.statusCode).toBe(200);
  const qBody = QuizQuestionsResponseSchema.parse(JSON.parse(qRes.body) as unknown);
  expect(qBody.roundId).toBeTruthy();
  const roundId = qBody.roundId!;

  let expectedPerQuestionCopper = 0;
  let lastAnswer = null;
  for (let i = 0; i < qBody.questions.length; i += 1) {
    const q = qBody.questions[i]!;
    const seed = seedMap.get(q.id)!;
    const shouldBeCorrect = i < targetCorrect;
    const aid = shouldBeCorrect ? seed.correctAid : ((seed.correctAid % q.options.length) + 1);
    if (shouldBeCorrect) {
      expectedPerQuestionCopper += seed.rewardCopper;
    }
    const aRes = await app.inject({
      method: 'POST',
      url: '/api/v1/p7/quiz/answer',
      headers,
      payload: { questionId: q.id, aid, roundId },
    });
    expect(aRes.statusCode).toBe(200);
    lastAnswer = QuizAnswerResponseSchema.parse(JSON.parse(aRes.body) as unknown);
  }
  return { roundId, expectedPerQuestionCopper, lastAnswer: lastAnswer! };
}

async function readReputation(app: FastifyInstance, playerId: string): Promise<number> {
  const res = await app.context.db.client.execute({
    sql: 'SELECT reputation FROM player_reputation WHERE player_id = ?',
    args: [playerId],
  });
  return Number(res.rows[0]?.reputation ?? 0);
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

describe('F-12 科举答题结算奖励（SQLite 双保险验证）', () => {
  it('100% 满分 -> rank 1（1~3 档）：单领 +50000 钱币 / +20 声望，且叠加每题奖励与幂等重放', async () => {
    const app = await openTestApp();
    const { playerId, headers } = await createQuizPlayer(app, { vipLevel: 0, gold: 0, copper: 0 });

    // 未抽题时只读投影返回 idle
    const idleRes = await app.inject({ method: 'GET', url: '/api/v1/p7/quiz/state', headers });
    expect(idleRes.statusCode).toBe(200);
    const idle = QuizStateResponseSchema.parse(JSON.parse(idleRes.body) as unknown);
    expect(idle.bonusState).toBe('idle');
    expect(idle.roundId).toBeNull();
    expect(idle.canTakeAll).toBe(false);

    const { roundId, expectedPerQuestionCopper, lastAnswer } = await playRound(app, headers, 5, 5);
    expect(lastAnswer.scoreRank).toBe(1);
    expect(lastAnswer.bonusPending).toBe(true);
    expect(lastAnswer.tierBonus).toEqual([
      { idtreasure_type: 4, type: 'COPPER', param1: 50000, label: '钱币' },
      { idtreasure_type: 18, type: 'REPUTATION', param1: 20, label: '声望' },
    ]);

    const stateRes = await app.inject({ method: 'GET', url: '/api/v1/p7/quiz/state', headers });
    expect(stateRes.statusCode).toBe(200);
    const state = QuizStateResponseSchema.parse(JSON.parse(stateRes.body) as unknown);
    expect(state.roundId).toBe(roundId);
    expect(state.bonusPending).toBe(true);
    expect(state.scoreRank).toBe(1);

    // 首次单领（pick=2 仅记录审计，三箱同奖）
    const claimRes = await app.inject({
      method: 'POST',
      url: '/api/v1/p7/quiz/bonus',
      headers,
      payload: { roundId, rate: 0, pick: 2 },
    });
    expect(claimRes.statusCode).toBe(200);
    const claim = QuizBonusResponseSchema.parse(JSON.parse(claimRes.body) as unknown);
    expect(claim.alreadyClaimed).toBe(false);
    expect(claim.cost).toBe(0);
    expect(claim.pick).toBe(2);
    expect(claim.scoreRank).toBe(1);
    expect(claim.bonus).toEqual([
      { idtreasure_type: 4, type: 'COPPER', param1: 50000, label: '钱币' },
      { idtreasure_type: 18, type: 'REPUTATION', param1: 20, label: '声望' },
    ]);
    expect(claim.playerState.player.copper).toBe(expectedPerQuestionCopper + 50000);
    expect(await readReputation(app, playerId)).toBe(20);

    // 重复领奖幂等返回 alreadyClaimed=true，不重复加钱/声望
    const replayRes = await app.inject({
      method: 'POST',
      url: '/api/v1/p7/quiz/bonus',
      headers,
      payload: { roundId, rate: 0, pick: 0 },
    });
    expect(replayRes.statusCode).toBe(200);
    const replay = QuizBonusResponseSchema.parse(JSON.parse(replayRes.body) as unknown);
    expect(replay.alreadyClaimed).toBe(true);
    expect(replay.pick).toBe(2);
    expect(replay.playerState.player.copper).toBe(expectedPerQuestionCopper + 50000);
    expect(await readReputation(app, playerId)).toBe(20);

    // 核查 reward_ledger 仅记录 1 笔 quiz_bonus
    const ledger = await app.context.db.client.execute({
      sql: 'SELECT COUNT(*) AS cnt FROM reward_ledger WHERE player_id = ? AND source_type = ? AND source_id = ?',
      args: [playerId, 'quiz_bonus', roundId],
    });
    expect(Number(ledger.rows[0]?.cnt ?? 0)).toBe(1);
  });

  it('70%（7/10）-> rank 4（4~10 档）；69% 以下（6/10）-> rank 11（11~1000 档）', async () => {
    const app = await openTestApp();

    // 7/10 = 70%
    const p1 = await createQuizPlayer(app, { vipLevel: 0, gold: 0, copper: 0 });
    const r70 = await playRound(app, p1.headers, 10, 7);
    expect(r70.lastAnswer.scoreRank).toBe(4);
    const c70 = await app.inject({
      method: 'POST',
      url: '/api/v1/p7/quiz/bonus',
      headers: p1.headers,
      payload: { roundId: r70.roundId, rate: 0, pick: 1 },
    });
    expect(c70.statusCode).toBe(200);
    const body70 = QuizBonusResponseSchema.parse(JSON.parse(c70.body) as unknown);
    expect(body70.bonus).toEqual([
      { idtreasure_type: 4, type: 'COPPER', param1: 20000, label: '钱币' },
      { idtreasure_type: 18, type: 'REPUTATION', param1: 10, label: '声望' },
    ]);
    expect(body70.playerState.player.copper).toBe(r70.expectedPerQuestionCopper + 20000);
    expect(await readReputation(app, p1.playerId)).toBe(10);

    // 6/10 = 60%
    const p2 = await createQuizPlayer(app, { vipLevel: 0, gold: 0, copper: 0 });
    const r60 = await playRound(app, p2.headers, 10, 6);
    expect(r60.lastAnswer.scoreRank).toBe(11);
    const c60 = await app.inject({
      method: 'POST',
      url: '/api/v1/p7/quiz/bonus',
      headers: p2.headers,
      payload: { roundId: r60.roundId, rate: 0, pick: 0 },
    });
    expect(c60.statusCode).toBe(200);
    const body60 = QuizBonusResponseSchema.parse(JSON.parse(c60.body) as unknown);
    expect(body60.bonus).toEqual([
      { idtreasure_type: 4, type: 'COPPER', param1: 5000, label: '钱币' },
    ]);
    expect(body60.playerState.player.copper).toBe(r60.expectedPerQuestionCopper + 5000);
    expect(await readReputation(app, p2.playerId)).toBe(0);
  });

  it('未完成答题拦截 QUIZ_BONUS_NOT_PENDING；VIP<3 拦截；余额不足不扣不发；VIP3 全领并发双发只扣 50 发 3×', async () => {
    const app = await openTestApp();

    // 1. 抽题后未答完就领奖 -> QUIZ_BONUS_NOT_PENDING
    const p0 = await createQuizPlayer(app, { vipLevel: 3, gold: 200, copper: 0 });
    const q0 = QuizQuestionsResponseSchema.parse(
      JSON.parse(
        (await app.inject({ method: 'GET', url: '/api/v1/p7/quiz/questions?count=3', headers: p0.headers })).body,
      ) as unknown,
    );
    const premature = await app.inject({
      method: 'POST',
      url: '/api/v1/p7/quiz/bonus',
      headers: p0.headers,
      payload: { roundId: q0.roundId, rate: 0, pick: 0 },
    });
    expect(premature.statusCode).toBe(409);
    expect((JSON.parse(premature.body) as { code: string }).code).toBe(
      'QUIZ_BONUS_NOT_PENDING',
    );

    // 2. VIP < 3 全领拒绝且不扣不发
    const pLowVip = await createQuizPlayer(app, { vipLevel: 2, gold: 200, copper: 0 });
    const rLowVip = await playRound(app, pLowVip.headers, 5, 5);
    const vipReject = await app.inject({
      method: 'POST',
      url: '/api/v1/p7/quiz/bonus',
      headers: pLowVip.headers,
      payload: { roundId: rLowVip.roundId, rate: 1, pick: 0 },
    });
    expect(vipReject.statusCode).toBe(403);
    expect((JSON.parse(vipReject.body) as { code: string }).code).toBe(
      'QUIZ_BONUS_VIP_REQUIRED',
    );
    const pLowVipRow = await app.context.db.client.execute({
      sql: 'SELECT gold, copper FROM players WHERE id = ?',
      args: [pLowVip.playerId],
    });
    expect(Number(pLowVipRow.rows[0]?.gold)).toBe(200);
    expect(Number(pLowVipRow.rows[0]?.copper)).toBe(rLowVip.expectedPerQuestionCopper);

    // 3. VIP >= 3 但元宝不足 50 -> QUIZ_BONUS_COST_NOT_ENOUGH，不扣不发
    const pPoor = await createQuizPlayer(app, { vipLevel: 3, gold: 49, copper: 0 });
    const rPoor = await playRound(app, pPoor.headers, 5, 5);
    const poorReject = await app.inject({
      method: 'POST',
      url: '/api/v1/p7/quiz/bonus',
      headers: pPoor.headers,
      payload: { roundId: rPoor.roundId, rate: 1, pick: 0 },
    });
    expect(poorReject.statusCode).toBe(400);
    expect((JSON.parse(poorReject.body) as { code: string }).code).toBe(
      'QUIZ_BONUS_COST_NOT_ENOUGH',
    );
    const pPoorRow = await app.context.db.client.execute({
      sql: 'SELECT gold, copper FROM players WHERE id = ?',
      args: [pPoor.playerId],
    });
    expect(Number(pPoorRow.rows[0]?.gold)).toBe(49);
    expect(Number(pPoorRow.rows[0]?.copper)).toBe(rPoor.expectedPerQuestionCopper);
    expect(await readReputation(app, pPoor.playerId)).toBe(0);

    // 4. VIP >= 3 元宝充足，并发双发 Promise.all -> 只扣 1 次 50 元宝，只发 1 次 3×（150000 钱币 + 60 声望）
    const pVip = await createQuizPlayer(app, { vipLevel: 3, gold: 120, copper: 0 });
    const rVip = await playRound(app, pVip.headers, 5, 5);
    const [resA, resB] = await Promise.all([
      app.inject({
        method: 'POST',
        url: '/api/v1/p7/quiz/bonus',
        headers: pVip.headers,
        payload: { roundId: rVip.roundId, rate: 1, pick: 1 },
      }),
      app.inject({
        method: 'POST',
        url: '/api/v1/p7/quiz/bonus',
        headers: pVip.headers,
        payload: { roundId: rVip.roundId, rate: 1, pick: 2 },
      }),
    ]);
    expect(resA.statusCode).toBe(200);
    expect(resB.statusCode).toBe(200);
    const parsedA = QuizBonusResponseSchema.parse(JSON.parse(resA.body) as unknown);
    const parsedB = QuizBonusResponseSchema.parse(JSON.parse(resB.body) as unknown);
    expect([parsedA.alreadyClaimed, parsedB.alreadyClaimed].sort()).toEqual([false, true]);
    expect(parsedA.bonus).toEqual([
      { idtreasure_type: 4, type: 'COPPER', param1: 150000, label: '钱币' },
      { idtreasure_type: 18, type: 'REPUTATION', param1: 60, label: '声望' },
    ]);
    expect(parsedB.bonus).toEqual(parsedA.bonus);

    const pVipRow = await app.context.db.client.execute({
      sql: 'SELECT gold, copper FROM players WHERE id = ?',
      args: [pVip.playerId],
    });
    expect(Number(pVipRow.rows[0]?.gold)).toBe(120 - QUIZ_TAKE_ALL_COST);
    expect(Number(pVipRow.rows[0]?.copper)).toBe(rVip.expectedPerQuestionCopper + 150000);
    expect(await readReputation(app, pVip.playerId)).toBe(60);

    // 验证消费账本与奖励账本各仅写入 1 条
    const consumeCnt = await app.context.db.client.execute({
      sql: 'SELECT COUNT(*) AS cnt FROM player_consume_ledger WHERE player_id = ? AND product_kind = ? AND product_ref_id = ?',
      args: [pVip.playerId, 'quiz_bonus_all', rVip.roundId],
    });
    expect(Number(consumeCnt.rows[0]?.cnt ?? 0)).toBe(1);
    const rewardCnt = await app.context.db.client.execute({
      sql: 'SELECT COUNT(*) AS cnt FROM reward_ledger WHERE player_id = ? AND source_type = ? AND source_id = ?',
      args: [pVip.playerId, 'quiz_bonus', rVip.roundId],
    });
    expect(Number(rewardCnt.rows[0]?.cnt ?? 0)).toBe(1);
  });
});
