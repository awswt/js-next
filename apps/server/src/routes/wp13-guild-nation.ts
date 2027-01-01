/**
 * Phase 9.5 WP13 REST 路由（挂载于 /api/v1）。
 */
import type { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import {
  Wp13AssaultBattleRequestSchema,
  Wp13AssaultShopBuyRequestSchema,
  Wp13AssaultClaimRequestSchema,
  Wp13AssaultFinishRequestSchema,
  Wp13AssaultPurchaseRequestSchema,
  Wp13AssaultReviveRequestSchema,
  Wp13BrawlClaimRequestSchema,
  Wp13BrawlFightRequestSchema,
  Wp13CreateGuildRequestSchema,
  Wp13CraftLegionSaveRequestSchema,
  Wp13CraftSignupRequestSchema,
  Wp13CraftSupportRequestSchema,
  Wp13DonateGuildRequestSchema,
  Wp13JoinGuildRequestSchema,
  Wp13LadderClaimRequestSchema,
  Wp13LadderMatchRequestSchema,
  Wp13NationBattleRequestSchema,
  Wp13NationCardCraftRequestSchema,
  Wp13NationCardUseRequestSchema,
  Wp13NationFameDrawRequestSchema,
  Wp13NationFameStartRequestSchema,
  Wp13NationGarrisonRequestSchema,
  Wp13NationMarchRequestSchema,
  Wp13NationPhantomSummonRequestSchema,
  Wp13NationSettleRequestSchema,
  Wp13PointRaceChallengeRequestSchema,
  Wp13RescueQuestBuyRequestSchema,
  Wp13RescueRefreshRequestSchema,
  Wp13RescueRequestIdBodySchema,
  Wp13RescueResourceExchangeRequestSchema,
  Wp13RescueShopBuyRequestSchema,
  Wp13TeamfightCommandRequestSchema,
  Wp13TeamfightShopBuyRequestSchema,
  Wp13TeamfightSignRequestSchema,
  Wp13UpdateMemberRoleRequestSchema,
} from '@js/shared';
import { buyAssaultShopItem, getAssaultShopState } from '../services/wp13-assault-shop.js';
import { getAuth, requireAuth } from '../lib/auth.js';
import { parseInput } from '../lib/errors.js';
import {
  attackNationCity,
  battleAssault,
  buyAssaultDouble,
  buyAssaultStamina,
  buyRescueQuest,
  buyRescueShopItem,
  buyTeamfightShopItem,
  challengePointRace,
  challengeRescueQuest,
  claimArenaChest,
  claimAssaultReward,
  claimBrawlReward,
  claimGuildTask,
  claimLadderReward,
  claimPointRace,
  claimRescueDaily,
  commandTeamfight,
  craftNationCard,
  createGuild,
  donateGuild,
  exchangeRescueResource,
  fightBrawlRound,
  finishAssault,
  garrisonNationCity,
  getArenaState,
  getAssaultState,
  getBrawlState,
  getCraftState,
  getGodListSummary,
  getGuildRanking,
  getGuildState,
  getLadderState,
  getNationState,
  getPointRaceState,
  getRescueState,
  getTeamfightState,
  getWp13Catalog,
  getWp13Summary,
  heartenBrawl,
  joinBrawl,
  joinGuild,
  kickGuildMember,
  leaveGuild,
  listGuilds,
  marchNationCity,
  oneClickRescue,
  playLadderMatch,
  refightRescueQuest,
  refreshAssault,
  refreshPointRace,
  refreshRescueQuests,
  reviveAssaultHero,
  resolveGuildApplication,
  saveCraftLegion,
  settleNationCity,
  signCraft,
  signTeamfight,
  supportCraftPlayer,
  transferGuildLeader,
  updateGuildMemberRole,
  upgradeGuildTech,
  useNationCard,
} from '../services/wp13-guild-nation.js';
import {
  drawNationFameLottery,
  getNationFameState,
  getNationPhantomState,
  startNationFameLottery,
  summonNationPhantom,
} from '../services/wp13-nation-subsystems.js';

const GuildIdParamsSchema = z.object({ guildId: z.string().min(1).max(128) });
const PlayerIdParamsSchema = z.object({ playerId: z.string().min(1).max(128) });
const ApplicationParamsSchema = z.object({ applicationId: z.string().min(1).max(128) });
const TechParamsSchema = z.object({
  techId: z.coerce.number().int().min(1).max(100),
});
const TaskParamsSchema = z.object({ taskId: z.string().min(1).max(64) });
const CityParamsSchema = z.object({ cityId: z.coerce.number().int().positive() });
const NationCardParamsSchema = z.object({ cardId: z.coerce.number().int().positive() });
const QuestParamsSchema = z.object({ questId: z.coerce.number().int().positive() });
const GuildListQuerySchema = z.object({ q: z.string().max(64).optional() });
const TransferLeaderBodySchema = z.object({ playerId: z.string().min(1).max(128) }).strict();
const EmptyBodySchema = z.object({}).strict();

export const wp13GuildNationRoutes: FastifyPluginAsync = async (app) => {
  const ctx = app.context;
  const authGuard = requireAuth(ctx);

  /* ------------------------------ 公共只读 ------------------------------- */
  app.get('/wp13/catalog', async () => getWp13Catalog(ctx));
  app.get('/wp13/summary', async () => getWp13Summary(ctx));
  app.get('/wp13/god-list/summary', async () => getGodListSummary(ctx));

  /* ------------------------------ 同盟 ----------------------------------- */
  app.get('/wp13/guilds', async (request) => {
    const query = parseInput(GuildListQuerySchema, request.query ?? {});
    return listGuilds(ctx, query.q ?? '');
  });
  app.get('/wp13/guilds/ranking', async () => getGuildRanking(ctx));
  app.get('/wp13/guilds/me', { preHandler: authGuard }, async (request) => {
    const auth = getAuth(request);
    return getGuildState(ctx, auth.playerId);
  });
  app.post('/wp13/guilds', { preHandler: authGuard }, async (request) => {
    const auth = getAuth(request);
    const body = parseInput(Wp13CreateGuildRequestSchema, request.body ?? {});
    return createGuild(ctx, auth.playerId, body);
  });
  app.post('/wp13/guilds/:guildId/join', { preHandler: authGuard }, async (request) => {
    const auth = getAuth(request);
    const params = parseInput(GuildIdParamsSchema, request.params);
    parseInput(Wp13JoinGuildRequestSchema, request.body ?? {});
    return joinGuild(ctx, auth.playerId, params.guildId);
  });
  app.post('/wp13/guilds/leave', { preHandler: authGuard }, async (request) => {
    const auth = getAuth(request);
    parseInput(EmptyBodySchema, request.body ?? {});
    return leaveGuild(ctx, auth.playerId);
  });
  app.post('/wp13/guilds/me/donate', { preHandler: authGuard }, async (request) => {
    const auth = getAuth(request);
    const body = parseInput(Wp13DonateGuildRequestSchema, request.body ?? {});
    return donateGuild(ctx, auth.playerId, body);
  });
  app.post('/wp13/guilds/me/tech/:techId/upgrade', { preHandler: authGuard }, async (request) => {
    const auth = getAuth(request);
    const params = parseInput(TechParamsSchema, request.params);
    parseInput(EmptyBodySchema, request.body ?? {});
    return upgradeGuildTech(ctx, auth.playerId, params.techId);
  });
  app.post('/wp13/guilds/me/tasks/:taskId/claim', { preHandler: authGuard }, async (request) => {
    const auth = getAuth(request);
    const params = parseInput(TaskParamsSchema, request.params);
    parseInput(EmptyBodySchema, request.body ?? {});
    return claimGuildTask(ctx, auth.playerId, params.taskId);
  });
  app.post(
    '/wp13/guilds/applications/:applicationId/approve',
    { preHandler: authGuard },
    async (request) => {
      const auth = getAuth(request);
      const params = parseInput(ApplicationParamsSchema, request.params);
      parseInput(EmptyBodySchema, request.body ?? {});
      return resolveGuildApplication(ctx, auth.playerId, params.applicationId, true);
    },
  );
  app.post(
    '/wp13/guilds/applications/:applicationId/reject',
    { preHandler: authGuard },
    async (request) => {
      const auth = getAuth(request);
      const params = parseInput(ApplicationParamsSchema, request.params);
      parseInput(EmptyBodySchema, request.body ?? {});
      return resolveGuildApplication(ctx, auth.playerId, params.applicationId, false);
    },
  );
  app.post('/wp13/guilds/members/:playerId/role', { preHandler: authGuard }, async (request) => {
    const auth = getAuth(request);
    const params = parseInput(PlayerIdParamsSchema, request.params);
    const body = parseInput(Wp13UpdateMemberRoleRequestSchema, request.body ?? {});
    return updateGuildMemberRole(ctx, auth.playerId, params.playerId, body.role);
  });
  app.post('/wp13/guilds/transfer-leader', { preHandler: authGuard }, async (request) => {
    const auth = getAuth(request);
    const body = parseInput(TransferLeaderBodySchema, request.body ?? {});
    return transferGuildLeader(ctx, auth.playerId, body.playerId);
  });
  app.post('/wp13/guilds/members/:playerId/kick', { preHandler: authGuard }, async (request) => {
    const auth = getAuth(request);
    const params = parseInput(PlayerIdParamsSchema, request.params);
    parseInput(EmptyBodySchema, request.body ?? {});
    return kickGuildMember(ctx, auth.playerId, params.playerId);
  });

  /* ------------------------------ 国战 ----------------------------------- */
  app.get('/wp13/nation/state', { preHandler: authGuard }, async (request) => {
    const auth = getAuth(request);
    return getNationState(ctx, auth.playerId);
  });
  app.post('/wp13/nation/cities/:cityId/battle', { preHandler: authGuard }, async (request) => {
    const auth = getAuth(request);
    const params = parseInput(CityParamsSchema, request.params);
    const body = parseInput(Wp13NationBattleRequestSchema, request.body ?? {});
    return attackNationCity(
      ctx,
      auth.playerId,
      params.cityId,
      body.fromCityId ?? null,
      body.requestId,
      body.cardIds,
    );
  });
  app.post('/wp13/nation/march', { preHandler: authGuard }, async (request) => {
    const auth = getAuth(request);
    const body = parseInput(Wp13NationMarchRequestSchema, request.body ?? {});
    return marchNationCity(ctx, auth.playerId, body.cityId);
  });
  app.post('/wp13/nation/cards/craft', { preHandler: authGuard }, async (request) => {
    const auth = getAuth(request);
    const body = parseInput(Wp13NationCardCraftRequestSchema, request.body ?? {});
    return craftNationCard(ctx, auth.playerId, body.cardId, body.count);
  });
  app.post('/wp13/nation/cards/:cardId/use', { preHandler: authGuard }, async (request) => {
    const auth = getAuth(request);
    const params = parseInput(NationCardParamsSchema, request.params);
    const body = parseInput(Wp13NationCardUseRequestSchema, request.body ?? {});
    return useNationCard(ctx, auth.playerId, params.cardId, body.cityId ?? null);
  });
  app.post('/wp13/nation/cities/:cityId/garrison', { preHandler: authGuard }, async (request) => {
    const auth = getAuth(request);
    const params = parseInput(CityParamsSchema, request.params);
    const body = parseInput(Wp13NationGarrisonRequestSchema, request.body ?? {});
    return garrisonNationCity(ctx, auth.playerId, params.cityId, body.troops);
  });
  app.post('/wp13/nation/cities/:cityId/settle', { preHandler: authGuard }, async (request) => {
    const auth = getAuth(request);
    const params = parseInput(CityParamsSchema, request.params);
    const body = parseInput(Wp13NationSettleRequestSchema, request.body ?? {});
    return settleNationCity(ctx, auth.playerId, params.cityId, body.requestId);
  });
  app.get('/wp13/nation/fame/state', { preHandler: authGuard }, async (request) => {
    const auth = getAuth(request);
    return getNationFameState(ctx, auth.playerId);
  });
  app.post('/wp13/nation/fame/start', { preHandler: authGuard }, async (request) => {
    const auth = getAuth(request);
    const body = parseInput(Wp13NationFameStartRequestSchema, request.body ?? {});
    return startNationFameLottery(ctx, auth.playerId, body.chestId, body.requestId);
  });
  app.post('/wp13/nation/fame/draw', { preHandler: authGuard }, async (request) => {
    const auth = getAuth(request);
    const body = parseInput(Wp13NationFameDrawRequestSchema, request.body ?? {});
    return drawNationFameLottery(ctx, auth.playerId, body.removecards, body.n, body.requestId);
  });
  app.get('/wp13/nation/phantoms', { preHandler: authGuard }, async (request) => {
    const auth = getAuth(request);
    return getNationPhantomState(ctx, auth.playerId);
  });
  app.post('/wp13/nation/phantoms/summon', { preHandler: authGuard }, async (request) => {
    const auth = getAuth(request);
    const body = parseInput(Wp13NationPhantomSummonRequestSchema, request.body ?? {});
    return summonNationPhantom(ctx, auth.playerId, body.cityId, body.requestId);
  });

  /* ------------------------------ 天梯 ----------------------------------- */
  app.get('/wp13/ladder/state', { preHandler: authGuard }, async (request) => {
    const auth = getAuth(request);
    return getLadderState(ctx, auth.playerId);
  });
  app.post('/wp13/ladder/match', { preHandler: authGuard }, async (request) => {
    const auth = getAuth(request);
    const body = parseInput(Wp13LadderMatchRequestSchema, request.body ?? {});
    return playLadderMatch(ctx, auth.playerId, body.opponentId, body.requestId);
  });
  app.post('/wp13/ladder/claim', { preHandler: authGuard }, async (request) => {
    const auth = getAuth(request);
    const body = parseInput(Wp13LadderClaimRequestSchema, request.body ?? {});
    return claimLadderReward(ctx, auth.playerId, body.kind);
  });

  /* ------------------------------ 乱斗 ----------------------------------- */
  app.get('/wp13/brawl/state', { preHandler: authGuard }, async (request) => {
    const auth = getAuth(request);
    return getBrawlState(ctx, auth.playerId);
  });
  app.post('/wp13/brawl/join', { preHandler: authGuard }, async (request) => {
    const auth = getAuth(request);
    parseInput(EmptyBodySchema, request.body ?? {});
    return joinBrawl(ctx, auth.playerId);
  });
  app.post('/wp13/brawl/fight', { preHandler: authGuard }, async (request) => {
    const auth = getAuth(request);
    parseInput(Wp13BrawlFightRequestSchema, request.body ?? {});
    return fightBrawlRound(ctx, auth.playerId);
  });
  app.post('/wp13/brawl/hearten', { preHandler: authGuard }, async (request) => {
    const auth = getAuth(request);
    parseInput(EmptyBodySchema, request.body ?? {});
    return heartenBrawl(ctx, auth.playerId);
  });
  app.post('/wp13/brawl/claim', { preHandler: authGuard }, async (request) => {
    const auth = getAuth(request);
    const body = parseInput(Wp13BrawlClaimRequestSchema, request.body ?? {});
    return claimBrawlReward(ctx, auth.playerId, body.kind);
  });

  /* ------------------------------ 要塞 ----------------------------------- */
  app.get('/wp13/assault/state', { preHandler: authGuard }, async (request) => {
    const auth = getAuth(request);
    return getAssaultState(ctx, auth.playerId);
  });
  app.get('/wp13/assault/shop', { preHandler: authGuard }, async (request) => {
    const auth = getAuth(request);
    return getAssaultShopState(ctx, auth.playerId, ctx.now());
  });
  app.post('/wp13/assault/shop/buy', { preHandler: authGuard }, async (request) => {
    const auth = getAuth(request);
    const body = parseInput(Wp13AssaultShopBuyRequestSchema, request.body ?? {});
    return buyAssaultShopItem(ctx, auth.playerId, body, ctx.now());
  });
  app.post('/wp13/assault/battle', { preHandler: authGuard }, async (request) => {
    const auth = getAuth(request);
    const body = parseInput(Wp13AssaultBattleRequestSchema, request.body ?? {});
    return battleAssault(ctx, auth.playerId, body);
  });
  app.post('/wp13/assault/buy-stamina', { preHandler: authGuard }, async (request) => {
    const auth = getAuth(request);
    const body = parseInput(Wp13AssaultPurchaseRequestSchema, request.body ?? {});
    return buyAssaultStamina(ctx, auth.playerId, body);
  });
  app.post('/wp13/assault/buy-double', { preHandler: authGuard }, async (request) => {
    const auth = getAuth(request);
    const body = parseInput(Wp13AssaultPurchaseRequestSchema, request.body ?? {});
    return buyAssaultDouble(ctx, auth.playerId, body);
  });
  app.post('/wp13/assault/revive', { preHandler: authGuard }, async (request) => {
    const auth = getAuth(request);
    const body = parseInput(Wp13AssaultReviveRequestSchema, request.body ?? {});
    return reviveAssaultHero(ctx, auth.playerId, body);
  });
  app.post('/wp13/assault/refresh', { preHandler: authGuard }, async (request) => {
    const auth = getAuth(request);
    parseInput(EmptyBodySchema, request.body ?? {});
    return refreshAssault(ctx, auth.playerId);
  });
  app.post('/wp13/assault/finish', { preHandler: authGuard }, async (request) => {
    const auth = getAuth(request);
    parseInput(Wp13AssaultFinishRequestSchema, request.body ?? {});
    return finishAssault(ctx, auth.playerId);
  });
  app.post('/wp13/assault/claim', { preHandler: authGuard }, async (request) => {
    const auth = getAuth(request);
    const body = parseInput(Wp13AssaultClaimRequestSchema, request.body ?? {});
    return claimAssaultReward(ctx, auth.playerId, body.level);
  });

  /* ------------------------------ 积分赛 --------------------------------- */
  app.get('/wp13/pointrace/state', { preHandler: authGuard }, async (request) => {
    const auth = getAuth(request);
    return getPointRaceState(ctx, auth.playerId);
  });
  app.post('/wp13/pointrace/challenge', { preHandler: authGuard }, async (request) => {
    const auth = getAuth(request);
    const body = parseInput(Wp13PointRaceChallengeRequestSchema, request.body ?? {});
    return challengePointRace(ctx, auth.playerId, body.opponentId, body.requestId);
  });
  app.post('/wp13/pointrace/refresh', { preHandler: authGuard }, async (request) => {
    const auth = getAuth(request);
    parseInput(EmptyBodySchema, request.body ?? {});
    return refreshPointRace(ctx, auth.playerId);
  });
  app.post('/wp13/pointrace/claim', { preHandler: authGuard }, async (request) => {
    const auth = getAuth(request);
    parseInput(EmptyBodySchema, request.body ?? {});
    return claimPointRace(ctx, auth.playerId);
  });

  /* ------------------------------ 驰援 / 团战 / 争霸赛 ------------------- */
  app.get('/wp13/rescue/state', { preHandler: authGuard }, async (request) => {
    const auth = getAuth(request);
    return getRescueState(ctx, auth.playerId);
  });
  app.post('/wp13/rescue/quests/:questId/challenge', { preHandler: authGuard }, async (request) => {
    const auth = getAuth(request);
    const params = parseInput(QuestParamsSchema, request.params);
    const body = parseInput(Wp13RescueRequestIdBodySchema, request.body ?? {});
    return challengeRescueQuest(ctx, auth.playerId, params.questId, body.requestId);
  });
  app.post('/wp13/rescue/quests/:questId/refight', { preHandler: authGuard }, async (request) => {
    const auth = getAuth(request);
    const params = parseInput(QuestParamsSchema, request.params);
    const body = parseInput(Wp13RescueRequestIdBodySchema, request.body ?? {});
    return refightRescueQuest(ctx, auth.playerId, params.questId, body.requestId);
  });
  app.post('/wp13/rescue/refresh', { preHandler: authGuard }, async (request) => {
    const auth = getAuth(request);
    const body = parseInput(Wp13RescueRefreshRequestSchema, request.body ?? {});
    return refreshRescueQuests(ctx, auth.playerId, body);
  });
  app.post('/wp13/rescue/quests/buy', { preHandler: authGuard }, async (request) => {
    const auth = getAuth(request);
    const body = parseInput(Wp13RescueQuestBuyRequestSchema, request.body ?? {});
    return buyRescueQuest(ctx, auth.playerId, body);
  });
  app.post('/wp13/rescue/one-click', { preHandler: authGuard }, async (request) => {
    const auth = getAuth(request);
    const body = parseInput(Wp13RescueRequestIdBodySchema, request.body ?? {});
    return oneClickRescue(ctx, auth.playerId, body.requestId);
  });
  app.post('/wp13/rescue/shop/buy', { preHandler: authGuard }, async (request) => {
    const auth = getAuth(request);
    const body = parseInput(Wp13RescueShopBuyRequestSchema, request.body ?? {});
    return buyRescueShopItem(ctx, auth.playerId, body);
  });
  app.post('/wp13/rescue/exchange', { preHandler: authGuard }, async (request) => {
    const auth = getAuth(request);
    const body = parseInput(Wp13RescueResourceExchangeRequestSchema, request.body ?? {});
    return exchangeRescueResource(ctx, auth.playerId, body);
  });
  app.post('/wp13/rescue/claim-daily', { preHandler: authGuard }, async (request) => {
    const auth = getAuth(request);
    const body = parseInput(Wp13RescueRequestIdBodySchema, request.body ?? {});
    return claimRescueDaily(ctx, auth.playerId, body.requestId);
  });
  app.get('/wp13/teamfight/state', { preHandler: authGuard }, async (request) =>
    getTeamfightState(ctx, getAuth(request).playerId),
  );
  app.post('/wp13/teamfight/sign', { preHandler: authGuard }, async (request) => {
    const auth = getAuth(request);
    const body = parseInput(Wp13TeamfightSignRequestSchema, request.body ?? {});
    return signTeamfight(ctx, auth.playerId, body.withGuild);
  });
  app.post('/wp13/teamfight/command', { preHandler: authGuard }, async (request) => {
    const auth = getAuth(request);
    const body = parseInput(Wp13TeamfightCommandRequestSchema, request.body);
    return commandTeamfight(ctx, auth.playerId, body);
  });
  app.post('/wp13/teamfight/shop/buy', { preHandler: authGuard }, async (request) => {
    const auth = getAuth(request);
    const body = parseInput(Wp13TeamfightShopBuyRequestSchema, request.body);
    return buyTeamfightShopItem(ctx, auth.playerId, body);
  });
  app.get('/wp13/craft/state', { preHandler: authGuard }, async (request) =>
    getCraftState(ctx, getAuth(request).playerId),
  );
  app.post('/wp13/craft/support', { preHandler: authGuard }, async (request) => {
    const auth = getAuth(request);
    const body = parseInput(Wp13CraftSupportRequestSchema, request.body);
    return supportCraftPlayer(ctx, auth.playerId, body);
  });
  app.post('/wp13/craft/sign', { preHandler: authGuard }, async (request) => {
    const auth = getAuth(request);
    const body = parseInput(Wp13CraftSignupRequestSchema, request.body);
    return signCraft(ctx, auth.playerId, body);
  });
  app.post('/wp13/craft/legion', { preHandler: authGuard }, async (request) => {
    const auth = getAuth(request);
    const body = parseInput(Wp13CraftLegionSaveRequestSchema, request.body);
    return saveCraftLegion(ctx, auth.playerId, body);
  });

  /* ------------------------------ 神将榜 --------------------------------- */
  app.get('/wp13/arena/state', { preHandler: authGuard }, async (request) => {
    const auth = getAuth(request);
    return getArenaState(ctx, auth.playerId);
  });
  app.post('/wp13/arena/chest/claim', { preHandler: authGuard }, async (request) => {
    const auth = getAuth(request);
    parseInput(EmptyBodySchema, request.body ?? {});
    return claimArenaChest(ctx, auth.playerId);
  });
};
