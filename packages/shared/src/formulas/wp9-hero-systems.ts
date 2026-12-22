/**
 * Phase 9 WP9 武将成长与门派系统纯函数。
 *
 * 所有公式只依赖配置表与显式入参，不读取系统时钟、随机数或 I/O；
 * 服务端负责注入 ctx.now() / ctx.nextSeed() 并完成事务扣费与落库。
 */
import type {
  Wp9BonusBundle,
  Wp9BondGroupView,
  Wp9GeneralQuestConditionRow,
  Wp9HeroSystemsTablesData,
  Wp9PercentageModifiersView,
  Wp9ReputationStateResponse,
  Wp9SoulColor,
  Wp9SoulCounts,
  Wp9TalentCost,
  Wp9TalentTemplateRow,
} from '../schemas/wp9-hero-systems.schema.js';
import type { PercentageModifiers, StatBonus } from './stats.js';
import type { HeroClass } from '../types/enums.js';

const round6 = (value: number): number => Math.round(value * 1_000_000) / 1_000_000;
const finite = (value: number | undefined): number =>
  typeof value === 'number' && Number.isFinite(value) ? value : 0;

export function normalizeWp9PercentageModifiers(
  source: Partial<Wp9PercentageModifiersView> = {},
): Wp9PercentageModifiersView {
  return {
    hpPct: finite(source.hpPct),
    atkPct: finite(source.atkPct),
    defPct: finite(source.defPct),
    speedPct: finite(source.speedPct),
    critRateBonus: finite(source.critRateBonus),
    critDamageBonus: finite(source.critDamageBonus),
    blockRateBonus: finite(source.blockRateBonus),
    dodgeRateBonus: finite(source.dodgeRateBonus),
    dmgBonus: finite(source.dmgBonus),
    dmgReduction: finite(source.dmgReduction),
    initRage: finite(source.initRage),
  };
}

export function emptyWp9BonusBundle(): Wp9BonusBundle {
  return { flat: [], percentage: normalizeWp9PercentageModifiers() };
}

export function mergeWp9BonusBundles(...bundles: readonly Wp9BonusBundle[]): Wp9BonusBundle {
  const flat = new Map<StatBonus['stat'], number>();
  const percentage: Wp9PercentageModifiersView = normalizeWp9PercentageModifiers();
  for (const bundle of bundles) {
    for (const bonus of bundle.flat) {
      flat.set(bonus.stat, round6((flat.get(bonus.stat) ?? 0) + finite(bonus.value)));
    }
    const p = bundle.percentage;
    percentage.hpPct += finite(p.hpPct);
    percentage.atkPct += finite(p.atkPct);
    percentage.defPct += finite(p.defPct);
    percentage.speedPct += finite(p.speedPct);
    percentage.critRateBonus += finite(p.critRateBonus);
    percentage.critDamageBonus += finite(p.critDamageBonus);
    percentage.blockRateBonus += finite(p.blockRateBonus);
    percentage.dodgeRateBonus += finite(p.dodgeRateBonus);
    percentage.dmgBonus += finite(p.dmgBonus);
    percentage.dmgReduction += finite(p.dmgReduction);
    percentage.initRage += finite(p.initRage);
  }
  return {
    flat: [...flat.entries()]
      .filter(([, value]) => Math.abs(value) > 1e-9)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([stat, value]) => ({ stat, value: round6(value) })),
    percentage: {
      hpPct: round6(percentage.hpPct),
      atkPct: round6(percentage.atkPct),
      defPct: round6(percentage.defPct),
      speedPct: round6(percentage.speedPct),
      critRateBonus: round6(percentage.critRateBonus),
      critDamageBonus: round6(percentage.critDamageBonus),
      blockRateBonus: round6(percentage.blockRateBonus),
      dodgeRateBonus: round6(percentage.dodgeRateBonus),
      dmgBonus: round6(percentage.dmgBonus),
      dmgReduction: round6(percentage.dmgReduction),
      initRage: round6(percentage.initRage),
    },
  };
}

export function toWp9PercentageModifiers(view: Wp9PercentageModifiersView): PercentageModifiers {
  return { ...view };
}

/**
 * 原版 general_group_bonuss 的数值类型映射。
 *
 * 8/10/12/14 为绝对属性类；2/4/6/16/18/20/22 为比例/特殊类。
 * 原表只给类型编号与数值，这里用固定、可测试的映射保证同一配置永远得到同一加成。
 */
export function mapWp9GroupBonusParam(type: number | undefined, value: number | undefined): Wp9BonusBundle {
  const result = emptyWp9BonusBundle();
  if (!Number.isFinite(type) || !Number.isFinite(value)) return result;
  const t = Math.floor(type as number);
  const v = finite(value);
  if (t === 8) result.flat.push({ stat: 'HP', value: Math.round(v) });
  else if (t === 10) result.flat.push({ stat: 'ATK', value: Math.round(v) });
  else if (t === 12) result.flat.push({ stat: 'DEF', value: Math.round(v) });
  else if (t === 14) result.flat.push({ stat: 'SPEED', value: round6(Math.max(0, v / 20)) });
  else if (t === 2) result.percentage.atkPct = round6(v / 100);
  else if (t === 4) result.percentage.defPct = round6(v / 100);
  else if (t === 6) result.percentage.hpPct = round6(v / 100);
  else if (t === 16) result.percentage.critRateBonus = round6(v / 1000);
  else if (t === 18) result.percentage.critDamageBonus = round6(v / 1000);
  else if (t === 20) result.percentage.dmgBonus = round6(v / 1000);
  else if (t === 22) result.percentage.dmgReduction = round6(v / 1000);
  return mergeWp9BonusBundles(result);
}

export function extractGeneralOriginalId(templateId: string): number | null {
  const match = /^hero_gen_(\d+)$/.exec(templateId);
  if (!match) return null;
  const value = Number(match[1]);
  return Number.isInteger(value) && value > 0 ? value : null;
}

export function resolveTalentArmyId(
  templateId: string,
  heroClass: HeroClass,
  mainHeroFormId?: string,
): number {
  if (templateId === 'hero_main' && mainHeroFormId) {
    const form = Number(mainHeroFormId);
    if (form >= 1001 && form <= 1004) return form;
  }
  switch (heroClass) {
    case 'WARRIOR':
      return 1001;
    case 'GUARDIAN':
      return 1002;
    case 'ARCHER':
      return 1003;
    case 'STRATEGIST':
    case 'SUPPORT':
    default:
      return 1004;
  }
}

export interface Wp9BondSummary {
  groups: Wp9BondGroupView[];
  activeGroupIds: number[];
  activeBonuses: Wp9BonusBundle;
}

/** 羁绊完全由玩家已拥有武将派生，不额外持久化 player_bonds，避免拥有关系漂移。 */
export function summarizeBonds(
  ownedTemplateIds: Iterable<string>,
  tables: Wp9HeroSystemsTablesData,
): Wp9BondSummary {
  const ownedOrig = new Set<number>();
  for (const templateId of ownedTemplateIds) {
    const originalId = extractGeneralOriginalId(templateId);
    if (originalId !== null) ownedOrig.add(originalId);
  }
  const membersByGroup = new Map<number, number[]>();
  for (const row of tables.tables.general_groups) {
    const members = membersByGroup.get(row.idgroup) ?? [];
    if (!members.includes(row.idgen)) members.push(row.idgen);
    membersByGroup.set(row.idgroup, members);
  }
  const bonusById = new Map(tables.tables.general_group_bonuss.map((row) => [row.id, row]));

  const groups: Wp9BondGroupView[] = [];
  for (const [groupId, memberIdsRaw] of [...membersByGroup.entries()].sort(([a], [b]) => a - b)) {
    const memberIds = [...memberIdsRaw].sort((a, b) => a - b);
    const ownedMemberIds = memberIds.filter((id) => ownedOrig.has(id));
    const row = bonusById.get(groupId);
    const bundles: Wp9BonusBundle[] = [];
    if (row) {
      bundles.push(mapWp9GroupBonusParam(row.param1_type, row.param1));
      bundles.push(mapWp9GroupBonusParam(row.param2_type, row.param2));
      bundles.push(mapWp9GroupBonusParam(row.param3_type, row.param3));
    }
    groups.push({
      groupId,
      name: row?.name && !/^\d+$/.test(row.name) ? row.name : `羁绊 ${groupId}`,
      memberIds,
      ownedMemberIds,
      ownedCount: ownedMemberIds.length,
      requiredCount: memberIds.length,
      active: ownedMemberIds.length === memberIds.length && row !== undefined,
      bonuses: mergeWp9BonusBundles(...bundles),
    });
  }
  const active = groups.filter((group) => group.active);
  return {
    groups,
    activeGroupIds: active.map((group) => group.groupId),
    activeBonuses: mergeWp9BonusBundles(...active.map((group) => group.bonuses)),
  };
}

export function resolveRankForReputation(
  reputation: number,
  tables: Wp9HeroSystemsTablesData,
): Wp9ReputationStateResponse['rank'] {
  const safeReputation = Math.max(0, Math.floor(finite(reputation)));
  let current = tables.tables.rank_templates[0];
  for (const row of tables.tables.rank_templates) {
    if ((row.fame_requirement ?? 0) <= safeReputation) {
      if (!current || row.id >= current.id) current = row;
    }
  }
  const rank = current ?? {
    id: 1,
    name: '平民',
    fame_requirement: 0,
    salary: 0,
    damage_bonus: 0,
    protection_bonus: 0,
  };
  return {
    id: rank.id,
    name: rank.name,
    fameRequirement: rank.fame_requirement ?? 0,
    salary: Math.max(0, Math.round(finite(rank.salary))),
    damageBonus: Math.max(0, Math.round(finite(rank.damage_bonus))),
    protectionBonus: Math.max(0, Math.round(finite(rank.protection_bonus))),
  };
}

export function resolveReputationProgress(
  reputation: number,
  tables: Wp9HeroSystemsTablesData,
): Omit<
  Wp9ReputationStateResponse,
  'salaryClaimedToday' | 'lastClaimDate' | 'activeBonuses'
> {
  const safeReputation = Math.max(0, Math.floor(finite(reputation)));
  const rows = [...tables.tables.reputations].sort(
    (a, b) => (a.reputation ?? 0) - (b.reputation ?? 0) || (a.level ?? 1) - (b.level ?? 1),
  );
  let currentIndex = 0;
  for (let i = 0; i < rows.length; i += 1) {
    if ((rows[i]?.reputation ?? 0) <= safeReputation) currentIndex = i;
  }
  const current = rows[currentIndex] ?? { level: 1, money: 0 };
  const next = rows[currentIndex + 1] ?? null;
  const level = Math.max(1, current.level ?? 1);
  const rank = resolveRankForReputation(safeReputation, tables);
  const nextRanks = [...tables.tables.rank_templates]
    .filter((row) => (row.fame_requirement ?? 0) > safeReputation)
    .sort((a, b) => (a.fame_requirement ?? 0) - (b.fame_requirement ?? 0));
  const nextRankRow = nextRanks[0];
  const salaryAmount = Math.max(
    0,
    Math.round(rank.salary > 0 ? rank.salary : finite(current.money)),
  );
  return {
    reputation: safeReputation,
    level,
    levelName: `${level} 级声望`,
    nextLevel: next ? Math.max(level + 1, next.level ?? level + 1) : null,
    nextReputation: next?.reputation ?? null,
    money: Math.max(0, Math.round(finite(current.money))),
    rank,
    nextRank: nextRankRow
      ? {
          id: nextRankRow.id,
          name: nextRankRow.name,
          fameRequirement: nextRankRow.fame_requirement ?? 0,
          salary: Math.max(0, Math.round(finite(nextRankRow.salary))),
          damageBonus: Math.max(0, Math.round(finite(nextRankRow.damage_bonus))),
          protectionBonus: Math.max(0, Math.round(finite(nextRankRow.protection_bonus))),
        }
      : null,
    salaryAmount,
  };
}

export function rankBonusBundle(rank: {
  damageBonus: number;
  protectionBonus: number;
}): Wp9BonusBundle {
  return mergeWp9BonusBundles({
    flat: [],
    percentage: normalizeWp9PercentageModifiers({
      dmgBonus: rank.damageBonus / 100,
      dmgReduction: rank.protectionBonus / 100,
    }),
  });
}

export function getRecruitCosts(tables: Wp9HeroSystemsTablesData): Wp9SoulCounts {
  const mapping: Record<Wp9SoulColor, string> = {
    blue: '蓝',
    purple: '紫',
    orange: '橙',
    red: '红',
  };
  const result: Wp9SoulCounts = { blue: 0, purple: 0, orange: 0, red: 0 };
  for (const row of tables.tables.general_recruit_costs) {
    const key = (Object.keys(mapping) as Wp9SoulColor[]).find((color) =>
      row.desc.includes(mapping[color]),
    );
    if (key) result[key] = Math.max(0, Math.round(row.idcost_type));
  }
  return result;
}

export function getSoulNextLevelExp(level: number): number {
  const safe = Math.max(1, Math.min(20, Math.floor(level)));
  return 100 + safe * 80;
}

export function resolveSoulLevel(exp: number): { level: number; exp: number; nextLevelExp: number } {
  let level = 1;
  let remaining = Math.max(0, Math.floor(finite(exp)));
  while (level < 20) {
    const required = getSoulNextLevelExp(level);
    if (remaining < required) break;
    remaining -= required;
    level += 1;
  }
  return { level, exp: remaining, nextLevelExp: getSoulNextLevelExp(level) };
}

export function getSoulLevelRate(level: number, tables: Wp9HeroSystemsTablesData): number {
  const match = tables.tables.general_soul_level_rates.find(
    (row) => row.idgeneral_soul_level === level,
  );
  return Math.max(0, finite(match?.rate));
}

export function getSoulGrowRate(mode: number, tables: Wp9HeroSystemsTablesData): number {
  const exact = tables.tables.general_soul_grow_rates.find((row) => row.growth === mode);
  if (exact) return Math.max(0, Math.min(100, finite(exact.rate)));
  const fallback = tables.tables.general_soul_grow_rates.find((row) => row.growth === undefined);
  return Math.max(0, Math.min(100, finite(fallback?.rate)));
}

export function pickSoulColor(weights: readonly { color: Wp9SoulColor; weight: number }[], seed: number): Wp9SoulColor {
  const safeWeights = weights.filter((entry) => entry.weight > 0);
  const total = safeWeights.reduce((sum, entry) => sum + entry.weight, 0);
  if (total <= 0) return 'blue';
  const roll = ((Math.floor(Math.abs(seed)) % total) + total) % total;
  let cursor = 0;
  for (const entry of safeWeights) {
    cursor += entry.weight;
    if (roll < cursor) return entry.color;
  }
  return safeWeights[safeWeights.length - 1]!.color;
}

export function getSoulWeights(
  gatherLevel: number,
  tables: Wp9HeroSystemsTablesData,
): Array<{ color: Wp9SoulColor; weight: number }> {
  const rows = [...tables.tables.general_soul_type_rates].sort(
    (a, b) => a.soul_gather_level - b.soul_gather_level,
  );
  let selected = rows[0];
  for (const row of rows) {
    if (row.soul_gather_level <= gatherLevel) selected = row;
  }
  if (!selected) return [{ color: 'blue', weight: 1 }];
  const entries: Array<{ color: Wp9SoulColor; weight: number }> = [
    { color: 'blue', weight: finite(selected.blue_rate) },
    { color: 'purple', weight: finite(selected.purple_rate) },
    { color: 'orange', weight: finite(selected.orange_rate) },
    { color: 'red', weight: finite(selected.red_rate) },
  ];
  return entries.some((entry) => entry.weight > 0) ? entries : [{ color: 'blue', weight: 1 }];
}

export function calcSoulConversion(
  fromColor: Wp9SoulColor,
  toColor: Wp9SoulColor,
  amount: number,
  tables: Wp9HeroSystemsTablesData,
): { source: number; target: number } {
  const safeAmount = Math.max(0, Math.floor(finite(amount)));
  if (fromColor === toColor) return { source: 0, target: 0 };
  const costs = getRecruitCosts(tables);
  const fromCost = costs[fromColor];
  const toCost = costs[toColor];
  if (safeAmount <= 0 || fromCost <= 0 || toCost <= 0) return { source: 0, target: 0 };
  return {
    source: safeAmount,
    target: Math.floor((safeAmount * fromCost) / toCost),
  };
}

/** 将四色魂库存与聚魂等级折算为武将百分比加成；红魂权重最高且始终参与。 */
export function calcSoulBonus(colors: Wp9SoulCounts, soulLevel: number): Wp9BonusBundle {
  const level = Math.max(1, Math.min(20, Math.floor(finite(soulLevel))));
  const weights: Record<Wp9SoulColor, number> = { blue: 1, purple: 2, orange: 3, red: 4 };
  let weightedCount = 0;
  for (const color of ['blue', 'purple', 'orange', 'red'] as const) {
    weightedCount += Math.min(999, Math.max(0, Math.floor(finite(colors[color])))) * weights[color];
  }
  const pct = round6(level * 0.002 + Math.min(0.15, weightedCount * 0.0005));
  return {
    flat: [],
    percentage: normalizeWp9PercentageModifiers({ hpPct: pct, atkPct: pct, defPct: pct }),
  };
}

export function getTrainingExpRequirement(
  tables: Wp9HeroSystemsTablesData,
  templateId: number,
  level: number,
): number {
  const rows = tables.tables.training_template_exps
    .filter((row) => row.idtraining_template === templateId)
    .sort((a, b) => a.level - b.level);
  const exact = rows.find((row) => row.level === level);
  if (exact) return Math.max(1, exact.experience);
  const next = rows.find((row) => row.level > level) ?? rows[rows.length - 1];
  return Math.max(1, next?.experience ?? 100 + level * 50);
}

export function getTrainingEvent(
  tables: Wp9HeroSystemsTablesData,
  type: 'exp' | 'money',
  level: number,
): { id: number; level: number; name: string; bonus: number } | null {
  const tier = Math.max(1, Math.min(6, Math.floor(finite(level))));
  const row = tables.tables.training_events.find(
    (event) => event.type === type && event.level === tier,
  );
  if (!row) return null;
  return {
    id: row.id,
    level: row.level,
    name: row.name ?? (type === 'exp' ? `训练 Lv.${tier}` : `巡查 Lv.${tier}`),
    bonus: Math.max(0, Math.round(finite(row.bonus))),
  };
}

export function calcTrainingSessionExp(
  tables: Wp9HeroSystemsTablesData,
  templateId: number,
  slotLevel: number,
): number {
  const template = tables.tables.training_templates.find((row) => row.id === templateId);
  if (!template) return 0;
  const event = getTrainingEvent(tables, 'exp', Math.ceil(Math.max(1, slotLevel) / 7));
  const bonusPct = (event?.bonus ?? 0) / 200;
  const base = Math.max(50, (template.character_level ?? 1) * 10);
  return Math.max(1, Math.round(base * (1 + bonusPct)));
}

export function calcTrainingBonuses(
  tables: Wp9HeroSystemsTablesData,
  active: readonly { templateId: number; level: number }[],
): Wp9BonusBundle {
  const percentage = normalizeWp9PercentageModifiers();
  for (const entry of active) {
    const template = tables.tables.training_templates.find((row) => row.id === entry.templateId);
    if (!template) continue;
    const value = Math.max(0, finite(template.bonus_value)) * Math.max(0, Math.floor(entry.level));
    switch (template.bonus_type) {
      case 'hp':
        percentage.hpPct += value / 100;
        break;
      case 'damage':
        percentage.dmgBonus += Math.min(0.5, value / 100);
        break;
      case 'physicres':
      case 'spellres':
        percentage.dmgReduction += Math.min(0.25, value / 200);
        break;
      default:
        break;
    }
  }
  return mergeWp9BonusBundles({
    flat: [],
    percentage: normalizeWp9PercentageModifiers(percentage),
  });
}

export function getMeditationExpPerHour(
  playerLevel: number,
  tables: Wp9HeroSystemsTablesData,
): number {
  const level = Math.max(1, Math.min(110, Math.floor(finite(playerLevel))));
  const row = [...tables.tables.meditation_exps]
    .filter((entry) => entry.id <= level)
    .sort((a, b) => b.id - a.id)[0];
  return Math.max(0, row?.exp ?? 0);
}

export function calcMeditationExp(
  playerLevel: number,
  elapsedMs: number,
  tables: Wp9HeroSystemsTablesData,
  capHours = 12,
): number {
  const expPerHour = getMeditationExpPerHour(playerLevel, tables);
  const cappedMs = Math.max(0, Math.min(Math.max(1, capHours) * 3_600_000, finite(elapsedMs)));
  return Math.floor((expPerHour * cappedMs) / 3_600_000);
}

export function resolvePatrolTemplate(
  playerLevel: number,
  tables: Wp9HeroSystemsTablesData,
): { level: number; name: string; description: string; trainingName: string; trainingDescription: string; bonus: number } {
  const rows = [...tables.tables.general_patrol_templates].sort((a, b) => a.level - b.level);
  let selected: (typeof rows)[number] | undefined;
  for (const row of rows) {
    if (row.level <= playerLevel) selected = row;
  }
  const row = selected ?? rows[0];
  return {
    level: row?.level ?? 1,
    name: row?.xuncha_name ?? `巡查 Lv.${row?.level ?? 1}`,
    description: row?.xuncha_desc ?? '',
    trainingName: row?.xunlian_name ?? `训练 Lv.${row?.level ?? 1}`,
    trainingDescription: row?.xunlian_desc ?? '',
    bonus: Math.max(0, Math.round(finite(row?.bonus))),
  };
}

export function calcPatrolCopper(playerLevel: number, tables: Wp9HeroSystemsTablesData): number {
  const template = resolvePatrolTemplate(playerLevel, tables);
  return Math.max(100, template.level * 500 + template.bonus * 10);
}

export function resolveFactionProgress(
  reputation: number,
  tables: Wp9HeroSystemsTablesData,
): {
  level: number;
  title: string;
  contributionLimit: number;
  exchangeCost: number;
  rowIndex: number;
} {
  const rows = [...tables.tables.factions].sort(
    (a, b) => (a.reputation ?? 0) - (b.reputation ?? 0) || (a.level ?? 0) - (b.level ?? 0),
  );
  let index = 0;
  for (let i = 0; i < rows.length; i += 1) {
    if ((rows[i]?.reputation ?? 0) <= reputation) index = i;
  }
  const row = rows[index] ?? rows[0];
  if (!row) {
    return { level: 0, title: '初入师门', contributionLimit: 20_000, exchangeCost: 1000, rowIndex: 0 };
  }
  const nextCost = rows.slice(index + 1).find((entry) => (entry.lottery_cost ?? 0) > 0)?.lottery_cost;
  return {
    level: Math.max(0, row.level ?? 0),
    title: row.title_side1 ?? '初入师门',
    contributionLimit: Math.max(0, row.contribution_limit ?? 0),
    exchangeCost: Math.max(0, row.lottery_cost ?? nextCost ?? 1000),
    rowIndex: index,
  };
}

export function calcFactionExchangeCost(
  exchangeCost: number,
  count = 1,
): number {
  return Math.max(0, Math.floor(finite(exchangeCost))) * Math.max(1, Math.floor(finite(count)));
}

export type Wp9TreasureDescriptor =
  | { kind: 'COPPER' | 'SPIRIT' | 'GOLD' | 'PLAYER_EXP' | 'HERO_EXP'; label: string; amount: number }
  | { kind: 'SOUL'; color: Wp9SoulColor; label: string; amount: number };

/** 将 WP9 的 treasure_type 编号映射为可落库奖励；未知类型不伪造奖励。 */
export function describeWp9Treasure(type: number | undefined, amount: number | undefined): Wp9TreasureDescriptor | null {
  const value = Math.max(0, Math.round(finite(amount)));
  if (value <= 0 || type === undefined) return null;
  switch (type) {
    case 8:
      return { kind: 'COPPER', label: '铜钱', amount: value };
    case 4:
      return { kind: 'SPIRIT', label: '灵玉', amount: value };
    case 60:
      return { kind: 'GOLD', label: '元宝', amount: value };
    case 3:
      return { kind: 'PLAYER_EXP', label: '主公经验', amount: value };
    case 1:
      return { kind: 'HERO_EXP', label: '武将经验', amount: value };
    case 18:
      return { kind: 'SOUL', color: 'orange', label: '橙魂', amount: value };
    case 20:
      return { kind: 'SOUL', color: 'red', label: '红魂', amount: value };
    case 10:
      return { kind: 'SOUL', color: 'blue', label: '蓝魂', amount: value };
    case 9:
      return { kind: 'SOUL', color: 'purple', label: '紫魂', amount: value };
    default:
      return null;
  }
}

export function calcTalentStepCost(params: Wp9HeroSystemsTablesData['tables']['talent_params'][number] | undefined, nextRank: number): Wp9TalentCost {
  const unit = Math.max(0, Math.round(finite(params?.cost)));
  const rank = Math.max(1, Math.floor(nextRank));
  return {
    copper: unit * 500 * rank,
    fragments: unit * rank,
  };
}

export function calcTalentStepBonus(template: Wp9TalentTemplateRow): Wp9BonusBundle {
  const flat: StatBonus[] = [];
  const hp = finite(template.hp) + finite(template.heroic);
  const def = finite(template.defence) + finite(template.fixedprotection) + finite(template.resilience);
  const atk = finite(template.attack) + finite(template.spell) + finite(template.fixeddamage);
  if (hp > 0) flat.push({ stat: 'HP', value: Math.round(hp) });
  if (def > 0) flat.push({ stat: 'DEF', value: Math.round(def) });
  if (atk > 0) flat.push({ stat: 'ATK', value: Math.round(atk) });
  return mergeWp9BonusBundles({ flat, percentage: normalizeWp9PercentageModifiers() });
}

export function calcTalentBonuses(
  tables: Wp9HeroSystemsTablesData,
  armyId: number,
  completedRank: number,
): Wp9BonusBundle {
  const bundles = tables.tables.talent_templates
    .filter((row) => row.armyid === armyId && row.rank <= completedRank)
    .sort((a, b) => a.rank - b.rank)
    .map(calcTalentStepBonus);
  return mergeWp9BonusBundles(...bundles);
}

export function describeGeneralQuestCondition(
  condition: Wp9GeneralQuestConditionRow | undefined,
  tables: Wp9HeroSystemsTablesData,
): { conditionType: number; requiredProgress: number; text: string; param0: number | null } {
  if (!condition) return { conditionType: 0, requiredProgress: 1, text: '未知条件', param0: null };
  const type = condition.condition_type;
  const param0 = typeof condition.param0 === 'number' ? Math.floor(condition.param0) : null;
  if (type === 1) {
    const required = Math.max(1, Math.floor(finite(condition.param1) / 2));
    return { conditionType: 1, requiredProgress: required, text: `缴纳 ${required} 橙魂`, param0 };
  }
  if (type === 2) {
    return {
      conditionType: 2,
      requiredProgress: 1,
      text: param0 !== null ? `拥有武将 #${param0}` : '拥有指定武将',
      param0,
    };
  }
  const typeLabel = tables.tables.general_quest_condition_types.find((row) => row.id === type)?.desc;
  return {
    conditionType: type,
    requiredProgress: 1,
    text: `${typeLabel ?? '通关进度'} #${param0 ?? 0}`,
    param0,
  };
}
