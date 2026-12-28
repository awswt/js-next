/**
 * Wave 6A · T6A-1 主线自动征战托管：共享 Zod schema 单测 + 服务端 E2E 验收。
 */
import { afterEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import {
  ApiErrorResponseSchema,
  AuthResponseSchema,
  CAMPAIGN_AUTO_FINISH_GOLD_PER_ROUND,
  CAMPAIGN_AUTO_INTERVAL_SEC,
  CampaignAutoActionResponseSchema,
  CampaignAutoRefreshRequestSchema,
  CampaignAutoStartRequestSchema,
  CampaignAutoStateResponseSchema,
  CampaignAutoStatusSchema,
  CampaignAutoTaskSchema,
  CampaignSweepResponseSchema,
  type CampaignAutoActionResponse,
  type CampaignAutoStateResponse,
} from '@js/shared';
import { buildApp } from '../app.js';
import { createRepositories } from '../db/repositories.js';
import { ensureWave6aGrowthSchema } from '../db/wave6a-growth.schema.js';

const TEST_SECRET = 'wave6a-campaign-auto-e2e-secret-0123456789';
const BASE_NOW = Date.UTC(2026, 11, 28, 8, 0, 0);
const apps = new Set<FastifyInstance>();

interface TestHarness {
  app: FastifyInstance;
  playerId: string;
  headers: Record<string, string>;
  now: () => number;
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

  const res = await app.inject({ method: 'POST', url: '/api/v1/auth/guest', payload: {} });
  expect(res.statusCode).toBe(201);
  const auth = AuthResponseSchema.parse(res.json());
  await ensureWave6aGrowthSchema(app.context.db);

  return {
    app,
    playerId: auth.playerId,
    headers: { authorization: `Bearer ${auth.token}` },
    now: () => clock.now,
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

async function loginSecondPlayer(app: FastifyInstance): Promise<{ playerId: string; headers: Record<string, string> }> {
  const res = await app.inject({ method: 'POST', url: '/api/v1/auth/guest', payload: {} });
  expect(res.statusCode).toBe(201);
  const auth = AuthResponseSchema.parse(res.json());
  return { playerId: auth.playerId, headers: { authorization: `Bearer ${auth.token}` } };
}

async function setPlayerResources(
  app: FastifyInstance,
  playerId: string,
  patch: { stamina: number; maxStamina: number; gold?: number; lastStaminaAt: number },
): Promise<void> {
  await app.context.db.client.execute({
    sql: 'UPDATE players SET stamina = ?, max_stamina = ?, last_stamina_at = ? WHERE id = ?',
    args: [patch.stamina, patch.maxStamina, patch.lastStaminaAt, playerId],
  });
  if (patch.gold !== undefined) {
    await app.context.db.client.execute({
      sql: 'UPDATE players SET gold = ? WHERE id = ?',
      args: [patch.gold, playerId],
    });
  }
}

async function setGold(app: FastifyInstance, playerId: string, gold: number): Promise<void> {
  await app.context.db.client.execute({
    sql: 'UPDATE players SET gold = ? WHERE id = ?',
    args: [gold, playerId],
  });
}

async function readPlayerRow(
  app: FastifyInstance,
  playerId: string,
): Promise<{ copper: number; gold: number; stamina: number }> {
  const rs = await app.context.db.client.execute({
    sql: 'SELECT copper, gold, stamina FROM players WHERE id = ?',
    args: [playerId],
  });
  const row = rs.rows[0] as Record<string, unknown>;
  return { copper: Number(row.copper), gold: Number(row.gold), stamina: Number(row.stamina) };
}

async function seedCampaignProgress(
  app: FastifyInstance,
  playerId: string,
  stageId: string,
  stars: number,
  now: number,
): Promise<{ id: number; clears: number; dailyAttempts: number }> {
  return app.context.db.withTransaction(async (tx) => {
    const repos = createRepositories(tx);
    const existing = await repos.campaign.findByPlayerAndStage(playerId, stageId);
    if (existing) {
      await repos.campaign.update(existing.id, {
        stars,
        clearedAt: stars > 0 ? existing.clearedAt ?? now : null,
        updatedAt: now,
      });
      return { id: existing.id, clears: existing.clears, dailyAttempts: existing.dailyAttempts };
    }
    await repos.campaign.create({
      playerId,
      stageId,
      stars,
      clearedAt: stars > 0 ? now : null,
      dailyAttempts: 0,
      clears: stars > 0 ? 1 : 0,
      updatedAt: now,
    });
    const created = await repos.campaign.findByPlayerAndStage(playerId, stageId);
    if (!created) throw new Error('Failed to seed campaign progress');
    return { id: created.id, clears: created.clears, dailyAttempts: created.dailyAttempts };
  });
}

async function readCampaignProgress(
  app: FastifyInstance,
  playerId: string,
  stageId: string,
): Promise<{ clears: number; dailyAttempts: number; stars: number }> {
  const rs = await app.context.db.client.execute({
    sql: 'SELECT clears, daily_attempts, stars FROM player_campaign WHERE player_id = ? AND stage_id = ?',
    args: [playerId, stageId],
  });
  const row = rs.rows[0] as Record<string, unknown>;
  return {
    clears: Number(row.clears),
    dailyAttempts: Number(row.daily_attempts),
    stars: Number(row.stars),
  };
}

function pickStageId(app: FastifyInstance, offset = 0): string {
  const stage = app.context.tables.stages[offset];
  if (!stage) throw new Error(`Missing stage at index ${offset}`);
  return stage.id;
}

async function getState(h: TestHarness): Promise<CampaignAutoStateResponse> {
  const res = await h.app.inject({ method: 'GET', url: '/api/v1/campaign/auto/state', headers: h.headers });
  expect(res.statusCode).toBe(200);
  return CampaignAutoStateResponseSchema.parse(res.json());
}

async function postAction(
  h: TestHarness,
  path: 'start' | 'stop' | 'finish' | 'refresh',
  payload: Record<string, unknown>,
  expectedStatus = 200,
): Promise<CampaignAutoActionResponse> {
  const res = await h.app.inject({
    method: 'POST',
    url: `/api/v1/campaign/auto/${path}`,
    headers: h.headers,
    payload,
  });
  expect(res.statusCode).toBe(expectedStatus);
  if (expectedStatus !== 200) {
    throw new Error(`Expected non-200 for ${path}, got ${expectedStatus}`);
  }
  return CampaignAutoActionResponseSchema.parse(res.json());
}

async function postError(
  h: TestHarness,
  path: 'start' | 'stop' | 'finish' | 'refresh',
  payload: Record<string, unknown>,
  expectedStatus: number,
) {
  const res = await h.app.inject({
    method: 'POST',
    url: `/api/v1/campaign/auto/${path}`,
    headers: h.headers,
    payload,
  });
  expect(res.statusCode).toBe(expectedStatus);
  return ApiErrorResponseSchema.parse(res.json());
}

function rewardAmountFor(rewards: readonly { type: string; amount: number }[], type: string): number {
  return rewards.filter((reward) => reward.type === type).reduce((sum, reward) => sum + reward.amount, 0);
}

describe('Wave 6A T6A-1 共享 Zod schema 契约单测', () => {
  it('状态枚举严格限定 IDLE / RUNNING / FINISHED', () => {
    expect(CampaignAutoStatusSchema.parse('IDLE')).toBe('IDLE');
    expect(CampaignAutoStatusSchema.parse('RUNNING')).toBe('RUNNING');
    expect(CampaignAutoStatusSchema.parse('FINISHED')).toBe('FINISHED');
    expect(() => CampaignAutoStatusSchema.parse('PAUSED')).toThrow();
    expect(CAMPAIGN_AUTO_INTERVAL_SEC).toBe(30);
    expect(CAMPAIGN_AUTO_FINISH_GOLD_PER_ROUND).toBe(10);
  });

  it('start/refresh 请求体校验与默认值', () => {
    expect(CampaignAutoStartRequestSchema.parse({ stageId: 'stage_1_1', count: 5 })).toEqual({
      stageId: 'stage_1_1',
      count: 5,
      materialTimes: 0,
    });
    expect(CampaignAutoStartRequestSchema.parse({ stageId: 'stage_1_1', count: 100, materialTimes: 3 }).materialTimes).toBe(3);
    expect(() => CampaignAutoStartRequestSchema.parse({ stageId: 'stage_1_1', count: 0 })).toThrow();
    expect(() => CampaignAutoStartRequestSchema.parse({ stageId: 'stage_1_1', count: 101 })).toThrow();
    expect(() => CampaignAutoStartRequestSchema.parse({ stageId: 'stage_1_1', count: 1.5 })).toThrow();
    expect(() => CampaignAutoStartRequestSchema.parse({ stageId: 'stage_1_1', count: 5, materialTimes: -1 })).toThrow();
    expect(() => CampaignAutoStartRequestSchema.parse({ stageId: 'stage_1_1', count: 5, extra: 1 })).toThrow();

    expect(CampaignAutoRefreshRequestSchema.parse({})).toEqual({});
    expect(CampaignAutoRefreshRequestSchema.parse({ stageId: 'stage_1_1' })).toEqual({ stageId: 'stage_1_1' });
  });

  it('响应 schema 拒绝缺字段或非法任务结构', () => {
    expect(() => CampaignAutoTaskSchema.parse({ stageId: 'stage_1_1', status: 'UNKNOWN' })).toThrow();
    expect(() =>
      CampaignAutoActionResponseSchema.parse({
        task: null,
        tasks: [],
        rewards: [],
        staminaSpent: 0,
        roundsSettled: 0,
      }),
    ).toThrow();
  });
});

describe('Wave 6A T6A-1 主线自动征战托管 E2E', () => {
  it('完整链路：启动 → 推进时钟 refresh 按轮扣体力发奖 → 同刻重复幂等 → stop 结算到期并取消剩余 → 再启动覆盖并满额 FINISHED', async () => {
    const h = await openHarness();
    const stageId = pickStageId(h.app, 0);
    const stage = h.app.context.tables.stagesById.get(stageId)!;
    const expectedOrder = stage.chapter * 1000 + stage.index;
    await seedCampaignProgress(h.app, h.playerId, stageId, 3, h.now());
    await setPlayerResources(h.app, h.playerId, { stamina: 100, maxStamina: 100, gold: 500, lastStaminaAt: h.now() });

    // 未登录请求拒绝
    const unauth = await h.app.inject({ method: 'GET', url: '/api/v1/campaign/auto/state' });
    expect(unauth.statusCode).toBe(401);

    const initialState = await getState(h);
    expect(initialState).toMatchObject({
      tasks: [],
      stamina: 100,
      maxStamina: 100,
      intervalSec: 30,
      finishGoldPerRound: 10,
      serverTime: BASE_NOW,
    });

    // 1. 启动托管：不立即扣体力
    const started = await postAction(h, 'start', { stageId, count: 10, materialTimes: 2 });
    expect(started.task).not.toBeNull();
    expect(started.task!).toMatchObject({
      stageId,
      stageName: stage.name,
      stageOrder: expectedOrder,
      targetCount: 10,
      completedCount: 0,
      remainingCount: 10,
      materialTimes: 2,
      startedAt: BASE_NOW,
      intervalSec: 30,
      status: 'RUNNING',
      nextTickAt: BASE_NOW + 30_000,
      pendingRewards: [],
    });
    expect(started.staminaSpent).toBe(0);
    expect(started.goldSpent).toBe(0);
    expect(started.roundsSettled).toBe(0);
    expect(started.playerState.player.stamina).toBe(100);
    const baseCopper = started.playerState.player.copper;
    const baseProgress = await readCampaignProgress(h.app, h.playerId, stageId);

    // 2. 推进 35s → refresh 结算 1 轮
    h.advance(35_000);
    const r1 = await postAction(h, 'refresh', { stageId });
    const roundCost = stage.staminaCost;
    expect(r1.roundsSettled).toBe(1);
    expect(r1.staminaSpent).toBe(roundCost);
    expect(r1.goldSpent).toBe(0);
    expect(r1.rewards).toEqual(expect.arrayContaining(stage.clearRewards.map((r) => ({ ...r, amount: r.amount }))));
    expect(r1.task).toMatchObject({
      completedCount: 1,
      remainingCount: 9,
      targetCount: 10,
      status: 'RUNNING',
      nextTickAt: BASE_NOW + 60_000,
    });
    expect(r1.playerState.player.stamina).toBe(100 - roundCost);
    expect(r1.playerState.player.copper).toBe(baseCopper + rewardAmountFor(stage.clearRewards, 'COPPER'));

    // 3. 同一时刻重复 refresh 幂等：不重复扣体力、不重复发奖
    const r1Repeat = await postAction(h, 'refresh', { stageId });
    expect(r1Repeat.roundsSettled).toBe(0);
    expect(r1Repeat.staminaSpent).toBe(0);
    expect(r1Repeat.rewards).toEqual([]);
    expect(r1Repeat.playerState.player.stamina).toBe(100 - roundCost);
    expect(r1Repeat.playerState.player.copper).toBe(baseCopper + rewardAmountFor(stage.clearRewards, 'COPPER'));
    expect(r1Repeat.task!.completedCount).toBe(1);

    // 4. 再推进 70s（距 startedAt 共 75s → 2 个到期轮次）→ 全量 refresh（不传 stageId）
    h.advance(70_000);
    const r2 = await postAction(h, 'refresh', {});
    expect(r2.task).toBeNull(); // 全量 refresh 未指定单一 task
    expect(r2.roundsSettled).toBe(2);
    expect(r2.staminaSpent).toBe(2 * roundCost);
    const afterR2 = r2.tasks.find((t) => t.stageId === stageId)!;
    expect(afterR2.completedCount).toBe(3);
    expect(afterR2.remainingCount).toBe(7);
    expect(afterR2.pendingRewards.length).toBeGreaterThan(0);
    expect(r2.playerState.player.stamina).toBe(100 - 3 * roundCost);

    // 5. stop：先结算已到期轮次（再推进 45s → startedAt 前进到 90s，now 150s，elapsed 60s → 2 轮到期），再置 IDLE、取消剩余次数
    h.advance(45_000);
    const stopped = await postAction(h, 'stop', { stageId });
    expect(stopped.roundsSettled).toBe(2);
    expect(stopped.staminaSpent).toBe(2 * roundCost);
    expect(stopped.goldSpent).toBe(0);
    expect(stopped.task).toMatchObject({
      stageId,
      status: 'IDLE',
      targetCount: 5,
      completedCount: 5,
      remainingCount: 0,
      nextTickAt: null,
      materialTimes: 2,
    });
    const expectedStaminaAfter5 = 100 - 5 * roundCost;
    expect(stopped.playerState.player.stamina).toBe(expectedStaminaAfter5);
    expect(stopped.playerState.player.copper).toBe(baseCopper + 5 * rewardAmountFor(stage.clearRewards, 'COPPER'));
    const progressAfterStop = await readCampaignProgress(h.app, h.playerId, stageId);
    expect(progressAfterStop.clears - baseProgress.clears).toBe(5);
    expect(progressAfterStop.dailyAttempts - baseProgress.dailyAttempts).toBe(5);

    // stop 后时间继续推进（100s，低于 300s 体力恢复周期避免自然回体干扰）也不会自动跑 IDLE 任务
    h.advance(100_000);
    const refreshIdle = await postAction(h, 'refresh', {});
    expect(refreshIdle.roundsSettled).toBe(0);
    expect(refreshIdle.staminaSpent).toBe(0);
    expect(refreshIdle.playerState.player.stamina).toBe(expectedStaminaAfter5);

    // 6. 再次 start 覆盖旧 IDLE 记录（重新计时、清空 pendingRewards、materialTimes 默认 0）
    const restarted = await postAction(h, 'start', { stageId, count: 3 });
    expect(restarted.task).toMatchObject({
      targetCount: 3,
      completedCount: 0,
      remainingCount: 3,
      materialTimes: 0,
      status: 'RUNNING',
      pendingRewards: [],
    });

    // 推进 150s → 到期 5 轮，受 targetCount=3 上限截断只结算 3 轮并置 FINISHED
    // （推进前重置体力恢复锚点为当前时刻，隔离自然回体对扣体差值的干扰）
    await setPlayerResources(h.app, h.playerId, {
      stamina: (await readPlayerRow(h.app, h.playerId)).stamina,
      maxStamina: 100,
      lastStaminaAt: h.now(),
    });
    h.advance(150_000);
    const beforeFinalStamina = (await readPlayerRow(h.app, h.playerId)).stamina;
    const finished = await postAction(h, 'refresh', { stageId });
    expect(finished.roundsSettled).toBe(3);
    expect(finished.staminaSpent).toBe(3 * roundCost);
    expect(finished.task).toMatchObject({
      targetCount: 3,
      completedCount: 3,
      remainingCount: 0,
      status: 'FINISHED',
      nextTickAt: null,
    });
    expect(finished.playerState.player.stamina).toBe(beforeFinalStamina - 3 * roundCost);
  });

  it('前置校验：三星通关门槛、未知关卡 404、同关卡重复启动 409、非法参数 400、多任务全量 refresh', async () => {
    const h = await openHarness();
    const stage0 = pickStageId(h.app, 0);
    const stage1 = pickStageId(h.app, 1);

    // 未通关
    const notCleared = await postError(h, 'start', { stageId: stage0, count: 3 }, 400);
    expect(notCleared.code).toBe('STAGE_NOT_CLEARED');

    // 仅 2 星未三星
    await seedCampaignProgress(h.app, h.playerId, stage0, 2, h.now());
    const twoStar = await postError(h, 'start', { stageId: stage0, count: 3 }, 400);
    expect(twoStar.code).toBe('STAGE_NOT_CLEARED');

    // 未知关卡
    const unknown = await postError(h, 'start', { stageId: 'stage_missing_xyz', count: 3 }, 404);
    expect(unknown.code).toBe('NOT_FOUND');

    // 参数越界
    expect((await postError(h, 'start', { stageId: stage0, count: 0 }, 400)).code).toBe('VALIDATION_ERROR');
    expect((await postError(h, 'start', { stageId: stage0, count: 101 }, 400)).code).toBe('VALIDATION_ERROR');

    // 关卡 0 三星启动；同关卡重复 start → 409 CONFLICT
    await seedCampaignProgress(h.app, h.playerId, stage0, 3, h.now());
    await postAction(h, 'start', { stageId: stage0, count: 4 });
    expect((await postError(h, 'start', { stageId: stage0, count: 4 }, 409)).code).toBe('CONFLICT');

    // 关卡 1 也可并行托管；全量 refresh 同时结算两个 RUNNING 任务
    await seedCampaignProgress(h.app, h.playerId, stage1, 3, h.now());
    await postAction(h, 'start', { stageId: stage1, count: 3 });
    h.advance(65_000);
    const both = await postAction(h, 'refresh', {});
    expect(both.roundsSettled).toBe(4); // 65s / 30s = 2 轮到期，两关各 2 轮
    expect(both.task).toBeNull();
    expect(both.tasks.filter((t) => t.status === 'RUNNING' || t.status === 'FINISHED')).toHaveLength(2);
    for (const task of both.tasks) {
      expect(task.completedCount).toBe(2);
    }
    expect(both.playerState.player.stamina).toBe(
      (await getState(h)).stamina, // state 接口一致
    );
  });

  it('体力不足时 refresh 仅结算可负担轮次且不报错、保留剩余进度；stop 不再扣剩余体力', async () => {
    const h = await openHarness();
    const stageId = pickStageId(h.app, 0);
    const stage = h.app.context.tables.stagesById.get(stageId)!;
    await seedCampaignProgress(h.app, h.playerId, stageId, 3, h.now());
    const partialStamina = stage.staminaCost * 2 + Math.max(1, Math.floor(stage.staminaCost / 2));
    await setPlayerResources(h.app, h.playerId, {
      stamina: partialStamina,
      maxStamina: 120,
      lastStaminaAt: h.now(),
    });

    await postAction(h, 'start', { stageId, count: 10 });
    h.advance(150_000); // 5 轮到期，但体力仅够 2 轮

    const refreshed = await postAction(h, 'refresh', { stageId });
    expect(refreshed.roundsSettled).toBe(2);
    expect(refreshed.staminaSpent).toBe(2 * stage.staminaCost);
    expect(refreshed.task).toMatchObject({
      targetCount: 10,
      completedCount: 2,
      remainingCount: 8,
      status: 'RUNNING',
    });
    const expectedLeft = partialStamina - 2 * stage.staminaCost;
    expect(refreshed.playerState.player.stamina).toBe(expectedLeft);

    // 再推进 10s（远低于 300s 体力自然恢复间隔）再次 refresh：体力不足继续等待，不报错
    h.advance(10_000);
    const retry = await postAction(h, 'refresh', { stageId });
    expect(retry.roundsSettled).toBe(0);
    expect(retry.staminaSpent).toBe(0);
    expect(retry.playerState.player.stamina).toBe(expectedLeft);
    expect(retry.task!.completedCount).toBe(2);

    // stop 取消剩余 8 轮，不扣剩余体力
    const stopped = await postAction(h, 'stop', { stageId });
    expect(stopped.task).toMatchObject({ status: 'IDLE', targetCount: 2, completedCount: 2, remainingCount: 0 });
    expect(stopped.playerState.player.stamina).toBe(expectedLeft);
  });

  it('finish 元宝立即完成：一次性扣元宝+体力、发奖、置 FINISHED；元宝/体力不足整体回滚', async () => {
    const h = await openHarness();
    const stageId = pickStageId(h.app, 0);
    const stage = h.app.context.tables.stagesById.get(stageId)!;
    await seedCampaignProgress(h.app, h.playerId, stageId, 3, h.now());
    await setPlayerResources(h.app, h.playerId, { stamina: 120, maxStamina: 120, gold: 1000, lastStaminaAt: h.now() });

    // 从未启动任务直接 finish → 404
    expect((await postError(h, 'finish', { stageId }, 404)).code).toBe('NOT_FOUND');

    await postAction(h, 'start', { stageId, count: 5 });
    h.advance(35_000);
    await postAction(h, 'refresh', { stageId }); // 已完成 1 轮，剩 4 轮

    const beforeFinish = await readPlayerRow(h.app, h.playerId);
    const beforeFinishProgress = await readCampaignProgress(h.app, h.playerId, stageId);
    const finished = await postAction(h, 'finish', { stageId });
    expect(finished.goldSpent).toBe(4 * CAMPAIGN_AUTO_FINISH_GOLD_PER_ROUND);
    expect(finished.staminaSpent).toBe(4 * stage.staminaCost);
    expect(finished.roundsSettled).toBe(4);
    expect(finished.rewards).toHaveLength(stage.clearRewards.length);
    expect(rewardAmountFor(finished.rewards, 'COPPER')).toBe(4 * rewardAmountFor(stage.clearRewards, 'COPPER'));
    expect(finished.task).toMatchObject({
      targetCount: 5,
      completedCount: 5,
      remainingCount: 0,
      status: 'FINISHED',
      nextTickAt: null,
    });
    expect(finished.playerState.player.gold).toBe(beforeFinish.gold - 4 * CAMPAIGN_AUTO_FINISH_GOLD_PER_ROUND);
    expect(finished.playerState.player.stamina).toBe(beforeFinish.stamina - 4 * stage.staminaCost);
    expect(finished.playerState.player.copper).toBe(
      beforeFinish.copper + 4 * rewardAmountFor(stage.clearRewards, 'COPPER'),
    );
    // 累计 pendingRewards 包含此前 refresh 的 1 轮 + finish 的 4 轮
    expect(rewardAmountFor(finished.task!.pendingRewards, 'COPPER')).toBe(
      5 * rewardAmountFor(stage.clearRewards, 'COPPER'),
    );
    const afterFinishProgress = await readCampaignProgress(h.app, h.playerId, stageId);
    expect(afterFinishProgress.clears - beforeFinishProgress.clears).toBe(4);
    expect(afterFinishProgress.dailyAttempts - beforeFinishProgress.dailyAttempts).toBe(4);

    // 已 FINISHED 任务再次 finish → 409
    expect((await postError(h, 'finish', { stageId }, 409)).code).toBe('CONFLICT');

    // 重启已 FINISHED 任务（target=4），分别验证元宝不足与体力不足回滚
    await postAction(h, 'start', { stageId, count: 4 });

    // 1) 元宝不足
    await setPlayerResources(h.app, h.playerId, { stamina: 120, maxStamina: 120, lastStaminaAt: h.now() });
    await setGold(h.app, h.playerId, 4 * CAMPAIGN_AUTO_FINISH_GOLD_PER_ROUND - 1);
    const snapBeforeGoldFail = await readPlayerRow(h.app, h.playerId);
    const progressBeforeGoldFail = await readCampaignProgress(h.app, h.playerId, stageId);
    const goldFail = await postError(h, 'finish', { stageId }, 400);
    expect(goldFail.code).toBe('INSUFFICIENT_RESOURCES');
    expect(await readPlayerRow(h.app, h.playerId)).toEqual(snapBeforeGoldFail);
    expect(await readCampaignProgress(h.app, h.playerId, stageId)).toEqual(progressBeforeGoldFail);
    expect((await getState(h)).tasks.find((t) => t.stageId === stageId)!).toMatchObject({
      status: 'RUNNING',
      completedCount: 0,
      targetCount: 4,
    });

    // 2) 体力不足（元宝充足）
    await setGold(h.app, h.playerId, 5000);
    const insufficientStamina = Math.max(0, 4 * stage.staminaCost - 1);
    await setPlayerResources(h.app, h.playerId, {
      stamina: insufficientStamina,
      maxStamina: 120,
      lastStaminaAt: h.now(),
    });
    const snapBeforeStaminaFail = await readPlayerRow(h.app, h.playerId);
    const progressBeforeStaminaFail = await readCampaignProgress(h.app, h.playerId, stageId);
    const staminaFail = await postError(h, 'finish', { stageId }, 400);
    expect(staminaFail.code).toBe('STAMINA_INSUFFICIENT');
    expect(await readPlayerRow(h.app, h.playerId)).toEqual(snapBeforeStaminaFail);
    expect(await readCampaignProgress(h.app, h.playerId, stageId)).toEqual(progressBeforeStaminaFail);
    expect((await getState(h)).tasks.find((t) => t.stageId === stageId)!).toMatchObject({
      status: 'RUNNING',
      completedCount: 0,
      targetCount: 4,
    });
  });

  it('口径对齐：托管 refresh 结算 n 轮与 /campaign/sweep 扫荡 n 轮的体力/铜币/奖励/关卡次数完全一致', async () => {
    const h = await openHarness();
    const second = await loginSecondPlayer(h.app);
    const stageId = pickStageId(h.app, 0);
    const stage = h.app.context.tables.stagesById.get(stageId)!;
    const initialProgress = await seedCampaignProgress(h.app, h.playerId, stageId, 3, h.now());
    await seedCampaignProgress(h.app, second.playerId, stageId, 3, h.now());

    await setPlayerResources(h.app, h.playerId, { stamina: 120, maxStamina: 120, gold: 100, lastStaminaAt: h.now() });
    await setPlayerResources(h.app, second.playerId, { stamina: 120, maxStamina: 120, gold: 100, lastStaminaAt: h.now() });

    const baseAutoRow = await readPlayerRow(h.app, h.playerId);
    const baseSweepRow = await readPlayerRow(h.app, second.playerId);

    await postAction(h, 'start', { stageId, count: 5 });
    h.advance(65_000); // 2 轮到期
    const autoRes = await postAction(h, 'refresh', { stageId });
    expect(autoRes.roundsSettled).toBe(2);

    const sweepResHttp = await h.app.inject({
      method: 'POST',
      url: '/api/v1/campaign/sweep',
      headers: second.headers,
      payload: { stageId, count: 2 },
    });
    expect(sweepResHttp.statusCode).toBe(200);
    const sweepRes = CampaignSweepResponseSchema.parse(sweepResHttp.json());

    expect(autoRes.rewards).toEqual(sweepRes.rewards);
    expect(120 - autoRes.playerState.player.stamina).toBe(120 - sweepRes.playerState.player.stamina);
    expect(120 - autoRes.playerState.player.stamina).toBe(stage.staminaCost * 2);
    expect(autoRes.playerState.player.copper - baseAutoRow.copper).toBe(
      sweepRes.playerState.player.copper - baseSweepRow.copper,
    );
    expect(autoRes.playerState.player.copper - baseAutoRow.copper).toBe(
      2 * rewardAmountFor(stage.clearRewards, 'COPPER'),
    );

    const autoProgress = await readCampaignProgress(h.app, h.playerId, stageId);
    const sweepProgress = await readCampaignProgress(h.app, second.playerId, stageId);
    expect(autoProgress.clears - initialProgress.clears).toBe(sweepProgress.clears - initialProgress.clears);
    expect(autoProgress.dailyAttempts).toBe(sweepProgress.dailyAttempts);
  });

  it('finish 先结算已到期轮次再仅对未到期轮次扣元宝，并写入 player_consume_ledger', async () => {
    const h = await openHarness();
    const stageId = pickStageId(h.app, 0);
    await seedCampaignProgress(h.app, h.playerId, stageId, 3, h.now());
    await setPlayerResources(h.app, h.playerId, {
      stamina: 120,
      maxStamina: 120,
      gold: 500,
      lastStaminaAt: h.now(),
    });

    await postAction(h, 'start', { stageId, count: 5 });
    h.advance(CAMPAIGN_AUTO_INTERVAL_SEC * 2 * 1000 + 1_000); // 2 轮已自然到期，仅剩 3 轮未到期

    const res = await postAction(h, 'finish', { stageId });
    expect(res.task?.status).toBe('FINISHED');
    expect(res.task?.completedCount).toBe(5);
    expect(res.roundsSettled).toBe(5);
    expect(res.goldSpent).toBe(3 * CAMPAIGN_AUTO_FINISH_GOLD_PER_ROUND);
    expect(res.playerState.player.gold).toBe(500 - 3 * CAMPAIGN_AUTO_FINISH_GOLD_PER_ROUND);

    const ledgerRs = await h.app.context.db.client.execute({
      sql: "SELECT amount, product_kind FROM player_consume_ledger WHERE player_id = ? AND product_kind = 'campaign_auto_finish'",
      args: [h.playerId],
    });
    expect(ledgerRs.rows).toHaveLength(1);
    expect(Number((ledgerRs.rows[0] as Record<string, unknown>).amount)).toBe(
      3 * CAMPAIGN_AUTO_FINISH_GOLD_PER_ROUND,
    );

    // 已 FINISHED 任务不可被 stop 篡改回 IDLE（返回 409）
    const stopFinished = await h.app.inject({
      method: 'POST',
      url: '/api/v1/campaign/auto/stop',
      headers: h.headers,
      payload: { stageId },
    });
    expect(stopFinished.statusCode).toBe(409);
  });

  it('体力不足暂停期间不累积免冷却信用，且到期满额时 stop 保持 FINISHED', async () => {
    const h = await openHarness();
    const stageId = pickStageId(h.app, 0);
    const stage = h.app.context.tables.stagesById.get(stageId)!;
    await seedCampaignProgress(h.app, h.playerId, stageId, 3, h.now());
    await setPlayerResources(h.app, h.playerId, {
      stamina: 0,
      maxStamina: 120,
      gold: 500,
      lastStaminaAt: h.now(),
    });

    await postAction(h, 'start', { stageId, count: 4 });
    // 0 体力空挂 3 轮时间后 refresh：无法结算，且计时锚点应推进到当前时刻
    h.advance(CAMPAIGN_AUTO_INTERVAL_SEC * 3 * 1000);
    const pausedRefresh = await postAction(h, 'refresh', { stageId });
    expect(pausedRefresh.roundsSettled).toBe(0);
    expect(pausedRefresh.task?.status).toBe('RUNNING');
    expect(pausedRefresh.serverTime).toBe(h.now());

    // 立刻补满体力后再 refresh：不得利用空挂时间瞬间免费结清 3 轮
    await setPlayerResources(h.app, h.playerId, {
      stamina: stage.staminaCost * 10,
      maxStamina: 120,
      gold: 500,
      lastStaminaAt: h.now(),
    });
    const immediateRefresh = await postAction(h, 'refresh', { stageId });
    expect(immediateRefresh.roundsSettled).toBe(0);

    // 推进 4 轮时间使全部轮次到期后直接调用 stop：应保持 FINISHED 而非退回 IDLE
    h.advance(CAMPAIGN_AUTO_INTERVAL_SEC * 4 * 1000);
    const stopWhenDue = await postAction(h, 'stop', { stageId });
    expect(stopWhenDue.roundsSettled).toBe(4);
    expect(stopWhenDue.task?.status).toBe('FINISHED');
  });
});
