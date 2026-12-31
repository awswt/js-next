/**
 * Wave R6B T6B-5 服务端权威集成测试（真实 Fastify + 临时 SQLite）：
 * - 地宫（皇陵探宝）12 条原版协议：load / load-campaign / battle(3D 战报) / buy-times / auto /
 *   surrender / open chest / refresh chest / super chest / event chest / disenchant / loot-all；
 * - 洞天派遣元宝加速与派遣期间随机突发事件（额外宝箱 / 守卫战 / 无事件，确定性种子）。
 */
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AuthResponseSchema, createSeededRng } from '@js/shared';
import { buildApp } from '../app.js';

const TEST_JWT_SECRET = 'p7-grave-ops-r6b-test-secret-0123456789';

let app: FastifyInstance;
let tempDir: string;
let currentNowMs = Date.UTC(2026, 11, 21, 8, 0, 0);
let seedCursor = 900000;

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

beforeAll(async () => {
  tempDir = await mkdtemp(path.join(tmpdir(), 'js-p7-grave-ops-'));
  app = await buildApp({
    logger: false,
    databaseUrl: `file:${path.join(tempDir, 'p7-grave-ops.db')}`,
    jwtSecret: TEST_JWT_SECRET,
    seedGenerator: () => {
      seedCursor += 1;
      return seedCursor;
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

interface Session {
  playerId: string;
  headers: Record<string, string>;
}

interface RewardLike {
  type: string;
  amount: number;
  itemId?: string;
  currencyId?: string;
}

async function execSql(sql: string, args: unknown[]): Promise<void> {
  await app.context.db.client.execute({ sql, args: args as never[] });
}

async function queryRows<T>(sql: string, args: unknown[]): Promise<T[]> {
  const res = await app.context.db.client.execute({ sql, args: args as never[] });
  return res.rows as unknown as T[];
}

async function createGuest(level: number, gold = 100_000): Promise<Session> {
  const res = await app.inject({ method: 'POST', url: '/api/v1/auth/guest', payload: {} });
  expect(res.statusCode).toBe(201);
  const auth = AuthResponseSchema.parse(JSON.parse(res.body) as unknown);
  await execSql('UPDATE players SET level = ?, copper = ?, spirit = ?, gold = ? WHERE id = ?', [
    level,
    1_000_000,
    50_000,
    gold,
    auth.playerId,
  ]);
  return { playerId: auth.playerId, headers: { authorization: `Bearer ${auth.token}` } };
}

async function boostHeroes(playerId: string, level: number, star: number): Promise<void> {
  await execSql('UPDATE player_heroes SET level = ?, star = ? WHERE player_id = ?', [level, star, playerId]);
}

async function heroIdsOf(playerId: string): Promise<string[]> {
  const rows = await queryRows<{ id: string }>(
    'SELECT id FROM player_heroes WHERE player_id = ? ORDER BY id LIMIT 3',
    [playerId],
  );
  return rows.map((r) => r.id);
}

function post(session: Session, url: string, payload: unknown) {
  return app.inject({ method: 'POST', url, headers: session.headers, payload: payload as never });
}

function errCode(res: { body: string }): string | undefined {
  const body = JSON.parse(res.body) as { code?: string; error?: { code?: string } };
  return body.error?.code ?? body.code;
}

function findSeed(predicate: (roll: number) => boolean, start = 1): number {
  for (let seed = start; seed < start + 200_000; seed += 1) {
    if (predicate(createSeededRng(seed).next())) return seed;
  }
  throw new Error('no seed found');
}

const EXTRA_CHEST_SEED = findSeed((r) => r < 0.2);
const GUARD_BATTLE_SEED = findSeed((r) => r >= 0.2 && r < 0.4);
const NONE_EVENT_SEED = findSeed((r) => r >= 0.4);

/* -------------------------------------------------------------------------- */

describe('T6B-5 地宫 12 条原版协议', () => {
  it('0x341/0x342/0x34D：进入战役 → 顺序战斗（标准 battleReport）→ 投降 → 重进 → 通关解锁', async () => {
    const guest = await createGuest(200);
    await boostHeroes(guest.playerId, 200, 5);

    // 0x343 Load：初始状态（未进入战役，宝箱未生成）
    const load0 = await post(guest, '/api/v1/p7/dongtian-grave/grave/load', {});
    expect(load0.statusCode, load0.body).toBe(200);
    const s0 = JSON.parse(load0.body) as {
      buytimes: number;
      vipBuyCap: number;
      times: number;
      dailyUsed: number;
      dailyLimit: number;
      chests: number[];
      chestOpen: number;
      chestTimes: number;
      nextChestCost: number;
      superchestTimes: number;
      nextSuperChestCost: number;
      eventChestTimes: number;
      eventAvailable: boolean;
      eventOrigIds: number[];
      pocket: unknown[];
      pocketMax: number;
      nextBuytimesCost: number;
      campaign: unknown;
    };
    expect(s0).toMatchObject({
      buytimes: 0,
      vipBuyCap: 1,
      times: 10,
      dailyUsed: 0,
      dailyLimit: 10,
      chests: [0, 0, 0, 0, 0],
      chestOpen: 0,
      chestTimes: 0,
      nextChestCost: 5000,
      superchestTimes: 0,
      nextSuperChestCost: 50,
      eventChestTimes: 0,
      eventAvailable: true,
      pocket: [],
      pocketMax: 10,
      nextBuytimesCost: 400,
      campaign: null,
    });
    expect(s0.eventOrigIds).toEqual([21, 22, 23]);

    // 0x341 LoadCampaign：消耗 1 次今日次数并生成 5 格宝箱（1 青铜 / 2 白银 / 3 黄金）
    const lc = await post(guest, '/api/v1/p7/dongtian-grave/grave/load-campaign', { graveId: 'grave_1' });
    expect(lc.statusCode, lc.body).toBe(200);
    const campaign = JSON.parse(lc.body) as {
      graveId: string;
      finish: number;
      soldier: number;
      showBoss: boolean;
      reseted: boolean;
      troopCount: number;
      bossTroopId: number;
      chests: number[];
      times: number;
      buytimes: number;
      dailyUsed: number;
      dailyLimit: number;
      campaignId: number | null;
    };
    expect(campaign).toMatchObject({
      graveId: 'grave_1',
      finish: 0,
      soldier: 160000,
      showBoss: true,
      reseted: false,
      troopCount: 6,
      bossTroopId: 6,
      times: 9,
      buytimes: 0,
      dailyUsed: 1,
      dailyLimit: 10,
      campaignId: 162,
    });
    expect(campaign.chests).toHaveLength(5);
    for (const c of campaign.chests) expect([1, 2, 3]).toContain(c);

    // 0x342 Battle：必须按顺序挑战部队
    const wrongOrder = await post(guest, '/api/v1/p7/dongtian-grave/grave/battle', {
      graveId: 'grave_1',
      idtroop: 3,
    });
    expect(wrongOrder.statusCode).toBe(409);

    const b1 = await post(guest, '/api/v1/p7/dongtian-grave/grave/battle', {
      graveId: 'grave_1',
      idtroop: 1,
    });
    expect(b1.statusCode, b1.body).toBe(200);
    const battle1 = JSON.parse(b1.body) as {
      won: boolean;
      isBoss: boolean;
      cleared: boolean;
      endgrave: boolean;
      idtroop: number;
      rewards: RewardLike[];
      battleReport: {
        summary: { winnerSide: string };
        finalUnits: Array<{ id: string; side: string }>;
      };
      campaign: { finish: number; soldier: number; reseted: boolean; showBoss: boolean } | null;
      times: number;
    };
    expect(battle1.won).toBe(true);
    expect(battle1.isBoss).toBe(false);
    expect(battle1.cleared).toBe(false);
    expect(battle1.endgrave).toBe(false);
    expect(battle1.campaign).toMatchObject({ finish: 1, reseted: false, showBoss: true });
    // 标准 battleReport 结构（与战役/异兽同一 @js/shared simulateBattle 输出，可被客户端 3D 回放消费）
    expect(battle1.battleReport.summary.winnerSide).toBe('PLAYER');
    expect(Array.isArray(battle1.battleReport.finalUnits)).toBe(true);
    expect(battle1.battleReport.finalUnits.length).toBeGreaterThan(0);

    // 负向：未清完整座地宫（仅击败首支队伍）不累计活动任务 id15
    const actMid = await app.inject({ method: 'GET', url: '/api/v1/activity', headers: guest.headers });
    expect(actMid.statusCode).toBe(200);
    // ref: js-origin device/activity_quest_templates.json id=15 tips='地宫打通第一关' need_clear_times=1
    expect(actMid.json().activityQuests.items.find((i: { id: number }) => i.id === 15).progress).toBe(0);

    // 0x34D Surrender：放弃后同一战役不可继续战斗
    const sur = await post(guest, '/api/v1/p7/dongtian-grave/grave/surrender', { graveId: 'grave_1' });
    expect(sur.statusCode, sur.body).toBe(200);
    const surrender = JSON.parse(sur.body) as { reseted: boolean; campaign: { reseted: boolean } | null };
    expect(surrender.reseted).toBe(true);
    expect(surrender.campaign?.reseted).toBe(true);
    const afterSurrender = await post(guest, '/api/v1/p7/dongtian-grave/grave/battle', {
      graveId: 'grave_1',
      idtroop: 2,
    });
    expect(afterSurrender.statusCode).toBe(409);

    // 重新 load-campaign 重置 reseted/finish；战斗 2..6 直至通关
    const lc2 = await post(guest, '/api/v1/p7/dongtian-grave/grave/load-campaign', { graveId: 'grave_1' });
    expect(lc2.statusCode, lc2.body).toBe(200);
    const campaign2 = JSON.parse(lc2.body) as { reseted: boolean; finish: number; dailyUsed: number };
    expect(campaign2).toMatchObject({ reseted: false, finish: 0, dailyUsed: 2 });

    interface GraveBattleTestRes {
      won: boolean;
      cleared: boolean;
      endgrave: boolean;
      firstClear: boolean;
      isBoss: boolean;
      rewards: RewardLike[];
      campaign: unknown;
      battleReport: { summary: { winnerSide: string } };
    }
    let finalBattle: GraveBattleTestRes | null = null;
    for (let troop = 1; troop <= 6; troop += 1) {
      const res = await post(guest, '/api/v1/p7/dongtian-grave/grave/battle', {
        graveId: 'grave_1',
        idtroop: troop,
      });
      expect(res.statusCode, res.body).toBe(200);
      const parsed: GraveBattleTestRes = JSON.parse(res.body);
      expect(parsed.won).toBe(true);
      if (troop < 6) {
        expect(parsed.cleared).toBe(false);
        expect(parsed.endgrave).toBe(false);
        expect(parsed.battleReport.summary.winnerSide).toBe('PLAYER');
      } else {
        finalBattle = parsed;
      }
    }
    expect(finalBattle).not.toBeNull();
    expect(finalBattle).toMatchObject({ won: true, cleared: true, endgrave: true, firstClear: true, isBoss: true });
    expect(finalBattle?.campaign).toBeNull();
    const rewardKinds = new Set((finalBattle?.rewards ?? []).map((r) => `${r.type}:${r.itemId ?? r.currencyId ?? ''}`));
    expect(rewardKinds.has('COPPER:')).toBe(true);
    expect(rewardKinds.has('SPIRIT:')).toBe(true);
    expect(rewardKinds.has('ITEM:item_mat_xuantie')).toBe(true);

    // 正向：grave_1 清完整座地宫后活动任务 id15 达成可领；重复领幂等
    const actDone = await app.inject({ method: 'GET', url: '/api/v1/activity', headers: guest.headers });
    expect(actDone.statusCode).toBe(200);
    const item15 = actDone.json().activityQuests.items.find((i: { id: number }) => i.id === 15);
    expect(item15.progress).toBe(1);
    expect(item15.claimable).toBe(true);
    const claim15 = await post(guest, '/api/v1/activity/quest-templates/15/claim', {});
    expect(claim15.statusCode, claim15.body).toBe(200);
    // ref: js-origin device/activity_quest_templates.json id=15 award_type=45 award_param=200 gem_shard
    expect(JSON.parse(claim15.body).rewards).toEqual([
      { type: 'CURRENCY', currencyId: 'gem_shard', currencyLabel: '宝石碎片', amount: 200 },
    ]);
    const dup15 = await post(guest, '/api/v1/activity/quest-templates/15/claim', {});
    expect(dup15.statusCode).toBe(409);

    // 通关后地宫状态：grave_1 首通、pendingChests=1、grave_2 解锁
    const stRes = await app.inject({
      method: 'GET',
      url: '/api/v1/p7/dongtian-grave/state',
      headers: guest.headers,
    });
    const st = JSON.parse(stRes.body) as {
      graves: Array<{ id: string; cleared: boolean; pendingChests: number; unlocked: boolean }>;
    };
    const g1 = st.graves.find((g) => g.id === 'grave_1');
    const g2 = st.graves.find((g) => g.id === 'grave_2');
    expect(g1).toMatchObject({ cleared: true, pendingChests: 1, unlocked: true });
    expect(g2?.unlocked).toBe(true);

    // 无战役时战斗 409
    const noCampaign = await post(guest, '/api/v1/p7/dongtian-grave/grave/battle', {
      graveId: 'grave_1',
      idtroop: 1,
    });
    expect(noCampaign.statusCode).toBe(409);
  });

  it('0x344 BuyTimes：按原版阶梯价格扣元宝、受 VIP 上限限制、余额不足拒绝', async () => {
    const guest = await createGuest(200, 5000);
    const b1 = await post(guest, '/api/v1/p7/dongtian-grave/grave/buy-times', {});
    expect(b1.statusCode, b1.body).toBe(200);
    const buy1 = JSON.parse(b1.body) as {
      buytimes: number;
      goldCost: number;
      times: number;
      dailyLimit: number;
      gold: number;
    };
    expect(buy1).toMatchObject({ buytimes: 1, goldCost: 400, times: 11, dailyLimit: 11, gold: 4600 });

    // VIP0 上限 1 次：再次购买被拒绝
    const overCap = await post(guest, '/api/v1/p7/dongtian-grave/grave/buy-times', {});
    expect(overCap.statusCode).toBe(409);
    expect(errCode(overCap)).toBe('CONFLICT');

    // 提升 VIP 到 2（上限 2 次）后按第二档 600 元宝购买
    await execSql('UPDATE players SET vip_level = 2 WHERE id = ?', [guest.playerId]);
    const b2 = await post(guest, '/api/v1/p7/dongtian-grave/grave/buy-times', {});
    expect(b2.statusCode, b2.body).toBe(200);
    const buy2 = JSON.parse(b2.body) as { buytimes: number; goldCost: number; times: number; gold: number };
    expect(buy2).toMatchObject({ buytimes: 2, goldCost: 600, times: 12, gold: 4000 });
    // 元宝消耗必须进入累消流水（p97 player_consume_ledger），否则累消类运营活动会漏记
    const ledger = await queryRows<{ amount: number }>(
      'SELECT amount FROM player_consume_ledger WHERE player_id = ? AND product_kind = ? ORDER BY amount',
      [guest.playerId, 'p7_grave_buy_times'],
    );
    expect(ledger.map((row) => row.amount)).toEqual([400, 600]);

    // VIP 上限 9 但余额不足：拒绝
    await execSql('UPDATE players SET vip_level = 9, gold = 100 WHERE id = ?', [guest.playerId]);
    const poor = await post(guest, '/api/v1/p7/dongtian-grave/grave/buy-times', {});
    expect(poor.statusCode).toBe(400);
    expect(errCode(poor)).toBe('INSUFFICIENT_RESOURCES');
  });

  it('0x345 Auto：自动连续出征 + 自动买次数 + 次数/VIP 上限停止', async () => {
    const guest = await createGuest(200, 5000);
    await boostHeroes(guest.playerId, 200, 5);

    const auto1 = await post(guest, '/api/v1/p7/dongtian-grave/grave/auto', {
      graveId: 'grave_1',
      times: 3,
      autobuy: false,
      autosell: false,
      sellblue: false,
    });
    expect(auto1.statusCode, auto1.body).toBe(200);
    const r1 = JSON.parse(auto1.body) as {
      runtimes: number;
      buytimes: number;
      goldSpent: number;
      qo: number;
      times: number;
      dailyUsed: number;
      dailyLimit: number;
      bonuses: Array<{ won: boolean; rewards: RewardLike[] }>;
      totalRewards: RewardLike[];
    };
    expect(r1).toMatchObject({ runtimes: 3, buytimes: 0, goldSpent: 0, qo: 0, times: 7, dailyUsed: 3 });
    expect(r1.bonuses).toHaveLength(3);
    expect(r1.bonuses.every((b) => b.won)).toBe(true);
    expect(r1.totalRewards.length).toBeGreaterThan(0);

    // 用尽剩余 7 次
    const auto2 = await post(guest, '/api/v1/p7/dongtian-grave/grave/auto', {
      graveId: 'grave_1',
      times: 10,
      autobuy: false,
    });
    const r2 = JSON.parse(auto2.body) as { runtimes: number; times: number; dailyUsed: number };
    expect(r2).toMatchObject({ runtimes: 7, times: 0, dailyUsed: 10 });

    // 无次数且不自动买：0 次
    const auto3 = await post(guest, '/api/v1/p7/dongtian-grave/grave/auto', {
      graveId: 'grave_1',
      times: 2,
      autobuy: false,
    });
    expect(auto3.statusCode, auto3.body).toBe(200);
    expect(JSON.parse(auto3.body)).toMatchObject({ runtimes: 0, times: 0, dailyUsed: 10 });

    // 自动买次数：VIP0 上限 1 次，400 元宝，只能再打 1 场后因上限停止
    const auto4 = await post(guest, '/api/v1/p7/dongtian-grave/grave/auto', {
      graveId: 'grave_1',
      times: 3,
      autobuy: true,
      autosell: true,
      sellblue: true,
    });
    expect(auto4.statusCode, auto4.body).toBe(200);
    const r4 = JSON.parse(auto4.body) as {
      runtimes: number;
      buytimes: number;
      goldSpent: number;
      gold: number;
      qo: number;
      times: number;
      dailyUsed: number;
      dailyLimit: number;
    };
    expect(r4).toMatchObject({
      runtimes: 1,
      buytimes: 1,
      goldSpent: 400,
      qo: 3,
      times: 0,
      dailyUsed: 11,
      dailyLimit: 11,
    });
    expect(r4.gold).toBe(4600);
    void auto2;
  });

  it('0x345 Auto autosell+sellblue：蓝品道具按坊市比例折算铜钱，未开启时不折算（确定性种子）', async () => {
    // 找一个让 grave_1 第二条掉落（item_mat_enhance_stone，chance 0.7）命中的确定性种子：
    // rollDrops 每命中一条消耗 2 次 rng.next（概率、数量），首条 xuantie chance=1 固定命中。
    let blueDropSeed = 0;
    for (let seed = 1; seed < 50_000; seed += 1) {
      const rng = createSeededRng(seed);
      rng.next();
      rng.next();
      if (rng.next() < 0.7) {
        blueDropSeed = seed;
        break;
      }
    }
    expect(blueDropSeed).toBeGreaterThan(0);

    // 先验证不开启自动卖蓝：蓝品增幅石原样进入奖励与背包
    const keepGuest = await createGuest(200, 5000);
    await boostHeroes(keepGuest.playerId, 200, 5);
    seedCursor = blueDropSeed - 1;
    const keptRes = await post(keepGuest, '/api/v1/p7/dongtian-grave/grave/auto', {
      graveId: 'grave_1',
      times: 1,
      autosell: false,
      sellblue: false,
    });
    expect(keptRes.statusCode, keptRes.body).toBe(200);
    const keptBody = JSON.parse(keptRes.body) as {
      soldCount: number;
      qo: number;
      totalRewards: RewardLike[];
    };
    expect(keptBody.qo).toBe(0);
    expect(keptBody.soldCount).toBe(0);
    const keptStones = keptBody.totalRewards.find(
      (r) => r.type === 'ITEM' && r.itemId === 'item_mat_enhance_stone',
    );
    expect(keptStones?.amount).toBeGreaterThan(0);

    // 开启 autosell+sellblue：仅随机掉落蓝品折算铜钱，首通蓝品必须保留（// ref: p7-dongtian-grave firstClearRewards）
    const sellGuest = await createGuest(200, 5000);
    await boostHeroes(sellGuest.playerId, 200, 5);
    seedCursor = blueDropSeed - 1;
    const sellRes = await post(sellGuest, '/api/v1/p7/dongtian-grave/grave/auto', {
      graveId: 'grave_1',
      times: 1,
      autosell: true,
      sellblue: true,
    });
    expect(sellRes.statusCode, sellRes.body).toBe(200);
    const sellBody = JSON.parse(sellRes.body) as {
      soldCount: number;
      qo: number;
      totalRewards: RewardLike[];
    };
    expect(sellBody.qo).toBe(3);
    const remainingStones = sellBody.totalRewards.find(
      (r) => r.type === 'ITEM' && r.itemId === 'item_mat_enhance_stone',
    );
    expect(remainingStones?.amount).toBeGreaterThan(0);
    expect(sellBody.soldCount).toBe((keptStones?.amount ?? 0) - (remainingStones?.amount ?? 0));

    const item = app.context.tables.itemsById.get('item_mat_enhance_stone');
    expect(item?.quality).toBe('BLUE');
    const sellRatePct = app.context.tables.gameConfig.equipment.sellRatePct;
    const expectedSoldCopper =
      Math.max(1, Math.floor(((item?.basePrice ?? 0) * sellRatePct) / 100)) * sellBody.soldCount;
    const keptCopper = keptBody.totalRewards
      .filter((r) => r.type === 'COPPER')
      .reduce((sum, r) => sum + r.amount, 0);
    const sellCopper = sellBody.totalRewards
      .filter((r) => r.type === 'COPPER')
      .reduce((sum, r) => sum + r.amount, 0);
    expect(expectedSoldCopper).toBeGreaterThan(0);
    expect(sellCopper).toBe(keptCopper + expectedSoldCopper);
    // 紫品玄铁不受卖蓝影响
    expect(
      sellBody.totalRewards.some((r) => r.type === 'ITEM' && r.itemId === 'item_mat_xuantie'),
    ).toBe(true);
  });

  it('0x34E/0x34F/0x35B/0x350/0x351：开箱扣铜钱/口袋上限、刷新、超级宝箱、分解、一键拾取', async () => {
    const guest = await createGuest(200, 10_000);
    const lc = await post(guest, '/api/v1/p7/dongtian-grave/grave/load-campaign', { graveId: 'grave_1' });
    expect(lc.statusCode, lc.body).toBe(200);

    // 未解锁高层陵冢（grave_23）禁止直接开宝箱或超级宝箱
    const lockedChest = await post(guest, '/api/v1/p7/dongtian-grave/grave/chest/open', { graveId: 'grave_23' });
    expect([400, 403]).toContain(lockedChest.statusCode);
    const lockedSuper = await post(guest, '/api/v1/p7/dongtian-grave/grave/chest/super', { graveId: 'grave_23' });
    expect([400, 403]).toContain(lockedSuper.statusCode);

    // 未满 3 轮时刷新被拒绝
    const refreshEarly = await post(guest, '/api/v1/p7/dongtian-grave/grave/chest/refresh', {});
    expect(refreshEarly.statusCode).toBe(409);

    // 开 1 个箱：扣 5000 铜钱，chestOpen=1，口袋新增 1 件
    const open0 = await post(guest, '/api/v1/p7/dongtian-grave/grave/chest/open', { graveId: 'grave_1' });
    expect(open0.statusCode, open0.body).toBe(200);
    const c0 = JSON.parse(open0.body) as {
      quality: string;
      cost: number;
      chestOpen: number;
      chestTimes: number;
      pocketItem: { id: number; rewards: RewardLike[]; disenchantable: boolean } | null;
      pocket: Array<{ id: number }>;
      playerState: { player: { copper: number } };
    };
    expect(['bronze', 'silver', 'gold']).toContain(c0.quality);
    expect(c0).toMatchObject({ cost: 5000, chestOpen: 1, chestTimes: 0 });
    expect(c0.pocketItem?.id).toBeGreaterThan(0);
    expect(c0.pocketItem?.rewards.length).toBeGreaterThan(0);
    expect(c0.pocket).toHaveLength(1);
    expect(c0.playerState.player.copper).toBe(995_000);

    // 开满本轮剩余 4 个 → chestTimes=1，chestOpen 归零并刷新下一轮 5 格
    for (let i = 0; i < 4; i += 1) {
      const r = await post(guest, '/api/v1/p7/dongtian-grave/grave/chest/open', { graveId: 'grave_1' });
      expect(r.statusCode, r.body).toBe(200);
    }
    const stAfterRound = JSON.parse(
      (await post(guest, '/api/v1/p7/dongtian-grave/grave/load', {})).body,
    ) as { chestOpen: number; chestTimes: number; nextChestCost: number; chests: number[]; pocket: unknown[] };
    expect(stAfterRound).toMatchObject({ chestOpen: 0, chestTimes: 1, nextChestCost: 10000 });
    expect(stAfterRound.chests).toHaveLength(5);
    expect(stAfterRound.pocket).toHaveLength(5);

    // 口袋上限 10：再开 5 个后口袋满，第 11 个被拒绝（此时 open 为第 2 轮第 5 个前）
    for (let i = 0; i < 5; i += 1) {
      const r = await post(guest, '/api/v1/p7/dongtian-grave/grave/chest/open', { graveId: 'grave_1' });
      expect(r.statusCode, r.body).toBe(200);
    }
    const full = await post(guest, '/api/v1/p7/dongtian-grave/grave/chest/open', { graveId: 'grave_1' });
    expect(full.statusCode).toBe(409);

    // 0x351 LootAll：清空口袋、奖励入账
    const loot = await post(guest, '/api/v1/p7/dongtian-grave/grave/pocket/loot-all', {});
    expect(loot.statusCode, loot.body).toBe(200);
    const looted = JSON.parse(loot.body) as { rewards: RewardLike[]; pocket: unknown[] };
    expect(looted.pocket).toHaveLength(0);
    expect(looted.rewards.length).toBeGreaterThan(0);
    const lootEmpty = await post(guest, '/api/v1/p7/dongtian-grave/grave/pocket/loot-all', {});
    expect(lootEmpty.statusCode).toBe(409);

    // 第 3 轮开满 5 格 → chestTimes=3；再开一轮中的第 6 格无需，直接验证刷新门槛
    for (let i = 0; i < 5; i += 1) {
      const r = await post(guest, '/api/v1/p7/dongtian-grave/grave/chest/open', { graveId: 'grave_1' });
      expect(r.statusCode, r.body).toBe(200);
    }
    // 口袋再次满（5 件）不影响刷新；chestTimes 现在为 3
    const refresh = await post(guest, '/api/v1/p7/dongtian-grave/grave/chest/refresh', {});
    expect(refresh.statusCode, refresh.body).toBe(200);
    const refreshed = JSON.parse(refresh.body) as {
      chests: number[];
      chestOpen: number;
      chestTimes: number;
      buytimes: number;
      goldCost: number;
      gold: number;
    };
    expect(refreshed).toMatchObject({ chestOpen: 0, chestTimes: 0, buytimes: 1, goldCost: 400, gold: 9600 });
    expect(refreshed.chests).toHaveLength(5);
    for (const c of refreshed.chests) expect([1, 2, 3]).toContain(c);

    // 刷新宝箱增加 buytimes 后，/state 的 graveDaily.limit 必须同步反映
    const stateAfterBuy = await app.inject({
      method: 'GET',
      url: '/api/v1/p7/dongtian-grave/state',
      headers: guest.headers,
    });
    expect(stateAfterBuy.statusCode).toBe(200);
    expect(JSON.parse(stateAfterBuy.body).graveDaily.limit).toBe(11);

    // 0x35B SuperChest：第 1 次 50 元宝、第 2 次 100 元宝，口袋增加可分解宝石/护符实例
    const super1 = await post(guest, '/api/v1/p7/dongtian-grave/grave/chest/super', { graveId: 'grave_1' });
    expect(super1.statusCode, super1.body).toBe(200);
    const sc1 = JSON.parse(super1.body) as {
      tier: number;
      goldCost: number;
      gold: number;
      pocketItem: { id: number; disenchantable: boolean; rewards: RewardLike[] };
      superchestTimes: number;
      pocket: unknown[];
    };
    expect(sc1).toMatchObject({ tier: 1, goldCost: 50, gold: 9550, superchestTimes: 1 });
    expect(sc1.pocketItem.disenchantable).toBe(true);
    expect(sc1.pocketItem.rewards.some((r) => r.currencyId === 'instance:gem' || r.currencyId === 'instance:amulet')).toBe(
      true,
    );
    const super2 = await post(guest, '/api/v1/p7/dongtian-grave/grave/chest/super', { graveId: 'grave_1' });
    expect(super2.statusCode, super2.body).toBe(200);
    expect(JSON.parse(super2.body)).toMatchObject({ tier: 2, goldCost: 100, gold: 9450, superchestTimes: 2 });

    // 口袋已 5 + 2 = 7 件；0x350 Disenchant 超级宝箱口袋物品 → 原版 disenchantRewards 材料（真实落库背包）
    const dis = await post(guest, '/api/v1/p7/dongtian-grave/grave/pocket/disenchant', {
      pocketId: sc1.pocketItem.id,
    });
    expect(dis.statusCode, dis.body).toBe(200);
    const disenchanted = JSON.parse(dis.body) as {
      bonus: RewardLike[];
      pocket: Array<{ id: number }>;
      playerState: { inventory: Array<{ itemId: string; quantity: number }> };
    };
    expect(disenchanted.bonus).toHaveLength(1);
    const grantedMatId = disenchanted.bonus[0]?.itemId;
    expect(['gem_shard', 'gem_essence']).toContain(grantedMatId);
    expect(disenchanted.bonus[0]?.amount).toBe(1);
    const invRow = disenchanted.playerState.inventory.find((r) => r.itemId === grantedMatId);
    expect(invRow?.quantity).toBeGreaterThanOrEqual(1);
    expect(disenchanted.pocket.some((p) => p.id === sc1.pocketItem.id)).toBe(false);

    // 不可分解的普通宝箱物品 → 400 VALIDATION_ERROR
    const nonDis = await post(guest, '/api/v1/p7/dongtian-grave/grave/pocket/disenchant', {
      pocketId: looted.pocket.length === 0 ? 1 : c0.pocketItem?.id ?? 1,
    });
    // 该物品可能已被 loot-all 清除（404）或存在但不可分解（400）；两者都不应成功
    expect([400, 404]).toContain(nonDis.statusCode);
    // 未知 pocketId → 404
    const unknown = await post(guest, '/api/v1/p7/dongtian-grave/grave/pocket/disenchant', { pocketId: 999_999 });
    expect(unknown.statusCode).toBe(404);
  });

  it('0x3DC EventChest：仅活动冢（origId 21~23）解锁后开放，阶梯计费 + 十连 + 里程碑发金钻非元宝 + 跨天不重置', async () => {
    const guest = await createGuest(200, 100_000);
    // 非活动冢被拒绝
    const notEvent = await post(guest, '/api/v1/p7/dongtian-grave/grave/chest/event', {
      graveId: 'grave_1',
      draws: 1,
    });
    expect(notEvent.statusCode).toBe(409);

    // 未通关前置冢时，活动冢 grave_21 拒绝越权抽取
    const lockedEvent = await post(guest, '/api/v1/p7/dongtian-grave/grave/chest/event', {
      graveId: 'grave_21',
      draws: 1,
    });
    expect(lockedEvent.statusCode).toBe(400);
    expect(errCode(lockedEvent)).toBe('STAGE_LOCKED');

    // 解锁 grave_1..22 首通，使 grave_21~23 合法解锁
    for (let idx = 1; idx <= 22; idx += 1) {
      await execSql(
        `INSERT INTO p7_grave_clears (player_id, grave_id, clears, first_cleared_at, pending_chests, chests_claimed, updated_at)
         VALUES (?, ?, 1, ?, 0, 0, ?)`,
        [guest.playerId, `grave_${idx}`, currentNowMs, currentNowMs],
      );
    }

    // 活动冢 grave_21（origId 21）：非法 draws 拒绝
    const badDraws = await post(guest, '/api/v1/p7/dongtian-grave/grave/chest/event', {
      graveId: 'grave_21',
      draws: 5,
    });
    expect(badDraws.statusCode).toBe(400);

    // 十连：counter 0→10；前 3 次免费，4~10 每次 10 元宝 → 70 元宝；跨过 times=10 里程碑
    // 宝藏 61 映射为金钻（diamond），绝不得反手发元宝（GOLD）造成无限刷元宝漏洞
    const ten = await post(guest, '/api/v1/p7/dongtian-grave/grave/chest/event', {
      graveId: 'grave_21',
      draws: 10,
    });
    expect(ten.statusCode, ten.body).toBe(200);
    const t10 = JSON.parse(ten.body) as {
      draws: number;
      times: number;
      goldCost: number;
      otherBonus: RewardLike[];
      milestoneReached: number[];
      bonus: RewardLike[];
      playerState: { player: { gold: number } };
    };
    expect(t10).toMatchObject({ draws: 10, times: 10, goldCost: 70 });
    expect(t10.bonus).toEqual([]);
    expect(t10.milestoneReached).toContain(10);
    expect(t10.otherBonus.length).toBeGreaterThan(0);
    expect(t10.otherBonus.every((r) => r.amount > 0)).toBe(true);
    expect(t10.otherBonus.some((r) => r.type === 'GOLD')).toBe(false);
    expect(t10.otherBonus.some((r) => r.currencyId === 'diamond')).toBe(true);
    expect(t10.playerState.player.gold).toBe(100_000 - 70);

    // 跨天时活动宝箱累计次数保留（不可每日重置重复领里程碑）
    currentNowMs += 24 * 60 * 60 * 1000;
    const nextDayStatus = JSON.parse(
      (await post(guest, '/api/v1/p7/dongtian-grave/grave/load', {})).body,
    ) as { eventChestTimes: number };
    expect(nextDayStatus.eventChestTimes).toBe(10);

    // 11 连抽：counter 10→11，落在 11~30 档（50 元宝）
    const single = await post(guest, '/api/v1/p7/dongtian-grave/grave/chest/event', {
      graveId: 'grave_21',
      draws: 1,
    });
    expect(single.statusCode, single.body).toBe(200);
    const s11 = JSON.parse(single.body) as { times: number; goldCost: number; milestoneReached: number[] };
    expect(s11).toMatchObject({ times: 11, goldCost: 50 });
    expect(s11.milestoneReached).toEqual([]);

    // 活动冢 grave_22 / grave_23 同样开放；grave_20（origId 20）不开放
    const g22 = await post(guest, '/api/v1/p7/dongtian-grave/grave/chest/event', { graveId: 'grave_22', draws: 1 });
    expect(g22.statusCode, g22.body).toBe(200);
    const g23 = await post(guest, '/api/v1/p7/dongtian-grave/grave/chest/event', { graveId: 'grave_23', draws: 1 });
    expect(g23.statusCode, g23.body).toBe(200);
    const g20 = await post(guest, '/api/v1/p7/dongtian-grave/grave/chest/event', { graveId: 'grave_20', draws: 1 });
    expect(g20.statusCode).toBe(409);

    // 元宝不足：直接拒绝
    await execSql('UPDATE players SET gold = 0 WHERE id = ?', [guest.playerId]);
    const poor = await post(guest, '/api/v1/p7/dongtian-grave/grave/chest/event', { graveId: 'grave_21', draws: 1 });
    expect(poor.statusCode).toBe(400);
    expect(errCode(poor)).toBe('INSUFFICIENT_RESOURCES');
  });
});

describe('T6B-5 洞天派遣加速与随机突发事件', () => {
  it('派遣随机事件确定性：EXTRA_CHEST / GUARD_BATTLE / NONE，领取时额外奖励入账', async () => {
    const guest = await createGuest(200, 100_000);
    await boostHeroes(guest.playerId, 200, 5);
    const heroIds = await heroIdsOf(guest.playerId);
    expect(heroIds.length).toBeGreaterThanOrEqual(1);

    // 1) EXTRA_CHEST
    seedCursor = EXTRA_CHEST_SEED - 1;
    const d1 = await post(guest, '/api/v1/p7/dongtian-grave/dongtian/dispatch', {
      dongtianId: 'dongtian_1',
      heroIds: [heroIds[0]],
    });
    expect(d1.statusCode, d1.body).toBe(200);
    const disp1 = JSON.parse(d1.body) as {
      dispatch: {
        id: number;
        status: string;
        finishAt: number;
        startedAt: number;
        claimable: boolean;
        eventType: string;
        eventRewardsPreview: RewardLike[];
        rewardsPreview: RewardLike[];
      };
    };
    expect(disp1.dispatch.eventType).toBe('EXTRA_CHEST');
    expect(disp1.dispatch.status).toBe('ACTIVE');
    expect(disp1.dispatch.finishAt - disp1.dispatch.startedAt).toBe(600_000);
    expect(disp1.dispatch.eventRewardsPreview.length).toBeGreaterThan(0);
    expect(disp1.dispatch.claimable).toBe(false);

    // 状态接口携带突发事件信息
    const stateRes = await app.inject({
      method: 'GET',
      url: '/api/v1/p7/dongtian-grave/state',
      headers: guest.headers,
    });
    const state = JSON.parse(stateRes.body) as {
      dispatches: Array<{ id: number; eventType: string; eventRewardsPreview: RewardLike[] }>;
    };
    const listed = state.dispatches.find((d) => d.id === disp1.dispatch.id);
    expect(listed?.eventType).toBe('EXTRA_CHEST');
    expect(listed?.eventRewardsPreview.length).toBeGreaterThan(0);

    // 未到期直接领取 409
    const early = await post(guest, '/api/v1/p7/dongtian-grave/dongtian/claim', { dispatchId: disp1.dispatch.id });
    expect(early.statusCode).toBe(409);

    // 加速：dongtian_1 剩余 600s → ceil(600/60)=10 元宝，finishAt 置为 now、立即可领
    const goldRes = await app.inject({
      method: 'GET',
      url: '/api/v1/p7/dongtian-grave/state',
      headers: guest.headers,
    });
    const gb = JSON.parse(goldRes.body) as { playerState: { player: { gold: number } } };
    const sp = await post(guest, '/api/v1/p7/dongtian-grave/dongtian/speedup', { dispatchId: disp1.dispatch.id });
    expect(sp.statusCode, sp.body).toBe(200);
    const speedup = JSON.parse(sp.body) as {
      dispatch: { id: number; finishAt: number; claimable: boolean; status: string };
      goldCost: number;
      gold: number;
      playerState: { player: { gold: number } };
    };
    expect(speedup.goldCost).toBe(10);
    expect(speedup.dispatch.finishAt).toBe(currentNowMs);
    expect(speedup.dispatch.claimable).toBe(true);
    expect(speedup.dispatch.status).toBe('ACTIVE');
    expect(gb.playerState.player.gold - speedup.gold).toBeGreaterThanOrEqual(10);

    // 已到期的派遣不可再加速
    const already = await post(guest, '/api/v1/p7/dongtian-grave/dongtian/speedup', { dispatchId: disp1.dispatch.id });
    expect(already.statusCode).toBe(409);

    // 领取：奖励 = 基础预览 + 突发事件额外奖励
    const claim1 = await post(guest, '/api/v1/p7/dongtian-grave/dongtian/claim', { dispatchId: disp1.dispatch.id });
    expect(claim1.statusCode, claim1.body).toBe(200);
    const c1 = JSON.parse(claim1.body) as {
      dispatch: { status: string; eventType: string };
      rewards: RewardLike[];
      event: { type: string; rollBp: number; extraRewards: RewardLike[] } | null;
    };
    expect(c1.dispatch.status).toBe('CLAIMED');
    expect(c1.event?.type).toBe('EXTRA_CHEST');
    expect(c1.event?.extraRewards.length).toBeGreaterThan(0);
    const totalCopper =
      c1.rewards.filter((r) => r.type === 'COPPER').reduce((sum, r) => sum + r.amount, 0);
    const baseCopper = disp1.dispatch.rewardsPreview
      .filter((r) => r.type === 'COPPER')
      .reduce((sum, r) => sum + r.amount, 0);
    const extraCopper = c1.event?.extraRewards.filter((r) => r.type === 'COPPER').reduce((s, r) => s + r.amount, 0) ?? 0;
    expect(extraCopper).toBeGreaterThan(0);
    expect(totalCopper).toBe(baseCopper + extraCopper);

    // 再次领取 409
    const claimAgain = await post(guest, '/api/v1/p7/dongtian-grave/dongtian/claim', { dispatchId: disp1.dispatch.id });
    expect(claimAgain.statusCode).toBe(409);

    // 2) GUARD_BATTLE（另一洞天 dongtian_2；d1 已领取，武将空闲）
    seedCursor = GUARD_BATTLE_SEED - 1;
    const d2 = await post(guest, '/api/v1/p7/dongtian-grave/dongtian/dispatch', {
      dongtianId: 'dongtian_2',
      heroIds: [heroIds[0]],
    });
    expect(d2.statusCode, d2.body).toBe(200);
    const disp2 = JSON.parse(d2.body) as {
      dispatch: { id: number; eventType: string; eventRewardsPreview: RewardLike[] };
    };
    expect(disp2.dispatch.eventType).toBe('GUARD_BATTLE');
    expect(disp2.dispatch.eventRewardsPreview.length).toBeGreaterThan(0);

    // 守卫战派遣加速并领取：返回可回放的 battleReport
    const sp2 = await post(guest, '/api/v1/p7/dongtian-grave/dongtian/speedup', { dispatchId: disp2.dispatch.id });
    expect(sp2.statusCode, sp2.body).toBe(200);
    const claim2 = await post(guest, '/api/v1/p7/dongtian-grave/dongtian/claim', { dispatchId: disp2.dispatch.id });
    expect(claim2.statusCode, claim2.body).toBe(200);
    const c2 = JSON.parse(claim2.body) as {
      event: {
        type: string;
        guardWon?: boolean;
        battleReport?: { summary: { winnerSide: string }; finalUnits: unknown[] };
        extraRewards: RewardLike[];
      } | null;
    };
    expect(c2.event?.type).toBe('GUARD_BATTLE');
    expect(c2.event?.battleReport?.summary.winnerSide).toBeDefined();
    expect(Array.isArray(c2.event?.battleReport?.finalUnits)).toBe(true);
    expect(typeof c2.event?.guardWon).toBe('boolean');

    // 3) NONE（第三洞天 dongtian_3，须解锁：guest Lv200）
    seedCursor = NONE_EVENT_SEED - 1;
    const d3 = await post(guest, '/api/v1/p7/dongtian-grave/dongtian/dispatch', {
      dongtianId: 'dongtian_3',
      heroIds: [heroIds[0]],
    });
    expect(d3.statusCode, d3.body).toBe(200);
    const disp3 = JSON.parse(d3.body) as {
      dispatch: { id: number; eventType: string; eventRewardsPreview: RewardLike[] };
    };
    expect(disp3.dispatch.eventType).toBe('NONE');
    expect(disp3.dispatch.eventRewardsPreview).toEqual([]);

    // NONE 事件加速并领取：无额外奖励、无战报
    const sp3 = await post(guest, '/api/v1/p7/dongtian-grave/dongtian/speedup', { dispatchId: disp3.dispatch.id });
    expect(sp3.statusCode, sp3.body).toBe(200);
    const claim3 = await post(guest, '/api/v1/p7/dongtian-grave/dongtian/claim', { dispatchId: disp3.dispatch.id });
    const c3 = JSON.parse(claim3.body) as { event: { type: string; extraRewards: RewardLike[]; battleReport?: unknown } | null };
    expect(c3.event?.type).toBe('NONE');
    expect(c3.event?.extraRewards).toEqual([]);
    expect(c3.event?.battleReport).toBeUndefined();
  });

  it('加速拒绝：未知派遣 404、元宝不足 400 INSUFFICIENT_RESOURCES', async () => {
    const guest = await createGuest(200, 100_000);
    const heroIds = await heroIdsOf(guest.playerId);
    const unknown = await post(guest, '/api/v1/p7/dongtian-grave/dongtian/speedup', { dispatchId: 999_999 });
    expect(unknown.statusCode).toBe(404);

    seedCursor = NONE_EVENT_SEED - 1;
    const d = await post(guest, '/api/v1/p7/dongtian-grave/dongtian/dispatch', {
      dongtianId: 'dongtian_1',
      heroIds: [heroIds[0]],
    });
    expect(d.statusCode, d.body).toBe(200);
    const dispatchId = (JSON.parse(d.body) as { dispatch: { id: number } }).dispatch.id;
    await execSql('UPDATE players SET gold = 0 WHERE id = ?', [guest.playerId]);
    const poor = await post(guest, '/api/v1/p7/dongtian-grave/dongtian/speedup', { dispatchId });
    expect(poor.statusCode).toBe(400);
    expect(errCode(poor)).toBe('INSUFFICIENT_RESOURCES');
  });
});
