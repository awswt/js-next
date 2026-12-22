import { useEffect, useState } from 'react';
import { Award, Clock, Map, Shield } from 'lucide-react';
import type { Wp13CraftStateResponse, Wp13TeamfightStateResponse } from '@js/shared';
import { formatNumber } from '../../../lib/format';
import { wp13Api } from '../../../net/wp13-api';
import { Wp13Error, Wp13Loading, Wp13SectionTitle, Wp13Stat, WP13_CARD, WP13_SUBCARD } from './wp13-ui';

export function Wp13CrossServerSection({
  initialTeamfight,
  initialCraft,
}: {
  initialTeamfight?: Wp13TeamfightStateResponse;
  initialCraft?: Wp13CraftStateResponse;
} = {}) {
  const [teamfight, setTeamfight] = useState<Wp13TeamfightStateResponse | null>(
    initialTeamfight ?? null,
  );
  const [craft, setCraft] = useState<Wp13CraftStateResponse | null>(initialCraft ?? null);
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>(
    initialTeamfight && initialCraft ? 'ready' : 'loading',
  );

  const load = async () => {
    try {
      const [tf, cr] = await Promise.all([wp13Api.teamfightState(), wp13Api.craftState()]);
      setTeamfight(tf);
      setCraft(cr);
      setStatus('ready');
    } catch {
      setStatus('error');
    }
  };

  useEffect(() => {
    if (!initialTeamfight || !initialCraft) void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (status === 'loading' && (!teamfight || !craft)) {
    return <Wp13Loading label="正在读取跨服团战与争霸赛配置…" />;
  }
  if (status === 'error' && (!teamfight || !craft)) {
    return <Wp13Error message="跨服配置加载失败" onRetry={() => void load()} />;
  }
  if (!teamfight || !craft) return null;

  return (
    <div className="thin-scroll h-full min-h-0 overflow-y-auto px-3 pb-4 pt-2" data-testid="wp13-cross-section">
      <div className="mb-3 grid grid-cols-2 gap-2 sm:grid-cols-5">
        <Wp13Stat label="团战地图" value={teamfight.map.name} hint={`${teamfight.cities.length} 城点`} />
        <Wp13Stat label="团战 Buff" value={formatNumber(teamfight.buffCount)} hint={`${teamfight.buffers.length} 类展示`} />
        <Wp13Stat label="矿点 / 炮塔" value={`${teamfight.mines.length} / ${teamfight.turrets.length}`} />
        <Wp13Stat label="争霸赛周期" value={`${craft.times.length} 套`} hint={`${craft.bets.length} 个竞猜`} />
        <Wp13Stat label="英雄帖商店" value={formatNumber(craft.shopItemCount)} hint={`${craft.craftGeneralCount} 名争霸将`} />
      </div>

      <div className="grid gap-3 lg:grid-cols-2">
        <section className={WP13_CARD}>
          <Wp13SectionTitle title="跨服团战 47 城" detail={teamfight.map.desc || '城市、矿点、炮塔与 Buff 配置投影'} />
          <div className="thin-scroll max-h-[330px] space-y-1.5 overflow-y-auto pr-1">
            {teamfight.cities.slice(0, 24).map((city) => (
              <div key={city.id} className={`${WP13_SUBCARD} flex items-center justify-between gap-2 text-[12px]`}>
                <span className="flex min-w-0 items-center gap-2 text-mist-100">
                  <Map size={13} className="shrink-0 text-gold-200" aria-hidden="true" />
                  <span className="truncate">
                    #{city.id} {city.name}
                  </span>
                </span>
                <span className="shrink-0 text-[11px] text-mist-400">
                  邻城 {city.adjacentCityIds.length} · 阵营 {city.side}
                </span>
              </div>
            ))}
          </div>
          <div className="mt-2 grid grid-cols-2 gap-2">
            <div className={WP13_SUBCARD}>
              <div className="flex items-center gap-1.5 text-[12px] font-semibold text-gold-100">
                <Shield size={13} aria-hidden="true" />
                Buff 投影
              </div>
              <div className="mt-1 space-y-1 text-[11px] text-mist-400">
                {teamfight.buffers.slice(0, 4).map((buff) => (
                  <div key={buff.id}>{buff.desc || `Buff #${buff.id}`}</div>
                ))}
              </div>
            </div>
            <div className={WP13_SUBCARD}>
              <div className="flex items-center gap-1.5 text-[12px] font-semibold text-gold-100">
                <Award size={13} aria-hidden="true" />
                矿点与炮塔
              </div>
              <div className="mt-1 text-[11px] text-mist-400">
                采集耗时 {teamfight.mines.map((mine) => mine.gatherTime).join(' / ')}
              </div>
              <div className="mt-1 text-[11px] text-mist-400">
                炮塔 {teamfight.turrets.map((turret) => turret.turretCount).join(' / ')}
              </div>
            </div>
          </div>
        </section>

        <section className={WP13_CARD}>
          <Wp13SectionTitle title="跨服争霸赛 & 竞猜" detail={`${craft.shopItemCount} 件英雄帖商店配置`} />
          <div className="space-y-2">
            {craft.times.map((time) => (
              <div key={time.id} className={`${WP13_SUBCARD} flex flex-wrap items-center justify-between gap-2 text-[12px]`}>
                <span className="flex items-center gap-1.5 text-mist-100">
                  <Clock size={13} className="text-gold-200" aria-hidden="true" />
                  {time.name || `赛程 #${time.id}`}
                </span>
                <span className="text-[11px] text-mist-400">
                  报名 {formatNumber(time.signTime)}s · 淘汰 {formatNumber(time.knockoutTime)}s
                </span>
              </div>
            ))}
            {craft.bets.map((bet) => (
              <div key={bet.id} className={`${WP13_SUBCARD} flex items-center justify-between text-[12px]`}>
                <span className="text-mist-100">竞猜 #{bet.id} · 类型 {bet.betType}</span>
                <span className="text-[11px] text-gold-200">
                  {bet.choiceCount} 选项 · 第 {bet.openDay} 日
                </span>
              </div>
            ))}
          </div>
          <p className="mt-2 text-[11px] text-mist-400">
            当前界面为跨服团战/争霸赛配置与状态投影；下注、淘汰赛赛程推进与英雄帖商店购买将在后续多人并发阶段补齐。
          </p>
        </section>
      </div>
    </div>
  );
}
