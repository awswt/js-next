import { AlertTriangle, DatabaseBackup, FileJson, LoaderCircle } from 'lucide-react';
import type { PlayerBackup } from '@js/shared';
import { formatBackupTime } from '../../../lib/backup-file';
import { FOCUS_RING } from '../../lib/styles';
import { P5Button, P5Card, P5Chip } from '../../phase5/kit';
import { backupSummaryLine, rowText } from './gm-utils';

interface BackupPreviewCardProps {
  fileName: string;
  preview: PlayerBackup;
  authPlayerId: string | null;
  confirmed: boolean;
  busy: string | null;
  importBusy: boolean;
  onConfirmChange: (checked: boolean) => void;
  onImport: () => void;
  onCancel: () => void;
}

export function BackupPreviewCard({
  fileName,
  preview,
  authPlayerId,
  confirmed,
  busy,
  importBusy,
  onConfirmChange,
  onImport,
  onCancel,
}: BackupPreviewCardProps) {
  const previewPlayer = preview.tables.players[0];

  return (
    <div data-testid="backup-preview">
      <P5Card className="border-gold-300/35">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-sm font-semibold text-gold-100">
            <FileJson size={16} aria-hidden="true" />
            存档预览
          </div>
          <P5Chip tone="ok">格式校验通过 · 归属本账号</P5Chip>
        </div>
        <div className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
          <div className="rounded-xl border border-white/10 bg-ink-950/45 px-3 py-2">
            <div className="text-[10px] text-mist-400">文件名</div>
            <div className="mt-1 break-all font-mono text-[11px] font-semibold text-mist-50">{fileName}</div>
          </div>
          <div className="rounded-xl border border-white/10 bg-ink-950/45 px-3 py-2">
            <div className="text-[10px] text-mist-400">导出时间</div>
            <div className="mt-1 text-xs font-semibold text-mist-50">{formatBackupTime(preview.exportedAt)}</div>
          </div>
          <div className="rounded-xl border border-white/10 bg-ink-950/45 px-3 py-2">
            <div className="text-[10px] text-mist-400">存档角色</div>
            <div className="mt-1 truncate text-xs font-semibold text-mist-50">
              {rowText(previewPlayer, 'name')} · Lv.{rowText(previewPlayer, 'level')}
            </div>
          </div>
          <div className="rounded-xl border border-white/10 bg-ink-950/45 px-3 py-2">
            <div className="text-[10px] text-mist-400">存档货币</div>
            <div className="tabular mt-1 truncate text-xs font-semibold text-mist-50">
              铜钱 {rowText(previewPlayer, 'copper')} · 元宝 {rowText(previewPlayer, 'gold')}
            </div>
          </div>
        </div>
        <div className="mt-2 rounded-xl border border-white/10 bg-ink-950/35 px-3 py-2 text-[11px] leading-relaxed text-mist-300">
          <div className="break-all text-mist-400">
            玩家 ID：<span className="font-mono text-mist-200">{preview.playerId}</span> · 文件：
            <span className="font-mono text-mist-200">{fileName}</span>
          </div>
          <div className="mt-1 text-mist-200">{backupSummaryLine(preview)}</div>
        </div>
        <div className="mt-3 rounded-2xl border border-rose-400/35 bg-rose-500/10 p-3">
          <div className="flex items-start gap-2 text-xs text-rose-100">
            <AlertTriangle size={16} className="mt-0.5 shrink-0" aria-hidden="true" />
            <div>
              <div className="font-semibold">导入将覆盖当前玩家的全部养成数据</div>
              <div className="mt-0.5 text-[11px] leading-relaxed text-rose-100/80">
                包括等级、资源、建筑、武将、装备、布阵、战役进度、活动与福利状态等；此操作不可撤销，建议先导出当前存档留底。
              </div>
            </div>
          </div>
          <label htmlFor="backup-confirm-checkbox" className="mt-2.5 flex cursor-pointer items-start gap-2 text-xs text-rose-50">
            <input
              id="backup-confirm-checkbox"
              data-testid="backup-confirm-checkbox"
              type="checkbox"
              checked={confirmed}
              onChange={(event) => onConfirmChange(event.target.checked)}
              className="mt-0.5 h-4 w-4 cursor-pointer accent-rose-400"
            />
            <span>我已知晓风险，确认用这份存档覆盖当前账号（{authPlayerId}）的养成进度</span>
          </label>
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={!confirmed || busy !== null}
              onClick={onImport}
              data-testid="backup-import-submit"
              className={`inline-flex items-center justify-center gap-1.5 rounded-full border border-rose-300/50 bg-rose-500/25 px-4 py-2 text-xs font-bold text-rose-50 transition-[background-color,transform] duration-150 hover:bg-rose-500/40 active:scale-[0.97] disabled:cursor-not-allowed disabled:opacity-45 ${FOCUS_RING}`}
            >
              {importBusy ? (
                <LoaderCircle size={14} className="animate-spin" aria-hidden="true" />
              ) : (
                <DatabaseBackup size={14} aria-hidden="true" />
              )}
              {importBusy ? '正在导入…' : '确认覆盖导入'}
            </button>
            <P5Button tone="ghost" disabled={busy !== null} onClick={onCancel}>
              取消选择
            </P5Button>
            {!confirmed ? <span className="text-[11px] text-mist-400">请先勾选上方确认项</span> : null}
          </div>
        </div>
      </P5Card>
    </div>
  );
}
