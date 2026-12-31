/**
 * F-12 科举答题结算宝箱组件（符合 /game-ui-ux 规范）。
 *
 * 合规要点：
 * - 弹性布局（max-w + grid + wrap）与安全区留白，适配 1280x720 / 2560x1080 / 1080x2340；
 * - 键盘/手柄可达：radiogroup + 方向键切箱、弹窗出现自动聚焦首可用动作按钮、领奖后焦点落入「再抽一轮」；
 * - 非纯色语义：宝箱配序号、图标与文字状态；文本与底色对比度 ≥ 4.5:1；
 * - 纯事件驱动，无轮询定时器。
 */
import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import {
  AlertCircle,
  BookOpen,
  CheckCircle2,
  Coins,
  Crown,
  Gift,
  Lock,
  PackageOpen,
  Sparkles,
} from 'lucide-react';
import {
  formatQuizTierLabel,
  type QuizBonusRewardItem,
  type QuizStateResponse,
} from '@js/shared';
import { formatNumber } from '../../../lib/format';
import { SealButton } from '../../kit';
import { FOCUS_RING } from '../../lib/styles';

export interface QuizBonusSettlementProps {
  state: QuizStateResponse;
  bankTotal: number;
  busy: string | null;
  errorMessage: string | null;
  claimedBonus: QuizBonusRewardItem[] | null;
  onClaim: (rate: 0 | 1, pick: 0 | 1 | 2) => void;
  onReload: () => void;
}

const CHEST_LABELS = ['宝箱一', '宝箱二', '宝箱三'] as const;

function formatRewardLine(items: readonly QuizBonusRewardItem[]): string {
  if (items.length === 0) return '暂无奖励';
  return items.map((item) => `${item.label} +${formatNumber(item.param1)}`).join(' · ');
}

function scaleRewardItems(
  items: readonly QuizBonusRewardItem[],
  multiplier: number,
): QuizBonusRewardItem[] {
  return items.map((item) => ({ ...item, param1: item.param1 * multiplier }));
}

export function QuizBonusSettlement({
  state,
  bankTotal,
  busy,
  errorMessage,
  claimedBonus,
  onClaim,
  onReload,
}: QuizBonusSettlementProps) {
  const initialPick: 0 | 1 | 2 =
    state.bonusPick === 0 || state.bonusPick === 1 || state.bonusPick === 2
      ? state.bonusPick
      : 0;
  const [selectedPick, setSelectedPick] = useState<0 | 1 | 2>(initialPick);
  const singleClaimBtnRef = useRef<HTMLButtonElement | null>(null);
  const reloadBtnRef = useRef<HTMLButtonElement | null>(null);
  const chestRefs = useRef<Array<HTMLButtonElement | null>>([null, null, null]);

  useEffect(() => {
    if (state.bonusPick === 0 || state.bonusPick === 1 || state.bonusPick === 2) {
      setSelectedPick(state.bonusPick);
    }
  }, [state.bonusPick, state.roundId]);

  // 结算卡片首次出现或领奖状态切换时，自动把焦点移到当前首选可用动作按钮
  useEffect(() => {
    if (state.bonusPending) {
      singleClaimBtnRef.current?.focus();
    } else {
      reloadBtnRef.current?.focus();
    }
  }, [state.roundId, state.bonusPending, state.bonusClaimed]);

  const accuracyPct =
    state.totalQuestions > 0
      ? Math.floor((state.correctCount * 100) / state.totalQuestions)
      : 0;
  const tierLabel = formatQuizTierLabel(state.scoreRank);
  const singleText = formatRewardLine(state.tierBonus);
  const tripleBonus = scaleRewardItems(state.tierBonus, 3);
  const tripleText = formatRewardLine(tripleBonus);
  const actualClaimedList =
    claimedBonus ??
    (state.bonusClaimed
      ? scaleRewardItems(state.tierBonus, state.bonusRate === 1 ? 3 : 1)
      : null);
  const claiming = busy === 'quiz:bonus:0' || busy === 'quiz:bonus:1';
  const reloading = busy === 'quiz:reload';

  const handleChestKeyDown = (index: 0 | 1 | 2, event: KeyboardEvent<HTMLButtonElement>) => {
    if (!state.bonusPending || claiming) return;
    let next: 0 | 1 | 2 | null = null;
    if (event.key === 'ArrowRight' || event.key === 'ArrowDown') {
      next = ((index + 1) % 3) as 0 | 1 | 2;
    } else if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') {
      next = ((index + 2) % 3) as 0 | 1 | 2;
    }
    if (next !== null) {
      event.preventDefault();
      setSelectedPick(next);
      chestRefs.current[next]?.focus();
    }
  };

  return (
    <section
      aria-label="科举答题结算"
      data-testid="quiz-bonus-settlement"
      className="thin-scroll h-full min-h-0 w-full overflow-y-auto px-4 pt-1 pb-[max(0.75rem,env(safe-area-inset-bottom))]"
    >
      <div className="mx-auto flex min-h-full w-full max-w-[780px] flex-col justify-center py-1">
        <div className="rounded-[20px] border border-gold-300/35 bg-ink-950/90 p-3.5 sm:px-5 sm:py-4">
          <div className="flex flex-wrap items-center justify-between gap-2.5">
            <div className="flex items-center gap-2.5">
              <BookOpen size={22} className="shrink-0 text-gold-200" aria-hidden="true" />
              <div>
                <h3 className="font-display text-[19px] font-semibold text-gold-100">
                  本轮答题结算
                </h3>
                <p className="text-[13px] text-mist-100" data-testid="quiz-settlement-summary">
                  答对 {state.correctCount} / {state.totalQuestions} 题（正确率 {accuracyPct}%） ·{' '}
                  {tierLabel}
                  {state.scoreRank !== null ? ` · 映射名次 #${state.scoreRank}` : ''}
                </p>
              </div>
            </div>
            <span
              className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-[12px] font-medium ${
                state.bonusClaimed
                  ? 'border-jade-300/50 bg-jade-900/60 text-jade-100'
                  : 'border-gold-300/50 bg-amber-950/60 text-gold-100'
              }`}
            >
              {state.bonusClaimed ? (
                <>
                  <CheckCircle2 size={14} aria-hidden="true" />
                  宝箱已领取
                </>
              ) : (
                <>
                  <Sparkles size={14} aria-hidden="true" />
                  待领结算宝箱
                </>
              )}
            </span>
          </div>

          {/* 3 个同档宝箱（支持鼠标与键盘方向键选择） */}
          <div
            role="radiogroup"
            aria-label="选择科举结算宝箱（三个宝箱奖励相同）"
            className="mt-3 grid grid-cols-1 gap-2.5 sm:grid-cols-3"
          >
            {([0, 1, 2] as const).map((idx) => {
              const isSelected = selectedPick === idx;
              const isOpened =
                state.bonusClaimed && (state.bonusRate === 1 || state.bonusPick === idx);
              const ChestIcon = isOpened ? PackageOpen : Gift;
              return (
                <button
                  key={idx}
                  ref={(el) => {
                    chestRefs.current[idx] = el;
                  }}
                  type="button"
                  role="radio"
                  aria-checked={isSelected}
                  data-testid={`quiz-chest-${idx}`}
                  disabled={!state.bonusPending || claiming}
                  onClick={() => setSelectedPick(idx)}
                  onKeyDown={(event) => handleChestKeyDown(idx, event)}
                  className={`flex min-h-[88px] flex-col items-center justify-center gap-1 rounded-[14px] border px-3 py-2.5 text-center transition ${
                    isOpened
                      ? 'border-jade-300/60 bg-jade-950/60 text-jade-100'
                      : isSelected
                        ? 'border-gold-200 bg-amber-950/55 text-gold-100'
                        : 'border-white/25 bg-ink-900/90 text-mist-100 hover:border-gold-300/60'
                  } disabled:cursor-default disabled:opacity-90 ${FOCUS_RING}`}
                >
                  <ChestIcon
                    size={22}
                    className={isOpened ? 'text-jade-200' : 'text-gold-200'}
                    aria-hidden="true"
                  />
                  <span className="text-[14px] font-semibold">{CHEST_LABELS[idx]}</span>
                  <span className="text-[12px] text-mist-100">{singleText}</span>
                  <span className="text-[11px] font-medium text-gold-200">
                    {isOpened
                      ? '已开启'
                      : isSelected && state.bonusPending
                        ? '当前选中'
                        : '同档等值'}
                  </span>
                </button>
              );
            })}
          </div>

          {/* 领奖结果提示 */}
          {state.bonusClaimed && actualClaimedList ? (
            <div
              role="status"
              data-testid="quiz-bonus-claimed-banner"
              className="mt-3 flex flex-wrap items-center gap-2 rounded-[14px] border border-jade-300/50 bg-jade-950/60 px-3.5 py-2 text-[13px] text-jade-100"
            >
              <CheckCircle2 size={16} className="shrink-0 text-jade-200" aria-hidden="true" />
              <span>
                本轮已领取（
                {state.bonusRate === 1
                  ? `全部领取 · 消耗 ${state.takeAllCost} 元宝`
                  : '单次领取'}
                ）：
                {formatRewardLine(actualClaimedList)}
              </span>
            </div>
          ) : null}

          {/* 错误提示 */}
          {errorMessage ? (
            <div
              role="alert"
              data-testid="quiz-bonus-error"
              className="mt-3 flex items-center gap-2 rounded-[14px] border border-rose-300/60 bg-rose-950/75 px-3.5 py-2 text-[13px] text-rose-100"
            >
              <AlertCircle size={16} className="shrink-0 text-rose-200" aria-hidden="true" />
              <span>{errorMessage}</span>
            </div>
          ) : null}

          {/* 动作区 */}
          <div className="mt-3 flex flex-col gap-2 border-t border-white/15 pt-3">
            {state.bonusPending ? (
              <div className="flex flex-wrap items-center justify-center gap-3">
                <SealButton
                  ref={singleClaimBtnRef}
                  data-testid="quiz-claim-single"
                  loading={busy === 'quiz:bonus:0'}
                  disabled={claiming || reloading}
                  onClick={() => onClaim(0, selectedPick)}
                  className="min-w-[168px] px-4"
                >
                  <Gift size={16} className="mr-1.5 inline-block" aria-hidden="true" />
                  单次领取（{CHEST_LABELS[selectedPick]}）
                </SealButton>

                {state.canTakeAll ? (
                  <SealButton
                    variant="secondary"
                    data-testid="quiz-claim-all"
                    title={state.takeAllTip}
                    aria-label={`全部领取（消耗 ${state.takeAllCost} 元宝），${state.takeAllTip}`}
                    loading={busy === 'quiz:bonus:1'}
                    disabled={claiming || reloading}
                    onClick={() => onClaim(1, selectedPick)}
                    className="min-w-[210px] px-4"
                  >
                    <Crown size={16} className="mr-1.5 inline-block text-gold-200" aria-hidden="true" />
                    全部领取（消耗 {state.takeAllCost} 元宝）
                  </SealButton>
                ) : (
                  <div
                    data-testid="quiz-takeall-locked"
                    className="inline-flex items-center gap-1.5 rounded-[12px] border border-white/20 bg-ink-900/90 px-3 py-2 text-[12px] text-mist-100"
                  >
                    <Lock size={14} className="shrink-0 text-gold-200" aria-hidden="true" />
                    <span>
                      VIP{state.takeAllMinVip} 解锁「全部领取」（消耗 {state.takeAllCost} 元宝，三箱奖励 ×3）
                    </span>
                  </div>
                )}
              </div>
            ) : null}

            {state.bonusPending && state.canTakeAll ? (
              <p className="flex flex-wrap items-center justify-center gap-1.5 text-center text-[12px] text-mist-100">
                <Coins size={14} className="shrink-0 text-gold-200" aria-hidden="true" />
                <span>
                  {state.takeAllTip}：消耗 {state.takeAllCost} 元宝，三箱全开可得 {tripleText}
                </span>
              </p>
            ) : null}

            {state.bonusPending ? (
              <p
                data-testid="quiz-pending-reload-hint"
                className="text-center text-[12px] text-gold-200/90"
              >
                请先领取本轮结算宝箱后再开启下一组题目
              </p>
            ) : (
              <div className="flex justify-center">
                <SealButton
                  ref={reloadBtnRef}
                  variant="primary"
                  data-testid="quiz-reload-btn"
                  loading={reloading}
                  disabled={claiming || reloading}
                  onClick={onReload}
                  className="min-w-[180px] px-4"
                >
                  {state.dailyBonusClaimed
                    ? `练习抽题 · ${bankTotal} 题库`
                    : `再抽一轮 · ${bankTotal} 题库`}
                </SealButton>
              </div>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
