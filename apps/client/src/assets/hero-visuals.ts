import type { HeroState } from '@js/shared';

export type FactionKey = 'SHEN' | 'SHU' | 'WEI' | 'WU' | 'QUN';
export type HeroQualityKey = 'GOD' | 'RED' | 'GOLD' | 'PURPLE' | 'BLUE';
export type HeroClassKey = 'WARRIOR' | 'GUARDIAN' | 'STRATEGIST' | 'ARCHER' | 'SUPPORT';
export type AscensionTier = 1 | 2 | 3;

export interface AscensionTierMeta {
  tier: AscensionTier;
  label: string;
  subtitle: string;
  unlockRequirement: string;
  auraBoost: number;
  rimTint: string;
}

/**
 * 武将三阶突破/升阶/封神立绘形态体系（对齐原版 general_shengjies 升阶与 divine_general_stars 封神）：
 * - 一阶（初识战装）：基础立绘
 * - 二阶（升阶突破）：进阶华服立绘（portraits/<id>_t2.webp，缺省回退基础立绘 + 进阶光效）
 * - 三阶（封神觉醒）：终极仙神立绘（portraits/<id>_t3.webp，缺省回退基础立绘 + 封神金辉）
 */
export const ASCENSION_TIERS: readonly AscensionTierMeta[] = [
  {
    tier: 1,
    label: '初阶',
    subtitle: '战装初现',
    unlockRequirement: '1–2 星解锁',
    auraBoost: 0.34,
    rimTint: 'transparent',
  },
  {
    tier: 2,
    label: '升阶',
    subtitle: '突破蜕变',
    unlockRequirement: '3–4 星升阶解锁',
    auraBoost: 0.56,
    rimTint: 'rgba(124, 218, 255, 0.24)',
  },
  {
    tier: 3,
    label: '封神',
    subtitle: '神格觉醒',
    unlockRequirement: '5 星封神觉醒解锁',
    auraBoost: 0.78,
    rimTint: 'rgba(246, 210, 125, 0.34)',
  },
];

/** 按武将当前星级计算已解锁的最高突破形态阶位 */
export function getUnlockedAscensionTier(star: number): AscensionTier {
  if (star >= 5) return 3;
  if (star >= 3) return 2;
  return 1;
}

/** 解析指定突破阶位的立绘路径（t1 使用基础路径，t2/t3 优先匹配专属进阶立绘文件） */
export function getHeroPortraitUrlForTier(templateId: string, tier: AscensionTier): string {
  const safeId = CATALOG_BY_ID.has(templateId) ? templateId : 'hero_main';
  if (tier === 1) return `/anime-heroes/portraits/${safeId}.webp`;
  return `/anime-heroes/portraits/${safeId}_t${tier}.webp`;
}

export interface FactionTheme {
  key: FactionKey;
  label: string;
  elementLabel: string;
  /** 舞台主发光色 */
  accentHex: string;
  /** 粒子与星轨副色 */
  secondaryHex: string;
  /** 全屏背景深邃渐变（CSS） */
  stageGradient: string;
  /** 3D 粒子主色 */
  particleHex: string;
  /** 顶部小标记样式 */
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
      'radial-gradient(ellipse 75% 75% at 54% 38%, rgba(244, 211, 130, 0.34) 0%, rgba(72, 114, 184, 0.42) 42%, rgba(20, 31, 61, 0.96) 100%)',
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
      'radial-gradient(ellipse 75% 75% at 54% 38%, rgba(99, 214, 184, 0.34) 0%, rgba(30, 95, 110, 0.46) 44%, rgba(13, 35, 48, 0.96) 100%)',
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
      'radial-gradient(ellipse 75% 75% at 54% 38%, rgba(164, 131, 245, 0.34) 0%, rgba(60, 48, 120, 0.48) 44%, rgba(20, 17, 46, 0.96) 100%)',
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
      'radial-gradient(ellipse 75% 75% at 54% 38%, rgba(245, 139, 96, 0.34) 0%, rgba(134, 48, 56, 0.48) 44%, rgba(44, 18, 28, 0.96) 100%)',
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
      'radial-gradient(ellipse 75% 75% at 54% 38%, rgba(124, 200, 250, 0.32) 0%, rgba(47, 72, 118, 0.48) 44%, rgba(18, 25, 48, 0.96) 100%)',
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
  weaponLabel: string;
  quote: string;
  bio: string;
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
 * 首批 13 位核心武将二次元视觉档案（严格对齐 data/tables/seed/heroes.json），
 * 供全屏原神风角色展示舞台、图鉴预览与顶部头像栏使用。
 */
export const HERO_VISUAL_CATALOG: readonly HeroVisualCatalogEntry[] = [
  {
    templateId: 'hero_main',
    name: '云策',
    title: '天命之子',
    faction: 'SHEN',
    heroClass: 'WARRIOR',
    quality: 'GOD',
    weaponLabel: '琉璃星穹剑',
    quote: '云海万千，皆归剑下星芒。',
    bio: '天命所归的少年英主，与浮空仙岛灵脉共生，可自由驾驭诸般流派绝学。',
    baseStats: { hp: 1200, atk: 130, def: 70, speed: 110, critRate: 0.1, critDamage: 1.6, dodgeRate: 0.05, blockRate: 0.05 },
    skills: [
      { id: 'skill_main_normal', name: '流云剑诀', kind: '普攻', summary: '斩出凝练剑气打击前排敌军，并汇聚 50 点怒气。' },
      { id: 'skill_main_ult', name: '星穹破云斩', kind: '绝技', summary: '引动浮空岛星辉斩裂敌阵，造成高额范围伤害并鼓舞友军。' },
      { id: 'skill_main_passive', name: '天命灵脉', kind: '天赋', summary: '随主殿成长获得全属性增益，稳居阵型核心。' },
    ],
  },
  {
    templateId: 'hero_zhaoyun',
    name: '赵云',
    title: '常山子龙',
    faction: 'SHU',
    heroClass: 'WARRIOR',
    quality: 'GOLD',
    weaponLabel: '龙胆亮银枪',
    quote: '银枪所指，七进七出未尝一败。',
    bio: '常山白袍银甲少年将军，枪法如清风流云，擅长纵列穿透撕裂敌阵防线。',
    baseStats: { hp: 1100, atk: 128, def: 70, speed: 115, critRate: 0.1, critDamage: 1.55, dodgeRate: 0.1, blockRate: 0.04 },
    skills: [
      { id: 'skill_zhaoyun_normal', name: '惊鸿枪影', kind: '普攻', summary: '疾风刺击前排目标，兼具高闪避身法。' },
      { id: 'skill_zhaoyun_ult', name: '龙胆破阵', kind: '绝技', summary: '化作青龙残影贯穿敌方整条纵列，造成毁灭性穿刺伤害。' },
    ],
  },
  {
    templateId: 'hero_zhugeliang',
    name: '诸葛亮',
    title: '卧龙',
    faction: 'SHU',
    heroClass: 'STRATEGIST',
    quality: 'GOD',
    weaponLabel: '八卦白羽扇',
    quote: '羽扇轻摇，星河万象尽在掌中。',
    bio: '隐居云梦山巅的清冷谋圣，羽扇挥洒间可召唤星阵风云席卷敌方全体。',
    baseStats: { hp: 950, atk: 150, def: 50, speed: 108, critRate: 0.08, critDamage: 1.5, dodgeRate: 0.06, blockRate: 0.03 },
    skills: [
      { id: 'skill_zhugeliang_normal', name: '青风巽诀', kind: '普攻', summary: '挥扇引动翠玉灵风打击敌军。' },
      { id: 'skill_zhugeliang_ult', name: '八阵星落', kind: '绝技', summary: '展开八卦星图轰击敌方全体，法术压制力冠绝全场。' },
      { id: 'skill_zhugeliang_passive', name: '卧龙先机', kind: '天赋', summary: '开场自带充沛初始怒气，抢先开启全屏法阵。' },
    ],
  },
  {
    templateId: 'hero_guanyu',
    name: '关羽',
    title: '武圣',
    faction: 'SHU',
    heroClass: 'WARRIOR',
    quality: 'GOLD',
    weaponLabel: '青龙偃月刀',
    quote: '青龙偃月一出，群邪皆俯首。',
    bio: '威仪凛然的青龙武圣，一刀横扫千军，兼具极高暴击与前排压制威慑力。',
    baseStats: { hp: 1150, atk: 140, def: 65, speed: 100, critRate: 0.12, critDamage: 1.6, dodgeRate: 0.05, blockRate: 0.05 },
    skills: [
      { id: 'skill_guanyu_normal', name: '偃月青斩', kind: '普攻', summary: '重刀劈砍前排目标，附带凌厉青龙罡风。' },
      { id: 'skill_guanyu_ult', name: '青龙斩月', kind: '绝技', summary: '横扫敌方整排三格单位，倾泻成吨物理爆发。' },
    ],
  },
  {
    templateId: 'hero_diaochan',
    name: '貂蝉',
    title: '绝世舞姬',
    faction: 'QUN',
    heroClass: 'SUPPORT',
    quality: 'PURPLE',
    weaponLabel: '月华流光环',
    quote: '落英随袖舞，明月照归心。',
    bio: '踏月而来的仙逸舞姬，霓裳翩跹间洒落花瓣星光，为全队抚平伤势并赋予灵佑。',
    baseStats: { hp: 900, atk: 105, def: 48, speed: 104, critRate: 0.06, critDamage: 1.5, dodgeRate: 0.07, blockRate: 0.03 },
    skills: [
      { id: 'skill_diaochan_normal', name: '飞花拂袖', kind: '普攻', summary: '以月华光影轻击敌军，优雅积攒怒气。' },
      { id: 'skill_diaochan_ult', name: '闭月霓裳舞', kind: '绝技', summary: '为己方全员恢复生命并施加清辉增益，稳固续航。' },
    ],
  },
  {
    templateId: 'hero_lvbu',
    name: '吕布',
    title: '飞将',
    faction: 'QUN',
    heroClass: 'WARRIOR',
    quality: 'GOD',
    weaponLabel: '方天画戟',
    quote: '天下英雄何在，且接我无双一戟。',
    bio: '纵横云海的无双战神，拥有全游顶尖攻击与暴伤成长，怒火倾泻足以碎裂苍穹。',
    baseStats: { hp: 1300, atk: 165, def: 75, speed: 118, critRate: 0.15, critDamage: 1.75, dodgeRate: 0.08, blockRate: 0.05 },
    skills: [
      { id: 'skill_lvbu_normal', name: '画戟裂空', kind: '普攻', summary: '以雷霆之势挥击画戟，造成极高单体物理伤害。' },
      { id: 'skill_lvbu_ult', name: '天下无双', kind: '绝技', summary: '唤出赤黑雷戟席卷敌方全体，触发致命暴击风暴。' },
    ],
  },
  {
    templateId: 'hero_sunshangxiang',
    name: '孙尚香',
    title: '弓腰姬',
    faction: 'WU',
    heroClass: 'ARCHER',
    quality: 'GOLD',
    weaponLabel: '朱雀赤金弓',
    quote: '箭如流火，谁敢轻视东吴郡主？',
    bio: '灵动飒爽的东吴神射公主，身法迅捷如火凤掠空，擅以高速连箭压制敌军横排。',
    baseStats: { hp: 1020, atk: 130, def: 55, speed: 116, critRate: 0.16, critDamage: 1.65, dodgeRate: 0.08, blockRate: 0.03 },
    skills: [
      { id: 'skill_sunshangxiang_normal', name: '赤羽流星', kind: '普攻', summary: '疾射灼热金箭，暴击触发率极高。' },
      { id: 'skill_sunshangxiang_ult', name: '凤舞连珠箭', kind: '绝技', summary: '漫天火矢齐发扫射敌方横排，爆发惊人。' },
    ],
  },
  {
    templateId: 'hero_zhouyu',
    name: '周瑜',
    title: '大都督',
    faction: 'WU',
    heroClass: 'STRATEGIST',
    quality: 'RED',
    weaponLabel: '赤壁火羽剑',
    quote: '曲有误，周郎顾；焰既起，万里焦土。',
    bio: '风雅绝伦的东吴大都督，执剑抚琴间催动赤壁丹霞烈焰，令敌阵陷入绵延灼烧。',
    baseStats: { hp: 980, atk: 148, def: 52, speed: 106, critRate: 0.1, critDamage: 1.55, dodgeRate: 0.05, blockRate: 0.03 },
    skills: [
      { id: 'skill_zhouyu_normal', name: '丹霞剑韵', kind: '普攻', summary: '挥出流火剑波侵袭敌方阵线。' },
      { id: 'skill_zhouyu_ult', name: '赤壁业火', kind: '绝技', summary: '召唤朱雀火雨覆盖敌方全体并附加持续灼烧效果。' },
    ],
  },
  {
    templateId: 'hero_caocao',
    name: '曹操',
    title: '乱世奸雄',
    faction: 'WEI',
    heroClass: 'STRATEGIST',
    quality: 'RED',
    weaponLabel: '倚天玄紫剑',
    quote: '对酒当歌，紫微星下尽为孤土。',
    bio: '气吞山河的魏武霸主，驱使紫微玄雷威慑全场，削弱敌方攻势掌控战局节奏。',
    baseStats: { hp: 1050, atk: 145, def: 60, speed: 105, critRate: 0.1, critDamage: 1.55, dodgeRate: 0.05, blockRate: 0.05 },
    skills: [
      { id: 'skill_caocao_normal', name: '倚天剑敕', kind: '普攻', summary: '引落紫雷剑芒打击前排目标。' },
      { id: 'skill_caocao_ult', name: '魏武霸业', kind: '绝技', summary: '紫微天雷降临打击敌方全体，并降低敌方攻击力。' },
    ],
  },
  {
    templateId: 'hero_zhangfei',
    name: '张飞',
    title: '万夫不当',
    faction: 'SHU',
    heroClass: 'GUARDIAN',
    quality: 'GOLD',
    weaponLabel: '丈八玄蛇矛',
    quote: '燕人张翼德在此，何人敢越雷池一步！',
    bio: '豪情万丈的铁壁先锋，气血浑厚格挡稳健，一声怒吼足以令敌阵心神震颤。',
    baseStats: { hp: 1500, atk: 95, def: 95, speed: 85, critRate: 0.05, critDamage: 1.5, dodgeRate: 0.03, blockRate: 0.12 },
    skills: [
      { id: 'skill_zhangfei_normal', name: '蛇矛撼地', kind: '普攻', summary: '刚猛刺击震退前排敌军。' },
      { id: 'skill_zhangfei_ult', name: '当阳雷吼', kind: '绝技', summary: '咆哮震慑敌方全体并强化自身前排防御壁垒。' },
    ],
  },
  {
    templateId: 'hero_huangzhong',
    name: '黄忠',
    title: '神射老将',
    faction: 'SHU',
    heroClass: 'ARCHER',
    quality: 'GOLD',
    weaponLabel: '落日金雕弓',
    quote: '宝刀未老，百步穿杨犹在今日。',
    bio: '银发矍铄的传奇箭圣，目光沉静如松，擅以致命金箭直取敌方后排要害。',
    baseStats: { hp: 1000, atk: 135, def: 55, speed: 102, critRate: 0.18, critDamage: 1.7, dodgeRate: 0.06, blockRate: 0.03 },
    skills: [
      { id: 'skill_huangzhong_normal', name: '穿云金矢', kind: '普攻', summary: '精准狙击目标，自带极高会心几率。' },
      { id: 'skill_huangzhong_ult', name: '百步裂日', kind: '绝技', summary: '锁定敌方后排核心施放高暴伤贯穿神箭。' },
    ],
  },
  {
    templateId: 'hero_dianwei',
    name: '典韦',
    title: '古之恶来',
    faction: 'WEI',
    heroClass: 'GUARDIAN',
    quality: 'GOLD',
    weaponLabel: '双铁玄雷戟',
    quote: '只要我尚立于此，便无人能伤主公分毫。',
    bio: '忠勇刚毅的重装铁卫，双戟挥舞间凝结紫雷护盾，是团队最可靠的前排壁垒。',
    baseStats: { hp: 1450, atk: 100, def: 90, speed: 88, critRate: 0.06, critDamage: 1.5, dodgeRate: 0.03, blockRate: 0.15 },
    skills: [
      { id: 'skill_dianwei_normal', name: '双戟破岩', kind: '普攻', summary: '沉稳挥动双铁戟重创前排敌军。' },
      { id: 'skill_dianwei_ult', name: '恶来雷盾', kind: '绝技', summary: '重击敌人的同时为自身凝聚坚不可摧的雷霆护盾。' },
    ],
  },
  {
    templateId: 'hero_zhangliao',
    name: '张辽',
    title: '威震逍遥津',
    faction: 'WEI',
    heroClass: 'WARRIOR',
    quality: 'GOLD',
    weaponLabel: '逍遥雷弧戟',
    quote: '疾电奔袭，片刻之间便破敌阵。',
    bio: '迅如惊雷的魏国突击名将，以凌厉横排攻势撕裂阵脚并削减敌军怒气。',
    baseStats: { hp: 1120, atk: 132, def: 68, speed: 112, critRate: 0.11, critDamage: 1.6, dodgeRate: 0.07, blockRate: 0.04 },
    skills: [
      { id: 'skill_zhangliao_normal', name: '疾雷戟刺', kind: '普攻', summary: '迅捷挥出附带电弧的战戟斩击。' },
      { id: 'skill_zhangliao_ult', name: '逍遥断怒斩', kind: '绝技', summary: '雷霆横扫敌方整排，并压制目标怒气积攒。' },
    ],
  },
];

const CATALOG_BY_ID = new Map<string, HeroVisualCatalogEntry>(
  HERO_VISUAL_CATALOG.map((entry) => [entry.templateId, entry]),
);

/** 返回统一二次元立绘路径（自研生成资产，位于 public/anime-heroes/） */
export function getHeroPortraitUrl(templateId: string): string {
  const safeId = CATALOG_BY_ID.has(templateId) ? templateId : 'hero_main';
  return `/anime-heroes/portraits/${safeId}.webp`;
}

/** 返回统一二次元 1:1 精致头像路径 */
export function getHeroAvatarUrl(templateId: string): string {
  const safeId = CATALOG_BY_ID.has(templateId) ? templateId : 'hero_main';
  return `/anime-heroes/avatars/${safeId}.webp`;
}

/** 返回宽屏大招特写横幅路径（Phase 4 战斗复用） */
export function getHeroCutinUrl(templateId: string): string {
  const safeId = CATALOG_BY_ID.has(templateId) ? templateId : 'hero_main';
  return `/anime-heroes/cutins/${safeId}.webp`;
}

export function getHeroCatalogEntry(templateId: string): HeroVisualCatalogEntry {
  return CATALOG_BY_ID.get(templateId) ?? HERO_VISUAL_CATALOG[0]!;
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

export interface MergedHeroDisplayItem {
  templateId: string;
  owned: boolean;
  ownedState: HeroState | null;
  catalog: HeroVisualCatalogEntry;
  theme: FactionTheme;
  qualityMeta: { label: string; stars: number; ringHex: string; textHex: string };
  portraitUrl: string;
  avatarUrl: string;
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
 * 合并服务端已拥有武将快照与全量 13 位核心武将图鉴，已拥有武将优先排在前列，
 * 既能查看自己已培养的真实数值，也能在原神风全屏舞台里欣赏全部核心武将。
 */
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
      portraitUrl: getHeroPortraitUrl(catalog.templateId),
      avatarUrl: getHeroAvatarUrl(catalog.templateId),
      level: owned?.level ?? 1,
      star: owned?.star ?? getHeroQualityMeta(quality).stars,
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

  // 动态兼容服务端下发的超出首批 13 位之外的任意原版/扩展武将（支持全量 448 将数据驱动）
  for (const owned of ownedHeroes) {
    if (CATALOG_BY_ID.has(owned.templateId)) continue;
    const fallbackClass = owned.heroClass.toUpperCase();
    const fallbackPortraitId =
      fallbackClass === 'STRATEGIST'
        ? 'hero_zhugeliang'
        : fallbackClass === 'ARCHER'
          ? 'hero_sunshangxiang'
          : fallbackClass === 'SUPPORT'
            ? 'hero_diaochan'
            : fallbackClass === 'GUARDIAN'
              ? 'hero_zhangfei'
              : 'hero_zhaoyun';
    const dynamicCatalog: HeroVisualCatalogEntry = {
      templateId: owned.templateId,
      name: owned.name,
      title: owned.title || '云城名将',
      faction: (owned.faction.toUpperCase() as FactionKey) || 'QUN',
      heroClass: (owned.heroClass.toUpperCase() as HeroClassKey) || 'WARRIOR',
      quality: (owned.quality.toUpperCase() as HeroQualityKey) || 'GOLD',
      weaponLabel: '玄灵神兵',
      quote: '星穹之下，与君共赴云海之巅。',
      bio: `${owned.name}（${owned.title || '云城名将'}），已纳入麾下，随主城共同历练成长。`,
      baseStats: {
        hp: owned.stats.hp,
        atk: owned.stats.atk,
        def: owned.stats.def,
        speed: owned.stats.speed,
        critRate: owned.stats.critRate,
        critDamage: owned.stats.critDamage,
        dodgeRate: owned.stats.dodgeRate,
        blockRate: owned.stats.blockRate,
      },
      skills: owned.skillIds.map((id, idx) => ({
        id,
        name: idx === 0 ? '基础战技' : idx === 1 ? '无双绝技' : '天赋秘术',
        kind: idx === 0 ? '普攻' : idx === 1 ? '绝技' : '天赋',
        summary: '由权威配置表驱动的战斗技能。',
      })),
    };
    items.push({
      templateId: owned.templateId,
      owned: true,
      ownedState: owned,
      catalog: dynamicCatalog,
      theme: getFactionTheme(owned.faction),
      qualityMeta: getHeroQualityMeta(owned.quality),
      portraitUrl: getHeroPortraitUrl(fallbackPortraitId),
      avatarUrl: getHeroAvatarUrl(fallbackPortraitId),
      level: owned.level,
      star: owned.star,
      stats: dynamicCatalog.baseStats,
    });
  }

  // 已拥有武将排在最前（主角云策首位），其余图鉴按原序排列
  items.sort((a, b) => {
    const aMain = a.templateId === 'hero_main' ? 1 : 0;
    const bMain = b.templateId === 'hero_main' ? 1 : 0;
    if (aMain !== bMain) return bMain - aMain;
    if (a.owned !== b.owned) return a.owned ? -1 : 1;
    return 0;
  });

  return items;
}
