import { useEffect, useState } from 'react';
import { ArrowRight, BarChart3, RefreshCw, Scale, Swords } from 'lucide-react';
import type {
  CombatPowerBreakdownResponse,
  CombatPowerCompareResponse,
} from '@js/shared';
import { formatNumber, formatSigned } from '../../../lib/format';
import { wp15SocialApi } from '../../../net/wp15-social-api';
import { useUiStore, type ModalInput } from '../../../stores/ui-store';
import { RadarChart, SealButton } from '../../kit';
import { errorMessage, RankBadge, Wp15Card, Wp15StatusPill } from './Wp15Shared';

function resolveWeaknessModal(key: string, label = ''): { label: string; modal: ModalInput } {
  const lower = `${key} ${label}`.toLowerCase();
  if (lower.includes('equip') || lower.includes('weapon') || lower.includes('artifact') || lower.includes('gem')) {
    return { label: '前往炼器阁', modal: { type: 'wp10-equipment' } };
  }
  if (lower.includes('pet') || lower.includes('beast') || lower.includes('mount') || label.includes('灵兽')) {
    return { label: '前往灵兽培养', modal: { type: 'growth' } };
  }
  if (lower.includes('spirit') || lower.includes('star') || lower.includes('tech')) {
    return { label: '前往星灵科技', modal: { type: 'growth' } };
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
  const [breakdown, setBreakdown] = useState<CombatPowerBreakdownResponse | null>(null);
  const [compare, setCompare] = useState<CombatPowerCompareResponse | null>(null);
  const [targetId, setTargetId] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadBreakdown = async () => {
    try {
      const response = await wp15SocialApi.combatPowerBreakdown();
      setBreakdown(response);
      setError(null);
    } catch (caught) {
      setError(errorMessage(caught));
    }
  };

  useEffect(() => {
    void loadBreakdown();
  }, []);

  const runCompare = async () => {
    const targetPlayerId = targetId.trim();
    if (!targetPlayerId) {
      setError('请输入要对比的玩家 ID');
      return;
    }
    if (busy) return;
    setBusy('compare');
    try {
      const response = await wp15SocialApi.compareCombatPower(targetPlayerId);
      setCompare(response);
      setBreakdown(response.mine);
      setError(null);
    } catch (caught) {
      setError(errorMessage(caught));
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="thin-scroll h-full min-h-0 overflow-y-auto p-2 lg:p-3" data-testid="wp15-power-tab">
      <div className="space-y-2 lg:space-y-3">
        <Wp15Card>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="min-w-0">
              <div className="flex flex-wrap items-baseline gap-2">
                <h3 className="font-display text-[15px] font-semibold text-gold-100 lg:text-[17px]">
                  八维战力罗盘
                </h3>
                <span className="text-[12px] text-mist-300">
                  总战力 <strong className="tabular-nums text-gold-100">{formatNumber(breakdown?.totalCombatPower ?? 0)}</strong>
                </span>
                {breakdown ? (
                  <Wp15StatusPill tone="good">汇总 {formatNumber(breakdown.reconciliation.categorySum)}</Wp15StatusPill>
                ) : null}
              </div>
            </div>
            <SealButton
              variant="ghost"
              onClick={() => void loadBreakdown()}
              disabled={busy !== null}
              className="min-h-[38px] px-2.5 text-[12px] lg:min-h-[44px] lg:px-3"
            >
              <RefreshCw size={14} aria-hidden="true" />
              刷新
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
                  size={162}
                  tone="stage"
                  ariaLabel="八维战力罗盘"
                  data={breakdown.entries.map((entry) => ({
                    key: entry.key,
                    label: entry.label,
                    value: entry.benchmark > 0 ? Math.min(100, Math.round((entry.metric / entry.benchmark) * 100)) : 20,
                    compareValue: compare
                      ? (() => {
                          const targetEntry = compare.target.entries.find((item) => item.key === entry.key);
                          if (!targetEntry || targetEntry.benchmark <= 0) return undefined;
                          return Math.min(100, Math.round((targetEntry.metric / targetEntry.benchmark) * 100));
                        })()
                      : undefined,
                  }))}
                />
              </div>
              <div className="min-w-0 flex-1 space-y-1.5 text-[12px] text-mist-300">
                <div className="flex flex-wrap items-center justify-between gap-1">
                  <span className="font-semibold text-gold-100">八维成长均衡度 · 短板提升直达</span>
                  <span className="tabular-nums text-mist-400">基准 {formatNumber(breakdown.benchmarkBattleValue)}</span>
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
                          className="flex min-h-[38px] items-center justify-between gap-2 rounded-lg border border-gold-300/22 bg-ink-900/55 px-2.5 text-left transition-[border-color,background-color] duration-150 hover:border-gold-300/50 hover:bg-gold-300/10 lg:min-h-[44px] lg:px-3"
                        >
                          <span className="min-w-0 truncate font-medium text-mist-100">
                            短板：{weak.label}（{pct}%）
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

          <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2">
            {(breakdown?.entries ?? []).map((entry) => (
              <article
                key={entry.key}
                data-testid={`wp15-power-entry-${entry.key}`}
                className="rounded-xl border border-white/10 bg-white/[0.03] p-3"
              >
                <div className="flex items-center gap-2">
                  <span className="min-w-0 flex-1 truncate text-[14px] font-semibold text-mist-100">
                    {entry.label}
                  </span>
                  <RankBadge rank={entry.rank} />
                </div>
                <div className="mt-1.5 flex flex-wrap items-baseline gap-x-3 gap-y-1 text-[12px]">
                  <span className="font-semibold tabular-nums text-gold-100">
                    战力 {formatNumber(entry.value)}
                  </span>
                  <span className="tabular-nums text-mist-300">占比 {entry.sharePct.toFixed(2)}%</span>
                  <span className="tabular-nums text-mist-400">
                    养成值 {formatNumber(entry.metric)} / 基准 {formatNumber(entry.benchmark)}
                  </span>
                </div>
                <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-white/10">
                  <div
                    className="h-full rounded-full bg-gradient-to-r from-gold-300 via-jade-300 to-sky-300"
                    style={{ width: `${Math.max(2, Math.min(100, Math.round(entry.sharePct)))}%` }}
                  />
                </div>
                <div className="mt-1.5 flex items-center justify-between gap-2 text-[12px] text-mist-400">
                  <span className="truncate">{entry.unlock || '等级解锁'}</span>
                  <span className="shrink-0 tabular-nums">
                    档位门槛 B/A/S：{(entry.thresholds.b * 100).toFixed(0)} / {(entry.thresholds.a * 100).toFixed(0)} /{' '}
                    {(entry.thresholds.s * 100).toFixed(0)}%
                  </span>
                </div>
              </article>
            ))}
          </div>
          {breakdown === null ? (
            <p className="py-8 text-center text-[13px] text-mist-300">正在读取 8 类战力构成…</p>
          ) : null}
        </Wp15Card>

        <Wp15Card>
          <div className="flex items-center gap-2">
            <Scale size={17} className="text-gold-200" aria-hidden="true" />
            <h3 className="font-display text-[15px] font-semibold text-gold-100">战力对比</h3>
          </div>
          <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-[minmax(0,1fr)_auto]">
            <label className="sr-only" htmlFor="wp15-compare-target">
              对比目标玩家 ID
            </label>
            <input
              id="wp15-compare-target"
              value={targetId}
              onChange={(event) => setTargetId(event.target.value)}
              placeholder="对比目标玩家 ID"
              className="min-h-[44px] min-w-0 rounded-xl border border-gold-300/25 bg-ink-950/65 px-3 text-[13px] text-mist-100 outline-none placeholder:text-mist-500 focus:border-gold-300/65"
            />
            <SealButton
              variant="secondary"
              onClick={() => void runCompare()}
              loading={busy === 'compare'}
              disabled={busy !== null}
              className="px-4"
            >
              <Swords size={15} aria-hidden="true" />
              开始对比
            </SealButton>
          </div>

          {compare ? (
            <div className="mt-3 space-y-2">
              <div className="flex flex-wrap items-center gap-2 text-[12px] text-mist-300">
                <span className="font-semibold text-gold-100">我方总战力 {formatNumber(compare.mine.totalCombatPower)}</span>
                <span>·</span>
                <span className="font-semibold text-jade-200">对手总战力 {formatNumber(compare.target.totalCombatPower)}</span>
                <span>·</span>
                <span>对比于 {new Date(compare.comparedAt).toLocaleString('zh-CN')}</span>
              </div>
              <div className="space-y-2">
                {compare.deltas.map((row) => {
                  const maxVal = Math.max(1, row.myValue, row.targetValue);
                  const myPct = Math.max(4, Math.round((row.myValue / maxVal) * 100));
                  const targetPct = Math.max(4, Math.round((row.targetValue / maxVal) * 100));
                  return (
                    <div
                      key={row.key}
                      className="rounded-xl border border-white/10 bg-white/[0.03] px-3 py-2 text-[12px]"
                    >
                      <div className="mb-1.5 flex items-center justify-between gap-2">
                        <span className="inline-flex items-center gap-1.5 font-semibold tabular-nums text-gold-100">
                          {formatNumber(row.myValue)}
                          <RankBadge rank={row.myRank} />
                        </span>
                        <span className="font-semibold text-mist-100">{row.label}</span>
                        <span className="inline-flex items-center gap-1.5 font-semibold tabular-nums text-jade-200">
                          <RankBadge rank={row.targetRank} />
                          {formatNumber(row.targetValue)}
                        </span>
                      </div>
                      <div className="grid grid-cols-2 items-center gap-1.5">
                        <div className="flex h-2 justify-end overflow-hidden rounded-full bg-white/10">
                          <div
                            className="h-full rounded-full bg-gradient-to-l from-gold-300 to-gold-500"
                            style={{ width: `${myPct}%` }}
                          />
                        </div>
                        <div className="flex h-2 justify-start overflow-hidden rounded-full bg-white/10">
                          <div
                            className="h-full rounded-full bg-gradient-to-r from-jade-300 to-jade-500"
                            style={{ width: `${targetPct}%` }}
                          />
                        </div>
                      </div>
                      <div
                        className={`mt-1 text-center font-semibold tabular-nums ${
                          row.advantage === 'MINE'
                            ? 'text-jade-200'
                            : row.advantage === 'TARGET'
                              ? 'text-cinnabar-200'
                              : 'text-mist-300'
                        }`}
                      >
                        差值 {formatSigned(row.delta)}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          ) : (
            <p className="mt-3 rounded-xl border border-dashed border-gold-300/22 px-3 py-4 text-center text-[12px] text-mist-400">
              输入玩家 ID 后即可展示双方八维战力对称对比与差值分析。
            </p>
          )}
        </Wp15Card>
      </div>
    </div>
  );
}
