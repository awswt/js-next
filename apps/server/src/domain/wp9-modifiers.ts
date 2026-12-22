/**
 * WP9 养成结果 → 战斗/战力修正映射（纯函数）。
 *
 * 生效链路：
 * - 羁绊：已拥有同组全部武将后，全队获得 group bonus；
 * - 声望官职：按当前 reputation 对应官职提供全队增伤/免伤；
 * - 练功房：所有已解锁槽位的训练等级提供全队训练加成；
 * - 聚魂：按武将四色魂库存与聚魂等级提供该武将百分比加成；
 * - 天赋突破：按武将 armyid 已突破阶数累加固定属性。
 */
import {
  calcSoulBonus,
  calcTalentBonuses,
  calcTrainingBonuses,
  mergeWp9BonusBundles,
  normalizeWp9PercentageModifiers,
  rankBonusBundle,
  resolveReputationProgress,
  summarizeBonds,
  toWp9PercentageModifiers,
  type Wp9BonusBundle,
  type Wp9HeroSystemsTablesData,
} from '@js/shared';
import type { PercentageModifiers, StatBonus } from '@js/shared';
import type {
  Wp9FactionRow,
  Wp9GeneralQuestRow,
  Wp9HeroTalentRow,
  Wp9ReputationRow,
  Wp9SoulRow,
  Wp9TrainingRow,
} from '../db/wp9-hero-systems.schema.js';

export interface Wp9HeroModifier {
  flat: StatBonus[];
  percentage: PercentageModifiers;
}

export interface Wp9ModifierSet {
  globalFlat: StatBonus[];
  globalPercentage: PercentageModifiers;
  heroBonuses: ReadonlyMap<string, Wp9HeroModifier>;
}

export interface Wp9ModifierInputs {
  ownedTemplateIds: readonly string[];
  heroArmyIds: ReadonlyMap<string, number>;
  reputation: Wp9ReputationRow | null;
  souls: readonly Wp9SoulRow[];
  talents: readonly Wp9HeroTalentRow[];
  training: readonly Wp9TrainingRow[];
  faction?: Wp9FactionRow | null;
  quests?: readonly Wp9GeneralQuestRow[];
}

export function emptyWp9ModifierSet(): Wp9ModifierSet {
  return {
    globalFlat: [],
    globalPercentage: {},
    heroBonuses: new Map(),
  };
}

function bundleToModifier(bundle: Wp9BonusBundle): Wp9HeroModifier {
  return {
    flat: bundle.flat.map((bonus) => ({ ...bonus })),
    percentage: toWp9PercentageModifiers(bundle.percentage),
  };
}

function hasModifier(modifier: Wp9HeroModifier, bundle: Wp9BonusBundle): boolean {
  if (bundle.flat.length > 0) return true;
  const p = normalizeWp9PercentageModifiers(bundle.percentage);
  return Object.values(p).some((value) => Math.abs(value) > 1e-9);
}

export function buildWp9ModifierSet(
  tablesData: Wp9HeroSystemsTablesData,
  inputs: Wp9ModifierInputs,
): Wp9ModifierSet {
  const bond = summarizeBonds(inputs.ownedTemplateIds, tablesData);
  const reputation = resolveReputationProgress(
    inputs.reputation?.reputation ?? 0,
    tablesData,
  );
  const rank = rankBonusBundle(reputation.rank);
  const training = calcTrainingBonuses(
    tablesData,
    inputs.training
      .filter((row) => row.templateId !== null)
      .map((row) => ({ templateId: row.templateId!, level: row.level })),
  );
  const globalBundle = mergeWp9BonusBundles(
    bond.activeBonuses,
    rank,
    training,
  );

  const heroBonuses = new Map<string, Wp9HeroModifier>();
  for (const row of inputs.souls) {
    const bundle = calcSoulBonus(
      { blue: row.blue, purple: row.purple, orange: row.orange, red: row.red },
      row.soulLevel,
    );
    if (!hasModifier(bundleToModifier(bundle), bundle)) continue;
    const current = heroBonuses.get(row.heroId);
    const merged = mergeWp9BonusBundles(
      current
        ? {
            flat: current.flat,
            percentage: normalizeWp9PercentageModifiers(current.percentage),
          }
        : { flat: [], percentage: normalizeWp9PercentageModifiers() },
      bundle,
    );
    heroBonuses.set(row.heroId, bundleToModifier(merged));
  }

  for (const row of inputs.talents) {
    const armyId = inputs.heroArmyIds.get(row.heroId);
    if (!armyId || row.rank <= 0) continue;
    const bundle = calcTalentBonuses(tablesData, armyId, row.rank);
    if (!hasModifier(bundleToModifier(bundle), bundle)) continue;
    const current = heroBonuses.get(row.heroId);
    const merged = mergeWp9BonusBundles(
      current
        ? {
            flat: current.flat,
            percentage: normalizeWp9PercentageModifiers(current.percentage),
          }
        : { flat: [], percentage: normalizeWp9PercentageModifiers() },
      bundle,
    );
    heroBonuses.set(row.heroId, bundleToModifier(merged));
  }

  return {
    globalFlat: globalBundle.flat.map((bonus) => ({ ...bonus })),
    globalPercentage: toWp9PercentageModifiers(globalBundle.percentage),
    heroBonuses,
  };
}
