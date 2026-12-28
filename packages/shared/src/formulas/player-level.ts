/**
 * 原版主角升级经验曲线（exp_require_characters，1..120 级）与自动升级公式。
 *
 * 规则对齐原版 Character.cs addExp：
 * - 查当前等级 level + 1 对应的 exp_require_character.exp 作为升下一级所需经验；
 * - 未达 120 级上限时自动消耗经验连续升级，剩余经验保留在角色 exp 中；
 * - 达到 MAX_PLAYER_LEVEL（120）后停止升级，经验可继续累计并封顶于 120 级上限值减 1，
 *   以支持满级后继续使用修为兑换消耗经验且避免 32 位整数溢出。
 */

export const MAX_PLAYER_LEVEL = 120;

/** 原版 device/exp_require_characters.json 完整 120 档（下标 1..120 对应表内 level 1..120）。 */
export const PLAYER_EXP_REQUIRE_CHARACTERS: Readonly<Record<number, number>> = Object.freeze({
  1: 65,
  2: 65,
  3: 80,
  4: 105,
  5: 140,
  6: 190,
  7: 475,
  8: 610,
  9: 760,
  10: 930,
  11: 1120,
  12: 1995,
  13: 2340,
  14: 2715,
  15: 3555,
  16: 4020,
  17: 4160,
  18: 4515,
  19: 5040,
  20: 5595,
  21: 6050,
  22: 6795,
  23: 9920,
  24: 15820,
  25: 31760,
  26: 80000,
  27: 103100,
  28: 121600,
  29: 124740,
  30: 135000,
  31: 161600,
  32: 173800,
  33: 186600,
  34: 199800,
  35: 213600,
  36: 228000,
  37: 242800,
  38: 258200,
  39: 274000,
  40: 290400,
  41: 354445,
  42: 400536,
  43: 451918,
  44: 509428,
  45: 573768,
  46: 645920,
  47: 726807,
  48: 817446,
  49: 918867,
  50: 1032196,
  51: 1158615,
  52: 1299178,
  53: 1455120,
  54: 1627536,
  55: 1817557,
  56: 2026150,
  57: 2254404,
  58: 2503280,
  59: 2773596,
  60: 3066174,
  61: 3381785,
  62: 3721144,
  63: 4084962,
  64: 4473888,
  65: 4888681,
  66: 5330340,
  67: 5799880,
  68: 6298704,
  69: 6828759,
  70: 7392384,
  71: 7992790,
  72: 8634120,
  73: 9321710,
  74: 10062368,
  75: 10864671,
  76: 11739490,
  77: 12700054,
  78: 13762872,
  79: 14947845,
  80: 16279112,
  81: 17785650,
  82: 19501980,
  83: 21468909,
  84: 23734698,
  85: 26355585,
  86: 29397520,
  87: 32936544,
  88: 37060966,
  89: 41872089,
  90: 47486124,
  91: 54035690,
  92: 61671890,
  93: 70566048,
  94: 80911864,
  95: 92927837,
  96: 106859790,
  97: 122983224,
  98: 141606584,
  99: 163074105,
  100: 187769324,
  101: 227492900,
  102: 258951500,
  103: 294554600,
  104: 334764900,
  105: 380086500,
  106: 431067500,
  107: 488302900,
  108: 552437900,
  109: 624170900,
  110: 704257100,
  111: 726322950,
  112: 745113600,
  113: 764224650,
  114: 783658800,
  115: 803418750,
  116: 823507200,
  117: 843926850,
  118: 864680400,
  119: 885770550,
  120: 907200000,
});

/** 满 120 级后的经验累计封顶值（表内 120 档经验值 - 1）。 */
export const PLAYER_MAX_LEVEL_EXP_CAP = PLAYER_EXP_REQUIRE_CHARACTERS[MAX_PLAYER_LEVEL]! - 1;

/**
 * 查询主角当前等级升到下一级所需经验（对应原版 get_exp_require_character(level + 1)）。
 * 达到 MAX_PLAYER_LEVEL（120）时返回 0。
 */
export function playerExpToNext(level: number): number {
  const safeLevel = Number.isFinite(level) ? Math.max(1, Math.floor(level)) : 1;
  if (safeLevel >= MAX_PLAYER_LEVEL) return 0;
  return PLAYER_EXP_REQUIRE_CHARACTERS[safeLevel + 1] ?? PLAYER_EXP_REQUIRE_CHARACTERS[MAX_PLAYER_LEVEL]!;
}

/** 当前等级可存经验上限（未满级为下一级所需经验 - 1，满级为 PLAYER_MAX_LEVEL_EXP_CAP）。 */
export function playerMaxStoredExp(level: number): number {
  const next = playerExpToNext(level);
  return next > 0 ? next - 1 : PLAYER_MAX_LEVEL_EXP_CAP;
}

export interface PlayerExpGainResult {
  level: number;
  exp: number;
  leveledUp: boolean;
}

/**
 * 原版主角加经验与自动升级结算（Character.addExp 同构）。
 */
export function applyPlayerExpGain(
  currentLevel: number,
  currentExp: number,
  delta: number,
): PlayerExpGainResult {
  const safeLevelInput = Number.isFinite(currentLevel) ? Math.floor(currentLevel) : 1;
  const safeExpInput = Number.isFinite(currentExp) ? Math.max(0, Math.floor(currentExp)) : 0;
  const safeDelta = Number.isFinite(delta) ? Math.max(0, Math.floor(delta)) : 0;
  const startLevel = Math.min(MAX_PLAYER_LEVEL, Math.max(1, safeLevelInput));
  let level = startLevel;
  let exp = safeExpInput + safeDelta;

  while (level < MAX_PLAYER_LEVEL) {
    const need = playerExpToNext(level);
    if (need <= 0 || exp < need) break;
    exp -= need;
    level += 1;
  }

  if (level >= MAX_PLAYER_LEVEL) {
    level = MAX_PLAYER_LEVEL;
    exp = Math.min(PLAYER_MAX_LEVEL_EXP_CAP, Math.max(0, exp));
  }

  return {
    level,
    exp,
    leveledUp: level > startLevel,
  };
}
