/**
 * 62 校场夺帅纯公式单测。
 * ref: PHASE-7-TASK-LIST.md §六 T7-D1 §5 公式与 §9 测试要求
 */
import { describe, expect, it } from 'vitest';
import {
  DRAFT_DEFAULT_SLOTS,
  autoPickPoolId,
  defaultDraftPlacement,
  draftTurnSide,
  resolveFirstSide,
  rollDraftDice,
  validateDraftPlacement,
} from '../formulas/wave7-draft-duel.js';

describe('62 校场夺帅纯公式', () => {
  it('1-2-2-1 选将顺序：先手 HOST 时 HOST,GUEST,GUEST,HOST,HOST,GUEST', () => {
    // ref: PHASE-7-TASK-LIST.md §六 6183 1-2-2-1 顺序
    expect([0, 1, 2, 3, 4, 5].map((s) => draftTurnSide(s, 'HOST'))).toEqual([
      'HOST',
      'GUEST',
      'GUEST',
      'HOST',
      'HOST',
      'GUEST',
    ]);
    expect([0, 1, 2, 3, 4, 5].map((s) => draftTurnSide(s, 'GUEST'))).toEqual([
      'GUEST',
      'HOST',
      'HOST',
      'GUEST',
      'GUEST',
      'HOST',
    ]);
  });

  it('rollDraftDice 与 resolveFirstSide 对同一 seed 确定性复现，点数恒在 1..6 且非平局时大者先手', () => {
    // ref: PHASE-7-TASK-LIST.md §六 6179 掷骰结果 firstSide 由 rollDraftDice(seed) 决定
    for (const seed of [1, 7, 42, 123456, 0xffffffff]) {
      const a = rollDraftDice(seed);
      const b = rollDraftDice(seed);
      expect(a).toEqual(b);
      expect(a.diceHost).toBeGreaterThanOrEqual(1);
      expect(a.diceHost).toBeLessThanOrEqual(6);
      expect(a.diceGuest).toBeGreaterThanOrEqual(1);
      expect(a.diceGuest).toBeLessThanOrEqual(6);
      if (a.diceHost !== a.diceGuest) {
        expect(a.winnerSide).toBe(a.diceHost > a.diceGuest ? 'HOST' : 'GUEST');
      }
    }
    // 意愿相反：直接按意愿，不掷骰判胜
    const hostFirst = resolveFirstSide({ hostWish: 1, guestWish: 2, seed: 99 });
    expect(hostFirst.firstSide).toBe('HOST');
    expect(hostFirst.reason).toBe('WISH');
    const guestFirst = resolveFirstSide({ hostWish: 2, guestWish: 1, seed: 99 });
    expect(guestFirst.firstSide).toBe('GUEST');
    expect(guestFirst.reason).toBe('WISH');
    // 双方都选先手：走掷骰分支，与 rollDraftDice 一致
    const bothFirst = resolveFirstSide({ hostWish: 1, guestWish: 1, seed: 12345 });
    const rolled = rollDraftDice(12345);
    expect(bothFirst.reason).toBe('DICE');
    expect(bothFirst.firstSide).toBe(rolled.winnerSide);
    expect(bothFirst.diceHost).toBe(rolled.diceHost);
    expect(bothFirst.diceGuest).toBe(rolled.diceGuest);
  });

  it('autoPickPoolId 确定性选择且永不选已占用（由调用方传入剩余池），空池返回 null', () => {
    // ref: PHASE-7-TASK-LIST.md §六 6196 自动选将从 81 池选出不重复的 6 个将
    const pool = Array.from({ length: 81 }, (_, i) => i + 1);
    const p1 = autoPickPoolId(pool, 2026, 0);
    const p2 = autoPickPoolId(pool, 2026, 0);
    expect(p1).toBe(p2);
    expect(pool).toContain(p1);
    expect(autoPickPoolId([], 2026, 0)).toBeNull();
    // 自动选将 6 手去重
    const used = new Set<number>();
    for (let step = 0; step < 6; step += 1) {
      const remain = pool.filter((id) => !used.has(id));
      const pick = autoPickPoolId(remain, 2026, step);
      expect(pick).not.toBeNull();
      expect(used.has(pick!)).toBe(false);
      used.add(pick!);
    }
    expect(used.size).toBe(6);
  });

  it('默认布阵落到 [0,1,3]；validateDraftPlacement 拒绝对方武将、重复槽位、数量不足', () => {
    // ref: PHASE-7-TASK-LIST.md §六 6152/6187 默认槽 [0,1,3] 与布阵校验
    expect(DRAFT_DEFAULT_SLOTS).toEqual([0, 1, 3]);
    expect(defaultDraftPlacement([10, 11, 12])).toEqual([
      { presetGeneralId: 10, slot: 0 },
      { presetGeneralId: 11, slot: 1 },
      { presetGeneralId: 12, slot: 3 },
    ]);
    expect(
      validateDraftPlacement(
        [
          { presetGeneralId: 10, slot: 0 },
          { presetGeneralId: 11, slot: 1 },
          { presetGeneralId: 12, slot: 3 },
        ],
        [10, 11, 12],
      ),
    ).toEqual({ ok: true });
    const foreign = validateDraftPlacement(
      [
        { presetGeneralId: 20, slot: 0 },
        { presetGeneralId: 11, slot: 1 },
        { presetGeneralId: 12, slot: 3 },
      ],
      [10, 11, 12],
    );
    expect(foreign.ok).toBe(false);
    if (!foreign.ok) expect(foreign.message).toContain('只能使用本场已选定的 3 名武将');
    expect(
      validateDraftPlacement(
        [
          { presetGeneralId: 10, slot: 0 },
          { presetGeneralId: 11, slot: 0 },
          { presetGeneralId: 12, slot: 3 },
        ],
        [10, 11, 12],
      ).ok,
    ).toBe(false);
    expect(
      validateDraftPlacement(
        [
          { presetGeneralId: 10, slot: 0 },
          { presetGeneralId: 11, slot: 1 },
        ],
        [10, 11, 12],
      ).ok,
    ).toBe(false);
  });
});
