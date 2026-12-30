import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  WP12_TABLE_NAMES,
  ORIGINAL_TREASURE_REWARD_SPECS,
  RewardSchema,
  Wp12ContentFileSchema,
  calcAreaPatrolBonus,
  calcBuildingBuildCost,
  calcBuildingUpgrade,
  calcFlipBuyCost,
  calcHarvestCooldownSec,
  calcPatrolReward,
  calcProduceOutcome,
  calcPuzzleDrawCost,
  evaluateCodexDraw,
  evaluateWp12Formula,
  grantOriginalTreasure,
  isPatrolEventSupported,
  listCityEventBranches,
  mergeRewardBundles,
  pickCityEvent,
  pickInteractDrop,
  pickPatrolEvent,
  recommendGrowthGuides,
  resolveCityEventOutcome,
  resolveCodexRewardTiers,
  resolveLevelStoryUnlocks,
  resolveOriginalTreasureReward,
  resolveSpecialCardDraw,
  resolveStoryTriggerAdvance,
  resolveUnlockTips,
  rotateQuotes,
  buildBattleGuides,
  buildGrowthGuideViews,
  calcInteractDropBundle,
  type Wp12ContentFile,
} from '../index.js';

const here = dirname(fileURLToPath(import.meta.url));
const SEED_PATH = resolve(here, '../../../../data/tables/seed/wp12-content.json');
const raw = JSON.parse(readFileSync(SEED_PATH, 'utf8')) as unknown;
const file = Wp12ContentFileSchema.parse(raw);
const kinds = file.treasureKinds;

describe('WP12 种子文件：42 表原版提取产物 Zod 校验', () => {
  it('42 张 WP12 原表全部存在、无缺失且行数与计划一致', () => {
    expect(Object.keys(file.meta.tableCounts).sort()).toEqual([...WP12_TABLE_NAMES].sort());
    expect(file.meta.missing).toEqual([]);
    const counts = file.meta.tableCounts;
    expect(counts.buildings).toBe(147);
    expect(counts.puzzle_params).toBe(1);
    expect(counts.puzzle_templates).toBe(44);
    expect(counts.puzzle_treasures).toBe(7);
    expect(counts.new_system_tips).toBe(24);
    expect(counts.new_system_tip_icons).toBe(14);
    expect(counts.newbie_helps).toBe(24);
    expect(counts.quotes).toBe(49);
    expect(counts.newhints).toBe(8);
    expect(counts.scenario_triggers).toBe(11);
    expect(counts.scenario_types).toBe(4);
    expect(counts.scenarios).toBe(919);
    expect(counts.scenario_sections).toBe(4245);
    expect(counts.patrol_events).toBe(13);
    expect(counts.area_patrol_bonuss).toBe(6);
    expect(counts.managather_specialcardss).toBe(10);
    expect(counts.city_events).toBe(45);
    expect(counts.city_event_branchs).toBe(110);
    expect(counts.city_event_results).toBe(94);
    expect(counts.city_event_rewards).toBe(117);
    expect(counts.city_event_stages).toBe(49);
    expect(counts.city_event_building_distributes).toBe(15);
    expect(counts.building_areas).toBe(5);
    expect(counts.building_islands).toBe(35);
    expect(counts.building_floors).toBe(14);
    expect(counts.building_defaults).toBe(14);
    expect(counts.building_types).toBe(12);
    expect(counts.building_upgrades).toBe(84);
    expect(counts.building_products).toBe(45);
    expect(counts.building_havest_treasures).toBe(120);
    expect(counts.building_drawing_drops).toBe(280);
    expect(counts.building_interact_drops).toBe(28);
    expect(counts.building_monsters).toBe(5);
    expect(counts.building_monster_types).toBe(4);
    expect(counts.monster_walk_routes).toBe(8);
    expect(counts.building_backups).toBe(18);
    expect(counts.building_advances).toBe(7);
    expect(counts.building_returns).toBe(7);
    expect(counts.building_unique_drawings).toBe(7);
    expect(counts.building_quests).toBe(14);
    expect(counts.building_havests).toBe(119);
  });

  it('稀疏占位行被跳过并记账：9 张特殊牌 / 4 条城市事件参数 / 118 条收获配置', () => {
    expect(file.meta.skippedRows.managather_specialcardss).toBe(1);
    expect(file.meta.skippedRows.city_event_params).toBe(1);
    expect(file.meta.skippedRows.building_havests).toBe(1);
    expect(file.patrol.specialCards).toHaveLength(9);
    expect(file.city.cityEventParams).toHaveLength(4);
    expect(file.city.harvests).toHaveLength(118);
  });

  it('派生内容：78 段触发器绑定、11 类触发器、18 条等级剧情、9 条翻牌卡、7 条珍宝奖励', () => {
    expect(file.storyTriggers.triggers.map((t) => t.type)).toEqual([
      'button',
      'tutorial',
      'wiki',
      'guide',
      'quest',
      'formation',
      'formation_loc',
      'button_system',
      'newbie',
      'button_function',
      'activity',
    ]);
    expect(file.storyTriggers.sectionBindings).toHaveLength(78);
    expect(file.storyTriggers.levelScenarios).toHaveLength(18);
    expect(file.patrol.specialCards).toHaveLength(9);
    expect(file.treasureCodex.templates).toHaveLength(44);
    for (const tpl of file.treasureCodex.templates) {
      expect(tpl.displayName, `template #${tpl.id} 缺少 displayName`).toBeTruthy();
      expect(tpl.iconKind, `template #${tpl.id} 缺少 iconKind`).toBeTruthy();
      expect(tpl.iconKey, `template #${tpl.id} 缺少 iconKey`).toBeTruthy();
    }
    expect(file.treasureCodex.treasures).toHaveLength(7);
    expect(file.guides.quotes).toHaveLength(49);
    expect(file.guides.newhints).toHaveLength(8);
    expect(file.city.buildings).toHaveLength(147);
    expect(file.city.interactDrops).toHaveLength(28);
    expect(file.city.cityEventDistributes).toHaveLength(15);
    expect(kinds.find((k) => k.id === 4)?.name).toBe('money');
    expect(kinds.find((k) => k.id === 36)?.name).toBe('artifact');
  });
});

describe('WP12 纯函数：公式与奖励映射', () => {
  it('安全公式求值覆盖原版 patrol 公式且不执行任意代码', () => {
    expect(evaluateWp12Formula('400+%l*200', 10)).toBe(2400);
    expect(evaluateWp12Formula('4+%l/25', 30)).toBe(5);
    expect(evaluateWp12Formula('2+%l/25', 100)).toBe(6);
    expect(evaluateWp12Formula('800+480*%l', 2)).toBe(1760);
    expect(evaluateWp12Formula('1', 50)).toBe(1);
    expect(evaluateWp12Formula('(10+%l)*2', 5)).toBe(30);
    expect(evaluateWp12Formula('process.exit(1)', 10)).toBe(0);
    expect(evaluateWp12Formula('', 10)).toBe(0);
  });

  it('原版 treasure_type 映射：基础资源、原版钱包、背包道具与扩展活动资源全部真实入账', () => {
    expect(grantOriginalTreasure(kinds, 4, 2000)).toEqual({
      rewards: [{ type: 'COPPER', amount: 2000 }],
      unmapped: [],
    });
    expect(grantOriginalTreasure(kinds, 5, 400).rewards).toEqual([{ type: 'SPIRIT', amount: 400 }]);
    expect(grantOriginalTreasure(kinds, 8, 2000).rewards).toEqual([{ type: 'PLAYER_EXP', amount: 2000 }]);
    const enchant = grantOriginalTreasure(kinds, 10, 20);
    expect(enchant).toEqual({
      rewards: [{ type: 'ITEM', itemId: 'item_mat_enhance_stone', amount: 20 }],
      unmapped: [],
    });
    expect(grantOriginalTreasure(kinds, 6, 50).rewards).toEqual([
      { type: 'CURRENCY', currencyId: 'practice', currencyLabel: '战魂', amount: 50 },
    ]);
    // ref: docs/REMAINING-PARITY-AND-BACKLOG-v2.md §4.2 / PremiumUI.cs `_Treasure.make` 255 为空奖励哨兵：不发任何道具
    expect(grantOriginalTreasure(kinds, 255, 99)).toEqual({ rewards: [], unmapped: [] });
    expect(resolveOriginalTreasureReward(255, 99)).toBeNull();
    for (const id of Array.from({ length: 99 }, (_, index) => index + 1)) {
      expect(ORIGINAL_TREASURE_REWARD_SPECS[id], `treasure type ${id}`).toBeDefined();
    }
    expect(ORIGINAL_TREASURE_REWARD_SPECS[254]).toMatchObject({
      type: 'PROGRESS',
      currencyId: 'premium_quest_progress',
    });
    expect(resolveOriginalTreasureReward(254, 14)).toBeNull();
    expect(() => grantOriginalTreasure(kinds, 254, 14)).toThrow('只读进度键');
    expect(resolveOriginalTreasureReward(9999, 1)).toBeNull();
    expect(() => grantOriginalTreasure(kinds, 9999, 1)).toThrow('尚未映射');
    expect(
      RewardSchema.parse({
        type: 'CURRENCY',
        currencyId: 'reputation',
        currencyLabel: '声望',
        amount: 12,
      }),
    ).toEqual({ type: 'CURRENCY', currencyId: 'reputation', currencyLabel: '声望', amount: 12 });
    expect(RewardSchema.safeParse({ type: 'CURRENCY', amount: 12 }).success).toBe(false);
    expect(
      RewardSchema.safeParse({ type: 'COPPER', currencyId: 'reputation', amount: 12 }).success,
    ).toBe(false);

    const merged = mergeRewardBundles([
      { rewards: [{ type: 'COPPER', amount: 100 }], unmapped: [] },
      {
        rewards: [
          { type: 'COPPER', amount: 50 },
          { type: 'SPIRIT', amount: 5 },
          { type: 'CURRENCY', currencyId: 'reputation', currencyLabel: '声望', amount: 7 },
        ],
        unmapped: [],
      },
      {
        rewards: [{ type: 'CURRENCY', currencyId: 'reputation', currencyLabel: '声望', amount: 3 }],
        unmapped: [],
      },
    ]);
    expect(merged.rewards).toEqual([
      { type: 'COPPER', amount: 150 },
      { type: 'SPIRIT', amount: 5 },
      { type: 'CURRENCY', currencyId: 'reputation', currencyLabel: '声望', amount: 10 },
    ]);
  });
});

describe('WP12 纯函数：图鉴 / 拼图 / 引导', () => {
  const params = file.treasureCodex.params!;
  const templates = file.treasureCodex.templates;

  it('拼图抽卡成本、权重抽取、满片后重复不再加片，集齐后解锁图鉴', () => {
    expect(calcPuzzleDrawCost(params, 'COPPER')).toBe(200000);
    expect(calcPuzzleDrawCost(params, 'GOLD')).toBe(200);
    const first = evaluateCodexDraw(templates, {}, undefined, 0.42);
    expect(first).not.toBeNull();
    expect(first!.pieces).toBe(1);
    expect(first!.unlockedNow).toBe(first!.template.size === 1);

    const target = templates[0]!;
    const owned = { [String(target.id)]: target.size };
    const dup = evaluateCodexDraw(templates, owned, target.id, 0);
    expect(dup).toMatchObject({ pieces: target.size, duplicate: true, unlockedNow: false });

    const near = { [String(target.id)]: target.size - 1 };
    const fin = evaluateCodexDraw(templates, near, target.id, 0);
    expect(fin).toMatchObject({ pieces: target.size, unlockedNow: true, duplicate: false });
  });

  it('图鉴珍宝按完成数逐档解锁且已领取不可再领', () => {
    const tiers = resolveCodexRewardTiers(file.treasureCodex.treasures, 2, [1]);
    expect(tiers.map((t) => t.unlocked)).toEqual([true, true, false, false, false, false, false]);
    expect(tiers[0]!.claimed).toBe(true);
    expect(tiers[1]!.claimed).toBe(false);
  });

  it('解锁预告：按等级区分已解锁/下一解锁，并附带 tipType 对应图标', () => {
    const { tips, nextTip } = resolveUnlockTips(file.guides.systemTips, file.guides.tipIcons, 6, [1]);
    expect(tips).toHaveLength(24);
    expect(tips.filter((t) => t.unlocked).every((t) => t.level <= 6)).toBe(true);
    expect(nextTip?.level).toBe(7);
    expect(tips.find((t) => t.id === 1)?.seen).toBe(true);
    expect(tips.find((t) => t.id === 2)?.icon).toBe('army_spirit');
    expect(resolveUnlockTips(file.guides.systemTips, [], 999, []).nextTip).toBeNull();
  });

  it('变强指引：24 条全部映射目标模块，战败短板推荐优先装备/星灵', () => {
    const views = buildGrowthGuideViews(file.guides.newbieHelps);
    expect(views).toHaveLength(24);
    expect(views.every((v) => v.targetModal.length > 0 && v.targetLabel.length > 0)).toBe(true);
    const equip = recommendGrowthGuides(file.guides.newbieHelps, { weakest: 'EQUIPMENT' });
    expect(equip).toHaveLength(4);
    expect(['equipment', 'roster', 'formation']).toContain(
      buildGrowthGuideViews([equip[0]!])[0]!.targetModal,
    );
    const growth = recommendGrowthGuides(file.guides.newbieHelps, { weakest: 'GROWTH' });
    expect(buildGrowthGuideViews([growth[0]!])[0]!.targetModal).toBe('growth');
  });

  it('名言轮播确定性与战斗内引导抽取（教程/引导/新手/百科触发器）', () => {
    const a = rotateQuotes(file.guides.quotes, 123456);
    const b = rotateQuotes(file.guides.quotes, 123456);
    expect(a).toEqual(b);
    expect(a).not.toBeNull();
    expect(file.guides.quotes).toContainEqual(a);
    const guides = buildBattleGuides(file.storyTriggers.sectionBindings, '云策');
    expect(guides.length).toBeGreaterThan(0);
    expect(guides.every((g) => g.text.length > 0)).toBe(true);
    expect(guides.some((g) => g.text.includes('#me'))).toBe(false);
  });
});

describe('WP12 纯函数：剧情触发器 / 主城 / 事件 / 巡查 / 翻牌 / 好友', () => {
  it('剧情触发器：按 11 类匹配 78 段绑定，999 级占位不触发', () => {
    const binding = file.storyTriggers.sectionBindings.find((b) =>
      b.triggers.some((t) => t.triggerType === 'button' && t.triggerKey === '37'),
    );
    expect(binding).toBeDefined();
    const match = resolveStoryTriggerAdvance(file.storyTriggers.sectionBindings, 'button', '37');
    expect(match.sectionIds).toContain(binding!.sectionId);
    expect(match.scenarioIds).toContain(binding!.scenarioId);
    expect(resolveStoryTriggerAdvance(file.storyTriggers.sectionBindings, 'button', 'no-such-key')).toEqual({
      sectionIds: [],
      scenarioIds: [],
    });
    expect(resolveLevelStoryUnlocks(file.storyTriggers.levelScenarios, 29)).toEqual([]);
    expect(resolveLevelStoryUnlocks(file.storyTriggers.levelScenarios, 36).map((s) => s.level)).toEqual([30, 35]);
    expect(resolveLevelStoryUnlocks(file.storyTriggers.levelScenarios, 999).every((s) => s.level < 999)).toBe(true);
  });

  it('主城建筑：建造成本/升级档位/产出映射/收获冷却', () => {
    const upgrades = file.city.upgrades;
    const target = upgrades.find((u) => u.idBuilding === 16 && u.level === 1)!;
    expect(calcBuildingBuildCost(upgrades, 16)).toBe(target.upgradeCost);
    const plan = calcBuildingUpgrade(upgrades, 16, 1);
    expect(plan).toEqual({ nextLevel: 2, cost: 8000, timeSec: 1800, productAddition: 40 });
    expect(calcBuildingUpgrade(upgrades, 16, 7)).toBeNull();

    const product = file.city.products.find((p) => p.id === 1)!;
    const outcome = calcProduceOutcome(product);
    expect(outcome.manaCost).toBe(80);
    expect(outcome.rewards).toEqual([{ type: 'COPPER', amount: 10000 }]);
    expect(outcome.durationMs).toBe(1_200_000);
    const enchantProduct = file.city.products.find((p) => p.id === 5)!;
    expect(calcProduceOutcome(enchantProduct).rewards).toEqual([
      { type: 'ITEM', itemId: 'item_mat_enhance_stone', amount: 15 },
    ]);
    expect(calcHarvestCooldownSec(file.city.harvests)).toBe(10);
  });

  it('城市事件：3 阶段问题事件按累计分档位产出原版结果（6→3 / 12→6 / 10→5）', () => {
    const stages = file.city.cityEventStages;
    const branches = file.city.cityEventBranches;
    const results = file.city.cityEventResults;
    const base = { eventId: 7, stages, branches, results };
    expect(listCityEventBranches(branches, 7, 0).map((b) => b.id)).toEqual([13, 14, 15, 16]);
    expect(listCityEventBranches(branches, 7, 1).map((b) => b.id)).toEqual([17, 18, 19, 20]);
    expect(listCityEventBranches(branches, 7, 2).map((b) => b.id)).toEqual([21, 22, 23, 24]);

    const low = resolveCityEventOutcome({ ...base, chosenBranchIds: [13, 17, 21] });
    expect(low).toMatchObject({ stageCount: 3, completed: true, score: 6, resultScore: 3 });
    expect(low.result?.id).toBe(16);
    const mid = resolveCityEventOutcome({ ...base, chosenBranchIds: [14, 20, 21] });
    expect(mid.score).toBe(10);
    expect(mid.result?.score).toBe(5);
    const top = resolveCityEventOutcome({ ...base, chosenBranchIds: [14, 20, 22] });
    expect(top).toMatchObject({ score: 12, resultScore: 6 });
    expect(top.result?.id).toBe(13);
    const pending = resolveCityEventOutcome({ ...base, chosenBranchIds: [13] });
    expect(pending.completed).toBe(false);
    expect(pending.result).toBeNull();

    const picked = pickCityEvent(file.city.cityEvents, 0.37, { buildingGroup: 10 });
    expect(picked?.idBuilding).toBe(10);
  });

  it('巡查：按权重抽取并安全求值奖励（灵气=%l 公式 → SPIRIT）', () => {
    const event = file.patrol.events.find((e) => e.id === 1)!;
    const reward = calcPatrolReward(event, 1, 10);
    expect(reward).toEqual({
      awardKind: '灵气',
      formula: '400+%l*200',
      amount: 2400,
      bundle: { rewards: [{ type: 'SPIRIT', amount: 2400 }], unmapped: [] },
    });
    const unmapped = calcPatrolReward(event, 2, 10);
    expect(unmapped.bundle.rewards).toEqual([{ type: 'STAMINA', amount: 1 }]);
    const stone = file.patrol.events.find((e) => e.id === 2)!;
    expect(calcPatrolReward(stone, 1, 25).bundle.rewards).toEqual([
      { type: 'ITEM', itemId: 'item_mat_enhance_stone', amount: 5 },
    ]);
    // 原版已登记映射：国家威望 -> 19 (nation_reputation)，门派贡献 -> 23 (guild_contribution)
    const antique = file.patrol.events.find((e) => e.id === 5)!;
    expect(calcPatrolReward(antique, 2, 10).bundle.rewards).toEqual([
      { type: 'CURRENCY', currencyId: 'nation_reputation', currencyLabel: '军衔值', amount: 150 },
    ]);
    const godWealth = file.patrol.events.find((e) => e.id === 6)!;
    expect(calcPatrolReward(godWealth, 2, 10).bundle.rewards).toEqual([
      { type: 'CURRENCY', currencyId: 'guild_contribution', currencyLabel: '同盟贡献', amount: 300 },
    ]);
    // 原表无 weight 的黑市商人(id=10)不入随机池；特训符/黑市商人继续 fail-closed 抛 RangeError
    const merchant = file.patrol.events.find((e) => e.id === 10)!;
    expect(isPatrolEventSupported(merchant)).toBe(false);
    expect(pickPatrolEvent([merchant], 0.5)).toBeNull();
    expect(() => calcPatrolReward(merchant, 1, 10)).toThrow(RangeError);
    const samurai = file.patrol.events.find((e) => e.id === 12)!;
    expect(isPatrolEventSupported(samurai)).toBe(false);
    expect(() => calcPatrolReward(samurai, 1, 10)).toThrow(RangeError);
    expect(file.patrol.events.filter(isPatrolEventSupported).map((e) => e.id)).toEqual([
      1, 2, 4, 5, 6, 7, 9, 11, 13,
    ]);
    const picked = pickPatrolEvent(file.patrol.events, 0.5);
    expect(picked).not.toBeNull();
    const bonus = file.patrol.areaBonuses[0]!;
    expect(calcAreaPatrolBonus(bonus, 10)).toBe(bonus.baseValue + bonus.levelValue * 10);
  });

  it('翻牌：保底阈值 30/60/90 逐档掷概率，命中出特殊牌，不中落到最低档', () => {
    const cards = file.patrol.specialCards;
    expect(calcFlipBuyCost(0)).toBe(2000);
    expect(calcFlipBuyCost(2)).toBe(6000);
    const lowRoll = resolveSpecialCardDraw(cards, 'mana', 30, 0.1, 10);
    expect(lowRoll).toMatchObject({ tier: 1, special: true, value: 1 });
    expect(lowRoll?.bundle.rewards).toEqual([{ type: 'SPIRIT', amount: 1 }]);
    const miss = resolveSpecialCardDraw(cards, 'mana', 30, 0.9, 10);
    expect(miss).toMatchObject({ tier: 1, special: false });
    const top = resolveSpecialCardDraw(cards, 'mana', 90, 0.1, 10);
    expect(top).toMatchObject({ tier: 3, special: true, value: 5 });
    const money = resolveSpecialCardDraw(cards, 'money', 60, 0.1, 10);
    expect(money).toMatchObject({ tier: 2, special: true });
    expect(money?.bundle.rewards[0]?.type).toBe('COPPER');
    const none = resolveSpecialCardDraw(cards, 'mana', 10, 0.1, 10);
    expect(none).toMatchObject({ tier: 1, special: false });
    const enchant = resolveSpecialCardDraw(cards, 'enchant', 30, 0.1, 10);
    expect(enchant?.bundle.rewards).toEqual([
      { type: 'ITEM', itemId: 'item_mat_enhance_stone', amount: 5 },
    ]);
  });

  it('好友主城交互：按 ratio 权重抽取建筑掉落并映射奖励', () => {
    const drop = pickInteractDrop(file.city.interactDrops, 16, 0.1);
    expect(drop).not.toBeNull();
    expect(drop?.idBuilding).toBe(16);
    const bundle = calcInteractDropBundle(drop!, kinds);
    expect(bundle.rewards[0]?.type).toBe('COPPER');
    expect(pickInteractDrop(file.city.interactDrops, 99999, 0.5)).toBeNull();
  });
});
