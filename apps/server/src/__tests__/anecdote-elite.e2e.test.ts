/**
 * Wave 6B · T6B-6 外传与精英战役服务端 E2E 验收。
 *
 * 覆盖：状态聚合、真实确定性战斗与首通、英雄外传每日次数与元宝购买、外传奖励领取
 * （未通关 / 重复 / 过期）、首通榜、托管状态机（start / refresh / stop / finish）。
 */
import { afterEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import {
  ANECDOTE_AUTO_FINISH_GOLD_PER_ROUND,
  ANECDOTE_HERO_BUY_COST_GOLD,
  ANECDOTE_HERO_BUY_DAILY_LIMIT,
  ANECDOTE_HERO_DAILY_FREE_TRIES,
  AnecdoteAutoActionResponseSchema,
  AnecdoteChallengeResponseSchema,
  AnecdoteHeroBuyResponseSchema,
  AnecdoteRecordSchema,
  AnecdoteRecordsResponseSchema,
  AnecdoteRewardClaimResponseSchema,
  AnecdoteStateResponseSchema,
  AnecdoteModeSchema,
  AuthResponseSchema,
} from '@js/shared';
import { buildApp } from '../app.js';
import { ensureWave6bPveSchema } from '../db/wave6b-pve.schema.js';
import { wave6bAnecdoteRoutes } from '../routes/wave6b-anecdote.js';

const TEST_SECRET = 'wave6b-anecdote-elite-e2e-secret-0123456789';
const BASE_NOW = Date.UTC(2026, 11, 28, 8, 0, 0);
const DAY_MS = 86_400_000;
const INTERVAL_MS = 30_000;
const ANECDOTE_STAGE = 450;
const ELITE_STAGE = 135;
const REWARD_STAGE = 441;

const apps = new Set<FastifyInstance>();

interface TestHarness {
  app: FastifyInstance;
  playerId: string;
  headers: Record<string, string>;
  advance: (ms: number) => void;
}

async function openHarness(): Promise<TestHarness> {
  const clock = { now: BASE_NOW };
  const app = await buildApp({
    logger: false,
    databaseUrl: ':memory:',
    jwtSecret: TEST_SECRET,
    now: () => clock.now,
    seedGenerator: () => 42,
    authRateLimit: false,
    gmEnabled: false,
    gmAccount: false,
    redisUrl: null,
  });
  apps.add(app);
  await ensureWave6bPveSchema(app.context.db);
  if (!app.hasRoute({ method: 'GET', url: '/api/v1/anecdote/state' })) {
    await app.register(wave6bAnecdoteRoutes, { prefix: '/api/v1' });
  }
  const res = await app.inject({ method: 'POST', url: '/api/v1/auth/guest', payload: {} });
  expect(res.statusCode).toBe(201);
  const auth = AuthResponseSchema.parse(res.json());
  return {
    app,
    playerId: auth.playerId,
    headers: { authorization: `Bearer ${auth.token}` },
    advance: (ms: number) => {
      clock.now += ms;
    },
  };
}

afterEach(async () => {
  for (const app of [...apps]) {
    apps.delete(app);
    await app.close().catch(() => undefined);
  }
});

async function execSql(
  app: FastifyInstance,
  sqlText: string,
  args: Array<string | number | null> = [],
): Promise<void> {
  await app.context.db.client.execute({ sql: sqlText, args });
}

async function bumpPlayer(
  app: FastifyInstance,
  playerId: string,
  opts: { stamina?: number; maxStamina?: number; gold?: number } = {},
): Promise<void> {
  await execSql(
    app,
    'UPDATE players SET stamina = ?, max_stamina = ?, gold = ? WHERE id = ?',
    [opts.stamina ?? 500, opts.maxStamina ?? 500, opts.gold ?? 0, playerId],
  );
  await execSql(app, 'UPDATE player_heroes SET level = ?, star = ? WHERE player_id = ?', [200, 5, playerId]);
}

async function readWallet(
  app: FastifyInstance,
  playerId: string,
): Promise<{ stamina: number; gold: number; copper: number }> {
  const rs = await app.context.db.client.execute({
    sql: 'SELECT stamina, gold, copper FROM players WHERE id = ?',
    args: [playerId],
  });
  const row = rs.rows[0] as Record<string, unknown>;
  return {
    stamina: Number(row.stamina),
    gold: Number(row.gold),
    copper: Number(row.copper),
  };
}

async function insertClearedProgress(
  app: FastifyInstance,
  playerId: string,
  campaignId: number,
  mode: 'anecdote' | 'elite',
  now: number,
): Promise<void> {
  await execSql(
    app,
    `INSERT INTO player_anecdote_progress
       (player_id, campaign_id, mode, cleared, best_rounds, best_clear_ms, reward_claimed, cleared_at, updated_at)
     VALUES (?, ?, ?, 1, 1, 1000, 0, ?, ?)`,
    [playerId, campaignId, mode, now, now],
  );
}

function errorCode(res: { statusCode: number; body: string }): string {
  expect(res.statusCode).toBeGreaterThanOrEqual(400);
  return (JSON.parse(res.body) as { code: string }).code;
}

async function getState(h: TestHarness) {
  const res = await h.app.inject({ method: 'GET', url: '/api/v1/anecdote/state', headers: h.headers });
  expect(res.statusCode).toBe(200);
  return AnecdoteStateResponseSchema.parse(res.json());
}

describe('Wave 6B · T6B-6 外传与精英战役', () => {
  it('状态聚合：未登录 401；游客返回 427 个战役、10 次英雄外传次数与 10 档外传奖励', async () => {
    const h = await openHarness();
    const unauth = await h.app.inject({ method: 'GET', url: '/api/v1/anecdote/state' });
    expect(unauth.statusCode).toBe(401);

    const state = await getState(h);
    expect(state.campaigns).toHaveLength(427);
    expect(state.campaigns.filter((c) => c.mode === 'anecdote')).toHaveLength(319);
    expect(state.campaigns.filter((c) => c.mode === 'elite')).toHaveLength(108);
    expect(state.auto).toHaveLength(0);
    expect(state.hero.tries).toBe(ANECDOTE_HERO_DAILY_FREE_TRIES);
    expect(state.hero.boughtToday).toBe(0);
    expect(state.hero.dailyFreeTries).toBe(ANECDOTE_HERO_DAILY_FREE_TRIES);
    expect(state.hero.dailyLimit).toBe(ANECDOTE_HERO_BUY_DAILY_LIMIT);
    expect(state.hero.costGold).toBe(ANECDOTE_HERO_BUY_COST_GOLD);
    expect(state.hero.dayKey).toBe(Math.floor(BASE_NOW / DAY_MS));

    const anecdote = state.campaigns.find((c) => c.id === ANECDOTE_STAGE);
    expect(anecdote?.mode).toBe('anecdote');
    expect(anecdote?.consumesHeroTry).toBe(true);
    expect(anecdote?.progress.cleared).toBe(false);
    expect(anecdote?.enemies.length).toBeGreaterThan(0);
    expect(anecdote?.clearRewards.length).toBeGreaterThan(0);
    expect(anecdote?.rewardClaimable).toBe(false);

    const elite = state.campaigns.find((c) => c.id === ELITE_STAGE);
    expect(elite?.mode).toBe('elite');
    expect(elite?.consumesHeroTry).toBe(false);
    expect(elite?.rewardId).toBeNull();

    const rewardStage = state.campaigns.find((c) => c.id === REWARD_STAGE);
    expect(rewardStage?.rewardId).toBe(REWARD_STAGE);
    expect(rewardStage?.rewardDays).toBe(4);
    expect(rewardStage?.rewardRewards.length).toBe(3);
    expect(rewardStage?.progress.cleared).toBe(false);

    const blocked = await h.app.inject({
      method: 'POST',
      url: '/api/v1/anecdote/challenge',
      headers: h.headers,
      payload: { campaignId: 999_999 },
    });
    expect(errorCode(blocked)).toBe('NOT_FOUND');
  });

  it('精英战役真实战斗：确定性报告、扣粮草、首通发奖并写首通榜', async () => {
    const h = await openHarness();
    await bumpPlayer(h.app, h.playerId, { stamina: 500 });
    const walletBefore = await readWallet(h.app, h.playerId);

    const firstRes = await h.app.inject({
      method: 'POST',
      url: '/api/v1/anecdote/challenge',
      headers: h.headers,
      payload: { campaignId: ELITE_STAGE },
    });
    expect(firstRes.statusCode).toBe(200);
    const first = AnecdoteChallengeResponseSchema.parse(firstRes.json());
    expect(first.mode).toBe('elite');
    expect(first.won).toBe(true);
    expect(first.battleReport.summary.winnerSide).toBe('PLAYER');
    expect(first.battleReport.rounds.length).toBeGreaterThan(0);
    expect(first.rounds).toBeGreaterThanOrEqual(1);
    expect(first.clearMs).toBe(first.rounds * 1000);
    expect(first.firstClear).toBe(true);
    expect(first.rewards.length).toBeGreaterThan(0);
    expect(first.staminaSpent).toBe(1);
    expect(first.progress.cleared).toBe(true);
    expect(first.progress.bestRounds).toBe(first.rounds);
    expect(first.progress.bestClearMs).toBe(first.clearMs);
    expect(first.record).not.toBeNull();
    AnecdoteRecordSchema.parse(first.record);
    expect(first.record?.rank).toBe(1);
    expect(first.record?.isSelf).toBe(true);
    expect(first.record?.bestRounds).toBe(first.rounds);

    const walletAfter = await readWallet(h.app, h.playerId);
    expect(walletAfter.stamina).toBe(walletBefore.stamina - 1);
    expect(walletAfter.copper).toBeGreaterThan(walletBefore.copper);

    const secondRes = await h.app.inject({
      method: 'POST',
      url: '/api/v1/anecdote/challenge',
      headers: h.headers,
      payload: { campaignId: ELITE_STAGE },
    });
    expect(secondRes.statusCode).toBe(200);
    const second = AnecdoteChallengeResponseSchema.parse(secondRes.json());
    expect(second.won).toBe(true);
    expect(second.firstClear).toBe(false);
    expect(second.rewards.length).toBeGreaterThan(0);
    expect(JSON.stringify(second.battleReport)).toBe(JSON.stringify(first.battleReport));
    expect(second.progress.bestRounds).toBe(Math.min(first.rounds, second.rounds));

    const recordsRes = await h.app.inject({
      method: 'GET',
      url: `/api/v1/anecdote/records?campaignId=${ELITE_STAGE}`,
      headers: h.headers,
    });
    expect(recordsRes.statusCode).toBe(200);
    const records = AnecdoteRecordsResponseSchema.parse(recordsRes.json());
    expect(records.mode).toBe(AnecdoteModeSchema.parse('elite'));
    expect(records.records.length).toBeGreaterThanOrEqual(1);
    expect(records.records[0]?.playerId).toBe(h.playerId);
    expect(records.records[0]?.rank).toBe(1);
    expect(records.records[0]?.isSelf).toBe(true);
    expect(records.self?.playerId).toBe(h.playerId);
    expect(records.self?.bestRounds).toBe(Math.min(first.rounds, second.rounds));

    const badQuery = await h.app.inject({
      method: 'GET',
      url: '/api/v1/anecdote/records',
      headers: h.headers,
    });
    expect(errorCode(badQuery)).toBe('VALIDATION_ERROR');
  });

  it('英雄外传次数：首通扣次数、已通关不扣、次数耗尽拒绝、元宝购买与跨日重置', async () => {
    const h = await openHarness();
    await bumpPlayer(h.app, h.playerId, { stamina: 500, gold: 25 });

    const state0 = await getState(h);
    expect(state0.hero.tries).toBe(10);

    const firstRes = await h.app.inject({
      method: 'POST',
      url: '/api/v1/anecdote/challenge',
      headers: h.headers,
      payload: { campaignId: ANECDOTE_STAGE },
    });
    expect(firstRes.statusCode).toBe(200);
    const first = AnecdoteChallengeResponseSchema.parse(firstRes.json());
    expect(first.won).toBe(true);
    expect(first.mode).toBe('anecdote');
    expect(first.progress.cleared).toBe(true);
    expect(first.heroTriesRemaining).toBe(9);

    const secondRes = await h.app.inject({
      method: 'POST',
      url: '/api/v1/anecdote/challenge',
      headers: h.headers,
      payload: { campaignId: ANECDOTE_STAGE },
    });
    expect(secondRes.statusCode).toBe(200);
    const second = AnecdoteChallengeResponseSchema.parse(secondRes.json());
    expect(second.heroTriesRemaining).toBe(9);

    const state1 = await getState(h);
    expect(state1.hero.tries).toBe(9);

    // 把每日次数清零后挑战另一个未通关英雄外传战役应被拒绝，且不扣粮草。
    await execSql(
      h.app,
      `UPDATE player_anecdote_progress SET best_rounds = 0
       WHERE player_id = ? AND campaign_id = 0 AND mode = 'hero_daily'`,
      [h.playerId],
    );
    const walletBeforeReject = await readWallet(h.app, h.playerId);
    const rejected = await h.app.inject({
      method: 'POST',
      url: '/api/v1/anecdote/challenge',
      headers: h.headers,
      payload: { campaignId: 456 },
    });
    expect(errorCode(rejected)).toBe('PREREQUISITE_NOT_MET');
    expect((await readWallet(h.app, h.playerId)).stamina).toBe(walletBeforeReject.stamina);

    // 已通关关卡在 0 次数时仍可复战，且状态视图不再标记为消耗次数。
    const zeroTriesState = await getState(h);
    expect(
      zeroTriesState.campaigns.find((c) => c.id === ANECDOTE_STAGE)?.consumesHeroTry,
    ).toBe(false);
    expect(
      zeroTriesState.campaigns.find((c) => c.id === 456)?.consumesHeroTry,
    ).toBe(true);
    const replayRes = await h.app.inject({
      method: 'POST',
      url: '/api/v1/anecdote/challenge',
      headers: h.headers,
      payload: { campaignId: ANECDOTE_STAGE },
    });
    expect(replayRes.statusCode).toBe(200);
    const replay = AnecdoteChallengeResponseSchema.parse(replayRes.json());
    expect(replay.won).toBe(true);
    expect(replay.heroTriesRemaining).toBe(0);
    expect((await getState(h)).hero.tries).toBe(0);

    // 元宝购买次数：10 元宝 / 次。
    const buy1Res = await h.app.inject({
      method: 'POST',
      url: '/api/v1/anecdote/hero-buy',
      headers: h.headers,
    });
    expect(buy1Res.statusCode).toBe(200);
    const buy1 = AnecdoteHeroBuyResponseSchema.parse(buy1Res.json());
    expect(buy1.goldSpent).toBe(ANECDOTE_HERO_BUY_COST_GOLD);
    expect(buy1.hero.tries).toBe(1);
    expect(buy1.hero.boughtToday).toBe(1);
    expect((await readWallet(h.app, h.playerId)).gold).toBe(15);

    const buy2Res = await h.app.inject({
      method: 'POST',
      url: '/api/v1/anecdote/hero-buy',
      headers: h.headers,
    });
    expect(buy2Res.statusCode).toBe(200);
    const buy2 = AnecdoteHeroBuyResponseSchema.parse(buy2Res.json());
    expect(buy2.hero.tries).toBe(2);
    expect(buy2.hero.boughtToday).toBe(2);
    expect((await readWallet(h.app, h.playerId)).gold).toBe(5);

    const buy3Res = await h.app.inject({
      method: 'POST',
      url: '/api/v1/anecdote/hero-buy',
      headers: h.headers,
    });
    expect(errorCode(buy3Res)).toBe('INSUFFICIENT_RESOURCES');
    expect((await readWallet(h.app, h.playerId)).gold).toBe(5);

    // 跨 UTC 自然日：购买计数清零，未用完的次数保留且不低于基础次数。
    h.advance(DAY_MS);
    const nextDay = await getState(h);
    expect(nextDay.hero.dayKey).toBe(Math.floor((BASE_NOW + DAY_MS) / DAY_MS));
    expect(nextDay.hero.boughtToday).toBe(0);
    expect(nextDay.hero.tries).toBe(ANECDOTE_HERO_DAILY_FREE_TRIES);

    // 当日购买达到上限后拒绝。
    await bumpPlayer(h.app, h.playerId, { stamina: 500, gold: 100_000 });
    await execSql(
      h.app,
      `UPDATE player_anecdote_progress SET best_clear_ms = ?
       WHERE player_id = ? AND campaign_id = 0 AND mode = 'hero_daily'`,
      [ANECDOTE_HERO_BUY_DAILY_LIMIT, h.playerId],
    );
    const limitRes = await h.app.inject({
      method: 'POST',
      url: '/api/v1/anecdote/hero-buy',
      headers: h.headers,
    });
    expect(errorCode(limitRes)).toBe('CONFLICT');
  });

  it('外传奖励领取：未通关拒绝、通关后发放并标记、重复领取拒绝、超期拒绝', async () => {
    const h = await openHarness();
    await bumpPlayer(h.app, h.playerId, { stamina: 500 });

    const notCleared = await h.app.inject({
      method: 'POST',
      url: `/api/v1/anecdote/rewards/${REWARD_STAGE}/claim`,
      headers: h.headers,
    });
    expect(errorCode(notCleared)).toBe('STAGE_NOT_CLEARED');

    await insertClearedProgress(h.app, h.playerId, REWARD_STAGE, 'anecdote', BASE_NOW);

    const state = await getState(h);
    const stageView = state.campaigns.find((c) => c.id === REWARD_STAGE);
    expect(stageView?.progress.cleared).toBe(true);
    expect(stageView?.rewardClaimable).toBe(true);

    const claimRes = await h.app.inject({
      method: 'POST',
      url: `/api/v1/anecdote/rewards/${REWARD_STAGE}/claim`,
      headers: h.headers,
    });
    expect(claimRes.statusCode).toBe(200);
    const claim = AnecdoteRewardClaimResponseSchema.parse(claimRes.json());
    expect(claim.id).toBe(REWARD_STAGE);
    expect(claim.rewards).toHaveLength(3);

    const stateAfter = await getState(h);
    const viewedAfter = stateAfter.campaigns.find((c) => c.id === REWARD_STAGE);
    expect(viewedAfter?.rewardClaimed).toBe(true);
    expect(viewedAfter?.rewardClaimable).toBe(false);

    const duplicate = await h.app.inject({
      method: 'POST',
      url: `/api/v1/anecdote/rewards/${REWARD_STAGE}/claim`,
      headers: h.headers,
    });
    expect(errorCode(duplicate)).toBe('EVENT_ALREADY_CLAIMED');

    const missing = await h.app.inject({
      method: 'POST',
      url: '/api/v1/anecdote/rewards/999999/claim',
      headers: h.headers,
    });
    expect(errorCode(missing)).toBe('NOT_FOUND');

    // 另一名玩家超过 days 时限后领取失败（账号创建于基准时刻，5 天后已超过 4 天时限）。
    const late = await openHarness();
    await insertClearedProgress(late.app, late.playerId, REWARD_STAGE, 'anecdote', BASE_NOW);
    late.advance(5 * DAY_MS);
    const expired = await late.app.inject({
      method: 'POST',
      url: `/api/v1/anecdote/rewards/${REWARD_STAGE}/claim`,
      headers: late.headers,
    });
    expect(errorCode(expired)).toBe('EVENT_EXPIRED');
  });

  it('托管：开启需通关、按间隔结算扣粮草发奖、停止置 IDLE、元宝立即完成与刷新', async () => {
    const h = await openHarness();
    await bumpPlayer(h.app, h.playerId, { stamina: 500, gold: 100 });

    const unclearedStart = await h.app.inject({
      method: 'POST',
      url: '/api/v1/anecdote/auto/start',
      headers: h.headers,
      payload: { campaignId: ELITE_STAGE, count: 3 },
    });
    expect(errorCode(unclearedStart)).toBe('STAGE_NOT_CLEARED');

    await insertClearedProgress(h.app, h.playerId, ELITE_STAGE, 'elite', BASE_NOW);
    const wallet0 = await readWallet(h.app, h.playerId);

    const startRes = await h.app.inject({
      method: 'POST',
      url: '/api/v1/anecdote/auto/start',
      headers: h.headers,
      payload: { campaignId: ELITE_STAGE, count: 3 },
    });
    expect(startRes.statusCode).toBe(200);
    const started = AnecdoteAutoActionResponseSchema.parse(startRes.json());
    expect(started.task?.campaignId).toBe(ELITE_STAGE);
    expect(started.task?.mode).toBe('elite');
    expect(started.task?.status).toBe('RUNNING');
    expect(started.task?.targetCount).toBe(3);
    expect(started.task?.completedCount).toBe(0);
    expect(started.task?.remainingCount).toBe(3);
    expect(started.task?.intervalSec).toBe(30);
    expect(started.task?.nextTickAt).toBe(BASE_NOW + INTERVAL_MS);
    expect(started.tasks).toHaveLength(1);
    expect(started.roundsSettled).toBe(0);

    const duplicateStart = await h.app.inject({
      method: 'POST',
      url: '/api/v1/anecdote/auto/start',
      headers: h.headers,
      payload: { campaignId: ELITE_STAGE, count: 2 },
    });
    expect(errorCode(duplicateStart)).toBe('CONFLICT');

    const badCount = await h.app.inject({
      method: 'POST',
      url: '/api/v1/anecdote/auto/start',
      headers: h.headers,
      payload: { campaignId: ELITE_STAGE, count: 0 },
    });
    expect(errorCode(badCount)).toBe('VALIDATION_ERROR');

    // 无时间推进时刷新不结算。
    const noopRefresh = await h.app.inject({
      method: 'POST',
      url: '/api/v1/anecdote/auto/refresh',
      headers: h.headers,
      payload: {},
    });
    expect(noopRefresh.statusCode).toBe(200);
    expect(AnecdoteAutoActionResponseSchema.parse(noopRefresh.json()).roundsSettled).toBe(0);

    h.advance(INTERVAL_MS);
    const refreshRes = await h.app.inject({
      method: 'POST',
      url: '/api/v1/anecdote/auto/refresh',
      headers: h.headers,
      payload: { campaignId: ELITE_STAGE },
    });
    expect(refreshRes.statusCode).toBe(200);
    const refreshed = AnecdoteAutoActionResponseSchema.parse(refreshRes.json());
    expect(refreshed.roundsSettled).toBe(1);
    expect(refreshed.staminaSpent).toBe(1);
    expect(refreshed.goldSpent).toBe(0);
    expect(refreshed.rewards.length).toBeGreaterThan(0);
    expect(refreshed.task?.completedCount).toBe(1);
    expect(refreshed.task?.status).toBe('RUNNING');
    expect(refreshed.task?.pendingRewards.length).toBeGreaterThan(0);
    const walletAfterRefresh = await readWallet(h.app, h.playerId);
    expect(walletAfterRefresh.stamina).toBe(wallet0.stamina - 1);
    expect(walletAfterRefresh.copper).toBeGreaterThan(wallet0.copper);

    const stopRes = await h.app.inject({
      method: 'POST',
      url: '/api/v1/anecdote/auto/stop',
      headers: h.headers,
      payload: { campaignId: ELITE_STAGE },
    });
    expect(stopRes.statusCode).toBe(200);
    const stopped = AnecdoteAutoActionResponseSchema.parse(stopRes.json());
    expect(stopped.task?.status).toBe('IDLE');
    expect(stopped.task?.targetCount).toBe(1);
    expect(stopped.task?.completedCount).toBe(1);
    expect(stopped.task?.remainingCount).toBe(0);
    expect(stopped.task?.nextTickAt).toBeNull();

    const stopAgain = await h.app.inject({
      method: 'POST',
      url: '/api/v1/anecdote/auto/stop',
      headers: h.headers,
      payload: { campaignId: ELITE_STAGE },
    });
    expect(errorCode(stopAgain)).toBe('CONFLICT');

    const restartRes = await h.app.inject({
      method: 'POST',
      url: '/api/v1/anecdote/auto/start',
      headers: h.headers,
      payload: { campaignId: ELITE_STAGE, count: 2 },
    });
    expect(restartRes.statusCode).toBe(200);
    const restarted = AnecdoteAutoActionResponseSchema.parse(restartRes.json());
    expect(restarted.task?.status).toBe('RUNNING');
    expect(restarted.task?.targetCount).toBe(2);
    expect(restarted.task?.completedCount).toBe(0);
    expect(restarted.task?.pendingRewards).toHaveLength(0);

    const walletBeforeFinish = await readWallet(h.app, h.playerId);
    const finishRes = await h.app.inject({
      method: 'POST',
      url: '/api/v1/anecdote/auto/finish',
      headers: h.headers,
      payload: { campaignId: ELITE_STAGE },
    });
    expect(finishRes.statusCode).toBe(200);
    const finished = AnecdoteAutoActionResponseSchema.parse(finishRes.json());
    expect(finished.task?.status).toBe('FINISHED');
    expect(finished.task?.completedCount).toBe(2);
    expect(finished.task?.remainingCount).toBe(0);
    expect(finished.roundsSettled).toBe(2);
    expect(finished.goldSpent).toBe(2 * ANECDOTE_AUTO_FINISH_GOLD_PER_ROUND);
    expect(finished.staminaSpent).toBe(2);
    expect(finished.rewards.length).toBeGreaterThan(0);
    const walletAfterFinish = await readWallet(h.app, h.playerId);
    expect(walletAfterFinish.gold).toBe(walletBeforeFinish.gold - 20);
    expect(walletAfterFinish.stamina).toBe(walletBeforeFinish.stamina - 2);

    const finishAgain = await h.app.inject({
      method: 'POST',
      url: '/api/v1/anecdote/auto/finish',
      headers: h.headers,
      payload: { campaignId: ELITE_STAGE },
    });
    expect(errorCode(finishAgain)).toBe('CONFLICT');

    const finalRefresh = await h.app.inject({
      method: 'POST',
      url: '/api/v1/anecdote/auto/refresh',
      headers: h.headers,
      payload: {},
    });
    expect(finalRefresh.statusCode).toBe(200);
    const finalState = AnecdoteAutoActionResponseSchema.parse(finalRefresh.json());
    expect(finalState.roundsSettled).toBe(0);
    expect(finalState.tasks).toHaveLength(1);
    expect(finalState.tasks[0]?.status).toBe('FINISHED');

    const state = await getState(h);
    expect(state.auto).toHaveLength(1);
    expect(state.auto[0]?.campaignId).toBe(ELITE_STAGE);
    expect(state.auto[0]?.status).toBe('FINISHED');
  });
});
