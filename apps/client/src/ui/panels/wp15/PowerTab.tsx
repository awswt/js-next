import { useEffect, useState } from 'react';
import { BarChart3, RefreshCw, Scale, Swords } from 'lucide-react';
import type {
  CombatPowerBreakdownResponse,
  CombatPowerCompareResponse,
} from '@js/shared';
import { formatNumber, formatSigned } from '../../../lib/format';
import { wp15SocialApi } from '../../../net/wp15-social-api';
import { SealButton } from '../../kit';
import { errorMessage, RankBadge, Wp15Card, Wp15StatusPill } from './Wp15Shared';

export function PowerTab() {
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
    <div className="thin-scroll h-full min-h-0 overflow-y-auto p-3" data-testid="wp15-power-tab">
      <div className="space-y-3">
        <Wp15Card>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="font-display text-[17px] font-semibold text-gold-100">
                战力构成对比 · 8 类构成 + S / A / B / C 权威档位
              </h3>
              <p className="mt-1 text-[12px] text-mist-300">
                总战力来自服务端 computeCombatPower / 玩家权威快照，8 类分项严格对账；前端不自行计算档位。
              </p>
            </div>
            <SealButton
              variant="ghost"
              onClick={() => void loadBreakdown()}
              disabled={busy !== null}
              className="px-3"
            >
              <RefreshCw size={15} aria-hidden="true" />
              刷新
            </SealButton>
          </div>

          <div className="mt-3 flex flex-wrap items-center gap-2 rounded-xl border border-gold-300/20 bg-ink-900/45 px-3 py-2">
            <BarChart3 size={17} className="text-gold-200" aria-hidden="true" />
            <span className="text-[13px] font-semibold text-gold-100">
              权威总战力 {formatNumber(breakdown?.totalCombatPower ?? 0)}
            </span>
            {breakdown ? (
              <>
                <Wp15StatusPill tone="good">8 类汇总 {formatNumber(breakdown.reconciliation.categorySum)}</Wp15StatusPill>
                <Wp15StatusPill tone={breakdown.reconciliation.delta === 0 ? 'good' : 'bad'}>
                  对账差值 {formatSigned(breakdown.reconciliation.delta)}
                </Wp15StatusPill>
                <span className="text-[12px] text-mist-400">
                  基准档位行 #{breakdown.benchmarkRowId} · battleValue {formatNumber(breakdown.benchmarkBattleValue)}
                </span>
              </>
            ) : (
              <span className="text-[12px] text-mist-400">正在读取权威拆解…</span>
            )}
          </div>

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
            <div className="mt-3 overflow-x-auto">
              <div className="mb-2 flex flex-wrap items-center gap-2 text-[12px] text-mist-300">
                <span>我方总战力 {formatNumber(compare.mine.totalCombatPower)}</span>
                <span>·</span>
                <span>对方总战力 {formatNumber(compare.target.totalCombatPower)}</span>
                <span>·</span>
                <span>对比时间 {new Date(compare.comparedAt).toLocaleString('zh-CN')}</span>
              </div>
              <table className="w-full min-w-[520px] border-collapse text-left text-[12px]">
                <thead>
                  <tr className="text-mist-400">
                    <th className="py-2 pr-2 font-medium">构成</th>
                    <th className="px-2 py-2 text-right font-medium">我方战力</th>
                    <th className="px-2 py-2 text-center font-medium">我方档位</th>
                    <th className="px-2 py-2 text-right font-medium">对方战力</th>
                    <th className="px-2 py-2 text-center font-medium">对方档位</th>
                    <th className="py-2 pl-2 text-right font-medium">差值</th>
                  </tr>
                </thead>
                <tbody>
                  {compare.deltas.map((row) => (
                    <tr key={row.key} className="border-t border-white/8 text-mist-200">
                      <td className="py-2 pr-2 font-semibold text-mist-100">{row.label}</td>
                      <td className="px-2 py-2 text-right tabular-nums">{formatNumber(row.myValue)}</td>
                      <td className="px-2 py-2 text-center">
                        <RankBadge rank={row.myRank} />
                      </td>
                      <td className="px-2 py-2 text-right tabular-nums">{formatNumber(row.targetValue)}</td>
                      <td className="px-2 py-2 text-center">
                        <RankBadge rank={row.targetRank} />
                      </td>
                      <td
                        className={`py-2 pl-2 text-right font-semibold tabular-nums ${
                          row.advantage === 'MINE'
                            ? 'text-jade-200'
                            : row.advantage === 'TARGET'
                              ? 'text-cinnabar-200'
                              : 'text-mist-300'
                        }`}
                      >
                        {formatSigned(row.delta)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="mt-3 rounded-xl border border-dashed border-gold-300/22 px-3 py-4 text-center text-[12px] text-mist-400">
              输入玩家 ID 后由服务端返回同一口径的 8 类战力与档位对比。
            </p>
          )}
        </Wp15Card>
      </div>
    </div>
  );
}
