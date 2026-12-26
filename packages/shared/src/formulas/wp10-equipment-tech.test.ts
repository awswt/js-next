import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  Wp10SeedSchema,
  applyArtifactExp,
  applyGemExp,
  buildTechBranch,
  checkTechNodeUpgrade,
  computeEquipmentSetActivation,
  computeTechTreeBonuses,
  doesGemSuitMatch,
  getAmuletAttributeBonuses,
  getAmuletDisassembleRefund,
  getAmuletExchangeQuote,
  getAmuletForgeQuote,
  getAmuletSlotOpenQuote,
  getArtifactAttributeBonuses,
  getArtifactDowngradeQuote,
  getArtifactInheritQuote,
  getArtifactUpgradeQuote,
  getArtifactZhihengQuote,
  getAmuletForgeToolCost,
  getArtifactForgeBonusPct,
  getArtifactForgeQuote,
  getArtifactMaterialExchangeQuote,
  getArtifactMaxForgeLevel,
  getEnchantDigQuote,
  getEnchantEquipmentQuote,
  getEnchantHarvestGold,
  getEnchantTimeWindow,
  getEquipmentEnchantStatBonus,
  getEquipmentForgeMaterialCost,
  getEquipmentForgeQuote,
  getEquipmentSetEffect,
  getGemDisassembleMaterial,
  getGemSynthesisRecipe,
  getGemTrainMaterial,
  getGemDisassembleRefund,
  getGemNextLevelExp,
  getGemTrainQuote,
  getRuneFuseQuote,
  getRuneMaterialCost,
  getRuneRapidUpQuote,
  getRuneSlotOpenQuote,
  getRuneSlotRule,
  getTechCdClearQuote,
  getTechNodePrerequisiteIds,
  getTechQueueBuyQuote,
  listTechBranches,
  resolveActiveWp10RuneSet,
  resolveEnchantDigAward,
  resolveEnchantHarvest,
  resolveEquipmentForgeAttempt,
  resolveEquipmentSpecialities,
  rollEquipmentSpeciality,
  getUtc8SecondsOfDay,
  type Wp10Tables,
} from '../index.js';
import { absorbAndApplyDamage } from '../battle/buffs.js';
import type { BattleUnitState } from '../battle/types.js';

const here = dirname(fileURLToPath(import.meta.url));
const SEED_PATH = resolve(here, '../../../../data/tables/seed/wp10-equipment-tech.json');
const rawSeed: unknown = JSON.parse(readFileSync(SEED_PATH, 'utf8'));
const parsedSeed = Wp10SeedSchema.safeParse(rawSeed);
if (!parsedSeed.success) {
  throw new Error(`wp10-equipment-tech.json 校验失败: ${JSON.stringify(parsedSeed.error.issues.slice(0, 10))}`);
}
const seed = parsedSeed.data;
const tables: Wp10Tables = seed.tables;

describe('WP10 配置表提取与 Zod 契约', () => {
  it('提取计划内 63 张表且关键行数与原版一致', () => {
    expect(seed.meta.missingTables).not.toContain('amulet_forge_tool');
    expect(seed.meta.missingTables).toEqual([]);
    expect(tables.forge_material_costs).toHaveLength(5);
    expect(tables.amulet_forge_tool).toHaveLength(4);
    expect(tables.gem_synthesis_recipes).toHaveLength(4);
    expect(tables.gem_train_materials).toHaveLength(9);
    expect(tables.rune_materials).toHaveLength(3);
    expect(tables.rune_slot_rules).toHaveLength(1);
    expect(tables.artifact_material_exchange).toHaveLength(1);
    expect(tables.artifact_forge_levels).toHaveLength(6);
    expect(tables.enchant_dig_costs).toHaveLength(2);
    expect(tables.enchant_treasure_items).toHaveLength(1);
    expect(tables.enchant_harvest_chances.every((row) => (row.weight ?? 0) > 0)).toBe(true);
    expect(tables.equipment_sets).toHaveLength(4);
    expect(tables.equipment_specialitys).toHaveLength(160);
    expect(tables.amulet_templates).toHaveLength(32);
    expect(tables.amulet_qualitys).toHaveLength(7);
    expect(tables.amulet_ranks).toHaveLength(4);
    expect(tables.amulet_specials).toHaveLength(8);
    expect(tables.amulet_slot_opens).toHaveLength(12);
    expect(tables.artifact_templates).toHaveLength(107);
    expect(tables.artifact_attributes).toHaveLength(33);
    expect(tables.artifact_attrib_params).toHaveLength(5312);
    expect(tables.artifact_luck_chances).toHaveLength(360);
    expect(tables.artifact_upgrades).toHaveLength(32);
    expect(tables.artifact_forge_infos).toHaveLength(163);
    expect(tables.artifact_forge_requirements).toHaveLength(55);
    expect(tables.artifact_upgrade_advanceds).toHaveLength(40);
    expect(tables.artifact_zhihengs).toHaveLength(1);
    expect(tables.gem_types).toHaveLength(7);
    expect(tables.gem_colors).toHaveLength(3);
    expect(tables.gem_templates).toHaveLength(43);
    expect(tables.gem_propertys).toHaveLength(96);
    expect(tables.gem_propertyfulls).toHaveLength(49);
    expect(tables.gem_suits).toHaveLength(796);
    expect(tables.gem_sockets).toHaveLength(8);
    expect(tables.gem_slot_opens).toHaveLength(12);
    expect(tables.gem_trains).toHaveLength(16);
    expect(tables.gem_grows).toHaveLength(4);
    expect(tables.gem_type_ratios).toHaveLength(8);
    expect(tables.rune_templates).toHaveLength(90);
    expect(tables.rune_sets).toHaveLength(6);
    expect(tables.rune_scores).toHaveLength(10);
    expect(tables.rune_namess).toHaveLength(9);
    expect(tables.tech_tree_node_templates).toHaveLength(1200);
    expect(tables.tech_tree_node_infos).toHaveLength(8926);
    expect(tables.tech_tree_node_connects).toHaveLength(1176);
    expect(tables.tech_classs).toHaveLength(7);
    expect(tables.tech_consumes).toHaveLength(2320);
    expect(tables.tech_effect_types).toHaveLength(12);
    expect(tables.techs).toHaveLength(34);
    expect(tables.tech_tree_queue_buy_costs).toHaveLength(4);
    expect(tables.tech_tree_queue_CDclear_costs).toHaveLength(1);
  });

  it('meta.tableCounts 与实际行数一致，空占位行被剔除并记录', () => {
    for (const [name, rows] of Object.entries(tables)) {
      expect(seed.meta.tableCounts[name], name).toBe(rows.length);
    }
    expect(seed.meta.skippedEmptyRows.equipment_sets).toBe(1);
    expect(seed.meta.tableCounts.tech_tree_node_templates).toBe(1200);
  });
});

describe('R3-B 养成闭环公式（材料消耗 / 08 附魔与挖矿采灵 / 12 法宝锻造）', () => {
  it('材料消耗表驱动：玄铁 / 护符工具 / 宝石精华与碎片 / 符石碎片与开孔 / 法宝精魄', () => {
    expect(getEquipmentForgeMaterialCost(tables, 2)).toMatchObject({
      materialId: 'item_mat_xuantie',
      count: 2,
    });
    expect(getEquipmentForgeMaterialCost(tables, 10)?.count).toBe(12);
    expect(getEquipmentForgeMaterialCost(tables, 3)).toBeNull();

    expect(getAmuletForgeToolCost(tables, 'forge')).toMatchObject({ materialId: 'amulet', count: 2, copper: 0 });
    expect(getAmuletForgeToolCost(tables, 'swap')).toMatchObject({ materialId: 'amulet', count: 3, copper: 3000 });
    expect(getAmuletForgeToolCost(tables, 'slot_open')?.count).toBe(1);

    expect(getGemSynthesisRecipe(tables, 2)).toEqual({ quality: 2, materialId: 'gem_essence', count: 5, copper: 1000 });
    expect(getGemSynthesisRecipe(tables, 5)?.count).toBe(100);
    expect(getGemSynthesisRecipe(tables, 1)).toBeNull();
    expect(getGemTrainMaterial(tables, 1)).toEqual({ materialId: 'gem_essence', count: 2 });
    expect(getGemTrainMaterial(tables, 9)).toEqual({ materialId: 'gem_essence', count: 40 });
    expect(getGemTrainMaterial(tables, 15)?.count).toBe(40);
    expect(getGemDisassembleMaterial(tables, 3)).toEqual({ materialId: 'gem_shard', count: 2 });

    expect(getRuneMaterialCost(tables, 'fusion' as never)).toBeNull();
    expect(getRuneMaterialCost(tables, 'exchange')).toMatchObject({ materialId: 'rune1', count: 10, copper: 2000 });
    expect(getRuneMaterialCost(tables, 'fuse')?.count).toBe(5);
    expect(getRuneMaterialCost(tables, 'rapid_up')?.count).toBe(10);
    expect(getRuneSlotRule(tables)).toMatchObject({ baseSlots: 6, maxSlots: 8 });
    expect(getRuneSlotOpenQuote(tables, 0)).toMatchObject({ nextSlotIndex: 6, count: 20, copper: 5000 });
    expect(getRuneSlotOpenQuote(tables, 1)).toMatchObject({ nextSlotIndex: 7, count: 30, copper: 7500 });
    expect(getRuneSlotOpenQuote(tables, 2)).toBeNull();

    expect(getArtifactMaterialExchangeQuote(tables)).toEqual({ materialId: 'relic', copper: 5000, quantity: 1 });
    expect(getArtifactMaxForgeLevel(tables)).toBe(5);
    expect(getArtifactForgeBonusPct(tables, 0)).toBe(0);
    expect(getArtifactForgeBonusPct(tables, 3)).toBe(15);
    expect(getArtifactForgeBonusPct(tables, 99)).toBe(25);
    expect(getArtifactForgeQuote(tables, 0)).toMatchObject({
      nextForgeLevel: 1,
      materialId: 'relic',
      count: 2,
      copper: 1000,
      nextBonusPct: 5,
    });
    expect(getArtifactForgeQuote(tables, 5)).toBeNull();
  });

  it('法宝锻造等级对自身词条加成生效（flat 与百分比按 bonus_pct 放大，上限截断）', () => {
    const base = getArtifactAttributeBonuses(tables, 1, 10);
    const forged = getArtifactAttributeBonuses(tables, 1, 10, 2); // +10%
    const maxed = getArtifactAttributeBonuses(tables, 1, 10, 5); // +25%
    expect(forged.totals).toEqual(base.totals);
    if (base.flatBonuses.length > 0) {
      const stat = base.flatBonuses[0]!.stat;
      const baseVal = base.flatBonuses[0]!.value;
      expect(forged.flatBonuses.find((b) => b.stat === stat)?.value).toBe(Math.round(baseVal * 1.1));
      expect(maxed.flatBonuses.find((b) => b.stat === stat)?.value).toBe(Math.round(baseVal * 1.25));
    }
    expect(getArtifactAttributeBonuses(tables, 1, 10, 0)).toEqual(base);
    for (const key of Object.keys(maxed.percentageBonuses) as (keyof typeof maxed.percentageBonuses)[]) {
      expect(maxed.percentageBonuses[key] ?? 0).toBeLessThanOrEqual(key === 'dmgReduction' ? 0.95 : Number.POSITIVE_INFINITY);
    }
  });

  it('08 附魔报价：按品质档位封顶、按 require_enchant 设门槛、武器攻 / 盔甲防', () => {
    const q1 = getEnchantEquipmentQuote(tables, { quality: 1, equipmentType: 1, currentEnhanceLevel: 0 });
    expect(q1).toMatchObject({ targetLevel: 1, requiresEnchant: 0, copperCost: 600, stat: 'ATK', statGain: 6 });
    const armor = getEnchantEquipmentQuote(tables, { quality: 2, equipmentType: 2, currentEnhanceLevel: 5 });
    expect(armor).toMatchObject({ targetLevel: 6, stat: 'DEF' });
    expect(armor?.copperCost).toBe(tables.enchant_prices.find((r) => r.level === 6)?.armor);
    // 品质 2 升到 10 级需要 require_enchant: 1
    expect(getEnchantEquipmentQuote(tables, { quality: 2, equipmentType: 1, currentEnhanceLevel: 9 })?.requiresEnchant).toBe(1);
    // 品质 3：每 10 级一档，20 级档 require_enchant 2（19 级尚不满足）
    expect(getEnchantEquipmentQuote(tables, { quality: 3, equipmentType: 1, currentEnhanceLevel: 19 })?.requiresEnchant).toBe(2);
    expect(getEnchantEquipmentQuote(tables, { quality: 3, equipmentType: 1, currentEnhanceLevel: 19 })?.targetLevel).toBe(20);
    // 不可附魔类型与满级
    expect(getEnchantEquipmentQuote(tables, { quality: 1, equipmentType: 3, currentEnhanceLevel: 0 })).toBeNull();
    expect(getEnchantEquipmentQuote(tables, { quality: 1, equipmentType: 1, currentEnhanceLevel: 99 })).toBeNull();
    expect(getEquipmentEnchantStatBonus(tables, { equipmentType: 1, enhanceLevel: 3 })).toEqual({ stat: 'ATK', value: 36 });
    expect(getEquipmentEnchantStatBonus(tables, { equipmentType: 2, enhanceLevel: 3 })).toEqual({ stat: 'DEF', value: 24 });
    expect(getEquipmentEnchantStatBonus(tables, { equipmentType: 1, enhanceLevel: 0 })).toBeNull();
    expect(getEquipmentEnchantStatBonus(tables, { equipmentType: 3, enhanceLevel: 3 })).toBeNull();
  });

  it('08 挖矿报价、里程碑奖励映射与采灵加权抽取', () => {
    expect(getEnchantDigQuote(tables, 'sliver')).toEqual({ mode: 'sliver', copper: 200, gold: 0 });
    expect(getEnchantDigQuote(tables, 'gold')).toEqual({ mode: 'gold', copper: 0, gold: 70 });
    expect(resolveEnchantDigAward(tables, { mode: 'sliver', nextCount: 20 })).toEqual({
      copper: 0,
      items: [{ itemId: 'item_mat_enhance_stone', count: 40 }],
    });
    expect(resolveEnchantDigAward(tables, { mode: 'sliver', nextCount: 21 })).toEqual({ copper: 0, items: [] });
    expect(resolveEnchantDigAward(tables, { mode: 'gold', nextCount: 2 })).toEqual({
      copper: 0,
      items: [{ itemId: 'item_mat_enhance_stone', count: 120 }],
    });
    // 采灵窗口：00:00-00:15 = 0..899 秒；12:00-12:15 = 43200..44099；19:00-19:15 = 68400..69299
    expect(getUtc8SecondsOfDay(Date.UTC(2026, 0, 1, 16, 0, 0))).toBe(0); // UTC 16:00 = UTC+8 00:00
    expect(getEnchantTimeWindow(tables, 100)?.idenchant_time).toBe(1);
    expect(getEnchantTimeWindow(tables, 900)).toBeNull();
    expect(getEnchantTimeWindow(tables, 43300)?.idenchant_time).toBe(2);
    expect(getEnchantTimeWindow(tables, 68500)?.idenchant_time).toBe(3);
    expect(getEnchantHarvestGold(tables, 1)).toBe(10);
    expect(getEnchantHarvestGold(tables, 2)).toBe(15);
    expect(getEnchantHarvestGold(tables, 999)).toBe(tables.enchant_harvest_golds.at(-1)?.gold);
    // 用确定的 roll 序列：先选档（0..1），再命中概率
    const sequence = (values: number[]) => {
      let i = 0;
      return () => values[i++] ?? 0;
    };
    // roll=0 选中第一条（少量石头 weight 30），sliver 概率 roll=0 命中 → num 3 颗强化石
    const stones = resolveEnchantHarvest(tables, { harvestCount: 1, roll: sequence([0, 0]) });
    expect(stones).toMatchObject({ chanceId: 2, stoneCount: 3, gold: 0 });
    // 龙脉（累积权重 30+20+12+8+5=75，总权重 100）：roll=0.72 → 落在 70..75；gold_chance 30：roll=0.1 → 命中 → 元宝×2
    const dragon = resolveEnchantHarvest(tables, { harvestCount: 3, roll: sequence([0.72, 0.1]) });
    expect(dragon).toMatchObject({ chanceId: 10, isDouble: true });
    expect(dragon.gold).toBe(getEnchantHarvestGold(tables, 3) * 2);
    // 失败档（id 12，权重区间 75..95）：roll=0.8 → 失败，无产出
    const fail = resolveEnchantHarvest(tables, { harvestCount: 1, roll: sequence([0.8]) });
    expect(fail).toMatchObject({ chanceId: 12, stoneCount: 0, gold: 0 });
    // 一颗石头（id 14，权重区间 95..100）：roll=0.99 → 命中 num 1
    expect(resolveEnchantHarvest(tables, { harvestCount: 1, roll: sequence([0.99, 0]) })).toMatchObject({
      chanceId: 14,
      stoneCount: 1,
    });
    // buffed 概率：少量石头 buffed 30，roll=0.25 命中（未 buff 18 时不命中）
    expect(resolveEnchantHarvest(tables, { harvestCount: 1, isBuffed: true, roll: sequence([0, 0.25]) }).stoneCount).toBe(3);
    expect(resolveEnchantHarvest(tables, { harvestCount: 1, isBuffed: true, roll: sequence([0, 0.19]) }).stoneCount).toBe(3);
    expect(resolveEnchantHarvest(tables, { harvestCount: 1, roll: sequence([0, 0.25]) }).stoneCount).toBe(0);
  });
});

describe('WP10 装备套装与 160 特技', () => {
  it('4 套装效果可解析，英雄意志标记致命伤害保底', () => {
    const effects = [1, 2, 3, 4].map((id) => getEquipmentSetEffect(tables, id));
    expect(effects[0]?.flatBonuses).toEqual([{ stat: 'ATK', value: 300 }]);
    expect(effects[0]?.percentageBonuses.critRateBonus).toBe(0.1);
    expect(effects[2]?.percentageBonuses.dmgReduction).toBe(0.1);
    expect(effects[3]?.heroicWill).toBe(true);
    expect(effects[3]?.name).toBe('英雄意志');
  });

  it('4 件同套才激活；3 件不激活', () => {
    const three = computeEquipmentSetActivation(tables, [1, 1, 1, 2]);
    expect(three.activeSetIds).toEqual([]);
    const four = computeEquipmentSetActivation(tables, [4, 4, 4, 4, 1, 1]);
    expect(four.activeSetIds).toEqual([4]);
    expect(four.counts['4']).toBe(4);
    expect(four.effects[0]?.heroicWill).toBe(true);
  });

  it('特技按权重确定性抽取且同一 random 结果一致', () => {
    const first = rollEquipmentSpeciality(tables, 1, 0);
    const second = rollEquipmentSpeciality(tables, 1, 0);
    expect(first).toEqual(second);
    expect(first?.idequipment_type).toBe(1);
    const last = rollEquipmentSpeciality(tables, 1, 0.999999);
    expect(last?.idequipment_type).toBe(1);
    expect(first?.idspeciality).not.toBe(last?.idspeciality);
    const resolved = resolveEquipmentSpecialities(tables, [5001, 5002]);
    expect(resolved.map((r) => r.specialityId)).toEqual([5001, 5002]);
    expect(resolved[0]?.ratio).toBe(2000);
  });

  it('英雄意志在战斗伤害结算中首次致命保底 1 HP，第二次致命正常击杀', () => {
    const unit: BattleUnitState = {
      id: 'hero_1',
      side: 'PLAYER',
      slot: 0,
      name: 'test',
      maxHp: 100,
      hp: 100,
      atk: 10,
      def: 0,
      speed: 1,
      critRate: 0,
      critDamage: 1.5,
      blockRate: 0,
      dodgeRate: 0,
      hitRate: 0,
      critResist: 0,
      counterRate: 0,
      dmgBonus: 0,
      dmgReduction: 0,
      initRage: 0,
      rage: 0,
      alive: true,
      buffs: [],
      normalSkill: { id: 's', name: 's', type: 'NORMAL', range: 'SINGLE_FRONT', damageType: 'PHYSICAL', multiplier: 1, rageCost: 0, rageGainOnHit: 0, effects: [], description: '' },
      passiveSkills: [],
      specialities: [],
      reviveTriggered: false,
      fatalGuardOnce: true,
      fatalGuardUsed: false,
    };
    const first = absorbAndApplyDamage(unit, 500);
    expect(first.killed).toBe(false);
    expect(unit.alive).toBe(true);
    expect(unit.hp).toBe(1);
    expect(first.hpDamage).toBe(99);
    const second = absorbAndApplyDamage(unit, 500);
    expect(second.killed).toBe(true);
    expect(unit.alive).toBe(false);
    expect(unit.hp).toBe(0);
  });
});

describe('WP10 玄铁炼化纯函数', () => {
  it('成本 = 价格 + 锁定位成本，等级映射偶数表等级；同 roll 结果完全一致', () => {
    const quote = getEquipmentForgeQuote(tables, { rank: 2, currentLevel: 0, lockCount: 1 });
    expect(quote.basePrice).toBe(2000);
    expect(quote.lockCost).toBe(400);
    expect(quote.copperCost).toBe(2400);
    expect(quote.expGain).toBe(20);
    expect(quote.successChance).toBeGreaterThan(0);
    expect(quote.successChance).toBeLessThanOrEqual(1);
    const success = resolveEquipmentForgeAttempt(tables, { rank: 2, currentLevel: 0, lockCount: 0, roll: 0 });
    expect(success.success).toBe(true);
    expect(success.newLevel).toBe(1);
    const fail = resolveEquipmentForgeAttempt(tables, { rank: 2, currentLevel: 0, lockCount: 0, roll: 0.9999 });
    expect(fail.success).toBe(false);
    expect(fail.newLevel).toBe(0);
    expect(fail.expAdded).toBe(20);
    const again = resolveEquipmentForgeAttempt(tables, { rank: 2, currentLevel: 0, lockCount: 0, roll: 0.9999 });
    expect(again).toEqual(fail);
  });
});

describe('WP10 护符开槽 / 神铸 / 兑换', () => {
  it('开槽成本、神铸升阶、兑换与拆解返还均来自配置表', () => {
    expect(getAmuletSlotOpenQuote(tables, 1)).toEqual({ socketIndex: 1, copper: 100, vipRequired: 1 });
    expect(getAmuletSlotOpenQuote(tables, 99)).toBeNull();
    const forge = getAmuletForgeQuote(tables, { templateId: 24, quality: 2, rank: 1 });
    expect(forge?.nextRank).toBe(2);
    expect(forge?.copper).toBe(200 * 50 * 2);
    expect(forge?.specialId).toBe(2);
    expect(forge?.specialEffectIds).toEqual([387, 403, 419, 435]);
    expect(getAmuletForgeQuote(tables, { templateId: 1, quality: 2, rank: 4 })).toBeNull();
    expect(getAmuletExchangeQuote(tables, 1)?.copper).toBe(200 * 100);
    expect(getAmuletDisassembleRefund(tables, 2)).toBe(200 * 20);
  });
});

describe('WP10 法宝升级 / 降级 / 继承 / 制衡', () => {
  it('升级成本、经验累加升阶、降级返还、继承与制衡成本可计算', () => {
    const upgrade = getArtifactUpgradeQuote(tables, 1);
    expect(upgrade).toMatchObject({ targetLevel: 2, copper: 100, spirit: 5, maxLevel: 40 });
    const exp = applyArtifactExp(tables, { level: 1, exp: 0, gain: 300 });
    expect(exp.level).toBe(3);
    expect(exp.exp).toBe(0);
    expect(exp.levelsGained).toBe(2);
    const down = getArtifactDowngradeQuote(tables, 5);
    expect(down?.targetLevel).toBe(4);
    expect(down?.refundCopper).toBe(300);
    expect(getArtifactDowngradeQuote(tables, 1)).toBeNull();
    expect(getArtifactInheritQuote(tables, 5)).toEqual({ copper: 2500, spirit: 250 });
    const zhiheng = getArtifactZhihengQuote(tables);
    expect(zhiheng?.gold).toBe(2000);
    expect(zhiheng?.cooldownMs).toBe(7_200_000);
  });
});

describe('WP10 宝石培养 / 拆解 / 套装', () => {
  it('经验阈值来自 gem_grows，培养与拆解确定性', () => {
    expect(getGemNextLevelExp(tables, 2, 1)).toBe(30);
    expect(getGemNextLevelExp(tables, 2, 10)).toBe(0);
    expect(getGemTrainQuote(tables)).toMatchObject({ trainId: 1, copper: 500, expGain: 5 });
    const trained = applyGemExp(tables, { quality: 2, level: 1, exp: 25, gain: 5 });
    expect(trained.level).toBe(2);
    expect(trained.exp).toBe(0);
    expect(getGemDisassembleRefund(tables, 2, 2)).toBe(400);
  });

  it('宝石套装按颜色点数校验', () => {
    const suit = tables.gem_suits.find((row) => row.id === 1)!;
    const blueGem = tables.gem_templates.find((row) => row.id === 1)!;
    const yellowGem = tables.gem_templates.find((row) => row.color === 1)!;
    expect(doesGemSuitMatch(tables, suit, [{ templateId: blueGem.id, level: 4 }])).toBe(false);
    expect(
      doesGemSuitMatch(tables, suit, [
        { templateId: blueGem.id, level: 4 },
        { templateId: yellowGem.id, level: 1 },
      ]),
    ).toBe(true);
  });
});

describe('WP10 符石合成 / 快速升级 / 共鸣套装', () => {
  it('二合一升阶、快速升级累计成本与共鸣套装激活', () => {
    const fuse = getRuneFuseQuote(tables, { runeType: 1, rank: 1 });
    expect(fuse).toMatchObject({ targetRank: 2, targetTemplateId: 2, copper: 1000, spirit: 100 });
    expect(getRuneFuseQuote(tables, { runeType: 1, rank: 10 })).toBeNull();
    const rapid = getRuneRapidUpQuote(tables, { runeType: 1, rank: 1, targetRank: 3 });
    expect(rapid?.copper).toBe(2500);
    expect(rapid?.spirit).toBe(250);
    expect(rapid?.targetTemplateId).toBe(3);
    const active = resolveActiveWp10RuneSet(tables, [
      { runeType: 1, rank: 5 },
      { runeType: 2, rank: 5 },
      { runeType: 3, rank: 5 },
    ]);
    expect(active?.set.id).toBe(1);
    const higher = resolveActiveWp10RuneSet(
      tables,
      Array.from({ length: 8 }, (_, index) => ({ runeType: (index % 9) + 1, rank: 10 })),
    );
    expect(higher?.set.id).toBe(6);
  });
});

describe('WP10 1,200 节点科技树', () => {
  it('按 3 条分支懒加载节点并返回分页节点与前置关系', () => {
    const branches = listTechBranches(tables);
    expect(branches.map((b) => b.branch)).toEqual([2, 4, 6]);
    expect(branches.map((b) => b.nodeCount)).toEqual([150, 150, 900]);
    const page = buildTechBranch(tables, { branch: 2, offset: 0, limit: 10 });
    expect(page.total).toBe(150);
    expect(page.nodes).toHaveLength(10);
    expect(page.nodes[0]).toMatchObject({ id: 1, uiId: 2, branch: 2, maxLevel: 2 });
    expect(getTechNodePrerequisiteIds(tables, 2)).toContain(1);
    const branch6 = buildTechBranch(tables, { branch: 6, offset: 880, limit: 60 });
    expect(branch6.nodes).toHaveLength(20);
  });

  it('前置校验、升级成本、属性加成聚合与队列报价', () => {
    const blocked = checkTechNodeUpgrade(tables, { nodeId: 2, techLevels: {}, playerLevel: 200 });
    expect(blocked.ok).toBe(false);
    if (!blocked.ok) {
      expect(blocked.reason).toBe('PREREQUISITE');
      expect(blocked.missingPrerequisiteIds).toEqual([1]);
    }
    const ok = checkTechNodeUpgrade(tables, { nodeId: 2, techLevels: { '1': 1 }, playerLevel: 200 });
    expect(ok.ok).toBe(true);
    if (ok.ok) {
      expect(ok.cost).toEqual({ copper: 10000, spirit: 0 });
      expect(ok.cdTimeSec).toBe(600);
    }
    const low = checkTechNodeUpgrade(tables, { nodeId: 1, techLevels: {}, playerLevel: 1 });
    // 节点 1 在 pkl 中没有 reqlevel 门槛，1 级玩家可以研究
    expect(low.ok).toBe(true);
    const bonuses = computeTechTreeBonuses(tables, { '1': 2 });
    expect(bonuses.totalLevels).toBe(2);
    expect(bonuses.percentage.atkPct).toBeCloseTo(0.08, 6);
    expect(getTechQueueBuyQuote(tables, 0)?.gold).toBe(200);
    expect(getTechQueueBuyQuote(tables, 4)).toBeNull();
    expect(getTechCdClearQuote(tables, 2)?.gold).toBe(10);
  });
});

describe('WP10 法宝自身词条属性（S0-2 战力单一管道）', () => {
  it('神机锦囊（模板 1）逐级词条：特殊效果 ID 忽略，攻击/防御/功法/命中/闪避/暴击按累加口径落位', () => {
    const l1 = getArtifactAttributeBonuses(tables, 1, 1);
    // 1 级只有 spec1=4076（特殊效果 ID）→ 无数值加成
    expect(l1.totals).toEqual({ spec1: 4076 });
    expect(l1.flatBonuses).toEqual([]);
    expect(l1.percentageBonuses).toMatchObject({
      hpPct: 0,
      atkPct: 0,
      defPct: 0,
      critRateBonus: 0,
      dodgeRateBonus: 0,
      dmgBonus: 0,
      dmgReduction: 0,
    });

    const l2 = getArtifactAttributeBonuses(tables, 1, 2);
    expect(l2.flatBonuses).toEqual([{ stat: 'ATK', value: 400 }]);

    const l3 = getArtifactAttributeBonuses(tables, 1, 3);
    expect(l3.flatBonuses).toEqual([
      { stat: 'ATK', value: 400 },
      { stat: 'DEF', value: 400 },
    ]);

    const l4 = getArtifactAttributeBonuses(tables, 1, 4);
    expect(l4.flatBonuses).toEqual([
      { stat: 'ATK', value: 800 }, // spec_attack 400 + spec_spell 400
      { stat: 'DEF', value: 400 },
    ]);

    const l5 = getArtifactAttributeBonuses(tables, 1, 5);
    expect(l5.percentageBonuses.critRateBonus).toBeCloseTo(0.1, 6);
    expect(l5.percentageBonuses.dodgeRateBonus ?? 0).toBe(0);

    const l7 = getArtifactAttributeBonuses(tables, 1, 7);
    expect(l7.flatBonuses).toEqual([
      { stat: 'ATK', value: 800 },
      { stat: 'DEF', value: 400 },
    ]);
    expect(l7.percentageBonuses.critRateBonus).toBeCloseTo(0.2, 6); // hit 10 + crit 10
    expect(l7.percentageBonuses.dodgeRateBonus).toBeCloseTo(0.1, 6);
    expect(l7.percentageBonuses.atkPct ?? 0).toBe(0);
    expect(l7.percentageBonuses.defPct ?? 0).toBe(0);
    expect(l7.percentageBonuses.hpPct ?? 0).toBe(0);

    // 8 级新增行仍是 spec1 特殊效果 ID → 数值不变；超过最高词条等级后保持不变
    const l8 = getArtifactAttributeBonuses(tables, 1, 8);
    expect(l8.flatBonuses).toEqual(l7.flatBonuses);
    expect(l8.percentageBonuses).toEqual(l7.percentageBonuses);
    const l16 = getArtifactAttributeBonuses(tables, 1, 16);
    expect(l16.flatBonuses).toEqual(l7.flatBonuses);
    expect(l16.percentageBonuses).toEqual(l7.percentageBonuses);
  });

  it('确定性、等级下限、未知模板与减伤上限', () => {
    // 同输入两次调用结果完全一致
    expect(getArtifactAttributeBonuses(tables, 2, 24)).toEqual(getArtifactAttributeBonuses(tables, 2, 24));
    // 等级 < 1 视为 1 级
    expect(getArtifactAttributeBonuses(tables, 1, 0)).toEqual(getArtifactAttributeBonuses(tables, 1, 1));
    // 未知模板 → 全零
    const unknown = getArtifactAttributeBonuses(tables, 99999, 40);
    expect(unknown.flatBonuses).toEqual([]);
    expect(unknown.totals).toEqual({});
    // 减伤词条受 MAX_DAMAGE_REDUCTION(0.95) 上限约束（模板 106 两条词条轨在 40 级累计远超 100%）
    expect(getArtifactAttributeBonuses(tables, 106, 40).percentageBonuses.dmgReduction).toBe(0.95);
  });
});

describe('WP10 护符自身神铸特技（S0-1 战力单一管道）', () => {
  it('瑞凤神符（模板 24）各特技线按当前阶位取 idsuit_effectN 对应的 gem_suits 词条', () => {
    // 特技 2 = 极效英勇线：120 / 160 / 200 / 240 → critDamageBonus 1.2 / 1.6 / 2.0 / 2.4
    expect(getAmuletAttributeBonuses(tables, { templateId: 24, rank: 1, specialId: 2 })).toMatchObject({
      effectId: 387,
      propertyName: 'spec_heroic',
      propertyValue: 120,
      flatBonuses: [],
    });
    expect(getAmuletAttributeBonuses(tables, { templateId: 24, rank: 2, specialId: 2 }).percentageBonuses.critDamageBonus).toBeCloseTo(1.6, 6);
    expect(getAmuletAttributeBonuses(tables, { templateId: 24, rank: 3, specialId: 2 }).percentageBonuses.critDamageBonus).toBeCloseTo(2.0, 6);
    expect(getAmuletAttributeBonuses(tables, { templateId: 24, rank: 4, specialId: 2 }).percentageBonuses.critDamageBonus).toBeCloseTo(2.4, 6);

    // 特技 4 = 极效兵力线：800 / 1060 / 1320 / 1600 → HP 绝对值
    expect(getAmuletAttributeBonuses(tables, { templateId: 24, rank: 1, specialId: 4 })).toMatchObject({
      effectId: 554,
      flatBonuses: [{ stat: 'HP', value: 800 }],
    });
    expect(getAmuletAttributeBonuses(tables, { templateId: 24, rank: 4, specialId: 4 })).toMatchObject({
      effectId: 569,
      flatBonuses: [{ stat: 'HP', value: 1600 }],
    });

    // 特技 5 = 极效法力线：800 / 1060 / 1320 / 1600 → ATK 绝对值
    expect(getAmuletAttributeBonuses(tables, { templateId: 24, rank: 4, specialId: 5 })).toMatchObject({
      effectId: 446,
      propertyName: 'spec_spell',
      flatBonuses: [{ stat: 'ATK', value: 1600 }],
    });

    // 特技 3 = 极效闪避线（5 / 7 / 9 / 10）与特技 7 = 极效命中线（10 / 10 / 17 / 20）、特技 8 = 极效抵挡线（10 / 13 / 17 / 20）
    expect(getAmuletAttributeBonuses(tables, { templateId: 24, rank: 3, specialId: 3 }).percentageBonuses.dodgeRateBonus).toBeCloseTo(0.09, 6);
    expect(getAmuletAttributeBonuses(tables, { templateId: 24, rank: 4, specialId: 7 }).percentageBonuses.critRateBonus).toBeCloseTo(0.2, 6);
    expect(getAmuletAttributeBonuses(tables, { templateId: 24, rank: 4, specialId: 8 }).percentageBonuses.blockRateBonus).toBeCloseTo(0.2, 6);

    // 特技 1 = 极效韧性线、特技 6 = 极效先攻线：引擎无对应字段 → 显式忽略，不产生任何加成
    const resilience = getAmuletAttributeBonuses(tables, { templateId: 24, rank: 4, specialId: 1 });
    expect(resilience.effectId).toBe(436);
    expect(resilience.flatBonuses).toEqual([]);
    expect(resilience.percentageBonuses).toMatchObject({ dmgReduction: 0, hpPct: 0, atkPct: 0, critRateBonus: 0 });
    const initiative = getAmuletAttributeBonuses(tables, { templateId: 24, rank: 4, specialId: 6 });
    expect(initiative.effectId).toBe(439);
    expect(initiative.flatBonuses).toEqual([]);
    expect(initiative.percentageBonuses.speedPct ?? 0).toBe(0);
  });

  it('未神铸 / 无效特技 / 非瑞凤神符模板不给自身属性；阶位越界按边界取值；结果确定', () => {
    // 未神铸（specialId 为空）→ 无自身属性
    const unfortged = getAmuletAttributeBonuses(tables, { templateId: 24, rank: 1, specialId: null });
    expect(unfortged).toMatchObject({ effectId: null, flatBonuses: [] });
    expect(unfortged.percentageBonuses).toMatchObject({ critDamageBonus: 0, dmgBonus: 0 });
    // 特技行只属于瑞凤神符（模板 24）：其它模板即便传入 specialId 也不生效
    expect(getAmuletAttributeBonuses(tables, { templateId: 4, rank: 2, specialId: 2 }).effectId).toBeNull();
    // 不存在的特技行 → 无
    expect(getAmuletAttributeBonuses(tables, { templateId: 24, rank: 2, specialId: 99 }).effectId).toBeNull();
    // 阶位越界：0 视为 1 阶；9 按最高阶 4 取值
    expect(getAmuletAttributeBonuses(tables, { templateId: 24, rank: 0, specialId: 2 })).toEqual(
      getAmuletAttributeBonuses(tables, { templateId: 24, rank: 1, specialId: 2 }),
    );
    expect(getAmuletAttributeBonuses(tables, { templateId: 24, rank: 9, specialId: 2 })).toEqual(
      getAmuletAttributeBonuses(tables, { templateId: 24, rank: 4, specialId: 2 }),
    );
    // 确定性
    expect(getAmuletAttributeBonuses(tables, { templateId: 24, rank: 4, specialId: 4 })).toEqual(
      getAmuletAttributeBonuses(tables, { templateId: 24, rank: 4, specialId: 4 }),
    );
  });
});
