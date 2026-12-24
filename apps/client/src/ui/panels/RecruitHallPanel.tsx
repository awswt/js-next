import { useCallback, useEffect, useMemo, useState } from 'react';
import { motion } from 'framer-motion';
import { LoaderCircle, Sparkles, Star } from 'lucide-react';
import type { CatalogResponse, RecruitResult, Reward } from '@js/shared';
import { getHeroAvatarUrl, getHeroPortraitUrlForTier } from '../../assets/hero-visuals';
import { formatNumber, formatRewards } from '../../lib/format';
import { phase5Api } from '../../net/phase5-api';
import { usePlayerStore } from '../../stores/player-store';
import { useUiStore } from '../../stores/ui-store';
import { ParallaxStage, SealButton, StageShell } from '../kit';
import { FOCUS_RING } from '../lib/styles';
import { Wp9SoulPanel } from './wp9/Wp9SoulPanel';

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

const QUALITY_META: Record<string, { label: string; frame: string; text: string }> = {
  BLUE: { label: '蓝', frame: 'border-sky-300/65 bg-sky-950/65', text: 'text-sky-200' },
  PURPLE: { label: '紫', frame: 'border-violet-300/70 bg-violet-950/65', text: 'text-violet-200' },
  GOLD: { label: '金', frame: 'border-gold-300/80 bg-amber-950/65', text: 'text-gold-200' },
  RED: { label: '红', frame: 'border-rose-300/80 bg-rose-950/65', text: 'text-rose-200' },
  GOD: { label: '神', frame: 'border-amber-200 bg-amber-950/75', text: 'text-amber-100' },
};

function getQualityMeta(quality: string) {
  return QUALITY_META[quality.toUpperCase()] ?? QUALITY_META.PURPLE!;
}

/** 聚贤馆 2.5D 视差招募大厅（已迁移至 StageShell 与 ParallaxStage）。 */
export function RecruitHallPanel() {
  const closeModal = useUiStore((s) => s.closeModal);
  const [catalog, setCatalog] = useState<CatalogResponse | null>(null);
  const [poolId, setPoolId] = useState<string>('');
  const [busy, setBusy] = useState<1 | 10 | null>(null);
  const [results, setResults] = useState<RecruitResult[] | null>(null);
  const [lastCost, setLastCost] = useState<Reward[]>([]);
  const [pity, setPity] = useState<number | null>(null);
  const [mode, setMode] = useState<'recruit' | 'soul'>('recruit');

  useEffect(() => {
    let cancelled = false;
    void phase5Api
      .catalog()
      .then((data) => {
        if (cancelled) return;
        setCatalog(data);
        const pools =
          (data.gameConfig as unknown as { recruit?: { pools?: RecruitPool[] } }).recruit?.pools ??
          [];
        if (pools.length > 0 && !poolId) setPoolId(pools[0]!.id);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [poolId]);

  const pools = useMemo(
    () =>
      (catalog?.gameConfig as unknown as { recruit?: { pools?: RecruitPool[] } } | undefined)
        ?.recruit?.pools ?? [],
    [catalog],
  );
  const pool = pools.find((item) => item.id === poolId) ?? pools[0];
  const isLimitedPool = Boolean(
    pool && (pool.id.includes('limit') || pool.id.includes('gold') || pool.currency === 'GOLD'),
  );
  const stageScene = isLimitedPool
    ? '/assets/ui/redesign/recruit/recruit_limited_scene.webp'
    : '/assets/ui/redesign/recruit/recruit_normal_scene.webp';

  const featuredHeroId = isLimitedPool ? 'hero_lubu' : 'hero_main';
  const featuredPortrait =
    getHeroPortraitUrlForTier(featuredHeroId, 2) ??
    getHeroPortraitUrlForTier(featuredHeroId, 1) ??
    getHeroPortraitUrlForTier('hero_main', 1);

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

  const pityEvery = pool?.pity?.every ?? 10;
  const pityLeft = pity !== null ? Math.max(0, pityEvery - (pity % pityEvery)) : null;

  return (
    <div className="h-full w-full bg-[#0d1527]">
      <StageShell
        title="聚贤馆"
        subtitle="星轨招贤 · 十连必得紫将及以上"
        onClose={() => closeModal()}
        tabs={[
          { key: 'recruit', label: '聚贤招募' },
          { key: 'soul', label: '聚魂炼魂' },
        ]}
        activeTab={mode}
        onTabChange={(key) => setMode(key as 'recruit' | 'soul')}
        ariaLabel="聚贤馆"
        actions={
          <div className="flex items-center gap-1" role="tablist" aria-label="聚贤馆模式切换">
            {(
              [
                ['recruit', '聚贤招募'],
                ['soul', '聚魂炼魂'],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                role="tab"
                aria-selected={mode === key}
                data-testid={`recruit-mode-${key}`}
                onClick={() => setMode(key)}
                className={`min-h-[44px] whitespace-nowrap rounded-full px-3 text-[12px] font-semibold transition-[background-color,color] duration-150 ${
                  mode === key
                    ? 'bg-gold-300/22 text-gold-100'
                    : 'text-mist-300 hover:bg-white/8 hover:text-mist-100'
                } ${FOCUS_RING}`}
              >
                {label}
              </button>
            ))}
          </div>
        }
      >
        {mode === 'soul' ? (
          <div className="thin-scroll h-full overflow-y-auto p-3">
            <Wp9SoulPanel />
          </div>
        ) : (
          <ParallaxStage
            sceneSrc={stageScene}
            nearSrc="/assets/ui/redesign/recruit/recruit_near_frame.webp"
            fallbackGradient={
              isLimitedPool
                ? 'radial-gradient(ellipse 70% 65% at 62% 38%, rgba(242,168,84,0.34), transparent 62%), linear-gradient(135deg, #2b1622 0%, #4d2224 46%, #181a2c 100%)'
                : 'radial-gradient(ellipse 70% 65% at 62% 38%, rgba(92,164,224,0.32), transparent 62%), linear-gradient(135deg, #101c36 0%, #1d355e 52%, #131c30 100%)'
            }
            className="h-full w-full"
            intensity={12}
            betweenContent={
              featuredPortrait ? (
                <div className="pointer-events-none flex h-full w-full items-end justify-end pr-[6%] sm:pr-[10%]">
                  <img
                    src={featuredPortrait}
                    alt=""
                    draggable={false}
                    className="hero-portrait-full h-[88%] w-auto max-w-[46vw] select-none object-contain object-bottom drop-shadow-[0_12px_36px_rgba(0,0,0,0.52)]"
                    onError={(event) => {
                      event.currentTarget.style.display = 'none';
                    }}
                  />
                </div>
              ) : null
            }
          >
            {!catalog ? (
              <div className="flex h-full items-center justify-center gap-2 text-[14px] text-gold-100">
                <LoaderCircle size={18} className="animate-spin" aria-hidden="true" />
                正在推开聚贤馆大门…
              </div>
            ) : (
              <div className="flex h-full min-h-0 flex-col justify-between gap-2 p-3 sm:p-5">
                {/* 顶部左：卡池切换与核心规则 */}
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="flex flex-col gap-2">
                    <div className="flex flex-wrap gap-1.5" role="group" aria-label="卡池选择">
                      {pools.map((item) => {
                        const active = pool?.id === item.id;
                        return (
                          <button
                            key={item.id}
                            type="button"
                            onClick={() => {
                              setPoolId(item.id);
                              setResults(null);
                            }}
                            className={`min-h-[44px] rounded-full border px-4 text-[13px] font-semibold backdrop-blur-md transition-[background-color,border-color,color] duration-150 ${
                              active
                                ? 'border-gold-200 bg-gold-300/24 text-gold-100 shadow-[0_0_16px_rgba(242,213,143,0.28)]'
                                : 'border-white/20 bg-ink-950/55 text-mist-200 hover:bg-ink-900/75'
                            } ${FOCUS_RING}`}
                          >
                            {item.name}
                          </button>
                        );
                      })}
                    </div>

                    <div className="max-w-[420px] rounded-xl bg-ink-950/55 px-3.5 py-2.5 backdrop-blur-md">
                      <h3 className="gold-text font-display text-[20px] font-bold tracking-wide sm:text-[24px]">
                        {pool?.name ?? '聚贤馆'}
                      </h3>
                      {pool?.description ? (
                        <p className="mt-1 text-[13px] leading-snug text-mist-200/90">
                          {pool.description}
                        </p>
                      ) : null}
                      <div className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-[12px] text-gold-200 tabular-nums">
                        <span>
                          十连必得 {getQualityMeta(pool?.tenGuaranteeQuality ?? 'PURPLE').label}将
                        </span>
                        {pool?.pity ? (
                          <span>
                            每 {pool.pity.every} 抽必出 {getQualityMeta(pool.pity.minQuality).label}将
                          </span>
                        ) : null}
                        {pityLeft !== null ? (
                          <span className="font-semibold text-jade-300">
                            距保底还差 {pityLeft} 抽
                          </span>
                        ) : null}
                      </div>
                    </div>
                  </div>
                </div>

                {/* 中央：星落招募结果全屏画卷（或空白留给立绘展示） */}
                {results ? (
                  <div className="mx-auto flex max-h-[60%] w-full max-w-[780px] flex-col rounded-2xl border border-gold-300/40 bg-ink-950/86 p-3 backdrop-blur-lg">
                    <div className="mb-2 flex shrink-0 items-center justify-between gap-2 text-[13px] text-mist-200">
                      <span className="inline-flex items-center gap-1.5 font-semibold text-gold-100">
                        <Sparkles size={15} aria-hidden="true" />
                        星落聚贤 · 获得 {results.length} 位名将
                      </span>
                      <button
                        type="button"
                        onClick={() => setResults(null)}
                        className={`min-h-[36px] rounded-full px-3 text-[12px] font-semibold text-gold-200 hover:bg-white/10 ${FOCUS_RING}`}
                      >
                        收起画卷
                      </button>
                    </div>
                    <div
                      className={`thin-scroll grid min-h-0 flex-1 content-center gap-2 overflow-y-auto ${
                        results.length > 1
                          ? 'grid-cols-5'
                          : 'mx-auto w-full max-w-[168px] grid-cols-1'
                      }`}
                    >
                      {results.map((item, index) => {
                        const meta = getQualityMeta(item.quality);
                        const resultPortrait = getHeroPortraitUrlForTier(item.templateId, 1);
                        return (
                          <motion.div
                            key={`${item.templateId}-${index}`}
                            initial={{ opacity: 0, y: 12, scale: 0.9 }}
                            animate={{ opacity: 1, y: 0, scale: 1 }}
                            transition={{
                              delay: index * 0.04,
                              duration: 0.22,
                              ease: [0.22, 1, 0.36, 1],
                            }}
                            className={`relative overflow-hidden rounded-xl border p-2 text-center ${meta.frame}`}
                            data-testid="recruit-result"
                          >
                            <div className="mx-auto flex h-12 w-12 items-center justify-center overflow-hidden rounded-lg bg-ink-900/70">
                              {resultPortrait ? (
                                <img
                                  src={resultPortrait}
                                  alt={item.name}
                                  className="h-full w-full object-cover object-top"
                                  onError={(event) => {
                                    const img = event.currentTarget;
                                    img.onerror = null;
                                    const fallback = getHeroAvatarUrl(item.templateId);
                                    if (fallback) img.src = fallback;
                                    else img.style.display = 'none';
                                  }}
                                />
                              ) : (
                                <span className="font-display text-[16px] font-bold text-gold-200">
                                  {item.name.slice(0, 1)}
                                </span>
                              )}
                            </div>
                            <div className="mt-1 truncate text-[12px] font-bold text-mist-100">
                              {item.name}
                            </div>
                            <div className={`truncate text-[12px] ${meta.text}`}>
                              {meta.label} · {item.isNew ? '新将' : `碎片+${item.fragments}`}
                            </div>
                          </motion.div>
                        );
                      })}
                    </div>
                  </div>
                ) : null}

                {/* 底部右下角：单抽 / 十连主行动键 */}
                <div className="flex flex-wrap items-end justify-between gap-2">
                  <div className="text-[12px] text-mist-200/85">
                    {lastCost.length > 0 ? `上次消耗：${formatRewards(lastCost)}` : '重复武将自动转化为将魂碎片'}
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <SealButton
                      variant="secondary"
                      loading={busy === 1}
                      loadingLabel="招募中…"
                      disabled={busy !== null || !pool}
                      onClick={() => void doRecruit(1)}
                      className="min-h-[48px] px-5"
                    >
                      单抽 · {formatNumber(pool?.singleCost ?? 0)}
                      {CURRENCY_LABEL[pool?.currency ?? ''] ?? pool?.currency}
                    </SealButton>
                    <SealButton
                      variant="primary"
                      loading={busy === 10}
                      loadingLabel="星落十连…"
                      disabled={busy !== null || !pool}
                      onClick={() => void doRecruit(10)}
                      className="min-h-[48px] px-6"
                    >
                      <Star size={15} aria-hidden="true" />
                      十连 · {formatNumber(pool?.tenCost ?? 0)}
                      {CURRENCY_LABEL[pool?.currency ?? ''] ?? pool?.currency}
                    </SealButton>
                  </div>
                </div>
              </div>
            )}
          </ParallaxStage>
        )}
      </StageShell>
    </div>
  );
}
