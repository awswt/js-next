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

/** 条件语义：原版 treasure 编号的口径（254/缺省=只读累计进度，255=扣活动积分，其余=扣对应资源）。 */
export const PremiumQuestNeedKindSchema = z.enum(['spend', 'points', 'progress', 'none']);
export type PremiumQuestNeedKind = z.infer<typeof PremiumQuestNeedKindSchema>;

/** 奖励语义：none=原版空奖励哨兵 255；general=武将；artifact=法宝实例；resource=常规资源。 */
export const PremiumQuestAwardKindSchema = z.enum(['none', 'general', 'artifact', 'resource']);
export type PremiumQuestAwardKind = z.infer<typeof PremiumQuestAwardKindSchema>;

/** 单步展示/状态。need_treasure=null 时原版按累计活动进度 254 读取（need_amount>=1）。 */
export const PremiumQuestStepSchema = z.object({
  index: z.number().int().min(0),
  questId: z.number().int().positive(),
  needTreasure: z.number().int().min(0).nullable(),
  needAmount: NonNegInt,
  needKind: PremiumQuestNeedKindSchema,
  needLabel: z.string().min(1),
  awardTreasure: z.number().int().min(0).nullable(),
  awardParam: z.number().int().min(0).nullable(),
  awardAmount: NonNegInt,
  awardKind: PremiumQuestAwardKindSchema,
  awardLabel: z.string().min(1),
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
});
export type PremiumQuestLineState = z.infer<typeof PremiumQuestLineStateSchema>;

/** 账号级紫将里程碑（原版 CSPremiumGen_0x338 / type 9/10/30 逐档领取）。 */
export const PremiumPurpleMilestoneTierSchema = z.object({
  num: z.number().int().positive(),
  type: z.number().int().min(0),
  typeLabel: z.string().min(1),
  amount: z.number().int().positive(),
  claimed: z.boolean(),
  claimedAt: NonNegInt,
});
export type PremiumPurpleMilestoneTier = z.infer<typeof PremiumPurpleMilestoneTierSchema>;

export const PremiumPurpleMilestoneStateSchema = z.object({
  /** 玩家拥有的非主角紫品及以上武将数（原版 color>=4 且 idgeneral_template!=0：quality ∈ GOLD/RED/GOD，不含 PURPLE 与主角）。 */
  ownedEligibleGenerals: NonNegInt,
  claimedTiers: NonNegInt,
  totalTiers: NonNegInt,
  nextNum: z.number().int().positive().nullable(),
  nextTypeLabel: z.string().min(1).nullable(),
  nextAmount: NonNegInt,
  canClaim: z.boolean(),
  allClaimed: z.boolean(),
  tiers: z.array(PremiumPurpleMilestoneTierSchema),
});
export type PremiumPurpleMilestoneState = z.infer<typeof PremiumPurpleMilestoneStateSchema>;

export const PremiumQuestStateResponseSchema = z.object({
  serverTime: NonNegInt,
  lines: z.array(PremiumQuestLineStateSchema),
  purpleGens: z.array(PremiumPurpleGenRowSchema),
  purpleMilestone: PremiumPurpleMilestoneStateSchema,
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
