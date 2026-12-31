import { useEffect, useRef, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';
import { FOCUS_RING } from '../lib/styles';

interface Wave7DialogProps {
  readonly title: string;
  readonly subtitle?: string;
  readonly testId: string;
  readonly onClose: () => void;
  readonly children: ReactNode;
  readonly footer?: ReactNode;
  readonly wide?: boolean;
}

export function Wave7Dialog({
  title,
  subtitle,
  testId,
  onClose,
  children,
  footer,
  wide = false,
}: Wave7DialogProps) {
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    if (typeof window === 'undefined') return undefined;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.isComposing || event.defaultPrevented) return;
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        onCloseRef.current();
      }
    };
    window.addEventListener('keydown', handleKeyDown, true);
    return () => window.removeEventListener('keydown', handleKeyDown, true);
  }, []);

  const dialog = (
    <div
      data-testid={testId}
      className="pointer-events-auto fixed inset-0 z-[120] flex items-center justify-center bg-black/70 p-3 backdrop-blur-sm"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      role="dialog"
      aria-modal="true"
      aria-label={title}
    >
      <div
        className={`flex max-h-[92%] w-full flex-col overflow-hidden rounded-2xl border border-gold-300/30 bg-ink-950 text-mist-100 shadow-2xl ${
          wide ? 'max-w-[920px]' : 'max-w-[680px]'
        }`}
      >
        <div className="flex items-start justify-between gap-3 border-b border-white/10 px-5 py-4">
          <div className="min-w-0">
            <h2 className="text-[18px] font-bold text-gold-100">{title}</h2>
            {subtitle ? <p className="mt-1 text-[12px] text-mist-300">{subtitle}</p> : null}
          </div>
          <button
            type="button"
            data-testid={`${testId}-close`}
            onClick={onClose}
            aria-label="关闭弹窗"
            className={`inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl border border-white/15 bg-white/5 text-mist-100 hover:bg-white/10 ${FOCUS_RING}`}
          >
            <X size={18} aria-hidden="true" />
          </button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">{children}</div>
        {footer ? <div className="border-t border-white/10 px-5 py-3">{footer}</div> : null}
      </div>
    </div>
  );

  if (typeof document !== 'undefined') {
    const mountTarget = document.getElementById('game-landscape-stage');
    if (mountTarget) return createPortal(dialog, mountTarget);
  }
  return dialog;
}
