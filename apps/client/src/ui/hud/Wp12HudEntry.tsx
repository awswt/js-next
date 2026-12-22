import { BookOpen } from 'lucide-react';
import { useAuthStore } from '../../stores/auth-store';
import { useUiStore } from '../../stores/ui-store';
import { FOCUS_RING } from '../lib/styles';

/** 主城 HUD 入口：打开 WP12「珍宝图鉴 · 仙城指引」面板（未登录先去入籍）。 */
export function Wp12HudEntry({ className = '' }: { className?: string }) {
  const isAuthenticated = useAuthStore((state) => state.isAuthenticated);
  const openModal = useUiStore((state) => state.openModal);

  const handleOpen = () => {
    if (!isAuthenticated) {
      openModal({ type: 'auth' });
      return;
    }
    openModal({ type: 'wp12', initialTab: 'codex' });
  };

  return (
    <button
      type="button"
      onClick={handleOpen}
      data-testid="open-wp12-content"
      aria-label="珍宝图鉴与仙城指引"
      className={`game-glass pointer-events-auto inline-flex min-h-[44px] items-center gap-1.5 rounded-md border-l-2 border-l-gold-300 px-2.5 py-1 font-display text-[12px] font-bold tracking-wide text-gold-200 transition-[border-color,transform] duration-150 hover:border-gold-200/70 active:scale-[0.98] motion-reduce:transition-none ${FOCUS_RING} ${className}`}
    >
      <BookOpen size={13} strokeWidth={2.2} aria-hidden="true" />
      <span>图鉴 · 指引</span>
    </button>
  );
}
