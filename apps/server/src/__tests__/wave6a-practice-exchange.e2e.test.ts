import { afterEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import {
  AuthResponseSchema,
  INITIAL_MAIN_HERO_PRACTICE,
  PracticeExchangeActionResponseSchema,
  PracticeExchangeStateResponseSchema,
  type PracticeExchangePack,
} from '@js/shared';
import { buildApp } from '../app.js';
import { createRepositories } from '../db/repositories.js';
import {
  applyPracticeCrit,
  expCostOf,
  findPracticeMoneyRow,
  findPracticeLevelRow,
  loadPracticeExchangePack,
  rollPracticeCrit,
} from '../services/practice-exchange.js';

const TEST_SECRET = 'wave6a-practice-exchange-e2e-secret-0123456789';
const BASE_TIME = Date.UTC(2026, 11, 28, 12, 0, 0);
const apps = new Set<FastifyInstance>();

function seedForCrit(target: 0 | 1 | 2): number {
  for (let s = 1; s < 100_000; s += 1) {
    if (rollPracticeCrit(s) === target) return s;
  }
  throw new Error(`未找到 cri=${target} 的种子`);
}

const SEED_CRI_0 = seedForCrit(0);
const SEED_CRI_1 = seedForCrit(1);
const SEED_CRI_2 = seedForCrit(2);

interface TestEnv {
  app: FastifyInstance;
  pack: PracticeExchangePack;
  setNow: (ms: number) => void;
  setNextSeed: (seed: number) => void;
}

async function openApp(
  nowInit: () => number = () => BASE_TIME,
  seedInit: () => number = () => 1,
): Promise<TestEnv> {
  let overrideNow: number | undefined;
  let nextSeed = seedInit();
  const app = await buildApp({
    logger: false,
    databaseUrl: ':memory:',
    jwtSecret: TEST_SECRET,
    now: () => overrideNow ?? nowInit(),
    seedGenerator: () => nextSeed,
    authRateLimit: false,
    gmEnabled: false,
    gmAccount: false,
    redisUrl: null,
  });
  apps.add(app);
  const pack = await loadPracticeExchangePack(app.context.tables.dir);
  return {
    app,
    pack,
    setNow: (ms) => {
      overrideNow = ms;
    },
    setNextSeed: (seed) => {
      nextSeed = seed;
    },
  };
}

async function loginAtLevel(
  env: TestEnv,
  patch: { level: number; exp?: number; gold?: number; copper?: number },
) {
  const res = await env.app.inject({ method: 'POST', url: '/api/v1/auth/guest', payload: {} });
  expect(res.statusCode).toBe(201);
  const auth = AuthResponseSchema.parse(res.json());
  await env.app.context.db.withTransaction(async (tx) => {
    await createRepositories(tx).players.update(auth.playerId, {
      level: patch.level,
      exp: patch.exp ?? 50_000_000,
      gold: patch.gold ?? 1_000_000,
      copper: patch.copper ?? 1_000_000_000,
      updatedAt: BASE_TIME,
    });
  });
  const headers = { authorization: `Bearer ${auth.token}` };
  return { ...auth, headers };
}

async function readState(env: TestEnv, headers: Record<string, string>) {
  const res = await env.app.inject({
    method: 'GET',
    url: '/api/v1/practice-exchange/state',
    headers,
  });
  expect(res.statusCode, res.body).toBe(200);
  return PracticeExchangeStateResponseSchema.parse(res.json());
}

async function postExchange(
  env: TestEnv,
  headers: Record<string, string>,
  kind: 'exp' | 'gold' | 'copper',
  payload: Record<string, unknown> = {},
  seed?: number,
) {
  if (seed !== undefined) env.setNextSeed(seed);
  const res = await env.app.inject({
    method: 'POST',
    url: `/api/v1/practice-exchange/${kind}`,
    headers,
    payload,
  });
  return res;
}

async function readPlayerAssets(env: TestEnv, playerId: string) {
  return env.app.context.db.withTransaction(async (tx) => {
    const repos = createRepositories(tx);
    const player = await repos.players.findById(playerId);
    const currencies = await repos.mainHero.getCurrencies(playerId);
    if (!player) throw new Error('player missing');
    return {
      exp: player.exp,
      gold: player.gold,
      copper: player.copper,
      level: player.level,
      practice: currencies?.practice ?? INITIAL_MAIN_HERO_PRACTICE,
    };
  });
}

afterEach(async () => {
  for (const app of [...apps]) {
    apps.delete(app);
    await app.close().catch(() => undefined);
  }
});

describe('Wave 6A T6A-2 修为兑换 E2E', () => {
  it('导出配置包行数与加载一致，未登录返回 401', async () => {
    const env = await openApp();
    expect(env.pack.practice_exchanges.length).toBe(51);
    expect(env.pack.practice_exchange_golds.length).toBe(10);
    expect(env.pack.practice_exchange_rates.length).toBe(10);
    expect(env.pack.practice_money_exchanges.length).toBe(460);

    const res = await env.app.inject({ method: 'GET', url: '/api/v1/practice-exchange/state' });
    expect(res.statusCode).toBe(401);
  });

  it('经验兑换：严格对表 rate 各次倍率（解码值），cri=0/1/2 倍率 1/1.5/2，经验扣减与修为入账一致', async () => {
    const env = await openApp();
    const player = await loginAtLevel(env, { level: 90 });
    const row90 = findPracticeLevelRow(env.pack, 90)!;
    expect(row90).toBeDefined();
    // ref: js-origin/extracted/tables/device/practice_exchange_rates.json（已解码真值：id=1 rate=10，id=2 rate=30，id=3 rate=50，id=4 rate=70，id=10 rate=250）
    // ref: js-origin/extracted/tables/device/practice_exchange_golds.json（已解码真值：times=1 gold=25，times=2 gold=50）

    const initial = await readState(env, player.headers);
    expect(initial).toMatchObject({
      level: 90,
      expTimes: 0,
      goldTimes: 0,
      moneyTimes: 0,
      expGoldLimit: 10,
      moneyLimit: 20,
      expRemaining: 10,
      goldRemaining: 10,
      ratePct: 10, // ref: practice_exchange_rates id=1 rate=10
      basePractice: row90.practice,
      basePracticeGold: row90.practice_gold,
    });
    expect(initial.nextExpCost).toBe(expCostOf(row90, 10)); // ref: practice_exchange_rates id=1 rate=10
    expect(initial.nextGoldCost).toBe(25); // ref: practice_exchange_golds times=1 gold=25

    const cases: Array<{ rate: number; criSeed: number; cri: 0 | 1 | 2; index: number }> = [
      { rate: 10, criSeed: SEED_CRI_0, cri: 0, index: 1 }, // ref: practice_exchange_rates id=1 rate=10
      { rate: 30, criSeed: SEED_CRI_1, cri: 1, index: 2 }, // ref: practice_exchange_rates id=2 rate=30
      { rate: 50, criSeed: SEED_CRI_2, cri: 2, index: 3 }, // ref: practice_exchange_rates id=3 rate=50
    ];

    for (const tc of cases) {
      const beforeState = await readState(env, player.headers);
      const beforeAssets = await readPlayerAssets(env, player.playerId);
      const expectedExpCost = expCostOf(row90, tc.rate);
      const expectedGain = applyPracticeCrit(row90.practice, tc.cri);

      const res = await postExchange(env, player.headers, 'exp', { times: 1 }, tc.criSeed);
      expect(res.statusCode).toBe(200);
      const body = PracticeExchangeActionResponseSchema.parse(res.json());
      expect(body).toMatchObject({
        kind: 'exp',
        expCost: expectedExpCost,
        goldCost: 0,
        moneyCost: 0,
        cri: tc.cri,
        basePractice: row90.practice,
        practiceGained: expectedGain,
        expTimes: tc.index,
        goldTimes: 0,
        moneyTimes: 0,
        expLimit: 10,
        moneyLimit: 20,
      });
      expect(body.practice).toBe(beforeAssets.practice + expectedGain);
      expect(body.practice - beforeState.practice).toBe(expectedGain);

      const afterAssets = await readPlayerAssets(env, player.playerId);
      expect(afterAssets.exp).toBe(beforeAssets.exp - expectedExpCost);
      expect(afterAssets.gold).toBe(beforeAssets.gold);
      expect(afterAssets.copper).toBe(beforeAssets.copper);
      expect(afterAssets.practice).toBe(body.practice);

      const afterState = await readState(env, player.headers);
      expect(afterState.expTimes).toBe(tc.index);
      expect(afterState.experience).toBe(afterAssets.exp);
      expect(afterState.practice).toBe(body.practice);
    }

    // 第 4 次预览：expTimes+goldTimes=3 -> 下一档 id=4
    const s4 = await readState(env, player.headers);
    expect(s4.ratePct).toBe(70); // ref: practice_exchange_rates id=4 rate=70
  });

  it('元宝兑换：同时扣元宝与经验，golds 按 times=goldTimes+1 显式匹配档位，经验与元宝共享 10 次上限返回 409', async () => {
    const env = await openApp();
    const player = await loginAtLevel(env, { level: 90 });
    const row90 = findPracticeLevelRow(env.pack, 90)!;

    // 第 1 次：goldTimes=0 -> times=1（gold=25）；下一档 id=1 -> rate=10
    const before1 = await readPlayerAssets(env, player.playerId);
    const res1 = await postExchange(env, player.headers, 'gold', {}, SEED_CRI_2);
    expect(res1.statusCode).toBe(200);
    const b1 = PracticeExchangeActionResponseSchema.parse(res1.json());
    expect(b1.goldCost).toBe(25); // ref: practice_exchange_golds times=1 gold=25
    expect(b1.expCost).toBe(expCostOf(row90, 10)); // ref: practice_exchange_rates id=1 rate=10
    expect(b1.basePractice).toBe(row90.practice_gold);
    expect(b1.cri).toBe(2);
    expect(b1.practiceGained).toBe(row90.practice_gold * 2);
    expect(b1.expTimes).toBe(0);
    expect(b1.goldTimes).toBe(1);
    expect(b1.practice).toBe(before1.practice + b1.practiceGained);

    const after1 = await readPlayerAssets(env, player.playerId);
    expect(after1.gold).toBe(before1.gold - 25); // ref: practice_exchange_golds times=1 gold=25
    expect(after1.exp).toBe(before1.exp - b1.expCost);
    const ledgerRs = await env.app.context.db.client.execute({
      sql: "SELECT amount FROM player_consume_ledger WHERE player_id = ? AND product_kind = 'practice_exchange_gold'",
      args: [player.playerId],
    });
    expect(ledgerRs.rows).toHaveLength(1);
    expect(Number((ledgerRs.rows[0] as Record<string, unknown>).amount)).toBe(25); // ref: practice_exchange_golds times=1 gold=25

    // 第 2 次走元宝：goldTimes=1 -> times=2（gold=50）；下一档 id=2 -> rate=30
    const res2 = await postExchange(env, player.headers, 'gold', {}, SEED_CRI_0);
    expect(res2.statusCode).toBe(200);
    const b2 = PracticeExchangeActionResponseSchema.parse(res2.json());
    expect(b2.goldCost).toBe(50); // ref: practice_exchange_golds times=2 gold=50
    expect(b2.expCost).toBe(expCostOf(row90, 30)); // ref: practice_exchange_rates id=2 rate=30
    expect(b2.goldTimes).toBe(2);

    // 再补 7 次经验（累计 expTimes=7 + goldTimes=2 = 9）
    for (let i = 0; i < 7; i += 1) {
      const r = await postExchange(env, player.headers, 'exp', {}, SEED_CRI_0);
      expect(r.statusCode).toBe(200);
    }
    const s9 = await readState(env, player.headers);
    expect(s9).toMatchObject({
      expTimes: 7,
      goldTimes: 2,
      expRemaining: 1,
      goldRemaining: 1,
      ratePct: 250, // ref: practice_exchange_rates id=10 rate=250
    });

    // 第 10 次成功，第 11 次经验与元宝均 409 CONFLICT 且零变化
    const r10 = await postExchange(env, player.headers, 'exp', {});
    expect(r10.statusCode).toBe(200);
    const beforeLimitAssets = await readPlayerAssets(env, player.playerId);

    const r11Exp = await postExchange(env, player.headers, 'exp');
    expect(r11Exp.statusCode).toBe(409);
    expect(r11Exp.json().code).toBe('CONFLICT');
    const r11Gold = await postExchange(env, player.headers, 'gold');
    expect(r11Gold.statusCode).toBe(409);
    expect(r11Gold.json().code).toBe('CONFLICT');

    const afterLimitAssets = await readPlayerAssets(env, player.playerId);
    expect(afterLimitAssets).toEqual(beforeLimitAssets);
    const sAfter = await readState(env, player.headers);
    expect(sAfter).toMatchObject({ expTimes: 8, goldTimes: 2, expRemaining: 0, goldRemaining: 0, ratePct: null });
    expect(sAfter.nextExpCost).toBeNull();
    expect(sAfter.nextGoldCost).toBeNull();
  });

  it('铜钱兑换：按 level 88..110 + times=moneyTimes+1 匹配、无暴击，20 次上限 409；等级门槛校验', async () => {
    const env = await openApp();
    const player = await loginAtLevel(env, { level: 90 });

    const row1 = findPracticeMoneyRow(env.pack, 90, 0)!;
    const before1 = await readPlayerAssets(env, player.playerId);
    const r1 = await postExchange(env, player.headers, 'copper', {}, SEED_CRI_2);
    expect(r1.statusCode).toBe(200);
    const b1 = PracticeExchangeActionResponseSchema.parse(r1.json());
    expect(b1).toMatchObject({
      kind: 'copper',
      expCost: 0,
      goldCost: 0,
      moneyCost: row1.money,
      cri: 0,
      basePractice: row1.practice,
      practiceGained: row1.practice,
      expTimes: 0,
      goldTimes: 0,
      moneyTimes: 1,
    });
    const after1 = await readPlayerAssets(env, player.playerId);
    expect(after1.copper).toBe(before1.copper - row1.money);
    expect(after1.practice).toBe(before1.practice + row1.practice);

    // 再打满剩余 19 次
    for (let i = 1; i < 20; i += 1) {
      const row = findPracticeMoneyRow(env.pack, 90, i)!;
      const r = await postExchange(env, player.headers, 'copper');
      expect(r.statusCode).toBe(200);
      const b = PracticeExchangeActionResponseSchema.parse(r.json());
      expect(b.moneyCost).toBe(row.money);
      expect(b.practiceGained).toBe(row.practice);
      expect(b.moneyTimes).toBe(i + 1);
    }
    const beforeLimit = await readState(env, player.headers);
    expect(beforeLimit).toMatchObject({ moneyTimes: 20, copperRemaining: 0, nextMoneyCost: null });

    const r21 = await postExchange(env, player.headers, 'copper');
    expect(r21.statusCode).toBe(409);
    expect(r21.json().code).toBe('CONFLICT');
    expect((await readState(env, player.headers)).moneyTimes).toBe(20);

    // >110 等级 clamp 到 110 行；<88 铜钱兑换拒绝；<60 经验兑换拒绝
    const high = await loginAtLevel(env, { level: 125 });
    const highState = await readState(env, high.headers);
    const expected110Row = findPracticeMoneyRow(env.pack, 110, 0)!;
    expect(highState.nextMoneyCost).toBe(expected110Row.money);
    const rHigh = await postExchange(env, high.headers, 'copper');
    expect(rHigh.statusCode).toBe(200);
    expect(PracticeExchangeActionResponseSchema.parse(rHigh.json()).moneyCost).toBe(
      expected110Row.money,
    );

    const lowCopper = await loginAtLevel(env, { level: 80 });
    const rLowCopper = await postExchange(env, lowCopper.headers, 'copper');
    expect(rLowCopper.statusCode).toBe(400);
    expect(rLowCopper.json().code).toBe('PREREQUISITE_NOT_MET');

    const lowExp = await loginAtLevel(env, { level: 59 });
    const rLowExp = await postExchange(env, lowExp.headers, 'exp');
    expect(rLowExp.statusCode).toBe(400);
    expect(rLowExp.json().code).toBe('PREREQUISITE_NOT_MET');
  });

  it('跨 UTC 日自动重置每日计数（新 date_key 新行，旧行保留）', async () => {
    let now = Date.UTC(2026, 11, 28, 23, 30, 0);
    const env = await openApp(() => now, () => SEED_CRI_0);
    const player = await loginAtLevel(env, { level: 90 });

    for (const kind of ['exp', 'gold', 'copper'] as const) {
      const r = await postExchange(env, player.headers, kind);
      expect(r.statusCode).toBe(200);
    }
    const sDay1 = await readState(env, player.headers);
    expect(sDay1).toMatchObject({ expTimes: 1, goldTimes: 1, moneyTimes: 1 });

    now += 2 * 3600_000; // 2026-12-29T01:30:00Z，跨 UTC 零点
    const sDay2 = await readState(env, player.headers);
    expect(sDay2).toMatchObject({
      expTimes: 0,
      goldTimes: 0,
      moneyTimes: 0,
      expRemaining: 10,
      copperRemaining: 20,
      ratePct: 10, // ref: practice_exchange_rates id=1 rate=10
    });

    const rDay2 = await postExchange(env, player.headers, 'exp');
    expect(rDay2.statusCode).toBe(200);
    const bDay2 = PracticeExchangeActionResponseSchema.parse(rDay2.json());
    expect(bDay2).toMatchObject({ expTimes: 1, goldTimes: 0, moneyTimes: 0, cri: 0 });
    expect(bDay2.expCost).toBe(
      expCostOf(findPracticeLevelRow(env.pack, 90)!, 10), // ref: practice_exchange_rates id=1 rate=10
    );

    const dailyRows = await env.app.context.db.client.execute({
      sql: 'SELECT date_key, exp_times FROM player_practice_exchange_daily WHERE player_id = ? ORDER BY date_key',
      args: [player.playerId],
    });
    expect(dailyRows.rows.map((r) => [String(r.date_key), Number(r.exp_times)])).toEqual([
      ['2026-12-28', 1],
      ['2026-12-29', 1],
    ]);
  });

  it('经验不足 / 元宝不足（含经验充足时）/ 铜钱不足均返回 400 INSUFFICIENT_RESOURCES 且资产与计数零变化（完整回滚）', async () => {
    const env = await openApp();

    // 1) 经验不足
    const expPoor = await loginAtLevel(env, { level: 90, exp: 100 });
    const beforeExpPoor = await readState(env, expPoor.headers);
    const rExp = await postExchange(env, expPoor.headers, 'exp', {}, SEED_CRI_2);
    expect(rExp.statusCode).toBe(400);
    expect(rExp.json().code).toBe('INSUFFICIENT_RESOURCES');
    const afterExpPoor = await readState(env, expPoor.headers);
    expect(afterExpPoor).toEqual(beforeExpPoor);

    // 2) 元宝不足（经验充足，验证经验也未被部分扣掉）
    const goldPoor = await loginAtLevel(env, { level: 90, exp: 50_000_000, gold: 10 });
    const beforeGoldPoorState = await readState(env, goldPoor.headers);
    const beforeGoldPoorAssets = await readPlayerAssets(env, goldPoor.playerId);
    const rGold = await postExchange(env, goldPoor.headers, 'gold', {}, SEED_CRI_2);
    expect(rGold.statusCode).toBe(400);
    expect(rGold.json().code).toBe('INSUFFICIENT_RESOURCES');
    expect(await readState(env, goldPoor.headers)).toEqual(beforeGoldPoorState);
    expect(await readPlayerAssets(env, goldPoor.playerId)).toEqual(beforeGoldPoorAssets);

    // 3) 铜钱不足
    const copperPoor = await loginAtLevel(env, { level: 90, copper: 10 });
    const beforeCopperPoorState = await readState(env, copperPoor.headers);
    const beforeCopperPoorAssets = await readPlayerAssets(env, copperPoor.playerId);
    const rCopper = await postExchange(env, copperPoor.headers, 'copper', {}, SEED_CRI_2);
    expect(rCopper.statusCode).toBe(400);
    expect(rCopper.json().code).toBe('INSUFFICIENT_RESOURCES');
    expect(await readState(env, copperPoor.headers)).toEqual(beforeCopperPoorState);
    expect(await readPlayerAssets(env, copperPoor.playerId)).toEqual(beforeCopperPoorAssets);
  });
});
