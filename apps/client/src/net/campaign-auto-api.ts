/**
 * Wave 6A · T6A-1 主线自动征战托管 API 客户端。
 * 所有响应统一由 @js/shared 的 Zod Schema 校验，路径与服务端路由一致。
 */
import {
  CAMPAIGN_AUTO_FINISH_GOLD_PER_ROUND,
  CAMPAIGN_AUTO_INTERVAL_SEC,
  CampaignAutoActionResponseSchema,
  CampaignAutoStateResponseSchema,
  type CampaignAutoActionResponse,
  type CampaignAutoStartInput,
  type CampaignAutoStateResponse,
} from '@js/shared';
import { apiRequest } from './http';

export { CAMPAIGN_AUTO_FINISH_GOLD_PER_ROUND, CAMPAIGN_AUTO_INTERVAL_SEC };

export const campaignAutoApi = {
  getState(silentError = true): Promise<CampaignAutoStateResponse> {
    return apiRequest('/campaign/auto/state', {
      schema: CampaignAutoStateResponseSchema,
      silentError,
    });
  },

  start(input: CampaignAutoStartInput): Promise<CampaignAutoActionResponse> {
    return apiRequest('/campaign/auto/start', {
      method: 'POST',
      body: input,
      schema: CampaignAutoActionResponseSchema,
      silentError: true,
    });
  },

  stop(stageId: string): Promise<CampaignAutoActionResponse> {
    return apiRequest('/campaign/auto/stop', {
      method: 'POST',
      body: { stageId },
      schema: CampaignAutoActionResponseSchema,
      silentError: true,
    });
  },

  finish(stageId: string): Promise<CampaignAutoActionResponse> {
    return apiRequest('/campaign/auto/finish', {
      method: 'POST',
      body: { stageId },
      schema: CampaignAutoActionResponseSchema,
      silentError: true,
    });
  },

  refresh(stageId?: string): Promise<CampaignAutoActionResponse> {
    return apiRequest('/campaign/auto/refresh', {
      method: 'POST',
      body: stageId ? { stageId } : {},
      schema: CampaignAutoActionResponseSchema,
      silentError: true,
    });
  },
};
