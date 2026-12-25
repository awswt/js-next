import { useCallback, useRef, useState, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react';
import { useReducedMotion } from 'framer-motion';
import { resolvePublicAssetUrl } from '../../net/endpoints';

export interface ParallaxStageProps {
  /** 远景底图 URL（如 `/assets/ui/redesign/mall/mall_hero_scene.webp`）。 */
  sceneSrc?: string;
  /** 中景透明层 URL。 */
  midSrc?: string;
  /** 近景框景透明层 URL。 */
  nearSrc?: string;
  /** 无图或加载失败时使用的 CSS 氛围渐变降级底色。 */
  fallbackGradient?: string;
  /** 前景叠加内容（标题、操作按钮、立绘等）。 */
  children?: ReactNode;
  /** 夹在中景与近景之间的内容（实现 Z 轴夹层景深）。 */
  betweenContent?: ReactNode;
  /** 是否开启指针微动视差（移动端粗指针与减少动态效果自动禁用）。 */
  interactive?: boolean;
  /** 视差位移强度（px）。 */
  intensity?: number;
  className?: string;
  ariaLabel?: string;
}

const DEFAULT_FALLBACK =
  'radial-gradient(ellipse 85% 68% at 72% 40%, rgba(242, 213, 143, 0.24), transparent 62%), linear-gradient(135deg, #1b2a47 0%, #24385c 48%, #3c342f 100%)';

/**
 * 三平面 2.5D 视差舞台（z-scene / z-mid / z-near）。
 * - 任一层图片未就绪或加载失败时自动隐藏该 `<img>`，保持渐变氛围底完整无裂图；
 * - 尊重 `prefers-reduced-motion` 与粗指针设备（仅在精细指针设备启用微幅位移）。
 */
export function ParallaxStage({
  sceneSrc,
  midSrc,
  nearSrc,
  fallbackGradient = DEFAULT_FALLBACK,
  betweenContent,
  children,
  interactive = true,
  intensity = 10,
  className = '',
  ariaLabel,
}: ParallaxStageProps) {
  const reduceMotion = useReducedMotion();
  const stageRef = useRef<HTMLDivElement>(null);
  const [offset, setOffset] = useState({ x: 0, y: 0 });
  const [sceneFailed, setSceneFailed] = useState(false);
  const [midFailed, setMidFailed] = useState(false);
  const [nearFailed, setNearFailed] = useState(false);

  const allowMotion = interactive && !reduceMotion;

  const handlePointerMove = useCallback(
    (event: ReactPointerEvent<HTMLDivElement>) => {
      if (!allowMotion || event.pointerType === 'touch') return;
      const el = stageRef.current;
      if (!el) return;
      const rect = el.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;
      const nx = (event.clientX - rect.left) / rect.width - 0.5;
      const ny = (event.clientY - rect.top) / rect.height - 0.5;
      setOffset({ x: Math.max(-0.5, Math.min(0.5, nx)), y: Math.max(-0.5, Math.min(0.5, ny)) });
    },
    [allowMotion],
  );

  const handlePointerLeave = useCallback(() => {
    setOffset({ x: 0, y: 0 });
  }, []);

  const sceneShiftX = allowMotion ? offset.x * intensity * -0.45 : 0;
  const sceneShiftY = allowMotion ? offset.y * intensity * -0.35 : 0;
  const midShiftX = allowMotion ? offset.x * intensity * 0.9 : 0;
  const midShiftY = allowMotion ? offset.y * intensity * 0.65 : 0;
  const nearShiftX = allowMotion ? offset.x * intensity * -1.8 : 0;
  const nearShiftY = allowMotion ? offset.y * intensity * -1.1 : 0;

  return (
    <div
      ref={stageRef}
      role={ariaLabel ? 'region' : undefined}
      aria-label={ariaLabel}
      onPointerMove={handlePointerMove}
      onPointerLeave={handlePointerLeave}
      className={`parallax-stage relative min-w-0 overflow-hidden ${className}`}
      style={{ backgroundImage: fallbackGradient }}
    >
      {/* 远景层 z-scene */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-[-4%] z-[1] transition-transform duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none"
        style={{
          transform: `translate3d(${sceneShiftX.toFixed(1)}px, ${sceneShiftY.toFixed(1)}px, 0) scale(1.04)`,
        }}
      >
        {sceneSrc && !sceneFailed ? (
          <img
            src={resolvePublicAssetUrl(sceneSrc)}
            alt=""
            draggable={false}
            onError={() => setSceneFailed(true)}
            className="h-full w-full select-none object-cover"
          />
        ) : (
          <div className="h-full w-full opacity-55" style={{ backgroundImage: 'radial-gradient(circle at 24% 20%, rgba(255,244,214,0.28), transparent 44%), radial-gradient(circle at 80% 78%, rgba(95,213,188,0.18), transparent 48%)' }} />
        )}
      </div>

      {/* 中景透明层 z-mid */}
      {midSrc && !midFailed ? (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-[-4%] z-[2] transition-transform duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none"
          style={{
            transform: `translate3d(${midShiftX.toFixed(1)}px, ${midShiftY.toFixed(1)}px, 0) scale(1.02)`,
          }}
        >
          <img
            src={resolvePublicAssetUrl(midSrc)}
            alt=""
            draggable={false}
            onError={() => setMidFailed(true)}
            className="h-full w-full select-none object-cover"
          />
        </div>
      ) : null}

      {/* Z 轴夹层内容（如主推标题 / 立绘），绝对定位叠加，避免把前景交互层顶出可视区 */}
      {betweenContent ? (
        <div className="pointer-events-none absolute inset-0 z-[3] min-w-0">{betweenContent}</div>
      ) : null}

      {/* 近景框景透明层 z-near */}
      {nearSrc && !nearFailed ? (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-[-5%] z-[4] transition-transform duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none"
          style={{
            transform: `translate3d(${nearShiftX.toFixed(1)}px, ${nearShiftY.toFixed(1)}px, 0) scale(1.04)`,
          }}
        >
          <img
            src={resolvePublicAssetUrl(nearSrc)}
            alt=""
            draggable={false}
            onError={() => setNearFailed(true)}
            className="h-full w-full select-none object-cover"
          />
        </div>
      ) : null}

      {/* 交互前景层 */}
      {children ? <div className="relative z-[5] h-full w-full min-w-0">{children}</div> : null}
    </div>
  );
}
