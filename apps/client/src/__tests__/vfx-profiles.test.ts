import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  HERO_VFX_PROFILES,
  QUALITY_PARTICLE_BUDGET,
  getHeroVfxProfile,
  type HeroVfxProfile,
} from '../scenes/battle/vfx/hero-vfx-profiles';

interface DesignCard {
  heroId: string;
  quality: 'BLUE' | 'PURPLE' | 'GOLD' | 'RED' | 'GOD';
  weaponFamily: string;
  faction: string;
}

const DESIGN_CARDS_PATH = resolve(
  __dirname,
  '../../../../data/tables/seed/hero-design-cards.json',
);
const VFX_SOURCE_PATH = resolve(
  __dirname,
  '../scenes/battle/vfx/hero-vfx-profiles.ts',
);

const designCards: DesignCard[] = JSON.parse(readFileSync(DESIGN_CARDS_PATH, 'utf-8'));

describe('Phase 4 T-05: 395 Explicit Hero VFX Profiles', () => {
  it('covers all 395 heroes explicitly from hero-design-cards.json', () => {
    expect(designCards).toHaveLength(395);
    expect(Object.keys(HERO_VFX_PROFILES)).toHaveLength(395);

    for (const card of designCards) {
      const explicit = HERO_VFX_PROFILES[card.heroId];
      expect(explicit, `Missing explicit VFX profile for ${card.heroId}`).toBeDefined();
      expect(explicit!.templateId).toBe(card.heroId);
      expect(explicit!.quality).toBe(card.quality);
      expect(explicit!.weaponFamily).toBe(card.weaponFamily);
      expect(explicit!.particleBudget).toBe(QUALITY_PARTICLE_BUDGET[card.quality]);
      expect(getHeroVfxProfile(card.heroId)).toBe(explicit);
      // Passing arbitrary skill names must not alter the explicit profile (no regex branching)
      expect(getHeroVfxProfile(card.heroId, '天罚雷霆火炎箭盾')).toBe(explicit);
    }
  });

  it('contains zero Chinese skill-name regex branches in hero-vfx-profiles.ts', () => {
    const src = readFileSync(VFX_SOURCE_PATH, 'utf-8');
    expect(src).not.toMatch(/\/[^/\n]*[\u4e00-\u9fff][^/\n]*\/\.test\s*\(/);
    expect(src).not.toMatch(/new RegExp\(/);
  });

  it('produces 395 unique full profile tuples and 395 unique 8-field core tuples', () => {
    const fullTuples = new Set<string>();
    const coreTuples = new Set<string>();

    for (const card of designCards) {
      const p: HeroVfxProfile = getHeroVfxProfile(card.heroId);
      const coreKey = JSON.stringify([
        p.normalKind,
        p.ultKind,
        p.outerHex,
        p.midHex,
        p.hotHex,
        p.sigilStyle,
        p.ultTrauma,
        p.cameraZoom,
      ]);
      const fullKey = JSON.stringify([
        p.normalKind,
        p.ultKind,
        p.outerHex,
        p.midHex,
        p.hotHex,
        p.accentHex,
        p.sigilStyle,
        p.ultTrauma,
        p.cameraZoom,
        p.particleBudget,
        p.timingOffsetMs,
      ]);
      coreTuples.add(coreKey);
      fullTuples.add(fullKey);
    }

    expect(coreTuples.size).toBe(395);
    expect(fullTuples.size).toBe(395);
  });

  it('differentiates adjacent same-tier same-family heroes in at least 2 attributes', () => {
    const groups = new Map<string, HeroVfxProfile[]>();
    for (const card of designCards) {
      const key = `${card.quality}::${card.weaponFamily}`;
      const list = groups.get(key) ?? [];
      list.push(getHeroVfxProfile(card.heroId));
      groups.set(key, list);
    }

    const keys: Array<keyof HeroVfxProfile> = [
      'normalKind',
      'ultKind',
      'outerHex',
      'midHex',
      'hotHex',
      'accentHex',
      'sigilStyle',
      'ultTrauma',
      'cameraZoom',
      'timingOffsetMs',
    ];

    for (const [groupKey, list] of groups.entries()) {
      for (let i = 0; i < list.length - 1; i += 1) {
        const a = list[i]!;
        const b = list[i + 1]!;
        const diffCount = keys.filter((k) => a[k] !== b[k]).length;
        expect(
          diffCount,
          `Adjacent ${groupKey} heroes ${a.templateId} & ${b.templateId} differ in only ${diffCount} attrs`,
        ).toBeGreaterThanOrEqual(2);
      }
    }
  });

  it('differentiates previously overlapping 13 core GOLD+ normalKinds', () => {
    // Former heavy_cleave x3: guanyu, lvbu, zhangfei
    const guanyu = getHeroVfxProfile('hero_guanyu');
    const lvbu = getHeroVfxProfile('hero_lvbu');
    const zhangfei = getHeroVfxProfile('hero_zhangfei');
    expect(new Set([guanyu.normalKind, lvbu.normalKind, zhangfei.normalKind]).size).toBe(3);

    // Former thunder_strike x2: caocao, zhangliao
    const caocao = getHeroVfxProfile('hero_caocao');
    const zhangliao = getHeroVfxProfile('hero_zhangliao');
    expect(caocao.normalKind).not.toBe(zhangliao.normalKind);

    // Former arrow_bolt x2: huangzhong, sunshangxiang
    const huangzhong = getHeroVfxProfile('hero_huangzhong');
    const sunshangxiang = getHeroVfxProfile('hero_sunshangxiang');
    expect(huangzhong.normalKind).not.toBe(sunshangxiang.normalKind);
  });

  it('falls back cleanly to default profile for unknown template IDs', () => {
    const fallback = getHeroVfxProfile('hero_unknown_9999');
    expect(fallback.templateId).toBe('hero_main');
  });
});
