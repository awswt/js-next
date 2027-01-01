/**
 * Phase 9.5 WP3 — 灵兽系统权威服务（服务端事务内执行）。
 *
 * 覆盖原版 25 张灵兽相关表：培养升阶（exp_require_spirits / spirits / spirit_trainings /
 * spirit_beast_awards）、5 槽技能装配与灵格（spirit_skills / spirit_skill_energy_templates）、
 * 龙珠上供与转化（spirit_fruit_*）、8 大特技（spirit_spec_*）、技能购买 / 精魄升级、
 * 龙仙界飞升副本与俸禄（spirit_ascend_*）、敌方灵兽映射（campaign_spirit_beasts / skytower_spirit_beasts）。
 */
import { randomUUID } from 'node:crypto';
import {
  SpiritAscendChallengeResponseSchema,
  SpiritAscendSalaryResponseSchema,
  SpiritFruitOfferResponseSchema,
  SpiritMutationResponseSchema,
  SpiritStateResponseSchema,
  SpiritTrainResponseSchema,
  calcSpiritSkillBuyCost,
  createSeededRng,
  simulateBattle,
  type BattleSpiritBeastSnapshot,
  type Reward,
  type SpiritAscendChallengeResponse,
  type SpiritAscendSalaryResponse,
  type SpiritFruitOfferResponse,
  type SpiritMutationResponse,
  type SpiritStateResponse,
  type SpiritTrainResponse,
  type SpiritsParityData,
} from '@js/shared';
import type { LoadedTables } from '../config/table-loader.js';
import type { Repositories } from '../db/repositories.js';
import type { PlayerSpiritStateRow, PlayerRow } from '../db/schema.js';
import { buildSpiritAscendEnemyUnits } from './spirits-ascend-enemies.js';
import { parseTechSpiritRow } from '../domain/player-modifiers.js';
import { appError } from '../lib/errors.js';
import { loadPlayerBattleContext } from './battle-context.js';
import { applyRewards } from './rewards.js';
import { addPlayerReputation } from './player-reputation.js';
import { settlePlayerState } from './player-state.js';
import {
  computeSpiritSpecStates,
  deriveSpecLevel,
  parseSpiritSpecsJson,
} from './spirit-specs.js';
import {
  buildEnemySpiritBeastForAscendStage,
  getSpiritIndex,
  loadSpiritsParity,
} from './spirits-config.js';

export { deriveSpecLevel } from './spirit-specs.js';

const DEFAULT_ENERGY_LEVELS = '[1,1,1,1,1]';
const DEFAULT_EQUIPPED = '[2,3,null,null,null]';
const DEFAULT_OWNED = '[1,2,3]';
const DEFAULT_FRUIT_INVENTORY = '[5,3,2,1,1]';
const DEFAULT_TREASURES = '{"75":5,"76":2,"77":1}';

// ref: js-origin/extracted/tables/device/spirit_skill_upgrade_treasures.json (75/76/77 三阶精魄)
//      + spirit_ascend_salarys.json (74 龙灵)；JSON 已 ZigZag 解码，代码不得再按旧的双倍编码取值。
export const TREASURE_NAMES: Readonly<Record<number, string>> = Object.freeze({
  74: '龙灵',
  75: '蓝精魄',
  76: '紫精魄',
  77: '橙精魄',
});

/** 旧存档（ZigZag 二次编码时代）宝藏键 → 解码后真值键。 */
const LEGACY_TREASURE_KEY_MAP: Readonly<Record<string, string>> = Object.freeze({
  '148': '74',
  '150': '75',
  '152': '76',
  '154': '77',
});

function todayKey(now: number): string {
  return new Date(now).toISOString().slice(0, 10);
}

function parseJson<T>(raw: string, fallback: T): T {
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function parseFiveInts(raw: string, fallback: readonly number[], min: number, max: number): number[] {
  const parsed = parseJson<unknown>(raw, fallback);
  const out: number[] = [];
  for (let i = 0; i < 5; i += 1) {
    const value = Array.isArray(parsed) ? parsed[i] : undefined;
    const numeric = typeof value === 'number' && Number.isFinite(value) ? Math.floor(value) : (fallback[i] ?? min);
    out.push(Math.min(max, Math.max(min, numeric)));
  }
  return out;
}

function parseEquipped(raw: string): Array<number | null> {
  const parsed = parseJson<unknown>(raw, []);
  const out: Array<number | null> = [];
  for (let i = 0; i < 5; i += 1) {
    const value = Array.isArray(parsed) ? parsed[i] : null;
    out.push(typeof value === 'number' && Number.isInteger(value) && value > 0 ? value : null);
  }
  return out;
}

function parseOwned(raw: string): number[] {
  const parsed = parseJson<unknown>(raw, []);
  if (!Array.isArray(parsed)) return [];
  const seen = new Set<number>();
  for (const value of parsed) {
    if (typeof value === 'number' && Number.isInteger(value) && value > 0) seen.add(value);
  }
  return [...seen].sort((a, b) => a - b);
}

interface ParsedSpiritState {
  energyLevels: number[];
  equipped: Array<number | null>;
  owned: number[];
  specs: Record<string, { exp: number }>;
  fruitInventory: number[];
  treasures: Record<string, number>;
  skillUpgrades: Record<string, number>;
}

function parseStateRow(row: PlayerSpiritStateRow): ParsedSpiritState {
  const specs = parseSpiritSpecsJson(row.specsJson);
  const rawFruit = parseJson<unknown>(row.fruitInventoryJson, [5, 3, 2, 1, 1]);
  const fruitInventory: number[] = [];
  for (let i = 0; i < 5; i += 1) {
    const value = Array.isArray(rawFruit) ? rawFruit[i] : undefined;
    fruitInventory.push(typeof value === 'number' && Number.isFinite(value) ? Math.max(0, Math.floor(value)) : 0);
  }
  const rawTreasures = parseJson<Record<string, number>>(row.treasuresJson, {});
  const treasures: Record<string, number> = {};
  for (const [rawKey, value] of Object.entries(rawTreasures)) {
    if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) continue;
    const key = LEGACY_TREASURE_KEY_MAP[rawKey] ?? rawKey;
    treasures[key] = (treasures[key] ?? 0) + Math.floor(value);
  }
  const rawUpgrades = parseJson<Record<string, number>>(row.skillUpgradesJson, {});
  const skillUpgrades: Record<string, number> = {};
  for (const [key, value] of Object.entries(rawUpgrades)) {
    if (typeof value === 'number' && Number.isFinite(value) && value > 0) {
      skillUpgrades[key] = Math.min(3, Math.floor(value));
    }
  }
  return {
    energyLevels: parseFiveInts(row.energyLevelsJson, [1, 1, 1, 1, 1], 1, 10),
    equipped: parseEquipped(row.equippedSkillsJson),
    owned: parseOwned(row.ownedSkillsJson),
    specs,
    fruitInventory,
    treasures,
    skillUpgrades,
  };
}

async function ensureSpiritState(
  repos: Repositories,
  playerId: string,
  now: number,
): Promise<PlayerSpiritStateRow> {
  await repos.players.findByIdForUpdate(playerId);
  const existing = await repos.spiritStates.findByPlayerId(playerId);
  if (existing) return existing;
  await repos.spiritStates.insert({
    playerId,
    beastId: 1,
    tier: 1,
    level: 1,
    exp: 0,
    energyLevelsJson: DEFAULT_ENERGY_LEVELS,
    equippedSkillsJson: DEFAULT_EQUIPPED,
    ownedSkillsJson: DEFAULT_OWNED,
    specsJson: '{}',
    fruitTrainingCount: 0,
    goldTrainingCount: 0,
    ascendStage: 0,
    spiritFruit: 30,
    goldFruit: 0,
    dragonSoul: 2000,
    fruitInventoryJson: DEFAULT_FRUIT_INVENTORY,
    treasuresJson: DEFAULT_TREASURES,
    skillUpgradesJson: '{}',
    ascendSalaryDate: null,
    updatedAt: now,
  });
  const created = await repos.spiritStates.findByPlayerId(playerId);
  if (!created) throw appError('INTERNAL_ERROR', '灵兽状态初始化失败');
  return created;
}

function assertPlayerExists(player: PlayerRow | null): PlayerRow {
  if (!player) throw appError('NOT_FOUND', '玩家不存在');
  return player;
}

function energyCapOf(parity: SpiritsParityData, level: number): number {
  const template = getSpiritIndex(parity).energyByLevel.get(level);
  return template?.cost ?? 11;
}

/** 组装 GET /spirits/state 的完整响应（供所有写接口复用返回最新状态）。 */
export function buildSpiritStateResponse(
  parity: SpiritsParityData,
  row: PlayerSpiritStateRow,
  now: number,
  totalPower: number,
): SpiritStateResponse {
  const index = getSpiritIndex(parity);
  const state = parseStateRow(row);
  const activeBeast = index.beastById.get(row.beastId) ?? index.beastById.get(1)!;
  const equippedSet = new Map<number, number>();
  state.equipped.forEach((skillId, slot) => {
    if (skillId != null) equippedSet.set(skillId, slot);
  });
  const ownedSet = new Set(state.owned);
  const expToNext = row.level >= 100 ? 0 : (index.expByLevel.get(row.level) ?? 0);
  const energyCaps = state.energyLevels.map((level) => energyCapOf(parity, level));
  const today = todayKey(now);

  const beasts = parity.spiritBeasts.map((beast) => {
    const evolution = index.evolutionByLevel.get(beast.id);
    const grantedSkillId = evolution?.skillId ?? null;
    const grantedSkill = grantedSkillId != null ? index.skillById.get(grantedSkillId) : null;
    return {
      id: beast.id,
      name: beast.name,
      modelName: beast.modelName,
      icon: beast.icon,
      unlocked: beast.id <= row.tier,
      active: beast.id === row.beastId,
      requiredTier: beast.id,
      bonusValue: evolution?.value ?? 0,
      grantedSkillId: grantedSkillId ?? null,
      grantedSkillName: grantedSkill?.name ?? null,
    };
  });

  const skillCatalog = parity.spiritSkills.map((skill) => ({
    id: skill.id,
    skillId: skill.skillId,
    name: skill.name,
    description: skill.description,
    skillType: skill.skillType,
    skillTypeName: skill.skillTypeName,
    quality: skill.quality,
    cost: skill.cost,
    comprehendLevel: skill.comprehendLevel,
    buyable: skill.buyable,
    price: skill.price ?? null,
    spiritFruit: skill.spiritFruit,
    needTreasureLevel: skill.needTreasureLevel ?? null,
    target: skill.target,
    damageKind: skill.damageKind,
    flat: skill.flat,
    perLevel: skill.perLevel,
    attackRatio: skill.attackRatio,
    buffType: skill.buffType ?? null,
    buffValue: skill.buffValue ?? null,
    buffDuration: skill.buffDuration ?? null,
    rageDelta: skill.rageDelta ?? null,
    owned: ownedSet.has(skill.id),
    equippedSlot: equippedSet.get(skill.id) ?? null,
    upgradeLevel: state.skillUpgrades[String(skill.id)] ?? 0,
  }));

  const ascendStages = parity.spiritAscendCampaigns.map((stage) => {
    const { beast } = buildEnemySpiritBeastForAscendStage(parity, stage.id);
    const salaryRows = parity.spiritAscendSalarys.filter((salary) => salary.campaignId === stage.id);
    const salaryText =
      salaryRows.length > 0
        ? salaryRows.map((salary) => `${TREASURE_NAMES[salary.treasureType] ?? `道具${salary.treasureType}`}×${salary.param1}`).join('、')
        : '龙灵×100、蓝精魄×10';
    return {
      stage: stage.id,
      campaignId: stage.campaignId,
      skillId: stage.skillId ?? null,
      chance: stage.chance ?? null,
      cleared: row.ascendStage >= stage.id,
      unlocked: stage.id <= row.ascendStage + 1,
      enemyBeastName: beast?.name ?? '龙仙界守卫',
      enemyBeastLevel: beast?.level ?? 60,
      salaryText,
    };
  });

  const fruitTransforms = parity.spiritFruitTransforms
    .filter((transform) => transform.source !== transform.target)
    .map((transform) => ({
      id: transform.id,
      source: transform.source,
      target: transform.target,
      sourceName: parity.spiritFruitTypes.find((item) => item.id === transform.source)?.name ?? `龙珠${transform.source}`,
      targetName: parity.spiritFruitTypes.find((item) => item.id === transform.target)?.name ?? `龙珠${transform.target}`,
      sourceCost: transform.ratio != null ? Math.max(1, Math.ceil(transform.ratio / 1000)) : 5,
    }));

  const response = {
    activeBeastId: row.beastId,
    beastId: row.beastId,
    tier: row.tier,
    tierName: activeBeast.name,
    level: row.level,
    exp: row.exp,
    expToNext,
    spiritFruit: row.spiritFruit,
    goldFruit: row.goldFruit,
    dragonSoul: row.dragonSoul,
    energyLevels: state.energyLevels,
    energyCaps,
    equippedSkillIds: state.equipped,
    ownedSkillIds: state.owned,
    fruitInventory: state.fruitInventory,
    treasures: [75, 76, 77].map((treasureType) => ({
      treasureType,
      count: state.treasures[String(treasureType)] ?? 0,
      name: TREASURE_NAMES[treasureType] ?? `道具${treasureType}`,
    })),
    ascendStage: row.ascendStage,
    ascendSalaryClaimedToday: row.ascendSalaryDate === today,
    todayKey: today,
    specs: computeSpiritSpecStates(parity, state.specs, row.level),
    beasts,
    energyTemplates: parity.spiritSkillEnergyTemplates.map((template) => ({
      level: template.level,
      needDragonSoul: template.needDragonSoul,
      cost: template.cost,
      requireLevel: template.requireLevel ?? null,
    })),
    fruitTypes: parity.spiritFruitTypes.map((fruit) => ({
      id: fruit.id,
      name: fruit.name,
      count: state.fruitInventory[fruit.id - 1] ?? 0,
    })),
    fruitTransforms,
    skillCatalog,
    ascendStages,
    totalPower,
  };
  return SpiritStateResponseSchema.parse(response);
}

async function buildSettledSpiritStateResponse(
  repos: Repositories,
  tables: LoadedTables,
  parity: SpiritsParityData,
  playerId: string,
  row: PlayerSpiritStateRow,
  now: number,
): Promise<SpiritStateResponse> {
  const playerState = await settlePlayerState(repos, tables, playerId, now);
  return buildSpiritStateResponse(parity, row, now, playerState.player.combatPower);
}

export async function getSpiritStateResponse(
  repos: Repositories,
  tables: LoadedTables,
  playerId: string,
  now: number,
): Promise<SpiritStateResponse> {
  const parity = await loadSpiritsParity(tables.dir);
  const row = await ensureSpiritState(repos, playerId, now);
  return buildSettledSpiritStateResponse(repos, tables, parity, playerId, row, now);
}

async function mutateState(
  repos: Repositories,
  tables: LoadedTables,
  playerId: string,
  now: number,
  patch: Partial<Omit<PlayerSpiritStateRow, 'playerId'>>,
): Promise<{ parity: SpiritsParityData; row: PlayerSpiritStateRow }> {
  const parity = await loadSpiritsParity(tables.dir);
  await ensureSpiritState(repos, playerId, now);
  await repos.spiritStates.update(playerId, { ...patch, updatedAt: now });
  const updated = await repos.spiritStates.findByPlayerId(playerId);
  if (!updated) throw appError('INTERNAL_ERROR', '灵兽状态更新失败');
  return { parity, row: updated };
}

/* -------------------------------------------------------------------------- */
/* 灵兽切换 / 培养                                                             */
/* -------------------------------------------------------------------------- */

export async function deploySpiritBeast(
  repos: Repositories,
  tables: LoadedTables,
  playerId: string,
  beastId: number,
  now: number,
): Promise<SpiritMutationResponse> {
  const parity = await loadSpiritsParity(tables.dir);
  const current = await ensureSpiritState(repos, playerId, now);
  if (beastId > current.tier) {
    throw appError('PREREQUISITE_NOT_MET', '该灵兽尚未解锁，请先培养升阶', { requiredTier: beastId, currentTier: current.tier });
  }
  const beast = getSpiritIndex(parity).beastById.get(beastId);
  if (!beast) throw appError('NOT_FOUND', '灵兽不存在');
  const { row } = await mutateState(repos, tables, playerId, now, { beastId });
  return SpiritMutationResponseSchema.parse({
    state: await buildSettledSpiritStateResponse(repos, tables, parity, playerId, row, now),
    message: `出战灵兽已切换为 ${beast.name}`,
  });
}

/**
 * R3-C：灵兽升阶声望奖励真实入库（WP9 声望钱包）。
 * 修复前 trainSpirit 只把 REPUTATION 放进前端展示数组，从不落库。
 */
async function creditReputation(
  repos: Repositories,
  playerId: string,
  amount: number,
  now: number,
): Promise<number> {
  return addPlayerReputation(repos, playerId, amount, now);
}

export async function trainSpirit(
  repos: Repositories,
  tables: LoadedTables,
  playerId: string,
  input: { mode: 'NORMAL' | 'GOLD'; count: number },
  now: number,
  seed: number,
): Promise<SpiritTrainResponse> {
  const player = assertPlayerExists(await repos.players.findByIdForUpdate(playerId));
  const parity = await loadSpiritsParity(tables.dir);
  const enchantStoneItemId = 'item_mat_enhance_stone';
  const index = getSpiritIndex(parity);
  const current = await ensureSpiritState(repos, playerId, now);
  const count = Math.max(1, Math.floor(input.count));
  let spiritFruit = current.spiritFruit;
  let gold = player.gold;
  let fruitTrainingCount = current.fruitTrainingCount;
  let goldTrainingCount = current.goldTrainingCount;
  // ref: js-origin/extracted/tables/device/spirit_trainings.json — type=1 仙果培养(900-1100) / type=2 金币培养(5000)
  const training =
    input.mode === 'GOLD'
      ? (parity.spiritTrainings.find((row) => row.type === 2) ?? parity.spiritTrainings[0]!)
      : (parity.spiritTrainings.find((row) => row.type === 1) ?? parity.spiritTrainings[0]!);

  if (input.mode === 'NORMAL') {
    if (spiritFruit < count) {
      throw appError('INSUFFICIENT_RESOURCES', `仙果不足（需要 ${count}，当前 ${spiritFruit}）`, {
        resource: 'spiritFruit',
        required: count,
        available: spiritFruit,
      });
    }
    spiritFruit -= count;
    fruitTrainingCount += count;
  } else {
    // 原版金币培养价格：SpiritUI.cs:487-488 用 buy_template(type=6) 按 gold_training_count+1 查表
    // （已解码 device/buy_templates.json type=6 共 4 行：1..1=25g、2..5=50g、6..20=75g、21..50=200g），
    // 当前业务阶段保持基线 10×count 经济模型不变，不擅改既有定价。
    const goldCost = 10 * count;
    if (gold < goldCost) {
      throw appError('INSUFFICIENT_RESOURCES', `金币不足（需要 ${goldCost}，当前 ${gold}）`, {
        resource: 'gold',
        required: goldCost,
        available: gold,
      });
    }
    gold -= goldCost;
    goldTrainingCount += count;
  }

  const rng = createSeededRng(seed >>> 0);
  let gainedExp = 0;
  let doubleTriggered = false;
  let criticalTriggered = false;
  for (let i = 0; i < count; i += 1) {
    let attemptExp = Math.floor(rng.range(training.expMin, training.expMax + 1));
    if (rng.chance(0.15)) {
      doubleTriggered = true;
      attemptExp = Math.floor((attemptExp * Math.max(100, training.doubleRatio)) / 100);
    }
    if (training.criticalRatio > 0 && rng.chance(Math.min(1, training.criticalRatio / 1000))) {
      criticalTriggered = true;
      attemptExp = Math.floor(attemptExp * 2);
    }
    if (training.bigCriticalRatio > 0 && rng.chance(Math.min(1, training.bigCriticalRatio / 100))) {
      criticalTriggered = true;
      attemptExp = Math.floor(attemptExp * 3);
    }
    gainedExp += Math.max(1, attemptExp);
  }

  let level = current.level;
  let exp = current.exp + gainedExp;
  let tier = current.tier;
  let levelsGained = 0;
  let tierUp = false;
  const owned = new Set(parseOwned(current.ownedSkillsJson));
  const learnedSkillIds: number[] = [];
  const awards: Array<{ type: string; amount: number; itemId?: string }> = [];
  const rewardList: Reward[] = [];
  let bonusSpiritFruit = 0;

  for (let guard = 0; guard < 200; guard += 1) {
    const need = index.expByLevel.get(level) ?? 0;
    if (need <= 0 || exp < need) break;
    if (level < 100) {
      exp -= need;
      level += 1;
      levelsGained += 1;
      continue;
    }
    if (tier >= 10) {
      exp = Math.min(exp, need);
      break;
    }
    // 满级自动升阶进化
    exp = 0;
    tier += 1;
    level = 1;
    tierUp = true;
    const evolution = index.evolutionByLevel.get(tier);
    const grantedSkillId = evolution?.skillId ?? null;
    if (grantedSkillId != null && !owned.has(grantedSkillId)) {
      owned.add(grantedSkillId);
      learnedSkillIds.push(grantedSkillId);
    }
    const award = parity.spiritBeastAwards.find((item) => item.rank === tier);
    if (award) {
      if (award.money > 0) {
        awards.push({ type: 'COPPER', amount: award.money });
        rewardList.push({ type: 'COPPER', amount: award.money });
      }
      if (award.reputation > 0) {
        awards.push({ type: 'REPUTATION', amount: award.reputation });
        await creditReputation(repos, playerId, award.reputation, now);
      }
      if (award.enchantStone > 0) {
        awards.push({ type: 'ENCHANT_STONE', amount: award.enchantStone });
        // WP10 强化消耗背包强化石，灵兽升阶产出一并落入同一背包道具。
        rewardList.push({ type: 'ITEM', itemId: enchantStoneItemId, amount: award.enchantStone });
      }
      if (award.blackFruit > 0) {
        awards.push({ type: 'BLACK_FRUIT', amount: award.blackFruit });
        bonusSpiritFruit += award.blackFruit;
      }
    }
    break;
  }

  const patch: Partial<Omit<PlayerSpiritStateRow, 'playerId'>> = {
    tier,
    level,
    exp,
    spiritFruit: spiritFruit + bonusSpiritFruit,
    fruitTrainingCount,
    goldTrainingCount,
    ownedSkillsJson: JSON.stringify([...owned].sort((a, b) => a - b)),
  };
  if (gold !== player.gold) {
    await repos.players.update(playerId, { gold, updatedAt: now });
  }
  if (rewardList.length > 0) {
    await applyRewards(repos, tables, playerId, rewardList, now);
  }
  const { row } = await mutateState(repos, tables, playerId, now, patch);

  return SpiritTrainResponseSchema.parse({
    state: await buildSettledSpiritStateResponse(repos, tables, parity, playerId, row, now),
    message: tierUp
      ? `灵兽突破至 ${row.tier} 阶！`
      : `灵兽培养完成，获得 ${gainedExp} 经验`,
    gainedExp,
    doubleTriggered,
    criticalTriggered,
    levelsGained,
    tierUp,
    learnedSkillIds,
    awards,
  });
}

/* -------------------------------------------------------------------------- */
/* 5 槽技能装配 / 灵格升级                                                      */
/* -------------------------------------------------------------------------- */

export async function equipSpiritSkills(
  repos: Repositories,
  tables: LoadedTables,
  playerId: string,
  slots: ReadonlyArray<number | null>,
  now: number,
): Promise<SpiritMutationResponse> {
  const parity = await loadSpiritsParity(tables.dir);
  const index = getSpiritIndex(parity);
  const current = await ensureSpiritState(repos, playerId, now);
  const state = parseStateRow(current);
  const normalized: Array<number | null> = [];
  for (let i = 0; i < 5; i += 1) {
    const value = slots[i];
    normalized.push(typeof value === 'number' && value > 0 ? value : null);
  }
  const seen = new Set<number>();
  for (let slot = 0; slot < 5; slot += 1) {
    const skillId = normalized[slot];
    if (skillId == null) continue;
    if (seen.has(skillId)) throw appError('VALIDATION_ERROR', '同一技能不能装配到多个槽位');
    seen.add(skillId);
    if (!state.owned.includes(skillId)) {
      throw appError('PREREQUISITE_NOT_MET', `尚未拥有技能 #${skillId}`, { skillId });
    }
    const skill = index.skillById.get(skillId);
    if (!skill) throw appError('NOT_FOUND', `灵兽技能不存在：${skillId}`);
    const cap = energyCapOf(parity, state.energyLevels[slot]!);
    if (skill.cost > cap) {
      throw appError(
        'PREREQUISITE_NOT_MET',
        `第 ${slot + 1} 槽灵格不足：「${skill.name}」需要 ${skill.cost} 灵格，当前上限 ${cap}`,
        { slot: slot + 1, required: skill.cost, available: cap },
      );
    }
  }
  const { row } = await mutateState(repos, tables, playerId, now, {
    equippedSkillsJson: JSON.stringify(normalized),
  });
  const names = normalized
    .map((id, slot) => (id != null ? `${slot + 1}槽·${index.skillById.get(id)?.name ?? id}` : null))
    .filter((text): text is string => text !== null);
  return SpiritMutationResponseSchema.parse({
    state: await buildSettledSpiritStateResponse(repos, tables, parity, playerId, row, now),
    message: names.length > 0 ? `已装配灵兽技能：${names.join('、')}` : '已清空灵兽技能槽',
  });
}

export async function upgradeSpiritEnergy(
  repos: Repositories,
  tables: LoadedTables,
  playerId: string,
  slot: number,
  now: number,
): Promise<SpiritMutationResponse> {
  const parity = await loadSpiritsParity(tables.dir);
  const index = getSpiritIndex(parity);
  const current = await ensureSpiritState(repos, playerId, now);
  const state = parseStateRow(current);
  const slotIndex = slot - 1;
  const level = state.energyLevels[slotIndex]!;
  if (level >= 10) throw appError('PREREQUISITE_NOT_MET', `第 ${slot} 槽灵格已达 10 级上限`);
  const next = index.energyByLevel.get(level + 1);
  if (!next) throw appError('INTERNAL_ERROR', '灵格配置缺失');
  if (current.dragonSoul < next.needDragonSoul) {
    throw appError(
      'INSUFFICIENT_RESOURCES',
      `龙灵不足（需要 ${next.needDragonSoul}，当前 ${current.dragonSoul}）`,
      { resource: 'dragonSoul', required: next.needDragonSoul, available: current.dragonSoul },
    );
  }
  if (next.requireLevel != null && current.level < next.requireLevel) {
    throw appError('PREREQUISITE_NOT_MET', `灵兽等级需达到 ${next.requireLevel} 级才能升级该槽灵格`, {
      requiredLevel: next.requireLevel,
      currentLevel: current.level,
    });
  }
  const energyLevels = [...state.energyLevels];
  energyLevels[slotIndex] = level + 1;
  const { row } = await mutateState(repos, tables, playerId, now, {
    energyLevelsJson: JSON.stringify(energyLevels),
    dragonSoul: current.dragonSoul - next.needDragonSoul,
  });
  return SpiritMutationResponseSchema.parse({
    state: await buildSettledSpiritStateResponse(repos, tables, parity, playerId, row, now),
    message: `第 ${slot} 槽灵格升至 ${level + 1} 级（单槽消耗上限 ${next.cost}）`,
  });
}

/* -------------------------------------------------------------------------- */
/* 龙珠上供 / 转化                                                              */
/* -------------------------------------------------------------------------- */

export async function offerSpiritFruit(
  repos: Repositories,
  tables: LoadedTables,
  playerId: string,
  input: { fruitType: number; count: number },
  now: number,
  seed: number,
): Promise<SpiritFruitOfferResponse> {
  const parity = await loadSpiritsParity(tables.dir);
  const index = getSpiritIndex(parity);
  const current = await ensureSpiritState(repos, playerId, now);
  const state = parseStateRow(current);
  const count = Math.max(1, Math.floor(input.count));
  const available = state.fruitInventory[input.fruitType - 1] ?? 0;
  if (available < count) {
    throw appError('INSUFFICIENT_RESOURCES', `${parity.spiritFruitTypes[input.fruitType - 1]?.name ?? '龙珠'}不足`, {
      resource: 'fruit',
      fruitType: input.fruitType,
      required: count,
      available,
    });
  }

  const rng = createSeededRng(seed >>> 0);
  const specs = { ...state.specs };
  const gains = new Map<number, number>();
  const fruitSpecRows = index.fruitSpecsByFruit.get(input.fruitType) ?? [];
  const owned = new Set(state.owned);
  const learnedSkillIds: number[] = [];
  const fruitSkillTypes = new Set(
    parity.spiritFruitSkills.filter((row) => row.fruitType === input.fruitType).map((row) => row.skillType),
  );

  for (let i = 0; i < count; i += 1) {
    for (const row of fruitSpecRows) {
      let expGain = row.exp;
      if (row.crit > 0 && rng.chance(Math.min(1, row.crit / 1000))) {
        expGain = Math.floor((expGain * (100 + row.ratio)) / 100);
      }
      if (expGain <= 0) continue;
      const key = String(row.specType);
      const nextExp = (specs[key]?.exp ?? 0) + expGain;
      specs[key] = { exp: nextExp };
      gains.set(row.specType, (gains.get(row.specType) ?? 0) + expGain);
    }
    // 龙珠上供领悟技能：每颗龙珠最多领悟 1 个尚未拥有的同系灵兽技能
    const candidate = parity.spiritSkills
      .filter(
        (skill) =>
          skill.spiritFruit &&
          fruitSkillTypes.has(skill.skillType) &&
          Math.min(10, skill.comprehendLevel) <= current.tier &&
          !owned.has(skill.id),
      )
      .sort((a, b) => a.comprehendLevel - b.comprehendLevel || a.cost - b.cost || a.id - b.id)[0];
    if (candidate) {
      owned.add(candidate.id);
      learnedSkillIds.push(candidate.id);
    }
  }

  const fruitInventory = [...state.fruitInventory];
  fruitInventory[input.fruitType - 1] = available - count;
  const { row } = await mutateState(repos, tables, playerId, now, {
    fruitInventoryJson: JSON.stringify(fruitInventory),
    specsJson: JSON.stringify(specs),
    ownedSkillsJson: JSON.stringify([...owned].sort((a, b) => a - b)),
  });

  const specExpGains = [...gains.entries()].map(([specTypeId, exp]) => ({
    specTypeId,
    exp,
    levelAfter: deriveSpecLevel(specs[String(specTypeId)]?.exp ?? 0, index.specExpByLevel).level,
  }));
  return SpiritFruitOfferResponseSchema.parse({
    state: await buildSettledSpiritStateResponse(repos, tables, parity, playerId, row, now),
    message:
      learnedSkillIds.length > 0
        ? `龙珠上供完成，领悟技能：${learnedSkillIds.map((id) => index.skillById.get(id)?.name ?? `#${id}`).join('、')}`
        : '龙珠上供完成，灵兽特技经验提升',
    specExpGains,
    learnedSkillIds,
  });
}

export async function transformSpiritFruit(
  repos: Repositories,
  tables: LoadedTables,
  playerId: string,
  input: { sourceType: number; count: number },
  now: number,
): Promise<SpiritMutationResponse> {
  const parity = await loadSpiritsParity(tables.dir);
  const index = getSpiritIndex(parity);
  const current = await ensureSpiritState(repos, playerId, now);
  const state = parseStateRow(current);
  const transform = (index.fruitTransformsBySource.get(input.sourceType) ?? []).find(
    (row) => row.source !== row.target,
  );
  if (!transform) throw appError('PREREQUISITE_NOT_MET', '该龙珠无法继续转化');
  const unitCost = transform.ratio != null ? Math.max(1, Math.ceil(transform.ratio / 1000)) : 5;
  const count = Math.max(1, Math.floor(input.count));
  const totalCost = unitCost * count;
  const available = state.fruitInventory[input.sourceType - 1] ?? 0;
  if (available < totalCost) {
    throw appError('INSUFFICIENT_RESOURCES', '龙珠不足，无法转化', {
      resource: 'fruit',
      required: totalCost,
      available,
    });
  }
  const fruitInventory = [...state.fruitInventory];
  fruitInventory[input.sourceType - 1] = available - totalCost;
  fruitInventory[transform.target - 1] = (fruitInventory[transform.target - 1] ?? 0) + count;
  const { row } = await mutateState(repos, tables, playerId, now, {
    fruitInventoryJson: JSON.stringify(fruitInventory),
  });
  return SpiritMutationResponseSchema.parse({
    state: await buildSettledSpiritStateResponse(repos, tables, parity, playerId, row, now),
    message: `消耗 ${totalCost} 颗${parity.spiritFruitTypes[input.sourceType - 1]?.name ?? '龙珠'}，转化为 ${count} 颗${parity.spiritFruitTypes[transform.target - 1]?.name ?? '龙珠'}`,
  });
}

/* -------------------------------------------------------------------------- */
/* 技能购买 / 精魄升级                                                          */
/* -------------------------------------------------------------------------- */

export async function buySpiritSkill(
  repos: Repositories,
  tables: LoadedTables,
  playerId: string,
  skillId: number,
  now: number,
): Promise<SpiritMutationResponse> {
  const player = assertPlayerExists(await repos.players.findByIdForUpdate(playerId));
  const parity = await loadSpiritsParity(tables.dir);
  const index = getSpiritIndex(parity);
  const current = await ensureSpiritState(repos, playerId, now);
  const state = parseStateRow(current);
  const skill = index.skillById.get(skillId);
  if (!skill) throw appError('NOT_FOUND', `灵兽技能不存在：${skillId}`);
  if (!skill.buyable || skill.price == null) throw appError('PREREQUISITE_NOT_MET', '该技能无法直接购买');
  if (state.owned.includes(skillId)) throw appError('CONFLICT', '已拥有该技能');
  if (Math.min(10, skill.comprehendLevel) > current.tier) {
    throw appError('PREREQUISITE_NOT_MET', `需灵兽达到 ${skill.comprehendLevel} 阶才能购买`, {
      requiredTier: skill.comprehendLevel,
      currentTier: current.tier,
    });
  }
  // ref: js-origin SpiritBuySkillUI.cs:233-241/424-444 — 技能售价即 spirit_skill.price 原价（spirit_exchanges 仅用于龙珠兑换）
  const copperCost = calcSpiritSkillBuyCost(skill, parity);
  if (player.copper < copperCost) {
    throw appError('INSUFFICIENT_RESOURCES', `铜钱不足（需要 ${copperCost}，当前 ${player.copper}）`, {
      resource: 'copper',
      required: copperCost,
      available: player.copper,
    });
  }
  await repos.players.update(playerId, { copper: player.copper - copperCost, updatedAt: now });
  const owned = [...state.owned, skillId].sort((a, b) => a - b);
  const { row } = await mutateState(repos, tables, playerId, now, {
    ownedSkillsJson: JSON.stringify(owned),
  });
  return SpiritMutationResponseSchema.parse({
    state: await buildSettledSpiritStateResponse(repos, tables, parity, playerId, row, now),
    message: `花费 ${copperCost} 铜钱购得灵兽技能「${skill.name}」`,
  });
}

export async function upgradeSpiritSkill(
  repos: Repositories,
  tables: LoadedTables,
  playerId: string,
  skillId: number,
  now: number,
  seed: number,
): Promise<SpiritMutationResponse> {
  const parity = await loadSpiritsParity(tables.dir);
  const index = getSpiritIndex(parity);
  const current = await ensureSpiritState(repos, playerId, now);
  const state = parseStateRow(current);
  const skill = index.skillById.get(skillId);
  if (!skill) throw appError('NOT_FOUND', `灵兽技能不存在：${skillId}`);
  if (!state.owned.includes(skillId)) throw appError('PREREQUISITE_NOT_MET', '尚未拥有该技能');
  const currentUpgrade = state.skillUpgrades[String(skillId)] ?? 0;
  if (currentUpgrade >= 3) throw appError('PREREQUISITE_NOT_MET', '该技能已达到升级上限');
  // ref: js-origin SpiritSkillUpgradeUI.cs:406-414（需求等级取自下一阶技能模板的 need_treasure_level）
  let reqRow = skill;
  for (let step = 0; step <= currentUpgrade; step += 1) {
    const nextRow = reqRow.nextId != null ? index.skillById.get(reqRow.nextId) : undefined;
    if (!nextRow) throw appError('PREREQUISITE_NOT_MET', '该技能已达最高等阶');
    reqRow = nextRow;
  }
  const neededLevel = reqRow.needTreasureLevel;
  if (neededLevel == null) throw appError('PREREQUISITE_NOT_MET', '该技能无法通过精魄升级');
  // ref: js-origin SpiritSkillUpgradeUI.cs:468-481（从需求等级起向上寻找持有数量≥1 的精魄作为替换资源）
  const treasureCandidates = [...parity.spiritSkillUpgradeTreasures]
    .filter((row) => row.treasureLevel >= neededLevel)
    .sort((a, b) => a.treasureLevel - b.treasureLevel);
  const treasureRow = treasureCandidates.find((row) => (state.treasures[String(row.treasureType)] ?? 0) >= 1);
  if (!treasureRow) {
    const baseType = treasureCandidates[0]?.treasureType;
    throw appError('INSUFFICIENT_RESOURCES', `${baseType != null ? (TREASURE_NAMES[baseType] ?? '精魄') : '精魄'}不足`, {
      resource: 'treasure',
      treasureType: baseType,
      required: 1,
      available: baseType != null ? (state.treasures[String(baseType)] ?? 0) : 0,
    });
  }
  const treasureKey = String(treasureRow.treasureType);
  const treasureCount = state.treasures[treasureKey] ?? 0;
  const chanceRow =
    parity.spiritSkillUpgradeChances.find((row) => row.id === Math.min(5, currentUpgrade + 1)) ??
    parity.spiritSkillUpgradeChances[0];
  const chanceRate = Math.min(1, Math.max(0, (chanceRow?.chance ?? 20) / 100));
  const rng = createSeededRng(seed >>> 0);
  const success = rng.chance(chanceRate);
  const treasures = { ...state.treasures, [treasureKey]: treasureCount - 1 };
  const skillUpgrades = { ...state.skillUpgrades };
  if (success) skillUpgrades[String(skillId)] = currentUpgrade + 1;
  const { row } = await mutateState(repos, tables, playerId, now, {
    treasuresJson: JSON.stringify(treasures),
    skillUpgradesJson: JSON.stringify(skillUpgrades),
  });
  return SpiritMutationResponseSchema.parse({
    state: await buildSettledSpiritStateResponse(repos, tables, parity, playerId, row, now),
    message: success
      ? `精魄淬炼成功！「${skill.name}」升至 ${currentUpgrade + 1} 级`
      : `精魄淬炼未触发突破，「${skill.name}」维持 ${currentUpgrade} 级`,
  });
}

/* -------------------------------------------------------------------------- */
/* 龙仙界飞升副本 / 俸禄                                                        */
/* -------------------------------------------------------------------------- */

function ascendStaminaCost(parity: SpiritsParityData, stage: number): number {
  let cost = parity.spiritAscendStaminaCosts[0]?.cost ?? 20;
  for (const row of parity.spiritAscendStaminaCosts) {
    if (row.times <= stage) cost = row.cost;
  }
  return cost;
}

export async function challengeSpiritAscend(
  repos: Repositories,
  tables: LoadedTables,
  playerId: string,
  stage: number,
  now: number,
  seed: number,
): Promise<SpiritAscendChallengeResponse> {
  const player = assertPlayerExists(await repos.players.findByIdForUpdate(playerId));
  const parity = await loadSpiritsParity(tables.dir);
  const index = getSpiritIndex(parity);
  const current = await ensureSpiritState(repos, playerId, now);
  const ascendStageRow = index.ascendByStage.get(stage);
  if (!ascendStageRow) throw appError('NOT_FOUND', '龙仙界关卡不存在');
  if (stage !== current.ascendStage + 1) {
    throw appError('PREREQUISITE_NOT_MET', '请按顺序挑战龙仙界关卡', {
      nextStage: current.ascendStage + 1,
      requested: stage,
    });
  }
  const staminaCost = ascendStaminaCost(parity, stage);
  if (player.stamina < staminaCost) {
    throw appError('STAMINA_INSUFFICIENT', '粮草不足，无法挑战龙仙界', {
      required: staminaCost,
      current: player.stamina,
    });
  }
  const techSpirit = parseTechSpiritRow(await repos.techSpirit.findByPlayerId(playerId));
  const battleContext = await loadPlayerBattleContext(repos, tables, playerId, techSpirit);
  if (battleContext.units.length === 0) throw appError('FORMATION_INVALID', '请先布阵再挑战龙仙界');
  const enemyUnits = await buildSpiritAscendEnemyUnits(tables.dir, stage);
  if (enemyUnits.length === 0) throw appError('INTERNAL_ERROR', '龙仙界敌军配置为空');
  const { beast: enemyBeast } = buildEnemySpiritBeastForAscendStage(parity, stage);
  const spiritBeasts: { PLAYER?: BattleSpiritBeastSnapshot; ENEMY?: BattleSpiritBeastSnapshot } = {};
  if (battleContext.spiritBeast) spiritBeasts.PLAYER = battleContext.spiritBeast;
  if (enemyBeast) spiritBeasts.ENEMY = enemyBeast;
  const battleReport = simulateBattle({
    mode: 'PVE',
    seed,
    units: [...battleContext.units, ...enemyUnits],
    ...(spiritBeasts.PLAYER || spiritBeasts.ENEMY ? { spiritBeasts } : {}),
  });
  const won = battleReport.summary.winnerSide === 'PLAYER';
  const startedFromFullStamina = player.stamina >= player.maxStamina;
  await repos.players.update(playerId, {
    stamina: player.stamina - staminaCost,
    ...(startedFromFullStamina ? { lastStaminaAt: now } : {}),
    updatedAt: now,
  });

  const owned = new Set(parseOwned(current.ownedSkillsJson));
  const learnedSkillIds: number[] = [];
  const rewards: Reward[] = [];
  let ascendStage = current.ascendStage;
  if (won) {
    ascendStage = stage;
    rewards.push({ type: 'COPPER', amount: 20000 + stage * 1500 });
    rewards.push({ type: 'PLAYER_EXP', amount: 2000 + stage * 300 });
    const skillId = ascendStageRow.skillId ?? null;
    if (skillId != null && !owned.has(skillId)) {
      const chance = ascendStageRow.chance ?? 100;
      const rng = createSeededRng(seed >>> 0);
      if (rng.chance(Math.min(1, Math.max(0, chance / 100)))) {
        owned.add(skillId);
        learnedSkillIds.push(skillId);
      }
    }
  }
  const replayId = randomUUID();
  await repos.replays.create({
    id: replayId,
    playerId,
    opponentId: `spirit_ascend_${stage}`,
    mode: 'PVE',
    stageId: null,
    seed,
    won,
    reportJson: JSON.stringify(battleReport),
    rewardsJson: JSON.stringify(rewards),
    createdAt: now,
  });
  if (rewards.length > 0) await applyRewards(repos, tables, playerId, rewards, now);
  const { row } = await mutateState(repos, tables, playerId, now, {
    ascendStage,
    ownedSkillsJson: JSON.stringify([...owned].sort((a, b) => a - b)),
  });
  return SpiritAscendChallengeResponseSchema.parse({
    state: await buildSettledSpiritStateResponse(repos, tables, parity, playerId, row, now),
    message: won ? `龙仙界第 ${stage} 层通关！` : `龙仙界第 ${stage} 层挑战失败，请提升战力后再试`,
    battleReport,
    won,
    replayId,
    learnedSkillIds,
    rewards: rewards.map((reward) => ({ ...reward })),
  });
}

export async function claimSpiritAscendSalary(
  repos: Repositories,
  tables: LoadedTables,
  playerId: string,
  now: number,
): Promise<SpiritAscendSalaryResponse> {
  await repos.players.findByIdForUpdate(playerId).then(assertPlayerExists);
  const parity = await loadSpiritsParity(tables.dir);
  const current = await ensureSpiritState(repos, playerId, now);
  const today = todayKey(now);
  if (current.ascendSalaryDate === today) {
    throw appError('CONFLICT', '今日龙仙界俸禄已领取，请明日再来');
  }
  if (current.ascendStage <= 0) {
    throw appError('PREREQUISITE_NOT_MET', '通关龙仙界第 1 层后才能领取俸禄');
  }
  const state = parseStateRow(current);
  const salaryRows = parity.spiritAscendSalarys.filter((row) => row.campaignId === current.ascendStage);
  const effective = salaryRows.length > 0 ? salaryRows : parity.spiritAscendSalarys.filter((row) => row.campaignId == null);
  let dragonSoul = current.dragonSoul;
  const treasures = { ...state.treasures };
  const rewards: Array<{ type: string; amount: number; itemId?: string }> = [];
  for (const row of effective) {
    if (row.param1 <= 0) continue;
    // ref: spirit_ascend_salarys.json treasure_type=74 龙灵 / 75·76·77 三阶精魄
    if (row.treasureType === 74) {
      dragonSoul += row.param1;
      rewards.push({ type: 'DRAGON_SOUL', amount: row.param1 });
    } else if ([75, 76, 77].includes(row.treasureType)) {
      const key = String(row.treasureType);
      treasures[key] = (treasures[key] ?? 0) + row.param1;
      rewards.push({ type: `TREASURE_${row.treasureType}`, amount: row.param1 });
    } else {
      throw appError('INTERNAL_ERROR', `未识别的龙仙界俸禄奖励类型：${row.treasureType}`, {
        treasureType: row.treasureType,
      });
    }
  }
  if (rewards.length === 0) {
    rewards.push({ type: 'DRAGON_SOUL', amount: 100 });
    dragonSoul += 100;
  }
  const { row } = await mutateState(repos, tables, playerId, now, {
    dragonSoul,
    treasuresJson: JSON.stringify(treasures),
    ascendSalaryDate: today,
  });
  return SpiritAscendSalaryResponseSchema.parse({
    state: await buildSettledSpiritStateResponse(repos, tables, parity, playerId, row, now),
    message: `已领取龙仙界第 ${current.ascendStage} 层俸禄`,
    rewards,
  });
}
