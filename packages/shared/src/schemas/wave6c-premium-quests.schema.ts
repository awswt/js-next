/**
 * Wave 6C · T6C-8 高级招募任务线（明月 / 赵云）共享契约。
 * 原表：premium_quests(9) / premium_general_quests(2) / premium_quest_news(6) / premium_purple_gens(3)。
 * 自设字段：seed 顶层 quest_lines（线 id、标题、武将名）——原表 premium_general_quests 只有
 * idgeneral_template / quest_startid / quest_maxstep，界面两页签名称由本字段配置。
 */
import { z } from 'zod';
import { RewardSchema } from './tables.schema.js';

const NonNegInt = z.number().int().min(0);
const OptInt = z.number().int();

export const PremiumQuestRowSchema = z.object({
  id: z.number().int().positive(),
  need_treasure: OptInt.optional(),
  need_amount: NonNegInt.optional(),
  award_treasure: OptInt.optional(),
  award_param: OptInt.optional(),
  award_amount: NonNegInt.optional(),
  desc: OptInt.optional(),
  friendship: NonNegInt.optional(),
  gold_cost: NonNegInt.optional(),
});
export type PremiumQuestRow = z.infer<typeof PremiumQuestRowSchema>;

export const PremiumGeneralQuestRowSchema = z.object({
  idgeneral_template: z.number().int().positive(),
  quest_startid: z.number().int().positive(),
  quest_maxstep: z.number().int().positive(),
});
export type PremiumGeneralQuestRow = z.infer<typeof PremiumGeneralQuestRowSchema>;

export const PremiumPurpleGenRowSchema = z.object({
  num: z.number().int().positive(),
  type: z.number().int().min(0),
  amount: z.number().int().positive(),
});
export type PremiumPurpleGenRow = z.infer<typeof PremiumPurpleGenRowSchema>;

export const PremiumQuestLineConfigSchema = z.object({
  line: z.enum(['mingyue', 'zhaoyun']),
  title: z.string().min(1),
  general_name: z.string().min(1),
  general_template: z.number().int().positive(),
});
export type PremiumQuestLineConfig = z.infer<typeof PremiumQuestLineConfigSchema>;

export const Wave6cPremiumQuestsSeedSchema = z.object({
  premium_quests: z.array(PremiumQuestRowSchema).length(9),
  premium_general_quests: z.array(PremiumGeneralQuestRowSchema).length(2),
  premium_quest_news: z.array(PremiumQuestRowSchema).length(6),
  premium_purple_gens: z.array(PremiumPurpleGenRowSchema).length(3),
  quest_lines: z.array(PremiumQuestLineConfigSchema).length(2),
});
export type Wave6cPremiumQuestsSeed = z.infer<typeof Wave6cPremiumQuestsSeedSchema>;

export const PremiumQuestLineIdSchema = z.enum(['mingyue', 'zhaoyun']);
export type PremiumQuestLineId = z.infer<typeof PremiumQuestLineIdSchema>;

/** 单步展示/状态。need_treasure=null 时原版按累计活动进度 254 读取（need_amount>=1）。 */
export const PremiumQuestStepSchema = z.object({
  index: z.number().int().min(0),
  questId: z.number().int().positive(),
  needTreasure: z.number().int().min(0).nullable(),
  needAmount: NonNegInt,
  awardTreasure: z.number().int().min(0).nullable(),
  awardParam: z.number().int().min(0).nullable(),
  awardAmount: NonNegInt,
  descId: z.number().int().min(0).nullable(),
  friendship: NonNegInt,
  goldCost: NonNegInt,
  goldPaid: z.boolean(),
  done: z.boolean(),
});
export type PremiumQuestStep = z.infer<typeof PremiumQuestStepSchema>;

export const PremiumQuestLineStateSchema = z.object({
  line: PremiumQuestLineIdSchema,
  title: z.string().min(1),
  generalName: z.string().min(1),
  generalTemplateId: z.number().int().positive(),
  steps: z.array(PremiumQuestStepSchema),
  currentStep: z.number().int().min(0),
  completed: z.boolean(),
  purpleClaimed: z.boolean(),
  claimedAt: NonNegInt,
  canClaim: z.boolean(),
});
export type PremiumQuestLineState = z.infer<typeof PremiumQuestLineStateSchema>;

export const PremiumQuestStateResponseSchema = z.object({
  serverTime: NonNegInt,
  lines: z.array(PremiumQuestLineStateSchema),
  purpleGens: z.array(PremiumPurpleGenRowSchema),
});
export type PremiumQuestStateResponse = z.infer<typeof PremiumQuestStateResponseSchema>;

export const PremiumQuestActionRequestSchema = z.object({}).default({});
export const PremiumQuestActionResponseSchema = z.object({
  line: PremiumQuestLineIdSchema,
  step: z.number().int().min(0),
  completed: z.boolean(),
  goldSpent: NonNegInt,
  rewards: z.array(RewardSchema),
  state: PremiumQuestStateResponseSchema,
});
export type PremiumQuestActionResponse = z.infer<typeof PremiumQuestActionResponseSchema>;
