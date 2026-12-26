import { useEffect, useId, useRef, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { X } from 'lucide-react';
import { FOCUS_RING } from '../lib/styles';

const FOCUSABLE_SELECTOR = [
  'a[href]',
  'button:not([disabled])',
  'textarea:not([disabled])',
  'input:not([disabled])',
  'select:not([disabled])',
  '[tabindex]:not([tabindex="-1"])',
].join(',');

const openDrawerStack: string[] = [];

function getFocusableElements(container: HTMLElement): HTMLElement[] {
  return Array.from(container.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)).filter(
    (element) => element.getClientRects().length > 0 && !element.hasAttribute('inert'),
  );
}

export interface FloatingDrawerProps {
  open: boolean;
  side: 'left' | 'right';
  title: string;
  subtitle?: string;
  onClose: () => void;
  children: ReactNode;
  footer?: ReactNode;
  width?: 280 | 320 | 340 | 360 | 420 | 560 | 620;
  className?: string;
  bodyClassName?: string;
}

export function FloatingDrawer({
  open,
  side,
  title,
  subtitle,
  onClose,
  children,
  footer,
  width = 340,
  className = '',
  bodyClassName = '',
}: FloatingDrawerProps) {
  const titleId = useId();
  const panelRef = useRef<HTMLDivElement>(null);
  const onCloseRef = useRef(onClose);
  const drawerId = useId();
  const reduceMotion = useReducedMotion();

  onCloseRef.current = onClose;

  useEffect(() => {
    if (!open) return;

    const previouslyFocused =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    openDrawerStack.push(drawerId);

    const focusFrame = window.requestAnimationFrame(() => {
      const panel = panelRef.current;
      if (!panel) return;
      const focusTarget = getFocusableElements(panel)[0] ?? panel;
      focusTarget.focus();
    });

    const handleKeyDown = (event: KeyboardEvent) => {
      if (openDrawerStack[openDrawerStack.length - 1] !== drawerId) return;
      if (event.isComposing || event.defaultPrevented) return;

      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        event.stopImmediatePropagation();
        onCloseRef.current();
        return;
      }

      if (event.key !== 'Tab') return;
      const panel = panelRef.current;
      if (!panel) return;

      const focusable = getFocusableElements(panel);
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (!first || !last) {
        event.preventDefault();
        panel.focus();
        return;
      }

      const activeElement = document.activeElement;
      const focusOutside = !(activeElement instanceof Node) || !panel.contains(activeElement);
      if (event.shiftKey && (focusOutside || activeElement === first)) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && (focusOutside || activeElement === last)) {
        event.preventDefault();
        first.focus();
      }
    };

    window.addEventListener('keydown', handleKeyDown, true);
    return () => {
      window.cancelAnimationFrame(focusFrame);
      window.removeEventListener('keydown', handleKeyDown, true);
      const stackIndex = openDrawerStack.lastIndexOf(drawerId);
      if (stackIndex >= 0) openDrawerStack.splice(stackIndex, 1);
      const activeEl = document.activeElement;
      const focusInsideDrawer =
        activeEl === null ||
        activeEl === document.body ||
        (panelRef.current !== null && activeEl instanceof Node && panelRef.current.contains(activeEl));
      if (focusInsideDrawer && previouslyFocused?.isConnected) {
        previouslyFocused.focus();
      }
    };
  }, [drawerId, open]);

  const edgeClass = side === 'right' ? 'right-0 after:left-0' : 'left-0 after:right-0';
  const hiddenOffset = side === 'right' ? '100%' : '-100%';

  const drawerContent = (
    <AnimatePresence>
      {open ? (
        <div className="pointer-events-auto fixed inset-0 z-[80]">
          <motion.div
            aria-hidden="true"
            className="absolute inset-0 bg-ink-950/38 backdrop-blur-[6px]"
            initial={reduceMotion ? false : { opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{
              duration: reduceMotion ? 0 : 0.18,
              ease: [0.22, 1, 0.36, 1],
            }}
            onClick={() => onClose()}
          />

          <motion.div
            ref={panelRef}
            role="dialog"
            aria-modal="true"
            aria-labelledby={titleId}
            tabIndex={-1}
            className={`absolute inset-y-0 flex max-h-[100dvh] min-h-0 flex-col overflow-hidden bg-[linear-gradient(160deg,rgba(18,29,48,0.88)_0%,rgba(10,17,32,0.94)_100%)] text-mist-100 shadow-2xl outline-none backdrop-blur-xl after:pointer-events-none after:absolute after:inset-y-0 after:w-px after:bg-gradient-to-b after:from-transparent after:via-gold-200/85 after:to-transparent ${edgeClass} ${className}`}
            style={{ width, maxWidth: width >= 560 ? '92vw' : 'calc(100vw - 44px)' }}
            initial={reduceMotion ? false : { x: hiddenOffset, opacity: 0.65 }}
            animate={{ x: 0, opacity: 1 }}
            exit={reduceMotion ? { opacity: 1 } : { x: hiddenOffset, opacity: 0 }}
            transition={{
              duration: reduceMotion ? 0 : 0.18,
              ease: [0.22, 1, 0.36, 1],
            }}
          >
            <div className="hud-safe flex h-full min-h-0 flex-col">
              <header className="relative flex shrink-0 items-center gap-3 px-4 pb-3 pt-2 after:pointer-events-none after:absolute after:inset-x-4 after:bottom-0 after:h-px after:bg-gradient-to-r after:from-transparent after:via-gold-300/40 after:to-transparent">
                <div className="min-w-0 flex-1">
                  <h2
                    id={titleId}
                    className="gold-text truncate font-display text-[18px] font-semibold tracking-wide sm:text-[20px]"
                  >
                    {title}
                  </h2>
                  {subtitle ? (
                    <p className="mt-0.5 truncate text-[12px] text-mist-300/90">{subtitle}</p>
                  ) : null}
                </div>
                <button
                  type="button"
                  onClick={() => onClose()}
                  aria-label={`关闭${title}`}
                  title={`关闭${title}`}
                  className={`inline-flex h-[48px] w-[48px] shrink-0 items-center justify-center rounded-full text-gold-100 hover:bg-white/8 active:scale-[0.96] motion-reduce:active:scale-100 ${FOCUS_RING}`}
                >
                  <X size={20} strokeWidth={2.2} aria-hidden="true" />
                </button>
              </header>

              <div
                className={`thin-scroll min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-3 text-[14px] ${bodyClassName}`}
              >
                {children}
              </div>

              {footer ? <div className="shrink-0 px-4 pb-3 pt-2">{footer}</div> : null}
            </div>
          </motion.div>
        </div>
      ) : null}
    </AnimatePresence>
  );

  if (typeof document !== 'undefined') {
    const mountTarget = document.getElementById('game-landscape-stage') ?? document.body;
    if (mountTarget) return createPortal(drawerContent, mountTarget);
  }
  return drawerContent;
}
