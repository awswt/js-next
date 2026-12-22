/**
 * WP8 progression pack loader (server-side cached, validated by Zod).
 */
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { Wp8ProgressionPackSchema, type Wp8ProgressionPack } from '@js/shared';
import { SERVER_ROOT, type LoadedTables } from '../config/table-loader.js';
import { appError } from '../lib/errors.js';

const cache = new Map<string, Promise<Wp8ProgressionPack>>();

async function resolvePath(tablesDir: string): Promise<string> {
  const candidates = [
    path.resolve(tablesDir, 'wp8-progression.json'),
    path.resolve(SERVER_ROOT, '../../data/tables/seed/wp8-progression.json'),
  ];
  for (const candidate of candidates) {
    try {
      await readFile(candidate, 'utf8');
      return candidate;
    } catch {
      // try next
    }
  }
  throw appError('INTERNAL_ERROR', '未找到 WP8 配置包 wp8-progression.json');
}

export async function loadWp8ProgressionPack(tables: LoadedTables): Promise<Wp8ProgressionPack> {
  const resolved = await resolvePath(tables.dir);
  let pending = cache.get(resolved);
  if (!pending) {
    pending = (async () => {
      const raw: unknown = JSON.parse(await readFile(resolved, 'utf8'));
      return Wp8ProgressionPackSchema.parse(raw);
    })().catch((error: unknown) => {
      cache.delete(resolved);
      throw error;
    });
    cache.set(resolved, pending);
  }
  return pending;
}
