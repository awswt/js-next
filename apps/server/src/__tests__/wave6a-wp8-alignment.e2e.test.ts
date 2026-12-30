import { afterEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import {
  AuthResponseSchema,
  SHENGJIE_BAODI_THRESHOLD,
  SHENGJIE_SEAL_CURRENCY,
  Wp8ActionResponseSchema,
  Wp8ProgressionStateSchema,
  findShengjieTemplateById,
  findShengjieTemplateForBag,
  getShengjieUpgradeStep,
  wp8ShengjieTemplateId,
} from '@js/shared';
import { buildApp } from '../app.js';
import { createRepositories } from '../db/repositories.js';
import { loadWp8ProgressionPack } from '../services/wp8-config.js';

const TEST_SECRET = 'wave6a-wp8-alignment-secret-0123456789abcdef';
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
  patch: Partial<{ level: number; copper: number; gold: number; spirit: number; stamina: number }>,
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
  expect(res.statusCode, res.body).toBe(200);
  return Wp8ActionResponseSchema.parse(res.json());
}

async function setDivineSoul(app: FastifyInstance, playerId: string, soul: number): Promise<void> {
  await app.context.db.withTransaction(async (tx) => {
    const repos = createRepositories(tx);
    const existing = await repos.wp8.divineGeneral.findByPlayerId(playerId);
    if (existing) {
      await repos.wp8.divineGeneral.upsert({ ...existing, soul });
    } else {
      await repos.wp8.divineGeneral.upsert({
        playerId,
        level: 1,
        exp: 0,
        skillPoints: 0,
        soul,
        soulBoughtToday: 0,
        ownedNodeIdsJson: '[]',
        completedQuestIdsJson: '[]',
        trialAttemptsJson: '{}',
        dailyDateKey: '2026-12-22',
        updatedAt: Date.now(),
      } as Parameters<typeof repos.wp8.divineGeneral.upsert>[0]);
    }
  });
}

afterEach(async () => {
  for (const app of [...apps]) {
    apps.delete(app);
    await app.close().catch(() => undefined);
  }
});

describe('Wave 6A WP8 原版对齐（T6A-5/6/7）', () => {
  it('T6A-5 橙魂档位：tierId 1 (60→120/50%) 与 tierId 2 (60→240/50%) 严格按已解码原表，橙魂不足/非法档位回滚', async () => {
    // ref: js-origin/extracted/tables/device/orange_soul_exchanges.json
    //   [{id:1,orange_cost:60,skill_point:120,chance:50},{id:2,orange_cost:60,skill_point:240,chance:50}]
    let seedValue = 700;
    const app = await openApp(() => Date.UTC(2026, 11, 22, 8, 0, 0), () => ++seedValue);
    const auth = await login(app);
    const headers = { authorization: `Bearer ${auth.token}` };
    await setPlayer(app, auth.playerId, { copper: 100_000_000 });

    // 建立 divineGeneral 行后再用 repo 直接设橙魂
    await action(app, headers, '/api/v1/p7/divine-general/exchange', { kind: 'soul', amount: 1 });
    await setDivineSoul(app, auth.playerId, 360);
    let state = await readState(app, headers);
    expect(state.divineGeneral.soul).toBe(360);
    expect(state.divineGeneral.orangeSoulTiers).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ tierId: 1, orangeCost: 60, skillPoint: 120, chance: 50 }),
        expect.objectContaining({ tierId: 2, orangeCost: 60, skillPoint: 240, chance: 50 }),
      ]),
    );
    const spBefore = state.divineGeneral.skillPoints;

    // 档位 1：扣 60 橙魂，按 chance=50% roll 1 次，命中(1)则得 120 技能点
    const tier1 = await action(app, headers, '/api/v1/p7/divine-general/exchange', {
      kind: 'skill',
      tierId: 1,
    });
    expect(tier1.result.tierId).toBe(1);
    expect(tier1.result.chance).toBe(50);
    expect(tier1.result.soulCost).toBe(60);
    const hits1 = Number(tier1.result.hits);
    const gain1 = Number(tier1.result.skillPointsGained);
    expect(hits1 === 0 || hits1 === 1).toBe(true);
    expect(gain1).toBe(hits1 * 120);
    expect(tier1.state.divineGeneral.soul).toBe(300);
    const spAfterTier1 = spBefore + gain1;
    expect(tier1.state.divineGeneral.skillPoints).toBe(spAfterTier1);

    // 档位 2：扣 60 橙魂，命中(1)得 240 技能点
    const tier2 = await action(app, headers, '/api/v1/p7/divine-general/exchange', {
      kind: 'skill',
      tierId: 2,
    });
    expect(tier2.result.tierId).toBe(2);
    expect(tier2.result.chance).toBe(50);
    expect(tier2.result.soulCost).toBe(60);
    const hits2 = Number(tier2.result.hits);
    const gain2 = Number(tier2.result.skillPointsGained);
    expect(hits2 === 0 || hits2 === 1).toBe(true);
    expect(gain2).toBe(hits2 * 240);
    expect(tier2.state.divineGeneral.soul).toBe(240);
    const spAfterTier2 = spAfterTier1 + gain2;
    expect(tier2.state.divineGeneral.skillPoints).toBe(spAfterTier2);

    // amount=2 按份数倍乘 orange_cost 并 roll 2 次（每命中 1 次 +120）
    await setDivineSoul(app, auth.playerId, 360);
    const tier1x2 = await action(app, headers, '/api/v1/p7/divine-general/exchange', {
      kind: 'skill',
      tierId: 1,
      amount: 2,
    });
    expect(tier1x2.result.soulCost).toBe(120);
    expect(tier1x2.result.count).toBe(2);
    const hits12 = Number(tier1x2.result.hits);
    const gain12 = Number(tier1x2.result.skillPointsGained);
    expect(hits12 === 0 || hits12 === 1 || hits12 === 2).toBe(true);
    expect(gain12).toBe(hits12 * 120);
    expect(tier1x2.state.divineGeneral.soul).toBe(240);
    const spAfterTier1x2 = spAfterTier2 + gain12;
    expect(tier1x2.state.divineGeneral.skillPoints).toBe(spAfterTier1x2);

    // 橙魂不足（需 60 仅有 59）→ 400 回滚
    await setDivineSoul(app, auth.playerId, 59);
    const poor = await app.inject({
      method: 'POST',
      url: '/api/v1/p7/divine-general/exchange',
      headers,
      payload: { kind: 'skill', tierId: 2 },
    });
    expect(poor.statusCode).toBe(400);
    state = await readState(app, headers);
    expect(state.divineGeneral.soul).toBe(59);
    expect(state.divineGeneral.skillPoints).toBe(spAfterTier1x2);

    // 非法档位 → 404 回滚
    const badTier = await app.inject({
      method: 'POST',
      url: '/api/v1/p7/divine-general/exchange',
      headers,
      payload: { kind: 'skill', tierId: 999 },
    });
    expect(badTier.statusCode).toBe(404);
    expect((await readState(app, headers)).divineGeneral.soul).toBe(59);

    // 不传 tierId 的旧逻辑保持 1 橙魂 → >=100 技能点
    await setDivineSoul(app, auth.playerId, 1);
    const legacy = await action(app, headers, '/api/v1/p7/divine-general/exchange', {
      kind: 'skill',
      amount: 1,
    });
    expect(legacy.state.divineGeneral.soul).toBe(0);
    expect(legacy.state.divineGeneral.skillPoints).toBeGreaterThanOrEqual(100);
  });

  it('T6A-6 卡包 bagId 过滤与非法 bagId 拒绝；保底持久化 49→必出 rank4→归 0', async () => {
    let seedValue = 1200;
    const now = Date.UTC(2026, 11, 22, 8, 0, 0);
    const app = await openApp(() => now, () => ++seedValue);
    const auth = await login(app);
    const headers = { authorization: `Bearer ${auth.token}` };
    await setPlayer(app, auth.playerId, { gold: 10_000_000, copper: 100_000_000 });
    const pack = await loadWp8ProgressionPack(app.context.tables);

    const bagId = 2;
    const bagRows = pack.tables.general_shengjie_bags.filter((row) => row.bag_id === bagId);
    expect(bagRows.length).toBeGreaterThan(0);
    const expectedTemplateIds = new Set(
      bagRows
        .map((bag) => findShengjieTemplateForBag(pack.tables, bag))
        .filter((t): t is NonNullable<typeof t> => t !== null)
        .map((t) => wp8ShengjieTemplateId(t.upgrade_start_id)),
    );
    const lottery = pack.tables.general_shengjie_lotterys[0]!;
    const draws = Math.min(3, lottery.gold_times);
    expect(draws).toBeGreaterThan(0);
    for (let i = 0; i < draws; i += 1) {
      const res = await action(app, headers, '/api/v1/p7/shengjie/draw', {
        mode: 'gold',
        bagId,
      });
      const card = res.result.card as { templateId: string; source: string };
      expect(res.result.bagId).toBe(bagId);
      expect(expectedTemplateIds.has(card.templateId)).toBe(true);
      expect(res.state.shengjie.bagId).toBe(bagId);
      expect(res.state.shengjie.bags).toContain(bagId);
      expect(typeof res.result.isBaodi).toBe('boolean');
      expect(typeof res.result.baodiTimes).toBe('number');
    }

    const beforeBad = await readState(app, headers);
    const badBag = await app.inject({
      method: 'POST',
      url: '/api/v1/p7/shengjie/draw',
      headers,
      payload: { mode: 'gold', bagId: 999 },
    });
    expect(badBag.statusCode).toBe(400);
    expect((await readState(app, headers)).shengjie.totalCards).toBe(beforeBad.shengjie.totalCards);

    // 直接把保底计数置为阈值-1，下一次抽卡必出高阶 rank 4 并清零
    await app.context.db.client.execute({
      sql: 'DELETE FROM player_shengjie_lottery_state WHERE player_id = ?',
      args: [auth.playerId],
    });
    await app.context.db.client.execute({
      sql: `INSERT INTO player_shengjie_lottery_state
        (player_id, bag_id, free_times, money_times, gold_times, baodi_times, date_key, updated_at)
        VALUES (?, ?, 0, 0, 0, ?, '2026-12-22', ?)`,
      args: [auth.playerId, bagId, SHENGJIE_BAODI_THRESHOLD - 1, now],
    });
    const beforeBaodi = await readState(app, headers);
    expect(beforeBaodi.shengjie.baodiTimes).toBe(SHENGJIE_BAODI_THRESHOLD - 1);
    expect(beforeBaodi.shengjie.baodiThreshold).toBe(SHENGJIE_BAODI_THRESHOLD);

    const baodi = await action(app, headers, '/api/v1/p7/shengjie/draw', {
      mode: 'gold',
      bagId,
    });
    expect(baodi.result.isBaodi).toBe(true);
    expect(baodi.result.rank).toBe(4);
    expect((baodi.result.card as { cardRank: number }).cardRank).toBe(4);
    expect(baodi.result.baodiTimes).toBe(0);
    expect(baodi.state.shengjie.baodiTimes).toBe(0);

    const rawRow = await app.context.db.client.execute({
      sql: 'SELECT baodi_times FROM player_shengjie_lottery_state WHERE player_id = ?',
      args: [auth.playerId],
    });
    expect(Number((rawRow.rows[0] as Record<string, unknown>).baodi_times)).toBe(0);

    // 非保底抽卡按高阶是否命中累计/清零
    const after = await action(app, headers, '/api/v1/p7/shengjie/draw', {
      mode: 'gold',
      bagId,
    });
    expect(after.result.isBaodi).toBe(false);
    expect(after.result.baodiTimes).toBe(after.result.rank === 4 ? 0 : 1);
  });

  it('T6A-6 分解得将印 general_seal → buy 按 buy_num 换指定卡 → 同名升阶战力提升', async () => {
    const now = Date.UTC(2026, 11, 22, 8, 0, 0);
    const app = await openApp(() => now, () => 4242);
    const auth = await login(app);
    const headers = { authorization: `Bearer ${auth.token}` };
    await setPlayer(app, auth.playerId, { gold: 10_000_000, copper: 100_000_000 });
    const pack = await loadWp8ProgressionPack(app.context.tables);

    // 选两个不同的 rank 1 模板：一个留作升阶目标，一个用于分解产碎片
    const rank1Templates = pack.tables.general_shengjie_templates
      .filter((row) => row.card_rank === 1)
      .sort((a, b) => a.upgrade_start_id - b.upgrade_start_id);
    expect(rank1Templates.length).toBeGreaterThanOrEqual(2);
    const targetTpl = rank1Templates[0]!;
    const fodderTpl = rank1Templates[1]!;
    const targetTemplateId = wp8ShengjieTemplateId(targetTpl.upgrade_start_id);
    const fodderTemplateId = wp8ShengjieTemplateId(fodderTpl.upgrade_start_id);
    const step = getShengjieUpgradeStep(pack.tables, targetTemplateId, targetTpl.upgrade_start_id);
    expect(step.next).not.toBeNull();
    const extraCopiesNeeded = Math.max(0, step.copyCost - 1);

    await app.context.db.withTransaction(async (tx) => {
      const repos = createRepositories(tx);
      const insertCard = async (id: string, tplUpgradeStart: number, templateId: string) => {
        await repos.wp8.shengjieCards.insert({
          id,
          playerId: auth.playerId,
          templateId,
          upgradeId: tplUpgradeStart,
          source: 'seed',
          acquiredDateKey: '2026-12-22',
          createdAt: now,
          updatedAt: now,
        });
      };
      await insertCard('target_main', targetTpl.upgrade_start_id, targetTemplateId);
      for (let i = 0; i < extraCopiesNeeded; i += 1) {
        await insertCard(`target_extra_${i}`, targetTpl.upgrade_start_id, targetTemplateId);
      }
      for (let i = 0; i < 6; i += 1) {
        await insertCard(`fodder_${i}`, fodderTpl.upgrade_start_id, fodderTemplateId);
      }
    });

    const setRow = pack.tables.general_shengjie_sets.find((row) => row.rank === 1)!;
    expect(setRow.disassemble_num).toBe(80);
    expect(setRow.buy_num).toBe(400);

    const before = await readState(app, headers);
    expect(before.shengjie.generalSeal).toBe(0);

    // 单卡 cardId 分解（省略 count 默认 1）
    const single = await action(app, headers, '/api/v1/p7/shengjie/disassemble', {
      cardId: 'fodder_0',
    });
    expect(single.result.disassembledCount).toBe(1);
    expect(single.result.sealGained).toBe(80);
    expect(single.result.cardRank).toBe(1);
    expect(single.result.generalSeal).toBe(80);
    expect(single.state.shengjie.generalSeal).toBe(80);
    expect(single.state.shengjie.cards.some((c) => c.id === 'fodder_0')).toBe(false);

    // 批量分解剩余 4 张 fodder（fodder_1..4），留 fodder_5 验证不足 count 回滚
    const batch = await action(app, headers, '/api/v1/p7/shengjie/disassemble', {
      templateId: fodderTemplateId,
      count: 4,
    });
    expect(batch.result.disassembledCount).toBe(4);
    expect(batch.result.sealGained).toBe(320);
    expect(batch.result.generalSeal).toBe(400);
    expect(batch.result.cardIds).toHaveLength(4);

    // 碎片不足时 buy rank 4（buy_num=3000）→ 400 回滚且碎片/卡数不变
    const rank4Tpl = pack.tables.general_shengjie_templates.find((row) => row.card_rank === 4)!;
    const poorBuy = await app.inject({
      method: 'POST',
      url: '/api/v1/p7/shengjie/buy',
      headers,
      payload: { templateId: wp8ShengjieTemplateId(rank4Tpl.upgrade_start_id) },
    });
    expect(poorBuy.statusCode).toBe(400);
    const afterPoorBuy = await readState(app, headers);
    expect(afterPoorBuy.shengjie.generalSeal).toBe(400);
    expect(afterPoorBuy.shengjie.totalCards).toBe(batch.state.shengjie.totalCards);

    // 分解超过持有数量 → 失败回滚
    const tooMany = await app.inject({
      method: 'POST',
      url: '/api/v1/p7/shengjie/disassemble',
      headers,
      payload: { templateId: fodderTemplateId, count: 10 },
    });
    expect(tooMany.statusCode).toBeGreaterThanOrEqual(400);
    expect((await readState(app, headers)).shengjie.generalSeal).toBe(400);

    // 按 buy_num=400 定向购买指定目标卡
    const powerBefore = afterPoorBuy.player.combatPower;
    const bought = await action(app, headers, '/api/v1/p7/shengjie/buy', {
      templateId: targetTemplateId,
    });
    expect(bought.result.kind).toBe('buy');
    expect(bought.result.templateId).toBe(targetTemplateId);
    expect(bought.result.sealCost).toBe(400);
    expect(bought.result.generalSeal).toBe(0);
    const boughtCard = bought.result.card as { id: string; templateId: string; upgradeId: number; source: string };
    expect(boughtCard.templateId).toBe(targetTemplateId);
    expect(boughtCard.source).toBe('buy');
    expect(bought.state.shengjie.generalSeal).toBe(0);

    // 买回的同名卡与目标主卡凑齐 copyCost 升阶，战力提升
    const upgraded = await action(app, headers, '/api/v1/p7/shengjie/upgrade', {
      cardId: 'target_main',
    });
    const upgradedCard = upgraded.result.card as { upgradeId: number };
    expect(upgradedCard.upgradeId).toBeGreaterThan(targetTpl.upgrade_start_id);
    expect(upgraded.state.player.combatPower).toBeGreaterThan(powerBefore);

    // 也支持 originId 购买（碎片不足应 400，不扣碎片）
    const targetTemplateRow = findShengjieTemplateById(pack.tables, targetTemplateId)!;
    const originBuyPoor = await app.inject({
      method: 'POST',
      url: '/api/v1/p7/shengjie/buy',
      headers,
      payload: { originId: targetTemplateRow.origin_id },
    });
    expect(originBuyPoor.statusCode).toBe(400);
    // 验证 currency 独立存储在 wp7 currencies（非 spirit）
    expect(afterPoorBuy.player.spirit).toBe(before.player.spirit);
    expect(SHENGJIE_SEAL_CURRENCY).toBe('general_seal');
  });

  it('T6A-7 将星 poolIds 多选上阵、5 轮进度与指定 poolId/heroId 定向复活（2 次免费后 20 元宝）', async () => {
    let seedValue = 5000;
    const now = Date.UTC(2026, 11, 22, 8, 0, 0);
    const app = await openApp(() => now, () => ++seedValue);
    const auth = await login(app);
    const headers = { authorization: `Bearer ${auth.token}` };
    await setPlayer(app, auth.playerId, {
      level: 200,
      copper: 100_000_000,
      gold: 100_000_000,
      spirit: 100_000_000,
    });

    const refreshed = await action(app, headers, '/api/v1/p7/general-star/refresh', {});
    const pool = refreshed.state.generalStar.pool;
    expect(pool).toHaveLength(6);

    const lineup = [pool[0]!.id, pool[1]!.id, pool[2]!.id];
    const selected = await action(app, headers, '/api/v1/p7/general-star/select', {
      poolIds: lineup,
    });
    expect(selected.state.generalStar.lineupPoolIds).toEqual(lineup);
    expect(selected.state.generalStar.selectedPoolId).toBe(pool[0]!.id);

    // 非法候选多选 → 404 且不覆盖原阵容
    const badSelect = await app.inject({
      method: 'POST',
      url: '/api/v1/p7/general-star/select',
      headers,
      payload: { poolIds: ['not_in_pool'] },
    });
    expect(badSelect.statusCode).toBe(404);
    expect((await readState(app, headers)).generalStar.lineupPoolIds).toEqual(lineup);

    // 多将上阵挑战：maxRounds 按已解码原表为 5，轮次进度在 1..5 内
    const challenged = await action(app, headers, '/api/v1/p7/general-star/challenge', {});
    expect((challenged.result.battleReport as { maxRounds: number }).maxRounds).toBe(5);
    expect(challenged.state.generalStar.dailyUsed).toBe(1);
    expect(challenged.state.generalStar.currentRound).toBeGreaterThanOrEqual(1);
    expect(challenged.state.generalStar.currentRound).toBeLessThanOrEqual(5);

    // 构造带阵亡标记的未结算失败挑战（新字段 + 旧 active 兼容）
    const dead = [pool[0]!.id, pool[1]!.id];
    const writeFailedChallenge = async (usedRevives: number) => {
      await app.context.db.withTransaction(async (tx) => {
        const repos = createRepositories(tx);
        const row = await repos.wp8.generalStar.findByPlayerId(auth.playerId);
        await repos.wp8.generalStar.upsert({
          playerId: auth.playerId,
          starLevel: row?.starLevel ?? 0,
          starExp: row?.starExp ?? 0,
          dailyDateKey: '2026-12-22',
          dailyUsed: 1,
          refreshUsed: 1,
          poolJson: JSON.stringify({
            pool,
            lineupPoolIds: lineup,
            deadPoolIds: dead,
          }),
          selectedPoolId: pool[0]!.id,
          activeChallengeJson: JSON.stringify({
            id: 'wp8-failed-6a',
            enemyTemplateIds: ['hero_gen_67', 'hero_gen_68'],
            seed: 123,
            round: 1,
            usedRevives,
            won: false,
            rounds: 5,
            createdAt: now,
            deadPoolIds: dead,
          }),
          updatedAt: now,
        });
      });
    };

    await writeFailedChallenge(0);
    const blocked = await app.inject({
      method: 'POST',
      url: '/api/v1/p7/general-star/challenge',
      headers,
      payload: {},
    });
    expect(blocked.statusCode).toBe(409);
    const midState = await readState(app, headers);
    expect(midState.generalStar.deadPoolIds).toEqual(expect.arrayContaining(dead));
    expect(midState.generalStar.lineupPoolIds).toEqual(lineup);
    expect(midState.generalStar.currentRound).toBe(1);

    // 前 2 次免费定向复活（ref: general_star_params.revive_free_times=2）：poolId 与 heroId（匹配 templateId）均支持
    for (let attempt = 0; attempt < 2; attempt += 1) {
      await writeFailedChallenge(attempt);
      const payload: Record<string, unknown> =
        attempt === 1
          ? { challengeId: 'wp8-failed-6a', heroId: pool[0]!.templateId }
          : { challengeId: 'wp8-failed-6a', poolId: pool[0]!.id };
      const revived = await action(app, headers, '/api/v1/p7/general-star/revive', payload);
      expect(revived.result.free).toBe(true);
      expect(revived.result.cost).toMatchObject({ amount: 0 });
      const report = revived.result.battleReport as {
        maxRounds: number;
        finalUnits: Array<{ id: string; alive: boolean }>;
      };
      expect(report.maxRounds).toBe(5);
      if (revived.result.won === true) {
        expect(revived.result.deadPoolIds).toEqual([]);
      } else {
        const targetUnit = report.finalUnits.find((u) => u.id === `wp8_selected_${pool[0]!.id}`);
        if (targetUnit && targetUnit.alive) {
          expect(revived.result.deadPoolIds as string[]).not.toContain(pool[0]!.id);
        }
      }
    }

    // 未结算失败挑战下：存活将不可定向复活（409）、已阵亡将不可编入阵容（409）、禁止刷池洗白（409）
    await writeFailedChallenge(0);
    const reviveAlive = await app.inject({
      method: 'POST',
      url: '/api/v1/p7/general-star/revive',
      headers,
      payload: { challengeId: 'wp8-failed-6a', poolId: pool[2]!.id },
    });
    expect(reviveAlive.statusCode).toBe(409);

    const selectDead = await app.inject({
      method: 'POST',
      url: '/api/v1/p7/general-star/select',
      headers,
      payload: { poolIds: [pool[0]!.id] },
    });
    expect(selectDead.statusCode).toBe(409);

    const refreshDuringActive = await app.inject({
      method: 'POST',
      url: '/api/v1/p7/general-star/refresh',
      headers,
      payload: {},
    });
    expect(refreshDuringActive.statusCode).toBe(409);

    // 第 3 次复活（usedRevives=2 已达免费上限，ref: general_star_params.revive_gold_cost=20）→ 扣 20 元宝
    await writeFailedChallenge(2);
    await setPlayer(app, auth.playerId, { gold: 10_000_000 });
    const paidRevive = await action(app, headers, '/api/v1/p7/general-star/revive', {
      challengeId: 'wp8-failed-6a',
      poolId: pool[0]!.id,
    });
    expect(paidRevive.result.free).toBe(false);
    expect(paidRevive.result.cost).toMatchObject({ currency: 'gold', amount: 20 });
    expect(paidRevive.state.player.gold).toBe(10_000_000 - 20);
    expect((paidRevive.result.battleReport as { maxRounds: number }).maxRounds).toBe(5);

    // 未结算失败存在时，不在候选池的 poolId 定向复活 → 404
    await writeFailedChallenge(0);
    const badRevive = await app.inject({
      method: 'POST',
      url: '/api/v1/p7/general-star/revive',
      headers,
      payload: { challengeId: 'wp8-failed-6a', poolId: 'nonexistent_pool' },
    });
    expect(badRevive.statusCode).toBe(404);
  });

  it('T6A-6 回归：抽卡→分解删卡不可绕过日上限（跨日重置日次数但保留保底），且禁止分解已升阶主卡', async () => {
    let seedValue = 7000;
    let clockMs = Date.UTC(2026, 11, 22, 8, 0, 0);
    const app = await openApp(() => clockMs, () => ++seedValue);
    const auth = await login(app);
    const headers = { authorization: `Bearer ${auth.token}` };
    await setPlayer(app, auth.playerId, {
      level: 80,
      copper: 100_000_000,
      gold: 100_000_000,
      spirit: 100_000_000,
    });

    const initialState = await readState(app, headers);
    const freeLimit = initialState.shengjie.freeDrawsRemaining;
    const bagId = (initialState.shengjie.bags ?? [1])[0]!;
    expect(freeLimit).toBeGreaterThan(0);

    // 抽满免费次数并在每抽后立刻分解删除该卡，验证日次数严格保留在 player_shengjie_lottery_state
    for (let i = 0; i < freeLimit; i += 1) {
      const drawn = await action(app, headers, '/api/v1/p7/shengjie/draw', { mode: 'free', bagId });
      const card = drawn.result.card as { id: string };
      await action(app, headers, '/api/v1/p7/shengjie/disassemble', { cardId: card.id, count: 1 });
    }
    const afterAllFree = await readState(app, headers);
    expect(afterAllFree.shengjie.freeDrawsRemaining).toBe(0);
    const baodiBeforeDayFlip = afterAllFree.shengjie.baodiTimes ?? 0;

    // 即使卡表为空，再次免费抽卡仍必须被 409 拦截
    const exploitDraw = await app.inject({
      method: 'POST',
      url: '/api/v1/p7/shengjie/draw',
      headers,
      payload: { mode: 'free', bagId },
    });
    expect(exploitDraw.statusCode).toBe(409);

    // 跨 UTC 日切：免费次数归 0 可再抽，但保底计数保留
    clockMs += 24 * 60 * 60 * 1000;
    const nextDayState = await readState(app, headers);
    expect(nextDayState.shengjie.freeDrawsRemaining).toBe(freeLimit);
    expect(nextDayState.shengjie.baodiTimes).toBe(baodiBeforeDayFlip);

    // 已升阶主卡禁止分解：准备 2 张同名白卡 + 1 张已升阶主卡，验证按 cardId 拆主卡 409，按 templateId 只拆白卡保护主卡
    const pack = await loadWp8ProgressionPack(app.context.tables);
    const tpl = pack.tables.general_shengjie_templates[0]!;
    const templateId = wp8ShengjieTemplateId(tpl.upgrade_start_id);
    await app.context.db.withTransaction(async (tx) => {
      const repos = createRepositories(tx);
      await repos.wp8.shengjieCards.insert({
        id: 'sj-main-upgraded',
        playerId: auth.playerId,
        templateId,
        upgradeId: tpl.upgrade_start_id + 1,
        source: 'money',
        acquiredDateKey: '2026-12-23',
        createdAt: clockMs - 2000,
        updatedAt: clockMs - 2000,
      });
      await repos.wp8.shengjieCards.insert({
        id: 'sj-dup-base',
        playerId: auth.playerId,
        templateId,
        upgradeId: tpl.upgrade_start_id,
        source: 'money',
        acquiredDateKey: '2026-12-23',
        createdAt: clockMs - 1000,
        updatedAt: clockMs - 1000,
      });
    });

    const rejectMain = await app.inject({
      method: 'POST',
      url: '/api/v1/p7/shengjie/disassemble',
      headers,
      payload: { cardId: 'sj-main-upgraded', count: 1 },
    });
    expect(rejectMain.statusCode).toBe(409);

    const safeDisassemble = await action(app, headers, '/api/v1/p7/shengjie/disassemble', {
      templateId,
      count: 1,
    });
    expect(safeDisassemble.result.cardIds).toEqual(['sj-dup-base']);
    const remainingIds = safeDisassemble.state.shengjie.cards.map((c) => c.id);
    expect(remainingIds).toContain('sj-main-upgraded');
    expect(remainingIds).not.toContain('sj-dup-base');
  });
});
