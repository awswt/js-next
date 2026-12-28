/**
 * R3-C / Wave R5 主角进阶公式：星灵科技（star_techs，扣费参悟）、形态解锁进度、主动绝技战斗效果装配。
 *
 * - 全部阈值/数值来自 `main-hero-progression.json`（配置驱动，不硬编码）；
 * - 星灵科技进度由持久化节点 id 驱动（`star_tech_level`）：原版 `CSStarTechUpgrade` 扣
 *   `require_practice` 修为后返回新节点与新余额，因此 `level` 是已点亮节点中的最大 `id`
 *   （0 表示未点亮；界面「星灵科技 Lv.70/84/98」即节点 id）；
 * - 已点亮节点累加原始 spec_* 值，映射为主角平战属性；
 * - 天赋页 75% 预览门槛取自配置 `talentPagePreviewThreshold`。
 */
import type { BattleSkill } from '../battle/types.js';
import type {
  MainHeroActiveSkillCombat,
  MainHeroFormUnlockProgress,
  MainHeroProgressionConfig,
  MainHeroStarTechRow,
  MainHeroStarTechSummary,
} from '../schemas/main-hero-star-progression.schema.js';

/** 星灵节点按原表 value 升序（value 1..196 即原版 star_tech 序号）。 */
export function sortMainHeroStarTechRows(
  rows: readonly MainHeroStarTechRow[],
): MainHeroStarTechRow[] {
  return [...rows].sort((a, b) => a.value - b.value || a.id - b.id);
}

/** 将任意等级归一化为「已点亮的最高节点 id」（非法/0 → 0）。 */
export function normalizeMainHeroStarTechLevel(
  rows: readonly MainHeroStarTechRow[],
  level: number,
): number {
  const safe = Number.isFinite(level) ? Math.floor(level) : 0;
  if (safe <= 0) return 0;
  let best = 0;
  for (const row of rows) {
    if (row.id <= safe && row.id > best) best = row.id;
  }
  return best;
}

/** 已点亮的星灵节点行（按 value 升序）。 */
export function getActivatedMainHeroStarTechRows(
  rows: readonly MainHeroStarTechRow[],
  level: number,
): MainHeroStarTechRow[] {
  const normalized = normalizeMainHeroStarTechLevel(rows, level);
  return sortMainHeroStarTechRows(rows).filter((row) => row.id <= normalized);
}

/** 下一可参悟的星灵节点（未点亮节点中 value 最小的一行）。 */
export function findNextMainHeroStarTechRow(
  rows: readonly MainHeroStarTechRow[],
  level: number,
): MainHeroStarTechRow | null {
  const normalized = normalizeMainHeroStarTechLevel(rows, level);
  return sortMainHeroStarTechRows(rows).find((row) => row.id > normalized) ?? null;
}

/**
 * 主角星灵科技总览：由持久化节点 id 推导已点亮节点、累计属性与技能。
 * `practice` 仅为当前可用修为余额（展示口径），不参与节点解锁判定。
 */
export function buildMainHeroStarTechSummary(
  config: Pick<MainHeroProgressionConfig, 'starTechs' | 'talentPagePreviewThreshold'>,
  input: { level: number; practice: number },
): MainHeroStarTechSummary {
  const rows = sortMainHeroStarTechRows(config.starTechs);
  const level = normalizeMainHeroStarTechLevel(rows, input.level);
  const activated = rows.filter((row) => row.id <= level);
  const next = rows.find((row) => row.id > level) ?? null;
  const numericTotals: Record<string, number> = {};
  const skillIds = new Set<string>();
  for (const row of activated) {
    const slots: Array<[string | undefined, number | undefined]> = [
      [row.bonus1_type, row.bonus1_param],
      [row.bonus2_type, row.bonus2_param],
      [row.bonus3_type, row.bonus3_param],
    ];
    for (const [type, param] of slots) {
      if (!type || param === undefined) continue;
      if (type === 'skill') {
        skillIds.add(String(param));
        continue;
      }
      // army_type 的 param 是形态 id，不进入数值累加（形态解锁由节点 id 判定）。
      if (type === 'army_type') continue;
      numericTotals[type] = (numericTotals[type] ?? 0) + param;
    }
  }
  return {
    level,
    practice: Number.isFinite(input.practice) ? Math.max(0, Math.floor(input.practice)) : 0,
    value: activated.at(-1)?.value ?? 0,
    eligibleCount: activated.length,
    totalCount: rows.length,
    nextValue: next ? next.value : null,
    nextName: next ? next.name : null,
    nextRequirePractice: next ? next.require_practice : null,
    numericTotals,
    grantedSkillIds: Array.from(skillIds),
    talentPagePreviewThreshold: config.talentPagePreviewThreshold,
  };
}

/** 将 star_techs 的 spec_* 累加值映射为主角平战属性（spec_attack + spec_spell 合计为攻击）。 */
export function mapStarTechTotalsToFlatBonuses(numericTotals: Record<string, number>): {
  hpFlat: number;
  atkFlat: number;
  defFlat: number;
} {
  const num = (key: string): number => {
    const value = numericTotals[key];
    return typeof value === 'number' && Number.isFinite(value) ? value : 0;
  };
  return {
    hpFlat: num('spec_hp'),
    atkFlat: num('spec_attack') + num('spec_spell'),
    defFlat: num('spec_defence'),
  };
}

/** 把配置里的主动绝技效果装配进 BattleSkill（无配置时原样返回）。 */
export function mergeMainHeroSkillCombat(
  skill: BattleSkill,
  combat: MainHeroActiveSkillCombat | undefined,
): BattleSkill {
  if (!combat || combat.effects.length === 0) return skill;
  return {
    ...skill,
    effects: combat.effects.map((effect) => ({ ...effect })),
  };
}

/**
 * 形态解锁进度与 75% 预览门槛判定。
 * 形态 1002/1003/1004 由星灵科技节点 id（`unlock.level` = 70/84/98）解锁：
 * `progress = min(1, starTechLevel / unlock.level)`。
 */
export function calcMainHeroFormUnlockProgress(
  formId: string,
  unlock: { kind: 'initial' } | { kind: 'star-tech'; level: number; requirePractice: number },
  starTechLevel: number,
  owned: boolean,
  previewThreshold: number,
): MainHeroFormUnlockProgress {
  if (unlock.kind === 'initial') {
    return {
      formId,
      owned,
      requiredLevel: 0,
      requiredPractice: 0,
      progress: 1,
      previewUnlocked: true,
    };
  }
  const requiredLevel = Math.max(0, Math.floor(unlock.level));
  const safeLevel = Number.isFinite(starTechLevel) ? Math.max(0, Math.floor(starTechLevel)) : 0;
  const progress = owned || requiredLevel <= 0 ? 1 : Math.min(1, safeLevel / requiredLevel);
  const previewUnlocked = owned || progress >= previewThreshold;
  return {
    formId,
    owned,
    requiredLevel: unlock.level,
    requiredPractice: Math.max(0, unlock.requirePractice),
    progress: Math.round(progress * 10000) / 10000,
    previewUnlocked,
  };
}

/** 星灵节点技能发放：已点亮节点（id <= level）的 skill 槽位即为已获得主动技。 */
export function collectStarTechGrantedSkillIds(
  starRows: readonly MainHeroStarTechRow[],
  starTechLevel: number,
): string[] {
  const skillIds = new Set<string>();
  for (const row of getActivatedMainHeroStarTechRows(starRows, starTechLevel)) {
    const slots: Array<[string | undefined, number | undefined]> = [
      [row.bonus1_type, row.bonus1_param],
      [row.bonus2_type, row.bonus2_param],
      [row.bonus3_type, row.bonus3_param],
    ];
    for (const [type, param] of slots) {
      if (type === 'skill' && param !== undefined) skillIds.add(String(param));
    }
  }
  return Array.from(skillIds);
}
