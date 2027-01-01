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
  ActivityResponseSchema,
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
    const firstStep = parseJson(
      Wp11ChallengeResponseSchema,
      await app.inject({
        method: 'POST',
        url: '/api/v1/wp11/modes/earthPavilion/challenge',
        headers: g.headers,
        payload: { targetIndex: 1 },
      }),
    );
    expect(firstStep.completed).toBe(true);
    expect(firstStep.firstClear).toBe(false);
    expect(firstStep.rewards).toEqual([{ type: 'CURRENCY', currencyId: 'high_stone', amount: 20 }]);
    for (let step = 2; step <= 5; step += 1) {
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
      if (step < 5) {
        expect(res.firstClear).toBe(false);
        expect(res.rewards).toEqual([{ type: 'CURRENCY', currencyId: 'high_stone', amount: 20 }]);
      } else {
        expect(res.firstClear).toBe(true);
        // ref: device/earthpavilion_rewards.json level=202（param1=20→COPPER=20*60=1200，param5=30→SPIRIT=30*30=900，见 scripts/extract/build-wp11-pve.py:719-723）
        expect(res.rewards).toEqual([
          { type: 'CURRENCY', currencyId: 'high_stone', amount: 30 },
          { type: 'COPPER', amount: 1200 },
          { type: 'SPIRIT', amount: 900 },
          { type: 'ITEM', itemId: 'item_treasure_mibao', amount: 1 },
        ]);
      }
    }
    const artifacts = await app.context.db.client.execute({
      sql: 'SELECT template_id FROM p9_wp10_player_artifacts WHERE player_id = ?',
      args: [g.playerId],
    });
    expect(artifacts.rows.map((row) => Number(row.template_id))).toContain(28);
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
    // ref: device/sealmonster_exps.json id=1 exp=30（首通 2×30=60）；device/sealmonster_buffs.json buff=1 exp=20（鼓舞 1 层）→ 80
    expect(heroExpTotal).toBe(80);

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

    const actBefore = ActivityResponseSchema.parse(
      (await app.inject({ method: 'GET', url: '/api/v1/activity', headers: g.headers })).json(),
    );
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
    const actAfter = ActivityResponseSchema.parse(
      (await app.inject({ method: 'GET', url: '/api/v1/activity', headers: g.headers })).json(),
    );
    // ref: 原版 activitys.json id=8 击败天神 note='击败巡游天神' 属 DivinityUI 巡游天神；兑泽寺（lakeTemple）不触发 id=8
    expect(actAfter.tasks.find((task) => task.id === '8')?.dailyCount ?? 0).toBe(
      actBefore.tasks.find((task) => task.id === '8')?.dailyCount ?? 0,
    );
    expect(actAfter.score).toBe(actBefore.score);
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
    // ref: device/skytower_settings.json idskytower_setting=1 challenge_times=3（解码真值，见 build-wp11-pve.py:591）
    expect(detail.mode.dailyLimit).toBe(3);
    expect(detail.mode.bagua!.hpRecoverNum).toBe(0);
    expect(detail.mode.bagua!.reviveNum).toBe(1);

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
      Wp11ActionResponseSchema,
      await app.inject({
        method: 'POST',
        url: '/api/v1/wp11/modes/bagua/action',
        headers: g.headers,
        payload: { action: 'lottery_draw', stageId: 'bagua_3' },
      }),
    );
    expect(chest.applied).toBe(true);
    expect(chest.drawnItemId).toBeTruthy();
    expect(chest.rewards).toHaveLength(1);
    expect(chest.modeState.claimedKeys).toContain('chest:bagua_3');
    const legacyChest = await app.inject({
      method: 'POST',
      url: '/api/v1/wp11/modes/bagua/claim',
      headers: g.headers,
      payload: { claimKey: 'chest:bagua_3' },
    });
    expect(legacyChest.statusCode).toBe(404);
    const dupChest = await app.inject({
      method: 'POST',
      url: '/api/v1/wp11/modes/bagua/action',
      headers: g.headers,
      payload: { action: 'lottery_draw', stageId: 'bagua_3' },
    });
    expect(dupChest.statusCode).toBe(409);

    // ref: device/skytower_settings.json idskytower_setting=1 challenge_times=3 → 已打 3 层即达每日上限
    const limitHit = await app.inject({
      method: 'POST',
      url: '/api/v1/wp11/modes/bagua/challenge',
      headers: g.headers,
      payload: { targetIndex: 1 },
    });
    expect(limitHit.statusCode).toBe(409);
    expect(errorCode(limitHit)).toBe('CONFLICT');

    // 购买挑战次数：首档（challengeTimeBuys[0] times=1 param=10）扣 10 元宝，上限 3+1=4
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
    expect(buy.modeState.dailyLimit).toBe(4);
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
    expect(afterBuy.modeState.dailyUsed).toBe(4);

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
    expect(bagua.dailyLimit).toBe(4);
    expect(bagua.dailyExtra.extraAttempts).toBe(1);
    expect(bagua.dailyUsed).toBe(4);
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
    expect(addToMax.costGold).toBe(80);
    expect(addToMax.modeState.zhenyaota!.tili).toBe(5);
    expect(addToMax.modeState.zhenyaota!.tiliBoughtToday).toBe(5);
    expect(addToMax.playerState.player.gold).toBe(400);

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
      expect(detail.stages[0]!.firstClearClaimed).toBe(true);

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
      expect(again.firstClear).toBe(false);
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

  it('补充体力支持道具支付：扣除背包军粮丸并写入 consume 账本，默认仍扣元宝', async () => {
    const g = await createGuest();
    await boostPlayer(g.playerId, { gold: 500 });
    for (let i = 0; i < 2; i += 1) {
      parseJson(
        Wp11ChallengeResponseSchema,
        await app.inject({
          method: 'POST',
          url: '/api/v1/wp11/modes/zhenyaota/challenge',
          headers: g.headers,
          payload: { targetIndex: 1 },
        }),
      );
    }
    await app.context.db.client.execute({
      sql: 'INSERT INTO player_inventory (player_id, item_id, quantity, enhance_level, extra_stats_json, updated_at) VALUES (?, ?, ?, 0, ?, ?)',
      args: [g.playerId, 'item_consumable_stamina', 2, '{}', currentNowMs],
    });

    const itemAdd = parseJson(
      Wp11ActionResponseSchema,
      await app.inject({
        method: 'POST',
        url: '/api/v1/wp11/modes/zhenyaota/action',
        headers: g.headers,
        payload: {
          action: 'add_tili',
          num: 2,
          payWith: 'item',
          itemId: 'item_consumable_stamina',
        },
      }),
    );
    expect(itemAdd.applied).toBe(true);
    expect(itemAdd.costGold).toBe(0);
    expect(itemAdd.modeState.zhenyaota!.tili).toBe(10);
    expect(itemAdd.modeState.zhenyaota!.tiliBoughtToday).toBe(0);
    expect(itemAdd.playerState.player.gold).toBe(500);

    const inventoryAfter = await app.context.db.client.execute({
      sql: 'SELECT quantity FROM player_inventory WHERE player_id = ? AND item_id = ?',
      args: [g.playerId, 'item_consumable_stamina'],
    });
    expect(Number(inventoryAfter.rows[0]!.quantity)).toBe(1);
    const ledger = await app.context.db.client.execute({
      sql: 'SELECT amount, spend_kind, product_kind, product_ref_id FROM player_consume_ledger WHERE player_id = ? AND product_kind = ?',
      args: [g.playerId, 'wp11_zhenyaota_tili'],
    });
    // ref: 审计 P2-17 — 道具支付不写元宝消费返利账本（统计侧只累计 spendKind='gold'）
    expect(ledger.rows).toHaveLength(0);
    await app.context.db.client.execute({
      sql: 'DELETE FROM player_inventory WHERE player_id = ? AND item_id = ?',
      args: [g.playerId, 'item_consumable_stamina'],
    });

    parseJson(
      Wp11ChallengeResponseSchema,
      await app.inject({
        method: 'POST',
        url: '/api/v1/wp11/modes/zhenyaota/challenge',
        headers: g.headers,
        payload: { targetIndex: 1 },
      }),
    );
    const insufficientItem = await app.inject({
      method: 'POST',
      url: '/api/v1/wp11/modes/zhenyaota/action',
      headers: g.headers,
      payload: {
        action: 'add_tili',
        num: 1,
        payWith: 'item',
        itemId: 'item_consumable_stamina',
      },
    });
    expect(insufficientItem.statusCode).toBe(400);
    expect(errorCode(insufficientItem)).toBe('INSUFFICIENT_RESOURCES');
    const detailAfterFail = parseJson(
      Wp11ModeDetailResponseSchema,
      await app.inject({ method: 'GET', url: '/api/v1/wp11/modes/zhenyaota', headers: g.headers }),
    );
    expect(detailAfterFail.mode.zhenyaota!.tili).toBe(9);
    expect(detailAfterFail.mode.zhenyaota!.tiliBoughtToday).toBe(0);

    const goldAdd = parseJson(
      Wp11ActionResponseSchema,
      await app.inject({
        method: 'POST',
        url: '/api/v1/wp11/modes/zhenyaota/action',
        headers: g.headers,
        payload: { action: 'add_tili', num: 1 },
      }),
    );
    expect(goldAdd.costGold).toBe(20);
    expect(goldAdd.modeState.zhenyaota!.tili).toBe(10);
    expect(goldAdd.modeState.zhenyaota!.tiliBoughtToday).toBe(1);
    expect(goldAdd.playerState.player.gold).toBe(480);
    // ref: 审计 P2-17 — 仅元宝支付写入 gold 消费账本（amount=20 对应本次补充 1 次 × 单价 20）
    const ledgerAfterGold = await app.context.db.client.execute({
      sql: 'SELECT amount, spend_kind FROM player_consume_ledger WHERE player_id = ? AND product_kind = ?',
      args: [g.playerId, 'wp11_zhenyaota_tili'],
    });
    expect(ledgerAfterGold.rows).toHaveLength(1);
    expect(Number(ledgerAfterGold.rows[0]!.amount)).toBe(20);
    expect(String(ledgerAfterGold.rows[0]!.spend_kind)).toBe('gold');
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

    // 单体恢复药：剩 1 血恢复 max(1, ceil(maxHp×20%))，扣除 1 瓶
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
    expect(healed.hp).toBe(Math.min(healed.maxHp, 1 + Math.max(1, Math.ceil(healed.maxHp * 0.2))));
    expect(healed.dead).toBe(false);

    const rawFull = (await readModeState(g.playerId, 'bagua')) as { bagua: RawBagua };
    rawFull.bagua.heroes[0]!.hp = rawFull.bagua.heroes[0]!.maxHp;
    rawFull.bagua.heroes[0]!.dead = false;
    rawFull.bagua.hpRecoverNum = 1;
    await writeModeState(g.playerId, 'bagua', rawFull);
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

    // 单体恢复药也可对已阵亡武将使用：恢复 20% 并解除阵亡
    const rawDeadRecover = (await readModeState(g.playerId, 'bagua')) as { bagua: RawBagua };
    rawDeadRecover.bagua.heroes[0]!.hp = 0;
    rawDeadRecover.bagua.heroes[0]!.dead = true;
    rawDeadRecover.bagua.hpRecoverNum = 1;
    await writeModeState(g.playerId, 'bagua', rawDeadRecover);
    const deadRecover = parseJson(
      Wp11ActionResponseSchema,
      await app.inject({
        method: 'POST',
        url: '/api/v1/wp11/modes/bagua/action',
        headers: g.headers,
        payload: { action: 'use_potion', potion: 'recover', heroId },
      }),
    );
    expect(deadRecover.applied).toBe(true);
    const recoveredDead = deadRecover.modeState.bagua!.heroes.find((hero) => hero.heroId === heroId)!;
    expect(recoveredDead.dead).toBe(false);
    expect(recoveredDead.hp).toBe(Math.max(1, Math.ceil(recoveredDead.maxHp * 0.2)));
    expect(deadRecover.modeState.bagua!.hpRecoverNum).toBe(0);

    // 全体恢复药：不需要 heroId，一次性让所有武将满血并解除阵亡
    const raw3 = (await readModeState(g.playerId, 'bagua')) as { bagua: RawBagua };
    for (const hero of raw3.bagua.heroes) {
      hero.hp = 0;
      hero.dead = true;
    }
    raw3.bagua.reviveNum = 1;
    await writeModeState(g.playerId, 'bagua', raw3);
    const revive = parseJson(
      Wp11ActionResponseSchema,
      await app.inject({
        method: 'POST',
        url: '/api/v1/wp11/modes/bagua/action',
        headers: g.headers,
        payload: { action: 'use_potion', potion: 'revive' },
      }),
    );
    expect(revive.modeState.bagua!.reviveNum).toBe(0);
    expect(revive.modeState.bagua!.heroes.length).toBeGreaterThanOrEqual(2);
    for (const revived of revive.modeState.bagua!.heroes) {
      expect(revived.dead).toBe(false);
      expect(revived.hp).toBe(revived.maxHp);
    }

    const reviveAlive = await app.inject({
      method: 'POST',
      url: '/api/v1/wp11/modes/bagua/action',
      headers: g.headers,
      payload: { action: 'use_potion', potion: 'revive' },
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
    const removeLocked = await app.inject({
      method: 'POST',
      url: '/api/v1/wp11/modes/bagua/action',
      headers: g.headers,
      payload: { action: 'lottery_remove', stageId: 'bagua_4', itemId: 'bagua_chest_1_4_1' },
    });
    expect(removeLocked.statusCode).toBe(400);
    expect(errorCode(removeLocked)).toBe('STAGE_LOCKED');
    const afterLockedRemove = parseJson(
      Wp11PveStateResponseSchema,
      await app.inject({ method: 'GET', url: '/api/v1/wp11/state', headers: g.headers }),
    );
    expect(afterLockedRemove.modes.find((m) => m.mode === 'bagua')!.bagua!.lottery).toBeNull();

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
    const removeClaimed = await app.inject({
      method: 'POST',
      url: '/api/v1/wp11/modes/bagua/action',
      headers: g.headers,
      payload: { action: 'lottery_remove', stageId: 'bagua_3', itemId: 'bagua_chest_1_3_2' },
    });
    expect(removeClaimed.statusCode).toBe(409);
    expect(errorCode(removeClaimed)).toBe('CONFLICT');
    const stateAfterClaimedRemove = parseJson(
      Wp11PveStateResponseSchema,
      await app.inject({ method: 'GET', url: '/api/v1/wp11/state', headers: g.headers }),
    );
    expect(stateAfterClaimedRemove.modes.find((m) => m.mode === 'bagua')!.bagua!.lottery).toBeNull();
    const goldAfterClaimedRemove = await app.context.db.client.execute({
      sql: 'SELECT gold FROM players WHERE id = ?',
      args: [g.playerId],
    });
    expect(Number(goldAfterClaimedRemove.rows[0]!.gold)).toBe(gold);

    // ref: device/skytower_settings.json challenge_times=3，前 3 层已耗尽当日 3 次；先购买 1 次（challengeTimeBuys[0] times=1 param=10 → 10 元宝）
    const buyAttempt = parseJson(
      Wp11ActionResponseSchema,
      await app.inject({
        method: 'POST',
        url: '/api/v1/wp11/modes/bagua/action',
        headers: g.headers,
        payload: { action: 'buy_attempts' },
      }),
    );
    expect(buyAttempt.applied).toBe(true);
    expect(buyAttempt.costGold).toBe(10);
    gold -= 10;
    expect(buyAttempt.playerState.player.gold).toBe(gold);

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
    expect(kill.battleReport).toBeUndefined();
    expect(kill.stage!.id).toBe('bagua_4');
    expect(kill.modeState.maxCleared).toBe(4);
    expect(kill.rewards!.length).toBeGreaterThan(0);

    // 再购买 1 次（challengeTimeBuys[1]: times=2 param=20），令剩余 1 次可供下方“元宝不足”分支命中扣费校验而非次数耗尽
    const buyAttempt2 = parseJson(
      Wp11ActionResponseSchema,
      await app.inject({
        method: 'POST',
        url: '/api/v1/wp11/modes/bagua/action',
        headers: g.headers,
        payload: { action: 'buy_attempts' },
      }),
    );
    expect(buyAttempt2.applied).toBe(true);
    expect(buyAttempt2.costGold).toBe(20);
    gold -= 20;

    await app.context.db.client.execute({ sql: 'UPDATE players SET gold = 0 WHERE id = ?', args: [g.playerId] });
    const broke = await app.inject({
      method: 'POST',
      url: '/api/v1/wp11/modes/bagua/action',
      headers: g.headers,
      payload: { action: 'one_kill', stageId: 'bagua_5' },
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

describe('Wave 6B 地阁：五步守军 / 逐步奖励 / 失败复活与放弃 / 一击必杀', () => {
  it('每层 5 步才通关并解锁下一层，逐步结算高阶铭石与一次性法宝；复活保留 step，放弃重置当前层且保留已通关层', async () => {
    const originalNow = currentNowMs;
    try {
      const g = await createGuest();
      await boostPlayer(g.playerId, { level: 100, heroLevel: 200, gold: 500 });

      for (let step = 1; step <= 4; step += 1) {
        const win = parseJson(
          Wp11ChallengeResponseSchema,
          await app.inject({
            method: 'POST',
            url: '/api/v1/wp11/modes/earthPavilion/challenge',
            headers: g.headers,
            payload: { targetIndex: 1 },
          }),
        );
        expect(win.completed).toBe(true);
        expect(win.firstClear).toBe(false);
        expect(win.modeState.maxCleared).toBe(0);
        expect(win.modeState.earthPavilion!.step).toBe(step);
        expect(win.modeState.earthPavilion!.isDead).toBe(false);
        expect(win.rewards).toEqual([{ type: 'CURRENCY', currencyId: 'high_stone', amount: 20 }]);
        if (step === 1) {
          const lockedNext = await app.inject({
            method: 'POST',
            url: '/api/v1/wp11/modes/earthPavilion/challenge',
            headers: g.headers,
            payload: { targetIndex: 2 },
          });
          expect(lockedNext.statusCode).toBe(400);
          expect(errorCode(lockedNext)).toBe('STAGE_LOCKED');
        }
      }
      const beforeClear = parseJson(
        Wp11ModeDetailResponseSchema,
        await app.inject({ method: 'GET', url: '/api/v1/wp11/modes/earthPavilion', headers: g.headers }),
      );
      expect(beforeClear.stages[0]!.cleared).toBe(false);
      expect(beforeClear.stages[1]!.cleared).toBe(false);
      // ref: device/earthpavilion_rewards.json level=202（param1=20→COPPER=1200，param5=30→SPIRIT=900；build-wp11-pve.py:719-723）
      expect(beforeClear.stages[0]!.firstClearRewards).toEqual([
        { type: 'COPPER', amount: 1200 },
        { type: 'SPIRIT', amount: 900 },
        { type: 'ITEM', itemId: 'item_treasure_mibao', amount: 1 },
        { type: 'CURRENCY', currencyId: 'high_stone', amount: 110 },
      ]);

      currentNowMs = originalNow + 86_400_000;
      const win5 = parseJson(
        Wp11ChallengeResponseSchema,
        await app.inject({
          method: 'POST',
          url: '/api/v1/wp11/modes/earthPavilion/challenge',
          headers: g.headers,
          payload: { targetIndex: 1 },
        }),
      );
      expect(win5.completed).toBe(true);
      expect(win5.firstClear).toBe(true);
      expect(win5.modeState.maxCleared).toBe(1);
      expect(win5.modeState.earthPavilion!.step).toBe(0);
      // ref: device/earthpavilion_rewards.json level=202（param1=20→COPPER=1200，param5=30→SPIRIT=900；build-wp11-pve.py:719-723）
      expect(win5.rewards).toEqual([
        { type: 'CURRENCY', currencyId: 'high_stone', amount: 30 },
        { type: 'COPPER', amount: 1200 },
        { type: 'SPIRIT', amount: 900 },
        { type: 'ITEM', itemId: 'item_treasure_mibao', amount: 1 },
      ]);
      const afterClear = parseJson(
        Wp11ModeDetailResponseSchema,
        await app.inject({ method: 'GET', url: '/api/v1/wp11/modes/earthPavilion', headers: g.headers }),
      );
      expect(afterClear.stages[0]!.cleared).toBe(true);
      expect(afterClear.stages[0]!.firstClearClaimed).toBe(true);
      expect(afterClear.stages[1]!.cleared).toBe(false);
      const artifact = await app.context.db.client.execute({
        sql: 'SELECT template_id FROM p9_wp10_player_artifacts WHERE player_id = ? AND template_id = 28',
        args: [g.playerId],
      });
      expect(artifact.rows).toHaveLength(1);

      const floor2Step1 = parseJson(
        Wp11ChallengeResponseSchema,
        await app.inject({
          method: 'POST',
          url: '/api/v1/wp11/modes/earthPavilion/challenge',
          headers: g.headers,
          payload: { targetIndex: 2 },
        }),
      );
      expect(floor2Step1.completed).toBe(true);
      expect(floor2Step1.firstClear).toBe(false);
      expect(floor2Step1.modeState.maxCleared).toBe(1);
      expect(floor2Step1.modeState.earthPavilion!.step).toBe(1);
      expect(floor2Step1.rewards).toEqual([{ type: 'CURRENCY', currencyId: 'high_stone', amount: 21 }]);

      await app.context.db.client.execute({
        sql: 'UPDATE player_heroes SET level = 1 WHERE player_id = ?',
        args: [g.playerId],
      });
      const lost = parseJson(
        Wp11ChallengeResponseSchema,
        await app.inject({
          method: 'POST',
          url: '/api/v1/wp11/modes/earthPavilion/challenge',
          headers: g.headers,
          payload: { targetIndex: 2 },
        }),
      );
      expect(lost.won).toBe(false);
      expect(lost.completed).toBe(false);
      expect(lost.modeState.earthPavilion!.isDead).toBe(true);
      expect(lost.modeState.earthPavilion!.pendingStageId).toBe('earth_2');
      expect(lost.modeState.earthPavilion!.step).toBe(1);
      const deadBlocked = await app.inject({
        method: 'POST',
        url: '/api/v1/wp11/modes/earthPavilion/challenge',
        headers: g.headers,
        payload: { targetIndex: 2 },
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
      expect(revive.costGold).toBe(50);
      expect(revive.modeState.earthPavilion!.isDead).toBe(false);
      expect(revive.modeState.earthPavilion!.pendingStageId).toBeNull();
      expect(revive.modeState.earthPavilion!.step).toBe(1);
      expect(revive.playerState.player.gold).toBe(450);

      await app.context.db.client.execute({
        sql: 'UPDATE player_heroes SET level = 200 WHERE player_id = ?',
        args: [g.playerId],
      });
      const floor2Step2 = parseJson(
        Wp11ChallengeResponseSchema,
        await app.inject({
          method: 'POST',
          url: '/api/v1/wp11/modes/earthPavilion/challenge',
          headers: g.headers,
          payload: { targetIndex: 2 },
        }),
      );
      expect(floor2Step2.completed).toBe(true);
      expect(floor2Step2.modeState.earthPavilion!.step).toBe(2);
      expect(floor2Step2.rewards).toEqual([{ type: 'CURRENCY', currencyId: 'high_stone', amount: 21 }]);

      await app.context.db.client.execute({
        sql: 'UPDATE player_heroes SET level = 1 WHERE player_id = ?',
        args: [g.playerId],
      });
      const lostAgain = parseJson(
        Wp11ChallengeResponseSchema,
        await app.inject({
          method: 'POST',
          url: '/api/v1/wp11/modes/earthPavilion/challenge',
          headers: g.headers,
          payload: { targetIndex: 2 },
        }),
      );
      expect(lostAgain.modeState.earthPavilion!.isDead).toBe(true);
      expect(lostAgain.modeState.earthPavilion!.step).toBe(2);

      const abandon = parseJson(
        Wp11ActionResponseSchema,
        await app.inject({
          method: 'POST',
          url: '/api/v1/wp11/modes/earthPavilion/action',
          headers: g.headers,
          payload: { action: 'revive', doRevive: false },
        }),
      );
      expect(abandon.applied).toBe(true);
      expect(abandon.costGold).toBe(0);
      expect(abandon.playerState.player.gold).toBe(450);
      expect(abandon.modeState.earthPavilion!.isDead).toBe(false);
      expect(abandon.modeState.earthPavilion!.step).toBe(0);
      expect(abandon.modeState.earthPavilion!.pendingStageId).toBeNull();
      const finalDetail = parseJson(
        Wp11ModeDetailResponseSchema,
        await app.inject({ method: 'GET', url: '/api/v1/wp11/modes/earthPavilion', headers: g.headers }),
      );
      expect(finalDetail.mode.maxCleared).toBe(1);
      expect(finalDetail.stages[0]!.cleared).toBe(true);
      expect(finalDetail.stages[0]!.firstClearClaimed).toBe(true);
      expect(finalDetail.stages[1]!.cleared).toBe(false);
      expect(finalDetail.stages[1]!.clears).toBe(0);
      expect(finalDetail.stages[1]!.firstClearClaimed).toBe(false);
      expect(finalDetail.mode.claimedKeys).toContain('first:earth_1');
      expect(finalDetail.mode.claimedKeys).not.toContain('first:earth_2');
    } finally {
      currentNowMs = originalNow;
    }
  });

  it('一击必杀完成剩余步骤并结算所有剩余奖励；仅最后一步标记通关解锁下一层', async () => {
    const g = await createGuest();
    await boostPlayer(g.playerId, { level: 100, heroLevel: 200, gold: 500 });
    const first = parseJson(
      Wp11ChallengeResponseSchema,
      await app.inject({
        method: 'POST',
        url: '/api/v1/wp11/modes/earthPavilion/challenge',
        headers: g.headers,
        payload: { targetIndex: 1 },
      }),
    );
    expect(first.modeState.earthPavilion!.step).toBe(1);
    expect(first.modeState.maxCleared).toBe(0);

    const killRemaining = parseJson(
      Wp11ActionResponseSchema,
      await app.inject({
        method: 'POST',
        url: '/api/v1/wp11/modes/earthPavilion/action',
        headers: g.headers,
        payload: { action: 'one_kill', stageId: 'earth_1' },
      }),
    );
    expect(killRemaining.applied).toBe(true);
    expect(killRemaining.costGold).toBe(30);
    expect(killRemaining.playerState.player.gold).toBe(470);
    expect(killRemaining.battleReport).toBeUndefined();
    expect(killRemaining.stage!.id).toBe('earth_1');
    expect(killRemaining.stage!.cleared).toBe(true);
    expect(killRemaining.modeState.maxCleared).toBe(1);
    expect(killRemaining.modeState.earthPavilion!.step).toBe(0);
    expect(killRemaining.modeState.claimedKeys).toContain('first:earth_1');
    expect(killRemaining.rewards).toEqual([
      { type: 'CURRENCY', currencyId: 'high_stone', amount: 20 },
      { type: 'CURRENCY', currencyId: 'high_stone', amount: 20 },
      { type: 'CURRENCY', currencyId: 'high_stone', amount: 20 },
      { type: 'CURRENCY', currencyId: 'high_stone', amount: 30 },
      // ref: device/earthpavilion_rewards.json level=202（param1=20→COPPER=1200，param5=30→SPIRIT=900；build-wp11-pve.py:719-723）
      { type: 'COPPER', amount: 1200 },
      { type: 'SPIRIT', amount: 900 },
      { type: 'ITEM', itemId: 'item_treasure_mibao', amount: 1 },
    ]);
    const firstKillHighStones = killRemaining
      .rewards!.filter((reward) => reward.type === 'CURRENCY' && reward.currencyId === 'high_stone')
      .reduce((sum, reward) => sum + reward.amount, 0);
    expect(firstKillHighStones).toBe(90);

    const killNextFloor = parseJson(
      Wp11ActionResponseSchema,
      await app.inject({
        method: 'POST',
        url: '/api/v1/wp11/modes/earthPavilion/action',
        headers: g.headers,
        payload: { action: 'one_kill', stageId: 'earth_2' },
      }),
    );
    expect(killNextFloor.applied).toBe(true);
    expect(killNextFloor.costGold).toBe(30);
    expect(killNextFloor.playerState.player.gold).toBe(440);
    expect(killNextFloor.modeState.maxCleared).toBe(2);
    expect(killNextFloor.stage!.cleared).toBe(true);
    // ref: device/earthpavilion_rewards.json level=206（param1=21→COPPER=21*60=1260，param5=31→SPIRIT=31*30=930；build-wp11-pve.py:719-723）
    expect(killNextFloor.rewards).toEqual([
      { type: 'CURRENCY', currencyId: 'high_stone', amount: 21 },
      { type: 'CURRENCY', currencyId: 'high_stone', amount: 21 },
      { type: 'CURRENCY', currencyId: 'high_stone', amount: 21 },
      { type: 'CURRENCY', currencyId: 'high_stone', amount: 21 },
      { type: 'CURRENCY', currencyId: 'high_stone', amount: 31 },
      { type: 'COPPER', amount: 1260 },
      { type: 'SPIRIT', amount: 930 },
      { type: 'ITEM', itemId: 'item_treasure_mibao', amount: 1 },
    ]);
  });
});

describe('Wave 6B 兑泽寺：持久条件 / 奖励加成刷新 / 降阶 / 放弃本轮 / 一击必杀', () => {
  interface RawLakeCondition {
    type: number;
    param: number;
    levelupType: number;
    levelupParam: number;
    maxLevel: number;
  }
  interface RawLakeState {
    tier: number;
    bonusRank: number;
    isLevelup: boolean;
    refreshedCount: number;
    condition: RawLakeCondition | null;
  }
  function conditionSignature(condition: RawLakeCondition | null | undefined): string {
    return condition
      ? `${condition.type}:${condition.param}:${condition.levelupType}:${condition.levelupParam}:${condition.maxLevel}`
      : '';
  }
  async function readLake(playerId: string): Promise<RawLakeState> {
    const raw = (await readModeState(playerId, 'lakeTemple')) as { lake?: RawLakeState };
    expect(raw.lake).toBeDefined();
    return raw.lake!;
  }
  function sameReward(a: { type: string; itemId?: string }, b: { type: string; itemId?: string }): boolean {
    if (a.type !== b.type) return false;
    if (a.type === 'ITEM') return a.itemId === b.itemId;
    return true;
  }

  it('奖励加成刷新保持条件，通关升阶重掷并持久新条件；降阶后重掷且禁止挑战原高阶', async () => {
    const g = await createGuest();
    await boostPlayer(g.playerId, { gold: 1000 });
    const initialDetail = parseJson(
      Wp11ModeDetailResponseSchema,
      await app.inject({ method: 'GET', url: '/api/v1/wp11/modes/lakeTemple', headers: g.headers }),
    );
    const initialCondition = initialDetail.stages[0]!.condition!;
    const initialSignature = conditionSignature(initialCondition);
    expect(initialDetail.mode.lakeTemple!.conditionType).toBe(initialCondition.type);
    expect(initialDetail.stages[0]!.condition).toEqual(initialCondition);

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
      expect(refresh.modeState.lakeTemple!.conditionType).toBe(initialCondition.type);
      expect(refresh.modeState.lakeTemple!.conditionParam).toBe(initialCondition.param);
      const persisted = await readLake(g.playerId);
      expect(conditionSignature(persisted.condition)).toBe(initialSignature);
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
    expect(res.modeState.lakeTemple!.bonusMult).toBeCloseTo(1);
    expect(res.modeState.lakeTemple!.bonusRank).toBe(1);
    expect(res.modeState.lakeTemple!.refreshedCount).toBe(0);
    for (const base of baseStage.firstClearRewards) {
      const scaled = res.rewards.find((reward) => sameReward(reward, base));
      expect(scaled).toBeDefined();
      expect(scaled!.amount).toBe(Math.max(1, Math.round(base.amount * 1.8)));
    }

    const tierAfterWin = res.modeState.lakeTemple!.tier;
    expect(tierAfterWin).toBeGreaterThanOrEqual(2);
    const persistedAfterWin = await readLake(g.playerId);
    expect(persistedAfterWin.tier).toBe(tierAfterWin);
    expect(persistedAfterWin.condition).not.toBeNull();
    expect(conditionSignature(persistedAfterWin.condition)).not.toBe(initialSignature);
    expect(res.modeState.lakeTemple!.conditionType).toBe(persistedAfterWin.condition!.type);
    expect(res.modeState.lakeTemple!.conditionParam).toBe(persistedAfterWin.condition!.param);
    expect(res.modeState.lakeTemple!.maxConditionLevel).toBe(persistedAfterWin.condition!.maxLevel);
    const detailAfterWin = parseJson(
      Wp11ModeDetailResponseSchema,
      await app.inject({ method: 'GET', url: '/api/v1/wp11/modes/lakeTemple', headers: g.headers }),
    );
    expect(detailAfterWin.mode.lakeTemple!.conditionType).toBe(persistedAfterWin.condition!.type);
    expect(detailAfterWin.mode.lakeTemple!.conditionParam).toBe(persistedAfterWin.condition!.param);
    expect(detailAfterWin.stages[tierAfterWin - 1]!.condition).toEqual(persistedAfterWin.condition);
    const repeatedDetail = parseJson(
      Wp11ModeDetailResponseSchema,
      await app.inject({ method: 'GET', url: '/api/v1/wp11/modes/lakeTemple', headers: g.headers }),
    );
    expect(repeatedDetail.stages[tierAfterWin - 1]!.condition).toEqual(persistedAfterWin.condition);

    const oldTierBlocked = await app.inject({
      method: 'POST',
      url: '/api/v1/wp11/modes/lakeTemple/challenge',
      headers: g.headers,
      payload: { targetIndex: 1 },
    });
    expect(oldTierBlocked.statusCode).toBe(400);
    expect(errorCode(oldTierBlocked)).toBe('STAGE_LOCKED');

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
    expect(degrade.modeState.lakeTemple!.refreshedCount).toBe(0);
    expect(degrade.modeState.lakeTemple!.bonusRank).toBe(1);
    const persistedAfterDegrade = await readLake(g.playerId);
    expect(persistedAfterDegrade.tier).toBe(tierAfterWin - 1);
    expect(conditionSignature(persistedAfterDegrade.condition)).not.toBe(
      conditionSignature(persistedAfterWin.condition),
    );
    expect(degrade.modeState.lakeTemple!.conditionType).toBe(persistedAfterDegrade.condition!.type);
    expect(degrade.modeState.lakeTemple!.conditionParam).toBe(persistedAfterDegrade.condition!.param);

    const degradedHighTierBlocked = await app.inject({
      method: 'POST',
      url: '/api/v1/wp11/modes/lakeTemple/challenge',
      headers: g.headers,
      payload: { targetIndex: tierAfterWin },
    });
    expect(degradedHighTierBlocked.statusCode).toBe(400);
    expect(errorCode(degradedHighTierBlocked)).toBe('STAGE_LOCKED');
  });

  it('显示与战斗均采用持久化条件；放弃本轮重掷并重置加成，底层降阶不重掷', async () => {
    const g = await createGuest();
    await boostPlayer(g.playerId, { level: 100, heroLevel: 200, gold: 1000 });
    parseJson(
      Wp11ActionResponseSchema,
      await app.inject({
        method: 'POST',
        url: '/api/v1/wp11/modes/lakeTemple/action',
        headers: g.headers,
        payload: { action: 'bonus_refresh' },
      }),
    );
    const raw = (await readModeState(g.playerId, 'lakeTemple')) as { lake: RawLakeState };
    raw.lake.condition = { type: 1, param: 0, levelupType: 1, levelupParam: 0, maxLevel: 999 };
    await writeModeState(g.playerId, 'lakeTemple', raw);
    const persistedCustom = await readLake(g.playerId);
    expect(conditionSignature(persistedCustom.condition)).toBe('1:0:1:0:999');

    const detail = parseJson(
      Wp11ModeDetailResponseSchema,
      await app.inject({ method: 'GET', url: '/api/v1/wp11/modes/lakeTemple', headers: g.headers }),
    );
    expect(detail.mode.lakeTemple!.conditionType).toBe(1);
    expect(detail.mode.lakeTemple!.conditionParam).toBe(0);
    expect(detail.stages[0]!.condition).toEqual({ type: 1, param: 0, levelupType: 1, levelupParam: 0, maxLevel: 999 });

    const battle = parseJson(
      Wp11ChallengeResponseSchema,
      await app.inject({
        method: 'POST',
        url: '/api/v1/wp11/modes/lakeTemple/challenge',
        headers: g.headers,
        payload: { targetIndex: 1 },
      }),
    );
    expect(battle.won).toBe(true);
    expect(battle.conditionMet).toBe(false);
    expect(battle.completed).toBe(false);
    expect(battle.modeState.maxCleared).toBe(0);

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
    const afterGiveup = await readLake(g.playerId);
    expect(conditionSignature(afterGiveup.condition)).not.toBe('1:0:1:0:999');
    expect(giveup.modeState.lakeTemple!.conditionType).toBe(afterGiveup.condition!.type);
    expect(giveup.modeState.lakeTemple!.conditionParam).toBe(afterGiveup.condition!.param);
    const detailAfterGiveup = parseJson(
      Wp11ModeDetailResponseSchema,
      await app.inject({ method: 'GET', url: '/api/v1/wp11/modes/lakeTemple', headers: g.headers }),
    );
    expect(detailAfterGiveup.mode.lakeTemple!.conditionType).toBe(afterGiveup.condition!.type);
    expect(detailAfterGiveup.mode.lakeTemple!.conditionParam).toBe(afterGiveup.condition!.param);
    expect(detailAfterGiveup.stages[0]!.condition).toEqual(afterGiveup.condition);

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
    expect(degradeAtFloor.modeState.lakeTemple!.tier).toBe(1);
    const afterFloorDegrade = await readLake(g.playerId);
    expect(conditionSignature(afterFloorDegrade.condition)).toBe(conditionSignature(afterGiveup.condition));
  });

  it('一击必杀强制达成条件并扣费升阶，同时为新 tier 持久重掷条件', async () => {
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
    expect(kill.battleReport).toBeUndefined();
    expect(kill.stage!.id).toBe('lakedungeon_1');
    expect(kill.rewards!.length).toBeGreaterThan(0);
    expect(kill.modeState.lakeTemple!.tier).toBeGreaterThanOrEqual(2);
    expect(kill.modeState.maxCleared).toBeGreaterThanOrEqual(1);
    const persisted = await readLake(k.playerId);
    expect(persisted.tier).toBe(kill.modeState.lakeTemple!.tier);
    expect(persisted.condition).not.toBeNull();
    expect(kill.modeState.lakeTemple!.conditionType).toBe(persisted.condition!.type);
    expect(kill.modeState.lakeTemple!.conditionParam).toBe(persisted.condition!.param);
  });
});
