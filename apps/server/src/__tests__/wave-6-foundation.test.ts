/**
 * Wave 6 数据库底座门禁（6A / 6B / 6C 共享）：
 * 1. 空 SQLite 库仅通过 migrateDatabase 即可创建全部 21 张 Wave 6 新表；
 * 2. SQLite 与 PostgreSQL 两套 _journal.json 已按冻结槽位登记三条迁移，SQL 含语句断点，when 严格递增；
 * 3. 四个 ensure*Schema 幂等建表模块建出的表与迁移列集合逐列一致。
 */
import fs from 'node:fs/promises';
import path from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import { sql } from 'drizzle-orm';
import { createDatabase, migrateDatabase, type DatabaseHandle } from '../db/client.js';
import { ensureWave6aGrowthSchema } from '../db/wave6a-growth.schema.js';
import { ensureWave6bPveSchema } from '../db/wave6b-pve.schema.js';
import { ensureWave6bMazeSchema } from '../db/wave6b-maze.schema.js';
import { ensureWave6cGuildCitySchema } from '../db/wave6c-guild-city.schema.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SERVER_DIR = path.resolve(HERE, '../..');

const WAVE6_TABLES = [
  // 6A
  'player_campaign_auto',
  'player_practice_exchange_daily',
  'player_divinity_mine',
  'player_shengjie_lottery_state',
  // 6B
  'player_anecdote_progress',
  'player_anecdote_auto',
  'anecdote_server_records',
  'player_heaven_progress',
  'player_maze_stamina',
  'player_maze_runs',
  // 6C
  'player_building_monsters',
  'player_friend_monster_assists',
  'guild_boss_state',
  'guild_boss_damage',
  'guild_boss_records',
  'guild_boss_claims',
  'guild_tree_state',
  'guild_tree_participants',
  'guild_lottery_draws',
  'guild_notices',
] as const;

// 历史迁移保留表：已无服务读写，当前 ensure*Schema 不再建表，但既有迁移文件不可删改。
// ref: audit/bugs/2026-12-30-special-feat-backlog-v2-parity-closure-independent-audit.md P2-12
const WAVE6_LEGACY_MIGRATION_TABLES = ['player_premium_quests'] as const;

// ref: apps/server/drizzle/0030_parity_f05_rescue.sql、0031_wave_f06_nation_subsystems.sql、0032_parity_f12_quiz_bonus.sql / drizzle-pg/0028_parity_f05_rescue.sql、0029_wave_f06_nation_subsystems.sql、0030_parity_f12_quiz_bonus.sql
const SQLITE_TAGS = ['0027_wave_6a_growth', '0028_wave_6b_pve', '0029_wave_6c_guild_city', '0030_parity_f05_rescue', '0031_wave_f06_nation_subsystems', '0032_parity_f12_quiz_bonus'];
const PG_TAGS = ['0025_wave_6a_growth', '0026_wave_6b_pve', '0027_wave_6c_guild_city', '0028_parity_f05_rescue', '0029_wave_f06_nation_subsystems', '0030_parity_f12_quiz_bonus'];

const tempDirs: string[] = [];

afterEach(async () => {
  for (const dir of tempDirs.splice(0)) {
    // Windows 下 libsql 关闭后句柄释放略有延迟，清理失败不阻塞用例结论
    await fs.rm(dir, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 }).catch(() => undefined);
  }
});

async function freshSqlite(prefix: string): Promise<DatabaseHandle> {
  const dir = await fs.mkdtemp(path.join(tmpdir(), prefix));
  tempDirs.push(dir);
  return createDatabase({ dialect: 'sqlite', url: `file:${path.join(dir, 'fresh.db')}` });
}

async function tableNames(handle: DatabaseHandle): Promise<Set<string>> {
  const rows = (await handle.db.all(
    sql`SELECT name FROM sqlite_master WHERE type = 'table'`,
  )) as Array<{ name: string }>;
  return new Set(rows.map((r) => r.name));
}

async function columnSignature(handle: DatabaseHandle, table: string): Promise<string[]> {
  const rows = (await handle.db.all(sql.raw(`PRAGMA table_info(${table})`))) as Array<{
    name: string;
    type: string;
    notnull: number;
    dflt_value: unknown;
    pk: number;
  }>;
  return rows
    .map(
      (r) =>
        `${r.name}:${String(r.type).toLowerCase()}:${r.notnull}:${r.pk}:${
          r.dflt_value === null || r.dflt_value === undefined ? '' : String(r.dflt_value)
        }`,
    )
    .sort();
}

interface JournalEntry {
  idx: number;
  version: string;
  when: number;
  tag: string;
  breakpoints: boolean;
}

describe('Wave 6 数据库底座', () => {
  it('空 SQLite 库仅通过 migrateDatabase 即可创建 20 张现行表与 1 张历史迁移表，且两套迁移清单登记正确', async () => {
    const handle = await freshSqlite('js-w6-mig-');
    try {
      await migrateDatabase(handle);
      const names = await tableNames(handle);
      for (const expected of WAVE6_TABLES) {
        expect(names.has(expected), `缺少迁移表 ${expected}`).toBe(true);
      }
      // ref: apps/server/drizzle/0029_wave_6c_guild_city.sql / drizzle-pg/0027_wave_6c_guild_city.sql 仍保留历史表
      for (const legacy of WAVE6_LEGACY_MIGRATION_TABLES) {
        expect(names.has(legacy), `迁移不应删除历史表 ${legacy}`).toBe(true);
      }
    } finally {
      await handle.close();
    }

    const sqliteJournal = JSON.parse(
      await fs.readFile(path.join(SERVER_DIR, 'drizzle/meta/_journal.json'), 'utf8'),
    ) as { entries: JournalEntry[] };
    const pgJournal = JSON.parse(
      await fs.readFile(path.join(SERVER_DIR, 'drizzle-pg/meta/_journal.json'), 'utf8'),
    ) as { entries: JournalEntry[] };

    // when 严格递增（迁移器据此判断是否执行）
    for (const journal of [sqliteJournal, pgJournal]) {
      for (let i = 1; i < journal.entries.length; i += 1) {
        const prev = journal.entries[i - 1]!;
        const cur = journal.entries[i]!;
        expect(cur.when).toBeGreaterThan(prev.when);
        expect(cur.idx).toBe(prev.idx + 1);
      }
    }

    const sqliteTail = sqliteJournal.entries.slice(-SQLITE_TAGS.length);
    const pgTail = pgJournal.entries.slice(-PG_TAGS.length);
    expect(sqliteTail.map((e) => e.tag)).toEqual(SQLITE_TAGS);
    expect(pgTail.map((e) => e.tag)).toEqual(PG_TAGS);
    for (const entry of [...sqliteTail, ...pgTail]) {
      expect(entry.breakpoints).toBe(true);
    }

    for (const tag of SQLITE_TAGS) {
      const body = await fs.readFile(path.join(SERVER_DIR, 'drizzle', `${tag}.sql`), 'utf8');
      expect(body, `SQLite ${tag} 缺少语句断点`).toContain('--> statement-breakpoint');
    }
    for (const tag of PG_TAGS) {
      const body = await fs.readFile(path.join(SERVER_DIR, 'drizzle-pg', `${tag}.sql`), 'utf8');
      expect(body, `PG ${tag} 缺少语句断点`).toContain('--> statement-breakpoint');
    }
  });

  it('四个 ensure*Schema 幂等建表，现行表列集合与迁移 SQL 逐列一致且不再创建历史表', async () => {
    const migrated = await freshSqlite('js-w6-parity-mig-');
    const ensured = await freshSqlite('js-w6-parity-ensure-');
    try {
      await migrateDatabase(migrated);

      // 同一 handle 重复调用幂等（不抛错、表结构不变）
      for (const ensure of [
        ensureWave6aGrowthSchema,
        ensureWave6bPveSchema,
        ensureWave6bMazeSchema,
        ensureWave6cGuildCitySchema,
      ]) {
        await ensure(ensured);
        await ensure(ensured);
      }

      const ensuredNames = await tableNames(ensured);
      for (const table of WAVE6_TABLES) {
        expect(ensuredNames.has(table), `ensure 未创建表 ${table}`).toBe(true);
        expect(
          await columnSignature(ensured, table),
          `表 ${table} 的 ensure DDL 与迁移 SQL 列不一致`,
        ).toEqual(await columnSignature(migrated, table));
      }
      // ref: audit/bugs/2026-12-30-special-feat-backlog-v2-parity-closure-independent-audit.md P2-12（无服务读写的残留 DDL 从当前 schema 移除）
      for (const legacy of WAVE6_LEGACY_MIGRATION_TABLES) {
        expect(ensuredNames.has(legacy), `ensure 不应再创建历史表 ${legacy}`).toBe(false);
      }
    } finally {
      await migrated.close();
      await ensured.close();
    }
  });
});
