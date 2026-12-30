import { useEffect, useState } from 'react';
import { Castle, MapPin, Route, Shield, Sparkles, Swords } from 'lucide-react';
import type {
  Wp13NationBattleResponse,
  Wp13NationCity,
  Wp13NationStateResponse,
} from '@js/shared';
import { formatNumber, formatRewards } from '../../../lib/format';
import { wp13Api } from '../../../net/wp13-api';
import { usePlayerStore } from '../../../stores/player-store';
import { useUiStore } from '../../../stores/ui-store';
import { SealButton } from '../../kit';
import { openReportReplay } from '../wp15/Wp15Shared';
import { Wp13Error, Wp13Loading, Wp13SectionTitle, Wp13Stat, WP13_CARD, WP13_SUBCARD } from './wp13-ui';
import { Wp13NationFamePanel, Wp13NationPhantomPanel } from './Wp13NationSubsystems';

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
  const [selectedCards, setSelectedCards] = useState<number[]>([]);
  const [tab, setTab] = useState<'map' | 'fame' | 'phantom'>('map');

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
      const stationId = state?.profile?.stationCityId ?? null;
      const stationCity =
        stationId !== null ? state?.cities.find((entry) => entry.id === stationId) ?? null : null;
      const myPlayerId = usePlayerStore.getState().snapshot?.player.id;
      const stationIsMine =
        stationCity !== null &&
        (stationCity.ownerPlayerId === myPlayerId ||
          (state?.myGuildId !== null && stationCity.ownerGuildId === state?.myGuildId));
      const fromCityId =
        stationId !== null &&
        stationId !== city.id &&
        stationIsMine &&
        city.adjacentCityIds.includes(stationId)
          ? stationId
          : undefined;
      const response = await wp13Api.nationBattle(city.id, {
        ...(fromCityId !== undefined ? { fromCityId } : {}),
        ...(selectedCards.length > 0 ? { cardIds: selectedCards } : {}),
      });
      setLastBattle(response);
      usePlayerStore.getState().applySnapshot(response.playerState);
      setSelectedCards([]);
      if (response.battleReport) {
        openReportReplay(response.battleReport, {
          won: response.won,
          title: `国战攻城 · ${response.city.name}`,
          opponentName: `${response.city.name}守军`,
          source: 'wp13',
          chapterName: '军团与跨服竞技',
          rewards: response.rewards,
        });
      }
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

  const march = (city: Wp13NationCity) =>
    run(`march:${city.id}`, async () => {
      const response = await wp13Api.nationMarch(city.id);
      useUiStore.getState().pushToast({
        tone: 'info',
        title: `部队正向「${city.name}」行军`,
        message: `预计 ${Math.ceil(response.moveSeconds / 60)} 分钟抵达`,
      });
      await load();
    });

  const craftCard = (cardId: number, count: number) =>
    run(`craft:${cardId}:${count}`, async () => {
      const response = await wp13Api.nationCraftCard(cardId, count);
      usePlayerStore.getState().applySnapshot(response.playerState);
      useUiStore.getState().pushToast({
        tone: 'success',
        title: `打造计略卡 ×${response.count}`,
        message: `消耗军资 ${formatNumber(response.resourceCost)} · 现有 ${response.owned} 张`,
      });
      await load();
    });

  const useCard = (cardId: number, cityId: number | null) =>
    run(`use:${cardId}`, async () => {
      const response = await wp13Api.nationUseCard(cardId, cityId);
      usePlayerStore.getState().applySnapshot(response.playerState);
      useUiStore.getState().pushToast({ tone: 'info', title: '计略生效', message: response.message });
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
  const profile = state.profile;
  const stationCityId = profile?.stationCityId ?? null;
  const isAtSelected = selected !== null && stationCityId === selected.id;
  const isAdjacentToStation =
    selected !== null &&
    stationCityId !== null &&
    selected.adjacentCityIds.includes(stationCityId);
  const canAttackSelected =
    selected !== null &&
    !isMine &&
    !profile?.awaitingRevive &&
    profile?.movingToCityId === null &&
    (stationCityId === null || isAtSelected || isAdjacentToStation);
  const canMarchSelected =
    selected !== null &&
    profile?.movingToCityId === null &&
    !isAtSelected &&
    isAdjacentToStation;
  const battleCards = state.cards.filter((card) => card.id >= 1 && card.id <= 5 && (card.owned ?? 0) > 0);
  const lastReport = lastBattle?.battleReport ?? null;

  return (
    <div className="thin-scroll h-full min-h-0 overflow-y-auto px-3 pb-4 pt-2" data-testid="wp13-nation-section">
      <div className="mb-3 flex flex-wrap items-center gap-1.5" role="tablist" aria-label="国战子系统">
        {(
          [
            { id: 'map', label: '国战地图' },
            { id: 'fame', label: '国家荣耀' },
            { id: 'phantom', label: '幻影部队' },
          ] as const
        ).map((entry) => (
          <button
            key={entry.id}
            type="button"
            role="tab"
            aria-selected={tab === entry.id}
            onClick={() => setTab(entry.id)}
            className={`rounded-lg border px-3 py-1.5 text-[12px] ${
              tab === entry.id
                ? 'border-gold-200/70 bg-gold-300/20 text-gold-100'
                : 'border-white/10 bg-white/[0.03] text-mist-300'
            }`}
            data-testid={`wp13-nation-tab-${entry.id}`}
          >
            {entry.label}
          </button>
        ))}
      </div>
      {tab === 'fame' ? (
        <Wp13NationFamePanel />
      ) : tab === 'phantom' ? (
        <Wp13NationPhantomPanel />
      ) : (
        <>
      <div className="mb-3 grid grid-cols-2 gap-2 sm:grid-cols-5">
        <Wp13Stat label="国战赛季" value={state.seasonKey} hint={state.map.name} />
        <Wp13Stat label="我的战功" value={formatNumber(state.myContribution)} />
        <Wp13Stat label="军衔声望" value={formatNumber(state.myReputation)} />
        <Wp13Stat label="战绩" value={`${state.myWins} 胜 / ${state.myLosses} 负`} />
        <Wp13Stat label="已占城池" value={formatNumber(state.ownedCityCount)} />
      </div>
      {profile ? (
        <div className={`${WP13_SUBCARD} mb-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-[12px] text-mist-200`}>
          <span>国战军资 <b className="tabular-nums text-gold-200">{formatNumber(profile.resource)}</b></span>
          <span>驻扎城池 #{profile.stationCityId ?? '—'}</span>
          {profile.movingToCityId !== null ? (
            <span className="text-jade-200">
              <Route size={13} className="mr-1 inline" aria-hidden="true" />
              行军中 → #{profile.movingToCityId}
              {profile.moveArriveAt !== null
                ? ` · ${new Date(profile.moveArriveAt).toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' })} 抵达`
                : ''}
            </span>
          ) : (
            <span className="text-mist-400">待命</span>
          )}
          {profile.awaitingRevive ? <span className="text-rose-300">部队待复苏</span> : null}
        </div>
      ) : null}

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
                {battleCards.length > 0 ? (
                  <div className="mb-2 flex flex-wrap gap-1.5">
                    {battleCards.map((card) => {
                      const active = selectedCards.includes(card.id);
                      return (
                        <button
                          key={card.id}
                          type="button"
                          aria-pressed={active}
                          onClick={() =>
                            setSelectedCards((current) =>
                              active ? current.filter((id) => id !== card.id) : [...current, card.id],
                            )
                          }
                          className={`rounded-lg border px-2 py-1 text-[11px] ${
                            active
                              ? 'border-gold-200/70 bg-gold-300/20 text-gold-100'
                              : 'border-white/10 bg-white/[0.03] text-mist-300'
                          }`}
                        >
                          {card.name} ×{card.owned}
                        </button>
                      );
                    })}
                  </div>
                ) : null}
                <div className="grid gap-2">
                  <SealButton
                    loading={busy === `battle:${selected.id}`}
                    disabled={busy !== null || !canAttackSelected}
                    onClick={() => void attack(selected)}
                  >
                    <Swords size={15} aria-hidden="true" />
                    {isMine
                      ? '己方城池'
                      : profile?.awaitingRevive
                        ? '待复苏（请使用复苏卡）'
                        : !isAtSelected && !isAdjacentToStation && stationCityId !== null
                          ? '需先行军至相邻城池'
                          : '宣战并结算'}
                  </SealButton>
                  <SealButton
                    variant="secondary"
                    loading={busy === `march:${selected.id}`}
                    disabled={busy !== null || !canMarchSelected}
                    onClick={() => void march(selected)}
                  >
                    <Route size={15} aria-hidden="true" />
                    {isAtSelected
                      ? `已驻扎 #${selected.id}`
                      : isMine
                        ? `调兵至己方 #${selected.id}`
                        : `行军至 #${selected.id}`}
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
                    {lastReport ? (
                      <button
                        type="button"
                        className="ml-2 text-gold-200 underline underline-offset-2"
                        onClick={() =>
                          openReportReplay(lastReport, {
                            won: lastBattle?.won ?? false,
                            title: `国战攻城 · ${lastBattle?.city.name ?? ''}`,
                            opponentName: `${lastBattle?.city.name ?? ''}守军`,
                            source: 'wp13',
                            chapterName: '军团与跨服竞技',
                            rewards: lastBattle?.rewards ?? [],
                          })
                        }
                      >
                        查看回放
                      </button>
                    ) : null}
                  </div>
                ) : null}
              </>
            ) : (
              <p className={WP13_SUBCARD}>暂无可选城池</p>
            )}
          </section>

          <section className={WP13_CARD}>
            <Wp13SectionTitle
              title="国战计略"
              detail={`背包 ${profile?.ownedCards.reduce((sum, card) => sum + card.count, 0) ?? 0}/60 · 强攻/舍身/援兵/破城/斩将在攻城时勾选携带`}
            />
            <div className="space-y-2">
              {state.cards.map((card) => {
                const owned = card.owned ?? 0;
                const craftable = card.resource > 0;
                const activeUsable = card.id === 6 || card.id === 7 || card.id === 8;
                return (
                  <div key={card.id} className={`${WP13_SUBCARD} text-[12px]`}>
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-mist-100">
                        <Sparkles size={12} className="mr-1 inline text-gold-200" aria-hidden="true" />
                        {card.name} · {card.desc}
                      </span>
                      <span className="shrink-0 text-[11px] text-mist-400">持有 {owned}</span>
                    </div>
                    <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                      {craftable ? (
                        <>
                          <span className="text-[11px] text-mist-400">
                            军资 {formatNumber(card.resource)}/张
                          </span>
                          <button
                            type="button"
                            className="rounded-md border border-gold-200/35 px-2 py-0.5 text-[11px] text-gold-100 disabled:opacity-40"
                            disabled={busy !== null || (profile?.resource ?? 0) < card.resource}
                            onClick={() => void craftCard(card.id, 1)}
                          >
                            打造 ×1
                          </button>
                          <button
                            type="button"
                            className="rounded-md border border-gold-200/35 px-2 py-0.5 text-[11px] text-gold-100 disabled:opacity-40"
                            disabled={busy !== null || (profile?.resource ?? 0) < card.resource * 5}
                            onClick={() => void craftCard(card.id, 5)}
                          >
                            打造 ×5
                          </button>
                        </>
                      ) : null}
                      {activeUsable && owned > 0 ? (
                        <button
                          type="button"
                          className="rounded-md border border-jade-300/40 px-2 py-0.5 text-[11px] text-jade-200 disabled:opacity-40"
                          disabled={busy !== null || (card.id === 6 && profile?.movingToCityId === null)}
                          onClick={() =>
                            void useCard(
                              card.id,
                              card.id === 8 ? selectedId : profile?.movingToCityId ?? null,
                            )
                          }
                        >
                          {card.id === 8 ? `侦察 #${selectedId}` : '使用'}
                        </button>
                      ) : null}
                    </div>
                  </div>
                );
              })}
            </div>
          </section>

          <section className={WP13_CARD}>
            <Wp13SectionTitle title="国战事件" detail={`${state.events.length} 个日程节点`} />
            <div className="space-y-1.5">
              {state.events.map((event) => (
                <div key={event.id} className={`${WP13_SUBCARD} flex items-center justify-between text-[12px]`}>
                  <span className="text-mist-100">
                    {event.name || `事件 ${event.eventId}`}
                    {event.openNow ? <span className="ml-1 text-jade-300">进行中</span> : null}
                  </span>
                  <span className="text-right text-[11px] text-gold-200">
                    第 {event.day} 天
                    {event.personalContribution ? (
                      <span className="block text-mist-400">
                        个人战功 {event.personalContribution} · 击杀 {event.personalKills ?? 0}
                      </span>
                    ) : null}
                  </span>
                </div>
              ))}
            </div>
          </section>
        </div>
      </div>
        </>
      )}
    </div>
  );
}
