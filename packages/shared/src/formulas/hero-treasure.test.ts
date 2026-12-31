import { describe, expect, it } from 'vitest';
import {
  HERO_TREASURE_EXPECTED_COUNT,
  decodeHeroTreasureShopRow,
  heroTreasureGetDays,
  heroTreasureServerOpenDays,
  resolveHeroTreasureAvailability,
  resolveHeroTreasureBuy,
  resolveHeroTreasureGemLabel,
} from './hero-treasure.js';

describe('hero-treasure 共享公式', () => {
  it('常量与行映射对齐 device/hero_shops 已解码真值（数据层 ZigZag 解码，运行时不再二次解码）', () => {
    expect(HERO_TREASURE_EXPECTED_COUNT).toBe(100); // ref: hero_shops 共 100 行
    // ref: js-origin/extracted/tables/device/hero_shops.json id=1,2,3（已 ZigZag 解码：param0=7/263/519, param1=43）
    expect(decodeHeroTreasureShopRow({ id: 1, treasure_type: 54, param0: 7, param1: 43, open_time: 3, cost: 1, quality: 5 })).toEqual({
      id: 1, treasureType: 54, param0: 7, param1: 43, openTime: 3, cost: 1, quality: 5,
    });
    expect(decodeHeroTreasureShopRow({ id: 2, treasure_type: 54, param0: 263, param1: 43, open_time: 4, cost: 1, quality: 5, twomonth_time: 1371225600 })).toMatchObject({
      param0: 263, param1: 43, twomonthTime: 1371225600,
    });
  });

  it('Getdays 与原版 ChestRoomUI.cs:145-155 一致（含 11/12 月跨年边界）', () => {
    // ref: ChestRoomUI.cs:145-155（2013-05-01 开服 → 6 月 30 天 + 7 月 31 天 = 61 天）
    expect(heroTreasureGetDays(1367366400)).toBe(61);
    // ref: 2013-11-01 → month=11，num=DaysInMonth(12)=31，month+2=13>12 → 加次年 1 月 31 天 = 62
    expect(heroTreasureGetDays(Math.floor(Date.UTC(2013, 10, 1) / 1000))).toBe(62);
    // ref: 2013-12-01 → month=12，num=次年 1 月 31 天，month+2=14>12 → 再加次年 1 月 31 天 = 62
    expect(heroTreasureGetDays(Math.floor(Date.UTC(2013, 11, 1) / 1000))).toBe(62);
    // ref: 2013-01-15（闰年 2024-01 对照）2024-01 → 2 月 29 天 + 3 月 31 天 = 60
    expect(heroTreasureGetDays(Math.floor(Date.UTC(2024, 0, 15) / 1000))).toBe(60);
  });

  it('开服天数与解锁状态判定', () => {
    const openSec = 1367366400;
    expect(heroTreasureServerOpenDays(openSec * 1000 + 100 * 86_400_000, openSec)).toBe(100);
    const row = { id: 1, treasureType: 54, param0: 7, param1: 43, openTime: 3, cost: 1, quality: 5 };
    expect(resolveHeroTreasureAvailability(row, { craftMatch: 2, serverOpenDays: 100, serverOpenTimeSec: openSec, purchasedIds: [] })).toEqual({ unlocked: false, reason: 'CRAFT_LOCKED', state: 'LOCKED_CRAFT' });
    expect(resolveHeroTreasureAvailability(row, { craftMatch: 3, serverOpenDays: 60, serverOpenTimeSec: openSec, purchasedIds: new Set<number>() })).toEqual({ unlocked: false, reason: 'SERVER_DAYS_LOCKED', state: 'LOCKED_SERVER_DAYS' });
    expect(resolveHeroTreasureAvailability(row, { craftMatch: 3, serverOpenDays: 61, serverOpenTimeSec: openSec, purchasedIds: [] })).toEqual({ unlocked: true, reason: 'OK', state: 'BUYABLE' });
    expect(resolveHeroTreasureAvailability(row, { craftMatch: 99, serverOpenDays: 99, serverOpenTimeSec: openSec, purchasedIds: [1] })).toEqual({ unlocked: false, reason: 'PURCHASED', state: 'PURCHASED' });
  });

  it('购买校验文案与错误码（21067 英雄帖不足 / 21068 槽位已满）及奖励描述', () => {
    const row = { id: 1, treasureType: 54, param0: 7, param1: 43, openTime: 3, cost: 1, quality: 5 };
    expect(resolveHeroTreasureBuy(row, { heroToken: 0, gemSlotUsed: 0, gemSlotMax: 16, purchased: false })).toEqual({ ok: false, errorCode: 'INSUFFICIENT_RESOURCES', messageId: 21067, message: '所需英雄帖不足，是否前往获取' });
    // ref: texts#21067 / texts#21068
    expect(resolveHeroTreasureBuy(row, { heroToken: 2, gemSlotUsed: 16, gemSlotMax: 16, purchased: false })).toMatchObject({ ok: false, errorCode: 'CONFLICT', messageId: 21068 });
    expect(resolveHeroTreasureBuy(row, { heroToken: 2, gemSlotUsed: 1, gemSlotMax: 16, purchased: true })).toMatchObject({ ok: false, errorCode: 'CONFLICT' });
    expect(resolveHeroTreasureBuy(row, { heroToken: 1, gemSlotUsed: 15, gemSlotMax: 16, purchased: false })).toEqual({ ok: true, cost: 1 });
    const gemNames = {
      typeNames: new Map([[7, '煌彩']]),
      socketNames: new Map([[0, '太一'], [1, '两仪']]),
      templateNames: new Map([[43, '攻击宝石']]),
    };
    expect(resolveHeroTreasureGemLabel({ param0: 7, param1: 43 }, gemNames)).toBe('煌彩太一宝石');
    expect(resolveHeroTreasureGemLabel({ param0: 263, param1: 43 }, gemNames)).toBe('煌彩两仪宝石');
    expect(resolveHeroTreasureGemLabel({ param0: 999, param1: 43 }, gemNames)).toBe('攻击宝石');
  });
});
