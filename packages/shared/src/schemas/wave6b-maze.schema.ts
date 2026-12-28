/**
 * Wave 6B · T6B-7 大富翁迷宫与限时试炼迷宫（Ch.37）共享契约。
 *
 * - 配置表 `trial-maze.json` 的 Zod Schema（46 张迷宫、32 张模板、12 张原版表派生池）；
 * - REST 请求/响应 Schema（`/api/v1/maze/*`）；
 * - 安全数学求值器 `evaluateMazeExpression`（白名单递归下降；禁止 eval / new Function）。
 */
import { z } from 'zod';
import { BattleReportSchema } from '../battle/types.js';
import { PlayerStateResponseSchema } from './api.schema.js';
import { RewardSchema } from './tables.schema.js';

/* -------------------------------------------------------------------------- */
/* 配置表 Schema（data/tables/seed/trial-maze.json）                           */
/* -------------------------------------------------------------------------- */

/** 解码后的逻辑类型：1 寻游、2 隐藏、3 限时活动、4 资源迷宫。 */
export const TRIAL_MAZE_TRIAL_TYPES = [1, 2, 3, 4] as const;
export const TRIAL_MAZE_FILES = 'trial-maze.json' as const;

const IntSchema = z.number().int();
const NonNegIntSchema = z.number().int().min(0);
const PositiveIntSchema = z.number().int().positive();

export const TrialMazeScheduleSchema = z.object({
  start: NonNegIntSchema,
  end: NonNegIntSchema,
});
export type TrialMazeSchedule = z.infer<typeof TrialMazeScheduleSchema>;

export const TrialMazeInfoSchema = z.object({
  trialId: PositiveIntSchema,
  name: z.string().min(1),
  type: z.number().int(),
  level: PositiveIntSchema,
  enterLevel: PositiveIntSchema,
  nextTrial: PositiveIntSchema.nullable(),
  templateId: PositiveIntSchema,
  settingId: PositiveIntSchema,
  startHp: PositiveIntSchema,
  godTurnNum: PositiveIntSchema,
  /** -1 表示不限回合；正数表示可用的掷骰回合上限。 */
  turnLimit: IntSchema.min(-1),
  schedule: TrialMazeScheduleSchema.nullable(),
});
export type TrialMazeInfo = z.infer<typeof TrialMazeInfoSchema>;

export const TrialMazeLayoutCellSchema = z.object({
  /** 原始模板坐标有符号，服务端生成棋盘时按 minX/minY 归一化。 */
  x: IntSchema,
  y: IntSchema,
  connect: NonNegIntSchema,
  type: IntSchema,
});
export type TrialMazeLayoutCell = z.infer<typeof TrialMazeLayoutCellSchema>;

export const TrialMazeBlockAssetSchema = z.object({
  type: PositiveIntSchema,
  label: z.string(),
  asset: z.string(),
});

export const TrialMazeBlockSettingSchema = z.object({
  assetType: PositiveIntSchema,
  weight: NonNegIntSchema,
  resourceId: PositiveIntSchema.nullable(),
});
export type TrialMazeBlockSetting = z.infer<typeof TrialMazeBlockSettingSchema>;

export const TrialMazeObjectSettingSchema = z.object({
  resourceId: PositiveIntSchema,
  w1: NonNegIntSchema,
  w2: NonNegIntSchema,
  w3: NonNegIntSchema,
});
export type TrialMazeObjectSetting = z.infer<typeof TrialMazeObjectSettingSchema>;

export const TrialMazeResourceSchema = z.object({
  id: PositiveIntSchema,
  name: z.string(),
  type: NonNegIntSchema,
});
export type TrialMazeResource = z.infer<typeof TrialMazeResourceSchema>;

export const TrialMazeResourceItemSchema = z.object({
  id: PositiveIntSchema,
  resourceId: PositiveIntSchema,
  type: NonNegIntSchema,
  idtemplate: IntSchema.nullable(),
  param0: IntSchema.nullable(),
  minExpr: z.string(),
  maxExpr: z.string(),
  weight: PositiveIntSchema,
});
export type TrialMazeResourceItem = z.infer<typeof TrialMazeResourceItemSchema>;

export const TrialMazeExchangeSideSchema = z.object({
  treasure: NonNegIntSchema,
  amount: NonNegIntSchema,
});
export const TrialMazeExchangeGainSchema = TrialMazeExchangeSideSchema.extend({
  param0: IntSchema.nullable(),
});

export const TrialMazeWorshipExchangeSchema = z.object({
  id: PositiveIntSchema,
  weight: PositiveIntSchema,
  cost1: TrialMazeExchangeSideSchema,
  gain1: TrialMazeExchangeGainSchema,
  cost2: TrialMazeExchangeSideSchema,
  gain2: TrialMazeExchangeGainSchema,
});
export type TrialMazeWorshipExchange = z.infer<typeof TrialMazeWorshipExchangeSchema>;

export const TrialMazeWorshipInfoSchema = z.object({
  id: PositiveIntSchema,
  genId: IntSchema,
  text: z.string(),
});

export const TrialMazeStaminaConfigSchema = z.object({
  limit: PositiveIntSchema,
  refreshSec: PositiveIntSchema,
  buyGold: PositiveIntSchema,
  buyLimit: NonNegIntSchema,
  buyAmount: PositiveIntSchema,
});
export type TrialMazeStaminaConfig = z.infer<typeof TrialMazeStaminaConfigSchema>;

export const TrialMazeBuyTemplateSchema = z.object({
  id: PositiveIntSchema,
  type: NonNegIntSchema,
  countMin: NonNegIntSchema,
  countMax: NonNegIntSchema,
  gold: NonNegIntSchema,
});
export type TrialMazeBuyTemplate = z.infer<typeof TrialMazeBuyTemplateSchema>;

export const TrialMazePricesSchema = z.object({
  remoteDiceGold: NonNegIntSchema,
  summonGodGold: NonNegIntSchema,
  banishGodGold: NonNegIntSchema,
});
export type TrialMazePrices = z.infer<typeof TrialMazePricesSchema>;

export const TrialMazeTableFileSchema = z.object({
  version: z.literal(1),
  stamina: TrialMazeStaminaConfigSchema,
  buyTemplates: z.array(TrialMazeBuyTemplateSchema),
  mazes: z.array(TrialMazeInfoSchema).min(1),
  templates: z.record(z.string(), z.array(TrialMazeLayoutCellSchema).min(1)),
  blockAssets: z.array(TrialMazeBlockAssetSchema),
  backgrounds: z.record(z.string(), z.string()),
  blockSettings: z.record(z.string(), z.array(TrialMazeBlockSettingSchema)),
  objectSettings: z.record(z.string(), z.array(TrialMazeObjectSettingSchema)),
  resources: z.array(TrialMazeResourceSchema),
  resourceItems: z.array(TrialMazeResourceItemSchema),
  worshipExchanges: z.array(TrialMazeWorshipExchangeSchema),
  worshipInfos: z.array(TrialMazeWorshipInfoSchema),
});
export type TrialMazeTableFile = z.infer<typeof TrialMazeTableFileSchema>;

/* -------------------------------------------------------------------------- */
/* 安全数学求值器（白名单递归下降；支持四则、括号、一元负号、取整/最值函数）  */
/* -------------------------------------------------------------------------- */

export class MazeExpressionError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'MazeExpressionError';
  }
}

const MAZE_EXPR_MAX_LENGTH = 200;
const MAZE_EXPR_MAX_DEPTH = 32;
const MAZE_EXPR_FUNCTIONS = new Set(['floor', 'ceil', 'round', 'abs', 'min', 'max', 'pow']);

interface MazeExprToken {
  kind: 'number' | 'ident' | 'op' | 'lparen' | 'rparen' | 'comma' | 'end';
  text: string;
  value?: number;
}

function tokenizeMazeExpression(source: string): MazeExprToken[] {
  const tokens: MazeExprToken[] = [];
  let index = 0;
  while (index < source.length) {
    const ch = source[index]!;
    if (ch === ' ' || ch === '\t' || ch === '\n' || ch === '\r') {
      index += 1;
      continue;
    }
    if (ch >= '0' && ch <= '9') {
      const start = index;
      while (index < source.length && source[index]! >= '0' && source[index]! <= '9') index += 1;
      if (source[index] === '.') {
        index += 1;
        while (index < source.length && source[index]! >= '0' && source[index]! <= '9') index += 1;
      }
      const text = source.slice(start, index);
      const value = Number(text);
      if (!Number.isFinite(value)) throw new MazeExpressionError(`非法数字: ${text}`);
      tokens.push({ kind: 'number', text, value });
      continue;
    }
    if ((ch >= 'a' && ch <= 'z') || (ch >= 'A' && ch <= 'Z') || ch === '_') {
      const start = index;
      while (index < source.length && /[A-Za-z0-9_]/.test(source[index]!)) index += 1;
      tokens.push({ kind: 'ident', text: source.slice(start, index) });
      continue;
    }
    if (ch === '+' || ch === '-' || ch === '*' || ch === '/' || ch === '^') {
      tokens.push({ kind: 'op', text: ch });
      index += 1;
      continue;
    }
    if (ch === '(') {
      tokens.push({ kind: 'lparen', text: ch });
      index += 1;
      continue;
    }
    if (ch === ')') {
      tokens.push({ kind: 'rparen', text: ch });
      index += 1;
      continue;
    }
    if (ch === ',') {
      tokens.push({ kind: 'comma', text: ch });
      index += 1;
      continue;
    }
    throw new MazeExpressionError(`表达式包含不允许的字符: ${ch}`);
  }
  tokens.push({ kind: 'end', text: '' });
  return tokens;
}

/**
 * 白名单数学表达式求值（禁止动态执行字符串）。
 *
 * 文法：expr := term (('+'|'-') term)*；term := unary (('*'|'/') unary)*；
 * unary := ('+'|'-') unary | power；power := primary ('^' unary)?；
 * 优先级：一元 +/- 低于幂（-2^2 = -4），幂右结合且指数可带一元负号（2^-2 = 0.25）。
 * primary := number | `l` | '(' expr ')' | func '(' args ')'。
 * 仅允许变量 `l` 与函数 floor/ceil/round/abs/min/max/pow。
 */
export function evaluateMazeExpression(expression: string, level: number): number {
  if (typeof expression !== 'string') throw new MazeExpressionError('表达式必须为字符串');
  if (expression.length === 0 || expression.length > MAZE_EXPR_MAX_LENGTH) {
    throw new MazeExpressionError('表达式长度非法');
  }
  const levelValue = Number.isFinite(level) ? level : 0;
  const tokens = tokenizeMazeExpression(expression);
  let position = 0;
  let depth = 0;

  const peek = (): MazeExprToken => tokens[position]!;
  const consume = (): MazeExprToken => tokens[position++]!;

  const applyFunction = (name: string, args: number[]): number => {
    const need = (min: number, max: number): void => {
      if (args.length < min || args.length > max) {
        throw new MazeExpressionError(`函数 ${name} 参数个数非法`);
      }
    };
    switch (name) {
      case 'floor':
        need(1, 1);
        return Math.floor(args[0]!);
      case 'ceil':
        need(1, 1);
        return Math.ceil(args[0]!);
      case 'round':
        need(1, 1);
        return Math.round(args[0]!);
      case 'abs':
        need(1, 1);
        return Math.abs(args[0]!);
      case 'min':
        need(1, 16);
        return Math.min(...args);
      case 'max':
        need(1, 16);
        return Math.max(...args);
      case 'pow':
        need(2, 2);
        return Math.pow(args[0]!, args[1]!);
      default:
        throw new MazeExpressionError(`不支持的函数: ${name}`);
    }
  };

  const parseExpression = (): number => {
    let value = parseTerm();
    while (peek().kind === 'op' && (peek().text === '+' || peek().text === '-')) {
      const op = consume().text;
      const right = parseTerm();
      value = op === '+' ? value + right : value - right;
    }
    return value;
  };

  const parseTerm = (): number => {
    let value = parseUnary();
    while (peek().kind === 'op' && (peek().text === '*' || peek().text === '/')) {
      const op = consume().text;
      const right = parseUnary();
      if (op === '*') value *= right;
      else {
        if (right === 0) throw new MazeExpressionError('除数不能为 0');
        value /= right;
      }
    }
    return value;
  };

  const parsePower = (): number => {
    const base = parsePrimary();
    if (peek().kind === 'op' && peek().text === '^') {
      consume();
      depth += 1;
      if (depth > MAZE_EXPR_MAX_DEPTH) throw new MazeExpressionError('表达式嵌套过深');
      const exponent = parseUnary();
      depth -= 1;
      return Math.pow(base, exponent);
    }
    return base;
  };

  const parseUnary = (): number => {
    const token = peek();
    if (token.kind === 'op' && (token.text === '+' || token.text === '-')) {
      consume();
      depth += 1;
      if (depth > MAZE_EXPR_MAX_DEPTH) throw new MazeExpressionError('表达式嵌套过深');
      const value = parseUnary();
      depth -= 1;
      return token.text === '-' ? -value : value;
    }
    return parsePower();
  };

  const parsePrimary = (): number => {
    const token = consume();
    if (token.kind === 'number') return token.value!;
    if (token.kind === 'ident') {
      if (peek().kind === 'lparen') {
        const name = token.text;
        if (!MAZE_EXPR_FUNCTIONS.has(name)) throw new MazeExpressionError(`不支持的函数: ${name}`);
        consume();
        const args: number[] = [];
        depth += 1;
        if (depth > MAZE_EXPR_MAX_DEPTH) throw new MazeExpressionError('表达式嵌套过深');
        if (peek().kind !== 'rparen') {
          args.push(parseExpression());
          while (peek().kind === 'comma') {
            consume();
            args.push(parseExpression());
          }
        }
        depth -= 1;
        if (peek().kind !== 'rparen') throw new MazeExpressionError('缺少右括号');
        consume();
        return applyFunction(name, args);
      }
      if (token.text === 'l') return levelValue;
      throw new MazeExpressionError(`未知标识符: ${token.text}`);
    }
    if (token.kind === 'lparen') {
      depth += 1;
      if (depth > MAZE_EXPR_MAX_DEPTH) throw new MazeExpressionError('表达式嵌套过深');
      const value = parseExpression();
      depth -= 1;
      if (peek().kind !== 'rparen') throw new MazeExpressionError('缺少右括号');
      consume();
      return value;
    }
    throw new MazeExpressionError(`意外的记号: ${token.text || token.kind}`);
  };

  const result = parseExpression();
  if (peek().kind !== 'end') throw new MazeExpressionError(`表达式存在多余内容: ${peek().text}`);
  if (!Number.isFinite(result)) throw new MazeExpressionError('表达式结果非有限数');
  return result;
}

/** 求值并取非负整数（用于奖励数量/格子数值区间）。异常由调用方决定回退策略。 */
export function evaluateMazeExpressionInt(expression: string, level: number): number {
  const value = evaluateMazeExpression(expression, level);
  return Math.max(0, Math.round(value));
}

/* -------------------------------------------------------------------------- */
/* 运行时棋盘与动作协议                                                        */
/* -------------------------------------------------------------------------- */

export const TRIAL_MAZE_BLOCK_LABELS: Readonly<Record<number, string>> = {
  1: '入口格',
  2: '出口格',
  3: '小怪格',
  4: '生命格',
  5: '钱堆格',
  6: '银镐格',
  7: '元宝格',
  8: '骰子格',
  9: '机会格',
  10: '兑换格',
  11: '玄铁格',
};

export const TRIAL_MAZE_ACTION = {
  DICE: 1,
  REMOTE_DICE: 2,
  SELECT_DIR: 3,
  FIGHT: 4,
  MONEY_LOTTERY: 5,
  CHANCE_LOTTERY: 6,
  SUMMON_GOD: 7,
  BANISH_GOD: 8,
  BUY_STAMINA: 9,
  BUY_REMOTE_DICE: 10,
  BUY_STAMINA_MOVE: 11,
  BUY_STAMINA_REMOTE_DICE: 12,
  SELECT_EXCHANGE: 13,
  SETTLE: 14,
} as const;

export const TRIAL_MAZE_RESULT = {
  OK: 1,
  INVALID_MAZE: 2,
  INVALID_ACTION: 3,
  INTERNAL_ERROR: 4,
  NO_STAMINA: 5,
  NO_HP: 6,
  NO_GOLD: 7,
  NO_GOD: 8,
  CANNOT_BUY_STAMINA: 9,
  NO_ENOUGH_RESOURCE: 10,
  INVALID_EXCHANGE: 11,
  CANNOT_EXCHANGE: 12,
} as const;

export const TRIAL_MAZE_DIRECTIONS: readonly { dx: number; dy: number }[] = [
  { dx: -1, dy: 0 },
  { dx: 1, dy: 0 },
  { dx: 0, dy: -1 },
  { dx: 0, dy: 1 },
];

export const TrialMazeBlockTypeSchema = z.number().int().min(1).max(11);

export const TrialMazeBoardCellSchema = z.object({
  id: PositiveIntSchema,
  x: NonNegIntSchema,
  y: NonNegIntSchema,
  connect: NonNegIntSchema,
  type: TrialMazeBlockTypeSchema,
  /** 事件池资源 id（怪物池/财宝池/机会池/兑换池） */
  resourceId: NonNegIntSchema.nullable().default(null),
  /** 附加参数（怪物等级 / 特殊对象参数） */
  param0: NonNegIntSchema.nullable().default(null),
});
export type TrialMazeBoardCell = z.infer<typeof TrialMazeBoardCellSchema>;

export const TrialMazeBoardSchema = z.object({
  width: PositiveIntSchema,
  height: PositiveIntSchema,
  cells: z.array(TrialMazeBoardCellSchema),
  historyFinished: z.boolean().optional(),
});
export type TrialMazeBoard = z.infer<typeof TrialMazeBoardSchema>;

export const TrialMazeExchangeOfferSchema = z.object({
  offerId: PositiveIntSchema,
  cost: z.object({ treasure: NonNegIntSchema, amount: PositiveIntSchema, label: z.string() }),
  gain: z.object({
    treasure: NonNegIntSchema,
    amount: PositiveIntSchema,
    param0: IntSchema.nullable(),
    label: z.string(),
  }),
});
export type TrialMazeExchangeOffer = z.infer<typeof TrialMazeExchangeOfferSchema>;

export const TrialMazePendingEventSchema = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('dir'),
    fromCellId: PositiveIntSchema,
    stepsLeft: PositiveIntSchema,
    selectDirs: NonNegIntSchema,
  }),
  z.object({
    kind: z.literal('battle'),
    cellId: PositiveIntSchema,
    poolId: PositiveIntSchema,
    monsterLevel: PositiveIntSchema,
    monsterName: z.string(),
    isBoss: z.boolean().optional(),
  }),
  z.object({
    kind: z.literal('chance'),
    cellId: PositiveIntSchema,
    poolId: PositiveIntSchema,
  }),
  z.object({
    kind: z.literal('exchange'),
    cellId: PositiveIntSchema,
    offers: z.array(TrialMazeExchangeOfferSchema),
  }),
]);
export type TrialMazePendingEvent = z.infer<typeof TrialMazePendingEventSchema>;

export const TrialMazeRunStatusSchema = z.enum(['ACTIVE', 'FINISHED', 'ABANDONED', 'HP_0', 'TURN_0']);
export type TrialMazeRunStatus = z.infer<typeof TrialMazeRunStatusSchema>;

export const TrialMazeStaminaViewSchema = z.object({
  stamina: NonNegIntSchema,
  limit: PositiveIntSchema,
  nextRefreshAt: NonNegIntSchema,
  refreshSec: PositiveIntSchema,
  buyTimes: NonNegIntSchema,
  buyLimit: NonNegIntSchema,
  buyGold: PositiveIntSchema,
  nextBuyGold: PositiveIntSchema,
});
export type TrialMazeStaminaView = z.infer<typeof TrialMazeStaminaViewSchema>;

export const TrialMazeRunViewSchema = z.object({
  trialId: PositiveIntSchema,
  seed: NonNegIntSchema,
  status: TrialMazeRunStatusSchema,
  startedAt: PositiveIntSchema,
  finishedAt: NonNegIntSchema.nullable(),
  templateId: PositiveIntSchema,
  background: z.string(),
  board: TrialMazeBoardSchema,
  player: z.object({
    x: NonNegIntSchema,
    y: NonNegIntSchema,
    cellId: PositiveIntSchema,
    dir: NonNegIntSchema,
    hp: NonNegIntSchema,
    maxHp: PositiveIntSchema,
    turn: NonNegIntSchema,
    godId: NonNegIntSchema,
    godTurns: NonNegIntSchema,
    remoteDice: NonNegIntSchema,
  }),
  phase: z.enum(['IDLE', 'DIRECTION', 'BATTLE', 'CHANCE', 'EXCHANGE']),
  pending: TrialMazePendingEventSchema.nullable(),
  selectDirMask: NonNegIntSchema,
  /** -1 表示不限回合 */
  turnLimit: IntSchema.min(-1),
  /** 剩余可掷骰回合；不限回合时为 null */
  turnRemaining: NonNegIntSchema.nullable(),
  stamina: TrialMazeStaminaViewSchema,
});
export type TrialMazeRunView = z.infer<typeof TrialMazeRunViewSchema>;

export const TrialMazeListItemSchema = z.object({
  trialId: PositiveIntSchema,
  name: z.string(),
  type: IntSchema,
  typeLabel: z.string(),
  level: PositiveIntSchema,
  enterLevel: PositiveIntSchema,
  templateId: PositiveIntSchema,
  unlocked: z.boolean(),
  unlockHint: z.string(),
  windowOpen: z.boolean(),
  schedule: TrialMazeScheduleSchema.nullable(),
  status: z.enum([
    'AVAILABLE',
    'LOCKED',
    'WINDOW_CLOSED',
    'IN_PROGRESS',
    'FINISHED',
    'ABANDONED',
    'HP_0',
    'TURN_0',
  ]),
});
export type TrialMazeListItem = z.infer<typeof TrialMazeListItemSchema>;

export const TrialMazeListResponseSchema = z.object({
  stamina: TrialMazeStaminaViewSchema,
  prices: TrialMazePricesSchema,
  mazes: z.array(TrialMazeListItemSchema),
});
export type TrialMazeListResponse = z.infer<typeof TrialMazeListResponseSchema>;

export const TrialMazeEnterResponseSchema = z.object({
  run: TrialMazeRunViewSchema,
  playerState: PlayerStateResponseSchema,
});
export type TrialMazeEnterResponse = z.infer<typeof TrialMazeEnterResponseSchema>;

export const TrialMazeActionRequestSchema = z.object({
  action: z.number().int().min(1).max(14),
  diceNum: z.number().int().min(1).max(6).optional(),
  selectDir: z.number().int().min(0).max(3).optional(),
  offerId: z.number().int().min(1).max(100000).optional(),
  /** 购买类动作（买体力/遥控骰子/体力礼包）的幂等键；缺省时由服务端为每次真实购买生成唯一键。 */
  idempotencyKey: z.string().trim().min(1).max(128).optional(),
});
export type TrialMazeActionRequest = z.infer<typeof TrialMazeActionRequestSchema>;

export const TrialMazeChanceResultSchema = z.object({
  /** 1 宝物 / 2 传送 / 3 生命 / 4 怪物 / 5 钥匙 / 6 骰子 / 7 神仙 / 8 宝箱 / 9 精英。 */
  targetType: z.number().int().min(1).max(9),
  label: z.string(),
  detail: z.string(),
  teleportCellId: PositiveIntSchema.nullable(),
  hiddenTrialId: PositiveIntSchema.nullable(),
  godId: z.number().int().min(2).max(6).nullable(),
  diceCount: NonNegIntSchema.nullable(),
});
export type TrialMazeChanceResult = z.infer<typeof TrialMazeChanceResultSchema>;

export const TrialMazeMoneyGodBonusSchema = z.object({
  roll: z.number().int().min(0).max(9999),
  rewards: z.array(RewardSchema),
});
export type TrialMazeMoneyGodBonus = z.infer<typeof TrialMazeMoneyGodBonusSchema>;

export const TrialMazeActionResponseSchema = z.object({
  action: z.number().int(),
  result: z.number().int(),
  message: z.string(),
  run: TrialMazeRunViewSchema,
  rewards: z.array(RewardSchema),
  goldConsumed: NonNegIntSchema,
  dice: z.object({ value: z.number().int().min(1).max(6) }).nullable(),
  battleReport: BattleReportSchema.nullable(),
  activeGod: z.number().int().min(0).max(6).optional(),
  godFinish: z.boolean().optional(),
  moneyGodBonus: TrialMazeMoneyGodBonusSchema.nullable().optional(),
  chanceResult: TrialMazeChanceResultSchema.nullable().optional(),
  path: z.array(PositiveIntSchema).optional(),
  playerState: PlayerStateResponseSchema,
});
export type TrialMazeActionResponse = z.infer<typeof TrialMazeActionResponseSchema>;
