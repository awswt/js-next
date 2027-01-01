/**
 * Wave M0-09：F-05 驰援 / F-06 国战写接口请求级幂等（TD-SRV-052）双栈集成测试。
 *
 * - 默认使用 SQLite 临时库；设置 TEST_DATABASE_URL 时切到 PostgreSQL 16 实库（同一份用例覆盖双栈）。
 * - 断言依据：docs/TECHNICAL-DEBT.md TD-SRV-052（F-05 驰援 8 写接口 + F-06 国战 4 写接口必须收 requestId 幂等键，
 *   重放不双扣不双发）、原版表值（data/tables/seed/wp13-guild-nation.json）与 RescueUI.cs / FameHallUI.cs /
 *   RescueUI 原版扣费行号（见各用例内 // ref: 注释）。
 *
 * 运行方式（仓库根）：
 *   $env:TEST_DATABASE_URL = 'postgresql://jsnext:<password>@127.0.0.1:55432/jsnext_wave_m0_test'
 *   pnpm --filter @js/server exec vitest run --maxWorkers=1 src/__tests__/wave-m0-wp13-idempotency.e2e.test.ts
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { FastifyInstance } from 'fastify';
import {
  AuthResponseSchema,
  Wp13ClaimRewardResponseSchema,
  Wp13NationBattleResponseSchema,
  Wp13NationFameDrawResponseSchema,
  Wp13NationFameStartResponseSchema,
  Wp13NationPhantomSummonResponseSchema,
  Wp13NationStateResponseSchema,
  Wp13RescueChallengeResponseSchema,
  Wp13RescueDailyBonusResponseSchema,
  Wp13RescueOneClickResponseSchema,
  Wp13RescueQuestBuyResponseSchema,
  Wp13RescueRefreshResponseSchema,
  Wp13RescueResourceExchangeResponseSchema,
  Wp13RescueShopBuyResponseSchema,
  Wp13RescueStateResponseSchema,
  arenaSeasonKey,
} from '@js/shared';

const PG_URL = process.env.TEST_DATABASE_URL ?? '';
const USE_PG = PG_URL.length > 0;
const TEST_JWT_SECRET = 'wave-m0-wp13-idempotency-e2e-secret-0123456789';
const NOW = Date.UTC(2026, 11, 22, 8, 0, 0);
const SEASON_KEY = arenaSeasonKey(NOW);
let app: FastifyInstance;
let tempDir = '';
let seedCounter = 10_000;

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

function jsonOf(res: { statusCode: number; body: string }, expected = 200): unknown {
  if (res.statusCode !== expected) {
    throw new Error(`期望 HTTP ${expected}，实际 ${res.statusCode}: ${res.body}`);
  }
  return JSON.parse(res.body) as unknown;
}

async function sqlRun(sql: string, args: unknown[] = []): Promise<void> {
  await app.context.db.client.execute({ sql, args: args as Array<string | number | null> });
}

async function createGuest(level = 30): Promise<Guest> {
  const res = await app.inject({ method: 'POST', url: '/api/v1/auth/guest', payload: {} });
  expect(res.statusCode).toBe(201);
  const auth = AuthResponseSchema.parse(JSON.parse(res.body) as unknown);
  await sqlRun(
    `UPDATE players SET level = ?, copper = 500000, gold = 50000, spirit = 50000, stamina = 500, max_stamina = 500 WHERE id = ?`,
    [level, auth.playerId],
  );
  return { token: auth.token, playerId: auth.playerId, headers: { authorization: `Bearer ${auth.token}` } };
}

async function goldOf(guest: Guest): Promise<number> {
  const res = await app.inject({ method: 'GET', url: '/api/v1/player/state', headers: guest.headers });
  expect(res.statusCode).toBe(200);
  return (JSON.parse(res.body) as { player: { gold: number } }).player.gold;
}

async function copperOf(guest: Guest): Promise<number> {
  const res = await app.inject({ method: 'GET', url: '/api/v1/player/state', headers: guest.headers });
  expect(res.statusCode).toBe(200);
  return (JSON.parse(res.body) as { player: { copper: number } }).player.copper;
}

async function rescueState(guest: Guest) {
  return parse(
    Wp13RescueStateResponseSchema,
    await app.inject({ method: 'GET', url: '/api/v1/wp13/rescue/state', headers: guest.headers }),
  );
}

async function setRescueTokens(guest: Guest, tokens: { green: number; blue: number; purple: number; orange: number }): Promise<void> {
  await sqlRun('UPDATE p9_wp13_rescue_profiles SET tokens_json = ? WHERE player_id = ?', [
    JSON.stringify(tokens),
    guest.playerId,
  ]);
}

async function setNationResources(guest: Guest, patch: { contribution?: number; reputation?: number }): Promise<void> {
  await sqlRun(
    `INSERT INTO p9_wp13_nation_participants
      (player_id, season_key, contribution, reputation, wins, losses, updated_at)
     VALUES (?, ?, ?, ?, 0, 0, ?)
     ON CONFLICT (player_id, season_key) DO UPDATE SET
       contribution = excluded.contribution,
       reputation = excluded.reputation,
       updated_at = excluded.updated_at`,
    [guest.playerId, SEASON_KEY, patch.contribution ?? 0, patch.reputation ?? 0, NOW],
  );
}

beforeAll(async () => {
  seedCounter = 10_000;
  if (USE_PG) {
    process.env.DB_DIALECT = 'postgres';
    const { buildApp } = await import('../app.js');
    app = await buildApp({
      logger: false,
      dialect: 'postgres',
      databaseUrl: PG_URL,
      jwtSecret: TEST_JWT_SECRET,
      now: () => NOW,
      seedGenerator: () => {
        seedCounter += 7919;
        return seedCounter >>> 0;
      },
      authRateLimit: false,
      gmAccount: false,
      redisUrl: null,
      tablesDir: '../../data/tables/seed',
    });
  } else {
    tempDir = await mkdtemp(path.join(tmpdir(), 'js-wave-m0-wp13-idem-'));
    const { buildApp } = await import('../app.js');
    app = await buildApp({
      logger: false,
      databaseUrl: `file:${path.join(tempDir, 'wp13-idem.db')}`,
      jwtSecret: TEST_JWT_SECRET,
      now: () => NOW,
      seedGenerator: () => {
        seedCounter += 7919;
        return seedCounter >>> 0;
      },
      authRateLimit: false,
      gmAccount: false,
      redisUrl: null,
    });
  }
}, 180_000);

afterAll(async () => {
  try {
    await app.close();
  } catch {
    // ignore
  }
  if (tempDir) {
    await new Promise((resolve) => setTimeout(resolve, 100));
    await rm(tempDir, { recursive: true, force: true, maxRetries: 3 }).catch(() => undefined);
  }
}, 30_000);

describe('M0-09 F-05/F-06 写接口 requestId 幂等（TD-SRV-052）', () => {
  it('F-05 驰援刷新：同 requestId 重放不重复消耗免费次数，新 requestId 独立执行，并发重放响应一致', async () => {
    const guest = await createGuest();
    const initial = await rescueState(guest);
    // ref: rescue_settingss id=1 refresh_free_times=3 / RescueUI.cs:505-527
    expect(initial.refreshFreeRemaining).toBe(3);

    const first = parse(
      Wp13RescueRefreshResponseSchema,
      await app.inject({ method: 'POST', url: '/api/v1/wp13/rescue/refresh', headers: guest.headers, payload: { requestId: 'refresh-1' } }),
    );
    expect(first.freeUsed).toBe(1);
    expect(first.state.refreshFreeRemaining).toBe(2);

    const replayRes = await app.inject({ method: 'POST', url: '/api/v1/wp13/rescue/refresh', headers: guest.headers, payload: { requestId: 'refresh-1' } });
    const replay = parse(Wp13RescueRefreshResponseSchema, replayRes);
    expect(replay).toEqual(first);
    expect((await rescueState(guest)).refreshFreeRemaining).toBe(2);

    // 负向边界：空串与超长 requestId 被 schema 拒绝
    const emptyId = await app.inject({ method: 'POST', url: '/api/v1/wp13/rescue/refresh', headers: guest.headers, payload: { requestId: '' } });
    expect(emptyId.statusCode).toBe(400);
    const tooLong = await app.inject({ method: 'POST', url: '/api/v1/wp13/rescue/refresh', headers: guest.headers, payload: { requestId: 'x'.repeat(65) } });
    expect(tooLong.statusCode).toBe(400);

    // 不同 requestId 视为新请求：再次消耗免费次数
    const second = parse(
      Wp13RescueRefreshResponseSchema,
      await app.inject({ method: 'POST', url: '/api/v1/wp13/rescue/refresh', headers: guest.headers, payload: { requestId: 'refresh-2' } }),
    );
    expect(second.freeUsed).toBe(2);
    expect(second.state.refreshFreeRemaining).toBe(1);

    // 并发重放同一 requestId：两次都返回同一份缓存响应，免费次数只扣一次
    const conc = await createGuest();
    await rescueState(conc);
    const [c1, c2] = await Promise.all([
      app.inject({ method: 'POST', url: '/api/v1/wp13/rescue/refresh', headers: conc.headers, payload: { requestId: 'refresh-conc' } }),
      app.inject({ method: 'POST', url: '/api/v1/wp13/rescue/refresh', headers: conc.headers, payload: { requestId: 'refresh-conc' } }),
    ]);
    expect(c1.statusCode).toBe(200);
    expect(c2.statusCode).toBe(200);
    expect(jsonOf(c1)).toEqual(jsonOf(c2));
    expect((await rescueState(conc)).refreshFreeRemaining).toBe(2);

    // 兼容：不传 requestId 时保持原行为（每次请求独立执行）
    const legacy = await createGuest();
    await rescueState(legacy);
    const l1 = parse(Wp13RescueRefreshResponseSchema, await app.inject({ method: 'POST', url: '/api/v1/wp13/rescue/refresh', headers: legacy.headers, payload: {} }));
    const l2 = parse(Wp13RescueRefreshResponseSchema, await app.inject({ method: 'POST', url: '/api/v1/wp13/rescue/refresh', headers: legacy.headers, payload: {} }));
    expect(l1.freeUsed).toBe(1);
    expect(l2.freeUsed).toBe(2);
    expect(l2.state.refreshFreeRemaining).toBe(1);
  });

  it('F-05 驰援挑战与再战：同 requestId 重放返回缓存战斗结果且不重复发信物', async () => {
    const guest = await createGuest();
    await rescueState(guest);
    const first = parse(
      Wp13RescueChallengeResponseSchema,
      await app.inject({ method: 'POST', url: '/api/v1/wp13/rescue/quests/1/challenge', headers: guest.headers, payload: { requestId: 'challenge-1' } }),
    );
    const tokensAfterFirst = (await rescueState(guest)).tokens;
    const replayRes = await app.inject({ method: 'POST', url: '/api/v1/wp13/rescue/quests/1/challenge', headers: guest.headers, payload: { requestId: 'challenge-1' } });
    const replay = parse(Wp13RescueChallengeResponseSchema, replayRes);
    expect(replay).toEqual(first);
    expect((await rescueState(guest)).tokens).toEqual(tokensAfterFirst);

    // 并发挑战同一 requestId：两次都返回同一份缓存响应，信物只发一次
    const conc = await createGuest();
    await rescueState(conc);
    const [c1, c2] = await Promise.all([
      app.inject({ method: 'POST', url: '/api/v1/wp13/rescue/quests/1/challenge', headers: conc.headers, payload: { requestId: 'challenge-conc' } }),
      app.inject({ method: 'POST', url: '/api/v1/wp13/rescue/quests/1/challenge', headers: conc.headers, payload: { requestId: 'challenge-conc' } }),
    ]);
    expect(c1.statusCode).toBe(200);
    expect(c2.statusCode).toBe(200);
    const parsedConc = Wp13RescueChallengeResponseSchema.parse(jsonOf(c1));
    expect(jsonOf(c2)).toEqual(jsonOf(c1));
    expect((await rescueState(conc)).tokens).toEqual(parsedConc.state.tokens);

    // 再战：先预置普通关 1..10 通关（ref: 既有 wp13-guild-nation.e2e.test.ts 驰援用例的 cleared_json 形态）
    const refightGuest = await createGuest();
    await rescueState(refightGuest);
    await sqlRun('UPDATE p9_wp13_rescue_profiles SET cleared_json = ? WHERE player_id = ?', [
      JSON.stringify([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]),
      refightGuest.playerId,
    ]);
    const refightFirst = parse(
      Wp13RescueChallengeResponseSchema,
      await app.inject({ method: 'POST', url: '/api/v1/wp13/rescue/quests/1/refight', headers: refightGuest.headers, payload: { requestId: 'refight-1' } }),
    );
    const tokensAfterRefight = (await rescueState(refightGuest)).tokens;
    const refightReplay = parse(
      Wp13RescueChallengeResponseSchema,
      await app.inject({ method: 'POST', url: '/api/v1/wp13/rescue/quests/1/refight', headers: refightGuest.headers, payload: { requestId: 'refight-1' } }),
    );
    expect(refightReplay).toEqual(refightFirst);
    expect((await rescueState(refightGuest)).tokens).toEqual(tokensAfterRefight);
  });

  it('F-05 驰援一键完成与每日嘉奖：同 requestId 重放不双扣元宝、不双发信物', async () => {
    const guest = await createGuest();
    await rescueState(guest);
    await sqlRun('UPDATE players SET vip_level = 6 WHERE id = ?', [guest.playerId]);
    const oneClick = parse(
      Wp13RescueOneClickResponseSchema,
      await app.inject({ method: 'POST', url: '/api/v1/wp13/rescue/one-click', headers: guest.headers, payload: { requestId: 'one-click-1' } }),
    );
    // ref: rescue_settingss id=1 gold_one_click=2000 / RescueUI.cs:528-541
    expect(oneClick.goldCost).toBe(2000);
    expect(await goldOf(guest)).toBe(48000);
    const oneClickReplay = parse(
      Wp13RescueOneClickResponseSchema,
      await app.inject({ method: 'POST', url: '/api/v1/wp13/rescue/one-click', headers: guest.headers, payload: { requestId: 'one-click-1' } }),
    );
    expect(oneClickReplay).toEqual(oneClick);
    expect(await goldOf(guest)).toBe(48000);

    const dailyGuest = await createGuest();
    await rescueState(dailyGuest);
    // ref: 每日嘉奖要求普通关 1..10 全部通关（RescueUI.cs 每日嘉奖入口 / 既有 e2e cleared_json 预置）
    await sqlRun('UPDATE p9_wp13_rescue_profiles SET cleared_json = ? WHERE player_id = ?', [
      JSON.stringify([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]),
      dailyGuest.playerId,
    ]);
    const daily = parse(
      Wp13RescueDailyBonusResponseSchema,
      await app.inject({ method: 'POST', url: '/api/v1/wp13/rescue/claim-daily', headers: dailyGuest.headers, payload: { requestId: 'daily-1' } }),
    );
    // ref: rescue_daily_bonuss day1 {treasure_type:80, param1:4000}
    expect(daily.rewards).toEqual([{ type: 'CURRENCY', currencyId: 'rescue_token_green', amount: 4000 }]);
    expect(daily.state.tokens.green).toBe(4000);
    const dailyReplay = parse(
      Wp13RescueDailyBonusResponseSchema,
      await app.inject({ method: 'POST', url: '/api/v1/wp13/rescue/claim-daily', headers: dailyGuest.headers, payload: { requestId: 'daily-1' } }),
    );
    expect(dailyReplay).toEqual(daily);
    expect((await rescueState(dailyGuest)).tokens.green).toBe(4000);
    // 不同 requestId 不绕过业务防重：当日已领取 → 409
    const dailyAgain = await app.inject({ method: 'POST', url: '/api/v1/wp13/rescue/claim-daily', headers: dailyGuest.headers, payload: { requestId: 'daily-2' } });
    expect(dailyAgain.statusCode).toBe(409);
    expect((await rescueState(dailyGuest)).tokens.green).toBe(4000);

    // 并发领取同一 requestId：两次均 200 且响应一致，信物只发一次
    const conc = await createGuest();
    await rescueState(conc);
    await sqlRun('UPDATE p9_wp13_rescue_profiles SET cleared_json = ? WHERE player_id = ?', [
      JSON.stringify([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]),
      conc.playerId,
    ]);
    const [d1, d2] = await Promise.all([
      app.inject({ method: 'POST', url: '/api/v1/wp13/rescue/claim-daily', headers: conc.headers, payload: { requestId: 'daily-conc' } }),
      app.inject({ method: 'POST', url: '/api/v1/wp13/rescue/claim-daily', headers: conc.headers, payload: { requestId: 'daily-conc' } }),
    ]);
    expect(d1.statusCode).toBe(200);
    expect(d2.statusCode).toBe(200);
    expect(jsonOf(d1)).toEqual(jsonOf(d2));
    expect((await rescueState(conc)).tokens.green).toBe(4000);
  });

  it('F-05 驰援商店购买与信物兑换：同 requestId 重放不重复扣费发奖', async () => {
    const guest = await createGuest();
    await rescueState(guest);
    await setRescueTokens(guest, { green: 1000, blue: 5, purple: 0, orange: 0 });
    const copperBefore = await copperOf(guest);
    // ref: rescue_shop_items id50 {cost:100, cost_treasure_type:80, treasure_type:4, param1:10000}
    const first = parse(
      Wp13RescueShopBuyResponseSchema,
      await app.inject({ method: 'POST', url: '/api/v1/wp13/rescue/shop/buy', headers: guest.headers, payload: { itemId: 50, requestId: 'shop-1' } }),
    );
    expect(first.cost).toEqual({ treasure_type: 80, amount: 100 });
    expect(first.rewards).toEqual([{ type: 'COPPER', amount: 10000 }]);
    expect(first.state.tokens.green).toBe(900);
    expect(first.bought).toBe(1);
    expect(await copperOf(guest)).toBe(copperBefore + 10000);
    const replay = parse(
      Wp13RescueShopBuyResponseSchema,
      await app.inject({ method: 'POST', url: '/api/v1/wp13/rescue/shop/buy', headers: guest.headers, payload: { itemId: 50, requestId: 'shop-1' } }),
    );
    expect(replay).toEqual(first);
    expect((await rescueState(guest)).tokens.green).toBe(900);
    expect(await copperOf(guest)).toBe(copperBefore + 10000);

    // 信物兑换：ref: rescue_resource_templates quality2 vaule=2 / quality1 vaule=1 → 2 蓝换 4 绿
    await setRescueTokens(guest, { green: 3900, blue: 5, purple: 0, orange: 0 });
    const exchange = parse(
      Wp13RescueResourceExchangeResponseSchema,
      await app.inject({ method: 'POST', url: '/api/v1/wp13/rescue/exchange', headers: guest.headers, payload: { qualityId: 2, times: 2, requestId: 'exchange-1' } }),
    );
    expect(exchange.cost).toEqual({ treasure_type: 81, amount: 2 });
    expect(exchange.bonus).toEqual({ treasure_type: 80, amount: 4 });
    expect(exchange.state.tokens).toEqual({ green: 3904, blue: 3, purple: 0, orange: 0 });
    const exchangeReplay = parse(
      Wp13RescueResourceExchangeResponseSchema,
      await app.inject({ method: 'POST', url: '/api/v1/wp13/rescue/exchange', headers: guest.headers, payload: { qualityId: 2, times: 2, requestId: 'exchange-1' } }),
    );
    expect(exchangeReplay).toEqual(exchange);
    expect((await rescueState(guest)).tokens).toEqual({ green: 3904, blue: 3, purple: 0, orange: 0 });
    const exchangeNext = parse(
      Wp13RescueResourceExchangeResponseSchema,
      await app.inject({ method: 'POST', url: '/api/v1/wp13/rescue/exchange', headers: guest.headers, payload: { qualityId: 2, times: 2, requestId: 'exchange-2' } }),
    );
    expect(exchangeNext.state.tokens).toEqual({ green: 3908, blue: 1, purple: 0, orange: 0 });

    // 并发购买同一 requestId：两次均 200 且响应一致，信物只扣一次、铜钱只发一次
    const conc = await createGuest();
    await rescueState(conc);
    await setRescueTokens(conc, { green: 1000, blue: 0, purple: 0, orange: 0 });
    const copperConcBefore = await copperOf(conc);
    const [b1, b2] = await Promise.all([
      app.inject({ method: 'POST', url: '/api/v1/wp13/rescue/shop/buy', headers: conc.headers, payload: { itemId: 50, requestId: 'shop-conc' } }),
      app.inject({ method: 'POST', url: '/api/v1/wp13/rescue/shop/buy', headers: conc.headers, payload: { itemId: 50, requestId: 'shop-conc' } }),
    ]);
    expect(b1.statusCode).toBe(200);
    expect(b2.statusCode).toBe(200);
    expect(jsonOf(b1)).toEqual(jsonOf(b2));
    const concState = await rescueState(conc);
    expect(concState.tokens.green).toBe(900);
    expect(concState.shop.find((entry) => entry.id === 50)?.bought).toBe(1);
    expect(await copperOf(conc)).toBe(copperConcBefore + 10000);
  });

  it('F-05 驰援购买任务：同 requestId 重放不重复扣元宝且返回同一任务', async () => {
    const guest = await createGuest();
    await rescueState(guest);
    await sqlRun('UPDATE p9_wp13_rescue_profiles SET cleared_json = ? WHERE player_id = ?', [
      JSON.stringify([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]),
      guest.playerId,
    ]);
    const first = parse(
      Wp13RescueQuestBuyResponseSchema,
      await app.inject({ method: 'POST', url: '/api/v1/wp13/rescue/quests/buy', headers: guest.headers, payload: { qualityId: 1, requestId: 'quest-buy-1' } }),
    );
    // ref: rescue_resource_template quality1 quest_cost=100（RescueUI.cs:680-690）
    expect(first.goldCost).toBe(100);
    expect(first.qualityId).toBe(1);
    expect(await goldOf(guest)).toBe(49900);
    const replay = parse(
      Wp13RescueQuestBuyResponseSchema,
      await app.inject({ method: 'POST', url: '/api/v1/wp13/rescue/quests/buy', headers: guest.headers, payload: { qualityId: 1, requestId: 'quest-buy-1' } }),
    );
    expect(replay).toEqual(first);
    expect(await goldOf(guest)).toBe(49900);
  });

  it('F-06 国战荣耀抽卡开始与弃牌抽卡：同 requestId 重放不双扣贡献与金币', async () => {
    const guest = await createGuest();
    await setNationResources(guest, { contribution: 2000, reputation: 0 });
    const start = parse(
      Wp13NationFameStartResponseSchema,
      await app.inject({ method: 'POST', url: '/api/v1/wp13/nation/fame/start', headers: guest.headers, payload: { chestId: 1, requestId: 'fame-start-1' } }),
    );
    // ref: nation_rank_chests id=1 cost=1000
    expect(start.cost).toBe(1000);
    expect(start.contribution).toBe(1000);
    const startReplay = parse(
      Wp13NationFameStartResponseSchema,
      await app.inject({ method: 'POST', url: '/api/v1/wp13/nation/fame/start', headers: guest.headers, payload: { chestId: 1, requestId: 'fame-start-1' } }),
    );
    expect(startReplay).toEqual(start);
    const participant = await app.context.db.client.execute({
      sql: 'SELECT contribution FROM p9_wp13_nation_participants WHERE player_id = ? AND season_key = ?',
      args: [guest.playerId, SEASON_KEY],
    });
    expect(Number(participant.rows[0]?.contribution)).toBe(1000);

    // ref: nation_fame_remove_costs id=5 cost=100；弃 5 张 [1..5]，抽槽 6
    const draw = parse(
      Wp13NationFameDrawResponseSchema,
      await app.inject({ method: 'POST', url: '/api/v1/wp13/nation/fame/draw', headers: guest.headers, payload: { removecards: [1, 2, 3, 4, 5], n: 6, requestId: 'fame-draw-1' } }),
    );
    expect(draw.goldCost).toBe(100);
    expect(draw.playerState.player.gold).toBe(49900);
    const drawReplay = parse(
      Wp13NationFameDrawResponseSchema,
      await app.inject({ method: 'POST', url: '/api/v1/wp13/nation/fame/draw', headers: guest.headers, payload: { removecards: [1, 2, 3, 4, 5], n: 6, requestId: 'fame-draw-1' } }),
    );
    expect(drawReplay).toEqual(draw);
    expect(await goldOf(guest)).toBe(49900);
    // 不同 requestId 不绕过业务防重：本局已抽完 → 409 且不重复扣金币
    const drawAgain = await app.inject({ method: 'POST', url: '/api/v1/wp13/nation/fame/draw', headers: guest.headers, payload: { removecards: [], n: 1, requestId: 'fame-draw-2' } });
    expect(drawAgain.statusCode).toBe(409);
    expect(await goldOf(guest)).toBe(49900);

    // 并发开始同一 requestId：两次均 200 且响应一致，贡献只扣一次
    const conc = await createGuest();
    await setNationResources(conc, { contribution: 2000, reputation: 0 });
    const [s1, s2] = await Promise.all([
      app.inject({ method: 'POST', url: '/api/v1/wp13/nation/fame/start', headers: conc.headers, payload: { chestId: 1, requestId: 'fame-start-conc' } }),
      app.inject({ method: 'POST', url: '/api/v1/wp13/nation/fame/start', headers: conc.headers, payload: { chestId: 1, requestId: 'fame-start-conc' } }),
    ]);
    expect(s1.statusCode).toBe(200);
    expect(s2.statusCode).toBe(200);
    expect(jsonOf(s1)).toEqual(jsonOf(s2));
    const concRow = await app.context.db.client.execute({
      sql: 'SELECT contribution FROM p9_wp13_nation_participants WHERE player_id = ? AND season_key = ?',
      args: [conc.playerId, SEASON_KEY],
    });
    expect(Number(concRow.rows[0]?.contribution)).toBe(1000);
  });

  it('F-06 国战幻影召唤与城池结算：同 requestId 重放不双扣金币、不重复加声望', async () => {
    // 幻影召唤：ref: 既有 wp13-nation-phantom.e2e.test.ts 用例（gold 50000 → 49900，每次 100 金币）
    const phantomGuest = await createGuest();
    const [p1, p2] = await Promise.all([
      app.inject({ method: 'POST', url: '/api/v1/wp13/nation/phantoms/summon', headers: phantomGuest.headers, payload: { cityId: 1, requestId: 'phantom-1' } }),
      app.inject({ method: 'POST', url: '/api/v1/wp13/nation/phantoms/summon', headers: phantomGuest.headers, payload: { cityId: 1, requestId: 'phantom-1' } }),
    ]);
    expect(p1.statusCode).toBe(200);
    expect(p2.statusCode).toBe(200);
    Wp13NationPhantomSummonResponseSchema.parse(jsonOf(p1));
    expect(jsonOf(p1)).toEqual(jsonOf(p2));
    expect(await goldOf(phantomGuest)).toBe(49900);
    const ledger = await app.context.db.client.execute({
      sql: 'SELECT amount FROM player_consume_ledger WHERE player_id = ?',
      args: [phantomGuest.playerId],
    });
    expect(ledger.rows).toHaveLength(1);
    expect(Number(ledger.rows[0]?.amount)).toBe(100);
    const phantomState = await app.inject({ method: 'GET', url: '/api/v1/wp13/nation/phantoms', headers: phantomGuest.headers });
    const phantomBody = JSON.parse(phantomState.body) as { phantomTimes: number; phantoms: unknown[] };
    expect(phantomBody.phantomTimes).toBe(1);
    expect(phantomBody.phantoms).toHaveLength(1);

    // 城池结算：先宣战占领 1 号城（既有 wp13-guild-nation.e2e.test.ts 流程）
    const settleGuest = await createGuest();
    const stateRes = await app.inject({ method: 'GET', url: '/api/v1/wp13/nation/state', headers: settleGuest.headers });
    expect(Wp13NationStateResponseSchema.parse(JSON.parse(stateRes.body) as unknown).cities).toHaveLength(47);
    const battle = parse(
      Wp13NationBattleResponseSchema,
      await app.inject({ method: 'POST', url: '/api/v1/wp13/nation/cities/1/battle', headers: settleGuest.headers, payload: { requestId: 'settle-attack-1' } }),
    );
    expect(battle.won).toBe(true);
    const settled = parse(
      Wp13ClaimRewardResponseSchema,
      await app.inject({ method: 'POST', url: '/api/v1/wp13/nation/cities/1/settle', headers: settleGuest.headers, payload: { requestId: 'settle-1' } }),
    );
    expect(settled.claimType).toBe('nation_settle');
    // ref: wp13-guild-nation.e2e.test.ts 既有断言：结算声望 = battle.reputationGained + 10
    const repAfterFirst = await app.context.db.client.execute({
      sql: 'SELECT reputation FROM player_reputation WHERE player_id = ?',
      args: [settleGuest.playerId],
    });
    expect(Number(repAfterFirst.rows[0]?.reputation)).toBe(battle.reputationGained + 10);
    const settledReplay = parse(
      Wp13ClaimRewardResponseSchema,
      await app.inject({ method: 'POST', url: '/api/v1/wp13/nation/cities/1/settle', headers: settleGuest.headers, payload: { requestId: 'settle-1' } }),
    );
    expect(settledReplay).toEqual(settled);
    const repAfterReplay = await app.context.db.client.execute({
      sql: 'SELECT reputation FROM player_reputation WHERE player_id = ?',
      args: [settleGuest.playerId],
    });
    expect(Number(repAfterReplay.rows[0]?.reputation)).toBe(battle.reputationGained + 10);
    // 不同 requestId 不绕过业务防重：当日已结算 → 409 且声望不再增加
    const settledAgain = await app.inject({ method: 'POST', url: '/api/v1/wp13/nation/cities/1/settle', headers: settleGuest.headers, payload: { requestId: 'settle-2' } });
    expect(settledAgain.statusCode).toBe(409);
    const repAfterDup = await app.context.db.client.execute({
      sql: 'SELECT reputation FROM player_reputation WHERE player_id = ?',
      args: [settleGuest.playerId],
    });
    expect(Number(repAfterDup.rows[0]?.reputation)).toBe(battle.reputationGained + 10);

    // 并发结算同一 requestId：两次均 200 且响应一致，声望只加一次
    const concGuest = await createGuest();
    await app.inject({ method: 'GET', url: '/api/v1/wp13/nation/state', headers: concGuest.headers });
    const concBattle = parse(
      Wp13NationBattleResponseSchema,
      await app.inject({ method: 'POST', url: '/api/v1/wp13/nation/cities/1/battle', headers: concGuest.headers, payload: { requestId: 'settle-conc-attack' } }),
    );
    expect(concBattle.won).toBe(true);
    const [c1, c2] = await Promise.all([
      app.inject({ method: 'POST', url: '/api/v1/wp13/nation/cities/1/settle', headers: concGuest.headers, payload: { requestId: 'settle-conc' } }),
      app.inject({ method: 'POST', url: '/api/v1/wp13/nation/cities/1/settle', headers: concGuest.headers, payload: { requestId: 'settle-conc' } }),
    ]);
    expect(c1.statusCode).toBe(200);
    expect(c2.statusCode).toBe(200);
    expect(jsonOf(c1)).toEqual(jsonOf(c2));
    const repConc = await app.context.db.client.execute({
      sql: 'SELECT reputation FROM player_reputation WHERE player_id = ?',
      args: [concGuest.playerId],
    });
    expect(Number(repConc.rows[0]?.reputation)).toBe(concBattle.reputationGained + 10);
  });
});
