/**
 * Wave 6A · T6A-1 主线自动征战托管路由（挂载于 `/api/v1/campaign/auto/*`）。
 */
import type { FastifyPluginAsync } from 'fastify';
import {
  CampaignAutoFinishRequestSchema,
  CampaignAutoRefreshRequestSchema,
  CampaignAutoStartRequestSchema,
  CampaignAutoStopRequestSchema,
} from '@js/shared';
import { ensureWave6aGrowthSchema } from '../db/wave6a-growth.schema.js';
import { getAuth } from '../lib/auth.js';
import { parseInput } from '../lib/errors.js';
import { requireAuthAndUnlock } from '../lib/gameplay-unlock.js';
import {
  finishCampaignAuto,
  getCampaignAutoState,
  refreshCampaignAuto,
  startCampaignAuto,
  stopCampaignAuto,
} from '../services/campaign-auto.js';

export const wave6aCampaignAutoRoutes: FastifyPluginAsync = async (app) => {
  const ctx = app.context;
  const guard = requireAuthAndUnlock(ctx, 'campaign');

  app.get('/campaign/auto/state', { preHandler: guard }, async (request) => {
    await ensureWave6aGrowthSchema(ctx.db);
    const playerId = getAuth(request).playerId;
    return getCampaignAutoState({ db: ctx.db, tables: ctx.tables }, playerId, ctx.now());
  });

  app.post('/campaign/auto/start', { preHandler: guard }, async (request) => {
    await ensureWave6aGrowthSchema(ctx.db);
    const playerId = getAuth(request).playerId;
    const input = parseInput(CampaignAutoStartRequestSchema, request.body ?? {});
    return startCampaignAuto({ db: ctx.db, tables: ctx.tables }, playerId, input, ctx.now());
  });

  app.post('/campaign/auto/stop', { preHandler: guard }, async (request) => {
    await ensureWave6aGrowthSchema(ctx.db);
    const playerId = getAuth(request).playerId;
    const input = parseInput(CampaignAutoStopRequestSchema, request.body ?? {});
    return stopCampaignAuto({ db: ctx.db, tables: ctx.tables }, playerId, input.stageId, ctx.now());
  });

  app.post('/campaign/auto/finish', { preHandler: guard }, async (request) => {
    await ensureWave6aGrowthSchema(ctx.db);
    const playerId = getAuth(request).playerId;
    const input = parseInput(CampaignAutoFinishRequestSchema, request.body ?? {});
    return finishCampaignAuto({ db: ctx.db, tables: ctx.tables }, playerId, input.stageId, ctx.now());
  });

  app.post('/campaign/auto/refresh', { preHandler: guard }, async (request) => {
    await ensureWave6aGrowthSchema(ctx.db);
    const playerId = getAuth(request).playerId;
    const input = parseInput(CampaignAutoRefreshRequestSchema, request.body ?? {});
    return refreshCampaignAuto({ db: ctx.db, tables: ctx.tables }, playerId, input.stageId, ctx.now());
  });
};
