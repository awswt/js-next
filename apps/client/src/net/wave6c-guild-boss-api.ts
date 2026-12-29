/**
 * Wave 6C · T6C-5 帮派 Boss 客户端 REST API。
 * 路径与服务端 `/api/v1/guild/boss/*` 一致，响应统一由 @js/shared 的 Zod Schema 校验。
 */
import {
  GuildBossChallengeResponseSchema,
  GuildBossClaimResponseSchema,
  GuildBossRefreshResponseSchema,
  GuildBossStateResponseSchema,
  type GuildBossChallengeResponse,
  type GuildBossClaimResponse,
  type GuildBossRefreshResponse,
  type GuildBossStateResponse,
  type GuildBossChallengeRequest,
} from '@js/shared';
import { apiRequest } from './http';

export interface Wave6cGuildBossApi {
  getState: () => Promise<GuildBossStateResponse>;
  challenge: (request?: GuildBossChallengeRequest) => Promise<GuildBossChallengeResponse>;
  claim: (campaignId?: number) => Promise<GuildBossClaimResponse>;
  refresh: () => Promise<GuildBossRefreshResponse>;
}

export const wave6cGuildBossApi: Wave6cGuildBossApi = {
  getState: (): Promise<GuildBossStateResponse> =>
    apiRequest('/guild/boss/state', { schema: GuildBossStateResponseSchema }),

  challenge: (request: GuildBossChallengeRequest = {}): Promise<GuildBossChallengeResponse> =>
    apiRequest('/guild/boss/challenge', {
      method: 'POST',
      body: request,
      schema: GuildBossChallengeResponseSchema,
    }),

  claim: (campaignId?: number): Promise<GuildBossClaimResponse> =>
    apiRequest('/guild/boss/claim', {
      method: 'POST',
      body: campaignId === undefined ? {} : { campaignId },
      schema: GuildBossClaimResponseSchema,
    }),

  refresh: (): Promise<GuildBossRefreshResponse> =>
    apiRequest('/guild/boss/refresh', {
      method: 'POST',
      body: {},
      schema: GuildBossRefreshResponseSchema,
    }),
};
