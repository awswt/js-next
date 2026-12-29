/**
 * Wave 6C · T6C-5 帮派 Boss（同盟演习）共享契约。
 * 原表：guild_campaigns(2) / guild_campaign_bosss(6) / guild_raid_bonuss(5) / guild_raid_win_bonuss(16)。
 * 自设字段：daily_challenges（每成员每日挑战次数，默认 3）、reward_draws_per_hit（每次命中按
 * guild_raid_bonuss 加权抽取次数，默认 1）、damage_to_win_ratio（领奖所需最低参战伤害占比，默认 1）。
 */
import { z } from 'zod';
import { RewardSchema } from './tables.schema.js';
import { BattleReportSchema } from '../battle/types.js';

const NonNegInt = z.number().int().min(0);

export const GuildCampaignRowSchema = z.object({
  id: z.number().int().positive(),
  start_level: z.number().int().min(0).optional(),
  idcampaign: z.number().int().min(0),
  name: z.string().min(1),
  hitpoint: z.number().int().min(0),
  valid_time: z.number().int().min(1),
  army_categorys: z.string(),
  refresh_cd: z.number().int().min(0),
  desc: z.string(),
  boss_name: z.string(),
  boss_icon: z.number().int().min(0),
  army_name: z.string(),
  daily_challenges: z.number().int().positive().optional(),
});
export type GuildCampaignRow = z.infer<typeof GuildCampaignRowSchema>;

export const GuildCampaignBossRowSchema = z.object({
  id: z.number().int().positive(),
  idguild_campaign: z.number().int().positive(),
  idboss: z.number().int().min(0).optional(),
  idarmy_category: z.number().int().min(0).optional(),
  name: z.string().min(1),
  hitpoint: z.number().int().min(0),
  /** 原版 -1 表示无限数量（最终 Boss），正整数表示限量。 */
  count: z.number().int().min(-1),
  /** 该 Boss 行的战斗等级（自设字段，进表落地，避免服务端硬编码）。 */
  level: z.number().int().min(1).optional(),
});
export type GuildCampaignBossRow = z.infer<typeof GuildCampaignBossRowSchema>;

export const GuildRaidBonusRowSchema = z.object({
  id: z.number().int().positive(),
  treasure_type: z.number().int().min(0),
  count: z.number().int().min(0),
  rate: z.number().int().min(0),
});
export type GuildRaidBonusRow = z.infer<typeof GuildRaidBonusRowSchema>;

export const GuildRaidWinBonusRowSchema = z.object({
  id: z.number().int().positive(),
  idguild_campaign: z.number().int().positive(),
  idtreasure_type: z.number().int().min(0),
  param0: z.number().int().min(0).optional(),
  param1: z.number().int().min(0).optional(),
  ratio: z.number().int().min(0),
  reserve: z.boolean().optional(),
});
export type GuildRaidWinBonusRow = z.infer<typeof GuildRaidWinBonusRowSchema>;

/** 同盟演习战斗参数（自设字段，进表落地：敌方武将/星级/站位/回合上限）。 */
export const GuildBossCombatConfigSchema = z.object({
  enemyHeroId: z.string().min(1),
  enemyStar: z.number().int().min(1).max(5),
  enemySlot: z.number().int().min(0),
  maxRounds: z.number().int().min(1),
});
export type GuildBossCombatConfig = z.infer<typeof GuildBossCombatConfigSchema>;

export const Wave6cGuildBossSeedSchema = z.object({
  guild_campaigns: z.array(GuildCampaignRowSchema).length(2),
  guild_campaign_bosss: z.array(GuildCampaignBossRowSchema).length(6),
  guild_raid_bonuss: z.array(GuildRaidBonusRowSchema).length(5),
  guild_raid_win_bonuss: z.array(GuildRaidWinBonusRowSchema).length(16),
  combat: GuildBossCombatConfigSchema,
});
export type Wave6cGuildBossSeed = z.infer<typeof Wave6cGuildBossSeedSchema>;

export const GUILD_BOSS_DAILY_CHALLENGES_DEFAULT = 3;
export const GUILD_BOSS_DAMAGE_TO_WIN_RATIO_DEFAULT = 1;

export const GuildBossRankEntrySchema = z.object({
  rank: z.number().int().positive(),
  playerId: z.string().min(1),
  damage: NonNegInt,
});
export type GuildBossRankEntry = z.infer<typeof GuildBossRankEntrySchema>;

export const GuildBossStateResponseSchema = z.object({
  serverTime: NonNegInt,
  campaignId: z.number().int().positive(),
  campaignName: z.string(),
  campaignDesc: z.string(),
  bossId: z.number().int().positive(),
  bossName: z.string(),
  bossIcon: z.number().int().min(0),
  bossRowId: z.number().int().positive(),
  hp: NonNegInt,
  maxHp: NonNegInt,
  killed: z.boolean(),
  validUntil: NonNegInt,
  refreshCdSec: NonNegInt,
  canRefresh: z.boolean(),
  nextRefreshAt: NonNegInt,
  dailyChallenges: z.number().int().positive(),
  remainingChallenges: NonNegInt,
  myDamage: NonNegInt,
  myHits: NonNegInt,
  ranks: z.array(GuildBossRankEntrySchema),
  canClaim: z.boolean(),
  claimed: z.boolean(),
  lastRecordId: z.string().nullable(),
  campaignIds: z.array(z.number().int().positive()),
});
export type GuildBossStateResponse = z.infer<typeof GuildBossStateResponseSchema>;

export const GuildBossChallengeRequestSchema = z
  .object({ campaignId: z.number().int().positive().optional() })
  .default({});
export type GuildBossChallengeRequest = z.infer<typeof GuildBossChallengeRequestSchema>;

export const GuildBossChallengeResponseSchema = z.object({
  campaignId: z.number().int().positive(),
  bossRowId: z.number().int().positive(),
  bossName: z.string(),
  hpBefore: NonNegInt,
  hpAfter: NonNegInt,
  maxHp: NonNegInt,
  damage: NonNegInt,
  killed: z.boolean(),
  remainingChallenges: NonNegInt,
  rewards: z.array(RewardSchema),
  recordId: z.string().min(1),
  report: BattleReportSchema,
});
export type GuildBossChallengeResponse = z.infer<typeof GuildBossChallengeResponseSchema>;

export const GuildBossClaimResponseSchema = z.object({
  campaignId: z.number().int().positive(),
  rewards: z.array(RewardSchema),
  claimedAt: NonNegInt,
});
export type GuildBossClaimResponse = z.infer<typeof GuildBossClaimResponseSchema>;

export const GuildBossRefreshRequestSchema = z.object({}).default({});

export const GuildBossRefreshResponseSchema = GuildBossStateResponseSchema;
export type GuildBossRefreshResponse = z.infer<typeof GuildBossRefreshResponseSchema>;
