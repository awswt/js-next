import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  WP14A_ROUTE_SEGMENT_COUNT,
  Wp14aGodListWorldConfigSchema,
  buildConvoyNpcView,
  calcConvoyRaidLoot,
  calcGodSlotUpgradeCost,
  calcResourceProduction,
  calcWorldCityPatrolReward,
  getActiveWorldCityLucks,
  getAllowedGodSlotTemplateIds,
  getConvoyIncomeAmount,
  getConvoyNpcBracket,
  getConvoyRankRewards,
  getConvoySegmentDurationMs,
  getConvoyTotalDurationMs,
  getGodSlotMaxLevel,
  resolveConvoyRouteSegment,
  resolveWorldResourceNode,
  rollConvoyNpcQuality,
  summarizeGodListBonuses,
} from '../index.js';

const here = dirname(fileURLToPath(import.meta.url));
const seedPath = resolve(here, '../../../../data/tables/seed/wp14a-godlist-world.json');
const raw = JSON.parse(readFileSync(seedPath, 'utf8')) as unknown;
const config = Wp14aGodListWorldConfigSchema.parse(raw);

describe('WP14A 配置表契约（封神榜神格 / 世界 16 城 / 押镖）', () => {
  it('通过 Zod 全量校验且 20 张表行数与 meta.tableCounts 一致', () => {
    expect(config.schemaVersion).toBe(1);
    const expected: Record<string, number> = {
      god_list_slot_templates: 116,
      god_list_element_templates: 22,
      god_list_slot_upgrades: 5221,
      god_list_slot_upgrade_resources: 16762,
      god_list_slot_generals: 2532,
      god_list_frame_positions: 116,
      god_list_line_positions: 96,
      god_list_chengjius: 216,
      god_list_slot_upgrade_skill: 0,
      world_city_templates: 16,
      world_city_lucks: 6,
      world_resource_portals: 12,
      world_resources: 9,
      resource_types: 3,
      resource_templates: 15,
      convoy_params: 2,
      convoy_npcs: 42,
      convoy_npc_chances: 5,
      convoy_incomes: 110,
      convoy_rank_awards: 151,
    };
    expect(config.meta.tableCounts).toEqual(expected);
    expect(config.meta.totalRows).toBe(25452);
    expect(config.meta.missing).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ table: 'god_list_slot_upgrade_skill', reason: 'absent_in_pkl' }),
        expect.objectContaining({ table: 'world_city_lucks', reason: 'empty_row' }),
      ]),
    );
    expect(config.godList.slot_templates).toHaveLength(116);
    expect(config.godList.element_templates).toHaveLength(22);
    expect(config.godList.slot_upgrades).toHaveLength(5221);
    expect(config.godList.slot_upgrade_resources).toHaveLength(16762);
    expect(config.godList.slot_generals).toHaveLength(2532);
    expect(config.godList.frame_positions).toHaveLength(116);
    expect(config.godList.line_positions).toHaveLength(96);
    expect(config.godList.chengjius).toHaveLength(216);
    expect(config.godList.slot_upgrade_skill).toEqual([]);
    expect(config.world.city_templates).toHaveLength(16);
    expect(config.world.city_lucks).toHaveLength(6);
    expect(config.world.resource_portals).toHaveLength(12);
    expect(config.world.world_resources).toHaveLength(9);
    expect(config.world.resource_types).toHaveLength(3);
    expect(config.world.resource_templates).toHaveLength(15);
    expect(config.convoy.params).toHaveLength(2);
    expect(config.convoy.npcs).toHaveLength(42);
    expect(config.convoy.npc_chances).toHaveLength(5);
    expect(config.convoy.incomes).toHaveLength(110);
    expect(config.convoy.rank_awards).toHaveLength(151);
  });
});

describe('WP14A 封神榜神格纯函数', () => {
  it('槽位升级曲线按原版 upgrade_id 范围生成 30/60 级并正确折算消耗', () => {
    expect(getGodSlotMaxLevel(config.godList, 1)).toBe(30);
    expect(getGodSlotMaxLevel(config.godList, 116)).toBe(60);
    const first = calcGodSlotUpgradeCost(config.godList, 1, 0);
    expect(first).toEqual({ copper: 30, spirit: 3, rawUnits: 3000, materialRows: 3 });
    expect(calcGodSlotUpgradeCost(config.godList, 1, 30)).toBeNull();
    const second = calcGodSlotUpgradeCost(config.godList, 1, 1);
    expect(second?.copper).toBe(45);
    expect(second?.spirit).toBe(5);
    expect(second?.rawUnits).toBe(4500);
  });

  it('神格槽按装备生效、成就按累计等级生效，且给出真实扁平/百分比修正', () => {
    const allowed = getAllowedGodSlotTemplateIds(config, 1);
    expect(allowed).toContain('hero_zhugeliang');
    expect(allowed.length).toBeGreaterThan(20);

    const unequipped = summarizeGodListBonuses(config.godList, {
      slotLevels: { '1': 1 },
      equippedSlots: {},
      claimedAchievementIds: [],
    });
    expect(unequipped.atk).toBe(0);
    expect(unequipped.totalSlotLevels).toBe(1);
    expect(unequipped.equippedCount).toBe(0);

    const equipped = summarizeGodListBonuses(config.godList, {
      slotLevels: { '1': 1 },
      equippedSlots: { '1': 'hero-instance-a' },
      claimedAchievementIds: [],
    });
    expect(equipped.atk).toBe(10);
    expect(equipped.equippedCount).toBe(1);

    const withAchievement = summarizeGodListBonuses(config.godList, {
      slotLevels: { '1': 10 },
      equippedSlots: { '1': 'hero-instance-a' },
      claimedAchievementIds: [1],
    });
    expect(withAchievement.totalSlotLevels).toBe(10);
    expect(withAchievement.claimedAchievementCount).toBe(1);
    expect(withAchievement.atk).toBeGreaterThan(equipped.atk);
  });
});

describe('WP14A 世界城池 / 资源点纯函数', () => {
  it('16 城轮转 5 条有效气运（第 6 行空行不参与）并应用巡查/掠夺加成', () => {
    expect(config.world.city_templates).toHaveLength(16);
    const lucks = getActiveWorldCityLucks(config.world);
    expect(lucks.map((row) => row.id)).toEqual([1, 2, 3, 4, 5]);
    const city = config.world.city_templates[0]!;
    const base = calcWorldCityPatrolReward(city, 0);
    const lucky = calcWorldCityPatrolReward(city, 1);
    expect(lucky.copper).toBeGreaterThan(base.copper);
  });

  it('12 个资源点可映射到 9 个世界资源等级与 15 个模板，并有正产出', () => {
    const seenWorldResourceIds = new Set<number>();
    const seenTemplateIds = new Set<number>();
    for (const portal of config.world.resource_portals) {
      const mapping = resolveWorldResourceNode(config, portal.id);
      expect(mapping).not.toBeNull();
      if (!mapping) continue;
      seenWorldResourceIds.add(mapping.worldResource.id);
      seenTemplateIds.add(mapping.template.id);
      expect(mapping.requiredLevel).toBeGreaterThanOrEqual(40);
      const report = calcResourceProduction(mapping.template, 3_600_000, mapping.luckId);
      expect(report.effectiveMs).toBe(3_600_000);
      expect(report.rewardAmount).toBeGreaterThanOrEqual(0);
    }
    expect(seenWorldResourceIds.size).toBe(9);
    expect(seenTemplateIds.size).toBe(12);
    const mapping = resolveWorldResourceNode(config, 1)!;
    expect(calcResourceProduction(mapping.template, 3_600_000, mapping.luckId).rewardAmount).toBeGreaterThan(0);
    expect(calcResourceProduction(mapping.template, 48 * 3_600_000, mapping.luckId).effectiveMs).toBe(
      12 * 3_600_000,
    );
  });
});

describe('WP14A 押镖完整化纯函数', () => {
  it('16 段路程、等级段商队 6 档与收益表可确定性计算', () => {
    expect(WP14A_ROUTE_SEGMENT_COUNT).toBe(16);
    const params = config.convoy.params[0]!;
    const segmentMs = getConvoySegmentDurationMs(params);
    expect(segmentMs).toBe(30_000);
    expect(getConvoyTotalDurationMs(params)).toBe(480_000);
    expect(resolveConvoyRouteSegment(1000, 1000, segmentMs)).toBe(0);
    expect(resolveConvoyRouteSegment(1000, 1000 + segmentMs * 5 + 1, segmentMs)).toBe(5);
    expect(resolveConvoyRouteSegment(1000, 1000 + segmentMs * 100, segmentMs)).toBe(16);

    const bracket = getConvoyNpcBracket(config.convoy, 1);
    expect(bracket).toHaveLength(6);
    expect(bracket.map((row) => row.npc_level ?? 0)).toEqual([0, 1, 2, 3, 4, 5]);
    const lateBracket = getConvoyNpcBracket(config.convoy, 90);
    expect(lateBracket[0]?.level_min).toBe(90);
    expect(lateBracket[0]?.level_max).toBe(200);
    const red = buildConvoyNpcView(config.convoy, 90, 6);
    expect(red.isRed).toBe(true);
    expect(red.tierName).toBe('红商');

    const income = getConvoyIncomeAmount(config.convoy, 1, 1);
    expect(income).toBe(10000);
    expect(getConvoyIncomeAmount(config.convoy, 1, 6)).toBe(100000);
  });

  it('NPC 品质刷新遵守原版概率表且不产出红商；红商需显式购买', () => {
    for (const current of [1, 2, 3, 4, 5]) {
      for (const roll of [0, 9, 34, 69, 99]) {
        const next = rollConvoyNpcQuality(config.convoy, current, roll);
        expect(next).toBeGreaterThanOrEqual(1);
        expect(next).toBeLessThanOrEqual(5);
      }
    }
    expect(rollConvoyNpcQuality(config.convoy, 6, 0)).toBe(6);
    expect(rollConvoyNpcQuality(config.convoy, 1, 0)).toBe(2);
  });

  it('掠夺分成与排名奖励映射确定性且不产生 255 占位奖励', () => {
    expect(calcConvoyRaidLoot(10000, 25, 10)).toEqual({
      lootCopper: 2500,
      burnCopper: 1000,
      remainingCargo: 6500,
    });
    expect(getConvoyRankRewards(config.convoy, 1)).toEqual([{ type: 'GOLD', amount: 10 }]);
    expect(getConvoyRankRewards(config.convoy, 2)).toEqual([
      { type: 'GOLD', amount: 8 },
      { type: 'COPPER', amount: 2000 },
    ]);
    expect(getConvoyRankRewards(config.convoy, 151).length).toBeGreaterThan(0);
  });
});
