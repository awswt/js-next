/**
 * Phase 10 WP30 · 内置横屏玩家商城路由（挂载于 /api/v1/mall/*）。
 */
import type { FastifyPluginAsync } from 'fastify';
import {
  MallBuyRequestSchema,
  MallCrownApplyRequestSchema,
  MallEggDrawRequestSchema,
  MallPrivilegeActionRequestSchema,
} from '@js/shared';
import { getAuth, requireAuth } from '../lib/auth.js';
import { parseInput } from '../lib/errors.js';
import {
  activatePrivilegeCard,
  buyMallGood,
  claimPrivilegeCardDaily,
  drawEgg,
  getEggState,
  getMallLedger,
  getMallOverview,
  listMyCrownApplications,
  submitCrownApplication,
} from '../services/p10-player-mall.js';

export const p10PlayerMallRoutes: FastifyPluginAsync = async (app) => {
  const ctx = app.context;
  const authGuard = requireAuth(ctx);

  app.get('/mall/overview', { preHandler: authGuard }, async (request) => {
    const auth = getAuth(request);
    return getMallOverview(ctx, auth.playerId, ctx.now());
  });

  app.post('/mall/buy', { preHandler: authGuard }, async (request) => {
    const auth = getAuth(request);
    const body = parseInput(MallBuyRequestSchema, request.body ?? {});
    return buyMallGood(ctx, auth.playerId, body, ctx.now());
  });

  app.post('/mall/privilege/activate', { preHandler: authGuard }, async (request) => {
    const auth = getAuth(request);
    const body = parseInput(MallPrivilegeActionRequestSchema, request.body ?? {});
    return activatePrivilegeCard(ctx, auth.playerId, body, ctx.now());
  });

  app.post('/mall/privilege/claim', { preHandler: authGuard }, async (request) => {
    const auth = getAuth(request);
    const body = parseInput(MallPrivilegeActionRequestSchema, request.body ?? {});
    return claimPrivilegeCardDaily(ctx, auth.playerId, body, ctx.now());
  });

  app.get('/mall/egg/state', { preHandler: authGuard }, async (request) => {
    const auth = getAuth(request);
    return getEggState(ctx, auth.playerId);
  });

  app.post('/mall/egg/draw', { preHandler: authGuard }, async (request) => {
    const auth = getAuth(request);
    const body = parseInput(MallEggDrawRequestSchema, request.body ?? {});
    return drawEgg(ctx, auth.playerId, body, ctx.now(), (playerName, label) => {
      app.wsHub.broadcast('notifications', 'mall_egg_grand_prize', {
        playerName,
        label,
        serverTime: ctx.now(),
      });
    });
  });

  app.get('/mall/ledger', { preHandler: authGuard }, async (request) => {
    const auth = getAuth(request);
    return getMallLedger(ctx, auth.playerId);
  });

  app.get('/mall/crown/mine', { preHandler: authGuard }, async (request) => {
    const auth = getAuth(request);
    const items = await listMyCrownApplications(ctx, auth.playerId);
    return { items };
  });

  app.post('/mall/crown/apply', { preHandler: authGuard }, async (request, reply) => {
    const auth = getAuth(request);
    const body = parseInput(MallCrownApplyRequestSchema, request.body ?? {});
    const application = await submitCrownApplication(ctx, auth.playerId, body, ctx.now());
    return reply.code(201).send({ application });
  });
};
