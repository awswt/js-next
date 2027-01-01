/**
 * 玩家状态快照与惰性结算。
 *
 * GET /player/state 以及所有写操作都会先调用 settlePlayerState：
 * - 体力按 5 分钟恢复 1 点，保留未满周期的余数锚点；
 * - 到点的建筑升级自动完成（一次只排一级）；
 * - 过期岛屿事件标记 EXPIRED，并补足至 3 个 ACTIVE；
 * - 按当前建筑/科技/星灵/装备修正重算每名武将属性与上阵战力。
 * 该函数必须在 withTransaction 中调用。
 */
import {
  CITY_EVENT_TARGET_ACTIVE,
  CITY_EVENT_TTL_MS,
  calcBuildingUpgradeCost,
  calcOfflineProduction,
  calcStaminaRecovery,
  computeFormationCombatPower,
  getFormationEffects,
  normalizeFormationTemplateId,
  type BuildingState,
  type CityEventState,
  type ComputedStats,
  type FormationSlot,
  type FormationTemplateId,
  type HeroState,
  type InventoryItemState,
  type MainHeroTalentBonus,
  type PlayerStateResponse,
  type Wp8ModifierSummary,
  type Wp10ComputedBonusSummary,
  type Wp10PropertyAttributeBonuses,
  type Wp14aGodBonusSummary,
} from '@js/shared';
import type { LoadedTables } from '../config/table-loader.js';
import type { DatabaseHandle } from '../db/client.js';
import {
  createRepositories,
  type Repositories,
} from '../db/repositories.js';
import type {
  PlayerBuildingRow,
  PlayerCampaignRow,
  PlayerCityEventRow,
  PlayerFormationRow,
  PlayerHeroRow,
  PlayerInventoryRow,
  PlayerRow,
} from '../db/schema.js';
import { buildCityEventWave, toCityEventState } from '../domain/city-events.js';
import { loadWp14aGodListBonuses } from '../domain/wp14a-godlist.js';
import {
  buildPlayerModifierSet,
  computeHeroStatsForRow,
  getBuildingLevelDefinition,
  getProductionMultiplier,
  isBuildingType,
  parseTechSpiritRow,
  resolveForgeEnhanceCap,
  summarizeBuildingEffects,
  type PlayerModifierSet,
  type TechSpiritState,
} from '../domain/player-modifiers.js';
import { appError, parseStoredJson } from '../lib/errors.js';
import { loadMainHeroTalentBonuses } from './main-hero-talents.js';
import { loadWp8ModifierSummary } from './wp8-modifiers.js';
import { loadWp9ModifierSet } from './wp9-modifier-loader.js';
import type { Wp9ModifierSet } from '../domain/wp9-modifiers.js';
import { loadWp10HeroBonusesMap } from './wp10-equipment-tech.js';
import { loadTeamAttributeBonuses } from './team-attribute-bonuses.js';
import { loadSpiritsParity } from './spirits-config.js';
import { ensureOnboardingSchema } from '../db/p96-onboarding.schema.js';
import { previewOnboardingStateReadOnly, syncOnboardingStateInTx } from './onboarding.js';
import { z } from 'zod';

export const MS_PER_DAY = 86_400_000;
/** 历史已完成/过期事件保留上限（保留最近 2 波，防止表与快照无限膨胀）。 */
const MAX_RETAINED_FINISHED_EVENTS = CITY_EVENT_TARGET_ACTIVE * 2;

export function utcDateString(nowMs: number): string {
  return new Date(nowMs).toISOString().slice(0, 10);
}

export function isYesterday(previousDate: string | null, nowMs: number): boolean {
  if (!previousDate) return false;
  return previousDate === utcDateString(nowMs - MS_PER_DAY);
}

export interface CheckinProgress {
  checkedInToday: boolean;
  /** 当前仍然有效的连续签到天数；断签（上次签到早于昨天）归零，不沿用历史累计值。 */
  effectiveStreak: number;
  /** 七日轮中今天对应的权威档位：已签=今日发奖档，未签=今天签到将发的档。 */
  nextCheckinDay: number;
}

/** 纯计算：只依据服务端自然日与玩家签到历史，避免客户端自行推导断签后的档位。 */
export function resolveCheckinProgress(
  player: Pick<PlayerRow, 'checkinStreak' | 'lastCheckinDate'>,
  nowMs: number,
): CheckinProgress {
  const checkedInToday = player.lastCheckinDate === utcDateString(nowMs);
  const stillActive = checkedInToday || isYesterday(player.lastCheckinDate, nowMs);
  const effectiveStreak = stillActive ? Math.max(0, player.checkinStreak) : 0;
  const nextCheckinDay = checkedInToday
    ? ((Math.max(1, effectiveStreak) - 1) % 7) + 1
    : (effectiveStreak % 7) + 1;
  return { checkedInToday, effectiveStreak, nextCheckinDay };
}

const ExtraStatsSchema = z.record(z.string(), z.unknown());

function parseExtraStats(raw: string): Record<string, unknown> {
  try {
    const parsed = JSON.parse(raw) as unknown;
    const result = ExtraStatsSchema.safeParse(parsed);
    return result.success ? result.data : {};
  } catch {
    return {};
  }
}

export function formationFromRow(row: PlayerFormationRow | null): FormationSlot[] {
  if (!row) return [];
  const slots: string[] = [
    row.slot0,
    row.slot1,
    row.slot2,
    row.slot3,
    row.slot4,
    row.slot5,
    row.slot6,
    row.slot7,
    row.slot8,
  ].map((value) => value ?? '');
  const result: FormationSlot[] = [];
  for (let slot = 0; slot < slots.length; slot += 1) {
    const heroId = slots[slot];
    if (heroId) result.push({ slot, heroId });
  }
  return result;
}

export function formationSlotsToArray(row: PlayerFormationRow | null): (string | null)[] {
  if (!row) return new Array<string | null>(9).fill(null);
  return [row.slot0, row.slot1, row.slot2, row.slot3, row.slot4, row.slot5, row.slot6, row.slot7, row.slot8];
}

export interface ComputedPlayerRoster {
  heroStates: HeroState[];
  statsByHeroId: Map<string, ComputedStats>;
  formation: FormationSlot[];
  combatPower: number;
  mods: PlayerModifierSet;
  techSpirit: TechSpiritState;
  formationTemplateId: FormationTemplateId;
  formationEffects: ReturnType<typeof getFormationEffects>;
}

/** 纯计算：基于已加载的武将行与阵位，产出 HeroState 列表、战力与修正集合。 */
export function computeRoster(
  tables: LoadedTables,
  buildingRows: readonly PlayerBuildingRow[],
  techSpirit: TechSpiritState,
  heroRows: readonly PlayerHeroRow[],
  formationRow: PlayerFormationRow | null,
  fairyId: string | null = null,
  mainHeroTalentBonuses?: MainHeroTalentBonus,
  wp8ModifierSummary?: Wp8ModifierSummary,
  wp9Modifiers?: Wp9ModifierSet,
  wp10BonusesByHeroId?: ReadonlyMap<string, Wp10ComputedBonusSummary>,
  godListBonuses?: Wp14aGodBonusSummary,
  teamAttributeBonuses?: Wp10PropertyAttributeBonuses,
): ComputedPlayerRoster {
  const mods = buildPlayerModifierSet(tables, buildingRows, techSpirit, godListBonuses);
  if (mainHeroTalentBonuses) {
    mods.mainHeroTalentBonuses = mainHeroTalentBonuses;
  }
  if (wp8ModifierSummary) {
    mods.wp8 = wp8ModifierSummary;
  }
  if (wp9Modifiers) {
    mods.wp9 = wp9Modifiers;
  }
  if (wp10BonusesByHeroId && wp10BonusesByHeroId.size > 0) {
    mods.wp10BonusesByHeroId = wp10BonusesByHeroId;
  }
  if (teamAttributeBonuses) {
    mods.teamAttributeBonuses = teamAttributeBonuses;
  }
  // 旧 Phase 5 仙子（player.fairyId）已随 Wave R3 下线并由 WP3 灵兽特技（teamAttributeBonuses）替代，不再注入幽灵战力。
  void fairyId;
  // 将谱图鉴收集里程碑：按拥有的不同武将模板数激活全队百分比加成
  const ownedTemplateCount = new Set(heroRows.map((row) => row.templateId)).size;
  let activeCodexTier: (typeof tables.gameConfig.growth.codex.tiers)[number] | null = null;
  for (const tier of tables.gameConfig.growth.codex.tiers) {
    if (ownedTemplateCount >= tier.ownedCount) activeCodexTier = tier;
  }
  if (activeCodexTier) {
    mods.percentage.atkPct = (mods.percentage.atkPct ?? 0) + activeCodexTier.atkPct / 100;
    mods.percentage.hpPct = (mods.percentage.hpPct ?? 0) + activeCodexTier.hpPct / 100;
    mods.percentage.defPct = (mods.percentage.defPct ?? 0) + activeCodexTier.defPct / 100;
  }
  const heroStates: HeroState[] = [];
  const statsByHeroId = new Map<string, ComputedStats>();
  const heroById = new Map<string, PlayerHeroRow>();

  for (const heroRow of heroRows) {
    heroById.set(heroRow.id, heroRow);
    const heroDef = tables.heroesById.get(heroRow.templateId);
    if (!heroDef) {
      throw appError('INTERNAL_ERROR', `玩家武将引用了不存在的配置模板: ${heroRow.templateId}`);
    }
    const stats = computeHeroStatsForRow(heroRow, tables, mods);
    statsByHeroId.set(heroRow.id, stats);
    // 兼容旧存档的只读展示字段；旧 P5 装备/护符已退出任何属性与战力计算。
    let equipment: Record<string, unknown> = {};
    try {
      const parsed = JSON.parse(heroRow.equipmentJson) as unknown;
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        equipment = parsed as Record<string, unknown>;
      }
    } catch {
      equipment = {};
    }
    heroStates.push({
      id: heroRow.id,
      templateId: heroRow.templateId,
      name: heroDef.name,
      title: heroDef.title,
      quality: heroDef.quality,
      faction: heroDef.faction,
      heroClass: heroDef.heroClass,
      level: heroRow.level,
      star: heroRow.star,
      exp: heroRow.exp,
      isMainHero: heroRow.isMainHero,
      equipment,
      amuletId: heroRow.amuletId,
      skillIds: [...heroDef.skillIds],
      stats,
    });
  }

  const formation = formationFromRow(formationRow).filter((slot) => heroById.has(slot.heroId));
  const formedStats = formation
    .map((slot) => statsByHeroId.get(slot.heroId))
    .filter((stats): stats is ComputedStats => stats !== undefined);
  const formationTemplateId = normalizeFormationTemplateId(formationRow?.formationTemplateId);
  const combatPower = formedStats.length > 0 ? computeFormationCombatPower(formedStats, formationTemplateId) : 0;
  return {
    heroStates,
    statsByHeroId,
    formation,
    combatPower,
    mods,
    techSpirit,
    formationTemplateId,
    formationEffects: getFormationEffects(formationTemplateId),
  };
}

export function pendingProductionForBuilding(
  tables: LoadedTables,
  techLevels: Record<string, number>,
  productionPerHour: Readonly<Record<string, number>>,
  lastCollectedAt: number,
  now: number,
): Record<string, number> {
  const pending: Record<string, number> = {};
  for (const [resource, rate] of Object.entries(productionPerHour)) {
    if (!Number.isFinite(rate) || rate <= 0) continue;
    const result = calcOfflineProduction(
      {
        productionPerHour: { [resource]: rate },
        lastCollectedAt,
        multiplier: getProductionMultiplier(tables, techLevels, resource),
      },
      now,
    );
    const amount = result.resources[resource] ?? 0;
    if (amount > 0) pending[resource] = amount;
  }
  return pending;
}

function buildEffectiveBuildingEffects(
  tables: LoadedTables,
  buildingType: string,
  level: number,
  rawEffects: readonly { kind: BuildingState['effects'][number]['kind']; value: number }[],
): BuildingState['effects'] {
  const effects = rawEffects
    .filter((effect) => effect.kind !== 'UNLOCK_FEATURE')
    .map((effect) => ({ kind: effect.kind, value: effect.value }));
  if (buildingType === 'FORGE') {
    effects.unshift({ kind: 'EQUIP_ENHANCE_CAP', value: resolveForgeEnhanceCap(tables, level) });
  }
  return effects;
}

export function toBuildingState(
  tables: LoadedTables,
  techLevels: Record<string, number>,
  row: PlayerBuildingRow,
  now: number,
): BuildingState {
  const building = isBuildingType(row.buildingType) ? tables.buildingsByType.get(row.buildingType) : undefined;
  const def = getBuildingLevelDefinition(tables, row.buildingType, row.level);
  if (!building || !def) {
    throw appError('INTERNAL_ERROR', `玩家建筑引用了不存在的配置: ${row.buildingType} Lv.${row.level}`);
  }
  const productionPerHour = { ...def.productionPerHour };
  const effects = buildEffectiveBuildingEffects(tables, row.buildingType, row.level, def.effects);
  const nextLevelDef =
    row.level < building.maxLevel ? getBuildingLevelDefinition(tables, row.buildingType, row.level + 1) : null;
  return {
    id: row.id,
    buildingType: row.buildingType as BuildingState['buildingType'],
    level: row.level,
    lastCollectedAt: row.lastCollectedAt,
    upgradeFinishAt: row.upgradeFinishAt,
    productionPerHour,
    pendingProduction: pendingProductionForBuilding(tables, techLevels, productionPerHour, row.lastCollectedAt, now),
    effects,
    isUpgrading: row.upgradeFinishAt !== null,
    nextUpgrade:
      row.level < building.maxLevel
        ? (() => {
            const cost = calcBuildingUpgradeCost(building, row.level + 1);
            return {
              level: cost.level,
              copperCost: cost.copperCost,
              timeSec: cost.timeSec,
              effects: nextLevelDef
                ? buildEffectiveBuildingEffects(tables, row.buildingType, cost.level, nextLevelDef.effects)
                : [],
            };
          })()
        : null,
  };
}

function toInventoryState(row: PlayerInventoryRow): InventoryItemState {
  return {
    id: row.id,
    itemId: row.itemId,
    quantity: row.quantity,
    enhanceLevel: row.enhanceLevel,
    extraStats: parseExtraStats(row.extraStatsJson),
  };
}

export function toCampaignProgress(
  row: PlayerCampaignRow,
  today?: string,
): PlayerStateResponse['campaign'][number] {
  const dailyAttempts = today !== undefined && utcDateString(row.updatedAt) !== today ? 0 : row.dailyAttempts;
  return {
    stageId: row.stageId,
    stars: row.stars,
    clearedAt: row.clearedAt,
    dailyAttempts,
    clears: row.clears,
  };
}

export function toPlayerProfile(
  player: PlayerRow,
  stamina: number,
  lastStaminaAt: number,
  nextStaminaAt: number | null,
  nowMs: number,
): PlayerStateResponse['player'] {
  const checkinProgress = resolveCheckinProgress(player, nowMs);
  return {
    id: player.id,
    userId: player.userId,
    name: player.name,
    level: player.level,
    exp: player.exp,
    vipLevel: player.vipLevel,
    vipGrowth: player.vipGrowth,
    mainHeroFormId: player.mainHeroFormId,
    mainHeroActiveSkillId: player.mainHeroActiveSkillId,
    copper: player.copper,
    gold: player.gold,
    spirit: player.spirit,
    stamina,
    maxStamina: player.maxStamina,
    friendship: player.friendship,
    combatPower: player.combatPower,
    lastStaminaAt,
    nextStaminaAt,
    checkedInToday: checkinProgress.checkedInToday,
    checkinStreak: player.checkinStreak,
    effectiveStreak: checkinProgress.effectiveStreak,
    nextCheckinDay: checkinProgress.nextCheckinDay,
    lastCheckinDate: player.lastCheckinDate,
    mainStageId: player.mainStageId,
    createdAt: player.createdAt,
    updatedAt: player.updatedAt,
  };
}

/**
 * 惰性结算并返回完整玩家状态；所有落库更新均发生在调用方事务中。
 */
export async function settlePlayerState(
  repos: Repositories,
  tables: LoadedTables,
  playerId: string,
  now: number,
): Promise<PlayerStateResponse> {
  return buildPlayerState(repos, tables, playerId, now, true);
}

/**
 * 只读结算投影（GET 只读路径专用）：不锁玩家行、不写体力/建筑/事件/战力/新手引导，
 * 仅基于当前数据库行在内存中合成与 settlePlayerState 同口径的 PlayerStateResponse。
 */
export async function previewPlayerStateReadOnly(
  repos: Repositories,
  tables: LoadedTables,
  playerId: string,
  now: number,
): Promise<PlayerStateResponse> {
  return buildPlayerState(repos, tables, playerId, now, false);
}

async function buildPlayerState(
  repos: Repositories,
  tables: LoadedTables,
  playerId: string,
  now: number,
  persist: boolean,
): Promise<PlayerStateResponse> {
  // 结算会写回体力恢复、战力、城市事件等状态，必须先锁当前玩家自己的行；只读投影不取锁。
  let player = persist
    ? await repos.players.findByIdForUpdate(playerId)
    : await repos.players.findById(playerId);
  if (!player) throw appError('NOT_FOUND', '玩家不存在');

  const patch: Partial<typeof player> = {};
  const techSpiritRow = await repos.techSpirit.findByPlayerId(playerId);
  const techSpirit = parseTechSpiritRow(techSpiritRow);

  // 1) 体力恢复
  const staminaResult = calcStaminaRecovery(player.stamina, player.maxStamina, player.lastStaminaAt, now);
  if (staminaResult.stamina !== player.stamina) {
    patch.stamina = staminaResult.stamina;
    // 体力未满时保留恢复周期的余数锚点；达到上限时无需把锚点改写为 now（避免满体力空转写库），
    // 下次消耗粮草时由业务路由把锚点重置为消耗时刻。
    if (staminaResult.stamina < player.maxStamina && staminaResult.lastAtMs !== player.lastStaminaAt) {
      patch.lastStaminaAt = staminaResult.lastAtMs;
    }
  }

  // 2) 建筑升级完工
  let buildings = await repos.buildings.listByPlayer(playerId);
  for (let i = 0; i < buildings.length; i += 1) {
    const row = buildings[i];
    if (!row || row.upgradeFinishAt === null || row.upgradeFinishAt > now) continue;
    const buildingDef = isBuildingType(row.buildingType) ? tables.buildingsByType.get(row.buildingType) : undefined;
    if (!buildingDef) continue;
    const nextLevel = Math.min(buildingDef.maxLevel, row.level + 1);
    const finished: PlayerBuildingRow = { ...row, level: nextLevel, upgradeFinishAt: null, updatedAt: now };
    if (persist) await repos.buildings.update(row.id, { level: nextLevel, upgradeFinishAt: null, updatedAt: now });
    buildings[i] = finished;
  }

  // 3) 事件过期、按波次刷新与历史裁剪：完成后不立即补刷，且仅保留最近 2 波历史记录。
  let events: PlayerCityEventRow[] = await repos.events.listByPlayer(playerId);
  let eventsChanged = false;
  for (let i = 0; i < events.length; i += 1) {
    const event = events[i];
    if (!event || event.status !== 'ACTIVE' || event.expiresAt > now) continue;
    if (persist) await repos.events.update(event.id, { status: 'EXPIRED', finishedAt: now });
    events[i] = { ...event, status: 'EXPIRED', finishedAt: now };
    eventsChanged = true;
  }
  const hasActiveEvents = events.some((event) => event.status === 'ACTIVE');
  const latestExpiresAt = events.reduce((max, event) => Math.max(max, event.expiresAt), 0);
  const waveDue = events.length === 0 || latestExpiresAt <= now;
  if (!hasActiveEvents && waveDue) {
    // 裁剪超出保留上限的历史事件，避免 player_city_events 表与状态快照无限增长。
    const finishedEvents = events
      .filter((event) => event.status !== 'ACTIVE')
      .sort((a, b) => (b.finishedAt ?? b.createdAt) - (a.finishedAt ?? a.createdAt) || (b.id < a.id ? -1 : 1));
    if (finishedEvents.length > MAX_RETAINED_FINISHED_EVENTS) {
      const staleIds = finishedEvents.slice(MAX_RETAINED_FINISHED_EVENTS).map((event) => event.id);
      if (persist) {
        await repos.events.deleteByIds(staleIds);
      } else {
        const staleSet = new Set(staleIds);
        events = events.filter((event) => !staleSet.has(event.id));
      }
    }
    const waveIndex = Math.max(0, Math.floor(now / CITY_EVENT_TTL_MS));
    const rowsToAdd = buildCityEventWave(playerId, waveIndex, now, tables);
    if (persist) {
      await repos.events.createMany(rowsToAdd);
      events = await repos.events.listByPlayer(playerId);
    } else {
      events = [
        ...events,
        ...rowsToAdd.map((row, index) => ({ ...row, id: `preview-wave-${waveIndex}-${index}` }) as PlayerCityEventRow),
      ];
    }
    eventsChanged = true;
  }
  if (persist && eventsChanged) {
    events = await repos.events.listByPlayer(playerId);
  }

  // 4) 武将属性与战力（WP7 主角天赋 + WP8 将星录 + WP9 羁绊/官职/聚魂 + WP10 装备/护符/法宝/宝石/符石/科技树 + WP14A 神格；旧 P7 神器/宝石/符文已随 Wave R3 下线）
  const [heroRows, formationRow, mainHeroTalentBonuses, wp8ModifierSummary, wp9Modifiers, wp10BonusesByHeroId, godListBonuses, spiritRow, spiritsParity] = await Promise.all([
    repos.heroes.listByPlayer(playerId),
    repos.formations.findByPlayerId(playerId),
    loadMainHeroTalentBonuses(repos, playerId),
    loadWp8ModifierSummary(repos, tables, playerId),
    loadWp9ModifierSet(repos, tables, playerId),
    loadWp10HeroBonusesMap(repos, tables.dir, playerId, {
      equipEnhancePct: summarizeBuildingEffects(tables, buildings).equipEnhancePct,
    }),
    loadWp14aGodListBonuses(repos, tables, playerId),
    repos.spiritStates.findByPlayerId(playerId),
    loadSpiritsParity(tables.dir),
  ]);
  // 全队词条加成（灵兽专精已接入；主城拼图/军团科技/称号从同一入口追加）：与 WP10 词条同口径进入面板与战力
  const teamAttributeBonuses = await loadTeamAttributeBonuses(repos, tables.dir, playerId, {
    spiritsParity,
    spiritRow,
    tables,
  });
  const roster = computeRoster(
    tables,
    buildings,
    techSpirit,
    heroRows,
    formationRow,
    player.fairyId ?? null,
    mainHeroTalentBonuses,
    wp8ModifierSummary,
    wp9Modifiers,
    wp10BonusesByHeroId,
    godListBonuses,
    teamAttributeBonuses,
  );
  if (roster.combatPower !== player.combatPower) patch.combatPower = roster.combatPower;

  if (Object.keys(patch).length > 0) {
    patch.updatedAt = now;
    if (persist) {
      await repos.players.update(playerId, patch);
      const refreshed = await repos.players.findById(playerId);
      if (refreshed) player = refreshed;
    } else {
      player = { ...player, ...patch };
    }
  }

  const inventoryRows = await repos.inventory.listByPlayer(playerId);
  const campaignRows = await repos.campaign.listByPlayer(playerId);
  const today = utcDateString(now);

  const eventsState: CityEventState[] = events.map((event) => toCityEventState(event));
  const buildingStates = buildings.map((row) => toBuildingState(tables, techSpirit.techLevels, row, now));
  const onboarding = persist
    ? await syncOnboardingStateInTx(repos.onboarding, playerId, player.level, now)
    : await previewOnboardingStateReadOnly(repos.onboarding, playerId, player.level);

  return {
    player: toPlayerProfile(
      player,
      staminaResult.stamina,
      staminaResult.lastAtMs,
      staminaResult.nextRecoveryAt,
      now,
    ),
    buildings: buildingStates,
    heroes: roster.heroStates,
    formation: roster.formation,
    formationTemplateId: roster.formationTemplateId,
    luoshuLevel: formationRow?.luoshuLevel ?? 0,
    formationEffects: { ...roster.formationEffects },
    inventory: inventoryRows.map(toInventoryState),
    events: eventsState,
    campaign: campaignRows.map((row) => toCampaignProgress(row, today)),
    techSpirit: {
      techLevels: { ...techSpirit.techLevels },
      starSpiritNodes: { ...techSpirit.starSpiritNodes },
    },
    onboarding,
  };
}

/** 事务包装：独立加载玩家全量快照。 */
export async function getPlayerState(
  handle: DatabaseHandle,
  tables: LoadedTables,
  playerId: string,
  now: number,
): Promise<PlayerStateResponse> {
  await ensureOnboardingSchema(handle);
  return handle.withTransaction((tx) => settlePlayerState(createRepositories(tx), tables, playerId, now));
}
