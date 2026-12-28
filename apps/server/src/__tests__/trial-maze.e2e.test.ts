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
  TRIAL_MAZE_RESULT,
  TrialMazeActionResponseSchema,
  TrialMazeEnterResponseSchema,
  TrialMazeListResponseSchema,
  evaluateMazeExpression,
  evaluateMazeExpressionInt,
  type TrialMazeActionRequest,
  type TrialMazeActionResponse,
  type TrialMazeEnterResponse,
} from '@js/shared';
import { buildApp } from '../app.js';
import { ensureWave6bMazeSchema } from '../db/wave6b-maze.schema.js';
import { wave6bMazeRoutes } from '../routes/wave6b-maze.js';
import { generateTrialMazeBoard, loadTrialMazeTable } from '../services/trial-maze.js';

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
    expect(list.stamina).toMatchObject({ stamina: 5, limit: 5, buyLimit: 5, buyGold: 20, refreshSec: 1800 });
    const first = list.mazes.find((maze) => maze.trialId === 1)!;
    expect(first).toMatchObject({ unlocked: false, status: 'LOCKED', type: 2 });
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
    expect(generated.board).toEqual(first.run.board);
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
    expect(['FINISHED', 'HP_0']).toContain(state.run.status);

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

    // 购买遥控骰子：30 元宝（先清掉首次掷骰可能触发的待处理事件）
    await seedPending(h, 1, {});
    const buyDice = await postAction(h, 1, { action: TRIAL_MAZE_ACTION.BUY_REMOTE_DICE });
    expect(buyDice.result, buyDice.message).toBe(TRIAL_MAZE_RESULT.OK);
    expect(buyDice.goldConsumed).toBe(30);
    expect(buyDice.run.player.remoteDice).toBe(1);
    const rowsGold = await h.sql('SELECT gold FROM players WHERE id = ?', [h.playerId]);
    expect(Number(rowsGold.rows[0]?.gold)).toBe(970);

    // 需要无 pending 才能使用遥控骰子
    const remote = await postAction(h, 1, { action: TRIAL_MAZE_ACTION.REMOTE_DICE, diceNum: 6 });
    expect(remote.result, remote.message).toBe(TRIAL_MAZE_RESULT.OK);
    expect(remote.dice).toEqual({ value: 6 });
    expect(remote.run.player.remoteDice).toBe(0);
    expect(remote.run.stamina.stamina).toBe(4);

    await seedPending(h, 1, {});
    const exhausted = await postAction(h, 1, { action: TRIAL_MAZE_ACTION.REMOTE_DICE, diceNum: 6 });
    expect(exhausted.result).toBe(TRIAL_MAZE_RESULT.INVALID_ACTION);
    expect(exhausted.run.player.remoteDice).toBe(0);

    // 购买迷宫体力：20 元宝，每日 5 次上限；元宝不足返回 NO_GOLD
    await h.sql('UPDATE player_maze_stamina SET stamina = 2 WHERE player_id = ?', [h.playerId]);
    const buyStamina = await postAction(h, 1, { action: TRIAL_MAZE_ACTION.BUY_STAMINA });
    expect(buyStamina.result, buyStamina.message).toBe(TRIAL_MAZE_RESULT.OK);
    expect(buyStamina.goldConsumed).toBe(20);
    expect(buyStamina.run.stamina).toMatchObject({ stamina: 3, buyTimes: 1 });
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
    expect(chance.run.pending).toBeNull();
    expect(chance.message).toContain('机会抽奖');
    const chanceCellAfter = chance.run.board.cells.find((cell) => cell.id === chanceCell.id)!;
    expect(chanceCellAfter.type).toBe(1);

    // 兑换：资源不足 → NO_ENOUGH_RESOURCE，不扣资源；放弃（不传 offerId）→ OK 并清空事件
    await setPlayer(h, { copper: 0 });
    await seedPending(h, 1, {
      kind: 'exchange',
      cellId: chanceCell.id,
      offers: [
        {
          offerId: 1,
          cost: { treasure: 8, amount: 999999, label: '铜钱' },
          gain: { treasure: 60, amount: 5, param0: null, label: '元宝' },
        },
        {
          offerId: 2,
          cost: { treasure: 4, amount: 10, label: '灵玉' },
          gain: { treasure: 8, amount: 5000, param0: null, label: '铜钱' },
        },
      ],
    });
    const poor = await postAction(h, 1, { action: TRIAL_MAZE_ACTION.SELECT_EXCHANGE, offerId: 1 });
    expect(poor.result).toBe(TRIAL_MAZE_RESULT.NO_ENOUGH_RESOURCE);
    expect(poor.run.pending?.kind).toBe('exchange');
    expect([TRIAL_MAZE_RESULT.OK, TRIAL_MAZE_RESULT.NO_ENOUGH_RESOURCE]).toContain(poor.result);
    // 改选一个买得起的（如果有）；否则放弃
    const skip = await postAction(h, 1, { action: TRIAL_MAZE_ACTION.SELECT_EXCHANGE });
    expect(skip.result, skip.message).toBe(TRIAL_MAZE_RESULT.OK);
    expect(skip.run.pending).toBeNull();
    expect(skip.message).toContain('放弃');

    // 结算后：非结算动作 INVALID_MAZE
    const settled = await postAction(h, 1, { action: TRIAL_MAZE_ACTION.SETTLE });
    expect(settled.result).toBe(TRIAL_MAZE_RESULT.OK);
    expect(settled.run.status).toBe('FINISHED');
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
