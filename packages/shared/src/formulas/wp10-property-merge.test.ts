import { describe, expect, it } from 'vitest';
import {
  emptyWp10Percentage,
  mergeWp10PropertyAttributeBonuses,
  resolveWp10PropertyAttributeBonuses,
} from './wp10-equipment-tech.js';

describe('mergeWp10PropertyAttributeBonuses — 全队词条加成统一汇聚（S0-4）', () => {
  it('空来源 / 全零来源 → undefined', () => {
    expect(mergeWp10PropertyAttributeBonuses([])).toBeUndefined();
    expect(mergeWp10PropertyAttributeBonuses([undefined, null])).toBeUndefined();
    expect(mergeWp10PropertyAttributeBonuses([{ flatBonuses: [], percentageBonuses: emptyWp10Percentage() }])).toBeUndefined();
    expect(
      mergeWp10PropertyAttributeBonuses([{ flatBonuses: [{ stat: 'ATK', value: 0 }], percentageBonuses: {} }]),
    ).toBeUndefined();
  });

  it('多来源：固定值按 stat 累加并升序，百分比累加，减伤封顶 0.95', () => {
    const merged = mergeWp10PropertyAttributeBonuses([
      resolveWp10PropertyAttributeBonuses({ spec_attack: 400, spec_crit: 120, spec_protection: 6000 }),
      undefined,
      resolveWp10PropertyAttributeBonuses({ spec_attack: 600, spec_hp: 800, spec_protection: 5000, spec_dodge: 50 }),
      { flatBonuses: [{ stat: 'DEF', value: 300 }, { stat: 'ATK', value: 50 }], percentageBonuses: { atkPct: 0.1 } },
    ]);
    expect(merged).toBeDefined();
    expect(merged!.flatBonuses).toEqual([
      { stat: 'ATK', value: 1050 },
      { stat: 'DEF', value: 300 },
      { stat: 'HP', value: 800 },
    ]);
    expect(merged!.percentageBonuses.critRateBonus).toBeCloseTo(1.2, 6);
    expect(merged!.percentageBonuses.dodgeRateBonus).toBeCloseTo(0.5, 6);
    expect(merged!.percentageBonuses.dmgReduction).toBeCloseTo(0.95, 6);
    expect(merged!.percentageBonuses.atkPct).toBeCloseTo(0.1, 6);
    expect(merged!.percentageBonuses.hpPct ?? 0).toBe(0);
  });

  it('单来源等价于原样：法宝 / 护符 / 灵兽专精共用的词条口径不变', () => {
    const single = resolveWp10PropertyAttributeBonuses({
      spec_attack: 400,
      spec_hp: 800,
      spec_crit: 120,
      spec_dodge: 50,
      spec_damage: 30,
      spec_heroic: 200,
    });
    expect(mergeWp10PropertyAttributeBonuses([single])).toEqual(single);
  });
});
