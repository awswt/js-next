/**
 * PARITY-F01 名将试炼路由（挂载于 /api/v1/trial/*）。
 */
import type { FastifyPluginAsync } from 'fastify';
import { TrialBattleRequestSchema } from '@js/shared';
import { getAuth } from '../lib/auth.js';
import { requireAuth } from '../lib/auth.js';
import { parseInput } from '../lib/errors.js';
import {
  claimTrialChest,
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
    return trialBattle(deps(), playerId, body, ctx.nextSeed(), ctx.now());
  });

  app.post('/trial/chest', { preHandler: authGuard }, async (request) => {
    const playerId = getAuth(request).playerId;
    return claimTrialChest(deps(), playerId, ctx.nextSeed(), ctx.now());
  });

  app.post('/trial/boss-battle', { preHandler: authGuard }, async (request) => {
    const playerId = getAuth(request).playerId;
    return trialBossBattle(deps(), playerId, ctx.nextSeed(), ctx.now());
  });

  app.post('/trial/rapid', { preHandler: authGuard }, async (request) => {
    const playerId = getAuth(request).playerId;
    return trialRapid(deps(), playerId, undefined, ctx.nextSeed(), ctx.now());
  });
};
