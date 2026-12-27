import { z } from 'zod';

export const PAYMENT_CHANNEL_DISABLED_CODE = 'PAYMENT_CHANNEL_DISABLED' as const;
export const PAYMENT_DISABLED_REASON =
  '付费通道暂未开放，当前仅支持活动预览与免费/元宝/CDK 参与';

/** 法币分与原版充值元宝换算比例：1 元 = 100 分 = 10 元宝（10 分 = 1 元宝）。 */
export const P97_RECHARGE_CENTS_PER_GOLD = 10 as const;

export function rechargeCentsToGold(cents: number): number {
  if (!Number.isFinite(cents) || cents <= 0) return 0;
  return Math.floor(cents / P97_RECHARGE_CENTS_PER_GOLD);
}

export function goldToRechargeCents(gold: number): number {
  if (!Number.isFinite(gold) || gold <= 0) return 0;
  return Math.round(gold * P97_RECHARGE_CENTS_PER_GOLD);
}

export const P97_KNOWN_EVENT_KEYS = [
  'shop_limit',
  'festival_lottery',
  'cny_lottery',
  'christmas',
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

export const P97_PAYMENT_PRODUCT_KINDS = [
  'direct_recharge',
  'first_recharge',
  'growth_fund',
  'gift_bag',
  'groupon',
  'recharge_activity',
  'christmas_recharge',
  'mall_good',
] as const;

export const EventKeySchema = z
  .string()
  .trim()
  .min(1)
  .max(64)
  .regex(/^[a-z0-9_-]+$/i, 'eventKey 仅支持字母、数字、连字符与下划线');

export const PaymentProductKindSchema = z.enum(P97_PAYMENT_PRODUCT_KINDS);
export type PaymentProductKind = z.infer<typeof PaymentProductKindSchema>;

export const PaymentOrderStatusSchema = z.enum(['pending', 'fulfilled', 'cancelled']);
export type PaymentOrderStatus = z.infer<typeof PaymentOrderStatusSchema>;

export const PaymentRechargeSourceSchema = z.enum(['gm_mock', 'payment_callback']);
export type PaymentRechargeSource = z.infer<typeof PaymentRechargeSourceSchema>;

export const EventWindowSourceSchema = z.enum(['schedule', 'gm_override']);
export type EventWindowSource = z.infer<typeof EventWindowSourceSchema>;

export const EventWindowOverrideValueSchema = z
  .union([z.string().trim().min(1).max(64), z.number().int().nonnegative()])
  .transform((value) => String(value));

export const EventWindowOverrideRequestSchema = z
  .object({
    eventKey: EventKeySchema,
    enabled: z.boolean().default(true),
    startsAt: z.number().int().nonnegative().nullable().optional(),
    endsAt: z.number().int().nonnegative().nullable().optional(),
    waveId: EventWindowOverrideValueSchema.nullable().optional(),
  })
  .strict()
  .refine(
    (value) =>
      value.startsAt === undefined ||
      value.startsAt === null ||
      value.endsAt === undefined ||
      value.endsAt === null ||
      value.endsAt >= value.startsAt,
    { message: 'endsAt 不得早于 startsAt', path: ['endsAt'] },
  );
export type EventWindowOverrideRequest = z.infer<typeof EventWindowOverrideRequestSchema>;

export const EventWindowKeyParamsSchema = z
  .object({ eventKey: EventKeySchema })
  .strict();
export type EventWindowKeyParams = z.infer<typeof EventWindowKeyParamsSchema>;

export const EventWindowViewSchema = z.object({
  eventKey: z.string(),
  enabled: z.boolean(),
  startsAt: z.number().int().nonnegative().nullable(),
  endsAt: z.number().int().nonnegative().nullable(),
  waveId: z.string().nullable(),
  source: EventWindowSourceSchema,
  active: z.boolean(),
  updatedAt: z.number().int().nonnegative().nullable(),
});
export type EventWindowView = z.infer<typeof EventWindowViewSchema>;

export const ActiveEventWindowSchema = z.object({
  eventKey: z.string(),
  startsAt: z.number().int().nonnegative(),
  endsAt: z.number().int().nonnegative(),
  source: EventWindowSourceSchema,
});
export type ActiveEventWindow = z.infer<typeof ActiveEventWindowSchema>;

export const PaymentRuntimeConfigSchema = z.object({
  paymentChannelsEnabled: z.boolean(),
  paymentDisabledReason: z.string(),
  activeEventWindows: z.array(ActiveEventWindowSchema),
});
export type PaymentRuntimeConfig = z.infer<typeof PaymentRuntimeConfigSchema>;

export const CreatePaymentOrderRequestSchema = z
  .object({
    productKind: PaymentProductKindSchema,
    productRefId: z.string().trim().min(1).max(128),
    amountCents: z.number().int().min(1).max(100_000_000),
    currency: z.string().trim().regex(/^[A-Z]{3}$/, 'currency 必须为三位大写货币代码').default('CNY'),
    idempotencyKey: z.string().trim().min(8).max(128),
  })
  .strict();
export type CreatePaymentOrderRequest = z.infer<typeof CreatePaymentOrderRequestSchema>;

export const PaymentOrderIntentSchema = z.object({
  orderId: z.string().min(1),
  playerId: z.string().min(1),
  productKind: PaymentProductKindSchema,
  productRefId: z.string().min(1),
  amountCents: z.number().int().positive(),
  currency: z.string().regex(/^[A-Z]{3}$/),
  status: PaymentOrderStatusSchema,
  idempotencyKey: z.string().min(1),
  fulfilledAt: z.number().int().nonnegative().nullable(),
  createdAt: z.number().int().nonnegative(),
  updatedAt: z.number().int().nonnegative(),
});
export type PaymentOrderIntent = z.infer<typeof PaymentOrderIntentSchema>;

export const PaymentFulfillCallbackRequestSchema = z
  .object({
    orderId: z.string().trim().min(1).max(128),
    externalTransactionId: z.string().trim().min(1).max(128).optional(),
  })
  .strict();
export type PaymentFulfillCallbackRequest = z.input<
  typeof PaymentFulfillCallbackRequestSchema
>;

export const PaymentFulfillCallbackResponseSchema = z
  .object({
    order: PaymentOrderIntentSchema,
    idempotent: z.boolean(),
    effects: z
      .object({
        fundActivated: z.boolean().optional(),
        giftBagClaimed: z.boolean().optional(),
        mallGoodPurchased: z.boolean().optional(),
        goldCredited: z.number().int().nonnegative().optional(),
        vipGrowthCredited: z.number().int().nonnegative().optional(),
      })
      .strict()
      .optional(),
  })
  .strict();
export type PaymentFulfillCallbackResponse = z.infer<
  typeof PaymentFulfillCallbackResponseSchema
>;

export const MockRechargeRequestSchema = z
  .object({
    playerId: z.string().trim().min(1).max(128),
    amountCents: z.number().int().min(1).max(100_000_000),
    productKind: PaymentProductKindSchema.default('direct_recharge'),
    productRefId: z.string().trim().min(1).max(128).default('gm_mock'),
    idempotencyKey: z.string().trim().min(8).max(128).optional(),
  })
  .strict();
export type MockRechargeRequest = z.infer<typeof MockRechargeRequestSchema>;

export const PlayerRechargeEntrySchema = z.object({
  id: z.string().min(1),
  playerId: z.string().min(1),
  orderId: z.string().min(1).nullable(),
  amountCents: z.number().int().positive(),
  currency: z.string().regex(/^[A-Z]{3}$/),
  source: PaymentRechargeSourceSchema,
  productKind: PaymentProductKindSchema,
  productRefId: z.string().min(1),
  idempotencyKey: z.string().min(1),
  createdAt: z.number().int().nonnegative(),
});
export type PlayerRechargeEntry = z.infer<typeof PlayerRechargeEntrySchema>;

export const EventWindowAdminListSchema = z.object({
  paymentChannelsEnabled: z.boolean(),
  paymentDisabledReason: z.string(),
  windows: z.array(EventWindowViewSchema),
});
export type EventWindowAdminList = z.infer<typeof EventWindowAdminListSchema>;

export const MockRechargeResponseSchema = z.object({
  entry: PlayerRechargeEntrySchema,
  totalRechargedCents: z.number().int().nonnegative(),
  idempotent: z.boolean(),
});
export type MockRechargeResponse = z.infer<typeof MockRechargeResponseSchema>;

export interface PaymentDefaultEventWindow {
  eventKey: string;
  enabled?: boolean;
  startsAt: number;
  endsAt: number | null;
  waveId?: string | null;
}
