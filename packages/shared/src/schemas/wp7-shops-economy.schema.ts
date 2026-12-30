/**
 * Phase 9.5 WP7 共享契约：
 * - `data/tables/seed/wp7-shops-economy.json` 27 张原版配置表（Zod 强校验）；
 * - 多商店 / 神秘商店 / 兑换商店 / 回购 / 招财 / 战魂兑换 / 天神赐宝 / 仓库扩容 / VIP 权益 API 契约。
 */
import { z } from 'zod';
import { WP7_REWARD_KINDS } from '../formulas/wp7-economy.js';
import { Wave6cBlackMarketStateSchema } from './wave6c-patrol.schema.js';

const NonNegInt = z.number().int().min(0);
const PosInt = z.number().int().positive();
const Str = z.string();
const OptStr = z.string().optional();
const OptInt = z.number().int().optional();

/* -------------------------------------------------------------------------- */
/* 1. 种子文件 Schema（data/tables/seed/wp7-shops-economy.json）                 */
/* -------------------------------------------------------------------------- */

export const Wp7TreasureTypeSchema = z.object({
  id: PosInt,
  name: Str,
  kind: z.number().int(),
  desc: OptStr,
  param0Type: OptStr,
  param1Type: OptStr,
  tableName: OptStr,
});
export type Wp7TreasureType = z.infer<typeof Wp7TreasureTypeSchema>;

export const Wp7ShopSeedRowSchema = z.object({
  id: PosInt,
  treasureType: z.number().int(),
  param1: z.number().int(),
  costType: z.number().int(),
  cost: z.number().int(),
  category: OptInt,
  subCategory: OptInt,
  param0: OptInt,
  unlock: OptInt,
  unlockLevel: OptInt,
  icon: OptStr,
  name: OptStr,
  tooltip: OptStr,
  sortId: OptInt,
});
export type Wp7ShopSeedRow = z.infer<typeof Wp7ShopSeedRowSchema>;

export const Wp7SimpleShopItemSchema = z.object({
  id: PosInt,
  shopType: PosInt,
  treasureType: z.number().int(),
  param1: z.number().int(),
  costType: z.number().int(),
  costParam1: z.number().int(),
  quality: z.number().int(),
  param0: OptInt,
});

export const Wp7SpecialItemShopSchema = z.object({
  id: PosInt,
  price: z.number().int(),
  originPrice: z.number().int(),
  treasureType: z.number().int(),
  param1: z.number().int(),
  limit: PosInt,
  requiredLevel: NonNegInt,
  param0: OptInt,
});

export const Wp7MysteryShopItemTemplateSchema = z.object({
  id: PosInt,
  treasureType: z.number().int(),
  param1: z.number().int(),
  color: z.number().int(),
  costType: z.number().int(),
  cost: z.number().int(),
  refreshUpperLevel: z.number().int(),
  upperVip: z.number().int(),
  originCostType: z.number().int(),
  originCost: z.number().int(),
  param0: OptInt,
  refreshRatio: OptInt,
  refreshLowerLevel: OptInt,
  lowerVip: OptInt,
});
export type Wp7MysteryShopItemTemplate = z.infer<typeof Wp7MysteryShopItemTemplateSchema>;

export const Wp7MysteryShopSpecialDaySchema = z.object({
  id: PosInt,
  dayOffset: NonNegInt,
  type: z.number().int(),
});
export type Wp7MysteryShopSpecialDay = z.infer<typeof Wp7MysteryShopSpecialDaySchema>;

export const Wp7MysteryShopSpecialItemTemplateSchema = z.object({
  id: PosInt,
  dayOffset: NonNegInt,
  treasureType: z.number().int(),
  param1: z.number().int(),
  quality: z.number().int(),
  costType: z.number().int(),
  cost: z.number().int(),
  originCostType: z.number().int(),
  originCost: z.number().int(),
  refreshTime: NonNegInt,
  duration: NonNegInt,
  param0: OptInt,
  recommended: z.boolean().optional(),
});
export type Wp7MysteryShopSpecialItemTemplate = z.infer<typeof Wp7MysteryShopSpecialItemTemplateSchema>;

export const Wp7ExchangeLeftSchema = z.object({
  id: PosInt,
  treasureType: z.number().int(),
  param1: z.number().int(),
  param0: OptInt,
});

export const Wp7ExchangeRightSchema = z.object({
  id: PosInt,
  param1: z.number().int(),
  treasureType: OptInt,
  param0: OptInt,
});

export const Wp7ExchangeShopSchema = z.object({
  id: PosInt,
  num: PosInt,
  wave: PosInt,
  level: OptInt,
  lefts: z.array(Wp7ExchangeLeftSchema).min(1),
  right: Wp7ExchangeRightSchema,
});

export const Wp7VipDailyShopSchema = z.object({
  id: PosInt,
  idItem: PosInt,
  treasureType: z.number().int(),
  param1: z.number().int(),
  price: NonNegInt,
  originalPrice: NonNegInt,
  quality: z.number().int(),
  vipLevel: OptInt,
  param0: OptInt,
});

export const Wp7PracticeExchangeGoldSchema = z.object({ times: PosInt, gold: NonNegInt });
export const Wp7PracticeExchangeSchema = z.object({
  level: PosInt,
  exp: NonNegInt,
  practice: NonNegInt,
  practiceGold: NonNegInt,
});
export const Wp7PracticeMoneyExchangeSchema = z.object({
  id: PosInt,
  level: PosInt,
  times: PosInt,
  money: NonNegInt,
  practice: NonNegInt,
});

export const Wp7GodYieldSchema = z.object({ level: PosInt, stone: NonNegInt });
export const Wp7GodBonusSchema = z.object({
  stone: NonNegInt,
  stoneRank: NonNegInt,
  levelDown: OptInt,
  idTroop: OptInt,
});
export const Wp7DepotSlotSchema = z.object({ slot: PosInt, gold: NonNegInt });
export const Wp7BuyTemplateSchema = z.object({
  id: PosInt,
  countMax: NonNegInt,
  gold: NonNegInt,
  type: OptInt,
  countMin: OptInt,
});
export const Wp7HighStoneBuyTemplateSchema = z.object({ idTimes: PosInt, gold: NonNegInt });
export const Wp7BuyChallengeGoldCostSchema = z.object({ times: PosInt, gold: NonNegInt });
export const Wp7BuyGeneralSlotCostSchema = z.object({ slot: PosInt, gold: NonNegInt });
export const Wp7BuyPatrolSlotSchema = z.object({ slot: PosInt, cost: NonNegInt });

export const Wp7VipTemplateSchema = z.object({
  level: NonNegInt,
  gold: NonNegInt,
  changeGoldTimes: NonNegInt,
  changeGoldMode: NonNegInt,
  staminaBuyTimes: NonNegInt,
  energyBuyTimes: NonNegInt,
  challengeBuyTimes: NonNegInt,
  trainingTimes: NonNegInt,
  patrolTimes: NonNegInt,
  spiritTrainingTimes: NonNegInt,
  godHarvestTimes: NonNegInt,
  goldenChantharvestTimes: NonNegInt,
  graveBuyTimes: NonNegInt,
  sealmonsterRefreshTimes: NonNegInt,
  puzzleTimes: NonNegInt,
  resourceBuyTimes: NonNegInt,
  buildingCdLimit: NonNegInt,
  generalSlot: NonNegInt,
  trainingSlot: NonNegInt,
  // ref: js-origin/extracted/tables/device/vip_templates.json — 解码后各等级 enchant_incd_time 均为 -1（未启用哨兵值）
  enchantIncdTime: z.number().int().min(-1),
  enchantMode: NonNegInt,
  desc: OptStr,
  extras: z.record(z.string(), z.unknown()).default({}),
});
export type Wp7VipTemplate = z.infer<typeof Wp7VipTemplateSchema>;
export const Wp7VipDailyGiftSchema = z.object({
  id: PosInt,
  treasureType: z.number().int(),
  param1: z.number().int(),
  vipLevel: OptInt,
});
export const Wp7VipLevelPatchSchema = z.object({
  vipLevel: NonNegInt,
  patch1Type: z.number().int(),
  patch1Param1: z.number().int(),
  patch2Type: z.number().int(),
  patch2Param1: z.number().int(),
  patch1Param0: OptInt,
  patch2Param0: OptInt,
});
export const Wp7VipRewardNewsSchema = z.object({
  id: PosInt,
  vipLevel: NonNegInt,
  treasureType: z.number().int(),
  param1: z.number().int(),
  param0: OptInt,
});
export const Wp7VipRewardSchema = z.object({
  id: PosInt,
  vipLevel: NonNegInt,
  treasureType: z.number().int(),
  param1: z.number().int(),
  param0: OptInt,
});

export const Wp7TablesDataSchema = z.object({
  version: z.literal(1),
  sourceSummary: z.record(z.string(), NonNegInt),
  treasureTypes: z.array(Wp7TreasureTypeSchema).min(1),
  shops: z.array(Wp7ShopSeedRowSchema).min(1),
  simpleShopItems: z.array(Wp7SimpleShopItemSchema).min(1),
  specialItemShops: z.array(Wp7SpecialItemShopSchema).min(1),
  mysteryShopItemTemplates: z.array(Wp7MysteryShopItemTemplateSchema).min(1),
  mysteryShopSpecialDays: z.array(Wp7MysteryShopSpecialDaySchema).min(1),
  mysteryShopSpecialItemTemplates: z.array(Wp7MysteryShopSpecialItemTemplateSchema).min(1),
  exchangeShops: z.array(Wp7ExchangeShopSchema).min(1),
  vipDailyShops: z.array(Wp7VipDailyShopSchema).min(1),
  practiceExchangeGolds: z.array(Wp7PracticeExchangeGoldSchema).min(1),
  practiceExchanges: z.array(Wp7PracticeExchangeSchema).min(1),
  practiceMoneyExchanges: z.array(Wp7PracticeMoneyExchangeSchema).min(1),
  godYields: z.array(Wp7GodYieldSchema).min(1),
  godBonuss: z.array(Wp7GodBonusSchema).min(1),
  depotSlots: z.array(Wp7DepotSlotSchema).min(1),
  buyTemplates: z.array(Wp7BuyTemplateSchema).min(1),
  highStoneBuyTemplates: z.array(Wp7HighStoneBuyTemplateSchema).min(1),
  buyChallengeGoldCosts: z.array(Wp7BuyChallengeGoldCostSchema).min(1),
  buyGeneralSlotCosts: z.array(Wp7BuyGeneralSlotCostSchema).min(1),
  buyPatrolSlots: z.array(Wp7BuyPatrolSlotSchema).min(1),
  vipTemplates: z.array(Wp7VipTemplateSchema).min(1),
  vipDailyGifts: z.array(Wp7VipDailyGiftSchema).min(1),
  vipLevelPatchs: z.array(Wp7VipLevelPatchSchema).min(1),
  vipRewardsNews: z.array(Wp7VipRewardNewsSchema).min(1),
  vipRewardss: z.array(Wp7VipRewardSchema).min(1),
});
export type Wp7TablesData = z.infer<typeof Wp7TablesDataSchema>;

/* -------------------------------------------------------------------------- */
/* 2. 运行时 API 契约                                                          */
/* -------------------------------------------------------------------------- */

export const Wp7RewardGrantSchema = z.object({
  kind: z.enum(WP7_REWARD_KINDS),
  key: z.string().min(1).max(64),
  label: z.string().min(1).max(48),
  amount: PosInt,
});
export type Wp7RewardGrantView = z.infer<typeof Wp7RewardGrantSchema>;

export const Wp7ShopTypeSchema = z.enum(['market', 'simple', 'diamond', 'mystery', 'exchange', 'special', 'vip_daily']);
export type Wp7ShopType = z.infer<typeof Wp7ShopTypeSchema>;

export const Wp7WalletSnapshotSchema = z.object({
  level: PosInt,
  vipLevel: NonNegInt,
  vipGrowth: NonNegInt,
  copper: NonNegInt,
  gold: NonNegInt,
  spirit: NonNegInt,
  stamina: NonNegInt,
  maxStamina: PosInt,
  friendship: NonNegInt,
  exp: NonNegInt,
  practice: NonNegInt,
  divineSoul: NonNegInt,
  currencies: z.record(z.string(), z.number().int()),
});
export type Wp7WalletSnapshot = z.infer<typeof Wp7WalletSnapshotSchema>;

export const Wp7ShopOfferSchema = z.object({
  offerId: z.string().min(1).max(160),
  shopType: Wp7ShopTypeSchema,
  name: z.string().min(1).max(120),
  description: z.string().max(240).optional(),
  icon: z.string().max(64).optional(),
  quality: z.number().int().min(1).max(10).optional(),
  rewards: z.array(Wp7RewardGrantSchema).min(1),
  costOptions: z.array(z.array(Wp7RewardGrantSchema).min(1)).min(1),
  available: z.boolean(),
  unavailableReason: z.string().max(240).optional(),
  requiredLevel: PosInt.optional(),
  requiredVipLevel: NonNegInt.optional(),
  maxVipLevel: NonNegInt.optional(),
  dailyLimit: PosInt.nullable().default(null),
  purchasedToday: NonNegInt.default(0),
  remainingToday: NonNegInt.nullable().default(null),
  /** 仅兑换商店：原版 wave（1..14） */
  wave: PosInt.optional(),
  /** 仅神秘商店：模板 / 特殊日来源（用于 UI 展示） */
  templateId: PosInt.optional(),
  specialDayOffset: NonNegInt.optional(),
});
export type Wp7ShopOfferView = z.infer<typeof Wp7ShopOfferSchema>;

export const Wp7MysterySpecialDayViewSchema = z.object({
  dayOffset: NonNegInt,
  type: z.number().int(),
  label: z.string().min(1),
});
export type Wp7MysterySpecialDayView = z.infer<typeof Wp7MysterySpecialDayViewSchema>;

export const Wp7MysteryStateSchema = z.object({
  dateKey: z.string().min(1),
  refreshCount: NonNegInt,
  maxRefreshes: PosInt,
  rollSeed: NonNegInt,
  specialDay: Wp7MysterySpecialDayViewSchema.nullable(),
  upcomingSpecialDays: z.array(
    z.object({ dayOffset: NonNegInt, type: z.number().int(), label: z.string().min(1) }),
  ),
});
export type Wp7MysteryStateView = z.infer<typeof Wp7MysteryStateSchema>;

export const Wp7ShopCatalogResponseSchema = z.object({
  shopType: Wp7ShopTypeSchema,
  title: z.string().min(1),
  subtitle: z.string().min(1),
  wallet: Wp7WalletSnapshotSchema,
  offers: z.array(Wp7ShopOfferSchema),
  specialOffers: z.array(Wp7ShopOfferSchema).default([]),
  mystery: Wp7MysteryStateSchema.optional(),
  /** Wave 6C T6C-2：商店刷新触发的黑市访问信息；配置缺失或未启用时省略（向后兼容）。 */
  blackMarket: Wave6cBlackMarketStateSchema.optional(),
});
export type Wp7ShopCatalogResponse = z.infer<typeof Wp7ShopCatalogResponseSchema>;

export const Wp7ShopActionResponseSchema = z.object({
  catalog: Wp7ShopCatalogResponseSchema,
  idempotentReplay: z.boolean().default(false),
});
export type Wp7ShopActionResponse = z.infer<typeof Wp7ShopActionResponseSchema>;

export const Wp7BuyRequestSchema = z
  .object({
    offerId: z.string().trim().min(1).max(160),
    quantity: z.number().int().min(1).max(99).optional(),
    optionIndex: z.number().int().min(0).max(9).optional().default(0),
    auto: z.boolean().optional().default(false),
    requestId: z.string().trim().min(8).max(128),
  })
  .strict();
export type Wp7BuyRequest = z.infer<typeof Wp7BuyRequestSchema>;

export const Wp7BuyResponseSchema = z.object({
  purchaseId: z.string().min(1),
  requestId: z.string().min(1),
  shopType: Wp7ShopTypeSchema,
  offerId: z.string().min(1),
  quantity: PosInt,
  cost: z.array(Wp7RewardGrantSchema),
  rewards: z.array(Wp7RewardGrantSchema),
  wallet: Wp7WalletSnapshotSchema,
  purchasedToday: NonNegInt,
  remainingToday: NonNegInt.nullable(),
  idempotentReplay: z.boolean().default(false),
  /** Wave 6C T6C-2：购买黑市折扣商品后返回的最新黑市状态（非黑市购买时省略）。 */
  blackMarket: Wave6cBlackMarketStateSchema.optional(),
});
export type Wp7BuyResponse = z.infer<typeof Wp7BuyResponseSchema>;

export const Wp7MysteryRefreshRequestSchema = z
  .object({ requestId: z.string().trim().min(8).max(128) })
  .strict();
export type Wp7MysteryRefreshRequest = z.infer<typeof Wp7MysteryRefreshRequestSchema>;

export const Wp7MysterySpecialDayRequestSchema = z
  .object({
    requestId: z.string().trim().min(8).max(128),
    dayOffset: z.number().int().min(1).max(500).optional(),
  })
  .strict();
export type Wp7MysterySpecialDayRequest = z.infer<typeof Wp7MysterySpecialDayRequestSchema>;

/* ------------------------------ 回购 back -------------------------------- */

export const Wp7BuybackEntrySchema = z.object({
  id: z.string().min(1),
  itemId: z.string().min(1),
  name: z.string().min(1),
  quantity: PosInt,
  paidCopper: NonNegInt,
  backPrice: PosInt,
  soldAt: NonNegInt,
  expiresAt: NonNegInt,
  active: z.boolean(),
});
export type Wp7BuybackEntry = z.infer<typeof Wp7BuybackEntrySchema>;

export const Wp7BuybackListResponseSchema = z.object({
  entries: z.array(Wp7BuybackEntrySchema),
});
export type Wp7BuybackListResponse = z.infer<typeof Wp7BuybackListResponseSchema>;

export const Wp7BuybackRequestSchema = z
  .object({
    buybackId: z.string().trim().min(1).max(128),
    requestId: z.string().trim().min(8).max(128),
  })
  .strict();
export type Wp7BuybackRequest = z.infer<typeof Wp7BuybackRequestSchema>;

export const Wp7BuybackResponseSchema = z.object({
  requestId: z.string().min(1),
  buybackId: z.string().min(1),
  itemId: z.string().min(1),
  quantity: PosInt,
  backPrice: PosInt,
  wallet: Wp7WalletSnapshotSchema,
  idempotentReplay: z.boolean().default(false),
});
export type Wp7BuybackResponse = z.infer<typeof Wp7BuybackResponseSchema>;

/* --------------------------- 招财 / 战魂兑换 ------------------------------ */

export const Wp7WealthExchangeRequestSchema = z
  .object({ requestId: z.string().trim().min(8).max(128) })
  .strict();
export type Wp7WealthExchangeRequest = z.infer<typeof Wp7WealthExchangeRequestSchema>;

export const Wp7WealthExchangeStateSchema = z.object({
  goldCost: PosInt,
  baseCopper: PosInt,
  critChancePct: NonNegInt,
  critMultiplier: PosInt,
  dailyLimit: PosInt,
  used: NonNegInt,
  remaining: NonNegInt,
  wallet: Wp7WalletSnapshotSchema,
});
export type Wp7WealthExchangeState = z.infer<typeof Wp7WealthExchangeStateSchema>;

export const Wp7WealthExchangeResponseSchema = z.object({
  requestId: z.string().min(1),
  attempt: PosInt,
  dailyLimit: PosInt,
  crit: z.boolean(),
  goldCost: PosInt,
  copperGained: PosInt,
  wallet: Wp7WalletSnapshotSchema,
  idempotentReplay: z.boolean().default(false),
});
export type Wp7WealthExchangeResponse = z.infer<typeof Wp7WealthExchangeResponseSchema>;

export const Wp7PracticeExchangeModeSchema = z.enum(['money', 'exp', 'gold']);
export type Wp7PracticeExchangeMode = z.infer<typeof Wp7PracticeExchangeModeSchema>;

export const Wp7PracticeExchangeRequestSchema = z
  .object({
    mode: Wp7PracticeExchangeModeSchema,
    requestId: z.string().trim().min(8).max(128),
  })
  .strict();
export type Wp7PracticeExchangeRequest = z.infer<typeof Wp7PracticeExchangeRequestSchema>;

export const Wp7PracticeExchangeModeViewSchema = z.object({
  mode: Wp7PracticeExchangeModeSchema,
  label: z.string().min(1),
  description: z.string().min(1),
  available: z.boolean(),
  unavailableReason: z.string().optional(),
  dailyLimit: PosInt,
  used: NonNegInt,
  remaining: NonNegInt,
  cost: Wp7RewardGrantSchema.nullable(),
  reward: Wp7RewardGrantSchema.nullable(),
});
export type Wp7PracticeExchangeModeView = z.infer<typeof Wp7PracticeExchangeModeViewSchema>;

export const Wp7PracticeExchangeCatalogResponseSchema = z.object({
  level: PosInt,
  vipLevel: NonNegInt,
  wallet: Wp7WalletSnapshotSchema,
  modes: z.array(Wp7PracticeExchangeModeViewSchema),
  goldSchedule: z.array(z.object({ times: PosInt, gold: NonNegInt })),
});
export type Wp7PracticeExchangeCatalogResponse = z.infer<typeof Wp7PracticeExchangeCatalogResponseSchema>;

export const Wp7PracticeExchangeResponseSchema = z.object({
  requestId: z.string().min(1),
  mode: Wp7PracticeExchangeModeSchema,
  used: NonNegInt,
  dailyLimit: PosInt,
  remaining: NonNegInt,
  cost: Wp7RewardGrantSchema,
  reward: Wp7RewardGrantSchema,
  wallet: Wp7WalletSnapshotSchema,
  idempotentReplay: z.boolean().default(false),
});
export type Wp7PracticeExchangeResponse = z.infer<typeof Wp7PracticeExchangeResponseSchema>;

/* ------------------------------ 天神赐宝 --------------------------------- */

export const Wp7GodCollectStateResponseSchema = z.object({
  unlocked: z.boolean(),
  unlockLevel: PosInt,
  level: PosInt,
  vipLevel: NonNegInt,
  baseStone: NonNegInt,
  bonusStone: NonNegInt,
  totalStone: NonNegInt,
  timesUsed: NonNegInt,
  dailyLimit: PosInt,
  remaining: NonNegInt,
  wallet: Wp7WalletSnapshotSchema,
  /** 原版 god_bonuss 5 档加成参考（展示用；当前领奖按 god_yields 基础产量结算）。 */
  bonusTiers: z.array(Wp7GodBonusSchema),
});
export type Wp7GodCollectStateResponse = z.infer<typeof Wp7GodCollectStateResponseSchema>;

export const Wp7GodCollectRequestSchema = z
  .object({ requestId: z.string().trim().min(8).max(128) })
  .strict();
export type Wp7GodCollectRequest = z.infer<typeof Wp7GodCollectRequestSchema>;

export const Wp7GodCollectResponseSchema = z.object({
  requestId: z.string().min(1),
  dateKey: z.string().min(1),
  level: PosInt,
  stone: NonNegInt,
  bonusStone: NonNegInt,
  timesUsed: NonNegInt,
  dailyLimit: PosInt,
  remaining: NonNegInt,
  wallet: Wp7WalletSnapshotSchema,
  idempotentReplay: z.boolean().default(false),
});
export type Wp7GodCollectResponse = z.infer<typeof Wp7GodCollectResponseSchema>;

/* ------------------------------ 仓库扩容 --------------------------------- */

export const Wp7DepotTierSchema = z.object({
  tier: PosInt,
  goldCost: NonNegInt,
  slotsGained: PosInt,
  purchased: z.boolean(),
});
export type Wp7DepotTier = z.infer<typeof Wp7DepotTierSchema>;

export const Wp7DepotStateResponseSchema = z.object({
  baseSlots: PosInt,
  slotsPerTier: PosInt,
  purchasedTiers: NonNegInt,
  currentSlots: PosInt,
  maxSlots: PosInt,
  tiers: z.array(Wp7DepotTierSchema),
  wallet: Wp7WalletSnapshotSchema,
});
export type Wp7DepotStateResponse = z.infer<typeof Wp7DepotStateResponseSchema>;

export const Wp7DepotExpandRequestSchema = z
  .object({ requestId: z.string().trim().min(8).max(128) })
  .strict();
export type Wp7DepotExpandRequest = z.infer<typeof Wp7DepotExpandRequestSchema>;

export const Wp7DepotExpandResponseSchema = z.object({
  requestId: z.string().min(1),
  tier: PosInt,
  goldCost: NonNegInt,
  slotsGained: PosInt,
  purchasedTiers: NonNegInt,
  currentSlots: PosInt,
  wallet: Wp7WalletSnapshotSchema,
  idempotentReplay: z.boolean().default(false),
});
export type Wp7DepotExpandResponse = z.infer<typeof Wp7DepotExpandResponseSchema>;

/* ---------------------------- VIP 权益展示 -------------------------------- */

export const Wp7VipPrivilegeRowSchema = z.object({
  vipLevel: NonNegInt,
  requiredGold: NonNegInt,
  changeGoldTimes: NonNegInt,
  changeGoldMode: NonNegInt,
  godHarvestTimes: NonNegInt,
  staminaBuyTimes: NonNegInt,
  energyBuyTimes: NonNegInt,
  challengeBuyTimes: NonNegInt,
  trainingTimes: NonNegInt,
  patrolTimes: NonNegInt,
  spiritTrainingTimes: NonNegInt,
  goldenChantharvestTimes: NonNegInt,
  graveBuyTimes: NonNegInt,
  sealmonsterRefreshTimes: NonNegInt,
  puzzleTimes: NonNegInt,
  resourceBuyTimes: NonNegInt,
  buildingCdLimit: NonNegInt,
  generalSlot: NonNegInt,
  trainingSlot: NonNegInt,
  desc: z.string().default(''),
});
export type Wp7VipPrivilegeRow = z.infer<typeof Wp7VipPrivilegeRowSchema>;

export const Wp7VipPrivilegesResponseSchema = z.object({
  level: NonNegInt,
  growth: NonNegInt,
  nextLevelGrowth: PosInt.nullable(),
  current: Wp7VipPrivilegeRowSchema,
  levels: z.array(Wp7VipPrivilegeRowSchema),
  rewardsNews: z.array(
    z.object({ vipLevel: NonNegInt, rewards: z.array(Wp7RewardGrantSchema) }),
  ),
  /** 原版 vip_rewardss（旧版等级奖励）与 vip_daily_gifts（VIP 每日礼）按等级分组后的映射结果。 */
  levelRewards: z.array(
    z.object({ vipLevel: NonNegInt, rewards: z.array(Wp7RewardGrantSchema) }),
  ),
  dailyGifts: z.array(
    z.object({ vipLevel: NonNegInt, rewards: z.array(Wp7RewardGrantSchema) }),
  ),
  /** 原版 vip_level_patchs 10 档额外权益补丁（原样透出，供后续系统逐一接入）。 */
  levelPatchs: z.array(Wp7VipLevelPatchSchema),
  /** 仙缘成长值仅来自签到 / CDK / 免费玩法，不提供任何充值通道。 */
  nonPaymentSourceOnly: z.literal(true),
});
export type Wp7VipPrivilegesResponse = z.infer<typeof Wp7VipPrivilegesResponseSchema>;
