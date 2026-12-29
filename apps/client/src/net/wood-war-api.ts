/**
 * 阶段 7 · T7-A2 41 木人机关客户端 API 封装（全部响应经共享 Zod 契约校验）。
 * ref: docs/plans/PHASE-7-TASK-LIST.md T7-A2 §8-1、§7 后端端点
 */
import {
  WoodWarChallengeResponseSchema,
  WoodWarClaimResponseSchema,
  WoodWarFastCompleteResponseSchema,
  WoodWarInfoResponseSchema,
  WoodWarLastReplayResponseSchema,
  WoodWarRankingResponseSchema,
  type WoodWarChallengeResponse,
  type WoodWarClaimResponse,
  type WoodWarFastCompleteResponse,
  type WoodWarInfoResponse,
  type WoodWarLastReplayResponse,
  type WoodWarRankingResponse,
  type WoodWarRequest,
} from '@js/shared';
import { apiRequest } from './http';

export const woodWarApi = {
  info: (): Promise<WoodWarInfoResponse> =>
    apiRequest('/wood-war/info', { schema: WoodWarInfoResponseSchema }),

  challenge: (body: WoodWarRequest): Promise<WoodWarChallengeResponse> =>
    apiRequest('/wood-war/challenge', {
      method: 'POST',
      body,
      schema: WoodWarChallengeResponseSchema,
    }),

  claim: (body: WoodWarRequest): Promise<WoodWarClaimResponse> =>
    apiRequest('/wood-war/claim', {
      method: 'POST',
      body,
      schema: WoodWarClaimResponseSchema,
    }),

  fastComplete: (body: WoodWarRequest): Promise<WoodWarFastCompleteResponse> =>
    apiRequest('/wood-war/fast-complete', {
      method: 'POST',
      body,
      schema: WoodWarFastCompleteResponseSchema,
    }),

  ranking: (limit = 10): Promise<WoodWarRankingResponse> =>
    apiRequest(`/wood-war/ranking?limit=${encodeURIComponent(String(limit))}`, {
      schema: WoodWarRankingResponseSchema,
    }),

  lastReplay: (): Promise<WoodWarLastReplayResponse> =>
    apiRequest('/wood-war/last-replay', { schema: WoodWarLastReplayResponseSchema }),
};
