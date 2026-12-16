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
      className={`pointer-events-auto inline-flex shrink-0 items-center justify-center rounded-full border border-gold-300/45 bg-ink-900/75 text-gold-200 shadow-[0_4px_14px_rgba(9,16,32,0.38)] transition-[transform,background-color,border-color] duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] hover:border-gold-300/80 hover:bg-ink-800/90 active:scale-95 ${TOUCH_TARGET} ${FOCUS_RING}`}
    >
      <X size={19} strokeWidth={2.2} aria-hidden="true" />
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
    <header className="relative flex shrink-0 items-center gap-3 border-b border-gold-300/18 px-4 pb-3 pt-3.5 sm:px-5 sm:pb-3.5 sm:pt-4">
      {icon ? (
        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-gold-300/40 bg-gold-400/12 text-gold-200 shadow-[inset_0_1px_0_rgba(255,248,230,0.18)]">
          {icon}
        </div>
      ) : null}
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
          <h2 className="gold-text font-display text-lg font-semibold leading-tight tracking-wide sm:text-xl">
            {title}
          </h2>
          {badge}
        </div>
        {subtitle ? (
          <p className="mt-0.5 text-xs leading-snug text-mist-300 sm:text-[13px]">{subtitle}</p>
        ) : null}
      </div>
      <ModalCloseButton onClick={onClose} />
    </header>
  );
}
