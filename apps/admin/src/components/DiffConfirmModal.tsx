import { useEffect, useState } from 'react';
import { AlertTriangle, ArrowRight } from 'lucide-react';
import type { DiffChangeRow } from '../lib/types';
import { ModalShell } from './UiBits';

export function DiffConfirmModal({
  open,
  title,
  description,
  changes,
  danger = true,
  confirmLabel = '确认执行',
  requireText,
  noteLabel,
  notePlaceholder,
  noteRequired = false,
  busy = false,
  onConfirm,
  onCancel,
}: {
  open: boolean;
  title: string;
  description?: string;
  changes: DiffChangeRow[];
  danger?: boolean;
  confirmLabel?: string;
  requireText?: string;
  noteLabel?: string;
  notePlaceholder?: string;
  noteRequired?: boolean;
  busy?: boolean;
  onConfirm: (note: string) => void;
  onCancel: () => void;
}) {
  const [confirmInput, setConfirmInput] = useState('');
  const [noteInput, setNoteInput] = useState('');

  useEffect(() => {
    if (open) {
      setConfirmInput('');
      setNoteInput('');
    }
  }, [open]);

  const textMatched = !requireText || confirmInput.trim() === requireText;
  const noteSatisfied = !noteRequired || noteInput.trim().length > 0;
  const canConfirm = !busy && textMatched && noteSatisfied;

  return (
    <ModalShell
      open={open}
      title={title}
      subtitle="高危操作二次确认 · 执行结果将写入不可篡改审计日志"
      widthClass="max-w-xl"
      onClose={busy ? () => undefined : onCancel}
      footer={
        <>
          <button
            type="button"
            className="admin-btn-secondary ui-trans"
            onClick={onCancel}
            disabled={busy}
          >
            取消
          </button>
          <button
            type="button"
            className={`${danger ? 'admin-btn-danger' : 'admin-btn-primary'} ui-trans`}
            disabled={!canConfirm}
            onClick={() => onConfirm(noteInput.trim())}
          >
            {busy ? '正在提交…' : confirmLabel}
          </button>
        </>
      }
    >
      <div className="space-y-4">
        <div
          className={`flex items-start gap-2.5 rounded-md border px-3 py-2.5 text-[12px] leading-5 ${
            danger
              ? 'border-red-500/35 bg-red-500/10 text-red-200'
              : 'border-amber-500/35 bg-amber-500/10 text-amber-200'
          }`}
        >
          <AlertTriangle
            className={`mt-0.5 h-4 w-4 shrink-0 ${danger ? 'text-red-400' : 'text-amber-400'}`}
          />
          <div>{description ?? '请逐项核对以下变更前后差异，确认无误后再提交。'}</div>
        </div>

        {changes.length > 0 && (
          <div className="overflow-hidden rounded-md border border-[var(--color-line)]">
            <table className="w-full border-collapse text-left text-[12px]">
              <thead>
                <tr className="bg-[var(--color-surface-raised)] text-[var(--color-fg-muted)]">
                  <th className="px-3 py-2 font-medium">变更项</th>
                  <th className="px-3 py-2 font-medium">变更前</th>
                  <th className="w-6 px-1 py-2 text-center" />
                  <th className="px-3 py-2 font-medium">变更后</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--color-line)]">
                {changes.map((row, idx) => (
                  <tr key={`${row.label}-${idx}`} className="bg-[var(--color-canvas)]/40">
                    <td className="px-3 py-2 font-medium text-[var(--color-fg)]">{row.label}</td>
                    <td className="max-w-[160px] break-all px-3 py-2 font-mono text-[var(--color-fg-muted)] tabular-nums">
                      {row.before || '—'}
                    </td>
                    <td className="px-1 py-2 text-center text-[var(--color-fg-subtle)]">
                      <ArrowRight className="inline h-3.5 w-3.5" />
                    </td>
                    <td
                      className={`max-w-[180px] break-all px-3 py-2 font-mono tabular-nums ${
                        row.danger ? 'text-red-300' : 'text-emerald-300'
                      }`}
                    >
                      {row.after || '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {noteLabel && (
          <label className="block space-y-1">
            <span className="text-[12px] text-[var(--color-fg-muted)]">
              {noteLabel}
              {noteRequired && <span className="ml-1 text-red-400">*</span>}
            </span>
            <input
              type="text"
              className="admin-input w-full"
              placeholder={notePlaceholder ?? '请填写审计备注'}
              value={noteInput}
              onChange={(e) => setNoteInput(e.target.value)}
            />
          </label>
        )}

        {requireText && (
          <label className="block space-y-1">
            <span className="text-[12px] text-[var(--color-fg-muted)]">
              请输入 <code className="rounded bg-slate-800 px-1.5 py-0.5 font-mono text-red-300">{requireText}</code> 以确认
            </span>
            <input
              type="text"
              className="admin-input w-full font-mono"
              value={confirmInput}
              onChange={(e) => setConfirmInput(e.target.value)}
              placeholder={requireText}
            />
          </label>
        )}
      </div>
    </ModalShell>
  );
}
