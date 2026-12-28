/**
 * Phase 9.5 WP12：内容与主城经营客户端 API（全部走真实权威服务端接口）。
 */
import { apiRequest } from './http';
import {
  Wp12AreaUnlockResponseSchema,
  Wp12CityBuildResponseSchema,
  Wp12CityEventChooseResponseSchema,
  Wp12CityEventStartResponseSchema,
  Wp12CityHarvestResponseSchema,
  Wp12CityProduceResponseSchema,
  Wp12CityStateResponseSchema,
  Wp12CityUpgradeResponseSchema,
  Wp12CodexClaimResponseSchema,
  Wp12CodexDrawResponseSchema,
  Wp12CodexStateResponseSchema,
  Wp12ContentOverviewResponseSchema,
  Wp12FlipBuyResponseSchema,
  Wp12FlipDrawResponseSchema,
  Wp12FlipRefreshResponseSchema,
  Wp12FriendCapitalResponseSchema,
  Wp12FriendInteractResponseSchema,
  Wp12GuidesResponseSchema,
  Wp12PatrolChooseResponseSchema,
  Wp12PatrolStartResponseSchema,
  Wp12PatrolStateResponseSchema,
  Wp12StoryAdvanceResponseSchema,
  Wp12StoryStateResponseSchema,
  Wp12TipSeenResponseSchema,
  Wave6cPatrolSlotBuyResponseSchema,
  Wave6cTalismanExchangeResultSchema,
  Wave6cTrainingStateSchema,
  type Wp12CityBuildRequest,
  type Wp12CityProduceRequest,
  type Wp12CodexDrawRequest,
  type Wp12FlipDrawRequest,
  type Wp12StoryAdvanceRequest,
  type Wp12TriggerType,
} from '@js/shared';

export const wp12Api = {
  overview: () =>
    apiRequest('/wp12/content', {
      schema: Wp12ContentOverviewResponseSchema,
      auth: false,
      silentError: true,
    }),

  codex: () =>
    apiRequest('/wp12/codex', { schema: Wp12CodexStateResponseSchema, silentError: true }),
  drawCodex: (body: Wp12CodexDrawRequest) =>
    apiRequest('/wp12/codex/draw', {
      method: 'POST',
      body,
      schema: Wp12CodexDrawResponseSchema,
    }),
  claimCodexReward: (rewardId: number) =>
    apiRequest('/wp12/codex/claim', {
      method: 'POST',
      body: { rewardId },
      schema: Wp12CodexClaimResponseSchema,
    }),

  guides: () =>
    apiRequest('/wp12/guides', { schema: Wp12GuidesResponseSchema, silentError: true }),
  markTipSeen: (tipId: number) =>
    apiRequest('/wp12/guides/tips/seen', {
      method: 'POST',
      body: { tipId },
      schema: Wp12TipSeenResponseSchema,
      silentError: true,
    }),

  story: () =>
    apiRequest('/wp12/story', { schema: Wp12StoryStateResponseSchema, silentError: true }),
  advanceStory: (triggerType: Wp12TriggerType, triggerKey: string) =>
    apiRequest('/wp12/story/advance', {
      method: 'POST',
      body: { triggerType, triggerKey } satisfies Wp12StoryAdvanceRequest,
      schema: Wp12StoryAdvanceResponseSchema,
    }),

  city: () =>
    apiRequest('/wp12/city', { schema: Wp12CityStateResponseSchema, silentError: true }),
  unlockArea: (areaId: number) =>
    apiRequest(`/wp12/city/areas/${areaId}/unlock`, {
      method: 'POST',
      schema: Wp12AreaUnlockResponseSchema,
    }),
  build: (body: Wp12CityBuildRequest) =>
    apiRequest('/wp12/city/build', {
      method: 'POST',
      body,
      schema: Wp12CityBuildResponseSchema,
    }),
  upgradeBuilding: (instanceId: number) =>
    apiRequest(`/wp12/city/buildings/${instanceId}/upgrade`, {
      method: 'POST',
      schema: Wp12CityUpgradeResponseSchema,
    }),
  produceBuilding: (instanceId: number, body: Wp12CityProduceRequest = {}) =>
    apiRequest(`/wp12/city/buildings/${instanceId}/produce`, {
      method: 'POST',
      body,
      schema: Wp12CityProduceResponseSchema,
    }),
  harvestBuilding: (instanceId: number) =>
    apiRequest(`/wp12/city/buildings/${instanceId}/harvest`, {
      method: 'POST',
      schema: Wp12CityHarvestResponseSchema,
    }),
  startCityEvent: (buildingGroup?: number) =>
    apiRequest('/wp12/city/events/start', {
      method: 'POST',
      body: buildingGroup === undefined ? {} : { buildingGroup },
      schema: Wp12CityEventStartResponseSchema,
    }),
  chooseCityEvent: (branchId: number) =>
    apiRequest('/wp12/city/events/choose', {
      method: 'POST',
      body: { branchId },
      schema: Wp12CityEventChooseResponseSchema,
    }),

  patrol: () =>
    apiRequest('/wp12/patrol', { schema: Wp12PatrolStateResponseSchema, silentError: true }),
  startPatrol: () =>
    apiRequest('/wp12/patrol/start', {
      method: 'POST',
      body: {},
      schema: Wp12PatrolStartResponseSchema,
    }),
  choosePatrol: (sessionId: number, choice: 1 | 2) =>
    apiRequest('/wp12/patrol/choose', {
      method: 'POST',
      body: { sessionId, choice },
      schema: Wp12PatrolChooseResponseSchema,
    }),

  flipDraw: (body: Wp12FlipDrawRequest) =>
    apiRequest('/wp12/flip/draw', {
      method: 'POST',
      body,
      schema: Wp12FlipDrawResponseSchema,
    }),
  flipBuy: () =>
    apiRequest('/wp12/flip/buy', {
      method: 'POST',
      schema: Wp12FlipBuyResponseSchema,
    }),
  flipRefresh: () =>
    apiRequest('/wp12/flip/refresh', {
      method: 'POST',
      schema: Wp12FlipRefreshResponseSchema,
    }),

  // Wave 6C T6C-1：巡查槽位购买（按档位递增）与特训符状态 / 兑换（服务端权威结算）
  buyPatrolSlot: (slot: number) =>
    apiRequest('/wp12/patrol/slots/buy', {
      method: 'POST',
      body: { slot },
      schema: Wave6cPatrolSlotBuyResponseSchema,
    }),
  trainingState: () =>
    apiRequest('/wp12/training/state', {
      schema: Wave6cTrainingStateSchema,
      silentError: true,
    }),
  exchangeTalisman: (quantity = 1) =>
    apiRequest('/wp12/training/talisman/exchange', {
      method: 'POST',
      body: { quantity },
      schema: Wave6cTalismanExchangeResultSchema,
    }),

  friendCapital: (playerId: string) =>
    apiRequest(`/wp12/friends/${encodeURIComponent(playerId)}/capital`, {
      schema: Wp12FriendCapitalResponseSchema,
      silentError: true,
    }),
  interactFriend: (playerId: string, buildingId: number) =>
    apiRequest(`/wp12/friends/${encodeURIComponent(playerId)}/interact`, {
      method: 'POST',
      body: { buildingId },
      schema: Wp12FriendInteractResponseSchema,
    }),
};
