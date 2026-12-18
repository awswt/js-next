import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  HeroDesignCardsFileSchema,
  HeroTableFileSchema,
  type HeroDesignCard,
  type HeroTableRow,
} from '../index.js';

const here = dirname(fileURLToPath(import.meta.url));
const SEED_DIR = resolve(here, '../../../../data/tables/seed');

const heroes: HeroTableRow[] = HeroTableFileSchema.parse(
  JSON.parse(readFileSync(resolve(SEED_DIR, 'heroes.json'), 'utf8')),
);
const cards: HeroDesignCard[] = HeroDesignCardsFileSchema.parse(
  JSON.parse(readFileSync(resolve(SEED_DIR, 'hero-design-cards.json'), 'utf8')),
);

describe('Phase 0 hero-design-cards.json 单一事实源校验', () => {
  it('与 heroes.json 395 名武将主键/姓名/品阶/阵营 1-to-1 对齐', () => {
    expect(cards).toHaveLength(heroes.length);
    expect(cards).toHaveLength(395);
    for (let i = 0; i < heroes.length; i += 1) {
      expect(cards[i]!.heroId).toBe(heroes[i]!.id);
      expect(cards[i]!.name).toBe(heroes[i]!.name);
      expect(cards[i]!.quality).toBe(heroes[i]!.quality);
      expect(cards[i]!.faction).toBe(heroes[i]!.faction);
    }
  });

  it('70 名 RED + GOD 武将全部具备 cutinView 与 cutinStingId', () => {
    const redGod = cards.filter((c) => c.quality === 'RED' || c.quality === 'GOD');
    expect(redGod).toHaveLength(70);
    for (const c of redGod) {
      expect(c.cutinView).toBeTruthy();
      expect(c.audioProfile.cutinStingId).toBeTruthy();
    }
  });

  it('所有女将具备非空 hosiery / footwear 且剪影记忆点唯一，男将为 null', () => {
    const females = cards.filter((c) => c.genderProfile === 'FEMALE');
    const males = cards.filter((c) => c.genderProfile === 'MALE');
    expect(females.length).toBeGreaterThan(0);
    expect(females.length + males.length).toBe(395);
    const hooks = new Set<string>();
    for (const f of females) {
      expect(f.hosiery).toBeTruthy();
      expect(f.footwear).toBeTruthy();
      expect(hooks.has(f.silhouetteHook)).toBe(false);
      hooks.add(f.silhouetteHook);
    }
    for (const m of males) {
      expect(m.hosiery).toBeNull();
      expect(m.footwear).toBeNull();
    }
  });
});
