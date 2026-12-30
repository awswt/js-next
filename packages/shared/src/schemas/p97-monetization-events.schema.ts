/**
 * Phase 9.7 WP18 · 29 张商业化运营活动表与前后端权威协议。
 *
 * 原始表保留 snake_case 字段名，避免提取层和原版口径发生二次翻译。
 * 所有可写请求均由服务端重新校验资格、时间窗与支付开关，客户端不得提交奖励或概率。
 */
import { z } from 'zod';
import { RewardListSchema, TimestampSchema } from './api.schema.js';

const Int = z.number().int();
const NonNegInt = z.number().int().min(0);
const PosInt = z.number().int().positive();
const OptionalInt = Int.optional();
const OptionalPosInt = PosInt.optional();
// 解码后的原表用 -1 表示空槽位（ZigZag 已解码，勿再乘除 2）；仅哨兵字段允许 -1。
const SentinelInt = z.number().int().min(-1);

export const P97_MONETIZATION_TABLE_COUNTS = Object.freeze({
  first_recharge_awards: 9,
  first_recharge_award_news: 9,
  first_order_bonuss: 8,
  fund_templates: 2,
  fund_returns: 32,
  fund_return_olds: 32,
  gift_bags: 5,
  gift_bag_items: 25,
  gift_bag_olds: 5,
  gift_bag_item_olds: 22,
  gift_templates: 28,
  gift_template_bonuss: 107,
  recharge_activity_golds: 48,
  recharge_activity_items: 30,
  recharge_activity_packages: 195,
  recharge_activity_singles: 4,
  consume_activity_templates: 6,
  consume_activity_bonuss: 12,
  cost_times_templates: 108,
  cost_times_bonuss: 126,
  gold_consume_lotterys: 8,
  groupon_templates: 11,
  groupon_new_templates: 40,
  packgeneral_shops: 1,
  packgeneral_times: 1,
  sp_general_event_settings: 2,
  sp_general_event_type_chances: 4,
  lottery_event_settings: 1,
  lottery_event_type_chances: 4,
} as const);

export type P97MonetizationTableName = keyof typeof P97_MONETIZATION_TABLE_COUNTS;

/* -------------------------------------------------------------------------- */
/* 29 source tables                                                            */
/* -------------------------------------------------------------------------- */

export const P97FirstRechargeAwardRowSchema = z
  .object({
    id: PosInt,
    treasure1_type: PosInt,
    treasure1_param0: OptionalInt,
    treasure1_param1: NonNegInt,
    // ref: extracted/tables/device/first_recharge_awards.json & first_recharge_award_news.json（已解码：-1 表示无第二档奖励）
    treasure2_type: SentinelInt.optional(),
    treasure2_param1: OptionalPosInt,
    require_level: OptionalPosInt,
  })
  .strict();

export const P97FirstOrderBonusRowSchema = z
  .object({
    id: OptionalPosInt,
    name: z.string().min(1).max(64),
    treasure_type: PosInt,
    param0: OptionalInt,
    param1: NonNegInt,
  })
  .strict();

export const P97FundTemplateRowSchema = z
  .object({
    id: PosInt,
    idevent: PosInt,
    cost: NonNegInt,
    return_day: PosInt,
  })
  .strict();

export const P97FundReturnRowSchema = z
  .object({
    id: PosInt,
    idfund: PosInt,
    day: PosInt,
    treasure_type: PosInt,
    param1: NonNegInt,
  })
  .strict();

export const P97GiftBagRowSchema = z
  .object({
    id: PosInt,
    cost: NonNegInt.optional(),
    required_vip_level: OptionalPosInt,
  })
  .strict();

export const P97GiftBagItemRowSchema = z
  .object({
    id: PosInt,
    idgift_bag: PosInt,
    treasure_type: PosInt,
    param0: OptionalInt,
    param1: NonNegInt,
  })
  .strict();

export const P97GiftBagOldRowSchema = z
  .object({
    id: PosInt,
    cost: NonNegInt,
  })
  .strict();

export const P97GiftTemplateRowSchema = z
  .object({
    id: PosInt,
    name: z.string().min(1).max(128),
    unique: z.boolean(),
  })
  .strict();

export const P97GiftTemplateBonusRowSchema = z
  .object({
    id: PosInt,
    idgift_template: PosInt,
    idtreasure_type: PosInt,
    param1: NonNegInt,
  })
  .strict();

export const P97RechargeActivityGoldRowSchema = z
  .object({
    id: PosInt,
    requirement: NonNegInt,
    bonus: NonNegInt,
  })
  .strict();

export const P97RechargeActivityItemRowSchema = z
  .object({
    id: PosInt,
    idchest: PosInt,
    requirement: NonNegInt,
    treasure_type: PosInt,
    param1: NonNegInt,
  })
  .strict();

export const P97RechargeActivityPackageRowSchema = z
  .object({
    id: PosInt,
    type: PosInt,
    level: NonNegInt,
    treasure_type: PosInt,
    param1: NonNegInt,
  })
  .strict();

export const P97ConsumeActivityTemplateRowSchema = z
  .object({
    idrank: PosInt,
    require_consume: NonNegInt,
    recharge_bonus: NonNegInt,
  })
  .strict();

export const P97ConsumeActivityBonusRowSchema = z
  .object({
    id: PosInt,
    bonus_type: NonNegInt,
    consume_rank: PosInt,
    treasure_type: PosInt,
    param0: OptionalInt,
    param1: NonNegInt,
  })
  .strict();

export const P97CostTimesTemplateRowSchema = z
  .object({
    idcost_times: PosInt,
    idwave: PosInt,
    cost_times_type: PosInt,
    times: NonNegInt,
  })
  .strict();

export const P97CostTimesBonusRowSchema = z
  .object({
    id: PosInt,
    idcost_times: PosInt,
    treasure_type: PosInt,
    param0: OptionalInt,
    param1: NonNegInt,
  })
  .strict();

export const P97GoldConsumeLotteryRowSchema = z
  .object({
    id: PosInt,
    idtreasure_type: PosInt,
    param1: NonNegInt,
    chance: NonNegInt,
  })
  .strict();

export const P97GrouponTemplateRowSchema = z
  .object({
    id: PosInt,
    groupon_type: PosInt,
    rank: NonNegInt,
    award_type: PosInt,
    award_param: NonNegInt,
    need_num: NonNegInt,
    self_need_num: OptionalPosInt,
    spectator: z.boolean().optional(),
  })
  .strict();

export const P97PackGeneralShopRowSchema = z
  .object({
    id: PosInt,
    price: NonNegInt,
    param0: OptionalInt,
    param1: NonNegInt,
    iconid: OptionalPosInt,
  })
  .strict();

export const P97PackGeneralTimeRowSchema = z
  .object({
    id: PosInt,
    starttime: NonNegInt,
    endtime: NonNegInt,
  })
  .strict();

export const P97SpGeneralSettingRowSchema = z
  .object({
    id: PosInt,
    generalid: PosInt,
    end_timestamp: NonNegInt,
    lottery_startTime: NonNegInt,
    lottery_endTime: NonNegInt,
  })
  .strict();

export const P97SpGeneralChanceRowSchema = z
  .object({
    id_event_type: PosInt,
    desc: z.string().min(1),
    chance: NonNegInt.optional(),
  })
  .strict();

export const P97LotterySettingRowSchema = z
  .object({
    id: PosInt,
    desc: z.string().min(1),
    end_timestamp: NonNegInt,
    lottery_startTime: NonNegInt,
    lottery_endTime: NonNegInt,
    bonus_type: PosInt,
    bonus_param0: OptionalInt,
    bonus_param1: NonNegInt,
  })
  .strict();

export const P97LotteryChanceRowSchema = z
  .object({
    id: PosInt,
    id_event: PosInt,
    event_type: PosInt,
    desc: z.string().min(1),
    chance: NonNegInt.optional(),
    // ref: extracted/tables/device/lottery_event_type_chances.json（已解码：-1 表示不消耗宝物）
    cost_treasure_type: SentinelInt.optional(),
    cost_treasure_param1: OptionalPosInt,
  })
  .strict();

export const P97MonetizationTablesSchema = z
  .object({
    first_recharge_awards: z.array(P97FirstRechargeAwardRowSchema),
    first_recharge_award_news: z.array(P97FirstRechargeAwardRowSchema),
    first_order_bonuss: z.array(P97FirstOrderBonusRowSchema),
    fund_templates: z.array(P97FundTemplateRowSchema),
    fund_returns: z.array(P97FundReturnRowSchema),
    fund_return_olds: z.array(P97FundReturnRowSchema),
    gift_bags: z.array(P97GiftBagRowSchema),
    gift_bag_items: z.array(P97GiftBagItemRowSchema),
    gift_bag_olds: z.array(P97GiftBagOldRowSchema),
    gift_bag_item_olds: z.array(P97GiftBagItemRowSchema),
    gift_templates: z.array(P97GiftTemplateRowSchema),
    gift_template_bonuss: z.array(P97GiftTemplateBonusRowSchema),
    recharge_activity_golds: z.array(P97RechargeActivityGoldRowSchema),
    recharge_activity_items: z.array(P97RechargeActivityItemRowSchema),
    recharge_activity_packages: z.array(P97RechargeActivityPackageRowSchema),
    recharge_activity_singles: z.array(P97RechargeActivityItemRowSchema),
    consume_activity_templates: z.array(P97ConsumeActivityTemplateRowSchema),
    consume_activity_bonuss: z.array(P97ConsumeActivityBonusRowSchema),
    cost_times_templates: z.array(P97CostTimesTemplateRowSchema),
    cost_times_bonuss: z.array(P97CostTimesBonusRowSchema),
    gold_consume_lotterys: z.array(P97GoldConsumeLotteryRowSchema),
    groupon_templates: z.array(P97GrouponTemplateRowSchema),
    groupon_new_templates: z.array(P97GrouponTemplateRowSchema),
    packgeneral_shops: z.array(P97PackGeneralShopRowSchema),
    packgeneral_times: z.array(P97PackGeneralTimeRowSchema),
    sp_general_event_settings: z.array(P97SpGeneralSettingRowSchema),
    sp_general_event_type_chances: z.array(P97SpGeneralChanceRowSchema),
    lottery_event_settings: z.array(P97LotterySettingRowSchema),
    lottery_event_type_chances: z.array(P97LotteryChanceRowSchema),
  })
  .strict();

export type P97MonetizationTables = z.infer<typeof P97MonetizationTablesSchema>;

export const P97MonetizationSeedSchema = z
  .object({
    schemaVersion: z.literal(1),
    meta: z
      .object({
  source: z.literal('js-origin/extracted/tables/device'),
        sourceSha256: z.string().regex(/^[0-9a-f]{64}$/),
        tableCount: z.literal(29),
        tableCounts: z.record(z.string(), NonNegInt),
        rowTotal: z.literal(885),
      })
      .strict(),
    tables: P97MonetizationTablesSchema,
  })
  .strict()
  .superRefine((seed, ctx) => {
    let total = 0;
    for (const [name, expected] of Object.entries(P97_MONETIZATION_TABLE_COUNTS)) {
      const actual = seed.tables[name as P97MonetizationTableName].length;
      total += actual;
      if (seed.meta.tableCounts[name] !== actual) {
        ctx.addIssue({
          code: 'custom',
          path: ['meta', 'tableCounts', name],
          message: `${name} count metadata does not match rows`,
        });
      }
      if (actual !== expected) {
        ctx.addIssue({
          code: 'custom',
          path: ['tables', name],
          message: `${name}: expected ${expected} rows, got ${actual}`,
        });
      }
    }
    if (total !== seed.meta.rowTotal) {
      ctx.addIssue({
        code: 'custom',
        path: ['meta', 'rowTotal'],
        message: `expected rowTotal ${total}, got ${seed.meta.rowTotal}`,
      });
    }
  });

export type P97MonetizationSeed = z.infer<typeof P97MonetizationSeedSchema>;

/* -------------------------------------------------------------------------- */
/* API view schemas                                                            */
/* -------------------------------------------------------------------------- */

export const P97_EVENT_KEYS = [
  'first_recharge',
  'growth_fund',
  'gift_bag',
  'groupon',
  'recharge_activity',
  'consume_activity',
  'cost_times',
  'sp_general_event',
  'lottery_event',
  'packgeneral',
] as const;
export type P97EventKey = (typeof P97_EVENT_KEYS)[number];

export const P97RawRewardViewSchema = z
  .object({
    treasureType: PosInt,
    amount: NonNegInt,
    param0: OptionalInt,
    label: z.string().min(1),
  })
  .strict();
export type P97RawRewardView = z.infer<typeof P97RawRewardViewSchema>;

export const P97EventWindowViewSchema = z
  .object({
    eventKey: z.enum(P97_EVENT_KEYS),
    label: z.string().min(1),
    active: z.boolean(),
    enabled: z.boolean(),
    startsAt: TimestampSchema,
    endsAt: TimestampSchema,
    source: z.enum(['schedule', 'gm_override']),
    waveId: PosInt.optional(),
  })
  .strict();
export type P97EventWindowView = z.infer<typeof P97EventWindowViewSchema>;

export const P97WalletViewSchema = z
  .object({
    gold: NonNegInt,
    copper: NonNegInt,
    spirit: NonNegInt,
    level: PosInt,
    vipLevel: NonNegInt,
    rechargeCents: NonNegInt,
    rechargeCount: NonNegInt,
    consumeUnits: NonNegInt,
    periodRechargeCents: NonNegInt,
    periodRechargeCount: NonNegInt,
    periodConsumeUnits: NonNegInt,
    periodConsumeCount: NonNegInt,
    dayConsumeUnits: NonNegInt,
    dayConsumeCount: NonNegInt,
  })
  .strict();
export type P97WalletView = z.infer<typeof P97WalletViewSchema>;

export const P97OfferViewSchema = z
  .object({
    eventKey: z.string().min(1),
    periodKey: z.string().min(1),
    slotKey: z.string().min(1),
    sourceTable: z.string().min(1),
    title: z.string().min(1),
    description: z.string().min(1),
    rawRewards: z.array(P97RawRewardViewSchema),
    rewards: RewardListSchema,
    eligible: z.boolean(),
    claimed: z.boolean(),
    claimable: z.boolean(),
    paymentRequired: z.boolean(),
    reason: z.string().min(1).optional(),
  })
  .strict();
export type P97OfferView = z.infer<typeof P97OfferViewSchema>;

export const P97RechargeChestViewSchema = z
  .object({
    chestId: PosInt,
    requirement: NonNegInt,
    rawRewards: z.array(P97RawRewardViewSchema),
    rewards: RewardListSchema,
    claimable: z.boolean(),
    claimed: z.boolean(),
    unavailableReason: z.string().min(1).optional(),
  })
  .strict();

export const P97ConsumeRankViewSchema = z
  .object({
    rank: PosInt,
    requireConsume: NonNegInt,
    rechargeBonus: NonNegInt,
    rawRewards: z.array(P97RawRewardViewSchema),
    rewards: RewardListSchema,
    eligible: z.boolean(),
    claimable: z.boolean(),
    claimed: z.boolean(),
    unavailableReason: z.string().min(1).optional(),
  })
  .strict();

export const P97ConsumeLotteryViewSchema = z
  .object({
    id: PosInt,
    chance: NonNegInt,
    rawReward: P97RawRewardViewSchema,
  })
  .strict();

export const P97ConsumeLotteryStateSchema = z
  .object({
    chances: z.array(P97ConsumeLotteryViewSchema),
    drawnToday: z.boolean(),
    claimable: z.boolean(),
    unavailableReason: z.string().min(1).optional(),
  })
  .strict();

export const P97FundDayViewSchema = z
  .object({
    day: PosInt,
    rawRewards: z.array(P97RawRewardViewSchema),
    rewards: RewardListSchema,
    unlocked: z.boolean(),
    claimable: z.boolean(),
    claimed: z.boolean(),
    unavailableReason: z.string().min(1).optional(),
  })
  .strict();

export const P97FundViewSchema = z
  .object({
    id: PosInt,
    cost: NonNegInt,
    returnDay: PosInt,
    purchased: z.boolean(),
    purchasedAt: TimestampSchema.nullable(),
    activationAvailable: z.boolean(),
    activationReason: z.string().min(1).optional(),
    paymentPending: z.boolean(),
    pendingOrderId: z.string().min(1).nullable(),
    days: z.array(P97FundDayViewSchema),
  })
  .strict();

export const P97GiftBagViewSchema = z
  .object({
    id: PosInt,
    cost: NonNegInt,
    requiredVipLevel: NonNegInt,
    rawRewards: z.array(P97RawRewardViewSchema),
    rewards: RewardListSchema,
    unlocked: z.boolean(),
    purchased: z.boolean(),
    purchaseAvailable: z.boolean(),
    paymentPending: z.boolean(),
    pendingOrderId: z.string().min(1).nullable(),
    unavailableReason: z.string().min(1).optional(),
    paymentRequired: z.boolean(),
  })
  .strict();

export const P97CostTimesTierViewSchema = z
  .object({
    id: PosInt,
    costTimesType: PosInt,
    times: NonNegInt,
    rawRewards: z.array(P97RawRewardViewSchema),
    rewards: RewardListSchema,
    claimable: z.boolean(),
    claimed: z.boolean(),
    unavailableReason: z.string().min(1).optional(),
  })
  .strict();

export const P97CostTimesWaveViewSchema = z
  .object({
    waveId: PosInt,
    tiers: z.array(P97CostTimesTierViewSchema),
  })
  .strict();

export const P97ChanceViewSchema = z
  .object({
    id: PosInt,
    desc: z.string().min(1),
    eventType: PosInt,
    chance: NonNegInt,
    costTreasureType: PosInt.optional(),
    costAmount: NonNegInt.optional(),
    claimed: z.boolean(),
    claimable: z.boolean(),
    unavailableReason: z.string().min(1).optional(),
  })
  .strict();

export const P97GrouponTierViewSchema = z
  .object({
    id: PosInt,
    rank: NonNegInt,
    needNum: NonNegInt,
    selfNeedNum: NonNegInt,
    poolCount: NonNegInt,
    rawRewards: z.array(P97RawRewardViewSchema),
    rewards: RewardListSchema,
    claimable: z.boolean(),
    claimed: z.boolean(),
    unavailableReason: z.string().min(1).optional(),
  })
  .strict();

export const P97GrouponTypeViewSchema = z
  .object({
    grouponType: PosInt,
    joined: z.boolean(),
    selfContribution: NonNegInt,
    maxContribution: PosInt,
    canJoin: z.boolean(),
    joinUnavailableReason: z.string().min(1).optional(),
    tiers: z.array(P97GrouponTierViewSchema),
  })
  .strict();

export const P97SpGeneralEventViewSchema = z
  .object({
    settings: z.array(P97SpGeneralSettingRowSchema),
    chances: z.array(P97ChanceViewSchema),
  })
  .strict();

export const P97LotteryEventViewSchema = z
  .object({
    settings: z.array(P97LotterySettingRowSchema),
    chances: z.array(P97ChanceViewSchema),
  })
  .strict();

export const P97PackGeneralViewSchema = z
  .object({
    shop: P97PackGeneralShopRowSchema,
    time: P97PackGeneralTimeRowSchema,
    paymentRequired: z.literal(false),
    purchased: z.boolean(),
    purchaseAvailable: z.boolean(),
    generalTemplateId: z.string().min(1),
    generalName: z.string().min(1),
    unavailableReason: z.string().min(1).optional(),
  })
  .strict();

export const P97LiveOpsStateResponseSchema = z
  .object({
    serverTime: TimestampSchema,
    paymentChannelsEnabled: z.boolean(),
    paymentDisabledReason: z.string().min(1),
    windows: z.array(P97EventWindowViewSchema),
    wallet: P97WalletViewSchema,
    offers: z.array(P97OfferViewSchema),
    funds: z.array(P97FundViewSchema),
    giftBags: z.array(P97GiftBagViewSchema),
    rechargeChests: z.array(P97RechargeChestViewSchema),
    consumeRanks: z.array(P97ConsumeRankViewSchema),
    consumeLottery: P97ConsumeLotteryStateSchema,
    costTimes: z.array(P97CostTimesWaveViewSchema),
    groupon: z.array(P97GrouponTypeViewSchema),
    spGeneral: P97SpGeneralEventViewSchema,
    lottery: P97LotteryEventViewSchema,
    packgeneral: P97PackGeneralViewSchema,
  })
  .strict();
export type P97LiveOpsStateResponse = z.infer<typeof P97LiveOpsStateResponseSchema>;

export const P97FirstRechargeClaimRequestSchema = z
  .object({
    tierId: PosInt,
    track: z.enum(['standard', 'news']).default('news'),
  })
  .strict();
export type P97FirstRechargeClaimRequest = z.input<
  typeof P97FirstRechargeClaimRequestSchema
>;

export const P97FundClaimRequestSchema = z.object({ day: PosInt }).strict();
export type P97FundClaimRequest = z.input<typeof P97FundClaimRequestSchema>;
export const P97RechargeChestClaimRequestSchema = z.object({ chestId: PosInt }).strict();
export type P97RechargeChestClaimRequest = z.input<
  typeof P97RechargeChestClaimRequestSchema
>;
export const P97TierClaimRequestSchema = z.object({ tierId: PosInt }).strict();
export type P97TierClaimRequest = z.input<typeof P97TierClaimRequestSchema>;
export const P97FundIdParamsSchema = z
  .object({ fundId: z.coerce.number().int().positive() })
  .strict();
export const P97GiftBagIdParamsSchema = z
  .object({ bagId: z.coerce.number().int().positive() })
  .strict();
export const P97GiftTemplateIdParamsSchema = z
  .object({ templateId: z.coerce.number().int().positive() })
  .strict();
export const P97GrouponJoinRequestSchema = z.object({ grouponType: PosInt }).strict();
export type P97GrouponJoinRequest = z.input<typeof P97GrouponJoinRequestSchema>;
export const P97GrouponClaimRequestSchema = z
  .object({
    grouponType: PosInt,
    tierId: PosInt,
  })
  .strict();
export type P97GrouponClaimRequest = z.input<
  typeof P97GrouponClaimRequestSchema
>;
export const P97IdempotentActionRequestSchema = z
  .object({
    requestId: z.string().trim().min(1).max(96),
  })
  .strict();
export type P97IdempotentActionRequest = z.input<
  typeof P97IdempotentActionRequestSchema
>;
export const P97CostTimesClaimRequestSchema = z.object({ tierId: PosInt }).strict();
export type P97CostTimesClaimRequest = z.input<
  typeof P97CostTimesClaimRequestSchema
>;
export const P97ConsumeLotteryDrawRequestSchema = z.object({}).strict();
export type P97ConsumeLotteryDrawRequest = z.input<
  typeof P97ConsumeLotteryDrawRequestSchema
>;
export const P97SpGeneralDrawRequestSchema = z.object({}).strict();
export type P97SpGeneralDrawRequest = z.input<
  typeof P97SpGeneralDrawRequestSchema
>;
export const P97LotteryDrawRequestSchema = z.object({}).strict();
export type P97LotteryDrawRequest = z.input<typeof P97LotteryDrawRequestSchema>;

export const P97WalletViewResponseSchema = z.object({ wallet: P97WalletViewSchema }).strict();

export const P97ActionResponseSchema = z
  .object({
    eventKey: z.string().min(1),
    slotKey: z.string().min(1),
    rawRewards: z.array(P97RawRewardViewSchema),
    rewards: RewardListSchema,
    wallet: P97WalletViewSchema,
    idempotentReplay: z.boolean(),
    message: z.string().min(1),
    paymentOrderId: z.string().min(1).optional(),
    paymentStatus: z.enum(['pending', 'fulfilled']).optional(),
    draw: z
      .object({
        outcomeType: PosInt,
        desc: z.string().min(1),
        costTreasureType: PosInt.optional(),
        costAmount: NonNegInt.optional(),
      })
      .strict()
      .optional(),
  })
  .strict();
export type P97ActionResponse = z.infer<typeof P97ActionResponseSchema>;

export const P97MockConsumeRequestSchema = z
  .object({
    playerId: z.string().trim().min(1).max(96).optional(),
    amount: PosInt,
    spendKind: z.string().trim().min(1).max(64).default('gold'),
    idempotencyKey: z.string().trim().min(1).max(128).optional(),
  })
  .strict();
