import { describe, expect, it } from 'vitest';
import type { HeroState } from '@js/shared';
import {
  ASCENSION_TIERS,
  HERO_VISUAL_CATALOG,
  buildHeroDisplayList,
  getFactionTheme,
  getHeroAvatarUrl,
  getHeroCutinUrl,
  getHeroPortraitUrl,
  getHeroPortraitUrlForTier,
  getUnlockedAscensionTier,
} from '../assets/hero-visuals';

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

describe('hero-visuals', () => {
  it('覆盖全部 13 位核心种子武将并解析规范二次元 WebP 路径', () => {
    expect(HERO_VISUAL_CATALOG).toHaveLength(13);
    expect(getHeroPortraitUrl('hero_main')).toBe('/anime-heroes/portraits/hero_main.webp');
    expect(getHeroAvatarUrl('hero_zhaoyun')).toBe('/anime-heroes/avatars/hero_zhaoyun.webp');
    expect(getHeroCutinUrl('hero_diaochan')).toBe('/anime-heroes/cutins/hero_diaochan.webp');
    // 未知 ID 自动平滑回退主角，避免裂图
    expect(getHeroPortraitUrl('unknown_id')).toBe('/anime-heroes/portraits/hero_main.webp');
  });

  it('合并已拥有武将并按主角首位、已拥有优先排序，同时动态接纳扩展武将', () => {
    const owned: HeroState[] = [
      makeOwnedHero({
        id: 'h-zy',
        templateId: 'hero_zhaoyun',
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
        faction: 'WU',
        heroClass: 'WARRIOR',
        isMainHero: false,
        level: 22,
      }),
      makeOwnedHero({ id: 'h-main', templateId: 'hero_main', level: 20 }),
    ];

    const list = buildHeroDisplayList(owned);
    expect(list).toHaveLength(14);
    expect(list[0]?.templateId).toBe('hero_main');
    expect(list[0]?.owned).toBe(true);
    expect(list[0]?.level).toBe(20);
    // 已拥有的扩展武将（哪吒）也能动态接入且保留真实等级
    const nezha = list.find((item) => item.templateId === 'hero_gen_2');
    expect(nezha).toBeDefined();
    expect(nezha?.owned).toBe(true);
    expect(nezha?.level).toBe(22);
    expect(nezha?.catalog.name).toBe('哪吒');
    expect(nezha?.portraitUrl).toMatch(/^\/anime-heroes\/portraits\/hero_.*\.webp$/);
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
    expect(getHeroPortraitUrlForTier('hero_diaochan', 1)).toBe('/anime-heroes/portraits/hero_diaochan.webp');
    expect(getHeroPortraitUrlForTier('hero_diaochan', 2)).toBe('/anime-heroes/portraits/hero_diaochan_t2.webp');
    expect(getHeroPortraitUrlForTier('hero_diaochan', 3)).toBe('/anime-heroes/portraits/hero_diaochan_t3.webp');
  });
});
