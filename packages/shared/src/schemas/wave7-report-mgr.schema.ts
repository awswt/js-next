/**
 * 阶段 7 · 70 全服战报管理（T7-C1）共享契约。
 * ref: PHASE-7-TASK-LIST §四 T7-C1 5. 共享 Schema（逐字契约）
 */
import { z } from 'zod';
import { ChatBattleReportCardSchema } from './phase5.schema.js';
import { ReportSummarySchema } from './wp15-social.schema.js';

export const ReportManagerItemSchema = ReportSummarySchema.extend({
  isOwner: z.boolean(),
  shareToken: z.string().nullable(),
});
export type ReportManagerItem = z.infer<typeof ReportManagerItemSchema>;

export const ReportManagerBoardResponseSchema = z.object({
  now: z.number().int(),
  recent: z.array(ReportManagerItemSchema),
  saved: z.array(ReportManagerItemSchema),
  limits: z.object({
    recentLimit: z.number().int(),
    savedLimit: z.number().int(),
    storePeriodHours: z.number().int(),
  }),
});
export type ReportManagerBoardResponse = z.infer<typeof ReportManagerBoardResponseSchema>;

export const EnsureReportShareResponseSchema = z.object({
  reportId: z.string().min(1),
  token: z.string().min(1),
  webPath: z.string().min(1),
  viewUrl: z.string().min(1),
  expiresAt: z.number().int(),
});
export type EnsureReportShareResponse = z.infer<typeof EnsureReportShareResponseSchema>;

export const PublishReportChatRequestSchema = z.object({
  requestId: z.string().min(8).max(64),
});
export type PublishReportChatRequest = z.infer<typeof PublishReportChatRequestSchema>;

export const PublishReportChatResponseSchema = z.object({
  messageId: z.number().int().positive(),
  webPath: z.string().min(1),
  chatMessage: z.object({
    id: z.number().int().positive(),
    channel: z.literal('world'),
    senderPlayerId: z.string().min(1),
    senderName: z.string().min(1),
    content: z.string().min(1),
    createdAt: z.number().int(),
    battleReport: ChatBattleReportCardSchema.nullable().optional(),
  }),
});
export type PublishReportChatResponse = z.infer<typeof PublishReportChatResponseSchema>;
