import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { P97FestivalsConfigSchema } from './p97-festivals.schema.js';
import { makeRawReward } from '../formulas/wp14b-social-events.js';
import {
  P97_LEGACY_EVENT_MAP,
  buildP97ChristmasExtraItems,
  buildP97ChristmasRechargeTiers,
  buildP97ChristmasShopReward,
  buildP97ChristmasSpecialTiers,
  buildP97ChristmasTiers,
  buildP97CnySpecialTiers,
  buildP97PoolItems,
  p97ChristmasWaveIds,
  p97ChristmasShopCurrency,
  p97ChristmasShopCurrencyId,
  p97CnyWaveIds,
  p97DefaultFestivalWave,
  p97DrawCostGold,
  p97FreeDraws,
  p97RewardsToApplied,
  resolveP97DefaultWave,
  resolveP97EventWindows,
  selectP97DrawItem,
} from '../formulas/p97-festivals.js';

const here = dirname(fileURLToPath(import.meta.url));
const SEED = resolve(here, '../../../../data/tables/seed/p97-festivals.json');
const config = P97FestivalsConfigSchema.parse(
  JSON.parse(readFileSync(SEED, 'utf8')),
);
const tables = config.tables;

describe('P9.7 WP17 节日表提取契约', () => {
  it('11 张表 1654 行完整、幂等且无缺失', () => {
    expect(Object.keys(tables)).toHaveLength(11);
    expect(
      Object.values(config.meta.tableCounts).reduce((sum, count) => sum + count, 0),
    ).toBe(1654);
    expect(config.meta.rowTotal).toBe(1654);
    expect(config.meta.missing).toEqual([]);
    expect(config.meta.tableCounts).toMatchObject({
      festival_lottery_settings: 5,
      festival_lottery_item_templates: 767,
      chinese_new_year_lottery_items: 300,
      chinese_new_year_lottery_special_items: 23,
      christmas_lottery_items: 207,
      christmas_lottery_extra_items: 112,
      christmas_lottery_gold_costs: 6,
      christmas_lottery_times_awards: 18,
      christmas_recharges: 32,
      christmas_recharge_chests: 128,
      christmas_shops: 56,
    });
  });
});

describe('P9.7 WP17 活动窗口与波次规则', () => {
  const now = Date.UTC(2026, 11, 23, 8, 0, 0);

  it('历史活动默认循环排期，不出现永久空白；GM 覆盖可开关与指定波次', () => {
    const defaults = resolveP97EventWindows(tables, now);
    expect(defaults.map((entry) => entry.eventKey)).toEqual([
      'festival_lottery',
      'cny_lottery',
      'christmas',
    ]);
    expect(defaults.every((entry) => entry.open)).toBe(true);
    expect(defaults.every((entry) => entry.source === 'schedule')).toBe(true);

    const override = resolveP97EventWindows(tables, now, [
      {
        eventKey: 'christmas',
        enabled: true,
        startsAt: now - 60_000,
        endsAt: now + 60_000,
        waveId: 2,
      },
    ]);
    expect(override.find((entry) => entry.eventKey === 'christmas')).toMatchObject({
      open: true,
      source: 'gm_override',
      waveId: 2,
      periodKey: `christmas:gm:2:${now - 60_000}:${now + 60_000}`,
    });
  });

  it('三个活动均有有效默认波次、免费次数与元宝价格', () => {
    expect(p97DefaultFestivalWave(tables)).toBe(10001);
    expect(p97CnyWaveIds(tables)).toHaveLength(25);
    expect(p97ChristmasWaveIds(tables)).toEqual([1, 2, 3, 4, 6, 9]);
    expect([1, 2, 3, 4, 10001]).toContain(
      resolveP97DefaultWave(tables, 'festival_lottery', now).waveId,
    );
    expect(resolveP97DefaultWave(tables, 'cny_lottery', now).waveId).toBeGreaterThan(0);
    expect([1, 2, 3, 4, 6, 9]).toContain(
      resolveP97DefaultWave(tables, 'christmas', now).waveId,
    );
    expect(p97FreeDraws(tables, 'festival_lottery', 10001)).toBe(2);
    expect(p97DrawCostGold(tables, 'christmas', 2)).toBe(100);
  });
});

describe('P9.7 WP17 奖池、确定性与保底', () => {
  it('三类奖池均从 seed 构建，特殊奖励不混入普通随机池', () => {
    const festival = buildP97PoolItems(tables, 'festival_lottery', 10001);
    const cny = buildP97PoolItems(tables, 'cny_lottery', 6);
    const christmas = buildP97PoolItems(tables, 'christmas', 1);
    expect(festival.length).toBeGreaterThan(40);
    expect(cny.filter((row) => row.special)).toHaveLength(1);
    // 6 个特殊保底 + 28 个圣诞额外雪晶条目。
    expect(christmas.filter((row) => row.special)).toHaveLength(34);

    const first = selectP97DrawItem(tables, 'christmas', 1, 20, 0, 0.12345);
    const second = selectP97DrawItem(tables, 'christmas', 1, 20, 0, 0.12345);
    expect(first).toEqual(second);
    expect(first).not.toBeNull();
    expect(first?.special).toBe(false);
  });

  it('春节特殊节点、圣诞累计抽奖励与充值宝箱均由原版表生成', () => {
    const cnyTiers = buildP97CnySpecialTiers(tables, 6);
    expect(cnyTiers.length).toBeGreaterThan(0);
    expect(cnyTiers[0]?.requiredDraws).toBe(12);

    const christmasTiers = buildP97ChristmasTiers(tables, 1);
    expect(christmasTiers.map((tier) => tier.requiredDraws)).toEqual([
      25, 50, 100, 125, 150, 200,
    ]);
    expect(buildP97ChristmasExtraItems(tables, 4)).toHaveLength(28);
    expect(buildP97ChristmasSpecialTiers(tables, 1).map((tier) => tier.requiredDraws)).toEqual([
      100, 200, 300, 500, 650, 800,
    ]);

    const recharge = buildP97ChristmasRechargeTiers(tables, 3);
    expect(recharge).toHaveLength(8);
    expect(recharge[0]?.requiredGold).toBe(200);
    expect(recharge.at(-1)?.requiredGold).toBe(40000);
    expect(recharge[0]?.rawRewards).toHaveLength(4);
  });

  it('圣诞商店、遗留接口映射均由原版配置驱动', () => {
    expect(tables.christmas_shops).toHaveLength(56);
    expect(p97ChristmasShopCurrency(tables)).toBe(144);
    expect(p97ChristmasShopCurrencyId(tables)).toBe('treasure_144');
    expect(buildP97ChristmasShopReward(tables.christmas_shops[0]!)).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ treasureType: 90, amount: 2, label: expect.any(String) }),
      ]),
    );
    expect(P97_LEGACY_EVENT_MAP).toEqual({
      anniversary: 'festival_lottery',
      festival: 'cny_lottery',
      'hequ-online': 'christmas',
    });
  });

  it('全部节日奖池与商店奖励均可真实映射入账，类型 0 不再落入空账', () => {
    const poolRewards = [
      ...tables.festival_lottery_settings.flatMap((row) =>
        buildP97PoolItems(tables, 'festival_lottery', row.idfestival),
      ),
      ...p97CnyWaveIds(tables).flatMap((waveId) =>
        buildP97PoolItems(tables, 'cny_lottery', waveId),
      ),
      ...p97ChristmasWaveIds(tables).flatMap((waveId) =>
        buildP97PoolItems(tables, 'christmas', waveId),
      ),
    ].map((item) => ({
      treasureType: item.treasureType,
      amount: item.amount,
      label: item.label,
      ...(item.param0 !== undefined ? { param0: item.param0 } : {}),
    }));
    const shopRewards = tables.christmas_shops.flatMap((row) =>
      buildP97ChristmasShopReward(row),
    );
    const rechargeRewards = tables.christmas_recharges.flatMap((row) =>
      buildP97ChristmasRechargeTiers(tables, row.idrecharge).find(
        (entry) => entry.chestRank === row.chest_rank,
      )?.rawRewards ?? [],
    );
    for (const reward of [...poolRewards, ...shopRewards, ...rechargeRewards]) {
      expect(
        p97RewardsToApplied([reward]).length,
        `treasure_type=${reward.treasureType} label=${reward.label}`,
      ).toBeGreaterThan(0);
    }
    expect(p97RewardsToApplied([makeRawReward(0, 2, 2456)])).toContainEqual(
      expect.objectContaining({
        type: 'CURRENCY',
        currencyId: 'general_card',
        amount: 2,
      }),
    );
  });
});
