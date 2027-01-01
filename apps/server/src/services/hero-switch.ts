/**
 * Wave 6A · T6A-3 武将互换 / 培养无损转换服务（CSGeneralSwitch_0x3A9 → SCGeneralSwitch_0x3A9）。
 *
 * 语义模型（heroIdA / heroIdB 均为 `player_heroes.id` 武将实例 id，不是模板 templateId）：
 * 1. 实例行身份（id、playerId、templateId、isMainHero、createdAt）保持不变；
 * 2. 培养/进度互换：交换两行 `level`、`exp`、`star`，并同事务无损互换双方 WP9 聚魂 `player_souls`（主角 `isMainHero=true` 禁止互换）；
 * 3. `swapEquipment=true`：交换双方全部已穿戴装备归属——
 *    WP10 装备 `wp10Equipment`、WP10 护符 `wp10Amulets`、WP10 符石 `wp10Runes`（保留各自 slotIndex）、
 *    旧 P5 装备 `player_equipment` 与护符 `player_amulets`、旧 P7 宝石/符石 `p7_player_gems`/`p7_player_runes` 的
 *    `equippedHeroId`，以及 `player_heroes` 行上的
 *    `equipmentJson` / `amuletId` 镜像字段；WP10 宝石绑定在护符 `equippedAmuletId` 上，随护符自动转移。
 *    `swapEquipment=false` 时上述装备与护符归属全部不动。
 * 4. `swapArtifact=true`：交换 WP10 法宝 `wp10Artifacts` 与旧 P7 法宝 `p7_player_artifacts` 的 `equippedHeroId`
 *    （法宝行自身的 level/exp/forgeLevel 等养成随法宝实例一起转给另一将）。`swapArtifact=false` 时法宝保持各自
 *    原穿戴不动（注：原版 `change_artifact=false` 会卸下双方法宝；本实现按任务单契约「swapArtifact=false 时不换法宝」
 *    执行，不意外卸装）。
 * 5. 阵型引用同步对调（阵型存的是 `player_heroes.id` 实例 id）：
 *    - 主阵型 `player_formations.slot0..8` 中 A↔B 互换（所以 A 的原阵位槽会被 B 占据，形成「阵位引用变化」）；
 *    - 阵型预设 `formation_set_heroes` 中所有涉及 A 或 B 的 set 用 `replaceHeroes` 同事务先删后插（避开 set+slot /
 *      set+heroId 唯一索引的瞬时冲突），行的 `slot` 不变、`heroId` 改为对调后的实例 id；对带 WP10 快照字段的行同步把
 *      快照装备/护符/法宝/符石列表刷新为该实例互换后真实穿戴，避免日后激活预设把装备换回旧归属。
 * 6. 执行全程在单个事务内完成，结束时调用 `settlePlayerState` 触发服务端权威属性与总战力重算；preview 纯只读不写库。
 */
import { randomUUID } from 'node:crypto';
import {
  computeCombatPower,
  getAllowedGodSlotTemplateIds,
  resolveTalentArmyId,
  type Wp9HeroSystemsTablesData,
  type Wp10ComputedBonusSummary,
  type Wp10Tables,
} from '@js/shared';
import type {
  HeroSwitchFormationChange,
  HeroSwitchPreviewResponse,
  HeroSwitchRequest,
  HeroSwitchResponse,
  HeroSwitchSidePreview,
  HeroSwitchSoulSummary,
} from '@js/shared';
import type { LoadedTables } from '../config/table-loader.js';
import type { Repositories } from '../db/repositories.js';
import type {
  FormationSetHeroRow,
  FormationSetRow,
  NewFormationSetHeroRow,
  PlayerFormationRow,
  PlayerHeroRow,
} from '../db/schema.js';
import type {
  Wp9HeroTalentRow,
  Wp9ReputationRow,
  Wp9SoulRow,
  Wp9TrainingRow,
} from '../db/wp9-hero-systems.schema.js';
import type {
  Wp10AmuletRow,
  Wp10ArtifactRow,
  Wp10EquipmentRow,
  Wp10GemRow,
  Wp10RuneRow,
} from '../db/wp10-equipment-tech.schema.js';
import { parseTechSpiritRow, summarizeBuildingEffects } from '../domain/player-modifiers.js';
import { loadWp14aGodListBonuses } from '../domain/wp14a-godlist.js';
import { buildWp9ModifierSet } from '../domain/wp9-modifiers.js';
import { appError } from '../lib/errors.js';
import { loadMainHeroTalentBonuses } from './main-hero-talents.js';
import { computeRoster, formationSlotsToArray, settlePlayerState } from './player-state.js';
import { loadSpiritsParity } from './spirits-config.js';
import { loadTeamAttributeBonuses } from './team-attribute-bonuses.js';
import { computeWp10Bonuses, loadWp10Tables } from './wp10-equipment-tech.js';
import { getWp14aConfig } from './wp14a-config.js';
import { loadWp8ModifierSummary } from './wp8-modifiers.js';
import { loadWp9Tables } from './wp9-modifier-loader.js';

export const MAIN_FORMATION_CHANGE_ID = 'main';

export interface SwitchSourceState {
  heroes: PlayerHeroRow[];
  formationRow: PlayerFormationRow | null;
  formationSets: FormationSetRow[];
  setHeroes: FormationSetHeroRow[];
  wp9Souls: Wp9SoulRow[];
  wp10Equipment: Wp10EquipmentRow[];
  wp10Amulets: Wp10AmuletRow[];
  wp10Artifacts: Wp10ArtifactRow[];
  wp10Runes: Wp10RuneRow[];
  p5Equipment: Array<{ id: string; equippedHeroId: string | null }>;
  p5Amulets: Array<{ id: string; equippedHeroId: string | null }>;
  p7Artifacts: Array<{ id: string; equippedHeroId: string | null }>;
  p7Gems: Array<{ id: string; equippedHeroId: string | null }>;
  p7Runes: Array<{ id: string; equippedHeroId: string | null }>;
}

type SoulTransferOp =
  | {
      kind: 'update';
      heroId: string;
      patch: Pick<
        Wp9SoulRow,
        | 'blue'
        | 'purple'
        | 'orange'
        | 'red'
        | 'soulLevel'
        | 'soulExp'
        | 'skillPoints'
        | 'gatherLevel'
        | 'gatherUsedToday'
        | 'gatherDate'
        | 'updatedAt'
      >;
    }
  | {
      kind: 'move';
      fromHeroId: string;
      toHeroId: string;
      row: Pick<
        Wp9SoulRow,
        | 'blue'
        | 'purple'
        | 'orange'
        | 'red'
        | 'soulLevel'
        | 'soulExp'
        | 'skillPoints'
        | 'gatherLevel'
        | 'gatherUsedToday'
        | 'gatherDate'
      >;
    };

type OwnerChangeCategory =
  | 'wp10Equipment'
  | 'wp10Amulet'
  | 'wp10Artifact'
  | 'wp10Rune'
  | 'p5Equipment'
  | 'p5Amulet'
  | 'p7Artifact'
  | 'p7Gem'
  | 'p7Rune';

interface OwnerChange {
  category: OwnerChangeCategory;
  id: string;
  owner: string | null;
}

interface SwitchComputation {
  preview: HeroSwitchPreviewResponse;
  heroUpdates: Array<{
    id: string;
    patch: Partial<Omit<PlayerHeroRow, 'id' | 'playerId'>>;
  }>;
  soulOps: SoulTransferOp[];
  ownerChanges: OwnerChange[];
  mainSlotsChanged: boolean;
  mainSlotsAfter: (string | null)[];
  mainFormationTemplateId: string;
  mainFormationLuoshuLevel: number;
  presetReplacements: Array<{ setId: string; rows: NewFormationSetHeroRow[] }>;
}

function swapPairId(value: string | null, heroIdA: string, heroIdB: string): string | null {
  if (value === heroIdA) return heroIdB;
  if (value === heroIdB) return heroIdA;
  return value;
}

function occupiedSlotRefs(slots: ReadonlyArray<string | null>) {
  const refs: Array<{ slot: number; heroId: string }> = [];
  slots.forEach((heroId, slot) => {
    if (heroId !== null) refs.push({ slot, heroId });
  });
  return refs;
}

function slotsEqual(a: ReadonlyArray<string | null>, b: ReadonlyArray<string | null>): boolean {
  return a.length === b.length && a.every((v, i) => v === b[i]);
}

async function loadSourceState(repos: Repositories, playerId: string): Promise<SwitchSourceState> {
  const [
    heroes,
    formationRow,
    formationSets,
    setHeroes,
    wp9Souls,
    wp10Equipment,
    wp10Amulets,
    wp10Artifacts,
    wp10Runes,
    p5EquipmentRows,
    p5AmuletRows,
    p7ArtifactRows,
    p7GemRows,
    p7RuneRows,
  ] = await Promise.all([
    repos.heroes.listByPlayer(playerId),
    repos.formations.findByPlayerId(playerId),
    repos.formationSets.listByPlayer(playerId),
    repos.formationSets.listHeroesByPlayer(playerId),
    repos.wp9.souls.listByPlayer(playerId),
    repos.wp10.equipment.listByPlayer(playerId),
    repos.wp10.amulets.listByPlayer(playerId),
    repos.wp10.artifacts.listByPlayer(playerId),
    repos.wp10.runes.listByPlayer(playerId),
    repos.p5.equipment.listByPlayer(playerId),
    repos.p5.amulets.listByPlayer(playerId),
    repos.p7ArtifactGem.artifacts.listByPlayer(playerId),
    repos.p7ArtifactGem.gems.listByPlayer(playerId),
    repos.p7ArtifactGem.runes.listByPlayer(playerId),
  ]);
  return {
    heroes,
    formationRow,
    formationSets,
    setHeroes,
    wp9Souls,
    wp10Equipment,
    wp10Amulets,
    wp10Artifacts,
    wp10Runes,
    p5Equipment: p5EquipmentRows.map((r) => ({ id: r.id, equippedHeroId: r.equippedHeroId })),
    p5Amulets: p5AmuletRows.map((r) => ({ id: r.id, equippedHeroId: r.equippedHeroId })),
    p7Artifacts: p7ArtifactRows.map((r) => ({ id: r.id, equippedHeroId: r.equippedHeroId })),
    p7Gems: p7GemRows.map((r) => ({ id: r.id, equippedHeroId: r.equippedHeroId })),
    p7Runes: p7RuneRows.map((r) => ({ id: r.id, equippedHeroId: r.equippedHeroId })),
  };
}

function validateSwitchPair(source: SwitchSourceState, playerId: string, heroIdA: string, heroIdB: string) {
  if (heroIdA === heroIdB) {
    throw appError('VALIDATION_ERROR', '不能与同一个武将互换（heroIdA 与 heroIdB 相同）');
  }
  const heroA = source.heroes.find((h) => h.id === heroIdA) ?? null;
  const heroB = source.heroes.find((h) => h.id === heroIdB) ?? null;
  if (!heroA || heroA.playerId !== playerId) {
    throw appError('NOT_FOUND', '武将 A 不存在或不属于当前玩家');
  }
  if (!heroB || heroB.playerId !== playerId) {
    throw appError('NOT_FOUND', '武将 B 不存在或不属于当前玩家');
  }
  if (heroA.isMainHero || heroB.isMainHero) {
    throw appError('VALIDATION_ERROR', '主角（主公）不可参与武将互换');
  }
  return { heroA, heroB };
}

function toSoulSummary(row: Wp9SoulRow | null | undefined): HeroSwitchSoulSummary {
  return {
    soulLevel: Math.max(1, row?.soulLevel ?? 1),
    soulExp: Math.max(0, row?.soulExp ?? 0),
    blue: Math.max(0, row?.blue ?? 0),
    purple: Math.max(0, row?.purple ?? 0),
    orange: Math.max(0, row?.orange ?? 0),
    red: Math.max(0, row?.red ?? 0),
    skillPoints: Math.max(0, row?.skillPoints ?? 0),
    gatherLevel: Math.max(1, row?.gatherLevel ?? 1),
  };
}

function buildSideSnapshot(
  heroRow: PlayerHeroRow,
  formationRow: PlayerFormationRow | null,
  soulRow: Wp9SoulRow | null | undefined,
  wp10Equipment: readonly { id: string; equippedHeroId: string | null }[],
  wp10Amulets: readonly { id: string; equippedHeroId: string | null; createdAt: number }[],
  wp10Artifacts: readonly { id: string; equippedHeroId: string | null; createdAt: number }[],
  powerByHeroId: ReadonlyMap<string, number>,
  name: string,
): HeroSwitchSidePreview {
  const equipmentIds = wp10Equipment
    .filter((row) => row.equippedHeroId === heroRow.id)
    .map((row) => row.id)
    .sort();
  const amulet =
    wp10Amulets
      .filter((row) => row.equippedHeroId === heroRow.id)
      .sort((a, b) => a.createdAt - b.createdAt || a.id.localeCompare(b.id))[0] ?? null;
  const artifact =
    wp10Artifacts
      .filter((row) => row.equippedHeroId === heroRow.id)
      .sort((a, b) => a.createdAt - b.createdAt || a.id.localeCompare(b.id))[0] ?? null;
  const mainSlots = formationSlotsToArray(formationRow);
  const formationSlots = mainSlots.flatMap((id, slot) => (id === heroRow.id ? [slot] : []));
  return {
    heroId: heroRow.id,
    templateId: heroRow.templateId,
    name,
    level: heroRow.level,
    exp: heroRow.exp,
    star: heroRow.star,
    soul: toSoulSummary(soulRow),
    equipmentCount: equipmentIds.length,
    equipmentIds,
    amuletId: amulet?.id ?? null,
    artifactId: artifact?.id ?? null,
    formationSlots,
    combatPower: powerByHeroId.get(heroRow.id) ?? 0,
  };
}

export interface HeroSwitchRosterContext {
  fairyId: string | null;
  mainHeroTalentBonuses: Parameters<typeof computeRoster>[6];
  wp8ModifierSummary: Parameters<typeof computeRoster>[7];
  wp9Tables: Wp9HeroSystemsTablesData | null;
  wp9Reputation: Wp9ReputationRow | null;
  wp9Talents: Wp9HeroTalentRow[];
  wp9Training: Wp9TrainingRow[];
  heroArmyIds: ReadonlyMap<string, number>;
  godListBonuses: Parameters<typeof computeRoster>[10];
  teamAttributeBonuses: Parameters<typeof computeRoster>[11];
  wp10Tables: Wp10Tables | null;
  wp10Gems: Wp10GemRow[];
  wp10TechLevels: Record<string, number>;
  godAllowedTemplatesBySlot: ReadonlyMap<number, readonly string[]>;
}

async function loadRosterContext(
  repos: Repositories,
  tables: LoadedTables,
  playerId: string,
  heroRows: readonly PlayerHeroRow[],
): Promise<HeroSwitchRosterContext> {
  const [
    player,
    mainHeroTalentBonuses,
    wp8ModifierSummary,
    wp9Tables,
    wp9Reputation,
    wp9Talents,
    wp9Training,
    godListBonuses,
    spiritRow,
    spiritsParity,
    wp10Gems,
    wp10TechNodes,
    wp10Tables,
    godConfig,
  ] = await Promise.all([
    repos.players.findById(playerId),
    loadMainHeroTalentBonuses(repos, playerId),
    loadWp8ModifierSummary(repos, tables, playerId),
    loadWp9Tables(tables.dir).catch(() => null),
    repos.wp9.reputation.findByPlayer(playerId),
    repos.wp9.talents.listByPlayer(playerId),
    repos.wp9.training.listByPlayer(playerId),
    loadWp14aGodListBonuses(repos, tables, playerId),
    repos.spiritStates.findByPlayerId(playerId),
    loadSpiritsParity(tables.dir),
    repos.wp10.gems.listByPlayer(playerId),
    repos.wp10.techNodes.listByPlayer(playerId),
    loadWp10Tables(tables.dir).catch(() => null),
    getWp14aConfig(tables).catch(() => null),
  ]);
  const teamAttributeBonuses = await loadTeamAttributeBonuses(repos, tables.dir, playerId, {
    spiritsParity,
    spiritRow,
    tables,
  });
  const heroArmyIds = new Map<string, number>();
  for (const heroRow of heroRows) {
    const hero = tables.heroesById.get(heroRow.templateId);
    if (!hero) continue;
    heroArmyIds.set(
      heroRow.id,
      resolveTalentArmyId(
        heroRow.templateId,
        hero.heroClass,
        heroRow.isMainHero ? player?.mainHeroFormId : undefined,
      ),
    );
  }
  const wp10TechLevels: Record<string, number> = {};
  for (const row of wp10TechNodes) {
    if (row.level > 0) wp10TechLevels[String(row.nodeId)] = row.level;
  }
  const godAllowedTemplatesBySlot = new Map<number, readonly string[]>();
  if (godConfig) {
    for (const slot of godConfig.godList.slot_templates) {
      godAllowedTemplatesBySlot.set(slot.id, getAllowedGodSlotTemplateIds(godConfig, slot.id));
    }
  }
  return {
    fairyId: player?.fairyId ?? null,
    mainHeroTalentBonuses,
    wp8ModifierSummary,
    wp9Tables,
    wp9Reputation,
    wp9Talents,
    wp9Training,
    heroArmyIds,
    godListBonuses,
    teamAttributeBonuses,
    wp10Tables,
    wp10Gems,
    wp10TechLevels,
    godAllowedTemplatesBySlot,
  };
}

/**
 * 纯函数：计算互换预览与全部落库补丁（不访问数据库）。
 * preview 与 execute 共用此函数，保证 preview 看到的 after 与 execute 实际写入完全一致。
 */
export function computeSwitchPlan(
  source: SwitchSourceState,
  tables: LoadedTables,
  playerId: string,
  input: HeroSwitchRequest,
  now: number,
  buildingRows: Awaited<ReturnType<Repositories['buildings']['listByPlayer']>>,
  techSpirit: Parameters<typeof computeRoster>[2],
  rosterContext?: HeroSwitchRosterContext,
): SwitchComputation {
  const { heroA, heroB } = validateSwitchPair(source, playerId, input.heroIdA, input.heroIdB);
  const heroIdA = heroA.id;
  const heroIdB = heroB.id;
  const swapEquipment = input.swapEquipment !== false;
  const swapArtifact = input.swapArtifact !== false;

  const heroPatchA: Partial<Omit<PlayerHeroRow, 'id' | 'playerId'>> = {
    level: heroB.level,
    exp: heroB.exp,
    star: heroB.star,
    updatedAt: now,
  };
  const heroPatchB: Partial<Omit<PlayerHeroRow, 'id' | 'playerId'>> = {
    level: heroA.level,
    exp: heroA.exp,
    star: heroA.star,
    updatedAt: now,
  };
  if (swapEquipment) {
    heroPatchA.amuletId = heroB.amuletId;
    heroPatchA.equipmentJson = heroB.equipmentJson;
    heroPatchB.amuletId = heroA.amuletId;
    heroPatchB.equipmentJson = heroA.equipmentJson;
  }

  const heroRowsAfter = source.heroes.map((row) => {
    if (row.id === heroIdA) return { ...row, ...heroPatchA };
    if (row.id === heroIdB) return { ...row, ...heroPatchB };
    return row;
  });

  // 各装备/护符/法宝/符石集合的互换后归属映射（Map<rowId, newOwner>）
  const wp10EquipOwnerAfter = new Map(source.wp10Equipment.map((r) => [r.id, swapEquipment ? swapPairId(r.equippedHeroId, heroIdA, heroIdB) : r.equippedHeroId]));
  const wp10AmuletOwnerAfter = new Map(source.wp10Amulets.map((r) => [r.id, swapEquipment ? swapPairId(r.equippedHeroId, heroIdA, heroIdB) : r.equippedHeroId]));
  const wp10ArtifactOwnerAfter = new Map(source.wp10Artifacts.map((r) => [r.id, swapArtifact ? swapPairId(r.equippedHeroId, heroIdA, heroIdB) : r.equippedHeroId]));
  const wp10RuneOwnerAfter = new Map(source.wp10Runes.map((r) => [r.id, swapEquipment ? swapPairId(r.equippedHeroId, heroIdA, heroIdB) : r.equippedHeroId]));
  const p5EquipOwnerAfter = new Map(source.p5Equipment.map((r) => [r.id, swapEquipment ? swapPairId(r.equippedHeroId, heroIdA, heroIdB) : r.equippedHeroId]));
  const p5AmuletOwnerAfter = new Map(source.p5Amulets.map((r) => [r.id, swapEquipment ? swapPairId(r.equippedHeroId, heroIdA, heroIdB) : r.equippedHeroId]));
  const p7ArtifactOwnerAfter = new Map(source.p7Artifacts.map((r) => [r.id, swapArtifact ? swapPairId(r.equippedHeroId, heroIdA, heroIdB) : r.equippedHeroId]));
  const p7GemOwnerAfter = new Map(source.p7Gems.map((r) => [r.id, swapEquipment ? swapPairId(r.equippedHeroId, heroIdA, heroIdB) : r.equippedHeroId]));
  const p7RuneOwnerAfter = new Map(source.p7Runes.map((r) => [r.id, swapEquipment ? swapPairId(r.equippedHeroId, heroIdA, heroIdB) : r.equippedHeroId]));

  const ownerChanges: OwnerChange[] = [];
  const collectOwnerChanges = (
    category: OwnerChangeCategory,
    rows: readonly { id: string; equippedHeroId: string | null }[],
    afterMap: ReadonlyMap<string, string | null>,
  ) => {
    for (const row of rows) {
      const nextOwner = afterMap.get(row.id) ?? null;
      if (nextOwner !== row.equippedHeroId) ownerChanges.push({ category, id: row.id, owner: nextOwner });
    }
  };
  collectOwnerChanges('wp10Equipment', source.wp10Equipment, wp10EquipOwnerAfter);
  collectOwnerChanges('wp10Amulet', source.wp10Amulets, wp10AmuletOwnerAfter);
  collectOwnerChanges('wp10Artifact', source.wp10Artifacts, wp10ArtifactOwnerAfter);
  collectOwnerChanges('wp10Rune', source.wp10Runes, wp10RuneOwnerAfter);
  collectOwnerChanges('p5Equipment', source.p5Equipment, p5EquipOwnerAfter);
  collectOwnerChanges('p5Amulet', source.p5Amulets, p5AmuletOwnerAfter);
  collectOwnerChanges('p7Artifact', source.p7Artifacts, p7ArtifactOwnerAfter);
  collectOwnerChanges('p7Gem', source.p7Gems, p7GemOwnerAfter);
  collectOwnerChanges('p7Rune', source.p7Runes, p7RuneOwnerAfter);

  // WP10 行投影（用于 snapshot 与预设快照刷新）
  const wp10EquipAfter = source.wp10Equipment.map((r) => ({ id: r.id, equippedHeroId: wp10EquipOwnerAfter.get(r.id) ?? null }));
  const wp10AmuletAfter = source.wp10Amulets.map((r) => ({
    id: r.id,
    equippedHeroId: wp10AmuletOwnerAfter.get(r.id) ?? null,
    createdAt: r.createdAt,
  }));
  const wp10ArtifactAfter = source.wp10Artifacts.map((r) => ({
    id: r.id,
    equippedHeroId: wp10ArtifactOwnerAfter.get(r.id) ?? null,
    createdAt: r.createdAt,
  }));

  const runeIdsByOwnerAfter = new Map<string, string[]>();
  for (const row of source.wp10Runes) {
    const owner = wp10RuneOwnerAfter.get(row.id) ?? null;
    if (owner === null) continue;
    const list = runeIdsByOwnerAfter.get(owner) ?? [];
    list.push(row.id);
    runeIdsByOwnerAfter.set(owner, list);
  }
  for (const list of runeIdsByOwnerAfter.values()) list.sort();
  const pickFirstAmuletId = (owner: string): string | null =>
    source.wp10Amulets
      .filter((r) => (wp10AmuletOwnerAfter.get(r.id) ?? null) === owner)
      .sort((a, b) => a.createdAt - b.createdAt || a.id.localeCompare(b.id))[0]?.id ?? null;
  const pickFirstArtifactId = (owner: string): string | null =>
    source.wp10Artifacts
      .filter((r) => (wp10ArtifactOwnerAfter.get(r.id) ?? null) === owner)
      .sort((a, b) => a.createdAt - b.createdAt || a.id.localeCompare(b.id))[0]?.id ?? null;

  // 主阵型槽位互换（引用的是实例 id：A 原位置变 B，B 原位置变 A）
  const mainSlotsBefore = formationSlotsToArray(source.formationRow);
  const mainSlotsAfter = mainSlotsBefore.map((id) => swapPairId(id, heroIdA, heroIdB));
  const mainFormationTemplateId = source.formationRow?.formationTemplateId ?? '1';
  const mainFormationLuoshuLevel = source.formationRow?.luoshuLevel ?? 0;
  const mainFormationRowAfter: PlayerFormationRow | null = source.formationRow
    ? {
        ...source.formationRow,
        slot0: mainSlotsAfter[0] ?? null,
        slot1: mainSlotsAfter[1] ?? null,
        slot2: mainSlotsAfter[2] ?? null,
        slot3: mainSlotsAfter[3] ?? null,
        slot4: mainSlotsAfter[4] ?? null,
        slot5: mainSlotsAfter[5] ?? null,
        slot6: mainSlotsAfter[6] ?? null,
        slot7: mainSlotsAfter[7] ?? null,
        slot8: mainSlotsAfter[8] ?? null,
        updatedAt: now,
      }
    : null;

  const wp10EquipRowsAfter: Wp10EquipmentRow[] = source.wp10Equipment.map((r) => ({
    ...r,
    equippedHeroId: wp10EquipOwnerAfter.get(r.id) ?? null,
  }));
  const wp10AmuletRowsAfter: Wp10AmuletRow[] = source.wp10Amulets.map((r) => ({
    ...r,
    equippedHeroId: wp10AmuletOwnerAfter.get(r.id) ?? null,
  }));
  const wp10ArtifactRowsAfter: Wp10ArtifactRow[] = source.wp10Artifacts.map((r) => ({
    ...r,
    equippedHeroId: wp10ArtifactOwnerAfter.get(r.id) ?? null,
  }));
  const wp10RuneRowsAfter: Wp10RuneRow[] = source.wp10Runes.map((r) => ({
    ...r,
    equippedHeroId: wp10RuneOwnerAfter.get(r.id) ?? null,
  }));

  const wp10BonusesFor = (
    heroRows: readonly PlayerHeroRow[],
    equipment: readonly Wp10EquipmentRow[],
    amulets: readonly Wp10AmuletRow[],
    artifacts: readonly Wp10ArtifactRow[],
    runes: readonly Wp10RuneRow[],
  ): ReadonlyMap<string, Wp10ComputedBonusSummary> | undefined => {
    if (!rosterContext?.wp10Tables) return undefined;
    const heroIds = new Set<string>(heroRows.map((h) => h.id));
    for (const list of [equipment, amulets, artifacts, runes]) {
      for (const row of list) {
        if (row.equippedHeroId) heroIds.add(row.equippedHeroId);
      }
    }
    return computeWp10Bonuses(rosterContext.wp10Tables, {
      heroIds: [...heroIds],
      equipment: [...equipment],
      amulets: [...amulets],
      artifacts: [...artifacts],
      gems: rosterContext.wp10Gems,
      runes: [...runes],
      techLevels: rosterContext.wp10TechLevels,
      equipEnhancePct: summarizeBuildingEffects(tables, buildingRows).equipEnhancePct,
    }).bonusesByHeroId;
  };

  // WP9 聚魂（player_souls）：始终纳入无损培养互换，双侧互换字段、单侧安全迁移，绝不触发唯一索引冲突。
  const soulABefore = source.wp9Souls.find((r) => r.heroId === heroIdA) ?? null;
  const soulBBefore = source.wp9Souls.find((r) => r.heroId === heroIdB) ?? null;
  const soulOps: SoulTransferOp[] = [];
  if (soulABefore && soulBBefore) {
    soulOps.push(
      {
        kind: 'update',
        heroId: heroIdA,
        patch: {
          blue: soulBBefore.blue,
          purple: soulBBefore.purple,
          orange: soulBBefore.orange,
          red: soulBBefore.red,
          soulLevel: soulBBefore.soulLevel,
          soulExp: soulBBefore.soulExp,
          skillPoints: soulBBefore.skillPoints,
          gatherLevel: soulBBefore.gatherLevel,
          gatherUsedToday: soulBBefore.gatherUsedToday,
          gatherDate: soulBBefore.gatherDate,
          updatedAt: now,
        },
      },
      {
        kind: 'update',
        heroId: heroIdB,
        patch: {
          blue: soulABefore.blue,
          purple: soulABefore.purple,
          orange: soulABefore.orange,
          red: soulABefore.red,
          soulLevel: soulABefore.soulLevel,
          soulExp: soulABefore.soulExp,
          skillPoints: soulABefore.skillPoints,
          gatherLevel: soulABefore.gatherLevel,
          gatherUsedToday: soulABefore.gatherUsedToday,
          gatherDate: soulABefore.gatherDate,
          updatedAt: now,
        },
      },
    );
  } else if (soulABefore && !soulBBefore) {
    soulOps.push({
      kind: 'move',
      fromHeroId: heroIdA,
      toHeroId: heroIdB,
      row: {
        blue: soulABefore.blue,
        purple: soulABefore.purple,
        orange: soulABefore.orange,
        red: soulABefore.red,
        soulLevel: soulABefore.soulLevel,
        soulExp: soulABefore.soulExp,
        skillPoints: soulABefore.skillPoints,
        gatherLevel: soulABefore.gatherLevel,
        gatherUsedToday: soulABefore.gatherUsedToday,
        gatherDate: soulABefore.gatherDate,
      },
    });
  } else if (!soulABefore && soulBBefore) {
    soulOps.push({
      kind: 'move',
      fromHeroId: heroIdB,
      toHeroId: heroIdA,
      row: {
        blue: soulBBefore.blue,
        purple: soulBBefore.purple,
        orange: soulBBefore.orange,
        red: soulBBefore.red,
        soulLevel: soulBBefore.soulLevel,
        soulExp: soulBBefore.soulExp,
        skillPoints: soulBBefore.skillPoints,
        gatherLevel: soulBBefore.gatherLevel,
        gatherUsedToday: soulBBefore.gatherUsedToday,
        gatherDate: soulBBefore.gatherDate,
      },
    });
  }

  const wp9SoulsAfter: Wp9SoulRow[] = source.wp9Souls.map((row) => {
    if (row.heroId === heroIdA) return { ...row, heroId: heroIdB, updatedAt: now };
    if (row.heroId === heroIdB) return { ...row, heroId: heroIdA, updatedAt: now };
    return row;
  });
  const soulAAfter = wp9SoulsAfter.find((r) => r.heroId === heroIdA) ?? null;
  const soulBAfter = wp9SoulsAfter.find((r) => r.heroId === heroIdB) ?? null;

  const wp9ModifiersFor = (
    heroRows: readonly PlayerHeroRow[],
    souls: readonly Wp9SoulRow[],
  ): Parameters<typeof computeRoster>[8] => {
    if (!rosterContext?.wp9Tables) return undefined;
    return buildWp9ModifierSet(rosterContext.wp9Tables, {
      ownedTemplateIds: heroRows.map((row) => row.templateId),
      heroArmyIds: rosterContext.heroArmyIds,
      reputation: rosterContext.wp9Reputation,
      souls,
      talents: rosterContext.wp9Talents,
      training: rosterContext.wp9Training,
    });
  };
  const wp9ModifiersBefore = wp9ModifiersFor(source.heroes, source.wp9Souls);
  const wp9ModifiersAfter = wp9ModifiersFor(heroRowsAfter, wp9SoulsAfter);

  const wp10BonusesBefore = wp10BonusesFor(
    source.heroes,
    source.wp10Equipment,
    source.wp10Amulets,
    source.wp10Artifacts,
    source.wp10Runes,
  );
  const wp10BonusesAfter = wp10BonusesFor(
    heroRowsAfter,
    wp10EquipRowsAfter,
    wp10AmuletRowsAfter,
    wp10ArtifactRowsAfter,
    wp10RuneRowsAfter,
  );

  const powerMapFor = (
    heroRows: readonly PlayerHeroRow[],
    formationRow: PlayerFormationRow | null,
    wp9Modifiers: Parameters<typeof computeRoster>[8],
    wp10BonusesByHeroId: ReadonlyMap<string, Wp10ComputedBonusSummary> | undefined,
  ) => {
    const roster = computeRoster(
      tables,
      buildingRows,
      techSpirit,
      heroRows,
      formationRow,
      rosterContext?.fairyId ?? null,
      rosterContext?.mainHeroTalentBonuses,
      rosterContext?.wp8ModifierSummary,
      wp9Modifiers,
      wp10BonusesByHeroId,
      rosterContext?.godListBonuses,
      rosterContext?.teamAttributeBonuses,
    );
    const map = new Map<string, number>();
    for (const [id, stats] of roster.statsByHeroId) {
      map.set(id, computeCombatPower([stats]));
    }
    return map;
  };
  const powerBefore = powerMapFor(source.heroes, source.formationRow, wp9ModifiersBefore, wp10BonusesBefore);
  const powerAfter = powerMapFor(heroRowsAfter, mainFormationRowAfter, wp9ModifiersAfter, wp10BonusesAfter);
  const nameOf = (row: PlayerHeroRow) => tables.heroesById.get(row.templateId)?.name ?? row.templateId;
  const heroTemplateById = new Map(source.heroes.map((h) => [h.id, h.templateId]));

  const heroAAfter = heroRowsAfter.find((r) => r.id === heroIdA)!;
  const heroBAfter = heroRowsAfter.find((r) => r.id === heroIdB)!;
  const sideOptions = {
    wp10EquipmentBefore: source.wp10Equipment.map((r) => ({ id: r.id, equippedHeroId: r.equippedHeroId })),
    wp10AmuletsBefore: source.wp10Amulets,
    wp10ArtifactsBefore: source.wp10Artifacts,
  };

  // 阵型预设：仅修改涉及 A/B 的行，严禁覆写同预设内主角或其他无关武将的独立配装快照。
  const presetReplacements: Array<{ setId: string; rows: NewFormationSetHeroRow[] }> = [];
  const formationChanges: HeroSwitchFormationChange[] = [];
  if (!slotsEqual(mainSlotsBefore, mainSlotsAfter)) {
    formationChanges.push({
      formationId: MAIN_FORMATION_CHANGE_ID,
      kind: 'main',
      name: '主阵型',
      before: occupiedSlotRefs(mainSlotsBefore),
      after: occupiedSlotRefs(mainSlotsAfter),
    });
  }

  const parseJsonIds = (raw: string | null): string[] => {
    if (!raw) return [];
    try {
      const parsed: unknown = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed.filter((v): v is string => typeof v === 'string') : [];
    } catch {
      return [];
    }
  };

  const setIdsWithPair = new Set<string>();
  for (const row of source.setHeroes) {
    if (row.heroId === heroIdA || row.heroId === heroIdB) setIdsWithPair.add(row.setId);
  }
  for (const set of source.formationSets) {
    if (!setIdsWithPair.has(set.id)) continue;
    const setRowsBefore = source.setHeroes
      .filter((r) => r.setId === set.id)
      .sort((a, b) => a.slot - b.slot);
    const rowByHeroId = new Map(setRowsBefore.map((r) => [r.heroId, r]));
    const otherRowsEquipIds = new Set<string>();
    const otherRowsAmuletIds = new Set<string>();
    const otherRowsArtifactIds = new Set<string>();
    const otherRowsRuneIds = new Set<string>();
    for (const row of setRowsBefore) {
      if (row.heroId === heroIdA || row.heroId === heroIdB) continue;
      for (const id of parseJsonIds(row.wp10EquipmentIdsJson)) otherRowsEquipIds.add(id);
      if (row.wp10AmuletId) otherRowsAmuletIds.add(row.wp10AmuletId);
      if (row.wp10ArtifactId) otherRowsArtifactIds.add(row.wp10ArtifactId);
      for (const id of parseJsonIds(row.wp10RuneIdsJson)) otherRowsRuneIds.add(id);
    }

    const newRows: NewFormationSetHeroRow[] = setRowsBefore.map((row) => {
      // 同预设中的非 A/B 武将（含主角）完全保持原样，不触碰其快照或神格槽。
      if (row.heroId !== heroIdA && row.heroId !== heroIdB) {
        return {
          playerId: row.playerId,
          setId: row.setId,
          heroId: row.heroId,
          slot: row.slot,
          weaponEquipmentId: row.weaponEquipmentId,
          armorEquipmentId: row.armorEquipmentId,
          amuletInstanceId: row.amuletInstanceId,
          artifactId: row.artifactId,
          godListSlotId: row.godListSlotId,
          wp10EquipmentIdsJson: row.wp10EquipmentIdsJson,
          wp10AmuletId: row.wp10AmuletId,
          wp10ArtifactId: row.wp10ArtifactId,
          wp10RuneIdsJson: row.wp10RuneIdsJson,
          createdAt: row.createdAt,
        };
      }

      const mappedHeroId = swapPairId(row.heroId, heroIdA, heroIdB)!;
      const peerRow = rowByHeroId.get(mappedHeroId) ?? null;

      // 神格槽有武将模板白名单：若换入的新武将不允许装备该神格槽，自动置 null 防止预设激活失败。
      let nextGodListSlotId = row.godListSlotId;
      if (nextGodListSlotId !== null && rosterContext) {
        const slotIdNum = Number(nextGodListSlotId);
        const allowed = Number.isInteger(slotIdNum)
          ? rosterContext.godAllowedTemplatesBySlot.get(slotIdNum)
          : undefined;
        const mappedTemplateId = heroTemplateById.get(mappedHeroId);
        if (allowed && allowed.length > 0 && (!mappedTemplateId || !allowed.includes(mappedTemplateId))) {
          nextGodListSlotId = null;
        }
      }

      const hasWp10Snapshot =
        row.wp10EquipmentIdsJson !== null ||
        row.wp10AmuletId !== null ||
        row.wp10ArtifactId !== null ||
        row.wp10RuneIdsJson !== null;

      let nextWp10EquipmentIdsJson = row.wp10EquipmentIdsJson;
      let nextWp10AmuletId = row.wp10AmuletId;
      let nextWp10RuneIdsJson = row.wp10RuneIdsJson;
      let nextWp10ArtifactId = row.wp10ArtifactId;

      if (hasWp10Snapshot) {
        if (!swapEquipment) {
          if (peerRow) {
            // 同预设内 A/B 均在场且不换装备：把装备/护符/符石快照跟回原武将，不覆写为实时穿戴。
            nextWp10EquipmentIdsJson = peerRow.wp10EquipmentIdsJson;
            nextWp10AmuletId = peerRow.wp10AmuletId;
            nextWp10RuneIdsJson = peerRow.wp10RuneIdsJson;
          } else {
            // 预设仅含单侧且不换装备：用新武将自身互换后不与同预设其他行冲突的实时穿戴替代，避免引用仍属旧将的装备。
            const ownEquips = source.wp10Equipment
              .filter(
                (eqRow) =>
                  (wp10EquipOwnerAfter.get(eqRow.id) ?? null) === mappedHeroId &&
                  !otherRowsEquipIds.has(eqRow.id),
              )
              .map((eqRow) => eqRow.id)
              .sort();
            const ownAmulet = pickFirstAmuletId(mappedHeroId);
            const ownRunes = (runeIdsByOwnerAfter.get(mappedHeroId) ?? []).filter(
              (id) => !otherRowsRuneIds.has(id),
            );
            nextWp10EquipmentIdsJson = row.wp10EquipmentIdsJson !== null ? JSON.stringify(ownEquips) : null;
            nextWp10AmuletId = ownAmulet && !otherRowsAmuletIds.has(ownAmulet) ? ownAmulet : null;
            nextWp10RuneIdsJson = row.wp10RuneIdsJson !== null ? JSON.stringify(ownRunes) : null;
          }
        }
        if (!swapArtifact) {
          if (peerRow) {
            nextWp10ArtifactId = peerRow.wp10ArtifactId;
          } else {
            const ownArtifact = pickFirstArtifactId(mappedHeroId);
            nextWp10ArtifactId =
              ownArtifact && !otherRowsArtifactIds.has(ownArtifact) ? ownArtifact : null;
          }
        }
      }

      return {
        playerId: row.playerId,
        setId: row.setId,
        heroId: mappedHeroId,
        slot: row.slot,
        weaponEquipmentId: row.weaponEquipmentId,
        armorEquipmentId: row.armorEquipmentId,
        amuletInstanceId: row.amuletInstanceId,
        artifactId: row.artifactId,
        godListSlotId: nextGodListSlotId,
        wp10EquipmentIdsJson: nextWp10EquipmentIdsJson,
        wp10AmuletId: nextWp10AmuletId,
        wp10ArtifactId: nextWp10ArtifactId,
        wp10RuneIdsJson: nextWp10RuneIdsJson,
        createdAt: row.createdAt,
      };
    });
    presetReplacements.push({ setId: set.id, rows: newRows });
    formationChanges.push({
      formationId: set.id,
      kind: 'preset',
      name: set.name,
      before: setRowsBefore.map((r) => ({ slot: r.slot, heroId: r.heroId })),
      after: newRows.map((r) => ({ slot: r.slot, heroId: r.heroId })).sort((a, b) => a.slot - b.slot),
    });
  }

  return {
    preview: {
      heroA: {
        before: buildSideSnapshot(
          heroA,
          source.formationRow,
          soulABefore,
          sideOptions.wp10EquipmentBefore,
          sideOptions.wp10AmuletsBefore,
          sideOptions.wp10ArtifactsBefore,
          powerBefore,
          nameOf(heroA),
        ),
        after: buildSideSnapshot(
          heroAAfter,
          mainFormationRowAfter,
          soulAAfter,
          wp10EquipAfter,
          wp10AmuletAfter,
          wp10ArtifactAfter,
          powerAfter,
          nameOf(heroAAfter),
        ),
      },
      heroB: {
        before: buildSideSnapshot(
          heroB,
          source.formationRow,
          soulBBefore,
          sideOptions.wp10EquipmentBefore,
          sideOptions.wp10AmuletsBefore,
          sideOptions.wp10ArtifactsBefore,
          powerBefore,
          nameOf(heroB),
        ),
        after: buildSideSnapshot(
          heroBAfter,
          mainFormationRowAfter,
          soulBAfter,
          wp10EquipAfter,
          wp10AmuletAfter,
          wp10ArtifactAfter,
          powerAfter,
          nameOf(heroBAfter),
        ),
      },
      formationChanges,
      swapEquipment,
      swapArtifact,
    },
    heroUpdates: [
      { id: heroIdA, patch: heroPatchA },
      { id: heroIdB, patch: heroPatchB },
    ],
    soulOps,
    ownerChanges,
    mainSlotsChanged: !slotsEqual(mainSlotsBefore, mainSlotsAfter),
    mainSlotsAfter,
    mainFormationTemplateId,
    mainFormationLuoshuLevel,
    presetReplacements,
  };
}

export async function previewHeroSwitch(
  repos: Repositories,
  tables: LoadedTables,
  playerId: string,
  input: HeroSwitchRequest,
  now: number,
): Promise<HeroSwitchPreviewResponse> {
  const [source, buildingRows, techSpiritRow] = await Promise.all([
    loadSourceState(repos, playerId),
    repos.buildings.listByPlayer(playerId),
    repos.techSpirit.findByPlayerId(playerId),
  ]);
  const rosterContext = await loadRosterContext(repos, tables, playerId, source.heroes);
  const techSpirit = parseTechSpiritRow(techSpiritRow);
  return computeSwitchPlan(source, tables, playerId, input, now, buildingRows, techSpirit, rosterContext).preview;
}

/**
 * 事务内执行武将互换。调用方（路由层）必须用 `ctx.db.withTransaction` 包裹本函数，
 * 并保证不把本函数放到事务外并发执行。
 */
export async function executeHeroSwitch(
  repos: Repositories,
  tables: LoadedTables,
  playerId: string,
  input: HeroSwitchRequest,
  now: number,
): Promise<HeroSwitchResponse> {
  // 先结算一次锁定玩家行并取得准确的互换前战力（若随后事务回滚，这里的体力结算也会一并回滚）
  const beforeState = await settlePlayerState(repos, tables, playerId, now);
  const combatPowerBefore = beforeState.player.combatPower;

  const [source, buildingRows, techSpiritRow] = await Promise.all([
    loadSourceState(repos, playerId),
    repos.buildings.listByPlayer(playerId),
    repos.techSpirit.findByPlayerId(playerId),
  ]);
  const rosterContext = await loadRosterContext(repos, tables, playerId, source.heroes);
  const techSpirit = parseTechSpiritRow(techSpiritRow);
  const plan = computeSwitchPlan(source, tables, playerId, input, now, buildingRows, techSpirit, rosterContext);

  // 1) 武将实例行进度字段互换
  for (const update of plan.heroUpdates) {
    await repos.heroes.update(update.id, update.patch);
  }

  // 1.5) WP9 聚魂（player_souls）无损互换（双侧直接换列，单侧同事务删旧插新，不撞唯一索引）
  for (const op of plan.soulOps) {
    if (op.kind === 'update') {
      await repos.wp9.souls.update(playerId, op.heroId, op.patch);
    } else {
      await repos.wp9.souls.deleteByPlayerHero(playerId, op.fromHeroId);
      await repos.wp9.souls.insert({
        id: randomUUID(),
        playerId,
        heroId: op.toHeroId,
        ...op.row,
        updatedAt: now,
      });
    }
  }

  // 2) 装备/护符/符石/法宝归属互换（两阶段清归属 → 写新归属，彻底规避任何瞬时槽位唯一约束冲突）
  if (plan.ownerChanges.length > 0) {
    for (const change of plan.ownerChanges) {
      await writeOwnerChange(repos, playerId, change, null, now);
    }
    for (const change of plan.ownerChanges) {
      await writeOwnerChange(repos, playerId, change, change.owner, now);
    }
  }

  // 3) 主阵型引用同步
  if (plan.mainSlotsChanged) {
    await repos.formations.upsert(playerId, plan.mainSlotsAfter, now, {
      formationTemplateId: plan.mainFormationTemplateId,
      luoshuLevel: plan.mainFormationLuoshuLevel,
    });
  }

  // 4) 阵型预设引用同步（先删后插，保持 slot 不变、heroId 对调、快照字段刷新）
  for (const replacement of plan.presetReplacements) {
    await repos.formationSets.replaceHeroes(playerId, replacement.setId, replacement.rows);
    await repos.formationSets.update(playerId, replacement.setId, { updatedAt: now });
  }

  // 5) 权威重算属性与总战力（同一事务内）
  const playerState = await settlePlayerState(repos, tables, playerId, now);
  const combatPowerAfter = playerState.player.combatPower;

  return {
    ...plan.preview,
    ok: true,
    combatPowerBefore,
    combatPowerAfter,
    playerState,
  };
}

async function writeOwnerChange(
  repos: Repositories,
  playerId: string,
  change: OwnerChange,
  equippedHeroId: string | null,
  now: number,
): Promise<void> {
  switch (change.category) {
    case 'wp10Equipment':
      await repos.wp10.equipment.update(playerId, change.id, { equippedHeroId, updatedAt: now });
      return;
    case 'wp10Amulet':
      await repos.wp10.amulets.update(playerId, change.id, { equippedHeroId, updatedAt: now });
      return;
    case 'wp10Artifact':
      await repos.wp10.artifacts.update(playerId, change.id, { equippedHeroId, updatedAt: now });
      return;
    case 'wp10Rune':
      await repos.wp10.runes.update(playerId, change.id, { equippedHeroId, updatedAt: now });
      return;
    case 'p5Equipment':
      await repos.p5.equipment.update(playerId, change.id, { equippedHeroId, updatedAt: now });
      return;
    case 'p5Amulet':
      await repos.p5.amulets.update(playerId, change.id, { equippedHeroId });
      return;
    case 'p7Artifact':
      await repos.p7ArtifactGem.artifacts.update(playerId, change.id, { equippedHeroId, updatedAt: now });
      return;
    case 'p7Gem':
      await repos.p7ArtifactGem.gems.update(playerId, change.id, { equippedHeroId, updatedAt: now });
      return;
    case 'p7Rune':
      await repos.p7ArtifactGem.runes.update(playerId, change.id, { equippedHeroId, updatedAt: now });
      return;
  }
}
