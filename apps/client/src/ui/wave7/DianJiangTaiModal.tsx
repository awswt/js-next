/**
 * Wave 7E-1 · T7-E72 点将台面板。
 * 三卡聚合：神将录 / 将星录（显示今日将星挑战剩余次数红点）/ 名将录（原版 Lv.80）。
 * 点击神将录/将星录：先关闭点将台，再通过登记目标视图 + openModal(growth, progression) 精准落到对应页签。
 * ref: 任务单 T7-E72 §3；apps/client/src/stores/wp8-view-nav-store.ts
 */
import { useEffect, useState } from 'react';
import { Award, BookOpen, RefreshCw, Star } from 'lucide-react';
import {
  DianJiangTaiSummaryResponseSchema,
  type DianJiangTaiCardKey,
  type DianJiangTaiCardView,
  type DianJiangTaiSummaryResponse,
} from '@js/shared';
import { apiRequest } from '../../net/http';
import { usePlayerStore } from '../../stores/player-store';
import { useUiStore } from '../../stores/ui-store';
import { openWp8ViewFromExternal, type Wp8ExternalViewKey } from '../../stores/wp8-view-nav-store';
import { FOCUS_RING } from '../lib/styles';
import { Wave7Dialog } from './Wave7Dialog';

export type OpenModalFn = ReturnType<typeof useUiStore.getState>['openModal'];

export const DIANJIANGTAI_TIP_MINGJIANG = '名将录暂未开放，敬请期待';

const CARD_BADGE: Readonly<Record<DianJiangTaiCardKey, string>> = {
  shenjianglu: '神',
  jiangxinglu: '将',
  mingjianglu: '名',
};

const CARD_ACCENT: Readonly<Record<DianJiangTaiCardKey, string>> = {
  shenjianglu: 'from-amber-500/80 to-orange-700/80',
  jiangxinglu: 'from-violet-500/80 to-indigo-800/80',
  mingjianglu: 'from-sky-500/80 to-slate-800/80',
};

/** 点将台卡片 → WP8 成长面板目标视图（名将录无目标视图返回 null）。 */
export function resolveDjtTargetView(key: DianJiangTaiCardKey): Wp8ExternalViewKey | null {
  if (key === 'shenjianglu') return 'general-book';
  if (key === 'jiangxinglu') return 'general-upgrades';
  return null;
}

/**
 * 卡片点击处理：未解锁不动；未开放仅提示；可玩则先 onClose 再登记目标视图并打开成长面板。
 * 返回值供 UI 决定是否展示本地提示。
 */
export function handleDjtCardClick(
  card: Pick<DianJiangTaiCardView, 'key' | 'unlocked' | 'playable'>,
  onClose: () => void,
  openModal: OpenModalFn,
): 'opened' | 'tip' | 'locked' {
  if (!card.unlocked) return 'locked';
  if (!card.playable) return 'tip';
  const view = resolveDjtTargetView(card.key);
  if (!view) return 'tip';
  onClose();
  openWp8ViewFromExternal(view, openModal);
  return 'opened';
}

function CardIcon({ cardKey }: { readonly cardKey: DianJiangTaiCardKey }) {
  if (cardKey === 'shenjianglu') return <BookOpen size={20} aria-hidden="true" />;
  if (cardKey === 'jiangxinglu') return <Star size={20} aria-hidden="true" />;
  return <Award size={20} aria-hidden="true" />;
}

export interface DianJiangTaiContentProps {
  readonly summary: DianJiangTaiSummaryResponse;
  readonly tipText: string;
  readonly busyKey?: string | null;
  readonly onCardClick: (card: DianJiangTaiCardView) => void;
}

/** 纯展示内容（可在无 DOM 环境下静态渲染测试）。 */
export function DianJiangTaiContent({ summary, tipText, busyKey = null, onCardClick }: DianJiangTaiContentProps) {
  return (
    <div className="flex flex-col gap-4">
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        {summary.cards.map((card) => {
          const isBusy = busyKey === card.key;
          return (
            <div
              key={card.key}
              data-testid={`djt-card-${card.key}`}
              className={`relative flex flex-col gap-2 rounded-xl border border-white/10 bg-ink-900/60 p-4 ${
                card.unlocked ? '' : 'opacity-60'
              }`}
            >
              {card.redCount > 0 ? (
                <span
                  data-testid={`djt-red-dot-${card.key}`}
                  className="absolute right-3 top-3 inline-flex min-h-[22px] min-w-[22px] items-center justify-center rounded-full bg-rose-500 px-1.5 text-[11px] font-bold text-white"
                >
                  {card.redCount}
                </span>
              ) : null}
              <div className="flex items-center gap-2">
                <span
                  aria-hidden="true"
                  className={`inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-gradient-to-br ${CARD_ACCENT[card.key]} text-[15px] font-bold text-white`}
                >
                  {CARD_BADGE[card.key]}
                </span>
                <span className="text-mist-200">
                  <CardIcon cardKey={card.key} />
                </span>
              </div>
              <div className="text-[16px] font-bold text-gold-100">{card.title}</div>
              <div className="text-[12px] text-mist-300">{card.subtitle}</div>
              <div className="text-[12px] text-mist-200" data-testid={`djt-status-${card.key}`}>
                {card.statusText}
              </div>
              {card.redHint ? (
                <div className="text-[12px] text-amber-200" data-testid={`djt-red-hint-${card.key}`}>
                  {card.redHint}
                </div>
              ) : null}
              <button
                type="button"
                data-testid={`djt-open-card-${card.key}`}
                disabled={!card.unlocked || isBusy}
                onClick={() => onCardClick(card)}
                className={`mt-1 inline-flex min-h-[44px] items-center justify-center gap-2 rounded-lg border border-gold-300/40 bg-gold-500/15 px-3 text-[13px] font-semibold text-gold-100 hover:bg-gold-500/25 disabled:cursor-not-allowed disabled:opacity-50 ${FOCUS_RING}`}
              >
                {isBusy ? '处理中…' : card.unlocked && card.playable ? card.targetLabel : card.statusText}
              </button>
            </div>
          );
        })}
      </div>
      {tipText ? (
        <div
          data-testid="djt-tip"
          role="status"
          className="rounded-lg border border-amber-300/30 bg-amber-500/10 px-3 py-2 text-[12px] text-amber-100"
        >
          {tipText}
        </div>
      ) : null}
      <div className="text-[11px] text-mist-400">
        点将台聚合神将录、将星录与名将录入口；将星挑战剩余次数每日 05:00 重置。
      </div>
    </div>
  );
}

export interface DianJiangTaiModalProps {
  readonly open: boolean;
  readonly onClose: () => void;
}

export function DianJiangTaiModal({ open, onClose }: DianJiangTaiModalProps) {
  const openModal = useUiStore((s) => s.openModal);
  const [summary, setSummary] = useState<DianJiangTaiSummaryResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [tipText, setTipText] = useState('');
  const [reloadTick, setReloadTick] = useState(0);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    setLoading(true);
    setError(null);
    setTipText('');
    void usePlayerStore.getState().fetchState({ silent: true });
    apiRequest('/dianjiangtai/summary', { schema: DianJiangTaiSummaryResponseSchema })
      .then((data) => {
        if (cancelled) return;
        setSummary(data);
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        setError(err instanceof Error ? err.message : '点将台数据加载失败');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [open, reloadTick]);

  if (!open) return null;

  const handleCardClick = (card: DianJiangTaiCardView) => {
    const outcome = handleDjtCardClick(card, onClose, openModal);
    if (outcome === 'tip') setTipText(DIANJIANGTAI_TIP_MINGJIANG);
  };

  return (
    <Wave7Dialog
      title="点将台"
      subtitle="神将录 · 将星录 · 名将录"
      testId="dianjiangtai-modal"
      onClose={onClose}
      wide
    >
      {loading && !summary ? (
        <div className="py-6 text-center text-[13px] text-mist-300">正在加载点将台…</div>
      ) : null}
      {error ? (
        <div className="flex flex-col items-center gap-3 py-4" data-testid="djt-error">
          <div className="text-[13px] text-rose-300">{error}</div>
          <button
            type="button"
            data-testid="djt-retry"
            onClick={() => setReloadTick((n) => n + 1)}
            className={`inline-flex min-h-[44px] items-center gap-2 rounded-lg border border-white/15 bg-white/5 px-4 text-[13px] text-mist-100 hover:bg-white/10 ${FOCUS_RING}`}
          >
            <RefreshCw size={16} aria-hidden="true" />
            重试
          </button>
        </div>
      ) : null}
      {summary ? (
        <DianJiangTaiContent summary={summary} tipText={tipText} onCardClick={handleCardClick} />
      ) : null}
    </Wave7Dialog>
  );
}
