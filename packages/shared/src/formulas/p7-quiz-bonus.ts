/**
 * F-12 科举答题结算奖励纯公式（S1 最小落地口径）。
 *
 * 已拍板规则（PARITY-P2-PRODUCT-DECISIONS.md D-F12）：
 * - 正确率映射名次（不做排行榜，整数判定避免浮点误差）：
 *   100% -> 1（1~3 档）；70%..99% -> 4（4~10 档）；其余 0..69% -> 11（11~1000 档）。
 * - 单次领取 rate=0：三箱同奖（1× 该档奖励），pick（0/1/2）仅作审计记录。
 * - VIP≥3 全领 rate=1：扣除 50 金币 gold（consume_tips#31），三箱全开 = 该档奖励 ×3。
 */
import type { QuizBonusRewardItem, QuizBonusRow } from '../schemas/p7-quiz.schema.js';

export const QUIZ_TAKE_ALL_COST = 50;
export const QUIZ_TAKE_ALL_MIN_VIP = 3;
export const QUIZ_TAKE_ALL_TIP = '答题领取全部宝箱';
export const QUIZ_TREASURE_TYPE_MONEY = 4;
export const QUIZ_TREASURE_TYPE_REPUTATION = 18;
export const QUIZ_ROUND_SIZE = 10;
export const QUIZ_DAILY_LIMIT = 20;
export const QUIZ_DAILY_BONUS_ROUND_LIMIT = 1;

/** 根据本轮正确题数与总题数映射固定档位下限名次（1 / 4 / 11）。 */
export function resolveQuizScoreRank(correctCount: number, totalQuestions: number): number {
  if (!Number.isFinite(totalQuestions) || totalQuestions <= 0) {
    return 11;
  }
  const safeTotal = Math.floor(totalQuestions);
  if (safeTotal <= 0) return 11;
  const rawCorrect = Number.isFinite(correctCount) ? Math.floor(correctCount) : 0;
  const safeCorrect = Math.max(0, Math.min(safeTotal, rawCorrect));
  if (safeCorrect === safeTotal) {
    return 1;
  }
  if (safeCorrect * 100 >= safeTotal * 70) {
    return 4;
  }
  return 11;
}

/** 按名次查找 quiz_bonuss 命中档位的全部条目；超出配置区间返回空数组。 */
export function resolveQuizBonusTier(
  rows: readonly QuizBonusRow[],
  scoreRank: number,
): QuizBonusRow[] {
  if (!Number.isInteger(scoreRank) || scoreRank <= 0) {
    return [];
  }
  return rows
    .filter((row) => scoreRank >= row.rank_min && scoreRank <= row.rank_max)
    .sort((a, b) => a.id - b.id);
}

/** 将档位配置映射为结算发奖列表（rate=0 为单箱 1×，rate=1 为三箱全开 3×）。 */
export function computeQuizBonusPayout(
  rows: readonly QuizBonusRow[],
  scoreRank: number,
  rate: 0 | 1,
): QuizBonusRewardItem[] {
  const tier = resolveQuizBonusTier(rows, scoreRank);
  const multiplier = rate === 1 ? 3 : 1;
  const items: QuizBonusRewardItem[] = [];
  for (const row of tier) {
    if (row.idtreasure_type === QUIZ_TREASURE_TYPE_MONEY) {
      items.push({
        idtreasure_type: QUIZ_TREASURE_TYPE_MONEY,
        type: 'COPPER',
        param1: row.param1 * multiplier,
        label: '钱币',
      });
    } else if (row.idtreasure_type === QUIZ_TREASURE_TYPE_REPUTATION) {
      items.push({
        idtreasure_type: QUIZ_TREASURE_TYPE_REPUTATION,
        type: 'REPUTATION',
        param1: row.param1 * multiplier,
        label: '声望',
      });
    }
  }
  return items;
}

/** 返回名次所属档位的展示标签。 */
export function formatQuizTierLabel(scoreRank: number | null): string {
  if (scoreRank === null) return '未结算';
  if (scoreRank >= 1 && scoreRank <= 3) return '状元档（第 1~3 名）';
  if (scoreRank >= 4 && scoreRank <= 10) return '进士档（第 4~10 名）';
  if (scoreRank >= 11 && scoreRank <= 1000) return '举人档（第 11~1000 名）';
  return '未入档';
}
