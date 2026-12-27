import type { ReactNode } from 'react';
import { ArrowLeft, X } from 'lucide-react';
import { FOCUS_RING } from '../lib/styles';

export interface StageTab {
  key: string;
  label: string;
  badge?: string | number;
  testId?: string;
}

export interface StageShellProps {
  title: string;
  subtitle?: string;
  tabs?: readonly StageTab[];
  activeTab?: string;
  onTabChange?: (key: string) => void;
  onBack?: () => void;
  onClose?: () => void;
  resources?: ReactNode;
  actions?: ReactNode;
  children: ReactNode;
  className?: string;
  contentClassName?: string;
  ariaLabel?: string;
}

const ICON_BUTTON =
  `pointer-events-auto inline-flex h-[48px] w-[48px] shrink-0 items-center justify-center rounded-full text-mist-100 hover:bg-white/8 hover:text-gold-100 active:scale-[0.96] motion-reduce:active:scale-100 ${FOCUS_RING}`;

export function StageShell({
  title,
  subtitle,
  tabs,
  activeTab,
  onTabChange,
  onBack,
  onClose,
  resources,
  actions,
  children,
  className = '',
  contentClassName = '',
  ariaLabel,
}: StageShellProps) {
  return (
    <section
      aria-label={ariaLabel ?? title}
      className={`hud-safe pointer-events-auto relative flex h-full min-h-0 w-full min-w-0 flex-col overflow-hidden bg-[radial-gradient(ellipse_78%_48%_at_50%_0%,rgba(28,42,72,0.92),rgba(10,16,28,0.95)_66%)] text-mist-100 backdrop-blur-md select-none ${className}`}
    >
      <header className="relative z-20 flex min-h-[56px] shrink-0 items-center gap-1.5 bg-gradient-to-b from-ink-950/42 via-ink-950/14 to-transparent px-2 py-1 after:pointer-events-none after:absolute after:inset-x-4 after:bottom-0 after:h-px after:bg-gradient-to-r after:from-transparent after:via-gold-300/35 after:to-transparent sm:gap-2.5 sm:px-3">
        {onBack ? (
          <button
            type="button"
            onClick={() => onBack()}
            aria-label={`返回${title}`}
            title={`返回${title}`}
            className={ICON_BUTTON}
          >
            <ArrowLeft size={20} strokeWidth={2} aria-hidden="true" />
          </button>
        ) : null}

        <div className="flex min-w-0 shrink items-center gap-1.5 pr-0.5 sm:gap-2 sm:pr-1 lg:shrink-0">
          <span aria-hidden="true" className="liyue-diamond shrink-0" />
          <div className="min-w-0">
            <h2 className="gold-text truncate font-display text-[15px] font-semibold leading-tight tracking-wide sm:text-[16px] lg:text-[20px]">
              {title}
            </h2>
            {subtitle ? (
              <p className="hidden truncate text-[12px] leading-snug text-mist-300 xl:block">
                {subtitle}
              </p>
            ) : null}
          </div>
        </div>

        {tabs && tabs.length > 0 ? (
          <nav
            aria-label={`${title}页签`}
            className="scrollbar-none flex min-w-0 flex-1 items-center gap-0.5 overflow-x-auto px-0.5 sm:px-1"
          >
            {tabs.map((tab) => {
              const active = tab.key === activeTab;
              return (
                <button
                  key={tab.key}
                  type="button"
                  data-testid={tab.testId}
                  onClick={() => onTabChange?.(tab.key)}
                  aria-current={active ? 'page' : undefined}
                  className={`relative inline-flex min-h-[44px] shrink-0 items-center gap-1 whitespace-nowrap px-2 text-[13px] font-medium transition-[color,background-color] duration-180 ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none sm:px-2.5 lg:gap-1.5 lg:px-3 lg:text-[14px] ${
                    active ? 'text-gold-100' : 'text-mist-300 hover:bg-white/5 hover:text-mist-100'
                  } ${FOCUS_RING}`}
                >
                  <span>{tab.label}</span>
                  {tab.badge !== undefined && tab.badge !== 0 ? (
                    <span className="min-w-4 text-center text-[12px] tabular-nums text-gold-200/90">
                      {tab.badge}
                    </span>
                  ) : null}
                  {active ? (
                    <span
                      aria-hidden="true"
                      className="absolute inset-x-2 bottom-0 h-0.5 rounded-full bg-gold-300 shadow-[0_0_10px_rgba(242,213,143,0.72)]"
                    />
                  ) : null}
                </button>
              );
            })}
          </nav>
        ) : (
          <div className="min-w-0 flex-1" aria-hidden="true" />
        )}

        {resources ? (
          <div
            className={`hidden min-w-0 max-w-[34vw] shrink items-center justify-end overflow-x-auto scrollbar-none ${
              tabs && tabs.length > 0 ? 'lg:flex' : 'sm:flex'
            }`}
          >
            {resources}
          </div>
        ) : null}

        {actions ? (
          <div className="flex min-w-0 max-w-[48%] shrink items-center justify-end gap-1 overflow-x-auto scrollbar-none">
            {actions}
          </div>
        ) : null}

        {onClose ? (
          <button
            type="button"
            onClick={() => onClose()}
            aria-label={`关闭${title}`}
            title={`关闭${title}`}
            className={ICON_BUTTON}
          >
            <X size={20} strokeWidth={2.2} aria-hidden="true" />
          </button>
        ) : null}
      </header>

      <div
        className={`relative z-10 min-h-0 min-w-0 flex-1 overflow-hidden ${contentClassName}`}
      >
        {children}
      </div>
    </section>
  );
}
