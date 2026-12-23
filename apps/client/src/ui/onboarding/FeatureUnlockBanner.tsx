import { motion } from 'framer-motion';
import { Compass, Sparkles } from 'lucide-react';
import { resolvePublicAssetUrl } from '../../net/endpoints';
import { useOnboardingStore } from '../../stores/onboarding-store';
import { GameplayIcon } from '../hud/GameplayIcon';
import { FOCUS_RING } from '../lib/styles';
import { getFeatureUnlockMeta } from './guide-scripts';

export interface FeatureUnlockBannerProps {
  /** 可选受控属性（供测试直接渲染验证） */
  feature?: string | null;
  onAck?: (goNow: boolean) => void;
}

/**
 * Phase 9.6 WP4 阶段 1：新玩法解锁庆典弹窗。
 * 严格兼容 Android WebView 110 CSS（不使用 color-mix / :has() / dvh）。
 */
export function FeatureUnlockBanner({
  feature: controlledFeature,
  onAck,
}: FeatureUnlockBannerProps = {}) {
  const storeFeature = useOnboardingStore((state) => state.activeUnlockFeature);
  const storeAck = useOnboardingStore((state) => state.ackActiveUnlock);

  const activeFeature = controlledFeature !== undefined ? controlledFeature : storeFeature;
  const meta = activeFeature ? getFeatureUnlockMeta(activeFeature) : null;
  if (!activeFeature || !meta) return null;

  const handleAck = (goNow: boolean) => {
    if (onAck) onAck(goNow);
    else storeAck(goNow);
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`新玩法开启：${meta.title}`}
      data-testid="feature-unlock-banner"
      data-unlock-feature={meta.feature}
      className="pointer-events-auto fixed inset-0 z-50 flex items-center justify-center p-4"
      style={{ backgroundColor: 'rgba(5, 9, 18, 0.76)' }}
    >
      <motion.div
        initial={{ opacity: 0, scale: 0.9, y: 12 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        transition={{ duration: 0.24, ease: [0.22, 1, 0.36, 1] }}
        className="relative flex w-full max-w-[360px] flex-col items-center overflow-hidden rounded-2xl border border-gold-300/45 bg-ink-950/95 px-5 py-5 text-center shadow-[0_20px_56px_rgba(0,0,0,0.65)]"
      >
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -top-12 left-1/2 h-40 w-40 -translate-x-1/2 rounded-full"
          style={{
            background:
              'radial-gradient(circle, rgba(242, 198, 109, 0.32) 0%, rgba(242, 198, 109, 0) 70%)',
          }}
        />

        <span className="relative mb-2 inline-flex items-center gap-1 rounded-full border border-gold-300/40 bg-gold-300/15 px-3 py-0.5 text-[11px] font-semibold tracking-wider text-gold-200">
          <Sparkles size={12} aria-hidden="true" />
          新玩法开启
        </span>

        <div className="relative my-2 flex items-center justify-center">
          <GameplayIcon
            asset={resolvePublicAssetUrl(meta.iconAsset)}
            fallbackIcon={Compass}
            label={meta.title}
            size={64}
            tone={meta.tone}
            className="rounded-2xl shadow-[0_0_24px_rgba(242,198,109,0.35)]"
          />
        </div>

        <h2 className="font-display text-[20px] font-bold tracking-wide text-gold-100">
          {meta.title}
        </h2>
        <p className="mt-0.5 text-[12px] font-medium text-gold-300/90">{meta.subtitle}</p>
        <p className="mt-2.5 text-[12px] leading-relaxed text-mist-200/90">{meta.benefit}</p>

        <div className="mt-4 flex w-full items-center gap-2.5">
          <button
            type="button"
            data-testid="unlock-banner-later"
            onClick={() => handleAck(false)}
            className={`min-h-[40px] flex-1 rounded-xl border border-mist-200/20 bg-ink-900/80 px-3 text-[13px] font-medium text-mist-200 transition-colors hover:bg-ink-800/90 ${FOCUS_RING}`}
          >
            稍后再看
          </button>
          <button
            type="button"
            data-testid="unlock-banner-go"
            onClick={() => handleAck(true)}
            className={`min-h-[40px] flex-1 rounded-xl border border-gold-200/70 bg-gradient-to-b from-gold-300 to-gold-500 px-3 text-[13px] font-bold text-ink-950 shadow-[0_6px_18px_rgba(242,198,109,0.3)] transition-opacity hover:opacity-95 ${FOCUS_RING}`}
          >
            立即前往体验
          </button>
        </div>
      </motion.div>
    </div>
  );
}
