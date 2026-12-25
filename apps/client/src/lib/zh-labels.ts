import { REWARD_TYPE_LABELS } from './format';

/** 科技树分类中文名 */
export const TECH_CATEGORY_LABELS: Record<string, string> = {
  MILITARY: '军事',
  ECONOMY: '内政',
  SPIRIT: '灵修',
};

/** 科技树加成枚举中文名 */
export const TECH_BONUS_KIND_LABELS: Record<string, string> = {
  ARMY_ATK_PCT: '全军攻击',
  ARMY_DEF_PCT: '全军防御',
  ARMY_HP_PCT: '全军生命',
  COPPER_PRODUCTION_PCT: '铜钱产出',
  SPIRIT_PRODUCTION_PCT: '灵气产出',
  HERO_EXP_PCT: '武将经验',
  CRIT_RATE_PCT: '暴击率',
  RAGE_START: '初始怒气',
};

/** 通用属性 / 加成 / 奖励枚举中文名（大小写不敏感查表） */
const GENERIC_STAT_LABELS: Record<string, string> = {
  ...TECH_BONUS_KIND_LABELS,
  ...REWARD_TYPE_LABELS,
  ATK: '攻击',
  ATTACK: '攻击',
  PHY_ATK: '物攻',
  MAG_ATK: '法攻',
  DEF: '防御',
  DEFENSE: '防御',
  PHY_DEF: '物防',
  MAG_DEF: '法防',
  HP: '生命',
  LIFE: '生命',
  MAX_HP: '生命上限',
  SPD: '速度',
  SPEED: '速度',
  INITIATIVE: '先手',
  CRIT: '暴击',
  CRIT_RATE: '暴击率',
  CRIT_DMG: '暴击伤害',
  ANTI_CRIT: '抗暴',
  DODGE: '闪避',
  HIT: '命中',
  BLOCK: '格挡',
  BREAK_BLOCK: '破击',
  RAGE: '怒气',
  DMG_PCT: '增伤',
  DMG_REDUCE_PCT: '减伤',
  ATK_PCT: '攻击加成',
  DEF_PCT: '防御加成',
  HP_PCT: '生命加成',
  POWER: '战力',
  EXP: '经验',
  COPPER_PER_HOUR: '铜钱产出',
  SPIRIT_PER_HOUR: '灵气产出',
};

/** 技能类型中文名 */
const SKILL_KIND_LABELS: Record<string, string> = {
  ACTIVE: '主动',
  PASSIVE: '被动',
  ULTIMATE: '绝技',
  RAGE: '怒技',
  NORMAL: '普攻',
  BASIC: '普攻',
  TALENT: '天赋',
  AURA: '光环',
  COMBO: '合击',
  SPIRIT: '灵技',
};

/** 世界/镖局战报类型中文名 */
const REPORT_KIND_LABELS: Record<string, string> = {
  WORLD_CITY: '城池争夺',
  CITY_ATTACK: '攻城战报',
  CITY_DEFEND: '守城战报',
  CITY_CAPTURE: '城池攻防',
  WORLD_RESOURCE: '灵矿争夺',
  RESOURCE_ROB: '资源掠夺',
  RESOURCE_OCCUPY: '资源占领',
  CONVOY: '镖局战报',
  CONVOY_ROB: '劫镖战报',
  CONVOY_ESCORT: '护镖战报',
  CONVOY_DEFEND: '守镖战报',
  ROB: '劫镖',
  ESCORT: '护镖',
  PLUNDER: '掠夺',
};

/** 剧情触发器类型中文名 */
const TRIGGER_TYPE_LABELS: Record<string, string> = {
  TUTORIAL: '新手引导',
  GUIDE: '功能指引',
  NEWBIE: '萌新引导',
  WIKI: '百科指引',
  BUTTON: '界面入口',
  STAGE: '关卡触发',
  LEVEL: '等级达成',
  QUEST: '任务节点',
  BUILDING: '建筑解锁',
  HERO: '武将事件',
  SYSTEM: '系统触发',
  BATTLE: '战斗触发',
  SCENE: '场景触发',
  DIALOG: '对话触发',
};

/** 灵兽特技类型中文名 */
const SPIRIT_SPEC_LABELS: Record<string, string> = {
  ATK: '攻击专精',
  DEF: '防御专精',
  HP: '生命专精',
  SPD: '先手专精',
  CRIT: '暴击专精',
  DODGE: '闪避专精',
  BLOCK: '格挡专精',
  HIT: '命中专精',
  RAGE: '怒气专精',
  DMG: '增伤专精',
  HEAL: '治疗专精',
};

export function formatTechCategory(category: string): string {
  const key = category.trim().toUpperCase();
  return TECH_CATEGORY_LABELS[key] ?? category;
}

export function formatTechBonusKind(kind: string): string {
  const key = kind.trim().toUpperCase();
  return TECH_BONUS_KIND_LABELS[key] ?? GENERIC_STAT_LABELS[key] ?? kind;
}

export function formatTechBonusUnit(kind: string): string {
  const key = kind.trim().toUpperCase();
  return key.endsWith('_PCT') ? '%' : '';
}

export function formatStatLabel(raw: string): string {
  const key = raw.trim().toUpperCase();
  return GENERIC_STAT_LABELS[key] ?? raw;
}

export function formatSkillKind(kind: string): string {
  const key = kind.trim().toUpperCase();
  return SKILL_KIND_LABELS[key] ?? kind;
}

export function formatReportKind(kind: string): string {
  const key = kind.trim().toUpperCase();
  return REPORT_KIND_LABELS[key] ?? kind;
}

export function formatTriggerType(type: string): string {
  const key = type.trim().toUpperCase();
  return TRIGGER_TYPE_LABELS[key] ?? type;
}

export function formatSpiritSpecType(type: string): string {
  const key = type.trim().toUpperCase();
  return SPIRIT_SPEC_LABELS[key] ?? GENERIC_STAT_LABELS[key] ?? type;
}
