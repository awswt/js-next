/**
 * Phase 9.5 WP10 权威服务端结算：
 * - 配置表懒加载（`wp10-equipment-tech.json`）
 * - 玄铁炼化（单件/批量/兑换）、套装与特技生效
 * - 护符开槽/神铸/兑换/拆解/装备
 * - 法宝升级/降级/继承/制衡重铸/兑换
 * - 宝石培养/镶嵌/卸载/拆解/套装激活、符石合成/装配/卸载/快速升级
 * - 1,200 节点科技树：分支懒加载、前置校验、直接/排队研究、队列扩容与 CD 清除
 *
 * 所有写操作必须在 `withTransaction` 内调用；扣费一律通过 `chargePlayer`（行锁后校验余额）。
 * 任何随机（炼化/特技）只使用调用方传入的 `nextRandom`（由 `ctx.nextSeed()` 派生）。
 */
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import {
  Wp10SeedSchema,
  WP10_TECH_MAX_FORGE_LEVEL,
  addTechParamToPercentage,
  applyGemExp,
  buildTechBranch,
  buildTechNodeView,
  checkTechNodeUpgrade,
  computeEquipmentSetActivation,
  computeTechTreeBonuses,
  doesGemSuitMatch,
  emptyWp10Percentage,
  equipmentSlotName,
  getAmuletAttributeBonuses,
  getAmuletDisassembleRefund,
  getAmuletExchangeQuote,
  getAmuletForgeQuote,
  getAmuletForgeToolCost,
  getAmuletMaxSockets,
  getAmuletRankName,
  getAmuletSlotOpenQuote,
  getAmuletSpecialEffects,
  getArtifactAttributeBonuses,
  getArtifactDowngradeQuote,
  getArtifactExchangeQuote,
  getArtifactForgeQuote,
  getArtifactInheritQuote,
  getArtifactMaterialExchangeQuote,
  getArtifactMaxLevel,
  getArtifactNeedExp,
  getArtifactTemplateName,
  getArtifactUpgradeQuote,
  getArtifactZhihengQuote,
  getEquipmentForgeQuote,
  getTechLevelScrollCost,
  getTechNodeLevelInfo,
  getEquipmentForgeRankBonuses,
  getEquipmentMainStatBonuses,
  getEquipmentForgeMaterialCost,
  isEnchantableEquipmentType,
  getEquipmentRankName,
  getGemColor,
  getGemDisassembleRefund,
  getGemDisassembleMaterial,
  getOrangeGemRemoveQuote,
  getGemNextLevelExp,
  getGemSynthesisRecipe,
  getGemTrainMaterial,
  getGemTrainQuote,
  resolveArtifactDowngradeRefund,
  getEnchantHarvestGoldCost,
  getEnchantSilverPurchase,
  getEnchantVipLimit,
  getUtc8DayKey,
  resolveEnchantDigChance,
  applyEnchantPhaseDig,
  WP10_ENCHANT_PROTECT_CHANCE_ID,
  WP10_ORANGE_GEM_COLOR,
  getEnchantEquipmentQuote,
  getEnchantStoneItemId,
  getEnchantTimeWindow,
  getRuneMaterialCost,
  getRuneFuseQuote,
  getRuneRapidUpQuote,
  getRuneSlotOpenQuote,
  getRuneSlotRule,
  getTechCdClearQuote,
  getTechNodeDetail,
  getTechQueueBuyQuote,
  getUtc8SecondsOfDay,
  listEquipmentSetEffects,
  listTechBranches,
  mergeWp10Percentage,
  normalizeWp10Percentage,
  resolveActiveGemSuit,
  resolveActiveWp10RuneSet,
  resolveEquipmentForgeAttempt,
  resolveEquipmentSpecialities,
  rollEquipmentSpeciality,
  type Wp10ArtifactView,
  type Wp10AmuletView,
  type Wp10CatalogResponse,
  type Wp10ComputedBonusSummary,
  type Wp10EquipmentView,
  type Wp10GemView,
  type Wp10MutationResponse,
  type Wp10PlayerState,
  type Wp10RuneView,
  type Wp10Seed,
  type Wp10Tables,
  type Wp10TechQueueEntry,
} from '@js/shared';
import type { Repositories } from '../db/repositories.js';
import type {
  Wp10AmuletRow,
  Wp10ArtifactRow,
  Wp10EnchantStateRow,
  Wp10EquipmentRow,
  Wp10GemRow,
  Wp10RuneRow,
} from '../db/wp10-equipment-tech.schema.js';
import { appError } from '../lib/errors.js';

/* -------------------------------------------------------------------------- */
/* 1. 配置表懒加载（进程内缓存）                                               */
/* -------------------------------------------------------------------------- */

const seedCache = new Map<string, Promise<Wp10Seed>>();

export async function loadWp10Seed(tablesDir: string): Promise<Wp10Seed> {
  const file = path.join(tablesDir, 'wp10-equipment-tech.json');
  const cached = seedCache.get(file);
  if (cached) return cached;
  const promise = readFile(file, 'utf8')
    .then((raw) => {
      const json: unknown = JSON.parse(raw);
      const parsed = Wp10SeedSchema.safeParse(json);
      if (!parsed.success) {
        const issues = parsed.error.issues
          .slice(0, 6)
          .map((issue) => `${issue.path.join('.')}: ${issue.message}`)
          .join('; ');
        throw new Error(`WP10 配置表校验失败: ${issues}`);
      }
      return parsed.data;
    })
    .catch((error: unknown) => {
      seedCache.delete(file);
      throw error;
    });
  seedCache.set(file, promise);
  return promise;
}

export async function loadWp10Tables(tablesDir: string): Promise<Wp10Tables> {
  return (await loadWp10Seed(tablesDir)).tables;
}

export async function loadWp10Catalog(tablesDir: string): Promise<Wp10CatalogResponse> {
  const seed = await loadWp10Seed(tablesDir);
  const t = seed.tables;
  const branches = listTechBranches(t);
  return {
    version: 1,
    meta: {
      tableCounts: seed.meta.tableCounts,
      missingTables: seed.meta.missingTables,
      missingFields: seed.meta.missingFields,
    },
    equipment: {
      sets: t.equipment_sets,
      specialitys: t.equipment_specialitys,
      forge: {
        bonusses: t.equipment_forge_bonuss,
        chances: t.equipment_forge_chances,
        costs: t.equipment_forge_costs,
        exps: t.equipment_forge_exps,
        params: t.equipment_forge_params,
        prices: t.equipment_forge_prices,
        specs: t.equipment_forge_specs,
      },
      accessories: t.equipment_accessorys,
      mains: t.equipment_mains,
      enchants: t.equipment_enchants,
      equipmentExps: t.equipment_exps,
      rankNames: t.equipment_rank_names,
      slotPrices: t.equipment_slot_prices,
      types: t.equipment_types,
    },
    amulet: {
      templates: t.amulet_templates,
      qualitys: t.amulet_qualitys,
      ranks: t.amulet_ranks,
      specials: t.amulet_specials,
      slotOpens: t.amulet_slot_opens,
      forgeToolTableAvailable: !seed.meta.missingTables.includes('amulet_forge_tool'),
    },
    artifact: {
      templates: t.artifact_templates,
      attributes: t.artifact_attributes,
      attribParams: t.artifact_attrib_params,
      luckChances: t.artifact_luck_chances,
      upgrades: t.artifact_upgrades,
      downgrade: t.artifactDowngrade,
      forgeInfos: t.artifact_forge_infos,
      forgeGrowups: t.artifact_forge_growups,
      forgeRequirements: t.artifact_forge_requirements,
      upgradeAdvanceds: t.artifact_upgrade_advanceds,
      upgradeAdvancedExps: t.artifact_upgrade_advanced_exps,
      upgradeAdvancedExpGolds: t.artifact_upgrade_advanced_exp_golds,
      zhihengs: t.artifact_zhihengs,
    },
    gem: {
      types: t.gem_types,
      colors: t.gem_colors,
      templates: t.gem_templates,
      propertys: t.gem_propertys,
      propertyfulls: t.gem_propertyfulls,
      suits: t.gem_suits,
      sockets: t.gem_sockets,
      slotOpens: t.gem_slot_opens,
      trains: t.gem_trains,
      grows: t.gem_grows,
      typeRatios: t.gem_type_ratios,
      orangeRemove: t.orangeGemRemove,
    },
    rune: {
      templates: t.rune_templates,
      sets: t.rune_sets,
      scores: t.rune_scores,
      namess: t.rune_namess,
    },
    tech: {
      classes: t.tech_classs,
      effectTypes: t.tech_effect_types,
      techs: t.techs,
      consumes: t.tech_consumes,
      queueBuyCosts: t.tech_tree_queue_buy_costs,
      queueCdClearCosts: t.tech_tree_queue_CDclear_costs,
      bookCopySettings: t.tech_book_copy_settings,
      treeSummary: {
        totalNodes: t.tech_tree_node_templates.length,
        totalInfos: t.tech_tree_node_infos.length,
        totalConnects: t.tech_tree_node_connects.length,
        branches,
      },
    },
    enchant: {
      digAwards: t.enchant_dig_awards,
      harvestChances: t.enchant_harvest_chances,
      harvestGolds: t.enchant_harvest_golds,
      prices: t.enchant_prices,
      times: t.enchant_times,
      vipLimits: t.enchant_vip_limits,
      silverPurchase: t.enchant_silver_purchase,
      stoneItemId: getEnchantStoneItemId(t),
    },
    materials: {
      forgeCosts: t.forge_material_costs,
      amuletTools: t.amulet_forge_tool,
      gemSynthesis: t.gem_synthesis_recipes,
      gemTrain: t.gem_train_materials,
      gemDisassemble: t.gem_disassemble_materials,
      runeMaterials: t.rune_materials,
      runeSlotRules: t.rune_slot_rules,
      artifactExchange: t.artifact_material_exchange,
      artifactForgeLevels: t.artifact_forge_levels,
    },
  };
}

/* -------------------------------------------------------------------------- */
/* 2. 资源与玩家行锁                                                          */
/* -------------------------------------------------------------------------- */

export interface Wp10Cost {
  copper?: number;
  gold?: number;
  spirit?: number;
}

interface ChargedPlayer {
  copper: number;
  gold: number;
  spirit: number;
  level: number;
  vipLevel: number;
}

async function chargePlayer(
  repos: Repositories,
  playerId: string,
  cost: Wp10Cost,
  now: number,
  options: {
    minVipLevel?: number;
    productKind?: string;
    productRefId?: string;
    idempotencyKey?: string;
  } = {},
): Promise<ChargedPlayer> {
  const player = await repos.players.findByIdForUpdate(playerId);
  if (!player) throw appError('NOT_FOUND', '玩家不存在');
  if (options.minVipLevel !== undefined && player.vipLevel < options.minVipLevel) {
    throw appError('FORBIDDEN', `需要 VIP${options.minVipLevel} 才可操作`, {
      requiredVip: options.minVipLevel,
      currentVip: player.vipLevel,
    });
  }
  const copper = Math.max(0, Math.floor(cost.copper ?? 0));
  const gold = Math.max(0, Math.floor(cost.gold ?? 0));
  const spirit = Math.max(0, Math.floor(cost.spirit ?? 0));
  if (player.copper < copper || player.gold < gold || player.spirit < spirit) {
    throw appError('INSUFFICIENT_RESOURCES', '资源不足', {
      required: { copper, gold, spirit },
      available: { copper: player.copper, gold: player.gold, spirit: player.spirit },
    });
  }
  if (copper > 0 || gold > 0 || spirit > 0) {
    await repos.players.update(playerId, {
      copper: player.copper - copper,
      gold: player.gold - gold,
      spirit: player.spirit - spirit,
      updatedAt: now,
    });
  }
  if (gold > 0) {
    await repos.p97Consume.recordGold(playerId, {
      amount: gold,
      productKind: options.productKind ?? 'wp10_action',
      productRefId: options.productRefId ?? '',
      idempotencyKey: options.idempotencyKey ?? `p97-consume:wp10:${randomUUID()}`,
      now,
    });
  }
  return {
    copper,
    gold,
    spirit,
    level: player.level,
    vipLevel: player.vipLevel,
  };
}

async function grantPlayer(
  repos: Repositories,
  playerId: string,
  gain: Wp10Cost,
  now: number,
): Promise<void> {
  const copper = Math.max(0, Math.floor(gain.copper ?? 0));
  const gold = Math.max(0, Math.floor(gain.gold ?? 0));
  const spirit = Math.max(0, Math.floor(gain.spirit ?? 0));
  if (copper === 0 && gold === 0 && spirit === 0) return;
  const player = await repos.players.findByIdForUpdate(playerId);
  if (!player) throw appError('NOT_FOUND', '玩家不存在');
  await repos.players.update(playerId, {
    copper: player.copper + copper,
    gold: player.gold + gold,
    spirit: player.spirit + spirit,
    updatedAt: now,
  });
}

async function requireOwnedHero(repos: Repositories, playerId: string, heroId: string): Promise<void> {
  const hero = await repos.heroes.findById(heroId);
  if (!hero || hero.playerId !== playerId) {
    throw appError('HERO_NOT_OWNED', '该武将不属于当前玩家', { heroId });
  }
}

/* -------------------------------------------------------------------------- */
/* 2b. 养成材料（背包道具）扣发                                                */
/* -------------------------------------------------------------------------- */

interface ConsumedMaterial {
  materialId: string;
  count: number;
  owned: number;
}

/**
 * 从玩家背包扣除材料道具；数量不足时抛 INSUFFICIENT_RESOURCES（携带 materialId/required/owned/remaining），
 * 扣完后剩余为 0 时删除背包行，避免残留 0 数量条目。
 */
async function consumeMaterial(
  repos: Repositories,
  playerId: string,
  materialId: string,
  count: number,
  now: number,
): Promise<ConsumedMaterial> {
  await repos.players.findByIdForUpdate(playerId);
  const need = Math.max(0, Math.floor(count));
  const row = need > 0 ? await repos.inventory.findByPlayerItem(playerId, materialId) : null;
  const owned = row?.quantity ?? 0;
  if (need > 0 && owned < need) {
    throw appError('INSUFFICIENT_RESOURCES', `养成材料不足：需要 ${materialId} ×${need}，当前持有 ${owned}`, {
      materialId,
      required: need,
      owned,
    });
  }
  if (row && need > 0) {
    const remaining = owned - need;
    if (remaining <= 0) await repos.p5.growth.deleteInventoryRow(playerId, row.id);
    else await repos.p5.growth.updateInventoryQuantity(playerId, row.id, remaining, now);
  }
  return { materialId, count: need, owned };
}

/** 向玩家背包发放材料道具（走库存仓库的原子累加）。 */
async function grantMaterial(
  repos: Repositories,
  playerId: string,
  itemId: string,
  count: number,
  now: number,
): Promise<void> {
  if (count <= 0) return;
  await repos.players.findByIdForUpdate(playerId);
  await repos.inventory.add(playerId, itemId, count, now);
}

/** 背包行汇总为 itemId → quantity 映射（供玩家状态视图读取材料数量）。 */
function summarizeInventory(rows: readonly { itemId: string; quantity: number }[]): Record<string, number> {
  const map: Record<string, number> = {};
  for (const row of rows) {
    map[row.itemId] = (map[row.itemId] ?? 0) + row.quantity;
  }
  return map;
}

/* -------------------------------------------------------------------------- */
/* 3. 首发资产与科技队列结算                                                    */
/* -------------------------------------------------------------------------- */

const STARTER_KEY = 'wp10:starter:v1';

function playerHashUnit(value: string, salt: number): number {
  let hash = 2166136261 ^ salt;
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return ((hash >>> 0) % 100000) / 100000;
}

function buildGemName(tables: Wp10Tables, templateId: number): string {
  const template = tables.gem_templates.find((row) => row.id === templateId);
  const property = template ? tables.gem_propertys.find((row) => row.id === template.idproperty1) : undefined;
  if (property?.name) return `${property.name}宝石`;
  return `宝石 ${templateId}`;
}

async function ensureWp10Starter(
  repos: Repositories,
  tables: Wp10Tables,
  playerId: string,
  now: number,
): Promise<void> {
  const existingLog = await repos.wp10.actionLog.findByKey(playerId, STARTER_KEY);
  if (existingLog) return;
  const heroes = await repos.heroes.listByPlayer(playerId);
  const mainHero = heroes.find((hero) => hero.isMainHero) ?? heroes[0] ?? null;
  const heroId = mainHero?.id ?? null;

  const equipmentSeeds: Array<{ row: Wp10EquipmentRow; sourceType: 'main' | 'accessory' }> = [];
  const mainWeapon = tables.equipment_mains.find((row) => row.id === 1);
  const mainArmor = tables.equipment_mains.find((row) => row.id === 11);
  const accessorySoul = tables.equipment_accessorys.find((row) => row.id === 1);
  const accessoryGuard = tables.equipment_accessorys.find((row) => row.id === 21) ?? tables.equipment_accessorys.find((row) => row.id === 11);
  const pushEquipment = (
    prefix: 'E' | 'A',
    row: { id: number; name?: string; idequipment_type?: number; idequipment_color?: number } | undefined,
    sourceType: 'main' | 'accessory',
  ) => {
    if (!row) return;
    const equipmentType = row.idequipment_type ?? 1;
    const unit = playerHashUnit(`${playerId}:${prefix}:${row.id}`, 7);
    const speciality = rollEquipmentSpeciality(tables, equipmentType, unit);
    equipmentSeeds.push({
      sourceType,
      row: {
        id: randomUUID(),
        playerId,
        kind: 'EQUIPMENT',
        templateId: `${prefix === 'E' ? 'main' : 'acc'}_${row.id}`,
        name: row.name ?? `${prefix === 'E' ? '装备' : '饰品'} ${row.id}`,
        slot: equipmentSlotName(equipmentType),
        equipmentType,
        quality: row.idequipment_color ?? 2,
        setId: 1,
        specialityId: speciality?.idspeciality ?? null,
        rank: 2,
        forgeLevel: 0,
        forgeExp: 0,
        enhanceLevel: 0,
        equippedHeroId: heroId,
        locked: false,
        createdAt: now,
        updatedAt: now,
      },
    });
  };
  pushEquipment('E', mainWeapon, 'main');
  pushEquipment('E', mainArmor, 'main');
  pushEquipment('A', accessorySoul, 'accessory');
  pushEquipment('A', accessoryGuard, 'accessory');
  for (const item of equipmentSeeds) {
    // 同一槽位只保留首件（避免脏数据占位冲突）
    if (heroId && item.row.slot) {
      const duplicate = equipmentSeeds.find(
        (entry) => entry !== item && entry.row.slot === item.row.slot,
      );
      if (duplicate) continue;
    }
    await repos.wp10.equipment.insert(item.row);
  }

  const starterAmuletTemplate = tables.amulet_templates.find((row) => row.id === 4) ?? tables.amulet_templates[0];
  if (starterAmuletTemplate) {
    await repos.wp10.amulets.insert({
      id: randomUUID(),
      playerId,
      templateId: starterAmuletTemplate.id,
      name: starterAmuletTemplate.name ?? `护符 ${starterAmuletTemplate.id}`,
      quality: starterAmuletTemplate.quality,
      rank: 1,
      socketOpens: 1,
      forgeCount: 0,
      specialId: null,
      activeGemSuitId: null,
      equippedHeroId: heroId,
      createdAt: now,
      updatedAt: now,
    });
  }

  const starterArtifact = tables.artifact_templates.find((row) => row.idartifact_template === 1) ?? tables.artifact_templates[0];
  if (starterArtifact) {
    const info = tables.artifact_forge_infos.find((row) => row.idartifact_template === starterArtifact.idartifact_template);
    await repos.wp10.artifacts.insert({
      id: randomUUID(),
      playerId,
      templateId: starterArtifact.idartifact_template,
      name: info?.name ?? getArtifactTemplateName(tables, starterArtifact.idartifact_template),
      quality: info?.color ?? 2,
      level: 1,
      exp: 0,
      forgeLevel: 0,
      equippedHeroId: heroId,
      inheritCount: 0,
      zhihengCount: 0,
      lastZhihengAt: null,
      createdAt: now,
      updatedAt: now,
    });
  }

  const starterGemTemplates = [tables.gem_templates.find((row) => row.id === 1), tables.gem_templates.find((row) => row.id === 5)]
    .filter((row): row is NonNullable<typeof row> => row !== undefined);
  for (const template of starterGemTemplates) {
    await repos.wp10.gems.insert({
      id: randomUUID(),
      playerId,
      templateId: template.id,
      name: buildGemName(tables, template.id),
      quality: template.quality,
      level: 1,
      exp: 0,
      equippedAmuletId: null,
      socketIndex: null,
      createdAt: now,
      updatedAt: now,
    });
  }

  const starterRunes = [1, 1]
    .map((templateId) => tables.rune_templates.find((row) => row.idrune_template === templateId))
    .filter((row): row is NonNullable<typeof row> => row !== undefined);
  let runeSlot = 0;
  for (const template of starterRunes) {
    await repos.wp10.runes.insert({
      id: randomUUID(),
      playerId,
      templateId: template.idrune_template,
      runeType: template.rune_type,
      rank: template.rank,
      level: 1,
      equippedHeroId: heroId,
      slotIndex: heroId ? runeSlot : null,
      createdAt: now,
      updatedAt: now,
    });
    runeSlot += 1;
  }

  await repos.wp10.actionLog.insert({
    id: randomUUID(),
    playerId,
    action: 'STARTER_GRANT',
    idempotencyKey: STARTER_KEY,
    resultJson: JSON.stringify({ heroId, equipment: equipmentSeeds.length }),
    createdAt: now,
  });
}

export function parseTechQueue(raw: string): Wp10TechQueueEntry[] {
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    const out: Wp10TechQueueEntry[] = [];
    for (const item of parsed) {
      if (!item || typeof item !== 'object') continue;
      const record = item as Record<string, unknown>;
      const nodeId = Number(record.nodeId);
      const targetLevel = Number(record.targetLevel);
      const startedAt = Number(record.startedAt);
      const finishAt = Number(record.finishAt);
      if (
        Number.isInteger(nodeId) &&
        nodeId > 0 &&
        Number.isInteger(targetLevel) &&
        targetLevel > 0 &&
        Number.isFinite(startedAt) &&
        Number.isFinite(finishAt)
      ) {
        out.push({ nodeId, targetLevel, startedAt, finishAt });
      }
    }
    return out;
  } catch {
    return [];
  }
}

export async function settleTechQueue(
  repos: Repositories,
  tables: Wp10Tables,
  playerId: string,
  now: number,
): Promise<{ queue: Wp10TechQueueEntry[]; queueSlots: number; queueBuys: number; cdClearCount: number }> {
  await repos.players.findByIdForUpdate(playerId);
  const row = await repos.wp10.techState.findByPlayer(playerId);
  if (!row) {
    await repos.wp10.techState.upsert(playerId, {}, now);
    return { queue: [], queueSlots: 1, queueBuys: 0, cdClearCount: 0 };
  }
  const queue = parseTechQueue(row.queueJson);
  const due = queue.filter((entry) => entry.finishAt <= now);
  if (due.length === 0) {
    return { queue, queueSlots: row.queueSlots, queueBuys: row.queueBuys, cdClearCount: row.cdClearCount };
  }
  const nodeRows = await repos.wp10.techNodes.listByPlayer(playerId);
  const levelMap = new Map(nodeRows.map((node) => [node.nodeId, node.level]));
  const remaining: Wp10TechQueueEntry[] = [];
  for (const entry of queue) {
    if (entry.finishAt > now) {
      remaining.push(entry);
      continue;
    }
    const template = tables.tech_tree_node_templates.find((node) => node.id === entry.nodeId);
    if (!template) continue;
    const current = levelMap.get(entry.nodeId) ?? 0;
    const next = Math.min(template.max_tech_point, Math.max(current, entry.targetLevel));
    if (next > current) {
      await repos.wp10.techNodes.upsert(playerId, entry.nodeId, template.tech_type, next, now);
      levelMap.set(entry.nodeId, next);
    }
  }
  await repos.wp10.techState.upsert(playerId, { queueJson: JSON.stringify(remaining) }, now);
  return {
    queue: remaining,
    queueSlots: row.queueSlots,
    queueBuys: row.queueBuys,
    cdClearCount: row.cdClearCount,
  };
}

/* -------------------------------------------------------------------------- */
/* 4. 状态视图与加成聚合                                                       */
/* -------------------------------------------------------------------------- */

function toEquipmentView(row: Wp10EquipmentRow): Wp10EquipmentView {
  return {
    id: row.id,
    kind: 'EQUIPMENT',
    templateId: row.templateId,
    name: row.name,
    slot: row.slot,
    equipmentType: row.equipmentType,
    quality: row.quality,
    setId: row.setId,
    specialityId: row.specialityId,
    rank: row.rank,
    forgeLevel: row.forgeLevel,
    forgeExp: row.forgeExp,
    enhanceLevel: row.enhanceLevel,
    equippedHeroId: row.equippedHeroId,
    locked: row.locked,
  };
}

function toAmuletView(
  tables: Wp10Tables,
  row: Wp10AmuletRow,
  gems: readonly Wp10GemRow[],
): Wp10AmuletView {
  const socketed = gems
    .filter((gem) => gem.equippedAmuletId === row.id)
    .sort((a, b) => (a.socketIndex ?? 99) - (b.socketIndex ?? 99));
  return {
    id: row.id,
    templateId: row.templateId,
    name: row.name,
    quality: row.quality,
    rank: row.rank,
    rankName: getAmuletRankName(tables, row.rank),
    maxSockets: getAmuletMaxSockets(tables, row.templateId),
    socketOpens: row.socketOpens,
    forgeCount: row.forgeCount,
    specialId: row.specialId,
    specialEffectIds: getAmuletSpecialEffects(tables, row.templateId, row.specialId),
    activeGemSuitId: row.activeGemSuitId,
    equippedHeroId: row.equippedHeroId,
    socketedGemIds: socketed.map((gem) => gem.id),
  };
}

function toArtifactView(tables: Wp10Tables, row: Wp10ArtifactRow): Wp10ArtifactView {
  const maxLevel = getArtifactMaxLevel(tables);
  return {
    id: row.id,
    templateId: row.templateId,
    name: row.name,
    quality: row.quality,
    level: row.level,
    exp: row.exp,
    nextLevelExp: row.level >= maxLevel ? 0 : getArtifactNeedExp(tables, row.level),
    maxLevel,
    forgeLevel: row.forgeLevel,
    equippedHeroId: row.equippedHeroId,
    inheritCount: row.inheritCount,
    zhihengCount: row.zhihengCount,
    lastZhihengAt: row.lastZhihengAt,
  };
}

function toGemView(tables: Wp10Tables, row: Wp10GemRow): Wp10GemView {
  return {
    id: row.id,
    templateId: row.templateId,
    name: row.name,
    quality: row.quality,
    color: getGemColor(tables, row.templateId),
    level: row.level,
    exp: row.exp,
    nextLevelExp: getGemNextLevelExp(tables, row.quality, row.level),
    maxLevel: 10,
    equippedAmuletId: row.equippedAmuletId,
    socketIndex: row.socketIndex,
  };
}

function toRuneView(row: Wp10RuneRow): Wp10RuneView {
  return {
    id: row.id,
    templateId: row.templateId,
    name: `符石 ${row.runeType}-${row.rank}`,
    runeType: row.runeType,
    rank: row.rank,
    level: row.level,
    equippedHeroId: row.equippedHeroId,
    slotIndex: row.slotIndex,
  };
}

export interface Wp10BonusInput {
  heroIds: readonly string[];
  equipment: readonly Wp10EquipmentRow[];
  amulets: readonly Wp10AmuletRow[];
  artifacts: readonly Wp10ArtifactRow[];
  gems: readonly Wp10GemRow[];
  runes: readonly Wp10RuneRow[];
  techLevels: Record<string, number>;
  /** 铁匠铺 EQUIP_ENHANCE_PCT（seed buildings bld_forge effects，百分数）：放大装备主属性的强化成长部分 */
  equipEnhancePct?: number;
}

export interface Wp10EnhanceBonusOptions {
  equipEnhancePct?: number;
}

export interface Wp10BonusResult {
  bonusesByHeroId: Map<string, Wp10ComputedBonusSummary>;
  activeSetsByHeroId: Record<string, number[]>;
  heroicWillHeroIds: string[];
}

/**
 * 聚合单玩家各武将的 WP10 加成：
 * - 装备 4 件套效果（含「英雄意志」）+ 已穿戴特技 id
 * - 护符镶嵌宝石属性（gem_propertys.property_name/property_value × 等级成长）与宝石套装
 * - 护符自身神铸特技（amulet_specials 当前阶位 idsuit_effectN → gem_suits 词条；未神铸的桃符无自身属性）
 * - 法宝自身词条（artifact_attrib_params，按法宝当前等级累加；绝对值词条落 ATK/DEF/HP，百分点词条落百分比）
 * - 符石共鸣套装（spec1/param1 → 增伤，spec2/param2 → 减伤，百分点÷100）
 * - 科技树全节点累计百分比（computeTechTreeBonuses）
 */
export function computeWp10Bonuses(tables: Wp10Tables, input: Wp10BonusInput): Wp10BonusResult {
  const tech = computeTechTreeBonuses(tables, input.techLevels);
  const bonusesByHeroId = new Map<string, Wp10ComputedBonusSummary>();
  const activeSetsByHeroId: Record<string, number[]> = {};
  const heroicWillHeroIds: string[] = [];

  for (const heroId of input.heroIds) {
    const percentage = emptyWp10Percentage();
    const flatMap = new Map<string, number>();
    const addFlat = (stat: string, value: number) => {
      if (value === 0) return;
      flatMap.set(stat, (flatMap.get(stat) ?? 0) + value);
    };

    const equipped = input.equipment.filter((row) => row.equippedHeroId === heroId);
    // 装备属性：主属性（随附魔等级成长）+ 强化阶位词条；附魔价格表只用于战力展示/扣费。
    const equipEnhancePct = Number.isFinite(input.equipEnhancePct)
      ? Math.max(0, input.equipEnhancePct ?? 0)
      : 0;
    for (const row of equipped) {
      const enhanced = getEquipmentMainStatBonuses(tables, {
        templateId: row.templateId,
        enhanceLevel: row.enhanceLevel,
      });
      // ref: data/tables/seed/buildings.json bld_forge level1/2 effects EQUIP_ENHANCE_PCT=5/10（铁匠铺强化收益）
      // 仅放大强化成长部分（enhanceLevel>0 时相对 enhanceLevel=0 主属性基础值的增量），基础值不放大
      const baseMap = equipEnhancePct > 0 && row.enhanceLevel > 0
        ? new Map(getEquipmentMainStatBonuses(tables, { templateId: row.templateId, enhanceLevel: 0 }).map((entry) => [entry.stat, entry.value]))
        : null;
      for (const bonus of enhanced) {
        let value = bonus.value;
        if (baseMap) {
          const growth = bonus.value - (baseMap.get(bonus.stat) ?? 0);
          if (growth > 0) value = bonus.value + growth * (equipEnhancePct / 100);
        }
        addFlat(bonus.stat, value);
      }
      const forgeRank = getEquipmentForgeRankBonuses(tables, {
        equipmentType: row.equipmentType,
        rank: row.rank,
      });
      for (const bonus of forgeRank.flatBonuses) addFlat(bonus.stat, bonus.value);
      Object.assign(percentage, mergeWp10Percentage(percentage, forgeRank.percentageBonuses));
    }
    const activation = computeEquipmentSetActivation(
      tables,
      equipped.map((row) => row.setId),
    );
    activeSetsByHeroId[heroId] = activation.activeSetIds;
    if (activation.activeSetIds.includes(4)) heroicWillHeroIds.push(heroId);
    for (const effect of activation.effects) {
      for (const bonus of effect.flatBonuses) addFlat(bonus.stat, bonus.value);
      Object.assign(percentage, mergeWp10Percentage(percentage, effect.percentageBonuses));
    }
    const specialityIds = [
      ...new Set(equipped.map((row) => row.specialityId).filter((value): value is number => typeof value === 'number' && value > 0)),
    ].sort((a, b) => a - b);

    const amulet = input.amulets.find((row) => row.equippedHeroId === heroId);
    if (amulet) {
      const socketed = input.gems.filter((gem) => gem.equippedAmuletId === amulet.id);
      for (const gem of socketed) {
        const template = tables.gem_templates.find((row) => row.id === gem.templateId);
        if (!template) continue;
        const propertyIds = [template.idproperty1, template.idproperty2, template.idproperty3].filter(
          (value): value is number => typeof value === 'number' && value > 0,
        );
        const factor = 1 + Math.max(0, gem.level - 1) * 0.25;
        for (const propertyId of propertyIds) {
          const property = tables.gem_propertys.find((row) => row.id === propertyId);
          if (!property) continue;
          addTechParamToPercentage(percentage, property.property_name, property.property_value * factor);
        }
      }
      if (amulet.activeGemSuitId) {
        const suit = tables.gem_suits.find((row) => String(row.id) === amulet.activeGemSuitId);
        if (suit && doesGemSuitMatch(tables, suit, socketed.map((gem) => ({ templateId: gem.templateId, level: gem.level })))) {
          if (suit.property_name && typeof suit.property_value === 'number') {
            addTechParamToPercentage(percentage, suit.property_name, suit.property_value);
          }
          // 宝石套装按品质档位附带小幅增伤（与 p7 同源：品质越高加成越大）
          percentage.dmgBonus = (percentage.dmgBonus ?? 0) + (suit.quality ?? 2) * 0.005;
        }
      }
      // S0-1：护符自身神铸特技（按当前阶位取 idsuit_effectN 对应的 gem_suits 词条，口径同法宝词条）
      const amuletSelf = getAmuletAttributeBonuses(tables, {
        templateId: amulet.templateId,
        rank: amulet.rank,
        specialId: amulet.specialId,
      });
      for (const bonus of amuletSelf.flatBonuses) addFlat(bonus.stat, bonus.value);
      Object.assign(percentage, mergeWp10Percentage(percentage, amuletSelf.percentageBonuses));
    }

    const heroRunes = input.runes
      .filter((row) => row.equippedHeroId === heroId)
      .map((row) => ({ runeType: row.runeType, rank: row.rank }));
    const runeSet = resolveActiveWp10RuneSet(tables, heroRunes);
    if (runeSet) {
      const damage = runeSet.bonuses.find((entry) => entry.spec === 16)?.param ?? runeSet.bonuses[0]?.param ?? 0;
      const guard = runeSet.bonuses.find((entry) => entry.spec === 17)?.param ?? runeSet.bonuses[1]?.param ?? 0;
      percentage.dmgBonus = (percentage.dmgBonus ?? 0) + damage / 100;
      percentage.dmgReduction = (percentage.dmgReduction ?? 0) + guard / 100;
    }

    // S0-2：法宝自身词条加成（每名武将至多 1 件已穿戴法宝；等级决定已生效的词条行）
    const artifact = input.artifacts.find((row) => row.equippedHeroId === heroId);
    if (artifact) {
      // R3-B：法宝锻造等级 forgeLevel 通过 artifact_forge_levels.bonus_pct 放大自身词条加成
      const artifactBonuses = getArtifactAttributeBonuses(tables, artifact.templateId, artifact.level, artifact.forgeLevel);
      for (const bonus of artifactBonuses.flatBonuses) addFlat(bonus.stat, bonus.value);
      Object.assign(percentage, mergeWp10Percentage(percentage, artifactBonuses.percentageBonuses));
    }

    const finalPercentage = mergeWp10Percentage(percentage, tech.percentage);
    const flatBonuses = [...flatMap.entries()]
      .filter(([, value]) => value > 0)
      .map(([stat, value]) => ({ stat, value }))
      .sort((a, b) => a.stat.localeCompare(b.stat));
    bonusesByHeroId.set(heroId, {
      flatBonuses: flatBonuses as Wp10ComputedBonusSummary['flatBonuses'],
      percentageBonuses: normalizeWp10Percentage(finalPercentage) as Wp10ComputedBonusSummary['percentageBonuses'],
      activeSetIds: activation.activeSetIds,
      specialityIds,
      heroicWill: activation.activeSetIds.includes(4),
    });
  }
  return { bonusesByHeroId, activeSetsByHeroId, heroicWillHeroIds };
}

export async function loadWp10HeroBonusesMap(
  repos: Repositories,
  tablesDir: string,
  playerId: string,
  options?: Wp10EnhanceBonusOptions,
): Promise<Map<string, Wp10ComputedBonusSummary>> {
  try {
    const tables = await loadWp10Tables(tablesDir);
    const [equipment, amulets, artifacts, gems, runes, techNodes, heroes] = await Promise.all([
      repos.wp10.equipment.listByPlayer(playerId),
      repos.wp10.amulets.listByPlayer(playerId),
      repos.wp10.artifacts.listByPlayer(playerId),
      repos.wp10.gems.listByPlayer(playerId),
      repos.wp10.runes.listByPlayer(playerId),
      repos.wp10.techNodes.listByPlayer(playerId),
      repos.heroes.listByPlayer(playerId),
    ]);
    const techLevels: Record<string, number> = {};
    for (const row of techNodes) {
      if (row.level > 0) techLevels[String(row.nodeId)] = row.level;
    }
    const heroIds = new Set<string>(heroes.map((hero) => hero.id));
    for (const list of [equipment, amulets, artifacts, runes]) {
      for (const row of list) {
        if (row.equippedHeroId) heroIds.add(row.equippedHeroId);
      }
    }
    const result = computeWp10Bonuses(tables, {
      heroIds: [...heroIds],
      equipment,
      amulets,
      artifacts,
      gems,
      runes,
      techLevels,
      equipEnhancePct: options?.equipEnhancePct,
    });
    return result.bonusesByHeroId;
  } catch {
    return new Map();
  }
}

export async function buildWp10PlayerState(
  repos: Repositories,
  tables: Wp10Tables,
  playerId: string,
  now: number,
  options?: Wp10EnhanceBonusOptions,
): Promise<Wp10PlayerState> {
  await ensureWp10Starter(repos, tables, playerId, now);
  const techSettled = await settleTechQueue(repos, tables, playerId, now);
  const [equipment, amulets, artifacts, gems, runes, techNodes, techStateRow, heroes, enchantStateRow, runeSlotRows, inventoryRows] = await Promise.all([
    repos.wp10.equipment.listByPlayer(playerId),
    repos.wp10.amulets.listByPlayer(playerId),
    repos.wp10.artifacts.listByPlayer(playerId),
    repos.wp10.gems.listByPlayer(playerId),
    repos.wp10.runes.listByPlayer(playerId),
    repos.wp10.techNodes.listByPlayer(playerId),
    repos.wp10.techState.findByPlayer(playerId),
    repos.heroes.listByPlayer(playerId),
    repos.wp10.enchantState.findByPlayer(playerId),
    repos.wp10.runeSlots.listByPlayer(playerId),
    repos.inventory.listByPlayer(playerId),
  ]);
  const playerRow = await repos.players.findById(playerId);
  const enchantStateForView = await ensureEnchantDayState(repos, tables, playerId, now);
  const techLevels: Record<string, number> = {};
  for (const row of techNodes) {
    if (row.level > 0) techLevels[String(row.nodeId)] = row.level;
  }
  const heroIds = new Set<string>(heroes.map((hero) => hero.id));
  for (const list of [equipment, amulets, artifacts, runes]) {
    for (const row of list) {
      if (row.equippedHeroId) heroIds.add(row.equippedHeroId);
    }
  }
  const bonus = computeWp10Bonuses(tables, {
    heroIds: [...heroIds],
    equipment,
    amulets,
    artifacts,
    gems,
    runes,
    techLevels,
    equipEnhancePct: options?.equipEnhancePct,
  });
  const techBonus = computeTechTreeBonuses(tables, techLevels);
  const bonusesByHeroId: Record<string, Wp10ComputedBonusSummary> = {};
  for (const [heroId, summary] of bonus.bonusesByHeroId.entries()) bonusesByHeroId[heroId] = summary;
  const queueSlots = techStateRow?.queueSlots ?? 1;
  const queueBuys = techStateRow?.queueBuys ?? 0;
  const cdClearCount = techStateRow?.cdClearCount ?? 0;
  return {
    playerId,
    equipment: equipment.map(toEquipmentView),
    amulets: amulets.map((row) => toAmuletView(tables, row, gems)),
    artifacts: artifacts.map((row) => toArtifactView(tables, row)),
    gems: gems.map((row) => toGemView(tables, row)),
    runes: runes.map(toRuneView),
    materials: summarizeInventory(inventoryRows),
    enchant: buildEnchantView(tables, enchantStateForView, inventoryRows, playerRow?.vipLevel ?? 0, now),
    runeSlots: runeSlotRows,
    techNodes: techLevels,
    techQueue: techSettled.queue,
    techQueueSlots: queueSlots,
    techQueueBuys: queueBuys,
    techCdClearCount: cdClearCount,
    techTotalLevels: techBonus.totalLevels,
    techPercentageBonuses: normalizeWp10Percentage(techBonus.percentage) as Wp10ComputedBonusSummary['percentageBonuses'],
    activeSetsByHeroId: bonus.activeSetsByHeroId,
    heroicWillHeroIds: bonus.heroicWillHeroIds,
    bonusesByHeroId,
  };
}

/* -------------------------------------------------------------------------- */
/* 5. 装备：炼化 / 批量炼化 / 兑换 / 穿戴 / 套装查询                            */
/* -------------------------------------------------------------------------- */

export interface Wp10ActionOutcome {
  message: string;
  result?: Record<string, unknown>;
}

export async function forgeEquipment(
  repos: Repositories,
  tables: Wp10Tables,
  playerId: string,
  input: { equipmentId: string; lockCount?: number },
  now: number,
  nextRandom: () => number,
): Promise<Wp10ActionOutcome> {
  const row = await repos.wp10.equipment.findById(playerId, input.equipmentId);
  if (!row) throw appError('NOT_FOUND', '装备不存在', { equipmentId: input.equipmentId });
  if (row.locked) throw appError('CONFLICT', '已锁定装备不可炼化');
  if (row.forgeLevel >= WP10_TECH_MAX_FORGE_LEVEL) throw appError('CONFLICT', '装备已达最高炼化等级');
  const roll = nextRandom();
  const outcome = resolveEquipmentForgeAttempt(tables, {
    rank: row.rank,
    currentLevel: row.forgeLevel,
    ...(input.lockCount !== undefined ? { lockCount: input.lockCount } : {}),
    roll,
  });
  if (outcome.success && row.forgeLevel >= outcome.maxLevel) {
    throw appError('CONFLICT', '装备已达到最高炼化等级');
  }
  // R3-B：玄铁炼化消耗玄铁（forge_material_costs 按装备品阶 rank 配置，不足报错）
  const materialCost = getEquipmentForgeMaterialCost(tables, row.rank);
  if (materialCost) {
    await consumeMaterial(repos, playerId, materialCost.materialId, materialCost.count, now);
  }
  await chargePlayer(repos, playerId, { copper: outcome.copperCost + (materialCost?.copper ?? 0) }, now);
  let specialityId = row.specialityId;
  if (outcome.success && specialityId === null) {
    const speciality = rollEquipmentSpeciality(tables, row.equipmentType, nextRandom());
    specialityId = speciality?.idspeciality ?? null;
  }
  await repos.wp10.equipment.update(playerId, row.id, {
    forgeLevel: outcome.newLevel,
    forgeExp: row.forgeExp + outcome.expAdded,
    specialityId,
    updatedAt: now,
  });
  return {
    message: outcome.success ? '玄铁炼化成功' : '玄铁炼化未触发突破，已累积炼化经验',
    result: {
      kind: 'forge',
      equipmentId: row.id,
      success: outcome.success,
      chance: outcome.successChance,
      copperCost: outcome.copperCost,
      expGain: outcome.expAdded,
      newLevel: outcome.newLevel,
      specialityId,
      materialId: materialCost?.materialId ?? null,
      materialCount: materialCost?.count ?? 0,
    },
  };
}

export async function batchForgeEquipment(
  repos: Repositories,
  tables: Wp10Tables,
  playerId: string,
  input: { equipmentIds: readonly string[]; lockCount?: number },
  now: number,
  nextRandom: () => number,
): Promise<Wp10ActionOutcome> {
  const unique = [...new Set(input.equipmentIds)];
  if (unique.length !== input.equipmentIds.length) {
    throw appError('VALIDATION_ERROR', '批量炼化列表包含重复装备');
  }
  const results: Array<Record<string, unknown>> = [];
  for (const equipmentId of unique) {
    const outcome = await forgeEquipment(
      repos,
      tables,
      playerId,
      { equipmentId, ...(input.lockCount !== undefined ? { lockCount: input.lockCount } : {}) },
      now,
      nextRandom,
    );
    results.push(outcome.result ?? { equipmentId });
  }
  const successes = results.filter((entry) => entry.success === true).length;
  return {
    message: `批量炼化完成：${successes}/${results.length} 件突破`,
    result: { kind: 'batch-forge', count: results.length, successes, batch: results },
  };
}

/** 玄铁兑换：回收未穿戴/未锁定的装备，返还 `equipment_forge_prices.price + forgeLevel × 100` 铜钱。 */
export async function exchangeForgeEquipment(
  repos: Repositories,
  tables: Wp10Tables,
  playerId: string,
  input: { equipmentId: string },
  now: number,
): Promise<Wp10ActionOutcome> {
  const row = await repos.wp10.equipment.findById(playerId, input.equipmentId);
  if (!row) throw appError('NOT_FOUND', '装备不存在');
  if (row.locked) throw appError('CONFLICT', '已锁定装备不可兑换');
  if (row.equippedHeroId) throw appError('CONFLICT', '已穿戴装备不可兑换');
  const base = tables.equipment_forge_prices[0]?.price ?? 0;
  const copper = base + row.forgeLevel * 100;
  await repos.wp10.equipment.remove(playerId, row.id);
  await grantPlayer(repos, playerId, { copper }, now);
  return {
    message: '玄铁兑换完成',
    result: { kind: 'forge-exchange', equipmentId: row.id, copperGain: copper },
  };
}

export async function equipWp10Equipment(
  repos: Repositories,
  playerId: string,
  input: { equipmentId: string; heroId: string | null },
  now: number,
): Promise<Wp10ActionOutcome> {
  const row = await repos.wp10.equipment.findById(playerId, input.equipmentId);
  if (!row) throw appError('NOT_FOUND', '装备不存在');
  if (input.heroId !== null) {
    await requireOwnedHero(repos, playerId, input.heroId);
    await repos.wp10.equipment.clearHeroSlot(playerId, input.heroId, row.slot, now);
  }
  await repos.wp10.equipment.update(playerId, row.id, { equippedHeroId: input.heroId, updatedAt: now });
  return {
    message: input.heroId ? '装备已穿戴' : '装备已卸下',
    result: { kind: 'equipment-equip', equipmentId: row.id, heroId: input.heroId },
  };
}

export function buildEquipmentSetsResponse(
  tables: Wp10Tables,
  state?: Pick<Wp10PlayerState, 'equipment' | 'activeSetsByHeroId'>,
): {
  sets: Array<{
    setId: number;
    specialityId?: number;
    name: string;
    description: string;
    requiredPieces: number;
    flatBonuses: Wp10ComputedBonusSummary['flatBonuses'];
    percentageBonuses: Wp10ComputedBonusSummary['percentageBonuses'];
    heroicWill: boolean;
  }>;
  activeSetsByHeroId: Record<string, number[]>;
  equippedCountBySet: Record<string, number>;
} {
  const equippedCountBySet: Record<string, number> = {};
  for (const row of state?.equipment ?? []) {
    if (!row.equippedHeroId || row.setId <= 0) continue;
    const key = String(row.setId);
    equippedCountBySet[key] = (equippedCountBySet[key] ?? 0) + 1;
  }
  const sets = listEquipmentSetEffects(tables).map((effect) => ({
    setId: effect.setId,
    ...(effect.specialityId !== null ? { specialityId: effect.specialityId } : {}),
    name: effect.name,
    description: effect.description,
    requiredPieces: effect.requiredPieces,
    flatBonuses: effect.flatBonuses,
    percentageBonuses: normalizeWp10Percentage(effect.percentageBonuses) as Wp10ComputedBonusSummary['percentageBonuses'],
    heroicWill: effect.heroicWill,
  }));
  return {
    sets,
    activeSetsByHeroId: state?.activeSetsByHeroId ?? {},
    equippedCountBySet,
  };
}

export function buildEquipmentSpecialityPreview(tables: Wp10Tables, equipmentType: number): {
  equipmentType: number;
  specialities: ReturnType<typeof resolveEquipmentSpecialities>;
} {
  const pool = tables.equipment_specialitys
    .filter((row) => row.idequipment_type === equipmentType)
    .map((row) => row.idspeciality);
  return {
    equipmentType,
    specialities: resolveEquipmentSpecialities(tables, pool),
  };
}

/* -------------------------------------------------------------------------- */
/* 6. 护符                                                                     */
/* -------------------------------------------------------------------------- */

async function requireAmulet(repos: Repositories, playerId: string, amuletId: string): Promise<Wp10AmuletRow> {
  const row = await repos.wp10.amulets.findById(playerId, amuletId);
  if (!row) throw appError('NOT_FOUND', '护符不存在', { amuletId });
  return row;
}

export async function exchangeAmulet(
  repos: Repositories,
  tables: Wp10Tables,
  playerId: string,
  input: { templateId: number },
  now: number,
): Promise<Wp10ActionOutcome> {
  const quote = getAmuletExchangeQuote(tables, input.templateId);
  if (!quote) throw appError('NOT_FOUND', '护符模板不存在', { templateId: input.templateId });
  const tool = getAmuletForgeToolCost(tables, 'exchange');
  if (tool) await consumeMaterial(repos, playerId, tool.materialId, tool.count, now);
  await chargePlayer(repos, playerId, { copper: quote.copper + (tool?.copper ?? 0) }, now);
  const id = randomUUID();
  await repos.wp10.amulets.insert({
    id,
    playerId,
    templateId: quote.templateId,
    name: quote.name,
    quality: quote.quality,
    rank: 1,
    socketOpens: 0,
    forgeCount: 0,
    specialId: null,
    activeGemSuitId: null,
    equippedHeroId: null,
    createdAt: now,
    updatedAt: now,
  });
  return {
    message: '护符兑换成功',
    result: {
      kind: 'amulet-exchange',
      amuletId: id,
      copperCost: quote.copper + (tool?.copper ?? 0),
      materialId: tool?.materialId ?? null,
      materialCount: tool?.count ?? 0,
    },
  };
}

export async function openAmuletSlot(
  repos: Repositories,
  tables: Wp10Tables,
  playerId: string,
  amuletId: string,
  now: number,
): Promise<Wp10ActionOutcome> {
  const row = await requireAmulet(repos, playerId, amuletId);
  const maxSockets = getAmuletMaxSockets(tables, row.templateId);
  if (row.socketOpens >= maxSockets) throw appError('CONFLICT', '护符槽位已全部开启');
  const quote = getAmuletSlotOpenQuote(tables, row.socketOpens + 1);
  if (!quote) throw appError('CONFLICT', '没有更多可开启的护符槽位');
  const tool = getAmuletForgeToolCost(tables, 'slot_open');
  if (tool) await consumeMaterial(repos, playerId, tool.materialId, tool.count, now);
  const copperCost = quote.copper + (tool?.copper ?? 0);
  await chargePlayer(repos, playerId, { copper: copperCost }, now, { minVipLevel: quote.vipRequired });
  await repos.wp10.amulets.update(playerId, row.id, { socketOpens: row.socketOpens + 1, updatedAt: now });
  return {
    message: '护符槽位开启成功',
    result: {
      kind: 'amulet-slot-open',
      amuletId: row.id,
      socketOpens: row.socketOpens + 1,
      copperCost,
      materialId: tool?.materialId ?? null,
      materialCount: tool?.count ?? 0,
    },
  };
}

export async function forgeAmulet(
  repos: Repositories,
  tables: Wp10Tables,
  playerId: string,
  amuletId: string,
  now: number,
): Promise<Wp10ActionOutcome> {
  const row = await requireAmulet(repos, playerId, amuletId);
  const quote = getAmuletForgeQuote(tables, { templateId: row.templateId, quality: row.quality, rank: row.rank });
  if (!quote) throw appError('CONFLICT', '护符已达最高阶位');
  const tool = getAmuletForgeToolCost(tables, 'forge');
  if (tool) await consumeMaterial(repos, playerId, tool.materialId, tool.count, now);
  const copperCost = quote.copper + (tool?.copper ?? 0);
  await chargePlayer(repos, playerId, { copper: copperCost }, now);
  await repos.wp10.amulets.update(playerId, row.id, {
    rank: quote.nextRank,
    forgeCount: row.forgeCount + 1,
    specialId: quote.specialId ?? row.specialId,
    updatedAt: now,
  });
  return {
    message: '护符神铸成功',
    result: {
      kind: 'amulet-forge',
      amuletId: row.id,
      rank: quote.nextRank,
      copperCost,
      materialId: tool?.materialId ?? null,
      materialCount: tool?.count ?? 0,
      specialId: quote.specialId,
      specialEffectIds: quote.specialEffectIds,
    },
  };
}

/**
 * 11 护符互换（对照原版 CSAmuletSwap_0x4D1{idamulet, idgeneral, slot, swap} → SCAmuletSwap）：
 * 把护符移到目标武将；若目标武将已佩戴其他护符，则两者换位（源武将原本佩戴时接收对方护符，否则对方卸下）。
 */
export async function swapAmulet(
  repos: Repositories,
  playerId: string,
  amuletId: string,
  input: { heroId: string },
  now: number,
): Promise<Wp10ActionOutcome> {
  const row = await requireAmulet(repos, playerId, amuletId);
  await requireOwnedHero(repos, playerId, input.heroId);
  if (row.equippedHeroId === input.heroId) {
    throw appError('CONFLICT', '护符已佩戴在该武将身上', { amuletId, heroId: input.heroId });
  }
  const others = await repos.wp10.amulets.listByPlayer(playerId);
  const targetAmulet = others.find((entry) => entry.equippedHeroId === input.heroId && entry.id !== row.id) ?? null;
  let swappedAmuletId: string | null = null;
  if (targetAmulet) {
    swappedAmuletId = targetAmulet.id;
    const sourceHeroId = row.equippedHeroId;
    await repos.wp10.amulets.update(playerId, targetAmulet.id, {
      equippedHeroId: sourceHeroId ?? null,
      updatedAt: now,
    });
  }
  await repos.wp10.amulets.update(playerId, row.id, { equippedHeroId: input.heroId, updatedAt: now });
  return {
    message: swappedAmuletId ? '护符已互换' : '护符已更换佩戴武将',
    result: { kind: 'amulet-swap', amuletId: row.id, heroId: input.heroId, swappedAmuletId },
  };
}

export async function equipAmulet(
  repos: Repositories,
  playerId: string,
  amuletId: string,
  input: { heroId: string | null },
  now: number,
): Promise<Wp10ActionOutcome> {
  const row = await requireAmulet(repos, playerId, amuletId);
  if (input.heroId !== null) {
    await requireOwnedHero(repos, playerId, input.heroId);
    const all = await repos.wp10.amulets.listByPlayer(playerId);
    for (const other of all) {
      if (other.id !== row.id && other.equippedHeroId === input.heroId) {
        await repos.wp10.amulets.update(playerId, other.id, { equippedHeroId: null, updatedAt: now });
      }
    }
  }
  await repos.wp10.amulets.update(playerId, row.id, { equippedHeroId: input.heroId, updatedAt: now });
  return {
    message: input.heroId ? '护符已装备' : '护符已卸下',
    result: { kind: 'amulet-equip', amuletId: row.id, heroId: input.heroId },
  };
}

export async function disassembleAmulet(
  repos: Repositories,
  tables: Wp10Tables,
  playerId: string,
  amuletId: string,
  now: number,
): Promise<Wp10ActionOutcome> {
  const row = await requireAmulet(repos, playerId, amuletId);
  if (row.equippedHeroId) throw appError('CONFLICT', '请先卸下护符再拆解');
  const gems = await repos.wp10.gems.listByAmulet(playerId, row.id);
  for (const gem of gems) {
    await repos.wp10.gems.update(playerId, gem.id, {
      equippedAmuletId: null,
      socketIndex: null,
      updatedAt: now,
    });
  }
  await repos.wp10.amulets.remove(playerId, row.id);
  const copper = getAmuletDisassembleRefund(tables, row.quality);
  await grantPlayer(repos, playerId, { copper }, now);
  return {
    message: '护符拆解完成',
    result: { kind: 'amulet-disassemble', amuletId: row.id, copperGain: copper, releasedGemIds: gems.map((gem) => gem.id) },
  };
}

export async function activateGemSuit(
  repos: Repositories,
  tables: Wp10Tables,
  playerId: string,
  input: { amuletId: string; suitId: string | null },
  now: number,
): Promise<Wp10ActionOutcome> {
  const row = await requireAmulet(repos, playerId, input.amuletId);
  if (input.suitId === null) {
    await repos.wp10.amulets.update(playerId, row.id, { activeGemSuitId: null, updatedAt: now });
    return { message: '已取消宝石套装激活', result: { kind: 'gem-suit', amuletId: row.id, suitId: null } };
  }
  const suit = tables.gem_suits.find((entry) => String(entry.id) === input.suitId);
  if (!suit) throw appError('NOT_FOUND', '宝石套装不存在', { suitId: input.suitId });
  const gems = await repos.wp10.gems.listByAmulet(playerId, row.id);
  const satisfied = doesGemSuitMatch(
    tables,
    suit,
    gems.map((gem) => ({ templateId: gem.templateId, level: gem.level })),
  );
  if (!satisfied) throw appError('PREREQUISITE_NOT_MET', '镶嵌宝石尚未满足该套装的颜色点数要求');
  await repos.wp10.amulets.update(playerId, row.id, { activeGemSuitId: input.suitId, updatedAt: now });
  return { message: '宝石套装已激活', result: { kind: 'gem-suit', amuletId: row.id, suitId: input.suitId } };
}

/* -------------------------------------------------------------------------- */
/* 7. 法宝                                                                     */
/* -------------------------------------------------------------------------- */

async function requireArtifact(repos: Repositories, playerId: string, artifactId: string): Promise<Wp10ArtifactRow> {
  const row = await repos.wp10.artifacts.findById(playerId, artifactId);
  if (!row) throw appError('NOT_FOUND', '法宝不存在', { artifactId });
  return row;
}

export async function exchangeArtifact(
  repos: Repositories,
  tables: Wp10Tables,
  playerId: string,
  input: { templateId: number },
  now: number,
): Promise<Wp10ActionOutcome> {
  const quote = getArtifactExchangeQuote(tables, input.templateId);
  if (!quote) throw appError('NOT_FOUND', '法宝模板不存在', { templateId: input.templateId });
  await chargePlayer(repos, playerId, { copper: quote.copper }, now);
  const id = randomUUID();
  await repos.wp10.artifacts.insert({
    id,
    playerId,
    templateId: quote.templateId,
    name: quote.name,
    quality: quote.quality,
    level: 1,
    exp: 0,
    forgeLevel: 0,
    equippedHeroId: null,
    inheritCount: 0,
    zhihengCount: 0,
    lastZhihengAt: null,
    createdAt: now,
    updatedAt: now,
  });
  return { message: '法宝兑换成功', result: { kind: 'artifact-exchange', artifactId: id, copperCost: quote.copper } };
}

export async function upgradeArtifact(
  repos: Repositories,
  tables: Wp10Tables,
  playerId: string,
  artifactId: string,
  now: number,
): Promise<Wp10ActionOutcome> {
  const row = await requireArtifact(repos, playerId, artifactId);
  const quote = getArtifactUpgradeQuote(tables, row.level);
  if (!quote) throw appError('CONFLICT', '法宝已达最高等级');
  await chargePlayer(repos, playerId, { copper: quote.copper, spirit: quote.spirit }, now);
  await repos.wp10.artifacts.update(playerId, row.id, { level: quote.targetLevel, exp: 0, updatedAt: now });
  return {
    message: '法宝升级成功',
    result: { kind: 'artifact-upgrade', artifactId: row.id, level: quote.targetLevel, copperCost: quote.copper, spiritCost: quote.spirit },
  };
}

export async function downgradeArtifact(
  repos: Repositories,
  tables: Wp10Tables,
  playerId: string,
  artifactId: string,
  now: number,
  useGold = false,
): Promise<Wp10ActionOutcome> {
  const row = await requireArtifact(repos, playerId, artifactId);
  const quote = getArtifactDowngradeQuote(tables.artifact_upgrades, tables.artifactDowngrade, row.level);
  if (!quote) throw appError('CONFLICT', '1 级法宝无法降级');
  const refund = resolveArtifactDowngradeRefund(quote, useGold);
  if (refund.goldCost > 0) {
    await chargePlayer(repos, playerId, { gold: refund.goldCost }, now, {
      productKind: 'wp10_artifact_downgrade',
      productRefId: row.id,
    });
  }
  await repos.wp10.artifacts.update(playerId, row.id, {
    level: quote.targetLevel,
    exp: 0,
    updatedAt: now,
  });
  await grantPlayer(repos, playerId, { copper: refund.copper, spirit: refund.spirit }, now);
  // 文案百分比由配置推导（默认 freeReturnRate=0.9 → 90%），避免配置调整后文案失真
  const freePercent = Math.round(tables.artifactDowngrade.freeReturnRate * 100);
  return {
    message: useGold
      ? `法宝降级完成，已消耗 ${refund.goldCost} 元宝全额返还材料`
      : `法宝降级完成，已返还 ${freePercent}% 材料`,
    result: {
      kind: 'artifact-downgrade',
      artifactId: row.id,
      level: quote.targetLevel,
      fromLevel: quote.currentLevel,
      useGold,
      goldCost: refund.goldCost,
      refundCopper: refund.copper,
      refundSpirit: refund.spirit,
    },
  };
}

export async function inheritArtifact(
  repos: Repositories,
  tables: Wp10Tables,
  playerId: string,
  targetArtifactId: string,
  input: { sourceArtifactId: string },
  now: number,
): Promise<Wp10ActionOutcome> {
  if (targetArtifactId === input.sourceArtifactId) {
    throw appError('VALIDATION_ERROR', '继承来源与目标不能是同一件法宝');
  }
  const target = await requireArtifact(repos, playerId, targetArtifactId);
  const source = await requireArtifact(repos, playerId, input.sourceArtifactId);
  const quote = getArtifactInheritQuote(tables, source.level);
  await chargePlayer(repos, playerId, { copper: quote.copper, spirit: quote.spirit }, now);
  await repos.wp10.artifacts.update(playerId, target.id, {
    level: source.level,
    exp: source.exp,
    inheritCount: target.inheritCount + 1,
    updatedAt: now,
  });
  await repos.wp10.artifacts.update(playerId, source.id, { level: 1, exp: 0, updatedAt: now });
  return {
    message: '法宝继承完成',
    result: {
      kind: 'artifact-inherit',
      targetArtifactId: target.id,
      sourceArtifactId: source.id,
      level: source.level,
      copperCost: quote.copper,
      spiritCost: quote.spirit,
    },
  };
}

export async function zhihengArtifact(
  repos: Repositories,
  tables: Wp10Tables,
  playerId: string,
  artifactId: string,
  now: number,
): Promise<Wp10ActionOutcome> {
  const quote = getArtifactZhihengQuote(tables);
  if (!quote) throw appError('NOT_FOUND', '法宝制衡配置缺失');
  const row = await requireArtifact(repos, playerId, artifactId);
  if (row.lastZhihengAt !== null && now - row.lastZhihengAt < quote.cooldownMs) {
    throw appError('CONFLICT', '法宝制衡冷却中', {
      remainingMs: quote.cooldownMs - (now - row.lastZhihengAt),
    });
  }
  await chargePlayer(repos, playerId, { gold: quote.gold }, now, {
    productKind: 'wp10_artifact_zhiheng',
    productRefId: artifactId,
  });
  await repos.wp10.artifacts.update(playerId, row.id, {
    zhihengCount: row.zhihengCount + 1,
    lastZhihengAt: now,
    forgeLevel: 0,
    updatedAt: now,
  });
  return {
    message: '法宝制衡重铸完成',
    result: { kind: 'artifact-zhiheng', artifactId: row.id, goldCost: quote.gold, zhihengCount: row.zhihengCount + 1 },
  };
}

export async function equipArtifact(
  repos: Repositories,
  playerId: string,
  artifactId: string,
  input: { heroId: string | null },
  now: number,
): Promise<Wp10ActionOutcome> {
  const row = await requireArtifact(repos, playerId, artifactId);
  if (input.heroId !== null) {
    await requireOwnedHero(repos, playerId, input.heroId);
    const all = await repos.wp10.artifacts.listByPlayer(playerId);
    for (const other of all) {
      if (other.id !== row.id && other.equippedHeroId === input.heroId) {
        await repos.wp10.artifacts.update(playerId, other.id, { equippedHeroId: null, updatedAt: now });
      }
    }
  }
  await repos.wp10.artifacts.update(playerId, row.id, { equippedHeroId: input.heroId, updatedAt: now });
  return {
    message: input.heroId ? '法宝已装备' : '法宝已卸下',
    result: { kind: 'artifact-equip', artifactId: row.id, heroId: input.heroId },
  };
}

/**
 * 12 法宝材料兑换：用铜钱换取法宝精魄（artifact_material_exchange 表配置单价与数量）。
 */
export async function exchangeArtifactMaterial(
  repos: Repositories,
  tables: Wp10Tables,
  playerId: string,
  input: { count?: number },
  now: number,
): Promise<Wp10ActionOutcome> {
  const quote = getArtifactMaterialExchangeQuote(tables);
  if (!quote) throw appError('NOT_FOUND', '法宝材料兑换配置缺失');
  const count = input.count ?? 1;
  if (!Number.isInteger(count) || count < 1 || count > 99) {
    throw appError('VALIDATION_ERROR', '兑换批次必须为 1..99 的整数', { count: input.count });
  }
  const batches = count;
  const totalCopper = quote.copper * batches;
  const totalQuantity = quote.quantity * batches;
  await chargePlayer(repos, playerId, { copper: totalCopper }, now);
  await grantMaterial(repos, playerId, quote.materialId, totalQuantity, now);
  return {
    message: '法宝材料兑换成功',
    result: {
      kind: 'artifact-material-exchange',
      materialId: quote.materialId,
      quantity: totalQuantity,
      copperCost: totalCopper,
    },
  };
}

/**
 * 12 法宝锻造：消耗法宝精魄 + 铜钱提升 forgeLevel（上限由 artifact_forge_levels 配置，
 * 每级 bonus_pct 放大法宝自身词条加成，直接进入 computeWp10Bonuses）。
 */
export async function forgeArtifact(
  repos: Repositories,
  tables: Wp10Tables,
  playerId: string,
  artifactId: string,
  now: number,
): Promise<Wp10ActionOutcome> {
  const row = await requireArtifact(repos, playerId, artifactId);
  const quote = getArtifactForgeQuote(tables, row.forgeLevel);
  if (!quote) throw appError('CONFLICT', '法宝已达最高锻造等级');
  await consumeMaterial(repos, playerId, quote.materialId, quote.count, now);
  await chargePlayer(repos, playerId, { copper: quote.copper }, now);
  await repos.wp10.artifacts.update(playerId, row.id, { forgeLevel: quote.nextForgeLevel, updatedAt: now });
  return {
    message: '法宝锻造成功',
    result: {
      kind: 'artifact-forge',
      artifactId: row.id,
      forgeLevel: quote.nextForgeLevel,
      previousForgeLevel: quote.currentForgeLevel,
      bonusPct: quote.nextBonusPct,
      materialId: quote.materialId,
      materialCount: quote.count,
      copperCost: quote.copper,
    },
  };
}

/* -------------------------------------------------------------------------- */
/* 8. 宝石                                                                     */
/* -------------------------------------------------------------------------- */

async function requireGem(repos: Repositories, playerId: string, gemId: string): Promise<Wp10GemRow> {
  const row = await repos.wp10.gems.findById(playerId, gemId);
  if (!row) throw appError('NOT_FOUND', '宝石不存在', { gemId });
  return row;
}

export async function trainGem(
  repos: Repositories,
  tables: Wp10Tables,
  playerId: string,
  gemId: string,
  input: { trainId?: number },
  now: number,
): Promise<Wp10ActionOutcome> {
  const row = await requireGem(repos, playerId, gemId);
  const quote = getGemTrainQuote(tables, input.trainId);
  if (!quote) throw appError('NOT_FOUND', '宝石培养档位不存在');
  if (row.level >= 10) throw appError('CONFLICT', '宝石已满级');
  // R3-B：宝石培养消耗宝石精华（gem_train_materials 按当前等级配置数量）
  const material = getGemTrainMaterial(tables, row.level);
  if (material) await consumeMaterial(repos, playerId, material.materialId, material.count, now);
  await chargePlayer(repos, playerId, { copper: quote.copper }, now);
  const result = applyGemExp(tables, { quality: row.quality, level: row.level, exp: row.exp, gain: quote.expGain });
  await repos.wp10.gems.update(playerId, row.id, { level: result.level, exp: result.exp, updatedAt: now });
  return {
    message: result.levelsGained > 0 ? `宝石提升至 Lv.${result.level}` : '宝石培养完成',
    result: {
      kind: 'gem-train',
      gemId: row.id,
      trainId: quote.trainId,
      copperCost: quote.copper,
      expGain: quote.expGain,
      materialId: material?.materialId ?? null,
      materialCount: material?.count ?? 0,
      level: result.level,
      exp: result.exp,
      levelsGained: result.levelsGained,
    },
  };
}

export async function placeGem(
  repos: Repositories,
  playerId: string,
  gemId: string,
  input: { amuletId: string; socketIndex: number },
  now: number,
): Promise<Wp10ActionOutcome> {
  const gem = await requireGem(repos, playerId, gemId);
  const amulet = await requireAmulet(repos, playerId, input.amuletId);
  if (input.socketIndex < 0 || input.socketIndex >= amulet.socketOpens) {
    throw appError('PREREQUISITE_NOT_MET', '目标护符槽位尚未开启', {
      socketIndex: input.socketIndex,
      socketOpens: amulet.socketOpens,
    });
  }
  const occupant = await repos.wp10.gems.findBySocket(playerId, amulet.id, input.socketIndex);
  if (occupant && occupant.id !== gem.id) {
    await repos.wp10.gems.update(playerId, occupant.id, {
      equippedAmuletId: null,
      socketIndex: null,
      updatedAt: now,
    });
  }
  await repos.wp10.gems.update(playerId, gem.id, {
    equippedAmuletId: amulet.id,
    socketIndex: input.socketIndex,
    updatedAt: now,
  });
  return {
    message: occupant && occupant.id !== gem.id ? '宝石镶嵌成功，原槽位宝石已卸下' : '宝石镶嵌成功',
    result: {
      kind: 'gem-place',
      gemId: gem.id,
      amuletId: amulet.id,
      socketIndex: input.socketIndex,
      swappedGemId: occupant && occupant.id !== gem.id ? occupant.id : null,
    },
  };
}

export async function unloadGem(
  repos: Repositories,
  playerId: string,
  gemId: string,
  now: number,
): Promise<Wp10ActionOutcome> {
  const gem = await requireGem(repos, playerId, gemId);
  if (!gem.equippedAmuletId) throw appError('CONFLICT', '宝石未镶嵌在护符中');
  await repos.wp10.gems.update(playerId, gem.id, { equippedAmuletId: null, socketIndex: null, updatedAt: now });
  return {
    message: '宝石已卸下',
    result: { kind: 'gem-unload', gemId: gem.id, amuletId: gem.equippedAmuletId },
  };
}

export async function disassembleGem(
  repos: Repositories,
  tables: Wp10Tables,
  playerId: string,
  gemId: string,
  now: number,
): Promise<Wp10ActionOutcome> {
  const gem = await requireGem(repos, playerId, gemId);
  if (getGemColor(tables, gem.templateId) === WP10_ORANGE_GEM_COLOR) {
    throw appError('CONFLICT', '煌彩宝石需使用橙宝石摘除');
  }
  if (gem.equippedAmuletId) throw appError('CONFLICT', '请先卸下宝石再拆解');
  const copper = getGemDisassembleRefund(tables, gem.quality, gem.level);
  // R3-B：宝石拆解产出的宝石碎片（gem_disassemble_materials 按品质配置数量）
  const material = getGemDisassembleMaterial(tables, gem.quality);
  await repos.wp10.gems.remove(playerId, gem.id);
  await grantPlayer(repos, playerId, { copper }, now);
  if (material) await grantMaterial(repos, playerId, material.materialId, material.count, now);
  return {
    message: '宝石拆解完成',
    result: {
      kind: 'gem-disassemble',
      gemId: gem.id,
      copperGain: copper,
      materialId: material?.materialId ?? null,
      materialCount: material?.count ?? 0,
    },
  };
}

/**
 * 橙宝石（煌彩）摘除（原版 AmuletUI.cs `cs_remove_orange_gem` / `canOrangeGemDisassembly`）：
 * 仅煌彩宝石、须未镶嵌、且背包内未镶嵌的煌彩宝石数量达到阈值（原版 > 8，即 ≥ 9）时可摘除；
 * 免费返还 `成长值 × 5` 宝石碎片，消耗 10 元宝返还 `成长值 × 6.5` 宝石碎片（向下取整），不返还精华。
 */
export async function removeOrangeGem(
  repos: Repositories,
  tables: Wp10Tables,
  playerId: string,
  gemId: string,
  useGold: boolean,
  now: number,
): Promise<Wp10ActionOutcome> {
  const gem = await requireGem(repos, playerId, gemId);
  if (getGemColor(tables, gem.templateId) !== WP10_ORANGE_GEM_COLOR) {
    throw appError('VALIDATION_ERROR', '仅煌彩宝石可进行橙宝石摘除');
  }
  if (gem.equippedAmuletId) throw appError('CONFLICT', '请先卸下宝石再摘除');
  const config = tables.orangeGemRemove;
  const owned = await repos.wp10.gems.listByPlayer(playerId);
  // 原版按背包内未镶嵌的煌彩宝石计数（已镶嵌在护符上的不计入“持有 > 8 颗”）
  const orangeCount = owned.filter(
    (entry) => !entry.equippedAmuletId && getGemColor(tables, entry.templateId) === WP10_ORANGE_GEM_COLOR,
  ).length;
  if (orangeCount < config.minOwnedCount) {
    throw appError('PREREQUISITE_NOT_MET', `需持有至少 ${config.minOwnedCount} 颗未镶嵌的煌彩宝石才可摘除（当前 ${orangeCount} 颗）`);
  }
  const quote = getOrangeGemRemoveQuote(
    tables.gem_grows,
    config,
    { quality: gem.quality, level: gem.level, exp: gem.exp },
    useGold,
  );
  if (quote.goldCost > 0) {
    await chargePlayer(repos, playerId, { gold: quote.goldCost }, now, {
      productKind: 'wp10_orange_gem_remove',
      productRefId: gem.id,
    });
  }
  await repos.wp10.gems.remove(playerId, gem.id);
  if (quote.shards > 0) await grantMaterial(repos, playerId, 'gem_shard', quote.shards, now);
  return {
    message: useGold && quote.goldCost > 0
      ? `橙宝石摘除完成，消耗 ${quote.goldCost} 元宝，获得宝石碎片 ×${quote.shards}`
      : `橙宝石摘除完成，获得宝石碎片 ×${quote.shards}`,
    result: {
      kind: 'orange-gem-remove',
      gemId: gem.id,
      useGold,
      goldCost: quote.goldCost,
      growValue: quote.growValue,
      materialId: 'gem_shard',
      materialCount: quote.shards,
    },
  };
}

/**
 * 09 宝石合成：消耗宝石精华（原版 cost_type=46）+ 铜钱，按品质从 gem_templates 池中确定性产出一枚 Lv.1 宝石。
 */
export async function synthesizeGem(
  repos: Repositories,
  tables: Wp10Tables,
  playerId: string,
  input: { quality: number },
  now: number,
  nextRandom: () => number,
): Promise<Wp10ActionOutcome> {
  const recipe = getGemSynthesisRecipe(tables, input.quality);
  if (!recipe) throw appError('NOT_FOUND', '宝石合成配方不存在', { quality: input.quality });
  const pool = tables.gem_templates
    .filter((row) => row.quality === recipe.quality)
    .sort((a, b) => a.id - b.id);
  if (pool.length === 0) throw appError('CONFLICT', '该品质暂无可合成宝石');
  await consumeMaterial(repos, playerId, recipe.materialId, recipe.count, now);
  await chargePlayer(repos, playerId, { copper: recipe.copper }, now);
  const idx = Math.min(pool.length - 1, Math.max(0, Math.floor(nextRandom() * pool.length)));
  const template = pool[idx] ?? pool[0]!;
  const id = randomUUID();
  await repos.wp10.gems.insert({
    id,
    playerId,
    templateId: template.id,
    name: buildGemName(tables, template.id),
    quality: template.quality,
    level: 1,
    exp: 0,
    equippedAmuletId: null,
    socketIndex: null,
    createdAt: now,
    updatedAt: now,
  });
  return {
    message: '宝石合成成功',
    result: {
      kind: 'gem-synthesize',
      gemId: id,
      templateId: template.id,
      quality: template.quality,
      materialId: recipe.materialId,
      materialCount: recipe.count,
      copperCost: recipe.copper,
    },
  };
}
/* -------------------------------------------------------------------------- */
/* 9. 符石                                                                     */
/* -------------------------------------------------------------------------- */

async function requireRune(repos: Repositories, playerId: string, runeId: string): Promise<Wp10RuneRow> {
  const row = await repos.wp10.runes.findById(playerId, runeId);
  if (!row) throw appError('NOT_FOUND', '符石不存在', { runeId });
  return row;
}

export async function fuseRunes(
  repos: Repositories,
  tables: Wp10Tables,
  playerId: string,
  primaryRuneId: string,
  input: { materialRuneIds: readonly string[] },
  now: number,
): Promise<Wp10ActionOutcome> {
  if (input.materialRuneIds.length !== 1) {
    throw appError('VALIDATION_ERROR', '符石合成需要恰好 1 个材料符石（二合一）');
  }
  const materialRuneId = input.materialRuneIds[0]!;
  if (materialRuneId === primaryRuneId) throw appError('VALIDATION_ERROR', '主符石与材料符石不能相同');
  const primary = await requireRune(repos, playerId, primaryRuneId);
  const material = await requireRune(repos, playerId, materialRuneId);
  if (primary.runeType !== material.runeType || primary.rank !== material.rank) {
    throw appError('PREREQUISITE_NOT_MET', '仅同类型同阶符石可合成');
  }
  const quote = getRuneFuseQuote(tables, { runeType: primary.runeType, rank: primary.rank });
  if (!quote) throw appError('CONFLICT', '符石已达最高阶');
  if (quote.targetTemplateId === null) throw appError('INTERNAL_ERROR', '符石下一阶模板缺失');
  // R3-B：符石合成消耗符石碎片（rune_materials.op = fuse）
  const shardCost = getRuneMaterialCost(tables, 'fuse');
  if (shardCost) await consumeMaterial(repos, playerId, shardCost.materialId, shardCost.count, now);
  await chargePlayer(repos, playerId, { copper: quote.copper, spirit: quote.spirit }, now);
  await repos.wp10.runes.remove(playerId, primary.id);
  await repos.wp10.runes.remove(playerId, material.id);
  const newId = randomUUID();
  await repos.wp10.runes.insert({
    id: newId,
    playerId,
    templateId: quote.targetTemplateId,
    runeType: quote.runeType,
    rank: quote.targetRank,
    level: 1,
    equippedHeroId: null,
    slotIndex: null,
    createdAt: now,
    updatedAt: now,
  });
  return {
    message: `符石合成成功：${quote.runeType} 类 ${quote.targetRank} 阶`,
    result: {
      kind: 'rune-fuse',
      runeId: newId,
      runeType: quote.runeType,
      rank: quote.targetRank,
      copperCost: quote.copper,
      spiritCost: quote.spirit,
      materialId: shardCost?.materialId ?? null,
      materialCount: shardCost?.count ?? 0,
    },
  };
}

/**
 * 10 符石开孔：按 rune_slot_rules 解锁额外符石槽位（基础槽位之外，最多 maxSlots 个）。
 */
export async function openRuneSlot(
  repos: Repositories,
  tables: Wp10Tables,
  playerId: string,
  input: { slotIndex: number },
  now: number,
): Promise<Wp10ActionOutcome> {
  const opened = await repos.wp10.runeSlots.listByPlayer(playerId);
  const quote = getRuneSlotOpenQuote(tables, opened.length);
  if (!quote) throw appError('CONFLICT', '符石槽位已全部开启');
  if (input.slotIndex < quote.baseSlots || input.slotIndex >= quote.baseSlots + opened.length + 1 || input.slotIndex > quote.nextSlotIndex) {
    throw appError('VALIDATION_ERROR', '必须按顺序开启符石槽位', {
      slotIndex: input.slotIndex,
      nextSlotIndex: quote.nextSlotIndex,
    });
  }
  if (opened.includes(input.slotIndex)) throw appError('CONFLICT', '该符石槽位已开启');
  await consumeMaterial(repos, playerId, quote.materialId, quote.count, now);
  await chargePlayer(repos, playerId, { copper: quote.copper }, now);
  await repos.wp10.runeSlots.insert(playerId, quote.nextSlotIndex, now);
  return {
    message: `符石槽位 ${quote.nextSlotIndex + 1} 已开启`,
    result: {
      kind: 'rune-slot-open',
      slotIndex: quote.nextSlotIndex,
      openedCount: opened.length + 1,
      copperCost: quote.copper,
      materialId: quote.materialId,
      materialCount: quote.count,
    },
  };
}

/**
 * 10 符石兑换：消耗符石碎片 + 铜钱，产出一枚指定类型（runeType）的 1 阶符石。
 */
export async function exchangeRune(
  repos: Repositories,
  tables: Wp10Tables,
  playerId: string,
  input: { runeType: number; count?: number },
  now: number,
): Promise<Wp10ActionOutcome> {
  const template = tables.rune_templates.find((row) => row.rune_type === input.runeType && row.rank === 1);
  if (!template) throw appError('NOT_FOUND', '符石类型不存在', { runeType: input.runeType });
  const material = getRuneMaterialCost(tables, 'exchange');
  if (!material) throw appError('NOT_FOUND', '符石兑换配置缺失');
  const count = input.count ?? 1;
  if (!Number.isInteger(count) || count < 1 || count > 20) {
    throw appError('VALIDATION_ERROR', '符石兑换次数必须为 1..20 的整数', { count: input.count });
  }
  const batches = count;
  await consumeMaterial(repos, playerId, material.materialId, material.count * batches, now);
  await chargePlayer(repos, playerId, { copper: material.copper * batches }, now);
  const runeIds: string[] = [];
  for (let i = 0; i < batches; i += 1) {
    const id = randomUUID();
    await repos.wp10.runes.insert({
      id,
      playerId,
      templateId: template.idrune_template,
      runeType: template.rune_type,
      rank: template.rank,
      level: 1,
      equippedHeroId: null,
      slotIndex: null,
      createdAt: now,
      updatedAt: now,
    });
    runeIds.push(id);
  }
  return {
    message: `符石兑换成功 ×${batches}`,
    result: {
      kind: 'rune-exchange',
      runeIds,
      runeType: template.rune_type,
      rank: 1,
      count: batches,
      copperCost: material.copper * batches,
      materialId: material.materialId,
      materialCount: material.count * batches,
    },
  };
}

export async function equipRune(
  repos: Repositories,
  tables: Wp10Tables,
  playerId: string,
  runeId: string,
  input: { heroId: string; slotIndex: number },
  now: number,
): Promise<Wp10ActionOutcome> {
  const rune = await requireRune(repos, playerId, runeId);
  await requireOwnedHero(repos, playerId, input.heroId);
  // R3-B：槽位开孔门槛 —— 基础槽位零成本，超出部分须先在玩家符石槽位表开孔
  const rule = getRuneSlotRule(tables);
  if (rule) {
    const opened = await repos.wp10.runeSlots.listByPlayer(playerId);
    if (input.slotIndex < 0 || input.slotIndex >= rule.baseSlots + opened.length) {
      throw appError('PREREQUISITE_NOT_MET', '目标符石槽位尚未开启', {
        slotIndex: input.slotIndex,
        unlockedSlots: rule.baseSlots + opened.length,
      });
    }
  }
  const occupant = await repos.wp10.runes.findByHeroSlot(playerId, input.heroId, input.slotIndex);
  if (occupant && occupant.id !== rune.id) {
    await repos.wp10.runes.update(playerId, occupant.id, { equippedHeroId: null, slotIndex: null, updatedAt: now });
  }
  await repos.wp10.runes.update(playerId, rune.id, {
    equippedHeroId: input.heroId,
    slotIndex: input.slotIndex,
    updatedAt: now,
  });
  return {
    message: '符石装配成功',
    result: {
      kind: 'rune-equip',
      runeId: rune.id,
      heroId: input.heroId,
      slotIndex: input.slotIndex,
      swappedRuneId: occupant && occupant.id !== rune.id ? occupant.id : null,
    },
  };
}

export async function unequipRune(
  repos: Repositories,
  playerId: string,
  runeId: string,
  now: number,
): Promise<Wp10ActionOutcome> {
  const rune = await requireRune(repos, playerId, runeId);
  if (!rune.equippedHeroId) throw appError('CONFLICT', '符石未装配');
  await repos.wp10.runes.update(playerId, rune.id, { equippedHeroId: null, slotIndex: null, updatedAt: now });
  return { message: '符石已卸载', result: { kind: 'rune-unequip', runeId: rune.id } };
}

export async function rapidUpRune(
  repos: Repositories,
  tables: Wp10Tables,
  playerId: string,
  runeId: string,
  input: { targetRank: number },
  now: number,
): Promise<Wp10ActionOutcome> {
  const rune = await requireRune(repos, playerId, runeId);
  const quote = getRuneRapidUpQuote(tables, {
    runeType: rune.runeType,
    rank: rune.rank,
    targetRank: input.targetRank,
  });
  if (!quote) throw appError('VALIDATION_ERROR', '目标阶位必须高于当前阶位且不超过 10 阶');
  if (quote.targetTemplateId === null) throw appError('INTERNAL_ERROR', '目标阶位符石模板缺失');
  // R3-B：一键升级消耗符石碎片（rune_materials.op = rapid_up）
  const material = getRuneMaterialCost(tables, 'rapid_up');
  if (material) await consumeMaterial(repos, playerId, material.materialId, material.count, now);
  await chargePlayer(repos, playerId, { copper: quote.copper, spirit: quote.spirit }, now);
  await repos.wp10.runes.update(playerId, rune.id, {
    templateId: quote.targetTemplateId,
    rank: quote.targetRank,
    updatedAt: now,
  });
  return {
    message: `符石快速升级至 ${quote.targetRank} 阶`,
    result: {
      kind: 'rune-rapid-up',
      runeId: rune.id,
      runeType: quote.runeType,
      rank: quote.targetRank,
      copperCost: quote.copper,
      spiritCost: quote.spirit,
      materialId: material?.materialId ?? null,
      materialCount: material?.count ?? 0,
    },
  };
}

/* -------------------------------------------------------------------------- */
/* 08 装备附魔与挖矿采灵（M0-A）                                              */
/* -------------------------------------------------------------------------- */

/* ------------------------------ 08 附魔与采石 ------------------------------ */

async function readPlayerVipLevel(repos: Repositories, playerId: string): Promise<number> {
  const player = await repos.players.findById(playerId);
  if (!player) throw appError('NOT_FOUND', '玩家不存在', { playerId });
  return player.vipLevel;
}

async function readPlayerLevel(repos: Repositories, playerId: string): Promise<number> {
  const player = await repos.players.findById(playerId);
  if (!player) throw appError('NOT_FOUND', '玩家不存在', { playerId });
  return player.level;
}

function requireEnchantWindow(tables: Wp10Tables, now: number) {
  const secondsOfDay = getUtc8SecondsOfDay(now);
  const window = getEnchantTimeWindow(tables, secondsOfDay);
  if (!window) throw appError('CONFLICT', '当前不在采石时段内', { secondsOfDay });
  return window;
}

/**
 * 每日 05:00（UTC+8）重置（对照原版 RootUI.cs sc_player_refresh_fiveclock_0x24 L2010–2160）：
 * gold_pick_times 清零、sliver_pick +1（每日赠送 1 把银镐）、待处理的龙脉保护清空；
 * buy_silverpick（终身购买计数）、enchant_stone、enchant_double / enchant_no_dragon 不清。
 * 首次访问视为新的一天（初始 1 把银镐）。
 */
async function ensureEnchantDayState(
  repos: Repositories,
  tables: Wp10Tables,
  playerId: string,
  now: number,
): Promise<Wp10EnchantStateRow> {
  const today = getUtc8DayKey(now);
  const existing = await repos.wp10.enchantState.findByPlayer(playerId);
  if (existing && existing.dayKey === today) return existing;
  const patch = {
    dayKey: today,
    goldPickTimes: 0,
    sliverPick: (existing?.sliverPick ?? 0) + 1,
    dragonProtectPending: 0,
  };
  await repos.wp10.enchantState.upsert(playerId, patch, now);
  const fresh = await repos.wp10.enchantState.findByPlayer(playerId);
  if (!fresh) throw appError('INTERNAL_ERROR', '采石状态写入失败');
  return fresh;
}

function buildEnchantView(
  tables: Wp10Tables,
  state: Wp10EnchantStateRow,
  inventoryRows: Array<{ itemId: string; quantity: number }>,
  vipLevel: number,
  now: number,
): Wp10PlayerState['enchant'] {
  const limit = getEnchantVipLimit(tables, vipLevel);
  const window = getEnchantTimeWindow(tables, getUtc8SecondsOfDay(now));
  const stoneItemId = getEnchantStoneItemId(tables);
  const stoneCount = stoneItemId
    ? inventoryRows.filter((row) => row.itemId === stoneItemId).reduce((sum, row) => sum + row.quantity, 0)
    : 0;
  return {
    dayKey: state.dayKey,
    goldPickTimes: state.goldPickTimes,
    goldenHarvestTimes: limit.goldenHarvestTimes,
    sliverPick: state.sliverPick,
    buySilverPick: state.buySilverPick,
    buySilverLimit: limit.buySilverLimit,
    enchantDouble: state.enchantDouble,
    noDragon: state.noDragon,
    dragonProtectPending: state.dragonProtectPending === 1,
    stoneCount,
    vipLevel,
    inWindow: window !== null,
    windowId: window ? window.idenchant_time : undefined,
    digCount: state.digCount,
    goldDigCount: state.goldDigCount,
  };
}

/** 原版 phaseDig 结算：石头档位发放 num × 2^enchant_double 强化石（默认清零龙脉）；龙脉档位层数 +1；失败清零。 */
async function settleEnchantDig(
  repos: Repositories,
  tables: Wp10Tables,
  playerId: string,
  chance: { chanceId: number; isDouble: boolean; num: number },
  state: Wp10EnchantStateRow,
  now: number,
  options: { keepDouble?: boolean } = {},
): Promise<{ stoneGain: number; stoneItemId: string | null; nextDouble: number; noDragon: number; isFail: boolean }> {
  const result = applyEnchantPhaseDig({
    isDouble: chance.isDouble,
    num: chance.num,
    enchantDouble: state.enchantDouble,
    keepDouble: options.keepDouble === true,
  });
  if (result.stoneGain > 0) {
    const stoneItemId = getEnchantStoneItemId(tables);
    if (!stoneItemId) throw appError('INTERNAL_ERROR', '强化石映射配置缺失（enchant_stone_item）');
    await grantMaterial(repos, playerId, stoneItemId, result.stoneGain, now);
  }
  const stoneItemId = getEnchantStoneItemId(tables);
  return {
    stoneGain: result.stoneGain,
    stoneItemId: result.stoneGain > 0 ? stoneItemId : null,
    nextDouble: result.nextDouble,
    noDragon: chance.isDouble ? 0 : state.noDragon + 1,
    isFail: result.isFail,
  };
}

function describeDigResult(kindLabel: string, stoneGain: number, stoneNames: string | null, nextDouble: number, isFail: boolean): string {
  if (stoneGain > 0) return `${kindLabel}获得强化石 ×${stoneGain}`;
  if (isFail) return `${kindLabel}一无所获，龙脉层数清零`;
  return `${kindLabel}触发龙脉，龙脉层数提升至 ${nextDouble} 层`;
}

/**
 * 08 装备附魔（对照原版 EquipmentReinforceUI.cs L2177–2205 / L2251–2294，协议 CSEquipmentEnchant_0x450 → SCEquipmentEnchant_0x450）：
 * - 仅武器/盔甲可附魔（equipment_types.enchantable）；
 * - 下一级价格取 enchant_prices[level = enhanceLevel + 1]：铜钱 weapon/armor，强化石 enchant（原版角色货币 enchant_stone → 背包强化石）；
 * - 硬上限：equipment.enchant_level < 玩家等级（Global.character_.level）；
 * - up === 1 时装备升阶转生到 equipment_mains.next_id（主模板升阶）；
 * - 不再使用 equipment_enchants.require_enchant 门槛（原版无引用）。
 */
export async function enchantEquipment(
  repos: Repositories,
  tables: Wp10Tables,
  playerId: string,
  equipmentId: string,
  now: number,
  options?: { enhanceCap?: number },
): Promise<Wp10ActionOutcome> {
  const row = await repos.wp10.equipment.findById(playerId, equipmentId);
  if (!row) throw appError('NOT_FOUND', '装备不存在', { equipmentId });
  if (!isEnchantableEquipmentType(tables, row.equipmentType)) {
    throw appError('CONFLICT', '该类型装备不可附魔', { equipmentId, equipmentType: row.equipmentType });
  }
  const templateIdMatch = /^(?:main_)?(\d+)$/i.exec(row.templateId);
  const templateId = templateIdMatch ? Number(templateIdMatch[1]) : Number.NaN;
  const quote = getEnchantEquipmentQuote(tables, {
    equipmentType: row.equipmentType,
    currentEnhanceLevel: row.enhanceLevel,
    templateId: Number.isFinite(templateId) ? templateId : undefined,
  });
  if (!quote) {
    throw appError('CONFLICT', '装备已达附魔上限', { equipmentId, enhanceLevel: row.enhanceLevel });
  }
  const playerLevel = await readPlayerLevel(repos, playerId);
  if (row.enhanceLevel >= playerLevel) {
    throw appError('CONFLICT', '附魔等级不能超过玩家等级', {
      enhanceLevel: row.enhanceLevel,
      playerLevel,
      targetLevel: quote.targetLevel,
    });
  }
  // ref: data/tables/seed/game-config.json:198 maxEnhancePerForgeLevel=2 → 强化上限 = 铁匠铺等级 × maxEnhancePerForgeLevel
  // ref: data/tables/seed/buildings.json bld_forge level1/2 → 上限 2/4（铁匠铺等级解锁更高强化等级）
  if (options?.enhanceCap !== undefined && quote.targetLevel > options.enhanceCap) {
    throw appError('CONFLICT', '强化等级不能超过铁匠铺强化上限', {
      enhanceLevel: row.enhanceLevel,
      targetLevel: quote.targetLevel,
      enhanceCap: options.enhanceCap,
    });
  }
  if (quote.stoneCost > 0) {
    const stoneItemId = getEnchantStoneItemId(tables);
    if (!stoneItemId) throw appError('INTERNAL_ERROR', '强化石映射配置缺失（enchant_stone_item）');
    await consumeMaterial(repos, playerId, stoneItemId, quote.stoneCost, now);
  }
  await chargePlayer(repos, playerId, { copper: quote.copperCost }, now);
  const patch: Partial<Pick<Wp10EquipmentRow, 'enhanceLevel' | 'templateId' | 'name' | 'updatedAt'>> = {
    enhanceLevel: quote.targetLevel,
    updatedAt: now,
  };
  let raisedMainTemplateId: number | null = null;
  if (quote.raisesMainTo !== null) {
    const main = tables.equipment_mains.find((entry) => entry.id === quote.raisesMainTo);
    if (main) {
      raisedMainTemplateId = quote.raisesMainTo;
      patch.templateId = `main_${quote.raisesMainTo}`;
      const nextMainName = typeof main.name_fix === 'string' && main.name_fix.length > 0
        ? main.name_fix
        : (typeof main.name === 'string' && main.name.length > 0 ? main.name : '');
      patch.name = nextMainName.length > 0 ? nextMainName : row.name;
    }
  }
  await repos.wp10.equipment.update(playerId, row.id, patch);
  return {
    message: raisedMainTemplateId !== null ? `装备附魔成功并升阶：+${quote.targetLevel}` : `装备附魔成功：+${quote.targetLevel}`,
    result: {
      kind: 'equipment-enchant',
      equipmentId: row.id,
      enhanceLevel: quote.targetLevel,
      stat: quote.stat,
      statGain: quote.statGain,
      copperCost: quote.copperCost,
      stoneCost: quote.stoneCost,
      raisedMainTemplateId,
    },
  };
}

/**
 * 08 采石·银镐单抽（原版 EnchantUI.cs ToDig(sliver) → cs_enchant_dig_sliver_0x339 → SCEnchantDigSliver_0x339）：
 * 窗口外拒绝；消耗 1 把银镐（sliver_pick）；按 enchant_harvest_chances 的 sliver_chance 权重抽取并结算。
 */
export async function digEnchantSliver(
  repos: Repositories,
  tables: Wp10Tables,
  playerId: string,
  now: number,
  nextRandom: () => number,
): Promise<Wp10ActionOutcome> {
  await repos.players.findByIdForUpdate(playerId);
  const window = requireEnchantWindow(tables, now);
  const state = await ensureEnchantDayState(repos, tables, playerId, now);
  if (state.dragonProtectPending === 1) {
    throw appError('CONFLICT', '存在待处理的龙脉保护选择，请先确认保护或放弃');
  }
  if (state.sliverPick <= 0) {
    throw appError('CONFLICT', '银镐不足，可花费元宝购买', { sliverPick: state.sliverPick });
  }
  const chance = resolveEnchantDigChance(tables, {
    mode: 'sliver',
    buffed: state.enchantDouble > 0,
    roll: nextRandom(),
  });
  if (!chance) throw appError('INTERNAL_ERROR', '采石概率配置缺失');
  const outcome = await settleEnchantDig(repos, tables, playerId, chance, state, now);
  await repos.wp10.enchantState.upsert(
    playerId,
    {
      sliverPick: state.sliverPick - 1,
      enchantDouble: outcome.nextDouble,
      noDragon: outcome.noDragon,
      digCount: state.digCount + 1,
    },
    now,
  );
  return {
    message: describeDigResult('银镐采石：', outcome.stoneGain, outcome.stoneItemId, outcome.nextDouble, outcome.isFail),
    result: {
      kind: 'enchant-dig-sliver',
      type: chance.chanceId,
      name: chance.name,
      stoneGain: outcome.stoneGain,
      stoneItemId: outcome.stoneItemId,
      enchantDouble: outcome.nextDouble,
      noDragon: outcome.noDragon,
      sliverPick: state.sliverPick - 1,
      windowId: window.idenchant_time,
    },
  };
}

/**
 * 08 采石·金镐单抽（原版 EnchantUI.cs ToDig(gold) → cs_enchant_dig_gold_0x33C → SCEnchantDigGoldNew_0x33C）：
 * - 窗口外 / 超 VIP 每日上限（goldenchantharvest_times）/ 已有待处理龙脉保护时拒绝；
 * - 花费 = enchant_harvest_golds[time = gold_pick_times + 1].gold（原版 GetGoldCost(1)）；
 * - 若当前已有龙脉层数且抽中龙脉档（isdouble）：原版返回 protect=true，不立即结算，等待 CSEnchantDragonProtect_0x33B；
 * - 否则正常 phaseDig 结算并推进 gold_pick_times。
 */
export async function digEnchantGold(
  repos: Repositories,
  tables: Wp10Tables,
  playerId: string,
  now: number,
  nextRandom: () => number,
): Promise<Wp10ActionOutcome> {
  await repos.players.findByIdForUpdate(playerId);
  const window = requireEnchantWindow(tables, now);
  const state = await ensureEnchantDayState(repos, tables, playerId, now);
  if (state.dragonProtectPending === 1) {
    throw appError('CONFLICT', '存在待处理的龙脉保护选择，请先确认保护或放弃');
  }
  const vipLevel = await readPlayerVipLevel(repos, playerId);
  const limit = getEnchantVipLimit(tables, vipLevel);
  if (state.goldPickTimes + 1 > limit.goldenHarvestTimes) {
    throw appError('CONFLICT', '今日金镐次数已用尽', {
      goldPickTimes: state.goldPickTimes,
      goldenHarvestTimes: limit.goldenHarvestTimes,
    });
  }
  const costQuote = getEnchantHarvestGoldCost(tables, state.goldPickTimes, 1);
  if (!costQuote) throw appError('CONFLICT', '金镐花费配置缺失');
  const chance = resolveEnchantDigChance(tables, {
    mode: 'gold',
    buffed: state.enchantDouble > 0,
    roll: nextRandom(),
  });
  if (!chance) throw appError('INTERNAL_ERROR', '采石概率配置缺失');
  await chargePlayer(repos, playerId, { gold: costQuote.cost }, now);
  if (chance.isDouble && state.enchantDouble > 0) {
    await repos.wp10.enchantState.upsert(
      playerId,
      {
        goldPickTimes: state.goldPickTimes + 1,
        goldDigCount: state.goldDigCount + 1,
        dragonProtectPending: 1,
      },
      now,
    );
    return {
      message: `金镐采石触发龙脉保护（花费元宝 ×${costQuote.cost}）`,
      result: {
        kind: 'enchant-dig-gold',
        type: chance.chanceId,
        protect: true,
        nodouble: state.noDragon,
        goldCost: costQuote.cost,
        stoneGain: 0,
        stoneItemId: null,
        enchantDouble: state.enchantDouble,
        goldPickTimes: state.goldPickTimes + 1,
        windowId: window.idenchant_time,
      },
    };
  }
  const outcome = await settleEnchantDig(repos, tables, playerId, chance, state, now);
  await repos.wp10.enchantState.upsert(
    playerId,
    {
      goldPickTimes: state.goldPickTimes + 1,
      goldDigCount: state.goldDigCount + 1,
      enchantDouble: outcome.nextDouble,
      noDragon: outcome.noDragon,
    },
    now,
  );
  return {
    message: describeDigResult('金镐采石：', outcome.stoneGain, outcome.stoneItemId, outcome.nextDouble, outcome.isFail),
    result: {
      kind: 'enchant-dig-gold',
      type: chance.chanceId,
      protect: false,
      nodouble: outcome.noDragon,
      goldCost: costQuote.cost,
      stoneGain: outcome.stoneGain,
      stoneItemId: outcome.stoneItemId,
      enchantDouble: outcome.nextDouble,
      goldPickTimes: state.goldPickTimes + 1,
      windowId: window.idenchant_time,
    },
  };
}

/**
 * 08 采石·金镐连抽（原版 EnchantUI.cs OnGoldPickMany → cs_enchant_dig_gold_many_0x33A → SCEnchantDigGoldMany_0x33A）：
 * - times 须为 1..150 的整数，且 gold_pick_times + times 不得超过当日上限（CheckGoldTimes）；
 * - 总花费 = Σ enchant_harvest_golds[time = gold_pick_times + 1 .. + times].gold（原版 GetGoldCost(times)）；
 * - 逐次结算：石头档 num × 2^当前龙脉层数并清零龙脉；龙脉档层数 +1；失败清零。连抽不进入龙脉保护流程（原版 SC 无 protect 字段）。
 */
export async function digEnchantGoldMany(
  repos: Repositories,
  tables: Wp10Tables,
  playerId: string,
  input: { times: number },
  now: number,
  nextRandom: () => number,
): Promise<Wp10ActionOutcome> {
  await repos.players.findByIdForUpdate(playerId);
  const times = input.times;
  if (!Number.isInteger(times) || times < 1 || times > 150) {
    throw appError('VALIDATION_ERROR', '连抽次数必须为 1..150 的整数', { times: input.times });
  }
  const window = requireEnchantWindow(tables, now);
  const state = await ensureEnchantDayState(repos, tables, playerId, now);
  if (state.dragonProtectPending === 1) {
    throw appError('CONFLICT', '存在待处理的龙脉保护选择，请先确认保护或放弃');
  }
  const vipLevel = await readPlayerVipLevel(repos, playerId);
  const limit = getEnchantVipLimit(tables, vipLevel);
  if (state.goldPickTimes + times > limit.goldenHarvestTimes) {
    throw appError('CONFLICT', '今日金镐次数不足', {
      goldPickTimes: state.goldPickTimes,
      times,
      goldenHarvestTimes: limit.goldenHarvestTimes,
    });
  }
  const costQuote = getEnchantHarvestGoldCost(tables, state.goldPickTimes, times);
  if (!costQuote) throw appError('CONFLICT', '金镐花费配置缺失');
  let double = state.enchantDouble;
  let noDragon = state.noDragon;
  let stones = 0;
  let lastChance: { chanceId: number; name: string; isDouble: boolean; num: number } | null = null;
  for (let i = 0; i < times; i += 1) {
    const chance = resolveEnchantDigChance(tables, { mode: 'gold', buffed: double > 0, roll: nextRandom() });
    if (!chance) throw appError('INTERNAL_ERROR', '采石概率配置缺失');
    const step = applyEnchantPhaseDig({ isDouble: chance.isDouble, num: chance.num, enchantDouble: double });
    stones += step.stoneGain;
    double = step.nextDouble;
    noDragon = chance.isDouble ? 0 : noDragon + 1;
    lastChance = chance;
  }
  await chargePlayer(repos, playerId, { gold: costQuote.cost }, now);
  const stoneItemId = getEnchantStoneItemId(tables);
  if (stones > 0) {
    if (!stoneItemId) throw appError('INTERNAL_ERROR', '强化石映射配置缺失（enchant_stone_item）');
    await grantMaterial(repos, playerId, stoneItemId, stones, now);
  }
  await repos.wp10.enchantState.upsert(
    playerId,
    {
      goldPickTimes: state.goldPickTimes + times,
      goldDigCount: state.goldDigCount + times,
      enchantDouble: double,
      noDragon,
    },
    now,
  );
  return {
    message: stones > 0 ? `金镐连抽 ${times} 次：获得强化石 ×${stones}` : `金镐连抽 ${times} 次：未获得强化石`,
    result: {
      kind: 'enchant-dig-gold-many',
      times,
      type: lastChance?.chanceId ?? null,
      name: lastChance?.name ?? '',
      enchant: stones,
      stoneItemId: stones > 0 ? stoneItemId : null,
      doubleTimes: double,
      gold: costQuote.cost,
      goldPickTimes: state.goldPickTimes + times,
      noDragon,
      windowId: window.idenchant_time,
    },
  };
}

/**
 * 08 采石·龙脉保护（原版 CSEnchantDragonProtect_0x33B → SCEnchantDragonProtect_0x33B）：
 * - protect=true：保留当前龙脉层数，按「0 层」结算 type=2 档（enchant_harvest_chances.id = WP10_ENCHANT_PROTECT_CHANCE_ID.keep）的 num 颗强化石；
 * - protect=false：放弃保护，按当前龙脉层数结算 type=4 档（.release）的 num × 2^层数 强化石并清零龙脉。
 */
export async function enchantDragonProtect(
  repos: Repositories,
  tables: Wp10Tables,
  playerId: string,
  input: { protect: boolean },
  now: number,
): Promise<Wp10ActionOutcome> {
  await repos.players.findByIdForUpdate(playerId);
  const state = await ensureEnchantDayState(repos, tables, playerId, now);
  if (state.dragonProtectPending !== 1) {
    throw appError('CONFLICT', '当前没有待处理的龙脉保护');
  }
  const chanceId = input.protect
    ? WP10_ENCHANT_PROTECT_CHANCE_ID.keep
    : WP10_ENCHANT_PROTECT_CHANCE_ID.release;
  const row = tables.enchant_harvest_chances.find((entry) => entry.id === chanceId);
  if (!row) throw appError('INTERNAL_ERROR', '龙脉保护结算档位配置缺失', { chanceId });
  const chance = {
    chanceId: row.id,
    name: row.name ?? '',
    num: row.num ?? 0,
    isDouble: false,
  };
  const outcome = await settleEnchantDig(repos, tables, playerId, chance, state, now, {
    keepDouble: input.protect,
  });
  await repos.wp10.enchantState.upsert(
    playerId,
    { dragonProtectPending: 0, enchantDouble: outcome.nextDouble, noDragon: outcome.noDragon },
    now,
  );
  return {
    message: input.protect
      ? `已护住龙脉：获得强化石 ×${outcome.stoneGain}，龙脉层数保持 ${outcome.nextDouble}`
      : `放弃龙脉：获得强化石 ×${outcome.stoneGain}，龙脉层数清零`,
    result: {
      kind: 'enchant-dragon-protect',
      protect: input.protect,
      type: chanceId,
      name: chance.name,
      stoneGain: outcome.stoneGain,
      stoneItemId: outcome.stoneItemId,
      enchantDouble: outcome.nextDouble,
      noDragon: outcome.noDragon,
    },
  };
}

/**
 * 08 采石·购买银镐（原版 EnchantUI.cs OnComfirmBuySilver → cs_buysilver → SCBuySilver_0x177）：
 * - buy_silverpick（终身购买计数）>= VIP 的 buy_silver 上限时拒绝（不再受每日重置影响）；
 * - 花费 enchant_silver_purchase.gold_cost 元宝；成功后 sliver_pick +1、buy_silverpick +1。
 */
export async function buySilverPick(
  repos: Repositories,
  tables: Wp10Tables,
  playerId: string,
  now: number,
): Promise<Wp10ActionOutcome> {
  await repos.players.findByIdForUpdate(playerId);
  const purchase = getEnchantSilverPurchase(tables);
  if (!purchase) throw appError('NOT_FOUND', '银镐购买配置缺失');
  const state = await ensureEnchantDayState(repos, tables, playerId, now);
  const vipLevel = await readPlayerVipLevel(repos, playerId);
  const limit = getEnchantVipLimit(tables, vipLevel);
  if (state.buySilverPick >= limit.buySilverLimit) {
    throw appError('CONFLICT', '银镐购买次数已达上限', {
      buySilverPick: state.buySilverPick,
      buySilverLimit: limit.buySilverLimit,
    });
  }
  await chargePlayer(repos, playerId, { gold: purchase.goldCost }, now);
  await repos.wp10.enchantState.upsert(
    playerId,
    { sliverPick: state.sliverPick + 1, buySilverPick: state.buySilverPick + 1 },
    now,
  );
  return {
    message: `购买银镐成功（花费元宝 ×${purchase.goldCost}）`,
    result: {
      kind: 'enchant-buy-silver-pick',
      goldCost: purchase.goldCost,
      sliverPick: state.sliverPick + 1,
      buySilverPick: state.buySilverPick + 1,
      buySilverLimit: limit.buySilverLimit,
    },
  };
}

/* -------------------------------------------------------------------------- */
/* 10. 科技树                                                                  */
/* -------------------------------------------------------------------------- */

async function loadTechLevels(repos: Repositories, playerId: string): Promise<Record<string, number>> {
  const rows = await repos.wp10.techNodes.listByPlayer(playerId);
  const levels: Record<string, number> = {};
  for (const row of rows) {
    if (row.level > 0) levels[String(row.nodeId)] = row.level;
  }
  return levels;
}

export async function getTechBranches(tablesDir: string): Promise<{
  branches: ReturnType<typeof listTechBranches>;
  totalNodes: number;
}> {
  const seed = await loadWp10Seed(tablesDir);
  return {
    branches: listTechBranches(seed.tables),
    totalNodes: seed.tables.tech_tree_node_templates.length,
  };
}

export async function getTechBranch(
  tablesDir: string,
  workspaces: { repos?: Repositories; playerId?: string; now?: number } | null,
  query: { branch: number; offset: number; limit: number },
): Promise<ReturnType<typeof buildTechBranch>> {
  const seed = await loadWp10Seed(tablesDir);
  let techLevels: Record<string, number> = {};
  if (workspaces?.repos && workspaces.playerId && workspaces.now !== undefined) {
    await settleTechQueue(workspaces.repos, seed.tables, workspaces.playerId, workspaces.now);
    techLevels = await loadTechLevels(workspaces.repos, workspaces.playerId);
  }
  return buildTechBranch(seed.tables, {
    branch: query.branch,
    offset: query.offset,
    limit: query.limit,
    techLevels,
  });
}

export async function getTechNode(
  tablesDir: string,
  nodeId: number,
  currentLevel = 0,
): Promise<NonNullable<ReturnType<typeof getTechNodeDetail>>> {
  const seed = await loadWp10Seed(tablesDir);
  const detail = getTechNodeDetail(seed.tables, nodeId, currentLevel);
  if (!detail) throw appError('NOT_FOUND', '科技节点不存在', { nodeId });
  return detail;
}

export async function researchTechNode(
  repos: Repositories,
  tables: Wp10Tables,
  playerId: string,
  nodeId: number,
  input: { queue?: boolean },
  now: number,
): Promise<Wp10ActionOutcome> {
  await repos.players.findByIdForUpdate(playerId);
  const settled = await settleTechQueue(repos, tables, playerId, now);
  const levelMap = await loadTechLevels(repos, playerId);
  const player = await repos.players.findById(playerId);
  if (!player) throw appError('NOT_FOUND', '玩家不存在');
  const check = checkTechNodeUpgrade(tables, { nodeId, techLevels: levelMap, playerLevel: player.level });
  if (!check.ok) {
    const code =
      check.reason === 'NOT_FOUND'
        ? 'NOT_FOUND'
        : check.reason === 'MAX_LEVEL' || check.reason === 'NO_LEVEL_INFO'
          ? 'CONFLICT'
          : 'PREREQUISITE_NOT_MET';
    throw appError(code, check.message, {
      nodeId,
      reason: check.reason,
      ...(check.missingPrerequisiteIds ? { missingPrerequisiteIds: check.missingPrerequisiteIds } : {}),
      ...(check.reqLevel !== undefined ? { reqLevel: check.reqLevel } : {}),
    });
  }
  const template = tables.tech_tree_node_templates.find((row) => row.id === nodeId);
  if (!template) throw appError('NOT_FOUND', '科技节点不存在');
  if (settled.queue.some((entry) => entry.nodeId === nodeId)) {
    throw appError('CONFLICT', '该节点已在研究队列中，等待完成后可继续研究', {
      nodeId,
      targetLevel: check.targetLevel,
    });
  }
  if (input.queue === true) {
    if (settled.queue.length >= settled.queueSlots) {
      throw appError('CONFLICT', '科技研究队列已满，可购买队列槽位或清除当前冷却', {
        queueSlots: settled.queueSlots,
        active: settled.queue.length,
      });
    }
  } else if (settled.queue.length > 0) {
    // A direct upgrade must not bypass the active research cooldown. Finish it
    // by waiting, buy another queue slot and enqueue, or pay to clear the queue.
    throw appError('CONFLICT', '当前有正在研究的科技冷却，请等待完成、加入队列或清除冷却后再立即研究', {
      active: settled.queue.length,
      queueSlots: settled.queueSlots,
    });
  }
  const levelInfo = getTechNodeLevelInfo(tables, nodeId, check.targetLevel);
  const scrollCost = getTechLevelScrollCost(levelInfo);
  if (scrollCost > 0) {
    const bookCopy = await repos.wp8.bookCopy.findByPlayerId(playerId);
    if ((bookCopy?.scrolls ?? 0) < scrollCost) {
      throw appError(
        'INSUFFICIENT_RESOURCES',
        `兵书残卷不足：研究该节点第 ${check.targetLevel} 级需要 ${scrollCost} 卷`,
        {
          resource: 'book_scroll',
          required: scrollCost,
          available: bookCopy?.scrolls ?? 0,
          nodeId,
          targetLevel: check.targetLevel,
        },
      );
    }
    const spent = await repos.wp8.bookCopy.trySpendScrolls(playerId, scrollCost, now);
    if (!spent) {
      throw appError(
        'INSUFFICIENT_RESOURCES',
        `兵书残卷不足：研究该节点第 ${check.targetLevel} 级需要 ${scrollCost} 卷`,
        { resource: 'book_scroll', required: scrollCost, nodeId, targetLevel: check.targetLevel },
      );
    }
  }

  if (input.queue === true) {
    await chargePlayer(repos, playerId, check.cost, now, {
      productKind: 'wp10_tech_queue',
      productRefId: `node:${nodeId}:level:${check.targetLevel}`,
    });
    const entry: Wp10TechQueueEntry = {
      nodeId,
      targetLevel: check.targetLevel,
      startedAt: now,
      finishAt: now + check.cdTimeSec * 1000,
    };
    const nextQueue = [...settled.queue, entry];
    await repos.wp10.techState.upsert(playerId, { queueJson: JSON.stringify(nextQueue) }, now);
    return {
      message: '科技研究已加入队列',
      result: {
        kind: 'tech-queue',
        nodeId,
        targetLevel: check.targetLevel,
        finishAt: entry.finishAt,
        cdTimeSec: check.cdTimeSec,
        copperCost: check.cost.copper,
        spiritCost: check.cost.spirit,
      },
    };
  }

  await chargePlayer(repos, playerId, check.cost, now, {
    productKind: 'wp10_tech_upgrade',
    productRefId: `node:${nodeId}:level:${check.targetLevel}`,
  });
  await repos.wp10.techNodes.upsert(playerId, nodeId, template.tech_type, check.targetLevel, now);
  return {
    message: '科技研究完成',
    result: {
      kind: 'tech-up',
      nodeId,
      branch: template.tech_type,
      targetLevel: check.targetLevel,
      copperCost: check.cost.copper,
      spiritCost: check.cost.spirit,
    },
  };
}

export async function buyTechQueueSlot(
  repos: Repositories,
  tables: Wp10Tables,
  playerId: string,
  now: number,
): Promise<Wp10ActionOutcome> {
  await repos.players.findByIdForUpdate(playerId);
  const settled = await settleTechQueue(repos, tables, playerId, now);
  const quote = getTechQueueBuyQuote(tables, settled.queueBuys);
  if (!quote) throw appError('CONFLICT', '科技队列槽位已达上限');
  await chargePlayer(repos, playerId, { gold: quote.gold }, now, {
    productKind: 'wp10_tech_queue_slot',
    productRefId: `buy:${settled.queueBuys + 1}`,
  });
  const slots = settled.queueSlots + quote.addedSlots;
  await repos.wp10.techState.upsert(
    playerId,
    { queueSlots: slots, queueBuys: quote.nextQueueBuys },
    now,
  );
  return {
    message: '科技研究队列槽位 +1',
    result: { kind: 'tech-queue-buy', goldCost: quote.gold, queueSlots: slots, queueBuys: quote.nextQueueBuys },
  };
}

export async function clearTechQueueCd(
  repos: Repositories,
  tables: Wp10Tables,
  playerId: string,
  now: number,
): Promise<Wp10ActionOutcome> {
  await repos.players.findByIdForUpdate(playerId);
  const settled = await settleTechQueue(repos, tables, playerId, now);
  const quote = getTechCdClearQuote(tables, settled.queue.length);
  if (!quote) throw appError('CONFLICT', '当前没有进行中的科技研究');
  await chargePlayer(repos, playerId, { gold: quote.gold }, now, {
    productKind: 'wp10_tech_cd_clear',
    productRefId: `clear:${settled.cdClearCount + 1}`,
  });
  for (const entry of settled.queue) {
    const template = tables.tech_tree_node_templates.find((row) => row.id === entry.nodeId);
    if (!template) continue;
    const level = Math.min(template.max_tech_point, Math.max(1, entry.targetLevel));
    await repos.wp10.techNodes.upsert(playerId, entry.nodeId, template.tech_type, level, now);
  }
  await repos.wp10.techState.upsert(
    playerId,
    { queueJson: '[]', cdClearCount: settled.cdClearCount + 1 },
    now,
  );
  return {
    message: '科技研究冷却已清除',
    result: { kind: 'tech-cd-clear', goldCost: quote.gold, clearedCount: quote.clearedCount },
  };
}

/* -------------------------------------------------------------------------- */
/* 11. 响应拼装                                                               */
/* -------------------------------------------------------------------------- */

export async function buildWp10MutationResponse(
  repos: Repositories,
  tables: Wp10Tables,
  playerId: string,
  outcome: Wp10ActionOutcome,
  now: number,
  options?: Wp10EnhanceBonusOptions,
): Promise<Wp10MutationResponse> {
  const state = await buildWp10PlayerState(repos, tables, playerId, now, options);
  return {
    state,
    message: outcome.message,
    ...(outcome.result ? { result: outcome.result } : {}),
  };
}
