import { useEffect, useState } from 'react';
import { Castle, MapPin, Shield, Swords } from 'lucide-react';
import type { Wp13NationBattleResponse, Wp13NationCity, Wp13NationStateResponse } from '@js/shared';
import { formatNumber, formatRewards } from '../../../lib/format';
import { wp13Api } from '../../../net/wp13-api';
import { usePlayerStore } from '../../../stores/player-store';
import { useUiStore } from '../../../stores/ui-store';
import { SealButton } from '../../kit';
import { Wp13Error, Wp13Loading, Wp13SectionTitle, Wp13Stat, WP13_CARD, WP13_SUBCARD } from './wp13-ui';

export function Wp13NationSection({
  initialState,
}: {
  initialState?: Wp13NationStateResponse;
}) {
  const [state, setState] = useState<Wp13NationStateResponse | null>(initialState ?? null);
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>(
    initialState ? 'ready' : 'loading',
  );
  const [selectedId, setSelectedId] = useState<number>(
    initialState?.cities.find((city) => !city.ownerPlayerId)?.id ?? initialState?.cities[0]?.id ?? 1,
  );
  const [busy, setBusy] = useState<string | null>(null);
  const [lastBattle, setLastBattle] = useState<Wp13NationBattleResponse | null>(null);

  const load = async () => {
    try {
      const next = await wp13Api.nationState();
      setState(next);
      setSelectedId((current) =>
        next.cities.some((city) => city.id === current)
          ? current
          : next.cities.find((city) => !city.ownerPlayerId)?.id ?? next.cities[0]?.id ?? 1,
      );
      setStatus('ready');
    } catch {
      setStatus('error');
    }
  };

  useEffect(() => {
    if (!initialState) void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const run = async (key: string, action: () => Promise<void>) => {
    if (busy) return;
    setBusy(key);
    try {
      await action();
    } catch {
      // HTTP 层提示
    } finally {
      setBusy(null);
    }
  };

  const attack = (city: Wp13NationCity) =>
    run(`battle:${city.id}`, async () => {
      const response = await wp13Api.nationBattle(city.id, {});
      setLastBattle(response);
      usePlayerStore.getState().applySnapshot(response.playerState);
      useUiStore.getState().pushToast({
        tone: response.won ? 'reward' : 'info',
        title: response.won ? `占领「${response.city.name}」` : `强攻「${response.city.name}」失利`,
        message: `攻 ${formatNumber(response.attackPower)} / 守 ${formatNumber(response.defensePower)} · ${formatRewards(response.rewards)}`,
      });
      await load();
    });

  const garrison = (city: Wp13NationCity) =>
    run(`garrison:${city.id}`, async () => {
      const response = await wp13Api.nationGarrison(city.id, 500);
      usePlayerStore.getState().applySnapshot(response.playerState);
      useUiStore.getState().pushToast({
        tone: 'success',
        title: `已向「${response.city.name}」驻防 ${formatNumber(response.troopsAdded)}`,
        message: `消耗铜钱 ${formatNumber(response.copperCost)}`,
      });
      await load();
    });

  const settle = (city: Wp13NationCity) =>
    run(`settle:${city.id}`, async () => {
      const response = await wp13Api.nationSettle(city.id);
      usePlayerStore.getState().applySnapshot(response.playerState);
      useUiStore.getState().pushToast({
        tone: 'reward',
        title: `「${city.name}」占领结算`,
        message: formatRewards(response.rewards),
      });
      await load();
    });

  if (status === 'loading' && !state) return <Wp13Loading label="正在读取官渡 47 城…" />;
  if (status === 'error' && !state) return <Wp13Error message="国战地图加载失败" onRetry={() => void load()} />;
  if (!state) return null;

  const selected = state.cities.find((city) => city.id === selectedId) ?? state.cities[0] ?? null;
  const isMine =
    selected !== null &&
    (selected.ownerPlayerId === usePlayerStore.getState().snapshot?.player.id ||
      (state.myGuildId !== null && selected.ownerGuildId === state.myGuildId));

  return (
    <div className="thin-scroll h-full min-h-0 overflow-y-auto px-3 pb-4 pt-2" data-testid="wp13-nation-section">
      <div className="mb-3 grid grid-cols-2 gap-2 sm:grid-cols-5">
        <Wp13Stat label="国战赛季" value={state.seasonKey} hint={state.map.name} />
        <Wp13Stat label="我的战功" value={formatNumber(state.myContribution)} />
        <Wp13Stat label="军衔声望" value={formatNumber(state.myReputation)} />
        <Wp13Stat label="战绩" value={`${state.myWins} 胜 / ${state.myLosses} 负`} />
        <Wp13Stat label="已占城池" value={formatNumber(state.ownedCityCount)} />
      </div>

      <div className="grid gap-3 xl:grid-cols-[minmax(0,1.45fr)_320px]">
        <section className={WP13_CARD}>
          <Wp13SectionTitle
            title={`${state.map.name} · 47 城邻接图`}
            detail={`${state.map.desc || '选择城池后发起宣战；相邻城池间可行军'} · ${state.cards.length} 张计略卡`}
          />
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4">
            {state.cities.map((city) => {
              const mine =
                city.ownerPlayerId === usePlayerStore.getState().snapshot?.player.id ||
                (state.myGuildId !== null && city.ownerGuildId === state.myGuildId);
              return (
                <button
                  key={city.id}
                  type="button"
                  aria-pressed={city.id === selectedId}
                  onClick={() => setSelectedId(city.id)}
                  className={`min-h-[74px] rounded-xl border px-2.5 py-2 text-left transition-colors ${
                    city.id === selectedId
                      ? 'border-gold-200/75 bg-gold-300/14'
                      : mine
                        ? 'border-jade-300/35 bg-jade-400/8 hover:bg-jade-400/12'
                        : 'border-white/10 bg-white/[0.025] hover:bg-white/[0.06]'
                  }`}
                  data-testid={`wp13-nation-city-${city.id}`}
                >
                  <div className="flex items-center justify-between gap-1">
                    <span className="truncate text-[13px] font-semibold text-mist-100">
                      #{city.id} {city.name}
                    </span>
                    <MapPin size={13} className={mine ? 'text-jade-300' : 'text-mist-400'} aria-hidden="true" />
                  </div>
                  <div className="mt-1 truncate text-[11px] text-mist-400">
                    {city.ownerPlayerName ?? city.ownerGuildName ?? '中立'} · {city.adjacentCityIds.length} 邻城
                  </div>
                  <div className="text-[11px] tabular-nums text-gold-200/80">
                    有效防御 {formatNumber(city.effectiveDefence)} · 驻防 {formatNumber(city.garrison)}
                  </div>
                </button>
              );
            })}
          </div>
        </section>

        <div className="flex min-h-0 flex-col gap-3">
          <section className={WP13_CARD}>
            <Wp13SectionTitle title="城池行动" detail="宣战、驻防与每日占领结算" />
            {selected ? (
              <>
                <div className="mb-2 rounded-xl border border-gold-200/20 bg-gold-300/8 p-3">
                  <div className="flex items-center gap-2">
                    <Castle size={18} className="text-gold-200" aria-hidden="true" />
                    <div className="font-display text-[17px] font-semibold text-gold-100">
                      #{selected.id} {selected.name}
                    </div>
                  </div>
                  <div className="mt-1 text-[12px] text-mist-300">
                    归属：{selected.ownerPlayerName ?? selected.ownerGuildName ?? '中立'}
                    {selected.ownerGuildName && selected.ownerPlayerName ? ` · ${selected.ownerGuildName}` : ''}
                  </div>
                  <div className="mt-1 text-[12px] text-mist-300">
                    原版防御 {formatNumber(selected.baseDefence)} → 模拟防御 {formatNumber(selected.effectiveDefence)}
                  </div>
                  <div className="mt-1 text-[11px] text-mist-400">
                    邻接：{selected.adjacentCityIds.join(' / ') || '无'}
                  </div>
                </div>
                <div className="grid gap-2">
                  <SealButton
                    loading={busy === `battle:${selected.id}`}
                    disabled={busy !== null || isMine}
                    onClick={() => void attack(selected)}
                  >
                    <Swords size={15} aria-hidden="true" />
                    {isMine ? '己方城池' : '宣战并结算'}
                  </SealButton>
                  <SealButton
                    variant="secondary"
                    loading={busy === `garrison:${selected.id}`}
                    disabled={busy !== null || !isMine}
                    onClick={() => void garrison(selected)}
                  >
                    <Shield size={15} aria-hidden="true" />
                    驻防 500（铜钱 100）
                  </SealButton>
                  <SealButton
                    variant="secondary"
                    loading={busy === `settle:${selected.id}`}
                    disabled={busy !== null || !isMine || selected.settledToday}
                    onClick={() => void settle(selected)}
                  >
                    {selected.settledToday ? '今日已结算' : '领取占领结算'}
                  </SealButton>
                </div>
                {lastBattle ? (
                  <div className="mt-2 rounded-xl border border-white/10 bg-white/[0.03] p-2.5 text-[12px] text-mist-200">
                    最近战报：{lastBattle.won ? '胜利' : '失利'} · 攻 {formatNumber(lastBattle.attackPower)} / 守{' '}
                    {formatNumber(lastBattle.defensePower)} · 战功 +{lastBattle.contributionGained} ·{' '}
                    {formatRewards(lastBattle.rewards)}
                  </div>
                ) : null}
              </>
            ) : (
              <p className={WP13_SUBCARD}>暂无可选城池</p>
            )}
          </section>

          <section className={WP13_CARD}>
            <Wp13SectionTitle title="国战事件" detail={`${state.events.length} 个日程节点`} />
            <div className="space-y-1.5">
              {state.events.map((event) => (
                <div key={event.id} className={`${WP13_SUBCARD} flex items-center justify-between text-[12px]`}>
                  <span className="text-mist-100">{event.name || `事件 ${event.eventId}`}</span>
                  <span className="text-gold-200">第 {event.day} 天</span>
                </div>
              ))}
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}
