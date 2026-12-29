/**
 * Wave 7E-1 · T7-E71 俱乐部团购福利会纯公式单测。
 * ref: 任务单 T7-E71 §2.3 / §12（10 种 award_type、旁观共享真值表、origin 三窗口边界）
 */
import { describe, expect, it } from 'vitest';
import {
  CLUB_GROUPON_TAB_META,
  clubAwardLabel,
  clubSelfFailMessage,
  grouponButtonLabel,
  isGrouponItemClaimable,
  resolveGrouponWindow,
} from '../formulas/wave7-club-groupon.js';

describe('T7-E71 俱乐部团购福利会公式', () => {
  // ref: 任务单 T7-E71 §2.3 AWARD_LABELS：10 种 award_type 全部可读中文，绝不以 "奖励(" 兜底
  it('10 种 award_type 全部映射为中文奖励名与数量（含千分位）', () => {
    const cases: ReadonlyArray<readonly [number, number, string]> = [
      [4, 100000, '铜钱 ×100,000'],
      [5, 5000, '灵气 ×5,000'],
      [6, 400, '战魂 ×400'],
      [9, 30, '仙果 ×30'],
      [10, 100, '强化石 ×100'],
      [30, 3000, '铭石 ×3,000'],
      [50, 30, '青龙珠 ×30'],
      [51, 20, '黑龙珠 ×20'],
      [52, 5, '黄龙珠 ×5'],
      [65, 500, '建材 ×500'],
    ];
    for (const [type, param, expected] of cases) {
      const label = clubAwardLabel(type, param);
      expect(label).toBe(expected);
      expect(label.startsWith('奖励(')).toBe(false);
      expect(label).toContain('×');
    }
    // 反向：未知类型走兜底，不伪装成已映射资源
    expect(clubAwardLabel(999, 10)).toBe('奖励(999) ×10');
    expect(CLUB_GROUPON_TAB_META[1]?.title).toBe('VIP福利');
    expect(Object.keys(CLUB_GROUPON_TAB_META)).toHaveLength(7);
    expect(clubSelfFailMessage(1)).toContain('VIP');
    expect(clubSelfFailMessage(99)).toBe('尚未满足该奖励的领取条件。');
  });

  // ref: 任务单 T7-E71 §2.3 isGrouponItemClaimable：双门槛（全服达标 + 非旁观者个人达标）+ 窗口 + 未领
  it('旁观共享与双门槛真值表', () => {
    const base = { spectator: false, serverDone: true, selfDone: true, claimed: false, windowOpen: true };
    expect(isGrouponItemClaimable(base)).toBe(true);
    // spectator=true：个人未达标也可领
    expect(isGrouponItemClaimable({ ...base, spectator: true, selfDone: false })).toBe(true);
    // 非旁观者：个人未达标拒绝
    expect(isGrouponItemClaimable({ ...base, selfDone: false })).toBe(false);
    // 全服未达标：任何人拒绝（含旁观者）
    expect(isGrouponItemClaimable({ ...base, serverDone: false })).toBe(false);
    expect(isGrouponItemClaimable({ ...base, spectator: true, selfDone: false, serverDone: false })).toBe(false);
    // 已领取 / 窗口关闭拒绝
    expect(isGrouponItemClaimable({ ...base, claimed: true })).toBe(false);
    expect(isGrouponItemClaimable({ ...base, windowOpen: false })).toBe(false);

    expect(grouponButtonLabel({ ...base, claimed: true })).toBe('已领取');
    expect(grouponButtonLabel({ ...base, windowOpen: false })).toBe('活动未开放');
    expect(grouponButtonLabel(base)).toBe('领取奖励');
    expect(grouponButtonLabel({ ...base, serverDone: false })).toBe('全服未达成');
    expect(grouponButtonLabel({ ...base, selfDone: false })).toBe('个人未达成');
    expect(grouponButtonLabel({ ...base, spectator: true, selfDone: false })).toBe('领取奖励');
  });

  // ref: 任务单 T7-E71 §2.3 resolveGrouponWindow：普通类窗口 [0d,3d)，灵兽(type5) 偏移 3 天 [3d,6d)
  it('origin 模式窗口边界：普通类 3 天、灵兽类偏移 3 天；all_open 恒开放', () => {
    const base = 1_000_000_000_000;
    const day = 86_400_000;
    expect(resolveGrouponWindow(base, base, 1, 'origin').open).toBe(true);
    expect(resolveGrouponWindow(base + 3 * day - 1, base, 1, 'origin').open).toBe(true);
    expect(resolveGrouponWindow(base + 3 * day, base, 1, 'origin').open).toBe(false);

    expect(resolveGrouponWindow(base + 3 * day - 1, base, 5, 'origin').open).toBe(false);
    expect(resolveGrouponWindow(base + 3 * day, base, 5, 'origin').open).toBe(true);
    expect(resolveGrouponWindow(base + 6 * day - 1, base, 5, 'origin').open).toBe(true);
    expect(resolveGrouponWindow(base + 6 * day, base, 5, 'origin').open).toBe(false);

    // type5 窗口起止值验证
    expect(resolveGrouponWindow(base, base, 5, 'origin')).toMatchObject({
      open: false,
      windowStartMs: base + 3 * day,
      windowEndMs: base + 6 * day,
    });
    // 重整（all_open）或开服时间缺失均恒开放
    expect(resolveGrouponWindow(base + 100 * day, base, 5, 'all_open')).toEqual({
      open: true,
      windowStartMs: 0,
      windowEndMs: null,
    });
    expect(resolveGrouponWindow(base + 100 * day, 0, 1, 'origin').open).toBe(true);
  });
});
