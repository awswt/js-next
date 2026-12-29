import type { DatabaseHandle } from './client.js';

export interface Wave7DdlDialectTypes {
  readonly big: string;
  readonly real: string;
}

const cacheByHandle = new WeakMap<DatabaseHandle, Map<string, Promise<void>>>();

/**
 * 幂等建表执行器：同一 handle + moduleKey 只执行一次全部 DDL；
 * 任意一条 DDL 失败时从缓存移除 Promise 并向上抛错，下次调用可重试。
 * 禁止往 drizzle/meta/_journal.json 追加条目（wave-6-foundation.test.ts:130-133 断言尾部 3 条为 Wave 6）。
 */
export async function ensureWave7ModuleSchema(
  handle: DatabaseHandle,
  moduleKey: string,
  buildStatements: (types: Wave7DdlDialectTypes, dialect: DatabaseHandle['dialect']) => readonly string[],
): Promise<void> {
  let moduleMap = cacheByHandle.get(handle);
  if (!moduleMap) {
    moduleMap = new Map<string, Promise<void>>();
    cacheByHandle.set(handle, moduleMap);
  }
  const cached = moduleMap.get(moduleKey);
  if (cached) return cached;

  const types: Wave7DdlDialectTypes =
    handle.dialect === 'postgres'
      ? { big: 'BIGINT', real: 'DOUBLE PRECISION' }
      : { big: 'INTEGER', real: 'REAL' };

  const run = (async () => {
    const statements = buildStatements(types, handle.dialect);
    for (const ddl of statements) {
      await handle.client.execute(ddl);
    }
  })().catch((error: unknown) => {
    moduleMap!.delete(moduleKey);
    throw error;
  });

  moduleMap.set(moduleKey, run);
  return run;
}

/** 仅供单测在重建内存表结构或异常恢复场景显式清理缓存（正常业务禁止调用）。 */
export function resetWave7DdlCacheForTests(handle: DatabaseHandle, moduleKey?: string): void {
  const moduleMap = cacheByHandle.get(handle);
  if (!moduleMap) return;
  if (moduleKey) moduleMap.delete(moduleKey);
  else cacheByHandle.delete(handle);
}
