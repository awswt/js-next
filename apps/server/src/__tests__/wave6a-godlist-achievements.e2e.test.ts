import { afterEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import {
  AuthResponseSchema,
  Wp14aGodAchievementGroupActivateResponseSchema,
  Wp14aGodListStateResponseSchema,
  Wp14aGodSlotMutationResponseSchema,
} from '@js/shared';
import { buildApp } from '../app.js';
import { createRepositories as reposForApp } from '../db/repositories.js';
import { godElementCurrencyKey, loadWp14aGodListBonuses } from '../domain/wp14a-godlist.js';
import { getWp14aConfig } from '../services/wp14a-config.js';

const TEST_JWT_SECRET = 'wave6a-godlist-achievements-secret-0123456789';
const BASE_TIME = Date.UTC(2026, 11, 28, 8, 0, 0);
const apps: FastifyInstance[] = [];

async function openApp(seed = 20261228) {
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

async function register(app: FastifyInstance, username: string) {
  const res = await app.inject({
    method: 'POST',
    url: '/api/v1/auth/register',
    payload: { username, password: 'wave6a-password', name: username.slice(0, 12) },
  });
  expect(res.statusCode).toBe(201);
  const parsed = AuthResponseSchema.parse(res.json());
  await app.context.db.withTransaction(async (tx) => {
    await reposForApp(tx).players.update(parsed.playerId, { level: 55, updatedAt: Date.now() });
  });
  return { ...parsed, headers: { authorization: `Bearer ${parsed.token}` } };
}

async function getGodState(app: FastifyInstance, headers: Record<string, string>) {
  const res = await app.inject({ method: 'GET', url: '/api/v1/god-list/state', headers });
  expect(res.statusCode).toBe(200);
  return Wp14aGodListStateResponseSchema.parse(res.json());
}

async function setGroupSlotsLevel(
  env: { app: FastifyInstance; clock: { now: () => number } },
  playerId: string,
  slotIds: readonly number[],
  level: number,
) {
  await env.app.context.db.withTransaction(async (tx) => {
    const repos = reposForApp(tx);
    const existing = await repos.wp14a.godList.findByPlayerId(playerId);
    const slotLevels: Record<string, number> = {
      ...(existing ? JSON.parse(existing.slotLevelsJson) : {}),
    };
    for (const id of slotIds) slotLevels[String(id)] = level;
    await repos.wp14a.godList.upsert({
      playerId,
      slotLevelsJson: JSON.stringify(slotLevels),
      slotEquipsJson: existing?.slotEquipsJson ?? '{}',
      updatedAt: env.clock.now(),
    });
  });
}

describe('Wave 6A T6A-8 封神榜成就分组激活与全量展示（CSGodListChengJiuActive_0x81D）', () => {
  it('216 条成就完整归入分组、逐阶连续激活、门槛/满阶校验与状态同步', async () => {
    const env = await openApp();
    const auth = await register(env.app, 'w6a_god_grp');

    const s0 = await getGodState(env.app, auth.headers);
    expect(s0.achievements).toHaveLength(216);
    expect(s0.achievementGroups.length).toBeGreaterThan(0);

    // 全量覆盖：所有分组的 tiers.achievementIds 并集恰好等于 216 条成就，且无重复
    const coveredIds = s0.achievementGroups.flatMap((g) =>
      g.tiers.flatMap((t) => t.achievementIds),
    );
    expect(coveredIds.length).toBe(216);
    expect(new Set(coveredIds).size).toBe(216);

    const group0 = s0.achievementGroups[0]!;
    expect(group0.level).toBe(0);
    const tier1 = group0.tiers[0]!;
    if (tier1.needLevel > 0) {
      const denied = await env.app.inject({
        method: 'POST',
        url: `/api/v1/god-list/achievements/groups/${group0.group}/activate`,
        headers: auth.headers,
        payload: {},
      });
      expect(denied.statusCode).toBe(400);
    }

    const config = await getWp14aConfig(env.app.context.tables);
    const groupSlots = config.godList.slot_templates.filter(
      (slot) => Math.floor(slot.sort_id / 100) === group0.group,
    );
    expect(groupSlots.length).toBeGreaterThan(0);
    const groupSlotIds = groupSlots.map((slot) => slot.id);

    await setGroupSlotsLevel(env, auth.playerId, groupSlotIds, tier1.needLevel);

    const readyState = await getGodState(env.app, auth.headers);
    const readyGroup = readyState.achievementGroups.find((g) => g.group === group0.group)!;
    expect(readyGroup.minSlotLevel).toBeGreaterThanOrEqual(tier1.needLevel);
    expect(readyGroup.canActivate).toBe(true);
    expect(readyGroup.tiers[0]!.state).toBe('READY');

    // 若第 2 阶门槛更高，因第 1 阶尚未激活，第 2 阶不可跳阶（LOCKED_PREV）
    const nextTier = group0.tiers[1];
    if (nextTier) {
      expect(['LOCKED_PREV', 'LOCKED_LEVEL']).toContain(readyGroup.tiers[1]!.state);
      expect(readyGroup.tiers[1]!.state).toBe('LOCKED_PREV');
    }

    const bonusBefore = await env.app.context.db.withTransaction((tx) =>
      loadWp14aGodListBonuses(reposForApp(tx), env.app.context.tables, auth.playerId),
    );

    const act1 = await env.app.inject({
      method: 'POST',
      url: `/api/v1/god-list/achievements/groups/${group0.group}/activate`,
      headers: auth.headers,
      payload: {},
    });
    expect(act1.statusCode).toBe(200);
    const parsed1 = Wp14aGodAchievementGroupActivateResponseSchema.parse(act1.json());
    expect(parsed1.group.level).toBe(1);
    expect(parsed1.tier.index).toBe(tier1.index);
    expect([...parsed1.tier.achievementIds].sort((a, b) => a - b)).toEqual(
      [...tier1.achievementIds].sort((a, b) => a - b),
    );
    for (const row of parsed1.tier.achievements) {
      expect(row.claimed).toBe(true);
    }

    // 战力属性增量精确可测：216 成就属性经 loadWp14aGodListBonuses → buildPlayerModifierSet 汇入战力/战斗修正
    const bonusAfter = await env.app.context.db.withTransaction((tx) =>
      loadWp14aGodListBonuses(reposForApp(tx), env.app.context.tables, auth.playerId),
    );
    expect(bonusAfter.claimedAchievementCount).toBe(
      bonusBefore.claimedAchievementCount + tier1.achievementIds.length,
    );
    const statSum = (b: typeof bonusBefore) =>
      b.hp + b.atk + b.def + b.dmgBonus + b.dmgReduction + b.critRateBonus;
    expect(statSum(bonusAfter)).toBeGreaterThan(statSum(bonusBefore));

    const afterState = await getGodState(env.app, auth.headers);
    for (const id of tier1.achievementIds) {
      expect(afterState.achievements.find((a) => a.id === id)?.claimed).toBe(true);
    }

    // 防跳阶旁路：旧单条领取接口不可跳过未激活的上一阶（找一个尚在 0 阶且有第 2 阶的分组）
    const unactivatedGroup = afterState.achievementGroups.find(
      (g) => g.level === 0 && g.tiers.length >= 2,
    );
    if (unactivatedGroup) {
      const tier2Id = unactivatedGroup.tiers[1]!.achievementIds[0]!;
      const skipRes = await env.app.inject({
        method: 'POST',
        url: `/api/v1/god-list/achievements/${tier2Id}/claim`,
        headers: auth.headers,
        payload: {},
      });
      expect(skipRes.statusCode).toBe(400);
      expect(skipRes.json().code).toBe('PREREQUISITE_NOT_MET');
    }

    // 未知分组 404
    const notFound = await env.app.inject({
      method: 'POST',
      url: '/api/v1/god-list/achievements/groups/999999/activate',
      headers: auth.headers,
      payload: {},
    });
    expect(notFound.statusCode).toBe(404);

    // 全部拉满后重复激活返回 409
    await setGroupSlotsLevel(env, auth.playerId, groupSlotIds, 9999);
    await env.app.context.db.withTransaction(async (tx) => {
      const repos = reposForApp(tx);
      const existingClaimed = new Set(await repos.wp14a.godClaims.listIds(auth.playerId));
      for (const id of readyGroup.tiers.flatMap((t) => t.achievementIds)) {
        if (!existingClaimed.has(id)) {
          await repos.wp14a.godClaims.insertClaim(auth.playerId, id, env.clock.now());
        }
      }
    });
    const fullAct = await env.app.inject({
      method: 'POST',
      url: `/api/v1/god-list/achievements/groups/${group0.group}/activate`,
      headers: auth.headers,
      payload: {},
    });
    expect(fullAct.statusCode).toBe(409);
  });
});

describe('Wave 6A T6A-4 闭环：神格石补足神格槽升级材料（useStone）', () => {
  it('默认仍严格只扣 god_element；显式 useStone=true 按缺口扣 stone 完成升级且不足回滚', async () => {
    const env = await openApp();
    const auth = await register(env.app, 'w6a_god_stone');

    const s0 = await getGodState(env.app, auth.headers);
    const slot = s0.slots.find((s) => s.id === 1)!;
    const needs = slot.nextUpgrade!.materials;
    expect(needs.length).toBeGreaterThan(0);
    const unitPrice = slot.nextUpgrade!.stoneUnitPrice ?? 10;
    const totalNeeded = needs.reduce((sum, n) => sum + n.amount, 0);

    // ① 无材料也无神格石：默认升级 400
    const r0 = await env.app.inject({
      method: 'POST',
      url: '/api/v1/god-list/slots/1/upgrade',
      headers: auth.headers,
      payload: {},
    });
    expect(r0.statusCode).toBe(400);

    // ② 给足神格石但不传 useStone：默认仍拒绝（保持 R3-C 行为不变）
    const stoneGrant = totalNeeded * unitPrice + 500;
    await env.app.context.db.withTransaction(async (tx) => {
      await reposForApp(tx).wp7.currencies.add(auth.playerId, 'stone', stoneGrant, env.clock.now());
    });
    const r1 = await env.app.inject({
      method: 'POST',
      url: '/api/v1/god-list/slots/1/upgrade',
      headers: auth.headers,
      payload: {},
    });
    expect(r1.statusCode).toBe(400);

    // ③ 显式 useStone=true：扣 stone 补足并升级成功
    const r2 = await env.app.inject({
      method: 'POST',
      url: '/api/v1/god-list/slots/1/upgrade',
      headers: auth.headers,
      payload: { useStone: true },
    });
    expect(r2.statusCode, r2.body).toBe(200);
    const up = Wp14aGodSlotMutationResponseSchema.parse(r2.json());
    expect(up.slot.level).toBe(slot.level + 1);
    expect(up.stoneSpent).toBe(totalNeeded * unitPrice);

    const walletAfter = await env.app.context.db.withTransaction(async (tx) =>
      reposForApp(tx).wp7.currencies.listByPlayer(auth.playerId),
    );
    expect(walletAfter['stone'] ?? 0).toBe(500);
    for (const need of needs) {
      expect(walletAfter[godElementCurrencyKey(need.elementId)] ?? 0).toBe(0);
    }

    // ④ 剩余 500 stone 不足以支付下一级缺口：useStone=true 也回滚
    const levelBefore = up.slot.level;
    const r3 = await env.app.inject({
      method: 'POST',
      url: '/api/v1/god-list/slots/1/upgrade',
      headers: auth.headers,
      payload: { useStone: true },
    });
    expect(r3.statusCode).toBe(400);
    const stateAfter = await getGodState(env.app, auth.headers);
    expect(stateAfter.slots.find((s) => s.id === 1)?.level).toBe(levelBefore);
    const walletFinal = await env.app.context.db.withTransaction(async (tx) =>
      reposForApp(tx).wp7.currencies.listByPlayer(auth.playerId),
    );
    expect(walletFinal['stone'] ?? 0).toBe(500);
  });
});
