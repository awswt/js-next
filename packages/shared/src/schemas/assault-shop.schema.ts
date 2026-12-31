import { z } from 'zod';
import { RewardSchema } from './tables.schema.js';

/** 原始 seed 行（缺省列按 0 归一，见 normalizeAssaultShopRow）；device 表固定 4653 行。 */
export const Wp13AssaultShopSeedRowSchema = z
  .object({
    id: z.number().int().min(0).optional(),
    idassault_shop: z.number().int().positive(),
    treasure_type: z.number().int().min(0).optional(),
    param0: z.number().int().optional(),
    param1: z.number().int().optional(),
    cost_assault_score: z.number().int().min(0).optional(),
    req_level: z.number().int().min(0).optional(),
    quality: z.number().int().min(0).optional(),
    purchase_limit: z.number().int().min(0).optional(),
  })
  .passthrough();
export const Wp13AssaultShopSeedArraySchema = z.array(Wp13AssaultShopSeedRowSchema).length(4653);
export const Wp13AssaultShopItemsSeedSchema = z.union([
  Wp13AssaultShopSeedArraySchema,
  z.object({ rows: Wp13AssaultShopSeedArraySchema }).passthrough(),
]);

export const Wp13AssaultShopItemViewSchema = z.object({
  id: z.number().int().min(0),
  treasureType: z.number().int().min(0),
  param0: z.number().int(),
  param1: z.number().int(),
  costAssaultScore: z.number().int().min(0),
  reqLevel: z.number().int().min(0),
  quality: z.number().int().min(0),
  purchaseLimit: z.number().int().min(0),
  bought: z.number().int().min(0),
  remaining: z.number().int().min(0).nullable(),
  affordable: z.boolean(),
  levelLocked: z.boolean(),
  soldOut: z.boolean(),
  rewardPreview: RewardSchema,
});

export const Wp13AssaultShopGroupSchema = z.object({
  quality: z.number().int().min(0),
  items: z.array(Wp13AssaultShopItemViewSchema),
});

export const Wp13AssaultShopStateResponseSchema = z.object({
  windowKey: z.string().min(1),
  windowEndsAt: z.number().int().nullable(),
  assaultScore: z.number().int().min(0),
  score: z.number().int().min(0),
  groups: z.array(Wp13AssaultShopGroupSchema),
});

export const Wp13AssaultShopBuyRequestSchema = z
  .object({
    itemId: z.number().int().min(0),
    count: z.union([z.literal(1), z.literal(10)]),
    requestId: z.string().min(1).max(64).optional(),
  })
  .strict();

export const Wp13AssaultShopBuyResponseSchema = z.object({
  operate: z.literal('OK'),
  itemId: z.number().int().min(0),
  count: z.number().int().min(1),
  cost: z.number().int().min(0),
  rewards: z.array(RewardSchema),
  assaultScore: z.number().int().min(0),
  remaining: z.number().int().min(0).nullable(),
});

export const AssaultShopStateResponseSchema = Wp13AssaultShopStateResponseSchema;
export const AssaultShopBuyRequestSchema = Wp13AssaultShopBuyRequestSchema;
export const AssaultShopBuyResponseSchema = Wp13AssaultShopBuyResponseSchema;

export type Wp13AssaultShopItemView = z.infer<typeof Wp13AssaultShopItemViewSchema>;
export type Wp13AssaultShopStateResponse = z.infer<typeof Wp13AssaultShopStateResponseSchema>;
export type Wp13AssaultShopBuyRequest = z.infer<typeof Wp13AssaultShopBuyRequestSchema>;
export type Wp13AssaultShopBuyResponse = z.infer<typeof Wp13AssaultShopBuyResponseSchema>;
