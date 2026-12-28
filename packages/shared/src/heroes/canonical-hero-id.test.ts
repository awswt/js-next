import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  HERO_GID_REMAP,
  HERO_TEMPLATE_ID_REMAP,
  HeroTableFileSchema,
  canonicalizeGeneralUpgradeId,
  canonicalizeHeroCurrencyId,
  canonicalizeHeroGid,
  canonicalizeHeroTemplateId,
  canonicalizeHeroTemplateNumericId,
  isLegacyHeroTemplateId,
  type HeroTableRow,
} from '../index.js';

const here = dirname(fileURLToPath(import.meta.url));
const SEED_DIR = resolve(here, '../../../../data/tables/seed');

interface DedupeMapEntry {
  oldId: string;
  oldGid: number | null;
  name: string;
  quality: string;
  canonicalId: string;
  canonicalGid: number;
  reason: string;
}

const dedupeMap = JSON.parse(readFileSync(resolve(SEED_DIR, 'hero-dedupe-map.json'), 'utf8')) as {
  entries: DedupeMapEntry[];
  removedSkills: string[];
};
const heroes: HeroTableRow[] = HeroTableFileSchema.parse(
  JSON.parse(readFileSync(resolve(SEED_DIR, 'heroes.json'), 'utf8')),
);
const skills = JSON.parse(readFileSync(resolve(SEED_DIR, 'skills.json'), 'utf8')) as Array<{
  id: string;
}>;

describe('Stage-5 hero dedupe invariants', () => {
  it('dedupe map JSON and shared runtime remap tables stay in sync', () => {
    expect(dedupeMap.entries).toHaveLength(27);
    expect(Object.keys(HERO_TEMPLATE_ID_REMAP)).toHaveLength(27);
    expect(dedupeMap.entries.map((entry) => [entry.oldId, entry.canonicalId])).toEqual(
      Object.entries(HERO_TEMPLATE_ID_REMAP),
    );
    const dirtyEntries = dedupeMap.entries.filter((entry) => entry.oldGid !== null);
    expect(dirtyEntries).toHaveLength(15);
    const dirtyFromMap = dirtyEntries
      .map((entry) => [entry.oldGid, entry.canonicalGid] as const)
      .sort((a, b) => (a[0] ?? 0) - (b[0] ?? 0));
    const dirtyFromTs = Object.entries(HERO_GID_REMAP)
      .map(([gid, canonical]) => [Number(gid), canonical] as const)
      .sort((a, b) => a[0] - b[0]);
    expect(dirtyFromMap).toEqual(dirtyFromTs);
    for (const entry of dedupeMap.entries) {
      expect(entry.oldId).not.toBe(entry.canonicalId);
      expect(entry.canonicalId).toBe(`hero_gen_${entry.canonicalGid}`);
      expect(entry.reason.trim().length).toBeGreaterThan(0);
    }
  });

  it('heroes.json has 421 unique rows with no legacy ids, no placeholder names and no same-name+quality collisions', () => {
    expect(heroes).toHaveLength(421);
    const ids = heroes.map((hero) => hero.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const id of ids) {
      expect(isLegacyHeroTemplateId(id), id).toBe(false);
    }
    const removedIds = dedupeMap.entries.map((entry) => entry.oldId);
    for (const removedId of removedIds) {
      expect(ids, removedId).not.toContain(removedId);
    }
    const nameAndQuality = new Set<string>();
    for (const hero of heroes) {
      expect(hero.name.trim(), hero.id).not.toBe('？？？');
      const key = `${hero.name}::${hero.quality}`;
      expect(nameAndQuality.has(key), `${hero.id} ${key}`).toBe(false);
      nameAndQuality.add(key);
    }
    for (const entry of dedupeMap.entries) {
      expect(ids, entry.canonicalId).toContain(entry.canonicalId);
    }
  });

  it('keeps all 27 legitimately same-name groups only as cross-quality pairs', () => {
    const byName = new Map<string, HeroTableRow[]>();
    for (const hero of heroes) {
      const group = byName.get(hero.name) ?? [];
      group.push(hero);
      byName.set(hero.name, group);
    }
    const duplicateGroups = [...byName.values()].filter((group) => group.length > 1);
    expect(duplicateGroups).toHaveLength(27);
    for (const group of duplicateGroups) {
      expect(group).toHaveLength(2);
      expect(new Set(group.map((hero) => hero.quality)).size).toBe(2);
    }
    expect(byName.get('关羽')?.map((hero) => hero.id)).toEqual(
      expect.arrayContaining(['hero_gen_64', 'hero_gen_67']),
    );
    expect(byName.get('孙尚香')?.map((hero) => hero.id)).toEqual(
      expect.arrayContaining(['hero_gen_83', 'hero_gen_3003']),
    );
    expect(byName.get('普贤真人')?.map((hero) => hero.id)).toEqual(
      expect.arrayContaining(['hero_gen_1112', 'hero_gen_1244']),
    );
  });

  it('removes obsolete seed/dirty skills from skills.json', () => {
    const skillIds = new Set(skills.map((skill) => skill.id));
    expect(skillIds.size).toBe(skills.length);
    for (const removedSkill of dedupeMap.removedSkills) {
      expect(skillIds.has(removedSkill), removedSkill).toBe(false);
    }
  });

  it('canonicalization helpers preserve shape and idempotence', () => {
    expect(canonicalizeHeroTemplateId('hero_guanyu')).toBe('hero_gen_67');
    expect(canonicalizeHeroTemplateId('hero_gen_67')).toBe('hero_gen_67');
    expect(canonicalizeHeroTemplateNumericId('hero_gen_249')).toBe('hero_gen_256');
    expect(canonicalizeHeroTemplateNumericId('hero_gen_278')).toBe('hero_gen_1119');
    expect(canonicalizeHeroTemplateNumericId('hero_gen_3003')).toBe('hero_gen_3003');
    expect(canonicalizeHeroTemplateNumericId('hero_gen_256')).toBe('hero_gen_256');
    expect(canonicalizeHeroGid(231)).toBe(39);
    expect(canonicalizeHeroGid(67)).toBe(67);
    expect(canonicalizeGeneralUpgradeId('general_2018')).toBe('general_1107');
    expect(canonicalizeGeneralUpgradeId('2021')).toBe('1112');
    expect(canonicalizeGeneralUpgradeId('general_67')).toBe('general_67');
    expect(canonicalizeGeneralUpgradeId('general_abc')).toBe('general_abc');
    expect(canonicalizeHeroCurrencyId('hero:hero_guanyu')).toBe('hero:hero_gen_67');
    expect(canonicalizeHeroCurrencyId('hero_fragment:hero_gen_249')).toBe(
      'hero_fragment:hero_gen_256',
    );
    expect(canonicalizeHeroCurrencyId('hero:hero_shard_1')).toBe('hero:hero_shard_1');
    expect(isLegacyHeroTemplateId('hero_sunshangxiang')).toBe(true);
    expect(isLegacyHeroTemplateId('hero_gen_3003')).toBe(false);
  });
});
