/**
 * WP14B social/chat/event REST endpoints. Routes only validate input and delegate all
 * authoritative checks and reward settlement to services/wp14b-social-events.ts.
 */
import type { FastifyPluginAsync } from 'fastify';
import {
  ChatMessagesQuerySchema,
  ChatReportRequestSchema,
  ChatSendRequestSchema,
  CheckinClaimRequestSchema,
  DailyRankingClaimRequestSchema,
  DayClaimRequestSchema,
  EverydayLoginClaimRequestSchema,
  FriendLotteryDrawRequestSchema,
  LevelClaimRequestSchema,
  NewbieClaimParamsSchema,
  NewbieClaimRequestSchema,
  NewYearCheckinClaimRequestSchema,
  NewYearReturnClaimRequestSchema,
  NonPaidEventClaimRequestSchema,
  OnlineClaimRequestSchema,
  OnlineLotteryDrawRequestSchema,
  RegisterClaimRequestSchema,
  ReturnClaimRequestSchema,
  SevenDaysClaimRequestSchema,
  SocialAssistRequestSchema,
  SocialFlowerRequestSchema,
  SocialTargetRequestSchema,
  WeekendLotteryDrawRequestSchema,
} from '@js/shared';
import { getAuth, requireAuth } from '../lib/auth.js';
import { parseInput } from '../lib/errors.js';
import {
  assistFriend,
  blockPlayer,
  claimAnniversaryReward,
  claimCheckinAward,
  claimDailyRanking,
  claimDayAward,
  claimEverydayLogin,
  claimFestivalReward,
  claimHequOnlineReward,
  claimLevelAward,
  claimNewbie,
  claimNewYearCheckin,
  claimNewYearReturn,
  claimOnlineAward,
  claimRegisterAward,
  claimReturnGift,
  claimSevenDays,
  drawFriendLottery,
  drawGoldLottery,
  drawOnlineLottery,
  drawWeekendLottery,
  followPlayer,
  getChatChannels,
  getEventState,
  getFriendLotteryState,
  getSocialFriends,
  giftStamina,
  listChatMessages,
  reportChatMessage,
  sendChatMessage,
  sendFlower,
  unblockPlayer,
  unfollowPlayer,
  upgradeFriendLotteryChest,
  visitFriend,
} from '../services/wp14b-social-events.js';

export const wp14bSocialEventsRoutes: FastifyPluginAsync = async (app) => {
  const ctx = app.context;
  const authGuard = requireAuth(ctx);

  /* ------------------------------ Friends / social ----------------------- */

  app.get('/social/friends', { preHandler: authGuard }, async (request) => {
    const auth = getAuth(request);
    return getSocialFriends(ctx, auth.playerId);
  });

  app.post('/social/friends/follow', { preHandler: authGuard }, async (request) => {
    const auth = getAuth(request);
    const body = parseInput(SocialTargetRequestSchema, request.body ?? {});
    return followPlayer(ctx, auth.playerId, body.targetPlayerId);
  });

  app.post('/social/friends/unfollow', { preHandler: authGuard }, async (request) => {
    const auth = getAuth(request);
    const body = parseInput(SocialTargetRequestSchema, request.body ?? {});
    return unfollowPlayer(ctx, auth.playerId, body.targetPlayerId);
  });

  app.post('/social/friends/block', { preHandler: authGuard }, async (request) => {
    const auth = getAuth(request);
    const body = parseInput(SocialTargetRequestSchema, request.body ?? {});
    return blockPlayer(ctx, auth.playerId, body.targetPlayerId);
  });

  app.post('/social/friends/unblock', { preHandler: authGuard }, async (request) => {
    const auth = getAuth(request);
    const body = parseInput(SocialTargetRequestSchema, request.body ?? {});
    return unblockPlayer(ctx, auth.playerId, body.targetPlayerId);
  });

  app.post('/social/gifts/flower', { preHandler: authGuard }, async (request) => {
    const auth = getAuth(request);
    const body = parseInput(SocialFlowerRequestSchema, request.body ?? {});
    const result = await sendFlower(ctx, auth.playerId, body);
    app.wsHub.broadcast('chat', 'flower:gift', {
      gift: result.gift,
      message: result.broadcast.message,
      reputationGained: result.reputationGained,
    });
    return result;
  });

  app.post('/social/visits', { preHandler: authGuard }, async (request) => {
    const auth = getAuth(request);
    const body = parseInput(SocialTargetRequestSchema, request.body ?? {});
    return visitFriend(ctx, auth.playerId, body.targetPlayerId);
  });

  app.post('/social/assist', { preHandler: authGuard }, async (request) => {
    const auth = getAuth(request);
    const body = parseInput(SocialAssistRequestSchema, request.body ?? {});
    return assistFriend(ctx, auth.playerId, body);
  });

  app.post('/social/gifts/stamina', { preHandler: authGuard }, async (request) => {
    const auth = getAuth(request);
    const body = parseInput(SocialTargetRequestSchema, request.body ?? {});
    return giftStamina(ctx, auth.playerId, body.targetPlayerId);
  });

  app.get('/social/friend-lottery', { preHandler: authGuard }, async (request) => {
    const auth = getAuth(request);
    return getFriendLotteryState(ctx, auth.playerId);
  });

  app.post('/social/friend-lottery/draw', { preHandler: authGuard }, async (request) => {
    const auth = getAuth(request);
    const body = parseInput(FriendLotteryDrawRequestSchema, request.body ?? {});
    return drawFriendLottery(ctx, auth.playerId, body);
  });

  app.post('/social/friend-lottery/chest-upgrade', { preHandler: authGuard }, async (request) => {
    const auth = getAuth(request);
    return upgradeFriendLotteryChest(ctx, auth.playerId);
  });

  /* ------------------------------ Chat / private ------------------------ */

  app.get('/chat/channels', { preHandler: authGuard }, async () => getChatChannels(ctx));

  app.get('/chat/messages', { preHandler: authGuard }, async (request) => {
    const auth = getAuth(request);
    const query = parseInput(ChatMessagesQuerySchema, request.query ?? {});
    return listChatMessages(ctx, auth.playerId, query);
  });

  app.post('/chat/messages', { preHandler: authGuard }, async (request) => {
    const auth = getAuth(request);
    const body = parseInput(ChatSendRequestSchema, request.body ?? {});
    const result = await sendChatMessage(ctx, auth.playerId, body);
    if (result.message.channel === 'world') {
      app.wsHub.broadcast('chat', 'chat:message', result.message);
    } else if (result.message.targetPlayerId) {
      app.wsHub.sendToPlayer(result.message.targetPlayerId, 'chat', 'chat:message', result.message);
      app.wsHub.sendToPlayer(auth.playerId, 'chat', 'chat:message', result.message);
    }
    return result;
  });

  app.post('/chat/report', { preHandler: authGuard }, async (request) => {
    const auth = getAuth(request);
    const body = parseInput(ChatReportRequestSchema, request.body ?? {});
    return reportChatMessage(ctx, auth.playerId, body);
  });

  /* ------------------------------ Event center -------------------------- */

  app.get('/events/state', { preHandler: authGuard }, async (request) => {
    const auth = getAuth(request);
    return getEventState(ctx, auth.playerId);
  });

  app.post('/events/seven-days/claim', { preHandler: authGuard }, async (request) => {
    const auth = getAuth(request);
    const body = parseInput(SevenDaysClaimRequestSchema, request.body ?? {});
    return claimSevenDays(ctx, auth.playerId, body);
  });

  app.post('/events/newbie/:kind/claim', { preHandler: authGuard }, async (request) => {
    const auth = getAuth(request);
    const params = parseInput(NewbieClaimParamsSchema, request.params);
    const body = parseInput(NewbieClaimRequestSchema, request.body ?? {});
    return claimNewbie(ctx, auth.playerId, params, body);
  });

  app.post('/events/level/claim', { preHandler: authGuard }, async (request) => {
    const auth = getAuth(request);
    const body = parseInput(LevelClaimRequestSchema, request.body ?? {});
    return claimLevelAward(ctx, auth.playerId, body);
  });

  app.post('/events/day/claim', { preHandler: authGuard }, async (request) => {
    const auth = getAuth(request);
    const body = parseInput(DayClaimRequestSchema, request.body ?? {});
    return claimDayAward(ctx, auth.playerId, body);
  });

  app.post('/events/everyday-login/claim', { preHandler: authGuard }, async (request) => {
    const auth = getAuth(request);
    const body = parseInput(EverydayLoginClaimRequestSchema, request.body ?? {});
    return claimEverydayLogin(ctx, auth.playerId, body);
  });

  app.post('/events/online/claim', { preHandler: authGuard }, async (request) => {
    const auth = getAuth(request);
    const body = parseInput(OnlineClaimRequestSchema, request.body ?? {});
    return claimOnlineAward(ctx, auth.playerId, body);
  });

  app.post('/events/online-lottery/draw', { preHandler: authGuard }, async (request) => {
    const auth = getAuth(request);
    const body = parseInput(OnlineLotteryDrawRequestSchema, request.body ?? {});
    return drawOnlineLottery(ctx, auth.playerId, body);
  });

  app.post('/events/weekend-lottery/draw', { preHandler: authGuard }, async (request) => {
    const auth = getAuth(request);
    parseInput(WeekendLotteryDrawRequestSchema, request.body ?? {});
    return drawWeekendLottery(ctx, auth.playerId);
  });

  app.post('/events/return/claim', { preHandler: authGuard }, async (request) => {
    const auth = getAuth(request);
    const body = parseInput(ReturnClaimRequestSchema, request.body ?? {});
    return claimReturnGift(ctx, auth.playerId, body);
  });

  app.post('/events/newyear-checkin/claim', { preHandler: authGuard }, async (request) => {
    const auth = getAuth(request);
    const body = parseInput(NewYearCheckinClaimRequestSchema, request.body ?? {});
    return claimNewYearCheckin(ctx, auth.playerId, body);
  });

  app.post('/events/newyear-return/claim', { preHandler: authGuard }, async (request) => {
    const auth = getAuth(request);
    const body = parseInput(NewYearReturnClaimRequestSchema, request.body ?? {});
    return claimNewYearReturn(ctx, auth.playerId, body);
  });

  app.post('/events/register/claim', { preHandler: authGuard }, async (request) => {
    const auth = getAuth(request);
    const body = parseInput(RegisterClaimRequestSchema, request.body ?? {});
    return claimRegisterAward(ctx, auth.playerId, body);
  });

  app.post('/events/checkin/claim', { preHandler: authGuard }, async (request) => {
    const auth = getAuth(request);
    const body = parseInput(CheckinClaimRequestSchema, request.body ?? {});
    return claimCheckinAward(ctx, auth.playerId, body);
  });

  app.post('/events/daily-ranking/claim', { preHandler: authGuard }, async (request) => {
    const auth = getAuth(request);
    const body = parseInput(DailyRankingClaimRequestSchema, request.body ?? {});
    return claimDailyRanking(ctx, auth.playerId, body);
  });

  app.post('/events/gold-lottery/draw', { preHandler: authGuard }, async (request) => {
    const auth = getAuth(request);
    parseInput(NonPaidEventClaimRequestSchema, request.body ?? {});
    return drawGoldLottery(ctx, auth.playerId);
  });

  app.post('/events/anniversary/claim', { preHandler: authGuard }, async (request) => {
    const auth = getAuth(request);
    parseInput(NonPaidEventClaimRequestSchema, request.body ?? {});
    return claimAnniversaryReward(ctx, auth.playerId);
  });

  app.post('/events/festival/claim', { preHandler: authGuard }, async (request) => {
    const auth = getAuth(request);
    parseInput(NonPaidEventClaimRequestSchema, request.body ?? {});
    return claimFestivalReward(ctx, auth.playerId);
  });

  app.post('/events/hequ-online/claim', { preHandler: authGuard }, async (request) => {
    const auth = getAuth(request);
    parseInput(NonPaidEventClaimRequestSchema, request.body ?? {});
    return claimHequOnlineReward(ctx, auth.playerId);
  });
};
