/**
 * Wave 6B · T6B-8 天界征战 / 无限幻境（`/api/v1/heaven/*`）共享 Zod 契约。
 *
 * 原版数据来源：`heavens.json`（2 个天界）+ `heaven_campaigns.json`（13 层）+
 * `heaven_drops.json`（掉落池），由 `scripts/extract/build-heaven-campaigns.py`
 * 导出为 `data/tables/seed/heaven-campaigns.json`。
 */
import { z } from 'zod';
import { BattleReportSchema } from '../battle/types.js';
import { PlayerStateResponseSchema, RewardListSchema, TimestampSchema } from './api.schema.js';

/** 每日重置时间点（UTC 零点）。 */
export const HEAVEN_DAILY_RESET_HOUR_UTC = 0;

/** 种子文件内单个敌方单位（与 `StageEnemy` 同形，用于 `buildEnemyUnits`）。 */
export const HeavenEnemySchema = z
  .object({
    heroId: z.string().min(1).max(96),
    level: z.number().int().min(1).max(999),
    slot: z.number().int().min(0).max(8),
    star: z.number().int().min(1).max(5),
  })
  .strict();
export type HeavenEnemy = z.infer<typeof HeavenEnemySchema>;

/** 种子文件内单层配置。 */
export const HeavenLayerConfigSchema = z
  .object({
    level: z.number().int().min(1),
    campaignId: z.number().int().min(1),
    name: z.string().min(1).max(80),
    recommendedLevel: z.number().int().min(1).max(999),
    enemies: z.array(HeavenEnemySchema).min(1).max(6),
    rewards: RewardListSchema.min(1),
  })
  .strict();
export type HeavenLayerConfig = z.infer<typeof HeavenLayerConfigSchema>;

/** 种子文件内单个天界（无限幻境 / 无限幻境·试炼）。 */
export const HeavenDefinitionSchema = z
  .object({
    id: z.number().int().min(1),
    name: z.string().min(1).max(80),
    unlockLevel: z.number().int().min(1).max(999),
    campaignCount: z.number().int().min(1),
    goldResetCost: z.number().int().min(0).max(1_000_000),
    layers: z.array(HeavenLayerConfigSchema).min(1),
  })
  .strict();
export type HeavenDefinition = z.infer<typeof HeavenDefinitionSchema>;

/** `data/tables/seed/heaven-campaigns.json` 顶层契约。 */
export const HeavenCampaignsFileSchema = z
  .object({
    version: z.literal(1),
    source: z.string().min(1),
    heavens: z.array(HeavenDefinitionSchema).min(2),
  })
  .strict();
export type HeavenCampaignsFile = z.infer<typeof HeavenCampaignsFileSchema>;

/** 单层视图（服务端进度投影）。 */
export const HeavenLayerViewSchema = z
  .object({
    level: z.number().int().min(1),
    campaignId: z.number().int().min(1),
    name: z.string().min(1),
    recommendedLevel: z.number().int().min(1),
    enemies: z.array(HeavenEnemySchema),
    rewards: RewardListSchema,
    cleared: z.boolean(),
    unlocked: z.boolean(),
    canChallenge: z.boolean(),
  })
  .strict();
export type HeavenLayerView = z.infer<typeof HeavenLayerViewSchema>;

/** 单个天界进度视图。 */
export const HeavenViewSchema = z
  .object({
    id: z.number().int().min(1),
    name: z.string().min(1),
    unlockLevel: z.number().int().min(1),
    campaignCount: z.number().int().min(1),
    goldResetCost: z.number().int().min(0),
    unlocked: z.boolean(),
    started: z.boolean(),
    finished: z.boolean(),
    /** 当前可挑战层（1 起；未开启为 0）。 */
    currentLayer: z.number().int().min(0),
    clearedLayers: z.array(z.number().int().min(1)),
    layerCount: z.number().int().min(1),
    /** 下一次每日重置时间（Unix 毫秒；0 表示尚未开启）。 */
    nextRefreshAt: TimestampSchema,
    /** 当前是否存在可被重置的进度（已开启且有已清层或已推进）。 */
    resettable: z.boolean(),
    layers: z.array(HeavenLayerViewSchema),
  })
  .strict();
export type HeavenView = z.infer<typeof HeavenViewSchema>;

export const Wave6bHeavenStateResponseSchema = z
  .object({
    heavens: z.array(HeavenViewSchema),
    serverTime: TimestampSchema,
    resetHourUtc: z.number().int().min(0).max(23),
  })
  .strict();
export type Wave6bHeavenStateResponse = z.infer<typeof Wave6bHeavenStateResponseSchema>;

export const Wave6bHeavenBattleRequestSchema = z
  .object({
    /** 可选：指定当前层以外的已解锁层将返回冲突错误（仅允许当前层）。 */
    layer: z.number().int().min(1).optional(),
  })
  .strict();
export type Wave6bHeavenBattleRequest = z.infer<typeof Wave6bHeavenBattleRequestSchema>;

export const Wave6bHeavenResetModeSchema = z.enum(['daily', 'gold']);
export type Wave6bHeavenResetMode = z.infer<typeof Wave6bHeavenResetModeSchema>;

export const Wave6bHeavenResetRequestSchema = z
  .object({
    /** `daily`：定时重置（到点免费）；`gold`：消耗元宝立即重置。 */
    mode: Wave6bHeavenResetModeSchema,
  })
  .strict();
export type Wave6bHeavenResetRequest = z.infer<typeof Wave6bHeavenResetRequestSchema>;

export const Wave6bHeavenStartResponseSchema = z
  .object({
    heavenId: z.number().int().min(1),
    /** 本次调用是否新开启了该天界（已开启时为 false，幂等）。 */
    started: z.boolean(),
    state: Wave6bHeavenStateResponseSchema,
    playerState: PlayerStateResponseSchema,
  })
  .strict();
export type Wave6bHeavenStartResponse = z.infer<typeof Wave6bHeavenStartResponseSchema>;

export const Wave6bHeavenBattleResponseSchema = z
  .object({
    heavenId: z.number().int().min(1),
    layer: z.number().int().min(1),
    won: z.boolean(),
    /** 是否为该层首次通关（重复挑战不重复发放掉落）。 */
    firstClear: z.boolean(),
    rewards: RewardListSchema,
    battleReport: BattleReportSchema,
    state: Wave6bHeavenStateResponseSchema,
    playerState: PlayerStateResponseSchema,
  })
  .strict();
export type Wave6bHeavenBattleResponse = z.infer<typeof Wave6bHeavenBattleResponseSchema>;

export const Wave6bHeavenResetResponseSchema = z
  .object({
    heavenId: z.number().int().min(1),
    mode: Wave6bHeavenResetModeSchema,
    /** 本次调用是否实际重置了进度。 */
    reset: z.boolean(),
    /** 本次消耗的元宝（仅 `gold` 模式且实际重置时 > 0）。 */
    goldSpent: z.number().int().min(0),
    state: Wave6bHeavenStateResponseSchema,
    playerState: PlayerStateResponseSchema,
  })
  .strict();
export type Wave6bHeavenResetResponse = z.infer<typeof Wave6bHeavenResetResponseSchema>;
