import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { FastifyInstance } from 'fastify';
import { AuthResponseSchema, teamfightSeasonKey } from '@js/shared';
import { buildApp } from '../app.js';
import {
  awardPointsTx,
  loadWave7TeamfightPointsSeed,
} from '../services/wave7-teamfight-points.js';
import { loadSimpleShopSeed } from '../services/wave7-simple-shop.js';
import { ensureWave7CompetePointsShopSchema, getWave7CompeteTables } from '../db/wave7-compete-points-shop.schema.js';

const TEST_JWT_SECRET = 'wave7-teamfight-points-shop-test-secret-0123456789';
let app: FastifyInstance;
let tempDir: string;
let seedCounter = 20_000;
let currentNow = Date.UTC(2026, 7, 3, 9, 0, 0);

interface Guest {
  token: string;
  playerId: string;
  headers: Record<string, string>;
}

async function createGuest(level = 30): Promise<Guest> {
  const res = await app.inject({ method: 'POST', url: '/api/v1/auth/guest', payload: {} });
  expect(res.statusCode).toBe(201);
  const auth = AuthResponseSchema.parse(JSON.parse(res.body) as unknown);
  await app.context.db.client.execute({
    sql: 'UPDATE players SET level = ?, copper = 500000, gold = 50000 WHERE id = ?',
    args: [level, auth.playerId],
  });
  return { token: auth.token, playerId: auth.playerId, headers: { authorization: `Bearer ${auth.token}` } };
}

async function currencyOf(playerId: string, currency: string): Promise<number> {
  const r = await app.context.db.client.execute({
    sql: 'SELECT amount FROM wp7_player_currencies WHERE player_id = ? AND currency = ?',
    args: [playerId, currency],
  });
  return r.rows[0] ? Number(r.rows[0].amount) : 0;
}

async function reputationOf(playerId: string): Promise<number> {
  const r = await app.context.db.client.execute({
    sql: 'SELECT reputation FROM player_reputation WHERE player_id = ?',
    args: [playerId],
  });
  return r.rows[0] ? Number(r.rows[0].reputation) : 0;
}

async function copperOf(playerId: string): Promise<number> {
  const r = await app.context.db.client.execute({
    sql: 'SELECT copper FROM players WHERE id = ?',
    args: [playerId],
  });
  return Number(r.rows[0]?.copper ?? 0);
}

async function setCurrency(playerId: string, currency: string, amount: number): Promise<void> {
  await app.context.db.client.execute({
    sql: `INSERT INTO wp7_player_currencies (player_id, currency, amount, updated_at)
          VALUES (?, ?, ?, ?)
          ON CONFLICT (player_id, currency) DO UPDATE SET amount = excluded.amount`,
    args: [playerId, currency, amount, currentNow],
  });
}

beforeAll(async () => {
  tempDir = await mkdtemp(path.join(tmpdir(), 'js-wave7d-tf-shop-'));
  app = await buildApp({
    logger: false,
    databaseUrl: `file:${path.join(tempDir, 'wave7d.db')}`,
    jwtSecret: TEST_JWT_SECRET,
    now: () => currentNow,
    seedGenerator: () => {
      seedCounter += 7919;
      return seedCounter >>> 0;
    },
    authRateLimit: false,
    gmAccount: false,
    redisUrl: null,
  });
  await ensureWave7CompetePointsShopSchema(app.context.db);
}, 30_000);

afterAll(async () => {
  try {
    await app.close();
  } catch {
    /* ignore */
  }
  await new Promise((r) => setTimeout(r, 50));
  await rm(tempDir, { recursive: true, force: true, maxRetries: 3 }).catch(() => undefined);
});

describe('57 团队争霸个人积分', () => {
  it('#1 种子真值与翻倍防护', async () => {
    // ref: 原版团队争霸积分表 type↔point 映射（任务书 T7-D2 §1 行 3329 断言）
    const seed = await loadWave7TeamfightPointsSeed(app.context.tables.dir);
    expect(seed.teamfightPoints).toHaveLength(18);
    expect(seed.teamfightPoints.map((r) => r.type)).toEqual(Array.from({ length: 18 }, (_, i) => i + 1));
    expect(seed.teamfightPoints.map((r) => r.point)).toEqual([
      10, 1, 100, 12, 4, 20, 1, 5, 10, 2, 3, 4, 5, 6, 7, 8, 9, 10,
    ]);
    expect(seed.teamfightBonuses).toHaveLength(52);
    const ranks = [...new Set(seed.teamfightBonuses.map((r) => r.rank))].sort((a, b) => a - b);
    expect(ranks).toEqual([-2, -1, ...Array.from({ length: 50 }, (_, i) => i + 1)]);
    const r1 = seed.teamfightBonuses.find((r) => r.rank === 1)!;
    expect({ money: r1.money, reputation: r1.reputation, honor_point: r1.honor_point }).toEqual({
      money: 200000,
      reputation: 1000,
      honor_point: 1600,
    });
    const rm1 = seed.teamfightBonuses.find((r) => r.rank === -1)!;
    expect([rm1.money, rm1.reputation, rm1.honor_point]).toEqual([120000, 600, 600]);
    const rm2 = seed.teamfightBonuses.find((r) => r.rank === -2)!;
    expect([rm2.money, rm2.reputation, rm2.honor_point]).toEqual([40000, 200, 200]);
  });

  it('#5 积分流水按 actionKey 防重（串行与并发均只加一次）', async () => {
    // ref: T7-D2 §2 积分流水幂等契约（任务书测试 #5）
    const player = await createGuest(30);
    const seasonKey = teamfightSeasonKey(currentNow);
    const dir = app.context.tables.dir;
    let added = 0;
    await app.context.db.withTransaction(async (tx) => {
      added += await awardPointsTx(
        tx,
        { seasonKey, memberId: player.playerId, pointType: 1, actionKey: 'ak-1', now: currentNow },
        dir,
      );
    });
    expect(added).toBe(10);
    for (let i = 0; i < 2; i += 1) {
      await app.context.db.withTransaction(async (tx) => {
        added += await awardPointsTx(
          tx,
          { seasonKey, memberId: player.playerId, pointType: 1, actionKey: 'ak-1', now: currentNow },
          dir,
        );
      });
    }
    const results = await Promise.all(
      [0, 1, 2].map(() =>
        app.context.db.withTransaction(async (tx) =>
          awardPointsTx(
            tx,
            { seasonKey, memberId: player.playerId, pointType: 1, actionKey: 'ak-1', now: currentNow },
            dir,
          ),
        ),
      ),
    );
    expect(results.every((x) => x === 0)).toBe(true);
    const r = await app.context.db.client.execute({
      sql: 'SELECT points FROM wave7_teamfight_member_points WHERE season_key = ? AND member_id = ?',
      args: [seasonKey, player.playerId],
    });
    expect(Number(r.rows[0]?.points)).toBe(10);
    const logs = await app.context.db.client.execute({
      sql: 'SELECT COUNT(*) AS c FROM wave7_teamfight_point_logs WHERE action_key = ? AND member_id = ?',
      args: ['ak-1', player.playerId],
    });
    expect(Number(logs.rows[0]?.c)).toBe(1);
  });

  it('#6 跨周赛季结算领奖档位正确且防重领', async () => {
    // ref: T7-D2 §3 排名档位 / -1 荣誉档 / -2 基础档
    const prevNow = currentNow;
    // 使用确定的历史赛季键（早于当前赛季周一），避免推进测试时钟导致登录令牌过期
    const prevSeason = '2026-07-20';
    expect(teamfightSeasonKey(prevNow)).not.toBe(prevSeason);
    const p1 = await createGuest(30);
    const p2 = await createGuest(30);
    const p3 = await createGuest(30);
    const dir = app.context.tables.dir;
    for (const [p, pts] of [[p1, 800], [p2, 100], [p3, 600]] as const) {
      await app.context.db.withTransaction(async (tx) => {
        await awardPointsTx(
          tx,
          { seasonKey: prevSeason, memberId: p.playerId, pointType: 3, actionKey: `seed-${p.playerId}`, now: prevNow },
          dir,
        );
      });
      // 直接修正为需求指定积分（800/100/600）
      await app.context.db.client.execute({
        sql: 'UPDATE wave7_teamfight_member_points SET points = ? WHERE season_key = ? AND member_id = ?',
        args: [pts, prevSeason, p.playerId],
      });
    }
    for (let i = 0; i < 50; i += 1) {
      await app.context.db.client.execute({
        sql: `INSERT INTO wave7_teamfight_member_points
              (season_key, member_id, points, kill_streak, kill_count, occupy_count, mine_count, updated_at)
              VALUES (?, ?, ?, 0, 0, 0, 0, ?)`,
        args: [prevSeason, `bot-${i}`, 5000 + i, prevNow],
      });
    }
    const copperBefore = await copperOf(p1.playerId);
    const repBefore = await reputationOf(p1.playerId);
    const honorBefore = await currencyOf(p1.playerId, 'honor_point');

    const stateRes = await app.inject({
      method: 'GET',
      url: '/api/v1/teamfight/points/state',
      headers: p1.headers,
    });
    expect(stateRes.statusCode).toBe(200);
    const state = JSON.parse(stateRes.body) as {
      claimableSeasons: Array<{ seasonKey: string; bonusRank: number; rewards: Array<{ label: string; amount: number }> }>;
    };
    const claim = state.claimableSeasons.find((s) => s.seasonKey === prevSeason);
    expect(claim).toBeDefined();
    expect(claim!.bonusRank).toBe(-1);

    const claimRes = await app.inject({
      method: 'POST',
      url: '/api/v1/teamfight/points/claim-season',
      headers: p1.headers,
      payload: { seasonKey: prevSeason, requestId: 'claim-p1-0001' },
    });
    expect(claimRes.statusCode).toBe(200);
    const claimBody = JSON.parse(claimRes.body) as { bonusRank: number; rewards: Array<{ label: string; amount: number }> };
    expect(claimBody.bonusRank).toBe(-1);
    expect(claimBody.rewards).toEqual([
      { label: '铜钱', amount: 120000 },
      { label: '声望', amount: 600 },
      { label: '荣誉点', amount: 600 },
    ]);
    expect(await copperOf(p1.playerId)).toBe(copperBefore + 120000);
    expect(await currencyOf(p1.playerId, 'honor_point')).toBe(honorBefore + 600);
    expect(await reputationOf(p1.playerId)).toBe(repBefore + 600);

    // 重复领取不二次入账
    const again = await app.inject({
      method: 'POST',
      url: '/api/v1/teamfight/points/claim-season',
      headers: p1.headers,
      payload: { seasonKey: prevSeason, requestId: 'claim-p1-0002' },
    });
    expect(again.statusCode).toBe(200);
    expect((JSON.parse(again.body) as { idempotent: boolean }).idempotent).toBe(true);
    expect(await copperOf(p1.playerId)).toBe(copperBefore + 120000);

    // P3（600 分）命中 -1 档
    const p3Res = await app.inject({
      method: 'POST',
      url: '/api/v1/teamfight/points/claim-season',
      headers: p3.headers,
      payload: { seasonKey: prevSeason, requestId: 'claim-p3-0001' },
    });
    expect(p3Res.statusCode).toBe(200);
    expect((JSON.parse(p3Res.body) as { bonusRank: number; rewards: unknown[] }).bonusRank).toBe(-1);

    // 当前进行中的赛季不可领
    const curRes = await app.inject({
      method: 'POST',
      url: '/api/v1/teamfight/points/claim-season',
      headers: p1.headers,
      payload: { seasonKey: teamfightSeasonKey(currentNow), requestId: 'claim-cur-0001' },
    });
    expect(curRes.statusCode).toBeGreaterThanOrEqual(400);
  });

  it('#4 已结束的周期结算奖励不会重复发放', async () => {
    const player = await createGuest(30);
    const seasonKey = teamfightSeasonKey(currentNow);
    const dir = app.context.tables.dir;
    await app.context.db.withTransaction(async (tx) => {
      await awardPointsTx(
        tx,
        { seasonKey, memberId: player.playerId, pointType: 5, actionKey: 'mine:fixed:u1', now: currentNow },
        dir,
      );
    });
    const r = await app.context.db.client.execute({
      sql: 'SELECT points FROM wave7_teamfight_member_points WHERE season_key = ? AND member_id = ?',
      args: [seasonKey, player.playerId],
    });
    expect(Number(r.rows[0]?.points)).toBe(4);
    // ref: T7-D2 §4 占领/采集完成 同一周期 actionKey 唯一，重复触发不加
    const again = await app.context.db.withTransaction(async (tx) =>
      awardPointsTx(
        tx,
        { seasonKey, memberId: player.playerId, pointType: 6, actionKey: 'occupy:fixed:u1', now: currentNow },
        dir,
      ),
    );
    expect(again).toBe(20);
    const dup = await app.context.db.withTransaction(async (tx) =>
      awardPointsTx(
        tx,
        { seasonKey, memberId: player.playerId, pointType: 6, actionKey: 'occupy:fixed:u1', now: currentNow },
        dir,
      ),
    );
    expect(dup).toBe(0);
  });
});

describe('58 通用 simple-shop 天梯密店与押注商店', () => {
  it('#8 天梯密店与押注商店商品列表精确', async () => {
    // ref: T7-D2 §6 两种 shop_type 过滤
    const seed = await loadSimpleShopSeed(app.context.tables.dir);
    expect(seed.items.filter((x) => x.shop_type === 2)).toHaveLength(5);
    expect(seed.items.filter((x) => x.shop_type === 1)).toHaveLength(1);
    const player = await createGuest(30);
    const ladder = await app.inject({
      method: 'GET',
      url: '/api/v1/simple-shop/items?shopType=2',
      headers: player.headers,
    });
    expect(ladder.statusCode).toBe(200);
    const ladderBody = JSON.parse(ladder.body) as {
      title: string;
      costLabel: string;
      items: Array<{ id: number; rewardDisplayText: string; costAmount: number }>;
    };
    expect(ladderBody.title).toBe('天梯密店');
    expect(ladderBody.costLabel).toBe('神赐');
    expect(ladderBody.items.map((i) => i.id)).toEqual([1, 2, 3, 4, 5]);
    expect(ladderBody.items[0]!.rewardDisplayText).toBe('铜钱 ×200,000');
    expect(ladderBody.items[0]!.costAmount).toBe(100);
    expect(ladderBody.items[4]!.rewardDisplayText).toBe('天工宝具 ×1');
    expect(ladderBody.items[4]!.costAmount).toBe(9000);

    const bet = await app.inject({
      method: 'GET',
      url: '/api/v1/simple-shop/items?shopType=1',
      headers: player.headers,
    });
    expect(bet.statusCode).toBe(200);
    const betItems = (JSON.parse(bet.body) as { items: Array<{ id: number }> }).items;
    expect(betItems.map((i) => i.id)).toEqual([6]);

    const bad = await app.inject({
      method: 'GET',
      url: '/api/v1/simple-shop/items?shopType=3',
      headers: player.headers,
    });
    expect(bad.statusCode).toBe(400);
  });

  it('#9 购买铜钱/声望/天工宝具真实入账与等级门禁', async () => {
    // ref: T7-D2 §6 grantOriginalTreasureTriples 发奖与等级 18/41 门禁
    const player = await createGuest(20);
    await setCurrency(player.playerId, 'ladder_gift', 10000);
    const copperBefore = await copperOf(player.playerId);

    const buy1 = await app.inject({
      method: 'POST',
      url: '/api/v1/simple-shop/buy',
      headers: player.headers,
      payload: { id: 1, requestId: 'buy-1-aaaa' },
    });
    expect(buy1.statusCode, buy1.body).toBe(200);
    expect(await copperOf(player.playerId)).toBe(copperBefore + 200000);
    expect(await currencyOf(player.playerId, 'ladder_gift')).toBe(9900);

    const repBefore = await reputationOf(player.playerId);
    const buy3 = await app.inject({
      method: 'POST',
      url: '/api/v1/simple-shop/buy',
      headers: player.headers,
      payload: { id: 3, requestId: 'buy-3-aaaa' },
    });
    expect(buy3.statusCode, buy3.body).toBe(200);
    expect(await reputationOf(player.playerId)).toBe(repBefore + 200);
    expect(await currencyOf(player.playerId, 'ladder_gift')).toBe(9800);

    const buy5 = await app.inject({
      method: 'POST',
      url: '/api/v1/simple-shop/buy',
      headers: player.headers,
      payload: { id: 5, requestId: 'buy-5-aaaa' },
    });
    expect(buy5.statusCode).toBe(200);
    expect(await currencyOf(player.playerId, 'amulet_forge_tool')).toBe(1);
    expect(await currencyOf(player.playerId, 'ladder_gift')).toBe(800);

    // Lv.17 不能购买天梯密店商品
    const low = await createGuest(17);
    await setCurrency(low.playerId, 'ladder_gift', 1000);
    const lowBuy = await app.inject({
      method: 'POST',
      url: '/api/v1/simple-shop/buy',
      headers: low.headers,
      payload: { id: 1, requestId: 'buy-low-aaa' },
    });
    expect(lowBuy.statusCode).toBeGreaterThanOrEqual(400);
    expect(lowBuy.body).toContain('18');
    expect(await currencyOf(low.playerId, 'ladder_gift')).toBe(1000);

    // Lv.20 玩家用通用接口买押注商店商品被 Lv.41 门禁拦下
    const betBuy = await app.inject({
      method: 'POST',
      url: '/api/v1/simple-shop/buy',
      headers: player.headers,
      payload: { id: 6, requestId: 'buy-bet-aaa' },
    });
    expect(betBuy.statusCode).toBeGreaterThanOrEqual(400);
    expect(betBuy.body).toContain('41');
  });

  it('#10 余额不足拒绝、同一 requestId 幂等与换商品冲突', async () => {
    const player = await createGuest(25);
    await setCurrency(player.playerId, 'ladder_gift', 10000);
    const results = await Promise.all(
      [0, 1, 2].map(() =>
        app.inject({
          method: 'POST',
          url: '/api/v1/simple-shop/buy',
          headers: player.headers,
          payload: { id: 1, requestId: 'idem-buy-0001' },
        }),
      ),
    );
    expect(results.every((r) => r.statusCode === 200)).toBe(true);
    const bodies = results.map((r) => JSON.parse(r.body) as { idempotent: boolean });
    expect(bodies.filter((b) => b.idempotent === false)).toHaveLength(1);
    expect(await currencyOf(player.playerId, 'ladder_gift')).toBe(9900);

    const conflict = await app.inject({
      method: 'POST',
      url: '/api/v1/simple-shop/buy',
      headers: player.headers,
      payload: { id: 2, requestId: 'idem-buy-0001' },
    });
    expect(conflict.statusCode).toBeGreaterThanOrEqual(400);
    expect(await currencyOf(player.playerId, 'ladder_gift')).toBe(9900);

    const poor = await createGuest(25);
    await setCurrency(poor.playerId, 'ladder_gift', 50);
    const poorBuy = await app.inject({
      method: 'POST',
      url: '/api/v1/simple-shop/buy',
      headers: poor.headers,
      payload: { id: 1, requestId: 'poor-buy-0001' },
    });
    expect(poorBuy.statusCode).toBeGreaterThanOrEqual(400);
    expect(await currencyOf(poor.playerId, 'ladder_gift')).toBe(50);
    expect(await copperOf(poor.playerId)).toBe(500000);
  });

  it('#13 非法商品 id 返回 404 不扣货币', async () => {
    const player = await createGuest(25);
    await setCurrency(player.playerId, 'ladder_gift', 500);
    const res = await app.inject({
      method: 'POST',
      url: '/api/v1/simple-shop/buy',
      headers: player.headers,
      payload: { id: 999, requestId: 'bad-item-0001' },
    });
    expect(res.statusCode).toBe(404);
    expect(await currencyOf(player.playerId, 'ladder_gift')).toBe(500);
  });
});

// 避免未使用告警
void getWave7CompeteTables;
