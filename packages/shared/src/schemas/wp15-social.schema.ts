/**
 * Phase 9.5 WP15 · 协议-only 多人对抗、雕像膜拜与战力可视化契约。
 *
 * 本文件同时定义：
 * - `data/tables/seed/wp15-pvp-social.json` 的提取结果结构（启动/读取时校验）；
 * - REST 请求/响应 Zod Schema（前后端共用，客户端禁止自行复算战力/档位）。
 */
import { z } from 'zod';
import { BattleModeSchema, BattleReportSchema, BattleSideSchema } from '../battle/types.js';
import {
  FormationSlotSchema,
  PlayerStateResponseSchema,
  RewardListSchema,
  SlotSchema,
  TimestampSchema,
} from './api.schema.js';

const Id = z.string().min(1).max(96);
const NonNegInt = z.number().int().min(0);
const PosInt = z.number().int().positive();
const UnitRatio = z.number().min(0).max(1);
const Uint32 = z.number().int().min(0).max(0xffffffff);

/* -------------------------------------------------------------------------- */
/* 常量                                                                         */
/* -------------------------------------------------------------------------- */

export const WP15_SOCIAL_TABS = ['duel', 'preset', 'statues', 'power', 'reports', 'settings'] as const;
export type Wp15SocialTab = (typeof WP15_SOCIAL_TABS)[number];

export const DUEL_PERMISSIONS = [
  'CLOSED',
  'FRIENDS_ONLY',
  'FRIENDS_AND_GUILD',
  'EVERYONE',
] as const;
export type DuelPermission = (typeof DUEL_PERMISSIONS)[number];

export const DUEL_PERMISSION_LABELS: Readonly<Record<DuelPermission, string>> = Object.freeze({
  CLOSED: '关闭切磋',
  FRIENDS_ONLY: '仅好友',
  FRIENDS_AND_GUILD: '好友与同盟',
  EVERYONE: '所有人',
});

export const DUEL_PERMISSION_DESCRIPTIONS: Readonly<Record<DuelPermission, string>> = Object.freeze({
  CLOSED: '不接受任何切磋邀请，同时也不能主动发起切磋。',
  FRIENDS_ONLY: '只有双方互为好友时才可发起邀请。',
  FRIENDS_AND_GUILD: '好友或同盟成员可以发起邀请。',
  EVERYONE: '除屏蔽名单外，所有玩家都可以发起邀请。',
});

export const SOCIAL_RELATION_KINDS = ['FRIEND', 'GUILD', 'BLOCK'] as const;
export type SocialRelationKind = (typeof SOCIAL_RELATION_KINDS)[number];

export const DUEL_FIRST_MOVER_PREFERENCES = ['INVITER', 'INVITEE', 'RANDOM'] as const;
export type DuelFirstMoverPreference = (typeof DUEL_FIRST_MOVER_PREFERENCES)[number];

export const FRIEND_DUEL_STATUSES = [
  'PENDING',
  'ACCEPTED',
  'DECLINED',
  'CANCELLED',
  'EXPIRED',
  'FINISHED',
] as const;
export type FriendDuelStatus = (typeof FRIEND_DUEL_STATUSES)[number];

export const FRIEND_DUEL_ACTIONS = [
  'accept',
  'decline',
  'cancel',
  'confirm',
  'repost',
  'expire',
] as const;
export type FriendDuelAction = (typeof FRIEND_DUEL_ACTIONS)[number];

export const PRESET_DUEL_STATUSES = [
  'OPEN',
  'SELECTING',
  'POSITIONING',
  'FINISHED',
  'CANCELLED',
  'EXPIRED',
] as const;
export type PresetDuelStatus = (typeof PRESET_DUEL_STATUSES)[number];

export const WORSHIP_MODES = ['GLOBAL', 'SERVER_GLORY', 'SOLITARY'] as const;
export type WorshipMode = (typeof WORSHIP_MODES)[number];

export const COMBAT_POWER_RANKS = ['S', 'A', 'B', 'C'] as const;
export type CombatPowerRank = (typeof COMBAT_POWER_RANKS)[number];

export const REPORT_SCOPES = ['all', 'mine', 'favorites', 'public'] as const;
export type ReportScope = (typeof REPORT_SCOPES)[number];

export const REPORT_VISIBILITIES = ['PRIVATE', 'PUBLIC'] as const;
export type ReportVisibility = (typeof REPORT_VISIBILITIES)[number];

export const WP15_DAILY_RESET_HOUR = 5;
export const WP15_WORSHIP_DAILY_LIMIT = 30;
export const WP15_WORSHIP_STATUE_CAP = 30;
export const WP15_PRESET_POOL_SIZE = 81;
export const WP15_PRESET_PICK_COUNT = 3;
export const WP15_PRESET_LEVEL = 60;
export const WP15_PRESET_STAR = 6;
export const WP15_DUEL_STAGE_ID = 'wp15_duel';
export const WP15_PRESET_DUEL_STAGE_ID = 'wp15_preset_duel';
export const WP15_SHARE_DEFAULT_TTL_SEC = 7 * 24 * 60 * 60;
export const WP15_SHARE_MAX_TTL_SEC = 30 * 24 * 60 * 60;
export const WP15_COMBAT_POWER_FORMULA_VERSION = 'wp15.v1';
export const WP15_STATUE_REWARD_TREASURE_TYPES: Readonly<Record<number, 'GOLD'>> = Object.freeze({
  61: 'GOLD',
});

/* -------------------------------------------------------------------------- */
/* 提取表结构（data/tables/seed/wp15-pvp-social.json）                           */
/* -------------------------------------------------------------------------- */

export const Wp15HeroStatueBonusSchema = z
  .object({
    id: PosInt,
    buildingId: PosInt,
    treasureType: PosInt,
    param1: PosInt,
  })
  .strict();
export type Wp15HeroStatueBonus = z.infer<typeof Wp15HeroStatueBonusSchema>;

export const Wp15IconTemplateSchema = z
  .object({
    id: Id,
    icon: PosInt,
    name: z.string().min(1).max(64),
    desc: z.string().max(200),
    defaultOwned: z.boolean(),
  })
  .strict();
export type Wp15IconTemplate = z.infer<typeof Wp15IconTemplateSchema>;

export const Wp15PresetDuelGeneralSchema = z
  .object({
    id: PosInt,
    name: z.string().min(1).max(64),
    armyId: PosInt,
    armyTemplateId: NonNegInt,
    generalTemplateId: PosInt.nullable(),
    generalName: z.string().min(1).max(64).nullable(),
    armyName: z.string().min(1).max(96).nullable(),
    armyTemplateName: z.string().min(1).max(64).nullable(),
    category: NonNegInt,
    level: PosInt,
    star: PosInt,
    soldier: NonNegInt,
    attack: NonNegInt,
    defence: NonNegInt,
    spell: NonNegInt,
    strength: NonNegInt,
    leadership: NonNegInt,
    power: NonNegInt,
    activeSkillId: Id.nullable(),
  })
  .strict();
export type Wp15PresetDuelGeneral = z.infer<typeof Wp15PresetDuelGeneralSchema>;

export const Wp15CombatPowerThresholdsSchema = z
  .object({
    b: UnitRatio,
    a: UnitRatio,
    s: UnitRatio,
  })
  .strict()
  .superRefine((value, ctx) => {
    if (value.b > value.a || value.a > value.s) {
      ctx.addIssue({
        code: 'custom',
        message: '档位阈值必须满足 b <= a <= s',
      });
    }
  });
export type Wp15CombatPowerThresholds = z.infer<typeof Wp15CombatPowerThresholdsSchema>;

export const Wp15ValueCategorySchema = z
  .object({
    id: PosInt,
    key: Id,
    label: z.string().min(1).max(32),
    unlock: z.string().max(200),
    valueColumn: Id,
    rankKey: Id,
    thresholds: Wp15CombatPowerThresholdsSchema,
  })
  .strict();
export type Wp15ValueCategory = z.infer<typeof Wp15ValueCategorySchema>;

export const Wp15BattleValueRowSchema = z
  .object({
    id: PosInt,
    equipValue: NonNegInt,
    artifactValue: NonNegInt,
    amuletValue: NonNegInt,
    startechValue: NonNegInt,
    spiritValue: NonNegInt,
    generalValue: NonNegInt,
    armystarValue: NonNegInt,
    divinestarValue: NonNegInt,
    battleValue: PosInt,
  })
  .strict();
export type Wp15BattleValueRow = z.infer<typeof Wp15BattleValueRowSchema>;

export const Wp15SocialSeedSchema = z
  .object({
    schemaVersion: z.literal(1),
    meta: z
      .object({
  sourceFile: z.literal('js-origin/extracted/tables/device'),
        sourceSha256: z.string().regex(/^[0-9a-f]{64}$/),
        tableCounts: z.object({
          hero_statue_bonuss: NonNegInt,
          icon_templates: NonNegInt,
          preset_duel_generals: NonNegInt,
          battle_value_categorys: NonNegInt,
          battle_value_ranks: NonNegInt,
          battle_values: NonNegInt,
        }),
      })
      .strict(),
    heroStatueBonuses: z.array(Wp15HeroStatueBonusSchema),
    iconTemplates: z.array(Wp15IconTemplateSchema),
    presetDuelGenerals: z.array(Wp15PresetDuelGeneralSchema),
    valueCategories: z.array(Wp15ValueCategorySchema),
    battleValues: z.array(Wp15BattleValueRowSchema),
  })
  .strict()
  .superRefine((seed, ctx) => {
    const checks: Array<[keyof typeof seed.meta.tableCounts, number]> = [
      ['hero_statue_bonuss', seed.heroStatueBonuses.length],
      ['icon_templates', seed.iconTemplates.length],
      ['preset_duel_generals', seed.presetDuelGenerals.length],
      ['battle_value_categorys', seed.valueCategories.length],
      ['battle_values', seed.battleValues.length],
    ];
    for (const [tableName, actual] of checks) {
      if (seed.meta.tableCounts[tableName] !== actual) {
        ctx.addIssue({
          code: 'custom',
          path: ['meta', 'tableCounts', tableName],
          message: `meta.tableCounts.${tableName}=${seed.meta.tableCounts[tableName]} 与实际行数 ${actual} 不一致`,
        });
      }
    }

    const uniqueChecks: Array<[string, Array<string | number>]> = [
      ['heroStatueBonuses', seed.heroStatueBonuses.map((row) => row.id)],
      ['iconTemplates', seed.iconTemplates.map((row) => row.id)],
      ['presetDuelGenerals', seed.presetDuelGenerals.map((row) => row.id)],
      ['valueCategories', seed.valueCategories.map((row) => row.id)],
      ['battleValues', seed.battleValues.map((row) => row.id)],
    ];
    for (const [field, ids] of uniqueChecks) {
      if (new Set(ids).size !== ids.length) {
        ctx.addIssue({
          code: 'custom',
          path: [field],
          message: `${field} 存在重复主键`,
        });
      }
    }
  });
export type Wp15SocialSeed = z.infer<typeof Wp15SocialSeedSchema>;

/* -------------------------------------------------------------------------- */
/* 通用玩家摘要 / 设置 / 关系                                                    */
/* -------------------------------------------------------------------------- */

export const Wp15PlayerSummarySchema = z
  .object({
    id: Id,
    name: z.string().min(1).max(64),
    level: PosInt,
    combatPower: NonNegInt,
  })
  .strict();
export type Wp15PlayerSummary = z.infer<typeof Wp15PlayerSummarySchema>;

export const DuelPermissionOptionSchema = z
  .object({
    value: z.enum(DUEL_PERMISSIONS),
    label: z.string().min(1),
    description: z.string().min(1),
  })
  .strict();

export const DuelPermissionResponseSchema = z
  .object({
    permission: z.enum(DUEL_PERMISSIONS),
    options: z.array(DuelPermissionOptionSchema),
    updatedAt: TimestampSchema,
  })
  .strict();
export type DuelPermissionResponse = z.infer<typeof DuelPermissionResponseSchema>;

export const DuelPermissionUpdateRequestSchema = z
  .object({
    permission: z.enum(DUEL_PERMISSIONS),
  })
  .strict();
export type DuelPermissionUpdateRequest = z.infer<typeof DuelPermissionUpdateRequestSchema>;

export const SocialRelationUpdateRequestSchema = z
  .object({
    targetPlayerId: Id,
    relation: z.enum(SOCIAL_RELATION_KINDS),
    active: z.boolean().default(true),
  })
  .strict();
export type SocialRelationUpdateRequest = z.infer<typeof SocialRelationUpdateRequestSchema>;

export const SocialRelationsResponseSchema = z
  .object({
    friends: z.array(Wp15PlayerSummarySchema),
    guilds: z.array(Wp15PlayerSummarySchema),
    blocked: z.array(Wp15PlayerSummarySchema),
    updatedAt: TimestampSchema,
  })
  .strict();
export type SocialRelationsResponse = z.infer<typeof SocialRelationsResponseSchema>;

export const SocialDirectoryQuerySchema = z
  .object({
    query: z.string().trim().max(32).optional(),
  })
  .strict();

export const SocialDirectoryResponseSchema = z
  .object({
    players: z.array(Wp15PlayerSummarySchema),
  })
  .strict();
export type SocialDirectoryResponse = z.infer<typeof SocialDirectoryResponseSchema>;

export const IconOptionSchema = z
  .object({
    id: Id,
    icon: PosInt,
    name: z.string().min(1),
    desc: z.string(),
    owned: z.boolean(),
    active: z.boolean(),
  })
  .strict();
export type IconOption = z.infer<typeof IconOptionSchema>;

export const IconsResponseSchema = z
  .object({
    currentIconId: Id,
    icons: z.array(IconOptionSchema),
  })
  .strict();
export type IconsResponse = z.infer<typeof IconsResponseSchema>;

export const SetIconRequestSchema = z
  .object({
    iconId: z.union([Id, PosInt]),
  })
  .strict();
export type SetIconRequest = z.input<typeof SetIconRequestSchema>;

/* -------------------------------------------------------------------------- */
/* 好友实时切磋                                                                 */
/* -------------------------------------------------------------------------- */

export const DuelInviteRequestSchema = z
  .object({
    targetPlayerId: Id,
    formation: z.array(FormationSlotSchema).min(1).max(9),
    firstMover: z.enum(DUEL_FIRST_MOVER_PREFERENCES).default('RANDOM'),
    expiresInSec: z.number().int().min(15).max(300).optional(),
    requestId: z.string().trim().min(1).max(96).optional(),
  })
  .strict();
export type DuelInviteRequest = z.input<typeof DuelInviteRequestSchema>;

export const DuelAcceptRequestSchema = z
  .object({
    formation: z.array(FormationSlotSchema).min(1).max(9).optional(),
    requestId: z.string().trim().min(1).max(96).optional(),
  })
  .strict();
export type DuelAcceptRequest = z.input<typeof DuelAcceptRequestSchema>;

export const DuelReplyRequestSchema = z
  .object({
    decision: z.enum(['ACCEPT', 'DECLINE', 'CONFIRM']),
    formation: z.array(FormationSlotSchema).min(1).max(9).optional(),
    firstMover: z.enum(DUEL_FIRST_MOVER_PREFERENCES).optional(),
    requestId: z.string().trim().min(1).max(96).optional(),
  })
  .strict();
export type DuelReplyRequest = z.input<typeof DuelReplyRequestSchema>;

export const DuelSimpleActionRequestSchema = z
  .object({
    requestId: z.string().trim().min(1).max(96).optional(),
  })
  .strict();
export type DuelSimpleActionRequest = z.input<typeof DuelSimpleActionRequestSchema>;

export const FriendDuelViewSchema = z
  .object({
    id: Id,
    status: z.enum(FRIEND_DUEL_STATUSES),
    challenger: Wp15PlayerSummarySchema,
    target: Wp15PlayerSummarySchema,
    myRole: z.enum(['CHALLENGER', 'TARGET']),
    myFormation: z.array(FormationSlotSchema),
    opponentFormation: z.array(FormationSlotSchema).nullable(),
    firstMoverPreference: z.enum(DUEL_FIRST_MOVER_PREFERENCES),
    firstMover: BattleSideSchema.nullable(),
    seed: Uint32.nullable(),
    winnerSide: BattleSideSchema.nullable(),
    wonForMe: z.boolean().nullable(),
    rewards: RewardListSchema,
    repostCount: NonNegInt,
    expiresAt: TimestampSchema,
    createdAt: TimestampSchema,
    updatedAt: TimestampSchema,
    acceptedAt: TimestampSchema.nullable(),
    finishedAt: TimestampSchema.nullable(),
    replayId: Id.nullable(),
    battleReport: BattleReportSchema.nullable(),
  })
  .strict();
export type FriendDuelView = z.infer<typeof FriendDuelViewSchema>;

export const DuelListResponseSchema = z
  .object({
    duels: z.array(FriendDuelViewSchema),
    serverTime: TimestampSchema,
  })
  .strict();
export type DuelListResponse = z.infer<typeof DuelListResponseSchema>;

export const DuelMutationResponseSchema = z
  .object({
    duel: FriendDuelViewSchema,
    battleReport: BattleReportSchema.nullable(),
    replayId: Id.nullable(),
    rewards: RewardListSchema,
  })
  .strict();
export type DuelMutationResponse = z.infer<typeof DuelMutationResponseSchema>;

/* -------------------------------------------------------------------------- */
/* 预设对决                                                                     */
/* -------------------------------------------------------------------------- */

export const PresetGeneralViewSchema = z
  .object({
    id: PosInt,
    name: z.string().min(1).max(64),
    armyId: PosInt,
    armyTemplateId: NonNegInt,
    generalTemplateId: PosInt.nullable(),
    heroTemplateId: Id,
    level: PosInt,
    star: PosInt,
    power: NonNegInt,
    activeSkillId: Id.nullable(),
    role: z.string().min(1).max(64),
  })
  .strict();
export type PresetGeneralView = z.infer<typeof PresetGeneralViewSchema>;

export const PresetFormationSlotSchema = z
  .object({
    slot: SlotSchema,
    presetId: PosInt,
  })
  .strict();
export type PresetFormationSlot = z.infer<typeof PresetFormationSlotSchema>;

export const PresetMatchViewSchema = z
  .object({
    id: Id,
    inviteCode: z.string().min(4).max(12),
    status: z.enum(PRESET_DUEL_STATUSES),
    host: Wp15PlayerSummarySchema,
    guest: Wp15PlayerSummarySchema.nullable(),
    myRole: z.enum(['HOST', 'GUEST']),
    hostPresetIds: z.array(PosInt).max(WP15_PRESET_PICK_COUNT),
    guestPresetIds: z.array(PosInt).max(WP15_PRESET_PICK_COUNT),
    hostFormation: z.array(PresetFormationSlotSchema).max(9),
    guestFormation: z.array(PresetFormationSlotSchema).max(9),
    hostDice: z.number().int().min(1).max(6).nullable(),
    guestDice: z.number().int().min(1).max(6).nullable(),
    firstMover: BattleSideSchema.nullable(),
    seed: Uint32.nullable(),
    winnerSide: BattleSideSchema.nullable(),
    wonForMe: z.boolean().nullable(),
    rewards: RewardListSchema,
    replayId: Id.nullable(),
    battleReport: BattleReportSchema.nullable(),
    expiresAt: TimestampSchema,
    createdAt: TimestampSchema,
    updatedAt: TimestampSchema,
    finishedAt: TimestampSchema.nullable(),
  })
  .strict();
export type PresetMatchView = z.infer<typeof PresetMatchViewSchema>;

export const PresetDuelListResponseSchema = z
  .object({
    pool: z.array(PresetGeneralViewSchema).min(1),
    poolSize: PosInt,
    matches: z.array(PresetMatchViewSchema),
    activeMatch: PresetMatchViewSchema.nullable(),
    serverTime: TimestampSchema,
  })
  .strict();
export type PresetDuelListResponse = z.infer<typeof PresetDuelListResponseSchema>;

export const PresetDuelRegisterRequestSchema = z
  .object({
    inviteCode: z
      .string()
      .trim()
      .toUpperCase()
      .regex(/^[A-Z0-9]{4,12}$/, '邀请码仅支持 4~12 位大写字母或数字')
      .optional(),
    requestId: z.string().trim().min(1).max(96).optional(),
  })
  .strict();
export type PresetDuelRegisterRequest = z.input<typeof PresetDuelRegisterRequestSchema>;

export const PresetDuelSelectRequestSchema = z
  .object({
    presetIds: z
      .array(PosInt)
      .length(WP15_PRESET_PICK_COUNT)
      .refine((ids) => new Set(ids).size === ids.length, '选将不得重复'),
    requestId: z.string().trim().min(1).max(96).optional(),
  })
  .strict();
export type PresetDuelSelectRequest = z.input<typeof PresetDuelSelectRequestSchema>;

export const PresetDuelFormationRequestSchema = z
  .object({
    formation: z
      .array(PresetFormationSlotSchema)
      .length(WP15_PRESET_PICK_COUNT)
      .refine((slots) => new Set(slots.map((item) => item.slot)).size === slots.length, '阵位不得重复')
      .refine((slots) => new Set(slots.map((item) => item.presetId)).size === slots.length, '同一预设武将不得重复上阵'),
    requestId: z.string().trim().min(1).max(96).optional(),
  })
  .strict();
export type PresetDuelFormationRequest = z.input<typeof PresetDuelFormationRequestSchema>;

export const PresetDuelSimpleActionRequestSchema = z
  .object({
    requestId: z.string().trim().min(1).max(96).optional(),
  })
  .strict();
export type PresetDuelSimpleActionRequest = z.input<typeof PresetDuelSimpleActionRequestSchema>;

export const PresetDuelMutationResponseSchema = z
  .object({
    match: PresetMatchViewSchema,
    battleReport: BattleReportSchema.nullable(),
    replayId: Id.nullable(),
    rewards: RewardListSchema,
  })
  .strict();
export type PresetDuelMutationResponse = z.infer<typeof PresetDuelMutationResponseSchema>;

/* -------------------------------------------------------------------------- */
/* 英雄雕像膜拜                                                                 */
/* -------------------------------------------------------------------------- */

export const HeroStatueViewSchema = z
  .object({
    id: Id,
    buildingId: PosInt,
    mode: z.enum(WORSHIP_MODES),
    modeLabel: z.string().min(1),
    grade: z.string().min(1),
    name: z.string().min(1),
    description: z.string().min(1),
    rewards: RewardListSchema,
    todayGlobalCount: NonNegInt,
    remainingGlobal: NonNegInt,
    remainingForPlayer: NonNegInt,
    archived: z.boolean(),
    available: z.boolean(),
  })
  .strict();
export type HeroStatueView = z.infer<typeof HeroStatueViewSchema>;

export const HeroStatueModeViewSchema = z
  .object({
    mode: z.enum(WORSHIP_MODES),
    label: z.string().min(1),
    description: z.string().min(1),
    statueIds: z.array(Id).min(1),
    available: z.boolean(),
  })
  .strict();

export const HeroStatuesResponseSchema = z
  .object({
    cycleKey: Id,
    nextResetAt: TimestampSchema,
    dailyLimit: PosInt,
    globalCap: PosInt,
    todayUsed: NonNegInt,
    remainingToday: NonNegInt,
    champion: Wp15PlayerSummarySchema.nullable(),
    modes: z.array(HeroStatueModeViewSchema).length(3),
    statues: z.array(HeroStatueViewSchema).length(4),
  })
  .strict();
export type HeroStatuesResponse = z.infer<typeof HeroStatuesResponseSchema>;

export const HeroStatueWorshipRequestSchema = z
  .object({
    requestId: z.string().trim().min(1).max(96).optional(),
  })
  .strict();
export type HeroStatueWorshipRequest = z.input<typeof HeroStatueWorshipRequestSchema>;

export const HeroStatueWorshipResponseSchema = z
  .object({
    statue: HeroStatueViewSchema,
    rewards: RewardListSchema,
    todayUsed: NonNegInt,
    remainingToday: NonNegInt,
    statueCount: NonNegInt,
    statueArchived: z.boolean(),
    cycleKey: Id,
    nextResetAt: TimestampSchema,
    sourceAction: z.literal('Tianxiadiyi'),
    idempotent: z.boolean(),
    playerState: PlayerStateResponseSchema,
  })
  .strict();
export type HeroStatueWorshipResponse = z.infer<typeof HeroStatueWorshipResponseSchema>;

/* -------------------------------------------------------------------------- */
/* 战力构成 / 对比                                                              */
/* -------------------------------------------------------------------------- */

export const CombatPowerBreakdownEntrySchema = z
  .object({
    id: PosInt,
    key: Id,
    label: z.string().min(1),
    unlock: z.string(),
    valueColumn: Id,
    rankKey: Id,
    value: NonNegInt,
    sharePct: z.number().min(0).max(100),
    metric: NonNegInt,
    benchmark: NonNegInt,
    ratio: z.number().min(0),
    rank: z.enum(COMBAT_POWER_RANKS),
    thresholds: Wp15CombatPowerThresholdsSchema,
  })
  .strict();
export type CombatPowerBreakdownEntry = z.infer<typeof CombatPowerBreakdownEntrySchema>;

export const CombatPowerBreakdownResponseSchema = z
  .object({
    playerId: Id,
    totalCombatPower: NonNegInt,
    formulaVersion: z.literal(WP15_COMBAT_POWER_FORMULA_VERSION),
    benchmarkRowId: PosInt,
    benchmarkBattleValue: PosInt,
    entries: z.array(CombatPowerBreakdownEntrySchema).length(8),
    reconciliation: z
      .object({
        categorySum: NonNegInt,
        delta: z.number().int(),
      })
      .strict(),
  })
  .strict();
export type CombatPowerBreakdownResponse = z.infer<typeof CombatPowerBreakdownResponseSchema>;

export const CombatPowerCompareRequestSchema = z
  .object({
    targetPlayerId: Id,
  })
  .strict();
export type CombatPowerCompareRequest = z.infer<typeof CombatPowerCompareRequestSchema>;

export const CombatPowerCompareDeltaSchema = z
  .object({
    key: Id,
    label: z.string().min(1),
    myValue: NonNegInt,
    targetValue: NonNegInt,
    delta: z.number().int(),
    myRank: z.enum(COMBAT_POWER_RANKS),
    targetRank: z.enum(COMBAT_POWER_RANKS),
    advantage: z.enum(['MINE', 'TARGET', 'EVEN']),
  })
  .strict();

export const CombatPowerCompareResponseSchema = z
  .object({
    mine: CombatPowerBreakdownResponseSchema,
    target: CombatPowerBreakdownResponseSchema,
    deltas: z.array(CombatPowerCompareDeltaSchema).length(8),
    comparedAt: TimestampSchema,
  })
  .strict();
export type CombatPowerCompareResponse = z.infer<typeof CombatPowerCompareResponseSchema>;

/* -------------------------------------------------------------------------- */
/* 战报收藏 / 公开分享                                                          */
/* -------------------------------------------------------------------------- */

export const ReportListQuerySchema = z
  .object({
    scope: z.enum(REPORT_SCOPES).default('all'),
  })
  .strict();

export const ReportShareViewSchema = z
  .object({
    active: z.boolean(),
    visibility: z.enum(REPORT_VISIBILITIES),
    expiresAt: TimestampSchema.nullable(),
    token: z.string().min(1).nullable(),
    url: z.string().min(1).nullable(),
  })
  .strict();

export const ReportSummarySchema = z
  .object({
    id: Id,
    stageId: Id.nullable(),
    mode: BattleModeSchema,
    source: Id,
    sourceLabel: z.string().min(1),
    seed: Uint32,
    won: z.boolean(),
    opponentId: Id.nullable(),
    opponentName: z.string().min(1).nullable(),
    createdAt: TimestampSchema,
    engineVersion: z.string().min(1).nullable(),
    compatible: z.boolean(),
    expired: z.boolean(),
    message: z.string().nullable(),
    favorite: z.boolean(),
    visibility: z.enum(REPORT_VISIBILITIES),
    share: ReportShareViewSchema.nullable(),
  })
  .strict();
export type ReportSummary = z.infer<typeof ReportSummarySchema>;

export const ReportListResponseSchema = z
  .object({
    scope: z.enum(REPORT_SCOPES),
    reports: z.array(ReportSummarySchema),
    totals: z
      .object({
        mine: NonNegInt,
        favorites: NonNegInt,
        public: NonNegInt,
      })
      .strict(),
  })
  .strict();
export type ReportListResponse = z.infer<typeof ReportListResponseSchema>;

export const ReportFavoriteRequestSchema = z
  .object({
    favorite: z.boolean().default(true),
  })
  .strict();
export type ReportFavoriteRequest = z.input<typeof ReportFavoriteRequestSchema>;

export const ReportFavoriteResponseSchema = z
  .object({
    reportId: Id,
    favorite: z.boolean(),
    updatedAt: TimestampSchema,
  })
  .strict();
export type ReportFavoriteResponse = z.infer<typeof ReportFavoriteResponseSchema>;

export const ReportShareRequestSchema = z
  .object({
    expiresInSec: z
      .number()
      .int()
      .min(60)
      .max(WP15_SHARE_MAX_TTL_SEC)
      .optional(),
    visibility: z.enum(REPORT_VISIBILITIES).default('PUBLIC'),
  })
  .strict();
export type ReportShareRequest = z.input<typeof ReportShareRequestSchema>;

export const ReportShareResponseSchema = z
  .object({
    reportId: Id,
    token: z.string().min(1),
    url: z.string().min(1),
    viewPath: z.string().min(1),
    visibility: z.enum(REPORT_VISIBILITIES),
    expiresAt: TimestampSchema,
    message: z.string().min(1),
  })
  .strict();
export type ReportShareResponse = z.infer<typeof ReportShareResponseSchema>;

export const ReportViewQuerySchema = z
  .object({
    token: z.string().trim().min(1).max(256).optional(),
  })
  .strict();

export const ReportViewStatusSchema = z.enum([
  'OK',
  'EXPIRED',
  'INCOMPATIBLE',
  'UNAVAILABLE',
]);
export type ReportViewStatus = z.infer<typeof ReportViewStatusSchema>;

export const ReportViewResponseSchema = z
  .object({
    id: Id,
    status: ReportViewStatusSchema,
    message: z.string().min(1),
    sanitized: z.boolean(),
    report: BattleReportSchema.nullable(),
    metadata: z
      .object({
        seed: Uint32,
        mode: BattleModeSchema,
        stageId: Id.nullable(),
        engineVersion: z.string().min(1).nullable(),
        currentEngineVersion: z.string().min(1),
        createdAt: TimestampSchema,
        expiresAt: TimestampSchema.nullable(),
        ownerName: z.string().min(1).nullable(),
      })
      .strict(),
  })
  .strict();
export type ReportViewResponse = z.infer<typeof ReportViewResponseSchema>;
