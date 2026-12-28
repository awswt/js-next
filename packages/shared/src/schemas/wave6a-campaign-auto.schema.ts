/**
 * Wave 6A · T6A-1 主线自动征战托管（/campaign/auto/*）共享 Zod 契约。
 * 对应原版协议 CSCampaignAutoEnter_0x420 / Start_0x421 / Stop_0x422 / Finish_0x423 / Refresh_0x424。
 * 零运行期环境依赖：仅引用 zod 与共享 schema。
 */
import { z } from 'zod';
import { PlayerStateResponseSchema, RewardListSchema, TimestampSchema } from './api.schema.js';

/** 自动征战单轮默认耗时（秒）。 */
export const CAMPAIGN_AUTO_INTERVAL_SEC = 30;
/** 元宝立即完成每轮消耗（元宝/轮）。 */
export const CAMPAIGN_AUTO_FINISH_GOLD_PER_ROUND = 10;

export const CampaignAutoStatusSchema = z.enum(['IDLE', 'RUNNING', 'FINISHED']);
export type CampaignAutoStatus = z.infer<typeof CampaignAutoStatusSchema>;

export const CampaignAutoTaskSchema = z.object({
  /** 真实字符串关卡 ID（如 `stage_1_1`）。 */
  stageId: z.string().min(1).max(96),
  stageName: z.string().min(1),
  /** 数值关卡序号：chapter * 1000 + index（DB stage_id 列）。 */
  stageOrder: z.number().int().min(1),
  targetCount: z.number().int().min(0),
  completedCount: z.number().int().min(0),
  remainingCount: z.number().int().min(0),
  materialTimes: z.number().int().min(0),
  startedAt: TimestampSchema,
  intervalSec: z.number().int().min(0),
  status: CampaignAutoStatusSchema,
  nextTickAt: TimestampSchema.nullable(),
  pendingRewards: RewardListSchema,
});
export type CampaignAutoTask = z.infer<typeof CampaignAutoTaskSchema>;

export const CampaignAutoStateResponseSchema = z.object({
  tasks: z.array(CampaignAutoTaskSchema),
  stamina: z.number().int().nonnegative(),
  maxStamina: z.number().int().nonnegative(),
  serverTime: TimestampSchema,
  intervalSec: z.number().int().positive(),
  finishGoldPerRound: z.number().int().nonnegative(),
});
export type CampaignAutoStateResponse = z.infer<typeof CampaignAutoStateResponseSchema>;

export const CampaignAutoStartRequestSchema = z
  .object({
    stageId: z.string().min(1).max(96),
    count: z.number().int().min(1).max(100),
    /** 协议预留字段（对应原版 material_times）；加 10000 上界防 PG 32-bit INTEGER 溢出。 */
    materialTimes: z.number().int().min(0).max(10_000).default(0),
  })
  .strict();
export type CampaignAutoStartRequest = z.infer<typeof CampaignAutoStartRequestSchema>;
export type CampaignAutoStartInput = z.input<typeof CampaignAutoStartRequestSchema>;

export const CampaignAutoStopRequestSchema = z
  .object({
    stageId: z.string().min(1).max(96),
  })
  .strict();
export type CampaignAutoStopRequest = z.infer<typeof CampaignAutoStopRequestSchema>;

export const CampaignAutoFinishRequestSchema = z
  .object({
    stageId: z.string().min(1).max(96),
  })
  .strict();
export type CampaignAutoFinishRequest = z.infer<typeof CampaignAutoFinishRequestSchema>;

export const CampaignAutoRefreshRequestSchema = z
  .object({
    stageId: z.string().min(1).max(96).optional(),
  })
  .strict();
export type CampaignAutoRefreshRequest = z.infer<typeof CampaignAutoRefreshRequestSchema>;

export const CampaignAutoActionResponseSchema = z.object({
  /** 本次操作直接针对的任务视图；全量 refresh 时为 null。 */
  task: CampaignAutoTaskSchema.nullable(),
  /** 该玩家当前全部托管任务（按 stageOrder 升序）。 */
  tasks: z.array(CampaignAutoTaskSchema),
  rewards: RewardListSchema,
  staminaSpent: z.number().int().nonnegative(),
  goldSpent: z.number().int().nonnegative(),
  roundsSettled: z.number().int().nonnegative(),
  serverTime: TimestampSchema,
  playerState: PlayerStateResponseSchema,
});
export type CampaignAutoActionResponse = z.infer<typeof CampaignAutoActionResponseSchema>;
