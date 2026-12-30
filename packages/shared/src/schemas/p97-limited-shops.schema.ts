/**
 * Phase 9.7 WP16: original limited-shop seed and authoritative API contracts.
 *
 * Source rows retain the original snake_case column names and Unix-second
 * windows from `shop_limits`. Runtime windows/API timestamps use Unix ms.
 */
import { z } from 'zod';
import { RewardSchema } from './tables.schema.js';
import { Wp7RewardGrantSchema } from './wp7-shops-economy.schema.js';

const NonNegInt = z.number().int().min(0);
const PosInt = z.number().int().positive();

export const P97ShopLimitSourceRowSchema = z
  .object({
    id: PosInt,
    start_time: PosInt,
    end_time: PosInt,
  })
  .strict()
  .refine((row) => row.end_time > row.start_time, {
    message: 'end_time must be greater than start_time',
    path: ['end_time'],
  })
  .refine((row) => row.end_time - row.start_time === 86_400, {
    message: 'original limited-shop waves must last exactly 86400 seconds',
    path: ['end_time'],
  });
export type P97ShopLimitSourceRow = z.infer<typeof P97ShopLimitSourceRowSchema>;

export const P97ShopLimitItemSourceRowSchema = z
  .object({
    id: PosInt,
    idshop_limit: PosInt,
    treasure_type: PosInt,
    param0: NonNegInt.optional(),
    param1: NonNegInt,
    price: PosInt,
    original_price: PosInt,
    quality: PosInt,
  })
  .strict()
  .refine((row) => row.original_price >= row.price, {
    message: 'original_price must be greater than or equal to price',
    path: ['original_price'],
  });
export type P97ShopLimitItemSourceRow = z.infer<typeof P97ShopLimitItemSourceRowSchema>;

export const P97LimitedShopSeedSchema = z
  .object({
    version: z.literal(1),
  source: z.literal('js-origin/extracted/tables/device'),
    meta: z
      .object({
        wp: z.literal('WP16'),
        generator: z.literal('scripts/extract/build-p97-limited-shops.py'),
        sourceTableCount: z.literal(551),
        sourceSha256: z.string().regex(/^[0-9a-f]{64}$/),
        requestedTableCount: z.literal(2),
        extractedTableCount: z.literal(2),
        rowTotal: z.number().int(),
        tableCounts: z
          .object({
            shop_limits: z.number().int().positive(),
            shop_limit_items: z.number().int().positive(),
          })
          .strict(),
        firstWaveId: PosInt,
        lastWaveId: PosInt,
        firstWaveStartSeconds: PosInt,
        lastWaveEndSeconds: PosInt,
        waveDurationSeconds: z.literal(86_400),
        itemsPerWave: z.literal(4),
      })
      .strict(),
    tables: z
      .object({
        shop_limits: z.array(P97ShopLimitSourceRowSchema).min(1),
        shop_limit_items: z.array(P97ShopLimitItemSourceRowSchema).min(1),
      })
      .strict(),
  })
  .superRefine((seed, ctx) => {
    const limits = seed.tables.shop_limits;
    const items = seed.tables.shop_limit_items;
    if (seed.meta.tableCounts.shop_limits !== limits.length) {
      ctx.addIssue({
        code: 'custom',
        path: ['meta', 'tableCounts', 'shop_limits'],
        message: 'row count does not match shop_limits array',
      });
    }
    if (seed.meta.tableCounts.shop_limit_items !== items.length) {
      ctx.addIssue({
        code: 'custom',
        path: ['meta', 'tableCounts', 'shop_limit_items'],
        message: 'row count does not match shop_limit_items array',
      });
    }
    if (seed.meta.rowTotal !== limits.length + items.length) {
      ctx.addIssue({
        code: 'custom',
        path: ['meta', 'rowTotal'],
        message: 'rowTotal must equal both table counts',
      });
    }
    const waveIds = new Set<number>();
    for (const wave of limits) {
      if (waveIds.has(wave.id)) {
        ctx.addIssue({
          code: 'custom',
          path: ['tables', 'shop_limits'],
          message: `duplicate wave id ${wave.id}`,
        });
      }
      waveIds.add(wave.id);
    }
    const itemIds = new Set<number>();
    for (const item of items) {
      if (itemIds.has(item.id)) {
        ctx.addIssue({
          code: 'custom',
          path: ['tables', 'shop_limit_items'],
          message: `duplicate item id ${item.id}`,
        });
      }
      itemIds.add(item.id);
      if (!waveIds.has(item.idshop_limit)) {
        ctx.addIssue({
          code: 'custom',
          path: ['tables', 'shop_limit_items'],
          message: `item ${item.id} references missing wave ${item.idshop_limit}`,
        });
      }
    }
  });
export type P97LimitedShopSeed = z.infer<typeof P97LimitedShopSeedSchema>;

export const P97ShopWindowSourceSchema = z.enum(['schedule', 'gm_override']);
export type P97ShopWindowSource = z.infer<typeof P97ShopWindowSourceSchema>;

export const P97ShopWindowSchema = z
  .object({
    eventKey: z.literal('shop_limit'),
    active: z.boolean(),
    startsAt: z.number().int(),
    endsAt: z.number().int(),
    source: P97ShopWindowSourceSchema,
    waveId: PosInt.nullable(),
  })
  .strict();
export type P97ShopWindow = z.infer<typeof P97ShopWindowSchema>;

export const P97LimitedShopWalletSchema = z
  .object({
    gold: NonNegInt,
    copper: NonNegInt,
  })
  .strict();
export type P97LimitedShopWallet = z.infer<typeof P97LimitedShopWalletSchema>;

export const P97LimitedShopItemViewSchema = z
  .object({
    itemId: PosInt,
    shopLimitId: PosInt,
    treasureType: PosInt,
    param0: NonNegInt.nullable(),
    param1: NonNegInt,
    price: PosInt,
    originalPrice: PosInt,
    discountPct: z.number().int().min(0).max(100),
    quality: PosInt,
    name: z.string().min(1).max(80),
    description: z.string().min(1).max(240),
    reward: Wp7RewardGrantSchema.nullable(),
    available: z.boolean(),
    purchased: z.boolean(),
    canAfford: z.boolean(),
    unavailableReason: z.string().max(240).nullable(),
  })
  .strict();
export type P97LimitedShopItemView = z.infer<typeof P97LimitedShopItemViewSchema>;

export const P97LimitedShopCatalogResponseSchema = z
  .object({
    eventKey: z.literal('shop_limit'),
    active: z.boolean(),
    serverNow: z.number().int(),
    window: P97ShopWindowSchema.nullable(),
    waveId: PosInt.nullable(),
    wallet: P97LimitedShopWalletSchema,
    items: z.array(P97LimitedShopItemViewSchema),
  })
  .strict();
export type P97LimitedShopCatalogResponse = z.infer<typeof P97LimitedShopCatalogResponseSchema>;

export const P97LimitedShopBuyRequestSchema = z
  .object({
    itemId: PosInt,
    requestId: z.string().trim().min(8).max(128),
  })
  .strict();
export type P97LimitedShopBuyRequest = z.infer<typeof P97LimitedShopBuyRequestSchema>;

export const P97LimitedShopBuyResponseSchema = z
  .object({
    purchaseId: z.string().min(1),
    requestId: z.string().min(1),
    shopLimitId: PosInt,
    itemId: PosInt,
    pricePaid: PosInt,
    cost: Wp7RewardGrantSchema,
    rewards: z.array(RewardSchema).min(1),
    wallet: P97LimitedShopWalletSchema,
    purchased: z.literal(true),
    idempotentReplay: z.boolean(),
  })
  .strict();
export type P97LimitedShopBuyResponse = z.infer<typeof P97LimitedShopBuyResponseSchema>;
