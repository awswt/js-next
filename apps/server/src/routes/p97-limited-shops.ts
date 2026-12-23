import type { FastifyPluginAsync } from 'fastify';
import {
  P97LimitedShopBuyRequestSchema,
  type P97LimitedShopBuyResponse,
  type P97LimitedShopCatalogResponse,
} from '@js/shared';
import { getAuth } from '../lib/auth.js';
import { parseInput } from '../lib/errors.js';
import { requireAuthAndUnlock } from '../lib/gameplay-unlock.js';
import {
  buyLimitedShopItem,
  getLimitedShopCatalog,
} from '../services/p97-limited-shops.js';

export const p97LimitedShopRoutes: FastifyPluginAsync = async (app) => {
  const ctx = app.context;
  const shopGuard = requireAuthAndUnlock(ctx, 'shop');

  app.get(
    '/events/limited-shop',
    { preHandler: shopGuard },
    async (request): Promise<P97LimitedShopCatalogResponse> => {
      const auth = getAuth(request);
      return getLimitedShopCatalog(ctx, auth.playerId, ctx.now());
    },
  );

  app.post(
    '/events/limited-shop/buy',
    { preHandler: shopGuard },
    async (request): Promise<P97LimitedShopBuyResponse> => {
      const auth = getAuth(request);
      const body = parseInput(P97LimitedShopBuyRequestSchema, request.body ?? {});
      return buyLimitedShopItem(ctx, auth.playerId, body, ctx.now());
    },
  );
};
