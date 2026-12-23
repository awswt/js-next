/**
 * 七张核心配置表的 Zod Schema（单一数据源）。
 *
 * - `XxxTableSchema`：单条记录的 Schema（一行配置）。
 * - `XxxTableFileSchema`：整张表 JSON 文件（记录数组）的 Schema。
 * - `TABLE_FILES`：表名 → 文件名 的固定映射，data/tables/seed 与 extracted 共用。
 *
 * 约定：所有 ID 均为非空字符串；所有数值字段必须为有限数，禁止 NaN/Infinity；
 * 百分比类字段（暴击率、闪避率等）以 0..1 的小数表示；建筑/科技的百分比加成以百分数（5 = +5%）表示。
 */
import { z } from 'zod';
import {
  BUFF_TARGETS,
  BUFF_TYPES,
  BUILDING_EFFECT_KINDS,
  BUILDING_TYPES,
  DAMAGE_TYPES,
  EQUIPMENT_SLOTS,
  FACTIONS,
  HERO_CLASSES,
  ITEM_CATEGORIES,
  QUALITIES,
  REWARD_TYPES,
  SKILL_RANGES,
  SKILL_TYPES,
  STAGE_DIFFICULTIES,
  STAR_SPIRIT_SCOPES,
  TECH_BONUS_KINDS,
  TECH_CATEGORIES,
} from '../types/enums.js';

/* -------------------------------------------------------------------------- */
/* 通用基础片段                                                                */
/* -------------------------------------------------------------------------- */

const IdSchema = z.string().min(1);
const RateSchema = z.number().min(0).max(1);
const PercentSchema = z.number().min(0).max(100);
const PositiveInt = z.number().int().positive();
const NonNegativeInt = z.number().int().min(0);
const NonNegativeNumber = z.number().min(0);

/** 武将/装备可加成的基础属性键 */
export const STAT_KEYS = [
  'HP',
  'ATK',
  'DEF',
  'SPEED',
  'CRIT_RATE',
  'CRIT_DAMAGE',
  'DODGE_RATE',
  'BLOCK_RATE',
] as const;
export type StatKey = (typeof STAT_KEYS)[number];

export const RewardSchema = z
  .object({
    type: z.enum(REWARD_TYPES),
    amount: PositiveInt,
    itemId: IdSchema.optional(),
    currencyId: z.string().min(1).max(64).optional(),
    currencyLabel: z.string().min(1).max(48).optional(),
  })
  .superRefine((r, ctx) => {
    if (r.type === 'ITEM' && !r.itemId) {
      ctx.addIssue({ code: 'custom', path: ['itemId'], message: 'ITEM 类型奖励必须提供 itemId' });
    }
    if (r.type !== 'ITEM' && r.itemId) {
      ctx.addIssue({ code: 'custom', path: ['itemId'], message: '仅 ITEM 类型奖励可以携带 itemId' });
    }
    if (r.type === 'CURRENCY' && !r.currencyId) {
      ctx.addIssue({ code: 'custom', path: ['currencyId'], message: 'CURRENCY 类型奖励必须提供 currencyId' });
    }
    if (r.type !== 'CURRENCY' && (r.currencyId || r.currencyLabel)) {
      ctx.addIssue({
        code: 'custom',
        path: ['currencyId'],
        message: '仅 CURRENCY 类型奖励可以携带 currencyId/currencyLabel',
      });
    }
  });
export type Reward = z.infer<typeof RewardSchema>;

/* -------------------------------------------------------------------------- */
/* 1. 武将表 heroes.json                                                       */
/* -------------------------------------------------------------------------- */

export const HeroBaseStatsSchema = z.object({
  hp: PositiveInt,
  atk: PositiveInt,
  def: PositiveInt,
  speed: PositiveInt,
  critRate: RateSchema,
  critDamage: z.number().min(1).max(5),
  dodgeRate: RateSchema,
  blockRate: RateSchema,
});
export type HeroBaseStats = z.infer<typeof HeroBaseStatsSchema>;

export const HeroGrowthSchema = z.object({
  hp: NonNegativeNumber,
  atk: NonNegativeNumber,
  def: NonNegativeNumber,
  speed: NonNegativeNumber,
});
export type HeroGrowth = z.infer<typeof HeroGrowthSchema>;

export const HeroTableSchema = z.object({
  id: IdSchema,
  name: z.string().min(1).max(32),
  title: z.string().min(1).max(32),
  faction: z.enum(FACTIONS),
  heroClass: z.enum(HERO_CLASSES),
  quality: z.enum(QUALITIES),
  isMainHero: z.boolean().default(false),
  base: HeroBaseStatsSchema,
  /** 每升 1 级增加的基础属性（线性成长） */
  growth: HeroGrowthSchema,
  /** 专属技能 ID 列表（引用 skills.json），至少 1 个 */
  skillIds: z.array(IdSchema).min(1),
  avatar: IdSchema,
  model: IdSchema,
  description: z.string().min(1).max(200),
});
export type HeroTableRow = z.infer<typeof HeroTableSchema>;
export const HeroTableFileSchema = z.array(HeroTableSchema);

/* -------------------------------------------------------------------------- */
/* 2. 技能表 skills.json                                                       */
/* -------------------------------------------------------------------------- */

export const SkillEffectSchema = z.object({
  buffType: z.enum(BUFF_TYPES),
  target: z.enum(BUFF_TARGETS),
  /** 数值含义见 enums.ts 中 BUFF_TYPES 注释 */
  value: z.number(),
  /** 持续回合数；被动/即时效果为 0 */
  duration: NonNegativeInt,
  /** 触发概率 0..1 */
  chance: RateSchema,
});
export type SkillEffect = z.infer<typeof SkillEffectSchema>;

export const SkillTableSchema = z
  .object({
    id: IdSchema,
    name: z.string().min(1).max(32),
    type: z.enum(SKILL_TYPES),
    range: z.enum(SKILL_RANGES),
    damageType: z.enum(DAMAGE_TYPES),
    /** 伤害/治疗倍率：最终值 = 攻击力 × multiplier（治疗按施法者攻击力折算） */
    multiplier: NonNegativeNumber,
    /** 额外固定命中目标数（范围技能为 0 时表示打满该范围全部格） */
    maxTargets: PositiveInt.optional(),
    /** 释放所需怒气：普攻 0，无双技 100，被动 0 */
    rageCost: NonNegativeInt,
    /** 命中后自身获得的怒气（普攻默认 50） */
    rageGainOnHit: NonNegativeInt,
    /** 附加效果（可为空数组） */
    effects: z.array(SkillEffectSchema).default([]),
    description: z.string().min(1).max(200),
  })
  .superRefine((s, ctx) => {
    if (s.type === 'ULTIMATE' && s.rageCost !== 100) {
      ctx.addIssue({ code: 'custom', path: ['rageCost'], message: '无双技 rageCost 必须为 100' });
    }
    if (s.type !== 'ULTIMATE' && s.rageCost !== 0) {
      ctx.addIssue({ code: 'custom', path: ['rageCost'], message: '非无双技 rageCost 必须为 0' });
    }
    if (s.damageType !== 'NONE' && s.multiplier <= 0) {
      ctx.addIssue({ code: 'custom', path: ['multiplier'], message: '造成伤害/治疗时 multiplier 必须大于 0' });
    }
    if ((s.range === 'HEAL_ALLY' || s.range === 'BUFF_ALLY') && s.damageType !== 'HEAL' && s.damageType !== 'NONE') {
      ctx.addIssue({ code: 'custom', path: ['damageType'], message: '我方辅助技能只能是 HEAL 或 NONE' });
    }
  });
export type SkillTableRow = z.infer<typeof SkillTableSchema>;
export const SkillTableFileSchema = z.array(SkillTableSchema);

/* -------------------------------------------------------------------------- */
/* 3. 征战关卡表 stages.json                                                   */
/* -------------------------------------------------------------------------- */

export const StageEnemySchema = z.object({
  heroId: IdSchema,
  level: PositiveInt,
  /** 九宫格槽位 0..8（slot = rank * 3 + lane） */
  slot: z.number().int().min(0).max(8),
  star: PositiveInt.default(1),
});
export type StageEnemy = z.infer<typeof StageEnemySchema>;

export const StageTableSchema = z.object({
  id: IdSchema,
  chapter: PositiveInt,
  chapterName: z.string().min(1).max(32),
  /** 章节内序号，从 1 开始 */
  index: PositiveInt,
  name: z.string().min(1).max(32),
  difficulty: z.enum(STAGE_DIFFICULTIES),
  recommendedPower: PositiveInt,
  staminaCost: PositiveInt,
  /** 敌方阵容（引用 heroes.json），同一关内槽位不可重复 */
  enemies: z.array(StageEnemySchema).min(1),
  /** 前置关卡 ID（第一章第一关可省略） */
  unlockAfter: IdSchema.optional(),
  firstClearRewards: z.array(RewardSchema).min(1),
  clearRewards: z.array(RewardSchema).min(1),
  description: z.string().min(1).max(200),
});
export type StageTableRow = z.infer<typeof StageTableSchema>;
export const StageTableFileSchema = z.array(StageTableSchema);

/* -------------------------------------------------------------------------- */
/* 4. 领地建筑表 buildings.json                                                */
/* -------------------------------------------------------------------------- */

export const BuildingLevelSchema = z.object({
  level: PositiveInt,
  /** 升到该等级所需铜钱（1 级为初始等级，消耗 0） */
  upgradeCostCopper: NonNegativeInt,
  /** 升到该等级所需时间（秒），1 级为 0 */
  upgradeTimeSec: NonNegativeInt,
  /** 每小时基础产出（资源键名 → 数量），无产出建筑为空对象 */
  productionPerHour: z.record(z.string().min(1), NonNegativeInt),
  /** 该等级生效的效果 */
  effects: z.array(
    z.object({
      kind: z.enum(BUILDING_EFFECT_KINDS),
      value: z.number(),
    }),
  ),
});
export type BuildingLevel = z.infer<typeof BuildingLevelSchema>;

export const BuildingTableSchema = z
  .object({
    id: IdSchema,
    name: z.string().min(1).max(32),
    type: z.enum(BUILDING_TYPES),
    description: z.string().min(1).max(200),
    maxLevel: PositiveInt,
    levels: z.array(BuildingLevelSchema).min(1),
    icon: IdSchema,
  })
  .superRefine((b, ctx) => {
    if (b.levels.length !== b.maxLevel) {
      ctx.addIssue({ code: 'custom', path: ['levels'], message: `levels 数量必须等于 maxLevel(${b.maxLevel})` });
    }
    b.levels.forEach((lv, i) => {
      if (lv.level !== i + 1) {
        ctx.addIssue({ code: 'custom', path: ['levels', i, 'level'], message: '等级必须从 1 开始连续递增' });
      }
    });
  });
export type BuildingTableRow = z.infer<typeof BuildingTableSchema>;
export const BuildingTableFileSchema = z.array(BuildingTableSchema);

/* -------------------------------------------------------------------------- */
/* 5. 道具/装备表 items.json                                                   */
/* -------------------------------------------------------------------------- */

export const ItemTableSchema = z
  .object({
    id: IdSchema,
    name: z.string().min(1).max(32),
    category: z.enum(ITEM_CATEGORIES),
    quality: z.enum(QUALITIES),
    /** 仅 EQUIPMENT 类填写 */
    slot: z.enum(EQUIPMENT_SLOTS).optional(),
    /** 装备基础属性加成（数值为绝对值；CRIT_RATE 等概率类为 0..1 小数） */
    bonuses: z.array(
      z.object({
        stat: z.enum(STAT_KEYS),
        value: z.number(),
      }),
    ),
    /** 基础售价（铜钱） */
    basePrice: NonNegativeInt,
    stackable: z.boolean().default(false),
    /** 装备强化每级加成比例（0.1 = 每级 +10%），非装备为 0 */
    enhanceGrowthPct: PercentSchema,
    icon: IdSchema,
    description: z.string().min(1).max(200),
  })
  .superRefine((it, ctx) => {
    if (it.category === 'EQUIPMENT' && !it.slot) {
      ctx.addIssue({ code: 'custom', path: ['slot'], message: 'EQUIPMENT 必须指定 slot' });
    }
    if (it.category !== 'EQUIPMENT' && it.slot) {
      ctx.addIssue({ code: 'custom', path: ['slot'], message: '非装备道具不可指定 slot' });
    }
  });
export type ItemTableRow = z.infer<typeof ItemTableSchema>;
export const ItemTableFileSchema = z.array(ItemTableSchema);

/* -------------------------------------------------------------------------- */
/* 6. 星灵表 star-spirits.json                                                 */
/* -------------------------------------------------------------------------- */

export const StarSpiritLevelSchema = z.object({
  level: PositiveInt,
  /** 点亮/升到该级所需灵气 */
  spiritCost: PositiveInt,
  /** 该级提供的属性加成（绝对值） */
  bonuses: z.array(
    z.object({
      stat: z.enum(STAT_KEYS),
      value: z.number(),
    }),
  ),
});
export type StarSpiritLevel = z.infer<typeof StarSpiritLevelSchema>;

export const StarSpiritTableSchema = z.object({
  id: IdSchema,
  name: z.string().min(1).max(32),
  constellation: z.string().min(1).max(32),
  tier: PositiveInt,
  scope: z.enum(STAR_SPIRIT_SCOPES),
  maxLevel: PositiveInt,
  levels: z.array(StarSpiritLevelSchema).min(1),
  /** 前置星灵节点（引用 star-spirits.json），根节点可省略 */
  prerequisiteId: IdSchema.optional(),
  icon: IdSchema,
  description: z.string().min(1).max(200),
});
export type StarSpiritTableRow = z.infer<typeof StarSpiritTableSchema>;
export const StarSpiritTableFileSchema = z.array(StarSpiritTableSchema);

/* -------------------------------------------------------------------------- */
/* 7. 科技树表 tech-tree.json                                                  */
/* -------------------------------------------------------------------------- */

export const TechLevelSchema = z.object({
  level: PositiveInt,
  /** 研习到该级所需铜钱 */
  copperCost: NonNegativeInt,
  /** 研习到该级所需主殿等级 */
  requiredMainHallLevel: PositiveInt,
  /** 研习到该级所需时间（秒） */
  researchTimeSec: NonNegativeInt,
});
export type TechLevel = z.infer<typeof TechLevelSchema>;

export const TechTreeTableSchema = z.object({
  id: IdSchema,
  name: z.string().min(1).max(32),
  category: z.enum(TECH_CATEGORIES),
  maxLevel: PositiveInt,
  bonusKind: z.enum(TECH_BONUS_KINDS),
  /** 每级加成（百分数或点数，见 TECH_BONUS_KINDS 注释） */
  valuePerLevel: z.number(),
  levels: z.array(TechLevelSchema).min(1),
  /** 前置科技（引用 tech-tree.json），根节点可省略 */
  prerequisiteId: IdSchema.optional(),
  icon: IdSchema,
  description: z.string().min(1).max(200),
});
export type TechTreeTableRow = z.infer<typeof TechTreeTableSchema>;
export const TechTreeTableFileSchema = z.array(TechTreeTableSchema);

/* -------------------------------------------------------------------------- */
/* 表名 → 文件名映射与全量集合类型                                             */
/* -------------------------------------------------------------------------- */

export const TABLE_FILES = {
  heroes: 'heroes.json',
  skills: 'skills.json',
  stages: 'stages.json',
  buildings: 'buildings.json',
  items: 'items.json',
  starSpirits: 'star-spirits.json',
  techTree: 'tech-tree.json',
} as const;
export type TableName = keyof typeof TABLE_FILES;

export const TableFileSchemas = {
  heroes: HeroTableFileSchema,
  skills: SkillTableFileSchema,
  stages: StageTableFileSchema,
  buildings: BuildingTableFileSchema,
  items: ItemTableFileSchema,
  starSpirits: StarSpiritTableFileSchema,
  techTree: TechTreeTableFileSchema,
} as const;

export type TableRowOf<K extends TableName> = z.infer<(typeof TableFileSchemas)[K]>[number];

export interface GameTables {
  heroes: HeroTableRow[];
  skills: SkillTableRow[];
  stages: StageTableRow[];
  buildings: BuildingTableRow[];
  items: ItemTableRow[];
  starSpirits: StarSpiritTableRow[];
  techTree: TechTreeTableRow[];
}
