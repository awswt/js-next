/**
 * Phase 9.5 WP2：五种原版特殊通关条件的纯函数判定。
 *
 * 所有输入均来自服务端权威战斗产物与玩家上阵快照，不接收客户端自报结果。
 */
import type { BattleEvent, BattleReport } from '../battle/types.js';
import type {
  CampaignConditionResult,
  CampaignTroopCondition,
} from '../schemas/campaign-condition.schema.js';
import { MAIN_HERO_FORM_BY_ID } from './main-hero-forms.js';

export interface CampaignConditionPlayerUnit {
  id: string;
  templateId: string;
}

export interface CampaignConditionEvaluationContext {
  report: BattleReport;
  mainHeroFormId: string;
  /** 本场上阵的我方单位（id = player_hero.id，templateId = 武将模板 ID）。 */
  playerUnits: readonly CampaignConditionPlayerUnit[];
}

export interface CampaignConditionEvaluationSummary {
  results: CampaignConditionResult[];
  allMet: boolean;
  metCount: number;
}

export function legacyGeneralTemplateId(param0: number): string {
  return `hero_gen_${param0}`;
}

type DamageEvent =
  | Extract<BattleEvent, { kind: 'DAMAGE' }>
  | Extract<BattleEvent, { kind: 'DOT' }>;

function isDamageEvent(event: BattleEvent): event is DamageEvent {
  return event.kind === 'DAMAGE' || event.kind === 'DOT';
}

function unitTookDamage(report: BattleReport, unitId: string): boolean {
  const inSetup = report.setupEvents.some(
    (event) => isDamageEvent(event) && event.targetId === unitId,
  );
  if (inSetup) return true;
  for (const round of report.rounds) {
    for (const action of round.actions) {
      if (action.events.some((event) => isDamageEvent(event) && event.targetId === unitId)) {
        return true;
      }
    }
    // 灵兽开场技能同样属于权威战报的伤害来源，必须纳入「全程无伤」判定。
    for (const spiritAction of round.spiritActions ?? []) {
      if (spiritAction.events.some((event) => isDamageEvent(event) && event.targetId === unitId)) {
        return true;
      }
    }
  }
  return false;
}

export function evaluateCampaignCondition(
  condition: CampaignTroopCondition,
  context: CampaignConditionEvaluationContext,
): CampaignConditionResult {
  const won = context.report.summary.winnerSide === 'PLAYER';
  const base = {
    conditionId: condition.id,
    kind: condition.kind,
    description: condition.description,
  };

  switch (condition.kind) {
    case 'MAX_ROUNDS': {
      const rounds = context.report.summary.roundsPlayed;
      return {
        ...base,
        met: won && rounds <= condition.param0,
        actual: `${rounds} 回合`,
        expected: `≤ ${condition.param0} 回合`,
      };
    }
    case 'MAX_UNITS': {
      const count = context.playerUnits.length;
      return {
        ...base,
        met: won && count < condition.param0,
        actual: `出战 ${count} 人`,
        expected: `少于 ${condition.param0} 人`,
      };
    }
    case 'REQUIRE_HERO': {
      const requiredTemplateId = legacyGeneralTemplateId(condition.param0);
      const deployed = context.playerUnits.find(
        (unit) =>
          unit.templateId === requiredTemplateId ||
          unit.templateId === String(condition.param0),
      );
      return {
        ...base,
        met: won && deployed !== undefined,
        actual: deployed ? `${condition.paramLabel}已出战` : `${condition.paramLabel}未出战`,
        expected: `${condition.paramLabel}必须出战`,
      };
    }
    case 'REQUIRE_MAIN_FORM': {
      const form = MAIN_HERO_FORM_BY_ID.get(context.mainHeroFormId);
      const met = won && form?.starDomainId === condition.param0;
      return {
        ...base,
        met,
        actual: form
          ? `主角形态：${form.name}（星域 ${form.starDomainId}）`
          : `主角形态：${context.mainHeroFormId}`,
        expected: `主角需使用星域 ${condition.param0}（${condition.paramLabel}）`,
      };
    }
    case 'NO_DAMAGE_HERO': {
      const requiredTemplateId = legacyGeneralTemplateId(condition.param0);
      const deployed = context.playerUnits.find(
        (unit) =>
          unit.templateId === requiredTemplateId ||
          unit.templateId === String(condition.param0),
      );
      if (!deployed) {
        return {
          ...base,
          met: false,
          actual: `${condition.paramLabel}未出战`,
          expected: `${condition.paramLabel}出战且全程无伤`,
        };
      }
      const tookDamage = unitTookDamage(context.report, deployed.id);
      return {
        ...base,
        met: won && !tookDamage,
        actual: tookDamage ? `${condition.paramLabel}受到伤害` : `${condition.paramLabel}全程无伤`,
        expected: `${condition.paramLabel}出战且全程无伤`,
      };
    }
  }
}

export function evaluateCampaignConditions(
  conditions: readonly CampaignTroopCondition[],
  context: CampaignConditionEvaluationContext,
): CampaignConditionEvaluationSummary {
  const results = conditions.map((condition) => evaluateCampaignCondition(condition, context));
  const metCount = results.filter((result) => result.met).length;
  return {
    results,
    allMet: results.length === 0 || metCount === results.length,
    metCount,
  };
}
