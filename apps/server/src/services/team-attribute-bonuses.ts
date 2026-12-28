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
 *
 * 注意（Wave 6A T6A-8 核查结论）：封神榜神格槽/成就加成（`god_list_chengjius` 216 条，
 * 经 `summarizeGodListBonuses` 汇总）不属于本汇聚点。它由 `loadWp14aGodListBonuses` 单独加载，
 * 在 `buildPlayerModifierSet` 中经 `applyGodListModifiers` 直接并入 `mods.teamBonuses` 与百分比词条，
 * 并在 `settlePlayerState` → `computeRoster` 同步结算战力；此处绝不可重复登记，否则会双倍计入。
 */
import {
  emptyWp10Percentage,
  mergeWp10PropertyAttributeBonuses,
  resolveWp12PuzzleBonusContribution,
  type Wp12PuzzleBonusContribution,
  type SpiritsParityData,
  type Wp10PropertyAttributeBonuses,
} from '@js/shared';
import { resolveSpiritSpecBonuses } from './spirit-specs.js';
import { getActiveEquippedTitleId } from './quests.js';
import { loadWp12Content } from './wp12-content.js';
import { loadWp13Catalog } from './wp13-guild-nation.js';
import type { LoadedTables } from '../config/table-loader.js';
import type { Repositories } from '../db/repositories.js';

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
  cityPuzzle?: Wp12PuzzleBonusContribution | null;
  guildTechTemplates?: readonly { id: number; param1?: number }[] | null;
  guildTechLevels?: readonly { techId: number; level: number }[] | null;
  equippedTitleId?: number | null;
}

/**
 * 原版拼图完成只解锁图鉴藏品（英雄/法宝实例/灵兽技能等），战力由藏品所属系统结算。
 * 这里保留 cityPuzzle 来源并显式返回零值，绝不能把同一藏品再叠加一次品质属性。
 */
export function resolveCityPuzzleAttributeBonuses(
  contribution: Wp12PuzzleBonusContribution | null | undefined,
): Wp10PropertyAttributeBonuses {
  void contribution?.completedTemplateIds.length;
  return { flatBonuses: [], percentageBonuses: emptyWp10Percentage() };
}

/**
 * 同盟科技 6/7 分别是全队攻击/防御强化。模板 param1 为每级百分点（0.3 = 0.3%），
 * 只有已加入同盟的玩家读取本盟科技等级；其余科技（等级上限/返还/资源）不冒充战斗属性。
 */
export function resolveLegionTechAttributeBonuses(
  templates: readonly { id: number; param1?: number }[] | null | undefined,
  levels: readonly { techId: number; level: number }[] | null | undefined,
): Wp10PropertyAttributeBonuses {
  const percentage = emptyWp10Percentage();
  const levelByTech = new Map((levels ?? []).map((row) => [row.techId, Math.max(0, row.level)]));
  for (const techId of [6, 7] as const) {
    const template = (templates ?? []).find((row) => row.id === techId);
    const perLevel = template?.param1;
    const level = levelByTech.get(techId) ?? 0;
    if (typeof perLevel !== 'number' || !Number.isFinite(perLevel) || perLevel <= 0) continue;
    const pct = (level * perLevel) / 100;
    if (techId === 6) percentage.atkPct = (percentage.atkPct ?? 0) + pct;
    else percentage.defPct = (percentage.defPct ?? 0) + pct;
  }
  return { flatBonuses: [], percentageBonuses: percentage };
}

/** 原版 achievements 表没有战斗属性字段；称号只做展示，不能编造攻防加成。 */
export function resolveTitleAttributeBonuses(
  equippedTitleId: number | null | undefined,
): Wp10PropertyAttributeBonuses {
  void equippedTitleId;
  return { flatBonuses: [], percentageBonuses: emptyWp10Percentage() };
}

/** 加载当前玩家全部全队词条类加成（与主城结算 / 战斗上下文 / 竞技场共用同一入口）。 */
export function buildTeamAttributeBonuses(input: TeamAttributeBonusInput): Wp10PropertyAttributeBonuses | undefined {
  const sources: TeamAttributeBonusSource[] = [];
  if (input.spiritsParity && input.spiritRow) {
    sources.push({ key: 'spiritSpec', bonuses: resolveSpiritSpecBonuses(input.spiritsParity, input.spiritRow) });
  }
  if (input.cityPuzzle) {
    sources.push({ key: 'cityPuzzle', bonuses: resolveCityPuzzleAttributeBonuses(input.cityPuzzle) });
  }
  if (input.guildTechLevels) {
    sources.push({
      key: 'legionTech',
      bonuses: resolveLegionTechAttributeBonuses(input.guildTechTemplates, input.guildTechLevels),
    });
  }
  if (input.equippedTitleId !== undefined) {
    sources.push({ key: 'title', bonuses: resolveTitleAttributeBonuses(input.equippedTitleId) });
  }
  return combineTeamAttributeBonuses(sources);
}

/** 面板、实战、竞技场与战力拆解共用的异步加载入口，避免各调用点漏接来源。 */
export async function loadTeamAttributeBonuses(
  repos: Repositories,
  tablesDir: string,
  playerId: string,
  input: Pick<TeamAttributeBonusInput, 'spiritsParity' | 'spiritRow'> & {
    tables?: LoadedTables;
    now?: number;
  },
): Promise<Wp10PropertyAttributeBonuses | undefined> {
  const [content, catalog, pieces, guildTechLevels, titles] = await Promise.all([
    loadWp12Content(tablesDir),
    loadWp13Catalog({ tables: { dir: tablesDir } }),
    repos.teamAttributeSources.listCodexPieces(playerId),
    repos.teamAttributeSources.listGuildTechs(playerId),
    repos.titles.listByPlayer(playerId),
  ]);
  const owned: Record<string, number> = {};
  for (const row of pieces) owned[String(row.templateId)] = row.pieces;
  const guildTechTemplates = (catalog.tables.guild_tech_templates ?? []).map((row) => ({
    id: Number(row.id),
    ...(typeof row.param1 === 'number' ? { param1: row.param1 } : {}),
  }));
  const equippedTitleId = input.tables
    ? getActiveEquippedTitleId(input.tables, titles, input.now ?? Date.now())
    : (titles.find((row) => row.isEquipped)?.titleId ?? null);
  return buildTeamAttributeBonuses({
    ...input,
    cityPuzzle: resolveWp12PuzzleBonusContribution(content.treasureCodex.templates, owned),
    guildTechTemplates,
    guildTechLevels,
    equippedTitleId,
  });
}
