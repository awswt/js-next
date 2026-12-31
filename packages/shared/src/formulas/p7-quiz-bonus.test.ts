/**
 * F-12 科举答题结算奖励公式单测。
 * 期望值写死原版 quiz_bonuss 5 行字面真值（device=apk=5 行），严禁从被测函数反算。
 */
import { describe, expect, it } from 'vitest';
import type { QuizBonusRow } from '../schemas/p7-quiz.schema.js';
import {
  QUIZ_TAKE_ALL_COST,
  QUIZ_TAKE_ALL_MIN_VIP,
  QUIZ_TAKE_ALL_TIP,
  computeQuizBonusPayout,
  resolveQuizBonusTier,
  resolveQuizScoreRank,
} from './p7-quiz-bonus.js';

// ref: origin_query.py table quiz_bonuss --rows（device=apk=5 行）
const ORIGIN_QUIZ_BONUS_ROWS: readonly QuizBonusRow[] = [
  { id: 1, idtreasure_type: 4, rank_min: 1, rank_max: 3, param1: 50000 },
  { id: 2, idtreasure_type: 18, rank_min: 1, rank_max: 3, param1: 20 },
  { id: 3, idtreasure_type: 4, rank_min: 4, rank_max: 10, param1: 20000 },
  { id: 4, idtreasure_type: 18, rank_min: 4, rank_max: 10, param1: 10 },
  { id: 5, idtreasure_type: 4, rank_min: 11, rank_max: 1000, param1: 5000 },
];

describe('F-12 科举答题结算奖励公式', () => {
  it('固化原版全领常量（consume_tips#31 与 QuizUI.cs:1302/1312）', () => {
    expect(QUIZ_TAKE_ALL_COST).toBe(50);
    expect(QUIZ_TAKE_ALL_MIN_VIP).toBe(3);
    expect(QUIZ_TAKE_ALL_TIP).toBe('答题领取全部宝箱');
  });

  it('resolveQuizScoreRank 按整数正确率精确映射三档（1 / 4 / 11）', () => {
    // 满分 100% -> 1
    expect(resolveQuizScoreRank(5, 5)).toBe(1);
    expect(resolveQuizScoreRank(10, 10)).toBe(1);
    expect(resolveQuizScoreRank(1, 1)).toBe(1);
    // 70% <= acc < 100% -> 4
    expect(resolveQuizScoreRank(7, 10)).toBe(4);
    expect(resolveQuizScoreRank(9, 10)).toBe(4);
    expect(resolveQuizScoreRank(14, 20)).toBe(4);
    expect(resolveQuizScoreRank(7, 9)).toBe(4);
    // 0%..69% -> 11
    expect(resolveQuizScoreRank(6, 10)).toBe(11);
    expect(resolveQuizScoreRank(2, 3)).toBe(11);
    expect(resolveQuizScoreRank(69, 100)).toBe(11);
    expect(resolveQuizScoreRank(0, 10)).toBe(11);
    // 异常与边界输入兜底
    expect(resolveQuizScoreRank(0, 0)).toBe(11);
    expect(resolveQuizScoreRank(-1, 10)).toBe(11);
    expect(resolveQuizScoreRank(12, 10)).toBe(1);
  });

  it('resolveQuizBonusTier 精确命中名次区间边界 1/3/4/10/11/1000 及越界 0/1001', () => {
    expect(resolveQuizBonusTier(ORIGIN_QUIZ_BONUS_ROWS, 1)).toEqual([
      { id: 1, idtreasure_type: 4, rank_min: 1, rank_max: 3, param1: 50000 },
      { id: 2, idtreasure_type: 18, rank_min: 1, rank_max: 3, param1: 20 },
    ]);
    expect(resolveQuizBonusTier(ORIGIN_QUIZ_BONUS_ROWS, 3)).toEqual([
      { id: 1, idtreasure_type: 4, rank_min: 1, rank_max: 3, param1: 50000 },
      { id: 2, idtreasure_type: 18, rank_min: 1, rank_max: 3, param1: 20 },
    ]);
    expect(resolveQuizBonusTier(ORIGIN_QUIZ_BONUS_ROWS, 4)).toEqual([
      { id: 3, idtreasure_type: 4, rank_min: 4, rank_max: 10, param1: 20000 },
      { id: 4, idtreasure_type: 18, rank_min: 4, rank_max: 10, param1: 10 },
    ]);
    expect(resolveQuizBonusTier(ORIGIN_QUIZ_BONUS_ROWS, 10)).toEqual([
      { id: 3, idtreasure_type: 4, rank_min: 4, rank_max: 10, param1: 20000 },
      { id: 4, idtreasure_type: 18, rank_min: 4, rank_max: 10, param1: 10 },
    ]);
    expect(resolveQuizBonusTier(ORIGIN_QUIZ_BONUS_ROWS, 11)).toEqual([
      { id: 5, idtreasure_type: 4, rank_min: 11, rank_max: 1000, param1: 5000 },
    ]);
    expect(resolveQuizBonusTier(ORIGIN_QUIZ_BONUS_ROWS, 1000)).toEqual([
      { id: 5, idtreasure_type: 4, rank_min: 11, rank_max: 1000, param1: 5000 },
    ]);
    expect(resolveQuizBonusTier(ORIGIN_QUIZ_BONUS_ROWS, 0)).toEqual([]);
    expect(resolveQuizBonusTier(ORIGIN_QUIZ_BONUS_ROWS, 1001)).toEqual([]);
  });

  it('computeQuizBonusPayout 区分 rate=0（单箱 1×）与 rate=1（三箱全开 3×）', () => {
    expect(computeQuizBonusPayout(ORIGIN_QUIZ_BONUS_ROWS, 1, 0)).toEqual([
      { idtreasure_type: 4, type: 'COPPER', param1: 50000, label: '钱币' },
      { idtreasure_type: 18, type: 'REPUTATION', param1: 20, label: '声望' },
    ]);
    expect(computeQuizBonusPayout(ORIGIN_QUIZ_BONUS_ROWS, 1, 1)).toEqual([
      { idtreasure_type: 4, type: 'COPPER', param1: 150000, label: '钱币' },
      { idtreasure_type: 18, type: 'REPUTATION', param1: 60, label: '声望' },
    ]);
    expect(computeQuizBonusPayout(ORIGIN_QUIZ_BONUS_ROWS, 4, 0)).toEqual([
      { idtreasure_type: 4, type: 'COPPER', param1: 20000, label: '钱币' },
      { idtreasure_type: 18, type: 'REPUTATION', param1: 10, label: '声望' },
    ]);
    expect(computeQuizBonusPayout(ORIGIN_QUIZ_BONUS_ROWS, 4, 1)).toEqual([
      { idtreasure_type: 4, type: 'COPPER', param1: 60000, label: '钱币' },
      { idtreasure_type: 18, type: 'REPUTATION', param1: 30, label: '声望' },
    ]);
    expect(computeQuizBonusPayout(ORIGIN_QUIZ_BONUS_ROWS, 11, 0)).toEqual([
      { idtreasure_type: 4, type: 'COPPER', param1: 5000, label: '钱币' },
    ]);
    expect(computeQuizBonusPayout(ORIGIN_QUIZ_BONUS_ROWS, 11, 1)).toEqual([
      { idtreasure_type: 4, type: 'COPPER', param1: 15000, label: '钱币' },
    ]);
    expect(computeQuizBonusPayout(ORIGIN_QUIZ_BONUS_ROWS, 1001, 1)).toEqual([]);
  });
});
