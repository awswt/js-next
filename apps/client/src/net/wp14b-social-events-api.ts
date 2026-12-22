import {
  ChatChannelsResponseSchema,
  ChatMessagesResponseSchema,
  ChatReportResponseSchema,
  ChatSendResponseSchema,
  EventClaimResponseSchema,
  EventDrawResultSchema,
  EventStateResponseSchema,
  FriendLotteryChestUpgradeResponseSchema,
  FriendLotteryDrawResponseSchema,
  FriendLotteryStateResponseSchema,
  SocialAssistResponseSchema,
  SocialFlowerResponseSchema,
  SocialFriendsResponseSchema,
  SocialRelationResponseSchema,
  SocialStaminaGiftResponseSchema,
  SocialVisitResponseSchema,
} from '@js/shared';
import type {
  ChatReportRequest,
  ChatSendRequest,
  EventClaimResponse,
  EventDrawResult,
  FriendLotteryDrawRequest,
  NewbieClaimRequest,
  SevenDaysClaimRequest,
  SocialAssistRequest,
  SocialFlowerRequest,
  Wp14bChatChannel,
  Wp14bNewbieKind,
  Wp14bRankingEntry,
  Wp14bRegisterTrack,
  Wp14bSevenDayVariant,
} from '@js/shared';
import { apiRequest } from './http';

export const wp14bSocialEventsApi = {
  friends: () =>
    apiRequest('/social/friends', { schema: SocialFriendsResponseSchema }),

  follow: (targetPlayerId: string) =>
    apiRequest('/social/friends/follow', {
      method: 'POST',
      body: { targetPlayerId },
      schema: SocialRelationResponseSchema,
    }),

  unfollow: (targetPlayerId: string) =>
    apiRequest('/social/friends/unfollow', {
      method: 'POST',
      body: { targetPlayerId },
      schema: SocialRelationResponseSchema,
    }),

  block: (targetPlayerId: string) =>
    apiRequest('/social/friends/block', {
      method: 'POST',
      body: { targetPlayerId },
      schema: SocialRelationResponseSchema,
    }),

  unblock: (targetPlayerId: string) =>
    apiRequest('/social/friends/unblock', {
      method: 'POST',
      body: { targetPlayerId },
      schema: SocialRelationResponseSchema,
    }),

  sendFlower: (request: SocialFlowerRequest) =>
    apiRequest('/social/gifts/flower', {
      method: 'POST',
      body: request,
      schema: SocialFlowerResponseSchema,
    }),

  visit: (targetPlayerId: string) =>
    apiRequest('/social/visits', {
      method: 'POST',
      body: { targetPlayerId },
      schema: SocialVisitResponseSchema,
    }),

  assist: (request: SocialAssistRequest) =>
    apiRequest('/social/assist', {
      method: 'POST',
      body: request,
      schema: SocialAssistResponseSchema,
    }),

  giftStamina: (targetPlayerId: string) =>
    apiRequest('/social/gifts/stamina', {
      method: 'POST',
      body: { targetPlayerId },
      schema: SocialStaminaGiftResponseSchema,
    }),

  friendLottery: () =>
    apiRequest('/social/friend-lottery', { schema: FriendLotteryStateResponseSchema }),

  drawFriendLottery: (request: FriendLotteryDrawRequest) =>
    apiRequest('/social/friend-lottery/draw', {
      method: 'POST',
      body: request,
      schema: FriendLotteryDrawResponseSchema,
    }),

  upgradeFriendChest: () =>
    apiRequest('/social/friend-lottery/chest-upgrade', {
      method: 'POST',
      body: {},
      schema: FriendLotteryChestUpgradeResponseSchema,
    }),

  chatChannels: () =>
    apiRequest('/chat/channels', { schema: ChatChannelsResponseSchema }),

  chatMessages: (channel: Wp14bChatChannel, targetPlayerId?: string, limit = 50) => {
    const params = new URLSearchParams({ channel, limit: String(limit) });
    if (targetPlayerId) params.set('targetPlayerId', targetPlayerId);
    return apiRequest(`/chat/messages?${params.toString()}`, {
      schema: ChatMessagesResponseSchema,
    });
  },

  sendChat: (request: ChatSendRequest) =>
    apiRequest('/chat/messages', {
      method: 'POST',
      body: request,
      schema: ChatSendResponseSchema,
    }),

  reportChat: (request: ChatReportRequest) =>
    apiRequest('/chat/report', {
      method: 'POST',
      body: request,
      schema: ChatReportResponseSchema,
    }),

  eventState: () => apiRequest('/events/state', { schema: EventStateResponseSchema }),

  claimSevenDays: (request: SevenDaysClaimRequest) =>
    apiRequest('/events/seven-days/claim', {
      method: 'POST',
      body: request,
      schema: EventClaimResponseSchema,
    }),

  claimNewbie: (kind: Wp14bNewbieKind, body: NewbieClaimRequest) =>
    apiRequest(`/events/newbie/${kind}/claim`, {
      method: 'POST',
      body,
      schema: EventClaimResponseSchema,
    }),

  claimLevel: (level: number) =>
    apiRequest('/events/level/claim', {
      method: 'POST',
      body: { level },
      schema: EventClaimResponseSchema,
    }),

  claimDay: (day: number) =>
    apiRequest('/events/day/claim', {
      method: 'POST',
      body: { day },
      schema: EventClaimResponseSchema,
    }),

  claimEverydayLogin: (id: number) =>
    apiRequest('/events/everyday-login/claim', {
      method: 'POST',
      body: { id },
      schema: EventClaimResponseSchema,
    }),

  claimOnline: (templateId: number) =>
    apiRequest('/events/online/claim', {
      method: 'POST',
      body: { templateId },
      schema: EventClaimResponseSchema,
    }),

  drawOnlineLottery: (templateId?: number) =>
    apiRequest('/events/online-lottery/draw', {
      method: 'POST',
      body: templateId !== undefined ? { templateId } : {},
      schema: EventDrawResultSchema,
    }),

  drawWeekendLottery: () =>
    apiRequest('/events/weekend-lottery/draw', {
      method: 'POST',
      body: {},
      schema: EventDrawResultSchema,
    }),

  claimReturnGift: (level: number) =>
    apiRequest('/events/return/claim', {
      method: 'POST',
      body: { level },
      schema: EventClaimResponseSchema,
    }),

  claimNewYearCheckin: (rank: number) =>
    apiRequest('/events/newyear-checkin/claim', {
      method: 'POST',
      body: { rank },
      schema: EventClaimResponseSchema,
    }),

  claimNewYearReturn: (id: number) =>
    apiRequest('/events/newyear-return/claim', {
      method: 'POST',
      body: { id },
      schema: EventClaimResponseSchema,
    }),

  claimRegister: (track: Wp14bRegisterTrack, awardId: number) =>
    apiRequest('/events/register/claim', {
      method: 'POST',
      body: { track, awardId },
      schema: EventClaimResponseSchema,
    }),

  claimCheckin: (track: 'CYCLE' | 'ONCE', day: number) =>
    apiRequest('/events/checkin/claim', {
      method: 'POST',
      body: { track, day },
      schema: EventClaimResponseSchema,
    }),

  claimDailyRanking: (rankingType: number) =>
    apiRequest('/events/daily-ranking/claim', {
      method: 'POST',
      body: { rankingType },
      schema: EventClaimResponseSchema,
    }),

  drawGoldLottery: () =>
    apiRequest('/events/gold-lottery/draw', {
      method: 'POST',
      body: {},
      schema: EventClaimResponseSchema,
    }),

  claimAnniversary: () =>
    apiRequest('/events/anniversary/claim', {
      method: 'POST',
      body: {},
      schema: EventClaimResponseSchema,
    }),

  claimFestival: () =>
    apiRequest('/events/festival/claim', {
      method: 'POST',
      body: {},
      schema: EventClaimResponseSchema,
    }),

  claimHequOnline: () =>
    apiRequest('/events/hequ-online/claim', {
      method: 'POST',
      body: {},
      schema: EventClaimResponseSchema,
    }),
};

function numberSlot(slotKey: string): number {
  const value = Number(slotKey.split(':')[1]);
  return Number.isFinite(value) ? value : 0;
}

/** Dispatch one event offer to the matching real endpoint. */
export async function claimEventOffer(
  offer: { eventKey: string; slotKey: string },
): Promise<EventClaimResponse | EventDrawResult> {
  const { eventKey, slotKey } = offer;
  if (eventKey === 'seven-days:STANDARD' || eventKey === 'seven-days:NEWS') {
    return wp14bSocialEventsApi.claimSevenDays({
      day: numberSlot(slotKey),
      variant: eventKey.split(':')[1] as Wp14bSevenDayVariant,
    });
  }
  if (eventKey === 'newbie:days') {
    return wp14bSocialEventsApi.claimNewbie('days', { day: numberSlot(slotKey) });
  }
  if (eventKey === 'newbie:exchange') {
    return wp14bSocialEventsApi.claimNewbie('exchange', { id: numberSlot(slotKey) });
  }
  if (eventKey === 'newbie:levelup') {
    return wp14bSocialEventsApi.claimNewbie('levelup', { id: numberSlot(slotKey) });
  }
  if (eventKey === 'newbie:general') {
    return wp14bSocialEventsApi.claimNewbie('general', { id: numberSlot(slotKey) });
  }
  if (eventKey === 'newbie:enchant') {
    return wp14bSocialEventsApi.claimNewbie('enchant', {});
  }
  if (eventKey === 'level-awards') return wp14bSocialEventsApi.claimLevel(numberSlot(slotKey));
  if (eventKey === 'day-awards') return wp14bSocialEventsApi.claimDay(numberSlot(slotKey));
  if (eventKey === 'everyday-login') return wp14bSocialEventsApi.claimEverydayLogin(numberSlot(slotKey));
  if (eventKey === 'online-awards') return wp14bSocialEventsApi.claimOnline(numberSlot(slotKey));
  if (eventKey === 'online-lottery') {
    return wp14bSocialEventsApi.drawOnlineLottery(numberSlot(slotKey));
  }
  if (eventKey === 'weekend-lottery') return wp14bSocialEventsApi.drawWeekendLottery();
  if (eventKey === 'return-gift') return wp14bSocialEventsApi.claimReturnGift(numberSlot(slotKey));
  if (eventKey === 'newyear-checkin') {
    return wp14bSocialEventsApi.claimNewYearCheckin(numberSlot(slotKey));
  }
  if (eventKey === 'newyear-return-gift') {
    return wp14bSocialEventsApi.claimNewYearReturn(numberSlot(slotKey));
  }
  if (eventKey === 'register:STANDARD' || eventKey === 'register:NEWS') {
    return wp14bSocialEventsApi.claimRegister(
      eventKey.split(':')[1] as Wp14bRegisterTrack,
      numberSlot(slotKey),
    );
  }
  if (eventKey === 'checkin:CYCLE' || eventKey === 'checkin:ONCE') {
    return wp14bSocialEventsApi.claimCheckin(
      eventKey.split(':')[1] as 'CYCLE' | 'ONCE',
      numberSlot(slotKey),
    );
  }
  if (eventKey === 'gold-lottery') return wp14bSocialEventsApi.drawGoldLottery();
  if (eventKey === 'anniversary') return wp14bSocialEventsApi.claimAnniversary();
  if (eventKey === 'festival') return wp14bSocialEventsApi.claimFestival();
  if (eventKey === 'hequ-online') return wp14bSocialEventsApi.claimHequOnline();
  throw new Error(`未知活动入口: ${eventKey}`);
}

export async function claimRankingEntry(entry: Wp14bRankingEntry): Promise<EventClaimResponse> {
  return wp14bSocialEventsApi.claimDailyRanking(entry.rankingType);
}
