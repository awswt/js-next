import { describe, expect, it } from 'vitest';
import {
  ENABLED_CRAFT_BET_IDS,
  autoPickCraftBetChoice,
  computeBetPointsForRank,
  craftBetSeasonKey,
  craftBetSeasonStartMs,
  getCraftBetWindowState,
  resolveCraftBetWindow,
  scoreCraftBetAnswer,
  validateCraftBetSubmission,
  type CraftBetScoreRules,
  type CraftBetTimeRule,
} from '../formulas/wave7-craft-bet.js';

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
// ref: PHASE-7-TASK-LIST.md L5194-5195 / L5202（seed rules 默认启用轮次与计分系数）
const ENABLED = ENABLED_CRAFT_BET_IDS;
const SEASON_WEEK_MODE = 'weekly_utc8_monday';
// ref: PHASE-7-TASK-LIST.md L3844-3857 原版计分公式（集合 1 分/顺位 2 分/额外 1,2,4/比分 5 分）
const SCORE_RULES: CraftBetScoreRules = {
  scorePerSetItem: 1,
  scorePerExactPosItem: 2,
  extraBonusByExactPos: { '2': 1, '3': 2, '4': 4 },
  scorelineFullPoint: 5,
};
const RULES: CraftBetTimeRule[] = [
  { betId: 1, startHour: 17, endHour: 17 },
  { betId: 4, startHour: 21, endHour: 17 },
  { betId: 5, startHour: 21, endHour: 17 },
  { betId: 6, startHour: 21, endHour: 17 },
  { betId: 8, startHour: 21, endHour: 17 },
];
const POOL = { validChoices: [1, 2, 3, 4, 5, 6, 7, 8] };
// ref: data/tables/seed/wave7-craft-bet.json betPointParams（原表 craftworld_bet_point_params 15 行）
const BET_POINT_PARAMS = [
  { rank: 1, top: 3000, adjust: 0.30000001192092896 },
  { rank: 2, top: 2600, adjust: 0.25 },
  { rank: 3, top: 2200, adjust: 0.22 },
  { rank: 4, top: 1900, adjust: 0.2 },
  { rank: 5, top: 1700, adjust: 0.18 },
  { rank: 6, top: 1500, adjust: 0.16 },
  { rank: 7, top: 1300, adjust: 0.15 },
  { rank: 8, top: 1100, adjust: 0.14 },
  { rank: 9, top: 1000, adjust: 0.13 },
  { rank: 10, top: 900, adjust: 0.12 },
  { rank: 11, top: 800, adjust: 0.11 },
  { rank: 12, top: 700, adjust: 0.1 },
  { rank: 13, top: 600, adjust: 0.1 },
  { rank: 14, top: 500, adjust: 0.1 },
  { rank: 15, top: 450, adjust: 0.1 },
];

describe('T7-D3 共享纯公式', () => {
  it('craftBetSeasonKey 与 craftBetSeasonStartMs 往返精确一致（周一为界）', () => {
    // ref: T7-D3 §3.1 周赛季（UTC+8 周一 00:00 为起点）
    const monday = Date.parse('2027-01-03T16:00:00.000Z'); // 2027-01-04 00:00:00 +08:00
    expect(craftBetSeasonKey(monday, SEASON_WEEK_MODE)).toBe('2027-01-04');
    expect(craftBetSeasonStartMs('2027-01-04')).toBe(monday);
    const sundayLast = Date.parse('2027-01-10T15:59:59.000Z');
    expect(craftBetSeasonKey(sundayLast, SEASON_WEEK_MODE)).toBe('2027-01-04');
    expect(craftBetSeasonKey(sundayLast + 1000, SEASON_WEEK_MODE)).toBe('2027-01-11');
  });

  it('5 轮押注窗口起止时间精确匹配原表小时', () => {
    // ref: 原表 craftworld_bets 行 1/4/5/6/8（第 1 轮 17:00~次日 17:00，其余 21:00~次日 17:00）
    const seasonKey = '2027-01-04';
    const start = craftBetSeasonStartMs(seasonKey);
    const w1 = resolveCraftBetWindow(1, seasonKey, RULES, ENABLED);
    expect(w1.windowStartMs).toBe(start + 17 * HOUR);
    expect(w1.windowEndMs - w1.windowStartMs).toBe(24 * HOUR);
    const w4 = resolveCraftBetWindow(4, seasonKey, RULES, ENABLED);
    expect(w4.windowStartMs).toBe(start + DAY + 21 * HOUR);
    expect(w4.windowEndMs - w4.windowStartMs).toBe(20 * HOUR);
    const w8 = resolveCraftBetWindow(8, seasonKey, RULES, ENABLED);
    expect(w8.windowStartMs).toBe(start + 4 * DAY + 21 * HOUR);
    expect(w8.windowEndMs).toBe(start + 5 * DAY + 17 * HOUR);
    expect(w1.windowEndMs).toBeLessThan(w4.windowStartMs);
    expect(() => resolveCraftBetWindow(2, seasonKey, RULES, ENABLED)).toThrow();
  });

  it('窗口状态左闭右开边界', () => {
    // ref: T7-D3 §3.1 左闭右开 [windowStartMs, windowEndMs)
    const w = resolveCraftBetWindow(1, '2027-01-04', RULES, ENABLED);
    expect(getCraftBetWindowState(1, '2027-01-04', w.windowStartMs - 1, RULES, ENABLED)).toBe('NOT_OPEN');
    expect(getCraftBetWindowState(1, '2027-01-04', w.windowStartMs, RULES, ENABLED)).toBe('OPEN');
    expect(getCraftBetWindowState(1, '2027-01-04', w.windowEndMs - 1, RULES, ENABLED)).toBe('OPEN');
    expect(getCraftBetWindowState(1, '2027-01-04', w.windowEndMs, RULES, ENABLED)).toBe('CLOSED');
  });

  it('validateCraftBetSubmission 校验数量/重复/非候选/比分合法性', () => {
    // ref: T7-D3 §3.3.5 提交格式（排序题 4 个不重复候选；比分题 6 种合法比分）
    expect(validateCraftBetSubmission(4, '3,1,7', POOL, ENABLED).ok).toBe(false);
    expect(validateCraftBetSubmission(4, '3,3,7,9', POOL, ENABLED).ok).toBe(false);
    expect(validateCraftBetSubmission(4, '3,1,7,99', POOL, ENABLED).ok).toBe(false);
    const good = validateCraftBetSubmission(4, '1,4,5,8', POOL, ENABLED);
    expect(good.ok).toBe(true);
    expect(good.normalizedChoice).toBe('1,4,5,8');
    expect(validateCraftBetSubmission(8, '3,0', { validChoices: [] }, ENABLED).ok).toBe(true);
    for (const bad of ['3,4', '4,3', '1,1']) {
      expect(validateCraftBetSubmission(8, bad, { validChoices: [] }, ENABLED).ok).toBe(false);
    }
    expect(validateCraftBetSubmission(2, '1,2,3,4', POOL, ENABLED).ok).toBe(false);
  });

  it('scoreCraftBetAnswer 原版计分公式精确断言', () => {
    // ref: texts 33100~33102（集合 1 分/项，顺位 2 分/项，顺位额外 4/2/1）
    expect(scoreCraftBetAnswer(4, '1,2,3,4', '1,2,3,4', SCORE_RULES)).toEqual({
      point: 16,
      hitCount: 4,
      exactPos: 4,
      extraPoint: 4,
    });
    expect(scoreCraftBetAnswer(4, '2,1,4,3', '1,2,3,4', SCORE_RULES)).toEqual({
      point: 4,
      hitCount: 4,
      exactPos: 0,
      extraPoint: 0,
    });
    expect(scoreCraftBetAnswer(4, '1,2,4,3', '1,2,3,4', SCORE_RULES)).toEqual({
      point: 9,
      hitCount: 4,
      exactPos: 2,
      extraPoint: 1,
    });
    expect(scoreCraftBetAnswer(4, '1,2,3,9', '1,2,3,4', SCORE_RULES)).toEqual({
      point: 11,
      hitCount: 3,
      exactPos: 3,
      extraPoint: 2,
    });
    expect(scoreCraftBetAnswer(4, '5,6,7,8', '1,2,3,4', SCORE_RULES).point).toBe(0);
    // ref: texts 33118 总决赛比分 5 分
    expect(scoreCraftBetAnswer(8, '3,2', '3,2', SCORE_RULES).point).toBe(5);
    expect(scoreCraftBetAnswer(8, '2,3', '3,2', SCORE_RULES).point).toBe(0);
  });

  it('autoPickCraftBetChoice 确定性与合法性', () => {
    // ref: T7-D3 §3.3.6 逾期系统自动代选（确定性哈希）
    const a = autoPickCraftBetChoice('2027-01-04', 'm-1', 4, POOL);
    const b = autoPickCraftBetChoice('2027-01-04', 'm-1', 4, POOL);
    expect(a).toBe(b);
    const v = validateCraftBetSubmission(4, a, POOL, ENABLED);
    expect(v.ok).toBe(true);
    expect(v.values).toHaveLength(4);
    expect(new Set(v.values).size).toBe(4);
    for (let i = 0; i < 200; i += 1) {
      const pick = autoPickCraftBetChoice('2027-01-04', `m-${i}`, 8, { validChoices: [] });
      expect(validateCraftBetSubmission(8, pick, { validChoices: [] }, ENABLED).ok).toBe(true);
    }
  });

  it('computeBetPointsForRank 随名次递减且消费 top/adjust 与人数', () => {
    // ref: texts 33119 押注积分按排名与人数分配；rank1=round(3000*1.3)=3900
    const opts = { pointRankThreshold: 15, consolationBetPoints: 50, participantBonusMultiplier: 1 };
    const r1 = computeBetPointsForRank(1, BET_POINT_PARAMS, 1, opts);
    expect(r1).toBe(Math.round(3000 * 1.30000001192092896) + Math.floor(1 * 0.30000001192092896));
    let prev = Number.MAX_SAFE_INTEGER;
    for (let rank = 1; rank <= 15; rank += 1) {
      const v = computeBetPointsForRank(rank, BET_POINT_PARAMS, 1, opts);
      expect(v).toBeLessThan(prev);
      prev = v;
    }
    const r1Many = computeBetPointsForRank(1, BET_POINT_PARAMS, 50, opts);
    expect(r1Many).toBeGreaterThan(r1);
    expect(computeBetPointsForRank(16, BET_POINT_PARAMS, 1, opts)).toBe(50);
  });

  it('计分分值由传入 rules 驱动（无封顶，严格按 task L3844-3857 原版公式）', () => {
    // ref: PHASE-7-TASK-LIST.md L3844-3857 原版公式 point = hitCount + exactPos*2 + extra；L5194-5195 为 seed 契约字段
    const custom = {
      scorePerSetItem: 2,
      scorePerExactPosItem: 3,
      extraBonusByExactPos: { '2': 2, '3': 5, '4': 10 },
      scorelineFullPoint: 7,
    };
    // hit=4*2=8, exact=4*3=12, extra=10 → 30
    expect(scoreCraftBetAnswer(4, '1,2,3,4', '1,2,3,4', custom)).toMatchObject({
      point: 30,
      hitCount: 4,
      exactPos: 4,
      extraPoint: 10,
    });
    // exact=2: hit=4*2=8 + exact=2*3=6 + extra=2 → 16
    expect(scoreCraftBetAnswer(4, '1,2,4,3', '1,2,3,4', custom).point).toBe(16);
    // ref: 总决赛比分题分值由 scorelineFullPoint 驱动
    expect(scoreCraftBetAnswer(8, '3,2', '3,2', custom).point).toBe(7);
    // 高系数不封顶：hit=4*10=40 + exact=4*10=40 + extra=10 → 90
    expect(
      scoreCraftBetAnswer(4, '1,2,3,4', '1,2,3,4', { ...custom, scorePerSetItem: 10, scorePerExactPosItem: 10 })
        .point,
    ).toBe(90);
    // 未命中仍为 0
    expect(scoreCraftBetAnswer(4, '5,6,7,8', '1,2,3,4', custom).point).toBe(0);
  });

  it('竞猜周模式与启用轮次列表由参数驱动', () => {
    // ref: wave7-craft-bet.json rules.seasonWeekMode='weekly_utc8_monday'
    expect(() => craftBetSeasonKey(Date.UTC(2026, 7, 3, 9, 0, 0), 'unknown_mode')).toThrow(
      '不支持的竞猜周赛季模式',
    );
    expect(craftBetSeasonKey(Date.UTC(2026, 7, 3, 9, 0, 0), 'weekly_utc8_monday')).toBe('2026-08-03');
    // ref: enabledBetIds 为启用轮次单一真源；未在列表内的轮次不可投注
    const withoutBet1 = [4, 5, 6, 8] as const;
    const rejected = validateCraftBetSubmission(1, '1,2,3,4', POOL, withoutBet1);
    expect(rejected.ok).toBe(false);
    expect(rejected.reason).toBe('该竞猜题目未开放');
    expect(validateCraftBetSubmission(1, '1,2,3,4', POOL, ENABLED).ok).toBe(true);
    // 传入列表顺序决定 dayIndex：betId=1 位于第 1 位（周二 17:00 开启）
    const seasonStart = craftBetSeasonStartMs('2026-08-03');
    const swapped = resolveCraftBetWindow(1, '2026-08-03', RULES, [4, 1, 5, 6, 8]);
    expect(swapped.dayIndex).toBe(1);
    expect(swapped.windowStartMs).toBe(seasonStart + DAY + 17 * HOUR);
    expect(getCraftBetWindowState(1, '2026-08-03', swapped.windowStartMs, RULES, [4, 1, 5, 6, 8])).toBe(
      'OPEN',
    );
  });
});
