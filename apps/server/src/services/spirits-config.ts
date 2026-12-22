/**
 * Phase 9.5 WP3 — 灵兽原版配置加载与战斗快照组装（不依赖数据库/战斗上下文，避免循环依赖）。
 */
import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import {
  SpiritsParityDataSchema,
  type BattleSpiritBeastSnapshot,
  type BattleSpiritSkill,
  type CampaignSpiritBeastRow,
  type SkytowerSpiritBeastRow,
  type SpiritAscendCampaignRow,
  type SpiritBeastRow,
  type SpiritEnergyTemplateRow,
  type SpiritFruitSpecRow,
  type SpiritFruitTransformRow,
  type SpiritSkillRow,
  type SpiritSpecTypeRow,
  type SpiritsParityData,
} from '@js/shared';
import type { PlayerSpiritStateRow } from '../db/schema.js';

const cachedParity = new Map<string, Promise<SpiritsParityData>>();

function deepFreeze<T>(value: T): T {
  if (value !== null && typeof value === 'object' && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const child of Object.values(value as Record<string, unknown>)) deepFreeze(child);
  }
  return value;
}

export async function loadSpiritsParity(tablesDir: string): Promise<SpiritsParityData> {
  const file = path.join(tablesDir, 'spirits-parity.json');
  if (!existsSync(file)) {
    throw new Error(`灵兽配置表缺失：${file}（请先运行 scripts/extract/build-spirits-parity.py）`);
  }
  let pending = cachedParity.get(file);
  if (!pending) {
    pending = readFile(file, 'utf8').then((raw) =>
      deepFreeze(SpiritsParityDataSchema.parse(JSON.parse(raw) as unknown)),
    );
    cachedParity.set(file, pending);
  }
  return pending;
}

export interface SpiritIndex {
  beastById: ReadonlyMap<number, SpiritBeastRow>;
  evolutionByLevel: ReadonlyMap<number, SpiritsParityData['spirits'][number]>;
  skillById: ReadonlyMap<number, SpiritSkillRow>;
  energyByLevel: ReadonlyMap<number, SpiritEnergyTemplateRow>;
  expByLevel: ReadonlyMap<number, number>;
  specTypeById: ReadonlyMap<number, SpiritSpecTypeRow>;
  specParamById: ReadonlyMap<number, number>;
  specExpByLevel: ReadonlyMap<number, number>;
  fruitSpecsByFruit: ReadonlyMap<number, readonly SpiritFruitSpecRow[]>;
  fruitTransformsBySource: ReadonlyMap<number, readonly SpiritFruitTransformRow[]>;
  campaignsByCampaignId: ReadonlyMap<number, readonly CampaignSpiritBeastRow[]>;
  towerByFloor: ReadonlyMap<number, SkytowerSpiritBeastRow>;
  ascendByStage: ReadonlyMap<number, SpiritAscendCampaignRow>;
}

const indexCache = new WeakMap<SpiritsParityData, SpiritIndex>();

function groupBy<T, K>(items: readonly T[], keyOf: (item: T) => K): Map<K, T[]> {
  const map = new Map<K, T[]>();
  for (const item of items) {
    const key = keyOf(item);
    const list = map.get(key);
    if (list) list.push(item);
    else map.set(key, [item]);
  }
  return map;
}

export function getSpiritIndex(parity: SpiritsParityData): SpiritIndex {
  const cached = indexCache.get(parity);
  if (cached) return cached;

  const campaignsByCampaignId = groupBy(
    parity.campaignSpiritBeasts.filter((row) => row.campaignId != null),
    (row) => row.campaignId as number,
  );
  for (const rows of campaignsByCampaignId.values()) {
    rows.sort((a, b) => (a.troop ?? 0) - (b.troop ?? 0) || a.id - b.id);
  }
  const towerByFloor = new Map<number, SkytowerSpiritBeastRow>();
  for (const row of parity.skytowerSpiritBeasts) {
    if (!towerByFloor.has(row.floor)) towerByFloor.set(row.floor, row);
  }
  const index: SpiritIndex = {
    beastById: new Map(parity.spiritBeasts.map((row) => [row.id, row])),
    evolutionByLevel: new Map(parity.spirits.map((row) => [row.level, row])),
    skillById: new Map(parity.spiritSkills.map((row) => [row.id, row])),
    energyByLevel: new Map(parity.spiritSkillEnergyTemplates.map((row) => [row.level, row])),
    expByLevel: new Map(parity.expRequireSpirits.map((row) => [row.level, row.exp])),
    specTypeById: new Map(parity.spiritSpecTypes.map((row) => [row.id, row])),
    specParamById: new Map(parity.spiritSpecs.map((row) => [row.id, row.param])),
    specExpByLevel: new Map(parity.spiritSpecExps.map((row) => [row.level, row.exp])),
    fruitSpecsByFruit: groupBy(parity.spiritFruitSpecs, (row) => row.fruitType),
    fruitTransformsBySource: groupBy(parity.spiritFruitTransforms, (row) => row.source),
    campaignsByCampaignId,
    towerByFloor,
    ascendByStage: new Map(parity.spiritAscendCampaigns.map((row) => [row.id, row])),
  };
  indexCache.set(parity, index);
  return index;
}

/** 按技能升级等级（0..3，每级 +15% 系数）转换为纯数据战斗技能。 */
export function toBattleSpiritSkill(skill: SpiritSkillRow, upgradeLevel = 0): BattleSpiritSkill {
  const multiplier = 1 + 0.15 * Math.max(0, Math.min(3, Math.floor(upgradeLevel)));
  const scale = (value: number): number => Math.round(value * multiplier * 10000) / 10000;
  return {
    id: skill.id,
    skillId: skill.skillId,
    name: skill.name,
    description: skill.description,
    skillType: skill.skillType,
    quality: skill.quality,
    cost: skill.cost,
    target: skill.target,
    damageKind: skill.damageKind,
    flat: scale(skill.flat),
    perLevel: scale(skill.perLevel),
    attackRatio: scale(skill.attackRatio),
    buffType: skill.buffType ?? undefined,
    buffValue: skill.buffValue != null ? scale(skill.buffValue) : undefined,
    buffDuration: skill.buffDuration ?? undefined,
    buffChance: skill.buffChance ?? undefined,
    rageDelta: skill.rageDelta ?? undefined,
  };
}

function parseJson<T>(raw: string, fallback: T): T {
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function normalizeFiveNumbers(raw: string, fallback: readonly number[]): number[] {
  const parsed = parseJson<unknown>(raw, fallback);
  const out: number[] = [];
  for (let i = 0; i < 5; i += 1) {
    const value = Array.isArray(parsed) ? parsed[i] : undefined;
    out.push(typeof value === 'number' && Number.isFinite(value) ? Math.max(0, Math.floor(value)) : (fallback[i] ?? 1));
  }
  return out;
}

/** 玩家灵兽状态行 → 战斗灵兽快照；未装配任何技能时返回 undefined（不触发开场施法）。 */
export function buildPlayerSpiritBeastSnapshot(
  parity: SpiritsParityData,
  row: Pick<PlayerSpiritStateRow, 'beastId' | 'tier' | 'level' | 'energyLevelsJson' | 'equippedSkillsJson' | 'skillUpgradesJson'>,
): BattleSpiritBeastSnapshot | undefined {
  const index = getSpiritIndex(parity);
  const beast = index.beastById.get(row.beastId) ?? index.beastById.get(1);
  if (!beast) return undefined;

  const rawEquipped = parseJson<unknown>(row.equippedSkillsJson, []);
  const upgrades = parseJson<Record<string, number>>(row.skillUpgradesJson, {});
  const skills: BattleSpiritSkill[] = [];
  if (Array.isArray(rawEquipped)) {
    for (const rawId of rawEquipped.slice(0, 5)) {
      if (typeof rawId !== 'number' || !Number.isFinite(rawId)) continue;
      const skill = index.skillById.get(rawId);
      if (!skill) continue;
      skills.push(toBattleSpiritSkill(skill, upgrades[String(rawId)] ?? 0));
    }
  }
  if (skills.length === 0) return undefined;

  const energyLevels = normalizeFiveNumbers(row.energyLevelsJson, [1, 1, 1, 1, 1]).map((level) =>
    Math.min(10, Math.max(1, level)),
  );
  const maxEnergyCost = energyLevels.reduce(
    (sum, level) => sum + (index.energyByLevel.get(level)?.cost ?? 11),
    0,
  );
  return {
    id: `spirit:player:${beast.id}`,
    name: beast.name,
    modelName: beast.modelName,
    beastId: beast.id,
    tier: Math.min(10, Math.max(1, row.tier)),
    level: Math.min(100, Math.max(1, row.level)),
    maxEnergyCost,
    skills: skills.slice(0, 5),
  };
}

/** 敌方灵兽行（战役或八卦塔）→ 战斗快照。 */
export function buildEnemySpiritBeastFromRow(
  parity: SpiritsParityData,
  row: Pick<CampaignSpiritBeastRow, 'id' | 'beastId' | 'level' | 'skills'> | Pick<SkytowerSpiritBeastRow, 'id' | 'beastId' | 'level' | 'skills'>,
  options: { idPrefix?: string; levelOverride?: number; includeAllSlots?: boolean } = {},
): BattleSpiritBeastSnapshot | undefined {
  const index = getSpiritIndex(parity);
  const beast = index.beastById.get(row.beastId) ?? index.beastById.get(1);
  if (!beast) return undefined;
  const skills: BattleSpiritSkill[] = [];
  for (const skillId of row.skills) {
    const skill = index.skillById.get(skillId);
    if (skill) skills.push(toBattleSpiritSkill(skill, 0));
  }
  if (skills.length === 0) return undefined;
  return {
    id: `spirit:${options.idPrefix ?? 'enemy'}:${row.id}`,
    name: beast.name,
    modelName: beast.modelName,
    beastId: beast.id,
    tier: beast.id,
    level: Math.min(100, Math.max(1, options.levelOverride ?? row.level)),
    skills: skills.slice(0, 5),
  };
}

/** 按原版战役 ID 查找敌方灵兽（campaign_spirit_beasts）。 */
export function buildEnemySpiritBeastForCampaign(
  parity: SpiritsParityData,
  campaignId: number,
  troop?: number,
 ): BattleSpiritBeastSnapshot | undefined {
  const rows = getSpiritIndex(parity).campaignsByCampaignId.get(campaignId);
  if (!rows || rows.length === 0) return undefined;
  const row = (troop != null ? rows.find((item) => item.troop === troop) : undefined) ?? rows[0]!;
  return buildEnemySpiritBeastFromRow(parity, row, { idPrefix: 'campaign' });
}

/** 按八卦塔层数查找敌方灵兽（skytower_spirit_beasts）。 */
export function buildEnemySpiritBeastForTowerFloor(
  parity: SpiritsParityData,
  floor: number,
): BattleSpiritBeastSnapshot | undefined {
  const row = getSpiritIndex(parity).towerByFloor.get(floor);
  return row ? buildEnemySpiritBeastFromRow(parity, row, { idPrefix: 'tower' }) : undefined;
}

/** 龙仙界飞升关卡的敌方灵兽（按 spirit_ascend_campaigns.idcampaign 关联到战役灵兽）。 */
export function buildEnemySpiritBeastForAscendStage(
  parity: SpiritsParityData,
  stage: number,
): { beast: BattleSpiritBeastSnapshot | undefined; row: SpiritAscendCampaignRow | undefined } {
  const row = getSpiritIndex(parity).ascendByStage.get(stage);
  if (!row) return { beast: undefined, row: undefined };
  return { beast: buildEnemySpiritBeastForCampaign(parity, row.campaignId, 1), row };
}
