/**
 * Phase 9.5 WP4 — 原版 8 大阵型静态表、效果映射、解锁校验与战力/战斗单位接入纯函数。
 *
 * 数据来源：`formation_templates`（8 行，见 data/tables/seed/formations-parity.json）。
 * 原表真实字段：id / name / speciality / addition（百分数，15 = +15%）/ icon / location1..8 / desc。
 *
 * 架构约束：
 * - 本文件是纯 TypeScript，零 I/O，前后端与战斗引擎共用同一份定义。
 * - 未传阵型（或不支持的阵型 ID）时返回零效果，保证既有非阵型战斗输出与 RNG 序列完全不变。
 * - 解锁链路：原版 `tech-tree.json` 中 `tech_orig_16..23` 即 8 大阵型科技节点，
 *   阵型需研习对应科技节点 ≥1 级解锁；天覆阵为默认阵型始终开放。
 *   科技等级每 5 级额外开放 1 个出战位（见 `getFormationDeploySlotBonus`）。
 * - 兼容：未传入 `techLevels` 的旧调用仍按玩家等级投影（`FORMATION_UNLOCK_LEVELS`）判定。
 */
import { computeCombatPower, type ComputedStats } from './stats.js';
import type { BattleUnitSnapshot } from '../battle/types.js';

export const FORMATION_TEMPLATE_IDS = ['1', '2', '3', '4', '5', '6', '7', '8'] as const;
export type FormationTemplateId = (typeof FORMATION_TEMPLATE_IDS)[number];
export const DEFAULT_FORMATION_TEMPLATE_ID: FormationTemplateId = '1';

/**
 * 原版 4×4 阵法棋盘统一坐标系（布阵 UI / 战斗引擎 / 3D 舞台共用单一真相源）。
 *
 * - 原版 `formation_templates.location1..location8` 是 4×4 棋盘格编号 `1..16`（行优先）。
 * - 玩家持久化的 `slot` 保持 `0..7` = 阵型 `locations` 数组下标（兼容既有存档与接口）。
 * - 敌方旧配置 `slot 0..8` 走 3×3 投影：`row = floor(slot / 3)`、`col = slot % 3`。
 * - 战斗与演出只消费解析后的 4×4 `row/col`，不再用 `slot / 3` 误判前后排。
 */
export const FORMATION_GRID_ROWS = 4;
export const FORMATION_GRID_COLS = 4;
export const FORMATION_GRID_CELLS = FORMATION_GRID_ROWS * FORMATION_GRID_COLS;

export interface FormationGridCoord {
  readonly row: number;
  readonly col: number;
}

/** 4×4 棋盘格编号 1..16 → 行列（0..3）。 */
export function gridCoordOfLocation(location: number): FormationGridCoord {
  if (!Number.isInteger(location) || location < 1 || location > FORMATION_GRID_CELLS) {
    throw new RangeError(`Invalid formation location: ${location}`);
  }
  return {
    row: Math.floor((location - 1) / FORMATION_GRID_COLS),
    col: (location - 1) % FORMATION_GRID_COLS,
  };
}

/** 行列（0..3）→ 4×4 棋盘格编号 1..16。 */
export function locationOfGridCoord(row: number, col: number): number {
  if (!Number.isInteger(row) || row < 0 || row >= FORMATION_GRID_ROWS) {
    throw new RangeError(`Invalid formation grid row: ${row}`);
  }
  if (!Number.isInteger(col) || col < 0 || col >= FORMATION_GRID_COLS) {
    throw new RangeError(`Invalid formation grid col: ${col}`);
  }
  return row * FORMATION_GRID_COLS + col + 1;
}

/** 旧 3×3 槽位投影（仅用于未携带阵型模板的旧敌方/测试数据，保持历史行为）。 */
export function legacySlotGridCoord(slot: number): FormationGridCoord {
  const clamped = Math.max(0, Math.min(8, Number.isFinite(slot) ? Math.floor(slot) : 0));
  return { row: Math.floor(clamped / 3), col: clamped % 3 };
}

/** 阵型 locations 数组 + 槽位下标（0..7）→ 4×4 行列。 */
export function formationSlotGridCoord(
  locations: readonly number[] | null | undefined,
  slot: number,
): FormationGridCoord {
  if (Array.isArray(locations) && Number.isInteger(slot) && slot >= 0 && slot < Math.min(8, locations.length)) {
    const location = locations[slot]!;
    if (Number.isInteger(location) && location >= 1 && location <= FORMATION_GRID_CELLS) {
      return gridCoordOfLocation(location);
    }
  }
  return legacySlotGridCoord(slot);
}

/** 阵型模板 ID + 槽位下标 → 4×4 行列；未知模板回退旧 3×3 投影。 */
export function resolveFormationGridCoord(
  templateId: string | null | undefined,
  slot: number,
): FormationGridCoord {
  const template = getFormationTemplate(templateId);
  return formationSlotGridCoord(template?.locations, slot);
}

export const FORMATION_SPECIALITIES = [
  'spec_crit',
  'spec_hit',
  'spec_protection',
  'spec_block',
  'spec_dodge',
  'spec_damage',
  'spec_crit_reduce',
  'spec_counter',
] as const;
export type FormationSpeciality = (typeof FORMATION_SPECIALITIES)[number];

export const FORMATION_EFFECT_KEYS = [
  'critRate',
  'hitRate',
  'dmgReduction',
  'blockRate',
  'dodgeRate',
  'dmgBonus',
  'critResist',
  'counterRate',
  'initiative',
] as const;
export type FormationEffectKey = (typeof FORMATION_EFFECT_KEYS)[number];

export type FormationEffects = Readonly<Record<FormationEffectKey, number>>;

export interface FormationTemplateDef {
  readonly id: FormationTemplateId;
  readonly name: string;
  readonly speciality: FormationSpeciality;
  /** 原表 addition 原始值（百分数，15 表示 +15%） */
  readonly addition: number;
  /** 主属性效果键（其中 spec_counter 同时提供先制 initiative 与反击 counterRate） */
  readonly modifierKey: FormationEffectKey;
  /** 主属性换算为 0..1 小数后的加成值 */
  readonly modifierValue: number;
  readonly effectText: string;
  readonly icon: number;
  /** 原表 location1..location8（阵位 → 位置编号） */
  readonly locations: readonly number[];
  readonly desc: string;
  /** 设计投影解锁等级（见 FORMATION_UNLOCK_SOURCE） */
  readonly requiredLevel: number;
}

/** 原版 8 大阵型对应的科技树节点 ID（tech-tree.json `tech_orig_16..23`，按阵型名称一一对应）。 */
export const FORMATION_TECH_NODES: Readonly<Record<FormationTemplateId, string>> = Object.freeze({
  '1': 'tech_orig_16', // 天覆阵
  '2': 'tech_orig_22', // 鸟翔阵
  '3': 'tech_orig_17', // 地载阵
  '4': 'tech_orig_19', // 蛇蟠阵
  '5': 'tech_orig_20', // 风扬阵
  '6': 'tech_orig_18', // 龙飞阵
  '7': 'tech_orig_21', // 虎翼阵
  '8': 'tech_orig_23', // 云垂阵
});

/** 阵型解锁与出战位来源：原版科技树阵型节点。 */
export const FORMATION_UNLOCK_SOURCE = 'tech-tree:formation_level' as const;

/**
 * 历史兼容的玩家等级投影表（仅当调用方未提供 techLevels 时回退；新链路以科技等级为准）。
 */

export const FORMATION_UNLOCK_LEVELS: Readonly<Record<FormationTemplateId, number>> = Object.freeze({
  '1': 1,
  '2': 8,
  '3': 16,
  '4': 24,
  '5': 32,
  '6': 40,
  '7': 48,
  '8': 56,
});

export const FORMATION_TEMPLATES: readonly FormationTemplateDef[] = Object.freeze([
  {
    id: '1',
    name: '天覆阵',
    speciality: 'spec_crit',
    addition: 15,
    modifierKey: 'critRate',
    modifierValue: 0.15,
    effectText: '暴击 +15%',
    icon: 2,
    locations: [6, 2, 7, 5, 10, 11, 3, 8],
    desc: '集天之灵气，参战部队暴击+15%。随声望等级提高增加出战位置。',
    requiredLevel: FORMATION_UNLOCK_LEVELS['1'],
  },
  {
    id: '2',
    name: '鸟翔阵',
    speciality: 'spec_hit',
    addition: 20,
    modifierKey: 'hitRate',
    modifierValue: 0.2,
    effectText: '命中 +20%',
    icon: 14,
    locations: [4, 3, 2, 5, 9, 13, 12, 15],
    desc: '召唤朱雀之灵，参战部队命中+20%。随声望等级提高增加出战位置。',
    requiredLevel: FORMATION_UNLOCK_LEVELS['2'],
  },
  {
    id: '3',
    name: '地载阵',
    speciality: 'spec_protection',
    addition: 10,
    modifierKey: 'dmgReduction',
    modifierValue: 0.1,
    effectText: '免伤 +10%',
    icon: 6,
    locations: [1, 4, 5, 8, 9, 12, 14, 15],
    desc: '以大地之势，参战部队免伤+10%。随声望等级提高增加出战位置。',
    requiredLevel: FORMATION_UNLOCK_LEVELS['3'],
  },
  {
    id: '4',
    name: '蛇蟠阵',
    speciality: 'spec_block',
    addition: 20,
    modifierKey: 'blockRate',
    modifierValue: 0.2,
    effectText: '抵挡 +20%',
    icon: 16,
    locations: [4, 7, 6, 10, 9, 8, 13, 11],
    desc: '依仗玄武神力，参战部队抵挡+20%。随声望等级提高增加出战位置。',
    requiredLevel: FORMATION_UNLOCK_LEVELS['4'],
  },
  {
    id: '5',
    name: '风扬阵',
    speciality: 'spec_dodge',
    addition: 12,
    modifierKey: 'dodgeRate',
    modifierValue: 0.12,
    effectText: '闪避 +12%',
    icon: 8,
    locations: [2, 6, 10, 9, 11, 7, 8, 15],
    desc: '风起云动变化莫测，参战部队闪避+12%。随声望等级增加出战位置。',
    requiredLevel: FORMATION_UNLOCK_LEVELS['5'],
  },
  {
    id: '6',
    name: '龙飞阵',
    speciality: 'spec_damage',
    addition: 10,
    modifierKey: 'dmgBonus',
    modifierValue: 0.1,
    effectText: '伤害 +10%',
    icon: 4,
    locations: [1, 2, 3, 8, 12, 16, 7, 10],
    desc: '催生青龙之力，参战部队伤害+10%。随声望等级提高增加出战位置。',
    requiredLevel: FORMATION_UNLOCK_LEVELS['6'],
  },
  {
    id: '7',
    name: '虎翼阵',
    speciality: 'spec_crit_reduce',
    addition: 20,
    modifierKey: 'critResist',
    modifierValue: 0.2,
    effectText: '免爆 +20%',
    icon: 12,
    locations: [2, 3, 8, 5, 12, 9, 16, 13],
    desc: '凭借白虎雄威，参战部队免爆+20%。随声望等级提高增加出战位置。',
    requiredLevel: FORMATION_UNLOCK_LEVELS['7'],
  },
  {
    id: '8',
    name: '云垂阵',
    speciality: 'spec_counter',
    addition: 20,
    modifierKey: 'counterRate',
    modifierValue: 0.2,
    effectText: '先制/反击 +20%',
    icon: 10,
    locations: [1, 4, 7, 6, 11, 10, 16, 13],
    desc: '云隐雾绕变化莫测，参战部队先制+20%。随声望等级增加出战位置。',
    requiredLevel: FORMATION_UNLOCK_LEVELS['8'],
  },
]);

export const FORMATION_TEMPLATES_BY_ID: Readonly<Record<FormationTemplateId, FormationTemplateDef>> = Object.freeze(
  Object.fromEntries(FORMATION_TEMPLATES.map((template) => [template.id, template])) as Record<
    FormationTemplateId,
    FormationTemplateDef
  >,
);

const ZERO_EFFECTS: FormationEffects = Object.freeze({
  critRate: 0,
  hitRate: 0,
  dmgReduction: 0,
  blockRate: 0,
  dodgeRate: 0,
  dmgBonus: 0,
  critResist: 0,
  counterRate: 0,
  initiative: 0,
});

function clamp01(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.min(1, Math.max(0, value));
}

export function isFormationTemplateId(value: unknown): value is FormationTemplateId {
  return typeof value === 'string' && (FORMATION_TEMPLATE_IDS as readonly string[]).includes(value);
}

/** 将任意持久化值归一为合法阵型 ID；缺失/损坏时回退默认阵（天覆阵）。 */
export function normalizeFormationTemplateId(value: unknown): FormationTemplateId {
  return isFormationTemplateId(value) ? value : DEFAULT_FORMATION_TEMPLATE_ID;
}

export function getFormationTemplate(templateId: string | null | undefined): FormationTemplateDef | null {
  if (!templateId || !isFormationTemplateId(templateId)) return null;
  return FORMATION_TEMPLATES_BY_ID[templateId];
}

/** 阵型 → 战斗/属性加成（0..1 小数）。未知/空 ID 返回全 0（既有战斗不受影响）。 */
export function getFormationEffects(templateId: string | null | undefined): FormationEffects {
  const template = getFormationTemplate(templateId);
  if (!template) return ZERO_EFFECTS;
  const base: Record<FormationEffectKey, number> = { ...ZERO_EFFECTS };
  base[template.modifierKey] = template.modifierValue;
  if (template.speciality === 'spec_counter') {
    // 原表文案为“先制+20%”：先手判定按总速度提升 20%，同时获得 20% 反击率。
    base.initiative = template.addition / 100;
  }
  return Object.freeze(base);
}

export function hasFormationEffects(templateId: string | null | undefined): boolean {
  const effects = getFormationEffects(templateId);
  return FORMATION_EFFECT_KEYS.some((key) => effects[key] !== 0);
}

export interface FormationUnlockEvaluation {
  templateId: string;
  valid: boolean;
  unlocked: boolean;
  requiredLevel: number | null;
  currentLevel: number;
  reason: 'OK' | 'UNKNOWN_TEMPLATE' | 'LEVEL_LOCKED' | 'TECH_LOCKED';
  requiredTechId?: string | null;
  requiredTechLevel?: number;
  techLevel?: number;
}

/** 解锁校验唯一入口：服务端 403 与客户端禁用态/提示都复用本函数。 */
export function evaluateFormationUnlock(
  templateId: string,
  playerLevel: number,
  techLevels?: Readonly<Record<string, number>>,
): FormationUnlockEvaluation {
  const currentLevel = Number.isFinite(playerLevel) ? Math.max(1, Math.floor(playerLevel)) : 1;
  const template = getFormationTemplate(templateId);
  if (!template) {
    return {
      templateId,
      valid: false,
      unlocked: false,
      requiredLevel: null,
      currentLevel,
      reason: 'UNKNOWN_TEMPLATE',
    };
  }
  if (techLevels !== undefined) {
    const requiredTechId = FORMATION_TECH_NODES[template.id];
    const techLevel = Math.max(0, Math.floor(Number(techLevels[requiredTechId] ?? 0) || 0));
    const requiredTechLevel = 1;
    const unlocked =
      template.id === DEFAULT_FORMATION_TEMPLATE_ID || techLevel >= requiredTechLevel;
    return {
      templateId,
      valid: true,
      unlocked,
      requiredLevel: template.requiredLevel,
      currentLevel,
      reason: unlocked ? 'OK' : 'TECH_LOCKED',
      requiredTechId,
      requiredTechLevel,
      techLevel,
    };
  }
  if (currentLevel < template.requiredLevel) {
    return {
      templateId,
      valid: true,
      unlocked: false,
      requiredLevel: template.requiredLevel,
      currentLevel,
      reason: 'LEVEL_LOCKED',
    };
  }
  return {
    templateId,
    valid: true,
    unlocked: true,
    requiredLevel: template.requiredLevel,
    currentLevel,
    reason: 'OK',
  };
}

export function isFormationUnlocked(
  templateId: string,
  playerLevel: number,
  techLevels?: Readonly<Record<string, number>>,
): boolean {
  return evaluateFormationUnlock(templateId, playerLevel, techLevels).unlocked;
}

/** 阵型科技当前等级（0 = 未研习）。 */
export function getFormationTechLevel(
  templateId: string,
  techLevels: Readonly<Record<string, number>> | null | undefined,
): number {
  const template = getFormationTemplate(templateId);
  const techId = template ? FORMATION_TECH_NODES[template.id] : undefined;
  if (!techId || !techLevels) return 0;
  const level = Number(techLevels[techId] ?? 0);
  return Number.isFinite(level) ? Math.max(0, Math.floor(level)) : 0;
}

/** 阵型科技每 5 级额外 +1 出战位（原版描述：5/10/15/20/25 级各 +1）。 */
export function getFormationDeploySlotBonus(
  templateId: string,
  techLevels: Readonly<Record<string, number>> | null | undefined,
): number {
  return Math.floor(getFormationTechLevel(templateId, techLevels) / 5);
}

/** 阵型效果计入武将属性（用于战力/属性预览；不修改入参）。 */
export function applyFormationEffectsToStats(
  stats: ComputedStats,
  templateId: string | null | undefined,
): ComputedStats {
  const effects = getFormationEffects(templateId);
  if (FORMATION_EFFECT_KEYS.every((key) => effects[key] === 0)) return stats;
  return {
    ...stats,
    critRate: clamp01(stats.critRate + effects.critRate),
    blockRate: clamp01(stats.blockRate + effects.blockRate),
    dodgeRate: clamp01(stats.dodgeRate + effects.dodgeRate),
    dmgBonus: Math.max(0, stats.dmgBonus + effects.dmgBonus),
    dmgReduction: Math.min(0.95, Math.max(0, stats.dmgReduction + effects.dmgReduction)),
  };
}

/**
 * 阵型效果计入战斗单位快照（含战斗引擎新增的命中/免爆/反击字段）。
 * 无阵型或未知阵型时原样返回，保证默认战斗字节级不变。
 */
export function applyFormationToBattleUnit(
  unit: BattleUnitSnapshot,
  templateId: string | null | undefined,
): BattleUnitSnapshot {
  const effects = getFormationEffects(templateId);
  if (FORMATION_EFFECT_KEYS.every((key) => effects[key] === 0)) return unit;
  const next: BattleUnitSnapshot = {
    ...unit,
    critRate: clamp01((unit.critRate ?? 0) + effects.critRate),
    blockRate: clamp01((unit.blockRate ?? 0) + effects.blockRate),
    dodgeRate: clamp01((unit.dodgeRate ?? 0) + effects.dodgeRate),
    dmgBonus: Math.max(0, (unit.dmgBonus ?? 0) + effects.dmgBonus),
    dmgReduction: Math.min(0.95, Math.max(0, (unit.dmgReduction ?? 0) + effects.dmgReduction)),
  };
  if (effects.hitRate > 0 || unit.hitRate !== undefined) {
    next.hitRate = clamp01((unit.hitRate ?? 0) + effects.hitRate);
  }
  if (effects.critResist > 0 || unit.critResist !== undefined) {
    next.critResist = clamp01((unit.critResist ?? 0) + effects.critResist);
  }
  if (effects.counterRate > 0 || unit.counterRate !== undefined) {
    next.counterRate = clamp01((unit.counterRate ?? 0) + effects.counterRate);
  }
  return next;
}

/** 与 computeCombatPower 同公式的阵型战力预览（不具备的维度按 0 增量，保持口径一致）。 */
export function computeFormationCombatPower(
  statsList: readonly ComputedStats[],
  templateId: string | null | undefined,
): number {
  if (!hasFormationEffects(templateId)) return computeCombatPower(statsList);
  return computeCombatPower(statsList.map((stats) => applyFormationEffectsToStats(stats, templateId)));
}

export interface FormationPowerPreview {
  templateId: FormationTemplateId;
  templateName: string;
  basePower: number;
  power: number;
  delta: number;
  deltaPct: number;
  effectText: string;
  effects: FormationEffects;
}

export function previewFormationPower(
  statsList: readonly ComputedStats[],
  templateId: string,
): FormationPowerPreview | null {
  const template = getFormationTemplate(templateId);
  if (!template) return null;
  const basePower = computeCombatPower(statsList);
  const power = computeFormationCombatPower(statsList, template.id);
  const delta = power - basePower;
  return {
    templateId: template.id,
    templateName: template.name,
    basePower,
    power,
    delta,
    deltaPct: basePower > 0 ? delta / basePower : 0,
    effectText: template.effectText,
    effects: getFormationEffects(template.id),
  };
}
