import { useCallback, useEffect, useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Sparkles, Star } from 'lucide-react';
import type { CatalogResponse, RecruitResult, Reward } from '@js/shared';
import { usePlayerStore } from '../../stores/player-store';
import { useUiStore } from '../../stores/ui-store';
import { phase5Api } from '../../net/phase5-api';
import { formatNumber, formatRewards } from '../../lib/format';
import { getHeroPortraitUrlForTier, getHeroAvatarUrl } from '../../assets/hero-visuals';
import { P5Button, P5Chip, P5Loading, P5Shell, qualityLabel, qualityTone } from '../phase5/kit';

interface RecruitPool {
  id: string;
  name: string;
  description: string;
  currency: string;
  singleCost: number;
  tenCost: number;
  tenGuaranteeQuality?: string;
  pity?: { every: number; minQuality: string };
}

const CURRENCY_LABEL: Record<string, string> = {
  COPPER: '铜钱',
  GOLD: '元宝',
  SPIRIT: '灵晶',
  STAMINA: '体力',
  FRIENDSHIP: '友情点',
};

const SHOWCASE_IDS = ['hero_main', 'hero_zhaoyun', 'hero_guanyu', 'hero_diaochan', 'hero_lvbu', 'hero_zhugeliang'];

export function RecruitHallPanel() {
  const onClose = useUiStore.getState().closeModal;
  const [catalog, setCatalog] = useState<CatalogResponse | null>(null);
  const [poolId, setPoolId] = useState<string>('');
  const [busy, setBusy] = useState<1 | 10 | null>(null);
  const [results, setResults] = useState<RecruitResult[] | null>(null);
  const [lastCost, setLastCost] = useState<Reward[]>([]);
  const [pity, setPity] = useState<number | null>(null);
  const [showcaseIndex, setShowcaseIndex] = useState(0);

  useEffect(() => {
    let cancelled = false;
    void phase5Api
      .catalog()
      .then((data) => {
        if (cancelled) return;
        setCatalog(data);
        const pools = (data.gameConfig as unknown as { recruit?: { pools?: RecruitPool[] } }).recruit?.pools ?? [];
        if (pools.length > 0 && !poolId) setPoolId(pools[0]!.id);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [poolId]);

  useEffect(() => {
    const timer = window.setInterval(() => {
      setShowcaseIndex((index) => (index + 1) % SHOWCASE_IDS.length);
    }, 4200);
    return () => window.clearInterval(timer);
  }, []);

  const pools = useMemo(
    () => (catalog?.gameConfig as unknown as { recruit?: { pools?: RecruitPool[] } } | undefined)?.recruit?.pools ?? [],
    [catalog],
  );
  const pool = pools.find((item) => item.id === poolId) ?? pools[0];

  const doRecruit = useCallback(
    async (count: 1 | 10) => {
      if (!pool || busy) return;
      setBusy(count);
      try {
        const response = await phase5Api.recruit(pool.id, count);
        usePlayerStore.getState().applySnapshot(response.playerState);
        setResults(response.results);
        setLastCost(response.cost);
        setPity(response.pityCounter);
        const newCount = response.results.filter((item) => item.isNew).length;
        useUiStore.getState().pushToast({
          tone: 'reward',
          title: count === 10 ? '十连招贤 · 星落聚贤馆' : '招贤得将',
          message: `新得武将 ${newCount} 位 · 保底进度 ${response.pityCounter}/${pool.pity?.every ?? 10}`,
        });
      } catch {
        // http 层统一提示
      } finally {
        setBusy(null);
      }
    },
    [busy, pool],
  );

  const showcaseId = SHOWCASE_IDS[showcaseIndex] ?? 'hero_main';

  return (
    <P5Shell
      title="聚贤馆"
      subtitle="星夜立绘招贤 · 十连必得紫将及以上 · 保底必出金将"
      onClose={onClose}
      headerRight={
        <div className="flex items-center gap-1.5">
          {pools.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                setPoolId(item.id);
                setResults(null);
              }}
              className={`rounded-full border px-3 py-1 text-xs font-semibold transition ${
                pool?.id === item.id
                  ? 'border-gold-300/70 bg-gold-300/20 text-gold-100'
                  : 'border-white/15 bg-white/5 text-mist-300 hover:text-mist-100'
              }`}
            >
              {item.name}
            </button>
          ))}
        </div>
      }
    >
      {!catalog ? (
        <P5Loading label="正在推开聚贤馆大门…" />
      ) : (
        <div className="mx-auto flex h-full max-w-6xl flex-col gap-3 lg:flex-row">
          {/* 立绘舞台 */}
          <div className="relative min-h-[300px] flex-1 overflow-hidden rounded-3xl border border-gold-300/25 bg-[radial-gradient(circle_at_50%_20%,rgba(92,110,220,0.55),rgba(14,20,44,0.96)_70%)]">
            <AnimatePresence mode="wait">
              {(() => {
                const showcaseUrl =
                  showcaseId === 'hero_main'
                    ? getHeroAvatarUrl(showcaseId)
                    : getHeroPortraitUrlForTier(showcaseId, showcaseIndex % 2 === 0 ? 2 : 1);
                if (!showcaseUrl) return null;
                return (
                  <motion.img
                    key={showcaseId}
                    src={showcaseUrl}
                    onError={(event) => {
                      const img = event.currentTarget;
                      img.onerror = null;
                      const fallback = getHeroAvatarUrl(showcaseId);
                      if (fallback) {
                        img.src = fallback;
                      } else {
                        img.style.display = 'none';
                      }
                    }}
                    alt="聚贤馆武将立绘"
                    initial={{ opacity: 0, scale: 1.04 }}
                    animate={{ opacity: 1, scale: 1 }}
                    exit={{ opacity: 0, scale: 0.98 }}
                    transition={{ duration: 0.5 }}
                    className="absolute inset-0 h-full w-full object-contain object-bottom drop-shadow-[0_18px_40px_rgba(10,14,40,0.7)]"
                  />
                );
              })()}
            </AnimatePresence>
            <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-ink-900 via-transparent to-transparent" />
            <div className="absolute left-4 top-4 max-w-[70%] space-y-1.5">
              <div className="gold-text font-display text-xl font-bold tracking-widest sm:text-3xl">{pool?.name ?? '聚贤馆'}</div>
              <p className="text-xs leading-relaxed text-mist-100/85 sm:text-sm">{pool?.description}</p>
              <div className="flex flex-wrap gap-1.5">
                <P5Chip>十连必得 {qualityLabel(pool?.tenGuaranteeQuality ?? 'PURPLE')} 将</P5Chip>
                {pool?.pity ? <P5Chip>每 {pool.pity.every} 抽必得 {qualityLabel(pool.pity.minQuality)} 将</P5Chip> : null}
                {pity !== null ? <P5Chip tone="ok">当前保底进度 {pity}</P5Chip> : null}
              </div>
            </div>
            <div className="pointer-events-none absolute bottom-4 left-4 flex items-center gap-1 text-[11px] text-gold-200/80">
              <Sparkles size={13} aria-hidden="true" /> 立绘轮播中 · 稀有武将自带进阶华服
            </div>
          </div>

          {/* 操作区 */}
          <div className="flex w-full shrink-0 flex-col gap-3 lg:w-72">
            <div className="rounded-2xl border border-gold-300/20 bg-ink-900/70 p-4">
              <div className="text-xs text-mist-300">单次结缘</div>
              <div className="mt-1 flex items-baseline gap-2">
                <span className="text-2xl font-bold text-gold-100">{formatNumber(pool?.singleCost ?? 0)}</span>
                <span className="text-xs text-mist-300">{CURRENCY_LABEL[pool?.currency ?? ''] ?? pool?.currency}</span>
              </div>
              <P5Button tone="normal" className="mt-2 w-full" busy={busy === 1} disabled={busy !== null || !pool} onClick={() => void doRecruit(1)}>
                单抽 · 招贤一次
              </P5Button>
              <div className="mt-4 text-xs text-mist-300">十连招贤（省 {formatNumber((pool?.singleCost ?? 0) * 10 - (pool?.tenCost ?? 0))}）</div>
              <div className="mt-1 flex items-baseline gap-2">
                <span className="text-2xl font-bold text-gold-100">{formatNumber(pool?.tenCost ?? 0)}</span>
                <span className="text-xs text-mist-300">{CURRENCY_LABEL[pool?.currency ?? ''] ?? pool?.currency}</span>
              </div>
              <P5Button tone="gold" className="mt-2 w-full py-2.5 text-sm" busy={busy === 10} disabled={busy !== null || !pool} onClick={() => void doRecruit(10)}>
                <Star size={15} aria-hidden="true" /> 十连招贤 · 必得紫将
              </P5Button>
              {lastCost.length > 0 ? (
                <p className="mt-2 text-center text-[11px] text-mist-300">上次消耗：{formatRewards(lastCost)}</p>
              ) : null}
            </div>

            {results ? (
              <div className="rounded-2xl border border-gold-300/20 bg-ink-900/70 p-3">
                <div className="mb-2 flex items-center justify-between text-xs text-mist-300">
                  <span>招募结果</span>
                  <button type="button" className="text-gold-200 hover:underline" onClick={() => setResults(null)}>
                    收起
                  </button>
                </div>
                <div className={`grid gap-2 ${results.length > 1 ? 'grid-cols-5' : 'grid-cols-2'}`}>
                  {results.map((item, index) => (
                    <motion.div
                      key={`${item.templateId}-${index}`}
                      initial={{ opacity: 0, y: 10, scale: 0.9 }}
                      animate={{ opacity: 1, y: 0, scale: 1 }}
                      transition={{ delay: index * 0.05 }}
                      className={`relative overflow-hidden rounded-xl border p-1.5 text-center ${qualityTone(item.quality)}`}
                      data-testid="recruit-result"
                    >
                      <div className="mx-auto flex h-14 w-14 items-center justify-center overflow-hidden rounded-lg bg-ink-900/60">
                        {(() => {
                          const resultPortrait = getHeroPortraitUrlForTier(item.templateId, 1);
                          return resultPortrait ? (
                            <img
                              src={resultPortrait}
                              onError={(event) => {
                                const img = event.currentTarget;
                                img.onerror = null;
                                const fallback = getHeroAvatarUrl(item.templateId);
                                if (fallback) {
                                  img.src = fallback;
                                } else {
                                  img.style.display = 'none';
                                }
                              }}
                              alt={item.name}
                              className="h-full w-full object-cover object-top"
                            />
                          ) : (
                            <div className="flex h-full w-full flex-col items-center justify-center text-center">
                              <span className="font-display text-lg font-black text-gold-200">
                                {item.name.slice(0, 1)}
                              </span>
                              <span className="text-[8px] text-mist-300">排产中</span>
                            </div>
                          );
                        })()}
                      </div>
                      <div className="mt-1 truncate text-[11px] font-bold">{item.name}</div>
                      <div className="text-[10px] opacity-80">
                        {qualityLabel(item.quality)} · {item.isNew ? '新将' : `碎片+${item.fragments}`}
                      </div>
                    </motion.div>
                  ))}
                </div>
              </div>
            ) : (
              <div className="rounded-2xl border border-dashed border-white/15 p-4 text-center text-xs leading-relaxed text-mist-300">
                消耗铜钱或元宝结缘天下英才；重复武将自动转化为将魂碎片，可用于升星突破。所有扣费与概率结算均由服务端权威执行。
              </div>
            )}
          </div>
        </div>
      )}
    </P5Shell>
  );
}
