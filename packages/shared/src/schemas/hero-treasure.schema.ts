import { z } from 'zod';

export const HERO_TREASURE_ITEM_STATES = [
  'PURCHASED',
  'LOCKED_CRAFT',
  'LOCKED_SERVER_DAYS',
  'BUYABLE',
  'NO_TOKEN',
  'SLOT_FULL',
] as const;
export const HeroTreasureItemStateSchema = z.enum(HERO_TREASURE_ITEM_STATES);
export type HeroTreasureItemState = z.infer<typeof HeroTreasureItemStateSchema>;

export const HeroTreasureBuyRequestSchema = z
  .object({
    id: z.number().int().min(1).max(100),
    requestId: z.string().min(1).max(64).optional(),
  })
  .strict();
export type HeroTreasureBuyRequest = z.infer<typeof HeroTreasureBuyRequestSchema>;

/** 珍宝阁 seed 原始行（wp13-guild-nation.json hero_shops，device 固定 100 行）。 */
export const HeroShopSeedRowSchema = z
  .object({
    id: z.number().int().min(1).max(100),
    quality: z.number().int().positive(),
    treasure_type: z.literal(54),
    param0: z.number().int().nonnegative(),
    param1: z.number().int().positive(),
    open_time: z.number().int().positive(),
    twomonth_time: z.number().int().positive().optional(),
    cost: z.literal(1),
  })
  .passthrough();
export const HeroShopsSeedSchema = z.array(HeroShopSeedRowSchema).length(100);

export const HeroTreasureItemSchema = z.object({
  id: z.number().int(),
  quality: z.number().int(),
  gemType: z.number().int(),
  gemTemplate: z.number().int(),
  cost: z.number().int(),
  openTime: z.number().int(),
  twomonthTime: z.number().int().optional(),
  param0: z.number().int(),
  param1: z.number().int(),
  treasureType: z.number().int(),
  unlocked: z.boolean(),
  purchased: z.boolean(),
  affordable: z.boolean(),
  slotAvailable: z.boolean(),
  rewardLabel: z.string(),
  state: HeroTreasureItemStateSchema,
});
export type HeroTreasureItem = z.infer<typeof HeroTreasureItemSchema>;

export const HeroTreasureStateSchema = z.object({
  heroToken: z.number(),
  gemSlot: z.object({ used: z.number().int(), max: z.number().int() }),
  craftMatch: z.number().int(),
  serverOpenDays: z.number().int(),
  items: z.array(HeroTreasureItemSchema),
});
export type HeroTreasureState = z.infer<typeof HeroTreasureStateSchema>;
