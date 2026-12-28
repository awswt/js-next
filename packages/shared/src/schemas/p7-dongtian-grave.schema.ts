/**
 * Wave R3-B：31 地宫（皇陵探宝）与 32 洞天福地 Zod 契约。
 *
 * 注意：本文件由 r3b-grave-dongtian 新增，尚未登记到 packages/shared/src/index.ts。
 * Lead 只需在 index.ts 追加：
 *   export * from './schemas/p7-dongtian-grave.schema.js';
 * 即可让服务端 / 客户端从 '@js/shared' 直接引用；当前两端各自持有等价的最小校验副本，
 * 字段形状与本文件保持一致。
 */
import { z } from 'zod';
import { BattleReportSchema } from '../battle/types.js';
import { PlayerStateResponseSchema } from './api.schema.js';
import { RewardSchema } from './tables.schema.js';

const PositiveInt = z.number().int().positive();
const NonNegInt = z.number().int().min(0);

/* -------------------------------------------------------------------------- */
/* 1. 配置表结构                                                               */
/* -------------------------------------------------------------------------- */

export const P7DongtianGraveRulesSchema = z.object({
  dongtianExploreDailyLimit: PositiveInt,
  dongtianExplore: z.object({
    copperBase: NonNegInt,
    copperPerTier: NonNegInt,
    spiritBase: NonNegInt,
    spiritPerTier: z.number().min(0),
    tierCapLevelOffset: NonNegInt,
    tierCapMin: NonNegInt,
  }),
  graveDailyLimit: PositiveInt,
  graveChestMaxPending: PositiveInt,
  dispatchMaxHeroes: PositiveInt,
  dispatchMaxActivePerPlayer: PositiveInt,
});
export type P7DongtianGraveRules = z.infer<typeof P7DongtianGraveRulesSchema>;

export const P7DongtianResearchSchoolConfigSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  description: z.string().default(''),
  maxLevel: PositiveInt,
  bonusPerLevelPct: z.number().positive(),
  costs: z.array(z.object({ copper: NonNegInt, spirit: NonNegInt })).min(1),
});
export type P7DongtianResearchSchoolConfig = z.infer<typeof P7DongtianResearchSchoolConfigSchema>;

export const P7DongtianResearchConfigSchema = z.object({
  schools: z.array(P7DongtianResearchSchoolConfigSchema).min(1),
});

export const P7DongtianEntrySchema = z.object({
  id: z.string().min(1),
  origId: NonNegInt,
  name: z.string().min(1),
  difficulty: z.string().optional(),
  visibleLevel: NonNegInt.optional(),
  unlockLevel: NonNegInt,
  campaignId: NonNegInt.optional(),
  dimension: NonNegInt.optional(),
  drops: z.array(z.union([z.string(), z.number()])).default([]),
  dispatchDurationSec: PositiveInt,
  dispatchRewards: z.array(RewardSchema).default([]),
});
export type P7DongtianEntry = z.infer<typeof P7DongtianEntrySchema>;

export const P7GraveEnemySchema = z.object({
  heroId: z.string().min(1),
  level: PositiveInt,
  slot: z.number().int().min(0).max(8),
  star: PositiveInt.optional(),
});
export type P7GraveEnemy = z.infer<typeof P7GraveEnemySchema>;

export const P7GraveDropConfigSchema = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('ITEM'),
    itemId: z.string().min(1),
    minAmount: PositiveInt,
    maxAmount: PositiveInt,
    chance: z.number().min(0).max(1),
  }),
  z.object({
    kind: z.literal('CURRENCY'),
    currencyId: z.string().min(1),
    currencyLabel: z.string().optional(),
    minAmount: PositiveInt,
    maxAmount: PositiveInt,
    chance: z.number().min(0).max(1),
  }),
]);
export type P7GraveDropConfig = z.infer<typeof P7GraveDropConfigSchema>;

export const P7GraveEntrySchema = z.object({
  id: z.string().min(1),
  origId: NonNegInt,
  name: z.string().min(1),
  campaignId: NonNegInt.optional(),
  nextId: z.string().nullable().optional(),
  minLevel: PositiveInt,
  maxLevel: PositiveInt.optional(),
  unlockLevel: NonNegInt.optional(),
  soldierBase: NonNegInt.optional(),
  icon: z.string().optional(),
  recommendedPower: NonNegInt.optional(),
  staminaCost: NonNegInt.default(0),
  enemies: z.array(P7GraveEnemySchema).min(1),
  firstClearRewards: z.array(RewardSchema).default([]),
  clearRewards: z.array(RewardSchema).default([]),
  dropTable: z.array(P7GraveDropConfigSchema).default([]),
  chestRewards: z.array(RewardSchema).default([]),
});
export type P7GraveEntry = z.infer<typeof P7GraveEntrySchema>;

export const P7DongtianGraveConfigSchema = z.object({
  version: PositiveInt.optional(),
  rules: P7DongtianGraveRulesSchema,
  research: P7DongtianResearchConfigSchema,
  dongtians: z.array(P7DongtianEntrySchema).min(14),
  graves: z.array(P7GraveEntrySchema).min(23),
});
export type P7DongtianGraveConfig = z.infer<typeof P7DongtianGraveConfigSchema>;

/* -------------------------------------------------------------------------- */
/* 2. 请求结构                                                                 */
/* -------------------------------------------------------------------------- */

export const P7ExploreRequestSchema = z.object({
  kind: z.enum(['dongtian', 'grave']),
  id: z.string().min(1).max(64),
});
export type P7ExploreRequest = z.infer<typeof P7ExploreRequestSchema>;

export const P7GraveChestClaimRequestSchema = z.object({
  graveId: z.string().min(1).max(64),
});
export type P7GraveChestClaimRequest = z.infer<typeof P7GraveChestClaimRequestSchema>;

export const P7DongtianDispatchRequestSchema = z.object({
  dongtianId: z.string().min(1).max(64),
  heroIds: z.array(z.string().min(1).max(128)).min(1).max(3),
});
export type P7DongtianDispatchRequest = z.infer<typeof P7DongtianDispatchRequestSchema>;

export const P7DongtianDispatchActionRequestSchema = z.object({
  dispatchId: z.number().int().positive(),
});
export type P7DongtianDispatchActionRequest = z.infer<typeof P7DongtianDispatchActionRequestSchema>;

export const P7DongtianResearchRequestSchema = z.object({
  school: z.string().min(1).max(64),
});
export type P7DongtianResearchRequest = z.infer<typeof P7DongtianResearchRequestSchema>;

/* ---- T6B-5 地宫 12 协议请求体 ---- */

export const P7GraveLoadRequestSchema = z.object({}).default({});
export type P7GraveLoadRequest = z.infer<typeof P7GraveLoadRequestSchema>;

export const P7GraveLoadCampaignRequestSchema = z.object({
  graveId: z.string().min(1).max(64),
});
export type P7GraveLoadCampaignRequest = z.infer<typeof P7GraveLoadCampaignRequestSchema>;

export const P7GraveBattleRequestSchema = z.object({
  graveId: z.string().min(1).max(64),
  idtroop: z.number().int().min(1).max(16),
});
export type P7GraveBattleRequest = z.infer<typeof P7GraveBattleRequestSchema>;

export const P7GraveBuyTimesRequestSchema = z.object({}).default({});
export type P7GraveBuyTimesRequest = z.infer<typeof P7GraveBuyTimesRequestSchema>;

export const P7GraveAutoRequestSchema = z.object({
  graveId: z.string().min(1).max(64),
  autobuy: z.boolean().optional().default(false),
  autosell: z.boolean().optional().default(false),
  sellblue: z.boolean().optional().default(false),
  times: z.number().int().min(1).max(100),
});
export type P7GraveAutoRequest = z.infer<typeof P7GraveAutoRequestSchema>;

export const P7GraveSurrenderRequestSchema = z.object({
  graveId: z.string().min(1).max(64),
});
export type P7GraveSurrenderRequest = z.infer<typeof P7GraveSurrenderRequestSchema>;

export const P7GraveChestOpenRequestSchema = z.object({
  graveId: z.string().min(1).max(64),
});
export type P7GraveChestOpenRequest = z.infer<typeof P7GraveChestOpenRequestSchema>;

export const P7GraveChestRefreshRequestSchema = z.object({}).default({});
export type P7GraveChestRefreshRequest = z.infer<typeof P7GraveChestRefreshRequestSchema>;

export const P7GraveSuperChestRequestSchema = z.object({
  graveId: z.string().min(1).max(64),
});
export type P7GraveSuperChestRequest = z.infer<typeof P7GraveSuperChestRequestSchema>;

export const P7GraveEventChestRequestSchema = z.object({
  graveId: z.string().min(1).max(64),
  draws: z.union([z.literal(1), z.literal(10)]),
});
export type P7GraveEventChestRequest = z.infer<typeof P7GraveEventChestRequestSchema>;

export const P7GravePocketDisenchantRequestSchema = z.object({
  pocketId: z.number().int().positive(),
});
export type P7GravePocketDisenchantRequest = z.infer<typeof P7GravePocketDisenchantRequestSchema>;

export const P7GravePocketLootAllRequestSchema = z.object({}).default({});
export type P7GravePocketLootAllRequest = z.infer<typeof P7GravePocketLootAllRequestSchema>;

export const P7DongtianSpeedupRequestSchema = z.object({
  dispatchId: z.number().int().positive(),
});
export type P7DongtianSpeedupRequest = z.infer<typeof P7DongtianSpeedupRequestSchema>;

/* -------------------------------------------------------------------------- */
/* 3. 响应结构                                                                 */
/* -------------------------------------------------------------------------- */

export const P7GraveBattleProgressSchema = z.object({
  cleared: z.boolean(),
  clears: NonNegInt,
  firstClearedAt: NonNegInt.nullable(),
  pendingChests: NonNegInt,
  chestsClaimed: NonNegInt,
});
export type P7GraveBattleProgress = z.infer<typeof P7GraveBattleProgressSchema>;

export const P7ExploreResponseSchema = z.object({
  kind: z.enum(['dongtian', 'grave']),
  id: z.string(),
  name: z.string(),
  rewardCopper: z.number().int().min(0),
  rewardSpirit: z.number().int().min(0),
  rewards: z.array(RewardSchema),
  dailyUsed: NonNegInt,
  dailyLimit: PositiveInt,
  playerState: PlayerStateResponseSchema,
  /** 仅 kind='grave' 时返回 */
  won: z.boolean().optional(),
  firstClear: z.boolean().optional(),
  chestUnlocked: z.boolean().optional(),
  battleReport: BattleReportSchema.optional(),
  progress: P7GraveBattleProgressSchema.optional(),
});
export type P7ExploreResponse = z.infer<typeof P7ExploreResponseSchema>;

export const P7GraveChestClaimResponseSchema = z.object({
  graveId: z.string(),
  rewards: z.array(RewardSchema),
  pendingChests: NonNegInt,
  chestsClaimed: NonNegInt,
  playerState: PlayerStateResponseSchema,
});
export type P7GraveChestClaimResponse = z.infer<typeof P7GraveChestClaimResponseSchema>;

export const P7DispatchViewSchema = z.object({
  id: PositiveInt,
  dongtianId: z.string(),
  dongtianName: z.string(),
  heroIds: z.array(z.string()),
  startedAt: NonNegInt,
  finishAt: NonNegInt,
  status: z.enum(['ACTIVE', 'CLAIMED', 'CANCELLED']),
  claimable: z.boolean(),
  rewardsPreview: z.array(RewardSchema),
  eventType: z.enum(['NONE', 'EXTRA_CHEST', 'GUARD_BATTLE']).optional(),
  eventRewardsPreview: z.array(RewardSchema).optional(),
});
export type P7DispatchView = z.infer<typeof P7DispatchViewSchema>;

export const P7DispatchEventSchema = z.object({
  type: z.enum(['NONE', 'EXTRA_CHEST', 'GUARD_BATTLE']),
  rollBp: NonNegInt,
  extraRewards: z.array(RewardSchema),
  guardWon: z.boolean().optional(),
  battleReport: BattleReportSchema.optional(),
});
export type P7DispatchEvent = z.infer<typeof P7DispatchEventSchema>;

export const P7DongtianDispatchResponseSchema = z.object({
  dispatch: P7DispatchViewSchema,
  playerState: PlayerStateResponseSchema,
});
export type P7DongtianDispatchResponse = z.infer<typeof P7DongtianDispatchResponseSchema>;

export const P7DongtianDispatchClaimResponseSchema = z.object({
  dispatch: P7DispatchViewSchema,
  rewards: z.array(RewardSchema),
  event: P7DispatchEventSchema.nullable().optional(),
  playerState: PlayerStateResponseSchema,
});
export type P7DongtianDispatchClaimResponse = z.infer<typeof P7DongtianDispatchClaimResponseSchema>;

export const P7DongtianDispatchCancelResponseSchema = z.object({
  dispatch: P7DispatchViewSchema,
  playerState: PlayerStateResponseSchema,
});
export type P7DongtianDispatchCancelResponse = z.infer<typeof P7DongtianDispatchCancelResponseSchema>;

export const P7ResearchSchoolViewSchema = z.object({
  id: z.string(),
  name: z.string(),
  description: z.string(),
  maxLevel: PositiveInt,
  level: NonNegInt,
  bonusPerLevelPct: z.number(),
  currentBonusPct: z.number(),
  nextCost: z.object({ copper: NonNegInt, spirit: NonNegInt }).nullable(),
  canResearch: z.boolean(),
});
export type P7ResearchSchoolView = z.infer<typeof P7ResearchSchoolViewSchema>;

export const P7DongtianResearchResponseSchema = z.object({
  school: P7ResearchSchoolViewSchema,
  playerState: PlayerStateResponseSchema,
});
export type P7DongtianResearchResponse = z.infer<typeof P7DongtianResearchResponseSchema>;

export const P7DongtianStateItemSchema = z.object({
  id: z.string(),
  origId: NonNegInt,
  name: z.string(),
  difficulty: z.string(),
  visibleLevel: NonNegInt,
  unlockLevel: NonNegInt,
  dimension: NonNegInt,
  unlocked: z.boolean(),
  dispatchDurationSec: PositiveInt,
  effectiveDurationSec: PositiveInt,
  dispatchRewards: z.array(RewardSchema),
  activeDispatch: P7DispatchViewSchema.nullable(),
});
export type P7DongtianStateItem = z.infer<typeof P7DongtianStateItemSchema>;

export const P7GraveStateItemSchema = z.object({
  id: z.string(),
  origId: NonNegInt,
  name: z.string(),
  icon: z.string(),
  minLevel: PositiveInt,
  maxLevel: PositiveInt,
  recommendedPower: NonNegInt,
  unlocked: z.boolean(),
  cleared: z.boolean(),
  clears: NonNegInt,
  firstClearedAt: NonNegInt.nullable(),
  pendingChests: NonNegInt,
  chestsClaimed: NonNegInt,
  canChallenge: z.boolean(),
  dailyLimit: PositiveInt,
  enemyCount: PositiveInt,
});
export type P7GraveStateItem = z.infer<typeof P7GraveStateItemSchema>;

export const P7DongtianGraveStateResponseSchema = z.object({
  date: z.string(),
  playerLevel: PositiveInt,
  dispatchMaxHeroes: PositiveInt.default(3),
  dongtianDaily: z.object({ used: NonNegInt, limit: PositiveInt }),
  graveDaily: z.object({ used: NonNegInt, limit: PositiveInt }),
  dongtians: z.array(P7DongtianStateItemSchema),
  graves: z.array(P7GraveStateItemSchema),
  dispatches: z.array(P7DispatchViewSchema),
  research: z.object({ schools: z.array(P7ResearchSchoolViewSchema) }),
  playerState: PlayerStateResponseSchema,
});
export type P7DongtianGraveStateResponse = z.infer<typeof P7DongtianGraveStateResponseSchema>;

/* -------------------------------------------------------------------------- */
/* 4. T6B-5 地宫 12 协议 / 洞天加速 响应结构                                    */
/* -------------------------------------------------------------------------- */

export const P7GravePocketItemSchema = z.object({
  id: PositiveInt,
  label: z.string(),
  rewards: z.array(RewardSchema),
  disenchantable: z.boolean(),
});
export type P7GravePocketItemView = z.infer<typeof P7GravePocketItemSchema>;

export const P7GraveCampaignViewSchema = z.object({
  graveId: z.string(),
  name: z.string(),
  finish: NonNegInt,
  soldier: NonNegInt,
  showBoss: z.boolean(),
  reseted: z.boolean(),
  troopCount: PositiveInt,
  bossTroopId: PositiveInt,
});
export type P7GraveCampaignView = z.infer<typeof P7GraveCampaignViewSchema>;

export const P7GraveStatusResponseSchema = z.object({
  date: z.string(),
  buytimes: NonNegInt,
  vipBuyCap: NonNegInt,
  times: NonNegInt,
  dailyUsed: NonNegInt,
  dailyLimit: PositiveInt,
  chests: z.array(z.number().int().min(0).max(3)),
  chestOpen: NonNegInt,
  chestTimes: NonNegInt,
  chestSize: PositiveInt,
  nextChestCost: NonNegInt.nullable(),
  superchestTimes: NonNegInt,
  nextSuperChestCost: NonNegInt,
  eventChestTimes: NonNegInt,
  nextEventChestCost: NonNegInt,
  eventCap: NonNegInt,
  eventAvailable: z.boolean(),
  eventOrigIds: z.array(NonNegInt),
  pocket: z.array(P7GravePocketItemSchema),
  pocketMax: PositiveInt,
  nextBuytimesCost: NonNegInt.nullable(),
  campaign: P7GraveCampaignViewSchema.nullable(),
  playerState: PlayerStateResponseSchema,
});
export type P7GraveStatusResponse = z.infer<typeof P7GraveStatusResponseSchema>;

export const P7GraveCampaignLoadResponseSchema = P7GraveCampaignViewSchema.extend({
  campaignId: NonNegInt.nullable(),
  chests: z.array(z.number().int().min(0).max(3)),
  times: NonNegInt,
  buytimes: NonNegInt,
  dailyUsed: NonNegInt,
  dailyLimit: PositiveInt,
  playerState: PlayerStateResponseSchema,
});
export type P7GraveCampaignLoadResponse = z.infer<typeof P7GraveCampaignLoadResponseSchema>;

export const P7GraveBattleResponseSchema = z.object({
  graveId: z.string(),
  name: z.string(),
  idtroop: PositiveInt,
  isBoss: z.boolean(),
  won: z.boolean(),
  battleReport: BattleReportSchema,
  rewards: z.array(RewardSchema),
  firstClear: z.boolean(),
  cleared: z.boolean(),
  endgrave: z.boolean(),
  campaign: P7GraveCampaignViewSchema.nullable(),
  times: NonNegInt,
  buytimes: NonNegInt,
  dailyUsed: NonNegInt,
  dailyLimit: PositiveInt,
  playerState: PlayerStateResponseSchema,
});
export type P7GraveBattleResponse = z.infer<typeof P7GraveBattleResponseSchema>;

export const P7GraveBuyTimesResponseSchema = z.object({
  buytimes: NonNegInt,
  goldCost: NonNegInt,
  times: NonNegInt,
  dailyUsed: NonNegInt,
  dailyLimit: PositiveInt,
  gold: NonNegInt,
  playerState: PlayerStateResponseSchema,
});
export type P7GraveBuyTimesResponse = z.infer<typeof P7GraveBuyTimesResponseSchema>;

export const P7GraveAutoResponseSchema = z.object({
  graveId: z.string(),
  name: z.string(),
  times: NonNegInt,
  runtimes: NonNegInt,
  buytimes: NonNegInt,
  gold: NonNegInt,
  goldSpent: NonNegInt,
  qo: NonNegInt,
  soldCount: NonNegInt,
  bonuses: z.array(z.object({ won: z.boolean(), rewards: z.array(RewardSchema) })),
  totalRewards: z.array(RewardSchema),
  dailyUsed: NonNegInt,
  dailyLimit: PositiveInt,
  playerState: PlayerStateResponseSchema,
});
export type P7GraveAutoResponse = z.infer<typeof P7GraveAutoResponseSchema>;

export const P7GraveSurrenderResponseSchema = z.object({
  graveId: z.string(),
  reseted: z.boolean(),
  campaign: P7GraveCampaignViewSchema.nullable(),
  playerState: PlayerStateResponseSchema,
});
export type P7GraveSurrenderResponse = z.infer<typeof P7GraveSurrenderResponseSchema>;

export const P7GraveChestOpenResponseSchema = z.object({
  graveId: z.string(),
  quality: z.enum(['bronze', 'silver', 'gold']),
  cost: NonNegInt,
  chestOpen: NonNegInt,
  chestTimes: NonNegInt,
  chests: z.array(z.number().int().min(0).max(3)),
  pocketItem: P7GravePocketItemSchema.nullable(),
  pocket: z.array(P7GravePocketItemSchema),
  pocketMax: PositiveInt,
  playerState: PlayerStateResponseSchema,
});
export type P7GraveChestOpenResponse = z.infer<typeof P7GraveChestOpenResponseSchema>;

export const P7GraveChestRefreshResponseSchema = z.object({
  chests: z.array(z.number().int().min(0).max(3)),
  chestOpen: NonNegInt,
  chestTimes: NonNegInt,
  buytimes: NonNegInt,
  goldCost: NonNegInt,
  gold: NonNegInt,
  playerState: PlayerStateResponseSchema,
});
export type P7GraveChestRefreshResponse = z.infer<typeof P7GraveChestRefreshResponseSchema>;

export const P7GraveSuperChestResponseSchema = z.object({
  graveId: z.string(),
  tier: PositiveInt,
  goldCost: NonNegInt,
  gold: NonNegInt,
  pocketItem: P7GravePocketItemSchema,
  pocket: z.array(P7GravePocketItemSchema),
  superchestTimes: NonNegInt,
  playerState: PlayerStateResponseSchema,
});
export type P7GraveSuperChestResponse = z.infer<typeof P7GraveSuperChestResponseSchema>;

export const P7GraveEventChestResponseSchema = z.object({
  graveId: z.string(),
  draws: z.number().int().positive(),
  times: NonNegInt,
  goldCost: NonNegInt,
  gold: NonNegInt,
  bonus: z.array(RewardSchema),
  otherBonus: z.array(RewardSchema),
  milestoneReached: z.array(NonNegInt),
  playerState: PlayerStateResponseSchema,
});
export type P7GraveEventChestResponse = z.infer<typeof P7GraveEventChestResponseSchema>;

export const P7GraveDisenchantResponseSchema = z.object({
  pocketId: PositiveInt,
  bonus: z.array(RewardSchema),
  pocket: z.array(P7GravePocketItemSchema),
  playerState: PlayerStateResponseSchema,
});
export type P7GraveDisenchantResponse = z.infer<typeof P7GraveDisenchantResponseSchema>;

export const P7GraveLootAllResponseSchema = z.object({
  rewards: z.array(RewardSchema),
  pocket: z.array(P7GravePocketItemSchema),
  playerState: PlayerStateResponseSchema,
});
export type P7GraveLootAllResponse = z.infer<typeof P7GraveLootAllResponseSchema>;

export const P7DongtianSpeedupResponseSchema = z.object({
  dispatch: P7DispatchViewSchema,
  goldCost: NonNegInt,
  gold: NonNegInt,
  playerState: PlayerStateResponseSchema,
});
export type P7DongtianSpeedupResponse = z.infer<typeof P7DongtianSpeedupResponseSchema>;
