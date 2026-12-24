/**
 * Phase 9.5 WP4 — 8 大阵型、解锁校验与多套阵容预设服务。
 *
 * 所有写操作必须在路由层事务中调用；服务内部先完成 authority 校验，再落库并返回权威快照。
 * 关键约束：
 * - 阵型解锁以玩家等级为准（投影规则见 formulas/formations.ts 的 FORMATION_UNLOCK_SOURCE）。
 * - 阵容预设激活校验：上阵人数/阵位唯一/重复将领/主角必上阵/装备·护符·法宝归属与不可复制。
 * - 激活在单个事务内同时更新 player_formations、formation_sets.is_active 与装备/护符/法宝归属。
 * - 神格（god_list_slot）当前只有预留字段：原版 god_list_* 玩家持久化表尚未落地（WP14），
 *   因此当前仅校验字段格式与同套阵容内唯一性，不伪造“已拥有”校验。
 */
import { randomUUID } from 'node:crypto';
import {
  FORMATION_UNLOCK_SOURCE,
  evaluateFormationUnlock,
  getFormationEffects,
  getFormationTemplate,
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
import type { Repositories } from '../db/repositories.js';
import { summarizeBuildingEffects } from '../domain/player-modifiers.js';
import { AppError, appError } from '../lib/errors.js';
import { settlePlayerState } from './player-state.js';

const LUOSHU_RESERVED_NOTE =
  '洛书等级仅持久化预留：dbdata.dll 的 formation_core_* 5 类 schema 在当前客户端无调用点，尚未启用额外战斗加成。';

function requireFormationUnlocked(playerLevel: number, templateId: string): void {
  const evaluation = evaluateFormationUnlock(templateId, playerLevel);
  if (!evaluation.valid) {
    throw appError('VALIDATION_ERROR', `未知阵型: ${templateId}`, { reason: 'unknown_formation', templateId });
  }
  if (!evaluation.unlocked) {
    const template = getFormationTemplate(templateId);
    const name = template?.name ?? templateId;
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

function locationsOfRow(row: LoadedTables['formationsParity']['formationTemplates'][number]): number[] {
  return [row.location1, row.location2, row.location3, row.location4, row.location5, row.location6, row.location7, row.location8];
}

export function buildFormationOptions(
  tables: LoadedTables,
  player: Pick<PlayerRow, 'level'>,
  formationRow: Pick<PlayerFormationRow, 'formationTemplateId' | 'luoshuLevel'> | null,
  deploySlots?: number,
): FormationOptionsResponse {
  const formations = tables.formationsParity.formationTemplates
    .map((row) => {
      const id = String(row.id);
      const template = getFormationTemplate(id);
      if (!template) throw appError('INTERNAL_ERROR', `formations-parity.json 存在未登记的阵型 ID: ${id}`);
      const unlock = evaluateFormationUnlock(id, player.level);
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
  const [player, formationRow, buildingRows] = await Promise.all([
    repos.players.findById(playerId),
    repos.formations.findByPlayerId(playerId),
    repos.buildings.listByPlayer(playerId),
  ]);
  if (!player) throw appError('NOT_FOUND', '玩家不存在');
  const deploySlots = Math.min(8, summarizeBuildingEffects(tables, buildingRows).deploySlots);
  return buildFormationOptions(tables, player, formationRow, deploySlots);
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
  await settlePlayerState(repos, tables, playerId, now);
  const player = await repos.players.findById(playerId);
  if (!player) throw appError('NOT_FOUND', '玩家不存在');
  const heroRows = await repos.heroes.listByPlayer(playerId);
  const buildingRows = await repos.buildings.listByPlayer(playerId);
  const formationRow = await repos.formations.findByPlayerId(playerId);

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

  const deploySlots = summarizeBuildingEffects(tables, buildingRows).deploySlots;
  if (body.formation.length > deploySlots) {
    throw appError('FORMATION_INVALID', `上阵人数超过当前上限（${deploySlots} 人）`, {
      reason: 'deploy_limit_exceeded',
      maxSlots: deploySlots,
      requested: body.formation.length,
    });
  }

  const templateId =
    body.formationTemplateId !== undefined
      ? body.formationTemplateId
      : normalizeFormationTemplateId(formationRow?.formationTemplateId);
  requireFormationUnlocked(player.level, templateId);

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

function heroStateOfRow(row: FormationSetHeroRow): FormationSetHeroState {
  return {
    slot: row.slot,
    heroId: row.heroId,
    weaponEquipmentId: row.weaponEquipmentId ?? null,
    armorEquipmentId: row.armorEquipmentId ?? null,
    amuletInstanceId: row.amuletInstanceId ?? null,
    artifactId: row.artifactId ?? null,
    godListSlotId: row.godListSlotId ?? null,
  };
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
  godListSlotId: string | null;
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
  const normalized: NormalizedHeroLoadout[] = [];

  for (const entry of input) {
    const weapon = entry.weaponEquipmentId ?? null;
    const armor = entry.armorEquipmentId ?? null;
    const amulet = entry.amuletInstanceId ?? null;
    const artifact = entry.artifactId ?? null;
    const godSlot = entry.godListSlotId ?? null;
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
    if (godSlot !== null) godSlotRefs.push(godSlot);
    normalized.push({
      slot: entry.slot,
      heroId: entry.heroId,
      weaponEquipmentId: weapon,
      armorEquipmentId: armor,
      amuletInstanceId: amulet,
      artifactId: artifact,
      godListSlotId: godSlot,
    });
  }

  assertUnique(equipmentRefs, '装备', 'duplicate_equipment');
  assertUnique(amuletRefs, '护符（禁止复制）', 'duplicate_amulet');
  assertUnique(artifactRefs, '法宝（禁止复制）', 'duplicate_artifact');
  assertUnique(godSlotRefs, '神格槽位', 'duplicate_god_slot');
  return normalized;
}

async function loadLoadoutValidationContext(
  repos: Repositories,
  tables: LoadedTables,
  player: PlayerRow,
  buildingRows: readonly import('../db/schema.js').PlayerBuildingRow[],
  heroRows: readonly PlayerHeroRow[],
): Promise<LoadoutValidationContext> {
  const [equipmentRows, amuletRows, artifactRows] = await Promise.all([
    repos.p5.equipment.listByPlayer(player.id),
    repos.p5.amulets.listByPlayer(player.id),
    repos.p7ArtifactGem.artifacts.listByPlayer(player.id),
  ]);
  return {
    heroRows,
    deploySlots: summarizeBuildingEffects(tables, buildingRows).deploySlots,
    equipmentIds: new Set(equipmentRows.map((row) => row.id)),
    amuletIds: new Map(amuletRows.map((row) => [row.id, { id: row.id }])),
    artifactIds: new Set(artifactRows.map((row) => row.id)),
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
      godListSlotId: entry.godListSlotId,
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
  await settlePlayerState(repos, tables, playerId, now);
  const player = await repos.players.findById(playerId);
  if (!player) throw appError('NOT_FOUND', '玩家不存在');
  const [heroRows, buildingRows, existingSets] = await Promise.all([
    repos.heroes.listByPlayer(playerId),
    repos.buildings.listByPlayer(playerId),
    repos.formationSets.listByPlayer(playerId),
  ]);

  const existing = body.id ? existingSets.find((row) => row.id === body.id) : undefined;
  if (body.id && !existing) throw appError('NOT_FOUND', '阵容预设不存在', { setId: body.id });

  const ctx = await loadLoadoutValidationContext(repos, tables, player, buildingRows, heroRows);
  const loadout = validateHeroLoadout(body.heroes, ctx);

  const templateId =
    body.formationTemplateId ?? normalizeFormationTemplateId(existing?.formationTemplateId);
  requireFormationUnlocked(player.level, templateId);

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
  await settlePlayerState(repos, tables, playerId, now);
  const player = await repos.players.findById(playerId);
  if (!player) throw appError('NOT_FOUND', '玩家不存在');
  const [heroRows, buildingRows, setRow, setHeroes, equipmentRows, amuletRows] = await Promise.all([
    repos.heroes.listByPlayer(playerId),
    repos.buildings.listByPlayer(playerId),
    repos.formationSets.findById(playerId, setId),
    repos.formationSets.listHeroesBySet(playerId, setId),
    repos.p5.equipment.listByPlayer(playerId),
    repos.p5.amulets.listByPlayer(playerId),
  ]);
  if (!setRow) throw appError('NOT_FOUND', '阵容预设不存在', { setId });
  if (setHeroes.length === 0) throw appError('FORMATION_INVALID', '阵容预设没有上阵武将', { reason: 'empty_set', setId });

  const ctx = await loadLoadoutValidationContext(repos, tables, player, buildingRows, heroRows);
  const loadout = validateHeroLoadout(setHeroes.map(heroStateOfRow), ctx);
  const templateId = normalizeFormationTemplateId(setRow.formationTemplateId);
  requireFormationUnlocked(player.level, templateId);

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
