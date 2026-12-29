import { readFile } from 'node:fs/promises';
import path from 'node:path';
import type { z } from 'zod';
import { SERVER_ROOT } from '../config/table-loader.js';

const cache = new Map<string, Promise<unknown>>();

async function readJsonFromCandidates(tablesDir: string, filename: string): Promise<unknown> {
  const candidates = [
    path.join(tablesDir, filename),
    path.resolve(SERVER_ROOT, '../../data/tables/seed', filename),
  ];
  let lastErr: unknown = null;
  for (const candidate of candidates) {
    try {
      const text = await readFile(candidate, 'utf8');
      return JSON.parse(text) as unknown;
    } catch (error) {
      lastErr = error;
    }
  }
  throw new Error(`未找到阶段7种子文件 ${filename}: ${String(lastErr)}`);
}

export function loadWave7Seed<S extends z.ZodTypeAny>(
  tablesDir: string,
  filename: string,
  schema: S,
): Promise<z.output<S>> {
  const key = `${path.resolve(tablesDir)}::${filename}`;
  let cached = cache.get(key) as Promise<z.output<S>> | undefined;
  if (!cached) {
    cached = readJsonFromCandidates(tablesDir, filename).then((raw) => schema.parse(raw));
    cached.catch(() => cache.delete(key));
    cache.set(key, cached);
  }
  return cached;
}
