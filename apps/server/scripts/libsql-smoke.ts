/**
 * D1 冒烟测试：在 Windows + Node v26 下验证 @libsql/client 本地文件库是否支持
 * 建库 → WAL 模式 → 事务提交/回滚。
 *
 * 用法：pnpm --filter @js/server exec tsx scripts/libsql-smoke.ts
 * 退出码 0 = 通过；非 0 = 按 D1 回退 node:sqlite / Docker Postgres。
 */
import { createClient } from '@libsql/client';
import { mkdirSync, rmSync } from 'node:fs';
import { dirname, resolve } from 'node:path';

const dbPath = resolve('data/smoke-libsql.db');
mkdirSync(dirname(dbPath), { recursive: true });
for (const suffix of ['', '-wal', '-shm']) {
  rmSync(`${dbPath}${suffix}`, { force: true });
}

const client = createClient({ url: `file:${dbPath}` });

async function main() {
  await client.execute('CREATE TABLE IF NOT EXISTS smoke (id INTEGER PRIMARY KEY, v TEXT NOT NULL)');
  const journal = await client.execute('PRAGMA journal_mode = WAL');
  const journalMode = String(journal.rows[0]?.journal_mode ?? 'unknown');

  // 事务提交
  const tx = await client.transaction('write');
  await tx.execute({ sql: 'INSERT INTO smoke (id, v) VALUES (?, ?)', args: [1, 'committed'] });
  await tx.commit();

  // 事务回滚
  const tx2 = await client.transaction('write');
  await tx2.execute({ sql: 'INSERT INTO smoke (id, v) VALUES (?, ?)', args: [2, 'rolled-back'] });
  await tx2.rollback();

  const rows = await client.execute('SELECT id, v FROM smoke ORDER BY id');
  const values = rows.rows.map((r) => String(r.v));

  const ok = journalMode.toLowerCase() === 'wal' && values.length === 1 && values[0] === 'committed';
  console.log(
    JSON.stringify(
      {
        platform: process.platform,
        node: process.version,
        libsql: '@libsql/client 0.18.0',
        journalMode,
        rowsAfterCommitAndRollback: values,
        verdict: ok ? 'PASS' : 'FAIL',
      },
      null,
      2,
    ),
  );
  client.close();
  process.exitCode = ok ? 0 : 1;
}

main().catch((err: unknown) => {
  console.error('[libsql-smoke] FAILED', err);
  client.close();
  process.exitCode = 1;
});
