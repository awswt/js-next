/**
 * 数据库连接、事务与迁移封装（SQLite / libSQL 与 PostgreSQL 双方言）。
 *
 * - `DB_DIALECT=sqlite`（默认）：@libsql/client + drizzle-orm/libsql，数据文件、WAL、PRAGMA 外键校验与迁移
 *   全部保持 Phase 2 以来的既有行为。
 * - `DB_DIALECT=postgres`：pg.Pool + drizzle-orm/node-postgres，连接池直连 DATABASE_URL，
 *   事务走 drizzle `db.transaction`（BEGIN/COMMIT/ROLLBACK + 连接归还），迁移读取 `apps/server/drizzle-pg`。
 *   不执行任何 SQLite PRAGMA / WAL。
 *
 * 方言表对象：`schema.ts` 是活动方言 facade。createDatabase 在建库前把活动方言切换为本次方言，
 * 因此同一进程只应运行一种方言（入口 readServerEnv 与 DB_DIALECT 同源；见 schema.ts 注释）。
 * 仓库层（repositories / phase5-repos / backup-repository）静态类型沿用 SQLite 表签名，
 * 运行时由 Drizzle 按传入对象的真实方言生成 SQL；这里是唯一的类型桥接点（经 unknown 中转，无 any）。
 */
import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createClient } from '@libsql/client';
import { drizzle, type LibSQLDatabase } from 'drizzle-orm/libsql';
import { migrate } from 'drizzle-orm/libsql/migrator';
import pg from 'pg';
import { drizzle as drizzlePg, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import { migrate as migratePg } from 'drizzle-orm/node-postgres/migrator';
import * as pgSchema from './schema.pg.js';
import * as schema from './schema.js';
import { getActiveSchemaDialect, setActiveSchemaDialect } from './schema.js';
import { ensureOnboardingSchema } from './p96-onboarding.schema.js';
import { ensureOrangeFairySchema } from './orange-fairy.schema.js';
import { ensureP7Schema } from './p7-artifact-gem.schema.js';
import { ensureP7DongtianGraveTables } from './p7-dongtian-grave.schema.js';
import { ensureParityF02Schema } from './parity-f02-activity-quest.schema.js';
import { ensureTrialSchema } from './trial.schema.js';
import { ensureAssaultShopSchema } from './wp13-assault-shop.schema.js';
import { ensureHeroTreasureSchema } from './hero-treasure.schema.js';
import { ensureWave7FormationCoreSchema } from './wave7-formation-core.schema.js';
import { ensureWp9Schema } from './wp9-hero-systems.schema.js';
import { canonicalizePersistedHeroSaves } from './hero-id-migration.js';

const { Pool } = pg;

export const DB_DIALECTS = ['sqlite', 'postgres'] as const;
export type DbDialect = (typeof DB_DIALECTS)[number];

export class UnsupportedDialectError extends Error {
  constructor(dialect: string) {
    super(`DB_DIALECT=${dialect} 不受支持：只允许 sqlite | postgres，不得静默按 sqlite 运行。`);
    this.name = 'UnsupportedDialectError';
  }
}

export type Database = LibSQLDatabase<typeof schema>;
export type DbTransaction = Parameters<Parameters<Database['transaction']>[0]>[0];
export type DbExecutor = Database | DbTransaction;
/** PostgreSQL 原生 Drizzle 实例类型（仅 client.ts 内部使用）。 */
type PostgresDatabase = NodePgDatabase<typeof pgSchema>;
/** libSQL 风格原始执行结果（仅为兼容 seed.ts 的建表探测而保留的最小形状）。 */
interface RawQueryResult {
  rows: Record<string, unknown>[];
  columns: string[];
  rowsAffected: number;
}

export interface DatabaseHandle {
  /** 实际使用的方言（sqlite | postgres）。 */
  dialect: DbDialect;
  /** 是否为 SQLite :memory: 单连接模式（仅此时需避免写事务期间裸读）。 */
  isMemorySqlite?: boolean;
  /**
   * 原始执行器。SQLite 为真实的 @libsql/client 实例；PostgreSQL 为 libSQL 兼容薄适配器
   * （仅在 seed.ts 的建表探测等极少数直连调用处使用，业务查询全部走 drizzle `db`）。
   */
  client: ReturnType<typeof createClient>;
  /** Drizzle 查询入口。静态类型保持 LibSQLDatabase；postgres 方言下运行时是 NodePgDatabase。 */
  db: Database;
  /** 在单个数据库事务中执行；回调抛错自动回滚。禁止在回调中调用嵌套 withTransaction。 */
  withTransaction<T>(fn: (tx: DbExecutor) => Promise<T>): Promise<T>;
  /** SQLite 下把无法使用 Drizzle tx 的裸写也排入应用级写队列；PostgreSQL 直接执行。 */
  serializeWrite<T>(fn: () => Promise<T>): Promise<T>;
  /** 关闭连接。SQLite 同步释放；PostgreSQL 结束连接池（应 await）。 */
  close(): void | Promise<void>;
}

export interface CreateDatabaseOptions {
  dialect: DbDialect | string;
  url: string;
}

/** PostgreSQL 句柄 → 原生 Drizzle 实例（migrateDatabase 内部使用，不暴露给业务层）。 */
const pgDatabases = new WeakMap<DatabaseHandle, PostgresDatabase>();

function resolveSqliteUrl(rawUrl: string): string {
  if (rawUrl === ':memory:') return 'file::memory:';
  if (rawUrl.startsWith('file:')) {
    const filePath = rawUrl.slice('file:'.length);
    if (!filePath || filePath.startsWith(':memory:') || filePath.startsWith('//')) return rawUrl;
    return `file:${path.resolve(filePath)}`;
  }
  return rawUrl;
}

/** 创建 SQLite 文件父目录（libsql 不会自动创建父目录）。 */
async function ensureSqliteDirectory(rawUrl: string): Promise<void> {
  if (!rawUrl.startsWith('file:')) return;
  const filePath = rawUrl.slice('file:'.length);
  if (!filePath || filePath.startsWith(':memory:') || filePath.startsWith('//')) return;
  await mkdir(path.dirname(path.resolve(filePath)), { recursive: true });
}

function resolvePostgresUrl(rawUrl: string): string {
  const trimmed = rawUrl.trim();
  if (!/^postgres(?:ql)?:\/\//i.test(trimmed)) {
    throw new Error('DB_DIALECT=postgres 时 DATABASE_URL 必须是 postgres:// 或 postgresql:// 连接串');
  }
  return trimmed;
}

/** 把 libSQL 风格的 `?` 占位符转换为 PostgreSQL 的 `$1..$n`（跳过字符串/标识符字面量内的问号）。 */
function toPgPlaceholders(sqlText: string): string {
  let paramIndex = 0;
  let out = '';
  let quote: "'" | '"' | null = null;
  for (let i = 0; i < sqlText.length; i += 1) {
    const ch = sqlText[i] ?? '';
    if (quote !== null) {
      out += ch;
      if (ch === quote) {
        if (sqlText[i + 1] === quote) {
          out += sqlText[i + 1] ?? '';
          i += 1;
        } else {
          quote = null;
        }
      }
      continue;
    }
    if (ch === "'" || ch === '"') {
      quote = ch;
      out += ch;
    } else if (ch === '?') {
      paramIndex += 1;
      out += `$${paramIndex}`;
    } else {
      out += ch;
    }
  }
  return out;
}

/**
 * 为 PostgreSQL 句柄提供 libSQL 风格的极简 `client.execute` 适配：
 * - 仅服务于 `seed.ts::ensureSeedSchema` 这类建表探测（`sqlite_master` 查询翻译为 information_schema）；
 * - 其余语句按 `? → $n` 转换后直连连接池执行，返回 `{ rows, rowsAffected, columns }`；
 * - 显式拒绝 PRAGMA（SQLite 专有）。
 * 业务查询不经过这里，全部由 Drizzle 的 pg 查询构建器生成。
 */
function createPgClientAdapter(pool: pg.Pool): ReturnType<typeof createClient> {
  const adapter = {
    async execute(statement: string | { sql: string; args?: unknown[] }): Promise<RawQueryResult> {
      const sqlText = typeof statement === 'string' ? statement : statement.sql;
      const args = typeof statement === 'string' ? [] : (statement.args ?? []);
      if (/^\s*PRAGMA\b/i.test(sqlText)) {
        throw new Error('PRAGMA 仅适用于 SQLite，PostgreSQL 连接不应执行 PRAGMA');
      }
      if (/sqlite_master/i.test(sqlText)) {
        const matchedName = /name\s*=\s*'([^']+)'/.exec(sqlText)?.[1] ?? 'users';
        const result = await pool.query<{ name: string }>(
          'SELECT table_name AS name FROM information_schema.tables WHERE table_schema = current_schema() AND table_name = $1',
          [matchedName],
        );
        return { rows: result.rows, columns: result.fields.map((field) => field.name), rowsAffected: 0 };
      }
      const result = await pool.query(toPgPlaceholders(sqlText), args as unknown[]);
      return {
        rows: result.rows as Record<string, unknown>[],
        columns: result.fields.map((field) => field.name),
        rowsAffected: result.rowCount ?? 0,
      };
    },
    async close(): Promise<void> {
      await pool.end();
    },
  };
  return adapter as unknown as ReturnType<typeof createClient>;
}

async function createPostgresHandle(options: CreateDatabaseOptions): Promise<DatabaseHandle> {
  const connectionString = resolvePostgresUrl(options.url);
  // 先切换活动方言，确保后续任何通过 schema.ts 读取的表对象都是 pgTable。
  setActiveSchemaDialect('postgres');
  if (getActiveSchemaDialect() !== 'postgres') {
    throw new Error('PostgreSQL 方言激活失败');
  }

  const pool = new Pool({
    connectionString,
    max: 10,
    connectionTimeoutMillis: 10_000,
    idleTimeoutMillis: 30_000,
    application_name: 'js-next-server',
  });
  // 空闲连接被服务端断开时 pg 会在 pool 上发 error 事件；必须监听，否则进程会因未处理事件崩溃。
  pool.on('error', (error: Error) => {
    console.error('[db:postgres] 空闲连接异常（连接池会自动剔除该连接）:', error.message);
  });

  try {
    await pool.query('SELECT 1');
  } catch (error) {
    try {
      await pool.end();
    } catch {
      // 忽略清理失败，保留下面的原始连接错误
    }
    const reason = error instanceof Error ? error.message : String(error);
    throw new Error(`PostgreSQL 连接失败（DATABASE_URL 不可达或凭据错误）: ${reason}`);
  }

  const pgDb = drizzlePg(pool, { schema: pgSchema });
  const handle: DatabaseHandle = {
    dialect: 'postgres',
    client: createPgClientAdapter(pool),
    db: pgDb as unknown as Database,
    withTransaction<T>(fn: (tx: DbExecutor) => Promise<T>): Promise<T> {
      return pgDb.transaction((tx) => fn(tx as unknown as DbExecutor));
    },
    serializeWrite<T>(fn: () => Promise<T>): Promise<T> {
      return fn();
    },
    close(): Promise<void> {
      return pool.end();
    },
  };
  pgDatabases.set(handle, pgDb);
  return handle;
}

export async function createDatabase(options: CreateDatabaseOptions): Promise<DatabaseHandle> {
  const dialect = options.dialect;
  if (dialect === 'postgres') return createPostgresHandle(options);
  if (dialect !== 'sqlite') throw new UnsupportedDialectError(String(dialect));

  setActiveSchemaDialect('sqlite');
  const url = resolveSqliteUrl(options.url);
  await ensureSqliteDirectory(url);

  // @libsql/client 的本地 file 驱动内部是连接池。单连接（concurrency: 1）会在
  // 写事务持有唯一连接期间让其他并发读抛 TRANSACTION_ACTIVE，因此保留多条连接：
  // - `timeout: 5000` 让每条新连接都获得 5000ms 的 sqlite3 忙等待（等价 busy_timeout）；
  // - libsql 连接默认启用 foreign_keys（实测 PRAGMA foreign_keys = 1）；
  // - 写事务仍由下方应用级串行队列排队，保证同一时刻只有一个写事务。
  const client = createClient({ url, concurrency: 8, timeout: 5000 });
  await client.execute('PRAGMA journal_mode = WAL');
  // timeout: 5000 已在连接池级为每条连接设置 busy_timeout；libsql 默认开启外键，以下仅做首连接断言校验
  await client.execute('PRAGMA foreign_keys = ON');
  const fkCheck = await client.execute('PRAGMA foreign_keys');
  const fkValue = fkCheck.rows[0] ? Number(Object.values(fkCheck.rows[0])[0]) : 0;
  if (fkValue !== 1) {
    client.close();
    throw new Error('SQLite 外键约束未开启（PRAGMA foreign_keys != 1）');
  }

  const db = drizzle(client, { schema });
  const isMemorySqlite = url === 'file::memory:' || url.includes(':memory:');
  let transactionTail: Promise<void> = Promise.resolve();
  return {
    dialect: 'sqlite',
    isMemorySqlite,
    client,
    db,
    withTransaction<T>(fn: (tx: DbExecutor) => Promise<T>): Promise<T> {
      // 队列保证同一时刻只有一个写事务；失败不影响后续事务排队。
      const run = transactionTail.then(() => db.transaction(async (tx) => fn(tx)));
      transactionTail = run.then(
        () => undefined,
        () => undefined,
      );
      return run;
    },
    serializeWrite<T>(fn: () => Promise<T>): Promise<T> {
      // 与 withTransaction 共用写队列，避免裸 client.execute 在慢事务期间撞 SQLITE_BUSY。
      const run = transactionTail.then(fn);
      transactionTail = run.then(
        () => undefined,
        () => undefined,
      );
      return run;
    },
    close(): void {
      client.close();
    },
  };
}

const MIGRATIONS_FOLDER = fileURLToPath(new URL('../../drizzle', import.meta.url));
const PG_MIGRATIONS_FOLDER = fileURLToPath(new URL('../../drizzle-pg', import.meta.url));

/**
 * 按方言应用版本化迁移（幂等）：
 * - sqlite：`apps/server/drizzle`（drizzle-orm/libsql/migrator）
 * - postgres：`apps/server/drizzle-pg`（drizzle-orm/node-postgres/migrator，记录于 drizzle.__drizzle_migrations）
 */
export async function migrateDatabase(handle: DatabaseHandle): Promise<void> {
  if (handle.dialect === 'postgres') {
    const pgDb = pgDatabases.get(handle);
    if (!pgDb) throw new Error('PostgreSQL 句柄缺少原生 Drizzle 实例，无法执行迁移');
    await migratePg(pgDb, { migrationsFolder: PG_MIGRATIONS_FOLDER });
    await ensureOnboardingSchema(handle);
    await ensureOrangeFairySchema(handle);
    await ensureWp9Schema(handle);
    await ensureWave7FormationCoreSchema(handle);
    // Wave R3 S1-5：旧 P7 神器/宝石/符文路由已下线，但表仍由备份导出/恢复枚举（祖父兼容），新库保持幂等建表。
    await ensureP7Schema(handle);
    await ensureP7DongtianGraveTables(handle);
    await ensureParityF02Schema(handle);
    await ensureTrialSchema(handle);
    await ensureAssaultShopSchema(handle);
    await ensureHeroTreasureSchema(handle);
    await canonicalizePersistedHeroSaves(handle, { skipIfCompleted: true });
    return;
  }
  await migrate(handle.db, { migrationsFolder: MIGRATIONS_FOLDER });
  await ensureOnboardingSchema(handle);
  await ensureOrangeFairySchema(handle);
  await ensureWp9Schema(handle);
  await ensureWave7FormationCoreSchema(handle);
  await ensureP7Schema(handle);
  await ensureP7DongtianGraveTables(handle);
  await ensureParityF02Schema(handle);
  await ensureTrialSchema(handle);
  await ensureAssaultShopSchema(handle);
  await ensureHeroTreasureSchema(handle);
  await canonicalizePersistedHeroSaves(handle, { skipIfCompleted: true });
}
