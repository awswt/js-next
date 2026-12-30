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
  describeGeneralQuestCondition,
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
  it('提取 34 张原版表并附带 3 张派生表，总计 2305 行且 meta 与真实行数一致', () => {
    expect(tables.meta.expectedTableCount).toBe(34);
    expect(tables.meta.presentTableCount).toBe(34);
    // ref: data/tables/seed/wp9-hero-systems.json meta（js-origin/extracted/tables/device 解码真值，tableCounts 求和 2305）
    expect(tables.meta.totalRows).toBe(2305);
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
    // ref: js-origin/extracted/tables/device/general_groups.json id=64 {idgen:18, idgroup:20}、id=65 {idgen:19, idgroup:20}
    const partial = summarizeBonds(['hero_gen_18'], tables);
    expect(partial.groups.find((group) => group.groupId === 20)?.active).toBe(false);
    expect(partial.groups.find((group) => group.groupId === 20)?.ownedCount).toBe(1);
    expect(partial.activeBonuses.flat).toEqual([]);

    // ref: js-origin/extracted/tables/device/general_group_bonuss.json id=20
    // {param1_type:4, param1:200, param2_type:10, param2:6}
    // ref: Equipment.cs:407-460 setParamType：4=Attack(flat ATK +200)、10=Crit(critRateBonus +6%=0.06)
    const complete = summarizeBonds(['hero_gen_18', 'hero_gen_19'], tables);
    const group = complete.groups.find((entry) => entry.groupId === 20);
    expect(group?.active).toBe(true);
    expect(group?.ownedCount).toBe(2);
    expect(complete.activeGroupIds).toContain(20);
    expect(complete.activeBonuses.flat).toEqual([{ stat: 'ATK', value: 200 }]);
    expect(complete.activeBonuses.percentage.critRateBonus).toBeCloseTo(0.06);
    expect(complete.activeBonuses.percentage.defPct).toBe(0);
    expect(summarizeBonds(['hero_gen_18', 'hero_gen_19'], tables)).toEqual(complete);
  });

  it('声望等级、29 级官职俸禄、全局增伤免伤结果确定', () => {
    const low = resolveReputationProgress(0, tables);
    expect(low.rank.id).toBe(1);
    // ref: js-origin/extracted/tables/device/reputations.json level=1 money=10000（rank_templates id=1 无 salary 时回落声望 money）
    expect(low.salaryAmount).toBe(10000);
    expect(rankBonusBundle(low.rank).percentage.dmgBonus).toBe(0);

    // ref: js-origin/extracted/tables/device/rank_templates.json id=2
    // {name:'胥徒', fame_requirement:500, salary:3000, damage_bonus:2}（已解码真值）
    const rank2 = resolveReputationProgress(1000, tables);
    expect(rank2.rank.id).toBe(2);
    expect(rank2.rank.name).toBe('胥徒');
    expect(rank2.salaryAmount).toBe(3000);
    expect(rankBonusBundle(rank2.rank).percentage.dmgBonus).toBeCloseTo(0.02);

    const high = resolveReputationProgress(760000, tables);
    expect(high.rank.id).toBe(29);
    // ref: js-origin/extracted/tables/device/rank_templates.json id=29 {name:'镇国公', protection_bonus:20}（已解码真值）→ 20/100 = 0.2
    expect(rankBonusBundle(high.rank).percentage.dmgReduction).toBeCloseTo(0.2);
    expect(resolveReputationProgress(760000, tables)).toEqual(high);
  });

  it('天赋突破消耗与累计加成只由模板推导', () => {
    expect(resolveTalentArmyId('hero_main', 'WARRIOR', '1002')).toBe(1002);
    expect(resolveTalentArmyId('hero_gen_212', 'WARRIOR')).toBe(1001);
    // ref: js-origin/extracted/tables/device/talent_params.json id=1 {cost:10}（已解码真值）；
    // 公式 copper=cost*500*rank、fragments=cost*rank
    expect(calcTalentStepCost(tables.tables.talent_params[0], 1)).toEqual({
      copper: 5000,
      fragments: 10,
    });
    expect(calcTalentStepCost(tables.tables.talent_params[0], 3)).toEqual({
      copper: 15000,
      fragments: 30,
    });
    const first = calcTalentBonuses(tables, 1001, 1);
    const third = calcTalentBonuses(tables, 1001, 3);
    // ref: js-origin/extracted/tables/device/talent_templates.json id=1 {armyid:1001, rank:1, hp:240}
    expect(first.flat.find((bonus) => bonus.stat === 'HP')?.value).toBe(240);
    // ref: talent_templates.json id=2 {armyid:1001, rank:2, attack:360, spell:240} + id=3（rank3 无 atk 字段）
    // → 累计 ATK = 360 + 240 = 600（已解码真值）
    expect(third.flat.find((bonus) => bonus.stat === 'ATK')?.value).toBe(600);
    expect(third).toEqual(calcTalentBonuses(tables, 1001, 3));
  });

  it('四色将魂成本、聚魂等级、概率抽取与蓝→紫→橙→红转换均覆盖', () => {
    // ref: js-origin/extracted/tables/device/general_recruit_costs.json（蓝 idcost_type=3、紫=4、橙=5、红=6，已解码真值）
    expect(getRecruitCosts(tables)).toEqual({ blue: 3, purple: 4, orange: 5, red: 6 });
    // ref: js-origin/extracted/tables/device/general_soul_grow_rates.json growth=2 rate=25、growth=4 rate=5；
    // growth=10 无精确行时回落无 growth 键的默认行 rate=15
    expect(getSoulGrowRate(2, tables)).toBe(25);
    expect(getSoulGrowRate(4, tables)).toBe(5);
    expect(getSoulGrowRate(10, tables)).toBe(15);
    expect(resolveSoulLevel(0)).toEqual({ level: 1, exp: 0, nextLevelExp: 180 });
    expect(resolveSoulLevel(500)).toMatchObject({ level: 3, exp: 60 });

    const weights = getSoulWeights(2, tables);
    // ref: js-origin/extracted/tables/device/general_soul_type_rates.json soul_gather_level=2
    // {purple_rate:85, orange_rate:15}（已解码真值；level=2 命中该档，而非 level=1 的 blue90/purple10）
    expect(weights.filter((entry) => entry.weight > 0).map((entry) => entry.color)).toEqual([
      'purple',
      'orange',
    ]);
    expect(weights).toEqual([
      { color: 'blue', weight: 0 },
      { color: 'purple', weight: 85 },
      { color: 'orange', weight: 15 },
      { color: 'red', weight: 0 },
    ]);
    // ref: 上表 total=100；seed=0 → roll 0 命中 purple[0,85)，seed=190 → roll 90 命中 orange[85,100)
    expect(pickSoulColor(weights, 0)).toBe('purple');
    expect(pickSoulColor(weights, 190)).toBe('orange');

    expect(calcSoulConversion('blue', 'purple', 8, tables)).toEqual({ source: 8, target: 6 });
    expect(calcSoulConversion('orange', 'red', 6, tables)).toEqual({ source: 6, target: 5 });
    const blueOnly = calcSoulBonus({ blue: 100, purple: 0, orange: 0, red: 0 }, 1);
    const withRed = calcSoulBonus({ blue: 100, purple: 0, orange: 0, red: 100 }, 1);
    expect(withRed.percentage.atkPct).toBeGreaterThan(blueOnly.percentage.atkPct ?? 0);
  });

  it('练功房经验表、事件加成与巡防冥想离线经验可复算', () => {
    expect(getTrainingExpRequirement(tables, 1, 2)).toBe(100);
    expect(getTrainingExpRequirement(tables, 1, 999)).toBeGreaterThan(0);
    // ref: device/training_templates.json id=1(character_level=1 -> base=50)
    // & device/training_events.json id=3(level=3 type=exp bonus=100 "蓝色训练加成100%")
    // slotLevel=15 -> tier=ceil(15/7)=3 -> 50 * (1 + 100/100) = 100（不再错误 /200）
    expect(calcTrainingSessionExp(tables, 1, 1)).toBe(50);
    expect(calcTrainingSessionExp(tables, 1, 15)).toBe(100);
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

  it('武将任务条件文本与进度按原表 param0/param1 语义输出', () => {
    const byId = (id: number) => tables.tables.general_quest_conditions.find((row) => row.id === id);
    // ref: js-origin/source/Assembly-CSharp/GeneralQuestUI.cs:255-275（type1 按 param0 区分钱币/四色魂，进度阈值即 param1）；general_quest_conditions.json id=10 {condition_type:1, param0:40, param1:5000}
    expect(describeGeneralQuestCondition(byId(10), tables)).toEqual({
      conditionType: 1,
      requiredProgress: 5000,
      text: '缴纳 5000 橙魂',
      param0: 40,
    });
    // ref: GeneralQuestUI.cs:256-259 param0=4 为钱币；构造同类型行验证资源名不再写死橙魂
    expect(
      describeGeneralQuestCondition({ id: 999, condition_type: 1, param0: 4, param1: 12345 }, tables),
    ).toEqual({
      conditionType: 1,
      requiredProgress: 12345,
      text: '缴纳 12345 钱币',
      param0: 4,
    });
    // ref: GeneralQuestUI.cs:277-289 拥有武将；general_quest_condition_types.json id=2 desc=拥有武将
    expect(describeGeneralQuestCondition({ id: 1, condition_type: 2, param0: 67 }, tables)).toEqual({
      conditionType: 2,
      requiredProgress: 1,
      text: '拥有武将 #67',
      param0: 67,
    });
    // ref: general_quest_condition_types.json id=3 desc=通关进度（id 与 condition_type 直接相等）
    expect(describeGeneralQuestCondition({ id: 2, condition_type: 3, param0: 258, param1: 1 }, tables)).toEqual({
      conditionType: 3,
      requiredProgress: 1,
      text: '通关进度 #258',
      param0: 258,
    });
  });
});
