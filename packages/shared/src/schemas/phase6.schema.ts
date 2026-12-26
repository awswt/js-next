/**
 * Phase 6 契约：GM 调试指令与玩家存档导入导出（前后端共用，单一数据源）。
 */
import { z } from 'zod';
import { PlayerStateResponseSchema } from './api.schema.js';

export const GM_RESOURCES = [
  'copper',
  'gold',
  'spirit',
  'stamina',
  'friendship',
  'practice',
  'divineSoul',
] as const;
export const GmResourceSchema = z.enum(GM_RESOURCES);
export type GmResource = z.infer<typeof GmResourceSchema>;

export const GmGrantRequestSchema = z
  .object({
    resource: GmResourceSchema,
    amount: z.number().int().min(1, '数量至少为 1').max(1_000_000_000),
  })
  .strict();
export type GmGrantRequest = z.infer<typeof GmGrantRequestSchema>;

export const GmSetLevelRequestSchema = z
  .object({ level: z.number().int().min(1).max(999) })
  .strict();
export type GmSetLevelRequest = z.infer<typeof GmSetLevelRequestSchema>;

export const GmEmptyRequestSchema = z.object({}).strict();

export const GmStatusResponseSchema = z.object({ enabled: z.boolean() });
export type GmStatusResponse = z.infer<typeof GmStatusResponseSchema>;

export const GmActionResponseSchema = z.object({
  playerState: PlayerStateResponseSchema,
  message: z.string().min(1),
});
export type GmActionResponse = z.infer<typeof GmActionResponseSchema>;

/** 存档行只允许标量，杜绝原型污染 / 嵌套对象注入。 */
export const BackupScalarSchema = z.union([z.string(), z.number().finite(), z.boolean(), z.null()]);
export const BackupRowSchema = z.record(z.string().min(1).max(64), BackupScalarSchema);
export type BackupRow = z.infer<typeof BackupRowSchema>;

/**
 * 非旧版固定表（WP7~P97 / WP9 / WP10 等动态纳入的玩家私有表）单表行数上限。
 * 注意：4MB 请求体上限之外，客户端与服务端共用该上限做第一道防线。
 */
export const MAX_BACKUP_TABLE_ROWS = 20_000;

/**
 * 行数统计：旧版固定键保留原有上限；其余玩家私有表由 catchall 放行，
 * 服务端 validateRowsShape 会按真实表结构校验键名/字段全集，并由 BackupTableCountSchema 兜底总量。
 */
export const BackupTableCountSchema = z
  .object({
    players: z.number().int().min(1).max(1),
    buildings: z.number().int().min(0),
    heroes: z.number().int().min(0),
    formations: z.number().int().min(0),
    inventory: z.number().int().min(0),
    campaign: z.number().int().min(0),
    campaignStarClaims: z.number().int().min(0).optional(),
    campaignChestClaims: z.number().int().min(0).optional(),
    campaignBountyClaims: z.number().int().min(0).optional(),
    campaignConditionResults: z.number().int().min(0).optional(),
    events: z.number().int().min(0),
    techSpirit: z.number().int().min(0),
    fragments: z.number().int().min(0),
    equipment: z.number().int().min(0),
    amulets: z.number().int().min(0),
    welfare: z.number().int().min(0),
    maze: z.number().int().min(0),
    yabiao: z.number().int().min(0),
    arenaClaims: z.number().int().min(0),
    mainHeroForms: z.number().int().min(0).optional(),
    mainHeroSkills: z.number().int().min(0).optional(),
    mainHeroTalents: z.number().int().min(0).optional(),
    mainHeroCurrencies: z.number().int().min(0).optional(),
    vipClaims: z.number().int().min(0).optional(),
  })
  .catchall(z.number().int().min(0).max(MAX_BACKUP_TABLE_ROWS));
export type BackupTableCount = z.infer<typeof BackupTableCountSchema>;

/**
 * 存档只含当前玩家养成数据：不含 JWT、密码散列、聊天、公共排行榜、战斗回放与真实资金流水。
 * tables 的旧版固定键保留各自行数上限；此后新增的任意玩家私有表（如 p9Wp11Progress、wp10Equipment）
 * 由 catchall 收容，服务端 validateRowsShape 会拒绝未知表名/未知字段/缺失字段。
 */
export const PlayerBackupSchema = z
  .object({
    schemaVersion: z.literal(1),
    exportedAt: z.number().int().nonnegative(),
    playerId: z.string().min(1).max(96),
    /** 服务端 HMAC-SHA256 完整性签名（生产模式 ENABLE_GM=false 导入时强制验签）。 */
    signature: z.string().regex(/^[0-9a-f]{64}$/).optional(),
    tables: z
      .object({
        players: z.array(BackupRowSchema).min(1).max(1),
        buildings: z.array(BackupRowSchema).max(64),
        heroes: z.array(BackupRowSchema).max(512),
        formations: z.array(BackupRowSchema).max(1),
        inventory: z.array(BackupRowSchema).max(4096),
        campaign: z.array(BackupRowSchema).max(1024),
        campaignStarClaims: z.array(BackupRowSchema).max(64).optional(),
        campaignChestClaims: z.array(BackupRowSchema).max(64).optional(),
        campaignBountyClaims: z.array(BackupRowSchema).max(64).optional(),
        campaignConditionResults: z.array(BackupRowSchema).max(4096).optional(),
        events: z.array(BackupRowSchema).max(256),
        techSpirit: z.array(BackupRowSchema).max(1),
        fragments: z.array(BackupRowSchema).max(1024),
        equipment: z.array(BackupRowSchema).max(2048),
        amulets: z.array(BackupRowSchema).max(512),
        welfare: z.array(BackupRowSchema).max(1),
        maze: z.array(BackupRowSchema).max(1),
        yabiao: z.array(BackupRowSchema).max(1),
        arenaClaims: z.array(BackupRowSchema).max(1024),
        mainHeroForms: z.array(BackupRowSchema).max(64).optional(),
        mainHeroSkills: z.array(BackupRowSchema).max(256).optional(),
        mainHeroTalents: z.array(BackupRowSchema).max(16).optional(),
        mainHeroCurrencies: z.array(BackupRowSchema).max(1).optional(),
        vipClaims: z.array(BackupRowSchema).max(4096).optional(),
      })
      .catchall(z.array(BackupRowSchema).max(MAX_BACKUP_TABLE_ROWS)),
  })
  .strict();
export type PlayerBackup = z.infer<typeof PlayerBackupSchema>;

export const BackupExportResponseSchema = PlayerBackupSchema;
export const BackupImportRequestSchema = z.object({ backup: PlayerBackupSchema }).strict();
export type BackupImportRequest = z.infer<typeof BackupImportRequestSchema>;

export const BackupImportResponseSchema = z.object({
  playerState: PlayerStateResponseSchema,
  importedAt: z.number().int().nonnegative(),
  counts: BackupTableCountSchema,
});
export type BackupImportResponse = z.infer<typeof BackupImportResponseSchema>;
