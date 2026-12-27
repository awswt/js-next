/**
 * WP14B shared contracts: friends/chat, friendship lottery, non-paid long-term events,
 * server-side event clock and daily ranking settlement.
 */
import { z } from 'zod';
import { PlayerStateResponseSchema, RewardListSchema } from './api.schema.js';

const Id = z.string().min(1).max(96);
const Int = z.number().int();
const NonNegInt = Int.min(0);
const PosInt = Int.positive();
const RateInt = Int.min(0).max(100);
const OptInt = Int.optional();
const OptNonNegInt = NonNegInt.optional();
const OptStr = z.string().optional();
const OptBool = z.boolean().optional();
const Timestamp = Int.nonnegative();

export const WP14B_FLOWER_COUNTS = [1, 9, 99] as const;
export type Wp14bFlowerCount = (typeof WP14B_FLOWER_COUNTS)[number];

export const WP14B_CHAT_CHANNELS = ['world', 'system', 'friend', 'private'] as const;
export type Wp14bChatChannel = (typeof WP14B_CHAT_CHANNELS)[number];

export const WP14B_ASSIST_KINDS = ['MONSTER', 'ELITE', 'DEMON', 'MUTANT'] as const;
export type Wp14bAssistKind = (typeof WP14B_ASSIST_KINDS)[number];

export const WP14B_NEWBIE_KINDS = ['days', 'exchange', 'levelup', 'general', 'enchant'] as const;
export type Wp14bNewbieKind = (typeof WP14B_NEWBIE_KINDS)[number];

export const WP14B_CHECKIN_TRACKS = ['CYCLE', 'ONCE'] as const;
export type Wp14bCheckinTrack = (typeof WP14B_CHECKIN_TRACKS)[number];

export const WP14B_SEVEN_DAY_VARIANTS = ['STANDARD', 'NEWS'] as const;
export type Wp14bSevenDayVariant = (typeof WP14B_SEVEN_DAY_VARIANTS)[number];

export const WP14B_REGISTER_TRACKS = ['STANDARD', 'NEWS'] as const;
export type Wp14bRegisterTrack = (typeof WP14B_REGISTER_TRACKS)[number];

/* -------------------------------------------------------------------------- */
/* 1. Extracted seed config (data/tables/seed/wp14b-social-events.json)        */
/* -------------------------------------------------------------------------- */

const row = <T extends z.ZodRawShape>(shape: T) => z.object(shape).passthrough();

export const Wp14bBuddyEventRowSchema = row({
  id: PosInt,
  event_desc: z.string(),
  icon: OptInt,
});
export const Wp14bBuddyListLevelRowSchema = row({ level: PosInt, show: NonNegInt });
export const Wp14bFriendLotteryLevelRowSchema = row({ level: PosInt, exp: OptNonNegInt });
export const Wp14bFriendLotteryItemRowSchema = row({
  id: PosInt,
  level: PosInt,
  treasure_type: NonNegInt,
  param0: OptInt,
  param1: NonNegInt,
  ratio: NonNegInt,
  quality: NonNegInt,
  building_material: NonNegInt,
});
export const Wp14bFriendLotteryChestAmountRowSchema = row({
  id: PosInt,
  friend_need: NonNegInt,
  ratio1: OptNonNegInt,
  ratio2: OptNonNegInt,
  ratio3: OptNonNegInt,
  ratio4: OptNonNegInt,
  ratio5: OptNonNegInt,
});
export const Wp14bChatChannelRowSchema = row({
  id: PosInt,
  type: PosInt,
  desc: z.string(),
  style_u35: OptStr,
  style_u4: OptStr,
});
export const Wp14bEmoteCodeRowSchema = row({ id: PosInt, codeChs: z.string().min(1) });

const SevenDayBonusRowSchema = row({
  idloginday: PosInt,
  bonus1_type: OptNonNegInt,
  bonus1_param0: OptInt,
  bonus1_param1: OptNonNegInt,
  bonus2_type: OptNonNegInt,
  bonus2_param0: OptInt,
  bonus2_param1: OptNonNegInt,
});

export const Wp14bNewbieDaysAwardRowSchema = row({
  days: PosInt,
  award1_type: z.string().min(1),
  award1_amount: PosInt,
});
export const Wp14bNewbieExchangeAwardRowSchema = row({
  id: PosInt,
  times: PosInt,
  treasure_type: NonNegInt,
  param1: PosInt,
});
export const Wp14bNewbieLevelupAwardRowSchema = row({
  level: PosInt,
  desc: OptStr,
  reward1_type: OptStr,
  reward1_param0: OptNonNegInt,
  reward1_param1: OptNonNegInt,
  reward2_type: OptStr,
  reward2_param0: OptNonNegInt,
  reward2_param1: OptNonNegInt,
  reward3_type: OptStr,
  reward3_param0: OptInt,
  reward3_param1: OptNonNegInt,
  nexttip: OptInt,
  vip: OptInt,
});
export const Wp14bNewbieGeneralAwardRowSchema = row({
  id: PosInt,
  genid: PosInt,
  treasure_type: NonNegInt,
  param1: PosInt,
});
export const Wp14bLevelAwardRowSchema = row({
  level: PosInt,
  money: NonNegInt,
  reputation: OptNonNegInt,
  mana: OptNonNegInt,
  stone: OptNonNegInt,
  high_stone: OptNonNegInt,
  enchant_stone: OptNonNegInt,
});
export const Wp14bDayAwardRowSchema = row({ day: PosInt.optional(), gold: PosInt });
export const Wp14bEverydayLoginRowSchema = row({
  id: PosInt,
  wave: PosInt,
  dayid: PosInt,
  idtreasure_type: NonNegInt,
  param1: PosInt,
});
export const Wp14bRegisterAwardRowSchema = row({
  id: PosInt,
  days: PosInt,
  startday: PosInt,
  award_start_id: OptNonNegInt,
  award_num: OptNonNegInt,
});
export const Wp14bRegisterAwardTemplateRowSchema = row({
  id: PosInt,
  treasure_type: NonNegInt,
  param0: OptInt,
  param1: PosInt,
  requirement: NonNegInt,
});
export const Wp14bRegisterAwardNewsRowSchema = Wp14bRegisterAwardRowSchema;
export const Wp14bOnlineAwardTemplateRowSchema = row({
  id: PosInt,
  time: PosInt,
  award1_type: OptNonNegInt,
  award1_amout: OptNonNegInt,
  award2_type: OptNonNegInt,
  award2_amout: OptNonNegInt,
  award3_type: OptNonNegInt,
  award3_amout: OptNonNegInt,
});
export const Wp14bOnlineLotteryTemplateRowSchema = row({ id: PosInt, time: PosInt });
export const Wp14bOnlineLotteryItemRowSchema = row({
  id: PosInt,
  idonline_lottery: PosInt,
  item_type: NonNegInt,
  item_param0: OptInt,
  item_param1: OptNonNegInt,
  chance: PosInt,
});
export const Wp14bOnlineLotteryRankRowSchema = row({
  id: PosInt,
  min_level: OptNonNegInt,
  max_level: OptNonNegInt,
});
export const Wp14bWeekendLotteryRowSchema = row({
  id: PosInt,
  idtreasure_type: NonNegInt,
  param0: OptInt,
  param1: PosInt,
  chance: PosInt,
});
export const Wp14bReturnGiftRowSchema = row({
  lv: PosInt,
  treasure_type1: OptNonNegInt,
  type1_param0: OptInt,
  type1_param1: OptNonNegInt,
  treasure_type2: OptNonNegInt,
  type2_param0: OptInt,
  type2_param1: OptNonNegInt,
});
export const Wp14bNewYearCheckinRowSchema = row({ idrank: PosInt, pay: OptNonNegInt });
export const Wp14bNewYearCheckinAwardRowSchema = row({
  id: PosInt,
  idrank: PosInt,
  treasure_type: NonNegInt,
  param0: OptInt,
  param1: PosInt,
});
export const Wp14bNewYearReturnGiftRowSchema = row({
  id: PosInt,
  treasure_type: NonNegInt,
  param0: OptInt,
  param1: PosInt,
});
export const Wp14bCheckinAwardRowSchema = row({
  id: PosInt,
  day: PosInt,
  treasure_type: NonNegInt,
  param0: OptInt,
  param1: PosInt,
});
export const Wp14bDailyRankingAwardRowSchema = row({ idrank: PosInt, award: PosInt });
export const Wp14bDailyRankingRequirementRowSchema = row({
  id: PosInt,
  idweek: OptNonNegInt,
  idranking_type: PosInt,
  name: z.string().min(1),
  requirement: NonNegInt,
});
const DailyRankingChanceRowSchema = row({
  idranking_type: PosInt,
  name: z.string().min(1),
  chance: OptNonNegInt,
  chance_after_6weeks: OptNonNegInt,
});
export const Wp14bDailyRankingRegularRowSchema = row({
  day: PosInt,
  daily_ranking_type1: PosInt,
  daily_ranking_type2: PosInt,
});
export const Wp14bCalendarRowSchema = row({
  year: PosInt,
  money_god: OptNonNegInt,
  anniversary: OptNonNegInt,
  national_day: OptNonNegInt,
});
export const Wp14bEventDescRowSchema = row({
  id: PosInt,
  name: z.string().min(1),
  pic: z.string().min(1),
  time: z.string().min(1),
  desc: z.string().min(1),
  active: z.boolean(),
  type: PosInt,
});
export const Wp14bEventTimerRowSchema = row({
  id: PosInt,
  desc: z.string().min(1),
  hour: z.number().int().min(0).max(23),
  minute: OptNonNegInt,
  interval: PosInt.optional(),
});

export type Wp14bBuddyEventRow = z.infer<typeof Wp14bBuddyEventRowSchema>;
export type Wp14bFriendLotteryLevelRow = z.infer<typeof Wp14bFriendLotteryLevelRowSchema>;
export type Wp14bFriendLotteryItemRow = z.infer<typeof Wp14bFriendLotteryItemRowSchema>;
export type Wp14bFriendLotteryChestAmountRow = z.infer<typeof Wp14bFriendLotteryChestAmountRowSchema>;
export type Wp14bRegisterAwardRow = z.infer<typeof Wp14bRegisterAwardRowSchema>;
export type Wp14bRegisterAwardTemplateRow = z.infer<typeof Wp14bRegisterAwardTemplateRowSchema>;
export type Wp14bOnlineLotteryRankRow = z.infer<typeof Wp14bOnlineLotteryRankRowSchema>;
export type Wp14bOnlineLotteryTemplateRow = z.infer<typeof Wp14bOnlineLotteryTemplateRowSchema>;

export const Wp14bConfigSchema = z
  .object({
    schemaVersion: z.literal(1),
    meta: z.object({
      source: z.string().min(1),
      tableCounts: z.record(z.string(), NonNegInt),
      rowTotal: NonNegInt,
      missing: z.array(z.object({ table: z.string().min(1), reason: z.string().min(1) }).passthrough()),
    }),
    tables: z.object({
      buddy_events: z.array(Wp14bBuddyEventRowSchema).length(9),
      buddy_list_levels: z.array(Wp14bBuddyListLevelRowSchema).length(4),
      friend_lottery_levels: z.array(Wp14bFriendLotteryLevelRowSchema).length(5),
      friend_lottery_items: z.array(Wp14bFriendLotteryItemRowSchema).length(135),
      friend_lottery_chest_amounts: z.array(Wp14bFriendLotteryChestAmountRowSchema).length(41),
      chat_channels: z.array(Wp14bChatChannelRowSchema).length(10),
      emote_codes: z.array(Wp14bEmoteCodeRowSchema).length(24),
      seven_days_login_bonuss: z.array(SevenDayBonusRowSchema).length(7),
      seven_days_login_bonus_news: z.array(SevenDayBonusRowSchema).length(7),
      newbie_days_awards: z.array(Wp14bNewbieDaysAwardRowSchema).length(7),
      newbie_exchange_awards: z.array(Wp14bNewbieExchangeAwardRowSchema).length(4),
      newbie_levelup_awards: z.array(Wp14bNewbieLevelupAwardRowSchema).length(6),
      newbie_general_awards: z.array(Wp14bNewbieGeneralAwardRowSchema).length(2),
      level_awards: z.array(Wp14bLevelAwardRowSchema).length(21),
      day_awards: z.array(Wp14bDayAwardRowSchema).length(7),
      everyday_logins: z.array(Wp14bEverydayLoginRowSchema).length(343),
      register_awards: z.array(Wp14bRegisterAwardRowSchema).length(7),
      register_award_templates: z.array(Wp14bRegisterAwardTemplateRowSchema).length(60),
      register_award_new_templates: z.array(Wp14bRegisterAwardTemplateRowSchema).length(54),
      register_award_news: z.array(Wp14bRegisterAwardNewsRowSchema).length(7),
      online_awards_templates: z.array(Wp14bOnlineAwardTemplateRowSchema).length(7),
      online_lottery_templates: z.array(Wp14bOnlineLotteryTemplateRowSchema).length(5),
      online_lottery_items: z.array(Wp14bOnlineLotteryItemRowSchema).length(240),
      online_lottery_ranks: z.array(Wp14bOnlineLotteryRankRowSchema).length(4),
      weekend_lotterys: z.array(Wp14bWeekendLotteryRowSchema).length(8),
      return_gifts: z.array(Wp14bReturnGiftRowSchema).length(9),
      newyear_checkins: z.array(Wp14bNewYearCheckinRowSchema).length(21),
      newyear_checkin_awards: z.array(Wp14bNewYearCheckinAwardRowSchema).length(63),
      newyear_return_gifts: z.array(Wp14bNewYearReturnGiftRowSchema).length(4),
      checkin_awards: z.array(Wp14bCheckinAwardRowSchema).length(30),
      checkin_award_onces: z.array(Wp14bCheckinAwardRowSchema).length(150),
      daily_ranking_awards: z.array(Wp14bDailyRankingAwardRowSchema).length(20),
      daily_ranking_requirements: z.array(Wp14bDailyRankingRequirementRowSchema).length(25),
      daily_ranking_type_chances: z.array(DailyRankingChanceRowSchema).length(7),
      daily_ranking_gold_type_chances: z.array(DailyRankingChanceRowSchema).length(6),
      daily_ranking_type_regulars: z.array(Wp14bDailyRankingRegularRowSchema).length(5),
      calendars: z.array(Wp14bCalendarRowSchema).length(14),
      event_descs: z.array(Wp14bEventDescRowSchema).length(5),
      event_timers: z.array(Wp14bEventTimerRowSchema).length(5),
    }),
  })
  .passthrough();
export type Wp14bConfig = z.infer<typeof Wp14bConfigSchema>;
export type Wp14bTables = Wp14bConfig['tables'];

/* -------------------------------------------------------------------------- */
/* 2. Reward / social / chat API contracts                                     */
/* -------------------------------------------------------------------------- */

export const Wp14bRawRewardSchema = z
  .object({
    treasureType: NonNegInt,
    param0: OptInt,
    amount: NonNegInt,
    label: z.string().min(1),
  })
  .strict();
export type Wp14bRawReward = z.infer<typeof Wp14bRawRewardSchema>;

export const Wp14bSocialProfileSchema = z
  .object({
    playerId: Id,
    reputation: NonNegInt,
    friendExp: NonNegInt,
    friendLotteryLevel: PosInt,
    friendChestLevel: PosInt,
    totalCheckins: NonNegInt,
    onlineSecondsToday: NonNegInt,
    onlineDateKey: z.string().min(1),
    friendship: NonNegInt,
    friendshipCap: PosInt,
    updatedAt: Timestamp,
  })
  .strict();
export type Wp14bSocialProfile = z.infer<typeof Wp14bSocialProfileSchema>;

export const Wp14bFriendCardSchema = z
  .object({
    playerId: Id,
    name: z.string().min(1),
    level: PosInt,
    combatPower: NonNegInt,
    online: z.boolean(),
    reputation: NonNegInt,
    following: z.boolean(),
    follower: z.boolean(),
    friend: z.boolean(),
    blocked: z.boolean(),
    blockedBy: z.boolean(),
  })
  .strict();
export type Wp14bFriendCard = z.infer<typeof Wp14bFriendCardSchema>;

export const Wp14bFriendEventSchema = z
  .object({
    id: PosInt,
    icon: NonNegInt,
    eventDesc: z.string().min(1),
    message: z.string().min(1),
    createdAt: Timestamp,
  })
  .strict();

export const Wp14bFlowerGiftViewSchema = z
  .object({
    id: PosInt,
    senderPlayerId: Id,
    senderName: z.string().min(1),
    targetPlayerId: Id,
    targetName: z.string().min(1),
    count: z.union([z.literal(1), z.literal(9), z.literal(99)]),
    reputation: NonNegInt,
    createdAt: Timestamp,
  })
  .strict();

export const Wp14bDailyUsageSchema = z
  .object({
    dateKey: z.string().min(1),
    visits: NonNegInt,
    assists: NonNegInt,
    assistsReceived: NonNegInt,
    staminaGifts: NonNegInt,
    flowersSent: NonNegInt,
  })
  .strict();

export const SocialFriendsResponseSchema = z
  .object({
    dateKey: z.string().min(1),
    self: Wp14bFriendCardSchema,
    friends: z.array(Wp14bFriendCardSchema),
    following: z.array(Wp14bFriendCardSchema),
    followers: z.array(Wp14bFriendCardSchema),
    blocked: z.array(Wp14bFriendCardSchema),
    directory: z.array(Wp14bFriendCardSchema),
    events: z.array(Wp14bFriendEventSchema),
    recentFlowers: z.array(Wp14bFlowerGiftViewSchema),
    daily: Wp14bDailyUsageSchema,
  })
  .strict();
export type SocialFriendsResponse = z.infer<typeof SocialFriendsResponseSchema>;

export const SocialTargetRequestSchema = z.object({ targetPlayerId: Id }).strict();
export type SocialTargetRequest = z.infer<typeof SocialTargetRequestSchema>;

export const SocialRelationResponseSchema = z
  .object({
    target: Wp14bFriendCardSchema,
    changed: z.boolean(),
  })
  .strict();
export type SocialRelationResponse = z.infer<typeof SocialRelationResponseSchema>;

export const SocialFlowerRequestSchema = z
  .object({
    targetPlayerId: Id,
    count: z.union([z.literal(1), z.literal(9), z.literal(99)]),
  })
  .strict();
export type SocialFlowerRequest = z.infer<typeof SocialFlowerRequestSchema>;

export const SocialFlowerResponseSchema = z
  .object({
    gift: Wp14bFlowerGiftViewSchema,
    reputationGained: PosInt,
    friendshipGained: PosInt,
    broadcast: z.object({
      event: z.literal('flower:gift'),
      message: z.string().min(1),
    }),
    rawRewards: z.array(Wp14bRawRewardSchema),
    rewards: RewardListSchema,
    targetProfile: Wp14bSocialProfileSchema,
    playerState: PlayerStateResponseSchema,
  })
  .strict();
export type SocialFlowerResponse = z.infer<typeof SocialFlowerResponseSchema>;

export const SocialVisitResponseSchema = z
  .object({
    targetPlayerId: Id,
    dateKey: z.string().min(1),
    visitCount: PosInt,
    friendExpGained: PosInt,
    rawRewards: z.array(Wp14bRawRewardSchema),
    rewards: RewardListSchema,
    profile: Wp14bSocialProfileSchema,
    playerState: PlayerStateResponseSchema,
  })
  .strict();
export type SocialVisitResponse = z.infer<typeof SocialVisitResponseSchema>;

export const SocialAssistRequestSchema = z
  .object({
    targetPlayerId: Id,
    kind: z.enum(WP14B_ASSIST_KINDS),
  })
  .strict();
export type SocialAssistRequest = z.infer<typeof SocialAssistRequestSchema>;

export const SocialAssistResponseSchema = z
  .object({
    targetPlayerId: Id,
    kind: z.enum(WP14B_ASSIST_KINDS),
    dateKey: z.string().min(1),
    assistsToday: PosInt,
    rawRewards: z.array(Wp14bRawRewardSchema),
    rewards: RewardListSchema,
    profile: Wp14bSocialProfileSchema,
    playerState: PlayerStateResponseSchema,
  })
  .strict();
export type SocialAssistResponse = z.infer<typeof SocialAssistResponseSchema>;

export const SocialStaminaGiftResponseSchema = z
  .object({
    targetPlayerId: Id,
    dateKey: z.string().min(1),
    staminaGained: NonNegInt,
    targetStamina: NonNegInt,
    profile: Wp14bSocialProfileSchema,
    playerState: PlayerStateResponseSchema,
  })
  .strict();
export type SocialStaminaGiftResponse = z.infer<typeof SocialStaminaGiftResponseSchema>;

/* -------------------------------------------------------------------------- */
/* 3. Friendship lottery                                                       */
/* -------------------------------------------------------------------------- */

export const FriendLotteryStateResponseSchema = z
  .object({
    profile: Wp14bSocialProfileSchema,
    friendship: NonNegInt,
    friendshipCap: PosInt,
    drawCost: PosInt,
    drawsAvailable: NonNegInt,
    level: PosInt,
    friendExp: NonNegInt,
    nextLevelExp: PosInt.nullable(),
    chestLevel: PosInt,
    chestNeed: NonNegInt,
    nextChestNeed: PosInt.nullable(),
    levels: z.array(z.object({ level: PosInt, expRequired: NonNegInt }).strict()),
    chestTiers: z.array(
      z
        .object({
          level: PosInt,
          friendNeed: NonNegInt,
          weights: z.array(NonNegInt).length(5),
        })
        .strict(),
    ),
  })
  .strict();
export type FriendLotteryStateResponse = z.infer<typeof FriendLotteryStateResponseSchema>;

export const FriendLotteryDrawRequestSchema = z
  .object({ count: z.union([z.literal(1), z.literal(5), z.literal(10)]).default(1) })
  .strict();
export type FriendLotteryDrawRequest = z.infer<typeof FriendLotteryDrawRequestSchema>;

export const FriendLotteryDrawResultSchema = z
  .object({
    itemId: PosInt,
    level: PosInt,
    quality: NonNegInt,
    treasureType: NonNegInt,
    param0: OptInt,
    amount: PosInt,
    rawRewards: z.array(Wp14bRawRewardSchema),
    rewards: RewardListSchema,
  })
  .strict();

export const FriendLotteryDrawResponseSchema = z
  .object({
    count: z.union([z.literal(1), z.literal(5), z.literal(10)]),
    cost: PosInt,
    friendExpGained: NonNegInt,
    results: z.array(FriendLotteryDrawResultSchema),
    profile: Wp14bSocialProfileSchema,
    playerState: PlayerStateResponseSchema,
  })
  .strict();
export type FriendLotteryDrawResponse = z.infer<typeof FriendLotteryDrawResponseSchema>;

export const FriendLotteryChestOpenResponseSchema = z
  .object({
    opened: z.literal(true),
    tierId: PosInt,
    cost: PosInt,
    poolLevel: PosInt,
    result: FriendLotteryDrawResultSchema,
    profile: Wp14bSocialProfileSchema,
    playerState: PlayerStateResponseSchema,
  })
  .strict();
export type FriendLotteryChestOpenResponse = z.infer<typeof FriendLotteryChestOpenResponseSchema>;

/* -------------------------------------------------------------------------- */
/* 4. Chat / private messages                                                  */
/* -------------------------------------------------------------------------- */

export const Wp14bChatChannelViewSchema = z
  .object({
    key: z.enum(WP14B_CHAT_CHANNELS),
    typeId: PosInt,
    desc: z.string().min(1),
    style: OptStr,
    postable: z.boolean(),
    readOnly: z.boolean(),
    requiresTarget: z.boolean(),
    requiresFriend: z.boolean(),
  })
  .strict();
export type Wp14bChatChannelView = z.infer<typeof Wp14bChatChannelViewSchema>;

export const Wp14bEmoteViewSchema = z
  .object({
    id: PosInt,
    code: z.string().min(1),
    label: z.string().min(1),
  })
  .strict();

export const ChatChannelsResponseSchema = z
  .object({
    serverTime: Timestamp,
    channels: z.array(Wp14bChatChannelViewSchema).min(4),
    emotes: z.array(Wp14bEmoteViewSchema),
    limits: z.object({
      maxLength: PosInt,
      maxMessagesPerMinute: PosInt,
      minIntervalMs: NonNegInt,
    }),
  })
  .strict();
export type ChatChannelsResponse = z.infer<typeof ChatChannelsResponseSchema>;

export const Wp14bChatMessageViewSchema = z
  .object({
    id: PosInt,
    channel: z.enum(WP14B_CHAT_CHANNELS),
    senderPlayerId: Id,
    senderName: z.string().min(1),
    targetPlayerId: Id.nullable(),
    content: z.string().min(1).max(200),
    emoteIds: z.array(PosInt),
    createdAt: Timestamp,
  })
  .strict();
export type Wp14bChatMessageView = z.infer<typeof Wp14bChatMessageViewSchema>;

export const ChatMessagesQuerySchema = z
  .object({
    channel: z.enum(WP14B_CHAT_CHANNELS).default('world'),
    targetPlayerId: Id.optional(),
    limit: z.coerce.number().int().min(1).max(100).default(50),
  })
  .strict();
export type ChatMessagesQuery = z.infer<typeof ChatMessagesQuerySchema>;

export const ChatMessagesResponseSchema = z
  .object({
    channel: z.enum(WP14B_CHAT_CHANNELS),
    targetPlayerId: Id.nullable(),
    messages: z.array(Wp14bChatMessageViewSchema),
  })
  .strict();
export type ChatMessagesResponse = z.infer<typeof ChatMessagesResponseSchema>;

export const ChatSendRequestSchema = z
  .object({
    channel: z.enum(WP14B_CHAT_CHANNELS),
    targetPlayerId: Id.optional(),
    content: z.string().max(200).optional(),
    emoteId: PosInt.optional(),
  })
  .strict()
  .superRefine((value, ctx) => {
    if ((value.content ?? '').trim().length === 0 && value.emoteId === undefined) {
      ctx.addIssue({ code: 'custom', path: ['content'], message: '消息内容不能为空' });
    }
  });
export type ChatSendRequest = z.infer<typeof ChatSendRequestSchema>;

export const ChatSendResponseSchema = z
  .object({
    message: Wp14bChatMessageViewSchema,
    recentMessagesLastMinute: NonNegInt,
  })
  .strict();
export type ChatSendResponse = z.infer<typeof ChatSendResponseSchema>;

export const ChatReportRequestSchema = z
  .object({
    targetPlayerId: Id,
    messageId: PosInt.optional(),
    reason: z.string().trim().min(1).max(200),
  })
  .strict();
export type ChatReportRequest = z.infer<typeof ChatReportRequestSchema>;

export const ChatReportResponseSchema = z
  .object({
    reportId: PosInt,
    status: z.literal('RECORDED'),
  })
  .strict();
export type ChatReportResponse = z.infer<typeof ChatReportResponseSchema>;

/* -------------------------------------------------------------------------- */
/* 5. Long-term events                                                         */
/* -------------------------------------------------------------------------- */

export const Wp14bEventWindowSchema = z
  .object({
    key: z.string().min(1),
    label: z.string().min(1),
    open: z.boolean(),
    startsAt: Timestamp,
    endsAt: Timestamp,
    description: z.string().min(1),
  })
  .strict();
export type Wp14bEventWindow = z.infer<typeof Wp14bEventWindowSchema>;

export const Wp14bCalendarEventSchema = z
  .object({
    key: z.enum(['money_god', 'anniversary', 'national_day']),
    label: z.string().min(1),
    year: PosInt,
    at: Timestamp,
    active: z.boolean(),
  })
  .strict();
export type Wp14bCalendarEvent = z.infer<typeof Wp14bCalendarEventSchema>;

export const Wp14bEventOfferSchema = z
  .object({
    eventKey: z.string().min(1),
    title: z.string().min(1),
    description: z.string().min(1),
    periodKey: z.string().min(1),
    slotKey: z.string().min(1),
    claimable: z.boolean(),
    claimed: z.boolean(),
    reason: OptStr,
    rawRewards: z.array(Wp14bRawRewardSchema).default([]),
  })
  .strict();
export type Wp14bEventOffer = z.infer<typeof Wp14bEventOfferSchema>;

export const Wp14bRankingEntrySchema = z
  .object({
    rankingType: PosInt,
    name: z.string().min(1),
    requirementId: NonNegInt,
    requirement: NonNegInt,
    score: NonNegInt,
    rank: PosInt.nullable(),
    award: NonNegInt.nullable(),
    available: z.boolean(),
    claimable: z.boolean(),
    claimed: z.boolean(),
    reason: OptStr,
  })
  .strict();
export type Wp14bRankingEntry = z.infer<typeof Wp14bRankingEntrySchema>;

export const EventStateResponseSchema = z
  .object({
    serverTime: Timestamp,
    dateKey: z.string().min(1),
    weekday: z.number().int().min(0).max(6),
    weekIndex: PosInt,
    elapsedDays: NonNegInt,
    windows: z.array(Wp14bEventWindowSchema),
    calendars: z.array(Wp14bCalendarEventSchema),
    multipliers: z.object({
      sealDevilRewardPct: NonNegInt,
      anniversary: PosInt,
      festival: PosInt,
      moneyGod: PosInt,
    }),
    profile: Wp14bSocialProfileSchema,
    offers: z.array(Wp14bEventOfferSchema),
    rankings: z.array(Wp14bRankingEntrySchema),
  })
  .strict();
export type EventStateResponse = z.infer<typeof EventStateResponseSchema>;

export const SevenDaysClaimRequestSchema = z
  .object({
    day: z.number().int().min(1).max(7),
    variant: z.enum(WP14B_SEVEN_DAY_VARIANTS).default('STANDARD'),
  })
  .strict();
export type SevenDaysClaimRequest = z.infer<typeof SevenDaysClaimRequestSchema>;

export const NewbieClaimParamsSchema = z.object({ kind: z.enum(WP14B_NEWBIE_KINDS) }).strict();
export type NewbieClaimParams = z.infer<typeof NewbieClaimParamsSchema>;

export const NewbieClaimRequestSchema = z
  .object({
    day: z.number().int().min(1).max(7).optional(),
    id: PosInt.optional(),
  })
  .strict();
export type NewbieClaimRequest = z.infer<typeof NewbieClaimRequestSchema>;

export const LevelClaimRequestSchema = z.object({ level: PosInt }).strict();
export type LevelClaimRequest = z.infer<typeof LevelClaimRequestSchema>;

export const DayClaimRequestSchema = z.object({ day: PosInt }).strict();
export type DayClaimRequest = z.infer<typeof DayClaimRequestSchema>;

export const EverydayLoginClaimRequestSchema = z.object({ id: PosInt }).strict();
export type EverydayLoginClaimRequest = z.infer<typeof EverydayLoginClaimRequestSchema>;

export const OnlineClaimRequestSchema = z.object({ templateId: PosInt }).strict();
export type OnlineClaimRequest = z.infer<typeof OnlineClaimRequestSchema>;

export const OnlineLotteryDrawRequestSchema = z
  .object({ templateId: PosInt.optional() })
  .strict();
export type OnlineLotteryDrawRequest = z.infer<typeof OnlineLotteryDrawRequestSchema>;

export const WeekendLotteryDrawRequestSchema = z.object({}).strict();
export const ReturnClaimRequestSchema = z.object({ level: PosInt }).strict();
export type ReturnClaimRequest = z.infer<typeof ReturnClaimRequestSchema>;

export const NewYearCheckinClaimRequestSchema = z
  .object({ rank: z.number().int().min(1).max(21) })
  .strict();
export type NewYearCheckinClaimRequest = z.infer<typeof NewYearCheckinClaimRequestSchema>;

export const NewYearReturnClaimRequestSchema = z.object({ id: PosInt }).strict();
export type NewYearReturnClaimRequest = z.infer<typeof NewYearReturnClaimRequestSchema>;

export const RegisterClaimRequestSchema = z
  .object({
    track: z.enum(WP14B_REGISTER_TRACKS).default('STANDARD'),
    awardId: PosInt,
  })
  .strict();
export type RegisterClaimRequest = z.infer<typeof RegisterClaimRequestSchema>;

export const CheckinClaimRequestSchema = z
  .object({
    track: z.enum(WP14B_CHECKIN_TRACKS),
    day: PosInt,
  })
  .strict();
export type CheckinClaimRequest = z.infer<typeof CheckinClaimRequestSchema>;

export const DailyRankingClaimRequestSchema = z.object({ rankingType: PosInt }).strict();
export type DailyRankingClaimRequest = z.infer<typeof DailyRankingClaimRequestSchema>;

export const NonPaidEventClaimRequestSchema = z.object({}).strict();

export const EventClaimResponseSchema = z
  .object({
    eventKey: z.string().min(1),
    periodKey: z.string().min(1),
    slotKey: z.string().min(1),
    message: z.string().min(1),
    rawRewards: z.array(Wp14bRawRewardSchema),
    rewards: RewardListSchema,
    reputationGained: NonNegInt,
    friendExpGained: NonNegInt,
    mailId: PosInt.optional(),
    profile: Wp14bSocialProfileSchema,
    playerState: PlayerStateResponseSchema,
  })
  .strict();
export type EventClaimResponse = z.infer<typeof EventClaimResponseSchema>;

export const EventDrawResultSchema = EventClaimResponseSchema.extend({
    result: z
      .object({
        id: PosInt,
        label: z.string().min(1),
        weight: PosInt,
      })
      .strict(),
  })
  .strict();
export type EventDrawResult = z.infer<typeof EventDrawResultSchema>;
