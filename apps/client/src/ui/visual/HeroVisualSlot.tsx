import { useEffect, useState, type CSSProperties } from 'react';
import type { HeroVisualKind, HeroVisualSurface } from '@js/shared';
import { getHeroVisualEntry } from '../../assets/hero-visual-registry';
import { resolveHeroVisual, type HeroPortraitTier } from '../../assets/hero-visual-resolver';
import { resolvePublicAssetUrl } from '../../net/endpoints';
import { HeroPreview3D } from '../phase5/HeroPreview3D';
import { HeroLive2DView } from './HeroLive2DView';

interface HeroVisualSlotProps {
  heroId: string;
  surface?: HeroVisualSurface;
  tier?: HeroPortraitTier;
  className?: string;
  alt?: string;
  /** 2D 立绘的附加样式；舞台用 object-contain，名册卡片默认 object-cover。 */
  portraitClassName?: string;
  portraitStyle?: CSSProperties;
  /** 当前实际渲染的形态（用于父级切换操作提示/测试断言）。 */
  onResolved?: (kind: HeroVisualKind | 'none') => void;
}

/**
 * 通用武将视觉插槽：按 data/tables 策略依次尝试 Live2D → 3D → 2D 静态立绘。
 * 任一运行器缺席/加载失败时自动屏蔽该形态并重解析；全部缺席时展示文字占位，不抛异常。
 */
export function HeroVisualSlot({
  heroId,
  surface = 'portrait',
  tier = 'tier1',
  className,
  alt,
  portraitClassName,
  portraitStyle,
  onResolved,
}: HeroVisualSlotProps) {
  const [unavailableKinds, setUnavailableKinds] = useState<HeroVisualKind[]>([]);

  useEffect(() => {
    setUnavailableKinds([]);
  }, [heroId, surface, tier]);

  const entry = getHeroVisualEntry(heroId);
  const selection = resolveHeroVisual(entry, { surface, tier, unavailableKinds });

  useEffect(() => {
    onResolved?.(selection.kind);
  }, [onResolved, selection.kind]);

  const markUnavailable = (kind: HeroVisualKind) => (reason: string) => {
    console.warn(`[HeroVisualSlot] ${heroId} 的 ${kind} 视觉不可用，自动降级：${reason}`);
    setUnavailableKinds((prev) => (prev.includes(kind) ? prev : [...prev, kind]));
  };
  const defaultPortraitClass =
    surface === 'stage' || surface === 'model'
      ? 'h-full w-full object-contain'
      : 'h-full w-full object-cover object-top';

  return (
    <div
      className={className ?? 'h-full w-full'}
      data-testid="hero-visual-slot"
      data-hero-id={heroId}
      data-visual-surface={surface}
      data-visual-kind={selection.kind}
    >
      {selection.kind === 'live2d' ? (
        <HeroLive2DView
          heroId={heroId}
          binding={selection.binding}
          className="h-full w-full"
          onUnavailable={markUnavailable('live2d')}
        />
      ) : null}
      {selection.kind === 'model3d' ? (
        <HeroPreview3D
          templateId={heroId}
          className="h-full w-full"
          onUnavailable={markUnavailable('model3d')}
        />
      ) : null}
      {selection.kind === 'portrait2d' ? (
        <img
          src={resolvePublicAssetUrl(selection.url)}
          alt={alt ?? `${heroId} 立绘`}
          className={portraitClassName ?? defaultPortraitClass}
          style={portraitStyle}
          loading="lazy"
          decoding="async"
          draggable={false}
          onError={() => markUnavailable('portrait2d')('portrait-load-failed')}
        />
      ) : null}
      {selection.kind === 'none' ? (
        <div
          className="flex h-full w-full flex-col items-center justify-center gap-1 px-3 text-center text-xs text-mist-300"
          data-testid="hero-visual-placeholder"
        >
          <span className="rounded-full border border-gold-300/25 bg-ink-900/65 px-3 py-1 text-gold-100">
            {heroId}
          </span>
          <span>立绘制作中</span>
        </div>
      ) : null}
    </div>
  );
}
