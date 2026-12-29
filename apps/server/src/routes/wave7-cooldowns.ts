/**
 * 阶段 7 · T7-A1 01 战斗冷却路由。
 * GET  /cooldowns        当前玩家 6 类冷却概览（1..6）
 * POST /cooldowns/clear  花元宝立即清除可清冷却（requestId 幂等）
 */
import type { FastifyPluginAsync } from 'fastify';
import {
  Wave7CooldownClearRequestSchema,
  Wave7CooldownClearResponseSchema,
  Wave7CooldownListResponseSchema,
} from '@js/shared';
import { createRepositories } from '../db/repositories.js';
import { ensureWave7CooldownSchema } from '../db/wave7-cooldown.schema.js';
import { getAuth, requireAuth } from '../lib/auth.js';
import { parseInput } from '../lib/errors.js';
import {
  clearWave7CooldownByGold,
  getWave7CooldownOverview,
  loadWave7CooldownConfig,
} from '../services/wave7-cooldowns.js';

export const wave7CooldownsRoutes: FastifyPluginAsync = async (app) => {
  const ctx = app.context;
  const authOnly = requireAuth(ctx);

  app.get('/cooldowns', { preHandler: authOnly }, async (request) => {
    const auth = getAuth(request);
    await ensureWave7CooldownSchema(ctx.db);
    const cfg = await loadWave7CooldownConfig(ctx.tables.dir);
    const now = ctx.now();
    const response = await getWave7CooldownOverview(ctx.db.db, auth.playerId, cfg, now);
    return Wave7CooldownListResponseSchema.parse(response);
  });

  app.post('/cooldowns/clear', { preHandler: authOnly }, async (request) => {
    const auth = getAuth(request);
    const body = parseInput(Wave7CooldownClearRequestSchema, request.body);
    await ensureWave7CooldownSchema(ctx.db);
    const cfg = await loadWave7CooldownConfig(ctx.tables.dir);
    const now = ctx.now();
    const response = await ctx.db.withTransaction(async (tx) => {
      const repos = createRepositories(tx);
      return clearWave7CooldownByGold(tx, repos, auth.playerId, body, cfg, now);
    });
    return Wave7CooldownClearResponseSchema.parse(response);
  });
};
