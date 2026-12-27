import { useCallback, useEffect, useState } from 'react';
import { RefreshCw, Sparkles } from 'lucide-react';
import type {
  FriendLotteryChestOpenResponse,
  FriendLotteryDrawResponse,
  FriendLotteryStateResponse,
} from '@js/shared';
import { wp14bSocialEventsApi } from '../../../net/wp14b-social-events-api';
import { SealButton } from '../../kit';
import {
  ACTION_BUTTON,
  CHIP,
  formatRawRewards,
  pushRewardToast,
  refreshAfterPlayerState,
} from './social-shared';

export function LotterySection() {
  const [state, setState] = useState<FriendLotteryStateResponse | null>(null);
  const [draws, setDraws] = useState<FriendLotteryDrawResponse | null>(null);
  const [chest, setChest] = useState<FriendLotteryChestOpenResponse | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setState(await wp14bSocialEventsApi.friendLottery());
    } catch {
      // http layer already notifies
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const draw = async (count: 1 | 5 | 10) => {
    if (busy) return;
    setBusy(`draw:${count}`);
    try {
      const result = await wp14bSocialEventsApi.drawFriendLottery({ count });
      setDraws(result);
      setChest(null);
      refreshAfterPlayerState(result);
      pushRewardToast(`友情抽奖 ${count} 次完成，友情经验 +${result.friendExpGained}`);
      await load();
    } catch {
      // http layer already notifies
    } finally {
      setBusy(null);
    }
  };

  const openChest = async () => {
    if (busy) return;
    setBusy('chest');
    try {
      const result = await wp14bSocialEventsApi.openFriendChest();
      setChest(result);
      setDraws(null);
      refreshAfterPlayerState(result);
      pushRewardToast(`开启友情宝箱·奖池 Lv.${result.poolLevel}，获得 ${formatRawRewards(result.result.rawRewards)}`);
      await load();
    } catch {
      // http layer already notifies
    } finally {
      setBusy(null);
    }
  };

  const chestWeights =
    state?.chestTiers.find((entry) => entry.level === state.chestLevel)?.weights ?? [];
  const chestWeightTotal = chestWeights.reduce((sum, weight) => sum + weight, 0);

  return (
    <div className="flex h-full min-h-0 flex-col gap-3 overflow-y-auto p-3">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <div className="rounded-2xl border border-gold-300/20 bg-ink-950/40 p-3">
          <p className="text-[12px] text-mist-300">当前友情点</p>
          <p className="mt-1 font-display text-[28px] font-bold text-gold-100">
            {state?.friendship ?? 0}
            <span className="ml-1 text-[14px] text-mist-300">/ {state?.friendshipCap ?? 50}</span>
          </p>
        </div>
        <div className="rounded-2xl border border-gold-300/20 bg-ink-950/40 p-3">
          <p className="text-[12px] text-mist-300">友情奖池等级</p>
          <p className="mt-1 font-display text-[28px] font-bold text-gold-100">Lv.{state?.level ?? 1}</p>
          <p className="text-[12px] text-mist-400">
            经验 {state?.friendExp ?? 0} · 下一档 {state?.nextLevelExp ?? '已满级'}
          </p>
        </div>
        <div className="rounded-2xl border border-gold-300/20 bg-ink-950/40 p-3">
          <p className="text-[12px] text-mist-300">友情宝箱</p>
          <p className="mt-1 font-display text-[28px] font-bold text-gold-100">
            {state?.chestLevel ?? 1} 级
          </p>
          <p className="text-[12px] text-mist-400">
            当前需求 {state?.chestNeed ?? 10} · 下一档 {state?.nextChestNeed ?? '已满级'}
          </p>
          {chestWeightTotal > 0 && (
            <p className="mt-1 text-[12px] text-mist-400">
              开箱概率{' '}
              {chestWeights
                .map((weight, index) => `Lv.${index + 1} ${Math.round((weight / chestWeightTotal) * 100)}%`)
                .join(' · ')}
            </p>
          )}
        </div>
      </div>

      <div className="flex flex-wrap gap-2">
        <SealButton
          variant="secondary"
          loading={busy === 'draw:1'}
          disabled={busy !== null || (state?.drawsAvailable ?? 0) < 1}
          onClick={() => void draw(1)}
        >
          抽奖 1 次（{state?.drawCost ?? 10} 友情点）
        </SealButton>
        <SealButton
          variant="secondary"
          loading={busy === 'draw:5'}
          disabled={busy !== null || (state?.drawsAvailable ?? 0) < 5}
          onClick={() => void draw(5)}
        >
          五连抽（{(state?.drawCost ?? 10) * 5} 友情点）
        </SealButton>
        <SealButton
          loading={busy === 'chest'}
          disabled={busy !== null || (state?.friendship ?? 0) < (state?.chestNeed ?? 10)}
          onClick={() => void openChest()}
        >
          <Sparkles size={15} aria-hidden="true" />
          开启宝箱（{state?.chestNeed ?? 10} 友情点）
        </SealButton>
        <button type="button" className={ACTION_BUTTON} onClick={() => void load()}>
          <RefreshCw size={14} aria-hidden="true" />
          刷新
        </button>
      </div>

      {chest && (
        <section className="rounded-2xl border border-gold-300/15 bg-ink-950/35 p-3">
          <h3 className="text-[15px] font-semibold text-gold-100">本次开箱结果</h3>
          <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-2">
            <article className="flex items-center justify-between gap-2 rounded-xl bg-white/[0.05] px-3 py-2">
              <span className="text-[13px] text-mist-100">
                {formatRawRewards(chest.result.rawRewards)}
              </span>
              <span className="shrink-0 text-[12px] text-gold-200">
                宝箱 {chest.tierId} 级 · Lv.{chest.result.level} · 品质 {chest.result.quality}
              </span>
            </article>
          </div>
        </section>
      )}

      <section className="min-h-[150px] rounded-2xl border border-gold-300/15 bg-ink-950/35 p-3">
        <h3 className="text-[15px] font-semibold text-gold-100">本次抽奖结果</h3>
        <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-2">
          {(draws?.results ?? []).map((result, index) => (
            <article
              key={`${result.itemId}-${index}`}
              className="flex items-center justify-between gap-2 rounded-xl bg-white/[0.05] px-3 py-2"
            >
              <span className="text-[13px] text-mist-100">
                {formatRawRewards(result.rawRewards)}
              </span>
              <span className="shrink-0 text-[12px] text-gold-200">
                Lv.{result.level} · 品质 {result.quality}
              </span>
            </article>
          ))}
          {!draws && !chest && (
            <p className="text-[13px] text-mist-300">
              每日最多 10 次，消耗友情点必得奖池奖励；友情经验提升奖池等级；开启友情宝箱消耗当前档位友情点，按原版权重随机抽取 1–5 级奖池奖励。
            </p>
          )}
        </div>
      </section>

      {state && (
        <section className="rounded-2xl border border-gold-300/15 bg-ink-950/35 p-3">
          <h3 className="text-[15px] font-semibold text-gold-100">奖池等级里程</h3>
          <div className="mt-2 flex flex-wrap gap-1.5">
            {state.levels.map((entry) => (
              <span key={entry.level} className={CHIP}>
                Lv.{entry.level} · {entry.expRequired} 经验
              </span>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
