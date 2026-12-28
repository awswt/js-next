/**
 * Phase 9.5 WP10 纯函数规则内核（零 I/O、零随机源，所有随机均由调用方传入 roll/seed）。
 *
 * 覆盖：
 * - 装备 4 套装（含「英雄意志」致命伤害保底 1 兵不倒）与 160 特技权重抽取
 * - 玄铁炼化：成本 / 经验 / 成功率（equipment_forge_chances 最高权重档）/ 加成参数
 * - 护符开槽 / 神铸升阶 / 兑换 / 拆解
 * - 法宝升级 / 降级 / 继承 / 制衡重铸报价
 * - 宝石培养 / 拆解 / 套装激活；符石合成 / 快速升级 / 共鸣套装
 * - 1,200 节点科技树：分支懒加载、前置校验、等级报价、加成聚合
 *
 * 原版缺失的语义表/字段（如 amulet_forge_tool、equipment_sets 激活件数、特技数值表）
 * 已在 `wp10-equipment-tech.json.meta` 中如实记录；此处涉及的成本换算均为显式、
 * 可审计的适配策略，并在函数注释中标注来源字段。
 */
import { MAX_DAMAGE_REDUCTION, type PercentageModifiers, type StatBonus } from './stats.js';
import type {
  Wp10AmuletQualityRow,
  Wp10AmuletRankRow,
  Wp10AmuletSlotOpenRow,
  Wp10AmuletSpecialRow,
  Wp10AmuletTemplateRow,
  Wp10ArtifactDowngradeConfig,
  Wp10ArtifactAttribParamRow,
  Wp10ArtifactAttributeRow,
  Wp10ArtifactExpBandRow,
  Wp10ArtifactForgeInfoRow,
  Wp10ArtifactLuckChanceRow,
  Wp10ArtifactTemplateRow,
  Wp10ArtifactUpgradeAdvancedRow,
  Wp10ArtifactUpgradeRow,
  Wp10ArtifactZhihengRow,
  Wp10EquipmentForgeBonusRow,
  Wp10EquipmentForgeChanceRow,
  Wp10EquipmentForgeCostRow,
  Wp10EquipmentForgeExpRow,
  Wp10EquipmentForgeParamRow,
  Wp10EquipmentSetRow,
  Wp10EquipmentSpecialityRow,
  Wp10EquipmentTypeRow,
  Wp10EnchantTimeRow,
  Wp10GemGrowRow,
  Wp10GemSuitRow,
  Wp10GemTemplateRow,
  Wp10GemTrainRow,
  Wp10OrangeGemRemoveConfig,
  Wp10RuneSetRow,
  Wp10RuneTemplateRow,
  Wp10Tables,
  Wp10TechBranchNode,
  Wp10TechBranchResponse,
  Wp10TechBranchSummary,
  Wp10TechConnectRow,
  Wp10TechNodeInfoRow,
  Wp10TechNodeTemplateRow,
} from '../schemas/wp10-equipment-tech.schema.js';

/* -------------------------------------------------------------------------- */
/* 0. 常量与通用小工具                                                         */
/* -------------------------------------------------------------------------- */

/** 装备套装激活件数：原版未提供件数映射表（见 meta.missingFields），显式采用 4 件套。 */
export const WP10_EQUIPMENT_SET_REQUIRED_PIECES = 4;
export const WP10_AMULET_MAX_RANK = 4;
export const WP10_GEM_MAX_LEVEL = 10;
/** 煌彩（橙）宝石在原版 `gem_type` 中的编号：js-next 以 `gem_templates.color === 3`（万能色）表达。 */
export const WP10_ORANGE_GEM_COLOR = 3;
export const WP10_RUNE_MAX_RANK = 10;
export const WP10_TECH_MAX_FORGE_LEVEL = 50;
/** equipment_forge_chances / equipment_forge_exps 以偶数等级 2..100 标定，装备炼化等级 1..50 映射 ×2。 */
export const WP10_EQUIPMENT_FORGE_TABLE_LEVEL_FACTOR = 2;

export const WP10_EQUIPMENT_SLOT_BY_TYPE: Readonly<Record<number, string>> = {
  1: 'WEAPON',
  2: 'ARMOR',
  3: 'SOUL',
  4: 'SOLDIER_STONE',
  5: 'GUARD_SOUL',
  6: 'GUARD_STONE',
};

export function equipmentSlotName(equipmentType: number): string {
  return WP10_EQUIPMENT_SLOT_BY_TYPE[equipmentType] ?? `TYPE_${equipmentType}`;
}

export function equipmentTypeLabel(seed: Wp10Tables, equipmentType: number): string {
  const row = seed.equipment_types.find((entry) => entry.id === equipmentType);
  return row?.name ?? equipmentSlotName(equipmentType);
}

const clamp = (value: number, min: number, max: number): number => Math.min(max, Math.max(min, value));
const round4 = (value: number): number => Math.round(value * 10000) / 10000;

function toInt(value: unknown, fallback = 0): number {
  if (typeof value === 'number' && Number.isFinite(value)) return Math.trunc(value);
  if (typeof value === 'string' && value.trim() !== '' && Number.isFinite(Number(value))) return Math.trunc(Number(value));
  return fallback;
}

function toNum(value: unknown, fallback = 0): number {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string' && value.trim() !== '' && Number.isFinite(Number(value))) return Number(value);
  return fallback;
}

function recordNum(row: unknown, key: string, fallback = 0): number {
  if (row && typeof row === 'object') return toNum((row as Record<string, unknown>)[key], fallback);
  return fallback;
}

export function emptyWp10Percentage(): PercentageModifiers {
  return {
    hpPct: 0,
    atkPct: 0,
    defPct: 0,
    speedPct: 0,
    critRateBonus: 0,
    critDamageBonus: 0,
    blockRateBonus: 0,
    dodgeRateBonus: 0,
    dmgBonus: 0,
    dmgReduction: 0,
    initRage: 0,
  };
}

export function mergeWp10Percentage(
  base: PercentageModifiers,
  extra: PercentageModifiers,
): PercentageModifiers {
  const out: PercentageModifiers = { ...base };
  out.hpPct = (out.hpPct ?? 0) + (extra.hpPct ?? 0);
  out.atkPct = (out.atkPct ?? 0) + (extra.atkPct ?? 0);
  out.defPct = (out.defPct ?? 0) + (extra.defPct ?? 0);
  out.speedPct = (out.speedPct ?? 0) + (extra.speedPct ?? 0);
  out.critRateBonus = (out.critRateBonus ?? 0) + (extra.critRateBonus ?? 0);
  out.critDamageBonus = (out.critDamageBonus ?? 0) + (extra.critDamageBonus ?? 0);
  out.blockRateBonus = (out.blockRateBonus ?? 0) + (extra.blockRateBonus ?? 0);
  out.dodgeRateBonus = (out.dodgeRateBonus ?? 0) + (extra.dodgeRateBonus ?? 0);
  out.dmgBonus = (out.dmgBonus ?? 0) + (extra.dmgBonus ?? 0);
  out.dmgReduction = Math.min(MAX_DAMAGE_REDUCTION, (out.dmgReduction ?? 0) + (extra.dmgReduction ?? 0));
  out.initRage = (out.initRage ?? 0) + (extra.initRage ?? 0);
  return out;
}

/* -------------------------------------------------------------------------- */
/* 1. 索引缓存                                                                */
/* -------------------------------------------------------------------------- */

export interface Wp10Lookup {
  readonly tables: Wp10Tables;
  readonly equipmentSetById: ReadonlyMap<number, Wp10EquipmentSetRow>;
  readonly specialitysByType: ReadonlyMap<number, Wp10EquipmentSpecialityRow[]>;
  readonly forgeCostByRank: ReadonlyMap<number, Wp10EquipmentForgeCostRow>;
  readonly forgeChanceByLevel: ReadonlyMap<number, Wp10EquipmentForgeChanceRow>;
  readonly forgeExpByLevel: ReadonlyMap<number, Wp10EquipmentForgeExpRow>;
  readonly forgeParamByLevel: ReadonlyMap<number, Wp10EquipmentForgeParamRow[]>;
  readonly forgeBonusByRank: ReadonlyMap<number, Wp10EquipmentForgeBonusRow[]>;
  readonly amuletTemplateById: ReadonlyMap<number, Wp10AmuletTemplateRow>;
  readonly amuletQualityById: ReadonlyMap<number, Wp10AmuletQualityRow>;
  readonly amuletRankById: ReadonlyMap<number, Wp10AmuletRankRow>;
  readonly amuletSlotOpenById: ReadonlyMap<number, Wp10AmuletSlotOpenRow>;
  readonly amuletSpecialsByTemplate: ReadonlyMap<number, Wp10AmuletSpecialRow[]>;
  readonly artifactTemplateById: ReadonlyMap<number, Wp10ArtifactTemplateRow>;
  readonly artifactForgeInfoByTemplate: ReadonlyMap<number, Wp10ArtifactForgeInfoRow>;
  readonly artifactUpgradeByLevel: ReadonlyMap<number, Wp10ArtifactUpgradeRow>;
  readonly artifactAdvancedByLevel: ReadonlyMap<number, Wp10ArtifactUpgradeAdvancedRow>;
  readonly artifactLuckByLevel: ReadonlyMap<number, Wp10ArtifactLuckChanceRow[]>;
  readonly artifactAttribParamsByTemplate: ReadonlyMap<number, Wp10ArtifactAttribParamRow[]>;
  readonly artifactAttributeById: ReadonlyMap<number, Wp10ArtifactAttributeRow>;
  readonly gemTemplateById: ReadonlyMap<number, Wp10GemTemplateRow>;
  readonly gemGrowByQuality: ReadonlyMap<number, Wp10GemGrowRow>;
  readonly gemTrainById: ReadonlyMap<number, Wp10GemTrainRow>;
  readonly gemSuitById: ReadonlyMap<string, Wp10GemSuitRow>;
  readonly runeTemplateById: ReadonlyMap<number, Wp10RuneTemplateRow>;
  readonly runeTemplateByTypeRank: ReadonlyMap<string, Wp10RuneTemplateRow>;
  readonly techTemplateById: ReadonlyMap<number, Wp10TechNodeTemplateRow>;
  readonly techInfosByNode: ReadonlyMap<number, Wp10TechNodeInfoRow[]>;
  readonly techConnectByNext: ReadonlyMap<number, Wp10TechConnectRow[]>;
  readonly techConnectByPrevious: ReadonlyMap<number, Wp10TechConnectRow[]>;
  readonly techNodeIdsByBranch: ReadonlyMap<number, number[]>;
  readonly techEffectNameById: ReadonlyMap<number, string>;
}

const lookupCache = new WeakMap<Wp10Tables, Wp10Lookup>();

function pushMap<K, V>(map: Map<K, V[]>, key: K, value: V): void {
  const list = map.get(key);
  if (list) list.push(value);
  else map.set(key, [value]);
}

export function createWp10Lookup(tables: Wp10Tables): Wp10Lookup {
  const cached = lookupCache.get(tables);
  if (cached) return cached;

  const equipmentSetById = new Map(tables.equipment_sets.map((row) => [row.id, row]));
  const specialitysByType = new Map<number, Wp10EquipmentSpecialityRow[]>();
  for (const row of tables.equipment_specialitys) pushMap(specialitysByType, row.idequipment_type, row);

  const forgeCostByRank = new Map(tables.equipment_forge_costs.map((row) => [row.rank, row]));
  const forgeChanceByLevel = new Map(tables.equipment_forge_chances.map((row) => [row.level, row]));
  const forgeExpByLevel = new Map(tables.equipment_forge_exps.map((row) => [row.level, row]));
  const forgeParamByLevel = new Map<number, Wp10EquipmentForgeParamRow[]>();
  for (const row of tables.equipment_forge_params) pushMap(forgeParamByLevel, row.level, row);
  const forgeBonusByRank = new Map<number, Wp10EquipmentForgeBonusRow[]>();
  for (const row of tables.equipment_forge_bonuss) {
    pushMap(forgeBonusByRank, row.rank, row);
    if (row.type !== undefined) pushMap(forgeBonusByRank, row.type, row);
  }

  const amuletTemplateById = new Map(tables.amulet_templates.map((row) => [row.id, row]));
  const amuletQualityById = new Map(tables.amulet_qualitys.map((row) => [row.id, row]));
  const amuletRankById = new Map(tables.amulet_ranks.map((row) => [row.id, row]));
  const amuletSlotOpenById = new Map(tables.amulet_slot_opens.map((row) => [row.id, row]));
  const amuletSpecialsByTemplate = new Map<number, Wp10AmuletSpecialRow[]>();
  for (const row of tables.amulet_specials) pushMap(amuletSpecialsByTemplate, row.idamulet_template, row);

  const artifactTemplateById = new Map(tables.artifact_templates.map((row) => [row.idartifact_template, row]));
  const artifactForgeInfoByTemplate = new Map<number, Wp10ArtifactForgeInfoRow>();
  for (const row of [...tables.artifact_forge_infos].sort((a, b) => a.id - b.id)) {
    if (!artifactForgeInfoByTemplate.has(row.idartifact_template)) {
      artifactForgeInfoByTemplate.set(row.idartifact_template, row);
    }
  }
  const artifactUpgradeByLevel = new Map(tables.artifact_upgrades.map((row) => [row.level, row]));
  const artifactAdvancedByLevel = new Map(tables.artifact_upgrade_advanceds.map((row) => [row.level, row]));
  const artifactLuckByLevel = new Map<number, Wp10ArtifactLuckChanceRow[]>();
  for (const row of tables.artifact_luck_chances) pushMap(artifactLuckByLevel, row.id_level, row);
  const artifactAttribParamsByTemplate = new Map<number, Wp10ArtifactAttribParamRow[]>();
  for (const row of tables.artifact_attrib_params) pushMap(artifactAttribParamsByTemplate, row.idartifact_template, row);
  for (const list of artifactAttribParamsByTemplate.values()) list.sort((a, b) => a.level - b.level || a.id - b.id);
  const artifactAttributeById = new Map<number, Wp10ArtifactAttributeRow>();
  for (const row of tables.artifact_attributes) {
    if (typeof row.id === 'number' && !artifactAttributeById.has(row.id)) artifactAttributeById.set(row.id, row);
  }

  const gemTemplateById = new Map(tables.gem_templates.map((row) => [row.id, row]));
  const gemGrowByQuality = new Map(tables.gem_grows.map((row) => [row.quality, row]));
  const gemTrainById = new Map(tables.gem_trains.map((row) => [row.id, row]));
  const gemSuitById = new Map(tables.gem_suits.map((row) => [String(row.id), row]));

  const runeTemplateById = new Map(tables.rune_templates.map((row) => [row.idrune_template, row]));
  const runeTemplateByTypeRank = new Map<string, Wp10RuneTemplateRow>();
  for (const row of tables.rune_templates) {
    const key = `${row.rune_type}:${row.rank}`;
    if (!runeTemplateByTypeRank.has(key)) runeTemplateByTypeRank.set(key, row);
  }

  const techTemplateById = new Map(tables.tech_tree_node_templates.map((row) => [row.id, row]));
  const techInfosByNode = new Map<number, Wp10TechNodeInfoRow[]>();
  for (const row of tables.tech_tree_node_infos) pushMap(techInfosByNode, row.idnode, row);
  for (const list of techInfosByNode.values()) list.sort((a, b) => a.idtech_point - b.idtech_point || a.id - b.id);
  const techConnectByNext = new Map<number, Wp10TechConnectRow[]>();
  const techConnectByPrevious = new Map<number, Wp10TechConnectRow[]>();
  for (const row of tables.tech_tree_node_connects) {
    pushMap(techConnectByNext, row.next, row);
    pushMap(techConnectByPrevious, row.previous, row);
  }
  const techNodeIdsByBranch = new Map<number, number[]>();
  for (const row of tables.tech_tree_node_templates) pushMap(techNodeIdsByBranch, row.tech_type, row.id);
  for (const list of techNodeIdsByBranch.values()) list.sort((a, b) => a - b);
  const techEffectNameById = new Map(tables.tech_effect_types.map((row) => [row.id, row.effect_name]));

  const built: Wp10Lookup = {
    tables,
    equipmentSetById,
    specialitysByType,
    forgeCostByRank,
    forgeChanceByLevel,
    forgeExpByLevel,
    forgeParamByLevel,
    forgeBonusByRank,
    amuletTemplateById,
    amuletQualityById,
    amuletRankById,
    amuletSlotOpenById,
    amuletSpecialsByTemplate,
    artifactTemplateById,
    artifactForgeInfoByTemplate,
    artifactUpgradeByLevel,
    artifactAdvancedByLevel,
    artifactLuckByLevel,
    artifactAttribParamsByTemplate,
    artifactAttributeById,
    gemTemplateById,
    gemGrowByQuality,
    gemTrainById,
    gemSuitById,
    runeTemplateById,
    runeTemplateByTypeRank,
    techTemplateById,
    techInfosByNode,
    techConnectByNext,
    techConnectByPrevious,
    techNodeIdsByBranch,
    techEffectNameById,
  };
  lookupCache.set(tables, built);
  return built;
}

/* -------------------------------------------------------------------------- */
/* 2. 装备 4 套装 + 160 特技                                                    */
/* -------------------------------------------------------------------------- */

export interface Wp10EquipmentSetEffect {
  setId: number;
  specialityId: number | null;
  name: string;
  description: string;
  requiredPieces: number;
  flatBonuses: StatBonus[];
  percentageBonuses: PercentageModifiers;
  heroicWill: boolean;
}

/**
 * 4 套装的战斗效果（套装名/描述来自 `equipment_sets`，效果语义来自原版描述）：
 * - 1 尖峰套装「攻击+300 命中+10」→ ATK +300，命中折算暴击率 +10%
 * - 2 御法套装「功法+200 暴击+5」→ ATK +200，暴击率 +5%
 * - 3 玄武之怒「暴击+10 免爆+10」→ 暴击率 +10%，减伤 +10%
 * - 4 英雄意志「受致命伤害保留1兵不倒」→ heroicWill（每场首次致命伤害保留 1 HP）
 *
 * 注：`equipment_sets.idspeciality` (6001..6004) 在 `equipment_specialitys` 中没有对应效果行，
 * 故按套装描述映射；未知 setId 仅返回空效果。
 */
export function getEquipmentSetEffect(tables: Wp10Tables, setId: number): Wp10EquipmentSetEffect | null {
  const lookup = createWp10Lookup(tables);
  const row = lookup.equipmentSetById.get(setId);
  if (!row) return null;
  const base: Wp10EquipmentSetEffect = {
    setId,
    specialityId: row.idspeciality ?? null,
    name: row.name ?? `套装 ${setId}`,
    description: row.desc ?? '',
    requiredPieces: WP10_EQUIPMENT_SET_REQUIRED_PIECES,
    flatBonuses: [],
    percentageBonuses: emptyWp10Percentage(),
    heroicWill: false,
  };
  switch (setId) {
    case 1:
      return {
        ...base,
        flatBonuses: [{ stat: 'ATK', value: 300 }],
        percentageBonuses: mergeWp10Percentage(base.percentageBonuses, { critRateBonus: 0.1 }),
      };
    case 2:
      return {
        ...base,
        flatBonuses: [{ stat: 'ATK', value: 200 }],
        percentageBonuses: mergeWp10Percentage(base.percentageBonuses, { critRateBonus: 0.05 }),
      };
    case 3:
      return {
        ...base,
        percentageBonuses: mergeWp10Percentage(base.percentageBonuses, { critRateBonus: 0.1, dmgReduction: 0.1 }),
      };
    case 4:
      return { ...base, heroicWill: true };
    default:
      return base;
  }
}

export function listEquipmentSetEffects(tables: Wp10Tables): Wp10EquipmentSetEffect[] {
  const lookup = createWp10Lookup(tables);
  return [...lookup.equipmentSetById.keys()]
    .sort((a, b) => a - b)
    .map((setId) => getEquipmentSetEffect(tables, setId))
    .filter((entry): entry is Wp10EquipmentSetEffect => entry !== null);
}

export interface Wp10EquipmentSetActivation {
  counts: Record<string, number>;
  activeSetIds: number[];
  effects: Wp10EquipmentSetEffect[];
}

export function computeEquipmentSetActivation(
  tables: Wp10Tables,
  equippedSetIds: readonly (number | null | undefined)[],
): Wp10EquipmentSetActivation {
  const counts: Record<string, number> = {};
  for (const raw of equippedSetIds) {
    const setId = toInt(raw, 0);
    if (setId <= 0) continue;
    const key = String(setId);
    counts[key] = (counts[key] ?? 0) + 1;
  }
  const activeSetIds = Object.keys(counts)
    .map((key) => Number(key))
    .filter((setId) => (counts[String(setId)] ?? 0) >= WP10_EQUIPMENT_SET_REQUIRED_PIECES)
    .sort((a, b) => a - b);
  const effects = activeSetIds
    .map((setId) => getEquipmentSetEffect(tables, setId))
    .filter((entry): entry is Wp10EquipmentSetEffect => entry !== null);
  return { counts, activeSetIds, effects };
}

/** 按 `equipment_specialitys.ratio` 权重从指定装备类型的 160 特技池中抽取一个（确定性）。 */
export function rollEquipmentSpeciality(
  tables: Wp10Tables,
  equipmentType: number,
  random: number,
): Wp10EquipmentSpecialityRow | null {
  const lookup = createWp10Lookup(tables);
  const pool = [...(lookup.specialitysByType.get(toInt(equipmentType, 0)) ?? [])]
    .filter((row) => row.ratio > 0)
    .sort((a, b) => a.idspeciality - b.idspeciality);
  if (pool.length === 0) return null;
  const total = pool.reduce((sum, row) => sum + row.ratio, 0);
  const roll = clamp(Number.isFinite(random) ? random : 0, 0, 0.999999999) * total;
  let cursor = 0;
  for (const row of pool) {
    cursor += row.ratio;
    if (roll < cursor) return row;
  }
  return pool[pool.length - 1] ?? null;
}

export interface Wp10EquipmentSpecialityResolution {
  specialityId: number;
  ratio: number;
  chance: number;
  equipmentTypes: number[];
}

export function resolveEquipmentSpecialities(
  tables: Wp10Tables,
  specialityIds: readonly (number | null | undefined)[],
): Wp10EquipmentSpecialityResolution[] {
  const lookup = createWp10Lookup(tables);
  const wanted = new Set<number>();
  for (const raw of specialityIds) {
    const id = toInt(raw, 0);
    if (id > 0) wanted.add(id);
  }
  const out: Wp10EquipmentSpecialityResolution[] = [];
  for (const id of [...wanted].sort((a, b) => a - b)) {
    let ratio = 0;
    const types: number[] = [];
    let total = 0;
    for (const [type, rows] of lookup.specialitysByType.entries()) {
      total += rows.reduce((sum, row) => sum + row.ratio, 0);
      const match = rows.find((row) => row.idspeciality === id);
      if (match) {
        ratio = Math.max(ratio, match.ratio);
        types.push(type);
      }
    }
    if (ratio > 0) {
      out.push({
        specialityId: id,
        ratio,
        chance: total > 0 ? round4(ratio / total) : 0,
        equipmentTypes: types.sort((a, b) => a - b),
      });
    }
  }
  return out;
}

/* -------------------------------------------------------------------------- */
/* 3. 玄铁炼化（equipment_forge_*）                                            */
/* -------------------------------------------------------------------------- */

function nearestLevelRow<T extends { level: number }>(rows: readonly T[], tableLevel: number): T | null {
  if (rows.length === 0) return null;
  let best: T | null = null;
  for (const row of rows) {
    if (row.level <= tableLevel && (!best || row.level > best.level)) best = row;
  }
  return best ?? rows.reduce((min, row) => (row.level < min.level ? row : min), rows[0]!);
}

function readChanceWeights(row: Wp10EquipmentForgeChanceRow | null | undefined): number[] {
  if (!row) return [];
  const weights: number[] = [];
  for (let index = 1; index <= 10; index += 1) {
    const value = recordNum(row, `chance${index}`, 0);
    if (value > 0) weights.push(value);
  }
  return weights;
}

export interface Wp10EquipmentForgeQuote {
  rank: number;
  currentLevel: number;
  nextLevel: number;
  maxLevel: number;
  lockCount: number;
  basePrice: number;
  lockCost: number;
  copperCost: number;
  expGain: number;
  chanceWeights: number[];
  /** 抽中最高权重档视为炼化成功；来自 equipment_forge_chances 权重表。 */
  successChance: number;
  bonusParams: Array<{ paramType: number; value: number }>;
  rankBonusRows: Wp10EquipmentForgeBonusRow[];
}

export function getEquipmentForgeQuote(
  tables: Wp10Tables,
  input: { rank: number; currentLevel: number; lockCount?: number },
): Wp10EquipmentForgeQuote {
  const lookup = createWp10Lookup(tables);
  const rank = Math.max(2, toInt(input.rank, 2));
  const currentLevel = clamp(toInt(input.currentLevel, 0), 0, WP10_TECH_MAX_FORGE_LEVEL - 1);
  const nextLevel = Math.min(WP10_TECH_MAX_FORGE_LEVEL, currentLevel + 1);
  const lockCount = clamp(toInt(input.lockCount, 0), 0, 2);
  const costRows = [...lookup.forgeCostByRank.values()].sort((a, b) => a.rank - b.rank);
  const costRow =
    costRows.find((row) => row.rank === rank) ??
    [...costRows].reverse().find((row) => row.rank <= rank) ??
    costRows[0] ??
    null;
  const lockKey = `lock${lockCount}`;
  const lockCost = toInt(costRow ? (costRow as unknown as Record<string, unknown>)[lockKey] : 0, 0);
  const basePrice = toInt(tables.equipment_forge_prices[0]?.price, 0);

  const tableLevel = nextLevel * WP10_EQUIPMENT_FORGE_TABLE_LEVEL_FACTOR;
  const chanceRow = nearestLevelRow(tables.equipment_forge_chances, tableLevel);
  const chanceWeights = readChanceWeights(chanceRow);
  const totalWeight = chanceWeights.reduce((sum, value) => sum + value, 0);
  const bestWeight = chanceWeights.length > 0 ? Math.max(...chanceWeights) : 0;
  const successChance = totalWeight > 0 ? round4(bestWeight / totalWeight) : 0;
  const expRow = nearestLevelRow(tables.equipment_forge_exps, tableLevel);
  const expGain = expRow?.exp ?? 0;

  const paramLevel = nearestLevelRow(tables.equipment_forge_params, tableLevel)?.level ?? null;
  const bonusParams =
    paramLevel === null
      ? []
      : [...(lookup.forgeParamByLevel.get(paramLevel) ?? [])]
          .sort((a, b) => a.param_type - b.param_type)
          .map((row) => ({ paramType: row.param_type, value: row.param }));
  const rankBonusRows = (() => {
    const candidates = tables.equipment_forge_bonuss.filter((row) => row.rank === rank);
    if (candidates.length > 0) return [...candidates].sort((a, b) => a.id - b.id);
    const lower = [...tables.equipment_forge_bonuss]
      .filter((row) => row.rank <= rank)
      .sort((a, b) => b.rank - a.rank);
    return lower.length > 0 ? lower.filter((row) => row.rank === lower[0]!.rank) : [];
  })();

  return {
    rank,
    currentLevel,
    nextLevel,
    maxLevel: WP10_TECH_MAX_FORGE_LEVEL,
    lockCount,
    basePrice,
    lockCost,
    copperCost: basePrice + lockCost,
    expGain,
    chanceWeights,
    successChance,
    bonusParams,
    rankBonusRows,
  };
}

export interface Wp10EquipmentForgeOutcome extends Wp10EquipmentForgeQuote {
  success: boolean;
  outcomeIndex: number;
  newLevel: number;
  expAdded: number;
}

/** 权威炼化：roll ∈ [0,1) 由服务端 `ctx.nextSeed()` 派生；失败也计入炼化经验。 */
export function resolveEquipmentForgeAttempt(
  tables: Wp10Tables,
  input: { rank: number; currentLevel: number; lockCount?: number; roll: number },
): Wp10EquipmentForgeOutcome {
  const quote = getEquipmentForgeQuote(tables, input);
  const roll = clamp(Number.isFinite(input.roll) ? input.roll : 0, 0, 0.999999999);
  const success = quote.chanceWeights.length > 0 && roll < quote.successChance;
  const outcomeIndex =
    quote.chanceWeights.length > 0
      ? Math.min(
          quote.chanceWeights.length - 1,
          Math.floor(clamp(roll / Math.max(quote.successChance, 0.0001), 0, 0.999999) * quote.chanceWeights.length),
        )
      : 0;
  return {
    ...quote,
    success,
    outcomeIndex,
    newLevel: success ? quote.nextLevel : quote.currentLevel,
    expAdded: quote.expGain,
  };
}

export function getEquipmentRankName(tables: Wp10Tables, rank: number): string {
  const row = tables.equipment_rank_names.find((entry) => entry.rank === rank);
  return row?.clrname ?? `${rank} 阶`;
}

export function getEquipmentRankExp(tables: Wp10Tables, rank: number): number {
  return tables.equipment_exps.find((entry) => entry.rank === rank)?.exp ?? 0;
}

/* -------------------------------------------------------------------------- */
/* 4. 护符：开槽 / 神铸 / 兑换 / 拆解                                          */
/* -------------------------------------------------------------------------- */

export function getAmuletQualityValue(tables: Wp10Tables, quality: number): number {
  const lookup = createWp10Lookup(tables);
  return lookup.amuletQualityById.get(toInt(quality, 1))?.value ?? 100;
}

export function getAmuletMaxSockets(tables: Wp10Tables, templateId: number): number {
  const lookup = createWp10Lookup(tables);
  return lookup.amuletTemplateById.get(toInt(templateId, 0))?.socket ?? 0;
}

export function getAmuletRankName(tables: Wp10Tables, rank: number): string {
  const lookup = createWp10Lookup(tables);
  return lookup.amuletRankById.get(toInt(rank, 1))?.name ?? `阶位 ${rank}`;
}

export interface Wp10AmuletSlotOpenQuote {
  socketIndex: number;
  copper: number;
  vipRequired: number;
}

/** 开第 `nextSocketIndex`（1-based）个槽位；成本/贵族门槛来自 `amulet_slot_opens`。 */
export function getAmuletSlotOpenQuote(
  tables: Wp10Tables,
  nextSocketIndex: number,
): Wp10AmuletSlotOpenQuote | null {
  const lookup = createWp10Lookup(tables);
  const row = lookup.amuletSlotOpenById.get(toInt(nextSocketIndex, 0));
  if (!row) return null;
  return { socketIndex: row.id, copper: row.cost, vipRequired: row.vip_required };
}

export interface Wp10AmuletForgeQuote {
  currentRank: number;
  nextRank: number;
  maxRank: number;
  qualityValue: number;
  copper: number;
  specialId: number | null;
  specialEffectIds: number[];
}

/**
 * 护符神铸（升阶）：原版 `amulet_forge_tool` 表在 pkl 中缺失（见 meta.missingTables）。
 * 成本适配：`amulet_qualitys.value × 50 × 目标阶位` 铜钱；达到阶位 2 起可读取 `amulet_specials`。
 */
export function getAmuletForgeQuote(
  tables: Wp10Tables,
  input: { templateId: number; quality: number; rank: number },
): Wp10AmuletForgeQuote | null {
  const lookup = createWp10Lookup(tables);
  const ranks = [...lookup.amuletRankById.keys()].sort((a, b) => a - b);
  const maxRank = Math.max(WP10_AMULET_MAX_RANK, ...ranks);
  const currentRank = clamp(toInt(input.rank, 1), 1, maxRank);
  if (currentRank >= maxRank) return null;
  const nextRank = currentRank + 1;
  const qualityValue = getAmuletQualityValue(tables, input.quality);
  const specials = lookup.amuletSpecialsByTemplate.get(toInt(input.templateId, 0)) ?? [];
  const matched = specials.find((row) => row.id === nextRank) ?? specials[0] ?? null;
  const specialEffectIds = matched
    ? [matched.idsuit_effect1, matched.idsuit_effect2, matched.idsuit_effect3, matched.idsuit_effect4].filter(
        (value): value is number => typeof value === 'number' && value > 0,
      )
    : [];
  return {
    currentRank,
    nextRank,
    maxRank,
    qualityValue,
    copper: qualityValue * 50 * nextRank,
    specialId: matched?.id ?? null,
    specialEffectIds,
  };
}

export function getAmuletSpecialEffects(
  tables: Wp10Tables,
  templateId: number,
  specialId?: number | null,
): number[] {
  const lookup = createWp10Lookup(tables);
  const specials = lookup.amuletSpecialsByTemplate.get(toInt(templateId, 0)) ?? [];
  const row = specialId != null ? specials.find((entry) => entry.id === specialId) : specials[0];
  if (!row) return [];
  return [row.idsuit_effect1, row.idsuit_effect2, row.idsuit_effect3, row.idsuit_effect4].filter(
    (value): value is number => typeof value === 'number' && value > 0,
  );
}

export interface Wp10AmuletExchangeQuote {
  templateId: number;
  name: string;
  quality: number;
  maxSockets: number;
  copper: number;
}

/** 护符兑换（`ui_buttons#51`）：成本适配为 `amulet_qualitys.value × 100` 铜钱。 */
export function getAmuletExchangeQuote(tables: Wp10Tables, templateId: number): Wp10AmuletExchangeQuote | null {
  const lookup = createWp10Lookup(tables);
  const template = lookup.amuletTemplateById.get(toInt(templateId, 0));
  if (!template) return null;
  return {
    templateId: template.id,
    name: template.name ?? `护符 ${template.id}`,
    quality: template.quality,
    maxSockets: template.socket,
    copper: getAmuletQualityValue(tables, template.quality) * 100,
  };
}

export function getAmuletDisassembleRefund(tables: Wp10Tables, quality: number): number {
  return getAmuletQualityValue(tables, quality) * 20;
}

/* -------------------------------------------------------------------------- */
/* 4.1 护符自身神铸特技 → 战斗属性（S0-1 战力单一管道）                        */
/* -------------------------------------------------------------------------- */

export interface Wp10AmuletAttributeBonuses {
  /** 当前阶位生效的神铸特技效果 id（`gem_suits.id`）；未神铸 / 无特技 / 无效时为 null */
  effectId: number | null;
  propertyName: string | null;
  propertyValue: number;
  flatBonuses: StatBonus[];
  percentageBonuses: PercentageModifiers;
}

/**
 * 护符自身属性（S0-1）：原版护符表（`amulet_templates/qualitys/ranks`）只有品质与槽位数，
 * 没有独立数值列；护符自身战力来自「神铸特技」——`amulet_specials` 行的 `idsuit_effect1..4`
 * 依次对应阶位 1..4（桃符 / 金符 / 玉符 / 秘符）生效的 `gem_suits` 效果行。
 * - 未神铸（`specialId` 为空）的桃符不提供自身属性；
 * - 神铸后取 `specialId` 对应特技行在当前阶位的那一档效果（`property_name/property_value`）；
 * - 词条落位口径与法宝词条完全一致（`resolveWp10PropertyAttributeBonuses`：绝对值词条落
 *   ATK/DEF/HP，百分点词条 ÷100 落百分比，无引擎字段的韧性/先攻显式忽略）。
 * @param input.rank 护符当前阶位（1..4，超出范围按边界阶位取值）
 * @param input.specialId 护符已获得的神铸特技行 id；为空表示尚未神铸出特技
 */
export function getAmuletAttributeBonuses(
  tables: Wp10Tables,
  input: { templateId: number; rank: number; specialId?: number | null },
): Wp10AmuletAttributeBonuses {
  const lookup = createWp10Lookup(tables);
  const empty: Wp10AmuletAttributeBonuses = {
    effectId: null,
    propertyName: null,
    propertyValue: 0,
    flatBonuses: [],
    percentageBonuses: emptyWp10Percentage(),
  };
  const specialId = toInt(input.specialId, 0);
  if (specialId <= 0) return empty;
  const specials = lookup.amuletSpecialsByTemplate.get(toInt(input.templateId, 0)) ?? [];
  const special = specials.find((row) => row.id === specialId);
  if (!special) return empty;
  const rank = clamp(toInt(input.rank, 1), 1, WP10_AMULET_MAX_RANK);
  const effectIds = [special.idsuit_effect1, special.idsuit_effect2, special.idsuit_effect3, special.idsuit_effect4];
  const effectId = effectIds[rank - 1];
  if (typeof effectId !== 'number' || effectId <= 0) return empty;
  const suit = lookup.gemSuitById.get(String(effectId));
  const propertyName = suit?.property_name ?? null;
  const propertyValue =
    typeof suit?.property_value === 'number' && Number.isFinite(suit.property_value) ? suit.property_value : 0;
  if (!propertyName || propertyValue === 0) {
    return { ...empty, effectId };
  }
  const resolved = resolveWp10PropertyAttributeBonuses({ [propertyName]: propertyValue });
  return { effectId, propertyName, propertyValue, ...resolved };
}

/* -------------------------------------------------------------------------- */
/* 5. 法宝：升级 / 降级 / 继承 / 制衡                                          */
/* -------------------------------------------------------------------------- */

export function getArtifactTemplateName(tables: Wp10Tables, templateId: number): string {
  const lookup = createWp10Lookup(tables);
  return lookup.artifactForgeInfoByTemplate.get(toInt(templateId, 0))?.name ?? `法宝 ${templateId}`;
}

export function getArtifactMaxLevel(tables: Wp10Tables): number {
  return tables.artifact_upgrade_advanceds.reduce((max, row) => Math.max(max, row.level), 1);
}

export function getArtifactNeedExp(tables: Wp10Tables, level: number): number {
  const row = tables.artifact_upgrade_advanceds.find((entry) => entry.level === level);
  return row?.need_exp ?? 0;
}

export interface Wp10ArtifactUpgradeQuote {
  currentLevel: number;
  targetLevel: number;
  maxLevel: number;
  copper: number;
  spirit: number;
  needExp: number;
}

/**
 * 法宝升级成本：目标等级的 `artifact_upgrades.stones` 作为铜钱成本，
 * 灵石成本按 `ceil(stones / 20)` 换算；`need_exp` 来自 `artifact_upgrade_advanceds`。
 */
export function getArtifactUpgradeQuote(tables: Wp10Tables, currentLevel: number): Wp10ArtifactUpgradeQuote | null {
  const maxLevel = getArtifactMaxLevel(tables);
  const level = clamp(toInt(currentLevel, 1), 1, maxLevel);
  if (level >= maxLevel) return null;
  const targetLevel = level + 1;
  const row = tables.artifact_upgrades.find((entry) => entry.level === targetLevel);
  const stones = row?.stones ?? 0;
  return {
    currentLevel: level,
    targetLevel,
    maxLevel,
    copper: stones,
    spirit: Math.ceil(stones / 20),
    needExp: getArtifactNeedExp(tables, level),
  };
}

export interface Wp10ArtifactExpResult {
  level: number;
  exp: number;
  levelsGained: number;
}

/** 累加法宝经验并按 `artifact_upgrade_advanceds.need_exp` 连续升阶（等级封顶）。 */
export function applyArtifactExp(
  tables: Wp10Tables,
  input: { level: number; exp: number; gain: number },
): Wp10ArtifactExpResult {
  const maxLevel = getArtifactMaxLevel(tables);
  let level = clamp(toInt(input.level, 1), 1, maxLevel);
  let exp = Math.max(0, toInt(input.exp, 0)) + Math.max(0, toInt(input.gain, 0));
  let levelsGained = 0;
  while (level < maxLevel) {
    const need = getArtifactNeedExp(tables, level);
    if (need <= 0 || exp < need) break;
    exp -= need;
    level += 1;
    levelsGained += 1;
  }
  if (level >= maxLevel) exp = 0;
  return { level, exp, levelsGained };
}

export interface Wp10ArtifactLuckResult {
  luck: number;
  chance: number;
}

/** 按 `artifact_luck_chances.id_level` 对应行的 chance 权重抽取幸运档（确定性）。 */
export function resolveArtifactLuck(
  tables: Wp10Tables,
  level: number,
  roll: number,
): Wp10ArtifactLuckResult {
  const lookup = createWp10Lookup(tables);
  const rows = [...(lookup.artifactLuckByLevel.get(toInt(level, 1)) ?? [])]
    .filter((row) => row.chance > 0)
    .sort((a, b) => a.id - b.id);
  if (rows.length === 0) return { luck: 0, chance: 0 };
  const total = rows.reduce((sum, row) => sum + row.chance, 0);
  const rollScaled = clamp(Number.isFinite(roll) ? roll : 0, 0, 0.999999999) * total;
  let cursor = 0;
  for (const row of rows) {
    cursor += row.chance;
    if (rollScaled < cursor) {
      return { luck: row.luck ?? 0, chance: round4(row.chance / total) };
    }
  }
  const last = rows[rows.length - 1]!;
  return { luck: last.luck ?? 0, chance: round4(last.chance / total) };
}

/* -------------------------------------------------------------------------- */
/* 5.1 法宝自身词条 → 战斗属性（S0-2 战力单一管道）                            */
/* -------------------------------------------------------------------------- */

/**
 * 法宝词条表 `artifact_attrib_params(idartifact_template, level, attrib, param)` 的读取口径
 * （原版客户端只带数据模型与 UI，未包含词条→战斗数值公式；此处为显式、可审计的适配策略）：
 *
 * 1. 累加语义：同一模板在多个等级重复给出同名 `attrib`（甚至同 level 多行），法宝当前等级 L
 *    的词条总值 = 所有 `level <= L` 的行按属性名累加 `param`。
 * 2. 绝对值词条（`WP10_FLAT_EFFECT_PROPERTIES`）：量级 400~1200，与 50 级英雄基础属性同阶
 *    （ATK≈1000 / DEF≈600 / HP≈9000），直接作为 StatBonus 绝对值叠加：
 *    - `spec_attack`、`spec_spell` → ATK
 *    - `spec_defence` → DEF
 *    - `spec_hp` → HP
 * 3. 百分点词条（`WP10_PERCENT_EFFECT_PROPERTIES`，`param ÷ 100`，与科技树/宝石同口径）：
 *    - `spec_hit`、`spec_crit` → critRateBonus
 *    - `spec_dodge` → dodgeRateBonus
 *    - `spec_block`、`spec_counter` → blockRateBonus
 *    - `spec_damage` → dmgBonus
 *    - `spec_protection`、`spec_crit_reduce` → dmgReduction（受 MAX_DAMAGE_REDUCTION 上限约束）
 *    - `spec_heroic` → critDamageBonus
 * 4. 不落数值字段的词条（忽略，不产生加成）：
 *    - `spec_resilience`、`spec_initiative`：原版「韧性 / 先攻」为独立对抗维度，本引擎
 *      PercentageModifiers 无对应字段；若按 ÷100 落 dmgReduction / speedPct，单件即会触顶
 *      95% 减伤或给出 +1000% 以上速度，属错误口径，故显式排除。
 *    - `spec1`~`spec6`、`skill`、`skill_mod`、`spec`、`normal_skill_mod`、
 *      `normal_additional_skill`、`additional_skill`：特殊效果 / 技能 ID，不是数值词条。
 * 该口径同样用于护符神铸特技（`getAmuletAttributeBonuses`），两处共用 `resolveWp10PropertyAttributeBonuses`。
 */
const WP10_FLAT_EFFECT_PROPERTIES: Readonly<Record<string, 'ATK' | 'DEF' | 'HP'>> = {
  spec_attack: 'ATK',
  spec_spell: 'ATK',
  spec_defence: 'DEF',
  spec_hp: 'HP',
};

const WP10_PERCENT_EFFECT_PROPERTIES: Readonly<Record<string, keyof PercentageModifiers>> = {
  spec_hit: 'critRateBonus',
  spec_crit: 'critRateBonus',
  spec_dodge: 'dodgeRateBonus',
  spec_block: 'blockRateBonus',
  spec_counter: 'blockRateBonus',
  spec_damage: 'dmgBonus',
  spec_protection: 'dmgReduction',
  spec_crit_reduce: 'dmgReduction',
  spec_heroic: 'critDamageBonus',
};

export interface Wp10PropertyAttributeBonuses {
  flatBonuses: StatBonus[];
  percentageBonuses: PercentageModifiers;
}

/**
 * 将「原版词条属性名 → 数值」聚合表落位到战斗属性（法宝词条与护符神铸特技共用口径，见上方注释）。
 * 纯函数、确定性：同一输入恒得同一输出（dmgReduction 受 MAX_DAMAGE_REDUCTION 上限约束）。
 */
export function resolveWp10PropertyAttributeBonuses(totals: Record<string, number>): Wp10PropertyAttributeBonuses {
  const percentage = emptyWp10Percentage();
  const flatMap = new Map<'ATK' | 'DEF' | 'HP', number>();
  for (const name of Object.keys(totals).sort((a, b) => a.localeCompare(b))) {
    const total = totals[name]!;
    if (!Number.isFinite(total) || total === 0) continue;
    const flatStat = WP10_FLAT_EFFECT_PROPERTIES[name];
    if (flatStat) {
      flatMap.set(flatStat, (flatMap.get(flatStat) ?? 0) + total);
      continue;
    }
    const field = WP10_PERCENT_EFFECT_PROPERTIES[name];
    if (!field) continue;
    const value = total / 100;
    if (field === 'dmgReduction') {
      percentage.dmgReduction = Math.min(MAX_DAMAGE_REDUCTION, (percentage.dmgReduction ?? 0) + value);
    } else {
      percentage[field] = (percentage[field] ?? 0) + value;
    }
  }
  const flatBonuses: StatBonus[] = [...flatMap.entries()]
    .filter(([, value]) => value > 0)
    .map(([stat, value]) => ({ stat, value }))
    .sort((a, b) => a.stat.localeCompare(b.stat));
  return { flatBonuses, percentageBonuses: percentage };
}

/**
 * 汇聚多个「词条属性加成」来源（法宝/护符自身词条、灵兽专精，以及后续主城拼图/军团科技/称号等全队来源）。
 * 纯函数、确定性：flatBonuses 按 stat 累加并升序输出；percentageBonuses 逐源走 mergeWp10Percentage
 * （dmgReduction 封顶 MAX_DAMAGE_REDUCTION）；零值/非有限值被忽略。
 * 无任何有效加成时返回 undefined，调用方无需为「空来源」改变既有管道状态。
 */
export function mergeWp10PropertyAttributeBonuses(
  sources: readonly (Wp10PropertyAttributeBonuses | null | undefined)[],
): Wp10PropertyAttributeBonuses | undefined {
  const flatMap = new Map<StatBonus['stat'], number>();
  let percentage: PercentageModifiers | undefined;
  for (const source of sources) {
    if (!source) continue;
    for (const bonus of source.flatBonuses) {
      if (!Number.isFinite(bonus.value) || bonus.value === 0) continue;
      flatMap.set(bonus.stat, (flatMap.get(bonus.stat) ?? 0) + bonus.value);
    }
    const pct = source.percentageBonuses;
    if (pct && Object.values(pct).some((value) => typeof value === 'number' && Number.isFinite(value) && value !== 0)) {
      percentage = mergeWp10Percentage(percentage ?? emptyWp10Percentage(), pct);
    }
  }
  const flatBonuses: StatBonus[] = [...flatMap.entries()]
    .filter(([, value]) => value !== 0)
    .map(([stat, value]) => ({ stat, value }))
    .sort((a, b) => a.stat.localeCompare(b.stat));
  if (flatBonuses.length === 0 && !percentage) return undefined;
  return { flatBonuses, percentageBonuses: percentage ?? emptyWp10Percentage() };
}

export interface Wp10ArtifactAttributeBonuses {
  /** 截至该等级按属性名累加的原始词条总值（调试 / 面板展示用） */
  totals: Record<string, number>;
  flatBonuses: StatBonus[];
  percentageBonuses: PercentageModifiers;
}

/**
 * 法宝在指定等级提供的自身属性加成（纯函数、确定性）。
 * @param templateId `artifact_templates.idartifact_template`
 * @param level 法宝当前等级（< 1 视为 1；仅统计 `level <= 当前等级` 的词条行）
 */
export function getArtifactAttributeBonuses(
  tables: Wp10Tables,
  templateId: number,
  level: number,
  forgeLevel = 0,
): Wp10ArtifactAttributeBonuses {
  const lookup = createWp10Lookup(tables);
  const totals: Record<string, number> = {};
  const currentLevel = Math.max(1, toInt(level, 1));
  const rows = lookup.artifactAttribParamsByTemplate.get(toInt(templateId, 0)) ?? [];
  for (const row of rows) {
    if (row.level > currentLevel) break; // 已按 level,id 升序
    const param = Number.isFinite(row.param) ? row.param : 0;
    if (param === 0) continue;
    const name = lookup.artifactAttributeById.get(row.attrib)?.name;
    if (!name) continue;
    totals[name] = (totals[name] ?? 0) + param;
  }
  const base = resolveWp10PropertyAttributeBonuses(totals);
  const bonusPct = getArtifactForgeBonusPct(tables, forgeLevel);
  if (bonusPct <= 0) return { totals, ...base };
  const factor = 1 + bonusPct / 100;
  const percentage: PercentageModifiers = { ...base.percentageBonuses };
  for (const key of Object.keys(percentage) as (keyof PercentageModifiers)[]) {
    const value = percentage[key];
    if (typeof value === 'number' && Number.isFinite(value) && value !== 0) {
      percentage[key] = key === 'dmgReduction' ? Math.min(MAX_DAMAGE_REDUCTION, value * factor) : value * factor;
    }
  }
  return {
    totals,
    flatBonuses: base.flatBonuses.map((bonus) => ({ stat: bonus.stat, value: Math.round(bonus.value * factor) })),
    percentageBonuses: percentage,
  };
}

export interface Wp10ArtifactDowngradeQuote {
  currentLevel: number;
  /** 原版降级固定重置回 1 级（ArtifactDowngradeUI：`artifact.level = 1`）。 */
  targetLevel: number;
  /** 从 1 级升到当前等级累计消耗的铜钱（= 原版 `Artifact.GetCost(0, level)` 强化石总和）。 */
  totalCopper: number;
  /** 从 1 级升到当前等级累计消耗的灵石（每级 `ceil(stones / 20)`）。 */
  totalSpirit: number;
  /** 免费降级返还（原版 × 9 / 10）。 */
  freeCopper: number;
  freeSpirit: number;
  /** 消耗元宝降级返还（原版 100%）。 */
  paidCopper: number;
  paidSpirit: number;
  /** 消耗元宝降级的元宝价格（原版 `ConsumeUI.setConsume(10, 17, ...)`）。 */
  goldCost: number;
}

/**
 * 法宝降级报价（原版 ArtifactDowngradeUI.cs + Artifact.GetCost(0, level)）：
 * 累计消耗 = Σ_{lv=2..currentLevel} `artifact_upgrades[lv].stones`，降级后等级重置为 1；
 * 免费返还 × `freeReturnRate`（原版 9/10），消耗 `goldCost` 元宝（原版 10）返还 × `paidReturnRate`（原版 100%）。
 */
export function getArtifactDowngradeQuote(
  upgrades: ReadonlyArray<Wp10ArtifactUpgradeRow>,
  config: Wp10ArtifactDowngradeConfig,
  currentLevel: number,
): Wp10ArtifactDowngradeQuote | null {
  const level = toInt(currentLevel, 1);
  if (level <= 1) return null;
  const maxUpgradeLevel = upgrades.reduce((max, entry) => Math.max(max, toInt(entry.level, 0)), 0);
  const cappedLevel = Math.min(level, maxUpgradeLevel);
  let totalCopper = 0;
  let totalSpirit = 0;
  for (let target = 2; target <= cappedLevel; target += 1) {
    const row = upgrades.find((entry) => entry.level === target);
    const stones = Math.max(0, toInt(row?.stones ?? 0, 0));
    totalCopper += stones;
    totalSpirit += Math.ceil(stones / 20);
  }
  return {
    currentLevel: level,
    targetLevel: 1,
    totalCopper,
    totalSpirit,
    freeCopper: Math.floor(totalCopper * config.freeReturnRate),
    freeSpirit: Math.floor(totalSpirit * config.freeReturnRate),
    paidCopper: Math.floor(totalCopper * config.paidReturnRate),
    paidSpirit: Math.floor(totalSpirit * config.paidReturnRate),
    goldCost: config.goldCost,
  };
}

/** 按是否消耗元宝挑选法宝降级实际返还。 */
export function resolveArtifactDowngradeRefund(
  quote: Wp10ArtifactDowngradeQuote,
  useGold: boolean,
): { copper: number; spirit: number; goldCost: number } {
  if (useGold) return { copper: quote.paidCopper, spirit: quote.paidSpirit, goldCost: quote.goldCost };
  return { copper: quote.freeCopper, spirit: quote.freeSpirit, goldCost: 0 };
}

export interface Wp10ArtifactInheritQuote {
  copper: number;
  spirit: number;
}

/** 法宝继承：目标法宝继承来源法宝等级/经验，来源重置为 1 级；成本按来源等级换算。 */
export function getArtifactInheritQuote(tables: Wp10Tables, sourceLevel: number): Wp10ArtifactInheritQuote {
  const level = clamp(toInt(sourceLevel, 1), 1, getArtifactMaxLevel(tables));
  return { copper: level * 500, spirit: level * 50 };
}

export interface Wp10ArtifactZhihengQuote {
  gold: number;
  cooldownMs: number;
  timeRaw: number;
}

/**
 * 法宝制衡重铸：`artifact_zhihengs.gold` 为金币成本，`time` 按“小时”冷却适配（原表未注明单位）。
 */
export function getArtifactZhihengQuote(tables: Wp10Tables): Wp10ArtifactZhihengQuote | null {
  const row: Wp10ArtifactZhihengRow | undefined = tables.artifact_zhihengs[0];
  if (!row) return null;
  return { gold: row.gold, cooldownMs: row.time * 3_600_000, timeRaw: row.time };
}

export interface Wp10ArtifactExchangeQuote {
  templateId: number;
  name: string;
  quality: number;
  copper: number;
}

/** 法宝兑换：`artifact_templates.money` 为铜钱价（缺失时退化为 `reputation × 100`）。 */
export function getArtifactExchangeQuote(tables: Wp10Tables, templateId: number): Wp10ArtifactExchangeQuote | null {
  const lookup = createWp10Lookup(tables);
  const row = lookup.artifactTemplateById.get(toInt(templateId, 0));
  if (!row) return null;
  const copper = row.money ?? (row.reputation ?? 200) * 100;
  const info = lookup.artifactForgeInfoByTemplate.get(row.idartifact_template);
  return {
    templateId: row.idartifact_template,
    name: info?.name ?? `法宝 ${row.idartifact_template}`,
    quality: Math.max(2, toInt(info?.color, 2)),
    copper: Math.max(0, Math.round(copper)),
  };
}

export function listArtifactTemplates(tables: Wp10Tables): Array<{
  templateId: number;
  name: string;
  quality: number;
  copper: number;
  maxLevel: number;
}> {
  return [...tables.artifact_templates]
    .sort((a, b) => a.idartifact_template - b.idartifact_template)
    .map((row) => {
      const quote = getArtifactExchangeQuote(tables, row.idartifact_template);
      return quote
        ? { ...quote, maxLevel: getArtifactMaxLevel(tables) }
        : null;
    })
    .filter((entry): entry is { templateId: number; name: string; quality: number; copper: number; maxLevel: number } => entry !== null);
}

/* -------------------------------------------------------------------------- */
/* 6. 宝石：培养 / 拆解 / 套装                                                  */
/* -------------------------------------------------------------------------- */

export function getGemGrowRow(tables: Wp10Tables, quality: number): Wp10GemGrowRow | null {
  return createWp10Lookup(tables).gemGrowByQuality.get(toInt(quality, 2)) ?? tables.gem_grows[0] ?? null;
}

/** 宝石 Lv.`level` → 下一级所需经验（来自 gem_grows.grow{level+1}）。 */
export function getGemNextLevelExp(tables: Wp10Tables, quality: number, level: number): number {
  const row = getGemGrowRow(tables, quality);
  if (!row) return 0;
  const lv = clamp(toInt(level, 1), 1, WP10_GEM_MAX_LEVEL);
  if (lv >= WP10_GEM_MAX_LEVEL) return 0;
  return Math.max(0, toInt(recordNum(row, `grow${lv + 1}`, 0), 0));
}

export interface Wp10GemTrainQuote {
  trainId: number;
  trainType: number;
  copper: number;
  expGain: number;
  growRatio: number;
}

/** 宝石培养：默认取 `gem_trains` 最小 id 行；铜钱成本 = grow_value × 100，经验 = grow_value。 */
export function getGemTrainQuote(tables: Wp10Tables, trainId?: number): Wp10GemTrainQuote | null {
  const lookup = createWp10Lookup(tables);
  const sorted = [...tables.gem_trains].sort((a, b) => a.id - b.id);
  const row = trainId !== undefined ? lookup.gemTrainById.get(toInt(trainId, 0)) : sorted[0];
  if (!row) return null;
  return {
    trainId: row.id,
    trainType: row.type,
    copper: row.grow_value * 100,
    expGain: row.grow_value,
    growRatio: row.grow_ratio ?? 0,
  };
}

export interface Wp10GemExpResult {
  level: number;
  exp: number;
  levelsGained: number;
}

export function applyGemExp(
  tables: Wp10Tables,
  input: { quality: number; level: number; exp: number; gain: number },
): Wp10GemExpResult {
  let level = clamp(toInt(input.level, 1), 1, WP10_GEM_MAX_LEVEL);
  let exp = Math.max(0, toInt(input.exp, 0)) + Math.max(0, toInt(input.gain, 0));
  let levelsGained = 0;
  while (level < WP10_GEM_MAX_LEVEL) {
    const need = getGemNextLevelExp(tables, input.quality, level);
    if (need <= 0 || exp < need) break;
    exp -= need;
    level += 1;
    levelsGained += 1;
  }
  if (level >= WP10_GEM_MAX_LEVEL) exp = 0;
  return { level, exp, levelsGained };
}

/** 宝石拆解：返还 `gem_grows.value × level` 铜钱（原表无拆解返还表，显式适配）。 */
export function getGemDisassembleRefund(tables: Wp10Tables, quality: number, level: number): number {
  const grow = getGemGrowRow(tables, quality);
  if (!grow) return 0;
  return Math.max(0, Math.floor(toNum(grow.value, 0) * clamp(toInt(level, 1), 1, WP10_GEM_MAX_LEVEL)));
}

export function getGemColor(tables: Wp10Tables, templateId: number): number {
  const template = createWp10Lookup(tables).gemTemplateById.get(toInt(templateId, 0));
  if (!template) return 0;
  if (template.color !== undefined) return template.color;
  const property = tables.gem_propertys.find((row) => row.id === template.idproperty1);
  return property?.color ?? 0;
}

/**
 * 宝石成长值：当前等级累计投入的培养经验（Σ grow2..growLevel + 当前 exp），
 * 对应原版 `Gem.grow_value` 的累计成长语义（原版按三条属性成长累计，js-next 适配为累计培养经验）。
 */
export function getGemGrowthValue(
  grows: ReadonlyArray<Wp10GemGrowRow>,
  quality: number,
  level: number,
  exp: number,
): number {
  const row = grows.find((entry) => toInt(entry.quality, 0) === toInt(quality, 2)) ?? grows[0];
  if (!row) return 0;
  const lv = clamp(toInt(level, 1), 1, WP10_GEM_MAX_LEVEL);
  let safeExp = 0;
  if (lv < WP10_GEM_MAX_LEVEL) {
    const nextNeed = Math.max(0, toInt(recordNum(row, `grow${lv + 1}`, 0), 0));
    safeExp = nextNeed > 0 ? clamp(toInt(exp, 0), 0, nextNeed - 1) : Math.max(0, toInt(exp, 0));
  }
  let total = safeExp;
  for (let step = 2; step <= lv; step += 1) {
    total += Math.max(0, toInt(recordNum(row, `grow${step}`, 0), 0));
  }
  return total;
}

export interface Wp10OrangeGemRemoveQuote {
  /** 宝石成长值（累计培养经验）。 */
  growValue: number;
  /** 摘除返还的宝石碎片数量。 */
  shards: number;
  /** 需消耗的元宝（免费路径为 0；成长值为 0 时原版直接摘除且不扣元宝）。 */
  goldCost: number;
}

/**
 * 煌彩（橙）宝石摘除报价（原版 AmuletUI.cs / Gem.cs `cs_remove_orange_gem`）：
 * 免费返还 `growValue × freeShardRate`（原版 5）宝石碎片，无精华；
 * 消耗 `goldCost` 元宝（原版 10）返还 `growValue × paidShardRate`（原版 6.5，向下取整）宝石碎片。
 */
export function getOrangeGemRemoveQuote(
  grows: ReadonlyArray<Wp10GemGrowRow>,
  config: Wp10OrangeGemRemoveConfig,
  gem: { quality: number; level: number; exp: number },
  useGold: boolean,
): Wp10OrangeGemRemoveQuote {
  const growValue = getGemGrowthValue(grows, gem.quality, gem.level, gem.exp);
  const rate = useGold ? config.paidShardRate : config.freeShardRate;
  return {
    growValue,
    shards: Math.max(0, Math.floor(growValue * rate)),
    goldCost: useGold && growValue > 0 ? config.goldCost : 0,
  };
}

/** 单颗宝石提供的套装颜色点数：Lv.1-2=1，每 2 级 +1，最高 5。 */
export function gemColorPoints(level: number): number {
  const lv = Number.isFinite(level) ? Math.max(1, Math.floor(level)) : 1;
  return Math.min(5, Math.ceil(lv / 2));
}

export function doesGemSuitMatch(
  tables: Wp10Tables,
  suit: Wp10GemSuitRow,
  socketedGems: readonly { templateId: number; level: number }[],
): boolean {
  let blue = 0;
  let yellow = 0;
  let red = 0;
  let prismatic = 0;
  for (const gem of socketedGems) {
    const points = gemColorPoints(gem.level);
    const color = getGemColor(tables, gem.templateId);
    if (color === 0) blue += points;
    else if (color === 1) yellow += points;
    else if (color === 2) red += points;
    else prismatic += points;
  }
  const deficit =
    Math.max(0, (suit.blue_count ?? 0) - blue) +
    Math.max(0, (suit.yellow_count ?? 0) - yellow) +
    Math.max(0, (suit.red_count ?? 0) - red);
  return prismatic >= deficit;
}

export interface Wp10GemSuitResolution {
  suit: Wp10GemSuitRow;
  satisfied: boolean;
  bonuses: StatBonus[];
  dmgBonus: number;
  dmgReduction: number;
}

export function resolveActiveGemSuit(
  tables: Wp10Tables,
  suitId: string | null | undefined,
  socketedGems: readonly { templateId: number; level: number }[],
): Wp10GemSuitResolution | null {
  if (!suitId) return null;
  const suit = createWp10Lookup(tables).gemSuitById.get(String(suitId));
  if (!suit) return null;
  const satisfied = doesGemSuitMatch(tables, suit, socketedGems);
  return {
    suit,
    satisfied,
    bonuses: [],
    dmgBonus: 0,
    dmgReduction: 0,
  };
}

/* -------------------------------------------------------------------------- */
/* 7. 符石：合成 / 快速升级 / 共鸣套装                                          */
/* -------------------------------------------------------------------------- */

export interface Wp10RuneFuseQuote {
  runeType: number;
  targetRank: number;
  targetTemplateId: number | null;
  copper: number;
  spirit: number;
}

function runeUpgradeStepCost(targetRank: number): { copper: number; spirit: number } {
  return { copper: 500 * targetRank, spirit: 50 * targetRank };
}

export function getRuneFuseQuote(
  tables: Wp10Tables,
  input: { runeType: number; rank: number },
): Wp10RuneFuseQuote | null {
  const lookup = createWp10Lookup(tables);
  const rank = toInt(input.rank, 0);
  if (rank < 1 || rank >= WP10_RUNE_MAX_RANK) return null;
  const targetRank = rank + 1;
  const target = lookup.runeTemplateByTypeRank.get(`${input.runeType}:${targetRank}`) ?? null;
  const cost = runeUpgradeStepCost(targetRank);
  return { runeType: input.runeType, targetRank, targetTemplateId: target?.idrune_template ?? null, ...cost };
}

export interface Wp10RuneRapidUpQuote {
  runeType: number;
  fromRank: number;
  targetRank: number;
  targetTemplateId: number | null;
  copper: number;
  spirit: number;
}

/** 符石快速升级：从当前阶一次性补足到目标阶，成本逐阶累加。 */
export function getRuneRapidUpQuote(
  tables: Wp10Tables,
  input: { runeType: number; rank: number; targetRank: number },
): Wp10RuneRapidUpQuote | null {
  const lookup = createWp10Lookup(tables);
  const fromRank = clamp(toInt(input.rank, 1), 1, WP10_RUNE_MAX_RANK);
  const targetRank = clamp(toInt(input.targetRank, fromRank), 1, WP10_RUNE_MAX_RANK);
  if (targetRank <= fromRank) return null;
  let copper = 0;
  let spirit = 0;
  for (let rank = fromRank + 1; rank <= targetRank; rank += 1) {
    const step = runeUpgradeStepCost(rank);
    copper += step.copper;
    spirit += step.spirit;
  }
  const target = lookup.runeTemplateByTypeRank.get(`${input.runeType}:${targetRank}`) ?? null;
  return {
    runeType: input.runeType,
    fromRank,
    targetRank,
    targetTemplateId: target?.idrune_template ?? null,
    copper,
    spirit,
  };
}

export interface Wp10RuneSetResolution {
  set: Wp10RuneSetRow;
  bonuses: Array<{ spec: number; param: number }>;
  dmgBonus: number;
  dmgReduction: number;
}

/** 符文共鸣：装备中 rank ≥ set.level 的符文数量达到 set.num 即激活，取要求最高的一套。 */
export function resolveActiveWp10RuneSet(
  tables: Wp10Tables,
  equippedRunes: readonly { runeType: number; rank: number }[],
): Wp10RuneSetResolution | null {
  let best: Wp10RuneSetRow | null = null;
  for (const set of tables.rune_sets) {
    const qualified = equippedRunes.filter((rune) => rune.rank >= set.level).length;
    if (qualified >= set.num) {
      if (!best || set.num > best.num || (set.num === best.num && set.level > best.level)) best = set;
    }
  }
  if (!best) return null;
  const bonuses: Array<{ spec: number; param: number }> = [];
  if (best.spec1 !== undefined && best.param1 !== undefined) bonuses.push({ spec: best.spec1, param: best.param1 });
  if (best.spec2 !== undefined && best.param2 !== undefined) bonuses.push({ spec: best.spec2, param: best.param2 });
  return { set: best, bonuses, dmgBonus: 0, dmgReduction: 0 };
}

export function getRuneTemplate(
  tables: Wp10Tables,
  runeType: number,
  rank: number,
): Wp10RuneTemplateRow | null {
  return createWp10Lookup(tables).runeTemplateByTypeRank.get(`${runeType}:${rank}`) ?? null;
}

export function getRuneScore(tables: Wp10Tables, rank: number): number {
  return tables.rune_scores.find((row) => row.rank === rank)?.score ?? 0;
}

/* -------------------------------------------------------------------------- */
/* 8. 1,200 节点科技树：分支懒加载 / 前置 / 升级 / 加成                         */
/* -------------------------------------------------------------------------- */

export const WP10_TECH_BRANCH_LABELS: Readonly<Record<number, string>> = {
  2: '部队科技',
  4: '将领科技',
  6: '阵法科技',
};

export function getTechBranchLabel(branch: number): string {
  return WP10_TECH_BRANCH_LABELS[branch] ?? `科技分支 ${branch}`;
}

function resolveUiToNodeId(lookup: Wp10Lookup, uiId: number, preferredBranch?: number): number | null {
  const matches = lookup.tables.tech_tree_node_templates.filter((row) => row.id_ui === uiId);
  if (matches.length === 0) return null;
  if (preferredBranch !== undefined) {
    const sameBranch = matches.find((row) => row.tech_type === preferredBranch);
    if (sameBranch) return sameBranch.id;
  }
  return matches.reduce((min, row) => (row.id < min.id ? row : min), matches[0]!).id;
}

/** 返回节点直属前置节点（connect.previous 映射到模板 id；数据缺口如实跳过）。 */
export function getTechNodePrerequisiteIds(tables: Wp10Tables, nodeId: number): number[] {
  const lookup = createWp10Lookup(tables);
  const template = lookup.techTemplateById.get(toInt(nodeId, 0));
  if (!template) return [];
  const edges = lookup.techConnectByNext.get(template.id_ui) ?? [];
  const out = new Set<number>();
  for (const edge of edges) {
    if (edge.previous === template.id_ui) continue;
    const prereqId = resolveUiToNodeId(lookup, edge.previous, template.tech_type);
    if (prereqId !== null && prereqId !== template.id) out.add(prereqId);
  }
  return [...out].sort((a, b) => a - b);
}

export function getTechNodeChildIds(tables: Wp10Tables, nodeId: number): number[] {
  const lookup = createWp10Lookup(tables);
  const template = lookup.techTemplateById.get(toInt(nodeId, 0));
  if (!template) return [];
  const edges = lookup.techConnectByPrevious.get(template.id_ui) ?? [];
  const out = new Set<number>();
  for (const edge of edges) {
    if (edge.next === template.id_ui) continue;
    const childId = resolveUiToNodeId(lookup, edge.next, template.tech_type);
    if (childId !== null && childId !== template.id) out.add(childId);
  }
  return [...out].sort((a, b) => a - b);
}

function getTechNodeTreeIds(tables: Wp10Tables, template: Wp10TechNodeTemplateRow): number[] {
  const trees = new Set<number>();
  for (const row of tables.tech_tree_node_connects) {
    if (row.previous === template.id_ui || row.next === template.id_ui) trees.add(row.idtree);
  }
  return [...trees].sort((a, b) => a - b);
}

export function getTechNodeInfoRows(tables: Wp10Tables, nodeId: number): Wp10TechNodeInfoRow[] {
  return [...(createWp10Lookup(tables).techInfosByNode.get(toInt(nodeId, 0)) ?? [])];
}

/** 原版宝藏表中的“兵书残卷”类型（cost_treasure_typeN === 138 即残卷）。 */
export const WP10_TECH_SCROLL_TREASURE_TYPE = 138 as const;

/**
 * R3-C Ch.25/26：科技节点某一级的兵书残卷消耗。
 * 原版把残卷放在 cost_treasure_type2=138 / cost_treasure_count2 列，与 count2 的灵气倍率
 * 语义冲突——残卷走兵书抄录钱包（player_book_copy.scrolls），不得再折算成灵气。
 */
export function getTechLevelScrollCost(info: Wp10TechNodeInfoRow | null | undefined): number {
  if (!info) return 0;
  const raw = info as unknown as Record<string, unknown>;
  let total = 0;
  for (let slot = 1; slot <= 5; slot += 1) {
    if (raw[`cost_treasure_type${slot}`] === WP10_TECH_SCROLL_TREASURE_TYPE) {
      const count = Number(raw[`cost_treasure_count${slot}`] ?? 0);
      if (Number.isFinite(count) && count > 0) total += Math.round(count);
    }
  }
  return total;
}

/** R3-C Ch.25：取某节点某一级的配置行（含残卷所在列），供消耗预览与扣减校验复用。 */
export function getTechNodeLevelInfo(
  tables: Wp10Tables,
  nodeId: number,
  level: number,
): Wp10TechNodeInfoRow | null {
  const lookup = createWp10Lookup(tables);
  const rows = lookup.techInfosByNode.get(toInt(nodeId, 0)) ?? [];
  return rows.find((row) => row.idtech_point === toInt(level, 0)) ?? null;
}

/** 科技节点第 `level` 级成本：count1 → 铜钱；count2 → 灵石（×50）；残卷行（type=138）不计入灵气。 */
export function getTechLevelCost(
  info: Wp10TechNodeInfoRow,
): { copper: number; spirit: number } {
  const copper = Math.max(0, Math.round(info.cost_treasure_count1 ?? 0));
  const spiritUnits =
    info.cost_treasure_type2 === WP10_TECH_SCROLL_TREASURE_TYPE ? 0 : (info.cost_treasure_count2 ?? 0);
  const spirit = Math.max(0, Math.round(spiritUnits * 50));
  return { copper, spirit };
}

export interface Wp10TechNodeLevelDef {
  level: number;
  type: string;
  param: number;
  cdTimeSec: number;
  cost: { copper: number; spirit: number };
  tooltip?: number;
}

export function buildTechNodeView(
  tables: Wp10Tables,
  template: Wp10TechNodeTemplateRow,
  currentLevel = 0,
): Wp10TechBranchNode {
  const infos = getTechNodeInfoRows(tables, template.id);
  const primary = infos[0] ?? null;
  return {
    id: template.id,
    uiId: template.id_ui,
    branch: template.tech_type,
    maxLevel: template.max_tech_point,
    ...(template.reqlevel !== undefined ? { reqLevel: template.reqlevel } : {}),
    icon: template.icon,
    treeIds: getTechNodeTreeIds(tables, template),
    prerequisiteIds: getTechNodePrerequisiteIds(tables, template.id),
    childIds: getTechNodeChildIds(tables, template.id),
    primaryType: primary?.type ?? null,
    primaryParam: primary?.param ?? null,
    cdTimeSec: primary?.cd_time ?? 0,
    currentLevel: clamp(toInt(currentLevel, 0), 0, template.max_tech_point),
  };
}

export function listTechBranches(tables: Wp10Tables): Wp10TechBranchSummary[] {
  const lookup = createWp10Lookup(tables);
  const branches = [...lookup.techNodeIdsByBranch.entries()].sort((a, b) => a[0] - b[0]);
  return branches.map(([branch, nodeIds]) => {
    const templates = nodeIds
      .map((id) => lookup.techTemplateById.get(id))
      .filter((row): row is Wp10TechNodeTemplateRow => row !== undefined);
    const treeIds = new Set<number>();
    const uiIds = new Set(templates.map((row) => row.id_ui));
    for (const row of tables.tech_tree_node_connects) {
      if (uiIds.has(row.previous) || uiIds.has(row.next)) treeIds.add(row.idtree);
    }
    const reqLevels = templates
      .map((row) => row.reqlevel)
      .filter((value): value is number => typeof value === 'number');
    return {
      branch,
      label: getTechBranchLabel(branch),
      nodeCount: templates.length,
      treeCount: treeIds.size,
      trees: [...treeIds].sort((a, b) => a - b),
      ...(reqLevels.length > 0
        ? { minReqLevel: Math.min(...reqLevels), maxReqLevel: Math.max(...reqLevels) }
        : {}),
    };
  });
}

export function buildTechBranch(
  tables: Wp10Tables,
  input: { branch: number; offset?: number; limit?: number; techLevels?: Record<string, number> },
): Wp10TechBranchResponse {
  const lookup = createWp10Lookup(tables);
  const branch = toInt(input.branch, 0);
  const allIds = lookup.techNodeIdsByBranch.get(branch) ?? [];
  const offset = clamp(toInt(input.offset, 0), 0, Math.max(0, allIds.length));
  const limit = clamp(toInt(input.limit, 60), 1, 120);
  const pageIds = allIds.slice(offset, offset + limit);
  const levels = input.techLevels ?? {};
  const nodes: Wp10TechBranchNode[] = [];
  for (const id of pageIds) {
    const template = lookup.techTemplateById.get(id);
    if (!template) continue;
    nodes.push(buildTechNodeView(tables, template, levels[String(id)] ?? 0));
  }
  return {
    branch,
    label: getTechBranchLabel(branch),
    total: allIds.length,
    offset,
    limit,
    nodes,
  };
}

export function getTechNodeDetail(
  tables: Wp10Tables,
  nodeId: number,
  currentLevel = 0,
): { node: Wp10TechBranchNode; levels: Wp10TechNodeLevelDef[] } | null {
  const lookup = createWp10Lookup(tables);
  const template = lookup.techTemplateById.get(toInt(nodeId, 0));
  if (!template) return null;
  const levels: Wp10TechNodeLevelDef[] = getTechNodeInfoRows(tables, template.id).map((info) => ({
    level: info.idtech_point,
    type: info.type,
    param: info.param,
    cdTimeSec: info.cd_time,
    cost: getTechLevelCost(info),
    ...(info.tooltip !== undefined ? { tooltip: info.tooltip } : {}),
  }));
  return { node: buildTechNodeView(tables, template, currentLevel), levels };
}

export type Wp10TechUpgradeCheck =
  | { ok: true; nodeId: number; targetLevel: number; cost: { copper: number; spirit: number }; cdTimeSec: number }
  | {
      ok: false;
      nodeId: number;
      reason: 'NOT_FOUND' | 'MAX_LEVEL' | 'LEVEL_TOO_LOW' | 'PREREQUISITE' | 'NO_LEVEL_INFO';
      message: string;
      missingPrerequisiteIds?: number[];
      targetLevel?: number;
      reqLevel?: number;
    };

/**
 * 科技节点升级前置校验：
 * 1) 模板/等级行存在；2) 未达 max_tech_point；3) 主公等级 ≥ reqlevel；
 * 4) 所有直属前置节点（connect.previous 映射）至少 1 级。
 */
export function checkTechNodeUpgrade(
  tables: Wp10Tables,
  input: { nodeId: number; techLevels: Record<string, number>; playerLevel: number },
): Wp10TechUpgradeCheck {
  const lookup = createWp10Lookup(tables);
  const nodeId = toInt(input.nodeId, 0);
  const template = lookup.techTemplateById.get(nodeId);
  if (!template) return { ok: false, nodeId, reason: 'NOT_FOUND', message: `科技节点 ${nodeId} 不存在` };
  const currentLevel = clamp(toInt(input.techLevels[String(nodeId)] ?? 0, 0), 0, template.max_tech_point);
  if (currentLevel >= template.max_tech_point) {
    return { ok: false, nodeId, reason: 'MAX_LEVEL', message: '该科技节点已满级' };
  }
  if (typeof template.reqlevel === 'number' && input.playerLevel < template.reqlevel) {
    return {
      ok: false,
      nodeId,
      reason: 'LEVEL_TOO_LOW',
      message: `需要主公等级 ${template.reqlevel}`,
      reqLevel: template.reqlevel,
      targetLevel: currentLevel + 1,
    };
  }
  const prereqs = getTechNodePrerequisiteIds(tables, nodeId);
  const missing = prereqs.filter((id) => toInt(input.techLevels[String(id)] ?? 0, 0) < 1);
  if (missing.length > 0) {
    return {
      ok: false,
      nodeId,
      reason: 'PREREQUISITE',
      message: '前置科技节点尚未研究',
      missingPrerequisiteIds: missing,
      targetLevel: currentLevel + 1,
    };
  }
  const targetLevel = currentLevel + 1;
  const info = (lookup.techInfosByNode.get(nodeId) ?? []).find((row) => row.idtech_point === targetLevel);
  if (!info) {
    return { ok: false, nodeId, reason: 'NO_LEVEL_INFO', message: '该等级缺少科技配置行', targetLevel };
  }
  return {
    ok: true,
    nodeId,
    targetLevel,
    cost: getTechLevelCost(info),
    cdTimeSec: info.cd_time,
  };
}

/**
 * 科技节点词条类型 → 百分比修正映射（param 按“百分点”处理，÷100 后写入 PercentageModifiers）。
 * 覆盖 pkl 中全部 19 种 tech_tree_node_infos.type。
 */
export function addTechParamToPercentage(
  percentage: PercentageModifiers,
  type: string,
  param: number,
): void {
  const value = Number.isFinite(param) ? param / 100 : 0;
  switch (type) {
    case 'spec_hp':
      percentage.hpPct = (percentage.hpPct ?? 0) + value;
      break;
    case 'spec_attack':
    case 'spec_spell':
    case 'spec_strength':
      percentage.atkPct = (percentage.atkPct ?? 0) + value;
      break;
    case 'spec_defence':
    case 'spec_leadership':
      percentage.defPct = (percentage.defPct ?? 0) + value;
      break;
    case 'spec_power':
      percentage.hpPct = (percentage.hpPct ?? 0) + value;
      break;
    case 'spec_fixeddamage':
    case 'spec_damage':
      percentage.dmgBonus = (percentage.dmgBonus ?? 0) + value;
      break;
    case 'spec_fixedprotection':
    case 'spec_protection':
    case 'spec_resilience':
      percentage.dmgReduction = Math.min(MAX_DAMAGE_REDUCTION, (percentage.dmgReduction ?? 0) + value);
      break;
    case 'spec_crit':
    case 'spec_hit':
      percentage.critRateBonus = (percentage.critRateBonus ?? 0) + value;
      break;
    case 'spec_crit_reduce':
      percentage.dmgReduction = Math.min(MAX_DAMAGE_REDUCTION, (percentage.dmgReduction ?? 0) + value);
      break;
    case 'spec_heroic':
      percentage.critDamageBonus = (percentage.critDamageBonus ?? 0) + value;
      break;
    case 'spec_dodge':
      percentage.dodgeRateBonus = (percentage.dodgeRateBonus ?? 0) + value;
      break;
    case 'spec_block':
    case 'spec_counter':
      percentage.blockRateBonus = (percentage.blockRateBonus ?? 0) + value;
      break;
    default:
      break;
  }
}

export interface Wp10TechTreeBonusResult {
  percentage: PercentageModifiers;
  totalLevels: number;
  activeNodeCount: number;
  byBranch: Record<string, number>;
}

/** 聚合玩家全部已研究科技节点的属性加成（用于 player-modifiers 与客户端预览共用）。 */
export function computeTechTreeBonuses(
  tables: Wp10Tables,
  techLevels: Record<string, number>,
): Wp10TechTreeBonusResult {
  const lookup = createWp10Lookup(tables);
  const percentage = emptyWp10Percentage();
  let totalLevels = 0;
  let activeNodeCount = 0;
  const byBranch: Record<string, number> = {};
  for (const [key, rawLevel] of Object.entries(techLevels)) {
    const level = Math.max(0, Math.trunc(rawLevel));
    if (level <= 0) continue;
    const nodeId = Number(key);
    if (!Number.isFinite(nodeId)) continue;
    const template = lookup.techTemplateById.get(nodeId);
    if (!template) continue;
    const capped = Math.min(level, template.max_tech_point);
    const infos = lookup.techInfosByNode.get(nodeId) ?? [];
    let counted = 0;
    for (const info of infos) {
      if (info.idtech_point <= capped) {
        addTechParamToPercentage(percentage, info.type, info.param);
        counted += 1;
      }
    }
    if (counted > 0) {
      activeNodeCount += 1;
      totalLevels += capped;
      const branchKey = String(template.tech_type);
      byBranch[branchKey] = (byBranch[branchKey] ?? 0) + capped;
    }
  }
  return { percentage, totalLevels, activeNodeCount, byBranch };
}

export interface Wp10TechQueueBuyQuote {
  gold: number;
  nextQueueBuys: number;
  maxBuys: number;
  addedSlots: number;
}

export function getTechQueueBuyQuote(tables: Wp10Tables, currentQueueBuys: number): Wp10TechQueueBuyQuote | null {
  const rows = [...tables.tech_tree_queue_buy_costs].sort((a, b) => a.idtimes - b.idtimes);
  if (rows.length === 0) return null;
  const buys = clamp(toInt(currentQueueBuys, 0), 0, rows.length);
  if (buys >= rows.length) return null;
  const row = rows[buys]!;
  return { gold: row.gold_cost, nextQueueBuys: buys + 1, maxBuys: rows.length, addedSlots: 1 };
}

export interface Wp10TechCdClearQuote {
  gold: number;
  clearedCount: number;
}

/** 科技队列 CD 清除：`tech_tree_queue_CDclear_costs.gold_cost × 队列中条目数`（至少 1 条才可清除）。 */
export function getTechCdClearQuote(tables: Wp10Tables, activeCount: number): Wp10TechCdClearQuote | null {
  const count = Math.max(0, Math.trunc(activeCount));
  if (count <= 0) return null;
  const row = tables.tech_tree_queue_CDclear_costs[0];
  if (!row) return null;
  return { gold: row.gold_cost * count, clearedCount: count };
}

export function getTechEffectName(tables: Wp10Tables, effectType: number): string {
  return createWp10Lookup(tables).techEffectNameById.get(toInt(effectType, 0)) ?? `effect_${effectType}`;
}

export function getEquipmentTypeRows(tables: Wp10Tables): Wp10EquipmentTypeRow[] {
  return [...tables.equipment_types];
}

/** 供客户端/服务端预览的通用默认百分比对象（所有字段为 0）。 */
export function normalizeWp10Percentage(percentage: PercentageModifiers): Required<PercentageModifiers> {
  return {
    hpPct: round4(percentage.hpPct ?? 0),
    atkPct: round4(percentage.atkPct ?? 0),
    defPct: round4(percentage.defPct ?? 0),
    speedPct: round4(percentage.speedPct ?? 0),
    critRateBonus: round4(percentage.critRateBonus ?? 0),
    critDamageBonus: round4(percentage.critDamageBonus ?? 0),
    blockRateBonus: round4(percentage.blockRateBonus ?? 0),
    dodgeRateBonus: round4(percentage.dodgeRateBonus ?? 0),
    dmgBonus: round4(percentage.dmgBonus ?? 0),
    dmgReduction: round4(Math.min(MAX_DAMAGE_REDUCTION, percentage.dmgReduction ?? 0)),
    initRage: round4(percentage.initRage ?? 0),
  };
}

/* -------------------------------------------------------------------------- */
/* R3-B 养成闭环：材料消耗、08 附魔与挖矿采灵、12 法宝锻造                      */
/* 所有数值均来自配置表（data/tables/seed/wp10-equipment-tech.json）            */
/* -------------------------------------------------------------------------- */

export interface Wp10MaterialCost {
  materialId: string;
  count: number;
  copper: number;
  spirit: number;
}

/** 07 装备炼化：按装备品阶（rank）读取玄铁消耗。 */
export function getEquipmentForgeMaterialCost(tables: Wp10Tables, rank: number): Wp10MaterialCost | null {
  const row = tables.forge_material_costs.find((entry) => entry.rank === toInt(rank, 0));
  if (!row) return null;
  return { materialId: row.material_id, count: row.count, copper: 0, spirit: 0 };
}

/** 11 护符：按操作类型读取护符锻造工具消耗（附带的 copper 为额外铜钱，可为 0）。 */
export function getAmuletForgeToolCost(
  tables: Wp10Tables,
  op: 'exchange' | 'slot_open' | 'forge' | 'swap',
): Wp10MaterialCost | null {
  const row = tables.amulet_forge_tool.find((entry) => entry.op === op);
  if (!row) return null;
  return { materialId: row.material_id, count: row.count, copper: row.copper ?? 0, spirit: 0 };
}

export interface Wp10GemSynthesisRecipe {
  quality: number;
  materialId: string;
  count: number;
  copper: number;
}

/** 09 宝石合成配方：按目标品质读取宝石精华消耗。 */
export function getGemSynthesisRecipe(tables: Wp10Tables, quality: number): Wp10GemSynthesisRecipe | null {
  const row = tables.gem_synthesis_recipes.find((entry) => entry.quality === toInt(quality, 0));
  if (!row) return null;
  return { quality: row.quality, materialId: row.material_id, count: row.count, copper: row.copper };
}

/** 09 宝石培养：按当前宝石等级读取宝石精华消耗（等级超过表内最大档位时沿用最高档）。 */
export function getGemTrainMaterial(tables: Wp10Tables, level: number): { materialId: string; count: number } | null {
  const rows = [...tables.gem_train_materials].sort((a, b) => a.level - b.level);
  if (rows.length === 0) return null;
  const target = Math.max(1, toInt(level, 1));
  const row = rows.find((entry) => entry.level === target) ?? rows[rows.length - 1]!;
  return { materialId: row.material_id, count: row.count };
}

/** 09 宝石分解：按宝石品质读取宝石碎片产出。 */
export function getGemDisassembleMaterial(
  tables: Wp10Tables,
  quality: number,
): { materialId: string; count: number } | null {
  const row = tables.gem_disassemble_materials.find((entry) => entry.quality === toInt(quality, 0));
  if (!row) return null;
  return { materialId: row.material_id, count: row.count };
}

/** 10 符石：按操作类型读取符石碎片消耗（附带的 copper/spirit 为额外资源成本）。 */
export function getRuneMaterialCost(
  tables: Wp10Tables,
  op: 'exchange' | 'fuse' | 'rapid_up',
): Wp10MaterialCost | null {
  const row = tables.rune_materials.find((entry) => entry.op === op);
  if (!row) return null;
  return { materialId: row.material_id, count: row.count, copper: row.copper ?? 0, spirit: row.spirit ?? 0 };
}

export interface Wp10RuneSlotRule {
  baseSlots: number;
  maxSlots: number;
  materialId: string;
  baseCount: number;
  countStep: number;
  baseCopper: number;
  copperStep: number;
}

export function getRuneSlotRule(tables: Wp10Tables): Wp10RuneSlotRule | null {
  const row = tables.rune_slot_rules[0];
  if (!row) return null;
  return {
    baseSlots: row.base_slots,
    maxSlots: row.max_slots,
    materialId: row.material_id,
    baseCount: row.base_count,
    countStep: row.count_step,
    baseCopper: row.base_copper,
    copperStep: row.copper_step,
  };
}

export interface Wp10RuneSlotOpenQuote {
  baseSlots: number;
  maxSlots: number;
  openedCount: number;
  nextSlotIndex: number;
  materialId: string;
  count: number;
  copper: number;
}

/** 10 符石开孔：已开启 openedCount 个扩展孔位时，下一个孔位的下标与递增成本。 */
export function getRuneSlotOpenQuote(tables: Wp10Tables, openedCount: number): Wp10RuneSlotOpenQuote | null {
  const rule = getRuneSlotRule(tables);
  if (!rule) return null;
  const capacity = Math.max(0, rule.maxSlots - rule.baseSlots);
  const opened = clamp(toInt(openedCount, 0), 0, capacity);
  if (opened >= capacity) return null;
  return {
    baseSlots: rule.baseSlots,
    maxSlots: rule.maxSlots,
    openedCount: opened,
    nextSlotIndex: rule.baseSlots + opened,
    materialId: rule.materialId,
    count: rule.baseCount + rule.countStep * opened,
    copper: rule.baseCopper + rule.copperStep * opened,
  };
}

export interface Wp10ArtifactMaterialExchangeQuote {
  materialId: string;
  copper: number;
  quantity: number;
}

/** 12 法宝精魄兑换：单次消耗铜钱换取的精魄数量。 */
export function getArtifactMaterialExchangeQuote(tables: Wp10Tables): Wp10ArtifactMaterialExchangeQuote | null {
  const row = tables.artifact_material_exchange[0];
  if (!row) return null;
  return { materialId: row.material_id, copper: row.copper, quantity: row.quantity };
}

/** 12 法宝锻造等级提供的战力乘区百分比（0 级取第一条表的 bonus_pct，通常为 0）。 */
export function getArtifactForgeBonusPct(tables: Wp10Tables, forgeLevel: number): number {
  const rows = [...tables.artifact_forge_levels].sort((a, b) => a.forgeLevel - b.forgeLevel);
  if (rows.length === 0) return 0;
  const max = rows[rows.length - 1]!.forgeLevel;
  const level = clamp(toInt(forgeLevel, 0), 0, max);
  let bonus = 0;
  for (const row of rows) {
    if (row.forgeLevel <= level) bonus = row.bonus_pct;
  }
  return bonus;
}

export function getArtifactMaxForgeLevel(tables: Wp10Tables): number {
  const rows = [...tables.artifact_forge_levels].sort((a, b) => a.forgeLevel - b.forgeLevel);
  return rows.length === 0 ? 0 : rows[rows.length - 1]!.forgeLevel;
}

export interface Wp10ArtifactForgeQuote {
  currentForgeLevel: number;
  nextForgeLevel: number;
  materialId: string;
  count: number;
  copper: number;
  currentBonusPct: number;
  nextBonusPct: number;
  maxForgeLevel: number;
}

/** 12 法宝锻造：当前锻造等级对应的消耗行（material_id/count/copper）产出下一等级。 */
export function getArtifactForgeQuote(tables: Wp10Tables, currentForgeLevel: number): Wp10ArtifactForgeQuote | null {
  const rows = [...tables.artifact_forge_levels].sort((a, b) => a.forgeLevel - b.forgeLevel);
  if (rows.length === 0) return null;
  const max = rows[rows.length - 1]!.forgeLevel;
  const level = clamp(toInt(currentForgeLevel, 0), 0, max);
  const row = rows.find((entry) => entry.forgeLevel === level);
  const next = rows.find((entry) => entry.forgeLevel === level + 1);
  if (!row || !next) return null;
  return {
    currentForgeLevel: level,
    nextForgeLevel: level + 1,
    materialId: row.material_id,
    count: row.count,
    copper: row.copper,
    currentBonusPct: row.bonus_pct,
    nextBonusPct: next.bonus_pct,
    maxForgeLevel: max,
  };
}

/* -------------------------------- 08 附魔 -------------------------------- */

export interface Wp10EnchantEquipmentQuote {
  targetLevel: number;
  copperCost: number;
  stoneCost: number;
  stat: 'ATK' | 'DEF';
  statGain: number;
  raisesMainTo: number | null;
}

/** 原版附魔仅作用于武器(1)/盔甲(2)两槽：equipment_types.enchantable === true 且类型为 1/2。 */
export function isEnchantableEquipmentType(tables: Wp10Tables, equipmentType: number): boolean {
  const type = toInt(equipmentType, 0);
  if (type !== 1 && type !== 2) return false;
  const row = tables.equipment_types.find((entry) => entry.id === type);
  return row ? row.enchantable === true : false;
}

/**
 * 08 装备附魔下一级报价（对照原版 EquipmentReinforceUI.cs L2177–2205 / L2251–2294）：
 * - 目标等级 = 当前附魔等级 + 1，价格行取 `enchant_prices[level = targetLevel]`（无行则不可附魔）；
 * - 铜钱：武器型取 `weapon`，其余（盔甲）取 `armor`；强化石：取 `enchant`（原版角色货币 enchant_stone → 配置映射的道具）；
 * - 原版 `enchant_level < 玩家等级`（Global.character_.level）为硬上限，由调用方传入 playerLevel 校验；
 * - `up === 1` 时原版把装备主模板升到 main.next_id（升阶转生），返回值 raisesMainTo 供服务端落库；
 * - `weapon_value` / `armor_value` 为当前等级的总加成（原版 Battle_Value.cs 按 enchant_prices[enchant_level] 一次性计入）。
 * - `equipment_enchants.require_enchant` 在原版 Assembly-CSharp / Assembly-CSharp-firstpass 中无任何引用，不作为门槛。
 */
export function getEnchantEquipmentQuote(
  tables: Wp10Tables,
  input: { equipmentType: number; currentEnhanceLevel: number; templateId?: number },
): Wp10EnchantEquipmentQuote | null {
  if (!isEnchantableEquipmentType(tables, input.equipmentType)) return null;
  const current = Math.max(0, toInt(input.currentEnhanceLevel, 0));
  const target = current + 1;
  const priceRow = tables.enchant_prices.find((entry) => entry.level === target);
  if (!priceRow) return null;
  const isWeapon = toInt(input.equipmentType, 0) === 1;
  const copperCost = isWeapon ? (priceRow.weapon ?? 0) : (priceRow.armor ?? 0);
  const stoneCost = priceRow.enchant ?? 0;
  const statGain = isWeapon ? (priceRow.weapon_value ?? 0) : (priceRow.armor_value ?? 0);
  let raisesMainTo: number | null = null;
  if (priceRow.up === 1 && input.templateId !== undefined) {
    const main = tables.equipment_mains.find((entry) => entry.id === input.templateId);
    const nextId = main?.next_id ?? null;
    if (nextId !== null && nextId > 0) raisesMainTo = nextId;
  }
  return {
    targetLevel: target,
    copperCost,
    stoneCost,
    stat: isWeapon ? 'ATK' : 'DEF',
    statGain,
    raisesMainTo,
  };
}

/** 已附魔装备在战斗中提供的 flat 属性加成（ATK/DEF，取当前附魔等级对应 enchant_prices 行的数值）。 */
export function getEquipmentEnchantStatBonus(
  tables: Wp10Tables,
  input: { equipmentType: number; enhanceLevel: number },
): StatBonus | null {
  const level = toInt(input.enhanceLevel, 0);
  if (level <= 0) return null;
  if (!isEnchantableEquipmentType(tables, input.equipmentType)) return null;
  const row = tables.enchant_prices.find((entry) => entry.level === level);
  if (!row) return null;
  const isWeapon = toInt(input.equipmentType, 0) === 1;
  const value = isWeapon ? (row.weapon_value ?? 0) : (row.armor_value ?? 0);
  if (value <= 0) return null;
  return { stat: isWeapon ? 'ATK' : 'DEF', value };
}

/**
 * 装备主属性（原版 Equipment.make / EquipmentPart.make）：
 * attack/defence/soldier + *_add × 强化等级 ÷ 100。
 * 原版 spell 为独立法攻；本引擎沿用既有 spec_spell → ATK 口径。
 */
export function getEquipmentMainStatBonuses(
  tables: Wp10Tables,
  input: { templateId: string | number; enhanceLevel: number },
): StatBonus[] {
  const templateId =
    typeof input.templateId === 'number'
      ? input.templateId
      : Number(/^(?:main_)?(\d+)$/i.exec(input.templateId)?.[1] ?? NaN);
  if (!Number.isFinite(templateId)) return [];
  const main = tables.equipment_mains.find((row) => row.id === templateId);
  if (!main) return [];
  const level = Math.max(0, toInt(input.enhanceLevel, 0));
  const attack = (main.attack ?? 0) + ((main.attack_add ?? 0) * level) / 100;
  const defence = (main.defence ?? 0) + ((main.defence_add ?? 0) * level) / 100;
  const spell = (main.spell ?? 0) + ((main.spell_add ?? 0) * level) / 100;
  const hp = (main.soldier ?? 0) + ((main.soldier_add ?? 0) * level) / 100;
  const map = new Map<'ATK' | 'DEF' | 'HP', number>();
  const add = (stat: 'ATK' | 'DEF' | 'HP', value: number) => {
    if (value > 0) map.set(stat, (map.get(stat) ?? 0) + value);
  };
  add('ATK', attack + spell);
  add('DEF', defence);
  add('HP', hp);
  return [...map.entries()]
    .map(([stat, value]) => ({ stat, value }))
    .sort((a, b) => a.stat.localeCompare(b.stat));
}

export interface Wp10ForgeRankBonuses {
  flatBonuses: StatBonus[];
  percentageBonuses: PercentageModifiers;
}

/**
 * 炼化阶位额外属性（equipment_forge_bonuss）。原版按 rank 取该档位词条；
 * 导出表中同档位以 type=2（防具）/type=4（武器）配对，映射回 idequipment_type 1/2。
 * 参数沿用原版 Mod_Result 口径：攻击/防御/兵力为绝对值，命中/暴击等为万分比。
 */
export function getEquipmentForgeRankBonuses(
  tables: Wp10Tables,
  input: { equipmentType: number; rank: number },
): Wp10ForgeRankBonuses {
  const rank = Math.max(0, toInt(input.rank, 0));
  if (rank <= 0) return { flatBonuses: [], percentageBonuses: {} };
  const wantedType = toInt(input.equipmentType, 0) === 1 ? 4 : 2;
  const rows = tables.equipment_forge_bonuss.filter(
    (row) => row.rank === rank && row.type === wantedType,
  );
  const flat = new Map<'ATK' | 'DEF' | 'HP', number>();
  const percentage: PercentageModifiers = {};
  const addFlat = (stat: 'ATK' | 'DEF' | 'HP', value: number) => {
    if (value > 0) flat.set(stat, (flat.get(stat) ?? 0) + value);
  };
  const addPct = (field: keyof PercentageModifiers, raw: number) => {
    if (!(raw > 0)) return;
    const value = raw / 10000;
    if (field === 'dmgReduction') {
      percentage.dmgReduction = Math.min(MAX_DAMAGE_REDUCTION, (percentage.dmgReduction ?? 0) + value);
    } else {
      percentage[field] = (percentage[field] ?? 0) + value;
    }
  };
  for (const row of rows) {
    for (const index of [1, 2, 3, 4] as const) {
      const type = row[`type${index}`] ?? 0;
      const param = row[`param${index}`] ?? 0;
      switch (type) {
        case 4:
        case 6:
          addFlat('ATK', param);
          break;
        case 5:
          addFlat('DEF', param);
          break;
        case 7:
          addFlat('HP', param);
          break;
        case 8:
          addPct('critRateBonus', param);
          break;
        case 9:
          addPct('dodgeRateBonus', param);
          break;
        case 10:
          addPct('critRateBonus', param);
          break;
        case 11:
        case 17:
          addPct('dmgReduction', param);
          break;
        case 12:
          addPct('critDamageBonus', param);
          break;
        case 16:
          addPct('dmgBonus', param);
          break;
        default:
          break;
      }
    }
  }
  return {
    flatBonuses: [...flat.entries()]
      .map(([stat, value]) => ({ stat, value }))
      .sort((a, b) => a.stat.localeCompare(b.stat)),
    percentageBonuses: percentage,
  };
}

/* -------------------------------- 08 采石（原版 EnchantUI） -------------------------------- */

/** 原版 vip_template 映射：每日金镐次数上限 goldenchantharvest_times 与终身可购银镐数 buy_silver。 */
export function getEnchantVipLimit(tables: Wp10Tables, vipLevel: number): { level: number; goldenHarvestTimes: number; buySilverLimit: number } {
  const level = Math.max(0, toInt(vipLevel, 0));
  const rows = [...tables.enchant_vip_limits].sort((a, b) => a.level - b.level);
  let chosen = rows[0];
  for (const row of rows) {
    if (row.level <= level) chosen = row;
  }
  return {
    level: chosen?.level ?? 0,
    goldenHarvestTimes: chosen?.goldenchantharvest_times ?? 0,
    buySilverLimit: chosen?.buy_silver ?? 0,
  };
}

/** 原版银镐购买价格（EnchantUI.cs setConsume(5, consume_tip=38) → cs_buysilver → sc_buysilver.cost）。 */
export function getEnchantSilverPurchase(tables: Wp10Tables): { goldCost: number; consumeTip: number } | null {
  const rows = [...tables.enchant_silver_purchase].sort((a, b) => a.id - b.id);
  const row = rows[0];
  if (!row) return null;
  return { goldCost: row.gold_cost, consumeTip: row.consume_tip };
}

/** 原版角色货币 enchant_stone 的背包道具映射（背包中实际发放/消耗的道具 itemId）。 */
export function getEnchantStoneItemId(tables: Wp10Tables): string | null {
  const rows = [...tables.enchant_stone_item].sort((a, b) => a.id - b.id);
  return rows[0]?.material_id ?? null;
}

/** 服务器时间（毫秒）换算为 UTC+8 当日秒数，用于匹配 `enchant_times`（原版服务端窗口）。 */
export function getUtc8SecondsOfDay(nowMs: number): number {
  const shifted = nowMs + 8 * 3_600_000;
  return Math.floor((shifted % 86_400_000) / 1000);
}

/** 原版每日 05:00（UTC+8）重置日（acsharp\RootUI.cs sc_player_refresh_fiveclock_0x24）：返回该时刻所属的业务日 YYYY-MM-DD。 */
export function getUtc8DayKey(nowMs: number): string {
  const shifted = new Date(nowMs + 8 * 3_600_000 - 5 * 3_600_000);
  const y = shifted.getUTCFullYear();
  const m = String(shifted.getUTCMonth() + 1).padStart(2, '0');
  const d = String(shifted.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/** 判断秒数是否落在某个采石时间窗口内：[start_time ?? 0, end_time)；支持跨午夜。 */
export function isInEnchantTimeWindow(
  row: { start_time?: number; end_time?: number },
  secondsOfDay: number,
): boolean {
  const start = row.start_time ?? 0;
  const end = row.end_time ?? 0;
  if (end === start) return false;
  if (end > start) return secondsOfDay >= start && secondsOfDay < end;
  return secondsOfDay >= start || secondsOfDay < end;
}

/** 当前秒数命中的采石窗口，未命中返回 null（窗口外所有采石操作均应拒绝）。 */
export function getEnchantTimeWindow(
  tables: Wp10Tables,
  secondsOfDay: number,
): Wp10EnchantTimeRow | null {
  return tables.enchant_times.find((row) => isInEnchantTimeWindow(row, secondsOfDay)) ?? null;
}

/**
 * 原版 EnchantUI.cs GetGoldCost(num)：金镐花费 = Σ_{i=1..num} enchant_harvest_golds[row.time = goldPickTimes + i].gold。
 * 任一档位缺行则返回 null（原版同样不允许越过配置表的可用次数）。
 */
export function getEnchantHarvestGoldCost(
  tables: Wp10Tables,
  goldPickTimes: number,
  times: number,
): { cost: number; rows: number[] } | null {
  const used = Math.max(0, toInt(goldPickTimes, 0));
  const count = toInt(times, 0);
  if (count <= 0) return null;
  const byTime = new Map<number, number>();
  for (const row of tables.enchant_harvest_golds) {
    byTime.set(row.time, row.gold ?? 0);
  }
  let cost = 0;
  const rows: number[] = [];
  for (let i = 1; i <= count; i += 1) {
    const gold = byTime.get(used + i);
    if (gold === undefined) return null;
    cost += gold;
    rows.push(gold);
  }
  return { cost, rows };
}

export interface Wp10EnchantDigChance {
  chanceId: number;
  name: string;
  num: number;
  isDouble: boolean;
  weight: number;
}

/**
 * 采石抽取权重：直接使用 enchant_harvest_chances 的原始概率字段（不再自造 weight 列）：
 * - mode=sliver 取 sliver_chance（存在龙脉 enchant_double 时取 buffed_sliver_chance）；
 * - mode=gold 取 gold_chance（存在龙脉时取 buffed_gold_chance）；
 * - 失败档（无任何概率字段）的权重 = max(0, 100 - 其余档位权重和)，其余档按权重归一化抽取。
 * 原版 type: 1/2/3/4/7 = 强化石(num × 2^enchant_double)，5(isdouble) = 龙脉层数 +1，6 = 失败（清空龙脉）。
 */
export function listEnchantDigChances(tables: Wp10Tables, mode: 'sliver' | 'gold', buffed: boolean): Wp10EnchantDigChance[] {
  const rows = [...tables.enchant_harvest_chances].sort((a, b) => a.id - b.id);
  const weights = rows.map((row) => {
    const raw = mode === 'sliver'
      ? (buffed ? (row.buffed_sliver_chance ?? row.sliver_chance) : row.sliver_chance)
      : (buffed ? (row.buffed_gold_chance ?? row.gold_chance) : row.gold_chance);
    const w = raw !== undefined && raw > 0 ? raw : 0;
    return { row, weight: w };
  });
  const positive = weights.reduce((sum, entry) => sum + entry.weight, 0);
  const failWeight = Math.max(0, 100 - positive);
  return weights
    .map((entry) => ({
      chanceId: entry.row.id,
      name: entry.row.name ?? '',
      num: entry.row.num ?? (entry.row.isdouble === true ? 0 : 0),
      isDouble: entry.row.isdouble === true,
      weight: entry.weight > 0 ? entry.weight : entry.weight === 0 && positive > 0 ? 0 : 0,
      failCandidate: entry.row.sliver_chance === undefined && entry.row.buffed_sliver_chance === undefined && entry.row.gold_chance === undefined && entry.row.buffed_gold_chance === undefined && entry.row.isdouble !== true,
    }))
    .map((entry) => (entry.failCandidate ? { ...entry, weight: failWeight } : entry))
    .map(({ failCandidate: _failCandidate, ...rest }) => rest)
    .filter((entry) => entry.weight > 0);
}

/** 按权重抽取一个采石结果（roll ∈ [0, 1)，由调用方注入种子随机源保证确定性）。 */
export function resolveEnchantDigChance(
  tables: Wp10Tables,
  input: { mode: 'sliver' | 'gold'; buffed: boolean; roll: number },
): Wp10EnchantDigChance | null {
  const pool = listEnchantDigChances(tables, input.mode, input.buffed);
  if (pool.length === 0) return null;
  const total = pool.reduce((sum, entry) => sum + entry.weight, 0);
  const roll = Math.min(Math.max(input.roll, 0), 0.999999999);
  let pick = roll * total;
  for (const entry of pool) {
    pick -= entry.weight;
    if (pick < 0) return entry;
  }
  return pool[pool.length - 1]!;
}

/** 原版 phaseDig 的纯计算：返回本次应发放的强化石数与结算后的龙脉层数。 */
export function applyEnchantPhaseDig(
  input: { isDouble: boolean; num: number; enchantDouble: number; keepDouble?: boolean },
): { stoneGain: number; nextDouble: number; isFail: boolean } {
  const double = Math.max(0, toInt(input.enchantDouble, 0));
  if (input.isDouble) {
    return { stoneGain: 0, nextDouble: Math.min(30, double + 1), isFail: false };
  }
  if (input.num > 0) {
    const stoneGain = input.num * 2 ** Math.min(30, double);
    return { stoneGain, nextDouble: input.keepDouble === true ? double : 0, isFail: false };
  }
  return { stoneGain: 0, nextDouble: input.keepDouble === true ? double : 0, isFail: true };
}

/** 原版龙脉保护（CSEnchantDragonProtect）结算档位：protect=true 用 type=2（少量石头 num），false 用 type=4（一些石头 num）。 */
export const WP10_ENCHANT_PROTECT_CHANCE_ID = { keep: 2, release: 4 } as const;
