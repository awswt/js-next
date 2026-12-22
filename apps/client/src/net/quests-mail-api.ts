import {
  ActivityClaimResponseSchema,
  ActivityResponseSchema,
  MailActionResponseSchema,
  MailClaimAllResponseSchema,
  MailClaimResponseSchema,
  MailClearReadResponseSchema,
  MailListResponseSchema,
  NewbieQuestClaimResponseSchema,
  NewbieQuestsResponseSchema,
  QuestClaimResponseSchema,
  QuestsResponseSchema,
  TitleClaimResponseSchema,
  TitlesResponseSchema,
} from '@js/shared';
import type {
  ActivityClaimResponse,
  ActivityResponse,
  MailActionResponse,
  MailClaimAllResponse,
  MailClaimResponse,
  MailClearReadResponse,
  MailListResponse,
  NewbieQuestClaimResponse,
  NewbieQuestsResponse,
  QuestClaimResponse,
  QuestsResponse,
  TitleClaimResponse,
  TitlesResponse,
} from '@js/shared';
import { apiRequest } from './http';

export const questsApi = {
  list: (): Promise<QuestsResponse> =>
    apiRequest('/quests', { schema: QuestsResponseSchema }),

  claimQuest: (questId: string): Promise<QuestClaimResponse> =>
    apiRequest(`/quests/${encodeURIComponent(questId)}/claim`, {
      method: 'POST',
      body: {},
      schema: QuestClaimResponseSchema,
    }),

  activity: (): Promise<ActivityResponse> =>
    apiRequest('/activity', { schema: ActivityResponseSchema }),

  recordActivity: (
    activityId: number,
    uiButtonId: number,
    amount?: number,
  ): Promise<ActivityResponse> =>
    apiRequest('/activity', {
      method: 'POST',
      body: amount === undefined ? { activityId, uiButtonId } : { activityId, uiButtonId, amount },
      schema: ActivityResponseSchema,
    }),

  claimActivityReward: (rewardId: number): Promise<ActivityClaimResponse> =>
    apiRequest(`/activity/rewards/${rewardId}/claim`, {
      method: 'POST',
      body: {},
      schema: ActivityClaimResponseSchema,
    }),

  claimActivityChest: (rankId: number): Promise<ActivityClaimResponse> =>
    apiRequest(`/activity/chests/${rankId}/claim`, {
      method: 'POST',
      body: {},
      schema: ActivityClaimResponseSchema,
    }),

  newbieQuests: (): Promise<NewbieQuestsResponse> =>
    apiRequest('/newbie-quests', { schema: NewbieQuestsResponseSchema }),

  claimNewbieQuest: (questId: string): Promise<NewbieQuestClaimResponse> =>
    apiRequest(`/newbie-quests/${encodeURIComponent(questId)}/claim`, {
      method: 'POST',
      body: {},
      schema: NewbieQuestClaimResponseSchema,
    }),

  titles: (): Promise<TitlesResponse> =>
    apiRequest('/titles', { schema: TitlesResponseSchema }),

  claimTitle: (titleId: string): Promise<TitleClaimResponse> =>
    apiRequest(`/titles/${encodeURIComponent(titleId)}/claim`, {
      method: 'POST',
      body: {},
      schema: TitleClaimResponseSchema,
    }),

  equipTitle: (titleId: string): Promise<TitlesResponse> =>
    apiRequest(`/titles/${encodeURIComponent(titleId)}/equip`, {
      method: 'POST',
      body: {},
      schema: TitlesResponseSchema,
    }),
};

export interface MailListQueryInput {
  category?: string;
  page?: number;
  pageSize?: number;
}

export const mailApi = {
  list: (query: MailListQueryInput = {}): Promise<MailListResponse> => {
    const params = new URLSearchParams();
    if (query.category) params.set('category', query.category);
    if (query.page !== undefined) params.set('page', String(query.page));
    if (query.pageSize !== undefined) params.set('pageSize', String(query.pageSize));
    const suffix = params.toString();
    return apiRequest(`/mails${suffix ? `?${suffix}` : ''}`, {
      schema: MailListResponseSchema,
      silentError: true,
    });
  },

  read: (mailId: string): Promise<MailActionResponse> =>
    apiRequest(`/mails/${encodeURIComponent(mailId)}/read`, {
      method: 'POST',
      body: {},
      schema: MailActionResponseSchema,
    }),

  claim: (mailId: string): Promise<MailClaimResponse> =>
    apiRequest(`/mails/${encodeURIComponent(mailId)}/claim`, {
      method: 'POST',
      body: {},
      schema: MailClaimResponseSchema,
    }),

  claimAll: (): Promise<MailClaimAllResponse> =>
    apiRequest('/mails/claim-all', {
      method: 'POST',
      body: {},
      schema: MailClaimAllResponseSchema,
    }),

  clearRead: (): Promise<MailClearReadResponse> =>
    apiRequest('/mails/clear-read', {
      method: 'DELETE',
      schema: MailClearReadResponseSchema,
    }),
};
