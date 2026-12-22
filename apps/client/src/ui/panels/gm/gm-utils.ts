import { Coins, Flame, Gem, Heart, Sparkles, Star, Zap, type LucideIcon } from 'lucide-react';
import type { BackupRow, GmResource, PlayerBackup } from '@js/shared';
import { FOCUS_RING } from '../../lib/styles';

export type Phase6Tab = 'gm' | 'backup';

export const RESOURCE_META: Record<
  GmResource,
  { label: string; hint: string; icon: LucideIcon; tone: string }
> = {
  copper: { label: '铜钱', hint: '城建与养成通用货币', icon: Coins, tone: 'from-amber-400/20 to-yellow-600/5 text-amber-200' },
  gold: { label: '元宝', hint: '招贤与稀有养成', icon: Gem, tone: 'from-rose-400/20 to-fuchsia-600/5 text-rose-200' },
  spirit: { label: '灵气', hint: '科技研习与突破', icon: Sparkles, tone: 'from-sky-400/20 to-indigo-600/5 text-sky-200' },
  stamina: { label: '体力', hint: '征战与扫荡消耗', icon: Zap, tone: 'from-emerald-400/20 to-teal-600/5 text-emerald-200' },
  friendship: { label: '友情点', hint: '好友互助与社交', icon: Heart, tone: 'from-pink-400/20 to-rose-600/5 text-pink-200' },
  practice: { label: '修为', hint: '主角四形态天赋升星', icon: Star, tone: 'from-amber-300/20 to-orange-600/5 text-amber-100' },
  divineSoul: { label: '神魂', hint: '主角天赋高阶突破', icon: Flame, tone: 'from-teal-400/20 to-cyan-600/5 text-teal-200' },
};

export const QUICK_AMOUNTS = [100, 1_000, 10_000, 100_000] as const;

export const INPUT_CLASS = `w-full rounded-xl border border-gold-300/25 bg-ink-950/70 px-3 py-2 text-sm text-mist-50 outline-none transition-[border-color,box-shadow] duration-150 placeholder:text-mist-500 focus:border-gold-300/70 ${FOCUS_RING}`;

export function formatCount(value: unknown): string {
  return typeof value === 'number' && Number.isFinite(value) ? value.toLocaleString('zh-CN') : '—';
}

export function rowText(row: BackupRow | undefined, key: string): string {
  const value = row?.[key];
  if (typeof value === 'string') return value;
  if (typeof value === 'number') return formatCount(value);
  return '—';
}

export function backupSummaryLine(backup: PlayerBackup): string {
  const t = backup.tables;
  return `建筑 ${t.buildings.length} · 武将 ${t.heroes.length} · 装备 ${t.equipment.length} · 背包 ${t.inventory.length} · 战役 ${t.campaign.length} · 护符 ${t.amulets.length}`;
}

export function triggerJsonDownload(backup: PlayerBackup, fileName: string): void {
  const blob = new Blob([JSON.stringify(backup, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = fileName;
  anchor.rel = 'noopener';
  anchor.style.display = 'none';
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1_500);
}
