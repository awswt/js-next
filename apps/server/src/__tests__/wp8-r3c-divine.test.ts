import { afterEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import {
  AuthResponseSchema,
  Wp8ActionResponseSchema,
  Wp8GeneralBookResponseSchema,
  Wp8ProgressionStateSchema,
} from '@js/shared';
import { buildApp } from '../app.js';
import { createRepositories } from '../db/repositories.js';

const TEST_SECRET = 'wp8-r3c-divine-e2e-secret-0123456789abcdef';
const apps = new Set<FastifyInstance>();

async function openApp(now: () => number, seed: () => number): Promise<FastifyInstance> {
  const app = await buildApp({
    logger: false,
    databaseUrl: ':memory:',
    jwtSecret: TEST_SECRET,
    now,
    seedGenerator: seed,
    authRateLimit: false,
    gmEnabled: false,
    gmAccount: false,
    redisUrl: null,
  });
  apps.add(app);
  return app;
}

async function login(app: FastifyInstance) {
  const res = await app.inject({ method: 'POST', url: '/api/v1/auth/guest', payload: {} });
  expect(res.statusCode).toBe(201);
  const auth = AuthResponseSchema.parse(res.json());
  await app.context.db.client.execute({
    sql: 'UPDATE players SET level = 200 WHERE id = ?',
    args: [auth.playerId],
  });
  return auth;
}

async function setPlayer(
  app: FastifyInstance,
  playerId: string,
  patch: Partial<{ level: number; copper: number; gold: number }>,
): Promise<void> {
  await app.context.db.withTransaction(async (tx) => {
    const repos = createRepositories(tx);
    await repos.players.update(playerId, { ...patch, updatedAt: Date.now() });
  });
}

async function readState(app: FastifyInstance, headers: Record<string, string>) {
  const res = await app.inject({ method: 'GET', url: '/api/v1/p7/progression/state', headers });
  expect(res.statusCode).toBe(200);
  return Wp8ProgressionStateSchema.parse(res.json());
}

async function action(
  app: FastifyInstance,
  headers: Record<string, string>,
  url: string,
  payload: Record<string, unknown> = {},
) {
  const res = await app.inject({ method: 'POST', url, headers, payload });
  expect(res.statusCode).toBe(200);
  return Wp8ActionResponseSchema.parse(res.json());
}

afterEach(async () => {
  for (const app of [...apps]) {
    apps.delete(app);
    await app.close().catch(() => undefined);
  }
});

const day = () => Date.UTC(2026, 11, 25, 8, 0, 0);

/** 跨账号比较时把随机生成的单位 UUID 归一化，只比较确定性战斗内容。 */
function normalizeReport(report: unknown): unknown {
  const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  return JSON.parse(
    JSON.stringify(report, (_key, value) =>
      typeof value === 'string' && uuidPattern.test(value) ? '<unit>' : value,
    ),
  );
}

describe('Wave R3-C Ch.20–22 神将线真实战斗与配置驱动', () => {
  it('Ch.20 神将录：守卫配置暴露、实战胜利才收录点亮、失败不入库', async () => {
    const app = await openApp(day, () => 1);
    const auth = await login(app);
    const headers = { authorization: `Bearer ${auth.token}` };
    await setPlayer(app, auth.playerId, { copper: 100_000_000 });

    const listRes = await app.inject({ method: 'GET', url: '/api/v1/p7/general-book', headers });
    expect(listRes.statusCode).toBe(200);
    const list = Wp8GeneralBookResponseSchema.parse(listRes.json());
    expect(list.items).toHaveLength(83);
    expect(list.items.every((item) => (item.guard?.enemyTemplateIds.length ?? 0) > 0)).toBe(true);
    expect(list.items.every((item) => (item.guard?.enemyLevel ?? 0) >= 1)).toBe(true);
    expect(list.items.map((item) => item.guard?.enemyTemplateIds.length ?? 0)).toContain(3);

    const before = await readState(app, headers);
    const won = await action(app, headers, '/api/v1/p7/general-book/acquire', { bookId: 'book_5' });
    expect(won.result.won).toBe(true);
    expect(won.result.acquired).toBe(true);
    expect(typeof won.result.battleReport).toBe('object');
    const report = won.result.battleReport as { summary: { winnerSide: string; roundsPlayed: number } };
    expect(report.summary.winnerSide).toBe('PLAYER');
    expect(report.summary.roundsPlayed).toBeGreaterThan(0);
    expect(won.state.generalBook.ownedCount).toBe(1);
    expect(won.state.player.combatPower).toBeGreaterThan(before.player.combatPower);
    expect(won.state.generalBook.deployedSlots).toEqual([]);

    // 强敌守卫：低级初始阵容必败，失败不写入图鉴、不加成战力。
    const latest = await readState(app, headers);
    const loseRes = await app.inject({
      method: 'POST',
      url: '/api/v1/p7/general-book/acquire',
      headers,
      payload: { bookId: 'book_83' },
    });
    expect(loseRes.statusCode).toBe(200);
    const lose = Wp8ActionResponseSchema.parse(loseRes.json());
    const loseReport = lose.result.battleReport as { summary: { winnerSide: string } };
    expect(lose.result.won).toBe(false);
    expect(lose.result.acquired).toBe(false);
    expect(loseReport.summary.winnerSide).not.toBe('PLAYER');
    expect(lose.state.generalBook.ownedCount).toBe(1);
    expect(lose.state.player.combatPower).toBe(latest.player.combatPower);

    // 同种子同输入：结果完全一致（确定性）。
    const appA = await openApp(day, () => 7);
    const authA = await login(appA);
    const headersA = { authorization: `Bearer ${authA.token}` };
    await setPlayer(appA, authA.playerId, { copper: 100_000_000 });
    const first = await action(appA, headersA, '/api/v1/p7/general-book/acquire', { bookId: 'book_83' });
    const appB = await openApp(day, () => 7);
    const authB = await login(appB);
    const headersB = { authorization: `Bearer ${authB.token}` };
    await setPlayer(appB, authB.playerId, { copper: 100_000_000 });
    const second = await action(appB, headersB, '/api/v1/p7/general-book/acquire', { bookId: 'book_83' });
    expect(normalizeReport(first.result.battleReport)).toEqual(normalizeReport(second.result.battleReport));
    expect(first.result.won).toBe(second.result.won);
  });

  it('Ch.21 神将试炼：等级门槛/胜利经统一发奖/失败不发奖/次数上限', async () => {
    const app = await openApp(day, () => 1);
    const auth = await login(app);
    const headers = { authorization: `Bearer ${auth.token}` };
    await setPlayer(app, auth.playerId, { copper: 100_000_000 });

    const initial = await readState(app, headers);
    const trials = initial.divineGeneral.trials;
    expect(trials).toBeDefined();
    expect(trials).toHaveLength(9);
    expect(trials?.[0]).toMatchObject({
      questId: 'divine_quest_1',
      minPlayerLevel: 30,
      dailyLimit: 3,
      attemptsUsed: 0,
      completed: false,
      soulReward: 1,
      skillPointReward: 100,
    });
    expect(trials?.[8]?.minPlayerLevel).toBe(46);
    expect(trials?.every((trial) => trial.enemyTemplateIds.length > 0 && trial.enemyLevel >= 1)).toBe(
      true,
    );

    // 等级门槛：Lv.30 不能挑战门槛 32 的第 2 关，且不消耗次数/不发奖。
    await setPlayer(app, auth.playerId, { level: 30 });
    const gated = await app.inject({
      method: 'POST',
      url: '/api/v1/p7/divine-general/finish-quest',
      headers,
      payload: { questId: 'divine_quest_2' },
    });
    expect(gated.statusCode).toBe(400);
    const afterGate = await readState(app, headers);
    expect(afterGate.divineGeneral.soul).toBe(0);
    expect(afterGate.divineGeneral.skillPoints).toBe(0);
    expect(afterGate.divineGeneral.trials?.[1]?.attemptsUsed).toBe(0);

    // 胜利：真实战斗进入回放，奖励经 applyRewards 写入神将钱包。
    await setPlayer(app, auth.playerId, { level: 200 });
    const won = await action(app, headers, '/api/v1/p7/divine-general/finish-quest', {
      questId: 'divine_quest_1',
    });
    expect(won.result.won).toBe(true);
    expect(won.result.completed).toBe(true);
    expect(won.result.won === true ? won.result.rewards : null).toEqual({
      soul: 1,
      skillPoints: 100,
    });
    const winReport = won.result.battleReport as {
      summary: { winnerSide: string; roundsPlayed: number };
    };
    expect(winReport.summary.winnerSide).toBe('PLAYER');
    expect(winReport.summary.roundsPlayed).toBeGreaterThan(0);
    expect(won.state.divineGeneral.soul).toBe(1);
    expect(won.state.divineGeneral.skillPoints).toBe(100);
    expect(won.state.divineGeneral.trials?.[0]).toMatchObject({
      completed: true,
      attemptsUsed: 1,
    });

    // 已通关当日不可重复领奖。
    const repeatWin = await app.inject({
      method: 'POST',
      url: '/api/v1/p7/divine-general/finish-quest',
      headers,
      payload: { questId: 'divine_quest_1' },
    });
    expect(repeatWin.statusCode).toBe(409);

    // 失败：真实战斗落败不发奖、不计通关、消耗一次次数。
    const lost = await action(app, headers, '/api/v1/p7/divine-general/finish-quest', {
      questId: 'divine_quest_9',
    });
    expect(lost.result.won).toBe(false);
    expect(lost.result.completed).toBe(false);
    expect(lost.result.won === false ? lost.result.rewards : null).toEqual({
      soul: 0,
      skillPoints: 0,
    });
    const loseReport = lost.result.battleReport as {
      summary: { winnerSide: string; roundsPlayed: number };
    };
    expect(loseReport.summary.winnerSide).not.toBe('PLAYER');
    expect(loseReport.summary.roundsPlayed).toBeGreaterThan(0);
    expect(lost.state.divineGeneral.soul).toBe(1);
    expect(lost.state.divineGeneral.skillPoints).toBe(100);
    expect(lost.state.divineGeneral.trials?.[8]).toMatchObject({
      completed: false,
      attemptsUsed: 1,
    });

    for (const expectedUsed of [2, 3]) {
      const again = await action(app, headers, '/api/v1/p7/divine-general/finish-quest', {
        questId: 'divine_quest_9',
      });
      expect(again.result.won).toBe(false);
      expect(again.state.divineGeneral.trials?.[8]?.attemptsUsed).toBe(expectedUsed);
      expect(again.state.divineGeneral.soul).toBe(1);
    }

    const exhausted = await app.inject({
      method: 'POST',
      url: '/api/v1/p7/divine-general/finish-quest',
      headers,
      payload: { questId: 'divine_quest_9' },
    });
    expect(exhausted.statusCode).toBe(409);
    const after = await readState(app, headers);
    expect(after.divineGeneral.trials?.[8]?.attemptsUsed).toBe(3);
    expect(after.divineGeneral.trials?.[8]?.completed).toBe(false);
    expect(after.divineGeneral.soul).toBe(1);
  });

  it('Ch.21 确定性：同一玩家同种子重复挑战结果一致', async () => {
    const appA = await openApp(day, () => 3);
    const authA = await login(appA);
    const headersA = { authorization: `Bearer ${authA.token}` };
    const runA = await action(appA, headersA, '/api/v1/p7/divine-general/finish-quest', {
      questId: 'divine_quest_1',
    });
    const appB = await openApp(day, () => 3);
    const authB = await login(appB);
    const headersB = { authorization: `Bearer ${authB.token}` };
    const runB = await action(appB, headersB, '/api/v1/p7/divine-general/finish-quest', {
      questId: 'divine_quest_1',
    });
    expect(runA.result.won).toBe(true);
    expect(runB.result.won).toBe(true);
    expect(normalizeReport(runA.result.battleReport)).toEqual(normalizeReport(runB.result.battleReport));
  });

  it('Ch.22 将星：神将培养/兑换读配置表、结算进统一战力、拒绝路径', async () => {
    const app = await openApp(day, () => 1);
    const auth = await login(app);
    const headers = { authorization: `Bearer ${auth.token}` };
    await setPlayer(app, auth.playerId, { copper: 100_000_000 });

    const initial = await readState(app, headers);
    expect(initial.divineGeneral.trainCost).toMatchObject({
      expPerTrain: 100,
      copperCost: 10_000,
      maxLevel: 50,
    });
    expect(initial.divineGeneral.exchangeRate).toMatchObject({
      soulCost: 1,
      skillPointsPerSoul: 100,
      copperCostPerSoul: 10_000,
      dailySoulLimit: 2,
      soulBoughtToday: 0,
    });

    const trained = await action(app, headers, '/api/v1/p7/divine-general/train', { count: 5 });
    expect(trained.result).toMatchObject({
      level: 2,
      exp: 0,
      expGained: 500,
      copperCost: 50_000,
      leveled: 1,
      maxLevel: 50,
    });
    expect(trained.state.divineGeneral.level).toBe(2);
    expect(trained.state.divineGeneral.exp).toBe(0);
    expect(trained.state.player.copper).toBe(100_000_000 - 50_000);
    expect(trained.state.player.combatPower).toBeGreaterThanOrEqual(initial.player.combatPower);

    // 铜钱不足：拒绝且不改等级/经验。
    await setPlayer(app, auth.playerId, { copper: 0 });
    const poor = await app.inject({
      method: 'POST',
      url: '/api/v1/p7/divine-general/train',
      headers,
      payload: { count: 1 },
    });
    expect(poor.statusCode).toBe(400);
    const afterPoor = await readState(app, headers);
    expect(afterPoor.divineGeneral.level).toBe(2);
    expect(afterPoor.divineGeneral.exp).toBe(0);

    // 橙魂铜钱购买：受配置日上限约束，超出拒绝且不扣钱。
    await setPlayer(app, auth.playerId, { copper: 100_000_000 });
    const bought = await action(app, headers, '/api/v1/p7/divine-general/exchange', {
      kind: 'soul',
      amount: 2,
    });
    expect(bought.result).toMatchObject({
      kind: 'soul',
      soulGained: 2,
      soul: 2,
      copperCost: 20_000,
      soulBoughtToday: 2,
      dailySoulLimit: 2,
    });
    expect(bought.state.divineGeneral.exchangeRate.soulBoughtToday).toBe(2);
    const copperAfterBuy = bought.state.player.copper;
    const overLimit = await app.inject({
      method: 'POST',
      url: '/api/v1/p7/divine-general/exchange',
      headers,
      payload: { kind: 'soul', amount: 1 },
    });
    expect(overLimit.statusCode).toBe(409);
    const afterOver = await readState(app, headers);
    expect(afterOver.player.copper).toBe(copperAfterBuy);
    expect(afterOver.divineGeneral.soul).toBe(2);
    expect(afterOver.divineGeneral.exchangeRate.soulBoughtToday).toBe(2);

    // 橙魂兑换技能点（不占购买次数），再点亮星图节点并验证战力/拒绝路径。
    const skill = await action(app, headers, '/api/v1/p7/divine-general/exchange', {
      kind: 'skill',
      amount: 1,
    });
    expect(skill.result).toMatchObject({
      kind: 'skill',
      soulCost: 1,
      soul: 1,
      skillPointsGained: 100,
      skillPoints: 100,
    });
    const beforeNode = skill.state.player.combatPower;
    const node = await action(app, headers, '/api/v1/p7/divine-general/star', { nodeId: '2' });
    // ref: device/divine_general_stars.json id=2 {skill_point:50, value:100, spec:"spec_leadership", desc:12002}；兑换得 100 点 → 余 50
    expect(node.result).toMatchObject({ nodeId: '2', skillPointsSpent: 50, skillPoints: 50 });
    expect(node.result.bonus).toBeDefined();
    expect(node.state.divineGeneral.ownedNodeIds).toContain('2');
    expect(node.state.divineGeneral.skillPoints).toBe(50);
    expect(node.state.player.combatPower).toBeGreaterThan(beforeNode);

    const duplicate = await app.inject({
      method: 'POST',
      url: '/api/v1/p7/divine-general/star',
      headers,
      payload: { nodeId: '2' },
    });
    expect(duplicate.statusCode).toBe(409);

    // 技能点不足节点：从状态配置（非硬编码 id）中挑一个买不起的节点。
    const expensive = node.state.divineGeneral.nodes.find(
      (item) =>
        !node.state.divineGeneral.ownedNodeIds.includes(item.id) &&
        item.skillPointCost > node.state.divineGeneral.skillPoints,
    );
    expect(expensive).toBeDefined();
    const noPoints = await app.inject({
      method: 'POST',
      url: '/api/v1/p7/divine-general/star',
      headers,
      payload: { nodeId: expensive!.id },
    });
    expect(noPoints.statusCode).toBe(400);

    // 橙魂不足兑换技能点：拒绝且不扣减。
    const noSoul = await app.inject({
      method: 'POST',
      url: '/api/v1/p7/divine-general/exchange',
      headers,
      payload: { kind: 'skill', amount: 5 },
    });
    expect(noSoul.statusCode).toBe(400);
    const final = await readState(app, headers);
    expect(final.divineGeneral.soul).toBe(1);
    expect(final.divineGeneral.skillPoints).toBe(50);
    expect(final.divineGeneral.ownedNodeIds).toEqual(['2']);
  });
});
