/**
 * 62 校场夺帅（公平 Draft PvP）客户端 API 封装。
 * ref: PHASE-7-TASK-LIST.md §六 T7-D1 §8 API 契约
 */
import {
  DraftCurrentResponseSchema,
  DraftInviteResponseSchema,
  DraftSessionResponseSchema,
  type DraftCurrentResponse,
  type DraftInviteRequest,
  type DraftInviteResponse,
  type DraftOrderRequest,
  type DraftPickFormationRequest,
  type DraftPickHeroRequest,
  type DraftPlaceRequest,
  type DraftSessionResponse,
  type DraftSessionView,
} from '@js/shared';
import { apiRequest } from './http';

export const draftDuelApi = {
  current: (): Promise<DraftCurrentResponse> =>
    apiRequest('/draft-duels/current', { schema: DraftCurrentResponseSchema }),
  invite: (body: DraftInviteRequest): Promise<DraftInviteResponse> =>
    apiRequest('/draft-duels/invite', { method: 'POST', body, schema: DraftInviteResponseSchema }),
  get: async (id: string): Promise<DraftSessionView> =>
    (await apiRequest(`/draft-duels/${encodeURIComponent(id)}`, { schema: DraftSessionResponseSchema })).session,
  accept: async (id: string, body: { requestId: string; expectedVersion?: number }): Promise<DraftSessionView> =>
    (
      await apiRequest(`/draft-duels/${encodeURIComponent(id)}/accept`, {
        method: 'POST',
        body,
        schema: DraftSessionResponseSchema,
      })
    ).session,
  cancel: async (id: string, body: { requestId: string; expectedVersion?: number }): Promise<DraftSessionView> =>
    (
      await apiRequest(`/draft-duels/${encodeURIComponent(id)}/cancel`, {
        method: 'POST',
        body,
        schema: DraftSessionResponseSchema,
      })
    ).session,
  order: async (id: string, body: DraftOrderRequest): Promise<DraftSessionResponse> =>
    apiRequest(`/draft-duels/${encodeURIComponent(id)}/order`, {
      method: 'POST',
      body,
      schema: DraftSessionResponseSchema,
    }),
  pickHero: async (id: string, body: DraftPickHeroRequest): Promise<DraftSessionResponse> =>
    apiRequest(`/draft-duels/${encodeURIComponent(id)}/pick-hero`, {
      method: 'POST',
      body,
      schema: DraftSessionResponseSchema,
    }),
  pickFormation: async (id: string, body: DraftPickFormationRequest): Promise<DraftSessionResponse> =>
    apiRequest(`/draft-duels/${encodeURIComponent(id)}/pick-formation`, {
      method: 'POST',
      body,
      schema: DraftSessionResponseSchema,
    }),
  place: async (id: string, body: DraftPlaceRequest): Promise<DraftSessionResponse> =>
    apiRequest(`/draft-duels/${encodeURIComponent(id)}/place`, {
      method: 'POST',
      body,
      schema: DraftSessionResponseSchema,
    }),
};
