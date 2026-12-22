import { describe, expect, it } from 'vitest';
import type { BattleReport } from '../battle/types.js';
import {
  evaluateCampaignCondition,
  evaluateCampaignConditions,
  type CampaignConditionEvaluationContext,
} from './campaign-conditions.js';
import type { CampaignTroopCondition } from '../schemas/campaign-condition.schema.js';

const BASE_REPORT: BattleReport = {
  engineVersion: '1.0.0',
  mode: 'PVE',
  seed: 7,
  firstMover: 'PLAYER',
  maxRounds: 20,
  maxRage: 100,
  setupEvents: [],
  rounds: [],
  finalUnits: [
    {
      id: 'hero_row_1',
      side: 'PLAYER',
      slot: 0,
      name: '管亥',
      hp: 1000,
      maxHp: 1000,
      rage: 0,
      alive: true,
      buffs: [],
    },
    {
      id: 'enemy_0',
      side: 'ENEMY',
      slot: 0,
      name: '敌将',
      hp: 0,
      maxHp: 800,
      rage: 0,
      alive: false,
      buffs: [],
    },
  ],
  summary: {
    winnerSide: 'PLAYER',
    loserSide: 'ENEMY',
    outcomeReason: 'ANNIHILATION',
    roundsPlayed: 4,
    stars: 3,
    firstMover: 'PLAYER',
    playerSurvivors: 1,
    enemySurvivors: 0,
    playerHpPct: 100,
    enemyHpPct: 0,
    playerTotalDamage: 800,
    enemyTotalDamage: 0,
  },
};

function condition(
  kind: CampaignTroopCondition['kind'],
  param0: number,
  conditionType: number,
): CampaignTroopCondition {
  return {
    id: `condition_test_${kind}`,
    sourceId: conditionType + 1,
    campaignId: 215,
    troopIndex: 1,
    conditionType,
    kind,
    param0,
    paramLabel: kind === 'REQUIRE_HERO' || kind === 'NO_DAMAGE_HERO' ? '管亥' : String(param0),
    description: `${kind} 测试条件`,
    stageId: null,
    chapter: null,
    stageIndex: null,
  };
}

function context(overrides: Partial<CampaignConditionEvaluationContext> = {}): CampaignConditionEvaluationContext {
  return {
    report: BASE_REPORT,
    mainHeroFormId: '1002',
    playerUnits: [{ id: 'hero_row_1', templateId: 'hero_gen_188' }],
    ...overrides,
  };
}

describe('evaluateCampaignConditions — 五种原版特殊通关条件', () => {
  it('MAX_ROUNDS：在 N 回合内战胜敌人', () => {
    const def = condition('MAX_ROUNDS', 6, 0);
    expect(evaluateCampaignCondition(def, context()).met).toBe(true);
    const slowReport: BattleReport = {
      ...BASE_REPORT,
      summary: { ...BASE_REPORT.summary, roundsPlayed: 7 },
    };
    expect(evaluateCampaignCondition(def, context({ report: slowReport })).met).toBe(false);
  });

  it('MAX_UNITS：出战人数必须少于 N 人', () => {
    const def = condition('MAX_UNITS', 6, 1);
    expect(evaluateCampaignCondition(def, context()).met).toBe(true);
    expect(
      evaluateCampaignCondition(
        def,
        context({
          playerUnits: Array.from({ length: 6 }, (_, index) => ({
            id: `u_${index}`,
            templateId: `hero_gen_${index + 1}`,
          })),
        }),
      ).met,
    ).toBe(false);
  });

  it('REQUIRE_HERO：原版 general id 映射为 hero_gen_<id> 且必须上阵', () => {
    const def = condition('REQUIRE_HERO', 188, 2);
    expect(evaluateCampaignCondition(def, context()).met).toBe(true);
    expect(
      evaluateCampaignCondition(
        def,
        context({ playerUnits: [{ id: 'other', templateId: 'hero_gen_30' }] }),
      ).met,
    ).toBe(false);
  });

  it('REQUIRE_MAIN_FORM：比较主角形态星域 2002/2004/2006/2008', () => {
    const def = condition('REQUIRE_MAIN_FORM', 2004, 3);
    expect(evaluateCampaignCondition(def, context({ mainHeroFormId: '1002' })).met).toBe(true);
    expect(evaluateCampaignCondition(def, context({ mainHeroFormId: '1001' })).met).toBe(false);
  });

  it('NO_DAMAGE_HERO：指定武将必须上阵且全程未受伤害', () => {
    const def = condition('NO_DAMAGE_HERO', 188, 4);
    expect(evaluateCampaignCondition(def, context()).met).toBe(true);
    expect(
      evaluateCampaignCondition(
        def,
        context({ playerUnits: [{ id: 'other', templateId: 'hero_gen_30' }] }),
      ).met,
    ).toBe(false);

    const damagedReport: BattleReport = {
      ...BASE_REPORT,
      rounds: [
        {
          round: 1,
          actions: [
            {
              actorId: 'enemy_0',
              actorSide: 'ENEMY',
              actorSlot: 0,
              actionType: 'NORMAL_ATTACK',
              skillId: 'skill_enemy',
              skillName: '敌袭',
              targetIds: ['hero_row_1'],
              events: [
                {
                  kind: 'DAMAGE',
                  sourceId: 'enemy_0',
                  targetId: 'hero_row_1',
                  amount: 100,
                  hpDamage: 100,
                  shieldAbsorbed: 0,
                  critical: false,
                  blocked: false,
                  killed: false,
                  hpAfter: 900,
                },
              ],
              actorHpAfter: 800,
              actorRageAfter: 50,
            },
          ],
        },
      ],
    };
    const result = evaluateCampaignCondition(def, context({ report: damagedReport }));
    expect(result.met).toBe(false);
    expect(result.actual).toContain('受到伤害');
  });

  it('汇总函数在条件为空时视为全部达成，并统计 metCount', () => {
    expect(evaluateCampaignConditions([], context()).allMet).toBe(true);
    const summary = evaluateCampaignConditions(
      [condition('MAX_ROUNDS', 6, 0), condition('REQUIRE_MAIN_FORM', 2004, 3)],
      context({ mainHeroFormId: '1001' }),
    );
    expect(summary.allMet).toBe(false);
    expect(summary.metCount).toBe(1);
  });
});
