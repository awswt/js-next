import { useCallback, useEffect, useState } from 'react';
import { X } from 'lucide-react';
import type { HeroTreasureItem, HeroTreasureState } from '@js/shared';
import { SealButton } from '../../kit';
import { heroTreasureApi } from '../../../net/hero-treasure-api';
import { usePlayerStore } from '../../../stores/player-store';
import { makeRequestId } from '../wp15/Wp15Shared';
import { Wp13Error, Wp13Loading, WP13_SUBCARD } from './wp13-ui';

export interface HeroTreasurePanelProps {
  open?: boolean;
  onClose: () => void;
}

const STATE_TEXT: Record<HeroTreasureItem['state'], string> = {
  PURCHASED: '已兑换',
  LOCKED_CRAFT: '争霸未达标',
  LOCKED_SERVER_DAYS: '开服天数未达标',
  BUYABLE: '可兑换',
  NO_TOKEN: '英雄帖不足',
  SLOT_FULL: '宝石背包已满',
};

export function HeroTreasurePanel({ open = true, onClose }: HeroTreasurePanelProps) {
  const [state, setState] = useState<HeroTreasureState | null>(null);
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<number | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const load = useCallback(async (signal?: AbortSignal) => {
    setStatus('loading');
    setError(null);
    try {
      const next = await heroTreasureApi.state(signal);
      if (signal?.aborted) return;
      setState(next);
      setStatus('ready');
    } catch (err) {
      if (signal?.aborted) return;
      setError(err instanceof Error ? err.message : '珍宝阁数据加载失败');
      setStatus('error');
    }
  }, []);

  useEffect(() => {
    if (!open) return;
    const controller = new AbortController();
    void load(controller.signal);
    return () => controller.abort();
  }, [open, load]);

  if (!open) return null;

  const handleBuy = async (item: HeroTreasureItem) => {
    if (busyId !== null) return;
    setBusyId(item.id);
    setError(null);
    setNotice(null);
    try {
      const res = await heroTreasureApi.buy(item.id, makeRequestId('hero_treasure_buy'));
      setState(res.state);
      const label = res.rewards.map((r) => `${r.currencyLabel ?? item.rewardLabel}×${r.amount ?? 1}`).join('、');
      setNotice(`兑换成功：${label || item.rewardLabel}`);
      // 兑换扣减英雄帖并新增宝石实例：同步全局玩家快照，避免 HUD/背包残留旧值。
      await usePlayerStore.getState().fetchState({ silent: true });
    } catch (err) {
      setError(err instanceof Error ? err.message : '兑换失败，请稍后重试');
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div
      data-testid="hero-treasure-modal"
      role="dialog"
      aria-modal="true"
      aria-label="珍宝阁"
      className="fixed inset-0 z-[90] flex items-center justify-center bg-ink-950/78 p-3 backdrop-blur-sm sm:p-6"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="flex max-h-[88vh] w-full max-w-3xl flex-col overflow-hidden rounded-xl border border-gold-300/35 bg-ink-900/95 shadow-2xl">
        <div className="flex items-center justify-between border-b border-white/10 px-4 py-3">
          <div>
            <h3 className="text-[16px] font-bold text-gold-100">珍宝阁</h3>
            <p className="text-[12px] text-mist-400">使用英雄帖兑换珍稀宝石，每件珍宝终身限购一次</p>
          </div>
          <button
            type="button"
            aria-label="关闭珍宝阁"
            onClick={onClose}
            className="flex h-9 w-9 items-center justify-center rounded-md border border-white/10 text-mist-200 hover:border-gold-300/50 hover:text-gold-100"
          >
            <X size={16} aria-hidden="true" />
          </button>
        </div>

        {state ? (
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 border-b border-white/10 px-4 py-2 text-[12px] text-mist-200" data-testid="hero-treasure-summary">
            <span>英雄帖：<strong className="text-gold-100" data-testid="hero-treasure-token-count">{state.heroToken}</strong></span>
            <span>宝石背包：<span data-testid="hero-treasure-slot-count">{state.gemSlot.used} / {state.gemSlot.max}</span></span>
            <span>争霸等级：<span>{state.craftMatch}</span></span>
            <span>开服天数：<span>{state.serverOpenDays}</span></span>
          </div>
        ) : null}

        {notice ? <div className="px-4 pt-2 text-[12px] text-emerald-200" data-testid="hero-treasure-notice">{notice}</div> : null}
        {error ? (
          <div className="px-4 pt-2">
            {status === 'ready' ? <p className="text-[13px] text-cinnabar-400">{error}</p> : null}
          </div>
        ) : null}

        <div className="thin-scroll flex-1 overflow-y-auto p-4">
          {status === 'loading' && !state ? <Wp13Loading label="正在打开珍宝阁…" /> : null}
          {status === 'error' && !state ? (
            <Wp13Error message={error ?? undefined} onRetry={() => void load()} />
          ) : null}
          {state ? (
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2" data-testid="hero-treasure-grid">
              {state.items.map((item) => {
                const buyable = item.state === 'BUYABLE' && item.affordable && item.slotAvailable && !item.purchased;
                const canAttempt = buyable || (item.unlocked && !item.purchased);
                return (
                  <div
                    key={item.id}
                    className={`${WP13_SUBCARD} flex flex-col gap-2`}
                    data-testid={`hero-treasure-item-${item.id}`}
                    data-state={item.state}
                  >
                    <div className="flex items-center justify-between text-[12px]">
                      <span className="font-semibold text-gold-100">
                        #{item.id} · {item.rewardLabel}
                      </span>
                      <span className="text-[11px] text-gold-200">品质 {item.quality}</span>
                    </div>
                    <div className="text-[11px] text-mist-400">
                      消耗 {item.cost} 英雄帖 · 需争霸 {item.openTime} · 状态：{STATE_TEXT[item.state]}
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] text-mist-300">
                        {item.purchased ? '终身已购' : `宝石类型 ${item.gemType}`}
                      </span>
                      <SealButton
                        variant={buyable ? 'primary' : 'secondary'}
                        className="min-h-[36px] min-w-[72px] px-3 py-1 text-[12px]"
                        loading={busyId === item.id}
                        disabled={item.purchased || !canAttempt || busyId !== null}
                        onClick={() => void handleBuy(item)}
                      >
                        {item.purchased ? '已兑换' : '兑换'}
                      </SealButton>
                    </div>
                  </div>
                );
              })}
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
}

export default HeroTreasurePanel;
