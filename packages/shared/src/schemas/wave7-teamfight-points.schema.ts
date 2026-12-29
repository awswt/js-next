/**
 * 阶段 7 Wave 7D · 57 团队争霸个人积分与赛季奖励契约。
 * ref: PHASE-7-TASK-LIST.md T7-D2 §5（行 3464-3483）
 */
import { z } from 'zod';

export const Wave7TeamfightRankingEntrySchema = z.object({
  rank: z.number().int().min(1),
  memberId: z.string().min(1),
  name: z.string().min(1),
  points: z.number().int().min(0),
  killStreak: z.number().int().min(0),
});
export type Wave7TeamfightRankingEntry = z.infer<typeof Wave7TeamfightRankingEntrySchema>;

export const Wave7TeamfightRulePreviewSchema = z.object({
  pointType: z.number().int().min(1).max(18),
  label: z.string().min(1),
  point: z.number().int(),
});
export type Wave7TeamfightRulePreview = z.infer<typeof Wave7TeamfightRulePreviewSchema>;

export const Wave7TeamfightRewardTierSchema = z.object({
  label: z.string().min(1),
  rank: z.number().int(),
  money: z.number().int().min(0),
  reputation: z.number().int().min(0),
  honorPoint: z.number().int().min(0),
});
export type Wave7TeamfightRewardTier = z.infer<typeof Wave7TeamfightRewardTierSchema>;

export const Wave7TeamfightRewardTierPreviewSchema = z.object({
  top3: z.array(Wave7TeamfightRewardTierSchema),
  note: z.string().min(1),
});
export type Wave7TeamfightRewardTierPreview = z.infer<typeof Wave7TeamfightRewardTierPreviewSchema>;

export const Wave7TeamfightRewardDisplaySchema = z.object({
  label: z.string().min(1),
  amount: z.number().int().min(0),
});
export type Wave7TeamfightRewardDisplay = z.infer<typeof Wave7TeamfightRewardDisplaySchema>;

export const Wave7TeamfightClaimableSeasonSchema = z.object({
  seasonKey: z.string().min(1),
  rank: z.number().int().min(1),
  bonusRank: z.number().int(),
  rewards: z.array(Wave7TeamfightRewardDisplaySchema),
});
export type Wave7TeamfightClaimableSeason = z.infer<typeof Wave7TeamfightClaimableSeasonSchema>;

export const Wave7TeamfightPointsStateResponseSchema = z.object({
  seasonKey: z.string().min(1),
  myPoints: z.number().int().min(0),
  myRank: z.number().int().min(0),
  killStreak: z.number().int().min(0),
  topRankings: z.array(Wave7TeamfightRankingEntrySchema),
  rulesPreview: z.array(Wave7TeamfightRulePreviewSchema),
  rewardTierPreview: Wave7TeamfightRewardTierPreviewSchema,
  claimableSeasons: z.array(Wave7TeamfightClaimableSeasonSchema),
});
export type Wave7TeamfightPointsStateResponse = z.infer<typeof Wave7TeamfightPointsStateResponseSchema>;

export const Wave7TeamfightClaimSeasonRequestSchema = z.object({
  seasonKey: z.string().min(4).max(20).optional(),
  requestId: z.string().min(8).max(64),
});
export type Wave7TeamfightClaimSeasonRequest = z.infer<typeof Wave7TeamfightClaimSeasonRequestSchema>;

export const Wave7TeamfightClaimSeasonResponseSchema = z.object({
  claimed: z.boolean(),
  idempotent: z.boolean(),
  seasonKey: z.string().min(1),
  rank: z.number().int().min(1),
  bonusRank: z.number().int(),
  rewards: z.array(Wave7TeamfightRewardDisplaySchema),
  displayRewards: z.array(Wave7TeamfightRewardDisplaySchema),
  message: z.string().min(1),
});
export type Wave7TeamfightClaimSeasonResponse = z.infer<typeof Wave7TeamfightClaimSeasonResponseSchema>;
