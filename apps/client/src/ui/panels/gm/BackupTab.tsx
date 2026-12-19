import { useEffect, useRef, useState } from 'react';
import { AlertTriangle, CheckCircle2, Download, FileJson, Upload } from 'lucide-react';
import type { PlayerBackup } from '@js/shared';
import {
  MAX_BACKUP_FILE_BYTES,
  backupFileName,
  formatBackupTime,
  validateBackupText,
} from '../../../lib/backup-file';
import { useAuthStore } from '../../../stores/auth-store';
import { usePhase6Store } from '../../../stores/phase6-store';
import { useUiStore } from '../../../stores/ui-store';
import { FOCUS_RING } from '../../lib/styles';
import { P5Button, P5Card, P5Chip } from '../../phase5/kit';
import { BackupPreviewCard } from './BackupPreviewCard';
import { StatusNotice } from './StatusNotice';
import { formatCount, triggerJsonDownload } from './gm-utils';

export function BackupTab() {
  const busy = usePhase6Store((state) => state.busy);
  const lastExport = usePhase6Store((state) => state.lastExport);
  const lastImport = usePhase6Store((state) => state.lastImport);
  const exportBackup = usePhase6Store((state) => state.exportBackup);
  const importBackup = usePhase6Store((state) => state.importBackup);
  const authPlayerId = useAuthStore((state) => state.playerId);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [picked, setPicked] = useState<{ fileName: string; backup: PlayerBackup } | null>(null);
  const [importError, setImportError] = useState<string | null>(null);
  const [confirmed, setConfirmed] = useState(false);

  useEffect(() => {
    // 切换登录账号时丢弃上一位用户挑选的存档，避免误导入。
    setPicked(null);
    setImportError(null);
    setConfirmed(false);
  }, [authPlayerId]);

  const reject = (message: string): void => {
    setPicked(null);
    setConfirmed(false);
    setImportError(message);
    useUiStore.getState().pushToast({ tone: 'error', title: '存档不可用', message });
  };

  const onFileChange = async (file: File | null | undefined): Promise<void> => {
    setImportError(null);
    setPicked(null);
    setConfirmed(false);
    if (!file) return;
    if (file.size > MAX_BACKUP_FILE_BYTES) {
      reject(`文件「${file.name}」超过 4 MB 上限，已拒绝读取。`);
      return;
    }
    let text: string;
    try {
      text = await file.text();
    } catch {
      reject(`无法读取文件「${file.name}」，请确认文件未被占用后重试。`);
      return;
    }
    const result = validateBackupText(text);
    if (!result.ok) {
      reject(`文件「${file.name}」校验未通过：${result.error}`);
      return;
    }
    if (!authPlayerId || result.backup.playerId !== authPlayerId) {
      reject(
        `文件「${file.name}」属于玩家 ${result.backup.playerId}，与当前登录账号不一致，已拒绝导入。只能恢复本账号导出的存档。`,
      );
      return;
    }
    setPicked({ fileName: file.name, backup: result.backup });
  };

  const handleExport = async (): Promise<void> => {
    const backup = await exportBackup();
    if (!backup) return;
    const fileName = usePhase6Store.getState().lastExport?.fileName ?? backupFileName(backup.playerId, Date.now());
    try {
      triggerJsonDownload(backup, fileName);
    } catch {
      useUiStore.getState().pushToast({
        tone: 'error',
        title: '浏览器未完成下载',
        message: '已生成存档数据，但当前环境不支持自动保存文件；请更换现代浏览器后重试。',
      });
    }
  };

  const handleImport = async (): Promise<void> => {
    if (!picked || !confirmed || busy) return;
    const ok = await importBackup(picked.backup);
    if (ok) {
      setPicked(null);
      setConfirmed(false);
      if (inputRef.current) inputRef.current.value = '';
    }
  };

  const handleCancelPick = (): void => {
    setPicked(null);
    setConfirmed(false);
    setImportError(null);
    if (inputRef.current) inputRef.current.value = '';
  };

  const exportBusy = busy === 'export';
  const importBusy = busy === 'import';

  return (
    <div className="space-y-4" data-testid="backup-panel">
      <div className="grid gap-3 lg:grid-cols-2">
        <P5Card className="border-gold-300/25">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-sm font-semibold text-gold-100">
              <Download size={16} aria-hidden="true" />
              导出 JSON 存档
            </div>
            <P5Chip tone="normal">只读 · 不改进度</P5Chip>
          </div>
          <p className="mt-2 text-xs leading-relaxed text-mist-300">
            从权威服务端导出当前账号的养成数据快照，生成格式化 JSON 文件并下载到本机。导出的存档不包含登录令牌、密码散列、聊天、排行榜公共记录或战斗回放。
          </p>
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <P5Button
              tone="gold"
              busy={exportBusy}
              disabled={busy !== null && busy !== 'export'}
              onClick={() => void handleExport()}
            >
              <FileJson size={14} aria-hidden="true" />
              {exportBusy ? '正在导出…' : '导出 JSON 存档'}
            </P5Button>
            <span className="text-[11px] text-mist-500">导出的文件请妥善保管，不要分享给他人。</span>
          </div>
          {lastExport ? (
            <div
              className="mt-3 rounded-xl border border-emerald-300/25 bg-emerald-500/8 px-3 py-2 text-[11px] leading-relaxed text-emerald-100"
              data-testid="backup-last-export"
            >
              <div className="flex items-center gap-1.5 font-semibold">
                <CheckCircle2 size={13} aria-hidden="true" />
                最近一次导出
              </div>
              <div className="mt-1 break-all font-mono text-emerald-50/90">{lastExport.fileName}</div>
              <div className="mt-0.5 text-emerald-100/75">
                服务端导出时间：{formatBackupTime(lastExport.exportedAt)} · 武将 {lastExport.heroCount} · 背包{' '}
                {lastExport.inventoryCount}
              </div>
            </div>
          ) : null}
        </P5Card>

        <P5Card className="border-rose-300/20">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-sm font-semibold text-gold-100">
              <Upload size={16} aria-hidden="true" />
              导入 JSON 存档
            </div>
            <P5Chip tone="warn">会覆盖当前进度</P5Chip>
          </div>
          <p className="mt-2 text-xs leading-relaxed text-mist-300">
            选择本账号导出的存档文件，先做共享 Zod 契约校验与账号归属核对，再由服务端在事务中替换当前玩家的养成数据。格式不正确、不属于本账号或导入失败的存档都不会改动现有进度。
          </p>
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <input
              ref={inputRef}
              id="backup-file-input"
              data-testid="backup-file-input"
              type="file"
              accept=".json,application/json"
              className="sr-only"
              onChange={(event) => {
                const file = event.target.files?.[0];
                event.target.value = '';
                void onFileChange(file);
              }}
            />
            <button
              type="button"
              disabled={importBusy || busy !== null}
              onClick={() => inputRef.current?.click()}
              className={`inline-flex items-center justify-center gap-1.5 rounded-full border border-sky-300/40 bg-sky-500/20 px-3.5 py-1.5 text-xs font-semibold text-sky-50 transition-colors duration-150 hover:bg-sky-500/30 disabled:cursor-not-allowed disabled:opacity-45 ${FOCUS_RING}`}
            >
              <Upload size={14} aria-hidden="true" />
              选择存档文件
            </button>
            <span className="text-[11px] text-mist-500">仅接受 .json，最大 4 MB</span>
          </div>
          {importError ? (
            <div className="mt-3" data-testid="backup-import-error">
              <StatusNotice tone="error">
                <AlertTriangle size={15} className="mt-0.5 shrink-0" aria-hidden="true" />
                <span>{importError}</span>
              </StatusNotice>
            </div>
          ) : null}
        </P5Card>
      </div>

      {picked ? (
        <BackupPreviewCard
          fileName={picked.fileName}
          preview={picked.backup}
          authPlayerId={authPlayerId}
          confirmed={confirmed}
          busy={busy}
          importBusy={importBusy}
          onConfirmChange={setConfirmed}
          onImport={() => void handleImport()}
          onCancel={handleCancelPick}
        />
      ) : null}

      {lastImport ? (
        <div data-testid="backup-last-import">
          <StatusNotice tone="ok">
            <CheckCircle2 size={16} className="mt-0.5 shrink-0" aria-hidden="true" />
            <span>
              存档已恢复，服务端导入完成于 {formatBackupTime(lastImport.importedAt)}。当前快照：Lv.
              {lastImport.playerState.player.level} · 铜钱 {formatCount(lastImport.playerState.player.copper)} · 元宝{' '}
              {formatCount(lastImport.playerState.player.gold)}；写入表数量 玩家 {lastImport.counts.players} / 建筑{' '}
              {lastImport.counts.buildings} / 武将 {lastImport.counts.heroes} / 装备 {lastImport.counts.equipment} / 背包{' '}
              {lastImport.counts.inventory}。
            </span>
          </StatusNotice>
        </div>
      ) : null}

      <div className="rounded-2xl border border-white/10 bg-ink-950/50 px-4 py-2.5 text-[11px] leading-relaxed text-mist-300">
        存档契约由前后端共享（schemaVersion 1），服务端还会校验玩家归属、关键字段与数值范围；任何校验失败都会整单回滚，不会出现「导入一半」的残留数据。
      </div>
    </div>
  );
}
