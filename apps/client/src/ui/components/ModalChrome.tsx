import type { ReactNode } from 'react';
import { X } from 'lucide-react';
import { FOCUS_RING } from '../lib/styles';

export function ModalCloseButton({
  onClick,
  label = '关闭',
}: {
  onClick: () => void;
  label?: string;
}) {
  return (
    <button
      type="button"
      // 不把 MouseEvent 透传给 onClose：closeModal 的首参是弹窗 id，收到事件对象会误判为“按 id 关闭”。
      onClick={() => onClick()}
      aria-label={label}
      title={label}
      className={`pointer-events-auto inline-flex h-11 w-11 min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-md border border-gold-300/45 bg-ink-900/80 text-gold-200 transition-[transform,background-color,border-color] duration-150 hover:border-gold-300/85 hover:bg-ink-800/90 active:scale-95 ${FOCUS_RING}`}
    >
      <X size={13} strokeWidth={2.4} aria-hidden="true" />
    </button>
  );
}

export interface ModalHeaderProps {
  eyebrow?: string;
  title: string;
  subtitle?: string;
  icon?: ReactNode;
  badge?: ReactNode;
  onClose: () => void;
}

export function ModalHeader({
  title,
  subtitle,
  icon,
  badge,
  onClose,
}: ModalHeaderProps) {
  return (
    <header className="relative flex shrink-0 items-center gap-2 border-b border-gold-300/18 px-3 py-1 sm:gap-2.5 sm:px-4">
      {icon ? (
        <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-gold-300/40 bg-gold-400/12 text-gold-200 shadow-[inset_0_1px_0_rgba(255,248,230,0.18)] sm:h-8 sm:w-8">
          {icon}
        </div>
      ) : null}
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
          <h2 className="gold-text font-display text-sm font-semibold leading-tight tracking-wide sm:text-base">
            {title}
          </h2>
          {badge}
        </div>
        {subtitle ? (
          <p className="mt-0.5 truncate text-[11px] leading-snug text-mist-300">{subtitle}</p>
        ) : null}
      </div>
      <ModalCloseButton onClick={onClose} />
    </header>
  );
}
