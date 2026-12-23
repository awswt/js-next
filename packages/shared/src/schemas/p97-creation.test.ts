import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  P97CreationConfigSchema,
  P97PlayerRenameRequestSchema,
  P97RandomNamesQuerySchema,
  P97_RANDOM_NAME_DEFAULT_COUNT,
} from './p97-creation.schema.js';

const SEED_PATH = fileURLToPath(
  new URL('../../../../data/tables/seed/p97-creation.json', import.meta.url),
);

describe('P9.7 WP21 创角 BASE 表契约', () => {
  it('精确收录 create_namess 319 行与 create_eventss 34 行', () => {
    const parsed = P97CreationConfigSchema.parse(
      JSON.parse(readFileSync(SEED_PATH, 'utf8')) as unknown,
    );
    expect(parsed.meta.tableCounts).toEqual({
      create_namess: 319,
      create_eventss: 34,
    });
    expect(parsed.meta.rowTotal).toBe(353);
    expect(parsed.tables.create_namess).toHaveLength(319);
    expect(parsed.tables.create_eventss).toHaveLength(34);
    expect(new Set(parsed.tables.create_namess.map((row) => row.id)).size).toBe(319);
    expect(parsed.tables.create_eventss.some((row) => row.id === 2 && row.rate === 100)).toBe(
      true,
    );
  });

  it('随机名数量与改名输入采用严格边界', () => {
    expect(P97RandomNamesQuerySchema.parse({}).count).toBe(
      P97_RANDOM_NAME_DEFAULT_COUNT,
    );
    expect(P97RandomNamesQuerySchema.parse({ count: '8' }).count).toBe(8);
    expect(P97RandomNamesQuerySchema.safeParse({ count: '0' }).success).toBe(false);
    expect(P97RandomNamesQuerySchema.safeParse({ count: '21' }).success).toBe(false);
    expect(P97RandomNamesQuerySchema.safeParse({ count: '5', extra: true }).success).toBe(
      false,
    );
    expect(P97PlayerRenameRequestSchema.parse({ name: '  云策  ' }).name).toBe('云策');
    expect(P97PlayerRenameRequestSchema.safeParse({ name: '   ' }).success).toBe(false);
  });
});
