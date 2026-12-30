/**
 * Phase 9.5 WP3 — 原版灵兽系统配置与 API 契约（单一数据源）。
 *
 * 配置文件：data/tables/seed/spirits-parity.json（由 scripts/extract/build-spirits-parity.py 幂等生成）。
 * 覆盖原版 25 张灵兽相关表；所有数值/映射均来自原版设备热更解码 JSON（js-origin/extracted/tables/device），不在前端硬编码。
 */
import { z } from 'zod';
import { BUFF_TYPES } from '../types/enums.js';
import { BattleReportSchema, BattleSpiritSkillSchema } from '../battle/types.js';

export const SPIRIT_MAX_TIER = 10 as const;
export const SPIRIT_MAX_LEVEL = 100 as const;
export const SPIRIT_SLOT_COUNT = 5 as const;
export const SPIRIT_FRUIT_TYPE_COUNT = 5 as const;

const NonNegInt = z.number().int().min(0);
const PositiveInt = z.number().int().positive();

/* -------------------------------------------------------------------------- */
/* 配置表 Schema                                                                */
/* -------------------------------------------------------------------------- */

export const SpiritBeastRowSchema = z.object({
  id: PositiveInt.max(SPIRIT_MAX_TIER),
  name: z.string().min(1),
  icon: NonNegInt,
  modelName: z.string().min(1),
});
export type SpiritBeastRow = z.infer<typeof SpiritBeastRowSchema>;

export const SpiritEvolutionRowSchema = z.object({
  level: PositiveInt.max(SPIRIT_MAX_TIER),
  beastId: PositiveInt.max(SPIRIT_MAX_TIER),
  skillId: PositiveInt.nullish(),
  value: NonNegInt,
});

export const ExpRequireSpiritRowSchema = z.object({
  level: PositiveInt.max(SPIRIT_MAX_LEVEL),
  exp: NonNegInt,
});

export const SpiritTrainingRowSchema = z.object({
  id: PositiveInt,
  type: PositiveInt,
  expMin: NonNegInt,
  expMax: NonNegInt,
  doubleRatio: NonNegInt,
  criticalRatio: NonNegInt,
  bigCriticalRatio: NonNegInt,
});

export const SpiritBeastAwardRowSchema = z.object({
  rank: PositiveInt.max(SPIRIT_MAX_TIER),
  money: NonNegInt,
  reputation: NonNegInt,
  enchantStone: NonNegInt,
  blackFruit: NonNegInt,
});

export const SpiritSkillTypeRowSchema = z.object({
  id: PositiveInt.max(43),
  name: z.string().min(1),
  sortId: NonNegInt,
});

export const SpiritEnergyTemplateRowSchema = z.object({
  level: PositiveInt.max(10),
  needDragonSoul: NonNegInt,
  cost: PositiveInt,
  requireLevel: PositiveInt.nullish(),
});
export type SpiritEnergyTemplateRow = z.infer<typeof SpiritEnergyTemplateRowSchema>;

export const SpiritSkillRowSchema = BattleSpiritSkillSchema.extend({
  skillTypeName: z.string().min(1),
  /** 原版领悟等级（数据范围 1..13；实际可学阶数按 min(10, comprehendLevel) 判定） */
  comprehendLevel: PositiveInt.max(20),
  nextId: PositiveInt.nullish(),
  buyable: z.boolean(),
  price: NonNegInt.nullish(),
  spiritFruit: z.boolean(),
  needTreasureLevel: NonNegInt.nullish(),
  needExp: NonNegInt.nullish(),
  lateMove: z.boolean(),
  isNew: z.boolean(),
  beforeOldSkill: z.boolean(),
  rawSkillType: z.number().int(),
  rawDamageType: z.number().int(),
  rawTargetSelect: z.number().int(),
  rawAttackAreaType: z.number().int(),
  rawBuffId: z.number().int().nullish(),
  rawBufferHitrate: z.number().min(0),
});
export type SpiritSkillRow = z.infer<typeof SpiritSkillRowSchema>;

export const CampaignSpiritBeastRowSchema = z.object({
  id: PositiveInt,
  campaignId: PositiveInt.nullish(),
  troop: PositiveInt.nullish(),
  level: PositiveInt,
  beastId: PositiveInt.max(SPIRIT_MAX_TIER),
  beastName: z.string(),
  skills: z.array(PositiveInt).max(SPIRIT_SLOT_COUNT),
  specs: z.array(PositiveInt).max(3),
  altSkills: z.array(PositiveInt).max(SPIRIT_SLOT_COUNT),
});
export type CampaignSpiritBeastRow = z.infer<typeof CampaignSpiritBeastRowSchema>;

export const SkytowerSpiritBeastRowSchema = z.object({
  id: PositiveInt,
  templateId: PositiveInt,
  floor: PositiveInt,
  level: PositiveInt,
  beastId: PositiveInt.max(SPIRIT_MAX_TIER),
  beastName: z.string(),
  skills: z.array(PositiveInt).max(SPIRIT_SLOT_COUNT),
});
export type SkytowerSpiritBeastRow = z.infer<typeof SkytowerSpiritBeastRowSchema>;

export const EarthpavilionSpiritBeastRowSchema = z.object({
  id: PositiveInt,
  spiritBeastId: PositiveInt,
});

export const SpiritFruitTypeRowSchema = z.object({
  id: PositiveInt.max(SPIRIT_FRUIT_TYPE_COUNT),
  name: z.string().min(1),
});

export const SpiritFruitSkillRowSchema = z.object({
  id: PositiveInt,
  fruitType: PositiveInt.max(SPIRIT_FRUIT_TYPE_COUNT),
  skillType: PositiveInt.max(43),
  levelCap: PositiveInt.nullish(),
  ratio: PositiveInt.nullish(),
});

export const SpiritFruitSpecRowSchema = z.object({
  id: PositiveInt,
  fruitType: PositiveInt.max(SPIRIT_FRUIT_TYPE_COUNT),
  specType: PositiveInt.max(8),
  exp: NonNegInt,
  ratio: NonNegInt,
  crit: NonNegInt,
});
export type SpiritFruitSpecRow = z.infer<typeof SpiritFruitSpecRowSchema>;

export const SpiritFruitTransformRowSchema = z.object({
  id: PositiveInt,
  source: PositiveInt.max(SPIRIT_FRUIT_TYPE_COUNT),
  target: PositiveInt.max(SPIRIT_FRUIT_TYPE_COUNT),
  ratio: PositiveInt.nullish(),
});
export type SpiritFruitTransformRow = z.infer<typeof SpiritFruitTransformRowSchema>;

export const SpiritSpecTypeRowSchema = z.object({
  id: PositiveInt.max(8),
  type: z.string().min(1),
  spec: z.string().min(1),
  desc: z.string().min(1),
  unlockSpiritLevel: NonNegInt,
  levelCap: PositiveInt,
  unlockSpecType: PositiveInt.nullish(),
  unlockSpecLevel: PositiveInt.nullish(),
  unlockCharLevel: PositiveInt.nullish(),
});
export type SpiritSpecTypeRow = z.infer<typeof SpiritSpecTypeRowSchema>;

export const SpiritSpecRowSchema = z.object({
  id: PositiveInt,
  param: z.number().min(0),
});

export const SpiritSpecExpRowSchema = z.object({
  level: PositiveInt.max(SPIRIT_MAX_LEVEL),
  exp: NonNegInt,
});

export const SpiritAscendCampaignRowSchema = z.object({
  id: PositiveInt,
  campaignId: PositiveInt,
  skillId: PositiveInt.nullish(),
  chance: NonNegInt.nullish(),
});
export type SpiritAscendCampaignRow = z.infer<typeof SpiritAscendCampaignRowSchema>;

export const SpiritAscendSalaryRowSchema = z.object({
  id: PositiveInt,
  campaignId: PositiveInt.nullish(),
  treasureType: PositiveInt,
  param1: NonNegInt,
});

export const SpiritCostStepRowSchema = z.object({
  times: PositiveInt,
  cost: NonNegInt,
});

export const SpiritSkillUpgradeChanceRowSchema = z.object({
  id: PositiveInt,
  chance: NonNegInt,
  exp: NonNegInt,
});

export const SpiritSkillUpgradeTreasureRowSchema = z.object({
  treasureLevel: PositiveInt,
  treasureType: PositiveInt,
});

export const SpiritExchangeRowSchema = z.object({
  id: PositiveInt,
  price: PositiveInt,
});

export const SpiritsParityDataSchema = z.object({
  meta: z.object({
    source: z.string().min(1),
    sourceSha256: z.string().regex(/^[0-9a-f]{64}$/),
    spiritTableCount: PositiveInt,
    tableCounts: z.record(z.string(), NonNegInt),
  }),
  spiritBeasts: z.array(SpiritBeastRowSchema).min(SPIRIT_MAX_TIER),
  spirits: z.array(SpiritEvolutionRowSchema).min(SPIRIT_MAX_TIER),
  expRequireSpirits: z.array(ExpRequireSpiritRowSchema).min(SPIRIT_MAX_LEVEL),
  spiritTrainings: z.array(SpiritTrainingRowSchema).min(1),
  spiritBeastAwards: z.array(SpiritBeastAwardRowSchema).min(1),
  spiritSkillTypes: z.array(SpiritSkillTypeRowSchema).min(43),
  spiritSkillEnergyTemplates: z.array(SpiritEnergyTemplateRowSchema).min(10),
  spiritSkills: z.array(SpiritSkillRowSchema).min(365),
  campaignSpiritBeasts: z.array(CampaignSpiritBeastRowSchema).min(941),
  skytowerSpiritBeasts: z.array(SkytowerSpiritBeastRowSchema).min(50),
  earthpavilionSpiritBeasts: z.array(EarthpavilionSpiritBeastRowSchema).min(5),
  spiritFruitTypes: z.array(SpiritFruitTypeRowSchema).min(SPIRIT_FRUIT_TYPE_COUNT),
  spiritFruitSkills: z.array(SpiritFruitSkillRowSchema).min(100),
  spiritFruitSpecs: z.array(SpiritFruitSpecRowSchema).min(40),
  spiritFruitTransforms: z.array(SpiritFruitTransformRowSchema).min(5),
  spiritSpecTypes: z.array(SpiritSpecTypeRowSchema).min(8),
  spiritSpecs: z.array(SpiritSpecRowSchema).min(820),
  spiritSpecExps: z.array(SpiritSpecExpRowSchema).min(SPIRIT_MAX_LEVEL),
  spiritAscendCampaigns: z.array(SpiritAscendCampaignRowSchema).min(25),
  spiritAscendSalarys: z.array(SpiritAscendSalaryRowSchema).min(52),
  spiritAscendSalaryCosts: z.array(SpiritCostStepRowSchema).min(10),
  spiritAscendStaminaCosts: z.array(SpiritCostStepRowSchema).min(20),
  spiritSkillUpgradeChances: z.array(SpiritSkillUpgradeChanceRowSchema).min(5),
  spiritSkillUpgradeTreasures: z.array(SpiritSkillUpgradeTreasureRowSchema).min(3),
  spiritExchanges: z.array(SpiritExchangeRowSchema).min(1),
});
export type SpiritsParityData = z.infer<typeof SpiritsParityDataSchema>;

/* -------------------------------------------------------------------------- */
/* API 请求                                                                     */
/* -------------------------------------------------------------------------- */

export const SpiritDeployRequestSchema = z.object({
  beastId: z.number().int().min(1).max(SPIRIT_MAX_TIER),
});

export const SpiritTrainRequestSchema = z.object({
  mode: z.enum(['NORMAL', 'GOLD']).default('NORMAL'),
  count: z.number().int().min(1).max(10).default(1),
});

export const SpiritEquipSkillsRequestSchema = z.object({
  /** 5 个技能槽（索引 0..4 对应第 1..5 回合轮换），null 表示空槽 */
  slots: z.array(z.number().int().positive().nullable()).max(SPIRIT_SLOT_COUNT),
});

export const SpiritEnergyUpgradeRequestSchema = z.object({
  slot: z.number().int().min(1).max(SPIRIT_SLOT_COUNT),
});

export const SpiritFruitOfferRequestSchema = z.object({
  fruitType: z.number().int().min(1).max(SPIRIT_FRUIT_TYPE_COUNT),
  count: z.number().int().min(1).max(99).default(1),
});

export const SpiritFruitTransformRequestSchema = z.object({
  sourceType: z.number().int().min(1).max(SPIRIT_FRUIT_TYPE_COUNT),
  count: z.number().int().min(1).max(99).default(1),
});

export const SpiritSkillBuyRequestSchema = z.object({
  skillId: z.number().int().positive(),
});

export const SpiritSkillUpgradeRequestSchema = z.object({
  skillId: z.number().int().positive(),
});

export const SpiritAscendChallengeRequestSchema = z.object({
  stage: z.number().int().min(1).max(25),
});

/* -------------------------------------------------------------------------- */
/* API 响应                                                                     */
/* -------------------------------------------------------------------------- */

export const SpiritSkillStateSchema = z.object({
  id: PositiveInt,
  skillId: PositiveInt,
  name: z.string().min(1),
  description: z.string(),
  skillType: PositiveInt.max(43),
  skillTypeName: z.string().min(1),
  quality: PositiveInt.max(5),
  cost: NonNegInt,
  comprehendLevel: PositiveInt.max(20),
  buyable: z.boolean(),
  price: NonNegInt.nullable(),
  spiritFruit: z.boolean(),
  needTreasureLevel: NonNegInt.nullable(),
  target: z.string().min(1),
  damageKind: z.string().min(1),
  flat: z.number().min(0),
  perLevel: z.number().min(0),
  attackRatio: z.number().min(0),
  buffType: z.enum(BUFF_TYPES).nullable(),
  buffValue: z.number().nullable(),
  buffDuration: NonNegInt.nullable(),
  rageDelta: z.number().int().nullable(),
  owned: z.boolean(),
  equippedSlot: z.number().int().min(0).max(SPIRIT_SLOT_COUNT - 1).nullable(),
  upgradeLevel: z.number().int().min(0).max(3),
});
export type SpiritSkillState = z.infer<typeof SpiritSkillStateSchema>;

export const SpiritSpecStateSchema = z.object({
  specTypeId: PositiveInt,
  type: z.string().min(1),
  spec: z.string().min(1),
  desc: z.string().min(1),
  level: NonNegInt,
  exp: NonNegInt,
  expToNext: NonNegInt,
  param: z.number().min(0),
  unlocked: z.boolean(),
  unlockSpiritLevel: NonNegInt,
  levelCap: PositiveInt,
});
export type SpiritSpecState = z.infer<typeof SpiritSpecStateSchema>;

export const SpiritAscendStageStateSchema = z.object({
  stage: PositiveInt,
  campaignId: PositiveInt,
  skillId: PositiveInt.nullable(),
  chance: NonNegInt.nullable(),
  cleared: z.boolean(),
  unlocked: z.boolean(),
  enemyBeastName: z.string().min(1),
  enemyBeastLevel: PositiveInt,
  salaryText: z.string(),
});

export const SpiritStateResponseSchema = z.object({
  activeBeastId: PositiveInt.max(SPIRIT_MAX_TIER),
  beastId: PositiveInt.max(SPIRIT_MAX_TIER),
  tier: PositiveInt.max(SPIRIT_MAX_TIER),
  tierName: z.string().min(1),
  level: PositiveInt.max(SPIRIT_MAX_LEVEL),
  exp: NonNegInt,
  expToNext: NonNegInt,
  spiritFruit: NonNegInt,
  goldFruit: NonNegInt,
  dragonSoul: NonNegInt,
  energyLevels: z.array(PositiveInt.max(10)).length(SPIRIT_SLOT_COUNT),
  energyCaps: z.array(PositiveInt).length(SPIRIT_SLOT_COUNT),
  equippedSkillIds: z.array(PositiveInt.nullable()).length(SPIRIT_SLOT_COUNT),
  ownedSkillIds: z.array(PositiveInt),
  fruitInventory: z.array(NonNegInt).length(SPIRIT_FRUIT_TYPE_COUNT),
  treasures: z.array(
    z.object({
      treasureType: PositiveInt,
      count: NonNegInt,
      name: z.string().min(1),
    }),
  ),
  ascendStage: z.number().int().min(0).max(25),
  ascendSalaryClaimedToday: z.boolean(),
  todayKey: z.string().min(1),
  specs: z.array(SpiritSpecStateSchema),
  beasts: z.array(
    z.object({
      id: PositiveInt,
      name: z.string().min(1),
      modelName: z.string().min(1),
      icon: NonNegInt,
      unlocked: z.boolean(),
      active: z.boolean(),
      requiredTier: PositiveInt,
      bonusValue: NonNegInt,
      grantedSkillId: PositiveInt.nullable(),
      grantedSkillName: z.string().nullable(),
    }),
  ),
  energyTemplates: z.array(
    z.object({
      level: PositiveInt,
      needDragonSoul: NonNegInt,
      cost: PositiveInt,
      requireLevel: PositiveInt.nullable(),
    }),
  ),
  fruitTypes: z.array(
    z.object({
      id: PositiveInt,
      name: z.string().min(1),
      count: NonNegInt,
    }),
  ),
  fruitTransforms: z.array(
    z.object({
      id: PositiveInt,
      source: PositiveInt,
      target: PositiveInt,
      sourceName: z.string().min(1),
      targetName: z.string().min(1),
      sourceCost: PositiveInt,
    }),
  ),
  skillCatalog: z.array(SpiritSkillStateSchema),
  ascendStages: z.array(SpiritAscendStageStateSchema),
  totalPower: NonNegInt,
});
export type SpiritStateResponse = z.infer<typeof SpiritStateResponseSchema>;

export const SpiritMutationResponseSchema = z.object({
  state: SpiritStateResponseSchema,
  message: z.string().min(1),
});
export type SpiritMutationResponse = z.infer<typeof SpiritMutationResponseSchema>;

export const SpiritTrainResponseSchema = SpiritMutationResponseSchema.extend({
  gainedExp: NonNegInt,
  doubleTriggered: z.boolean(),
  criticalTriggered: z.boolean(),
  levelsGained: NonNegInt,
  tierUp: z.boolean(),
  learnedSkillIds: z.array(PositiveInt),
  awards: z.array(z.object({ type: z.string().min(1), amount: NonNegInt, itemId: z.string().min(1).optional() })),
});
export type SpiritTrainResponse = z.infer<typeof SpiritTrainResponseSchema>;

export const SpiritFruitOfferResponseSchema = SpiritMutationResponseSchema.extend({
  specExpGains: z.array(z.object({ specTypeId: PositiveInt, exp: NonNegInt, levelAfter: NonNegInt })),
  learnedSkillIds: z.array(PositiveInt),
});
export type SpiritFruitOfferResponse = z.infer<typeof SpiritFruitOfferResponseSchema>;

export const SpiritAscendChallengeResponseSchema = SpiritMutationResponseSchema.extend({
  battleReport: BattleReportSchema,
  won: z.boolean(),
  replayId: z.string().min(1),
  learnedSkillIds: z.array(PositiveInt),
  rewards: z.array(z.object({ type: z.string().min(1), amount: NonNegInt, itemId: z.string().min(1).optional() })),
});
export type SpiritAscendChallengeResponse = z.infer<typeof SpiritAscendChallengeResponseSchema>;

export const SpiritAscendSalaryResponseSchema = SpiritMutationResponseSchema.extend({
  rewards: z.array(z.object({ type: z.string().min(1), amount: NonNegInt, itemId: z.string().min(1).optional() })),
});
export type SpiritAscendSalaryResponse = z.infer<typeof SpiritAscendSalaryResponseSchema>;
