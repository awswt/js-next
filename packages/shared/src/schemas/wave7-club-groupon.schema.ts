/**
 * Wave 7E-1 · T7-E71 俱乐部团购福利会共享契约。
 * 数据真源：data/tables/seed/wave7-club-groupon.json（newTemplates 40 / legacyTemplates 11）。
 * ref: 任务单 T7-E71 §2 冻结契约
 */
import { z } from 'zod';

export const GrouponEditionSchema = z.enum(['new', 'legacy']);
export type GrouponEdition = z.infer<typeof GrouponEditionSchema>;

export const ClubGrouponItemViewSchema = z.object({
  templateId: z.number().int(),
  rank: z.number().int(),
  awardType: z.number().int(),
  awardParam: z.number().int(),
  rewardLabel: z.string().min(1),
  needNum: z.number().int().min(0),
  selfNeedNum: z.number().int().min(0),
  spectator: z.boolean(),
  serverCurrent: z.number().int().min(0),
  serverDone: z.boolean(),
  selfLabel: z.string().min(1),
  selfCurrentText: z.string().min(1),
  selfDone: z.boolean(),
  claimed: z.boolean(),
  canClaim: z.boolean(),
  buttonLabel: z.string().min(1),
  windowOpen: z.boolean(),
});
export type ClubGrouponItemView = z.infer<typeof ClubGrouponItemViewSchema>;

export const ClubGrouponTabViewSchema = z.object({
  grouponType: z.number().int().min(1).max(7),
  title: z.string().min(1),
  description: z.string().min(1),
  serverValue: z.number().int().min(0),
  items: z.array(ClubGrouponItemViewSchema).min(1),
});
export type ClubGrouponTabView = z.infer<typeof ClubGrouponTabViewSchema>;

export const ClubGrouponStateResponseSchema = z.object({
  unlocked: z.boolean(),
  requiredLevel: z.number().int(),
  currentLevel: z.number().int(),
  edition: GrouponEditionSchema,
  scheduleMode: z.enum(['all_open', 'origin']),
  scheduleBannerText: z.string().min(1),
  rulesText: z.string().min(1),
  // new 版本 7 类页签全出；legacy 种子仅 1~4 类 11 档，空页签不输出（每 tab items min(1)）
  tabs: z.array(ClubGrouponTabViewSchema).min(1).max(7),
  serverTimeMs: z.number().int(),
});
export type ClubGrouponStateResponse = z.infer<typeof ClubGrouponStateResponseSchema>;

export const ClubGrouponClaimRequestSchema = z.object({
  templateId: z.number().int().min(1).max(100),
  requestId: z.string().min(8).max(64),
});
export type ClubGrouponClaimRequest = z.infer<typeof ClubGrouponClaimRequestSchema>;

export const ClubGrouponClaimResponseSchema = z.object({
  ok: z.literal(true),
  templateId: z.number().int(),
  claimed: z.boolean(),
  alreadyClaimed: z.boolean(),
  rewardLabels: z.array(z.string()),
  message: z.string(),
});
export type ClubGrouponClaimResponse = z.infer<typeof ClubGrouponClaimResponseSchema>;
