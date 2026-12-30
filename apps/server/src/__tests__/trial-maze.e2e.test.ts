/**
 * Wave 6B · T6B-7 大富翁迷宫 / 限时试炼迷宫：共享求值器单测 + 服务端 E2E 验收。
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import {
  ApiErrorResponseSchema,
  AuthResponseSchema,
  MazeExpressionError,
  TRIAL_MAZE_ACTION,
  TRIAL_MAZE_DIRECTIONS,
  TRIAL_MAZE_RESULT,
  TrialMazeActionResponseSchema,
  TrialMazeEnterResponseSchema,
  TrialMazeListResponseSchema,
  createSeededRng,
  evaluateMazeExpression,
  evaluateMazeExpressionInt,
  resolveTreasureCost,
  resolveTreasureReward,
  type TrialMazeActionRequest,
  type TrialMazeActionResponse,
  type TrialMazeBoard,
  type TrialMazeEnterResponse,
  type TrialMazeRunView,
} from '@js/shared';
import { buildApp } from '../app.js';
import { createRepositories } from '../db/repositories.js';
import { ensureWave6bMazeSchema } from '../db/wave6b-maze.schema.js';
import { wave6bMazeRoutes } from '../routes/wave6b-maze.js';
import {
  applyTrialMazeAction,
  buildExchangeOffers,
  generateTrialMazeBoard,
  loadTrialMazeTable,
} from '../services/trial-maze.js';

const TEST_SECRET = 'wave6b-trial-maze-e2e-secret-0123456789';
const BASE_NOW = Date.UTC(2026, 11, 28, 8, 0, 0);
const WINDOW_START_SEC = 1787616000;
const WINDOW_END_SEC = 1788652800;
const apps = new Set<FastifyInstance>();

// 主代理尚未把路由注册进 routes/index.ts 时，由测试自行挂载；注册后自动跳过，避免重复路由。
const routesIndexSource = readFileSync(fileURLToPath(new URL('../routes/index.ts', import.meta.url)), 'utf8');
const parentRegistersMazeRoutes = routesIndexSource.includes('wave6b-maze');

interface TestHarness {
  app: FastifyInstance;
  playerId: string;
  headers: Record<string, string>;
  setNow: (ms: number) => void;
  advance: (ms: number) => void;
  sql: (sqlText: string, args?: (string | number | null)[]) => Promise<{ rows: Record<string, unknown>[] }>;
}

async function openHarness(startNow = BASE_NOW): Promise<TestHarness> {
  const clock = { now: startNow };
  let seedCounter = 1000;
  const app = await buildApp({
    logger: false,
    databaseUrl: ':memory:',
    jwtSecret: TEST_SECRET,
    now: () => clock.now,
    seedGenerator: () => {
      seedCounter += 1;
      return seedCounter;
    },
    authRateLimit: false,
    gmEnabled: false,
    gmAccount: false,
    redisUrl: null,
  });
  apps.add(app);
  if (!parentRegistersMazeRoutes) {
    await app.register(wave6bMazeRoutes, { prefix: '/api/v1' });
  }
  await ensureWave6bMazeSchema(app.context.db);

  const res = await app.inject({ method: 'POST', url: '/api/v1/auth/guest', payload: {} });
  expect(res.statusCode).toBe(201);
  const auth = AuthResponseSchema.parse(res.json());
  const sql = async (
    sqlText: string,
    args: (string | number | null)[] = [],
  ): Promise<{ rows: Record<string, unknown>[] }> => {
    const result = (await app.context.db.client.execute({ sql: sqlText, args })) as {
      rows?: Record<string, unknown>[];
    };
    return { rows: result.rows ?? [] };
  };
  return {
    app,
    playerId: auth.playerId,
    headers: { authorization: `Bearer ${auth.token}` },
    setNow: (ms: number) => {
      clock.now = ms;
    },
    advance: (ms: number) => {
      clock.now += ms;
    },
    sql,
  };
}

afterEach(async () => {
  for (const app of [...apps]) {
    apps.delete(app);
    await app.close();
  }
});

async function getJson<T>(
  h: TestHarness,
  url: string,
  parse: (value: unknown) => T,
): Promise<T> {
  const res = await h.app.inject({ method: 'GET', url, headers: h.headers });
  expect(res.statusCode, res.body).toBe(200);
  return parse(res.json());
}

async function enterMaze(h: TestHarness, trialId: number): Promise<TrialMazeEnterResponse> {
  return getJson(h, `/api/v1/maze/${trialId}`, (value) => TrialMazeEnterResponseSchema.parse(value));
}

async function postAction(
  h: TestHarness,
  trialId: number,
  payload: TrialMazeActionRequest,
): Promise<TrialMazeActionResponse> {
  const res = await h.app.inject({
    method: 'POST',
    url: `/api/v1/maze/${trialId}/action`,
    headers: h.headers,
    payload,
  });
  expect(res.statusCode, res.body).toBe(200);
  return TrialMazeActionResponseSchema.parse(res.json());
}

async function setPlayer(
  h: TestHarness,
  patch: { level?: number; gold?: number; copper?: number; spirit?: number },
): Promise<void> {
  const sets: string[] = [];
  const args: (string | number | null)[] = [];
  if (patch.level !== undefined) {
    sets.push('level = ?');
    args.push(patch.level);
  }
  if (patch.gold !== undefined) {
    sets.push('gold = ?');
    args.push(patch.gold);
  }
  if (patch.copper !== undefined) {
    sets.push('copper = ?');
    args.push(patch.copper);
  }
  if (patch.spirit !== undefined) {
    sets.push('spirit = ?');
    args.push(patch.spirit);
  }
  if (sets.length === 0) return;
  args.push(h.playerId);
  await h.sql(`UPDATE players SET ${sets.join(', ')} WHERE id = ?`, args);
}

async function seedPending(h: TestHarness, trialId: number, pending: unknown): Promise<void> {
  await h.sql('UPDATE player_maze_runs SET pending_event_json = ? WHERE player_id = ? AND trial_id = ?', [
    JSON.stringify(pending),
    h.playerId,
    trialId,
  ]);
}

async function runRow(h: TestHarness, trialId: number): Promise<Record<string, unknown> | undefined> {
  const result = await h.sql('SELECT * FROM player_maze_runs WHERE player_id = ? AND trial_id = ?', [
    h.playerId,
    trialId,
  ]);
  return result.rows[0];
}

function assertError(res: { statusCode: number; json: () => unknown }, status: number, code: string): void {
  expect(res.statusCode).toBe(status);
  expect(ApiErrorResponseSchema.parse(res.json()).code).toBe(code);
}

function reachableFrom(board: TrialMazeBoard, startId: number): Set<number> {
  const byId = new Map(board.cells.map((cell) => [cell.id, cell] as const));
  const byPos = new Map(board.cells.map((cell) => [`${cell.x},${cell.y}`, cell] as const));
  const start = byId.get(startId);
  const seen = new Set<number>();
  if (!start) return seen;
  const queue = [start];
  seen.add(start.id);
  while (queue.length > 0) {
    const current = queue.shift()!;
    for (let dir = 0; dir < TRIAL_MAZE_DIRECTIONS.length; dir += 1) {
      if ((current.connect & (1 << dir)) === 0) continue;
      const delta = TRIAL_MAZE_DIRECTIONS[dir]!;
      const next = byPos.get(`${current.x + delta.dx},${current.y + delta.dy}`);
      if (!next || seen.has(next.id)) continue;
      seen.add(next.id);
      queue.push(next);
    }
  }
  return seen;
}

async function addCurrency(h: TestHarness, currency: string, amount: number): Promise<void> {
  await h.app.context.db.withTransaction(async (tx) => {
    await createRepositories(tx).wp7.currencies.add(h.playerId, currency, amount, BASE_NOW);
  });
}

async function getCurrency(h: TestHarness, currency: string): Promise<number> {
  return h.app.context.db.withTransaction(async (tx) =>
    createRepositories(tx).wp7.currencies.get(h.playerId, currency),
  );
}

/**
 * 处理当前 pending 直到回到「ACTIVE 且无待处理事件」或进入终态。
 * 同时固化：SELECT_DIR / FIGHT / 机会 / 兑换都不消耗回合（只有掷骰消耗）。
 */
async function drivePendingUntilIdle(
  h: TestHarness,
  trialId: number,
  start: TrialMazeRunView,
): Promise<TrialMazeRunView> {
  let run = start;
  for (let guard = 0; guard < 30 && run.status === 'ACTIVE' && run.pending !== null; guard += 1) {
    const pending = run.pending;
    const turnBefore = run.player.turn;
    if (pending.kind === 'dir') {
      const dir = [0, 1, 2, 3].find((d) => (pending.selectDirs & (1 << d)) !== 0);
      expect(dir).toBeDefined();
      const res = await postAction(h, trialId, { action: TRIAL_MAZE_ACTION.SELECT_DIR, selectDir: dir });
      expect(res.result, res.message).toBe(TRIAL_MAZE_RESULT.OK);
      expect(res.run.player.turn).toBe(turnBefore);
      run = res.run;
    } else if (pending.kind === 'battle') {
      const res = await postAction(h, trialId, { action: TRIAL_MAZE_ACTION.FIGHT });
      expect(res.result, res.message).toBe(TRIAL_MAZE_RESULT.OK);
      expect(res.battleReport).not.toBeNull();
      expect(res.run.player.turn).toBe(turnBefore);
      run = res.run;
    } else if (pending.kind === 'chance') {
      const res = await postAction(h, trialId, { action: TRIAL_MAZE_ACTION.CHANCE_LOTTERY });
      expect(res.result, res.message).toBe(TRIAL_MAZE_RESULT.OK);
      expect(res.run.player.turn).toBe(turnBefore);
      run = res.run;
    } else {
      const res = await postAction(h, trialId, { action: TRIAL_MAZE_ACTION.SELECT_EXCHANGE });
      expect(res.result, res.message).toBe(TRIAL_MAZE_RESULT.OK);
      expect(res.run.player.turn).toBe(turnBefore);
      run = res.run;
    }
  }
  return run;
}

describe('迷宫表达式白名单求值器', () => {
  it('支持原版表达式语法（变量 l、四则运算、括号、取整函数）且不执行任意代码', () => {
    expect(evaluateMazeExpression('l*l', 10)).toBe(100);
    expect(evaluateMazeExpression('2*l*l', 10)).toBe(200);
    expect(evaluateMazeExpression('0.5*l*l', 10)).toBe(50);
    expect(evaluateMazeExpression('50*l+900', 10)).toBe(1400);
    expect(evaluateMazeExpression('100*l+1800', 10)).toBe(2800);
    expect(evaluateMazeExpression('10000', 1)).toBe(10000);
    expect(evaluateMazeExpression('floor(2.9)+ceil(1.1)+round(2.5)', 1)).toBe(2 + 2 + 3);
    expect(evaluateMazeExpression(' (l+2)*3 - 1 ', 5)).toBe(20);
    expect(evaluateMazeExpressionInt('l*l', 7)).toBe(49);
    expect(evaluateMazeExpressionInt('2.9', 1)).toBe(3);
    // 一元负号优先级低于幂运算：-2^2 === -(2^2) === -4；幂的指数允许一元表达式 2^-2 === 0.25
    expect(evaluateMazeExpression('-2^2', 1)).toBe(-4);
    expect(evaluateMazeExpression('2^-2', 1)).toBe(0.25);
    expect(evaluateMazeExpression('(-2)^2', 1)).toBe(4);
    expect(evaluateMazeExpression('2^3^2', 1)).toBe(512);
    expect(evaluateMazeExpression('5-2^2', 1)).toBe(1);
    expect(evaluateMazeExpression('2*-3', 1)).toBe(-6);
    expect(evaluateMazeExpression('--3', 1)).toBe(3);
    expect(evaluateMazeExpression('-l^2', 3)).toBe(-9);
    expect(() => evaluateMazeExpression('process.exit(1)', 1)).toThrow(MazeExpressionError);
    expect(() => evaluateMazeExpression('l.toString()', 1)).toThrow(MazeExpressionError);
    expect(() => evaluateMazeExpression('__import__("os")', 1)).toThrow(MazeExpressionError);
    expect(() => evaluateMazeExpression('1/0', 1)).toThrow(MazeExpressionError);
    expect(() => evaluateMazeExpression('(l', 1)).toThrow(MazeExpressionError);
    expect(() => evaluateMazeExpression('', 1)).toThrow(MazeExpressionError);

    const source = readFileSync(
      fileURLToPath(new URL('../../../../packages/shared/src/schemas/wave6b-maze.schema.ts', import.meta.url)),
      'utf8',
    );
    expect(source).not.toMatch(/\beval\s*\(/);
    expect(source).not.toMatch(/new\s+Function\s*\(/);
  });
});

describe('T6B-7 大富翁迷宫 / 限时试炼迷宫', () => {
  it('未登录拒绝访问，列表返回 46 个迷宫、体力上限与解锁/限时窗口状态', async () => {
    const h = await openHarness();
    const unauth = await h.app.inject({ method: 'GET', url: '/api/v1/maze/list' });
    expect(unauth.statusCode).toBe(401);

    let list = await getJson(h, '/api/v1/maze/list', (value) => TrialMazeListResponseSchema.parse(value));
    expect(list.mazes).toHaveLength(46);
    expect(list.stamina).toMatchObject({
      stamina: 5,
      limit: 5,
      buyLimit: 20,
      buyGold: 5,
      nextBuyGold: 5,
      refreshSec: 1800,
    });
    const first = list.mazes.find((maze) => maze.trialId === 1)!;
    expect(first).toMatchObject({ unlocked: false, status: 'LOCKED', type: 1 });
    for (const trialId of [2, 15]) {
      const item = list.mazes.find((maze) => maze.trialId === trialId)!;
      expect(item.unlocked).toBe(false);
      expect(item.status).toBe('LOCKED');
    }
    // 原表隐藏/资源迷宫 enter_level 缺省（视为 1 级可进）；限时迷宫窗口外不可进入
    expect(list.mazes.find((maze) => maze.trialId === 16)!.unlocked).toBe(true);
    expect(list.mazes.find((maze) => maze.trialId === 31)!.unlocked).toBe(true);
    const specialBefore = list.mazes.find((maze) => maze.trialId === 46)!;
    expect(specialBefore).toMatchObject({ unlocked: true, windowOpen: false, status: 'WINDOW_CLOSED' });

    await setPlayer(h, { level: 30 });
    list = await getJson(h, '/api/v1/maze/list', (value) => TrialMazeListResponseSchema.parse(value));
    expect(list.mazes.find((maze) => maze.trialId === 1)).toMatchObject({ unlocked: true, status: 'AVAILABLE' });
    const second = list.mazes.find((maze) => maze.trialId === 2)!;
    expect(second.unlocked).toBe(false);
    expect(second.unlockHint).toContain('寻游迷宫1');
    const special = list.mazes.find((maze) => maze.trialId === 46)!;
    expect(special.unlocked).toBe(true);
    expect(special.windowOpen).toBe(false);
    expect(special.status).toBe('WINDOW_CLOSED');

    const lockedRes = await h.app.inject({ method: 'GET', url: '/api/v1/maze/2', headers: h.headers });
    assertError(lockedRes, 400, 'PREREQUISITE_NOT_MET');
    const closedRes = await h.app.inject({ method: 'GET', url: '/api/v1/maze/46', headers: h.headers });
    assertError(closedRes, 400, 'PREREQUISITE_NOT_MET');
    const missingRes = await h.app.inject({ method: 'GET', url: '/api/v1/maze/999', headers: h.headers });
    assertError(missingRes, 404, 'NOT_FOUND');
  });

  it('限时迷宫仅在活动窗口内可进入', async () => {
    const h = await openHarness((WINDOW_START_SEC + 3600) * 1000);
    await setPlayer(h, { level: 30 });
    const list = await getJson(h, '/api/v1/maze/list', (value) => TrialMazeListResponseSchema.parse(value));
    const special = list.mazes.find((maze) => maze.trialId === 46)!;
    expect(special.unlocked).toBe(true);
    expect(special.windowOpen).toBe(true);
    expect(special.status).toBe('AVAILABLE');
    const entered = await enterMaze(h, 46);
    expect(entered.run.status).toBe('ACTIVE');
    expect(entered.run.board.cells.length).toBeGreaterThan(0);

    const closed = await openHarness((WINDOW_END_SEC + 3600) * 1000);
    await setPlayer(closed, { level: 30 });
    const after = await getJson(closed, '/api/v1/maze/list', (value) => TrialMazeListResponseSchema.parse(value));
    expect(after.mazes.find((maze) => maze.trialId === 46)!.status).toBe('WINDOW_CLOSED');
  });

  it('首次进入按种子确定性生成棋盘并持久化，重复进入复用同一局', async () => {
    const h = await openHarness();
    await setPlayer(h, { level: 30 });
    const first = await enterMaze(h, 1);
    const second = await enterMaze(h, 1);
    expect(second.run.seed).toBe(first.run.seed);
    expect(second.run.board).toEqual(first.run.board);
    expect(second.run.player).toEqual(first.run.player);
    expect(first.run).toMatchObject({ status: 'ACTIVE', phase: 'IDLE', pending: null });
    expect(first.run.player).toMatchObject({ hp: 5, maxHp: 5, turn: 0, remoteDice: 0, godId: 0 });
    const entrance = first.run.board.cells.find(
      (cell) => cell.x === first.run.player.x && cell.y === first.run.player.y,
    )!;
    expect(entrance.type).toBe(1);
    expect(first.run.board.cells.filter((cell) => cell.type === 2)).toHaveLength(1);

    const rows = await h.sql('SELECT COUNT(*) AS count FROM player_maze_runs WHERE player_id = ?', [h.playerId]);
    expect(Number(rows.rows[0]?.count)).toBe(1);

    const table = await loadTrialMazeTable(h.app.context.tables.dir);
    const maze = table.mazes.find((item) => item.trialId === 1)!;
    const generated = generateTrialMazeBoard(maze, table, first.run.seed);
    const withoutPlacedGods = (board: typeof first.run.board) => ({
      ...board,
      cells: board.cells.map(({ param0: _param0, ...cell }) => cell),
    });
    expect(withoutPlacedGods(generated.board)).toEqual(withoutPlacedGods(first.run.board));
    expect(first.run.board.cells.filter((cell) => cell.param0 !== null).map((cell) => cell.param0).sort()).toEqual([
      2, 3, 4,
    ]);
    expect(generateTrialMazeBoard(maze, table, first.run.seed).board).toEqual(generated.board);
  });

  it('从入口实际游玩到结束：掷骰、岔路、战斗（真实战报）、机会、兑换、体力购买与结算', async () => {
    const h = await openHarness();
    await setPlayer(h, { level: 30, gold: 100_000, copper: 100_000, spirit: 100_000 });
    let state = await enterMaze(h, 1);
    let diceRolls = 0;
    let battles = 0;
    let boughtStamina = 0;

    for (let step = 0; step < 120 && state.run.status === 'ACTIVE'; step += 1) {
      const pending = state.run.pending;
      if (!pending) {
        const res = await postAction(h, 1, { action: TRIAL_MAZE_ACTION.DICE });
        if (res.result === TRIAL_MAZE_RESULT.NO_STAMINA) {
          const bought = await postAction(h, 1, { action: TRIAL_MAZE_ACTION.BUY_STAMINA });
          if (bought.result === TRIAL_MAZE_RESULT.OK) {
            boughtStamina += 1;
            state = bought;
            continue;
          }
          // 当日购买次数用尽：前进一天，让每日次数刷新 + 自然恢复满体力
          expect(bought.result).toBe(TRIAL_MAZE_RESULT.CANNOT_BUY_STAMINA);
          await h.sql('UPDATE player_maze_stamina SET stamina = 5, buy_times = 0 WHERE player_id = ?', [h.playerId]);
          state = await enterMaze(h, 1);
          continue;
        }
        expect(res.result, res.message).toBe(TRIAL_MAZE_RESULT.OK);
        expect(res.dice?.value).toBeGreaterThanOrEqual(1);
        expect(res.dice?.value).toBeLessThanOrEqual(6);
        diceRolls += 1;
        state = res;
      } else if (pending.kind === 'dir') {
        let picked = -1;
        for (let dir = 0; dir < 4; dir += 1) {
          if ((pending.selectDirs & (1 << dir)) !== 0) {
            picked = dir;
            break;
          }
        }
        expect(picked).toBeGreaterThanOrEqual(0);
        const res = await postAction(h, 1, { action: TRIAL_MAZE_ACTION.SELECT_DIR, selectDir: picked });
        expect(res.result, res.message).toBe(TRIAL_MAZE_RESULT.OK);
        state = res;
      } else if (pending.kind === 'battle') {
        const res = await postAction(h, 1, { action: TRIAL_MAZE_ACTION.FIGHT });
        expect(res.result, res.message).toBe(TRIAL_MAZE_RESULT.OK);
        expect(res.battleReport).not.toBeNull();
        expect(['PLAYER', 'ENEMY']).toContain(res.battleReport!.summary.winnerSide);
        expect(res.run.pending).toBeNull();
        battles += 1;
        state = res;
      } else if (pending.kind === 'chance') {
        const res = await postAction(h, 1, { action: TRIAL_MAZE_ACTION.CHANCE_LOTTERY });
        expect(res.result, res.message).toBe(TRIAL_MAZE_RESULT.OK);
        expect(res.run.pending).toBeNull();
        state = res;
      } else {
        let resolved: TrialMazeActionResponse | null = null;
        for (const offer of pending.offers) {
          const res = await postAction(h, 1, { action: TRIAL_MAZE_ACTION.SELECT_EXCHANGE, offerId: offer.offerId });
          if (res.result === TRIAL_MAZE_RESULT.OK) {
            resolved = res;
            break;
          }
          expect([TRIAL_MAZE_RESULT.NO_ENOUGH_RESOURCE, TRIAL_MAZE_RESULT.INVALID_EXCHANGE]).toContain(res.result);
        }
        if (!resolved) {
          resolved = await postAction(h, 1, { action: TRIAL_MAZE_ACTION.SELECT_EXCHANGE });
        }
        expect(resolved.result, resolved.message).toBe(TRIAL_MAZE_RESULT.OK);
        expect(resolved.run.pending).toBeNull();
        state = resolved;
      }
    }

    expect(diceRolls).toBeGreaterThan(0);
    expect(battles).toBeGreaterThanOrEqual(0);
    expect(boughtStamina).toBeGreaterThanOrEqual(0);
    if (state.run.status === 'ACTIVE') {
      const settled = await postAction(h, 1, { action: TRIAL_MAZE_ACTION.SETTLE });
      expect(settled.result).toBe(TRIAL_MAZE_RESULT.OK);
      state = settled;
    }
    expect(['FINISHED', 'ABANDONED', 'HP_0', 'TURN_0']).toContain(state.run.status);

    // 结束后再掷骰：业务码 INVALID_MAZE；重新进入开启新一局
    const afterEnd = await postAction(h, 1, { action: TRIAL_MAZE_ACTION.DICE });
    expect(afterEnd.result).toBe(TRIAL_MAZE_RESULT.INVALID_MAZE);
    expect(afterEnd.run.status).toBe(state.run.status);
    const restart = await enterMaze(h, 1);
    expect(restart.run.status).toBe('ACTIVE');
    expect(restart.run.player).toMatchObject({ hp: 5, maxHp: 5, turn: 0, remoteDice: 0, godId: 0 });
    expect(restart.run.pending).toBeNull();
  }, 60_000);

  it('体力自然恢复、元宝购买体力/遥控骰子、实时战斗、机会抽奖、兑换与放弃、结算细节', async () => {
    const h = await openHarness();
    await setPlayer(h, { level: 30, gold: 1000, copper: 0, spirit: 0 });
    let state = await enterMaze(h, 1);
    expect(state.run.stamina.stamina).toBe(5);

    // 普通掷骰扣 1 体力，回合 +1
    const roll = await postAction(h, 1, { action: TRIAL_MAZE_ACTION.DICE });
    expect(roll.result).toBe(TRIAL_MAZE_RESULT.OK);
    expect(roll.run.stamina.stamina).toBe(4);
    expect(roll.run.player.turn).toBe(1);
    expect(roll.run.stamina.nextRefreshAt * 1000).toBeGreaterThan(h.app.context.now());

    // 30 分钟后自然恢复 1 点体力
    h.advance(1800 * 1000);
    const recovered = await getJson(h, '/api/v1/maze/list', (value) => TrialMazeListResponseSchema.parse(value));
    expect(recovered.stamina.stamina).toBe(5);

    // 无遥控骰子时使用遥控骰子 → INVALID_ACTION
    const noRemote = await postAction(h, 1, { action: TRIAL_MAZE_ACTION.REMOTE_DICE, diceNum: 6 });
    expect(noRemote.result).toBe(TRIAL_MAZE_RESULT.INVALID_ACTION);

    // 无库存遥控骰时：花 10 元宝购买并立即按指定点数移动，不入库存
    await seedPending(h, 1, {});
    const buyDice = await postAction(h, 1, { action: TRIAL_MAZE_ACTION.BUY_REMOTE_DICE, diceNum: 2 });
    expect(buyDice.result, buyDice.message).toBe(TRIAL_MAZE_RESULT.OK);
    expect(buyDice.goldConsumed).toBe(10);
    expect(buyDice.dice).toEqual({ value: 2 });
    expect(buyDice.run.player.remoteDice).toBe(0);
    expect(buyDice.run.player.turn).toBe(2);
    expect(buyDice.run.stamina.stamina).toBe(4);
    const rowsGold = await h.sql('SELECT gold FROM players WHERE id = ?', [h.playerId]);
    expect(Number(rowsGold.rows[0]?.gold)).toBe(990);

    // 通过事件/宝藏获得的库存遥控骰仍用动作 2 消耗；同样消耗体力与回合
    await seedPending(h, 1, {});
    await h.sql('UPDATE player_maze_runs SET remote_dice = 1 WHERE player_id = ? AND trial_id = 1', [h.playerId]);
    const remote = await postAction(h, 1, { action: TRIAL_MAZE_ACTION.REMOTE_DICE, diceNum: 6 });
    expect(remote.result, remote.message).toBe(TRIAL_MAZE_RESULT.OK);
    expect(remote.dice).toEqual({ value: 6 });
    expect(remote.run.player.remoteDice).toBe(0);
    expect(remote.run.stamina.stamina).toBe(3);
    expect(remote.run.player.turn).toBe(3);

    await seedPending(h, 1, {});
    const exhausted = await postAction(h, 1, { action: TRIAL_MAZE_ACTION.REMOTE_DICE, diceNum: 6 });
    expect(exhausted.result).toBe(TRIAL_MAZE_RESULT.INVALID_ACTION);
    expect(exhausted.run.player.remoteDice).toBe(0);

    // 购买迷宫体力：阶梯首档 5 元宝，日限 20 次；元宝不足返回 NO_GOLD
    await h.sql('UPDATE player_maze_stamina SET stamina = 2, buy_times = 0 WHERE player_id = ?', [h.playerId]);
    const buyStamina = await postAction(h, 1, { action: TRIAL_MAZE_ACTION.BUY_STAMINA });
    expect(buyStamina.result, buyStamina.message).toBe(TRIAL_MAZE_RESULT.OK);
    expect(buyStamina.goldConsumed).toBe(5);
    expect(buyStamina.run.stamina).toMatchObject({ stamina: 3, buyTimes: 1, nextBuyGold: 5 });
    await setPlayer(h, { gold: 0 });
    const noGold = await postAction(h, 1, { action: TRIAL_MAZE_ACTION.BUY_STAMINA });
    expect(noGold.result).toBe(TRIAL_MAZE_RESULT.NO_GOLD);
    expect(noGold.run.stamina.stamina).toBe(3);

    // 真实战斗：注入待战怪物，FIGHT 返回完整 BattleReport 并清理 pending
    const board = state.run.board;
    const targetCell = board.cells.find((cell) => cell.type === 3) ?? board.cells.find((cell) => cell.type !== 2) ?? board.cells[0]!;
    await seedPending(h, 1, {
      kind: 'battle',
      cellId: targetCell.id,
      poolId: 701,
      monsterLevel: 10,
      monsterName: '试炼守卫',
    });
    const fight = await postAction(h, 1, { action: TRIAL_MAZE_ACTION.FIGHT });
    expect(fight.result, fight.message).toBe(TRIAL_MAZE_RESULT.OK);
    expect(fight.battleReport).not.toBeNull();
    expect(fight.battleReport!.summary.winnerSide === 'PLAYER' || fight.battleReport!.summary.winnerSide === 'ENEMY').toBe(true);
    expect(fight.battleReport!.maxRounds).toBe(30);
    expect(fight.battleReport!.seed).toBeGreaterThan(0);
    expect(fight.run.pending).toBeNull();
    const fightCellAfter = fight.run.board.cells.find((cell) => cell.id === targetCell.id)!;
    if (fight.battleReport!.summary.winnerSide === 'PLAYER') {
      expect(fightCellAfter.type).toBe(1);
    } else {
      expect(fight.run.player.hp).toBe(4);
    }
    // 无待战怪物再 FIGHT → INVALID_ACTION
    const fightAgain = await postAction(h, 1, { action: TRIAL_MAZE_ACTION.FIGHT });
    expect(fightAgain.result).toBe(TRIAL_MAZE_RESULT.INVALID_ACTION);

    // 机会抽奖
    const chanceCell = board.cells.find((cell) => cell.type !== 2) ?? board.cells[0]!;
    await seedPending(h, 1, { kind: 'chance', cellId: chanceCell.id, poolId: 1001 });
    const chance = await postAction(h, 1, { action: TRIAL_MAZE_ACTION.CHANCE_LOTTERY });
    expect(chance.result, chance.message).toBe(TRIAL_MAZE_RESULT.OK);
    expect(chance.message).toContain('机会抽奖');
    expect(chance.chanceResult).not.toBeNull();
    expect(chance.chanceResult!.targetType).toBeGreaterThanOrEqual(1);
    expect(chance.chanceResult!.targetType).toBeLessThanOrEqual(9);
    if (chance.run.pending?.kind === 'battle') {
      const chanceBattle = await postAction(h, 1, { action: TRIAL_MAZE_ACTION.FIGHT });
      expect(chanceBattle.result, chanceBattle.message).toBe(TRIAL_MAZE_RESULT.OK);
    } else {
      expect(chance.run.pending).toBeNull();
      const chanceCellAfter = chance.run.board.cells.find((cell) => cell.id === chanceCell.id)!;
      expect(chanceCellAfter.type).toBe(1);
    }

    // 兑换：资源不足 → NO_ENOUGH_RESOURCE，不扣资源；放弃（不传 offerId）→ OK 并清空事件
    await setPlayer(h, { copper: 0 });
    await seedPending(h, 1, {
      kind: 'exchange',
      cellId: chanceCell.id,
      offers: [
        {
          offerId: 1,
          cost: { treasure: 4, amount: 999999, label: '铜钱' },
          gain: { treasure: 7, amount: 5, param0: null, label: '元宝' },
        },
        {
          offerId: 2,
          cost: { treasure: 4, amount: 10, label: '铜钱' },
          gain: { treasure: 8, amount: 5000, param0: null, label: '经验值' },
        },
      ],
    });
    const poor = await postAction(h, 1, { action: TRIAL_MAZE_ACTION.SELECT_EXCHANGE, offerId: 1 });
    expect(poor.result).toBe(TRIAL_MAZE_RESULT.NO_ENOUGH_RESOURCE);
    expect(poor.run.pending?.kind).toBe('exchange');
    // 改选一个买得起的（如果有）；否则放弃
    const skip = await postAction(h, 1, { action: TRIAL_MAZE_ACTION.SELECT_EXCHANGE });
    expect(skip.result, skip.message).toBe(TRIAL_MAZE_RESULT.OK);
    expect(skip.run.pending).toBeNull();
    expect(skip.message).toContain('放弃');

    // 结算后：非结算动作 INVALID_MAZE
    const settled = await postAction(h, 1, { action: TRIAL_MAZE_ACTION.SETTLE });
    expect(settled.result).toBe(TRIAL_MAZE_RESULT.OK);
    expect(settled.run.status).toBe('ABANDONED');
    expect(settled.run.finishedAt).not.toBeNull();
    const afterSettle = await postAction(h, 1, { action: TRIAL_MAZE_ACTION.DICE });
    expect(afterSettle.result).toBe(TRIAL_MAZE_RESULT.INVALID_MAZE);
    const afterSettleRemote = await postAction(h, 1, { action: TRIAL_MAZE_ACTION.BUY_REMOTE_DICE });
    expect(afterSettleRemote.result).toBe(TRIAL_MAZE_RESULT.INVALID_MAZE);

    // 请求校验
    const bad = await h.app.inject({
      method: 'POST',
      url: '/api/v1/maze/1/action',
      headers: h.headers,
      payload: { action: 999 },
    });
    expect(bad.statusCode).toBe(400);
    const badTrial = await h.app.inject({ method: 'GET', url: '/api/v1/maze/abc', headers: h.headers });
    expect(badTrial.statusCode).toBe(404);
  }, 60_000);
});

describe('复审修复：ZigZag 坐标解码与 46 迷宫可达性', () => {
  it('seed 已按 protobuf ZigZag 解码：有符号坐标、解码后的布局/资源/道具枚举', async () => {
    const h = await openHarness();
    const table = await loadTrialMazeTable(h.app.context.tables.dir);
    expect(table.mazes).toHaveLength(46);
    expect(new Set(table.mazes.map((maze) => maze.type))).toEqual(new Set([1, 2, 3, 4]));
    expect(table.mazes.find((maze) => maze.trialId === 1)!.turnLimit).toBe(-1);
    expect(
      table.mazes
        .filter((maze) => maze.turnLimit === 5)
        .map((maze) => maze.trialId),
    ).toEqual(Array.from({ length: 15 }, (_, index) => index + 16));
    expect(table.mazes.find((maze) => maze.trialId === 46)!.type).toBe(3);

    const templateIds = Object.keys(table.templates);
    expect(templateIds).toHaveLength(32);
    const allCells = Object.values(table.templates).flat();
    expect(allCells).toHaveLength(1342);
    expect(allCells.some((cell) => cell.x < 0)).toBe(true);
    expect(allCells.some((cell) => cell.y < 0)).toBe(true);
    expect(Math.min(...allCells.map((cell) => cell.x))).toBeGreaterThanOrEqual(-20);
    expect(Math.max(...allCells.map((cell) => cell.x))).toBeLessThanOrEqual(20);
    expect(allCells.filter((cell) => cell.type === 1)).toHaveLength(32);
    expect(allCells.filter((cell) => cell.type === 2)).toHaveLength(30);
    expect(new Set(allCells.map((cell) => cell.type))).toEqual(new Set([1, 2, 3]));

    // 解码后的 connect 位图与坐标严格一致：设了位就必有相邻格，相邻格必有反向位（无悬空/无单向边）。
    for (const templateId of templateIds) {
      const cells = table.templates[templateId]!;
      const positions = new Map(cells.map((cell) => [`${cell.x},${cell.y}`, cell] as const));
      for (const cell of cells) {
        for (let dir = 0; dir < 4; dir += 1) {
          const hasBit = (cell.connect & (1 << dir)) !== 0;
          const delta = TRIAL_MAZE_DIRECTIONS[dir]!;
          const target = positions.get(`${cell.x + delta.dx},${cell.y + delta.dy}`);
          expect(Boolean(target), `template ${templateId} (${cell.x},${cell.y}) dir ${dir}`).toBe(hasBit);
          if (hasBit && target) {
            expect((target.connect & (1 << (dir ^ 1))) !== 0).toBe(true);
          }
        }
      }
    }

    // 解码后的枚举：block assetType 2..11；resource type ∈ {1,2,3,4,6}；item type ∈ {2..9}
    const assetTypes = table.blockAssets.map((asset) => asset.type);
    expect(assetTypes).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]);
    for (const settings of Object.values(table.blockSettings)) {
      for (const setting of settings) {
        expect(setting.assetType).toBeGreaterThanOrEqual(2);
        expect(setting.assetType).toBeLessThanOrEqual(11);
      }
    }
    expect(new Set(table.resources.map((resource) => resource.type))).toEqual(new Set([1, 2, 3, 4, 6]));
    expect(new Set(table.resourceItems.map((item) => item.type))).toEqual(new Set([2, 3, 4, 5, 6, 7, 8, 9]));
    const treasureIdTemplates = new Set(
      table.resourceItems.filter((item) => item.type === 2).map((item) => item.idtemplate),
    );
    expect(treasureIdTemplates).toEqual(new Set([4, 7, 8, 37, 57]));
  });

  it('全部 46 个迷宫、每迷宫 3 个种子的棋盘：所有格子沿 connect 从入口可达，出口唯一非入口且坐标归一化', async () => {
    const h = await openHarness();
    const table = await loadTrialMazeTable(h.app.context.tables.dir);
    expect(table.mazes).toHaveLength(46);
    let checkedBoards = 0;
    let reachableCells = 0;
    for (const maze of table.mazes) {
      expect(table.templates[String(maze.templateId)], `template for maze ${maze.trialId}`).toBeDefined();
      for (const seed of [1, 42, 1000 + maze.trialId]) {
        const generated = generateTrialMazeBoard(maze, table, seed);
        const board = generated.board;
        checkedBoards += 1;
        const entrance = board.cells.find((cell) => cell.id === generated.entranceCellId)!;
        const exit = board.cells.find((cell) => cell.id === generated.exitCellId)!;
        expect(entrance.type, `maze ${maze.trialId}`).toBe(1);
        expect(exit.type, `maze ${maze.trialId}`).toBe(2);
        expect(exit.id).not.toBe(entrance.id);
        expect(board.cells.filter((cell) => cell.type === 2)).toHaveLength(1);
        expect(Math.min(...board.cells.map((cell) => cell.x))).toBe(0);
        expect(Math.min(...board.cells.map((cell) => cell.y))).toBe(0);
        expect(Math.max(...board.cells.map((cell) => cell.x))).toBe(board.width - 1);
        expect(Math.max(...board.cells.map((cell) => cell.y))).toBe(board.height - 1);
        expect(new Set(board.cells.map((cell) => `${cell.x},${cell.y}`)).size).toBe(board.cells.length);

        const reachable = reachableFrom(board, entrance.id);
        expect(
          reachable.size,
          `maze ${maze.trialId} template ${maze.templateId} seed ${seed}: 可达 ${reachable.size}/${board.cells.length}`,
        ).toBe(board.cells.length);
        expect(reachable.has(exit.id), `maze ${maze.trialId} 出口可达`).toBe(true);
        reachableCells += reachable.size;

        // 生成后的棋盘同样满足 connect 位图 ↔ 坐标邻居严格一致，保证运行时 neighborMoves 不漏边、不走假边。
        const byPos = new Map(board.cells.map((cell) => [`${cell.x},${cell.y}`, cell] as const));
        for (const cell of board.cells) {
          for (let dir = 0; dir < 4; dir += 1) {
            const hasBit = (cell.connect & (1 << dir)) !== 0;
            const delta = TRIAL_MAZE_DIRECTIONS[dir]!;
            const target = byPos.get(`${cell.x + delta.dx},${cell.y + delta.dy}`);
            expect(Boolean(target), `maze ${maze.trialId} cell ${cell.id} dir ${dir}`).toBe(hasBit);
            if (hasBit && target) {
              expect((target.connect & (1 << (dir ^ 1))) !== 0).toBe(true);
            }
          }
        }
      }
    }
    expect(checkedBoards).toBe(46 * 3);
    expect(reachableCells).toBeGreaterThan(46 * 3);
  });

  it('模板 16 / 66 无出口标记时：fallback 出口沿 connect BFS 最远、不是入口且可达', async () => {
    const h = await openHarness();
    const table = await loadTrialMazeTable(h.app.context.tables.dir);
    for (const templateId of ['16', '66']) {
      const cells = table.templates[templateId]!;
      expect(cells.some((cell) => cell.type === 2)).toBe(false);
      // 模板 16 由隐藏迷宫使用；模板 66 未被当前 46 个迷宫引用，复用同一迷宫定义指向 66 以覆盖 fallback 分支。
      const hiddenMaze = table.mazes.find((item) => item.templateId === 16)!;
      expect(hiddenMaze).toBeDefined();
      const maze = templateId === '16' ? hiddenMaze : { ...hiddenMaze, templateId: 66 };
      const generated = generateTrialMazeBoard(maze, table, 7);
      const exit = generated.board.cells.find((cell) => cell.id === generated.exitCellId)!;
      expect(exit.type).toBe(2);
      expect(exit.id).not.toBe(generated.entranceCellId);
      const reachable = reachableFrom(generated.board, generated.entranceCellId);
      expect(reachable.has(exit.id)).toBe(true);
      // 直接计算 BFS 距离：fallback 出口必须是距离入口最远的可达格之一（且格子数 > 1）
      const byId = new Map(generated.board.cells.map((cell) => [cell.id, cell] as const));
      const byPos = new Map(generated.board.cells.map((cell) => [`${cell.x},${cell.y}`, cell] as const));
      const distances = new Map<number, number>([[generated.entranceCellId, 0]]);
      const queue = [generated.entranceCellId];
      while (queue.length > 0) {
        const id = queue.shift()!;
        const current = byId.get(id)!;
        for (let dir = 0; dir < 4; dir += 1) {
          if ((current.connect & (1 << dir)) === 0) continue;
          const delta = TRIAL_MAZE_DIRECTIONS[dir]!;
          const next = byPos.get(`${current.x + delta.dx},${current.y + delta.dy}`);
          if (!next || distances.has(next.id)) continue;
          distances.set(next.id, distances.get(id)! + 1);
          queue.push(next.id);
        }
      }
      const maxDistance = Math.max(...distances.values());
      expect(distances.get(exit.id)).toBe(maxDistance);
      expect(maxDistance).toBeGreaterThan(0);
    }
  });
});

describe('复审修复：SETTLE 与终态', () => {
  it('未 enter 的动作（含 SETTLE）不隐式建局：400 PREREQUISITE_NOT_MET 且不落库', async () => {
    const h = await openHarness();
    await setPlayer(h, { level: 30 });
    for (const action of [
      TRIAL_MAZE_ACTION.SETTLE,
      TRIAL_MAZE_ACTION.DICE,
      TRIAL_MAZE_ACTION.BUY_REMOTE_DICE,
      TRIAL_MAZE_ACTION.BUY_STAMINA,
    ]) {
      const res = await h.app.inject({
        method: 'POST',
        url: '/api/v1/maze/1/action',
        headers: h.headers,
        payload: { action },
      });
      assertError(res, 400, 'PREREQUISITE_NOT_MET');
    }
    const rows = await h.sql('SELECT COUNT(*) AS count FROM player_maze_runs WHERE player_id = ?', [h.playerId]);
    expect(Number(rows.rows[0]?.count)).toBe(0);
    // 显式 enter 才创建
    const entered = await enterMaze(h, 1);
    expect(entered.run.status).toBe('ACTIVE');
    const afterEnter = await h.sql('SELECT COUNT(*) AS count FROM player_maze_runs WHERE player_id = ?', [h.playerId]);
    expect(Number(afterEnter.rows[0]?.count)).toBe(1);
  });

  it('仅 ACTIVE 可 SETTLE 且只置 ABANDONED；HP_0 / TURN_0 / FINISHED / ABANDONED 均拒绝结算并保持原状态，列表状态与客户端标签一致', async () => {
    const h = await openHarness();
    await setPlayer(h, { level: 30 });
    await enterMaze(h, 1);
    const settled = await postAction(h, 1, { action: TRIAL_MAZE_ACTION.SETTLE });
    expect(settled.result).toBe(TRIAL_MAZE_RESULT.OK);
    expect(settled.run.status).toBe('ABANDONED');
    expect(settled.run.finishedAt).not.toBeNull();
    expect(settled.message).toContain('放弃');
    for (const action of [
      TRIAL_MAZE_ACTION.SETTLE,
      TRIAL_MAZE_ACTION.DICE,
      TRIAL_MAZE_ACTION.BUY_REMOTE_DICE,
      TRIAL_MAZE_ACTION.BUY_STAMINA_MOVE,
      TRIAL_MAZE_ACTION.BUY_STAMINA_REMOTE_DICE,
    ]) {
      const res = await postAction(h, 1, { action });
      expect(res.result, `action ${action} on ABANDONED`).toBe(TRIAL_MAZE_RESULT.INVALID_MAZE);
      expect(res.message).toContain('放弃');
      expect(res.run.status).toBe('ABANDONED');
    }
    const finList = await getJson(h, '/api/v1/maze/list', (value) => TrialMazeListResponseSchema.parse(value));
    expect(finList.mazes.find((item) => item.trialId === 1)!.status).toBe('ABANDONED');
    // 放弃不是通关：Lv.30 未达 Lv.35 时下一座寻游迷宫仍锁定
    expect(finList.mazes.find((item) => item.trialId === 2)!.unlocked).toBe(false);
    expect(finList.mazes.find((item) => item.trialId === 2)!.status).toBe('LOCKED');
    // ABANDONED 下全局迷宫体力仍可购买（体力不是本局动作）
    await h.sql('UPDATE player_maze_stamina SET stamina = 2, buy_times = 0 WHERE player_id = ?', [h.playerId]);
    await setPlayer(h, { gold: 100 });
    const buyAfterAbandon = await postAction(h, 1, { action: TRIAL_MAZE_ACTION.BUY_STAMINA });
    expect(buyAfterAbandon.result, buyAfterAbandon.message).toBe(TRIAL_MAZE_RESULT.OK);
    expect(buyAfterAbandon.goldConsumed).toBe(5);
    expect(buyAfterAbandon.run.status).toBe('ABANDONED');
    expect(buyAfterAbandon.run.stamina.stamina).toBe(3);

    // HP_0：不能被 SETTLE 成 FINISHED；列表重新加载后仍是 HP_0
    const h2 = await openHarness();
    await setPlayer(h2, { level: 30 });
    await enterMaze(h2, 1);
    await h2.sql("UPDATE player_maze_runs SET status = 'HP_0', hp = 0 WHERE player_id = ? AND trial_id = 1", [h2.playerId]);
    for (const action of [TRIAL_MAZE_ACTION.SETTLE, TRIAL_MAZE_ACTION.DICE, TRIAL_MAZE_ACTION.BUY_REMOTE_DICE]) {
      const res = await postAction(h2, 1, { action });
      expect(res.result, `action ${action} on HP_0`).toBe(TRIAL_MAZE_RESULT.INVALID_MAZE);
      expect(res.run.status).toBe('HP_0');
    }
    await h2.sql('UPDATE player_maze_stamina SET stamina = 2, buy_times = 0 WHERE player_id = ?', [h2.playerId]);
    await setPlayer(h2, { gold: 100 });
    const buyHp0 = await postAction(h2, 1, { action: TRIAL_MAZE_ACTION.BUY_STAMINA });
    expect(buyHp0.result, buyHp0.message).toBe(TRIAL_MAZE_RESULT.OK);
    expect(buyHp0.goldConsumed).toBe(5);
    expect(buyHp0.run.status).toBe('HP_0');
    expect(buyHp0.run.stamina.stamina).toBe(3);
    const row = await runRow(h2, 1);
    expect(String(row?.status)).toBe('HP_0');
    let list = await getJson(h2, '/api/v1/maze/list', (value) => TrialMazeListResponseSchema.parse(value));
    expect(list.mazes.find((item) => item.trialId === 1)!.status).toBe('HP_0');
    // 重新进入开启新一局
    const restartHp = await enterMaze(h2, 1);
    expect(restartHp.run.status).toBe('ACTIVE');
    expect(restartHp.run.player).toMatchObject({ hp: 5, maxHp: 5, turn: 0 });
    list = await getJson(h2, '/api/v1/maze/list', (value) => TrialMazeListResponseSchema.parse(value));
    expect(list.mazes.find((item) => item.trialId === 1)!.status).toBe('IN_PROGRESS');

    // TURN_0：同样不能被 SETTLE
    const h3 = await openHarness();
    await setPlayer(h3, { level: 30 });
    await enterMaze(h3, 16);
    await h3.sql("UPDATE player_maze_runs SET status = 'TURN_0', turn = 5 WHERE player_id = ? AND trial_id = 16", [h3.playerId]);
    for (const action of [TRIAL_MAZE_ACTION.SETTLE, TRIAL_MAZE_ACTION.SELECT_DIR]) {
      const res = await postAction(h3, 16, { action, selectDir: 0 });
      expect(res.result, `action ${action} on TURN_0`).toBe(TRIAL_MAZE_RESULT.INVALID_MAZE);
      expect(res.run.status).toBe('TURN_0');
    }
    await h3.sql('UPDATE player_maze_stamina SET stamina = 2, buy_times = 0 WHERE player_id = ?', [h3.playerId]);
    await setPlayer(h3, { gold: 100 });
    const buyTurn0 = await postAction(h3, 16, { action: TRIAL_MAZE_ACTION.BUY_STAMINA });
    expect(buyTurn0.result, buyTurn0.message).toBe(TRIAL_MAZE_RESULT.OK);
    expect(buyTurn0.goldConsumed).toBe(5);
    expect(buyTurn0.run.status).toBe('TURN_0');
    expect(buyTurn0.run.stamina.stamina).toBe(3);
    const row3 = await runRow(h3, 16);
    expect(String(row3?.status)).toBe('TURN_0');
    const list3 = await getJson(h3, '/api/v1/maze/list', (value) => TrialMazeListResponseSchema.parse(value));
    expect(list3.mazes.find((item) => item.trialId === 16)!.status).toBe('TURN_0');
    const restartTurn = await enterMaze(h3, 16);
    expect(restartTurn.run.status).toBe('ACTIVE');
    expect(restartTurn.run.player.turn).toBe(0);
    expect(restartTurn.run.turnRemaining).toBe(5);
  });
});

describe('复审修复：回合上限 turnLimit', () => {
  it('仅 DICE/REMOTE_DICE 每掷消耗 1 回合；隐藏迷宫到 5 回合进入 TURN_0 并拒绝动作，重进新局', async () => {
    const h = await openHarness();
    await setPlayer(h, { level: 30, gold: 1000 });

    // 不限回合迷宫（trial1 turnLimit=-1 → turnRemaining=null）
    const unlimited = await enterMaze(h, 1);
    expect(unlimited.run.turnLimit).toBe(-1);
    expect(unlimited.run.turnRemaining).toBeNull();
    const buy = await postAction(h, 1, { action: TRIAL_MAZE_ACTION.BUY_REMOTE_DICE, diceNum: 2 });
    expect(buy.result, buy.message).toBe(TRIAL_MAZE_RESULT.OK);
    expect(buy.run.player.turn).toBe(1);
    expect(buy.run.player.remoteDice).toBe(0);
    await seedPending(h, 1, {});
    await h.sql('UPDATE player_maze_runs SET remote_dice = 1 WHERE player_id = ? AND trial_id = 1', [h.playerId]);
    const remote = await postAction(h, 1, { action: TRIAL_MAZE_ACTION.REMOTE_DICE, diceNum: 2 });
    expect(remote.result, remote.message).toBe(TRIAL_MAZE_RESULT.OK);
    expect(remote.run.player.turn).toBe(2);
    expect(remote.run.turnRemaining).toBeNull();
    const unlimitedAfter = await drivePendingUntilIdle(h, 1, remote.run);
    expect(unlimitedAfter.player.turn).toBe(2);

    // 隐藏迷宫（16..30）turnLimit=5：找一个 5 回合内未通关的局，验证第 5 回合耗尽进入 TURN_0
    let usedTrial = -1;
    let exhausted: TrialMazeRunView | null = null;
    for (let trialId = 16; trialId <= 30 && usedTrial < 0; trialId += 1) {
      await h.sql('UPDATE player_maze_stamina SET stamina = 5, buy_times = 0, stamina_at = ? WHERE player_id = ?', [
        Math.floor(BASE_NOW / 1000),
        h.playerId,
      ]);
      const entered = await enterMaze(h, trialId);
      expect(entered.run.turnLimit).toBe(5);
      expect(entered.run.turnRemaining).toBe(5);
      let run = entered.run;
      for (let rollIndex = 0; rollIndex < 5 && run.status === 'ACTIVE'; rollIndex += 1) {
        // 保持满血，避免战斗失败 HP_0 抢先终止（本用例只验证回合上限）
        await h.sql('UPDATE player_maze_runs SET hp = 5 WHERE player_id = ? AND trial_id = ?', [h.playerId, trialId]);
        const beforeTurn = run.player.turn;
        const roll = await postAction(h, trialId, { action: TRIAL_MAZE_ACTION.DICE });
        expect(roll.result, roll.message).toBe(TRIAL_MAZE_RESULT.OK);
        expect(roll.run.player.turn).toBe(beforeTurn + 1);
        expect(roll.run.turnRemaining).toBe(Math.max(0, 5 - roll.run.player.turn));
        run = await drivePendingUntilIdle(h, trialId, roll.run);
      }
      if (run.status === 'TURN_0') {
        usedTrial = trialId;
        exhausted = run;
      }
    }
    expect(usedTrial, '应至少有一个隐藏迷宫在 5 回合内未通关').toBeGreaterThanOrEqual(16);
    const turnZero = exhausted!;
    expect(turnZero.player.turn).toBe(5);
    expect(turnZero.turnRemaining).toBe(0);
    expect(turnZero.pending).toBeNull();
    expect(turnZero.finishedAt).not.toBeNull();

    // 终态拒绝全部动作（业务码 INVALID_MAZE，状态/回合保持不变）
    const attempts: { action: number; diceNum?: number; selectDir?: number }[] = [
      { action: TRIAL_MAZE_ACTION.DICE },
      { action: TRIAL_MAZE_ACTION.REMOTE_DICE, diceNum: 1 },
      { action: TRIAL_MAZE_ACTION.SELECT_DIR, selectDir: 0 },
      { action: TRIAL_MAZE_ACTION.FIGHT },
      { action: TRIAL_MAZE_ACTION.SETTLE },
      { action: TRIAL_MAZE_ACTION.BUY_REMOTE_DICE },
    ];
    for (const payload of attempts) {
      const res = await postAction(h, usedTrial, payload);
      expect(res.result, `action ${payload.action} on TURN_0`).toBe(TRIAL_MAZE_RESULT.INVALID_MAZE);
      expect(res.run.status).toBe('TURN_0');
      expect(res.run.player.turn).toBe(5);
    }
    const list = await getJson(h, '/api/v1/maze/list', (value) => TrialMazeListResponseSchema.parse(value));
    expect(list.mazes.find((item) => item.trialId === usedTrial)!.status).toBe('TURN_0');

    // 重新进入：新一局回合重置
    const restart = await enterMaze(h, usedTrial);
    expect(restart.run.status).toBe('ACTIVE');
    expect(restart.run.player.turn).toBe(0);
    expect(restart.run.turnLimit).toBe(5);
    expect(restart.run.turnRemaining).toBe(5);

    // 即使旧数据把 ACTIVE 局写到了 turn==limit，DICE 仍被回合闸门拦截（INVALID_ACTION）且不再消耗体力
    await h.sql("UPDATE player_maze_runs SET turn = 5, pending_event_json = '{}' WHERE player_id = ? AND trial_id = ?", [
      h.playerId,
      usedTrial,
    ]);
    const legacy = await postAction(h, usedTrial, { action: TRIAL_MAZE_ACTION.DICE });
    expect(legacy.result).toBe(TRIAL_MAZE_RESULT.INVALID_ACTION);
    expect(legacy.message).toContain('回合已用尽');
    expect(legacy.run.player.turn).toBe(5);
    // 被回合闸门拒绝时不得扣体力（体力值保持调用前状态）
    expect(legacy.run.stamina.stamina).toBe(restart.run.stamina.stamina);
  }, 90_000);
});

/**
 * 把当前 ACTIVE 局放到出口相邻格，用遥控骰子 1 步真实走到出口（返回 FINISHED 的响应）。
 * 用于“只有真实抵达出口才算通关并解锁下一关”的验收。
 */
async function moveOntoExit(
  h: TestHarness,
  trialId: number,
  run: TrialMazeRunView,
): Promise<TrialMazeActionResponse> {
  const exitCell = run.board.cells.find((cell) => cell.type === 2);
  expect(exitCell, 'board should contain one exit cell').toBeTruthy();
  const neighbor = run.board.cells.find((cell) => {
    if (cell.id === exitCell!.id) return false;
    return TRIAL_MAZE_DIRECTIONS.some(
      (dir, index) =>
        (cell.connect & (1 << index)) !== 0 && cell.x + dir.dx === exitCell!.x && cell.y + dir.dy === exitCell!.y,
    );
  });
  expect(neighbor, 'exit should have a connected neighbor').toBeTruthy();
  const exitDir = TRIAL_MAZE_DIRECTIONS.findIndex(
    (dir) => neighbor!.x + dir.dx === exitCell!.x && neighbor!.y + dir.dy === exitCell!.y,
  );
  expect(exitDir).toBeGreaterThanOrEqual(0);
  await h.sql(
    "UPDATE player_maze_runs SET status = 'ACTIVE', hp = 5, max_hp = 5, turn = 0, pos_x = ?, pos_y = ?, pending_event_json = '{}', remote_dice = 1, finished_at = 0 WHERE player_id = ? AND trial_id = ?",
    [neighbor!.x, neighbor!.y, h.playerId, trialId],
  );
  await h.sql('UPDATE player_maze_stamina SET stamina = 5, stamina_at = ? WHERE player_id = ?', [
    Math.floor(BASE_NOW / 1000),
    h.playerId,
  ]);
  const roll = await postAction(h, trialId, { action: TRIAL_MAZE_ACTION.REMOTE_DICE, diceNum: 1 });
  expect(roll.result, roll.message).toBe(TRIAL_MAZE_RESULT.OK);
  if (roll.run.status === 'FINISHED') return roll;
  expect(roll.run.pending?.kind, roll.message).toBe('dir');
  const moved = await postAction(h, trialId, { action: TRIAL_MAZE_ACTION.SELECT_DIR, selectDir: exitDir });
  expect(moved.result, moved.message).toBe(TRIAL_MAZE_RESULT.OK);
  return moved;
}

describe('复审修复 r2：退出/通关分离、HTTP 幂等与终态购买体力', () => {
  it('SETTLE 仅置 ABANDONED 且不解锁下一关；仅真实抵达出口的 FINISHED 解锁下一关', async () => {
    const h = await openHarness();
    await setPlayer(h, { level: 30, gold: 1000 });
    let list = await getJson(h, '/api/v1/maze/list', (value) => TrialMazeListResponseSchema.parse(value));
    expect(list.mazes.find((item) => item.trialId === 1)!.status).toBe('AVAILABLE');
    expect(list.mazes.find((item) => item.trialId === 2)!.status).toBe('LOCKED');
    expect(list.mazes.find((item) => item.trialId === 2)!.unlocked).toBe(false);

    await enterMaze(h, 1);
    const abandoned = await postAction(h, 1, { action: TRIAL_MAZE_ACTION.SETTLE });
    expect(abandoned.result, abandoned.message).toBe(TRIAL_MAZE_RESULT.OK);
    expect(abandoned.run.status).toBe('ABANDONED');
    expect(abandoned.run.finishedAt).not.toBeNull();
    expect((await runRow(h, 1))?.status).toBe('ABANDONED');
    // 负向：仅 SETTLE 放弃（未真实通关）不累计活动任务 id18「寻游25级通关」
    const actAfterAbandon = await h.app.inject({ method: 'GET', url: '/api/v1/activity', headers: h.headers });
    expect(actAfterAbandon.statusCode).toBe(200);
    // ref: js-origin device/activity_quest_templates.json id=18 tips='寻游25级通关' need_clear_times=1
    expect(actAfterAbandon.json().activityQuests.items.find((i: { id: number }) => i.id === 18).progress).toBe(0);
    list = await getJson(h, '/api/v1/maze/list', (value) => TrialMazeListResponseSchema.parse(value));
    expect(list.mazes.find((item) => item.trialId === 1)!.status).toBe('ABANDONED');
    const nextAfterAbandon = list.mazes.find((item) => item.trialId === 2)!;
    expect(nextAfterAbandon.unlocked).toBe(false);
    expect(nextAfterAbandon.status).toBe('LOCKED');
    const lockedEnter = await h.app.inject({ method: 'GET', url: '/api/v1/maze/2', headers: h.headers });
    assertError(lockedEnter, 400, 'PREREQUISITE_NOT_MET');

    // 重新进入同一迷宫，真实走到出口 → FINISHED，此后才解锁下一座寻游迷宫
    const restarted = await enterMaze(h, 1);
    expect(restarted.run.status).toBe('ACTIVE');
    const finished = await moveOntoExit(h, 1, restarted.run);
    expect(finished.run.status, finished.message).toBe('FINISHED');
    expect(finished.run.finishedAt).not.toBeNull();
    expect((await runRow(h, 1))?.status).toBe('FINISHED');
    // 正向：trialId 1 = 寻游迷宫1（type=1 level=25）真实抵达出口 FINISHED → id18 progress=1 可领，领奖幂等
    const actAfterFinish = await h.app.inject({ method: 'GET', url: '/api/v1/activity', headers: h.headers });
    expect(actAfterFinish.statusCode).toBe(200);
    const item18 = actAfterFinish.json().activityQuests.items.find((i: { id: number }) => i.id === 18);
    expect(item18.progress).toBe(1);
    expect(item18.claimable).toBe(true);
    const claim18 = await h.app.inject({
      method: 'POST',
      url: '/api/v1/activity/quest-templates/18/claim',
      headers: h.headers,
      payload: {},
    });
    expect(claim18.statusCode, claim18.body).toBe(200);
    // ref: js-origin device/activity_quest_templates.json id=18 award_type=37 award_param=20 enchant_pick
    expect(claim18.json().rewards).toEqual([
      { type: 'CURRENCY', currencyId: 'enchant_pick', currencyLabel: '银采石镐', amount: 20 },
    ]);
    const dup18 = await h.app.inject({
      method: 'POST',
      url: '/api/v1/activity/quest-templates/18/claim',
      headers: h.headers,
      payload: {},
    });
    expect(dup18.statusCode).toBe(409);
    list = await getJson(h, '/api/v1/maze/list', (value) => TrialMazeListResponseSchema.parse(value));
    expect(list.mazes.find((item) => item.trialId === 1)!.status).toBe('FINISHED');
    const nextAfterFinish = list.mazes.find((item) => item.trialId === 2)!;
    expect(nextAfterFinish.unlocked).toBe(true);
    expect(nextAfterFinish.status).toBe('AVAILABLE');
    // FINISHED 后 SETTLE 被拒绝且状态/文案保持“已通关”，不会被改写成 ABANDONED
    const settleFinished = await postAction(h, 1, { action: TRIAL_MAZE_ACTION.SETTLE });
    expect(settleFinished.result).toBe(TRIAL_MAZE_RESULT.INVALID_MAZE);
    expect(settleFinished.message).toContain('已通关');
    expect(settleFinished.run.status).toBe('FINISHED');
  });

  it('HTTP idempotencyKey：首次扣费后即使元宝不足/体力已满/次数用尽/终态仍重放成功且不重复变更；不同 action/trial 复用 key 冲突', async () => {
    const h = await openHarness();
    await setPlayer(h, { level: 30, gold: 100, copper: 500 });
    await enterMaze(h, 1);

    const firstBuy = await postAction(h, 1, {
      action: TRIAL_MAZE_ACTION.BUY_REMOTE_DICE,
      diceNum: 1,
      idempotencyKey: 'http-remote-1',
    });
    expect(firstBuy.result, firstBuy.message).toBe(TRIAL_MAZE_RESULT.OK);
    expect(firstBuy.goldConsumed).toBe(10);
    expect(firstBuy.run.player.remoteDice).toBe(0);
    expect(firstBuy.run.player.turn).toBe(1);
    expect(firstBuy.run.stamina.stamina).toBe(4);
    let goldRow = await h.sql('SELECT gold FROM players WHERE id = ?', [h.playerId]);
    expect(Number(goldRow.rows[0]?.gold)).toBe(90);

    // 元宝清零（新购买必 NO_GOLD）后重放同一 key：仍返回重复成功，不扣费、不重复发骰、不重复记流水
    await setPlayer(h, { gold: 0 });
    const replayPoor = await postAction(h, 1, {
      action: TRIAL_MAZE_ACTION.BUY_REMOTE_DICE,
      diceNum: 1,
      idempotencyKey: 'http-remote-1',
    });
    expect(replayPoor.result, replayPoor.message).toBe(TRIAL_MAZE_RESULT.OK);
    expect(replayPoor.goldConsumed).toBe(0);
    expect(replayPoor.run.player.remoteDice).toBe(0);
    expect(replayPoor.run.player.turn).toBe(1);
    expect(replayPoor.run.stamina.stamina).toBe(4);
    expect(replayPoor.message).toContain('重复请求');
    goldRow = await h.sql('SELECT gold FROM players WHERE id = ?', [h.playerId]);
    expect(Number(goldRow.rows[0]?.gold)).toBe(0);
    let ledger = await h.sql(
      'SELECT COUNT(*) AS count FROM player_consume_ledger WHERE player_id = ? AND idempotency_key = ?',
      [h.playerId, 'http-remote-1'],
    );
    expect(Number(ledger.rows[0]?.count)).toBe(1);

    // 同一 key 复用于不同购买用途（遥控骰子 → 体力）→ 409 CONFLICT，不产生任何变更
    await h.sql('UPDATE player_maze_stamina SET stamina = 2, buy_times = 0 WHERE player_id = ?', [h.playerId]);
    await setPlayer(h, { gold: 100 });
    const crossKind = await h.app.inject({
      method: 'POST',
      url: '/api/v1/maze/1/action',
      headers: h.headers,
      payload: { action: TRIAL_MAZE_ACTION.BUY_STAMINA, idempotencyKey: 'http-remote-1' },
    });
    assertError(crossKind, 409, 'CONFLICT');
    let staminaRow = await h.sql('SELECT stamina, buy_times FROM player_maze_stamina WHERE player_id = ?', [h.playerId]);
    expect(Number(staminaRow.rows[0]?.stamina)).toBe(2);
    expect(Number(staminaRow.rows[0]?.buy_times)).toBe(0);
    goldRow = await h.sql('SELECT gold FROM players WHERE id = ?', [h.playerId]);
    expect(Number(goldRow.rows[0]?.gold)).toBe(100);

    // 同一 key 复用于不同迷宫购买（trial1 的 key 用到 trial16）→ 409 CONFLICT，trial16 不扣费不发骰
    await enterMaze(h, 16);
    const crossTrial = await h.app.inject({
      method: 'POST',
      url: '/api/v1/maze/16/action',
      headers: h.headers,
      payload: { action: TRIAL_MAZE_ACTION.BUY_REMOTE_DICE, idempotencyKey: 'http-remote-1' },
    });
    assertError(crossTrial, 409, 'CONFLICT');
    const trial16Row = await runRow(h, 16);
    expect(Number(trial16Row?.remote_dice)).toBe(0);
    goldRow = await h.sql('SELECT gold FROM players WHERE id = ?', [h.playerId]);
    expect(Number(goldRow.rows[0]?.gold)).toBe(100);

    // 同一 key 复用于非购买动作 → 409 CONFLICT，不消耗体力/回合
    const crossAction = await h.app.inject({
      method: 'POST',
      url: '/api/v1/maze/1/action',
      headers: h.headers,
      payload: { action: TRIAL_MAZE_ACTION.DICE, idempotencyKey: 'http-remote-1' },
    });
    assertError(crossAction, 409, 'CONFLICT');
    const trial1Row = await runRow(h, 1);
    expect(Number(trial1Row?.turn)).toBe(1);
    ledger = await h.sql(
      'SELECT COUNT(*) AS count FROM player_consume_ledger WHERE player_id = ? AND idempotency_key = ?',
      [h.playerId, 'http-remote-1'],
    );
    expect(Number(ledger.rows[0]?.count)).toBe(1);

    // 体力购买：首次成功后即使体力已满 / 次数用尽 / 元宝不足，重放同一 key 仍成功且不重复变更
    const firstStamina = await postAction(h, 1, {
      action: TRIAL_MAZE_ACTION.BUY_STAMINA,
      idempotencyKey: 'http-stamina-1',
    });
    expect(firstStamina.result, firstStamina.message).toBe(TRIAL_MAZE_RESULT.OK);
    expect(firstStamina.goldConsumed).toBe(5);
    expect(firstStamina.run.stamina.stamina).toBe(3);
    expect(firstStamina.run.stamina.buyTimes).toBe(1);
    // 体力已满 + 元宝清零
    await h.sql('UPDATE player_maze_stamina SET stamina = 5 WHERE player_id = ?', [h.playerId]);
    await setPlayer(h, { gold: 0 });
    const replayFull = await postAction(h, 1, {
      action: TRIAL_MAZE_ACTION.BUY_STAMINA,
      idempotencyKey: 'http-stamina-1',
    });
    expect(replayFull.result, replayFull.message).toBe(TRIAL_MAZE_RESULT.OK);
    expect(replayFull.goldConsumed).toBe(0);
    expect(replayFull.run.stamina.stamina).toBe(5);
    expect(replayFull.run.stamina.buyTimes).toBe(1);
    expect(replayFull.message).toContain('重复请求');
    // 次数用尽（体力未满）
    await h.sql('UPDATE player_maze_stamina SET stamina = 2, buy_times = 5 WHERE player_id = ?', [h.playerId]);
    const replayExhausted = await postAction(h, 1, {
      action: TRIAL_MAZE_ACTION.BUY_STAMINA,
      idempotencyKey: 'http-stamina-1',
    });
    expect(replayExhausted.result, replayExhausted.message).toBe(TRIAL_MAZE_RESULT.OK);
    expect(replayExhausted.goldConsumed).toBe(0);
    expect(replayExhausted.run.stamina.stamina).toBe(2);
    expect(replayExhausted.run.stamina.buyTimes).toBe(5);
    staminaRow = await h.sql('SELECT stamina, buy_times FROM player_maze_stamina WHERE player_id = ?', [h.playerId]);
    expect(Number(staminaRow.rows[0]?.stamina)).toBe(2);
    expect(Number(staminaRow.rows[0]?.buy_times)).toBe(5);
    ledger = await h.sql(
      'SELECT COUNT(*) AS count FROM player_consume_ledger WHERE player_id = ? AND idempotency_key = ?',
      [h.playerId, 'http-stamina-1'],
    );
    expect(Number(ledger.rows[0]?.count)).toBe(1);

    // 终态下重放已入账的 key 仍是重复成功（重放先于终态闸门）；终态下用新 key 仍被拒绝
    await h.sql("UPDATE player_maze_runs SET status = 'FINISHED' WHERE player_id = ? AND trial_id = 1", [h.playerId]);
    const replayTerminal = await postAction(h, 1, {
      action: TRIAL_MAZE_ACTION.BUY_REMOTE_DICE,
      idempotencyKey: 'http-remote-1',
    });
    expect(replayTerminal.result, replayTerminal.message).toBe(TRIAL_MAZE_RESULT.OK);
    expect(replayTerminal.goldConsumed).toBe(0);
    expect(replayTerminal.run.player.remoteDice).toBe(0);
    expect(replayTerminal.run.player.turn).toBe(1);
    expect(replayTerminal.run.status).toBe('FINISHED');
    const freshTerminal = await postAction(h, 1, {
      action: TRIAL_MAZE_ACTION.BUY_REMOTE_DICE,
      idempotencyKey: 'http-terminal-new-key',
    });
    expect(freshTerminal.result).toBe(TRIAL_MAZE_RESULT.INVALID_MAZE);

    // 失败请求（元宝不足）不会烧掉 key：补足元宝后同一 key 仍可正常首次购买
    await h.sql("UPDATE player_maze_runs SET status = 'ACTIVE' WHERE player_id = ? AND trial_id = 1", [h.playerId]);
    await seedPending(h, 1, {});
    await setPlayer(h, { gold: 0 });
    const poorAttempt = await postAction(h, 1, {
      action: TRIAL_MAZE_ACTION.BUY_REMOTE_DICE,
      diceNum: 1,
      idempotencyKey: 'http-poor-key',
    });
    expect(poorAttempt.result).toBe(TRIAL_MAZE_RESULT.NO_GOLD);
    let poorLedger = await h.sql(
      'SELECT COUNT(*) AS count FROM player_consume_ledger WHERE player_id = ? AND idempotency_key = ?',
      [h.playerId, 'http-poor-key'],
    );
    expect(Number(poorLedger.rows[0]?.count)).toBe(0);
    await setPlayer(h, { gold: 100 });
    const retriedAfterPoor = await postAction(h, 1, {
      action: TRIAL_MAZE_ACTION.BUY_REMOTE_DICE,
      diceNum: 1,
      idempotencyKey: 'http-poor-key',
    });
    expect(retriedAfterPoor.result, retriedAfterPoor.message).toBe(TRIAL_MAZE_RESULT.OK);
    expect(retriedAfterPoor.goldConsumed).toBe(10);
    expect(retriedAfterPoor.run.player.remoteDice).toBe(0);
    expect(retriedAfterPoor.run.player.turn).toBe(2);
    expect(retriedAfterPoor.run.stamina.stamina).toBe(1);
    poorLedger = await h.sql(
      'SELECT COUNT(*) AS count FROM player_consume_ledger WHERE player_id = ? AND idempotency_key = ?',
      [h.playerId, 'http-poor-key'],
    );
    expect(Number(poorLedger.rows[0]?.count)).toBe(1);
  });

  it('FINISHED / ABANDONED / HP_0 / TURN_0 终态下仍可买体力（需已有 run）；其他动作仍拒绝', async () => {
    const h = await openHarness();
    await setPlayer(h, { level: 30, gold: 500 });
    await enterMaze(h, 1);
    const statuses = ['FINISHED', 'ABANDONED', 'HP_0', 'TURN_0'] as const;
    for (const status of statuses) {
      await h.sql('UPDATE player_maze_runs SET status = ?, hp = ? WHERE player_id = ? AND trial_id = 1', [
        status,
        status === 'HP_0' ? 0 : 5,
        h.playerId,
      ]);
      await h.sql('UPDATE player_maze_stamina SET stamina = 2, buy_times = 0 WHERE player_id = ?', [h.playerId]);
      await setPlayer(h, { gold: 500 });
      const bought = await postAction(h, 1, { action: TRIAL_MAZE_ACTION.BUY_STAMINA });
      expect(bought.result, `${status}: ${bought.message}`).toBe(TRIAL_MAZE_RESULT.OK);
      expect(bought.goldConsumed).toBe(5);
      expect(bought.run.status).toBe(status);
      expect(bought.run.stamina.stamina).toBe(3);
      expect(bought.run.stamina.buyTimes).toBe(1);
      for (const action of [
        TRIAL_MAZE_ACTION.SETTLE,
        TRIAL_MAZE_ACTION.DICE,
        TRIAL_MAZE_ACTION.REMOTE_DICE,
        TRIAL_MAZE_ACTION.BUY_REMOTE_DICE,
        TRIAL_MAZE_ACTION.BUY_STAMINA_MOVE,
      ]) {
        const res = await postAction(h, 1, { action, diceNum: 1 });
        expect(res.result, `${status} action ${action}`).toBe(TRIAL_MAZE_RESULT.INVALID_MAZE);
        expect(res.run.status).toBe(status);
      }
      await h.sql('UPDATE player_maze_stamina SET stamina = 2, buy_times = 0 WHERE player_id = ?', [h.playerId]);
    }
  });
});

describe('复审修复：财神兑换只暴露可真实结算的 offer', () => {
  it('buildExchangeOffers 采样全部可支付/可发放，API 兑换走真实钱包与货币；不支持的请求被拒绝且不扣不发', async () => {
    const h = await openHarness();
    const table = await loadTrialMazeTable(h.app.context.tables.dir);
    let sampled = 0;
    for (let seed = 1; seed <= 150; seed += 1) {
      const offers = buildExchangeOffers(table, createSeededRng(seed));
      expect(offers.length).toBeLessThanOrEqual(3);
      for (let index = 0; index < offers.length; index += 1) {
        const offer = offers[index]!;
        sampled += 1;
        expect(offer.offerId).toBe(index + 1);
        expect(offer.cost.label).not.toMatch(/^(资源|奖励)#/);
        expect(offer.gain.label).not.toMatch(/^(资源|奖励)#/);
        expect(offer.cost.label).not.toContain('maze_treasure_');
        expect(offer.gain.label).not.toContain('maze_treasure_');
        const cost = resolveTreasureCost(offer.cost.treasure, offer.cost.amount);
        expect(cost.ok, `cost treasure ${offer.cost.treasure}`).toBe(true);
        if (cost.ok) {
          expect(['COPPER', 'GOLD', 'SPIRIT', 'CURRENCY', 'ITEM']).toContain(cost.grant.kind);
        }
        const gain = resolveTreasureReward(offer.gain.treasure, offer.gain.amount, offer.gain.param0 ?? undefined);
        expect(gain.ok, `gain treasure ${offer.gain.treasure}`).toBe(true);
        if (gain.ok && gain.grant.kind === 'ITEM') {
          expect(h.app.context.tables.itemsById.has(gain.grant.key), `item ${gain.grant.key} 应在道具表`).toBe(true);
        }
      }
    }
    expect(sampled).toBeGreaterThan(50);

    // API 实际兑换：铜钱不足 → NO_ENOUGH_RESOURCE 不扣不发；充足 → 扣铜钱发元宝
    await setPlayer(h, { level: 30, copper: 0, gold: 100 });
    const entered = await enterMaze(h, 1);
    const cellId = entered.run.board.cells[0]!.id;
    await seedPending(h, 1, {
      kind: 'exchange',
      cellId,
      offers: [
        {
          offerId: 1,
          cost: { treasure: 4, amount: 10, label: '铜钱' },
          gain: { treasure: 7, amount: 5, param0: null, label: '金币' },
        },
      ],
    });
    const poor = await postAction(h, 1, { action: TRIAL_MAZE_ACTION.SELECT_EXCHANGE, offerId: 1 });
    expect(poor.result).toBe(TRIAL_MAZE_RESULT.NO_ENOUGH_RESOURCE);
    expect(poor.run.pending?.kind).toBe('exchange');
    expect(poor.rewards).toEqual([]);
    await setPlayer(h, { copper: 100 });
    const ok = await postAction(h, 1, { action: TRIAL_MAZE_ACTION.SELECT_EXCHANGE, offerId: 1 });
    expect(ok.result, ok.message).toBe(TRIAL_MAZE_RESULT.OK);
    expect(ok.run.pending).toBeNull();
    expect(ok.rewards).toEqual([{ type: 'GOLD', amount: 5 }]);
    let players = await h.sql('SELECT copper, gold FROM players WHERE id = ?', [h.playerId]);
    expect(Number(players.rows[0]?.copper)).toBe(90);
    expect(Number(players.rows[0]?.gold)).toBe(105);

    // 货币类资源：扣真实 wp7 货币（65=建材）→ 发铜钱
    await addCurrency(h, 'building_material', 20);
    await seedPending(h, 1, {
      kind: 'exchange',
      cellId,
      offers: [
        {
          offerId: 1,
          cost: { treasure: 65, amount: 10, label: '建材' },
          gain: { treasure: 4, amount: 123, param0: null, label: '铜钱' },
        },
      ],
    });
    const currencyRes = await postAction(h, 1, { action: TRIAL_MAZE_ACTION.SELECT_EXCHANGE, offerId: 1 });
    expect(currencyRes.result, currencyRes.message).toBe(TRIAL_MAZE_RESULT.OK);
    expect(currencyRes.rewards).toEqual([{ type: 'COPPER', amount: 123 }]);
    expect(await getCurrency(h, 'building_material')).toBe(10);
    players = await h.sql('SELECT copper FROM players WHERE id = ?', [h.playerId]);
    expect(Number(players.rows[0]?.copper)).toBe(90 + 123);

    // 未受支持的兑换项（wp10 实例货币 54 无法直接支付）：INVALID_EXCHANGE，不扣不发
    await seedPending(h, 1, {
      kind: 'exchange',
      cellId,
      offers: [
        {
          offerId: 1,
          cost: { treasure: 54, amount: 5, label: '特殊宝石' },
          gain: { treasure: 7, amount: 99, param0: null, label: '金币' },
        },
      ],
    });
    const unsupported = await postAction(h, 1, { action: TRIAL_MAZE_ACTION.SELECT_EXCHANGE, offerId: 1 });
    expect(unsupported.result).toBe(TRIAL_MAZE_RESULT.INVALID_EXCHANGE);
    expect(unsupported.rewards).toEqual([]);
    expect(unsupported.run.pending?.kind).toBe('exchange');
    players = await h.sql('SELECT gold FROM players WHERE id = ?', [h.playerId]);
    expect(Number(players.rows[0]?.gold)).toBe(105);
  });
});

describe('复审修复：购买幂等', () => {
  it('遥控骰购买相同 idempotencyKey 重试不重复扣金/发骰；不同购买各自扣费；流水同键只记一条', async () => {
    const h = await openHarness();
    await setPlayer(h, { level: 30, gold: 500 });
    await enterMaze(h, 1);
    const deps = { db: h.app.context.db, tables: h.app.context.tables };
    const now = BASE_NOW + 5000;
    const first = await applyTrialMazeAction(
      deps,
      h.playerId,
      1,
      { action: TRIAL_MAZE_ACTION.BUY_REMOTE_DICE, diceNum: 1 },
      now,
      () => 1,
      { idempotencyKey: 'retry-key-1' },
    );
    expect(first.result).toBe(TRIAL_MAZE_RESULT.OK);
    expect(first.goldConsumed).toBe(10);
    expect(first.run.player.remoteDice).toBe(0);
    expect(first.run.player.turn).toBe(1);
    const retry = await applyTrialMazeAction(
      deps,
      h.playerId,
      1,
      { action: TRIAL_MAZE_ACTION.BUY_REMOTE_DICE, diceNum: 1 },
      now,
      () => 1,
      { idempotencyKey: 'retry-key-1' },
    );
    expect(retry.result).toBe(TRIAL_MAZE_RESULT.OK);
    expect(retry.goldConsumed).toBe(0);
    expect(retry.run.player.remoteDice).toBe(0);
    expect(retry.run.player.turn).toBe(1);
    expect(retry.message).toContain('重复请求');
    let goldRow = await h.sql('SELECT gold FROM players WHERE id = ?', [h.playerId]);
    expect(Number(goldRow.rows[0]?.gold)).toBe(490);
    let ledger = await h.sql(
      'SELECT COUNT(*) AS count FROM player_consume_ledger WHERE player_id = ? AND idempotency_key = ?',
      [h.playerId, 'retry-key-1'],
    );
    expect(Number(ledger.rows[0]?.count)).toBe(1);

    // 两次真实购买（不传 key）：每次生成唯一 key，均扣费且发骰
    await seedPending(h, 1, {});
    const second = await applyTrialMazeAction(
      deps,
      h.playerId,
      1,
      { action: TRIAL_MAZE_ACTION.BUY_REMOTE_DICE, diceNum: 1 },
      now + 1000,
      () => 1,
    );
    await seedPending(h, 1, {});
    const third = await applyTrialMazeAction(
      deps,
      h.playerId,
      1,
      { action: TRIAL_MAZE_ACTION.BUY_REMOTE_DICE, diceNum: 1 },
      now + 1000,
      () => 1,
    );
    expect(second.result).toBe(TRIAL_MAZE_RESULT.OK);
    expect(third.result).toBe(TRIAL_MAZE_RESULT.OK);
    expect(second.goldConsumed).toBe(10);
    expect(third.goldConsumed).toBe(10);
    expect(third.run.player.remoteDice).toBe(0);
    expect(third.run.player.turn).toBe(3);
    goldRow = await h.sql('SELECT gold FROM players WHERE id = ?', [h.playerId]);
    expect(Number(goldRow.rows[0]?.gold)).toBe(470);
    ledger = await h.sql('SELECT COUNT(*) AS count FROM player_consume_ledger WHERE player_id = ?', [h.playerId]);
    expect(Number(ledger.rows[0]?.count)).toBe(3);

    // 数据库唯一索引兜底：同一明文 key 的流水只生效一次（第二次返回 idempotent）
    await h.app.context.db.withTransaction(async (tx) => {
      const repos = createRepositories(tx);
      const a = await repos.p97Consume.recordGold(h.playerId, {
        amount: 30,
        productKind: 'maze_remote_dice',
        productRefId: 'trial:1',
        idempotencyKey: 'raw-dup-key-1',
        now,
      });
      const b = await repos.p97Consume.recordGold(h.playerId, {
        amount: 30,
        productKind: 'maze_remote_dice',
        productRefId: 'trial:1',
        idempotencyKey: 'raw-dup-key-1',
        now,
      });
      expect(a.idempotent).toBe(false);
      expect(b.idempotent).toBe(true);
    });
    // 体力购买同样受幂等保护
    await h.sql('UPDATE player_maze_stamina SET stamina = 2, buy_times = 0 WHERE player_id = ?', [h.playerId]);
    const staminaFirst = await applyTrialMazeAction(deps, h.playerId, 1, { action: TRIAL_MAZE_ACTION.BUY_STAMINA }, now + 2000, () => 1, {
      idempotencyKey: 'stamina-key-1',
    });
    const staminaRetry = await applyTrialMazeAction(deps, h.playerId, 1, { action: TRIAL_MAZE_ACTION.BUY_STAMINA }, now + 2000, () => 1, {
      idempotencyKey: 'stamina-key-1',
    });
    expect(staminaFirst.result).toBe(TRIAL_MAZE_RESULT.OK);
    expect(staminaFirst.goldConsumed).toBe(5);
    expect(staminaFirst.run.stamina.stamina).toBe(3);
    expect(staminaRetry.result).toBe(TRIAL_MAZE_RESULT.OK);
    expect(staminaRetry.goldConsumed).toBe(0);
    expect(staminaRetry.run.stamina.stamina).toBe(3);
    expect(staminaRetry.run.stamina.buyTimes).toBe(1);
    goldRow = await h.sql('SELECT gold FROM players WHERE id = ?', [h.playerId]);
    expect(Number(goldRow.rows[0]?.gold)).toBe(465);
  });
});

describe('补充证据：迷宫购买与移动、神仙效果、机会大转盘', () => {
  it('动作 10/11/12 买后立即移动、阶梯价、衰神点数限制与无库存入包', async () => {
    const h = await openHarness();
    await setPlayer(h, { level: 30, gold: 1000, copper: 0 });
    const entered = await enterMaze(h, 1);
    const initial = await runRow(h, 1);
    const startX = Number(initial?.pos_x);
    const startY = Number(initial?.pos_y);
    const maxHp = Number(initial?.max_hp);
    const resetMovingRun = async (options: { godId?: number; godTurns?: number; stamina?: number; buyTimes?: number } = {}) => {
      await h.sql(
        `UPDATE player_maze_runs
         SET pos_x = ?, pos_y = ?, status = 'ACTIVE', pending_event_json = 'null',
             god_id = ?, god_turns = ?, remote_dice = 0, turn = 0, hp = ?, max_hp = ?
         WHERE player_id = ? AND trial_id = ?`,
        [
          startX,
          startY,
          options.godId ?? 0,
          options.godTurns ?? 0,
          maxHp,
          maxHp,
          h.playerId,
          1,
        ],
      );
      await h.sql('UPDATE player_maze_stamina SET stamina = ?, buy_times = ? WHERE player_id = ?', [
        options.stamina ?? 0,
        options.buyTimes ?? 0,
        h.playerId,
      ]);
    };

    await resetMovingRun({ buyTimes: 0 });
    const randomPack = await postAction(h, 1, { action: TRIAL_MAZE_ACTION.BUY_STAMINA_MOVE });
    expect(randomPack.result, randomPack.message).toBe(TRIAL_MAZE_RESULT.OK);
    expect(randomPack.goldConsumed).toBe(5);
    expect(randomPack.dice?.value).toBeGreaterThanOrEqual(1);
    expect(randomPack.dice?.value).toBeLessThanOrEqual(6);
    expect(randomPack.run.player.remoteDice).toBe(0);
    expect(randomPack.run.player.turn).toBe(1);
    expect(randomPack.run.stamina).toMatchObject({ stamina: 0, buyTimes: 1 });
    expect(randomPack.path?.length ?? 0).toBeGreaterThan(0);

    await resetMovingRun({ buyTimes: 1 });
    const remotePack = await postAction(h, 1, {
      action: TRIAL_MAZE_ACTION.BUY_STAMINA_REMOTE_DICE,
      diceNum: 4,
    });
    expect(remotePack.result, remotePack.message).toBe(TRIAL_MAZE_RESULT.OK);
    expect(remotePack.goldConsumed).toBe(5);
    expect(remotePack.dice).toEqual({ value: 4 });
    expect(remotePack.run.player.remoteDice).toBe(0);

    // 第 6~10 次为 5 元宝，第 11~20 次为 10 元宝。
    await resetMovingRun({ buyTimes: 9 });
    const tierTen = await postAction(h, 1, { action: TRIAL_MAZE_ACTION.BUY_STAMINA_MOVE });
    expect(tierTen.result, tierTen.message).toBe(TRIAL_MAZE_RESULT.OK);
    expect(tierTen.goldConsumed).toBe(5);
    await resetMovingRun({ buyTimes: 10 });
    const tierEleven = await postAction(h, 1, {
      action: TRIAL_MAZE_ACTION.BUY_STAMINA_REMOTE_DICE,
      diceNum: 2,
    });
    expect(tierEleven.result, tierEleven.message).toBe(TRIAL_MAZE_RESULT.OK);
    expect(tierEleven.goldConsumed).toBe(10);
    await resetMovingRun({ buyTimes: 19 });
    const tierTwenty = await postAction(h, 1, { action: TRIAL_MAZE_ACTION.BUY_STAMINA_MOVE });
    expect(tierTwenty.result, tierTwenty.message).toBe(TRIAL_MAZE_RESULT.OK);
    expect(tierTwenty.goldConsumed).toBe(10);

    // 体力不为 0 时 11/12 不触发，也不扣费/不增加次数。
    const goldBeforeReject = Number((await h.sql('SELECT gold FROM players WHERE id = ?', [h.playerId])).rows[0]?.gold);
    await resetMovingRun({ stamina: 1, buyTimes: 3 });
    const notZero = await postAction(h, 1, { action: TRIAL_MAZE_ACTION.BUY_STAMINA_MOVE });
    expect(notZero.result).toBe(TRIAL_MAZE_RESULT.INVALID_ACTION);
    expect(notZero.run.stamina).toMatchObject({ stamina: 1, buyTimes: 3 });
    expect(Number((await h.sql('SELECT gold FROM players WHERE id = ?', [h.playerId])).rows[0]?.gold)).toBe(
      goldBeforeReject,
    );

    // 无库存遥控骰时动作 10 付款后立即移动，不是把骰子塞进背包；衰神时禁止 4~6。
    await resetMovingRun({ stamina: 2, buyTimes: 0 });
    const remoteBuy = await postAction(h, 1, { action: TRIAL_MAZE_ACTION.BUY_REMOTE_DICE, diceNum: 3 });
    expect(remoteBuy.result, remoteBuy.message).toBe(TRIAL_MAZE_RESULT.OK);
    expect(remoteBuy.goldConsumed).toBe(10);
    expect(remoteBuy.dice).toEqual({ value: 3 });
    expect(remoteBuy.run.player.remoteDice).toBe(0);
    expect(remoteBuy.run.stamina.stamina).toBe(1);
    expect(remoteBuy.run.player.turn).toBe(1);

    await resetMovingRun({ godId: 6, godTurns: 3, stamina: 2, buyTimes: 0 });
    const goldBeforeUnlucky = Number((await h.sql('SELECT gold FROM players WHERE id = ?', [h.playerId])).rows[0]?.gold);
    const unluckyBuy = await postAction(h, 1, { action: TRIAL_MAZE_ACTION.BUY_REMOTE_DICE, diceNum: 4 });
    expect(unluckyBuy.result).toBe(TRIAL_MAZE_RESULT.INVALID_ACTION);
    expect(unluckyBuy.run.stamina.stamina).toBe(2);
    expect(Number((await h.sql('SELECT gold FROM players WHERE id = ?', [h.playerId])).rows[0]?.gold)).toBe(
      goldBeforeUnlucky,
    );

    await resetMovingRun({ godId: 6, godTurns: 3, stamina: 0, buyTimes: 0 });
    const unluckyPack = await postAction(h, 1, {
      action: TRIAL_MAZE_ACTION.BUY_STAMINA_REMOTE_DICE,
      diceNum: 4,
    });
    expect(unluckyPack.result).toBe(TRIAL_MAZE_RESULT.INVALID_ACTION);
    const unluckyRandom = await postAction(h, 1, { action: TRIAL_MAZE_ACTION.BUY_STAMINA_MOVE });
    expect(unluckyRandom.result, unluckyRandom.message).toBe(TRIAL_MAZE_RESULT.OK);
    expect(unluckyRandom.dice!.value).toBeLessThanOrEqual(3);
    expect(unluckyRandom.run.player.godId).toBe(6);
    expect(unluckyRandom.run.player.godTurns).toBe(2);
    expect(entered.run.board.cells.length).toBeGreaterThan(0);
  });

  it('财神自动钱币机、福神/穷神 ±20%、战神免非 Boss 扣血', async () => {
    const h = await openHarness();
    await setPlayer(h, { level: 30, gold: 500, copper: 0 });
    await enterMaze(h, 1);
    const initial = await runRow(h, 1);
    const startX = Number(initial?.pos_x);
    const startY = Number(initial?.pos_y);
    const board = JSON.parse(String(initial?.board_json)) as TrialMazeBoard;
    const chanceCell = board.cells.find((cell) => cell.type !== 2)!;
    const table = await loadTrialMazeTable(h.app.context.tables.dir);
    const maze = table.mazes.find((item) => item.trialId === 1)!;

    await h.sql(
      `UPDATE player_maze_runs
       SET pos_x = ?, pos_y = ?, god_id = 2, god_turns = 1, turn = 0, status = 'ACTIVE',
           pending_event_json = 'null', hp = max_hp
       WHERE player_id = ? AND trial_id = 1`,
      [startX, startY, h.playerId],
    );
    await h.sql('UPDATE player_maze_stamina SET stamina = 5, buy_times = 0 WHERE player_id = ?', [h.playerId]);
    const moneyMove = await postAction(h, 1, { action: TRIAL_MAZE_ACTION.DICE });
    expect(moneyMove.result, moneyMove.message).toBe(TRIAL_MAZE_RESULT.OK);
    expect(moneyMove.moneyGodBonus).not.toBeNull();
    expect(moneyMove.moneyGodBonus!.roll).toBeGreaterThanOrEqual(0);
    expect(moneyMove.moneyGodBonus!.roll).toBeLessThanOrEqual(9999);
    if (moneyMove.moneyGodBonus!.roll > 0) {
      expect(moneyMove.moneyGodBonus!.rewards).toEqual([
        { type: 'COPPER', amount: moneyMove.moneyGodBonus!.roll },
      ]);
      const copperReward = moneyMove.rewards.find((reward) => reward.type === 'COPPER');
      expect(copperReward && copperReward.type === 'COPPER' ? copperReward.amount : 0).toBeGreaterThanOrEqual(
        moneyMove.moneyGodBonus!.roll,
      );
    } else {
      expect(moneyMove.moneyGodBonus!.rewards).toEqual([]);
    }
    expect(moneyMove.godFinish).toBe(true);
    expect(moneyMove.activeGod).toBe(0);
    expect(moneyMove.run.player.godId).toBe(0);

    // 生命子池：满血仍返回完整的大转盘结果（targetType=3），不把机会事件吞掉。
    await h.sql(
      `UPDATE player_maze_runs SET pending_event_json = ?, god_id = 0, god_turns = 0, turn = 0,
         status = 'ACTIVE', hp = max_hp WHERE player_id = ? AND trial_id = 1`,
      [JSON.stringify({ kind: 'chance', cellId: chanceCell.id, poolId: 2 }), h.playerId],
    );
    const fullHpChance = await postAction(h, 1, { action: TRIAL_MAZE_ACTION.CHANCE_LOTTERY });
    expect(fullHpChance.result, fullHpChance.message).toBe(TRIAL_MAZE_RESULT.OK);
    expect(fullHpChance.chanceResult).toMatchObject({ targetType: 3, label: '生命' });
    expect(fullHpChance.message).toContain('机会抽奖');

    // 单条目经验子池：福神 +20%，穷神 -20%，加成都只结算一次。
    const lo = maze.level * maze.level;
    const hi = 2 * maze.level * maze.level;
    for (const [godId, factor] of [
      [3, 1.2],
      [5, 0.8],
    ] as const) {
      await h.sql(
        `UPDATE player_maze_runs SET pending_event_json = ?, god_id = ?, god_turns = 3, turn = 0,
           status = 'ACTIVE', hp = max_hp WHERE player_id = ? AND trial_id = 1`,
        [JSON.stringify({ kind: 'chance', cellId: chanceCell.id, poolId: 1 }), godId, h.playerId],
      );
      const scaled = await postAction(h, 1, { action: TRIAL_MAZE_ACTION.CHANCE_LOTTERY });
      expect(scaled.result, scaled.message).toBe(TRIAL_MAZE_RESULT.OK);
      expect(scaled.chanceResult).toMatchObject({ targetType: 1, label: '宝物' });
      const expRewards = scaled.rewards.filter((reward) => reward.type === 'PLAYER_EXP');
      expect(expRewards).toHaveLength(1);
      const amount = expRewards[0]!.type === 'PLAYER_EXP' ? expRewards[0]!.amount : 0;
      expect(amount).toBeGreaterThanOrEqual(Math.max(1, Math.floor(lo * factor)));
      expect(amount).toBeLessThanOrEqual(Math.max(1, Math.floor(hi * factor)));
    }

    // 战神：普通/精英战败不扣迷宫 HP，Boss 战败仍扣 1。
    const fightWith = async (pending: Record<string, unknown>) => {
      await h.sql(
        `UPDATE player_maze_runs SET pending_event_json = ?, god_id = 4, god_turns = 2,
           status = 'ACTIVE', hp = 5, max_hp = 5 WHERE player_id = ? AND trial_id = 1`,
        [JSON.stringify(pending), h.playerId],
      );
      return postAction(h, 1, { action: TRIAL_MAZE_ACTION.FIGHT });
    };
    const nonBoss = await fightWith({
      kind: 'battle',
      cellId: chanceCell.id,
      poolId: 701,
      monsterLevel: 120,
      monsterName: 'elite25',
      isBoss: false,
    });
    expect(nonBoss.battleReport?.summary.winnerSide).toBe('ENEMY');
    expect(nonBoss.run.player.hp).toBe(5);
    expect(nonBoss.run.player.godId).toBe(4);
    const boss = await fightWith({
      kind: 'battle',
      cellId: chanceCell.id,
      poolId: 716,
      monsterLevel: 120,
      monsterName: 'boss25',
      isBoss: true,
    });
    expect(boss.battleReport?.summary.winnerSide).toBe('ENEMY');
    expect(boss.run.player.hp).toBe(4);
  }, 60_000);

  it('机会大转盘覆盖 1~9 九类且每个子池只结算一次；请神/送神扣 20 元宝', async () => {
    const h = await openHarness();
    await setPlayer(h, { level: 30, gold: 500 });
    const entered = await enterMaze(h, 1);
    const initial = await runRow(h, 1);
    const board = JSON.parse(String(initial?.board_json)) as TrialMazeBoard;
    const chanceCell = board.cells.find((cell) => cell.type !== 2)!;
    const table = await loadTrialMazeTable(h.app.context.tables.dir);
    const maze = table.mazes.find((item) => item.trialId === 1)!;
    const deps = { db: h.app.context.db, tables: h.app.context.tables };
    const seenTargets = new Set<number>();
    let sawEliteBattle = false;
    for (let seed = 1; seed <= 320 && (seenTargets.size < 9 || !sawEliteBattle); seed += 1) {
      await h.sql(
        `UPDATE player_maze_runs
         SET seed = ?, turn = 0, god_id = 0, god_turns = 0, status = 'ACTIVE',
             pending_event_json = ?, hp = max_hp, remote_dice = 0
         WHERE player_id = ? AND trial_id = 1`,
        [
          seed,
          JSON.stringify({ kind: 'chance', cellId: chanceCell.id, poolId: 1001 }),
          h.playerId,
        ],
      );
      const chance = await applyTrialMazeAction(
        deps,
        h.playerId,
        1,
        { action: TRIAL_MAZE_ACTION.CHANCE_LOTTERY },
        BASE_NOW,
        () => 1,
      );
      expect(chance.result, chance.message).toBe(TRIAL_MAZE_RESULT.OK);
      const result = chance.chanceResult!;
      seenTargets.add(result.targetType);
      expect(result.detail.length).toBeGreaterThan(0);
      if (result.targetType === 2) expect(result.teleportCellId).not.toBeNull();
      if (result.targetType === 5) expect([16, 17]).toContain(result.hiddenTrialId);
      if (result.targetType === 6) {
        expect(result.diceCount).toBe(1);
        expect(chance.run.player.remoteDice).toBe(1);
      }
      if (result.targetType === 7) {
        expect(result.godId).toBeGreaterThanOrEqual(2);
        expect(result.godId).toBeLessThanOrEqual(4);
        expect(chance.run.player.godTurns).toBe(maze.godTurnNum);
      }
      if (result.targetType === 1 || result.targetType === 4 || result.targetType === 8) {
        expect(chance.run.pending).toBeNull();
        expect(chance.rewards).toHaveLength(1);
      }
      if (result.targetType === 9) {
        if (chance.run.pending?.kind === 'battle') {
          sawEliteBattle = true;
          expect(chance.run.pending.poolId).toBe(701);
          expect(chance.rewards).toEqual([]);
        } else {
          expect(chance.run.pending).toBeNull();
          expect(chance.rewards).toHaveLength(1);
        }
      }
    }
    expect([...seenTargets].sort((a, b) => a - b)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9]);
    expect(sawEliteBattle).toBe(true);

    // 请神：20 元宝，只请财/福/战，取走附近善神；已有神不能再请。
    await h.sql("UPDATE player_maze_runs SET status = 'ACTIVE', pending_event_json = 'null', god_id = 0, god_turns = 0 WHERE player_id = ? AND trial_id = 1", [
      h.playerId,
    ]);
    const beforeSummon = await runRow(h, 1);
    const boardBefore = JSON.parse(String(beforeSummon?.board_json)) as TrialMazeBoard;
    const candidate = boardBefore.cells.find((cell) => cell.param0 !== null && [2, 3, 4].includes(cell.param0));
    expect(candidate).toBeDefined();
    await setPlayer(h, { gold: 100 });
    const summoned = await postAction(h, 1, { action: TRIAL_MAZE_ACTION.SUMMON_GOD });
    expect(summoned.result, summoned.message).toBe(TRIAL_MAZE_RESULT.OK);
    expect(summoned.goldConsumed).toBe(20);
    expect([2, 3, 4]).toContain(summoned.run.player.godId);
    expect(summoned.run.player.godTurns).toBe(maze.godTurnNum);
    expect(Number((await h.sql('SELECT gold FROM players WHERE id = ?', [h.playerId])).rows[0]?.gold)).toBe(80);
    const remain = summoned.run.board.cells.filter(
      (cell) => cell.param0 !== null && [2, 3, 4].includes(cell.param0),
    );
    expect(remain.length).toBe(
      boardBefore.cells.filter((cell) => cell.param0 !== null && [2, 3, 4].includes(cell.param0)).length - 1,
    );
    const again = await postAction(h, 1, { action: TRIAL_MAZE_ACTION.SUMMON_GOD });
    expect(again.result).not.toBe(TRIAL_MAZE_RESULT.OK);
    expect(again.goldConsumed).toBe(0);

    const banished = await postAction(h, 1, { action: TRIAL_MAZE_ACTION.BANISH_GOD });
    expect(banished.result, banished.message).toBe(TRIAL_MAZE_RESULT.OK);
    expect(banished.goldConsumed).toBe(20);
    expect(banished.godFinish).toBe(true);
    expect(banished.run.player.godId).toBe(0);
    expect(Number((await h.sql('SELECT gold FROM players WHERE id = ?', [h.playerId])).rows[0]?.gold)).toBe(60);
    const banishNone = await postAction(h, 1, { action: TRIAL_MAZE_ACTION.BANISH_GOD });
    expect(banishNone.result).toBe(TRIAL_MAZE_RESULT.NO_GOD);
    expect(banishNone.goldConsumed).toBe(0);

    // 附近十格内没有善神时，请神返回 NO_GOD 且不扣费。
    const clearBoard = await runRow(h, 1);
    const cleared = JSON.parse(String(clearBoard?.board_json)) as TrialMazeBoard;
    for (const cell of cleared.cells) cell.param0 = null;
    await h.sql('UPDATE player_maze_runs SET board_json = ? WHERE player_id = ? AND trial_id = 1', [
      JSON.stringify(cleared),
      h.playerId,
    ]);
    const noCandidate = await postAction(h, 1, { action: TRIAL_MAZE_ACTION.SUMMON_GOD });
    expect(noCandidate.result).toBe(TRIAL_MAZE_RESULT.NO_GOD);
    expect(noCandidate.goldConsumed).toBe(0);
    expect(Number((await h.sql('SELECT gold FROM players WHERE id = ?', [h.playerId])).rows[0]?.gold)).toBe(60);
    expect(entered.run.board.cells.length).toBeGreaterThan(0);
  }, 60_000);
});
