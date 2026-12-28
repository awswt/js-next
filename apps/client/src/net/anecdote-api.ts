/**
 * Wave 6B · T6B-6 外传与精英战役客户端 REST API。
 * 路径与服务端 `/api/v1/anecdote/*` 一致，响应统一由 @js/shared 的 Zod Schema 校验。
 */
import {
  AnecdoteAutoActionResponseSchema,
  AnecdoteChallengeResponseSchema,
  AnecdoteHeroBuyResponseSchema,
  AnecdoteRecordsResponseSchema,
  AnecdoteRewardClaimResponseSchema,
  AnecdoteStateResponseSchema,
  type AnecdoteAutoActionResponse,
  type AnecdoteChallengeResponse,
  type AnecdoteHeroBuyResponse,
  type AnecdoteRecordsResponse,
  type AnecdoteRewardClaimResponse,
  type AnecdoteStateResponse,
} from '@js/shared';
import { apiRequest } from './http';

export const anecdoteApi = {
  getState: (): Promise<AnecdoteStateResponse> =>
    apiRequest('/anecdote/state', { schema: AnecdoteStateResponseSchema }),

  challenge: (campaignId: number): Promise<AnecdoteChallengeResponse> =>
    apiRequest('/anecdote/challenge', {
      method: 'POST',
      body: { campaignId },
      schema: AnecdoteChallengeResponseSchema,
    }),

  claimReward: (rewardId: number): Promise<AnecdoteRewardClaimResponse> =>
    apiRequest(`/anecdote/rewards/${rewardId}/claim`, {
      method: 'POST',
      body: {},
      schema: AnecdoteRewardClaimResponseSchema,
    }),

  buyHeroTry: (): Promise<AnecdoteHeroBuyResponse> =>
    apiRequest('/anecdote/hero-buy', {
      method: 'POST',
      body: {},
      schema: AnecdoteHeroBuyResponseSchema,
    }),

  getRecords: (campaignId: number, limit = 20): Promise<AnecdoteRecordsResponse> =>
    apiRequest(`/anecdote/records?campaignId=${campaignId}&limit=${limit}`, {
      schema: AnecdoteRecordsResponseSchema,
    }),

  autoStart: (campaignId: number, count: number): Promise<AnecdoteAutoActionResponse> =>
    apiRequest('/anecdote/auto/start', {
      method: 'POST',
      body: { campaignId, count },
      schema: AnecdoteAutoActionResponseSchema,
    }),

  autoStop: (campaignId: number): Promise<AnecdoteAutoActionResponse> =>
    apiRequest('/anecdote/auto/stop', {
      method: 'POST',
      body: { campaignId },
      schema: AnecdoteAutoActionResponseSchema,
    }),

  autoFinish: (campaignId: number): Promise<AnecdoteAutoActionResponse> =>
    apiRequest('/anecdote/auto/finish', {
      method: 'POST',
      body: { campaignId },
      schema: AnecdoteAutoActionResponseSchema,
    }),

  autoRefresh: (campaignId?: number): Promise<AnecdoteAutoActionResponse> =>
    apiRequest('/anecdote/auto/refresh', {
      method: 'POST',
      body: campaignId !== undefined ? { campaignId } : {},
      schema: AnecdoteAutoActionResponseSchema,
    }),
};
