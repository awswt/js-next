import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { evalTrialFormula, resolveServerOpenTrialExp, resolveTrialBonus, resolveTrialEnemyUnitHp, trialServerOpenRefreshDay } from './trial.js';

const seed = JSON.parse(readFileSync(path.resolve(process.cwd(), '../../data/tables/seed/trial.json'), 'utf8')) as { bonusLevels: Parameters<typeof resolveTrialBonus>[0][]; serverOpenAwards: { day: number; exp: number }[] };

describe('trial formula', () => {
  it('evaluates origin literals', () => {
    expect(evalTrialFormula('4*l*5*l', 10)).toBe(2000); // ref: device/trial_battle_bonuss.json exp
    expect(evalTrialFormula('100*l+3600', 10)).toBe(4600); // ref: device/trial_battle_bonuss.json money_amount
    expect(evalTrialFormula('200*l+7200', 10)).toBe(9200); // ref: device/trial_battle_bonuss.json money_amount_max
    expect(evalTrialFormula('4*l*5*l', 1)).toBe(20);
    expect(evalTrialFormula('4*l*5*l', 5)).toBe(500);
  });

  it('rejects illegal expressions (no code injection)', () => {
    for (const bad of ['globalThis.process.exit(1)', '2;1', '2**3', 'l2+1', '', '4/0', 'abc']) {
      expect(() => evalTrialFormula(bad, 2)).toThrow();
    }
  });

  it('resolves trial_battle_bonuss 5 rows and range boundaries with rng', () => {
    for (const row of seed.bonusLevels) {
      expect(row.exp).toBe('4*l*5*l'); // ref: device/trial_battle_bonuss.json
    }
    const row = { ...seed.bonusLevels[0]! };
    // rng=0 → enchant(45) branch at min; rng=0.2 → enchant branch at max amount
    const rMin = resolveTrialBonus(row, (() => { let i = 0; return () => [0, 0][i++] ?? 0; })());
    expect(rMin).toMatchObject({ level: 1, exp: 20, enchantpick: 3, money: 0, gold: 0 }); // ref: enchant_amount='3'
    const rMax = resolveTrialBonus(row, (() => { let i = 0; return () => [0.01, 1][i++] ?? 0; })());
    expect(rMax).toMatchObject({ exp: 20, enchantpick: 7, money: 0, gold: 0 }); // ref: enchant_amount_max='7'
    const rMoney = resolveTrialBonus(row, (() => { let i = 0; return () => [0.6, 0][i++] ?? 0; })());
    expect(rMoney).toMatchObject({ exp: 20, money: 3700, enchantpick: 0, gold: 0 }); // ref: money_amount=100*l+3600 at l=1
    const rGold = resolveTrialBonus(row, (() => { let i = 0; return () => [0.999, 0][i++] ?? 0; })());
    expect(rGold).toMatchObject({ exp: 20, gold: 5, enchantpick: 0 }); // ref: fruit_amount='5'..fruit_amount_max='15'
  });

  it('scales damaged trial enemy HP by remaining soldiers without inflating maxHp', () => {
    expect(resolveTrialEnemyUnitHp(1000, 200, 200)).toEqual({ maxHp: 1000, hp: 1000 }); // 满编
    expect(resolveTrialEnemyUnitHp(1000, 200, 100)).toEqual({ maxHp: 1000, hp: 500 }); // 半编=半血，上限仍为 1000
    expect(resolveTrialEnemyUnitHp(1000, 200, 1)).toEqual({ maxHp: 1000, hp: 5 }); // 残兵至少保留 1 点比例血量
    expect(resolveTrialEnemyUnitHp(1000, 0, 10)).toEqual({ maxHp: 1000, hp: 1000 }); // 缺损兵下限保护
  });

  it('resolves server open trial exp literals and 05:00 day count', () => {
    expect(resolveServerOpenTrialExp(seed.serverOpenAwards, 0)).toBe(50000); // ref: device/server_open_trial_awards.json
    expect(resolveServerOpenTrialExp(seed.serverOpenAwards, 1)).toBe(100000);
    expect(resolveServerOpenTrialExp(seed.serverOpenAwards, 13)).toBe(700000);
    expect(resolveServerOpenTrialExp(seed.serverOpenAwards, 14)).toBeNull();
    expect(trialServerOpenRefreshDay(Date.UTC(2026, 0, 1, 20, 0), Date.UTC(2026, 0, 2, 20, 0))).toBe(1);
    expect(trialServerOpenRefreshDay(Date.UTC(2026, 0, 1, 20, 0), Date.UTC(2026, 0, 2, 21, 0))).toBe(2);
  });
});
