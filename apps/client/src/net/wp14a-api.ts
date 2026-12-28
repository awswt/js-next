/**
 * Phase 9 WP14A 客户端权威 API 封装：封神榜神格 / 世界 16 城 / 押镖完整化。
 * 所有响应均使用 @js/shared 的同一份 Zod Schema 校验。
 */
import {
  Wp14aConvoyClaimResponseSchema,
  Wp14aConvoyClearCdResponseSchema,
  Wp14aConvoyEscortResponseSchema,
  Wp14aConvoyRankClaimResponseSchema,
  Wp14aConvoyRankResponseSchema,
  Wp14aConvoyRaidResponseSchema,
  Wp14aConvoyRefreshNpcResponseSchema,
  Wp14aConvoyStartResponseSchema,
  Wp14aConvoyViewResponseSchema,
  Wp14aGodAchievementClaimResponseSchema,
  Wp14aGodAchievementGroupActivateResponseSchema,
  Wp14aGodListStateResponseSchema,
  Wp14aGodSlotMutationResponseSchema,
  Wp14aWorldCityActionResponseSchema,
  Wp14aWorldMapResponseSchema,
  Wp14aWorldResourceCollectResponseSchema,
  Wp14aWorldResourceOccupyResponseSchema,
  Wp14aWorldResourcesResponseSchema,
  type Wp14aConvoyClaimResponse,
  type Wp14aConvoyClearCdResponse,
  type Wp14aConvoyEscortResponse,
  type Wp14aConvoyRankClaimResponse,
  type Wp14aConvoyRankResponse,
  type Wp14aConvoyRaidResponse,
  type Wp14aConvoyRefreshNpcResponse,
  type Wp14aConvoyStartResponse,
  type Wp14aConvoyViewResponse,
  type Wp14aGodAchievementClaimResponse,
  type Wp14aGodAchievementGroupActivateResponse,
  type Wp14aGodListStateResponse,
  type Wp14aGodSlotMutationResponse,
  type Wp14aWorldCityActionResponse,
  type Wp14aWorldMapResponse,
  type Wp14aWorldResourceCollectResponse,
  type Wp14aWorldResourceOccupyResponse,
  type Wp14aWorldResourcesResponse,
} from '@js/shared';
import { apiRequest } from './http';

export const wp14aApi = {
  godListState: (): Promise<Wp14aGodListStateResponse> =>
    apiRequest('/god-list/state', { schema: Wp14aGodListStateResponseSchema }),

  godListEquip: (slotId: number, heroId: string): Promise<Wp14aGodSlotMutationResponse> =>
    apiRequest(`/god-list/slots/${slotId}/equip`, {
      method: 'POST',
      body: { heroId },
      schema: Wp14aGodSlotMutationResponseSchema,
    }),

  godListUnequip: (slotId: number): Promise<Wp14aGodSlotMutationResponse> =>
    apiRequest(`/god-list/slots/${slotId}/unequip`, {
      method: 'POST',
      body: {},
      schema: Wp14aGodSlotMutationResponseSchema,
    }),

  godListUpgrade: (
    slotId: number,
    useStone = false,
  ): Promise<Wp14aGodSlotMutationResponse> =>
    apiRequest(`/god-list/slots/${slotId}/upgrade`, {
      method: 'POST',
      body: { useStone },
      schema: Wp14aGodSlotMutationResponseSchema,
    }),

  godListActivateAchievementGroup: (
    group: number,
  ): Promise<Wp14aGodAchievementGroupActivateResponse> =>
    apiRequest(`/god-list/achievements/groups/${group}/activate`, {
      method: 'POST',
      body: {},
      schema: Wp14aGodAchievementGroupActivateResponseSchema,
    }),

  godListClaimAchievement: (achievementId: number): Promise<Wp14aGodAchievementClaimResponse> =>
    apiRequest(`/god-list/achievements/${achievementId}/claim`, {
      method: 'POST',
      body: {},
      schema: Wp14aGodAchievementClaimResponseSchema,
    }),

  worldMap: (): Promise<Wp14aWorldMapResponse> =>
    apiRequest('/world/map', { schema: Wp14aWorldMapResponseSchema }),

  worldPatrol: (cityId: number): Promise<Wp14aWorldCityActionResponse> =>
    apiRequest(`/world/cities/${cityId}/patrol`, {
      method: 'POST',
      body: {},
      schema: Wp14aWorldCityActionResponseSchema,
    }),

  worldOccupy: (cityId: number): Promise<Wp14aWorldCityActionResponse> =>
    apiRequest(`/world/cities/${cityId}/occupy`, {
      method: 'POST',
      body: {},
      schema: Wp14aWorldCityActionResponseSchema,
    }),

  worldPlunder: (cityId: number): Promise<Wp14aWorldCityActionResponse> =>
    apiRequest(`/world/cities/${cityId}/plunder`, {
      method: 'POST',
      body: {},
      schema: Wp14aWorldCityActionResponseSchema,
    }),

  worldResources: (): Promise<Wp14aWorldResourcesResponse> =>
    apiRequest('/world/resources', { schema: Wp14aWorldResourcesResponseSchema }),

  worldResourceOccupy: (resourceId: number): Promise<Wp14aWorldResourceOccupyResponse> =>
    apiRequest(`/world/resources/${resourceId}/occupy`, {
      method: 'POST',
      body: {},
      schema: Wp14aWorldResourceOccupyResponseSchema,
    }),

  worldResourceCollect: (resourceId: number): Promise<Wp14aWorldResourceCollectResponse> =>
    apiRequest(`/world/resources/${resourceId}/collect`, {
      method: 'POST',
      body: {},
      schema: Wp14aWorldResourceCollectResponseSchema,
    }),

  convoyState: (): Promise<Wp14aConvoyViewResponse> =>
    apiRequest('/convoy/state', { schema: Wp14aConvoyViewResponseSchema }),

  convoyStart: (auto = false): Promise<Wp14aConvoyStartResponse> =>
    apiRequest('/convoy/start', {
      method: 'POST',
      body: { auto },
      schema: Wp14aConvoyStartResponseSchema,
    }),

  convoyRefreshNpc: (buyRed = false): Promise<Wp14aConvoyRefreshNpcResponse> =>
    apiRequest('/convoy/refresh-npc', {
      method: 'POST',
      body: { buyRed },
      schema: Wp14aConvoyRefreshNpcResponseSchema,
    }),

  convoyEscort: (): Promise<Wp14aConvoyEscortResponse> =>
    apiRequest('/convoy/escort', {
      method: 'POST',
      body: {},
      schema: Wp14aConvoyEscortResponseSchema,
    }),

  convoyRaid: (targetPlayerId: string): Promise<Wp14aConvoyRaidResponse> =>
    apiRequest('/convoy/raid', {
      method: 'POST',
      body: { targetPlayerId },
      schema: Wp14aConvoyRaidResponseSchema,
    }),

  convoyClaim: (): Promise<Wp14aConvoyClaimResponse> =>
    apiRequest('/convoy/claim', {
      method: 'POST',
      body: {},
      schema: Wp14aConvoyClaimResponseSchema,
    }),

  convoyClearCd: (): Promise<Wp14aConvoyClearCdResponse> =>
    apiRequest('/convoy/clear-cd', {
      method: 'POST',
      body: {},
      schema: Wp14aConvoyClearCdResponseSchema,
    }),

  convoyRank: (): Promise<Wp14aConvoyRankResponse> =>
    apiRequest('/convoy/rank', { schema: Wp14aConvoyRankResponseSchema }),

  convoyClaimRank: (): Promise<Wp14aConvoyRankClaimResponse> =>
    apiRequest('/convoy/rank', {
      method: 'POST',
      body: {},
      schema: Wp14aConvoyRankClaimResponseSchema,
    }),
};
