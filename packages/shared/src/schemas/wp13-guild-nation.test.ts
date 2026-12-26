import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  WP13_BRAWL_ROUNDS,
  WP13_CRAFT_SIGN_MIN_LEVEL,
  Wp13CatalogSchema,
  Wp13CraftLegionSaveResponseSchema,
  Wp13CraftSignupResponseSchema,
  Wp13CraftSupportResponseSchema,
  Wp13CraftStateResponseSchema,
  arenaChestRewards,
  arenaChestTierForRank,
  assaultBattleCost,
  assaultHeroBattleCost,
  assaultMonsterScore,
  assaultMonsterTypeForBattle,
  assaultMonsterWave,
  assaultScoreTarget,
  assaultStaminaRegen,
  brawlRankForScore,
  brawlRoundScore,
  buildNationAdjacency,
  canSaveCraftLegion,
  craftSupportCraftType,
  guildLevelForExp,
  guildMemberCan,
  isNationBattleCard,
  isNationEventOpen,
  isCraftSignOpen,
  ladderScoreTier,
  NATION_RESOURCE_CAP,
  nationCardBattleModifiers,
  nationResourceIncome,
  nationMarchTime,
  pointRaceLevelForPoints,
  resolveNationBattle,
  selectCraftSupportBonus,
  teamfightBasecampCityId,
  teamfightCityGarrison,
  teamfightMinedResource,
  teamfightMineGatherSeconds,
  teamfightNormalizeEnum,
  teamfightSeasonKey,
  wp13DeterministicBattle,
} from '../index.js';

const here = dirname(fileURLToPath(import.meta.url));
const seedPath = resolve(here, '../../../../data/tables/seed/wp13-guild-nation.json');
const catalog = Wp13CatalogSchema.parse(JSON.parse(readFileSync(seedPath, 'utf8')) as unknown);

describe('WP13 提取配置契约', () => {
  it('覆盖核心表、47 城、81 预设将并显式记录缺失表', () => {
    expect(catalog.tables.guild_campaigns).toHaveLength(2);
    expect(catalog.tables.nation_city_templates).toHaveLength(47);
    expect(catalog.tables.nation_city_neighbors).toHaveLength(61);
    expect(catalog.tables.nation_card_templates).toHaveLength(13);
    expect(catalog.tables.preset_duel_generals).toHaveLength(81);
    expect(catalog.tables.arena_bonuss).toHaveLength(17);
    expect(catalog.tables.ladder_ranking_bonuss).toHaveLength(13);
    expect(catalog.tables.brawl_heartenings).toHaveLength(10);
    expect(catalog.tables.teamfight_city_templates).toHaveLength(47);
    expect(catalog.tables.assault_stronghold_levels).toHaveLength(10);
    expect(catalog.tables.rescue_quest_templates).toHaveLength(12);
    expect(catalog.tables.pointrace_bonuss).toHaveLength(14);
    expect(catalog.tables.pvp_points).toHaveLength(49);
    expect(catalog.meta.tableCounts).toMatchObject({
      preset_duel_generals: 81,
      nation_city_templates: 47,
      guild_exps: 11,
    });
    expect(catalog.meta.missing).toEqual(
      expect.arrayContaining([
        'nation_city_bonus',
        'ladder_gift',
        'assault_stronghold_mainchar',
        'craft_bonus_special',
        'craft_bonus_special_loop',
      ]),
    );
    expect(Object.keys(catalog.tables)).toHaveLength(92);
  });
});

describe('WP13 共享纯函数', () => {
  it('同盟经验、权限与科技需求保持确定性', () => {
    expect(guildLevelForExp(0, catalog.tables.guild_exps ?? [])).toMatchObject({
      level: 1,
      expToNext: 840,
    });
    expect(guildLevelForExp(840, catalog.tables.guild_exps ?? []).level).toBe(2);
    expect(guildLevelForExp(1680, catalog.tables.guild_exps ?? []).level).toBe(3);
    expect(guildMemberCan('MEMBER', 'DONATE')).toBe(true);
    expect(guildMemberCan('MEMBER', 'APPROVE')).toBe(false);
    expect(guildMemberCan('OFFICER', 'APPROVE')).toBe(true);
    expect(guildMemberCan('OFFICER', 'TRANSFER_LEADER')).toBe(false);
  });

  it('国战邻接图覆盖 47 城且同 seed 战斗结果一致', () => {
    const adjacency = buildNationAdjacency(catalog.tables.nation_city_neighbors ?? []);
    expect(adjacency.size).toBe(47);
    expect(nationMarchTime(1, 22, catalog.tables.nation_city_neighbors ?? [])).toBe(120);
    expect(nationMarchTime(1, 47, catalog.tables.nation_city_neighbors ?? [])).toBeNull();
    const a = resolveNationBattle({ attackPower: 1600, baseDefence: 50_000, seed: 12345 });
    const b = resolveNationBattle({ attackPower: 1600, baseDefence: 50_000, seed: 12345 });
    expect(a).toEqual(b);
    expect(a.won).toBe(true);
    expect(wp13DeterministicBattle({ attackPower: 100, defensePower: 100, seed: 1 })).toEqual(
      wp13DeterministicBattle({ attackPower: 100, defensePower: 100, seed: 1 }),
    );
  });

  it('国战军资产出、事件时段与 8 张计略卡效果遵循共享规则', () => {
    expect(nationResourceIncome(0, 120, 5 * 60_000)).toEqual({ resource: 600, gained: 600 });
    expect(nationResourceIncome(NATION_RESOURCE_CAP - 50, 120, 60_000)).toEqual({
      resource: NATION_RESOURCE_CAP,
      gained: 50,
    });
    expect(nationResourceIncome(100, 120, 59_999).gained).toBe(0);
    expect(isNationEventOpen(2, 2, 72_900)).toBe(true);
    expect(isNationEventOpen(2, 2, 80_100)).toBe(true);
    expect(isNationEventOpen(2, 3, 72_900)).toBe(false);
    expect(isNationEventOpen(2, 2, 72_899)).toBe(false);
    expect([1, 2, 3, 4, 5].every((cardId) => isNationBattleCard(cardId))).toBe(true);
    expect([6, 7, 8, 1000].some((cardId) => isNationBattleCard(cardId))).toBe(false);
    expect(nationCardBattleModifiers([1, 3, 4, 5])).toEqual({
      damageBonus: 0.35,
      guardLevelDelta: -6,
      guardStarDelta: -1,
      guardCountDelta: -1,
    });
  });

  it('天梯/乱斗/要塞/积分赛规则按配置投影', () => {
    expect(ladderScoreTier(0, catalog.tables.pvp_colors ?? [])).toMatchObject({ id: 1, minScore: 0, maxScore: 40 });
    expect(ladderScoreTier(250, catalog.tables.pvp_colors ?? [])).toMatchObject({ id: 4, minScore: 201 });
    expect(brawlRankForScore(0)).toBe(100);
    expect(brawlRankForScore(9000)).toBe(1);
    expect(WP13_BRAWL_ROUNDS).toBe(25);
    const score = brawlRoundScore({ won: true, streak: 3, heartenLevel: 2, roundNo: 5, seed: 17 });
    expect(score).toBeGreaterThan(100);
    expect(assaultScoreTarget(10)).toBe(30_000);
    const rates = catalog.tables.assault_stronghold_monster_rates ?? [];
    const monsters = catalog.tables.assault_stronghold_monsters ?? [];
    const levels = catalog.tables.assault_stronghold_levels ?? [];
    expect(assaultMonsterTypeForBattle(1, 30, 101, rates)).toBe(5);
    expect(assaultMonsterTypeForBattle(1, 30, 130, rates)).toBe(1);
    expect(assaultMonsterScore(1, 5, rates)).toBe(240);
    expect(assaultMonsterWave(1, monsters)).toBe(1);
    expect(assaultBattleCost(1, false, levels)).toBe(120);
    expect(assaultBattleCost(1, true, levels)).toBe(650);
    expect(assaultHeroBattleCost('GOD')).toBe(30);
    expect(assaultHeroBattleCost('RED')).toBe(25);
    expect(assaultHeroBattleCost('GOLD')).toBe(20);
    expect(assaultHeroBattleCost('PURPLE')).toBe(15);
    expect(assaultHeroBattleCost('BLUE')).toBe(10);
    expect(assaultStaminaRegen(2400, 0, 3_600_000)).toEqual({
      stamina: 2500,
      anchorMs: 3_600_000,
    });
    expect(assaultStaminaRegen(3500, 0, 2 * 3_600_000)).toEqual({
      stamina: 3600,
      anchorMs: 2 * 3_600_000,
    });
    expect(assaultStaminaRegen(100, 0, 3_600_000 - 1)).toEqual({
      stamina: 100,
      anchorMs: 0,
    });
    expect(pointRaceLevelForPoints(0)).toBe(1);
    expect(pointRaceLevelForPoints(1300)).toBe(14);
  });

  it('神将榜 17 档宝箱与 20 档挑战费用投影自真实表', () => {
    const tier = arenaChestTierForRank(1, catalog.tables.arena_bonuss ?? []);
    expect(tier).toMatchObject({ tierId: 1, name: '冠军宝箱', minRank: 1, maxRank: 1 });
    expect(arenaChestRewards(tier.row).length).toBeGreaterThan(0);
    expect(arenaChestTierForRank(500, catalog.tables.arena_bonuss ?? []).tierId).toBe(99);
    expect(arenaChestTierForRank(70_000, catalog.tables.arena_bonuss ?? []).tierId).toBe(101);
    expect(catalog.tables.buy_challenge_gold_costs).toHaveLength(20);
  });
});

describe('WP13 跨服配置响应契约', () => {
  it('争霸赛竞猜允许 openDay=0（原版表存在第 0 天开启项）', () => {
    const parsed = Wp13CraftStateResponseSchema.parse({
      times: [],
      bets: [{ id: 2, betType: 2, choiceCount: 16, openDay: 0 }],
      supportBonuses: [],
      shopItemCount: 0,
      craftGeneralCount: 0,
    });
    expect(parsed.bets[0]?.openDay).toBe(0);
  });

  it('团战模板的翻倍枚举、阵营大本营与矿场规则来自原版表', () => {
    const templates = catalog.tables.teamfight_city_templates ?? [];
    const red = teamfightBasecampCityId(2, templates);
    const blue = teamfightBasecampCityId(3, templates);
    expect(red).toBe(14);
    expect(blue).toBe(1);
    expect(teamfightNormalizeEnum(16)).toBe(8);
    expect(teamfightNormalizeEnum(6)).toBe(3);
    expect(teamfightCityGarrison(1)).toBe(3);
    expect(teamfightCityGarrison(7)).toBe(2);
    expect(teamfightCityGarrison(4)).toBe(1);
    const mines = catalog.tables.teamfight_mines ?? [];
    expect(teamfightMineGatherSeconds(mines, 1)).toBe(10);
    expect(teamfightMineGatherSeconds(mines, 2)).toBe(20);
    expect(teamfightMinedResource(3)).toBe(3);
    expect(teamfightSeasonKey(Date.UTC(2026, 11, 22, 8, 0, 0))).toBe('2026-W52');
  });

  it('争霸赛助威按原版状态、回合与最低够用等级选择加成', () => {
    const rows = (catalog.tables.craft_support_bonuss ?? []).map((row) => ({
      id: Number(row.id ?? 0),
      type: Number(row.type ?? 0),
      level: Number(row.level ?? 0),
      turn: Number(row.turn ?? 0),
      bonus: Number(row.bonus ?? 0),
      diamond: Number(row.diamond ?? 0),
    }));
    expect(craftSupportCraftType(1, 6)).toBe(1);
    expect(craftSupportCraftType(1, 12)).toBe(2);
    expect(craftSupportCraftType(3, 12)).toBe(3);
    expect(craftSupportCraftType(1, 2)).toBeNull();
    expect(selectCraftSupportBonus(rows, 1, 6, 0, 30)).toMatchObject({
      id: 1,
      level: 40,
      bonus: 20000,
    });
    expect(selectCraftSupportBonus(rows, 1, 12, 0, 30)).toMatchObject({
      id: 16,
      type: 2,
      level: 40,
      bonus: 20000,
    });
    expect(selectCraftSupportBonus(rows, 3, 6, 0, 65)).toMatchObject({
      id: 41,
      type: 3,
      level: 65535,
      bonus: 80000,
    });
    expect(selectCraftSupportBonus(rows, 1, 6, 5, 30)).toBeNull();
    expect(selectCraftSupportBonus(rows, 1, 2, 0, 30)).toBeNull();
  });

  it('争霸赛助威响应契约携带加成率、个人记录与榜单', () => {
    const state = Wp13CraftStateResponseSchema.parse({
      times: [],
      bets: [],
      supportBonuses: [],
      shopItemCount: 0,
      craftGeneralCount: 0,
      contexts: [
        {
          matchType: 1,
          status: 6,
          turn: 0,
          round: 0,
          craftType: 1,
          bonusId: null,
          bonus: 0,
          diamondBonus: 0,
          bonusRate: 0,
          canSupport: false,
        },
      ],
    });
    const parsed = Wp13CraftSupportResponseSchema.parse({
      operate: 'OK',
      support: {
        id: 'support:a:req-1',
        targetPlayerId: 'b',
        targetName: 'b',
        matchType: 1,
        craftType: 1,
        turn: 0,
        battleStatus: 6,
        moneyBonus: 20000,
        diamondBonus: 10,
        bonusRate: 2,
        supportedAt: 1,
      },
      state,
    });
    expect(parsed.support.bonusRate).toBe(2);
    expect(parsed.support.targetName).toBe('b');
  });

  it('争霸赛报名与保存阵容遵循原版阶段并携带战力快照', () => {
    expect(WP13_CRAFT_SIGN_MIN_LEVEL).toBe(40);
    expect(isCraftSignOpen(2)).toBe(true);
    expect(isCraftSignOpen(8)).toBe(true);
    expect(isCraftSignOpen(3)).toBe(false);
    expect(isCraftSignOpen(6)).toBe(false);
    expect(canSaveCraftLegion(2)).toBe(true);
    expect(canSaveCraftLegion(3)).toBe(true);
    expect(canSaveCraftLegion(8)).toBe(true);
    expect(canSaveCraftLegion(9)).toBe(true);
    expect(canSaveCraftLegion(6)).toBe(false);

    const state = Wp13CraftStateResponseSchema.parse({
      times: [],
      bets: [],
      supportBonuses: [],
      shopItemCount: 0,
      craftGeneralCount: 0,
      signups: [
        {
          matchType: 1,
          battleScore: 12000,
          battleInitiative: 320,
          generalCount: 1,
          signedAt: 1000,
          legionAt: 1000,
          formation: [{ slot: 0, heroId: 'hero-1' }],
        },
      ],
    });
    const signup = Wp13CraftSignupResponseSchema.parse({
      operate: 'OK',
      signed: true,
      seasonKey: '2026-W52',
      signup: state.signups![0],
      state,
    });
    expect(signup.signup.generalCount).toBe(1);
    const saved = Wp13CraftLegionSaveResponseSchema.parse({
      operate: 'OK',
      saved: true,
      seasonKey: '2026-W52',
      signup: state.signups![0],
      state,
    });
    expect(saved.signup.battleScore).toBe(12000);
  });
});
