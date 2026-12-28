import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  MAX_PLAYER_LEVEL,
  PLAYER_EXP_REQUIRE_CHARACTERS,
  PLAYER_MAX_LEVEL_EXP_CAP,
  applyPlayerExpGain,
  playerExpToNext,
  playerMaxStoredExp,
} from './player-level.js';

describe('原版主角经验曲线与自动升级（exp_require_characters）', () => {
  it('120 档经验表与 data/tables/seed/battle-parity.json 逐档精确一致', () => {
    const parityPath = path.resolve(__dirname, '../../../../data/tables/seed/battle-parity.json');
    const parity = JSON.parse(fs.readFileSync(parityPath, 'utf8')) as {
      tables: { exp_require_characters: Array<{ level: number; exp: number }> };
    };
    const rows = parity.tables.exp_require_characters;
    expect(rows).toHaveLength(MAX_PLAYER_LEVEL);
    for (const row of rows) {
      expect(PLAYER_EXP_REQUIRE_CHARACTERS[row.level]).toBe(row.exp);
    }
  });

  it('playerExpToNext 按 level + 1 查表，满 120 级返回 0', () => {
    expect(playerExpToNext(1)).toBe(65);
    expect(playerExpToNext(2)).toBe(80);
    expect(playerExpToNext(60)).toBe(3_381_785);
    expect(playerExpToNext(119)).toBe(907_200_000);
    expect(playerExpToNext(120)).toBe(0);
    expect(playerMaxStoredExp(60)).toBe(3_381_784);
    expect(playerMaxStoredExp(120)).toBe(PLAYER_MAX_LEVEL_EXP_CAP);
  });

  it('未满级自动连续升级，Lv.60 获得 100,000 经验不升级可直接用于修为兑换', () => {
    const r1 = applyPlayerExpGain(1, 0, 65 + 80 + 20);
    expect(r1).toEqual({ level: 3, exp: 20, leveledUp: true });

    const r60 = applyPlayerExpGain(60, 0, 100_000);
    expect(r60).toEqual({ level: 60, exp: 100_000, leveledUp: false });
  });

  it('升至 120 级后停止升级并封顶经验，不溢出', () => {
    const capped = applyPlayerExpGain(119, 0, 907_200_000 + 2_000_000_000);
    expect(capped).toEqual({
      level: MAX_PLAYER_LEVEL,
      exp: PLAYER_MAX_LEVEL_EXP_CAP,
      leveledUp: true,
    });
  });

  it('非正等级、非有限数与负/零/小数经验均安全兜底不产生 NaN', () => {
    expect(playerExpToNext(0)).toBe(65);
    expect(playerExpToNext(-5)).toBe(65);
    expect(playerExpToNext(Number.NaN)).toBe(65);
    expect(playerExpToNext(Number.POSITIVE_INFINITY)).toBe(65);

    expect(applyPlayerExpGain(0, -10, -50)).toEqual({ level: 1, exp: 0, leveledUp: false });
    expect(applyPlayerExpGain(Number.NaN, Number.NaN, Number.POSITIVE_INFINITY)).toEqual({
      level: 1,
      exp: 0,
      leveledUp: false,
    });
    expect(applyPlayerExpGain(1, 0.9, 64.9)).toEqual({ level: 1, exp: 64, leveledUp: false });
    expect(applyPlayerExpGain(1, 10, 0)).toEqual({ level: 1, exp: 10, leveledUp: false });
  });
});
