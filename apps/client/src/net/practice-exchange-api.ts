import {
  PracticeExchangeActionResponseSchema,
  PracticeExchangeStateResponseSchema,
  type PracticeExchangeActionResponse,
  type PracticeExchangeKind,
  type PracticeExchangeStateResponse,
} from '@js/shared';
import { apiRequest } from './http';

const EXCHANGE_PATH: Record<PracticeExchangeKind, string> = {
  exp: '/practice-exchange/exp',
  gold: '/practice-exchange/gold',
  copper: '/practice-exchange/copper',
};

/** Wave 6A · T6A-2 修为兑换：所有扣费/产出/暴击由服务端权威结算，前端只发意图。 */
export const practiceExchangeApi = {
  getState: (silentError = true): Promise<PracticeExchangeStateResponse> =>
    apiRequest('/practice-exchange/state', {
      schema: PracticeExchangeStateResponseSchema,
      silentError,
    }),

  exchange: (
    kind: PracticeExchangeKind,
    times = 1,
  ): Promise<PracticeExchangeActionResponse> =>
    apiRequest(EXCHANGE_PATH[kind], {
      method: 'POST',
      body: { times },
      schema: PracticeExchangeActionResponseSchema,
    }),
};
