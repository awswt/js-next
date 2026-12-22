import {
  CombatPowerBreakdownResponseSchema,
  CombatPowerCompareResponseSchema,
  DuelListResponseSchema,
  DuelMutationResponseSchema,
  DuelPermissionResponseSchema,
  HeroStatueWorshipResponseSchema,
  HeroStatuesResponseSchema,
  IconsResponseSchema,
  PresetDuelListResponseSchema,
  PresetDuelMutationResponseSchema,
  ReportFavoriteResponseSchema,
  ReportListResponseSchema,
  ReportShareResponseSchema,
  ReportViewResponseSchema,
  SocialDirectoryResponseSchema,
  SocialRelationsResponseSchema,
} from '@js/shared';
import type {
  CombatPowerBreakdownResponse,
  CombatPowerCompareResponse,
  DuelAcceptRequest,
  DuelInviteRequest,
  DuelListResponse,
  DuelMutationResponse,
  DuelPermission,
  DuelPermissionResponse,
  DuelReplyRequest,
  HeroStatueWorshipResponse,
  HeroStatuesResponse,
  IconsResponse,
  PresetDuelListResponse,
  PresetDuelMutationResponse,
  PresetDuelRegisterRequest,
  PresetDuelSelectRequest,
  PresetFormationSlot,
  ReportFavoriteResponse,
  ReportListResponse,
  ReportScope,
  ReportShareRequest,
  ReportShareResponse,
  ReportViewResponse,
  SocialDirectoryResponse,
  SocialRelationUpdateRequest,
  SocialRelationsResponse,
} from '@js/shared';
import { apiRequest } from './http';

/**
 * Phase 9.5 WP15 客户端权威接口封装。
 * 所有响应均通过共享 Zod 契约校验，前端不自行计算战力/档位或伪造战斗结果。
 */
export const wp15SocialApi = {
  duelPermission: (): Promise<DuelPermissionResponse> =>
    apiRequest('/player/duel-permission', { schema: DuelPermissionResponseSchema }),

  setDuelPermission: (permission: DuelPermission): Promise<DuelPermissionResponse> =>
    apiRequest('/player/duel-permission', {
      method: 'PUT',
      body: { permission },
      schema: DuelPermissionResponseSchema,
    }),

  icons: (): Promise<IconsResponse> =>
    apiRequest('/icons', { schema: IconsResponseSchema }),

  setIcon: (iconId: string | number): Promise<IconsResponse> =>
    apiRequest('/player/icon', {
      method: 'POST',
      body: { iconId },
      schema: IconsResponseSchema,
    }),

  socialRelations: (): Promise<SocialRelationsResponse> =>
    apiRequest('/player/social-relations', { schema: SocialRelationsResponseSchema }),

  setSocialRelation: (input: SocialRelationUpdateRequest): Promise<SocialRelationsResponse> =>
    apiRequest('/player/social-relations', {
      method: 'PUT',
      body: input,
      schema: SocialRelationsResponseSchema,
    }),

  socialDirectory: (query?: string): Promise<SocialDirectoryResponse> =>
    apiRequest(
      `/player/social-directory${query && query.trim() ? `?query=${encodeURIComponent(query.trim())}` : ''}`,
      { schema: SocialDirectoryResponseSchema },
    ),

  duels: (): Promise<DuelListResponse> =>
    apiRequest('/duels', { schema: DuelListResponseSchema }),

  inviteDuel: (input: DuelInviteRequest): Promise<DuelMutationResponse> =>
    apiRequest('/duels/invite', {
      method: 'POST',
      body: input,
      schema: DuelMutationResponseSchema,
    }),

  acceptDuel: (id: string, input: DuelAcceptRequest = {}): Promise<DuelMutationResponse> =>
    apiRequest(`/duels/${encodeURIComponent(id)}/accept`, {
      method: 'POST',
      body: input,
      schema: DuelMutationResponseSchema,
    }),

  cancelDuel: (id: string): Promise<DuelMutationResponse> =>
    apiRequest(`/duels/${encodeURIComponent(id)}/cancel`, {
      method: 'POST',
      body: {},
      schema: DuelMutationResponseSchema,
    }),

  replyDuel: (id: string, input: DuelReplyRequest): Promise<DuelMutationResponse> =>
    apiRequest(`/duels/${encodeURIComponent(id)}/reply`, {
      method: 'POST',
      body: input,
      schema: DuelMutationResponseSchema,
    }),

  repostDuel: (id: string): Promise<DuelMutationResponse> =>
    apiRequest(`/duels/${encodeURIComponent(id)}/repost`, {
      method: 'POST',
      body: {},
      schema: DuelMutationResponseSchema,
    }),

  presetDuels: (): Promise<PresetDuelListResponse> =>
    apiRequest('/preset-duels', { schema: PresetDuelListResponseSchema }),

  registerPreset: (input: PresetDuelRegisterRequest): Promise<PresetDuelMutationResponse> =>
    apiRequest('/preset-duels/register', {
      method: 'POST',
      body: input,
      schema: PresetDuelMutationResponseSchema,
    }),

  selectPreset: (
    id: string,
    input: PresetDuelSelectRequest,
  ): Promise<PresetDuelMutationResponse> =>
    apiRequest(`/preset-duels/${encodeURIComponent(id)}/select`, {
      method: 'POST',
      body: input,
      schema: PresetDuelMutationResponseSchema,
    }),

  rollPreset: (id: string): Promise<PresetDuelMutationResponse> =>
    apiRequest(`/preset-duels/${encodeURIComponent(id)}/roll`, {
      method: 'POST',
      body: {},
      schema: PresetDuelMutationResponseSchema,
    }),

  placePresetFormation: (
    id: string,
    formation: readonly PresetFormationSlot[],
  ): Promise<PresetDuelMutationResponse> =>
    apiRequest(`/preset-duels/${encodeURIComponent(id)}/formation`, {
      method: 'POST',
      body: { formation: formation.map((slot) => ({ slot: slot.slot, presetId: slot.presetId })) },
      schema: PresetDuelMutationResponseSchema,
    }),

  cancelPreset: (id: string): Promise<PresetDuelMutationResponse> =>
    apiRequest(`/preset-duels/${encodeURIComponent(id)}/cancel`, {
      method: 'POST',
      body: {},
      schema: PresetDuelMutationResponseSchema,
    }),

  heroStatues: (): Promise<HeroStatuesResponse> =>
    apiRequest('/hero-statues', { schema: HeroStatuesResponseSchema }),

  worshipStatue: (id: string, requestId?: string): Promise<HeroStatueWorshipResponse> =>
    apiRequest(`/hero-statues/${encodeURIComponent(id)}/worship`, {
      method: 'POST',
      body: requestId ? { requestId } : {},
      schema: HeroStatueWorshipResponseSchema,
    }),

  combatPowerBreakdown: (): Promise<CombatPowerBreakdownResponse> =>
    apiRequest('/player/combat-power-breakdown', {
      schema: CombatPowerBreakdownResponseSchema,
    }),

  compareCombatPower: (targetPlayerId: string): Promise<CombatPowerCompareResponse> =>
    apiRequest('/player/combat-power-compare', {
      method: 'POST',
      body: { targetPlayerId },
      schema: CombatPowerCompareResponseSchema,
    }),

  reports: (scope: ReportScope = 'all'): Promise<ReportListResponse> =>
    apiRequest(`/reports?scope=${encodeURIComponent(scope)}`, {
      schema: ReportListResponseSchema,
    }),

  favoriteReport: (reportId: string, favorite = true): Promise<ReportFavoriteResponse> =>
    apiRequest(`/reports/${encodeURIComponent(reportId)}/favorite`, {
      method: 'POST',
      body: { favorite },
      schema: ReportFavoriteResponseSchema,
    }),

  unfavoriteReport: (reportId: string): Promise<ReportFavoriteResponse> =>
    apiRequest(`/reports/${encodeURIComponent(reportId)}/favorite`, {
      method: 'DELETE',
      schema: ReportFavoriteResponseSchema,
    }),

  shareReport: (reportId: string, input: ReportShareRequest = {}): Promise<ReportShareResponse> =>
    apiRequest(`/reports/${encodeURIComponent(reportId)}/share`, {
      method: 'POST',
      body: input,
      schema: ReportShareResponseSchema,
    }),

  viewReport: (reportId: string, token?: string): Promise<ReportViewResponse> => {
    const suffix = token ? `?token=${encodeURIComponent(token)}` : '';
    return apiRequest(`/reports/${encodeURIComponent(reportId)}/view${suffix}`, {
      schema: ReportViewResponseSchema,
      auth: token === undefined,
    });
  },
};
