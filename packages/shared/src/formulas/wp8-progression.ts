/**
 * WP8 深度养成纯函数（确定性、无 I/O）。
 *
 * 配置全部来自 `wp8-progression.json`；随机判定只接收服务端注入的 seed，
 * 客户端仅用于展示预测，最终扣费/发奖/状态变化由服务端事务决定。
 */
import { createSeededRng } from '../math/prng.js';
import type { PercentageModifiers, StatBonus } from './stats.js';
import type { StatKey } from '../schemas/tables.schema.js';
import type {
  Wp8BonusView,
  Wp8DivineGeneralSettingsRow,
  Wp8DivineGeneralTrainingRow,
  Wp8DivineStarRow,
  Wp8DivineTrialStageRow,
  Wp8GeneralBookGuardRow,
  Wp8GeneralBookTemplateRow,
  Wp8GeneralShengjieBagRow,
  Wp8GeneralShengjieTemplateRow,
  Wp8GeneralStarPoolEntry,
  Wp8GeneralUpgradeRow,
  Wp8ProgressionTables,
  Wp8StatusBonus,
  Wp8TechBookCopySettingsRow,
} from '../schemas/wp8-progression.schema.js';

export type Wp8Currency = 'copper' | 'gold' | 'spirit' | 'stamina';

export interface Wp8CostQuote {
  currency: Wp8Currency | 'none';
  amount: number;
  free: boolean;
  sourceId: number | null;
}

export interface Wp8ModifierSummary {
  flatBonuses: StatBonus[];
  percentage: PercentageModifiers;
  views: Wp8BonusView[];
}

export interface Wp8ModifierInput {
  ownedBookIds?: readonly string[];
  shengjieCards?: readonly { templateId: string; upgradeId: number }[];
  divineNodeIds?: readonly string[];
  generalUpgrades?: readonly { generalId: string; level: number }[];
  generalStarLevel?: number;
}

export const GENERAL_STAR_LEVEL_BONUS_PCT = 0.005;
export const GENERAL_STAR_BREAKTHROUGH_BASE_EXP = 500;

export function wp8GeneralId(value: string | number): string {
  return `general_${String(value)}`;
}

export function parseWp8GeneralId(value: string | number): number | null {
  const text = String(value).trim();
  const match = /^(?:general_)?(-?\d+)$/.exec(text);
  if (!match) return null;
  const parsed = Number(match[1]);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : null;
}

export function wp8BookId(origId: number): string {
  return `book_${origId}`;
}

export function wp8ShengjieTemplateId(startId: number): string {
  return `sj_tpl_${startId}`;
}

export function parseWp8ShengjieStartId(templateId: string): number | null {
  const match = /^sj_tpl_(\d+)$/.exec(templateId.trim());
  if (!match) return null;
  const parsed = Number(match[1]);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : null;
}

export function currencyForTreasureType(treasureType: number): Wp8Currency {
  // ref: device/general_star_refresh_costs.json 已 ZigZag 解码，全表 treasure_type=39（旧 raw 为 78），
  // 在 WP8 将星刷新经济通道中对应灵气（spirit）扣费；4/8 等保持铜钱（copper）。
  if (treasureType === 39) return 'spirit';
  if (treasureType === 4 || treasureType === 8) return 'copper';
  if (treasureType === 38 || treasureType === 40) return 'copper';
  if (treasureType === 95) return 'copper';
  return 'copper';
}

export function getGeneralStarParams(tables: Wp8ProgressionTables) {
  return (
    tables.general_star_params[0] ?? {
      id: 0,
      challenge_free_times: 0,
      challenge_times: 0,
      max_round: 10,
      class_count: 0,
      revive_free_times: 0,
      revive_gold_cost: 0,
    }
  );
}

export function calcGeneralStarChallengeCost(
  tables: Wp8ProgressionTables,
  usedAttempts: number,
): Wp8CostQuote {
  const params = getGeneralStarParams(tables);
  if (usedAttempts < params.challenge_free_times) {
    return { currency: 'none', amount: 0, free: true, sourceId: null };
  }
  const paidIndex = usedAttempts - params.challenge_free_times + 1;
  const sorted = [...tables.general_star_challenge_costs].sort(
    (a, b) => a.idchallenge_time - b.idchallenge_time,
  );
  const row =
    sorted.find((item) => item.idchallenge_time >= paidIndex) ?? sorted[sorted.length - 1] ?? null;
  if (!row) return { currency: 'none', amount: 0, free: true, sourceId: null };
  return {
    currency: currencyForTreasureType(row.treasure_type),
    amount: Math.max(0, Math.ceil(row.param1)),
    free: row.param1 <= 0,
    sourceId: row.idchallenge_time,
  };
}

export function calcGeneralStarRefreshCost(
  tables: Wp8ProgressionTables,
  refreshUsed: number,
): Wp8CostQuote {
  const sorted = [...tables.general_star_refresh_costs].sort(
    (a, b) => a.idgeneral_count - b.idgeneral_count,
  );
  const row =
    sorted.find((item) => item.idgeneral_count >= refreshUsed + 1) ?? sorted[sorted.length - 1] ?? null;
  if (!row) return { currency: 'none', amount: 0, free: true, sourceId: null };
  return {
    currency: currencyForTreasureType(row.treasure_type),
    amount: Math.max(0, Math.ceil(row.param1)),
    free: row.param1 <= 0,
    sourceId: row.idgeneral_count,
  };
}

export function generalStarEnemyCount(tables: Wp8ProgressionTables, round: number): number {
  const sorted = [...tables.general_star_enemy_numbers].sort((a, b) => a.idround - b.idround);
  const row = sorted.find((item) => item.idround >= round) ?? sorted[sorted.length - 1];
  return Math.max(1, Math.floor(row?.number ?? 1));
}

export function generalStarExpReward(tables: Wp8ProgressionTables, enemyCount: number): number {
  const sorted = [...tables.general_star_exp_ratios].sort((a, b) => a.idgen_num - b.idgen_num);
  const row = sorted.find((item) => item.idgen_num >= enemyCount) ?? sorted[sorted.length - 1];
  if (!row) return 0;
  return Math.max(0, Math.round(row.ratio * Math.max(1, enemyCount)));
}

export function generalStarMaxLevel(tables: Wp8ProgressionTables): number {
  const keys = tables.general_star_level_chances
    .map((row) => row.idcategory_level)
    .filter((value): value is number => typeof value === 'number' && value > 0);
  return keys.length > 0 ? Math.max(...keys) : Math.max(1, tables.general_star_level_chances.length);
}

export function generalStarBreakthroughChancePct(
  tables: Wp8ProgressionTables,
  level: number,
): number {
  const rows = tables.general_star_level_chances;
  if (rows.length === 0) return 0;
  const keyed = rows
    .filter((row): row is typeof row & { idcategory_level: number } =>
      typeof row.idcategory_level === 'number',
    )
    .sort((a, b) => a.idcategory_level - b.idcategory_level);
  if (keyed.length === 0) return Math.max(0, Math.min(100, rows[0]!.chance));
  const target = Math.max(1, Math.floor(level) + 1);
  const exact = keyed.find((row) => row.idcategory_level === target);
  if (exact) return Math.max(0, Math.min(100, exact.chance));
  const lower = [...keyed].reverse().find((row) => row.idcategory_level <= target) ?? keyed[0]!;
  return Math.max(0, Math.min(100, lower.chance));
}

export function attemptGeneralStarBreakthrough(
  tables: Wp8ProgressionTables,
  level: number,
  seed: number,
): { chancePct: number; success: boolean; nextLevel: number; maxLevel: number } {
  const maxLevel = generalStarMaxLevel(tables);
  const chancePct = generalStarBreakthroughChancePct(tables, level);
  if (level >= maxLevel || chancePct <= 0) {
    return { chancePct, success: false, nextLevel: level, maxLevel };
  }
  const rng = createSeededRng(seed);
  const success = rng.next() * 100 < chancePct;
  return { chancePct, success, nextLevel: success ? level + 1 : level, maxLevel };
}

export interface GeneralStarExpResult {
  level: number;
  exp: number;
  attempts: Array<{ consumedExp: number; chancePct: number; success: boolean }>;
}

export function applyGeneralStarExp(
  tables: Wp8ProgressionTables,
  level: number,
  exp: number,
  gainedExp: number,
  seeds: readonly number[],
): GeneralStarExpResult {
  let nextLevel = Math.max(0, Math.floor(level));
  let nextExp = Math.max(0, Math.floor(exp + Math.max(0, gainedExp)));
  const maxLevel = generalStarMaxLevel(tables);
  const attempts: GeneralStarExpResult['attempts'] = [];
  let seedIndex = 0;
  while (nextLevel < maxLevel && seedIndex < seeds.length) {
    const threshold = GENERAL_STAR_BREAKTHROUGH_BASE_EXP * (nextLevel + 1);
    if (nextExp < threshold) break;
    const outcome = attemptGeneralStarBreakthrough(tables, nextLevel, seeds[seedIndex++]!);
    attempts.push({
      consumedExp: threshold,
      chancePct: outcome.chancePct,
      success: outcome.success,
    });
    if (!outcome.success) break;
    nextLevel += 1;
    nextExp -= threshold;
  }
  return { level: nextLevel, exp: nextExp, attempts };
}

export function weightedPickIndex(weights: readonly number[], seed: number): number {
  if (weights.length === 0) return -1;
  const positive = weights.map((weight) => (Number.isFinite(weight) && weight > 0 ? weight : 0));
  const total = positive.reduce((sum, weight) => sum + weight, 0);
  if (total <= 0) return Math.max(0, Math.min(weights.length - 1, Math.floor(seed >>> 0) % weights.length));
  const rng = createSeededRng(seed);
  let roll = rng.next() * total;
  for (let index = 0; index < positive.length; index += 1) {
    roll -= positive[index]!;
    if (roll < 0) return index;
  }
  return positive.length - 1;
}

export interface ShengjieDrawOutcome {
  rank: number;
  bagId: number;
  templateId: string;
  template: Wp8GeneralShengjieTemplateRow;
}

/** 圣阶保底阈值：累计 50 次未出高阶后下一次必出高阶。 */
export const SHENGJIE_BAODI_THRESHOLD = 50;
/** 圣阶高阶卡牌稀有度：chances 权重越大越常见，rank 4 权重 16 为最稀有档。 */
export const SHENGJIE_HIGH_RANK = 4;
/** 圣阶分解/购卡使用的货币 key（将印/圣阶碎片）。 */
export const SHENGJIE_SEAL_CURRENCY = 'general_seal';

export interface OrangeSoulTierView {
  tierId: number;
  orangeCost: number;
  skillPoint: number;
  chance: number;
}

export function getOrangeSoulExchangeTiers(tables: Wp8ProgressionTables): OrangeSoulTierView[] {
  return [...(tables.orange_soul_exchanges ?? [])]
    .sort((a, b) => a.id - b.id)
    .map((row) => ({
      tierId: row.id,
      orangeCost: row.orange_cost,
      skillPoint: row.skill_point,
      chance: row.chance,
    }));
}

export function resolveOrangeSoulTierExchange(
  tables: Wp8ProgressionTables,
  tierId: number,
  amount: number,
  seed: number,
): { tier: OrangeSoulTierView; count: number; orangeCost: number; skillPoints: number; hits: number } | null {
  const row = (tables.orange_soul_exchanges ?? []).find((item) => item.id === tierId);
  if (!row) return null;
  const count = Math.max(1, Math.floor(amount));
  const rng = createSeededRng((seed >>> 0) ^ 0x7f4a7c15);
  let hits = 0;
  for (let index = 0; index < count; index += 1) {
    // 原版概率 roll*100 < chance：chance=100 必中给全额 skill_point。
    if (rng.next() * 100 < row.chance) hits += 1;
  }
  return {
    tier: {
      tierId: row.id,
      orangeCost: row.orange_cost,
      skillPoint: row.skill_point,
      chance: row.chance,
    },
    count,
    orangeCost: row.orange_cost * count,
    skillPoints: row.skill_point * hits,
    hits,
  };
}

export function listShengjieBagIds(tables: Wp8ProgressionTables): number[] {
  return Array.from(new Set(tables.general_shengjie_bags.map((row) => row.bag_id))).sort((a, b) => a - b);
}

export function resolveShengjieBagDraw(
  tables: Wp8ProgressionTables,
  bagId: number,
  seed: number,
): ShengjieDrawOutcome | null {
  const rows = tables.general_shengjie_bags
    .filter((bag) => bag.bag_id === bagId)
    .sort((a, b) => a.id - b.id);
  if (rows.length === 0) return null;
  const bagIndex = weightedPickIndex(
    rows.map((bag) => bag.chance),
    (Math.imul(seed >>> 0, 1664525) + 1013904223) ^ bagId,
  );
  const bag = rows[bagIndex];
  if (!bag) return null;
  const template = findShengjieTemplateForBag(tables, bag);
  if (!template) return null;
  return {
    rank: bag.card_rank,
    bagId,
    templateId: wp8ShengjieTemplateId(template.upgrade_start_id),
    template,
  };
}

/** 保底抽卡：优先在所选卡包内出 card_rank=4，否则从全表 card_rank=4 模板中选。 */
export function resolveShengjieBaodiDraw(
  tables: Wp8ProgressionTables,
  bagId: number | undefined,
  seed: number,
): ShengjieDrawOutcome | null {
  const poolBagRows = tables.general_shengjie_bags
    .filter((bag) => bag.card_rank === SHENGJIE_HIGH_RANK && (bagId === undefined || bag.bag_id === bagId))
    .sort((a, b) => a.id - b.id);
  const bagRows = poolBagRows.length > 0
    ? poolBagRows
    : tables.general_shengjie_bags
        .filter((bag) => bag.card_rank === SHENGJIE_HIGH_RANK)
        .sort((a, b) => a.id - b.id);
  if (bagRows.length > 0) {
    const bagIndex = weightedPickIndex(
      bagRows.map((bag) => bag.chance),
      (seed >>> 0) ^ 0x85ebca6b,
    );
    const bag = bagRows[bagIndex];
    if (bag) {
      const template = findShengjieTemplateForBag(tables, bag);
      if (template) {
        return {
          rank: template.card_rank,
          bagId: bag.bag_id,
          templateId: wp8ShengjieTemplateId(template.upgrade_start_id),
          template,
        };
      }
    }
  }
  const templates = tables.general_shengjie_templates
    .filter((row) => row.card_rank === SHENGJIE_HIGH_RANK)
    .sort((a, b) => a.upgrade_start_id - b.upgrade_start_id);
  if (templates.length === 0) return null;
  const template = templates[weightedPickIndex(templates.map(() => 1), seed >>> 0)] ?? templates[0]!;
  return {
    rank: template.card_rank,
    bagId: bagId ?? 0,
    templateId: wp8ShengjieTemplateId(template.upgrade_start_id),
    template,
  };
}

export function findShengjieTemplateForBag(
  tables: Wp8ProgressionTables,
  bag: Wp8GeneralShengjieBagRow,
): Wp8GeneralShengjieTemplateRow | null {
  const exact = tables.general_shengjie_templates.find(
    (row) => row.origin_id === bag.origin_id && row.card_rank === bag.card_rank,
  );
  if (exact) return exact;
  const sameRank = tables.general_shengjie_templates
    .filter((row) => row.card_rank === bag.card_rank)
    .sort((a, b) => a.upgrade_start_id - b.upgrade_start_id);
  if (sameRank.length === 0) return null;
  const index = Math.max(0, Math.abs(bag.origin_id + bag.id - 1)) % sameRank.length;
  return sameRank[index] ?? sameRank[0] ?? null;
}

export function resolveShengjieDraw(
  tables: Wp8ProgressionTables,
  seed: number,
): ShengjieDrawOutcome | null {
  const rankSets = [...tables.general_shengjie_sets].sort((a, b) => a.rank - b.rank);
  if (rankSets.length === 0) return null;
  const rankIndex = weightedPickIndex(
    rankSets.map((row) => row.chances),
    (seed >>> 0) ^ 0x9e3779b9,
  );
  const rankSet = rankSets[rankIndex];
  if (!rankSet) return null;
  const bags = tables.general_shengjie_bags
    .filter((bag) => bag.card_rank === rankSet.rank)
    .sort((a, b) => a.id - b.id);
  if (bags.length === 0) return null;
  const bagIndex = weightedPickIndex(
    bags.map((bag) => bag.chance),
    Math.imul(seed >>> 0, 1664525) + 1013904223,
  );
  const bag = bags[bagIndex];
  if (!bag) return null;
  const template = findShengjieTemplateForBag(tables, bag);
  if (!template) return null;
  return {
    rank: rankSet.rank,
    bagId: bag.bag_id,
    templateId: wp8ShengjieTemplateId(template.upgrade_start_id),
    template,
  };
}

export function findShengjieTemplateById(
  tables: Wp8ProgressionTables,
  templateId: string,
): Wp8GeneralShengjieTemplateRow | null {
  const startId = parseWp8ShengjieStartId(templateId);
  if (startId !== null) {
    const byStart = tables.general_shengjie_templates.find(
      (row) => row.upgrade_start_id === startId,
    );
    if (byStart) return byStart;
  }
  return tables.general_shengjie_templates.find((row) => row.origin_id !== undefined && `sj_${row.origin_id}` === templateId) ?? null;
}

export function getShengjieUpgradeStep(
  tables: Wp8ProgressionTables,
  templateId: string,
  currentUpgradeId: number,
): { next: Wp8GeneralShengjieRowLike | null; copyCost: number; maxUpgradeId: number } {
  const template = findShengjieTemplateById(tables, templateId);
  if (!template) return { next: null, copyCost: 0, maxUpgradeId: 0 };
  const next =
    [...tables.general_shengjies]
      .filter(
        (row) =>
          row.upgrade_id > currentUpgradeId &&
          row.upgrade_id <= template.upgrade_max_id,
      )
      .sort((a, b) => a.upgrade_id - b.upgrade_id)[0] ?? null;
  return {
    next,
    copyCost: next ? Math.max(1, Math.ceil(next.param1)) : 0,
    maxUpgradeId: template.upgrade_max_id,
  };
}

type Wp8GeneralShengjieRowLike = Wp8ProgressionTables['general_shengjies'][number];

export function bonusView(stat: string, value: number, unit: Wp8BonusView['unit']): Wp8BonusView {
  return { stat, value: Number.isFinite(value) ? Number(value.toFixed(4)) : 0, unit };
}

export function shengjieTypeBonus(type: string, param: number): Wp8BonusView | null {
  const value = Math.max(0, Number(param) || 0);
  switch (type) {
    case 'spec_hp':
      return bonusView('HP', value, 'flat');
    case 'spec_leadership':
      return bonusView('HP', value / 100, 'pct');
    case 'spec_strength':
      return bonusView('ATK', value / 100, 'pct');
    case 'spec_power':
      return bonusView('DEF', value / 100, 'pct');
    case 'spec_crit':
      return bonusView('CRIT_RATE', value / 1000, 'pct');
    case 'spec_crit_reduce':
      return bonusView('DAMAGE_REDUCTION', value / 1000, 'pct');
    default:
      return null;
  }
}

export function computeShengjieCardBonuses(
  tables: Wp8ProgressionTables,
  templateId: string,
  upgradeId: number,
): Wp8BonusView[] {
  const template = findShengjieTemplateById(tables, templateId);
  if (!template) return [];
  const merged = new Map<string, Wp8BonusView>();
  for (const row of tables.general_shengjies) {
    if (
      row.upgrade_id < template.upgrade_start_id ||
      row.upgrade_id > upgradeId ||
      row.upgrade_id > template.upgrade_max_id
    ) {
      continue;
    }
    const bonus = shengjieTypeBonus(row.type, row.param);
    if (!bonus) continue;
    const key = `${bonus.stat}:${bonus.unit}`;
    const current = merged.get(key);
    if (current) current.value = Number((current.value + bonus.value).toFixed(4));
    else merged.set(key, { ...bonus });
  }
  return [...merged.values()];
}

export function resonanceTypeBonus(type: string, param: number): Wp8BonusView | null {
  switch (type) {
    case 'spec_hp':
      return bonusView('HP', param, 'flat');
    case 'spec_attack':
      return bonusView('ATK', param, 'flat');
    case 'spec_defence':
      return bonusView('DEF', param, 'flat');
    case 'spec_spell':
      return bonusView('ATK', param, 'flat');
    case 'spec_fixeddamage':
      return bonusView('DAMAGE_BONUS', param / 100, 'pct');
    case 'spec_fixedprotection':
      return bonusView('DAMAGE_REDUCTION', param / 100, 'pct');
    default:
      return null;
  }
}

export function computeShengjieResonanceStatus(
  tables: Wp8ProgressionTables,
  totalCards: number,
) {
  return [...tables.general_shengjie_alls]
    .sort((a, b) => a.neednum - b.neednum || a.id - b.id)
    .map((row) => ({
      id: `sj_all_${row.id}`,
      shengjieLevel: row.shengjie_level,
      needCount: row.neednum,
      statType: row.type,
      bonusValue: row.param,
      active: totalCards >= row.neednum,
    }));
}

export function computeResonanceBonuses(
  tables: Wp8ProgressionTables,
  totalCards: number,
): Wp8BonusView[] {
  const merged = new Map<string, Wp8BonusView>();
  for (const row of tables.general_shengjie_alls) {
    if (totalCards < row.neednum) continue;
    const bonus = resonanceTypeBonus(row.type, row.param);
    if (!bonus) continue;
    const key = `${bonus.stat}:${bonus.unit}`;
    const current = merged.get(key);
    if (current) current.value = Number((current.value + bonus.value).toFixed(4));
    else merged.set(key, { ...bonus });
  }
  return [...merged.values()];
}

export function divineStarBonus(row: Wp8DivineStarRow): Wp8BonusView | null {
  const param = Math.max(0, Number(row.param ?? 0));
  switch (row.spec) {
    case 'spec_attack':
    case 'spec_spell':
      return bonusView('ATK', param, 'flat');
    case 'spec_defence':
      return bonusView('DEF', param, 'flat');
    case 'spec_hp':
      return bonusView('HP', param, 'flat');
    case 'spec_leadership':
      return bonusView('HP', param / 100, 'pct');
    case 'spec_strength':
      return bonusView('ATK', param / 100, 'pct');
    case 'spec_power':
      return bonusView('DEF', param / 100, 'pct');
    default:
      return null;
  }
}

export function computeDivineStarBonuses(
  tables: Wp8ProgressionTables,
  ownedNodeIds: readonly string[],
): Wp8BonusView[] {
  const owned = new Set(ownedNodeIds.map((id) => String(id)));
  const merged = new Map<string, Wp8BonusView>();
  for (const row of tables.divine_general_stars) {
    if (!owned.has(String(row.id))) continue;
    const bonus = divineStarBonus(row);
    if (!bonus) continue;
    const key = `${bonus.stat}:${bonus.unit}`;
    const current = merged.get(key);
    if (current) current.value = Number((current.value + bonus.value).toFixed(4));
    else merged.set(key, { ...bonus });
  }
  return [...merged.values()];
}

export function divineTreeForNode(
  tables: Wp8ProgressionTables,
  nodeId: string | number,
): Wp8ProgressionTables['divine_general_star_starts'][number] | null {
  const numeric = Number(nodeId);
  if (!Number.isInteger(numeric)) return null;
  return (
    tables.divine_general_star_starts.find(
      (tree) => numeric >= tree.start_id && numeric <= tree.max_id,
    ) ?? null
  );
}

export function generalUpgradeTypeBonus(
  type: number,
  param: number,
  scope: 'single' | 'total',
): Wp8StatusBonus | null {
  const value = Math.max(0, Number(param) || 0);
  switch (type) {
    case 1:
      return { stat: 'HP', value, scope };
    case 2:
      return { stat: 'ATK', value, scope };
    case 3:
      return { stat: 'DEF', value, scope };
    case 4:
      return { stat: 'HP_PCT', value: value / 100, scope };
    case 5:
      return { stat: 'ATK_PCT', value: value / 100, scope };
    case 6:
      return { stat: 'DEF_PCT', value: value / 100, scope };
    case 7:
      return { stat: 'DAMAGE_BONUS', value: value / 100, scope };
    case 12:
      return { stat: 'CRIT_RATE', value: value / 100, scope };
    case 13:
      return { stat: 'DAMAGE_REDUCTION', value: value / 100, scope };
    case 14:
      return { stat: 'SPEED', value, scope };
    case 15:
      return { stat: 'CRIT_DAMAGE', value: value / 100, scope };
    default:
      return null;
  }
}

export function computeGeneralUpgradeBonuses(
  tables: Wp8ProgressionTables,
  generalId: string | number,
  level: number,
): Wp8StatusBonus[] {
  const numeric = parseWp8GeneralId(generalId);
  if (numeric === null) return [];
  const merged = new Map<string, Wp8StatusBonus>();
  for (const row of tables.general_upgrades) {
    if (row.gen_id !== numeric || row.gen_lv > level) continue;
    const single = generalUpgradeTypeBonus(row.single_type, row.single_param, 'single');
    const total = generalUpgradeTypeBonus(row.total_type, row.total_param, 'total');
    for (const bonus of [single, total]) {
      if (!bonus) continue;
      const key = `${bonus.scope}:${bonus.stat}`;
      const current = merged.get(key);
      if (current) current.value = Number((current.value + bonus.value).toFixed(4));
      else merged.set(key, { ...bonus });
    }
  }
  return [...merged.values()];
}

export function generalUpgradeRowsFor(
  tables: Wp8ProgressionTables,
  generalId: string | number,
): Wp8GeneralUpgradeRow[] {
  const numeric = parseWp8GeneralId(generalId);
  if (numeric === null) return [];
  return tables.general_upgrades
    .filter((row) => row.gen_id === numeric)
    .sort((a, b) => a.gen_lv - b.gen_lv);
}

export function getGeneralUpgradeNext(
  tables: Wp8ProgressionTables,
  generalId: string | number,
  level: number,
): Wp8GeneralUpgradeRow | null {
  return generalUpgradeRowsFor(tables, generalId).find((row) => row.gen_lv > level) ?? null;
}

export function getGeneralUpgradeMaxLevel(
  tables: Wp8ProgressionTables,
  generalId: string | number,
): number {
  const rows = generalUpgradeRowsFor(tables, generalId);
  return rows.length > 0 ? Math.max(...rows.map((row) => row.gen_lv)) : 1;
}

export function getGeneralUpgradeExpConsume(tables: Wp8ProgressionTables) {
  const row = tables.general_upgrade_exp_consumes[0];
  return {
    expPerItem: row ? Math.max(1, row.exp) : 0,
    copperCost: row ? Math.max(0, row.param1) : 0,
    treasureType: row?.treasure_type ?? 4,
  };
}

export function bookParamBonus(template: Wp8GeneralBookTemplateRow): Wp8BonusView | null {
  const value = Math.max(0, Number(template.param1) || 0);
  // ref: FormGeneral.cs:607-626 & Equipment.cs:407-460 setParamType & device/general_book_templates.json
  // 解码后 param_type1 仅含 4(Attack)/5(Defense)/6(Spell)/7(Hp)/14(FixedDamage)/15(FixedProtection)。
  switch (template.param_type1) {
    case 4:
    case 6:
      return bonusView('ATK', value, 'flat');
    case 5:
      return bonusView('DEF', value, 'flat');
    case 7:
      return bonusView('HP', value, 'flat');
    case 14:
      return bonusView('DAMAGE_BONUS', value / 1000, 'pct');
    case 15:
      return bonusView('DAMAGE_REDUCTION', value / 1000, 'pct');
    default:
      return bonusView('HP', value, 'flat');
  }
}

export function resolveGeneralBookBonus(template: Wp8GeneralBookTemplateRow): Wp8BonusView | null {
  return bookParamBonus(template);
}

export function resolveGeneralBookBonusLabel(template: Wp8GeneralBookTemplateRow): string {
  const bonus = bookParamBonus(template);
  if (!bonus) return '无属性';
  return formatWp8Bonus(bonus);
}

export function formatWp8Bonus(bonus: { stat: string; value: number; unit: 'flat' | 'pct' }): string {
  const statLabels: Record<string, string> = {
    HP: '生命',
    HP_PCT: '生命',
    ATK: '攻击',
    ATK_PCT: '攻击',
    DEF: '防御',
    DEF_PCT: '防御',
    SPEED: '速度',
    CRIT_RATE: '暴击率',
    CRIT_DAMAGE: '暴伤',
    BLOCK_RATE: '格挡',
    DODGE_RATE: '闪避',
    DAMAGE_BONUS: '增伤',
    DAMAGE_REDUCTION: '减伤',
  };
  const label = statLabels[bonus.stat] ?? bonus.stat;
  if (bonus.unit === 'pct') return `${label} +${(bonus.value * 100).toFixed(2)}%`;
  return `${label} +${Number.isInteger(bonus.value) ? bonus.value : bonus.value.toFixed(2)}`;
}

export function calculateBookCopyOutcome(
  settings: Wp8TechBookCopySettingsRow,
  kind: 'free' | 'gold',
  seed: number,
): { quantity: number; crit: boolean; chancePct: number; critRatio: number; baseQuantity: number } {
  const baseQuantity = Math.max(1, kind === 'free' ? settings.free_copy_number : settings.gold_copy_number);
  const chancePct = Math.max(
    0,
    Math.min(100, kind === 'free' ? settings.free_copy_crit_chance : settings.gold_copy_crit_chance),
  );
  const critRatio = Math.max(1, kind === 'free' ? settings.free_copy_crit_ratio : settings.gold_copy_crit_ratio);
  const rng = createSeededRng(seed);
  const crit = chancePct > 0 && rng.next() * 100 < chancePct;
  return {
    quantity: Math.max(1, Math.round(baseQuantity * (crit ? critRatio : 1))),
    crit,
    chancePct,
    critRatio,
    baseQuantity,
  };
}

export function bookCopyFreeReadyAt(
  settings: Wp8TechBookCopySettingsRow,
  now: number,
): number {
  return now + Math.max(0, Math.floor(settings.free_copy_time)) * 1000;
}

export function bookCopyCooldownRemainingMs(
  settings: Wp8TechBookCopySettingsRow,
  lastFreeAt: number | null,
  now: number,
): number {
  if (lastFreeAt === null) return 0;
  const readyAt = lastFreeAt + Math.max(0, Math.floor(settings.free_copy_time)) * 1000;
  return Math.max(0, readyAt - now);
}

export function addWp8BonusView(
  target: Wp8ModifierSummary,
  bonus: Wp8BonusView | Wp8StatusBonus,
): void {
  const unit: 'flat' | 'pct' =
    'unit' in bonus
      ? bonus.unit
      : bonus.stat.endsWith('_PCT') ||
          bonus.stat === 'CRIT_RATE' ||
          bonus.stat === 'CRIT_DAMAGE' ||
          bonus.stat === 'DAMAGE_BONUS' ||
          bonus.stat === 'DAMAGE_REDUCTION'
        ? 'pct'
        : 'flat';
  const stat = bonus.stat.replace(/_PCT$/, '');
  target.views.push({ stat, value: bonus.value, unit });
  if (unit === 'flat') {
    const flatStats = new Set<StatKey>([
      'HP',
      'ATK',
      'DEF',
      'SPEED',
      'CRIT_RATE',
      'CRIT_DAMAGE',
      'BLOCK_RATE',
      'DODGE_RATE',
    ]);
    if (flatStats.has(stat as StatKey)) {
      target.flatBonuses.push({ stat: stat as StatKey, value: bonus.value });
    }
    return;
  }
  switch (stat) {
    case 'HP':
      target.percentage.hpPct = (target.percentage.hpPct ?? 0) + bonus.value;
      break;
    case 'ATK':
      target.percentage.atkPct = (target.percentage.atkPct ?? 0) + bonus.value;
      break;
    case 'DEF':
      target.percentage.defPct = (target.percentage.defPct ?? 0) + bonus.value;
      break;
    case 'SPEED':
      target.percentage.speedPct = (target.percentage.speedPct ?? 0) + bonus.value;
      break;
    case 'CRIT_RATE':
      target.percentage.critRateBonus = (target.percentage.critRateBonus ?? 0) + bonus.value;
      break;
    case 'CRIT_DAMAGE':
      target.percentage.critDamageBonus = (target.percentage.critDamageBonus ?? 0) + bonus.value;
      break;
    case 'BLOCK_RATE':
      target.percentage.blockRateBonus = (target.percentage.blockRateBonus ?? 0) + bonus.value;
      break;
    case 'DODGE_RATE':
      target.percentage.dodgeRateBonus = (target.percentage.dodgeRateBonus ?? 0) + bonus.value;
      break;
    case 'DAMAGE_BONUS':
      target.percentage.dmgBonus = (target.percentage.dmgBonus ?? 0) + bonus.value;
      break;
    case 'DAMAGE_REDUCTION':
      target.percentage.dmgReduction = Math.min(
        0.95,
        (target.percentage.dmgReduction ?? 0) + bonus.value,
      );
      break;
    default:
      break;
  }
}

export function computeWp8ModifierSummary(
  tables: Wp8ProgressionTables,
  input: Wp8ModifierInput,
): Wp8ModifierSummary {
  const summary: Wp8ModifierSummary = {
    flatBonuses: [],
    percentage: {},
    views: [],
  };

  const ownedBooks = new Set(input.ownedBookIds ?? []);
  for (const template of tables.general_book_templates) {
    if (!ownedBooks.has(wp8BookId(template.id))) continue;
    const bonus = bookParamBonus(template);
    if (bonus) addWp8BonusView(summary, bonus);
  }

  const cards = input.shengjieCards ?? [];
  for (const card of cards) {
    for (const bonus of computeShengjieCardBonuses(tables, card.templateId, card.upgradeId)) {
      addWp8BonusView(summary, bonus);
    }
  }
  for (const bonus of computeResonanceBonuses(tables, cards.length)) {
    addWp8BonusView(summary, bonus);
  }
  for (const bonus of computeDivineStarBonuses(tables, input.divineNodeIds ?? [])) {
    addWp8BonusView(summary, bonus);
  }
  for (const record of input.generalUpgrades ?? []) {
    for (const bonus of computeGeneralUpgradeBonuses(tables, record.generalId, record.level)) {
      if (bonus.scope === 'total') addWp8BonusView(summary, bonus);
    }
  }
  const starLevel = Math.max(0, Math.floor(input.generalStarLevel ?? 0));
  if (starLevel > 0) {
    addWp8BonusView(summary, bonusView('ATK', starLevel * GENERAL_STAR_LEVEL_BONUS_PCT, 'pct'));
    addWp8BonusView(summary, bonusView('HP', starLevel * GENERAL_STAR_LEVEL_BONUS_PCT, 'pct'));
  }
  return summary;
}

export function buildGeneralStarPoolEntries(
  tables: Wp8ProgressionTables,
  heroes: readonly { id: string; name: string; heroClass: string }[],
  seed: number,
): Wp8GeneralStarPoolEntry[] {
  if (heroes.length === 0 || tables.general_star_classs.length === 0) return [];
  const count = Math.max(1, Math.min(6, getGeneralStarParams(tables).class_count || 6));
  const sorted = [...tables.general_star_classs].sort((a, b) => a.id - b.id);
  const rng = createSeededRng(seed);
  const entries: Wp8GeneralStarPoolEntry[] = [];
  const used = new Set<number>();
  for (let index = 0; index < count; index += 1) {
    let cursor = Math.floor(rng.next() * sorted.length) % sorted.length;
    let guard = 0;
    while (used.has(cursor) && guard < sorted.length) {
      cursor = (cursor + 1) % sorted.length;
      guard += 1;
    }
    used.add(cursor);
    const row = sorted[cursor]!;
    const hero = heroes[(row.idgeneral_template + cursor) % heroes.length]!;
    entries.push({
      id: `gs_class_${row.id}`,
      classId: row.idclass,
      sourceTemplateId: row.idgeneral_template,
      templateId: hero.id,
      name: hero.name,
      heroClass: hero.heroClass,
    });
  }
  return entries;
}

// ───────────────────────── Ch.20–22 配置驱动查询与结算纯函数 ─────────────────────────

/** Ch.20：读取某神将录条目的守卫战配置；缺失返回 null（调用方报配置缺失）。 */
export function getGeneralBookGuard(
  tables: Wp8ProgressionTables,
  bookId: number,
): Wp8GeneralBookGuardRow | null {
  const guards = tables.general_book_guards;
  if (!guards || guards.length === 0) return null;
  return guards.find((row) => row.book_id === bookId) ?? null;
}

/** Ch.20：校验守卫配置引用的武将模板是否都存在，返回缺失模板 id 列表。 */
export function validateGuardEnemyTemplates(
  guard: Pick<Wp8GeneralBookGuardRow, 'enemy_template_ids'>,
  hasHero: (heroId: string) => boolean,
): string[] {
  return guard.enemy_template_ids.filter((heroId) => !hasHero(heroId));
}

/** Ch.21：按星树读取神将试炼关卡配置。 */
export function getDivineTrialStage(
  tables: Wp8ProgressionTables,
  treeId: number,
): Wp8DivineTrialStageRow | null {
  const stages = tables.divine_trial_stages;
  if (!stages || stages.length === 0) return null;
  return stages.find((row) => row.tree_id === treeId) ?? null;
}

/** Ch.22：神将培养/兑换全局参数（缺失返回 null）。 */
export function getDivineGeneralSettings(
  tables: Wp8ProgressionTables,
): Wp8DivineGeneralSettingsRow | null {
  const rows = tables.divine_general_settings;
  if (!rows || rows.length === 0) return null;
  return [...rows].sort((a, b) => a.id - b.id)[0] ?? null;
}

/** Ch.22：升到 `nextLevel` 所需经验行；缺失返回 null。 */
export function getDivineTrainingLevelRequirement(
  tables: Wp8ProgressionTables,
  nextLevel: number,
): Wp8DivineGeneralTrainingRow | null {
  const rows = tables.divine_general_training;
  if (!rows || rows.length === 0) return null;
  return rows.find((row) => row.level === nextLevel) ?? null;
}

export interface DivineTrainingOutcome {
  level: number;
  exp: number;
  leveled: number;
}

/**
 * Ch.22：神将培养结算——按配置表经验曲线逐级升级，受 train_max_level 限制。
 * 配置表缺失或等级无对应经验行时停止升级（不硬编码上限/阈值）。
 */
export function resolveDivineTraining(
  tables: Wp8ProgressionTables,
  levelInput: number,
  expInput: number,
): DivineTrainingOutcome {
  const settings = getDivineGeneralSettings(tables);
  let level = Math.max(1, Math.floor(levelInput));
  let exp = Math.max(0, Math.floor(expInput));
  let leveled = 0;
  if (!settings) return { level, exp, leveled };
  const maxLevel = Math.max(1, settings.train_max_level);
  const guardLimit = Math.max(0, (tables.divine_general_training?.length ?? 0) + 1);
  while (level < maxLevel && leveled <= guardLimit) {
    const next = getDivineTrainingLevelRequirement(tables, level + 1);
    if (!next || exp < next.exp) break;
    exp -= next.exp;
    level = next.level;
    leveled += 1;
  }
  return { level, exp, leveled };
}

/**
 * Ch.21/22：神将试炼奖励换算为统一 Reward 列表（CURRENCY 通道由服务端 applyRewards 发放）。
 * currencyId 固定为 WP8 专属钱包 id，不占用主线货币。
 */
export const WP8_ORANGE_SOUL_CURRENCY = 'wp8_orange_soul';
export const WP8_SKILL_POINT_CURRENCY = 'wp8_skill_point';

export interface Wp8CurrencyReward {
  type: 'CURRENCY';
  currencyId: string;
  amount: number;
}

export function buildDivineTrialRewards(stage: Wp8DivineTrialStageRow): Wp8CurrencyReward[] {
  const rewards: Wp8CurrencyReward[] = [];
  if (stage.soul_reward > 0) {
    rewards.push({ type: 'CURRENCY', currencyId: WP8_ORANGE_SOUL_CURRENCY, amount: stage.soul_reward });
  }
  if (stage.skill_point_reward > 0) {
    rewards.push({
      type: 'CURRENCY',
      currencyId: WP8_SKILL_POINT_CURRENCY,
      amount: stage.skill_point_reward,
    });
  }
  return rewards;
}

/**
 * Ch.21：试炼次数门禁判定——返回 null 表示可挑战，否则返回拒绝原因。
 */
export function checkDivineTrialAttempt(
  stage: Wp8DivineTrialStageRow,
  attemptsUsed: number,
  completedToday: boolean,
): 'completed' | 'exhausted' | null {
  if (completedToday) return 'completed';
  if (attemptsUsed >= stage.daily_limit) return 'exhausted';
  return null;
}

/**
 * Ch.20：橙魂铜钱购买门禁——返回 null 表示可购买，否则返回当前已购/上限。
 */
export function checkSoulPurchaseLimit(
  settings: Wp8DivineGeneralSettingsRow,
  boughtToday: number,
  amount: number,
): { allowed: boolean; nextBought: number; limit: number } {
  const limit = Math.max(0, settings.soul_daily_limit);
  const nextBought = boughtToday + amount;
  return { allowed: nextBought <= limit, nextBought, limit };
}
