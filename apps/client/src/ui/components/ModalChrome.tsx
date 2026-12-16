import type { ReactNode } from 'react';
import { X } from 'lucide-react';
import { FOCUS_RING, TOUCH_TARGET } from '../lib/styles';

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
      className={`cinnabar-button pointer-events-auto inline-flex shrink-0 items-center justify-center rounded-xl ${TOUCH_TARGET} ${FOCUS_RING} transition-[transform,filter] duration-150 active:scale-95`}
    >
      <X size={20} strokeWidth={2.3} aria-hidden="true" />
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
  eyebrow,
  title,
  subtitle,
  icon,
  badge,
  onClose,
}: ModalHeaderProps) {
  return (
    <header className="relative flex shrink-0 items-start gap-2.5 border-b border-gold-300/10 px-3 pb-2.5 pt-3 sm:gap-3 sm:px-4 sm:pb-3 sm:pt-3.5">
      {icon ? (
        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-gold-300/30 bg-jade-600/25 text-gold-200 shadow-[inset_0_1px_0_rgba(255,255,255,0.08)]">
          {icon}
        </div>
      ) : null}
      <div className="min-w-0 flex-1">
        {eyebrow ? (
          <p className="text-[10px] font-medium tracking-[0.24em] text-jade-300/80">{eyebrow}</p>
        ) : null}
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <h2 className="gold-text font-display text-lg font-semibold leading-tight tracking-wide sm:text-xl">
            {title}
          </h2>
          {badge}
        </div>
        {subtitle ? (
          <p className="mt-0.5 text-[11px] leading-snug text-mist-300 sm:text-xs">{subtitle}</p>
        ) : null}
      </div>
      <ModalCloseButton onClick={onClose} />
    </header>
  );
}
