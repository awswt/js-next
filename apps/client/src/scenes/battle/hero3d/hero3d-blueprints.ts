import type { HeroQualityKey } from '../../../assets/hero-visuals';

export type WeaponModelKind =
  | 'celestial_sword'   // 云策：琉璃星穹长剑
  | 'dragon_spear'      // 赵云：龙胆亮银枪
  | 'feather_fan'       // 诸葛亮：八卦白羽扇 + 左手八卦盘
  | 'crescent_glaive'   // 关羽：青龙偃月刀
  | 'lunar_ribbons'     // 貂蝉：双月华彩绫
  | 'sky_halberd'       // 吕布：方天画戟
  | 'phoenix_bow'       // 孙尚香：朱雀赤金弓
  | 'flame_sword'       // 周瑜：赤壁火羽剑
  | 'imperial_sword'    // 曹操：倚天玄紫剑
  | 'serpent_spear'     // 张飞：丈八黑铁蛇矛
  | 'solar_bow'         // 黄忠：落日金雕长弓
  | 'twin_halberds'     // 典韦：双铁玄雷戟
  | 'thunder_halberd';  // 张辽：逍遥雷弧长戟

export type HeadgearKind =
  | 'gold_crown'        // 云策：束发鎏金冠
  | 'silver_plume'      // 赵云：银盔白缨
  | 'jade_topknot'      // 诸葛亮：高束白玉道冠
  | 'green_hood_beard'  // 关羽：青龙战巾 + 美髯
  | 'twin_bun_rings'    // 貂蝉：双环步摇仙髻
  | 'lvbu_plumes'       // 吕布：双长紫金雉鸡翎冠
  | 'twin_tails'        // 孙尚香：红缨双马尾
  | 'commander_crown'   // 周瑜：东吴金丝发冠
  | 'emperor_crown'     // 曹操：紫微帝王冕冠
  | 'wild_beard'        // 张飞：狂野怒发虬髯
  | 'elder_helmet'      // 黄忠：银发白须金盔
  | 'iron_circlet'      // 典韦：玄铁束额环
  | 'winged_helm';      // 张辽：苍蓝飞翼战盔

export type AttackPoseKind =
  | 'sword_combo'       // 云策/周瑜：跨步挥剑斜撩斩
  | 'spear_thrust'      // 赵云/张飞：弓步挺枪高速突刺
  | 'fan_cast'          // 诸葛亮：摇扇抬手召法阵
  | 'glaive_cleave'     // 关羽：双手举刀大开大合重劈
  | 'ribbon_dance'      // 貂蝉：轻盈旋身甩袖舞绫
  | 'halberd_smash'     // 吕布：凌空跃起裂地重劈画戟
  | 'bow_quickshot'     // 孙尚香：侧身拉弓急射
  | 'bow_snipe'         // 黄忠：沉稳半跪满弓狙射
  | 'imperial_decree'   // 曹操：举剑指天降紫雷
  | 'twin_cross'        // 典韦：双戟左右交叉猛劈
  | 'dash_sweep';       // 张辽：疾电前冲横扫长戟

export interface Hero3DBlueprint {
  templateId: string;
  quality: HeroQualityKey;
  gender: 'male' | 'female' | 'elder';
  bodyScale: [number, number, number];
  weapon: WeaponModelKind;
  headgear: HeadgearKind;
  attackPose: AttackPoseKind;
  isMelee: boolean;
  /** 是否在背部悬浮品阶神环（RED / GOD 专属） */
  hasBackHalo: boolean;
  palette: {
    skin: string;
    hair: string;
    armorPrimary: string;
    armorSecondary: string;
    robe: string;
    trim: string;
    cape: string;
    glow: string;
    eye: string;
  };
}

export const HERO_3D_BLUEPRINTS: Readonly<Record<string, Hero3DBlueprint>> = {
  hero_main: {
    templateId: 'hero_main',
    quality: 'GOD',
    gender: 'male',
    bodyScale: [1.0, 1.04, 1.0],
    weapon: 'celestial_sword',
    headgear: 'gold_crown',
    attackPose: 'sword_combo',
    isMelee: true,
    hasBackHalo: true,
    palette: {
      skin: '#f6d8c0',
      hair: '#1c243a',
      armorPrimary: '#eef4ff',
      armorSecondary: '#2d4c8a',
      robe: '#1b2d56',
      trim: '#f5cf72',
      cape: '#3b82f6',
      glow: '#fde047',
      eye: '#60a5fa',
    },
  },
  hero_zhaoyun: {
    templateId: 'hero_zhaoyun',
    quality: 'GOLD',
    gender: 'male',
    bodyScale: [1.0, 1.05, 1.0],
    weapon: 'dragon_spear',
    headgear: 'silver_plume',
    attackPose: 'spear_thrust',
    isMelee: true,
    hasBackHalo: false,
    palette: {
      skin: '#f6dac4',
      hair: '#1e293b',
      armorPrimary: '#e2ecf8',
      armorSecondary: '#3b82a6',
      robe: '#f1f5f9',
      trim: '#67e8f9',
      cape: '#1d6fa3',
      glow: '#34e8c4',
      eye: '#38bdf8',
    },
  },
  hero_zhugeliang: {
    templateId: 'hero_zhugeliang',
    quality: 'GOD',
    gender: 'male',
    bodyScale: [0.96, 1.06, 0.96],
    weapon: 'feather_fan',
    headgear: 'jade_topknot',
    attackPose: 'fan_cast',
    isMelee: false,
    hasBackHalo: true,
    palette: {
      skin: '#f8e0cc',
      hair: '#1e293b',
      armorPrimary: '#e2f6f0',
      armorSecondary: '#1f6e68',
      robe: '#f4f7f5',
      trim: '#eab308',
      cape: '#2a9d8f',
      glow: '#5eead4',
      eye: '#2dd4bf',
    },
  },
  hero_guanyu: {
    templateId: 'hero_guanyu',
    quality: 'GOLD',
    gender: 'male',
    bodyScale: [1.08, 1.1, 1.06],
    weapon: 'crescent_glaive',
    headgear: 'green_hood_beard',
    attackPose: 'glaive_cleave',
    isMelee: true,
    hasBackHalo: false,
    palette: {
      skin: '#df9d7e',
      hair: '#111827',
      armorPrimary: '#166534',
      armorSecondary: '#b4832c',
      robe: '#14532d',
      trim: '#facc15',
      cape: '#15803d',
      glow: '#2dd4bf',
      eye: '#fbbf24',
    },
  },
  hero_diaochan: {
    templateId: 'hero_diaochan',
    quality: 'PURPLE',
    gender: 'female',
    bodyScale: [0.88, 0.96, 0.88],
    weapon: 'lunar_ribbons',
    headgear: 'twin_bun_rings',
    attackPose: 'ribbon_dance',
    isMelee: false,
    hasBackHalo: false,
    palette: {
      skin: '#fce2d2',
      hair: '#241b35',
      armorPrimary: '#f9a8d4',
      armorSecondary: '#be185d',
      robe: '#fdf2f8',
      trim: '#f5d0fe',
      cape: '#f472b6',
      glow: '#f9a8d4',
      eye: '#ec4899',
    },
  },
  hero_lvbu: {
    templateId: 'hero_lvbu',
    quality: 'GOD',
    gender: 'male',
    bodyScale: [1.14, 1.15, 1.12],
    weapon: 'sky_halberd',
    headgear: 'lvbu_plumes',
    attackPose: 'halberd_smash',
    isMelee: true,
    hasBackHalo: true,
    palette: {
      skin: '#e8c0a8',
      hair: '#18181b',
      armorPrimary: '#27272a',
      armorSecondary: '#991b1b',
      robe: '#1c1917',
      trim: '#f59e0b',
      cape: '#b91c1c',
      glow: '#ef4444',
      eye: '#f87171',
    },
  },
  hero_sunshangxiang: {
    templateId: 'hero_sunshangxiang',
    quality: 'GOLD',
    gender: 'female',
    bodyScale: [0.88, 0.96, 0.88],
    weapon: 'phoenix_bow',
    headgear: 'twin_tails',
    attackPose: 'bow_quickshot',
    isMelee: false,
    hasBackHalo: false,
    palette: {
      skin: '#fbdcc8',
      hair: '#3b1518',
      armorPrimary: '#dc2626',
      armorSecondary: '#f59e0b',
      robe: '#7f1d1d',
      trim: '#fde047',
      cape: '#ea580c',
      glow: '#fb923c',
      eye: '#f97316',
    },
  },
  hero_zhouyu: {
    templateId: 'hero_zhouyu',
    quality: 'RED',
    gender: 'male',
    bodyScale: [0.98, 1.05, 0.98],
    weapon: 'flame_sword',
    headgear: 'commander_crown',
    attackPose: 'sword_combo',
    isMelee: false,
    hasBackHalo: true,
    palette: {
      skin: '#f7decb',
      hair: '#2a1618',
      armorPrimary: '#fef2f2',
      armorSecondary: '#b91c1c',
      robe: '#991b1b',
      trim: '#fbbf24',
      cape: '#dc2626',
      glow: '#f97316',
      eye: '#fb923c',
    },
  },
  hero_caocao: {
    templateId: 'hero_caocao',
    quality: 'RED',
    gender: 'male',
    bodyScale: [1.04, 1.06, 1.04],
    weapon: 'imperial_sword',
    headgear: 'emperor_crown',
    attackPose: 'imperial_decree',
    isMelee: false,
    hasBackHalo: true,
    palette: {
      skin: '#efd0ba',
      hair: '#1e1b4b',
      armorPrimary: '#312e81',
      armorSecondary: '#581c87',
      robe: '#1e1b4b',
      trim: '#f5cf72',
      cape: '#6b21a8',
      glow: '#a855f7',
      eye: '#c084fc',
    },
  },
  hero_zhangfei: {
    templateId: 'hero_zhangfei',
    quality: 'GOLD',
    gender: 'male',
    bodyScale: [1.18, 1.08, 1.16],
    weapon: 'serpent_spear',
    headgear: 'wild_beard',
    attackPose: 'spear_thrust',
    isMelee: true,
    hasBackHalo: false,
    palette: {
      skin: '#cf9272',
      hair: '#0f172a',
      armorPrimary: '#334155',
      armorSecondary: '#92400e',
      robe: '#1e293b',
      trim: '#f59e0b',
      cape: '#78350f',
      glow: '#fbbf24',
      eye: '#fcd34d',
    },
  },
  hero_huangzhong: {
    templateId: 'hero_huangzhong',
    quality: 'GOLD',
    gender: 'elder',
    bodyScale: [1.02, 1.04, 1.02],
    weapon: 'solar_bow',
    headgear: 'elder_helmet',
    attackPose: 'bow_snipe',
    isMelee: false,
    hasBackHalo: false,
    palette: {
      skin: '#e8c4aa',
      hair: '#e2e8f0',
      armorPrimary: '#b45309',
      armorSecondary: '#78350f',
      robe: '#451a03',
      trim: '#fde047',
      cape: '#d97706',
      glow: '#facc15',
      eye: '#fef08a',
    },
  },
  hero_dianwei: {
    templateId: 'hero_dianwei',
    quality: 'GOLD',
    gender: 'male',
    bodyScale: [1.16, 1.08, 1.14],
    weapon: 'twin_halberds',
    headgear: 'iron_circlet',
    attackPose: 'twin_cross',
    isMelee: true,
    hasBackHalo: false,
    palette: {
      skin: '#d9a486',
      hair: '#1e1b4b',
      armorPrimary: '#1e293b',
      armorSecondary: '#4338ca',
      robe: '#0f172a',
      trim: '#818cf8',
      cape: '#312e81',
      glow: '#818cf8',
      eye: '#a5b4fc',
    },
  },
  hero_zhangliao: {
    templateId: 'hero_zhangliao',
    quality: 'GOLD',
    gender: 'male',
    bodyScale: [1.02, 1.05, 1.02],
    weapon: 'thunder_halberd',
    headgear: 'winged_helm',
    attackPose: 'dash_sweep',
    isMelee: true,
    hasBackHalo: false,
    palette: {
      skin: '#f0d0ba',
      hair: '#172554',
      armorPrimary: '#1d4ed8',
      armorSecondary: '#38bdf8',
      robe: '#0f172a',
      trim: '#e0f2fe',
      cape: '#0284c7',
      glow: '#38bdf8',
      eye: '#7dd3fc',
    },
  },
};

export function getHero3DBlueprint(templateId: string): Hero3DBlueprint {
  return HERO_3D_BLUEPRINTS[templateId] ?? HERO_3D_BLUEPRINTS.hero_main!;
}
