import { z } from 'zod';

export const CraftBetIdSchema = z.union([z.literal(1), z.literal(4), z.literal(5), z.literal(6), z.literal(8)]);
export type CraftBetId = z.infer<typeof CraftBetIdSchema>;

export const CraftBetWindowStatusSchema = z.enum(['NOT_OPEN', 'OPEN', 'CLOSED', 'REWARDED']);
export type CraftBetWindowStatus = z.infer<typeof CraftBetWindowStatusSchema>;

/** 提交格式统一为英文逗号分隔整数：排序题 4 个不重复正整数，比分题 2 个比分数字。 */
export const CraftBetChoiceInputSchema = z.object({
  betId: CraftBetIdSchema,
  betChoice: z.string().trim().min(1).max(64).regex(/^\d+(,\d+){1,3}$/, '押注答案格式不正确'),
});
export type CraftBetChoiceInput = z.infer<typeof CraftBetChoiceInputSchema>;

export const CraftBetCandidateViewSchema = z.object({
  choice: z.number().int(),
  label: z.string().min(1),
  subLabel: z.string().optional(),
});
export type CraftBetCandidateView = z.infer<typeof CraftBetCandidateViewSchema>;

export const CraftBetRoundViewSchema = z.object({
  betId: CraftBetIdSchema,
  roundIndex: z.number().int().min(0).max(4),
  title: z.string().min(1),
  questionText: z.string().min(1),
  orderTipText: z.string().optional(),
  extraTipText: z.string().optional(),
  scopeNote: z.string().min(1),
  windowStatus: CraftBetWindowStatusSchema,
  windowStartMs: z.number().int().min(0),
  windowEndMs: z.number().int().min(0),
  candidates: z.array(CraftBetCandidateViewSchema),
  myChoice: z.string().nullable(),
  isAuto: z.boolean(),
  /** 仅在该题窗口关闭（CLOSED/REWARDED）后才下发正确答案与我的得分；押注窗口 OPEN 时恒为 null，防抓包剧透！ */
  correctChoice: z.string().nullable(),
  // ref: PHASE-7-TASK-LIST.md L3849 单题得分由 seed rules 计分系数驱动，不按默认 16 分写死上限
  myPoint: z.number().int().min(0).nullable(),
  submittedCount: z.number().int().min(0),
});
export type CraftBetRoundView = z.infer<typeof CraftBetRoundViewSchema>;

export const CraftBetTopRankEntrySchema = z.object({
  rank: z.number().int().min(1),
  memberId: z.string().min(1),
  name: z.string().min(1),
  totalPoint: z.number().int().min(0),
  isMe: z.boolean(),
});
export type CraftBetTopRankEntry = z.infer<typeof CraftBetTopRankEntrySchema>;

export const CraftBetMatchSummarySchema = z.object({
  matchIndex: z.number().int().min(0).max(15),
  stage: z.enum(['R16', 'Q8', 'SEMI', 'BRONZE', 'FINAL']),
  stageLabel: z.string().min(1),
  contestantAId: z.number().int(),
  contestantAName: z.string().min(1),
  contestantBId: z.number().int(),
  contestantBName: z.string().min(1),
  /** 该大场是否已对该玩家公开（窗口未关闭前可展示赛程对阵，也可展示已结束大场；本任务卡规定对应轮次窗口关闭后公开全部赛果战报） */
  revealed: z.boolean(),
  formationA: z.number().int().nullable(),
  formationB: z.number().int().nullable(),
  winnerContestantId: z.number().int().nullable(),
  scoreText: z.string().nullable(),
  reportCount: z.number().int().min(0),
});
export type CraftBetMatchSummary = z.infer<typeof CraftBetMatchSummarySchema>;

export const CraftBetRankBonusPreviewSchema = z.object({
  rank: z.number().int().min(1).max(15),
  betPointPreview: z.number().int().min(0),
  giftText: z.string().min(1),
});
export type CraftBetRankBonusPreview = z.infer<typeof CraftBetRankBonusPreviewSchema>;

export const CraftBetStateResponseSchema = z.object({
  seasonKey: z.string().min(10).max(10),
  unlocked: z.boolean(),
  requiredLevel: z.number().int(),
  currentLevel: z.number().int(),
  seasonStartMs: z.number().int(),
  finalSettleAtMs: z.number().int(),
  seasonSettled: z.boolean(),
  serverTimeMs: z.number().int(),
  betPointsBalance: z.number().int().min(0),
  totalPoint: z.number().int().min(0).nullable(),
  myRank: z.number().int().min(1).nullable(),
  manualSubmittedCount: z.number().int().min(0).max(5),
  participantCount: z.number().int().min(0),
  topRanks: z.array(CraftBetTopRankEntrySchema),
  rankBonusTable: z.array(CraftBetRankBonusPreviewSchema),
  mySeasonGift: z
    .object({
      eligible: z.boolean(),
      rank: z.number().int().min(1).nullable(),
      giftText: z.string(),
      betPointsGranted: z.number().int().min(0),
      claimed: z.boolean(),
      canClaim: z.boolean(),
    })
    .nullable(),
  rulesText: z.string().min(1),
  rounds: z.array(CraftBetRoundViewSchema).length(5),
  matches: z.array(CraftBetMatchSummarySchema).length(16),
});
export type CraftBetStateResponse = z.infer<typeof CraftBetStateResponseSchema>;

export const CraftBetSubmitResponseSchema = z.object({
  ok: z.literal(true),
  betId: CraftBetIdSchema,
  betChoice: z.string(),
  message: z.string(),
});
export type CraftBetSubmitResponse = z.infer<typeof CraftBetSubmitResponseSchema>;

export const CraftBetClaimSeasonGiftResponseSchema = z.object({
  ok: z.literal(true),
  claimed: z.boolean(),
  alreadyClaimed: z.boolean(),
  betPointsGranted: z.number().int().min(0),
  rewardLabels: z.array(z.string()),
  message: z.string(),
});
export type CraftBetClaimSeasonGiftResponse = z.infer<typeof CraftBetClaimSeasonGiftResponseSchema>;

/** 比赛战报回放接口返回：完整 BattleReport 数组（BO5 系列赛返回多局数组，BO1 返回单元素数组）。 */
export const CraftBetMatchReplayResponseSchema = z.object({
  matchIndex: z.number().int(),
  title: z.string(),
  reports: z.array(z.unknown()),
});
export type CraftBetMatchReplayResponse = z.infer<typeof CraftBetMatchReplayResponseSchema>;

export const CraftSupportRewardItemSchema = z.object({
  supportId: z.string().min(1),
  targetPlayerId: z.string().min(1),
  targetName: z.string().min(1),
  turn: z.number().int().min(0).max(4),
  battleStatus: z.number().int(),
  moneyBonus: z.number().int().min(0),
  diamondBonus: z.number().int().min(0),
  /** 是否本轮比赛已结束并可查看胜负结果 */
  roundSettled: z.boolean(),
  /** 未结算为 null；已结算 true=选手获胜可领奖励，false=选手未获胜无奖励 */
  won: z.boolean().nullable(),
  claimed: z.boolean(),
  canClaim: z.boolean(),
  statusLabel: z.string().min(1),
  rewardPreviewText: z.string().min(1),
  settledAt: z.number().int().min(0),
});
export type CraftSupportRewardItem = z.infer<typeof CraftSupportRewardItemSchema>;

export const CraftSupportRewardListResponseSchema = z.object({
  items: z.array(CraftSupportRewardItemSchema),
  claimableCount: z.number().int().min(0),
  summaryText: z.string(),
});
export type CraftSupportRewardListResponse = z.infer<typeof CraftSupportRewardListResponseSchema>;

export const CraftSupportRewardClaimRequestSchema = z
  .object({
    requestId: z.string().min(8).max(64),
    supportIds: z.array(z.string().min(1)).max(50).optional(),
    claimAll: z.boolean().optional(),
  })
  .refine((v) => v.claimAll === true || (Array.isArray(v.supportIds) && v.supportIds.length > 0), {
    message: '请指定要领取的助威奖励或选择一键领取',
  });
export type CraftSupportRewardClaimRequest = z.infer<typeof CraftSupportRewardClaimRequestSchema>;

export const CraftSupportRewardClaimResponseSchema = z.object({
  ok: z.literal(true),
  claimedCount: z.number().int().min(0),
  totalMoneyGranted: z.number().int().min(0),
  totalDiamondGranted: z.number().int().min(0),
  rewardLabels: z.array(z.string()),
  message: z.string(),
});
export type CraftSupportRewardClaimResponse = z.infer<typeof CraftSupportRewardClaimResponseSchema>;

export const CraftSupportRewardReplayResponseSchema = z.object({
  supportId: z.string(),
  won: z.boolean(),
  report: z.unknown(),
});
export type CraftSupportRewardReplayResponse = z.infer<typeof CraftSupportRewardReplayResponseSchema>;
