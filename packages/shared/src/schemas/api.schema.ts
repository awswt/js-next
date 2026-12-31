/**
 * REST / WebSocket 公共契约（单一数据源）。
 *
 * - 所有 REST 入参在服务端用这里的 Zod Schema 校验；客户端可直接复用同一 Schema 校验响应。
 * - 统一错误体：{ code, message, details? }。
 * - 九宫格只使用 slot = rank * 3 + lane（0..8），不暴露 row/col。
 */
import { z } from 'zod';
import {
  BUILDING_EFFECT_KINDS,
  BUILDING_TYPES,
  CITY_EVENT_STATUSES,
  CITY_EVENT_TYPES,
  REWARD_TYPES,
  STAGE_DIFFICULTIES,
} from '../types/enums.js';
import { RewardSchema, StageEnemySchema } from './tables.schema.js';
import { ComputedStatsSchema } from '../formulas/stats.js';
import { BattleModeSchema, BattleReportSchema } from '../battle/types.js';
import { PvpDraftSchema, PvpMatchResultSchema, PvpRoomViewSchema } from './pvp.schema.js';
import { CampaignConditionResultSchema } from './campaign-condition.schema.js';
import {
  FormationEffectsSchema,
  FormationSetSchema,
  FormationTemplateIdSchema,
} from './formations.schema.js';

/* -------------------------------------------------------------------------- */
/* 错误体与基础约束                                                            */
/* -------------------------------------------------------------------------- */

export const API_ERROR_CODES = [
  'VALIDATION_ERROR',
  'UNAUTHORIZED',
  'FORBIDDEN',
  'NOT_FOUND',
  'CONFLICT',
  'USERNAME_TAKEN',
  'INVALID_CREDENTIALS',
  'INSUFFICIENT_RESOURCES',
  'STAMINA_INSUFFICIENT',
  'BUILDING_UPGRADING',
  'BUILDING_MAX_LEVEL',
  'BUILDING_NOT_FOUND',
  'PREREQUISITE_NOT_MET',
  'FORMATION_INVALID',
  'STAGE_LOCKED',
  'STAGE_NOT_CLEARED',
  'EVENT_EXPIRED',
  'EVENT_ALREADY_CLAIMED',
  'EVENT_NOT_FOUND',
  'HERO_NOT_OWNED',
  'REPLAY_NOT_FOUND',
  'PAYLOAD_TOO_LARGE',
  'UNSUPPORTED_MEDIA_TYPE',
  'RATE_LIMITED',
  'CDK_INVALID',
  'CDK_EXPIRED',
  'CDK_EXHAUSTED',
  'CDK_DISABLED',
  'CDK_ALREADY_REDEEMED',
  'CDK_GUEST_FORBIDDEN',
  'MAIN_HERO_FORM_LOCKED',
  'MAIN_HERO_SKILL_LOCKED',
  'MAIN_HERO_SKILL_INCOMPATIBLE',
  'NO_COMPATIBLE_MAIN_HERO_SKILL',
  'SHOP_ITEM_UNAVAILABLE',
  'SHOP_LIMIT_REACHED',
  'SHOP_REFRESH_LIMIT_REACHED',
  'PAYMENT_CHANNEL_DISABLED',
  'BUYBACK_EXPIRED',
  'BUYBACK_ALREADY_PURCHASED',
  'QUIZ_BONUS_NOT_PENDING',
  'QUIZ_BONUS_VIP_REQUIRED',
  'QUIZ_BONUS_COST_NOT_ENOUGH',
  'QUIZ_BONUS_ALREADY_CLAIMED',
  'ACCOUNT_BANNED',
  'INTERNAL_ERROR',
] as const;
export type ApiErrorCode = (typeof API_ERROR_CODES)[number];

export const ApiErrorSchema = z.object({
  code: z.enum(API_ERROR_CODES),
  message: z.string().min(1),
  details: z.unknown().optional(),
});
export type ApiErrorBody = z.infer<typeof ApiErrorSchema>;

/** 统一错误响应体即 `{ code, message, details? }` 本身，不再外包一层。 */
export const ApiErrorResponseSchema = ApiErrorSchema;

export const IsoDateSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, '日期格式必须为 YYYY-MM-DD');
export const TimestampSchema = z.number().int().nonnegative();
export const SlotSchema = z.number().int().min(0).max(8);
export const HeroIdSchema = z.string().min(1).max(96);
export const BuildingTypeSchema = z.enum(BUILDING_TYPES);
export const RewardListSchema = z.array(RewardSchema);

export const UsernameSchema = z
  .string()
  .min(3, '用户名至少 3 个字符')
  .max(32, '用户名最多 32 个字符')
  .regex(/^[A-Za-z0-9_]+$/, '用户名只能包含字母、数字和下划线');
export const PasswordSchema = z.string().min(6, '密码至少 6 位').max(128, '密码最长 128 位');
export const PlayerNameSchema = z.string().min(1).max(24);

/* -------------------------------------------------------------------------- */
/* 鉴权                                                                         */
/* -------------------------------------------------------------------------- */

export const GuestAuthRequestSchema = z
  .object({
    name: PlayerNameSchema.optional(),
  })
  .strict();
export type GuestAuthRequest = z.infer<typeof GuestAuthRequestSchema>;

export const RegisterRequestSchema = z
  .object({
    username: UsernameSchema,
    password: PasswordSchema,
    name: PlayerNameSchema.optional(),
  })
  .strict();
export type RegisterRequest = z.infer<typeof RegisterRequestSchema>;

export const LoginRequestSchema = z
  .object({
    username: UsernameSchema,
    password: PasswordSchema,
  })
  .strict();
export type LoginRequest = z.infer<typeof LoginRequestSchema>;

export const AuthBindRequestSchema = z
  .object({
    username: UsernameSchema,
    password: PasswordSchema,
    name: PlayerNameSchema.optional(),
  })
  .strict();
export type AuthBindRequest = z.infer<typeof AuthBindRequestSchema>;

export const AuthUserSchema = z.object({
  id: z.string().min(1),
  username: z.string().min(1),
  isGuest: z.boolean(),
});
export type AuthUser = z.infer<typeof AuthUserSchema>;

export const AuthResponseSchema = z.object({
  token: z.string().min(1),
  tokenType: z.literal('Bearer'),
  /** JWT 过期时间（Unix 毫秒） */
  expiresAt: TimestampSchema,
  user: AuthUserSchema,
  playerId: z.string().min(1),
});
export type AuthResponse = z.infer<typeof AuthResponseSchema>;

export const JwtPayloadSchema = z.object({
  sub: z.string().min(1),
  playerId: z.string().min(1),
  /** 游客/注册用户标识（仅作展示，不参与鉴权判断） */
  isGuest: z.boolean(),
  iat: z.number().int().nonnegative(),
  exp: z.number().int().positive(),
  jti: z.string().min(1).optional(),
});
export type JwtPayload = z.infer<typeof JwtPayloadSchema>;

/* -------------------------------------------------------------------------- */
/* 玩家全量快照                                                                */
/* -------------------------------------------------------------------------- */

export const PlayerProfileSchema = z.object({
  id: z.string().min(1),
  userId: z.string().min(1),
  name: z.string().min(1),
  level: z.number().int().min(1),
  exp: z.number().int().min(0),
  vipLevel: z.number().int().min(0),
  vipGrowth: z.number().int().min(0).optional(),
  mainHeroFormId: z.string().min(1).optional(),
  mainHeroActiveSkillId: z.string().min(1).optional(),
  copper: z.number().int().min(0),
  gold: z.number().int().min(0),
  spirit: z.number().int().min(0),
  stamina: z.number().int().min(0),
  maxStamina: z.number().int().min(1),
  friendship: z.number().int().min(0),
  combatPower: z.number().int().min(0),
  lastStaminaAt: TimestampSchema,
  /** 下一点体力恢复时间；满体力时为 null */
  nextStaminaAt: TimestampSchema.nullable(),
  /** 今日是否已签到（按服务端 UTC 自然日） */
  checkedInToday: z.boolean(),
  /** 历史累计签到天数（保留兼容）；断签后展示请以 effectiveStreak 为准 */
  checkinStreak: z.number().int().min(0),
  /** 当前有效的连续签到天数；断签归零。可选以兼容尚未升级的旧服务响应 */
  effectiveStreak: z.number().int().min(0).optional(),
  /** 七日轮中今天对应的权威档位（已签为今日档，未签为今日将发档） */
  nextCheckinDay: z.number().int().min(1).max(7).optional(),
  lastCheckinDate: IsoDateSchema.nullable(),
  mainStageId: z.string().min(1).nullable(),
  createdAt: TimestampSchema,
  updatedAt: TimestampSchema,
});
export type PlayerProfile = z.infer<typeof PlayerProfileSchema>;

export const BuildingEffectSchema = z.object({
  kind: z.enum(BUILDING_EFFECT_KINDS),
  value: z.number(),
});
export type BuildingEffect = z.infer<typeof BuildingEffectSchema>;

export const BuildingStateSchema = z.object({
  id: z.number().int().positive(),
  buildingType: BuildingTypeSchema,
  level: z.number().int().min(1),
  lastCollectedAt: TimestampSchema,
  upgradeFinishAt: TimestampSchema.nullable(),
  /** 当前等级每小时产量（配置表只读副本） */
  productionPerHour: z.record(z.string(), z.number()),
  /** 惰性结算后的待领取产量（封顶 12 小时） */
  pendingProduction: z.record(z.string(), z.number().int().min(0)),
  /** 当前等级生效的建筑效果 */
  effects: z.array(BuildingEffectSchema).default([]),
  isUpgrading: z.boolean(),
  /** 下一级所需铜钱、时间与升级后效果；已满级为 null */
  nextUpgrade: z
    .object({
      level: z.number().int().positive(),
      copperCost: z.number().int().min(0),
      timeSec: z.number().int().min(0),
      effects: z.array(BuildingEffectSchema).default([]),
    })
    .nullable(),
});
export type BuildingState = z.infer<typeof BuildingStateSchema>;

export const HeroStateSchema = z.object({
  id: z.string().min(1),
  templateId: z.string().min(1),
  name: z.string().min(1),
  title: z.string().min(1),
  quality: z.string().min(1),
  faction: z.string().min(1),
  heroClass: z.string().min(1),
  level: z.number().int().min(1),
  star: z.number().int().min(1),
  exp: z.number().int().min(0),
  isMainHero: z.boolean(),
  equipment: z.record(z.string(), z.unknown()),
  amuletId: z.string().min(1).nullable(),
  skillIds: z.array(z.string().min(1)),
  stats: ComputedStatsSchema,
});
export type HeroState = z.infer<typeof HeroStateSchema>;

export const FormationSlotSchema = z.object({
  slot: SlotSchema,
  heroId: HeroIdSchema,
});
export type FormationSlot = z.infer<typeof FormationSlotSchema>;

export const FormationStateSchema = z.array(FormationSlotSchema).max(9);

export const InventoryItemStateSchema = z.object({
  id: z.number().int().positive(),
  itemId: z.string().min(1),
  quantity: z.number().int().min(0),
  enhanceLevel: z.number().int().min(0),
  extraStats: z.record(z.string(), z.unknown()),
});
export type InventoryItemState = z.infer<typeof InventoryItemStateSchema>;

export const CityEventStateSchema = z.object({
  id: z.string().min(1),
  eventType: z.enum(CITY_EVENT_TYPES),
  templateId: z.string().min(1),
  posX: z.number(),
  posZ: z.number(),
  status: z.enum(CITY_EVENT_STATUSES),
  rewards: RewardListSchema,
  enemies: z.array(StageEnemySchema).optional(),
  createdAt: TimestampSchema,
  expiresAt: TimestampSchema,
  finishedAt: TimestampSchema.nullable(),
});
export type CityEventState = z.infer<typeof CityEventStateSchema>;

export const CampaignProgressSchema = z.object({
  stageId: z.string().min(1),
  stars: z.number().int().min(0).max(3),
  clearedAt: TimestampSchema.nullable(),
  dailyAttempts: z.number().int().min(0),
  clears: z.number().int().min(0),
});
export type CampaignProgress = z.infer<typeof CampaignProgressSchema>;

export const TechSpiritStateSchema = z.object({
  techLevels: z.record(z.string(), z.number().int().min(0)),
  starSpiritNodes: z.record(z.string(), z.number().int().min(0)),
});
export type TechSpiritState = z.infer<typeof TechSpiritStateSchema>;

/** Phase 9.6 WP3：玩家新功能解锁庆典与分阶段操作指引状态 */
export const OnboardingStateSchema = z.object({
  /** 已解锁但尚未播放/确认庆典的新功能 key 列表 */
  newlyUnlocked: z.array(z.string()),
  /** 已解锁但尚未点击进入的入口 key 列表（用于 NEW 角标） */
  unseenFeatures: z.array(z.string()),
  /** 已完成或已跳过的指引脚本 ID 列表 */
  completedGuides: z.array(z.string()),
  /** 当前应优先触发的指引脚本 ID（无则为 null） */
  pendingGuideId: z.string().nullable(),
});
export type OnboardingState = z.infer<typeof OnboardingStateSchema>;

export const OnboardingAckRequestSchema = z
  .object({
    /** 确认已播放/关闭某功能的解锁庆典 */
    ackUnlock: z.string().min(1).max(64).optional(),
    /** 标记某新解锁入口已点击查看（消除 NEW 角标） */
    markSeen: z.string().min(1).max(64).optional(),
    /** 标记某指引脚本已完成 */
    completeGuide: z.string().min(1).max(64).optional(),
    /** 标记某指引脚本已跳过 */
    skipGuide: z.string().min(1).max(64).optional(),
  })
  .strict();
export type OnboardingAckRequest = z.infer<typeof OnboardingAckRequestSchema>;

export const OnboardingAckResponseSchema = z.object({
  onboarding: OnboardingStateSchema,
});
export type OnboardingAckResponse = z.infer<typeof OnboardingAckResponseSchema>;

export const PlayerStateResponseSchema = z.object({
  player: PlayerProfileSchema,
  buildings: z.array(BuildingStateSchema),
  heroes: z.array(HeroStateSchema),
  formation: FormationStateSchema,
  /** Phase 9.5 WP4：当前阵型（缺省视为天覆阵，供旧快照兼容） */
  formationTemplateId: FormationTemplateIdSchema.optional(),
  /** Phase 9.5 WP4：洛书等级（原版协议预留字段，当前仅持久化） */
  luoshuLevel: z.number().int().min(0).optional(),
  /** Phase 9.5 WP4：当前阵型生效的战斗加成投影 */
  formationEffects: FormationEffectsSchema.optional(),
  inventory: z.array(InventoryItemStateSchema),
  events: z.array(CityEventStateSchema),
  campaign: z.array(CampaignProgressSchema),
  techSpirit: TechSpiritStateSchema,
  /** Phase 9.6 WP3：玩法渐进解锁与操作指引状态 */
  onboarding: OnboardingStateSchema.optional(),
});
export type PlayerStateResponse = z.infer<typeof PlayerStateResponseSchema>;

/* -------------------------------------------------------------------------- */
/* 签到                                                                         */
/* -------------------------------------------------------------------------- */

export const PlayerCheckinRequestSchema = z.object({}).strict();
export type PlayerCheckinRequest = z.infer<typeof PlayerCheckinRequestSchema>;

export const PlayerCheckinResponseSchema = z.object({
  day: z.number().int().min(1).max(7),
  streak: z.number().int().min(1),
  effectiveStreak: z.number().int().min(1).optional(),
  nextCheckinDay: z.number().int().min(1).max(7).optional(),
  rewards: RewardListSchema,
  playerState: PlayerStateResponseSchema,
});
export type PlayerCheckinResponse = z.infer<typeof PlayerCheckinResponseSchema>;

/* -------------------------------------------------------------------------- */
/* 领地 / 建筑 / 事件                                                          */
/* -------------------------------------------------------------------------- */

export const BuildingUpgradeParamsSchema = z.object({ type: BuildingTypeSchema }).strict();
export type BuildingUpgradeParams = z.infer<typeof BuildingUpgradeParamsSchema>;

export const BuildingUpgradeRequestSchema = z
  .object({
    /** 免费加速：为 true 时立即完成本次升级（仍须支付升级铜钱） */
    accelerate: z.boolean().optional(),
  })
  .strict();
export type BuildingUpgradeRequest = z.infer<typeof BuildingUpgradeRequestSchema>;

export const BuildingUpgradeResponseSchema = z.object({
  building: BuildingStateSchema,
  cost: z.object({
    copper: z.number().int().min(0),
    timeSec: z.number().int().min(0),
    finishAt: TimestampSchema,
  }),
  playerState: PlayerStateResponseSchema,
});
export type BuildingUpgradeResponse = z.infer<typeof BuildingUpgradeResponseSchema>;

export const BuildingCollectRequestSchema = z
  .object({
    /** 省略表示一键领取全部建筑 */
    buildingType: BuildingTypeSchema.optional(),
  })
  .strict();
export type BuildingCollectRequest = z.infer<typeof BuildingCollectRequestSchema>;

export const BuildingCollectItemSchema = z.object({
  buildingType: BuildingTypeSchema,
  resources: z.record(z.string(), z.number().int().min(0)),
  periodStart: TimestampSchema,
  periodEnd: TimestampSchema,
});
export type BuildingCollectItem = z.infer<typeof BuildingCollectItemSchema>;

export const BuildingCollectResponseSchema = z.object({
  collected: z.array(BuildingCollectItemSchema),
  /** 本次领取的资源合计 */
  resources: z.record(z.string(), z.number().int().min(0)),
  playerState: PlayerStateResponseSchema,
});
export type BuildingCollectResponse = z.infer<typeof BuildingCollectResponseSchema>;

export const CityEventInteractParamsSchema = z.object({ eventId: z.string().min(1).max(96) }).strict();
export type CityEventInteractParams = z.infer<typeof CityEventInteractParamsSchema>;

/** 事件交互无需客户端提交任何随机数：战斗 seed 一律由权威服务端生成。 */
export const CityEventInteractRequestSchema = z.object({}).strict();
export type CityEventInteractRequest = z.infer<typeof CityEventInteractRequestSchema>;

export const CityEventInteractResponseSchema = z.object({
  event: CityEventStateSchema,
  rewards: RewardListSchema,
  battleReport: BattleReportSchema.nullable(),
  replayId: z.string().min(1).nullable(),
  playerState: PlayerStateResponseSchema,
});
export type CityEventInteractResponse = z.infer<typeof CityEventInteractResponseSchema>;

/* -------------------------------------------------------------------------- */
/* 布阵                                                                         */
/* -------------------------------------------------------------------------- */

export const FormationUpdateRequestSchema = z
  .object({
    formation: z.array(FormationSlotSchema).min(1, '至少上阵 1 名武将').max(9, '最多上阵 9 名武将'),
    /** 可选：切换阵型（1..8）；缺省时保留当前阵型。 */
    formationTemplateId: FormationTemplateIdSchema.optional(),
  })
  .strict();
export type FormationUpdateRequest = z.infer<typeof FormationUpdateRequestSchema>;

export const FormationUpdateResponseSchema = z.object({
  formation: FormationStateSchema,
  formationTemplateId: FormationTemplateIdSchema,
  formationEffects: FormationEffectsSchema,
  combatPower: z.number().int().min(0),
  playerState: PlayerStateResponseSchema,
});
export type FormationUpdateResponse = z.infer<typeof FormationUpdateResponseSchema>;

export const FormationSetActivateResponseSchema = z.object({
  set: FormationSetSchema,
  formation: FormationStateSchema,
  formationTemplateId: FormationTemplateIdSchema,
  luoshuLevel: z.number().int().min(0),
  combatPower: z.number().int().min(0),
  playerState: PlayerStateResponseSchema,
});
export type FormationSetActivateResponse = z.infer<typeof FormationSetActivateResponseSchema>;

/* -------------------------------------------------------------------------- */
/* 征战                                                                         */
/* -------------------------------------------------------------------------- */

export const ReplayIdSchema = z.string().min(1).max(96);

export const CampaignChallengeRequestSchema = z
  .object({
    stageId: z.string().min(1).max(96),
  })
  .strict();
export type CampaignChallengeRequest = z.infer<typeof CampaignChallengeRequestSchema>;

export const CampaignSweepRequestSchema = z
  .object({
    stageId: z.string().min(1).max(96),
    count: z.number().int().min(1).max(10).optional(),
  })
  .strict();
export type CampaignSweepRequest = z.infer<typeof CampaignSweepRequestSchema>;

export const CampaignResultResponseSchema = z.object({
  battleReport: BattleReportSchema.nullable(),
  replayId: ReplayIdSchema.nullable(),
  rewards: RewardListSchema,
  /** 计入特殊通关条件后的最终评星（0..3）。 */
  awardedStars: z.number().int().min(0).max(3),
  /** 仅特殊条件/首通相关额外奖励；条件未达成时为空数组。 */
  conditionalRewards: RewardListSchema,
  /** 本关绑定的全部特殊通关条件结算结果（无绑定时为空数组）。 */
  conditionResults: z.array(CampaignConditionResultSchema),
  allConditionsMet: z.boolean(),
  playerState: PlayerStateResponseSchema,
});
export type CampaignResultResponse = z.infer<typeof CampaignResultResponseSchema>;

export const CampaignSweepResponseSchema = z.object({
  stageId: z.string().min(1),
  count: z.number().int().min(1),
  rewards: RewardListSchema,
  playerState: PlayerStateResponseSchema,
});
export type CampaignSweepResponse = z.infer<typeof CampaignSweepResponseSchema>;

export const ReplayParamsSchema = z.object({ id: ReplayIdSchema }).strict();
export type ReplayParams = z.infer<typeof ReplayParamsSchema>;

export const ReplayResponseSchema = z.object({
  id: ReplayIdSchema,
  playerId: z.string().min(1),
  opponentId: z.string().min(1).nullable(),
  mode: BattleModeSchema,
  stageId: z.string().min(1).nullable(),
  seed: z.number().int().nonnegative(),
  won: z.boolean(),
  report: BattleReportSchema,
  rewards: RewardListSchema,
  createdAt: TimestampSchema,
});
export type ReplayResponse = z.infer<typeof ReplayResponseSchema>;

/* -------------------------------------------------------------------------- */
/* 奖励（对外统一使用配置表 Reward 结构；服务端内部再映射到玩家资产）             */
/* -------------------------------------------------------------------------- */

export const RewardTypeSchema = z.enum(REWARD_TYPES);

/* -------------------------------------------------------------------------- */
/* 征战关卡目录（只读配置投影，单一数据源为服务端加载的 stages 表）               */
/* -------------------------------------------------------------------------- */

export const CampaignStageEnemySchema = z.object({
  /** 敌方武将模板 ID（heroes 表主键），前端据此映射头像与阵营配色 */
  heroId: z.string().min(1),
  name: z.string().min(1),
  title: z.string().min(1),
  faction: z.string().min(1),
  heroClass: z.string().min(1),
  quality: z.string().min(1),
  level: z.number().int().min(1),
  star: z.number().int().min(1),
  /** 九宫格坐标：slot = rank * 3 + lane（0..8） */
  slot: SlotSchema,
});
export type CampaignStageEnemy = z.infer<typeof CampaignStageEnemySchema>;

export const CampaignStageSchema = z.object({
  stageId: z.string().min(1),
  chapter: z.number().int().min(1),
  chapterName: z.string().min(1),
  index: z.number().int().min(1),
  name: z.string().min(1),
  difficulty: z.enum(STAGE_DIFFICULTIES),
  recommendedPower: z.number().int().min(0),
  staminaCost: z.number().int().min(0),
  description: z.string(),
  unlockAfter: z.string().min(1).nullable(),
  enemies: z.array(CampaignStageEnemySchema).min(1).max(9),
  firstClearRewards: RewardListSchema,
  normalRewards: RewardListSchema,
});
export type CampaignStage = z.infer<typeof CampaignStageSchema>;

export const CampaignChapterSchema = z.object({
  chapter: z.number().int().min(1),
  chapterName: z.string().min(1),
  stages: z.array(CampaignStageSchema).min(1),
});
export type CampaignChapter = z.infer<typeof CampaignChapterSchema>;

export const CampaignStagesResponseSchema = z.object({
  /** 当前服务端配置表来源目录名（seed / extracted） */
  source: z.string().min(1),
  chapters: z.array(CampaignChapterSchema).min(1),
  /** 按 chapter、index 升序展开的全量关卡 */
  stages: z.array(CampaignStageSchema).min(1),
});
export type CampaignStagesResponse = z.infer<typeof CampaignStagesResponseSchema>;

/* -------------------------------------------------------------------------- */
/* WebSocket 协议                                                              */
/* -------------------------------------------------------------------------- */

export const WS_CHANNELS = ['notifications', 'chat', 'arena', 'battle'] as const;
export const WsChannelSchema = z.enum(WS_CHANNELS);
export type WsChannel = z.infer<typeof WsChannelSchema>;

export const WsClientMessageSchema = z.discriminatedUnion('type', [
  z
    .object({
      type: z.literal('ping'),
      clientTime: TimestampSchema.optional(),
    })
    .strict(),
  z
    .object({
      type: z.literal('subscribe'),
      channels: z.array(WsChannelSchema).min(1).max(WS_CHANNELS.length),
    })
    .strict(),
  z
    .object({
      type: z.literal('unsubscribe'),
      channels: z.array(WsChannelSchema).min(1).max(WS_CHANNELS.length),
    })
    .strict(),
  z.object({ type: z.literal('chat:send'), content: z.string().min(1).max(200) }).strict(),
  z.object({ type: z.literal('pvp:queue:join') }).strict(),
  z.object({ type: z.literal('pvp:queue:leave') }).strict(),
  z.object({ type: z.literal('pvp:room:create') }).strict(),
  z.object({ type: z.literal('pvp:room:join'), roomCode: z.string().min(1).max(16) }).strict(),
  z.object({ type: z.literal('pvp:room:leave') }).strict(),
  z.object({ type: z.literal('pvp:formation:set'), formation: PvpDraftSchema }).strict(),
]);
export type WsClientMessage = z.infer<typeof WsClientMessageSchema>;

// ref: PHASE-7-TASK-LIST §四 T7-C1 5. 聊天战报卡片（定义在 api.schema 以避免与 phase5.schema 循环依赖；phase5 处再导出）
export const ChatBattleReportCardSchema = z.object({
  reportId: z.string().min(1),
  shareToken: z.string().min(1),
  title: z.string().min(1),
});
export type ChatBattleReportCard = z.infer<typeof ChatBattleReportCardSchema>;

export const WsServerMessageSchema = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('hello'),
    userId: z.string().min(1),
    playerId: z.string().min(1),
    heartbeatIntervalMs: z.number().int().positive(),
    serverTime: TimestampSchema,
  }),
  z.object({
    type: z.literal('pong'),
    serverTime: TimestampSchema,
    clientTime: TimestampSchema.optional(),
  }),
  z.object({
    type: z.literal('subscribed'),
    channels: z.array(WsChannelSchema),
  }),
  z.object({
    type: z.literal('unsubscribed'),
    channels: z.array(WsChannelSchema),
  }),
  z.object({
    type: z.literal('notification'),
    channel: WsChannelSchema,
    event: z.string().min(1),
    payload: z.unknown(),
    serverTime: TimestampSchema,
  }),
  z.object({
    type: z.literal('error'),
    code: z.string().min(1),
    message: z.string().min(1),
  }),
  z.object({
    type: z.literal('chat:message'),
    message: z.object({
      id: z.number().int().positive(),
      channel: z.literal('world'),
      senderPlayerId: z.string().min(1),
      senderName: z.string().min(1),
      content: z.string().min(1),
      createdAt: TimestampSchema,
      battleReport: ChatBattleReportCardSchema.nullable().optional(),
    }),
  }),
  z.object({
    type: z.literal('pvp:queue:status'),
    status: z.enum(['IDLE', 'QUEUED', 'MATCHED']),
    searchingCount: z.number().int().min(0).optional(),
  }),
  z.object({ type: z.literal('pvp:room:update'), room: PvpRoomViewSchema }),
  z.object({ type: z.literal('pvp:match:result'), result: PvpMatchResultSchema }),
  z.object({ type: z.literal('pvp:error'), code: z.string().min(1), message: z.string().min(1) }),
  z.object({ type: z.literal('pvp:room:closed'), reason: z.string().min(1) }),
]);
export type WsServerMessage = z.infer<typeof WsServerMessageSchema>;

/* -------------------------------------------------------------------------- */
/* Phase 9 WP6: CDK 兑换与仙缘（VIP）只读查询                                    */
/* -------------------------------------------------------------------------- */

export const CdkRedeemRequestSchema = z
  .object({
    code: z
      .string()
      .trim()
      .min(4, '兑换码长度至少 4 位')
      .max(64, '兑换码长度不能超过 64 位')
      .regex(/^[A-Za-z0-9_-]+$/, '兑换码仅支持字母、数字、连字符和下划线'),
    requestId: z.string().trim().min(1).max(64).optional(),
  })
  .strict();
export type CdkRedeemRequest = z.infer<typeof CdkRedeemRequestSchema>;

export const CdkRewardItemSchema = z.object({
  type: RewardTypeSchema,
  label: z.string().min(1),
  amount: z.number().int().positive(),
  itemId: z.string().min(1).optional(),
});
export type CdkRewardItem = z.infer<typeof CdkRewardItemSchema>;

export const CdkRedeemResponseSchema = z.object({
  codeMasked: z.string().min(1),
  rewards: z.array(CdkRewardItemSchema),
  vip: z.object({
    level: z.number().int().min(0),
    growth: z.number().int().min(0),
    nextLevelGrowth: z.number().int().positive().nullable(),
  }),
});
export type CdkRedeemResponse = z.infer<typeof CdkRedeemResponseSchema>;

export const VipBenefitItemSchema = z.object({
  id: z.string().min(1),
  title: z.string().min(1),
  desc: z.string().min(1),
  requiredLevel: z.number().int().min(0),
  active: z.boolean(),
  previewOnly: z.boolean(),
});
export type VipBenefitItem = z.infer<typeof VipBenefitItemSchema>;

export const VipLevelGiftViewSchema = z.object({
  level: z.number().int().positive(),
  rewards: z.array(CdkRewardItemSchema),
  unlocked: z.boolean(),
  claimed: z.boolean(),
});
export type VipLevelGiftView = z.infer<typeof VipLevelGiftViewSchema>;

export const VipDailyGiftViewSchema = z.object({
  level: z.number().int().positive(),
  rewards: z.array(CdkRewardItemSchema),
  claimedToday: z.boolean(),
});
export type VipDailyGiftView = z.infer<typeof VipDailyGiftViewSchema>;

export const VipMeResponseSchema = z.object({
  level: z.number().int().min(0),
  growth: z.number().int().min(0),
  nextLevelGrowth: z.number().int().positive().nullable(),
  progressPct: z.number().int().min(0).max(100),
  benefits: z.array(VipBenefitItemSchema),
  claimedLevelGifts: z.array(z.number().int().positive()).default([]),
  dailyClaimedToday: z.boolean().default(false),
  levelGifts: z.array(VipLevelGiftViewSchema).default([]),
  dailyGift: VipDailyGiftViewSchema.nullable().default(null),
});
export type VipMeResponse = z.infer<typeof VipMeResponseSchema>;

export const VipClaimLevelRequestSchema = z
  .object({
    level: z.number().int().min(1).max(20),
  })
  .strict();
export type VipClaimLevelRequest = z.infer<typeof VipClaimLevelRequestSchema>;

export const VipClaimResponseSchema = z.object({
  kind: z.enum(['LEVEL_GIFT', 'DAILY']),
  level: z.number().int().positive(),
  rewards: z.array(CdkRewardItemSchema),
  vip: VipMeResponseSchema,
});
export type VipClaimResponse = z.infer<typeof VipClaimResponseSchema>;

/* -------------------------------------------------------------------------- */
/* Phase 9 WP7: 主角流派 / 形态与唯一主动战技切换                                */
/* -------------------------------------------------------------------------- */

export const MainHeroUnlockSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('initial') }),
  z.object({
    kind: z.literal('star-tech'),
    level: z.number().int().positive(),
    requirePractice: z.number().int().nonnegative(),
  }),
]);

export const MainHeroFormViewSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  category: z.enum(['hero-form', 'starter']),
  heroClass: z.string().min(1),
  summary: z.string(),
  normalSkillId: z.string().min(1),
  normalSkillName: z.string().min(1),
  defaultGiftSkillId: z.string().min(1),
  starDomainId: z.number().int().nonnegative(),
  owned: z.boolean(),
  unlock: MainHeroUnlockSchema,
  compatibleSkillIds: z.array(z.string().min(1)),
  /** R3-C 形态解锁进度（0..1）与 75% 预览门槛是否达成。 */
  unlockProgress: z.number().min(0).max(1).optional(),
  previewUnlocked: z.boolean().optional(),
  requiredLevel: z.number().int().nonnegative().optional(),
  requiredPractice: z.number().int().nonnegative().optional(),
});
export type MainHeroFormView = z.infer<typeof MainHeroFormViewSchema>;

export const MainHeroSkillViewSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  limitedArmyDomain: z.number().int().nonnegative(),
  description: z.string(),
  range: z.string().min(1),
  damageType: z.string().min(1),
  multiplier: z.number().nonnegative(),
  owned: z.boolean(),
});
export type MainHeroSkillView = z.infer<typeof MainHeroSkillViewSchema>;

export const MainHeroFormsResponseSchema = z.object({
  currentFormId: z.string().min(1),
  currentActiveSkillId: z.string().min(1),
  progression: z.object({
    playerLevel: z.number().int().min(1),
    practice: z.number().int().nonnegative().optional(),
    starTechLevel: z.number().int().nonnegative().optional(),
    starTechValue: z.number().int().nonnegative().optional(),
    starTechEligibleCount: z.number().int().nonnegative().optional(),
    starTechNextName: z.string().nullable().optional(),
    starTechNextRequirePractice: z.number().int().nullable().optional(),
    talentPagePreviewThreshold: z.number().min(0).max(1).optional(),
  }),
  forms: z.array(MainHeroFormViewSchema),
  skills: z.array(MainHeroSkillViewSchema),
});
export type MainHeroFormsResponse = z.infer<typeof MainHeroFormsResponseSchema>;

export const MainHeroSwitchRequestSchema = z
  .object({
    formId: z.string().trim().min(1).max(32).optional(),
    activeSkillId: z.string().trim().min(1).max(32).optional(),
  })
  .strict()
  .refine((data) => data.formId !== undefined || data.activeSkillId !== undefined, {
    message: '请至少指定目标形态或主动战技',
  });
export type MainHeroSwitchRequest = z.infer<typeof MainHeroSwitchRequestSchema>;

export const MainHeroSwitchResponseSchema = z.object({
  formId: z.string().min(1),
  activeSkillId: z.string().min(1),
  normalSkillId: z.string().min(1),
  normalSkillName: z.string().min(1),
  activeSkillName: z.string().min(1),
  changed: z.boolean(),
});
export type MainHeroSwitchResponse = z.infer<typeof MainHeroSwitchResponseSchema>;

/* -------------------------------------------------------------------------- */
/* Phase 9 WP7 (P1-b): 主角四形态独立天赋升星系统                                */
/* -------------------------------------------------------------------------- */

export const MainHeroTalentCostSchema = z.object({
  practice: z.number().int().nonnegative(),
  divineSoul: z.number().int().nonnegative(),
});
export type MainHeroTalentCostView = z.infer<typeof MainHeroTalentCostSchema>;

export const MainHeroTalentBonusSchema = z.object({
  hpPct: z.number().nonnegative(),
  atkPct: z.number().nonnegative(),
  defPct: z.number().nonnegative(),
  spdFlat: z.number().int().nonnegative(),
  critRateBonus: z.number().nonnegative(),
  /** Wave R5：星阶 army_stars 与星灵科技 spec_* 的平战属性（可缺省）。 */
  hpFlat: z.number().nonnegative().optional(),
  atkFlat: z.number().nonnegative().optional(),
  defFlat: z.number().nonnegative().optional(),
  dmgBonus: z.number().nonnegative().optional(),
  dmgReduction: z.number().nonnegative().optional(),
  critDamageBonus: z.number().nonnegative().optional(),
});
export type MainHeroTalentBonusView = z.infer<typeof MainHeroTalentBonusSchema>;

export const MainHeroTalentFormPageSchema = z.object({
  formId: z.string().min(1),
  name: z.string().min(1),
  heroClass: z.string().min(1),
  owned: z.boolean(),
  stars: z.number().int().min(0).max(190),
  maxStars: z.number().int().positive(),
  tier: z.number().int().min(0).max(19),
  starInTier: z.number().int().min(0).max(9),
  nextCost: MainHeroTalentCostSchema.nullable(),
  nextReqLevel: z.number().int().positive().nullable().optional(),
  bonuses: MainHeroTalentBonusSchema,
  /** R3-C：形态解锁进度（0..1）、75% 预览门槛是否达成、解锁条件。 */
  unlockProgress: z.number().min(0).max(1).optional(),
  previewUnlocked: z.boolean().optional(),
  requiredLevel: z.number().int().nonnegative().optional(),
  requiredPractice: z.number().int().nonnegative().optional(),
});
export type MainHeroTalentFormPage = z.infer<typeof MainHeroTalentFormPageSchema>;

export const MainHeroTalentsResponseSchema = z.object({
  currencies: z.object({
    practice: z.number().int().nonnegative(),
    divineSoul: z.number().int().nonnegative(),
  }),
  pages: z.array(MainHeroTalentFormPageSchema),
  totalBonuses: MainHeroTalentBonusSchema,
});
export type MainHeroTalentsResponse = z.infer<typeof MainHeroTalentsResponseSchema>;

export const MainHeroTalentUpgradeRequestSchema = z
  .object({
    formId: z.string().trim().min(1).max(32),
  })
  .strict();
export type MainHeroTalentUpgradeRequest = z.infer<typeof MainHeroTalentUpgradeRequestSchema>;

export const MainHeroTalentUpgradeResponseSchema = z.object({
  formId: z.string().min(1),
  stars: z.number().int().min(1).max(190),
  tier: z.number().int().min(0).max(19),
  starInTier: z.number().int().min(0).max(9),
  cost: MainHeroTalentCostSchema,
  currencies: z.object({
    practice: z.number().int().nonnegative(),
    divineSoul: z.number().int().nonnegative(),
  }),
  page: MainHeroTalentFormPageSchema,
  totalBonuses: MainHeroTalentBonusSchema,
});
export type MainHeroTalentUpgradeResponse = z.infer<typeof MainHeroTalentUpgradeResponseSchema>;
