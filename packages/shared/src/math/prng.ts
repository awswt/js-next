/**
 * 确定性伪随机数生成器 — Mulberry32。
 *
 * 战斗与掉落只允许依赖「输入 Seed」，严禁调用 Math.random()。
 * 同一个 seed 永远产生同一串 [0, 1) 浮点数；概率为 0 或 1 时不会消耗随机序列。
 */

export interface SeededRng {
  /** 返回 [0, 1) 的下一个 32 位浮点数 */
  next(): number;
  /** 返回 [min, max) 区间内的浮点数 */
  range(min: number, max: number): number;
  /** 以 rate 概率返回 true；rate<=0 恒 false，rate>=1 恒 true（均不消耗随机数） */
  chance(rate: number): boolean;
}

export function createSeededRng(seed: number): SeededRng {
  if (!Number.isFinite(seed)) {
    throw new RangeError('PRNG seed must be a finite number');
  }
  let state = seed >>> 0;

  const next = (): number => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };

  const range = (min: number, max: number): number => {
    if (!Number.isFinite(min) || !Number.isFinite(max) || max < min) {
      throw new RangeError(`Invalid PRNG range: [${min}, ${max}]`);
    }
    return min + (max - min) * next();
  };

  const chance = (rate: number): boolean => {
    if (!Number.isFinite(rate)) {
      throw new RangeError(`Invalid probability: ${rate}`);
    }
    if (rate <= 0) return false;
    if (rate >= 1) return true;
    return next() < rate;
  };

  return Object.freeze({ next, range, chance });
}
