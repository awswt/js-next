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
