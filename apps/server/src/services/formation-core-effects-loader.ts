/**
 * 阶段 7 · 06 洛书阵核效果读取器（战斗装配用轻量模块）。
 * 权威出处：PHASE-7-TASK-LIST.md §三 T7-B1 第 2487–2507 行。
 * 只依赖 Drizzle 表与 shared 纯函数，绝不 import battle-context.ts 或 services/formations.ts（无循环依赖）。
 */
import { eq } from 'drizzle-orm';
import {
  FORMATION_EFFECT_KEYS,
  FormationCoreSeedSchema,
  computeFormationCoreEffects,
  type FormationEffects,
} from '@js/shared';
import type { Repositories } from '../db/repositories.js';
import { getWave7FormationCoreTables } from '../db/wave7-formation-core.schema.js';
import { loadWave7Seed } from './wave7-seeds.js';

function isMissingFormationCoreTable(error: unknown): boolean {
  // Drizzle 把底层 SQLite/PG 错误包在 cause 链里（error.message 只有 'Failed query: ...'），需沿 cause 展开。
  const parts: string[] = [];
  let current: unknown = error;
  for (let depth = 0; current && depth < 6; depth += 1) {
    if (current instanceof Error) {
      parts.push(current.message);
      current = (current as { cause?: unknown }).cause;
    } else {
      parts.push(String(current));
      break;
    }
  }
  const message = parts.join('\n');
  return /no such table.*player_formation_core_(pieces|state)|relation .*player_formation_core_(pieces|state).* does not exist/i.test(
    message,
  );
}

function hasNonZeroEffect(effects: FormationEffects): boolean {
  return FORMATION_EFFECT_KEYS.some((key) => effects[key] !== 0);
}

/**
 * 读取玩家当前已放置阵核棋子汇总出的 9 键战斗加成。
 * 未放置任何棋子（或尚未初始化阵核表）时返回 null，调用方应保持原战斗快照零改动。
 */
export async function loadPlayerFormationCoreEffects(
  repos: Repositories,
  playerId: string,
  tablesDir = 'data/tables',
): Promise<FormationEffects | null> {
  const tables = getWave7FormationCoreTables();
  try {
    const pieceRows = await repos.exec
      .select()
      .from(tables.playerFormationCorePieces)
      .where(eq(tables.playerFormationCorePieces.playerId, playerId));
    const placed = pieceRows.filter((row) => row.placed === 1);
    if (placed.length === 0) return null;
    const stateRows = await repos.exec
      .select()
      .from(tables.playerFormationCoreState)
      .where(eq(tables.playerFormationCoreState.playerId, playerId))
      .limit(1);
    const cfg = await loadWave7Seed(tablesDir, 'wave7-formation-core.json', FormationCoreSeedSchema);
    const piecesById: Record<number, { id: number; pieceType: number; attribute: (typeof cfg.pieces)[number]['attribute']; baseValue: number; shape: Array<readonly [number, number]> }> = {};
    for (const p of cfg.pieces) {
      piecesById[p.id] = {
        id: p.id,
        pieceType: p.pieceType,
        attribute: p.attribute,
        baseValue: p.baseValue,
        shape: p.shape.map(([x, y]) => [x, y] as readonly [number, number]),
      };
    }
    const effects = computeFormationCoreEffects({
      pieces: pieceRows.map((row) => ({
        pieceId: row.pieceId,
        level: row.level,
        nodeX: row.nodeX,
        nodeY: row.nodeY,
        rotated: row.rotated,
        placed: row.placed,
      })),
      piecesById,
      upgrades: cfg.upgrades,
      boardCells: cfg.board.cells,
      mainNodeMultiplier: cfg.board.mainNodeMultiplier,
      activeLimitBreak: stateRows[0]?.activeLimitBreak ?? 0,
      limitBreakEffectMultPerStage: cfg.limitBreakEffectMultPerStage,
    });
    return hasNonZeroEffect(effects) ? effects : null;
  } catch (error) {
    // 未启用阵核的旧玩家/旧测试库可能尚未建表：等价于无加成，严禁影响既有战斗链路。
    if (isMissingFormationCoreTable(error)) return null;
    throw error;
  }
}
