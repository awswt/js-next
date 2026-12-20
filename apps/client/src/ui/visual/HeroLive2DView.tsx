import { useEffect, useRef } from 'react';
import type { HeroLive2DBinding } from '@js/shared';
import {
  mountHeroLive2D,
  type HeroLive2DMountHandle,
} from '../../assets/hero-live2d-runtime';
import { resolvePublicAssetUrl } from '../../net/endpoints';

interface HeroLive2DViewProps {
  heroId: string;
  binding: HeroLive2DBinding;
  className?: string;
  /** 渲染器未注册、加载失败或挂载抛错时触发；上层据此降级到下一视觉形态。 */
  onUnavailable?: (reason: string) => void;
}

/**
 * Live2D 可缺席宿主组件：只负责把挂载任务交给已注册的运行时适配器。
 * 未注册适配器时立即回报 unavailable，绝不阻塞父级渲染或游戏主流程。
 */
export function HeroLive2DView({ heroId, binding, className, onUnavailable }: HeroLive2DViewProps) {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const onUnavailableRef = useRef(onUnavailable);
  onUnavailableRef.current = onUnavailable;
  const fitScale = binding.fit?.scale;
  const fitOffsetX = binding.fit?.offsetX;
  const fitOffsetY = binding.fit?.offsetY;

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    let disposed = false;
    let handle: HeroLive2DMountHandle | null = null;
    host.dataset.heroLive2dState = 'mounting';

    void mountHeroLive2D(host, {
      runtime: binding.runtime,
      entry: resolvePublicAssetUrl(binding.entry),
      ...(binding.fit ? { fit: { scale: fitScale, offsetX: fitOffsetX, offsetY: fitOffsetY } } : {}),
    }).then((result) => {
      if (disposed) {
        if (result.ok) result.handle.destroy();
        return;
      }
      if (result.ok) {
        handle = result.handle;
        host.dataset.heroLive2dState = 'ready';
        return;
      }
      host.dataset.heroLive2dState = 'unavailable';
      onUnavailableRef.current?.(result.reason);
    });

    return () => {
      disposed = true;
      handle?.destroy();
      handle = null;
      host.dataset.heroLive2dState = 'disposed';
    };
  }, [binding.runtime, binding.entry, binding.fit, fitScale, fitOffsetX, fitOffsetY]);

  return (
    <div
      ref={hostRef}
      className={className ?? 'h-full w-full'}
      data-testid="hero-live2d-view"
      data-hero-id={heroId}
      data-live2d-runtime={binding.runtime}
    />
  );
}
