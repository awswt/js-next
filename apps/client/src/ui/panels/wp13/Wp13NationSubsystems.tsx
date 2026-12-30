import { useEffect, useState } from 'react';
import { Crown, Ghost, Sparkles } from 'lucide-react';
import type {
  Wp13NationFameStateResponse,
  Wp13NationPhantomStateResponse,
} from '@js/shared';
import { formatNumber, formatRewards } from '../../../lib/format';
import { wp13Api } from '../../../net/wp13-api';
import { usePlayerStore } from '../../../stores/player-store';
import { useUiStore } from '../../../stores/ui-store';
import { SealButton } from '../../kit';
import { Wp13Error, Wp13Loading, Wp13SectionTitle, Wp13Stat, WP13_CARD, WP13_SUBCARD } from './wp13-ui';

/** 国家荣耀抽卡（FameHallUI）：开启宝箱消耗战功，9 选 1 抽卡，弃牌按 nation_fame_remove_cost 扣金币。 */
export function Wp13NationFamePanel({
  initialState,
}: {
  initialState?: Wp13NationFameStateResponse;
}) {
  const [state, setState] = useState<Wp13NationFameStateResponse | null>(initialState ?? null);
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>(
    initialState ? 'ready' : 'loading',
  );
  const [busy, setBusy] = useState<string | null>(null);
  const [removed, setRemoved] = useState<number[]>([]);
  const [targetSlot, setTargetSlot] = useState<number>(-1);
  const [lastDraw, setLastDraw] = useState<string | null>(null);

  const load = async () => {
    try {
      const next = await wp13Api.nationFameState();
      setState(next);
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

  const start = (chestId: number) =>
    run(`start:${chestId}`, async () => {
      const response = await wp13Api.nationFameStart(chestId);
      usePlayerStore.getState().applySnapshot(response.playerState);
      setRemoved([]);
      setTargetSlot(-1);
      setLastDraw(null);
      useUiStore.getState().pushToast({
        tone: 'reward',
        title: `开启国家荣耀宝箱 #${chestId}`,
        message: `消耗战功 ${formatNumber(response.cost)}，已抽取 ${response.items.length} 张候选卡`,
      });
      await load();
    });

  const draw = () =>
    run('draw', async () => {
      const response = await wp13Api.nationFameDraw(removed, targetSlot);
      usePlayerStore.getState().applySnapshot(response.playerState);
      const rewardText = response.reward ? formatRewards([response.reward]) : '已入账';
      const fragmentText = response.fragment
        ? `碎片 ${response.fragment.fragmentNum}/${response.fragment.fragmentMax}`
        : '';
      setLastDraw(`槽位 #${response.slot}：${rewardText}${fragmentText ? ` · ${fragmentText}` : ''}`);
      useUiStore.getState().pushToast({
        tone: 'reward',
        title: `国家荣耀抽卡 · 槽位 #${response.slot}`,
        message: `弃牌 ${removed.length} 张，金币 -${formatNumber(response.goldCost)} · ${rewardText}`,
      });
      setRemoved([]);
      setTargetSlot(-1);
      await load();
    });

  if (status === 'loading' && !state) return <Wp13Loading label="正在读取国家荣耀…" />;
  if (status === 'error' && !state) return <Wp13Error message="国家荣耀加载失败" onRetry={() => void load()} />;
  if (!state) return null;

  const removeCost = state.removeCosts.find((entry) => entry.count === removed.length)?.cost ?? 0;
  const session = state.session;
  const allRemoved = session ? removed.length === session.cards.length && session.cards.length > 0 : false;
  const canDraw = targetSlot >= 1 || allRemoved;

  return (
    <div className="space-y-3" data-testid="wp13-nation-fame-panel">
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        <Wp13Stat label="军衔声望" value={formatNumber(state.reputation)} />
        <Wp13Stat label="我的战功" value={formatNumber(state.contribution)} />
        <Wp13Stat label="金币" value={formatNumber(state.gold)} />
        <Wp13Stat label="荣耀赛季" value={state.seasonKey} />
      </div>

      <section className={WP13_CARD}>
        <Wp13SectionTitle
          title="国家荣耀 · 荣耀宝箱"
          detail="开启宝箱消耗战功；军衔声望达到要求后解锁更高宝箱"
        />
        <div className="grid gap-2 sm:grid-cols-2">
          {state.chests.map((chest) => {
            const active = session?.chestId === chest.id;
            const canStart =
              chest.isOpen && chest.unlocked && state.contribution >= chest.cost && !session;
            return (
              <div
                key={chest.id}
                className={`${WP13_SUBCARD} text-[12px] ${active ? 'border-gold-200/60' : ''}`}
                data-testid={`wp13-fame-chest-${chest.id}`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-mist-100">
                    <Crown size={12} className="mr-1 inline text-gold-200" aria-hidden="true" />
                    荣耀宝箱 #{chest.id}
                  </span>
                  <span className="text-[11px] text-gold-200">战功 {formatNumber(chest.cost)}</span>
                </div>
                <div className="mt-1 text-[11px] text-mist-400">
                  解锁军衔声望 {formatNumber(chest.requireRank)} · 可见奖励 {chest.items.length} 项
                  {chest.isOpen ? '' : ' · 未开放'}
                </div>
                <div className="mt-1.5">
                  <SealButton
                    variant="secondary"
                    loading={busy === `start:${chest.id}`}
                    disabled={busy !== null || !canStart}
                    onClick={() => void start(chest.id)}
                  >
                    {!chest.isOpen
                      ? '尚未开放'
                      : !chest.unlocked
                        ? `需要军衔声望 ${formatNumber(chest.requireRank)}`
                        : session
                          ? '已有进行中的抽卡'
                          : `开启宝箱（战功 ${formatNumber(chest.cost)}）`}
                  </SealButton>
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {session ? (
        <section className={WP13_CARD}>
          <Wp13SectionTitle
            title={`候选卡池 · 宝箱 #${session.chestId}`}
            detail={`点选卡片作为目标槽位；弃牌 ${removed.length} 张需金币 ${formatNumber(removeCost)}`}
          />
          <div className="grid grid-cols-3 gap-2 sm:grid-cols-3">
            {session.cards.map((card) => {
              const isRemoved = removed.includes(card.slot);
              const isTarget = targetSlot === card.slot;
              return (
                <div
                  key={card.slot}
                  className={`rounded-xl border p-2 text-[11px] ${
                    isTarget
                      ? 'border-gold-200/75 bg-gold-300/14'
                      : isRemoved
                        ? 'border-rose-300/40 bg-rose-400/8 opacity-60'
                        : 'border-white/10 bg-white/[0.025]'
                  }`}
                  data-testid={`wp13-fame-slot-${card.slot}`}
                >
                  <button
                    type="button"
                    className="block w-full text-left"
                    disabled={isRemoved}
                    onClick={() => setTargetSlot(isTarget ? -1 : card.slot)}
                  >
                    <div className="font-semibold text-mist-100">
                      <Sparkles size={11} className="mr-1 inline text-gold-200" aria-hidden="true" />
                      槽位 #{card.slot} · 品质 {card.quality}
                    </div>
                    <div className="mt-0.5 text-mist-300">
                      {card.isWhole ? '整卡' : `碎片 ×${card.fragment}`} · 道具 #{card.itemId}
                    </div>
                  </button>
                  <button
                    type="button"
                    className="mt-1 rounded-md border border-rose-300/40 px-1.5 py-0.5 text-[10px] text-rose-200 disabled:opacity-40"
                    disabled={busy !== null || isTarget}
                    onClick={() =>
                      setRemoved((current) =>
                        current.includes(card.slot)
                          ? current.filter((slot) => slot !== card.slot)
                          : [...current, card.slot],
                      )
                    }
                  >
                    {isRemoved ? '取消弃牌' : '弃牌'}
                  </button>
                </div>
              );
            })}
          </div>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <SealButton loading={busy === 'draw'} disabled={busy !== null || !canDraw} onClick={() => void draw()}>
              {targetSlot >= 1
                ? `抽取槽位 #${targetSlot}（金币 ${formatNumber(removeCost)}）`
                : allRemoved
                  ? `全部弃牌重抽（金币 ${formatNumber(removeCost)}）`
                  : '请选择要抽取的槽位'}
            </SealButton>
            <span className="text-[11px] text-mist-400">
              弃牌费用表：{state.removeCosts.map((entry) => `${entry.count} 张=${entry.cost}`).join(' / ')}
            </span>
          </div>
          {lastDraw ? <div className="mt-2 text-[12px] text-gold-200">{lastDraw}</div> : null}
        </section>
      ) : null}

      <section className={WP13_CARD}>
        <Wp13SectionTitle title="荣耀收藏" detail={`已积累 ${state.fragments.length} 项碎片/整卡`} />
        <div className="space-y-1.5">
          {state.fragments.length === 0 ? (
            <p className={WP13_SUBCARD}>尚未获得国家荣耀碎片或整卡</p>
          ) : (
            state.fragments.map((fragment) => (
              <div
                key={fragment.itemId}
                className={`${WP13_SUBCARD} flex items-center justify-between text-[12px]`}
              >
                <span className="text-mist-100">道具 #{fragment.itemId}</span>
                <span className="text-gold-200">
                  {fragment.finished
                    ? '已获得整卡'
                    : `碎片 ${fragment.fragmentNum}/${fragment.fragmentMax}`}
                </span>
              </div>
            ))
          )}
        </div>
      </section>
    </div>
  );
}

/** 幻影部队（NationPhantomCallUI）：消耗金币召唤幻影，每城最多 3 个，10 分钟冷却。 */
export function Wp13NationPhantomPanel({
  initialState,
}: {
  initialState?: Wp13NationPhantomStateResponse;
}) {
  const [state, setState] = useState<Wp13NationPhantomStateResponse | null>(initialState ?? null);
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>(
    initialState ? 'ready' : 'loading',
  );
  const [busy, setBusy] = useState<string | null>(null);

  const load = async () => {
    try {
      const next = await wp13Api.nationPhantomState();
      setState(next);
      setStatus('ready');
    } catch {
      setStatus('error');
    }
  };

  useEffect(() => {
    if (!initialState) void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const summon = (cityId: number) => {
    if (busy) return;
    setBusy(`summon:${cityId}`);
    void (async () => {
      try {
        const response = await wp13Api.nationPhantomSummon(cityId);
        usePlayerStore.getState().applySnapshot(response.playerState);
        useUiStore.getState().pushToast({
          tone: 'success',
          title: `已向城池 #${cityId} 召唤幻影部队`,
          message: `消耗金币 ${formatNumber(response.cost)} · 累计召唤 ${response.phantomTimes} 次`,
        });
        await load();
      } catch {
        // HTTP 层提示
      } finally {
        setBusy(null);
      }
    })();
  };

  if (status === 'loading' && !state) return <Wp13Loading label="正在读取幻影部队…" />;
  if (status === 'error' && !state) return <Wp13Error message="幻影部队加载失败" onRetry={() => void load()} />;
  if (!state) return null;

  const cooldownSeconds = Math.ceil(state.cooldownRemainingMs / 1000);
  const onCooldown = state.cooldownRemainingMs > 0;

  return (
    <div className="space-y-3" data-testid="wp13-nation-phantom-panel">
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        <Wp13Stat label="本次召唤价格" value={formatNumber(state.cost)} hint="金币" />
        <Wp13Stat label="累计召唤次数" value={formatNumber(state.phantomTimes)} />
        <Wp13Stat
          label="冷却状态"
          value={onCooldown ? `${cooldownSeconds} 秒` : '可召唤'}
        />
        <Wp13Stat label="金币" value={formatNumber(state.gold)} />
      </div>

      <section className={WP13_CARD}>
        <Wp13SectionTitle
          title="幻影部队 · 国战城池"
          detail={`每城最多 ${state.maxPerCity} 个己方幻影 · 召唤后冷却 10 分钟`}
        />
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
          {state.cities.map((city) => {
            const full = city.myCount >= city.maxCount;
            const unaffordable = state.gold < state.cost;
            const disabled = busy !== null || onCooldown || full || unaffordable;
            return (
              <div
                key={city.cityId}
                className={`${WP13_SUBCARD} text-[12px]`}
                data-testid={`wp13-phantom-city-${city.cityId}`}
              >
                <div className="flex items-center justify-between gap-1">
                  <span className="font-semibold text-mist-100">
                    <Ghost size={12} className="mr-1 inline text-jade-200" aria-hidden="true" />
                    城池 #{city.cityId}
                  </span>
                  <span className="text-[11px] text-mist-400">
                    幻影 {city.myCount}/{city.maxCount}
                  </span>
                </div>
                <button
                  type="button"
                  className="mt-1.5 w-full rounded-md border border-jade-300/40 px-2 py-1 text-[11px] text-jade-200 disabled:opacity-40"
                  disabled={disabled}
                  onClick={() => summon(city.cityId)}
                >
                  {full
                    ? '本城幻影已达上限'
                    : onCooldown
                      ? `冷却中 ${cooldownSeconds} 秒`
                      : unaffordable
                        ? `金币不足（需 ${formatNumber(state.cost)}）`
                        : busy === `summon:${city.cityId}`
                          ? '召唤中…'
                          : `召唤幻影（金币 ${formatNumber(state.cost)}）`}
                </button>
              </div>
            );
          })}
        </div>
      </section>

      <section className={WP13_CARD}>
        <Wp13SectionTitle title="我的幻影部队" detail={`共 ${state.phantoms.length} 个`} />
        <div className="space-y-1.5">
          {state.phantoms.length === 0 ? (
            <p className={WP13_SUBCARD}>尚未召唤幻影部队</p>
          ) : (
            state.phantoms.map((phantom) => (
              <div
                key={phantom.id}
                className={`${WP13_SUBCARD} flex items-center justify-between text-[12px]`}
              >
                <span className="text-mist-100">城池 #{phantom.cityId}</span>
                <span className="text-[11px] text-gold-200">
                  第 {phantom.phantomTimesBefore + 1} 次召唤 · {phantom.status}
                </span>
              </div>
            ))
          )}
        </div>
      </section>
    </div>
  );
}
