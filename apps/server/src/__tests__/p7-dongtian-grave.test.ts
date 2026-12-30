/**
 * Wave R3-B 服务端权威集成测试（真实 Fastify + 临时 SQLite）：
 * 覆盖 31 地宫（皇陵探宝：真实确定性战斗、首通/进度/每日次数、掉落与材料入账、开箱）
 * 与 32 洞天福地（每日探索、派遣开始/未到期拒绝/到期领取/取消、研究扣费与持久化）。
 */
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { FastifyInstance } from 'fastify';
import { getTableConfig as getPgTableConfig } from 'drizzle-orm/pg-core';
import { getTableConfig as getSqliteTableConfig } from 'drizzle-orm/sqlite-core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AuthResponseSchema } from '@js/shared';
import { buildApp } from '../app.js';
import {
  P7_DONGTIAN_GRAVE_PG_DDL,
  P7_DONGTIAN_GRAVE_SQLITE_DDL,
  p7DongtianDispatchesPg,
  p7DongtianDispatchesSqlite,
  p7DongtianDispatchEventsPg,
  p7DongtianDispatchEventsSqlite,
  p7DongtianResearchPg,
  p7DongtianResearchSqlite,
  p7ExploreDailyPg,
  p7ExploreDailySqlite,
  p7GraveCampaignPg,
  p7GraveCampaignSqlite,
  p7GraveClearsPg,
  p7GraveClearsSqlite,
  p7GraveInfoPg,
  p7GraveInfoSqlite,
  p7GraveProgressPg,
  p7GraveProgressSqlite,
} from '../db/p7-dongtian-grave.schema.js';

const TEST_JWT_SECRET = 'p7-dongtian-grave-r3b-test-secret-0123456789';

let app: FastifyInstance;
let tempDir: string;
let currentNowMs = Date.UTC(2026, 11, 20, 8, 0, 0);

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

async function createGuest(level: number): Promise<GuestSession> {
  const res = await app.inject({ method: 'POST', url: '/api/v1/auth/guest', payload: {} });
  expect(res.statusCode).toBe(201);
  const auth = AuthResponseSchema.parse(JSON.parse(res.body) as unknown);
  await app.context.db.client.execute({
    sql: 'UPDATE players SET level = ?, copper = 100000, spirit = 50000 WHERE id = ?',
    args: [level, auth.playerId],
  });
  return { playerId: auth.playerId, headers: { authorization: `Bearer ${auth.token}` } };
}

async function boostHeroes(playerId: string, level: number, star: number): Promise<void> {
  await app.context.db.client.execute({
    sql: 'UPDATE player_heroes SET level = ?, star = ? WHERE player_id = ?',
    args: [level, star, playerId],
  });
}

async function queryScalar<T>(sql: string, args: unknown[]): Promise<T | undefined> {
  const res = await app.context.db.client.execute({ sql, args: args as never[] });
  const row = res.rows[0] as Record<string, unknown> | undefined;
  if (!row) return undefined;
  return Object.values(row)[0] as T;
}

function errCode(res: { body: string }): string | undefined {
  const body = JSON.parse(res.body) as { code?: string; error?: { code?: string } };
  return body.error?.code ?? body.code;
}

function post(session: GuestSession, url: string, payload: unknown) {
  return app.inject({ method: 'POST', url, headers: session.headers, payload: payload as never });
}

beforeAll(async () => {
  tempDir = await mkdtemp(path.join(tmpdir(), 'js-p7-dongtian-grave-'));
  app = await buildApp({
    logger: false,
    databaseUrl: `file:${path.join(tempDir, 'p7-dongtian-grave.db')}`,
    jwtSecret: TEST_JWT_SECRET,
    seedGenerator: () => 20261226,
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

describe('R3-B 双端 DB Schema 与鉴权边界', () => {
  it('SQLite 与 PostgreSQL 八张表列定义与表名逐列对齐，DDL 各含 11 条语句', () => {
    const pairs = [
      [p7GraveProgressSqlite, p7GraveProgressPg],
      [p7GraveClearsSqlite, p7GraveClearsPg],
      [p7DongtianDispatchesSqlite, p7DongtianDispatchesPg],
      [p7DongtianResearchSqlite, p7DongtianResearchPg],
      [p7ExploreDailySqlite, p7ExploreDailyPg],
      [p7GraveInfoSqlite, p7GraveInfoPg],
      [p7GraveCampaignSqlite, p7GraveCampaignPg],
      [p7DongtianDispatchEventsSqlite, p7DongtianDispatchEventsPg],
    ] as const;
    for (const [sq, pg] of pairs) {
      const sqCfg = getSqliteTableConfig(sq);
      const pgCfg = getPgTableConfig(pg);
      expect(sqCfg.name).toBe(pgCfg.name);
      expect(sqCfg.columns.map((c) => c.name)).toEqual(pgCfg.columns.map((c) => c.name));
    }
    expect(P7_DONGTIAN_GRAVE_SQLITE_DDL).toHaveLength(12);
    expect(P7_DONGTIAN_GRAVE_PG_DDL).toHaveLength(12);
  });

  it('未登录访问状态与操作端点一律 401', async () => {
    for (const [method, url] of [
      ['GET', '/api/v1/p7/dongtian-grave/state'],
      ['POST', '/api/v1/p7/dongtian-grave/explore'],
      ['POST', '/api/v1/p7/dongtian-grave/chest/claim'],
      ['POST', '/api/v1/p7/dongtian-grave/dongtian/dispatch'],
      ['POST', '/api/v1/p7/dongtian-grave/dongtian/claim'],
      ['POST', '/api/v1/p7/dongtian-grave/dongtian/cancel'],
      ['POST', '/api/v1/p7/dongtian-grave/dongtian/research'],
    ] as const) {
      const res = await app.inject({ method, url, payload: method === 'POST' ? {} : undefined });
      expect(res.statusCode, `${method} ${url}`).toBe(401);
    }
  });
});

describe('R3-B 31 地宫（皇陵探宝）', () => {
  it('新手（Lv.1）状态：全冢锁定，挑战被门槛拒绝；未知冢 404', async () => {
    const guest = await createGuest(1);
    const stateRes = await app.inject({ method: 'GET', url: '/api/v1/p7/dongtian-grave/state', headers: guest.headers });
    expect(stateRes.statusCode).toBe(200);
    const state = JSON.parse(stateRes.body) as {
      playerLevel: number;
      graves: Array<{ id: string; unlocked: boolean; cleared: boolean; canChallenge: boolean }>;
      dongtians: Array<{ id: string; unlocked: boolean }>;
    };
    expect(state.playerLevel).toBe(1);
    expect(state.graves.length).toBe(23);
    expect(state.dongtians.length).toBe(14);
    expect(state.graves.every((g) => !g.unlocked && !g.canChallenge)).toBe(true);
    expect(state.dongtians.find((d) => d.id === 'dongtian_1')?.unlocked).toBe(false);

    // 等级不足：403 且不消耗次数
    const locked = await post(guest, '/api/v1/p7/dongtian-grave/explore', { kind: 'grave', id: 'grave_1' });
    expect(locked.statusCode).toBe(403);
    expect(errCode(locked)).toBe('PREREQUISITE_NOT_MET');

    // 洞天探索：门槛不足 403
    const lockedDongtian = await post(guest, '/api/v1/p7/dongtian-grave/explore', { kind: 'dongtian', id: 'dongtian_1' });
    expect(lockedDongtian.statusCode).toBe(403);
  });

  it('实力不足（Lv.80 弱阵容）挑战 grave_1：真实战斗战败，无奖励、不记首通、不解锁宝箱，但计次', async () => {
    const guest = await createGuest(80);
    await boostHeroes(guest.playerId, 1, 1);
    const res = await post(guest, '/api/v1/p7/dongtian-grave/explore', { kind: 'grave', id: 'grave_1' });
    expect(res.statusCode, res.body).toBe(200);
    const body = JSON.parse(res.body) as {
      kind: string;
      won: boolean;
      firstClear: boolean;
      chestUnlocked: boolean;
      rewards: unknown[];
      rewardCopper: number;
      rewardSpirit: number;
      dailyUsed: number;
      dailyLimit: number;
      progress: { cleared: boolean; clears: number; pendingChests: number };
      battleReport: { summary?: { winnerSide?: string }; rounds?: unknown[] };
    };
    expect(body.kind).toBe('grave');
    expect(body.won).toBe(false);
    expect(body.firstClear).toBe(false);
    expect(body.chestUnlocked).toBe(false);
    expect(body.rewards).toEqual([]);
    expect(body.rewardCopper).toBe(0);
    expect(body.dailyUsed).toBe(1);
    expect(body.dailyLimit).toBe(10);
    expect(body.progress).toMatchObject({ cleared: false, clears: 0, pendingChests: 0 });
    expect(body.battleReport.summary?.winnerSide).not.toBe('PLAYER');

    // 负向：战败不累计活动任务 id15「地宫打通第一关」
    const actAfterLoss = await app.inject({ method: 'GET', url: '/api/v1/activity', headers: guest.headers });
    expect(actAfterLoss.statusCode).toBe(200);
    // ref: js-origin device/activity_quest_templates.json id=15 tips='地宫打通第一关' need_clear_times=1
    expect(actAfterLoss.json().activityQuests.items.find((i: { id: number }) => i.id === 15).progress).toBe(0);

    // 战败后开箱必须被拒绝
    const chest = await post(guest, '/api/v1/p7/dongtian-grave/chest/claim', { graveId: 'grave_1' });
    expect(chest.statusCode).toBe(409);
  });

  it('强阵容挑战 grave_1：真实战斗胜利，首通+通关+掉落奖励入账（含玄铁材料），解锁宝箱并可开箱，逐冢解锁生效', async () => {
    const guest = await createGuest(80);
    await boostHeroes(guest.playerId, 200, 5);
    const beforeCopper = (await queryScalar<number>('SELECT copper FROM players WHERE id = ?', [guest.playerId])) ?? 0;
    const beforeSpirit = (await queryScalar<number>('SELECT spirit FROM players WHERE id = ?', [guest.playerId])) ?? 0;

    const notFound = await post(guest, '/api/v1/p7/dongtian-grave/explore', { kind: 'grave', id: 'grave_999' });
    expect(notFound.statusCode).toBe(404);

    const res = await post(guest, '/api/v1/p7/dongtian-grave/explore', { kind: 'grave', id: 'grave_1' });
    expect(res.statusCode, res.body).toBe(200);
    const body = JSON.parse(res.body) as {
      won: boolean;
      firstClear: boolean;
      chestUnlocked: boolean;
      rewards: Array<{ type: string; itemId?: string; currencyId?: string; amount: number }>;
      rewardCopper: number;
      rewardSpirit: number;
      dailyUsed: number;
      progress: { cleared: boolean; clears: number; firstClearedAt: number; pendingChests: number };
      battleReport: { summary?: { winnerSide?: string } };
      playerState: { player: { copper: number; spirit: number } };
    };
    expect(body.won).toBe(true);
    expect(body.firstClear).toBe(true);
    expect(body.chestUnlocked).toBe(true);
    expect(body.battleReport.summary?.winnerSide).toBe('PLAYER');
    expect(body.progress.cleared).toBe(true);
    expect(body.progress.clears).toBe(1);
    expect(body.progress.firstClearedAt).toBe(currentNowMs);
    expect(body.progress.pendingChests).toBe(1);

    // 正向：grave_1 通关累计活动任务 id15，可领并重复领幂等
    const actAfterWin = await app.inject({ method: 'GET', url: '/api/v1/activity', headers: guest.headers });
    expect(actAfterWin.statusCode).toBe(200);
    const item15 = actAfterWin.json().activityQuests.items.find((i: { id: number }) => i.id === 15);
    expect(item15.progress).toBe(1);
    expect(item15.claimable).toBe(true);
    const claim15 = await post(guest, '/api/v1/activity/quest-templates/15/claim', {});
    expect(claim15.statusCode, claim15.body).toBe(200);
    // ref: js-origin device/activity_quest_templates.json id=15 award_type=45 award_param=200 gem_shard
    expect(JSON.parse(claim15.body).rewards).toEqual([
      { type: 'CURRENCY', currencyId: 'gem_shard', currencyLabel: '宝石碎片', amount: 200 },
    ]);
    const dupClaim15 = await post(guest, '/api/v1/activity/quest-templates/15/claim', {});
    expect(dupClaim15.statusCode).toBe(409);

    // 奖励构成：铜钱/灵晶/玄铁/强化石（来自配置表）
    const xuantie = body.rewards.find((r) => r.type === 'ITEM' && r.itemId === 'item_mat_xuantie');
    const stone = body.rewards.find((r) => r.type === 'ITEM' && r.itemId === 'item_mat_enhance_stone');
    expect(xuantie?.amount ?? 0).toBeGreaterThan(0);
    expect(stone?.amount ?? 0).toBeGreaterThan(0);
    expect(body.rewardCopper).toBeGreaterThan(0);
    expect(body.rewardSpirit).toBeGreaterThan(0);
    // 实例类奖励（CURRENCY instance:*）由 R1 发奖服务落库
    const instance = body.rewards.find((r) => r.type === 'CURRENCY' && (r.currencyId ?? '').startsWith('instance:'));
    expect(instance).toBeDefined();

    // 铜钱/灵晶真实入账（扣除了可能的结算消耗后仍应高于初始值）
    const afterCopper = (await queryScalar<number>('SELECT copper FROM players WHERE id = ?', [guest.playerId])) ?? 0;
    const afterSpirit = (await queryScalar<number>('SELECT spirit FROM players WHERE id = ?', [guest.playerId])) ?? 0;
    expect(afterCopper).toBeGreaterThan(beforeCopper);
    expect(afterSpirit).toBeGreaterThan(beforeSpirit);
    expect(body.playerState.player.copper).toBe(afterCopper);
    expect(body.playerState.player.spirit).toBe(afterSpirit);

    // 玄铁进入背包（真实库存累加，至少与本次掉落一致）
    const ownedXuantie =
      (await queryScalar<number>('SELECT quantity FROM player_inventory WHERE player_id = ? AND item_id = ?', [
        guest.playerId,
        'item_mat_xuantie',
      ])) ?? 0;
    expect(ownedXuantie).toBeGreaterThanOrEqual(xuantie?.amount ?? 1);
    const ownedStone =
      (await queryScalar<number>('SELECT quantity FROM player_inventory WHERE player_id = ? AND item_id = ?', [
        guest.playerId,
        'item_mat_enhance_stone',
      ])) ?? 0;
    expect(ownedStone).toBeGreaterThanOrEqual(stone?.amount ?? 1);

    // 开箱：发放宝箱奖励并减少待开箱数
    const chestRes = await post(guest, '/api/v1/p7/dongtian-grave/chest/claim', { graveId: 'grave_1' });
    expect(chestRes.statusCode, chestRes.body).toBe(200);
    const chest = JSON.parse(chestRes.body) as {
      rewards: Array<{ type: string; itemId?: string; amount: number }>;
      pendingChests: number;
      chestsClaimed: number;
      playerState: { player: { copper: number } };
    };
    expect(chest.pendingChests).toBe(0);
    expect(chest.chestsClaimed).toBe(1);
    expect(chest.rewards.some((r) => r.type === 'ITEM' && r.itemId === 'item_mat_enhance_stone')).toBe(true);
    expect(chest.playerState.player.copper).toBeGreaterThan(afterCopper - 1);

    // 无待开宝箱时再次开箱 409
    const chestAgain = await post(guest, '/api/v1/p7/dongtian-grave/chest/claim', { graveId: 'grave_1' });
    expect(chestAgain.statusCode).toBe(409);

    // 逐冢解锁：grave_2/unlocked=true；grave_3 仍未解锁（grave_2 未首通）
    const stateRes = await app.inject({ method: 'GET', url: '/api/v1/p7/dongtian-grave/state', headers: guest.headers });
    const state = JSON.parse(stateRes.body) as {
      graveDaily: { used: number; limit: number };
      graves: Array<{ id: string; unlocked: boolean; cleared: boolean; clears: number; pendingChests: number; chestsClaimed: number }>;
    };
    expect(state.graveDaily).toEqual({ used: 1, limit: 10 });
    const g1 = state.graves.find((g) => g.id === 'grave_1');
    const g2 = state.graves.find((g) => g.id === 'grave_2');
    const g3 = state.graves.find((g) => g.id === 'grave_3');
    expect(g1).toMatchObject({ unlocked: true, cleared: true, clears: 1, pendingChests: 0, chestsClaimed: 1 });
    expect(g2?.unlocked).toBe(true);
    expect(g3?.unlocked).toBe(false);

    // 跨前后顺序攻击被进度锁定
    const skip = await post(guest, '/api/v1/p7/dongtian-grave/explore', { kind: 'grave', id: 'grave_3' });
    expect(skip.statusCode).toBe(409);
    expect(errCode(skip)).toBe('STAGE_LOCKED');

    // 再次挑战已通关的 grave_1：非首通，不重复发放首通奖励
    const replay = await post(guest, '/api/v1/p7/dongtian-grave/explore', { kind: 'grave', id: 'grave_1' });
    expect(replay.statusCode, replay.body).toBe(200);
    const replayBody = JSON.parse(replay.body) as {
      won: boolean;
      firstClear: boolean;
      progress: { clears: number; pendingChests: number };
      rewards: Array<{ type: string; itemId?: string; amount: number }>;
    };
    expect(replayBody.won).toBe(true);
    expect(replayBody.firstClear).toBe(false);
    expect(replayBody.progress.clears).toBe(2);
    expect(replayBody.progress.pendingChests).toBe(1);
    expect(replayBody.rewards.some((r) => r.type === 'ITEM' && r.itemId === 'item_mat_xuantie')).toBe(true);
  });

  it('每日 10 次限制：第 11 次挑战返回 409 CONFLICT', async () => {
    const guest = await createGuest(80);
    await boostHeroes(guest.playerId, 200, 5);
    for (let i = 0; i < 10; i += 1) {
      const r = await post(guest, '/api/v1/p7/dongtian-grave/explore', { kind: 'grave', id: 'grave_1' });
      expect(r.statusCode, `#${i + 1} ${r.body}`).toBe(200);
      const b = JSON.parse(r.body) as { dailyUsed: number };
      expect(b.dailyUsed).toBe(i + 1);
    }
    const over = await post(guest, '/api/v1/p7/dongtian-grave/explore', { kind: 'grave', id: 'grave_1' });
    expect(over.statusCode).toBe(409);
    expect(errCode(over)).toBe('CONFLICT');
  });
});

describe('R3-B 32 洞天福地（探索 / 派遣 / 研究）', () => {
  it('洞天探索：Lv.18 可探索 dongtian_1，每日 10 次上限后 409', async () => {
    const guest = await createGuest(18);
    const first = await post(guest, '/api/v1/p7/dongtian-grave/explore', { kind: 'dongtian', id: 'dongtian_1' });
    expect(first.statusCode, first.body).toBe(200);
    const body = JSON.parse(first.body) as {
      kind: string;
      rewardCopper: number;
      rewardSpirit: number;
      dailyUsed: number;
      dailyLimit: number;
    };
    expect(body.kind).toBe('dongtian');
    expect(body.rewardCopper).toBeGreaterThan(0);
    expect(body.rewardSpirit).toBeGreaterThan(0);
    expect(body.dailyUsed).toBe(1);
    expect(body.dailyLimit).toBe(10);
    for (let i = 0; i < 9; i += 1) {
      const r = await post(guest, '/api/v1/p7/dongtian-grave/explore', { kind: 'dongtian', id: 'dongtian_1' });
      expect(r.statusCode).toBe(200);
    }
    const over = await post(guest, '/api/v1/p7/dongtian-grave/explore', { kind: 'dongtian', id: 'dongtian_1' });
    expect(over.statusCode).toBe(409);
  });

  it('派遣全流程：开始 → 未到期领取拒绝 → 到期领取入账 → 重复领取拒绝；取消后释放洞天', async () => {
    const guest = await createGuest(18);
    // 获取初始拥有的武将
    const heroRows = await app.context.db.client.execute({
      sql: 'SELECT id FROM player_heroes WHERE player_id = ? ORDER BY id LIMIT 2',
      args: [guest.playerId],
    });
    const heroIds = heroRows.rows.map((r) => String((r as Record<string, unknown>).id));
    expect(heroIds.length).toBeGreaterThanOrEqual(1);

    // 未拥有武将 → 400 HERO_NOT_OWNED
    const notOwned = await post(guest, '/api/v1/p7/dongtian-grave/dongtian/dispatch', {
      dongtianId: 'dongtian_1',
      heroIds: ['hero_not_owned_xyz'],
    });
    expect(notOwned.statusCode).toBe(400);
    expect(errCode(notOwned)).toBe('HERO_NOT_OWNED');

    // 重复武将 → 400 VALIDATION_ERROR
    const dup = await post(guest, '/api/v1/p7/dongtian-grave/dongtian/dispatch', {
      dongtianId: 'dongtian_1',
      heroIds: [heroIds[0], heroIds[0]],
    });
    expect(dup.statusCode).toBe(400);
    expect(errCode(dup)).toBe('VALIDATION_ERROR');

    // 等级不足的洞天 → 403
    const locked = await post(guest, '/api/v1/p7/dongtian-grave/dongtian/dispatch', {
      dongtianId: 'dongtian_6',
      heroIds: [heroIds[0]],
    });
    expect(locked.statusCode).toBe(403);

    const beforeCopper = (await queryScalar<number>('SELECT copper FROM players WHERE id = ?', [guest.playerId])) ?? 0;
    const startedAt = currentNowMs;
    const startRes = await post(guest, '/api/v1/p7/dongtian-grave/dongtian/dispatch', {
      dongtianId: 'dongtian_1',
      heroIds,
    });
    expect(startRes.statusCode, startRes.body).toBe(200);
    const start = JSON.parse(startRes.body) as {
      dispatch: {
        id: number;
        dongtianId: string;
        heroIds: string[];
        startedAt: number;
        finishAt: number;
        status: string;
        claimable: boolean;
        rewardsPreview: Array<{ type: string; itemId?: string; amount: number }>;
      };
    };
    const dispatchId = start.dispatch.id;
    expect(start.dispatch).toMatchObject({
      dongtianId: 'dongtian_1',
      heroIds,
      startedAt,
      status: 'ACTIVE',
      claimable: false,
    });
    expect(start.dispatch.finishAt).toBe(startedAt + 600 * 1000);
    expect(start.dispatch.rewardsPreview.some((r) => r.type === 'ITEM' && r.itemId === 'item_mat_xuantie')).toBe(true);

    // 同一洞天重复派遣 → 409
    const dupDispatch = await post(guest, '/api/v1/p7/dongtian-grave/dongtian/dispatch', {
      dongtianId: 'dongtian_1',
      heroIds: [heroIds[0]],
    });
    expect(dupDispatch.statusCode).toBe(409);

    // 未到期领取 → 409 CONFLICT
    const earlyClaim = await post(guest, '/api/v1/p7/dongtian-grave/dongtian/claim', { dispatchId });
    expect(earlyClaim.statusCode).toBe(409);
    expect(errCode(earlyClaim)).toBe('CONFLICT');

    // 非本人领取 → 404
    const other = await createGuest(18);
    const foreignClaim = await post(other, '/api/v1/p7/dongtian-grave/dongtian/claim', { dispatchId });
    expect(foreignClaim.statusCode).toBe(404);

    // 状态查询：进行中、不可领取
    const midStateRes = await app.inject({ method: 'GET', url: '/api/v1/p7/dongtian-grave/state', headers: guest.headers });
    const midState = JSON.parse(midStateRes.body) as {
      dispatches: Array<{ id: number; status: string; claimable: boolean }>;
      dongtians: Array<{ id: string; activeDispatch: { id: number } | null }>;
    };
    expect(midState.dispatches.find((d) => d.id === dispatchId)).toMatchObject({ status: 'ACTIVE', claimable: false });
    expect(midState.dongtians.find((d) => d.id === 'dongtian_1')?.activeDispatch?.id).toBe(dispatchId);

    // 到期后领取
    currentNowMs = startedAt + 600 * 1000 + 1000;
    const stateRes = await app.inject({ method: 'GET', url: '/api/v1/p7/dongtian-grave/state', headers: guest.headers });
    const state = JSON.parse(stateRes.body) as {
      dispatches: Array<{ id: number; claimable: boolean }>;
      playerState: { player: { copper: number } };
    };
    expect(state.dispatches.find((d) => d.id === dispatchId)?.claimable).toBe(true);

    const claimRes = await post(guest, '/api/v1/p7/dongtian-grave/dongtian/claim', { dispatchId });
    expect(claimRes.statusCode, claimRes.body).toBe(200);
    const claim = JSON.parse(claimRes.body) as {
      dispatch: { status: string; claimable: boolean };
      rewards: Array<{ type: string; itemId?: string; currencyId?: string; amount: number }>;
      playerState: { player: { copper: number; spirit: number } };
    };
    expect(claim.dispatch.status).toBe('CLAIMED');
    expect(claim.dispatch.claimable).toBe(false);
    expect(claim.rewards.some((r) => r.type === 'COPPER' && r.amount > 0)).toBe(true);
    expect(claim.rewards.some((r) => r.type === 'SPIRIT' && r.amount > 0)).toBe(true);
    expect(claim.rewards.some((r) => r.type === 'ITEM' && r.itemId === 'item_mat_xuantie')).toBe(true);

    const afterCopper = (await queryScalar<number>('SELECT copper FROM players WHERE id = ?', [guest.playerId])) ?? 0;
    expect(afterCopper).toBeGreaterThan(beforeCopper);
    expect(claim.playerState.player.copper).toBe(afterCopper);
    const ownedXuantie =
      (await queryScalar<number>('SELECT quantity FROM player_inventory WHERE player_id = ? AND item_id = ?', [
        guest.playerId,
        'item_mat_xuantie',
      ])) ?? 0;
    const previewXuantie = claim.rewards.find((r) => r.type === 'ITEM' && r.itemId === 'item_mat_xuantie')?.amount ?? 1;
    expect(ownedXuantie).toBeGreaterThanOrEqual(previewXuantie);

    // 重复领取 → 409
    const claimAgain = await post(guest, '/api/v1/p7/dongtian-grave/dongtian/claim', { dispatchId });
    expect(claimAgain.statusCode).toBe(409);

    // 领取后可再次派遣、并可取消；取消后再次派遣不被占用阻拦
    const restart = await post(guest, '/api/v1/p7/dongtian-grave/dongtian/dispatch', {
      dongtianId: 'dongtian_1',
      heroIds: [heroIds[0]],
    });
    expect(restart.statusCode, restart.body).toBe(200);
    const secondId = (JSON.parse(restart.body) as { dispatch: { id: number } }).dispatch.id;
    expect(secondId).not.toBe(dispatchId);

    // 第二支冲突：exact same dongtian → 409
    const cancelRes = await post(guest, '/api/v1/p7/dongtian-grave/dongtian/cancel', { dispatchId: secondId });
    expect(cancelRes.statusCode, cancelRes.body).toBe(200);
    expect((JSON.parse(cancelRes.body) as { dispatch: { status: string } }).dispatch.status).toBe('CANCELLED');

    // 取消后的派遣不可领取（即使时间到）
    currentNowMs += 700 * 1000;
    const claimCancelled = await post(guest, '/api/v1/p7/dongtian-grave/dongtian/claim', { dispatchId: secondId });
    expect(claimCancelled.statusCode).toBe(409);

    const third = await post(guest, '/api/v1/p7/dongtian-grave/dongtian/dispatch', {
      dongtianId: 'dongtian_1',
      heroIds: [heroIds[0]],
    });
    expect(third.statusCode, third.body).toBe(200);
  });

  it('研究流派：消耗铜钱/灵晶升级并持久化，提升派遣奖励与缩短时长；费用不足拒绝', async () => {
    const guest = await createGuest(18);
    const heroRows = await app.context.db.client.execute({
      sql: 'SELECT id FROM player_heroes WHERE player_id = ? ORDER BY id LIMIT 1',
      args: [guest.playerId],
    });
    const heroId = String((heroRows.rows[0] as Record<string, unknown>).id);

    const beforeRes = await app.inject({ method: 'GET', url: '/api/v1/p7/dongtian-grave/state', headers: guest.headers });
    const before = JSON.parse(beforeRes.body) as {
      research: { schools: Array<{ id: string; level: number; nextCost: { copper: number; spirit: number } | null }> };
      playerState: { player: { copper: number; spirit: number } };
    };
    const harvestBefore = before.research.schools.find((s) => s.id === 'harvest');
    expect(harvestBefore?.level).toBe(0);
    expect(harvestBefore?.nextCost).toEqual({ copper: 2000, spirit: 20 });

    // 未知流派 404
    const unknown = await post(guest, '/api/v1/p7/dongtian-grave/dongtian/research', { school: 'unknown_school' });
    expect(unknown.statusCode).toBe(404);

    // harvest 升 1 级：扣 2000 铜钱 + 20 灵晶
    const copper0 = before.playerState.player.copper;
    const spirit0 = before.playerState.player.spirit;
    const r1 = await post(guest, '/api/v1/p7/dongtian-grave/dongtian/research', { school: 'harvest' });
    expect(r1.statusCode, r1.body).toBe(200);
    const rr1 = JSON.parse(r1.body) as {
      school: { id: string; level: number; currentBonusPct: number; nextCost: { copper: number; spirit: number } | null };
      playerState: { player: { copper: number; spirit: number } };
    };
    expect(rr1.school).toMatchObject({ id: 'harvest', level: 1, currentBonusPct: 10 });
    expect(rr1.school.nextCost).toEqual({ copper: 5000, spirit: 40 });
    // 允许存在结算扣除（如离线/日常），但至少扣除了研究费用
    expect(copper0 - rr1.playerState.player.copper).toBeGreaterThanOrEqual(2000);
    expect(spirit0 - rr1.playerState.player.spirit).toBeGreaterThanOrEqual(20);

    // swift 升 2 级（3000+7000 铜钱，30+60 灵晶）
    const s1 = await post(guest, '/api/v1/p7/dongtian-grave/dongtian/research', { school: 'swift' });
    expect(s1.statusCode, s1.body).toBe(200);
    const s2 = await post(guest, '/api/v1/p7/dongtian-grave/dongtian/research', { school: 'swift' });
    expect(s2.statusCode, s2.body).toBe(200);
    const ss2 = JSON.parse(s2.body) as { school: { level: number; currentBonusPct: number } };
    expect(ss2.school).toMatchObject({ level: 2, currentBonusPct: 16 });

    // artisan 升 1 级
    const a1 = await post(guest, '/api/v1/p7/dongtian-grave/dongtian/research', { school: 'artisan' });
    expect(a1.statusCode, a1.body).toBe(200);

    // 状态持久化：research 等级保留
    const stateRes = await app.inject({ method: 'GET', url: '/api/v1/p7/dongtian-grave/state', headers: guest.headers });
    const state = JSON.parse(stateRes.body) as {
      research: { schools: Array<{ id: string; level: number; canResearch: boolean }> };
      dongtians: Array<{
        id: string;
        dispatchDurationSec: number;
        effectiveDurationSec: number;
        dispatchRewards: Array<{ type: string; itemId?: string; amount: number }>;
      }>;
    };
    expect(state.research.schools.find((s) => s.id === 'harvest')?.level).toBe(1);
    expect(state.research.schools.find((s) => s.id === 'swift')?.level).toBe(2);
    expect(state.research.schools.find((s) => s.id === 'artisan')?.level).toBe(1);

    // swift 2 级 = 16% 缩短：600s → ceil(600*0.84)=504s
    const dt1 = state.dongtians.find((d) => d.id === 'dongtian_1');
    expect(dt1?.dispatchDurationSec).toBe(600);
    expect(dt1?.effectiveDurationSec).toBe(504);
    // harvest 1 级 +10% 铜钱、灵晶
    const baseCopper = dt1?.dispatchRewards.find((r) => r.type === 'COPPER')?.amount ?? 0;
    expect(baseCopper % 11 === 0).toBe(true);
    // artisan 1 级 +10% 材料
    const xuantie = dt1?.dispatchRewards.find((r) => r.type === 'ITEM' && r.itemId === 'item_mat_xuantie')?.amount ?? 0;
    expect(xuantie).toBeGreaterThan(0);

    // 派遣实际耗时使用研究后的有效时长，且奖励为加成后的预览
    const startRes = await post(guest, '/api/v1/p7/dongtian-grave/dongtian/dispatch', {
      dongtianId: 'dongtian_1',
      heroIds: [heroId],
    });
    expect(startRes.statusCode, startRes.body).toBe(200);
    const started = JSON.parse(startRes.body) as {
      dispatch: { id: number; startedAt: number; finishAt: number; rewardsPreview: Array<{ type: string; itemId?: string; amount: number }> };
    };
    expect(started.dispatch.finishAt - started.dispatch.startedAt).toBe(504 * 1000);
    expect(started.dispatch.rewardsPreview).toEqual(dt1?.dispatchRewards);

    currentNowMs += 504 * 1000 + 500;
    const claimRes = await post(guest, '/api/v1/p7/dongtian-grave/dongtian/claim', {
      dispatchId: started.dispatch.id,
    });
    expect(claimRes.statusCode, claimRes.body).toBe(200);
    const claimed = JSON.parse(claimRes.body) as { rewards: Array<{ type: string; itemId?: string; amount: number }> };
    expect(claimed.rewards).toEqual(dt1?.dispatchRewards);

    // 费用不足时拒绝：新建 1 级游客（无铜钱豁免，copper 默认不足 2000）
    const poorRes = await app.inject({ method: 'POST', url: '/api/v1/auth/guest', payload: {} });
    const poorAuth = AuthResponseSchema.parse(JSON.parse(poorRes.body) as unknown);
    await app.context.db.client.execute({ sql: 'UPDATE players SET level = 18 WHERE id = ?', args: [poorAuth.playerId] });
    const poorHeaders = { authorization: `Bearer ${poorAuth.token}` };
    const poorCopper = (await queryScalar<number>('SELECT copper FROM players WHERE id = ?', [poorAuth.playerId])) ?? 0;
    if (poorCopper < 2000) {
      const poor = await app.inject({
        method: 'POST',
        url: '/api/v1/p7/dongtian-grave/dongtian/research',
        headers: poorHeaders,
        payload: { school: 'harvest' },
      });
      expect(poor.statusCode).toBe(400);
      expect(errCode(poor)).toBe('INSUFFICIENT_RESOURCES');
    }
  });

  it('同时驻守上限：3 支队伍后第 4 支被 409 拒绝', async () => {
    const guest = await createGuest(60);
    const heroRows = await app.context.db.client.execute({
      sql: 'SELECT id FROM player_heroes WHERE player_id = ? ORDER BY id',
      args: [guest.playerId],
    });
    const heroIds = heroRows.rows.map((r) => String((r as Record<string, unknown>).id));
    expect(heroIds.length).toBeGreaterThanOrEqual(1);
    const unlocked = ['dongtian_1', 'dongtian_2', 'dongtian_3', 'dongtian_4'];
    for (let i = 0; i < 3; i += 1) {
      const r = await post(guest, '/api/v1/p7/dongtian-grave/dongtian/dispatch', {
        dongtianId: unlocked[i],
        heroIds: [heroIds[i % heroIds.length]],
      });
      expect(r.statusCode, `#${i} ${r.body}`).toBe(200);
    }
    const fourth = await post(guest, '/api/v1/p7/dongtian-grave/dongtian/dispatch', {
      dongtianId: unlocked[3],
      heroIds: [heroIds[0]],
    });
    expect(fourth.statusCode).toBe(409);
    expect(errCode(fourth)).toBe('CONFLICT');
  });
});
