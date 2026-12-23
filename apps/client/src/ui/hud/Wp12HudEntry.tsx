import { BookOpen } from 'lucide-react';
import { useAuthStore } from '../../stores/auth-store';
import { useOnboardingStore } from '../../stores/onboarding-store';
import { useUiStore } from '../../stores/ui-store';
import { FOCUS_RING } from '../lib/styles';

/** 主城 HUD 入口：打开 WP12「珍宝图鉴 · 仙城指引」面板（未登录先去入籍）。 */
export function Wp12HudEntry({ className = '' }: { className?: string }) {
  const isAuthenticated = useAuthStore((state) => state.isAuthenticated);
  const openModal = useUiStore((state) => state.openModal);
  const isUnseen = useOnboardingStore((state) => state.unseenFeatures.includes('roster'));
  const markFeatureSeen = useOnboardingStore((state) => state.markFeatureSeen);

  const handleOpen = () => {
    if (!isAuthenticated) {
      openModal({ type: 'auth' });
      return;
    }
    markFeatureSeen('roster');
    openModal({ type: 'wp12', initialTab: 'codex' });
  };

  return (
    <button
      type="button"
      onClick={handleOpen}
      data-testid="open-wp12-content"
      aria-label="珍宝图鉴与仙城指引"
      className={`game-glass pointer-events-auto relative inline-flex min-h-[44px] items-center gap-1.5 rounded-md border-l-2 border-l-gold-300 px-2.5 py-1 font-display text-[12px] font-bold tracking-wide text-gold-200 transition-[border-color,transform] duration-150 hover:border-gold-200/70 active:scale-[0.98] motion-reduce:transition-none ${FOCUS_RING} ${className}`}
    >
      {isUnseen ? (
        <span
          data-testid="wp12-entry-new-badge"
          className="pointer-events-none absolute -right-1.5 -top-1.5 rounded-full bg-cinnabar-500 px-1.5 py-0.5 text-[11px] font-bold leading-none tracking-wider text-white ring-1 ring-ink-950"
        >
          NEW
        </span>
      ) : null}
      <BookOpen size={13} strokeWidth={2.2} aria-hidden="true" />
      <span>图鉴 · 指引</span>
    </button>
  );
}
