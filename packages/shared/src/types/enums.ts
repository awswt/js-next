/**
 * @js/shared — 核心领域枚举（单一数据源）
 *
 * 约定：
 * - 枚举值统一使用 UPPER_SNAKE_CASE 英文常量，展示文案放在对应的 `*_LABELS` 映射中。
 * - 九宫格坐标采用无歧义业务命名（见 IMPLEMENTATION_PLAN 决策 D4）：
 *   rank = 前/中/后排（0..2），lane = 上/中/下路（0..2），slot = rank * 3 + lane。
 */

/* -------------------------------------------------------------------------- */
/* 阵营 / 职业 / 品质                                                          */
/* -------------------------------------------------------------------------- */

export const FACTIONS = ['WEI', 'SHU', 'WU', 'QUN', 'SHEN'] as const;
export type Faction = (typeof FACTIONS)[number];
export const FACTION_LABELS: Record<Faction, string> = {
  WEI: '魏',
  SHU: '蜀',
  WU: '吴',
  QUN: '群',
  SHEN: '神',
};

export const HERO_CLASSES = ['WARRIOR', 'STRATEGIST', 'GUARDIAN', 'ARCHER', 'SUPPORT'] as const;
export type HeroClass = (typeof HERO_CLASSES)[number];
export const HERO_CLASS_LABELS: Record<HeroClass, string> = {
  WARRIOR: '猛将',
  STRATEGIST: '谋士',
  GUARDIAN: '护卫',
  ARCHER: '神射',
  SUPPORT: '辅助',
};

export const QUALITIES = ['BLUE', 'PURPLE', 'GOLD', 'RED', 'GOD'] as const;
export type Quality = (typeof QUALITIES)[number];
export const QUALITY_LABELS: Record<Quality, string> = {
  BLUE: '蓝',
  PURPLE: '紫',
  GOLD: '金',
  RED: '红',
  GOD: '神',
};

/* -------------------------------------------------------------------------- */
/* 技能与战斗                                                                  */
/* -------------------------------------------------------------------------- */

export const SKILL_TYPES = ['NORMAL', 'ULTIMATE', 'PASSIVE'] as const;
export type SkillType = (typeof SKILL_TYPES)[number];

/**
 * 技能作用范围（与 DESIGN.md 3.3 对齐，行列命名按决策 D4 锁定为 RANK / LANE）：
 * - SINGLE_FRONT：单体，优先命中前排存活目标
 * - SINGLE_BACK：单体，优先命中后排存活目标（刺客/神射）
 * - RANK：同 rank 的 3 格（横排）
 * - LANE：同 lane 的 3 格（纵列穿透）
 * - ALL：敌方全体
 * - HEAL_ALLY：我方治疗
 * - BUFF_ALLY：我方增益（加攻/护盾/回怒等）
 * - SELF：自身（被动/自增益）
 */
export const SKILL_RANGES = [
  'SINGLE_FRONT',
  'SINGLE_BACK',
  'RANK',
  'LANE',
  'ALL',
  'HEAL_ALLY',
  'BUFF_ALLY',
  'SELF',
] as const;
export type SkillRange = (typeof SKILL_RANGES)[number];

export const DAMAGE_TYPES = ['PHYSICAL', 'MAGICAL', 'HEAL', 'NONE'] as const;
export type DamageType = (typeof DAMAGE_TYPES)[number];

export const BUFF_TARGETS = ['SELF', 'ALLY', 'ENEMY'] as const;
export type BuffTarget = (typeof BUFF_TARGETS)[number];

/**
 * Buff / Debuff 类型。
 * - 百分比类（ATK_UP/DOWN、DEF_UP/DOWN、CRIT_UP/DOWN、DODGE_UP/DOWN）：value 为比例，0.2 = +20%
 * - SHIELD：value 为施法者最大生命值的比例（0.3 = 30% 护盾）
 * - RAGE_UP / RAGE_DOWN：value 为怒气点数
 * - HEAL_OVER_TIME：value 为施法者攻击力的比例（每回合治疗）
 * - POISON / POISON_DOT / BURN_DOT：value 为施法者攻击力的比例（每回合持续伤害）
 * - STUN / SILENCE：value 忽略（填 0）
 */
export const BUFF_TYPES = [
  'ATK_UP',
  'ATK_DOWN',
  'DEF_UP',
  'DEF_DOWN',
  'CRIT_UP',
  'CRIT_DOWN',
  'DODGE_UP',
  'DODGE_DOWN',
  'SHIELD',
  'RAGE_UP',
  'RAGE_BOOST',
  'RAGE_DOWN',
  'HEAL_OVER_TIME',
  'POISON',
  'POISON_DOT',
  'BURN_DOT',
  'STUN',
  'SILENCE',
] as const;
export type BuffType = (typeof BUFF_TYPES)[number];

/** 可以按回合持续造成伤害的 Buff 类型（DOT） */
export const DOT_BUFF_TYPES = ['POISON', 'POISON_DOT', 'BURN_DOT'] as const;
export type DotBuffType = (typeof DOT_BUFF_TYPES)[number];

/* -------------------------------------------------------------------------- */
/* 领地建筑                                                                    */
/* -------------------------------------------------------------------------- */

export const BUILDING_TYPES = [
  'MAIN_HALL',
  'BARRACKS',
  'BANK',
  'SPIRIT_SPRING',
  'FORGE',
  'RECRUIT_HALL',
] as const;
export type BuildingType = (typeof BUILDING_TYPES)[number];
export const BUILDING_TYPE_LABELS: Record<BuildingType, string> = {
  MAIN_HALL: '主殿',
  BARRACKS: '兵营',
  BANK: '钱庄',
  SPIRIT_SPRING: '灵泉',
  FORGE: '铁匠铺',
  RECRUIT_HALL: '聚贤馆',
};

/** 建筑等级效果种类（value 为数值；百分比类以百分数计，如 5 = +5%） */
export const BUILDING_EFFECT_KINDS = [
  'MAX_HERO_LEVEL',
  'MAX_BUILDING_LEVEL',
  'DEPLOY_SLOTS',
  'ARMY_ATK_PCT',
  'ARMY_DEF_PCT',
  'ARMY_HP_PCT',
  'COPPER_PER_HOUR',
  'SPIRIT_PER_HOUR',
  'EQUIP_ENHANCE_PCT',
  'EQUIP_ENHANCE_CAP',
  'RECRUIT_DISCOUNT_PCT',
  'UNLOCK_FEATURE',
] as const;
export type BuildingEffectKind = (typeof BUILDING_EFFECT_KINDS)[number];

/* -------------------------------------------------------------------------- */
/* 装备与道具                                                                  */
/* -------------------------------------------------------------------------- */

export const EQUIPMENT_SLOTS = ['WEAPON', 'ARMOR', 'ACCESSORY', 'MOUNT'] as const;
export type EquipmentSlot = (typeof EQUIPMENT_SLOTS)[number];
export const EQUIPMENT_SLOT_LABELS: Record<EquipmentSlot, string> = {
  WEAPON: '武器',
  ARMOR: '防具',
  ACCESSORY: '饰品',
  MOUNT: '战马',
};

export const ITEM_CATEGORIES = ['EQUIPMENT', 'MATERIAL', 'CONSUMABLE', 'TREASURE'] as const;
export type ItemCategory = (typeof ITEM_CATEGORIES)[number];
export const ITEM_CATEGORY_LABELS: Record<ItemCategory, string> = {
  EQUIPMENT: '装备',
  MATERIAL: '材料',
  CONSUMABLE: '消耗品',
  TREASURE: '秘宝',
};

/* -------------------------------------------------------------------------- */
/* 资源与奖励                                                                  */
/* -------------------------------------------------------------------------- */

/** 玩家基础资源键名（对齐 DESIGN.md 第 2 节顶部栏） */
export const RESOURCE_KEYS = ['copper', 'gold', 'spirit', 'stamina', 'friendship'] as const;
export type ResourceKey = (typeof RESOURCE_KEYS)[number];
export const RESOURCE_LABELS: Record<ResourceKey, string> = {
  copper: '铜钱',
  gold: '金币',
  spirit: '灵气',
  stamina: '粮草',
  friendship: '友情点',
};

export const REWARD_TYPES = [
  'COPPER',
  'GOLD',
  'SPIRIT',
  'STAMINA',
  'FRIENDSHIP',
  'PLAYER_EXP',
  'HERO_EXP',
  'ITEM',
  'CURRENCY',
  'VIP_GROWTH',
] as const;
export type RewardType = (typeof REWARD_TYPES)[number];

/* -------------------------------------------------------------------------- */
/* 征战关卡                                                                    */
/* -------------------------------------------------------------------------- */

export const STAGE_DIFFICULTIES = ['NORMAL', 'ELITE', 'BOSS'] as const;
export type StageDifficulty = (typeof STAGE_DIFFICULTIES)[number];

/* -------------------------------------------------------------------------- */
/* 星灵与科技树                                                                */
/* -------------------------------------------------------------------------- */

export const STAR_SPIRIT_SCOPES = ['ALL_HEROES', 'MAIN_HERO'] as const;
export type StarSpiritScope = (typeof STAR_SPIRIT_SCOPES)[number];

export const TECH_CATEGORIES = ['MILITARY', 'ECONOMY', 'SPIRIT'] as const;
export type TechCategory = (typeof TECH_CATEGORIES)[number];

/** 科技加成种类（value 为百分数，如 5 = +5%） */
export const TECH_BONUS_KINDS = [
  'ARMY_ATK_PCT',
  'ARMY_DEF_PCT',
  'ARMY_HP_PCT',
  'COPPER_PRODUCTION_PCT',
  'SPIRIT_PRODUCTION_PCT',
  'HERO_EXP_PCT',
  'CRIT_RATE_PCT',
  'RAGE_START',
] as const;
export type TechBonusKind = (typeof TECH_BONUS_KINDS)[number];

/* -------------------------------------------------------------------------- */
/* 浮空岛动态事件                                                              */
/* -------------------------------------------------------------------------- */

export const CITY_EVENT_TYPES = ['BEAST', 'TREASURE', 'ORE'] as const;
export type CityEventType = (typeof CITY_EVENT_TYPES)[number];
export const CITY_EVENT_TYPE_LABELS: Record<CityEventType, string> = {
  BEAST: '灵兽来袭',
  TREASURE: '遗落宝箱',
  ORE: '灵矿采集',
};

export const CITY_EVENT_STATUSES = ['ACTIVE', 'COMPLETED', 'EXPIRED'] as const;
export type CityEventStatus = (typeof CITY_EVENT_STATUSES)[number];
