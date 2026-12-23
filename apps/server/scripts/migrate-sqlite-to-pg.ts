/**
 * 将本地 SQLite (`apps/server/data/jiangshen.db`) 数据无损迁移到 PostgreSQL。
 *
 * 用法：
 *   pnpm --filter @js/server exec tsx scripts/migrate-sqlite-to-pg.ts \
 *     --sqlite data/jiangshen.db \
 *     --pg postgresql://jsnext:jsnext_p6_dev_only@127.0.0.1:55432/jsnext \
 *     --truncate
 */
import path from 'node:path';
import { createClient } from '@libsql/client';
import { Client as PgClient } from 'pg';
import { createDatabase, migrateDatabase } from '../src/db/client.js';
import { ensureP7Schema } from '../src/db/p7-artifact-gem.schema.js';
import { ensureP7PveTowersTables } from '../src/db/p7-pve-towers.schema.js';
import { ensureP9Wp11PveTables } from '../src/db/p9-wp11-pve.schema.js';

interface PgColumnMeta {
  column_name: string;
  data_type: string;
  udt_name: string;
  is_nullable: string;
  column_default: string | null;
}

function parseArgs(argv: string[]) {
  let sqlitePath = path.resolve(process.cwd(), 'data/jiangshen.db');
  let pgUrl = process.env.DATABASE_URL || 'postgresql://jsnext:jsnext_p6_dev_only@127.0.0.1:55432/jsnext';
  let truncate = false;

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--sqlite' && argv[i + 1]) {
      sqlitePath = path.resolve(process.cwd(), argv[i + 1]!);
      i += 1;
    } else if (arg === '--pg' && argv[i + 1]) {
      pgUrl = argv[i + 1]!;
      i += 1;
    } else if (arg === '--truncate') {
      truncate = true;
    }
  }
  return { sqlitePath, pgUrl, truncate };
}

function quoteIdent(name: string): string {
  return `"${name.replace(/"/g, '""')}"`;
}

function convertValue(value: unknown, meta: PgColumnMeta): unknown {
  if (value === null || value === undefined) return null;

  const dt = meta.data_type.toLowerCase();
  if (dt === 'boolean') {
    if (typeof value === 'boolean') return value;
    if (typeof value === 'number' || typeof value === 'bigint') return Number(value) !== 0;
    if (typeof value === 'string') {
      const lower = value.trim().toLowerCase();
      if (lower === '1' || lower === 'true' || lower === 't') return true;
      if (lower === '0' || lower === 'false' || lower === 'f') return false;
    }
    return Boolean(value);
  }

  if (dt === 'json' || dt === 'jsonb') {
    if (typeof value === 'string') {
      // 校验合法 JSON；若 SQLite 里存了合法 JSON 文本则直接透传
      JSON.parse(value);
      return value;
    }
    return JSON.stringify(value);
  }

  if (dt === 'integer' || dt === 'smallint' || dt === 'bigint') {
    if (typeof value === 'bigint') return value.toString();
    if (typeof value === 'boolean') return value ? 1 : 0;
    return value;
  }

  if (dt === 'bytea') {
    if (value instanceof Uint8Array) return Buffer.from(value);
    return value;
  }

  if (typeof value === 'bigint') return value.toString();
  return value;
}

async function main() {
  const { sqlitePath, pgUrl, truncate } = parseArgs(process.argv.slice(2));
  console.log(`[migrate] SQLite 源库: ${sqlitePath}`);
  console.log(`[migrate] PostgreSQL 目标库: ${pgUrl.replace(/:[^:@/]+@/, ':***@')}`);
  console.log(`[migrate] 覆盖模式 (--truncate): ${truncate}`);

  // 1. 先运行 drizzle-pg 迁移与运行时懒建表 DDL，确保 PG 表结构处于最新完整状态
  const drizzleDb = await createDatabase({ dialect: 'postgres', url: pgUrl });
  try {
    await migrateDatabase(drizzleDb);
    await ensureP7Schema(drizzleDb);
    await ensureP7PveTowersTables(drizzleDb);
    await ensureP9Wp11PveTables(drizzleDb);
    for (const ddl of [
      `CREATE TABLE IF NOT EXISTS p7_player_profile (
        player_id TEXT PRIMARY KEY,
        hero_gender TEXT NOT NULL DEFAULT 'MALE',
        updated_at BIGINT NOT NULL
      )`,
      `CREATE TABLE IF NOT EXISTS p7_explore_daily (
        player_id TEXT NOT NULL,
        date_key TEXT NOT NULL,
        used_count BIGINT NOT NULL DEFAULT 0,
        updated_at BIGINT NOT NULL,
        PRIMARY KEY (player_id, date_key)
      )`,
      `CREATE TABLE IF NOT EXISTS p7_quiz_daily_answers (
        player_id TEXT NOT NULL,
        date_key TEXT NOT NULL,
        question_id TEXT NOT NULL,
        answered_at BIGINT NOT NULL,
        PRIMARY KEY (player_id, date_key, question_id)
      )`,
      `CREATE TABLE IF NOT EXISTS p7_scenario_progress (
        player_id TEXT NOT NULL,
        scenario_id TEXT NOT NULL,
        stage_id TEXT NOT NULL,
        trigger TEXT NOT NULL,
        skipped INTEGER NOT NULL DEFAULT 0,
        read_at BIGINT NOT NULL,
        PRIMARY KEY (player_id, scenario_id)
      )`,
    ]) {
      await drizzleDb.client.execute({ sql: ddl, args: [] });
    }
  } finally {
    await drizzleDb.close();
  }
  console.log('[migrate] PostgreSQL drizzle-pg 与 P7 扩展表初始化完成');

  // 2. 建立源 SQLite 与目标 PG 原生连接
  const sqliteUrl = `file:${sqlitePath.replace(/\\/g, '/')}`;
  const sqlite = createClient({ url: sqliteUrl });
  const pg = new PgClient({ connectionString: pgUrl });
  await pg.connect();

  try {
    // 读取 PG 所有 public 表与列定义
    const pgColsRes = await pg.query<{
      table_name: string;
      column_name: string;
      data_type: string;
      udt_name: string;
      is_nullable: string;
      column_default: string | null;
    }>(`
      SELECT table_name, column_name, data_type, udt_name, is_nullable, column_default
      FROM information_schema.columns
      WHERE table_schema = 'public'
      ORDER BY table_name, ordinal_position
    `);

    const pgSchema = new Map<string, Map<string, PgColumnMeta>>();
    for (const row of pgColsRes.rows) {
      let colMap = pgSchema.get(row.table_name);
      if (!colMap) {
        colMap = new Map();
        pgSchema.set(row.table_name, colMap);
      }
      colMap.set(row.column_name, row);
    }
    console.log(`[migrate] PostgreSQL public 表数量: ${pgSchema.size}`);

    // 读取 SQLite 所有非系统表
    const sqliteTablesRes = await sqlite.execute(
      "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name != '__drizzle_migrations' ORDER BY name",
    );
    const sqliteTables = sqliteTablesRes.rows.map((r) => String(r.name));

    const tablesToMigrate: Array<{
      table: string;
      rowCount: number;
      columns: PgColumnMeta[];
    }> = [];

    for (const table of sqliteTables) {
      const cntRes = await sqlite.execute(`SELECT COUNT(*) AS n FROM ${quoteIdent(table)}`);
      const rowCount = Number(cntRes.rows[0]?.n ?? 0);
      if (rowCount === 0) continue;

      const pgCols = pgSchema.get(table);
      if (!pgCols) {
        throw new Error(`SQLite 非空表 "${table}"（${rowCount} 行）在 PostgreSQL 中不存在，中止迁移`);
      }

      const sqliteInfo = await sqlite.execute(`PRAGMA table_info(${quoteIdent(table)})`);
      const sqliteColNames = sqliteInfo.rows.map((r) => String(r.name));
      const commonCols: PgColumnMeta[] = [];
      const skippedSqliteCols: string[] = [];

      for (const colName of sqliteColNames) {
        const meta = pgCols.get(colName);
        if (meta) {
          commonCols.push(meta);
        } else {
          skippedSqliteCols.push(colName);
        }
      }
      if (skippedSqliteCols.length > 0) {
        console.warn(`[migrate] 警告: 表 ${table} 存在 PG 未包含的列，已跳过: ${skippedSqliteCols.join(', ')}`);
      }

      // 检查 PG 中新增的 NOT NULL 且无默认值的列
      const sqliteColSet = new Set(sqliteColNames);
      for (const [pgColName, meta] of pgCols.entries()) {
        if (!sqliteColSet.has(pgColName) && meta.is_nullable === 'NO' && meta.column_default === null) {
          throw new Error(`表 "${table}" 的 PG 新增列 "${pgColName}" 为 NOT NULL 且无默认值，无法自动映射`);
        }
      }

      tablesToMigrate.push({ table, rowCount, columns: commonCols });
    }

    console.log(
      `[migrate] 待迁移非空表: ${tablesToMigrate.length} 张，总行数: ${tablesToMigrate.reduce((a, b) => a + b.rowCount, 0)}`,
    );

    await pg.query('BEGIN');
    try {
      await pg.query("SET LOCAL session_replication_role = 'replica'");

      if (truncate) {
        const allPgTables = [...pgSchema.keys()].map(quoteIdent).join(', ');
        if (allPgTables.length > 0) {
          await pg.query(`TRUNCATE TABLE ${allPgTables} RESTART IDENTITY CASCADE`);
          console.log(`[migrate] 已清空 PG 全部 ${pgSchema.size} 张表（RESTART IDENTITY CASCADE）`);
        }
      }

      const BATCH_SIZE = 200;
      for (const entry of tablesToMigrate) {
        const { table, columns } = entry;
        const colNamesSql = columns.map((c) => quoteIdent(c.column_name)).join(', ');
        const rowsRes = await sqlite.execute(`SELECT ${colNamesSql} FROM ${quoteIdent(table)}`);

        for (let offset = 0; offset < rowsRes.rows.length; offset += BATCH_SIZE) {
          const batch = rowsRes.rows.slice(offset, offset + BATCH_SIZE);
          const params: unknown[] = [];
          const placeholders: string[] = [];

          for (const row of batch) {
            const rowPlaceholders: string[] = [];
            for (const col of columns) {
              params.push(convertValue(row[col.column_name], col));
              rowPlaceholders.push(`$${params.length}`);
            }
            placeholders.push(`(${rowPlaceholders.join(', ')})`);
          }

          const sql = `INSERT INTO ${quoteIdent(table)} (${colNamesSql}) VALUES ${placeholders.join(', ')}`;
          await pg.query(sql, params);
        }
      }

      // 同步所有 serial / identity 序列值，避免后续插入主键冲突
      const seqRes = await pg.query<{
        table_name: string;
        column_name: string;
        seq_name: string;
      }>(`
        SELECT
          table_name,
          column_name,
          pg_get_serial_sequence(format('%I.%I', table_schema, table_name), column_name) AS seq_name
        FROM information_schema.columns
        WHERE table_schema = 'public'
          AND pg_get_serial_sequence(format('%I.%I', table_schema, table_name), column_name) IS NOT NULL
      `);
      for (const seq of seqRes.rows) {
        const maxRes = await pg.query<{ max_val: string | null }>(
          `SELECT MAX(${quoteIdent(seq.column_name)})::text AS max_val FROM ${quoteIdent(seq.table_name)}`,
        );
        const maxVal = maxRes.rows[0]?.max_val;
        if (maxVal !== null && maxVal !== undefined) {
          await pg.query(`SELECT setval($1, $2::bigint, true)`, [seq.seq_name, maxVal]);
        }
      }

      await pg.query("SET LOCAL session_replication_role = 'origin'");
      await pg.query('COMMIT');
    } catch (err) {
      await pg.query('ROLLBACK');
      throw err;
    }

    // 3. 逐表行数对账
    let totalVerified = 0;
    const mismatches: string[] = [];
    for (const entry of tablesToMigrate) {
      const pgCntRes = await pg.query<{ n: string }>(`SELECT COUNT(*)::text AS n FROM ${quoteIdent(entry.table)}`);
      const pgCount = Number(pgCntRes.rows[0]?.n ?? 0);
      totalVerified += pgCount;
      if (pgCount !== entry.rowCount) {
        mismatches.push(`${entry.table}: sqlite=${entry.rowCount}, pg=${pgCount}`);
      }
    }

    if (mismatches.length > 0) {
      throw new Error(`迁移后行数对账不一致:\n${mismatches.join('\n')}`);
    }

    console.log(`[migrate] ✅ 迁移与对账全部完成：${tablesToMigrate.length} 张非空表，共 ${totalVerified} 行 100% 一致`);
  } finally {
    sqlite.close();
    await pg.end();
  }
}

main().catch((err) => {
  console.error('[migrate] ❌ 迁移失败:', err);
  process.exit(1);
});
