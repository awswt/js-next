/** P9.7 WP17 festival / Chinese New Year / Christmas REST endpoints. */
import type { FastifyPluginAsync } from 'fastify';
import {
  P97ChristmasRechargeClaimRequestSchema,
  P97ChristmasShopPurchaseRequestSchema,
  P97FestivalDrawRequestSchema,
  P97FestivalEventParamsSchema,
  P97FestivalStateQuerySchema,
  P97FestivalTierClaimRequestSchema,
} from '@js/shared';
import { getAuth, requireAuth } from '../lib/auth.js';
import { parseInput } from '../lib/errors.js';
import {
  claimP97ChristmasRechargeChest,
  claimP97FestivalTier,
  drawP97Festival,
  getP97FestivalsState,
  purchaseP97ChristmasShopItem,
} from '../services/p97-festivals.js';

export const p97FestivalsRoutes: FastifyPluginAsync = async (app) => {
  const ctx = app.context;
  const authGuard = requireAuth(ctx);

  app.get('/events/festivals/state', { preHandler: authGuard }, async (request) => {
    const auth = getAuth(request);
    const query = parseInput(P97FestivalStateQuerySchema, request.query ?? {});
    return getP97FestivalsState(ctx, auth.playerId, query);
  });

  app.post('/events/festivals/:eventKey/draw', { preHandler: authGuard }, async (request) => {
    const auth = getAuth(request);
    const params = parseInput(P97FestivalEventParamsSchema, request.params);
    const body = parseInput(P97FestivalDrawRequestSchema, request.body ?? {});
    return drawP97Festival(ctx, auth.playerId, params.eventKey, body);
  });

  app.post(
    '/events/festivals/:eventKey/tier-claim',
    { preHandler: authGuard },
    async (request) => {
      const auth = getAuth(request);
      const params = parseInput(P97FestivalEventParamsSchema, request.params);
      const body = parseInput(P97FestivalTierClaimRequestSchema, request.body ?? {});
      return claimP97FestivalTier(ctx, auth.playerId, params.eventKey, body);
    },
  );

  app.post(
    '/events/festivals/christmas/shop-purchase',
    { preHandler: authGuard },
    async (request) => {
      const auth = getAuth(request);
      const body = parseInput(P97ChristmasShopPurchaseRequestSchema, request.body ?? {});
      return purchaseP97ChristmasShopItem(ctx, auth.playerId, body);
    },
  );

  app.post(
    '/events/festivals/christmas/recharge-claim',
    { preHandler: authGuard },
    async (request) => {
      const auth = getAuth(request);
      const body = parseInput(P97ChristmasRechargeClaimRequestSchema, request.body ?? {});
      return claimP97ChristmasRechargeChest(ctx, auth.playerId, body);
    },
  );
};
