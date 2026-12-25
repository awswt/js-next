import { useCallback, useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { Hammer, RefreshCw, Sparkles, Trophy, X } from 'lucide-react';
import type { MallEggDrawResultItem, MallEggStateResponse, Reward } from '@js/shared';
import { formatNumber } from '../../../lib/format';
import { resolvePublicAssetUrl } from '../../../net/endpoints';
import {
  ItemSlot,
  ParallaxStage,
  RewardIconRow,
  ScrollSheet,
  SealButton,
  type ItemQuality,
  type RewardDisplayItem,
} from '../../kit';
import { YuanbaoIcon } from '../../kit/YuanbaoIcon';
import { FOCUS_RING } from '../../lib/styles';

export interface GoldenEggStageViewProps {
  state: MallEggStateResponse | null;
  gold: number;
  busyKey: string | null;
  onDraw: (count: 1 | 10) => Promise<MallEggDrawResultItem[] | null>;
  loading?: boolean;
  onRefresh?: () => void;
  errorMessage?: string | null;
}

const EGG_STAGE_SCENE_URL = '/assets/ui/redesign/events/egg_stage_scene.webp';
const EGG_INTACT_URL = '/assets/ui/redesign/events/egg_intact_gold.webp';
const EGG_CRACKED_URL = '/assets/ui/redesign/events/egg_cracked_glow.webp';
const EGG_HAMMER_URL = '/assets/ui/redesign/events/egg_hammer_jade.webp';

const STAGE_FALLBACK_GRADIENT =
  'radial-gradient(ellipse 74% 58% at 50% 42%, rgba(255, 206, 108, 0.34), rgba(158, 42, 34, 0.44) 48%, transparent 78%), radial-gradient(ellipse 46% 36% at 14% 20%, rgba(255, 174, 84, 0.28), transparent 64%), radial-gradient(ellipse 46% 36% at 86% 22%, rgba(255, 174, 84, 0.26), transparent 64%), linear-gradient(180deg, #3c1218 0%, #5c191f 42%, #2c121a 78%, #180c15 100%)';

const EGG_SLOTS: ReadonlyArray<{
  index: 0 | 1 | 2;
  name: string;
  tagline: string;
  elevated: boolean;
}> = [
  { index: 0, name: '祥瑞金蛋', tagline: '左席祈福', elevated: false },
  { index: 1, name: '鸿运仙蛋', tagline: '中宫聚财', elevated: true },
  { index: 2, name: '天禄金蛋', tagline: '右席纳珍', elevated: false },
];

const RARITY_META: Record<
  'common' | 'rare' | 'epic' | 'legend',
  {
    label: string;
    quality: ItemQuality;
    badgeBg: string;
    badgeText: string;
    cardBorder: string;
    cardBg: string;
  }
> = {
  common: {
    label: '普通',
    quality: 'BLUE',
    badgeBg: '#dce9f5',
    badgeText: '#1e4266',
    cardBorder: 'rgba(63, 122, 168, 0.3)',
    cardBg: 'rgba(241, 246, 251, 0.8)',
  },
  rare: {
    label: '稀有',
    quality: 'PURPLE',
    badgeBg: '#ebe1f7',
    badgeText: '#4c2c7a',
    cardBorder: 'rgba(116, 74, 176, 0.34)',
    cardBg: 'rgba(246, 241, 253, 0.84)',
  },
  epic: {
    label: '史诗',
    quality: 'GOLD',
    badgeBg: '#f6e7c0',
    badgeText: '#6f480c',
    cardBorder: 'rgba(168, 120, 38, 0.42)',
    cardBg: 'rgba(252, 245, 226, 0.88)',
  },
  legend: {
    label: '大奖',
    quality: 'RED',
    badgeBg: '#fae0d9',
    badgeText: '#8f251b',
    cardBorder: 'rgba(186, 56, 44, 0.46)',
    cardBg: 'rgba(253, 240, 235, 0.92)',
  },
};

const REWARD_LABEL: Record<string, string> = {
  COPPER: '铜钱',
  GOLD: '元宝',
  SPIRIT: '灵气',
  STAMINA: '体力',
  FRIENDSHIP: '友情点',
  PLAYER_EXP: '经验',
  VIP_GROWTH: '仙缘',
  ITEM: '奇珍',
  HERO: '武将',
};

function toRewardDisplayItems(
  rewards: readonly Reward[],
  quality: ItemQuality,
  keyPrefix: string,
): RewardDisplayItem[] {
  return rewards.map((reward, idx) => ({
    key: `${keyPrefix}-${idx}-${reward.type}`,
    label:
      reward.type === 'CURRENCY'
        ? (reward.currencyLabel ?? '代币')
        : (REWARD_LABEL[reward.type] ?? '赠礼'),
    quantity: reward.amount,
    quality,
    type: reward.type,
  }));
}

function formatTimeShort(ms: number): string {
  const date = new Date(ms);
  const mm = String(date.getMonth() + 1).padStart(2, '0');
  const dd = String(date.getDate()).padStart(2, '0');
  const hh = String(date.getHours()).padStart(2, '0');
  const mi = String(date.getMinutes()).padStart(2, '0');
  return `${mm}-${dd} ${hh}:${mi}`;
}

/**
 * 纯 SVG 鎏金仙蛋（美术资源未就绪或加载失败时平滑退化，零裂图）。
 */
function FallbackGoldenEggSvg({
  cracked,
  slotIndex,
}: {
  cracked: boolean;
  slotIndex: number;
}) {
  const gradId = `egg-gold-body-${slotIndex}-${cracked ? 'c' : 'i'}`;
  const shineId = `egg-gold-shine-${slotIndex}-${cracked ? 'c' : 'i'}`;
  const coreGlowId = `egg-gold-core-${slotIndex}-${cracked ? 'c' : 'i'}`;

  return (
    <svg
      viewBox="0 0 120 150"
      className="h-full w-full select-none drop-shadow-[0_14px_24px_rgba(0,0,0,0.48)]"
      aria-hidden="true"
    >
      <defs>
        <radialGradient id={gradId} cx="36%" cy="30%" r="68%">
          <stop offset="0%" stopColor="#fff7d6" />
          <stop offset="32%" stopColor="#f7d77d" />
          <stop offset="68%" stopColor="#c98e2b" />
          <stop offset="100%" stopColor="#7a4b12" />
        </radialGradient>
        <radialGradient id={shineId} cx="30%" cy="24%" r="36%">
          <stop offset="0%" stopColor="rgba(255,255,255,0.85)" />
          <stop offset="100%" stopColor="rgba(255,255,255,0)" />
        </radialGradient>
        <radialGradient id={coreGlowId} cx="50%" cy="48%" r="48%">
          <stop offset="0%" stopColor="rgba(255,248,196,0.95)" />
          <stop offset="55%" stopColor="rgba(255,198,74,0.55)" />
          <stop offset="100%" stopColor="rgba(255,154,36,0)" />
        </radialGradient>
      </defs>

      {cracked ? (
        <g>
          <circle cx="60" cy="70" r="56" fill={`url(#${coreGlowId})`} />
          <path d="M60 12 L64 42 L56 42 Z" fill="rgba(255,240,176,0.82)" />
          <path d="M18 44 L44 58 L39 65 Z" fill="rgba(255,226,138,0.72)" />
          <path d="M102 44 L76 58 L81 65 Z" fill="rgba(255,226,138,0.72)" />
          <path d="M14 88 L41 80 L43 88 Z" fill="rgba(255,216,120,0.62)" />
          <path d="M106 88 L79 80 L77 88 Z" fill="rgba(255,216,120,0.62)" />
        </g>
      ) : null}

      {/* 蛋体轮廓 */}
      <path
        d="M60 12 C88 12 106 58 106 90 C106 122 86 140 60 140 C34 140 14 122 14 90 C14 58 32 12 60 12 Z"
        fill={`url(#${gradId})`}
        stroke="#ffe8a8"
        strokeWidth="2.2"
      />

      {/* 如意回云腰带纹饰 */}
      <path
        d="M19 92 Q35 80 50 92 T80 92 T101 92"
        fill="none"
        stroke="rgba(122,68,14,0.48)"
        strokeWidth="2.5"
        strokeLinecap="round"
      />
      <path
        d="M21 98 Q36 86 51 98 T81 98 T99 98"
        fill="none"
        stroke="rgba(255,243,200,0.62)"
        strokeWidth="1.6"
        strokeLinecap="round"
      />

      {/* 高光 */}
      <ellipse cx="44" cy="48" rx="14" ry="22" fill={`url(#${shineId})`} transform="rotate(-18 44 48)" />

      {/* 裂开金纹 */}
      {cracked ? (
        <g>
          <path
            d="M34 54 L52 62 L46 76 L62 66 L74 82 L71 62 L88 56"
            fill="none"
            stroke="#fffbe6"
            strokeWidth="4.2"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <path
            d="M34 54 L52 62 L46 76 L62 66 L74 82 L71 62 L88 56"
            fill="none"
            stroke="#ffd452"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <path
            d="M62 66 L58 98 L68 112"
            fill="none"
            stroke="#fffbe6"
            strokeWidth="3"
            strokeLinecap="round"
          />
          <path
            d="M52 62 L44 38 L56 26"
            fill="none"
            stroke="#fffbe6"
            strokeWidth="2.4"
            strokeLinecap="round"
          />
        </g>
      ) : slotIndex % 3 === 0 ? (
        <g>
          <path
            d="M32 60 Q48 48 60 56 T88 52"
            fill="none"
            stroke="rgba(255,244,200,0.48)"
            strokeWidth="2"
            strokeLinecap="round"
          />
          <circle cx="60" cy="40" r="3" fill="rgba(255,244,200,0.58)" />
        </g>
      ) : slotIndex % 3 === 1 ? (
        <g>
          <path
            d="M60 32 L68 48 L60 64 L52 48 Z"
            fill="rgba(255,244,200,0.28)"
            stroke="rgba(255,232,168,0.62)"
            strokeWidth="1.5"
          />
        </g>
      ) : (
        <g>
          <path
            d="M38 42 Q60 62 82 42"
            fill="none"
            stroke="rgba(255,244,200,0.42)"
            strokeWidth="1.8"
            strokeLinecap="round"
          />
          <path
            d="M44 56 Q60 70 76 56"
            fill="none"
            stroke="rgba(160,96,24,0.34)"
            strokeWidth="1.6"
            strokeLinecap="round"
          />
        </g>
      )}
    </svg>
  );
}

/**
 * 纯 SVG 翡翠玉锤（美术资源未就绪或加载失败时平滑退化）。
 */
function FallbackJadeHammerSvg() {
  return (
    <svg
      viewBox="0 0 110 110"
      className="h-full w-full select-none drop-shadow-[0_10px_18px_rgba(0,0,0,0.5)]"
      aria-hidden="true"
    >
      <defs>
        <linearGradient id="jade-hammer-head" x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="#b2f7e4" />
          <stop offset="48%" stopColor="#3db59f" />
          <stop offset="100%" stopColor="#165a53" />
        </linearGradient>
        <linearGradient id="jade-hammer-handle" x1="0%" y1="0%" x2="0%" y2="100%">
          <stop offset="0%" stopColor="#f5d588" />
          <stop offset="55%" stopColor="#a9742a" />
          <stop offset="100%" stopColor="#5e3a12" />
        </linearGradient>
      </defs>
      {/* 木金柄 */}
      <rect
        x="48"
        y="36"
        width="10"
        height="58"
        rx="5"
        transform="rotate(34 53 65)"
        fill="url(#jade-hammer-handle)"
        stroke="#ffe5a3"
        strokeWidth="1.2"
      />
      {/* 朱砂流苏 */}
      <path d="M27 89 C23 96 24 102 22 106" stroke="#d94f3d" strokeWidth="2.8" strokeLinecap="round" />
      <circle cx="30" cy="87" r="3.4" fill="#e5b85c" />
      {/* 翡翠锤头 */}
      <g transform="rotate(34 62 34)">
        <rect
          x="36"
          y="20"
          width="52"
          height="28"
          rx="8"
          fill="url(#jade-hammer-head)"
          stroke="#e8fff6"
          strokeWidth="1.6"
        />
        <rect x="44" y="19" width="6" height="30" rx="2" fill="#f3d485" />
        <rect x="74" y="19" width="6" height="30" rx="2" fill="#f3d485" />
        <rect x="40" y="25" width="44" height="6" rx="3" fill="rgba(255,255,255,0.3)" />
      </g>
    </svg>
  );
}

/**
 * 盛典活动中心 · 砸金蛋互动舞台。
 * - 左侧 `ParallaxStage` 承载三枚可点击鎏金仙蛋与翡翠玉锤敲击动效；
 * - 右侧 `ScrollSheet` 展示纯净器物奖池、幸运保底进度、防连点行动键与最近开奖记录；
 * - 全部图片均提供加载失败 SVG/CSS 平滑退化，保证零裂图。
 */
export function GoldenEggStageView({
  state,
  gold,
  busyKey,
  onDraw,
  loading = false,
  onRefresh,
  errorMessage,
}: GoldenEggStageViewProps) {
  const reduceMotion = useReducedMotion();
  const inFlightRef = useRef(false);
  const timerRef = useRef<number | null>(null);
  const [localBusy, setLocalBusy] = useState<'1' | '10' | null>(null);
  const [activeEggIndex, setActiveEggIndex] = useState<number | null>(null);
  const [crackedIndices, setCrackedIndices] = useState<ReadonlySet<number>>(() => new Set());
  const [hammerTarget, setHammerTarget] = useState<number | null>(null);
  const [lastResults, setLastResults] = useState<MallEggDrawResultItem[] | null>(null);
  const [logTab, setLogTab] = useState<'mine' | 'global'>('mine');
  const [intactFailed, setIntactFailed] = useState(false);
  const [crackedFailed, setCrackedFailed] = useState(false);
  const [hammerFailed, setHammerFailed] = useState(false);

  const clearTimer = useCallback(() => {
    if (timerRef.current !== null && typeof window !== 'undefined') {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  useEffect(() => clearTimer, [clearTimer]);

  useEffect(() => {
    if (!lastResults || typeof window === 'undefined') return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setLastResults(null);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [lastResults]);

  const effectiveBusy = busyKey !== null || localBusy !== null;
  const canSingle = Boolean(
    state && state.enabled && gold >= state.singleCostGold && !effectiveBusy,
  );
  const canTen = Boolean(
    state && state.enabled && gold >= state.tenCostGold && !effectiveBusy,
  );

  const executeDraw = useCallback(
    async (count: 1 | 10, eggIndex: number) => {
      if (!state || !state.enabled || inFlightRef.current || busyKey !== null) return;
      const cost = count === 1 ? state.singleCostGold : state.tenCostGold;
      if (gold < cost) return;

      inFlightRef.current = true;
      setLocalBusy(count === 1 ? '1' : '10');
      setActiveEggIndex(eggIndex);
      setHammerTarget(eggIndex);
      setCrackedIndices(count === 10 ? new Set([0, 1, 2]) : new Set([eggIndex]));

      const strikeDelayMs = reduceMotion ? 0 : 420;
      const waitStrike =
        strikeDelayMs > 0
          ? new Promise<void>((resolve) => {
              timerRef.current = window.setTimeout(resolve, strikeDelayMs);
            })
          : Promise.resolve();

      let succeeded = false;
      try {
        const [res] = await Promise.all([onDraw(count), waitStrike]);
        if (res && res.length > 0) {
          succeeded = true;
          setLastResults(res);
        }
      } finally {
        inFlightRef.current = false;
        setLocalBusy(null);
        setHammerTarget(null);
        setActiveEggIndex(null);
        if (!succeeded) {
          setCrackedIndices(new Set());
        }
        clearTimer();
      }
    },
    [busyKey, clearTimer, gold, onDraw, reduceMotion, state],
  );

  const handleCloseResult = () => {
    setLastResults(null);
    setCrackedIndices(new Set());
  };

  if (!state) {
    return (
      <div className="flex h-full min-h-[260px] flex-col items-center justify-center gap-3 p-4 text-center">
        <p className="text-[13px] text-mist-100">
          {loading ? '正在筹备鎏金砸蛋舞台…' : (errorMessage ?? '砸金蛋活动暂不可用，请稍后重试。')}
        </p>
        {onRefresh && !loading ? (
          <SealButton variant="secondary" onClick={onRefresh} className="min-h-[44px] px-4">
            <RefreshCw size={15} aria-hidden="true" />
            重新载入
          </SealButton>
        ) : null}
      </div>
    );
  }

  const pityLimit = Math.max(1, state.pityLimit);
  const pityPct = Math.min(100, Math.round((state.pityCounter / pityLimit) * 100));
  const pityRemaining = Math.max(0, state.pityLimit - state.pityCounter);
  const tenDiscount =
    state.tenCostGold < state.singleCostGold * 10
      ? Math.max(1, Math.round((state.tenCostGold / (state.singleCostGold * 10)) * 100) / 10)
      : null;

  return (
    <div
      className="grid h-full min-h-0 w-full grid-cols-1 gap-3 overflow-y-auto p-3 lg:grid-cols-[minmax(0,1.12fr)_minmax(340px,0.88fr)] lg:overflow-hidden"
      data-testid="golden-egg-stage-view"
    >
      {/* 左侧 / 中左：红金灯海视差砸蛋舞台 */}
      <ParallaxStage
        sceneSrc={EGG_STAGE_SCENE_URL}
        fallbackGradient={STAGE_FALLBACK_GRADIENT}
        intensity={12}
        ariaLabel="鎏金砸蛋互动舞台"
        className="flex min-h-[280px] flex-col justify-between rounded-[16px] lg:h-full lg:min-h-0"
      >
        {/* 柔和灯海氛围装饰光斑 */}
        <div aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden">
          <div
            className="absolute left-[10%] top-[10%] h-[96px] w-[96px] rounded-full opacity-40 blur-2xl"
            style={{ background: 'radial-gradient(circle, #ffd580 0%, rgba(255,140,66,0) 72%)' }}
          />
          <div
            className="absolute right-[12%] top-[14%] h-[110px] w-[110px] rounded-full opacity-35 blur-2xl"
            style={{ background: 'radial-gradient(circle, #ffbe66 0%, rgba(220,86,58,0) 72%)' }}
          />
          <div
            className="absolute inset-x-[6%] bottom-[12%] h-[68px] rounded-[50%] opacity-70"
            style={{
              background:
                'radial-gradient(ellipse at center, rgba(242,213,143,0.42) 0%, rgba(164,96,30,0.22) 52%, transparent 78%)',
            }}
          />
        </div>

        <div className="relative flex h-full min-h-[280px] flex-col justify-between p-3 sm:p-4">
          {/* 舞台左上标题与状态 */}
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div className="rounded-xl border border-[rgba(242,213,143,0.34)] bg-[rgba(28,12,18,0.62)] px-3 py-1.5 backdrop-blur-md">
              <div className="flex items-center gap-1.5 font-display text-[16px] font-semibold leading-tight text-[#fceec4]">
                <Sparkles size={15} className="text-[#f2d58f]" aria-hidden="true" />
                <span>鎏金砸蛋</span>
              </div>
              <p className="mt-0.5 text-[12px] text-[#e6cfae]">
                {state.enabled ? '轻点金蛋挥锤破壳，惊喜即刻揭晓' : '本场活动暂未开启'}
              </p>
            </div>
            <div className="flex items-center gap-1.5 rounded-full border border-[rgba(242,213,143,0.36)] bg-[rgba(28,12,18,0.68)] px-3 py-1.5 text-[12px] font-semibold text-[#fae7b5] tabular-nums backdrop-blur-md">
              <YuanbaoIcon size={15} className="text-[#f2d58f]" />
              <span>元宝 {formatNumber(gold)}</span>
            </div>
          </div>

          {/* 中部三枚可点击金蛋阵列 */}
          <div className="relative my-auto flex items-end justify-center gap-2 py-2 sm:gap-5">
            {EGG_SLOTS.map((slot) => {
              const isCracked = crackedIndices.has(slot.index);
              const isHammering = hammerTarget === slot.index;
              const isActive = activeEggIndex === slot.index;
              const eggUrl = resolvePublicAssetUrl(isCracked ? EGG_CRACKED_URL : EGG_INTACT_URL);
              const useSvgFallback = isCracked ? crackedFailed : intactFailed;

              return (
                <div
                  key={slot.index}
                  className={`relative flex flex-col items-center ${
                    slot.elevated ? 'mb-3 sm:mb-5' : 'mb-0'
                  }`}
                >
                  {/* 敲击瞬间叠加翡翠玉锤 */}
                  <AnimatePresence>
                    {isHammering ? (
                      <motion.div
                        key={`hammer-${slot.index}`}
                        aria-hidden="true"
                        initial={
                          reduceMotion
                            ? { opacity: 1, rotate: -18, y: 0 }
                            : { opacity: 0, rotate: -54, y: -30, x: 26 }
                        }
                        animate={
                          reduceMotion
                            ? { opacity: 1, rotate: -8, y: 0 }
                            : {
                                opacity: [0, 1, 1, 0],
                                rotate: [-54, -22, 18, 6],
                                y: [-30, -8, 18, 8],
                                x: [26, 18, 6, 10],
                              }
                        }
                        exit={{ opacity: 0 }}
                        transition={{ duration: reduceMotion ? 0.01 : 0.42, ease: [0.22, 1, 0.36, 1] }}
                        className="pointer-events-none absolute -right-5 -top-8 z-20 h-[84px] w-[84px] sm:-right-7 sm:-top-10 sm:h-[104px] sm:w-[104px]"
                      >
                        {hammerFailed ? (
                          <FallbackJadeHammerSvg />
                        ) : (
                          <img
                            src={resolvePublicAssetUrl(EGG_HAMMER_URL)}
                            alt=""
                            draggable={false}
                            onError={() => setHammerFailed(true)}
                            className="h-full w-full select-none object-contain drop-shadow-[0_8px_16px_rgba(0,0,0,0.45)]"
                          />
                        )}
                      </motion.div>
                    ) : null}
                  </AnimatePresence>

                  {/* 破壳瞬间金光扩散环 */}
                  <AnimatePresence>
                    {isCracked && !reduceMotion ? (
                      <motion.span
                        key={`burst-${slot.index}`}
                        aria-hidden="true"
                        initial={{ opacity: 0.9, scale: 0.5 }}
                        animate={{ opacity: 0, scale: 1.5 }}
                        exit={{ opacity: 0 }}
                        transition={{ duration: 0.52, ease: 'easeOut' }}
                        className="pointer-events-none absolute left-1/2 top-1/2 z-[1] h-[112px] w-[112px] -translate-x-1/2 -translate-y-1/2 rounded-full"
                        style={{
                          background:
                            'radial-gradient(circle, rgba(255,244,188,0.85) 0%, rgba(255,196,80,0.35) 45%, rgba(255,180,60,0) 75%)',
                        }}
                      />
                    ) : null}
                  </AnimatePresence>

                  {/* 金蛋本体按钮（热区远大于 44x44） */}
                  <motion.button
                    type="button"
                    data-testid={`golden-egg-btn-${slot.index}`}
                    aria-label={`砸开${slot.name}，消耗${state.singleCostGold}元宝`}
                    disabled={!canSingle}
                    onClick={() => void executeDraw(1, slot.index)}
                    whileHover={canSingle && !reduceMotion ? { y: -6, scale: 1.03 } : undefined}
                    whileTap={canSingle && !reduceMotion ? { scale: 0.95 } : undefined}
                    animate={
                      isActive && !reduceMotion
                        ? { rotate: [0, -7, 8, -4, 0], scale: [1, 1.06, 0.96, 1.02, 1] }
                        : { rotate: 0, scale: 1 }
                    }
                    transition={{ duration: 0.36 }}
                    className={`group relative z-10 flex items-center justify-center rounded-[28px] p-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#ffe49e] focus-visible:ring-offset-2 focus-visible:ring-offset-[#2d121a] disabled:cursor-not-allowed disabled:opacity-75 ${
                      slot.elevated
                        ? 'h-[104px] w-[86px] lg:h-[164px] lg:w-[132px]'
                        : 'h-[90px] w-[74px] lg:h-[138px] lg:w-[112px]'
                    }`}
                  >
                    {useSvgFallback ? (
                      <FallbackGoldenEggSvg cracked={isCracked} slotIndex={slot.index} />
                    ) : (
                      <img
                        src={eggUrl}
                        alt=""
                        draggable={false}
                        onError={() => {
                          if (isCracked) setCrackedFailed(true);
                          else setIntactFailed(true);
                        }}
                        className="h-full w-full select-none object-contain drop-shadow-[0_14px_22px_rgba(0,0,0,0.45)]"
                      />
                    )}
                  </motion.button>

                  {/* 鎏金玉座 */}
                  <div
                    aria-hidden="true"
                    className={`-mt-2 h-[14px] rounded-[50%] border border-[rgba(255,232,168,0.52)] ${
                      slot.elevated ? 'w-[100px] sm:w-[126px]' : 'w-[84px] sm:w-[104px]'
                    }`}
                    style={{
                      background:
                        'linear-gradient(180deg, rgba(242,213,143,0.46) 0%, rgba(145,86,24,0.72) 100%)',
                      boxShadow: '0 8px 18px rgba(0,0,0,0.52)',
                    }}
                  />
                  <span className="mt-1.5 text-[12px] font-semibold tracking-wide text-[#fae8bf]">
                    {slot.name}
                  </span>
                </div>
              );
            })}
          </div>

          {/* 舞台底部提示条（内含保底进度，手机首屏一眼掌握激励目标） */}
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[rgba(242,213,143,0.28)] bg-[rgba(26,11,17,0.74)] px-3 py-1.5 text-[12px] text-[#f0dec0] backdrop-blur-md">
            <span className="inline-flex items-center gap-1.5 tabular-nums">
              <Trophy size={13} className="text-[#ffe29a]" aria-hidden="true" />
              保底 <b className="text-[#ffe29a]">{state.pityCounter}/{state.pityLimit}</b>
              <span className="text-[#d6c29d]">
                （{pityRemaining === 0 ? '下抽必出大奖' : `再砸 ${pityRemaining} 次必得大奖`}）
              </span>
            </span>
            <span className="inline-flex items-center gap-1 tabular-nums">
              <YuanbaoIcon size={13} className="text-[#f2d58f]" />
              {gold < state.singleCostGold
                ? `元宝不足（需 ${formatNumber(state.singleCostGold)}）`
                : `单次 ${formatNumber(state.singleCostGold)} 元宝`}
            </span>
          </div>
        </div>
      </ParallaxStage>

      {/* 右侧：象牙宣纸卷轴（保底进度、行动键、奖池与开奖记录） */}
      <ScrollSheet
        title="鎏金奖池"
        padding="sm"
        className="flex min-h-0 flex-col lg:h-full"
        headerActions={
          onRefresh ? (
            <button
              type="button"
              onClick={onRefresh}
              disabled={loading || effectiveBusy}
              aria-label="刷新砸金蛋奖池"
              className={`inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-full border border-[rgba(168,134,72,0.38)] bg-[rgba(235,227,207,0.7)] text-[#4f3812] hover:bg-[#ebe1c9] disabled:opacity-45 ${FOCUS_RING}`}
            >
              <RefreshCw
                size={15}
                className={loading ? 'animate-spin motion-reduce:animate-none' : ''}
                aria-hidden="true"
              />
            </button>
          ) : null
        }
      >
        <div className="flex min-h-0 flex-col gap-3 lg:h-[calc(100%-4px)] lg:max-h-[calc(100%-4px)]">
          {/* 幸运保底条 */}
          <div className="scroll-tray shrink-0 rounded-[12px] p-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="flex items-center gap-1.5 text-[13px] font-bold text-[#232938]">
                <Trophy size={15} className="text-[#9a6c1c]" aria-hidden="true" />
                幸运保底进度
              </span>
              <span className="text-[13px] font-bold tabular-nums text-[#8d241b]">
                {state.pityCounter}/{state.pityLimit}
              </span>
            </div>
            <div className="mt-1.5 h-2.5 overflow-hidden rounded-full bg-[#dfd3b7]">
              <div
                className="h-full rounded-full transition-[width] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none"
                style={{
                  width: `${pityPct}%`,
                  background: 'linear-gradient(90deg, #c98e2b 0%, #e5b853 60%, #c74636 100%)',
                }}
              />
            </div>
            <p className="mt-1 text-[12px] text-[#5d6475] tabular-nums">
              {pityRemaining === 0
                ? '下次开启必定收获稀有大奖！'
                : `再砸 ${pityRemaining} 次必得大奖`}
            </p>
          </div>

          {/* 单抽 / 十连主行动区（inFlight 锁防连点） */}
          <div className="grid shrink-0 grid-cols-2 gap-2">
            <SealButton
              variant="secondary"
              data-testid="golden-egg-draw-1"
              loading={busyKey === 'egg:1' || localBusy === '1'}
              loadingLabel="破壳中"
              disabled={!canSingle}
              onClick={() => void executeDraw(1, 1)}
              className="min-h-[48px] w-full border-[#9a6c1c]/55 bg-[#262f42] px-2 text-[13px] text-[#fcf0cf] hover:bg-[#313d56]"
            >
              <Hammer size={15} aria-hidden="true" />
              <span className="tabular-nums">单抽 {formatNumber(state.singleCostGold)}</span>
            </SealButton>

            <SealButton
              variant="primary"
              data-testid="golden-egg-draw-10"
              loading={busyKey === 'egg:10' || localBusy === '10'}
              loadingLabel="连砸中"
              disabled={!canTen}
              onClick={() => void executeDraw(10, 1)}
              className="relative min-h-[48px] w-full px-2 text-[13px]"
            >
              <Sparkles size={15} aria-hidden="true" />
              <span className="tabular-nums">
                十连 {formatNumber(state.tenCostGold)}
                {tenDiscount !== null ? ` · ${tenDiscount}折` : ''}
              </span>
            </SealButton>
          </div>

          {/* 奖池预览（纯净器物槽） */}
          <section className="scroll-thin min-h-0 flex-1 overflow-y-auto pr-1">
            <div className="mb-1.5 flex items-center justify-between gap-2">
              <h4 className="text-[13px] font-bold text-[#232938]">奖池预览</h4>
              <span className="text-[12px] text-[#5d6475] tabular-nums">
                共 {state.pool.length} 项好礼
              </span>
            </div>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              {state.pool.map((item) => {
                const meta = RARITY_META[item.rarity] ?? RARITY_META.common;
                const displayQuality: ItemQuality = item.isGrandPrize ? 'GOD' : meta.quality;
                return (
                  <article
                    key={item.id}
                    className="flex min-w-0 flex-col gap-1.5 rounded-[12px] border p-2"
                    style={{
                      borderColor: meta.cardBorder,
                      backgroundColor: meta.cardBg,
                    }}
                  >
                    <div className="flex items-center justify-between gap-1.5">
                      <span className="truncate text-[13px] font-bold text-[#232938]">
                        {item.label}
                      </span>
                      <span
                        className="shrink-0 rounded-full px-2 py-0.5 text-[12px] font-semibold leading-none"
                        style={{ backgroundColor: meta.badgeBg, color: meta.badgeText }}
                      >
                        {item.isGrandPrize ? '大奖' : meta.label}
                      </span>
                    </div>
                    <RewardIconRow
                      items={toRewardDisplayItems(item.rewards, displayQuality, `pool-${item.id}`)}
                      size="sm"
                      tone="scroll"
                      maxVisible={3}
                    />
                  </article>
                );
              })}
            </div>

            {/* 最近开奖记录 / 全服鸿运 */}
            <div className="mt-3 border-t border-[rgba(168,134,72,0.28)] pt-2.5">
              <div className="mb-2 flex items-center gap-1.5" role="tablist" aria-label="开奖记录分类">
                <button
                  type="button"
                  role="tab"
                  aria-selected={logTab === 'mine'}
                  onClick={() => setLogTab('mine')}
                  className={`min-h-[44px] rounded-full px-3 text-[12px] font-semibold transition-[background-color,color,border-color] duration-150 ${FOCUS_RING} ${
                    logTab === 'mine'
                      ? 'border border-[#9a6c1c]/60 bg-[#232938] text-[#fcf0cf]'
                      : 'border border-[rgba(168,134,72,0.3)] bg-[#ebe3cf] text-[#4e4637] hover:bg-[#e1d6bc]'
                  }`}
                >
                  我的开奖 ({state.recentLogs.length})
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={logTab === 'global'}
                  onClick={() => setLogTab('global')}
                  className={`min-h-[44px] rounded-full px-3 text-[12px] font-semibold transition-[background-color,color,border-color] duration-150 ${FOCUS_RING} ${
                    logTab === 'global'
                      ? 'border border-[#9a6c1c]/60 bg-[#232938] text-[#fcf0cf]'
                      : 'border border-[rgba(168,134,72,0.3)] bg-[#ebe3cf] text-[#4e4637] hover:bg-[#e1d6bc]'
                  }`}
                >
                  全服鸿运 ({state.globalGrandLogs.length})
                </button>
              </div>

              {logTab === 'mine' ? (
                state.recentLogs.length === 0 ? (
                  <p className="rounded-[10px] bg-[#ebe3cf]/70 px-3 py-4 text-center text-[12px] text-[#5d6475]">
                    暂无开奖记录，挥锤试试手气吧
                  </p>
                ) : (
                  <div className="space-y-1.5">
                    {state.recentLogs.slice(0, 8).map((log) => {
                      const meta = RARITY_META[log.rarity] ?? RARITY_META.common;
                      return (
                        <div
                          key={log.id}
                          className="flex items-center justify-between gap-2 rounded-[10px] border border-[rgba(168,134,72,0.22)] bg-[#fcf9f1] px-2.5 py-2"
                        >
                          <div className="flex min-w-0 items-center gap-2">
                            <ItemSlot
                              label={log.label}
                              quality={log.isGrandPrize ? 'GOD' : meta.quality}
                              size="sm"
                              disabled
                              className="cursor-default opacity-100"
                              fallback={<Sparkles size={18} className="text-[#f2d58f]" aria-hidden="true" />}
                            />
                            <div className="min-w-0">
                              <div className="flex flex-wrap items-center gap-1">
                                <span className="truncate text-[13px] font-semibold text-[#232938]">
                                  {log.label}
                                </span>
                                {log.pityTriggered ? (
                                  <span className="rounded bg-[#c74636] px-1.5 py-0.5 text-[12px] font-semibold leading-none text-[#fbf8f0]">
                                    保底
                                  </span>
                                ) : null}
                              </div>
                              <p className="text-[12px] text-[#5d6475] tabular-nums">
                                {formatTimeShort(log.createdAt)}
                              </p>
                            </div>
                          </div>
                          <span
                            className="shrink-0 rounded-full px-2 py-0.5 text-[12px] font-semibold"
                            style={{ backgroundColor: meta.badgeBg, color: meta.badgeText }}
                          >
                            {log.isGrandPrize ? '大奖' : meta.label}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                )
              ) : state.globalGrandLogs.length === 0 ? (
                <p className="rounded-[10px] bg-[#ebe3cf]/70 px-3 py-4 text-center text-[12px] text-[#5d6475]">
                  虚位以待，首位大奖得主也许就是您
                </p>
              ) : (
                <div className="space-y-1.5">
                  {state.globalGrandLogs.slice(0, 8).map((entry) => (
                    <div
                      key={entry.id}
                      className="flex items-center justify-between gap-2 rounded-[10px] border border-[rgba(186,56,44,0.25)] bg-[#fdf3ef] px-2.5 py-2 text-[12px]"
                    >
                      <span className="min-w-0 truncate text-[#232938]">
                        <b className="font-semibold">{entry.playerName}</b> 喜获{' '}
                        <b className="font-semibold text-[#8f251b]">{entry.label}</b>
                      </span>
                      <span className="shrink-0 text-[#5d6475] tabular-nums">
                        {formatTimeShort(entry.createdAt)}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </section>
        </div>
      </ScrollSheet>

      {/* 本次砸蛋收获弹层 */}
      <AnimatePresence>
        {lastResults ? (
          <motion.div
            key="egg-result-backdrop"
            role="dialog"
            aria-modal="true"
            aria-label="砸金蛋收获"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: reduceMotion ? 0.01 : 0.2 }}
            onClick={handleCloseResult}
            className="fixed inset-0 z-50 flex items-center justify-center bg-[rgba(14,8,12,0.72)] p-3 backdrop-blur-sm"
          >
            <motion.div
              initial={reduceMotion ? { opacity: 1 } : { opacity: 0, scale: 0.92, y: 12 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={reduceMotion ? { opacity: 0 } : { opacity: 0, scale: 0.94, y: 8 }}
              transition={{ duration: reduceMotion ? 0.01 : 0.24, ease: [0.22, 1, 0.36, 1] }}
              onClick={(event) => event.stopPropagation()}
              className="w-full max-w-[520px]"
            >
              <ScrollSheet
                title={`破壳得宝 · 共 ${lastResults.length} 份`}
                padding="md"
                headerActions={
                  <button
                    type="button"
                    aria-label="关闭收获弹窗"
                    onClick={handleCloseResult}
                    className={`inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-full text-[#4f3812] hover:bg-[#e5d9be] ${FOCUS_RING}`}
                  >
                    <X size={18} aria-hidden="true" />
                  </button>
                }
              >
                <div className="scroll-thin grid max-h-[260px] grid-cols-1 gap-2 overflow-y-auto pr-1 sm:grid-cols-2">
                  {lastResults.map((item, idx) => {
                    const meta = RARITY_META[item.rarity] ?? RARITY_META.common;
                    const displayQuality: ItemQuality = item.isGrandPrize ? 'GOD' : meta.quality;
                    return (
                      <div
                        key={`${item.poolItemId}-${idx}`}
                        className="flex flex-col gap-1.5 rounded-[12px] border p-2.5"
                        style={{
                          borderColor: meta.cardBorder,
                          backgroundColor: meta.cardBg,
                        }}
                      >
                        <div className="flex items-center justify-between gap-1">
                          <span className="truncate text-[13px] font-bold text-[#232938]">
                            {item.label}
                          </span>
                          <div className="flex shrink-0 items-center gap-1">
                            {item.pityTriggered ? (
                              <span className="rounded bg-[#c74636] px-1.5 py-0.5 text-[12px] font-semibold leading-none text-[#fbf8f0]">
                                保底
                              </span>
                            ) : null}
                            <span
                              className="rounded-full px-2 py-0.5 text-[12px] font-semibold leading-none"
                              style={{ backgroundColor: meta.badgeBg, color: meta.badgeText }}
                            >
                              {item.isGrandPrize ? '大奖' : meta.label}
                            </span>
                          </div>
                        </div>
                        <RewardIconRow
                          items={toRewardDisplayItems(
                            item.rewards,
                            displayQuality,
                            `result-${idx}-${item.poolItemId}`,
                          )}
                          size="sm"
                          tone="scroll"
                          maxVisible={4}
                        />
                      </div>
                    );
                  })}
                </div>
                <div className="mt-3 flex justify-end">
                  <SealButton
                    variant="primary"
                    onClick={handleCloseResult}
                    className="min-h-[48px] px-6 text-[14px]"
                  >
                    收下奖励
                  </SealButton>
                </div>
              </ScrollSheet>
            </motion.div>
          </motion.div>
        ) : null}
      </AnimatePresence>
    </div>
  );
}
