/**
 * 高级招募任务线（P-01~P-04）统一契约：明月 line=mingyue / 赵云 line=zhaoyun。
 *
 * 权威真源：
 * - premium_general_quests：idgeneral_template=22 → quest_startid=1, quest_maxstep=3；
 *   idgeneral_template=69 → quest_startid=4, quest_maxstep=5；
 * - premium_quests（旧表）/ premium_quest_new（运行时键，物理文件 premium_quest_news.json）：id 4..9；
 * - premium_purple_gens：{num1,type9,amount10}/{num2,type10,amount100}/{num3,type30,amount1000}。
 */
import { z } from 'zod';
import { RewardSchema } from './tables.schema.js';

export const PremiumQuestLineIdSchema = z.enum(['mingyue', 'zhaoyun']);
export type PremiumQuestLineId = z.infer<typeof PremiumQuestLineIdSchema>;

export const PremiumQuestAwardKindSchema = z.enum(['none', 'general', 'artifact', 'resource']);
export type PremiumQuestAwardKind = z.infer<typeof PremiumQuestAwardKindSchema>;

export const PremiumQuestStepSchema = z.object({
  index: z.number().int().min(0),
  questId: z.number().int().positive(),
  needLabel: z.string(),
  awardLabel: z.string(),
  awardKind: PremiumQuestAwardKindSchema,
  awardParam: z.number().int().nullable(),
  awardAmount: z.number().int().min(0),
  descId: z.number().int().nullable(),
  goldCost: z.number().int().min(0),
  goldPaid: z.boolean(),
  done: z.boolean(),
});
export type PremiumQuestStep = z.infer<typeof PremiumQuestStepSchema>;

export const PremiumQuestLineSchema = z.object({
  line: PremiumQuestLineIdSchema,
  title: z.string(),
  generalName: z.string(),
  generalTemplateId: z.number().int().positive(),
  steps: z.array(PremiumQuestStepSchema),
  currentStep: z.number().int().min(0),
  completed: z.boolean(),
});
export type PremiumQuestLineState = z.infer<typeof PremiumQuestLineSchema>;

export const PremiumPurpleMilestoneTierSchema = z.object({
  num: z.number().int().positive(),
  type: z.number().int().min(0),
  typeLabel: z.string(),
  amount: z.number().int().min(0),
  claimed: z.boolean(),
  claimedAt: z.number().int().min(0),
});
export type PremiumPurpleMilestoneTier = z.infer<typeof PremiumPurpleMilestoneTierSchema>;

export const PremiumPurpleMilestoneStateSchema = z.object({
  ownedEligibleGenerals: z.number().int().min(0),
  claimedTiers: z.number().int().min(0),
  totalTiers: z.number().int().min(0),
  nextNum: z.number().int().positive().nullable(),
  nextTypeLabel: z.string().nullable(),
  nextAmount: z.number().int().min(0),
  canClaim: z.boolean(),
  allClaimed: z.boolean(),
  tiers: z.array(PremiumPurpleMilestoneTierSchema),
});
export type PremiumPurpleMilestoneState = z.infer<typeof PremiumPurpleMilestoneStateSchema>;

export const PremiumQuestStateResponseSchema = z.object({
  serverTime: z.number(),
  lines: z.array(PremiumQuestLineSchema),
  purpleMilestone: PremiumPurpleMilestoneStateSchema,
});
export type PremiumQuestStateResponse = z.infer<typeof PremiumQuestStateResponseSchema>;

export const PremiumQuestActionResponseSchema = z.object({
  line: PremiumQuestLineIdSchema,
  step: z.number().int().min(0),
  completed: z.boolean(),
  goldSpent: z.number().int().min(0),
  rewards: z.array(RewardSchema),
  state: PremiumQuestStateResponseSchema,
});
export type PremiumQuestActionResponse = z.infer<typeof PremiumQuestActionResponseSchema>;

export const PremiumQuestLineParamsSchema = z.object({
  line: PremiumQuestLineIdSchema,
});
