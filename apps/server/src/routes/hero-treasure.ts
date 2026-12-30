import type { FastifyPluginAsync } from 'fastify';
import { HeroTreasureBuyRequestSchema } from '@js/shared';
import { getAuth, requireAuth } from '../lib/auth.js';
import { parseInput } from '../lib/errors.js';
import { buyHeroTreasure, getHeroTreasureState } from '../services/hero-treasure.js';

export const heroTreasureRoutes: FastifyPluginAsync = async (app) => {
  const ctx = app.context;
  const authGuard = requireAuth(ctx);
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
};
