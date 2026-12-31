import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { FastifyInstance } from 'fastify';
import {
  AuthResponseSchema,
  Wp13NationFameDrawResponseSchema,
  Wp13NationFameStartResponseSchema,
  Wp13NationFameStateResponseSchema,
  arenaSeasonKey,
} from '@js/shared';
import { buildApp } from '../app.js';

const TEST_JWT_SECRET = 'wp13-nation-fame-e2e-secret-0123456789abcdef';
const NOW = Date.UTC(2026, 11, 22, 8, 0, 0);
const SEASON_KEY = arenaSeasonKey(NOW);
let app: FastifyInstance;
let tempDir: string;
let currentSeed = 0;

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

async function createGuest(level = 30): Promise<Guest> {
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

async function setNationResources(guest: Guest, patch: { contribution?: number; reputation?: number }): Promise<void> {
  const contribution = patch.contribution ?? 0;
  const reputation = patch.reputation ?? 0;
  await app.context.db.client.execute({
    sql: `INSERT INTO p9_wp13_nation_participants
          (player_id, season_key, contribution, reputation, wins, losses, updated_at)
          VALUES (?, ?, ?, ?, 0, 0, ?)
          ON CONFLICT (player_id, season_key) DO UPDATE SET
            contribution = excluded.contribution,
            reputation = excluded.reputation,
            updated_at = excluded.updated_at`,
    args: [guest.playerId, SEASON_KEY, contribution, reputation, NOW],
  });
}

async function goldOf(guest: Guest): Promise<number> {
  const res = await app.inject({ method: 'GET', url: '/api/v1/player/state', headers: guest.headers });
  expect(res.statusCode).toBe(200);
  return (JSON.parse(res.body) as { player: { gold: number } }).player.gold;
}

async function fameState(guest: Guest) {
  return parse(
    Wp13NationFameStateResponseSchema,
    await app.inject({ method: 'GET', url: '/api/v1/wp13/nation/fame/state', headers: guest.headers }),
  );
}

async function startFame(guest: Guest, chestId: number) {
  return app.inject({
    method: 'POST',
    url: '/api/v1/wp13/nation/fame/start',
    headers: guest.headers,
    payload: { chestId },
  });
}

async function drawFame(guest: Guest, removecards: number[], n: number) {
  return app.inject({
    method: 'POST',
    url: '/api/v1/wp13/nation/fame/draw',
    headers: guest.headers,
    payload: { removecards, n },
  });
}

beforeAll(async () => {
  tempDir = await mkdtemp(path.join(tmpdir(), 'js-wp13-fame-e2e-'));
  currentSeed = 0;
  app = await buildApp({
    logger: false,
    databaseUrl: `file:${path.join(tempDir, 'wp13-fame.db')}`,
    jwtSecret: TEST_JWT_SECRET,
    now: () => NOW,
    seedGenerator: () => currentSeed,
    authRateLimit: false,
    gmAccount: false,
    redisUrl: null,
  });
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

describe('WP13 国家荣耀抽卡（FameHallUI）E2E', () => {
  it('状态接口返回 7 档宝箱、解锁条件与可见奖池（isvisible 过滤）', async () => {
    const guest = await createGuest();
    await setNationResources(guest, { contribution: 0, reputation: 0 });
    const state = await fameState(guest);
    // ref: data/tables/seed/wp13-guild-nation.json nation_rank_chests 7 行（id1 cost=1000 desc=20914 isopen=true 无 require_rank）
    expect(state.chests).toHaveLength(7);
    const chest1 = state.chests.find((chest) => chest.id === 1);
    expect(chest1).toMatchObject({ id: 1, cost: 1000, requireRank: 0, desc: 20914, isOpen: true, unlocked: true });
    // ref: FameHallUI.cs:254-272 idchest==chest && isvisible → chest1 可见池仅 id 1,2,4,5（权重 10,10,10,2）
    expect(chest1?.items.map((item) => item.id)).toEqual([1, 2, 4, 5]);
    expect(chest1?.items.map((item) => item.weight)).toEqual([10, 10, 10, 2]);
    const item1 = chest1?.items.find((item) => item.id === 1);
    expect(item1).toMatchObject({
      idChest: 1, param0: 235, param1: 1, treasureType: 0, fragment: 1, fragmentMax: 10,
      isWhole: false, isSpecial: true, isVisible: true, quality: 4, fragmentNum: 0, finished: false,
    });
    const item4 = chest1?.items.find((item) => item.id === 4);
    expect(item4).toMatchObject({ treasureType: 19, param1: 1000, isWhole: true, weight: 10, quality: 4 });
    const item5 = chest1?.items.find((item) => item.id === 5);
    expect(item5).toMatchObject({ treasureType: 51, param1: 2, isWhole: true, weight: 2, quality: 4 });
    // ref: nation_rank_chests id=2 require_rank=50000 cost=1500 → 军衔 0 时未解锁
    const chest2 = state.chests.find((chest) => chest.id === 2);
    expect(chest2).toMatchObject({ cost: 1500, requireRank: 50000, isOpen: true, unlocked: false });
    expect(chest2?.items.map((item) => item.id)).toEqual([21, 22, 23, 24, 25]);
    // ref: nation_fame_remove_costs id1..9 cost=5,15,30,60,100,150,200,250,300
    const costOf = (count: number) => state.removeCosts.find((entry) => entry.count === count)?.cost;
    expect([1, 2, 3, 4, 5, 6, 7, 8, 9].map(costOf)).toEqual([5, 15, 30, 60, 100, 150, 200, 250, 300]);
    expect(state).toMatchObject({ reputation: 0, contribution: 0, gold: 50000, session: null, fragments: [] });
    expect(state.dateKey).toBe('2026-12-22');
    expect(state.seasonKey).toBe(SEASON_KEY);
  });

  it('战功不足/军衔不足拒绝开局，达标扣战功并生成 9 槽，重复开局拒绝', async () => {
    currentSeed = 0;
    const guest = await createGuest();
    await setNationResources(guest, { contribution: 0, reputation: 0 });
    // ref: FameHallUI.cs:663-666,1170 战功不足 texts#20975；nation_rank_chests id=1 cost=1000
    const noContribution = await startFame(guest, 1);
    expect(noContribution.statusCode).toBe(400);
    expect(noContribution.body).toContain('战功');
    await setNationResources(guest, { contribution: 999, reputation: 0 });
    expect((await startFame(guest, 1)).statusCode).toBe(400);
    await setNationResources(guest, { contribution: 1000, reputation: 0 });
    const started = parse(Wp13NationFameStartResponseSchema, await startFame(guest, 1));
    expect(started.chestId).toBe(1);
    expect(started.cost).toBe(1000);
    // ref: FameHallUI.cs:1161 扣 nation_contribution -= cost（1000 - 1000 = 0）
    expect(started.contribution).toBe(0);
    expect(started.gold).toBe(50000);
    // ref: FameHallUI.cs:1295-1362 候选卡池 9 槽，全部来自 chest1 可见池
    expect(started.items).toHaveLength(9);
    expect(started.items.map((item) => item.slot)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9]);
    expect(started.items.every((item) => [1, 2, 4, 5].includes(item.itemId))).toBe(true);
    // seed=0 → roll=0 → 命中首项 id=1（碎片 param0=235 fragment=1 fragment_max=10）
    expect(started.items.every((item) => item.itemId === 1 && item.isWhole === false)).toBe(true);
    const again = await startFame(guest, 1);
    expect(again.statusCode).toBe(409);
    const state = await fameState(guest);
    expect(state.session?.chestId).toBe(1);
    expect(state.session?.cards).toHaveLength(9);
    expect(state.contribution).toBe(0);
    const dbRow = await app.context.db.client.execute({
      sql: 'SELECT contribution FROM p9_wp13_nation_participants WHERE player_id = ? AND season_key = ?',
      args: [guest.playerId, SEASON_KEY],
    });
    expect(Number(dbRow.rows[0]?.contribution)).toBe(0);
  });

  it('弃牌抽卡按 nation_fame_remove_costs 扣金币并写消费账本，碎片累加与整卡发放正确', async () => {
    currentSeed = 0;
    const guest = await createGuest();
    await setNationResources(guest, { contribution: 1000, reputation: 0 });
    parse(Wp13NationFameStartResponseSchema, await startFame(guest, 1));
    // 反向：重复槽位 / 越界 / 抽中槽位与弃牌重叠 → 400
    expect((await drawFame(guest, [1, 1], 2)).statusCode).toBe(400);
    expect((await drawFame(guest, [10], 1)).statusCode).toBe(400);
    expect((await drawFame(guest, [], 10)).statusCode).toBe(400);
    expect((await drawFame(guest, [1], 1)).statusCode).toBe(400);
    // ref: FameHallUI.cs:694-712,988-995 只有弃满 9 张才允许 n=-1 全弃重抽
    expect((await drawFame(guest, [], -1)).statusCode).toBe(400);
    expect((await drawFame(guest, [1, 2, 3, 4, 5, 6, 7, 8], -1)).statusCode).toBe(400);
    expect(await goldOf(guest)).toBe(50000);
    // ref: nation_fame_remove_costs id=5 cost=100；弃 5 张 [1..5]，抽槽 6 → 命中首项碎片 id=1
    // 抽卡阶段把种子改为 0.7（若重新 roll 会命中 id4 整卡），证明服务端发放的是开局候选槽位 6 的卡。
    currentSeed = Math.floor(0.7 * 4294967296);
    const drawn = parse(Wp13NationFameDrawResponseSchema, await drawFame(guest, [1, 2, 3, 4, 5], 6));
    expect(drawn.slot).toBe(6);
    expect(drawn.itemId).toBe(1);
    expect(drawn.goldCost).toBe(100);
    expect(drawn.isWhole).toBe(false);
    // ref: FameHallUI.cs:1208-1225 fragment_max=10 → fragmentNum 0+1=1 未满
    expect(drawn.fragment).toEqual({ itemId: 1, fragmentNum: 1, fragmentMax: 10, finished: false });
    expect(drawn.reward).toBeNull();
    expect(drawn.gold).toBe(49900);
    expect(drawn.contribution).toBe(0);
    expect(drawn.playerState.player.gold).toBe(49900);
    expect(await goldOf(guest)).toBe(49900);
    const ledger = await app.context.db.client.execute({
      sql: `SELECT amount, spend_kind, product_kind, product_ref_id FROM player_consume_ledger
            WHERE player_id = ? ORDER BY created_at`,
      args: [guest.playerId],
    });
    expect(ledger.rows).toHaveLength(1);
    expect(Number(ledger.rows[0]?.amount)).toBe(100);
    expect(String(ledger.rows[0]?.spend_kind)).toBe('gold');
    expect(String(ledger.rows[0]?.product_kind)).toBe('wp13_nation_fame_remove');
    expect(String(ledger.rows[0]?.product_ref_id)).toBe('chest_1');
    // 幂等：同一局再次抽卡 → 409，且不重复扣金币
    const repeat = await drawFame(guest, [], 1);
    expect(repeat.statusCode).toBe(409);
    expect(await goldOf(guest)).toBe(49900);
    const state = await fameState(guest);
    expect(state.session).toBeNull();
    expect(state.fragments).toEqual([{ itemId: 1, fragmentNum: 1, fragmentMax: 10, finished: false }]);
    // 再开一局并预置碎片 9：抽中同碎片后满 10 置 finished=true，且不弃牌不扣金币
    await setNationResources(guest, { contribution: 1000, reputation: 0 });
    currentSeed = 0;
    parse(Wp13NationFameStartResponseSchema, await startFame(guest, 1));
    await app.context.db.client.execute({
      sql: `UPDATE p9_wp13_nation_fame_fragments SET fragment_num = 9
            WHERE player_id = ? AND season_key = ? AND item_id = 1`,
      args: [guest.playerId, SEASON_KEY],
    });
    const finished = parse(Wp13NationFameDrawResponseSchema, await drawFame(guest, [], 1));
    expect(finished.slot).toBe(1);
    expect(finished.goldCost).toBe(0);
    expect(finished.fragment).toEqual({ itemId: 1, fragmentNum: 10, fragmentMax: 10, finished: true });
    expect(finished.gold).toBe(49900);
    const finishedState = await fameState(guest);
    expect(finishedState.fragments).toEqual([{ itemId: 1, fragmentNum: 10, fragmentMax: 10, finished: true }]);
  });

  it('全弃 9 张以 n=-1 重抽扣 300 金币并随机挑中候选槽位（不再重 roll 奖池）', async () => {
    currentSeed = 0;
    const guest = await createGuest();
    await setNationResources(guest, { contribution: 1000, reputation: 0 });
    parse(Wp13NationFameStartResponseSchema, await startFame(guest, 1));
    // roll≈1 → 选第 9 槽；开局候选全为 id=1 碎片，若重 roll 奖池会命中 id=5 整卡（type51）
    currentSeed = 4294967295;
    const drawn = parse(
      Wp13NationFameDrawResponseSchema,
      await drawFame(guest, [1, 2, 3, 4, 5, 6, 7, 8, 9], -1),
    );
    // ref: nation_fame_remove_costs id=9 cost=300；FameHallUI.cs:988-995,1201-1226
    expect(drawn.slot).toBe(9);
    expect(drawn.itemId).toBe(1);
    expect(drawn.isWhole).toBe(false);
    expect(drawn.goldCost).toBe(300);
    expect(drawn.gold).toBe(49700);
    expect(drawn.fragment).toEqual({ itemId: 1, fragmentNum: 1, fragmentMax: 10, finished: false });
    const ledger = await app.context.db.client.execute({
      sql: `SELECT amount, product_kind FROM player_consume_ledger WHERE player_id = ?`,
      args: [guest.playerId],
    });
    expect(ledger.rows).toHaveLength(1);
    expect(Number(ledger.rows[0]?.amount)).toBe(300);
    expect(String(ledger.rows[0]?.product_kind)).toBe('wp13_nation_fame_remove');
  });

  it('整卡 type19 军衔值入账、type51 黑龙珠入账，整卡标记 finished', async () => {
    const guest = await createGuest();
    // roll=0.7 → 落在 id4 区间 [20,30)/32 → id4（type19 param1=1000）
    currentSeed = Math.floor(0.7 * 4294967296);
    await setNationResources(guest, { contribution: 1000, reputation: 0 });
    const startA = parse(Wp13NationFameStartResponseSchema, await startFame(guest, 1));
    expect(startA.items.every((item) => item.itemId === 4)).toBe(true);
    const drawA = parse(Wp13NationFameDrawResponseSchema, await drawFame(guest, [], 1));
    expect(drawA.isWhole).toBe(true);
    expect(drawA.itemId).toBe(4);
    expect(drawA.goldCost).toBe(0);
    expect(drawA.fragment).toBeNull();
    // ref: FameHallUI.cs:1201-1214 整卡入 nationrankitems；packages/shared/src/formulas/wp12-content.ts:122 type19 → CURRENCY nation_reputation
    expect(drawA.reward).toEqual({ type: 'CURRENCY', currencyId: 'nation_reputation', currencyLabel: '军衔值', amount: 1000 });
    expect(drawA.gold).toBe(50000);
    const stateA = await fameState(guest);
    expect(stateA.reputation).toBe(1000);
    expect(stateA.fragments).toEqual([{ itemId: 4, fragmentNum: 1, fragmentMax: 1, finished: true }]);
    // roll≈1 → 落在 id5 区间 [30,32)/32 → id5（type51 param1=2）
    currentSeed = 4294967295;
    await setNationResources(guest, { contribution: 1000, reputation: 1000 });
    const startB = parse(Wp13NationFameStartResponseSchema, await startFame(guest, 1));
    expect(startB.items.every((item) => item.itemId === 5)).toBe(true);
    const drawB = parse(Wp13NationFameDrawResponseSchema, await drawFame(guest, [], 2));
    expect(drawB.isWhole).toBe(true);
    expect(drawB.itemId).toBe(5);
    // ref: wp12-content.ts:154 type51 → CURRENCY fruit4（黑龙珠）param1=2
    expect(drawB.reward).toEqual({ type: 'CURRENCY', currencyId: 'fruit4', currencyLabel: '黑龙珠', amount: 2 });
    expect(drawB.gold).toBe(50000);
  });

  it('军衔门槛：chest2 需 50000 军衔，未达标拒绝、达标可开局；不存在的宝箱 404', async () => {
    currentSeed = 0;
    const guest = await createGuest();
    await setNationResources(guest, { contribution: 1500, reputation: 0 });
    // ref: nation_rank_chests id=2 require_rank=50000 → 军衔不足拒绝
    const locked = await startFame(guest, 2);
    expect(locked.statusCode).toBe(400);
    expect(locked.body).toContain('军衔');
    expect((await startFame(guest, 999)).statusCode).toBe(404);
    await setNationResources(guest, { contribution: 1500, reputation: 50000 });
    const started = parse(Wp13NationFameStartResponseSchema, await startFame(guest, 2));
    expect(started.chestId).toBe(2);
    expect(started.cost).toBe(1500);
    expect(started.contribution).toBe(0);
    expect(started.items).toHaveLength(9);
    // chest2 可见池 id 21,22,23,24,25；seed=0 → 命中首项 21
    expect(started.items.every((item) => [21, 22, 23, 24, 25].includes(item.itemId))).toBe(true);
    expect(started.items.every((item) => item.itemId === 21)).toBe(true);
  });

  it('碎片集齐时按原版下发武将整卡（param0→hero_gen_235），已满后再次抽到不重复发奖', async () => {
    currentSeed = 0;
    const guest = await createGuest();
    await setNationResources(guest, { contribution: 1000, reputation: 0 });
    parse(Wp13NationFameStartResponseSchema, await startFame(guest, 1));
    // 预置 item1（碎片 id=1, param0=235, fragment_max=10）碎片 9，抽中槽位 1 即集齐
    await app.context.db.client.execute({
      sql: `INSERT INTO p9_wp13_nation_fame_fragments
              (player_id, season_key, item_id, fragment_num, fragment_max, finished, updated_at)
            VALUES (?, ?, 1, 9, 10, 0, ?)
            ON CONFLICT (player_id, season_key, item_id) DO UPDATE SET
              fragment_num = 9, fragment_max = 10, finished = 0, updated_at = excluded.updated_at`,
      args: [guest.playerId, SEASON_KEY, NOW],
    });
    const completed = parse(Wp13NationFameDrawResponseSchema, await drawFame(guest, [], 1));
    expect(completed.fragment).toEqual({ itemId: 1, fragmentNum: 10, fragmentMax: 10, finished: true });
    // ref: nation_rank_chest_items id=1 {idtreasure_type 缺省=0(将领), param0:235, fragment:1, fragment_max:10}
    // ref: FameHallUI.cs:1201-1226,1257-1283 集齐时服务端下发 bonus 整卡（type0 → ShowSPGet_General(param0)）
    expect(completed.reward).toMatchObject({
      type: 'CURRENCY',
      currencyId: 'hero:hero_gen_235',
      currencyLabel: '淳于琼',
      amount: 1,
    });
    const heroRows = await app.context.db.client.execute({
      sql: `SELECT template_id FROM player_heroes WHERE player_id = ? AND template_id = 'hero_gen_235'`,
      args: [guest.playerId],
    });
    expect(heroRows.rows).toHaveLength(1);
    // 再开一局并再次抽中同一张已集齐碎片：finished 保持 true，但不重复发放武将
    await setNationResources(guest, { contribution: 1000, reputation: 0 });
    parse(Wp13NationFameStartResponseSchema, await startFame(guest, 1));
    const repeat = parse(Wp13NationFameDrawResponseSchema, await drawFame(guest, [], 1));
    expect(repeat.fragment).toEqual({ itemId: 1, fragmentNum: 10, fragmentMax: 10, finished: true });
    expect(repeat.reward).toBeNull();
    const heroRowsAfter = await app.context.db.client.execute({
      sql: `SELECT COUNT(*) AS count FROM player_heroes
            WHERE player_id = ? AND template_id = 'hero_gen_235'`,
      args: [guest.playerId],
    });
    expect(Number(heroRowsAfter.rows[0]?.count)).toBe(1);
  });

  it('法宝碎片集齐发放原版法宝实例（type36 param0=30 → 六韬）', async () => {
    const guest = await createGuest();
    // chest2 可见池 weight：id21/22/23 各 7、id24 10、id25 2（合计 33）；roll=15/33 命中 id23（type36 碎片 param0=30）
    currentSeed = Math.floor((15 / 33) * 4294967296);
    await setNationResources(guest, { contribution: 1500, reputation: 50000 });
    const started = parse(Wp13NationFameStartResponseSchema, await startFame(guest, 2));
    expect(started.items.every((item) => item.itemId === 23)).toBe(true);
    await app.context.db.client.execute({
      sql: `INSERT INTO p9_wp13_nation_fame_fragments
              (player_id, season_key, item_id, fragment_num, fragment_max, finished, updated_at)
            VALUES (?, ?, 23, 9, 10, 0, ?)
            ON CONFLICT (player_id, season_key, item_id) DO UPDATE SET
              fragment_num = 9, fragment_max = 10, finished = 0, updated_at = excluded.updated_at`,
      args: [guest.playerId, SEASON_KEY, NOW],
    });
    currentSeed = 0;
    const completed = parse(Wp13NationFameDrawResponseSchema, await drawFame(guest, [], 1));
    expect(completed.fragment).toEqual({ itemId: 23, fragmentNum: 10, fragmentMax: 10, finished: true });
    // ref: FameHallUI.cs:1257-1268 type36 → ShowSPGet_Artifact(param0)；artifact_forge_infos idartifact_template=30 → 六韬
    expect(completed.reward).toEqual({
      type: 'CURRENCY',
      currencyId: 'wp10_artifact:30',
      currencyLabel: '六韬',
      amount: 1,
    });
  });

  it('GET 状态为无锁只读投影：不开写事务、不建 participant、不迁移旧社交军衔与 player_reputation', async () => {
    const guest = await createGuest();
    await app.context.db.client.execute({
      sql: `INSERT INTO p9_wp14b_social_profiles
              (player_id, reputation, last_online_at, created_at, updated_at)
            VALUES (?, 700, ?, ?, ?)`,
      args: [guest.playerId, NOW, NOW, NOW],
    });
    const txSpy = vi.spyOn(app.context.db, 'withTransaction');
    const state = await fameState(guest);
    expect(state.reputation).toBe(700);
    expect(state.contribution).toBe(0);
    expect(txSpy).not.toHaveBeenCalled();
    txSpy.mockRestore();
    const countOf = async (table: string) => {
      const res = await app.context.db.client.execute({
        sql: `SELECT COUNT(*) AS c FROM ${table} WHERE player_id = ?`,
        args: [guest.playerId],
      });
      return Number((res.rows[0] as Record<string, unknown> | undefined)?.c);
    };
    expect(await countOf('p9_wp13_nation_participants')).toBe(0);
    expect(await countOf('player_reputation')).toBe(0);
    const legacy = await app.context.db.client.execute({
      sql: 'SELECT reputation FROM p9_wp14b_social_profiles WHERE player_id = ?',
      args: [guest.playerId],
    });
    expect(Number((legacy.rows[0] as Record<string, unknown> | undefined)?.reputation)).toBe(700);
  });

  it('整卡路径校验历史 finished：已完成条目重复命中不重复发放法宝实例，首次命中正常发放', async () => {
    const craftWholeArtifactSession = async (guest: Guest) => {
      const slots = [{
        slot: 1, itemId: 999, quality: 4, isWhole: true, param0: 30, param1: 1,
        treasureType: 36, fragment: 0, fragmentMax: 0,
      }];
      await app.context.db.client.execute({
        sql: `UPDATE p9_wp13_nation_fame_sessions SET slots_json = ?
              WHERE player_id = ? AND season_key = ? AND status = 'active'`,
        args: [JSON.stringify(slots), guest.playerId, SEASON_KEY],
      });
    };
    const artifactCount = async (guest: Guest) => {
      const res = await app.context.db.client.execute({
        sql: 'SELECT COUNT(*) AS c FROM p9_wp10_player_artifacts WHERE player_id = ? AND template_id = 30',
        args: [guest.playerId],
      });
      return Number((res.rows[0] as Record<string, unknown> | undefined)?.c);
    };

    // 已完成的相同整卡条目（finished=1）再次命中：跳过 grantNationFameCompletedItem，不新增法宝实例。
    const doneGuest = await createGuest();
    currentSeed = 0;
    await setNationResources(doneGuest, { contribution: 1000, reputation: 0 });
    parse(Wp13NationFameStartResponseSchema, await startFame(doneGuest, 1));
    await craftWholeArtifactSession(doneGuest);
    await app.context.db.client.execute({
      sql: `INSERT INTO p9_wp13_nation_fame_fragments
              (player_id, season_key, item_id, fragment_num, fragment_max, finished, updated_at)
            VALUES (?, ?, 999, 1, 1, 1, ?)`,
      args: [doneGuest.playerId, SEASON_KEY, NOW],
    });
    const repeated = parse(Wp13NationFameDrawResponseSchema, await drawFame(doneGuest, [], 1));
    expect(repeated.isWhole).toBe(true);
    expect(repeated.reward).toBeNull();
    expect(await artifactCount(doneGuest)).toBe(0);

    // 首次命中（无历史记录）仍正常发放六韬实例。
    const freshGuest = await createGuest();
    currentSeed = 0;
    await setNationResources(freshGuest, { contribution: 1000, reputation: 0 });
    parse(Wp13NationFameStartResponseSchema, await startFame(freshGuest, 1));
    await craftWholeArtifactSession(freshGuest);
    const first = parse(Wp13NationFameDrawResponseSchema, await drawFame(freshGuest, [], 1));
    expect(first.isWhole).toBe(true);
    expect(first.reward).toEqual({
      type: 'CURRENCY',
      currencyId: 'wp10_artifact:30',
      currencyLabel: '六韬',
      amount: 1,
    });
    expect(await artifactCount(freshGuest)).toBe(1);
  });

  it('并发开局只成功一次，失败方不扣战功', async () => {
    currentSeed = 0;
    const guest = await createGuest();
    await setNationResources(guest, { contribution: 1000, reputation: 0 });
    const [first, second] = await Promise.all([startFame(guest, 1), startFame(guest, 1)]);
    const codes = [first.statusCode, second.statusCode].sort((a, b) => a - b);
    expect(codes).toEqual([200, 409]);
    const dbRow = await app.context.db.client.execute({
      sql: 'SELECT contribution FROM p9_wp13_nation_participants WHERE player_id = ? AND season_key = ?',
      args: [guest.playerId, SEASON_KEY],
    });
    expect(Number(dbRow.rows[0]?.contribution)).toBe(0);
    const sessions = await app.context.db.client.execute({
      sql: "SELECT id FROM p9_wp13_nation_fame_sessions WHERE player_id = ? AND season_key = ? AND status = 'active'",
      args: [guest.playerId, SEASON_KEY],
    });
    expect(sessions.rows).toHaveLength(1);
  });
});
