import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  Wp9HeroSystemsTablesSchema,
  calcFactionExchangeCost,
  calcMeditationExp,
  calcPatrolCopper,
  calcSoulBonus,
  calcSoulConversion,
  calcTalentBonuses,
  calcTalentStepCost,
  calcTrainingBonuses,
  calcTrainingSessionExp,
  describeWp9Treasure,
  getRecruitCosts,
  getSoulGrowRate,
  getSoulWeights,
  getTrainingExpRequirement,
  pickSoulColor,
  rankBonusBundle,
  resolveFactionProgress,
  resolveReputationProgress,
  resolveSoulLevel,
  resolveTalentArmyId,
  summarizeBonds,
} from '../index.js';

const raw = readFileSync(
  fileURLToPath(new URL('../../../../data/tables/seed/wp9-hero-systems.json', import.meta.url)),
  'utf8',
);
const tables = Wp9HeroSystemsTablesSchema.parse(JSON.parse(raw) as unknown);

describe('WP9 原版 34 表配置校验', () => {
  it('提取 34 张原版表并附带 3 张派生表，总计 2417 行且 meta 与真实行数一致', () => {
    expect(tables.meta.expectedTableCount).toBe(34);
    expect(tables.meta.presentTableCount).toBe(34);
    expect(tables.meta.totalRows).toBe(2417);
    expect(tables.meta.derivedTables).toEqual(
      expect.arrayContaining(['hero_battle_stages', 'hero_exp_requires', 'hero_stage_lineups']),
    );
    expect(tables.meta.missingTables).toEqual([]);
    expect(tables.meta.missingFields).toEqual({});
    expect(tables.meta.tableCounts.general_groups).toBe(67);
    expect(tables.meta.tableCounts.general_group_bonuss).toBe(21);
    expect(tables.meta.tableCounts.reputations).toBe(81);
    expect(tables.meta.tableCounts.rank_templates).toBe(29);
    expect(tables.meta.tableCounts.faction_drops).toBe(166);
    expect(tables.meta.tableCounts.talent_templates).toBe(60);
    expect(tables.meta.tableCounts.general_quests).toBe(15);
    expect(tables.meta.tableCounts.training_template_exps).toBe(900);
    expect(tables.meta.tableCounts.meditation_exps).toBe(110);
    for (const [name, count] of Object.entries(tables.meta.tableCounts)) {
      expect((tables.tables as Record<string, unknown[]>)[name], name).toHaveLength(count);
    }
  });
});

describe('WP9 纯函数', () => {
  it('羁绊由拥有武将派生：集齐同组全部成员才激活并输出稳定加成', () => {
    const partial = summarizeBonds(['hero_gen_18'], tables);
    expect(partial.groups.find((group) => group.groupId === 40)?.active).toBe(false);
    expect(partial.activeBonuses.flat).toEqual([]);

    const complete = summarizeBonds(['hero_gen_18', 'hero_gen_19'], tables);
    const group = complete.groups.find((entry) => entry.groupId === 40);
    expect(group?.active).toBe(true);
    expect(group?.ownedCount).toBe(2);
    expect(complete.activeGroupIds).toContain(40);
    expect(complete.activeBonuses.percentage.dmgBonus).toBeGreaterThan(0);
    expect(summarizeBonds(['hero_gen_18', 'hero_gen_19'], tables)).toEqual(complete);
  });

  it('声望等级、29 级官职俸禄、全局增伤免伤结果确定', () => {
    const low = resolveReputationProgress(0, tables);
    expect(low.rank.id).toBe(1);
    expect(low.salaryAmount).toBe(10000);
    expect(rankBonusBundle(low.rank).percentage.dmgBonus).toBe(0);

    const rank2 = resolveReputationProgress(1000, tables);
    expect(rank2.rank.id).toBe(2);
    expect(rank2.rank.name).toBe('胥徒');
    expect(rank2.salaryAmount).toBe(6000);
    expect(rankBonusBundle(rank2.rank).percentage.dmgBonus).toBeCloseTo(0.04);

    const high = resolveReputationProgress(760000, tables);
    expect(high.rank.id).toBe(29);
    expect(rankBonusBundle(high.rank).percentage.dmgReduction).toBeCloseTo(0.4);
    expect(resolveReputationProgress(760000, tables)).toEqual(high);
  });

  it('天赋突破消耗与累计加成只由模板推导', () => {
    expect(resolveTalentArmyId('hero_main', 'WARRIOR', '1002')).toBe(1002);
    expect(resolveTalentArmyId('hero_gen_212', 'WARRIOR')).toBe(1001);
    expect(calcTalentStepCost(tables.tables.talent_params[0], 1)).toEqual({
      copper: 10000,
      fragments: 20,
    });
    expect(calcTalentStepCost(tables.tables.talent_params[0], 3)).toEqual({
      copper: 30000,
      fragments: 60,
    });
    const first = calcTalentBonuses(tables, 1001, 1);
    const third = calcTalentBonuses(tables, 1001, 3);
    expect(first.flat.find((bonus) => bonus.stat === 'HP')?.value).toBe(480);
    expect(third.flat.find((bonus) => bonus.stat === 'ATK')?.value).toBe(1200);
    expect(third).toEqual(calcTalentBonuses(tables, 1001, 3));
  });

  it('四色将魂成本、聚魂等级、概率抽取与蓝→紫→橙→红转换均覆盖', () => {
    expect(getRecruitCosts(tables)).toEqual({ blue: 6, purple: 8, orange: 10, red: 12 });
    expect(getSoulGrowRate(2, tables)).toBe(50);
    expect(getSoulGrowRate(10, tables)).toBe(10);
    expect(resolveSoulLevel(0)).toEqual({ level: 1, exp: 0, nextLevelExp: 180 });
    expect(resolveSoulLevel(500)).toMatchObject({ level: 3, exp: 60 });

    const weights = getSoulWeights(2, tables);
    expect(weights.filter((entry) => entry.weight > 0).map((entry) => entry.color)).toEqual([
      'blue',
      'purple',
    ]);
    expect(pickSoulColor(weights, 0)).toBe('blue');
    expect(pickSoulColor(weights, 190)).toBe('purple');

    expect(calcSoulConversion('blue', 'purple', 8, tables)).toEqual({ source: 8, target: 6 });
    expect(calcSoulConversion('orange', 'red', 6, tables)).toEqual({ source: 6, target: 5 });
    const blueOnly = calcSoulBonus({ blue: 100, purple: 0, orange: 0, red: 0 }, 1);
    const withRed = calcSoulBonus({ blue: 100, purple: 0, orange: 0, red: 100 }, 1);
    expect(withRed.percentage.atkPct).toBeGreaterThan(blueOnly.percentage.atkPct ?? 0);
  });

  it('练功房经验表、事件加成与巡防冥想离线经验可复算', () => {
    expect(getTrainingExpRequirement(tables, 1, 2)).toBe(100);
    expect(getTrainingExpRequirement(tables, 1, 999)).toBeGreaterThan(0);
    expect(calcTrainingSessionExp(tables, 1, 1)).toBeGreaterThan(0);
    expect(
      calcTrainingBonuses(tables, [{ templateId: 8, level: 10 }]).percentage.hpPct,
    ).toBeGreaterThan(0);

    const hourly = tables.tables.meditation_exps[0]!.exp;
    expect(calcMeditationExp(1, 2 * 3_600_000, tables)).toBe(hourly * 2);
    expect(calcMeditationExp(1, 99 * 3_600_000, tables)).toBe(hourly * 12);
    expect(calcPatrolCopper(10, tables)).toBeGreaterThan(0);
  });

  it('门派等级/兑换成本/宝物映射与未识别类型降级', () => {
    const faction = resolveFactionProgress(3000, tables);
    expect(faction.level).toBeGreaterThanOrEqual(1);
    expect(faction.contributionLimit).toBeGreaterThan(0);
    expect(calcFactionExchangeCost(faction.exchangeCost, 3)).toBe(faction.exchangeCost * 3);
    expect(describeWp9Treasure(18, 120)).toEqual({
      kind: 'SOUL',
      color: 'orange',
      label: '橙魂',
      amount: 120,
    });
    expect(describeWp9Treasure(20, 4)).toMatchObject({ kind: 'SOUL', color: 'red' });
    expect(describeWp9Treasure(999, 10)).toBeNull();
    expect(describeWp9Treasure(18, 0)).toBeNull();
  });
});
