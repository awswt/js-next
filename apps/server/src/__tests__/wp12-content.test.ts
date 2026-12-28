/**
 * Phase 9.5 WP12 服务端 E2E：图鉴/拼图防重领、引导读取、剧情触发器、
 * 主城建筑闭环、城市事件、巡查、翻牌与好友主城交互（含失败回滚）。
 */
import { afterEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import {
  AuthResponseSchema,
  INITIAL_MAIN_HERO_PRACTICE,
  ReplayResponseSchema,
  Wp12AreaUnlockResponseSchema,
  Wp12CityBuildResponseSchema,
  Wp12CityEventChooseResponseSchema,
  Wp12CityEventStartResponseSchema,
  Wp12CityHarvestResponseSchema,
  Wp12CityProduceResponseSchema,
  Wp12CityStateResponseSchema,
  Wp12CityUpgradeResponseSchema,
  Wp12CodexClaimResponseSchema,
  Wp12CodexDrawResponseSchema,
  Wp12CodexStateResponseSchema,
  Wp12ContentOverviewResponseSchema,
  Wp12FlipBuyResponseSchema,
  Wp12FlipDrawResponseSchema,
  Wp12FlipRefreshResponseSchema,
  Wp12FriendCapitalResponseSchema,
  Wp12FriendInteractResponseSchema,
  Wp12GuidesResponseSchema,
  Wp12PatrolChooseResponseSchema,
  Wp12PatrolStartResponseSchema,
  Wp12PatrolStateResponseSchema,
  Wp12StoryAdvanceResponseSchema,
  Wp12StoryStateResponseSchema,
  Wp12TipSeenResponseSchema,
} from '@js/shared';
import { buildApp } from '../app.js';
import { createRepositories } from '../db/repositories.js';
import { p9Wp12CodexPieces, p9Wp12FlipState } from '../db/schema.js';

const TEST_JWT_SECRET = 'p9-wp12-content-test-secret-0123456789';
const apps = new Set<FastifyInstance>();

interface TestEnv {
  app: FastifyInstance;
  now: { value: number };
  seed: { value: number };
}

async function createTestApp(seed = 0): Promise<TestEnv> {
  const now = { value: Date.UTC(2026, 11, 22, 8, 0, 0) };
  const seedState = { value: seed };
  const app = await buildApp({
    logger: false,
    databaseUrl: ':memory:',
    jwtSecret: TEST_JWT_SECRET,
    jwtTtlSec: 30 * 86_400,
    now: () => now.value,
    seedGenerator: () => seedState.value,
    authRateLimit: false,
    gmEnabled: false,
    gmAccount: false,
    redisUrl: null,
    heartbeatIntervalMs: 60_000,
  });
  apps.add(app);
  return { app, now, seed: seedState };
}

afterEach(async () => {
  for (const app of [...apps]) {
    apps.delete(app);
    await app.close().catch(() => undefined);
  }
});

async function register(app: FastifyInstance, username: string) {
  const res = await app.inject({
    method: 'POST',
    url: '/api/v1/auth/register',
    payload: { username, password: 'wp12-password' },
  });
  expect(res.statusCode, res.body).toBe(201);
  const auth = AuthResponseSchema.parse(res.json());
  return { playerId: auth.playerId, headers: { authorization: `Bearer ${auth.token}` } };
}

async function patchPlayer(
  app: FastifyInstance,
  playerId: string,
  patch: Record<string, number>,
): Promise<void> {
  await app.context.db.withTransaction(async (tx) => {
    await createRepositories(tx).players.update(playerId, patch);
  });
}

async function patchCurrency(
  app: FastifyInstance,
  playerId: string,
  currency: string,
  amount: number,
): Promise<void> {
  await app.context.db.withTransaction(async (tx) => {
    const currencies = createRepositories(tx).wp7.currencies;
    const current = await currencies.get(playerId, currency);
    await currencies.add(
      playerId,
      currency,
      amount - current,
      Date.UTC(2026, 11, 22, 8, 0, 0),
    );
  });
}

describe('WP12 服务端：目录、引导与剧情触发器', () => {
  it('GET /wp12/content 返回 42 表概览；引导读取 24 预告 / 24 指引 / 49 名言 / 提示已读幂等', async () => {
    const { app } = await createTestApp();
    const overviewRes = await app.inject({ method: 'GET', url: '/api/v1/wp12/content' });
    expect(overviewRes.statusCode).toBe(200);
    const overview = Wp12ContentOverviewResponseSchema.parse(overviewRes.json());
    expect(Object.keys(overview.meta.tableCounts)).toHaveLength(42);
    expect(overview.meta.missing).toEqual([]);
    expect(overview.meta.totalTableRows).toBe(6787);
    expect(overview.city.buildingCount).toBe(147);
    expect(overview.city.buildings).toHaveLength(60);
    expect(overview.city.eventCount).toBe(45);
    expect(overview.storyTriggers.bindingCount).toBe(78);
    expect(overview.storyTriggers.triggers).toHaveLength(11);
    expect(overview.puzzle.templates).toHaveLength(44);
    expect(overview.patrol.specialCards).toHaveLength(9);

    const { headers } = await register(app, 'wp12_guides');
    const guidesRes = await app.inject({ method: 'GET', url: '/api/v1/wp12/guides', headers });
    expect(guidesRes.statusCode, guidesRes.body).toBe(200);
    const guides = Wp12GuidesResponseSchema.parse(guidesRes.json());
    expect(guides.tips).toHaveLength(24);
    expect(guides.tips.every((tip) => tip.unlocked === false)).toBe(true);
    expect(guides.nextTip?.level).toBe(3);
    expect(guides.newbieHelps).toHaveLength(24);
    expect(guides.recommendedHelps).toHaveLength(4);
    expect(guides.quotes).toHaveLength(49);
    expect(guides.newhints).toHaveLength(8);
    expect(guides.battleGuides.length).toBeGreaterThan(0);
    expect(guides.seenTipIds).toEqual([]);

    const seenRes = await app.inject({
      method: 'POST',
      url: '/api/v1/wp12/guides/tips/seen',
      headers,
      payload: { tipId: 1 },
    });
    expect(seenRes.statusCode, seenRes.body).toBe(200);
    expect(Wp12TipSeenResponseSchema.parse(seenRes.json()).seenTipIds).toEqual([1]);
    const againRes = await app.inject({
      method: 'POST',
      url: '/api/v1/wp12/guides/tips/seen',
      headers,
      payload: { tipId: 1 },
    });
    expect(Wp12TipSeenResponseSchema.parse(againRes.json()).seenTipIds).toEqual([1]);
    const missingTip = await app.inject({
      method: 'POST',
      url: '/api/v1/wp12/guides/tips/seen',
      headers,
      payload: { tipId: 999 },
    });
    expect(missingTip.statusCode).toBe(404);
  });

  it('剧情 11 触发器：匹配原版段落、推进计数、等级剧情解锁、重复推进不重复解锁', async () => {
    const { app } = await createTestApp();
    const { playerId, headers } = await register(app, 'wp12_story');

    const first = await app.inject({
      method: 'POST',
      url: '/api/v1/wp12/story/advance',
      headers,
      payload: { triggerType: 'button', triggerKey: '37' },
    });
    expect(first.statusCode, first.body).toBe(200);
    const firstBody = Wp12StoryAdvanceResponseSchema.parse(first.json());
    expect(firstBody.firstTime).toBe(true);
    expect(firstBody.matchedSectionIds).toContain(149);
    expect(firstBody.matchedScenarioIds).toContain(251);
    expect(firstBody.unlockedScenarioIds).toContain(251);
    expect(firstBody.leveledScenarioIds).toEqual([]);
    expect(firstBody.progress).toEqual([
      { triggerType: 'button', triggerKey: '37', count: 1, lastTriggeredAt: Date.UTC(2026, 11, 22, 8, 0, 0) },
    ]);

    const second = await app.inject({
      method: 'POST',
      url: '/api/v1/wp12/story/advance',
      headers,
      payload: { triggerType: 'button', triggerKey: '37' },
    });
    const secondBody = Wp12StoryAdvanceResponseSchema.parse(second.json());
    expect(secondBody.firstTime).toBe(false);
    expect(secondBody.progress[0]?.count).toBe(2);
    expect(secondBody.unlockedScenarioIds.filter((id) => id === 251)).toHaveLength(1);

    await patchPlayer(app, playerId, { level: 36 });
    const levelRes = await app.inject({
      method: 'POST',
      url: '/api/v1/wp12/story/advance',
      headers,
      payload: { triggerType: 'wiki', triggerKey: '9' },
    });
    const levelBody = Wp12StoryAdvanceResponseSchema.parse(levelRes.json());
    expect(levelBody.leveledScenarioIds).toEqual([249, 250]);
    expect(levelBody.unlockedScenarioIds).toEqual(expect.arrayContaining([249, 250, 251]));
    expect(levelBody.matchedSectionIds).toContain(149);

    const stateRes = await app.inject({ method: 'GET', url: '/api/v1/wp12/story', headers });
    const state = Wp12StoryStateResponseSchema.parse(stateRes.json());
    expect(state.progress).toHaveLength(2);
    expect(state.unlockedSections.some((item) => item.sectionId === 0 && item.triggerType === 'levelup')).toBe(true);

    const bad = await app.inject({
      method: 'POST',
      url: '/api/v1/wp12/story/advance',
      headers,
      payload: { triggerType: 'not-a-trigger', triggerKey: 'x' },
    });
    expect(bad.statusCode).toBe(400);
  });
});

describe('WP12 服务端：珍宝图鉴 / 拼图领奖防重与回滚', () => {
  it('等级门槛 403、铜钱/金币扣费抽片、集齐解锁、图鉴奖励唯一领取、余额不足回滚', async () => {
    const { app } = await createTestApp();
    const { playerId, headers } = await register(app, 'wp12_codex');

    // Lv.1 抽拼图被 puzzle 等级门禁拒绝
    const locked = await app.inject({
      method: 'POST',
      url: '/api/v1/wp12/codex/draw',
      headers,
      payload: { currency: 'GOLD' },
    });
    expect(locked.statusCode).toBe(403);
    expect(locked.json().code).toBe('PREREQUISITE_NOT_MET');
    expect(locked.json().details).toMatchObject({ feature: 'puzzle', requiredLevel: 6 });

    await patchPlayer(app, playerId, { level: 10, copper: 2_000_000, gold: 500, spirit: 100 });
    const stateRes = await app.inject({ method: 'GET', url: '/api/v1/wp12/codex', headers });
    expect(stateRes.statusCode, stateRes.body).toBe(200);
    const state = Wp12CodexStateResponseSchema.parse(stateRes.json());
    expect(state.templates).toHaveLength(44);
    expect(state.treasures).toHaveLength(7);
    expect(state.completedCount).toBe(0);
    expect(state.params).toMatchObject({ cost: 200000, goldCost: 200 });

    // 指定模板 2（size=6）连续抽 6 片：前 5 片未解锁，第 6 片解锁
    const draws = [];
    for (let i = 0; i < 6; i += 1) {
      const res = await app.inject({
        method: 'POST',
        url: '/api/v1/wp12/codex/draw',
        headers,
        payload: { currency: 'COPPER', templateId: 2 },
      });
      expect(res.statusCode, res.body).toBe(200);
      draws.push(Wp12CodexDrawResponseSchema.parse(res.json()));
    }
    expect(draws.map((d) => d.template.pieces)).toEqual([1, 2, 3, 4, 5, 6]);
    expect(draws.slice(0, 5).every((d) => !d.unlockedNow)).toBe(true);
    expect(draws[5]?.unlockedNow).toBe(true);
    expect(draws[5]?.completedCount).toBe(1);
    expect(draws[5]?.cost).toBe(200000);
    expect(draws[5]?.wallet.copper).toBe(2_000_000 - 6 * 200000);

    // 满片后重复抽：仍扣费但不加片、不再触发解锁
    const dupRes = await app.inject({
      method: 'POST',
      url: '/api/v1/wp12/codex/draw',
      headers,
      payload: { currency: 'GOLD', templateId: 2 },
    });
    const dup = Wp12CodexDrawResponseSchema.parse(dupRes.json());
    expect(dup.duplicate).toBe(true);
    expect(dup.unlockedNow).toBe(false);
    expect(dup.template.pieces).toBe(6);
    expect(dup.wallet.gold).toBe(300);

    // 奖励 2 尚未解锁 → 400 PREREQUISITE_NOT_MET；奖励 1 可领（原版强化石×20 → 真实背包道具）
    const lockedClaim = await app.inject({
      method: 'POST',
      url: '/api/v1/wp12/codex/claim',
      headers,
      payload: { rewardId: 2 },
    });
    expect(lockedClaim.statusCode).toBe(400);
    expect(lockedClaim.json().code).toBe('PREREQUISITE_NOT_MET');

    const claim1 = await app.inject({
      method: 'POST',
      url: '/api/v1/wp12/codex/claim',
      headers,
      payload: { rewardId: 1 },
    });
    expect(claim1.statusCode, claim1.body).toBe(200);
    const claim1Body = Wp12CodexClaimResponseSchema.parse(claim1.json());
    expect(claim1Body.rewards).toEqual([
      { type: 'ITEM', itemId: 'item_mat_enhance_stone', amount: 20 },
    ]);
    expect(claim1Body.unmapped).toEqual([]);
    expect(claim1Body.wallet.spirit).toBe(100);
    const enhanceStone = await app.context.db.withTransaction((tx) =>
      createRepositories(tx).inventory.findByPlayerItem(playerId, 'item_mat_enhance_stone', 0),
    );
    expect(enhanceStone?.quantity).toBe(20);

    const claimAgain = await app.inject({
      method: 'POST',
      url: '/api/v1/wp12/codex/claim',
      headers,
      payload: { rewardId: 1 },
    });
    expect(claimAgain.statusCode).toBe(409);
    expect(claimAgain.json().code).toBe('EVENT_ALREADY_CLAIMED');

    // 直接补满 7 个拼图 → 领取第 7 档（灵气×400）真实走 applyRewards
    await app.context.db.withTransaction(async (tx) => {
      for (const templateId of [4, 6, 8, 10, 12, 14]) {
        await tx.insert(p9Wp12CodexPieces).values({
          playerId,
          templateId,
          pieces: 10,
          unlocked: true,
          updatedAt: Date.UTC(2026, 11, 22, 8, 0, 0),
        });
      }
    });
    const claim7 = await app.inject({
      method: 'POST',
      url: '/api/v1/wp12/codex/claim',
      headers,
      payload: { rewardId: 7 },
    });
    expect(claim7.statusCode, claim7.body).toBe(200);
    const claim7Body = Wp12CodexClaimResponseSchema.parse(claim7.json());
    expect(claim7Body.completedCount).toBe(7);
    expect(claim7Body.rewards).toEqual([{ type: 'SPIRIT', amount: 400 }]);
    expect(claim7Body.unmapped).toEqual([]);
    expect(claim7Body.wallet.spirit).toBe(500);

    // 扩展资源与主角货币均经 applyRewards 真实入账，不再落 unmapped
    const claim5 = await app.inject({
      method: 'POST',
      url: '/api/v1/wp12/codex/claim',
      headers,
      payload: { rewardId: 5 },
    });
    expect(claim5.statusCode, claim5.body).toBe(200);
    const claim5Body = Wp12CodexClaimResponseSchema.parse(claim5.json());
    expect(claim5Body.rewards).toEqual([
      { type: 'CURRENCY', currencyId: 'soul_purple', currencyLabel: '紫魂', amount: 60 },
    ]);
    expect(claim5Body.unmapped).toEqual([]);
    const claim6 = await app.inject({
      method: 'POST',
      url: '/api/v1/wp12/codex/claim',
      headers,
      payload: { rewardId: 6 },
    });
    expect(claim6.statusCode, claim6.body).toBe(200);
    expect(Wp12CodexClaimResponseSchema.parse(claim6.json()).rewards).toEqual([
      { type: 'CURRENCY', currencyId: 'practice', currencyLabel: '战魂', amount: 60 },
    ]);
    await app.context.db.withTransaction(async (tx) => {
      const repos = createRepositories(tx);
      expect(await repos.wp7.currencies.get(playerId, 'soul_purple')).toBe(60);
      expect((await repos.mainHero.getCurrencies(playerId))?.practice).toBe(
        INITIAL_MAIN_HERO_PRACTICE + 60,
      );
    });

    const claim7Again = await app.inject({
      method: 'POST',
      url: '/api/v1/wp12/codex/claim',
      headers,
      payload: { rewardId: 7 },
    });
    expect(claim7Again.statusCode).toBe(409);
    const after = Wp12CodexStateResponseSchema.parse(
      (await app.inject({ method: 'GET', url: '/api/v1/wp12/codex', headers })).json(),
    );
    expect(after.wallet.spirit).toBe(500);
    expect(after.claimedRewardIds).toEqual([1, 5, 6, 7]);

    // 余额不足抽卡：失败回滚（不扣费、不加片）
    await patchPlayer(app, playerId, { copper: 0, gold: 0 });
    const poorRes = await app.inject({
      method: 'POST',
      url: '/api/v1/wp12/codex/draw',
      headers,
      payload: { currency: 'COPPER', templateId: 18 },
    });
    expect(poorRes.statusCode).toBe(400);
    expect(poorRes.json().code).toBe('INSUFFICIENT_RESOURCES');
    const afterPoor = Wp12CodexStateResponseSchema.parse(
      (await app.inject({ method: 'GET', url: '/api/v1/wp12/codex', headers })).json(),
    );
    expect(afterPoor.templates.find((t) => t.id === 18)?.pieces).toBe(0);
    expect(afterPoor.wallet.copper).toBe(0);
  });
});

describe('WP12 服务端：主城建筑 / 城市事件 / 巡查 / 翻牌 / 好友主城交互', () => {
  it('主城：解锁区域防重、建造扣费、升级至满级、生产冷却与灵气不足回滚、收获', async () => {
    const { app, now, seed } = await createTestApp(0);
    const { playerId, headers } = await register(app, 'wp12_city');
    await patchPlayer(app, playerId, { level: 40, copper: 5_000_000, gold: 500, spirit: 1000 });
    await patchCurrency(app, playerId, 'building_material', 5000);
    await patchCurrency(app, playerId, 'building_drawing', 12);

    const cityRes = await app.inject({ method: 'GET', url: '/api/v1/wp12/city', headers });
    expect(cityRes.statusCode, cityRes.body).toBe(200);
    const city = Wp12CityStateResponseSchema.parse(cityRes.json());
    expect(city.buildings).toHaveLength(147);
    expect(city.areas).toHaveLength(5);
    expect(city.areas.find((a) => a.id === 1)?.unlocked).toBe(true);
    expect(city.areas.find((a) => a.id === 2)).toMatchObject({ unlocked: false, openLevel: 35, openGold: 50 });
    expect(city.harvestCooldownSec).toBe(10);
    expect(city.buildingTypeNames['5']).toBeTruthy();
    expect(city.materials).toEqual({ buildingDrawing: 12, buildingMaterial: 5000 });
    expect(city.buildings.find((building) => building.id === 16)).toMatchObject({
      buildCost: 1000,
      materialConsume: 500,
    });

    // 区域 2 解锁：扣 50 金币；重复解锁 409
    const unlockRes = await app.inject({
      method: 'POST',
      url: '/api/v1/wp12/city/areas/2/unlock',
      headers,
    });
    expect(unlockRes.statusCode, unlockRes.body).toBe(200);
    const unlocked = Wp12AreaUnlockResponseSchema.parse(unlockRes.json());
    expect(unlocked.area.unlocked).toBe(true);
    expect(unlocked.goldSpent).toBe(50);
    expect(unlocked.wallet.gold).toBe(450);
    const unlockAgain = await app.inject({
      method: 'POST',
      url: '/api/v1/wp12/city/areas/2/unlock',
      headers,
    });
    expect(unlockAgain.statusCode).toBe(409);

    // 建造 美食街(id=16，1 级成本 1000 铜钱)
    const buildRes = await app.inject({
      method: 'POST',
      url: '/api/v1/wp12/city/build',
      headers,
      payload: { buildingId: 16 },
    });
    expect(buildRes.statusCode, buildRes.body).toBe(200);
    const built = Wp12CityBuildResponseSchema.parse(buildRes.json());
    expect(built.copperSpent).toBe(1000);
    expect(built.materialSpent).toBe(500);
    expect(built.materials).toEqual({ buildingDrawing: 12, buildingMaterial: 4500 });
    expect(built.placed).toMatchObject({
      buildingId: 16,
      level: 1,
      areaId: 1,
      nextLevel: 2,
      nextUpgradeCost: 8000,
      modelName: 'capital0/zc_xiaofandian',
    });
    expect(built.placed.productIds.length).toBeGreaterThan(0);
    const instanceId = built.placed.id;
    expect(built.wallet.copper).toBe(4_999_000);

    // 同区域重复建造同名建筑被拒（409）
    const dupBuild = await app.inject({
      method: 'POST',
      url: '/api/v1/wp12/city/build',
      headers,
      payload: { buildingId: 16 },
    });
    expect(dupBuild.statusCode).toBe(409);

    // 连续升级 6 次到 7 级（满级），第 7 次 400 BUILDING_MAX_LEVEL
    let copperSpent = 0;
    for (let level = 2; level <= 7; level += 1) {
      const upRes = await app.inject({
        method: 'POST',
        url: `/api/v1/wp12/city/buildings/${instanceId}/upgrade`,
        headers,
      });
      expect(upRes.statusCode, upRes.body).toBe(200);
      const up = Wp12CityUpgradeResponseSchema.parse(upRes.json());
      expect(up.placed.level).toBe(level);
      copperSpent += up.copperSpent;
    }
    expect(copperSpent).toBe(8000 + 16000 + 32000 + 64000 + 128000 + 256000);
    const afterUpgrades = Wp12CityStateResponseSchema.parse(
      (await app.inject({ method: 'GET', url: '/api/v1/wp12/city', headers })).json(),
    );
    expect(afterUpgrades.materials.buildingMaterial).toBe(4500);
    const maxRes = await app.inject({
      method: 'POST',
      url: `/api/v1/wp12/city/buildings/${instanceId}/upgrade`,
      headers,
    });
    expect(maxRes.statusCode).toBe(400);
    expect(maxRes.json().code).toBe('BUILDING_MAX_LEVEL');

    // 生产：美食街产品 24 → 30,000 铜钱，消耗 240 灵气，冷却 1200 秒
    const produceRes = await app.inject({
      method: 'POST',
      url: `/api/v1/wp12/city/buildings/${instanceId}/produce`,
      headers,
      payload: {},
    });
    expect(produceRes.statusCode, produceRes.body).toBe(200);
    const produced = Wp12CityProduceResponseSchema.parse(produceRes.json());
    expect(produced.productId).toBe(24);
    expect(produced.manaSpent).toBe(240);
    expect(produced.rewards).toEqual([{ type: 'COPPER', amount: 30000 }]);
    expect(produced.readyAt).toBe(now.value + 1_200_000);
    expect(produced.wallet.spirit).toBe(760);
    expect(produced.wallet.copper).toBe(4_999_000 - copperSpent + 30000);

    const coolingRes = await app.inject({
      method: 'POST',
      url: `/api/v1/wp12/city/buildings/${instanceId}/produce`,
      headers,
      payload: {},
    });
    expect(coolingRes.statusCode).toBe(409);
    now.value += 1_200_000;
    const produce2 = await app.inject({
      method: 'POST',
      url: `/api/v1/wp12/city/buildings/${instanceId}/produce`,
      headers,
      payload: {},
    });
    expect(produce2.statusCode, produce2.body).toBe(200);

    // 建造 药材铺(id=5，0 成本) 并测试灵气不足失败回滚
    const build5 = Wp12CityBuildResponseSchema.parse(
      (
        await app.inject({
          method: 'POST',
          url: '/api/v1/wp12/city/build',
          headers,
          payload: { buildingId: 5 },
        })
      ).json(),
    );
    expect(build5.materialSpent).toBe(0);
    await patchPlayer(app, playerId, { spirit: 10 });
    const poorRes = await app.inject({
      method: 'POST',
      url: `/api/v1/wp12/city/buildings/${build5.placed.id}/produce`,
      headers,
      payload: {},
    });
    expect(poorRes.statusCode).toBe(400);
    expect(poorRes.json().code).toBe('INSUFFICIENT_RESOURCES');
    const cityAfterPoor = Wp12CityStateResponseSchema.parse(
      (await app.inject({ method: 'GET', url: '/api/v1/wp12/city', headers })).json(),
    );
    expect(cityAfterPoor.wallet.spirit).toBe(10);
    expect(cityAfterPoor.placed.find((p) => p.id === build5.placed.id)?.lastProducedAt).toBe(0);

    // 收获：遗迹(id=29) 掉落经验 20000（seed 取 0.75 命中第二候选）
    const build29 = Wp12CityBuildResponseSchema.parse(
      (
        await app.inject({
          method: 'POST',
          url: '/api/v1/wp12/city/build',
          headers,
          payload: { buildingId: 29 },
        })
      ).json(),
    );
    seed.value = 0xc0000000;
    const harvestRes = await app.inject({
      method: 'POST',
      url: `/api/v1/wp12/city/buildings/${build29.placed.id}/harvest`,
      headers,
    });
    expect(harvestRes.statusCode, harvestRes.body).toBe(200);
    const harvested = Wp12CityHarvestResponseSchema.parse(harvestRes.json());
    expect(harvested.dropId).toBe(10);
    expect(harvested.treasureName).toBe('experience');
    expect(harvested.rewards).toEqual([{ type: 'PLAYER_EXP', amount: 20000 }]);
    expect(harvested.cooldownSec).toBe(10);
    await patchPlayer(app, playerId, { exp: 0, level: 40 });
    const harvestAgain = await app.inject({
      method: 'POST',
      url: `/api/v1/wp12/city/buildings/${build29.placed.id}/harvest`,
      headers,
    });
    expect(harvestAgain.statusCode).toBe(409);
  });

  it('主城建造按 materialConsume 扣建材；不足时不扣铜钱也不落建筑', async () => {
    const { app } = await createTestApp(0);
    const { playerId, headers } = await register(app, 'wp12_city_material');
    await patchPlayer(app, playerId, { level: 40, copper: 100_000 });
    await patchCurrency(app, playerId, 'building_material', 499);

    const rejected = await app.inject({
      method: 'POST',
      url: '/api/v1/wp12/city/build',
      headers,
      payload: { buildingId: 16 },
    });
    expect(rejected.statusCode).toBe(400);
    expect(rejected.json()).toMatchObject({
      code: 'INSUFFICIENT_RESOURCES',
      details: { required: 500, current: 499 },
    });

    const afterRejected = Wp12CityStateResponseSchema.parse(
      (await app.inject({ method: 'GET', url: '/api/v1/wp12/city', headers })).json(),
    );
    expect(afterRejected.wallet.copper).toBe(100_000);
    expect(afterRejected.materials.buildingMaterial).toBe(499);
    expect(afterRejected.placed).toHaveLength(0);

    await patchCurrency(app, playerId, 'building_material', 500);
    const built = Wp12CityBuildResponseSchema.parse(
      (
        await app.inject({
          method: 'POST',
          url: '/api/v1/wp12/city/build',
          headers,
          payload: { buildingId: 16 },
        })
      ).json(),
    );
    expect(built.copperSpent).toBe(1000);
    expect(built.materialSpent).toBe(500);
    expect(built.materials.buildingMaterial).toBe(0);
    expect(built.wallet.copper).toBe(99_000);
  });

  it('城市事件：单阶段结算发奖、多阶段 3 连问累计分档位、非法选项回滚、无进行中事件 404', async () => {
    const { app, seed } = await createTestApp(0);
    const { playerId, headers } = await register(app, 'wp12_event');
    await patchPlayer(app, playerId, { level: 10, exp: 0 });

    const startRes = await app.inject({
      method: 'POST',
      url: '/api/v1/wp12/city/events/start',
      headers,
      payload: { buildingGroup: 10 },
    });
    expect(startRes.statusCode, startRes.body).toBe(200);
    const started = Wp12CityEventStartResponseSchema.parse(startRes.json());
    expect(started.event.eventId).toBe(1);
    expect(started.event.stageCount).toBe(1);
    expect(started.event.options).toEqual([
      { branchId: 1, desc: '顺应民意，收下进礼', score: 2 },
      { branchId: 2, desc: '不收进礼，加以称赞', score: 4 },
    ]);

    // 另一个 start 进行中 → 409
    const busy = await app.inject({
      method: 'POST',
      url: '/api/v1/wp12/city/events/start',
      headers,
      payload: { buildingGroup: 10 },
    });
    expect(busy.statusCode).toBe(409);

    // 非法选项（属于其他事件）→ 400，且事件状态不变
    const badChoose = await app.inject({
      method: 'POST',
      url: '/api/v1/wp12/city/events/choose',
      headers,
      payload: { branchId: 17 },
    });
    expect(badChoose.statusCode).toBe(400);
    const still = Wp12CityStateResponseSchema.parse(
      (await app.inject({ method: 'GET', url: '/api/v1/wp12/city', headers })).json(),
    );
    expect(still.activeEvent).toMatchObject({ eventId: 1, stageIndex: 0, score: 0, chosenBranchIds: [] });

    const chooseRes = await app.inject({
      method: 'POST',
      url: '/api/v1/wp12/city/events/choose',
      headers,
      payload: { branchId: 1 },
    });
    expect(chooseRes.statusCode, chooseRes.body).toBe(200);
    const chosen = Wp12CityEventChooseResponseSchema.parse(chooseRes.json());
    expect(chosen.completed).toBe(true);
    expect(chosen.event.status).toBe('DONE');
    expect(chosen.event.result).toEqual({ id: 1, desc: '你收下了丰厚的进礼', score: 1 });
    expect(chosen.rewards).toEqual([{ type: 'PLAYER_EXP', amount: 200 }]);
    expect(chosen.wallet.exp).toBe(200);
    expect(chosen.wallet.level).toBe(10);

    // 无进行中事件时 choose → 404
    const noActive = await app.inject({
      method: 'POST',
      url: '/api/v1/wp12/city/events/choose',
      headers,
      payload: { branchId: 1 },
    });
    expect(noActive.statusCode).toBe(404);

    // 3 阶段事件 7：roll=0.85 命中 group 10 的 "正仙问题"（累计权重区间 500..540 / 600）
    seed.value = 3_650_722_201;
    const multiStart = await app.inject({
      method: 'POST',
      url: '/api/v1/wp12/city/events/start',
      headers,
      payload: { buildingGroup: 10 },
    });
    expect(multiStart.statusCode, multiStart.body).toBe(200);
    const multi = Wp12CityEventStartResponseSchema.parse(multiStart.json());
    expect(multi.event.eventId).toBe(7);
    expect(multi.event.stageCount).toBe(3);
    expect(multi.event.options.map((o) => o.branchId)).toEqual([13, 14, 15, 16]);

    // 阶段 0 选 13（+2）
    const step1 = Wp12CityEventChooseResponseSchema.parse(
      (
        await app.inject({
          method: 'POST',
          url: '/api/v1/wp12/city/events/choose',
          headers,
          payload: { branchId: 13 },
        })
      ).json(),
    );
    expect(step1.completed).toBe(false);
    expect(step1.event.stageIndex).toBe(1);
    expect(step1.event.options.map((o) => o.branchId)).toEqual([17, 18, 19, 20]);

    // 阶段 1 选 17（+2）
    const step2 = Wp12CityEventChooseResponseSchema.parse(
      (
        await app.inject({
          method: 'POST',
          url: '/api/v1/wp12/city/events/choose',
          headers,
          payload: { branchId: 17 },
        })
      ).json(),
    );
    expect(step2.completed).toBe(false);
    expect(step2.event.options.map((o) => o.branchId)).toEqual([21, 22, 23, 24]);

    // 阶段 2 选 21（+2）→ 累计 6 → 档位 3 → 结果 16（经验 2000）
    const step3 = Wp12CityEventChooseResponseSchema.parse(
      (
        await app.inject({
          method: 'POST',
          url: '/api/v1/wp12/city/events/choose',
          headers,
          payload: { branchId: 21 },
        })
      ).json(),
    );
    expect(step3.completed).toBe(true);
    expect(step3.event.score).toBe(6);
    expect(step3.event.result).toEqual({ id: 16, desc: '要想获得更多的胜利，你需要掌握更多知识', score: 3 });
    expect(step3.rewards).toEqual([{ type: 'PLAYER_EXP', amount: 2000 }]);
    // 200 + 2000 经验按原版表触发升级：Lv.10→Lv.11 需 1120，升至 Lv.11 余 1080（距 Lv.12 需 1995）
    expect(step3.wallet.level).toBe(11);
    expect(step3.wallet.exp).toBe(1080);
  });

  it('巡查与翻牌：巡查权重抽取/结算防重/非法选项回滚；翻牌每日 3 槽、购买上限、刷新、保底特殊牌', async () => {
    const { app, seed } = await createTestApp(0);
    const { playerId, headers } = await register(app, 'wp12_patrol');
    // Lv.4 时城市巡查未解锁
    await patchPlayer(app, playerId, { level: 4 });
    const locked = await app.inject({ method: 'GET', url: '/api/v1/wp12/patrol', headers });
    expect(locked.statusCode).toBe(403);

    await patchPlayer(app, playerId, { level: 10, copper: 100_000, spirit: 0 });
    const stateRes = await app.inject({ method: 'GET', url: '/api/v1/wp12/patrol', headers });
    expect(stateRes.statusCode, stateRes.body).toBe(200);
    const patrolState = Wp12PatrolStateResponseSchema.parse(stateRes.json());
    expect(patrolState.events).toHaveLength(13);
    expect(patrolState.specialCards).toHaveLength(9);
    expect(patrolState.areaBonusValues).toHaveLength(6);
    expect(patrolState.flip).toMatchObject({
      freeSlots: 3,
      boughtSlots: 0,
      usedSlots: 0,
      remainingSlots: 3,
      nextBuyCost: 2000,
      buyLimit: 3,
      dailyFreeSlots: 3,
    });

    // 巡查：seed=0 → roll=0 → 事件 1 夜观星相；进行中再 start → 409
    const startRes = await app.inject({ method: 'POST', url: '/api/v1/wp12/patrol/start', headers, payload: {} });
    expect(startRes.statusCode, startRes.body).toBe(200);
    const started = Wp12PatrolStartResponseSchema.parse(startRes.json());
    expect(started.session.eventId).toBe(1);
    expect(started.session.status).toBe('ACTIVE');
    expect(started.session.choices).toHaveLength(2);
    const dupStart = await app.inject({ method: 'POST', url: '/api/v1/wp12/patrol/start', headers, payload: {} });
    expect(dupStart.statusCode).toBe(409);

    // 非法选项 3 → 400，会话仍 ACTIVE
    const badChoice = await app.inject({
      method: 'POST',
      url: '/api/v1/wp12/patrol/choose',
      headers,
      payload: { sessionId: started.session.id, choice: 3 },
    });
    expect(badChoice.statusCode).toBe(400);
    const still = Wp12PatrolStateResponseSchema.parse(
      (await app.inject({ method: 'GET', url: '/api/v1/wp12/patrol', headers })).json(),
    );
    expect(still.activeSession?.status).toBe('ACTIVE');

    // 选项 1：灵气 400+10*200=2400 → SPIRIT +2400
    const chooseRes = await app.inject({
      method: 'POST',
      url: '/api/v1/wp12/patrol/choose',
      headers,
      payload: { sessionId: started.session.id, choice: 1 },
    });
    expect(chooseRes.statusCode, chooseRes.body).toBe(200);
    const chosen = Wp12PatrolChooseResponseSchema.parse(chooseRes.json());
    expect(chosen.rewardKind).toBe('灵气');
    expect(chosen.rewardAmount).toBe(2400);
    expect(chosen.rewards).toEqual([{ type: 'SPIRIT', amount: 2400 }]);
    expect(chosen.session.status).toBe('DONE');
    expect(chosen.wallet.spirit).toBe(2400);

    // 同一会话重复领取 → 409
    const chooseAgain = await app.inject({
      method: 'POST',
      url: '/api/v1/wp12/patrol/choose',
      headers,
      payload: { sessionId: started.session.id, choice: 1 },
    });
    expect(chooseAgain.statusCode).toBe(409);
    expect(chooseAgain.json().code).toBe('EVENT_ALREADY_CLAIMED');

    // 翻牌：roll≈0.1，保底计数 0 → 落最低档普通牌（少量灵气 1）
    seed.value = 0x1999999a;
    const drawRes = await app.inject({
      method: 'POST',
      url: '/api/v1/wp12/flip/draw',
      headers,
      payload: { kind: 'mana' },
    });
    expect(drawRes.statusCode, drawRes.body).toBe(200);
    const drawn = Wp12FlipDrawResponseSchema.parse(drawRes.json());
    expect(drawn).toMatchObject({ tier: 1, special: false, card: { id: 1, name: '少量灵气', value: 1 } });
    expect(drawn.rewards).toEqual([{ type: 'SPIRIT', amount: 1 }]);
    expect(drawn.state).toMatchObject({ usedSlots: 1, remainingSlots: 2, drawsByKind: { mana: 1 }, drawedSinceSpecial: { mana: 1 } });
    expect(drawn.wallet.spirit).toBe(2401);

    await app.inject({ method: 'POST', url: '/api/v1/wp12/flip/draw', headers, payload: { kind: 'mana' } });
    const third = Wp12FlipDrawResponseSchema.parse(
      (await app.inject({ method: 'POST', url: '/api/v1/wp12/flip/draw', headers, payload: { kind: 'mana' } })).json(),
    );
    expect(third.state.remainingSlots).toBe(0);
    const exhausted = await app.inject({
      method: 'POST',
      url: '/api/v1/wp12/flip/draw',
      headers,
      payload: { kind: 'mana' },
    });
    expect(exhausted.statusCode).toBe(409);

    // 购买次数：2000 / 4000 / 6000，第 4 次 409
    const costs: number[] = [];
    for (let i = 0; i < 3; i += 1) {
      const buyRes = await app.inject({ method: 'POST', url: '/api/v1/wp12/flip/buy', headers });
      expect(buyRes.statusCode, buyRes.body).toBe(200);
      const bought = Wp12FlipBuyResponseSchema.parse(buyRes.json());
      costs.push(bought.copperSpent);
    }
    expect(costs).toEqual([2000, 4000, 6000]);
    const overBuy = await app.inject({ method: 'POST', url: '/api/v1/wp12/flip/buy', headers });
    expect(overBuy.statusCode).toBe(409);

    // 把今日保底计数推到 90 并重置已用槽位 → roll≈0.1 命中第三档“海量灵气”(5)
    await app.context.db.withTransaction(async (tx) => {
      await tx.update(p9Wp12FlipState).set({ sinceMana: 90, usedSlots: 0 });
    });
    const specialRes = await app.inject({
      method: 'POST',
      url: '/api/v1/wp12/flip/draw',
      headers,
      payload: { kind: 'mana' },
    });
    const special = Wp12FlipDrawResponseSchema.parse(specialRes.json());
    expect(special).toMatchObject({ tier: 3, special: true, card: { id: 3, name: '海量灵气', value: 5 } });
    expect(special.rewards).toEqual([{ type: 'SPIRIT', amount: 5 }]);
    expect(special.state.drawedSinceSpecial.mana).toBe(0);

    // 刷新：恢复已用槽位，每日仅 1 次
    const refreshRes = await app.inject({ method: 'POST', url: '/api/v1/wp12/flip/refresh', headers });
    expect(refreshRes.statusCode, refreshRes.body).toBe(200);
    const refreshed = Wp12FlipRefreshResponseSchema.parse(refreshRes.json());
    expect(refreshed.state).toMatchObject({ usedSlots: 0, refreshes: 1, remainingSlots: 6 });
    const refreshAgain = await app.inject({ method: 'POST', url: '/api/v1/wp12/flip/refresh', headers });
    expect(refreshAgain.statusCode).toBe(409);

    // 余额不足购买回滚
    await app.context.db.withTransaction(async (tx) => {
      await tx.update(p9Wp12FlipState).set({ boughtSlots: 0 });
    });
    await patchPlayer(app, playerId, { copper: 0 });
    const poorBuy = await app.inject({ method: 'POST', url: '/api/v1/wp12/flip/buy', headers });
    expect(poorBuy.statusCode).toBe(400);
    expect(poorBuy.json().code).toBe('INSUFFICIENT_RESOURCES');
    const afterPoor = Wp12PatrolStateResponseSchema.parse(
      (await app.inject({ method: 'GET', url: '/api/v1/wp12/patrol', headers })).json(),
    );
    expect(afterPoor.flip.boughtSlots).toBe(0);
  });

  it('巡查战斗：难度选项生成权威战报并落库，胜负与奖励一致，历史记录可回放', async () => {
    const { app } = await createTestApp(0x30000000);
    const { playerId, headers } = await register(app, 'wp12_patrol_battle');
    await patchPlayer(app, playerId, { level: 10 });

    const startRes = await app.inject({
      method: 'POST',
      url: '/api/v1/wp12/patrol/start',
      headers,
      payload: {},
    });
    expect(startRes.statusCode, startRes.body).toBe(200);
    const started = Wp12PatrolStartResponseSchema.parse(startRes.json());
    expect(started.session.eventId).toBe(2);
    expect(started.session.choices[0]?.fightDifficulty).toBe(2);

    const chooseRes = await app.inject({
      method: 'POST',
      url: '/api/v1/wp12/patrol/choose',
      headers,
      payload: { sessionId: started.session.id, choice: 1 },
    });
    expect(chooseRes.statusCode, chooseRes.body).toBe(200);
    const chosen = Wp12PatrolChooseResponseSchema.parse(chooseRes.json());
    expect(chosen.battleReport).not.toBeNull();
    expect(chosen.replayId).not.toBeNull();
    const expectedWon = chosen.battleReport!.summary.winnerSide === 'PLAYER';
    expect(chosen.won).toBe(expectedWon);
    expect(chosen.session.won).toBe(expectedWon);
    expect(chosen.session.battleReplayId).toBe(chosen.replayId);
    if (expectedWon) {
      expect(chosen.rewardAmount).toBeGreaterThan(0);
      expect(chosen.rewards.length).toBeGreaterThan(0);
    } else {
      expect(chosen.rewardAmount).toBe(0);
      expect(chosen.rewards).toEqual([]);
    }

    const replayRes = await app.inject({
      method: 'GET',
      url: `/api/v1/replays/${chosen.replayId}`,
      headers,
    });
    expect(replayRes.statusCode, replayRes.body).toBe(200);
    const replay = ReplayResponseSchema.parse(replayRes.json());
    expect(replay.report).toEqual(chosen.battleReport);
    expect(replay.won).toBe(expectedWon);
    expect(replay.rewards).toEqual(chosen.rewards);

    const state = Wp12PatrolStateResponseSchema.parse(
      (await app.inject({ method: 'GET', url: '/api/v1/wp12/patrol', headers })).json(),
    );
    const settled = state.recentSessions.find((session) => session.id === started.session.id);
    expect(settled).toMatchObject({
      won: expectedWon,
      battleReplayId: chosen.replayId,
      status: 'DONE',
    });

    const duplicate = await app.inject({
      method: 'POST',
      url: '/api/v1/wp12/patrol/choose',
      headers,
      payload: { sessionId: started.session.id, choice: 1 },
    });
    expect(duplicate.statusCode).toBe(409);
  });

  it('好友主城交互：访问好友主城、建筑互动唯一防重、自交互与不存在建筑被拒', async () => {
    const { app } = await createTestApp(0);
    const host = await register(app, 'wp12_host');
    const visitor = await register(app, 'wp12_visitor');
    await patchPlayer(app, host.playerId, { copper: 5000 });
    await patchCurrency(app, host.playerId, 'building_material', 500);

    // 主城需要先建造 美食街(id=16) 才可互动
    const hostBuild = await app.inject({
      method: 'POST',
      url: '/api/v1/wp12/city/build',
      headers: host.headers,
      payload: { buildingId: 16 },
    });
    expect(hostBuild.statusCode, hostBuild.body).toBe(200);

    const capitalRes = await app.inject({
      method: 'GET',
      url: `/api/v1/wp12/friends/${host.playerId}/capital`,
      headers: visitor.headers,
    });
    expect(capitalRes.statusCode, capitalRes.body).toBe(200);
    const capital = Wp12FriendCapitalResponseSchema.parse(capitalRes.json());
    expect(capital.playerId).toBe(host.playerId);
    expect(capital.placed).toEqual([{ buildingId: 16, name: '美食街', level: 1, areaId: 1 }]);

    // 与自己交互被拒
    const selfRes = await app.inject({
      method: 'POST',
      url: `/api/v1/wp12/friends/${host.playerId}/interact`,
      headers: host.headers,
      payload: { buildingId: 16 },
    });
    expect(selfRes.statusCode).toBe(400);

    // 未建造的建筑不可互动
    const notPlaced = await app.inject({
      method: 'POST',
      url: `/api/v1/wp12/friends/${host.playerId}/interact`,
      headers: visitor.headers,
      payload: { buildingId: 11 },
    });
    expect(notPlaced.statusCode).toBe(404);

    // seed=0 → roll=0 → 16 号建筑首条掉落：钱币 4000
    const interactRes = await app.inject({
      method: 'POST',
      url: `/api/v1/wp12/friends/${host.playerId}/interact`,
      headers: visitor.headers,
      payload: { buildingId: 16 },
    });
    expect(interactRes.statusCode, interactRes.body).toBe(200);
    const interacted = Wp12FriendInteractResponseSchema.parse(interactRes.json());
    expect(interacted).toMatchObject({
      hostPlayerId: host.playerId,
      buildingId: 16,
      dropId: 2,
      treasureName: 'money',
      amount: 4000,
      rewards: [{ type: 'COPPER', amount: 4000 }],
    });
    expect(interacted.wallet.copper).toBe(1500 + 4000);

    // 同日同建筑重复互动 → 409 且不再发奖
    const again = await app.inject({
      method: 'POST',
      url: `/api/v1/wp12/friends/${host.playerId}/interact`,
      headers: visitor.headers,
      payload: { buildingId: 16 },
    });
    expect(again.statusCode).toBe(409);
    expect(again.json().code).toBe('EVENT_ALREADY_CLAIMED');
    const city = Wp12CityStateResponseSchema.parse(
      (await app.inject({ method: 'GET', url: '/api/v1/wp12/city', headers: visitor.headers })).json(),
    );
    expect(city.wallet.copper).toBe(5500);
  });
});
