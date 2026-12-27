/**
 * Wave R5 主角四形态星阶天赋（原版 army_stars 760 行）单一数据源。
 *
 * 对齐原版《将神》FormGeneral.apply_army_star / GeniusUI 星阶页：
 * - 四大英雄形态（1001 乱世英雄 / 1002 不败英雄 / 1003 神翎英雄 / 1004 灵法英雄）绑定
 *   `army_star_starts` 的原始区间（starDomainId 2002/2004/2006/2008 ↔ armyid）；
 * - 每形态 190 星（army_stars.value 1..190），升星消耗该行 practice + divine_soul，
 *   原表带 reqlevel 的行还要求主公等级达标；
 * - 单形态页签加成 = 该形态已点亮行（value <= stars）的词条累加；
 * - 实战生效加成 = 当前形态自身已点亮行 + 四形态全部 `isall` 已点亮行
 *   （原版 `i == num || army_star.isall`）；`skill` 行不入属性，`spec` 行指向本数据源
 *   不存在的 speciality 表，显式忽略；
 * - 词条 → 属性映射沿用 WP8 divineStarBonus / WP10 宝石 Word 口径（param ÷ 100 为小数比例）。
 */
import type { HeroClass } from '../types/enums.js';
import type {
  MainHeroArmyStarRow,
  MainHeroArmyStarStart,
} from '../schemas/main-hero-star-progression.schema.js';
import { MAIN_HERO_FORM_BY_ID } from './main-hero-forms.js';

export const MAIN_HERO_TALENT_FORM_IDS = ['1001', '1002', '1003', '1004'] as const;
export type MainHeroTalentFormId = (typeof MAIN_HERO_TALENT_FORM_IDS)[number];

export const MAIN_HERO_TALENT_TIERS = 19;
export const MAIN_HERO_TALENT_STARS_PER_TIER = 10;
export const MAIN_HERO_TALENT_MAX_STARS = MAIN_HERO_TALENT_TIERS * MAIN_HERO_TALENT_STARS_PER_TIER;

/** 新角色首次初始化主角货币时的初始修为与神魂（服务端权威入库）。 */
export const INITIAL_MAIN_HERO_PRACTICE = 200;
export const INITIAL_MAIN_HERO_DIVINE_SOUL = 50;

export interface MainHeroTalentFormConfig {
  readonly formId: MainHeroTalentFormId;
  readonly name: string;
  readonly heroClass: HeroClass;
}

export const MAIN_HERO_TALENT_CONFIGS: readonly MainHeroTalentFormConfig[] = Object.freeze(
  MAIN_HERO_TALENT_FORM_IDS.map((formId) => {
    const def = MAIN_HERO_FORM_BY_ID.get(formId);
    return Object.freeze({
      formId,
      name: def?.name ?? formId,
      heroClass: def?.heroClass ?? 'WARRIOR',
    });
  }),
);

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

export interface MainHeroTalentNextStep extends MainHeroTalentCost {
  /** 目标星数（= 当前星数 + 1，等于 army_stars 行 value）。 */
  stars: number;
  /** 原表 reqlevel（缺失表示该星无主公等级门槛）。 */
  reqLevel: number | null;
  /** 原表 tooltip 文案 id（透传，不在本层解析）。 */
  tooltip: number;
}

export interface MainHeroTalentBonus {
  hpPct: number;
  atkPct: number;
  defPct: number;
  spdFlat: number;
  critRateBonus: number;
  /** 星灵科技（star_techs spec_*）与星阶（army_stars）叠加的平战属性，仅作用于主角。 */
  hpFlat?: number;
  atkFlat?: number;
  defFlat?: number;
  /** 星阶 spec_fixeddamage / spec_fixedprotection / spec_heroic 映射（小数比例，1 = 100%）。 */
  dmgBonus?: number;
  dmgReduction?: number;
  critDamageBonus?: number;
}

function roundStat(value: number): number {
  return Math.round(value * 10000) / 10000;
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

/** 形态 → army_star_starts.armyid（1001↔2002、1002↔2004、1003↔2006、1004↔2008）。 */
export function getMainHeroTalentArmyId(formId: string): number | null {
  const def = MAIN_HERO_FORM_BY_ID.get(formId);
  return def && def.starDomainId > 0 ? def.starDomainId : null;
}

/** 某形态对应区间的 190 行星阶行（按 value 升序）；未知形态返回空数组。 */
export function getMainHeroTalentFormRows(
  armyStars: readonly MainHeroArmyStarRow[],
  armyStarStarts: readonly MainHeroArmyStarStart[],
  formId: string,
): MainHeroArmyStarRow[] {
  const armyId = getMainHeroTalentArmyId(formId);
  if (armyId === null) return [];
  const start = armyStarStarts.find((item) => item.armyid === armyId);
  if (!start) return [];
  return armyStars
    .filter((row) => row.id >= start.start_id && row.id <= start.max_id)
    .sort((a, b) => a.value - b.value || a.id - b.id);
}

/** 下一星的原版消耗与门槛（满星/未知形态返回 null）。 */
export function getMainHeroTalentNextStep(
  armyStars: readonly MainHeroArmyStarRow[],
  armyStarStarts: readonly MainHeroArmyStarStart[],
  formId: string,
  currentStars: number,
): MainHeroTalentNextStep | null {
  const safe = clampMainHeroTalentStars(currentStars);
  if (safe >= MAIN_HERO_TALENT_MAX_STARS) return null;
  const rows = getMainHeroTalentFormRows(armyStars, armyStarStarts, formId);
  const next = rows.find((row) => row.value === safe + 1);
  if (!next) return null;
  return {
    stars: next.value,
    practice: Math.max(0, next.practice),
    divineSoul: Math.max(0, next.divine_soul ?? 0),
    reqLevel: next.reqlevel ?? null,
    tooltip: next.tooltip,
  };
}

/** 下一星消耗（修为 + 神魂）；满星返回 null。 */
export function calcMainHeroTalentUpgradeCost(
  armyStars: readonly MainHeroArmyStarRow[],
  armyStarStarts: readonly MainHeroArmyStarStart[],
  formId: string,
  currentStars: number,
): MainHeroTalentCost | null {
  const step = getMainHeroTalentNextStep(armyStars, armyStarStarts, formId, currentStars);
  return step ? { practice: step.practice, divineSoul: step.divineSoul } : null;
}

/**
 * army_star 行 type/param 累加表 → 主角天赋加成。
 * 映射口径：spec_hp→HP 平值；spec_attack/spec_spell→ATK 平值；spec_defence→DEF 平值；
 * spec_strength→ATK%·spec_leadership→HP%·spec_power→DEF%（param/100）；
 * spec_fixeddamage→伤害加成%、spec_fixedprotection→减伤%、spec_heroic→暴击伤害%（param/100）；
 * spec_resilience / spec（speciality 表缺失）显式忽略；skill 行由技能体系处理，不入属性。
 */
export function mapMainHeroArmyStarTotals(
  totals: Readonly<Record<string, number>>,
): MainHeroTalentBonus {
  const num = (key: string): number => {
    const value = totals[key];
    return typeof value === 'number' && Number.isFinite(value) ? value : 0;
  };
  return {
    hpPct: roundStat(num('spec_leadership') / 100),
    atkPct: roundStat(num('spec_strength') / 100),
    defPct: roundStat(num('spec_power') / 100),
    spdFlat: 0,
    critRateBonus: 0,
    hpFlat: num('spec_hp'),
    atkFlat: num('spec_attack') + num('spec_spell'),
    defFlat: num('spec_defence'),
    dmgBonus: roundStat(num('spec_fixeddamage') / 100),
    dmgReduction: roundStat(num('spec_fixedprotection') / 100),
    critDamageBonus: roundStat(num('spec_heroic') / 100),
  };
}

function accumulateArmyStarRows(
  rows: readonly MainHeroArmyStarRow[],
  upToStars: number,
  filter: (row: MainHeroArmyStarRow) => boolean,
  totals: Record<string, number>,
): void {
  for (const row of rows) {
    if (row.value > upToStars) break;
    if (row.type === 'skill' || row.type === 'spec') continue;
    if (!filter(row)) continue;
    totals[row.type] = (totals[row.type] ?? 0) + row.param;
  }
}

/** 单形态页签加成：该形态区间内所有已点亮行的词条累加。 */
export function calcMainHeroFormTalentBonus(
  armyStars: readonly MainHeroArmyStarRow[],
  armyStarStarts: readonly MainHeroArmyStarStart[],
  formId: string,
  stars: number,
): MainHeroTalentBonus {
  const rows = getMainHeroTalentFormRows(armyStars, armyStarStarts, formId);
  const safe = clampMainHeroTalentStars(stars);
  const totals: Record<string, number> = {};
  accumulateArmyStarRows(rows, safe, () => true, totals);
  return mapMainHeroArmyStarTotals(totals);
}

/**
 * 实战生效总加成（原版 FormGeneral.apply_army_star 口径）：
 * 当前形态自身已点亮行 + 四形态全部 `isall` 已点亮行。
 */
export function calcMainHeroTalentActiveBonus(
  armyStars: readonly MainHeroArmyStarRow[],
  armyStarStarts: readonly MainHeroArmyStarStart[],
  currentFormId: string,
  starsByFormId: Readonly<Record<string, number>>,
): MainHeroTalentBonus {
  const totals: Record<string, number> = {};
  for (const cfg of MAIN_HERO_TALENT_CONFIGS) {
    const stars = clampMainHeroTalentStars(starsByFormId[cfg.formId] ?? 0);
    if (stars <= 0) continue;
    const rows = getMainHeroTalentFormRows(armyStars, armyStarStarts, cfg.formId);
    const isCurrent = cfg.formId === currentFormId;
    accumulateArmyStarRows(rows, stars, (row) => isCurrent || row.isall === true, totals);
  }
  return mapMainHeroArmyStarTotals(totals);
}

/** 合并多份主角天赋加成（星阶 + 星灵科技平战属性等），缺省字段按 0 处理。 */
export function addMainHeroTalentBonuses(
  ...bonuses: Array<Partial<MainHeroTalentBonus> | null | undefined>
): MainHeroTalentBonus {
  const sum = {
    hpPct: 0,
    atkPct: 0,
    defPct: 0,
    spdFlat: 0,
    critRateBonus: 0,
    hpFlat: 0,
    atkFlat: 0,
    defFlat: 0,
    dmgBonus: 0,
    dmgReduction: 0,
    critDamageBonus: 0,
  };
  for (const bonus of bonuses) {
    if (!bonus) continue;
    sum.hpPct += bonus.hpPct ?? 0;
    sum.atkPct += bonus.atkPct ?? 0;
    sum.defPct += bonus.defPct ?? 0;
    sum.spdFlat += bonus.spdFlat ?? 0;
    sum.critRateBonus += bonus.critRateBonus ?? 0;
    sum.hpFlat += bonus.hpFlat ?? 0;
    sum.atkFlat += bonus.atkFlat ?? 0;
    sum.defFlat += bonus.defFlat ?? 0;
    sum.dmgBonus += bonus.dmgBonus ?? 0;
    sum.dmgReduction += bonus.dmgReduction ?? 0;
    sum.critDamageBonus += bonus.critDamageBonus ?? 0;
  }
  return {
    hpPct: roundStat(sum.hpPct),
    atkPct: roundStat(sum.atkPct),
    defPct: roundStat(sum.defPct),
    spdFlat: sum.spdFlat,
    critRateBonus: roundStat(sum.critRateBonus),
    hpFlat: sum.hpFlat,
    atkFlat: sum.atkFlat,
    defFlat: sum.defFlat,
    dmgBonus: roundStat(sum.dmgBonus),
    dmgReduction: roundStat(sum.dmgReduction),
    critDamageBonus: roundStat(sum.critDamageBonus),
  };
}
