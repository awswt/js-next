/**
 * Wave 6C · T6C-8 高级招募任务线服务端验收测试。
 * 权威出处：data/tables/seed/wave6c-premium-quests.json（原表 premium_quests / premium_general_quests /
 * premium_quest_news / premium_purple_gens）与 docs/plans/WAVE-6C-TASK-LIST.md T6C-8。
 */
import { afterEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import {
  AuthResponseSchema,
  PremiumQuestActionResponseSchema,
  PremiumQuestStateResponseSchema,
} from '@js/shared';
import { buildApp } from '../app.js';
import { ensureWave6cGuildCitySchema } from '../db/wave6c-guild-city.schema.js';
import { createRepositories } from '../db/repositories.js';
import { wave6cPremiumQuestsRoutes } from '../routes/wave6c-premium-quests.js';
import { applyRewards } from '../services/rewards.js';

const TEST_SECRET = 'wave6c-premium-quests-test-secret-0123456789';
const BASE_NOW = Date.UTC(2026, 11, 29, 8, 0, 0);

const apps = new Set<FastifyInstance>();

interface Harness {
  app: FastifyInstance;
  playerId: string;
  headers: Record<string, string>;
}

async function login(app: FastifyInstance): Promise<{ playerId: string; headers: Record<string, string> }> {
  const res = await app.inject({ method: 'POST', url: '/api/v1/auth/guest', payload: {} });
  expect(res.statusCode).toBe(201);
  const auth = AuthResponseSchema.parse(res.json());
  return { playerId: auth.playerId, headers: { authorization: `Bearer ${auth.token}` } };
}

async function openHarness(): Promise<Harness> {
  const app = await buildApp({
    logger: false,
    databaseUrl: ':memory:',
    jwtSecret: TEST_SECRET,
    now: () => BASE_NOW,
    seedGenerator: () => 777,
    authRateLimit: false,
    gmEnabled: false,
    gmAccount: false,
    redisUrl: null,
  });
  apps.add(app);
  await ensureWave6cGuildCitySchema(app.context.db);
  if (!app.hasRoute({ method: 'GET', url: '/api/v1/premium-quests/state' })) {
    await app.register(wave6cPremiumQuestsRoutes, { prefix: '/api/v1' });
  }
  const { playerId, headers } = await login(app);
  return { app, playerId, headers };
}

async function execSql(app: FastifyInstance, sqlText: string, args: Array<string | number | null> = []): Promise<void> {
  await app.context.db.client.execute({ sql: sqlText, args });
}

async function setGold(app: FastifyInstance, playerId: string, gold: number): Promise<void> {
  await execSql(app, 'UPDATE players SET gold = ? WHERE id = ?', [gold, playerId]);
}

async function readPlayer(
  app: FastifyInstance,
  playerId: string,
  column: 'gold' | 'copper' | 'friendship' | 'reputation',
): Promise<number> {
  const res = await app.context.db.client.execute({ sql: `SELECT ${column} AS v FROM players WHERE id = ?`, args: [playerId] });
  return Number((res.rows[0] as { v?: number } | undefined)?.v ?? 0);
}

async function grantCurrency(app: FastifyInstance, playerId: string, currencyId: string, amount: number): Promise<void> {
  await app.context.db.withTransaction(async (tx) => {
    const repos = createRepositories(tx);
    await repos.wp7.currencies.add(playerId, currencyId, amount, BASE_NOW);
  });
}

async function grantItem(app: FastifyInstance, playerId: string, itemId: string, amount: number): Promise<void> {
  await app.context.db.withTransaction(async (tx) => {
    const repos = createRepositories(tx);
    // ref: wave12-content treasure 10 = ITEM item_mat_enhance_stone（强化石）
    await applyRewards(repos, app.context.tables, playerId, [{ type: 'ITEM', itemId, amount }], BASE_NOW);
  });
}

async function getState(h: Harness) {
  const res = await h.app.inject({ method: 'GET', url: '/api/v1/premium-quests/state', headers: h.headers });
  expect(res.statusCode).toBe(200);
  return PremiumQuestStateResponseSchema.parse(res.json());
}

function errorCode(res: { body: string }): string {
  return (JSON.parse(res.body) as { code: string }).code;
}

function lineOf(state: Awaited<ReturnType<typeof getState>>, line: 'mingyue' | 'zhaoyun') {
  const found = state.lines.find((l) => l.line === line);
  expect(found).toBeTruthy();
  return found!;
}

afterEach(async () => {
  for (const app of [...apps]) {
    apps.delete(app);
    await app.close().catch(() => undefined);
  }
});

describe('Wave 6C T6C-8 高级招募任务线', () => {
  it('state 返回明月/赵云两条任务线及原表步骤、付费档与紫将奖励', async () => {
    const h = await openHarness();
    const state = await getState(h);
    expect(state.serverTime).toBe(BASE_NOW);
    expect(state.lines).toHaveLength(2);
    const mingyue = lineOf(state, 'mingyue');
    const zhaoyun = lineOf(state, 'zhaoyun');
    // ref: wave6c-premium-quests.json premium_general_quests：模板44 startid=2 maxstep=6（步数 6、步距 2 → 原表行 2/4/6/8/10/12）；模板138 startid=8 maxstep=10（原表仅到行 18 → 8/10/12/14/16/18）
    expect(mingyue.generalTemplateId).toBe(44);
    expect(mingyue.steps.map((s) => s.questId)).toEqual([2, 4, 6, 8, 10, 12]);
    expect(mingyue.currentStep).toBe(0);
    expect(mingyue.completed).toBe(false);
    expect(mingyue.purpleClaimed).toBe(false);
    expect(mingyue.canClaim).toBe(false);
    expect(mingyue.steps[0]?.goldCost).toBe(100);
    expect(mingyue.steps[1]?.goldCost).toBe(200);
    expect(mingyue.steps[2]?.goldCost).toBe(3200);
    // ref: premium_quests 行 2 need_treasure=4 铜钱 200000；行 4 强化石 400；行 6 紫魂 12000 + 武将 3003×2
    expect(mingyue.steps[0]).toMatchObject({ needTreasure: 4, needAmount: 200000, awardTreasure: 18, awardAmount: 1000, friendship: 60 });
    expect(mingyue.steps[1]).toMatchObject({ needTreasure: 10, needAmount: 400, awardTreasure: 8, awardAmount: 300000 });
    expect(mingyue.steps[2]).toMatchObject({ needTreasure: 39, needAmount: 12000, awardParam: 422, awardAmount: 2 });

    expect(zhaoyun.generalTemplateId).toBe(138);
    expect(zhaoyun.steps.map((s) => s.questId)).toEqual([8, 10, 12, 14, 16, 18]);
    // ref: premium_quests 行 8/10/12/14 gold_cost=1000/1000/2000/4000；行 16/18 无 gold_cost
    expect(zhaoyun.steps.map((s) => s.goldCost)).toEqual([1000, 1000, 2000, 4000, 0, 0]);

    // ref: premium_purple_gens(3): {num,type,amount} = (1,18,20)/(2,20,200)/(3,60,2000)
    expect(state.purpleGens).toHaveLength(3);
    expect(state.purpleGens.map((g) => [g.num, g.type, g.amount])).toEqual([
      [1, 18, 20],
      [2, 20, 200],
      [3, 60, 2000],
    ]);
  });

  it('明月线顺序推进：资源不足拒绝、扣费发奖、入将去重、超上限/未完成领取/重复领取拒绝', async () => {
    const h = await openHarness();
    const line = 'mingyue';

    const noCopper = await h.app.inject({ method: 'POST', url: `/api/v1/premium-quests/${line}/advance`, headers: h.headers, payload: {} });
    // ref: premium_quests 行 2 need_treasure=4(铜钱) need_amount=200000
    expect(noCopper.statusCode).toBe(400);
    expect(errorCode(noCopper)).toBe('INSUFFICIENT_RESOURCES');

    await execSql(h.app, 'UPDATE players SET copper = 200000 WHERE id = ?', [h.playerId]);
    await setGold(h.app, h.playerId, 5000); // 常规推进不消耗元宝
    const ok1 = await h.app.inject({ method: 'POST', url: `/api/v1/premium-quests/${line}/advance`, headers: h.headers, payload: {} });
    expect(ok1.statusCode).toBe(200);
    const r1 = PremiumQuestActionResponseSchema.parse(ok1.json());
    // ref: premium_quests 行 2 award_treasure=18(声望) 1000、friendship=60
    expect(r1.line).toBe(line);
    expect(r1.step).toBe(1);
    expect(r1.completed).toBe(false);
    expect(r1.goldSpent).toBe(0);
    expect(r1.rewards).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ type: 'CURRENCY', currencyId: 'reputation', amount: 1000 }),
        expect.objectContaining({ type: 'CURRENCY', currencyId: 'friendship', amount: 60 }),
      ]),
    );
    expect(await readPlayer(h.app, h.playerId, 'copper')).toBe(0);
    expect(await readPlayer(h.app, h.playerId, 'gold')).toBe(5000);
    expect(await readPlayer(h.app, h.playerId, 'friendship')).toBe(60);
    expect(lineOf(r1.state, line).currentStep).toBe(1);
    expect(lineOf(r1.state, line).steps[0]?.done).toBe(true);

    // 第 2 步：缺强化石 400
    const noStone = await h.app.inject({ method: 'POST', url: `/api/v1/premium-quests/${line}/advance`, headers: h.headers, payload: {} });
    // ref: premium_quests 行 4 need_treasure=10(强化石) need_amount=400
    expect(noStone.statusCode).toBe(400);
    expect(errorCode(noStone)).toBe('INSUFFICIENT_RESOURCES');
    await grantItem(h.app, h.playerId, 'item_mat_enhance_stone', 400);
    const ok2 = await h.app.inject({ method: 'POST', url: `/api/v1/premium-quests/${line}/advance`, headers: h.headers, payload: {} });
    expect(ok2.statusCode).toBe(200);
    const r2 = PremiumQuestActionResponseSchema.parse(ok2.json());
    // ref: premium_quests 行 4 award_treasure=8(经验) award_amount=300000、friendship=40
    expect(r2.step).toBe(2);
    expect(r2.rewards).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ type: 'PLAYER_EXP', amount: 300000 }),
        expect.objectContaining({ type: 'CURRENCY', currencyId: 'friendship', amount: 40 }),
      ]),
    );
    expect(await readPlayer(h.app, h.playerId, 'friendship')).toBe(100);

    // 第 3 步：缺紫魂 12000 拒绝；补足后完成并入将（首得英雄 1 + 碎片 1）
    const noSoul = await h.app.inject({ method: 'POST', url: `/api/v1/premium-quests/${line}/advance`, headers: h.headers, payload: {} });
    // ref: premium_quests 行 6 need_treasure=39(紫魂) need_amount=12000
    expect(noSoul.statusCode).toBe(400);
    expect(errorCode(noSoul)).toBe('INSUFFICIENT_RESOURCES');
    await grantCurrency(h.app, h.playerId, 'soul_purple', 12000);
    const ok3 = await h.app.inject({ method: 'POST', url: `/api/v1/premium-quests/${line}/advance`, headers: h.headers, payload: {} });
    
    expect(ok3.statusCode).toBe(200);
    const r3 = PremiumQuestActionResponseSchema.parse(ok3.json());
    // ref: premium_quests 行 6 award_param=422(武将) 3003、award_amount=2、friendship=20
    expect(r3.step).toBe(3);
    expect(r3.completed).toBe(false);
    expect(r3.rewards).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ type: 'CURRENCY', currencyId: 'hero:hero_gen_3003', amount: 1 }),
        expect.objectContaining({ type: 'CURRENCY', currencyId: 'hero_fragment:hero_gen_3003', amount: 1 }),
        expect.objectContaining({ type: 'CURRENCY', currencyId: 'friendship', amount: 20 }),
      ]),
    );
    const heroes = await h.app.context.db.client.execute({
      sql: 'SELECT COUNT(*) AS c FROM player_heroes WHERE player_id = ? AND template_id = ?',
      args: [h.playerId, 'hero_gen_3003'],
    });
    expect(Number((heroes.rows[0] as { c?: number } | undefined)?.c ?? 0)).toBe(1);
    expect(lineOf(r3.state, line).canClaim).toBe(false);
    // 第 4 步（原表行 8）：need_treasure=255 扣高级招募积分 140；award_treasure=18 声望 2000
    const noStep4 = await h.app.inject({ method: 'POST', url: '/api/v1/premium-quests/mingyue/advance', headers: h.headers, payload: {} });
    expect(noStep4.statusCode).toBe(400);
    expect(errorCode(noStep4)).toBe('INSUFFICIENT_RESOURCES');
    await grantCurrency(h.app, h.playerId, 'premium_quest_points', 140);
    const ok4 = await h.app.inject({ method: 'POST', url: '/api/v1/premium-quests/mingyue/advance', headers: h.headers, payload: {} });
    expect(ok4.statusCode).toBe(200);
    const r4 = PremiumQuestActionResponseSchema.parse(ok4.json());
    expect(r4.step).toBe(4);
    expect(r4.completed).toBe(false);
    expect(r4.rewards).toEqual(expect.arrayContaining([expect.objectContaining({ type: 'CURRENCY', currencyId: 'reputation', amount: 2000 })]));
    // 第 5 步（原表行 10）：缺省 need_treasure 扣高级招募进度 138；award_treasure=18 声望 2000
    const noStep5 = await h.app.inject({ method: 'POST', url: '/api/v1/premium-quests/mingyue/advance', headers: h.headers, payload: {} });
    expect(noStep5.statusCode).toBe(400);
    expect(errorCode(noStep5)).toBe('INSUFFICIENT_RESOURCES');
    await grantCurrency(h.app, h.playerId, 'premium_quest_progress', 138);
    const ok5 = await h.app.inject({ method: 'POST', url: '/api/v1/premium-quests/mingyue/advance', headers: h.headers, payload: {} });
    expect(ok5.statusCode).toBe(200);
    const r5 = PremiumQuestActionResponseSchema.parse(ok5.json());
    expect(r5.step).toBe(5);
    expect(r5.completed).toBe(false);
    // 第 6 步（原表行 12）：缺强化石 6000 拒绝；补足后完成 → 可领紫将
    const noStep6 = await h.app.inject({ method: 'POST', url: '/api/v1/premium-quests/mingyue/advance', headers: h.headers, payload: {} });
    expect(noStep6.statusCode).toBe(400);
    expect(errorCode(noStep6)).toBe('INSUFFICIENT_RESOURCES');
    await grantItem(h.app, h.playerId, 'item_mat_enhance_stone', 6000);
    const ok6 = await h.app.inject({ method: 'POST', url: '/api/v1/premium-quests/mingyue/advance', headers: h.headers, payload: {} });
    expect(ok6.statusCode).toBe(200);
    const r6 = PremiumQuestActionResponseSchema.parse(ok6.json());
    expect(r6.step).toBe(6);
    expect(r6.completed).toBe(true);
    expect(lineOf(r6.state, line).canClaim).toBe(true);
    // 已到 quest_maxstep：继续推进拒绝
    const wrongLine = await h.app.inject({ method: 'POST', url: '/api/v1/premium-quests/mingyue/advance', headers: h.headers, payload: {} });
    expect(wrongLine.statusCode).toBe(400);
    expect(errorCode(wrongLine)).toBe('PREREQUISITE_NOT_MET');

    // 紫将领取：另一线（赵云）未完成拒绝
    const zhaoyunClaimEarly = await h.app.inject({ method: 'POST', url: '/api/v1/premium-quests/zhaoyun/claim', headers: h.headers, payload: {} });
    // ref: WAVE-6C-TASK-LIST T6C-8 紫将奖励领取：校验条件（任务线须完成）
    expect(zhaoyunClaimEarly.statusCode).toBe(400);
    expect(errorCode(zhaoyunClaimEarly)).toBe('PREREQUISITE_NOT_MET');

    const claim = await h.app.inject({ method: 'POST', url: `/api/v1/premium-quests/${line}/claim`, headers: h.headers, payload: {} });
    expect(claim.statusCode).toBe(200);
    const claimed = PremiumQuestActionResponseSchema.parse(claim.json());
    // ref: premium_purple_gens type 18=20 声望、20=200 兵种、60=2000 符石
    expect(claimed.rewards).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ type: 'CURRENCY', currencyId: 'reputation', amount: 20 }),
        expect.objectContaining({ type: 'CURRENCY', currencyId: 'army_type', amount: 200 }),
      ]),
    );
    const runeReward = claimed.rewards.find((r) => r.currencyId === 'instance:rune' || r.currencyId === 'runes');
    expect(runeReward?.amount).toBe(2000);
    expect(lineOf(claimed.state, line).purpleClaimed).toBe(true);
    expect(lineOf(claimed.state, line).claimedAt).toBe(BASE_NOW);
    expect(lineOf(claimed.state, line).canClaim).toBe(false);

    const claimAgain = await h.app.inject({ method: 'POST', url: `/api/v1/premium-quests/${line}/claim`, headers: h.headers, payload: {} });
    expect(claimAgain.statusCode).toBe(409);
    expect(errorCode(claimAgain)).toBe('EVENT_ALREADY_CLAIMED');

    // 未知任务线拒绝
    const unknownLine = await h.app.inject({ method: 'POST', url: '/api/v1/premium-quests/unknown/advance', headers: h.headers, payload: {} });
    expect(unknownLine.statusCode).toBe(400);
    expect(errorCode(unknownLine)).toBe('VALIDATION_ERROR');
  });

  it('赵云线元宝付费档：余额不足拒绝、逐档扣金币发奖、同档不重复、末步需常规推进，完成后可领紫将', async () => {
    const h = await openHarness();
    const line = 'zhaoyun';

    // 余额不足：0 金币拒绝，不推进
    const poor = await h.app.inject({ method: 'POST', url: `/api/v1/premium-quests/${line}/gold`, headers: h.headers, payload: {} });
    // ref: premium_quests 行 8 gold_cost=1000
    expect(poor.statusCode).toBe(400);
    expect(errorCode(poor)).toBe('INSUFFICIENT_RESOURCES');
    expect(lineOf(await getState(h), line).currentStep).toBe(0);

    // 元宝不足 999 < 1000 同样拒绝且余额不变
    await setGold(h.app, h.playerId, 999);
    const poor2 = await h.app.inject({ method: 'POST', url: `/api/v1/premium-quests/${line}/gold`, headers: h.headers, payload: {} });
    expect(poor2.statusCode).toBe(400);
    expect(errorCode(poor2)).toBe('INSUFFICIENT_RESOURCES');
    expect(await readPlayer(h.app, h.playerId, 'gold')).toBe(999);

    await setGold(h.app, h.playerId, 100000);
    const pay1 = await h.app.inject({ method: 'POST', url: `/api/v1/premium-quests/${line}/gold`, headers: h.headers, payload: {} });
    expect(pay1.statusCode).toBe(200);
    const p1 = PremiumQuestActionResponseSchema.parse(pay1.json());
    expect(p1.step).toBe(1);
    expect(p1.goldSpent).toBe(1000);
    expect(await readPlayer(h.app, h.playerId, 'gold')).toBe(99000);
    // ref: premium_quests 行 8 award_treasure=18 声望 2000
    expect(p1.rewards).toEqual(expect.arrayContaining([expect.objectContaining({ type: 'CURRENCY', currencyId: 'reputation', amount: 2000 })]));
    const zy1 = lineOf(p1.state, line);
    expect(zy1.currentStep).toBe(1);
    expect(zy1.steps[0]?.goldPaid).toBe(true);
    expect(zy1.steps[1]?.goldPaid).toBe(false);

    // 付费记账：p97 元宝消费流水记录了 1000
    const ledger = await h.app.context.db.client.execute({
      sql: "SELECT COUNT(*) AS c, COALESCE(SUM(amount), 0) AS total FROM p97_gold_consumption WHERE player_id = ?",
      args: [h.playerId],
    }).catch(() => null);
    if (ledger) {
      expect(Number((ledger.rows[0] as { total?: number } | undefined)?.total ?? 0)).toBe(1000);
    }

    // 同档不重复：回退 step 但保留已付费档记录 → 拒绝且不再扣款
    await execSql(h.app, 'UPDATE player_premium_quests SET step = 0 WHERE player_id = ? AND quest_line = ?', [h.playerId, line]);
    const dup = await h.app.inject({ method: 'POST', url: `/api/v1/premium-quests/${line}/gold`, headers: h.headers, payload: {} });
    expect(dup.statusCode).toBe(409);
    expect(errorCode(dup)).toBe('EVENT_ALREADY_CLAIMED');
    expect(await readPlayer(h.app, h.playerId, 'gold')).toBe(99000);
    await execSql(h.app, 'UPDATE player_premium_quests SET step = 1 WHERE player_id = ? AND quest_line = ?', [h.playerId, line]);

    // 行 10 (gold 1000)、行 12 (gold 2000)、行 14 (gold 4000) 依次付费
    for (const [index, expectedCost] of [[1, 1000], [2, 2000], [3, 4000]] as const) {
      const pay = await h.app.inject({ method: 'POST', url: `/api/v1/premium-quests/${line}/gold`, headers: h.headers, payload: {} });
      expect(pay.statusCode).toBe(200);
      const parsed = PremiumQuestActionResponseSchema.parse(pay.json());
      expect(parsed.step).toBe(index + 1);
      expect(parsed.goldSpent).toBe(expectedCost);
    }
    expect(await readPlayer(h.app, h.playerId, 'gold')).toBe(92000);

    // 轮次 5（行 16）无 gold_cost：元宝领取拒绝，只能常规推进（need_treasure=255 积分 140）
    const goldLast = await h.app.inject({ method: 'POST', url: `/api/v1/premium-quests/${line}/gold`, headers: h.headers, payload: {} });
    expect(goldLast.statusCode).toBe(400);
    expect(errorCode(goldLast)).toBe('PREREQUISITE_NOT_MET');

    const noPoints = await h.app.inject({ method: 'POST', url: `/api/v1/premium-quests/${line}/advance`, headers: h.headers, payload: {} });
    expect(noPoints.statusCode).toBe(400);
    expect(errorCode(noPoints)).toBe('INSUFFICIENT_RESOURCES');
    await grantCurrency(h.app, h.playerId, 'premium_quest_points', 140);
    const last = await h.app.inject({ method: 'POST', url: `/api/v1/premium-quests/${line}/advance`, headers: h.headers, payload: {} });
    expect(last.statusCode).toBe(200);
    const parsedLast = PremiumQuestActionResponseSchema.parse(last.json());
    expect(parsedLast.step).toBe(5);
    expect(parsedLast.completed).toBe(false);
    // ref: premium_quests 行 16 award_param=468 award_amount=2：原版仅展示获得武将，重制版不重复发将
    expect(lineOf(parsedLast.state, line).canClaim).toBe(false);
    // 行 18（原表第 6 步）：need_treasure=254 扣高级招募进度 14；award_treasure=36 award_param=62 award_amount=2
    const noRow18 = await h.app.inject({ method: 'POST', url: '/api/v1/premium-quests/zhaoyun/advance', headers: h.headers, payload: {} });
    expect(noRow18.statusCode).toBe(400);
    expect(errorCode(noRow18)).toBe('INSUFFICIENT_RESOURCES');
    await grantCurrency(h.app, h.playerId, 'premium_quest_progress', 14);
    const row18 = await h.app.inject({ method: 'POST', url: '/api/v1/premium-quests/zhaoyun/advance', headers: h.headers, payload: {} });
    expect(row18.statusCode).toBe(200);
    const parsedRow18 = PremiumQuestActionResponseSchema.parse(row18.json());
    expect(parsedRow18.step).toBe(6);
    expect(parsedRow18.completed).toBe(true);
    expect(lineOf(parsedRow18.state, line).canClaim).toBe(true);

    const claim = await h.app.inject({ method: 'POST', url: `/api/v1/premium-quests/${line}/claim`, headers: h.headers, payload: {} });
    expect(claim.statusCode).toBe(200);
    const claimed = PremiumQuestActionResponseSchema.parse(claim.json());
    expect(claimed.rewards).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ type: 'CURRENCY', currencyId: 'reputation', amount: 20 }),
        expect.objectContaining({ type: 'CURRENCY', currencyId: 'army_type', amount: 200 }),
      ]),
    );
    expect(claimed.rewards.find((r) => r.currencyId === 'instance:rune')?.amount).toBe(2000);
    const afterAll = claimed.state;
    expect(lineOf(afterAll, line).purpleClaimed).toBe(true);
    expect(lineOf(afterAll, 'mingyue').purpleClaimed).toBe(false);
  });

  it('赵云首步常规推进：高级招募进度 140 满足门槛，不扣元宝', async () => {
    const h = await openHarness();
    // ref: premium_quests 行 8 need_treasure=255(积分) need_amount=140 award_treasure=18 award_amount=2000
    const noPoints = await h.app.inject({ method: 'POST', url: '/api/v1/premium-quests/zhaoyun/advance', headers: h.headers, payload: {} });
    expect(noPoints.statusCode).toBe(400);
    expect(errorCode(noPoints)).toBe('INSUFFICIENT_RESOURCES');
    await grantCurrency(h.app, h.playerId, 'premium_quest_points', 140);
    const ok = await h.app.inject({ method: 'POST', url: '/api/v1/premium-quests/zhaoyun/advance', headers: h.headers, payload: {} });
    expect(ok.statusCode).toBe(200);
    const res = PremiumQuestActionResponseSchema.parse(ok.json());
    expect(res.step).toBe(1);
    expect(res.completed).toBe(false);
    expect(res.goldSpent).toBe(0);
    expect(res.rewards).toEqual(expect.arrayContaining([expect.objectContaining({ type: 'CURRENCY', currencyId: 'reputation', amount: 2000 })]));
    expect(lineOf(res.state, 'zhaoyun').steps[0]?.goldPaid).toBe(false);
  });
});
