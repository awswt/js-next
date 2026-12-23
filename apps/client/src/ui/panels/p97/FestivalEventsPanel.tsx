import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react';
import {
  CalendarHeart,
  Check,
  Clock3,
  Coins,
  Gift,
  RefreshCw,
  Snowflake,
  Sparkles,
  Ticket,
} from 'lucide-react';
import type {
  P97ChristmasRechargeTier,
  P97FestivalDrawResponse,
  P97FestivalEventKey,
  P97FestivalStateQuery,
  P97FestivalTier,
  P97FestivalWave,
  P97FestivalsStateResponse,
  Wp14bRawReward,
} from '@js/shared';
import { p97FestivalsApi } from '../../../net/p97-festivals-api';
import { usePlayerStore } from '../../../stores/player-store';
import { useUiStore } from '../../../stores/ui-store';
import { PaymentGateNotice } from '../../components/PaymentGateNotice';
import { SealButton } from '../../kit';
import { FOCUS_RING } from '../../lib/styles';

const EVENT_META: ReadonlyArray<{
  key: P97FestivalEventKey;
  label: string;
  icon: typeof CalendarHeart;
  detail: string;
}> = [
  {
    key: 'festival_lottery',
    label: '周年庆典',
    icon: Sparkles,
    detail: '五档成长轮盘 · 免费抽取 · 元宝续抽',
  },
  {
    key: 'cny_lottery',
    label: '春节祈福',
    icon: Ticket,
    detail: '十二项祈福池 · 本轮特殊保底',
  },
  {
    key: 'christmas',
    label: '圣诞雪夜',
    icon: Snowflake,
    detail: '主奖池 · 雪晶商店 · 累抽与充值宝箱',
  },
];

const CARD =
  'rounded-2xl border border-gold-300/15 bg-ink-950/40 p-3 shadow-[0_10px_28px_rgba(0,0,0,0.16)]';
const CHIP =
  'inline-flex items-center gap-1 rounded-full border border-gold-300/20 bg-white/[0.05] px-2 py-1 text-[12px] text-mist-200';
const ACTION = `inline-flex min-h-[44px] items-center justify-center gap-1 rounded-lg border border-gold-300/35 bg-gold-300/10 px-3 text-[12px] font-semibold text-gold-100 hover:border-gold-200/75 hover:bg-gold-300/15 disabled:cursor-not-allowed disabled:border-white/10 disabled:bg-white/[0.03] disabled:text-mist-500 ${FOCUS_RING}`;

function rewardText(rewards: readonly Wp14bRawReward[]): string {
  if (rewards.length === 0) return '无奖励';
  return rewards
    .slice(0, 4)
    .map((reward) => `${reward.label}×${reward.amount}`)
    .join('、');
}

function buildWaveQuery(
  eventKey: P97FestivalEventKey,
  waveId: number,
): P97FestivalStateQuery {
  if (eventKey === 'festival_lottery') return { festivalWaveId: waveId };
  if (eventKey === 'cny_lottery') return { cnyWaveId: waveId };
  return { christmasWaveId: waveId };
}

function RawRewardPills({ rewards }: { rewards: readonly Wp14bRawReward[] }) {
  if (rewards.length === 0) return null;
  return (
    <div className="flex flex-wrap gap-1.5">
      {rewards.slice(0, 4).map((reward, index) => (
        <span key={`${reward.treasureType}-${reward.param0 ?? 0}-${index}`} className={CHIP}>
          {reward.label} × {reward.amount}
        </span>
      ))}
    </div>
  );
}

function TierList({
  tiers,
  busyKey,
  onClaim,
}: {
  tiers: readonly P97FestivalTier[];
  busyKey: string | null;
  onClaim: (tier: P97FestivalTier) => void;
}) {
  if (tiers.length === 0) {
    return <p className="text-[12px] text-mist-400">该波次没有额外累计档位。</p>;
  }
  return (
    <div className="grid grid-cols-1 gap-2 md:grid-cols-2">
      {tiers.map((tier) => {
        const key = `tier:${tier.waveId}:${tier.tierId}`;
        const percent = Math.min(
          100,
          Math.round((tier.drawProgress / Math.max(1, tier.requiredDraws)) * 100),
        );
        return (
          <article
            key={key}
            className="rounded-xl border border-white/5 bg-white/[0.04] p-3"
            data-testid={key}
          >
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <h4 className="text-[13px] font-semibold text-gold-100">{tier.title}</h4>
                <p className="mt-0.5 text-[12px] text-mist-300">
                  进度 {tier.drawProgress}/{tier.requiredDraws}
                  {tier.reason ? ` · ${tier.reason}` : ''}
                </p>
              </div>
              {tier.claimed ? (
                <span className="inline-flex shrink-0 items-center gap-1 text-[12px] text-jade-300">
                  <Check size={14} aria-hidden="true" />
                  已领
                </span>
              ) : (
                <SealButton
                  variant="secondary"
                  loading={busyKey === key}
                  disabled={busyKey !== null || !tier.claimable}
                  onClick={() => onClaim(tier)}
                  className="shrink-0 px-3"
                >
                  {tier.claimable ? '领取' : '未达标'}
                </SealButton>
              )}
            </div>
            <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-white/[0.06]">
              <div
                className="h-full rounded-full bg-gradient-to-r from-gold-400/80 to-gold-200"
                style={{ width: `${percent}%` }}
              />
            </div>
            <div className="mt-2">
              <RawRewardPills rewards={tier.rawRewards} />
            </div>
          </article>
        );
      })}
    </div>
  );
}

export interface FestivalEventsPanelProps {
  initialEvent?: P97FestivalEventKey;
}

export interface FestivalDrawHistory {
  eventKey: P97FestivalEventKey;
  waveId: number;
  results: P97FestivalDrawResponse['results'];
}

export interface FestivalPanelSessionState {
  eventKey: P97FestivalEventKey;
  lastResults: FestivalDrawHistory | null;
  busyKey: string | null;
  loadError: string | null;
}

export type FestivalPanelSessionAction =
  | { type: 'switch-event'; eventKey: P97FestivalEventKey }
  | { type: 'load-start' }
  | { type: 'load-success' }
  | { type: 'load-error'; message: string }
  | { type: 'action-start'; eventKey: P97FestivalEventKey; key: string }
  | { type: 'action-finish'; eventKey: P97FestivalEventKey; key: string }
  | {
      type: 'draw-result';
      eventKey: P97FestivalEventKey;
      waveId: number;
      results: P97FestivalDrawResponse['results'];
    };

export function createFestivalPanelSession(
  initialEvent: P97FestivalEventKey,
): FestivalPanelSessionState {
  return {
    eventKey: initialEvent,
    lastResults: null,
    busyKey: null,
    loadError: null,
  };
}

export function festivalPanelSessionReducer(
  state: FestivalPanelSessionState,
  action: FestivalPanelSessionAction,
): FestivalPanelSessionState {
  switch (action.type) {
    case 'switch-event':
      return action.eventKey === state.eventKey
        ? state
        : createFestivalPanelSession(action.eventKey);
    case 'load-start':
      return { ...state, loadError: null };
    case 'load-success':
      return { ...state, loadError: null };
    case 'load-error':
      return { ...state, loadError: action.message };
    case 'action-start':
      if (action.eventKey !== state.eventKey || state.busyKey !== null) return state;
      return { ...state, busyKey: action.key };
    case 'action-finish':
      if (action.eventKey !== state.eventKey || state.busyKey !== action.key) return state;
      return { ...state, busyKey: null };
    case 'draw-result':
      if (action.eventKey !== state.eventKey) return state;
      return {
        ...state,
        lastResults: {
          eventKey: action.eventKey,
          waveId: action.waveId,
          results: action.results,
        },
      };
    default:
      return state;
  }
}

export function festivalResultsForWave(
  history: FestivalDrawHistory | null,
  eventKey: P97FestivalEventKey,
  waveId: number | undefined,
): P97FestivalDrawResponse['results'] {
  return history?.eventKey === eventKey && history.waveId === waveId
    ? history.results
    : [];
}

export function rechargeTierActionState(
  windowOpen: boolean,
  tier: Pick<P97ChristmasRechargeTier, 'claimable' | 'unlocked' | 'claimed'>,
): {
  disabled: boolean;
  label: '已领取' | '活动未开放' | '领取' | '暂不可领' | '未解锁';
} {
  if (tier.claimed) return { disabled: true, label: '已领取' };
  if (!windowOpen) return { disabled: true, label: '活动未开放' };
  if (tier.claimable) return { disabled: false, label: '领取' };
  return { disabled: true, label: tier.unlocked ? '暂不可领' : '未解锁' };
}

export function FestivalEventsPanel({
  initialEvent = 'festival_lottery',
}: FestivalEventsPanelProps) {
  const applySnapshot = usePlayerStore((state) => state.applySnapshot);
  const pushToast = useUiStore((state) => state.pushToast);
  const [session, dispatch] = useReducer(
    festivalPanelSessionReducer,
    initialEvent,
    createFestivalPanelSession,
  );
  const { eventKey, lastResults, busyKey, loadError } = session;
  const [state, setState] = useState<P97FestivalsStateResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [selectedWaves, setSelectedWaves] = useState<
    Partial<Record<P97FestivalEventKey, number>>
  >({});
  const actionSeqRef = useRef(0);
  const loadSeqRef = useRef(0);

  const query = useMemo(
    () =>
      selectedWaves[eventKey] !== undefined
        ? buildWaveQuery(eventKey, selectedWaves[eventKey]!)
        : {},
    [eventKey, selectedWaves],
  );

  const load = useCallback(async () => {
    const seq = ++loadSeqRef.current;
    dispatch({ type: 'load-start' });
    setLoading(true);
    try {
      const next = await p97FestivalsApi.state(query);
      if (seq !== loadSeqRef.current) return;
      dispatch({ type: 'load-success' });
      setState(next);
    } catch (error) {
      if (seq !== loadSeqRef.current) return;
      dispatch({
        type: 'load-error',
        message:
          error instanceof Error && error.message
            ? error.message
            : '节日活动状态读取失败，请稍后刷新。',
      });
    } finally {
      if (seq === loadSeqRef.current) setLoading(false);
    }
  }, [query]);

  useEffect(() => {
    void load();
  }, [load]);

  const pool = state?.pools.find((entry) => entry.eventKey === eventKey) ?? null;
  const wave: P97FestivalWave | null =
    pool?.waves.find((entry) => entry.waveId === pool.activeWaveId) ??
    pool?.waves.find((entry) => entry.active) ??
    null;
  const meta = EVENT_META.find((entry) => entry.key === eventKey)!;
  const window = state?.windows.find((entry) => entry.eventKey === eventKey);
  const christmasWindowOpen =
    state?.windows.find((entry) => entry.eventKey === 'christmas')?.open === true;
  const playerGold = usePlayerStore((store) => store.snapshot?.player.gold ?? 0);
  const freeBatchCost = wave
    ? Math.max(0, 1 - wave.freeDrawsRemaining) * wave.drawCostGold
    : 0;
  const tenDrawCost = wave
    ? Math.max(0, 10 - wave.freeDrawsRemaining) * wave.drawCostGold
    : 0;
  const MetaIcon = meta.icon;
  const visibleResults = festivalResultsForWave(lastResults, eventKey, wave?.waveId);

  const switchEvent = (nextEvent: P97FestivalEventKey) => {
    if (nextEvent === eventKey) return;
    actionSeqRef.current += 1;
    loadSeqRef.current += 1;
    dispatch({ type: 'switch-event', eventKey: nextEvent });
    setState(null);
    setLoading(true);
  };

  const finish = async <
    T extends { message: string; rawRewards: readonly Wp14bRawReward[] },
  >(
    key: string,
    action: () => Promise<T>,
    onSuccess?: (result: T) => void,
  ) => {
    if (busyKey) return;
    const actionEventKey = eventKey;
    const seq = ++actionSeqRef.current;
    dispatch({ type: 'action-start', eventKey: actionEventKey, key });
    try {
      const result = await action();
      if (seq !== actionSeqRef.current) return;
      const snapshot =
        'playerState' in result
          ? (result as { playerState: Parameters<typeof applySnapshot>[0] }).playerState
          : null;
      if (snapshot) applySnapshot(snapshot);
      onSuccess?.(result);
      pushToast({
        tone: 'reward',
        title: result.message,
        message: rewardText(result.rawRewards),
      });
      await load();
    } catch {
      // apiRequest surfaces the authoritative error.
    } finally {
      if (seq === actionSeqRef.current) {
        dispatch({ type: 'action-finish', eventKey: actionEventKey, key });
      }
    }
  };

  const draw = (count: 1 | 10) => {
    if (!wave || !wave.active) return;
    const drawEventKey = eventKey;
    const drawWaveId = wave.waveId;
    void finish(
      `draw:${count}`,
      () =>
        p97FestivalsApi.draw(drawEventKey, {
          waveId: drawWaveId,
          count,
        }),
      (response) =>
        dispatch({
          type: 'draw-result',
          eventKey: drawEventKey,
          waveId: drawWaveId,
          results: response.results,
        }),
    );
  };

  return (
    <div
      className="flex h-full min-h-0 flex-col gap-3 overflow-hidden p-3"
      data-testid="p97-festival-panel"
    >
      <section className="rounded-2xl border border-gold-300/15 bg-ink-950/35 p-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5">
            {EVENT_META.map((entry) => {
              const Icon = entry.icon;
              const active = entry.key === eventKey;
              return (
                <button
                  key={entry.key}
                  type="button"
                  onClick={() => switchEvent(entry.key)}
                  className={`${ACTION} ${active ? 'border-gold-200 bg-gold-300/15 text-gold-100' : ''}`}
                  data-testid={`p97-festival-tab-${entry.key}`}
                >
                  <Icon size={14} aria-hidden="true" />
                  {entry.label}
                </button>
              );
            })}
          </div>
          <button
            type="button"
            className={ACTION}
            onClick={() => void load()}
            disabled={loading}
          >
            <RefreshCw size={14} aria-hidden="true" />
            {loading ? '读取中' : '刷新'}
          </button>
        </div>
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <span className={`${CHIP} ${window?.open ? 'border-jade-300/45 text-jade-200' : ''}`}>
            <Clock3 size={13} aria-hidden="true" />
            {meta.label} · {window?.open ? '开放中' : '未开放'}
          </span>
          <span className={CHIP}>{window?.source === 'gm_override' ? 'GM 覆盖窗口' : '循环排期'}</span>
          <span className="text-[12px] text-mist-400">{meta.detail}</span>
        </div>
      </section>

      {state ? (
        <PaymentGateNotice
          paymentChannelsEnabled={state.paymentChannelsEnabled}
          reason={state.paymentDisabledReason}
          variant="banner"
        />
      ) : null}

      {!state ? (
        <div className="flex min-h-[220px] flex-1 items-center justify-center rounded-2xl border border-gold-300/15 bg-ink-950/35 text-[13px] text-mist-300">
          {loading
            ? '正在读取 11 张节日活动表…'
            : loadError ?? '节日活动暂不可用，请稍后刷新。'}
        </div>
      ) : null}

      {state && pool && wave ? (
        <div className="grid min-h-0 flex-1 grid-cols-1 gap-3 overflow-hidden xl:grid-cols-[minmax(0,1.3fr)_minmax(300px,0.7fr)]">
          <section className="thin-scroll min-h-0 overflow-y-auto rounded-2xl border border-gold-300/15 bg-ink-950/35 p-3">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <div className="flex items-center gap-2">
                  <MetaIcon size={18} className="text-gold-200" aria-hidden="true" />
                  <h3 className="text-[16px] font-semibold text-gold-100">
                    {meta.label} · 波次 {wave.waveId}
                  </h3>
                </div>
                <p className="mt-1 text-[12px] text-mist-300">{wave.description}</p>
                <p className="mt-1 text-[12px] text-mist-400">
                  免费 {wave.freeDrawsRemaining}/{wave.freeDraws} · 已抽 {wave.totalDraws} · 续抽{' '}
                  {wave.drawCostGold} 元宝/次
                </p>
              </div>
              <div className="thin-scroll flex max-h-[136px] max-w-full flex-wrap gap-1.5 overflow-y-auto pr-1">
                {pool.waves.map((entry) => (
                  <button
                    key={entry.waveId}
                    type="button"
                    onClick={() =>
                      setSelectedWaves((previous) => ({
                        ...previous,
                        [eventKey]: entry.waveId,
                      }))
                    }
                    className={`${ACTION} px-2.5 ${entry.waveId === wave.waveId ? 'border-gold-200 bg-gold-300/15 text-gold-100' : ''}`}
                  >
                    {entry.waveId}
                    {entry.active ? ' · 当前' : ''}
                  </button>
                ))}
              </div>
            </div>

            <div className="mt-3 flex flex-wrap gap-2">
              <SealButton
                variant="secondary"
                loading={busyKey === 'draw:1'}
                disabled={
                  busyKey !== null ||
                  !wave.active ||
                  freeBatchCost > playerGold
                }
                onClick={() => draw(1)}
                data-testid="p97-festival-draw-one"
              >
                <Coins size={14} aria-hidden="true" />
                {freeBatchCost === 0 ? '免费抽取 1 次' : `抽取 1 次 · ${freeBatchCost} 元宝`}
              </SealButton>
              <SealButton
                variant="secondary"
                loading={busyKey === 'draw:10'}
                disabled={
                  busyKey !== null || !wave.active || tenDrawCost > playerGold
                }
                onClick={() => draw(10)}
                data-testid="p97-festival-draw-ten"
              >
                <Gift size={14} aria-hidden="true" />
                {tenDrawCost === 0 ? '免费连抽 10 次' : `连抽 10 次 · ${tenDrawCost} 元宝`}
              </SealButton>
              {!wave.active ? (
                <span className={CHIP}>当前为波次预览，切回开放波次后可抽取</span>
              ) : null}
            </div>

            {visibleResults.length > 0 ? (
              <section className="mt-3 rounded-xl border border-gold-300/20 bg-gold-300/[0.06] p-3">
                <h4 className="text-[13px] font-semibold text-gold-100">最近一次抽取</h4>
                <div className="mt-2 grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                  {visibleResults.map((result, index) => (
                    <div
                      key={`${result.itemId}-${index}`}
                      className="flex items-center justify-between gap-2 rounded-lg bg-white/[0.04] px-2.5 py-2 text-[12px]"
                    >
                      <span className="truncate text-mist-200">
                        {rewardText(result.rawRewards)}
                      </span>
                      <span className="shrink-0 text-gold-200">#{result.itemId}</span>
                    </div>
                  ))}
                </div>
              </section>
            ) : null}

            <section className="mt-4">
              <div className="flex items-center justify-between gap-2">
                <h4 className="text-[14px] font-semibold text-gold-100">
                  完整奖池 · {wave.items.length} 项
                </h4>
                <span className="text-[12px] text-mist-400">
                  特殊 {wave.items.filter((item) => item.special).length} 项
                </span>
              </div>
              <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-3 2xl:grid-cols-4">
                {wave.items.map((item) => (
                  <article
                    key={`${item.special ? 'special' : 'normal'}-${item.itemId}`}
                    className={`rounded-xl border p-2.5 ${
                      item.special
                        ? 'border-gold-200/30 bg-gold-300/[0.07]'
                        : 'border-white/5 bg-white/[0.035]'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-1">
                      <span className="text-[12px] font-semibold text-mist-100">
                        {item.label}
                      </span>
                      {item.special ? (
                        <Sparkles size={13} className="shrink-0 text-gold-200" aria-hidden="true" />
                      ) : null}
                    </div>
                    <p className="mt-1 text-[12px] text-mist-300">
                      ×{item.amount} · 权重 {item.chance}
                    </p>
                    <p className="mt-0.5 text-[12px] text-mist-500">
                      #{item.itemId} · 品质 {item.quality}
                      {item.requiredDraws ? ` · 累计 ${item.requiredDraws} 抽` : ''}
                    </p>
                  </article>
                ))}
              </div>
            </section>
          </section>

          <div className="thin-scroll min-h-0 space-y-3 overflow-y-auto pr-1">
            <section className={CARD}>
              <div className="flex items-center gap-2">
                <Gift size={17} className="text-gold-200" aria-hidden="true" />
                <h3 className="text-[15px] font-semibold text-gold-100">累计与保底奖励</h3>
              </div>
              <div className="mt-2">
                <TierList
                  tiers={wave.tiers}
                  busyKey={busyKey}
                  onClaim={(tier) => {
                    const key = `tier:${tier.waveId}:${tier.tierId}`;
                    void finish(key, () =>
                      p97FestivalsApi.claimTier(eventKey, {
                        waveId: tier.waveId,
                        tierId: tier.tierId,
                      }),
                    );
                  }}
                />
              </div>
            </section>

            {eventKey === 'christmas' ? (
              <>
                <section className={CARD} data-testid="p97-christmas-shop">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <Snowflake size={17} className="text-gold-200" aria-hidden="true" />
                      <h3 className="text-[15px] font-semibold text-gold-100">圣诞商店</h3>
                    </div>
                    <span className={CHIP}>
                      雪晶 {state.christmasCurrencyBalance}
                    </span>
                  </div>
                  <div className="mt-2 grid grid-cols-1 gap-2 md:grid-cols-2 xl:grid-cols-1">
                    {state.christmasShop.map((item) => (
                      <article
                        key={item.itemId}
                        className="flex items-center justify-between gap-2 rounded-xl border border-white/5 bg-white/[0.04] p-2.5"
                      >
                        <div className="min-w-0">
                          <p className="truncate text-[12px] text-mist-100">
                            {rewardText(item.rawRewards)}
                          </p>
                          <p className="mt-0.5 text-[12px] text-mist-400">
                            价格 {item.price} 雪晶 · #{item.itemId}
                          </p>
                        </div>
                        {item.purchased ? (
                          <span className="shrink-0 text-[12px] text-jade-300">已兑换</span>
                        ) : (
                          <button
                            type="button"
                            disabled={
                              busyKey !== null ||
                              !window?.open ||
                              !item.affordable
                            }
                            onClick={() =>
                              void finish(`shop:${item.itemId}`, () =>
                                p97FestivalsApi.purchaseShopItem({
                                  itemId: item.itemId,
                                }),
                              )
                            }
                            className={`${ACTION} shrink-0`}
                          >
                            {item.affordable ? '兑换' : '雪晶不足'}
                          </button>
                        )}
                      </article>
                    ))}
                  </div>
                </section>

                <section className={CARD} data-testid="p97-christmas-recharge">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <Coins size={17} className="text-gold-200" aria-hidden="true" />
                      <h3 className="text-[15px] font-semibold text-gold-100">
                        圣诞累充宝箱
                      </h3>
                    </div>
                    <span className={CHIP}>
                      充值进度 {state.christmasRechargeGold}
                    </span>
                  </div>
                  {!state.paymentChannelsEnabled ? (
                    <p className="mt-2 rounded-lg border border-gold-300/20 bg-gold-300/[0.06] px-2.5 py-2 text-[12px] text-gold-100">
                      付费通道暂未开放 · 当前仅展示完整奖励档位与锁定进度
                    </p>
                  ) : null}
                  <div className="mt-2 space-y-2">
                    {state.christmasRechargeTiers.map((tier) => {
                      const key = `recharge:${tier.rechargeId}:${tier.chestRank}`;
                      const actionState = rechargeTierActionState(
                        christmasWindowOpen,
                        tier,
                      );
                      return (
                        <article
                          key={key}
                          className="rounded-xl border border-white/5 bg-white/[0.04] p-2.5"
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0">
                              <p className="text-[12px] font-semibold text-gold-100">
                                第 {tier.rechargeId} 期 · 档位 {tier.chestRank}
                              </p>
                              <p className="text-[12px] text-mist-400">
                                累计 {tier.currentGold}/{tier.requiredGold}
                                {!christmasWindowOpen
                                  ? ' · 活动未开放'
                                  : !state.paymentChannelsEnabled
                                    ? ' · 付费通道暂未开放'
                                    : ''}
                              </p>
                            </div>
                            {tier.claimed ? (
                              <span className="shrink-0 text-[12px] text-jade-300">已领取</span>
                            ) : (
                              <button
                                type="button"
                                disabled={busyKey !== null || actionState.disabled}
                                onClick={() =>
                                  void finish(key, () =>
                                    p97FestivalsApi.claimRechargeChest({
                                      rechargeId: tier.rechargeId,
                                      chestRank: tier.chestRank,
                                    }),
                                  )
                                }
                                className={`${ACTION} shrink-0`}
                              >
                                {actionState.label}
                              </button>
                            )}
                          </div>
                          <div className="mt-2">
                            <RawRewardPills rewards={tier.rawRewards} />
                          </div>
                        </article>
                      );
                    })}
                  </div>
                </section>
              </>
            ) : null}
          </div>
        </div>
      ) : null}
    </div>
  );
}
