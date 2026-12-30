import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  WP15_PRESET_LEVEL,
  WP15_PRESET_POOL_SIZE,
  WP15_PRESET_STAR,
  Wp15SocialSeedSchema,
} from './wp15-social.schema.js';

const here = dirname(fileURLToPath(import.meta.url));
const SEED_DIR = resolve(here, '../../../../data/tables/seed');

describe('WP15 提取结果 wp15-pvp-social.json 契约', () => {
  const raw: unknown = JSON.parse(
    readFileSync(resolve(SEED_DIR, 'wp15-pvp-social.json'), 'utf8'),
  );

  it('六张原表行数真实写入 meta.tableCounts 且通过结构校验', () => {
    const seed = Wp15SocialSeedSchema.parse(raw);
    expect(seed.meta.tableCounts).toEqual({
      hero_statue_bonuss: 4,
      icon_templates: 2,
      preset_duel_generals: 81,
      battle_value_categorys: 8,
      battle_value_ranks: 8,
      battle_values: 110,
    });
    expect(seed.heroStatueBonuses).toHaveLength(4);
    expect(seed.iconTemplates).toHaveLength(2);
    expect(seed.presetDuelGenerals).toHaveLength(WP15_PRESET_POOL_SIZE);
    expect(seed.valueCategories).toHaveLength(8);
    expect(seed.battleValues).toHaveLength(110);
  });

  it('预设池 81 条均为固定 60 级 6 星且包含全部原始主键', () => {
    const seed = Wp15SocialSeedSchema.parse(raw);
    const ids = seed.presetDuelGenerals.map((item) => item.id).sort((a, b) => a - b);
    expect(ids).toEqual(Array.from({ length: 81 }, (_, index) => index + 1));
    for (const item of seed.presetDuelGenerals) {
      expect(item.level).toBe(WP15_PRESET_LEVEL);
      expect(item.star).toBe(WP15_PRESET_STAR);
      expect(item.name.length).toBeGreaterThan(0);
    }
  });

  it('8 类战力构成合并原表 8 档阈值，4 档雕像奖励均来自 hero_statue_bonuss', () => {
    const seed = Wp15SocialSeedSchema.parse(raw);
    expect(seed.valueCategories.map((item) => item.key)).toEqual([
      'startech',
      'equipment',
      'spirit',
      'recruit',
      'artifact',
      'amulet',
      'divinestar',
      'armystar',
    ]);
    expect(seed.valueCategories[0]?.thresholds).toEqual({ b: 0.4, a: 0.7, s: 1 });
    expect(seed.valueCategories[1]?.thresholds).toEqual({ b: 0.3, a: 0.6, s: 0.9 });
    // ref: js-origin/extracted/tables/device/hero_statue_bonuss.json（ZigZag 已解码：id 1..4，buildingId 137..140，param1 15）
    expect(seed.heroStatueBonuses.map((item) => [item.id, item.buildingId, item.param1])).toEqual([
      [1, 137, 15],
      [2, 138, 15],
      [3, 139, 15],
      [4, 140, 15],
    ]);
  });
});
