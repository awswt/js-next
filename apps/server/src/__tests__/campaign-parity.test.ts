/**
 * Phase 9.5 WP1/WP2 服务端集成测试。
 *
 * 覆盖：
 * - 累计星数汇总与 35 档奖励单领 / 一键领取 / 防重
 * - 章节宝箱与首杀悬赏的领取条件、原子并发防重与 applyRewards
 * - 特殊通关条件结算、评星封顶、条件未达成不发首通额外奖励、重试达成后补发并持久化
 */
import { randomUUID } from 'node:crypto';
import { afterEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import {
  ApiErrorResponseSchema,
  AuthResponseSchema,
  CampaignChapterExtrasResponseSchema,
  CampaignResultResponseSchema,
  CampaignStarAwardsResponseSchema,
  ClaimCampaignBountyResponseSchema,
  ClaimCampaignChestResponseSchema,
  ClaimCampaignStarAwardResponseSchema,
  type PlayerStateResponse,
} from '@js/shared';
import { buildApp } from '../app.js';
import { loadTables, type LoadedTables } from '../config/table-loader.js';
import { createRepositories } from '../db/repositories.js';

const TEST_JWT_SECRET = 'p9-5-wp1-wp2-campaign-test-secret-0123456789';
const NOW = Date.UTC(2026, 11, 22, 10, 0, 0);

const apps = new Set<FastifyInstance>();

afterEach(async () => {
  for (const app of [...apps]) {
    apps.delete(app);
    await app.close();
  }
});

async function openApp(): Promise<{ app: FastifyInstance; tables: LoadedTables }> {
  const app = await buildApp({
    logger: false,
    databaseUrl: ':memory:',
    jwtSecret: TEST_JWT_SECRET,
    now: () => NOW,
    seedGenerator: () => 6,
    heartbeatIntervalMs: 10_000,
    authRateLimit: false,
    gmAccount: false,
    redisUrl: null,
  });
  apps.add(app);
  const tables = await loadTables();
  return { app, tables };
}

async function createGuest(app: FastifyInstance) {
  const response = await app.inject({ method: 'POST', url: '/api/v1/auth/guest', payload: {} });
  expect(response.statusCode).toBe(201);
  return AuthResponseSchema.parse(response.json());
}

async function readState(app: FastifyInstance, token: string): Promise<PlayerStateResponse> {
  const response = await app.inject({
    method: 'GET',
    url: '/api/v1/player/state',
    headers: { authorization: `Bearer ${token}` },
  });
  expect(response.statusCode).toBe(200);
  return response.json() as PlayerStateResponse;
}

async function seedCampaignProgress(
  app: FastifyInstance,
  playerId: string,
  stageIds: readonly string[],
  stars: number,
): Promise<void> {
  await app.context.db.withTransaction(async (tx) => {
    const repos = createRepositories(tx);
    for (const stageId of stageIds) {
      const existing = await repos.campaign.findByPlayerAndStage(playerId, stageId);
      if (existing) {
        await repos.campaign.update(existing.id, {
          stars: Math.max(existing.stars, stars),
          clearedAt: existing.clearedAt ?? NOW,
          updatedAt: NOW,
        });
      } else {
        await repos.campaign.create({
          playerId,
          stageId,
          stars,
          clearedAt: NOW,
          firstClearRewardedAt: NOW,
          dailyAttempts: 0,
          clears: 1,
          updatedAt: NOW,
        });
      }
    }
  });
}

async function boostRoster(
  app: FastifyInstance,
  tables: LoadedTables,
  playerId: string,
  options: { size?: number; mainHeroFormId?: string; includeTemplates?: readonly string[] } = {},
): Promise<void> {
  const targetSize = options.size ?? 9;
  await app.context.db.withTransaction(async (tx) => {
    const repos = createRepositories(tx);
    const owned = await repos.heroes.listByPlayer(playerId);
    const ownedByTemplate = new Map(owned.map((row) => [row.templateId, row]));
    const teamIds = owned.slice(0, targetSize).map((row) => row.id);
    for (const row of owned) {
      await repos.heroes.update(row.id, { level: 180, star: 15, updatedAt: NOW });
    }

    const ranked = [...tables.heroes].sort(
      (a, b) => b.base.hp + b.base.atk * 5 - (a.base.hp + a.base.atk * 5),
    );
    const desiredTemplates = [
      ...(options.includeTemplates ?? []),
      ...ranked.map((hero) => hero.id),
    ];
    for (const templateId of desiredTemplates) {
      if (teamIds.length >= targetSize) break;
      if (ownedByTemplate.has(templateId)) continue;
      if (!tables.heroesById.has(templateId)) continue;
      const id = randomUUID();
      await repos.heroes.createMany([
        {
          id,
          playerId,
          templateId,
          level: 180,
          star: 15,
          exp: 0,
          isMainHero: false,
          equipmentJson: '{}',
          amuletId: null,
          createdAt: NOW,
          updatedAt: NOW,
        },
      ]);
      ownedByTemplate.set(templateId, {
        id,
        playerId,
        templateId,
        level: 180,
        star: 15,
        exp: 0,
        isMainHero: false,
        equipmentJson: '{}',
        amuletId: null,
        createdAt: NOW,
        updatedAt: NOW,
      });
      teamIds.push(id);
    }

    const slots = Array.from({ length: 9 }, (_, index) => teamIds[index] ?? null);
    await repos.formations.upsert(playerId, slots, NOW);
    if (options.mainHeroFormId) {
      await repos.players.update(playerId, {
        mainHeroFormId: options.mainHeroFormId,
        updatedAt: NOW,
      });
    }
  });
}

async function addHeroToFormation(
  app: FastifyInstance,
  playerId: string,
  templateId: string,
): Promise<void> {
  await app.context.db.withTransaction(async (tx) => {
    const repos = createRepositories(tx);
    const owned = await repos.heroes.listByPlayer(playerId);
    let hero = owned.find((row) => row.templateId === templateId);
    if (!hero) {
      const id = randomUUID();
      await repos.heroes.createMany([
        {
          id,
          playerId,
          templateId,
          level: 180,
          star: 15,
          exp: 0,
          isMainHero: false,
          equipmentJson: '{}',
          amuletId: null,
          createdAt: NOW,
          updatedAt: NOW,
        },
      ]);
      hero = {
        id,
        playerId,
        templateId,
        level: 180,
        star: 15,
        exp: 0,
        isMainHero: false,
        equipmentJson: '{}',
        amuletId: null,
        createdAt: NOW,
        updatedAt: NOW,
      };
    }
    const formation = await repos.formations.findByPlayerId(playerId);
    const currentSlots: Array<string | null> = formation
      ? [
          formation.slot0,
          formation.slot1,
          formation.slot2,
          formation.slot3,
          formation.slot4,
          formation.slot5,
          formation.slot6,
          formation.slot7,
          formation.slot8,
        ]
      : new Array<string | null>(9).fill(null);
    if (!currentSlots.includes(hero.id)) {
      const emptyIndex = currentSlots.findIndex((slot) => slot === null);
      currentSlots[emptyIndex >= 0 ? emptyIndex : 8] = hero.id;
      await repos.formations.upsert(playerId, currentSlots, NOW);
    }
  });
}

describe('WP1 累计星级奖励', () => {
  it('实时汇总章节/总星数，单档与一键领取均通过事务发放且幂等防重', async () => {
    const { app, tables } = await openApp();
    const auth = await createGuest(app);
    const headers = { authorization: `Bearer ${auth.token}` };

    const initialRes = await app.inject({ method: 'GET', url: '/api/v1/campaign/star-awards', headers });
    expect(initialRes.statusCode).toBe(200);
    const initial = CampaignStarAwardsResponseSchema.parse(initialRes.json());
    expect(initial.totalStars).toBe(0);
    expect(initial.maxStars).toBe(450 * 3);
    expect(initial.tableMaxStars).toBe(2100);
    expect(initial.awards).toHaveLength(35);
    expect(initial.claimableCount).toBe(0);
    expect(initial.awards.find((award) => award.id === '1')).toMatchObject({
      needStars: 60,
      claimed: false,
      claimable: false,
      reachableInMainline: true,
    });
    expect(initial.awards.find((award) => award.id === '36')).toMatchObject({
      needStars: 2100,
      reachableInMainline: false,
    });

    const insufficient = await app.inject({
      method: 'POST',
      url: '/api/v1/campaign/star-awards/claim',
      headers,
      payload: { awardId: '1' },
    });
    expect(insufficient.statusCode).toBe(409);
    expect(ApiErrorResponseSchema.parse(insufficient.json())).toMatchObject({
      code: 'CONFLICT',
      details: { requiredStars: 60, currentStars: 0 },
    });

    const sortedStageIds = [...tables.stages]
      .sort((a, b) => a.chapter - b.chapter || a.index - b.index)
      .map((stage) => stage.id);
    await seedCampaignProgress(app, auth.playerId, sortedStageIds.slice(0, 20), 3);

    const sixtyRes = await app.inject({ method: 'GET', url: '/api/v1/campaign/star-awards', headers });
    const sixty = CampaignStarAwardsResponseSchema.parse(sixtyRes.json());
    expect(sixty.totalStars).toBe(60);
    expect(sixty.chapters[0]).toMatchObject({ chapter: 1, earned: 18, max: 18 });
    expect(sixty.claimableCount).toBe(1);
    expect(sixty.awards.find((award) => award.id === '1')).toMatchObject({ claimed: false, claimable: true });

    const claimOneRes = await app.inject({
      method: 'POST',
      url: '/api/v1/campaign/star-awards/claim',
      headers,
      payload: { awardId: '1' },
    });
    expect(claimOneRes.statusCode).toBe(200);
    const claimedOne = ClaimCampaignStarAwardResponseSchema.parse(claimOneRes.json());
    expect(claimedOne.awarded).toHaveLength(1);
    expect(claimedOne.rewards).toContainEqual({
      type: 'ITEM',
      itemId: 'item_mat_enhance_stone',
      amount: 20,
    });
    expect(
      claimedOne.playerState.inventory.find((item) => item.itemId === 'item_mat_enhance_stone')?.quantity,
    ).toBe(20);
    expect(claimedOne.starAwards.claimableCount).toBe(0);
    expect(claimedOne.starAwards.awards.find((award) => award.id === '1')?.claimed).toBe(true);

    const duplicateRes = await app.inject({
      method: 'POST',
      url: '/api/v1/campaign/star-awards/claim',
      headers,
      payload: { awardId: '1' },
    });
    expect(duplicateRes.statusCode).toBe(409);
    expect(ApiErrorResponseSchema.parse(duplicateRes.json()).code).toBe('EVENT_ALREADY_CLAIMED');
    expect((await readState(app, auth.token)).player.id).toBe(auth.playerId);

    await seedCampaignProgress(app, auth.playerId, sortedStageIds.slice(20, 40), 3);
    const claimAllRes = await app.inject({
      method: 'POST',
      url: '/api/v1/campaign/star-awards/claim-all',
      headers,
      payload: {},
    });
    expect(claimAllRes.statusCode).toBe(200);
    const claimedAll = ClaimCampaignStarAwardResponseSchema.parse(claimAllRes.json());
    expect(claimedAll.awarded.map((award) => award.awardId)).toEqual(['2']);
    expect(claimedAll.rewards).toContainEqual({
      type: 'ITEM',
      itemId: 'item_orig_main_6',
      amount: 8,
    });
    expect(claimedAll.starAwards.totalStars).toBe(120);

    const secondAllRes = await app.inject({
      method: 'POST',
      url: '/api/v1/campaign/star-awards/claim-all',
      headers,
      payload: {},
    });
    expect(secondAllRes.statusCode).toBe(200);
    const secondAll = ClaimCampaignStarAwardResponseSchema.parse(secondAllRes.json());
    expect(secondAll.awarded).toEqual([]);
    expect(secondAll.rewards).toEqual([]);
    const inventory = secondAll.playerState.inventory;
    expect(inventory.find((item) => item.itemId === 'item_orig_main_6')?.quantity).toBe(8);
    expect(inventory.find((item) => item.itemId === 'item_mat_enhance_stone')?.quantity).toBe(20);
  });
});

describe('WP2 章节宝箱与 BOSS 首杀悬赏', () => {
  it('chapter-extras 返回章节进度/宝箱/悬赏，并发重复领取只成功一次', async () => {
    const { app } = await openApp();
    const auth = await createGuest(app);
    const headers = { authorization: `Bearer ${auth.token}` };

    await seedCampaignProgress(app, auth.playerId, ['stage_1_1'], 2);
    const extrasRes = await app.inject({
      method: 'GET',
      url: '/api/v1/campaign/chapter-extras?chapter=1',
      headers,
    });
    expect(extrasRes.statusCode).toBe(200);
    const extras = CampaignChapterExtrasResponseSchema.parse(extrasRes.json());
    expect(extras).toMatchObject({
      chapter: 1,
      stars: { earned: 2, max: 18 },
      totalStars: 2,
    });
    expect(extras.chests).toHaveLength(2);
    expect(extras.chests.every((chest) => chest.claimable)).toBe(true);
    expect(extras.bounties).toHaveLength(1);
    expect(extras.bounties[0]).toMatchObject({
      id: 'bounty_1',
      stageId: 'stage_1_6',
      claimed: false,
      claimable: false,
    });
    expect(extras.stageExtras).toHaveLength(6);
    expect(extras.stageExtras[0]).toMatchObject({
      stageId: 'stage_1_1',
      cleared: true,
      stars: 2,
    });

    const concurrent = await Promise.all([
      app.inject({ method: 'POST', url: '/api/v1/campaign/chests/chest_79/claim', headers, payload: {} }),
      app.inject({ method: 'POST', url: '/api/v1/campaign/chests/chest_79/claim', headers, payload: {} }),
    ]);
    expect(concurrent.map((response) => response.statusCode).sort()).toEqual([200, 409]);
    const okChest = concurrent.find((response) => response.statusCode === 200)!;
    const chestClaim = ClaimCampaignChestResponseSchema.parse(okChest.json());
    expect(chestClaim.rewards).toEqual(
      expect.arrayContaining([
        { type: 'COPPER', amount: 20000 },
        { type: 'ITEM', itemId: 'item_orig_main_2', amount: 8 },
        { type: 'ITEM', itemId: 'item_consumable_spirit_food', amount: 10 },
      ]),
    );
    expect(chestClaim.chapterExtras.chests.find((chest) => chest.id === 'chest_79')).toMatchObject({
      claimed: true,
      claimable: false,
    });
    const duplicateChest = concurrent.find((response) => response.statusCode === 409)!;
    expect(ApiErrorResponseSchema.parse(duplicateChest.json()).code).toBe('EVENT_ALREADY_CLAIMED');

    // 未通关对应 BOSS 关时拒领，通关后只可领一次。
    const earlyBounty = await app.inject({
      method: 'POST',
      url: '/api/v1/campaign/bounties/bounty_1/claim',
      headers,
      payload: {},
    });
    expect(earlyBounty.statusCode).toBe(400);
    expect(ApiErrorResponseSchema.parse(earlyBounty.json()).code).toBe('STAGE_NOT_CLEARED');

    await seedCampaignProgress(app, auth.playerId, ['stage_1_6'], 3);
    const bountyRes = await app.inject({
      method: 'POST',
      url: '/api/v1/campaign/bounties/bounty_1/claim',
      headers,
      payload: {},
    });
    expect(bountyRes.statusCode).toBe(200);
    const bountyClaim = ClaimCampaignBountyResponseSchema.parse(bountyRes.json());
    expect(bountyClaim.rewards).toEqual([{ type: 'COPPER', amount: 40000 }]);
    expect(bountyClaim.chapterExtras.bounties[0]).toMatchObject({
      id: 'bounty_1',
      claimed: true,
      claimable: false,
    });

    const repeatBounty = await app.inject({
      method: 'POST',
      url: '/api/v1/campaign/bounties/bounty_1/claim',
      headers,
      payload: {},
    });
    expect(repeatBounty.statusCode).toBe(409);
    expect(ApiErrorResponseSchema.parse(repeatBounty.json()).code).toBe('EVENT_ALREADY_CLAIMED');

    const state = await readState(app, auth.token);
    expect(state.inventory.find((item) => item.itemId === 'item_orig_main_2')?.quantity).toBe(8);
    expect(state.inventory.find((item) => item.itemId === 'item_consumable_spirit_food')?.quantity).toBe(10);
  });
});

describe('WP2 特殊通关条件', () => {
  it('条件失败仍通关但评星封顶 1★且不发首通额外奖励；重试满足后补发并持久化', async () => {
    const { app, tables } = await openApp();
    const auth = await createGuest(app);
    const headers = { authorization: `Bearer ${auth.token}` };
    const stage = tables.stagesById.get('stage_75_4')!;
    expect(stage).toBeDefined();

    await boostRoster(app, tables, auth.playerId, { mainHeroFormId: '1001' });
    await seedCampaignProgress(app, auth.playerId, ['stage_75_1', 'stage_75_2', 'stage_75_3'], 3);

    // 75_4 绑定 REQUIRE_HERO(188 管亥)，此时未上阵 -> 条件未达成。
    const firstRes = await app.inject({
      method: 'POST',
      url: '/api/v1/campaign/challenge',
      headers,
      payload: { stageId: 'stage_75_4' },
    });
    expect(firstRes.statusCode).toBe(200);
    const first = CampaignResultResponseSchema.parse(firstRes.json());
    expect(first.battleReport?.summary.winnerSide).toBe('PLAYER');
    expect(first.conditionResults).toHaveLength(1);
    expect(first.conditionResults[0]).toMatchObject({
      kind: 'REQUIRE_HERO',
      met: false,
    });
    expect(first.allConditionsMet).toBe(false);
    expect(first.awardedStars).toBeLessThanOrEqual(1);
    expect(first.conditionalRewards).toEqual([]);
    expect(first.rewards).toEqual(stage.clearRewards);
    expect(first.rewards).not.toContainEqual({ type: 'ITEM', itemId: 'item_mat_xingchen', amount: 9 });

    const failedProgress = first.playerState.campaign.find((item) => item.stageId === 'stage_75_4');
    expect(failedProgress).toMatchObject({ stars: 1, clearedAt: NOW });
    const storedAfterFailure = await app.context.db.withTransaction((tx) =>
      createRepositories(tx).campaignParity.listConditionResultsByStage(
        auth.playerId,
        'stage_75_4',
      ),
    );
    expect(storedAfterFailure).toHaveLength(1);
    expect(storedAfterFailure[0]).toMatchObject({ met: false, attempts: 1, firstMetAt: null });

    // 上阵管亥后重试：条件达成 -> 补发首通额外奖励，星数提升并持久化 met=true。
    await addHeroToFormation(app, auth.playerId, 'hero_gen_188');
    const secondRes = await app.inject({
      method: 'POST',
      url: '/api/v1/campaign/challenge',
      headers,
      payload: { stageId: 'stage_75_4' },
    });
    expect(secondRes.statusCode).toBe(200);
    const second = CampaignResultResponseSchema.parse(secondRes.json());
    expect(second.battleReport?.summary.winnerSide).toBe('PLAYER');
    expect(second.conditionResults[0]).toMatchObject({ kind: 'REQUIRE_HERO', met: true });
    expect(second.allConditionsMet).toBe(true);
    expect(second.awardedStars).toBe(second.battleReport?.summary.stars);
    expect(second.conditionalRewards).toEqual(stage.firstClearRewards);
    expect(second.rewards).toEqual(
      expect.arrayContaining([{ type: 'ITEM', itemId: 'item_mat_xingchen', amount: 9 }]),
    );
    expect(second.playerState.campaign.find((item) => item.stageId === 'stage_75_4')?.stars).toBe(
      second.awardedStars,
    );
    const storedAfterSuccess = await app.context.db.withTransaction((tx) =>
      createRepositories(tx).campaignParity.listConditionResultsByStage(
        auth.playerId,
        'stage_75_4',
      ),
    );
    expect(storedAfterSuccess[0]).toMatchObject({ met: true, attempts: 2, firstMetAt: NOW });

    // 75_5 绑定 REQUIRE_MAIN_FORM(2004)；切换为主角形态 1002（星域 2004）后达成。
    await app.context.db.withTransaction(async (tx) => {
      await createRepositories(tx).players.update(auth.playerId, {
        mainHeroFormId: '1002',
        updatedAt: NOW,
      });
    });
    const formRes = await app.inject({
      method: 'POST',
      url: '/api/v1/campaign/challenge',
      headers,
      payload: { stageId: 'stage_75_5' },
    });
    expect(formRes.statusCode).toBe(200);
    const formResult = CampaignResultResponseSchema.parse(formRes.json());
    expect(formResult.battleReport?.summary.winnerSide).toBe('PLAYER');
    expect(formResult.conditionResults[0]).toMatchObject({
      kind: 'REQUIRE_MAIN_FORM',
      met: true,
    });
    expect(formResult.allConditionsMet).toBe(true);

    // 其余三类绑定条件同样在权威挑战链路中结算并返回结果。
    for (const [stageId, expectedKind] of [
      ['stage_75_2', 'MAX_ROUNDS'],
      ['stage_75_3', 'MAX_UNITS'],
      ['stage_75_6', 'NO_DAMAGE_HERO'],
    ] as const) {
      const resultRes = await app.inject({
        method: 'POST',
        url: '/api/v1/campaign/challenge',
        headers,
        payload: { stageId },
      });
      expect(resultRes.statusCode, stageId).toBe(200);
      const result = CampaignResultResponseSchema.parse(resultRes.json());
      expect(result.conditionResults.map((item) => item.kind)).toContain(expectedKind);
      if (result.battleReport?.summary.winnerSide === 'PLAYER') {
        expect(result.allConditionsMet).toBe(
          result.conditionResults.every((item) => item.met),
        );
        expect(result.awardedStars).toBe(
          result.allConditionsMet ? result.battleReport.summary.stars : 1,
        );
      }
    }

    const chapter75Res = await app.inject({
      method: 'GET',
      url: '/api/v1/campaign/chapter-extras?chapter=75',
      headers,
    });
    expect(chapter75Res.statusCode).toBe(200);
    const chapter75 = CampaignChapterExtrasResponseSchema.parse(chapter75Res.json());
    const chapter75Conditions = chapter75.stageExtras.flatMap((stage) => stage.conditions);
    expect(new Set(chapter75Conditions.map((condition) => condition.kind))).toEqual(
      new Set([
        'MAX_ROUNDS',
        'MAX_UNITS',
        'REQUIRE_HERO',
        'REQUIRE_MAIN_FORM',
        'NO_DAMAGE_HERO',
      ]),
    );
  });
});
