/**
 * T7-E74 防沉迷共享契约（逐字对齐 PHASE-7-TASK-LIST.md §八 T7-E74 §4）。
 *
 * ref: PHASE-7-TASK-LIST.md §八 T7-E74 共享契约（L7424-7456）
 * ref: data/tables/seed/wave7-anti-addiction.json（原版 AntiAddicted：22~8 宵禁 / 1h、2h 提醒 / 疲劳 50%）
 */
import { z } from 'zod';

export const AntiAddictionModeSchema = z.enum(['off', 'standard', 'minor']);
export type AntiAddictionMode = z.infer<typeof AntiAddictionModeSchema>;

export const AntiAddictionStatusResponseSchema = z.object({
  enabled: z.boolean(),
  mode: AntiAddictionModeSchema,
  dayKey: z.string(),
  activeSeconds: z.number().int().min(0),
  isHoliday: z.boolean(),
  lastRemindStage: z.number().int().min(0),
  remindDue: z.boolean(),
  remindText: z.string().nullable(),
  locked: z.boolean(),
  lockCode: z.string().nullable(),
  lockMessage: z.string().nullable(),
  fcmUrl: z.string(),
  adviceLines: z.array(z.string()),
  serverTimeMs: z.number().int(),
});
export type AntiAddictionStatusResponse = z.infer<typeof AntiAddictionStatusResponseSchema>;

export const AntiAddictionHeartbeatRequestSchema = z.object({
  clientEventId: z.string().min(4).max(64).optional(),
});
export type AntiAddictionHeartbeatRequest = z.infer<typeof AntiAddictionHeartbeatRequestSchema>;

export const AntiAddictionHeartbeatResponseSchema = AntiAddictionStatusResponseSchema.extend({
  counted: z.boolean(),
  deltaSeconds: z.number().int().min(0).max(60),
});
export type AntiAddictionHeartbeatResponse = z.infer<typeof AntiAddictionHeartbeatResponseSchema>;
