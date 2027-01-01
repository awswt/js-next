import type { FastifyPluginAsync } from 'fastify';
import { HeroTreasureBuyRequestSchema } from '@js/shared';
import { z } from 'zod';
import { getAuth, requireAuth } from '../lib/auth.js';
import { requireAdminAccess } from '../lib/admin-auth.js';
import { parseInput } from '../lib/errors.js';
import { advanceHeroTreasureCraftSeason, buyHeroTreasure, getHeroTreasureState } from '../services/hero-treasure.js';

const AdvanceCraftSeasonBodySchema = z.object({
  targetCraftMatch: z.number().int().min(1).max(1000),
});

export const heroTreasureRoutes: FastifyPluginAsync = async (app) => {
  const ctx = app.context;
  const authGuard = requireAuth(ctx);
  const adminGuard = requireAdminAccess(ctx);
  app.get('/wp13/hero-treasure/state', { preHandler: authGuard }, async (request) => {
    return getHeroTreasureState(ctx, getAuth(request).playerId);
  });
  app.get('/wp13/hero-treasure', { preHandler: authGuard }, async (request) => {
    return getHeroTreasureState(ctx, getAuth(request).playerId);
  });
  app.post('/wp13/hero-treasure/buy', { preHandler: authGuard }, async (request) => {
    const body = parseInput(HeroTreasureBuyRequestSchema, request.body ?? {});
    return buyHeroTreasure(ctx, getAuth(request).playerId, body);
  });
  // M0-06：管理员/测试确定性推进跨服争霸届次（X-Admin-Key 鉴权，fail-closed）
  app.post('/admin/wp13/craft-season/advance', { preHandler: adminGuard }, async (request) => {
    const body = parseInput(AdvanceCraftSeasonBodySchema, request.body ?? {});
    return advanceHeroTreasureCraftSeason(ctx, body.targetCraftMatch);
  });
};
