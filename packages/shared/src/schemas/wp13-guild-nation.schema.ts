/**
 * Phase 9.5 WP13：同盟 / 国战 47 城 / 天梯 / 乱斗 / 要塞 / 驰援 / 争霸赛 /
 * 积分赛 / 神将榜投影 的共享契约。
 *
 * 所有写玩法均以服务端为准：本文件的响应结构会被服务端 Zod 校验，并由客户端
 * 复用同一 Schema 解析 HTTP 响应。
 */
import { z } from 'zod';
import { BattleReportSchema } from '../battle/types.js';
import { PlayerStateResponseSchema, RewardListSchema, TimestampSchema } from './api.schema.js';
import { RewardSchema } from './tables.schema.js';

const Id = z.string().min(1).max(128);
const NonNegInt = z.number().int().min(0);
const PosInt = z.number().int().positive();
const NonNegNumber = z.number().nonnegative();

export const WP13_GUILD_ROLES = ['LEADER', 'OFFICER', 'ELITE', 'MEMBER'] as const;
export type Wp13GuildRole = (typeof WP13_GUILD_ROLES)[number];

export const WP13_JOIN_POLICIES = ['OPEN', 'APPROVAL'] as const;
export type Wp13JoinPolicy = (typeof WP13_JOIN_POLICIES)[number];

export const WP13_DONATION_RESOURCES = ['COPPER', 'GOLD', 'SPIRIT'] as const;
export type Wp13DonationResource = (typeof WP13_DONATION_RESOURCES)[number];

export const WP13_LADDER_COLORS = ['GREY', 'WHITE', 'GREEN', 'BLUE', 'PURPLE', 'ORANGE', 'RED'] as const;
export type Wp13LadderColor = (typeof WP13_LADDER_COLORS)[number];

export const WP13_CLAIM_TYPES = [
  'guild_task',
  'nation_settle',
  'ladder_daily',
  'ladder_season',
  'brawl_win',
  'brawl_streak',
  'brawl_rank',
  'assault_level',
  'assault_daily',
  'pointrace_refresh',
  'pointrace_claim',
  'arena_chest',
  'rescue_daily',
  'rescue_exchange',
] as const;
export type Wp13ClaimType = (typeof WP13_CLAIM_TYPES)[number];

/* --------------------------- 配置表容器 ---------------------------------- */

export const Wp13TableRowSchema = z.record(z.string(), z.unknown());
export type Wp13TableRow = z.infer<typeof Wp13TableRowSchema>;

export const Wp13CatalogSchema = z
  .object({
    schemaVersion: z.literal(1),
    meta: z.record(z.string(), z.unknown()),
    tables: z.record(z.string(), z.array(Wp13TableRowSchema)),
  })
  .superRefine((catalog, ctx) => {
    // ref: docs/plans/PARITY-F05-RESCUE-TASK-LIST.md §4.1 7 张驰援表行数锁定 + 显式 Zod 行 schema。
    for (const [name, expected] of Object.entries(WP13_RESCUE_TABLE_COUNTS)) {
      const rows = catalog.tables[name];
      if (!rows) {
        ctx.addIssue({ code: 'custom', path: ['tables', name], message: `缺少驰援配置表 ${name}` });
        continue;
      }
      if (rows.length !== expected) {
        ctx.addIssue({
          code: 'custom',
          path: ['tables', name],
          message: `${name}: 期望 ${expected} 行，实际 ${rows.length} 行`,
        });
      }
      const rowSchema =
        WP13_RESCUE_ROW_SCHEMAS[name as keyof typeof WP13_RESCUE_TABLE_COUNTS];
      for (let index = 0; index < rows.length; index += 1) {
        const parsed = rowSchema.safeParse(rows[index]);
        if (!parsed.success) {
          ctx.addIssue({
            code: 'custom',
            path: ['tables', name, index],
            message: `${name}[${index}] 字段不合法：${parsed.error.issues[0]?.message ?? 'unknown'}`,
          });
          break;
        }
      }
    }
  });
export type Wp13Catalog = z.infer<typeof Wp13CatalogSchema>;

/* ------------------------------ 同盟 ------------------------------------- */

export const Wp13GuildSummarySchema = z.object({
  id: Id,
  name: z.string().min(1).max(24),
  tag: z.string().max(8),
  description: z.string().max(160),
  leaderPlayerId: Id,
  leaderName: z.string().min(1),
  joinPolicy: z.enum(WP13_JOIN_POLICIES),
  level: PosInt,
  exp: NonNegInt,
  expToNext: PosInt,
  contribution: NonNegInt,
  reputation: NonNegInt,
  memberCount: NonNegInt,
  capacity: PosInt,
  createdAt: TimestampSchema,
  updatedAt: TimestampSchema,
});
export type Wp13GuildSummary = z.infer<typeof Wp13GuildSummarySchema>;

export const Wp13GuildMemberSchema = z.object({
  playerId: Id,
  name: z.string().min(1),
  level: PosInt,
  role: z.enum(WP13_GUILD_ROLES),
  contribution: NonNegInt,
  joinedAt: TimestampSchema,
});
export type Wp13GuildMember = z.infer<typeof Wp13GuildMemberSchema>;

export const Wp13GuildTechSchema = z.object({
  id: z.number().int().positive(),
  name: z.string().min(1),
  description: z.string(),
  level: NonNegInt,
  nextLevel: PosInt,
  nextRequirement: PosInt.nullable(),
  maxLevel: PosInt,
});
export type Wp13GuildTech = z.infer<typeof Wp13GuildTechSchema>;

export const Wp13GuildTaskSchema = z.object({
  id: Id,
  title: z.string().min(1),
  description: z.string(),
  progress: NonNegInt,
  target: PosInt,
  claimable: z.boolean(),
  claimed: z.boolean(),
  rewards: RewardListSchema,
});
export type Wp13GuildTask = z.infer<typeof Wp13GuildTaskSchema>;

export const Wp13GuildApplicationSchema = z.object({
  id: Id,
  guildId: Id,
  playerId: Id,
  playerName: z.string().min(1),
  status: z.enum(['PENDING', 'APPROVED', 'REJECTED']),
  createdAt: TimestampSchema,
});
export type Wp13GuildApplication = z.infer<typeof Wp13GuildApplicationSchema>;

export const Wp13GuildStateResponseSchema = z.object({
  guild: Wp13GuildSummarySchema.nullable(),
  membership: z
    .object({
      role: z.enum(WP13_GUILD_ROLES),
      contribution: NonNegInt,
      donationsToday: NonNegInt,
      donationsLimit: PosInt,
      canManage: z.boolean(),
    })
    .nullable(),
  members: z.array(Wp13GuildMemberSchema),
  techs: z.array(Wp13GuildTechSchema),
  tasks: z.array(Wp13GuildTaskSchema),
  applications: z.array(Wp13GuildApplicationSchema),
  pendingApplicationGuildId: Id.nullable(),
});
export type Wp13GuildStateResponse = z.infer<typeof Wp13GuildStateResponseSchema>;

export const Wp13GuildListResponseSchema = z.object({
  guilds: z.array(Wp13GuildSummarySchema),
});
export type Wp13GuildListResponse = z.infer<typeof Wp13GuildListResponseSchema>;

export const Wp13CreateGuildRequestSchema = z
  .object({
    name: z.string().trim().min(2).max(24),
    tag: z.string().trim().max(8).optional(),
    description: z.string().trim().max(160).optional(),
    joinPolicy: z.enum(WP13_JOIN_POLICIES).optional(),
  })
  .strict();
export type Wp13CreateGuildRequest = z.infer<typeof Wp13CreateGuildRequestSchema>;

export const Wp13JoinGuildRequestSchema = z.object({}).strict();
export type Wp13JoinGuildRequest = z.infer<typeof Wp13JoinGuildRequestSchema>;

export const Wp13JoinGuildResponseSchema = z.object({
  status: z.enum(['JOINED', 'PENDING']),
  guild: Wp13GuildSummarySchema,
  state: Wp13GuildStateResponseSchema,
});
export type Wp13JoinGuildResponse = z.infer<typeof Wp13JoinGuildResponseSchema>;

export const Wp13UpdateMemberRoleRequestSchema = z
  .object({
    role: z.enum(['OFFICER', 'ELITE', 'MEMBER']),
  })
  .strict();
export type Wp13UpdateMemberRoleRequest = z.infer<typeof Wp13UpdateMemberRoleRequestSchema>;

export const Wp13GuildMemberActionResponseSchema = z.object({
  ok: z.literal(true),
  state: Wp13GuildStateResponseSchema,
});
export type Wp13GuildMemberActionResponse = z.infer<typeof Wp13GuildMemberActionResponseSchema>;

export const Wp13DonateGuildRequestSchema = z
  .object({
    resource: z.enum(WP13_DONATION_RESOURCES),
    amount: z.number().int().min(100).max(100_000),
  })
  .strict();
export type Wp13DonateGuildRequest = z.infer<typeof Wp13DonateGuildRequestSchema>;

export const Wp13DonateGuildResponseSchema = z.object({
  guild: Wp13GuildSummarySchema,
  contributionGained: PosInt,
  guildExpGained: PosInt,
  donationsToday: PosInt,
  donationsLimit: PosInt,
  resource: z.enum(WP13_DONATION_RESOURCES),
  amount: PosInt,
  playerState: PlayerStateResponseSchema,
});
export type Wp13DonateGuildResponse = z.infer<typeof Wp13DonateGuildResponseSchema>;

export const Wp13UpgradeTechResponseSchema = z.object({
  guild: Wp13GuildSummarySchema,
  tech: Wp13GuildTechSchema,
  contributionSpent: PosInt,
  previousLevel: NonNegInt,
});
export type Wp13UpgradeTechResponse = z.infer<typeof Wp13UpgradeTechResponseSchema>;

export const Wp13ClaimRewardResponseSchema = z.object({
  claimType: z.enum(WP13_CLAIM_TYPES),
  claimKey: Id,
  rewards: RewardListSchema,
  playerState: PlayerStateResponseSchema,
});
export type Wp13ClaimRewardResponse = z.infer<typeof Wp13ClaimRewardResponseSchema>;

export const Wp13GuildTaskClaimResponseSchema = Wp13ClaimRewardResponseSchema.extend({
  task: Wp13GuildTaskSchema,
  guild: Wp13GuildSummarySchema,
});
export type Wp13GuildTaskClaimResponse = z.infer<typeof Wp13GuildTaskClaimResponseSchema>;

export const Wp13GuildRankingEntrySchema = z.object({
  rank: PosInt,
  guildId: Id,
  name: z.string().min(1),
  tag: z.string(),
  level: PosInt,
  exp: NonNegInt,
  contribution: NonNegInt,
  reputation: NonNegInt,
  memberCount: NonNegInt,
});
export type Wp13GuildRankingEntry = z.infer<typeof Wp13GuildRankingEntrySchema>;

export const Wp13GuildRankingResponseSchema = z.object({
  entries: z.array(Wp13GuildRankingEntrySchema),
});
export type Wp13GuildRankingResponse = z.infer<typeof Wp13GuildRankingResponseSchema>;

/* ------------------------------ 国战 ------------------------------------- */

export const Wp13NationCitySchema = z.object({
  id: PosInt,
  mapId: PosInt,
  type: z.number().int(),
  side: z.number().int(),
  name: z.string().min(1),
  icon: z.string(),
  baseDefence: NonNegInt,
  effectiveDefence: NonNegInt,
  adjacentCityIds: z.array(PosInt),
  ownerGuildId: Id.nullable(),
  ownerGuildName: z.string().nullable(),
  ownerPlayerId: Id.nullable(),
  ownerPlayerName: z.string().nullable(),
  garrison: NonNegInt,
  captureCount: NonNegInt,
  capturedAt: TimestampSchema.nullable(),
  settledToday: z.boolean(),
});
export type Wp13NationCity = z.infer<typeof Wp13NationCitySchema>;

export const Wp13NationStateResponseSchema = z.object({
  seasonKey: z.string().min(1),
  dateKey: z.string().min(1),
  map: z.object({ id: PosInt, name: z.string().min(1), desc: z.string() }),
  cities: z.array(Wp13NationCitySchema),
  cards: z.array(
    z.object({
      id: PosInt,
      name: z.string().min(1),
      type: z.number().int(),
      desc: z.string(),
      resource: NonNegInt,
      time: NonNegInt,
      idSkill: NonNegInt.optional(),
      owned: NonNegInt.optional(),
    }),
  ),
  events: z.array(
    z.object({
      id: PosInt,
      day: PosInt,
      eventId: PosInt,
      name: z.string(),
      openNow: z.boolean().optional(),
      personalContribution: NonNegInt.optional(),
      personalKills: NonNegInt.optional(),
    }),
  ),
  profile: z
    .object({
      resource: NonNegInt,
      stationCityId: PosInt.nullable(),
      movingToCityId: PosInt.nullable(),
      moveFromCityId: PosInt.nullable(),
      moveArriveAt: TimestampSchema.nullable(),
      awaitingRevive: z.boolean(),
      ownedCards: z.array(
        z.object({ cardId: PosInt, count: NonNegInt }).strict(),
      ),
    })
    .strict()
    .optional(),
  myGuildId: Id.nullable(),
  myContribution: NonNegInt,
  myReputation: NonNegInt,
  myWins: NonNegInt,
  myLosses: NonNegInt,
  ownedCityCount: NonNegInt,
  cardSets: z
    .array(z.object({ setId: PosInt, cardIds: z.array(PosInt) }).strict())
    .optional(),
});
export type Wp13NationStateResponse = z.infer<typeof Wp13NationStateResponseSchema>;

export const Wp13NationBattleRequestSchema = z
  .object({
    fromCityId: PosInt.nullable().optional(),
    requestId: z.string().min(1).max(64).optional(),
    cardIds: z.array(PosInt).max(5).optional(),
  })
  .strict();
export type Wp13NationBattleRequest = z.infer<typeof Wp13NationBattleRequestSchema>;

export const Wp13NationBattleResponseSchema = z.object({
  city: Wp13NationCitySchema,
  won: z.boolean(),
  seed: NonNegInt,
  attackPower: PosInt,
  defensePower: PosInt,
  contributionGained: NonNegInt,
  reputationGained: NonNegInt,
  rewards: RewardListSchema,
  usedCards: z.array(PosInt).optional(),
  battleReport: BattleReportSchema.optional(),
  replayId: Id.optional(),
  eventBonusContribution: NonNegInt.optional(),
  eventBonusReputation: NonNegInt.optional(),
  playerState: PlayerStateResponseSchema,
});
export type Wp13NationBattleResponse = z.infer<typeof Wp13NationBattleResponseSchema>;

export const Wp13NationMarchRequestSchema = z
  .object({ cityId: PosInt })
  .strict();
export type Wp13NationMarchRequest = z.infer<typeof Wp13NationMarchRequestSchema>;

export const Wp13NationMarchResponseSchema = z.object({
  fromCityId: PosInt,
  toCityId: PosInt,
  moveSeconds: PosInt,
  arriveAt: TimestampSchema,
  profile: z.object({
    resource: NonNegInt,
    stationCityId: PosInt.nullable(),
    movingToCityId: PosInt.nullable(),
    moveFromCityId: PosInt.nullable(),
    moveArriveAt: TimestampSchema.nullable(),
    awaitingRevive: z.boolean(),
    ownedCards: z.array(z.object({ cardId: PosInt, count: NonNegInt }).strict()),
  }),
});
export type Wp13NationMarchResponse = z.infer<typeof Wp13NationMarchResponseSchema>;

export const Wp13NationCardCraftRequestSchema = z
  .object({ cardId: PosInt, count: z.number().int().min(1).max(5) })
  .strict();
export type Wp13NationCardCraftRequest = z.infer<typeof Wp13NationCardCraftRequestSchema>;

export const Wp13NationCardCraftResponseSchema = z.object({
  cardId: PosInt,
  count: PosInt,
  resourceCost: NonNegInt,
  resource: NonNegInt,
  owned: NonNegInt,
  playerState: PlayerStateResponseSchema,
});
export type Wp13NationCardCraftResponse = z.infer<typeof Wp13NationCardCraftResponseSchema>;

export const Wp13NationCardUseRequestSchema = z
  .object({ cityId: PosInt.nullable().optional() })
  .strict();
export type Wp13NationCardUseRequest = z.infer<typeof Wp13NationCardUseRequestSchema>;

export const Wp13NationCardUseResponseSchema = z.object({
  cardId: PosInt,
  owned: NonNegInt,
  message: z.string(),
  profile: Wp13NationMarchResponseSchema.shape.profile,
  playerState: PlayerStateResponseSchema,
});
export type Wp13NationCardUseResponse = z.infer<typeof Wp13NationCardUseResponseSchema>;

export const Wp13NationGarrisonRequestSchema = z
  .object({
    troops: z.number().int().min(100).max(1_000_000),
  })
  .strict();
export type Wp13NationGarrisonRequest = z.infer<typeof Wp13NationGarrisonRequestSchema>;

export const Wp13NationGarrisonResponseSchema = z.object({
  city: Wp13NationCitySchema,
  troopsAdded: PosInt,
  copperCost: NonNegInt,
  playerState: PlayerStateResponseSchema,
});
export type Wp13NationGarrisonResponse = z.infer<typeof Wp13NationGarrisonResponseSchema>;

/* ------------------------- 国家荣耀抽卡（FameHallUI） --------------------- */

export const Wp13NationFameItemSchema = z.object({
  id: PosInt,
  idChest: PosInt,
  param0: NonNegInt,
  param1: NonNegInt,
  treasureType: NonNegInt,
  fragment: NonNegInt,
  fragmentMax: NonNegInt,
  isWhole: z.boolean(),
  isSpecial: z.boolean(),
  isReserve: z.boolean(),
  isVisible: z.boolean(),
  weight: NonNegInt,
  quality: NonNegInt,
  fragmentNum: NonNegInt.optional(),
  finished: z.boolean().optional(),
});
export type Wp13NationFameItem = z.infer<typeof Wp13NationFameItemSchema>;

export const Wp13NationFameChestSchema = z.object({
  id: PosInt,
  cost: NonNegInt,
  requireRank: NonNegInt,
  desc: NonNegInt,
  isOpen: z.boolean(),
  unlocked: z.boolean(),
  items: z.array(Wp13NationFameItemSchema),
});
export type Wp13NationFameChest = z.infer<typeof Wp13NationFameChestSchema>;

export const Wp13NationFameSlotSchema = z.object({
  slot: z.number().int().min(1).max(9),
  itemId: PosInt,
  quality: NonNegInt,
  isWhole: z.boolean(),
  param0: NonNegInt,
  param1: NonNegInt,
  treasureType: NonNegInt,
  fragment: NonNegInt,
  fragmentMax: NonNegInt,
});
export type Wp13NationFameSlot = z.infer<typeof Wp13NationFameSlotSchema>;

export const Wp13NationFameStateResponseSchema = z.object({
  seasonKey: z.string().min(1),
  dateKey: z.string().min(1),
  reputation: NonNegInt,
  contribution: NonNegInt,
  gold: NonNegInt,
  chests: z.array(Wp13NationFameChestSchema),
  removeCosts: z.array(z.object({ count: NonNegInt, cost: NonNegInt }).strict()),
  fragments: z.array(
    z
      .object({
        itemId: PosInt,
        fragmentNum: NonNegInt,
        fragmentMax: NonNegInt,
        finished: z.boolean(),
      })
      .strict(),
  ),
  session: z
    .object({ chestId: PosInt, cards: z.array(Wp13NationFameSlotSchema) })
    .nullable(),
});
export type Wp13NationFameStateResponse = z.infer<typeof Wp13NationFameStateResponseSchema>;

/** 请求级幂等键（可选）：弱网重试携带同一 requestId 时服务端回放首次响应，不重复扣费/发奖（TD-SRV-052）。 */
export const Wp13RequestIdSchema = z.string().trim().min(1).max(64).optional();

export const Wp13NationFameStartRequestSchema = z
  .object({ chestId: PosInt, requestId: Wp13RequestIdSchema })
  .strict();
export type Wp13NationFameStartRequest = z.infer<typeof Wp13NationFameStartRequestSchema>;

export const Wp13NationFameStartResponseSchema = z.object({
  chestId: PosInt,
  cost: NonNegInt,
  items: z.array(Wp13NationFameSlotSchema),
  contribution: NonNegInt,
  gold: NonNegInt,
  playerState: PlayerStateResponseSchema,
});
export type Wp13NationFameStartResponse = z.infer<typeof Wp13NationFameStartResponseSchema>;

export const Wp13NationFameDrawRequestSchema = z
  .object({
    removecards: z.array(z.number().int().min(1).max(9)).max(9),
    n: z.number().int().min(-1).max(9),
    requestId: Wp13RequestIdSchema,
  })
  .strict();
export type Wp13NationFameDrawRequest = z.infer<typeof Wp13NationFameDrawRequestSchema>;

export const Wp13NationFameDrawResponseSchema = z.object({
  slot: z.number().int().min(1).max(9),
  itemId: PosInt,
  goldCost: NonNegInt,
  isWhole: z.boolean(),
  fragment: z
    .object({
      itemId: PosInt,
      fragmentNum: NonNegInt,
      fragmentMax: NonNegInt,
      finished: z.boolean(),
    })
    .nullable(),
  reward: RewardSchema.nullable(),
  contribution: NonNegInt,
  gold: NonNegInt,
  playerState: PlayerStateResponseSchema,
});
export type Wp13NationFameDrawResponse = z.infer<typeof Wp13NationFameDrawResponseSchema>;

/* ----------------------------- 幻影部队 ---------------------------------- */

export const Wp13NationPhantomSchema = z.object({
  id: Id,
  cityId: PosInt,
  phantomTimesBefore: NonNegInt,
  createdAt: TimestampSchema,
  expiresAt: TimestampSchema,
  status: z.string().min(1),
});
export type Wp13NationPhantom = z.infer<typeof Wp13NationPhantomSchema>;

export const Wp13NationPhantomStateResponseSchema = z.object({
  seasonKey: z.string().min(1),
  phantomTimes: NonNegInt,
  nextPhantomTime: NonNegInt,
  cost: NonNegInt,
  cooldownRemainingMs: NonNegInt,
  maxPerCity: NonNegInt,
  cities: z.array(
    z.object({ cityId: PosInt, myCount: NonNegInt, maxCount: NonNegInt }).strict(),
  ),
  phantoms: z.array(Wp13NationPhantomSchema),
  gold: NonNegInt,
  playerState: PlayerStateResponseSchema,
});
export type Wp13NationPhantomStateResponse = z.infer<typeof Wp13NationPhantomStateResponseSchema>;

export const Wp13NationPhantomSummonRequestSchema = z
  .object({ cityId: PosInt, requestId: Wp13RequestIdSchema })
  .strict();
export type Wp13NationPhantomSummonRequest = z.infer<typeof Wp13NationPhantomSummonRequestSchema>;

export const Wp13NationPhantomSummonResponseSchema = z.object({
  phantom: Wp13NationPhantomSchema,
  cost: NonNegInt,
  phantomTimes: NonNegInt,
  nextPhantomTime: NonNegInt,
  gold: NonNegInt,
  playerState: PlayerStateResponseSchema,
});
export type Wp13NationPhantomSummonResponse = z.infer<typeof Wp13NationPhantomSummonResponseSchema>;

/* ------------------------------ 天梯 ------------------------------------- */

export const Wp13LadderTierSchema = z.object({
  id: PosInt,
  name: z.string().min(1),
  color: z.string().min(1),
  minScore: NonNegInt,
  maxScore: NonNegInt,
});
export type Wp13LadderTier = z.infer<typeof Wp13LadderTierSchema>;

export const Wp13LadderProfileSchema = z.object({
  playerId: Id,
  seasonKey: z.string().min(1),
  score: NonNegInt,
  wins: NonNegInt,
  losses: NonNegInt,
  streak: NonNegInt,
  bestStreak: NonNegInt,
  matchesToday: NonNegInt,
  lastMatchDate: z.string().nullable(),
  rank: PosInt,
  tier: Wp13LadderTierSchema,
  dailyClaimed: z.boolean(),
  seasonClaimed: z.boolean(),
});
export type Wp13LadderProfile = z.infer<typeof Wp13LadderProfileSchema>;

export const Wp13LadderStateResponseSchema = z.object({
  seasonKey: z.string().min(1),
  profile: Wp13LadderProfileSchema,
  tiers: z.array(Wp13LadderTierSchema),
  ranking: z.array(
    z.object({
      rank: PosInt,
      playerId: Id,
      name: z.string().min(1),
      level: PosInt,
      score: NonNegInt,
      tierName: z.string().min(1),
    }),
  ),
  recentMatches: z.array(
    z.object({
      id: Id,
      opponentName: z.string().min(1),
      opponentKind: z.enum(['PLAYER', 'BOT']),
      won: z.boolean(),
      scoreDelta: z.number().int(),
      createdAt: TimestampSchema,
    }),
  ),
  dailyChallengeReward: RewardListSchema,
  dailyClaimed: z.boolean(),
  seasonClaimed: z.boolean(),
});
export type Wp13LadderStateResponse = z.infer<typeof Wp13LadderStateResponseSchema>;

export const Wp13LadderMatchRequestSchema = z
  .object({
    opponentId: Id.nullable().optional(),
    requestId: z.string().min(1).max(64).optional(),
  })
  .strict();
export type Wp13LadderMatchRequest = z.infer<typeof Wp13LadderMatchRequestSchema>;

export const Wp13LadderMatchResponseSchema = z.object({
  matchId: Id,
  won: z.boolean(),
  seed: NonNegInt,
  opponent: z.object({
    id: Id,
    name: z.string().min(1),
    kind: z.enum(['PLAYER', 'BOT']),
    score: NonNegInt,
    power: PosInt,
  }),
  scoreBefore: NonNegInt,
  scoreAfter: NonNegInt,
  scoreDelta: z.number().int(),
  rewards: RewardListSchema,
  playerState: PlayerStateResponseSchema,
  profile: Wp13LadderProfileSchema,
  battleReport: BattleReportSchema,
  replayId: Id,
});
export type Wp13LadderMatchResponse = z.infer<typeof Wp13LadderMatchResponseSchema>;

export const Wp13LadderClaimRequestSchema = z
  .object({
    kind: z.enum(['DAILY', 'SEASON']),
  })
  .strict();
export type Wp13LadderClaimRequest = z.infer<typeof Wp13LadderClaimRequestSchema>;

export const Wp13LadderClaimResponseSchema = z.object({
  kind: z.enum(['DAILY', 'SEASON']),
  claimKey: Id,
  rewards: RewardListSchema,
  playerState: PlayerStateResponseSchema,
  profile: Wp13LadderProfileSchema,
});
export type Wp13LadderClaimResponse = z.infer<typeof Wp13LadderClaimResponseSchema>;

/* ------------------------------ 乱斗 ------------------------------------- */

export const Wp13BrawlProfileSchema = z.object({
  dateKey: z.string().min(1),
  roundNo: NonNegInt,
  roundTotal: PosInt,
  wins: NonNegInt,
  streak: NonNegInt,
  bestStreak: NonNegInt,
  score: NonNegInt,
  heartenLevel: NonNegInt,
  active: z.boolean(),
  finished: z.boolean(),
  rankPreview: PosInt,
  winClaimed: z.boolean(),
  streakClaimed: z.boolean(),
  rankClaimed: z.boolean(),
});
export type Wp13BrawlProfile = z.infer<typeof Wp13BrawlProfileSchema>;

export const Wp13BrawlStateResponseSchema = z.object({
  profile: Wp13BrawlProfileSchema,
  heartenMaxLevel: PosInt,
  heartenCost: NonNegInt,
  rewards: z.object({
    win: RewardListSchema,
    streak: RewardListSchema,
    rank: RewardListSchema,
  }),
});
export type Wp13BrawlStateResponse = z.infer<typeof Wp13BrawlStateResponseSchema>;

export const Wp13BrawlFightRequestSchema = z
  .object({
    requestId: z.string().min(1).max(64).optional(),
  })
  .strict();
export type Wp13BrawlFightRequest = z.infer<typeof Wp13BrawlFightRequestSchema>;

export const Wp13BrawlFightResponseSchema = z.object({
  roundNo: PosInt,
  won: z.boolean(),
  seed: NonNegInt,
  scoreGained: NonNegInt,
  rewards: RewardListSchema,
  playerState: PlayerStateResponseSchema,
  state: Wp13BrawlStateResponseSchema,
  battleReport: BattleReportSchema,
  replayId: Id,
});
export type Wp13BrawlFightResponse = z.infer<typeof Wp13BrawlFightResponseSchema>;

export const Wp13BrawlHeartenResponseSchema = z.object({
  level: PosInt,
  goldCost: NonNegInt,
  effect: z.string(),
  playerState: PlayerStateResponseSchema,
  state: Wp13BrawlStateResponseSchema,
});
export type Wp13BrawlHeartenResponse = z.infer<typeof Wp13BrawlHeartenResponseSchema>;

export const Wp13BrawlClaimRequestSchema = z
  .object({
    kind: z.enum(['WIN', 'STREAK', 'RANK']),
  })
  .strict();
export type Wp13BrawlClaimRequest = z.infer<typeof Wp13BrawlClaimRequestSchema>;

export const Wp13BrawlClaimResponseSchema = z.object({
  kind: z.enum(['WIN', 'STREAK', 'RANK']),
  claimKey: Id,
  rewards: RewardListSchema,
  playerState: PlayerStateResponseSchema,
  state: Wp13BrawlStateResponseSchema,
});
export type Wp13BrawlClaimResponse = z.infer<typeof Wp13BrawlClaimResponseSchema>;

/* ------------------------------ 要塞 ------------------------------------- */

export const Wp13AssaultLevelSchema = z.object({
  level: PosInt,
  unlocked: z.boolean(),
  cleared: z.boolean(),
  bossChance: NonNegInt,
  staminaCost: PosInt,
  scoreTarget: PosInt,
  monsterCount: NonNegInt,
  rewardPreview: RewardListSchema,
});
export type Wp13AssaultLevel = z.infer<typeof Wp13AssaultLevelSchema>;

export const Wp13AssaultStateResponseSchema = z.object({
  seasonKey: z.string().min(1),
  profile: z.object({
    maxLevel: PosInt,
    score: NonNegInt,
    stamina: NonNegInt,
    doubleRemaining: NonNegInt,
    battlesToday: NonNegInt,
  }),
  levels: z.array(Wp13AssaultLevelSchema),
  dailyClaim: z.object({
    claimable: z.boolean(),
    claimed: z.boolean(),
    rewards: RewardListSchema,
  }),
  war: z.object({
    layer: PosInt,
    strongholdsCleared: NonNegInt,
    strongholdTotal: PosInt,
    deadHeroIds: z.array(Id),
    refreshAt: NonNegInt,
    finishReady: z.boolean(),
  }),
});
export type Wp13AssaultStateResponse = z.infer<typeof Wp13AssaultStateResponseSchema>;

export const Wp13AssaultFormationSlotSchema = z
  .object({
    slot: z.number().int().min(0).max(7),
    heroId: Id,
  })
  .strict();
export type Wp13AssaultFormationSlot = z.infer<typeof Wp13AssaultFormationSlotSchema>;

export const Wp13AssaultBattleRequestSchema = z
  .object({
    level: z.number().int().min(1).max(10),
    boss: z.boolean().optional(),
    requestId: z.string().min(1).max(64).optional(),
    formation: z.array(Wp13AssaultFormationSlotSchema).min(1).max(8).optional(),
  })
  .strict();
export type Wp13AssaultBattleRequest = z.infer<typeof Wp13AssaultBattleRequestSchema>;

export const Wp13AssaultBattleResponseSchema = z.object({
  battleId: Id,
  level: PosInt,
  boss: z.boolean(),
  won: z.boolean(),
  monsterType: PosInt,
  seed: NonNegInt,
  scoreGained: NonNegInt,
  doubled: z.boolean(),
  unlockedLevel: PosInt,
  cleared: z.boolean(),
  rewards: RewardListSchema,
  playerState: PlayerStateResponseSchema,
  state: Wp13AssaultStateResponseSchema,
  battleReport: BattleReportSchema.optional(),
  replayId: Id.optional(),
});
export type Wp13AssaultBattleResponse = z.infer<typeof Wp13AssaultBattleResponseSchema>;

export const Wp13AssaultPurchaseRequestSchema = z
  .object({
    requestId: z.string().min(1).max(64).optional(),
  })
  .strict();
export type Wp13AssaultPurchaseRequest = z.infer<typeof Wp13AssaultPurchaseRequestSchema>;

export const Wp13AssaultBuyStaminaResponseSchema = z.object({
  staminaAdded: PosInt,
  goldCost: PosInt,
  playerState: PlayerStateResponseSchema,
  state: Wp13AssaultStateResponseSchema,
});
export type Wp13AssaultBuyStaminaResponse = z.infer<typeof Wp13AssaultBuyStaminaResponseSchema>;

export const Wp13AssaultBuyDoubleResponseSchema = z.object({
  doubleRemaining: PosInt,
  goldCost: PosInt,
  playerState: PlayerStateResponseSchema,
  state: Wp13AssaultStateResponseSchema,
});
export type Wp13AssaultBuyDoubleResponse = z.infer<typeof Wp13AssaultBuyDoubleResponseSchema>;

export const Wp13AssaultReviveRequestSchema = z
  .object({
    heroId: Id,
    requestId: z.string().min(1).max(64).optional(),
  })
  .strict();
export type Wp13AssaultReviveRequest = z.infer<typeof Wp13AssaultReviveRequestSchema>;

export const Wp13AssaultReviveResponseSchema = z.object({
  heroId: Id,
  goldCost: PosInt,
  playerState: PlayerStateResponseSchema,
  state: Wp13AssaultStateResponseSchema,
});
export type Wp13AssaultReviveResponse = z.infer<typeof Wp13AssaultReviveResponseSchema>;

export const Wp13AssaultRefreshResponseSchema = z.object({
  refreshed: z.literal(true),
  state: Wp13AssaultStateResponseSchema,
});
export type Wp13AssaultRefreshResponse = z.infer<typeof Wp13AssaultRefreshResponseSchema>;

export const Wp13AssaultFinishRequestSchema = z
  .object({
    requestId: z.string().min(1).max(64).optional(),
  })
  .strict();
export type Wp13AssaultFinishRequest = z.infer<typeof Wp13AssaultFinishRequestSchema>;

export const Wp13AssaultFinishResponseSchema = z.object({
  finished: z.literal(true),
  layer: PosInt,
  nextLayer: PosInt,
  playerState: PlayerStateResponseSchema,
  state: Wp13AssaultStateResponseSchema,
});
export type Wp13AssaultFinishResponse = z.infer<typeof Wp13AssaultFinishResponseSchema>;

export const Wp13AssaultClaimRequestSchema = z
  .object({
    level: z.number().int().min(1).max(10).optional(),
  })
  .strict();
export type Wp13AssaultClaimRequest = z.infer<typeof Wp13AssaultClaimRequestSchema>;

export const Wp13AssaultClaimResponseSchema = z.object({
  claimType: z.enum(WP13_CLAIM_TYPES),
  claimKey: Id,
  rewards: RewardListSchema,
  playerState: PlayerStateResponseSchema,
  state: Wp13AssaultStateResponseSchema,
});
export type Wp13AssaultClaimResponse = z.infer<typeof Wp13AssaultClaimResponseSchema>;

/* ------------------------------ 积分赛 ----------------------------------- */

export const Wp13PointRaceStateResponseSchema = z.object({
  seasonKey: z.string().min(1),
  profile: z.object({
    points: NonNegInt,
    wins: NonNegInt,
    losses: NonNegInt,
    fightsToday: NonNegInt,
    refreshUsed: NonNegInt,
    level: PosInt,
    rank: PosInt,
    tierReward: RewardListSchema,
    claimableLevel: PosInt,
    claimedLevel: NonNegInt,
  }),
  opponents: z.array(
    z.object({
      id: Id,
      name: z.string().min(1),
      level: PosInt,
      power: PosInt,
    }),
  ),
});
export type Wp13PointRaceStateResponse = z.infer<typeof Wp13PointRaceStateResponseSchema>;

export const Wp13PointRaceChallengeRequestSchema = z
  .object({
    opponentId: Id.nullable().optional(),
    requestId: z.string().min(1).max(64).optional(),
  })
  .strict();
export type Wp13PointRaceChallengeRequest = z.infer<typeof Wp13PointRaceChallengeRequestSchema>;

export const Wp13PointRaceChallengeResponseSchema = z.object({
  matchId: Id,
  won: z.boolean(),
  seed: NonNegInt,
  opponentName: z.string().min(1),
  pointsDelta: z.number().int(),
  rewards: RewardListSchema,
  playerState: PlayerStateResponseSchema,
  state: Wp13PointRaceStateResponseSchema,
  battleReport: BattleReportSchema,
  replayId: Id,
});
export type Wp13PointRaceChallengeResponse = z.infer<typeof Wp13PointRaceChallengeResponseSchema>;

export const Wp13PointRaceRefreshResponseSchema = z.object({
  refreshUsed: PosInt,
  copperCost: PosInt,
  opponents: Wp13PointRaceStateResponseSchema.shape.opponents,
  playerState: PlayerStateResponseSchema,
  state: Wp13PointRaceStateResponseSchema,
});
export type Wp13PointRaceRefreshResponse = z.infer<typeof Wp13PointRaceRefreshResponseSchema>;

export const Wp13PointRaceClaimResponseSchema = z.object({
  claimType: z.literal('pointrace_claim'),
  claimKey: Id,
  level: PosInt,
  rewards: RewardListSchema,
  playerState: PlayerStateResponseSchema,
  state: Wp13PointRaceStateResponseSchema,
});
export type Wp13PointRaceClaimResponse = z.infer<typeof Wp13PointRaceClaimResponseSchema>;

/* -------------------------- 驰援 / 团战 / 争霸赛 ------------------------- */

/* --- 驰援原版 7 张配置表（device seed，行数锁定） --- */
export const WP13_RESCUE_TABLE_COUNTS = Object.freeze({
  rescue_shop_items: 3114,
  rescue_bonus_templates: 40,
  rescue_daily_bonuss: 9,
  rescue_refresh_levelup_chances: 10,
  rescue_resource_templates: 4,
  rescue_settingss: 1,
  rescue_user_armys: 184,
});

/** ref: js-origin/extracted/tables/device/rescue_shop_items.json（0 值字段在 JSON 中省略）。 */
export const RescueShopItemRowSchema = z.object({
  id: PosInt,
  shopid: PosInt,
  quality: NonNegInt.optional(),
  cost_treasure_type: PosInt,
  cost: PosInt,
  /** 缺省 0 在 seed JSON 中省略：0 = 武将卡（param0=general_template），见 device rescue_shop_items id=84。 */
  treasure_type: NonNegInt.optional(),
  param0: NonNegInt.optional(),
  param1: NonNegInt.optional(),
  purchase_limit: NonNegInt.optional(),
  advertisement: NonNegInt.optional(),
});
export const RescueBonusTemplateRowSchema = z.object({
  id: PosInt,
  level: PosInt,
  number: PosInt,
  chance: PosInt,
});
export const RescueDailyBonusRowSchema = z.object({
  id: PosInt,
  rescueid: PosInt,
  day: PosInt,
  treasure_type: PosInt,
  param1: PosInt,
});
export const RescueRefreshLevelupChanceRowSchema = z.object({
  id_levelup: PosInt,
  chance: NonNegInt,
});
export const RescueResourceTemplateRowSchema = z.object({
  id_quality: PosInt,
  treasure_type: PosInt,
  vaule: PosInt,
  quest_cost: NonNegInt,
});
export const RescueSettingsRowSchema = z.object({
  id: PosInt,
  refight_free_times: NonNegInt,
  refresh_free_times: NonNegInt,
  one_click_vip_require: NonNegInt,
  gold_refight: NonNegInt,
  gold_refresh: NonNegInt,
  gold_one_click: NonNegInt,
});
export const RescueUserArmyRowSchema = z.object({
  armyid: PosInt,
});

/** 7 张驰援表的行 schema 映射（供 Wp13CatalogSchema 校验行数与行字段）。 */
export const WP13_RESCUE_ROW_SCHEMAS = {
  rescue_shop_items: RescueShopItemRowSchema,
  rescue_bonus_templates: RescueBonusTemplateRowSchema,
  rescue_daily_bonuss: RescueDailyBonusRowSchema,
  rescue_refresh_levelup_chances: RescueRefreshLevelupChanceRowSchema,
  rescue_resource_templates: RescueResourceTemplateRowSchema,
  rescue_settingss: RescueSettingsRowSchema,
  rescue_user_armys: RescueUserArmyRowSchema,
} as const;

/* --- 驰援响应契约 --- */
export const Wp13RescueSettingsSchema = z.object({
  refightFreeTimes: NonNegInt,
  refreshFreeTimes: NonNegInt,
  oneClickVipRequire: NonNegInt,
  goldRefight: NonNegInt,
  goldRefresh: NonNegInt,
  goldOneClick: NonNegInt,
});

export const Wp13RescueQuestSchema = z.object({
  id: PosInt,
  name: z.string().min(1),
  troopId: NonNegInt,
  battleField: PosInt,
  cleared: z.boolean(),
  /** rescue_bonus_templates.level（1..12），升星后提高。 */
  bonusLevel: PosInt,
  stars: NonNegInt,
  /** 奖励信物档位 = (bonusLevel - 1) / 3 + 1。 */
  tier: PosInt,
  /** 该 bonusLevel 下信物数量区间（rescue_bonus_templates.number 最小/最大）。 */
  bonusMin: NonNegInt,
  bonusMax: NonNegInt,
  rewardPreview: RewardListSchema,
});

export const Wp13RescueShopItemSchema = z.object({
  id: PosInt,
  shopid: PosInt,
  quality: NonNegInt,
  cost_treasure_type: PosInt,
  cost: PosInt,
  /** seed 中缺省为 0（原版 _Treasure.type=0 走 SpecialGetUI 道具展示）。 */
  treasure_type: NonNegInt,
  param0: NonNegInt,
  param1: NonNegInt,
  purchase_limit: NonNegInt,
  advertisement: NonNegInt,
  bought: NonNegInt,
  soldOut: z.boolean(),
});

export const Wp13RescueResourceExchangeRowSchema = z.object({
  id_quality: PosInt,
  treasure_type: PosInt,
  vaule: PosInt,
  quest_cost: NonNegInt,
});

export const Wp13RescueStateResponseSchema = z.object({
  dateKey: z.string().min(1),
  shopId: PosInt,
  quests: z.array(Wp13RescueQuestSchema),
  tokens: z.object({
    green: NonNegInt,
    blue: NonNegInt,
    purple: NonNegInt,
    orange: NonNegInt,
  }),
  dailyClaimable: z.boolean(),
  dailyClaimed: z.boolean(),
  settings: Wp13RescueSettingsSchema,
  shop: z.array(Wp13RescueShopItemSchema),
  resourceExchange: z.array(Wp13RescueResourceExchangeRowSchema),
  dailyBonus: z
    .object({
      day: PosInt,
      treasure_type: PosInt,
      param1: PosInt,
    })
    .nullable(),
  dailyDay: PosInt,
  refreshFreeRemaining: NonNegInt,
  refightFreeRemaining: NonNegInt,
  oneClick: z.object({
    vipRequired: PosInt,
    vipLevel: NonNegInt,
    allowed: z.boolean(),
    goldCost: NonNegInt,
  }),
});
export type Wp13RescueStateResponse = z.infer<typeof Wp13RescueStateResponseSchema>;

export const Wp13RescueChallengeResponseSchema = z.object({
  questId: PosInt,
  won: z.boolean(),
  seed: NonNegInt,
  tokenType: z.enum(['green', 'blue', 'purple', 'orange']),
  tokenGained: NonNegInt,
  rewards: RewardListSchema,
  playerState: PlayerStateResponseSchema,
  state: Wp13RescueStateResponseSchema,
  battleReport: BattleReportSchema,
  replayId: Id,
});
export type Wp13RescueChallengeResponse = z.infer<typeof Wp13RescueChallengeResponseSchema>;

/** 驰援无业务入参写接口（挑战 / 再战 / 一键完成 / 每日嘉奖）的可选请求级幂等体。 */
export const Wp13RescueRequestIdBodySchema = z.object({ requestId: Wp13RequestIdSchema }).strict();
export type Wp13RescueRequestIdBody = z.infer<typeof Wp13RescueRequestIdBodySchema>;

/** 国战城池结算领奖的可选请求级幂等体。 */
export const Wp13NationSettleRequestSchema = z.object({ requestId: Wp13RequestIdSchema }).strict();
export type Wp13NationSettleRequest = z.infer<typeof Wp13NationSettleRequestSchema>;

export const Wp13RescueRefreshRequestSchema = z
  .object({ isGold: z.boolean().optional(), requestId: Wp13RequestIdSchema })
  .strict();
export type Wp13RescueRefreshRequest = z.infer<typeof Wp13RescueRefreshRequestSchema>;
export const Wp13RescueRefreshResponseSchema = z.object({
  state: Wp13RescueStateResponseSchema,
  goldCost: NonNegInt,
  freeUsed: NonNegInt,
  leveledUpQuestIds: z.array(PosInt),
});
export type Wp13RescueRefreshResponse = z.infer<typeof Wp13RescueRefreshResponseSchema>;

export const Wp13RescueQuestBuyRequestSchema = z
  .object({ qualityId: z.number().int().min(1).max(4), requestId: Wp13RequestIdSchema })
  .strict();
export type Wp13RescueQuestBuyRequest = z.infer<typeof Wp13RescueQuestBuyRequestSchema>;
export const Wp13RescueQuestBuyResponseSchema = z.object({
  state: Wp13RescueStateResponseSchema,
  questId: PosInt,
  qualityId: PosInt,
  goldCost: NonNegInt,
  playerState: PlayerStateResponseSchema,
});
export type Wp13RescueQuestBuyResponse = z.infer<typeof Wp13RescueQuestBuyResponseSchema>;

export const Wp13RescueOneClickResponseSchema = z.object({
  state: Wp13RescueStateResponseSchema,
  goldCost: NonNegInt,
  clearedQuestIds: z.array(PosInt),
  playerState: PlayerStateResponseSchema,
});
export type Wp13RescueOneClickResponse = z.infer<typeof Wp13RescueOneClickResponseSchema>;

export const Wp13RescueDailyBonusResponseSchema = z.object({
  claimType: z.literal('rescue_daily'),
  claimKey: Id,
  rewards: RewardListSchema,
  playerState: PlayerStateResponseSchema,
  state: Wp13RescueStateResponseSchema,
});
export type Wp13RescueDailyBonusResponse = z.infer<typeof Wp13RescueDailyBonusResponseSchema>;

export const Wp13RescueShopBuyRequestSchema = z
  .object({ itemId: PosInt, requestId: Wp13RequestIdSchema })
  .strict();
export type Wp13RescueShopBuyRequest = z.infer<typeof Wp13RescueShopBuyRequestSchema>;
export const Wp13RescueShopBuyResponseSchema = z.object({
  state: Wp13RescueStateResponseSchema,
  itemId: PosInt,
  cost: z.object({ treasure_type: PosInt, amount: NonNegInt }),
  rewards: RewardListSchema,
  bought: NonNegInt,
  playerState: PlayerStateResponseSchema,
});
export type Wp13RescueShopBuyResponse = z.infer<typeof Wp13RescueShopBuyResponseSchema>;

export const Wp13RescueResourceExchangeRequestSchema = z
  .object({
    qualityId: z.number().int().min(2).max(4),
    times: z.number().int().min(1).max(9999),
    requestId: Wp13RequestIdSchema,
  })
  .strict();
export type Wp13RescueResourceExchangeRequest = z.infer<typeof Wp13RescueResourceExchangeRequestSchema>;
export const Wp13RescueResourceExchangeResponseSchema = z.object({
  state: Wp13RescueStateResponseSchema,
  qualityId: PosInt,
  times: PosInt,
  cost: z.object({ treasure_type: PosInt, amount: NonNegInt }),
  bonus: z.object({ treasure_type: PosInt, amount: NonNegInt }),
  rewards: RewardListSchema,
  playerState: PlayerStateResponseSchema,
});
export type Wp13RescueResourceExchangeResponse = z.infer<typeof Wp13RescueResourceExchangeResponseSchema>;

export const Wp13TeamfightStateResponseSchema = z.object({
  map: z.object({ id: PosInt, name: z.string().min(1), desc: z.string() }),
  cities: z.array(
    z.object({
      id: PosInt,
      name: z.string().min(1),
      type: z.number().int(),
      side: z.number().int(),
      icon: z.string(),
      adjacentCityIds: z.array(PosInt),
      ownerPlayerId: Id.nullable().optional(),
      garrison: NonNegInt.optional(),
    }),
  ),
  buffers: z.array(
    z.object({
      id: PosInt,
      type: z.number().int(),
      desc: z.string(),
      resource: z.number(),
      rankAttack: z.number(),
      rankDefence: z.number(),
    }),
  ),
  mines: z.array(z.object({ id: PosInt, gatherTime: NonNegInt })),
  turrets: z.array(
    z.object({
      id: PosInt,
      turretCount: NonNegInt,
      lifeDrain: z.number(),
    }),
  ),
  buffCount: NonNegInt,
  shopCount: NonNegInt,
  season: z
    .object({
      key: z.string().min(1),
      signOpen: z.boolean(),
      minLevel: PosInt,
      occupySeconds: PosInt,
    })
    .optional(),
  signed: z.boolean().optional(),
  profile: z
    .object({
      side: z.union([z.literal(2), z.literal(3)]),
      withGuild: z.boolean(),
      guildId: Id.nullable(),
      stationCityId: PosInt,
      movingToCityId: PosInt.nullable(),
      moveArriveAt: NonNegInt.nullable(),
      status: z.union([z.literal(0), z.literal(1), z.literal(4), z.literal(5)]),
      statusUntil: NonNegInt.nullable(),
      minedCount: NonNegInt,
      signedAt: NonNegInt,
    })
    .nullable()
    .optional(),
  shops: z
    .array(
      z.object({
        id: PosInt,
        costHonorPoint: NonNegInt,
        itemTreasureType: NonNegInt,
        itemParam1: NonNegInt,
      }),
    )
    .optional(),
  sideStats: z
    .object({ redResource: NonNegInt, blueResource: NonNegInt })
    .optional(),
});
export type Wp13TeamfightStateResponse = z.infer<typeof Wp13TeamfightStateResponseSchema>;

export const Wp13TeamfightSignRequestSchema = z
  .object({ withGuild: z.boolean().default(false) })
  .strict();
export type Wp13TeamfightSignRequest = z.infer<typeof Wp13TeamfightSignRequestSchema>;

export const Wp13TeamfightSignResponseSchema = z
  .object({
    signed: z.literal(true),
    seasonKey: z.string().min(1),
    side: z.union([z.literal(2), z.literal(3)]),
    basecampCityId: PosInt,
    state: Wp13TeamfightStateResponseSchema,
  })
  .strict();
export type Wp13TeamfightSignResponse = z.infer<typeof Wp13TeamfightSignResponseSchema>;

export const Wp13TeamfightCommandRequestSchema = z
  .object({
    command: z.union([z.literal(1), z.literal(2), z.literal(7), z.literal(8), z.literal(11)]),
    idCity: PosInt.optional(),
    idOther: Id.optional(),
    isGold: z.boolean().optional(),
  })
  .strict();
export type Wp13TeamfightCommandRequest = z.infer<typeof Wp13TeamfightCommandRequestSchema>;

export const Wp13TeamfightCommandResponseSchema = z
  .object({
    command: z.union([z.literal(1), z.literal(2), z.literal(7), z.literal(8), z.literal(11)]),
    seasonKey: z.string().min(1),
    message: z.string(),
    state: Wp13TeamfightStateResponseSchema,
    moved: z
      .object({
        fromCityId: PosInt,
        toCityId: PosInt,
        moveSeconds: PosInt,
        arriveAt: NonNegInt,
      })
      .optional(),
    battle: z
      .object({
        cityId: PosInt,
        opponentPlayerId: Id.nullable(),
        won: z.boolean(),
        seed: NonNegInt,
        battleReport: BattleReportSchema,
        replayId: Id,
        garrisonRemaining: NonNegInt,
        pointGained: NonNegInt,
      })
      .optional(),
    occupy: z
      .object({ cityId: PosInt, completesAt: NonNegInt, seconds: PosInt })
      .optional(),
    mine: z
      .object({
        cityId: PosInt,
        gatherSeconds: PosInt,
        completesAt: NonNegInt,
        sequence: PosInt,
      })
      .optional(),
    smith: z
      .object({
        cityId: PosInt,
        resourceGained: NonNegInt,
        sideResource: NonNegInt,
      })
      .optional(),
  })
  .strict();
export type Wp13TeamfightCommandResponse = z.infer<typeof Wp13TeamfightCommandResponseSchema>;

export const Wp13TeamfightShopBuyRequestSchema = z
  .object({ itemId: PosInt, requestId: Id.optional() })
  .strict();
export type Wp13TeamfightShopBuyRequest = z.infer<typeof Wp13TeamfightShopBuyRequestSchema>;

export const Wp13TeamfightShopBuyResponseSchema = z
  .object({
    operate: z.literal('OK'),
    itemId: PosInt,
    costHonorPoint: NonNegInt,
    honorPointConsumed: NonNegInt,
    honorPointBalance: NonNegInt,
    rewards: RewardListSchema,
    playerState: PlayerStateResponseSchema,
    state: Wp13TeamfightStateResponseSchema,
  })
  .strict();
export type Wp13TeamfightShopBuyResponse = z.infer<typeof Wp13TeamfightShopBuyResponseSchema>;

export const Wp13CraftStateResponseSchema = z.object({
  times: z.array(
    z.object({
      id: PosInt,
      name: z.string(),
      signTime: NonNegInt,
      signOverTime: NonNegInt,
      trialTime: NonNegInt,
      knockoutTime: NonNegInt,
    }),
  ),
  bets: z.array(
    z.object({
      id: PosInt,
      betType: NonNegInt,
      choiceCount: PosInt,
      openDay: NonNegInt,
    }),
  ),
  supportBonuses: z.array(
    z.object({
      id: PosInt,
      type: z.number().int(),
      level: z.number(),
      turn: NonNegInt,
      bonus: z.number(),
      diamond: z.number(),
    }),
  ),
  shopItemCount: NonNegInt,
  craftGeneralCount: NonNegInt,
  seasonKey: z.string().min(1).optional(),
  contexts: z
    .array(
      z
        .object({
          matchType: z.union([z.literal(1), z.literal(3), z.literal(4)]),
          status: PosInt,
          turn: NonNegInt,
          round: NonNegInt,
          craftType: PosInt.nullable(),
          bonusId: PosInt.nullable(),
          bonus: NonNegInt,
          diamondBonus: NonNegInt,
          bonusRate: NonNegNumber,
          canSupport: z.boolean(),
        })
        .strict(),
    )
    .optional(),
  mySupports: z
    .array(
      z
        .object({
          id: Id,
          targetPlayerId: Id,
          targetName: z.string(),
          matchType: z.union([z.literal(1), z.literal(3), z.literal(4)]),
          craftType: PosInt,
          turn: NonNegInt,
          battleStatus: PosInt,
          moneyBonus: NonNegInt,
          diamondBonus: NonNegInt,
          bonusRate: NonNegNumber,
          supportedAt: TimestampSchema,
        })
        .strict(),
    )
    .optional(),
  supportRank: z
    .array(
      z
        .object({
          matchType: z.union([z.literal(1), z.literal(3), z.literal(4)]),
          rank: PosInt,
          playerId: Id,
          name: z.string(),
          totalBonus: NonNegInt,
          bonusRate: NonNegNumber,
          supportCount: NonNegInt,
        })
        .strict(),
    )
    .optional(),
  signups: z
    .array(
      z
        .object({
          matchType: z.union([z.literal(1), z.literal(3), z.literal(4)]),
          battleScore: NonNegInt,
          battleInitiative: NonNegInt,
          generalCount: NonNegInt,
          signedAt: TimestampSchema,
          legionAt: TimestampSchema.nullable(),
          formation: z.array(
            z
              .object({
                slot: z.number().int().min(0).max(7),
                heroId: Id,
              })
              .strict(),
          ),
        })
        .strict(),
    )
    .optional(),
});
export type Wp13CraftStateResponse = z.infer<typeof Wp13CraftStateResponseSchema>;

export const Wp13CraftSupportRequestSchema = z
  .object({
    targetPlayerId: Id,
    matchType: z.union([z.literal(1), z.literal(3), z.literal(4)]).optional(),
    requestId: z.string().min(1).max(120).optional(),
  })
  .strict();
export type Wp13CraftSupportRequest = z.infer<typeof Wp13CraftSupportRequestSchema>;

export const Wp13CraftSupportRecordSchema = z
  .object({
    id: Id,
    targetPlayerId: Id,
    targetName: z.string(),
    matchType: z.union([z.literal(1), z.literal(3), z.literal(4)]),
    craftType: PosInt,
    turn: NonNegInt,
    battleStatus: PosInt,
    moneyBonus: NonNegInt,
    diamondBonus: NonNegInt,
    bonusRate: NonNegNumber,
    supportedAt: TimestampSchema,
  })
  .strict();
export type Wp13CraftSupportRecord = z.infer<typeof Wp13CraftSupportRecordSchema>;

export const Wp13CraftSupportResponseSchema = z
  .object({
    operate: z.literal('OK'),
    support: Wp13CraftSupportRecordSchema,
    state: Wp13CraftStateResponseSchema,
  })
  .strict();
export type Wp13CraftSupportResponse = z.infer<typeof Wp13CraftSupportResponseSchema>;

const CraftMatchTypeSchema = z.union([z.literal(1), z.literal(3), z.literal(4)]);

export const Wp13CraftSignupRequestSchema = z
  .object({
    matchType: CraftMatchTypeSchema,
    requestId: z.string().min(1).max(120).optional(),
  })
  .strict();
export type Wp13CraftSignupRequest = z.infer<typeof Wp13CraftSignupRequestSchema>;

export const Wp13CraftSignupRecordSchema = z
  .object({
    matchType: CraftMatchTypeSchema,
    battleScore: NonNegInt,
    battleInitiative: NonNegInt,
    generalCount: NonNegInt,
    signedAt: TimestampSchema,
    legionAt: TimestampSchema.nullable(),
    formation: z.array(
      z
        .object({
          slot: z.number().int().min(0).max(7),
          heroId: Id,
        })
        .strict(),
    ),
  })
  .strict();
export type Wp13CraftSignupRecord = z.infer<typeof Wp13CraftSignupRecordSchema>;

export const Wp13CraftSignupResponseSchema = z
  .object({
    operate: z.literal('OK'),
    signed: z.literal(true),
    seasonKey: z.string().min(1),
    signup: Wp13CraftSignupRecordSchema,
    state: Wp13CraftStateResponseSchema,
  })
  .strict();
export type Wp13CraftSignupResponse = z.infer<typeof Wp13CraftSignupResponseSchema>;

export const Wp13CraftLegionSaveRequestSchema = z
  .object({
    matchType: CraftMatchTypeSchema,
  })
  .strict();
export type Wp13CraftLegionSaveRequest = z.infer<typeof Wp13CraftLegionSaveRequestSchema>;

export const Wp13CraftLegionSaveResponseSchema = z
  .object({
    operate: z.literal('OK'),
    saved: z.literal(true),
    seasonKey: z.string().min(1),
    signup: Wp13CraftSignupRecordSchema,
    state: Wp13CraftStateResponseSchema,
  })
  .strict();
export type Wp13CraftLegionSaveResponse = z.infer<typeof Wp13CraftLegionSaveResponseSchema>;

/* --------------------------- 神将榜 / 封神榜投影 ------------------------- */

export const Wp13ArenaEntrySchema = z.object({
  rank: PosInt,
  kind: z.enum(['PLAYER', 'NPC']),
  id: Id,
  name: z.string().min(1),
  level: PosInt,
  combatPower: NonNegInt,
  updatedAt: TimestampSchema,
});
export type Wp13ArenaEntry = z.infer<typeof Wp13ArenaEntrySchema>;

export const Wp13ArenaChestSchema = z.object({
  tierId: PosInt,
  name: z.string().min(1),
  minRank: PosInt,
  maxRank: PosInt,
  rewards: RewardListSchema,
  isCurrentTier: z.boolean(),
  claimable: z.boolean(),
  claimed: z.boolean(),
});
export type Wp13ArenaChest = z.infer<typeof Wp13ArenaChestSchema>;

export const Wp13ArenaStateResponseSchema = z.object({
  seasonKey: z.string().min(1),
  myRank: PosInt,
  myEntry: Wp13ArenaEntrySchema,
  entries: z.array(Wp13ArenaEntrySchema),
  chests: z.array(Wp13ArenaChestSchema),
  currentChest: Wp13ArenaChestSchema.nullable(),
  buyChallengeCosts: z.array(z.object({ times: PosInt, gold: PosInt })),
  cooldownCost: z.object({ name: z.string(), goldConsume: NonNegInt }),
});
export type Wp13ArenaStateResponse = z.infer<typeof Wp13ArenaStateResponseSchema>;

export const Wp13ArenaChestClaimResponseSchema = z.object({
  claimKey: Id,
  tierId: PosInt,
  rewards: RewardListSchema,
  playerState: PlayerStateResponseSchema,
  state: Wp13ArenaStateResponseSchema,
});
export type Wp13ArenaChestClaimResponse = z.infer<typeof Wp13ArenaChestClaimResponseSchema>;

export const Wp13GodListSummaryResponseSchema = z.object({
  slotTemplateCount: NonNegInt,
  slotUpgradeCount: NonNegInt,
  slotGeneralCount: NonNegInt,
  elementCount: NonNegInt,
  achievementCount: NonNegInt,
  framePositionCount: NonNegInt,
  linePositionCount: NonNegInt,
  slots: z.array(
    z.object({
      id: PosInt,
      name: z.string(),
      slotType: z.number().optional(),
      slotRank: z.number().optional(),
      quality: z.number().optional(),
    }),
  ),
});
export type Wp13GodListSummaryResponse = z.infer<typeof Wp13GodListSummaryResponseSchema>;

/* ------------------------------ 聚合响应 --------------------------------- */

export const Wp13ModeSummaryResponseSchema = z.object({
  catalog: z.object({
    schemaVersion: z.literal(1),
    tableCount: NonNegInt,
    rowCount: NonNegInt,
    missing: z.array(z.string()),
    presetDuelGenerals: NonNegInt,
  }),
  overview: z.object({
    guildTables: NonNegInt,
    nationCities: NonNegInt,
    ladderTiers: NonNegInt,
    brawlRounds: PosInt,
    teamfightCities: NonNegInt,
    assaultLevels: NonNegInt,
    rescueQuests: NonNegInt,
    craftBets: NonNegInt,
    pointRaceBonuses: NonNegInt,
    arenaTiers: NonNegInt,
    godListSlots: NonNegInt,
  }),
});
export type Wp13ModeSummaryResponse = z.infer<typeof Wp13ModeSummaryResponseSchema>;
