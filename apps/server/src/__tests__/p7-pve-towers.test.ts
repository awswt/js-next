/**
 * Phase 7 WT-3 服务端权威集成测试（真实 Fastify + 临时 SQLite）：
 * 覆盖通天塔（逐层挑战 / 宝箱剔除与抽奖 / 一键扫荡 / 跨日重置）、
 * 封魔/降魔（鼓舞 / Boss 波次战斗 / 伤害累计领奖 / 次数上限）、
 * 精英试炼（首通与常规奖励 / 每日次数限制 / 体力校验）与双端 DB Schema 一致性。
 */
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { FastifyInstance } from 'fastify';
import { getTableConfig as getPgTableConfig } from 'drizzle-orm/pg-core';
import { getTableConfig as getSqliteTableConfig } from 'drizzle-orm/sqlite-core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AuthResponseSchema } from '@js/shared';
import {
  P7PveTowersStateResponseSchema,
  P7SealDevilChallengeResponseSchema,
  P7SealDevilClaimResponseSchema,
  P7SealDevilInspireResponseSchema,
  P7TowerChallengeResponseSchema,
  P7TowerLotteryDrawResponseSchema,
  P7TowerLotteryRemoveResponseSchema,
  P7TowerSweepResponseSchema,
  P7TrialChallengeResponseSchema,
} from '@js/shared';
import { buildApp } from '../app.js';
import {
  P7_PVE_TOWERS_PG_DDL,
  P7_PVE_TOWERS_SQLITE_DDL,
  p7SealDevilGroupPg,
  p7SealDevilGroupSqlite,
  p7SealDevilMessagePg,
  p7SealDevilMessageSqlite,
  p7SealDevilMemberPg,
  p7SealDevilMemberSqlite,
  playerP7SealDevilDailyPg,
  playerP7SealDevilDailySqlite,
  playerP7TowerProgressPg,
  playerP7TowerProgressSqlite,
  playerP7TrialProgressPg,
  playerP7TrialProgressSqlite,
} from '../db/p7-pve-towers.schema.js';

const TEST_JWT_SECRET = 'p7-pve-towers-test-secret-0123456789';

let app: FastifyInstance;
let tempDir: string;
let currentNowMs = Date.UTC(2026, 11, 19, 8, 0, 0);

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
  await app.context.db.client.execute({
    sql: 'UPDATE players SET level = 34 WHERE id = ?',
    args: [auth.playerId],
  });
  return {
    playerId: auth.playerId,
    headers: { authorization: `Bearer ${auth.token}` },
  };
}

async function boostPlayerForTest(playerId: string, opts: { gold?: number; stamina?: number; heroLevel?: number } = {}) {
  await app.context.db.client.execute({
    sql: 'UPDATE players SET gold = ?, copper = 500000, spirit = 50000, stamina = ?, max_stamina = 500 WHERE id = ?',
    args: [opts.gold ?? 5000, opts.stamina ?? 300, playerId],
  });
  if (opts.heroLevel) {
    await app.context.db.client.execute({
      sql: 'UPDATE player_heroes SET level = ?, star = 3 WHERE player_id = ?',
      args: [opts.heroLevel, playerId],
    });
  }
}

function parseJson<T>(schema: { parse: (v: unknown) => T }, res: { statusCode: number; body: string }, expected = 200): T {
  if (res.statusCode !== expected) {
    throw new Error(`期望 HTTP ${expected}，实际 ${res.statusCode}：${res.body}`);
  }
  return schema.parse(JSON.parse(res.body) as unknown);
}

beforeAll(async () => {
  tempDir = await mkdtemp(path.join(tmpdir(), 'js-p7-pve-towers-'));
  app = await buildApp({
    logger: false,
    databaseUrl: `file:${path.join(tempDir, 'p7-towers.db')}`,
    jwtSecret: TEST_JWT_SECRET,
    seedGenerator: () => 20261219,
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

describe('Phase 7 WT-3 双端 DB Schema 与鉴权边界', () => {
  it('SQLite 与 PostgreSQL 六张表列定义与表名逐列对齐', () => {
    const pairs = [
      [playerP7TowerProgressSqlite, playerP7TowerProgressPg],
      [playerP7SealDevilDailySqlite, playerP7SealDevilDailyPg],
      [playerP7TrialProgressSqlite, playerP7TrialProgressPg],
      [p7SealDevilGroupSqlite, p7SealDevilGroupPg],
      [p7SealDevilMemberSqlite, p7SealDevilMemberPg],
      [p7SealDevilMessageSqlite, p7SealDevilMessagePg],
    ] as const;

    for (const [sq, pg] of pairs) {
      const sqCfg = getSqliteTableConfig(sq);
      const pgCfg = getPgTableConfig(pg);
      expect(sqCfg.name).toBe(pgCfg.name);
      expect(sqCfg.columns.map((c) => c.name)).toEqual(pgCfg.columns.map((c) => c.name));
    }

    expect(P7_PVE_TOWERS_SQLITE_DDL).toHaveLength(13);
    expect(P7_PVE_TOWERS_PG_DDL).toHaveLength(13);
  });

  it('未携带 JWT 访问全部 P7 接口均返回 401', async () => {
    const endpoints: [string, string][] = [
      ['GET', '/api/v1/p7/pve-towers/state'],
      ['POST', '/api/v1/p7/pve-towers/tower/challenge'],
      ['POST', '/api/v1/p7/pve-towers/tower/sweep'],
      ['POST', '/api/v1/p7/pve-towers/tower/lottery/remove'],
      ['POST', '/api/v1/p7/pve-towers/tower/lottery/draw'],
      ['POST', '/api/v1/p7/pve-towers/seal-devil/inspire'],
      ['POST', '/api/v1/p7/pve-towers/seal-devil/challenge'],
      ['POST', '/api/v1/p7/pve-towers/seal-devil/claim'],
      ['GET', '/api/v1/p7/pve-towers/seal-devil/groups'],
      ['POST', '/api/v1/p7/pve-towers/seal-devil/groups'],
      ['GET', '/api/v1/p7/pve-towers/seal-devil/groups/g1'],
      ['POST', '/api/v1/p7/pve-towers/seal-devil/groups/join'],
      ['POST', '/api/v1/p7/pve-towers/seal-devil/groups/g1/leave'],
      ['POST', '/api/v1/p7/pve-towers/seal-devil/groups/g1/kick'],
      ['POST', '/api/v1/p7/pve-towers/seal-devil/groups/g1/ready'],
      ['POST', '/api/v1/p7/pve-towers/seal-devil/groups/g1/invite'],
      ['POST', '/api/v1/p7/pve-towers/seal-devil/groups/g1/set-gen'],
      ['POST', '/api/v1/p7/pve-towers/seal-devil/groups/g1/fight'],
      ['POST', '/api/v1/p7/pve-towers/seal-devil/groups/g1/reward'],
      ['POST', '/api/v1/p7/pve-towers/trials/challenge'],
    ];
    for (const [method, url] of endpoints) {
      const res = await app.inject({
        method: method as 'GET' | 'POST',
        url,
        payload: method === 'POST' ? {} : undefined,
      });
      expect(res.statusCode, `${method} ${url}`).toBe(401);
    }
  });
});

describe('Phase 7 WT-3 通天塔：逐层挑战 / 宝箱剔除与抽奖 / 一键扫荡 / 次数上限', () => {
  it('支持逐层通关、第 3 层宝箱剔除与抽奖、一键扫荡及跨日次数重置', async () => {
    const g = await createGuest();
    await boostPlayerForTest(g.playerId, { gold: 1000, heroLevel: 20 });

    // 初始状态
    const state0 = parseJson(
      P7PveTowersStateResponseSchema,
      await app.inject({ method: 'GET', url: '/api/v1/p7/pve-towers/state', headers: g.headers }),
    );
    expect(state0.tower.maxClearedFloor).toBe(0);
    expect(state0.tower.currentFloor).toBe(1);

    // 跳层挑战第 2 层必须被拒绝
    const skipRes = await app.inject({
      method: 'POST',
      url: '/api/v1/p7/pve-towers/tower/challenge',
      headers: g.headers,
      payload: { floor: 2 },
    });
    expect(skipRes.statusCode).toBe(400);
    expect((JSON.parse(skipRes.body) as { code: string }).code).toBe('STAGE_LOCKED');

    // 尚未通关时扫荡被拒绝
    const preSweep = await app.inject({
      method: 'POST',
      url: '/api/v1/p7/pve-towers/tower/sweep',
      headers: g.headers,
      payload: {},
    });
    expect(preSweep.statusCode).toBe(400);
    expect((JSON.parse(preSweep.body) as { code: string }).code).toBe('PREREQUISITE_NOT_MET');

    // 逐层挑战第 1、2、3 层
    for (const floor of [1, 2, 3]) {
      const res = await app.inject({
        method: 'POST',
        url: '/api/v1/p7/pve-towers/tower/challenge',
        headers: g.headers,
        payload: { floor },
      });
      const body = parseJson(P7TowerChallengeResponseSchema, res);
      expect(body.won).toBe(true);
      expect(body.firstClear).toBe(true);
      expect(body.battleReport.summary.winnerSide).toBe('PLAYER');
      expect(body.battleReport.rounds.length).toBeGreaterThan(0);
      expect(body.tower.maxClearedFloor).toBe(floor);
      expect(body.rewards.length).toBeGreaterThan(0);
      if (floor === 3) {
        expect(body.chestUnlocked).toBe(true);
        expect(body.tower.pendingChestFloor).toBe(3);
      }
    }

    // 第 3 层宝箱剔除一项并抽奖
    const floor3 = state0.tower.floors.find((f) => f.floor === 3)!;
    const removedItemId = floor3.chestPool[floor3.chestPool.length - 1]!.id;
    const removeRes = parseJson(
      P7TowerLotteryRemoveResponseSchema,
      await app.inject({
        method: 'POST',
        url: '/api/v1/p7/pve-towers/tower/lottery/remove',
        headers: g.headers,
        payload: { floor: 3, itemId: removedItemId },
      }),
    );
    expect(removeRes.removedItemId).toBe(removedItemId);
    expect(removeRes.tower.removedChestItemIds).toContain(removedItemId);

    const drawRes = parseJson(
      P7TowerLotteryDrawResponseSchema,
      await app.inject({
        method: 'POST',
        url: '/api/v1/p7/pve-towers/tower/lottery/draw',
        headers: g.headers,
        payload: { floor: 3 },
      }),
    );
    expect(drawRes.drawnItem.id).not.toBe(removedItemId);
    expect(drawRes.tower.claimedChestFloors).toContain(3);
    expect(drawRes.tower.pendingChestFloor).toBeNull();

    // 重复抽第 3 层宝箱被拒
    const dupDraw = await app.inject({
      method: 'POST',
      url: '/api/v1/p7/pve-towers/tower/lottery/draw',
      headers: g.headers,
      payload: { floor: 3 },
    });
    expect(dupDraw.statusCode).toBe(409);

    // 一键扫荡 1..3 层（消耗第 4 次每日次数）
    const sweepRes = parseJson(
      P7TowerSweepResponseSchema,
      await app.inject({
        method: 'POST',
        url: '/api/v1/p7/pve-towers/tower/sweep',
        headers: g.headers,
        payload: {},
      }),
    );
    expect(sweepRes.sweptFloors).toEqual([1, 2, 3]);
    expect(sweepRes.rewards.length).toBeGreaterThan(0);
    expect(sweepRes.tower.dailyChallengesUsed).toBe(4);

    // 再扫荡 2 次直到耗尽每日 6 次上限
    await app.inject({ method: 'POST', url: '/api/v1/p7/pve-towers/tower/sweep', headers: g.headers, payload: {} });
    await app.inject({ method: 'POST', url: '/api/v1/p7/pve-towers/tower/sweep', headers: g.headers, payload: {} });

    const limitRes = await app.inject({
      method: 'POST',
      url: '/api/v1/p7/pve-towers/tower/challenge',
      headers: g.headers,
      payload: { floor: 4 },
    });
    expect(limitRes.statusCode).toBe(409);

    // 推进至次日，每日次数归零但 maxClearedFloor=3 保留
    currentNowMs += 86_400_000;
    const nextDay = parseJson(
      P7PveTowersStateResponseSchema,
      await app.inject({ method: 'GET', url: '/api/v1/p7/pve-towers/state', headers: g.headers }),
    );
    expect(nextDay.tower.dailyChallengesUsed).toBe(0);
    expect(nextDay.tower.maxClearedFloor).toBe(3);
  });
});

describe('Phase 7 WT-3 封魔/降魔：鼓舞 / 波次挑战 / 伤害累计领奖', () => {
  it('支持鼓舞增伤、挑战 Boss 累计伤害与达标领奖、防重复与次数上限', async () => {
    const g = await createGuest();
    await boostPlayerForTest(g.playerId, { gold: 1000, heroLevel: 25 });

    // 1 级主角挑战需要 Lv.60 的饕餮被拒绝
    const lockedRes = await app.inject({
      method: 'POST',
      url: '/api/v1/p7/pve-towers/seal-devil/challenge',
      headers: g.headers,
      payload: { bossId: 'seal_boss_8', waveIndex: 1 },
    });
    expect(lockedRes.statusCode).toBe(400);
    expect((JSON.parse(lockedRes.body) as { code: string }).code).toBe('PREREQUISITE_NOT_MET');

    // 鼓舞一次扣 20 元宝
    const inspire = parseJson(
      P7SealDevilInspireResponseSchema,
      await app.inject({
        method: 'POST',
        url: '/api/v1/p7/pve-towers/seal-devil/inspire',
        headers: g.headers,
        payload: {},
      }),
    );
    expect(inspire.inspireStacks).toBe(1);
    expect(inspire.goldCost).toBe(20);
    expect(inspire.playerState.player.gold).toBe(980);

    // 挑战 seal_boss_1 波次 1
    const fight = parseJson(
      P7SealDevilChallengeResponseSchema,
      await app.inject({
        method: 'POST',
        url: '/api/v1/p7/pve-towers/seal-devil/challenge',
        headers: g.headers,
        payload: { bossId: 'seal_boss_1', waveIndex: 1 },
      }),
    );
    expect(fight.damageDealt).toBeGreaterThan(0);
    expect(fight.dailyDamageTotal).toBe(fight.damageDealt);
    expect(fight.battleReport.rounds.length).toBeGreaterThan(0);

    // 至少达到第 1 档（minDamage = 300）后领奖
    const tier1 = fight.sealDevil.damageTiers[0]!;
    expect(fight.dailyDamageTotal).toBeGreaterThanOrEqual(tier1.minDamage);

    const claim = parseJson(
      P7SealDevilClaimResponseSchema,
      await app.inject({
        method: 'POST',
        url: '/api/v1/p7/pve-towers/seal-devil/claim',
        headers: g.headers,
        payload: { tierId: tier1.id },
      }),
    );
    expect(claim.rewards.length).toBeGreaterThan(0);
    expect(claim.sealDevil.claimedTierIds).toContain(tier1.id);

    // 重复领奖被拒
    const dupClaim = await app.inject({
      method: 'POST',
      url: '/api/v1/p7/pve-towers/seal-devil/claim',
      headers: g.headers,
      payload: { tierId: tier1.id },
    });
    expect(dupClaim.statusCode).toBe(409);

    // 消耗剩余 4 次封魔挑战次数，第 6 次被拒
    for (let i = 0; i < 4; i += 1) {
      const r = await app.inject({
        method: 'POST',
        url: '/api/v1/p7/pve-towers/seal-devil/challenge',
        headers: g.headers,
        payload: { bossId: 'seal_boss_1', waveIndex: 2 },
      });
      expect(r.statusCode).toBe(200);
    }
    const overLimit = await app.inject({
      method: 'POST',
      url: '/api/v1/p7/pve-towers/seal-devil/challenge',
      headers: g.headers,
      payload: { bossId: 'seal_boss_1', waveIndex: 1 },
    });
    expect(overLimit.statusCode).toBe(409);
  });

  it('PARITY-F02：仅通关普通白虎（seal_boss_2 波次1）累计活动任务 id10；其他封魔 Boss 不计数，领奖幂等', async () => {
    const g = await createGuest();
    await boostPlayerForTest(g.playerId, { gold: 1000, heroLevel: 200 });
    await app.context.db.client.execute({
      sql: 'UPDATE player_heroes SET star = 6 WHERE player_id = ?',
      args: [g.playerId],
    });

    // 负向：seal_boss_1 波次 1 通关不累计 id10（原版 id10 为四象封魔-普通白虎）
    const other = parseJson(
      P7SealDevilChallengeResponseSchema,
      await app.inject({
        method: 'POST',
        url: '/api/v1/p7/pve-towers/seal-devil/challenge',
        headers: g.headers,
        payload: { bossId: 'seal_boss_1', waveIndex: 1 },
      }),
    );
    expect(other.won).toBe(true);
    const actBefore = await app.inject({ method: 'GET', url: '/api/v1/activity', headers: g.headers });
    expect(actBefore.statusCode).toBe(200);
    // ref: js-origin device/activity_quest_templates.json id=10 tips='通关四象封魔-普通白虎' need_clear_times=1
    expect(actBefore.json().activityQuests.items.find((i: { id: number }) => i.id === 10).progress).toBe(0);

    // 正向：seal_boss_2 波次 1（NORMAL 白虎）通关 → id10 progress=1 可领
    const whiteTiger = parseJson(
      P7SealDevilChallengeResponseSchema,
      await app.inject({
        method: 'POST',
        url: '/api/v1/p7/pve-towers/seal-devil/challenge',
        headers: g.headers,
        payload: { bossId: 'seal_boss_2', waveIndex: 1 },
      }),
    );
    expect(whiteTiger.won).toBe(true);
    const actAfter = await app.inject({ method: 'GET', url: '/api/v1/activity', headers: g.headers });
    expect(actAfter.statusCode).toBe(200);
    const item10 = actAfter.json().activityQuests.items.find((i: { id: number }) => i.id === 10);
    expect(item10.progress).toBe(1);
    expect(item10.claimable).toBe(true);
    const claim10 = await app.inject({
      method: 'POST',
      url: '/api/v1/activity/quest-templates/10/claim',
      headers: g.headers,
      payload: {},
    });
    expect(claim10.statusCode).toBe(200);
    // ref: js-origin device/activity_quest_templates.json id=10 award_type=38 award_param=200 soul_blue
    expect(claim10.json().rewards).toEqual([
      { type: 'CURRENCY', currencyId: 'soul_blue', currencyLabel: '蓝魂', amount: 200 },
    ]);
    const dup10 = await app.inject({
      method: 'POST',
      url: '/api/v1/activity/quest-templates/10/claim',
      headers: g.headers,
      payload: {},
    });
    expect(dup10.statusCode).toBe(409);
  });
});

describe('Phase 7 WT-3 精英试炼副本：首通奖励 / 每日次数控制 / 体力校验', () => {
  it('校验首通/常规奖励、每日 3 次上限以及粮草不足拦截', async () => {
    const g = await createGuest();
    await boostPlayerForTest(g.playerId, { gold: 500, stamina: 200, heroLevel: 25 });

    const state = parseJson(
      P7PveTowersStateResponseSchema,
      await app.inject({ method: 'GET', url: '/api/v1/p7/pve-towers/state', headers: g.headers }),
    );
    const firstTrial = state.trials.stages[0]!;
    const secondTrial = state.trials.stages[1]!;

    // 第 1 次挑战：首通
    const c1 = parseJson(
      P7TrialChallengeResponseSchema,
      await app.inject({
        method: 'POST',
        url: '/api/v1/p7/pve-towers/trials/challenge',
        headers: g.headers,
        payload: { trialId: firstTrial.id },
      }),
    );
    expect(c1.won).toBe(true);
    expect(c1.firstClear).toBe(true);
    expect(c1.battleReport.summary.winnerSide).toBe('PLAYER');
    const c1Stage = c1.trials.stages.find((s) => s.id === firstTrial.id)!;
    expect(c1Stage.dailyUsed).toBe(1);
    expect(c1Stage.cleared).toBe(true);

    // 第 2、3 次挑战：非首通但仍受每日次数控制
    const c2 = parseJson(
      P7TrialChallengeResponseSchema,
      await app.inject({
        method: 'POST',
        url: '/api/v1/p7/pve-towers/trials/challenge',
        headers: g.headers,
        payload: { trialId: firstTrial.id },
      }),
    );
    expect(c2.firstClear).toBe(false);

    const c3 = parseJson(
      P7TrialChallengeResponseSchema,
      await app.inject({
        method: 'POST',
        url: '/api/v1/p7/pve-towers/trials/challenge',
        headers: g.headers,
        payload: { trialId: firstTrial.id },
      }),
    );
    expect(c3.trials.stages.find((s) => s.id === firstTrial.id)?.dailyUsed).toBe(3);

    // 第 4 次被每日上限拦截
    const c4 = await app.inject({
      method: 'POST',
      url: '/api/v1/p7/pve-towers/trials/challenge',
      headers: g.headers,
      payload: { trialId: firstTrial.id },
    });
    expect(c4.statusCode).toBe(409);

    // 清空体力后挑战另一试炼，应因粮草不足拦截
    await boostPlayerForTest(g.playerId, { stamina: 0 });
    const noStamina = await app.inject({
      method: 'POST',
      url: '/api/v1/p7/pve-towers/trials/challenge',
      headers: g.headers,
      payload: { trialId: secondTrial.id },
    });
    expect(noStamina.statusCode).toBe(400);
    expect((JSON.parse(noStamina.body) as { code: string }).code).toBe('STAMINA_INSUFFICIENT');
  });
});
