import type { ResourceKey, Reward, RewardType } from '@js/shared';

export const REWARD_TYPE_LABELS: Record<RewardType, string> = {
  COPPER: '铜钱',
  GOLD: '元宝',
  SPIRIT: '灵气',
  STAMINA: '体力',
  FRIENDSHIP: '友情点',
  PLAYER_EXP: '主公经验',
  HERO_EXP: '武将经验',
  ITEM: '道具',
  CURRENCY: '珍宝资源',
  VIP_GROWTH: '仙缘成长值',
};

const REWARD_TO_RESOURCE: Partial<Record<RewardType, ResourceKey>> = {
  COPPER: 'copper',
  GOLD: 'gold',
  SPIRIT: 'spirit',
  STAMINA: 'stamina',
  FRIENDSHIP: 'friendship',
};

export function resourceKeyForReward(type: RewardType): ResourceKey | null {
  return REWARD_TO_RESOURCE[type] ?? null;
}

export function formatNumber(value: number): string {
  if (!Number.isFinite(value)) return '0';
  return Math.round(value).toLocaleString('zh-CN');
}

export function formatCompactNumber(value: number): string {
  if (!Number.isFinite(value)) return '0';
  const abs = Math.abs(value);
  if (abs >= 100_000_000) return `${(value / 100_000_000).toFixed(1)}亿`;
  if (abs >= 10_000) return `${(value / 10_000).toFixed(1)}万`;
  return formatNumber(value);
}

function pad2(value: number): string {
  return value.toString().padStart(2, '0');
}

export function formatCountdown(remainingMs: number): string {
  const totalSec = Math.max(0, Math.ceil(remainingMs / 1000));
  const hours = Math.floor(totalSec / 3600);
  const minutes = Math.floor((totalSec % 3600) / 60);
  const seconds = totalSec % 60;
  if (hours > 0) return `${pad2(hours)}:${pad2(minutes)}:${pad2(seconds)}`;
  return `${pad2(minutes)}:${pad2(seconds)}`;
}

export function formatDurationText(totalSeconds: number): string {
  const safe = Math.max(0, Math.round(totalSeconds));
  if (safe === 0) return '立即完成';
  const hours = Math.floor(safe / 3600);
  const minutes = Math.floor((safe % 3600) / 60);
  const seconds = safe % 60;
  const parts: string[] = [];
  if (hours > 0) parts.push(`${hours} 小时`);
  if (minutes > 0) parts.push(`${minutes} 分`);
  if (seconds > 0 && hours === 0) parts.push(`${seconds} 秒`);
  return parts.length > 0 ? parts.join(' ') : '立即完成';
}

export function formatTimeOfDay(timestampMs: number): string {
  if (!Number.isFinite(timestampMs) || timestampMs <= 0) return '—';
  const date = new Date(timestampMs);
  if (Number.isNaN(date.getTime())) return '—';
  return `${pad2(date.getHours())}:${pad2(date.getMinutes())}`;
}

export function formatMonthDayTime(timestampMs: number): string {
  if (!Number.isFinite(timestampMs) || timestampMs <= 0) return '—';
  const date = new Date(timestampMs);
  if (Number.isNaN(date.getTime())) return '—';
  return `${pad2(date.getMonth() + 1)}-${pad2(date.getDate())} ${pad2(date.getHours())}:${pad2(date.getMinutes())}`;
}

export function formatDateTime(timestampMs: number): string {
  if (!Number.isFinite(timestampMs) || timestampMs <= 0) return '—';
  try {
    return new Date(timestampMs).toLocaleString('zh-CN', {
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    });
  } catch {
    return '—';
  }
}

export function formatReward(reward: Reward): string {
  if (reward.type === 'ITEM') {
    return `${REWARD_TYPE_LABELS.ITEM} ×${formatNumber(reward.amount)}`;
  }
  if (reward.type === 'CURRENCY') {
    return `${reward.currencyLabel ?? REWARD_TYPE_LABELS.CURRENCY} +${formatNumber(reward.amount)}`;
  }
  return `${REWARD_TYPE_LABELS[reward.type]} +${formatNumber(reward.amount)}`;
}

export function formatRewards(rewards: readonly Reward[]): string {
  if (rewards.length === 0) return '无额外奖励';
  return rewards.map(formatReward).join(' · ');
}

export function formatSigned(value: number): string {
  const rounded = Math.round(value);
  if (rounded === 0) return '0';
  return `${rounded >= 0 ? '+' : ''}${formatNumber(rounded)}`;
}

export function formatPercent(ratio: number): string {
  if (!Number.isFinite(ratio)) return '0%';
  return `${Math.round(Math.max(0, Math.min(1, ratio)) * 100)}%`;
}
