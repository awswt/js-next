/**
 * Phase 9.5 WP7 客户端 REST 接口：商店 / 神秘商店 / 兑换 / 回购 / 招财 / 战魂兑换 /
 * 天神赐宝 / 仓库扩容 / VIP 权益投影。
 *
 * 所有响应均经 @js/shared Zod 校验；价格、扣费与发奖由权威服务端事务计算，前端仅提交意图。
 */
import {
  Wp7BuyResponseSchema,
  Wp7BuybackListResponseSchema,
  Wp7BuybackResponseSchema,
  Wp7DepotExpandResponseSchema,
  Wp7DepotStateResponseSchema,
  Wp7GodCollectResponseSchema,
  Wp7GodCollectStateResponseSchema,
  Wp7PracticeExchangeCatalogResponseSchema,
  Wp7PracticeExchangeResponseSchema,
  Wp7ShopActionResponseSchema,
  Wp7ShopCatalogResponseSchema,
  Wp7VipPrivilegesResponseSchema,
  Wp7WealthExchangeResponseSchema,
  Wp7WealthExchangeStateSchema,
  type Wp7BuyResponse,
  type Wp7BuybackListResponse,
  type Wp7BuybackResponse,
  type Wp7DepotExpandResponse,
  type Wp7DepotStateResponse,
  type Wp7GodCollectResponse,
  type Wp7GodCollectStateResponse,
  type Wp7PracticeExchangeCatalogResponse,
  type Wp7PracticeExchangeMode,
  type Wp7PracticeExchangeResponse,
  type Wp7ShopActionResponse,
  type Wp7ShopCatalogResponse,
  type Wp7ShopType,
  type Wp7VipPrivilegesResponse,
  type Wp7WealthExchangeResponse,
  type Wp7WealthExchangeState,
} from '@js/shared';
import { apiRequest } from './http';

let requestSequence = 0;

/** 生成满足 API 最短长度（>=8）的幂等请求键；优先使用 crypto.randomUUID。 */
export function makeRequestId(prefix = 'wp7'): string {
  try {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
      return `${prefix}-${crypto.randomUUID()}`;
    }
  } catch {
    // 降级为时间戳 + 序号
  }
  requestSequence += 1;
  return `${prefix}-${Date.now().toString(36)}-${requestSequence.toString(36)}-${Math.floor(Math.random() * 1e9).toString(36)}`;
}

export const wp7ShopApi = {
  catalog: (shopType: Wp7ShopType): Promise<Wp7ShopCatalogResponse> =>
    apiRequest(`/shop/${shopType}`, { schema: Wp7ShopCatalogResponseSchema }),

  buy: (
    shopType: Wp7ShopType,
    body: {
      offerId: string;
      quantity?: number;
      optionIndex?: number;
      auto?: boolean;
      requestId?: string;
    },
  ): Promise<Wp7BuyResponse> =>
    apiRequest(`/shop/${shopType}/buy`, {
      method: 'POST',
      body: { ...body, requestId: body.requestId ?? makeRequestId('shop') },
      schema: Wp7BuyResponseSchema,
    }),

  refreshMystery: (requestId = makeRequestId('mystery-refresh')): Promise<Wp7ShopActionResponse> =>
    apiRequest('/shop/mystery/refresh', {
      method: 'POST',
      body: { requestId },
      schema: Wp7ShopActionResponseSchema,
    }),

  activateSpecialDay: (
    requestId = makeRequestId('mystery-special'),
    dayOffset?: number,
  ): Promise<Wp7ShopActionResponse> =>
    apiRequest('/shop/mystery/special-day', {
      method: 'POST',
      body: dayOffset === undefined ? { requestId } : { requestId, dayOffset },
      schema: Wp7ShopActionResponseSchema,
    }),

  buybackList: (): Promise<Wp7BuybackListResponse> =>
    apiRequest('/shop/back', { schema: Wp7BuybackListResponseSchema }),

  buybackBuy: (buybackId: string, requestId = makeRequestId('buyback')): Promise<Wp7BuybackResponse> =>
    apiRequest('/shop/back', {
      method: 'POST',
      body: { buybackId, requestId },
      schema: Wp7BuybackResponseSchema,
    }),

  wealthState: (): Promise<Wp7WealthExchangeState> =>
    apiRequest('/exchange/wealth', { schema: Wp7WealthExchangeStateSchema }),

  wealthExchange: (requestId = makeRequestId('wealth')): Promise<Wp7WealthExchangeResponse> =>
    apiRequest('/exchange/wealth', {
      method: 'POST',
      body: { requestId },
      schema: Wp7WealthExchangeResponseSchema,
    }),

  practiceCatalog: (): Promise<Wp7PracticeExchangeCatalogResponse> =>
    apiRequest('/exchange/practice', { schema: Wp7PracticeExchangeCatalogResponseSchema }),

  practiceExchange: (
    mode: Wp7PracticeExchangeMode,
    requestId = makeRequestId('practice'),
  ): Promise<Wp7PracticeExchangeResponse> =>
    apiRequest('/exchange/practice', {
      method: 'POST',
      body: { mode, requestId },
      schema: Wp7PracticeExchangeResponseSchema,
    }),

  godState: (): Promise<Wp7GodCollectStateResponse> =>
    apiRequest('/god-collect', { schema: Wp7GodCollectStateResponseSchema }),

  godCollect: (requestId = makeRequestId('god')): Promise<Wp7GodCollectResponse> =>
    apiRequest('/god-collect', {
      method: 'POST',
      body: { requestId },
      schema: Wp7GodCollectResponseSchema,
    }),

  depotState: (): Promise<Wp7DepotStateResponse> =>
    apiRequest('/depot', { schema: Wp7DepotStateResponseSchema }),

  depotExpand: (requestId = makeRequestId('depot')): Promise<Wp7DepotExpandResponse> =>
    apiRequest('/depot/expand', {
      method: 'POST',
      body: { requestId },
      schema: Wp7DepotExpandResponseSchema,
    }),

  vipPrivileges: (): Promise<Wp7VipPrivilegesResponse> =>
    apiRequest('/vip/privileges', { schema: Wp7VipPrivilegesResponseSchema }),
};
