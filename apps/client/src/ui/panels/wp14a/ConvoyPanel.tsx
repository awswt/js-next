import { useCallback, useEffect, useState } from 'react';
import { Crown, RefreshCw, ShieldCheck, Swords, Truck } from 'lucide-react';
import type {
  BattleReport,
  Reward,
  Wp14aConvoyRankResponse,
  Wp14aConvoyViewResponse,
} from '@js/shared';
import { formatNumber, formatRewards } from '../../../lib/format';
import { formatReportKind } from '../../../lib/zh-labels';
import { wp14aApi } from '../../../net/wp14a-api';
import { usePlayerStore } from '../../../stores/player-store';
import { useUiStore } from '../../../stores/ui-store';
import { SealButton, StageShell, StatLine } from '../../kit';
import { BattleReportView } from '../../phase5/BattleReportView';
import { FOCUS_RING } from '../../lib/styles';
import { openReportReplay } from '../wp15/Wp15Shared';

function formatCountdown(remainingMs: number): string {
  const totalSec = Math.max(0, Math.ceil(remainingMs / 1000));
  const minutes = Math.floor(totalSec / 60);
  const seconds = totalSec % 60;
  return `${minutes}分${String(seconds).padStart(2, '0')}秒`;
}

export function ConvoyPanel() {
  const closeModal = useUiStore((state) => state.closeModal);
  const applySnapshot = usePlayerStore((state) => state.applySnapshot);
  const pushToast = useUiStore((state) => state.pushToast);
  const [view, setView] = useState<Wp14aConvoyViewResponse | null>(null);
  const [rank, setRank] = useState<Wp14aConvoyRankResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [battleResult, setBattleResult] = useState<{
    report: BattleReport;
    won: boolean;
    text: string;
    opponentName: string;
    rewards: Reward[];
  } | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setFailed(false);
    try {
      const [nextView, nextRank] = await Promise.all([
        wp14aApi.convoyState(),
        wp14aApi.convoyRank(),
      ]);
      setView(nextView);
      setRank(nextRank);
    } catch {
      setFailed(true);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const run = useCallback(
    async (key: string, fn: () => Promise<void>) => {
      if (busy) return;
      setBusy(key);
      try {
        await fn();
      } catch {
        // apiRequest 已弹统一错误提示
      } finally {
        setBusy(null);
      }
    },
    [busy],
  );

  const refreshNpc = (buyRed: boolean) =>
    run(buyRed ? 'buyRed' : 'refresh', async () => {
      const res = await wp14aApi.convoyRefreshNpc(buyRed);
      applySnapshot(res.playerState);
      pushToast({
        tone: buyRed ? 'reward' : 'success',
        title: buyRed ? '已购买红商镖队' : `商队刷新为 ${res.state.npc.tierName}`,
        message: `消耗 ${res.costGold} 金币`,
      });
      await load();
    });

  const start = (auto: boolean) =>
    run(auto ? 'auto' : 'start', async () => {
      const res = await wp14aApi.convoyStart(auto);
      applySnapshot(res.playerState);
      setBattleResult(null);
      pushToast({
        tone: 'success',
        title: auto ? '自动押镖已出发' : '镖车已出发',
        message: `货物价值 ${formatNumber(res.state.cargoCopper)} 铜钱${auto ? ' · 抵达后自动结算' : ''}`,
      });
      await load();
    });

  const escort = () =>
    run('escort', async () => {
      const res = await wp14aApi.convoyEscort();
      applySnapshot(res.playerState);
      pushToast({ tone: 'success', title: '护送守卫已就位', message: `消耗 ${res.costGold} 金币` });
      await load();
    });

  const claim = () =>
    run('claim', async () => {
      const res = await wp14aApi.convoyClaim();
      applySnapshot(res.playerState);
      pushToast({ tone: 'reward', title: '押镖奖励已领取', message: formatRewards(res.rewards) });
      await load();
    });

  const clearCd = () =>
    run('clear-cd', async () => {
      const res = await wp14aApi.convoyClearCd();
      applySnapshot(res.playerState);
      pushToast({ tone: 'success', title: '押镖冷却已清除', message: `消耗 ${res.costGold} 金币` });
      await load();
    });

  const raid = (targetPlayerId: string, name: string) =>
    run(`raid:${targetPlayerId}`, async () => {
      const res = await wp14aApi.convoyRaid(targetPlayerId);
      applySnapshot(res.playerState);
      setBattleResult({
        report: res.battleReport,
        won: res.won,
        opponentName: name,
        rewards: res.rewards,
        text: res.won
          ? `劫镖 ${name} 成功：夺得 ${formatNumber(res.lootCopper)} 铜钱，击毁货物 ${formatNumber(res.burnedCopper)}`
          : `劫镖 ${name} 失败：对方镖师击退了你`,
      });
      pushToast({
        tone: res.won ? 'reward' : 'error',
        title: res.won ? '劫镖成功' : '劫镖失败',
        message: res.won ? `夺得 ${formatNumber(res.lootCopper)} 铜钱` : undefined,
      });
      await load();
    });

  const claimRank = () =>
    run('rank-claim', async () => {
      const res = await wp14aApi.convoyClaimRank();
      applySnapshot(res.playerState);
      pushToast({
        tone: 'reward',
        title: `第 ${res.rank} 名押镖奖励`,
        message: formatRewards(res.rewards),
      });
      await load();
    });

  const now = Date.now();
  const state = view?.state;
  const remainingMs = state?.endsAt ? Math.max(0, state.endsAt - now) : 0;
  const segment = state?.routeSegment ?? 0;
  const totalSegments = state?.totalSegments ?? 16;
  const hasRefreshCd = state?.refreshCdUntil != null && state.refreshCdUntil > now;
  const hasAttackCd = state?.attackCdUntil != null && state.attackCdUntil > now;
  const hasDefenseCd = state?.defenseCdUntil != null && state.defenseCdUntil > now;

  return (
    <div data-testid="wp14a-convoy-panel" className="h-full w-full">
      <StageShell
        title="镖局 · 完整押运"
        subtitle="16 段镖路、NPC 品质刷新与红商、自动押镖、护送守卫、劫镖 CD 与排名奖励"
        onClose={() => closeModal()}
      >
        {loading && !view ? (
          <div className="flex h-full items-center justify-center text-[14px] text-mist-300">
            正在整理镖局路引…
          </div>
        ) : failed && !view ? (
          <div className="flex h-full flex-col items-center justify-center gap-3">
            <p className="text-[14px] text-cinnabar-400">镖局情报读取失败</p>
            <SealButton variant="secondary" onClick={() => void load()}>
              重新读取
            </SealButton>
          </div>
        ) : view && state ? (
          <div className="thin-scroll h-full min-h-0 overflow-y-auto p-3">
            <div className="grid grid-cols-1 gap-3 xl:grid-cols-[minmax(0,1.35fr)_minmax(300px,0.85fr)]">
              <div className="min-w-0 space-y-3">
                <section className="rounded-[20px] border border-gold-300/25 bg-ink-950/45 p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2 text-[16px] font-semibold text-gold-100">
                      <Truck size={19} aria-hidden="true" />
                      {state.status === 'IDLE'
                        ? '镖局待命'
                        : state.status === 'ESCORTING'
                          ? `镖车押运中 · 第 ${segment}/${totalSegments} 段`
                          : '镖车已抵达目的地'}
                    </div>
                    <div className="flex flex-wrap items-center gap-2 text-[12px]">
                      <span className="rounded-full border border-gold-300/30 px-2.5 py-1 text-gold-100">
                        {state.npc.tierName}
                      </span>
                      {state.npc.isRed ? (
                        <span className="rounded-full border border-cinnabar-400/40 bg-cinnabar-500/15 px-2.5 py-1 text-cinnabar-300">
                          红商
                        </span>
                      ) : null}
                      {state.guarded ? (
                        <span className="inline-flex items-center gap-1 rounded-full border border-jade-300/35 px-2.5 py-1 text-jade-200">
                          <ShieldCheck size={13} aria-hidden="true" />
                          护送守卫
                        </span>
                      ) : null}
                      {state.auto ? (
                        <span className="rounded-full border border-sky-300/35 px-2.5 py-1 text-sky-200">
                          自动押镖
                        </span>
                      ) : null}
                    </div>
                  </div>

                  <div className="mt-3 flex items-center gap-1" aria-label="16段镖路进度">
                    {Array.from({ length: totalSegments }, (_, index) => (
                      <span
                        key={index}
                        className={`h-[9px] flex-1 rounded-full ${
                          index < segment
                            ? 'bg-gradient-to-r from-jade-400 to-gold-200'
                            : 'bg-white/10'
                        }`}
                      />
                    ))}
                  </div>
                  <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-[12px] text-mist-300">
                    <span>
                      货物价值 {formatNumber(state.cargoCopper)} 铜钱 · 基础收益{' '}
                      {formatNumber(state.baseReward)}
                    </span>
                    <span>
                      {state.status === 'ESCORTING'
                        ? `剩余约 ${formatCountdown(remainingMs)}`
                        : state.status === 'ARRIVED'
                          ? '请领取押镖奖励'
                          : '选择商队后发车'}
                    </span>
                  </div>

                  <div className="mt-3 grid grid-cols-2 gap-x-4 gap-y-1 sm:grid-cols-3">
                    <StatLine
                      label="今日发车"
                      value={`${state.dailyStarts}/${state.dailyStartsLimit}`}
                    />
                    <StatLine
                      label="今日劫镖"
                      value={`${state.dailyRaidsDone}/${state.dailyRaidsLimit}`}
                    />
                    <StatLine
                      label="今日被劫"
                      value={`${state.dailyRaidsReceived}/${state.dailyRaidsReceivedLimit}`}
                    />
                    <StatLine
                      label="保护至"
                      value={
                        state.protectUntil && state.protectUntil > now
                          ? formatCountdown(state.protectUntil - now)
                          : '无'
                      }
                    />
                    <StatLine
                      label="劫镖冷却"
                      value={hasAttackCd ? formatCountdown((state.attackCdUntil ?? 0) - now) : '可用'}
                    />
                    <StatLine
                      label="刷新冷却"
                      value={hasRefreshCd ? formatCountdown((state.refreshCdUntil ?? 0) - now) : '可用'}
                    />
                  </div>

                  <div className="mt-3 flex flex-wrap gap-2">
                    {state.status === 'IDLE' ? (
                      <>
                        <SealButton
                          variant="primary"
                          loading={busy === 'start'}
                          disabled={
                            busy !== null ||
                            state.dailyStarts >= state.dailyStartsLimit
                          }
                          onClick={() => void start(false)}
                          className="min-h-[44px] px-4 text-[13px]"
                        >
                          发车（当前商队）
                        </SealButton>
                        <SealButton
                          variant="secondary"
                          loading={busy === 'auto'}
                          disabled={
                            busy !== null || state.dailyStarts >= state.dailyStartsLimit
                          }
                          onClick={() => void start(true)}
                          className="min-h-[44px] px-4 text-[13px]"
                        >
                          自动押镖（{view.params.autoCost}金币）
                        </SealButton>
                        <SealButton
                          variant="secondary"
                          loading={busy === 'refresh'}
                          disabled={busy !== null || hasRefreshCd}
                          onClick={() => void refreshNpc(false)}
                          className="min-h-[44px] px-3 text-[13px]"
                        >
                          <RefreshCw size={14} aria-hidden="true" />
                          刷新商队（{view.params.npcBuyGold}金币）
                        </SealButton>
                        <SealButton
                          variant="secondary"
                          loading={busy === 'buyRed'}
                          disabled={busy !== null || hasRefreshCd}
                          onClick={() => void refreshNpc(true)}
                          className="min-h-[44px] px-3 text-[13px] text-cinnabar-300"
                        >
                          购买红商（{view.params.topNpcBuyGold}金币）
                        </SealButton>
                      </>
                    ) : null}
                    {state.status === 'ESCORTING' ? (
                      <SealButton
                        variant="secondary"
                        loading={busy === 'escort'}
                        disabled={busy !== null || state.guarded}
                        onClick={() => void escort()}
                        className="min-h-[44px] px-4 text-[13px]"
                      >
                        <ShieldCheck size={14} aria-hidden="true" />
                        {state.guarded ? '已有护送守卫' : `派遣护送守卫（${view.params.autoCost}金币）`}
                      </SealButton>
                    ) : null}
                    {state.status === 'ARRIVED' ? (
                      <SealButton
                        variant="primary"
                        loading={busy === 'claim'}
                        disabled={busy !== null}
                        onClick={() => void claim()}
                        className="min-h-[44px] px-4 text-[13px]"
                      >
                        领取押镖奖励
                      </SealButton>
                    ) : null}
                    {hasRefreshCd || hasAttackCd || hasDefenseCd ? (
                      <SealButton
                        variant="ghost"
                        loading={busy === 'clear-cd'}
                        disabled={busy !== null}
                        onClick={() => void clearCd()}
                        className="min-h-[44px] px-3 text-[13px]"
                      >
                        清除冷却（{state.clearCdCostGold}金币）
                      </SealButton>
                    ) : null}
                  </div>
                </section>

                {battleResult ? (
                  <section className="rounded-[18px] border border-white/10 bg-white/[0.035] p-3">
                    <div className="mb-2 flex items-center justify-between gap-2">
                      <div
                        className={`text-[14px] font-semibold ${
                          battleResult.won ? 'text-jade-300' : 'text-cinnabar-400'
                        }`}
                      >
                        {battleResult.text}
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        <SealButton
                          variant="secondary"
                          onClick={() =>
                            openReportReplay(battleResult.report, {
                              won: battleResult.won,
                              source: 'convoy',
                              title: '劫镖战报',
                              opponentName: battleResult.opponentName,
                              chapterName: '镖局 · 完整押运',
                              chapter: null,
                              rewards: battleResult.rewards,
                            })
                          }
                          className="min-h-[40px] px-3 text-[12px]"
                          data-testid="wp14a-convoy-3d-replay"
                        >
                          <Swords size={14} aria-hidden="true" />
                          3D 回放
                        </SealButton>
                        <SealButton
                          variant="ghost"
                          onClick={() => setBattleResult(null)}
                          className="min-h-[40px] px-3 text-[12px]"
                        >
                          收起战报
                        </SealButton>
                      </div>
                    </div>
                    <BattleReportView
                      report={battleResult.report}
                      defaultPlayerWon={battleResult.won}
                    />
                  </section>
                ) : null}

                <section className="rounded-[18px] border border-white/10 bg-white/[0.035] p-3">
                  <div className="mb-2 flex items-center justify-between gap-2">
                    <div className="text-[14px] font-semibold text-gold-100">
                      镖局在途（可劫镖）
                    </div>
                    <div className="text-[12px] text-mist-400">
                      冷却/保护期间不可劫镖
                    </div>
                  </div>
                  {view.queue.length === 0 ? (
                    <p className="text-[12px] text-mist-400">当前没有其他玩家镖车在途。</p>
                  ) : (
                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                      {view.queue.map((entry) => {
                        const canRaid =
                          !entry.protected &&
                          state.dailyRaidsDone < state.dailyRaidsLimit &&
                          !hasAttackCd;
                        return (
                          <article
                            key={entry.playerId}
                            className="flex items-center justify-between gap-2 rounded-[14px] border border-white/10 bg-ink-950/40 p-2.5"
                          >
                            <div className="min-w-0">
                              <div className="truncate text-[13px] font-semibold text-mist-100">
                                {entry.name} · {entry.qualityName}
                              </div>
                              <div className="text-[12px] text-mist-400">
                                Lv.{entry.level} · 战力 {formatNumber(entry.combatPower)}
                              </div>
                              <div className="text-[12px] text-mist-400">
                                货物 {formatNumber(entry.cargoCopper)} · 第 {entry.routeSegment}/16 段
                              </div>
                            </div>
                            <SealButton
                              variant="secondary"
                              loading={busy === `raid:${entry.playerId}`}
                              disabled={busy !== null || !canRaid}
                              onClick={() => void raid(entry.playerId, entry.name)}
                              className="min-h-[44px] shrink-0 px-3 text-[12px] text-cinnabar-400"
                            >
                              <Swords size={14} aria-hidden="true" />
                              {entry.protected ? '保护中' : '劫镖'}
                            </SealButton>
                          </article>
                        );
                      })}
                    </div>
                  )}
                </section>

                <section className="rounded-[18px] border border-white/10 bg-white/[0.035] p-3">
                  <div className="mb-2 text-[14px] font-semibold text-gold-100">最近镖局战报</div>
                  {view.recentReports.length === 0 ? (
                    <p className="text-[12px] text-mist-400">暂无被劫/劫镖战报。</p>
                  ) : (
                    <div className="space-y-1.5">
                      {view.recentReports.slice(0, 6).map((report) => (
                        <div
                          key={report.id}
                          className="flex items-center justify-between gap-2 rounded-[12px] bg-ink-950/40 px-3 py-2 text-[12px]"
                        >
                          <span className={report.attackerWon ? 'text-jade-300' : 'text-cinnabar-400'}>
                            {formatReportKind(report.kind)} · {report.attackerWon ? '攻方胜' : '守方胜'}
                          </span>
                          <span className="text-mist-400">
                            {report.rewards.length > 0 ? formatRewards(report.rewards) : '无战利品'}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </section>
              </div>

              <aside className="min-w-0 space-y-3">
                <section className="rounded-[18px] border border-gold-300/20 bg-ink-950/45 p-3">
                  <div className="mb-2 flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 text-[14px] font-semibold text-gold-100">
                      <Crown size={16} aria-hidden="true" />
                      镖局本周排名
                    </div>
                    <span className="text-[12px] text-mist-300">
                      我的名次 #{rank?.myRank ?? '—'}
                    </span>
                  </div>
                  <SealButton
                    variant="primary"
                    loading={busy === 'rank-claim'}
                    disabled={busy !== null || !rank?.canClaim}
                    onClick={() => void claimRank()}
                    className="mb-3 min-h-[44px] w-full text-[13px]"
                  >
                    {rank?.claimedToday ? '今日排名奖励已领取' : '领取今日排名奖励'}
                  </SealButton>
                  <div className="thin-scroll max-h-[300px] space-y-1.5 overflow-y-auto pr-1">
                    {(rank?.entries ?? []).slice(0, 15).map((entry) => (
                      <div
                        key={entry.playerId}
                        className="flex items-center justify-between gap-2 rounded-[12px] bg-white/[0.04] px-2.5 py-2 text-[12px]"
                      >
                        <div className="min-w-0">
                          <span className="mr-1.5 text-gold-200">#{entry.rank}</span>
                          <span className="truncate text-mist-100">{entry.name}</span>
                          <div className="text-mist-400">
                            {entry.totalRuns} 趟 · 货物 {formatNumber(entry.totalCargoEarned)}
                          </div>
                        </div>
                        <span className="shrink-0 text-mist-300">{formatNumber(entry.score)} 分</span>
                      </div>
                    ))}
                  </div>
                </section>

                <section className="rounded-[18px] border border-white/10 bg-white/[0.035] p-3">
                  <div className="mb-2 flex items-center justify-between gap-2">
                    <div className="text-[14px] font-semibold text-gold-100">当前等级商队池</div>
                    <span className="text-[12px] text-mist-400">6 档</span>
                  </div>
                  <div className="grid grid-cols-2 gap-1.5">
                    {view.npcBracket.map((npc) => (
                      <div
                        key={npc.quality}
                        className={`rounded-[12px] border px-2.5 py-2 text-[12px] ${
                          npc.quality === state.quality
                            ? 'border-gold-300/60 bg-gold-300/10 text-gold-100'
                            : 'border-white/10 bg-ink-950/30 text-mist-300'
                        }`}
                      >
                        <div className="font-semibold">{npc.tierName}</div>
                        <div>
                          品阶 {npc.quality} · 符石 {npc.runeAwardNum}
                        </div>
                      </div>
                    ))}
                  </div>
                  <div className="mt-2 text-[12px] text-mist-400">
                    16 段全程 {formatCountdown(view.params.totalDurationMs)}，发车保护{' '}
                    {view.params.startProtectSec} 秒；红商需 {view.params.topNpcBuyGold} 金币购买。
                  </div>
                </section>
              </aside>
            </div>
          </div>
        ) : null}
      </StageShell>
    </div>
  );
}
