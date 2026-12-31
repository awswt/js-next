/**
 * PARITY-F01 名将试炼路由（挂载于 /api/v1/trial/*）。
 */
import type { FastifyPluginAsync } from 'fastify';
import {
  TrialBattleRequestSchema,
  TrialBossBattleRequestSchema,
  TrialChestRequestSchema,
  TrialRapidRequestSchema,
  TrialServerOpenClaimRequestSchema,
} from '@js/shared';
import { getAuth } from '../lib/auth.js';
import { requireAuth } from '../lib/auth.js';
import { parseInput } from '../lib/errors.js';
import {
  claimTrialChest,
  claimTrialServerOpenAward,
  getTrialCampaign,
  getTrialState,
  trialBattle,
  trialBossBattle,
  trialRapid,
} from '../services/trial.js';

export const trialRoutes: FastifyPluginAsync = async (app) => {
  const ctx = app.context;
  const authGuard = requireAuth(ctx);
  const deps = () => ({
    db: ctx.db,
    tables: ctx.tables,
    serverOpenTime: ctx.serverOpenTime,
  });

  app.get('/trial/state', { preHandler: authGuard }, async (request) => {
    const playerId = getAuth(request).playerId;
    return getTrialState(deps(), playerId, ctx.now());
  });

  app.get('/trial/campaigns/:campaignId/categories/:categoryId', { preHandler: authGuard }, async (request) => {
    const playerId = getAuth(request).playerId;
    const params = request.params as { campaignId: string; categoryId: string };
    const campaignId = Number(params.campaignId);
    const categoryId = Number(params.categoryId);
    if (!Number.isInteger(campaignId) || campaignId <= 0 || !Number.isInteger(categoryId) || categoryId < 0) {
      throw parseInput(TrialBattleRequestSchema, { campaignId, categoryId, idtroop: 0 });
    }
    return getTrialCampaign(deps(), playerId, campaignId, categoryId, ctx.now());
  });

  app.post('/trial/battle', { preHandler: authGuard }, async (request) => {
    const playerId = getAuth(request).playerId;
    const body = parseInput(TrialBattleRequestSchema, request.body ?? {});
    return trialBattle(deps(), playerId, body, ctx.nextSeed(), ctx.now(), body.requestId);
  });

  app.post('/trial/chest', { preHandler: authGuard }, async (request) => {
    const playerId = getAuth(request).playerId;
    const body = parseInput(TrialChestRequestSchema, request.body ?? {});
    return claimTrialChest(deps(), playerId, ctx.nextSeed(), ctx.now(), body.requestId);
  });

  app.post('/trial/boss-battle', { preHandler: authGuard }, async (request) => {
    const playerId = getAuth(request).playerId;
    const body = parseInput(TrialBossBattleRequestSchema, request.body ?? {});
    return trialBossBattle(deps(), playerId, ctx.nextSeed(), ctx.now(), body.requestId);
  });

  app.post('/trial/rapid', { preHandler: authGuard }, async (request) => {
    const playerId = getAuth(request).playerId;
    const body = parseInput(TrialRapidRequestSchema, request.body ?? {});
    return trialRapid(deps(), playerId, undefined, ctx.nextSeed(), ctx.now(), body.requestId);
  });

  app.post('/trial/server-open/claim', { preHandler: authGuard }, async (request) => {
    const playerId = getAuth(request).playerId;
    const body = parseInput(TrialServerOpenClaimRequestSchema, request.body ?? {});
    return claimTrialServerOpenAward(deps(), playerId, ctx.now(), body.requestId);
  });
};
