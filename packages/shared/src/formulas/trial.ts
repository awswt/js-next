/**
 * PARITY-F01 名将试炼（campaign type=3）共享公式。
 * 真源：js-origin/extracted/tables/device/trial_battle_bonuss.json / server_open_trial_awards.json
 * 证据：TrialUI.cs:458-482（宝箱发奖 8/30/37/4/7）、TrialUI.cs:535-561（rapid 同），
 *       trial_battle_bonuss 权重 enchant45 + money50 + fruit5 = 100。
 */

export interface TrialBonusRowInput {
  level: number;
  exp: string;
  stone_amount: string;
  stone_amount_max: string;
  enchant: number;
  enchant_amount: string;
  enchant_amount_max: string;
  money: number;
  money_amount: string;
  money_amount_max: string;
  fruit: number;
  fruit_amount: string;
  fruit_amount_max: string;
}

export interface TrialBonus {
  level: number;
  exp: number;
  money: number;
  stone: number;
  enchantpick: number;
  gold: number;
}

const FORMULA_ALLOWED = /^[0-9l+\-*/().\s]+$/;

/** 递归下降解析，仅支持数字、变量 l、+ - * / 与括号；禁止 eval / new Function。 */
export function evalTrialFormula(expr: string, levelVar: number): number {
  const src = String(expr ?? '');
  if (!src.trim() || !FORMULA_ALLOWED.test(src)) {
    throw new Error(`试炼奖励公式包含非法字符: ${src}`);
  }
  let pos = 0;
  const peek = (): string => src[pos] ?? '';
  const skipWs = (): void => {
    while (pos < src.length && /\s/.test(src[pos]!)) pos += 1;
  };
  const parseNumber = (): number => {
    skipWs();
    const start = pos;
    while (pos < src.length && /[0-9.]/.test(src[pos]!)) pos += 1;
    if (pos === start) throw new Error(`试炼奖励公式语法错误: ${src}`);
    const value = Number(src.slice(start, pos));
    if (!Number.isFinite(value)) throw new Error(`试炼奖励公式数值非法: ${src}`);
    return value;
  };
  const parsePrimary = (): number => {
    skipWs();
    const ch = peek();
    if (ch === '(') {
      pos += 1;
      const v = parseExpr();
      skipWs();
      if (peek() !== ')') throw new Error(`试炼奖励公式缺少右括号: ${src}`);
      pos += 1;
      return v;
    }
    if (ch === '-') {
      pos += 1;
      return -parsePrimary();
    }
    if (ch === '+') {
      pos += 1;
      return parsePrimary();
    }
    if (ch === 'l') {
      pos += 1;
      if (!Number.isFinite(levelVar)) throw new Error('试炼奖励公式变量 l 非有限数');
      return levelVar;
    }
    return parseNumber();
  };
  const parseTerm = (): number => {
    let left = parsePrimary();
    for (;;) {
      skipWs();
      const op = peek();
      if (op !== '*' && op !== '/') return left;
      pos += 1;
      const right = parsePrimary();
      if (op === '*') left *= right;
      else {
        if (right === 0) throw new Error(`试炼奖励公式除零: ${src}`);
        left /= right;
      }
    }
  };
  const parseExpr = (): number => {
    let left = parseTerm();
    for (;;) {
      skipWs();
      const op = peek();
      if (op !== '+' && op !== '-') return left;
      pos += 1;
      const right = parseTerm();
      left = op === '+' ? left + right : left - right;
    }
  };
  const result = parseExpr();
  skipWs();
  if (pos !== src.length) throw new Error(`试炼奖励公式存在多余字符: ${src}`);
  if (!Number.isFinite(result)) throw new Error(`试炼奖励公式结果非有限数: ${src}`);
  return result;
}

export type TrialRngSource = (() => number) | number;

function makeDraw(rng: TrialRngSource): () => number {
  if (typeof rng === 'number') {
    const v = Number.isFinite(rng) ? Math.min(1, Math.max(0, rng)) : 0;
    return () => v;
  }
  return () => {
    const v = rng();
    if (!Number.isFinite(v)) return 0;
    return Math.min(1, Math.max(0, v));
  };
}

/** min..max 闭区间整数；draw=0 取 min，draw=1 取 max（TODO confirm 原版区间语义）。 */
function drawInclusive(min: number, max: number, draw: number): number {
  const lo = Math.ceil(Math.min(min, max));
  const hi = Math.floor(Math.max(min, max));
  if (!Number.isFinite(lo) || !Number.isFinite(hi) || hi <= lo) return Math.max(0, lo);
  const span = hi - lo + 1;
  return Math.min(hi, lo + Math.floor(draw * span));
}

/** 按 trial_battle_bonuss 行结算一次宝箱奖励：exp 必得 + enchant(45)/money(50)/fruit(5) 三选一。 */
export function resolveTrialBonus(
  levelRow: TrialBonusRowInput,
  rng: TrialRngSource = Math.random,
  levelVar: number = levelRow.level,
): TrialBonus {
  const next = makeDraw(rng);
  const pick = next() * 100;
  const exp = Math.floor(evalTrialFormula(levelRow.exp, levelVar));
  const stone = Math.floor(evalTrialFormula(levelRow.stone_amount, levelVar));
  const bonus: TrialBonus = { level: levelRow.level, exp, money: 0, stone: 0, enchantpick: 0, gold: 0 };
  // 权重顺序：enchant(45) → money(50) → fruit/gold(5)，和 100；区间 random 使用同源 rng 的后续抽样。
  if (pick < levelRow.enchant) {
    bonus.enchantpick = drawInclusive(
      evalTrialFormula(levelRow.enchant_amount, levelVar),
      evalTrialFormula(levelRow.enchant_amount_max, levelVar),
      next(),
    );
  } else if (pick < levelRow.enchant + levelRow.money) {
    bonus.money = drawInclusive(
      evalTrialFormula(levelRow.money_amount, levelVar),
      evalTrialFormula(levelRow.money_amount_max, levelVar),
      next(),
    );
  } else {
    bonus.gold = drawInclusive(
      evalTrialFormula(levelRow.fruit_amount, levelVar),
      evalTrialFormula(levelRow.fruit_amount_max, levelVar),
      next(),
    );
  }
  // stone 在 trial_battle_bonuss 中恒为 0（stone_amount='0'）；保留字段对齐协议。
  void stone;
  return bonus;
}

export interface ServerOpenTrialAwardRow {
  day: number;
  exp: number;
}

/** BOSS 试炼胜利后试炼段位提升量（客户端不可见 trial_rank 计算来源，按每次晋级 1 级，inferred 待抓包确认）。 */
export const TRIAL_BOSS_RANK_PROMOTION = 1;

/**
 * 单次试炼战斗胜利 / BOSS 试炼胜利的经验结算公式。
 * ref: services/trial.ts 试炼战斗经验 = floor(trial_battle_bonuss.exp / 10)（l = 当前层，上限 5）。
 */
export function resolveTrialClearExp(levelVar: number): number {
  const l = Math.max(1, Math.min(5, Math.floor(levelVar)));
  return Math.max(1, Math.round(Math.floor(evalTrialFormula('4*l*5*l', l)) / 10));
}

/**
 * 试炼敌军按剩余兵力折算进场血量（texts 428「战斗后兵力保留不会回复」）。
 * 满编上限保持基准满编血量，当前血量按 remaining/full 比例计算，禁止反过来放大血量上限。
 */
export function resolveTrialEnemyUnitHp(
  baseMaxHp: number,
  fullSoldiers: number,
  remainingSoldiers: number,
): { maxHp: number; hp: number } {
  const full = Math.max(1, Math.floor(fullSoldiers));
  const remaining = Math.max(1, Math.min(full, Math.floor(remainingSoldiers)));
  const maxHp = Math.max(1, Math.round(baseMaxHp));
  return { maxHp, hp: Math.max(1, Math.round((maxHp * remaining) / full)) };
}

/** 开服试炼嘉奖：匹配 day 返回 exp，缺失返回 null（TrialUI.cs:494/592）。 */
export function resolveServerOpenTrialExp(
  rows: readonly ServerOpenTrialAwardRow[],
  serverOpenDay: number,
): number | null {
  const hit = rows.find((row) => row.day === serverOpenDay);
  return hit ? hit.exp : null;
}

/** 开服天数：等价 MainUI.CalcServerOpenRefreshDays，日切 05:00 (+08:00)，从 1 起算。 */
export function trialServerOpenRefreshDay(serverOpenTime: number, now: number): number {
  const DAY_MS = 86_400_000;
  // 05:00 (+08:00) = UTC 21:00（MainUI.cs:5525-5530 / 5539 get_Last_RefreshTime 以 05:00 为日切）。
  const LAST_REFRESH_UTC_MS = 21 * 3_600_000;
  const idx = Math.floor((now - LAST_REFRESH_UTC_MS) / DAY_MS);
  const lastRefresh = idx * DAY_MS + LAST_REFRESH_UTC_MS;
  return Math.max(1, Math.floor((lastRefresh - serverOpenTime) / DAY_MS + 1));
}
