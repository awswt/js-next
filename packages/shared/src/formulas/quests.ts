/**
 * Deterministic quest/activity clock helpers shared by server tests and UI
 * countdowns. All boundaries are UTC Unix milliseconds, matching the project's
 * existing daily keys.
 */
import type { ActivityRewardRateRow, NewbieQuestRow } from '../schemas/quests-mail.schema.js';

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;

export const EMERGENCY_REFRESH_HOURS = [8, 12, 17, 21] as const;
// ref: js-origin/extracted/tables/device/activity_ranks.json（4 档 req=10/50/80/100）
// & device/activity_rewardrates.json（1..14 级 rate=100）& ActivityUI.cs:323-325（rate / 100）
export const ACTIVITY_CHEST_SCORE_CAP = 100;
export const ACTIVITY_BASE_LEVEL_RATE = 100;

export function utcDateKey(nowMs: number): string {
  return new Date(nowMs).toISOString().slice(0, 10);
}

/** Weekly reset key anchored to Tuesday 00:00 UTC (original weekly refresh). */
export function utcWeekKey(nowMs: number): string {
  const date = new Date(nowMs);
  const day = date.getUTCDay();
  const daysSinceTuesday = (day - 2 + 7) % 7;
  const tuesday = Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()) - daysSinceTuesday * DAY_MS;
  return `W:${utcDateKey(tuesday)}`;
}

export function utcMonthKey(nowMs: number): string {
  const date = new Date(nowMs);
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, '0')}`;
}

export interface EmergencyWindow {
  key: string;
  startAt: number;
  endsAt: number;
}

/** Original daily emergency windows refresh at 08:00 / 12:00 / 17:00 / 21:00 UTC. */
export function emergencyWindow(nowMs: number): EmergencyWindow {
  const date = new Date(nowMs);
  const dayStart = Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate());
  let startAt = dayStart + EMERGENCY_REFRESH_HOURS[EMERGENCY_REFRESH_HOURS.length - 1]! * HOUR_MS;
  let endsAt = dayStart + DAY_MS + EMERGENCY_REFRESH_HOURS[0]! * HOUR_MS;
  let hour = EMERGENCY_REFRESH_HOURS[EMERGENCY_REFRESH_HOURS.length - 1]!;
  let startDate = utcDateKey(startAt);
  for (let i = 0; i < EMERGENCY_REFRESH_HOURS.length; i += 1) {
    const boundary = dayStart + EMERGENCY_REFRESH_HOURS[i]! * HOUR_MS;
    if (nowMs < boundary) {
      endsAt = boundary;
      if (i === 0) {
        startAt = dayStart - (24 - EMERGENCY_REFRESH_HOURS[EMERGENCY_REFRESH_HOURS.length - 1]!) * HOUR_MS;
        hour = EMERGENCY_REFRESH_HOURS[EMERGENCY_REFRESH_HOURS.length - 1]!;
        startDate = utcDateKey(startAt);
      } else {
        startAt = dayStart + EMERGENCY_REFRESH_HOURS[i - 1]! * HOUR_MS;
        hour = EMERGENCY_REFRESH_HOURS[i - 1]!;
        startDate = utcDateKey(startAt);
      }
      break;
    }
  }
  return {
    key: `${startDate}:${String(hour).padStart(2, '0')}`,
    startAt,
    endsAt,
  };
}

export interface RefreshTypeLike {
  id: number;
  name?: string;
  idquest_refresh_type?: number;
}

/**
 * Resolve a quest period from quests.refresh_type and the original refresh-type
 * table. Legacy refresh_type=4 (`always`) is treated as a daily task because the
 * guild/nation quest rows are reset daily in P9.5.
 */
export function questPeriodKey(
  refreshTypeId: number,
  refreshType: RefreshTypeLike | undefined,
  nowMs: number,
): string {
  const name = (refreshType?.name ?? '').toLowerCase();
  if (refreshTypeId === 1 || name === 'never_refresh') return 'ONCE';
  if (refreshTypeId === 2 || name === 'emergency') return emergencyWindow(nowMs).key;
  if (name === 'weekly' || refreshType?.idquest_refresh_type === 6) return utcWeekKey(nowMs);
  if (name.includes('month')) return utcMonthKey(nowMs);
  if (refreshTypeId === 4 || name === 'daliy' || name === 'daily' || name === 'always' || name === 'activity') {
    return utcDateKey(nowMs);
  }
  if (refreshType?.idquest_refresh_type === 3 || refreshType?.idquest_refresh_type === 8) return utcDateKey(nowMs);
  return 'ONCE';
}

/** 任务目标值直接取已解码的 condition_param1（ZigZag 已在数据源解码，禁止再 /2）。 */
export function questTargetFromCondition(conditionParam1: number | undefined | null): number {
  return Math.max(1, Math.floor(conditionParam1 ?? 1));
}

export function newbieQuestTarget(row: Pick<NewbieQuestRow, 'newbie_quest_type' | 'param0'>): number {
  if ((row.newbie_quest_type === 1 || row.newbie_quest_type === 3 || row.newbie_quest_type === 7) && row.param0) {
    return Math.max(1, Math.floor(row.param0));
  }
  return 1;
}

export function activityLevelRate(
  playerLevel: number,
  rows: readonly Pick<ActivityRewardRateRow, 'id' | 'rate'>[],
): number {
  if (rows.length === 0) return ACTIVITY_BASE_LEVEL_RATE;
  const level = Math.max(1, Math.floor(playerLevel));
  let selected = rows[0]!;
  for (const row of rows) {
    if (row.id <= level && row.id >= selected.id) selected = row;
  }
  return Math.max(1, selected.rate);
}

export function scaleActivityReward(baseNum: number, levelRate: number): number {
  return Math.max(1, Math.round((baseNum * levelRate) / ACTIVITY_BASE_LEVEL_RATE));
}
