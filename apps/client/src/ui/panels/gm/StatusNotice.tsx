import type { ReactNode } from 'react';

export function StatusNotice({
  tone,
  children,
}: {
  tone: 'error' | 'warn' | 'ok' | 'info';
  children: ReactNode;
}) {
  const styles: Record<typeof tone, string> = {
    error: 'border-rose-400/40 bg-rose-500/12 text-rose-100',
    warn: 'border-amber-300/40 bg-amber-400/10 text-amber-100',
    ok: 'border-emerald-300/40 bg-emerald-500/12 text-emerald-100',
    info: 'border-sky-300/30 bg-sky-500/10 text-sky-100',
  };
  return (
    <div
      role={tone === 'error' ? 'alert' : 'status'}
      className={`flex items-start gap-2 rounded-2xl border px-3.5 py-2.5 text-xs leading-relaxed ${styles[tone]}`}
    >
      {children}
    </div>
  );
}
