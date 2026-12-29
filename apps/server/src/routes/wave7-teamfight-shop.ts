/**
 * 阶段 7 Wave 7D · 57/58 REST 路由：团队争霸个人积分与通用 simple-shop。
 * ref: PHASE-7-TASK-LIST.md T7-D2 §5（行 3464-3483）与 §7（行 3591-3593）
 */
import type { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import {
  SimpleShopBuyRequestSchema,
  SimpleShopBuyResponseSchema,
  SimpleShopListResponseSchema,
  Wave7TeamfightClaimSeasonRequestSchema,
  Wave7TeamfightClaimSeasonResponseSchema,
  Wave7TeamfightPointsStateResponseSchema,
} from '@js/shared';
import { ensureWave7CompetePointsShopSchema } from '../db/wave7-compete-points-shop.schema.js';
import { createRepositories } from '../db/repositories.js';
import { getAuth, requireAuth } from '../lib/auth.js';
import { parseInput } from '../lib/errors.js';
import { buySimpleShopItem, getSimpleShopList } from '../services/wave7-simple-shop.js';
import {
  claimTeamfightSeasonReward,
  getTeamfightPointsState,
} from '../services/wave7-teamfight-points.js';

const ShopTypeQuerySchema = z.object({
  shopType: z.coerce.number().pipe(z.union([z.literal(1), z.literal(2)])),
});

export const wave7TeamfightShopRoutes: FastifyPluginAsync = async (app) => {
  const ctx = app.context;
  const authOnly = requireAuth(ctx);

  app.get('/teamfight/points/state', { preHandler: authOnly }, async (request) => {
    await ensureWave7CompetePointsShopSchema(ctx.db);
    const auth = getAuth(request);
    const response = await getTeamfightPointsState(ctx, auth.playerId);
    return Wave7TeamfightPointsStateResponseSchema.parse(response);
  });

  app.post('/teamfight/points/claim-season', { preHandler: authOnly }, async (request) => {
    await ensureWave7CompetePointsShopSchema(ctx.db);
    const auth = getAuth(request);
    const body = parseInput(Wave7TeamfightClaimSeasonRequestSchema, request.body ?? {});
    const response = await claimTeamfightSeasonReward(ctx, auth.playerId, body);
    return Wave7TeamfightClaimSeasonResponseSchema.parse(response);
  });

  app.get('/simple-shop/items', { preHandler: authOnly }, async (request) => {
    await ensureWave7CompetePointsShopSchema(ctx.db);
    const auth = getAuth(request);
    const query = parseInput(ShopTypeQuerySchema, request.query ?? {});
    const repos = createRepositories(ctx.db.db);
    const response = await getSimpleShopList(repos, auth.playerId, query.shopType, ctx.tables.dir);
    return SimpleShopListResponseSchema.parse(response);
  });

  app.post('/simple-shop/buy', { preHandler: authOnly }, async (request) => {
    await ensureWave7CompetePointsShopSchema(ctx.db);
    const auth = getAuth(request);
    const body = parseInput(SimpleShopBuyRequestSchema, request.body ?? {});
    const now = ctx.now();
    const response = await ctx.db.withTransaction(async (tx) => {
      const repos = createRepositories(tx);
      return buySimpleShopItem(tx, repos, ctx.tables, auth.playerId, body, ctx.tables.dir, now);
    });
    return SimpleShopBuyResponseSchema.parse(response);
  });
};
