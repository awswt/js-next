import { describe, expect, it } from 'vitest';
import {
  currentBusinessDayStartMs,
  formatDurationHms,
  formatOriginalText,
  formatWoodWarNumber,
  getUtc8BusinessDayKey,
  nextDailyHourMsUtc8,
  stripOriginalRichText,
} from './wave7-common.js';

describe('wave7-common 统一底座纯函数', () => {
  it('stripOriginalRichText 剥离颜色/加粗控制码并保留换行（#n → 换行）', () => {
    // ref: 任务单 §1.6 stripOriginalRichText 契约（#c=RRGGBB、#b=0/1、#n 控制码）
    expect(stripOriginalRichText('#c=FF8800#b=1热情\n#c=FFFFFF冷却时间#n下一行')).toBe(
      '热情\n冷却时间\n下一行',
    );
    expect(stripOriginalRichText('#b=0#c=00aaFF仅保留文本\r\n第二行')).toBe(
      '仅保留文本\n第二行',
    );
    // ref: 任务单 §1.6「非字符串返回空串」
    expect(stripOriginalRichText(null)).toBe('');
    expect(stripOriginalRichText(123)).toBe('');
  });

  it('formatOriginalText 先清洗控制码再按 {0}{1} 替换，缺省占位符原样保留', () => {
    // ref: 任务单 §1.6 formatOriginalText 模板占位符 {0} {1} ... 替换契约
    expect(formatOriginalText('#c=FF8800{0}#b=1 第{1}名 {2}', '邀请', 3)).toBe(
      '邀请 第3名 {2}',
    );
    expect(formatOriginalText('无占位符 {x}', 'a')).toBe('无占位符 {x}');
  });

  it('getUtc8BusinessDayKey 按 UTC+8 05:00 业务日切（UTC 21:00 为分界）', () => {
    // ref: 任务单 §1.6「UTC+8 每日 05:00 业务日键」；05:00 UTC+8 = 前一日 21:00 UTC
    expect(getUtc8BusinessDayKey(Date.UTC(2026, 5, 1, 20, 59, 59))).toBe('2026-06-01');
    expect(getUtc8BusinessDayKey(Date.UTC(2026, 5, 1, 21, 0, 0))).toBe('2026-06-02');
    expect(getUtc8BusinessDayKey(Date.UTC(2026, 5, 1, 21, 30, 0))).toBe('2026-06-02');
  });

  it('nextDailyHourMsUtc8 返回下一次 UTC+8 指定整点，整点已到则顺延次日', () => {
    // ref: 任务单 §1.6 nextDailyHourMsUtc8 说明：now = UTC 2026-06-01 00:00（UTC+8 08:00）
    // 同日 20:00 UTC+8 = 12:00 UTC；次日 05:00 UTC+8 = 前一日 21:00 UTC
    const now = Date.UTC(2026, 5, 1, 0, 0, 0);
    expect(nextDailyHourMsUtc8(now, 20)).toBe(Date.UTC(2026, 5, 1, 12, 0, 0));
    expect(nextDailyHourMsUtc8(now, 5)).toBe(Date.UTC(2026, 5, 1, 21, 0, 0));
    // 恰好 20:00 UTC+8 时严格推进到次日 20:00（+24h）
    const exactly = Date.UTC(2026, 5, 1, 12, 0, 0);
    expect(nextDailyHourMsUtc8(exactly, 20)).toBe(Date.UTC(2026, 5, 2, 12, 0, 0));
  });

  it('currentBusinessDayStartMs 返回所属 UTC+8 05:00 周期起点', () => {
    // ref: 任务单 §1.6 currentBusinessDayStartMs 契约（UTC+8 05:00 日切）
    // UTC+8 06-02 05:30 → 周期起点 UTC+8 06-02 05:00 = UTC 06-01 21:00
    expect(currentBusinessDayStartMs(Date.UTC(2026, 5, 1, 21, 30, 0))).toBe(
      Date.UTC(2026, 5, 1, 21, 0, 0),
    );
    // UTC+8 06-02 04:59 → 仍在上一业务日（起点 UTC+8 06-01 05:00 = UTC 05-31 21:00）
    expect(currentBusinessDayStartMs(Date.UTC(2026, 5, 1, 20, 59, 0))).toBe(
      Date.UTC(2026, 4, 31, 21, 0, 0),
    );
  });

  it('formatDurationHms 对齐原版 HH:MM:SS / MM:SS 风格', () => {
    // ref: 任务单 §1.6 formatDurationHms，对齐原版 Global.getFormatTime 风格
    expect(formatDurationHms(0)).toBe('00:00');
    expect(formatDurationHms(59)).toBe('00:59');
    expect(formatDurationHms(3599)).toBe('59:59');
    expect(formatDurationHms(3600)).toBe('01:00:00');
    expect(formatDurationHms(3661)).toBe('01:01:01');
    expect(formatDurationHms(-5)).toBe('00:00');
  });

  it('formatWoodWarNumber 以 10 万为万单位阈值、1 亿为亿单位阈值', () => {
    // ref: 任务单 §1.6 formatWoodWarNumber，对齐 WoodWarUI.cs:499-504 万单位逻辑
    expect(formatWoodWarNumber(99999)).toBe('99999');
    expect(formatWoodWarNumber(100000)).toBe('10万');
    expect(formatWoodWarNumber(123456)).toBe('12.3万');
    expect(formatWoodWarNumber(1000000)).toBe('100万');
    expect(formatWoodWarNumber(100000000)).toBe('1.00亿');
    expect(formatWoodWarNumber(123456789)).toBe('1.23亿');
    expect(formatWoodWarNumber(-1)).toBe('0');
  });
});
