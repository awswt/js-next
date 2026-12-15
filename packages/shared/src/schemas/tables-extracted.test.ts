import { existsSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  BUILDING_TYPES,
  TABLE_FILES,
  TableFileSchemas,
  type GameTables,
  type TableName,
} from '../index.js';

/**
 * 原版配置表提取产物校验（P1-6）。
 *
 * `data/tables/extracted/` 由 `tools/extractor/extract_tables.py` 从原版
 * db_template1~3 生成，按仓库卫生规则不入库（见 .gitignore 6.1），
 * 因此本地存在产物时逐表跑 Zod 校验 + 引用完整性断言；干净克隆下整组跳过。
 */
const here = dirname(fileURLToPath(import.meta.url));
const EXTRACTED_DIR = resolve(here, '../../../../data/tables/extracted');
const hasExtracted = existsSync(resolve(EXTRACTED_DIR, 'extraction-report.json'));

function loadExtracted<K extends TableName>(name: K): GameTables[K] {
  const file = TABLE_FILES[name];
  const raw: unknown = JSON.parse(readFileSync(resolve(EXTRACTED_DIR, file), 'utf8'));
  const parsed = TableFileSchemas[name].safeParse(raw);
  if (!parsed.success) {
    throw new Error(`extracted/${file} 未通过 Zod 校验:\n${JSON.stringify(parsed.error.issues.slice(0, 20), null, 2)}`);
  }
  return parsed.data as GameTables[K];
}

describe.skipIf(!hasExtracted)('data/tables/extracted 原版配置表：Zod 校验与外键完整性', () => {
  const names = Object.keys(TABLE_FILES) as TableName[];
  const loaded = new Map<TableName, unknown>();

  it('七张表均可由原版提取产物加载并 100% 通过对应 Zod Schema', () => {
    for (const name of names) {
      const rows = loadExtracted(name);
      loaded.set(name, rows);
      expect(rows.length, `${TABLE_FILES[name]} 不应为空`).toBeGreaterThan(0);
    }
    expect(loaded.size).toBe(names.length);
  });

  it('每张表主键唯一', () => {
    for (const name of names) {
      const rows = loadExtracted(name) as { id: string }[];
      const seen = new Set<string>();
      for (const r of rows) {
        expect(seen.has(r.id), `${name} 存在重复 ID: ${r.id}`).toBe(false);
        seen.add(r.id);
      }
    }
  });

  it('首批规模达标：主角 + ≥30 名武将 / ≥100 技能 / 前 3 章 18 关 / 6 大主城建筑', () => {
    const heroes = loadExtracted('heroes');
    const stages = loadExtracted('stages');
    const buildings = loadExtracted('buildings');
    expect(heroes.filter((h) => h.isMainHero)).toHaveLength(1);
    expect(heroes.length).toBeGreaterThanOrEqual(31);
    expect(loadExtracted('skills').length).toBeGreaterThanOrEqual(100);
    expect(stages).toHaveLength(18);
    expect(new Set(stages.map((s) => s.chapter))).toEqual(new Set([1, 2, 3]));
    expect(buildings).toHaveLength(6);
    expect(new Set(buildings.map((b) => b.type))).toEqual(new Set(BUILDING_TYPES));
    expect(loadExtracted('items').length).toBeGreaterThanOrEqual(30);
    expect(loadExtracted('starSpirits').length).toBeGreaterThanOrEqual(10);
    expect(loadExtracted('techTree').length).toBeGreaterThanOrEqual(10);
  });

  it('武将 → 技能外键完整', () => {
    const heroes = loadExtracted('heroes');
    const skillIds = new Set(loadExtracted('skills').map((s) => s.id));
    for (const hero of heroes) {
      expect(hero.skillIds.length, `武将 ${hero.id} 无技能`).toBeGreaterThan(0);
      for (const sid of hero.skillIds) {
        expect(skillIds.has(sid), `武将 ${hero.id} 引用了不存在的技能 ${sid}`).toBe(true);
      }
    }
  });

  it('关卡 → 敌方武将 / 前置关卡外键完整且槽位合法', () => {
    const heroes = loadExtracted('heroes');
    const stages = loadExtracted('stages');
    const heroIds = new Set(heroes.map((h) => h.id));
    const stageIds = new Set(stages.map((s) => s.id));
    const seenKeys = new Set<string>();
    for (const stage of stages) {
      const key = `${stage.chapter}-${stage.index}`;
      expect(seenKeys.has(key), `关卡章节序号重复: ${key}`).toBe(false);
      seenKeys.add(key);
      const slots = new Set<number>();
      for (const enemy of stage.enemies) {
        expect(slots.has(enemy.slot), `关卡 ${stage.id} 槽位 ${enemy.slot} 重复`).toBe(false);
        slots.add(enemy.slot);
        // 原版敌方阵容引用的是敌方配置 id（如 enemy_123）；若 id 落在己方武将命名空间 hero_gen_* 内则必须命中武将表
        if (enemy.heroId.startsWith('hero_gen_')) {
          expect(heroIds.has(enemy.heroId), `关卡 ${stage.id} 引用了不存在的敌方武将 ${enemy.heroId}`).toBe(true);
        }
      }
      if (stage.unlockAfter) {
        expect(stageIds.has(stage.unlockAfter), `关卡 ${stage.id} 前置关卡不存在 ${stage.unlockAfter}`).toBe(true);
      }
    }
    expect(stages.find((s) => s.id === 'stage_1_1')?.unlockAfter).toBeUndefined();
    expect(stages.filter((s) => s.unlockAfter).length).toBe(stages.length - 1);
  });

  it('星灵 / 科技树前置节点无悬空且无环', () => {
    const checkDag = (rows: { id: string; prerequisiteId?: string }[], label: string) => {
      const map = new Map(rows.map((r) => [r.id, r]));
      for (const r of rows) {
        if (!r.prerequisiteId) continue;
        expect(map.has(r.prerequisiteId), `${label} ${r.id} 前置不存在 ${r.prerequisiteId}`).toBe(true);
        const visited = new Set<string>([r.id]);
        let cur = map.get(r.prerequisiteId);
        while (cur) {
          expect(visited.has(cur.id), `${label} 前置链成环：${cur.id}`).toBe(false);
          visited.add(cur.id);
          cur = cur.prerequisiteId ? map.get(cur.prerequisiteId) : undefined;
        }
      }
    };
    checkDag(loadExtracted('starSpirits'), '星灵');
    checkDag(loadExtracted('techTree'), '科技');
    for (const s of loadExtracted('starSpirits')) {
      expect(s.levels.map((l) => l.level)).toEqual(Array.from({ length: s.maxLevel }, (_, i) => i + 1));
    }
    for (const t of loadExtracted('techTree')) {
      expect(t.levels.map((l) => l.level)).toEqual(Array.from({ length: t.maxLevel }, (_, i) => i + 1));
    }
  });

  it('extraction-report.json 的计数与各表实际行数一致', () => {
    const report = JSON.parse(readFileSync(resolve(EXTRACTED_DIR, 'extraction-report.json'), 'utf8')) as {
      counts?: Record<string, number>;
      validated?: boolean;
    };
    if (report.validated !== undefined) expect(report.validated).toBe(true);
    const counts = report.counts;
    expect(counts, 'extraction-report.json 缺少 counts').toBeDefined();
    for (const name of names) {
      const rows = loadExtracted(name);
      const reported = counts![name] ?? counts![TABLE_FILES[name].replace(/\.json$/i, '')];
      expect(reported, `${name} 在 extraction-report.json 中没有计数`).toBeDefined();
      expect(reported, `${name} 计数与报告不一致`).toBe(rows.length);
    }
  });
});
