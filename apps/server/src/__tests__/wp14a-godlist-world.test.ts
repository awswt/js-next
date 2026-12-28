import { randomUUID } from 'node:crypto';
import { afterEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import {
  AuthResponseSchema,
  PlayerStateResponseSchema,
  Wp14aConvoyClaimResponseSchema,
  Wp14aConvoyClearCdResponseSchema,
  Wp14aConvoyEscortResponseSchema,
  Wp14aConvoyRankClaimResponseSchema,
  Wp14aConvoyRankResponseSchema,
  Wp14aConvoyRaidResponseSchema,
  Wp14aConvoyRefreshNpcResponseSchema,
  Wp14aConvoyStartResponseSchema,
  Wp14aConvoyViewResponseSchema,
  Wp14aGodAchievementClaimResponseSchema,
  Wp14aGodListStateResponseSchema,
  Wp14aGodSlotMutationResponseSchema,
  Wp14aWorldCityActionResponseSchema,
  Wp14aWorldMapResponseSchema,
  Wp14aWorldResourceCollectResponseSchema,
  Wp14aWorldResourceOccupyResponseSchema,
  Wp14aWorldResourcesResponseSchema,
  type AuthResponse,
} from '@js/shared';
import { buildApp } from '../app.js';
import { createRepositories as reposForApp } from '../db/repositories.js';
import { godElementCurrencyKey } from '../domain/wp14a-godlist.js';

const TEST_JWT_SECRET = 'wp14a-godlist-world-test-secret-0123456789';
const BASE_TIME = Date.UTC(2026, 11, 22, 8, 0, 0);

interface TestEnv {
  app: FastifyInstance;
  clock: { now: () => number; advance: (ms: number) => void };
}

const apps: FastifyInstance[] = [];

async function openApp(seed = 20261222): Promise<TestEnv> {
  let current = BASE_TIME;
  const clock = {
    now: () => current,
    advance: (ms: number) => {
      current += ms;
    },
  };
  const app = await buildApp({
    logger: false,
    databaseUrl: ':memory:',
    jwtSecret: TEST_JWT_SECRET,
    jwtTtlSec: 30 * 86_400,
    now: clock.now,
    seedGenerator: () => seed,
    authRateLimit: false,
    gmEnabled: false,
    gmAccount: false,
    redisUrl: null,
  });
  apps.push(app);
  return { app, clock };
}

afterEach(async () => {
  for (const app of apps.splice(0)) {
    await app.close().catch(() => undefined);
  }
});

async function register(app: FastifyInstance, username: string): Promise<AuthResponse & { headers: Record<string, string> }> {
  const res = await app.inject({
    method: 'POST',
    url: '/api/v1/auth/register',
    payload: { username, password: 'wp14a-password', name: username.slice(0, 12) },
  });
  expect(res.statusCode).toBe(201);
  const parsed = AuthResponseSchema.parse(res.json());
  await app.context.db.withTransaction(async (tx) => {
    await reposForApp(tx).players.update(parsed.playerId, { level: 55, updatedAt: Date.now() });
  });
  return { ...parsed, headers: { authorization: `Bearer ${parsed.token}` } };
}

async function patchPlayer(
  env: TestEnv,
  playerId: string,
  patch: { level?: number; copper?: number; spirit?: number; gold?: number },
): Promise<void> {
  await env.app.context.db.withTransaction(async (tx) => {
    const repos = reposForApp(tx);
    await repos.players.update(playerId, { ...patch, updatedAt: env.clock.now() });
    if (patch.level !== undefined) {
      const heroes = await repos.heroes.listByPlayer(playerId);
      const level = patch.level;
      const star = Math.max(1, Math.min(15, Math.floor(level / 20)));
      for (const hero of heroes) {
        await repos.heroes.update(hero.id, { level, star, updatedAt: env.clock.now() });
      }
    }
  });
}

async function addOwnedHero(env: TestEnv, playerId: string, templateId: string): Promise<string> {
  const id = randomUUID();
  await env.app.context.db.withTransaction(async (tx) => {
    const repos = reposForApp(tx);
    await repos.heroes.createMany([
      {
        id,
        playerId,
        templateId,
        level: 1,
        star: 1,
        exp: 0,
        isMainHero: false,
        equipmentJson: '{}',
        amuletId: null,
        createdAt: env.clock.now(),
        updatedAt: env.clock.now(),
      },
    ]);
  });
  return id;
}

async function getPlayerPower(app: FastifyInstance, headers: Record<string, string>): Promise<number> {
  const res = await app.inject({ method: 'GET', url: '/api/v1/player/state', headers });
  expect(res.statusCode).toBe(200);
  return PlayerStateResponseSchema.parse(res.json()).player.combatPower;
}

/** R3-C Ch.27：神格槽升级现在需要 slot_upgrade_resources 元素材料，测试夹具一次性发放足量材料。 */
async function grantGodMaterials(
  env: TestEnv,
  playerId: string,
  elementIds: readonly number[],
  amount = 1_000_000,
): Promise<void> {
  await env.app.context.db.withTransaction(async (tx) => {
    const repos = reposForApp(tx);
    for (const elementId of elementIds) {
      await repos.wp7.currencies.add(playerId, godElementCurrencyKey(elementId), amount, env.clock.now());
    }
  });
}

describe('WP14A 封神榜神格权威闭环', () => {
  it('读取 116 槽/22 元素/216 成就；装备、升级扣费、真实战力生效、卸下回落与防重领', async () => {
    const env = await openApp();
    const auth = await register(env.app, 'wp14a_god_tester');
    await patchPlayer(env, auth.playerId, { copper: 1_000_000_000, spirit: 1_000_000_000, gold: 10_000 });
    const heroId = await addOwnedHero(env, auth.playerId, 'hero_gen_101');

    const stateBeforeRes = await env.app.inject({
      method: 'GET',
      url: '/api/v1/god-list/state',
      headers: auth.headers,
    });
    expect(stateBeforeRes.statusCode).toBe(200);
    const stateBefore = Wp14aGodListStateResponseSchema.parse(stateBeforeRes.json());
    expect(stateBefore.slots).toHaveLength(116);
    expect(stateBefore.elements).toHaveLength(22);
    expect(stateBefore.framePositions).toHaveLength(116);
    expect(stateBefore.linePositions).toHaveLength(96);
    expect(stateBefore.achievements).toHaveLength(216);
    expect(stateBefore.skillUpgradeRows).toEqual([]);
    expect(stateBefore.summary.totalSlotLevels).toBe(0);
    const slot1 = stateBefore.slots.find((slot) => slot.id === 1)!;
    expect(slot1.allowedTemplateIds).toContain('hero_gen_101');
    expect(slot1.maxLevel).toBe(30);
    expect(slot1.nextUpgrade?.cost).toEqual({ rawUnits: 3000, materialRows: 3 });
    expect(slot1.nextUpgrade?.materials.map((m) => [m.elementId, m.amount])).toEqual([
      [101, 1000],
      [201, 1000],
      [301, 1000],
    ]);
    // R3-C Ch.27：下一级升级展示神性元素材料需求（来自 slot_upgrade_resources）。
    expect(slot1.nextUpgrade?.materials.length).toBeGreaterThan(0);
    await grantGodMaterials(env, auth.playerId, stateBefore.elements.map((el) => el.id));

    // 未装备前升级不会虚增战力；升级后装备槽才生效。
    const powerBase = await getPlayerPower(env.app, auth.headers);
    const equipRes = await env.app.inject({
      method: 'POST',
      url: '/api/v1/god-list/slots/1/equip',
      headers: auth.headers,
      payload: { heroId },
    });
    expect(equipRes.statusCode).toBe(200);
    const equipped = Wp14aGodSlotMutationResponseSchema.parse(equipRes.json());
    expect(equipped.slot.equippedHero).toMatchObject({ heroId, templateId: 'hero_gen_101' });
    expect(equipped.summary.equippedCount).toBe(1);
    expect(equipped.playerState.player.combatPower).toBe(powerBase);
    const mainHeroAtkBefore = PlayerStateResponseSchema.parse(
      (await env.app.inject({ method: 'GET', url: '/api/v1/player/state', headers: auth.headers })).json(),
    ).heroes.find((hero) => hero.isMainHero)!.stats.atk;

    const upgradeRes = await env.app.inject({
      method: 'POST',
      url: '/api/v1/god-list/slots/1/upgrade',
      headers: auth.headers,
      payload: {},
    });
    expect(upgradeRes.statusCode).toBe(200);
    const upgraded = Wp14aGodSlotMutationResponseSchema.parse(upgradeRes.json());
    expect(upgraded.slot.level).toBe(1);
    expect(upgraded.cost).toEqual({ rawUnits: 3000, materialRows: 3 });
    expect(upgraded.materials).toHaveLength(3);
    expect(upgraded.materials.reduce((sum, need) => sum + need.amount, 0)).toBe(3000);
    expect(upgraded.summary.atk).toBe(10);
    expect(upgraded.playerState.player.combatPower).toBeGreaterThan(powerBase);
    const mainHeroAtkAfter = PlayerStateResponseSchema.parse(
      (await env.app.inject({ method: 'GET', url: '/api/v1/player/state', headers: auth.headers })).json(),
    ).heroes.find((hero) => hero.isMainHero)!;
    expect(mainHeroAtkAfter.stats.atk).toBeGreaterThan(mainHeroAtkBefore);

    // 仅将单个槽位升到 10 级不满足第 1 组全部 slot_type 最低等级 >= 10，不可领取成就 1。
    for (let level = 2; level <= 10; level += 1) {
      const res = await env.app.inject({
        method: 'POST',
        url: '/api/v1/god-list/slots/1/upgrade',
        headers: auth.headers,
        payload: {},
      });
      expect(res.statusCode, `upgrade level ${level}`).toBe(200);
    }
    const stateSingleSlot10 = Wp14aGodListStateResponseSchema.parse(
      (await env.app.inject({ method: 'GET', url: '/api/v1/god-list/state', headers: auth.headers })).json(),
    );
    expect(stateSingleSlot10.achievements.find((item) => item.id === 1)?.claimable).toBe(false);
    const blockedSingleClaim = await env.app.inject({
      method: 'POST',
      url: '/api/v1/god-list/achievements/1/claim',
      headers: auth.headers,
      payload: {},
    });
    expect(blockedSingleClaim.statusCode).toBe(400);

    // 将第 1 组其余每个 slot_type 代表槽位全部升至 10 级后解锁成就 1，重复领取返回 409。
    const seenGroup1Types = new Set<number>([slot1.slotType]);
    for (const candidate of stateBefore.slots) {
      if (Math.floor(candidate.sortId / 100) !== 1) continue;
      if (seenGroup1Types.has(candidate.slotType)) continue;
      seenGroup1Types.add(candidate.slotType);
      for (let level = 1; level <= 10; level += 1) {
        const res = await env.app.inject({
          method: 'POST',
          url: `/api/v1/god-list/slots/${candidate.id}/upgrade`,
          headers: auth.headers,
          payload: {},
        });
        expect(res.statusCode, `group1 slot ${candidate.id} level ${level}`).toBe(200);
      }
    }
    const stateAt10 = Wp14aGodListStateResponseSchema.parse(
      (await env.app.inject({ method: 'GET', url: '/api/v1/god-list/state', headers: auth.headers })).json(),
    );
    expect(stateAt10.achievements.find((item) => item.id === 1)?.claimable).toBe(true);
    const powerBeforeClaim = stateAt10.summary.atk;
    const claimRes = await env.app.inject({
      method: 'POST',
      url: '/api/v1/god-list/achievements/1/claim',
      headers: auth.headers,
      payload: {},
    });
    expect(claimRes.statusCode).toBe(200);
    const claimed = Wp14aGodAchievementClaimResponseSchema.parse(claimRes.json());
    expect(claimed.achievement.claimed).toBe(true);
    expect(claimed.summary.claimedAchievementCount).toBe(1);
    expect(claimed.summary.atk).toBeGreaterThan(powerBeforeClaim);
    const duplicateClaim = await env.app.inject({
      method: 'POST',
      url: '/api/v1/god-list/achievements/1/claim',
      headers: auth.headers,
      payload: {},
    });
    expect(duplicateClaim.statusCode).toBe(409);

    // 卸下后加成消失，证明前端不能靠涂色伪造升级/装备。
    const unequipRes = await env.app.inject({
      method: 'POST',
      url: '/api/v1/god-list/slots/1/unequip',
      headers: auth.headers,
      payload: {},
    });
    expect(unequipRes.statusCode).toBe(200);
    const unequipped = Wp14aGodSlotMutationResponseSchema.parse(unequipRes.json());
    expect(unequipped.summary.atk).toBe(5); // 仅剩已领取成就 +5
    expect(unequipped.slot.equippedHero).toBeNull();
    expect(unequipped.playerState.player.combatPower).toBeLessThan(claimed.playerState.player.combatPower);
    const duplicateUnequip = await env.app.inject({
      method: 'POST',
      url: '/api/v1/god-list/slots/1/unequip',
      headers: auth.headers,
      payload: {},
    });
    expect(duplicateUnequip.statusCode).toBe(400);
  });
});

describe('WP14A 世界 16 城与资源点权威闭环', () => {
  it('巡查每日次数、占领/掠夺战报、资源点占领与离线产出领取均真实落库', async () => {
    const env = await openApp(33333);
    const a = await register(env.app, 'wp14a_world_a');
    const b = await register(env.app, 'wp14a_world_b');
    await patchPlayer(env, a.playerId, { level: 100, copper: 0, spirit: 0, gold: 1000 });
    // 防守方设为低于进攻方的等级（仍高于 2 城守卫），避免同级镜像随技能数值调整产生随机反转。
    await patchPlayer(env, b.playerId, { level: 80, copper: 0, spirit: 0, gold: 1000 });

    const mapRes = await env.app.inject({ method: 'GET', url: '/api/v1/world/map', headers: a.headers });
    expect(mapRes.statusCode).toBe(200);
    const map = Wp14aWorldMapResponseSchema.parse(mapRes.json());
    expect(map.cities).toHaveLength(16);
    expect(map.lucks).toHaveLength(5);
    expect(map.daily.patrolLimit).toBe(5);
    expect(map.cities[0]?.name).toBe('洛阳');

    for (let i = 0; i < 5; i += 1) {
      const patrol = await env.app.inject({
        method: 'POST',
        url: '/api/v1/world/cities/1/patrol',
        headers: a.headers,
        payload: {},
      });
      expect(patrol.statusCode, `patrol ${i + 1}`).toBe(200);
      const parsed = Wp14aWorldCityActionResponseSchema.parse(patrol.json());
      expect(parsed.won).toBe(true);
      expect(parsed.rewards.some((reward) => reward.type === 'COPPER')).toBe(true);
    }
    const patrol6 = await env.app.inject({
      method: 'POST',
      url: '/api/v1/world/cities/1/patrol',
      headers: a.headers,
      payload: {},
    });
    expect(patrol6.statusCode).toBe(400);
    expect(patrol6.json().code).toBe('PREREQUISITE_NOT_MET');

    // A 占领 1 城，B 占领 2 城，A 再掠夺 B 的 2 城并写入双方可见战报。
    const occupyA = await env.app.inject({
      method: 'POST',
      url: '/api/v1/world/cities/1/occupy',
      headers: a.headers,
      payload: {},
    });
    expect(occupyA.statusCode).toBe(200);
    const occupiedA = Wp14aWorldCityActionResponseSchema.parse(occupyA.json());
    expect(occupiedA.won).toBe(true);
    expect(occupiedA.battleReport).not.toBeNull();
    expect(occupiedA.city.ownerPlayerId).toBe(a.playerId);
    expect(occupiedA.daily.occupyCount).toBe(1);
    const occupyAgain = await env.app.inject({
      method: 'POST',
      url: '/api/v1/world/cities/1/occupy',
      headers: a.headers,
      payload: {},
    });
    expect(occupyAgain.statusCode).toBe(409);

    const occupyB = await env.app.inject({
      method: 'POST',
      url: '/api/v1/world/cities/2/occupy',
      headers: b.headers,
      payload: {},
    });
    expect(occupyB.statusCode).toBe(200);
    const occupiedB = Wp14aWorldCityActionResponseSchema.parse(occupyB.json());
    expect(occupiedB.won).toBe(true);
    expect(occupiedB.city.ownerPlayerId).toBe(b.playerId);

    const plunderRes = await env.app.inject({
      method: 'POST',
      url: '/api/v1/world/cities/2/plunder',
      headers: a.headers,
      payload: {},
    });
    expect(plunderRes.statusCode).toBe(200);
    const plundered = Wp14aWorldCityActionResponseSchema.parse(plunderRes.json());
    expect(plundered.won).toBe(true);
    expect(plundered.rewards).toHaveLength(1);
    expect(plundered.reportId).toBeTruthy();
    expect(plundered.city.ownerPlayerId).toBe(b.playerId);
    expect(plundered.daily.plunderCount).toBe(1);

    const bMap = Wp14aWorldMapResponseSchema.parse(
      (await env.app.inject({ method: 'GET', url: '/api/v1/world/map', headers: b.headers })).json(),
    );
    expect(bMap.recentReports.some((report) => report.kind === 'WORLD_CITY_PLUNDER')).toBe(true);

    // 资源点：占领 -> 计时产出 -> 领取 -> 立即重复领取被拒绝。
    const resourceList = Wp14aWorldResourcesResponseSchema.parse(
      (await env.app.inject({ method: 'GET', url: '/api/v1/world/resources', headers: a.headers })).json(),
    );
    expect(resourceList.resources).toHaveLength(12);
    const resourceBefore = resourceList.resources.find((node) => node.id === 1)!;
    expect(resourceBefore.requiredLevel).toBe(40);

    const occupyRes = await env.app.inject({
      method: 'POST',
      url: '/api/v1/world/resources/1/occupy',
      headers: a.headers,
      payload: {},
    });
    expect(occupyRes.statusCode).toBe(200);
    const occupiedResource = Wp14aWorldResourceOccupyResponseSchema.parse(occupyRes.json());
    expect(occupiedResource.won).toBe(true);
    expect(occupiedResource.resource.isOwner).toBe(true);
    expect(occupiedResource.resource.lastCollectAt).toBe(env.clock.now());

    env.clock.advance(3_600_000);
    const collectRes = await env.app.inject({
      method: 'POST',
      url: '/api/v1/world/resources/1/collect',
      headers: a.headers,
      payload: {},
    });
    expect(collectRes.statusCode).toBe(200);
    const collected = Wp14aWorldResourceCollectResponseSchema.parse(collectRes.json());
    expect(collected.rewards.length).toBeGreaterThan(0);
    expect(collected.productionReport.effectiveMs).toBe(3_600_000);
    expect(collected.productionReport.rewardAmount).toBeGreaterThan(0);
    expect(collected.resource.lastCollectAt).toBe(env.clock.now());
    const duplicateCollect = await env.app.inject({
      method: 'POST',
      url: '/api/v1/world/resources/1/collect',
      headers: a.headers,
      payload: {},
    });
    expect(duplicateCollect.statusCode).toBe(400);

    // 次日巡查计数重置。
    env.clock.advance(24 * 3_600_000);
    const mapNextDay = Wp14aWorldMapResponseSchema.parse(
      (await env.app.inject({ method: 'GET', url: '/api/v1/world/map', headers: a.headers })).json(),
    );
    expect(mapNextDay.daily.patrolCount).toBe(0);
    const patrolNextDay = await env.app.inject({
      method: 'POST',
      url: '/api/v1/world/cities/1/patrol',
      headers: a.headers,
      payload: {},
    });
    expect(patrolNextDay.statusCode).toBe(200);
  });
});

describe('WP14A 押镖完整化权威闭环', () => {
  it('刷新/红商、护送守卫、16 段行程、劫镖 CD 与清除 CD、被打劫战报、自动押镖与排名防重领', async () => {
    const env = await openApp(77777);
    const a = await register(env.app, 'wp14a_convoy_a');
    const b = await register(env.app, 'wp14a_convoy_b');
    await patchPlayer(env, a.playerId, { level: 44, copper: 5000, spirit: 100, gold: 2000 });
    await patchPlayer(env, b.playerId, { level: 100, copper: 0, spirit: 100, gold: 2000 });

    const initialRes = await env.app.inject({ method: 'GET', url: '/api/v1/convoy/state', headers: a.headers });
    expect(initialRes.statusCode).toBe(200);
    const initial = Wp14aConvoyViewResponseSchema.parse(initialRes.json());
    expect(initial.state.status).toBe('IDLE');
    expect(initial.state.totalSegments).toBe(16);
    expect(initial.state.routeSegment).toBe(0);
    expect(initial.npcBracket).toHaveLength(6);
    expect(initial.params.totalDurationMs).toBe(480_000);

    const refresh1Res = await env.app.inject({
      method: 'POST',
      url: '/api/v1/convoy/refresh-npc',
      headers: a.headers,
      payload: {},
    });
    expect(refresh1Res.statusCode).toBe(200);
    const refresh1 = Wp14aConvoyRefreshNpcResponseSchema.parse(refresh1Res.json());
    expect(refresh1.costGold).toBe(40);
    expect(refresh1.previousQuality).toBe(1);
    expect(refresh1.state.quality).toBeGreaterThanOrEqual(1);
    expect(refresh1.state.quality).toBeLessThanOrEqual(5);
    const cooldownRefresh = await env.app.inject({
      method: 'POST',
      url: '/api/v1/convoy/refresh-npc',
      headers: a.headers,
      payload: {},
    });
    expect(cooldownRefresh.statusCode).toBe(409);

    const clearRefreshCd = await env.app.inject({
      method: 'POST',
      url: '/api/v1/convoy/clear-cd',
      headers: a.headers,
      payload: {},
    });
    expect(clearRefreshCd.statusCode).toBe(200);
    expect(Wp14aConvoyClearCdResponseSchema.parse(clearRefreshCd.json()).costGold).toBe(2);

    const redRes = await env.app.inject({
      method: 'POST',
      url: '/api/v1/convoy/refresh-npc',
      headers: a.headers,
      payload: { buyRed: true },
    });
    expect(redRes.statusCode).toBe(200);
    const red = Wp14aConvoyRefreshNpcResponseSchema.parse(redRes.json());
    expect(red.costGold).toBe(400);
    expect(red.state.quality).toBe(6);
    expect(red.state.npc.isRed).toBe(true);
    expect(red.state.npc.tierName).toBe('红商');

    const startRes = await env.app.inject({
      method: 'POST',
      url: '/api/v1/convoy/start',
      headers: a.headers,
      payload: { auto: false },
    });
    expect(startRes.statusCode).toBe(200);
    const started = Wp14aConvoyStartResponseSchema.parse(startRes.json());
    expect(started.state.status).toBe('ESCORTING');
    expect(started.state.quality).toBe(6);
    expect(started.state.cargoCopper).toBeGreaterThan(0);
    expect(started.state.endsAt).toBe(env.clock.now() + 480_000);
    expect(started.state.protectUntil).toBe(env.clock.now() + 300_000);

    const escortRes = await env.app.inject({
      method: 'POST',
      url: '/api/v1/convoy/escort',
      headers: a.headers,
      payload: {},
    });
    expect(escortRes.statusCode).toBe(200);
    const escorted = Wp14aConvoyEscortResponseSchema.parse(escortRes.json());
    expect(escorted.state.guarded).toBe(true);
    expect(escorted.costGold).toBe(10);

    // 保护期未过不可劫镖。
    const earlyRaid = await env.app.inject({
      method: 'POST',
      url: '/api/v1/convoy/raid',
      headers: b.headers,
      payload: { targetPlayerId: a.playerId },
    });
    expect(earlyRaid.statusCode).toBe(400);

    env.clock.advance(301_000);
    const raidRes = await env.app.inject({
      method: 'POST',
      url: '/api/v1/convoy/raid',
      headers: b.headers,
      payload: { targetPlayerId: a.playerId },
    });
    expect(raidRes.statusCode).toBe(200);
    const raided = Wp14aConvoyRaidResponseSchema.parse(raidRes.json());
    expect(raided.won).toBe(true);
    expect(raided.battleReport).toBeDefined();
    expect(raided.lootCopper).toBeGreaterThan(0);
    expect(raided.burnedCopper).toBeGreaterThan(0);
    expect(raided.playerState.player.copper).toBe(raided.lootCopper);

    const raidAgainTooSoon = await env.app.inject({
      method: 'POST',
      url: '/api/v1/convoy/raid',
      headers: b.headers,
      payload: { targetPlayerId: a.playerId },
    });
    expect(raidAgainTooSoon.statusCode).toBe(409);
    const clearAttackCd = await env.app.inject({
      method: 'POST',
      url: '/api/v1/convoy/clear-cd',
      headers: b.headers,
      payload: {},
    });
    expect(clearAttackCd.statusCode).toBe(200);
    expect(Wp14aConvoyClearCdResponseSchema.parse(clearAttackCd.json()).state.attackCdUntil).toBeNull();
    const raidAgain = await env.app.inject({
      method: 'POST',
      url: '/api/v1/convoy/raid',
      headers: b.headers,
      payload: { targetPlayerId: a.playerId },
    });
    expect(raidAgain.statusCode).toBe(200);

    // 进度推进到 16 段并抵达；被劫玩家可见战报。
    env.clock.advance(180_000);
    const arrivedRes = await env.app.inject({ method: 'GET', url: '/api/v1/convoy/state', headers: a.headers });
    expect(arrivedRes.statusCode).toBe(200);
    const arrived = Wp14aConvoyViewResponseSchema.parse(arrivedRes.json());
    expect(arrived.state.status).toBe('ARRIVED');
    expect(arrived.state.routeSegment).toBe(16);
    expect(arrived.recentReports.some((report) => report.kind === 'CONVOY_RAID' && report.defenderPlayerId === a.playerId)).toBe(true);
    expect(arrived.state.dailyRaidsReceived).toBe(2);

    const claimRes = await env.app.inject({
      method: 'POST',
      url: '/api/v1/convoy/claim',
      headers: a.headers,
      payload: {},
    });
    expect(claimRes.statusCode).toBe(200);
    const claimed = Wp14aConvoyClaimResponseSchema.parse(claimRes.json());
    expect(claimed.rewards).toHaveLength(1);
    expect(claimed.state.status).toBe('IDLE');
    expect(claimed.state.runId).toBeNull();
    const duplicateClaim = await env.app.inject({
      method: 'POST',
      url: '/api/v1/convoy/claim',
      headers: a.headers,
      payload: {},
    });
    expect(duplicateClaim.statusCode).toBe(400);
    const claimCount = await env.app.context.db.client.execute({
      sql: 'SELECT count(*) AS c FROM p9_wp14a_convoy_claims WHERE player_id = ?',
      args: [a.playerId],
    });
    expect(Number(claimCount.rows[0]?.c)).toBe(1);

    // 自动押镖：到点后 GET /convoy/state 自动结算发奖并记录唯一领取。
    const autoStartRes = await env.app.inject({
      method: 'POST',
      url: '/api/v1/convoy/start',
      headers: a.headers,
      payload: { auto: true },
    });
    expect(autoStartRes.statusCode).toBe(200);
    const autoStarted = Wp14aConvoyStartResponseSchema.parse(autoStartRes.json());
    expect(autoStarted.costGold).toBe(10);
    expect(autoStarted.state.auto).toBe(true);
    const copperBeforeAuto = autoStarted.playerState.player.copper;
    env.clock.advance(481_000);
    const autoStateRes = await env.app.inject({ method: 'GET', url: '/api/v1/convoy/state', headers: a.headers });
    expect(autoStateRes.statusCode).toBe(200);
    const autoState = Wp14aConvoyViewResponseSchema.parse(autoStateRes.json());
    expect(autoState.autoClaimed).toBe(true);
    expect(autoState.autoClaimRewards.length).toBeGreaterThan(0);
    expect(autoState.state.status).toBe('IDLE');
    expect(autoState.playerState.player.copper).toBeGreaterThan(copperBeforeAuto);
    const autoClaimCount = await env.app.context.db.client.execute({
      sql: 'SELECT count(*) AS c FROM p9_wp14a_convoy_claims WHERE player_id = ?',
      args: [a.playerId],
    });
    expect(Number(autoClaimCount.rows[0]?.c)).toBe(2);

    // 排名查询与每日排名奖励防重领。
    const rankRes = await env.app.inject({ method: 'GET', url: '/api/v1/convoy/rank', headers: a.headers });
    expect(rankRes.statusCode).toBe(200);
    const rank = Wp14aConvoyRankResponseSchema.parse(rankRes.json());
    expect(rank.myRank).toBeGreaterThanOrEqual(1);
    expect(rank.entries.length).toBeGreaterThanOrEqual(2);
    expect(rank.claimedToday).toBe(false);
    expect(rank.canClaim).toBe(true);
    const rankClaimRes = await env.app.inject({
      method: 'POST',
      url: '/api/v1/convoy/rank',
      headers: a.headers,
      payload: {},
    });
    expect(rankClaimRes.statusCode).toBe(200);
    const rankClaimed = Wp14aConvoyRankClaimResponseSchema.parse(rankClaimRes.json());
    expect(rankClaimed.rewards.length).toBeGreaterThan(0);
    expect(rankClaimed.rank).toBe(rank.myRank);
    const rankClaimAgain = await env.app.inject({
      method: 'POST',
      url: '/api/v1/convoy/rank',
      headers: a.headers,
      payload: {},
    });
    expect(rankClaimAgain.statusCode).toBe(409);
    const afterRank = Wp14aConvoyRankResponseSchema.parse(
      (await env.app.inject({ method: 'GET', url: '/api/v1/convoy/rank', headers: a.headers })).json(),
    );
    expect(afterRank.claimedToday).toBe(true);

    // 次日每日次数重置。
    env.clock.advance(24 * 3_600_000);
    const nextDay = Wp14aConvoyViewResponseSchema.parse(
      (await env.app.inject({ method: 'GET', url: '/api/v1/convoy/state', headers: a.headers })).json(),
    );
    expect(nextDay.state.dailyStarts).toBe(0);
    expect(nextDay.state.dailyRaidsDone).toBe(0);
    expect(nextDay.state.dailyRaidsReceived).toBe(0);
  });
});
