/**
 * 玩家存档导出 / 签名验签 / 数值与引用校验 / 单事务原位恢复。
 * 安全边界：
 * - 只能操作 JWT 归属的玩家；players.id / players.userId 不可变；不接触凭证表。
 * - 导出时使用服务端密钥计算 HMAC-SHA256 签名；生产模式（ENABLE_GM=false）导入强制验签，防止手改存档绕过 GM 开关。
 * - 恢复时仅原位 UPDATE players，绝不 DELETE players，避免 ON DELETE CASCADE 误删 arena_rankings / battle_replays / chat_messages。
 */
import { createHmac, timingSafeEqual } from 'node:crypto';
import {
  BackupTableCountSchema,
  type BackupImportResponse,
  type BackupRow,
  type BackupTableCount,
  type PlayerBackup,
} from '@js/shared';
import type { LoadedTables } from '../config/table-loader.js';
import type { DatabaseHandle } from '../db/client.js';
import {
  exportPlayerRows,
  getBackupAutoColumns,
  getBackupColumnKeys,
  replacePlayerBackupRows,
  type BackupTableName,
  type BackupTableRows,
} from '../db/backup-repository.js';
import { canonicalizeBackupRows } from '../db/hero-id-migration.js';
import { ensureWave7FormationCoreSchema } from '../db/wave7-formation-core.schema.js';
import { appError } from '../lib/errors.js';
import { getPlayerState } from './player-state.js';

const MAX_BACKUP_RESOURCE = 2_000_000_000;

/** 校验失败统一抛 VALIDATION_ERROR，details.reason 指出具体表与行。 */
function invalid(reason: string): never {
  throw appError('VALIDATION_ERROR', `存档校验失败：${reason}`, { reason });
}

/** 递归按 key 排序序列化，确保同一存档对象在不同 JSON 排版下生成一致的 HMAC 签名。 */
function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map((item) => canonicalJson(item)).join(',')}]`;
  const record = value as Record<string, unknown>;
  const keys = Object.keys(record).sort();
  return `{${keys.map((k) => `${JSON.stringify(k)}:${canonicalJson(record[k])}`).join(',')}}`;
}

export function signBackupPayload(
  payload: Pick<PlayerBackup, 'schemaVersion' | 'exportedAt' | 'playerId' | 'tables'>,
  secret: string,
): string {
  const canonical = canonicalJson({
    schemaVersion: payload.schemaVersion,
    exportedAt: payload.exportedAt,
    playerId: payload.playerId,
    tables: payload.tables,
  });
  return createHmac('sha256', secret).update(canonical, 'utf8').digest('hex');
}

function verifyBackupSignature(backup: PlayerBackup, secret: string): boolean {
  if (!backup.signature || !/^[0-9a-f]{64}$/.test(backup.signature)) return false;
  const expected = signBackupPayload(backup, secret);
  const actualBuf = Buffer.from(backup.signature, 'hex');
  const expectedBuf = Buffer.from(expected, 'hex');
  return actualBuf.length === expectedBuf.length && timingSafeEqual(actualBuf, expectedBuf);
}

function assertIntRange(value: unknown, min: number, max: number, label: string): void {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < min || value > max) {
    invalid(`${label} 必须是 ${min}..${max} 范围内的整数`);
  }
}

function validateUniqueStringIds(rows: readonly BackupRow[], tableLabel: string): void {
  const seen = new Set<string>();
  for (const [index, row] of rows.entries()) {
    const id = row.id;
    if (typeof id !== 'string' || id.length < 1 || id.length > 96) invalid(`${tableLabel}[${index}].id 非法`);
    if (seen.has(id)) invalid(`${tableLabel}[${index}].id 重复`);
    seen.add(id);
  }
}

function validateJsonFields(rows: BackupTableRows, table: BackupTableName, fields: readonly string[]): void {
  for (const [index, row] of (rows[table] ?? []).entries()) {
    for (const field of fields) {
      const value = row[field];
      if (value === undefined) continue;
      if (typeof value !== 'string') invalid(`${table}[${index}].${field} 必须是 JSON 字符串`);
      try {
        JSON.parse(value);
      } catch {
        invalid(`${table}[${index}].${field} 不是合法 JSON`);
      }
    }
  }
}

function validateRowsShape(rows: BackupTableRows): BackupTableCount {
  const columns = getBackupColumnKeys();
  // 备份只允许包含当前真实存在的玩家私有表：未知表名直接拒绝，而不是静默忽略后写入半截存档。
  for (const key of Object.keys(rows)) {
    if (!Object.hasOwn(columns, key)) invalid(`含未知存档表 ${key}`);
  }
  const counts: Record<string, number> = {};
  for (const key of Object.keys(columns) as BackupTableName[]) {
    const list = rows[key] ?? [];
    // 旧版存档不含后来新增的表：缺失键归一为空数组，既保持向后兼容也让下游校验可安全遍历。
    rows[key] = list;
    counts[key] = list.length;
    for (const [index, row] of list.entries()) {
      // 向后兼容：Wave R5 新增的 starTechLevel 默认值为 0，旧版导出存档缺该列时自动补齐。
      if (key === 'mainHeroCurrencies' && !('starTechLevel' in row)) {
        row.starTechLevel = 0;
      }
      const allowed = new Set(columns[key]);
      for (const field of Object.keys(row)) {
        if (!allowed.has(field)) invalid(`${key}[${index}] 含未知字段 ${field}`);
      }
      for (const field of columns[key] ?? []) {
        if (!(field in row)) invalid(`${key}[${index}] 缺少字段 ${field}`);
      }
    }
  }
  const parsed = BackupTableCountSchema.safeParse(counts);
  if (!parsed.success) invalid('各表行数超出允许范围');
  return parsed.data;
}

export async function exportPlayerBackup(
  db: DatabaseHandle,
  playerId: string,
  now: number,
  jwtSecret?: string,
): Promise<PlayerBackup> {
  // 洛书阵核两张个人养成表走阶段 7 运行时 ensure 建表；备份导出前确保它们已存在。
  await ensureWave7FormationCoreSchema(db);
  const rows = await db.withTransaction((tx) => exportPlayerRows(tx, playerId));
  if (rows.players.length === 0) throw appError('NOT_FOUND', '玩家不存在');
  const payload = { schemaVersion: 1 as const, exportedAt: now, playerId, tables: rows } as PlayerBackup;
  if (jwtSecret) {
    return { ...payload, signature: signBackupPayload(payload, jwtSecret) };
  }
  return payload;
}

export interface BackupImportSecurityOptions {
  jwtSecret?: string;
  gmEnabled?: boolean;
}

export async function importPlayerBackup(
  db: DatabaseHandle,
  tables: LoadedTables,
  auth: { userId: string; playerId: string },
  backup: PlayerBackup,
  now: number,
  security: BackupImportSecurityOptions = {},
): Promise<BackupImportResponse> {
  // 空库恢复旧存档时两张阵核养成表可能尚未建表，恢复前先幂等 ensure。
  await ensureWave7FormationCoreSchema(db);
  if (backup.playerId !== auth.playerId) invalid('存档不属于当前账号');

  // 生产模式（ENABLE_GM=false）强制验签：防止任意玩家手改导出 JSON 刷资源/等级绕过 GM 开关。
  if (security.gmEnabled !== true) {
    if (!security.jwtSecret || !verifyBackupSignature(backup, security.jwtSecret)) {
      invalid('存档签名无效或已被篡改（生产模式仅允许导入服务端签发的原版存档）');
    }
  }

  // 在结构副本上清理自增 id，避免修改入参对象影响后续逻辑或日志。
  const rows = structuredClone(backup.tables) as unknown as BackupTableRows;
  validateRowsShape(rows);
  const playerRow = rows.players[0] as BackupRow | undefined;
  if (!playerRow || playerRow.id !== auth.playerId) invalid('players 行与当前玩家不一致');
  if (typeof playerRow.name !== 'string' || playerRow.name.length < 1 || playerRow.name.length > 24) {
    invalid('玩家昵称非法');
  }
  assertIntRange(playerRow.level, 1, 999, 'players[0].level');
  assertIntRange(playerRow.exp, 0, MAX_BACKUP_RESOURCE, 'players[0].exp');
  assertIntRange(playerRow.copper, 0, MAX_BACKUP_RESOURCE, 'players[0].copper');
  assertIntRange(playerRow.gold, 0, MAX_BACKUP_RESOURCE, 'players[0].gold');
  assertIntRange(playerRow.spirit, 0, MAX_BACKUP_RESOURCE, 'players[0].spirit');
  assertIntRange(playerRow.friendship, 0, MAX_BACKUP_RESOURCE, 'players[0].friendship');
  assertIntRange(playerRow.stamina, 0, 100_000, 'players[0].stamina');
  assertIntRange(playerRow.maxStamina, 1, 100_000, 'players[0].maxStamina');
  for (const [index, row] of (rows.mainHeroCurrencies ?? []).entries()) {
    assertIntRange((row as BackupRow).starTechLevel, 0, 10_000, `mainHeroCurrencies[${index}].starTechLevel`);
  }

  // 每张表只允许出现当前玩家的行；清除跨账号引用。
  // 在剔除自增 id 前先记录洞天派遣的旧 id，供恢复时重映射 dispatchEvents.dispatchId。
  const oldDongtianDispatchIds = (rows.dongtianDispatches ?? []).map((raw) =>
    Number((raw as BackupRow).id),
  );
  const autoColumnsByKey = getBackupAutoColumns();
  for (const key of Object.keys(rows) as BackupTableName[]) {
    const list = rows[key];
    if (!list) continue;
    const autoColumns = autoColumnsByKey[key] ?? [];
    for (const [index, raw] of list.entries()) {
      const row = raw as BackupRow;
      if (key !== 'players' && row.playerId !== auth.playerId) invalid(`${key}[${index}] 不属于当前玩家`);
      if (key === 'players') row.userId = auth.userId;
      for (const column of autoColumns) delete row[column];
    }
  }
  canonicalizeBackupRows(rows as unknown as Record<string, Record<string, unknown>[]>);
  const countsRaw: Record<string, number> = {};
  for (const key of Object.keys(getBackupColumnKeys()) as BackupTableName[]) {
    countsRaw[key] = (rows[key] ?? []).length;
  }
  const countsParsed = BackupTableCountSchema.safeParse(countsRaw);
  if (!countsParsed.success) invalid('各表行数超出允许范围');
  const counts = countsParsed.data;

  const heroIds = new Set<string>();
  for (const [index, hero] of rows.heroes.entries()) {
    const id = hero.id;
    if (typeof id !== 'string' || id.length < 1 || id.length > 96) invalid(`heroes[${index}].id 非法`);
    if (heroIds.has(id)) invalid(`heroes[${index}].id 重复`);
    heroIds.add(id);
    if (typeof hero.templateId !== 'string' || !tables.heroesById.has(hero.templateId)) {
      invalid(`heroes[${index}].templateId 不在配置表中`);
    }
    assertIntRange(hero.level, 1, 999, `heroes[${index}].level`);
    assertIntRange(hero.star, 1, 15, `heroes[${index}].star`);
  }

  validateUniqueStringIds(rows.equipment as BackupRow[], 'equipment');
  validateUniqueStringIds(rows.amulets as BackupRow[], 'amulets');
  validateUniqueStringIds(rows.events as BackupRow[], 'events');

  for (const [index, slot] of rows.formations.entries()) {
    for (const field of ['slot0', 'slot1', 'slot2', 'slot3', 'slot4', 'slot5', 'slot6', 'slot7', 'slot8']) {
      const heroId = slot[field];
      if (heroId === null || heroId === undefined) continue;
      if (typeof heroId !== 'string' || !heroIds.has(heroId)) invalid(`formations[${index}].${field} 引用不存在的武将`);
    }
  }
  for (const key of ['equipment', 'amulets'] as const) {
    for (const [index, row] of rows[key].entries()) {
      const heroId = row.equippedHeroId;
      if (heroId !== null && heroId !== undefined && (typeof heroId !== 'string' || !heroIds.has(heroId))) {
        invalid(`${key}[${index}].equippedHeroId 引用不存在的武将`);
      }
    }
  }
  for (const [index, item] of rows.inventory.entries()) {
    if (typeof item.itemId !== 'string' || !tables.itemsById.has(item.itemId)) invalid(`inventory[${index}].itemId 不在配置表中`);
  }
  for (const [index, item] of rows.equipment.entries()) {
    if (typeof item.itemId !== 'string' || !tables.itemsById.has(item.itemId)) invalid(`equipment[${index}].itemId 不在配置表中`);
    assertIntRange(item.enhanceLevel, 0, 999, `equipment[${index}].enhanceLevel`);
  }
  for (const [index, building] of rows.buildings.entries()) {
    if (typeof building.buildingType !== 'string' || !tables.buildingsByType.has(building.buildingType as never)) {
      invalid(`buildings[${index}].buildingType 不在配置表中`);
    }
    assertIntRange(building.level, 0, 999, `buildings[${index}].level`);
  }

  validateJsonFields(rows, 'players', ['recruitStateJson']);
  validateJsonFields(rows, 'heroes', ['equipmentJson']);
  validateJsonFields(rows, 'inventory', ['extraStatsJson']);
  validateJsonFields(rows, 'events', ['rewardsJson', 'payloadJson']);
  validateJsonFields(rows, 'techSpirit', ['techLevelsJson', 'starSpiritNodesJson']);
  validateJsonFields(rows, 'equipment', ['extraStatsJson']);
  validateJsonFields(rows, 'welfare', ['claimedAchievementIdsJson']);
  validateJsonFields(rows, 'maze', ['stateJson']);

  await db.withTransaction(async (tx) => {
    await replacePlayerBackupRows(tx, auth.playerId, rows, { oldDongtianDispatchIds });
  });

  const playerState = await getPlayerState(db, tables, auth.playerId, now);
  return { playerState, importedAt: now, counts };
}
