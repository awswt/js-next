import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  Wp7TablesDataSchema,
  calcBuybackPrice,
  calcDepotSlots,
  calcWealthExchange,
  isMysteryTemplateEligible,
  resolveActiveMysterySpecialDay,
  resolveGodYield,
  resolveNextMysterySpecialDay,
  resolvePracticeExchange,
  resolvePracticeMoneyExchange,
  resolveTreasureCost,
  resolveTreasureReward,
  rollMysteryStock,
  rollSpecialStock,
  MYSTERY_SPECIAL_CYCLE_DAYS,
  MS_PER_DAY,
  type Wp7TablesData,
} from '../index.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SEED_PATH = path.resolve(HERE, '../../../../data/tables/seed/wp7-shops-economy.json');

function loadSeed(): Wp7TablesData {
  const raw: unknown = JSON.parse(readFileSync(SEED_PATH, 'utf8'));
  return Wp7TablesDataSchema.parse(raw);
}

describe('Phase 9.5 WP7 配置表提取与宝藏映射', () => {
  it('种子 JSON 通过 Zod 校验并覆盖全部 27 张原版表', () => {
    const seed = loadSeed();
    expect(Object.keys(seed.sourceSummary)).toHaveLength(27);
    expect(seed.sourceSummary.shops).toBe(105);
    expect(seed.shops).toHaveLength(105);
    expect(seed.mysteryShopItemTemplates).toHaveLength(112);
    expect(seed.mysteryShopSpecialDays).toHaveLength(42);
    expect(seed.mysteryShopSpecialItemTemplates).toHaveLength(168);
    expect(seed.exchangeShops).toHaveLength(56);
    expect(seed.vipDailyShops).toHaveLength(38);
    expect(seed.practiceMoneyExchanges).toHaveLength(460);
    expect(seed.practiceExchanges).toHaveLength(51);
    expect(seed.practiceExchangeGolds).toHaveLength(10);
    expect(seed.godYields).toHaveLength(48);
    expect(seed.godBonuss).toHaveLength(5);
    expect(seed.depotSlots).toHaveLength(10);
    expect(seed.buyTemplates).toHaveLength(56);
    expect(seed.highStoneBuyTemplates).toHaveLength(6);
    expect(seed.buyChallengeGoldCosts).toHaveLength(20);
    expect(seed.buyGeneralSlotCosts).toHaveLength(6);
    expect(seed.buyPatrolSlots).toHaveLength(4);
    expect(seed.vipTemplates).toHaveLength(11);
    expect(seed.vipDailyGifts).toHaveLength(21);
    expect(seed.vipLevelPatchs).toHaveLength(10);
    expect(seed.vipRewardsNews).toHaveLength(40);
    expect(seed.vipRewardss).toHaveLength(29);
    expect(seed.simpleShopItems).toHaveLength(6);
    expect(seed.specialItemShops).toHaveLength(1);
    // 每张 exchange shop 均配对左/右两栏（左栏 68 行、右栏 56 行）
    expect(seed.exchangeShops.every((shop) => shop.lefts.length >= 1)).toBe(true);
    expect(seed.exchangeShops.reduce((sum, shop) => sum + shop.lefts.length, 0)).toBe(68);
    // VIP 模板按等级升序 0..10
    expect(seed.vipTemplates.map((row) => row.level)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
    // ref: js-origin/extracted/tables/device/vip_templates.json level=0（changegold_times=1/stamina_buy_times=2/energy_buy_times=2/challenge_buy_times=3/general_slot=6/training_slot=1/training_times=20/patrol_times=3）
    expect(seed.vipTemplates[0]).toMatchObject({
      changeGoldTimes: 1,
      staminaBuyTimes: 2,
      energyBuyTimes: 2,
      challengeBuyTimes: 3,
      generalSlot: 6,
      trainingSlot: 1,
      trainingTimes: 20,
      patrolTimes: 3,
    });
    // ref: js-origin/extracted/tables/device/vip_templates.json level=10（godharvest_times=6）
    expect(seed.vipTemplates[10]?.godHarvestTimes).toBe(6);
    // ref: js-origin/extracted/tables/device/vip_templates.json（全部 11 级 enchant_incd_time 解码真值为 -1）
    expect(seed.vipTemplates.every((row) => row.enchantIncdTime === -1)).toBe(true);
    // ref: js-origin/extracted/tables/device/shops.json id=1
    expect(seed.shops[0]).toMatchObject({
      id: 1,
      treasureType: 3,
      param0: 1,
      param1: 1,
      costType: 4,
      cost: 1000,
    });
    // ref: js-origin/extracted/tables/device/practice_exchange_golds.json（times=1/2/3 → gold=25/50/50）
    expect(seed.practiceExchangeGolds.slice(0, 3)).toEqual([
      { times: 1, gold: 25 },
      { times: 2, gold: 50 },
      { times: 3, gold: 50 },
    ]);
    // ref: js-origin/extracted/tables/device/god_bonuss.json（proto3 缺省 0 不落 key：level_down=8/6/4/2/0，idtroop=0/1/2/3/4）
    expect(seed.godBonuss.map((row) => row.levelDown ?? 0)).toEqual([8, 6, 4, 2, 0]);
    expect(seed.godBonuss.map((row) => row.idTroop ?? 0)).toEqual([0, 1, 2, 3, 4]);
  });

  it('原版 treasure_types 与扩展资源全部映射到重制版资源/钱包/道具', () => {
    expect(resolveTreasureReward(4, 2000)).toEqual({
      ok: true,
      grant: { kind: 'COPPER', key: 'copper', label: '铜钱', amount: 2000 },
    });
    expect(resolveTreasureReward(6, 400)).toMatchObject({ ok: true, grant: { kind: 'PRACTICE', key: 'practice' } });
    expect(resolveTreasureReward(30, 2000)).toMatchObject({
      ok: true,
      grant: { kind: 'CURRENCY', key: 'stone', label: '铭石' },
    });
    expect(resolveTreasureReward(61, 24)).toMatchObject({ ok: true, grant: { key: 'diamond' } });
    expect(resolveTreasureReward(57, 2)).toMatchObject({
      ok: true,
      grant: { kind: 'ITEM', key: 'item_mat_xuantie' },
    });
    expect(resolveTreasureReward(99, 200)).toMatchObject({ ok: true, grant: { key: 'ladder_gift' } });
    const expectedKeys: Record<number, string> = {
      // Ch.03：装备/法宝/宝石/护符/符石从「当钱包货币吞掉」升级为实例类奖励（instance:<kind>）。
      3: 'instance:equipment',
      20: 'army_type',
      36: 'instance:artifact',
      42: 'instance:gem',
      43: 'instance:amulet',
      60: 'instance:rune',
      90: 'god_list_slot',
      108: 'treasure_108',
      110: 'treasure_110',
      120: 'treasure_120',
      138: 'advanced_material',
      184: 'treasure_184',
    };
    for (const [rawId, key] of Object.entries(expectedKeys)) {
      expect(resolveTreasureReward(Number(rawId), 10)).toMatchObject({ ok: true, grant: { key } });
    }
    // 实例类奖励不是货币：不能作为商店/兑换支付项。
    expect(resolveTreasureCost(3, 1).ok).toBe(false);
    expect(resolveTreasureCost(42, 1).ok).toBe(false);
    expect(resolveTreasureReward(10, 20)).toMatchObject({
      ok: true,
      grant: { kind: 'ITEM', key: 'item_mat_enhance_stone' },
    });
    expect(resolveTreasureReward(254, 10).ok).toBe(false);
    const cost = resolveTreasureCost(4, 1000);
    expect(cost.ok).toBe(true);
  });
});

describe('Phase 9.5 WP7 纯计算规则', () => {
  const templates = [
    { id: 1, refreshLowerLevel: 1, refreshUpperLevel: 110, upperVip: 20, refreshRatio: 250 },
    { id: 2, refreshLowerLevel: 30, refreshUpperLevel: 110, lowerVip: 3, upperVip: 20, refreshRatio: 150 },
    { id: 3, refreshLowerLevel: 1, refreshUpperLevel: 50, upperVip: 4, refreshRatio: 100 },
  ];

  it('神秘商店资格同时受等级与 VIP 区间限制', () => {
    expect(isMysteryTemplateEligible(templates[0]!, 1, 0)).toBe(true);
    expect(isMysteryTemplateEligible(templates[1]!, 29, 5)).toBe(false);
    expect(isMysteryTemplateEligible(templates[1]!, 30, 2)).toBe(false);
    expect(isMysteryTemplateEligible(templates[1]!, 30, 3)).toBe(true);
    expect(isMysteryTemplateEligible(templates[2]!, 51, 0)).toBe(false);
    expect(isMysteryTemplateEligible(templates[2]!, 50, 5)).toBe(false);
  });

  it('同 seed 的神秘商店抽取结果可复现，且不重复', () => {
    const a = rollMysteryStock(templates, 80, 5, 2, 123456);
    const b = rollMysteryStock(templates, 80, 5, 2, 123456);
    expect(a.map((t) => t.id)).toEqual(b.map((t) => t.id));
    expect(new Set(a.map((t) => t.id)).size).toBe(a.length);
    expect(a).toHaveLength(2);
  });

  it('特殊日周期偏移与下一个特殊日回绕', () => {
    const days = [
      { id: 2, dayOffset: 15, type: 2 },
      { id: 4, dayOffset: 16, type: 4 },
    ];
    const atDay15 = 15 * MS_PER_DAY + 3600_000;
    expect(resolveActiveMysterySpecialDay(days, atDay15)?.dayOffset).toBe(15);
    expect(resolveActiveMysterySpecialDay(days, 17 * MS_PER_DAY)).toBeNull();
    // 周期末尾：应当回绕到 15
    const wrapTime = (MYSTERY_SPECIAL_CYCLE_DAYS * 2 + 200) * MS_PER_DAY;
    expect(resolveNextMysterySpecialDay(days, wrapTime)?.dayOffset).toBe(15);
  });

  it('特殊商品抽取仅命中对应 dayOffset 且推荐商品权重更高', () => {
    const specials = [
      { id: 2, dayOffset: 15, recommended: false },
      { id: 4, dayOffset: 15, recommended: true },
      { id: 6, dayOffset: 16, recommended: false },
    ];
    const picked = rollSpecialStock(specials, 15, 2, 7);
    expect(picked.map((row) => row.id).sort()).toEqual([2, 4]);
  });

  it('招财同 seed 结果一致，VIP 模式 2 提升暴击收益', () => {
    const base = calcWealthExchange(20261222, 1);
    expect(calcWealthExchange(20261222, 1)).toEqual(base);
    expect(base.goldCost).toBe(50);
    expect([100_000, 200_000]).toContain(base.copperGained);
    // 找一组确定性结果覆盖暴击/非暴击边界
    let sawCrit = false;
    for (let seed = 1; seed <= 60; seed += 1) {
      const mode1 = calcWealthExchange(seed, 1);
      const mode2 = calcWealthExchange(seed, 2);
      if (mode1.crit) sawCrit = true;
      if (mode2.crit) expect(mode2.copperGained).toBe(300_000);
    }
    expect(sawCrit).toBe(true);
  });

  it('战魂兑换 / 天神赐宝 / 仓库 / 回购纯函数', () => {
    const moneyRows = [
      { level: 88, times: 1, money: 220000, practice: 1600 },
      { level: 89, times: 1, money: 240000, practice: 1700 },
      { level: 89, times: 2, money: 250000, practice: 1700 },
    ];
    expect(resolvePracticeMoneyExchange(moneyRows, 88, 1)?.money).toBe(220000);
    expect(resolvePracticeMoneyExchange(moneyRows, 120, 2)?.money).toBe(250000);
    expect(resolvePracticeMoneyExchange(moneyRows, 1, 1)).toBeNull();
    const exchangeRows = [
      { level: 60, exp: 80000, practice: 100, practiceGold: 300 },
      { level: 61, exp: 83000, practice: 105, practiceGold: 315 },
    ];
    expect(resolvePracticeExchange(exchangeRows, 65)?.exp).toBe(83000);
    expect(resolvePracticeExchange(exchangeRows, 59)).toBeNull();
    expect(resolveGodYield([{ level: 15, stone: 600 }, { level: 30, stone: 1200 }], 35)?.stone).toBe(1200);
    expect(resolveGodYield([{ level: 15, stone: 600 }], 10)).toBeNull();
    expect(calcDepotSlots(0)).toBe(20);
    expect(calcDepotSlots(2)).toBe(30);
    expect(calcBuybackPrice(1200, 2)).toBe(1440);
  });
});
