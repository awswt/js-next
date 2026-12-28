/**
 * Wave 6A · T6A-4 神格采矿客户端权威 API 封装。
 * 所有响应均使用 @js/shared 的同一份 Zod Schema 校验，前端不参与资源结算。
 */
import {
  DivinityBattleResponseSchema,
  DivinityHarvestResponseSchema,
  DivinityStateResponseSchema,
  type DivinityBattleResponse,
  type DivinityHarvestResponse,
  type DivinityStateResponse,
} from '@js/shared';
import { apiRequest } from './http';

export const divinityApi = {
  state: (opts?: { silentError?: boolean }): Promise<DivinityStateResponse> =>
    apiRequest('/divinity/state', {
      schema: DivinityStateResponseSchema,
      silentError: opts?.silentError,
    }),

  battle: (guardSlot: number): Promise<DivinityBattleResponse> =>
    apiRequest('/divinity/battle', {
      method: 'POST',
      body: { slotIndex: guardSlot },
      schema: DivinityBattleResponseSchema,
    }),

  harvest: (harvestTimes: 1 | 2 | 3 = 1): Promise<DivinityHarvestResponse> =>
    apiRequest('/divinity/harvest', {
      method: 'POST',
      body: { harvestTimes },
      schema: DivinityHarvestResponseSchema,
    }),
};
