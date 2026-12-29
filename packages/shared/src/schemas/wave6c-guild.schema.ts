/**
 * Wave 6C · T6C-4 / T6C-6 / T6C-7 共享契约：
 * - 同盟任务配置表（data/tables/seed/guild-tasks.json）
 * - 许愿树配置（wave6c-guild-tree.json）与请求/响应
 * - 同盟抽奖配置（wave6c-guild-lottery.json）与请求/响应
 *
 * 所有奖励条目复用 RewardSchema；数值全部来自配置表，不在代码里硬编码。
 */
import { z } from 'zod';
import { PlayerStateResponseSchema } from './api.schema.js';
import { RewardSchema } from './tables.schema.js';

/* -------------------------------------------------------------------------- */
/* T6C-4 同盟任务表                                                            */
/* -------------------------------------------------------------------------- */

/**
 * 进度指标键：
 * - donations_today：玩家今日同盟捐献次数（p9_wp13_guild_members.donations_today）
 * - max_tech_level：同盟科技最高等级（p9_wp13_guild_techs.level）
 * - nation_wins：玩家本赛季国战胜场（p9_wp13_nation_participants.wins）
 * - guild_lottery_draws：玩家今日在同盟的抽奖次数（guild_lottery_draws.draws，按 date_key 当日过滤）
 * - guild_tree_water：玩家今日许愿树浇水次数（guild_tree_participants.water_times，按 date_key 当日过滤）
 * - guild_boss_hits：玩家在同盟 Boss 战的命中次数（guild_boss_records.created_at 计数；
 *   resetPeriod=DAILY 时统计 UTC 当日区间 [dayStart, dayStart+24h)，WEEKLY 统计所在 UTC ISO 周区间，NONE 统计全历史）
 *
 * ref: docs/plans/WAVE-6-PRODUCT-DECISIONS.md D4（guild-tasks 字段 id/title/description/metric/target/rewards/resetPeriod）
 * ref: docs/plans/WAVE-6-SCHEMA-CONTRACT.md（date_key 一律 UTC YYYY-MM-DD）
 */
export const GuildTaskMetricSchema = z.enum([
  'donations_today',
  'max_tech_level',
  'nation_wins',
  'guild_lottery_draws',
  'guild_tree_water',
  'guild_boss_hits',
]);
export type GuildTaskMetric = z.infer<typeof GuildTaskMetricSchema>;

/**
 * 任务领取周期：
 * - DAILY：按 UTC 日轮换（claim key 前缀 YYYY-MM-DD）
 * - WEEKLY：按 ISO 周轮换（claim key 前缀 YYYY-Www）
 * - NONE：终身一次（claim key 前缀 ALL）
 */
export const GuildTaskResetPeriodSchema = z.enum(['DAILY', 'WEEKLY', 'NONE']);
export type GuildTaskResetPeriod = z.infer<typeof GuildTaskResetPeriodSchema>;

export const GuildTaskDefSchema = z.object({
  id: z
    .string()
    .trim()
    .min(1)
    .max(64)
    .regex(/^[A-Za-z0-9_:-]+$/, '任务 id 仅允许字母、数字、下划线、冒号与连字符'),
  title: z.string().trim().min(1).max(60),
  description: z.string().trim().min(1).max(200),
  metric: GuildTaskMetricSchema,
  target: z.number().int().min(1).max(1_000_000),
  rewards: z.array(RewardSchema).min(1).max(8),
  /** 领取周期；缺省 DAILY 以保持改造前 4 条任务的每日轮换行为。 */
  resetPeriod: GuildTaskResetPeriodSchema.default('DAILY'),
});
export type GuildTaskDef = z.infer<typeof GuildTaskDefSchema>;

export const GuildTasksFileSchema = z
  .array(GuildTaskDefSchema)
  .min(1)
  .max(50)
  .superRefine((rows, ctx) => {
    const seen = new Set<string>();
    rows.forEach((row, index) => {
      if (seen.has(row.id)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: `guild-tasks 存在重复任务 id: ${row.id}`,
          path: [index, 'id'],
        });
      }
      seen.add(row.id);
    });
  });
export type GuildTasksFile = z.infer<typeof GuildTasksFileSchema>;

/* -------------------------------------------------------------------------- */
/* T6C-6 许愿树配置                                                            */
/* -------------------------------------------------------------------------- */

export const Wave6cGuildTreeLevelSchema = z.object({
  level: z.number().int().min(1).max(99),
  requiredGrowth: z.number().int().min(0),
});
export type Wave6cGuildTreeLevel = z.infer<typeof Wave6cGuildTreeLevelSchema>;

export const Wave6cGuildTreeBossSchema = z.object({
  campaignId: z.number().int().min(1),
  bossId: z.number().int().min(1),
  hp: z.number().int().min(1),
  durationMs: z.number().int().min(1),
  /** Boss 击破奖励（展示与 Boss 战结算读取） */
  rewards: z.array(RewardSchema).min(1).max(8),
});

export const Wave6cGuildTreePackSchema = z
  .object({
    version: z.literal(1),
    levels: z.array(Wave6cGuildTreeLevelSchema).min(1).max(99),
    recovery: z.object({
      /** 每日重置的 UTC 小时（0-23），同时决定日期键切分点 */
      dailyResetUtcHour: z.number().int().min(0).max(23),
      /** 跨日时是否把等级与成长值重置回初始 */
      resetGrowth: z.boolean(),
    }),
    water: z.object({
      /** 每位玩家每日计次/发奖的浇水次数上限（超出只提示不发奖） */
      dailyLimitPerPlayer: z.number().int().min(1).max(10),
      cost: z.array(RewardSchema).min(1).max(4),
      growth: z.number().int().min(1),
      reward: z.array(RewardSchema).min(1).max(8),
    }),
    invite: z.object({
      maxParticipants: z.number().int().min(1).max(64),
      /** 邀请成功时发给邀请者的奖励 */
      reward: z.array(RewardSchema).min(1).max(8),
    }),
    join: z.object({
      /** 被邀请人加入成功时发给自己的奖励 */
      reward: z.array(RewardSchema).min(1).max(8),
    }),
    summon: z.object({
      cost: z.array(RewardSchema).min(1).max(4),
      cooldownMs: z.number().int().min(0),
      minLevel: z.number().int().min(1),
      minParticipants: z.number().int().min(1).max(64),
      /** 召唤成功时发给召唤者的奖励 */
      reward: z.array(RewardSchema).min(1).max(8),
    }),
    boss: Wave6cGuildTreeBossSchema,
  })
  .superRefine((pack, ctx) => {
    const levels = pack.levels.map((entry) => entry.level);
    for (let index = 0; index < levels.length; index += 1) {
      if (index > 0 && levels[index] !== levels[index - 1]! + 1) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'levels 必须从 1 起连续递增' });
        break;
      }
      if (index === 0 && levels[index] !== 1) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'levels 必须从 1 开始' });
        break;
      }
    }
    for (let index = 1; index < pack.levels.length; index += 1) {
      if (pack.levels[index]!.requiredGrowth <= pack.levels[index - 1]!.requiredGrowth) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'requiredGrowth 必须严格递增' });
        break;
      }
    }
    if (pack.levels[0] && pack.levels[0].requiredGrowth !== 0) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: '1 级 requiredGrowth 必须为 0' });
    }
    if (pack.summon.minLevel > pack.levels.length) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'summon.minLevel 超出最大等级' });
    }
    if (pack.summon.minParticipants > pack.invite.maxParticipants) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'summon.minParticipants 超出参与者上限' });
    }
  });
export type Wave6cGuildTreePack = z.infer<typeof Wave6cGuildTreePackSchema>;

/* -------------------------------------------------------------------------- */
/* T6C-7 同盟抽奖配置                                                           */
/* -------------------------------------------------------------------------- */

/** 原版 guild_lotterys 行字段原样导出：id, level, idtreasure_type, param1, ratio, message, quality */
export const Wave6cGuildLotteryRowSchema = z.object({
  id: z.number().int().min(1),
  level: z.number().int().min(1).max(99),
  idtreasure_type: z.number().int().min(1),
  param1: z.number().int().min(0),
  ratio: z.number().int().min(1),
  message: z.boolean(),
  quality: z.number().int().min(1).max(10),
});
export type Wave6cGuildLotteryRow = z.infer<typeof Wave6cGuildLotteryRowSchema>;

export const Wave6cGuildLotteryMetaSchema = z.object({
  /** 单次抽奖消耗的个人同盟贡献（原版 GuildUI_3.cs lottery_cost = 400） */
  costPerDraw: z.number().int().min(1),
  /** 每日抽奖次数上限（原版每日重置为 5 次） */
  dailyLimit: z.number().int().min(1).max(100),
  /** 单抽抽数 */
  singleDrawCount: z.number().int().min(1).max(10),
  /** 连抽抽数 */
  multiDrawCount: z.number().int().min(1).max(10),
});
export type Wave6cGuildLotteryMeta = z.infer<typeof Wave6cGuildLotteryMetaSchema>;

export const Wave6cGuildLotteryPackSchema = z.object({
  version: z.literal(1),
  meta: Wave6cGuildLotteryMetaSchema,
  rows: z.array(Wave6cGuildLotteryRowSchema).min(1).max(500),
});
export type Wave6cGuildLotteryPack = z.infer<typeof Wave6cGuildLotteryPackSchema>;

export const Wave6cGuildLotteryRewardViewSchema = z.object({
  rowId: z.number().int(),
  level: z.number().int(),
  treasureType: z.number().int(),
  param1: z.number().int(),
  quality: z.number().int(),
  message: z.boolean(),
  ratio: z.number().int(),
  reward: RewardSchema,
});
export type Wave6cGuildLotteryRewardView = z.infer<typeof Wave6cGuildLotteryRewardViewSchema>;

/* -------------------------------------------------------------------------- */
/* T6C-6 许愿树视图与接口                                                       */
/* -------------------------------------------------------------------------- */

export const Wave6cGuildTreeParticipantSchema = z.object({
  playerId: z.string(),
  playerName: z.string(),
  waterTimes: z.number().int().min(0),
  summonTimes: z.number().int().min(0),
  updatedAt: z.number().int().min(0),
});
export type Wave6cGuildTreeParticipant = z.infer<typeof Wave6cGuildTreeParticipantSchema>;

export const Wave6cGuildTreeBossViewSchema = z.object({
  campaignId: z.number().int().min(1),
  bossId: z.number().int().min(1),
  hp: z.number().int().min(0),
  maxHp: z.number().int().min(1),
  validUntil: z.number().int().min(0),
  active: z.boolean(),
  rewards: z.array(RewardSchema),
});
export type Wave6cGuildTreeBossView = z.infer<typeof Wave6cGuildTreeBossViewSchema>;

export const Wave6cGuildTreeSummonViewSchema = z.object({
  cost: z.array(RewardSchema),
  cooldownMs: z.number().int().min(0),
  minLevel: z.number().int().min(1),
  minParticipants: z.number().int().min(1),
  cooldownRemainingMs: z.number().int().min(0),
  /** null 表示当前可召唤；否则为阻塞原因码 */
  blockedReason: z.enum([
    'NOT_PARTICIPANT',
    'LEVEL_TOO_LOW',
    'NOT_ENOUGH_PARTICIPANTS',
    'COOLDOWN',
  ]).nullable(),
  canSummon: z.boolean(),
});

export const Wave6cGuildTreeStateResponseSchema = z.object({
  guildId: z.string(),
  guildName: z.string(),
  dateKey: z.string(),
  level: z.number().int().min(1),
  maxLevel: z.number().int().min(1),
  growth: z.number().int().min(0),
  growthToNext: z.number().int().min(0).nullable(),
  participantLimit: z.number().int().min(1),
  participants: z.array(Wave6cGuildTreeParticipantSchema),
  hasJoined: z.boolean(),
  myInvitePending: z.boolean(),
  water: z.object({
    dailyLimitPerPlayer: z.number().int().min(1),
    cost: z.array(RewardSchema),
    growth: z.number().int().min(1),
    reward: z.array(RewardSchema),
    wateredToday: z.boolean(),
  }),
  inviteReward: z.array(RewardSchema),
  joinReward: z.array(RewardSchema),
  summon: Wave6cGuildTreeSummonViewSchema,
  boss: Wave6cGuildTreeBossViewSchema.nullable(),
});
export type Wave6cGuildTreeStateResponse = z.infer<typeof Wave6cGuildTreeStateResponseSchema>;

export const Wave6cGuildTreeWaterResponseSchema = z.object({
  state: Wave6cGuildTreeStateResponseSchema,
  /** 本次是否计次并发奖（重复浇水为 false） */
  rewarded: z.boolean(),
  duplicate: z.boolean(),
  growthGained: z.number().int().min(0),
  levelUp: z.boolean(),
  rewards: z.array(RewardSchema),
  message: z.string(),
  playerState: PlayerStateResponseSchema.nullable(),
});
export type Wave6cGuildTreeWaterResponse = z.infer<typeof Wave6cGuildTreeWaterResponseSchema>;

export const Wave6cGuildTreeInviteRequestSchema = z.object({
  playerId: z.string().trim().min(1).max(64),
});
export type Wave6cGuildTreeInviteRequest = z.infer<typeof Wave6cGuildTreeInviteRequestSchema>;

export const Wave6cGuildTreeNoticeRequestSchema = z.object({
  message: z.string().trim().min(1).max(120),
});
export type Wave6cGuildTreeNoticeRequest = z.infer<typeof Wave6cGuildTreeNoticeRequestSchema>;

export const Wave6cGuildTreeInviteResponseSchema = z.object({
  state: Wave6cGuildTreeStateResponseSchema,
  inviteeId: z.string(),
  rewards: z.array(RewardSchema),
  playerState: PlayerStateResponseSchema.nullable(),
});
export type Wave6cGuildTreeInviteResponse = z.infer<typeof Wave6cGuildTreeInviteResponseSchema>;

export const Wave6cGuildTreeJoinResponseSchema = z.object({
  state: Wave6cGuildTreeStateResponseSchema,
  rewards: z.array(RewardSchema),
  playerState: PlayerStateResponseSchema.nullable(),
});
export type Wave6cGuildTreeJoinResponse = z.infer<typeof Wave6cGuildTreeJoinResponseSchema>;

export const Wave6cGuildTreeSummonResponseSchema = z.object({
  state: Wave6cGuildTreeStateResponseSchema,
  rewards: z.array(RewardSchema),
  boss: Wave6cGuildTreeBossViewSchema,
  playerState: PlayerStateResponseSchema.nullable(),
});
export type Wave6cGuildTreeSummonResponse = z.infer<typeof Wave6cGuildTreeSummonResponseSchema>;

export const Wave6cGuildTreeNoticeResponseSchema = z.object({
  state: Wave6cGuildTreeStateResponseSchema,
  noticeId: z.string(),
});
export type Wave6cGuildTreeNoticeResponse = z.infer<typeof Wave6cGuildTreeNoticeResponseSchema>;

/* -------------------------------------------------------------------------- */
/* T6C-7 抽奖视图与接口                                                         */
/* -------------------------------------------------------------------------- */

export const Wave6cGuildLotteryResultSchema = z.object({
  rowId: z.number().int(),
  level: z.number().int(),
  treasureType: z.number().int(),
  param1: z.number().int(),
  quality: z.number().int(),
  message: z.boolean(),
  reward: RewardSchema,
});
export type Wave6cGuildLotteryResult = z.infer<typeof Wave6cGuildLotteryResultSchema>;

export const Wave6cGuildLotteryHistoryItemSchema = z.object({
  id: z.string(),
  playerId: z.string(),
  playerName: z.string(),
  createdAt: z.number().int().min(0),
  results: z.array(Wave6cGuildLotteryResultSchema),
});
export type Wave6cGuildLotteryHistoryItem = z.infer<typeof Wave6cGuildLotteryHistoryItemSchema>;

export const Wave6cGuildLotteryStateResponseSchema = z.object({
  guildId: z.string(),
  guildName: z.string(),
  guildLevel: z.number().int().min(1),
  /** 当前同盟等级对应的奖池行（含奖励预览） */
  pool: z.array(Wave6cGuildLotteryRewardViewSchema),
  costPerDraw: z.number().int().min(1),
  dailyLimit: z.number().int().min(1),
  dailyUsed: z.number().int().min(0),
  dailyRemaining: z.number().int().min(0),
  singleDrawCount: z.number().int().min(1),
  multiDrawCount: z.number().int().min(1),
  singleCost: z.number().int().min(1),
  multiCost: z.number().int().min(1),
  contribution: z.number().int().min(0),
  weekKey: z.string(),
  weekDraws: z.number().int().min(0),
  recent: z.array(Wave6cGuildLotteryHistoryItemSchema),
});
export type Wave6cGuildLotteryStateResponse = z.infer<typeof Wave6cGuildLotteryStateResponseSchema>;

export const Wave6cGuildLotteryDrawRequestSchema = z.object({
  /** 抽数：仅允许 singleDrawCount 或 multiDrawCount（缺省 singleDrawCount） */
  times: z.number().int().min(1).max(10).optional(),
});
export type Wave6cGuildLotteryDrawRequest = z.infer<typeof Wave6cGuildLotteryDrawRequestSchema>;

export const Wave6cGuildLotteryDrawResponseSchema = z.object({
  results: z.array(Wave6cGuildLotteryResultSchema),
  rewards: z.array(RewardSchema),
  contributionSpent: z.number().int().min(0),
  contributionAfter: z.number().int().min(0),
  dailyUsed: z.number().int().min(0),
  dailyLimit: z.number().int().min(1),
  dailyRemaining: z.number().int().min(0),
  weekKey: z.string(),
  weekDraws: z.number().int().min(0),
  noticesWritten: z.number().int().min(0),
  playerState: PlayerStateResponseSchema.nullable(),
});
export type Wave6cGuildLotteryDrawResponse = z.infer<typeof Wave6cGuildLotteryDrawResponseSchema>;
