/**
 * 玩家养成修正聚合（建筑效果 / 科技 / 星灵 / 装备 / 护符）。
 *
 * 所有数值均来自配置表，不硬编码平衡参数：
 * - 建筑效果 effects.value 为当前等级最终值；百分比类以百分数计（2 = +2%）。
 * - 科技加成 = 等级 × valuePerLevel；百分比类以百分数计，RAGE_START 为怒气点数。
 * - 星灵取当前节点等级对应 levels[level-1].bonuses（最终值，不累加低等级）。
 */
import { z } from 'zod';
import {
  BUILDING_TYPES,
  DEPLOY_SLOTS_HARD_CAP,
  computeHeroStats,
  mergeP7PercentageModifiers,
  mergeWp10Percentage,
  type BuildingLevel,
  type BuildingType,
  type ComputedStats,
  type MainHeroTalentBonus,
  type P7ComputedBonusSummary,
  type PercentageModifiers,
  type StatBonus,
  type TechBonusKind,
  type Wp8ModifierSummary,
  type Wp10ComputedBonusSummary,
  type Wp10PropertyAttributeBonuses,
  type Wp14aGodBonusSummary,
} from '@js/shared';
import type { LoadedTables } from '../config/table-loader.js';
import type { PlayerBuildingRow, PlayerHeroRow, PlayerTechSpiritRow } from '../db/schema.js';
import { parseStoredJson } from '../lib/errors.js';
import type { Wp9ModifierSet } from './wp9-modifiers.js';

export interface TechSpiritState {
  techLevels: Record<string, number>;
  starSpiritNodes: Record<string, number>;
}

export const LevelMapSchema = z.record(z.string(), z.number().int().min(0));
const TechSpiritRowSchema = z
  .object({
    techLevelsJson: z.string(),
    starSpiritNodesJson: z.string(),
  })
  .passthrough();

export function emptyTechSpiritState(): TechSpiritState {
  return { techLevels: {}, starSpiritNodes: {} };
}

export function parseTechSpiritRow(row: PlayerTechSpiritRow | null): TechSpiritState {
  if (!row) return emptyTechSpiritState();
  const raw = parseStoredJson(TechSpiritRowSchema, JSON.stringify(row), 'player_tech_spirit');
  const techLevels: Record<string, number> = {};
  const starSpiritNodes: Record<string, number> = {};
  try {
    const parsed = JSON.parse(raw.techLevelsJson) as unknown;
    const result = LevelMapSchema.safeParse(parsed);
    if (result.success) Object.assign(techLevels, result.data);
  } catch {
    // 损坏的可选养成字段按未研习处理，不阻断主流程
  }
  try {
    const parsed = JSON.parse(raw.starSpiritNodesJson) as unknown;
    const result = LevelMapSchema.safeParse(parsed);
    if (result.success) Object.assign(starSpiritNodes, result.data);
  } catch {
    // 同上
  }
  return { techLevels, starSpiritNodes };
}

export interface BuildingEffectSummary {
  maxBuildingLevel: number | null;
  maxHeroLevel: number | null;
  deploySlots: number;
  armyAtkPct: number;
  armyDefPct: number;
  armyHpPct: number;
  equipEnhancePct: number;
  recruitDiscountPct: number;
}

const BUILDING_TYPE_SET = new Set<string>(BUILDING_TYPES);

export function isBuildingType(value: string): value is BuildingType {
  return BUILDING_TYPE_SET.has(value);
}

export function getBuildingLevelDefinition(
  tables: LoadedTables,
  buildingType: string,
  level: number,
): BuildingLevel | null {
  if (!isBuildingType(buildingType)) return null;
  const building = tables.buildingsByType.get(buildingType);
  if (!building || !Number.isInteger(level) || level < 1 || level > building.maxLevel) return null;
  return building.levels[level - 1] ?? null;
}

export function summarizeBuildingEffects(
  tables: LoadedTables,
  buildings: readonly PlayerBuildingRow[],
): BuildingEffectSummary {
  let maxBuildingLevel: number | null = null;
  let maxHeroLevel: number | null = null;
  let deploySlotsRaw = 0;
  let armyAtkPct = 0;
  let armyDefPct = 0;
  let armyHpPct = 0;
  let equipEnhancePct = 0;
  let recruitDiscountPct = 0;

  for (const row of buildings) {
    const def = getBuildingLevelDefinition(tables, row.buildingType, row.level);
    if (!def) continue;
    for (const effect of def.effects) {
      switch (effect.kind) {
        case 'MAX_BUILDING_LEVEL':
          maxBuildingLevel = Math.max(maxBuildingLevel ?? 0, Math.floor(effect.value));
          break;
        case 'MAX_HERO_LEVEL':
          maxHeroLevel = Math.max(maxHeroLevel ?? 0, Math.floor(effect.value));
          break;
        case 'DEPLOY_SLOTS':
          deploySlotsRaw = Math.max(deploySlotsRaw, Math.floor(effect.value));
          break;
        case 'ARMY_ATK_PCT':
          armyAtkPct += effect.value;
          break;
        case 'ARMY_DEF_PCT':
          armyDefPct += effect.value;
          break;
        case 'ARMY_HP_PCT':
          armyHpPct += effect.value;
          break;
        case 'EQUIP_ENHANCE_PCT':
          equipEnhancePct += effect.value;
          break;
        case 'RECRUIT_DISCOUNT_PCT':
          recruitDiscountPct += effect.value;
          break;
        default:
          break;
      }
    }
  }

  const deploySlots = Math.min(
    DEPLOY_SLOTS_HARD_CAP,
    Math.max(1, deploySlotsRaw > 0 ? deploySlotsRaw : 3),
  );

  return {
    maxBuildingLevel,
    maxHeroLevel,
    deploySlots,
    armyAtkPct,
    armyDefPct,
    armyHpPct,
    equipEnhancePct,
    recruitDiscountPct,
  };
}

export function getTechLevel(tables: LoadedTables, techLevels: Record<string, number>, techId: string): number {
  const tech = tables.techById.get(techId);
  if (!tech) return 0;
  const raw = techLevels[techId] ?? 0;
  if (!Number.isFinite(raw)) return 0;
  return Math.min(tech.maxLevel, Math.max(0, Math.floor(raw)));
}

/** 某类科技加成合计（百分比类返回百分点，RAGE_START 返回点数）。 */
export function sumTechBonus(tables: LoadedTables, techLevels: Record<string, number>, kind: TechBonusKind): number {
  let total = 0;
  for (const tech of tables.techTree) {
    if (tech.bonusKind !== kind) continue;
    const level = getTechLevel(tables, techLevels, tech.id);
    total += level * tech.valuePerLevel;
  }
  return total;
}

export function getProductionMultiplier(
  tables: LoadedTables,
  techLevels: Record<string, number>,
  resource: string,
): number {
  let pct = 0;
  if (resource === 'copper') pct = sumTechBonus(tables, techLevels, 'COPPER_PRODUCTION_PCT');
  else if (resource === 'spirit') pct = sumTechBonus(tables, techLevels, 'SPIRIT_PRODUCTION_PCT');
  else return 1;
  return Math.max(0, 1 + pct / 100);
}

export function parseEquipmentJson(raw: string): Record<string, unknown> {
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return parsed as Record<string, unknown>;
    }
  } catch {
    // 损坏的装备字段按空装备处理
  }
  return {};
}

export interface PlayerModifierSet {
  tables: LoadedTables;
  buildingEffects: BuildingEffectSummary;
  techSpirit: TechSpiritState;
  percentage: PercentageModifiers;
  /** 全队额外固定加成（灵兽助战光环 / 图鉴收集等团队型效果） */
  teamBonuses: StatBonus[];
  /** Phase 7 单武将神器/宝石/套装/符文聚合加成 */
  p7BonusesByHeroId?: ReadonlyMap<string, P7ComputedBonusSummary>;
  /** Phase 9 WP7 (P1-b) 主角四形态天赋累计加成（仅作用于主角） */
  mainHeroTalentBonuses?: MainHeroTalentBonus;
  /** Phase 9 WP8 将星录/神将录/名将升阶/神将星图/将星挑战聚合加成 */
  wp8?: Wp8ModifierSummary;
  /** Phase 9 WP9 羁绊/声望官职/天赋突破/聚魂/练功房聚合加成 */
  wp9?: Wp9ModifierSet;
  /** Phase 9.5 WP10 装备套装/护符/宝石/符石/科技树聚合加成 */
  wp10BonusesByHeroId?: ReadonlyMap<string, Wp10ComputedBonusSummary>;
  /** Phase 9 WP14A 封神榜神格修正（已装备槽位升级 + 已领取神格成就） */
  godListBonuses?: Wp14aGodBonusSummary;
  /**
   * R3-A S0-4 全队词条属性加成（统一挂载位，与 WP10 词条同口径）。
   * 由 services/team-attribute-bonuses.ts 汇聚：灵兽专精（WP3）已接入；
   * 主城拼图（46）/军团科技（48）/称号（68）后续从同一入口追加。
   */
  teamAttributeBonuses?: Wp10PropertyAttributeBonuses;
}

export function buildPlayerModifierSet(
  tables: LoadedTables,
  buildings: readonly PlayerBuildingRow[],
  techSpirit: TechSpiritState,
  godListBonuses?: Wp14aGodBonusSummary,
): PlayerModifierSet {
  const buildingEffects = summarizeBuildingEffects(tables, buildings);
  const techLevels = techSpirit.techLevels;
  const percentage: PercentageModifiers = {
    hpPct: (buildingEffects.armyHpPct + sumTechBonus(tables, techLevels, 'ARMY_HP_PCT')) / 100,
    atkPct: (buildingEffects.armyAtkPct + sumTechBonus(tables, techLevels, 'ARMY_ATK_PCT')) / 100,
    defPct: (buildingEffects.armyDefPct + sumTechBonus(tables, techLevels, 'ARMY_DEF_PCT')) / 100,
    critRateBonus: sumTechBonus(tables, techLevels, 'CRIT_RATE_PCT') / 100,
    initRage: sumTechBonus(tables, techLevels, 'RAGE_START'),
  };
  const set: PlayerModifierSet = { tables, buildingEffects, techSpirit, percentage, teamBonuses: [] };
  if (godListBonuses) applyGodListModifiers(set, godListBonuses);
  return set;
}

/**
 * 把 WP14A 神格加成合并到统一修正集：
 * - 固定生命/攻击/防御进入 teamBonuses，通过 computeHeroStatsForRow 进入面板与战斗单位；
 * - 增伤/减伤/暴击进入 percentage，随战力公式与 simulateBattle 一并生效。
 */
export function applyGodListModifiers(
  mods: PlayerModifierSet,
  bonuses: Wp14aGodBonusSummary,
): PlayerModifierSet {
  mods.godListBonuses = bonuses;
  if (bonuses.hp > 0) mods.teamBonuses.push({ stat: 'HP', value: bonuses.hp });
  if (bonuses.atk > 0) mods.teamBonuses.push({ stat: 'ATK', value: bonuses.atk });
  if (bonuses.def > 0) mods.teamBonuses.push({ stat: 'DEF', value: bonuses.def });
  if (bonuses.dmgBonus > 0) {
    mods.percentage.dmgBonus = (mods.percentage.dmgBonus ?? 0) + bonuses.dmgBonus;
  }
  if (bonuses.dmgReduction > 0) {
    mods.percentage.dmgReduction = Math.min(
      0.95,
      (mods.percentage.dmgReduction ?? 0) + bonuses.dmgReduction,
    );
  }
  if (bonuses.critRateBonus > 0) {
    mods.percentage.critRateBonus = (mods.percentage.critRateBonus ?? 0) + bonuses.critRateBonus;
  }
  return mods;
}

function itemBonuses(
  tables: LoadedTables,
  itemId: string,
  enhanceLevel = 0,
  equipEnhancePct = 0,
): StatBonus[] {
  const item = tables.itemsById.get(itemId);
  if (!item) return [];
  const level = Number.isFinite(enhanceLevel) ? Math.max(0, Math.floor(enhanceLevel)) : 0;
  const enhanceBonusMultiplier = 1 + Math.max(0, equipEnhancePct) / 100;
  const factor = 1 + (item.enhanceGrowthPct / 100) * level * enhanceBonusMultiplier;
  return item.bonuses.map((bonus) => ({ stat: bonus.stat, value: bonus.value * factor }));
}

export function collectHeroEquipmentBonuses(
  heroRow: PlayerHeroRow,
  tables: LoadedTables,
  equipEnhancePct = 0,
): StatBonus[] {
  const bonuses: StatBonus[] = [];
  const equipment = parseEquipmentJson(heroRow.equipmentJson);
  for (const raw of Object.values(equipment)) {
    if (typeof raw === 'string') {
      bonuses.push(...itemBonuses(tables, raw, 0, equipEnhancePct));
      continue;
    }
    if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
      const record = raw as Record<string, unknown>;
      if (typeof record.itemId === 'string') {
        const enhance = typeof record.enhanceLevel === 'number' ? record.enhanceLevel : 0;
        bonuses.push(...itemBonuses(tables, record.itemId, enhance, equipEnhancePct));
        if (Array.isArray(record.extraStats)) {
          for (const affix of record.extraStats) {
            if (affix && typeof affix === 'object' && typeof (affix as StatBonus).stat === 'string' && typeof (affix as StatBonus).value === 'number') {
              bonuses.push({ stat: (affix as StatBonus).stat, value: (affix as StatBonus).value });
            }
          }
        }
      }
    }
  }
  if (heroRow.amuletId) {
    const amulet = tables.gameConfig.amulets.list.find((row) => row.id === heroRow.amuletId);
    if (amulet) {
      for (const bonus of amulet.bonuses) bonuses.push({ stat: bonus.stat, value: bonus.value });
    } else {
      bonuses.push(...itemBonuses(tables, heroRow.amuletId, 0, 0));
    }
  }
  return bonuses;
}

export function collectStarSpiritBonuses(
  heroRow: PlayerHeroRow,
  tables: LoadedTables,
  starSpiritNodes: Record<string, number>,
): StatBonus[] {
  const bonuses: StatBonus[] = [];
  for (const [spiritId, rawLevel] of Object.entries(starSpiritNodes)) {
    const spirit = tables.starSpiritsById.get(spiritId);
    if (!spirit) continue;
    if (spirit.scope === 'MAIN_HERO' && !heroRow.isMainHero) continue;
    const level = Math.min(spirit.maxLevel, Math.max(0, Math.floor(rawLevel)));
    if (level <= 0) continue;
    const levelDef = spirit.levels[level - 1];
    if (!levelDef) continue;
    for (const bonus of levelDef.bonuses) bonuses.push({ stat: bonus.stat, value: bonus.value });
  }
  return bonuses;
}

export function computeHeroStatsForRow(
  heroRow: PlayerHeroRow,
  tables: LoadedTables,
  mods: Pick<PlayerModifierSet, 'percentage' | 'techSpirit'> & {
    buildingEffects?: Pick<BuildingEffectSummary, 'equipEnhancePct'>;
    teamBonuses?: StatBonus[];
    p7BonusesByHeroId?: ReadonlyMap<string, P7ComputedBonusSummary>;
    mainHeroTalentBonuses?: MainHeroTalentBonus;
    wp8?: Wp8ModifierSummary;
    wp9?: Wp9ModifierSet;
    wp10BonusesByHeroId?: ReadonlyMap<string, Wp10ComputedBonusSummary>;
    teamAttributeBonuses?: Wp10PropertyAttributeBonuses;
  },
): ComputedStats {
  const hero = tables.heroesById.get(heroRow.templateId);
  if (!hero) throw new Error(`玩家武将 ${heroRow.id} 引用了不存在的配置模板 ${heroRow.templateId}`);
  const equipEnhancePct = mods.buildingEffects?.equipEnhancePct ?? 0;
  const p7Bonus = mods.p7BonusesByHeroId?.get(heroRow.id);
  const wp9HeroBonus = mods.wp9?.heroBonuses.get(heroRow.id);
  const wp10Bonus = mods.wp10BonusesByHeroId?.get(heroRow.id);
  const equipmentBonuses: StatBonus[] = [
    ...collectHeroEquipmentBonuses(heroRow, tables, equipEnhancePct),
    ...collectStarSpiritBonuses(heroRow, tables, mods.techSpirit.starSpiritNodes),
    ...(mods.teamBonuses ?? []),
    ...(p7Bonus?.flatBonuses ?? []),
    ...(mods.wp8?.flatBonuses ?? []),
    ...(mods.wp9?.globalFlat ?? []),
    ...(wp9HeroBonus?.flat ?? []),
    ...(wp10Bonus?.flatBonuses ?? []),
    ...(mods.teamAttributeBonuses?.flatBonuses ?? []),
  ];
  let percentage: PercentageModifiers = { ...mods.percentage };
  const addPercentage = (source: PercentageModifiers | undefined): void => {
    if (!source) return;
    const target = percentage as Record<keyof PercentageModifiers, number | undefined>;
    for (const [key, value] of Object.entries(source) as Array<
      [keyof PercentageModifiers, number | undefined]
    >) {
      if (typeof value !== 'number' || !Number.isFinite(value) || value === 0) continue;
      target[key] = (target[key] ?? 0) + value;
    }
  };
  if (heroRow.amuletId) {
    const amulet = tables.gameConfig.amulets.list.find((row) => row.id === heroRow.amuletId);
    if (amulet) {
      if (amulet.special.dmgBonus > 0) percentage.dmgBonus = (percentage.dmgBonus ?? 0) + amulet.special.dmgBonus;
      if (amulet.special.dmgReduction > 0) {
        percentage.dmgReduction = Math.min(1, (percentage.dmgReduction ?? 0) + amulet.special.dmgReduction);
      }
      if (amulet.special.initRage > 0) percentage.initRage = (percentage.initRage ?? 0) + amulet.special.initRage;
    }
  }
  if (p7Bonus) {
    percentage = mergeP7PercentageModifiers(percentage, p7Bonus.percentageBonuses);
  }
  if (mods.wp8) {
    const wp = mods.wp8.percentage;
    percentage = {
      ...percentage,
      hpPct: (percentage.hpPct ?? 0) + (wp.hpPct ?? 0),
      atkPct: (percentage.atkPct ?? 0) + (wp.atkPct ?? 0),
      defPct: (percentage.defPct ?? 0) + (wp.defPct ?? 0),
      speedPct: (percentage.speedPct ?? 0) + (wp.speedPct ?? 0),
      critRateBonus: (percentage.critRateBonus ?? 0) + (wp.critRateBonus ?? 0),
      critDamageBonus: (percentage.critDamageBonus ?? 0) + (wp.critDamageBonus ?? 0),
      blockRateBonus: (percentage.blockRateBonus ?? 0) + (wp.blockRateBonus ?? 0),
      dodgeRateBonus: (percentage.dodgeRateBonus ?? 0) + (wp.dodgeRateBonus ?? 0),
      dmgBonus: (percentage.dmgBonus ?? 0) + (wp.dmgBonus ?? 0),
      dmgReduction: Math.min(0.95, (percentage.dmgReduction ?? 0) + (wp.dmgReduction ?? 0)),
      initRage: (percentage.initRage ?? 0) + (wp.initRage ?? 0),
    };
  }
  if (wp10Bonus) {
    percentage = mergeWp10Percentage(percentage, wp10Bonus.percentageBonuses);
  }
  if (mods.teamAttributeBonuses) {
    percentage = mergeWp10Percentage(percentage, mods.teamAttributeBonuses.percentageBonuses);
  }
  if (heroRow.isMainHero && mods.mainHeroTalentBonuses) {
    const tb = mods.mainHeroTalentBonuses;
    if (tb.hpPct > 0) percentage.hpPct = (percentage.hpPct ?? 0) + tb.hpPct;
    if (tb.atkPct > 0) percentage.atkPct = (percentage.atkPct ?? 0) + tb.atkPct;
    if (tb.defPct > 0) percentage.defPct = (percentage.defPct ?? 0) + tb.defPct;
    if (tb.critRateBonus > 0) percentage.critRateBonus = (percentage.critRateBonus ?? 0) + tb.critRateBonus;
    if (tb.spdFlat > 0) equipmentBonuses.push({ stat: 'SPEED', value: tb.spdFlat });
  }
  addPercentage(mods.wp9?.globalPercentage);
  addPercentage(wp9HeroBonus?.percentage);
  return computeHeroStats({
    hero,
    level: Math.max(1, Math.floor(heroRow.level)),
    star: Math.max(1, Math.floor(heroRow.star)),
    equipmentBonuses,
    percentageBonuses: percentage,
  });
}
