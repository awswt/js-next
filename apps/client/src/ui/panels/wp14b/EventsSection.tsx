import { useCallback, useEffect, useState } from 'react';
import { formatDateTime } from '../../../lib/format';
import { CalendarDays, Check, Gift, RefreshCw, Trophy } from 'lucide-react';
import type { EventStateResponse, Wp14bEventOffer, Wp14bRankingEntry } from '@js/shared';
import {
  claimEventOffer,
  claimRankingEntry,
  wp14bSocialEventsApi,
} from '../../../net/wp14b-social-events-api';
import {
  ACTION_BUTTON,
  CHIP,
  formatRawRewards,
  pushRewardToast,
  refreshAfterPlayerState,
} from './social-shared';

function groupEventKey(eventKey: string): string {
  if (eventKey.startsWith('seven-days')) return '七日登录';
  if (eventKey.startsWith('newbie')) return '新手成长';
  if (eventKey.startsWith('level')) return '等级礼';
  if (eventKey.startsWith('day') || eventKey.startsWith('everyday')) return '累计登录';
  if (eventKey.startsWith('online')) return '在线奖励';
  if (eventKey.startsWith('weekend')) return '周末活动';
  if (eventKey.startsWith('return')) return '回流礼';
  if (eventKey.startsWith('newyear')) return '新年活动';
  if (eventKey.startsWith('register')) return '注册活动';
  if (eventKey.startsWith('checkin')) return '签到奖励';
  return '非支付福利';
}

export function EventsSection() {
  const [state, setState] = useState<EventStateResponse | null>(null);
  const [onlyClaimable, setOnlyClaimable] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setState(await wp14bSocialEventsApi.eventState());
    } catch {
      // http layer already notifies
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const claimOffer = async (offer: Wp14bEventOffer) => {
    if (busy) return;
    setBusy(`${offer.eventKey}:${offer.slotKey}`);
    try {
      const result = await claimEventOffer(offer);
      refreshAfterPlayerState(result);
      pushRewardToast(result.message);
      await load();
    } catch {
      // http layer already notifies
    } finally {
      setBusy(null);
    }
  };

  const claimRanking = async (entry: Wp14bRankingEntry) => {
    if (busy) return;
    setBusy(`ranking:${entry.rankingType}`);
    try {
      const result = await claimRankingEntry(entry);
      refreshAfterPlayerState(result);
      pushRewardToast(result.message);
      await load();
    } catch {
      // http layer already notifies
    } finally {
      setBusy(null);
    }
  };

  const offers = (state?.offers ?? []).filter((offer) => !onlyClaimable || offer.claimable);
  const grouped = new Map<string, Wp14bEventOffer[]>();
  for (const offer of offers) {
    const key = groupEventKey(offer.eventKey);
    const list = grouped.get(key);
    if (list) list.push(offer);
    else grouped.set(key, [offer]);
  }

  return (
    <div className="flex h-full min-h-0 flex-col gap-3 overflow-hidden p-3">
      <section className="rounded-2xl border border-gold-300/15 bg-ink-950/35 p-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <CalendarDays size={18} className="text-gold-200" aria-hidden="true" />
            <h3 className="text-[16px] font-semibold text-gold-100">服务端时钟与活动窗口</h3>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setOnlyClaimable((value) => !value)}
              className={`${ACTION_BUTTON} ${onlyClaimable ? 'border-gold-200 bg-gold-300/15 text-gold-100' : ''}`}
            >
              {onlyClaimable ? '仅看可领' : '查看全部'}
            </button>
            <button type="button" className={ACTION_BUTTON} onClick={() => void load()}>
              <RefreshCw size={14} aria-hidden="true" />
              刷新
            </button>
          </div>
        </div>
        {state ? (
          <>
            <p className="mt-1 text-[12px] text-mist-300">
              当前时间 {formatDateTime(state.serverTime)} · 第{' '}
              {state.weekIndex} 周 · 注册第 {state.elapsedDays + 1} 天
            </p>
            <div className="mt-2 flex flex-wrap gap-1.5">
              {state.windows.map((window) => (
                <span
                  key={window.key}
                  className={`${CHIP} ${window.open ? 'border-jade-300/60 text-jade-200' : ''}`}
                >
                  {window.label} · {window.open ? '开放中' : '未开放'}
                </span>
              ))}
              <span className={CHIP}>封魔季奖励 +{state.multipliers.sealDevilRewardPct}%</span>
              <span className={CHIP}>周年倍率 ×{state.multipliers.anniversary}</span>
            </div>
          </>
        ) : (
          <p className="mt-1 text-[12px] text-mist-300">正在读取活动状态…</p>
        )}
      </section>

      <div className="grid min-h-0 flex-1 grid-cols-1 gap-3 overflow-hidden lg:grid-cols-[minmax(0,1.5fr)_minmax(250px,0.8fr)]">
        <section className="flex min-h-0 flex-col rounded-2xl border border-gold-300/15 bg-ink-950/35 p-3">
          <div className="flex items-center gap-2">
            <Gift size={17} className="text-gold-200" aria-hidden="true" />
            <h3 className="text-[15px] font-semibold text-gold-100">活动一览</h3>
          </div>
          <div className="mt-2 min-h-0 flex-1 space-y-3 overflow-y-auto pr-1">
            {[...grouped.entries()].map(([group, list]) => (
              <div key={group}>
                <h4 className="sticky top-0 z-10 bg-ink-950/90 py-1 text-[13px] font-semibold text-gold-200">
                  {group}
                </h4>
                <div className="space-y-1.5">
                  {list.map((offer) => {
                    const key = `${offer.eventKey}:${offer.slotKey}`;
                    return (
                      <article
                        key={key}
                        className="flex items-center justify-between gap-2 rounded-xl border border-white/5 bg-white/[0.04] px-3 py-2"
                      >
                        <div className="min-w-0">
                          <p className="truncate text-[13px] font-semibold text-mist-100">
                            {offer.title}
                          </p>
                          <p className="truncate text-[12px] text-mist-400">
                            {offer.description} · {formatRawRewards(offer.rawRewards)}
                            {offer.reason ? ` · ${offer.reason}` : ''}
                          </p>
                        </div>
                        {offer.claimed ? (
                          <span className="inline-flex shrink-0 items-center gap-1 text-[12px] text-jade-300">
                            <Check size={14} aria-hidden="true" />
                            已领
                          </span>
                        ) : (
                          <button
                            type="button"
                            disabled={!offer.claimable || busy !== null}
                            onClick={() => void claimOffer(offer)}
                            className={`${ACTION_BUTTON} shrink-0`}
                          >
                            {busy === key ? '领取中' : '领取'}
                          </button>
                        )}
                      </article>
                    );
                  })}
                </div>
              </div>
            ))}
            {state && offers.length === 0 && (
              <p className="py-8 text-center text-[13px] text-mist-300">当前没有符合条件的活动奖励。</p>
            )}
          </div>
        </section>

        <section className="flex min-h-0 flex-col rounded-2xl border border-gold-300/15 bg-ink-950/35 p-3">
          <div className="flex items-center gap-2">
            <Trophy size={17} className="text-gold-200" aria-hidden="true" />
            <h3 className="text-[15px] font-semibold text-gold-100">每日排行结算</h3>
          </div>
          <p className="mt-1 text-[12px] text-mist-400">按服务端玩家数据实时排名，前 20 名发放邮件回执。</p>
          <div className="mt-2 min-h-0 flex-1 space-y-1.5 overflow-y-auto pr-1">
            {(state?.rankings ?? []).map((entry) => (
              <article
                key={entry.rankingType}
                className="rounded-xl border border-white/5 bg-white/[0.04] px-3 py-2"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="truncate text-[13px] font-semibold text-mist-100">
                    {entry.name}
                  </span>
                  <span className="shrink-0 text-[12px] text-gold-200">
                    {entry.rank ? `第 ${entry.rank} 名` : entry.available ? '未上榜' : '未开放'}
                  </span>
                </div>
                <p className="text-[12px] text-mist-400">
                  分数 {entry.score} / 门槛 {entry.requirement} · 奖励 {entry.award ?? '-'}
                  {entry.reason ? ` · ${entry.reason}` : ''}
                </p>
                <div className="mt-1 flex justify-end">
                  {entry.claimed ? (
                    <span className="text-[12px] text-jade-300">已结算</span>
                  ) : (
                    <button
                      type="button"
                      disabled={!entry.claimable || busy !== null}
                      onClick={() => void claimRanking(entry)}
                      className={ACTION_BUTTON}
                    >
                      {busy === `ranking:${entry.rankingType}` ? '结算中' : '领取结算'}
                    </button>
                  )}
                </div>
              </article>
            ))}
          </div>
        </section>
      </div>
    </div>
  );
}
