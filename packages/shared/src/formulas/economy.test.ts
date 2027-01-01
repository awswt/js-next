import { describe, expect, it } from 'vitest';
import { calcBuildingAccelerateGoldCost } from './economy.js';

describe('calcBuildingAccelerateGoldCost 原版建筑加速元宝扣费公式', () => {
  it('按 ceil(timeSec / 1800) 计算，timeSec=0 时为 0', () => {
    // ref: js-origin source/Assembly-CSharp-firstpass/Database/Building.cs:122-141
    // public int goldConsume(int ts) { ... else { result = (int)Math.Ceiling((float)ts / 1800f); } }
    expect(calcBuildingAccelerateGoldCost(0)).toBe(0);
    expect(calcBuildingAccelerateGoldCost(1)).toBe(1);
    expect(calcBuildingAccelerateGoldCost(120)).toBe(1);
    expect(calcBuildingAccelerateGoldCost(1800)).toBe(1);
    expect(calcBuildingAccelerateGoldCost(1801)).toBe(2);
    expect(calcBuildingAccelerateGoldCost(3600)).toBe(2);
    expect(calcBuildingAccelerateGoldCost(5401)).toBe(4);
  });

  it('负数或非有限值抛 RangeError', () => {
    // ref: 任务单 M0-01 确定性函数约束（非法 timeSec 不得静默返回错误扣费）
    expect(() => calcBuildingAccelerateGoldCost(-1)).toThrow(RangeError);
    expect(() => calcBuildingAccelerateGoldCost(Number.NaN)).toThrow(RangeError);
    expect(() => calcBuildingAccelerateGoldCost(Number.POSITIVE_INFINITY)).toThrow(RangeError);
  });
});
