import { useCallback, useEffect, useState } from 'react';
import { Compass, MapPin, Shield, Swords } from 'lucide-react';
import type {
  BattleReport,
  Reward,
  Wp14aBattleReportSummary,
  Wp14aWorldCityView,
  Wp14aWorldMapResponse,
  Wp14aWorldResourceNodeView,
  Wp14aWorldResourcesResponse,
} from '@js/shared';
import { formatNumber, formatRewards } from '../../../lib/format';
import { formatReportKind } from '../../../lib/zh-labels';
import { wp14aApi } from '../../../net/wp14a-api';
import { usePlayerStore } from '../../../stores/player-store';
import { useUiStore } from '../../../stores/ui-store';
import { SealButton, StageShell, StatLine } from '../../kit';
import { FOCUS_RING } from '../../lib/styles';
import { BattleReportView } from '../../phase5/BattleReportView';
import { openReportReplay } from '../wp15/Wp15Shared';

type WorldTab = 'cities' | 'resources';

function ReportStrip({ reports }: { reports: readonly Wp14aBattleReportSummary[] }) {
  if (reports.length === 0) {
    return <p className="text-[12px] text-mist-400">暂无世界战报。</p>;
  }
  return (
    <div className="flex gap-2 overflow-x-auto pb-1">
      {reports.slice(0, 6).map((report) => (
        <div
          key={report.id}
          className="min-w-[190px] rounded-[12px] border border-white/10 bg-white/[0.04] px-3 py-2 text-[12px]"
        >
          <div className={report.attackerWon ? 'text-jade-300' : 'text-cinnabar-400'}>
            {formatReportKind(report.kind)} · {report.attackerWon ? '攻方胜' : '守方胜'}
          </div>
          <div className="mt-1 text-mist-300">
            {report.rewards.length > 0 ? formatRewards(report.rewards) : '无额外战利品'}
          </div>
        </div>
      ))}
    </div>
  );
}

export function WorldMapPanel() {
  const closeModal = useUiStore((state) => state.closeModal);
  const applySnapshot = usePlayerStore((state) => state.applySnapshot);
  const pushToast = useUiStore((state) => state.pushToast);
  const [tab, setTab] = useState<WorldTab>('cities');
  const [map, setMap] = useState<Wp14aWorldMapResponse | null>(null);
  const [resources, setResources] = useState<Wp14aWorldResourcesResponse | null>(null);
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
      const [nextMap, nextResources] = await Promise.all([
        wp14aApi.worldMap(),
        wp14aApi.worldResources(),
      ]);
      setMap(nextMap);
      setResources(nextResources);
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
        // 统一错误提示由 apiRequest 输出
      } finally {
        setBusy(null);
      }
    },
    [busy],
  );

  const patrol = (city: Wp14aWorldCityView) =>
    run(`patrol:${city.id}`, async () => {
      const res = await wp14aApi.worldPatrol(city.id);
      applySnapshot(res.playerState);
      pushToast({ tone: 'success', title: `${city.name}巡查完成`, message: formatRewards(res.rewards) });
      await load();
    });

  const occupy = (city: Wp14aWorldCityView) =>
    run(`occupy:${city.id}`, async () => {
      const res = await wp14aApi.worldOccupy(city.id);
      applySnapshot(res.playerState);
      if (res.battleReport) {
        setBattleResult({
          report: res.battleReport,
          won: res.won,
          text: res.won ? `已占领${city.name}` : `${city.name}占领失败：守军击退了你`,
          opponentName: `${city.name}守军`,
          rewards: res.rewards,
        });
      }
      pushToast({
        tone: res.won ? 'success' : 'error',
        title: res.won ? `已占领${city.name}` : `${city.name}占领失败`,
        message: res.won ? formatRewards(res.rewards) : '守军击退了你的进攻',
      });
      await load();
    });

  const plunder = (city: Wp14aWorldCityView) =>
    run(`plunder:${city.id}`, async () => {
      const res = await wp14aApi.worldPlunder(city.id);
      applySnapshot(res.playerState);
      if (res.battleReport) {
        setBattleResult({
          report: res.battleReport,
          won: res.won,
          text: res.won ? `${city.name}掠夺成功` : `${city.name}掠夺失败：守军击退了你`,
          opponentName: city.ownerName ?? `${city.name}守军`,
          rewards: res.rewards,
        });
      }
      pushToast({
        tone: res.won ? 'reward' : 'error',
        title: res.won ? `${city.name}掠夺成功` : `${city.name}掠夺失败`,
        message: res.won ? formatRewards(res.rewards) : '守军击退了你的劫掠',
      });
      await load();
    });

  const occupyResource = (node: Wp14aWorldResourceNodeView) =>
    run(`res-occupy:${node.id}`, async () => {
      const res = await wp14aApi.worldResourceOccupy(node.id);
      applySnapshot(res.playerState);
      if (res.battleReport) {
        setBattleResult({
          report: res.battleReport,
          won: res.won,
          text: res.won ? `已占领${node.name}` : `${node.name}占领失败：守军击退了你`,
          opponentName: `${node.name}守军`,
          rewards: res.rewards,
        });
      }
      pushToast({
        tone: res.won ? 'success' : 'error',
        title: res.won ? `已占领${node.name}` : `${node.name}占领失败`,
      });
      await load();
    });

  const collectResource = (node: Wp14aWorldResourceNodeView) =>
    run(`res-collect:${node.id}`, async () => {
      const res = await wp14aApi.worldResourceCollect(node.id);
      applySnapshot(res.playerState);
      pushToast({
        tone: 'reward',
        title: `${node.name}产出已领取`,
        message: `${formatRewards(res.rewards)} · ${Math.round(res.productionReport.effectiveMs / 60_000)} 分钟产出`,
      });
      await load();
    });

  const daily = tab === 'cities' ? map?.daily : resources?.daily;
  const reports = tab === 'cities' ? map?.recentReports ?? [] : resources?.recentReports ?? [];

  return (
    <div data-testid="wp14a-world-panel" className="h-full w-full">
      <StageShell
        title="世界 · 16 城与资源点"
        subtitle="城池巡逻/占领/掠夺、气运加成、资源点等级与离线产出"
        tabs={[
          { key: 'cities', label: '十六城' },
          { key: 'resources', label: '资源点' },
        ]}
        activeTab={tab}
        onTabChange={(key) => setTab(key as 'cities' | 'resources')}
        onClose={() => closeModal()}
      >
        {loading && !map ? (
          <div className="flex h-full items-center justify-center text-[14px] text-mist-300">
            正在展开世界沙盘…
          </div>
        ) : failed && !map ? (
          <div className="flex h-full flex-col items-center justify-center gap-3">
            <p className="text-[14px] text-cinnabar-400">世界地图读取失败</p>
            <SealButton variant="secondary" onClick={() => void load()}>
              重新读取
            </SealButton>
          </div>
        ) : map && resources ? (
          <div className="thin-scroll h-full min-h-0 overflow-y-auto p-3">
            <section className="mb-3 grid grid-cols-2 gap-x-4 gap-y-1 rounded-[18px] border border-gold-300/20 bg-ink-950/45 p-3 sm:grid-cols-5">
              <StatLine label="主公等级" value={`Lv.${map.playerLevel}`} />
              <StatLine
                label="今日巡查"
                value={`${daily?.patrolCount ?? 0}/${daily?.patrolLimit ?? 5}`}
              />
              <StatLine
                label="今日占领"
                value={`${daily?.occupyCount ?? 0}/${daily?.occupyLimit ?? 5}`}
              />
              <StatLine
                label="今日掠夺"
                value={`${daily?.plunderCount ?? 0}/${daily?.plunderLimit ?? 5}`}
              />
              <StatLine
                label="资源点占领"
                value={`${daily?.resourceOccupyCount ?? 0}/${daily?.resourceOccupyLimit ?? 5}`}
              />
            </section>

            <section className="mb-3">
              <div className="mb-1 text-[13px] font-semibold text-gold-100">最近战报</div>
              <ReportStrip reports={reports} />
            </section>

            {battleResult ? (
              <section
                className="mb-3 rounded-[18px] border border-gold-300/25 bg-ink-950/45 p-3"
                data-testid="wp14a-world-battle-result"
              >
                <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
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
                          source: 'world',
                          title: battleResult.text,
                          opponentName: battleResult.opponentName,
                          chapterName: '世界地图',
                          chapter: null,
                          rewards: battleResult.rewards,
                        })
                      }
                      className="min-h-[40px] px-3 text-[12px]"
                      data-testid="wp14a-world-3d-replay"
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
                <BattleReportView report={battleResult.report} defaultPlayerWon={battleResult.won} />
              </section>
            ) : null}

            {tab === 'cities' ? (
              <section data-testid="wp14a-world-cities">
                <div className="mb-2 flex flex-wrap gap-2">
                  {map.lucks.map((luck) => (
                    <span
                      key={luck.id}
                      title={luck.desc}
                      className="rounded-full border border-jade-300/25 bg-jade-500/10 px-3 py-1 text-[12px] text-jade-200"
                    >
                      气运{luck.id}·{luck.name}：{luck.desc}
                    </span>
                  ))}
                </div>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 xl:grid-cols-4">
                  {map.cities.map((city) => {
                    const occupiedByOther =
                      city.ownerPlayerId !== null && city.ownerPlayerId !== ''
                      && !city.isOwner;
                    const patrolDisabled =
                      !city.levelMet || (map.daily.patrolCount >= map.daily.patrolLimit);
                    const occupyDisabled =
                      !city.levelMet || city.isOwner || map.daily.occupyCount >= map.daily.occupyLimit;
                    const plunderDisabled =
                      !city.levelMet || !occupiedByOther || map.daily.plunderCount >= map.daily.plunderLimit;
                    return (
                      <article
                        key={city.id}
                        data-testid={`world-city-${city.id}`}
                        className="rounded-[18px] border border-white/10 bg-white/[0.035] p-3"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5 text-[15px] font-semibold text-gold-100">
                              <MapPin size={16} aria-hidden="true" />
                              {city.name}
                            </div>
                            <div className="text-[12px] text-mist-400">
                              需求 Lv.{city.levelLimit} · {city.pvp ? '跨服争夺' : '本服城池'}
                            </div>
                          </div>
                          <span className="shrink-0 rounded-full border border-gold-300/25 px-2 py-0.5 text-[12px] text-gold-200">
                            {city.isOwner ? '我的' : city.ownerName ?? '无主'}
                          </span>
                        </div>
                        <div className="mt-2 rounded-[12px] bg-ink-950/40 px-2.5 py-2 text-[12px] text-mist-300">
                          <div>气运：{city.luckName}</div>
                          <div className="truncate text-mist-400" title={city.luckDesc}>
                            {city.luckDesc || '暂无额外说明'}
                          </div>
                          <div className="mt-1">
                            繁荣度 {formatNumber(city.prosperity)} · 资源门户 {city.portalIds.join('、')}
                          </div>
                        </div>
                        <div className="mt-2 flex flex-wrap gap-2">
                          <SealButton
                            variant="secondary"
                            loading={busy === `patrol:${city.id}`}
                            disabled={busy !== null || patrolDisabled}
                            onClick={() => void patrol(city)}
                            className="min-h-[44px] px-3 text-[12px]"
                          >
                            <Compass size={14} aria-hidden="true" />
                            巡查
                          </SealButton>
                          <SealButton
                            variant="primary"
                            loading={busy === `occupy:${city.id}`}
                            disabled={busy !== null || occupyDisabled}
                            onClick={() => void occupy(city)}
                            className="min-h-[44px] px-3 text-[12px]"
                          >
                            <Shield size={14} aria-hidden="true" />
                            {city.isOwner ? '已占领' : '占领'}
                          </SealButton>
                          <SealButton
                            variant="secondary"
                            loading={busy === `plunder:${city.id}`}
                            disabled={busy !== null || plunderDisabled}
                            onClick={() => void plunder(city)}
                            className="min-h-[44px] px-3 text-[12px] text-cinnabar-400"
                          >
                            <Swords size={14} aria-hidden="true" />
                            掠夺
                          </SealButton>
                        </div>
                      </article>
                    );
                  })}
                </div>
              </section>
            ) : (
              <section data-testid="wp14a-world-resources">
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 xl:grid-cols-3">
                  {resources.resources.map((node) => (
                    <article
                      key={node.id}
                      data-testid={`world-resource-${node.id}`}
                      className="rounded-[18px] border border-white/10 bg-white/[0.035] p-3"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="truncate text-[15px] font-semibold text-gold-100">
                            {node.name}
                          </div>
                          <div className="text-[12px] text-mist-400">
                            资源点 #{node.id} · 等级 {node.level}（需 Lv.{node.requiredLevel}）
                          </div>
                        </div>
                        <span className="shrink-0 rounded-full border border-white/15 px-2 py-0.5 text-[12px] text-mist-200">
                          {node.isOwner ? '我的' : node.ownerName ?? '无主'}
                        </span>
                      </div>
                      <div className="mt-2 rounded-[12px] bg-ink-950/40 px-2.5 py-2 text-[12px] text-mist-300">
                        <div>
                          类型：{node.resourceTypeDesc} · 产出 {formatNumber(node.yield)}/
                          {Math.round(node.finishTimeSec / 60)} 分钟
                        </div>
                        <div>待领原始产量：{formatNumber(node.pendingRawUnits)}</div>
                        <div>所属城：#{node.assignedCityId ?? '—'} · 气运：#{node.luckId ?? '—'}</div>
                      </div>
                      <div className="mt-2 flex flex-wrap gap-2">
                        <SealButton
                          variant={node.isOwner ? 'ghost' : 'primary'}
                          loading={busy === `res-occupy:${node.id}`}
                          disabled={
                            busy !== null ||
                            !node.levelMet ||
                            node.isOwner ||
                            (resources.daily.resourceOccupyCount >= resources.daily.resourceOccupyLimit)
                          }
                          onClick={() => void occupyResource(node)}
                          className="min-h-[44px] px-3 text-[12px]"
                        >
                          {node.isOwner ? '已占领' : '占领'}
                        </SealButton>
                        <SealButton
                          variant="secondary"
                          loading={busy === `res-collect:${node.id}`}
                          disabled={busy !== null || !node.isOwner || node.pendingRawUnits <= 0}
                          onClick={() => void collectResource(node)}
                          className="min-h-[44px] px-3 text-[12px]"
                        >
                          领取产出
                        </SealButton>
                      </div>
                    </article>
                  ))}
                </div>
              </section>
            )}
          </div>
        ) : null}
      </StageShell>
    </div>
  );
}
