/**
 * Wave 7E-1 · T7-E71 俱乐部团购福利会路由。
 * GET  /api/v1/club-groupon/state  福利会状态（7 类页签 + 全服/个人进度）
 * POST /api/v1/club-groupon/claim  领取单档奖励（需登录，服务端权威判定）
 */
import type { FastifyPluginAsync } from 'fastify';
import { ClubGrouponClaimRequestSchema } from '@js/shared';
import { getAuth, requireAuth } from '../lib/auth.js';
import { parseInput } from '../lib/errors.js';
import {
  claimClubGrouponAward,
  getClubGrouponState,
} from '../services/wave7-club-groupon.js';

export const wave7ClubGrouponRoutes: FastifyPluginAsync = async (app) => {
  const ctx = app.context;
  const guard = requireAuth(ctx);

  app.get('/club-groupon/state', { preHandler: guard }, async (request) => {
    return getClubGrouponState(ctx, getAuth(request).playerId);
  });

  app.post('/club-groupon/claim', { preHandler: guard }, async (request) => {
    const body = parseInput(ClubGrouponClaimRequestSchema, request.body ?? {});
    return claimClubGrouponAward(ctx, getAuth(request).playerId, body);
  });
};
