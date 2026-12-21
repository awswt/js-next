import { forwardRef, type ButtonHTMLAttributes, type ReactNode } from 'react';
import { LoaderCircle } from 'lucide-react';
import { FOCUS_RING } from '../lib/styles';

export type SealButtonVariant = 'primary' | 'secondary' | 'ghost';

export interface SealButtonProps extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'children'> {
  variant?: SealButtonVariant;
  loading?: boolean;
  loadingLabel?: string;
  children: ReactNode;
}

const VARIANT_CLASS: Record<SealButtonVariant, string> = {
  primary:
    'gold-cta min-h-[52px] min-w-[52px] px-5 text-[14px] font-bold text-[#2b1e0d] hover:brightness-105',
  secondary:
    'min-h-[44px] min-w-[44px] border border-gold-300/45 bg-ink-900/45 px-4 text-[14px] font-semibold text-gold-100 backdrop-blur-md hover:border-gold-200/75 hover:bg-ink-800/65',
  ghost:
    'min-h-[44px] min-w-[44px] border border-transparent bg-transparent px-3 text-[14px] font-semibold text-mist-100 hover:bg-white/8 hover:text-gold-100',
};

export const SealButton = forwardRef<HTMLButtonElement, SealButtonProps>(function SealButton(
  {
    variant = 'primary',
    loading = false,
    loadingLabel,
    children,
    disabled,
    className = '',
    type = 'button',
    ...props
  },
  ref,
) {
  return (
    <button
      {...props}
      ref={ref}
      type={type}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      className={`pointer-events-auto inline-flex items-center justify-center gap-2 rounded-full whitespace-nowrap transition-[transform,background-color,border-color,opacity] duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] active:scale-[0.96] disabled:cursor-not-allowed disabled:opacity-45 motion-reduce:transition-none motion-reduce:active:scale-100 ${VARIANT_CLASS[variant]} ${FOCUS_RING} ${className}`}
    >
      {loading ? (
        <LoaderCircle
          size={16}
          className="animate-spin motion-reduce:animate-none"
          aria-hidden="true"
        />
      ) : null}
      <span className="inline-flex items-center justify-center gap-2 whitespace-nowrap">
        {loading && loadingLabel ? loadingLabel : children}
      </span>
    </button>
  );
});
