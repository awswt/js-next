import {
  TrialBattleRequestSchema,
  TrialBattleResponseSchema,
  TrialBossBattleResponseSchema,
  TrialCampaignResponseSchema,
  TrialChestResponseSchema,
  TrialRapidResponseSchema,
  TrialStateResponseSchema,
  type TrialBattleRequest,
  type TrialBattleResponse,
  type TrialBossBattleResponse,
  type TrialCampaignResponse,
  type TrialChestResponse,
  type TrialRapidResponse,
  type TrialStateResponse,
} from '@js/shared';
import { apiRequest } from './http';

/**
 * PARITY-F01 名将试炼（campaign_type=3）REST API。
 * 所有响应由共享 Zod Schema 校验；体力扣减、战斗演算、宝箱与快速通关结算均由权威服务端完成。
 */
export const trialApi = {
  getState: (): Promise<TrialStateResponse> =>
    apiRequest('/trial/state', { schema: TrialStateResponseSchema }),

  getCampaign: (campaignId: number, categoryId: number): Promise<TrialCampaignResponse> =>
    apiRequest(`/trial/campaigns/${campaignId}/categories/${categoryId}`, { schema: TrialCampaignResponseSchema }),

  battle: (request: TrialBattleRequest): Promise<TrialBattleResponse> =>
    apiRequest('/trial/battle', {
      method: 'POST',
      body: TrialBattleRequestSchema.parse(request),
      schema: TrialBattleResponseSchema,
    }),

  chest: (): Promise<TrialChestResponse> =>
    apiRequest('/trial/chest', { method: 'POST', body: {}, schema: TrialChestResponseSchema }),

  rapid: (): Promise<TrialRapidResponse> =>
    apiRequest('/trial/rapid', { method: 'POST', body: {}, schema: TrialRapidResponseSchema }),

  bossBattle: (): Promise<TrialBossBattleResponse> =>
    apiRequest('/trial/boss-battle', { method: 'POST', body: {}, schema: TrialBossBattleResponseSchema }),
};
