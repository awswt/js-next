/**
 * Wave 6C · T6C-8 高级招募任务线（明月 / 赵云）服务端验收测试。
 *
 * 权威出处（2026-12-29 重导真源，见 js-origin/extracted/tables/README）：
 * - data/tables/seed/wave6c-premium-quests.json：premium_quests 9 行、
 *   premium_general_quests（模板 22 起 1 共 3 步；模板 69 起 4 共 5 步）、premium_purple_gens 3 行；
 * - js-origin/source/.../PremiumUI.cs（0x365/0x367/0x376/0x377/0x3B4/0x3B5/0x729 与 CSPremiumGen_0x338）。
 *
 * P0-2：积分/进度只经真实公开玩法接口（WP21 活动战斗 incr +10）积累，资源经公开 HTTP 路由
 * （/api/v1/admin/grant 运营通道、/api/v1/soul/harvest 聚魂、/capital/buildings 升级、/recruit 招募）获取，
 * 本测试不做任何 DB 注资或 currencies.add 注入。
 */
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import {
  AuthResponseSchema,
  HeroLevelUpResponseSchema,
  PlayerStateResponseSchema,
  PremiumQuestActionResponseSchema,
  PremiumQuestStateResponseSchema,
  RecruitResponseSchema,
  Wp9GeneralQuestActionResponseSchema,
  Wp9GeneralQuestsResponseSchema,
  Wp9SoulMutationResponseSchema,
} from '@js/shared';
import { buildApp } from '../app.js';
import { ensureWave6cGuildCitySchema } from '../db/wave6c-guild-city.schema.js';

const TEST_SECRET = 'wave6c-premium-quests-test-secret-0123456789';
const ADMIN_KEY = 'wave6c-premium-admin-test-key';
/** UTC 20:00，跨 12h 后为次日，用于同时验证跨日 date_key。 */
const BASE_NOW = Date.UTC(2026, 11, 29, 20, 0, 0);

let previousAdminKey: string | undefined;
beforeAll(() => {
  previousAdminKey = process.env.ADMIN_CONSOLE_KEY;
  process.env.ADMIN_CONSOLE_KEY = ADMIN_KEY;
});
afterAll(() => {
  if (previousAdminKey === undefined) delete process.env.ADMIN_CONSOLE_KEY;
  else process.env.ADMIN_CONSOLE_KEY = previousAdminKey;
});

const apps = new Set<FastifyInstance>();

interface Harness {
  app: FastifyInstance;
  playerId: string;
  headers: Record<string, string>;
  now: { value: number };
}

async function openHarness(): Promise<Harness> {
  const now = { value: BASE_NOW };
  let seedCounter = 0;
  const app = await buildApp({
    logger: false,
    databaseUrl: ':memory:',
    jwtSecret: TEST_SECRET,
    now: () => now.value,
    // 固定序列 180..199：将魂抽取 total=200 时 roll∈[180,200) 命中 purple
    // ref: soul_type_start criteria level8 {blue:180,purple:20}（general_soul_start_rates）
    seedGenerator: () => 180 + (seedCounter++ % 20),
    authRateLimit: false,
    gmEnabled: false,
    gmAccount: false,
    redisUrl: null,
  });
  apps.add(app);
  await ensureWave6cGuildCitySchema(app.context.db);
  const res = await app.inject({ method: 'POST', url: '/api/v1/auth/guest', payload: {} });
  expect(res.statusCode).toBe(201);
  const auth = AuthResponseSchema.parse(res.json());
  return {
    app,
    playerId: auth.playerId,
    headers: { authorization: `Bearer ${auth.token}` },
    now,
  };
}

afterEach(async () => {
  for (const app of [...apps]) {
    apps.delete(app);
    await app.close().catch(() => undefined);
  }
});

function errorCode(res: { body: string }): string {
  return (JSON.parse(res.body) as { code?: string }).code ?? '';
}

function expectError(res: { statusCode: number; body: string }, code: string): void {
  expect(res.statusCode, res.body).not.toBe(200);
  expect(errorCode(res), res.body).toBe(code);
}

async function scalar(h: Harness, sqlText: string, args: Array<string | number | null> = []): Promise<number> {
  const res = await h.app.context.db.client.execute({ sql: sqlText, args });
  return Number(Object.values((res.rows[0] ?? {}) as Record<string, unknown>)[0] ?? 0);
}

async function textScalar(h: Harness, sqlText: string, args: Array<string | number | null> = []): Promise<string> {
  const res = await h.app.context.db.client.execute({ sql: sqlText, args });
  return String(Object.values((res.rows[0] ?? {}) as Record<string, unknown>)[0] ?? '');
}

async function readCurrency(h: Harness, currency: string): Promise<number> {
  return scalar(h, 'SELECT amount FROM wp7_player_currencies WHERE player_id = ? AND currency = ?', [
    h.playerId,
    currency,
  ]);
}

async function readItem(h: Harness, itemId: string): Promise<number> {
  return scalar(
    h,
    'SELECT COALESCE(SUM(quantity),0) AS q FROM player_inventory WHERE player_id = ? AND item_id = ?',
    [h.playerId, itemId],
  );
}

async function readReputation(h: Harness): Promise<number> {
  const exists = await scalar(
    h,
    "SELECT COUNT(*) AS c FROM sqlite_master WHERE type = 'table' AND name = 'player_reputation'",
  );
  if (!exists) return 0;
  return scalar(h, 'SELECT reputation FROM player_reputation WHERE player_id = ?', [h.playerId]);
}

async function readSouls(h: Harness): Promise<{ blue: number; purple: number; orange: number; red: number }> {
  const res = await h.app.context.db.client.execute({
    sql: 'SELECT COALESCE(SUM(blue),0) AS blue, COALESCE(SUM(purple),0) AS purple, COALESCE(SUM(orange),0) AS orange, COALESCE(SUM(red),0) AS red FROM player_souls WHERE player_id = ?',
    args: [h.playerId],
  });
  const row = (res.rows[0] ?? {}) as Record<string, unknown>;
  return {
    blue: Number(row.blue ?? 0),
    purple: Number(row.purple ?? 0),
    orange: Number(row.orange ?? 0),
    red: Number(row.red ?? 0),
  };
}

async function readPlayerColumn(
  h: Harness,
  column: 'gold' | 'copper' | 'friendship' | 'level' | 'stamina',
): Promise<number> {
  return scalar(h, `SELECT ${column} AS v FROM players WHERE id = ?`, [h.playerId]);
}

async function readDateKey(h: Harness, line: string): Promise<string> {
  return textScalar(h, 'SELECT date_key FROM player_premium_quests WHERE player_id = ? AND quest_line = ?', [
    h.playerId,
    line,
  ]);
}

async function adminGrant(h: Harness, rewards: Array<Record<string, unknown>>): Promise<void> {
  const res = await h.app.inject({
    method: 'POST',
    url: '/api/v1/admin/grant',
    headers: { ...h.headers, 'x-admin-key': ADMIN_KEY },
    payload: { playerId: h.playerId, rewards },
  });
  expect(res.statusCode, res.body).toBe(200);
}

async function getState(h: Harness) {
  const res = await h.app.inject({ method: 'GET', url: '/api/v1/premium-quests/state', headers: h.headers });
  expect(res.statusCode, res.body).toBe(200);
  return PremiumQuestStateResponseSchema.parse(res.json());
}

async function advance(h: Harness, line: string) {
  return h.app.inject({
    method: 'POST',
    url: `/api/v1/premium-quests/${line}/advance`,
    headers: h.headers,
    payload: {},
  });
}

async function payGold(h: Harness, line: string) {
  return h.app.inject({
    method: 'POST',
    url: `/api/v1/premium-quests/${line}/gold`,
    headers: h.headers,
    payload: {},
  });
}

async function claimPurple(h: Harness, line: string) {
  return h.app.inject({
    method: 'POST',
    url: `/api/v1/premium-quests/${line}/claim`,
    headers: h.headers,
    payload: {},
  });
}

async function wp21GeneralAction(h: Harness, questId: number, action: 'challenge' | 'claim') {
  return h.app.inject({
    method: 'POST',
    url: '/api/v1/general-quests',
    headers: h.headers,
    payload: { questId, action },
  });
}

async function wp21State(h: Harness) {
  const res = await h.app.inject({ method: 'GET', url: '/api/v1/general-quests', headers: h.headers });
  expect(res.statusCode, res.body).toBe(200);
  return Wp9GeneralQuestsResponseSchema.parse(res.json());
}

async function playerSnapshot(h: Harness) {
  const res = await h.app.inject({ method: 'GET', url: '/api/v1/player/state', headers: h.headers });
  expect(res.statusCode, res.body).toBe(200);
  return PlayerStateResponseSchema.parse(res.json());
}

function lineOf(state: Awaited<ReturnType<typeof getState>>, line: 'mingyue' | 'zhaoyun') {
  const found = state.lines.find((item) => item.line === line);
  expect(found, `line ${line}`).toBeTruthy();
  return found!;
}

function parseAction(res: { statusCode: number; body: string }) {
  expect(res.statusCode, res.body).toBe(200);
  return PremiumQuestActionResponseSchema.parse(JSON.parse(res.body) as unknown);
}

/**
 * 真实公开玩法准备：
 * - admin/grant 合法运营通道注入金币/铜钱/经验/任务所需道具（不直接写 DB、不 currencies.add）；
 * - 主公经验升到 ≥80 解锁聚魂限定模式；
 * - 主殿加速升级满 30 级提高主将等级上限；
 * - 主将升级增强活动战斗胜率。
 */
async function prepareStrongAccount(h: Harness): Promise<void> {
  await adminGrant(h, [
    { type: 'PLAYER_EXP', amount: 500_000_000 },
    { type: 'COPPER', amount: 3_000_000_000 },
    { type: 'GOLD', amount: 50_000 },
    { type: 'ITEM', itemId: 'item_mat_enhance_stone', amount: 400 },
  ]);
  let snap = await playerSnapshot(h);
  for (let i = 0; i < 5 && snap.player.level < 80; i += 1) {
    await adminGrant(h, [{ type: 'PLAYER_EXP', amount: 100_000_000 }]);
    snap = await playerSnapshot(h);
  }
  expect(snap.player.level).toBeGreaterThanOrEqual(80);

  // 主殿加速升级到 30 级（真实建筑升级接口；铜钱来自 admin/grant 合法运营通道）
  for (let i = 0; i < 40; i += 1) {
    snap = await playerSnapshot(h);
    const hall = snap.buildings.find((b) => b.buildingType === 'MAIN_HALL');
    expect(hall, '主殿应存在').toBeTruthy();
    if ((hall?.level ?? 0) >= 30) break;
    const res = await h.app.inject({
      method: 'POST',
      url: '/api/v1/capital/buildings/MAIN_HALL/upgrade',
      headers: h.headers,
      payload: { accelerate: true },
    });
    expect(res.statusCode, res.body).toBe(200);
  }
  snap = await playerSnapshot(h);
  expect(snap.buildings.find((b) => b.buildingType === 'MAIN_HALL')?.level).toBe(30);

  // 全队升级到主殿等级上限（WP21 活动战斗按真实阵容演算，不能只靠单将）
  for (const hero of snap.heroes) {
    for (let i = 0; i < 20; i += 1) {
      const res = await h.app.inject({
        method: 'POST',
        url: `/api/v1/heroes/${hero.id}/level-up`,
        headers: h.headers,
        payload: { steps: 50 },
      });
      if (res.statusCode === 200) {
        HeroLevelUpResponseSchema.parse(res.json());
      } else {
        break;
      }
    }
  }
}

/** 通过真实聚魂玩法获得紫色将魂：限定模式 9（100 抽 / 5,000,000 铜钱）。 */
async function harvestPurple(h: Harness, times: number): Promise<void> {
  for (let i = 0; i < times; i += 1) {
    const res = await h.app.inject({
      method: 'POST',
      url: '/api/v1/soul/harvest',
      headers: h.headers,
      payload: { gatherMode: 9 },
    });
    expect(res.statusCode, res.body).toBe(200);
    const outcome = Wp9SoulMutationResponseSchema.parse(res.json());
    expect(outcome.gained.purple).toBe(100);
  }
}

/** WP21 活动战斗胜场：胜利真实触发 incrementPremiumActivity（进度 +10 / 积分 +10）。 */
async function winWp21Battles(h: Harness, questId: number, winsNeeded: number): Promise<void> {
  let wins = 0;
  for (let attempt = 0; attempt < 40 && wins < winsNeeded; attempt += 1) {
    const res = await wp21GeneralAction(h, questId, 'challenge');
    if (res.statusCode === 200) {
      const outcome = Wp9GeneralQuestActionResponseSchema.parse(res.json());
      if (outcome.won) {
        wins += 1;
        continue;
      }
    } else if (errorCode(res) === 'STAMINA_INSUFFICIENT') {
      // 真实体力恢复：每 5 分钟 +1（player_state 惰性结算；跨 1 小时 +12）
      h.now.value += 3600 * 1000;
      const refreshed = await playerSnapshot(h);
      expect(refreshed.player.stamina).toBeGreaterThanOrEqual(10);
      continue;
    } else {
      expect(res.statusCode, res.body).toBe(200);
    }
  }
  expect(wins, `WP21 quest ${questId} 需取得 ${winsNeeded} 场胜利`).toBe(winsNeeded);
}

describe('Wave 6C T6C-8 高级招募任务线（2026-12-29 重导真源）', () => {
  it('state 按重导真源返回明月(id1..3)/赵云(id4..8)步骤、元宝档与紫将三档（倍率 10/100/1000）', async () => {
    const h = await openHarness();
    const state = await getState(h);
    expect(state.serverTime).toBe(BASE_NOW);
    expect(state.lines).toHaveLength(2);

    const mingyue = lineOf(state, 'mingyue');
    const zhaoyun = lineOf(state, 'zhaoyun');

    // ref: premium_general_quests 新真源 [{idgeneral_template:22,quest_startid:1,quest_maxstep:3},{69,4,5}]
    // ref: seed/heroes.json hero_gen_22 明月、hero_gen_69 赵云；PremiumUI.cs 0x365/0x729 按 startid 连续取 maxstep 行
    expect(mingyue.generalTemplateId).toBe(22);
    expect(mingyue.generalName).toBe('明月');
    expect(mingyue.steps.map((s) => s.questId)).toEqual([1, 2, 3]);
    expect(zhaoyun.generalTemplateId).toBe(69);
    expect(zhaoyun.generalName).toBe('赵云');
    expect(zhaoyun.steps.map((s) => s.questId)).toEqual([4, 5, 6, 7, 8]);
    expect(mingyue.currentStep).toBe(0);
    expect(zhaoyun.currentStep).toBe(0);

    // ref: premium_quests#1 {need_treasure:4,need_amount:100000,award_treasure:18,award_amount:500,friendship:30,gold_cost:50}
    expect(mingyue.steps[0]).toMatchObject({
      needTreasure: 4,
      needKind: 'spend',
      needAmount: 100000,
      awardTreasure: 18,
      awardKind: 'resource',
      awardAmount: 500,
      friendship: 30,
      goldCost: 50,
    });
    // ref: premium_quests#2 {need_treasure:10,need_amount:200,award_treasure:8,award_amount:150000,friendship:20,gold_cost:100}
    expect(mingyue.steps[1]).toMatchObject({
      needTreasure: 10,
      needAmount: 200,
      awardTreasure: 8,
      awardAmount: 150000,
      friendship: 20,
      goldCost: 100,
    });
    // ref: premium_quests#3 {need_treasure:39,need_amount:6000,award_treasure 缺省=0 武将,award_param:211,award_amount:1,gold_cost:1600}
    expect(mingyue.steps[2]).toMatchObject({
      needTreasure: 39,
      needAmount: 6000,
      awardKind: 'general',
      awardParam: 211,
      awardAmount: 1,
      friendship: 10,
      goldCost: 1600,
    });
    expect(mingyue.steps[2]?.awardLabel).toContain('武将');

    // ref: premium_quests#4 need_treasure=255(活动积分)×70 award18×1000 gold_cost=500
    expect(zhaoyun.steps[0]).toMatchObject({
      needTreasure: 255,
      needKind: 'points',
      needAmount: 70,
      awardTreasure: 18,
      awardAmount: 1000,
      goldCost: 500,
    });
    // ref: premium_quests#5 need_treasure 缺省=0 → 原版读取为累计活动进度，need_amount=69；gold_cost=500
    expect(zhaoyun.steps[1]).toMatchObject({
      needTreasure: null,
      needKind: 'progress',
      needAmount: 69,
      awardTreasure: 18,
      awardAmount: 1000,
      goldCost: 500,
    });
    // ref: premium_quests#6 need10×3000 award18×5000 gold_cost=1000
    expect(zhaoyun.steps[2]).toMatchObject({
      needTreasure: 10,
      needKind: 'spend',
      needAmount: 3000,
      awardTreasure: 18,
      awardAmount: 5000,
      goldCost: 1000,
    });
    // ref: premium_quests#7 need40×2000 award_treasure=255（原版空奖励哨兵）gold_cost=2000
    expect(zhaoyun.steps[3]).toMatchObject({
      needTreasure: 40,
      needAmount: 2000,
      awardTreasure: 255,
      awardKind: 'none',
      goldCost: 2000,
    });
    // ref: premium_quests#8 need255×70 award_treasure 缺省=0 武将 param234×1 gold_cost 缺省 → 无元宝档
    expect(zhaoyun.steps[4]).toMatchObject({
      needTreasure: 255,
      needKind: 'points',
      needAmount: 70,
      awardKind: 'general',
      awardParam: 234,
      awardAmount: 1,
      goldCost: 0,
      goldPaid: false,
    });

    // ref: premium_purple_gens 2026-12-29 重导真源 [{num1,type9,amount10},{num2,type10,amount100},{num3,type30,amount1000}]
    expect(state.purpleGens).toEqual([
      { num: 1, type: 9, amount: 10 },
      { num: 2, type: 10, amount: 100 },
      { num: 3, type: 30, amount: 1000 },
    ]);
    const tiers = state.purpleMilestone.tiers;
    expect(tiers.map((t) => [t.num, t.type, t.amount])).toEqual([
      [1, 9, 10],
      [2, 10, 100],
      [3, 30, 1000],
    ]);
    // ref: wp7-economy ORIGINAL_TREASURE_REWARD_SPECS：9→灵兽仙果、10→强化石、30→铭石；UI 不得出现 raw 枚举
    expect(tiers[0]!.typeLabel).toContain('灵兽仙果');
    expect(tiers[1]!.typeLabel).toContain('强化石');
    expect(tiers[2]!.typeLabel).toContain('铭石');
    for (const tier of tiers) expect(tier.typeLabel).not.toMatch(/#\d+/);
    expect(state.purpleMilestone.allClaimed).toBe(false);
  });

  it('负例：未知线参数校验拒绝、0 积分推进拒绝且不写账本、元宝不足不扣费', async () => {
    const h = await openHarness();
    expectError(await advance(h, 'nope'), 'VALIDATION_ERROR');
    expectError(await payGold(h, 'nope'), 'VALIDATION_ERROR');

    // 赵云线首步需 70 活动积分，新账号 0 分 → 拒绝且不写 wp9_claims、不移动 step
    // ref: premium_quests#4 {need_treasure:255, need_amount:70}；PremiumUI.cs 0x376 sc_zhaoyun_quest L6232-6310 按 checkQuestNeed 校验活动积分不足拒绝
    const denied = await advance(h, 'zhaoyun');
    expectError(denied, 'INSUFFICIENT_RESOURCES');
    expect(await scalar(h, 'SELECT COUNT(*) AS c FROM wp9_claims WHERE player_id = ?', [h.playerId])).toBe(0);
    expect(lineOf(await getState(h), 'zhaoyun').currentStep).toBe(0);

    // 元宝档余额不足：赵云首步 gold_cost=500（新账号初始元宝 <500）→ 拒绝
    // ref: premium_quests#4 gold_cost=500；PremiumUI.cs 0x377 sc_zhaoyun_quest_gold L6314-6375 校验元宝余额不足拒绝
    const goldBefore = await readPlayerColumn(h, 'gold');
    expect(goldBefore).toBeLessThan(500);
    expectError(await payGold(h, 'zhaoyun'), 'INSUFFICIENT_RESOURCES');
    expect(await readPlayerColumn(h, 'gold')).toBe(goldBefore);
    expect(lineOf(await getState(h), 'zhaoyun').currentStep).toBe(0);
  });

  it('元宝档：gold_cost>0 步按原表扣元宝发奖落账；余额不足/重复领取拒绝', async () => {
    const h = await openHarness();
    await adminGrant(h, [{ type: 'GOLD', amount: 300 }]);
    const before = await playerSnapshot(h);

    // ref: premium_quests#1 gold_cost=50；PremiumUI.cs 0x367 sc_mingyue_quest_gold L5950-6010 扣 gold_cost 并发放 award_treasure=18×500 声望
    const paid = parseAction(await payGold(h, 'mingyue'));
    expect(paid.goldSpent).toBe(50);
    expect(paid.step).toBe(1);
    expect(paid.rewards).toEqual(
      expect.arrayContaining([expect.objectContaining({ type: 'CURRENCY', currencyId: 'reputation', amount: 500 })]),
    );
    const afterPay = await playerSnapshot(h);
    expect(afterPay.player.gold).toBe(before.player.gold - 50);
    expect(await readReputation(h)).toBe(500);
    const mine = lineOf(paid.state, 'mingyue');
    expect(mine.steps[0]).toMatchObject({ done: true, goldPaid: true });
    expect(mine.currentStep).toBe(1);
    expect(await readDateKey(h, 'mingyue')).toBe('2026-12-29');

    // 第二次元宝档（step1，gold_cost=100）真实支付：扣 100 元宝发经验 150000（不再发声望）
    const paid2 = parseAction(await payGold(h, 'mingyue'));
    expect(paid2.goldSpent).toBe(100);
    expect(paid2.step).toBe(2);
    expect(paid2.rewards).toEqual(
      expect.arrayContaining([expect.objectContaining({ type: 'PLAYER_EXP', amount: 150000 })]),
    );
    expect(await readPlayerColumn(h, 'gold')).toBe(before.player.gold - 150);
    expect(await readReputation(h)).toBe(500);

    // 第三次元宝档（step2，gold_cost=1600）余额不足 → 拒绝、不扣元宝、不发武将、不写 claim 键 '3'
    expect(await readPlayerColumn(h, 'gold')).toBeLessThan(1600);
    expectError(await payGold(h, 'mingyue'), 'INSUFFICIENT_RESOURCES');
    expect(await readPlayerColumn(h, 'gold')).toBe(before.player.gold - 150);
    expect(lineOf(await getState(h), 'mingyue').currentStep).toBe(2);
    expect(
      await scalar(
        h,
        "SELECT COUNT(*) AS c FROM wp9_claims WHERE player_id = ? AND claim_kind = 'premium_general_quest' AND claim_key = '3'",
        [h.playerId],
      ),
    ).toBe(0);
  });

  it('完整闭环（真实玩法路径）：明月 1..3 普通推进 + 赵云 4..7 元宝领取 + WP21 真实战斗积分 70 → 赵云 8 completed；跨日 date_key=2026-12-30', async () => {
    const h = await openHarness();
    await prepareStrongAccount(h);

    // 真实聚魂：限定模式 9 共 60 次 → 紫色将魂 6000
    // ref: general_soul_start_modes type9 {gather_rate:100, price:5000000, require_level:80}；
    // ref: general_soul_start_rates level8 {blue:180, purple:20}（getSoulWeights(gatherLevel)）
    await harvestPurple(h, 60);
    let souls = await readSouls(h);
    expect(souls.purple).toBe(6000);

    // ---------------- 明月线（模板 22，id 1..3）只走 6C 普通推进 ----------------
    const copperStart = await readPlayerColumn(h, 'copper');
    const friendshipStart = await readPlayerColumn(h, 'friendship');

    // ref: premium_quests#1 need_treasure=4 铜钱 100000；award 18×500 声望；friendship=30
    const m1 = parseAction(await advance(h, 'mingyue'));
    expect(m1.line).toBe('mingyue');
    expect(m1.step).toBe(1);
    expect(m1.goldSpent).toBe(0);
    expect(m1.rewards).toEqual(
      expect.arrayContaining([expect.objectContaining({ type: 'CURRENCY', currencyId: 'reputation', amount: 500 })]),
    );
    expect(await readPlayerColumn(h, 'copper')).toBe(copperStart - 100000);
    expect(await readReputation(h)).toBe(500);
    expect(await readPlayerColumn(h, 'friendship')).toBe(friendshipStart + 30);

    // ref: premium_quests#2 need_treasure=10 强化石×200（award 8×150000 经验值）；friendship=20
    const m2 = parseAction(await advance(h, 'mingyue'));
    expect(m2.step).toBe(2);
    expect(m2.rewards).toEqual(
      expect.arrayContaining([expect.objectContaining({ type: 'PLAYER_EXP', amount: 150000 })]),
    );
    // ref: ORIGINAL_TREASURE_REWARD_SPECS 10 → ITEM item_mat_enhance_stone（强化石为道具栏实体，非钱包）
    expect(await readItem(h, 'item_mat_enhance_stone')).toBe(200);
    expect(await readReputation(h)).toBe(500);
    expect(await readPlayerColumn(h, 'friendship')).toBe(friendshipStart + 50);

    // ref: premium_quests#3 need_treasure=39 紫魂×6000；award 缺省=0 武将 param211×1；friendship=10
    const m3 = parseAction(await advance(h, 'mingyue'));
    expect(m3.step).toBe(3);
    expect(m3.completed).toBe(true);
    expect(m3.rewards).toEqual(
      expect.arrayContaining([expect.objectContaining({ type: 'CURRENCY', currencyId: 'hero:hero_gen_211', amount: 1 })]),
    );
    souls = await readSouls(h);
    expect(souls.purple).toBe(0);
    expect(await readPlayerColumn(h, 'friendship')).toBe(friendshipStart + 60);
    const mingyueDone = lineOf(m3.state, 'mingyue');
    expect(mingyueDone.completed).toBe(true);
    expect(mingyueDone.currentStep).toBe(3);
    expect((await playerSnapshot(h)).heroes.some((hero) => hero.templateId === 'hero_gen_211')).toBe(true);

    // 已完成后继续推进拒绝
    expectError(await advance(h, 'mingyue'), 'PREREQUISITE_NOT_MET');

    // ---------------- 赵云线（模板 69，id 4..8）：4..7 元宝档，8 真实 WP21 战斗积分 ----------------
    const goldBeforeZhaoyun = await readPlayerColumn(h, 'gold');
    // ref: premium_quests#4 gold_cost=500，award 18×1000 声望
    const z4 = parseAction(await payGold(h, 'zhaoyun'));
    expect(z4).toMatchObject({ line: 'zhaoyun', step: 1, goldSpent: 500 });
    expect(z4.rewards).toEqual(
      expect.arrayContaining([expect.objectContaining({ type: 'CURRENCY', currencyId: 'reputation', amount: 1000 })]),
    );
    expect(await readReputation(h)).toBe(1500);

    // ref: premium_quests#5 gold_cost=500，award 18×1000 声望（元宝档替代普通进度条件）
    const z5 = parseAction(await payGold(h, 'zhaoyun'));
    expect(z5).toMatchObject({ step: 2, goldSpent: 500 });
    expect(z5.rewards).toEqual(
      expect.arrayContaining([expect.objectContaining({ type: 'CURRENCY', currencyId: 'reputation', amount: 1000 })]),
    );
    expect(await readReputation(h)).toBe(2500);

    // ref: premium_quests#6 gold_cost=1000，award 18×5000 声望
    const z6 = parseAction(await payGold(h, 'zhaoyun'));
    expect(z6).toMatchObject({ step: 3, goldSpent: 1000 });
    expect(z6.rewards).toEqual(
      expect.arrayContaining([expect.objectContaining({ type: 'CURRENCY', currencyId: 'reputation', amount: 5000 })]),
    );
    expect(await readReputation(h)).toBe(7500);

    // ref: premium_quests#7 gold_cost=2000，award_treasure=255 原版空奖励（不产生资产）
    const z7 = parseAction(await payGold(h, 'zhaoyun'));
    expect(z7).toMatchObject({ step: 4, goldSpent: 2000 });
    expect(z7.rewards).toEqual([]);
    expect(await readPlayerColumn(h, 'gold')).toBe(goldBeforeZhaoyun - 4000);
    expect(await readReputation(h)).toBe(7500);

    // ref: premium_quests#8 gold_cost 缺省 → 无元宝档，必须禁用（不可当 0 元宝免费领取）
    expectError(await payGold(h, 'zhaoyun'), 'PREREQUISITE_NOT_MET');

    // WP21 真实活动战斗：claim 键 '6' 已由 6C 写入，满足 WP21 旧链 100008 的前置。
    // ref: premium_quests#8 need_treasure=255（活动积分）×70；P0-2 要求积分仅经 WP21 真实活动战斗累积，不直接注资
    let wpState = await wp21State(h);
    let battleRounds = 0;
    while (wpState.premiumQuestPoints < 70 && battleRounds < 14) {
      await winWp21Battles(h, 100008, 1);
      battleRounds += 1;
      wpState = await wp21State(h);
    }
    expect(
      wpState.premiumQuestPoints,
      `premium_quests#8 需 70 活动积分，当前仅 ${wpState.premiumQuestPoints}`,
    ).toBeGreaterThanOrEqual(70);

    // 跨日：UTC 20:00 → 次日 08:00（恢复体力并让状态写入次日 date_key）
    h.now.value = BASE_NOW + 12 * 3600 * 1000;
    const refreshed = await playerSnapshot(h);
    expect(refreshed.player.stamina).toBeGreaterThanOrEqual(10);
    await getState(h);

    // ref: premium_quests#8 need255 积分×70；award_treasure 缺省=0 武将 param234×1
    const z8 = parseAction(await advance(h, 'zhaoyun'));
    expect(z8.step).toBe(5);
    expect(z8.completed).toBe(true);
    expect(z8.rewards).toEqual(
      expect.arrayContaining([expect.objectContaining({ type: 'CURRENCY', currencyId: 'hero:hero_gen_234', amount: 1 })]),
    );
    expect(await readCurrency(h, 'premium_quest_points')).toBe(0);
    const zhaoyunDone = lineOf(z8.state, 'zhaoyun');
    expect(zhaoyunDone.completed).toBe(true);
    expect(zhaoyunDone.currentStep).toBe(5);
    expect((await playerSnapshot(h)).heroes.some((hero) => hero.templateId === 'hero_gen_234')).toBe(true);
    expectError(await advance(h, 'zhaoyun'), 'PREREQUISITE_NOT_MET');

    // P2-1：date_key 为 UTC ISO YYYY-MM-DD（utcDay(now)）且记录最近一次写操作所在 UTC 日；
    // 明月线最后写入在跨日前（getState 只读不写），赵云线写入在跨日后。
    const mingyueKey = await readDateKey(h, 'mingyue');
    const zhaoyunKey = await readDateKey(h, 'zhaoyun');
    expect(mingyueKey).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(zhaoyunKey).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(mingyueKey).toBe('2026-12-29');
    expect(zhaoyunKey).toBe('2026-12-30');

    // P1-3 反向去重：6C 已写 claim 键 1..8 → WP21 同原表行领取一律拒绝且不发奖不扣费
    const repBefore = await readReputation(h);
    const copperBeforeClaim = await readPlayerColumn(h, 'copper');
    const goldBeforeClaim = await readPlayerColumn(h, 'gold');
    expectError(await wp21GeneralAction(h, 100002, 'claim'), 'EVENT_ALREADY_CLAIMED');
    expectError(await wp21GeneralAction(h, 100004, 'claim'), 'EVENT_ALREADY_CLAIMED');
    expectError(await wp21GeneralAction(h, 100006, 'claim'), 'EVENT_ALREADY_CLAIMED');
    expectError(await wp21GeneralAction(h, 100008, 'claim'), 'EVENT_ALREADY_CLAIMED');
    expect(await readReputation(h)).toBe(repBefore);
    expect(await readPlayerColumn(h, 'copper')).toBe(copperBeforeClaim);
    expect(await readPlayerColumn(h, 'gold')).toBe(goldBeforeClaim + 0);
    const keys = await scalar(
      h,
      "SELECT COUNT(*) AS c FROM wp9_claims WHERE player_id = ? AND claim_kind = 'premium_general_quest'",
      [h.playerId],
    );
    expect(keys).toBe(8);
  }, 180_000);

  it('P2-1 date_key 统一为 utcDay(now) 生成的 UTC ISO YYYY-MM-DD，并在跨日后随写操作更新', async () => {
    // ref: premium_quests#1 need_treasure=4(COPPER)×100000；#2 need_treasure=10(ITEM item_mat_enhance_stone)×200
    // ref: premium_quests#4/#5 gold_cost=500；date_key 契约：UTC 日历日 YYYY-MM-DD（apps/server/src/lib/time.ts utcDay）
    const h = await openHarness();
    await adminGrant(h, [
      { type: 'COPPER', amount: 200_000 },
      { type: 'ITEM', itemId: 'item_mat_enhance_stone', amount: 200 },
      { type: 'GOLD', amount: 1_000 },
    ]);

    // UTC 2026-12-29 20:00 首次写入两线
    expect(parseAction(await advance(h, 'mingyue')).step).toBe(1);
    expect(parseAction(await payGold(h, 'zhaoyun')).goldSpent).toBe(500);
    expect(await readDateKey(h, 'mingyue')).toBe('2026-12-29');
    expect(await readDateKey(h, 'zhaoyun')).toBe('2026-12-29');

    // 跨 UTC 日（+12h → 2026-12-30 08:00）后再次写入两线
    h.now.value += 12 * 3600 * 1000;
    expect(parseAction(await advance(h, 'mingyue')).step).toBe(2);
    expect(parseAction(await payGold(h, 'zhaoyun')).goldSpent).toBe(500);
    const mingyueKey = await readDateKey(h, 'mingyue');
    const zhaoyunKey = await readDateKey(h, 'zhaoyun');
    expect(mingyueKey).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(zhaoyunKey).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(mingyueKey).toBe('2026-12-30');
    expect(zhaoyunKey).toBe('2026-12-30');
  });

  it('P1-3/R2-4 去重：WP21 先领原表行 2 后，6C 普通推进跳过该行（不扣费不发奖不卡步），后续步骤正常', async () => {
    const h = await openHarness();
    await adminGrant(h, [
      { type: 'COPPER', amount: 400_000 },
      { type: 'GOLD', amount: 1_000 },
      { type: 'ITEM', itemId: 'item_mat_enhance_stone', amount: 500 },
    ]);
    const copperStart = await readPlayerColumn(h, 'copper');
    const goldStart = await readPlayerColumn(h, 'gold');

    // ref: WP21 handlePremiumQuestAction（旧 wp9 表 row.id=2）need_treasure=4,need_amount=200000,gold_cost=100,award18×1000
    const wpClaim = await wp21GeneralAction(h, 100002, 'claim');
    expect(wpClaim.statusCode, wpClaim.body).toBe(200);
    const wpOutcome = Wp9GeneralQuestActionResponseSchema.parse(wpClaim.json());
    expect(wpOutcome.rewards).toEqual(
      expect.arrayContaining([expect.objectContaining({ type: 'CURRENCY', currencyId: 'reputation', amount: 1000 })]),
    );
    expect(await readPlayerColumn(h, 'copper')).toBe(copperStart - 200000);
    expect(await readPlayerColumn(h, 'gold')).toBe(goldStart - 100);
    expect(await readReputation(h)).toBe(1000);

    // 6C 明月第 1 步（原表行 1）不受影响，真实扣除铜钱 100000 并发 500 声望
    const m1 = parseAction(await advance(h, 'mingyue'));
    expect(m1.step).toBe(1);
    expect(await readPlayerColumn(h, 'copper')).toBe(copperStart - 300000);
    expect(await readReputation(h)).toBe(1500);

    // 6C 明月第 2 步（原表行 2）命中 WP21 已写 claim 键 '2'：跳过该行（不报错、不扣强化石、不发经验），step 推进到 2
    const stoneBefore = await readItem(h, 'item_mat_enhance_stone');
    const m2 = parseAction(await advance(h, 'mingyue'));
    expect(m2.step).toBe(2);
    expect(m2.rewards).toEqual([]);
    expect(await readItem(h, 'item_mat_enhance_stone')).toBe(stoneBefore);
    expect(await readReputation(h)).toBe(1500);
    expect(await readPlayerColumn(h, 'copper')).toBe(copperStart - 300000);
    expect((await playerSnapshot(h)).player.gold).toBe(goldStart - 100);
    const lineAfter = lineOf(m2.state, 'mingyue');
    expect(lineAfter.currentStep).toBe(2);
    expect(lineAfter.steps[1]?.done).toBe(true);
    expect(lineOf(await getState(h), 'mingyue').currentStep).toBe(2);
    // claim 键 '2' 仍只有 WP21 写入的 1 行，未重复发奖
    expect(
      await scalar(
        h,
        "SELECT COUNT(*) AS c FROM wp9_claims WHERE player_id = ? AND claim_kind = 'premium_general_quest' AND claim_key = '2'",
        [h.playerId],
      ),
    ).toBe(1);
  }, 120_000);

  it('P1-3/R2-4 去重：WP21 先领原表行 2 后，6C 元宝档命中已领行跳过（不扣元宝、不记 goldPaid、不发奖），下一步恢复正常', async () => {
    const h = await openHarness();
    await adminGrant(h, [
      { type: 'COPPER', amount: 300_000 },
      { type: 'GOLD', amount: 5_000 },
      { type: 'ITEM', itemId: 'item_mat_enhance_stone', amount: 200 },
    ]);
    // ref: WP21 旧表 row.id=2 → questId 100002；领取需扣 200000 铜钱/100 元宝并发 1000 声望
    const wpClaim = await wp21GeneralAction(h, 100002, 'claim');
    expect(wpClaim.statusCode, wpClaim.body).toBe(200);

    // 6C 明月行 1 正常推进（premium_quests#1：铜钱 100000 → 声望 500）
    expect(parseAction(await advance(h, 'mingyue')).step).toBe(1);
    const goldBefore = await readPlayerColumn(h, 'gold');
    const repBefore = await readReputation(h);

    // 元宝档指向同一行 2（gold_cost=100）：已被 WP21 领取 → 不扣元宝（goldSpent=0）、不发奖、不记 goldPaid，仅 step+1
    const skipped = parseAction(await payGold(h, 'mingyue'));
    expect(skipped).toMatchObject({ step: 2, goldSpent: 0, rewards: [] });
    expect(await readPlayerColumn(h, 'gold')).toBe(goldBefore);
    expect(await readReputation(h)).toBe(repBefore);
    const line = lineOf(skipped.state, 'mingyue');
    expect(line.currentStep).toBe(2);
    expect(line.steps[1]?.goldPaid).toBe(false);

    // 下一步（行 3，ref: premium_quests#3 gold_cost=1600、award_param=211 明月仙子×1）恢复正常元宝扣费与发奖
    const paid = parseAction(await payGold(h, 'mingyue'));
    expect(paid).toMatchObject({ step: 3, goldSpent: 1600, completed: true });
    expect(await readPlayerColumn(h, 'gold')).toBe(goldBefore - 1600);
    expect((await playerSnapshot(h)).heroes.some((hero) => hero.templateId === 'hero_gen_211')).toBe(true);
  }, 120_000);

  it('P1-3 去重反向：6C 先领原表行 2 后，WP21 同 row.id 领取拒绝且不发奖不扣费', async () => {
    const h = await openHarness();
    await adminGrant(h, [
      { type: 'COPPER', amount: 100_000 },
      { type: 'GOLD', amount: 1_000 },
      { type: 'ITEM', itemId: 'item_mat_enhance_stone', amount: 200 },
    ]);
    // 6C 正常推进明月行 1、2（ref: premium_quests#1/#2）
    expect(parseAction(await advance(h, 'mingyue')).step).toBe(1);
    expect(parseAction(await advance(h, 'mingyue')).step).toBe(2);
    expect(await readItem(h, 'item_mat_enhance_stone')).toBe(0);
    expect(await readReputation(h)).toBe(500);

    // WP21 claim 100002 已存在 claim 键 '2' → EVENT_ALREADY_CLAIMED，不扣铜钱/元宝、不发声望
    const repBefore = await readReputation(h);
    const copperBefore = await readPlayerColumn(h, 'copper');
    const goldBefore = await readPlayerColumn(h, 'gold');
    expectError(await wp21GeneralAction(h, 100002, 'claim'), 'EVENT_ALREADY_CLAIMED');
    expect(await readReputation(h)).toBe(repBefore);
    expect(await readPlayerColumn(h, 'copper')).toBe(copperBefore);
    expect(await readPlayerColumn(h, 'gold')).toBe(goldBefore);
    expect(
      await scalar(
        h,
        "SELECT COUNT(*) AS c FROM wp9_claims WHERE player_id = ? AND claim_kind = 'premium_general_quest' AND claim_key = '2'",
        [h.playerId],
      ),
    ).toBe(1);
  });

  it('P1-2 紫将里程碑：账号级三档逐档领取（9/10/30→灵兽仙果10/强化石100/铭石1000）、两线共用、三档后永久拒绝', async () => {
    const h = await openHarness();
    await prepareStrongAccount(h);

    // ref: PremiumUI.cs:4372-4378 color>=4 && idgeneral_template!=0；新号初始 3 将里主角云策(hero_main/GOD/isMainHero)不计，
    //      仅关羽/张飞（GOLD，非主角）计入 → 2 名
    let state = await getState(h);
    expect(state.purpleMilestone.ownedEligibleGenerals).toBe(2);

    // 通过真实聚贤馆招募（pool_gold 十连 880 元宝）拿到 ≥3 名金色及以上（非主角）武将
    let pulls = 0;
    while (state.purpleMilestone.ownedEligibleGenerals < 3 && pulls < 25) {
      const res = await h.app.inject({
        method: 'POST',
        url: '/api/v1/recruit',
        headers: h.headers,
        payload: { poolId: 'pool_gold', count: 10 },
      });
      expect(res.statusCode, res.body).toBe(200);
      RecruitResponseSchema.parse(res.json());
      pulls += 1;
      state = await getState(h);
    }
    expect(state.purpleMilestone.ownedEligibleGenerals).toBeGreaterThanOrEqual(3);
    expect(state.purpleMilestone.totalTiers).toBe(3);
    expect(state.purpleMilestone.canClaim).toBe(true);
    expect(state.purpleMilestone.nextNum).toBe(1);

    // ref: ORIGINAL_TREASURE_REWARD_SPECS 9→ITEM item_consumable_spirit_food（灵兽仙果）、
    // ref: 10→ITEM item_mat_enhance_stone（强化石）、30→CURRENCY stone（铭石）
    const foodBefore = await readItem(h, 'item_consumable_spirit_food');
    const stoneBefore = await readItem(h, 'item_mat_enhance_stone');
    const mingBefore = await readCurrency(h, 'stone');

    // 第 1 档：走 mingyue 线 → ref: premium_purple_gens num=1,type=9(灵兽仙果),amount=10
    const t1 = parseAction(await claimPurple(h, 'mingyue'));
    expect(t1.rewards).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ type: 'ITEM', itemId: 'item_consumable_spirit_food', amount: 10 }),
      ]),
    );
    expect(await readItem(h, 'item_consumable_spirit_food')).toBe(foodBefore + 10);
    expect(t1.state.purpleMilestone).toMatchObject({ claimedTiers: 1, nextNum: 2, canClaim: true });

    // 第 2 档：走 zhaoyun 线（账号级共用）→ ref: num=2,type=10(强化石),amount=100
    const t2 = parseAction(await claimPurple(h, 'zhaoyun'));
    expect(t2.rewards).toEqual(
      expect.arrayContaining([expect.objectContaining({ type: 'ITEM', itemId: 'item_mat_enhance_stone', amount: 100 })]),
    );
    expect(await readItem(h, 'item_mat_enhance_stone')).toBe(stoneBefore + 100);
    expect(t2.state.purpleMilestone).toMatchObject({ claimedTiers: 2, nextNum: 3, canClaim: true });

    // 第 3 档：再走 mingyue → ref: num=3,type=30(铭石),amount=1000
    const t3 = parseAction(await claimPurple(h, 'mingyue'));
    expect(t3.rewards).toEqual(
      expect.arrayContaining([expect.objectContaining({ type: 'CURRENCY', currencyId: 'stone', amount: 1000 })]),
    );
    expect(await readCurrency(h, 'stone')).toBe(mingBefore + 1000);
    expect(t3.state.purpleMilestone).toMatchObject({ claimedTiers: 3, allClaimed: true, canClaim: false, nextNum: null });

    // 三档领完永久拒绝（两条线均拒绝，不再发奖）
    expectError(await claimPurple(h, 'mingyue'), 'EVENT_ALREADY_CLAIMED');
    expectError(await claimPurple(h, 'zhaoyun'), 'EVENT_ALREADY_CLAIMED');
    expect(await readItem(h, 'item_consumable_spirit_food')).toBe(foodBefore + 10);
    expect(await readItem(h, 'item_mat_enhance_stone')).toBe(stoneBefore + 100);
    expect(await readCurrency(h, 'stone')).toBe(mingBefore + 1000);

    // 账本：wp9_claims 恰好 3 行 premium_purple_gen，claim_key='1'/'2'/'3'
    const claimKeys = await h.app.context.db.client.execute({
      sql: "SELECT claim_key FROM wp9_claims WHERE player_id = ? AND claim_kind = 'premium_purple_gen' ORDER BY claim_key",
      args: [h.playerId],
    });
    expect(claimKeys.rows.map((row) => String((row as { claim_key?: unknown }).claim_key))).toEqual(['1', '2', '3']);
  }, 180_000);

  it('R2-1 资格口径：原版 color>=4 且 idgeneral_template!=0，PURPLE 与主角不计入；仅 2 名可计武将时第 3 档拒绝', async () => {
    const h = await openHarness();
    // ref: seed/heroes.json 新号初始 3 将：hero_main(云策, isMainHero=true, GOD)、hero_gen_67(关羽, GOLD)、hero_gen_68(张飞, GOLD)
    // ref: PremiumUI.cs:4372-4378 仅统计 value.template.color >= 4 && value.idgeneral_template != 0
    //      → 主角（原版 idgeneral_template=0）不计；新号可计 2 名（金 2 名，足够领 1/2 档，不足第 3 档）
    // 解锁聚贤馆招募（主公 Lv.10）并注入元宝
    await adminGrant(h, [
      { type: 'GOLD', amount: 20_000 },
      { type: 'PLAYER_EXP', amount: 100_000_000 },
    ]);
    expect((await playerSnapshot(h)).player.level).toBeGreaterThanOrEqual(10);
    let state = await getState(h);
    expect(state.purpleMilestone.ownedEligibleGenerals).toBe(2);

    // 真实聚贤馆 pool_gold 单抽直到拿到一名新 PURPLE 武将（原版 color 3，不属于 color>=4）；
    // 途中若顺带抽到新 GOLD/RED/GOD 武将（原版 color>=4）属可计武将，记录数量用于精确对账。
    let purpleTemplateId = '';
    let recruitedEligible = 0;
    for (let pull = 0; pull < 80 && !purpleTemplateId; pull += 1) {
      const res = await h.app.inject({
        method: 'POST',
        url: '/api/v1/recruit',
        headers: h.headers,
        payload: { poolId: 'pool_gold', count: 1 },
      });
      expect(res.statusCode, res.body).toBe(200);
      const recruited = RecruitResponseSchema.parse(res.json());
      for (const item of recruited.results) {
        if (item.isNew && ['GOLD', 'RED', 'GOD'].includes(item.quality)) recruitedEligible += 1;
      }
      const hit = recruited.results.find((item) => item.quality === 'PURPLE' && item.isNew);
      if (hit) purpleTemplateId = hit.templateId;
    }
    expect(purpleTemplateId, '应能经真实招募拿到新 PURPLE 武将').toBeTruthy();
    expect(h.app.context.tables.heroesById.get(purpleTemplateId)?.quality).toBe('PURPLE');
    expect((await playerSnapshot(h)).heroes.some((hero) => hero.templateId === purpleTemplateId)).toBe(true);

    // PURPLE 不计入：owned 只等于初始 2 + 抽到的新 GOLD/RED/GOD 数量（不含该 PURPLE）
    state = await getState(h);
    expect(state.purpleMilestone.ownedEligibleGenerals).toBe(2 + recruitedEligible);

    // 仅 2 名可计武将的账号（h2）：领完 1、2 档后第 3 档要求 owned > 2 → 拒绝且不写 claim '3'
    const h2 = await openHarness();
    await adminGrant(h2, [
      { type: 'GOLD', amount: 20_000 },
      { type: 'PLAYER_EXP', amount: 100_000_000 },
    ]);
    expect((await playerSnapshot(h2)).player.level).toBeGreaterThanOrEqual(10);
    let s2 = await getState(h2);
    expect(s2.purpleMilestone.ownedEligibleGenerals).toBe(2);
    expect(parseAction(await claimPurple(h2, 'mingyue')).state.purpleMilestone).toMatchObject({
      claimedTiers: 1,
      canClaim: true,
    });
    expect(parseAction(await claimPurple(h2, 'zhaoyun')).state.purpleMilestone).toMatchObject({
      claimedTiers: 2,
      canClaim: false,
    });
    expectError(await claimPurple(h2, 'mingyue'), 'PREREQUISITE_NOT_MET');
    expect(
      await scalar(
        h2,
        "SELECT COUNT(*) AS c FROM wp9_claims WHERE player_id = ? AND claim_kind = 'premium_purple_gen'",
        [h2.playerId],
      ),
    ).toBe(2);

    // 对照组：h2 再经真实招募拿到 1 名新的 GOLD/RED/GOD 非主角武将（单抽，命中即停）→ owned=3 → 第 3 档可领
    let eligibleTemplateId = '';
    for (let pull = 0; pull < 80 && !eligibleTemplateId; pull += 1) {
      const res = await h2.app.inject({
        method: 'POST',
        url: '/api/v1/recruit',
        headers: h2.headers,
        payload: { poolId: 'pool_gold', count: 1 },
      });
      expect(res.statusCode, res.body).toBe(200);
      const recruited = RecruitResponseSchema.parse(res.json());
      const hit = recruited.results.find(
        (item) => item.isNew && ['GOLD', 'RED', 'GOD'].includes(item.quality),
      );
      if (hit) eligibleTemplateId = hit.templateId;
    }
    expect(eligibleTemplateId, '应能经真实招募拿到新的 GOLD/RED/GOD 武将').toBeTruthy();
    s2 = await getState(h2);
    expect(s2.purpleMilestone.ownedEligibleGenerals).toBe(3);
    expect(s2.purpleMilestone.canClaim).toBe(true);
    const t3 = parseAction(await claimPurple(h2, 'zhaoyun'));
    expect(t3.state.purpleMilestone).toMatchObject({ claimedTiers: 3, allClaimed: true });
  }, 180_000);
});
