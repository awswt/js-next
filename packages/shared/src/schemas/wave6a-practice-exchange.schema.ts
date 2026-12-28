/**
 * Wave 6A · T6A-2 修为兑换（/practice-exchange/*）共享 Zod 契约。
 * 本文件必须保持零运行期环境依赖（仅 zod）。
 */
import { z } from 'zod';

/** 经验兑换每日最小等级（practice_exchanges 表最低 level=60）。 */
export const PRACTICE_EXCHANGE_EXP_MIN_LEVEL = 60;
/** 经验/元宝兑换表最大等级（超过按 110 行计）。 */
export const PRACTICE_EXCHANGE_MAX_LEVEL = 110;
/** 铜钱兑换最小等级（practice_money_exchanges 表最低 level=88）。 */
export const PRACTICE_EXCHANGE_MONEY_MIN_LEVEL = 88;
/** 经验 + 元宝每日共享兑换上限。 */
export const PRACTICE_EXCHANGE_EXP_GOLD_LIMIT = 10;
/** 铜钱每日兑换上限。 */
export const PRACTICE_EXCHANGE_MONEY_LIMIT = 20;

export const PracticeExchangeRowSchema = z.object({
  level: z.number().int().positive(),
  exp: z.number().int().nonnegative(),
  practice: z.number().int().nonnegative(),
  practice_gold: z.number().int().nonnegative(),
});
export type PracticeExchangeRow = z.infer<typeof PracticeExchangeRowSchema>;

export const PracticeExchangeGoldRowSchema = z.object({
  times: z.number().int().positive(),
  gold: z.number().int().nonnegative(),
});
export type PracticeExchangeGoldRow = z.infer<typeof PracticeExchangeGoldRowSchema>;

export const PracticeExchangeRateRowSchema = z.object({
  id: z.number().int().positive(),
  rate: z.number().int().nonnegative(),
});
export type PracticeExchangeRateRow = z.infer<typeof PracticeExchangeRateRowSchema>;

export const PracticeMoneyExchangeRowSchema = z.object({
  id: z.number().int(),
  level: z.number().int().positive(),
  times: z.number().int().positive(),
  money: z.number().int().nonnegative(),
  practice: z.number().int().nonnegative(),
});
export type PracticeMoneyExchangeRow = z.infer<typeof PracticeMoneyExchangeRowSchema>;

export const PracticeExchangePackSchema = z.object({
  practice_exchanges: z.array(PracticeExchangeRowSchema).min(1),
  practice_exchange_golds: z.array(PracticeExchangeGoldRowSchema).min(1),
  practice_exchange_rates: z.array(PracticeExchangeRateRowSchema).min(1),
  practice_money_exchanges: z.array(PracticeMoneyExchangeRowSchema).min(1),
});
export type PracticeExchangePack = z.infer<typeof PracticeExchangePackSchema>;

export const PracticeExchangeKindSchema = z.enum(['exp', 'gold', 'copper']);
export type PracticeExchangeKind = z.infer<typeof PracticeExchangeKindSchema>;

export const PracticeExchangeActionRequestSchema = z
  .object({
    times: z.number().int().min(1).max(1).optional(),
  })
  .strict();
export type PracticeExchangeActionRequest = z.infer<typeof PracticeExchangeActionRequestSchema>;

export const PracticeExchangeActionResponseSchema = z.object({
  kind: PracticeExchangeKindSchema,
  expCost: z.number().int().nonnegative(),
  goldCost: z.number().int().nonnegative(),
  moneyCost: z.number().int().nonnegative(),
  /** 暴击档位：0=1x，1=1.5x，2=2x（铜钱兑换恒为 0）。 */
  cri: z.union([z.literal(0), z.literal(1), z.literal(2)]),
  basePractice: z.number().int().nonnegative(),
  practiceGained: z.number().int().nonnegative(),
  expTimes: z.number().int().nonnegative(),
  goldTimes: z.number().int().nonnegative(),
  moneyTimes: z.number().int().nonnegative(),
  expLimit: z.number().int().positive(),
  moneyLimit: z.number().int().positive(),
  /** 最新修为（practice 货币）余额。 */
  practice: z.number().int().nonnegative(),
});
export type PracticeExchangeActionResponse = z.infer<typeof PracticeExchangeActionResponseSchema>;

export const PracticeExchangeStateResponseSchema = z.object({
  practice: z.number().int().nonnegative(),
  experience: z.number().int().nonnegative(),
  level: z.number().int().positive(),
  expTimes: z.number().int().nonnegative(),
  goldTimes: z.number().int().nonnegative(),
  moneyTimes: z.number().int().nonnegative(),
  expGoldLimit: z.number().int().positive(),
  moneyLimit: z.number().int().positive(),
  /** 经验与元宝共享 expTimes+goldTimes<10，两者剩余次数相同。 */
  expRemaining: z.number().int().nonnegative(),
  goldRemaining: z.number().int().nonnegative(),
  copperRemaining: z.number().int().nonnegative(),
  /** 下一次经验兑换所需经验（等级不足或次数用尽为 null）。 */
  nextExpCost: z.number().int().nonnegative().nullable(),
  /** 下一次元宝兑换所需元宝（等级不足或次数用尽为 null）。 */
  nextGoldCost: z.number().int().nonnegative().nullable(),
  /** 下一次铜钱兑换所需铜钱（等级不足 88 或次数用尽为 null）。 */
  nextMoneyCost: z.number().int().nonnegative().nullable(),
  basePractice: z.number().int().nonnegative(),
  basePracticeGold: z.number().int().nonnegative(),
  moneyPractice: z.number().int().nonnegative(),
  /** 下一次经验/元宝兑换的经验消耗百分比（数组下标 expTimes+goldTimes），用尽为 null。 */
  ratePct: z.number().int().nonnegative().nullable(),
});
export type PracticeExchangeStateResponse = z.infer<typeof PracticeExchangeStateResponseSchema>;
