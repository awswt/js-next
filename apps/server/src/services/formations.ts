/**
 * Phase 9.5 WP4 — 8 大阵型、解锁校验与多套阵容预设服务。
 *
 * 所有写操作必须在路由层事务中调用；服务内部先完成 authority 校验，再落库并返回权威快照。
 * 关键约束：
 * - 阵型解锁以原版科技树阵型节点为准（tech_orig_16..23，详见 FORMATION_TECH_NODES）；
 *   科技等级每 5 级额外 +1 出战位，与建筑出战位合并后封顶 4×4 阵型的 8 个有效站位。
 * - 阵容预设激活校验：上阵人数/阵位唯一/重复将领/主角必上阵/装备·护符·法宝归属与不可复制。
 * - 激活在单个事务内同时更新 player_formations、formation_sets.is_active 与装备/护符/法宝归属。
 * - 神格（god_list_slot）当前只有预留字段：原版 god_list_* 玩家持久化表尚未落地（WP14），
 *   已接入 WP14 神格持久化：激活预设时校验槽位存在与武将适配，并原子同步槽位装备归属。
 */
import { randomUUID } from 'node:crypto';
import {
  FORMATION_UNLOCK_SOURCE,
  FORMATION_TECH_NODES,
  evaluateFormationUnlock,
  getAllowedGodSlotTemplateIds,
  getFormationDeploySlotBonus,
  getFormationEffects,
  getFormationTemplate,
  getFormationTechLevel,
  normalizeFormationTemplateId,
  type FormationOptionsResponse,
  type FormationSet,
  type FormationSetActivateResponse,
  type FormationSetHeroState,
  type FormationSetSaveRequest,
  type FormationSetSaveResponse,
  type FormationSetsResponse,
  type FormationSlot,
  type FormationUpdateRequest,
  type FormationUpdateResponse,
  type PlayerStateResponse,
} from '@js/shared';
import type { LoadedTables } from '../config/table-loader.js';
import type { FormationSetHeroRow, FormationSetRow, PlayerFormationRow, PlayerHeroRow, PlayerRow } from '../db/schema.js';
import type {
  Wp10AmuletRow,
  Wp10ArtifactRow,
  Wp10EquipmentRow,
  Wp10RuneRow,
} from '../db/wp10-equipment-tech.schema.js';
import type { Repositories } from '../db/repositories.js';
import { parseTechSpiritRow, summarizeBuildingEffects } from '../domain/player-modifiers.js';
import { loadGodListPersistedState } from '../domain/wp14a-godlist.js';
import { AppError, appError } from '../lib/errors.js';
import { settlePlayerState } from './player-state.js';
import { getWp14aConfig } from './wp14a-config.js';

const LUOSHU_RESERVED_NOTE =
  '洛书等级仅持久化预留：dbdata.dll 的 formation_core_* 5 类 schema 在当前客户端无调用点，尚未启用额外战斗加成。';

function requireFormationUnlocked(
  playerLevel: number,
  templateId: string,
  techLevels?: Readonly<Record<string, number>>,
): void {
  const evaluation = evaluateFormationUnlock(templateId, playerLevel, techLevels);
  if (!evaluation.valid) {
    throw appError('VALIDATION_ERROR', `未知阵型: ${templateId}`, { reason: 'unknown_formation', templateId });
  }
  if (!evaluation.unlocked) {
    const template = getFormationTemplate(templateId);
    const name = template?.name ?? templateId;
    if (evaluation.reason === 'TECH_LOCKED') {
      throw new AppError(
        'PREREQUISITE_NOT_MET',
        `阵型「${name}」尚未解锁：需先在科技树研习「${name}」科技 Lv.${evaluation.requiredTechLevel ?? 1}`,
        403,
        {
          reason: 'formation_tech_locked',
          feature: 'formation',
          formationTemplateId: templateId,
          requiredTechId: evaluation.requiredTechId ?? FORMATION_TECH_NODES[templateId as keyof typeof FORMATION_TECH_NODES],
          requiredTechLevel: evaluation.requiredTechLevel ?? 1,
          techLevel: evaluation.techLevel ?? 0,
        },
      );
    }
    throw new AppError(
      'PREREQUISITE_NOT_MET',
      `阵型「${name}」尚未解锁：需要玩家等级 Lv.${evaluation.requiredLevel}（当前 Lv.${evaluation.currentLevel}）`,
      403,
      {
        reason: 'formation_locked',
        feature: 'formation',
        formationTemplateId: templateId,
        requiredLevel: evaluation.requiredLevel,
        currentLevel: evaluation.currentLevel,
      },
    );
  }
}

/** 当前阵型可上阵人数：建筑出战位 + 阵型科技每 5 级 +1，封顶 4×4 有效站位 8 人。 */
export function formationDeployCap(
  tables: LoadedTables,
  buildingRows: readonly import('../db/schema.js').PlayerBuildingRow[],
  templateId: string | null | undefined,
  techLevels: Readonly<Record<string, number>> | null | undefined,
): number {
  const base = summarizeBuildingEffects(tables, buildingRows).deploySlots;
  const bonus = getFormationDeploySlotBonus(normalizeFormationTemplateId(templateId), techLevels ?? {});
  return Math.max(1, Math.min(8, base + bonus));
}

function locationsOfRow(row: LoadedTables['formationsParity']['formationTemplates'][number]): number[] {
  return [row.location1, row.location2, row.location3, row.location4, row.location5, row.location6, row.location7, row.location8];
}

export function buildFormationOptions(
  tables: LoadedTables,
  player: Pick<PlayerRow, 'level'>,
  formationRow: Pick<PlayerFormationRow, 'formationTemplateId' | 'luoshuLevel'> | null,
  deploySlots?: number,
  techLevels?: Readonly<Record<string, number>>,
  baseDeploySlots?: number,
): FormationOptionsResponse {
  const formations = tables.formationsParity.formationTemplates
    .map((row) => {
      const id = String(row.id);
      const template = getFormationTemplate(id);
      if (!template) throw appError('INTERNAL_ERROR', `formations-parity.json 存在未登记的阵型 ID: ${id}`);
      const unlock = evaluateFormationUnlock(id, player.level, techLevels ?? {});
      return {
        id: template.id,
        name: row.name,
        speciality: row.speciality,
        addition: row.addition,
        modifierKey: template.modifierKey,
        modifierValue: template.modifierValue,
        effectText: template.effectText,
        desc: row.desc,
        icon: row.icon,
        locations: locationsOfRow(row),
        requiredLevel: template.requiredLevel,
        requiredTechId: FORMATION_TECH_NODES[template.id],
        techLevel: getFormationTechLevel(template.id, techLevels ?? {}),
        unlocked: unlock.unlocked,
        effects: { ...getFormationEffects(template.id) },
      };
    })
    .sort((a, b) => Number(a.id) - Number(b.id));

  const newbieFormations = [...tables.formationsParity.newbieFormations]
    .sort((a, b) => a.id - b.id)
    .map((row) => ({
      id: row.id,
      spots: [row.spot1 ?? null, row.spot2 ?? null, row.spot3 ?? null, row.spot4 ?? null, row.spot5 ?? null, row.spot6 ?? null, row.spot7 ?? null, row.spot8 ?? null],
    }));

  const currentTemplateId = normalizeFormationTemplateId(formationRow?.formationTemplateId);
  const luoshuLevel = formationRow?.luoshuLevel ?? 0;
  return {
    currentTemplateId,
    luoshuLevel,
    ...(deploySlots !== undefined ? { deploySlots: Math.max(1, Math.min(8, deploySlots)) } : {}),
    ...(baseDeploySlots !== undefined
      ? { baseDeploySlots: Math.max(1, Math.min(8, baseDeploySlots)) }
      : {}),
    unlockSource: FORMATION_UNLOCK_SOURCE,
    formations,
    newbieFormations,
    luoshu: { level: luoshuLevel, reserved: true, note: LUOSHU_RESERVED_NOTE },
  };
}

export async function getFormationOptions(
  repos: Repositories,
  tables: LoadedTables,
  playerId: string,
): Promise<FormationOptionsResponse> {
  const [player, formationRow, buildingRows, techSpiritRow] = await Promise.all([
    repos.players.findById(playerId),
    repos.formations.findByPlayerId(playerId),
    repos.buildings.listByPlayer(playerId),
    repos.techSpirit.findByPlayerId(playerId),
  ]);
  if (!player) throw appError('NOT_FOUND', '玩家不存在');
  const techLevels = parseTechSpiritRow(techSpiritRow).techLevels;
  const currentTemplateId = normalizeFormationTemplateId(formationRow?.formationTemplateId);
  const baseDeploySlots = summarizeBuildingEffects(tables, buildingRows).deploySlots;
  const deploySlots = Math.max(
    1,
    Math.min(
      8,
      baseDeploySlots + getFormationDeploySlotBonus(currentTemplateId, techLevels),
    ),
  );
  return buildFormationOptions(
    tables,
    player,
    formationRow,
    deploySlots,
    techLevels,
    baseDeploySlots,
  );
}

function normalizeSlots(formation: readonly FormationSlot[]): (string | null)[] {
  const slots: (string | null)[] = new Array<string | null>(9).fill(null);
  for (const entry of formation) slots[entry.slot] = entry.heroId;
  return slots;
}

/** PUT /api/v1/formation：保存九宫格 + 可选切换阵型（解锁校验 403 PREREQUISITE_NOT_MET）。 */
export async function updateFormation(
  repos: Repositories,
  tables: LoadedTables,
  playerId: string,
  body: FormationUpdateRequest,
  now: number,
): Promise<FormationUpdateResponse> {
  const player = await repos.players.findByIdForUpdate(playerId);
  if (!player) throw appError('NOT_FOUND', '玩家不存在');
  await settlePlayerState(repos, tables, playerId, now);
  const heroRows = await repos.heroes.listByPlayer(playerId);
  const buildingRows = await repos.buildings.listByPlayer(playerId);
  const formationRow = await repos.formations.findByPlayerId(playerId);
  const techLevels = parseTechSpiritRow(await repos.techSpirit.findByPlayerId(playerId)).techLevels;

  const slotSet = new Set<number>();
  const heroSet = new Set<string>();
  for (const entry of body.formation) {
    if (!Number.isInteger(entry.slot) || entry.slot < 0 || entry.slot > 7) {
      throw appError('FORMATION_INVALID', `该阵位不在当前阵型 8 个有效站位内: slot ${entry.slot}`, {
        reason: 'slot_out_of_formation',
        slot: entry.slot,
      });
    }
    if (slotSet.has(entry.slot)) {
      throw appError('FORMATION_INVALID', `阵位重复: slot ${entry.slot}`, { reason: 'duplicate_slot', slot: entry.slot });
    }
    slotSet.add(entry.slot);
    if (heroSet.has(entry.heroId)) {
      throw appError('FORMATION_INVALID', '同一武将不能重复上阵', { reason: 'duplicate_hero', heroId: entry.heroId });
    }
    heroSet.add(entry.heroId);
    if (!heroRows.some((hero) => hero.id === entry.heroId)) {
      throw appError('HERO_NOT_OWNED', '不能上阵尚未拥有的武将', { heroId: entry.heroId });
    }
  }

  const mainHero = heroRows.find((hero) => hero.isMainHero);
  if (!mainHero || !heroSet.has(mainHero.id)) {
    throw appError('FORMATION_INVALID', '主角必须上阵', { reason: 'main_hero_required' });
  }

  const templateId =
    body.formationTemplateId !== undefined
      ? body.formationTemplateId
      : normalizeFormationTemplateId(formationRow?.formationTemplateId);
  requireFormationUnlocked(player.level, templateId, techLevels);

  const deploySlots = formationDeployCap(tables, buildingRows, templateId, techLevels);
  if (body.formation.length > deploySlots) {
    throw appError('FORMATION_INVALID', `上阵人数超过当前上限（${deploySlots} 人）`, {
      reason: 'deploy_limit_exceeded',
      maxSlots: deploySlots,
      requested: body.formation.length,
    });
  }

  const slots = normalizeSlots(body.formation);
  const luoshuLevel = formationRow?.luoshuLevel ?? 0;
  await repos.formations.upsert(playerId, slots, now, { formationTemplateId: templateId, luoshuLevel });
  // 手动改阵后不再与旧预设一致：清除激活标记，避免伪造“当前正在使用某预设”。
  await repos.formationSets.setActive(playerId, null, now);

  const playerState = await settlePlayerState(repos, tables, playerId, now);
  return {
    formation: playerState.formation,
    formationTemplateId: templateId,
    formationEffects: { ...getFormationEffects(templateId) },
    combatPower: playerState.player.combatPower,
    playerState,
  };
}

function loadoutInputOfRow(row: FormationSetHeroRow) {
  // wp10EquipmentIdsJson 是 R2 新预设行的显式快照标记：非 NULL = 新预设，
  // 此时三个单值列与 godListSlotId 的 null 都具有“显式卸下”语义，不能再折叠成 undefined。
  // 旧存档行该列为 NULL，单值列缺省仍按未指定处理，激活时保留玩家当前穿戴。
  const explicitLoadout =
    row.wp10EquipmentIdsJson !== null && row.wp10EquipmentIdsJson !== undefined;
  const wp10Equips = parseStoredIdList(row.wp10EquipmentIdsJson);
  const wp10Runes = parseStoredIdList(row.wp10RuneIdsJson);
  return {
    slot: row.slot,
    heroId: row.heroId,
    weaponEquipmentId: row.weaponEquipmentId ?? null,
    armorEquipmentId: row.armorEquipmentId ?? null,
    amuletInstanceId: row.amuletInstanceId ?? null,
    artifactId: row.artifactId ?? null,
    godListSlotId: explicitLoadout
      ? (row.godListSlotId ?? null)
      : (row.godListSlotId ?? undefined),
    wp10EquipmentIds: explicitLoadout ? (wp10Equips ?? []) : undefined,
    wp10AmuletId: explicitLoadout ? (row.wp10AmuletId ?? null) : undefined,
    wp10ArtifactId: explicitLoadout ? (row.wp10ArtifactId ?? null) : undefined,
    wp10RuneIds: explicitLoadout ? (wp10Runes ?? []) : undefined,
  };
}

function heroStateOfRow(row: FormationSetHeroRow): FormationSetHeroState {
  const loadout = loadoutInputOfRow(row);
  return {
    slot: row.slot,
    heroId: row.heroId,
    weaponEquipmentId: row.weaponEquipmentId ?? null,
    armorEquipmentId: row.armorEquipmentId ?? null,
    amuletInstanceId: row.amuletInstanceId ?? null,
    artifactId: row.artifactId ?? null,
    godListSlotId: row.godListSlotId ?? null,
    ...(loadout.wp10EquipmentIds !== undefined
      ? { wp10EquipmentIds: loadout.wp10EquipmentIds }
      : {}),
    ...(loadout.wp10AmuletId !== undefined ? { wp10AmuletId: loadout.wp10AmuletId } : {}),
    ...(loadout.wp10ArtifactId !== undefined ? { wp10ArtifactId: loadout.wp10ArtifactId } : {}),
    ...(loadout.wp10RuneIds !== undefined ? { wp10RuneIds: loadout.wp10RuneIds } : {}),
  };
}

function parseStoredIdList(raw: string | null | undefined): string[] | undefined {
  if (raw === null || raw === undefined) return undefined;
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return undefined;
    return parsed.filter((item): item is string => typeof item === 'string' && item.length > 0);
  } catch {
    return undefined;
  }
}

function toFormationSet(row: FormationSetRow, heroRows: readonly FormationSetHeroRow[]): FormationSet {
  return {
    id: row.id,
    idset: row.idset,
    name: row.name,
    formationTemplateId: normalizeFormationTemplateId(row.formationTemplateId),
    maincharArmyId: row.maincharArmyId ?? null,
    maincharSkillId: row.maincharSkillId ?? null,
    active: row.isActive,
    heroes: heroRows
      .filter((hero) => hero.setId === row.id)
      .sort((a, b) => a.slot - b.slot)
      .map(heroStateOfRow),
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

export async function listFormationSets(repos: Repositories, playerId: string): Promise<FormationSetsResponse> {
  const [sets, heroRows] = await Promise.all([
    repos.formationSets.listByPlayer(playerId),
    repos.formationSets.listHeroesByPlayer(playerId),
  ]);
  const items = sets.map((row) => toFormationSet(row, heroRows));
  return { sets: items, activeSetId: items.find((item) => item.active)?.id ?? null };
}

interface LoadoutValidationContext {
  heroRows: readonly PlayerHeroRow[];
  deploySlots: number;
  equipmentIds: ReadonlySet<string>;
  amuletIds: ReadonlyMap<string, { id: string }>;
  artifactIds: ReadonlySet<string>;
  wp10EquipmentById: ReadonlyMap<string, Wp10EquipmentRow>;
  wp10AmuletIds: ReadonlySet<string>;
  wp10ArtifactIds: ReadonlySet<string>;
  wp10RunesById: ReadonlyMap<string, Wp10RuneRow>;
  godSlotIds: ReadonlySet<number>;
  godAllowedTemplatesBySlot: ReadonlyMap<number, readonly string[]>;
  heroTemplateById: ReadonlyMap<string, string>;
  /** 当前各武将已穿戴的 WP10 实例与神格槽（保存预设缺省字段时自动快照） */
  wp10EquipmentByHero: ReadonlyMap<string, string[]>;
  wp10AmuletByHero: ReadonlyMap<string, string>;
  wp10ArtifactByHero: ReadonlyMap<string, string>;
  wp10RunesByHero: ReadonlyMap<string, string[]>;
  godSlotByHero: ReadonlyMap<string, string>;
}

function assertUnique(values: readonly string[], label: string, reason: string): void {
  const seen = new Set<string>();
  for (const value of values) {
    if (seen.has(value)) {
      throw appError('FORMATION_INVALID', `${label}重复引用: ${value}`, { reason, value });
    }
    seen.add(value);
  }
}

interface NormalizedHeroLoadout {
  slot: number;
  heroId: string;
  weaponEquipmentId: string | null;
  armorEquipmentId: string | null;
  amuletInstanceId: string | null;
  artifactId: string | null;
  /** undefined = 未指定（旧预设/激活时保留当前穿戴）；null = 显式无；string = 绑定槽位 */
  godListSlotId: string | null | undefined;
  /** undefined = 未指定（旧预设保留当前装备）；数组（含空数组）= 显式快照 */
  wp10EquipmentIds: string[] | undefined;
  wp10AmuletId: string | null | undefined;
  wp10ArtifactId: string | null | undefined;
  wp10RuneIds: string[] | undefined;
}

/** 保存与激活共用的权威校验（重复将领/阵位/上阵人数/主角/装备·护符·法宝归属与不可复制）。 */
function validateHeroLoadout(
  input: readonly {
    slot: number;
    heroId: string;
    weaponEquipmentId?: string | null;
    armorEquipmentId?: string | null;
    amuletInstanceId?: string | null;
    artifactId?: string | null;
    godListSlotId?: string | null;
    wp10EquipmentIds?: readonly string[] | null;
    wp10AmuletId?: string | null;
    wp10ArtifactId?: string | null;
    wp10RuneIds?: readonly string[] | null;
  }[],
  ctx: LoadoutValidationContext,
): NormalizedHeroLoadout[] {
  const heroIds = new Set(ctx.heroRows.map((hero) => hero.id));
  const slots = new Set<number>();
  const heroes = new Set<string>();

  for (const entry of input) {
    if (!Number.isInteger(entry.slot) || entry.slot < 0 || entry.slot > 7) {
      throw appError('FORMATION_INVALID', `阵位索引无效（须为当前阵型 8 个有效站位 0..7）: ${entry.slot}`, {
        reason: 'slot_out_of_range',
        slot: entry.slot,
      });
    }
    if (slots.has(entry.slot)) {
      throw appError('FORMATION_INVALID', `阵位重复: slot ${entry.slot}`, { reason: 'duplicate_slot', slot: entry.slot });
    }
    slots.add(entry.slot);
    if (heroes.has(entry.heroId)) {
      throw appError('FORMATION_INVALID', '同一武将不能重复上阵', { reason: 'duplicate_hero', heroId: entry.heroId });
    }
    heroes.add(entry.heroId);
    if (!heroIds.has(entry.heroId)) {
      throw appError('HERO_NOT_OWNED', '阵容包含尚未拥有的武将', { heroId: entry.heroId });
    }
  }

  if (input.length === 0) throw appError('FORMATION_INVALID', '阵容至少需要上阵 1 名武将');
  if (input.length > ctx.deploySlots) {
    throw appError('FORMATION_INVALID', `上阵人数超过当前上限（${ctx.deploySlots} 人）`, {
      reason: 'deploy_limit_exceeded',
      maxSlots: ctx.deploySlots,
      requested: input.length,
    });
  }
  const mainHero = ctx.heroRows.find((hero) => hero.isMainHero);
  if (!mainHero || !heroes.has(mainHero.id)) {
    throw appError('FORMATION_INVALID', '主角必须上阵', { reason: 'main_hero_required' });
  }

  const equipmentRefs: string[] = [];
  const amuletRefs: string[] = [];
  const artifactRefs: string[] = [];
  const godSlotRefs: string[] = [];
  const wp10EquipmentRefs: string[] = [];
  const wp10AmuletRefs: string[] = [];
  const wp10ArtifactRefs: string[] = [];
  const wp10RuneRefs: string[] = [];
  const normalized: NormalizedHeroLoadout[] = [];

  for (const entry of input) {
    const weapon = entry.weaponEquipmentId ?? null;
    const armor = entry.armorEquipmentId ?? null;
    const amulet = entry.amuletInstanceId ?? null;
    const artifact = entry.artifactId ?? null;
    const wp10Equips =
      entry.wp10EquipmentIds === undefined || entry.wp10EquipmentIds === null
        ? undefined
        : [...new Set(entry.wp10EquipmentIds)];
    const wp10Amulet = entry.wp10AmuletId;
    const wp10Artifact = entry.wp10ArtifactId;
    const wp10Runes =
      entry.wp10RuneIds === undefined || entry.wp10RuneIds === null
        ? undefined
        : [...new Set(entry.wp10RuneIds)];
    if (wp10Equips !== undefined && wp10Equips.length > 6) {
      throw appError('FORMATION_INVALID', 'WP10 装备最多绑定 6 件', {
        reason: 'wp10_equipment_limit_exceeded',
        heroId: entry.heroId,
        count: wp10Equips.length,
      });
    }
    if (wp10Runes !== undefined && wp10Runes.length > 4) {
      throw appError('FORMATION_INVALID', 'WP10 符石最多绑定 4 枚', {
        reason: 'wp10_rune_limit_exceeded',
        heroId: entry.heroId,
        count: wp10Runes.length,
      });
    }
    for (const [label, id, owned] of [
      ['武器', weapon, weapon === null ? true : ctx.equipmentIds.has(weapon)],
      ['防具', armor, armor === null ? true : ctx.equipmentIds.has(armor)],
      ['护符', amulet, amulet === null ? true : ctx.amuletIds.has(amulet)],
      ['法宝', artifact, artifact === null ? true : ctx.artifactIds.has(artifact)],
    ] as const) {
      if (!owned) {
        throw appError('FORMATION_INVALID', `${label}实例不存在或不属于当前玩家: ${id}`, {
          reason: 'equipment_not_owned',
          kind: label,
          id,
          heroId: entry.heroId,
        });
      }
    }
    if (weapon !== null) equipmentRefs.push(weapon);
    if (armor !== null) equipmentRefs.push(armor);
    if (amulet !== null) amuletRefs.push(amulet);
    if (artifact !== null) artifactRefs.push(artifact);
    if (wp10Amulet !== undefined && wp10Amulet !== null) wp10AmuletRefs.push(wp10Amulet);
    if (wp10Artifact !== undefined && wp10Artifact !== null) wp10ArtifactRefs.push(wp10Artifact);

    const usedWp10Slots = new Set<string>();
    for (const id of wp10Equips ?? []) {
      const row = ctx.wp10EquipmentById.get(id);
      if (!row) {
        throw appError('FORMATION_INVALID', `WP10 装备实例不存在或不属于当前玩家: ${id}`, {
          reason: 'equipment_not_owned',
          kind: 'WP10装备',
          id,
          heroId: entry.heroId,
        });
      }
      if (usedWp10Slots.has(row.slot)) {
        throw appError('FORMATION_INVALID', `同一武将同一装备槽位不能重复绑定: ${row.slot}`, {
          reason: 'duplicate_wp10_equipment_slot',
          heroId: entry.heroId,
          slot: row.slot,
        });
      }
      usedWp10Slots.add(row.slot);
      wp10EquipmentRefs.push(id);
    }
    if (wp10Amulet !== undefined && wp10Amulet !== null && !ctx.wp10AmuletIds.has(wp10Amulet)) {
      throw appError('FORMATION_INVALID', `WP10 护符实例不存在或不属于当前玩家: ${wp10Amulet}`, {
        reason: 'equipment_not_owned',
        kind: 'WP10护符',
        id: wp10Amulet,
        heroId: entry.heroId,
      });
    }
    if (wp10Artifact !== undefined && wp10Artifact !== null && !ctx.wp10ArtifactIds.has(wp10Artifact)) {
      throw appError('FORMATION_INVALID', `WP10 法宝实例不存在或不属于当前玩家: ${wp10Artifact}`, {
        reason: 'equipment_not_owned',
        kind: 'WP10法宝',
        id: wp10Artifact,
        heroId: entry.heroId,
      });
    }
    for (const id of wp10Runes ?? []) {
      if (!ctx.wp10RunesById.has(id)) {
        throw appError('FORMATION_INVALID', `WP10 符石实例不存在或不属于当前玩家: ${id}`, {
          reason: 'equipment_not_owned',
          kind: 'WP10符石',
          id,
          heroId: entry.heroId,
        });
      }
      wp10RuneRefs.push(id);
    }
    const rawGodSlot = entry.godListSlotId;
    let godSlot: string | null | undefined;
    if (rawGodSlot === null || rawGodSlot === '') {
      godSlot = null;
    } else if (rawGodSlot !== undefined) {
      const slotId = /^\d+$/.test(rawGodSlot) ? Number(rawGodSlot) : Number.NaN;
      if (!Number.isInteger(slotId) || !ctx.godSlotIds.has(slotId)) {
        throw appError('FORMATION_INVALID', `神格槽位不存在: ${rawGodSlot}`, {
          reason: 'god_slot_not_found',
          godListSlotId: rawGodSlot,
          heroId: entry.heroId,
        });
      }
      const allowed = ctx.godAllowedTemplatesBySlot.get(slotId) ?? [];
      const heroTemplate = ctx.heroTemplateById.get(entry.heroId) ?? '';
      if (allowed.length > 0 && !allowed.includes(heroTemplate)) {
        throw appError('PREREQUISITE_NOT_MET', '该武将不可装备到此神格槽位', {
          reason: 'god_slot_hero_not_allowed',
          slotId,
          heroId: entry.heroId,
          heroTemplateId: heroTemplate,
        });
      }
      // 规范化数字字符串：0103 -> 103，杜绝前导零绕过字符串去重并污染 slot_equips_json。
      godSlot = String(slotId);
      godSlotRefs.push(godSlot);
    }
    normalized.push({
      slot: entry.slot,
      heroId: entry.heroId,
      weaponEquipmentId: weapon,
      armorEquipmentId: armor,
      amuletInstanceId: amulet,
      artifactId: artifact,
      godListSlotId: godSlot,
      wp10EquipmentIds: wp10Equips,
      wp10AmuletId: wp10Amulet,
      wp10ArtifactId: wp10Artifact,
      wp10RuneIds: wp10Runes,
    });
  }

  assertUnique(equipmentRefs, '装备', 'duplicate_equipment');
  assertUnique(amuletRefs, '护符（禁止复制）', 'duplicate_amulet');
  assertUnique(artifactRefs, '法宝（禁止复制）', 'duplicate_artifact');
  assertUnique(godSlotRefs, '神格槽位', 'duplicate_god_slot');
  assertUnique(wp10EquipmentRefs, 'WP10 装备（禁止复制）', 'duplicate_wp10_equipment');
  assertUnique(wp10AmuletRefs, 'WP10 护符（禁止复制）', 'duplicate_wp10_amulet');
  assertUnique(wp10ArtifactRefs, 'WP10 法宝（禁止复制）', 'duplicate_wp10_artifact');
  assertUnique(wp10RuneRefs, 'WP10 符石（禁止复制）', 'duplicate_wp10_rune');
  return normalized;
}

async function loadLoadoutValidationContext(
  repos: Repositories,
  tables: LoadedTables,
  player: PlayerRow,
  buildingRows: readonly import('../db/schema.js').PlayerBuildingRow[],
  heroRows: readonly PlayerHeroRow[],
  templateId: string,
  techLevels: Readonly<Record<string, number>>,
): Promise<LoadoutValidationContext> {
  const [
    equipmentRows,
    amuletRows,
    artifactRows,
    wp10EquipmentRows,
    wp10AmuletRows,
    wp10ArtifactRows,
    wp10RuneRows,
    godConfig,
    godState,
  ] = await Promise.all([
    repos.p5.equipment.listByPlayer(player.id),
    repos.p5.amulets.listByPlayer(player.id),
    repos.p7ArtifactGem.artifacts.listByPlayer(player.id),
    repos.wp10.equipment.listByPlayer(player.id),
    repos.wp10.amulets.listByPlayer(player.id),
    repos.wp10.artifacts.listByPlayer(player.id),
    repos.wp10.runes.listByPlayer(player.id),
    getWp14aConfig(tables),
    loadGodListPersistedState(repos, player.id),
  ]);
  const godAllowedTemplatesBySlot = new Map<number, readonly string[]>();
  for (const slot of godConfig.godList.slot_templates) {
    godAllowedTemplatesBySlot.set(slot.id, getAllowedGodSlotTemplateIds(godConfig, slot.id));
  }
  const wp10EquipmentByHero = new Map<string, string[]>();
  for (const row of wp10EquipmentRows) {
    if (!row.equippedHeroId) continue;
    const list = wp10EquipmentByHero.get(row.equippedHeroId) ?? [];
    list.push(row.id);
    wp10EquipmentByHero.set(row.equippedHeroId, list);
  }
  const wp10AmuletByHero = new Map<string, string>();
  for (const row of wp10AmuletRows) {
    if (row.equippedHeroId) wp10AmuletByHero.set(row.equippedHeroId, row.id);
  }
  const wp10ArtifactByHero = new Map<string, string>();
  for (const row of wp10ArtifactRows) {
    if (row.equippedHeroId) wp10ArtifactByHero.set(row.equippedHeroId, row.id);
  }
  const wp10RunesByHero = new Map<string, string[]>();
  for (const row of wp10RuneRows) {
    if (!row.equippedHeroId) continue;
    const list = wp10RunesByHero.get(row.equippedHeroId) ?? [];
    list.push(row.id);
    wp10RunesByHero.set(row.equippedHeroId, list);
  }
  const godSlotByHero = new Map<string, string>();
  for (const [slotId, heroId] of Object.entries(godState.equippedSlots)) {
    if (heroId) godSlotByHero.set(heroId, slotId);
  }
  return {
    heroRows,
    deploySlots: formationDeployCap(tables, buildingRows, templateId, techLevels),
    equipmentIds: new Set(equipmentRows.map((row) => row.id)),
    amuletIds: new Map(amuletRows.map((row) => [row.id, { id: row.id }])),
    artifactIds: new Set(artifactRows.map((row) => row.id)),
    wp10EquipmentById: new Map(wp10EquipmentRows.map((row) => [row.id, row])),
    wp10AmuletIds: new Set(wp10AmuletRows.map((row) => row.id)),
    wp10ArtifactIds: new Set(wp10ArtifactRows.map((row) => row.id)),
    wp10RunesById: new Map(wp10RuneRows.map((row) => [row.id, row])),
    godSlotIds: new Set(godConfig.godList.slot_templates.map((slot) => slot.id)),
    godAllowedTemplatesBySlot,
    heroTemplateById: new Map(heroRows.map((row) => [row.id, row.templateId])),
    wp10EquipmentByHero,
    wp10AmuletByHero,
    wp10ArtifactByHero,
    wp10RunesByHero,
    godSlotByHero,
  };
}

function buildHeroRows(
  playerId: string,
  setId: string,
  loadout: readonly NormalizedHeroLoadout[],
  now: number,
): import('../db/schema.js').NewFormationSetHeroRow[] {
  return [...loadout]
    .sort((a, b) => a.slot - b.slot)
    .map((entry) => ({
      playerId,
      setId,
      heroId: entry.heroId,
      slot: entry.slot,
      weaponEquipmentId: entry.weaponEquipmentId,
      armorEquipmentId: entry.armorEquipmentId,
      amuletInstanceId: entry.amuletInstanceId,
      artifactId: entry.artifactId,
      godListSlotId: entry.godListSlotId ?? null,
      wp10EquipmentIdsJson:
        entry.wp10EquipmentIds === undefined ? null : JSON.stringify(entry.wp10EquipmentIds),
      wp10AmuletId: entry.wp10AmuletId ?? null,
      wp10ArtifactId: entry.wp10ArtifactId ?? null,
      wp10RuneIdsJson:
        entry.wp10RuneIds === undefined ? null : JSON.stringify(entry.wp10RuneIds),
      createdAt: now,
    }));
}

/** PUT /api/v1/formation/sets：新增或更新一套阵容预设（不激活）。 */
export async function saveFormationSet(
  repos: Repositories,
  tables: LoadedTables,
  playerId: string,
  body: FormationSetSaveRequest,
  now: number,
): Promise<FormationSetSaveResponse> {
  const player = await repos.players.findByIdForUpdate(playerId);
  if (!player) throw appError('NOT_FOUND', '玩家不存在');
  await settlePlayerState(repos, tables, playerId, now);
  const [heroRows, buildingRows, existingSets, techSpiritRow] = await Promise.all([
    repos.heroes.listByPlayer(playerId),
    repos.buildings.listByPlayer(playerId),
    repos.formationSets.listByPlayer(playerId),
    repos.techSpirit.findByPlayerId(playerId),
  ]);

  const existing = body.id ? existingSets.find((row) => row.id === body.id) : undefined;
  if (body.id && !existing) throw appError('NOT_FOUND', '阵容预设不存在', { setId: body.id });

  const templateId =
    body.formationTemplateId ?? normalizeFormationTemplateId(existing?.formationTemplateId);
  const techLevels = parseTechSpiritRow(techSpiritRow).techLevels;
  requireFormationUnlocked(player.level, templateId, techLevels);

  const ctx = await loadLoadoutValidationContext(
    repos,
    tables,
    player,
    buildingRows,
    heroRows,
    templateId,
    techLevels,
  );
  // 旧前端整份请求都不带 WP10/神格字段：按当前穿戴自动快照，避免保存即清空。
  // 新客户端只要显式提交了任一扩展字段，就沿用原显式快照语义（缺省栏位按空处理），
  // 否则换装时把某件装备显式转给新武将、另一武将缺省快照旧装备会造成重复绑定。
  const hasExplicitLoadoutFields = body.heroes.some(
    (entry) =>
      entry.wp10EquipmentIds !== undefined ||
      entry.wp10AmuletId !== undefined ||
      entry.wp10ArtifactId !== undefined ||
      entry.wp10RuneIds !== undefined ||
      entry.godListSlotId !== undefined,
  );
  const resolvedHeroes = body.heroes.map((entry) =>
    hasExplicitLoadoutFields
      ? {
          ...entry,
          wp10EquipmentIds: entry.wp10EquipmentIds ?? [],
          wp10AmuletId: entry.wp10AmuletId ?? null,
          wp10ArtifactId: entry.wp10ArtifactId ?? null,
          wp10RuneIds: entry.wp10RuneIds ?? [],
          godListSlotId: entry.godListSlotId ?? null,
        }
      : {
          ...entry,
          wp10EquipmentIds: ctx.wp10EquipmentByHero.get(entry.heroId) ?? [],
          wp10AmuletId: ctx.wp10AmuletByHero.get(entry.heroId) ?? null,
          wp10ArtifactId: ctx.wp10ArtifactByHero.get(entry.heroId) ?? null,
          wp10RuneIds: ctx.wp10RunesByHero.get(entry.heroId) ?? [],
          godListSlotId: ctx.godSlotByHero.get(entry.heroId) ?? null,
        },
  );
  const loadout = validateHeroLoadout(resolvedHeroes, ctx);

  let idset: number;
  if (existing) {
    idset = body.idset ?? existing.idset;
    if (idset !== existing.idset && existingSets.some((row) => row.id !== existing.id && row.idset === idset)) {
      throw appError('CONFLICT', `idset ${idset} 已被其他阵容预设占用`, { reason: 'duplicate_idset', idset });
    }
  } else {
    const used = new Set(existingSets.map((row) => row.idset));
    idset = body.idset ?? Math.max(0, ...existingSets.map((row) => row.idset)) + 1;
    if (used.has(idset)) {
      throw appError('CONFLICT', `idset ${idset} 已被其他阵容预设占用`, { reason: 'duplicate_idset', idset });
    }
  }

  const setId = existing?.id ?? randomUUID();
  const baseFields = {
    name: body.name.trim(),
    formationTemplateId: templateId,
    maincharArmyId: body.maincharArmyId ?? null,
    maincharSkillId: body.maincharSkillId ?? null,
    updatedAt: now,
  };
  if (!baseFields.name) throw appError('VALIDATION_ERROR', '阵容名称不能为空');

  if (existing) {
    await repos.formationSets.update(playerId, setId, { ...baseFields, idset });
  } else {
    await repos.formationSets.create({
      id: setId,
      playerId,
      idset,
      ...baseFields,
      isActive: false,
      createdAt: now,
    });
  }
  await repos.formationSets.replaceHeroes(
    playerId,
    setId,
    buildHeroRows(playerId, setId, loadout, existing ? existing.createdAt : now),
  );

  const [sets, heroRowsAfter] = await Promise.all([
    repos.formationSets.listByPlayer(playerId),
    repos.formationSets.listHeroesByPlayer(playerId),
  ]);
  const items = sets.map((row) => toFormationSet(row, heroRowsAfter));
  const saved = items.find((item) => item.id === setId);
  if (!saved) throw appError('INTERNAL_ERROR', '保存阵容预设后回读失败');
  return { set: saved, sets: items };
}

/** POST /api/v1/formation/sets/:id/activate：原子切换阵容预设（含装备/护符/法宝归属）。 */
export async function activateFormationSet(
  repos: Repositories,
  tables: LoadedTables,
  playerId: string,
  setId: string,
  now: number,
): Promise<FormationSetActivateResponse> {
  const player = await repos.players.findByIdForUpdate(playerId);
  if (!player) throw appError('NOT_FOUND', '玩家不存在');
  await settlePlayerState(repos, tables, playerId, now);
  const [heroRows, buildingRows, setRow, setHeroes, equipmentRows, amuletRows, techSpiritRow] = await Promise.all([
    repos.heroes.listByPlayer(playerId),
    repos.buildings.listByPlayer(playerId),
    repos.formationSets.findById(playerId, setId),
    repos.formationSets.listHeroesBySet(playerId, setId),
    repos.p5.equipment.listByPlayer(playerId),
    repos.p5.amulets.listByPlayer(playerId),
    repos.techSpirit.findByPlayerId(playerId),
  ]);
  if (!setRow) throw appError('NOT_FOUND', '阵容预设不存在', { setId });
  if (setHeroes.length === 0) throw appError('FORMATION_INVALID', '阵容预设没有上阵武将', { reason: 'empty_set', setId });

  const templateId = normalizeFormationTemplateId(setRow.formationTemplateId);
  const techLevels = parseTechSpiritRow(techSpiritRow).techLevels;
  requireFormationUnlocked(player.level, templateId, techLevels);
  const ctx = await loadLoadoutValidationContext(
    repos,
    tables,
    player,
    buildingRows,
    heroRows,
    templateId,
    techLevels,
  );
  const loadout = validateHeroLoadout(setHeroes.map(loadoutInputOfRow), ctx);

  // 1) 写回当前九宫格 + 阵型；保留洛书等级。
  const currentFormationRow = await repos.formations.findByPlayerId(playerId);
  const slots: (string | null)[] = new Array<string | null>(9).fill(null);
  for (const entry of loadout) slots[entry.slot] = entry.heroId;
  await repos.formations.upsert(playerId, slots, now, {
    formationTemplateId: templateId,
    luoshuLevel: currentFormationRow?.luoshuLevel ?? 0,
  });
  await repos.formationSets.setActive(playerId, setId, now);

  // 2) 同步装备/护符/法宝归属：先清空本套阵容上阵武将的旧归属，再按预设绑定（防复制）。
  const heroIdsInSet = new Set(loadout.map((entry) => entry.heroId));
  for (const row of equipmentRows) {
    if (row.equippedHeroId && heroIdsInSet.has(row.equippedHeroId)) {
      await repos.p5.equipment.update(playerId, row.id, { equippedHeroId: null });
    }
  }
  for (const row of amuletRows) {
    if (row.equippedHeroId && heroIdsInSet.has(row.equippedHeroId)) {
      await repos.p5.amulets.update(playerId, row.id, { equippedHeroId: null });
    }
  }
  for (const heroId of heroIdsInSet) {
    await repos.p7ArtifactGem.artifacts.clearHero(playerId, heroId, now);
    await repos.heroes.update(heroId, { amuletId: null, updatedAt: now });
  }
  const amuletById = new Map(amuletRows.map((row) => [row.id, row]));
  // 被本套阵容征用的护符若原属阵容外武将，同步清空其 amuletId，防止同一护符双武将生效。
  for (const entry of loadout) {
    if (!entry.amuletInstanceId) continue;
    const previousHeroId = amuletById.get(entry.amuletInstanceId)?.equippedHeroId;
    if (previousHeroId && !heroIdsInSet.has(previousHeroId)) {
      await repos.heroes.update(previousHeroId, { amuletId: null, updatedAt: now });
    }
  }
  for (const entry of loadout) {
    if (entry.weaponEquipmentId) {
      await repos.p5.equipment.update(playerId, entry.weaponEquipmentId, { equippedHeroId: entry.heroId });
    }
    if (entry.armorEquipmentId) {
      await repos.p5.equipment.update(playerId, entry.armorEquipmentId, { equippedHeroId: entry.heroId });
    }
    if (entry.amuletInstanceId) {
      const amulet = amuletById.get(entry.amuletInstanceId);
      if (!amulet) throw appError('FORMATION_INVALID', '护符实例不存在', { reason: 'equipment_not_owned', id: entry.amuletInstanceId });
      await repos.p5.amulets.update(playerId, entry.amuletInstanceId, { equippedHeroId: entry.heroId });
      await repos.heroes.update(entry.heroId, { amuletId: amulet.amuletId, updatedAt: now });
    }
    if (entry.artifactId) {
      await repos.p7ArtifactGem.artifacts.update(playerId, entry.artifactId, { equippedHeroId: entry.heroId, updatedAt: now });
    }
  }

  // 3) 同步 WP10 装备/护符/法宝/宝石（随护符实例）/符石归属；宝石仍绑定护符，无需改绑。
  const [wp10EquipmentRows, wp10AmuletRows, wp10ArtifactRows, wp10RuneRows, godState] = await Promise.all([
    repos.wp10.equipment.listByPlayer(playerId),
    repos.wp10.amulets.listByPlayer(playerId),
    repos.wp10.artifacts.listByPlayer(playerId),
    repos.wp10.runes.listByPlayer(playerId),
    loadGodListPersistedState(repos, playerId),
  ]);
  const runeSlotById = new Map(wp10RuneRows.map((row) => [row.id, row.slotIndex ?? null]));
  const explicitWp10EquipmentHeroes = new Set(
    loadout.filter((entry) => entry.wp10EquipmentIds !== undefined).map((entry) => entry.heroId),
  );
  const explicitWp10AmuletHeroes = new Set(
    loadout.filter((entry) => entry.wp10AmuletId !== undefined).map((entry) => entry.heroId),
  );
  const explicitWp10ArtifactHeroes = new Set(
    loadout.filter((entry) => entry.wp10ArtifactId !== undefined).map((entry) => entry.heroId),
  );
  const explicitWp10RuneHeroes = new Set(
    loadout.filter((entry) => entry.wp10RuneIds !== undefined).map((entry) => entry.heroId),
  );
  // 仅当预设显式携带该栏位（含空数组）时才重绑；旧预设缺省字段保留玩家当前穿戴。
  // 先统一释放显式武将的旧绑定，再统一绑定新快照，避免 A 接手 B 的旧装备后被 B 的清理循环反手解绑。
  for (const row of wp10EquipmentRows) {
    if (row.equippedHeroId && explicitWp10EquipmentHeroes.has(row.equippedHeroId)) {
      await repos.wp10.equipment.update(playerId, row.id, { equippedHeroId: null, updatedAt: now });
      row.equippedHeroId = null;
    }
  }
  for (const row of wp10AmuletRows) {
    if (row.equippedHeroId && explicitWp10AmuletHeroes.has(row.equippedHeroId)) {
      await repos.wp10.amulets.update(playerId, row.id, { equippedHeroId: null, updatedAt: now });
      row.equippedHeroId = null;
    }
  }
  for (const row of wp10ArtifactRows) {
    if (row.equippedHeroId && explicitWp10ArtifactHeroes.has(row.equippedHeroId)) {
      await repos.wp10.artifacts.update(playerId, row.id, { equippedHeroId: null, updatedAt: now });
      row.equippedHeroId = null;
    }
  }
  for (const row of wp10RuneRows) {
    if (row.equippedHeroId && explicitWp10RuneHeroes.has(row.equippedHeroId)) {
      await repos.wp10.runes.update(playerId, row.id, {
        equippedHeroId: null,
        slotIndex: null,
        updatedAt: now,
      });
      row.equippedHeroId = null;
      row.slotIndex = null;
    }
  }
  for (const entry of loadout) {
    if (entry.wp10EquipmentIds !== undefined) {
      for (const id of entry.wp10EquipmentIds) {
        await repos.wp10.equipment.update(playerId, id, { equippedHeroId: entry.heroId, updatedAt: now });
      }
    }
    if (entry.wp10AmuletId !== undefined) {
      if (entry.wp10AmuletId) {
        await repos.wp10.amulets.update(playerId, entry.wp10AmuletId, {
          equippedHeroId: entry.heroId,
          updatedAt: now,
        });
      }
    }
    if (entry.wp10ArtifactId !== undefined) {
      if (entry.wp10ArtifactId) {
        await repos.wp10.artifacts.update(playerId, entry.wp10ArtifactId, {
          equippedHeroId: entry.heroId,
          updatedAt: now,
        });
      }
    }
    if (entry.wp10RuneIds !== undefined) {
      const usedRuneSlots = new Set<number>();
      for (let index = 0; index < entry.wp10RuneIds.length; index += 1) {
        const runeId = entry.wp10RuneIds[index]!;
        const preferred = runeSlotById.get(runeId);
        let slotIndex =
          preferred !== null &&
          preferred !== undefined &&
          Number.isInteger(preferred) &&
          preferred >= 0 &&
          preferred <= 3 &&
          !usedRuneSlots.has(preferred)
            ? preferred
            : [0, 1, 2, 3].find((candidate) => !usedRuneSlots.has(candidate)) ?? index;
        slotIndex = Math.max(0, Math.min(3, slotIndex));
        usedRuneSlots.add(slotIndex);
        await repos.wp10.runes.update(playerId, runeId, {
          equippedHeroId: entry.heroId,
          slotIndex,
          updatedAt: now,
        });
      }
    }
  }

  // 4) 同步封神榜神格槽位：仅重绑预设显式指定的武将；旧预设缺省字段保留当前神格槽。
  const nextEquippedSlots: Record<string, string> = { ...godState.equippedSlots };
  for (const entry of loadout) {
    if (entry.godListSlotId === undefined) continue;
    for (const [slotId, equippedHeroId] of Object.entries(nextEquippedSlots)) {
      if (equippedHeroId === entry.heroId) delete nextEquippedSlots[slotId];
    }
    if (entry.godListSlotId) nextEquippedSlots[entry.godListSlotId] = entry.heroId;
  }
  if (JSON.stringify(nextEquippedSlots) !== JSON.stringify(godState.equippedSlots)) {
    await repos.wp14a.godList.upsert({
      playerId,
      slotLevelsJson: JSON.stringify(godState.slotLevels),
      slotEquipsJson: JSON.stringify(nextEquippedSlots),
      updatedAt: now,
    });
  }

  const playerState: PlayerStateResponse = await settlePlayerState(repos, tables, playerId, now);
  const [setAfter, heroRowsAfter] = await Promise.all([
    repos.formationSets.findById(playerId, setId),
    repos.formationSets.listHeroesBySet(playerId, setId),
  ]);
  if (!setAfter) throw appError('INTERNAL_ERROR', '激活阵容预设后回读失败');
  const activeSet = toFormationSet(setAfter, heroRowsAfter);
  return {
    set: activeSet,
    formation: playerState.formation,
    formationTemplateId: templateId,
    luoshuLevel: playerState.luoshuLevel ?? 0,
    combatPower: playerState.player.combatPower,
    playerState,
  };
}
