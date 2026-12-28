import {
  Wp11ActionResponseSchema,
  Wp11ChallengeResponseSchema,
  Wp11ClaimResponseSchema,
  Wp11DummyLeaderboardResponseSchema,
  Wp11ModeDetailResponseSchema,
  Wp11PveStateResponseSchema,
  Wp11SweepResponseSchema,
  type Wp11ActionResponse,
  type Wp11ActionRequest,
  type Wp11ChallengeRequest,
  type Wp11ChallengeResponse,
  type Wp11ClaimResponse,
  type Wp11DummyLeaderboardResponse,
  type Wp11ModeAction,
  type Wp11ModeDetailResponse,
  type Wp11PveMode,
  type Wp11PveStateResponse,
  type Wp11SweepResponse,
} from '@js/shared';
import { apiRequest } from './http';

/**
 * Phase 9.5 WP11 客户端 REST API：高阶 PVE 副本群。
 * 所有响应均由共享 Zod Schema 校验；战斗结算/次数扣除/发奖由权威服务端完成。
 */
export const wp11PveApi = {
  getState: (): Promise<Wp11PveStateResponse> =>
    apiRequest('/wp11/state', { schema: Wp11PveStateResponseSchema }),

  getModeDetail: (mode: Wp11PveMode): Promise<Wp11ModeDetailResponse> =>
    apiRequest(`/wp11/modes/${mode}`, { schema: Wp11ModeDetailResponseSchema }),

  getDummyLeaderboard: (): Promise<Wp11DummyLeaderboardResponse> =>
    apiRequest('/wp11/dummy/leaderboard', { schema: Wp11DummyLeaderboardResponseSchema }),

  challenge: (mode: Wp11PveMode, target: Wp11ChallengeRequest): Promise<Wp11ChallengeResponse> =>
    apiRequest(`/wp11/modes/${mode}/challenge`, {
      method: 'POST',
      body: target,
      schema: Wp11ChallengeResponseSchema,
    }),

  sweep: (mode: Wp11PveMode, toIndex?: number): Promise<Wp11SweepResponse> =>
    apiRequest(`/wp11/modes/${mode}/sweep`, {
      method: 'POST',
      body: toIndex !== undefined ? { toIndex } : {},
      schema: Wp11SweepResponseSchema,
    }),

  claim: (mode: Wp11PveMode, claimKey: string): Promise<Wp11ClaimResponse> =>
    apiRequest(`/wp11/modes/${mode}/claim`, {
      method: 'POST',
      body: { claimKey },
      schema: Wp11ClaimResponseSchema,
    }),

  action: (
    mode: Wp11PveMode,
    action: Wp11ModeAction,
    payload?: Omit<Wp11ActionRequest, 'action'>,
  ): Promise<Wp11ActionResponse> =>
    apiRequest(`/wp11/modes/${mode}/action`, {
      method: 'POST',
      body: { ...payload, action },
      schema: Wp11ActionResponseSchema,
    }),
};
