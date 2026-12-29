/**
 * 阶段 7 · T7-B1 · 06 洛书阵核拼图 服务端测试（12 组，权威出处：PHASE-7-TASK-LIST.md §三 第 2632–2653 行）。
 * 所有断言期望值来自任务卡、种子 JSON 与冻结契约；使用真实 Fastify 路由入口（不走内部 Service 绕过鉴权/解锁）。
 */
import fs from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import { sql } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import {
  AuthResponseSchema,
  BackupExportResponseSchema,
  BackupImportResponseSchema,
  FORMATION_CORE_ATTR_LABELS,
  FORMATION_EFFECT_KEYS,
  FormationCoreSeedSchema,
  FormationCoreStateResponseSchema,
  FormationOptionsResponseSchema,
  computeFormationCoreEffects,
  pickWeightedPieceId,
  rotateShapeOffsets,
  validatePlacement,
  type FormationCoreSeed,
  type FormationCoreStateResponse,
  type FormationEffectKey,
  type PlayerBackup,
} from '@js/shared';
import { buildApp } from '../app.js';
import { createRepositories } from '../db/repositories.js';
import { ensureWave7FormationCoreSchema, getWave7FormationCoreTables } from '../db/wave7-formation-core.schema.js';
import { emptyTechSpiritState } from '../domain/player-modifiers.js';
import { loadFormationCoreConfig } from '../services/formation-core.js';
import { loadPlayerBattleContext } from '../services/battle-context.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SERVER_DIR = path.resolve(HERE, '../..');
const REPO_ROOT = path.resolve(SERVER_DIR, '../..');
const SEED_DIR = path.join(REPO_ROOT, 'data/tables/seed');
const SECRET = 'wave7-formation-core-test-secret-0123456789abcdef';
const FORGE_SEED = 4242;

const cleanups: Array<() => Promise<void>> = [];

afterEach(async () => {
  while (cleanups.length > 0) {
    const fn = cleanups.pop();
    if (fn) await fn();
  }
});

interface TestApp {
  app: FastifyInstance;
  close: () => Promise<void>;
}

async function createMemoryApp(): Promise<TestApp> {
  const app = await buildApp({
    logger: false,
    databaseUrl: ':memory:',
    jwtSecret: SECRET,
    now: () => Date.UTC(2026, 5, 1, 8, 0, 0),
    seedGenerator: () => FORGE_SEED,
    authRateLimit: false,
    gmAccount: false,
    redisUrl: null,
  });
  return {
    app,
    close: async () => {
      await app.close();
    },
  };
}

async function createFileApp(): Promise<TestApp> {
  const dir = await fs.mkdtemp(path.join(tmpdir(), 'js-w7-fc-backup-'));
  const app = await buildApp({
    logger: false,
    databaseUrl: `file:${path.join(dir, 'backup.db')}`,
    jwtSecret: SECRET,
    now: () => Date.UTC(2026, 5, 1, 8, 0, 0),
    seedGenerator: () => FORGE_SEED,
    authRateLimit: false,
    gmAccount: false,
    gmEnabled: true,
    redisUrl: null,
  });
  return {
    app,
    close: async () => {
      await app.close();
      try {
        await fs.rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
      } catch {
        // Windows 下 libsql 句柄释放略滞后，残留临时目录不影响断言
      }
    },
  };
}

interface ApiResult {
  status: number;
  body: any;
}

async function call(
  app: FastifyInstance,
  method: 'GET' | 'POST' | 'PUT' | 'DELETE',
  url: string,
  token?: string,
  payload?: unknown,
): Promise<ApiResult> {
  const res = await app.inject({
    method,
    url,
    ...(token ? { headers: { authorization: `Bearer ${token}` } } : {}),
    ...(payload !== undefined ? { payload: payload as object } : {}),
  });
  const body: unknown = res.body ? res.json() : null;
  return { status: res.statusCode, body };
}

async function createGuest(app: FastifyInstance): Promise<{ token: string; playerId: string }> {
  const res = await call(app, 'POST', '/api/v1/auth/guest', undefined, {});
  expect(res.status).toBe(201);
  const parsed = AuthResponseSchema.parse(res.body);
  return { token: parsed.token, playerId: parsed.playerId };
}

async function getCoreState(app: FastifyInstance, token: string): Promise<FormationCoreStateResponse> {
  const res = await call(app, 'GET', '/api/v1/formation/core/state', token);
  expect(res.status, JSON.stringify(res.body)).toBe(200);
  return FormationCoreStateResponseSchema.parse(res.body);
}

async function topupPlayer(
  app: FastifyInstance,
  playerId: string,
  patch: { copper?: number; spirit?: number },
): Promise<void> {
  await app.context.db.withTransaction(async (tx) => {
    const repos = createRepositories(tx);
    const row = await repos.players.findById(playerId);
    if (!row) throw new Error('player missing');
    await repos.players.update(playerId, {
      copper: row.copper + (patch.copper ?? 0),
      spirit: row.spirit + (patch.spirit ?? 0),
      updatedAt: Date.UTC(2026, 5, 1, 8, 0, 0),
    });
  });
}

function pickBagPiece(state: FormationCoreStateResponse, pieceId: number) {
  const piece = state.pieces.find((p) => p.pieceId === pieceId && p.placed === 0);
  if (!piece) throw new Error(`背包中缺少棋子模板 ${pieceId}`);
  return piece;
}

function tableRows(backup: PlayerBackup, key: string): Array<Record<string, unknown>> {
  const tables = backup.tables as unknown as Record<string, Array<Record<string, unknown>> | undefined>;
  return tables[key] ?? [];
}

function hasTableKey(backup: PlayerBackup, key: string): boolean {
  const tables = backup.tables as unknown as Record<string, unknown>;
  return Object.prototype.hasOwnProperty.call(tables, key);
}

async function loadCoreSeed(): Promise<FormationCoreSeed> {
  return loadFormationCoreConfig(SEED_DIR);
}

describe('T7-B1 洛书阵核拼图服务端', () => {
  it('1) 种子合法：9 属性键全覆盖、升级表 100 行、突破资源含货币 93、形状归一化', async () => {
    // ref: data/tables/seed/wave7-formation-core.json 与任务卡 §三 T7-B1 §2 种子结构
    const raw = JSON.parse(await fs.readFile(path.join(SEED_DIR, 'wave7-formation-core.json'), 'utf8')) as unknown;
    const seed = FormationCoreSeedSchema.parse(raw);

    expect(FORMATION_EFFECT_KEYS).toHaveLength(9);
    const attrs = new Set<string>(seed.pieces.map((p) => p.attribute));
    for (const key of FORMATION_EFFECT_KEYS) expect(attrs.has(key), `种子缺少属性 ${key}`).toBe(true);
    for (const piece of seed.pieces) {
      expect(FORMATION_CORE_ATTR_LABELS[piece.attribute as FormationEffectKey]).toBeTruthy();
      // 形状归一化：最小 x/y 为 0 且含 (0,0)
      expect(Math.min(...piece.shape.map(([x]) => x))).toBe(0);
      expect(Math.min(...piece.shape.map(([, y]) => y))).toBe(0);
      expect(piece.shape.some(([x, y]) => x === 0 && y === 0)).toBe(true);
    }

    // ref: 任务卡 §2 升级表：10 模板 × 10 等级 = 100 行；Lv1-5→0 阶、Lv6-8→1 阶、Lv9-10→2 阶
    expect(seed.upgrades).toHaveLength(100);
    for (let lv = 1; lv <= 10; lv += 1) {
      const expected = lv <= 5 ? 0 : lv <= 8 ? 1 : 2;
      const rows = seed.upgrades.filter((u) => u.idlevel === lv);
      expect(rows).toHaveLength(10);
      for (const row of rows) expect(row.active_limit_break).toBe(expected);
    }

    // ref: 任务卡 §2 upgradeResources：1..9 级各 2 行（铜钱 8000*level / 灵气 200*level）
    expect(seed.upgradeResources).toHaveLength(18);
    for (let lv = 1; lv <= 9; lv += 1) {
      const rows = seed.upgradeResources.filter((r) => r.level === lv);
      expect(rows).toHaveLength(2);
      expect(rows.find((r) => r.need_treasure === 4)?.param1).toBe(8000 * lv);
      expect(rows.find((r) => r.need_treasure === 5)?.param1).toBe(200 * lv);
    }

    // ref: 任务卡 §2 limitBreakResources：targetStage 1..5，各含货币 93 与铜钱，未含灵气
    expect(seed.limitBreakResources).toHaveLength(10);
    const stageCurrency = [50, 100, 180, 300, 500];
    const stageCopper = [50000, 100000, 180000, 300000, 500000];
    for (let stage = 1; stage <= 5; stage += 1) {
      const rows = seed.limitBreakResources.filter((r) => r.targetStage === stage);
      expect(rows.find((r) => r.need_treasure === 93)?.param1).toBe(stageCurrency[stage - 1]);
      expect(rows.find((r) => r.need_treasure === 4)?.param1).toBe(stageCopper[stage - 1]);
      expect(rows.find((r) => r.need_treasure === 5)).toBeUndefined();
    }

    // ref: 任务卡 §2 初始化配置：7 模板×2 + 3 模板×1 = 17 枚，均 1 级；主位 8 格在 y=0,1 两行
    expect(seed.initialization.reduce((sum, e) => sum + e.count, 0)).toBe(17);
    for (const entry of seed.initialization) expect(entry.initialParam).toBe(1);
    expect(seed.board.width).toBe(4);
    expect(seed.board.height).toBe(4);
    expect(seed.board.maxBagSize).toBe(60);
    expect(seed.board.mainNodeMultiplier).toBe(1.25);
    expect(seed.board.cells.filter((c) => c.isMain)).toHaveLength(8);
    expect(seed.board.cells.filter((c) => c.isMain).every((c) => c.x >= 0 && c.y >= 0 && c.y <= 1)).toBe(true);
    expect(seed.maxPieceLevel).toBe(10);
    expect(seed.maxLimitBreak).toBe(5);
    expect(seed.limitBreakEffectMultPerStage).toBe(0.1);
    expect(seed.firstUnlockBonus.formationSetCurrency).toBe(100);
    expect(seed.forgeCost).toEqual({ copper: 30000, spirit: 300 });
    expect(seed.decomposeRule).toEqual({ baseByRank: 20, perLevelExtra: 5 });
    expect(seed.forgeWeights).toHaveLength(10);
    expect(seed.forgeWeights.reduce((sum, w) => sum + w.weight, 0)).toBe(120);
    expect(seed.unlockFeature).toBe('formation');
    expect(seed.unlockMinLevel).toBe(1);
  });

  it('2) 形状旋转归一化、越界拒绝、重叠拒绝', async () => {
    const seed = await loadCoreSeed();
    // ref: 任务卡 §4 坐标（顺时针旋转，x 右 y 下）：L 形 [(0,0),(1,0),(0,1)] 旋转 1 次 → [(0,0),(1,0),(1,1)]
    expect(rotateShapeOffsets([[0, 0], [1, 0], [0, 1]], 1)).toEqual([[0, 0], [1, 0], [1, 1]]);
    expect(rotateShapeOffsets([[0, 0], [1, 0], [0, 1]], 0)).toEqual([[0, 0], [1, 0], [0, 1]]);
    expect(rotateShapeOffsets([[0, 0], [1, 0]], 2)).toEqual([[0, 0], [1, 0]]);

    const shapesByPieceId: Record<number, readonly (readonly [number, number])[]> = {};
    for (const p of seed.pieces) shapesByPieceId[p.id] = p.shape;
    const boardCells = seed.board.cells;
    const baseInput = { ignorePieceUid: '', otherPlacedPieces: [], shapesByPieceId, boardCells };

    // ref: 任务卡 §4 越界规则：横 3 形状从 x=2 起会占 x=4 越界 → OUT_OF_BOUNDS
    const outOfBounds = validatePlacement({
      ...baseInput,
      nodeX: 2,
      nodeY: 0,
      rotated: 0,
      shape: shapesByPieceId[7]!,
    });
    expect(outOfBounds.ok).toBe(false);
    if (!outOfBounds.ok) expect(outOfBounds.reason).toBe('OUT_OF_BOUNDS');
    const inBounds = validatePlacement({
      ...baseInput,
      nodeX: 1,
      nodeY: 0,
      rotated: 0,
      shape: shapesByPieceId[7]!,
    });
    expect(inBounds.ok).toBe(true);

    // ref: 任务卡 §4 重叠规则：已放置的 (0,0) 单格棋子与另一枚 (0,0) 起始棋子冲突 → CELL_OCCUPIED
    const overlap = validatePlacement({
      ...baseInput,
      nodeX: 0,
      nodeY: 0,
      rotated: 0,
      shape: shapesByPieceId[2]!,
      otherPlacedPieces: [{ pieceUid: 'u1', pieceId: 1, nodeX: 0, nodeY: 0, rotated: 0, placed: 1 }],
    });
    expect(overlap.ok).toBe(false);
    if (!overlap.ok) expect(overlap.reason).toBe('CELL_OCCUPIED');
  });

  it('3) 主位共鸣判定与倍率：2x2 棋子全落在主位 → ×1.25；落在非主位 → ×1', async () => {
    const seed = await loadCoreSeed();
    const piece8 = seed.pieces.find((p) => p.id === 8)!;
    expect(piece8.attribute).toBe('initiative');
    expect(piece8.baseValue).toBe(0.02);

    const mainCheck = validatePlacement({
      nodeX: 0,
      nodeY: 0,
      rotated: 0,
      shape: piece8.shape,
      ignorePieceUid: '',
      otherPlacedPieces: [],
      shapesByPieceId: { 8: piece8.shape },
      boardCells: seed.board.cells,
    });
    expect(mainCheck.ok).toBe(true);
    if (mainCheck.ok) expect(mainCheck.isFullMain).toBe(true);

    const nonMainCheck = validatePlacement({
      nodeX: 2,
      nodeY: 2,
      rotated: 0,
      shape: piece8.shape,
      ignorePieceUid: '',
      otherPlacedPieces: [],
      shapesByPieceId: { 8: piece8.shape },
      boardCells: seed.board.cells,
    });
    expect(nonMainCheck.ok).toBe(true);
    if (nonMainCheck.ok) expect(nonMainCheck.isFullMain).toBe(false);

    // ref: 任务卡 §6 公式：baseValue(0.02) × upgrade.param(1) × mainNodeMultiplier(1.25) × 1 = 0.025
    const resonance = computeFormationCoreEffects({
      pieces: [{ pieceId: 8, level: 1, nodeX: 0, nodeY: 0, rotated: 0, placed: 1 }],
      piecesById: { 8: piece8 },
      upgrades: seed.upgrades,
      boardCells: seed.board.cells,
      mainNodeMultiplier: seed.board.mainNodeMultiplier,
      activeLimitBreak: 0,
      limitBreakEffectMultPerStage: seed.limitBreakEffectMultPerStage,
    });
    expect(resonance?.initiative).toBe(0.025);

    const nonMain = computeFormationCoreEffects({
      pieces: [{ pieceId: 8, level: 1, nodeX: 2, nodeY: 2, rotated: 0, placed: 1 }],
      piecesById: { 8: piece8 },
      upgrades: seed.upgrades,
      boardCells: seed.board.cells,
      mainNodeMultiplier: seed.board.mainNodeMultiplier,
      activeLimitBreak: 0,
      limitBreakEffectMultPerStage: seed.limitBreakEffectMultPerStage,
    });
    expect(nonMain?.initiative).toBe(0.02);
  });

  it('4) 首次开启阵核只发一次：17 枚 1 级棋子与 100 洛书精华，连续 GET 不重复发放', async () => {
    // ref: 任务卡 §3 首次开启：initialization 17 枚 1 级棋子 + firstUnlockBonus 100 货币 93
    const t = await createMemoryApp();
    cleanups.push(t.close);
    const guest = await createGuest(t.app);

    const first = await getCoreState(t.app, guest.token);
    expect(first.pieces).toHaveLength(17);
    expect(first.pieces.every((p) => p.level === 1 && p.placed === 0)).toBe(true);
    expect(first.formationSetCurrency).toBe(100);
    expect(first.level).toBe(0);
    expect(first.activeLimitBreak).toBe(0);
    const counts = new Map<number, number>();
    for (const p of first.pieces) counts.set(p.pieceId, (counts.get(p.pieceId) ?? 0) + 1);
    for (let id = 1; id <= 7; id += 1) expect(counts.get(id), `模板 ${id} 数量`).toBe(2);
    for (let id = 8; id <= 10; id += 1) expect(counts.get(id), `模板 ${id} 数量`).toBe(1);

    const second = await getCoreState(t.app, guest.token);
    expect(second.pieces).toHaveLength(17);
    expect(second.formationSetCurrency).toBe(100);

    const rows = (await t.app.context.db.db.all(
      sql`SELECT COUNT(*) AS c FROM player_formation_core_pieces WHERE player_id = ${guest.playerId}`,
    )) as Array<{ c: number }>;
    expect(Number(rows[0]?.c)).toBe(17);
    const stateRows = (await t.app.context.db.db.all(
      sql`SELECT initialized, level FROM player_formation_core_state WHERE player_id = ${guest.playerId}`,
    )) as Array<{ initialized: number; level: number }>;
    expect(stateRows).toHaveLength(1);
    expect(Number(stateRows[0]?.initialized)).toBe(1);
  });

  it('5) 摆放/移动/旋转/重叠 400/越界 400，总等级同步 formations.luoshu_level 且 options.reserved=false', async () => {
    const t = await createMemoryApp();
    cleanups.push(t.close);
    const guest = await createGuest(t.app);
    const state = await getCoreState(t.app, guest.token);
    const p2 = pickBagPiece(state, 2); // 玄龟甲片 2 格

    // 正向：摆到 (0,0) 旋转 0
    const placed = await call(t.app, 'POST', '/api/v1/formation/core/place', guest.token, {
      pieceUid: p2.pieceUid,
      nodeX: 0,
      nodeY: 0,
      rotated: 0,
    });
    expect(placed.status, JSON.stringify(placed.body)).toBe(200);
    const afterPlace = FormationCoreStateResponseSchema.parse(placed.body);
    const p2After = afterPlace.pieces.find((p) => p.pieceUid === p2.pieceUid)!;
    expect(p2After.placed).toBe(1);
    expect(p2After.nodeX).toBe(0);
    expect(p2After.nodeY).toBe(0);
    expect(p2After.rotated).toBe(0);
    expect(p2After.occupiedCells).toEqual([[0, 0], [1, 0]]);
    expect(afterPlace.level).toBe(1);

    // 负向：另一枚棋子重叠到 (0,0) → 400 VALIDATION_ERROR / CELL_OCCUPIED，且状态不脏
    const p1 = pickBagPiece(afterPlace, 1);
    const overlap = await call(t.app, 'POST', '/api/v1/formation/core/place', guest.token, {
      pieceUid: p1.pieceUid,
      nodeX: 0,
      nodeY: 0,
      rotated: 0,
    });
    expect(overlap.status).toBe(400);
    expect(overlap.body.code).toBe('VALIDATION_ERROR');
    expect(overlap.body.details?.reason).toBe('CELL_OCCUPIED');
    const untouched = await getCoreState(t.app, guest.token);
    expect(untouched.pieces.find((p) => p.pieceUid === p1.pieceUid)?.placed).toBe(0);

    // 负向：横 3 棋子从 x=2 起越界 → 400 / OUT_OF_BOUNDS
    const p7 = pickBagPiece(untouched, 7);
    const oob = await call(t.app, 'POST', '/api/v1/formation/core/place', guest.token, {
      pieceUid: p7.pieceUid,
      nodeX: 2,
      nodeY: 0,
      rotated: 0,
    });
    expect(oob.status).toBe(400);
    expect(oob.body.code).toBe('VALIDATION_ERROR');
    expect(oob.body.details?.reason).toBe('OUT_OF_BOUNDS');

    // 正向：已放置棋子原地旋转 → 占格 (0,0),(0,1)；总等级仍为 1
    const rotated = await call(t.app, 'POST', '/api/v1/formation/core/place', guest.token, {
      pieceUid: p2.pieceUid,
      nodeX: 0,
      nodeY: 0,
      rotated: 1,
    });
    expect(rotated.status, JSON.stringify(rotated.body)).toBe(200);
    const afterRotate = FormationCoreStateResponseSchema.parse(rotated.body);
    const p2Rot = afterRotate.pieces.find((p) => p.pieceUid === p2.pieceUid)!;
    expect(p2Rot.rotated).toBe(1);
    expect(p2Rot.occupiedCells).toEqual([[0, 0], [0, 1]]);

    // ref: CC-01 … options.luoshuLevel===1 且 reserved===false
    const optionsRes = await call(t.app, 'GET', '/api/v1/formation/options', guest.token);
    expect(optionsRes.status).toBe(200);
    const options = FormationOptionsResponseSchema.parse(optionsRes.body);
    expect(options.luoshu.level).toBe(1);
    expect(options.luoshu.reserved).toBe(false);

    // 卸下后总等级回到 0
    const removed = await call(t.app, 'POST', '/api/v1/formation/core/remove', guest.token, {
      pieceUid: p2.pieceUid,
    });
    expect(removed.status).toBe(200);
    const afterRemove = FormationCoreStateResponseSchema.parse(removed.body);
    expect(afterRemove.level).toBe(0);
    expect(afterRemove.pieces.find((p) => p.pieceUid === p2.pieceUid)?.placed).toBe(0);

    // 幂等：再次 remove 仍 200 且不报错
    const removedAgain = await call(t.app, 'POST', '/api/v1/formation/core/remove', guest.token, {
      pieceUid: p2.pieceUid,
    });
    expect(removedAgain.status).toBe(200);
  });

  it('6) 阵核属性汇入 loadPlayerBattleContext；卸下后战斗上下文与初始基线完全相等', async () => {
    const t = await createMemoryApp();
    cleanups.push(t.close);
    const guest = await createGuest(t.app);
    const repos = createRepositories(t.app.context.db.db);
    const baseline = await loadPlayerBattleContext(
      repos,
      t.app.context.tables,
      guest.playerId,
      emptyTechSpiritState(),
    );
    expect(baseline.units.length).toBeGreaterThan(0);

    const state = await getCoreState(t.app, guest.token);
    const p1 = pickBagPiece(state, 1); // 破军残片 dmgBonus 0.015 单格
    // ref: 任务卡 §6：放在非主位 (0,2)，不触发主位共鸣 → dmgBonus 恰为 0.015
    const placed = await call(t.app, 'POST', '/api/v1/formation/core/place', guest.token, {
      pieceUid: p1.pieceUid,
      nodeX: 0,
      nodeY: 2,
      rotated: 0,
    });
    expect(placed.status).toBe(200);
    const placedState = FormationCoreStateResponseSchema.parse(placed.body);
    expect(placedState.effects.dmgBonus).toBe(0.015);
    expect(placedState.pieces.find((p) => p.pieceUid === p1.pieceUid)?.currentValue).toBe(0.015);

    const withCore = await loadPlayerBattleContext(
      repos,
      t.app.context.tables,
      guest.playerId,
      emptyTechSpiritState(),
    );
    expect(withCore.units).toHaveLength(baseline.units.length);
    for (let i = 0; i < baseline.units.length; i += 1) {
      const before = baseline.units[i]!;
      const after = withCore.units[i]!;
      // ref: 任务卡 §6 applyFormationCoreEffectsToUnit：dmgBonus 叠加 +0.015
      expect((after.dmgBonus ?? 0) - (before.dmgBonus ?? 0)).toBeCloseTo(0.015, 10);
    }

    // 卸下后恢复基线（字节级一致）
    const removed = await call(t.app, 'POST', '/api/v1/formation/core/remove', guest.token, {
      pieceUid: p1.pieceUid,
    });
    expect(removed.status).toBe(200);
    const restored = await loadPlayerBattleContext(
      repos,
      t.app.context.tables,
      guest.playerId,
      emptyTechSpiritState(),
    );
    expect(restored).toEqual(baseline);
  });

  it('7) 战斗上下文确定性：同输入同种子多次调用结果一致，WP4 阵容选项保持兼容', async () => {
    const t = await createMemoryApp();
    cleanups.push(t.close);
    const guest = await createGuest(t.app);
    const repos = createRepositories(t.app.context.db.db);
    const state = await getCoreState(t.app, guest.token);
    const p1 = pickBagPiece(state, 1);
    const placed = await call(t.app, 'POST', '/api/v1/formation/core/place', guest.token, {
      pieceUid: p1.pieceUid,
      nodeX: 0,
      nodeY: 2,
      rotated: 0,
    });
    expect(placed.status).toBe(200);

    const a = await loadPlayerBattleContext(repos, t.app.context.tables, guest.playerId, emptyTechSpiritState());
    const b = await loadPlayerBattleContext(repos, t.app.context.tables, guest.playerId, emptyTechSpiritState());
    expect(a).toEqual(b);
    expect(a.formationRow?.luoshuLevel).toBe(1);

    // WP4 阵容 options 仍可用且返回合法结构
    const options1 = await call(t.app, 'GET', '/api/v1/formation/options', guest.token);
    const options2 = await call(t.app, 'GET', '/api/v1/formation/options', guest.token);
    expect(options1.status).toBe(200);
    expect(options1.body).toEqual(options2.body);
  });

  it('8) 升级扣 8000 铜钱/200 灵气；Lv5→Lv6 需突破 1 阶，被拒不扣资源', async () => {
    // ref: 任务卡 §7 升级结算与 upgradeResources / upgrades 表
    const t = await createMemoryApp();
    cleanups.push(t.close);
    const guest = await createGuest(t.app);
    await topupPlayer(t.app, guest.playerId, { copper: 200_000, spirit: 5_000 });
    const state = await getCoreState(t.app, guest.token);
    const startCopper = state.copper;
    const startSpirit = state.spirit;
    const p1 = pickBagPiece(state, 1);

    // 4 次升级到 Lv5：铜钱 8000+16000+24000+32000=80000；灵气 200+400+600+800=2000
    let lastState = state;
    for (let step = 1; step <= 4; step += 1) {
      const res = await call(t.app, 'POST', '/api/v1/formation/core/upgrade', guest.token, {
        pieceUid: p1.pieceUid,
        requestId: `up-test-${step}-${p1.pieceUid.slice(0, 8)}`,
      });
      expect(res.status, JSON.stringify(res.body)).toBe(200);
      lastState = FormationCoreStateResponseSchema.parse(res.body);
      expect(lastState.pieces.find((p) => p.pieceUid === p1.pieceUid)?.level).toBe(step + 1);
      expect(lastState.copper).toBe(startCopper - 8000 * (step * (step + 1)) / 2);
      expect(lastState.spirit).toBe(startSpirit - 200 * (step * (step + 1)) / 2);
    }
    expect(lastState.copper).toBe(startCopper - 80_000);
    expect(lastState.spirit).toBe(startSpirit - 2_000);
    expect(lastState.pieces.find((p) => p.pieceUid === p1.pieceUid)?.level).toBe(5);

    // 第 5 次（Lv5→Lv6）需突破 1 阶 → 拒绝且零扣减
    const blocked = await call(t.app, 'POST', '/api/v1/formation/core/upgrade', guest.token, {
      pieceUid: p1.pieceUid,
      requestId: 'up-blocked-0001',
    });
    expect(blocked.status).toBe(400);
    expect(blocked.body.code).toBe('PREREQUISITE_NOT_MET');
    const afterBlocked = await getCoreState(t.app, guest.token);
    expect(afterBlocked.copper).toBe(startCopper - 80_000);
    expect(afterBlocked.spirit).toBe(startSpirit - 2_000);
    expect(afterBlocked.pieces.find((p) => p.pieceUid === p1.pieceUid)?.level).toBe(5);
    expect(afterBlocked.activeLimitBreak).toBe(0);
    // 快照读模型同样给出阻塞提示
    expect(afterBlocked.pieces.find((p) => p.pieceUid === p1.pieceUid)?.canUpgrade).toBe(false);
    expect(afterBlocked.pieces.find((p) => p.pieceUid === p1.pieceUid)?.upgradeBlockReason).toContain('突破');
  });

  it('9) 突破产消闭环：首次 50 精华+5 万铜钱突破 1 阶，已放棋子效果×1.1；分解 rank1 Lv1=+25 精华幂等；余额不足零扣减', async () => {
    // ref: 任务卡 §7 突破/分解结算与 §13 测试 9
    const t = await createMemoryApp();
    cleanups.push(t.close);

    // 负向：初始 100 精华但 0 铜钱 → 突破被拒且精华零扣减
    const poor = await createGuest(t.app);
    const poorState = await getCoreState(t.app, poor.token);
    expect(poorState.formationSetCurrency).toBe(100);
    expect(poorState.copper).toBeLessThan(50_000);
    const poorCopper = poorState.copper;
    const poorBreak = await call(t.app, 'POST', '/api/v1/formation/core/limit-break', poor.token, {
      requestId: 'lb-poor-0001',
    });
    expect(poorBreak.status).toBe(400);
    expect(poorBreak.body.code).toBe('INSUFFICIENT_RESOURCES');
    const poorAfter = await getCoreState(t.app, poor.token);
    expect(poorAfter.formationSetCurrency).toBe(100);
    expect(poorAfter.copper).toBe(poorCopper);
    expect(poorAfter.activeLimitBreak).toBe(0);

    // 正向：足额玩家
    const guest = await createGuest(t.app);
    await topupPlayer(t.app, guest.playerId, { copper: 200_000, spirit: 5_000 });
    const state = await getCoreState(t.app, guest.token);
    const startCopper = state.copper;
    const startSpirit = state.spirit;
    const p2 = pickBagPiece(state, 2); // 玄龟甲片 dmgReduction 0.012 2 格

    // 先摆放 p2 到非主位 (2,2)（占 (2,2),(3,2)，均非主位）
    const placed = await call(t.app, 'POST', '/api/v1/formation/core/place', guest.token, {
      pieceUid: p2.pieceUid,
      nodeX: 2,
      nodeY: 2,
      rotated: 0,
    });
    expect(placed.status, JSON.stringify(placed.body)).toBe(200);

    // 突破 1 阶：扣 50 精华 + 50000 铜钱
    const lb = await call(t.app, 'POST', '/api/v1/formation/core/limit-break', guest.token, {
      requestId: 'lb-test-0001',
    });
    expect(lb.status, JSON.stringify(lb.body)).toBe(200);
    const afterLb = FormationCoreStateResponseSchema.parse(lb.body);
    expect(afterLb.activeLimitBreak).toBe(1);
    expect(afterLb.formationSetCurrency).toBe(50);
    expect(afterLb.copper).toBe(startCopper - 50_000);
    // ref: 任务卡 §6：0.012 × 1 × 1 × (1 + 1×0.1) = 0.0132
    expect(afterLb.effects.dmgReduction).toBe(0.0132);
    expect(afterLb.limitBreakNext?.targetStage).toBe(2);
    expect(afterLb.limitBreakNext?.canBreak).toBe(false);

    // 突破 1 阶后 Lv5→Lv6 可升：先 4 次升到 Lv5（-80000 铜钱 -2000 灵气），再 1 次到 Lv6（-40000 铜钱 -1000 灵气）
    for (let step = 1; step <= 4; step += 1) {
      const up = await call(t.app, 'POST', '/api/v1/formation/core/upgrade', guest.token, {
        pieceUid: p2.pieceUid,
        requestId: `up-p2-000${step}`,
      });
      expect(up.status, JSON.stringify(up.body)).toBe(200);
    }
    const up6 = await call(t.app, 'POST', '/api/v1/formation/core/upgrade', guest.token, {
      pieceUid: p2.pieceUid,
      requestId: 'up-p2-0005',
    });
    expect(up6.status, JSON.stringify(up6.body)).toBe(200);
    const afterUp6 = FormationCoreStateResponseSchema.parse(up6.body);
    expect(afterUp6.pieces.find((p) => p.pieceUid === p2.pieceUid)?.level).toBe(6);
    expect(afterUp6.copper).toBe(startCopper - 170_000);
    expect(afterUp6.spirit).toBe(startSpirit - 3_000);
    // 已放 Lv6 棋子 currentValue：0.012 × param(Lv6=2.5) × 1 × 1.1 = 0.033
    expect(afterUp6.effects.dmgReduction).toBe(0.033);

    // 分解：背包中 rank1 Lv1 棋子 → 20*1 + 5*1 = 25 精华
    const p1 = pickBagPiece(afterUp6, 1);
    const dec = await call(t.app, 'POST', '/api/v1/formation/core/decompose', guest.token, {
      pieceUid: p1.pieceUid,
      requestId: 'dec-test-0001',
    });
    expect(dec.status, JSON.stringify(dec.body)).toBe(200);
    const afterDec = FormationCoreStateResponseSchema.parse(dec.body);
    expect(afterDec.formationSetCurrency).toBe(75);
    expect(afterDec.pieces.find((p) => p.pieceUid === p1.pieceUid)).toBeUndefined();
    expect(afterDec.actionMessage).toContain('洛书精华 ×25');

    // 同 requestId 重放幂等：不重复加精华、不重复删
    const replay = await call(t.app, 'POST', '/api/v1/formation/core/decompose', guest.token, {
      pieceUid: p1.pieceUid,
      requestId: 'dec-test-0001',
    });
    expect(replay.status, JSON.stringify(replay.body)).toBe(200);
    expect(replay.body.formationSetCurrency).toBe(75);
    expect(replay.body.pieces).toHaveLength(afterDec.pieces.length);

    // 已放置棋子不可分解 → VALIDATION_ERROR，精华与棋子不变
    const decPlaced = await call(t.app, 'POST', '/api/v1/formation/core/decompose', guest.token, {
      pieceUid: p2.pieceUid,
      requestId: 'dec-placed-0001',
    });
    expect(decPlaced.status).toBe(400);
    expect(decPlaced.body.code).toBe('VALIDATION_ERROR');
    expect(decPlaced.body.details?.reason).toBe('PIECE_PLACED');

    // 突破 2 阶需 100 精华，当前 75 → INSUFFICIENT_RESOURCES 且零扣减（铜钱 30000 不动）
    const lb2 = await call(t.app, 'POST', '/api/v1/formation/core/limit-break', guest.token, {
      requestId: 'lb-test-0002',
    });
    expect(lb2.status).toBe(400);
    expect(lb2.body.code).toBe('INSUFFICIENT_RESOURCES');
    const finalState = await getCoreState(t.app, guest.token);
    expect(finalState.formationSetCurrency).toBe(75);
    expect(finalState.copper).toBe(startCopper - 170_000);
    expect(finalState.activeLimitBreak).toBe(1);
  });

  it('10) 凝练扣 30000 铜钱/300 灵气、按 seed 权重确定性出棋子、requestId 幂等、背包 60 满 CONFLICT 不扣费', async () => {
    // ref: 任务卡 §7 凝练：forgeCost{copper:30000, spirit:300}，forgeWeights 总权重 120
    const t = await createMemoryApp();
    cleanups.push(t.close);
    const guest = await createGuest(t.app);
    await topupPlayer(t.app, guest.playerId, { copper: 200_000, spirit: 5_000 });
    const state = await getCoreState(t.app, guest.token);
    const startCopper = state.copper;
    const startSpirit = state.spirit;
    expect(state.pieces).toHaveLength(17);

    const forge1 = await call(t.app, 'POST', '/api/v1/formation/core/forge', guest.token, {
      requestId: 'forge-test-0001',
    });
    expect(forge1.status, JSON.stringify(forge1.body)).toBe(200);
    const afterForge1 = FormationCoreStateResponseSchema.parse(forge1.body);
    expect(afterForge1.copper).toBe(startCopper - 30_000);
    expect(afterForge1.spirit).toBe(startSpirit - 300);
    expect(afterForge1.pieces).toHaveLength(18);
    // 独立按任务卡权重表核算：4242 % 120 = 42；累计 18,36,54 → 落在 pieceId 3（疾风灵片）
    expect(afterForge1.pieces.filter((p) => p.pieceId === 3)).toHaveLength(3);
    const newest1 = afterForge1.pieces.slice().sort((a, b) => a.pieceUid.localeCompare(b.pieceUid));
    void newest1;
    expect(afterForge1.actionMessage).toContain('凝练成功');

    // 同 requestId 重放：不扣费不重复加棋子
    const replay = await call(t.app, 'POST', '/api/v1/formation/core/forge', guest.token, {
      requestId: 'forge-test-0001',
    });
    expect(replay.status).toBe(200);
    expect(replay.body.copper).toBe(startCopper - 30_000);
    expect(replay.body.spirit).toBe(startSpirit - 300);
    expect(replay.body.pieces).toHaveLength(18);

    // 权重抽取值域（纯函数）：任意 seed 都落在 1..10 且权重>0 的模板内
    for (let seed = 0; seed < 20; seed += 1) {
      const id = pickWeightedPieceId(
        [
          { pieceId: 1, weight: 18 }, { pieceId: 2, weight: 18 }, { pieceId: 3, weight: 18 },
          { pieceId: 4, weight: 12 }, { pieceId: 5, weight: 12 }, { pieceId: 6, weight: 12 },
          { pieceId: 7, weight: 10 }, { pieceId: 8, weight: 8 }, { pieceId: 9, weight: 7 },
          { pieceId: 10, weight: 5 },
        ],
        seed,
      );
      expect(id).toBeGreaterThanOrEqual(1);
      expect(id).toBeLessThanOrEqual(10);
    }

    // 背包塞满至 60（当前 18 枚均在背包）
    const coreTables = getWave7FormationCoreTables();
    const now = Date.UTC(2026, 5, 1, 8, 0, 0);
    await t.app.context.db.withTransaction(async (tx) => {
      const extra = Array.from({ length: 42 }, (_, i) => ({
        playerId: guest.playerId,
        pieceUid: `fill-bag-${String(i).padStart(3, '0')}`,
        pieceId: 1,
        pieceType: 1,
        level: 1,
        nodeX: -1,
        nodeY: -1,
        rotated: 0,
        placed: 0,
        createdAt: now + i,
        updatedAt: now + i,
      }));
      await tx.insert(coreTables.playerFormationCorePieces).values(extra);
    });
    const fullState = await getCoreState(t.app, guest.token);
    expect(fullState.pieces.filter((p) => p.placed === 0)).toHaveLength(60);

    const forgeFull = await call(t.app, 'POST', '/api/v1/formation/core/forge', guest.token, {
      requestId: 'forge-test-0002',
    });
    expect(forgeFull.status).toBe(409);
    expect(forgeFull.body.code).toBe('CONFLICT');
    const afterFull = await getCoreState(t.app, guest.token);
    expect(afterFull.copper).toBe(startCopper - 30_000);
    expect(afterFull.spirit).toBe(startSpirit - 300);
    expect(afterFull.pieces).toHaveLength(60);
  });

  it('11) CC-01 契约：formations options reserved 为布尔 false，旧 reserved=true 断言不再成立', async () => {
    // ref: 任务卡 CC-01：reserved 从 z.literal(true) 改为 z.boolean()，洛书阵核开放后 reserved=false
    const t = await createMemoryApp();
    cleanups.push(t.close);
    const guest = await createGuest(t.app);
    const res = await call(t.app, 'GET', '/api/v1/formation/options', guest.token);
    expect(res.status).toBe(200);
    const options = FormationOptionsResponseSchema.parse(res.body);
    expect(options.luoshu.reserved).toBe(false);
    expect(typeof options.luoshu.reserved).toBe('boolean');
  });

  it('12) 存档备份往返：导出含阵核两表、导入恢复坐标/等级/旋转，订单表不随备份导出', async () => {
    // ref: 任务卡 §15 存档备份：personal 白名单含 player_formation_core_pieces/state，排除 wave7_formation_core_orders
    const t = await createFileApp();
    cleanups.push(t.close);
    const app = t.app;
    await ensureWave7FormationCoreSchema(app.context.db);

    const registered = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/register',
      payload: { username: 'w7_fc_backup_a', password: 'w7-fc-backup-pass-123' },
    });
    expect(registered.statusCode, registered.body).toBe(201);
    const auth = AuthResponseSchema.parse(registered.json());
    const headers = { authorization: `Bearer ${auth.token}` };
    const playerId = auth.playerId;

    await topupPlayer(app, playerId, { copper: 100_000, spirit: 2_000 });
    const initial = await getCoreState(app, auth.token);
    expect(initial.pieces).toHaveLength(17);
    const p2 = pickBagPiece(initial, 2);

    // 摆放 + 旋转 1 + 升级到 Lv2（扣 8000 铜钱/200 灵气）+ 突破 1 阶（扣 50 精华/50000 铜钱）
    const placed = await call(app, 'POST', '/api/v1/formation/core/place', auth.token, {
      pieceUid: p2.pieceUid,
      nodeX: 1,
      nodeY: 0,
      rotated: 1,
    });
    expect(placed.status, JSON.stringify(placed.body)).toBe(200);
    const up = await call(app, 'POST', '/api/v1/formation/core/upgrade', auth.token, {
      pieceUid: p2.pieceUid,
      requestId: 'bk-up-0001',
    });
    expect(up.status, JSON.stringify(up.body)).toBe(200);
    const lb = await call(app, 'POST', '/api/v1/formation/core/limit-break', auth.token, {
      requestId: 'bk-lb-0001',
    });
    expect(lb.status, JSON.stringify(lb.body)).toBe(200);

    const exportedRes = await app.inject({ method: 'GET', url: '/api/v1/backup/export', headers });
    expect(exportedRes.statusCode, exportedRes.body).toBe(200);
    const exported = BackupExportResponseSchema.parse(exportedRes.json());
    expect(tableRows(exported, 'playerFormationCorePieces')).toHaveLength(17);
    expect(tableRows(exported, 'playerFormationCoreState')).toHaveLength(1);
    expect(hasTableKey(exported, 'wave7FormationCoreOrders')).toBe(false);

    // 破坏当前养成数据 + 试图改状态
    await app.context.db.withTransaction(async (tx) => {
      const coreTables = getWave7FormationCoreTables();
      await tx.delete(coreTables.playerFormationCorePieces);
      await tx.delete(coreTables.playerFormationCoreState);
    });
    const wiped = await getCoreState(app, auth.token);
    expect(wiped.pieces).toHaveLength(17);
    expect(wiped.activeLimitBreak).toBe(0);

    // 导入旧备份 → 恢复坐标、等级、旋转与突破阶
    const restoredRes = await app.inject({
      method: 'POST',
      url: '/api/v1/backup/import',
      headers,
      payload: { backup: exported },
    });
    expect(restoredRes.statusCode, restoredRes.body).toBe(200);
    BackupImportResponseSchema.parse(restoredRes.json());

    const restoredRes2 = await app.inject({ method: 'GET', url: '/api/v1/backup/export', headers });
    const afterRestore = BackupExportResponseSchema.parse(restoredRes2.json());
    const stateRow = tableRows(afterRestore, 'playerFormationCoreState')[0];
    expect(stateRow?.level).toBe(2);
    expect(stateRow?.activeLimitBreak).toBe(1);
    const pieceRow = tableRows(afterRestore, 'playerFormationCorePieces').find(
      (r) => r.pieceUid === p2.pieceUid,
    );
    expect(pieceRow?.placed).toBe(1);
    expect(pieceRow?.level).toBe(2);
    expect(pieceRow?.nodeX).toBe(1);
    expect(pieceRow?.nodeY).toBe(0);
    expect(pieceRow?.rotated).toBe(1);

    // 通过真实状态接口确认恢复后一致
    const stateAfterImport = await getCoreState(app, auth.token);
    expect(stateAfterImport.activeLimitBreak).toBe(1);
    expect(stateAfterImport.level).toBe(2);
    const p2Restored = stateAfterImport.pieces.find((p) => p.pieceUid === p2.pieceUid)!;
    expect(p2Restored.nodeX).toBe(1);
    expect(p2Restored.nodeY).toBe(0);
    expect(p2Restored.rotated).toBe(1);
    expect(p2Restored.level).toBe(2);
    // 备份中不含订单表：原有 2 条订单未被导入清除
    const orderCountRows = (await app.context.db.db.all(
      sql`SELECT COUNT(*) AS c FROM wave7_formation_core_orders WHERE player_id = ${playerId}`,
    )) as Array<{ c: number }>;
    expect(Number(orderCountRows[0]?.c)).toBe(2);
  }, 60_000);
});
