import { useCallback, useMemo, useState, type CSSProperties, type ReactNode } from 'react';
import { Box, Image as ImageIcon, Sparkles } from 'lucide-react';
import type { HeroVisualKind } from '@js/shared';
import type { HeroPortraitTier } from '../../assets/hero-visual-resolver';
import { FOCUS_RING } from '../lib/styles';
import { HeroVisualSlot } from './HeroVisualSlot';
import {
  SHOWCASE_DEFAULT_ORDER,
  buildHeroShowcasePlan,
  describeShowcaseRuntimeStatus,
  resolveShowcaseSelection,
  type HeroShowcasePlan,
  type ShowcaseMode,
  type ShowcaseRuntimeStatus,
  type ShowcaseSelection,
} from './hero-showcase';

const MODE_ICONS: Record<ShowcaseMode, typeof Sparkles> = {
  live2d: Sparkles,
  model3d: Box,
  portrait2d: ImageIcon,
};

export interface HeroVisualModeSwitchProps {
  plan: HeroShowcasePlan;
  value: ShowcaseMode | null;
  onChange: (mode: ShowcaseMode) => void;
  size?: 'sm' | 'md';
  /** 外部锁定（例如请求进行中），只禁用交互不改变可用性语义。 */
  locked?: boolean;
  className?: string;
}

/**
 * 同一展示槽的形态分段控件：仅对 registry/resolver 判定存在的模式可点，
 * 缺失模式保留按钮并置灰，附 title/aria-label 原因说明；最小触控高度 32/40px。
 */
export function HeroVisualModeSwitch({
  plan,
  value,
  onChange,
  size = 'md',
  locked = false,
  className = '',
}: HeroVisualModeSwitchProps) {
  const sizeClass =
    size === 'md'
      ? 'min-h-[44px] px-3 text-[14px]'
      : 'min-h-[44px] px-2 text-[12px]';
  return (
    <div
      role="group"
      aria-label="展示形态切换"
      data-testid="hero-visual-mode-switch"
      className={`inline-flex max-w-full flex-wrap items-center justify-center gap-1 rounded-xl border border-white/12 bg-ink-950/78 p-1 backdrop-blur-md ${className}`}
    >
      {plan.options.map((option) => {
        const active = value === option.mode;
        const unavailable = !option.available;
        const disabled = unavailable || locked;
        const Icon = MODE_ICONS[option.mode];
        return (
          <button
            key={option.mode}
            type="button"
            data-testid={`visual-mode-${option.mode}`}
            data-mode={option.mode}
            data-available={option.available ? 'true' : 'false'}
            aria-pressed={active}
            aria-label={
              option.available
                ? `切换为 ${option.label} 展示`
                : `${option.label} 暂不可用：${option.disabledReason ?? '暂无资产'}`
            }
            title={option.available ? `切换为 ${option.label} 展示` : option.disabledReason ?? '暂不可用'}
            disabled={disabled}
            onClick={() => {
              if (option.available && !locked) onChange(option.mode);
            }}
            className={`inline-flex shrink-0 items-center justify-center gap-1 whitespace-nowrap rounded-lg font-bold transition-colors ${sizeClass} ${FOCUS_RING} ${
              active
                ? 'bg-gold-300 text-ink-950 shadow-[0_0_14px_rgba(244,211,130,0.35)]'
                : unavailable
                  ? 'cursor-not-allowed text-mist-400/55 opacity-55'
                  : 'text-mist-200 hover:bg-white/10 hover:text-mist-50'
            }`}
          >
            <Icon size={size === 'md' ? 13 : 11} aria-hidden="true" />
            <span>{option.label}</span>
          </button>
        );
      })}
    </div>
  );
}

export interface HeroShowcaseSlotProps {
  heroId: string;
  tier: HeroPortraitTier;
  selection: ShowcaseSelection;
  alt?: string;
  className?: string;
  portraitClassName?: string;
  portraitStyle?: CSSProperties;
  onResolved?: (kind: HeroVisualKind | 'none') => void;
  /** 无任何可用形态时的占位内容；缺省显示通用占位。 */
  fallback?: ReactNode;
}

/**
 * 展示槽适配层：保持 HeroVisualSlot 既有契约（heroId/surface/tier/alt/onResolved），
 * 通过切换 surface 消费各模式的绑定；切换 hero/形态/阶位时用 key 重挂载以清除旧状态。
 */
export function HeroShowcaseSlot({
  heroId,
  tier,
  selection,
  alt,
  className,
  portraitClassName,
  portraitStyle,
  onResolved,
  fallback,
}: HeroShowcaseSlotProps) {
  if (!selection.mode || !selection.surface) {
    return (
      fallback ?? (
        <div
          data-testid="hero-showcase-unavailable"
          data-hero-id={heroId}
          className={
            className ?? 'flex h-full w-full flex-col items-center justify-center gap-1 px-3 text-center text-xs text-mist-300'
          }
        >
          <span className="rounded-full border border-gold-300/25 bg-ink-900/65 px-3 py-1 font-bold text-gold-100">
            {heroId}
          </span>
          <span>该武将暂无可展示形象</span>
        </div>
      )
    );
  }
  return (
    <HeroVisualSlot
      key={`${heroId}-${tier}-${selection.mode}-${selection.surface}`}
      heroId={heroId}
      surface={selection.surface}
      tier={tier}
      alt={alt}
      className={className}
      portraitClassName={portraitClassName}
      portraitStyle={portraitStyle}
      onResolved={onResolved}
    />
  );
}

export interface UseHeroShowcaseResult {
  plan: HeroShowcasePlan;
  selection: ShowcaseSelection;
  resolvedKind: HeroVisualKind | 'none' | null;
  status: ShowcaseRuntimeStatus;
  handleResolved: (kind: HeroVisualKind | 'none') => void;
}

/**
 * 面板共用 hook：构建选型计划、解析当前请求模式，并追踪槽位实际落地的 kind
 * （Live2D 运行时缺失时槽位会 onUnavailable 自动回退，这里给出真实回退文案）。
 */
export function useHeroShowcase(
  heroId: string,
  tier: HeroPortraitTier,
  requestedMode: ShowcaseMode | null,
  order: readonly ShowcaseMode[] = SHOWCASE_DEFAULT_ORDER,
): UseHeroShowcaseResult {
  const plan = useMemo(() => buildHeroShowcasePlan(heroId, tier), [heroId, tier]);
  const selection = useMemo(() => resolveShowcaseSelection(plan, requestedMode, order), [plan, requestedMode, order]);
  const selectionMode = selection.mode;
  const [resolvedState, setResolvedState] = useState<{
    heroId: string;
    tier: HeroPortraitTier;
    mode: ShowcaseMode | null;
    kind: HeroVisualKind | 'none';
  } | null>(null);
  const handleResolved = useCallback(
    (kind: HeroVisualKind | 'none') => {
      setResolvedState((prev) => {
        if (
          prev &&
          prev.heroId === heroId &&
          prev.tier === tier &&
          prev.mode === selectionMode &&
          prev.kind === kind
        ) {
          return prev;
        }
        return { heroId, tier, mode: selectionMode, kind };
      });
    },
    [heroId, tier, selectionMode],
  );
  const resolvedKind =
    resolvedState &&
    resolvedState.heroId === heroId &&
    resolvedState.tier === tier &&
    resolvedState.mode === selectionMode
      ? resolvedState.kind
      : null;
  const status = useMemo(
    () => describeShowcaseRuntimeStatus(selectionMode, resolvedKind),
    [selectionMode, resolvedKind],
  );
  return { plan, selection, resolvedKind, status, handleResolved };
}
