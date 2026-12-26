import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  WP14B_MS_PER_DAY as MS_PER_DAY,
  FRIENDSHIP_CAP,
  Wp14bConfigSchema,
  advanceOnlineCounter,
  clampFriendship,
  elapsedDayNumber,
  extractEmoteIds,
  formatFlowerBroadcast,
  friendLotteryChestPoolWeights,
  makeRawReward,
  newYearWindow,
  pickByChance,
  pickFriendChestPoolLevel,
  pickFriendLotteryItem,
  wp14bPickWeightedIndex as pickWeightedIndex,
  rankPlayersByScore,
  rawRewardsToRewards,
  resolveCalendarEvents,
  resolveDailyRankingAward,
  resolveDailyRankingRequirement,
  resolveEventMultipliers,
  resolveEventWindows,
  resolveFlowerGift,
  resolveFriendChestProgress,
  resolveFriendLotteryProgress,
  resolveGoldConsumeLotteryProgress,
  resolveOnlineLotteryTemplates,
  resolveRankingScore,
  resolveRegisterWindow,
  returnGiftEligible,
  selectRegisterAwardTemplate,
  sevenDayUnlockedDay,
  validateChatContent,
  wp14bTableRowTotal,
} from '../index.js';

const here = dirname(fileURLToPath(import.meta.url));
const SEED = resolve(here, '../../../../data/tables/seed/wp14b-social-events.json');
const config = Wp14bConfigSchema.parse(JSON.parse(readFileSync(SEED, 'utf8')));
const tables = config.tables;

describe('WP14B 配置契约与幂等提取结果', () => {
  it('39 张表全部通过契约，行数/总行数/meta.missing 可审计', () => {
    expect(Object.keys(tables)).toHaveLength(39);
    expect(wp14bTableRowTotal(config)).toBe(1388);
    expect(config.meta.rowTotal).toBe(1388);
    expect(config.meta.tableCounts.friend_lottery_items).toBe(135);
    expect(config.meta.tableCounts.friend_lottery_chest_amounts).toBe(41);
    expect(config.meta.tableCounts.checkin_award_onces).toBe(150);
    expect(config.meta.tableCounts.everyday_logins).toBe(343);
    expect(config.meta.tableCounts.online_lottery_items).toBe(240);
    expect(config.meta.tableCounts.calendars).toBe(14);
    expect(config.meta.missing).toEqual([
      expect.objectContaining({ table: 'newbie_enchant_award' }),
    ]);
  });

  it('表情码/频道原始数据保持完整', () => {
    expect(tables.emote_codes.map((row) => row.id)).toContain(48);
    expect(tables.chat_channels.map((row) => row.type)).toEqual(
      expect.arrayContaining([2, 4, 6, 8, 10, 12, 14, 16, 18, 20]),
    );
  });
});

describe('WP14B 服务端时钟与活动倍率', () => {
  const wednesday = Date.UTC(2026, 11, 23, 0, 0, 0);

  it('event_timers 驱动每日窗口，周三 20:50 跨服战开启', () => {
    const brawl = resolveEventWindows(tables, wednesday + (19 * 60 + 55) * 60_000);
    expect(brawl.find((entry) => entry.key === 'brawl')?.open).toBe(true);
    expect(brawl.find((entry) => entry.key === 'seal_devil')?.open).toBe(true);

    const saleSeal = resolveEventWindows(tables, wednesday + (18 * 60 + 30) * 60_000);
    expect(saleSeal.find((entry) => entry.key === 'seal_devil')?.open).toBe(true);
    expect(saleSeal.find((entry) => entry.key === 'quiz')?.open).toBe(true);

    const war = resolveEventWindows(tables, wednesday + (20 * 60 + 50) * 60_000);
    expect(war.find((entry) => entry.key === 'seal_devil')?.open).toBe(false);
    expect(war.find((entry) => entry.key === 'cross_server_war')?.open).toBe(true);
  });

  it('封魔季 18:00–20:00 提供 50% 奖励倍率，周年日历年历生效', () => {
    const sealNow = wednesday + (18 * 60 + 30) * 60_000;
    expect(resolveEventMultipliers(tables, sealNow).sealDevilRewardPct).toBe(50);

    const firstAnniversary = tables.calendars.find((row) => row.anniversary !== undefined)!;
    const at = (firstAnniversary.anniversary ?? 0) * 1000 + 60_000;
    const events = resolveCalendarEvents(tables, at);
    expect(events.some((entry) => entry.key === 'anniversary' && entry.active)).toBe(true);
    expect(resolveEventMultipliers(tables, at).anniversary).toBe(2);
  });

  it('在线累计以权威时间推进、跨日清零并封顶单次增量', () => {
    const day1 = Date.UTC(2026, 11, 22, 0, 0, 0);
    const first = advanceOnlineCounter(null, day1);
    expect(first.seconds).toBe(0);
    const afterTenMinutes = advanceOnlineCounter(first, day1 + 10 * 60_000);
    expect(afterTenMinutes.seconds).toBe(600);
    const capped = advanceOnlineCounter(afterTenMinutes, day1 + 20 * 60 * 60_000);
    expect(capped.seconds).toBe(600 + 12 * 3600);
    const nextDay = advanceOnlineCounter(capped, day1 + MS_PER_DAY);
    expect(nextDay.seconds).toBe(0);
    expect(nextDay.dateKey).not.toBe(capped.dateKey);
  });

  it('新年签到窗口为 12/20–01/09 共 21 天，周年/签到跨年可计算', () => {
    expect(newYearWindow(Date.UTC(2026, 11, 20, 0, 0, 0))).toMatchObject({
      open: true,
      periodKey: 'newyear:2026',
      elapsedDay: 1,
    });
    expect(newYearWindow(Date.UTC(2027, 0, 9, 23, 59, 59)).elapsedDay).toBe(21);
    expect(newYearWindow(Date.UTC(2027, 0, 10, 0, 0, 0)).open).toBe(false);
    expect(newYearWindow(Date.UTC(2026, 5, 1)).open).toBe(false);
  });

  it('7 日、回归、注册窗口与等级门槛均由时间推导', () => {
    const created = Date.UTC(2026, 11, 1);
    expect(sevenDayUnlockedDay(created, created)).toBe(1);
    expect(sevenDayUnlockedDay(created, created + 2 * MS_PER_DAY + 1)).toBe(3);
    expect(sevenDayUnlockedDay(created, created + 99 * MS_PER_DAY)).toBe(7);
    expect(elapsedDayNumber(created, created + 3 * MS_PER_DAY)).toBe(4);
    expect(returnGiftEligible(created, created + 6 * MS_PER_DAY)).toBe(false);
    expect(returnGiftEligible(created, created + 7 * MS_PER_DAY)).toBe(true);
    expect(returnGiftEligible(created + MS_PER_DAY, created + 7 * MS_PER_DAY)).toBe(false);
    expect(resolveRegisterWindow(tables.register_awards, 1)).toBeNull();
    const row = resolveRegisterWindow(tables.register_awards, 3);
    expect(row?.startday).toBe(2);
    const template = selectRegisterAwardTemplate(tables.register_award_templates, row!);
    expect(template?.id).toBeGreaterThanOrEqual(row!.award_start_id ?? 0);
  });
});

describe('WP14B 好友送花、抽奖与聊天纯规则', () => {
  it('1/9/99 朵玫瑰对应固定声望与友情点', () => {
    expect(resolveFlowerGift(1)).toMatchObject({ reputation: 1, friendship: 1 });
    expect(resolveFlowerGift(9)).toMatchObject({ reputation: 10, friendship: 10 });
    expect(resolveFlowerGift(99)).toMatchObject({ reputation: 120, friendship: 120 });
    expect(resolveFlowerGift(2)).toBeNull();
    expect(formatFlowerBroadcast('青岚', '云策', 99)).toContain('99');
    expect(formatFlowerBroadcast('青岚', '云策', 99)).toContain('+120');
  });

  it('友情点上限 50，等级/宝箱档位与加权奖池确定', () => {
    expect(clampFriendship(80)).toBe(FRIENDSHIP_CAP);
    expect(resolveFriendLotteryProgress(tables.friend_lottery_levels, 0).level).toBe(1);
    expect(resolveFriendLotteryProgress(tables.friend_lottery_levels, 2000).level).toBe(2);
    expect(resolveFriendLotteryProgress(tables.friend_lottery_levels, 20_000)).toMatchObject({
      level: 5,
      nextLevelExp: null,
    });
    expect(resolveFriendChestProgress(tables.friend_lottery_chest_amounts, 10).level).toBe(1);
    expect(resolveFriendChestProgress(tables.friend_lottery_chest_amounts, 50)).toMatchObject({
      level: 41,
      nextFriendNeed: null,
    });
    const firstChest = tables.friend_lottery_chest_amounts.find((row) => row.id === 1);
    const topChest = tables.friend_lottery_chest_amounts.find((row) => row.id === 41);
    expect(firstChest && friendLotteryChestPoolWeights(firstChest)).toEqual([100, 0, 0, 0, 0]);
    expect(firstChest && pickFriendChestPoolLevel(firstChest, 0.99)).toBe(1);
    expect(topChest && friendLotteryChestPoolWeights(topChest)).toEqual([0, 35, 36, 14, 15]);
    expect(topChest && pickFriendChestPoolLevel(topChest, 0)).toBe(2);
    expect(topChest && pickFriendChestPoolLevel(topChest, 0.34)).toBe(2);
    expect(topChest && pickFriendChestPoolLevel(topChest, 0.35)).toBe(3);
    expect(topChest && pickFriendChestPoolLevel(topChest, 0.75)).toBe(4);
    expect(topChest && pickFriendChestPoolLevel(topChest, 0.9)).toBe(5);
    expect(pickWeightedIndex([1, 3], 0)).toBe(0);
    expect(pickWeightedIndex([1, 3], 0.3)).toBe(1);
    expect(pickWeightedIndex([0, 0], 0.5)).toBe(-1);
    const itemAtStart = pickFriendLotteryItem(tables.friend_lottery_items, 1, 0);
    const itemAtEnd = pickFriendLotteryItem(tables.friend_lottery_items, 1, 0.999999);
    expect(itemAtStart?.id).not.toBe(itemAtEnd?.id);
    expect(pickByChance(tables.weekend_lotterys, 0.2)?.id).toBeGreaterThan(0);
  });

  it('金币抽奖按累计元宝消费里程碑计算可抽次数与下一档进度', () => {
    expect(resolveGoldConsumeLotteryProgress(0)).toEqual({
      earned: 0,
      currentThreshold: 0,
      nextThreshold: 50,
      progressInTier: 0,
      remainingToNext: 50,
    });
    expect(resolveGoldConsumeLotteryProgress(49)).toMatchObject({
      earned: 0,
      nextThreshold: 50,
      remainingToNext: 1,
    });
    expect(resolveGoldConsumeLotteryProgress(50)).toEqual({
      earned: 1,
      currentThreshold: 50,
      nextThreshold: 125,
      progressInTier: 0,
      remainingToNext: 75,
    });
    expect(resolveGoldConsumeLotteryProgress(124)).toMatchObject({
      earned: 1,
      nextThreshold: 125,
      remainingToNext: 1,
    });
    expect(resolveGoldConsumeLotteryProgress(125)).toMatchObject({
      earned: 2,
      currentThreshold: 125,
      nextThreshold: 225,
      remainingToNext: 100,
    });
    expect(resolveGoldConsumeLotteryProgress(224).earned).toBe(2);
    expect(resolveGoldConsumeLotteryProgress(225)).toMatchObject({
      earned: 3,
      currentThreshold: 225,
      nextThreshold: 375,
      remainingToNext: 150,
    });
    expect(resolveGoldConsumeLotteryProgress(374).earned).toBe(3);
    expect(resolveGoldConsumeLotteryProgress(375)).toEqual({
      earned: 4,
      currentThreshold: 375,
      nextThreshold: 575,
      progressInTier: 0,
      remainingToNext: 200,
    });
    expect(resolveGoldConsumeLotteryProgress(574)).toMatchObject({
      earned: 4,
      nextThreshold: 575,
      remainingToNext: 1,
    });
    expect(resolveGoldConsumeLotteryProgress(575)).toMatchObject({
      earned: 5,
      currentThreshold: 575,
      nextThreshold: 775,
      progressInTier: 0,
      remainingToNext: 200,
    });
    expect(resolveGoldConsumeLotteryProgress(974)).toMatchObject({
      earned: 6,
      nextThreshold: 975,
      remainingToNext: 1,
    });
    expect(resolveGoldConsumeLotteryProgress(975)).toEqual({
      earned: 7,
      currentThreshold: 975,
      nextThreshold: 1175,
      progressInTier: 0,
      remainingToNext: 200,
    });
  });

  it('在线抽奖按等级段与在线时间筛出合法档位', () => {
    expect(
      resolveOnlineLotteryTemplates(tables.online_lottery_templates, tables.online_lottery_ranks, 1, 299),
    ).toHaveLength(0);
    expect(
      resolveOnlineLotteryTemplates(tables.online_lottery_templates, tables.online_lottery_ranks, 1, 300),
    ).toEqual([expect.objectContaining({ id: 2 })]);
    expect(
      resolveOnlineLotteryTemplates(tables.online_lottery_templates, tables.online_lottery_ranks, 81, 900),
    ).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ id: 2 }),
        expect.objectContaining({ id: 4 }),
        expect.objectContaining({ id: 6 }),
      ]),
    );
  });

  it('聊天表情码校验拒绝未知码并规范生成 token', () => {
    const valid = validateChatContent({ content: '晚上好', emoteId: 2 }, tables.emote_codes, 200);
    expect(valid.ok).toBe(true);
    if (valid.ok) {
      expect(valid.content).toBe('晚上好 [emote:2]');
      expect(valid.emoteIds).toEqual([2]);
    }
    expect(extractEmoteIds('[emote:2]你好[emote:48][emote:2]')).toEqual([2, 48]);
    const invalid = validateChatContent({ content: '[emote:999]' }, tables.emote_codes, 200);
    expect(invalid).toMatchObject({ ok: false, code: 'VALIDATION_ERROR' });
    expect(validateChatContent({ content: 'x'.repeat(201) }, tables.emote_codes, 200).ok).toBe(false);
  });
});

describe('WP14B 奖励映射与每日排行', () => {
  it('原版 treasure_type 映射到统一 Reward 与声望', () => {
    const raw = [
      makeRawReward(4, 1500),
      makeRawReward(7, 60),
      makeRawReward(8, 500),
      makeRawReward(18, 30),
      makeRawReward('金币', 20),
    ];
    expect(rawRewardsToRewards(raw)).toEqual([
      { type: 'COPPER', amount: 1500 },
      { type: 'GOLD', amount: 80 },
      { type: 'PLAYER_EXP', amount: 500 },
    ]);
  });

  it('原版扩展资源号全部映射到真实资产且未登记资源号抛错', () => {
    const raw = [
      makeRawReward(10, 5),
      makeRawReward(10, 7),
      makeRawReward(30, 120),
      makeRawReward(60, 3),
      makeRawReward(146, 2),
      makeRawReward(18, 99),
      makeRawReward(67, 25),
    ];
    expect(rawRewardsToRewards(raw)).toEqual([
      { type: 'ITEM', itemId: 'item_mat_enhance_stone', amount: 12 },
      { type: 'CURRENCY', currencyId: 'stone', currencyLabel: '铭石', amount: 120 },
      { type: 'CURRENCY', currencyId: 'instance:rune', currencyLabel: '符石', amount: 3 },
      { type: 'CURRENCY', currencyId: 'login_token', currencyLabel: '每日登录信物', amount: 2 },
    ]);
    expect(() => rawRewardsToRewards([makeRawReward(999, 1)])).toThrow(RangeError);
    expect(() => rawRewardsToRewards([makeRawReward(0, 10)])).toThrow(RangeError);
  });

  it('每日排行按周门槛、服务端分数与确定排序结算', () => {
    expect(resolveDailyRankingRequirement(tables.daily_ranking_requirements, 3, 1)?.requirement).toBe(100);
    expect(resolveDailyRankingRequirement(tables.daily_ranking_requirements, 8, 1)).toBeNull();
    expect(resolveDailyRankingRequirement(tables.daily_ranking_requirements, 8, 2)?.requirement).toBe(1000);
    const base = {
      level: 30,
      exp: 0,
      campaignClears: 0,
      totalHeroLevels: 90,
      pvpRank: null,
      pvpPower: 0,
      guildLevel: 1,
      guildReputation: 0,
      copper: 200_000,
      gold: 0,
      spirit: 1000,
      friendship: 0,
      combatPower: 10_000,
    };
    expect(resolveRankingScore(3, base)).toBe(201_000);
    expect(resolveRankingScore(12, base)).toBe(200_000);
    expect(
      rankPlayersByScore([
        { playerId: 'p-b', score: 10 },
        { playerId: 'p-a', score: 10 },
        { playerId: 'p-c', score: 30 },
      ]),
    ).toEqual([
      { playerId: 'p-c', score: 30, rank: 1 },
      { playerId: 'p-a', score: 10, rank: 2 },
      { playerId: 'p-b', score: 10, rank: 3 },
    ]);
    expect(resolveDailyRankingAward(tables.daily_ranking_awards, 1)).toBe(50);
    expect(resolveDailyRankingAward(tables.daily_ranking_awards, 21)).toBeNull();
  });
});
