/**
 * F-12 科举答题结算奖励权威服务端集成测试（含 2026-12-31 独立审计 P0/P1/P2 全量回归）：
 * - 三档阈值（10/10 -> rank 1、7/10 -> rank 4、6/10 -> rank 11）、单领幂等与 VIP3 并发全领；
 * - P0-1：GET /questions 纯只读不建轮次防 count=1 刷奖；POST /round 锁 10 题、每日 1 轮、复用进行中不重置、尾数题额不建死局；
 * - P1-1：抽题严格排除当日已作答题目；
 * - P1-2：单事务先锁玩家行，并发答错不丢更新、最后一题并发不吞题额、日上限 20 不越界；
 * - P1-3 & P2-1：待领宝箱禁重开跳过，跨 UTC 零点仍可见且可领。
 */
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { FastifyInstance } from 'fastify';
import { afterEach, describe, expect, it } from 'vitest';
import {
  AuthResponseSchema,
  QUIZ_DAILY_LIMIT,
  QUIZ_ROUND_SIZE,
  QUIZ_TAKE_ALL_COST,
  QuizAnswerResponseSchema,
  QuizBonusResponseSchema,
  QuizQuestionsResponseSchema,
  QuizRoundResponseSchema,
  QuizStateResponseSchema,
} from '@js/shared';
import { buildApp } from '../app.js';

interface QuizSeedRow {
  id: string;
  correctAid: number;
  rewardCopper: number;
  rewardSpirit: number;
  options: Array<{ aid: number; text: string }>;
}

const TEST_JWT_SECRET = 'parity-f12-quiz-bonus-secret-0123456789abcdef';
const cleanupApps = new Set<FastifyInstance>();
const cleanupDirs = new Set<string>();

let cachedSeedPromise: Promise<{ list: QuizSeedRow[]; byId: Map<string, QuizSeedRow> }> | null = null;
async function getQuizSeed() {
  if (!cachedSeedPromise) {
    cachedSeedPromise = (async () => {
      const seedPath = path.resolve(import.meta.dirname, '../../../../data/tables/seed/p7-quiz.json');
      const list = JSON.parse(await readFile(seedPath, 'utf8')) as QuizSeedRow[];
      return { list, byId: new Map(list.map((row) => [row.id, row])) };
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

function pickAid(seed: QuizSeedRow, shouldBeCorrect: boolean): number {
  return shouldBeCorrect ? seed.correctAid : ((seed.correctAid % seed.options.length) + 1);
}

async function playOfficialRound(
  app: FastifyInstance,
  headers: Record<string, string>,
  targetCorrect: number,
  extraPayload: Record<string, unknown> = {},
) {
  const { byId } = await getQuizSeed();
  const rRes = await app.inject({
    method: 'POST',
    url: '/api/v1/p7/quiz/round',
    headers,
    payload: extraPayload,
  });
  expect(rRes.statusCode).toBe(200);
  const rBody = QuizRoundResponseSchema.parse(JSON.parse(rRes.body) as unknown);
  expect(rBody.roundStatus).toBe('in_progress');
  expect(rBody.roundId).toBeTruthy();
  expect(rBody.totalQuestions).toBe(QUIZ_ROUND_SIZE);
  expect(rBody.questions).toHaveLength(QUIZ_ROUND_SIZE);
  const roundId = rBody.roundId!;

  let expectedPerQuestionCopper = 0;
  let lastAnswer = null;
  for (let i = 0; i < rBody.questions.length; i += 1) {
    const q = rBody.questions[i]!;
    const seed = byId.get(q.id)!;
    const shouldBeCorrect = i < targetCorrect;
    if (shouldBeCorrect) expectedPerQuestionCopper += seed.rewardCopper;
    const aRes = await app.inject({
      method: 'POST',
      url: '/api/v1/p7/quiz/answer',
      headers,
      payload: { questionId: q.id, aid: pickAid(seed, shouldBeCorrect), roundId },
    });
    expect(aRes.statusCode).toBe(200);
    lastAnswer = QuizAnswerResponseSchema.parse(JSON.parse(aRes.body) as unknown);
  }
  return {
    roundId,
    questions: rBody.questions,
    expectedPerQuestionCopper,
    lastAnswer: lastAnswer!,
  };
}

async function readReputation(app: FastifyInstance, playerId: string): Promise<number> {
  const res = await app.context.db.client.execute({
    sql: 'SELECT reputation FROM player_reputation WHERE player_id = ?',
    args: [playerId],
  });
  return Number(res.rows[0]?.reputation ?? 0);
}

async function countSessions(app: FastifyInstance, playerId: string): Promise<number> {
  const res = await app.context.db.client.execute({
    sql: 'SELECT COUNT(*) AS cnt FROM p9_quiz_session WHERE player_id = ?',
    args: [playerId],
  });
  return Number(res.rows[0]?.cnt ?? 0);
}

async function readAnsweredIds(app: FastifyInstance, playerId: string): Promise<Set<string>> {
  const res = await app.context.db.client.execute({
    sql: 'SELECT question_id FROM p7_quiz_daily_answers WHERE player_id = ?',
    args: [playerId],
  });
  return new Set(res.rows.map((r) => String(r.question_id)));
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
  it('100% 满分（10/10）-> rank 1：单领 +50000 钱币 / +20 声望，叠加每题奖励且幂等重放，每日限 1 轮', async () => {
    const app = await openTestApp();
    const { playerId, headers } = await createQuizPlayer(app, { vipLevel: 0, gold: 0, copper: 0 });

    // 未开局时只读投影返回 idle
    const idleRes = await app.inject({ method: 'GET', url: '/api/v1/p7/quiz/state', headers });
    expect(idleRes.statusCode).toBe(200);
    const idle = QuizStateResponseSchema.parse(JSON.parse(idleRes.body) as unknown);
    expect(idle.bonusState).toBe('idle');
    expect(idle.roundId).toBeNull();
    expect(idle.canTakeAll).toBe(false);
    expect(idle.dailyBonusClaimed).toBe(false);

    // 即使客户端恶意传入 count=1，服务端仍权威锁定 10 题
    const { roundId, expectedPerQuestionCopper, lastAnswer } = await playOfficialRound(
      app,
      headers,
      10,
      { count: 1 },
    );
    expect(lastAnswer.scoreRank).toBe(1);
    expect(lastAnswer.bonusPending).toBe(true);
    expect(lastAnswer.tierBonus).toEqual([
      { idtreasure_type: 4, type: 'COPPER', param1: 50000, label: '钱币' },
      { idtreasure_type: 18, type: 'REPUTATION', param1: 20, label: '声望' },
    ]);

    // P1-3：待领态调用 POST /round 严禁跳过待领宝箱新建轮次
    const blockedRoundRes = await app.inject({
      method: 'POST',
      url: '/api/v1/p7/quiz/round',
      headers,
      payload: {},
    });
    expect(blockedRoundRes.statusCode).toBe(200);
    const blockedRound = QuizRoundResponseSchema.parse(JSON.parse(blockedRoundRes.body) as unknown);
    expect(blockedRound.roundStatus).toBe('pending');
    expect(blockedRound.roundId).toBe(roundId);
    expect(blockedRound.questions).toEqual([]);
    expect(await countSessions(app, playerId)).toBe(1);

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
    expect(claim.playerState.player.copper).toBe(expectedPerQuestionCopper + 50000);
    expect(await readReputation(app, playerId)).toBe(20);

    // 重复领奖幂等返回 alreadyClaimed=true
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

    // 当日已领满 1 轮：再次调 POST /round 仅返回练习题（roundId = null），不建新会话
    const secondRoundRes = await app.inject({
      method: 'POST',
      url: '/api/v1/p7/quiz/round',
      headers,
      payload: {},
    });
    expect(secondRoundRes.statusCode).toBe(200);
    const secondRound = QuizRoundResponseSchema.parse(JSON.parse(secondRoundRes.body) as unknown);
    expect(secondRound.roundStatus).toBe('daily_bonus_claimed');
    expect(secondRound.roundId).toBeNull();
    expect(secondRound.dailyBonusClaimed).toBe(true);
    expect(secondRound.questions).toHaveLength(10);
    expect(await countSessions(app, playerId)).toBe(1);

    // P1-1：练习抽题与当日已作答题目交集为 0
    const answered = await readAnsweredIds(app, playerId);
    expect(answered.size).toBe(10);
    for (const q of secondRound.questions) {
      expect(answered.has(q.id)).toBe(false);
    }

    const ledger = await app.context.db.client.execute({
      sql: 'SELECT COUNT(*) AS cnt FROM reward_ledger WHERE player_id = ? AND source_type = ? AND source_id = ?',
      args: [playerId, 'quiz_bonus', roundId],
    });
    expect(Number(ledger.rows[0]?.cnt ?? 0)).toBe(1);
  });

  it('70%（7/10）-> rank 4；60%（6/10）-> rank 11', async () => {
    const app = await openTestApp();

    const p1 = await createQuizPlayer(app, { vipLevel: 0, gold: 0, copper: 0 });
    const r70 = await playOfficialRound(app, p1.headers, 7);
    expect(r70.lastAnswer.scoreRank).toBe(4);
    const body70 = QuizBonusResponseSchema.parse(
      JSON.parse(
        (
          await app.inject({
            method: 'POST',
            url: '/api/v1/p7/quiz/bonus',
            headers: p1.headers,
            payload: { roundId: r70.roundId, rate: 0, pick: 1 },
          })
        ).body,
      ) as unknown,
    );
    expect(body70.bonus).toEqual([
      { idtreasure_type: 4, type: 'COPPER', param1: 20000, label: '钱币' },
      { idtreasure_type: 18, type: 'REPUTATION', param1: 10, label: '声望' },
    ]);
    expect(body70.playerState.player.copper).toBe(r70.expectedPerQuestionCopper + 20000);
    expect(await readReputation(app, p1.playerId)).toBe(10);

    const p2 = await createQuizPlayer(app, { vipLevel: 0, gold: 0, copper: 0 });
    const r60 = await playOfficialRound(app, p2.headers, 6);
    expect(r60.lastAnswer.scoreRank).toBe(11);
    const body60 = QuizBonusResponseSchema.parse(
      JSON.parse(
        (
          await app.inject({
            method: 'POST',
            url: '/api/v1/p7/quiz/bonus',
            headers: p2.headers,
            payload: { roundId: r60.roundId, rate: 0, pick: 0 },
          })
        ).body,
      ) as unknown,
    );
    expect(body60.bonus).toEqual([
      { idtreasure_type: 4, type: 'COPPER', param1: 5000, label: '钱币' },
    ]);
    expect(body60.playerState.player.copper).toBe(r60.expectedPerQuestionCopper + 5000);
    expect(await readReputation(app, p2.playerId)).toBe(0);
  });

  it('P0-1 回归：GET /questions 纯只读防 count=1 刷奖；换题复用不洗分；剩余题额不足不建死局', async () => {
    const app = await openTestApp();
    const { byId } = await getQuizSeed();
    const { playerId, headers } = await createQuizPlayer(app, { vipLevel: 3, gold: 200, copper: 0 });

    // 连续调 GET /questions?count=1 不建轮次、不返回 roundId
    for (let i = 0; i < 3; i += 1) {
      const qRes = await app.inject({
        method: 'GET',
        url: '/api/v1/p7/quiz/questions?count=1',
        headers,
      });
      expect(qRes.statusCode).toBe(200);
      const qBody = QuizQuestionsResponseSchema.parse(JSON.parse(qRes.body) as unknown);
      expect(qBody.roundId).toBeUndefined();
      expect(qBody.questions).toHaveLength(1);
    }
    expect(await countSessions(app, playerId)).toBe(0);

    // 用 GET 抽 1 题答对后，state 仍为 idle，无法领任何结算奖
    const q1 = QuizQuestionsResponseSchema.parse(
      JSON.parse(
        (await app.inject({ method: 'GET', url: '/api/v1/p7/quiz/questions?count=1', headers })).body,
      ) as unknown,
    ).questions[0]!;
    const a1 = await app.inject({
      method: 'POST',
      url: '/api/v1/p7/quiz/answer',
      headers,
      payload: { questionId: q1.id, aid: byId.get(q1.id)!.correctAid },
    });
    expect(a1.statusCode).toBe(200);
    const afterOne = QuizStateResponseSchema.parse(
      JSON.parse((await app.inject({ method: 'GET', url: '/api/v1/p7/quiz/state', headers })).body) as unknown,
    );
    expect(afterOne.bonusState).toBe('idle');
    expect(afterOne.roundId).toBeNull();
    expect(await countSessions(app, playerId)).toBe(0);

    // 进行中答错 1 题后点「换一组」（再次 POST /round）：复用原 roundId 且保留 answeredCount=1 / correctCount=0
    const r1 = QuizRoundResponseSchema.parse(
      JSON.parse((await app.inject({ method: 'POST', url: '/api/v1/p7/quiz/round', headers, payload: {} })).body) as unknown,
    );
    expect(r1.roundId).toBeTruthy();
    const firstQ = r1.questions[0]!;
    const wrongAns = await app.inject({
      method: 'POST',
      url: '/api/v1/p7/quiz/answer',
      headers,
      payload: { questionId: firstQ.id, aid: pickAid(byId.get(firstQ.id)!, false), roundId: r1.roundId },
    });
    expect(wrongAns.statusCode).toBe(200);
    const rReused = QuizRoundResponseSchema.parse(
      JSON.parse((await app.inject({ method: 'POST', url: '/api/v1/p7/quiz/round', headers, payload: {} })).body) as unknown,
    );
    expect(rReused.reusedRound).toBe(true);
    expect(rReused.roundId).toBe(r1.roundId);
    expect(rReused.answeredCount).toBe(1);
    expect(rReused.correctCount).toBe(0);
    expect(rReused.questions).toHaveLength(9);
    const answeredIds = await readAnsweredIds(app, playerId);
    for (const q of rReused.questions) {
      expect(answeredIds.has(q.id)).toBe(false);
    }

    // 另一玩家先无轮次单答 11 题（剩余 9 < 10），再调 POST /round 拒绝建死局
    const pLowQuota = await createQuizPlayer(app, { vipLevel: 0, gold: 0, copper: 0 });
    const q11 = QuizQuestionsResponseSchema.parse(
      JSON.parse(
        (await app.inject({ method: 'GET', url: '/api/v1/p7/quiz/questions?count=11', headers: pLowQuota.headers })).body,
      ) as unknown,
    ).questions;
    for (const q of q11) {
      const res = await app.inject({
        method: 'POST',
        url: '/api/v1/p7/quiz/answer',
        headers: pLowQuota.headers,
        payload: { questionId: q.id, aid: byId.get(q.id)!.correctAid },
      });
      expect(res.statusCode).toBe(200);
    }
    const lowQuotaRound = QuizRoundResponseSchema.parse(
      JSON.parse(
        (await app.inject({ method: 'POST', url: '/api/v1/p7/quiz/round', headers: pLowQuota.headers, payload: {} })).body,
      ) as unknown,
    );
    expect(lowQuotaRound.roundStatus).toBe('insufficient_daily_quota');
    expect(lowQuotaRound.insufficientForRound).toBe(true);
    expect(lowQuotaRound.roundId).toBeNull();
    expect(lowQuotaRound.questions).toHaveLength(9);
    expect(await countSessions(app, pLowQuota.playerId)).toBe(0);
  });

  it('P1-2 回归：并发答错不丢更新、最后一题并发不吞题额、超日上限并发严格锁 20', async () => {
    const app = await openTestApp();
    const { byId, list } = await getQuizSeed();
    const { playerId, headers } = await createQuizPlayer(app, { vipLevel: 0, gold: 0, copper: 0 });

    const r = QuizRoundResponseSchema.parse(
      JSON.parse((await app.inject({ method: 'POST', url: '/api/v1/p7/quiz/round', headers, payload: {} })).body) as unknown,
    );
    const roundId = r.roundId!;

    // 并发提交前 9 题（全错，验证无玩家行锁时易出现的 Lost Update）
    const firstNine = r.questions.slice(0, 9);
    const nineRes = await Promise.all(
      firstNine.map((q) =>
        app.inject({
          method: 'POST',
          url: '/api/v1/p7/quiz/answer',
          headers,
          payload: { questionId: q.id, aid: pickAid(byId.get(q.id)!, false), roundId },
        }),
      ),
    );
    expect(nineRes.every((res) => res.statusCode === 200)).toBe(true);
    const midState = QuizStateResponseSchema.parse(
      JSON.parse((await app.inject({ method: 'GET', url: '/api/v1/p7/quiz/state', headers })).body) as unknown,
    );
    expect(midState.answeredCount).toBe(9);
    expect(midState.bonusState).toBe('in_progress');

    // 最后 1 题并发双发两道不同题：严格 1 成功 1 拒绝，被拒题不得写入 p7_quiz_daily_answers
    const lastQ = r.questions[9]!;
    const usedIds = new Set(r.questions.map((q) => q.id));
    const extraQ = list.find((q) => !usedIds.has(q.id))!;
    const [res1, res2] = await Promise.all([
      app.inject({
        method: 'POST',
        url: '/api/v1/p7/quiz/answer',
        headers,
        payload: { questionId: lastQ.id, aid: pickAid(byId.get(lastQ.id)!, false), roundId },
      }),
      app.inject({
        method: 'POST',
        url: '/api/v1/p7/quiz/answer',
        headers,
        payload: { questionId: extraQ.id, aid: pickAid(extraQ, false), roundId },
      }),
    ]);
    expect([res1.statusCode, res2.statusCode].sort()).toEqual([200, 409]);
    const answeredAfterRace = await readAnsweredIds(app, playerId);
    expect(answeredAfterRace.size).toBe(10);

    const pendingState = QuizStateResponseSchema.parse(
      JSON.parse((await app.inject({ method: 'GET', url: '/api/v1/p7/quiz/state', headers })).body) as unknown,
    );
    expect(pendingState.answeredCount).toBe(10);
    expect(pendingState.bonusPending).toBe(true);

    // 并发提交 15 道未答题冲击日上限 20（已有 10 题，最多再成功 10 题）
    const spare = list.filter((q) => !answeredAfterRace.has(q.id)).slice(0, 15);
    const floodRes = await Promise.all(
      spare.map((q) =>
        app.inject({
          method: 'POST',
          url: '/api/v1/p7/quiz/answer',
          headers,
          payload: { questionId: q.id, aid: pickAid(q, false) },
        }),
      ),
    );
    expect(floodRes.filter((res) => res.statusCode === 200)).toHaveLength(10);
    expect(floodRes.filter((res) => res.statusCode === 409)).toHaveLength(5);
    expect((await readAnsweredIds(app, playerId)).size).toBe(QUIZ_DAILY_LIMIT);
  });

  it('P2-1 回归：跨 UTC 零点后昨日 pending 宝箱仍可见且可领取，领后今日仍可开新轮', async () => {
    const app = await openTestApp();
    const { playerId, headers } = await createQuizPlayer(app, { vipLevel: 0, gold: 0, copper: 0 });
    const { roundId } = await playOfficialRound(app, headers, 10);

    // 模拟跨日：把该 pending 轮次 date_key 改为历史日期
    await app.context.db.client.execute({
      sql: 'UPDATE p9_quiz_session SET date_key = ? WHERE round_id = ?',
      args: ['2026-01-01', roundId],
    });
    const crossDayState = QuizStateResponseSchema.parse(
      JSON.parse((await app.inject({ method: 'GET', url: '/api/v1/p7/quiz/state', headers })).body) as unknown,
    );
    expect(crossDayState.bonusPending).toBe(true);
    expect(crossDayState.roundId).toBe(roundId);

    const claimRes = await app.inject({
      method: 'POST',
      url: '/api/v1/p7/quiz/bonus',
      headers,
      payload: { roundId, rate: 0, pick: 0 },
    });
    expect(claimRes.statusCode).toBe(200);

    // 领完昨日宝箱后，今日（新 date_key）仍可正常开今日正式轮
    const todayRound = QuizRoundResponseSchema.parse(
      JSON.parse((await app.inject({ method: 'POST', url: '/api/v1/p7/quiz/round', headers, payload: {} })).body) as unknown,
    );
    expect(todayRound.roundStatus).toBe('in_progress');
    expect(todayRound.roundId).not.toBe(roundId);
    expect(await countSessions(app, playerId)).toBe(2);
  });

  it('未完成拦截 QUIZ_BONUS_NOT_PENDING；VIP<3 拦截；余额不足不扣不发；VIP3 全领并发双发只扣 50 发 3×', async () => {
    const app = await openTestApp();

    const p0 = await createQuizPlayer(app, { vipLevel: 3, gold: 200, copper: 0 });
    const q0 = QuizRoundResponseSchema.parse(
      JSON.parse((await app.inject({ method: 'POST', url: '/api/v1/p7/quiz/round', headers: p0.headers, payload: {} })).body) as unknown,
    );
    const premature = await app.inject({
      method: 'POST',
      url: '/api/v1/p7/quiz/bonus',
      headers: p0.headers,
      payload: { roundId: q0.roundId, rate: 0, pick: 0 },
    });
    expect(premature.statusCode).toBe(409);
    expect((JSON.parse(premature.body) as { code: string }).code).toBe('QUIZ_BONUS_NOT_PENDING');

    const pLowVip = await createQuizPlayer(app, { vipLevel: 2, gold: 200, copper: 0 });
    const rLowVip = await playOfficialRound(app, pLowVip.headers, 10);
    const vipReject = await app.inject({
      method: 'POST',
      url: '/api/v1/p7/quiz/bonus',
      headers: pLowVip.headers,
      payload: { roundId: rLowVip.roundId, rate: 1, pick: 0 },
    });
    expect(vipReject.statusCode).toBe(403);
    expect((JSON.parse(vipReject.body) as { code: string }).code).toBe('QUIZ_BONUS_VIP_REQUIRED');
    const pLowVipRow = await app.context.db.client.execute({
      sql: 'SELECT gold, copper FROM players WHERE id = ?',
      args: [pLowVip.playerId],
    });
    expect(Number(pLowVipRow.rows[0]?.gold)).toBe(200);
    expect(Number(pLowVipRow.rows[0]?.copper)).toBe(rLowVip.expectedPerQuestionCopper);

    const pPoor = await createQuizPlayer(app, { vipLevel: 3, gold: 49, copper: 0 });
    const rPoor = await playOfficialRound(app, pPoor.headers, 10);
    const poorReject = await app.inject({
      method: 'POST',
      url: '/api/v1/p7/quiz/bonus',
      headers: pPoor.headers,
      payload: { roundId: rPoor.roundId, rate: 1, pick: 0 },
    });
    expect(poorReject.statusCode).toBe(400);
    expect((JSON.parse(poorReject.body) as { code: string }).code).toBe('QUIZ_BONUS_COST_NOT_ENOUGH');
    const pPoorRow = await app.context.db.client.execute({
      sql: 'SELECT gold, copper FROM players WHERE id = ?',
      args: [pPoor.playerId],
    });
    expect(Number(pPoorRow.rows[0]?.gold)).toBe(49);
    expect(Number(pPoorRow.rows[0]?.copper)).toBe(rPoor.expectedPerQuestionCopper);
    expect(await readReputation(app, pPoor.playerId)).toBe(0);

    const pVip = await createQuizPlayer(app, { vipLevel: 3, gold: 120, copper: 0 });
    const rVip = await playOfficialRound(app, pVip.headers, 10);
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

  it('冷库多玩家并发 POST /p7/quiz/round 初始化日答表无 DDL 竞态，同玩家并发只建 1 轮', async () => {
    const app = await openTestApp();
    const players = await Promise.all([
      createQuizPlayer(app),
      createQuizPlayer(app),
      createQuizPlayer(app),
    ]);

    const coldRes = await Promise.all(
      players.map((p) =>
        app.inject({
          method: 'POST',
          url: '/api/v1/p7/quiz/round',
          headers: p.headers,
          payload: {},
        }),
      ),
    );
    expect(coldRes.map((r) => r.statusCode)).toEqual([200, 200, 200]);
    const coldBodies = coldRes.map((r) =>
      QuizRoundResponseSchema.parse(JSON.parse(r.body) as unknown),
    );
    expect(new Set(coldBodies.map((b) => b.roundId)).size).toBe(3);

    const samePlayer = await createQuizPlayer(app);
    const sameRes = await Promise.all([
      app.inject({ method: 'POST', url: '/api/v1/p7/quiz/round', headers: samePlayer.headers, payload: {} }),
      app.inject({ method: 'POST', url: '/api/v1/p7/quiz/round', headers: samePlayer.headers, payload: {} }),
      app.inject({ method: 'POST', url: '/api/v1/p7/quiz/round', headers: samePlayer.headers, payload: {} }),
    ]);
    expect(sameRes.map((r) => r.statusCode)).toEqual([200, 200, 200]);
    const sameRoundIds = sameRes.map(
      (r) => QuizRoundResponseSchema.parse(JSON.parse(r.body) as unknown).roundId,
    );
    expect(new Set(sameRoundIds).size).toBe(1);
    expect(await countSessions(app, samePlayer.playerId)).toBe(1);
  });
});
