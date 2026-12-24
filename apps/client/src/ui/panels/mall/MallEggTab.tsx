import { useState } from 'react';
import { Hammer, Sparkles, Trophy } from 'lucide-react';
import type { MallEggDrawResultItem, MallEggStateResponse } from '@js/shared';
import { formatNumber } from '../../../lib/format';
import { MALL_CARD, MALL_GHOST_BTN, MALL_PRIMARY_BTN, formatRewardList } from './mall-shared';

interface MallEggTabProps {
  state: MallEggStateResponse | null;
  gold: number;
  busyKey: string | null;
  onDraw: (count: 1 | 10) => Promise<MallEggDrawResultItem[] | null>;
}

const RARITY_STYLE: Record<string, { label: string; cls: string }> = {
  common: { label: '普通', cls: 'border-[rgba(180,180,180,0.3)] text-[#d4cfc3]' },
  rare: { label: '稀有', cls: 'border-[rgba(96,175,245,0.5)] text-[#9cd0ff]' },
  epic: { label: '史诗', cls: 'border-[rgba(195,128,242,0.55)] text-[#e2b8ff]' },
  legend: { label: '大奖', cls: 'border-[rgba(242,203,95,0.8)] text-[#ffe394]' },
};

export function MallEggTab({ state, gold, busyKey, onDraw }: MallEggTabProps) {
  const [lastResults, setLastResults] = useState<MallEggDrawResultItem[] | null>(null);

  if (!state) {
    return (
      <div className={`${MALL_CARD} py-8 text-center text-[12px] text-[#b9b2a1]`}>
        砸金蛋数据载入中…
      </div>
    );
  }

  const pityPct = Math.min(100, Math.round((state.pityCounter / Math.max(1, state.pityLimit)) * 100));
  const canSingle = state.enabled && gold >= state.singleCostGold && busyKey === null;
  const canTen = state.enabled && gold >= state.tenCostGold && busyKey === null;

  const triggerDraw = async (count: 1 | 10) => {
    const res = await onDraw(count);
    if (res) setLastResults(res);
  };

  return (
    <div className="flex min-w-0 flex-col gap-2.5">
      {/* 顶部保底与操作区 */}
      <div className={`${MALL_CARD} flex flex-wrap items-center justify-between gap-2.5 p-3`}>
        <div className="min-w-[160px] flex-1">
          <div className="flex items-center gap-1.5 text-[13px] font-bold text-[#f7e9c4]">
            <Sparkles size={15} className="text-[#f2d58f]" aria-hidden="true" />
            鎏金砸蛋 · 幸运保底
          </div>
          <div className="mt-1 flex items-center gap-2">
            <div className="h-2 flex-1 overflow-hidden rounded-full bg-[rgba(8,14,24,0.85)]">
              <div
                className="h-full rounded-full bg-[linear-gradient(90deg,#d9a441,#fae6b0)]"
                style={{ width: `${pityPct}%` }}
              />
            </div>
            <span className="tabular text-[11px] font-semibold text-[#fae0a2]">
              保底 {state.pityCounter}/{state.pityLimit}
            </span>
          </div>
          <div className="tabular mt-0.5 text-[10px] text-[#a7a08f]">
            累计开启 {formatNumber(state.totalDraws)} 次 · 当前金币 {formatNumber(gold)}
          </div>
        </div>

        <div className="flex shrink-0 gap-2">
          <button
            type="button"
            disabled={!canSingle}
            onClick={() => void triggerDraw(1)}
            className={MALL_GHOST_BTN}
          >
            <Hammer size={13} aria-hidden="true" />
            {busyKey === 'egg:1' ? '开启中…' : `单抽 ${state.singleCostGold}`}
          </button>
          <button
            type="button"
            disabled={!canTen}
            onClick={() => void triggerDraw(10)}
            className={MALL_PRIMARY_BTN}
          >
            <Hammer size={13} aria-hidden="true" />
            {busyKey === 'egg:10' ? '开启中…' : `十连 ${state.tenCostGold}`}
          </button>
        </div>
      </div>

      {/* 奖池预览 */}
      <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-3">
        {state.pool.map((item) => {
          const rs = RARITY_STYLE[item.rarity] ?? RARITY_STYLE.common!;
          return (
            <div
              key={item.id}
              className={`rounded-md border bg-[rgba(14,22,38,0.72)] px-2.5 py-1.5 ${rs.cls}`}
            >
              <div className="flex items-center justify-between gap-1">
                <span className="truncate text-[12px] font-bold">{item.label}</span>
                <span className="shrink-0 text-[10px] opacity-85">{rs.label}</span>
              </div>
              <div className="mt-0.5 truncate text-[10px] text-[#c7bfa8]">
                {formatRewardList(item.rewards)}
              </div>
            </div>
          );
        })}
      </div>

      {/* 全服大奖播报 */}
      {state.globalGrandLogs.length > 0 ? (
        <div className={`${MALL_CARD} px-3 py-2`}>
          <div className="mb-1 flex items-center gap-1 text-[11px] font-bold text-[#f7d887]">
            <Trophy size={13} aria-hidden="true" />
            近期全服大奖
          </div>
          <div className="flex flex-wrap gap-x-3 gap-y-1 text-[11px] text-[#e0d4b8]">
            {state.globalGrandLogs.slice(0, 5).map((g) => (
              <span key={g.id}>
                {g.playerName} 获得 <span className="text-[#ffe394]">{g.label}</span>
              </span>
            ))}
          </div>
        </div>
      ) : null}

      {/* 本次结果弹层 */}
      {lastResults ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="砸金蛋结果"
          className="fixed inset-0 z-50 flex items-center justify-center bg-[rgba(6,10,18,0.75)] p-3"
          onClick={() => setLastResults(null)}
        >
          <div
            className="w-full max-w-[440px] rounded-xl border border-[rgba(242,213,143,0.45)] bg-[#142034] p-4 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <h3 className="text-[14px] font-bold text-[#fae7b5]">本次砸蛋收获（{lastResults.length} 枚）</h3>
            <div className="mt-2.5 grid max-h-[200px] grid-cols-2 gap-1.5 overflow-y-auto">
              {lastResults.map((item, idx) => {
                const rs = RARITY_STYLE[item.rarity] ?? RARITY_STYLE.common!;
                return (
                  <div
                    key={`${item.poolItemId}-${idx}`}
                    className={`rounded border bg-[rgba(10,16,28,0.72)] p-2 text-[11px] ${rs.cls}`}
                  >
                    <div className="flex items-center justify-between gap-1 font-bold">
                      <span className="truncate">{item.label}</span>
                      {item.pityTriggered ? (
                        <span className="rounded bg-[rgba(242,203,95,0.25)] px-1 text-[9px] text-[#ffe394]">
                          保底
                        </span>
                      ) : null}
                    </div>
                    <div className="mt-0.5 truncate text-[10px] text-[#d5cbb3]">
                      {formatRewardList(item.rewards)}
                    </div>
                  </div>
                );
              })}
            </div>
            <div className="mt-3 flex justify-end">
              <button
                type="button"
                className={MALL_PRIMARY_BTN}
                onClick={() => setLastResults(null)}
              >
                收下奖励
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
