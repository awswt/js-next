/**
 * Wave 6B · T6B-8 天界征战 / 无限幻境 服务端权威集成测试。
 *
 * 覆盖：双天界入口与等级门槛（Lv.1 可进试炼 3 层；Lv.20 解锁无限幻境 10 层）、
 * 开启幂等、逐层真实确定性战斗（同 seed 报告一致）、通关掉落与首通记录、
 * 失败不推进、通关全部层数、元宝重置（扣费 / 不足回滚）与每日 UTC 00:00 定时重置。
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import {
  AuthResponseSchema,
  Wave6bHeavenBattleResponseSchema,
  Wave6bHeavenResetResponseSchema,
  Wave6bHeavenStartResponseSchema,
  Wave6bHeavenStateResponseSchema,
  type HeavenView,
} from '@js/shared';
import { buildApp } from '../app.js';
import { wave6bHeavenRoutes } from '../routes/wave6b-heaven.js';

const TEST_JWT_SECRET = 'wave6b-heaven-e2e-secret-0123456789';
const BASE_NOW = Date.UTC(2026, 11, 28, 8, 0, 0);
const NEXT_UTC_MIDNIGHT = Date.UTC(2026, 11, 29, 0, 0, 0);

let app: FastifyInstance;
const clock = { now: BASE_NOW };
const seedBox = { value: 424242 };

interface GuestSession {
  playerId: string;
  headers: Record<string, string>;
}

async function createGuest(): Promise<GuestSession> {
  const res = await app.inject({ method: 'POST', url: '/api/v1/auth/guest', payload: {} });
  expect(res.statusCode).toBe(201);
  const auth = AuthResponseSchema.parse(JSON.parse(res.body) as unknown);
  return { playerId: auth.playerId, headers: { authorization: `Bearer ${auth.token}` } };
}

async function setPlayer(
  playerId: string,
  opts: { level?: number; gold?: number; copper?: number; spirit?: number; heroLevel?: number } = {},
): Promise<void> {
  await app.context.db.client.execute({
    sql: 'UPDATE players SET level = ?, gold = ?, copper = ?, spirit = ?, stamina = 500, max_stamina = 500 WHERE id = ?',
    args: [opts.level ?? 1, opts.gold ?? 0, opts.copper ?? 1000, opts.spirit ?? 500, playerId],
  });
  await app.context.db.client.execute({
    sql: 'UPDATE player_heroes SET level = ?, star = ? WHERE player_id = ?',
    args: [opts.heroLevel ?? 1, opts.heroLevel && opts.heroLevel >= 100 ? 5 : 1, playerId],
  });
}

function parseJson<T>(
  schema: { parse: (v: unknown) => T },
  res: { statusCode: number; body: string },
  expected = 200,
): T {
  if (res.statusCode !== expected) {
    throw new Error(`期望 HTTP ${expected}，实际 ${res.statusCode}：${res.body}`);
  }
  return schema.parse(JSON.parse(res.body) as unknown);
}

function errorCode(res: { statusCode: number; body: string }): string {
  expect(res.statusCode).toBeGreaterThanOrEqual(400);
  return (JSON.parse(res.body) as { code: string }).code;
}

function heavenById(state: { heavens: HeavenView[] }, id: number): HeavenView {
  const heaven = state.heavens.find((item) => item.id === id);
  if (!heaven) throw new Error(`missing heaven ${id}`);
  return heaven;
}

beforeAll(async () => {
  app = await buildApp({
    logger: false,
    databaseUrl: ':memory:',
    jwtSecret: TEST_JWT_SECRET,
    now: () => clock.now,
    seedGenerator: () => seedBox.value,
    authRateLimit: false,
    gmEnabled: false,
    gmAccount: false,
    redisUrl: null,
  });
  if (!app.hasRoute({ method: 'GET', url: '/api/v1/heaven/state' })) {
    await app.register(wave6bHeavenRoutes, { prefix: '/api/v1' });
  }
});

afterAll(async () => {
  try {
    await app.close();
  } catch {
    // ignore
  }
});

describe('轴 6B · T6B-8 天界征战 / 无限幻境', () => {
  it('GET /heaven/state：未登录 401；游客返回双天界（试炼 Lv.1 解锁、无限幻境 Lv.20 未解锁）', async () => {
    clock.now = BASE_NOW;
    const unauth = await app.inject({ method: 'GET', url: '/api/v1/heaven/state' });
    expect(unauth.statusCode).toBe(401);

    const guest = await createGuest();
    const res = await app.inject({ method: 'GET', url: '/api/v1/heaven/state', headers: guest.headers });
    const state = parseJson(Wave6bHeavenStateResponseSchema, res);
    expect(state.serverTime).toBe(BASE_NOW);
    expect(state.resetHourUtc).toBe(0);
    expect(state.heavens).toHaveLength(2);
    const infinity = heavenById(state, 1);
    expect(infinity.name).toBe('无限幻境');
    expect(infinity.unlockLevel).toBe(20);
    expect(infinity.layerCount).toBe(10);
    expect(infinity.campaignCount).toBe(10);
    expect(infinity.unlocked).toBe(false);
    expect(infinity.started).toBe(false);
    expect(infinity.currentLayer).toBe(0);
    expect(infinity.layers.map((layer) => layer.level)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
    expect(infinity.layers.map((layer) => layer.campaignId)).toEqual([25, 26, 31, 32, 33, 34, 35, 36, 37, 38]);
    const trial = heavenById(state, 2);
    expect(trial.name).toBe('无限幻境·试炼');
    expect(trial.unlockLevel).toBe(1);
    expect(trial.layerCount).toBe(3);
    expect(trial.campaignCount).toBe(3);
    expect(trial.unlocked).toBe(true);
    expect(trial.started).toBe(false);
    expect(trial.layers.map((layer) => layer.campaignId)).toEqual([39, 40, 41]);
    for (const layer of trial.layers) {
      expect(layer.enemies.length).toBeGreaterThanOrEqual(1);
      expect(layer.rewards.length).toBeGreaterThanOrEqual(1);
      expect(layer.canChallenge).toBe(false);
    }
  });

  it('等级门槛与开启幂等：Lv.1 不可进无限幻境；Lv.1 可开启试炼 3 层，重复开启幂等；未知天界 404', async () => {
    clock.now = BASE_NOW;
    const guest = await createGuest();
    await setPlayer(guest.playerId, { level: 1 });

    const denied = await app.inject({ method: 'POST', url: '/api/v1/heaven/1/start', headers: guest.headers });
    expect(errorCode(denied)).toBe('PREREQUISITE_NOT_MET');

    const started = parseJson(
      Wave6bHeavenStartResponseSchema,
      await app.inject({ method: 'POST', url: '/api/v1/heaven/2/start', headers: guest.headers }),
    );
    expect(started.started).toBe(true);
    const trial = heavenById(started.state, 2);
    expect(trial.started).toBe(true);
    expect(trial.currentLayer).toBe(1);
    expect(trial.clearedLayers).toEqual([]);
    expect(trial.nextRefreshAt).toBe(NEXT_UTC_MIDNIGHT);
    expect(trial.layers[0]?.unlocked).toBe(true);
    expect(trial.layers[0]?.canChallenge).toBe(true);
    expect(trial.layers[1]?.unlocked).toBe(false);
    expect(trial.layers[1]?.canChallenge).toBe(false);
    expect(heavenById(started.state, 1).started).toBe(false);

    const again = parseJson(
      Wave6bHeavenStartResponseSchema,
      await app.inject({ method: 'POST', url: '/api/v1/heaven/2/start', headers: guest.headers }),
    );
    expect(again.started).toBe(false);
    expect(heavenById(again.state, 2).currentLayer).toBe(1);
    expect(heavenById(again.state, 2).nextRefreshAt).toBe(NEXT_UTC_MIDNIGHT);

    const unknown = await app.inject({ method: 'POST', url: '/api/v1/heaven/99/start', headers: guest.headers });
    expect(errorCode(unknown)).toBe('NOT_FOUND');

    const badId = await app.inject({ method: 'POST', url: '/api/v1/heaven/abc/start', headers: guest.headers });
    expect(badId.statusCode).toBe(400);
  });

  it('未开启挑战当前层 → PREREQUISITE_NOT_MET；Lv.20 才可开启无限幻境（10 层）', async () => {
    clock.now = BASE_NOW;
    const guest = await createGuest();
    await setPlayer(guest.playerId, { level: 20, heroLevel: 120 });

    const notStarted = await app.inject({ method: 'POST', url: '/api/v1/heaven/1/battle', headers: guest.headers, payload: {} });
    expect(errorCode(notStarted)).toBe('PREREQUISITE_NOT_MET');

    const started = parseJson(
      Wave6bHeavenStartResponseSchema,
      await app.inject({ method: 'POST', url: '/api/v1/heaven/1/start', headers: guest.headers }),
    );
    expect(started.started).toBe(true);
    const infinity = heavenById(started.state, 1);
    expect(infinity.unlocked).toBe(true);
    expect(infinity.started).toBe(true);
    expect(infinity.currentLayer).toBe(1);
    expect(infinity.layerCount).toBe(10);
    expect(infinity.layers[0]?.canChallenge).toBe(true);
    expect(infinity.layers[1]?.canChallenge).toBe(false);

    // 非当前层 → 冲突
    const wrongLayer = await app.inject({
      method: 'POST',
      url: '/api/v1/heaven/1/battle',
      headers: guest.headers,
      payload: { layer: 3 },
    });
    expect(errorCode(wrongLayer)).toBe('CONFLICT');
  });

  it('逐层真实确定性战斗：胜利发掉落并推进；同 seed 报告完全一致；失败不推进', async () => {
    clock.now = BASE_NOW;
    const guest = await createGuest();
    await setPlayer(guest.playerId, { level: 300, heroLevel: 200, gold: 500, copper: 1000, spirit: 500 });
    const started = parseJson(
      Wave6bHeavenStartResponseSchema,
      await app.inject({ method: 'POST', url: '/api/v1/heaven/1/start', headers: guest.headers }),
    );
    const copperBefore = started.playerState.player.copper;

    seedBox.value = 9001;
    const first = parseJson(
      Wave6bHeavenBattleResponseSchema,
      await app.inject({ method: 'POST', url: '/api/v1/heaven/1/battle', headers: guest.headers, payload: {} }),
    );
    expect(first.heavenId).toBe(1);
    expect(first.layer).toBe(1);
    expect(first.won).toBe(true);
    expect(first.firstClear).toBe(true);
    expect(first.battleReport.seed).toBe(9001);
    expect(first.battleReport.rounds.length).toBeGreaterThan(0);
    expect(first.battleReport.summary.winnerSide).toBe('PLAYER');
    expect(first.rewards.length).toBeGreaterThanOrEqual(2);
    const copperReward = first.rewards.find((reward) => reward.type === 'COPPER');
    expect(copperReward).toBeTruthy();
    expect(first.playerState.player.copper).toBeGreaterThan(copperBefore);
    const after = heavenById(first.state, 1);
    expect(after.clearedLayers).toEqual([1]);
    expect(after.currentLayer).toBe(2);
    expect(after.finished).toBe(false);
    expect(after.layers[0]?.cleared).toBe(true);
    expect(after.layers[1]?.canChallenge).toBe(true);
    expect(after.layers[1]?.unlocked).toBe(true);
    expect(after.layers[2]?.canChallenge).toBe(false);
    expect(after.nextRefreshAt).toBe(NEXT_UTC_MIDNIGHT);

    // 同 seed 重放：元宝重置后用相同 seed 再打第 1 层，战斗报告应逐字节一致（除 seed 外全部相同 → 深度相等）
    const reset = parseJson(
      Wave6bHeavenResetResponseSchema,
      await app.inject({ method: 'POST', url: '/api/v1/heaven/1/reset', headers: guest.headers, payload: { mode: 'gold' } }),
    );
    expect(reset.reset).toBe(true);
    expect(reset.goldSpent).toBe(50);
    expect(reset.playerState.player.gold).toBe(450);
    const resetHeaven = heavenById(reset.state, 1);
    expect(resetHeaven.clearedLayers).toEqual([]);
    expect(resetHeaven.currentLayer).toBe(1);
    expect(resetHeaven.finished).toBe(false);

    seedBox.value = 9001;
    const replay = parseJson(
      Wave6bHeavenBattleResponseSchema,
      await app.inject({ method: 'POST', url: '/api/v1/heaven/1/battle', headers: guest.headers, payload: {} }),
    );
    expect(replay.battleReport).toEqual(first.battleReport);

    // 失败不推进：新游客仅 Lv.20、1 级 1 星武将挑战无限幻境第 1 层（敌方 Lv.22 队长 2 星）
    const weak = await createGuest();
    await setPlayer(weak.playerId, { level: 20, heroLevel: 1, copper: 1000 });
    await app.inject({ method: 'POST', url: '/api/v1/heaven/1/start', headers: weak.headers });
    seedBox.value = 12345;
    const lost = parseJson(
      Wave6bHeavenBattleResponseSchema,
      await app.inject({ method: 'POST', url: '/api/v1/heaven/1/battle', headers: weak.headers, payload: {} }),
    );
    expect(lost.won).toBe(false);
    expect(lost.rewards).toEqual([]);
    expect(lost.battleReport.summary.winnerSide).not.toBe('PLAYER');
    const weakAfter = heavenById(lost.state, 1);
    expect(weakAfter.clearedLayers).toEqual([]);
    expect(weakAfter.currentLayer).toBe(1);
    expect(weakAfter.finished).toBe(false);
    expect(weakAfter.layers[0]?.canChallenge).toBe(true);
    expect(weakAfter.layers[1]?.canChallenge).toBe(false);
  });

  it('通关试炼全部 3 层 → finished，再战冲突；元宝不足回滚；重置后恢复', async () => {
    clock.now = BASE_NOW;
    const guest = await createGuest();
    await setPlayer(guest.playerId, { level: 300, heroLevel: 200, gold: 20 });
    await app.inject({ method: 'POST', url: '/api/v1/heaven/2/start', headers: guest.headers });

    for (let layer = 1; layer <= 3; layer += 1) {
      seedBox.value = 7000 + layer;
      const res = parseJson(
        Wave6bHeavenBattleResponseSchema,
        await app.inject({ method: 'POST', url: '/api/v1/heaven/2/battle', headers: guest.headers, payload: {} }),
      );
      expect(res.layer).toBe(layer);
      expect(res.won).toBe(true);
      expect(res.firstClear).toBe(true);
      expect(res.battleReport.summary.winnerSide).toBe('PLAYER');
      const trial = heavenById(res.state, 2);
      expect(trial.clearedLayers).toEqual(Array.from({ length: layer }, (_, index) => index + 1));
      expect(trial.finished).toBe(layer === 3);
      expect(trial.currentLayer).toBe(layer === 3 ? 3 : layer + 1);
    }

    const done = await app.inject({ method: 'POST', url: '/api/v1/heaven/2/battle', headers: guest.headers, payload: {} });
    expect(errorCode(done)).toBe('CONFLICT');

    // 元宝不足：重置失败且进度不变（事务回滚）
    await app.context.db.client.execute({ sql: 'UPDATE players SET gold = 0 WHERE id = ?', args: [guest.playerId] });
    const poor = await app.inject({
      method: 'POST',
      url: '/api/v1/heaven/2/reset',
      headers: guest.headers,
      payload: { mode: 'gold' },
    });
    expect(errorCode(poor)).toBe('INSUFFICIENT_RESOURCES');
    const stateAfterFail = parseJson(
      Wave6bHeavenStateResponseSchema,
      await app.inject({ method: 'GET', url: '/api/v1/heaven/2/state'.replace('/2/state', '/state'), headers: guest.headers }),
    );
    const stillDone = heavenById(stateAfterFail, 2);
    expect(stillDone.finished).toBe(true);
    expect(stillDone.clearedLayers).toEqual([1, 2, 3]);
    expect(stateAfterFail.heavens.find((item) => item.id === 2)?.resettable).toBe(true);

    // 每日未到点：daily 模式冲突
    const earlyDaily = await app.inject({
      method: 'POST',
      url: '/api/v1/heaven/2/reset',
      headers: guest.headers,
      payload: { mode: 'daily' },
    });
    expect(errorCode(earlyDaily)).toBe('CONFLICT');

    // 补足元宝后 gold 重置成功
    await app.context.db.client.execute({ sql: 'UPDATE players SET gold = 100 WHERE id = ?', args: [guest.playerId] });
    const paid = parseJson(
      Wave6bHeavenResetResponseSchema,
      await app.inject({ method: 'POST', url: '/api/v1/heaven/2/reset', headers: guest.headers, payload: { mode: 'gold' } }),
    );
    expect(paid.reset).toBe(true);
    expect(paid.goldSpent).toBe(20);
    expect(paid.playerState.player.gold).toBe(80);
    const resetHeaven = heavenById(paid.state, 2);
    expect(resetHeaven.finished).toBe(false);
    expect(resetHeaven.started).toBe(true);
    expect(resetHeaven.currentLayer).toBe(1);
    expect(resetHeaven.clearedLayers).toEqual([]);
    expect(resetHeaven.layers[0]?.canChallenge).toBe(true);

    // 无进度时 gold 重置不扣费
    const noop = parseJson(
      Wave6bHeavenResetResponseSchema,
      await app.inject({ method: 'POST', url: '/api/v1/heaven/2/reset', headers: guest.headers, payload: { mode: 'gold' } }),
    );
    expect(noop.reset).toBe(false);
    expect(noop.goldSpent).toBe(0);
    expect(noop.playerState.player.gold).toBe(80);
  });

  it('每日 UTC 00:00 定时重置：跨日后进度回卷到第 1 层并可重新获得掉落', async () => {
    clock.now = BASE_NOW;
    const guest = await createGuest();
    await setPlayer(guest.playerId, { level: 300, heroLevel: 200, gold: 0, copper: 1000 });
    await app.inject({ method: 'POST', url: '/api/v1/heaven/1/start', headers: guest.headers });
    seedBox.value = 8801;
    const cleared = parseJson(
      Wave6bHeavenBattleResponseSchema,
      await app.inject({ method: 'POST', url: '/api/v1/heaven/1/battle', headers: guest.headers, payload: {} }),
    );
    expect(cleared.won).toBe(true);
    expect(heavenById(cleared.state, 1).currentLayer).toBe(2);
    const copperAfterClear = cleared.playerState.player.copper;

    // 到点前（当日 23:59:59）：状态不变
    clock.now = NEXT_UTC_MIDNIGHT - 1000;
    const beforeMidnight = parseJson(
      Wave6bHeavenStateResponseSchema,
      await app.inject({ method: 'GET', url: '/api/v1/heaven/state', headers: guest.headers }),
    );
    expect(heavenById(beforeMidnight, 1).currentLayer).toBe(2);
    expect(heavenById(beforeMidnight, 1).clearedLayers).toEqual([1]);

    // 跨日 00:00:00：自动回卷（started 保持 true，currentLayer=1，cleared=[]，刷新时间顺延一天）
    clock.now = NEXT_UTC_MIDNIGHT;
    const afterMidnight = parseJson(
      Wave6bHeavenStateResponseSchema,
      await app.inject({ method: 'GET', url: '/api/v1/heaven/state', headers: guest.headers }),
    );
    const refreshed = heavenById(afterMidnight, 1);
    expect(refreshed.started).toBe(true);
    expect(refreshed.finished).toBe(false);
    expect(refreshed.currentLayer).toBe(1);
    expect(refreshed.clearedLayers).toEqual([]);
    expect(refreshed.nextRefreshAt).toBe(Date.UTC(2026, 11, 30, 0, 0, 0));
    expect(refreshed.layers[0]?.canChallenge).toBe(true);

    // 新的一天可再次挑战第 1 层并获得掉落
    seedBox.value = 8802;
    const nextDay = parseJson(
      Wave6bHeavenBattleResponseSchema,
      await app.inject({ method: 'POST', url: '/api/v1/heaven/1/battle', headers: guest.headers, payload: {} }),
    );
    expect(nextDay.layer).toBe(1);
    expect(nextDay.won).toBe(true);
    expect(nextDay.firstClear).toBe(true);
    expect(nextDay.playerState.player.copper).toBeGreaterThan(copperAfterClear);
    expect(heavenById(nextDay.state, 1).clearedLayers).toEqual([1]);
    expect(heavenById(nextDay.state, 1).currentLayer).toBe(2);

    // 到点时调用 daily 重置：返回 reset=true 且不扣元宝
    clock.now = Date.UTC(2026, 11, 30, 0, 0, 0);
    const daily = parseJson(
      Wave6bHeavenResetResponseSchema,
      await app.inject({ method: 'POST', url: '/api/v1/heaven/1/reset', headers: guest.headers, payload: { mode: 'daily' } }),
    );
    expect(daily.reset).toBe(true);
    expect(daily.goldSpent).toBe(0);
    expect(heavenById(daily.state, 1).currentLayer).toBe(1);
    expect(heavenById(daily.state, 1).clearedLayers).toEqual([]);
  });

  it('战斗响应里的其它天界同样经过跨日校正（buildState 顺序刷新）', async () => {
    clock.now = BASE_NOW;
    const guest = await createGuest();
    await setPlayer(guest.playerId, { level: 300, heroLevel: 200 });
    const start1 = await app.inject({ method: 'POST', url: '/api/v1/heaven/1/start', headers: guest.headers });
    expect(start1.statusCode).toBe(200);
    const start2 = await app.inject({ method: 'POST', url: '/api/v1/heaven/2/start', headers: guest.headers });
    expect(start2.statusCode).toBe(200);

    // 试炼（天界 2）先清掉第 1 层
    seedBox.value = 6101;
    const cleared2 = parseJson(
      Wave6bHeavenBattleResponseSchema,
      await app.inject({ method: 'POST', url: '/api/v1/heaven/2/battle', headers: guest.headers, payload: {} }),
    );
    expect(cleared2.won).toBe(true);
    expect(heavenById(cleared2.state, 2).currentLayer).toBe(2);
    expect(heavenById(cleared2.state, 2).clearedLayers).toEqual([1]);

    // 跨日之后再打天界 1：响应中天界 2 应已回卷，而不是旧快照
    clock.now = NEXT_UTC_MIDNIGHT;
    seedBox.value = 6102;
    const cleared1 = parseJson(
      Wave6bHeavenBattleResponseSchema,
      await app.inject({ method: 'POST', url: '/api/v1/heaven/1/battle', headers: guest.headers, payload: {} }),
    );
    expect(cleared1.won).toBe(true);
    expect(heavenById(cleared1.state, 1).currentLayer).toBe(2);
    expect(heavenById(cleared1.state, 1).clearedLayers).toEqual([1]);
    const refreshed2 = heavenById(cleared1.state, 2);
    expect(refreshed2.started).toBe(true);
    expect(refreshed2.currentLayer).toBe(1);
    expect(refreshed2.clearedLayers).toEqual([]);
    expect(refreshed2.nextRefreshAt).toBe(Date.UTC(2026, 11, 30, 0, 0, 0));
  });

  it('并发两次元宝重置只扣一次费（锁内重读进度）', async () => {
    clock.now = BASE_NOW;
    const guest = await createGuest();
    await setPlayer(guest.playerId, { level: 300, heroLevel: 200, gold: 20 });
    const start = await app.inject({ method: 'POST', url: '/api/v1/heaven/2/start', headers: guest.headers });
    expect(start.statusCode).toBe(200);
    seedBox.value = 6201;
    const cleared = parseJson(
      Wave6bHeavenBattleResponseSchema,
      await app.inject({ method: 'POST', url: '/api/v1/heaven/2/battle', headers: guest.headers, payload: {} }),
    );
    expect(cleared.won).toBe(true);

    const [resA, resB] = await Promise.all([
      app.inject({ method: 'POST', url: '/api/v1/heaven/2/reset', headers: guest.headers, payload: { mode: 'gold' } }),
      app.inject({ method: 'POST', url: '/api/v1/heaven/2/reset', headers: guest.headers, payload: { mode: 'gold' } }),
    ]);
    expect(resA.statusCode).toBe(200);
    expect(resB.statusCode).toBe(200);
    const a = parseJson(Wave6bHeavenResetResponseSchema, resA);
    const b = parseJson(Wave6bHeavenResetResponseSchema, resB);
    // 只允许扣费一次：恰好一个请求真正执行重置并扣 20 元宝，另一个在锁内看到无进度、不扣费
    expect([a.reset, b.reset].filter(Boolean)).toHaveLength(1);
    expect(a.goldSpent + b.goldSpent).toBe(20);
    expect(heavenById(a.state, 2).currentLayer).toBe(1);
    expect(heavenById(a.state, 2).clearedLayers).toEqual([]);
    expect(heavenById(b.state, 2).clearedLayers).toEqual([]);
    // 扣费后的余额只有 0：两次请求若都判断「可重置」并扣费，第二次会因元宝不足失败而非返回 200
    const paid = a.reset ? a : b;
    expect(paid.playerState.player.gold).toBe(0);
    // 再次重置：已无进度可重置，不再扣费
    const repeated = parseJson(
      Wave6bHeavenResetResponseSchema,
      await app.inject({ method: 'POST', url: '/api/v1/heaven/2/reset', headers: guest.headers, payload: { mode: 'gold' } }),
    );
    expect(repeated.reset).toBe(false);
    expect(repeated.goldSpent).toBe(0);
    expect(repeated.playerState.player.gold).toBe(0);
    const after = parseJson(
      Wave6bHeavenStateResponseSchema,
      await app.inject({ method: 'GET', url: '/api/v1/heaven/state', headers: guest.headers }),
    );
    expect(heavenById(after, 2).currentLayer).toBe(1);
    expect(heavenById(after, 2).clearedLayers).toEqual([]);
  });
});
