/**
 * 阶段 7 Wave 7D · 57/58 团队争霸积分与通用商店客户端 REST API。
 * ref: PHASE-7-TASK-LIST.md T7-D2 §9（行 3614-3633）
 */
import {
  SimpleShopBuyResponseSchema,
  SimpleShopListResponseSchema,
  Wave7TeamfightClaimSeasonResponseSchema,
  Wave7TeamfightPointsStateResponseSchema,
  type SimpleShopBuyRequest,
  type SimpleShopBuyResponse,
  type SimpleShopListResponse,
  type Wave7TeamfightClaimSeasonResponse,
  type Wave7TeamfightPointsStateResponse,
} from '@js/shared';
import { apiRequest } from './http';

export const wave7TeamfightShopApi = {
  pointsState: (): Promise<Wave7TeamfightPointsStateResponse> =>
    apiRequest('/teamfight/points/state', {
      method: 'GET',
      schema: Wave7TeamfightPointsStateResponseSchema,
    }),

  claimSeason: (
    requestId: string,
    seasonKey?: string,
  ): Promise<Wave7TeamfightClaimSeasonResponse> =>
    apiRequest('/teamfight/points/claim-season', {
      method: 'POST',
      body: seasonKey ? { seasonKey, requestId } : { requestId },
      schema: Wave7TeamfightClaimSeasonResponseSchema,
    }),

  listItems: (shopType: 1 | 2): Promise<SimpleShopListResponse> =>
    apiRequest(`/simple-shop/items?shopType=${shopType}`, {
      method: 'GET',
      schema: SimpleShopListResponseSchema,
    }),

  buy: (input: SimpleShopBuyRequest): Promise<SimpleShopBuyResponse> =>
    apiRequest('/simple-shop/buy', {
      method: 'POST',
      body: input,
      schema: SimpleShopBuyResponseSchema,
    }),
};
