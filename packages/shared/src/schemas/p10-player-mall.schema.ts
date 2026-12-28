/**
 * Phase 10 WP30 · 内置横屏玩家商城共享契约（单一数据源 SSOT）。
 *
 * 覆盖：
 * - 礼包目录与购买（限购/幂等）
 * - 充值档位与首充双倍配置（复用 PAYMENT_CHANNELS_ENABLED fail-closed）
 * - 特权卡（周卡/月卡）配置与每日领取
 * - 砸金蛋活动（奖池/权重/保底/单抽十连/全服大奖播报）
 * - 自助冠名申请与审核状态
 * - 全局运营功能开关（供后台热控）
 */
import { z } from 'zod';
import { RewardSchema } from './tables.schema.js';

const PosInt = z.number().int().positive();
const NonNegInt = z.number().int().nonnegative();

/* -------------------------------------------------------------------------- */
/* 枚举                                                                        */
/* -------------------------------------------------------------------------- */

export const MALL_GOODS_CATEGORIES = ['daily_boost', 'growth', 'limited', 'privilege'] as const;
export const MallGoodsCategorySchema = z.enum(MALL_GOODS_CATEGORIES);
export type MallGoodsCategory = z.infer<typeof MallGoodsCategorySchema>;

export const MALL_CURRENCY_TYPES = ['gold', 'copper', 'spirit', 'friendship'] as const;
export const MallCurrencyTypeSchema = z.enum(MALL_CURRENCY_TYPES);
export type MallCurrencyType = z.infer<typeof MallCurrencyTypeSchema>;

/**
 * 礼包定价币种：游戏内货币 + 人民币直购（rmb）。
 * rmb 礼包 price 单位为「分」，只能走支付订单（POST /payments/orders, productKind='mall_good'）下单与履约，
 * 不允许通过 POST /mall/buy 直接购买。
 */
export const MALL_GOOD_PRICE_CURRENCIES = [...MALL_CURRENCY_TYPES, 'rmb'] as const;
export const MallGoodPriceCurrencySchema = z.enum(MALL_GOOD_PRICE_CURRENCIES);
export type MallGoodPriceCurrency = z.infer<typeof MallGoodPriceCurrencySchema>;

export const MALL_LIMIT_CYCLES = ['daily', 'weekly', 'lifetime', 'none'] as const;
export const MallLimitCycleSchema = z.enum(MALL_LIMIT_CYCLES);
export type MallLimitCycle = z.infer<typeof MallLimitCycleSchema>;

export const PRIVILEGE_CARD_TYPES = ['weekly', 'monthly'] as const;
export const PrivilegeCardTypeSchema = z.enum(PRIVILEGE_CARD_TYPES);
export type PrivilegeCardType = z.infer<typeof PrivilegeCardTypeSchema>;

export const CROWN_APPLICATION_STATUSES = ['pending', 'approved', 'rejected'] as const;
export const CrownApplicationStatusSchema = z.enum(CROWN_APPLICATION_STATUSES);
export type CrownApplicationStatus = z.infer<typeof CrownApplicationStatusSchema>;

/* -------------------------------------------------------------------------- */
/* 运营热配置 Schema（存入 ops_runtime_configs）                                */
/* -------------------------------------------------------------------------- */

export const MallGoodConfigSchema = z
  .object({
    id: z.string().trim().min(1).max(64).regex(/^[a-zA-Z0-9_-]+$/),
    name: z.string().trim().min(1).max(40),
    description: z.string().trim().max(160).default(''),
    category: MallGoodsCategorySchema,
    priceCurrency: MallGoodPriceCurrencySchema,
    price: PosInt.max(10_000_000),
    originalPrice: PosInt.max(10_000_000).optional(),
    rewards: z.array(RewardSchema).min(1).max(12),
    limitCycle: MallLimitCycleSchema.default('daily'),
    limitCount: z.number().int().min(0).max(9999).default(1), // 0 = 不限购
    minLevel: z.number().int().min(1).max(200).default(1),
    sortOrder: z.number().int().min(0).max(9999).default(100),
    badge: z.string().trim().max(16).optional(),
    enabled: z.boolean().default(true),
    startsAt: NonNegInt.nullable().optional(),
    expiresAt: NonNegInt.nullable().optional(),
  })
  .strict();
export type MallGoodConfig = z.infer<typeof MallGoodConfigSchema>;

export const MallGoodsConfigListSchema = z
  .object({
    goods: z.array(MallGoodConfigSchema).max(100),
  })
  .strict()
  .superRefine((val, ctx) => {
    const seen = new Set<string>();
    val.goods.forEach((good, index) => {
      if (seen.has(good.id)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['goods', index, 'id'],
          message: `礼包 id 重复: ${good.id}`,
        });
      } else {
        seen.add(good.id);
      }
    });
  });
export type MallGoodsConfigList = z.infer<typeof MallGoodsConfigListSchema>;

export const RechargeTierConfigSchema = z
  .object({
    id: z.string().trim().min(1).max(64),
    label: z.string().trim().min(1).max(40),
    rmbYuan: PosInt.max(100_000),
    baseGold: PosInt.max(100_000_000),
    bonusGold: NonNegInt.max(100_000_000).default(0),
    vipGrowth: NonNegInt.max(100_000_000).default(0),
    firstDoubleEnabled: z.boolean().default(true),
    badge: z.string().trim().max(16).optional(),
    sortOrder: z.number().int().min(0).max(9999).default(100),
    enabled: z.boolean().default(true),
  })
  .strict();
export type RechargeTierConfig = z.infer<typeof RechargeTierConfigSchema>;

export const RechargeTiersConfigSchema = z
  .object({
    tiers: z.array(RechargeTierConfigSchema).max(30),
  })
  .strict();
export type RechargeTiersConfig = z.infer<typeof RechargeTiersConfigSchema>;

const CURRENCY_TO_REWARD_TYPE: Record<MallCurrencyType, string> = {
  gold: 'GOLD',
  copper: 'COPPER',
  spirit: 'SPIRIT',
  friendship: 'FRIENDSHIP',
};

export const PrivilegeCardConfigSchema = z
  .object({
    cardType: PrivilegeCardTypeSchema,
    name: z.string().trim().min(1).max(40),
    description: z.string().trim().max(160).default(''),
    durationDays: PosInt.max(365),
    priceCurrency: MallCurrencyTypeSchema.default('gold'),
    price: PosInt.max(10_000_000),
    instantRewards: z.array(RewardSchema).max(8).default([]),
    dailyRewards: z.array(RewardSchema).min(1).max(8),
    enabled: z.boolean().default(true),
  })
  .strict()
  .refine(
    (card) => {
      const sameRewardType = CURRENCY_TO_REWARD_TYPE[card.priceCurrency];
      const instantRefund = card.instantRewards.reduce(
        (sum, reward) => (reward.type === sameRewardType ? sum + reward.amount : sum),
        0,
      );
      return instantRefund < card.price;
    },
    {
      message: '特权卡立得奖励不得全额返还同币种售价（防止零成本无限刷 VIP/消费流水）',
      path: ['instantRewards'],
    },
  );
export type PrivilegeCardConfig = z.infer<typeof PrivilegeCardConfigSchema>;

export const PrivilegeCardsConfigSchema = z
  .object({
    cards: z.array(PrivilegeCardConfigSchema).max(10),
  })
  .strict();
export type PrivilegeCardsConfig = z.infer<typeof PrivilegeCardsConfigSchema>;

export const EggPoolItemSchema = z
  .object({
    id: z.string().trim().min(1).max(64),
    label: z.string().trim().min(1).max(40),
    weight: PosInt.max(100_000),
    isGrandPrize: z.boolean().default(false),
    rarity: z.enum(['common', 'rare', 'epic', 'legend']).default('common'),
    rewards: z.array(RewardSchema).min(1).max(6),
  })
  .strict();
export type EggPoolItem = z.infer<typeof EggPoolItemSchema>;

export const EggPoolConfigSchema = z
  .object({
    singleCostGold: PosInt.max(1_000_000).default(50),
    tenCostGold: PosInt.max(10_000_000).default(450),
    pityLimit: PosInt.max(500).default(30),
    broadcastGrandPrize: z.boolean().default(true),
    items: z
      .array(EggPoolItemSchema)
      .min(1)
      .max(40)
      .refine((items) => items.reduce((sum, item) => sum + item.weight, 0) > 0, {
        message: '奖池总权重必须大于 0',
      }),
  })
  .strict();
export type EggPoolConfig = z.infer<typeof EggPoolConfigSchema>;

export const OpsFeatureFlagsSchema = z
  .object({
    playerMallEnabled: z.boolean().default(true),
    eggEventEnabled: z.boolean().default(true),
    fissionPromoEnabled: z.boolean().default(false),
    crownApplyEnabled: z.boolean().default(true),
    maintenanceNotice: z.string().trim().max(200).default(''),
    maintenanceWindowHint: z.string().trim().max(64).default('23:55–00:10'),
  })
  .strict();
export type OpsFeatureFlags = z.infer<typeof OpsFeatureFlagsSchema>;

/* -------------------------------------------------------------------------- */
/* 玩家端 REST 请求与响应                                                      */
/* -------------------------------------------------------------------------- */

export const MallGoodViewSchema = MallGoodConfigSchema.extend({
  purchasedCount: NonNegInt,
  remainingCount: NonNegInt.nullable(),
  canBuy: z.boolean(),
  unavailableReason: z.string().nullable(),
});
export type MallGoodView = z.infer<typeof MallGoodViewSchema>;

export const MallPrivilegeCardViewSchema = PrivilegeCardConfigSchema.extend({
  active: z.boolean(),
  expiresAt: NonNegInt.nullable(),
  remainingDays: NonNegInt,
  canClaimToday: z.boolean(),
  lastClaimDate: z.string().nullable(),
});
export type MallPrivilegeCardView = z.infer<typeof MallPrivilegeCardViewSchema>;

export const MallRechargeTierViewSchema = RechargeTierConfigSchema.extend({
  isFirstEligible: z.boolean(),
});
export type MallRechargeTierView = z.infer<typeof MallRechargeTierViewSchema>;

export const MallOverviewResponseSchema = z.object({
  serverNow: NonNegInt,
  paymentChannelsEnabled: z.boolean(),
  paymentDisabledReason: z.string(),
  isProduction: z.boolean(),
  flags: OpsFeatureFlagsSchema,
  wallet: z.object({
    level: PosInt,
    vipLevel: NonNegInt,
    vipGrowth: NonNegInt,
    nextVipGrowth: NonNegInt.nullable(),
    copper: NonNegInt,
    gold: NonNegInt,
    spirit: NonNegInt,
    friendship: NonNegInt,
  }),
  goods: z.array(MallGoodViewSchema),
  rechargeTiers: z.array(MallRechargeTierViewSchema),
  privilegeCards: z.array(MallPrivilegeCardViewSchema),
  eggSummary: z.object({
    singleCostGold: PosInt,
    tenCostGold: PosInt,
    pityLimit: PosInt,
    pityCounter: NonNegInt,
    totalDraws: NonNegInt,
    enabled: z.boolean(),
  }),
  activitySummary: z.object({
    totalRechargeFen: NonNegInt,
    totalGoldSpent: NonNegInt,
  }),
});
export type MallOverviewResponse = z.infer<typeof MallOverviewResponseSchema>;

export const MallBuyRequestSchema = z
  .object({
    goodId: z.string().trim().min(1).max(64),
    quantity: z.number().int().min(1).max(99).default(1),
    requestId: z.string().trim().min(8).max(128),
  })
  .strict();
export type MallBuyRequest = z.infer<typeof MallBuyRequestSchema>;

export const MallBuyResponseSchema = z.object({
  purchaseId: z.string(),
  requestId: z.string(),
  goodId: z.string(),
  quantity: PosInt,
  priceCurrency: MallGoodPriceCurrencySchema,
  totalCost: NonNegInt,
  rewards: z.array(RewardSchema),
  wallet: z.object({
    copper: NonNegInt,
    gold: NonNegInt,
    spirit: NonNegInt,
    friendship: NonNegInt,
    vipLevel: NonNegInt,
    vipGrowth: NonNegInt,
  }),
  purchasedCount: NonNegInt,
  remainingCount: NonNegInt.nullable(),
  idempotentReplay: z.boolean().default(false),
});
export type MallBuyResponse = z.infer<typeof MallBuyResponseSchema>;

export const MallPrivilegeActionRequestSchema = z
  .object({
    cardType: PrivilegeCardTypeSchema,
    requestId: z.string().trim().min(8).max(128).optional(),
  })
  .strict();
export type MallPrivilegeActionRequest = z.infer<typeof MallPrivilegeActionRequestSchema>;

export const MallPrivilegeActionResponseSchema = z.object({
  cardType: PrivilegeCardTypeSchema,
  active: z.boolean(),
  expiresAt: NonNegInt.nullable(),
  remainingDays: NonNegInt,
  canClaimToday: z.boolean(),
  rewards: z.array(RewardSchema),
  wallet: z.object({
    copper: NonNegInt,
    gold: NonNegInt,
    spirit: NonNegInt,
    friendship: NonNegInt,
    vipLevel: NonNegInt,
    vipGrowth: NonNegInt,
  }),
  idempotentReplay: z.boolean().optional(),
});
export type MallPrivilegeActionResponse = z.infer<typeof MallPrivilegeActionResponseSchema>;

export const MallEggDrawRequestSchema = z
  .object({
    count: z.union([z.literal(1), z.literal(10)]),
    requestId: z.string().trim().min(8).max(128),
  })
  .strict();
export type MallEggDrawRequest = z.infer<typeof MallEggDrawRequestSchema>;

export const MallEggDrawResultItemSchema = z.object({
  poolItemId: z.string(),
  label: z.string(),
  rarity: z.enum(['common', 'rare', 'epic', 'legend']),
  isGrandPrize: z.boolean(),
  pityTriggered: z.boolean(),
  rewards: z.array(RewardSchema),
});
export type MallEggDrawResultItem = z.infer<typeof MallEggDrawResultItemSchema>;

export const MallEggStateResponseSchema = z.object({
  enabled: z.boolean(),
  singleCostGold: PosInt,
  tenCostGold: PosInt,
  pityLimit: PosInt,
  pityCounter: NonNegInt,
  totalDraws: NonNegInt,
  pool: z.array(EggPoolItemSchema),
  recentLogs: z.array(
    z.object({
      id: z.string(),
      poolItemId: z.string(),
      label: z.string(),
      rarity: z.enum(['common', 'rare', 'epic', 'legend']),
      isGrandPrize: z.boolean(),
      pityTriggered: z.boolean(),
      rewards: z.array(RewardSchema),
      createdAt: NonNegInt,
    }),
  ),
  globalGrandLogs: z.array(
    z.object({
      id: z.string(),
      playerName: z.string(),
      label: z.string(),
      createdAt: NonNegInt,
    }),
  ),
});
export type MallEggStateResponse = z.infer<typeof MallEggStateResponseSchema>;

export const MallEggDrawResponseSchema = z.object({
  requestId: z.string(),
  count: z.union([z.literal(1), z.literal(10)]),
  goldSpent: NonNegInt,
  results: z.array(MallEggDrawResultItemSchema),
  pityCounter: NonNegInt,
  totalDraws: NonNegInt,
  gold: NonNegInt,
  idempotentReplay: z.boolean().default(false),
});
export type MallEggDrawResponse = z.infer<typeof MallEggDrawResponseSchema>;

export const MallLedgerResponseSchema = z.object({
  vipLevel: NonNegInt,
  vipGrowth: NonNegInt,
  nextVipGrowth: NonNegInt.nullable(),
  consumeEntries: z.array(
    z.object({
      id: z.string(),
      amount: NonNegInt,
      currency: z.string(),
      productKind: z.string(),
      productRefId: z.string(),
      createdAt: NonNegInt,
    }),
  ),
  rechargeEntries: z.array(
    z.object({
      id: z.string(),
      amountFen: NonNegInt,
      source: z.string(),
      tierId: z.string().nullable(),
      createdAt: NonNegInt,
    }),
  ),
});
export type MallLedgerResponse = z.infer<typeof MallLedgerResponseSchema>;

export const MallCrownApplyRequestSchema = z
  .object({
    requestedTitle: z.string().trim().min(2, '冠名名称至少 2 个字').max(12, '冠名名称最多 12 个字'),
    note: z.string().trim().max(120).optional().default(''),
  })
  .strict();
export type MallCrownApplyRequest = z.infer<typeof MallCrownApplyRequestSchema>;

export const MallCrownApplicationViewSchema = z.object({
  id: z.string(),
  playerId: z.string(),
  playerName: z.string(),
  requestedTitle: z.string(),
  note: z.string(),
  status: CrownApplicationStatusSchema,
  reviewNote: z.string().nullable(),
  reviewedBy: z.string().nullable(),
  reviewedAt: NonNegInt.nullable(),
  createdAt: NonNegInt,
});
export type MallCrownApplicationView = z.infer<typeof MallCrownApplicationViewSchema>;
