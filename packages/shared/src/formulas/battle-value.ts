/**
 * WP0 战力构成公式（WP15 战力面板/对比复用）。
 *
 * 数据源：
 * - `battle_values` 110 行：按玩家总战力定位参考档位，并提供 8 类系统的参考值；
 * - `battle_value_ranks` 8 行：按 `desc`（而非错位 id）匹配类别，给出 B/A/S 阈值。
 *
 * 公式（版本 wp0.battle-value.v1）：
 * 1. 显式 `tierId` 优先；否则选取 `battle_values.battle_value <= 输入总战力`
 *    的最大档位（越界取首/尾档，保证结果确定）。
 * 2. 每个类别 `ratio = 实际值 / 该档参考值`，按 `ratio >= rank_s|rank_a|rank_b`
 *    依次评 S/A/B，否则 C；参考值缺失（原表该档未填）评 UNRANKED。
 * 3. 8 类贡献按实际值占比分摊输入总战力，使用最大余数法取整，贡献之和恒等于
 *    输入总战力（即使原表 `battle_value` 与各参考列不存在简单加和关系）。
 */
import type {
  BattleValueCategoryRow,
  BattleValueRankRow,
  BattleValueRow,
} from '../schemas/battle-parity.schema.js';
import type { BattleParityIndex } from '../battle/parity.js';

export const BATTLE_VALUE_FORMULA_VERSION = 'wp0.battle-value.v1' as const;

export const BATTLE_VALUE_CATEGORY_KEYS = [
  'startech',
  'equipment',
  'spirit',
  'recruit',
  'artifact',
  'amulet',
  'divinestar',
  'armystar',
] as const;
export type BattleValueCategoryKey = (typeof BATTLE_VALUE_CATEGORY_KEYS)[number];

export const BATTLE_VALUE_CATEGORY_LABELS: Readonly<Record<BattleValueCategoryKey, string>> = {
  startech: '星灵',
  equipment: '装备',
  spirit: '灵兽',
  recruit: '招募',
  artifact: '法宝',
  amulet: '护符',
  divinestar: '神将',
  armystar: '主角星阶',
};

export const BATTLE_VALUE_GRADES = ['C', 'B', 'A', 'S', 'UNRANKED'] as const;
export type BattleValueGrade = (typeof BATTLE_VALUE_GRADES)[number];

export const BATTLE_VALUE_CATEGORY_COLUMNS: Readonly<
  Record<BattleValueCategoryKey, keyof BattleValueRow>
> = {
  startech: 'startech_value',
  equipment: 'equip_value',
  spirit: 'spirit_value',
  recruit: 'general_value',
  artifact: 'aritfact_value',
  amulet: 'amulet_value',
  divinestar: 'devinestar_value',
  armystar: 'armystar_value',
};

const RANK_DESC_TO_KEY: Readonly<Record<string, BattleValueCategoryKey>> = {
  star_tech: 'startech',
  startech: 'startech',
  equipment: 'equipment',
  spirit: 'spirit',
  recruit: 'recruit',
  artifact: 'artifact',
  amulet: 'amulet',
  divinestar: 'divinestar',
  armystar: 'armystar',
};

export interface BattleValueRankThresholds {
  rankB: number;
  rankA: number;
  rankS: number;
}

export interface BattlePowerCategoryBreakdown {
  id: number | null;
  key: BattleValueCategoryKey;
  name: string;
  rawValue: number;
  expectedAtReference: number | null;
  ratio: number | null;
  grade: BattleValueGrade;
  thresholds: BattleValueRankThresholds | null;
  contribution: number;
  sharePct: number;
}

export interface BattlePowerReference {
  tierId: number;
  battleValue: number;
  sourceRow: BattleValueRow;
  policy: 'explicit-tier' | 'floor-by-battle-value';
}

export interface BattlePowerBreakdown {
  formulaVersion: typeof BATTLE_VALUE_FORMULA_VERSION;
  totalBattleValue: number;
  reference: BattlePowerReference;
  categories: BattlePowerCategoryBreakdown[];
}

export interface BattlePowerBreakdownInput {
  battleValue: number;
  tierId?: number;
  values: Partial<Record<BattleValueCategoryKey, number>>;
}

export function normalizeBattleValueCategoryName(name: string): BattleValueCategoryKey | null {
  const normalized = name.trim().toLowerCase();
  return RANK_DESC_TO_KEY[normalized] ?? null;
}

export function getBattleValueThresholds(
  rank: BattleValueRankRow,
): BattleValueRankThresholds {
  return { rankB: rank.rank_b, rankA: rank.rank_a, rankS: rank.rank_s };
}

export function gradeBattleValueRatio(
  ratio: number | null,
  thresholds: BattleValueRankThresholds | null,
): BattleValueGrade {
  if (ratio === null || thresholds === null) return 'UNRANKED';
  if (ratio >= thresholds.rankS) return 'S';
  if (ratio >= thresholds.rankA) return 'A';
  if (ratio >= thresholds.rankB) return 'B';
  return 'C';
}

export function getBattleValueReferenceRow(
  index: BattleParityIndex,
  input: { battleValue?: number; tierId?: number },
): BattlePowerReference {
  if (input.tierId !== undefined) {
    const row = index.battleValuesById.get(input.tierId);
    if (!row) throw new RangeError(`battle_values 不存在 id=${input.tierId}`);
    return {
      tierId: row.id,
      battleValue: row.battle_value,
      sourceRow: row,
      policy: 'explicit-tier',
    };
  }
  if (input.battleValue === undefined || !Number.isFinite(input.battleValue) || input.battleValue < 0) {
    throw new RangeError('缺少有效 battleValue 或 tierId');
  }
  const sorted = index.battleValuesSorted;
  const first = sorted[0];
  const last = sorted.at(-1);
  if (!first || !last) throw new RangeError('battle_values 为空');
  let selected = first;
  for (const row of sorted) {
    if (row.battle_value <= input.battleValue) selected = row;
    else break;
  }
  return {
    tierId: selected.id,
    battleValue: selected.battle_value,
    sourceRow: selected,
    policy: 'floor-by-battle-value',
  };
}

function allocateIntegerContributions(
  total: number,
  weights: readonly number[],
): number[] {
  const normalizedTotal = Math.max(0, Math.floor(total));
  const weightSum = weights.reduce((sum, weight) => sum + weight, 0);
  const effectiveWeights =
    weightSum > 0 ? weights : weights.map(() => 1);
  const effectiveSum = effectiveWeights.reduce((sum, weight) => sum + weight, 0);
  const exact = effectiveWeights.map((weight) => (normalizedTotal * weight) / effectiveSum);
  const floors = exact.map((value) => Math.floor(value));
  let remainder = normalizedTotal - floors.reduce((sum, value) => sum + value, 0);
  const order = exact
    .map((value, index) => ({ index, fraction: value - Math.floor(value) }))
    .sort((a, b) => b.fraction - a.fraction || a.index - b.index);
  for (let cursor = 0; remainder > 0; cursor += 1, remainder -= 1) {
    const target = order[cursor % order.length]!.index;
    floors[target] = (floors[target] ?? 0) + 1;
  }
  return floors;
}

function findCategoryRow(
  index: BattleParityIndex,
  key: BattleValueCategoryKey,
): BattleValueCategoryRow | undefined {
  for (const row of index.battleValueCategorysById.values()) {
    if (normalizeBattleValueCategoryName(row.name) === key) return row;
  }
  return undefined;
}

function findRankRow(
  index: BattleParityIndex,
  key: BattleValueCategoryKey,
): BattleValueRankRow | undefined {
  for (const row of index.battleValueRanksById.values()) {
    if (normalizeBattleValueCategoryName(row.desc) === key) return row;
  }
  return undefined;
}

export function computeBattlePowerBreakdown(
  index: BattleParityIndex,
  input: BattlePowerBreakdownInput,
): BattlePowerBreakdown {
  if (!Number.isFinite(input.battleValue) || input.battleValue < 0) {
    throw new RangeError(`非法总战力: ${String(input.battleValue)}`);
  }
  const reference = getBattleValueReferenceRow(index, {
    battleValue: input.battleValue,
    ...(input.tierId !== undefined ? { tierId: input.tierId } : {}),
  });
  const rawValues = BATTLE_VALUE_CATEGORY_KEYS.map((key) => {
    const value = input.values[key] ?? 0;
    if (!Number.isFinite(value) || value < 0) {
      throw new RangeError(`类别 ${key} 的值非法: ${String(value)}`);
    }
    return value;
  });
  const rawSum = rawValues.reduce((sum, value) => sum + value, 0);
  const contributions = allocateIntegerContributions(input.battleValue, rawValues);

  const categories = BATTLE_VALUE_CATEGORY_KEYS.map((key, categoryIndex) => {
    const categoryRow = findCategoryRow(index, key);
    const rankRow = findRankRow(index, key);
    const thresholds = rankRow ? getBattleValueThresholds(rankRow) : null;
    const column = BATTLE_VALUE_CATEGORY_COLUMNS[key];
    const expectedRaw = reference.sourceRow[column];
    const expectedAtReference =
      typeof expectedRaw === 'number' && Number.isFinite(expectedRaw) ? expectedRaw : null;
    const rawValue = rawValues[categoryIndex]!;
    const ratio =
      expectedAtReference !== null && expectedAtReference > 0
        ? rawValue / expectedAtReference
        : null;
    return {
      id: categoryRow?.id ?? null,
      key,
      name: BATTLE_VALUE_CATEGORY_LABELS[key],
      rawValue,
      expectedAtReference,
      ratio,
      grade: gradeBattleValueRatio(ratio, thresholds),
      thresholds,
      contribution: contributions[categoryIndex] ?? 0,
      sharePct: rawSum > 0 ? Math.round((rawValue / rawSum) * 10000) / 100 : 12.5,
    };
  });

  return {
    formulaVersion: BATTLE_VALUE_FORMULA_VERSION,
    totalBattleValue: contributions.reduce((sum, value) => sum + value, 0),
    reference,
    categories,
  };
}

