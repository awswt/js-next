import { useEffect, useState } from 'react';
import { ArrowRight, BarChart3, Swords } from 'lucide-react';
import type { CombatPowerBreakdownResponse } from '@js/shared';
import { formatNumber } from '../../../lib/format';
import { wp15SocialApi } from '../../../net/wp15-social-api';
import { usePlayerStore } from '../../../stores/player-store';
import { useUiStore, type ModalInput } from '../../../stores/ui-store';
import { RadarChart, SealButton } from '../../kit';
import { errorMessage, RankBadge, Wp15Card } from './Wp15Shared';

function resolveWeaknessModal(key: string, label = ''): { label: string; modal: ModalInput } {
  const lower = `${key} ${label}`.toLowerCase();
  if (lower.includes('amulet') || label.includes('护符')) {
    return { label: '前往护符养成', modal: { type: 'growth', initialTab: 'amulet' } };
  }
  if (lower.includes('equip') || lower.includes('weapon') || lower.includes('artifact') || lower.includes('gem')) {
    return { label: '前往炼器阁', modal: { type: 'wp10-equipment' } };
  }
  if (lower.includes('pet') || lower.includes('beast') || lower.includes('mount') || label.includes('灵兽')) {
    return { label: '前往灵兽培养', modal: { type: 'growth', initialTab: 'fairy' } };
  }
  if (lower.includes('tech') || label.includes('科技')) {
    return { label: '前往科技树', modal: { type: 'growth', initialTab: 'tech' } };
  }
  if (lower.includes('spirit') || lower.includes('star')) {
    return { label: '前往星灵星座', modal: { type: 'growth', initialTab: 'star' } };
  }
  if (lower.includes('god')) {
    return { label: '前往封神榜', modal: { type: 'god-list' } };
  }
  if (lower.includes('tower') || lower.includes('pve')) {
    return { label: '前往降魔录', modal: { type: 'p7-pve-towers' } };
  }
  return { label: '前往武将殿', modal: { type: 'hero-stage' } };
}

export function PowerTab() {
  const openModal = useUiStore((s) => s.openModal);
  const snapshotPower = usePlayerStore((s) => s.snapshot?.player.combatPower ?? null);
  const [breakdown, setBreakdown] = useState<CombatPowerBreakdownResponse | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    void wp15SocialApi
      .combatPowerBreakdown()
      .then((response) => {
        if (!cancelled) {
          setBreakdown(response);
          setError(null);
        }
      })
      .catch((caught) => {
        if (!cancelled) setError(errorMessage(caught));
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const displayedTotalPower = snapshotPower ?? breakdown?.totalCombatPower ?? 0;

  return (
    <div className="thin-scroll h-full min-h-0 overflow-y-auto p-2 lg:p-3" data-testid="wp15-power-tab">
      <div className="space-y-2 lg:space-y-3">
        <Wp15Card>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-baseline gap-2.5">
              <h3 className="font-display text-[15px] font-semibold text-gold-100 lg:text-[17px]">
                八维战力罗盘
              </h3>
              <span className="text-[13px] text-mist-300">
                主公总战力 <strong className="tabular-nums text-gold-100">{formatNumber(displayedTotalPower)}</strong>
              </span>
            </div>
            <SealButton
              variant="secondary"
              onClick={() => openModal({ type: 'wp13', initialTab: 'arena' })}
              className="min-h-[44px] px-3 text-[12px]"
            >
              <Swords size={14} aria-hidden="true" />
              演武榜切磋
            </SealButton>
          </div>

          {!breakdown ? (
            <div className="mt-2 flex items-center gap-2 rounded-xl border border-gold-300/20 bg-ink-900/45 px-3 py-2">
              <BarChart3 size={16} className="text-gold-200" aria-hidden="true" />
              <span className="text-[12px] text-mist-400">正在读取战力档案…</span>
            </div>
          ) : null}

          {breakdown ? (
            <div className="mt-2 flex flex-col items-center gap-2.5 rounded-xl border border-gold-300/18 bg-ink-950/35 p-2 sm:flex-row lg:p-3">
              <div className="shrink-0">
                <RadarChart
                  size={168}
                  tone="stage"
                  ariaLabel="八维战力罗盘"
                  data={breakdown.entries.map((entry) => ({
                    key: entry.key,
                    label: entry.label,
                    value: entry.benchmark > 0 ? Math.min(100, Math.round((entry.metric / entry.benchmark) * 100)) : 20,
                  }))}
                />
              </div>
              <div className="min-w-0 flex-1 space-y-1.5 text-[12px] text-mist-300">
                <div className="flex flex-wrap items-center justify-between gap-1">
                  <span className="font-semibold text-gold-100">八维成长均衡度 · 短板提升直达</span>
                </div>
                <div className="grid grid-cols-1 gap-1.5">
                  {[...breakdown.entries]
                    .sort((a, b) => {
                      const ra = a.benchmark > 0 ? a.metric / a.benchmark : 1;
                      const rb = b.benchmark > 0 ? b.metric / b.benchmark : 1;
                      return ra - rb;
                    })
                    .slice(0, 3)
                    .map((weak) => {
                      const pct = weak.benchmark > 0 ? Math.min(100, Math.round((weak.metric / weak.benchmark) * 100)) : 0;
                      const target = resolveWeaknessModal(weak.key, weak.label);
                      return (
                        <button
                          key={`weak-${weak.key}`}
                          type="button"
                          onClick={() => openModal(target.modal)}
                          className="flex min-h-[44px] items-center justify-between gap-2 rounded-lg border border-gold-300/22 bg-ink-900/55 px-2.5 text-left transition-[border-color,background-color] duration-150 hover:border-gold-300/50 hover:bg-gold-300/10 lg:px-3"
                        >
                          <span className="min-w-0 truncate font-medium text-mist-100">
                            优先补强：{weak.label}（达成 {pct}%）
                          </span>
                          <span className="inline-flex shrink-0 items-center gap-1 font-semibold text-gold-200">
                            {target.label}
                            <ArrowRight size={13} aria-hidden="true" />
                          </span>
                        </button>
                      );
                    })}
                </div>
              </div>
            </div>
          ) : null}

          {error ? (
            <p
              role="alert"
              className="mt-2 rounded-xl border border-cinnabar-400/35 bg-cinnabar-500/12 px-3 py-2 text-[12px] text-cinnabar-100"
            >
              {error}
            </p>
          ) : null}

          <div className="mt-2.5 grid grid-cols-1 gap-2 sm:grid-cols-2">
            {(breakdown?.entries ?? []).map((entry) => (
              <article
                key={entry.key}
                data-testid={`wp15-power-entry-${entry.key}`}
                className="rounded-xl border border-white/10 bg-white/[0.03] p-2.5"
              >
                <div className="flex items-center gap-2">
                  <span className="min-w-0 flex-1 truncate text-[14px] font-semibold text-mist-100">
                    {entry.label}
                  </span>
                  <RankBadge rank={entry.rank} />
                </div>
                <div className="mt-1 flex flex-wrap items-baseline justify-between gap-2 text-[12px]">
                  <span className="font-semibold tabular-nums text-gold-100">
                    战力 {formatNumber(entry.value)}
                  </span>
                  <span className="tabular-nums text-mist-300">占比 {entry.sharePct.toFixed(1)}%</span>
                </div>
                <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-white/10">
                  <div
                    className="h-full rounded-full bg-gradient-to-r from-gold-300 via-jade-300 to-sky-300"
                    style={{ width: `${Math.max(4, Math.min(100, Math.round(entry.sharePct)))}%` }}
                  />
                </div>
                <div className="mt-1 flex items-center justify-between gap-2 text-[11px] text-mist-400">
                  <span className="truncate">{entry.unlock || '当前已开放'}</span>
                </div>
              </article>
            ))}
          </div>
          {breakdown === null ? (
            <p className="py-8 text-center text-[13px] text-mist-300">正在读取八维战力构成…</p>
          ) : null}
        </Wp15Card>
      </div>
    </div>
  );
}
