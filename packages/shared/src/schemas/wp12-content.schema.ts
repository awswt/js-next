/**
 * Phase 9.5 WP12：内容与主城经营配置 Schema（单一数据源）。
 *
 * - 数据文件：`data/tables/seed/wp12-content.json`（由 `scripts/extract/build-wp12-content.py` 生成）
 * - 覆盖 42 张原版表：珍宝图鉴/拼图、解锁预告/变强指引/名言/提示、剧情 11 触发器、
 *   主城 19 张建筑表、城市事件 7 表、巡查/翻牌/好友主城交互掉落。
 * - 架构红线：纯 TypeScript + Zod，零运行期环境依赖。
 */
import { z } from 'zod';
import { BattleReportSchema } from '../battle/types.js';
import { REWARD_TYPES } from '../types/enums.js';
import { RewardSchema } from './tables.schema.js';
import { Wave6cPatrolSlotsViewSchema, Wave6cTrainingStateSchema } from './wave6c-patrol.schema.js';

/* -------------------------------------------------------------------------- */
/* 常量与枚举                                                                  */
/* -------------------------------------------------------------------------- */

/** WP12 负责的 42 张原版表（与 `meta.tableCounts` 键集合一致）。 */
export const WP12_TABLE_NAMES = [
  'area_patrol_bonuss',
  'building_advances',
  'building_areas',
  'building_backups',
  'building_defaults',
  'building_drawing_drops',
  'building_floors',
  'building_havest_treasures',
  'building_havests',
  'building_interact_drops',
  'building_islands',
  'building_monster_types',
  'building_monsters',
  'building_products',
  'building_quests',
  'building_returns',
  'building_types',
  'building_unique_drawings',
  'building_upgrades',
  'buildings',
  'city_event_branchs',
  'city_event_building_distributes',
  'city_event_params',
  'city_event_results',
  'city_event_rewards',
  'city_event_stages',
  'city_events',
  'managather_specialcardss',
  'monster_walk_routes',
  'new_system_tip_icons',
  'new_system_tips',
  'newbie_helps',
  'newhints',
  'patrol_events',
  'puzzle_params',
  'puzzle_templates',
  'puzzle_treasures',
  'quotes',
  'scenario_sections',
  'scenario_triggers',
  'scenario_types',
  'scenarios',
] as const;
export type Wp12TableName = (typeof WP12_TABLE_NAMES)[number];

/** 原版 scenario_triggers 的 11 种触发器类型。 */
export const WP12_TRIGGER_TYPES = [
  'button',
  'tutorial',
  'wiki',
  'guide',
  'quest',
  'formation',
  'formation_loc',
  'button_system',
  'newbie',
  'button_function',
  'activity',
] as const;
export type Wp12TriggerType = (typeof WP12_TRIGGER_TYPES)[number];

/** 灵气采集翻牌的三种花色（对应 managather_specialcardss.award_kind）。 */
export const WP12_FLIP_KINDS = ['mana', 'money', 'enchant'] as const;
export type Wp12FlipKind = (typeof WP12_FLIP_KINDS)[number];

/** 变强指引可跳转的前端模块键。 */
export const WP12_GUIDE_TARGETS = [
  'roster',
  'hero-stage',
  'equipment',
  'growth',
  'formation',
  'recruit',
  'campaign',
  'adventure',
  'arena',
  'social',
  'building',
] as const;
export type Wp12GuideTarget = (typeof WP12_GUIDE_TARGETS)[number];

/** 主城事件状态。 */
export const WP12_CITY_EVENT_STATUSES = ['ACTIVE', 'DONE'] as const;
export type Wp12CityEventStatus = (typeof WP12_CITY_EVENT_STATUSES)[number];

/** 巡逻事件状态。 */
export const WP12_PATROL_STATUSES = ['ACTIVE', 'DONE'] as const;
export type Wp12PatrolStatus = (typeof WP12_PATROL_STATUSES)[number];

/** 拼图抽卡货币（puzzle_params.cost / goldcost）。 */
export const WP12_PUZZLE_CURRENCIES = ['COPPER', 'GOLD'] as const;
export type Wp12PuzzleCurrency = (typeof WP12_PUZZLE_CURRENCIES)[number];

/* -------------------------------------------------------------------------- */
/* 基础字段小工具                                                              */
/* -------------------------------------------------------------------------- */

const IdSchema = z.string().min(1).max(64);
const NonNegInt = z.number().int().min(0);
const PosInt = z.number().int().positive();
const Num = z.number().finite();

/* -------------------------------------------------------------------------- */
/* 种子文件 Schema：treasureCodex                                             */
/* -------------------------------------------------------------------------- */

export const Wp12PuzzleParamsSchema = z.object({
  id: PosInt,
  cost: NonNegInt,
  goldCost: NonNegInt,
});
export type Wp12PuzzleParams = z.infer<typeof Wp12PuzzleParamsSchema>;

export const Wp12PuzzleIconKindSchema = z.enum(['hero', 'artifact', 'token', 'spirit_skill']);
export type Wp12PuzzleIconKind = z.infer<typeof Wp12PuzzleIconKindSchema>;

export const Wp12PuzzleTemplateSchema = z.object({
  id: PosInt,
  size: PosInt,
  quality: NonNegInt,
  saleRate: NonNegInt,
  param0: PosInt.optional(),
  param1: NonNegInt.optional(),
  treasureType: PosInt.optional(),
  requireDays: NonNegInt.optional(),
  displayName: z.string().min(1).optional(),
  iconKind: Wp12PuzzleIconKindSchema.optional(),
  iconKey: z.string().min(1).optional(),
});
export type Wp12PuzzleTemplate = z.infer<typeof Wp12PuzzleTemplateSchema>;

export const Wp12PuzzleTreasureSchema = z.object({
  id: PosInt,
  treasureType: PosInt,
  param1: NonNegInt,
});
export type Wp12PuzzleTreasure = z.infer<typeof Wp12PuzzleTreasureSchema>;

export const Wp12TreasureCodexSeedSchema = z.object({
  params: Wp12PuzzleParamsSchema.nullable(),
  templates: z.array(Wp12PuzzleTemplateSchema),
  treasures: z.array(Wp12PuzzleTreasureSchema),
});
export type Wp12TreasureCodexSeed = z.infer<typeof Wp12TreasureCodexSeedSchema>;

/* -------------------------------------------------------------------------- */
/* 种子文件 Schema：guides                                                     */
/* -------------------------------------------------------------------------- */

export const Wp12SystemTipSchema = z.object({
  id: PosInt,
  level: NonNegInt,
  tipType: NonNegInt,
  desc: z.string().min(1).max(200),
  param: NonNegInt.optional(),
  chapter: NonNegInt.optional(),
  chapterPoint: NonNegInt.optional(),
  idCampaign: NonNegInt.optional(),
  idTroop: NonNegInt.optional(),
  idSkill: NonNegInt.optional(),
});
export type Wp12SystemTip = z.infer<typeof Wp12SystemTipSchema>;

export const Wp12TipIconSchema = z.object({
  id: PosInt,
  idIcon: NonNegInt,
  name: z.string().min(1).max(64),
  texname: z.string().min(1).max(64),
});
export type Wp12TipIcon = z.infer<typeof Wp12TipIconSchema>;

export const Wp12NewbieHelpSchema = z.object({
  id: PosInt,
  name: z.string().min(1).max(64),
  descSimple: z.string().min(1).max(400),
  descDetail: z.string().min(1).max(4000),
  sort: NonNegInt,
  ui: z.string().min(1).max(64).optional(),
  category: NonNegInt.optional(),
});
export type Wp12NewbieHelp = z.infer<typeof Wp12NewbieHelpSchema>;

export const Wp12QuoteSchema = z.object({
  id: PosInt,
  textKey: z.string().min(1).max(32),
  text: z.string().min(1).max(400),
});
export type Wp12Quote = z.infer<typeof Wp12QuoteSchema>;

export const Wp12NewHintSchema = z.object({
  id: PosInt,
  key: z.string().min(1).max(64),
});
export type Wp12NewHint = z.infer<typeof Wp12NewHintSchema>;

export const Wp12GuidesSeedSchema = z.object({
  systemTips: z.array(Wp12SystemTipSchema),
  tipIcons: z.array(Wp12TipIconSchema),
  newbieHelps: z.array(Wp12NewbieHelpSchema),
  quotes: z.array(Wp12QuoteSchema),
  newhints: z.array(Wp12NewHintSchema),
});
export type Wp12GuidesSeed = z.infer<typeof Wp12GuidesSeedSchema>;

/* -------------------------------------------------------------------------- */
/* 种子文件 Schema：storyTriggers                                              */
/* -------------------------------------------------------------------------- */

export const Wp12ScenarioTriggerSchema = z.object({
  id: PosInt,
  name: z.string().min(1).max(32),
  type: z.enum(WP12_TRIGGER_TYPES),
});
export type Wp12ScenarioTrigger = z.infer<typeof Wp12ScenarioTriggerSchema>;

export const Wp12ScenarioTypeSchema = z.object({
  id: PosInt,
  name: z.string().min(1).max(32),
  desc: z.string().max(64),
  param0Type: z.string().max(32).optional(),
  param0Name: z.string().max(32).optional(),
  param1Type: z.string().max(32).optional(),
  param1Name: z.string().max(32).optional(),
  param2Type: z.string().max(32).optional(),
  param2Name: z.string().max(32).optional(),
});
export type Wp12ScenarioType = z.infer<typeof Wp12ScenarioTypeSchema>;

export const Wp12TriggerTokenSchema = z.object({
  triggerTypeId: PosInt,
  triggerType: z.enum(WP12_TRIGGER_TYPES),
  triggerKey: z.string().max(32),
  extra: z.string().max(32).optional(),
});
export type Wp12TriggerToken = z.infer<typeof Wp12TriggerTokenSchema>;

export const Wp12SectionBindingSchema = z.object({
  sectionId: NonNegInt,
  scenarioId: NonNegInt,
  content: z.string().min(1).max(4000),
  layout: NonNegInt,
  section: NonNegInt.optional(),
  generalTemplateId: NonNegInt.optional(),
  triggers: z.array(Wp12TriggerTokenSchema).min(1),
});
export type Wp12SectionBinding = z.infer<typeof Wp12SectionBindingSchema>;

export const Wp12LevelScenarioSchema = z.object({
  scenarioId: PosInt,
  level: PosInt,
  name: z.string().min(1).max(64),
});
export type Wp12LevelScenario = z.infer<typeof Wp12LevelScenarioSchema>;

export const Wp12SpecialScenarioSchema = z.object({
  scenarioId: PosInt,
  name: z.string().min(1).max(64),
  type: z.string().min(1).max(32).optional(),
  typeId: PosInt.optional(),
});
export type Wp12SpecialScenario = z.infer<typeof Wp12SpecialScenarioSchema>;

export const Wp12StoryTriggerSeedSchema = z.object({
  triggers: z.array(Wp12ScenarioTriggerSchema),
  types: z.array(Wp12ScenarioTypeSchema),
  sectionBindings: z.array(Wp12SectionBindingSchema),
  levelScenarios: z.array(Wp12LevelScenarioSchema),
  specialScenarios: z.array(Wp12SpecialScenarioSchema),
});
export type Wp12StoryTriggerSeed = z.infer<typeof Wp12StoryTriggerSeedSchema>;

/* -------------------------------------------------------------------------- */
/* 种子文件 Schema：city                                                       */
/* -------------------------------------------------------------------------- */

export const Wp12BuildingSchema = z.object({
  id: PosInt,
  name: z.string().min(1).max(64),
  type: PosInt,
  modelName: z.string().min(1).max(128),
  limit: NonNegInt,
  automatic: NonNegInt,
  desc: z.string().max(400).optional(),
  icon: NonNegInt.optional(),
  capacity: NonNegInt.optional(),
  openLevel: NonNegInt.optional(),
  area: NonNegInt.optional(),
  buildTime: NonNegInt.optional(),
  interact: z.union([z.boolean(), NonNegInt]).optional(),
  materialConsume: NonNegInt.optional(),
  drawingTips: z.string().max(400).optional(),
});
export type Wp12Building = z.infer<typeof Wp12BuildingSchema>;

export const Wp12BuildingTypeSchema = z.object({
  id: NonNegInt.optional(),
  name: z.string().min(1).max(32),
  desc: z.string().max(64),
});

export const Wp12BuildingAreaSchema = z.object({
  id: PosInt,
  name: z.string().min(1).max(32),
  openLevel: NonNegInt.optional(),
  openGold: NonNegInt.optional(),
  leftArea: NonNegInt.optional(),
  rightArea: NonNegInt.optional(),
  upArea: NonNegInt.optional(),
  bottomArea: NonNegInt.optional(),
  leftScene: NonNegInt.optional(),
  rightScene: NonNegInt.optional(),
  upScene: NonNegInt.optional(),
  bottomScene: NonNegInt.optional(),
});
export type Wp12BuildingArea = z.infer<typeof Wp12BuildingAreaSchema>;

const Wp12BuildingUpgradeSchema = z.object({
  id: NonNegInt.optional(),
  idBuilding: PosInt,
  level: PosInt,
  upgradeCost: NonNegInt,
  productAddition: NonNegInt.optional(),
  time: NonNegInt.optional(),
});
export type Wp12BuildingUpgrade = z.infer<typeof Wp12BuildingUpgradeSchema>;

export const Wp12BuildingProductSchema = z.object({
  id: PosInt,
  name: z.string().min(1).max(32),
  time: NonNegInt,
  idBuilding: PosInt,
  icon: NonNegInt.optional(),
  moneyOutput: NonNegInt.optional(),
  manaConsume: NonNegInt.optional(),
  manaOutput: NonNegInt.optional(),
  enchantOutput: NonNegInt.optional(),
  spiritOutput: NonNegInt.optional(),
  stoneOutput: NonNegInt.optional(),
});
export type Wp12BuildingProduct = z.infer<typeof Wp12BuildingProductSchema>;

export const Wp12BuildingHarvestSchema = z.object({
  id: PosInt,
  times: PosInt,
  cd: NonNegInt.optional(),
  requireLevel: NonNegInt.optional(),
  icon: NonNegInt.optional(),
  materialReturn: NonNegInt.optional(),
});
export type Wp12BuildingHarvest = z.infer<typeof Wp12BuildingHarvestSchema>;

export const Wp12BuildingHarvestTreasureSchema = z.object({
  id: PosInt,
  idBuilding: PosInt,
  treasureType: PosInt,
  param1: NonNegInt,
});
export type Wp12BuildingHarvestTreasure = z.infer<typeof Wp12BuildingHarvestTreasureSchema>;

export const Wp12BuildingInteractDropSchema = z.object({
  id: PosInt,
  idBuilding: PosInt,
  idTreasureType: PosInt,
  param1: NonNegInt,
  ratio: NonNegInt,
});
export type Wp12BuildingInteractDrop = z.infer<typeof Wp12BuildingInteractDropSchema>;

/** 其余 19 张城建表中不直接驱动主流程的行，按宽松对象校验并保留字段。 */
const LooseRowSchema = z.record(z.string(), z.union([z.string(), z.number(), z.boolean()]));
export type Wp12LooseRow = z.infer<typeof LooseRowSchema>;

export const Wp12CityEventSchema = z.object({
  id: PosInt,
  idBuilding: PosInt,
  desc: z.string().min(1).max(200),
  npcDesc: z.string().min(1).max(200),
  assetName: z.string().min(1).max(64),
  npcIcon: NonNegInt,
  randomWeight: NonNegInt,
  level: NonNegInt.optional(),
  waypoint: NonNegInt.optional(),
});
export type Wp12CityEvent = z.infer<typeof Wp12CityEventSchema>;

export const Wp12CityEventStageSchema = z.object({
  id: PosInt,
  idCityEvent: PosInt,
  desc: z.string().min(1).max(400),
  stage: NonNegInt.optional(),
});
export type Wp12CityEventStage = z.infer<typeof Wp12CityEventStageSchema>;

export const Wp12CityEventBranchSchema = z.object({
  id: PosInt,
  cityEvent: PosInt,
  score: NonNegInt,
  desc: z.string().min(1).max(400),
  stage: NonNegInt.optional(),
});
export type Wp12CityEventBranch = z.infer<typeof Wp12CityEventBranchSchema>;

export const Wp12CityEventResultSchema = z.object({
  id: PosInt,
  idCityEvent: PosInt,
  score: NonNegInt,
  desc: z.string().min(1).max(400),
});
export type Wp12CityEventResult = z.infer<typeof Wp12CityEventResultSchema>;

export const Wp12CityEventRewardSchema = z.object({
  id: PosInt,
  idCityEventResult: PosInt,
  type: PosInt,
  param1: NonNegInt,
});
export type Wp12CityEventReward = z.infer<typeof Wp12CityEventRewardSchema>;

export const Wp12CitySeedSchema = z.object({
  buildings: z.array(Wp12BuildingSchema).min(1),
  buildingTypes: z.array(Wp12BuildingTypeSchema),
  areas: z.array(Wp12BuildingAreaSchema),
  islands: z.array(LooseRowSchema),
  floors: z.array(LooseRowSchema),
  defaults: z.array(LooseRowSchema),
  advances: z.array(LooseRowSchema),
  upgrades: z.array(Wp12BuildingUpgradeSchema),
  products: z.array(Wp12BuildingProductSchema),
  harvests: z.array(Wp12BuildingHarvestSchema),
  harvestTreasures: z.array(Wp12BuildingHarvestTreasureSchema),
  quests: z.array(LooseRowSchema),
  returns: z.array(LooseRowSchema),
  uniqueDrawings: z.array(LooseRowSchema),
  drawingDrops: z.array(LooseRowSchema),
  backups: z.array(LooseRowSchema),
  interactDrops: z.array(Wp12BuildingInteractDropSchema),
  monsters: z.array(LooseRowSchema),
  monsterTypes: z.array(LooseRowSchema),
  walkRoutes: z.array(LooseRowSchema),
  cityEvents: z.array(Wp12CityEventSchema).min(1),
  cityEventStages: z.array(Wp12CityEventStageSchema),
  cityEventBranches: z.array(Wp12CityEventBranchSchema),
  cityEventResults: z.array(Wp12CityEventResultSchema),
  cityEventRewards: z.array(Wp12CityEventRewardSchema),
  cityEventParams: z.array(LooseRowSchema),
  cityEventDistributes: z.array(LooseRowSchema),
});
export type Wp12CitySeed = z.infer<typeof Wp12CitySeedSchema>;

/* -------------------------------------------------------------------------- */
/* 种子文件 Schema：patrol & treasureKinds                                     */
/* -------------------------------------------------------------------------- */

export const Wp12PatrolEventSchema = z.object({
  id: PosInt,
  name: z.string().min(1).max(64),
  desc: z.string().min(1).max(400),
  weight: NonNegInt.optional(),
  choice1: z.string().min(1).max(200),
  choice2: z.string().min(1).max(200),
  fightDifficulty1: NonNegInt.optional(),
  fightDifficulty2: NonNegInt.optional(),
  awardKind1: z.string().min(1).max(64),
  awardKind2: z.string().min(1).max(64),
  awardFormula1: z.string().min(1).max(64),
  awardFormula2: z.string().min(1).max(64),
});
export type Wp12PatrolEvent = z.infer<typeof Wp12PatrolEventSchema>;

export const Wp12AreaPatrolBonusSchema = z.object({
  id: PosInt,
  idTreasureType: PosInt,
  baseValue: NonNegInt,
  levelValue: NonNegInt,
});
export type Wp12AreaPatrolBonus = z.infer<typeof Wp12AreaPatrolBonusSchema>;

export const Wp12SpecialCardSchema = z.object({
  id: PosInt,
  name: z.string().min(1).max(64),
  awardValue: z.string().min(1).max(64),
  awardKind: z.enum(WP12_FLIP_KINDS),
  drawedCards: NonNegInt,
  chance1: NonNegInt.optional(),
  chance2: NonNegInt.optional(),
  chance3: NonNegInt.optional(),
});
export type Wp12SpecialCard = z.infer<typeof Wp12SpecialCardSchema>;

export const Wp12PatrolSeedSchema = z.object({
  events: z.array(Wp12PatrolEventSchema),
  areaBonuses: z.array(Wp12AreaPatrolBonusSchema),
  specialCards: z.array(Wp12SpecialCardSchema),
});
export type Wp12PatrolSeed = z.infer<typeof Wp12PatrolSeedSchema>;

export const Wp12TreasureKindSchema = z.object({
  id: PosInt,
  name: z.string().min(1).max(64),
  desc: z.string().max(128),
  type: NonNegInt,
  researchType: NonNegInt,
  researchValue: NonNegInt,
  tooltip: z.string().max(200).optional(),
});
export type Wp12TreasureKind = z.infer<typeof Wp12TreasureKindSchema>;

export const Wp12MetaSchema = z.object({
  version: PosInt,
  generatedBy: z.string().min(1).max(128),
  source: z.string().min(1).max(128),
  tableCounts: z.record(z.string(), NonNegInt),
  totalTableRows: NonNegInt,
  serializedCounts: z.record(z.string(), NonNegInt),
  skippedRows: z.record(z.string(), NonNegInt),
  unparsedTriggerStrings: NonNegInt,
  missing: z.array(z.string()),
  derivedNotes: z.record(z.string(), z.string()),
});
export type Wp12Meta = z.infer<typeof Wp12MetaSchema>;

export const Wp12ContentFileSchema = z
  .object({
    meta: Wp12MetaSchema,
    treasureCodex: Wp12TreasureCodexSeedSchema,
    guides: Wp12GuidesSeedSchema,
    storyTriggers: Wp12StoryTriggerSeedSchema,
    city: Wp12CitySeedSchema,
    patrol: Wp12PatrolSeedSchema,
    treasureKinds: z.array(Wp12TreasureKindSchema),
  })
  .superRefine((file, ctx) => {
    for (const table of WP12_TABLE_NAMES) {
      if (!(table in file.meta.tableCounts)) {
        ctx.addIssue({
          code: 'custom',
          path: ['meta', 'tableCounts', table],
          message: `meta.tableCounts 缺少 WP12 表 ${table}`,
        });
      }
    }
  });
export type Wp12ContentFile = z.infer<typeof Wp12ContentFileSchema>;

/* -------------------------------------------------------------------------- */
/* 通用 API 视图                                                               */
/* -------------------------------------------------------------------------- */

const RewardBundleFields = {
  rewards: z.array(RewardSchema),
  unmapped: z.array(
    z.object({
      treasureType: NonNegInt,
      name: z.string().max(64),
      amount: NonNegInt,
    }),
  ),
};

export const Wp12WalletSchema = z.object({
  copper: NonNegInt,
  gold: NonNegInt,
  spirit: NonNegInt,
  stamina: NonNegInt,
  friendship: NonNegInt,
  exp: NonNegInt,
  level: PosInt,
});
export type Wp12Wallet = z.infer<typeof Wp12WalletSchema>;

export const Wp12CityMaterialsSchema = z.object({
  buildingDrawing: NonNegInt,
  buildingMaterial: NonNegInt,
});
export type Wp12CityMaterials = z.infer<typeof Wp12CityMaterialsSchema>;

/* -------------------------------------------------------------------------- */
/* GET /wp12/content                                                          */
/* -------------------------------------------------------------------------- */

export const Wp12CityBuildingViewSchema = z.object({
  id: PosInt,
  name: z.string(),
  type: PosInt,
  typeName: z.string(),
  icon: NonNegInt.nullable(),
  modelName: z.string(),
  limit: NonNegInt,
  openLevel: NonNegInt,
  area: NonNegInt.nullable(),
  buildTime: NonNegInt.nullable(),
  materialConsume: NonNegInt.nullable(),
  buildCost: NonNegInt,
  interact: z.boolean(),
  desc: z.string().nullable(),
});
export type Wp12CityBuildingView = z.infer<typeof Wp12CityBuildingViewSchema>;

export const Wp12AreaViewSchema = z.object({
  id: PosInt,
  name: z.string(),
  openLevel: NonNegInt,
  openGold: NonNegInt,
  unlocked: z.boolean(),
});
export type Wp12AreaView = z.infer<typeof Wp12AreaViewSchema>;

export const Wp12CodexTemplateViewSchema = z.object({
  id: PosInt,
  size: PosInt,
  quality: NonNegInt,
  saleRate: NonNegInt,
  param0: PosInt.optional(),
  param1: NonNegInt.optional(),
  treasureType: PosInt.optional(),
  requireDays: NonNegInt.optional(),
  displayName: z.string().min(1).optional(),
  iconKind: Wp12PuzzleIconKindSchema.optional(),
  iconKey: z.string().min(1).optional(),
  pieces: NonNegInt,
  unlocked: z.boolean(),
});
export type Wp12CodexTemplateView = z.infer<typeof Wp12CodexTemplateViewSchema>;

export const Wp12CodexTreasureViewSchema = z.object({
  id: PosInt,
  treasureType: PosInt,
  treasureName: z.string(),
  param1: NonNegInt,
  requiredCompleted: NonNegInt,
  unlocked: z.boolean(),
  claimed: z.boolean(),
});
export type Wp12CodexTreasureView = z.infer<typeof Wp12CodexTreasureViewSchema>;

export const Wp12ContentOverviewResponseSchema = z.object({
  meta: Wp12MetaSchema.pick({
    tableCounts: true,
    totalTableRows: true,
    serializedCounts: true,
    skippedRows: true,
    missing: true,
  }),
  puzzle: z.object({
    params: Wp12PuzzleParamsSchema,
    templates: z.array(Wp12PuzzleTemplateSchema),
    treasures: z.array(Wp12PuzzleTreasureSchema),
  }),
  guides: Wp12GuidesSeedSchema,
  storyTriggers: z.object({
    triggers: z.array(Wp12ScenarioTriggerSchema),
    types: z.array(Wp12ScenarioTypeSchema),
    levelScenarios: z.array(Wp12LevelScenarioSchema),
    specialScenarios: z.array(Wp12SpecialScenarioSchema),
    bindingCount: NonNegInt,
  }),
  city: z.object({
    buildingCount: NonNegInt,
    buildings: z.array(Wp12CityBuildingViewSchema).max(60),
    buildingTypes: z.array(Wp12BuildingTypeSchema),
    areas: z.array(Wp12BuildingAreaSchema),
    eventCount: NonNegInt,
    interactDropCount: NonNegInt,
    productCount: NonNegInt,
  }),
  patrol: Wp12PatrolSeedSchema,
  treasureKinds: z.array(Wp12TreasureKindSchema),
});
export type Wp12ContentOverviewResponse = z.infer<typeof Wp12ContentOverviewResponseSchema>;

/* -------------------------------------------------------------------------- */
/* 珍宝图鉴 / 拼图                                                             */
/* -------------------------------------------------------------------------- */

export const Wp12CodexStateResponseSchema = z.object({
  params: Wp12PuzzleParamsSchema,
  templates: z.array(Wp12CodexTemplateViewSchema),
  treasures: z.array(Wp12CodexTreasureViewSchema),
  completedCount: NonNegInt,
  claimedRewardIds: z.array(PosInt),
  wallet: Wp12WalletSchema,
});
export type Wp12CodexStateResponse = z.infer<typeof Wp12CodexStateResponseSchema>;

export const Wp12CodexDrawRequestSchema = z.object({
  currency: z.enum(WP12_PUZZLE_CURRENCIES),
  templateId: PosInt.optional(),
});
export type Wp12CodexDrawRequest = z.infer<typeof Wp12CodexDrawRequestSchema>;

export const Wp12CodexDrawResponseSchema = z.object({
  currency: z.enum(WP12_PUZZLE_CURRENCIES),
  cost: NonNegInt,
  template: Wp12CodexTemplateViewSchema,
  duplicate: z.boolean(),
  unlockedNow: z.boolean(),
  completedCount: NonNegInt,
  wallet: Wp12WalletSchema,
});
export type Wp12CodexDrawResponse = z.infer<typeof Wp12CodexDrawResponseSchema>;

export const Wp12CodexClaimRequestSchema = z.object({
  rewardId: PosInt,
});
export type Wp12CodexClaimRequest = z.infer<typeof Wp12CodexClaimRequestSchema>;

export const Wp12CodexClaimResponseSchema = z.object({
  rewardId: PosInt,
  completedCount: NonNegInt,
  claimedAt: NonNegInt,
  ...RewardBundleFields,
  wallet: Wp12WalletSchema,
});
export type Wp12CodexClaimResponse = z.infer<typeof Wp12CodexClaimResponseSchema>;

/* -------------------------------------------------------------------------- */
/* 引导（解锁预告 / 变强指引 / 名言 / 战斗内引导）                             */
/* -------------------------------------------------------------------------- */

export const Wp12UnlockTipViewSchema = z.object({
  id: PosInt,
  desc: z.string(),
  level: NonNegInt,
  tipType: NonNegInt,
  param: NonNegInt.optional(),
  chapter: NonNegInt.optional(),
  chapterPoint: NonNegInt.optional(),
  idCampaign: NonNegInt.optional(),
  idTroop: NonNegInt.optional(),
  idSkill: NonNegInt.optional(),
  icon: z.string().nullable(),
  iconTex: z.string().nullable(),
  unlocked: z.boolean(),
  seen: z.boolean(),
});
export type Wp12UnlockTipView = z.infer<typeof Wp12UnlockTipViewSchema>;

export const Wp12GrowthGuideViewSchema = z.object({
  id: PosInt,
  name: z.string(),
  descSimple: z.string(),
  descDetail: z.string(),
  sort: NonNegInt,
  category: NonNegInt.nullable(),
  ui: z.string().nullable(),
  targetModal: z.enum(WP12_GUIDE_TARGETS),
  targetLabel: z.string(),
});
export type Wp12GrowthGuideView = z.infer<typeof Wp12GrowthGuideViewSchema>;

export const Wp12NewHintViewSchema = z.object({
  id: PosInt,
  key: z.string(),
  label: z.string(),
});

export const Wp12BattleGuideViewSchema = z.object({
  sectionId: NonNegInt,
  scenarioId: NonNegInt,
  triggerTypes: z.array(z.enum(WP12_TRIGGER_TYPES)),
  text: z.string(),
});

export const Wp12GuidesResponseSchema = z.object({
  playerLevel: PosInt,
  tips: z.array(Wp12UnlockTipViewSchema),
  nextTip: Wp12UnlockTipViewSchema.nullable(),
  tipIcons: z.array(Wp12TipIconSchema),
  newbieHelps: z.array(Wp12GrowthGuideViewSchema),
  recommendedHelps: z.array(Wp12GrowthGuideViewSchema),
  quotes: z.array(Wp12QuoteSchema),
  newhints: z.array(Wp12NewHintViewSchema),
  battleGuides: z.array(Wp12BattleGuideViewSchema),
  seenTipIds: z.array(PosInt),
});
export type Wp12GuidesResponse = z.infer<typeof Wp12GuidesResponseSchema>;

export const Wp12TipSeenRequestSchema = z.object({
  tipId: PosInt,
});
export type Wp12TipSeenRequest = z.infer<typeof Wp12TipSeenRequestSchema>;

export const Wp12TipSeenResponseSchema = z.object({
  seenTipIds: z.array(PosInt),
});
export type Wp12TipSeenResponse = z.infer<typeof Wp12TipSeenResponseSchema>;

/* -------------------------------------------------------------------------- */
/* 剧情触发器                                                                  */
/* -------------------------------------------------------------------------- */

export const Wp12StoryProgressItemSchema = z.object({
  triggerType: z.enum(WP12_TRIGGER_TYPES),
  triggerKey: z.string(),
  count: NonNegInt,
  lastTriggeredAt: NonNegInt,
});
export type Wp12StoryProgressItem = z.infer<typeof Wp12StoryProgressItemSchema>;

export const Wp12StoryUnlockedSectionSchema = z.object({
  scenarioId: NonNegInt,
  sectionId: NonNegInt,
  triggerType: z.string(),
  triggerKey: z.string(),
});
export type Wp12StoryUnlockedSection = z.infer<typeof Wp12StoryUnlockedSectionSchema>;

export const Wp12StoryStateResponseSchema = z.object({
  triggers: z.array(Wp12ScenarioTriggerSchema),
  types: z.array(Wp12ScenarioTypeSchema),
  levelScenarios: z.array(Wp12LevelScenarioSchema),
  specialScenarios: z.array(Wp12SpecialScenarioSchema),
  bindingCount: NonNegInt,
  bindings: z.array(Wp12SectionBindingSchema),
  progress: z.array(Wp12StoryProgressItemSchema),
  unlockedScenarioIds: z.array(NonNegInt),
  unlockedSections: z.array(Wp12StoryUnlockedSectionSchema),
});
export type Wp12StoryStateResponse = z.infer<typeof Wp12StoryStateResponseSchema>;

export const Wp12StoryAdvanceRequestSchema = z.object({
  triggerType: z.enum(WP12_TRIGGER_TYPES),
  triggerKey: z.string().min(1).max(64),
});
export type Wp12StoryAdvanceRequest = z.infer<typeof Wp12StoryAdvanceRequestSchema>;

export const Wp12StoryAdvanceResponseSchema = z.object({
  triggerType: z.enum(WP12_TRIGGER_TYPES),
  triggerKey: z.string(),
  firstTime: z.boolean(),
  matchedSectionIds: z.array(NonNegInt),
  matchedScenarioIds: z.array(NonNegInt),
  leveledScenarioIds: z.array(NonNegInt),
  unlockedScenarioIds: z.array(NonNegInt),
  progress: z.array(Wp12StoryProgressItemSchema),
});
export type Wp12StoryAdvanceResponse = z.infer<typeof Wp12StoryAdvanceResponseSchema>;

/* -------------------------------------------------------------------------- */
/* 主城建筑 / 产出 / 收获                                                       */
/* -------------------------------------------------------------------------- */

export const Wp12PlacedBuildingSchema = z.object({
  id: PosInt,
  buildingId: PosInt,
  name: z.string(),
  type: PosInt,
  /** 原版主城模型资源名（如 capital0/zc_fudi），供 3D 主城按 WP12 状态投影建筑 */
  modelName: z.string(),
  areaId: PosInt,
  level: PosInt,
  nextLevel: PosInt.nullable(),
  nextUpgradeCost: NonNegInt.nullable(),
  productIds: z.array(PosInt),
  lastProducedAt: NonNegInt,
  lastHarvestAt: NonNegInt,
  createdAt: NonNegInt,
  updatedAt: NonNegInt,
});
export type Wp12PlacedBuilding = z.infer<typeof Wp12PlacedBuildingSchema>;

export const Wp12CityEventOptionSchema = z.object({
  branchId: PosInt,
  desc: z.string(),
  score: NonNegInt,
});

export const Wp12CityEventViewSchema = z.object({
  instanceId: PosInt,
  eventId: PosInt,
  desc: z.string(),
  npcDesc: z.string(),
  assetName: z.string(),
  buildingGroup: PosInt,
  stageIndex: NonNegInt,
  stageCount: PosInt,
  stageDesc: z.string(),
  score: NonNegInt,
  status: z.enum(WP12_CITY_EVENT_STATUSES),
  options: z.array(Wp12CityEventOptionSchema),
  chosenBranchIds: z.array(PosInt),
  result: z
    .object({
      id: PosInt,
      desc: z.string(),
      score: NonNegInt,
    })
    .nullable(),
  startedAt: NonNegInt,
  updatedAt: NonNegInt,
});
export type Wp12CityEventView = z.infer<typeof Wp12CityEventViewSchema>;

export const Wp12CityStateResponseSchema = z.object({
  playerLevel: PosInt,
  wallet: Wp12WalletSchema,
  materials: Wp12CityMaterialsSchema,
  areas: z.array(Wp12AreaViewSchema),
  buildings: z.array(Wp12CityBuildingViewSchema),
  placed: z.array(Wp12PlacedBuildingSchema),
  activeEvent: Wp12CityEventViewSchema.nullable(),
  completedEventCount: NonNegInt,
  harvestCooldownSec: NonNegInt,
  buildingTypeNames: z.record(z.string(), z.string()),
});
export type Wp12CityStateResponse = z.infer<typeof Wp12CityStateResponseSchema>;

export const Wp12CityBuildRequestSchema = z.object({
  buildingId: PosInt,
  areaId: PosInt.optional(),
});
export type Wp12CityBuildRequest = z.infer<typeof Wp12CityBuildRequestSchema>;

export const Wp12AreaUnlockResponseSchema = z.object({
  area: Wp12AreaViewSchema,
  goldSpent: NonNegInt,
  wallet: Wp12WalletSchema,
});
export type Wp12AreaUnlockResponse = z.infer<typeof Wp12AreaUnlockResponseSchema>;

export const Wp12CityBuildResponseSchema = z.object({
  placed: Wp12PlacedBuildingSchema,
  copperSpent: NonNegInt,
  materialSpent: NonNegInt,
  wallet: Wp12WalletSchema,
  materials: Wp12CityMaterialsSchema,
});
export type Wp12CityBuildResponse = z.infer<typeof Wp12CityBuildResponseSchema>;

export const Wp12CityUpgradeResponseSchema = z.object({
  placed: Wp12PlacedBuildingSchema,
  copperSpent: NonNegInt,
  wallet: Wp12WalletSchema,
});
export type Wp12CityUpgradeResponse = z.infer<typeof Wp12CityUpgradeResponseSchema>;

export const Wp12CityProduceRequestSchema = z.object({
  productId: PosInt.optional(),
});
export type Wp12CityProduceRequest = z.infer<typeof Wp12CityProduceRequestSchema>;

export const Wp12CityProduceResponseSchema = z.object({
  placed: Wp12PlacedBuildingSchema,
  productId: PosInt,
  productName: z.string(),
  manaSpent: NonNegInt,
  readyAt: NonNegInt,
  ...RewardBundleFields,
  wallet: Wp12WalletSchema,
});
export type Wp12CityProduceResponse = z.infer<typeof Wp12CityProduceResponseSchema>;

export const Wp12CityHarvestResponseSchema = z.object({
  placed: Wp12PlacedBuildingSchema,
  dropId: PosInt,
  treasureName: z.string(),
  cooldownSec: NonNegInt,
  ...RewardBundleFields,
  wallet: Wp12WalletSchema,
});
export type Wp12CityHarvestResponse = z.infer<typeof Wp12CityHarvestResponseSchema>;

export const Wp12CityEventStartRequestSchema = z.object({
  buildingGroup: PosInt.optional(),
});
export type Wp12CityEventStartRequest = z.infer<typeof Wp12CityEventStartRequestSchema>;

export const Wp12CityEventStartResponseSchema = z.object({
  event: Wp12CityEventViewSchema,
});
export type Wp12CityEventStartResponse = z.infer<typeof Wp12CityEventStartResponseSchema>;

export const Wp12CityEventChooseRequestSchema = z.object({
  branchId: PosInt,
});
export type Wp12CityEventChooseRequest = z.infer<typeof Wp12CityEventChooseRequestSchema>;

export const Wp12CityEventChooseResponseSchema = z.object({
  event: Wp12CityEventViewSchema,
  completed: z.boolean(),
  ...RewardBundleFields,
  wallet: Wp12WalletSchema,
});
export type Wp12CityEventChooseResponse = z.infer<typeof Wp12CityEventChooseResponseSchema>;

/* -------------------------------------------------------------------------- */
/* 巡查 / 翻牌                                                                 */
/* -------------------------------------------------------------------------- */

export const Wp12PatrolSessionViewSchema = z.object({
  id: PosInt,
  eventId: PosInt,
  eventName: z.string(),
  desc: z.string(),
  choices: z.array(
    z.object({
      choice: z.union([z.literal(1), z.literal(2)]),
      text: z.string(),
      awardKind: z.string(),
      formula: z.string(),
      fightDifficulty: NonNegInt.nullable(),
    }),
  ),
  status: z.enum(WP12_PATROL_STATUSES),
  choice: z.union([z.literal(1), z.literal(2)]).nullable(),
  rewardAmount: NonNegInt.nullable(),
  rewardKind: z.string().nullable(),
  won: z.boolean().nullable(),
  battleReplayId: z.string().nullable(),
  startedAt: NonNegInt,
  resolvedAt: NonNegInt.nullable(),
});
export type Wp12PatrolSessionView = z.infer<typeof Wp12PatrolSessionViewSchema>;

export const Wp12FlipStateViewSchema = z.object({
  dateKey: z.string(),
  freeSlots: NonNegInt,
  boughtSlots: NonNegInt,
  usedSlots: NonNegInt,
  remainingSlots: NonNegInt,
  refreshes: NonNegInt,
  drawsByKind: z.object({
    mana: NonNegInt,
    money: NonNegInt,
    enchant: NonNegInt,
  }),
  drawedSinceSpecial: z.object({
    mana: NonNegInt,
    money: NonNegInt,
    enchant: NonNegInt,
  }),
  nextBuyCost: NonNegInt,
  buyLimit: NonNegInt,
  dailyFreeSlots: NonNegInt,
});
export type Wp12FlipStateView = z.infer<typeof Wp12FlipStateViewSchema>;

export const Wp12PatrolStateResponseSchema = z.object({
  events: z.array(Wp12PatrolEventSchema),
  areaBonuses: z.array(Wp12AreaPatrolBonusSchema),
  areaBonusValues: z.array(
    z.object({
      id: PosInt,
      idTreasureType: PosInt,
      value: NonNegInt,
    }),
  ),
  specialCards: z.array(Wp12SpecialCardSchema),
  activeSession: Wp12PatrolSessionViewSchema.nullable(),
  recentSessions: z.array(Wp12PatrolSessionViewSchema),
  flip: Wp12FlipStateViewSchema,
  wallet: Wp12WalletSchema,
  /** Wave 6C T6C-1：巡查槽位状态（配置文件缺失时省略，保持旧行为）。 */
  patrolSlots: Wave6cPatrolSlotsViewSchema.optional(),
  /** Wave 6C T6C-1：练功房特训/特训符状态（配置文件缺失时省略，保持旧行为）。 */
  training: Wave6cTrainingStateSchema.optional(),
});
export type Wp12PatrolStateResponse = z.infer<typeof Wp12PatrolStateResponseSchema>;

export const Wp12PatrolStartRequestSchema = z.object({}).default({});
export type Wp12PatrolStartRequest = z.infer<typeof Wp12PatrolStartRequestSchema>;

export const Wp12PatrolStartResponseSchema = z.object({
  session: Wp12PatrolSessionViewSchema,
});
export type Wp12PatrolStartResponse = z.infer<typeof Wp12PatrolStartResponseSchema>;

export const Wp12PatrolChooseRequestSchema = z.object({
  sessionId: PosInt,
  choice: z.union([z.literal(1), z.literal(2)]),
});
export type Wp12PatrolChooseRequest = z.infer<typeof Wp12PatrolChooseRequestSchema>;

export const Wp12PatrolChooseResponseSchema = z.object({
  session: Wp12PatrolSessionViewSchema,
  rewardKind: z.string(),
  rewardAmount: NonNegInt,
  won: z.boolean().nullable(),
  battleReport: BattleReportSchema.nullable(),
  replayId: z.string().nullable(),
  ...RewardBundleFields,
  wallet: Wp12WalletSchema,
});
export type Wp12PatrolChooseResponse = z.infer<typeof Wp12PatrolChooseResponseSchema>;

export const Wp12FlipDrawRequestSchema = z.object({
  kind: z.enum(WP12_FLIP_KINDS),
});
export type Wp12FlipDrawRequest = z.infer<typeof Wp12FlipDrawRequestSchema>;

export const Wp12FlipDrawResponseSchema = z.object({
  state: Wp12FlipStateViewSchema,
  card: z.object({
    id: PosInt,
    name: z.string(),
    awardKind: z.enum(WP12_FLIP_KINDS),
    awardValue: z.string(),
    value: NonNegInt,
  }),
  tier: z.union([z.literal(1), z.literal(2), z.literal(3)]),
  special: z.boolean(),
  ...RewardBundleFields,
  wallet: Wp12WalletSchema,
});
export type Wp12FlipDrawResponse = z.infer<typeof Wp12FlipDrawResponseSchema>;

export const Wp12FlipBuyResponseSchema = z.object({
  state: Wp12FlipStateViewSchema,
  copperSpent: NonNegInt,
  wallet: Wp12WalletSchema,
});
export type Wp12FlipBuyResponse = z.infer<typeof Wp12FlipBuyResponseSchema>;

export const Wp12FlipRefreshResponseSchema = z.object({
  state: Wp12FlipStateViewSchema,
  wallet: Wp12WalletSchema,
});
export type Wp12FlipRefreshResponse = z.infer<typeof Wp12FlipRefreshResponseSchema>;

/* -------------------------------------------------------------------------- */
/* 好友主城交互                                                                */
/* -------------------------------------------------------------------------- */

export const Wp12FriendCapitalResponseSchema = z.object({
  playerId: IdSchema,
  name: z.string().min(1).max(64),
  level: PosInt,
  placed: z.array(
    z.object({
      buildingId: PosInt,
      name: z.string(),
      level: PosInt,
      areaId: PosInt,
    }),
  ),
});
export type Wp12FriendCapitalResponse = z.infer<typeof Wp12FriendCapitalResponseSchema>;

export const Wp12FriendInteractRequestSchema = z.object({
  buildingId: PosInt,
});
export type Wp12FriendInteractRequest = z.infer<typeof Wp12FriendInteractRequestSchema>;

export const Wp12FriendInteractResponseSchema = z.object({
  hostPlayerId: IdSchema,
  buildingId: PosInt,
  dateKey: z.string(),
  dropId: PosInt,
  treasureName: z.string(),
  amount: NonNegInt,
  ...RewardBundleFields,
  wallet: Wp12WalletSchema,
});
export type Wp12FriendInteractResponse = z.infer<typeof Wp12FriendInteractResponseSchema>;

/** 奖励类型集合导出，供纯函数与测试断言使用。 */
export const WP12_SUPPORTED_REWARD_TYPES = REWARD_TYPES;
