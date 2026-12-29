/**
 * Wave 6C · T6C-8 高级招募任务线路由。
 */
import type { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import { PremiumQuestActionRequestSchema, PremiumQuestLineIdSchema } from '@js/shared';
import { getAuth, requireAuth } from '../lib/auth.js';
import { parseInput } from '../lib/errors.js';
import { ensureWave6cGuildCitySchema } from '../db/wave6c-guild-city.schema.js';
import {
  advancePremiumQuest,
  claimPremiumPurple,
  getPremiumQuestState,
  payPremiumQuestWithGold,
} from '../services/wave6c-premium-quests.js';

const LineParamsSchema = z.object({ line: PremiumQuestLineIdSchema });

export const wave6cPremiumQuestsRoutes: FastifyPluginAsync = async (app) => {
  const ctx = app.context;
  const guard = requireAuth(ctx);

  app.get('/premium-quests/state', { preHandler: guard }, async (request) => {
    await ensureWave6cGuildCitySchema(ctx.db);
    return getPremiumQuestState(ctx, getAuth(request).playerId);
  });

  app.post('/premium-quests/:line/advance', { preHandler: guard }, async (request) => {
    await ensureWave6cGuildCitySchema(ctx.db);
    const params = parseInput(LineParamsSchema, request.params);
    parseInput(PremiumQuestActionRequestSchema, request.body ?? {});
    return advancePremiumQuest(ctx, getAuth(request).playerId, params.line);
  });

  app.post('/premium-quests/:line/gold', { preHandler: guard }, async (request) => {
    await ensureWave6cGuildCitySchema(ctx.db);
    const params = parseInput(LineParamsSchema, request.params);
    parseInput(PremiumQuestActionRequestSchema, request.body ?? {});
    return payPremiumQuestWithGold(ctx, getAuth(request).playerId, params.line);
  });

  app.post('/premium-quests/:line/claim', { preHandler: guard }, async (request) => {
    await ensureWave6cGuildCitySchema(ctx.db);
    const params = parseInput(LineParamsSchema, request.params);
    parseInput(PremiumQuestActionRequestSchema, request.body ?? {});
    return claimPremiumPurple(ctx, getAuth(request).playerId, params.line);
  });
};
