/**
 * Phase 9 WP9 武将成长与门派系统：配置表校验 + REST 请求/响应契约。
 *
 * 配置数据来自 scripts/extract/build-wp9-hero-systems.py 生成的
 * data/tables/seed/wp9-hero-systems.json，字段名保持原表 snake_case；
 * 任何缺失表/字段由 meta.missingTables / meta.missingFields 如实记录，不补造。
 */
import { z } from 'zod';
import { BattleReportSchema } from '../battle/types.js';
import { PlayerStateResponseSchema, RewardListSchema } from './api.schema.js';
import { StatBonusSchema } from '../formulas/stats.js';

const OptionalInt = z.number().int().optional();
const OptionalNumber = z.number().optional();
const OptionalString = z.string().optional();
const OptionalBoolean = z.boolean().optional();

const LooseRow = <T extends z.ZodRawShape>(shape: T) => z.object(shape).passthrough();

/* -------------------------------------------------------------------------- */
/* 1. 原版 34 张配置表                                                         */
/* -------------------------------------------------------------------------- */

export const Wp9GeneralGroupRowSchema = LooseRow({
  id: z.number().int(),
  idgroup: z.number().int(),
  idgen: z.number().int(),
});

export const Wp9GeneralGroupBonusRowSchema = LooseRow({
  id: z.number().int(),
  name: OptionalString,
  param1_type: OptionalInt,
  param1: OptionalNumber,
  param2_type: OptionalInt,
  param2: OptionalNumber,
  param3_type: OptionalInt,
  param3: OptionalNumber,
});

export const Wp9ReputationRowSchema = LooseRow({
  level: OptionalInt,
  reputation: OptionalInt,
  money: OptionalNumber,
  trigger: OptionalInt,
  param: OptionalString,
  sp_bonus_id: OptionalInt,
  sp_bonus_param1: OptionalNumber,
});

export const Wp9RankTemplateRowSchema = LooseRow({
  id: z.number().int(),
  name: z.string(),
  fame_requirement: OptionalInt,
  salary: OptionalNumber,
  top_requirement: OptionalInt,
  max_count: OptionalInt,
  damage_bonus: OptionalNumber,
  protection_bonus: OptionalNumber,
});

export const Wp9FactionRowSchema = LooseRow({
  level: OptionalInt,
  reputation: OptionalInt,
  contribution_limit: OptionalInt,
  lottery_cost: OptionalInt,
  title_side1: OptionalString,
  title_side2: OptionalString,
});

export const Wp9FactionSideRowSchema = LooseRow({
  id: OptionalInt,
  name: OptionalString,
  desc: OptionalString,
});

export const Wp9FactionDropRowSchema = LooseRow({
  id: z.number().int(),
  faction_side: OptionalInt,
  level: OptionalInt,
  idtreasure_type: OptionalInt,
  param0: OptionalNumber,
  param1: OptionalNumber,
  ratio: OptionalNumber,
  reserve: OptionalBoolean,
});

export const Wp9TalentTemplateRowSchema = LooseRow({
  id: z.number().int(),
  armyid: z.number().int(),
  rank: z.number().int(),
  hp: OptionalNumber,
  defence: OptionalNumber,
  attack: OptionalNumber,
  spell: OptionalNumber,
  fixeddamage: OptionalNumber,
  fixedprotection: OptionalNumber,
  heroic: OptionalNumber,
  resilience: OptionalNumber,
  spec: OptionalInt,
  param: OptionalNumber,
  require_level: OptionalInt,
  require_star: OptionalInt,
  idcampaign: OptionalInt,
});

export const Wp9TalentParamRowSchema = LooseRow({
  id: z.number().int(),
  talent_refresh_times: OptionalInt,
  talent_buy_times: OptionalInt,
  cost: OptionalInt,
});

export const Wp9GeneralQuestRowSchema = LooseRow({
  id: z.number().int(),
  idgeneral: OptionalInt,
  active: OptionalBoolean,
  condition1: OptionalInt,
  prereq: OptionalInt,
  final: OptionalBoolean,
  name: OptionalString,
  desc: OptionalString,
});

export const Wp9GeneralQuestConditionRowSchema = LooseRow({
  id: z.number().int(),
  condition_type: z.number().int(),
  param0: OptionalNumber,
  param1: OptionalNumber,
});

export const Wp9GeneralQuestConditionTypeRowSchema = LooseRow({
  id: z.number().int(),
  desc: OptionalString,
  param0_desc: OptionalString,
  param1_desc: OptionalString,
});

export const Wp9GeneralQuestRewardRowSchema = LooseRow({
  id: z.number().int(),
  idgeneral_quest: z.number().int(),
  treasure_type: OptionalInt,
  param0: OptionalNumber,
  param1: OptionalNumber,
});

export const Wp9PremiumQuestRowSchema = LooseRow({
  id: z.number().int(),
  need_treasure: OptionalInt,
  need_amount: OptionalNumber,
  award_treasure: OptionalInt,
  award_param: OptionalInt,
  award_amount: OptionalNumber,
  desc: OptionalNumber,
  friendship: OptionalNumber,
  gold_cost: OptionalNumber,
});

export const Wp9PremiumQuestNewsRowSchema = LooseRow({
  id: z.number().int(),
  need_treasure: OptionalInt,
  need_amount: OptionalNumber,
  award_treasure: OptionalInt,
  award_param: OptionalInt,
  award_amount: OptionalNumber,
  desc: OptionalNumber,
  gold_cost: OptionalNumber,
});

export const Wp9PremiumGeneralQuestRowSchema = LooseRow({
  idgeneral_template: z.number().int(),
  quest_startid: OptionalInt,
  quest_maxstep: OptionalInt,
});

export const Wp9PremiumPurpleGenRowSchema = LooseRow({
  num: z.number().int(),
  type: z.number().int(),
  amount: z.number(),
});

export const Wp9PurpleGenFreeRowSchema = LooseRow({
  origin: z.number().int(),
  idgeneral_template: z.number().int(),
});

export const Wp9GeneralRecruitCostRowSchema = LooseRow({
  idcost_type: z.number().int(),
  desc: z.string(),
});

export const Wp9OrangeSoulExchangeRowSchema = LooseRow({
  id: z.number().int(),
  orange_cost: z.number().int().nonnegative(),
  skill_point: z.number().int().nonnegative(),
  chance: OptionalNumber,
});

export const Wp9SoulGateDescRowSchema = LooseRow({
  id: z.number().int(),
  name: OptionalString,
  desc: OptionalString,
  color: OptionalInt,
});

export const Wp9SoulGrowModeRowSchema = LooseRow({
  grow_mode: z.number().int(),
  cost: z.number().nonnegative(),
  isgold: OptionalBoolean,
  vip_require: OptionalInt,
});

export const Wp9SoulGrowRateRowSchema = LooseRow({
  growth: OptionalInt,
  rate: z.number().nonnegative(),
});

export const Wp9SoulLevelRateRowSchema = LooseRow({
  idgeneral_soul_level: z.number().int(),
  rate: OptionalNumber,
});

export const Wp9SoulStartModeRowSchema = LooseRow({
  type: z.number().int(),
  price: z.number().nonnegative(),
  require_level: OptionalInt,
  free_times: OptionalInt,
  nolimit_viplevel: OptionalInt,
  gather_rate: OptionalInt,
});

export const Wp9SoulTypeRateRowSchema = LooseRow({
  soul_gather_level: z.number().int(),
  blue_rate: OptionalNumber,
  purple_rate: OptionalNumber,
  orange_rate: OptionalNumber,
  red_rate: OptionalNumber,
});

export const Wp9TrainingClassRowSchema = LooseRow({
  id: z.number().int(),
  name: z.string(),
});

export const Wp9TrainingEventRowSchema = LooseRow({
  id: z.number().int(),
  level: z.number().int(),
  type: z.string(),
  bonus: OptionalNumber,
  name: OptionalString,
  desc: OptionalString,
});

export const Wp9TrainingSlotBuyRowSchema = LooseRow({
  slot: z.number().int(),
  gold: OptionalNumber,
});

export const Wp9TrainingTemplateExpRowSchema = LooseRow({
  id: z.number().int(),
  idtraining_template: z.number().int(),
  level: z.number().int(),
  experience: z.number().int().nonnegative(),
});

export const Wp9TrainingTemplateRowSchema = LooseRow({
  id: z.number().int(),
  name: z.string(),
  desc: OptionalString,
  class_type: OptionalInt,
  type: OptionalInt,
  character_level: OptionalInt,
  start_level: OptionalInt,
  step_level: OptionalInt,
  max_level: OptionalInt,
  bonus_type: OptionalString,
  bonus_value: OptionalNumber,
  idarmy_school: OptionalInt,
  idarmy_template: OptionalInt,
  idskill: OptionalInt,
  idspeciality: OptionalInt,
  icon: OptionalNumber,
  isgift: OptionalBoolean,
});

export const Wp9TrainingTypeRowSchema = LooseRow({
  id: z.number().int(),
  name: z.string(),
});

export const Wp9MeditationExpRowSchema = LooseRow({
  id: z.number().int(),
  exp: z.number().int().nonnegative(),
});

export const Wp9PatrolTemplateRowSchema = LooseRow({
  level: z.number().int(),
  bonus: OptionalNumber,
  xuncha_name: OptionalString,
  xuncha_desc: OptionalString,
  xunlian_name: OptionalString,
  xunlian_desc: OptionalString,
});

/** R3-C：天赋/橙将任务/至尊任务真实战斗的九宫格敌方阵容行（由原版 campaign_troops/campaign_troop_armys 派生）。 */
export const Wp9HeroStageLineupRowSchema = LooseRow({
  stageKey: z.string().min(1),
  campaignId: z.number().int(),
  troop: z.number().int(),
  order: z.number().int(),
  slot: z.number().int().min(0).max(8),
  heroId: z.string().min(1),
  name: z.string(),
  level: z.number().int().min(1),
  star: z.number().int().min(1).max(6),
  captain: OptionalBoolean,
  idarmy: OptionalInt,
  idname: OptionalInt,
});

/** 战斗关卡配置：talent=天赋突破 / general_quest=橙将任务关卡 / premium_quest=至尊任务。 */
export const Wp9HeroBattleStageRowSchema = LooseRow({
  kind: z.enum(['talent', 'general_quest', 'premium_quest']),
  refId: z.string().min(1),
  stageKey: z.string().min(1),
  originCampaignId: z.number().int(),
  resolvedCampaignId: z.number().int(),
  fallbackFrom: OptionalInt,
  lineupMode: z.enum(['captain', 'full']),
  maxUnits: z.number().int().min(1).max(9),
  levelCapOffset: z.number().int(),
  maxStar: z.number().int().min(1).max(6),
  victoryReputation: z.number().int().nonnegative(),
  victoryReputationPerRank: z.number().int().nonnegative(),
});

/** 练功房/武将升级经验曲线（原版 exp_requires：level=目标等级 → exp=升到该级所需经验）。 */
export const Wp9HeroExpRequireRowSchema = LooseRow({
  level: z.number().int().min(1),
  exp: OptionalNumber,
});

export const Wp9HeroGeneralStageLineupsTablesSchema = z.object({
  hero_stage_lineups: z.array(Wp9HeroStageLineupRowSchema).default([]),
  hero_battle_stages: z.array(Wp9HeroBattleStageRowSchema).default([]),
  hero_exp_requires: z.array(Wp9HeroExpRequireRowSchema).default([]),
});
export type Wp9HeroStageLineupRow = z.infer<typeof Wp9HeroStageLineupRowSchema>;
export type Wp9HeroBattleStageRow = z.infer<typeof Wp9HeroBattleStageRowSchema>;
export type Wp9HeroExpRequireRow = z.infer<typeof Wp9HeroExpRequireRowSchema>;

export const Wp9HeroSystemsTablesSchema = z.object({
  schemaVersion: z.literal(1),
  source: z.string().min(1),
  meta: z
    .object({
      expectedTableCount: z.number().int().nonnegative(),
      presentTableCount: z.number().int().nonnegative(),
      sourceTotalTableCount: z.number().int().nonnegative(),
      totalRows: z.number().int().nonnegative(),
      tableCounts: z.record(z.string(), z.number().int().nonnegative()),
      tableColumns: z.record(z.string(), z.array(z.string())),
      missingTables: z.array(z.string()),
      missingFields: z.record(z.string(), z.array(z.string())),
      aliases: z.record(z.string(), z.union([z.string(), z.array(z.string())])),
      unresolvedAliases: z.record(z.string(), z.union([z.string(), z.array(z.string())])),
    })
    .passthrough(),
  tables: z.object({
    general_groups: z.array(Wp9GeneralGroupRowSchema),
    general_group_bonuss: z.array(Wp9GeneralGroupBonusRowSchema),
    reputations: z.array(Wp9ReputationRowSchema),
    rank_templates: z.array(Wp9RankTemplateRowSchema),
    factions: z.array(Wp9FactionRowSchema),
    faction_sides: z.array(Wp9FactionSideRowSchema),
    faction_drops: z.array(Wp9FactionDropRowSchema),
    talent_templates: z.array(Wp9TalentTemplateRowSchema),
    talent_params: z.array(Wp9TalentParamRowSchema),
    general_quests: z.array(Wp9GeneralQuestRowSchema),
    general_quest_conditions: z.array(Wp9GeneralQuestConditionRowSchema),
    general_quest_condition_types: z.array(Wp9GeneralQuestConditionTypeRowSchema),
    general_quest_rewards: z.array(Wp9GeneralQuestRewardRowSchema),
    premium_quests: z.array(Wp9PremiumQuestRowSchema),
    premium_quest_news: z.array(Wp9PremiumQuestNewsRowSchema),
    premium_general_quests: z.array(Wp9PremiumGeneralQuestRowSchema),
    premium_purple_gens: z.array(Wp9PremiumPurpleGenRowSchema),
    purple_gen_frees: z.array(Wp9PurpleGenFreeRowSchema),
    general_recruit_costs: z.array(Wp9GeneralRecruitCostRowSchema),
    orange_soul_exchanges: z.array(Wp9OrangeSoulExchangeRowSchema),
    general_soul_gate_descs: z.array(Wp9SoulGateDescRowSchema),
    general_soul_grow_modes: z.array(Wp9SoulGrowModeRowSchema),
    general_soul_grow_rates: z.array(Wp9SoulGrowRateRowSchema),
    general_soul_level_rates: z.array(Wp9SoulLevelRateRowSchema),
    general_soul_start_modes: z.array(Wp9SoulStartModeRowSchema),
    general_soul_type_rates: z.array(Wp9SoulTypeRateRowSchema),
    training_classs: z.array(Wp9TrainingClassRowSchema),
    training_events: z.array(Wp9TrainingEventRowSchema),
    training_slot_buys: z.array(Wp9TrainingSlotBuyRowSchema),
    training_template_exps: z.array(Wp9TrainingTemplateExpRowSchema),
    training_templates: z.array(Wp9TrainingTemplateRowSchema),
    training_types: z.array(Wp9TrainingTypeRowSchema),
    meditation_exps: z.array(Wp9MeditationExpRowSchema),
    general_patrol_templates: z.array(Wp9PatrolTemplateRowSchema),
    // R3-C 派生表：缺省为空数组，兼容旧 seed 文件
    ...Wp9HeroGeneralStageLineupsTablesSchema.shape,
  }),
});
export type Wp9HeroSystemsTablesData = z.infer<typeof Wp9HeroSystemsTablesSchema>;
export type Wp9GeneralGroupRow = z.infer<typeof Wp9GeneralGroupRowSchema>;
export type Wp9GeneralGroupBonusRow = z.infer<typeof Wp9GeneralGroupBonusRowSchema>;
export type Wp9ReputationRow = z.infer<typeof Wp9ReputationRowSchema>;
export type Wp9RankTemplateRow = z.infer<typeof Wp9RankTemplateRowSchema>;
export type Wp9FactionRow = z.infer<typeof Wp9FactionRowSchema>;
export type Wp9FactionSideRow = z.infer<typeof Wp9FactionSideRowSchema>;
export type Wp9FactionDropRow = z.infer<typeof Wp9FactionDropRowSchema>;
export type Wp9TalentTemplateRow = z.infer<typeof Wp9TalentTemplateRowSchema>;
export type Wp9TalentParamRow = z.infer<typeof Wp9TalentParamRowSchema>;
export type Wp9GeneralQuestRow = z.infer<typeof Wp9GeneralQuestRowSchema>;
export type Wp9GeneralQuestConditionRow = z.infer<typeof Wp9GeneralQuestConditionRowSchema>;
export type Wp9GeneralQuestRewardRow = z.infer<typeof Wp9GeneralQuestRewardRowSchema>;
export type Wp9GeneralRecruitCostRow = z.infer<typeof Wp9GeneralRecruitCostRowSchema>;
export type Wp9OrangeSoulExchangeRow = z.infer<typeof Wp9OrangeSoulExchangeRowSchema>;
export type Wp9SoulGrowModeRow = z.infer<typeof Wp9SoulGrowModeRowSchema>;
export type Wp9SoulGrowRateRow = z.infer<typeof Wp9SoulGrowRateRowSchema>;
export type Wp9SoulStartModeRow = z.infer<typeof Wp9SoulStartModeRowSchema>;
export type Wp9SoulTypeRateRow = z.infer<typeof Wp9SoulTypeRateRowSchema>;
export type Wp9TrainingTemplateRow = z.infer<typeof Wp9TrainingTemplateRowSchema>;
export type Wp9TrainingTemplateExpRow = z.infer<typeof Wp9TrainingTemplateExpRowSchema>;
export type Wp9TrainingSlotBuyRow = z.infer<typeof Wp9TrainingSlotBuyRowSchema>;
export type Wp9TrainingEventRow = z.infer<typeof Wp9TrainingEventRowSchema>;
export type Wp9MeditationExpRow = z.infer<typeof Wp9MeditationExpRowSchema>;
export type Wp9PatrolTemplateRow = z.infer<typeof Wp9PatrolTemplateRowSchema>;

/* -------------------------------------------------------------------------- */
/* 2. 通用成长契约                                                             */
/* -------------------------------------------------------------------------- */

export const WP9_SOUL_COLORS = ['blue', 'purple', 'orange', 'red'] as const;
export const Wp9SoulColorSchema = z.enum(WP9_SOUL_COLORS);
export type Wp9SoulColor = z.infer<typeof Wp9SoulColorSchema>;

export const Wp9SoulCountsSchema = z.object({
  blue: z.number().int().nonnegative(),
  purple: z.number().int().nonnegative(),
  orange: z.number().int().nonnegative(),
  red: z.number().int().nonnegative(),
});
export type Wp9SoulCounts = z.infer<typeof Wp9SoulCountsSchema>;

export const Wp9PercentageModifiersSchema = z.object({
  hpPct: z.number().default(0),
  atkPct: z.number().default(0),
  defPct: z.number().default(0),
  speedPct: z.number().default(0),
  critRateBonus: z.number().default(0),
  critDamageBonus: z.number().default(0),
  blockRateBonus: z.number().default(0),
  dodgeRateBonus: z.number().default(0),
  dmgBonus: z.number().default(0),
  dmgReduction: z.number().default(0),
  initRage: z.number().default(0),
});
export type Wp9PercentageModifiersView = z.infer<typeof Wp9PercentageModifiersSchema>;

export const Wp9BonusBundleSchema = z.object({
  flat: z.array(StatBonusSchema),
  percentage: Wp9PercentageModifiersSchema,
});
export type Wp9BonusBundle = z.infer<typeof Wp9BonusBundleSchema>;

const IdSchema = z.string().min(1).max(128);
const NonNegativeInt = z.number().int().nonnegative();
const PositiveInt = z.number().int().positive();

/* -------------------------------------------------------------------------- */
/* 3. 羁绊                                                                     */
/* -------------------------------------------------------------------------- */

export const Wp9BondGroupViewSchema = z.object({
  groupId: PositiveInt,
  name: z.string().min(1),
  memberIds: z.array(PositiveInt).min(1),
  ownedMemberIds: z.array(PositiveInt),
  ownedCount: NonNegativeInt,
  requiredCount: PositiveInt,
  active: z.boolean(),
  bonuses: Wp9BonusBundleSchema,
});
export type Wp9BondGroupView = z.infer<typeof Wp9BondGroupViewSchema>;

export const Wp9BondStateResponseSchema = z.object({
  heroId: IdSchema,
  activeGroupIds: z.array(PositiveInt),
  activeBonuses: Wp9BonusBundleSchema,
  groups: z.array(Wp9BondGroupViewSchema),
});
export type Wp9BondStateResponse = z.infer<typeof Wp9BondStateResponseSchema>;

/* -------------------------------------------------------------------------- */
/* 4. 天赋突破                                                                 */
/* -------------------------------------------------------------------------- */

export const Wp9TalentCostSchema = z.object({
  copper: NonNegativeInt,
  fragments: NonNegativeInt,
});
export type Wp9TalentCost = z.infer<typeof Wp9TalentCostSchema>;

export const Wp9TalentStepViewSchema = z.object({
  id: PositiveInt,
  rank: PositiveInt,
  requireLevel: PositiveInt,
  requireStar: PositiveInt,
  completed: z.boolean(),
  affordable: z.boolean(),
  cost: Wp9TalentCostSchema,
  bonuses: Wp9BonusBundleSchema,
});
export type Wp9TalentStepView = z.infer<typeof Wp9TalentStepViewSchema>;

export const Wp9TalentStateResponseSchema = z.object({
  heroId: IdSchema,
  templateId: IdSchema,
  armyId: PositiveInt,
  rank: NonNegativeInt,
  maxRank: PositiveInt,
  attemptsUsedToday: NonNegativeInt,
  dailyAttemptLimit: PositiveInt,
  resolvedBonuses: Wp9BonusBundleSchema,
  steps: z.array(Wp9TalentStepViewSchema),
});
export type Wp9TalentStateResponse = z.infer<typeof Wp9TalentStateResponseSchema>;

export const Wp9TalentChallengeRequestSchema = z.object({}).strict();
/** R3-C：天赋突破真实战斗的敌方阵容摘要（来自 hero_stage_lineups，九宫格站位）。 */
export const Wp9BattleStageEnemySchema = z.object({
  heroId: IdSchema,
  name: z.string(),
  slot: z.number().int().min(0).max(8),
  level: PositiveInt,
  star: PositiveInt,
});
export type Wp9BattleStageEnemy = z.infer<typeof Wp9BattleStageEnemySchema>;
export const Wp9TalentChallengeResponseSchema = z.object({
  heroId: IdSchema,
  won: z.boolean(),
  rankBefore: NonNegativeInt,
  rankAfter: NonNegativeInt,
  cost: RewardListSchema,
  battleReport: BattleReportSchema,
  reputationGained: NonNegativeInt,
  /** 本场真实出战的敌方阵容（配置表派生，非占位假敌）。 */
  enemies: z.array(Wp9BattleStageEnemySchema).default([]),
  stageKey: z.string().min(1).nullable().default(null),
  state: Wp9TalentStateResponseSchema,
});
export type Wp9TalentChallengeResponse = z.infer<typeof Wp9TalentChallengeResponseSchema>;

/* -------------------------------------------------------------------------- */
/* 5. 四色将魂 / 聚魂 / 炼魂                                                   */
/* -------------------------------------------------------------------------- */

export const Wp9SoulTransformViewSchema = z.object({
  id: IdSchema,
  sourceColor: z.string().min(1),
  targetColor: z.string().min(1),
  sourceAmount: NonNegativeInt,
  targetAmount: NonNegativeInt,
  reason: z.string().min(1),
  createdAt: NonNegativeInt,
});
export type Wp9SoulTransformView = z.infer<typeof Wp9SoulTransformViewSchema>;

/** 橙魂熔炉兑换项（由 orange_soul_exchanges 原表驱动，替代客户端硬编码 120/240）。 */
export const Wp9OrangeSoulExchangeViewSchema = z.object({
  id: PositiveInt,
  orangeCost: NonNegativeInt,
  skillPoints: NonNegativeInt,
  chance: z.number().min(0).max(100),
  affordable: z.boolean(),
  description: z.string().min(1),
});
export type Wp9OrangeSoulExchangeView = z.infer<typeof Wp9OrangeSoulExchangeViewSchema>;

export const Wp9SoulStateResponseSchema = z.object({
  heroId: IdSchema,
  colors: Wp9SoulCountsSchema,
  /** 橙魂兑换项（服务端按原表计算可兑状态）。 */
  orangeExchanges: z.array(Wp9OrangeSoulExchangeViewSchema).default([]),
  soulLevel: PositiveInt,
  soulExp: NonNegativeInt,
  nextLevelExp: PositiveInt,
  skillPoints: NonNegativeInt,
  gatherLevel: PositiveInt,
  gatherUsedToday: NonNegativeInt,
  gatherFreeTimes: NonNegativeInt,
  gatherRate: PositiveInt,
  recruitCosts: Wp9SoulCountsSchema,
  growModes: z.array(
    z.object({
      mode: PositiveInt,
      cost: z.number().nonnegative(),
      isGold: z.boolean(),
      vipRequire: NonNegativeInt,
      rate: z.number().nonnegative(),
    }),
  ),
  transforms: z.array(Wp9SoulTransformViewSchema),
});
export type Wp9SoulStateResponse = z.infer<typeof Wp9SoulStateResponseSchema>;

export const Wp9SoulGrowRequestSchema = z.object({
  heroId: IdSchema.optional(),
  color: Wp9SoulColorSchema,
  mode: z.union([z.literal(2), z.literal(4), z.literal(6)]),
});
export type Wp9SoulGrowRequest = z.infer<typeof Wp9SoulGrowRequestSchema>;

export const Wp9SoulHarvestRequestSchema = z.object({
  heroId: IdSchema.optional(),
  gatherMode: z.number().int().min(1).max(9).optional(),
});
export type Wp9SoulHarvestRequest = z.infer<typeof Wp9SoulHarvestRequestSchema>;

export const Wp9SoulExchangeRequestSchema = z.discriminatedUnion('mode', [
  z.object({
    mode: z.literal('color'),
    heroId: IdSchema.optional(),
    fromColor: Wp9SoulColorSchema,
    toColor: Wp9SoulColorSchema,
    amount: PositiveInt,
  }),
  z.object({
    mode: z.literal('skill'),
    heroId: IdSchema.optional(),
    exchangeId: PositiveInt,
  }),
]);
export type Wp9SoulExchangeRequest = z.infer<typeof Wp9SoulExchangeRequestSchema>;

export const Wp9HeroSoulActionRequestSchema = z.discriminatedUnion('action', [
  z.object({
    action: z.literal('grow'),
    color: Wp9SoulColorSchema,
    mode: z.union([z.literal(2), z.literal(4), z.literal(6)]),
  }),
  z.object({
    action: z.literal('harvest'),
    gatherMode: z.number().int().min(1).max(9).optional(),
  }),
  z.object({
    action: z.literal('exchange'),
    mode: z.literal('color'),
    fromColor: Wp9SoulColorSchema,
    toColor: Wp9SoulColorSchema,
    amount: PositiveInt,
  }),
  z.object({
    action: z.literal('exchange'),
    mode: z.literal('skill'),
    exchangeId: PositiveInt,
  }),
]);
export type Wp9HeroSoulActionRequest = z.infer<typeof Wp9HeroSoulActionRequestSchema>;

export const Wp9SoulMutationResponseSchema = z.object({
  state: Wp9SoulStateResponseSchema,
  success: z.boolean(),
  gained: Wp9SoulCountsSchema,
  consumed: Wp9SoulCountsSchema,
  sourceColor: z.string().min(1),
  targetColor: z.string().min(1),
  rewards: RewardListSchema,
});
export type Wp9SoulMutationResponse = z.infer<typeof Wp9SoulMutationResponseSchema>;

/* -------------------------------------------------------------------------- */
/* 6. 练功房                                                                   */
/* -------------------------------------------------------------------------- */

export const Wp9TrainingTemplateViewSchema = z.object({
  id: PositiveInt,
  name: z.string().min(1),
  description: z.string(),
  type: NonNegativeInt,
  classType: NonNegativeInt,
  characterLevel: PositiveInt,
  maxLevel: PositiveInt,
  bonusType: z.string(),
  bonusValue: z.number().nonnegative(),
});
export type Wp9TrainingTemplateView = z.infer<typeof Wp9TrainingTemplateViewSchema>;

export const Wp9TrainingSlotViewSchema = z.object({
  slot: PositiveInt,
  unlocked: z.boolean(),
  unlockGold: NonNegativeInt,
  templateId: PositiveInt.nullable(),
  level: PositiveInt,
  exp: NonNegativeInt,
  nextLevelExp: NonNegativeInt.nullable(),
});
export type Wp9TrainingSlotView = z.infer<typeof Wp9TrainingSlotViewSchema>;

export const Wp9TrainingStateResponseSchema = z.object({
  heroId: IdSchema,
  slots: z.array(Wp9TrainingSlotViewSchema),
  templates: z.array(Wp9TrainingTemplateViewSchema),
  events: z.array(
    z.object({
      id: PositiveInt,
      level: PositiveInt,
      type: z.string(),
      name: z.string(),
      bonus: NonNegativeInt,
    }),
  ),
  classNames: z.record(z.string(), z.string()),
  /** 当前生效的训练加成（由各槽位等级按 training_events 分档决定）。 */
  activeBonuses: z.array(
    z.object({
      slot: PositiveInt,
      templateId: PositiveInt,
      level: PositiveInt,
      eventId: PositiveInt,
      eventName: z.string(),
      bonus: NonNegativeInt,
    }),
  ).default([]),
  heroLevel: PositiveInt.default(1),
  heroLevelCap: PositiveInt.default(100),
  heroExp: NonNegativeInt.default(0),
  heroNextLevelExp: NonNegativeInt.nullable().default(null),
});
export type Wp9TrainingStateResponse = z.infer<typeof Wp9TrainingStateResponseSchema>;

export const Wp9TrainingRequestSchema = z.discriminatedUnion('action', [
  z.object({
    action: z.literal('train'),
    slotIndex: z.number().int().min(1).max(5),
    templateId: PositiveInt,
    times: z.number().int().min(1).max(10).optional(),
  }),
  z.object({
    action: z.literal('buy-slot'),
    slotIndex: z.number().int().min(2).max(5),
  }),
]);
export type Wp9TrainingRequest = z.infer<typeof Wp9TrainingRequestSchema>;

export const Wp9TrainingResponseSchema = z.object({
  state: Wp9TrainingStateResponseSchema,
  heroExpGained: NonNegativeInt,
  cost: RewardListSchema,
  rewards: RewardListSchema,
  /** 本次修炼触发的经验加成事件（由训练等级档位决定）。 */
  eventName: z.string().nullable().default(null),
  eventBonusPct: NonNegativeInt.default(0),
  /** 武将经验真实升级结果（升级消耗英雄经验并提升等级）。 */
  heroLevelsGained: NonNegativeInt.default(0),
  heroLevelBefore: PositiveInt.default(1),
  heroLevelAfter: PositiveInt.default(1),
  rewardsApplied: RewardListSchema.default([]),
});
export type Wp9TrainingResponse = z.infer<typeof Wp9TrainingResponseSchema>;

/* -------------------------------------------------------------------------- */
/* 7. 声望 / 官职 / 俸禄                                                       */
/* -------------------------------------------------------------------------- */

export const Wp9RankViewSchema = z.object({
  id: PositiveInt,
  name: z.string().min(1),
  fameRequirement: NonNegativeInt,
  salary: NonNegativeInt,
  damageBonus: NonNegativeInt,
  protectionBonus: NonNegativeInt,
});
export type Wp9RankView = z.infer<typeof Wp9RankViewSchema>;

export const Wp9ReputationStateResponseSchema = z.object({
  reputation: NonNegativeInt,
  level: PositiveInt,
  levelName: z.string().min(1),
  nextLevel: PositiveInt.nullable(),
  nextReputation: NonNegativeInt.nullable(),
  money: NonNegativeInt,
  rank: Wp9RankViewSchema,
  nextRank: Wp9RankViewSchema.nullable(),
  salaryAmount: NonNegativeInt,
  salaryClaimedToday: z.boolean(),
  lastClaimDate: z.string().nullable(),
  activeBonuses: Wp9BonusBundleSchema,
});
export type Wp9ReputationStateResponse = z.infer<typeof Wp9ReputationStateResponseSchema>;

export const Wp9SalaryClaimRequestSchema = z.object({}).strict();
export const Wp9SalaryClaimResponseSchema = z.object({
  claimed: z.boolean(),
  amount: NonNegativeInt,
  claimDate: z.string(),
  rewards: RewardListSchema,
  state: Wp9ReputationStateResponseSchema,
  playerState: PlayerStateResponseSchema,
});
export type Wp9SalaryClaimResponse = z.infer<typeof Wp9SalaryClaimResponseSchema>;

/* -------------------------------------------------------------------------- */
/* 8. 门派宝库                                                                 */
/* -------------------------------------------------------------------------- */

export const Wp9FactionSideViewSchema = z.object({
  id: PositiveInt,
  name: z.string().min(1),
  description: z.string(),
});

export const Wp9FactionDropViewSchema = z.object({
  id: PositiveInt,
  factionSide: PositiveInt,
  level: NonNegativeInt,
  treasureType: z.number().int().nullable(),
  param0: z.number().nullable(),
  param1: z.number().nullable(),
  ratio: z.number().nullable(),
  reserve: z.boolean(),
  exchangeCost: NonNegativeInt,
  rewardLabel: z.string().min(1),
});
export type Wp9FactionDropView = z.infer<typeof Wp9FactionDropViewSchema>;

export const Wp9FactionStateResponseSchema = z.object({
  side: PositiveInt.nullable(),
  contribution: NonNegativeInt,
  contributionLimit: NonNegativeInt,
  level: NonNegativeInt,
  title: z.string().min(1),
  exchangeCost: NonNegativeInt,
  sides: z.array(Wp9FactionSideViewSchema),
  drops: z.array(Wp9FactionDropViewSchema),
});
export type Wp9FactionStateResponse = z.infer<typeof Wp9FactionStateResponseSchema>;

export const Wp9FactionExchangeRequestSchema = z.discriminatedUnion('action', [
  z.object({
    action: z.literal('contribute'),
    side: z.union([z.literal(1), z.literal(2)]).optional(),
    copper: PositiveInt,
  }),
  z.object({
    action: z.literal('exchange'),
    side: z.union([z.literal(1), z.literal(2)]).optional(),
    heroId: IdSchema.optional(),
    dropId: PositiveInt,
    count: z.number().int().min(1).max(100).optional(),
  }),
]);
export type Wp9FactionExchangeRequest = z.infer<typeof Wp9FactionExchangeRequestSchema>;

export const Wp9FactionExchangeResponseSchema = z.object({
  state: Wp9FactionStateResponseSchema,
  contributionDelta: z.number().int(),
  costCopper: NonNegativeInt,
  rewards: RewardListSchema,
  playerState: PlayerStateResponseSchema,
});
export type Wp9FactionExchangeResponse = z.infer<typeof Wp9FactionExchangeResponseSchema>;

/* -------------------------------------------------------------------------- */
/* 9. 冥想 / 巡查                                                              */
/* -------------------------------------------------------------------------- */

export const Wp9PatrolViewSchema = z.object({
  level: PositiveInt,
  name: z.string().min(1),
  description: z.string(),
  trainingName: z.string(),
  trainingDescription: z.string(),
  bonus: NonNegativeInt,
  claimableToday: z.boolean(),
});

export const Wp9MeditationStateResponseSchema = z.object({
  level: PositiveInt,
  expPerHour: NonNegativeInt,
  pendingExp: NonNegativeInt,
  capHours: PositiveInt,
  lastClaimAt: NonNegativeInt,
  lastPatrolDate: z.string().nullable(),
  patrol: Wp9PatrolViewSchema.extend({ claimableToday: z.boolean() }),
  patrols: z.array(Wp9PatrolViewSchema),
});
export type Wp9MeditationStateResponse = z.infer<typeof Wp9MeditationStateResponseSchema>;

export const Wp9MeditationRequestSchema = z.object({
  action: z.enum(['meditate', 'patrol']).optional(),
});
export type Wp9MeditationRequest = z.infer<typeof Wp9MeditationRequestSchema>;

export const Wp9MeditationResponseSchema = z.object({
  action: z.enum(['meditate', 'patrol']),
  gainedExp: NonNegativeInt,
  rewards: RewardListSchema,
  state: Wp9MeditationStateResponseSchema,
  playerState: PlayerStateResponseSchema,
});
export type Wp9MeditationResponse = z.infer<typeof Wp9MeditationResponseSchema>;

/* -------------------------------------------------------------------------- */
/* 10. 橙将任务链                                                              */
/* -------------------------------------------------------------------------- */

export const WP9_ORANGE_QUEST_CHAIN_KEYS = [
  'guanyu',
  'yangjian',
  'zhaozilong',
  'doumuyuanjun',
] as const;
export type Wp9OrangeQuestChainKey = (typeof WP9_ORANGE_QUEST_CHAIN_KEYS)[number];
export const Wp9OrangeQuestChainKeySchema = z.enum(WP9_ORANGE_QUEST_CHAIN_KEYS);

export const Wp9GeneralQuestViewSchema = z.object({
  id: PositiveInt,
  chainKey: Wp9OrangeQuestChainKeySchema,
  chainGeneralName: z.string().min(1),
  chainGeneralId: PositiveInt.nullable(),
  name: z.string().min(1),
  description: z.string(),
  prereqId: PositiveInt.nullable(),
  final: z.boolean(),
  isPremium: z.boolean(),
  requiresBattle: z.boolean(),
  status: z.enum(['locked', 'available', 'in_progress', 'completed', 'claimed']),
  conditionText: z.string(),
  progress: NonNegativeInt,
  requiredProgress: PositiveInt,
  rewardText: z.string(),
  claimed: z.boolean(),
  /** 原版活动奖励字段若无重制版承接类型，仍会登记 claim 但不伪造到账。 */
  unappliedRewardText: z.string().nullable(),
});
export type Wp9GeneralQuestView = z.infer<typeof Wp9GeneralQuestViewSchema>;

export const Wp9OrangeQuestChainViewSchema = z.object({
  key: Wp9OrangeQuestChainKeySchema,
  generalName: z.string().min(1),
  generalTemplateId: PositiveInt,
  targetOwned: z.boolean(),
  uiButtonId: PositiveInt,
  uiButtonName: z.string().min(1),
  source: z.enum(['general_quests', 'premium_quests']),
  questIds: z.array(PositiveInt).min(1),
  totalCount: PositiveInt,
  claimableCount: NonNegativeInt,
  claimedCount: NonNegativeInt,
  completedCount: NonNegativeInt,
  finalRewardText: z.string().min(1),
});
export type Wp9OrangeQuestChainView = z.infer<typeof Wp9OrangeQuestChainViewSchema>;

export const Wp9PremiumQuestViewSchema = z.object({
  id: PositiveInt,
  needTreasure: z.number().int().nullable(),
  needAmount: z.number().nullable(),
  awardTreasure: z.number().int().nullable(),
  awardAmount: z.number().nullable(),
  friendship: z.number().nullable(),
  goldCost: z.number().nullable(),
  desc: z.string(),
  /** 数据驱动条件说明（由配置表解析，不再使用「原版精彩任务 #」占位）。 */
  conditionText: z.string().default(''),
  /** 数据驱动奖励说明。 */
  rewardText: z.string().default(''),
  /** 精彩活动新闻是否已领取。 */
  claimed: z.boolean().default(false),
  /** 精彩活动新闻当前是否满足领取条件。 */
  claimable: z.boolean().default(false),
});
export type Wp9PremiumQuestView = z.infer<typeof Wp9PremiumQuestViewSchema>;

/** 至尊任务链视图（premium_general_quests 派生）。 */
export const Wp9PremiumChainViewSchema = z.object({
  generalTemplateId: PositiveInt,
  generalName: z.string().default(''),
  startQuestId: PositiveInt,
  maxStep: PositiveInt,
  /** 该链覆盖的常规任务 id（quest_startid 起连续 maxStep 步，受表内实际任务约束）。 */
  questIds: z.array(PositiveInt).default([]),
  /** 是否已拥有对应武将。 */
  owned: z.boolean().default(false),
  /** 该至尊任务链是否已激活（wp9_claims premium_chain）。 */
  active: z.boolean().default(false),
  /** 该链内已领取任务数。 */
  claimedCount: NonNegativeInt.default(0),
});
export type Wp9PremiumChainView = z.infer<typeof Wp9PremiumChainViewSchema>;

/** 免费紫将视图（purple_gen_frees 派生）。 */
export const Wp9PurpleFreeGenViewSchema = z.object({
  origin: PositiveInt,
  originName: z.string().default(''),
  generalTemplateId: PositiveInt,
  generalName: z.string().default(''),
  /** 是否已拥有 origin 武将。 */
  owned: z.boolean().default(false),
  /** 是否已领取该免费紫将。 */
  claimed: z.boolean().default(false),
});
export type Wp9PurpleFreeGenView = z.infer<typeof Wp9PurpleFreeGenViewSchema>;

export const Wp9GeneralQuestsResponseSchema = z.object({
  chains: z.array(Wp9OrangeQuestChainViewSchema).length(4),
  quests: z.array(Wp9GeneralQuestViewSchema),
  premiumQuests: z.array(Wp9PremiumQuestViewSchema),
  premiumNews: z.array(Wp9PremiumQuestViewSchema),
  premiumChains: z.array(Wp9PremiumChainViewSchema),
  purpleFreeGens: z.array(Wp9PurpleFreeGenViewSchema),
  orangeSoulCount: NonNegativeInt,
  ownedGeneralIds: z.array(PositiveInt),
  premiumQuestProgress: NonNegativeInt,
  premiumQuestPoints: NonNegativeInt,
});
export type Wp9GeneralQuestsResponse = z.infer<typeof Wp9GeneralQuestsResponseSchema>;

export const Wp9GeneralQuestActionRequestSchema = z.object({
  questId: PositiveInt,
  action: z.enum(['challenge', 'claim']),
});
export type Wp9GeneralQuestActionRequest = z.infer<typeof Wp9GeneralQuestActionRequestSchema>;

export const Wp9GeneralQuestUnappliedRewardSchema = z.object({
  sourceTable: z.literal('premium_quests'),
  sourceQuestId: PositiveInt,
  treasureType: NonNegativeInt.nullable(),
  param0: z.number().int().nullable(),
  amount: z.number().nullable(),
  reason: z.string().min(1),
  label: z.string().min(1),
});
export type Wp9GeneralQuestUnappliedReward = z.infer<
  typeof Wp9GeneralQuestUnappliedRewardSchema
>;

export const Wp9GeneralQuestActionResponseSchema = z.object({
  quest: Wp9GeneralQuestViewSchema,
  won: z.boolean().nullable(),
  battleReport: BattleReportSchema.nullable(),
  rewards: RewardListSchema,
  unappliedRewards: z.array(Wp9GeneralQuestUnappliedRewardSchema),
  unlockedHeroTemplateId: z.string().min(1).nullable(),
  reputationGained: NonNegativeInt,
  /** 本场真实出战的敌方阵容（配置表派生）。 */
  enemies: z.array(Wp9BattleStageEnemySchema).default([]),
  stageKey: z.string().min(1).nullable().default(null),
  state: Wp9GeneralQuestsResponseSchema,
  playerState: PlayerStateResponseSchema,
});
export type Wp9GeneralQuestActionResponse = z.infer<typeof Wp9GeneralQuestActionResponseSchema>;

/* -------------------------------------------------------------------------- */
/* 10.1 至尊任务扩展：精彩活动新闻 / 至尊任务链 / 免费紫将写入接口              */
/* -------------------------------------------------------------------------- */

export const Wp9PremiumNewsClaimRequestSchema = z.object({
  newsId: PositiveInt,
});
export type Wp9PremiumNewsClaimRequest = z.infer<typeof Wp9PremiumNewsClaimRequestSchema>;

export const Wp9PremiumChainActivateRequestSchema = z.object({
  generalTemplateId: PositiveInt,
});
export type Wp9PremiumChainActivateRequest = z.infer<
  typeof Wp9PremiumChainActivateRequestSchema
>;

export const Wp9PurpleFreeGenClaimRequestSchema = z.object({
  generalTemplateId: PositiveInt,
});
export type Wp9PurpleFreeGenClaimRequest = z.infer<
  typeof Wp9PurpleFreeGenClaimRequestSchema
>;

/** 至尊任务三张原表写接口共用的权威结果契约。 */
export const Wp9QuestSupportActionResultSchema = z.object({
  kind: z.enum(['premium_news', 'premium_chain', 'purple_free_gen']),
  targetId: PositiveInt,
  rewards: RewardListSchema,
  unappliedRewards: z.array(Wp9GeneralQuestUnappliedRewardSchema),
  reputationGained: NonNegativeInt,
  unlockedHeroTemplateId: z.string().min(1).nullable(),
  message: z.string().min(1),
  state: Wp9GeneralQuestsResponseSchema,
  playerState: PlayerStateResponseSchema,
});
export type Wp9QuestSupportActionResult = z.infer<
  typeof Wp9QuestSupportActionResultSchema
>;

/* -------------------------------------------------------------------------- */
/* 11. 武魄总览（用于前端首屏一次拉取）                                        */
/* -------------------------------------------------------------------------- */

export const Wp9HeroGrowthStateResponseSchema = z.object({
  heroId: IdSchema,
  bond: Wp9BondStateResponseSchema,
  talent: Wp9TalentStateResponseSchema,
  soul: Wp9SoulStateResponseSchema,
  training: Wp9TrainingStateResponseSchema,
  reputation: Wp9ReputationStateResponseSchema,
});
export type Wp9HeroGrowthStateResponse = z.infer<typeof Wp9HeroGrowthStateResponseSchema>;
