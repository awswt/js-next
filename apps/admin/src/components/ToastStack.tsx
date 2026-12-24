import { AlertTriangle, CheckCircle2, Info, X, XCircle } from 'lucide-react';
import type { ToastMessage } from '../lib/types';

export function ToastStack({
  items,
  onDismiss,
}: {
  items: ToastMessage[];
  onDismiss: (id: number) => void;
}) {
  if (items.length === 0) return null;
  return (
    <div
      className="pointer-events-none fixed right-4 bottom-4 z-[70] flex w-80 max-w-[calc(100vw-2rem)] flex-col gap-2"
      aria-live="polite"
    >
      {items.map((item) => {
        const iconMap = {
          success: <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" />,
          error: <XCircle className="h-4 w-4 shrink-0 text-red-400" />,
          warning: <AlertTriangle className="h-4 w-4 shrink-0 text-amber-400" />,
          info: <Info className="h-4 w-4 shrink-0 text-blue-400" />,
        };
        const borderMap = {
          success: 'border-emerald-500/40',
          error: 'border-red-500/45',
          warning: 'border-amber-500/40',
          info: 'border-blue-500/40',
        };
        return (
          <div
            key={item.id}
            className={`pointer-events-auto flex items-start gap-2.5 rounded-lg border bg-[#141c28] px-3.5 py-2.5 shadow-xl ${borderMap[item.tone]}`}
          >
            {iconMap[item.tone]}
            <div className="min-w-0 flex-1">
              <div className="text-[14px] leading-5 font-medium text-[var(--color-fg)]">
                {item.title}
              </div>
              {item.detail && (
                <div className="mt-0.5 break-words text-[12px] leading-4 text-[var(--color-fg-muted)]">
                  {item.detail}
                </div>
              )}
            </div>
            <button
              type="button"
              aria-label="关闭提示"
              className="ui-trans rounded p-0.5 text-[var(--color-fg-subtle)] hover:text-[var(--color-fg)]"
              onClick={() => onDismiss(item.id)}
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        );
      })}
    </div>
  );
}
