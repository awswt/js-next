import { afterEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import {
  assaultDailyRewards,
  assaultLevelRewards,
  brawlRankRewards,
  brawlStreakRewards,
  brawlWinRewards,
} from '@js/shared';
import { buildApp } from '../app.js';
import { resetAdminAuthRateLimitsForTests } from '../lib/admin-auth.js';

const TEST_SECRET = 'wave-m0-hero-token-secret-0123456789abcdef';
// 开服时间：2013-05-01 00:00:00 UTC（Getdays=6月30天+7月31天=61天）
const SERVER_OPEN_SEC = 1367366400;
const DAY_MS = 86_400_000;

const apps: FastifyInstance[] = [];
const HERO_TOKEN_REWARD = { type: 'CURRENCY', currencyId: 'hero_token', currencyLabel: '英雄帖', amount: 1 };

afterEach(async () => {
  while (apps.length > 0) {
    const app = apps.pop();
    if (app) await app.close();
  }
  resetAdminAuthRateLimitsForTests();
});

async function makeApp(options?: { nowMs?: number; serverOpenTimeSec?: number | null }) {
  let nowMs = options?.nowMs ?? SERVER_OPEN_SEC * 1000 + 100 * DAY_MS;
  const app = await buildApp({
    logger: false,
    databaseUrl: ':memory:',
    jwtSecret: TEST_SECRET,
    now: () => nowMs,
    serverOpenTime: options?.serverOpenTimeSec == null ? SERVER_OPEN_SEC : options.serverOpenTimeSec,
    authRateLimit: false,
    gmEnabled: false,
    gmAccount: false,
    redisUrl: null,
  });
  apps.push(app);
  const res = await app.inject({ method: 'POST', url: '/api/v1/auth/guest', payload: {} });
  expect(res.statusCode).toBe(201);
  const auth = res.json() as { playerId: string; token: string };
  return {
    app,
    playerId: auth.playerId,
    headers: { authorization: `Bearer ${auth.token}` },
    setNow(next: number) { nowMs = next; },
  };
}

async function getHeroToken(app: FastifyInstance, playerId: string): Promise<number> {
  const res = await app.context.db.client.execute({
    sql: 'SELECT amount FROM wp7_player_currencies WHERE player_id = ? AND currency = ?',
    args: [playerId, 'hero_token'],
  });
  const rows = res.rows as Array<Record<string, unknown>>;
  return rows[0] ? Number(rows[0].amount) : 0;
}

async function listGems(app: FastifyInstance, playerId: string) {
  const res = await app.context.db.client.execute({
    sql: 'SELECT id, template_id, quality, name, equipped_amulet_id FROM p9_wp10_player_gems WHERE player_id = ? ORDER BY created_at, id',
    args: [playerId],
  });
  return res.rows as Array<Record<string, unknown>>;
}

async function boostHeroes(app: FastifyInstance, playerId: string) {
  // 与 wp13-guild-nation.e2e.test.ts:685-688 一致：将新手武将升到 80 级使强袭 level=1 真实可胜
  await app.context.db.client.execute({
    sql: 'UPDATE player_heroes SET level = 80 WHERE player_id = ?',
    args: [playerId],
  });
}

describe('M0-06 英雄帖产出与争霸届次门槛（TD-SRV-058）', () => {
  it('强袭与大乱斗奖励公式包含英雄帖 CURRENCY（treasure_types#56 hero_token）', () => {
    // ref: 任务单 M0-06 + js-origin device/treasure_types.json#56 {id:56,name:'hero_token',desc:'英雄帖'}
    // ref: 原版 brawl_win/streak/rank_bonuss 字段 money/fame，此处新增英雄帖为 M0-06 明确要求的止血产出
    expect(assaultDailyRewards(0)).toEqual([
      { type: 'COPPER', amount: 3000 },
      { type: 'SPIRIT', amount: 20 },
      HERO_TOKEN_REWARD,
    ]);
    expect(assaultLevelRewards(3)).toEqual([
      { type: 'COPPER', amount: 7500 },
      { type: 'SPIRIT', amount: 45 },
      HERO_TOKEN_REWARD,
    ]);
    expect(brawlWinRewards(1, [])).toEqual([
      { type: 'COPPER', amount: 300 },
      { type: 'SPIRIT', amount: 1 },
      HERO_TOKEN_REWARD,
    ]);
    expect(brawlStreakRewards(2, [])).toEqual([
      { type: 'COPPER', amount: 700 },
      { type: 'SPIRIT', amount: 4 },
      HERO_TOKEN_REWARD,
    ]);
    // ref: M0-06 大乱斗排名奖励（每届一次）发 2 张英雄帖
    expect(brawlRankRewards(1, [])).toEqual([
      { type: 'COPPER', amount: 11900 },
      { type: 'SPIRIT', amount: 30 },
      { ...HERO_TOKEN_REWARD, amount: 2 },
    ]);
  });

  it('玩家经强袭日常发奖获得英雄帖 → 开服周数届次解锁 hero_shops → 兑换扣帖发宝石；未达届次/余额不足/重复限购均拒绝', async () => {
    const { app, headers, playerId } = await makeApp();
    await boostHeroes(app, playerId);
    // ref: wp13 强袭 level=1 默认阵容可胜（wp13-guild-nation.e2e.test.ts:730-743）
    const battle = await app.inject({
      method: 'POST',
      url: '/api/v1/wp13/assault/battle',
      headers,
      payload: { level: 1, requestId: 'm0-assault-battle-1', boss: false },
    });
    expect(battle.statusCode).toBe(200);
    expect(battle.json().won).toBe(true);
    // ref: M0-06 强袭日常发奖走 grantClaim → applyRewards 账本入账 hero_token
    const daily = await app.inject({ method: 'POST', url: '/api/v1/wp13/assault/claim', headers, payload: {} });
    expect(daily.statusCode).toBe(200);
    expect(daily.json().rewards).toEqual(expect.arrayContaining([HERO_TOKEN_REWARD]));
    expect(await getHeroToken(app, playerId)).toBe(1);
    // ref: 重复领取日常奖励幂等拒绝，不双发英雄帖（p9_wp13_claim_ledger 唯一键）
    const dailyAgain = await app.inject({ method: 'POST', url: '/api/v1/wp13/assault/claim', headers, payload: {} });
    expect(dailyAgain.statusCode).toBe(409);
    expect(await getHeroToken(app, playerId)).toBe(1);

    const state = await app.inject({ method: 'GET', url: '/api/v1/wp13/hero-treasure/state', headers });
    expect(state.statusCode).toBe(200);
    // ref: M0-06 开服 100 天 → floor(100/7)=14 届；ChestRoomUI.cs:175 craft_match >= hero_shop.open_time
    expect(state.json().craftMatch).toBe(14);
    // ref: hero_shops id=1 open_time=3 ≤ 14，且开服天数 100 ≥ Getdays(2013-05-01)=61
    expect(state.json().items[0]).toMatchObject({ id: 1, openTime: 3, unlocked: true, state: 'BUYABLE' });
    // ref: hero_shops id=20 open_time=22 > 14，未达届次
    expect(state.json().items[19]).toMatchObject({ id: 20, openTime: 22, unlocked: false, state: 'LOCKED_CRAFT' });

    // 负向：未达届次拒绝，不扣英雄帖、不发宝石
    const locked = await app.inject({
      method: 'POST',
      url: '/api/v1/wp13/hero-treasure/buy',
      headers,
      payload: { id: 20, requestId: 'm0-buy-locked' },
    });
    expect(locked.statusCode).toBe(400);
    expect(locked.json().code).toBe('PREREQUISITE_NOT_MET');
    expect(await getHeroToken(app, playerId)).toBe(1);
    expect(await listGems(app, playerId)).toHaveLength(0);

    // 正向：用游戏内获得的 1 张英雄帖兑换 hero_shops id=1（cost=1, treasure_type=54 special_gem）
    // ref: hero_shops id=1 {cost:1, treasure_type:54, param0:7, param1:43, open_time:3}
    const bought = await app.inject({
      method: 'POST',
      url: '/api/v1/wp13/hero-treasure/buy',
      headers,
      payload: { id: 1, requestId: 'm0-buy-1' },
    });
    expect(bought.statusCode).toBe(200);
    expect(await getHeroToken(app, playerId)).toBe(0);
    const gems = await listGems(app, playerId);
    expect(gems).toHaveLength(1);
    expect(Number(gems[0]!.template_id)).toBe(43);
    expect(Number(gems[0]!.quality)).toBe(5);

    // 负向：重复限购（不同 requestId 仍按已购拒绝），不双扣不发
    const duplicate = await app.inject({
      method: 'POST',
      url: '/api/v1/wp13/hero-treasure/buy',
      headers,
      payload: { id: 1, requestId: 'm0-buy-2' },
    });
    expect(duplicate.statusCode).toBe(409);
    expect(await getHeroToken(app, playerId)).toBe(0);
    expect(await listGems(app, playerId)).toHaveLength(1);

    // 负向：届次满足但英雄帖不足（余额 0 < cost 1）
    const noToken = await app.inject({
      method: 'POST',
      url: '/api/v1/wp13/hero-treasure/buy',
      headers,
      payload: { id: 2, requestId: 'm0-buy-3' },
    });
    expect(noToken.statusCode).toBe(400);
    expect(noToken.json().code).toBe('INSUFFICIENT_RESOURCES');
    expect(noToken.json().message).toContain('所需英雄帖不足'); // ref: texts#21067
    expect(await listGems(app, playerId)).toHaveLength(1);
  });

  it('管理员可确定性推进争霸届次解锁高阶商品；无密钥/错密钥/非法值拒绝且届次不可回退', async () => {
    const previousAdminKey = process.env.ADMIN_CONSOLE_KEY;
    process.env.ADMIN_CONSOLE_KEY = 'wave-m0-admin-secret-0123456789';
    try {
      resetAdminAuthRateLimitsForTests();
      const { app, headers, playerId } = await makeApp();
      await boostHeroes(app, playerId);
      const battle = await app.inject({
        method: 'POST',
        url: '/api/v1/wp13/assault/battle',
        headers,
        payload: { level: 1, requestId: 'm0-admin-battle-1', boss: false },
      });
      expect(battle.statusCode).toBe(200);
      const daily = await app.inject({ method: 'POST', url: '/api/v1/wp13/assault/claim', headers, payload: {} });
      expect(daily.statusCode).toBe(200);
      expect(await getHeroToken(app, playerId)).toBe(1);

      // 无密钥/错密钥均拒绝（requireAdminAccess fail-closed）
      const noKey = await app.inject({
        method: 'POST',
        url: '/api/v1/admin/wp13/craft-season/advance',
        payload: { targetCraftMatch: 22 },
      });
      expect(noKey.statusCode).toBe(401);
      const wrongKey = await app.inject({
        method: 'POST',
        url: '/api/v1/admin/wp13/craft-season/advance',
        headers: { 'x-admin-key': 'wrong-key' },
        payload: { targetCraftMatch: 22 },
      });
      expect(wrongKey.statusCode).toBe(401);

      // 非法目标届次拒绝（zod 校验）
      const invalid = await app.inject({
        method: 'POST',
        url: '/api/v1/admin/wp13/craft-season/advance',
        headers: { 'x-admin-key': process.env.ADMIN_CONSOLE_KEY },
        payload: { targetCraftMatch: 0 },
      });
      expect(invalid.statusCode).toBe(400);
      expect(invalid.json().code).toBe('VALIDATION_ERROR');

      // ref: hero_shops id=20 open_time=22；开服 100 天自然届次=14
      const before = await app.inject({ method: 'GET', url: '/api/v1/wp13/hero-treasure/state', headers });
      expect(before.json().craftMatch).toBe(14);
      expect(before.json().items[19]).toMatchObject({ id: 20, openTime: 22, unlocked: false, state: 'LOCKED_CRAFT' });

      const advanced = await app.inject({
        method: 'POST',
        url: '/api/v1/admin/wp13/craft-season/advance',
        headers: { 'x-admin-key': process.env.ADMIN_CONSOLE_KEY },
        payload: { targetCraftMatch: 22 },
      });
      expect(advanced.statusCode).toBe(200);
      expect(advanced.json()).toMatchObject({ previousCraftMatch: 14, craftMatch: 22 });

      const after = await app.inject({ method: 'GET', url: '/api/v1/wp13/hero-treasure/state', headers });
      expect(after.json().craftMatch).toBe(22);
      // ref: hero_shops id=20 open_time=22 ≤ 22；手头 1 张英雄帖 cost=1 → BUYABLE
      expect(after.json().items[19]).toMatchObject({ id: 20, openTime: 22, unlocked: true, state: 'BUYABLE' });

      // 届次只进不退：目标 5 小于当前 22 时保持 22
      const regress = await app.inject({
        method: 'POST',
        url: '/api/v1/admin/wp13/craft-season/advance',
        headers: { 'x-admin-key': process.env.ADMIN_CONSOLE_KEY },
        payload: { targetCraftMatch: 5 },
      });
      expect(regress.statusCode).toBe(200);
      expect(regress.json().craftMatch).toBe(22);

      // 推进后可兑换 id=20（cost=1 → 扣帖 1 发宝石 1）
      const bought = await app.inject({
        method: 'POST',
        url: '/api/v1/wp13/hero-treasure/buy',
        headers,
        payload: { id: 20, requestId: 'm0-admin-buy-20' },
      });
      expect(bought.statusCode).toBe(200);
      expect(await getHeroToken(app, playerId)).toBe(0);
      expect(await listGems(app, playerId)).toHaveLength(1);
    } finally {
      if (previousAdminKey === undefined) delete process.env.ADMIN_CONSOLE_KEY;
      else process.env.ADMIN_CONSOLE_KEY = previousAdminKey;
    }
  });

  it('已有 2 个真实赛季记录时幂等推进到 1 不得把届次抬到 3（合成覆盖键不计入赛季数）', async () => {
    // ref: 审计 R2-P2-01（audit/bugs/2027-01-02-phase11-wave-m0-backend-hotfix-audit-round2.md）
    // ref: hero-treasure.ts advanceHeroTreasureCraftSeason / readSnapshot 届次只进不退且合成键 'hero-treasure-craft-override' 不属于真实赛季
    const previousAdminKey = process.env.ADMIN_CONSOLE_KEY;
    process.env.ADMIN_CONSOLE_KEY = 'wave-m0-admin-secret-0123456789';
    try {
      resetAdminAuthRateLimitsForTests();
      // 开服 1 天：开服周数届次 = floor(1/7) = 0 → 兜底 1
      const { app, headers } = await makeApp({ nowMs: SERVER_OPEN_SEC * 1000 + DAY_MS });
      // 首次读取确保 p9_wp13_craft_contexts 表已建立
      const initial = await app.inject({ method: 'GET', url: '/api/v1/wp13/hero-treasure/state', headers });
      expect(initial.statusCode).toBe(200);
      expect(initial.json().craftMatch).toBe(1);
      for (const seasonKey of ['wave-m0-season-a', 'wave-m0-season-b']) {
        await app.context.db.client.execute({
          sql: 'INSERT INTO p9_wp13_craft_contexts (season_key, match_type, status, turn, round, idcraft, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
          args: [seasonKey, 1, 6, 0, 0, 1, SERVER_OPEN_SEC * 1000 + DAY_MS],
        });
      }
      // ref: 2 个真实 season_key（idcraft 均为 1、开服周数 0）→ 当前届次 = 2；目标 1 应幂等 no-op
      const noop = await app.inject({
        method: 'POST',
        url: '/api/v1/admin/wp13/craft-season/advance',
        headers: { 'x-admin-key': process.env.ADMIN_CONSOLE_KEY },
        payload: { targetCraftMatch: 1 },
      });
      expect(noop.statusCode).toBe(200);
      expect(noop.json()).toMatchObject({ previousCraftMatch: 2, craftMatch: 2 });
      // 不得写入合成覆盖键导致 COUNT(DISTINCT season_key) 变 3
      const afterNoop = await app.inject({ method: 'GET', url: '/api/v1/wp13/hero-treasure/state', headers });
      expect(afterNoop.json().craftMatch).toBe(2);
      const overrideRows = await app.context.db.client.execute({
        sql: 'SELECT COUNT(*) AS c FROM p9_wp13_craft_contexts WHERE season_key = ?',
        args: ['hero-treasure-craft-override'],
      });
      expect(Number((overrideRows.rows[0] as Record<string, unknown>).c)).toBe(0);
      // 真正前进到 5 时仍能推进并稳定读取 5
      const advanced = await app.inject({
        method: 'POST',
        url: '/api/v1/admin/wp13/craft-season/advance',
        headers: { 'x-admin-key': process.env.ADMIN_CONSOLE_KEY },
        payload: { targetCraftMatch: 5 },
      });
      expect(advanced.statusCode).toBe(200);
      expect(advanced.json()).toMatchObject({ previousCraftMatch: 2, craftMatch: 5 });
      const afterAdvance = await app.inject({ method: 'GET', url: '/api/v1/wp13/hero-treasure/state', headers });
      expect(afterAdvance.json().craftMatch).toBe(5);
    } finally {
      if (previousAdminKey === undefined) delete process.env.ADMIN_CONSOLE_KEY;
      else process.env.ADMIN_CONSOLE_KEY = previousAdminKey;
    }
  });
});
