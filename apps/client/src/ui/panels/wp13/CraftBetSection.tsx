/**
 * 阶段 7 Wave 7D · T7-D3 跨服争霸竞猜主弹窗、嵌入卡片与菜单兜底入口。
 * 视图与状态容器拆分：View 纯展示可被静态渲染测试；容器负责 API 与定时刷新。
 * ref: PHASE-7-TASK-LIST.md T7-D3 §13.2（行 5451-5488）
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  BattleReportSchema,
  formatDurationHms,
  type CraftBetId,
  type CraftBetRoundView,
  type CraftBetStateResponse,
} from '@js/shared';
import { craftBetApi } from '../../../net/wave7-craft-bet-api';
import { SimpleShopSection } from '../../wave7/SimpleShopSection';
import { Wave7Dialog } from '../../wave7/Wave7Dialog';
import { errorMessage, openReportReplay } from '../wp15/Wp15Shared';

const ROUND_TABS: ReadonlyArray<{ readonly id: CraftBetId; readonly shortLabel: string }> = [
  { id: 1, shortLabel: '第1轮·四强' },
  { id: 4, shortLabel: '第2轮·阵型' },
  { id: 5, shortLabel: '第3轮·武将' },
  { id: 6, shortLabel: '第4轮·灵兽' },
  { id: 8, shortLabel: '第5轮·比分' },
];

export type CraftBetTab = 'bet' | 'shop' | 'matches';

/** 相邻交换（纯函数，供「我的排序」上移/下移按钮复用）。 */
export function moveItem<T>(arr: readonly T[], from: number, to: number): T[] {
  const next = [...arr];
  if (from < 0 || from >= next.length || to < 0 || to >= next.length) return next;
  const [item] = next.splice(from, 1);
  next.splice(to, 0, item as T);
  return next;
}

/** 把 CSV 正确答案映射为中文标签文案（排序题四强排列 / 比分题 `3 : 0`）。 */
export function formatChoiceLabels(csv: string, round: CraftBetRoundView): string {
  const tokens = csv.split(',').map(Number);
  if (round.betId === 8) {
    return `正确答案比分：${tokens[0] ?? '-'} : ${tokens[1] ?? '-'}`;
  }
  const labels = tokens.map((t) => round.candidates.find((c) => c.choice === t)?.label ?? String(t));
  return `正确答案：第1名 ${labels[0] ?? '-'} → 第2名 ${labels[1] ?? '-'} → 第3名 ${labels[2] ?? '-'} → 第4名 ${labels[3] ?? '-'}`;
}

function parseCsvToNumbers(csv: string | null): number[] {
  if (!csv) return [];
  return csv
    .split(',')
    .map((x) => Number(x.trim()))
    .filter((n) => Number.isInteger(n));
}

function windowStatusLabel(status: CraftBetRoundView['windowStatus']): string {
  if (status === 'OPEN') return '进行中';
  if (status === 'NOT_OPEN') return '未开启';
  if (status === 'REWARDED') return '已开奖';
  return '已封盘';
}

const WINDOW_DOT: Record<CraftBetRoundView['windowStatus'], string> = {
  OPEN: 'bg-gold-400 animate-pulse',
  CLOSED: 'bg-emerald-400',
  REWARDED: 'bg-emerald-400',
  NOT_OPEN: 'bg-mist-500',
};

export interface CraftBetModalViewProps {
  readonly state: CraftBetStateResponse | null;
  readonly activeTab: CraftBetTab;
  readonly selectedBetId: CraftBetId;
  readonly orderedPicks: readonly number[];
  readonly scorePick: string;
  readonly busy: boolean;
  readonly toast: { readonly text: string; readonly ok: boolean } | null;
  readonly loadError: string | null;
  readonly showRules: boolean;
  readonly replayChoice: { readonly matchIndex: number; readonly reports: readonly unknown[] } | null;
  readonly nowMs: number;
  readonly onClose: () => void;
  readonly onTab: (tab: CraftBetTab) => void;
  readonly onSelectRound: (betId: CraftBetId) => void;
  readonly onToggleCandidate: (choice: number) => void;
  readonly onScorePick: (value: string) => void;
  readonly onMoveItem: (from: number, to: number) => void;
  readonly onRemoveItem: (slot: number) => void;
  readonly onSubmit: () => void;
  readonly onClaimGift: () => void;
  readonly onOpenReplay: (matchIndex: number) => void;
  readonly onReplaySubgame: (matchIndex: number, raw: unknown, title: string) => void;
  readonly onToggleRules: () => void;
  readonly onRefresh: () => void;
}

/** 纯展示视图（无副作用，可由静态渲染测试直接断言）。 */
export function CraftBetModalView(props: CraftBetModalViewProps) {
  const {
    state,
    activeTab,
    selectedBetId,
    orderedPicks,
    scorePick,
    busy,
    toast,
    loadError,
    showRules,
    replayChoice,
    nowMs,
    onClose,
    onTab,
    onSelectRound,
    onToggleCandidate,
    onScorePick,
    onMoveItem,
    onRemoveItem,
    onSubmit,
    onClaimGift,
    onOpenReplay,
    onReplaySubgame,
    onToggleRules,
    onRefresh,
  } = props;

  const round = state?.rounds.find((r) => r.betId === selectedBetId) ?? null;
  const remainingSec = round ? Math.max(0, Math.floor((round.windowEndMs - nowMs) / 1000)) : 0;

  return (
    <Wave7Dialog
      title="武道会押注"
      subtitle="每周一届·五轮免费竞猜·赛后按总得分排名发奖"
      testId="craft-bet-modal"
      onClose={onClose}
      wide
    >
      <div className="space-y-3">
        {toast ? (
          <div
            data-testid="craft-bet-toast"
            className={`rounded-lg px-3 py-2 text-[12px] ${
              toast.ok ? 'bg-emerald-900/50 text-emerald-200' : 'bg-rose-900/50 text-rose-200'
            }`}
          >
            {toast.text}
          </div>
        ) : null}
        {loadError ? <div className="rounded-lg bg-rose-900/40 px-3 py-2 text-[12px] text-rose-200">{loadError}</div> : null}

        {state ? (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-gold-400/20 bg-ink-900/60 px-3 py-2 text-[12px]">
            <span data-testid="craft-bet-balance" className="font-semibold text-gold-200">
              押注积分：{state.betPointsBalance.toLocaleString('en-US')}
            </span>
            <span className="text-mist-400">
              {state.seasonSettled
                ? `已结算 · 我的总分 ${state.totalPoint ?? 0} 分 · 第 ${state.myRank ?? '-'} 名`
                : `未结算 · 已参与 ${state.participantCount} 人`}
            </span>
            <button
              type="button"
              data-testid="craft-bet-rules-btn"
              className="min-h-[44px] rounded-lg border border-gold-400/30 px-3 text-[12px] text-gold-100"
              onClick={onToggleRules}
            >
              规则说明
            </button>
          </div>
        ) : null}

        {state && showRules ? (
          <div className="rounded-lg border border-gold-400/20 bg-ink-900/70 p-3 text-[12px] text-mist-300">
            <pre className="whitespace-pre-wrap font-sans">{state.rulesText}</pre>
            <p className="mt-2 text-mist-400">
              第 1 轮周一 17:00 开启、其余轮次每日 21:00 开启，均于次日 17:00 封盘；逾期未提交且参与过任一轮的玩家将由系统自动补选；排序题满分 16 分（集合 4 分 + 顺位 8 分 + 顺位全对额外 4 分），比分题 5 分，五题满分 69 分。所有赛果战报将在总决赛封盘后统一公开回放验证！
            </p>
          </div>
        ) : null}

        {state && !state.unlocked ? (
          <div data-testid="craft-bet-locked" className="rounded-lg bg-amber-900/40 px-3 py-2 text-[12px] text-amber-200">
            主公达到 Lv.{state.requiredLevel}（等级＞40级）即可参与武道会押注，当前 Lv.{state.currentLevel}
          </div>
        ) : null}

        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            data-testid="craft-bet-tab-bet"
            className={`min-h-[44px] rounded-lg px-3 text-[12px] font-semibold ${
              activeTab === 'bet' ? 'bg-gold-500 text-ink-900' : 'border border-gold-400/30 text-gold-100'
            }`}
            onClick={() => onTab('bet')}
          >
            押注竞猜
          </button>
          <button
            type="button"
            data-testid="craft-bet-tab-shop"
            className={`min-h-[44px] rounded-lg px-3 text-[12px] font-semibold ${
              activeTab === 'shop' ? 'bg-gold-500 text-ink-900' : 'border border-gold-400/30 text-gold-100'
            }`}
            onClick={() => onTab('shop')}
          >
            押注商店
          </button>
          <button
            type="button"
            data-testid="craft-bet-tab-matches"
            className={`min-h-[44px] rounded-lg px-3 text-[12px] font-semibold ${
              activeTab === 'matches' ? 'bg-gold-500 text-ink-900' : 'border border-gold-400/30 text-gold-100'
            }`}
            onClick={() => onTab('matches')}
          >
            赛况与战报
          </button>
        </div>

        {activeTab === 'bet' && state && round ? (
          <div className="space-y-3">
            <div className="flex flex-wrap gap-2">
              {ROUND_TABS.map((tab) => {
                const r = state.rounds.find((x) => x.betId === tab.id);
                const status = r?.windowStatus ?? 'NOT_OPEN';
                return (
                  <button
                    key={tab.id}
                    type="button"
                    data-testid={`craft-bet-round-tab-${tab.id}`}
                    className={`flex min-h-[44px] items-center gap-1 rounded-lg px-2 text-[12px] ${
                      selectedBetId === tab.id
                        ? 'bg-gold-500 font-semibold text-ink-900'
                        : 'border border-gold-400/30 text-gold-100'
                    }`}
                    onClick={() => onSelectRound(tab.id)}
                  >
                    <span className={`inline-block h-2 w-2 rounded-full ${WINDOW_DOT[status]}`} />
                    {tab.shortLabel}
                  </button>
                );
              })}
            </div>

            <div
              data-testid={`craft-bet-round-panel-${selectedBetId}`}
              className="rounded-xl border border-gold-400/20 bg-ink-900/60 p-3"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h4 className="text-[14px] font-semibold text-gold-100">{round.title}</h4>
                <span className="rounded bg-ink-800 px-2 py-1 text-[12px] text-gold-200">
                  {windowStatusLabel(round.windowStatus)}
                  {round.windowStatus === 'OPEN'
                    ? ` · 剩余 ${formatDurationHms(remainingSec)}`
                    : round.windowStatus === 'NOT_OPEN'
                      ? ` · ${formatDurationHms(Math.max(0, Math.floor((round.windowStartMs - nowMs) / 1000)))}后开启`
                      : ''}
                </span>
              </div>
              <p className="mt-1 text-[13px] text-mist-100">{round.questionText}</p>
              <p className="mt-1 text-[12px] text-mist-400">{round.scopeNote}</p>
              {round.extraTipText ? <p className="mt-1 text-[12px] text-amber-200">{round.extraTipText}</p> : null}
              {round.orderTipText ? <p className="mt-1 text-[12px] text-mist-300">{round.orderTipText}</p> : null}

              {round.betId === 8 ? (
                <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-3">
                  {round.candidates.map((cand, idx) => {
                    const parts = cand.label.split(':');
                    const value = `${parts[0]?.trim() ?? ''},${parts[1]?.trim() ?? ''}`;
                    const selected = scorePick === value;
                    return (
                      <button
                        key={cand.choice}
                        type="button"
                        data-testid={`craft-bet-score-opt-${idx}`}
                        className={`min-h-[44px] rounded-lg border px-3 text-[13px] ${
                          selected
                            ? 'border-gold-300 bg-gold-500/20 font-semibold text-gold-100'
                            : 'border-gold-400/25 text-mist-200'
                        }`}
                        onClick={() => onScorePick(value)}
                      >
                        {cand.label}
                      </button>
                    );
                  })}
                </div>
              ) : (
                <>
                  <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-3">
                    {round.candidates.map((cand) => {
                      const pos = orderedPicks.indexOf(cand.choice);
                      const selected = pos >= 0;
                      return (
                        <button
                          key={cand.choice}
                          type="button"
                          data-testid={`craft-bet-cand-${round.betId}-${cand.choice}`}
                          className={`min-h-[44px] rounded-lg border px-2 py-1 text-left text-[12px] ${
                            selected
                              ? 'border-gold-300 bg-gold-500/20 text-gold-100'
                              : 'border-gold-400/25 text-mist-200'
                          }`}
                          onClick={() => onToggleCandidate(cand.choice)}
                        >
                          <div className="font-semibold">{cand.label}</div>
                          {cand.subLabel ? <div className="text-[11px] text-mist-400">{cand.subLabel}</div> : null}
                          {selected ? <div className="text-[11px] text-gold-200">已选第{pos + 1}位</div> : null}
                        </button>
                      );
                    })}
                  </div>

                  <div data-testid="craft-bet-order-box" className="mt-3 space-y-2">
                    {[0, 1, 2, 3].map((slot) => {
                      const picked = orderedPicks[slot];
                      const cand = picked !== undefined ? round.candidates.find((c) => c.choice === picked) : undefined;
                      return (
                        <div
                          key={slot}
                          className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-gold-400/15 bg-ink-800/60 px-3 py-1"
                        >
                          <span className="text-[12px] text-gold-200">
                            第 {slot + 1} 名：
                            <span className="text-mist-100">{cand ? cand.label : '未选择'}</span>
                          </span>
                          {cand ? (
                            <span className="flex gap-1">
                              <button
                                type="button"
                                data-testid={`craft-bet-move-up-${slot}`}
                                className="min-h-[44px] rounded border border-gold-400/30 px-2 text-[12px] text-gold-100 disabled:opacity-30"
                                disabled={slot === 0}
                                onClick={() => onMoveItem(slot, slot - 1)}
                              >
                                上移
                              </button>
                              <button
                                type="button"
                                data-testid={`craft-bet-move-down-${slot}`}
                                className="min-h-[44px] rounded border border-gold-400/30 px-2 text-[12px] text-gold-100 disabled:opacity-30"
                                disabled={slot === orderedPicks.length - 1}
                                onClick={() => onMoveItem(slot, slot + 1)}
                              >
                                下移
                              </button>
                              <button
                                type="button"
                                data-testid={`craft-bet-remove-${slot}`}
                                className="min-h-[44px] rounded border border-rose-400/30 px-2 text-[12px] text-rose-200"
                                onClick={() => onRemoveItem(slot)}
                              >
                                移除
                              </button>
                            </span>
                          ) : null}
                        </div>
                      );
                    })}
                  </div>
                </>
              )}

              <div className="mt-3 flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  data-testid="craft-bet-submit-btn"
                  className="min-h-[44px] rounded-lg bg-gold-500 px-4 text-[13px] font-semibold text-ink-900 disabled:opacity-40"
                  disabled={busy || !state.unlocked || round.windowStatus !== 'OPEN'}
                  onClick={onSubmit}
                >
                  {round.myChoice ? '修改并提交押注' : '提交押注'}
                </button>
                {round.myChoice ? (
                  <span className="text-[12px] text-mist-400">
                    已提交：{round.isAuto ? '系统代选' : '手动作答'}（封盘前可反复修改）
                  </span>
                ) : null}
              </div>

              {round.correctChoice !== null ? (
                <div data-testid="craft-bet-result-box" className="mt-3 rounded-lg border border-emerald-400/25 bg-emerald-950/40 p-3 text-[12px]">
                  <div className="font-semibold text-emerald-200">{formatChoiceLabels(round.correctChoice, round)}</div>
                  <div className="mt-1 text-mist-200">
                    我的答案：
                    {round.myChoice
                      ? round.betId === 8
                        ? round.myChoice.split(',').join(' : ')
                        : round.myChoice
                            .split(',')
                            .map((t) => round.candidates.find((c) => c.choice === Number(t))?.label ?? t)
                            .join(' → ')
                      : '未提交（系统将按规则补选或未参与该题）'}
                    {round.isAuto ? '（系统代选）' : ''}
                  </div>
                  <div data-testid="craft-bet-my-point" className="mt-1 text-gold-200">
                    第{round.roundIndex + 1}轮题共获得{round.myPoint ?? 0}分。
                  </div>
                </div>
              ) : null}
            </div>
          </div>
        ) : null}

        {activeTab === 'shop' ? (
          <div className="space-y-2">
            <p className="text-[12px] text-mist-400">
              使用赛季结算获得的押注积分兑换奖励（消耗 1,000 押注积分兑换铜钱 ×20,000，可重复兑换）。
            </p>
            <SimpleShopSection shopType={1} />
            <button
              type="button"
              data-testid="craft-bet-refresh-balance-btn"
              className="min-h-[44px] rounded-lg border border-gold-400/30 px-3 text-[12px] text-gold-100"
              onClick={onRefresh}
            >
              刷新押注积分余额
            </button>
          </div>
        ) : null}

        {activeTab === 'matches' && state ? (
          <div className="space-y-3 text-[12px]">
            <section className="rounded-xl border border-gold-400/20 bg-ink-900/60 p-3">
              <h4 className="text-[13px] font-semibold text-gold-100">赛季总榜</h4>
              {state.topRanks.length > 0 ? (
                <ul className="mt-2 space-y-1">
                  {state.topRanks.slice(0, 20).map((row) => (
                    <li
                      key={row.memberId}
                      className={`flex justify-between rounded px-2 py-1 ${row.isMe ? 'bg-gold-500/15 text-gold-100' : 'text-mist-200'}`}
                    >
                      <span>
                        第 {row.rank} 名 · {row.name}
                        {row.isMe ? '（我）' : ''}
                      </span>
                      <span>{row.totalPoint} 分</span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="mt-1 text-mist-400">全部五轮押注封盘后公布总排名榜</p>
              )}
            </section>

            <details className="rounded-xl border border-gold-400/20 bg-ink-900/60 p-3">
              <summary className="min-h-[44px] cursor-pointer text-[13px] font-semibold text-gold-100">
                赛季排名奖励预览（前 15 名）
              </summary>
              <ul className="mt-2 space-y-1">
                {state.rankBonusTable.map((r) => (
                  <li key={r.rank} className="text-mist-200">
                    第 {r.rank} 名：押注积分 {r.betPointPreview} + {r.giftText}
                  </li>
                ))}
              </ul>
            </details>

            {state.mySeasonGift ? (
              <section
                data-testid="craft-bet-my-gift"
                className="rounded-xl border border-gold-400/25 bg-ink-900/60 p-3"
              >
                <h4 className="text-[13px] font-semibold text-gold-100">我的赛季奖励</h4>
                <p className="mt-1 text-mist-200">{state.mySeasonGift.giftText}</p>
                <p className="mt-1 text-mist-400">结算已发放押注积分：{state.mySeasonGift.betPointsGranted}</p>
                {state.mySeasonGift.canClaim ? (
                  <button
                    type="button"
                    data-testid="craft-bet-claim-gift-btn"
                    className="mt-2 min-h-[44px] rounded-lg bg-gold-500 px-3 text-[12px] font-semibold text-ink-900 disabled:opacity-40"
                    disabled={busy}
                    onClick={onClaimGift}
                  >
                    领取排名礼包
                  </button>
                ) : state.mySeasonGift.claimed ? (
                  <p className="mt-1 text-emerald-300">排名礼包已领取</p>
                ) : null}
              </section>
            ) : null}

            <section className="rounded-xl border border-gold-400/20 bg-ink-900/60 p-3">
              <h4 className="text-[13px] font-semibold text-gold-100">淘汰赛赛程（16 场）</h4>
              <ul className="mt-2 space-y-2">
                {state.matches.map((m) => (
                  <li
                    key={m.matchIndex}
                    data-testid={`craft-bet-match-row-${m.matchIndex}`}
                    className="rounded-lg border border-white/5 bg-ink-800/50 px-3 py-2"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-mist-100">
                        [{m.stageLabel}] {m.contestantAName} VS {m.contestantBName}
                      </span>
                      {m.revealed && m.scoreText ? <span className="text-gold-200">比分：{m.scoreText}</span> : null}
                    </div>
                    {m.revealed ? (
                      <div className="mt-1 flex flex-wrap items-center justify-between gap-2">
                        <span className="text-mist-300">
                          胜者：
                          {m.winnerContestantId === m.contestantAId ? m.contestantAName : m.contestantBName}
                        </span>
                        <button
                          type="button"
                          data-testid={`craft-bet-replay-btn-${m.matchIndex}`}
                          className="min-h-[44px] rounded-lg border border-gold-400/30 px-3 text-[12px] text-gold-100"
                          onClick={() => onOpenReplay(m.matchIndex)}
                        >
                          观看回放
                        </button>
                      </div>
                    ) : (
                      <div className="mt-1 text-mist-400">总决赛封盘后公开结果与回放</div>
                    )}
                    {replayChoice && replayChoice.matchIndex === m.matchIndex && replayChoice.reports.length > 1 ? (
                      <div className="mt-2 flex flex-wrap gap-2">
                        {replayChoice.reports.map((raw, idx) => (
                          <button
                            key={idx}
                            type="button"
                            data-testid={`craft-bet-subgame-btn-${m.matchIndex}-${idx}`}
                            className="min-h-[44px] rounded-lg border border-gold-400/30 px-3 text-[12px] text-gold-100"
                            onClick={() => onReplaySubgame(m.matchIndex, raw, '武道会 · 淘汰赛')}
                          >
                            第{idx + 1}局
                          </button>
                        ))}
                      </div>
                    ) : null}
                  </li>
                ))}
              </ul>
            </section>
          </div>
        ) : null}
      </div>
    </Wave7Dialog>
  );
}

export function CraftBetModal({ open, onClose }: { readonly open: boolean; readonly onClose: () => void }) {
  const [activeTab, setActiveTab] = useState<CraftBetTab>('bet');
  const [selectedBetId, setSelectedBetId] = useState<CraftBetId>(1);
  const [orderedPicks, setOrderedPicks] = useState<number[]>([]);
  const [scorePick, setScorePick] = useState<string>('');
  const [busy, setBusy] = useState(false);
  const [toast, setToast] = useState<{ text: string; ok: boolean } | null>(null);
  const [state, setState] = useState<CraftBetStateResponse | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [showRules, setShowRules] = useState(false);
  const [nowTick, setNowTick] = useState(() => Date.now());
  const [clockOffsetMs, setClockOffsetMs] = useState(0);
  const [replayChoice, setReplayChoice] = useState<{ matchIndex: number; reports: unknown[] } | null>(null);
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const initialisedSelection = useRef(false);

  const showToast = useCallback((text: string, ok = true) => {
    setToast({ text, ok });
    if (toastTimer.current) clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast(null), 4000);
  }, []);

  const refresh = useCallback(async () => {
    setLoadError(null);
    try {
      const res = await craftBetApi.state();
      setState(res);
      setClockOffsetMs(res.serverTimeMs - Date.now());
      return res;
    } catch (err) {
      setLoadError(errorMessage(err));
      return null;
    }
  }, []);

  useEffect(() => {
    if (!open) return;
    initialisedSelection.current = false;
    void refresh();
  }, [open, refresh]);

  useEffect(() => {
    if (!open) return;
    const timer = setInterval(() => setNowTick(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const timer = setInterval(() => {
      void refresh();
    }, 30000);
    return () => clearInterval(timer);
  }, [open, refresh]);

  useEffect(() => {
    if (!open || !state) return;
    if (!initialisedSelection.current) {
      initialisedSelection.current = true;
      const openRound = state.rounds.find((r) => r.windowStatus === 'OPEN');
      setSelectedBetId((openRound?.betId ?? 1) as CraftBetId);
    }
  }, [open, state]);

  const round = useMemo(
    () => state?.rounds.find((r) => r.betId === selectedBetId) ?? null,
    [state, selectedBetId],
  );

  // 切换轮次或刷新答案时回填编辑器
  useEffect(() => {
    if (!round) return;
    if (round.betId === 8) {
      setScorePick(round.myChoice ?? '');
      setOrderedPicks([]);
    } else {
      setOrderedPicks(parseCsvToNumbers(round.myChoice));
      setScorePick('');
    }
  }, [round?.betId, round?.myChoice]);

  useEffect(() => {
    return () => {
      if (toastTimer.current) clearTimeout(toastTimer.current);
    };
  }, []);

  if (!open) return null;

  const nowMs = nowTick + clockOffsetMs;

  const toggleCandidate = (choice: number) => {
    if (!round) return;
    if (orderedPicks.includes(choice)) {
      setOrderedPicks(orderedPicks.filter((c) => c !== choice));
      return;
    }
    if (orderedPicks.length >= 4) {
      showToast('最多选取四个', false);
      return;
    }
    setOrderedPicks([...orderedPicks, choice]);
  };

  const submit = async () => {
    if (!round || busy) return;
    let betChoice = '';
    if (round.betId === 8) {
      if (!scorePick) {
        showToast('请选择一组总决赛比分', false);
        return;
      }
      betChoice = scorePick;
    } else {
      if (orderedPicks.length !== 4) {
        showToast('请先选满 4 个答案并调整顺序', false);
        return;
      }
      betChoice = orderedPicks.join(',');
    }
    setBusy(true);
    try {
      const res = await craftBetApi.submit({ betId: round.betId, betChoice });
      showToast(res.message, true);
      await refresh();
    } catch (err) {
      showToast(errorMessage(err), false);
    } finally {
      setBusy(false);
    }
  };

  const claimGift = async () => {
    if (!state || busy) return;
    setBusy(true);
    try {
      const res = await craftBetApi.claimSeasonGift(state.seasonKey);
      const labels = res.rewardLabels.length > 0 ? `：${res.rewardLabels.join('、')}` : '';
      showToast(`${res.message}${labels}`, !res.alreadyClaimed);
      await refresh();
    } catch (err) {
      showToast(errorMessage(err), false);
    } finally {
      setBusy(false);
    }
  };

  const playReplay = (matchIndex: number, raw: unknown, title: string) => {
    try {
      const report = BattleReportSchema.parse(raw);
      openReportReplay(report, {
        won: report.summary.winnerSide === 'PLAYER',
        title: title || '武道会押注赛况',
        opponentName: '武道会对手',
        source: 'wp13',
        chapterName: '武道会押注赛况',
      });
      setReplayChoice(null);
    } catch (err) {
      showToast(`战报解析失败：${errorMessage(err)}`, false);
    }
  };

  const openReplay = async (matchIndex: number) => {
    if (!state) return;
    try {
      const res = await craftBetApi.matchReplay(matchIndex, state.seasonKey);
      if (res.reports.length > 1) {
        setReplayChoice({ matchIndex, reports: res.reports });
        return;
      }
      const r8 = state.rounds.find((x) => x.betId === 8);
      playReplay(matchIndex, res.reports[0], r8 && matchIndex === 15 ? '武道会 · 总决赛' : res.title);
    } catch (err) {
      showToast(errorMessage(err), false);
    }
  };

  return (
    <CraftBetModalView
      state={state}
      activeTab={activeTab}
      selectedBetId={selectedBetId}
      orderedPicks={orderedPicks}
      scorePick={scorePick}
      busy={busy}
      toast={toast}
      loadError={loadError}
      showRules={showRules}
      replayChoice={replayChoice}
      nowMs={nowMs}
      onClose={onClose}
      onTab={setActiveTab}
      onSelectRound={(id) => setSelectedBetId(id)}
      onToggleCandidate={toggleCandidate}
      onScorePick={setScorePick}
      onMoveItem={(from, to) => setOrderedPicks((prev) => moveItem(prev, from, to))}
      onRemoveItem={(slot) => setOrderedPicks((prev) => prev.filter((_, i) => i !== slot))}
      onSubmit={() => void submit()}
      onClaimGift={() => void claimGift()}
      onOpenReplay={(idx) => void openReplay(idx)}
      onReplaySubgame={playReplay}
      onToggleRules={() => setShowRules((v) => !v)}
      onRefresh={() => void refresh()}
    />
  );
}

/** 嵌入「跨服争霸赛 & 助威」区块的竞猜入口卡片。 */
export function CraftBetEntrySection() {
  const [open, setOpen] = useState(false);
  return (
    <section data-testid="craft-bet-entry-card" className="rounded-xl border border-gold-400/25 bg-ink-800/70 p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h4 className="text-[13px] font-semibold text-gold-100">武道会押注 · 免费竞猜</h4>
          <p className="text-[12px] text-mist-400">
            猜四强、猜阵型、猜武将、猜灵兽首回合技能与决赛比分，赢押注积分与高级符石！
          </p>
        </div>
        <button
          type="button"
          data-testid="craft-bet-open-btn"
          className="min-h-[44px] rounded-lg bg-gold-500 px-3 text-[12px] font-semibold text-ink-900"
          onClick={() => setOpen(true)}
        >
          进入武道会押注
        </button>
      </div>
      <CraftBetModal open={open} onClose={() => setOpen(false)} />
    </section>
  );
}

/** 玩法菜单抽屉内的兜底入口按钮。 */
export function CraftBetStandaloneLauncher() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        data-testid="craft-bet-dock-launcher-btn"
        className="min-h-[44px] w-full rounded-lg border border-gold-400/30 bg-ink-800/70 px-3 text-[12px] text-gold-100"
        onClick={() => setOpen(true)}
      >
        武道会押注
      </button>
      <CraftBetModal open={open} onClose={() => setOpen(false)} />
    </>
  );
}
