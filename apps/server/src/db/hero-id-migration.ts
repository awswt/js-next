/**
 * Stage-5 hero dedupe：存量存档武将模板 id 归一化迁移。
 *
 * 旧种子武将（hero_guanyu 等 12 个）与原版脏占位行（hero_gen_231 等 15 个）
 * 已从 heroes.json 移除。迁移在 `migrateDatabase` 建表/版本迁移之后执行，
 * 通过 `handle.withTransaction` 保证 SQLite / PostgreSQL 双方言原子、可重复执行：
 * - player_heroes / player_fragments / player_general_upgrades / wp7_player_currencies
 *   的旧模板 id → canonical id 并合并重复行；
 * - 重复武将行合并后，阵位、阵容、装备、将魂等以 player_heroes.id（uuid）引用的数据
 *   转移到保留行；
 * - 奖励 / 邮件 / 任务 / 战报等 *_json 字段内嵌的旧模板 id、旧武将行 uuid 同步重写。
 */
import {
  HERO_GID_REMAP,
  HERO_TEMPLATE_ID_REMAP,
  canonicalizeGeneralUpgradeId,
  canonicalizeHeroCurrencyId,
  canonicalizeHeroGid,
  canonicalizeHeroTemplateId,
  canonicalizeHeroTemplateNumericId,
} from '@js/shared';
import { sql, type SQL } from 'drizzle-orm';
import type { DatabaseHandle, DbDialect, DbExecutor } from './client.js';

type Row = Record<string, unknown>;

interface RawResultLike {
  rows: Row[];
}

interface RawExecutor {
  execute?(query: SQL): Promise<RawResultLike>;
  run?(query: SQL): Promise<RawResultLike>;
}

interface TableInfo {
  columns: Map<string, string>;
  primaryKey: string[];
}

type SchemaInfo = Map<string, TableInfo>;

interface HeroMergePair {
  playerId: string;
  loserId: string;
  survivorId: string;
}

function buildParameterizedSql(text: string, params: readonly unknown[]): SQL {
  const chunks = text.split('?');
  let query: SQL = sql.raw(chunks[0] ?? '');
  for (let index = 0; index < params.length; index += 1) {
    const value = params[index] === undefined ? null : params[index];
    query = sql`${query}${value}${sql.raw(chunks[index + 1] ?? '')}`;
  }
  return query;
}

async function dbQuery<T extends Row = Row>(
  exec: DbExecutor,
  text: string,
  params: readonly unknown[] = [],
): Promise<T[]> {
  const rawExec = exec as unknown as RawExecutor;
  const query = buildParameterizedSql(text, params);
  const result =
    typeof rawExec.execute === 'function' ? await rawExec.execute(query) : await rawExec.run!(query);
  return result.rows as T[];
}

function quoteIdent(name: string): string {
  return `"${name.replace(/"/g, '""')}"`;
}

function isTextType(type: string): boolean {
  const normalized = type.toLowerCase();
  return (
    normalized === '' ||
    normalized.includes('char') ||
    normalized.includes('text') ||
    normalized.includes('clob') ||
    normalized.includes('json')
  );
}

function num(value: unknown, fallback = 0): number {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string' && value.trim() !== '') {
    const parsed = Number(value);
    if (Number.isFinite(parsed)) return parsed;
  }
  return fallback;
}

function boolValue(value: unknown): boolean {
  return value === true || value === 1 || value === '1' || value === 'true' || value === 't';
}

function dialectBool(dialect: DbDialect, value: boolean): unknown {
  return dialect === 'postgres' ? value : value ? 1 : 0;
}

function compareStrings(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

async function loadSchema(exec: DbExecutor, dialect: DbDialect): Promise<SchemaInfo> {
  const schema: SchemaInfo = new Map();
  if (dialect === 'postgres') {
    const columns = await dbQuery(
      exec,
      `SELECT c.table_name, c.column_name, c.data_type
         FROM information_schema.columns c
         JOIN information_schema.tables t
           ON t.table_schema = c.table_schema
          AND t.table_name = c.table_name
        WHERE c.table_schema = current_schema()
          AND t.table_type = 'BASE TABLE'
        ORDER BY c.table_name, c.ordinal_position`,
    );
    for (const row of columns) {
      const table = String(row.table_name);
      const entry = schema.get(table) ?? { columns: new Map<string, string>(), primaryKey: [] };
      entry.columns.set(String(row.column_name), String(row.data_type ?? ''));
      schema.set(table, entry);
    }
    const pks = await dbQuery(
      exec,
      `SELECT tc.table_name, kcu.column_name
         FROM information_schema.table_constraints tc
         JOIN information_schema.key_column_usage kcu
           ON kcu.constraint_name = tc.constraint_name
          AND kcu.table_schema = tc.table_schema
          AND kcu.table_name = tc.table_name
        WHERE tc.table_schema = current_schema()
          AND tc.constraint_type = 'PRIMARY KEY'
        ORDER BY tc.table_name, kcu.ordinal_position`,
    );
    for (const row of pks) {
      const entry = schema.get(String(row.table_name));
      if (entry) entry.primaryKey.push(String(row.column_name));
    }
    return schema;
  }
  const tables = await dbQuery(
    exec,
    `SELECT name FROM sqlite_master
      WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '__drizzle%'`,
  );
  for (const tableRow of tables) {
    const table = String(tableRow.name);
    const columns = await dbQuery(exec, `PRAGMA table_info(${quoteIdent(table)})`);
    const entry: TableInfo = { columns: new Map<string, string>(), primaryKey: [] };
    const pkColumns: Array<{ name: string; order: number }> = [];
    for (const column of columns) {
      entry.columns.set(String(column.name), String(column.type ?? ''));
      const pkOrder = num(column.pk, 0);
      if (pkOrder > 0) pkColumns.push({ name: String(column.name), order: pkOrder });
    }
    pkColumns.sort((a, b) => a.order - b.order);
    entry.primaryKey = pkColumns.map((item) => item.name);
    schema.set(table, entry);
  }
  return schema;
}

function tableColumns(schema: SchemaInfo, table: string): Map<string, string> | undefined {
  return schema.get(table)?.columns;
}

function hasColumn(schema: SchemaInfo, table: string, column: string): boolean {
  return schema.get(table)?.columns.has(column) ?? false;
}

async function updateByPrimaryKey(
  exec: DbExecutor,
  table: string,
  primaryKey: readonly string[],
  patch: Record<string, unknown>,
  originalRow: Row,
): Promise<void> {
  const keys = Object.keys(patch);
  if (keys.length === 0 || primaryKey.length === 0) return;
  const setClause = keys.map((column) => `${quoteIdent(column)} = ?`).join(', ');
  const whereClause = primaryKey.map((column) => `${quoteIdent(column)} = ?`).join(' AND ');
  const params = [...keys.map((column) => patch[column]), ...primaryKey.map((column) => originalRow[column])];
  await dbQuery(exec, `UPDATE ${quoteIdent(table)} SET ${setClause} WHERE ${whereClause}`, params);
}

function betterHeroRow(a: Row, b: Row, canonicalTemplate: string): number {
  const aCanonical = String(a.template_id) === canonicalTemplate;
  const bCanonical = String(b.template_id) === canonicalTemplate;
  if (aCanonical !== bCanonical) return aCanonical ? -1 : 1;
  const aMain = boolValue(a.is_main_hero);
  const bMain = boolValue(b.is_main_hero);
  if (aMain !== bMain) return aMain ? -1 : 1;
  for (const field of ['star', 'level', 'exp'] as const) {
    const diff = num(b[field]) - num(a[field]);
    if (diff !== 0) return diff;
  }
  const createdDiff = num(a.created_at) - num(b.created_at);
  if (createdDiff !== 0) return createdDiff;
  return compareStrings(String(a.id), String(b.id));
}

async function canonicalizePlayerHeroes(
  exec: DbExecutor,
  schema: SchemaInfo,
  dialect: DbDialect,
): Promise<HeroMergePair[]> {
  if (!schema.has('player_heroes') || !hasColumn(schema, 'player_heroes', 'template_id')) return [];
  const rows = await dbQuery(exec, `SELECT * FROM ${quoteIdent('player_heroes')}`);
  if (rows.length === 0) return [];
  const groups = new Map<string, Row[]>();
  for (const row of rows) {
    const canonical = canonicalizeHeroTemplateId(String(row.template_id ?? ''));
    const key = `${String(row.player_id)}\u0000${canonical}`;
    const group = groups.get(key);
    if (group) group.push(row);
    else groups.set(key, [row]);
  }
  const pairs: HeroMergePair[] = [];
  for (const group of groups.values()) {
    const canonical = canonicalizeHeroTemplateId(String(group[0]?.template_id ?? ''));
    if (group.length === 1) {
      const only = group[0]!;
      if (String(only.template_id) !== canonical) {
        await dbQuery(exec, `UPDATE ${quoteIdent('player_heroes')} SET template_id = ? WHERE id = ?`, [
          canonical,
          only.id,
        ]);
      }
      continue;
    }
    const sorted = [...group].sort((a, b) => betterHeroRow(a, b, canonical));
    const survivor = sorted[0]!;
    const losers = sorted.slice(1);
    const level = Math.max(...group.map((row) => num(row.level, 1)));
    const star = Math.max(...group.map((row) => num(row.star, 1)));
    const exp = Math.max(...group.map((row) => num(row.exp, 0)));
    const isMainHero = group.some((row) => boolValue(row.is_main_hero));
    const equipmentJson =
      sorted.map((row) => String(row.equipment_json ?? '{}')).find((value) => value !== '' && value !== '{}') ??
      String(survivor.equipment_json ?? '{}');
    const amuletId =
      sorted.map((row) => row.amulet_id).find((value) => value !== null && value !== undefined && value !== '') ??
      null;
    const createdAt = Math.min(...group.map((row) => num(row.created_at)));
    const updatedAt = Math.max(...group.map((row) => num(row.updated_at)));
    await dbQuery(
      exec,
      `UPDATE ${quoteIdent('player_heroes')}
          SET template_id = ?, level = ?, star = ?, exp = ?, is_main_hero = ?,
              equipment_json = ?, amulet_id = ?, created_at = ?, updated_at = ?
        WHERE id = ?`,
      [
        canonical,
        level,
        star,
        exp,
        dialectBool(dialect, isMainHero),
        equipmentJson,
        amuletId,
        createdAt,
        updatedAt,
        survivor.id,
      ],
    );
    for (const loser of losers) {
      pairs.push({
        playerId: String(loser.player_id),
        loserId: String(loser.id),
        survivorId: String(survivor.id),
      });
    }
  }
  return pairs;
}

async function transferHeroReferences(
  exec: DbExecutor,
  schema: SchemaInfo,
  pairs: readonly HeroMergePair[],
): Promise<void> {
  if (pairs.length === 0) return;
  for (const pair of pairs) {
    const { playerId, loserId, survivorId } = pair;
    if (schema.has('player_formations')) {
      const slots = ['slot0', 'slot1', 'slot2', 'slot3', 'slot4', 'slot5', 'slot6', 'slot7', 'slot8'].filter(
        (column) => hasColumn(schema, 'player_formations', column),
      );
      if (slots.length > 0) {
        const rows = await dbQuery(
          exec,
          `SELECT * FROM ${quoteIdent('player_formations')} WHERE player_id = ?`,
          [playerId],
        );
        const row = rows[0];
        if (row) {
          let survivorPlaced = slots.some((column) => String(row[column] ?? '') === survivorId);
          let changed = false;
          for (const column of slots) {
            if (String(row[column] ?? '') !== loserId) continue;
            if (survivorPlaced) {
              row[column] = null;
            } else {
              row[column] = survivorId;
              survivorPlaced = true;
            }
            changed = true;
          }
          if (changed) {
            const setClause = slots.map((column) => `${quoteIdent(column)} = ?`).join(', ');
            await dbQuery(
              exec,
              `UPDATE ${quoteIdent('player_formations')} SET ${setClause} WHERE player_id = ?`,
              [...slots.map((column) => row[column] ?? null), playerId],
            );
          }
        }
      }
    }
    if (
      schema.has('formation_set_heroes') &&
      hasColumn(schema, 'formation_set_heroes', 'hero_id') &&
      hasColumn(schema, 'formation_set_heroes', 'set_id')
    ) {
      const loserRows = await dbQuery(
        exec,
        `SELECT * FROM ${quoteIdent('formation_set_heroes')}
          WHERE player_id = ? AND hero_id = ?`,
        [playerId, loserId],
      );
      for (const loserRow of loserRows) {
        const sameSet = await dbQuery(
          exec,
          `SELECT id FROM ${quoteIdent('formation_set_heroes')}
            WHERE player_id = ? AND set_id = ? AND hero_id = ? LIMIT 1`,
          [playerId, loserRow.set_id, survivorId],
        );
        if (sameSet.length > 0) {
          await dbQuery(exec, `DELETE FROM ${quoteIdent('formation_set_heroes')} WHERE id = ?`, [
            loserRow.id,
          ]);
        } else {
          await dbQuery(exec, `UPDATE ${quoteIdent('formation_set_heroes')} SET hero_id = ? WHERE id = ?`, [
            survivorId,
            loserRow.id,
          ]);
        }
      }
    }
    // 1. 单件绑定表（每武将至多穿戴 1 件）：若 survivor 已有穿戴则将 loser 装备卸下，防止双穿与僵尸绑定。
    const singleEquippedTables = [
      'player_amulets',
      'p7_player_artifacts',
      'p9_wp10_player_amulets',
      'p9_wp10_player_artifacts',
    ] as const;
    for (const table of singleEquippedTables) {
      if (!hasColumn(schema, table, 'equipped_hero_id') || !hasColumn(schema, table, 'player_id')) continue;
      const survivorItems = await dbQuery(
        exec,
        `SELECT id FROM ${quoteIdent(table)} WHERE player_id = ? AND equipped_hero_id = ? LIMIT 1`,
        [playerId, survivorId],
      );
      let hasEquipped = survivorItems.length > 0;
      const loserItems = await dbQuery(
        exec,
        `SELECT id FROM ${quoteIdent(table)} WHERE player_id = ? AND equipped_hero_id = ? ORDER BY id`,
        [playerId, loserId],
      );
      for (const item of loserItems) {
        if (hasEquipped) {
          await dbQuery(
            exec,
            `UPDATE ${quoteIdent(table)} SET equipped_hero_id = NULL WHERE id = ?`,
            [item.id],
          );
        } else {
          await dbQuery(
            exec,
            `UPDATE ${quoteIdent(table)} SET equipped_hero_id = ? WHERE id = ?`,
            [survivorId, item.id],
          );
          hasEquipped = true;
        }
      }
    }

    // 2. 分槽位穿戴表：按槽位去重，冲突项卸下并同步清空槽位列（socket_index / slot_index）。
    const slottedTables: ReadonlyArray<{ table: string; slotCol: string; clearSlot: boolean }> = [
      { table: 'p9_wp10_player_equipment', slotCol: 'slot', clearSlot: false },
      { table: 'p7_player_gems', slotCol: 'socket_index', clearSlot: true },
      { table: 'p7_player_runes', slotCol: 'slot_index', clearSlot: true },
      { table: 'p9_wp10_player_runes', slotCol: 'slot_index', clearSlot: true },
    ];
    for (const { table, slotCol, clearSlot } of slottedTables) {
      if (
        !hasColumn(schema, table, 'equipped_hero_id') ||
        !hasColumn(schema, table, slotCol) ||
        !hasColumn(schema, table, 'player_id')
      ) {
        continue;
      }
      const survivorRows = await dbQuery(
        exec,
        `SELECT ${quoteIdent(slotCol)} AS slot_val FROM ${quoteIdent(table)}
          WHERE player_id = ? AND equipped_hero_id = ?`,
        [playerId, survivorId],
      );
      const usedSlots = new Set(
        survivorRows.map((row) =>
          row.slot_val === null || row.slot_val === undefined ? '__null__' : String(row.slot_val),
        ),
      );
      const loserRows = await dbQuery(
        exec,
        `SELECT id, ${quoteIdent(slotCol)} AS slot_val FROM ${quoteIdent(table)}
          WHERE player_id = ? AND equipped_hero_id = ? ORDER BY id`,
        [playerId, loserId],
      );
      for (const item of loserRows) {
        const slotKey =
          item.slot_val === null || item.slot_val === undefined ? '__null__' : String(item.slot_val);
        if (usedSlots.has(slotKey)) {
          await dbQuery(
            exec,
            clearSlot
              ? `UPDATE ${quoteIdent(table)} SET equipped_hero_id = NULL, ${quoteIdent(slotCol)} = NULL WHERE id = ?`
              : `UPDATE ${quoteIdent(table)} SET equipped_hero_id = NULL WHERE id = ?`,
            [item.id],
          );
        } else {
          await dbQuery(
            exec,
            `UPDATE ${quoteIdent(table)} SET equipped_hero_id = ? WHERE id = ?`,
            [survivorId, item.id],
          );
          usedSlots.add(slotKey);
        }
      }
    }

    // 3. 旧版 player_equipment：若 survivor 已穿戴同 item_id（或全部去重），避免重复穿戴；无冲突直接迁移。
    if (hasColumn(schema, 'player_equipment', 'equipped_hero_id') && hasColumn(schema, 'player_equipment', 'player_id')) {
      const survivorEquip = await dbQuery(
        exec,
        `SELECT item_id FROM ${quoteIdent('player_equipment')} WHERE player_id = ? AND equipped_hero_id = ?`,
        [playerId, survivorId],
      );
      const usedItems = new Set(survivorEquip.map((r) => String(r.item_id ?? '')));
      const loserEquip = await dbQuery(
        exec,
        `SELECT id, item_id FROM ${quoteIdent('player_equipment')} WHERE player_id = ? AND equipped_hero_id = ? ORDER BY id`,
        [playerId, loserId],
      );
      for (const item of loserEquip) {
        const key = String(item.item_id ?? '');
        if (usedItems.has(key)) {
          await dbQuery(
            exec,
            `UPDATE ${quoteIdent('player_equipment')} SET equipped_hero_id = NULL WHERE id = ?`,
            [item.id],
          );
        } else {
          await dbQuery(
            exec,
            `UPDATE ${quoteIdent('player_equipment')} SET equipped_hero_id = ? WHERE id = ?`,
            [survivorId, item.id],
          );
          usedItems.add(key);
        }
      }
    }

    if (hasColumn(schema, 'player_soul_transforms', 'hero_id') && hasColumn(schema, 'player_soul_transforms', 'player_id')) {
      await dbQuery(
        exec,
        `UPDATE ${quoteIdent('player_soul_transforms')} SET ${quoteIdent('hero_id')} = ?
          WHERE player_id = ? AND ${quoteIdent('hero_id')} = ?`,
        [survivorId, playerId, loserId],
      );
    }
    if (hasColumn(schema, 'p7_hero_gem_suits', 'hero_id')) {
      const loserSuits = await dbQuery(
        exec,
        `SELECT * FROM ${quoteIdent('p7_hero_gem_suits')} WHERE player_id = ? AND hero_id = ?`,
        [playerId, loserId],
      );
      for (const suit of loserSuits) {
        const survivorSuits = await dbQuery(
          exec,
          `SELECT * FROM ${quoteIdent('p7_hero_gem_suits')} WHERE player_id = ? AND hero_id = ?`,
          [playerId, survivorId],
        );
        const survivorSuit = survivorSuits[0];
        if (survivorSuit) {
          if (
            String(survivorSuit.active_suit_id ?? '') === '' &&
            String(suit.active_suit_id ?? '') !== ''
          ) {
            await dbQuery(
              exec,
              `UPDATE ${quoteIdent('p7_hero_gem_suits')} SET active_suit_id = ? WHERE id = ?`,
              [suit.active_suit_id, survivorSuit.id],
            );
          }
          await dbQuery(exec, `DELETE FROM ${quoteIdent('p7_hero_gem_suits')} WHERE id = ?`, [suit.id]);
        } else {
          await dbQuery(
            exec,
            `UPDATE ${quoteIdent('p7_hero_gem_suits')} SET id = ?, hero_id = ? WHERE id = ?`,
            [`${playerId}:${survivorId}`, survivorId, suit.id],
          );
        }
      }
    }
    if (hasColumn(schema, 'player_souls', 'hero_id')) {
      const loserSouls = await dbQuery(
        exec,
        `SELECT * FROM ${quoteIdent('player_souls')} WHERE player_id = ? AND hero_id = ?`,
        [playerId, loserId],
      );
      for (const loserSoul of loserSouls) {
        const survivorSouls = await dbQuery(
          exec,
          `SELECT * FROM ${quoteIdent('player_souls')} WHERE player_id = ? AND hero_id = ?`,
          [playerId, survivorId],
        );
        const survivorSoul = survivorSouls[0];
        if (!survivorSoul) {
          await dbQuery(exec, `UPDATE ${quoteIdent('player_souls')} SET hero_id = ? WHERE id = ?`, [
            survivorId,
            loserSoul.id,
          ]);
          continue;
        }
        const mergedGather = mergeDailyCounter(
          survivorSoul.gather_date,
          num(survivorSoul.gather_used_today),
          loserSoul.gather_date,
          num(loserSoul.gather_used_today),
        );
        await dbQuery(
          exec,
          `UPDATE ${quoteIdent('player_souls')}
              SET blue = ?, purple = ?, orange = ?, red = ?, soul_level = ?, soul_exp = ?,
                  skill_points = ?, gather_level = ?, gather_used_today = ?, gather_date = ?,
                  updated_at = ?
            WHERE id = ?`,
          [
            num(survivorSoul.blue) + num(loserSoul.blue),
            num(survivorSoul.purple) + num(loserSoul.purple),
            num(survivorSoul.orange) + num(loserSoul.orange),
            num(survivorSoul.red) + num(loserSoul.red),
            Math.max(num(survivorSoul.soul_level, 1), num(loserSoul.soul_level, 1)),
            Math.max(num(survivorSoul.soul_exp), num(loserSoul.soul_exp)),
            num(survivorSoul.skill_points) + num(loserSoul.skill_points),
            Math.max(num(survivorSoul.gather_level, 1), num(loserSoul.gather_level, 1)),
            mergedGather.count,
            mergedGather.date,
            Math.max(num(survivorSoul.updated_at), num(loserSoul.updated_at)),
            survivorSoul.id,
          ],
        );
        await dbQuery(exec, `DELETE FROM ${quoteIdent('player_souls')} WHERE id = ?`, [loserSoul.id]);
      }
    }
    if (hasColumn(schema, 'player_hero_talents', 'hero_id')) {
      const loserTalents = await dbQuery(
        exec,
        `SELECT * FROM ${quoteIdent('player_hero_talents')} WHERE player_id = ? AND hero_id = ?`,
        [playerId, loserId],
      );
      for (const loserTalent of loserTalents) {
        const survivorTalents = await dbQuery(
          exec,
          `SELECT * FROM ${quoteIdent('player_hero_talents')} WHERE player_id = ? AND hero_id = ?`,
          [playerId, survivorId],
        );
        const survivorTalent = survivorTalents[0];
        if (!survivorTalent) {
          await dbQuery(
            exec,
            `UPDATE ${quoteIdent('player_hero_talents')} SET hero_id = ? WHERE id = ?`,
            [survivorId, loserTalent.id],
          );
          continue;
        }
        const mergedAttempts = mergeDailyCounter(
          survivorTalent.attempts_date,
          num(survivorTalent.attempts_used),
          loserTalent.attempts_date,
          num(loserTalent.attempts_used),
        );
        await dbQuery(
          exec,
          `UPDATE ${quoteIdent('player_hero_talents')}
              SET rank = ?, attempts_used = ?, attempts_date = ?, updated_at = ?
            WHERE id = ?`,
          [
            Math.max(num(survivorTalent.rank), num(loserTalent.rank)),
            mergedAttempts.count,
            mergedAttempts.date,
            Math.max(num(survivorTalent.updated_at), num(loserTalent.updated_at)),
            survivorTalent.id,
          ],
        );
        await dbQuery(exec, `DELETE FROM ${quoteIdent('player_hero_talents')} WHERE id = ?`, [
          loserTalent.id,
        ]);
      }
    }
  }
  for (const pair of pairs) {
    await dbQuery(exec, `DELETE FROM ${quoteIdent('player_heroes')} WHERE id = ? AND player_id = ?`, [
      pair.loserId,
      pair.playerId,
    ]);
  }
}

async function canonicalizeFragments(exec: DbExecutor, schema: SchemaInfo): Promise<void> {
  if (!schema.has('player_fragments') || !hasColumn(schema, 'player_fragments', 'template_id')) return;
  const rows = await dbQuery(exec, `SELECT * FROM ${quoteIdent('player_fragments')}`);
  if (rows.length === 0) return;
  const groups = new Map<string, Row[]>();
  for (const row of rows) {
    const canonical = canonicalizeHeroTemplateId(String(row.template_id ?? ''));
    const key = `${String(row.player_id)}\u0000${canonical}`;
    const group = groups.get(key);
    if (group) group.push(row);
    else groups.set(key, [row]);
  }
  for (const group of groups.values()) {
    const canonical = canonicalizeHeroTemplateId(String(group[0]?.template_id ?? ''));
    if (group.length === 1) {
      const only = group[0]!;
      if (String(only.template_id) !== canonical) {
        await dbQuery(exec, `UPDATE ${quoteIdent('player_fragments')} SET template_id = ? WHERE id = ?`, [
          canonical,
          only.id,
        ]);
      }
      continue;
    }
    const sorted = [...group].sort((a, b) => {
      const aCanonical = String(a.template_id) === canonical;
      const bCanonical = String(b.template_id) === canonical;
      if (aCanonical !== bCanonical) return aCanonical ? -1 : 1;
      const updatedDiff = num(b.updated_at) - num(a.updated_at);
      if (updatedDiff !== 0) return updatedDiff;
      return compareStrings(String(a.id), String(b.id));
    });
    const survivor = sorted[0]!;
    const quantity = group.reduce((sum, row) => sum + num(row.quantity), 0);
    const updatedAt = Math.max(...group.map((row) => num(row.updated_at)));
    for (const loser of sorted.slice(1)) {
      await dbQuery(exec, `DELETE FROM ${quoteIdent('player_fragments')} WHERE id = ?`, [loser.id]);
    }
    await dbQuery(
      exec,
      `UPDATE ${quoteIdent('player_fragments')} SET template_id = ?, quantity = ?, updated_at = ? WHERE id = ?`,
      [canonical, quantity, updatedAt, survivor.id],
    );
  }
}

async function canonicalizeGeneralUpgrades(exec: DbExecutor, schema: SchemaInfo): Promise<void> {
  if (!schema.has('player_general_upgrades') || !hasColumn(schema, 'player_general_upgrades', 'general_id')) {
    return;
  }
  const rows = await dbQuery(exec, `SELECT * FROM ${quoteIdent('player_general_upgrades')}`);
  if (rows.length === 0) return;
  const groups = new Map<string, Row[]>();
  for (const row of rows) {
    const canonical = canonicalizeGeneralUpgradeId(String(row.general_id ?? ''));
    const key = `${String(row.player_id)}\u0000${canonical}`;
    const group = groups.get(key);
    if (group) group.push(row);
    else groups.set(key, [row]);
  }
  for (const group of groups.values()) {
    const canonical = canonicalizeGeneralUpgradeId(String(group[0]?.general_id ?? ''));
    if (group.length === 1) {
      const only = group[0]!;
      if (String(only.general_id) !== canonical) {
        await dbQuery(
          exec,
          `UPDATE ${quoteIdent('player_general_upgrades')} SET general_id = ? WHERE id = ?`,
          [canonical, only.id],
        );
      }
      continue;
    }
    const sorted = [...group].sort((a, b) => {
      const aCanonical = String(a.general_id) === canonical;
      const bCanonical = String(b.general_id) === canonical;
      if (aCanonical !== bCanonical) return aCanonical ? -1 : 1;
      const levelDiff = num(b.level, 1) - num(a.level, 1);
      if (levelDiff !== 0) return levelDiff;
      const expDiff = num(b.exp) - num(a.exp);
      if (expDiff !== 0) return expDiff;
      return compareStrings(String(a.id), String(b.id));
    });
    const survivor = sorted[0]!;
    const level = Math.max(...group.map((row) => num(row.level, 1)));
    const exp = Math.max(...group.map((row) => num(row.exp)));
    const updatedAt = Math.max(...group.map((row) => num(row.updated_at)));
    for (const loser of sorted.slice(1)) {
      await dbQuery(exec, `DELETE FROM ${quoteIdent('player_general_upgrades')} WHERE id = ?`, [
        loser.id,
      ]);
    }
    await dbQuery(
      exec,
      `UPDATE ${quoteIdent('player_general_upgrades')}
          SET general_id = ?, level = ?, exp = ?, updated_at = ?
        WHERE id = ?`,
      [canonical, level, exp, updatedAt, survivor.id],
    );
  }
}

async function canonicalizeCurrencies(exec: DbExecutor, schema: SchemaInfo): Promise<void> {
  if (!schema.has('wp7_player_currencies') || !hasColumn(schema, 'wp7_player_currencies', 'currency')) {
    return;
  }
  const rows = await dbQuery(exec, `SELECT * FROM ${quoteIdent('wp7_player_currencies')}`);
  if (rows.length === 0) return;
  const groups = new Map<string, string[]>();
  for (const row of rows) {
    const currency = String(row.currency ?? '');
    const canonical = canonicalizeHeroCurrencyId(currency);
    if (canonical === currency) continue;
    const key = `${String(row.player_id)}\u0000${canonical}`;
    const group = groups.get(key);
    if (group) group.push(currency);
    else groups.set(key, [currency]);
  }
  for (const [key, currencies] of groups) {
    const separator = key.indexOf('\u0000');
    const playerId = key.slice(0, separator);
    const canonical = key.slice(separator + 1);
    const rowsForPlayer = await dbQuery(
      exec,
      `SELECT currency, amount, updated_at FROM ${quoteIdent('wp7_player_currencies')} WHERE player_id = ?`,
      [playerId],
    );
    const canonicalRow = rowsForPlayer.find((row) => String(row.currency) === canonical);
    const legacyRows = rowsForPlayer.filter((row) => currencies.includes(String(row.currency)));
    if (legacyRows.length === 0) continue;
    const amount =
      num(canonicalRow?.amount) + legacyRows.reduce((sum, row) => sum + num(row.amount), 0);
    const updatedAt = Math.max(
      num(canonicalRow?.updated_at),
      ...legacyRows.map((row) => num(row.updated_at)),
    );
    for (const legacy of legacyRows) {
      await dbQuery(
        exec,
        `DELETE FROM ${quoteIdent('wp7_player_currencies')} WHERE player_id = ? AND currency = ?`,
        [playerId, legacy.currency],
      );
    }
    if (canonicalRow) {
      await dbQuery(
        exec,
        `UPDATE ${quoteIdent('wp7_player_currencies')} SET amount = ?, updated_at = ?
          WHERE player_id = ? AND currency = ?`,
        [amount, updatedAt, playerId, canonical],
      );
    } else {
      await dbQuery(
        exec,
        `INSERT INTO ${quoteIdent('wp7_player_currencies')} (player_id, currency, amount, updated_at)
         VALUES (?, ?, ?, ?)`,
        [playerId, canonical, amount, updatedAt],
      );
    }
  }
}

function buildStringTokens(pairs: readonly HeroMergePair[]): Array<readonly [string, string]> {
  const tokens = new Map<string, string>();
  for (const [from, to] of Object.entries(HERO_TEMPLATE_ID_REMAP)) tokens.set(from, to);
  for (const [from, to] of Object.entries(HERO_GID_REMAP)) {
    tokens.set(`general_${from}`, `general_${to}`);
  }
  for (const pair of pairs) tokens.set(pair.loserId, pair.survivorId);
  return [...tokens.entries()].sort((a, b) => b[0].length - a[0].length);
}

function mergeDailyCounter(
  aDateRaw: unknown,
  aCount: number,
  bDateRaw: unknown,
  bCount: number,
): { date: string | null; count: number } {
  const aDate =
    aDateRaw !== null && aDateRaw !== undefined && String(aDateRaw).length > 0
      ? String(aDateRaw)
      : null;
  const bDate =
    bDateRaw !== null && bDateRaw !== undefined && String(bDateRaw).length > 0
      ? String(bDateRaw)
      : null;
  if (aDate && bDate) {
    if (aDate === bDate) return { date: aDate, count: aCount + bCount };
    return aDate > bDate ? { date: aDate, count: aCount } : { date: bDate, count: bCount };
  }
  if (aDate) return { date: aDate, count: aCount };
  if (bDate) return { date: bDate, count: bCount };
  return { date: null, count: Math.max(aCount, bCount) };
}

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

interface CompiledTokenReplacer {
  regex: RegExp;
  map: Map<string, string>;
}

function compileTokenReplacer(
  tokens: ReadonlyArray<readonly [string, string]>,
): CompiledTokenReplacer | null {
  if (tokens.length === 0) return null;
  const map = new Map<string, string>();
  const parts: string[] = [];
  for (const [from, to] of tokens) {
    if (!from || from === to || map.has(from)) continue;
    map.set(from, to);
    parts.push(escapeRegExp(from));
  }
  if (parts.length === 0) return null;
  // 使用非标识符边界做单趟合并正则替换，避免前缀误伤（如 hero_gen_249 误改 hero_gen_2490）与链式二次替换。
  const regex = new RegExp(`(?<![A-Za-z0-9_-])(?:${parts.join('|')})(?![A-Za-z0-9_-])`, 'g');
  return { regex, map };
}

function replaceStringTokens(value: string, replacer: CompiledTokenReplacer | null): string {
  if (!replacer || value.length === 0) return value;
  const exact = replacer.map.get(value);
  if (exact !== undefined) return exact;
  return value.replace(replacer.regex, (matched) => replacer.map.get(matched) ?? matched);
}

function isGidHint(key: string): boolean {
  return /^(generalTemplateId|generalTemplateIds|generalGid|generalGidValue|general_id|gid|templateGid)$/i.test(
    key,
  );
}

function isGeneralUpgradeHint(key: string): boolean {
  return /^(generalId|upgradeGeneralId)$/i.test(key);
}

function rewriteJsonValue(
  value: unknown,
  hint: string,
  replacer: CompiledTokenReplacer | null,
  state: { changed: boolean },
): unknown {
  if (typeof value === 'string') {
    let next = replaceStringTokens(value, replacer);
    if (next === value && /currency/i.test(hint)) {
      const canonical = canonicalizeHeroCurrencyId(next);
      if (canonical !== next) next = canonical;
    }
    if (next === value && isGeneralUpgradeHint(hint) && (next.startsWith('general_') || /^\d+$/.test(next))) {
      const canonical = canonicalizeGeneralUpgradeId(next);
      if (canonical !== next) next = canonical;
    }
    if (next === value && /(template|hero).*id/i.test(hint)) {
      const canonical = canonicalizeHeroTemplateNumericId(next);
      if (canonical !== next) next = canonical;
    }
    if (next !== value) state.changed = true;
    return next;
  }
  if (typeof value === 'number') {
    if (isGidHint(hint) && Number.isInteger(value)) {
      const canonical = canonicalizeHeroGid(value);
      if (canonical !== value) state.changed = true;
      return canonical;
    }
    return value;
  }
  if (Array.isArray(value)) {
    const mapped = value.map((item) => rewriteJsonValue(item, hint, replacer, state));
    if (/^(hero_ids_json|heroIdsJson|dead_heroes_json|deadHeroesJson)$/i.test(hint)) {
      const seen = new Set<unknown>();
      const deduped: unknown[] = [];
      for (const item of mapped) {
        if (seen.has(item)) {
          state.changed = true;
          continue;
        }
        seen.add(item);
        deduped.push(item);
      }
      return deduped;
    }
    return mapped;
  }
  if (value && typeof value === 'object') {
    const src = value as Record<string, unknown>;
    const output: Record<string, unknown> = {};
    // 若为封神榜神格槽映射（slot -> heroId），先保留原本即指向 canonical/survivor 的槽位，避免合并后同一 heroId 占双槽。
    const isSlotEquips = /^(slot_equips_json|slotEquipsJson)$/i.test(hint);
    const seenHeroValues = new Set<string>();
    const entries = Object.entries(src);
    if (isSlotEquips) {
      for (const [key, child] of entries) {
        if (typeof child === 'string' && replaceStringTokens(child, replacer) === child) {
          seenHeroValues.add(child);
          output[key] = child;
        }
      }
    }
    for (const [key, child] of entries) {
      if (isSlotEquips && Object.prototype.hasOwnProperty.call(output, key)) continue;
      const nextKey = replaceStringTokens(key, replacer);
      if (nextKey !== key) state.changed = true;
      const rewrittenChild = rewriteJsonValue(child, nextKey, replacer, state);
      if (isSlotEquips && typeof rewrittenChild === 'string') {
        if (seenHeroValues.has(rewrittenChild)) {
          state.changed = true;
          continue;
        }
        seenHeroValues.add(rewrittenChild);
      }
      // 防止旧 key 映射后静默覆盖原对象中已存在的 canonical key。
      if (nextKey !== key && Object.prototype.hasOwnProperty.call(src, nextKey)) {
        continue;
      }
      if (!Object.prototype.hasOwnProperty.call(output, nextKey)) {
        output[nextKey] = rewrittenChild;
      }
    }
    return output;
  }
  return value;
}

function rewriteStringValue(
  value: string,
  hint: string,
  replacer: CompiledTokenReplacer | null,
): string {
  const trimmed = value.trimStart();
  if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
    try {
      const parsed: unknown = JSON.parse(value);
      const state = { changed: false };
      const rewritten = rewriteJsonValue(parsed, hint, replacer, state);
      return state.changed ? JSON.stringify(rewritten) : value;
    } catch {
      // Not JSON; fall back to token replacement for plain strings.
    }
  }
  return replaceStringTokens(value, replacer);
}

function isJsonLikeColumn(column: string): boolean {
  return /_(json|ids)$/i.test(column);
}

async function canonicalizeSealDevilMembers(exec: DbExecutor, schema: SchemaInfo): Promise<void> {
  if (!hasColumn(schema, 'p7_sealdevil_members', 'gen2_id')) return;
  const rows = await dbQuery(
    exec,
    `SELECT id, gen2_id FROM ${quoteIdent('p7_sealdevil_members')} WHERE gen2_id IS NOT NULL`,
  );
  for (const row of rows) {
    if (typeof row.gen2_id !== 'string' || row.gen2_id.length === 0) continue;
    const canonical = canonicalizeHeroTemplateId(row.gen2_id);
    if (canonical !== row.gen2_id) {
      await dbQuery(
        exec,
        `UPDATE ${quoteIdent('p7_sealdevil_members')} SET gen2_id = ? WHERE id = ?`,
        [canonical, row.id],
      );
    }
  }
}

async function canonicalizeWp9Claims(exec: DbExecutor, schema: SchemaInfo): Promise<void> {
  if (
    !hasColumn(schema, 'wp9_claims', 'claim_kind') ||
    !hasColumn(schema, 'wp9_claims', 'claim_key') ||
    !hasColumn(schema, 'wp9_claims', 'player_id')
  ) {
    return;
  }
  const rows = await dbQuery(
    exec,
    `SELECT id, player_id, claim_kind, claim_key FROM ${quoteIdent('wp9_claims')}
      WHERE claim_kind IN ('premium_chain', 'purple_gen_free')`,
  );
  for (const row of rows) {
    const rawKey = String(row.claim_key ?? '');
    if (!/^\d+$/.test(rawKey)) continue;
    const canonicalKey = String(canonicalizeHeroGid(Number(rawKey)));
    if (canonicalKey === rawKey) continue;
    const existing = await dbQuery(
      exec,
      `SELECT id FROM ${quoteIdent('wp9_claims')}
        WHERE player_id = ? AND claim_kind = ? AND claim_key = ? LIMIT 1`,
      [row.player_id, row.claim_kind, canonicalKey],
    );
    if (existing.length > 0) {
      await dbQuery(exec, `DELETE FROM ${quoteIdent('wp9_claims')} WHERE id = ?`, [row.id]);
    } else {
      await dbQuery(
        exec,
        `UPDATE ${quoteIdent('wp9_claims')} SET claim_key = ? WHERE id = ?`,
        [canonicalKey, row.id],
      );
    }
  }
}

async function rewritePersistedStructuredColumns(
  exec: DbExecutor,
  schema: SchemaInfo,
  pairs: readonly HeroMergePair[],
): Promise<void> {
  const replacer = compileTokenReplacer(buildStringTokens(pairs));
  if (!replacer) return;
  for (const [table, info] of schema) {
    if (table === '_js_data_migrations') continue;
    const candidateColumns = [...info.columns.entries()]
      .filter(([column, type]) => isTextType(type) && isJsonLikeColumn(column))
      .map(([column]) => column);
    if (candidateColumns.length === 0 || info.primaryKey.length === 0) continue;
    const selectCols = [...new Set([...info.primaryKey, ...candidateColumns])]
      .map((col) => quoteIdent(col))
      .join(', ');
    const rows = await dbQuery(exec, `SELECT ${selectCols} FROM ${quoteIdent(table)}`);
    if (rows.length === 0) continue;
    for (const row of rows) {
      const patch: Record<string, unknown> = {};
      for (const column of candidateColumns) {
        const value = row[column];
        if (typeof value !== 'string' || value.length === 0) continue;
        const next = rewriteStringValue(value, column, replacer);
        if (next !== value) patch[column] = next;
      }
      if (Object.keys(patch).length > 0) {
        await updateByPrimaryKey(exec, table, info.primaryKey, patch, row);
      }
    }
  }
}

function buildBackupStringTokens(
  idMap: ReadonlyMap<string, string>,
): Array<readonly [string, string]> {
  const tokens = new Map<string, string>();
  for (const [from, to] of Object.entries(HERO_TEMPLATE_ID_REMAP)) tokens.set(from, to);
  for (const [from, to] of Object.entries(HERO_GID_REMAP)) {
    tokens.set(`general_${from}`, `general_${to}`);
  }
  for (const [from, to] of idMap) tokens.set(from, to);
  return [...tokens.entries()].sort((a, b) => b[0].length - a[0].length);
}

function betterBackupHeroRow(a: Record<string, unknown>, b: Record<string, unknown>, canonical: string): number {
  const aCanonical = String(a.templateId) === canonical;
  const bCanonical = String(b.templateId) === canonical;
  if (aCanonical !== bCanonical) return aCanonical ? -1 : 1;
  const aMain = boolValue(a.isMainHero);
  const bMain = boolValue(b.isMainHero);
  if (aMain !== bMain) return aMain ? -1 : 1;
  for (const field of ['star', 'level', 'exp'] as const) {
    const diff = num(b[field]) - num(a[field]);
    if (diff !== 0) return diff;
  }
  const createdDiff = num(a.createdAt) - num(b.createdAt);
  if (createdDiff !== 0) return createdDiff;
  return compareStrings(String(a.id), String(b.id));
}

/**
 * 纯函数：将旧备份 JSON 内的武将行归一化后再交给导入校验 / 落库。
 * 处理旧模板 id、重复武将行合并、行 uuid 引用重映射、碎片/升级/货币/将魂等重复合并，
 * 以及所有 *Json 字段内的旧 id。可重复执行。
 */
export function canonicalizeBackupRows(rows: Record<string, Record<string, unknown>[]>): void {
  const idMap = new Map<string, string>();
  const heroes = Array.isArray(rows.heroes) ? rows.heroes : [];
  if (heroes.length > 0) {
    const groups = new Map<string, Array<{ row: Record<string, unknown>; index: number }>>();
    for (const [index, row] of heroes.entries()) {
      const canonical = canonicalizeHeroTemplateId(String(row.templateId ?? ''));
      const key = `${String(row.playerId ?? '')}\u0000${canonical}`;
      const group = groups.get(key);
      if (group) group.push({ row, index });
      else groups.set(key, [{ row, index }]);
    }
    const loserIds = new Set<string>();
    for (const group of groups.values()) {
      const canonical = canonicalizeHeroTemplateId(String(group[0]?.row.templateId ?? ''));
      if (group.length === 1) {
        const only = group[0]!;
        only.row.templateId = canonical;
        continue;
      }
      const sorted = [...group].sort((a, b) => betterBackupHeroRow(a.row, b.row, canonical));
      const survivorEntry = sorted[0]!;
      const survivor = survivorEntry.row;
      const allRows = group.map((entry) => entry.row);
      survivor.templateId = canonical;
      if ('level' in survivor) survivor.level = Math.max(...allRows.map((row) => num(row.level, 1)));
      if ('star' in survivor) survivor.star = Math.max(...allRows.map((row) => num(row.star, 1)));
      if ('exp' in survivor) survivor.exp = Math.max(...allRows.map((row) => num(row.exp)));
      if ('isMainHero' in survivor) survivor.isMainHero = allRows.some((row) => boolValue(row.isMainHero));
      if ('equipmentJson' in survivor) {
        survivor.equipmentJson =
          sorted
            .map((entry) => String(entry.row.equipmentJson ?? '{}'))
            .find((value) => value !== '' && value !== '{}') ?? String(survivor.equipmentJson ?? '{}');
      }
      if ('amuletId' in survivor) {
        survivor.amuletId =
          sorted
            .map((entry) => entry.row.amuletId)
            .find((value) => value !== null && value !== undefined && value !== '') ?? null;
      }
      if ('createdAt' in survivor) survivor.createdAt = Math.min(...allRows.map((row) => num(row.createdAt)));
      if ('updatedAt' in survivor) survivor.updatedAt = Math.max(...allRows.map((row) => num(row.updatedAt)));
      for (const loser of sorted.slice(1)) {
        if (typeof loser.row.id === 'string' && typeof survivor.id === 'string') {
          idMap.set(loser.row.id, survivor.id);
          loserIds.add(loser.row.id);
        }
      }
    }
    rows.heroes = heroes.filter((hero) => !loserIds.has(String(hero.id ?? '')));
  }

  const replacer = compileTokenReplacer(buildBackupStringTokens(idMap));
  const rewriteJsonFields = (row: Record<string, unknown>): void => {
    for (const [key, value] of Object.entries(row)) {
      if (typeof value !== 'string' || !/Json$/.test(key)) continue;
      const next = rewriteStringValue(value, key, replacer);
      if (next !== value) row[key] = next;
    }
  };
  for (const row of rows.heroes ?? []) rewriteJsonFields(row);
  const preferredFormationSetRows = new Set<Record<string, unknown>>();
  for (const row of rows.formationSetHeroes ?? []) {
    if (typeof row.heroId === 'string' && !idMap.has(row.heroId)) preferredFormationSetRows.add(row);
  }
  const preferredEquipRows = new Set<Record<string, unknown>>();
  for (const tableKey of [
    'wp10Equipment',
    'wp10Amulets',
    'wp10Artifacts',
    'wp10Runes',
    'equipment',
    'amulets',
    'p7Artifacts',
    'p7Gems',
    'p7Runes',
  ] as const) {
    for (const row of rows[tableKey] ?? []) {
      if (typeof row.equippedHeroId === 'string' && !idMap.has(row.equippedHeroId)) {
        preferredEquipRows.add(row);
      }
    }
  }
  const preferredSoulRows = new Set<Record<string, unknown>>();
  for (const row of rows.wp9Souls ?? []) {
    if (typeof row.heroId === 'string' && !idMap.has(row.heroId)) preferredSoulRows.add(row);
  }
  const preferredTalentRows = new Set<Record<string, unknown>>();
  for (const row of rows.wp9HeroTalents ?? []) {
    if (typeof row.heroId === 'string' && !idMap.has(row.heroId)) preferredTalentRows.add(row);
  }
  const preferredGemSuitRows = new Set<Record<string, unknown>>();
  for (const row of rows.p7HeroGemSuits ?? []) {
    if (typeof row.heroId === 'string' && !idMap.has(row.heroId)) preferredGemSuitRows.add(row);
  }
  for (const [tableKey, list] of Object.entries(rows)) {
    if (!Array.isArray(list)) continue;
    if (tableKey === 'heroes') continue;
    for (const row of list) {
      if (!row || typeof row !== 'object') continue;
      if (typeof row.heroId === 'string' && idMap.has(row.heroId)) row.heroId = idMap.get(row.heroId);
      if (typeof row.equippedHeroId === 'string' && idMap.has(row.equippedHeroId)) {
        row.equippedHeroId = idMap.get(row.equippedHeroId);
      }
      if (typeof row.gen2Id === 'string' && row.gen2Id.length > 0) {
        row.gen2Id = canonicalizeHeroTemplateId(row.gen2Id);
      }
      if (tableKey === 'fragments' && typeof row.templateId === 'string') {
        row.templateId = canonicalizeHeroTemplateId(row.templateId);
      }
      if (tableKey === 'playerGeneralUpgrades' && typeof row.generalId === 'string') {
        row.generalId = canonicalizeGeneralUpgradeId(row.generalId);
      }
      if (tableKey === 'wp7PlayerCurrencies' && typeof row.currency === 'string') {
        row.currency = canonicalizeHeroCurrencyId(row.currency);
      }
      if (
        tableKey === 'wp9Claims' &&
        (row.claimKind === 'premium_chain' || row.claimKind === 'purple_gen_free') &&
        typeof row.claimKey === 'string' &&
        /^\d+$/.test(row.claimKey)
      ) {
        row.claimKey = String(canonicalizeHeroGid(Number(row.claimKey)));
      }
      rewriteJsonFields(row);
    }
  }

  if (Array.isArray(rows.formations)) {
    const slots = ['slot0', 'slot1', 'slot2', 'slot3', 'slot4', 'slot5', 'slot6', 'slot7', 'slot8'];
    for (const row of rows.formations) {
      const original = slots.map((field) => row[field]);
      const mapped = original.map((value) =>
        typeof value === 'string' ? (idMap.get(value) ?? value) : null,
      );
      // Prefer a slot that already holds the surviving hero row (original === mapped).
      const canonicalOccupied = new Set<string>();
      for (let index = 0; index < slots.length; index += 1) {
        const mappedValue = mapped[index];
        if (mappedValue !== null && mappedValue !== undefined && original[index] === mappedValue) {
          canonicalOccupied.add(mappedValue);
        }
      }
      const seen = new Set<string>();
      for (let index = 0; index < slots.length; index += 1) {
        const mappedValue = mapped[index];
        if (mappedValue === null || mappedValue === undefined) {
          if (original[index] !== null && original[index] !== undefined) row[slots[index]!] = null;
          continue;
        }
        if (original[index] === mappedValue) {
          if (seen.has(mappedValue)) row[slots[index]!] = null;
          else {
            seen.add(mappedValue);
            row[slots[index]!] = mappedValue;
          }
          continue;
        }
        if (canonicalOccupied.has(mappedValue)) {
          row[slots[index]!] = null;
          continue;
        }
        if (seen.has(mappedValue)) {
          row[slots[index]!] = null;
        } else {
          seen.add(mappedValue);
          row[slots[index]!] = mappedValue;
        }
      }
    }
  }
  if (Array.isArray(rows.formationSetHeroes)) {
    const seenHero = new Set<string>();
    const seenSlot = new Set<string>();
    const orderedRows = [...rows.formationSetHeroes].sort(
      (a, b) => Number(preferredFormationSetRows.has(b)) - Number(preferredFormationSetRows.has(a)),
    );
    rows.formationSetHeroes = orderedRows.filter((row) => {
      if (typeof row.heroId === 'string' && idMap.has(row.heroId)) row.heroId = idMap.get(row.heroId);
      const heroKey = `${String(row.setId ?? '')}\u0000${String(row.heroId ?? '')}`;
      const slotKey = `${String(row.setId ?? '')}\u0000${String(row.slot ?? '')}`;
      if (seenHero.has(heroKey) || seenSlot.has(slotKey)) return false;
      seenHero.add(heroKey);
      seenSlot.add(slotKey);
      return true;
    });
  }
  if (Array.isArray(rows.fragments)) {
    const byTemplate = new Map<string, Record<string, unknown>>();
    for (const row of rows.fragments) {
      const key = `${String(row.playerId ?? '')}\u0000${String(row.templateId ?? '')}`;
      const existing = byTemplate.get(key);
      if (!existing) {
        byTemplate.set(key, row);
      } else {
        existing.quantity = num(existing.quantity) + num(row.quantity);
        existing.updatedAt = Math.max(num(existing.updatedAt), num(row.updatedAt));
      }
    }
    rows.fragments = [...byTemplate.values()];
  }
  if (Array.isArray(rows.playerGeneralUpgrades)) {
    const byGeneral = new Map<string, Record<string, unknown>>();
    for (const row of rows.playerGeneralUpgrades) {
      const key = `${String(row.playerId ?? '')}\u0000${String(row.generalId ?? '')}`;
      const existing = byGeneral.get(key);
      if (!existing) {
        byGeneral.set(key, row);
      } else {
        existing.level = Math.max(num(existing.level, 1), num(row.level, 1));
        existing.exp = Math.max(num(existing.exp), num(row.exp));
        existing.updatedAt = Math.max(num(existing.updatedAt), num(row.updatedAt));
      }
    }
    rows.playerGeneralUpgrades = [...byGeneral.values()];
  }
  if (Array.isArray(rows.wp7PlayerCurrencies)) {
    const byCurrency = new Map<string, Record<string, unknown>>();
    for (const row of rows.wp7PlayerCurrencies) {
      const key = `${String(row.playerId ?? '')}\u0000${String(row.currency ?? '')}`;
      const existing = byCurrency.get(key);
      if (!existing) {
        byCurrency.set(key, row);
      } else {
        existing.amount = num(existing.amount) + num(row.amount);
        existing.updatedAt = Math.max(num(existing.updatedAt), num(row.updatedAt));
      }
    }
    rows.wp7PlayerCurrencies = [...byCurrency.values()];
  }
  if (Array.isArray(rows.wp9Souls)) {
    const byHero = new Map<string, Record<string, unknown>>();
    const orderedSouls = [...rows.wp9Souls].sort(
      (a, b) => Number(preferredSoulRows.has(b)) - Number(preferredSoulRows.has(a)),
    );
    for (const row of orderedSouls) {
      const key = `${String(row.playerId ?? '')}\u0000${String(row.heroId ?? '')}`;
      const existing = byHero.get(key);
      if (!existing) {
        byHero.set(key, row);
        continue;
      }
      existing.blue = num(existing.blue) + num(row.blue);
      existing.purple = num(existing.purple) + num(row.purple);
      existing.orange = num(existing.orange) + num(row.orange);
      existing.red = num(existing.red) + num(row.red);
      existing.soulLevel = Math.max(num(existing.soulLevel, 1), num(row.soulLevel, 1));
      existing.soulExp = Math.max(num(existing.soulExp), num(row.soulExp));
      existing.skillPoints = num(existing.skillPoints) + num(row.skillPoints);
      existing.gatherLevel = Math.max(num(existing.gatherLevel, 1), num(row.gatherLevel, 1));
      const mergedGather = mergeDailyCounter(
        existing.gatherDate,
        num(existing.gatherUsedToday),
        row.gatherDate,
        num(row.gatherUsedToday),
      );
      existing.gatherDate = mergedGather.date;
      existing.gatherUsedToday = mergedGather.count;
      existing.updatedAt = Math.max(num(existing.updatedAt), num(row.updatedAt));
    }
    rows.wp9Souls = [...byHero.values()];
  }
  if (Array.isArray(rows.wp9HeroTalents)) {
    const byHero = new Map<string, Record<string, unknown>>();
    const orderedTalents = [...rows.wp9HeroTalents].sort(
      (a, b) => Number(preferredTalentRows.has(b)) - Number(preferredTalentRows.has(a)),
    );
    for (const row of orderedTalents) {
      const key = `${String(row.playerId ?? '')}\u0000${String(row.heroId ?? '')}`;
      const existing = byHero.get(key);
      if (!existing) {
        byHero.set(key, row);
        continue;
      }
      existing.rank = Math.max(num(existing.rank), num(row.rank));
      const mergedAttempts = mergeDailyCounter(
        existing.attemptsDate,
        num(existing.attemptsUsed),
        row.attemptsDate,
        num(row.attemptsUsed),
      );
      existing.attemptsDate = mergedAttempts.date;
      existing.attemptsUsed = mergedAttempts.count;
      existing.updatedAt = Math.max(num(existing.updatedAt), num(row.updatedAt));
    }
    rows.wp9HeroTalents = [...byHero.values()];
  }
  if (Array.isArray(rows.wp9Claims)) {
    const seen = new Set<string>();
    rows.wp9Claims = rows.wp9Claims.filter((row) => {
      const key = `${String(row.playerId ?? '')}\u0000${String(row.claimKind ?? '')}\u0000${String(row.claimKey ?? '')}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  }
  if (Array.isArray(rows.p7HeroGemSuits)) {
    const byHero = new Map<string, Record<string, unknown>>();
    const orderedGemSuits = [...rows.p7HeroGemSuits].sort(
      (a, b) => Number(preferredGemSuitRows.has(b)) - Number(preferredGemSuitRows.has(a)),
    );
    for (const row of orderedGemSuits) {
      const key = `${String(row.playerId ?? '')}\u0000${String(row.heroId ?? '')}`;
      const existing = byHero.get(key);
      if (!existing) {
        byHero.set(key, row);
      } else if (String(existing.activeSuitId ?? '') === '' && String(row.activeSuitId ?? '') !== '') {
        existing.activeSuitId = row.activeSuitId;
        existing.updatedAt = Math.max(num(existing.updatedAt), num(row.updatedAt));
      }
    }
    for (const row of byHero.values()) {
      if (typeof row.playerId === 'string' && typeof row.heroId === 'string') {
        row.id = `${row.playerId}:${row.heroId}`;
      }
    }
    rows.p7HeroGemSuits = [...byHero.values()];
  }
  // 备份侧穿戴冲突治理：单件表限 1 件，分槽表按槽去重并同步清空槽位列。
  for (const singleKey of ['wp10Amulets', 'wp10Artifacts', 'amulets', 'p7Artifacts'] as const) {
    const list = rows[singleKey];
    if (!Array.isArray(list)) continue;
    const seenHeroes = new Set<string>();
    const ordered = [...list].sort(
      (a, b) => Number(preferredEquipRows.has(b)) - Number(preferredEquipRows.has(a)),
    );
    for (const row of ordered) {
      if (typeof row.equippedHeroId !== 'string') continue;
      const heroKey = `${String(row.playerId ?? '')}\u0000${row.equippedHeroId}`;
      if (seenHeroes.has(heroKey)) row.equippedHeroId = null;
      else seenHeroes.add(heroKey);
    }
  }
  const backupSlotted: ReadonlyArray<{ key: string; slotField: string; clearSlot: boolean }> = [
    { key: 'wp10Equipment', slotField: 'slot', clearSlot: false },
    { key: 'equipment', slotField: 'itemId', clearSlot: false },
    { key: 'p7Gems', slotField: 'socketIndex', clearSlot: true },
    { key: 'p7Runes', slotField: 'slotIndex', clearSlot: true },
    { key: 'wp10Runes', slotField: 'slotIndex', clearSlot: true },
  ];
  for (const { key, slotField, clearSlot } of backupSlotted) {
    const list = rows[key];
    if (!Array.isArray(list)) continue;
    const usedSlots = new Set<string>();
    const ordered = [...list].sort(
      (a, b) => Number(preferredEquipRows.has(b)) - Number(preferredEquipRows.has(a)),
    );
    for (const row of ordered) {
      if (typeof row.equippedHeroId !== 'string') continue;
      const slotVal = row[slotField];
      const slotToken = slotVal === null || slotVal === undefined ? '__NULL__' : String(slotVal);
      const slotKey = `${String(row.playerId ?? '')}\u0000${row.equippedHeroId}\u0000${slotToken}`;
      if (usedSlots.has(slotKey)) {
        row.equippedHeroId = null;
        if (clearSlot) row[slotField] = null;
      } else {
        usedSlots.add(slotKey);
      }
    }
  }
}

const HERO_DEDUPE_MIGRATION_KEY = 'stage5_hero_dedupe_v1';
const LEGACY_HERO_TEMPLATE_IDS = Object.keys(HERO_TEMPLATE_ID_REMAP);

async function ensureMigrationMarkerTable(exec: DbExecutor, dialect: DbDialect): Promise<void> {
  const tsType = dialect === 'postgres' ? 'BIGINT' : 'INTEGER';
  await dbQuery(
    exec,
    `CREATE TABLE IF NOT EXISTS ${quoteIdent('_js_data_migrations')} (
      key TEXT PRIMARY KEY,
      applied_at ${tsType} NOT NULL
    )`,
  );
}

async function hasLegacyHeroOrFragmentRows(exec: DbExecutor, schema: SchemaInfo): Promise<boolean> {
  if (LEGACY_HERO_TEMPLATE_IDS.length === 0) return false;
  const placeholders = LEGACY_HERO_TEMPLATE_IDS.map(() => '?').join(', ');
  for (const table of ['player_heroes', 'player_fragments'] as const) {
    if (!hasColumn(schema, table, 'template_id')) continue;
    const found = await dbQuery(
      exec,
      `SELECT 1 AS hit FROM ${quoteIdent(table)} WHERE template_id IN (${placeholders}) LIMIT 1`,
      LEGACY_HERO_TEMPLATE_IDS,
    );
    if (found.length > 0) return true;
  }
  return false;
}

/**
 * 幂等地归一化存量存档中的旧武将模板 id 与重复武将行。
 * 在 `migrateDatabase` 完成建表 / 版本迁移后调用；启用 `skipIfCompleted` 时，若已完成标记存在且
 * 抽检未发现遗留旧模板行，将 O(1) 跳过 64 张 *_json 表的全量扫描，避免服务重启慢启动或 OOM。
 */
export async function canonicalizePersistedHeroSaves(
  handle: DatabaseHandle,
  options: { skipIfCompleted?: boolean } = {},
): Promise<void> {
  await handle.withTransaction(async (tx) => {
    await ensureMigrationMarkerTable(tx, handle.dialect);
    const schema = await loadSchema(tx, handle.dialect);
    if (options.skipIfCompleted) {
      const done = await dbQuery(
        tx,
        `SELECT key FROM ${quoteIdent('_js_data_migrations')} WHERE key = ? LIMIT 1`,
        [HERO_DEDUPE_MIGRATION_KEY],
      );
      if (done.length > 0 && !(await hasLegacyHeroOrFragmentRows(tx, schema))) {
        return;
      }
    }
    const pairs = await canonicalizePlayerHeroes(tx, schema, handle.dialect);
    await transferHeroReferences(tx, schema, pairs);
    await canonicalizeFragments(tx, schema);
    await canonicalizeGeneralUpgrades(tx, schema);
    await canonicalizeCurrencies(tx, schema);
    await canonicalizeSealDevilMembers(tx, schema);
    await canonicalizeWp9Claims(tx, schema);
    await rewritePersistedStructuredColumns(tx, schema, pairs);
    await dbQuery(
      tx,
      `INSERT INTO ${quoteIdent('_js_data_migrations')} (key, applied_at)
        VALUES (?, ?)
        ON CONFLICT (key) DO UPDATE SET applied_at = EXCLUDED.applied_at`,
      [HERO_DEDUPE_MIGRATION_KEY, Date.now()],
    );
  });
}
