import {
  P97ChristmasRechargeClaimResponseSchema,
  P97ChristmasShopPurchaseResponseSchema,
  P97FestivalDrawResponseSchema,
  P97FestivalTierClaimResponseSchema,
  P97FestivalsStateResponseSchema,
} from '@js/shared';
import type {
  P97ChristmasRechargeClaimRequest,
  P97ChristmasShopPurchaseRequest,
  P97FestivalDrawRequest,
  P97FestivalEventKey,
  P97FestivalStateQuery,
  P97FestivalTierClaimRequest,
} from '@js/shared';
import { apiRequest } from './http';

export const p97FestivalsApi = {
  state: (query: P97FestivalStateQuery = {}, silentError = true) => {
    const params = new URLSearchParams();
    if (query.festivalWaveId !== undefined) {
      params.set('festivalWaveId', String(query.festivalWaveId));
    }
    if (query.cnyWaveId !== undefined) {
      params.set('cnyWaveId', String(query.cnyWaveId));
    }
    if (query.christmasWaveId !== undefined) {
      params.set('christmasWaveId', String(query.christmasWaveId));
    }
    const queryString = params.toString();
    const suffix = queryString.length > 0 ? `?${queryString}` : '';
    return apiRequest(`/events/festivals/state${suffix}`, {
      schema: P97FestivalsStateResponseSchema,
      silentError,
    });
  },

  draw: (eventKey: P97FestivalEventKey, request: P97FestivalDrawRequest) =>
    apiRequest(`/events/festivals/${eventKey}/draw`, {
      method: 'POST',
      body: request,
      schema: P97FestivalDrawResponseSchema,
    }),

  claimTier: (
    eventKey: P97FestivalEventKey,
    request: P97FestivalTierClaimRequest,
  ) =>
    apiRequest(`/events/festivals/${eventKey}/tier-claim`, {
      method: 'POST',
      body: request,
      schema: P97FestivalTierClaimResponseSchema,
    }),

  purchaseShopItem: (request: P97ChristmasShopPurchaseRequest) =>
    apiRequest('/events/festivals/christmas/shop-purchase', {
      method: 'POST',
      body: request,
      schema: P97ChristmasShopPurchaseResponseSchema,
    }),

  claimRechargeChest: (request: P97ChristmasRechargeClaimRequest) =>
    apiRequest('/events/festivals/christmas/recharge-claim', {
      method: 'POST',
      body: request,
      schema: P97ChristmasRechargeClaimResponseSchema,
    }),
};
