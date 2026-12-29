/**
 * Wave 7E-1 · T7-E72 点将台路由。
 * GET /api/v1/dianjiangtai/summary（需登录）。
 */
import type { FastifyPluginAsync } from 'fastify';
import { getAuth, requireAuth } from '../lib/auth.js';
import { getDianjiangtaiSummary } from '../services/dianjiangtai.js';

export const wave7DianjiangtaiRoutes: FastifyPluginAsync = async (app) => {
  const ctx = app.context;
  const guard = requireAuth(ctx);
  app.get('/dianjiangtai/summary', { preHandler: guard }, async (request) => {
    return getDianjiangtaiSummary(ctx, getAuth(request).playerId);
  });
};
