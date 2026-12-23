import { LockKeyhole } from 'lucide-react';
import { PAYMENT_DISABLED_REASON } from '@js/shared';

export type PaymentGateNoticeVariant = 'banner' | 'inline' | 'badge';

export interface PaymentGateNoticeProps {
  paymentChannelsEnabled: boolean;
  reason?: string;
  variant?: PaymentGateNoticeVariant;
  className?: string;
}

const VARIANT_CLASS: Record<PaymentGateNoticeVariant, string> = {
  banner:
    'flex items-start gap-2 rounded-xl border border-[#e8c982]/30 bg-[#e8c982]/10 px-3 py-2.5 text-[12px] leading-5 text-[#f1dbab]',
  inline:
    'flex items-center gap-1.5 rounded-lg border border-[#e8c982]/25 bg-[#e8c982]/8 px-2.5 py-1.5 text-[11px] leading-4 text-[#e9d4a6]',
  badge:
    'inline-flex items-center gap-1 rounded-md border border-[#e8c982]/30 bg-[#e8c982]/10 px-2 py-0.5 text-[11px] font-semibold text-[#e9d4a6]',
};

export function PaymentGateNotice({
  paymentChannelsEnabled,
  reason = PAYMENT_DISABLED_REASON,
  variant = 'banner',
  className = '',
}: PaymentGateNoticeProps) {
  if (paymentChannelsEnabled) return null;

  return (
    <div
      role="status"
      data-testid="payment-gate-notice"
      data-variant={variant}
      className={`${VARIANT_CLASS[variant]} ${className}`}
    >
      <LockKeyhole
        size={variant === 'badge' ? 12 : 14}
        className="mt-0.5 shrink-0"
        aria-hidden="true"
      />
      <span>{reason}</span>
    </div>
  );
}
