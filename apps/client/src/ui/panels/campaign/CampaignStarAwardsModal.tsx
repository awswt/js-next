import { useEffect, useMemo, useRef } from 'react';
import { Check, Gift, RefreshCw, Star, Trophy } from 'lucide-react';
import type { CampaignStarAwardsResponse, CampaignStarAwardView } from '@js/shared';
import { ModalCloseButton } from '../../components/ModalChrome';
import { SealButton } from '../../kit';
import { FOCUS_RING } from '../../lib/styles';

export interface CampaignStarAwardsModalProps {
  open: boolean;
  data: CampaignStarAwardsResponse | null;
  loading: boolean;
  claimingAwardId: string | null;
  claimAllBusy: boolean;
  onClose: () => void;
  onClaim: (awardId: string) => void;
  onClaimAll: () => void;
  onRetry: () => void;
}

function rewardStatusText(award: CampaignStarAwardView, totalStars: number): string {
  if (award.claimed) return '已领取';
  if (award.claimable) return '可领取';
  if (!award.reachableInMainline) return '外传/后续章节开放后可累计';
  return `还需 ${Math.max(0, award.needStars - totalStars)} 星`;
}

export function CampaignStarAwardsModal({
  open,
  data,
  loading,
  claimingAwardId,
  claimAllBusy,
  onClose,
  onClaim,
  onClaimAll,
  onRetry,
}: CampaignStarAwardsModalProps) {
  const listRef = useRef<HTMLDivElement | null>(null);
  const rowRefs = useRef(new Map<string, HTMLDivElement>());

  const focusAward = useMemo(() => {
    if (!data) return undefined;
    return (
      data.awards.find((award) => award.claimable) ??
      data.awards.find((award) => !award.claimed) ??
      data.awards.find((award) => award.claimable || !award.claimed)
    );
  }, [data]);

  useEffect(() => {
    if (!open || !data || !focusAward) return;
    const row = rowRefs.current.get(focusAward.id);
    if (row && typeof row.scrollIntoView === 'function') {
      row.scrollIntoView({ block: 'center' });
    } else if (typeof listRef.current?.scrollTo === 'function') {
      listRef.current.scrollTo({ top: 0 });
    }
  }, [open, data, focusAward]);

  if (!open) return null;

  const totalStars = data?.totalStars ?? 0;
  const maxStars = data?.maxStars ?? 0;
  const progressPct = maxStars > 0 ? Math.min(100, Math.round((totalStars / maxStars) * 100)) : 0;
  const claimableCount = data?.claimableCount ?? 0;

  return (
    <div
      data-testid="campaign-star-awards-modal"
      role="dialog"
      aria-modal="true"
      aria-label="累计星级奖励"
      className="absolute inset-0 z-50 flex items-center justify-center p-2 sm:p-4"
    >
      <button
        type="button"
        aria-label="关闭累计星级奖励"
        onClick={onClose}
        className="absolute inset-0 cursor-default bg-[radial-gradient(circle_at_50%_40%,rgba(14,24,46,0.46),rgba(6,11,22,0.78))] backdrop-blur-[4px]"
      />
      <div className="glass-card-strong relative z-10 flex max-h-[88vh] w-full max-w-[640px] flex-col overflow-hidden rounded-2xl border border-gold-300/42 shadow-2xl">
        <header className="flex shrink-0 items-center gap-2 border-b border-gold-300/18 px-3 py-2 sm:gap-2.5 sm:px-4">
          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-gold-300/40 bg-gold-400/12 text-gold-200">
            <Trophy size={16} aria-hidden="true" />
          </span>
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
              <h2 className="gold-text font-display text-[16px] font-semibold tracking-wide">
                累计星级奖励
              </h2>
              <span className="rounded-full border border-gold-300/35 bg-gold-300/10 px-2 py-0.5 text-[11px] font-semibold text-gold-200">
                {totalStars}/{maxStars} ★
              </span>
            </div>
            <p className="mt-0.5 truncate text-[11px] text-mist-300">
              每累计 60★ 解锁一档，强化石与装备碎片交替发放
            </p>
          </div>
          <ModalCloseButton onClick={onClose} label="关闭累计星级奖励" />
        </header>

        <div className="thin-scroll min-h-0 flex-1 overflow-y-auto p-3">
          {loading && !data ? (
            <div className="flex min-h-[180px] items-center justify-center gap-2 text-[13px] text-mist-200">
              <RefreshCw size={16} className="animate-spin text-gold-300" aria-hidden="true" />
              正在汇总星数宝匣…
            </div>
          ) : !data ? (
            <div className="flex min-h-[180px] flex-col items-center justify-center gap-2 text-center text-[13px] text-mist-200">
              <p>星数宝匣读取失败</p>
              <SealButton variant="secondary" onClick={onRetry} className="px-4">
                重新读取
              </SealButton>
            </div>
          ) : (
            <div className="space-y-3">
              <section className="rounded-xl border border-gold-300/20 bg-ink-950/38 p-3">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <div className="flex items-center gap-1.5 text-[13px] font-semibold text-gold-100">
                      <Star size={14} className="fill-gold-300 text-gold-300" aria-hidden="true" />
                      征战总星数
                    </div>
                    <p className="mt-0.5 text-[11px] text-mist-300">
                      已领 {data.awards.filter((award) => award.claimed).length}/{data.awards.length} 档 · 可领{' '}
                      {claimableCount} 档
                    </p>
                  </div>
                  <SealButton
                    data-testid="campaign-star-claim-all"
                    variant="primary"
                    onClick={onClaimAll}
                    loading={claimAllBusy}
                    loadingLabel="领取中…"
                    disabled={claimableCount === 0 || claimAllBusy || claimingAwardId !== null}
                    className="min-w-[108px] px-3"
                  >
                    <Gift size={14} aria-hidden="true" />
                    一键领取{claimableCount > 0 ? ` (${claimableCount})` : ''}
                  </SealButton>
                </div>
                <div className="mt-2 h-2 w-full overflow-hidden rounded-full border border-gold-300/12 bg-ink-950/70">
                  <div
                    className="h-full rounded-full bg-gradient-to-r from-gold-500 via-gold-300 to-gold-100"
                    style={{ width: `${progressPct}%` }}
                  />
                </div>
                <div className="mt-1 flex items-center justify-between gap-2 text-[11px] tabular-nums text-mist-300">
                  <span>{totalStars} 星</span>
                  <span>
                    表内上限 {data.tableMaxStars} ★
                    {data.tableMaxStars > maxStars
                      ? '（外传/后续章节开放后可累计）'
                      : ''}
                  </span>
                </div>
              </section>

              <div
                ref={listRef}
                data-testid="campaign-star-award-list"
                className="space-y-1.5"
              >
                {data.awards.map((award, index) => {
                  const claimBusy = claimingAwardId === award.id;
                  const tone = award.claimed
                    ? 'border-jade-400/24 bg-jade-500/[0.06]'
                    : award.claimable
                      ? 'border-gold-300/55 bg-gold-400/[0.11]'
                      : 'border-gold-300/16 bg-ink-950/36';
                  return (
                    <div
                      key={award.id}
                      ref={(node) => {
                        if (node) rowRefs.current.set(award.id, node);
                        else rowRefs.current.delete(award.id);
                      }}
                      data-testid={`campaign-star-award-${award.id}`}
                      data-claimed={award.claimed ? 'true' : 'false'}
                      data-claimable={award.claimable ? 'true' : 'false'}
                      className={`flex items-center gap-2 rounded-xl border px-2.5 py-2 ${tone}`}
                    >
                      <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-gold-300/25 bg-ink-950/55 text-[12px] font-bold tabular-nums text-gold-200">
                        {index + 1}
                      </span>
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                          <span className="text-[13px] font-semibold text-gold-100">
                            {award.needStars} ★
                          </span>
                          <span className="truncate text-[12px] text-mist-100">{award.label}</span>
                        </div>
                        <div className="mt-0.5 flex flex-wrap items-center gap-1 text-[11px]">
                          <span
                            className={
                              award.claimable
                                ? 'font-semibold text-jade-300'
                                : award.claimed
                                  ? 'text-jade-300/80'
                                  : 'text-mist-400'
                            }
                          >
                            {rewardStatusText(award, totalStars)}
                          </span>
                          {!award.reachableInMainline ? (
                            <span className="rounded-full border border-mist-400/20 px-1.5 py-px text-mist-400">
                              待外传开放
                            </span>
                          ) : null}
                        </div>
                      </div>
                      {award.claimed ? (
                        <span className="inline-flex shrink-0 items-center gap-1 rounded-full border border-jade-400/30 bg-jade-500/10 px-2 py-1 text-[11px] font-semibold text-jade-300">
                          <Check size={13} aria-hidden="true" />
                          已领
                        </span>
                      ) : (
                        <button
                          type="button"
                          data-testid={`campaign-star-claim-${award.id}`}
                          disabled={!award.claimable || claimingAwardId !== null || claimAllBusy}
                          onClick={() => onClaim(award.id)}
                          className={`inline-flex min-h-[44px] shrink-0 items-center justify-center rounded-full px-3 text-[12px] font-semibold transition-[background-color,opacity] duration-150 active:scale-[0.97] disabled:cursor-not-allowed disabled:opacity-35 ${
                            award.claimable
                              ? 'bg-gold-300/22 text-gold-100 hover:bg-gold-300/30'
                              : 'bg-white/[0.05] text-mist-400'
                          } ${FOCUS_RING}`}
                        >
                          {claimBusy ? '领取中…' : '领取'}
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        <footer className="shrink-0 border-t border-gold-300/10 bg-ink-950/25 p-2">
          <button
            type="button"
            onClick={onClose}
            className={`ghost-button inline-flex h-10 w-full items-center justify-center rounded-lg px-3 text-[13px] font-semibold ${FOCUS_RING}`}
          >
            收下奖励并返回舆图
          </button>
        </footer>
      </div>
    </div>
  );
}
