import {
  P97LimitedShopBuyResponseSchema,
  P97LimitedShopCatalogResponseSchema,
  type P97LimitedShopBuyResponse,
  type P97LimitedShopCatalogResponse,
} from '@js/shared';
import { apiRequest } from './http';
import { makeRequestId } from './wp7-shop-api';

export const p97LimitedShopApi = {
  catalog: (): Promise<P97LimitedShopCatalogResponse> =>
    apiRequest('/events/limited-shop', {
      schema: P97LimitedShopCatalogResponseSchema,
    }),

  buy: (
    itemId: number,
    requestId = makeRequestId('limited-shop'),
  ): Promise<P97LimitedShopBuyResponse> =>
    apiRequest('/events/limited-shop/buy', {
      method: 'POST',
      body: { itemId, requestId },
      schema: P97LimitedShopBuyResponseSchema,
    }),
};
