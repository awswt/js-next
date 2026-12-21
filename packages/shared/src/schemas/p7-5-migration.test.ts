import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { TableFileSchemas } from '../index.js';

const here = dirname(fileURLToPath(import.meta.url));
const SEED_DIR = resolve(here, '../../../../data/tables/seed');
const loadSeed = (file: string) =>
  JSON.parse(readFileSync(resolve(SEED_DIR, file), 'utf-8')) as Array<{ id: string; name?: string }>;

describe('Phase 7.5 迁移数据主键唯一性与 schema 回归', () => {
  it('skills.json 扩量后 >= 3000 条、主键 100% 唯一且全部通过 TableFileSchemas.skills', () => {
    const skills = loadSeed('skills.json');
    expect(skills.length).toBeGreaterThanOrEqual(3000);
    const ids = new Set(skills.map((s) => s.id));
    expect(ids.size).toBe(skills.length);
    const parsed = TableFileSchemas.skills.safeParse(skills);
    expect(parsed.success).toBe(true);
  });

  it('star-spirits.json / tech-tree.json / items.json 扩量后主键唯一且全部通过 TableFileSchemas', () => {
    const spirits = loadSeed('star-spirits.json');
    expect(spirits.length).toBeGreaterThanOrEqual(30);
    expect(new Set(spirits.map((x) => x.id)).size).toBe(spirits.length);
    expect(TableFileSchemas.starSpirits.safeParse(spirits).success).toBe(true);

    const techs = loadSeed('tech-tree.json');
    expect(techs.length).toBeGreaterThanOrEqual(40);
    expect(new Set(techs.map((x) => x.id)).size).toBe(techs.length);
    expect(TableFileSchemas.techTree.safeParse(techs).success).toBe(true);

    const items = loadSeed('items.json');
    expect(items.length).toBeGreaterThanOrEqual(60);
    expect(items.some((item) => /^饰品\d+$/.test(item.name ?? ''))).toBe(false);
    expect(new Set(items.map((x) => x.id)).size).toBe(items.length);
    expect(TableFileSchemas.items.safeParse(items).success).toBe(true);
  });
});
