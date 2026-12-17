/**
 * 存档文件纯函数：体积上限、JSON 解析、共享 Zod 校验与导出文件名。
 * 不依赖 DOM，可在 Node 单测中独立验证；下载动作留在页面组件里。
 */
import { PlayerBackupSchema, type PlayerBackup } from '@js/shared';

export const MAX_BACKUP_FILE_BYTES = 4 * 1024 * 1024;

export type BackupTextResult =
  | { ok: true; backup: PlayerBackup }
  | { ok: false; error: string };

function formatIssuePath(path: ReadonlyArray<PropertyKey>): string {
  if (path.length === 0) return '备份体';
  return path.map((segment) => String(segment)).join('.');
}

/** 解析并校验用户选择的存档文本；任何异常都转成可展示的中文提示。 */
export function validateBackupText(raw: string): BackupTextResult {
  if (typeof raw !== 'string' || raw.trim().length === 0) {
    return { ok: false, error: '文件内容为空，请选择导出的 JSON 存档。' };
  }
  if (new TextEncoder().encode(raw).byteLength > MAX_BACKUP_FILE_BYTES) {
    return { ok: false, error: '存档文件超过 4 MB 上限，已拒绝读取。' };
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw) as unknown;
  } catch {
    return { ok: false, error: '文件不是有效的 JSON，请确认选择的是将神导出的存档文件。' };
  }
  const result = PlayerBackupSchema.safeParse(parsed);
  if (!result.success) {
    const issue = result.error.issues[0];
    const where = issue ? formatIssuePath(issue.path) : '备份体';
    const detail = issue ? issue.message : '格式不符';
    return { ok: false, error: `存档格式校验失败（${where}）：${detail}` };
  }
  return { ok: true, backup: result.data };
}

/** 导出文件名：只使用 ASCII 安全字符，避免各端下载路径非法。 */
export function backupFileName(playerId: string, exportedAt: number): string {
  const safeId = playerId.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 48) || 'player';
  const stamp = new Date(exportedAt).toISOString().replace(/[:.]/g, '-');
  return `jiangshen-backup-${safeId}-${stamp}.json`;
}

/** 格式化导出时间（本地时区）；非法时间回退为占位符。 */
export function formatBackupTime(ts: number): string {
  if (!Number.isFinite(ts) || ts <= 0) return '未知时间';
  const date = new Date(ts);
  if (Number.isNaN(date.getTime())) return '未知时间';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
}
