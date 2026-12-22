/**
 * WP14A 配置加载：读取并全量校验 wp14a-godlist-world.json（按 tablesDir 缓存）。
 */
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import {
  Wp14aGodListWorldConfigSchema,
  type Wp14aGodListWorldConfig,
} from '@js/shared';
import { SERVER_ROOT, TableLoadError, type LoadedTables } from '../config/table-loader.js';

export const WP14A_TABLE_FILE = 'wp14a-godlist-world.json';
const configCache = new Map<string, Promise<Wp14aGodListWorldConfig>>();

function deepFreeze<T>(value: T): T {
  if (value !== null && typeof value === 'object' && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const child of Object.values(value as Record<string, unknown>)) deepFreeze(child);
  }
  return value;
}

async function resolveConfigPath(tablesDir: string): Promise<string> {
  const candidates = [
    path.join(tablesDir, WP14A_TABLE_FILE),
    path.resolve(SERVER_ROOT, '../../data/tables/seed', WP14A_TABLE_FILE),
  ];
  for (const candidate of candidates) {
    try {
      await readFile(candidate, 'utf8');
      return candidate;
    } catch {
      // 尝试下一个兜底路径
    }
  }
  throw new TableLoadError(`无法读取配置表 ${WP14A_TABLE_FILE}`);
}

async function loadConfigInternal(tablesDir: string): Promise<Wp14aGodListWorldConfig> {
  const filePath = await resolveConfigPath(tablesDir);
  const raw = await readFile(filePath, 'utf8');
  let json: unknown;
  try {
    json = JSON.parse(raw);
  } catch (error) {
    throw new TableLoadError(`配置表 ${WP14A_TABLE_FILE} JSON 解析失败`, { cause: error });
  }
  const parsed = Wp14aGodListWorldConfigSchema.safeParse(json);
  if (!parsed.success) {
    const issues = parsed.error.issues
      .slice(0, 8)
      .map((issue) => `${issue.path.join('.') || '<root>'}: ${issue.message}`)
      .join('; ');
    throw new TableLoadError(`配置表 ${WP14A_TABLE_FILE} 格式校验失败：${issues}`);
  }
  return deepFreeze(parsed.data);
}

export function getWp14aConfig(tables: Pick<LoadedTables, 'dir'>): Promise<Wp14aGodListWorldConfig> {
  const cacheKey = tables.dir;
  let promise = configCache.get(cacheKey);
  if (!promise) {
    promise = loadConfigInternal(cacheKey).catch((error: unknown) => {
      configCache.delete(cacheKey);
      throw error;
    });
    configCache.set(cacheKey, promise);
  }
  return promise;
}
