/**
 * 阶段 7 Wave 7D · 58/59 通用商店（天梯密店 + 竞猜押注商店）契约。
 * ref: PHASE-7-TASK-LIST.md T7-D2 §7（行 3538-3568）
 */
import { z } from 'zod';

export const SimpleShopItemViewSchema = z.object({
  id: z.number().int(),
  shopType: z.union([z.literal(1), z.literal(2)]),
  rewardLabel: z.string(),
  rewardAmount: z.number().int(),
  rewardDisplayText: z.string(),
  costLabel: z.string(),
  costAmount: z.number().int(),
  balance: z.number().int().min(0),
  canAfford: z.boolean(),
});
export type SimpleShopItemView = z.infer<typeof SimpleShopItemViewSchema>;

export const SimpleShopListResponseSchema = z.object({
  shopType: z.number().int(),
  title: z.string(),
  costLabel: z.string(),
  balance: z.number().int(),
  items: z.array(SimpleShopItemViewSchema),
});
export type SimpleShopListResponse = z.infer<typeof SimpleShopListResponseSchema>;

export const SimpleShopBuyRequestSchema = z.object({
  id: z.number().int().min(1).max(1000),
  requestId: z.string().min(8).max(64),
});
export type SimpleShopBuyRequest = z.infer<typeof SimpleShopBuyRequestSchema>;

export const SimpleShopBuyResponseSchema = z.object({
  result: z.literal(0),
  id: z.number().int(),
  shopType: z.union([z.literal(1), z.literal(2)]),
  bonusLabel: z.string(),
  bonusAmount: z.number().int(),
  bonusDisplayText: z.string(),
  costLabel: z.string(),
  costAmount: z.number().int(),
  balanceAfter: z.number().int().min(0),
  idempotent: z.boolean(),
  message: z.string(),
});
export type SimpleShopBuyResponse = z.infer<typeof SimpleShopBuyResponseSchema>;
