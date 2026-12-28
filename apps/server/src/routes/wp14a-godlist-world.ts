/**
 * Phase 9 WP14A REST 路由：封神榜神格 / 世界 16 城与资源点 / 押镖完整化。
 * 所有写接口在事务内委托权威服务完成扣费、发奖、状态机推进与战报落库。
 */
import type { FastifyPluginAsync } from 'fastify';
import { recordQuestEvent } from '../services/quests.js';
import {
  Wp14aConvoyClaimResponseSchema,
  Wp14aConvoyClearCdResponseSchema,
  Wp14aConvoyEmptyRequestSchema,
  Wp14aConvoyEscortResponseSchema,
  Wp14aConvoyRankClaimResponseSchema,
  Wp14aConvoyRankResponseSchema,
  Wp14aConvoyRaidRequestSchema,
  Wp14aConvoyRaidResponseSchema,
  Wp14aConvoyRefreshNpcRequestSchema,
  Wp14aConvoyRefreshNpcResponseSchema,
  Wp14aConvoyStartRequestSchema,
  Wp14aConvoyStartResponseSchema,
  Wp14aConvoyViewResponseSchema,
  Wp14aGodAchievementClaimResponseSchema,
  Wp14aGodAchievementGroupActivateResponseSchema,
  Wp14aGodAchievementGroupParamsSchema,
  Wp14aGodAchievementParamsSchema,
  Wp14aGodEmptyRequestSchema,
  Wp14aGodEquipRequestSchema,
  Wp14aGodListStateResponseSchema,
  Wp14aGodSlotMutationResponseSchema,
  Wp14aGodSlotParamsSchema,
  Wp14aGodSlotUpgradeRequestSchema,
  Wp14aWorldCityActionResponseSchema,
  Wp14aWorldCityParamsSchema,
  Wp14aWorldMapResponseSchema,
  Wp14aWorldResourceCollectResponseSchema,
  Wp14aWorldResourceOccupyResponseSchema,
  Wp14aWorldResourceParamsSchema,
  Wp14aWorldResourcesResponseSchema,
} from '@js/shared';
import { createRepositories } from '../db/repositories.js';
import { getAuth } from '../lib/auth.js';
import { requireAuthAndUnlock } from '../lib/gameplay-unlock.js';
import { parseInput } from '../lib/errors.js';
import {
  activateGodAchievementGroup,
  claimConvoy,
  claimConvoyRank,
  claimGodAchievement,
  clearConvoyCd,
  collectWorldResource,
  equipGodSlot,
  escortConvoy,
  getConvoyRank,
  getConvoyView,
  getGodListState,
  getWorldMap,
  getWorldResources,
  occupyWorldCity,
  occupyWorldResource,
  patrolWorldCity,
  plunderWorldCity,
  raidConvoy,
  refreshConvoyNpc,
  startConvoy,
  unequipGodSlot,
  upgradeGodSlot,
} from '../services/wp14a-godlist-world.js';

export const wp14aGodListWorldRoutes: FastifyPluginAsync = async (app) => {
  const ctx = app.context;
  const godListGuard = requireAuthAndUnlock(ctx, 'god-list');
  const worldMapGuard = requireAuthAndUnlock(ctx, 'world-map');
  const convoyGuard = requireAuthAndUnlock(ctx, 'convoy');

  /* ------------------------------ 封神榜神格 ------------------------------ */
  app.get('/god-list/state', { preHandler: godListGuard }, async (request) => {
    const auth = getAuth(request);
    const repos = createRepositories(ctx.db.db);
    return Wp14aGodListStateResponseSchema.parse(await getGodListState(repos, ctx.tables, auth.playerId));
  });

  app.post('/god-list/slots/:slotId/equip', { preHandler: godListGuard }, async (request) => {
    const auth = getAuth(request);
    const params = parseInput(Wp14aGodSlotParamsSchema, request.params);
    const body = parseInput(Wp14aGodEquipRequestSchema, request.body);
    const now = ctx.now();
    return ctx.db.withTransaction(async (tx) => {
      const repos = createRepositories(tx);
      return Wp14aGodSlotMutationResponseSchema.parse(
        await equipGodSlot(repos, ctx.tables, auth.playerId, params.slotId, body.heroId, now),
      );
    });
  });

  app.post('/god-list/slots/:slotId/unequip', { preHandler: godListGuard }, async (request) => {
    const auth = getAuth(request);
    const params = parseInput(Wp14aGodSlotParamsSchema, request.params);
    parseInput(Wp14aGodEmptyRequestSchema, request.body ?? {});
    const now = ctx.now();
    return ctx.db.withTransaction(async (tx) => {
      const repos = createRepositories(tx);
      return Wp14aGodSlotMutationResponseSchema.parse(
        await unequipGodSlot(repos, ctx.tables, auth.playerId, params.slotId, now),
      );
    });
  });

  app.post('/god-list/slots/:slotId/upgrade', { preHandler: godListGuard }, async (request) => {
    const auth = getAuth(request);
    const params = parseInput(Wp14aGodSlotParamsSchema, request.params);
    const body = parseInput(Wp14aGodSlotUpgradeRequestSchema, request.body ?? {});
    const now = ctx.now();
    return ctx.db.withTransaction(async (tx) => {
      const repos = createRepositories(tx);
      return Wp14aGodSlotMutationResponseSchema.parse(
        await upgradeGodSlot(repos, ctx.tables, auth.playerId, params.slotId, now, {
          useStone: body.useStone,
        }),
      );
    });
  });

  app.post('/god-list/achievements/:id/claim', { preHandler: godListGuard }, async (request) => {
    const auth = getAuth(request);
    const params = parseInput(Wp14aGodAchievementParamsSchema, request.params);
    parseInput(Wp14aGodEmptyRequestSchema, request.body ?? {});
    const now = ctx.now();
    return ctx.db.withTransaction(async (tx) => {
      const repos = createRepositories(tx);
      return Wp14aGodAchievementClaimResponseSchema.parse(
        await claimGodAchievement(repos, ctx.tables, auth.playerId, params.id, now),
      );
    });
  });

  // R3-C Ch.27 / Wave 6A T6A-8：原版 CSGodListChengJiuActive_0x81D(group) —— 按分组逐阶一键激活。
  app.post('/god-list/achievements/groups/:group/activate', { preHandler: godListGuard }, async (request) => {
    const auth = getAuth(request);
    const params = parseInput(Wp14aGodAchievementGroupParamsSchema, request.params);
    parseInput(Wp14aGodEmptyRequestSchema, request.body ?? {});
    const now = ctx.now();
    return ctx.db.withTransaction(async (tx) => {
      const repos = createRepositories(tx);
      return Wp14aGodAchievementGroupActivateResponseSchema.parse(
        await activateGodAchievementGroup(repos, ctx.tables, auth.playerId, params.group, now),
      );
    });
  });

  /* ------------------------------ 世界 16 城 / 资源点 ---------------------- */
  app.get('/world/map', { preHandler: worldMapGuard }, async (request) => {
    const auth = getAuth(request);
    const now = ctx.now();
    const repos = createRepositories(ctx.db.db);
    return Wp14aWorldMapResponseSchema.parse(
      await getWorldMap(repos, ctx.tables, auth.playerId, now),
    );
  });

  app.post('/world/cities/:id/patrol', { preHandler: worldMapGuard }, async (request) => {
    const auth = getAuth(request);
    const params = parseInput(Wp14aWorldCityParamsSchema, request.params);
    parseInput(Wp14aConvoyEmptyRequestSchema, request.body ?? {});
    const now = ctx.now();
    const seed = ctx.nextSeed();
    return ctx.db.withTransaction(async (tx) => {
      const repos = createRepositories(tx);
      const outcome = Wp14aWorldCityActionResponseSchema.parse(
        await patrolWorldCity(repos, ctx.tables, auth.playerId, params.id, now, seed),
      );
      if (outcome.won) {
        await recordQuestEvent(repos, ctx.tables, auth.playerId, { conditionType: 33, now });
      }
      return outcome;
    });
  });

  app.post('/world/cities/:id/occupy', { preHandler: worldMapGuard }, async (request) => {
    const auth = getAuth(request);
    const params = parseInput(Wp14aWorldCityParamsSchema, request.params);
    parseInput(Wp14aConvoyEmptyRequestSchema, request.body ?? {});
    const now = ctx.now();
    const seed = ctx.nextSeed();
    return ctx.db.withTransaction(async (tx) => {
      const repos = createRepositories(tx);
      return Wp14aWorldCityActionResponseSchema.parse(
        await occupyWorldCity(repos, ctx.tables, auth.playerId, params.id, now, seed),
      );
    });
  });

  app.post('/world/cities/:id/plunder', { preHandler: worldMapGuard }, async (request) => {
    const auth = getAuth(request);
    const params = parseInput(Wp14aWorldCityParamsSchema, request.params);
    parseInput(Wp14aConvoyEmptyRequestSchema, request.body ?? {});
    const now = ctx.now();
    const seed = ctx.nextSeed();
    return ctx.db.withTransaction(async (tx) => {
      const repos = createRepositories(tx);
      const outcome = Wp14aWorldCityActionResponseSchema.parse(
        await plunderWorldCity(repos, ctx.tables, auth.playerId, params.id, now, seed),
      );
      if (outcome.won) {
        await recordQuestEvent(repos, ctx.tables, auth.playerId, { conditionType: 59, now });
      }
      return outcome;
    });
  });

  app.get('/world/resources', { preHandler: worldMapGuard }, async (request) => {
    const auth = getAuth(request);
    const now = ctx.now();
    const repos = createRepositories(ctx.db.db);
    return Wp14aWorldResourcesResponseSchema.parse(
      await getWorldResources(repos, ctx.tables, auth.playerId, now),
    );
  });

  app.post('/world/resources/:id/occupy', { preHandler: worldMapGuard }, async (request) => {
    const auth = getAuth(request);
    const params = parseInput(Wp14aWorldResourceParamsSchema, request.params);
    parseInput(Wp14aConvoyEmptyRequestSchema, request.body ?? {});
    const now = ctx.now();
    const seed = ctx.nextSeed();
    return ctx.db.withTransaction(async (tx) => {
      const repos = createRepositories(tx);
      const outcome = Wp14aWorldResourceOccupyResponseSchema.parse(
        await occupyWorldResource(repos, ctx.tables, auth.playerId, params.id, now, seed),
      );
      if (outcome.won) {
        await recordQuestEvent(repos, ctx.tables, auth.playerId, { conditionType: 58, now });
      }
      return outcome;
    });
  });

  app.post('/world/resources/:id/collect', { preHandler: worldMapGuard }, async (request) => {
    const auth = getAuth(request);
    const params = parseInput(Wp14aWorldResourceParamsSchema, request.params);
    parseInput(Wp14aConvoyEmptyRequestSchema, request.body ?? {});
    const now = ctx.now();
    return ctx.db.withTransaction(async (tx) => {
      const repos = createRepositories(tx);
      return Wp14aWorldResourceCollectResponseSchema.parse(
        await collectWorldResource(repos, ctx.tables, auth.playerId, params.id, now),
      );
    });
  });

  /* ------------------------------ 押镖完整化 ------------------------------ */
  app.get('/convoy/state', { preHandler: convoyGuard }, async (request) => {
    const auth = getAuth(request);
    const now = ctx.now();
    const repos = createRepositories(ctx.db.db);
    return Wp14aConvoyViewResponseSchema.parse(
      await getConvoyView(repos, ctx.tables, auth.playerId, now),
    );
  });

  app.post('/convoy/start', { preHandler: convoyGuard }, async (request) => {
    const auth = getAuth(request);
    const body = parseInput(Wp14aConvoyStartRequestSchema, request.body ?? {});
    const now = ctx.now();
    return ctx.db.withTransaction(async (tx) => {
      const repos = createRepositories(tx);
      return Wp14aConvoyStartResponseSchema.parse(
        await startConvoy(repos, ctx.tables, auth.playerId, body.auto === true, now),
      );
    });
  });

  app.post('/convoy/refresh-npc', { preHandler: convoyGuard }, async (request) => {
    const auth = getAuth(request);
    const body = parseInput(Wp14aConvoyRefreshNpcRequestSchema, request.body ?? {});
    const now = ctx.now();
    const seed = ctx.nextSeed();
    return ctx.db.withTransaction(async (tx) => {
      const repos = createRepositories(tx);
      return Wp14aConvoyRefreshNpcResponseSchema.parse(
        await refreshConvoyNpc(repos, ctx.tables, auth.playerId, body.buyRed === true, now, seed),
      );
    });
  });

  app.post('/convoy/escort', { preHandler: convoyGuard }, async (request) => {
    const auth = getAuth(request);
    parseInput(Wp14aConvoyEmptyRequestSchema, request.body ?? {});
    const now = ctx.now();
    return ctx.db.withTransaction(async (tx) => {
      const repos = createRepositories(tx);
      return Wp14aConvoyEscortResponseSchema.parse(
        await escortConvoy(repos, ctx.tables, auth.playerId, now),
      );
    });
  });

  app.post('/convoy/raid', { preHandler: convoyGuard }, async (request) => {
    const auth = getAuth(request);
    const body = parseInput(Wp14aConvoyRaidRequestSchema, request.body);
    const now = ctx.now();
    const seed = ctx.nextSeed();
    return ctx.db.withTransaction(async (tx) => {
      const repos = createRepositories(tx);
      const outcome = Wp14aConvoyRaidResponseSchema.parse(
        await raidConvoy(repos, ctx.tables, auth.playerId, body.targetPlayerId, now, seed),
      );
      if (outcome.won) {
        await recordQuestEvent(repos, ctx.tables, auth.playerId, { conditionType: 59, now });
      }
      return outcome;
    });
  });

  app.post('/convoy/claim', { preHandler: convoyGuard }, async (request) => {
    const auth = getAuth(request);
    parseInput(Wp14aConvoyEmptyRequestSchema, request.body ?? {});
    const now = ctx.now();
    return ctx.db.withTransaction(async (tx) => {
      const repos = createRepositories(tx);
      return Wp14aConvoyClaimResponseSchema.parse(
        await claimConvoy(repos, ctx.tables, auth.playerId, now),
      );
    });
  });

  app.post('/convoy/clear-cd', { preHandler: convoyGuard }, async (request) => {
    const auth = getAuth(request);
    parseInput(Wp14aConvoyEmptyRequestSchema, request.body ?? {});
    const now = ctx.now();
    return ctx.db.withTransaction(async (tx) => {
      const repos = createRepositories(tx);
      return Wp14aConvoyClearCdResponseSchema.parse(
        await clearConvoyCd(repos, ctx.tables, auth.playerId, now),
      );
    });
  });

  app.get('/convoy/rank', { preHandler: convoyGuard }, async (request) => {
    const auth = getAuth(request);
    const now = ctx.now();
    const repos = createRepositories(ctx.db.db);
    return Wp14aConvoyRankResponseSchema.parse(
      await getConvoyRank(repos, ctx.tables, auth.playerId, now),
    );
  });

  app.post('/convoy/rank', { preHandler: convoyGuard }, async (request) => {
    const auth = getAuth(request);
    parseInput(Wp14aConvoyEmptyRequestSchema, request.body ?? {});
    const now = ctx.now();
    return ctx.db.withTransaction(async (tx) => {
      const repos = createRepositories(tx);
      return Wp14aConvoyRankClaimResponseSchema.parse(
        await claimConvoyRank(repos, ctx.tables, auth.playerId, now),
      );
    });
  });
};
