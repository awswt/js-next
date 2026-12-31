import { describe, expect, it } from 'vitest';
import {
  NATION_PHANTOM_COOLDOWN_MS,
  NATION_PHANTOM_MAX_PER_CITY,
  applyNationFameFragment,
  nationCardSetIds,
  nationFameRemoveCost,
  nationFameVisibleItems,
  nationFameWeightTotal,
  nationPhantomCooldownRemaining,
  nationPhantomCost,
  pickNationFameReward,
  resolveNationCardSetBonus,
  resolveNationEventBonus,
  resolveReachedNationEventBonuses,
  resolveNationEventSpecial,
  resolveNationKillBonus,
} from './wp13-nation-rewards.js';
import type { Wp13TableRow } from '../schemas/wp13-guild-nation.schema.js';

// ref: data/tables/seed/wp13-guild-nation.json nation_event_bonuss（20 行原表值）
const EVENT_BONUS_ROWS: Wp13TableRow[] = [
  { contribution: 50, id: 1, param0: 10000000, param1: 19999999, reputation: 50, type: 1 },
  { contribution: 150, id: 2, param0: 20000000, param1: 39999999, reputation: 150, type: 1 },
  { contribution: 350, id: 3, param0: 40000000, param1: 69999999, reputation: 350, type: 1 },
  { contribution: 700, id: 4, param0: 70000000, param1: 109999999, reputation: 700, type: 1 },
  { contribution: 1200, id: 5, param0: 110000000, param1: 159999999, reputation: 1200, type: 1 },
  { contribution: 2000, id: 6, param0: 160000000, param1: 4294967295, reputation: 2000, type: 1 },
  { contribution: 50, id: 7, param0: 500000, param1: 999999, type: 2 },
  { contribution: 125, id: 8, param0: 1000000, param1: 1499999, type: 2 },
  { contribution: 225, id: 9, param0: 1500000, param1: 2499999, type: 2 },
  { contribution: 350, id: 10, param0: 2500000, param1: 3499999, type: 2 },
  { contribution: 500, id: 11, param0: 3500000, param1: 4999999, type: 2 },
  { contribution: 700, id: 12, param0: 5000000, param1: 7999999, type: 2 },
  { contribution: 950, id: 13, param0: 8000000, param1: 11999999, type: 2 },
  { contribution: 1250, id: 14, param0: 12000000, param1: 4294967295, type: 2 },
  { contribution: 50, id: 15, reputation: 50, type: 3 },
  { contribution: 250, id: 16, param0: 1, param1: 1, reputation: 250, type: 3 },
  { contribution: 300, id: 17, param0: 2, param1: 2, reputation: 300, type: 3 },
  { contribution: 350, id: 18, param0: 3, param1: 3, reputation: 350, type: 3 },
  { contribution: 450, id: 19, param0: 4, param1: 4, reputation: 450, type: 3 },
  { contribution: 25, id: 20, reputation: 25, type: 4 },
];

// ref: data/tables/seed/wp13-guild-nation.json nation_kill_bonuss（21 行原表值）
const KILL_BONUS_ROWS: Wp13TableRow[] = [
  { rank: 1, reputation: 4000 }, { rank: 2, reputation: 3500 }, { rank: 3, reputation: 3000 },
  { rank: 4, reputation: 2500 }, { rank: 5, reputation: 2000 }, { rank: 6, reputation: 1500 },
  { rank: 7, reputation: 1000 }, { rank: 8, reputation: 900 }, { rank: 9, reputation: 800 },
  { rank: 10, reputation: 700 }, { rank: 11, reputation: 600 }, { rank: 12, reputation: 550 },
  { rank: 13, reputation: 500 }, { rank: 14, reputation: 450 }, { rank: 15, reputation: 400 },
  { rank: 16, reputation: 350 }, { rank: 17, reputation: 300 }, { rank: 18, reputation: 250 },
  { rank: 19, reputation: 200 }, { rank: 20, reputation: 150 }, { rank: 21, reputation: 100 },
];

// ref: data/tables/seed/wp13-guild-nation.json nation_event_specials（11 行原表值）
const EVENT_SPECIAL_ROWS: Wp13TableRow[] = [
  { contribution: 1, damage: 2, id: 1, level: -5, relive_time: -600 },
  { contribution: 1, damage: 1.7000000476837158, id: 2, level: -4, relive_time: -480 },
  { contribution: 1, damage: 1.5, id: 3, level: -3, relive_time: -420 },
  { contribution: 1, damage: 1.2999999523162842, id: 4, level: -2, relive_time: -360 },
  { contribution: 1, damage: 1.100000023841858, id: 5, level: -1, relive_time: -300 },
  { contribution: 1, damage: 1, id: 6 },
  { contribution: 1.100000023841858, damage: 1, id: 7, level: 1 },
  { contribution: 1.2000000476837158, damage: 1, id: 8, level: 2 },
  { contribution: 1.2999999523162842, damage: 1, id: 9, level: 3 },
  { contribution: 1.399999976158142, damage: 1, id: 10, level: 4 },
  { contribution: 1.5, damage: 1, id: 11, level: 5 },
];

// ref: data/tables/seed/wp13-guild-nation.json nation_card_sets（5 行原表值）
const CARD_SET_ROWS: Wp13TableRow[] = [
  { id: 1, idcard: 1, idset: 1 }, { id: 2, idcard: 2, idset: 1 }, { id: 3, idcard: 3, idset: 1 },
  { id: 4, idcard: 4, idset: 1 }, { id: 5, idcard: 5, idset: 1 },
];

// ref: data/tables/seed/wp13-guild-nation.json nation_fame_remove_costs（id1..9 cost 5/15/30/60/100/150/200/250/300）
const REMOVE_COST_ROWS: Wp13TableRow[] = [
  { cost: 5, id: 1 }, { cost: 15, id: 2 }, { cost: 30, id: 3 }, { cost: 60, id: 4 },
  { cost: 100, id: 5 }, { cost: 150, id: 6 }, { cost: 200, id: 7 }, { cost: 250, id: 8 },
  { cost: 300, id: 9 }, {},
];

// ref: data/tables/seed/wp13-guild-nation.json nation_rank_chest_items 中 idchest=1 的可见池 4 项（id 1,2,4,5）
const CHEST1_ITEM_ROWS: Wp13TableRow[] = [
  { fragment: 1, fragment_max: 10, id: 1, idchest: 1, isspecial: true, isvisible: true, param0: 235, param1: 1, quality: 4, weight: 10 },
  { fragment: 1, fragment_max: 10, id: 2, idchest: 1, isspecial: true, isvisible: true, param0: 109, param1: 1, quality: 4, weight: 10 },
  { id: 4, idchest: 1, idtreasure_type: 19, isvisible: true, iswhole: true, param1: 1000, quality: 4, weight: 10 },
  { id: 5, idchest: 1, idtreasure_type: 51, isvisible: true, iswhole: true, param1: 2, quality: 4, weight: 2 },
  { id: 6, idchest: 1, idtreasure_type: 51, iswhole: true, param1: 1, quality: 4, weight: 5 },
  { id: 7, idchest: 2, idtreasure_type: 21, isvisible: true, iswhole: true, param1: 2000, quality: 4, weight: 2 },
];

describe('WP13 国战事件/击杀奖励与卡牌套装公式', () => {
  it('nation_event_bonuss type1 国家击杀里程碑按 param0..param1 命中，边界取下一档', () => {
    // ref: nation_event_bonuss id=1 param0=10000000 param1=19999999 contribution=50 reputation=50
    expect(resolveNationEventBonus(EVENT_BONUS_ROWS, { type: 1, value: 10_000_000 })).toEqual({
      bonusId: 1, type: 1, contribution: 50, reputation: 50,
    });
    // ref: nation_event_bonuss id=1 param1=19999999 → 边界仍在 id=1
    expect(resolveNationEventBonus(EVENT_BONUS_ROWS, { type: 1, value: 19_999_999 }).bonusId).toBe(1);
    // ref: nation_event_bonuss id=2 param0=20000000 → 边界落入 id=2（150/150）
    expect(resolveNationEventBonus(EVENT_BONUS_ROWS, { type: 1, value: 20_000_000 })).toMatchObject({
      bonusId: 2, contribution: 150, reputation: 150,
    });
    // ref: nation_event_bonuss id=6 param1=4294967295 contribution=2000 reputation=2000
    expect(resolveNationEventBonus(EVENT_BONUS_ROWS, { type: 1, value: 4_294_967_295 })).toMatchObject({
      bonusId: 6, contribution: 2000, reputation: 2000,
    });
    // 反向：低于首档阈值不命中
    expect(resolveNationEventBonus(EVENT_BONUS_ROWS, { type: 1, value: 9_999_999 })).toEqual({
      bonusId: 0, type: 1, contribution: 0, reputation: 0,
    });
  });

  it('nation_event_bonuss type2 个人击杀里程碑只给贡献不给声望', () => {
    // ref: nation_event_bonuss id=7 param0=500000 contribution=50 reputation 缺省 0
    expect(resolveNationEventBonus(EVENT_BONUS_ROWS, { type: 2, value: 500_000 })).toEqual({
      bonusId: 7, type: 2, contribution: 50, reputation: 0,
    });
    // ref: nation_event_bonuss id=14 param0=12000000 param1=4294967295 contribution=1250
    expect(resolveNationEventBonus(EVENT_BONUS_ROWS, { type: 2, value: 12_000_000 })).toMatchObject({
      bonusId: 14, contribution: 1250, reputation: 0,
    });
    // 反向：499999 未达首档
    expect(resolveNationEventBonus(EVENT_BONUS_ROWS, { type: 2, value: 499_999 }).bonusId).toBe(0);
  });

  it('resolveReachedNationEventBonuses 逐档返回已达成里程碑，单次跨多档不漏发低档', () => {
    // 反向：低于首档阈值 500000 无任何达成档
    expect(resolveReachedNationEventBonuses(EVENT_BONUS_ROWS, { type: 2, value: 499_999 })).toEqual([]);
    // ref: nation_event_bonuss id7 param0=500000 contribution=50；id8 param0=1000000 contribution=125
    expect(
      resolveReachedNationEventBonuses(EVENT_BONUS_ROWS, { type: 2, value: 1_200_000 }).map((entry) => [
        entry.bonusId,
        entry.threshold,
        entry.contribution,
        entry.reputation,
      ]),
    ).toEqual([
      [7, 500_000, 50, 0],
      [8, 1_000_000, 125, 0],
    ]);
    // ref: nation_event_bonuss id7..14 共 8 档（param0 500000..12000000），12,000,000 全部达成
    expect(
      resolveReachedNationEventBonuses(EVENT_BONUS_ROWS, { type: 2, value: 12_000_000 }).map(
        (entry) => entry.bonusId,
      ),
    ).toEqual([7, 8, 9, 10, 11, 12, 13, 14]);
    // 反向：其他 type 的档位不混入
    expect(
      resolveReachedNationEventBonuses(EVENT_BONUS_ROWS, { type: 2, value: 500_000 }).every(
        (entry) => entry.type === 2,
      ),
    ).toBe(true);
  });

  it('nation_event_bonuss type3 阶段奖与 type4 每超额城 25/25', () => {
    // ref: nation_event_bonuss id=15 无 param0/param1 → value=0 命中 50/50
    expect(resolveNationEventBonus(EVENT_BONUS_ROWS, { type: 3, value: 0 })).toEqual({
      bonusId: 15, type: 3, contribution: 50, reputation: 50,
    });
    // ref: nation_event_bonuss id=19 param0=4 param1=4 contribution=450 reputation=450
    expect(resolveNationEventBonus(EVENT_BONUS_ROWS, { type: 3, value: 4 })).toEqual({
      bonusId: 19, type: 3, contribution: 450, reputation: 450,
    });
    // 反向：阶段 5 无对应行
    expect(resolveNationEventBonus(EVENT_BONUS_ROWS, { type: 3, value: 5 }).bonusId).toBe(0);
    // ref: nation_event_bonuss id=20 type=4 contribution=25 reputation=25
    expect(resolveNationEventBonus(EVENT_BONUS_ROWS, { type: 4, value: 0 })).toEqual({
      bonusId: 20, type: 4, contribution: 25, reputation: 25,
    });
    // 反向：type4 不匹配 value=1
    expect(resolveNationEventBonus(EVENT_BONUS_ROWS, { type: 4, value: 1 }).bonusId).toBe(0);
  });

  it('nation_kill_bonuss 排行 1..21 对应声望，越界为 0', () => {
    // ref: nation_kill_bonuss rank=1 reputation=4000
    expect(resolveNationKillBonus(KILL_BONUS_ROWS, 1)).toBe(4000);
    // ref: nation_kill_bonuss rank=12 reputation=550
    expect(resolveNationKillBonus(KILL_BONUS_ROWS, 12)).toBe(550);
    // ref: nation_kill_bonuss rank=21 reputation=100
    expect(resolveNationKillBonus(KILL_BONUS_ROWS, 21)).toBe(100);
    // 反向：rank 0 / 22 不在表内
    expect(resolveNationKillBonus(KILL_BONUS_ROWS, 0)).toBe(0);
    expect(resolveNationKillBonus(KILL_BONUS_ROWS, 22)).toBe(0);
  });

  it('nation_event_specials 按 level 匹配，0 级与未命中回中性值', () => {
    // ref: nation_event_specials id=1 level=-5 damage=2 relive_time=-600 contribution=1
    expect(resolveNationEventSpecial(EVENT_SPECIAL_ROWS, -5)).toEqual({
      id: 1, level: -5, damage: 2, reliveTime: -600, contribution: 1,
    });
    // ref: nation_event_specials id=6 无 level 字段 → level=0 damage=1 contribution=1
    expect(resolveNationEventSpecial(EVENT_SPECIAL_ROWS, 0)).toMatchObject({
      id: 6, level: 0, damage: 1, contribution: 1,
    });
    // ref: nation_event_specials id=11 level=5 contribution=1.5 damage=1
    expect(resolveNationEventSpecial(EVENT_SPECIAL_ROWS, 5)).toMatchObject({
      id: 11, level: 5, damage: 1, contribution: 1.5,
    });
    // 反向：level=9 不在表内 → 中性值
    expect(resolveNationEventSpecial(EVENT_SPECIAL_ROWS, 9)).toEqual({
      id: 0, level: 9, damage: 1, reliveTime: 0, contribution: 1,
    });
  });

  it('nation_card_sets 仅决定可制卡套装，无任何数值加成', () => {
    // ref: nation_card_sets idset=1 idcard=1..5
    expect(nationCardSetIds(CARD_SET_ROWS, 1)).toEqual([1, 2, 3, 4, 5]);
    // 反向：不存在的套装返回空
    expect(nationCardSetIds(CARD_SET_ROWS, 2)).toEqual([]);
    // ref: NationCardMakeUI.cs:207-222 / NationUI.cs:1404-1418 套装无加成数值表 → bonusPct 恒 0
    expect(resolveNationCardSetBonus(CARD_SET_ROWS, [1, 2, 3, 4, 5])).toEqual({
      completeSetIds: [1], bonusPct: 0,
    });
    // 反向：缺一张不集齐
    expect(resolveNationCardSetBonus(CARD_SET_ROWS, [1, 2, 3, 4])).toEqual({
      completeSetIds: [], bonusPct: 0,
    });
  });
});

describe('WP13 国家荣耀抽卡与幻影部队公式', () => {
  it('nation_fame_remove_costs 按弃牌数返回金币消耗', () => {
    // ref: nation_fame_remove_costs id=1 cost=5, id=5 cost=100, id=9 cost=300
    expect(nationFameRemoveCost(REMOVE_COST_ROWS, 1)).toBe(5);
    expect(nationFameRemoveCost(REMOVE_COST_ROWS, 5)).toBe(100);
    expect(nationFameRemoveCost(REMOVE_COST_ROWS, 9)).toBe(300);
    // 反向：0 张不扣，10 张无表行
    expect(nationFameRemoveCost(REMOVE_COST_ROWS, 0)).toBe(0);
    expect(nationFameRemoveCost(REMOVE_COST_ROWS, 10)).toBe(0);
  });

  it('奖池只取 idchest 匹配且 isvisible 的行，权重和 32，加权抽取确定性', () => {
    // ref: FameHallUI.cs:254-272 idchest==chest && isvisible → chest1 可见 4 项（id 1,2,4,5），weight 10+10+10+2=32
    const visible = nationFameVisibleItems(CHEST1_ITEM_ROWS, 1);
    expect(visible.map((row) => row.id)).toEqual([1, 2, 4, 5]);
    expect(nationFameWeightTotal(visible)).toBe(32);
    // ref: nation_rank_chest_items weight 10/10/10/2 累加区间 [0,10) [10,20) [20,30) [30,32)
    expect(pickNationFameReward(visible, 0)?.id).toBe(1);
    expect(pickNationFameReward(visible, 10 / 32)?.id).toBe(2);
    expect(pickNationFameReward(visible, 20 / 32)?.id).toBe(4);
    expect(pickNationFameReward(visible, 30 / 32)?.id).toBe(5);
    expect(pickNationFameReward(visible, 0.999999)?.id).toBe(5);
    // 反向：空池返回 null
    expect(pickNationFameReward([], 0.5)).toBeNull();
  });

  it('碎片累计到 fragment_max 封顶并标记 finished', () => {
    // ref: FameHallUI.cs:1208-1225 fragment_max=10, fragment=1
    expect(applyNationFameFragment(null, 1, 10)).toEqual({ fragmentNum: 1, finished: false });
    expect(applyNationFameFragment({ fragmentNum: 8 }, 1, 10)).toEqual({ fragmentNum: 9, finished: false });
    expect(applyNationFameFragment({ fragmentNum: 9 }, 1, 10)).toEqual({ fragmentNum: 10, finished: true });
    // 反向：已满后不溢出
    expect(applyNationFameFragment({ fragmentNum: 10, finished: true }, 1, 10)).toEqual({
      fragmentNum: 10, finished: true,
    });
  });

  it('幻影部队价格 min(500, 100+20*times)、每城上限 3、冷却 600000ms', () => {
    // ref: NationPhantomCallUI.cs:53-79 价格公式与每城 3 个、next_phantom_time 600 秒冷却
    expect(nationPhantomCost(0)).toBe(100);
    expect(nationPhantomCost(1)).toBe(120);
    expect(nationPhantomCost(19)).toBe(480);
    expect(nationPhantomCost(20)).toBe(500);
    expect(nationPhantomCost(100)).toBe(500);
    expect(nationPhantomCost(-3)).toBe(100);
    expect(NATION_PHANTOM_MAX_PER_CITY).toBe(3);
    expect(NATION_PHANTOM_COOLDOWN_MS).toBe(600000);
    expect(nationPhantomCooldownRemaining(1_000_000 + 600_000, 1_000_000)).toBe(600000);
    // 反向：冷却已过返回 0
    expect(nationPhantomCooldownRemaining(1_000_000, 1_000_000)).toBe(0);
    expect(nationPhantomCooldownRemaining(999_000, 1_000_000)).toBe(0);
  });
});
