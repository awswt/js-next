/**
 * Phase 9.5 WP11 服务端权威集成测试（真实 Fastify + 临时 SQLite）：
 * 覆盖木人巷（回合限制 / 里程碑 / 快速通关）、镇妖塔 200 层（逐层 / 扫荡 / 跨日重置）、
 * 试炼塔 46 关、八卦塔（宝箱 / 每日次数 / 购买次数 / 元宝不足回滚）、
 * 地阁 / 斩妖训练（鼓舞+刷新）/ 兑泽寺（条件判定），以及失败不推进进度与防重领。
 */
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { FastifyInstance } from 'fastify';
import { getTableConfig as getPgTableConfig } from 'drizzle-orm/pg-core';
import { getTableConfig as getSqliteTableConfig } from 'drizzle-orm/sqlite-core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  AuthResponseSchema,
  Wp11ActionResponseSchema,
  Wp11ChallengeResponseSchema,
  Wp11ClaimResponseSchema,
  Wp11DummyLeaderboardResponseSchema,
  Wp11ModeDetailResponseSchema,
  Wp11PveStateResponseSchema,
  Wp11SweepResponseSchema,
} from '@js/shared';
import { buildApp } from '../app.js';
import {
  P9_WP11_PVE_PG_DDL,
  P9_WP11_PVE_SQLITE_DDL,
} from '../db/p9-wp11-pve.schema.js';
import * as sqliteSchema from '../db/schema.sqlite.js';
import * as pgSchema from '../db/schema.pg.js';

const TEST_JWT_SECRET = 'wp11-pve-test-secret-0123456789';

let app: FastifyInstance;
let tempDir: string;
let currentNowMs = Date.UTC(2026, 11, 22, 8, 0, 0);
let seedCounter = 20261222;

async function removeTempDir(dir: string, maxWaitMs = 15_000): Promise<void> {
  const deadline = Date.now() + maxWaitMs;
  for (;;) {
    try {
      await rm(dir, { recursive: true, force: true, maxRetries: 0 });
      return;
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code;
      if ((code !== 'EBUSY' && code !== 'EPERM' && code !== 'ENOTEMPTY') || Date.now() >= deadline) return;
      await new Promise((resolve) => setTimeout(resolve, 250));
    }
  }
}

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

async function boostPlayer(
  playerId: string,
  opts: { level?: number; gold?: number; heroLevel?: number; stamina?: number } = {},
): Promise<void> {
  await app.context.db.client.execute({
    sql: 'UPDATE players SET level = ?, gold = ?, copper = 500000, spirit = 50000, stamina = ?, max_stamina = 500 WHERE id = ?',
    args: [opts.level ?? 300, opts.gold ?? 5000, opts.stamina ?? 500, playerId],
  });
  await app.context.db.client.execute({
    sql: 'UPDATE player_heroes SET level = ?, star = 5 WHERE player_id = ?',
    args: [opts.heroLevel ?? 200, playerId],
  });
}

function parseJson<T>(schema: { parse: (v: unknown) => T }, res: { statusCode: number; body: string }, expected = 200): T {
  if (res.statusCode !== expected) {
    throw new Error(`期望 HTTP ${expected}，实际 ${res.statusCode}：${res.body}`);
  }
  return schema.parse(JSON.parse(res.body) as unknown);
}

function errorCode(res: { body: string }): string {
  return (JSON.parse(res.body) as { code: string }).code;
}

async function readModeState(playerId: string, mode: string): Promise<Record<string, unknown>> {
  const result = await app.context.db.client.execute({
    sql: 'SELECT state_json FROM p9_wp11_mode_state WHERE player_id = ? AND mode = ?',
    args: [playerId, mode],
  });
  const raw = result.rows[0]?.state_json;
  return raw ? (JSON.parse(String(raw)) as Record<string, unknown>) : {};
}

async function writeModeState(playerId: string, mode: string, state: Record<string, unknown>): Promise<void> {
  await app.context.db.client.execute({
    sql: 'UPDATE p9_wp11_mode_state SET state_json = ? WHERE player_id = ? AND mode = ?',
    args: [JSON.stringify(state), playerId, mode],
  });
}

beforeAll(async () => {
  tempDir = await mkdtemp(path.join(tmpdir(), 'js-wp11-pve-'));
  app = await buildApp({
    logger: false,
    databaseUrl: `file:${path.join(tempDir, 'wp11.db')}`,
    jwtSecret: TEST_JWT_SECRET,
    seedGenerator: () => {
      seedCounter = (seedCounter * 1664525 + 1013904223) >>> 0;
      return seedCounter;
    },
    now: () => currentNowMs,
    heartbeatIntervalMs: 40,
  });
}, 30_000);

afterAll(async () => {
  try {
    await app.close();
  } catch {
    // ignore
  }
  await new Promise((resolve) => setTimeout(resolve, 120));
  await removeTempDir(tempDir);
}, 30_000);

describe('WP11 双端 DB Schema 与鉴权边界', () => {
  it('SQLite 与 PostgreSQL 四张 p9_wp11_* 表逐列对齐，DDL 均为 9 条', () => {
    const pairs = [
      [sqliteSchema.p9Wp11Daily, pgSchema.p9Wp11Daily],
      [sqliteSchema.p9Wp11Progress, pgSchema.p9Wp11Progress],
      [sqliteSchema.p9Wp11Claims, pgSchema.p9Wp11Claims],
      [sqliteSchema.p9Wp11ModeState, pgSchema.p9Wp11ModeState],
    ] as const;
    for (const [sq, pg] of pairs) {
      const sqCfg = getSqliteTableConfig(sq);
      const pgCfg = getPgTableConfig(pg);
      expect(sqCfg.name).toBe(pgCfg.name);
      expect(sqCfg.columns.map((c) => c.name)).toEqual(pgCfg.columns.map((c) => c.name));
    }
    expect(P9_WP11_PVE_SQLITE_DDL).toHaveLength(9);
    expect(P9_WP11_PVE_PG_DDL).toHaveLength(9);
  });

  it('未携带 JWT 访问全部 WP11 接口均返回 401', async () => {
    const endpoints: [string, string][] = [
      ['GET', '/api/v1/wp11/state'],
      ['GET', '/api/v1/wp11/modes/dummy'],
      ['GET', '/api/v1/wp11/dummy/leaderboard'],
      ['POST', '/api/v1/wp11/modes/dummy/challenge'],
      ['POST', '/api/v1/wp11/modes/zhenyaota/sweep'],
      ['POST', '/api/v1/wp11/modes/dummy/claim'],
      ['POST', '/api/v1/wp11/modes/sealMonster/action'],
    ];
    for (const [method, url] of endpoints) {
      const res = await app.inject({ method: method as 'GET' | 'POST', url, payload: method === 'POST' ? {} : undefined });
      expect(res.statusCode, `${method} ${url}`).toBe(401);
    }
  });

  it('非法模式与非法入参返回 400', async () => {
    const g = await createGuest();
    const badMode = await app.inject({ method: 'GET', url: '/api/v1/wp11/modes/not-a-mode', headers: g.headers });
    expect(badMode.statusCode).toBe(400);
    // Ch.75：守卫链路顺序为「401 鉴权 → 403 等级硬锁 → 400 入参校验」，先拉到开放等级再验证空 body 返回 400。
    await boostPlayer(g.playerId);
    const emptyTarget = await app.inject({
      method: 'POST',
      url: '/api/v1/wp11/modes/dummy/challenge',
      headers: g.headers,
      payload: {},
    });
    expect(emptyTarget.statusCode).toBe(400);
  });
});

describe('WP11 木人巷：伤害/回合试炼、里程碑、快速通关与伤害榜', () => {
  it('逐关挑战、回合限制结算、首通/重复奖励、里程碑防重领、快速通关与排行榜', async () => {
    const g = await createGuest();
    await boostPlayer(g.playerId);

    const state0 = parseJson(
      Wp11PveStateResponseSchema,
      await app.inject({ method: 'GET', url: '/api/v1/wp11/state', headers: g.headers }),
    );
    const dummyState = state0.modes.find((m) => m.mode === 'dummy')!;
    expect(dummyState.totalStages).toBe(32);
    expect(dummyState.unlocked).toBe(true);
    expect(dummyState.maxCleared).toBe(0);

    const detail = parseJson(
      Wp11ModeDetailResponseSchema,
      await app.inject({ method: 'GET', url: '/api/v1/wp11/modes/dummy', headers: g.headers }),
    );
    expect(detail.stages).toHaveLength(32);
    expect(detail.milestones).toHaveLength(3);
    expect(detail.stages[0]!.maxTurn).toBe(10);
    expect(detail.stages[0]!.enemies[0]!.name.length).toBeGreaterThan(0);

    // 跳关被拒绝
    const skip = await app.inject({
      method: 'POST',
      url: '/api/v1/wp11/modes/dummy/challenge',
      headers: g.headers,
      payload: { targetIndex: 2 },
    });
    expect(skip.statusCode).toBe(400);
    expect(errorCode(skip)).toBe('STAGE_LOCKED');

    // 挑战第 1 关（10 回合限制）
    const first = parseJson(
      Wp11ChallengeResponseSchema,
      await app.inject({
        method: 'POST',
        url: '/api/v1/wp11/modes/dummy/challenge',
        headers: g.headers,
        payload: { targetIndex: 1 },
      }),
    );
    expect(first.completed).toBe(true);
    expect(first.firstClear).toBe(true);
    expect(first.damageDealt).toBeGreaterThan(0);
    expect(first.turns).toBeLessThanOrEqual(10);
    expect(first.battleReport.summary.roundsPlayed).toBe(first.turns);
    expect(first.rewards.length).toBeGreaterThan(0);
    expect(first.modeState.maxCleared).toBe(1);
    expect(first.stage.cleared).toBe(true);
    expect(first.modeState.dailyUsed).toBe(1);
    expect(first.modeState.bestScore).toBeGreaterThanOrEqual(1000);

    // 再次挑战同一关：首通标记已被占用 → 仅发重复奖励
    const repeat = parseJson(
      Wp11ChallengeResponseSchema,
      await app.inject({
        method: 'POST',
        url: '/api/v1/wp11/modes/dummy/challenge',
        headers: g.headers,
        payload: { targetId: 'dummy_1' },
      }),
    );
    expect(repeat.completed).toBe(true);
    expect(repeat.firstClear).toBe(false);
    expect(repeat.rewards.map((r) => r.type).sort()).toEqual(['COPPER', 'PLAYER_EXP']);

    // 里程碑领取 + 防重领
    const claim = parseJson(
      Wp11ClaimResponseSchema,
      await app.inject({
        method: 'POST',
        url: '/api/v1/wp11/modes/dummy/claim',
        headers: g.headers,
        payload: { claimKey: 'milestone:dummy_milestone_1' },
      }),
    );
    expect(claim.claimKey).toBe('milestone:dummy_milestone_1');
    expect(claim.rewards.length).toBeGreaterThan(0);
    const copperBefore = claim.playerState.player.copper;

    const dupClaim = await app.inject({
      method: 'POST',
      url: '/api/v1/wp11/modes/dummy/claim',
      headers: g.headers,
      payload: { claimKey: 'milestone:dummy_milestone_1' },
    });
    expect(dupClaim.statusCode).toBe(409);
    expect(errorCode(dupClaim)).toBe('CONFLICT');

    const afterDup = parseJson(
      Wp11PveStateResponseSchema,
      await app.inject({ method: 'GET', url: '/api/v1/wp11/state', headers: g.headers }),
    );
    expect(afterDup.modes.find((m) => m.mode === 'dummy')!.claimedKeys).toContain('milestone:dummy_milestone_1');
    const detailAfter = parseJson(
      Wp11ModeDetailResponseSchema,
      await app.inject({ method: 'GET', url: '/api/v1/wp11/modes/dummy', headers: g.headers }),
    );
    expect(detailAfter.stages[0]!.firstClearClaimed).toBe(true);
    expect(detailAfter.milestones[0]!.claimed).toBe(true);

    // 快速通关（扫荡）每日 1 次
    const sweep = parseJson(
      Wp11SweepResponseSchema,
      await app.inject({ method: 'POST', url: '/api/v1/wp11/modes/dummy/sweep', headers: g.headers, payload: {} }),
    );
    expect(sweep.sweptIds).toEqual(['dummy_1']);
    expect(sweep.rewards.length).toBeGreaterThan(0);
    expect(sweep.modeState.sweepUsed).toBe(1);
    const dupSweep = await app.inject({
      method: 'POST',
      url: '/api/v1/wp11/modes/dummy/sweep',
      headers: g.headers,
      payload: {},
    });
    expect(dupSweep.statusCode).toBe(409);
    expect(errorCode(dupSweep)).toBe('CONFLICT');

    // 伤害榜按真实战报累计最高伤害排序
    const board = parseJson(
      Wp11DummyLeaderboardResponseSchema,
      await app.inject({ method: 'GET', url: '/api/v1/wp11/dummy/leaderboard', headers: g.headers }),
    );
    expect(board.entries.length).toBeGreaterThanOrEqual(1);
    expect(board.entries[0]!.bestScore).toBeGreaterThan(0);
    expect(claim.playerState.player.copper).toBeGreaterThan(copperBefore - 1);
  });

  it('未达到开放等级时木人巷拒绝挑战', async () => {
    const g = await createGuest();
    const res = await app.inject({
      method: 'POST',
      url: '/api/v1/wp11/modes/dummy/challenge',
      headers: g.headers,
      payload: { targetId: 'dummy_1' },
    });
    // Ch.75：路由级等级硬锁统一 403 + PREREQUISITE_NOT_MET，并回传结构化门槛（取自 wp11-pve.json openLevel）。
    expect(res.statusCode).toBe(403);
    expect(errorCode(res)).toBe('PREREQUISITE_NOT_MET');
    expect((JSON.parse(res.body) as { details?: unknown }).details).toEqual({
      feature: 'wp11-pve-dungeons',
      requiredLevel: 30,
      currentLevel: 1,
    });
    // 同为 1 级：试炼塔（openLevel=25）按模式精细拒绝，镇妖塔（openLevel=1）放行到业务层（1 级挑战失败而非 403）。
    const trials = await app.inject({ method: 'GET', url: '/api/v1/wp11/modes/trials', headers: g.headers });
    expect(trials.statusCode).toBe(403);
    expect((JSON.parse(trials.body) as { details?: { requiredLevel?: number } }).details?.requiredLevel).toBe(25);
    const zhenyaota = await app.inject({ method: 'GET', url: '/api/v1/wp11/modes/zhenyaota', headers: g.headers });
    expect(zhenyaota.statusCode).toBe(200);
  });
});

describe('WP11 镇妖塔 200 层：逐层挑战 / 扫荡 / 跨日重置', () => {
  it('顺序解锁、首通与重复奖励、一键扫荡及跨日次数归零', async () => {
    const g = await createGuest();
    await boostPlayer(g.playerId);

    const detail = parseJson(
      Wp11ModeDetailResponseSchema,
      await app.inject({ method: 'GET', url: '/api/v1/wp11/modes/zhenyaota', headers: g.headers }),
    );
    expect(detail.stages).toHaveLength(200);
    expect(detail.stages[199]!.index).toBe(200);

    const skip = await app.inject({
      method: 'POST',
      url: '/api/v1/wp11/modes/zhenyaota/challenge',
      headers: g.headers,
      payload: { targetIndex: 2 },
    });
    expect(skip.statusCode).toBe(400);
    expect(errorCode(skip)).toBe('STAGE_LOCKED');

    for (const floor of [1, 2, 3]) {
      const res = parseJson(
        Wp11ChallengeResponseSchema,
        await app.inject({
          method: 'POST',
          url: '/api/v1/wp11/modes/zhenyaota/challenge',
          headers: g.headers,
          payload: { targetIndex: floor },
        }),
      );
      expect(res.completed).toBe(true);
      expect(res.firstClear).toBe(true);
      expect(res.modeState.maxCleared).toBe(floor);
      expect(res.rewards.length).toBeGreaterThan(0);
      expect(res.stage.cleared).toBe(true);
    }

    const sweep = parseJson(
      Wp11SweepResponseSchema,
      await app.inject({ method: 'POST', url: '/api/v1/wp11/modes/zhenyaota/sweep', headers: g.headers, payload: {} }),
    );
    expect(sweep.sweptIds).toEqual(['zhenyaota_1', 'zhenyaota_2', 'zhenyaota_3']);
    expect(sweep.rewards.find((r) => r.type === 'COPPER')!.amount).toBeGreaterThan(0);
    expect(sweep.modeState.sweepUsed).toBe(1);
    expect(sweep.modeState.maxCleared).toBe(3);

    const dupSweep = await app.inject({
      method: 'POST',
      url: '/api/v1/wp11/modes/zhenyaota/sweep',
      headers: g.headers,
      payload: {},
    });
    expect(dupSweep.statusCode).toBe(409);

    // 跨日：每日次数与扫荡次数归零，进度保留
    currentNowMs += 86_400_000;
    const nextDay = parseJson(
      Wp11PveStateResponseSchema,
      await app.inject({ method: 'GET', url: '/api/v1/wp11/state', headers: g.headers }),
    );
    const zt = nextDay.modes.find((m) => m.mode === 'zhenyaota')!;
    expect(zt.dailyUsed).toBe(0);
    expect(zt.sweepUsed).toBe(0);
    expect(zt.maxCleared).toBe(3);

    const sweepAgain = parseJson(
      Wp11SweepResponseSchema,
      await app.inject({ method: 'POST', url: '/api/v1/wp11/modes/zhenyaota/sweep', headers: g.headers, payload: {} }),
    );
    expect(sweepAgain.sweptIds).toEqual(['zhenyaota_1', 'zhenyaota_2', 'zhenyaota_3']);
  });
});

describe('WP11 试炼塔 46 关 / 地阁 / 斩妖训练 / 兑泽寺', () => {
  it('试炼塔 46 关顺序挑战与扫荡', async () => {
    const g = await createGuest();
    await boostPlayer(g.playerId);
    const detail = parseJson(
      Wp11ModeDetailResponseSchema,
      await app.inject({ method: 'GET', url: '/api/v1/wp11/modes/trials', headers: g.headers }),
    );
    expect(detail.stages).toHaveLength(46);
    const skip = await app.inject({
      method: 'POST',
      url: '/api/v1/wp11/modes/trials/challenge',
      headers: g.headers,
      payload: { targetIndex: 2 },
    });
    expect(skip.statusCode).toBe(400);
    const c1 = parseJson(
      Wp11ChallengeResponseSchema,
      await app.inject({
        method: 'POST',
        url: '/api/v1/wp11/modes/trials/challenge',
        headers: g.headers,
        payload: { targetIndex: 1 },
      }),
    );
    expect(c1.completed).toBe(true);
    const c2 = parseJson(
      Wp11ChallengeResponseSchema,
      await app.inject({
        method: 'POST',
        url: '/api/v1/wp11/modes/trials/challenge',
        headers: g.headers,
        payload: { targetIndex: 2 },
      }),
    );
    expect(c2.completed).toBe(true);
    const sweep = parseJson(
      Wp11SweepResponseSchema,
      await app.inject({
        method: 'POST',
        url: '/api/v1/wp11/modes/trials/sweep',
        headers: g.headers,
        payload: { toIndex: 2 },
      }),
    );
    expect(sweep.sweptIds).toEqual(['trial_1', 'trial_2']);
  });

  it('地阁 63 阶首关挑战成功并发放奖励', async () => {
    const g = await createGuest();
    await boostPlayer(g.playerId);
    const detail = parseJson(
      Wp11ModeDetailResponseSchema,
      await app.inject({ method: 'GET', url: '/api/v1/wp11/modes/earthPavilion', headers: g.headers }),
    );
    expect(detail.stages).toHaveLength(63);
    const res = parseJson(
      Wp11ChallengeResponseSchema,
      await app.inject({
        method: 'POST',
        url: '/api/v1/wp11/modes/earthPavilion/challenge',
        headers: g.headers,
        payload: { targetIndex: 1 },
      }),
    );
    expect(res.completed).toBe(true);
    expect(res.firstClear).toBe(true);
    expect(res.rewards.length).toBeGreaterThan(0);
  });

  it('斩妖训练：鼓舞叠加、查表加经验、刷新清零', async () => {
    const g = await createGuest();
    await boostPlayer(g.playerId, { gold: 5000 });
    const detail = parseJson(
      Wp11ModeDetailResponseSchema,
      await app.inject({ method: 'GET', url: '/api/v1/wp11/modes/sealMonster', headers: g.headers }),
    );
    expect(detail.stages).toHaveLength(60);
    expect(detail.buffs).toHaveLength(10);

    const inspire1 = parseJson(
      Wp11ActionResponseSchema,
      await app.inject({
        method: 'POST',
        url: '/api/v1/wp11/modes/sealMonster/action',
        headers: g.headers,
        payload: { action: 'inspire' },
      }),
    );
    expect(inspire1.applied).toBe(true);
    expect(inspire1.modeState.dailyExtra.buffStacks).toBe(1);

    const challenge = parseJson(
      Wp11ChallengeResponseSchema,
      await app.inject({
        method: 'POST',
        url: '/api/v1/wp11/modes/sealMonster/challenge',
        headers: g.headers,
        payload: { targetIndex: 1 },
      }),
    );
    expect(challenge.completed).toBe(true);
    const heroExpTotal = challenge.rewards
      .filter((r) => r.type === 'HERO_EXP')
      .reduce((sum, r) => sum + r.amount, 0);
    // 首通 2×60 = 120，加鼓舞 1 层（sealmonster_buffs[0].exp = 40）→ 160
    expect(heroExpTotal).toBe(160);

    const refresh = parseJson(
      Wp11ActionResponseSchema,
      await app.inject({
        method: 'POST',
        url: '/api/v1/wp11/modes/sealMonster/action',
        headers: g.headers,
        payload: { action: 'refresh' },
      }),
    );
    expect(refresh.applied).toBe(true);
    expect(refresh.modeState.dailyExtra.buffStacks).toBe(0);

    const badAction = await app.inject({
      method: 'POST',
      url: '/api/v1/wp11/modes/sealMonster/action',
      headers: g.headers,
      payload: { action: 'buy_attempts' },
    });
    expect(badAction.statusCode).toBe(400);
  });

  it('兑泽寺 78 关条件试炼：条件不可跳过、通关发放奖励', async () => {
    const g = await createGuest();
    await boostPlayer(g.playerId);
    const detail = parseJson(
      Wp11ModeDetailResponseSchema,
      await app.inject({ method: 'GET', url: '/api/v1/wp11/modes/lakeTemple', headers: g.headers }),
    );
    expect(detail.stages).toHaveLength(78);
    expect(detail.conditionTypes).toHaveLength(6);
    expect(detail.stages[0]!.condition).toBeDefined();

    const res = parseJson(
      Wp11ChallengeResponseSchema,
      await app.inject({
        method: 'POST',
        url: '/api/v1/wp11/modes/lakeTemple/challenge',
        headers: g.headers,
        payload: { targetIndex: 1 },
      }),
    );
    expect(res.won).toBe(true);
    expect(res.conditionMet).toBe(true);
    expect(res.completed).toBe(true);
    expect(res.firstClear).toBe(true);
  });
});

describe('WP11 八卦塔：每日次数 / 购买次数 / 宝箱防重领 / 元宝不足事务回滚', () => {
  it('逐层挑战到第 3 层开箱、次数耗尽后购买、元宝不足时回滚', async () => {
    const g = await createGuest();
    await boostPlayer(g.playerId, { gold: 1000 });
    const detail = parseJson(
      Wp11ModeDetailResponseSchema,
      await app.inject({ method: 'GET', url: '/api/v1/wp11/modes/bagua', headers: g.headers }),
    );
    expect(detail.stages).toHaveLength(50);
    expect(detail.templates).toHaveLength(5);
    expect(detail.mode.dailyLimit).toBe(6);

    for (const floor of [1, 2, 3]) {
      const res = parseJson(
        Wp11ChallengeResponseSchema,
        await app.inject({
          method: 'POST',
          url: '/api/v1/wp11/modes/bagua/challenge',
          headers: g.headers,
          payload: { targetIndex: floor },
        }),
      );
      expect(res.completed).toBe(true);
      expect(res.firstClear).toBe(true);
    }
    const stage3 = parseJson(
      Wp11ModeDetailResponseSchema,
      await app.inject({ method: 'GET', url: '/api/v1/wp11/modes/bagua', headers: g.headers }),
    ).stages[2]!;
    expect(stage3.chestPool && stage3.chestPool.length).toBeGreaterThan(0);

    const chest = parseJson(
      Wp11ClaimResponseSchema,
      await app.inject({
        method: 'POST',
        url: '/api/v1/wp11/modes/bagua/claim',
        headers: g.headers,
        payload: { claimKey: 'chest:bagua_3' },
      }),
    );
    expect(chest.claimKey).toBe('chest:bagua_3');
    expect(chest.rewards).toHaveLength(1);
    expect(chest.modeState.claimedKeys).toContain('chest:bagua_3');
    const dupChest = await app.inject({
      method: 'POST',
      url: '/api/v1/wp11/modes/bagua/claim',
      headers: g.headers,
      payload: { claimKey: 'chest:bagua_3' },
    });
    expect(dupChest.statusCode).toBe(409);

    // 刷满每日 6 次（已用 3 次，再打 3 次第 1 层）
    for (let i = 0; i < 3; i += 1) {
      const res = parseJson(
        Wp11ChallengeResponseSchema,
        await app.inject({
          method: 'POST',
          url: '/api/v1/wp11/modes/bagua/challenge',
          headers: g.headers,
          payload: { targetIndex: 1 },
        }),
      );
      expect(res.completed).toBe(true);
    }
    const limitHit = await app.inject({
      method: 'POST',
      url: '/api/v1/wp11/modes/bagua/challenge',
      headers: g.headers,
      payload: { targetIndex: 1 },
    });
    expect(limitHit.statusCode).toBe(409);
    expect(errorCode(limitHit)).toBe('CONFLICT');

    // 购买挑战次数：扣 10 元宝，上限 +1
    const goldBefore = 1000;
    const buy = parseJson(
      Wp11ActionResponseSchema,
      await app.inject({
        method: 'POST',
        url: '/api/v1/wp11/modes/bagua/action',
        headers: g.headers,
        payload: { action: 'buy_attempts' },
      }),
    );
    expect(buy.applied).toBe(true);
    expect(buy.costGold).toBe(10);
    expect(buy.modeState.dailyLimit).toBe(7);
    expect(buy.modeState.dailyExtra.extraAttempts).toBe(1);
    expect(buy.playerState.player.gold).toBe(goldBefore - 10);

    const afterBuy = parseJson(
      Wp11ChallengeResponseSchema,
      await app.inject({
        method: 'POST',
        url: '/api/v1/wp11/modes/bagua/challenge',
        headers: g.headers,
        payload: { targetIndex: 1 },
      }),
    );
    expect(afterBuy.completed).toBe(true);
    expect(afterBuy.modeState.dailyUsed).toBe(7);

    // 元宝清零后再次购买：扣款失败 → 事务回滚，次数与 extra 都不变
    await app.context.db.client.execute({ sql: 'UPDATE players SET gold = 0 WHERE id = ?', args: [g.playerId] });
    const broke = await app.inject({
      method: 'POST',
      url: '/api/v1/wp11/modes/bagua/action',
      headers: g.headers,
      payload: { action: 'buy_attempts' },
    });
    expect(broke.statusCode).toBe(400);
    expect(errorCode(broke)).toBe('INSUFFICIENT_RESOURCES');
    const afterBroke = parseJson(
      Wp11PveStateResponseSchema,
      await app.inject({ method: 'GET', url: '/api/v1/wp11/state', headers: g.headers }),
    );
    const bagua = afterBroke.modes.find((m) => m.mode === 'bagua')!;
    expect(bagua.dailyLimit).toBe(7);
    expect(bagua.dailyExtra.extraAttempts).toBe(1);
    expect(bagua.dailyUsed).toBe(7);
  });
});

describe('WP11 失败与回滚：战败不推进进度、不发奖', () => {
  it('1 级新号挑战镇妖塔第 1 层失败：未通关、无奖励、无首通标记', async () => {
    const g = await createGuest();
    // 给少量粮草但保持 1 级武将，确保战败而非被体力拦截
    await app.context.db.client.execute({
      sql: 'UPDATE players SET stamina = 100, max_stamina = 100 WHERE id = ?',
      args: [g.playerId],
    });
    const res = parseJson(
      Wp11ChallengeResponseSchema,
      await app.inject({
        method: 'POST',
        url: '/api/v1/wp11/modes/zhenyaota/challenge',
        headers: g.headers,
        payload: { targetIndex: 1 },
      }),
    );
    expect(res.won).toBe(false);
    expect(res.completed).toBe(false);
    expect(res.firstClear).toBe(false);
    expect(res.rewards).toEqual([]);
    expect(res.modeState.maxCleared).toBe(0);
    expect(res.modeState.clearedCount).toBe(0);
    expect(res.stage.cleared).toBe(false);
    expect(res.stage.clears).toBe(0);
    expect(res.stage.firstClearClaimed).toBe(false);
    expect(res.modeState.claimedKeys).toEqual([]);
    expect(res.modeState.dailyUsed).toBe(1);
  });
});

describe('Wave 6B 镇妖塔：体力消耗 / 补充体力 / 重置楼层', () => {
  it('每次挑战消耗 1 点体力，耗尽拦截；补充体力扣元宝且受每日上限约束；重置楼层可重新首通', async () => {
    const g = await createGuest();
    await boostPlayer(g.playerId, { gold: 500 });

    const first = parseJson(
      Wp11ChallengeResponseSchema,
      await app.inject({
        method: 'POST',
        url: '/api/v1/wp11/modes/zhenyaota/challenge',
        headers: g.headers,
        payload: { targetIndex: 1 },
      }),
    );
    expect(first.completed).toBe(true);
    expect(first.modeState.zhenyaota!.tili).toBe(9);

    for (let i = 0; i < 9; i += 1) {
      const res = parseJson(
        Wp11ChallengeResponseSchema,
        await app.inject({
          method: 'POST',
          url: '/api/v1/wp11/modes/zhenyaota/challenge',
          headers: g.headers,
          payload: { targetIndex: 1 },
        }),
      );
      expect(res.completed).toBe(true);
    }
    const exhausted = await app.inject({
      method: 'POST',
      url: '/api/v1/wp11/modes/zhenyaota/challenge',
      headers: g.headers,
      payload: { targetIndex: 1 },
    });
    expect(exhausted.statusCode).toBe(409);
    expect(errorCode(exhausted)).toBe('CONFLICT');

    const addOne = parseJson(
      Wp11ActionResponseSchema,
      await app.inject({
        method: 'POST',
        url: '/api/v1/wp11/modes/zhenyaota/action',
        headers: g.headers,
        payload: { action: 'add_tili', num: 1 },
      }),
    );
    expect(addOne.applied).toBe(true);
    expect(addOne.costGold).toBe(20);
    expect(addOne.modeState.zhenyaota!.tili).toBe(1);
    expect(addOne.modeState.zhenyaota!.tiliBoughtToday).toBe(1);
    expect(addOne.playerState.player.gold).toBe(480);

    // 请求 20 点，但只补到上限 10 点，只按实际补充的 9 点收费
    const addToMax = parseJson(
      Wp11ActionResponseSchema,
      await app.inject({
        method: 'POST',
        url: '/api/v1/wp11/modes/zhenyaota/action',
        headers: g.headers,
        payload: { action: 'add_tili', num: 20 },
      }),
    );
    expect(addToMax.costGold).toBe(180);
    expect(addToMax.modeState.zhenyaota!.tili).toBe(10);
    expect(addToMax.modeState.zhenyaota!.tiliBoughtToday).toBe(2);
    expect(addToMax.playerState.player.gold).toBe(300);

    const addFull = await app.inject({
      method: 'POST',
      url: '/api/v1/wp11/modes/zhenyaota/action',
      headers: g.headers,
      payload: { action: 'add_tili', num: 1 },
    });
    expect(addFull.statusCode).toBe(409);
    expect(errorCode(addFull)).toBe('CONFLICT');

    const uncleared = await app.inject({
      method: 'POST',
      url: '/api/v1/wp11/modes/zhenyaota/action',
      headers: g.headers,
      payload: { action: 'refresh_floor', level: 5 },
    });
    expect(uncleared.statusCode).toBe(400);
    expect(errorCode(uncleared)).toBe('PREREQUISITE_NOT_MET');

    for (let i = 1; i <= 3; i += 1) {
      const refresh = parseJson(
        Wp11ActionResponseSchema,
        await app.inject({
          method: 'POST',
          url: '/api/v1/wp11/modes/zhenyaota/action',
          headers: g.headers,
          payload: { action: 'refresh_floor', level: 1 },
        }),
      );
      expect(refresh.applied).toBe(true);
      expect(refresh.costGold).toBe(0);
      expect(refresh.modeState.zhenyaota!.refreshesToday).toBe(i);
      expect(refresh.modeState.clearedCount).toBe(0);

      const detail = parseJson(
        Wp11ModeDetailResponseSchema,
        await app.inject({ method: 'GET', url: '/api/v1/wp11/modes/zhenyaota', headers: g.headers }),
      );
      expect(detail.stages[0]!.cleared).toBe(false);
      expect(detail.stages[0]!.firstClearClaimed).toBe(false);

      const again = parseJson(
        Wp11ChallengeResponseSchema,
        await app.inject({
          method: 'POST',
          url: '/api/v1/wp11/modes/zhenyaota/challenge',
          headers: g.headers,
          payload: { targetIndex: 1 },
        }),
      );
      expect(again.completed).toBe(true);
      expect(again.firstClear).toBe(true);
      expect(again.modeState.maxCleared).toBe(1);
    }
    const refreshLimit = await app.inject({
      method: 'POST',
      url: '/api/v1/wp11/modes/zhenyaota/action',
      headers: g.headers,
      payload: { action: 'refresh_floor', level: 1 },
    });
    expect(refreshLimit.statusCode).toBe(409);
    expect(errorCode(refreshLimit)).toBe('CONFLICT');
  });
});

describe('Wave 6B 八卦塔：武将生命续航 / 丹药 / 奖池 / 一击必杀', () => {
  interface RawBaguaHero {
    id: string;
    templateId: string;
    hp: number;
    maxHp: number;
    dead: boolean;
  }
  interface RawBagua {
    heroes: RawBaguaHero[];
    hpRecoverNum: number;
    reviveNum: number;
  }

  it('武将生命跨层保留，回血/复活药消耗与校验，全灭拦截挑战', async () => {
    const g = await createGuest();
    await boostPlayer(g.playerId, { gold: 1000 });

    const first = parseJson(
      Wp11ChallengeResponseSchema,
      await app.inject({
        method: 'POST',
        url: '/api/v1/wp11/modes/bagua/challenge',
        headers: g.headers,
        payload: { targetIndex: 1 },
      }),
    );
    const view = first.modeState.bagua!;
    expect(view.heroes.length).toBeGreaterThan(0);
    for (const hero of view.heroes) {
      expect(hero.maxHp).toBeGreaterThan(0);
      expect(hero.hp).toBeGreaterThanOrEqual(0);
      expect(hero.hp).toBeLessThanOrEqual(hero.maxHp);
    }
    const heroId = view.heroes[0]!.heroId;

    // 构造残血状态：进入战斗时的生命上限不超过残留生命，战后写回
    const raw = (await readModeState(g.playerId, 'bagua')) as { bagua: RawBagua };
    raw.bagua.heroes[0]!.hp = 1;
    raw.bagua.heroes[0]!.dead = false;
    raw.bagua.hpRecoverNum = 1;
    raw.bagua.reviveNum = 1;
    await writeModeState(g.playerId, 'bagua', raw);
    const carried = parseJson(
      Wp11ChallengeResponseSchema,
      await app.inject({
        method: 'POST',
        url: '/api/v1/wp11/modes/bagua/challenge',
        headers: g.headers,
        payload: { targetIndex: 1 },
      }),
    );
    expect(carried.completed).toBe(true);
    expect(carried.modeState.bagua!.heroes.find((hero) => hero.heroId === heroId)!.hp).toBeLessThanOrEqual(1);

    // 回血药：残血恢复满，扣除 1 瓶
    const raw2 = (await readModeState(g.playerId, 'bagua')) as { bagua: RawBagua };
    const hpRecoverBefore = raw2.bagua.hpRecoverNum;
    raw2.bagua.heroes[0]!.hp = 1;
    raw2.bagua.heroes[0]!.dead = false;
    await writeModeState(g.playerId, 'bagua', raw2);
    const recover = parseJson(
      Wp11ActionResponseSchema,
      await app.inject({
        method: 'POST',
        url: '/api/v1/wp11/modes/bagua/action',
        headers: g.headers,
        payload: { action: 'use_potion', potion: 'recover', heroId },
      }),
    );
    expect(recover.applied).toBe(true);
    expect(recover.costGold).toBe(0);
    expect(recover.modeState.bagua!.hpRecoverNum).toBe(hpRecoverBefore - 1);
    const healed = recover.modeState.bagua!.heroes.find((hero) => hero.heroId === heroId)!;
    expect(healed.hp).toBe(healed.maxHp);
    expect(healed.dead).toBe(false);

    const recoverFull = await app.inject({
      method: 'POST',
      url: '/api/v1/wp11/modes/bagua/action',
      headers: g.headers,
      payload: { action: 'use_potion', potion: 'recover', heroId },
    });
    expect(recoverFull.statusCode).toBe(409);
    expect(errorCode(recoverFull)).toBe('CONFLICT');

    const missingHero = await app.inject({
      method: 'POST',
      url: '/api/v1/wp11/modes/bagua/action',
      headers: g.headers,
      payload: { action: 'use_potion', potion: 'recover', heroId: 'hero_not_exist' },
    });
    expect(missingHero.statusCode).toBe(404);
    expect(errorCode(missingHero)).toBe('NOT_FOUND');

    // 复活药：阵亡恢复 50% 生命
    const raw3 = (await readModeState(g.playerId, 'bagua')) as { bagua: RawBagua };
    raw3.bagua.heroes[0]!.hp = 0;
    raw3.bagua.heroes[0]!.dead = true;
    await writeModeState(g.playerId, 'bagua', raw3);
    const revive = parseJson(
      Wp11ActionResponseSchema,
      await app.inject({
        method: 'POST',
        url: '/api/v1/wp11/modes/bagua/action',
        headers: g.headers,
        payload: { action: 'use_potion', potion: 'revive', heroId },
      }),
    );
    expect(revive.modeState.bagua!.reviveNum).toBe(0);
    const revived = revive.modeState.bagua!.heroes.find((hero) => hero.heroId === heroId)!;
    expect(revived.dead).toBe(false);
    expect(revived.hp).toBe(Math.ceil(revived.maxHp * 0.5));

    const reviveAlive = await app.inject({
      method: 'POST',
      url: '/api/v1/wp11/modes/bagua/action',
      headers: g.headers,
      payload: { action: 'use_potion', potion: 'revive', heroId },
    });
    expect(reviveAlive.statusCode).toBe(409);
    expect(errorCode(reviveAlive)).toBe('CONFLICT');

    // 全员阵亡：挑战被拦截；复活药耗尽时无法复活
    const raw4 = (await readModeState(g.playerId, 'bagua')) as { bagua: RawBagua };
    for (const hero of raw4.bagua.heroes) {
      hero.hp = 0;
      hero.dead = true;
    }
    raw4.bagua.reviveNum = 0;
    await writeModeState(g.playerId, 'bagua', raw4);
    const deadBlocked = await app.inject({
      method: 'POST',
      url: '/api/v1/wp11/modes/bagua/challenge',
      headers: g.headers,
      payload: { targetIndex: 1 },
    });
    expect(deadBlocked.statusCode).toBe(409);
    expect(errorCode(deadBlocked)).toBe('CONFLICT');
    const noPotion = await app.inject({
      method: 'POST',
      url: '/api/v1/wp11/modes/bagua/action',
      headers: g.headers,
      payload: { action: 'use_potion', potion: 'revive', heroId },
    });
    expect(noPotion.statusCode).toBe(409);
    expect(errorCode(noPotion)).toBe('CONFLICT');

    // 恢复一名武将后可继续挑战
    const raw5 = (await readModeState(g.playerId, 'bagua')) as { bagua: RawBagua };
    raw5.bagua.heroes[0]!.hp = raw5.bagua.heroes[0]!.maxHp;
    raw5.bagua.heroes[0]!.dead = false;
    await writeModeState(g.playerId, 'bagua', raw5);
    const recovered = parseJson(
      Wp11ChallengeResponseSchema,
      await app.inject({
        method: 'POST',
        url: '/api/v1/wp11/modes/bagua/challenge',
        headers: g.headers,
        payload: { targetIndex: 1 },
      }),
    );
    expect(recovered.completed).toBe(true);
  });

  it('奖池移除扣费递增、至少保留一件，抽取后不可重复领取；一击必杀扣元宝通关', async () => {
    const g = await createGuest();
    await boostPlayer(g.playerId, { gold: 1000 });
    for (const floor of [1, 2, 3]) {
      parseJson(
        Wp11ChallengeResponseSchema,
        await app.inject({
          method: 'POST',
          url: '/api/v1/wp11/modes/bagua/challenge',
          headers: g.headers,
          payload: { targetIndex: floor },
        }),
      );
    }

    const drawLocked = await app.inject({
      method: 'POST',
      url: '/api/v1/wp11/modes/bagua/action',
      headers: g.headers,
      payload: { action: 'lottery_draw', stageId: 'bagua_4' },
    });
    expect(drawLocked.statusCode).toBe(400);
    expect(errorCode(drawLocked)).toBe('STAGE_LOCKED');

    const remove1 = parseJson(
      Wp11ActionResponseSchema,
      await app.inject({
        method: 'POST',
        url: '/api/v1/wp11/modes/bagua/action',
        headers: g.headers,
        payload: { action: 'lottery_remove', stageId: 'bagua_3', itemId: 'bagua_chest_1_3_1' },
      }),
    );
    expect(remove1.applied).toBe(true);
    expect(remove1.costGold).toBe(0);
    expect(remove1.modeState.bagua!.lottery!.removedIds).toEqual(['bagua_chest_1_3_1']);
    expect(remove1.playerState.player.gold).toBe(1000);

    const dupRemove = await app.inject({
      method: 'POST',
      url: '/api/v1/wp11/modes/bagua/action',
      headers: g.headers,
      payload: { action: 'lottery_remove', stageId: 'bagua_3', itemId: 'bagua_chest_1_3_1' },
    });
    expect(dupRemove.statusCode).toBe(409);
    expect(errorCode(dupRemove)).toBe('CONFLICT');

    // 第 6 件不在前 5 个候选内，不可移除
    const notCandidate = await app.inject({
      method: 'POST',
      url: '/api/v1/wp11/modes/bagua/action',
      headers: g.headers,
      payload: { action: 'lottery_remove', stageId: 'bagua_3', itemId: 'bagua_chest_1_3_6' },
    });
    expect(notCandidate.statusCode).toBe(404);
    expect(errorCode(notCandidate)).toBe('NOT_FOUND');

    let gold = 1000;
    const removals = [
      ['bagua_chest_1_3_2', 10],
      ['bagua_chest_1_3_3', 30],
      ['bagua_chest_1_3_4', 60],
    ] as const;
    for (const [itemId, cost] of removals) {
      const removed = parseJson(
        Wp11ActionResponseSchema,
        await app.inject({
          method: 'POST',
          url: '/api/v1/wp11/modes/bagua/action',
          headers: g.headers,
          payload: { action: 'lottery_remove', stageId: 'bagua_3', itemId },
        }),
      );
      gold -= cost;
      expect(removed.costGold).toBe(cost);
      expect(removed.playerState.player.gold).toBe(gold);
    }
    const keepLast = await app.inject({
      method: 'POST',
      url: '/api/v1/wp11/modes/bagua/action',
      headers: g.headers,
      payload: { action: 'lottery_remove', stageId: 'bagua_3', itemId: 'bagua_chest_1_3_5' },
    });
    expect(keepLast.statusCode).toBe(409);
    expect(errorCode(keepLast)).toBe('CONFLICT');

    const draw = parseJson(
      Wp11ActionResponseSchema,
      await app.inject({
        method: 'POST',
        url: '/api/v1/wp11/modes/bagua/action',
        headers: g.headers,
        payload: { action: 'lottery_draw', stageId: 'bagua_3' },
      }),
    );
    expect(draw.applied).toBe(true);
    expect(draw.drawnItemId).toBe('bagua_chest_1_3_5');
    expect(draw.rewards).toHaveLength(1);
    expect(draw.rewards![0]).toMatchObject({ type: 'ITEM', itemId: 'item_treasure_mibao', amount: 1 });
    expect(draw.modeState.bagua!.lottery).toBeNull();
    expect(draw.modeState.claimedKeys).toContain('chest:bagua_3');

    const drawAgain = await app.inject({
      method: 'POST',
      url: '/api/v1/wp11/modes/bagua/action',
      headers: g.headers,
      payload: { action: 'lottery_draw', stageId: 'bagua_3' },
    });
    expect(drawAgain.statusCode).toBe(409);
    expect(errorCode(drawAgain)).toBe('CONFLICT');

    const kill = parseJson(
      Wp11ActionResponseSchema,
      await app.inject({
        method: 'POST',
        url: '/api/v1/wp11/modes/bagua/action',
        headers: g.headers,
        payload: { action: 'one_kill', stageId: 'bagua_4' },
      }),
    );
    expect(kill.applied).toBe(true);
    expect(kill.costGold).toBe(50);
    expect(kill.playerState.player.gold).toBe(gold - 50);
    expect(kill.battleReport).toBeDefined();
    expect(kill.stage!.id).toBe('bagua_4');
    expect(kill.modeState.maxCleared).toBe(4);
    expect(kill.rewards!.length).toBeGreaterThan(0);

    await app.context.db.client.execute({ sql: 'UPDATE players SET gold = 0 WHERE id = ?', args: [g.playerId] });
    const broke = await app.inject({
      method: 'POST',
      url: '/api/v1/wp11/modes/bagua/action',
      headers: g.headers,
      payload: { action: 'one_kill', stageId: 'bagua_4' },
    });
    expect(broke.statusCode).toBe(400);
    expect(errorCode(broke)).toBe('INSUFFICIENT_RESOURCES');
    const state = parseJson(
      Wp11PveStateResponseSchema,
      await app.inject({ method: 'GET', url: '/api/v1/wp11/state', headers: g.headers }),
    );
    expect(state.modes.find((m) => m.mode === 'bagua')!.maxCleared).toBe(4);
  });
});

describe('Wave 6B 地阁：战败挂起 / 复活与放弃 / 登阶 / 一击必杀', () => {
  it('战败进入挂起并拦截挑战，复活保留进度，放弃清零；登阶累计与一击必杀扣费通关', async () => {
    const g = await createGuest();
    await boostPlayer(g.playerId, { level: 100, heroLevel: 1, gold: 500 });

    const lost = parseJson(
      Wp11ChallengeResponseSchema,
      await app.inject({
        method: 'POST',
        url: '/api/v1/wp11/modes/earthPavilion/challenge',
        headers: g.headers,
        payload: { targetIndex: 1 },
      }),
    );
    expect(lost.won).toBe(false);
    expect(lost.completed).toBe(false);
    expect(lost.modeState.earthPavilion!.isDead).toBe(true);
    expect(lost.modeState.earthPavilion!.pendingStageId).toBe('earth_1');
    expect(lost.modeState.earthPavilion!.step).toBe(0);

    const deadBlocked = await app.inject({
      method: 'POST',
      url: '/api/v1/wp11/modes/earthPavilion/challenge',
      headers: g.headers,
      payload: { targetIndex: 1 },
    });
    expect(deadBlocked.statusCode).toBe(409);
    expect(errorCode(deadBlocked)).toBe('CONFLICT');

    const revive = parseJson(
      Wp11ActionResponseSchema,
      await app.inject({
        method: 'POST',
        url: '/api/v1/wp11/modes/earthPavilion/action',
        headers: g.headers,
        payload: { action: 'revive', doRevive: true },
      }),
    );
    expect(revive.applied).toBe(true);
    expect(revive.costGold).toBe(20);
    expect(revive.modeState.earthPavilion!.isDead).toBe(false);
    expect(revive.modeState.earthPavilion!.pendingStageId).toBeNull();
    expect(revive.playerState.player.gold).toBe(480);

    const notDead = await app.inject({
      method: 'POST',
      url: '/api/v1/wp11/modes/earthPavilion/action',
      headers: g.headers,
      payload: { action: 'revive', doRevive: true },
    });
    expect(notDead.statusCode).toBe(409);
    expect(errorCode(notDead)).toBe('CONFLICT');

    await app.context.db.client.execute({
      sql: 'UPDATE player_heroes SET level = 200 WHERE player_id = ?',
      args: [g.playerId],
    });
    const win1 = parseJson(
      Wp11ChallengeResponseSchema,
      await app.inject({
        method: 'POST',
        url: '/api/v1/wp11/modes/earthPavilion/challenge',
        headers: g.headers,
        payload: { targetIndex: 1 },
      }),
    );
    expect(win1.completed).toBe(true);
    expect(win1.modeState.earthPavilion!.isDead).toBe(false);
    expect(win1.modeState.earthPavilion!.step).toBe(1);

    const win2 = parseJson(
      Wp11ChallengeResponseSchema,
      await app.inject({
        method: 'POST',
        url: '/api/v1/wp11/modes/earthPavilion/challenge',
        headers: g.headers,
        payload: { targetIndex: 2 },
      }),
    );
    expect(win2.completed).toBe(true);
    expect(win2.modeState.maxCleared).toBe(2);
    expect(win2.modeState.earthPavilion!.step).toBe(1);

    const win2Again = parseJson(
      Wp11ChallengeResponseSchema,
      await app.inject({
        method: 'POST',
        url: '/api/v1/wp11/modes/earthPavilion/challenge',
        headers: g.headers,
        payload: { targetIndex: 2 },
      }),
    );
    expect(win2Again.modeState.earthPavilion!.step).toBe(2);

    const kill = parseJson(
      Wp11ActionResponseSchema,
      await app.inject({
        method: 'POST',
        url: '/api/v1/wp11/modes/earthPavilion/action',
        headers: g.headers,
        payload: { action: 'one_kill', stageId: 'earth_3' },
      }),
    );
    expect(kill.applied).toBe(true);
    expect(kill.costGold).toBe(30);
    expect(kill.playerState.player.gold).toBe(450);
    expect(kill.battleReport).toBeDefined();
    expect(kill.stage!.id).toBe('earth_3');
    expect(kill.modeState.maxCleared).toBe(3);
    expect(kill.rewards!.length).toBeGreaterThan(0);

    // 另一名弱号：战败后选择放弃本轮，不扣元宝并清空登阶
    const other = await createGuest();
    await boostPlayer(other.playerId, { level: 100, heroLevel: 1, gold: 500 });
    const otherLost = parseJson(
      Wp11ChallengeResponseSchema,
      await app.inject({
        method: 'POST',
        url: '/api/v1/wp11/modes/earthPavilion/challenge',
        headers: other.headers,
        payload: { targetIndex: 1 },
      }),
    );
    expect(otherLost.modeState.earthPavilion!.isDead).toBe(true);
    const giveup = parseJson(
      Wp11ActionResponseSchema,
      await app.inject({
        method: 'POST',
        url: '/api/v1/wp11/modes/earthPavilion/action',
        headers: other.headers,
        payload: { action: 'revive', doRevive: false },
      }),
    );
    expect(giveup.applied).toBe(true);
    expect(giveup.costGold).toBe(0);
    expect(giveup.playerState.player.gold).toBe(500);
    expect(giveup.modeState.earthPavilion!.isDead).toBe(false);
    expect(giveup.modeState.earthPavilion!.step).toBe(0);
    expect(giveup.modeState.earthPavilion!.pendingStageId).toBeNull();
  });
});

describe('Wave 6B 兑泽寺：奖励加成刷新 / 降阶 / 放弃本轮 / 一击必杀', () => {
  function sameReward(a: { type: string; itemId?: string }, b: { type: string; itemId?: string }): boolean {
    if (a.type !== b.type) return false;
    if (a.type === 'ITEM') return a.itemId === b.itemId;
    return true;
  }

  it('刷新加成递增至上限并放大通关奖励，降阶与放弃重置；一击必杀强制达成条件', async () => {
    const g = await createGuest();
    await boostPlayer(g.playerId, { gold: 1000 });

    let gold = 1000;
    for (let i = 1; i <= 4; i += 1) {
      const refresh = parseJson(
        Wp11ActionResponseSchema,
        await app.inject({
          method: 'POST',
          url: '/api/v1/wp11/modes/lakeTemple/action',
          headers: g.headers,
          payload: { action: 'bonus_refresh' },
        }),
      );
      gold -= 30;
      expect(refresh.applied).toBe(true);
      expect(refresh.costGold).toBe(30);
      expect(refresh.playerState.player.gold).toBe(gold);
      expect(refresh.modeState.lakeTemple!.bonusRank).toBe(1 + i);
      expect(refresh.modeState.lakeTemple!.refreshedCount).toBe(i);
    }
    const atMax = await app.inject({
      method: 'POST',
      url: '/api/v1/wp11/modes/lakeTemple/action',
      headers: g.headers,
      payload: { action: 'bonus_refresh' },
    });
    expect(atMax.statusCode).toBe(409);
    expect(errorCode(atMax)).toBe('CONFLICT');

    const detail = parseJson(
      Wp11ModeDetailResponseSchema,
      await app.inject({ method: 'GET', url: '/api/v1/wp11/modes/lakeTemple', headers: g.headers }),
    );
    const baseStage = detail.stages[0]!;
    const res = parseJson(
      Wp11ChallengeResponseSchema,
      await app.inject({
        method: 'POST',
        url: '/api/v1/wp11/modes/lakeTemple/challenge',
        headers: g.headers,
        payload: { targetIndex: 1 },
      }),
    );
    expect(res.completed).toBe(true);
    expect(res.modeState.lakeTemple!.bonusMult).toBeCloseTo(1.8);
    expect(res.modeState.lakeTemple!.bonusRank).toBe(5);
    for (const base of baseStage.firstClearRewards) {
      const scaled = res.rewards.find((reward) => sameReward(reward, base));
      expect(scaled).toBeDefined();
      expect(scaled!.amount).toBe(Math.max(1, Math.round(base.amount * 1.8)));
    }

    const tierAfterWin = res.modeState.lakeTemple!.tier;
    expect(tierAfterWin).toBeGreaterThanOrEqual(2);
    const degrade = parseJson(
      Wp11ActionResponseSchema,
      await app.inject({
        method: 'POST',
        url: '/api/v1/wp11/modes/lakeTemple/action',
        headers: g.headers,
        payload: { action: 'degrade' },
      }),
    );
    expect(degrade.applied).toBe(true);
    expect(degrade.costGold).toBe(0);
    expect(degrade.modeState.lakeTemple!.tier).toBe(tierAfterWin - 1);
    expect(degrade.modeState.lakeTemple!.isLevelup).toBe(false);

    let tierNow = degrade.modeState.lakeTemple!.tier;
    while (tierNow > 1) {
      const next = parseJson(
        Wp11ActionResponseSchema,
        await app.inject({
          method: 'POST',
          url: '/api/v1/wp11/modes/lakeTemple/action',
          headers: g.headers,
          payload: { action: 'degrade' },
        }),
      );
      tierNow = next.modeState.lakeTemple!.tier;
    }
    const degradeAtFloor = parseJson(
      Wp11ActionResponseSchema,
      await app.inject({
        method: 'POST',
        url: '/api/v1/wp11/modes/lakeTemple/action',
        headers: g.headers,
        payload: { action: 'degrade' },
      }),
    );
    expect(degradeAtFloor.applied).toBe(false);

    const giveup = parseJson(
      Wp11ActionResponseSchema,
      await app.inject({
        method: 'POST',
        url: '/api/v1/wp11/modes/lakeTemple/action',
        headers: g.headers,
        payload: { action: 'giveup' },
      }),
    );
    expect(giveup.applied).toBe(true);
    expect(giveup.costGold).toBe(0);
    expect(giveup.modeState.lakeTemple!.tier).toBe(Math.min(78, giveup.modeState.maxCleared + 1));
    expect(giveup.modeState.lakeTemple!.bonusRank).toBe(1);
    expect(giveup.modeState.lakeTemple!.bonusMult).toBe(1);
    expect(giveup.modeState.lakeTemple!.refreshedCount).toBe(0);
    expect(giveup.modeState.lakeTemple!.isLevelup).toBe(false);

    // 新号一击必杀：强制达成条件、扣 50 元宝、真实战斗
    const k = await createGuest();
    await boostPlayer(k.playerId, { gold: 500 });
    const kill = parseJson(
      Wp11ActionResponseSchema,
      await app.inject({
        method: 'POST',
        url: '/api/v1/wp11/modes/lakeTemple/action',
        headers: k.headers,
        payload: { action: 'one_kill', stageId: 'lakedungeon_1' },
      }),
    );
    expect(kill.applied).toBe(true);
    expect(kill.costGold).toBe(50);
    expect(kill.playerState.player.gold).toBe(450);
    expect(kill.battleReport).toBeDefined();
    expect(kill.stage!.id).toBe('lakedungeon_1');
    expect(kill.rewards!.length).toBeGreaterThan(0);
    expect(kill.modeState.lakeTemple!.tier).toBeGreaterThanOrEqual(2);
    expect(kill.modeState.maxCleared).toBeGreaterThanOrEqual(1);
  });
});
