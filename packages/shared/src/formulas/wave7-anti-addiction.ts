/**
 * T7-E74 防沉迷纯公式（逐字对齐 PHASE-7-TASK-LIST.md §八 T7-E74 共享纯公式）。
 *
 * ref: PHASE-7-TASK-LIST.md §八 T7-E74 共享纯公式（L7460-7672）
 * ref: data/tables/seed/wave7-anti-addiction.json rules/texts 原文（原版 texts 20004/20005/21660）
 */

export type AntiAddictionRuntimeMode = 'standard' | 'minor';

export interface AntiAddictionRuleSet {
  readonly curfewStartSec: number;
  readonly curfewEndSec: number;
  readonly nonHolidayRemindSec: number;
  readonly nonHolidayLockSec: number;
  readonly holidayRemindStage1Sec: number;
  readonly holidayRemindStage2Sec: number;
  readonly holidayLockSec: number;
  readonly maxHeartbeatDeltaSec: number;
  readonly maxActiveSecondsCap: number;
}

export interface AntiAddictionTextSet {
  readonly title: string;
  readonly curfew: string;
  readonly onlineHourFmt: string;
  readonly fatigue: string;
  readonly fallbackOneHourText: string;
}

export interface AntiAddictionEvalInput {
  readonly enabled: boolean;
  readonly mode: AntiAddictionRuntimeMode;
  readonly nowMs: number;
  readonly activeSeconds: number;
  readonly lastRemindStage: number;
  readonly locked: boolean;
  readonly lockCode: string;
  readonly lockMessage: string;
  readonly holidayDates: readonly string[];
  readonly rules: AntiAddictionRuleSet;
  readonly texts: AntiAddictionTextSet;
}

export interface AntiAddictionEvalResult {
  readonly activeSeconds: number;
  readonly lastRemindStage: number;
  readonly isHoliday: boolean;
  readonly locked: boolean;
  readonly lockCode: string | null;
  readonly lockMessage: string | null;
  readonly remindDue: boolean;
  readonly remindStage: number;
  readonly remindText: string | null;
}

const DAY_MS = 86_400_000;
const OFFSET_UTC8_MS = 8 * 3_600_000;

export function antiAddictionDayKeyUtc8(nowMs: number): string {
  return new Date(Math.floor(nowMs) + OFFSET_UTC8_MS).toISOString().slice(0, 10);
}

export function secondsOfDayUtc8(nowMs: number): number {
  const pseudo = Math.floor(nowMs) + OFFSET_UTC8_MS;
  const rem = ((pseudo % DAY_MS) + DAY_MS) % DAY_MS;
  return Math.floor(rem / 1000);
}

/** 宵禁左闭右开：[curfewStartSec(22:00), 24:00) ∪ [0:00, curfewEndSec(08:00))。 */
export function isCurfewTime(
  nowMs: number,
  rules: Pick<AntiAddictionRuleSet, 'curfewStartSec' | 'curfewEndSec'>,
): boolean {
  const sec = secondsOfDayUtc8(nowMs);
  return sec >= rules.curfewStartSec || sec < rules.curfewEndSec;
}

export function isAntiAddictionHoliday(nowMs: number, holidayDates: readonly string[]): boolean {
  const key = antiAddictionDayKeyUtc8(nowMs);
  if (holidayDates.includes(key)) return true;
  const weekday = new Date(Math.floor(nowMs) + OFFSET_UTC8_MS).getUTCDay(); // 0 Sun .. 6 Sat
  return weekday === 0 || weekday === 6;
}

/** 心跳增量累加（clamp 0..maxHeartbeatDeltaSec，时钟回拨不计负值，单日封顶 maxActiveSecondsCap）。 */
export function accumulateHeartbeatSeconds(
  activeSeconds: number,
  lastHeartbeatMs: number,
  nowMs: number,
  maxDeltaSec: number,
  maxActiveCapSec: number,
): { nextActiveSeconds: number; nextLastHeartbeatMs: number; deltaSeconds: number; counted: boolean } {
  const rawDelta = Math.floor((Math.floor(nowMs) - Math.floor(lastHeartbeatMs)) / 1000);
  const delta = Math.min(Math.max(0, maxDeltaSec), Math.max(0, rawDelta));
  if (delta <= 0) {
    return {
      nextActiveSeconds: activeSeconds,
      nextLastHeartbeatMs: nowMs > lastHeartbeatMs ? Math.floor(nowMs) : lastHeartbeatMs,
      deltaSeconds: 0,
      counted: false,
    };
  }
  const nextActive = Math.min(maxActiveCapSec, Math.max(0, Math.floor(activeSeconds)) + delta);
  return {
    nextActiveSeconds: nextActive,
    nextLastHeartbeatMs: Math.floor(nowMs),
    deltaSeconds: delta,
    counted: true,
  };
}

function fillTemplate(template: string, arg: string | number): string {
  return template.replace(/\{0\}/g, String(arg));
}

/** 纯状态迁移（锁定状态优先于提醒弹窗；一次跨多档只弹当前最高档提醒一次，记录 lastRemindStage 防重复弹）。 */
export function evaluateAntiAddiction(input: AntiAddictionEvalInput): AntiAddictionEvalResult {
  const isHoliday = isAntiAddictionHoliday(input.nowMs, input.holidayDates);
  if (!input.enabled) {
    return {
      activeSeconds: 0,
      lastRemindStage: 0,
      isHoliday,
      locked: false,
      lockCode: null,
      lockMessage: null,
      remindDue: false,
      remindStage: 0,
      remindText: null,
    };
  }

  const r = input.rules;
  let locked = input.locked;
  let lockCode = input.lockCode || null;
  let lockMessage = input.lockMessage || null;

  // 1) 宵禁判定（仅 minor 模式）：宵禁时段强制锁 CURFEW；离开宵禁时段若锁类型为 CURFEW 自动解除，不影响 DAILY_LIMIT。
  if (input.mode === 'minor') {
    if (isCurfewTime(input.nowMs, input.rules)) {
      locked = true;
      lockCode = 'CURFEW';
      lockMessage = input.texts.curfew;
    } else if (lockCode === 'CURFEW') {
      locked = false;
      lockCode = null;
      lockMessage = null;
    }
  }

  // 2) 计算时长对应的档位与档位文案（1..N）
  const stage1Sec = isHoliday ? r.holidayRemindStage1Sec : r.nonHolidayRemindSec;
  const stage2Sec = isHoliday ? r.holidayRemindStage2Sec : r.nonHolidayLockSec;
  const stage3Sec = isHoliday ? r.holidayLockSec : null;

  const oneHourText = input.texts.onlineHourFmt
    ? fillTemplate(input.texts.onlineHourFmt, 1)
    : input.texts.fallbackOneHourText;

  let reachedStage = 0;
  let currentStageText: string | null = null;
  let limitReached = false;
  let limitText = input.texts.fatigue;

  if (input.activeSeconds >= stage1Sec) {
    reachedStage = 1;
    currentStageText = oneHourText;
  }
  if (isHoliday) {
    if (input.activeSeconds >= stage2Sec) {
      reachedStage = 2;
      currentStageText = fillTemplate(input.texts.onlineHourFmt, 2);
    }
    if (stage3Sec !== null && input.activeSeconds >= stage3Sec) {
      reachedStage = 3;
      currentStageText = input.texts.fatigue;
      limitReached = true;
      limitText = input.texts.fatigue;
    }
  } else {
    // 非节假日 stage 2 即 1.5h（5400s）锁定
    if (input.activeSeconds >= stage2Sec) {
      reachedStage = 2;
      currentStageText = input.texts.fatigue;
      limitReached = true;
      limitText = input.texts.fatigue;
    }
  }

  // 3) 应用日累计疲劳锁（当日不自动解除，跨日新行自然清零；CURFEW 与 DAILY_LIMIT 互斥记录当前锁因，若同时满足优先展示日疲劳锁）
  if (limitReached) {
    locked = true;
    lockCode = 'DAILY_LIMIT';
    lockMessage = limitText;
  }

  // 4) 提醒弹窗：仅当比上次已提醒档位更高且当前未锁定时弹出，并一次性推进 lastRemindStage
  let remindDue = false;
  let remindText: string | null = null;
  if (!locked && reachedStage > input.lastRemindStage && currentStageText) {
    remindDue = true;
    remindText = currentStageText;
  }

  const nextLastRemindStage = Math.max(input.lastRemindStage, reachedStage);

  return {
    activeSeconds: input.activeSeconds,
    lastRemindStage: nextLastRemindStage,
    isHoliday,
    locked,
    lockCode,
    lockMessage,
    remindDue,
    remindStage: nextLastRemindStage,
    remindText,
  };
}
