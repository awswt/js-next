/**
 * F-12 科举答题与结算宝箱奖励前后端共享契约（单一数据源）。
 *
 * 原版真源：js-origin/extracted/tables/device/quiz_bonuss.json（5 行，device=apk）、
 * consume_tips#31（"答题领取全部宝箱"，50 金币 gold）、CSQuizBonusRate_0x153 / SCQuizBonusRate_0x153。
 */
import { z } from 'zod';
import { PlayerStateResponseSchema } from './api.schema.js';

export const QuizOptionSchema = z.object({
  aid: z.number().int().min(1).max(8),
  text: z.string(),
});
export type QuizOption = z.infer<typeof QuizOptionSchema>;

export const QuizQuestionItemSchema = z.object({
  id: z.string().min(1),
  difficulty: z.number().int().min(1),
  question: z.string(),
  options: z.array(QuizOptionSchema),
  rewardCopper: z.number().int().min(0),
  rewardSpirit: z.number().int().min(0),
});
export type QuizQuestionItem = z.infer<typeof QuizQuestionItemSchema>;

export const QuizQuestionsResponseSchema = z.object({
  totalBank: z.number().int().min(0),
  roundId: z.string().min(1).optional(),
  questions: z.array(QuizQuestionItemSchema),
});
export type QuizQuestionsResponse = z.infer<typeof QuizQuestionsResponseSchema>;

export const QuizBonusRowSchema = z.object({
  id: z.number().int().positive(),
  idtreasure_type: z.number().int().positive(),
  rank_min: z.number().int().positive(),
  rank_max: z.number().int().positive(),
  param1: z.number().int().positive(),
});
export type QuizBonusRow = z.infer<typeof QuizBonusRowSchema>;

export const QuizBonusRewardItemSchema = z.object({
  idtreasure_type: z.number().int().positive(),
  type: z.enum(['COPPER', 'REPUTATION']),
  param1: z.number().int().positive(),
  label: z.string().min(1),
});
export type QuizBonusRewardItem = z.infer<typeof QuizBonusRewardItemSchema>;

export const QuizBonusLifecycleSchema = z.enum(['idle', 'in_progress', 'pending', 'claimed']);
export type QuizBonusLifecycle = z.infer<typeof QuizBonusLifecycleSchema>;

export const QuizRoundStatusSchema = z.enum([
  'in_progress',
  'pending',
  'daily_bonus_claimed',
  'insufficient_daily_quota',
]);
export type QuizRoundStatus = z.infer<typeof QuizRoundStatusSchema>;

export const QuizRoundResponseSchema = z.object({
  totalBank: z.number().int().min(0),
  roundId: z.string().min(1).nullable(),
  roundStatus: QuizRoundStatusSchema,
  roundSize: z.number().int().positive(),
  totalQuestions: z.number().int().min(0),
  answeredCount: z.number().int().min(0),
  correctCount: z.number().int().min(0),
  dailyAnswered: z.number().int().min(0),
  dailyLimit: z.number().int().positive(),
  dailyBonusClaimed: z.boolean(),
  insufficientForRound: z.boolean(),
  reusedRound: z.boolean(),
  questions: z.array(QuizQuestionItemSchema),
});
export type QuizRoundResponse = z.infer<typeof QuizRoundResponseSchema>;

export const QuizAnswerRequestSchema = z.object({
  questionId: z.string().min(1).max(64),
  aid: z.number().int().min(1).max(8),
  roundId: z.string().min(1).max(96).optional(),
});
export type QuizAnswerRequest = z.infer<typeof QuizAnswerRequestSchema>;

export const QuizAnswerResponseSchema = z.object({
  questionId: z.string().min(1),
  correct: z.boolean(),
  correctAid: z.number().int().min(1).max(8),
  rewardCopper: z.number().int().min(0),
  rewardSpirit: z.number().int().min(0),
  dailyAnswered: z.number().int().min(0).optional(),
  dailyLimit: z.number().int().min(1).optional(),
  roundId: z.string().min(1).nullable().optional(),
  totalQuestions: z.number().int().min(0).optional(),
  answeredCount: z.number().int().min(0).optional(),
  correctCount: z.number().int().min(0).optional(),
  scoreRank: z.number().int().min(1).nullable().optional(),
  bonusState: QuizBonusLifecycleSchema.optional(),
  bonusPending: z.boolean().optional(),
  tierBonus: z.array(QuizBonusRewardItemSchema).optional(),
  playerState: PlayerStateResponseSchema,
});
export type QuizAnswerResponse = z.infer<typeof QuizAnswerResponseSchema>;

export const QuizStateResponseSchema = z.object({
  roundId: z.string().min(1).nullable(),
  totalQuestions: z.number().int().min(0),
  answeredCount: z.number().int().min(0),
  correctCount: z.number().int().min(0),
  scoreRank: z.number().int().min(1).nullable(),
  bonusState: QuizBonusLifecycleSchema,
  tierBonus: z.array(QuizBonusRewardItemSchema),
  bonusPending: z.boolean(),
  bonusClaimed: z.boolean(),
  bonusPick: z.number().int().min(0).max(2).nullable(),
  bonusRate: z.union([z.literal(0), z.literal(1)]).nullable(),
  vipLevel: z.number().int().min(0),
  canTakeAll: z.boolean(),
  takeAllCost: z.number().int().positive(),
  takeAllMinVip: z.number().int().positive(),
  takeAllTip: z.string().min(1),
  dailyBonusClaimed: z.boolean().optional(),
  roundSize: z.number().int().positive().optional(),
});
export type QuizStateResponse = z.infer<typeof QuizStateResponseSchema>;

export const QuizBonusRequestSchema = z.object({
  roundId: z.string().min(1).max(96),
  rate: z.union([z.literal(0), z.literal(1)]),
  pick: z.union([z.literal(0), z.literal(1), z.literal(2)]).optional(),
});
export type QuizBonusRequest = z.infer<typeof QuizBonusRequestSchema>;

export const QuizBonusResponseSchema = z.object({
  roundId: z.string().min(1),
  rate: z.union([z.literal(0), z.literal(1)]),
  pick: z.union([z.literal(0), z.literal(1), z.literal(2)]).nullable(),
  cost: z.number().int().min(0),
  scoreRank: z.number().int().min(1),
  bonus: z.array(QuizBonusRewardItemSchema),
  alreadyClaimed: z.boolean(),
  playerState: PlayerStateResponseSchema,
});
export type QuizBonusResponse = z.infer<typeof QuizBonusResponseSchema>;
