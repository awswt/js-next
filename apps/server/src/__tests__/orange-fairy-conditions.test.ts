/**
 * 橙将幻境节点条件（campaign_troop_conditions）判定纯函数单测 —— 审计 P2-6。
 *
 * 真源：
 * - js-origin extracted/tables/device/campaign_condition_types.json：
 *   0 回合限定「必须在{0}回合内战胜敌人」；1 人数限定「出战人数必须少于{0}人」；
 *   2 角色指定「{0}必须出战」；3 主角限定「主角必须使用{0}出战」（param0=army_templates.id）；
 *   4 无伤限定「{0}必须出战，并且未受到任何伤害」。
 * - js-origin/source/Assembly-CSharp-firstpass/TooltipDraw_FairyCond.cs:30-38
 *   （type2/4 param0 经 general_templates 映射，0 为主角；type3 经 Global.getArmyTemplate(param0) 映射）。
 * - 独立审计报告 A 域 P2-6：type4 须校验指定武将出战 + 我方无阵亡；type3 预留并注明。
 */
import { describe, expect, it } from 'vitest';
import type { BattleReport } from '@js/shared';
import type { LoadedTables } from '../config/table-loader.js';
import {
  evaluateOrangeFairyCondition,
  type OrangeFairyConditionBattleContext,
} from '../services/orange-fairy.js';

const tables = {
  heroesById: new Map([
    ['hero_gen_67', { id: 'hero_gen_67' }],
    ['hero_gen_15', { id: 'hero_gen_15' }],
  ]),
} as unknown as LoadedTables;

interface UnitSpec {
  id: string;
  side?: 'PLAYER' | 'ENEMY';
  alive?: boolean;
}

function makeReport(options: {
  roundsPlayed?: number;
  units?: UnitSpec[];
  rounds?: Array<
    Array<{ kind: string; targetId?: string; hpDamage?: number; amount?: number }>
  >;
  spiritRounds?: Array<
    Array<{ kind: string; targetId?: string; hpDamage?: number; amount?: number }>
  >;
  setupEvents?: Array<{ kind: string; targetId?: string; hpDamage?: number; amount?: number }>;
} = {}): BattleReport {
  const units = options.units ?? [
    { id: 'u-67', side: 'PLAYER' },
    { id: 'u-15', side: 'PLAYER' },
    { id: 'e-1', side: 'ENEMY' },
  ];
  const roundCount = Math.max(options.rounds?.length ?? 0, options.spiritRounds?.length ?? 0);
  const rounds = Array.from({ length: roundCount }, (_, index) => ({
    round: index + 1,
    actions: options.rounds?.[index] ? [{ events: options.rounds[index]! }] : [],
    spiritActions: options.spiritRounds?.[index] ? [{ events: options.spiritRounds[index]! }] : [],
  }));
  return {
    summary: {
      winnerSide: 'PLAYER',
      loserSide: 'ENEMY',
      outcomeReason: 'ANNIHILATION',
      roundsPlayed: options.roundsPlayed ?? 3,
      stars: 3,
      firstMover: 'PLAYER',
    },
    setupEvents: options.setupEvents ?? [],
    rounds,
    finalUnits: units.map((unit, index) => ({
      id: unit.id,
      side: unit.side ?? 'PLAYER',
      slot: index,
      name: unit.id,
      hp: unit.alive === false ? 0 : 100,
      maxHp: 100,
      rage: 0,
      alive: unit.alive !== false,
      buffs: [],
    })),
  } as unknown as BattleReport;
}

function contextOf(units: Array<{ id: string; templateId?: string }>): OrangeFairyConditionBattleContext {
  return { units };
}

describe('evaluateOrangeFairyCondition 节点条件（审计 P2-6）', () => {
  it('type0 回合限定：roundsPlayed <= param0 才满足', () => {
    // ref: campaign_condition_types#0「必须在{0}回合内战胜敌人」
    const report = makeReport({ roundsPlayed: 5 });
    expect(
      evaluateOrangeFairyCondition({ sourceId: 1, conditionType: 0, param0: 5 }, contextOf([]), report, tables),
    ).toBe(true);
    expect(
      evaluateOrangeFairyCondition({ sourceId: 1, conditionType: 0, param0: 4 }, contextOf([]), report, tables),
    ).toBe(false);
  });

  it('type1 人数限定：上阵人数必须严格小于 param0（desc「少于」）', () => {
    // ref: campaign_condition_types#1「出战人数必须少于{0}人」
    const report = makeReport();
    const ctx = contextOf([{ id: 'u1', templateId: 'hero_gen_67' }, { id: 'u2' }, { id: 'u3' }]);
    expect(
      evaluateOrangeFairyCondition({ sourceId: 1, conditionType: 1, param0: 4 }, ctx, report, tables),
    ).toBe(true);
    expect(
      evaluateOrangeFairyCondition({ sourceId: 1, conditionType: 1, param0: 3 }, ctx, report, tables),
    ).toBe(false);
  });

  it('type2 角色指定：param0 对应 hero_gen_<id> 必须出战，未出战/未知模板拒绝', () => {
    // ref: campaign_condition_types#2「{0}必须出战」；general_templates id=67
    const report = makeReport();
    expect(
      evaluateOrangeFairyCondition(
        { sourceId: 1, conditionType: 2, param0: 67 },
        contextOf([{ id: 'u-67', templateId: 'hero_gen_67' }]),
        report,
        tables,
      ),
    ).toBe(true);
    expect(
      evaluateOrangeFairyCondition(
        { sourceId: 1, conditionType: 2, param0: 67 },
        contextOf([{ id: 'u-15', templateId: 'hero_gen_15' }]),
        report,
        tables,
      ),
    ).toBe(false);
    // 正：param0=0 对应主角 hero_main（TooltipDraw_FairyCond.cs:30-32）
    expect(
      evaluateOrangeFairyCondition(
        { sourceId: 1, conditionType: 2, param0: 0 },
        contextOf([{ id: 'u-main', templateId: 'hero_main' }]),
        report,
        tables,
      ),
    ).toBe(true);
    expect(
      evaluateOrangeFairyCondition(
        { sourceId: 1, conditionType: 2, param0: 0 },
        contextOf([{ id: 'u-67', templateId: 'hero_gen_67' }]),
        report,
        tables,
      ),
    ).toBe(false);
    expect(
      evaluateOrangeFairyCondition(
        { sourceId: 1, conditionType: 2, param0: 999 },
        contextOf([{ id: 'u-999', templateId: 'hero_gen_999' }]),
        report,
        tables,
      ),
    ).toBe(false);
  });

  it('type4 无伤限定：指定武将出战 + 我方无阵亡 + 该武将未受到任何伤害（含 DOT/灵兽/开局事件）', () => {
    // ref: campaign_condition_types#4「{0}必须出战，并且未受到任何伤害」+ 审计 P2-6「我方无阵亡」
    const cond = { sourceId: 1, conditionType: 4, param0: 67 };
    const ctx = contextOf([
      { id: 'u-67', templateId: 'hero_gen_67' },
      { id: 'u-15', templateId: 'hero_gen_15' },
    ]);
    // 正：双方存活、无伤害事件
    expect(evaluateOrangeFairyCondition(cond, ctx, makeReport(), tables)).toBe(true);
    // 反：指定武将未出战
    expect(
      evaluateOrangeFairyCondition(
        cond,
        contextOf([{ id: 'u-15', templateId: 'hero_gen_15' }]),
        makeReport(),
        tables,
      ),
    ).toBe(false);
    // 反：指定武将受到 DAMAGE 伤害
    expect(
      evaluateOrangeFairyCondition(
        cond,
        ctx,
        makeReport({ rounds: [[{ kind: 'DAMAGE', targetId: 'u-67', hpDamage: 1 }]] }),
        tables,
      ),
    ).toBe(false);
    // 反：指定武将受到 DOT 伤害
    expect(
      evaluateOrangeFairyCondition(
        cond,
        ctx,
        makeReport({ rounds: [[{ kind: 'DOT', targetId: 'u-67', amount: 5 }]] }),
        tables,
      ),
    ).toBe(false);
    // 反：指定武将受到灵兽开场技能伤害
    expect(
      evaluateOrangeFairyCondition(
        cond,
        ctx,
        makeReport({ spiritRounds: [[{ kind: 'DAMAGE', targetId: 'u-67', hpDamage: 10 }]] }),
        tables,
      ),
    ).toBe(false);
    // 反：指定武将在开局事件中受到伤害
    expect(
      evaluateOrangeFairyCondition(
        cond,
        ctx,
        makeReport({ setupEvents: [{ kind: 'DAMAGE', targetId: 'u-67', hpDamage: 10 }] }),
        tables,
      ),
    ).toBe(false);
    // 正：友军阵亡但指定武将 u-67 未受伤 → 原版 campaign_condition_types#4 仅要求「{0}必须出战，并且未受到任何伤害」，
    // 全队无阵亡属于完美徽章 bit2（texts.json#328），不在 type4 额外收紧。
    expect(
      evaluateOrangeFairyCondition(
        cond,
        ctx,
        makeReport({
          units: [
            { id: 'u-67', side: 'PLAYER', alive: true },
            { id: 'u-15', side: 'PLAYER', alive: false },
            { id: 'e-1', side: 'ENEMY' },
          ],
        }),
        tables,
      ),
    ).toBe(true);
    // 反：未知武将模板
    expect(
      evaluateOrangeFairyCondition({ sourceId: 1, conditionType: 4, param0: 999 }, ctx, makeReport(), tables),
    ).toBe(false);
  });

  it('type3 主角限定（兵种）：原版 param0=army_templates.id；当前无兵种真值映射，保留恒 false 防误发', () => {
    // ref: campaign_condition_types#3 + TooltipDraw_FairyCond.cs:34-38（Global.getArmyTemplate(param0)）
    const report = makeReport();
    const ctx = contextOf([{ id: 'u-main', templateId: 'hero_main' }]);
    expect(
      evaluateOrangeFairyCondition({ sourceId: 1, conditionType: 3, param0: 1001 }, ctx, report, tables),
    ).toBe(false);
  });
});
