import { AnimatePresence, motion } from 'framer-motion';
import { CircleCheckBig, Gift, Info, TriangleAlert, X } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { useUiStore } from '../../stores/ui-store';
import type { ToastTone } from '../../stores/ui-store';
import { FOCUS_RING } from '../lib/styles';

interface ToneStyle {
  icon: LucideIcon;
  iconClass: string;
  borderClass: string;
  accentClass: string;
}

const TONE_STYLES: Record<ToastTone, ToneStyle> = {
  success: {
    icon: CircleCheckBig,
    iconClass: 'text-jade-300',
    borderClass: 'border-jade-400/40',
    accentClass: 'bg-jade-300',
  },
  error: {
    icon: TriangleAlert,
    iconClass: 'text-cinnabar-400',
    borderClass: 'border-cinnabar-500/50',
    accentClass: 'bg-cinnabar-500',
  },
  info: {
    icon: Info,
    iconClass: 'text-[#9fd5e6]',
    borderClass: 'border-[#7eb6c9]/45',
    accentClass: 'bg-[#8fc9dd]',
  },
  reward: {
    icon: Gift,
    iconClass: 'text-gold-300',
    borderClass: 'border-gold-300/60',
    accentClass: 'bg-gold-300',
  },
};

export function ToastViewport() {
  const toasts = useUiStore((state) => state.toasts);
  const dismissToast = useUiStore((state) => state.dismissToast);
  const visibleToasts = toasts.slice(-3);

  return (
    <div
      role="region"
      aria-label="提示消息"
      aria-live="polite"
      className="pointer-events-none fixed inset-x-0 z-[100] flex flex-col items-center gap-1.5 px-3"
      style={{ top: 'calc(env(safe-area-inset-top, 0px) + 4.25rem)' }}
    >
      <AnimatePresence initial={false}>
        {visibleToasts.map((toast) => {
          const tone = TONE_STYLES[toast.tone];
          const Icon = tone.icon;
          return (
            <motion.button
              key={toast.id}
              type="button"
              layout
              onClick={() => dismissToast(toast.id)}
              aria-label={`${toast.title}${toast.message ? `：${toast.message}` : ''}，点击关闭`}
              initial={{ opacity: 0, y: -14, scale: 0.96 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: -10, scale: 0.95 }}
              transition={{ type: 'spring', stiffness: 420, damping: 30, mass: 0.75 }}
              className={`glass-card-strong pointer-events-auto relative flex min-h-[48px] w-full max-w-[min(92vw,420px)] items-start gap-2.5 overflow-hidden rounded-2xl border py-2.5 pl-4 pr-3 text-left shadow-2xl ${tone.borderClass} ${FOCUS_RING}`}
            >
              <span
                aria-hidden="true"
                className={`absolute inset-y-2 left-0 w-0.5 rounded-full ${tone.accentClass}`}
              />
              <Icon
                size={18}
                strokeWidth={1.9}
                aria-hidden="true"
                className={`mt-0.5 shrink-0 ${tone.iconClass}`}
              />
              <span className="min-w-0 flex-1">
                <span className="block text-xs font-semibold leading-snug text-mist-100 sm:text-sm">
                  {toast.title}
                </span>
                {toast.message ? (
                  <span className="mt-0.5 block break-words text-[11px] leading-snug text-mist-300 sm:text-xs">
                    {toast.message}
                  </span>
                ) : null}
              </span>
              <X
                size={14}
                strokeWidth={2}
                aria-hidden="true"
                className="mt-0.5 shrink-0 text-mist-500"
              />
            </motion.button>
          );
        })}
      </AnimatePresence>
    </div>
  );
}
