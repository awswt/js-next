/**
 * R3-A S0-4 — 全队词条属性加成的统一挂载点（纯汇聚 + 来源登记，不触碰数据库）。
 *
 * 所有「不归属单名武将、对全军生效」的词条类属性加成都从这里进入统一战力管道：
 * - 已接入：灵兽专精 `spirit_spec_*`（WP3，`resolveSpiritSpecBonuses`）；
 * - 预留来源（后续切片按同一 `Wp10PropertyAttributeBonuses` 口径在此追加加载）：
 *   主城拼图（46）、军团科技（48）、称号（68）。
 *
 * 汇聚结果由 `computeRoster` → `PlayerModifierSet.teamAttributeBonuses` →
 * `computeHeroStatsForRow` 并入面板属性与战斗单位（与 WP10 词条同口径）。
 */
import {
  mergeWp10PropertyAttributeBonuses,
  type SpiritsParityData,
  type Wp10PropertyAttributeBonuses,
} from '@js/shared';
import { resolveSpiritSpecBonuses } from './spirit-specs.js';

/** 全队词条加成的来源标识（用于审计与后续扩展）。 */
export type TeamAttributeBonusSourceKey = 'spiritSpec' | 'cityPuzzle' | 'legionTech' | 'title';

export interface TeamAttributeBonusSource {
  key: TeamAttributeBonusSourceKey;
  bonuses: Wp10PropertyAttributeBonuses;
}

/** 纯函数：把各来源汇聚为一份全队词条加成；无任何有效加成（或全部来源为空）时返回 undefined。 */
export function combineTeamAttributeBonuses(
  sources: readonly (TeamAttributeBonusSource | null | undefined)[],
): Wp10PropertyAttributeBonuses | undefined {
  return mergeWp10PropertyAttributeBonuses(sources.map((source) => source?.bonuses));
}

export interface TeamAttributeBonusInput {
  /** 灵兽配置投影（未加载/无数据时传 null/undefined） */
  spiritsParity?: SpiritsParityData | null;
  /** 玩家灵兽状态行（未建行时传 null/undefined） */
  spiritRow?: { level: number; specsJson: string } | null;
}

/** 加载当前玩家全部全队词条类加成（与主城结算 / 战斗上下文 / 竞技场共用同一入口）。 */
export function buildTeamAttributeBonuses(input: TeamAttributeBonusInput): Wp10PropertyAttributeBonuses | undefined {
  const sources: TeamAttributeBonusSource[] = [];
  if (input.spiritsParity && input.spiritRow) {
    sources.push({ key: 'spiritSpec', bonuses: resolveSpiritSpecBonuses(input.spiritsParity, input.spiritRow) });
  }
  // 预留挂载位：主城拼图（46）→ key 'cityPuzzle'；军团科技（48）→ key 'legionTech'；称号（68）→ key 'title'
  return combineTeamAttributeBonuses(sources);
}
