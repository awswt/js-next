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
  heroIds: z.array(z.string().min(1).max(128)).min(1).max(9),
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
});
export type P7DispatchView = z.infer<typeof P7DispatchViewSchema>;

export const P7DongtianDispatchResponseSchema = z.object({
  dispatch: P7DispatchViewSchema,
  playerState: PlayerStateResponseSchema,
});
export type P7DongtianDispatchResponse = z.infer<typeof P7DongtianDispatchResponseSchema>;

export const P7DongtianDispatchClaimResponseSchema = z.object({
  dispatch: P7DispatchViewSchema,
  rewards: z.array(RewardSchema),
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
