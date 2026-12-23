import { describe, expect, it } from 'vitest';
import {
  formatCompactNumber,
  formatCountdown,
  formatDurationText,
  formatNumber,
  formatRewards,
  formatSigned,
} from '../lib/format';

describe('格式化工具', () => {
  it('数字与紧凑格式', () => {
    expect(formatNumber(1234567)).toBe('1,234,567');
    expect(formatCompactNumber(999)).toBe('999');
    expect(formatCompactNumber(12345)).toMatch(/1\.2.*万/);
    expect(formatCompactNumber(123456789)).toMatch(/1\.2.*亿/);
    expect(formatSigned(12)).toBe('+12');
    expect(formatSigned(-3)).toBe('-3');
    expect(formatSigned(0)).toBe('0');
  });

  it('倒计时与时长', () => {
    expect(formatCountdown(0)).toBe('00:00');
    expect(formatCountdown(-100)).toBe('00:00');
    expect(formatCountdown(65_000)).toBe('01:05');
    expect(formatCountdown(3_665_000)).toBe('01:01:05');
    expect(formatDurationText(90)).toContain('1');
    expect(formatDurationText(0)).toBeTruthy();
  });

  it('奖励列表格式化', () => {
    expect(formatRewards([])).toBe('无额外奖励');
    const text = formatRewards([
      { type: 'COPPER', amount: 120 },
      { type: 'GOLD', amount: 5 },
      { type: 'CURRENCY', currencyId: 'reputation', currencyLabel: '声望', amount: 300 },
    ]);
    expect(text).toContain('120');
    expect(text).toContain('5');
    expect(text).toContain('声望 +300');
  });
});
