import type { HeroState } from '@js/shared';
import FULL_HERO_CATALOG_RAW from './full-hero-catalog.generated.json';
import HERO_ART_ALIASES_RAW from './hero-art-aliases.generated.json';
import HERO_DESIGN_CARDS_RAW from './hero-design-cards.generated.json';
import PRODUCED_ART_IDS_RAW from './hero-produced-art-ids.generated.json';

export type FactionKey = 'SHEN' | 'SHU' | 'WEI' | 'WU' | 'QUN';
export type HeroQualityKey = 'GOD' | 'RED' | 'GOLD' | 'PURPLE' | 'BLUE';
export type HeroClassKey = 'WARRIOR' | 'GUARDIAN' | 'STRATEGIST' | 'ARCHER' | 'SUPPORT';
export type GenderProfile = 'FEMALE' | 'MALE';
export type WeaponFamily =
  | 'blade'
  | 'spear'
  | 'halberd'
  | 'bow'
  | 'fan'
  | 'dance'
  | 'twin'
  | 'decree';
export type AscensionTier = 1 | 2 | 3;

export interface AscensionTierMeta {
  tier: AscensionTier;
  label: string;
  subtitle: string;
  unlockRequirement: string;
  auraBoost: number;
  rimTint: string;
  frameAccent: string;
  filterCss: string;
}

/**
 * 全量 394 位已落盘美术武将通用三阶升阶/突破/封神形态体系：
 * - 一阶（初阶战装）：1-2 星
 * - 二阶（升阶华服）：3-4 星（流光羽纹 + 灵气增幅 + 进阶光环）
 * - 三阶（封神觉醒）：5-6 星（炽金神格光轮 + 星穹圣辉 + 觉醒光效）
 */
export const ASCENSION_TIERS: readonly AscensionTierMeta[] = [
  {
    tier: 1,
    label: '初阶',
    subtitle: '战装初现',
    unlockRequirement: '1–2 星解锁',
    auraBoost: 0.34,
    rimTint: 'transparent',
    frameAccent: '#94a3b8',
    filterCss: 'none',
  },
  {
    tier: 2,
    label: '升阶',
    subtitle: '突破华服',
    unlockRequirement: '3–4 星升阶解锁',
    auraBoost: 0.62,
    rimTint: 'rgba(110, 224, 255, 0.28)',
    frameAccent: '#67e8f9',
    filterCss: 'contrast(1.06) saturate(1.12) brightness(1.04)',
  },
  {
    tier: 3,
    label: '封神',
    subtitle: '神格觉醒',
    unlockRequirement: '5–6 星封神解锁',
    auraBoost: 0.92,
    rimTint: 'rgba(250, 212, 118, 0.42)',
    frameAccent: '#fde047',
    filterCss: 'contrast(1.1) saturate(1.2) brightness(1.08) drop-shadow(0 0 18px rgba(250,204,21,0.45))',
  },
];

export function getUnlockedAscensionTier(star: number): AscensionTier {
  if (star >= 5) return 3;
  if (star >= 3) return 2;
  return 1;
}

export interface FactionTheme {
  key: FactionKey;
  label: string;
  elementLabel: string;
  accentHex: string;
  secondaryHex: string;
  stageGradient: string;
  particleHex: string;
  badgeBg: string;
  badgeText: string;
}

export const FACTION_THEMES: Record<FactionKey, FactionTheme> = {
  SHEN: {
    key: 'SHEN',
    label: '神域',
    elementLabel: '星穹 · 天命',
    accentHex: '#f4d382',
    secondaryHex: '#84c9ff',
    stageGradient:
      'radial-gradient(ellipse 75% 75% at 54% 38%, rgba(244, 211, 130, 0.34) 0%, rgba(72, 114, 184, 0.42) 42%, rgba(16, 24, 48, 0.98) 100%)',
    particleHex: '#ffe59c',
    badgeBg: 'rgba(244, 211, 130, 0.16)',
    badgeText: '#fbe6ad',
  },
  SHU: {
    key: 'SHU',
    label: '蜀汉',
    elementLabel: '翠玉 · 清风',
    accentHex: '#63d6b8',
    secondaryHex: '#f0d88b',
    stageGradient:
      'radial-gradient(ellipse 75% 75% at 54% 38%, rgba(99, 214, 184, 0.34) 0%, rgba(30, 95, 110, 0.46) 44%, rgba(11, 28, 40, 0.98) 100%)',
    particleHex: '#8df0d4',
    badgeBg: 'rgba(99, 214, 184, 0.16)',
    badgeText: '#9ef2da',
  },
  WEI: {
    key: 'WEI',
    label: '曹魏',
    elementLabel: '紫微 · 玄雷',
    accentHex: '#b395ff',
    secondaryHex: '#f2ce85',
    stageGradient:
      'radial-gradient(ellipse 75% 75% at 54% 38%, rgba(164, 131, 245, 0.34) 0%, rgba(60, 48, 120, 0.48) 44%, rgba(18, 15, 42, 0.98) 100%)',
    particleHex: '#cbb6ff',
    badgeBg: 'rgba(179, 149, 255, 0.16)',
    badgeText: '#d6c4ff',
  },
  WU: {
    key: 'WU',
    label: '东吴',
    elementLabel: '丹霞 · 赤焰',
    accentHex: '#f58b60',
    secondaryHex: '#ffd782',
    stageGradient:
      'radial-gradient(ellipse 75% 75% at 54% 38%, rgba(245, 139, 96, 0.34) 0%, rgba(134, 48, 56, 0.48) 44%, rgba(38, 15, 24, 0.98) 100%)',
    particleHex: '#ffb58a',
    badgeBg: 'rgba(245, 139, 96, 0.16)',
    badgeText: '#ffc1a3',
  },
  QUN: {
    key: 'QUN',
    label: '群雄',
    elementLabel: '霜华 · 无双',
    accentHex: '#7cc8fa',
    secondaryHex: '#f5a6c7',
    stageGradient:
      'radial-gradient(ellipse 75% 75% at 54% 38%, rgba(124, 200, 250, 0.32) 0%, rgba(47, 72, 118, 0.48) 44%, rgba(14, 21, 42, 0.98) 100%)',
    particleHex: '#b4e0ff',
    badgeBg: 'rgba(124, 200, 250, 0.16)',
    badgeText: '#b8e2ff',
  },
};

export const HERO_CLASS_LABELS: Record<HeroClassKey, string> = {
  WARRIOR: '猛将 · 物理输出',
  GUARDIAN: '护卫 · 前排承伤',
  STRATEGIST: '谋士 · 法术群攻',
  ARCHER: '神射 · 远程暴击',
  SUPPORT: '辅助 · 治疗增益',
};

export const WEAPON_FAMILY_LABELS: Record<WeaponFamily, string> = {
  blade: '刀剑',
  spear: '长枪',
  halberd: '画戟',
  bow: '神弓',
  fan: '羽扇',
  dance: '舞绫',
  twin: '双兵',
  decree: '法旨',
};

export const HERO_QUALITY_META: Record<
  HeroQualityKey,
  { label: string; stars: number; ringHex: string; textHex: string }
> = {
  GOD: { label: '神将', stars: 5, ringHex: '#f5d27a', textHex: '#fce4a6' },
  RED: { label: '赤金', stars: 5, ringHex: '#f27c68', textHex: '#ffb9aa' },
  GOLD: { label: '名将', stars: 4, ringHex: '#e6be6c', textHex: '#f5dc9f' },
  PURPLE: { label: '良将', stars: 4, ringHex: '#b894f6', textHex: '#d9c4ff' },
  BLUE: { label: '英杰', stars: 3, ringHex: '#78bdf2', textHex: '#bae0ff' },
};

export interface HeroSkillMeta {
  id: string;
  name: string;
  kind: '普攻' | '绝技' | '天赋';
  summary: string;
}

export interface HeroVisualCatalogEntry {
  templateId: string;
  name: string;
  title: string;
  faction: FactionKey;
  heroClass: HeroClassKey;
  quality: HeroQualityKey;
  genderProfile: GenderProfile;
  weaponFamily: WeaponFamily;
  silhouetteHook: string;
  weaponLabel: string;
  quote: string;
  bio: string;
  /** 是否有已落盘的专属立绘/头像/特写资产（严禁跨武将借图） */
  hasPortrait: boolean;
  baseStats: {
    hp: number;
    atk: number;
    def: number;
    speed: number;
    critRate: number;
    critDamage: number;
    dodgeRate: number;
    blockRate: number;
  };
  skills: readonly HeroSkillMeta[];
}

/**
 * 早期 13 核心试点过渡集合（Phase 2 全量三阶立绘落盘后已由 PRODUCED_TIERED_ART_IDS 全面取代）。
 */
export const TRANSITION_13_ART_IDS: ReadonlySet<string> = new Set([]);

/**
 * 全量 394 位武将新产线三阶立绘 (`_t1/_t2/_t3.webp`) 与 1:1 头像 (`avatars/<heroId>.webp`) 落盘集合。
 * 由 hero-design-cards.generated.json 权威键驱动，严禁跨武将借图。
 */
export const PRODUCED_TIERED_ART_IDS: ReadonlySet<string> = new Set<string>(
  PRODUCED_ART_IDS_RAW as string[],
);

/** 早期手工 cut-in 随武将 id 规范化保留的索引（质量下降后仍保留已落盘特写）。 */
const PRESERVED_CUTIN_ART_IDS: ReadonlySet<string> = new Set([
  'hero_gen_101',
  'hero_gen_102',
  'hero_gen_77',
  'hero_gen_86',
]);

/** 3003 孙尚香由手写种子美术升级为 GOD，但没有独立落盘的 cut-in 文件。 */
const NO_CUTIN_ART_IDS: ReadonlySet<string> = new Set(['hero_gen_3003']);

/**
 * 已落盘立绘的 70 位宽屏必杀 Cut-in (`cutins/<heroId>.webp`) 落盘集合。
 * 仅统计真实落盘美术的武将，新补录 27 将不伪造特写 URL。
 */
export const PRODUCED_CUTIN_ART_IDS: ReadonlySet<string> = new Set<string>(
  [
    ...Object.entries(HERO_DESIGN_CARDS_RAW as Record<string, { quality: string }>)
      .filter(
        ([id, card]) =>
          (card.quality === 'RED' || card.quality === 'GOD') &&
          (PRODUCED_ART_IDS_RAW as string[]).includes(id) &&
          !NO_CUTIN_ART_IDS.has(id),
      )
      .map(([id]) => id),
    ...PRESERVED_CUTIN_ART_IDS,
  ],
);

const CORE_OVERRIDES: Record<string, { weaponLabel: string; quote: string }> = {
  hero_main: { weaponLabel: '琉璃星穹剑', quote: '云海万千，皆归剑下星芒。' },
  hero_gen_69: { weaponLabel: '龙胆亮银枪', quote: '银枪所指，七进七出未尝一败。' },
  hero_gen_101: { weaponLabel: '八卦白羽扇', quote: '羽扇轻摇，星河万象尽在掌中。' },
  hero_gen_67: { weaponLabel: '青龙偃月刀', quote: '青龙偃月一出，群邪皆俯首。' },
  hero_gen_99: { weaponLabel: '月华流光环', quote: '落英随袖舞，明月照归心。' },
  hero_gen_86: { weaponLabel: '方天画戟', quote: '天下英雄何在，且接我无双一戟。' },
  hero_gen_3003: { weaponLabel: '朱雀赤金弓', quote: '箭如流火，谁敢轻视东吴郡主？' },
  hero_gen_77: { weaponLabel: '赤壁火羽剑', quote: '曲有误，周郎顾；焰既起，万里焦土。' },
  hero_gen_102: { weaponLabel: '倚天玄紫剑', quote: '对酒当歌，紫微星下尽为孤土。' },
  hero_gen_68: { weaponLabel: '丈八玄蛇矛', quote: '燕人张翼德在此，何人敢越雷池一步！' },
  hero_gen_96: { weaponLabel: '落日金雕弓', quote: '宝刀未老，百步穿杨犹在今日。' },
  hero_gen_95: { weaponLabel: '双铁玄雷戟', quote: '只要我尚立于此，便无人能伤主公分毫。' },
  hero_gen_76: { weaponLabel: '逍遥雷弧戟', quote: '疾电奔袭，片刻之间便破敌阵。' },
};

interface CompactDesignCard {
  genderProfile: GenderProfile;
  weaponFamily: WeaponFamily;
  quality: HeroQualityKey;
  faction: FactionKey;
  silhouetteHook: string;
}

const DESIGN_CARDS_BY_ID = HERO_DESIGN_CARDS_RAW as Record<string, CompactDesignCard>;

function defaultWeaponForFamily(weaponFamily: WeaponFamily, faction: FactionKey): string {
  switch (weaponFamily) {
    case 'bow':
      return faction === 'WU' ? '赤焰穿云弓' : '裂穹雕翎弓';
    case 'fan':
      return faction === 'WEI' ? '紫微天枢扇' : '星穹羽扇';
    case 'spear':
      return '龙胆破阵枪';
    case 'halberd':
      return '无双镇岳戟';
    case 'dance':
      return '流光月华绫';
    case 'twin':
      return '玄雷双刃';
    case 'decree':
      return '天命玉符';
    case 'blade':
    default:
      return faction === 'SHEN' ? '天罡破邪剑' : '龙渊斩将刀';
  }
}

function defaultWeaponFamilyForClass(heroClass: HeroClassKey): WeaponFamily {
  if (heroClass === 'ARCHER') return 'bow';
  if (heroClass === 'STRATEGIST') return 'fan';
  if (heroClass === 'SUPPORT') return 'dance';
  if (heroClass === 'GUARDIAN') return 'halberd';
  return 'blade';
}

/**
 * Wave R3-C 补录同名武将的显式美术复用映射（只映射到 394 名已落盘自有美术的同名基准武将）。
 * 未知 ID 不在此表内，依然严格返回 `null`。
 */
export const HERO_ART_ALIASES: Readonly<Record<string, string>> =
  HERO_ART_ALIASES_RAW as Readonly<Record<string, string>>;

export function resolveHeroArtId(templateId: string): string {
  if (Object.prototype.hasOwnProperty.call(HERO_ART_ALIASES, templateId)) {
    return HERO_ART_ALIASES[templateId]!;
  }
  return templateId;
}

const MAIN_HERO_FEMALE_VISUAL_ID = 'hero_main_female';

export function hasHeroArt(templateId: string): boolean {
  const artId = resolveHeroArtId(templateId);
  return (
    artId === MAIN_HERO_FEMALE_VISUAL_ID ||
    PRODUCED_TIERED_ART_IDS.has(artId) ||
    TRANSITION_13_ART_IDS.has(artId)
  );
}

interface RawCatalogRow {
  templateId: string;
  name: string;
  title: string;
  faction: string;
  heroClass: string;
  quality: string;
  bio: string;
  baseStats: HeroVisualCatalogEntry['baseStats'];
  skills: HeroSkillMeta[];
}

/**
 * 全量 421 位武将视觉档案（由 data/tables/seed/hero-design-cards.json 权威字段驱动，
 * 严禁跨武将借图与正则猜性别）。
 */
export const HERO_VISUAL_CATALOG: readonly HeroVisualCatalogEntry[] = (
  FULL_HERO_CATALOG_RAW as RawCatalogRow[]
).map((raw) => {
  const card = DESIGN_CARDS_BY_ID[raw.templateId];
  const rawFaction = (card?.faction ?? raw.faction).toUpperCase() as FactionKey;
  const faction: FactionKey = rawFaction in FACTION_THEMES ? rawFaction : 'QUN';
  const rawClass = raw.heroClass.toUpperCase() as HeroClassKey;
  const heroClass: HeroClassKey = rawClass in HERO_CLASS_LABELS ? rawClass : 'WARRIOR';
  const rawQuality = (card?.quality ?? raw.quality).toUpperCase() as HeroQualityKey;
  const quality: HeroQualityKey = rawQuality in HERO_QUALITY_META ? rawQuality : 'GOLD';
  const genderProfile: GenderProfile = card?.genderProfile ?? 'MALE';
  const weaponFamily: WeaponFamily = card?.weaponFamily ?? defaultWeaponFamilyForClass(heroClass);
  const silhouetteHook =
    card?.silhouetteHook ?? `${raw.name}专属剪影 · ${WEAPON_FAMILY_LABELS[weaponFamily]}`;
  const core = CORE_OVERRIDES[raw.templateId];

  return {
    templateId: raw.templateId,
    name: raw.name,
    title: raw.title,
    faction,
    heroClass,
    quality,
    genderProfile,
    weaponFamily,
    silhouetteHook,
    weaponLabel: core?.weaponLabel ?? defaultWeaponForFamily(weaponFamily, faction),
    quote: core?.quote ?? `${raw.name}应星穹召唤而来，与主公同赴封神之巅。`,
    bio: raw.bio,
    hasPortrait: hasHeroArt(raw.templateId),
    baseStats: raw.baseStats,
    skills: raw.skills,
  };
});

const CATALOG_BY_ID = new Map<string, HeroVisualCatalogEntry>(
  HERO_VISUAL_CATALOG.map((entry) => [entry.templateId, entry]),
);

export function getHeroCatalogEntry(templateId: string): HeroVisualCatalogEntry {
  return CATALOG_BY_ID.get(templateId) ?? HERO_VISUAL_CATALOG[0]!;
}

const PROTAGONIST_FORM_IDS = new Set(['1001', '1002', '1003', '1004']);

/**
 * 返回男女主角指定形态（1001 乱世 / 1002 不败 / 1003 神翎 / 1004 灵法）的独立 2D 立绘路径。
 * 非主角或未知形态安全回退 `getHeroPortraitUrl`。
 */
export function getProtagonistFormPortraitUrl(
  templateId: string,
  mainHeroFormId?: string | null,
): string | null {
  const artId = resolveHeroArtId(templateId);
  if (artId === 'hero_main' || artId === MAIN_HERO_FEMALE_VISUAL_ID) {
    const formKey = mainHeroFormId && PROTAGONIST_FORM_IDS.has(mainHeroFormId) ? mainHeroFormId : '1001';
    return `/anime-heroes/portraits/${artId}_form_${formKey}.webp`;
  }
  return getHeroPortraitUrl(templateId);
}

/**
 * 返回武将专属全身立绘路径（显式同名补录别名复用基准武将）；未落盘武将严格返回 `null`。
 */
export function getHeroPortraitUrl(templateId: string): string | null {
  const artId = resolveHeroArtId(templateId);
  if (artId === MAIN_HERO_FEMALE_VISUAL_ID) {
    return '/anime-heroes/portraits/hero_main_female_t1.webp';
  }
  if (PRODUCED_TIERED_ART_IDS.has(artId)) {
    return `/anime-heroes/portraits/${artId}_t1.webp`;
  }
  return null;
}

/**
 * 返回武将指定突破阶位立绘路径：`<heroId>_t1.webp` / `_t2.webp` / `_t3.webp`；
 * 显式同名补录别名复用基准武将，未落盘武将严格返回 `null`。
 */
export function getHeroPortraitUrlForTier(templateId: string, tier: AscensionTier): string | null {
  const artId = resolveHeroArtId(templateId);
  if (artId === MAIN_HERO_FEMALE_VISUAL_ID) {
    return '/anime-heroes/portraits/hero_main_female_t1.webp';
  }
  if (PRODUCED_TIERED_ART_IDS.has(artId)) {
    return `/anime-heroes/portraits/${artId}_t${tier}.webp`;
  }
  return null;
}

/** 返回武将专属 1:1 头像路径（显式同名补录别名复用基准武将）；未落盘武将严格返回 `null` */
export function getHeroAvatarUrl(templateId: string): string | null {
  const artId = resolveHeroArtId(templateId);
  if (artId === MAIN_HERO_FEMALE_VISUAL_ID) {
    return '/anime-heroes/avatars/hero_main_female.webp';
  }
  if (PRODUCED_TIERED_ART_IDS.has(artId)) {
    return `/anime-heroes/avatars/${artId}.webp`;
  }
  return null;
}

/** 返回 RED/GOD 武将专属宽屏大招特写横幅路径；非 RED/GOD 或未落盘武将严格返回 `null` */
export function getHeroCutinUrl(templateId: string): string | null {
  const artId = resolveHeroArtId(templateId);
  if (artId === MAIN_HERO_FEMALE_VISUAL_ID) {
    return '/anime-heroes/cutins/hero_main_female.webp';
  }
  if (PRODUCED_CUTIN_ART_IDS.has(artId)) {
    return `/anime-heroes/cutins/${artId}.webp`;
  }
  return null;
}

export function getFactionTheme(faction: string): FactionTheme {
  const upper = faction.toUpperCase() as FactionKey;
  return FACTION_THEMES[upper] ?? FACTION_THEMES.SHEN;
}

export function getHeroQualityMeta(quality: string) {
  const upper = quality.toUpperCase() as HeroQualityKey;
  return HERO_QUALITY_META[upper] ?? HERO_QUALITY_META.GOLD;
}

export function getHeroClassLabel(heroClass: string): string {
  const upper = heroClass.toUpperCase() as HeroClassKey;
  return HERO_CLASS_LABELS[upper] ?? '英杰';
}

export function getWeaponFamilyLabel(weaponFamily: WeaponFamily): string {
  return WEAPON_FAMILY_LABELS[weaponFamily] ?? '兵器';
}

export interface MergedHeroDisplayItem {
  templateId: string;
  owned: boolean;
  ownedState: HeroState | null;
  catalog: HeroVisualCatalogEntry;
  theme: FactionTheme;
  qualityMeta: { label: string; stars: number; ringHex: string; textHex: string };
  hasPortrait: boolean;
  portraitUrl: string | null;
  avatarUrl: string | null;
  level: number;
  star: number;
  stats: {
    hp: number;
    atk: number;
    def: number;
    speed: number;
    critRate: number;
    critDamage: number;
    dodgeRate: number;
    blockRate: number;
  };
}

/**
 * 合并服务端已拥有武将快照与全量 395 名武将目录：已拥有武将优先排在最前（主角云策首位），
 * 其余按品质（GOD > RED > GOLD > PURPLE > BLUE）排序，确保全量几百名武将均可观赏、升级与升星突破。
 */
const QUALITY_ORDER: Record<HeroQualityKey, number> = {
  GOD: 5,
  RED: 4,
  GOLD: 3,
  PURPLE: 2,
  BLUE: 1,
};

export function buildHeroDisplayList(ownedHeroes: readonly HeroState[]): MergedHeroDisplayItem[] {
  const ownedByTemplate = new Map<string, HeroState>();
  for (const hero of ownedHeroes) {
    ownedByTemplate.set(hero.templateId, hero);
  }

  const items: MergedHeroDisplayItem[] = HERO_VISUAL_CATALOG.map((catalog) => {
    const owned = ownedByTemplate.get(catalog.templateId) ?? null;
    const faction = owned?.faction ?? catalog.faction;
    const quality = owned?.quality ?? catalog.quality;
    return {
      templateId: catalog.templateId,
      owned: owned !== null,
      ownedState: owned,
      catalog,
      theme: getFactionTheme(faction),
      qualityMeta: getHeroQualityMeta(quality),
      hasPortrait: catalog.hasPortrait,
      portraitUrl: getHeroPortraitUrl(catalog.templateId),
      avatarUrl: getHeroAvatarUrl(catalog.templateId),
      level: owned?.level ?? 1,
      star: owned?.star ?? 1,
      stats: owned
        ? {
            hp: owned.stats.hp,
            atk: owned.stats.atk,
            def: owned.stats.def,
            speed: owned.stats.speed,
            critRate: owned.stats.critRate,
            critDamage: owned.stats.critDamage,
            dodgeRate: owned.stats.dodgeRate,
            blockRate: owned.stats.blockRate,
          }
        : catalog.baseStats,
    };
  });

  // 兜底兼容任意动态扩展武将（严禁跨武将借图）
  for (const owned of ownedHeroes) {
    if (CATALOG_BY_ID.has(owned.templateId)) continue;
    const card = DESIGN_CARDS_BY_ID[owned.templateId];
    const faction = ((card?.faction ?? owned.faction).toUpperCase() as FactionKey) || 'QUN';
    const heroClass = (owned.heroClass.toUpperCase() as HeroClassKey) || 'WARRIOR';
    const quality = ((card?.quality ?? owned.quality).toUpperCase() as HeroQualityKey) || 'GOLD';
    const genderProfile: GenderProfile = card?.genderProfile ?? 'MALE';
    const weaponFamily: WeaponFamily = card?.weaponFamily ?? defaultWeaponFamilyForClass(heroClass);
    const hasArt = hasHeroArt(owned.templateId);
    const dynamicCatalog: HeroVisualCatalogEntry = {
      templateId: owned.templateId,
      name: owned.name,
      title: owned.title || '云城名将',
      faction,
      heroClass,
      quality,
      genderProfile,
      weaponFamily,
      silhouetteHook:
        card?.silhouetteHook ?? `${owned.name}专属剪影 · ${WEAPON_FAMILY_LABELS[weaponFamily]}`,
      weaponLabel: defaultWeaponForFamily(weaponFamily, faction),
      quote: '星穹之下，与君共赴云海之巅。',
      bio: `${owned.name}（${owned.title || '云城名将'}），已纳入麾下，随主城共同历练成长。`,
      hasPortrait: hasArt,
      baseStats: { ...owned.stats },
      skills: owned.skillIds.map((id, idx) => ({
        id,
        name: idx === 0 ? '破阵斩' : idx === 1 ? '无双绝技' : '天命秘术',
        kind: idx === 0 ? '普攻' : idx === 1 ? '绝技' : '天赋',
        summary: '战斗中可随星级与突破阶位释放专属奥义。',
      })),
    };
    items.push({
      templateId: owned.templateId,
      owned: true,
      ownedState: owned,
      catalog: dynamicCatalog,
      theme: getFactionTheme(faction),
      qualityMeta: getHeroQualityMeta(quality),
      hasPortrait: hasArt,
      portraitUrl: getHeroPortraitUrl(owned.templateId),
      avatarUrl: getHeroAvatarUrl(owned.templateId),
      level: owned.level,
      star: owned.star,
      stats: dynamicCatalog.baseStats,
    });
  }

  items.sort((a, b) => {
    const aMain = a.templateId === 'hero_main' ? 1 : 0;
    const bMain = b.templateId === 'hero_main' ? 1 : 0;
    if (aMain !== bMain) return bMain - aMain;
    if (a.owned !== b.owned) return a.owned ? -1 : 1;
    if (a.owned && b.owned) {
      if (b.star !== a.star) return b.star - a.star;
      if (b.level !== a.level) return b.level - a.level;
    }
    const qa = QUALITY_ORDER[a.catalog.quality] ?? 0;
    const qb = QUALITY_ORDER[b.catalog.quality] ?? 0;
    if (qb !== qa) return qb - qa;
    return 0;
  });

  return items;
}
