/**
 * 数据库连接、事务与迁移封装。
 *
 * 驱动决策 D1：@libsql/client + drizzle-orm/libsql。
 * 统一通过 `withTransaction(fn)` 执行扣费/发奖/落库；Repository 层是唯一的数据访问入口。
 * DB_DIALECT=sqlite|postgres 为保留切换口：当前 Phase 仅落地 sqlite，postgres 明确拒绝启动。
 */
import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createClient } from '@libsql/client';
import { drizzle, type LibSQLDatabase } from 'drizzle-orm/libsql';
import { migrate } from 'drizzle-orm/libsql/migrator';
import * as schema from './schema.js';

export const DB_DIALECTS = ['sqlite', 'postgres'] as const;
export type DbDialect = (typeof DB_DIALECTS)[number];

export class UnsupportedDialectError extends Error {
  constructor(dialect: string) {
    super(`DB_DIALECT=${dialect} 暂未实现：Phase 2 仅支持 sqlite（libsql）。保留 postgres 切换口，不得静默按 sqlite 运行。`);
    this.name = 'UnsupportedDialectError';
  }
}

export type Database = LibSQLDatabase<typeof schema>;
export type DbTransaction = Parameters<Parameters<Database['transaction']>[0]>[0];
export type DbExecutor = Database | DbTransaction;

export interface DatabaseHandle {
  dialect: 'sqlite';
  client: ReturnType<typeof createClient>;
  db: Database;
  /** 在单个 libsql 事务中执行；回调抛错自动回滚。禁止在回调中调用嵌套 withTransaction。 */
  withTransaction<T>(fn: (tx: DbExecutor) => Promise<T>): Promise<T>;
  close(): void;
}

export interface CreateDatabaseOptions {
  dialect: DbDialect | string;
  url: string;
}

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

export async function createDatabase(options: CreateDatabaseOptions): Promise<DatabaseHandle> {
  const dialect = options.dialect;
  if (dialect === 'postgres') throw new UnsupportedDialectError(dialect);
  if (dialect !== 'sqlite') throw new UnsupportedDialectError(String(dialect));

  const url = resolveSqliteUrl(options.url);
  await ensureSqliteDirectory(url);

  // @libsql/client 的本地 file 驱动内部是连接池（默认 20 条连接），而
  // PRAGMA foreign_keys / busy_timeout 是“每连接”设置，驱动也不暴露逐连接初始化钩子。
  // 为保证事务连接一定开启外键与忙等待，这里固定 concurrency: 1（唯一连接），
  // 并用应用级串行队列排队所有事务；SQLite 写事务本身也是串行的，语义不变。
  const client = createClient({ url, concurrency: 1 });
  await client.execute('PRAGMA journal_mode = WAL');
  await client.execute('PRAGMA foreign_keys = ON');
  await client.execute('PRAGMA busy_timeout = 5000');
  const fkCheck = await client.execute('PRAGMA foreign_keys');
  const fkValue = fkCheck.rows[0] ? Number(Object.values(fkCheck.rows[0])[0]) : 0;
  if (fkValue !== 1) {
    client.close();
    throw new Error('SQLite 外键约束未开启（PRAGMA foreign_keys != 1）');
  }

  const db = drizzle(client, { schema });
  let transactionTail: Promise<void> = Promise.resolve();
  return {
    dialect: 'sqlite',
    client,
    db,
    withTransaction<T>(fn: (tx: DbExecutor) => Promise<T>): Promise<T> {
      // 队列保证同一时刻只有一个事务占用唯一连接；失败不影响后续事务排队。
      const run = transactionTail.then(() => db.transaction(async (tx) => fn(tx)));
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

/** 应用 `apps/server/drizzle` 下的版本化 SQL 迁移（幂等）。 */
export async function migrateDatabase(handle: DatabaseHandle): Promise<void> {
  await migrate(handle.db, { migrationsFolder: MIGRATIONS_FOLDER });
}
