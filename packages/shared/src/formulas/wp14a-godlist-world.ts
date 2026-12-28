/**
 * Phase 9 WP14A 纯函数公式：封神榜神格 / 世界 16 城 / 资源点 / 押镖完整化。
 *
 * 全部为确定性纯计算，不读写数据库、不读文件、不使用随机数；
 * 随机决策由调用方传入种子/0..99 的骰点，便于服务端权威结算与测试复现。
 */
import type { Reward } from '../schemas/tables.schema.js';
import type {
  Wp14aConvoyConfig,
  Wp14aConvoyNpc,
  Wp14aConvoyNpcChance,
  Wp14aConvoyParams,
  Wp14aGodAchievementView,
  Wp14aGodBonusSummary,
  Wp14aGodChengjiu,
  Wp14aGodCost,
  Wp14aGodElementView,
  Wp14aGodMaterialNeed,
  Wp14aGodListConfig,
  Wp14aGodSlotTemplate,
  Wp14aGodSlotUpgrade,
  Wp14aGodSlotView,
  Wp14aResourceProductionReport,
  Wp14aResourceTemplate,
  Wp14aWorldCityLuck,
  Wp14aWorldCityLuckView,
  Wp14aWorldCityTemplate,
  Wp14aWorldResource,
  Wp14aWorldResourcePortal,
  Wp14aGodListWorldConfig,
  Wp14aConvoyNpcView,
  Wp14aResourceType,
  Wp14aConvoyRankAward,
} from '../schemas/wp14a-godlist-world.schema.js';
import { WP14A_ROUTE_SEGMENT_COUNT } from '../schemas/wp14a-godlist-world.schema.js';

/* -------------------------------------------------------------------------- */
/* 封神榜神格：升级曲线 / 槽位/星图 / 元素与成就加成                           */
/* -------------------------------------------------------------------------- */

export const WP14A_MAX_RESOURCE_COLLECT_HOURS = 12;
const RESOURCE_COLLECT_CAP_MS = WP14A_MAX_RESOURCE_COLLECT_HOURS * 3_600_000;

export interface Wp14aGodEffectAccumulator {
  hp: number;
  atk: number;
  def: number;
  dmgBonus: number;
  dmgReduction: number;
  critRateBonus: number;
  skillCodes: string[];
}

function emptyEffectAccumulator(): Wp14aGodEffectAccumulator {
  return {
    hp: 0,
    atk: 0,
    def: 0,
    dmgBonus: 0,
    dmgReduction: 0,
    critRateBonus: 0,
    skillCodes: [],
  };
}

function addEffect(target: Wp14aGodEffectAccumulator, type: string, param: number): void {
  const normalized = type.trim().toLowerCase();
  const value = Number.isFinite(param) ? param : 0;
  if (normalized === 'spec_hp') {
    target.hp += Math.max(0, Math.round(value / 10));
    return;
  }
  if (normalized === 'spec_attack' || normalized === 'spec_spell' || normalized === 'spec') {
    target.atk += Math.max(0, Math.round(value / 100));
    return;
  }
  if (normalized === 'spec_defence' || normalized === 'spec_resilience') {
    target.def += Math.max(0, Math.round(value / 100));
    return;
  }
  if (normalized === 'spec_damage') {
    target.dmgBonus += Math.max(0, value / 100);
    return;
  }
  if (normalized === 'spec_protection') {
    target.dmgReduction += Math.max(0, value / 100);
    return;
  }
  if (normalized === 'spec_heroic') {
    target.critRateBonus += Math.max(0, value / 10_000);
    return;
  }
  if (
    normalized === 'additional_skill' ||
    normalized === 'normal_additional_skill' ||
    normalized === 'normal_skill_mod'
  ) {
    if (Number.isFinite(value) && value > 0) target.skillCodes.push(String(Math.round(value)));
  }
}

export function mapGodUpgradeEffect(type: string, param: number): Wp14aGodEffectAccumulator {
  const result = emptyEffectAccumulator();
  addEffect(result, type, param);
  return result;
}

export function findGodSlotTemplate(config: Wp14aGodListConfig, slotId: number): Wp14aGodSlotTemplate | null {
  return config.slot_templates.find((slot) => slot.id === slotId) ?? null;
}

/** 单槽实际可升级 ID 列表（升序）：档位 1 为 30 级，档位 2 为 60 级。 */
export function getGodSlotUpgradeIds(config: Wp14aGodListConfig, slotId: number): number[] {
  const slot = findGodSlotTemplate(config, slotId);
  if (!slot) return [];
  const ids = new Set<number>();
  for (const row of config.slot_upgrades) {
    const id = row.upgrade_id;
    if (id === undefined) continue;
    if (id >= slot.upgrade_start_id && id <= slot.upgrade_max_id) ids.add(id);
  }
  return [...ids].sort((a, b) => a - b);
}

export function getGodSlotMaxLevel(config: Wp14aGodListConfig, slotId: number): number {
  return getGodSlotUpgradeIds(config, slotId).length;
}

export function getGodSlotUpgradeIdAtLevel(
  config: Wp14aGodListConfig,
  slotId: number,
  currentLevel: number,
): number | null {
  const ids = getGodSlotUpgradeIds(config, slotId);
  if (!Number.isInteger(currentLevel) || currentLevel < 0 || currentLevel >= ids.length) return null;
  return ids[currentLevel] ?? null;
}

export function getGodSlotUpgradeRows(
  config: Wp14aGodListConfig,
  upgradeId: number,
): Wp14aGodSlotUpgrade[] {
  return config.slot_upgrades.filter((row) => row.upgrade_id === upgradeId);
}

export function getGodSlotUpgradeResourceRows(
  config: Wp14aGodListConfig,
  upgradeId: number,
) {
  return config.slot_upgrade_resources.filter((row) => row.upgrade_id === upgradeId);
}

/**
 * 下一级消耗汇总：原版 `SCGodListSlotUpgrade_0x742.costs` 即 `god_list_slot_upgrade_resources`
 * 的资源行（need_treasure=182 → treasure_types id 91 `god_list_element`，param0=元素 id，
 * param1=数量）。原版升级只校验这组材料（GodListTrainUI.cs 的 `needtre.make(need_treasure,
 * param0, param1)` + `Global.character_.checkBonus`），不再折算铜钱/灵气。
 */
export function calcGodSlotUpgradeCost(
  config: Wp14aGodListConfig,
  slotId: number,
  currentLevel: number,
): Wp14aGodCost | null {
  const upgradeId = getGodSlotUpgradeIdAtLevel(config, slotId, currentLevel);
  if (upgradeId === null) return null;
  const rows = getGodSlotUpgradeResourceRows(config, upgradeId);
  const rawUnits = rows.reduce((sum, row) => sum + Math.max(0, Math.floor(row.param1)), 0);
  return { rawUnits, materialRows: rows.length };
}

/**
 * R3-C Ch.27：神格槽升级的材料需求。
 *
 * 原版 god_list_slot_upgrade_resources 每行 param0=神性元素 id、param1=数量；
 * 同一 upgrade 内同一元素出现多行时累加。返回按 elementId 升序的稳定顺序。
 */
export function calcGodSlotUpgradeMaterials(
  config: Wp14aGodListWorldConfig,
  slotId: number,
  currentLevel: number,
): Wp14aGodMaterialNeed[] {
  const upgradeId = getGodSlotUpgradeIdAtLevel(config.godList, slotId, currentLevel);
  if (upgradeId === null) return [];
  const rows = getGodSlotUpgradeResourceRows(config.godList, upgradeId);
  const merged = new Map<number, number>();
  for (const row of rows) {
    const elementId = Math.floor(row.param0);
    const amount = Math.max(0, Math.floor(row.param1));
    if (elementId <= 0 || amount <= 0) continue;
    merged.set(elementId, (merged.get(elementId) ?? 0) + amount);
  }
  const elementById = new Map(config.godList.element_templates.map((el) => [el.id, el]));
  const result: Wp14aGodMaterialNeed[] = [];
  for (const [elementId, amount] of merged) {
    const el = elementById.get(elementId);
    result.push({
      elementId,
      elementType: el?.element_type ?? 0,
      elementRank: el?.element_rank ?? 0,
      quality: el?.quality ?? 0,
      label: el ? buildGodElementView(el).label : `神性元素 ${elementId}`,
      amount,
    });
  }
  return result.sort((a, b) => a.elementId - b.elementId);
}

export function summarizeGodSlotLevelBonuses(
  config: Wp14aGodListConfig,
  slotId: number,
  level: number,
): Wp14aGodEffectAccumulator {
  const ids = getGodSlotUpgradeIds(config, slotId);
  const capped = Math.max(0, Math.min(ids.length, Math.floor(level)));
  const total = emptyEffectAccumulator();
  for (let index = 0; index < capped; index += 1) {
    const upgradeId = ids[index];
    if (upgradeId === undefined) continue;
    for (const row of config.slot_upgrades) {
      if (row.upgrade_id === upgradeId) addEffect(total, row.type, row.param);
    }
  }
  return total;
}

export interface Wp14aGodListStateInput {
  slotLevels: Readonly<Record<string, number>>;
  equippedSlots: Readonly<Record<string, string>>;
  claimedAchievementIds: readonly number[];
}

export function parseGodSlotLevels(raw: string | null | undefined): Record<string, number> {
  if (!raw) return {};
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    const result: Record<string, number> = {};
    for (const [key, value] of Object.entries(parsed as Record<string, unknown>)) {
      if (typeof value === 'number' && Number.isFinite(value) && value >= 0) {
        result[key] = Math.floor(value);
      }
    }
    return result;
  } catch {
    return {};
  }
}

export function parseGodSlotEquips(raw: string | null | undefined): Record<string, string> {
  if (!raw) return {};
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    const result: Record<string, string> = {};
    for (const [key, value] of Object.entries(parsed as Record<string, unknown>)) {
      if (typeof value === 'string' && value.length > 0) result[key] = value;
    }
    return result;
  } catch {
    return {};
  }
}

export function getAllowedGodSlotTemplateIds(
  config: Wp14aGodListWorldConfig,
  slotId: number,
): string[] {
  const mapping = config.meta.derived?.generalIdToHeroTemplate ?? {};
  const allowed = new Set<string>();
  for (const row of config.godList.slot_generals) {
    if (row.slot_id !== slotId || row.general_id === undefined) continue;
    const templateId = mapping[String(row.general_id)];
    if (templateId) allowed.add(templateId);
  }
  return [...allowed].sort();
}

export function getGodSlotDisplayName(slot: Wp14aGodSlotTemplate): string {
  const rankName = slot.slot_rank >= 2 ? '进阶' : '初阶';
  return `神格·${slot.slot_type}号位·${rankName}`;
}

export function getGodElementLabel(element: Wp14aGodElementView): string {
  return element.label;
}

export function calcGodListTotalSlotLevels(
  config: Wp14aGodListConfig,
  slotLevels: Readonly<Record<string, number>>,
): number {
  let total = 0;
  for (const slot of config.slot_templates) {
    const maxLevel = getGodSlotMaxLevel(config, slot.id);
    const level = Math.max(0, Math.min(maxLevel, Math.floor(slotLevels[String(slot.id)] ?? 0)));
    total += level;
  }
  return total;
}

export function calcGodListMaxTotalSlotLevels(config: Wp14aGodListConfig): number {
  return config.slot_templates.reduce(
    (sum, slot) => sum + getGodSlotMaxLevel(config, slot.id),
    0,
  );
}

export function isGodAchievementClaimable(
  achievement: Pick<Wp14aGodChengjiu, 'id' | 'needlevel'>,
  claimedIds: readonly number[],
  totalSlotLevels: number,
): boolean {
  return !claimedIds.includes(achievement.id) && totalSlotLevels >= achievement.needlevel;
}

/**
 * 汇总真实生效于战力/战斗的神格修正：
 * - 已装备的神格槽按当前等级累计升级行效果；
 * - 已领取的神格成就永久生效；
 * - 未装备槽位不提供加成，禁止前端仅改颜色伪造升级。
 */
export function summarizeGodListBonuses(
  config: Wp14aGodListConfig,
  input: Wp14aGodListStateInput,
): Wp14aGodBonusSummary {
  const total = emptyEffectAccumulator();
  let totalSlotLevels = 0;
  let equippedCount = 0;
  const maxTotalSlotLevels = calcGodListMaxTotalSlotLevels(config);
  const claimed = new Set(input.claimedAchievementIds);

  for (const slot of config.slot_templates) {
    const maxLevel = getGodSlotMaxLevel(config, slot.id);
    const level = Math.max(0, Math.min(maxLevel, Math.floor(input.slotLevels[String(slot.id)] ?? 0)));
    totalSlotLevels += level;
    if (!input.equippedSlots[String(slot.id)]) continue;
    equippedCount += 1;
    if (level <= 0) continue;
    const accumulated = summarizeGodSlotLevelBonuses(config, slot.id, level);
    total.hp += accumulated.hp;
    total.atk += accumulated.atk;
    total.def += accumulated.def;
    total.dmgBonus += accumulated.dmgBonus;
    total.dmgReduction += accumulated.dmgReduction;
    total.critRateBonus += accumulated.critRateBonus;
    total.skillCodes.push(...accumulated.skillCodes);
  }

  let claimedAchievementCount = 0;
  for (const achievement of config.chengjius) {
    if (!claimed.has(achievement.id)) continue;
    if (totalSlotLevels < achievement.needlevel) continue;
    claimedAchievementCount += 1;
    addEffect(total, achievement.type, achievement.param);
  }

  return {
    hp: Math.max(0, Math.round(total.hp)),
    atk: Math.max(0, Math.round(total.atk)),
    def: Math.max(0, Math.round(total.def)),
    dmgBonus: Math.min(0.5, Math.max(0, Number(total.dmgBonus.toFixed(6)))),
    dmgReduction: Math.min(0.5, Math.max(0, Number(total.dmgReduction.toFixed(6)))),
    critRateBonus: Math.min(0.2, Math.max(0, Number(total.critRateBonus.toFixed(6)))),
    skillCodes: [...new Set(total.skillCodes)].sort(),
    totalSlotLevels,
    maxTotalSlotLevels,
    equippedCount,
    claimedAchievementCount,
  };
}

/** Wave 6A（T6A-4 闭环）：显式勾选「使用神格石补足」时，每 1 点缺失神格元素材料折算的神格石（铭石 stone）单价。 */
export const GOD_SLOT_STONE_PER_ELEMENT_UNIT = 10;

export function buildGodSlotView(
  config: Wp14aGodListWorldConfig,
  slot: Wp14aGodSlotTemplate,
  level: number,
  equippedHero: { heroId: string; templateId: string; name: string } | null,
): Wp14aGodSlotView {
  const maxLevel = getGodSlotMaxLevel(config.godList, slot.id);
  const capped = Math.max(0, Math.min(maxLevel, Math.floor(level)));
  const upgradeId = getGodSlotUpgradeIdAtLevel(config.godList, slot.id, capped);
  const cost = calcGodSlotUpgradeCost(config.godList, slot.id, capped);
  const materials = calcGodSlotUpgradeMaterials(config, slot.id, capped);
  const nextUpgrade =
    upgradeId !== null && cost
      ? {
          level: capped + 1,
          upgradeId,
          cost,
          effectSummary: getGodSlotUpgradeRows(config.godList, upgradeId).map((row) => ({
            type: row.type,
            param: row.param,
          })),
          materials,
          stoneUnitPrice: GOD_SLOT_STONE_PER_ELEMENT_UNIT,
        }
      : null;
  return {
    id: slot.id,
    name: getGodSlotDisplayName(slot),
    slotType: slot.slot_type,
    slotRank: slot.slot_rank,
    quality: slot.quality,
    sortId: slot.sort_id,
    maxLevel,
    level: capped,
    allowedTemplateIds: getAllowedGodSlotTemplateIds(config, slot.id),
    equippedHero,
    nextUpgrade,
  };
}

export function buildGodAchievementView(
  achievement: Wp14aGodChengjiu,
  claimedIds: readonly number[],
  totalSlotLevels: number,
): Wp14aGodAchievementView {
  const claimed = claimedIds.includes(achievement.id);
  return {
    id: achievement.id,
    group: achievement.group,
    index: achievement.index,
    needLevel: achievement.needlevel,
    type: achievement.type,
    param: achievement.param,
    claimed,
    claimable: !claimed && totalSlotLevels >= achievement.needlevel,
  };
}

export function buildGodElementView(el: Wp14aGodListConfig['element_templates'][number]): Wp14aGodElementView {
  return {
    id: el.id,
    elementType: el.element_type,
    elementRank: el.element_rank,
    quality: el.quality,
    label: `神性元素 ${el.element_type}-${el.element_rank}`,
  };
}

/* -------------------------------------------------------------------------- */
/* 世界 16 城 / 气运 / 资源点等级与产出                                        */
/* -------------------------------------------------------------------------- */

export const WP14A_WORLD_LUCK_CYCLE = 5 as const;

export function getWorldCityLuckId(cityId: number): number {
  return ((Math.max(1, Math.floor(cityId)) - 1) % WP14A_WORLD_LUCK_CYCLE) + 1;
}

export function findWorldCityLuck(
  config: Pick<Wp14aGodListWorldConfig, 'world'> | { city_lucks: Wp14aWorldCityLuck[] },
  luckId: number,
): Wp14aWorldCityLuck | null {
  const rows = 'world' in config ? config.world.city_lucks : config.city_lucks;
  return rows.find((row) => row.id === luckId) ?? null;
}

export function getActiveWorldCityLucks(
  world: { city_lucks: Wp14aWorldCityLuck[] },
): Wp14aWorldCityLuckView[] {
  return world.city_lucks
    .filter(
      (row): row is Wp14aWorldCityLuck & { id: number; name: string; desc: string } =>
        typeof row.id === 'number' &&
        typeof row.name === 'string' &&
        row.name.length > 0 &&
        typeof row.desc === 'string',
    )
    .map((row) => ({ id: row.id, name: row.name, desc: row.desc }))
    .sort((a, b) => a.id - b.id);
}

export function parseCityPortalIds(city: Pick<Wp14aWorldCityTemplate, 'resource_portals'>): number[] {
  const ids = city.resource_portals
    .split(',')
    .map((part) => Number.parseInt(part.trim(), 10))
    .filter((value) => Number.isInteger(value) && value > 0);
  return [...new Set(ids)].sort((a, b) => a - b);
}

export function findAssignedCityForPortal(
  world: { city_templates: Wp14aWorldCityTemplate[] },
  portalId: number,
): number | null {
  for (const city of world.city_templates) {
    if (parseCityPortalIds(city).includes(portalId)) return city.id;
  }
  return null;
}

export interface Wp14aCityPatrolReward {
  copper: number;
  spirit: number;
  luckId: number;
}

export function calcWorldCityPatrolReward(
  city: Pick<Wp14aWorldCityTemplate, 'level_limit'>,
  luckId: number,
): Wp14aCityPatrolReward {
  const baseCopper = 200 + city.level_limit * 10;
  const baseSpirit = 30 + Math.round(city.level_limit / 2);
  const copper = luckId === 1 ? Math.round(baseCopper * 1.1) : baseCopper;
  const spirit = luckId === 2 ? Math.round(baseSpirit * 1.15) : baseSpirit;
  return { copper, spirit, luckId };
}

export function rollWorldCityPatrolLuck(luckId: number, roll0to99: number): Reward | null {
  const roll = Math.max(0, Math.min(99, Math.floor(roll0to99)));
  if (roll >= 10) return null;
  if (luckId === 3) return { type: 'GOLD', amount: 2 };
  if (luckId === 4) return { type: 'SPIRIT', amount: 50 };
  return null;
}

export function calcWorldCityPlunderReward(
  city: Pick<Wp14aWorldCityTemplate, 'level_limit'>,
  luckId: number,
): { copper: number; breakPowerPct: number } {
  const base = 1500 + city.level_limit * 25;
  const breakPowerPct = luckId === 5 ? 50 : 0;
  return {
    copper: Math.round(base * (1 + breakPowerPct / 100)),
    breakPowerPct,
  };
}

export interface Wp14aWorldResourceNodeMapping {
  portal: Wp14aWorldResourcePortal;
  worldResource: Wp14aWorldResource;
  template: Wp14aResourceTemplate;
  resourceType: Wp14aResourceType;
  requiredLevel: number;
  assignedCityId: number | null;
  luckId: number | null;
}

export function calcWorldResourceRequiredLevel(worldResource: Pick<Wp14aWorldResource, 'level'>): number {
  return Math.max(1, Math.ceil(worldResource.level / 2));
}

export function resolveWorldResourceNode(
  config: Wp14aGodListWorldConfig,
  portalId: number,
): Wp14aWorldResourceNodeMapping | null {
  const portal = config.world.resource_portals.find((row) => row.id === portalId);
  if (!portal) return null;
  const worldResources = [...config.world.world_resources].sort((a, b) => a.id - b.id);
  const templates = config.world.resource_templates;
  if (worldResources.length === 0 || templates.length === 0 || config.world.resource_types.length === 0) {
    return null;
  }
  const worldResource = worldResources[(portal.id - 1) % worldResources.length]!;
  const template = templates[(portal.id - 1) % templates.length]!;
  const derivedTypeId = Math.max(1, Math.round(template.type / 2));
  const resourceType =
    config.world.resource_types.find((row) => row.id === derivedTypeId) ??
    config.world.resource_types[0]!;
  const assignedCityId = findAssignedCityForPortal(config.world, portalId);
  const luckId = assignedCityId === null ? null : getWorldCityLuckId(assignedCityId);
  return {
    portal,
    worldResource,
    template,
    resourceType,
    requiredLevel: calcWorldResourceRequiredLevel(worldResource),
    assignedCityId,
    luckId,
  };
}

export function calcResourceProduction(
  template: Pick<Wp14aResourceTemplate, 'type' | 'yield' | 'finish_time' | 'ratio'>,
  elapsedMs: number,
  luckId: number | null,
): Wp14aResourceProductionReport {
  const elapsed = Number.isFinite(elapsedMs) ? Math.max(0, Math.floor(elapsedMs)) : 0;
  const effectiveMs = Math.min(elapsed, RESOURCE_COLLECT_CAP_MS);
  const seconds = effectiveMs / 1000;
  const baseUnits = (template.yield * seconds) / Math.max(1, template.finish_time);
  const cycleRatio = Math.max(0.1, template.ratio / 10);
  const rawBefore =
    template.type === 6
      ? Math.floor(baseUnits * Math.max(1, template.ratio))
      : Math.floor(baseUnits * cycleRatio);
  const rewardType: 'COPPER' | 'SPIRIT' = template.type === 2 ? 'COPPER' : 'SPIRIT';
  if (rewardType === 'SPIRIT' && template.type === 4) {
    const multiplier = luckId === 2 ? 1.15 : 1;
    const rawUnits = Math.floor(rawBefore * multiplier);
    return {
      elapsedMs: elapsed,
      effectiveMs,
      rawUnitsBeforeModifier: rawBefore,
      rawUnits,
      multiplier,
      rewardType,
      rewardAmount: Math.ceil(rawUnits / 100),
      luckId,
    };
  }
  const multiplier =
    (rewardType === 'COPPER' && luckId === 1) ||
    (rewardType === 'SPIRIT' && luckId === 2)
      ? rewardType === 'COPPER'
        ? 1.1
        : 1.15
      : 1;
  const rawUnits = Math.floor(rawBefore * multiplier);
  const rewardAmount =
    template.type === 6
      ? rawUnits * 5
      : template.type === 4
        ? Math.ceil(rawUnits / 100)
        : rawUnits;
  return {
    elapsedMs: elapsed,
    effectiveMs,
    rawUnitsBeforeModifier: rawBefore,
    rawUnits,
    multiplier,
    rewardType,
    rewardAmount: Math.max(0, Math.floor(rewardAmount)),
    luckId,
  };
}

export function worldResourceReward(report: Wp14aResourceProductionReport): Reward | null {
  if (report.rewardAmount <= 0) return null;
  return { type: report.rewardType, amount: report.rewardAmount };
}

/* -------------------------------------------------------------------------- */
/* 押镖完整化：16 段 / NPC 品质与红商 / 收益 / 掠夺 / 排名奖励                 */
/* -------------------------------------------------------------------------- */

export const WP14A_CONVOY_TIER_NAMES = ['普通商队', '精良商队', '稀有商队', '史诗商队', '传说商队', '红商'] as const;
export const WP14A_CONVOY_QUALITY_RED = 6 as const;

export function getConvoyParams(config: Wp14aConvoyConfig, id = 1): Wp14aConvoyParams {
  return config.params.find((row) => row.id === id) ?? config.params[0]!;
}

export function getConvoySegmentDurationMs(params: Pick<Wp14aConvoyParams, 'start_protect'>): number {
  return Math.max(30_000, Math.floor((params.start_protect * 1000) / 10));
}

export function getConvoyTotalDurationMs(params: Pick<Wp14aConvoyParams, 'start_protect'>): number {
  return getConvoySegmentDurationMs(params) * WP14A_ROUTE_SEGMENT_COUNT;
}

/** 取玩家等级对应段位的 6 个 NPC（品质 1..6，6 为红商）。 */
export function getConvoyNpcBracket(
  config: Pick<Wp14aConvoyConfig, 'npcs'>,
  playerLevel: number,
): Wp14aConvoyNpc[] {
  const level = Math.max(1, Math.floor(playerLevel));
  let rows = config.npcs.filter((row) => level >= (row.level_min ?? 1) && level <= row.level_max);
  if (rows.length < 6) {
    rows = [...config.npcs].sort(
      (a, b) => (b.level_min ?? 1) - (a.level_min ?? 1) || (b.level_max ?? 0) - (a.level_max ?? 0),
    );
    const fallbackMin = rows[0]?.level_min ?? 1;
    rows = config.npcs.filter((row) => (row.level_min ?? 1) === fallbackMin);
  }
  const sorted = [...rows].sort((a, b) => (a.npc_level ?? 0) - (b.npc_level ?? 0));
  return sorted.slice(0, 6);
}

export function getConvoyNpcRowForQuality(
  config: Pick<Wp14aConvoyConfig, 'npcs'>,
  playerLevel: number,
  quality: number,
): Wp14aConvoyNpc {
  const bracket = getConvoyNpcBracket(config, playerLevel);
  const capped = Math.max(1, Math.min(6, Math.floor(quality)));
  return bracket[capped - 1] ?? bracket[0]!;
}

export function buildConvoyNpcView(
  config: Pick<Wp14aConvoyConfig, 'npcs'>,
  playerLevel: number,
  quality: number,
): Wp14aConvoyNpcView {
  const q = Math.max(1, Math.min(6, Math.floor(quality)));
  const row = getConvoyNpcRowForQuality(config, playerLevel, q);
  return {
    quality: q,
    tierName: WP14A_CONVOY_TIER_NAMES[q - 1] ?? `品质${q}`,
    npcId: row.id ?? null,
    npcLevel: row.npc_level ?? 0,
    name: WP14A_CONVOY_TIER_NAMES[q - 1] ?? `商队${q}`,
    nameCode: row.npc_name,
    modelName: row.model_name,
    idArmy: row.idarmy,
    runeAwardNum: row.rune_award_num,
    levelMin: row.level_min ?? 1,
    levelMax: row.level_max,
    isRed: q === WP14A_CONVOY_QUALITY_RED,
  };
}

export function getConvoyNpcBracketViews(
  config: Pick<Wp14aConvoyConfig, 'npcs'>,
  playerLevel: number,
): Wp14aConvoyNpcView[] {
  return [1, 2, 3, 4, 5, 6].map((quality) => buildConvoyNpcView(config, playerLevel, quality));
}

export function getConvoyIncomeAmount(
  config: Pick<Wp14aConvoyConfig, 'incomes'>,
  playerLevel: number,
  quality: number,
): number {
  const level = Math.max(1, Math.min(110, Math.floor(playerLevel)));
  const row =
    config.incomes.find((entry) => entry.level === level) ??
    [...config.incomes].sort((a, b) => b.level - a.level).find((entry) => entry.level <= level) ??
    config.incomes[0];
  if (!row) return 0;
  const key = `npc_${Math.max(1, Math.min(6, Math.floor(quality)))}` as
    | 'npc_1'
    | 'npc_2'
    | 'npc_3'
    | 'npc_4'
    | 'npc_5'
    | 'npc_6';
  return Math.max(0, Math.floor(row[key] ?? 0));
}

export function getConvoyStartCargo(
  config: Pick<Wp14aConvoyConfig, 'incomes' | 'params'>,
  playerLevel: number,
  quality: number,
): number {
  const params = getConvoyParams(config as Wp14aConvoyConfig);
  return Math.max(params.cargo_min, getConvoyIncomeAmount(config, playerLevel, quality));
}

function resolveChanceRow(
  rows: readonly Wp14aConvoyNpcChance[],
  currentIndex: number,
): Wp14aConvoyNpcChance | null {
  return rows.find((row) => (row.npcnow ?? 0) === currentIndex) ?? rows[currentIndex] ?? null;
}

/**
 * 普通刷新：按 convoy_npc_chances 的 npcnow 行掷出 0..4（映射品质 1..5）。
 * 红商（品质 6）只能通过 top_npc_buy_gold 购买，普通刷新不会产出。
 */
export function rollConvoyNpcQuality(
  config: Pick<Wp14aConvoyConfig, 'npc_chances'>,
  currentQuality: number,
  roll0to99: number,
): number {
  const current = Math.max(1, Math.min(6, Math.floor(currentQuality)));
  if (current >= 6) return 6;
  const currentIndex = Math.max(0, current - 1);
  const row = resolveChanceRow(config.npc_chances, currentIndex);
  if (!row) return current;
  const weights = [
    row.chance_0 ?? 0,
    row.chance_1 ?? 0,
    row.chance_2 ?? 0,
    row.chance_3 ?? 0,
    row.chance_4 ?? 0,
  ].map((value) => Math.max(0, Math.floor(value)));
  const total = weights.reduce((sum, value) => sum + value, 0);
  if (total <= 0) return current;
  const roll = Math.max(0, Math.min(99, Math.floor(roll0to99)));
  const scaled = (roll / 100) * total;
  let cursor = 0;
  for (let index = 0; index < weights.length; index += 1) {
    cursor += weights[index] ?? 0;
    if (scaled < cursor) return index + 1;
  }
  return 5;
}

export function calcConvoyRaidLoot(
  cargoCopper: number,
  lootPct: number,
  defenderLossPct: number,
): { lootCopper: number; burnCopper: number; remainingCargo: number } {
  const cargo = Math.max(0, Math.floor(cargoCopper));
  const loot = Math.min(cargo, Math.max(0, Math.floor((cargo * Math.max(0, lootPct)) / 100)));
  const burn = Math.min(
    cargo - loot,
    Math.max(0, Math.floor((cargo * Math.max(0, defenderLossPct)) / 100)),
  );
  return { lootCopper: loot, burnCopper: burn, remainingCargo: cargo - loot - burn };
}

export function resolveConvoyRouteSegment(
  startedAt: number | null,
  now: number,
  segmentDurationMs: number,
): number {
  if (startedAt === null || !Number.isFinite(startedAt) || !Number.isFinite(now)) return 0;
  if (!Number.isFinite(segmentDurationMs) || segmentDurationMs <= 0) return 0;
  const elapsed = Math.max(0, now - startedAt);
  return Math.min(WP14A_ROUTE_SEGMENT_COUNT, Math.floor(elapsed / segmentDurationMs));
}

export function isConvoyProtected(protectUntil: number | null, now: number): boolean {
  return protectUntil !== null && now < protectUntil;
}

export function mapConvoyAwardToReward(type: number | undefined, param1: number | undefined): Reward | null {
  if (type === undefined || type === 255 || !param1 || param1 <= 0) return null;
  const amount = Math.max(1, Math.floor(param1));
  switch (type) {
    case 51:
      return { type: 'GOLD', amount };
    case 50:
      return { type: 'COPPER', amount: amount * 1000 };
    case 49:
      return { type: 'SPIRIT', amount: amount * 100 };
    case 48:
      return { type: 'PLAYER_EXP', amount: amount * 100 };
    default:
      return null;
  }
}

export function getConvoyRankRewards(
  config: Pick<Wp14aConvoyConfig, 'rank_awards'>,
  rank: number,
): Reward[] {
  if (config.rank_awards.length === 0) return [];
  const sorted = [...config.rank_awards].sort((a, b) => a.rank - b.rank);
  const targetRank = Math.max(1, Math.floor(rank));
  const row: Wp14aConvoyRankAward =
    sorted.find((entry) => entry.rank === targetRank) ??
    [...sorted].reverse().find((entry) => entry.rank <= targetRank) ??
    sorted[0]!;
  const rewards = [
    mapConvoyAwardToReward(row.award1_type, row.award1_param1),
    mapConvoyAwardToReward(row.award2_type, row.award2_param1),
    mapConvoyAwardToReward(row.award3_type, row.award3_param1),
  ].filter((reward): reward is Reward => reward !== null);
  const merged = new Map<string, Reward>();
  for (const reward of rewards) {
    const key = reward.type;
    const existing = merged.get(key);
    merged.set(key, existing ? { ...existing, amount: existing.amount + reward.amount } : reward);
  }
  return [...merged.values()];
}

export function calcConvoyRankScore(input: {
  totalCargoEarned: number;
  totalRuns: number;
  combatPower: number;
}): number {
  return (
    Math.max(0, Math.floor(input.totalCargoEarned)) +
    Math.max(0, Math.floor(input.totalRuns)) * 1000 +
    Math.max(0, Math.floor(input.combatPower))
  );
}
