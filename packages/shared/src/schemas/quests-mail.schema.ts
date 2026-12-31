/**
 * WP5 / WP6 shared contracts: original quest/activity/title tables, server views
 * and mailbox request/response schemas.
 */
import { z } from 'zod';
import { RewardSchema } from './tables.schema.js';
import { PlayerStateResponseSchema, TimestampSchema } from './api.schema.js';

const IdSchema = z.string().min(1).max(96);
const PositiveInt = z.number().int().positive();
const NonNegInt = z.number().int().min(0);
const OptionalInt = z.number().int().optional();
const OptionalText = z.string().optional();

/* -------------------------------------------------------------------------- */
/* Seed tables (raw original field names preserved)                           */
/* -------------------------------------------------------------------------- */

export const QuestTypeRowSchema = z.object({
  id: PositiveInt,
  name: z.string().min(1),
});
export type QuestTypeRow = z.infer<typeof QuestTypeRowSchema>;

export const QuestTableRowSchema = z.object({
  id: PositiveInt,
  idquest_type: PositiveInt,
  refresh_type: PositiveInt,
  condition_type: PositiveInt,
  condition_param0: OptionalInt,
  condition_param1: OptionalInt,
  condition_param2: OptionalInt,
  desc_condition: OptionalText,
  desc_mission: OptionalText,
  desc_detail: OptionalText,
  desc_pic: OptionalText,
  name: z.string(),
  req_param1: OptionalInt,
  req_param2: OptionalInt,
  req_type: OptionalInt,
  version: OptionalInt,
});
export type QuestTableRow = z.infer<typeof QuestTableRowSchema>;

export const QuestRewardRowSchema = z.object({
  id: PositiveInt,
  idquest: PositiveInt,
  reward_type: PositiveInt,
  param0: OptionalInt,
  param1: OptionalInt,
});
export type QuestRewardRow = z.infer<typeof QuestRewardRowSchema>;

export const QuestConditionTypeRowSchema = z.object({
  id: PositiveInt,
  name: z.string().min(1),
  auto_condition: z.boolean().optional(),
  param0_name: OptionalText,
  param0_type: OptionalText,
  param1_name: OptionalText,
  param1_type: OptionalText,
  param2_name: OptionalText,
  param2_type: OptionalText,
  condition_param_name: OptionalText,
  condition_param_type: OptionalText,
});
export type QuestConditionTypeRow = z.infer<typeof QuestConditionTypeRowSchema>;

export const QuestRefreshTypeRowSchema = z.object({
  id: PositiveInt,
  idquest_refresh_type: PositiveInt,
  name: z.string().min(1),
  refresh_time_type: z.string().min(1),
  refresh_hour: OptionalInt,
  refresh_wday: OptionalText,
  refresh_mday: OptionalInt,
  refresh_condition: z.boolean().optional(),
});
export type QuestRefreshTypeRow = z.infer<typeof QuestRefreshTypeRowSchema>;

export const QuestRequireTypeRowSchema = z.object({
  id: PositiveInt,
  name: z.string().min(1),
  param1_desc: OptionalText,
  param2_desc: OptionalText,
});
export type QuestRequireTypeRow = z.infer<typeof QuestRequireTypeRowSchema>;

export const NewbieQuestRowSchema = z.object({
  idnewbie_quest: PositiveInt,
  newbie_quest_type: PositiveInt,
  param0: OptionalInt,
  param1: OptionalInt,
  exp: OptionalInt,
  money: OptionalInt,
  name: z.string().min(1),
  desc: z.string(),
});
export type NewbieQuestRow = z.infer<typeof NewbieQuestRowSchema>;

export const NewbieQuestTypeRowSchema = z.object({
  idnewbie_quest_type: PositiveInt,
  name: z.string().min(1),
  desc: z.string(),
});
export type NewbieQuestTypeRow = z.infer<typeof NewbieQuestTypeRowSchema>;

export const ActivityRowSchema = z.object({
  id: PositiveInt,
  idreward: PositiveInt,
  id_uibutton: PositiveInt,
  active: z.boolean().optional(),
  cond_param: PositiveInt,
  name: z.string().min(1),
  desc: z.string(),
  note: z.string(),
});
export type ActivityRow = z.infer<typeof ActivityRowSchema>;

export const ActivityQuestTemplateRowSchema = z.object({
  id: PositiveInt,
  questday_index: PositiveInt,
  need_clear_times: PositiveInt,
  award_type: PositiveInt,
  award_param: PositiveInt,
  tips: z.string(),
  desc: OptionalInt,
});
export type ActivityQuestTemplateRow = z.infer<typeof ActivityQuestTemplateRowSchema>;

export const ActivityRankRowSchema = z.object({
  id: PositiveInt,
  req: PositiveInt,
  desc: z.string(),
});
export type ActivityRankRow = z.infer<typeof ActivityRankRowSchema>;

export const ActivityRewardRowSchema = z.object({
  id: PositiveInt,
  name: z.string().min(1),
  active: z.boolean(),
});
export type ActivityRewardRow = z.infer<typeof ActivityRewardRowSchema>;

export const ActivityRewardRateRowSchema = z.object({
  id: PositiveInt,
  rate: PositiveInt,
});
export type ActivityRewardRateRow = z.infer<typeof ActivityRewardRateRowSchema>;

export const ActivityTreasureRowSchema = z.object({
  id: PositiveInt,
  idactivity_reward: PositiveInt,
  treasure_type: PositiveInt,
  base_num: PositiveInt,
});
export type ActivityTreasureRow = z.infer<typeof ActivityTreasureRowSchema>;

export const AchievementTableRowSchema = z.object({
  idachievement: PositiveInt,
  name: z.string().min(1),
  desc: z.string(),
  color: PositiveInt,
  param0: OptionalInt,
  time_limit: PositiveInt,
});
export type AchievementTableRow = z.infer<typeof AchievementTableRowSchema>;

export const QuestsParityFileSchema = z
  .object({
    schemaVersion: z.literal(1),
    source: z.string().min(1),
    counts: z.object({
      quests: z.literal(159),
      questTypes: z.literal(8),
      questRewards: z.literal(166),
      questConditionTypes: z.literal(63),
      questRefreshTypes: z.literal(12),
      questRequireTypes: z.literal(3),
      newbieQuests: z.literal(22),
      newbieQuestTypes: z.literal(12),
      activitys: z.literal(24),
      activityQuestTemplates: z.literal(21),
      activityRanks: z.literal(4),
      activityRewards: z.literal(6),
      activityRewardRates: z.literal(110),
      activityTreasures: z.literal(6),
      achievements: z.literal(14),
    }),
    quests: z.array(QuestTableRowSchema).length(159),
    questTypes: z.array(QuestTypeRowSchema).length(8),
    questRewards: z.array(QuestRewardRowSchema).length(166),
    questConditionTypes: z.array(QuestConditionTypeRowSchema).length(63),
    questRefreshTypes: z.array(QuestRefreshTypeRowSchema).length(12),
    questRequireTypes: z.array(QuestRequireTypeRowSchema).length(3),
    newbieQuests: z.array(NewbieQuestRowSchema).length(22),
    newbieQuestTypes: z.array(NewbieQuestTypeRowSchema).length(12),
    activitys: z.array(ActivityRowSchema).length(24),
    activityQuestTemplates: z.array(ActivityQuestTemplateRowSchema).length(21),
    activityRanks: z.array(ActivityRankRowSchema).length(4),
    activityRewards: z.array(ActivityRewardRowSchema).length(6),
    activityRewardRates: z.array(ActivityRewardRateRowSchema).length(110),
    activityTreasures: z.array(ActivityTreasureRowSchema).length(6),
    achievements: z.array(AchievementTableRowSchema).length(14),
  })
  .strict();
export type QuestsParityFile = z.infer<typeof QuestsParityFileSchema>;

/* -------------------------------------------------------------------------- */
/* Quest API                                                                  */
/* -------------------------------------------------------------------------- */

export const QuestStatusSchema = z.enum(['LOCKED', 'ACTIVE', 'COMPLETE', 'CLAIMED']);
export type QuestStatus = z.infer<typeof QuestStatusSchema>;

export const QuestViewSchema = z.object({
  id: IdSchema,
  questTypeId: PositiveInt,
  questTypeName: z.string().min(1),
  refreshTypeId: PositiveInt,
  periodKey: z.string().min(1),
  name: z.string().min(1),
  description: z.string(),
  conditionTypeId: PositiveInt,
  conditionTypeName: z.string().min(1),
  progress: NonNegInt,
  target: PositiveInt,
  status: QuestStatusSchema,
  claimable: z.boolean(),
  claimed: z.boolean(),
  claimedAt: TimestampSchema.nullable(),
  rewards: z.array(RewardSchema),
});
export type QuestView = z.infer<typeof QuestViewSchema>;

export const QuestsResponseSchema = z.object({
  serverTime: TimestampSchema,
  dateKey: z.string().min(1),
  weekKey: z.string().min(1),
  emergencyWindowKey: z.string().min(1),
  emergencyWindowEndsAt: TimestampSchema,
  quests: z.array(QuestViewSchema),
  claimableCount: NonNegInt,
});
export type QuestsResponse = z.infer<typeof QuestsResponseSchema>;

export const QuestClaimResponseSchema = z.object({
  quest: QuestViewSchema,
  rewards: z.array(RewardSchema),
  playerState: PlayerStateResponseSchema,
});
export type QuestClaimResponse = z.infer<typeof QuestClaimResponseSchema>;

export const QuestIdParamsSchema = z.object({ id: z.string().min(1).max(32) });
export type QuestIdParams = z.infer<typeof QuestIdParamsSchema>;

/* -------------------------------------------------------------------------- */
/* Activity API                                                               */
/* -------------------------------------------------------------------------- */

export const ActivityTaskViewSchema = z.object({
  id: IdSchema,
  name: z.string().min(1),
  description: z.string(),
  note: z.string(),
  uiButtonId: PositiveInt,
  rewardTrackId: PositiveInt,
  rewardTrackName: z.string().min(1),
  pointsPerAction: PositiveInt,
  dailyCount: NonNegInt,
  weeklyCount: NonNegInt,
  dailyPoints: NonNegInt,
});
export type ActivityTaskView = z.infer<typeof ActivityTaskViewSchema>;

export const ActivityRewardTrackViewSchema = z.object({
  id: IdSchema,
  name: z.string().min(1),
  score: NonNegInt,
  levelRate: PositiveInt,
  claimed: z.boolean(),
  claimable: z.boolean(),
  rewards: z.array(RewardSchema),
});
export type ActivityRewardTrackView = z.infer<typeof ActivityRewardTrackViewSchema>;

export const ActivityChestViewSchema = z.object({
  id: IdSchema,
  requiredScore: PositiveInt,
  description: z.string(),
  claimed: z.boolean(),
  claimable: z.boolean(),
  rewards: z.array(RewardSchema),
});
export type ActivityChestView = z.infer<typeof ActivityChestViewSchema>;

export const ActivityQuestTemplateViewSchema = z.object({
  id: IdSchema,
  dayIndex: PositiveInt,
  needClearTimes: PositiveInt,
  tips: z.string(),
  rewardType: PositiveInt,
  awardParam: PositiveInt,
  rewards: z.array(RewardSchema),
});
export type ActivityQuestTemplateView = z.infer<typeof ActivityQuestTemplateViewSchema>;

export const ActivityQuestItemViewSchema = z.object({
  id: PositiveInt,
  dayIndex: z.union([z.literal(1), z.literal(2), z.literal(3)]),
  needClearTimes: PositiveInt,
  /** 生效目标值（如送花 99 朵的原表 need_clear_times=1 会被服务端折算为 99），前端只读展示。 */
  target: PositiveInt,
  progress: NonNegInt,
  tips: z.string(),
  descText: z.string(),
  reward: RewardSchema,
  /** 是否为本批全清奖励项（id 19/20/21），前端据此展示全清说明。 */
  batchBonus: z.boolean(),
  finished: z.boolean(),
  claimed: z.boolean(),
  claimable: z.boolean(),
});
export type ActivityQuestItemView = z.infer<typeof ActivityQuestItemViewSchema>;

export const ActivityQuestBatchViewSchema = z.object({
  dayIndex: z.union([z.literal(1), z.literal(2), z.literal(3)]),
  deadlineAt: TimestampSchema,
  remainingSeconds: NonNegInt,
  settledCount: NonNegInt,
  requiredCount: NonNegInt,
  claimableSettleId: PositiveInt.nullable(),
});
export type ActivityQuestBatchView = z.infer<typeof ActivityQuestBatchViewSchema>;

export const ActivityQuestsViewSchema = z.object({
  dayIndex: z.union([z.literal(1), z.literal(2), z.literal(3)]),
  periodKey: z.string().min(1),
  batches: z.array(ActivityQuestBatchViewSchema),
  items: z.array(ActivityQuestItemViewSchema),
});
export type ActivityQuestsView = z.infer<typeof ActivityQuestsViewSchema>;

export const ActivityResponseSchema = z.object({
  serverTime: TimestampSchema,
  dateKey: z.string().min(1),
  weekKey: z.string().min(1),
  playerLevel: PositiveInt,
  levelRate: PositiveInt,
  score: NonNegInt,
  maxScore: NonNegInt,
  tasks: z.array(ActivityTaskViewSchema),
  rewardTracks: z.array(ActivityRewardTrackViewSchema),
  chests: z.array(ActivityChestViewSchema),
  questTemplates: z.array(ActivityQuestTemplateViewSchema),
  activityQuests: ActivityQuestsViewSchema.optional(),
  claimableCount: NonNegInt,
});
export type ActivityResponse = z.infer<typeof ActivityResponseSchema>;

export const ActivityClaimParamsSchema = z.object({
  id: z.coerce.number().int().positive(),
});
export type ActivityClaimParams = z.infer<typeof ActivityClaimParamsSchema>;

export const ActivityClaimResponseSchema = z.object({
  activity: ActivityResponseSchema,
  rewards: z.array(RewardSchema),
  playerState: PlayerStateResponseSchema,
});
export type ActivityClaimResponse = z.infer<typeof ActivityClaimResponseSchema>;

export const ActivityQuestClaimParamsSchema = z.object({
  id: z.coerce.number().int().min(1).max(21),
});
export type ActivityQuestClaimParams = z.infer<typeof ActivityQuestClaimParamsSchema>;

export const ActivityQuestClaimResponseSchema = z.object({
  operate: z.literal('OK'),
  templateId: PositiveInt,
  claimedId: PositiveInt,
  rewards: z.array(RewardSchema),
  activityQuests: ActivityQuestsViewSchema,
  playerState: PlayerStateResponseSchema,
});
export type ActivityQuestClaimResponse = z.infer<typeof ActivityQuestClaimResponseSchema>;

export const ActivityChestParamsSchema = z.object({
  rankId: z.coerce.number().int().positive(),
});
export type ActivityChestParams = z.infer<typeof ActivityChestParamsSchema>;

/* -------------------------------------------------------------------------- */
/* Newbie quests                                                              */
/* -------------------------------------------------------------------------- */

export const NewbieQuestViewSchema = z.object({
  id: IdSchema,
  typeId: PositiveInt,
  typeName: z.string().min(1),
  name: z.string().min(1),
  description: z.string(),
  progress: NonNegInt,
  target: PositiveInt,
  claimable: z.boolean(),
  claimed: z.boolean(),
  claimedAt: TimestampSchema.nullable(),
  rewards: z.array(RewardSchema),
});
export type NewbieQuestView = z.infer<typeof NewbieQuestViewSchema>;

export const NewbieQuestsResponseSchema = z.object({
  serverTime: TimestampSchema,
  quests: z.array(NewbieQuestViewSchema),
  claimableCount: NonNegInt,
});
export type NewbieQuestsResponse = z.infer<typeof NewbieQuestsResponseSchema>;

export const NewbieQuestClaimRequestSchema = z
  .object({
    questId: z.union([z.string().min(1).max(32), z.number().int().positive()]).optional(),
  })
  .strict();
export type NewbieQuestClaimRequest = z.infer<typeof NewbieQuestClaimRequestSchema>;

export const NewbieQuestClaimResponseSchema = z.object({
  quest: NewbieQuestViewSchema,
  rewards: z.array(RewardSchema),
  playerState: PlayerStateResponseSchema,
});
export type NewbieQuestClaimResponse = z.infer<typeof NewbieQuestClaimResponseSchema>;

/* -------------------------------------------------------------------------- */
/* Titles                                                                     */
/* -------------------------------------------------------------------------- */

export const TitleViewSchema = z.object({
  id: IdSchema,
  name: z.string().min(1),
  description: z.string(),
  color: PositiveInt,
  timeLimitSec: PositiveInt,
  requirement: z.string().min(1),
  requiredArenaRank: z.number().int().positive().nullable(),
  currentArenaRank: z.number().int().positive().nullable(),
  claimable: z.boolean(),
  claimed: z.boolean(),
  expired: z.boolean(),
  equipped: z.boolean(),
  claimedAt: TimestampSchema.nullable(),
  expiresAt: TimestampSchema.nullable(),
});
export type TitleView = z.infer<typeof TitleViewSchema>;

export const TitlesResponseSchema = z.object({
  titles: z.array(TitleViewSchema),
  equippedTitleId: IdSchema.nullable(),
  equippedTitleName: z.string().min(1).nullable(),
});
export type TitlesResponse = z.infer<typeof TitlesResponseSchema>;

export const TitleClaimResponseSchema = z.object({
  title: TitleViewSchema,
  titles: TitlesResponseSchema,
});
export type TitleClaimResponse = z.infer<typeof TitleClaimResponseSchema>;

export const TitleIdParamsSchema = z.object({ id: z.coerce.number().int().positive() });
export type TitleIdParams = z.infer<typeof TitleIdParamsSchema>;

/* -------------------------------------------------------------------------- */
/* Mail API                                                                   */
/* -------------------------------------------------------------------------- */

export const MailCategorySchema = z.string().min(1).max(32);
export type MailCategory = z.infer<typeof MailCategorySchema>;

export const MailViewSchema = z.object({
  id: IdSchema,
  senderType: z.enum(['SYSTEM', 'PLAYER']),
  senderName: z.string().min(1),
  category: MailCategorySchema,
  title: z.string().min(1),
  body: z.string(),
  attachments: z.array(RewardSchema),
  isRead: z.boolean(),
  isClaimed: z.boolean(),
  createdAt: TimestampSchema,
  expiresAt: TimestampSchema.nullable(),
  claimedAt: TimestampSchema.nullable(),
});
export type MailView = z.infer<typeof MailViewSchema>;

export const MailListQuerySchema = z.object({
  category: MailCategorySchema.optional(),
  page: z.coerce.number().int().min(1).max(10_000).optional().default(1),
  pageSize: z.coerce.number().int().min(1).max(100).optional().default(30),
});
export type MailListQuery = z.infer<typeof MailListQuerySchema>;

export const MailListResponseSchema = z.object({
  serverTime: TimestampSchema,
  unreadCount: NonNegInt,
  page: PositiveInt,
  pageSize: PositiveInt,
  total: NonNegInt,
  mails: z.array(MailViewSchema),
});
export type MailListResponse = z.infer<typeof MailListResponseSchema>;

export const MailActionResponseSchema = z.object({
  mail: MailViewSchema,
  unreadCount: NonNegInt,
});
export type MailActionResponse = z.infer<typeof MailActionResponseSchema>;

export const MailClaimResponseSchema = z.object({
  mail: MailViewSchema,
  rewards: z.array(RewardSchema),
  unreadCount: NonNegInt,
  playerState: PlayerStateResponseSchema,
});
export type MailClaimResponse = z.infer<typeof MailClaimResponseSchema>;

export const MailClaimAllResponseSchema = z.object({
  mails: z.array(MailViewSchema),
  claimedCount: NonNegInt,
  rewards: z.array(RewardSchema),
  unreadCount: NonNegInt,
  playerState: PlayerStateResponseSchema,
});
export type MailClaimAllResponse = z.infer<typeof MailClaimAllResponseSchema>;

export const MailClearReadResponseSchema = z.object({
  deletedCount: NonNegInt,
  unreadCount: NonNegInt,
});
export type MailClearReadResponse = z.infer<typeof MailClearReadResponseSchema>;

export const MailIdParamsSchema = z.object({ id: IdSchema });
export type MailIdParams = z.infer<typeof MailIdParamsSchema>;

export const MailSendRequestSchema = z
  .object({
    recipientPlayerId: IdSchema,
    title: z.string().trim().min(1).max(80),
    body: z.string().max(2000).default(''),
    category: MailCategorySchema.default('SYSTEM'),
    attachments: z.array(RewardSchema).max(20).default([]),
    expiresAt: TimestampSchema.nullable().optional(),
    idempotencyKey: z.string().trim().min(1).max(120).optional(),
  })
  .strict();
export type MailSendRequest = z.infer<typeof MailSendRequestSchema>;
