import type { ReactNode } from 'react';
import { ChevronLeft, ChevronRight, X } from 'lucide-react';

export type BadgeTone = 'neutral' | 'blue' | 'green' | 'amber' | 'red';

const BADGE_CLASSES: Record<BadgeTone, string> = {
  neutral: 'bg-slate-700/40 text-slate-300 border-slate-600/40',
  blue: 'bg-blue-500/15 text-blue-300 border-blue-500/35',
  green: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/35',
  amber: 'bg-amber-500/15 text-amber-300 border-amber-500/35',
  red: 'bg-red-500/15 text-red-300 border-red-500/35',
};

export function Badge({
  tone = 'neutral',
  children,
  className = '',
}: {
  tone?: BadgeTone;
  children: ReactNode;
  className?: string;
}) {
  return (
    <span
      className={`inline-flex items-center gap-1 rounded border px-1.5 py-0.5 text-[12px] leading-4 font-medium whitespace-nowrap ${BADGE_CLASSES[tone]} ${className}`}
    >
      {children}
    </span>
  );
}

export function PageHeader({
  title,
  subtitle,
  actions,
}: {
  title: string;
  subtitle?: string;
  actions?: ReactNode;
}) {
  return (
    <div className="mb-4 flex flex-wrap items-start justify-between gap-3 border-b border-[var(--color-line)] pb-3">
      <div className="min-w-0">
        <h1 className="text-[20px] leading-7 font-semibold tracking-tight text-[var(--color-fg)]">
          {title}
        </h1>
        {subtitle && (
          <p className="mt-0.5 text-[12px] leading-5 text-[var(--color-fg-muted)]">{subtitle}</p>
        )}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

export function KpiTile({
  label,
  value,
  hint,
  tone = 'neutral',
  icon,
}: {
  label: string;
  value: string | number;
  hint?: string;
  tone?: BadgeTone;
  icon?: ReactNode;
}) {
  const valueTone: Record<BadgeTone, string> = {
    neutral: 'text-[var(--color-fg)]',
    blue: 'text-blue-300',
    green: 'text-emerald-300',
    amber: 'text-amber-300',
    red: 'text-red-300',
  };
  return (
    <div className="admin-card flex flex-col gap-1 px-4 py-3">
      <div className="flex items-center justify-between gap-2 text-[12px] text-[var(--color-fg-muted)]">
        <span className="truncate">{label}</span>
        {icon && <span className="text-[var(--color-fg-subtle)]">{icon}</span>}
      </div>
      <div className={`tabular-nums text-[20px] leading-7 font-semibold ${valueTone[tone]}`}>
        {value}
      </div>
      {hint && <div className="truncate text-[12px] text-[var(--color-fg-subtle)]">{hint}</div>}
    </div>
  );
}

export function EmptyState({
  title,
  description,
  action,
}: {
  title: string;
  description?: string;
  action?: ReactNode;
}) {
  return (
    <div className="flex flex-col items-center justify-center rounded-lg border border-dashed border-[var(--color-line-strong)] px-6 py-10 text-center">
      <div className="text-[14px] font-medium text-[var(--color-fg-muted)]">{title}</div>
      {description && (
        <div className="mt-1 max-w-md text-[12px] text-[var(--color-fg-subtle)]">{description}</div>
      )}
      {action && <div className="mt-3">{action}</div>}
    </div>
  );
}

export function Pagination({
  page,
  limit,
  total,
  onChange,
  disabled = false,
}: {
  page: number;
  limit: number;
  total: number;
  onChange: (nextPage: number) => void;
  disabled?: boolean;
}) {
  const totalPages = Math.max(1, Math.ceil(total / limit));
  const safePage = Math.min(totalPages, Math.max(1, page));
  return (
    <div className="flex items-center justify-between gap-3 pt-3 text-[12px] text-[var(--color-fg-muted)]">
      <span className="tabular-nums">
        共 {total} 条 · 第 {safePage} / {totalPages} 页
      </span>
      <div className="flex items-center gap-1.5">
        <button
          type="button"
          className="admin-btn-secondary ui-trans inline-flex items-center gap-1 !px-2 !py-1 !text-[12px]"
          disabled={disabled || safePage <= 1}
          onClick={() => onChange(safePage - 1)}
        >
          <ChevronLeft className="h-3.5 w-3.5" />
          上一页
        </button>
        <button
          type="button"
          className="admin-btn-secondary ui-trans inline-flex items-center gap-1 !px-2 !py-1 !text-[12px]"
          disabled={disabled || safePage >= totalPages}
          onClick={() => onChange(safePage + 1)}
        >
          下一页
          <ChevronRight className="h-3.5 w-3.5" />
        </button>
      </div>
    </div>
  );
}

export function ModalShell({
  open,
  title,
  subtitle,
  widthClass = 'max-w-2xl',
  onClose,
  children,
  footer,
}: {
  open: boolean;
  title: string;
  subtitle?: string;
  widthClass?: string;
  onClose: () => void;
  children: ReactNode;
  footer?: ReactNode;
}) {
  if (!open) return null;
  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-label={title}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className={`admin-card flex max-h-[88vh] w-full ${widthClass} flex-col overflow-hidden bg-[var(--color-surface)] shadow-2xl`}
      >
        <div className="flex items-start justify-between gap-3 border-b border-[var(--color-line)] px-5 py-3.5">
          <div className="min-w-0">
            <h2 className="text-[14px] leading-5 font-semibold text-[var(--color-fg)]">{title}</h2>
            {subtitle && (
              <p className="mt-0.5 text-[12px] leading-4 text-[var(--color-fg-muted)]">{subtitle}</p>
            )}
          </div>
          <button
            type="button"
            aria-label="关闭弹窗"
            className="ui-trans rounded p-1 text-[var(--color-fg-subtle)] hover:bg-[var(--color-surface-hover)] hover:text-[var(--color-fg)]"
            onClick={onClose}
          >
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">{children}</div>
        {footer && (
          <div className="flex flex-wrap items-center justify-end gap-2 border-t border-[var(--color-line)] bg-[var(--color-sidebar)] px-5 py-3">
            {footer}
          </div>
        )}
      </div>
    </div>
  );
}
