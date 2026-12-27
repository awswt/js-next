/**
 * Phase 11-B Ch.03：原版「实例类宝藏」→ WP10 实体实例的权威落库。
 *
 * 原版 treasure_types 中的 3/36/42/43/54/60/84 不是货币，而是真实的一件装备/护符/法宝/宝石/符石。
 * `applyRewards` 遇到 `currencyId = instance:<kind>` 的 CURRENCY 奖励时调用本模块，
 * 在调用方事务内为玩家创建对应 wp10 实例行（确定性选模板：同玩家 + 同时间戳 + 同序号 → 同模板）。
 *
 * 失败即抛错（模板表为空等），绝不静默吞奖。
 */
import { randomUUID } from 'node:crypto';
import {
  equipmentSlotName,
  getArtifactTemplateName,
  rollEquipmentSpeciality,
  type Wp10InstanceRewardKind,
  type Wp10Tables,
} from '@js/shared';
import type { LoadedTables } from '../config/table-loader.js';
import type { Repositories } from '../db/repositories.js';
import type {
  Wp10AmuletRow,
  Wp10ArtifactRow,
  Wp10EquipmentRow,
  Wp10GemRow,
  Wp10RuneRow,
} from '../db/wp10-equipment-tech.schema.js';
import { appError } from '../lib/errors.js';
import { loadWp10Tables } from '../services/wp10-equipment-tech.js';

export interface Wp10InstanceGrant {
  readonly kind: Wp10InstanceRewardKind;
  readonly amount: number;
}

export interface Wp10GrantedInstance {
  readonly kind: Wp10InstanceRewardKind;
  readonly id: string;
  readonly templateId: string;
  readonly name: string;
}

/**
 * 单次调用（单玩家、单事务）允许发放的实例总数上限。
 * 超出直接抛错拒绝执行（不做静默截断，避免吞奖），只用于挡住异常配置或恶意放大的发放请求。
 *
 * 取值说明：原版宝藏表对实例类奖励使用「大数字」口径（如限时商店消费回馈的法宝 4000、
 * 圣诞抽奖累计档位的装备 15000），实测单次发放最大约 1.5 万条，因此上限取 5 万留出余量，
 * 既能容纳原版数据，又能拦住百万级/失控的异常发放。
 */
export const WP10_INSTANCE_GRANT_MAX_PER_CALL = 50_000;

/** 按原版法宝模板发放指定等级的法宝实例（调用方事务内执行）。 */
export async function grantWp10ArtifactInstance(
  repos: Repositories,
  tables: LoadedTables,
  playerId: string,
  templateId: number,
  level: number,
  now: number,
): Promise<{ id: string; templateId: number; name: string }> {
  const wp10 = await loadWp10Tables(tables.dir);
  const template = wp10.artifact_templates.find((row) => row.idartifact_template === templateId);
  if (!template) {
    throw appError('INTERNAL_ERROR', `原版法宝模板 ${templateId} 不存在，无法发放奖励`);
  }
  const info = wp10.artifact_forge_infos.find(
    (row) => row.idartifact_template === templateId && (row.forge_level ?? 0) === 0,
  );
  const maxLevel = Math.max(1, info?.maxlevel ?? 1);
  const row: Wp10ArtifactRow = {
    id: randomUUID(),
    playerId,
    templateId,
    name: info?.name ?? getArtifactTemplateName(wp10, templateId),
    quality: info?.color ?? 2,
    level: Math.min(maxLevel, Math.max(1, Math.floor(level))),
    exp: 0,
    forgeLevel: 0,
    equippedHeroId: null,
    inheritCount: 0,
    zhihengCount: 0,
    lastZhihengAt: null,
    createdAt: now,
    updatedAt: now,
  };
  await repos.wp10.artifacts.insert(row);
  return { id: row.id, templateId, name: row.name };
}

/** FNV-1a → [0, 1)，与 wp10 服务端选特技的确定性口径一致。 */
function hashUnit(seed: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < seed.length; i += 1) {
    hash ^= seed.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return ((hash >>> 0) % 100000) / 100000;
}

function pickIndex(seed: string, length: number): number {
  return Math.min(length - 1, Math.floor(hashUnit(seed) * length));
}

function buildGemName(tables: Wp10Tables, templateId: number): string {
  const template = tables.gem_templates.find((row) => row.id === templateId);
  const property = template ? tables.gem_propertys.find((row) => row.id === template.idproperty1) : undefined;
  if (property?.name) return `${property.name}宝石`;
  return `宝石 ${templateId}`;
}

function emptyKindError(kind: Wp10InstanceRewardKind): Error {
  return appError('INTERNAL_ERROR', `实例类奖励发放失败：原版资源配置中缺少可用的${kind}模板`);
}

/**
 * 为玩家发放一批实例类奖励（必须在调用方事务内执行）。
 * @returns 新建实例摘要（顺序与发放顺序一致）
 */
export async function grantWp10InstanceRewards(
  repos: Repositories,
  tables: LoadedTables,
  playerId: string,
  grants: readonly Wp10InstanceGrant[],
  now: number,
): Promise<Wp10GrantedInstance[]> {
  const totals = new Map<Wp10InstanceRewardKind, number>();
  for (const grant of grants) {
    const amount = Math.floor(grant.amount);
    if (!Number.isFinite(amount) || amount <= 0) continue;
    totals.set(grant.kind, (totals.get(grant.kind) ?? 0) + amount);
  }
  if (totals.size === 0) return [];

  let totalCount = 0;
  for (const count of totals.values()) totalCount += count;
  if (totalCount > WP10_INSTANCE_GRANT_MAX_PER_CALL) {
    throw appError(
      'INTERNAL_ERROR',
      `实例类奖励单次发放数量 ${totalCount} 超过上限 ${WP10_INSTANCE_GRANT_MAX_PER_CALL}，拒绝执行`,
    );
  }

  const wp10 = await loadWp10Tables(tables.dir);
  const created: Wp10GrantedInstance[] = [];

  for (const [kind, count] of totals) {
    if (kind === 'equipment') {
      const pool: Array<{
        prefix: 'main' | 'acc';
        row: { id: number; name?: string; idequipment_type?: number; idequipment_color?: number };
      }> = [
        ...wp10.equipment_mains.map((row) => ({ prefix: 'main' as const, row })),
        ...wp10.equipment_accessorys.map((row) => ({ prefix: 'acc' as const, row })),
      ].filter((entry) => entry.row.id > 0);
      if (pool.length === 0) throw emptyKindError(kind);
      // 序号以玩家已有该类实例数为起点：同毫秒内多次单条调用（如 hero-systems / p97-limited-shops
      // 循环里逐条 applyRewards）也能拿到不同序号，避免重复抽到同一模板；同初始状态 + 同时间 = 同结果。
      let seq = (await repos.wp10.equipment.listByPlayer(playerId)).length;
      for (let i = 0; i < count; i += 1) {
        const seed = `${playerId}:equipment:${now}:${seq++}`;
        const picked = pool[pickIndex(seed, pool.length)]!;
        const equipmentType = picked.row.idequipment_type ?? 1;
        const speciality = rollEquipmentSpeciality(wp10, equipmentType, hashUnit(`${seed}:speciality`));
        const row: Wp10EquipmentRow = {
          id: randomUUID(),
          playerId,
          kind: 'EQUIPMENT',
          templateId: `${picked.prefix}_${picked.row.id}`,
          name: picked.row.name ?? `${picked.prefix === 'main' ? '装备' : '饰品'} ${picked.row.id}`,
          slot: equipmentSlotName(equipmentType),
          equipmentType,
          quality: picked.row.idequipment_color ?? 2,
          setId: 1,
          specialityId: speciality?.idspeciality ?? null,
          rank: 2,
          forgeLevel: 0,
          forgeExp: 0,
          enhanceLevel: 0,
          equippedHeroId: null,
          locked: false,
          createdAt: now,
          updatedAt: now,
        };
        await repos.wp10.equipment.insert(row);
        created.push({ kind, id: row.id, templateId: row.templateId, name: row.name });
      }
      continue;
    }

    if (kind === 'amulet') {
      const pool = wp10.amulet_templates.filter((row) => row.id > 0);
      if (pool.length === 0) throw emptyKindError(kind);
      let seq = (await repos.wp10.amulets.listByPlayer(playerId)).length;
      for (let i = 0; i < count; i += 1) {
        const seed = `${playerId}:amulet:${now}:${seq++}`;
        const template = pool[pickIndex(seed, pool.length)]!;
        const row: Wp10AmuletRow = {
          id: randomUUID(),
          playerId,
          templateId: template.id,
          name: template.name ?? `护符 ${template.id}`,
          quality: template.quality,
          rank: 1,
          socketOpens: 0,
          forgeCount: 0,
          specialId: null,
          activeGemSuitId: null,
          equippedHeroId: null,
          createdAt: now,
          updatedAt: now,
        };
        await repos.wp10.amulets.insert(row);
        created.push({ kind, id: row.id, templateId: String(row.templateId), name: row.name });
      }
      continue;
    }

    if (kind === 'artifact') {
      const pool = wp10.artifact_templates.filter((row) => row.idartifact_template > 0);
      if (pool.length === 0) throw emptyKindError(kind);
      let seq = (await repos.wp10.artifacts.listByPlayer(playerId)).length;
      for (let i = 0; i < count; i += 1) {
        const seed = `${playerId}:artifact:${now}:${seq++}`;
        const template = pool[pickIndex(seed, pool.length)]!;
        const templateId = template.idartifact_template;
        const info = wp10.artifact_forge_infos.find((row) => row.idartifact_template === templateId);
        const row: Wp10ArtifactRow = {
          id: randomUUID(),
          playerId,
          templateId,
          name: info?.name ?? getArtifactTemplateName(wp10, templateId),
          quality: info?.color ?? 2,
          level: 1,
          exp: 0,
          forgeLevel: 0,
          equippedHeroId: null,
          inheritCount: 0,
          zhihengCount: 0,
          lastZhihengAt: null,
          createdAt: now,
          updatedAt: now,
        };
        await repos.wp10.artifacts.insert(row);
        created.push({ kind, id: row.id, templateId: String(row.templateId), name: row.name });
      }
      continue;
    }

    if (kind === 'gem') {
      const pool = wp10.gem_templates.filter((row) => row.id > 0);
      if (pool.length === 0) throw emptyKindError(kind);
      let seq = (await repos.wp10.gems.listByPlayer(playerId)).length;
      for (let i = 0; i < count; i += 1) {
        const seed = `${playerId}:gem:${now}:${seq++}`;
        const template = pool[pickIndex(seed, pool.length)]!;
        const row: Wp10GemRow = {
          id: randomUUID(),
          playerId,
          templateId: template.id,
          name: buildGemName(wp10, template.id),
          quality: template.quality,
          level: 1,
          exp: 0,
          equippedAmuletId: null,
          socketIndex: null,
          createdAt: now,
          updatedAt: now,
        };
        await repos.wp10.gems.insert(row);
        created.push({ kind, id: row.id, templateId: String(row.templateId), name: row.name });
      }
      continue;
    }

    // rune
    const pool = wp10.rune_templates.filter((row) => row.idrune_template > 0);
    if (pool.length === 0) throw emptyKindError(kind);
    let seq = (await repos.wp10.runes.listByPlayer(playerId)).length;
    for (let i = 0; i < count; i += 1) {
      const seed = `${playerId}:rune:${now}:${seq++}`;
      const template = pool[pickIndex(seed, pool.length)]!;
      const row: Wp10RuneRow = {
        id: randomUUID(),
        playerId,
        templateId: template.idrune_template,
        runeType: template.rune_type,
        rank: template.rank,
        level: 1,
        equippedHeroId: null,
        slotIndex: null,
        createdAt: now,
        updatedAt: now,
      };
      await repos.wp10.runes.insert(row);
      created.push({ kind, id: row.id, templateId: String(row.templateId), name: `符石 ${template.idrune_template}` });
    }
  }

  return created;
}
