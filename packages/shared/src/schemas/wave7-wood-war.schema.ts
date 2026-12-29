/**
 * 阶段 7 · T7-A2 41 木人机关 API Zod 契约。
 * ref: docs/plans/PHASE-7-TASK-LIST.md T7-A2 §7 五个 REST 端点与响应字段
 * ref: js-origin/source/Assembly-CSharp/csp/CharacterDummyChallenge.cs（12 字段）
 */
import { z } from 'zod';

export const WoodWarTreasureBonusSchema = z.object({
  treasureType: z.number().int(),
  param0: z.number().int(),
  param1: z.number().int().min(0),
  name: z.string(),
});
export type WoodWarTreasureBonus = z.infer<typeof WoodWarTreasureBonusSchema>;

export const WoodWarPlayerSchema = z.object({
  rank: z.number().int().min(0),
  challengeLevel: z.number().int().min(0),
  waveCount: z.number().int().min(0),
  enemyCount: z.number().int().min(0),
  totalDamage: z.number().int().min(0),
  nextChallengeLevel: z.number().int().min(0),
  level: z.number().int().min(0),
  name: z.string(),
  bonuses: z.array(WoodWarTreasureBonusSchema),
  canTake: z.boolean(),
  fastChallengeLeftTimes: z.number().int().min(0),
  sid: z.string(),
});
export type WoodWarPlayer = z.infer<typeof WoodWarPlayerSchema>;

export const WoodWarStatusSchema = z.object({
  rank: z.number().int().min(0),
  player: WoodWarPlayerSchema,
});
export type WoodWarStatus = z.infer<typeof WoodWarStatusSchema>;

export const WoodWarRankingItemSchema = z.object({
  rank: z.number().int().min(1),
  playerId: z.string(),
  name: z.string(),
  layer: z.number().int().min(0),
  challengeLevel: z.number().int().min(0),
  waveCount: z.number().int().min(0),
  enemyCount: z.number().int().min(0),
  totalDamage: z.number().int().min(0),
});
export type WoodWarRankingItem = z.infer<typeof WoodWarRankingItemSchema>;

export const WoodWarLastSettlementSchema = z.object({
  dayKey: z.string(),
  rank: z.number().int().min(1),
  exp: z.number().int().min(0),
  reputation: z.number().int().min(0),
});
export type WoodWarLastSettlement = z.infer<typeof WoodWarLastSettlementSchema>;

export const WoodWarReplaySummarySchema = z.object({
  hasReplay: z.boolean(),
  reportCount: z.number().int().min(0),
  waveCount: z.number().int().min(0),
  challengeLevel: z.number().int().min(0),
});
export type WoodWarReplaySummary = z.infer<typeof WoodWarReplaySummarySchema>;

export const WoodWarRewardTierSchema = z.object({
  from: z.number().int().min(1),
  to: z.number().int().min(1),
  exp: z.number().int().min(0),
  reputation: z.number().int().min(0),
});
export type WoodWarRewardTier = z.infer<typeof WoodWarRewardTierSchema>;

export const WoodWarWaveMilestoneSchema = z.object({
  waves: z.number().int().min(1),
  exp: z.number().int().min(0),
});

export const WoodWarInfoResponseSchema = z.object({
  status: WoodWarStatusSchema,
  finishTimestamp: z.number().int().min(0),
  now: z.number().int(),
  serverDayKey: z.string(),
  topRankings: z.array(WoodWarRankingItemSchema),
  fastVipRequired: z.number().int().min(0),
  fastTimesPerDay: z.number().int().min(0),
  maxTurn: z.number().int().min(1),
  helpText: z.string(),
  lastSettledRankReward: WoodWarLastSettlementSchema.nullable(),
  lastReplaySummary: WoodWarReplaySummarySchema.nullable(),
  rankRewardTiers: z.array(WoodWarRewardTierSchema),
  tierExpBase: z.number().int().min(0),
  waveMilestones: z.array(WoodWarWaveMilestoneSchema),
  passWavesRequired: z.number().int().min(1),
  maxLayer: z.number().int().min(1),
  // ref: data/tables/seed/wave7-wood-war.json settings.start_level / level_increase（由服务端下发，客户端不再硬编码）
  startLevel: z.number().int().min(1),
  levelIncrease: z.number().int().min(1),
});
export type WoodWarInfoResponse = z.infer<typeof WoodWarInfoResponseSchema>;

export const WoodWarRequestSchema = z.object({
  requestId: z.string().min(8).max(64),
});
export type WoodWarRequest = z.infer<typeof WoodWarRequestSchema>;

export const WoodWarReplayPayloadSchema = z.object({
  reports: z.array(z.unknown()),
  startTurnIndices: z.array(z.number().int().min(0)),
});
export type WoodWarReplayPayload = z.infer<typeof WoodWarReplayPayloadSchema>;

export const WoodWarChallengeResponseSchema = z.object({
  reportCount: z.number().int().min(0),
  startTurnIndex: z.array(z.number().int().min(0)),
  waveCount: z.number().int().min(0),
  enemyCount: z.number().int().min(0),
  totalDamage: z.number().int().min(0),
  roundsUsed: z.number().int().min(0),
  usedAllTurns: z.boolean(),
  loseNum: z.number().int().min(0),
  levelFinished: z.boolean(),
  nextChallengeLevel: z.number().int().min(0),
  allCleared: z.boolean(),
  noticeText: z.string(),
  rewardStatus: WoodWarStatusSchema,
  replayPayload: WoodWarReplayPayloadSchema,
});
export type WoodWarChallengeResponse = z.infer<typeof WoodWarChallengeResponseSchema>;

export const WoodWarClaimedBonusSchema = z.object({
  type: z.string(),
  amount: z.number().int().min(0),
  label: z.string(),
});
export type WoodWarClaimedBonus = z.infer<typeof WoodWarClaimedBonusSchema>;

export const WoodWarClaimResponseSchema = z.object({
  claimed: z.boolean(),
  expGranted: z.number().int().min(0),
  bonuses: z.array(WoodWarClaimedBonusSchema),
  rewardStatus: WoodWarStatusSchema,
});
export type WoodWarClaimResponse = z.infer<typeof WoodWarClaimResponseSchema>;

export const WoodWarFastCompleteStateSchema = z.enum(['FAILED', 'REWARD', 'FINISH']);
export type WoodWarFastCompleteState = z.infer<typeof WoodWarFastCompleteStateSchema>;

export const WoodWarFastCompleteResponseSchema = z.object({
  state: WoodWarFastCompleteStateSchema,
  levelFinished: z.boolean(),
  usedAllTurns: z.boolean(),
  loseNum: z.number().int().min(0),
  waveCount: z.number().int().min(0),
  enemyCount: z.number().int().min(0),
  totalDamage: z.number().int().min(0),
  status: WoodWarStatusSchema,
});
export type WoodWarFastCompleteResponse = z.infer<typeof WoodWarFastCompleteResponseSchema>;

export const WoodWarRankingResponseSchema = z.object({
  dayKey: z.string(),
  finishTimestamp: z.number().int().min(0),
  myRank: z.number().int().min(0),
  myEntry: WoodWarRankingItemSchema.nullable(),
  list: z.array(WoodWarRankingItemSchema),
});
export type WoodWarRankingResponse = z.infer<typeof WoodWarRankingResponseSchema>;

export const WoodWarLastReplayResponseSchema = z.object({
  hasReplay: z.boolean(),
  reports: z.array(z.unknown()),
  startTurnIndices: z.array(z.number().int().min(0)),
  waveCount: z.number().int().min(0),
  challengeLevel: z.number().int().min(0),
});
export type WoodWarLastReplayResponse = z.infer<typeof WoodWarLastReplayResponseSchema>;
