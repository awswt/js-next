import { useEffect, useMemo } from 'react';
import { motion } from 'framer-motion';
import { Compass } from 'lucide-react';
import { resolvePublicAssetUrl } from '../../net/endpoints';
import { useOnboardingStore } from '../../stores/onboarding-store';
import { GameplayIcon } from '../hud/GameplayIcon';
import { getFeatureUnlockMeta } from './guide-scripts';

const FLY_DURATION_MS = 480;

/**
 * Phase 9.6 WP4 阶段 2：解锁图标 480ms 弧线飞入目标入口槽位动效。
 * 无论目标 DOM 是否已渲染或是否开启减少动画，均通过 550ms 兜底定时器保证必结束、不卡死。
 */
export function UnlockFlyToSlot() {
  const flyIn = useOnboardingStore((state) => state.flyIn);
  const finishFlyIn = useOnboardingStore((state) => state.finishFlyIn);

  useEffect(() => {
    if (!flyIn) return;
    const timer = window.setTimeout(() => {
      finishFlyIn();
    }, FLY_DURATION_MS + 70);
    return () => window.clearTimeout(timer);
  }, [flyIn, finishFlyIn]);

  const coords = useMemo(() => {
    if (!flyIn || typeof window === 'undefined') {
      return { startX: 320, startY: 180, endX: 590, endY: 180 };
    }
    const startX = Math.round(window.innerWidth / 2);
    const startY = Math.round(window.innerHeight / 2);
    const el = document.querySelector(`[data-guide-target="${flyIn.target}"]`);
    if (el) {
      const rect = el.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        return {
          startX,
          startY,
          endX: Math.round(rect.left + rect.width / 2),
          endY: Math.round(rect.top + rect.height / 2),
        };
      }
    }
    return {
      startX,
      startY,
      endX: Math.max(40, window.innerWidth - 48),
      endY: Math.round(window.innerHeight * 0.5),
    };
  }, [flyIn]);

  if (!flyIn) return null;
  const meta = getFeatureUnlockMeta(flyIn.feature);
  if (!meta) return null;

  const midX = Math.round((coords.startX + coords.endX) / 2);
  const midY = Math.max(24, Math.min(coords.startY, coords.endY) - 48);

  return (
    <div
      aria-hidden="true"
      data-testid="unlock-fly-to-slot"
      className="pointer-events-none fixed inset-0 z-50"
    >
      <motion.div
        initial={{
          x: coords.startX - 28,
          y: coords.startY - 28,
          scale: 1.15,
          opacity: 1,
        }}
        animate={{
          x: [coords.startX - 28, midX - 28, coords.endX - 28],
          y: [coords.startY - 28, midY - 28, coords.endY - 28],
          scale: [1.15, 0.9, 0.52],
          opacity: [1, 0.95, 0.2],
        }}
        transition={{
          duration: FLY_DURATION_MS / 1000,
          ease: [0.22, 1, 0.36, 1],
        }}
        className="fixed left-0 top-0"
      >
        <GameplayIcon
          asset={resolvePublicAssetUrl(meta.iconAsset)}
          fallbackIcon={Compass}
          label={meta.title}
          size={56}
          tone={meta.tone}
          className="rounded-2xl shadow-[0_0_24px_rgba(242,198,109,0.55)]"
        />
      </motion.div>
    </div>
  );
}
