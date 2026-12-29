/**
 * Wave 6C · T6C-5 帮派 Boss 路由。
 * GET /guild/boss/state · POST /guild/boss/challenge · /claim · /refresh
 */
import type { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import {
  GuildBossChallengeRequestSchema,
  GuildBossRefreshRequestSchema,
} from '@js/shared';
import { getAuth, requireAuth } from '../lib/auth.js';
import { parseInput } from '../lib/errors.js';
import { ensureWave6cGuildCitySchema } from '../db/wave6c-guild-city.schema.js';
import {
  challengeGuildBoss,
  claimGuildBossReward,
  getGuildBossState,
  refreshGuildBoss,
} from '../services/wave6c-guild-boss.js';

const GuildBossClaimRequestSchema = z
  .object({ campaignId: z.number().int().positive().optional() })
  .default({});

export const wave6cGuildBossRoutes: FastifyPluginAsync = async (app) => {
  const ctx = app.context;
  const guard = requireAuth(ctx);

  app.get('/guild/boss/state', { preHandler: guard }, async (request) => {
    await ensureWave6cGuildCitySchema(ctx.db);
    return getGuildBossState(ctx, getAuth(request).playerId);
  });

  app.post('/guild/boss/challenge', { preHandler: guard }, async (request) => {
    await ensureWave6cGuildCitySchema(ctx.db);
    const body = parseInput(GuildBossChallengeRequestSchema, request.body ?? {});
    return challengeGuildBoss(ctx, getAuth(request).playerId, body);
  });

  app.post('/guild/boss/claim', { preHandler: guard }, async (request) => {
    await ensureWave6cGuildCitySchema(ctx.db);
    const body = parseInput(GuildBossClaimRequestSchema, request.body ?? {});
    return claimGuildBossReward(ctx, getAuth(request).playerId, body.campaignId);
  });

  app.post('/guild/boss/refresh', { preHandler: guard }, async (request) => {
    await ensureWave6cGuildCitySchema(ctx.db);
    parseInput(GuildBossRefreshRequestSchema, request.body ?? {});
    return refreshGuildBoss(ctx, getAuth(request).playerId);
  });
};
