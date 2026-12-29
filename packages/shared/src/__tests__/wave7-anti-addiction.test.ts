/**
 * T7-E74 防沉迷纯公式测试。
 *
 * ref: data/tables/seed/wave7-anti-addiction.json rules/texts 原文（原版 texts 20004/20005/21660 与 anti_addicteds 4 行）
 * ref: PHASE-7-TASK-LIST.md §八 T7-E74 §8 共享纯公式测试清单 1-4
 */
import { describe, expect, it } from 'vitest';
import {
  accumulateHeartbeatSeconds,
  antiAddictionDayKeyUtc8,
  evaluateAntiAddiction,
  isAntiAddictionHoliday,
  isCurfewTime,
  secondsOfDayUtc8,
  type AntiAddictionEvalInput,
  type AntiAddictionRuleSet,
  type AntiAddictionTextSet,
} from '../formulas/wave7-anti-addiction.js';

// ref: data/tables/seed/wave7-anti-addiction.json rules 字段
const RULES: AntiAddictionRuleSet = {
  curfewStartSec: 79200,
  curfewEndSec: 28800,
  nonHolidayRemindSec: 3600,
  nonHolidayLockSec: 5400,
  holidayRemindStage1Sec: 3600,
  holidayRemindStage2Sec: 7200,
  holidayLockSec: 10800,
  maxHeartbeatDeltaSec: 60,
  maxActiveSecondsCap: 86400,
};

// ref: data/tables/seed/wave7-anti-addiction.json texts 字段（原版 texts 21660/20004/20005/20014）
const TEXTS: AntiAddictionTextSet = {
  title: '防沉迷',
  curfew: '未成年人在22:00到次日8:00之间无法进行游戏，请下线休息',
  onlineHourFmt: '您累计在线时间已满{0}小时。',
  fatigue:
    '您已经进入疲劳游戏时间，您的游戏收益将降为正常值的50％，为了您的健康，请尽快下线休息，做适当身体活动，合理安排学习生活。',
  fallbackOneHourText: '您已连续在线满1小时，请注意适当休息，保护身心健康。',
};

/** UTC+8 2027-01-12（周二，非节假日）10:00:00。 */
const WORKDAY_10AM = Date.UTC(2027, 0, 12, 2, 0, 0);
/** UTC+8 2027-01-09（周六）20:00:00。 */
const SATURDAY_EVENING = Date.UTC(2027, 0, 9, 12, 0, 0);
/** UTC+8 2027-01-11（周一）20:00:00。 */
const MONDAY_EVENING = Date.UTC(2027, 0, 11, 12, 0, 0);

function makeInput(overrides: Partial<AntiAddictionEvalInput> = {}): AntiAddictionEvalInput {
  return {
    enabled: true,
    mode: 'standard',
    nowMs: WORKDAY_10AM,
    activeSeconds: 0,
    lastRemindStage: 0,
    locked: false,
    lockCode: '',
    lockMessage: '',
    holidayDates: [],
    rules: RULES,
    texts: TEXTS,
    ...overrides,
  };
}

describe('T7-E74 防沉迷纯公式', () => {
  it('UTC+8 日键与当日秒数在午夜正确切分', () => {
    // ref: 原版 texts 21660 宵禁口径按北京时间（UTC+8）自然日
    expect(antiAddictionDayKeyUtc8(Date.UTC(2027, 0, 12, 13, 59, 59))).toBe('2027-01-12');
    expect(antiAddictionDayKeyUtc8(Date.UTC(2027, 0, 12, 16, 0, 0))).toBe('2027-01-13');
    expect(secondsOfDayUtc8(Date.UTC(2027, 0, 12, 13, 59, 59))).toBe(79199);
    expect(secondsOfDayUtc8(Date.UTC(2027, 0, 12, 16, 0, 0))).toBe(0);
  });

  it('宵禁时间左闭右开边界（22:00 含、次日 08:00 不含）', () => {
    // ref: data/tables/seed/wave7-anti-addiction.json rules.curfewStartSec=79200 / curfewEndSec=28800
    expect(isCurfewTime(Date.UTC(2027, 0, 12, 13, 59, 59), RULES)).toBe(false); // 21:59:59
    expect(isCurfewTime(Date.UTC(2027, 0, 12, 14, 0, 0), RULES)).toBe(true); // 22:00:00
    expect(isCurfewTime(Date.UTC(2027, 0, 12, 23, 59, 59), RULES)).toBe(true); // 次日 07:59:59
    expect(isCurfewTime(Date.UTC(2027, 0, 13, 0, 0, 0), RULES)).toBe(false); // 次日 08:00:00
  });

  it('节假日判定：周六周日为节假日，工作日仅 holidayDates 命中时为节假日', () => {
    // ref: 任务卡 §3 节假日定义（UTC+8 周六、周日或 holidayDates 列表内）
    expect(isAntiAddictionHoliday(SATURDAY_EVENING, [])).toBe(true);
    expect(isAntiAddictionHoliday(MONDAY_EVENING, [])).toBe(false);
    expect(isAntiAddictionHoliday(MONDAY_EVENING, ['2027-01-11'])).toBe(true);
  });

  it('心跳增量 clamp 0..60 与时钟回拨归零', () => {
    // ref: data/tables/seed/wave7-anti-addiction.json rules.maxHeartbeatDeltaSec=60 / maxActiveSecondsCap=86400
    const hourLater = accumulateHeartbeatSeconds(120, 1_000_000, 1_000_000 + 3_600_000, 60, 86400);
    expect(hourLater.deltaSeconds).toBe(60);
    expect(hourLater.counted).toBe(true);
    expect(hourLater.nextActiveSeconds).toBe(180);
    expect(hourLater.nextLastHeartbeatMs).toBe(1_000_000 + 3_600_000);

    const rollback = accumulateHeartbeatSeconds(120, 1_000_000, 1_000_000 - 5_000, 60, 86400);
    expect(rollback.deltaSeconds).toBe(0);
    expect(rollback.counted).toBe(false);
    expect(rollback.nextActiveSeconds).toBe(120);
    expect(rollback.nextLastHeartbeatMs).toBe(1_000_000);

    const fractional = accumulateHeartbeatSeconds(0, 1_000_000, 1_000_000 + 23_700, 60, 86400);
    expect(fractional.deltaSeconds).toBe(23);
    expect(fractional.counted).toBe(true);
    expect(fractional.nextActiveSeconds).toBe(23);

    const capped = accumulateHeartbeatSeconds(86_390, 1_000_000, 1_000_000 + 60_000, 60, 86400);
    expect(capped.deltaSeconds).toBe(60);
    expect(capped.nextActiveSeconds).toBe(86400);
  });

  it('evaluateAntiAddiction 非节假日档位：1h 提醒不锁、同档不重复、1.5h 疲劳锁', () => {
    // ref: 原版 texts 20004（onlineHourFmt）与 texts 20005（fatigue）；种子 nonHolidayRemindSec=3600 / nonHolidayLockSec=5400
    const before = evaluateAntiAddiction(makeInput({ activeSeconds: 3599 }));
    expect(before.remindDue).toBe(false);
    expect(before.locked).toBe(false);
    expect(before.lockCode).toBeNull();
    expect(before.remindText).toBeNull();

    const oneHour = evaluateAntiAddiction(makeInput({ activeSeconds: 3600 }));
    expect(oneHour.remindDue).toBe(true);
    expect(oneHour.remindText).toBe('您累计在线时间已满1小时。');
    expect(oneHour.remindText ?? '').toContain('1小时');
    expect(oneHour.locked).toBe(false);
    expect(oneHour.lockCode).toBeNull();
    expect(oneHour.lastRemindStage).toBe(1);
    expect(oneHour.isHoliday).toBe(false);

    const sameStageAgain = evaluateAntiAddiction(
      makeInput({ activeSeconds: 3700, lastRemindStage: oneHour.lastRemindStage }),
    );
    expect(sameStageAgain.remindDue).toBe(false);
    expect(sameStageAgain.remindText).toBeNull();
    expect(sameStageAgain.locked).toBe(false);

    const fatigueLock = evaluateAntiAddiction(
      makeInput({ activeSeconds: 5400, lastRemindStage: oneHour.lastRemindStage }),
    );
    expect(fatigueLock.locked).toBe(true);
    expect(fatigueLock.lockCode).toBe('DAILY_LIMIT');
    expect(fatigueLock.lockMessage ?? '').toContain('疲劳游戏时间');
    expect(fatigueLock.lockMessage ?? '').toContain('50％');
    expect(fatigueLock.remindDue).toBe(false);
  });

  it('onlineHourFmt 为空模板时回退 fallbackOneHourText', () => {
    // ref: data/tables/seed/wave7-anti-addiction.json texts.fallbackOneHourText（原版 texts 914 为空行）
    const result = evaluateAntiAddiction(
      makeInput({ activeSeconds: 3600, texts: { ...TEXTS, onlineHourFmt: '' } }),
    );
    expect(result.remindDue).toBe(true);
    expect(result.remindText).toBe(TEXTS.fallbackOneHourText);
    expect(result.locked).toBe(false);
  });

  it('evaluateAntiAddiction 节假日档位：1h/2h 分别提醒、3h 疲劳锁定', () => {
    // ref: 种子 holidayRemindStage1Sec=3600 / holidayRemindStage2Sec=7200 / holidayLockSec=10800
    const oneHour = evaluateAntiAddiction(
      makeInput({ nowMs: SATURDAY_EVENING, activeSeconds: 3600 }),
    );
    expect(oneHour.isHoliday).toBe(true);
    expect(oneHour.remindDue).toBe(true);
    expect(oneHour.remindText).toBe('您累计在线时间已满1小时。');
    expect(oneHour.locked).toBe(false);

    const twoHours = evaluateAntiAddiction(
      makeInput({ nowMs: SATURDAY_EVENING, activeSeconds: 7200, lastRemindStage: 1 }),
    );
    expect(twoHours.remindDue).toBe(true);
    expect(twoHours.remindText).toBe('您累计在线时间已满2小时。');
    expect(twoHours.remindText ?? '').toContain('2小时');
    expect(twoHours.locked).toBe(false);
    expect(twoHours.lastRemindStage).toBe(2);

    const threeHours = evaluateAntiAddiction(
      makeInput({ nowMs: SATURDAY_EVENING, activeSeconds: 10800, lastRemindStage: 2 }),
    );
    expect(threeHours.locked).toBe(true);
    expect(threeHours.lockCode).toBe('DAILY_LIMIT');
    expect(threeHours.lockMessage ?? '').toContain('疲劳游戏时间');
    expect(threeHours.remindDue).toBe(false);
  });

  it('minor 模式宵禁锁定与次日 08:00 自动解除，且不误解 DAILY_LIMIT', () => {
    // ref: 原版 texts 21660「未成年人在22:00到次日8:00之间无法进行游戏，请下线休息」
    const curfew = evaluateAntiAddiction(
      makeInput({
        mode: 'minor',
        nowMs: Date.UTC(2027, 0, 12, 14, 0, 0), // UTC+8 22:00:00
        activeSeconds: 10,
      }),
    );
    expect(curfew.locked).toBe(true);
    expect(curfew.lockCode).toBe('CURFEW');
    expect(curfew.lockMessage).toBe(TEXTS.curfew);
    expect(curfew.lockMessage ?? '').toContain('22:00');
    expect(curfew.lockMessage ?? '').toContain('8:00');

    const nextMorning = evaluateAntiAddiction(
      makeInput({
        mode: 'minor',
        nowMs: Date.UTC(2027, 0, 13, 0, 0, 0), // UTC+8 次日 08:00:00
        activeSeconds: 10,
        locked: true,
        lockCode: 'CURFEW',
        lockMessage: TEXTS.curfew,
      }),
    );
    expect(nextMorning.locked).toBe(false);
    expect(nextMorning.lockCode).toBeNull();
    expect(nextMorning.lockMessage).toBeNull();

    const dailyLimitKept = evaluateAntiAddiction(
      makeInput({
        mode: 'minor',
        nowMs: Date.UTC(2027, 0, 13, 0, 0, 0),
        activeSeconds: 5410,
        locked: true,
        lockCode: 'DAILY_LIMIT',
        lockMessage: TEXTS.fatigue,
      }),
    );
    expect(dailyLimitKept.locked).toBe(true);
    expect(dailyLimitKept.lockCode).toBe('DAILY_LIMIT');
    expect(dailyLimitKept.lockMessage).toBe(TEXTS.fatigue);
  });

  it('关闭态 evaluateAntiAddiction 恒返回不可见且不锁', () => {
    // ref: 任务卡 §1 最高优先级铁律：ANTI_ADDICTION_ENABLED 默认关闭零打扰
    const result = evaluateAntiAddiction(
      makeInput({ enabled: false, activeSeconds: 20000, locked: true, lockCode: 'DAILY_LIMIT' }),
    );
    expect(result.activeSeconds).toBe(0);
    expect(result.remindDue).toBe(false);
    expect(result.remindText).toBeNull();
    expect(result.locked).toBe(false);
    expect(result.lockCode).toBeNull();
    expect(result.lockMessage).toBeNull();
  });
});
