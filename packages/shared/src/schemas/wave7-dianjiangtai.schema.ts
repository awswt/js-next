/**
 * Wave 7E-1 · T7-E72 点将台共享契约。
 * 点将台聚合三张入口卡：神将录（WP8 growth general-book）、将星录（general-upgrades）、名将录（原版 Lv.80）。
 * ref: 任务单 T7-E72 §2.1 DianJiangTaiSummaryResponseSchema 冻结契约
 */
import { z } from 'zod';

export const DianJiangTaiCardKeySchema = z.enum(['shenjianglu', 'jiangxinglu', 'mingjianglu']);
export type DianJiangTaiCardKey = z.infer<typeof DianJiangTaiCardKeySchema>;

export const DianJiangTaiCardViewSchema = z.object({
  key: DianJiangTaiCardKeySchema,
  title: z.string().min(1),
  subtitle: z.string().min(1),
  cardIndex: z.union([z.literal(0), z.literal(1), z.literal(2)]),
  unlockLevel: z.number().int().min(1),
  unlocked: z.boolean(),
  playable: z.boolean(),
  redCount: z.number().int().min(0),
  redHint: z.string(),
  statusText: z.string().min(1),
  targetLabel: z.string().min(1),
});
export type DianJiangTaiCardView = z.infer<typeof DianJiangTaiCardViewSchema>;

export const DianJiangTaiSummaryResponseSchema = z.object({
  playerLevel: z.number().int().min(1),
  cards: z.array(DianJiangTaiCardViewSchema).length(3),
  serverTimeMs: z.number().int(),
});
export type DianJiangTaiSummaryResponse = z.infer<typeof DianJiangTaiSummaryResponseSchema>;
