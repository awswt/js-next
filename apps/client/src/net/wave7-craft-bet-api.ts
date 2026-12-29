/**
 * 阶段 7 Wave 7D · T7-D3 跨服争霸竞猜五轮押注、助威获胜奖励客户端 REST API。
 * ref: PHASE-7-TASK-LIST.md T7-D3 §13.1（行 5439-5449）
 */
import {
  CraftBetClaimSeasonGiftResponseSchema,
  CraftBetMatchReplayResponseSchema,
  CraftBetStateResponseSchema,
  CraftBetSubmitResponseSchema,
  CraftSupportRewardClaimResponseSchema,
  CraftSupportRewardListResponseSchema,
  CraftSupportRewardReplayResponseSchema,
  type CraftBetChoiceInput,
  type CraftBetClaimSeasonGiftResponse,
  type CraftBetMatchReplayResponse,
  type CraftBetStateResponse,
  type CraftBetSubmitResponse,
  type CraftSupportRewardClaimRequest,
  type CraftSupportRewardClaimResponse,
  type CraftSupportRewardListResponse,
  type CraftSupportRewardReplayResponse,
} from '@js/shared';
import { apiRequest } from './http';
import { makeRequestId } from '../ui/panels/wp15/Wp15Shared';

export const craftBetApi = {
  state: (): Promise<CraftBetStateResponse> =>
    apiRequest('/craft-bet/state', {
      method: 'GET',
      schema: CraftBetStateResponseSchema,
    }),

  submit: (input: CraftBetChoiceInput): Promise<CraftBetSubmitResponse> =>
    apiRequest('/craft-bet/submit', {
      method: 'POST',
      body: input,
      schema: CraftBetSubmitResponseSchema,
    }),

  claimSeasonGift: (seasonKey: string): Promise<CraftBetClaimSeasonGiftResponse> =>
    apiRequest('/craft-bet/claim-season-gift', {
      method: 'POST',
      body: { seasonKey, requestId: makeRequestId('cb-gift') },
      schema: CraftBetClaimSeasonGiftResponseSchema,
    }),

  matchReplay: (matchIndex: number, seasonKey?: string): Promise<CraftBetMatchReplayResponse> =>
    apiRequest(
      seasonKey
        ? `/craft-bet/matches/${matchIndex}/replay?seasonKey=${encodeURIComponent(seasonKey)}`
        : `/craft-bet/matches/${matchIndex}/replay`,
      {
        method: 'GET',
        schema: CraftBetMatchReplayResponseSchema,
      },
    ),

  supportRewards: (): Promise<CraftSupportRewardListResponse> =>
    apiRequest('/craft-bet/support-rewards', {
      method: 'GET',
      schema: CraftSupportRewardListResponseSchema,
    }),

  claimSupportRewards: (input: CraftSupportRewardClaimRequest): Promise<CraftSupportRewardClaimResponse> =>
    apiRequest('/craft-bet/support-rewards/claim', {
      method: 'POST',
      body: { ...input, requestId: input.requestId || makeRequestId('cs-claim') },
      schema: CraftSupportRewardClaimResponseSchema,
    }),

  supportReplay: (supportId: string): Promise<CraftSupportRewardReplayResponse> =>
    apiRequest(`/craft-bet/support-rewards/${encodeURIComponent(supportId)}/replay`, {
      method: 'GET',
      schema: CraftSupportRewardReplayResponseSchema,
    }),
};
