import { useCallback, useEffect, useRef, useState } from 'react';
import { RefreshCw, Sparkles } from 'lucide-react';
import {
  PRACTICE_EXCHANGE_EXP_MIN_LEVEL,
  PRACTICE_EXCHANGE_MONEY_MIN_LEVEL,
  type PracticeExchangeActionResponse,
  type PracticeExchangeKind,
  type PracticeExchangeStateResponse,
} from '@js/shared';
import { formatNumber } from '../../../lib/format';
import { FOCUS_RING } from '../../lib/styles';
import { SealButton, StatLine } from '../../kit';
import { practiceExchangeApi } from '../../../net/practice-exchange-api';
import { usePlayerStore } from '../../../stores/player-store';
import { useUiStore } from '../../../stores/ui-store';

export type PracticeExchangeTone = 'dark' | 'scroll';

const CARD_CLASS_DARK =
  'flex min-w-0 flex-col rounded-[20px] border border-gold-300/20 bg-ink-950/45 p-3 shadow-[inset_0_1px_0_rgba(242,213,143,0.08)]';
const CARD_CLASS_SCROLL = 'scroll-card flex min-w-0 flex-col rounded-[12px] p-3';

export interface PracticeExchangeViewProps {
  state: PracticeExchangeStateResponse | null;
  lastResult?: PracticeExchangeActionResponse | null;
  busyKind?: PracticeExchangeKind | null;
  loading?: boolean;
  error?: string | null;
  /** 视觉主题：默认深墨色（养成面板），scroll 适配万宝天阁暖浅卷轴主题 */
  tone?: PracticeExchangeTone;
  /** 元宝余额来自 player-store 快照（state 响应只含经验与修为） */
  goldBalance?: number;
  /** 铜钱余额来自 player-store 快照 */
  copperBalance?: number;
  onReload?: () => void;
  onExchange?: (kind: PracticeExchangeKind) => void;
}

/** 按服务端契约推导按钮禁用原因；同一份规则供展示与容器使用。 */
export function resolveDisabledReason(
  kind: PracticeExchangeKind,
  state: PracticeExchangeStateResponse,
  goldBalance = 0,
  copperBalance = 0,
): string | null {
  if (kind === 'copper') {
    if (state.level < PRACTICE_EXCHANGE_MONEY_MIN_LEVEL) {
      return `Lv.${PRACTICE_EXCHANGE_MONEY_MIN_LEVEL} 解锁`;
    }
    if (state.copperRemaining <= 0 || state.nextMoneyCost === null) {
      return `今日 ${state.moneyLimit} 次已用完`;
    }
    if (copperBalance < state.nextMoneyCost) {
      return `铜钱不足（需 ${formatNumber(state.nextMoneyCost)}，当前 ${formatNumber(copperBalance)}）`;
    }
    return null;
  }

  if (state.level < PRACTICE_EXCHANGE_EXP_MIN_LEVEL) {
    return `Lv.${PRACTICE_EXCHANGE_EXP_MIN_LEVEL} 解锁`;
  }
  if (
    state.expRemaining <= 0 ||
    state.nextExpCost === null ||
    (kind === 'gold' && state.nextGoldCost === null)
  ) {
    return `今日共享 ${state.expGoldLimit} 次已用完`;
  }
  if (state.experience < state.nextExpCost) {
    return `经验不足（需 ${formatNumber(state.nextExpCost)}，当前 ${formatNumber(state.experience)}）`;
  }
  const goldCost = state.nextGoldCost ?? 0;
  if (kind === 'gold' && goldBalance < goldCost) {
    return `元宝不足（需 ${formatNumber(goldCost)}，当前 ${formatNumber(goldBalance)}）`;
  }
  return null;
}

export function formatExchangeResultTitle(result: PracticeExchangeActionResponse): string {
  if (result.cri === 2) return '2倍暴击！';
  if (result.cri === 1) return '1.5倍暴击！';
  return result.kind === 'copper' ? '铜钱兑换成功' : '兑换成功';
}

function formatCosts(result: PracticeExchangeActionResponse): string {
  const parts: string[] = [];
  if (result.expCost > 0) parts.push(`经验 ${formatNumber(result.expCost)}`);
  if (result.goldCost > 0) parts.push(`元宝 ${formatNumber(result.goldCost)}`);
  if (result.moneyCost > 0) parts.push(`铜钱 ${formatNumber(result.moneyCost)}`);
  return parts.length > 0 ? parts.join(' + ') : '无消耗';
}

interface ExchangeCardProps {
  testId: string;
  title: string;
  subtitle: string;
  lines: ReadonlyArray<{ label: string; value: string }>;
  note?: string;
  disabledReason: string | null;
  busy: boolean;
  anyBusy: boolean;
  tone: PracticeExchangeTone;
  onExchange: () => void;
}

function ExchangeCard({
  testId,
  title,
  subtitle,
  lines,
  note,
  disabledReason,
  busy,
  anyBusy,
  tone,
  onExchange,
}: ExchangeCardProps) {
  const isScroll = tone === 'scroll';
  return (
    <article className={isScroll ? CARD_CLASS_SCROLL : CARD_CLASS_DARK} data-testid={testId}>
      <div className="flex items-baseline justify-between gap-2">
        <h4
          className={
            isScroll
              ? 'font-display text-[15px] font-bold text-[#232938]'
              : 'font-display text-[16px] font-semibold text-gold-100'
          }
        >
          {title}
        </h4>
        <span
          className={
            isScroll ? 'shrink-0 text-[12px] text-[#6e5a3a]' : 'shrink-0 text-[12px] text-mist-300'
          }
        >
          {subtitle}
        </span>
      </div>
      <div className="mt-1 min-w-0 flex-1">
        {lines.map((line) =>
          isScroll ? (
            <div
              key={line.label}
              className="flex min-h-[34px] items-center justify-between gap-3 border-b border-[#e5d9bf] py-1 last:border-b-0"
            >
              <span className="min-w-0 text-[12px] leading-snug text-[#5d6475]">{line.label}</span>
              <span className="shrink-0 tabular-nums text-[14px] font-semibold leading-snug text-[#232938]">
                {line.value}
              </span>
            </div>
          ) : (
            <StatLine key={line.label} label={line.label} value={line.value} className="py-1" />
          ),
        )}
        {note ? (
          <p
            className={
              isScroll
                ? 'mt-1.5 text-[12px] leading-5 text-[#5d6475]'
                : 'mt-1 text-[12px] leading-5 text-mist-300'
            }
          >
            {note}
          </p>
        ) : null}
      </div>
      <div className="mt-2 flex flex-col gap-1.5">
        {disabledReason ? (
          <p
            className={
              isScroll
                ? 'text-[12px] leading-5 text-[#a83324]'
                : 'text-[12px] leading-5 text-cinnabar-400'
            }
            data-testid={`${testId}-reason`}
          >
            {disabledReason}
          </p>
        ) : null}
        {isScroll ? (
          <button
            type="button"
            disabled={disabledReason !== null || anyBusy}
            onClick={onExchange}
            className={`seal-cta inline-flex min-h-[44px] w-full items-center justify-center gap-1.5 rounded-[10px] px-4 text-[13px] font-bold transition-[transform,filter,opacity] duration-150 ease-[cubic-bezier(0.22,1,0.36,1)] active:scale-[0.97] disabled:cursor-not-allowed disabled:opacity-45 motion-reduce:transition-none ${FOCUS_RING}`}
          >
            <Sparkles size={15} aria-hidden="true" />
            {busy ? '兑换中…' : title}
          </button>
        ) : (
          <SealButton
            variant="secondary"
            className="w-full"
            disabled={disabledReason !== null || anyBusy}
            loading={busy}
            onClick={onExchange}
          >
            <Sparkles size={15} aria-hidden="true" />
            {title}
          </SealButton>
        )}
      </div>
    </article>
  );
}

/** 纯展示组件：三档消耗、共享次数、禁用原因与暴击横幅，供 node 环境 renderToStaticMarkup 测试。 */
export function PracticeExchangeView({
  state,
  lastResult = null,
  busyKind = null,
  loading = false,
  error = null,
  tone = 'dark',
  goldBalance = 0,
  copperBalance = 0,
  onReload,
  onExchange,
}: PracticeExchangeViewProps) {
  const isScroll = tone === 'scroll';
  const handleExchange = (kind: PracticeExchangeKind): void => {
    onExchange?.(kind);
  };

  return (
    <div
      className={
        isScroll
          ? 'flex h-full min-h-0 flex-col gap-2.5'
          : 'thin-scroll flex h-full min-h-0 flex-col gap-2.5 px-3 pb-3 pt-2'
      }
      data-testid="practice-exchange-panel"
    >
      <div
        className={
          isScroll
            ? 'scroll-tray flex shrink-0 flex-wrap items-center justify-between gap-2 rounded-[10px] px-3 py-2'
            : 'flex shrink-0 flex-wrap items-center justify-between gap-2 rounded-[18px] border border-gold-300/20 bg-ink-950/45 px-3 py-2'
        }
      >
        <div className="flex items-baseline gap-2">
          <span className={isScroll ? 'text-[13px] text-[#5d6475]' : 'text-[13px] text-mist-300'}>
            当前修为
          </span>
          <strong
            className={
              isScroll
                ? 'font-display text-[20px] font-bold tabular-nums text-[#7c5312]'
                : 'font-display text-[20px] font-semibold tabular-nums text-gold-100'
            }
            data-testid="practice-exchange-balance"
          >
            {formatNumber(state?.practice ?? 0)}
          </strong>
        </div>
        {state ? (
          <span
            className={
              isScroll
                ? 'tabular-nums text-[12px] text-[#5d6475]'
                : 'text-[12px] text-mist-300'
            }
          >
            主公 Lv.{state.level} · 经验 {formatNumber(state.experience)} · 元宝{' '}
            {formatNumber(goldBalance)} · 铜钱 {formatNumber(copperBalance)}
          </span>
        ) : null}
        {onReload ? (
          <button
            type="button"
            data-testid="practice-exchange-reload"
            onClick={onReload}
            className={
              isScroll
                ? `inline-flex min-h-[44px] items-center gap-1 rounded-[10px] border border-[rgba(168,134,72,0.42)] bg-[#efe7d4] px-3 text-[12px] font-semibold text-[#232938] transition-[background-color,border-color] duration-150 hover:border-[#9a6c1c] hover:bg-[#e5d9be] motion-reduce:transition-none ${FOCUS_RING}`
                : `inline-flex min-h-[44px] items-center gap-1 rounded-full border border-gold-300/35 px-3 text-[12px] font-semibold text-gold-100 hover:bg-white/6 ${FOCUS_RING}`
            }
          >
            <RefreshCw size={14} aria-hidden="true" />
            刷新
          </button>
        ) : null}
      </div>

      {error ? (
        <div
          className={
            isScroll
              ? 'shrink-0 rounded-[10px] border border-[#b83b2a]/35 bg-[#b83b2a]/10 px-3 py-2 text-[12px] text-[#9e2b1c]'
              : 'shrink-0 rounded-[16px] border border-cinnabar-400/35 bg-cinnabar-400/10 px-3 py-2 text-[12px] text-cinnabar-400'
          }
          data-testid="practice-exchange-error"
        >
          修为兑换加载失败：{error}
        </div>
      ) : null}

      {lastResult ? (
        <div
          className={
            isScroll
              ? 'shrink-0 rounded-[10px] border border-[rgba(168,134,72,0.42)] bg-[#fbf5e4] px-3 py-2'
              : 'shrink-0 rounded-[18px] border border-gold-300/40 bg-gold-300/10 px-3 py-2'
          }
          data-testid="practice-exchange-result"
        >
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <span
              className={
                isScroll
                  ? 'font-display text-[15px] font-bold text-[#232938]'
                  : 'font-display text-[15px] font-semibold text-gold-100'
              }
            >
              {formatExchangeResultTitle(lastResult)}
            </span>
            <span
              className={
                isScroll
                  ? 'text-[14px] font-semibold tabular-nums text-[#1b6f52]'
                  : 'text-[14px] font-semibold tabular-nums text-jade-200'
              }
            >
              获得修为 +{formatNumber(lastResult.practiceGained)}
            </span>
          </div>
          <p
            className={
              isScroll
                ? 'mt-1 text-[12px] leading-5 text-[#3b4252]'
                : 'mt-1 text-[12px] leading-5 text-mist-200'
            }
          >
            本次扣费：{formatCosts(lastResult)}；基础产出 {formatNumber(lastResult.basePractice)}
            {lastResult.cri === 0 && lastResult.kind !== 'copper' ? '（未暴击）' : ''}
          </p>
          <p
            className={
              isScroll
                ? 'text-[12px] leading-5 text-[#5d6475]'
                : 'text-[12px] leading-5 text-mist-300'
            }
          >
            最新次数：经验 {lastResult.expTimes} 次 · 元宝 {lastResult.goldTimes} 次 / 共享{' '}
            {lastResult.expLimit} 次；铜钱 {lastResult.moneyTimes} 次 / {lastResult.moneyLimit} 次
          </p>
        </div>
      ) : null}

      {state === null ? (
        <div
          className={
            isScroll
              ? 'scroll-card flex flex-1 items-center justify-center rounded-[12px] py-6 text-[13px] text-[#5d6475]'
              : 'flex flex-1 items-center justify-center text-[13px] text-mist-300'
          }
        >
          {loading ? '正在读取修为兑换状态…' : '暂无修为兑换配置'}
        </div>
      ) : (
        <>
          {state.level < PRACTICE_EXCHANGE_EXP_MIN_LEVEL ? (
            <p
              className={
                isScroll
                  ? 'shrink-0 rounded-[10px] border border-[rgba(168,134,72,0.34)] bg-[#faf4e4] px-3 py-2 text-[12px] leading-5 text-[#7c5312]'
                  : 'shrink-0 rounded-[14px] border border-gold-300/20 bg-ink-950/35 px-3 py-2 text-[12px] leading-5 text-gold-200'
              }
              data-testid="practice-exchange-unlock-preview"
            >
              Lv.{PRACTICE_EXCHANGE_EXP_MIN_LEVEL} 开放修为兑换 · Lv.
              {PRACTICE_EXCHANGE_MONEY_MIN_LEVEL} 开放铜钱兑换（当前 Lv.{state.level}）
            </p>
          ) : null}

          <div className="thin-scroll grid min-h-0 flex-1 grid-cols-1 gap-2.5 overflow-y-auto md:grid-cols-3">
            <ExchangeCard
              testId="practice-exchange-exp-card"
              title="经验兑换"
              subtitle={`当前等级 Lv.${state.level}`}
              lines={[
                { label: '兑换费率', value: state.ratePct === null ? '—' : `${state.ratePct}%` },
                {
                  label: '消耗经验',
                  value: state.nextExpCost === null ? '—' : formatNumber(state.nextExpCost),
                },
                { label: '基础产出修为', value: formatNumber(state.basePractice) },
                {
                  label: '共享剩余次数',
                  value: `${state.expRemaining}/${state.expGoldLimit}`,
                },
              ]}
              note={`经验 ${state.expTimes} 次 · 元宝 ${state.goldTimes} 次；经验与元宝共享每日 ${state.expGoldLimit} 次`}
              disabledReason={resolveDisabledReason('exp', state, goldBalance, copperBalance)}
              busy={busyKind === 'exp'}
              anyBusy={busyKind !== null}
              tone={tone}
              onExchange={() => handleExchange('exp')}
            />

            <ExchangeCard
              testId="practice-exchange-gold-card"
              title="元宝兑换"
              subtitle={`当前等级 Lv.${state.level}`}
              lines={[
                {
                  label: '消耗经验',
                  value: state.nextExpCost === null ? '—' : formatNumber(state.nextExpCost),
                },
                {
                  label: '同时消耗元宝',
                  value: state.nextGoldCost === null ? '—' : formatNumber(state.nextGoldCost),
                },
                {
                  label: '基础产出修为',
                  value: formatNumber(state.basePracticeGold),
                },
                {
                  label: '共享剩余次数',
                  value: `${state.goldRemaining}/${state.expGoldLimit}`,
                },
              ]}
              note={`暴击概率：70% 1倍 / 20% 1.5倍 / 10% 2倍；经验与元宝共享每日 ${state.expGoldLimit} 次`}
              disabledReason={resolveDisabledReason('gold', state, goldBalance, copperBalance)}
              busy={busyKind === 'gold'}
              anyBusy={busyKind !== null}
              tone={tone}
              onExchange={() => handleExchange('gold')}
            />

            <ExchangeCard
              testId="practice-exchange-copper-card"
              title="铜钱兑换"
              subtitle={`Lv.${PRACTICE_EXCHANGE_MONEY_MIN_LEVEL} 开放`}
              lines={[
                {
                  label: '消耗铜钱',
                  value: state.nextMoneyCost === null ? '—' : formatNumber(state.nextMoneyCost),
                },
                { label: '固定收益修为', value: formatNumber(state.moneyPractice) },
                {
                  label: '兑换次数',
                  value: `${state.moneyTimes}/${state.moneyLimit}（剩余 ${state.copperRemaining}）`,
                },
              ]}
              note="铜钱兑换无暴击，收益固定。"
              disabledReason={resolveDisabledReason('copper', state, goldBalance, copperBalance)}
              busy={busyKind === 'copper'}
              anyBusy={busyKind !== null}
              tone={tone}
              onExchange={() => handleExchange('copper')}
            />
          </div>
        </>
      )}
    </div>
  );
}

export interface PracticeExchangeSectionProps {
  tone?: PracticeExchangeTone;
}

/** 容器：挂载拉取 state、发意图、刷新权威状态与顶部资源栏。 */
export function PracticeExchangeSection({ tone = 'dark' }: PracticeExchangeSectionProps = {}) {
  const snapshot = usePlayerStore((store) => store.snapshot);
  const [state, setState] = useState<PracticeExchangeStateResponse | null>(null);
  const [lastResult, setLastResult] = useState<PracticeExchangeActionResponse | null>(null);
  const [busyKind, setBusyKind] = useState<PracticeExchangeKind | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const busyRef = useRef(false);
  const loadSeqRef = useRef(0);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const loadState = useCallback(async (showError: boolean) => {
    const seq = ++loadSeqRef.current;
    try {
      const next = await practiceExchangeApi.getState(true);
      if (!mountedRef.current || seq !== loadSeqRef.current) return;
      setState(next);
      setError(null);
    } catch (err) {
      if (!mountedRef.current || seq !== loadSeqRef.current) return;
      if (showError) {
        setError(err instanceof Error ? err.message : '读取修为兑换状态失败');
      }
    } finally {
      if (mountedRef.current && seq === loadSeqRef.current) setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadState(true);
  }, [loadState]);

  const handleExchange = useCallback(
    async (kind: PracticeExchangeKind) => {
      if (busyRef.current) return;
      busyRef.current = true;
      setBusyKind(kind);
      try {
        const result = await practiceExchangeApi.exchange(kind);
        if (!mountedRef.current) return;
        setLastResult(result);
        setError(null);
        const title = formatExchangeResultTitle(result);
        useUiStore.getState().pushToast({
          tone: 'reward',
          title,
          message: `扣费 ${formatCosts(result)}，获得修为 ${formatNumber(result.practiceGained)}`,
        });
        // 并行刷新修为兑换状态与主城资源快照，保证元宝/铜钱/经验与下次消耗同步到位。
        await Promise.all([
          loadState(false),
          usePlayerStore.getState().fetchState({ silent: true }),
        ]);
      } catch (err) {
        if (!mountedRef.current) return;
        setError(err instanceof Error ? err.message : '兑换失败，请稍后重试');
      } finally {
        busyRef.current = false;
        if (mountedRef.current) setBusyKind(null);
      }
    },
    [loadState],
  );

  return (
    <PracticeExchangeView
      state={state}
      lastResult={lastResult}
      busyKind={busyKind}
      loading={loading}
      error={error}
      tone={tone}
      goldBalance={snapshot?.player.gold ?? 0}
      copperBalance={snapshot?.player.copper ?? 0}
      onReload={() => void loadState(true)}
      onExchange={(kind) => void handleExchange(kind)}
    />
  );
}
