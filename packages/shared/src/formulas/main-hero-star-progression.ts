/**
 * R3-C 主角进阶公式：星灵科技进度、形态解锁进度、主动绝技战斗效果装配。
 *
 * - 全部阈值/数值来自 `main-hero-progression.json`（配置驱动，不硬编码）；
 * - 星灵节点累加 `calculateStarTechState` 的原始 spec_* 值，映射为主角平战属性；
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
import { calculateStarTechState } from './star-progression.js';

/**
 * 计算星灵科技使用的累计修为进度（单调不减，剔除创角赠送的初始天赋修为）。
 *
 * 约定：目前全服仅主角天赋升星消费修为；余额 + 已消耗天赋修为 - 初始赠送修为
 * 可确保新号为 0（不白嫖星灵节点与绝技），且天赋升星扣费不会导致星灵节点倒退。
 * 若未来新增非天赋修为消费口，需升级为独立持久化的累计获取修为字段。
 */
export function calcMainHeroStarTechPractice(
  walletPractice: number,
  talentSpentPractice: number,
  initialPractice: number,
): number {
  const safeWallet = Number.isFinite(walletPractice) ? Math.max(0, Math.floor(walletPractice)) : 0;
  const safeSpent = Number.isFinite(talentSpentPractice) ? Math.max(0, Math.floor(talentSpentPractice)) : 0;
  const safeInit = Number.isFinite(initialPractice) ? Math.max(0, Math.floor(initialPractice)) : 0;
  return Math.max(0, safeWallet + safeSpent - safeInit);
}

/** 主角星灵科技总览：由当前修为推导连续可达成的节点。 */
export function buildMainHeroStarTechSummary(
  config: Pick<MainHeroProgressionConfig, 'starTechs' | 'talentPagePreviewThreshold'>,
  practice: number,
): MainHeroStarTechSummary {
  const safePractice = Math.max(0, Math.floor(practice));
  const rows = [...config.starTechs].sort((a, b) => a.value - b.value || a.id - b.id);
  const state = calculateStarTechState(rows, {
    practice: safePractice,
    unlockedIds: rows.map((row) => row.id),
  });

  let value = 0;
  const sortedStates = [...state.rows].sort(
    (a, b) => a.row.value - b.row.value || a.row.id - b.row.id,
  );
  for (const item of sortedStates) {
    if (!item.eligible) break;
    value = item.row.value;
  }
  const nextState = sortedStates.find((item) => !item.eligible) ?? null;
  const grantedSkillIds = Array.from(
    new Set(state.grantedSkills.map((grant) => String(grant.param))),
  );

  return {
    practice: safePractice,
    value,
    eligibleCount: state.eligibleCount,
    totalCount: rows.length,
    nextValue: nextState ? nextState.row.value : null,
    nextName: nextState ? nextState.row.name : null,
    nextRequirePractice: nextState ? nextState.row.require_practice : null,
    numericTotals: { ...state.numericTotals },
    grantedSkillIds,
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

/** 形态解锁进度与 75% 预览门槛判定。 */
export function calcMainHeroFormUnlockProgress(
  formId: string,
  unlock: { kind: 'initial' } | { kind: 'star-tech'; level: number; requirePractice: number },
  playerLevel: number,
  practice: number,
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
  const requiredPractice = Math.max(0, unlock.requirePractice);
  const progress =
    requiredPractice <= 0 ? 1 : Math.min(1, Math.max(0, practice / requiredPractice));
  const previewUnlocked = owned || progress >= previewThreshold;
  return {
    formId,
    owned,
    requiredLevel: unlock.level,
    requiredPractice,
    progress: Math.round(progress * 10000) / 10000,
    previewUnlocked,
  };
}

/** 星灵节点技能发放：按已达成节点（连续 eligible）的 skill 奖励过滤出可行形态主动技。 */
export function collectStarTechGrantedSkillIds(
  starRows: readonly MainHeroStarTechRow[],
  practice: number,
): string[] {
  const sorted = [...starRows].sort((a, b) => a.value - b.value || a.id - b.id);
  const state = calculateStarTechState(sorted, {
    practice: Math.max(0, Math.floor(practice)),
    unlockedIds: sorted.map((row) => row.id),
  });
  return Array.from(new Set(state.grantedSkills.map((grant) => String(grant.param))));
}
