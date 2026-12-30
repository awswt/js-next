import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import type { HeroState } from '@js/shared';
import {
  ASCENSION_TIERS,
  HERO_ART_ALIASES,
  HERO_VISUAL_CATALOG,
  PRODUCED_CUTIN_ART_IDS,
  PRODUCED_TIERED_ART_IDS,
  buildHeroDisplayList,
  getFactionTheme,
  getHeroAvatarUrl,
  getHeroCutinUrl,
  getHeroPortraitUrl,
  getHeroPortraitUrlForTier,
  getProtagonistFormPortraitUrl,
  getUnlockedAscensionTier,
} from '../assets/hero-visuals';
import { BUILT_HERO_GLB_IDS, getHeroGlbAssetId } from '../scenes/battle/hero3d/HeroGlbCache';

const CLIENT_SRC_DIR = path.resolve(__dirname, '..');
const DESIGN_CARDS_PATH = path.resolve(
  CLIENT_SRC_DIR,
  '../../../data/tables/seed/hero-design-cards.json',
);

function walkSourceFiles(dir: string, out: string[] = []): string[] {
  let entries: fs.Dirent[];
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch (err) {
    // 本地历史遗留且无法读取的目录（EPERM/EACCES，不参与源码交付）跳过扫描
    const code = (err as NodeJS.ErrnoException).code;
    if (code === 'EPERM' || code === 'EACCES') return out;
    throw err;
  }
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === '__tests__' || entry.name === 'node_modules') continue;
      walkSourceFiles(full, out);
    } else if (/\.(ts|tsx|css)$/.test(entry.name)) {
      out.push(full);
    }
  }
  return out;
}

function makeOwnedHero(overrides: Partial<HeroState>): HeroState {
  return {
    id: 'h-1',
    templateId: 'hero_main',
    name: '云策',
    title: '天命之子',
    quality: 'GOD',
    faction: 'SHEN',
    heroClass: 'WARRIOR',
    level: 12,
    star: 5,
    exp: 0,
    isMainHero: true,
    equipment: {},
    amuletId: null,
    skillIds: ['skill_main_normal', 'skill_main_ult'],
    stats: {
      hp: 2500,
      atk: 320,
      def: 150,
      speed: 125,
      critRate: 0.15,
      critDamage: 1.7,
      dodgeRate: 0.08,
      blockRate: 0.06,
      dmgBonus: 0,
      dmgReduction: 0,
      initRage: 0,
    },
    ...overrides,
  };
}

describe('hero-visuals (F-01 & F-02 anti-borrowing)', () => {
  it('覆盖全量 421 名武将并绑定 hero-design-cards.json 权威字段（零正则猜性别）', () => {
    expect(HERO_VISUAL_CATALOG).toHaveLength(421);

    const heroVisualsSource = fs.readFileSync(
      path.join(CLIENT_SRC_DIR, 'assets/hero-visuals.ts'),
      'utf8',
    );
    expect(heroVisualsSource).not.toContain('FEMALE_HINT_RE');
    expect(heroVisualsSource).not.toContain('resolveArtKey');
    expect(heroVisualsSource).not.toContain('artHueRotate');

    const rawCards = JSON.parse(fs.readFileSync(DESIGN_CARDS_PATH, 'utf8')) as Array<{
      heroId: string;
      genderProfile: string;
      weaponFamily: string;
      quality: string;
      faction: string;
      silhouetteHook: string;
    }>;
    const cardById = new Map(rawCards.map((c) => [c.heroId, c]));
    expect(rawCards).toHaveLength(421);

    for (const entry of HERO_VISUAL_CATALOG) {
      const card = cardById.get(entry.templateId);
      expect(card).toBeDefined();
      expect(entry.genderProfile).toBe(card!.genderProfile);
      expect(entry.weaponFamily).toBe(card!.weaponFamily);
      expect(entry.quality).toBe(card!.quality);
      expect(entry.faction).toBe(card!.faction);
      expect(entry.silhouetteHook).toBe(card!.silhouetteHook);
    }
  });

  it('全量 421 名武将：394 名自有美术零借图，27 名补录同名武将显式复用同名基准武将，未知武将严格返回 null', () => {
    const seenPortraits = new Set<string>();
    const seenAvatars = new Set<string>();
    const seenCutins = new Set<string>();
    const entryById = new Map(HERO_VISUAL_CATALOG.map((e) => [e.templateId, e]));
    let producedCount = 0;
    let cutinCount = 0;
    let aliasedCount = 0;

    for (const entry of HERO_VISUAL_CATALOG) {
      const portrait = getHeroPortraitUrl(entry.templateId);
      const avatar = getHeroAvatarUrl(entry.templateId);
      const cutin = getHeroCutinUrl(entry.templateId);

      if (PRODUCED_TIERED_ART_IDS.has(entry.templateId)) {
        producedCount += 1;
        expect(entry.hasPortrait).toBe(true);
        expect(portrait).toBe(`/anime-heroes/portraits/${entry.templateId}_t1.webp`);
        expect(getHeroPortraitUrlForTier(entry.templateId, 1)).toBe(
          `/anime-heroes/portraits/${entry.templateId}_t1.webp`,
        );
        expect(getHeroPortraitUrlForTier(entry.templateId, 2)).toBe(
          `/anime-heroes/portraits/${entry.templateId}_t2.webp`,
        );
        expect(getHeroPortraitUrlForTier(entry.templateId, 3)).toBe(
          `/anime-heroes/portraits/${entry.templateId}_t3.webp`,
        );
        expect(avatar).toBe(`/anime-heroes/avatars/${entry.templateId}.webp`);
        expect(seenPortraits.has(portrait!)).toBe(false);
        expect(seenAvatars.has(avatar!)).toBe(false);
        seenPortraits.add(portrait!);
        seenAvatars.add(avatar!);

        if (PRODUCED_CUTIN_ART_IDS.has(entry.templateId)) {
          cutinCount += 1;
          expect(cutin).toBe(`/anime-heroes/cutins/${entry.templateId}.webp`);
          expect(seenCutins.has(cutin!)).toBe(false);
          seenCutins.add(cutin!);
        } else {
          expect(cutin).toBeNull();
        }
      } else {
        // Stage-5 去重收口：27 名跨品质同名补录武将通过显式别名表复用同名基准武将美术
        aliasedCount += 1;
        const targetId = HERO_ART_ALIASES[entry.templateId];
        expect(targetId).toBeTruthy();
        expect(PRODUCED_TIERED_ART_IDS.has(targetId!)).toBe(true);
        expect(entryById.get(targetId!)?.name).toBe(entry.name);
        expect(entry.hasPortrait).toBe(true);
        expect(portrait).toBe(`/anime-heroes/portraits/${targetId}_t1.webp`);
        expect(getHeroPortraitUrlForTier(entry.templateId, 2)).toBe(
          `/anime-heroes/portraits/${targetId}_t2.webp`,
        );
        expect(avatar).toBe(`/anime-heroes/avatars/${targetId}.webp`);
        expect(cutin).toBe(
          PRODUCED_CUTIN_ART_IDS.has(targetId!) ? `/anime-heroes/cutins/${targetId}.webp` : null,
        );
      }
    }

    expect(producedCount).toBe(394);
    expect(cutinCount).toBe(70);
    expect(aliasedCount).toBe(27);
    // 未知 ID 严禁回退 hero_main
    expect(getHeroPortraitUrl('unknown_id')).toBeNull();
    expect(getHeroAvatarUrl('unknown_id')).toBeNull();
    expect(getHeroCutinUrl('unknown_id')).toBeNull();
    // 男女主角四形态独立 2D 立绘均真实存在
    for (const heroId of ['hero_main', 'hero_main_female']) {
      for (const formId of ['1001', '1002', '1003', '1004']) {
        const url = getProtagonistFormPortraitUrl(heroId, formId);
        expect(url).toBe(`/anime-heroes/portraits/${heroId}_form_${formId}.webp`);
        expect(fs.existsSync(path.resolve(__dirname, '../../public', url!.slice(1))), url!).toBe(true);
      }
    }
  });

  it('apps/client/src 源码中零 hue-rotate 与零 artHueRotate', () => {
    const files = walkSourceFiles(CLIENT_SRC_DIR);
    const violations: string[] = [];
    for (const file of files) {
      const content = fs.readFileSync(file, 'utf8');
      if (content.includes('hue-rotate') || content.includes('artHueRotate')) {
        violations.push(path.relative(CLIENT_SRC_DIR, file));
      }
    }
    expect(violations).toEqual([]);
  });

  it('HeroGlbCache.getHeroGlbAssetId 严禁为非 hero_main 武将回退 hero_main（仅 27 名同名补录别名复用基准）', () => {
    expect(getHeroGlbAssetId('hero_main')).toBe('hero_main');
    for (const entry of HERO_VISUAL_CATALOG) {
      const assetId = getHeroGlbAssetId(entry.templateId);
      const aliasTarget = HERO_ART_ALIASES[entry.templateId];
      if (BUILT_HERO_GLB_IDS.has(entry.templateId)) {
        expect(assetId).toBe(entry.templateId);
      } else if (aliasTarget && BUILT_HERO_GLB_IDS.has(aliasTarget)) {
        expect(assetId).toBe(entry.templateId);
        expect(assetId).not.toBe('hero_main');
      } else {
        expect(assetId).toBeNull();
        expect(assetId).not.toBe('hero_main');
      }
    }
    expect(BUILT_HERO_GLB_IDS.has('hero_gen_2')).toBe(true);
    expect(getHeroGlbAssetId('hero_gen_2')).toBe('hero_gen_2');
    expect(getHeroGlbAssetId('unknown_hero_999')).toBeNull();
  });

  it('合并已拥有武将并按主角首位、已拥有优先排序，同时动态接纳扩展武将且不借图', () => {
    const owned: HeroState[] = [
      makeOwnedHero({
        id: 'h-zy',
        templateId: 'hero_gen_69',
        name: '赵云',
        faction: 'SHU',
        isMainHero: false,
        level: 18,
      }),
      makeOwnedHero({
        id: 'h-nezha',
        templateId: 'hero_gen_2',
        name: '哪吒',
        title: '莲花太子',
        faction: 'SHEN',
        heroClass: 'WARRIOR',
        isMainHero: false,
        level: 22,
      }),
      makeOwnedHero({
        id: 'h-custom',
        templateId: 'hero_custom_999',
        name: '神秘仙将',
        title: '云海客',
        faction: 'SHEN',
        heroClass: 'STRATEGIST',
        isMainHero: false,
        level: 30,
      }),
      makeOwnedHero({ id: 'h-main', templateId: 'hero_main', level: 20 }),
    ];

    const list = buildHeroDisplayList(owned);
    expect(list).toHaveLength(HERO_VISUAL_CATALOG.length + 1);
    expect(list[0]?.templateId).toBe('hero_main');
    expect(list[0]?.owned).toBe(true);
    expect(list[0]?.level).toBe(20);
    expect(list[0]?.portraitUrl).toBe('/anime-heroes/portraits/hero_main_t1.webp');

    const nezha = list.find((item) => item.templateId === 'hero_gen_2');
    expect(nezha).toBeDefined();
    expect(nezha?.owned).toBe(true);
    expect(nezha?.level).toBe(22);
    expect(nezha?.catalog.name).toBe('哪吒');
    expect(nezha?.hasPortrait).toBe(true);
    expect(nezha?.portraitUrl).toBe('/anime-heroes/portraits/hero_gen_2_t1.webp');
    expect(nezha?.avatarUrl).toBe('/anime-heroes/avatars/hero_gen_2.webp');

    const custom = list.find((item) => item.templateId === 'hero_custom_999');
    expect(custom?.owned).toBe(true);
    expect(custom?.level).toBe(30);
    expect(custom?.portraitUrl).toBeNull();
    expect(custom?.avatarUrl).toBeNull();
  });

  it('五大阵营均返回完整的星穹渐变与粒子配色', () => {
    for (const faction of ['SHEN', 'SHU', 'WEI', 'WU', 'QUN'] as const) {
      const theme = getFactionTheme(faction);
      expect(theme.key).toBe(faction);
      expect(theme.stageGradient).toContain('radial-gradient');
      expect(theme.accentHex).toMatch(/^#[0-9a-f]{6}$/i);
    }
  });

  it('三阶突破形态按星级正确解锁并解析 t1/t2/t3 立绘路径', () => {
    expect(ASCENSION_TIERS).toHaveLength(3);
    expect(getUnlockedAscensionTier(1)).toBe(1);
    expect(getUnlockedAscensionTier(3)).toBe(2);
    expect(getUnlockedAscensionTier(5)).toBe(3);
    expect(getHeroPortraitUrlForTier('hero_gen_99', 1)).toBe('/anime-heroes/portraits/hero_gen_99_t1.webp');
    expect(getHeroPortraitUrlForTier('hero_gen_99', 2)).toBe('/anime-heroes/portraits/hero_gen_99_t2.webp');
    expect(getHeroPortraitUrlForTier('hero_gen_99', 3)).toBe('/anime-heroes/portraits/hero_gen_99_t3.webp');
  });
});
