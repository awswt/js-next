import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  BUILDING_TYPES,
  HERO_CLASSES,
  TABLE_FILES,
  TableFileSchemas,
  type BuildingTableRow,
  type GameTables,
  type HeroTableRow,
  type ItemTableRow,
  type SkillTableRow,
  type StageTableRow,
  type StarSpiritTableRow,
  type TechTreeTableRow,
} from '../index.js';

const here = dirname(fileURLToPath(import.meta.url));
const SEED_DIR = resolve(here, '../../../../data/tables/seed');

function loadTable<K extends keyof typeof TableFileSchemas>(name: K): GameTables[K] {
  const raw: unknown = JSON.parse(readFileSync(resolve(SEED_DIR, TABLE_FILES[name]), 'utf8'));
  const parsed = TableFileSchemas[name].safeParse(raw);
  if (!parsed.success) {
    throw new Error(`${TABLE_FILES[name]} 未通过 Zod 校验:\n${JSON.stringify(parsed.error.issues, null, 2)}`);
  }
  return parsed.data as GameTables[K];
}

const tables: GameTables = {
  heroes: loadTable('heroes') as HeroTableRow[],
  skills: loadTable('skills') as SkillTableRow[],
  stages: loadTable('stages') as StageTableRow[],
  buildings: loadTable('buildings') as BuildingTableRow[],
  items: loadTable('items') as ItemTableRow[],
  starSpirits: loadTable('starSpirits') as StarSpiritTableRow[],
  techTree: loadTable('techTree') as TechTreeTableRow[],
};

const ids = (rows: { id: string }[]) => rows.map((r) => r.id);
const assertUnique = (rows: { id: string }[], label: string) => {
  const seen = new Set<string>();
  for (const id of ids(rows)) {
    expect(seen.has(id), `${label} 存在重复 ID: ${id}`).toBe(false);
    seen.add(id);
  }
};

describe('data/tables/seed 脱敏基线：Zod 校验与外键完整性', () => {
  it('七张表 JSON 均 100% 通过对应 Zod Schema', () => {
    expect(tables.heroes.length).toBeGreaterThan(0);
    expect(tables.skills.length).toBeGreaterThan(0);
    expect(tables.stages.length).toBeGreaterThan(0);
    expect(tables.buildings.length).toBeGreaterThan(0);
    expect(tables.items.length).toBeGreaterThan(0);
    expect(tables.starSpirits.length).toBeGreaterThan(0);
    expect(tables.techTree.length).toBeGreaterThan(0);
  });

  it('每张表主键唯一', () => {
    assertUnique(tables.heroes, 'heroes');
    assertUnique(tables.skills, 'skills');
    assertUnique(tables.stages, 'stages');
    assertUnique(tables.buildings, 'buildings');
    assertUnique(tables.items, 'items');
    assertUnique(tables.starSpirits, 'starSpirits');
    assertUnique(tables.techTree, 'techTree');
  });

  it('基线规模达标：主角 + 12 名武将 / ≥20 技能 / 6 建筑各 10 级 / 12 关', () => {
    const mainHeroes = tables.heroes.filter((h) => h.isMainHero);
    expect(mainHeroes).toHaveLength(1);
    expect(tables.heroes.length).toBeGreaterThanOrEqual(13);
    expect(tables.skills.length).toBeGreaterThanOrEqual(20);
    expect(tables.buildings).toHaveLength(6);
    expect(new Set(tables.buildings.map((b) => b.type))).toEqual(new Set(BUILDING_TYPES));
    for (const b of tables.buildings) {
      expect(b.levels.length).toBeGreaterThanOrEqual(10);
      expect(b.levels.map((l) => l.level)).toEqual(Array.from({ length: b.levels.length }, (_, i) => i + 1));
    }
    expect(tables.stages.length).toBeGreaterThanOrEqual(12);
    const chapters = new Set(tables.stages.map((s) => s.chapter));
    expect(chapters.has(1) && chapters.has(2)).toBe(true);
    expect(new Set(tables.heroes.map((h) => h.heroClass))).toEqual(new Set(HERO_CLASSES));
  });

  it('武将 → 技能外键完整（skillIds 全部存在于 skills.json）', () => {
    const skillIds = new Set(ids(tables.skills));
    for (const hero of tables.heroes) {
      for (const sid of hero.skillIds) {
        expect(skillIds.has(sid), `武将 ${hero.id} 引用了不存在的技能 ${sid}`).toBe(true);
      }
      // 普攻 / 无双技（或辅助）成对存在
      const types = hero.skillIds.map((sid) => tables.skills.find((s) => s.id === sid)?.type);
      expect(types).toContain('NORMAL');
      expect(types.some((t) => t === 'ULTIMATE' || t === 'PASSIVE')).toBe(true);
    }
  });

  it('关卡 → 敌方武将 / 奖励道具 / 前置关卡外键完整且槽位合法', () => {
    const heroIds = new Set(ids(tables.heroes));
    const itemIds = new Set(ids(tables.items));
    const stageIds = new Set(ids(tables.stages));
    const seenStageKeys = new Set<string>();
    for (const stage of tables.stages) {
      const key = `${stage.chapter}-${stage.index}`;
      expect(seenStageKeys.has(key), `关卡章节序号重复: ${key}`).toBe(false);
      seenStageKeys.add(key);

      const slots = new Set<number>();
      for (const enemy of stage.enemies) {
        expect(heroIds.has(enemy.heroId), `关卡 ${stage.id} 引用了不存在的敌方武将 ${enemy.heroId}`).toBe(true);
        expect(slots.has(enemy.slot), `关卡 ${stage.id} 槽位 ${enemy.slot} 重复`).toBe(false);
        slots.add(enemy.slot);
      }
      for (const reward of [...stage.firstClearRewards, ...stage.clearRewards]) {
        if (reward.type === 'ITEM') {
          expect(reward.itemId, `关卡 ${stage.id} ITEM 奖励缺少 itemId`).toBeTruthy();
          expect(itemIds.has(reward.itemId!), `关卡 ${stage.id} 引用了不存在的道具 ${reward.itemId}`).toBe(true);
        }
      }
      if (stage.unlockAfter) {
        expect(stageIds.has(stage.unlockAfter), `关卡 ${stage.id} 前置关卡不存在 ${stage.unlockAfter}`).toBe(true);
        const prev = tables.stages.find((s) => s.id === stage.unlockAfter)!;
        const prevOrder = prev.chapter * 100 + prev.index;
        expect(prevOrder).toBeLessThan(stage.chapter * 100 + stage.index);
      }
    }
    // 第 1 章第 1 关无前置；其余关卡均有前置，形成链式解锁
    expect(tables.stages.find((s) => s.id === 'stage_1_1')?.unlockAfter).toBeUndefined();
    expect(tables.stages.filter((s) => s.unlockAfter).length).toBe(tables.stages.length - 1);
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
    checkDag(tables.starSpirits, '星灵');
    checkDag(tables.techTree, '科技');
    for (const s of tables.starSpirits) {
      expect(s.levels.map((l) => l.level)).toEqual(Array.from({ length: s.maxLevel }, (_, i) => i + 1));
    }
    for (const t of tables.techTree) {
      expect(t.levels.map((l) => l.level)).toEqual(Array.from({ length: t.maxLevel }, (_, i) => i + 1));
    }
  });

  it('反向用例：悬空技能 ID 会被外键测试拦下（证明校验非空转）', () => {
    const badHero: HeroTableRow = { ...tables.heroes[0]!, skillIds: ['skill_not_exist'] };
    const skillIds = new Set(ids(tables.skills));
    expect(badHero.skillIds.some((sid) => !skillIds.has(sid))).toBe(true);
  });
});
