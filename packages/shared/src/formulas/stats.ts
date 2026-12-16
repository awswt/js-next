/**
 * 武将属性与战力公式（纯函数，无 I/O）。
 *
 * 聚合顺序：基础属性 + 等级线性成长 → 星级突破倍率 → 装备/星灵绝对值加成
 * → 建筑/科技/护符等百分比加成。所有结果均确定性舍入。
 */
import { z } from 'zod';
import { STAT_KEYS, type HeroTableRow, type StatKey } from '../schemas/tables.schema.js';

export const STAR_MULTIPLIER_PER_STAR = 0.1;
export const DEFAULT_CRIT_DAMAGE = 1.5;
export const MAX_DAMAGE_REDUCTION = 0.95;

export const StatBonusSchema = z.object({
  stat: z.enum(STAT_KEYS),
  value: z.number(),
});
export type StatBonus = z.infer<typeof StatBonusSchema>;

export const StatBonusArraySchema = z.array(StatBonusSchema);

export const ComputedStatsSchema = z.object({
  hp: z.number().int().min(1),
  atk: z.number().min(0),
  def: z.number().min(0),
  speed: z.number().min(0),
  critRate: z.number().min(0).max(1),
  critDamage: z.number().min(1),
  blockRate: z.number().min(0).max(1),
  dodgeRate: z.number().min(0).max(1),
  dmgBonus: z.number().min(0),
  dmgReduction: z.number().min(0).max(MAX_DAMAGE_REDUCTION),
  initRage: z.number().min(0).max(100),
});
export type ComputedStats = z.infer<typeof ComputedStatsSchema>;

/** 百分比/点数修正（hpPct: 0.1 = +10%；initRage 为怒气点数） */
export interface PercentageModifiers {
  hpPct?: number;
  atkPct?: number;
  defPct?: number;
  speedPct?: number;
  critRateBonus?: number;
  critDamageBonus?: number;
  blockRateBonus?: number;
  dodgeRateBonus?: number;
  dmgBonus?: number;
  dmgReduction?: number;
  initRage?: number;
}

export interface ComputeHeroStatsInput {
  hero: HeroTableRow;
  level: number;
  star: number;
  equipmentBonuses?: readonly StatBonus[];
  percentageBonuses?: PercentageModifiers;
}

const clamp = (value: number, min: number, max: number): number => Math.min(max, Math.max(min, value));

export function computeHeroStats(input: ComputeHeroStatsInput): ComputedStats {
  const { hero, level, star, equipmentBonuses = [], percentageBonuses = {} } = input;
  if (!Number.isInteger(level) || level < 1) {
    throw new RangeError(`Hero level must be a positive integer, got ${level}`);
  }
  if (!Number.isInteger(star) || star < 1) {
    throw new RangeError(`Hero star must be a positive integer, got ${star}`);
  }

  const flat: Record<StatKey, number> = {
    HP: 0,
    ATK: 0,
    DEF: 0,
    SPEED: 0,
    CRIT_RATE: 0,
    CRIT_DAMAGE: 0,
    DODGE_RATE: 0,
    BLOCK_RATE: 0,
  };
  for (const bonus of equipmentBonuses) {
    flat[bonus.stat] += bonus.value;
  }

  const growthSteps = level - 1;
  const starMultiplier = 1 + (star - 1) * STAR_MULTIPLIER_PER_STAR;
  const core = (base: number, growth: number): number => (base + growth * growthSteps) * starMultiplier;

  const hp = Math.max(1, Math.round((core(hero.base.hp, hero.growth.hp) + flat.HP) * (1 + (percentageBonuses.hpPct ?? 0))));
  const atk = Math.max(
    0,
    Math.round((core(hero.base.atk, hero.growth.atk) + flat.ATK) * (1 + (percentageBonuses.atkPct ?? 0))),
  );
  const def = Math.max(
    0,
    Math.round((core(hero.base.def, hero.growth.def) + flat.DEF) * (1 + (percentageBonuses.defPct ?? 0))),
  );
  const speed = Math.max(
    0,
    Math.round((core(hero.base.speed, hero.growth.speed) + flat.SPEED) * (1 + (percentageBonuses.speedPct ?? 0))),
  );

  const critRate = clamp(hero.base.critRate + flat.CRIT_RATE + (percentageBonuses.critRateBonus ?? 0), 0, 1);
  const critDamage = Math.max(
    1,
    hero.base.critDamage + flat.CRIT_DAMAGE + (percentageBonuses.critDamageBonus ?? 0),
  );
  const blockRate = clamp(hero.base.blockRate + flat.BLOCK_RATE + (percentageBonuses.blockRateBonus ?? 0), 0, 1);
  const dodgeRate = clamp(hero.base.dodgeRate + flat.DODGE_RATE + (percentageBonuses.dodgeRateBonus ?? 0), 0, 1);
  const dmgBonus = Math.max(0, percentageBonuses.dmgBonus ?? 0);
  const dmgReduction = clamp(percentageBonuses.dmgReduction ?? 0, 0, MAX_DAMAGE_REDUCTION);
  const initRage = clamp(percentageBonuses.initRage ?? 0, 0, 100);

  return {
    hp,
    atk,
    def,
    speed,
    critRate,
    critDamage,
    blockRate,
    dodgeRate,
    dmgBonus,
    dmgReduction,
    initRage,
  };
}

/**
 * 单武将战力 = 0.15*HP + 4*ATK + 2*DEF + 1.5*SPEED
 * + 100*暴击率*暴击伤害 + 100*(闪避率+格挡率) + 200*(增伤+免伤) + 2*初始怒气。
 */
export function computeHeroCombatPower(stats: ComputedStats): number {
  const value =
    stats.hp * 0.15 +
    stats.atk * 4 +
    stats.def * 2 +
    stats.speed * 1.5 +
    stats.critRate * stats.critDamage * 100 +
    (stats.dodgeRate + stats.blockRate) * 100 +
    (stats.dmgBonus + stats.dmgReduction) * 200 +
    stats.initRage * 2;
  return Math.max(0, Math.round(value));
}

export function computeCombatPower(units: readonly ComputedStats[]): number {
  return units.reduce((total, stats) => total + computeHeroCombatPower(stats), 0);
}
