import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { FastifyInstance } from 'fastify';
import {
  AuthResponseSchema,
  Wp13NationBattleResponseSchema,
  Wp13NationStateResponseSchema,
  arenaSeasonKey,
} from '@js/shared';
import { buildApp } from '../app.js';
import { utcDay } from '../services/phase5.js';

const TEST_JWT_SECRET = 'wp13-nation-rewards-e2e-secret-0123456789abcdef';
// ref: nation_events {day:2, id:1, idevent:2}；isNationEventOpen day2 且 UTC 20:15–22:15（72900..80100 秒）
const EVENT_NOW = Date.UTC(2026, 11, 22, 20, 15, 0);
const OFF_WINDOW_NOW = Date.UTC(2026, 11, 22, 8, 0, 0);
const EVENT_ID = 2;
const MILESTONE_KILLS = 500_000;

interface Guest {
  token: string;
  playerId: string;
  headers: Record<string, string>;
}

function parse<T>(schema: { parse: (value: unknown) => T }, res: { statusCode: number; body: string }, expected = 200): T {
  if (res.statusCode !== expected) {
    throw new Error(`期望 HTTP ${expected}，实际 ${res.statusCode}: ${res.body}`);
  }
  return schema.parse(JSON.parse(res.body) as unknown);
}

async function bootApp(now: number, dbFile: string): Promise<FastifyInstance> {
  let seed = 10_000;
  return buildApp({
    logger: false,
    databaseUrl: `file:${dbFile}`,
    jwtSecret: TEST_JWT_SECRET,
    now: () => now,
    seedGenerator: () => {
      seed = (seed + 7919) >>> 0;
      return seed;
    },
    authRateLimit: false,
    gmAccount: false,
    redisUrl: null,
  });
}

async function createGuest(app: FastifyInstance, level = 30): Promise<Guest> {
  const res = await app.inject({ method: 'POST', url: '/api/v1/auth/guest', payload: {} });
  expect(res.statusCode).toBe(201);
  const auth = AuthResponseSchema.parse(JSON.parse(res.body) as unknown);
  await app.context.db.client.execute({
    sql: `UPDATE players
          SET level = ?, copper = 500000, gold = 50000, spirit = 50000, stamina = 500, max_stamina = 500
          WHERE id = ?`,
    args: [level, auth.playerId],
  });
  return { token: auth.token, playerId: auth.playerId, headers: { authorization: `Bearer ${auth.token}` } };
}

async function seedEventKills(app: FastifyInstance, playerId: string, now: number, kills: number): Promise<void> {
  await app.context.db.client.execute({
    sql: `INSERT INTO p9_wp13_nation_event_scores
            (player_id, season_key, date_key, event_id, contribution, kills, updated_at)
          VALUES (?, ?, ?, ?, 0, ?, ?)`,
    args: [playerId, arenaSeasonKey(now), utcDay(now), EVENT_ID, kills, now],
  });
}

async function battle(app: FastifyInstance, guest: Guest, cityId: number, requestId: string) {
  return app.inject({
    method: 'POST',
    url: `/api/v1/wp13/nation/cities/${cityId}/battle`,
    headers: guest.headers,
    payload: { requestId },
  });
}

async function scalar(app: FastifyInstance, sql: string, args: (string | number)[]): Promise<number> {
  const result = await app.context.db.client.execute({ sql, args });
  return Number(result.rows[0]?.v ?? 0);
}

describe('WP13 国战事件奖励与卡牌套装 E2E（事件窗口内）', () => {
  let app: FastifyInstance;
  let tempDir: string;
  let dbFile: string;

  beforeAll(async () => {
    tempDir = await mkdtemp(path.join(tmpdir(), 'js-wp13-rewards-e2e-'));
    dbFile = path.join(tempDir, 'wp13-rewards.db');
    app = await bootApp(EVENT_NOW, dbFile);
  }, 30_000);

  afterAll(async () => {
    try {
      await app.close();
    } catch {
      // ignore
    }
    await new Promise((resolve) => setTimeout(resolve, 100));
    await rm(tempDir, { recursive: true, force: true, maxRetries: 3 }).catch(() => undefined);
  }, 30_000);

  it('GET /nation/state 返回 nation_card_sets 分组：setId=1 → cardIds [1,2,3,4,5]', async () => {
    const guest = await createGuest(app);
    const state = parse(
      Wp13NationStateResponseSchema,
      await app.inject({ method: 'GET', url: '/api/v1/wp13/nation/state', headers: guest.headers }),
    );
    // ref: data/tables/seed/wp13-guild-nation.json nation_card_sets（5 行：idset=1, idcard=1..5）
    expect(state.cardSets).toEqual([{ setId: 1, cardIds: [1, 2, 3, 4, 5] }]);
  });

  it('事件窗口内攻城：个人击杀累计命中 500000 里程碑 → 贡献 +50、声望 +0、奖励只发一次', async () => {
    const guest = await createGuest(app);
    // 预置当日累计击杀 500000，保证本次攻城后 totalKills 落在 nation_event_bonuss type2 id7 区间 [500000, 999999]
    // ref: nation_event_bonuss id=7 type=2 param0=500000 param1=999999 contribution=50（无 reputation 字段 → 0）
    await seedEventKills(app, guest.playerId, EVENT_NOW, MILESTONE_KILLS);
    const battleRes = await battle(app, guest, 1, 'event-attack-1');
    const result = parse(Wp13NationBattleResponseSchema, battleRes);
    expect(result.won).toBe(true);
    // ref: nation_event_bonuss type2 id7：只给贡献 50，不给声望
    expect(result.eventBonusContribution).toBe(50);
    expect(result.eventBonusReputation).toBe(0);
    expect(result.contributionGained).toBeGreaterThan(0);
    // ref: 原版个人击杀里程碑 NationEventUI.cs:153-169,440-451
    expect(result.reputationGained).toBe(20 + 30 * 2);
    const scores = await app.context.db.client.execute({
      sql: `SELECT contribution, kills FROM p9_wp13_nation_event_scores
            WHERE player_id = ? AND season_key = ? AND date_key = ? AND event_id = ?`,
      args: [guest.playerId, arenaSeasonKey(EVENT_NOW), utcDay(EVENT_NOW), EVENT_ID],
    });
    const kills = Number(scores.rows[0]?.kills);
    expect(kills).toBeGreaterThanOrEqual(MILESTONE_KILLS);
    expect(kills).toBeLessThan(1_000_000);
    // event_scores.contribution = 本次基础贡献 + 里程碑 50
    expect(Number(scores.rows[0]?.contribution)).toBe(result.contributionGained + 50);
    const participant = await app.context.db.client.execute({
      sql: `SELECT contribution, reputation FROM p9_wp13_nation_participants
            WHERE player_id = ? AND season_key = ?`,
      args: [guest.playerId, arenaSeasonKey(EVENT_NOW)],
    });
    expect(Number(participant.rows[0]?.contribution)).toBe(result.contributionGained + 50);
    expect(Number(participant.rows[0]?.reputation)).toBe(result.reputationGained);
    const claims = await app.context.db.client.execute({
      sql: `SELECT bonus_id FROM p9_wp13_nation_event_bonus_claims
            WHERE player_id = ? AND season_key = ? AND date_key = ? AND event_id = ?`,
      args: [guest.playerId, arenaSeasonKey(EVENT_NOW), utcDay(EVENT_NOW), EVENT_ID],
    });
    expect(claims.rows.map((row) => Number(row.bonus_id))).toEqual([7]);
    // 玩家军衔值只增加基础声望（里程碑不给声望）
    const rep = await scalar(app, 'SELECT reputation AS v FROM player_reputation WHERE player_id = ?', [guest.playerId]);
    expect(rep).toBe(result.reputationGained);
    // 重放同一 requestId：不重复发里程碑、不重复加贡献/声望
    const replayRes = await battle(app, guest, 1, 'event-attack-1');
    const replay = parse(Wp13NationBattleResponseSchema, replayRes);
    expect(replay.seed).toBe(result.seed);
    expect(replay.eventBonusContribution).toBeUndefined();
    expect(replay.city.captureCount).toBe(1);
    const scoresAfterReplay = await app.context.db.client.execute({
      sql: `SELECT contribution, kills FROM p9_wp13_nation_event_scores
            WHERE player_id = ? AND season_key = ? AND date_key = ? AND event_id = ?`,
      args: [guest.playerId, arenaSeasonKey(EVENT_NOW), utcDay(EVENT_NOW), EVENT_ID],
    });
    expect(Number(scoresAfterReplay.rows[0]?.kills)).toBe(kills);
    expect(Number(scoresAfterReplay.rows[0]?.contribution)).toBe(result.contributionGained + 50);
    expect(await scalar(app, `SELECT contribution AS v FROM p9_wp13_nation_participants WHERE player_id = ? AND season_key = ?`, [guest.playerId, arenaSeasonKey(EVENT_NOW)])).toBe(result.contributionGained + 50);
    expect(await scalar(app, `SELECT COUNT(*) AS v FROM p9_wp13_nation_event_bonus_claims WHERE player_id = ?`, [guest.playerId])).toBe(1);
    // 反向：进攻己方城池被拒，不会二次发奖
    const own = await battle(app, guest, 1, 'event-attack-2');
    expect(own.statusCode).toBe(409);
    expect(await scalar(app, `SELECT COUNT(*) AS v FROM p9_wp13_nation_event_bonus_claims WHERE player_id = ?`, [guest.playerId])).toBe(1);
  });

  it('单次攻城跨越多个个人击杀里程碑时逐档补发（id7+id8）且不丢低档', async () => {
    const guest = await createGuest(app);
    // 预置 999999 击杀，本次攻城击杀后累计落在 [1000000, 1499999]，同时达成 id7(500000) 与 id8(1000000)
    await seedEventKills(app, guest.playerId, EVENT_NOW, 999_999);
    const result = parse(Wp13NationBattleResponseSchema, await battle(app, guest, 1, 'multi-milestone-1'));
    expect(result.won).toBe(true);
    // ref: nation_event_bonuss id7 contribution=50 + id8 contribution=125 = 175（type2 无 reputation）
    expect(result.eventBonusContribution).toBe(175);
    expect(result.eventBonusReputation).toBe(0);
    const claims = await app.context.db.client.execute({
      sql: `SELECT bonus_id FROM p9_wp13_nation_event_bonus_claims
            WHERE player_id = ? AND season_key = ? AND date_key = ? AND event_id = ?
            ORDER BY bonus_id`,
      args: [guest.playerId, arenaSeasonKey(EVENT_NOW), utcDay(EVENT_NOW), EVENT_ID],
    });
    expect(claims.rows.map((row) => Number(row.bonus_id))).toEqual([7, 8]);
    expect(
      await scalar(
        app,
        `SELECT contribution AS v FROM p9_wp13_nation_event_scores
         WHERE player_id = ? AND season_key = ? AND date_key = ? AND event_id = ?`,
        [guest.playerId, arenaSeasonKey(EVENT_NOW), utcDay(EVENT_NOW), EVENT_ID],
      ),
    ).toBe(result.contributionGained + 175);
    expect(
      await scalar(
        app,
        'SELECT contribution AS v FROM p9_wp13_nation_participants WHERE player_id = ? AND season_key = ?',
        [guest.playerId, arenaSeasonKey(EVENT_NOW)],
      ),
    ).toBe(result.contributionGained + 175);
  });

  it('未达里程碑门槛（累计击杀不足 500000）不发奖', async () => {
    const guest = await createGuest(app);
    await seedEventKills(app, guest.playerId, EVENT_NOW, 0);
    const result = parse(Wp13NationBattleResponseSchema, await battle(app, guest, 1, 'below-threshold-1'));
    expect(result.won).toBe(true);
    // ref: nation_event_bonuss type2 id7 param0=500000，低于门槛无命中档位
    expect(result.eventBonusContribution).toBeUndefined();
    expect(result.eventBonusReputation).toBeUndefined();
    const scores = await app.context.db.client.execute({
      sql: `SELECT contribution, kills FROM p9_wp13_nation_event_scores
            WHERE player_id = ? AND season_key = ? AND date_key = ? AND event_id = ?`,
      args: [guest.playerId, arenaSeasonKey(EVENT_NOW), utcDay(EVENT_NOW), EVENT_ID],
    });
    expect(Number(scores.rows[0]?.kills)).toBeLessThan(MILESTONE_KILLS);
    expect(Number(scores.rows[0]?.contribution)).toBe(result.contributionGained);
    expect(await scalar(app, `SELECT contribution AS v FROM p9_wp13_nation_participants WHERE player_id = ? AND season_key = ?`, [guest.playerId, arenaSeasonKey(EVENT_NOW)])).toBe(result.contributionGained);
    expect(await scalar(app, `SELECT COUNT(*) AS v FROM p9_wp13_nation_event_bonus_claims WHERE player_id = ?`, [guest.playerId])).toBe(0);
  });
});

describe('WP13 国战事件奖励 E2E（事件窗口外不发奖）', () => {
  let app: FastifyInstance;
  let tempDir: string;

  beforeAll(async () => {
    tempDir = await mkdtemp(path.join(tmpdir(), 'js-wp13-rewards-off-e2e-'));
    app = await bootApp(OFF_WINDOW_NOW, path.join(tempDir, 'wp13-rewards-off.db'));
  }, 30_000);

  afterAll(async () => {
    try {
      await app.close();
    } catch {
      // ignore
    }
    await new Promise((resolve) => setTimeout(resolve, 100));
    await rm(tempDir, { recursive: true, force: true, maxRetries: 3 }).catch(() => undefined);
  }, 30_000);

  it('UTC 08:00 不在 20:15–22:15 事件窗口：不写 event_scores、不发里程碑', async () => {
    const guest = await createGuest(app);
    const result = parse(Wp13NationBattleResponseSchema, await battle(app, guest, 1, 'off-window-1'));
    expect(result.won).toBe(true);
    // ref: packages/shared/src/formulas/wp13-guild-nation.ts:372 isNationEventOpen 仅 UTC 20:15–22:15 开放
    expect(result.eventBonusContribution).toBeUndefined();
    expect(result.eventBonusReputation).toBeUndefined();
    expect(await scalar(app, `SELECT COUNT(*) AS v FROM p9_wp13_nation_event_scores WHERE player_id = ?`, [guest.playerId])).toBe(0);
    expect(await scalar(app, `SELECT COUNT(*) AS v FROM p9_wp13_nation_event_bonus_claims WHERE player_id = ?`, [guest.playerId])).toBe(0);
    expect(await scalar(app, `SELECT contribution AS v FROM p9_wp13_nation_participants WHERE player_id = ? AND season_key = ?`, [guest.playerId, arenaSeasonKey(OFF_WINDOW_NOW)])).toBe(result.contributionGained);
  });
});
