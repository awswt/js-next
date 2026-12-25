import { REWARD_TYPE_LABELS } from '@js/shared';
import type { AdminItemCatalogEntry, Reward } from './types';

export function formatTime(ts: number | null | undefined): string {
  if (!ts || !Number.isFinite(ts) || ts <= 0) return '—';
  const d = new Date(ts);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

export function formatShortTime(ts: number | null | undefined): string {
  if (!ts || !Number.isFinite(ts) || ts <= 0) return '—';
  const d = new Date(ts);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function formatNumber(n: number | null | undefined): string {
  if (n === null || n === undefined || !Number.isFinite(n)) return '0';
  return n.toLocaleString('zh-CN');
}

export function formatYuanFromCents(cents: number): string {
  return `¥${(cents / 100).toFixed(2)}`;
}

/** 毫秒时间戳转为 input[type="datetime-local"] 本地值 */
export function tsToDatetimeLocal(ts: number | null | undefined): string {
  if (!ts || !Number.isFinite(ts) || ts <= 0) return '';
  const d = new Date(ts);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/** input[type="datetime-local"] 转为毫秒时间戳，空则返回 null */
export function datetimeLocalToTs(value: string): number | null {
  const trimmed = value.trim();
  if (!trimmed) return null;
  const ms = new Date(trimmed).getTime();
  return Number.isFinite(ms) ? Math.floor(ms) : null;
}

export function formatRewardBrief(
  reward: Reward,
  itemsById?: ReadonlyMap<string, AdminItemCatalogEntry>,
): string {
  if (reward.type === 'ITEM') {
    const name = reward.itemId ? itemsById?.get(reward.itemId)?.name : undefined;
    return `${name ?? reward.itemId ?? '未知物品'} ×${formatNumber(reward.amount)}`;
  }
  if (reward.type === 'CURRENCY') {
    const label = (reward.currencyLabel ?? reward.currencyId ?? '珍宝资源').replace(/金币/g, '元宝');
    return `${label} ×${formatNumber(reward.amount)}`;
  }
  const rawLabel = REWARD_TYPE_LABELS[reward.type] ?? reward.type;
  const label = reward.type === 'GOLD' ? '元宝' : rawLabel.replace(/金币/g, '元宝');
  return `${label} ×${formatNumber(reward.amount)}`;
}

export function formatRewardListBrief(
  rewards: readonly Reward[],
  itemsById?: ReadonlyMap<string, AdminItemCatalogEntry>,
  maxItems = 3,
): string {
  if (!rewards || rewards.length === 0) return '无奖励';
  const head = rewards.slice(0, maxItems).map((r) => formatRewardBrief(r, itemsById));
  return rewards.length > maxItems ? `${head.join('、')} 等 ${rewards.length} 项` : head.join('、');
}

export function sanitizeCsvCell(value: unknown): string {
  const raw = value === null || value === undefined ? '' : String(value);
  const guarded = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
  if (/[",\r\n]/.test(guarded)) {
    return `"${guarded.replace(/"/g, '""')}"`;
  }
  return guarded;
}

export function triggerTextDownload(filename: string, content: string, mime = 'text/plain;charset=utf-8'): void {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

export function generateIdempotencyKey(prefix = 'ops'): string {
  const rand =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID().replace(/-/g, '')
      : `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 12)}`;
  return `${prefix}_${rand}`.slice(0, 64);
}
