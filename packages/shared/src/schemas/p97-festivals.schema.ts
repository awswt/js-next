/**
 * P9.7 WP17 shared contracts for the original festival, Chinese New Year and
 * Christmas lottery tables (11 tables / 1,654 rows).
 */
import { z } from 'zod';
import { RewardListSchema } from './api.schema.js';
import {
  EventClaimResponseSchema,
  Wp14bRawRewardSchema,
} from './wp14b-social-events.schema.js';

const Id = z.string().min(1).max(96);
const Int = z.number().int();
const NonNegInt = Int.min(0);
const PosInt = Int.positive();
const OptInt = Int.optional();
const OptNonNegInt = NonNegInt.optional();
const OptPosInt = PosInt.optional();
const Timestamp = Int.nonnegative();

export const P97_FESTIVAL_EVENT_KEYS = [
  'festival_lottery',
  'cny_lottery',
  'christmas',
] as const;
export type P97FestivalEventKey = (typeof P97_FESTIVAL_EVENT_KEYS)[number];

export const P97_LEGACY_FESTIVAL_KEYS = [
  'anniversary',
  'festival',
  'hequ-online',
] as const;
export type P97LegacyFestivalKey = (typeof P97_LEGACY_FESTIVAL_KEYS)[number];

const row = <T extends z.ZodRawShape>(shape: T) => z.object(shape).passthrough();

/* -------------------------------------------------------------------------- */
/* 1. Extracted seed rows (data/tables/seed/p97-festivals.json)               */
/* -------------------------------------------------------------------------- */

export const P97FestivalSettingRowSchema = row({
  idfestival: PosInt,
  item_num: PosInt,
  random_time_limit: OptNonNegInt,
  free_random_time: OptNonNegInt,
  draw_time_limit: PosInt,
  free_draw_time: OptNonNegInt,
  start_timestamp: OptNonNegInt,
  end_timestamp: OptNonNegInt,
  draw_time_buy_template: OptPosInt,
});

export const P97FestivalItemRowSchema = row({
  id: PosInt,
  idfestival: PosInt,
  level: OptNonNegInt,
  char_level: OptNonNegInt,
  idtreasure_type: OptNonNegInt,
  param0: OptInt,
  param1: OptNonNegInt,
  ratio: OptNonNegInt,
  draw_ratio: OptNonNegInt,
  quality: OptNonNegInt,
});

export const P97CnyLotteryItemRowSchema = row({
  id: PosInt,
  idevent: PosInt,
  treasure_type: OptNonNegInt,
  param0: OptInt,
  param1: OptNonNegInt,
  quility: OptNonNegInt,
});

export const P97CnySpecialItemRowSchema = row({
  id: PosInt,
  idevent: PosInt,
  treasure_type: OptNonNegInt,
  param0: OptInt,
  param1: OptNonNegInt,
  quality: OptNonNegInt,
});

export const P97ChristmasLotteryItemRowSchema = row({
  id: PosInt,
  idwave: PosInt,
  treasure_type: NonNegInt,
  param0: OptInt,
  param1: NonNegInt,
  chance: PosInt,
  isspecial: z.boolean().optional(),
  specialitemfreetimes: OptNonNegInt,
});

export const P97ChristmasExtraItemRowSchema = row({
  id: PosInt,
  idwave: PosInt,
  treasure_type: NonNegInt,
  param1: NonNegInt,
  chance: PosInt,
});

export const P97ChristmasGoldCostRowSchema = row({
  id: OptPosInt,
  idwave: PosInt,
  times: PosInt,
  cost: PosInt,
});

export const P97ChristmasTimesAwardRowSchema = row({
  id: PosInt,
  idwave: PosInt,
  times: PosInt,
  treasure_type: NonNegInt,
  param0: OptInt,
  param1: NonNegInt,
});

export const P97ChristmasRechargeRowSchema = row({
  id: PosInt,
  idrecharge: PosInt,
  gold_recharge: PosInt,
  chest_rank: PosInt,
});

export const P97ChristmasRechargeChestRowSchema = row({
  id: PosInt,
  idrecharge: PosInt,
  chest_rank: PosInt,
  treasure_type: NonNegInt,
  param0: OptInt,
  param1: NonNegInt,
});

export const P97ChristmasShopRowSchema = row({
  id: PosInt,
  price: PosInt,
  treasure_type: OptNonNegInt,
  param0: OptInt,
  param1: OptNonNegInt,
});

export type P97FestivalSettingRow = z.infer<typeof P97FestivalSettingRowSchema>;
export type P97FestivalItemRow = z.infer<typeof P97FestivalItemRowSchema>;
export type P97CnyLotteryItemRow = z.infer<typeof P97CnyLotteryItemRowSchema>;
export type P97CnySpecialItemRow = z.infer<typeof P97CnySpecialItemRowSchema>;
export type P97ChristmasLotteryItemRow = z.infer<
  typeof P97ChristmasLotteryItemRowSchema
>;
export type P97ChristmasExtraItemRow = z.infer<
  typeof P97ChristmasExtraItemRowSchema
>;
export type P97ChristmasGoldCostRow = z.infer<
  typeof P97ChristmasGoldCostRowSchema
>;
export type P97ChristmasTimesAwardRow = z.infer<
  typeof P97ChristmasTimesAwardRowSchema
>;
export type P97ChristmasRechargeRow = z.infer<
  typeof P97ChristmasRechargeRowSchema
>;
export type P97ChristmasRechargeChestRow = z.infer<
  typeof P97ChristmasRechargeChestRowSchema
>;
export type P97ChristmasShopRow = z.infer<typeof P97ChristmasShopRowSchema>;

export const P97FestivalsConfigSchema = z
  .object({
    schemaVersion: z.literal(1),
    meta: z.object({
      source: z.string().min(1),
      tableCounts: z.record(z.string(), NonNegInt),
      rowTotal: NonNegInt,
      missing: z.array(
        z.object({ table: z.string().min(1), reason: z.string().min(1) }).passthrough(),
      ),
    }),
    tables: z.object({
      festival_lottery_settings: z.array(P97FestivalSettingRowSchema).length(5),
      festival_lottery_item_templates: z.array(P97FestivalItemRowSchema).length(767),
      chinese_new_year_lottery_items: z.array(P97CnyLotteryItemRowSchema).length(300),
      chinese_new_year_lottery_special_items: z
        .array(P97CnySpecialItemRowSchema)
        .length(23),
      christmas_lottery_items: z.array(P97ChristmasLotteryItemRowSchema).length(207),
      christmas_lottery_extra_items: z.array(P97ChristmasExtraItemRowSchema).length(112),
      christmas_lottery_gold_costs: z.array(P97ChristmasGoldCostRowSchema).length(6),
      christmas_lottery_times_awards: z.array(P97ChristmasTimesAwardRowSchema).length(18),
      christmas_recharges: z.array(P97ChristmasRechargeRowSchema).length(32),
      christmas_recharge_chests: z
        .array(P97ChristmasRechargeChestRowSchema)
        .length(128),
      christmas_shops: z.array(P97ChristmasShopRowSchema).length(56),
    }),
  })
  .passthrough();
export type P97FestivalsConfig = z.infer<typeof P97FestivalsConfigSchema>;
export type P97FestivalTables = P97FestivalsConfig['tables'];

/* -------------------------------------------------------------------------- */
/* 2. Schedule / override adapter                                             */
/* -------------------------------------------------------------------------- */

export const P97FestivalWindowOverrideSchema = z
  .object({
    eventKey: z.enum(P97_FESTIVAL_EVENT_KEYS),
    enabled: z.boolean(),
    startsAt: Timestamp.optional(),
    endsAt: Timestamp.optional(),
    waveId: PosInt.optional(),
  })
  .strict();
export type P97FestivalWindowOverride = z.infer<typeof P97FestivalWindowOverrideSchema>;

export const P97FestivalWindowSchema = z
  .object({
    eventKey: z.enum(P97_FESTIVAL_EVENT_KEYS),
    label: z.string().min(1),
    open: z.boolean(),
    startsAt: Timestamp,
    endsAt: Timestamp,
    waveId: PosInt,
    periodKey: z.string().min(1),
    source: z.enum(['schedule', 'gm_override']),
  })
  .strict();
export type P97FestivalWindow = z.infer<typeof P97FestivalWindowSchema>;

/* -------------------------------------------------------------------------- */
/* 3. Player-facing festival state                                            */
/* -------------------------------------------------------------------------- */

export const P97FestivalPoolItemSchema = z
  .object({
    itemId: PosInt,
    eventKey: z.enum(P97_FESTIVAL_EVENT_KEYS),
    waveId: PosInt,
    treasureType: NonNegInt,
    param0: OptInt,
    amount: NonNegInt,
    label: z.string().min(1),
    quality: NonNegInt,
    chance: PosInt,
    special: z.boolean(),
    requiredDraws: OptNonNegInt,
  })
  .strict();
export type P97FestivalPoolItem = z.infer<typeof P97FestivalPoolItemSchema>;

export const P97FestivalTierSchema = z
  .object({
    tierId: PosInt,
    eventKey: z.enum(P97_FESTIVAL_EVENT_KEYS),
    waveId: PosInt,
    title: z.string().min(1),
    requiredDraws: PosInt,
    drawProgress: NonNegInt,
    claimable: z.boolean(),
    claimed: z.boolean(),
    reason: z.string().optional(),
    rawRewards: z.array(Wp14bRawRewardSchema),
  })
  .strict();
export type P97FestivalTier = z.infer<typeof P97FestivalTierSchema>;

export const P97FestivalWaveSchema = z
  .object({
    eventKey: z.enum(P97_FESTIVAL_EVENT_KEYS),
    waveId: PosInt,
    label: z.string().min(1),
    description: z.string().min(1),
    active: z.boolean(),
    freeDraws: NonNegInt,
    freeDrawsUsed: NonNegInt,
    freeDrawsRemaining: NonNegInt,
    drawCostGold: PosInt,
    totalDraws: NonNegInt,
    items: z.array(P97FestivalPoolItemSchema),
    tiers: z.array(P97FestivalTierSchema),
  })
  .strict();
export type P97FestivalWave = z.infer<typeof P97FestivalWaveSchema>;

export const P97ChristmasShopItemSchema = z
  .object({
    itemId: PosInt,
    price: PosInt,
    currencyTreasureType: PosInt,
    purchased: z.boolean(),
    affordable: z.boolean(),
    rawRewards: z.array(Wp14bRawRewardSchema),
  })
  .strict();
export type P97ChristmasShopItem = z.infer<typeof P97ChristmasShopItemSchema>;

export const P97ChristmasRechargeTierSchema = z
  .object({
    rechargeId: PosInt,
    chestRank: PosInt,
    requiredGold: PosInt,
    currentGold: NonNegInt,
    unlocked: z.boolean(),
    claimable: z.boolean(),
    claimed: z.boolean(),
    reason: z.string().optional(),
    rawRewards: z.array(Wp14bRawRewardSchema),
  })
  .strict();
export type P97ChristmasRechargeTier = z.infer<
  typeof P97ChristmasRechargeTierSchema
>;

export const P97FestivalsStateResponseSchema = z
  .object({
    serverTime: Timestamp,
    windows: z.array(P97FestivalWindowSchema).length(3),
    pools: z.array(
      z
        .object({
          eventKey: z.enum(P97_FESTIVAL_EVENT_KEYS),
          activeWaveId: PosInt,
          waves: z.array(P97FestivalWaveSchema),
        })
        .strict(),
    ),
    christmasShop: z.array(P97ChristmasShopItemSchema),
    christmasRechargeTiers: z.array(P97ChristmasRechargeTierSchema),
    christmasRechargeGold: NonNegInt,
    christmasCurrencyBalance: NonNegInt,
    paymentChannelsEnabled: z.boolean(),
    paymentDisabledReason: z.string().min(1),
  })
  .strict();
export type P97FestivalsStateResponse = z.infer<typeof P97FestivalsStateResponseSchema>;

/* -------------------------------------------------------------------------- */
/* 4. Commands and responses                                                  */
/* -------------------------------------------------------------------------- */

export const P97FestivalEventParamsSchema = z
  .object({ eventKey: z.enum(P97_FESTIVAL_EVENT_KEYS) })
  .strict();
export type P97FestivalEventParams = z.infer<typeof P97FestivalEventParamsSchema>;

export const P97FestivalStateQuerySchema = z
  .object({
    festivalWaveId: PosInt.optional(),
    cnyWaveId: PosInt.optional(),
    christmasWaveId: PosInt.optional(),
  })
  .strict();
export type P97FestivalStateQuery = z.infer<typeof P97FestivalStateQuerySchema>;

export const P97FestivalDrawRequestSchema = z
  .object({
    waveId: PosInt.optional(),
    count: z.union([z.literal(1), z.literal(10)]).default(1),
  })
  .strict();
export type P97FestivalDrawRequest = z.infer<typeof P97FestivalDrawRequestSchema>;

export const P97FestivalDrawResultSchema = z
  .object({
    itemId: PosInt,
    waveId: PosInt,
    title: z.string().min(1),
    rawRewards: z.array(Wp14bRawRewardSchema),
    rewards: RewardListSchema,
  })
  .strict();
export type P97FestivalDrawResult = z.infer<typeof P97FestivalDrawResultSchema>;

export const P97FestivalDrawResponseSchema = EventClaimResponseSchema.extend({
  eventKey: z.enum(P97_FESTIVAL_EVENT_KEYS),
  waveId: PosInt,
  drawCount: z.union([z.literal(1), z.literal(10)]),
  goldSpent: NonNegInt,
  freeDrawsUsed: NonNegInt,
  totalDraws: NonNegInt,
  results: z.array(P97FestivalDrawResultSchema),
}).strict();
export type P97FestivalDrawResponse = z.infer<typeof P97FestivalDrawResponseSchema>;

export const P97FestivalTierClaimRequestSchema = z
  .object({
    waveId: PosInt.optional(),
    tierId: PosInt.optional(),
  })
  .strict();
export type P97FestivalTierClaimRequest = z.infer<
  typeof P97FestivalTierClaimRequestSchema
>;

export const P97FestivalTierClaimResponseSchema = EventClaimResponseSchema.extend({
  eventKey: z.enum(P97_FESTIVAL_EVENT_KEYS),
  waveId: PosInt,
  tierId: PosInt,
}).strict();
export type P97FestivalTierClaimResponse = z.infer<
  typeof P97FestivalTierClaimResponseSchema
>;

export const P97ChristmasShopPurchaseRequestSchema = z
  .object({ itemId: PosInt })
  .strict();
export type P97ChristmasShopPurchaseRequest = z.infer<
  typeof P97ChristmasShopPurchaseRequestSchema
>;

export const P97ChristmasShopPurchaseResponseSchema = EventClaimResponseSchema.extend({
  itemId: PosInt,
  price: PosInt,
  currencyTreasureType: PosInt,
}).strict();
export type P97ChristmasShopPurchaseResponse = z.infer<
  typeof P97ChristmasShopPurchaseResponseSchema
>;

export const P97ChristmasRechargeClaimRequestSchema = z
  .object({
    rechargeId: PosInt,
    chestRank: PosInt,
  })
  .strict();
export type P97ChristmasRechargeClaimRequest = z.infer<
  typeof P97ChristmasRechargeClaimRequestSchema
>;

export const P97ChristmasRechargeClaimResponseSchema = EventClaimResponseSchema.extend({
  eventKey: z.literal('christmas'),
  rechargeId: PosInt,
  chestRank: PosInt,
}).strict();
export type P97ChristmasRechargeClaimResponse = z.infer<
  typeof P97ChristmasRechargeClaimResponseSchema
>;

/* Legacy P9.5 aliases are retained as typed adapters for existing clients. */
export const P97LegacyFestivalKeySchema = z.enum(P97_LEGACY_FESTIVAL_KEYS);
export type P97LegacyFestivalClaim = z.infer<typeof P97LegacyFestivalKeySchema>;

export { EventClaimResponseSchema };
