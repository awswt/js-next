import {
  Wp13ArenaChestClaimResponseSchema,
  Wp13ArenaStateResponseSchema,
  Wp13AssaultBattleResponseSchema,
  Wp13AssaultBuyDoubleResponseSchema,
  Wp13AssaultBuyStaminaResponseSchema,
  Wp13AssaultClaimResponseSchema,
  Wp13AssaultFinishResponseSchema,
  Wp13AssaultRefreshResponseSchema,
  Wp13AssaultReviveResponseSchema,
  Wp13AssaultStateResponseSchema,
  Wp13AssaultShopBuyResponseSchema,
  Wp13AssaultShopStateResponseSchema,
  Wp13BrawlClaimResponseSchema,
  Wp13BrawlFightResponseSchema,
  Wp13BrawlHeartenResponseSchema,
  Wp13BrawlStateResponseSchema,
  Wp13CatalogSchema,
  Wp13ClaimRewardResponseSchema,
  Wp13CraftLegionSaveResponseSchema,
  Wp13CraftSignupResponseSchema,
  Wp13CraftSupportResponseSchema,
  Wp13CraftStateResponseSchema,
  Wp13DonateGuildResponseSchema,
  Wp13GodListSummaryResponseSchema,
  Wp13GuildListResponseSchema,
  Wp13GuildRankingResponseSchema,
  Wp13GuildStateResponseSchema,
  Wp13GuildTaskClaimResponseSchema,
  Wp13JoinGuildResponseSchema,
  Wp13LadderClaimResponseSchema,
  Wp13LadderMatchResponseSchema,
  Wp13LadderStateResponseSchema,
  Wp13ModeSummaryResponseSchema,
  Wp13NationBattleResponseSchema,
  Wp13NationCardCraftResponseSchema,
  Wp13NationCardUseResponseSchema,
  Wp13NationFameDrawResponseSchema,
  Wp13NationFameStartResponseSchema,
  Wp13NationFameStateResponseSchema,
  Wp13NationGarrisonResponseSchema,
  Wp13NationMarchResponseSchema,
  Wp13NationPhantomStateResponseSchema,
  Wp13NationPhantomSummonResponseSchema,
  Wp13NationStateResponseSchema,
  Wp13PointRaceChallengeResponseSchema,
  Wp13PointRaceClaimResponseSchema,
  Wp13PointRaceRefreshResponseSchema,
  Wp13PointRaceStateResponseSchema,
  Wp13RescueChallengeResponseSchema,
  Wp13RescueDailyBonusResponseSchema,
  Wp13RescueOneClickResponseSchema,
  Wp13RescueQuestBuyResponseSchema,
  Wp13RescueRefreshResponseSchema,
  Wp13RescueResourceExchangeResponseSchema,
  Wp13RescueShopBuyResponseSchema,
  Wp13RescueStateResponseSchema,
  Wp13TeamfightCommandResponseSchema,
  Wp13TeamfightShopBuyResponseSchema,
  Wp13TeamfightSignResponseSchema,
  Wp13TeamfightStateResponseSchema,
  Wp13UpgradeTechResponseSchema,
  type Wp13AssaultBattleRequest,
  type Wp13AssaultShopBuyRequest,
  type Wp13CreateGuildRequest,
  type Wp13CraftSignupRequest,
  type Wp13CraftSupportRequest,
  type Wp13DonateGuildRequest,
  type Wp13NationBattleRequest,
  type Wp13RescueQuestBuyRequest,
  type Wp13RescueRefreshRequest,
  type Wp13RescueResourceExchangeRequest,
  type Wp13RescueShopBuyRequest,
  type Wp13TeamfightCommandRequest,
} from '@js/shared';
import { apiRequest } from './http';

export const wp13Api = {
  catalog: () => apiRequest('/wp13/catalog', { schema: Wp13CatalogSchema }),
  summary: () => apiRequest('/wp13/summary', { schema: Wp13ModeSummaryResponseSchema }),
  godList: () =>
    apiRequest('/wp13/god-list/summary', { schema: Wp13GodListSummaryResponseSchema }),

  guildList: (q = '') =>
    apiRequest(`/wp13/guilds${q ? `?q=${encodeURIComponent(q)}` : ''}`, {
      schema: Wp13GuildListResponseSchema,
    }),
  guildRanking: () =>
    apiRequest('/wp13/guilds/ranking', { schema: Wp13GuildRankingResponseSchema }),
  guildState: () =>
    apiRequest('/wp13/guilds/me', { schema: Wp13GuildStateResponseSchema }),
  createGuild: (body: Wp13CreateGuildRequest) =>
    apiRequest('/wp13/guilds', {
      method: 'POST',
      body,
      schema: Wp13GuildStateResponseSchema,
    }),
  joinGuild: (guildId: string) =>
    apiRequest(`/wp13/guilds/${encodeURIComponent(guildId)}/join`, {
      method: 'POST',
      body: {},
      schema: Wp13JoinGuildResponseSchema,
    }),
  leaveGuild: () =>
    apiRequest('/wp13/guilds/leave', {
      method: 'POST',
      body: {},
      schema: Wp13GuildStateResponseSchema,
    }),
  donateGuild: (body: Wp13DonateGuildRequest) =>
    apiRequest('/wp13/guilds/me/donate', {
      method: 'POST',
      body,
      schema: Wp13DonateGuildResponseSchema,
    }),
  upgradeTech: (techId: number) =>
    apiRequest(`/wp13/guilds/me/tech/${techId}/upgrade`, {
      method: 'POST',
      body: {},
      schema: Wp13UpgradeTechResponseSchema,
    }),
  claimGuildTask: (taskId: string) =>
    apiRequest(`/wp13/guilds/me/tasks/${encodeURIComponent(taskId)}/claim`, {
      method: 'POST',
      body: {},
      schema: Wp13GuildTaskClaimResponseSchema,
    }),
  approveApplication: (applicationId: string) =>
    apiRequest(`/wp13/guilds/applications/${encodeURIComponent(applicationId)}/approve`, {
      method: 'POST',
      body: {},
      schema: Wp13GuildStateResponseSchema,
    }),
  rejectApplication: (applicationId: string) =>
    apiRequest(`/wp13/guilds/applications/${encodeURIComponent(applicationId)}/reject`, {
      method: 'POST',
      body: {},
      schema: Wp13GuildStateResponseSchema,
    }),
  setMemberRole: (playerId: string, role: 'OFFICER' | 'ELITE' | 'MEMBER') =>
    apiRequest(`/wp13/guilds/members/${encodeURIComponent(playerId)}/role`, {
      method: 'POST',
      body: { role },
      schema: Wp13GuildStateResponseSchema,
    }),
  transferLeader: (playerId: string) =>
    apiRequest('/wp13/guilds/transfer-leader', {
      method: 'POST',
      body: { playerId },
      schema: Wp13GuildStateResponseSchema,
    }),
  kickMember: (playerId: string) =>
    apiRequest(`/wp13/guilds/members/${encodeURIComponent(playerId)}/kick`, {
      method: 'POST',
      body: {},
      schema: Wp13GuildStateResponseSchema,
    }),

  nationState: () =>
    apiRequest('/wp13/nation/state', { schema: Wp13NationStateResponseSchema }),
  nationBattle: (cityId: number, body: Wp13NationBattleRequest = {}) =>
    apiRequest(`/wp13/nation/cities/${cityId}/battle`, {
      method: 'POST',
      body,
      schema: Wp13NationBattleResponseSchema,
    }),
  nationGarrison: (cityId: number, troops: number) =>
    apiRequest(`/wp13/nation/cities/${cityId}/garrison`, {
      method: 'POST',
      body: { troops },
      schema: Wp13NationGarrisonResponseSchema,
    }),
  nationSettle: (cityId: number) =>
    apiRequest(`/wp13/nation/cities/${cityId}/settle`, {
      method: 'POST',
      body: {},
      schema: Wp13ClaimRewardResponseSchema,
    }),
  nationMarch: (cityId: number) =>
    apiRequest('/wp13/nation/march', {
      method: 'POST',
      body: { cityId },
      schema: Wp13NationMarchResponseSchema,
    }),
  nationCraftCard: (cardId: number, count: number) =>
    apiRequest('/wp13/nation/cards/craft', {
      method: 'POST',
      body: { cardId, count },
      schema: Wp13NationCardCraftResponseSchema,
    }),
  nationUseCard: (cardId: number, cityId?: number | null) =>
    apiRequest(`/wp13/nation/cards/${cardId}/use`, {
      method: 'POST',
      body: cityId === undefined ? {} : { cityId },
      schema: Wp13NationCardUseResponseSchema,
    }),
  nationFameState: () =>
    apiRequest('/wp13/nation/fame/state', { schema: Wp13NationFameStateResponseSchema }),
  nationFameStart: (chestId: number) =>
    apiRequest('/wp13/nation/fame/start', {
      method: 'POST',
      body: { chestId },
      schema: Wp13NationFameStartResponseSchema,
    }),
  nationFameDraw: (removecards: number[], n: number) =>
    apiRequest('/wp13/nation/fame/draw', {
      method: 'POST',
      body: { removecards, n },
      schema: Wp13NationFameDrawResponseSchema,
    }),
  nationPhantomState: () =>
    apiRequest('/wp13/nation/phantoms', { schema: Wp13NationPhantomStateResponseSchema }),
  nationPhantomSummon: (cityId: number) =>
    apiRequest('/wp13/nation/phantoms/summon', {
      method: 'POST',
      body: { cityId },
      schema: Wp13NationPhantomSummonResponseSchema,
    }),

  ladderState: () =>
    apiRequest('/wp13/ladder/state', { schema: Wp13LadderStateResponseSchema }),
  ladderMatch: (opponentId?: string | null) =>
    apiRequest('/wp13/ladder/match', {
      method: 'POST',
      body: opponentId ? { opponentId } : {},
      schema: Wp13LadderMatchResponseSchema,
    }),
  ladderClaim: (kind: 'DAILY' | 'SEASON') =>
    apiRequest('/wp13/ladder/claim', {
      method: 'POST',
      body: { kind },
      schema: Wp13LadderClaimResponseSchema,
    }),

  brawlState: () =>
    apiRequest('/wp13/brawl/state', { schema: Wp13BrawlStateResponseSchema }),
  brawlJoin: () =>
    apiRequest('/wp13/brawl/join', {
      method: 'POST',
      body: {},
      schema: Wp13BrawlStateResponseSchema,
    }),
  brawlFight: () =>
    apiRequest('/wp13/brawl/fight', {
      method: 'POST',
      body: {},
      schema: Wp13BrawlFightResponseSchema,
    }),
  brawlHearten: () =>
    apiRequest('/wp13/brawl/hearten', {
      method: 'POST',
      body: {},
      schema: Wp13BrawlHeartenResponseSchema,
    }),
  brawlClaim: (kind: 'WIN' | 'STREAK' | 'RANK') =>
    apiRequest('/wp13/brawl/claim', {
      method: 'POST',
      body: { kind },
      schema: Wp13BrawlClaimResponseSchema,
    }),

  assaultState: () =>
    apiRequest('/wp13/assault/state', { schema: Wp13AssaultStateResponseSchema }),
  assaultShopState: () =>
    apiRequest('/wp13/assault/shop', { schema: Wp13AssaultShopStateResponseSchema }),
  assaultShopBuy: (
    itemId: number,
    count: 1 | 10 = 1,
    requestId?: string,
  ) => {
    const body: Wp13AssaultShopBuyRequest = requestId ? { itemId, count, requestId } : { itemId, count };
    return apiRequest('/wp13/assault/shop/buy', {
      method: 'POST',
      body,
      schema: Wp13AssaultShopBuyResponseSchema,
    });
  },
  assaultBattle: (
    level: number,
    options: Pick<Wp13AssaultBattleRequest, 'requestId' | 'formation'> = {},
  ) =>
    apiRequest('/wp13/assault/battle', {
      method: 'POST',
      body: { level, ...options },
      schema: Wp13AssaultBattleResponseSchema,
    }),
  assaultBuyStamina: (requestId?: string) =>
    apiRequest('/wp13/assault/buy-stamina', {
      method: 'POST',
      body: requestId === undefined ? {} : { requestId },
      schema: Wp13AssaultBuyStaminaResponseSchema,
    }),
  assaultBuyDouble: (requestId?: string) =>
    apiRequest('/wp13/assault/buy-double', {
      method: 'POST',
      body: requestId === undefined ? {} : { requestId },
      schema: Wp13AssaultBuyDoubleResponseSchema,
    }),
  assaultClaim: (level?: number) =>
    apiRequest('/wp13/assault/claim', {
      method: 'POST',
      body: level === undefined ? {} : { level },
      schema: Wp13AssaultClaimResponseSchema,
    }),
  assaultRevive: (heroId: string) =>
    apiRequest('/wp13/assault/revive', {
      method: 'POST',
      body: { heroId },
      schema: Wp13AssaultReviveResponseSchema,
    }),
  assaultRefresh: () =>
    apiRequest('/wp13/assault/refresh', {
      method: 'POST',
      body: {},
      schema: Wp13AssaultRefreshResponseSchema,
    }),
  assaultFinish: () =>
    apiRequest('/wp13/assault/finish', {
      method: 'POST',
      body: {},
      schema: Wp13AssaultFinishResponseSchema,
    }),

  pointraceState: () =>
    apiRequest('/wp13/pointrace/state', { schema: Wp13PointRaceStateResponseSchema }),
  pointraceChallenge: (opponentId?: string | null) =>
    apiRequest('/wp13/pointrace/challenge', {
      method: 'POST',
      body: opponentId ? { opponentId } : {},
      schema: Wp13PointRaceChallengeResponseSchema,
    }),
  pointraceRefresh: () =>
    apiRequest('/wp13/pointrace/refresh', {
      method: 'POST',
      body: {},
      schema: Wp13PointRaceRefreshResponseSchema,
    }),
  pointraceClaim: () =>
    apiRequest('/wp13/pointrace/claim', {
      method: 'POST',
      body: {},
      schema: Wp13PointRaceClaimResponseSchema,
    }),

  rescueState: () =>
    apiRequest('/wp13/rescue/state', { schema: Wp13RescueStateResponseSchema }),
  rescueChallenge: (questId: number) =>
    apiRequest(`/wp13/rescue/quests/${questId}/challenge`, {
      method: 'POST',
      body: {},
      schema: Wp13RescueChallengeResponseSchema,
    }),
  rescueClaimDaily: () =>
    apiRequest('/wp13/rescue/claim-daily', {
      method: 'POST',
      body: {},
      schema: Wp13RescueDailyBonusResponseSchema,
    }),
  rescueRefight: (questId: number) =>
    apiRequest(`/wp13/rescue/quests/${questId}/refight`, {
      method: 'POST',
      body: {},
      schema: Wp13RescueChallengeResponseSchema,
    }),
  rescueRefresh: (body: Wp13RescueRefreshRequest = {}) =>
    apiRequest('/wp13/rescue/refresh', {
      method: 'POST',
      body,
      schema: Wp13RescueRefreshResponseSchema,
    }),
  rescueBuyQuest: (body: Wp13RescueQuestBuyRequest) =>
    apiRequest('/wp13/rescue/quests/buy', {
      method: 'POST',
      body,
      schema: Wp13RescueQuestBuyResponseSchema,
    }),
  rescueOneClick: () =>
    apiRequest('/wp13/rescue/one-click', {
      method: 'POST',
      body: {},
      schema: Wp13RescueOneClickResponseSchema,
    }),
  rescueShopBuy: (body: Wp13RescueShopBuyRequest) =>
    apiRequest('/wp13/rescue/shop/buy', {
      method: 'POST',
      body,
      schema: Wp13RescueShopBuyResponseSchema,
    }),
  rescueExchange: (body: Wp13RescueResourceExchangeRequest) =>
    apiRequest('/wp13/rescue/exchange', {
      method: 'POST',
      body,
      schema: Wp13RescueResourceExchangeResponseSchema,
    }),

  teamfightState: () =>
    apiRequest('/wp13/teamfight/state', { schema: Wp13TeamfightStateResponseSchema }),
  teamfightSign: (withGuild = false) =>
    apiRequest('/wp13/teamfight/sign', {
      method: 'POST',
      body: { withGuild },
      schema: Wp13TeamfightSignResponseSchema,
    }),
  teamfightCommand: (body: Wp13TeamfightCommandRequest) =>
    apiRequest('/wp13/teamfight/command', {
      method: 'POST',
      body,
      schema: Wp13TeamfightCommandResponseSchema,
    }),
  teamfightShopBuy: (itemId: number, requestId?: string) =>
    apiRequest('/wp13/teamfight/shop/buy', {
      method: 'POST',
      body: requestId === undefined ? { itemId } : { itemId, requestId },
      schema: Wp13TeamfightShopBuyResponseSchema,
    }),
  craftState: () =>
    apiRequest('/wp13/craft/state', { schema: Wp13CraftStateResponseSchema }),
  craftSign: (matchType: Wp13CraftSignupRequest['matchType'], requestId?: string) =>
    apiRequest('/wp13/craft/sign', {
      method: 'POST',
      body: requestId ? { matchType, requestId } : { matchType },
      schema: Wp13CraftSignupResponseSchema,
    }),
  craftSaveLegion: (matchType: Wp13CraftSignupRequest['matchType']) =>
    apiRequest('/wp13/craft/legion', {
      method: 'POST',
      body: { matchType },
      schema: Wp13CraftLegionSaveResponseSchema,
    }),
  craftSupport: (body: Wp13CraftSupportRequest) =>
    apiRequest('/wp13/craft/support', {
      method: 'POST',
      body,
      schema: Wp13CraftSupportResponseSchema,
    }),

  arenaState: () =>
    apiRequest('/wp13/arena/state', { schema: Wp13ArenaStateResponseSchema }),
  arenaChestClaim: () =>
    apiRequest('/wp13/arena/chest/claim', {
      method: 'POST',
      body: {},
      schema: Wp13ArenaChestClaimResponseSchema,
    }),
};