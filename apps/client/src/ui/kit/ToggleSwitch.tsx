import { useId, type ReactNode } from 'react';
import { FOCUS_RING } from '../lib/styles';

export interface ToggleSwitchProps {
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
  label: ReactNode;
  description?: ReactNode;
  disabled?: boolean;
  className?: string;
}

export function ToggleSwitch({
  checked,
  onCheckedChange,
  label,
  description,
  disabled = false,
  className = '',
}: ToggleSwitchProps) {
  const descriptionId = useId();

  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-describedby={description ? descriptionId : undefined}
      disabled={disabled}
      onClick={() => onCheckedChange(!checked)}
      className={`pointer-events-auto flex min-h-[44px] w-full min-w-[44px] items-center justify-between gap-4 rounded-lg px-1 py-1 text-left hover:bg-white/5 disabled:cursor-not-allowed disabled:opacity-50 ${FOCUS_RING} ${className}`}
    >
      <span className="min-w-0 flex-1">
        <span className="block text-[14px] font-medium leading-snug text-mist-100">{label}</span>
        {description ? (
          <span
            id={descriptionId}
            className="mt-0.5 block text-[12px] leading-snug text-mist-300"
          >
            {description}
          </span>
        ) : null}
      </span>

      <span
        aria-hidden="true"
        className={`relative inline-flex h-[28px] w-[48px] shrink-0 items-center rounded-full border transition-[background-color,border-color,opacity] duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none ${
          checked
            ? 'border-gold-200/80 bg-gold-400/55'
            : 'border-white/25 bg-ink-950/65'
        }`}
      >
        <span
          className={`absolute left-0.5 top-0.5 h-[20px] w-[20px] rounded-full bg-mist-100 shadow-[0_2px_6px_rgba(10,18,34,0.4)] transition-[transform,background-color,opacity] duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none ${
            checked ? 'translate-x-[24px] bg-gold-100' : 'translate-x-0 bg-mist-300'
          }`}
        />
      </span>
    </button>
  );
}
