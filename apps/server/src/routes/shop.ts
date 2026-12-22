/**
 * Phase 9.5 WP7 路由：多商店 / 神秘商店刷新 / 特殊日 / 回购 / 招财 / 战魂兑换 /
 * 天神赐宝 / 仓库扩容 / VIP 权益投影。
 *
 * 路由只做入参校验与鉴权解锁，全部价格计算、扣费与发奖在 services/wp7-shops.ts 事务内完成。
 */
import type { FastifyPluginAsync } from 'fastify';
import {
  Wp7BuyRequestSchema,
  Wp7BuybackRequestSchema,
  Wp7DepotExpandRequestSchema,
  Wp7GodCollectRequestSchema,
  Wp7MysteryRefreshRequestSchema,
  Wp7MysterySpecialDayRequestSchema,
  Wp7PracticeExchangeRequestSchema,
  Wp7ShopTypeSchema,
  Wp7WealthExchangeRequestSchema,
  type Wp7BuyResponse,
  type Wp7BuybackListResponse,
  type Wp7BuybackResponse,
  type Wp7DepotExpandResponse,
  type Wp7DepotStateResponse,
  type Wp7GodCollectResponse,
  type Wp7GodCollectStateResponse,
  type Wp7PracticeExchangeCatalogResponse,
  type Wp7PracticeExchangeResponse,
  type Wp7ShopActionResponse,
  type Wp7ShopCatalogResponse,
  type Wp7ShopType,
  type Wp7VipPrivilegesResponse,
  type Wp7WealthExchangeResponse,
  type Wp7WealthExchangeState,
} from '@js/shared';
import { getAuth } from '../lib/auth.js';
import { appError, parseInput } from '../lib/errors.js';
import { requireAuthAndUnlock } from '../lib/gameplay-unlock.js';
import {
  activateMysterySpecialDay,
  buyFromShop,
  buybackItem,
  collectGod,
  exchangePractice,
  exchangeWealth,
  expandDepot,
  getDepotState,
  getGodCollectState,
  getPracticeExchangeCatalog,
  getShopCatalog,
  getVipPrivileges,
  getWealthExchangeState,
  listBuyback,
  refreshMysteryShop,
} from '../services/wp7-shops.js';

function parseShopType(raw: unknown): Wp7ShopType {
  const parsed = Wp7ShopTypeSchema.safeParse(raw);
  if (!parsed.success) {
    throw appError('VALIDATION_ERROR', `无效的商店类型: ${String(raw)}`, {
      shopTypes: Wp7ShopTypeSchema.options,
    });
  }
  return parsed.data;
}

export const shopRoutes: FastifyPluginAsync = async (app) => {
  const ctx = app.context;
  const shopGuard = requireAuthAndUnlock(ctx, 'shop');

  /* ------------------------------ 商店目录 ------------------------------- */
  app.get('/shop/back', { preHandler: shopGuard }, async (request): Promise<Wp7BuybackListResponse> => {
    const auth = getAuth(request);
    return listBuyback(ctx, auth.playerId, ctx.now());
  });

  app.get('/shop/:shopType', { preHandler: shopGuard }, async (request): Promise<Wp7ShopCatalogResponse> => {
    const auth = getAuth(request);
    const params = request.params as { shopType?: string };
    const shopType = parseShopType(params.shopType);
    if (shopType === 'mystery' || shopType === 'exchange' || shopType === 'vip_daily') {
      // 全类型目录统一走 catalog
    }
    return getShopCatalog(ctx, auth.playerId, shopType, ctx.now());
  });

  app.post('/shop/:shopType/buy', { preHandler: shopGuard }, async (request): Promise<Wp7BuyResponse> => {
    const auth = getAuth(request);
    const params = request.params as { shopType?: string };
    const shopType = parseShopType(params.shopType);
    const body = parseInput(Wp7BuyRequestSchema, request.body);
    return buyFromShop(ctx, auth.playerId, shopType, body, ctx.now());
  });

  /* --------------------------- 神秘商店刷新/特殊日 ------------------------ */
  app.post('/shop/mystery/refresh', { preHandler: shopGuard }, async (request): Promise<Wp7ShopActionResponse> => {
    const auth = getAuth(request);
    const body = parseInput(Wp7MysteryRefreshRequestSchema, request.body);
    return refreshMysteryShop(ctx, auth.playerId, body, ctx.now());
  });

  app.post('/shop/mystery/special-day', { preHandler: shopGuard }, async (request): Promise<Wp7ShopActionResponse> => {
    const auth = getAuth(request);
    const body = parseInput(Wp7MysterySpecialDayRequestSchema, request.body);
    return activateMysterySpecialDay(ctx, auth.playerId, body, ctx.now());
  });

  /* -------------------------------- 回购 --------------------------------- */
  app.post('/shop/back', { preHandler: shopGuard }, async (request): Promise<Wp7BuybackResponse> => {
    const auth = getAuth(request);
    const body = parseInput(Wp7BuybackRequestSchema, request.body);
    return buybackItem(ctx, auth.playerId, body, ctx.now());
  });

  /* --------------------------- 招财 / 战魂兑换 ---------------------------- */
  app.get('/exchange/wealth', { preHandler: shopGuard }, async (request): Promise<Wp7WealthExchangeState> => {
    const auth = getAuth(request);
    return getWealthExchangeState(ctx, auth.playerId, ctx.now());
  });

  app.post('/exchange/wealth', { preHandler: shopGuard }, async (request): Promise<Wp7WealthExchangeResponse> => {
    const auth = getAuth(request);
    const body = parseInput(Wp7WealthExchangeRequestSchema, request.body);
    return exchangeWealth(ctx, auth.playerId, body.requestId, ctx.now());
  });

  app.get('/exchange/practice', { preHandler: shopGuard }, async (request): Promise<Wp7PracticeExchangeCatalogResponse> => {
    const auth = getAuth(request);
    return getPracticeExchangeCatalog(ctx, auth.playerId, ctx.now());
  });

  app.post('/exchange/practice', { preHandler: shopGuard }, async (request): Promise<Wp7PracticeExchangeResponse> => {
    const auth = getAuth(request);
    const body = parseInput(Wp7PracticeExchangeRequestSchema, request.body);
    return exchangePractice(ctx, auth.playerId, body, ctx.now());
  });

  /* ------------------------------ 天神赐宝 -------------------------------- */
  app.get('/god-collect', { preHandler: shopGuard }, async (request): Promise<Wp7GodCollectStateResponse> => {
    const auth = getAuth(request);
    return getGodCollectState(ctx, auth.playerId, ctx.now());
  });

  app.post('/god-collect', { preHandler: shopGuard }, async (request): Promise<Wp7GodCollectResponse> => {
    const auth = getAuth(request);
    const body = parseInput(Wp7GodCollectRequestSchema, request.body);
    return collectGod(ctx, auth.playerId, body, ctx.now());
  });

  /* ------------------------------ 仓库扩容 -------------------------------- */
  app.get('/depot', { preHandler: shopGuard }, async (request): Promise<Wp7DepotStateResponse> => {
    const auth = getAuth(request);
    return getDepotState(ctx, auth.playerId, ctx.now());
  });

  app.post('/depot/expand', { preHandler: shopGuard }, async (request): Promise<Wp7DepotExpandResponse> => {
    const auth = getAuth(request);
    const body = parseInput(Wp7DepotExpandRequestSchema, request.body);
    return expandDepot(ctx, auth.playerId, body.requestId, ctx.now());
  });

  /* ------------------------------ VIP 权益 -------------------------------- */
  app.get('/vip/privileges', { preHandler: shopGuard }, async (request): Promise<Wp7VipPrivilegesResponse> => {
    const auth = getAuth(request);
    return getVipPrivileges(ctx, auth.playerId, ctx.now());
  });
};
