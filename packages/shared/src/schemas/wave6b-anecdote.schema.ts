/**
 * Wave 6B · T6B-6 外传与精英战役（/anecdote/*）共享 Zod 契约。
 *
 * 对应原版协议：
 * - CSAnecdoteAutoStart_0x425 / AutoStop_0x426 / AutoFinish_0x427 / AutoRefresh_0x428
 * - CSAnecdoteGetReward_0x357 / HeroBuy_0x35 / Records_0x40A
 */
import { z } from 'zod';
import { PlayerStateResponseSchema, RewardListSchema, TimestampSchema } from './api.schema.js';
import { RewardSchema, StageEnemySchema } from './tables.schema.js';
import { BattleReportSchema } from '../battle/types.js';

/** 外传与精英战役托管：单轮默认耗时（秒）。 */
export const ANECDOTE_AUTO_INTERVAL_SEC = 30;
/** 托管立即完成：每剩余一轮消耗元宝。 */
export const ANECDOTE_AUTO_FINISH_GOLD_PER_ROUND = 10;
/** 英雄外传购买挑战次数：单次消耗元宝。 */
export const ANECDOTE_HERO_BUY_COST_GOLD = 10;
/** 英雄外传购买挑战次数：每日上限。 */
export const ANECDOTE_HERO_BUY_DAILY_LIMIT = 100;
/** 英雄外传：每日免费重置的基础挑战次数。 */
export const ANECDOTE_HERO_DAILY_FREE_TRIES = 10;

export const AnecdoteModeSchema = z.enum(['anecdote', 'elite']);
export type AnecdoteMode = z.infer<typeof AnecdoteModeSchema>;

/** `data/tables/seed/anecdote-elite.json` 的单条战役配置。 */
export const AnecdoteStageConfigSchema = z.object({
  id: z.number().int().positive(),
  typeId: z.number().int().positive(),
  mode: AnecdoteModeSchema,
  name: z.string().min(1),
  desc: z.string(),
  level: z.number().int().min(1),
  staminaCost: z.number().int().min(1),
  bossTroopId: z.number().int().min(1),
  enemies: z.array(StageEnemySchema).min(1),
  clearRewards: RewardListSchema,
});
export type AnecdoteStageConfig = z.infer<typeof AnecdoteStageConfigSchema>;

export const AnecdoteRewardConfigSchema = z.object({
  id: z.number().int().positive(),
  days: z.number().int().min(1),
  rewards: RewardListSchema,
});
export type AnecdoteRewardConfig = z.infer<typeof AnecdoteRewardConfigSchema>;

export const AnecdoteHeroBuyConfigSchema = z.object({
  costGold: z.number().int().min(0),
  dailyLimit: z.number().int().min(1),
  dailyFreeTries: z.number().int().min(1),
});
export const AnecdoteAutoConfigSchema = z.object({
  intervalSec: z.number().int().positive(),
  finishGoldPerRound: z.number().int().min(0),
});

export const AnecdoteEliteSeedSchema = z.object({
  version: z.literal(1),
  meta: z.object({
    source: z.string(),
    campaignCount: z.number().int().min(1),
    anecdoteCount: z.number().int().min(0),
    eliteCount: z.number().int().min(0),
    rewardCount: z.number().int().min(0),
  }),
  heroBuy: AnecdoteHeroBuyConfigSchema,
  auto: AnecdoteAutoConfigSchema,
  campaigns: z.array(AnecdoteStageConfigSchema).min(1),
  anecdoteRewards: z.array(AnecdoteRewardConfigSchema),
});
export type AnecdoteEliteSeed = z.infer<typeof AnecdoteEliteSeedSchema>;

export const AnecdoteAutoStatusSchema = z.enum(['IDLE', 'RUNNING', 'FINISHED']);
export type AnecdoteAutoStatus = z.infer<typeof AnecdoteAutoStatusSchema>;

export const AnecdoteAutoTaskSchema = z.object({
  campaignId: z.number().int().positive(),
  campaignName: z.string().min(1),
  mode: AnecdoteModeSchema,
  targetCount: z.number().int().min(0),
  completedCount: z.number().int().min(0),
  remainingCount: z.number().int().min(0),
  startedAt: TimestampSchema,
  intervalSec: z.number().int().min(0),
  status: AnecdoteAutoStatusSchema,
  nextTickAt: TimestampSchema.nullable(),
  pendingRewards: RewardListSchema,
});
export type AnecdoteAutoTask = z.infer<typeof AnecdoteAutoTaskSchema>;

export const AnecdoteProgressViewSchema = z.object({
  campaignId: z.number().int().positive(),
  mode: AnecdoteModeSchema,
  cleared: z.boolean(),
  bestRounds: z.number().int().min(0).nullable(),
  bestClearMs: z.number().int().min(0).nullable(),
  rewardClaimed: z.boolean(),
  clearedAt: TimestampSchema.nullable(),
});
export type AnecdoteProgressView = z.infer<typeof AnecdoteProgressViewSchema>;

export const AnecdoteRecordSchema = z.object({
  rank: z.number().int().positive(),
  campaignId: z.number().int().positive(),
  mode: AnecdoteModeSchema,
  playerId: z.string().min(1),
  playerName: z.string(),
  bestRounds: z.number().int().min(1),
  bestClearMs: z.number().int().min(0),
  firstClearAt: TimestampSchema,
  isSelf: z.boolean(),
});
export type AnecdoteRecord = z.infer<typeof AnecdoteRecordSchema>;

export const AnecdoteStageViewSchema = AnecdoteStageConfigSchema.extend({
  progress: AnecdoteProgressViewSchema,
  auto: AnecdoteAutoTaskSchema.nullable(),
  /** 可领取奖励配置（无对应奖励时为 null）。 */
  rewardId: z.number().int().positive().nullable(),
  rewardDays: z.number().int().min(1).nullable(),
  rewardRewards: RewardListSchema,
  rewardClaimed: z.boolean(),
  /** 服务端判定的当前是否可领取。 */
  rewardClaimable: z.boolean(),
  /** 挑战是否消耗英雄外传次数（type 4）。 */
  consumesHeroTry: z.boolean(),
});
export type AnecdoteStageView = z.infer<typeof AnecdoteStageViewSchema>;

export const AnecdoteHeroViewSchema = z.object({
  tries: z.number().int().min(0),
  boughtToday: z.number().int().min(0),
  dailyFreeTries: z.number().int().min(0),
  dailyLimit: z.number().int().min(0),
  costGold: z.number().int().min(0),
  /** 服务端 UTC 自然日序号（floor(now / 86400000)）。 */
  dayKey: z.number().int().min(0),
});
export type AnecdoteHeroView = z.infer<typeof AnecdoteHeroViewSchema>;

export const AnecdoteStateResponseSchema = z.object({
  serverTime: TimestampSchema,
  playerState: PlayerStateResponseSchema,
  hero: AnecdoteHeroViewSchema,
  campaigns: z.array(AnecdoteStageViewSchema),
  auto: z.array(AnecdoteAutoTaskSchema),
});
export type AnecdoteStateResponse = z.infer<typeof AnecdoteStateResponseSchema>;

export const AnecdoteChallengeRequestSchema = z
  .object({
    campaignId: z.number().int().positive(),
  })
  .strict();
export type AnecdoteChallengeRequest = z.infer<typeof AnecdoteChallengeRequestSchema>;

export const AnecdoteChallengeResponseSchema = z.object({
  campaignId: z.number().int().positive(),
  mode: AnecdoteModeSchema,
  won: z.boolean(),
  battleReport: BattleReportSchema,
  rounds: z.number().int().min(0),
  clearMs: z.number().int().min(0),
  firstClear: z.boolean(),
  /** 本次挑战实际发放的奖励（胜利时为关卡掉落，失败为空）。 */
  rewards: RewardListSchema,
  staminaSpent: z.number().int().min(0),
  heroTriesRemaining: z.number().int().min(0),
  progress: AnecdoteProgressViewSchema,
  record: AnecdoteRecordSchema.nullable(),
  playerState: PlayerStateResponseSchema,
});
export type AnecdoteChallengeResponse = z.infer<typeof AnecdoteChallengeResponseSchema>;

export const AnecdoteRewardClaimParamsSchema = z.object({
  id: z.coerce.number().int().positive(),
});
export const AnecdoteRewardClaimResponseSchema = z.object({
  id: z.number().int().positive(),
  rewards: RewardListSchema,
  playerState: PlayerStateResponseSchema,
});
export type AnecdoteRewardClaimResponse = z.infer<typeof AnecdoteRewardClaimResponseSchema>;

export const AnecdoteHeroBuyResponseSchema = z.object({
  hero: AnecdoteHeroViewSchema,
  goldSpent: z.number().int().min(0),
  playerState: PlayerStateResponseSchema,
});
export type AnecdoteHeroBuyResponse = z.infer<typeof AnecdoteHeroBuyResponseSchema>;

export const AnecdoteRecordsQuerySchema = z.object({
  campaignId: z.coerce.number().int().positive(),
  limit: z.coerce.number().int().min(1).max(50).default(20),
});
export const AnecdoteRecordsResponseSchema = z.object({
  campaignId: z.number().int().positive(),
  mode: AnecdoteModeSchema,
  records: z.array(AnecdoteRecordSchema),
  /** 当前玩家在该战役的榜内/榜外最好成绩；未通关为 null。 */
  self: AnecdoteRecordSchema.nullable(),
});
export type AnecdoteRecordsResponse = z.infer<typeof AnecdoteRecordsResponseSchema>;

export const AnecdoteAutoStopRequestSchema = z
  .object({
    campaignId: z.number().int().positive(),
  })
  .strict();
export const AnecdoteAutoFinishRequestSchema = AnecdoteAutoStopRequestSchema;
export const AnecdoteAutoStartRequestSchema = z
  .object({
    campaignId: z.number().int().positive(),
    count: z.number().int().min(1).max(100),
  })
  .strict();
export type AnecdoteAutoStartRequest = z.infer<typeof AnecdoteAutoStartRequestSchema>;
export const AnecdoteAutoRefreshRequestSchema = z
  .object({
    campaignId: z.number().int().positive().optional(),
  })
  .strict();

export const AnecdoteAutoActionResponseSchema = z.object({
  task: AnecdoteAutoTaskSchema.nullable(),
  tasks: z.array(AnecdoteAutoTaskSchema),
  rewards: RewardListSchema,
  staminaSpent: z.number().int().min(0),
  goldSpent: z.number().int().min(0),
  roundsSettled: z.number().int().min(0),
  serverTime: TimestampSchema,
  playerState: PlayerStateResponseSchema,
});
export type AnecdoteAutoActionResponse = z.infer<typeof AnecdoteAutoActionResponseSchema>;
