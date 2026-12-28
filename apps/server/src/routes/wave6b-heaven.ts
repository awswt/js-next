/**
 * Wave 6B · T6B-8 天界征战 / 无限幻境（Ch.39）路由，挂载于 `/api/v1/heaven/*`：
 * - GET  /heaven/state
 * - POST /heaven/:heavenId/start
 * - POST /heaven/:heavenId/battle
 * - POST /heaven/:heavenId/reset
 */
import type { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import { Wave6bHeavenBattleRequestSchema, Wave6bHeavenResetRequestSchema } from '@js/shared';
import type { AppContext } from '../context.js';
import { ensureWave6bPveSchema } from '../db/wave6b-pve.schema.js';
import { getAuth, requireAuth } from '../lib/auth.js';
import { parseInput } from '../lib/errors.js';
import {
  battleHeavenLayer,
  getHeavenState,
  resetHeavenExpedition,
  startHeavenExpedition,
  type HeavenServiceDeps,
} from '../services/heaven-expedition.js';

const HeavenParamsSchema = z.object({
  heavenId: z.coerce.number().int().min(1).max(9999),
});

function serviceDeps(ctx: AppContext): HeavenServiceDeps {
  return { db: ctx.db, tables: ctx.tables };
}

export const wave6bHeavenRoutes: FastifyPluginAsync = async (app) => {
  const ctx = app.context;
  const auth = requireAuth(ctx);

  app.get('/heaven/state', { preHandler: auth }, async (request) => {
    await ensureWave6bPveSchema(ctx.db);
    const playerId = getAuth(request).playerId;
    return getHeavenState(serviceDeps(ctx), playerId, ctx.now());
  });

  app.post('/heaven/:heavenId/start', { preHandler: auth }, async (request) => {
    await ensureWave6bPveSchema(ctx.db);
    const playerId = getAuth(request).playerId;
    const { heavenId } = parseInput(HeavenParamsSchema, request.params);
    return startHeavenExpedition(serviceDeps(ctx), playerId, heavenId, ctx.now());
  });

  app.post('/heaven/:heavenId/battle', { preHandler: auth }, async (request) => {
    await ensureWave6bPveSchema(ctx.db);
    const playerId = getAuth(request).playerId;
    const { heavenId } = parseInput(HeavenParamsSchema, request.params);
    const input = parseInput(Wave6bHeavenBattleRequestSchema, request.body ?? {});
    return battleHeavenLayer(serviceDeps(ctx), playerId, heavenId, input, ctx.nextSeed(), ctx.now());
  });

  app.post('/heaven/:heavenId/reset', { preHandler: auth }, async (request) => {
    await ensureWave6bPveSchema(ctx.db);
    const playerId = getAuth(request).playerId;
    const { heavenId } = parseInput(HeavenParamsSchema, request.params);
    const input = parseInput(Wave6bHeavenResetRequestSchema, request.body ?? {});
    return resetHeavenExpedition(serviceDeps(ctx), playerId, heavenId, input, ctx.now());
  });
};
