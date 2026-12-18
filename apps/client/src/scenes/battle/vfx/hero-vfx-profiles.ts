import type { HeroQualityKey } from '../../../assets/hero-visuals';
import type { SdfSigilStyle } from './VfxShaders';
import HERO_VFX_PROFILES_RAW from './hero-vfx-profiles.generated.json';

export type HeroNormalVfxKind =
  | 'slash_arc'
  | 'spear_lance'
  | 'arrow_bolt'
  | 'wind_arc'
  | 'fire_slash'
  | 'thunder_strike'
  | 'petal_arc'
  | 'heavy_cleave'
  | 'cross_cleave';

export type HeroUltVfxKind =
  | 'starfall_swords'   // 云策：星穹破云斩
  | 'dragon_pierce'     // 赵云：龙胆破阵
  | 'bagua_meteors'     // 诸葛亮：八阵星落
  | 'azure_moon_sweep'  // 关羽：青龙斩月
  | 'lunar_blossom'     // 貂蝉：闭月霓裳舞
  | 'demonic_halberd'   // 吕布：天下无双
  | 'phoenix_barrage'   // 孙尚香：凤舞连珠箭
  | 'chibi_inferno'     // 周瑜：赤壁业火
  | 'imperial_thunder'  // 曹操：魏武霸业
  | 'roar_bastion'      // 张飞：当阳雷吼
  | 'solar_snipe'       // 黄忠：百步裂日
  | 'thunder_aegis'     // 典韦：恶来雷盾
  | 'chain_lightning';  // 张辽：逍遥断怒斩

export const QUALITY_PARTICLE_BUDGET: Readonly<Record<HeroQualityKey, number>> = {
  BLUE: 12,
  PURPLE: 18,
  GOLD: 28,
  RED: 44,
  GOD: 64,
};

export interface HeroVfxProfile {
  templateId: string;
  normalKind: HeroNormalVfxKind;
  ultKind: HeroUltVfxKind;
  outerHex: string;
  midHex: string;
  hotHex: string;
  accentHex: string;
  sigilStyle: SdfSigilStyle;
  ultTrauma: number;
  /** 绝技爆发时镜头特写缩放比例（0.72~0.88） */
  cameraZoom: number;
  /** 品阶粒子预算（BLUE 12 / PURPLE 18 / GOLD 28 / RED 44 / GOD 64） */
  particleBudget: number;
  /** 逐将打击/施法节拍微调偏移（ms） */
  timingOffsetMs: number;
  /** 武器家族标识（源自 hero-design-cards.json） */
  weaponFamily: string;
  /** 武将品阶（源自 hero-design-cards.json） */
  quality: HeroQualityKey;
}

/**
 * 全量 395 名武将显式 3D 技能 VFX 档案表（由 hero-design-cards.json 确定性生成）：
 * - 395/395 全覆盖，零技能名正则分支；
 * - 每将拥有独立的阵营主色偏移个人色板、accentHex、sigilStyle、品阶粒子预算与节拍偏移；
 * - 395 组完整 profile 元组全库唯一，同品阶同武器家族相邻武将至少 2 项属性不同。
 */
export const HERO_VFX_PROFILES: Readonly<Record<string, HeroVfxProfile>> =
  HERO_VFX_PROFILES_RAW as unknown as Readonly<Record<string, HeroVfxProfile>>;

const DEFAULT_PROFILE: HeroVfxProfile = HERO_VFX_PROFILES.hero_main!;

/**
 * 按 templateId 直接检索显式 VFX 档案（保留第二参数 _skillName 以兼容现有调用签名，
 * 严禁任何技能名正则派生分支）。
 */
export function getHeroVfxProfile(templateId: string, _skillName = ''): HeroVfxProfile {
  return HERO_VFX_PROFILES[templateId] ?? DEFAULT_PROFILE;
}
