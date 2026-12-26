import {
  Wp9BondStateResponseSchema,
  Wp9FactionExchangeResponseSchema,
  Wp9FactionStateResponseSchema,
  Wp9GeneralQuestActionResponseSchema,
  Wp9GeneralQuestsResponseSchema,
  Wp9QuestSupportActionResultSchema,
  Wp9MeditationResponseSchema,
  Wp9MeditationStateResponseSchema,
  Wp9ReputationStateResponseSchema,
  Wp9SalaryClaimResponseSchema,
  Wp9SoulMutationResponseSchema,
  Wp9SoulStateResponseSchema,
  Wp9TalentChallengeResponseSchema,
  Wp9TalentStateResponseSchema,
  Wp9TrainingResponseSchema,
  Wp9TrainingStateResponseSchema,
  type Wp9BondStateResponse,
  type Wp9FactionExchangeRequest,
  type Wp9FactionExchangeResponse,
  type Wp9FactionStateResponse,
  type Wp9GeneralQuestActionResponse,
  type Wp9GeneralQuestsResponse,
  type Wp9QuestSupportActionResult,
  type Wp9HeroSoulActionRequest,
  type Wp9MeditationResponse,
  type Wp9MeditationStateResponse,
  type Wp9ReputationStateResponse,
  type Wp9SalaryClaimResponse,
  type Wp9SoulExchangeRequest,
  type Wp9SoulGrowRequest,
  type Wp9SoulHarvestRequest,
  type Wp9SoulMutationResponse,
  type Wp9SoulStateResponse,
  type Wp9TalentChallengeResponse,
  type Wp9TalentStateResponse,
  type Wp9TrainingRequest,
  type Wp9TrainingResponse,
  type Wp9TrainingStateResponse,
} from '@js/shared';
import { apiRequest } from './http';

export const wp9Api = {
  bond: (heroId: string): Promise<Wp9BondStateResponse> =>
    apiRequest(`/heroes/${encodeURIComponent(heroId)}/bond`, {
      schema: Wp9BondStateResponseSchema,
    }),

  talent: (heroId: string): Promise<Wp9TalentStateResponse> =>
    apiRequest(`/heroes/${encodeURIComponent(heroId)}/talent`, {
      schema: Wp9TalentStateResponseSchema,
    }),

  challengeTalent: (heroId: string): Promise<Wp9TalentChallengeResponse> =>
    apiRequest(`/heroes/${encodeURIComponent(heroId)}/talent`, {
      method: 'POST',
      body: {},
      schema: Wp9TalentChallengeResponseSchema,
    }),

  soul: (heroId: string): Promise<Wp9SoulStateResponse> =>
    apiRequest(`/heroes/${encodeURIComponent(heroId)}/soul`, {
      schema: Wp9SoulStateResponseSchema,
    }),

  soulAction: (heroId: string, body: Wp9HeroSoulActionRequest): Promise<Wp9SoulMutationResponse> =>
    apiRequest(`/heroes/${encodeURIComponent(heroId)}/soul`, {
      method: 'POST',
      body,
      schema: Wp9SoulMutationResponseSchema,
    }),

  growSoul: (body: Wp9SoulGrowRequest & { heroId: string }): Promise<Wp9SoulMutationResponse> =>
    apiRequest('/soul/grow', {
      method: 'POST',
      body,
      schema: Wp9SoulMutationResponseSchema,
    }),

  harvestSoul: (
    body: Wp9SoulHarvestRequest & { heroId: string },
  ): Promise<Wp9SoulMutationResponse> =>
    apiRequest('/soul/harvest', {
      method: 'POST',
      body,
      schema: Wp9SoulMutationResponseSchema,
    }),

  exchangeSoul: (
    body: Wp9SoulExchangeRequest & { heroId: string },
  ): Promise<Wp9SoulMutationResponse> =>
    apiRequest('/soul/exchange', {
      method: 'POST',
      body,
      schema: Wp9SoulMutationResponseSchema,
    }),

  training: (heroId: string): Promise<Wp9TrainingStateResponse> =>
    apiRequest(`/heroes/${encodeURIComponent(heroId)}/training`, {
      schema: Wp9TrainingStateResponseSchema,
    }),

  trainingAction: (heroId: string, body: Wp9TrainingRequest): Promise<Wp9TrainingResponse> =>
    apiRequest(`/heroes/${encodeURIComponent(heroId)}/training`, {
      method: 'POST',
      body,
      schema: Wp9TrainingResponseSchema,
    }),

  reputation: (): Promise<Wp9ReputationStateResponse> =>
    apiRequest('/reputation/salary', { schema: Wp9ReputationStateResponseSchema }),

  claimSalary: (): Promise<Wp9SalaryClaimResponse> =>
    apiRequest('/reputation/salary', {
      method: 'POST',
      body: {},
      schema: Wp9SalaryClaimResponseSchema,
    }),

  factions: (): Promise<Wp9FactionStateResponse> =>
    apiRequest('/factions', { schema: Wp9FactionStateResponseSchema }),

  factionExchange: (
    body: Wp9FactionExchangeRequest,
  ): Promise<Wp9FactionExchangeResponse> =>
    apiRequest('/factions/exchange', {
      method: 'POST',
      body,
      schema: Wp9FactionExchangeResponseSchema,
    }),

  meditation: (): Promise<Wp9MeditationStateResponse> =>
    apiRequest('/meditation', { schema: Wp9MeditationStateResponseSchema }),

  meditationAction: (action: 'meditate' | 'patrol'): Promise<Wp9MeditationResponse> =>
    apiRequest('/meditation', {
      method: 'POST',
      body: { action },
      schema: Wp9MeditationResponseSchema,
    }),

  generalQuests: (): Promise<Wp9GeneralQuestsResponse> =>
    apiRequest('/general-quests', { schema: Wp9GeneralQuestsResponseSchema }),

  generalQuestAction: (
    questId: number,
    action: 'challenge' | 'claim',
  ): Promise<Wp9GeneralQuestActionResponse> =>
    apiRequest('/general-quests', {
      method: 'POST',
      body: { questId, action },
      schema: Wp9GeneralQuestActionResponseSchema,
    }),

  /** 精彩活动新闻领取（premium_quest_news 写接口）。 */
  claimPremiumNews: (newsId: number): Promise<Wp9QuestSupportActionResult> =>
    apiRequest('/general-quests/premium-news/claim', {
      method: 'POST',
      body: { newsId },
      schema: Wp9QuestSupportActionResultSchema,
    }),

  /** 至尊任务链激活（premium_general_quests 写接口）。 */
  activatePremiumChain: (generalTemplateId: number): Promise<Wp9QuestSupportActionResult> =>
    apiRequest('/general-quests/premium-chain/activate', {
      method: 'POST',
      body: { generalTemplateId },
      schema: Wp9QuestSupportActionResultSchema,
    }),

  /** 免费紫将领取（purple_gen_frees 写接口）。 */
  claimPurpleFreeGen: (generalTemplateId: number): Promise<Wp9QuestSupportActionResult> =>
    apiRequest('/general-quests/purple-free-gen/claim', {
      method: 'POST',
      body: { generalTemplateId },
      schema: Wp9QuestSupportActionResultSchema,
    }),
};
