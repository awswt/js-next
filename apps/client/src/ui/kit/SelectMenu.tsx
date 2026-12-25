import { useEffect, useId, useRef, useState } from 'react';
import { Check, ChevronDown } from 'lucide-react';
import { FOCUS_RING } from '../lib/styles';

export interface SelectMenuOption {
  value: string;
  label: string;
  description?: string;
  disabled?: boolean;
}

export interface SelectMenuProps {
  options: readonly SelectMenuOption[];
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  ariaLabel?: string;
  disabled?: boolean;
  tone?: 'scroll' | 'stage';
  className?: string;
  testId?: string;
}

/**
 * 统一手游下拉选择器：零原生下拉选择框，基于触发按钮与浮动列表，支持键盘 Escape 关闭与 44px 热区。
 */
export function SelectMenu({
  options,
  value,
  onChange,
  placeholder = '请选择',
  ariaLabel,
  disabled = false,
  tone = 'stage',
  className = '',
  testId,
}: SelectMenuProps) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const listId = useId();
  const current = options.find((opt) => opt.value === value);

  useEffect(() => {
    if (!open) return;
    const handlePointerDown = (event: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [open]);

  const isScroll = tone === 'scroll';
  const triggerCls = isScroll
    ? 'border border-[rgba(168,134,72,0.4)] bg-[var(--color-scroll-200)] text-[var(--color-ink-text)] hover:bg-[#e5d9be]'
    : 'border border-gold-300/30 bg-ink-950/75 text-mist-100 hover:border-gold-300/55';
  const menuCls = isScroll
    ? 'border border-[rgba(168,134,72,0.45)] bg-[var(--color-scroll-100)] text-[var(--color-ink-text)] shadow-[0_12px_28px_rgba(32,24,14,0.22)]'
    : 'border border-gold-300/35 bg-[#121c30] text-mist-100 shadow-[0_14px_32px_rgba(4,9,20,0.68)]';

  return (
    <div ref={rootRef} className={`relative min-w-0 ${className}`}>
      <button
        type="button"
        data-testid={testId}
        disabled={disabled}
        aria-label={ariaLabel}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        onClick={() => setOpen((prev) => !prev)}
        className={`pointer-events-auto inline-flex min-h-[44px] w-full min-w-[44px] items-center justify-between gap-2 rounded-[10px] px-3 text-left text-[13px] font-medium transition-[border-color,background-color,opacity] duration-150 ease-[cubic-bezier(0.22,1,0.36,1)] disabled:cursor-not-allowed disabled:opacity-45 motion-reduce:transition-none ${triggerCls} ${FOCUS_RING}`}
      >
        <span className="truncate">{current ? current.label : placeholder}</span>
        <ChevronDown
          size={15}
          aria-hidden="true"
          className={`shrink-0 transition-transform duration-150 motion-reduce:transition-none ${
            open ? 'rotate-180' : ''
          }`}
        />
      </button>

      {open ? (
        <div
          id={listId}
          role="listbox"
          aria-label={ariaLabel}
          className={`thin-scroll absolute left-0 right-0 top-[calc(100%+4px)] z-[60] max-h-[220px] min-w-[140px] overflow-y-auto rounded-[10px] p-1 ${menuCls}`}
        >
          {options.length === 0 ? (
            <div className="px-3 py-2 text-[12px] opacity-65">暂无可选项</div>
          ) : (
            options.map((opt) => {
              const active = opt.value === value;
              return (
                <button
                  key={opt.value}
                  type="button"
                  role="option"
                  aria-selected={active}
                  disabled={opt.disabled}
                  onClick={() => {
                    onChange(opt.value);
                    setOpen(false);
                  }}
                  className={`flex min-h-[44px] w-full items-center justify-between gap-2 rounded-[8px] px-2.5 py-1.5 text-left text-[13px] transition-[background-color,color] duration-150 disabled:cursor-not-allowed disabled:opacity-40 motion-reduce:transition-none ${
                    active
                      ? isScroll
                        ? 'bg-[rgba(199,70,54,0.14)] font-semibold text-[var(--color-seal-red)]'
                        : 'bg-gold-300/18 font-semibold text-gold-100'
                      : isScroll
                        ? 'hover:bg-[var(--color-scroll-200)]'
                        : 'hover:bg-white/8'
                  } ${FOCUS_RING}`}
                >
                  <span className="min-w-0 flex-1">
                    <span className="block truncate">{opt.label}</span>
                    {opt.description ? (
                      <span className="block truncate text-[12px] opacity-70">{opt.description}</span>
                    ) : null}
                  </span>
                  {active ? <Check size={14} className="shrink-0" aria-hidden="true" /> : null}
                </button>
              );
            })
          )}
        </div>
      ) : null}
    </div>
  );
}
