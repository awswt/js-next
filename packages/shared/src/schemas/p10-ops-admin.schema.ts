/**
 * Phase 10 WP25 · 统一 GM 运营后台共享契约（单一数据源 SSOT）。
 *
 * 覆盖：
 * - 玩家检索 / 全景画像 / 封禁 / 解封 / 踢下线
 * - 全服 / 定向 / 等级筛选邮件广播
 * - 全服滚动公告 CRUD 与玩家侧生效查询
 * - 不可篡改审计日志检索
 * - 运营概览大盘
 * - CDK 批次汇总、整批启停与核销流水
 * - 通用运营热配置（ops_runtime_configs）读写（带乐观锁）
 * - 客服特权卡补发、首充双倍重置、自助冠名审核
 */
import { z } from 'zod';
import { RewardSchema } from './tables.schema.js';
import {
  CrownApplicationStatusSchema,
  PrivilegeCardTypeSchema,
} from './p10-player-mall.schema.js';

const NonNegInt = z.number().int().nonnegative();
const PosInt = z.number().int().positive();

const QueryBooleanSchema = z.preprocess((value) => {
  if (typeof value === 'boolean') return value;
  if (typeof value === 'number') return value === 1;
  if (typeof value === 'string') {
    const normalized = value.trim().toLowerCase();
    if (normalized === 'true' || normalized === '1' || normalized === 'yes') return true;
    if (normalized === 'false' || normalized === '0' || normalized === 'no' || normalized === '') return false;
  }
  return value;
}, z.boolean());

export const ANNOUNCEMENT_SEVERITIES = ['info', 'warning', 'maintenance'] as const;
export const AnnouncementSeveritySchema = z.enum(ANNOUNCEMENT_SEVERITIES);
export type AnnouncementSeverity = z.infer<typeof AnnouncementSeveritySchema>;

export const OPS_CONFIG_KEYS = [
  'mall_goods',
  'recharge_tiers',
  'privilege_cards',
  'egg_pool',
  'ops_feature_flags',
] as const;
export const OpsConfigKeySchema = z.enum(OPS_CONFIG_KEYS);
export type OpsConfigKey = z.infer<typeof OpsConfigKeySchema>;

export const AdminPlayerQuerySchema = z
  .object({
    q: z.string().trim().max(64).optional().default(''),
    page: z.coerce.number().int().min(1).max(10_000).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(20),
    onlineOnly: QueryBooleanSchema.optional().default(false),
    bannedOnly: QueryBooleanSchema.optional().default(false),
  })
  .strict();
export type AdminPlayerQuery = z.infer<typeof AdminPlayerQuerySchema>;

export const AdminBanPlayerRequestSchema = z
  .object({
    reason: z.string().trim().min(1, '请填写封禁原因').max(200),
    /** 毫秒时长；null 或不传表示永久封禁。 */
    durationMs: z.number().int().positive().max(365 * 24 * 3600 * 1000 * 10).nullable().optional(),
  })
  .strict();
export type AdminBanPlayerRequest = z.infer<typeof AdminBanPlayerRequestSchema>;

export const AdminKickPlayerRequestSchema = z
  .object({
    reason: z.string().trim().min(1).max(200).default('管理员强制踢下线'),
  })
  .strict();
export type AdminKickPlayerRequest = z.infer<typeof AdminKickPlayerRequestSchema>;

export const AdminMailBroadcastRequestSchema = z
  .object({
    targetPlayerIds: z.array(z.string().trim().min(1)).max(500).optional(),
    minLevel: z.number().int().min(1).max(200).optional(),
    title: z.string().trim().min(1, '请填写邮件标题').max(64),
    body: z.string().trim().min(1, '请填写邮件正文').max(1000),
    attachments: z.array(RewardSchema).max(10).default([]),
    expiresAt: NonNegInt.nullable().optional(),
    idempotencyKey: z.string().trim().min(8).max(128),
  })
  .strict();
export type AdminMailBroadcastRequest = z.infer<typeof AdminMailBroadcastRequestSchema>;

export const AnnouncementCreateRequestSchema = z
  .object({
    title: z.string().trim().min(1, '请填写公告标题').max(64),
    content: z.string().trim().min(1, '请填写公告内容').max(500),
    severity: AnnouncementSeveritySchema.default('info'),
    enabled: z.boolean().default(true),
    startsAt: NonNegInt.nullable().optional(),
    expiresAt: NonNegInt.nullable().optional(),
  })
  .strict();
export type AnnouncementCreateRequest = z.infer<typeof AnnouncementCreateRequestSchema>;

export const AnnouncementUpdateRequestSchema = z
  .object({
    title: z.string().trim().min(1).max(64).optional(),
    content: z.string().trim().min(1).max(500).optional(),
    severity: AnnouncementSeveritySchema.optional(),
    enabled: z.boolean().optional(),
    startsAt: NonNegInt.nullable().optional(),
    expiresAt: NonNegInt.nullable().optional(),
  })
  .strict();
export type AnnouncementUpdateRequest = z.infer<typeof AnnouncementUpdateRequestSchema>;

export const AnnouncementViewSchema = z.object({
  id: z.string(),
  title: z.string(),
  content: z.string(),
  severity: AnnouncementSeveritySchema,
  enabled: z.boolean(),
  startsAt: NonNegInt.nullable(),
  expiresAt: NonNegInt.nullable(),
  createdBy: z.string(),
  createdAt: NonNegInt,
  updatedAt: NonNegInt,
});
export type AnnouncementView = z.infer<typeof AnnouncementViewSchema>;

export const AdminAuditLogQuerySchema = z
  .object({
    action: z.string().trim().max(64).optional().default(''),
    actor: z.string().trim().max(64).optional().default(''),
    targetId: z.string().trim().max(96).optional().default(''),
    page: z.coerce.number().int().min(1).max(10_000).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(50),
    format: z.enum(['json', 'csv']).optional().default('json'),
  })
  .strict();
export type AdminAuditLogQuery = z.infer<typeof AdminAuditLogQuerySchema>;

export const AdminCdkBatchToggleRequestSchema = z
  .object({
    enabled: z.boolean(),
  })
  .strict();
export type AdminCdkBatchToggleRequest = z.infer<typeof AdminCdkBatchToggleRequestSchema>;

export const AdminCdkRedemptionQuerySchema = z
  .object({
    batchId: z.string().trim().max(64).optional().default(''),
    playerId: z.string().trim().max(96).optional().default(''),
    page: z.coerce.number().int().min(1).max(10_000).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(50),
  })
  .strict();
export type AdminCdkRedemptionQuery = z.infer<typeof AdminCdkRedemptionQuerySchema>;

export const AdminOpsConfigPutRequestSchema = z
  .object({
    expectedVersion: z.number().int().min(0).optional(),
    config: z.unknown(),
    note: z.string().trim().max(200).optional(),
  })
  .strict();
export type AdminOpsConfigPutRequest = z.infer<typeof AdminOpsConfigPutRequestSchema>;

export const AdminPrivilegeGrantRequestSchema = z
  .object({
    cardType: PrivilegeCardTypeSchema,
    days: PosInt.max(365),
    reason: z.string().trim().min(1, '请填写补发原因').max(200),
  })
  .strict();
export type AdminPrivilegeGrantRequest = z.infer<typeof AdminPrivilegeGrantRequestSchema>;

export const AdminFirstRechargeResetRequestSchema = z
  .object({
    tierId: z.string().trim().min(1).max(64),
    reason: z.string().trim().min(1, '请填写重置原因').max(200),
  })
  .strict();
export type AdminFirstRechargeResetRequest = z.infer<typeof AdminFirstRechargeResetRequestSchema>;

export const AdminCrownReviewRequestSchema = z
  .object({
    decision: CrownApplicationStatusSchema.refine((s) => s === 'approved' || s === 'rejected', {
      message: '审核结论必须为 approved 或 rejected',
    }),
    reviewNote: z.string().trim().max(200).optional().default(''),
  })
  .strict();
export type AdminCrownReviewRequest = z.infer<typeof AdminCrownReviewRequestSchema>;
