/**
 * P-01~P-04 高级招募任务线（明月 / 赵云 / 紫将里程碑）统一客户端 REST API。
 * 路径与服务端 `/api/v1/premium-quests/*` 一致，响应统一由 @js/shared 的 Zod Schema 校验。
 */
import {
  PremiumQuestActionResponseSchema,
  PremiumQuestStateResponseSchema,
  type PremiumQuestActionResponse,
  type PremiumQuestLineId,
  type PremiumQuestStateResponse,
} from '@js/shared';
import { apiRequest } from './http';

export interface PremiumQuestsApi {
  getState: () => Promise<PremiumQuestStateResponse>;
  advance: (line: PremiumQuestLineId) => Promise<PremiumQuestActionResponse>;
  gold: (line: PremiumQuestLineId) => Promise<PremiumQuestActionResponse>;
  /** 紫将里程碑统一领取（账号级，忽略 line）。 */
  claim: (line: PremiumQuestLineId) => Promise<PremiumQuestActionResponse>;
}

export const premiumQuestsApi: PremiumQuestsApi = {
  getState: (): Promise<PremiumQuestStateResponse> =>
    apiRequest('/premium-quests/state', { schema: PremiumQuestStateResponseSchema }),

  advance: (line: PremiumQuestLineId): Promise<PremiumQuestActionResponse> =>
    apiRequest(`/premium-quests/${line}/advance`, {
      method: 'POST',
      body: {},
      schema: PremiumQuestActionResponseSchema,
    }),

  gold: (line: PremiumQuestLineId): Promise<PremiumQuestActionResponse> =>
    apiRequest(`/premium-quests/${line}/gold`, {
      method: 'POST',
      body: {},
      schema: PremiumQuestActionResponseSchema,
    }),

  claim: (line: PremiumQuestLineId): Promise<PremiumQuestActionResponse> =>
    apiRequest(`/premium-quests/${line}/claim`, {
      method: 'POST',
      body: {},
      schema: PremiumQuestActionResponseSchema,
    }),
};
