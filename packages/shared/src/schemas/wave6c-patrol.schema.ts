/**
 * Wave 6C T6C-1 / T6C-2 共享契约：巡查槽位购买、特训符训练与商店黑市。
 *
 * - 配置文件：`data/tables/seed/wave6c-patrol.json`（原版 buy_patrol_slots 4 档 + 自设字段）
 * - 约束：本文件只依赖 zod，不得反向导入 wp12/wp7 schema（避免模块循环）；
 *   wp12-content.schema.ts 与 wp7-shops-economy.schema.ts 单向引用本文件。
 */
import { z } from 'zod';

const NonNegInt = z.number().int().min(0);
const PosInt = z.number().int().min(1);

/* -------------------------------------------------------------------------- */
/* 1. 配置表                                                                  */
/* -------------------------------------------------------------------------- */

export const Wave6cPatrolSlotTierSchema = z.object({
  slot: PosInt.max(50),
  cost: NonNegInt.max(1_000_000_000),
});
export type Wave6cPatrolSlotTier = z.infer<typeof Wave6cPatrolSlotTierSchema>;

export const Wave6cPatrolConfigSchema = z
  .object({
    source: z.string().min(1).max(400),
    buyPatrolSlots: z.array(Wave6cPatrolSlotTierSchema).min(1).max(20),
    patrol: z.object({
      baseSlots: PosInt.max(50),
      costCurrency: z.string().min(1).max(64),
      costCurrencyLabel: z.string().min(1).max(32).optional(),
      enforceDailyLimit: z.boolean().default(true),
    }),
    trainingTalisman: z.object({
      itemId: z.string().min(1).max(96),
      name: z.string().min(1).max(32),
      desc: z.string().min(1).max(200),
      sourceQuestId: PosInt.optional(),
      perTrainingCost: PosInt.max(99),
      freePerDay: NonNegInt.max(99),
      practiceReward: PosInt,
      exchange: z.object({
        costCurrency: z.string().min(1).max(64),
        costCurrencyLabel: z.string().min(1).max(32),
        costAmount: PosInt,
        receive: PosInt.max(99),
        maxPerCall: PosInt.max(99).optional(),
      }),
    }),
    blackMarket: z
      .object({
        enabled: z.boolean(),
        trigger: z.string().min(1).max(64),
        discountRate: z.number().gt(0).max(1),
        stockLimit: PosInt.max(99),
        refreshHours: PosInt.max(24 * 30),
        triggerRate: z.number().min(0).max(1).optional(),
        shelfSize: PosInt.max(20).optional(),
      })
      .optional(),
  })
  .superRefine((cfg, ctx) => {
    for (let i = 1; i < cfg.buyPatrolSlots.length; i += 1) {
      const prev = cfg.buyPatrolSlots[i - 1]!;
      const cur = cfg.buyPatrolSlots[i]!;
      if (cur.slot <= prev.slot) {
        ctx.addIssue({
          code: 'custom',
          path: ['buyPatrolSlots', i, 'slot'],
          message: '巡查槽位档位必须严格递增且不重复',
        });
      }
      if (cur.cost < prev.cost) {
        ctx.addIssue({
          code: 'custom',
          path: ['buyPatrolSlots', i, 'cost'],
          message: '巡查槽位档位价格不得低于前一档',
        });
      }
    }
  });
export type Wave6cPatrolConfig = z.infer<typeof Wave6cPatrolConfigSchema>;

/* -------------------------------------------------------------------------- */
/* 2. 巡查槽位 API                                                            */
/* -------------------------------------------------------------------------- */

export const Wave6cPatrolSlotStatusSchema = z.enum(['owned', 'next', 'locked']);
export type Wave6cPatrolSlotStatus = z.infer<typeof Wave6cPatrolSlotStatusSchema>;

export const Wave6cPatrolSlotTierViewSchema = Wave6cPatrolSlotTierSchema.extend({
  status: Wave6cPatrolSlotStatusSchema,
  owned: z.boolean(),
  next: z.boolean(),
});
export type Wave6cPatrolSlotTierView = z.infer<typeof Wave6cPatrolSlotTierViewSchema>;

export const Wave6cPatrolSlotsViewSchema = z.object({
  baseSlots: PosInt,
  currentSlots: PosInt,
  /** 已购最高档位；未购买任何档位时为 null（保持 baseSlots 默认行为）。 */
  purchasedSlot: PosInt.nullable(),
  currency: z.string().min(1),
  currencyLabel: z.string().min(1),
  dailyLimitEnabled: z.boolean(),
  dispatchesUsedToday: NonNegInt,
  dispatchesRemainingToday: NonNegInt,
  tiers: z.array(Wave6cPatrolSlotTierViewSchema),
  nextSlot: PosInt.nullable(),
  nextCost: NonNegInt.nullable(),
});
export type Wave6cPatrolSlotsView = z.infer<typeof Wave6cPatrolSlotsViewSchema>;

export const Wave6cPatrolSlotBuyRequestSchema = z
  .object({ slot: PosInt.max(50) })
  .strict();
export type Wave6cPatrolSlotBuyRequest = z.infer<typeof Wave6cPatrolSlotBuyRequestSchema>;

export const Wave6cPatrolSlotBuyResponseSchema = z.object({
  purchaseId: z.string().min(1),
  slot: PosInt,
  cost: NonNegInt,
  currency: z.string().min(1),
  currencyLabel: z.string().min(1),
  purchasedSlot: PosInt,
  currentSlots: PosInt,
  patrolSlots: Wave6cPatrolSlotsViewSchema,
});
export type Wave6cPatrolSlotBuyResponse = z.infer<typeof Wave6cPatrolSlotBuyResponseSchema>;

/* -------------------------------------------------------------------------- */
/* 3. 练功房特训与特训符兑换 API                                               */
/* -------------------------------------------------------------------------- */

export const Wave6cTrainingExchangeViewSchema = z.object({
  costCurrency: z.string().min(1),
  costCurrencyLabel: z.string().min(1),
  costAmount: PosInt,
  receive: PosInt,
  maxPerCall: PosInt,
  currencyOwned: NonNegInt,
});
export type Wave6cTrainingExchangeView = z.infer<typeof Wave6cTrainingExchangeViewSchema>;

export const Wave6cTrainingStateSchema = z.object({
  dateKey: z.string().min(1),
  talismanItemId: z.string().min(1),
  talismanName: z.string().min(1),
  talismanDesc: z.string().min(1),
  talismanOwned: NonNegInt,
  perTrainingCost: PosInt,
  freePerDay: NonNegInt,
  freeUsed: NonNegInt,
  freeRemaining: NonNegInt,
  practiceReward: PosInt,
  practiceBalance: NonNegInt,
  exchange: Wave6cTrainingExchangeViewSchema,
});
export type Wave6cTrainingState = z.infer<typeof Wave6cTrainingStateSchema>;

export const Wave6cTrainingRequestSchema = z.object({}).strict();
export type Wave6cTrainingRequest = z.infer<typeof Wave6cTrainingRequestSchema>;

export const Wave6cTrainingResultSchema = z.object({
  training: Wave6cTrainingStateSchema,
  free: z.boolean(),
  talismanSpent: NonNegInt,
  practiceGained: PosInt,
  practiceBalance: NonNegInt,
});
export type Wave6cTrainingResult = z.infer<typeof Wave6cTrainingResultSchema>;

export const Wave6cTalismanExchangeRequestSchema = z
  .object({ quantity: z.number().int().min(1).max(99).optional().default(1) })
  .strict();
export type Wave6cTalismanExchangeRequest = z.infer<typeof Wave6cTalismanExchangeRequestSchema>;

export const Wave6cTalismanExchangeResultSchema = z.object({
  quantity: PosInt,
  costCurrency: z.string().min(1),
  costCurrencyLabel: z.string().min(1),
  costPaid: PosInt,
  received: PosInt,
  training: Wave6cTrainingStateSchema,
});
export type Wave6cTalismanExchangeResult = z.infer<typeof Wave6cTalismanExchangeResultSchema>;

/* -------------------------------------------------------------------------- */
/* 4. 商店黑市视图（w7 schema 单向引用本文件）                                 */
/* -------------------------------------------------------------------------- */

/** 与 wp7 商店奖励/花费 grants 的 kind 枚举保持一致（服务端 Wp7RewardGrantView）。 */
export const Wave6cBlackMarketGrantKindSchema = z.enum([
  'GOLD',
  'SPIRIT',
  'COPPER',
  'STAMINA',
  'FRIENDSHIP',
  'PLAYER_EXP',
  'ITEM',
  'CURRENCY',
  'PRACTICE',
  'DIVINE_SOUL',
]);
export type Wave6cBlackMarketGrantKind = z.infer<typeof Wave6cBlackMarketGrantKindSchema>;

export const Wave6cBlackMarketGrantSchema = z.object({
  kind: Wave6cBlackMarketGrantKindSchema,
  key: z.string().min(1).max(64),
  label: z.string().min(1).max(48),
  amount: PosInt,
});
export type Wave6cBlackMarketGrant = z.infer<typeof Wave6cBlackMarketGrantSchema>;

export const Wave6cBlackMarketOfferSchema = z.object({
  stockId: z.string().min(1).max(160),
  offerId: z.string().min(1).max(192),
  templateId: z.number().int().min(0),
  name: z.string().min(1).max(120),
  description: z.string().max(240),
  rewards: z.array(Wave6cBlackMarketGrantSchema).min(1),
  /** 原版折扣前商店价（来自 wp7-shops-economy.json 的 cost.grants）。 */
  originalCost: z.array(Wave6cBlackMarketGrantSchema).min(1),
  /** 黑市折扣价（服务端权威核算，向上取整且至少为 1）。 */
  cost: z.array(Wave6cBlackMarketGrantSchema).min(1),
  discountRate: z.number().gt(0).max(1),
  stockLimit: PosInt,
  purchased: NonNegInt,
  remaining: NonNegInt,
  soldOut: z.boolean(),
});
export type Wave6cBlackMarketOffer = z.infer<typeof Wave6cBlackMarketOfferSchema>;

export const Wave6cBlackMarketStateSchema = z.object({
  active: z.boolean(),
  trigger: z.string().min(1),
  dateKey: z.string().min(1),
  refreshCount: NonNegInt,
  rollSeed: NonNegInt,
  discountRate: z.number().gt(0).max(1),
  stockLimit: PosInt,
  refreshHours: PosInt,
  expiresAt: NonNegInt,
  offers: z.array(Wave6cBlackMarketOfferSchema),
});
export type Wave6cBlackMarketState = z.infer<typeof Wave6cBlackMarketStateSchema>;
