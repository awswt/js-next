/**
 * Phase 9.5 WP15 REST 路由：好友切磋、预设对决、英雄雕像膜拜、战力拆解对比、
 * 战报收藏/公开分享、切磋权限/关系与头像切换。
 */
import type { FastifyInstance, FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import {
  CombatPowerBreakdownResponseSchema,
  CombatPowerCompareRequestSchema,
  CombatPowerCompareResponseSchema,
  DuelAcceptRequestSchema,
  DuelInviteRequestSchema,
  DuelListResponseSchema,
  DuelMutationResponseSchema,
  DuelPermissionResponseSchema,
  DuelPermissionUpdateRequestSchema,
  DuelReplyRequestSchema,
  DuelSimpleActionRequestSchema,
  HeroStatueWorshipRequestSchema,
  HeroStatueWorshipResponseSchema,
  HeroStatuesResponseSchema,
  IconsResponseSchema,
  PresetDuelFormationRequestSchema,
  PresetDuelListResponseSchema,
  PresetDuelMutationResponseSchema,
  PresetDuelRegisterRequestSchema,
  PresetDuelSelectRequestSchema,
  PresetDuelSimpleActionRequestSchema,
  ReportFavoriteRequestSchema,
  ReportFavoriteResponseSchema,
  ReportListQuerySchema,
  ReportListResponseSchema,
  ReportManagerBoardResponseSchema,
  EnsureReportShareResponseSchema,
  PublishReportChatRequestSchema,
  PublishReportChatResponseSchema,
  ReportShareRequestSchema,
  ReportShareResponseSchema,
  ReportViewQuerySchema,
  ReportViewResponseSchema,
  SetIconRequestSchema,
  SocialDirectoryQuerySchema,
  SocialDirectoryResponseSchema,
  SocialRelationUpdateRequestSchema,
  SocialRelationsResponseSchema,
} from '@js/shared';
import { createRepositories } from '../db/repositories.js';
import { authenticateToken, extractBearerToken, getAuth, requireAuth } from '../lib/auth.js';
import { parseInput } from '../lib/errors.js';
import { ensureWave7ReportCardSchema } from '../db/wave7-report-card.schema.js';
import {
  ensureReportShareLink,
  getReportManagerBoard,
  publishReportToChat,
} from '../services/wave7-report-mgr.js';
import {
  acceptDuel,
  cancelDuel,
  cancelPresetDuel,
  compareCombatPower,
  getCombatPowerBreakdown,
  getDuelPermission,
  getHeroStatues,
  getIcons,
  getSocialDirectory,
  getSocialRelations,
  inviteDuel,
  listDuels,
  listPresetDuels,
  listReports,
  loadWp15SocialSeed,
  placePresetFormation,
  registerPresetDuel,
  replyDuel,
  repostDuel,
  rollPresetDuel,
  selectPresetGenerals,
  setDuelPermission,
  setPlayerIcon,
  setReportFavorite,
  setSocialRelation,
  shareReport,
  viewReport,
  worshipHeroStatue,
} from '../services/wp15-social.js';

const IdParamsSchema = z.object({ id: z.string().min(1).max(96) }).strict();

function notifyDuel(
  app: FastifyInstance,
  playerIds: readonly string[],
  payload: Record<string, unknown>,
): void {
  for (const playerId of new Set(playerIds)) {
    try {
      app.wsHub.sendToPlayer(playerId, 'notifications', 'wp15:duel:update', payload);
    } catch {
      // 实时通知是尽力而为；状态始终以 REST/数据库为权威。
    }
  }
}

function notifyPreset(
  app: FastifyInstance,
  playerIds: readonly (string | null)[],
  payload: Record<string, unknown>,
): void {
  for (const playerId of new Set(playerIds.filter((id): id is string => id !== null))) {
    try {
      app.wsHub.sendToPlayer(playerId, 'notifications', 'wp15:preset:update', payload);
    } catch {
      // 同上：推送失败不影响权威状态。
    }
  }
}

export const wp15SocialRoutes: FastifyPluginAsync = async (app) => {
  const ctx = app.context;
  const seedConfig = await loadWp15SocialSeed(ctx.tables.dir);
  const authOnly = requireAuth(ctx);

  /* ------------------------------ 设置 / 权限 / 头像 ----------------------- */

  app.get('/player/duel-permission', { preHandler: authOnly }, async (request) => {
    const auth = getAuth(request);
    const now = ctx.now();
    const response = await getDuelPermission(createRepositories(ctx.db.db), auth.playerId, now);
    return DuelPermissionResponseSchema.parse(response);
  });

  app.put('/player/duel-permission', { preHandler: authOnly }, async (request) => {
    const auth = getAuth(request);
    const body = parseInput(DuelPermissionUpdateRequestSchema, request.body ?? {});
    const now = ctx.now();
    const response = await ctx.db.withTransaction(async (tx) => {
      const repos = createRepositories(tx);
      return setDuelPermission(repos, auth.playerId, body.permission, now);
    });
    return DuelPermissionResponseSchema.parse(response);
  });

  app.get('/icons', { preHandler: authOnly }, async (request) => {
    const auth = getAuth(request);
    const now = ctx.now();
    const response = await getIcons(createRepositories(ctx.db.db), seedConfig, auth.playerId, now);
    return IconsResponseSchema.parse(response);
  });

  app.post('/player/icon', { preHandler: authOnly }, async (request) => {
    const auth = getAuth(request);
    const body = parseInput(SetIconRequestSchema, request.body ?? {});
    const now = ctx.now();
    const response = await ctx.db.withTransaction(async (tx) => {
      const repos = createRepositories(tx);
      return setPlayerIcon(repos, seedConfig, auth.playerId, body, now);
    });
    return IconsResponseSchema.parse(response);
  });

  app.get('/player/social-relations', { preHandler: authOnly }, async (request) => {
    const auth = getAuth(request);
    const now = ctx.now();
    const response = await ctx.db.withTransaction(async (tx) => {
      const repos = createRepositories(tx);
      return getSocialRelations(repos, auth.playerId, now);
    });
    return SocialRelationsResponseSchema.parse(response);
  });

  app.put('/player/social-relations', { preHandler: authOnly }, async (request) => {
    const auth = getAuth(request);
    const body = parseInput(SocialRelationUpdateRequestSchema, request.body ?? {});
    const now = ctx.now();
    const response = await ctx.db.withTransaction(async (tx) => {
      const repos = createRepositories(tx);
      return setSocialRelation(repos, auth.playerId, body, now);
    });
    return SocialRelationsResponseSchema.parse(response);
  });

  app.get('/player/social-directory', { preHandler: authOnly }, async (request) => {
    const auth = getAuth(request);
    const query = parseInput(SocialDirectoryQuerySchema, request.query ?? {});
    const response = await getSocialDirectory(
      createRepositories(ctx.db.db),
      auth.playerId,
      query.query,
    );
    return SocialDirectoryResponseSchema.parse(response);
  });

  /* ------------------------------ 好友切磋 -------------------------------- */

  app.get('/duels', { preHandler: authOnly }, async (request) => {
    const auth = getAuth(request);
    const now = ctx.now();
    const response = await listDuels(createRepositories(ctx.db.db), auth.playerId, now);
    return DuelListResponseSchema.parse(response);
  });

  app.post('/duels/invite', { preHandler: authOnly }, async (request) => {
    const auth = getAuth(request);
    const body = parseInput(DuelInviteRequestSchema, request.body ?? {});
    const now = ctx.now();
    const response = await ctx.db.withTransaction(async (tx) => {
      const repos = createRepositories(tx);
      return inviteDuel(repos, ctx.tables, seedConfig, auth.playerId, body, now);
    });
    notifyDuel(app, [response.duel.challenger.id, response.duel.target.id], {
      duelId: response.duel.id,
      status: response.duel.status,
    });
    return DuelMutationResponseSchema.parse(response);
  });

  app.post('/duels/:id/accept', { preHandler: authOnly }, async (request) => {
    const auth = getAuth(request);
    const params = parseInput(IdParamsSchema, request.params);
    const body = parseInput(DuelAcceptRequestSchema, request.body ?? {});
    const now = ctx.now();
    const response = await ctx.db.withTransaction(async (tx) => {
      const repos = createRepositories(tx);
      return acceptDuel(repos, ctx.tables, auth.playerId, params.id, body, now);
    });
    notifyDuel(app, [response.duel.challenger.id, response.duel.target.id], {
      duelId: response.duel.id,
      status: response.duel.status,
    });
    return DuelMutationResponseSchema.parse(response);
  });

  app.post('/duels/:id/cancel', { preHandler: authOnly }, async (request) => {
    const auth = getAuth(request);
    const params = parseInput(IdParamsSchema, request.params);
    parseInput(DuelSimpleActionRequestSchema, request.body ?? {});
    const now = ctx.now();
    const response = await ctx.db.withTransaction(async (tx) => {
      const repos = createRepositories(tx);
      return cancelDuel(repos, auth.playerId, params.id, now);
    });
    notifyDuel(app, [response.duel.challenger.id, response.duel.target.id], {
      duelId: response.duel.id,
      status: response.duel.status,
    });
    return DuelMutationResponseSchema.parse(response);
  });

  app.post('/duels/:id/reply', { preHandler: authOnly }, async (request) => {
    const auth = getAuth(request);
    const params = parseInput(IdParamsSchema, request.params);
    const body = parseInput(DuelReplyRequestSchema, request.body ?? {});
    const now = ctx.now();
    const response = await ctx.db.withTransaction(async (tx) => {
      const repos = createRepositories(tx);
      return replyDuel(
        repos,
        ctx.tables,
        auth.playerId,
        params.id,
        body,
        now,
        ctx.nextSeed,
      );
    });
    notifyDuel(app, [response.duel.challenger.id, response.duel.target.id], {
      duelId: response.duel.id,
      status: response.duel.status,
    });
    return DuelMutationResponseSchema.parse(response);
  });

  app.post('/duels/:id/repost', { preHandler: authOnly }, async (request) => {
    const auth = getAuth(request);
    const params = parseInput(IdParamsSchema, request.params);
    parseInput(DuelSimpleActionRequestSchema, request.body ?? {});
    const now = ctx.now();
    const response = await ctx.db.withTransaction(async (tx) => {
      const repos = createRepositories(tx);
      return repostDuel(repos, auth.playerId, params.id, now);
    });
    notifyDuel(app, [response.duel.target.id], {
      duelId: response.duel.id,
      status: response.duel.status,
      repostCount: response.duel.repostCount,
    });
    return DuelMutationResponseSchema.parse(response);
  });

  /* ------------------------------ 预设对决 -------------------------------- */

  app.get('/preset-duels', { preHandler: authOnly }, async (request) => {
    const auth = getAuth(request);
    const now = ctx.now();
    const response = await listPresetDuels(createRepositories(ctx.db.db), ctx.tables, seedConfig, auth.playerId, now);
    return PresetDuelListResponseSchema.parse(response);
  });

  app.post('/preset-duels/register', { preHandler: authOnly }, async (request) => {
    const auth = getAuth(request);
    const body = parseInput(PresetDuelRegisterRequestSchema, request.body ?? {});
    const now = ctx.now();
    const response = await ctx.db.withTransaction(async (tx) => {
      const repos = createRepositories(tx);
      return registerPresetDuel(repos, ctx.tables, seedConfig, auth.playerId, body, now);
    });
    notifyPreset(app, [response.match.host.id, response.match.guest?.id ?? null], {
      matchId: response.match.id,
      status: response.match.status,
    });
    return PresetDuelMutationResponseSchema.parse(response);
  });

  app.post('/preset-duels/:id/select', { preHandler: authOnly }, async (request) => {
    const auth = getAuth(request);
    const params = parseInput(IdParamsSchema, request.params);
    const body = parseInput(PresetDuelSelectRequestSchema, request.body ?? {});
    const now = ctx.now();
    const response = await ctx.db.withTransaction(async (tx) => {
      const repos = createRepositories(tx);
      return selectPresetGenerals(
        repos,
        ctx.tables,
        seedConfig,
        auth.playerId,
        params.id,
        body,
        now,
        ctx.nextSeed,
      );
    });
    notifyPreset(app, [response.match.host.id, response.match.guest?.id ?? null], {
      matchId: response.match.id,
      status: response.match.status,
    });
    return PresetDuelMutationResponseSchema.parse(response);
  });

  app.post('/preset-duels/:id/roll', { preHandler: authOnly }, async (request) => {
    const auth = getAuth(request);
    const params = parseInput(IdParamsSchema, request.params);
    parseInput(PresetDuelSimpleActionRequestSchema, request.body ?? {});
    const now = ctx.now();
    const response = await ctx.db.withTransaction(async (tx) => {
      const repos = createRepositories(tx);
      return rollPresetDuel(repos, auth.playerId, params.id, now, ctx.nextSeed);
    });
    notifyPreset(app, [response.match.host.id, response.match.guest?.id ?? null], {
      matchId: response.match.id,
      status: response.match.status,
      firstMover: response.match.firstMover,
    });
    return PresetDuelMutationResponseSchema.parse(response);
  });

  app.post('/preset-duels/:id/formation', { preHandler: authOnly }, async (request) => {
    const auth = getAuth(request);
    const params = parseInput(IdParamsSchema, request.params);
    const body = parseInput(PresetDuelFormationRequestSchema, request.body ?? {});
    const now = ctx.now();
    const response = await ctx.db.withTransaction(async (tx) => {
      const repos = createRepositories(tx);
      return placePresetFormation(
        repos,
        ctx.tables,
        seedConfig,
        auth.playerId,
        params.id,
        body.formation,
        now,
      );
    });
    notifyPreset(app, [response.match.host.id, response.match.guest?.id ?? null], {
      matchId: response.match.id,
      status: response.match.status,
    });
    return PresetDuelMutationResponseSchema.parse(response);
  });

  app.post('/preset-duels/:id/cancel', { preHandler: authOnly }, async (request) => {
    const auth = getAuth(request);
    const params = parseInput(IdParamsSchema, request.params);
    parseInput(PresetDuelSimpleActionRequestSchema, request.body ?? {});
    const now = ctx.now();
    const response = await ctx.db.withTransaction(async (tx) => {
      const repos = createRepositories(tx);
      return cancelPresetDuel(repos, auth.playerId, params.id, now);
    });
    notifyPreset(app, [response.match.host.id, response.match.guest?.id ?? null], {
      matchId: response.match.id,
      status: response.match.status,
    });
    return PresetDuelMutationResponseSchema.parse(response);
  });

  /* ------------------------------ 英雄雕像膜拜 ----------------------------- */

  app.get('/hero-statues', { preHandler: authOnly }, async (request) => {
    const auth = getAuth(request);
    const now = ctx.now();
    const response = await getHeroStatues(
      createRepositories(ctx.db.db),
      seedConfig,
      auth.playerId,
      now,
    );
    return HeroStatuesResponseSchema.parse(response);
  });

  app.post('/hero-statues/:id/worship', { preHandler: authOnly }, async (request) => {
    const auth = getAuth(request);
    const params = parseInput(IdParamsSchema, request.params);
    const body = parseInput(HeroStatueWorshipRequestSchema, request.body ?? {});
    const now = ctx.now();
    const response = await ctx.db.withTransaction(async (tx) => {
      const repos = createRepositories(tx);
      return worshipHeroStatue(
        repos,
        ctx.tables,
        seedConfig,
        auth.playerId,
        params.id,
        body.requestId,
        now,
      );
    });
    return HeroStatueWorshipResponseSchema.parse(response);
  });

  /* ------------------------------ 战力构成 / 对比 -------------------------- */

  app.get('/player/combat-power-breakdown', { preHandler: authOnly }, async (request) => {
    const auth = getAuth(request);
    const now = ctx.now();
    const response = await getCombatPowerBreakdown(createRepositories(ctx.db.db), ctx.tables, seedConfig, auth.playerId, now);
    return CombatPowerBreakdownResponseSchema.parse(response);
  });

  app.post('/player/combat-power-compare', { preHandler: authOnly }, async (request) => {
    const auth = getAuth(request);
    const body = parseInput(CombatPowerCompareRequestSchema, request.body ?? {});
    const now = ctx.now();
    const response = await ctx.db.withTransaction(async (tx) => {
      const repos = createRepositories(tx);
      return compareCombatPower(
        repos,
        ctx.tables,
        seedConfig,
        auth.playerId,
        body.targetPlayerId,
        now,
      );
    });
    return CombatPowerCompareResponseSchema.parse(response);
  });

  /* ------------------------------ 战报收藏 / 分享 -------------------------- */

  app.get('/reports', { preHandler: authOnly }, async (request) => {
    const auth = getAuth(request);
    const query = parseInput(ReportListQuerySchema, request.query ?? {});
    const now = ctx.now();
    const repos = createRepositories(ctx.db.db);
    const response = await listReports(repos, auth.playerId, query.scope, now);
    return ReportListResponseSchema.parse(response);
  });

  app.post('/reports/:id/favorite', { preHandler: authOnly }, async (request) => {
    const auth = getAuth(request);
    const params = parseInput(IdParamsSchema, request.params);
    const body = parseInput(ReportFavoriteRequestSchema, request.body ?? {});
    const now = ctx.now();
    const response = await ctx.db.withTransaction(async (tx) => {
      const repos = createRepositories(tx);
      return setReportFavorite(repos, auth.playerId, params.id, body.favorite, now);
    });
    return ReportFavoriteResponseSchema.parse(response);
  });

  app.delete('/reports/:id/favorite', { preHandler: authOnly }, async (request) => {
    const auth = getAuth(request);
    const params = parseInput(IdParamsSchema, request.params);
    const now = ctx.now();
    const response = await ctx.db.withTransaction(async (tx) => {
      const repos = createRepositories(tx);
      return setReportFavorite(repos, auth.playerId, params.id, false, now);
    });
    return ReportFavoriteResponseSchema.parse(response);
  });

  app.post('/reports/:id/share', { preHandler: authOnly }, async (request) => {
    const auth = getAuth(request);
    const params = parseInput(IdParamsSchema, request.params);
    const body = parseInput(ReportShareRequestSchema, request.body ?? {});
    const now = ctx.now();
    const response = await ctx.db.withTransaction(async (tx) => {
      const repos = createRepositories(tx);
      return shareReport(repos, auth.playerId, params.id, body, now);
    });
    return ReportShareResponseSchema.parse(response);
  });

  app.get('/reports/manager', { preHandler: authOnly }, async (request) => {
    const auth = getAuth(request);
    await ensureWave7ReportCardSchema(ctx.db);
    const now = ctx.now();
    const repos = createRepositories(ctx.db.db);
    const response = await getReportManagerBoard(repos, auth.playerId, now);
    return ReportManagerBoardResponseSchema.parse(response);
  });

  app.post('/reports/:id/ensure-share', { preHandler: authOnly }, async (request) => {
    const auth = getAuth(request);
    const params = parseInput(IdParamsSchema, request.params);
    const now = ctx.now();
    const response = await ctx.db.withTransaction(async (tx) => {
      const repos = createRepositories(tx);
      return ensureReportShareLink(repos, auth.playerId, params.id, now);
    });
    return EnsureReportShareResponseSchema.parse(response);
  });

  app.post('/reports/:id/publish-chat', { preHandler: authOnly }, async (request) => {
    const auth = getAuth(request);
    const params = parseInput(IdParamsSchema, request.params);
    const body = parseInput(PublishReportChatRequestSchema, request.body ?? {});
    await ensureWave7ReportCardSchema(ctx.db);
    const now = ctx.now();
    const response = await ctx.db.withTransaction(async (tx) => {
      const repos = createRepositories(tx);
      return publishReportToChat(tx, repos, ctx.tables, auth.playerId, params.id, body, now);
    });
    try {
      app.wsHub.broadcastChatMessage(response.chatMessage);
    } catch {
      // 广播失败不影响已落库的战报分享，玩家拉历史仍可看到
    }
    return PublishReportChatResponseSchema.parse(response);
  });

  app.get('/reports/:id/view', async (request) => {
    const params = parseInput(IdParamsSchema, request.params);
    const query = parseInput(ReportViewQuerySchema, request.query ?? {});
    let viewerPlayerId: string | null = null;
    const bearer = extractBearerToken(request.headers.authorization);
    if (bearer) {
      try {
        viewerPlayerId = authenticateToken(ctx, bearer).playerId;
      } catch {
        viewerPlayerId = null;
      }
    }
    const now = ctx.now();
    const repos = createRepositories(ctx.db.db);
    const response = await viewReport(repos, params.id, viewerPlayerId, query.token, now);
    return ReportViewResponseSchema.parse(response);
  });
};
