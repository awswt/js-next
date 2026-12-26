import { describe, expect, it } from 'vitest';
import { MAX_DAMAGE_REDUCTION, resolveSpiritSpecAttributeBonuses } from '../index.js';

describe('resolveSpiritSpecAttributeBonuses — 灵兽专精战斗属性口径（S0-3）', () => {
  it('体质（spec_hp）→ HP 固定值；未解锁 / param=0 不生效', () => {
    // 体质特技 Lv.5 → spirit_specs[1005].param = 80 × 5 = 400；灵兽 Lv.80 解锁
    const unlocked = resolveSpiritSpecAttributeBonuses([
      { spec: 'spec_hp', param: 400, unlocked: true },
    ]);
    expect(unlocked.flatBonuses).toEqual([{ stat: 'HP', value: 400 }]);
    expect(unlocked.percentageBonuses).toEqual({
      hpPct: 0,
      atkPct: 0,
      defPct: 0,
      speedPct: 0,
      critRateBonus: 0,
      critDamageBonus: 0,
      blockRateBonus: 0,
      dodgeRateBonus: 0,
      dmgBonus: 0,
      dmgReduction: 0,
      initRage: 0,
    });

    // 灵兽等级未达 unlockSpiritLevel（< 80）→ unlocked=false，不加任何属性
    const locked = resolveSpiritSpecAttributeBonuses([
      { spec: 'spec_hp', param: 400, unlocked: false },
    ]);
    expect(locked.flatBonuses).toEqual([]);
    expect(locked.percentageBonuses.hpPct ?? 0).toBe(0);

    // 等级 0 的特技 param=0 → 忽略
    const zero = resolveSpiritSpecAttributeBonuses([
      { spec: 'spec_hp', param: 0, unlocked: true },
    ]);
    expect(zero.flatBonuses).toEqual([]);
  });

  it('力量 / 智慧 / 灵巧 → ATK / DEF 固定值，同名属性累加', () => {
    const bonuses = resolveSpiritSpecAttributeBonuses([
      { spec: 'spec_attack', param: 6000, unlocked: true },
      { spec: 'spec_spell', param: 1200, unlocked: true },
      { spec: 'spec_defence', param: 1000, unlocked: true },
    ]);
    expect(bonuses.flatBonuses).toEqual([
      { stat: 'ATK', value: 7200 },
      { stat: 'DEF', value: 1000 },
    ]);
  });

  it('敏捷 / 魅力 / 幸运 → 暴击率 / 暴击伤害 / 减伤（param ÷ 100）', () => {
    const bonuses = resolveSpiritSpecAttributeBonuses([
      { spec: 'spec_crit', param: 30, unlocked: true }, // Lv.100 敏捷 → +30% 暴击率
      { spec: 'spec_heroic', param: 6000, unlocked: true }, // Lv.100 魅力 → +60.0 暴击伤害
      { spec: 'spec_crit_reduce', param: 30, unlocked: true }, // Lv.100 幸运 → +30% 免爆（减伤）
    ]);
    expect(bonuses.flatBonuses).toEqual([]);
    expect(bonuses.percentageBonuses.critRateBonus).toBeCloseTo(0.3, 6);
    expect(bonuses.percentageBonuses.critDamageBonus).toBeCloseTo(60, 6);
    expect(bonuses.percentageBonuses.dmgReduction).toBeCloseTo(0.3, 6);
    expect(bonuses.percentageBonuses.atkPct ?? 0).toBe(0);
    expect(bonuses.percentageBonuses.defPct ?? 0).toBe(0);
    expect(bonuses.percentageBonuses.hpPct ?? 0).toBe(0);
  });

  it('精神（spec_resilience）本引擎无对应字段 → 显式忽略；未识别词条同样忽略', () => {
    const bonuses = resolveSpiritSpecAttributeBonuses([
      { spec: 'spec_resilience', param: 1200, unlocked: true },
      { spec: 'spec_unknown', param: 999, unlocked: true },
    ]);
    expect(bonuses.flatBonuses).toEqual([]);
    expect(Object.values(bonuses.percentageBonuses).every((value) => value === 0)).toBe(true);
  });

  it('减伤受 MAX_DAMAGE_REDUCTION 上限约束，空输入返回空加成，输入不被修改', () => {
    const capped = resolveSpiritSpecAttributeBonuses([
      { spec: 'spec_crit_reduce', param: 30, unlocked: true },
      { spec: 'spec_crit_reduce', param: 30, unlocked: true },
      { spec: 'spec_crit_reduce', param: 30, unlocked: true },
      { spec: 'spec_crit_reduce', param: 30, unlocked: true },
    ]);
    expect(capped.percentageBonuses.dmgReduction).toBe(MAX_DAMAGE_REDUCTION);

    const empty = resolveSpiritSpecAttributeBonuses([]);
    expect(empty.flatBonuses).toEqual([]);
    expect(Object.values(empty.percentageBonuses).every((value) => value === 0)).toBe(true);

    const input = [{ spec: 'spec_hp', param: 80, unlocked: true }];
    resolveSpiritSpecAttributeBonuses(input);
    expect(input).toEqual([{ spec: 'spec_hp', param: 80, unlocked: true }]);
  });
});
