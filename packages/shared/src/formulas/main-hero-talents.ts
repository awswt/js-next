/**
 * Phase 9 WP7 (P1-b): 主角四形态独立天赋升星系统（单一数据源）。
 *
 * 对齐原版《将神》armystars[1001..1004] 结构：
 * - 四大英雄形态（1001 乱世英雄 / 1002 不败英雄 / 1003 神翎英雄 / 1004 灵法英雄）各自独立养成；
 * - 每页 190 星（19 阶 × 10 星），消耗修为（practice）与神魂（divine_soul）；
 * - 任意形态投入的天赋星级永久累加至主角战斗属性（生命/攻击/防御百分比 + 速度/暴击）。
 */
import type { HeroClass } from '../types/enums.js';

export const MAIN_HERO_TALENT_FORM_IDS = ['1001', '1002', '1003', '1004'] as const;
export type MainHeroTalentFormId = (typeof MAIN_HERO_TALENT_FORM_IDS)[number];

export const MAIN_HERO_TALENT_TIERS = 19;
export const MAIN_HERO_TALENT_STARS_PER_TIER = 10;
export const MAIN_HERO_TALENT_MAX_STARS = MAIN_HERO_TALENT_TIERS * MAIN_HERO_TALENT_STARS_PER_TIER;

/** 新角色首次初始化主角天赋货币时的初始修为与神魂（服务端权威入库）。 */
export const INITIAL_MAIN_HERO_PRACTICE = 200;
export const INITIAL_MAIN_HERO_DIVINE_SOUL = 50;

export interface MainHeroTalentFormConfig {
  readonly formId: MainHeroTalentFormId;
  readonly name: string;
  readonly heroClass: HeroClass;
  /** 每升 1 星增加的生命百分比（小数，如 0.005 = +0.5%） */
  readonly hpPctPerStar: number;
  /** 每升 1 星增加的攻击百分比（小数） */
  readonly atkPctPerStar: number;
  /** 每升 1 星增加的防御百分比（小数） */
  readonly defPctPerStar: number;
  /** 每完成 1 阶（10 星）突破增加的固定速度 */
  readonly spdFlatPerTier: number;
  /** 每完成 1 阶（10 星）突破增加的暴击率（小数，如 0.005 = +0.5%） */
  readonly critRatePerTier: number;
}

export const MAIN_HERO_TALENT_CONFIGS: readonly MainHeroTalentFormConfig[] = Object.freeze([
  Object.freeze({
    formId: '1001',
    name: '乱世英雄',
    heroClass: 'WARRIOR',
    hpPctPerStar: 0.005,
    atkPctPerStar: 0.006,
    defPctPerStar: 0.004,
    spdFlatPerTier: 2,
    critRatePerTier: 0.005,
  }),
  Object.freeze({
    formId: '1002',
    name: '不败英雄',
    heroClass: 'GUARDIAN',
    hpPctPerStar: 0.008,
    atkPctPerStar: 0.003,
    defPctPerStar: 0.007,
    spdFlatPerTier: 1,
    critRatePerTier: 0.004,
  }),
  Object.freeze({
    formId: '1003',
    name: '神翎英雄',
    heroClass: 'ARCHER',
    hpPctPerStar: 0.004,
    atkPctPerStar: 0.008,
    defPctPerStar: 0.003,
    spdFlatPerTier: 3,
    critRatePerTier: 0.008,
  }),
  Object.freeze({
    formId: '1004',
    name: '灵法英雄',
    heroClass: 'STRATEGIST',
    hpPctPerStar: 0.0045,
    atkPctPerStar: 0.0085,
    defPctPerStar: 0.0035,
    spdFlatPerTier: 2,
    critRatePerTier: 0.007,
  }),
]);

export const MAIN_HERO_TALENT_CONFIG_BY_ID: ReadonlyMap<string, MainHeroTalentFormConfig> = new Map(
  MAIN_HERO_TALENT_CONFIGS.map((cfg) => [cfg.formId, cfg]),
);

export function isMainHeroTalentFormId(formId: string): formId is MainHeroTalentFormId {
  return MAIN_HERO_TALENT_CONFIG_BY_ID.has(formId);
}

export interface MainHeroTalentCost {
  practice: number;
  divineSoul: number;
}

export interface MainHeroTalentBonus {
  hpPct: number;
  atkPct: number;
  defPct: number;
  spdFlat: number;
  critRateBonus: number;
  /** R3-C 星灵科技（star_techs spec_*）叠加的平战属性，仅作用于主角。 */
  hpFlat?: number;
  atkFlat?: number;
  defFlat?: number;
}

export function clampMainHeroTalentStars(stars: number): number {
  if (!Number.isFinite(stars)) return 0;
  return Math.min(MAIN_HERO_TALENT_MAX_STARS, Math.max(0, Math.floor(stars)));
}

export function splitMainHeroTalentTierAndStar(stars: number): { tier: number; starInTier: number } {
  const safe = clampMainHeroTalentStars(stars);
  return {
    tier: Math.floor(safe / MAIN_HERO_TALENT_STARS_PER_TIER),
    starInTier: safe % MAIN_HERO_TALENT_STARS_PER_TIER,
  };
}

/** 计算从 currentStars 升至 currentStars + 1 所需的修为与神魂；满星返回 null。 */
export function calcMainHeroTalentUpgradeCost(currentStars: number): MainHeroTalentCost | null {
  const safe = clampMainHeroTalentStars(currentStars);
  if (safe >= MAIN_HERO_TALENT_MAX_STARS) return null;
  const tier = Math.floor(safe / MAIN_HERO_TALENT_STARS_PER_TIER);
  const starInTier = safe % MAIN_HERO_TALENT_STARS_PER_TIER;
  const isBreakthrough = starInTier === MAIN_HERO_TALENT_STARS_PER_TIER - 1;
  const practice = 30 + safe * 15 + tier * 60 + (isBreakthrough ? 40 : 0);
  const divineSoul =
    safe < MAIN_HERO_TALENT_STARS_PER_TIER
      ? isBreakthrough
        ? 10
        : 0
      : 10 + tier * 15 + (isBreakthrough ? 20 : 0);
  return { practice, divineSoul };
}

/** 计算单个形态从 0 星升至 stars 累计已消耗的修为（复用升级单价公式）。 */
export function calcMainHeroTalentCumulativePracticeCost(stars: number): number {
  const safe = clampMainHeroTalentStars(stars);
  let total = 0;
  for (let i = 0; i < safe; i += 1) {
    total += calcMainHeroTalentUpgradeCost(i)?.practice ?? 0;
  }
  return total;
}

/** 汇总所有形态天赋升星累计已消耗的修为。 */
export function calcTotalMainHeroTalentSpentPractice(
  rows: ReadonlyArray<{ stars: number }>,
): number {
  let total = 0;
  for (const row of rows) {
    total += calcMainHeroTalentCumulativePracticeCost(row.stars);
  }
  return total;
}

function roundStat(value: number): number {
  return Math.round(value * 10000) / 10000;
}

/** 计算单个形态在指定星级下的累计属性加成。 */
export function calcMainHeroFormTalentBonus(formId: string, stars: number): MainHeroTalentBonus {
  const cfg = MAIN_HERO_TALENT_CONFIG_BY_ID.get(formId);
  if (!cfg) {
    return { hpPct: 0, atkPct: 0, defPct: 0, spdFlat: 0, critRateBonus: 0 };
  }
  const safe = clampMainHeroTalentStars(stars);
  const { tier } = splitMainHeroTalentTierAndStar(safe);
  return {
    hpPct: roundStat(safe * cfg.hpPctPerStar),
    atkPct: roundStat(safe * cfg.atkPctPerStar),
    defPct: roundStat(safe * cfg.defPctPerStar),
    spdFlat: tier * cfg.spdFlatPerTier,
    critRateBonus: roundStat(tier * cfg.critRatePerTier),
  };
}

/** 汇总四形态天赋总加成（永久叠加至主角战斗属性）。 */
export function calcTotalMainHeroTalentBonuses(
  starsByFormId: Readonly<Record<string, number>>,
): MainHeroTalentBonus {
  let hpPct = 0;
  let atkPct = 0;
  let defPct = 0;
  let spdFlat = 0;
  let critRateBonus = 0;
  for (const cfg of MAIN_HERO_TALENT_CONFIGS) {
    const bonus = calcMainHeroFormTalentBonus(cfg.formId, starsByFormId[cfg.formId] ?? 0);
    hpPct += bonus.hpPct;
    atkPct += bonus.atkPct;
    defPct += bonus.defPct;
    spdFlat += bonus.spdFlat;
    critRateBonus += bonus.critRateBonus;
  }
  return {
    hpPct: roundStat(hpPct),
    atkPct: roundStat(atkPct),
    defPct: roundStat(defPct),
    spdFlat,
    critRateBonus: roundStat(critRateBonus),
  };
}
