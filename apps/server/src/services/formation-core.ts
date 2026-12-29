/**
 * 阶段 7 · 06 洛书阵核拼图权威服务端领域逻辑（T7-B1）。
 * 权威出处：PHASE-7-TASK-LIST.md §三 T7-B1 第 2512–2543 行。
 *
 * - 首次初始化（发 17 枚 1 级棋子 + 100 洛书精华）只在 initialized 从 0 变 1 时发生一次；
 * - 所有写操作在调用方事务内执行，先锁玩家行；扣费与发奖同事务原子完成；
 * - upgrade / limit-break / decompose / forge 以 (player_id, request_id) 订单表做幂等重放。
 */
import { randomUUID } from 'node:crypto';
import { and, asc, eq } from 'drizzle-orm';
import {
  FORMATION_CORE_ATTR_LABELS,
  FormationCoreSeedSchema,
  FormationCoreStateResponseSchema,
  computeFormationCoreEffects,
  computeOccupiedCells,
  computePieceEffectValue,
  emptyFormationCoreEffects,
  pickWeightedPieceId,
  resolveOriginalTreasureReward,
  validatePlacement,
  type FormationCoreDecomposeRequest,
  type FormationCoreForgeRequest,
  type FormationCoreLimitBreakRequest,
  type FormationCorePieceView,
  type FormationCorePlaceRequest,
  type FormationCoreRemoveRequest,
  type FormationCoreSeed,
  type FormationCoreStateResponse,
  type FormationCoreUpgradeRequest,
  type FormationEffectKey,
  type Reward,
} from '@js/shared';
import type { LoadedTables } from '../config/table-loader.js';
import type { DbExecutor } from '../db/client.js';
import type { Repositories } from '../db/repositories.js';
import {
  getWave7FormationCoreTables,
  type PlayerFormationCorePieceRow,
} from '../db/wave7-formation-core.schema.js';
import { appError } from '../lib/errors.js';
import { applyRewards } from './rewards.js';
import { loadWave7Seed } from './wave7-seeds.js';

const FORMATION_CORE_SEED_FILE = 'wave7-formation-core.json';
const FORMATION_SET_CURRENCY_ID = 'formation_set';
const FORMATION_SET_CURRENCY_LABEL = '洛书精华';
const NEED_TREASURE_COPPER = 4;
const NEED_TREASURE_SPIRIT = 5;
const NEED_TREASURE_FORMATION_SET = 93;
/** 首次开启阵核赠送的洛书精华原版奖励类型（treasure_type 93 → currency formation_set）。 */
const FIRST_UNLOCK_TREASURE_TYPE = 93;

export interface FormationCoreDeps {
  readonly exec: DbExecutor;
  readonly repos: Repositories;
  readonly tables: LoadedTables;
}

interface CoreCostRow {
  readonly need_treasure: number;
  readonly param1: number;
}

interface CoreCostAggregate {
  readonly copper: number;
  readonly spirit: number;
  readonly formationSet: number;
}

interface CoreTemplateResolved {
  readonly id: number;
  readonly pieceType: number;
  readonly attribute: FormationEffectKey;
  readonly baseValue: number;
  readonly shape: Array<readonly [number, number]>;
}

function treasureLabel(needTreasure: number): string {
  if (needTreasure === NEED_TREASURE_COPPER) return '铜钱';
  if (needTreasure === NEED_TREASURE_SPIRIT) return '灵气';
  if (needTreasure === NEED_TREASURE_FORMATION_SET) return FORMATION_SET_CURRENCY_LABEL;
  throw appError('INTERNAL_ERROR', `阵核资源类型 ${needTreasure} 未配置可扣减映射`, {
    reason: 'UNMAPPED_NEED_TREASURE',
    needTreasure,
  });
}

export function loadFormationCoreConfig(tablesDir: string): Promise<FormationCoreSeed> {
  return loadWave7Seed(tablesDir, FORMATION_CORE_SEED_FILE, FormationCoreSeedSchema);
}

function buildTemplatesById(cfg: FormationCoreSeed): Record<number, CoreTemplateResolved> {
  const out: Record<number, CoreTemplateResolved> = {};
  for (const p of cfg.pieces) {
    out[p.id] = {
      id: p.id,
      pieceType: p.pieceType,
      attribute: p.attribute,
      baseValue: p.baseValue,
      shape: p.shape.map(([x, y]) => [x, y] as readonly [number, number]),
    };
  }
  return out;
}

function findUpgradeRow(
  cfg: FormationCoreSeed,
  pieceType: number,
  level: number,
): FormationCoreSeed['upgrades'][number] | undefined {
  return cfg.upgrades.find((u) => u.piece_type === pieceType && u.idlevel === level);
}

function aggregateCostRows(rows: readonly CoreCostRow[]): CoreCostAggregate {
  let copper = 0;
  let spirit = 0;
  let formationSet = 0;
  for (const row of rows) {
    if (row.need_treasure === NEED_TREASURE_COPPER) copper += row.param1;
    else if (row.need_treasure === NEED_TREASURE_SPIRIT) spirit += row.param1;
    else if (row.need_treasure === NEED_TREASURE_FORMATION_SET) formationSet += row.param1;
    else treasureLabel(row.need_treasure);
  }
  return { copper, spirit, formationSet };
}

async function lockPlayerOrThrow(deps: FormationCoreDeps, playerId: string) {
  const player = await deps.repos.players.findByIdForUpdate(playerId);
  if (!player) throw appError('NOT_FOUND', '玩家不存在');
  return player;
}

/**
 * 扣费辅助（§三 第 2536–2541 行）：一次聚合铜钱/灵气/洛书精华，全部余额校验通过后才在同一事务内扣除。
 * 任一不足抛 INSUFFICIENT_RESOURCES，事务回滚无半扣。
 */
async function spendCoreResourceTriples(
  deps: FormationCoreDeps,
  playerId: string,
  triples: readonly CoreCostRow[],
  now: number,
): Promise<void> {
  const agg = aggregateCostRows(triples);
  const player = await lockPlayerOrThrow(deps, playerId);
  if (agg.copper > 0 && player.copper < agg.copper) {
    throw appError('INSUFFICIENT_RESOURCES', `铜钱不足（需要 ${agg.copper}，当前 ${player.copper}）`, {
      resource: 'COPPER',
      required: agg.copper,
      current: player.copper,
    });
  }
  if (agg.spirit > 0 && player.spirit < agg.spirit) {
    throw appError('INSUFFICIENT_RESOURCES', `灵气不足（需要 ${agg.spirit}，当前 ${player.spirit}）`, {
      resource: 'SPIRIT',
      required: agg.spirit,
      current: player.spirit,
    });
  }
  if (agg.formationSet > 0) {
    const balance = await deps.repos.wp7.currencies.get(playerId, FORMATION_SET_CURRENCY_ID);
    if (balance < agg.formationSet) {
      throw appError(
        'INSUFFICIENT_RESOURCES',
        `${FORMATION_SET_CURRENCY_LABEL}不足（需要 ${agg.formationSet}，当前 ${balance}）`,
        { resource: 'FORMATION_SET', required: agg.formationSet, current: balance },
      );
    }
    const ok = await deps.repos.wp7.currencies.trySpend(
      playerId,
      FORMATION_SET_CURRENCY_ID,
      agg.formationSet,
      now,
    );
    if (!ok) {
      throw appError('INSUFFICIENT_RESOURCES', `${FORMATION_SET_CURRENCY_LABEL}不足（需要 ${agg.formationSet}）`, {
        resource: 'FORMATION_SET',
        required: agg.formationSet,
      });
    }
  }
  if (agg.copper > 0 || agg.spirit > 0) {
    await deps.repos.players.update(playerId, {
      copper: player.copper - agg.copper,
      spirit: player.spirit - agg.spirit,
      updatedAt: now,
    });
  }
}

/** 首次开启阵核：发 17 枚棋子到背包 + 100 洛书精华，只发一次（initialized 0→1）。 */
async function ensureInitializedCore(
  deps: FormationCoreDeps,
  cfg: FormationCoreSeed,
  playerId: string,
  now: number,
): Promise<void> {
  const t = getWave7FormationCoreTables();
  const stateRows = await deps.exec
    .select()
    .from(t.playerFormationCoreState)
    .where(eq(t.playerFormationCoreState.playerId, playerId))
    .limit(1);
  const state = stateRows[0];
  if (state && state.initialized === 1) return;

  await deps.exec
    .insert(t.playerFormationCoreState)
    .values({ playerId, level: 0, activeLimitBreak: 0, initialized: 1, updatedAt: now })
    .onConflictDoUpdate({
      target: t.playerFormationCoreState.playerId,
      set: { level: 0, activeLimitBreak: 0, initialized: 1, updatedAt: now },
    });

  const templatesById = buildTemplatesById(cfg);
  for (const entry of cfg.initialization) {
    const tpl = cfg.pieces.find((p) => p.pieceType === entry.pieceType);
    if (!tpl) {
      throw appError('INTERNAL_ERROR', `阵核初始化配置引用了不存在的棋子模板 ${entry.pieceType}`, {
        reason: 'INIT_PIECE_TYPE_MISSING',
        pieceType: entry.pieceType,
      });
    }
    if (!templatesById[tpl.id]) continue;
    for (let i = 0; i < entry.count; i += 1) {
      await deps.exec.insert(t.playerFormationCorePieces).values({
        playerId,
        pieceUid: randomUUID(),
        pieceId: tpl.id,
        pieceType: tpl.pieceType,
        level: entry.initialParam,
        nodeX: -1,
        nodeY: -1,
        rotated: 0,
        placed: 0,
        createdAt: now,
        updatedAt: now,
      });
    }
  }

  const bonus = cfg.firstUnlockBonus.formationSetCurrency;
  if (bonus > 0) {
    const reward = resolveOriginalTreasureReward(FIRST_UNLOCK_TREASURE_TYPE, bonus);
    if (!reward) {
      throw appError('INTERNAL_ERROR', `原版奖励类型 ${FIRST_UNLOCK_TREASURE_TYPE} 未配置可入账映射`, {
        reason: 'UNMAPPED_TREASURE_TYPE',
        treasureType: FIRST_UNLOCK_TREASURE_TYPE,
      });
    }
    await applyRewards(deps.repos, deps.tables, playerId, [reward as Reward], now);
  }
}

/**
 * 重算总等级（所有 placed=1 棋子等级之和）并同步 state.level 与 formations.luoshu_level。
 * 仅在值发生变化时写库（保持 GET 读取幂等且不改数据）。
 */
async function recomputeAndSyncLevel(
  deps: FormationCoreDeps,
  playerId: string,
  now: number,
): Promise<number> {
  const t = getWave7FormationCoreTables();
  const rows = await deps.exec
    .select()
    .from(t.playerFormationCorePieces)
    .where(eq(t.playerFormationCorePieces.playerId, playerId));
  const totalLevel = rows.reduce((sum, row) => sum + (row.placed === 1 ? row.level : 0), 0);

  const stateRows = await deps.exec
    .select()
    .from(t.playerFormationCoreState)
    .where(eq(t.playerFormationCoreState.playerId, playerId))
    .limit(1);
  const state = stateRows[0];
  if (state && state.level !== totalLevel) {
    await deps.exec
      .update(t.playerFormationCoreState)
      .set({ level: totalLevel, updatedAt: now })
      .where(eq(t.playerFormationCoreState.playerId, playerId));
  }

  const formRow = await deps.repos.formations.findByPlayerId(playerId);
  if (formRow && formRow.luoshuLevel !== totalLevel) {
    await deps.repos.formations.upsert(
      playerId,
      [
        formRow.slot0,
        formRow.slot1,
        formRow.slot2,
        formRow.slot3,
        formRow.slot4,
        formRow.slot5,
        formRow.slot6,
        formRow.slot7,
        formRow.slot8,
      ],
      now,
      { formationTemplateId: formRow.formationTemplateId, luoshuLevel: totalLevel },
    );
  }
  return totalLevel;
}

function resolvePieceUpgradeState(input: {
  cfg: FormationCoreSeed;
  tpl: CoreTemplateResolved;
  piece: PlayerFormationCorePieceRow;
  activeLimitBreak: number;
  copper: number;
  spirit: number;
  formationSetCurrency: number;
}): {
  upgradeCosts: Array<{ needTreasure: number; label: string; amount: number }>;
  canUpgrade: boolean;
  upgradeBlockReason: string | null;
  nextLevelValue: number | null;
} {
  const { cfg, tpl, piece, activeLimitBreak, copper, spirit, formationSetCurrency } = input;
  const currentUpgrade = findUpgradeRow(cfg, tpl.pieceType, piece.level);
  if (!currentUpgrade) {
    throw appError('INTERNAL_ERROR', `棋子模板 ${tpl.id} 缺少 Lv.${piece.level} 升级配置`, {
      reason: 'UPGRADE_ROW_MISSING',
      pieceType: tpl.pieceType,
      level: piece.level,
    });
  }
  if (piece.level >= cfg.maxPieceLevel) {
    return {
      upgradeCosts: [],
      canUpgrade: false,
      upgradeBlockReason: '该棋子已达最高等级',
      nextLevelValue: null,
    };
  }
  const targetLv = piece.level + 1;
  const nextUpgrade = findUpgradeRow(cfg, tpl.pieceType, targetLv);
  if (!nextUpgrade) {
    return {
      upgradeCosts: [],
      canUpgrade: false,
      upgradeBlockReason: '该棋子已达最高等级',
      nextLevelValue: null,
    };
  }
  const costRows = cfg.upgradeResources.filter((r) => r.level === piece.level);
  const upgradeCosts = costRows.map((r) => ({
    needTreasure: r.need_treasure,
    label: treasureLabel(r.need_treasure),
    amount: r.param1,
  }));
  const agg = aggregateCostRows(costRows);

  const mainMap = new Map(cfg.board.cells.map((c) => [`${c.x},${c.y}`, c.isMain] as const));
  const cells = computeOccupiedCells(piece.nodeX, piece.nodeY, tpl.shape, piece.rotated);
  const isPlaced = piece.placed === 1;
  const isFullMain = isPlaced && cells.every(([x, y]) => mainMap.get(`${x},${y}`) === true);
  const nextLevelValue = computePieceEffectValue({
    baseValue: tpl.baseValue,
    levelParam: nextUpgrade.param,
    isFullMain,
    mainNodeMultiplier: cfg.board.mainNodeMultiplier,
    activeLimitBreak: isPlaced ? activeLimitBreak : 0,
    limitBreakEffectMultPerStage: cfg.limitBreakEffectMultPerStage,
  });

  if (activeLimitBreak < nextUpgrade.active_limit_break) {
    return {
      upgradeCosts,
      canUpgrade: false,
      upgradeBlockReason: `需先将阵核突破至 ${nextUpgrade.active_limit_break} 阶才能升到 Lv.${targetLv}`,
      nextLevelValue,
    };
  }
  if (agg.copper > 0 && copper < agg.copper) {
    return {
      upgradeCosts,
      canUpgrade: false,
      upgradeBlockReason: `铜钱不足（需要 ${agg.copper}，当前 ${copper}）`,
      nextLevelValue,
    };
  }
  if (agg.spirit > 0 && spirit < agg.spirit) {
    return {
      upgradeCosts,
      canUpgrade: false,
      upgradeBlockReason: `灵气不足（需要 ${agg.spirit}，当前 ${spirit}）`,
      nextLevelValue,
    };
  }
  if (agg.formationSet > 0 && formationSetCurrency < agg.formationSet) {
    return {
      upgradeCosts,
      canUpgrade: false,
      upgradeBlockReason: `${FORMATION_SET_CURRENCY_LABEL}不足（需要 ${agg.formationSet}，当前 ${formationSetCurrency}）`,
      nextLevelValue,
    };
  }
  return { upgradeCosts, canUpgrade: true, upgradeBlockReason: null, nextLevelValue };
}

async function buildSnapshot(
  deps: FormationCoreDeps,
  cfg: FormationCoreSeed,
  playerId: string,
  now: number,
  actionMessage?: string,
): Promise<FormationCoreStateResponse> {
  const t = getWave7FormationCoreTables();
  const [pieceRows, stateRows, player, formationSetCurrency] = await Promise.all([
    deps.exec
      .select()
      .from(t.playerFormationCorePieces)
      .where(eq(t.playerFormationCorePieces.playerId, playerId))
      .orderBy(asc(t.playerFormationCorePieces.createdAt), asc(t.playerFormationCorePieces.pieceUid)),
    deps.exec
      .select()
      .from(t.playerFormationCoreState)
      .where(eq(t.playerFormationCoreState.playerId, playerId))
      .limit(1),
    deps.repos.players.findById(playerId),
    deps.repos.wp7.currencies.get(playerId, FORMATION_SET_CURRENCY_ID),
  ]);
  if (!player) throw appError('NOT_FOUND', '玩家不存在');
  const state = stateRows[0];
  const activeLimitBreak = state?.activeLimitBreak ?? 0;
  const templatesById = buildTemplatesById(cfg);
  const mainMap = new Map(cfg.board.cells.map((c) => [`${c.x},${c.y}`, c.isMain] as const));

  const pieces: FormationCorePieceView[] = pieceRows.map((row) => {
    const tpl = templatesById[row.pieceId];
    if (!tpl) {
      throw appError('INTERNAL_ERROR', `阵核棋子引用了不存在的模板 ${row.pieceId}`, {
        reason: 'PIECE_TEMPLATE_MISSING',
        pieceId: row.pieceId,
      });
    }
    const currentUpgrade = findUpgradeRow(cfg, tpl.pieceType, row.level);
    if (!currentUpgrade) {
      throw appError('INTERNAL_ERROR', `棋子模板 ${tpl.id} 缺少 Lv.${row.level} 升级配置`, {
        reason: 'UPGRADE_ROW_MISSING',
        pieceType: tpl.pieceType,
        level: row.level,
      });
    }
    const isPlaced = row.placed === 1;
    const cells = computeOccupiedCells(
      isPlaced ? row.nodeX : 0,
      isPlaced ? row.nodeY : 0,
      tpl.shape,
      row.rotated,
    );
    const isFullMain = isPlaced && cells.every(([x, y]) => mainMap.get(`${x},${y}`) === true);
    const currentValue = computePieceEffectValue({
      baseValue: tpl.baseValue,
      levelParam: currentUpgrade.param,
      isFullMain,
      mainNodeMultiplier: cfg.board.mainNodeMultiplier,
      activeLimitBreak: isPlaced ? activeLimitBreak : 0,
      limitBreakEffectMultPerStage: cfg.limitBreakEffectMultPerStage,
    });
    const upgradeState = resolvePieceUpgradeState({
      cfg,
      tpl,
      piece: row,
      activeLimitBreak,
      copper: player.copper,
      spirit: player.spirit,
      formationSetCurrency,
    });
    const pieceMeta = cfg.pieces.find((p) => p.id === row.pieceId);
    return {
      pieceUid: row.pieceUid,
      pieceId: row.pieceId,
      pieceType: row.pieceType,
      name: pieceMeta?.name ?? `阵核${row.pieceId}`,
      rank: pieceMeta?.rank ?? 1,
      attribute: tpl.attribute,
      attributeLabel: FORMATION_CORE_ATTR_LABELS[tpl.attribute],
      baseValue: tpl.baseValue,
      currentValue,
      shape: tpl.shape.map(([x, y]) => [x, y]),
      level: row.level,
      nodeX: row.nodeX,
      nodeY: row.nodeY,
      rotated: row.rotated,
      placed: row.placed,
      occupiedCells: cells.map(([x, y]) => [x, y]),
      nextLevelValue: upgradeState.nextLevelValue,
      upgradeCosts: upgradeState.upgradeCosts,
      canUpgrade: upgradeState.canUpgrade,
      upgradeBlockReason: upgradeState.upgradeBlockReason,
      decomposeRefund: cfg.decomposeRule.baseByRank * (pieceMeta?.rank ?? 1) + cfg.decomposeRule.perLevelExtra * row.level,
    };
  });

  const effects = computeFormationCoreEffects({
    pieces: pieceRows.map((row) => ({
      pieceId: row.pieceId,
      level: row.level,
      nodeX: row.nodeX,
      nodeY: row.nodeY,
      rotated: row.rotated,
      placed: row.placed,
    })),
    piecesById: templatesById,
    upgrades: cfg.upgrades,
    boardCells: cfg.board.cells,
    mainNodeMultiplier: cfg.board.mainNodeMultiplier,
    activeLimitBreak,
    limitBreakEffectMultPerStage: cfg.limitBreakEffectMultPerStage,
  });

  let limitBreakNext: FormationCoreStateResponse['limitBreakNext'] = null;
  if (activeLimitBreak < cfg.maxLimitBreak) {
    const targetStage = activeLimitBreak + 1;
    const costRows = cfg.limitBreakResources.filter((r) => r.targetStage === targetStage);
    const agg = aggregateCostRows(costRows);
    let blockReason: string | null = null;
    if (agg.formationSet > 0 && formationSetCurrency < agg.formationSet) {
      blockReason = `${FORMATION_SET_CURRENCY_LABEL}不足（需要 ${agg.formationSet}，当前 ${formationSetCurrency}）`;
    } else if (agg.copper > 0 && player.copper < agg.copper) {
      blockReason = `铜钱不足（需要 ${agg.copper}，当前 ${player.copper}）`;
    } else if (agg.spirit > 0 && player.spirit < agg.spirit) {
      blockReason = `灵气不足（需要 ${agg.spirit}，当前 ${player.spirit}）`;
    }
    limitBreakNext = {
      targetStage,
      costs: costRows.map((r) => ({
        needTreasure: r.need_treasure,
        label: treasureLabel(r.need_treasure),
        amount: r.param1,
      })),
      canBreak: blockReason === null,
      blockReason,
    };
  }

  const snapshot: Record<string, unknown> = {
    now,
    board: {
      width: cfg.board.width,
      height: cfg.board.height,
      maxBagSize: cfg.board.maxBagSize,
      mainNodeMultiplier: cfg.board.mainNodeMultiplier,
    },
    forgeCost: {
      copper: cfg.forgeCost.copper,
      spirit: cfg.forgeCost.spirit,
    },
    level: state?.level ?? 0,
    activeLimitBreak,
    maxLimitBreak: cfg.maxLimitBreak,
    formationSetCurrency,
    copper: player.copper,
    spirit: player.spirit,
    pieces,
    effects: effects ?? emptyFormationCoreEffects(),
    limitBreakNext,
  };
  if (actionMessage !== undefined) snapshot.actionMessage = actionMessage;
  return FormationCoreStateResponseSchema.parse(snapshot);
}

async function findCoreOrder(
  deps: FormationCoreDeps,
  playerId: string,
  requestId: string,
): Promise<string | null> {
  const t = getWave7FormationCoreTables();
  const rows = await deps.exec
    .select()
    .from(t.wave7FormationCoreOrders)
    .where(
      and(
        eq(t.wave7FormationCoreOrders.playerId, playerId),
        eq(t.wave7FormationCoreOrders.requestId, requestId),
      ),
    )
    .limit(1);
  return rows[0]?.resultJson ?? null;
}

async function saveCoreOrder(
  deps: FormationCoreDeps,
  playerId: string,
  requestId: string,
  actionType: 'upgrade' | 'limit-break' | 'decompose' | 'forge',
  snapshot: FormationCoreStateResponse,
  now: number,
): Promise<void> {
  const t = getWave7FormationCoreTables();
  await deps.exec.insert(t.wave7FormationCoreOrders).values({
    playerId,
    requestId,
    actionType,
    resultJson: JSON.stringify(snapshot),
    createdAt: now,
  });
}

function parseReplayOrder(resultJson: string): FormationCoreStateResponse {
  let raw: unknown;
  try {
    raw = JSON.parse(resultJson);
  } catch {
    throw appError('INTERNAL_ERROR', '阵核订单快照损坏', { reason: 'ORDER_SNAPSHOT_CORRUPT' });
  }
  return FormationCoreStateResponseSchema.parse(raw);
}

export async function getFormationCoreState(
  deps: FormationCoreDeps,
  playerId: string,
  now: number,
): Promise<FormationCoreStateResponse> {
  const cfg = await loadFormationCoreConfig(deps.tables.dir);
  await lockPlayerOrThrow(deps, playerId);
  await ensureInitializedCore(deps, cfg, playerId, now);
  await recomputeAndSyncLevel(deps, playerId, now);
  return buildSnapshot(deps, cfg, playerId, now);
}

export async function placeFormationCorePiece(
  deps: FormationCoreDeps,
  playerId: string,
  input: FormationCorePlaceRequest,
  now: number,
): Promise<FormationCoreStateResponse> {
  await lockPlayerOrThrow(deps, playerId);
  const cfg = await loadFormationCoreConfig(deps.tables.dir);
  await ensureInitializedCore(deps, cfg, playerId, now);
  const t = getWave7FormationCoreTables();
  const rows = await deps.exec
    .select()
    .from(t.playerFormationCorePieces)
    .where(eq(t.playerFormationCorePieces.playerId, playerId));
  const target = rows.find((r) => r.pieceUid === input.pieceUid);
  if (!target) {
    throw appError('NOT_FOUND', '阵核棋子不存在', { reason: 'PIECE_NOT_FOUND', pieceUid: input.pieceUid });
  }
  const templatesById = buildTemplatesById(cfg);
  const tpl = templatesById[target.pieceId];
  if (!tpl) {
    throw appError('INTERNAL_ERROR', `阵核棋子引用了不存在的模板 ${target.pieceId}`, {
      reason: 'PIECE_TEMPLATE_MISSING',
      pieceId: target.pieceId,
    });
  }
  const shapesByPieceId: Record<number, readonly (readonly [number, number])[]> = {};
  for (const p of cfg.pieces) shapesByPieceId[p.id] = p.shape;
  const check = validatePlacement({
    nodeX: input.nodeX,
    nodeY: input.nodeY,
    rotated: input.rotated,
    shape: tpl.shape,
    ignorePieceUid: input.pieceUid,
    otherPlacedPieces: rows.map((r) => ({
      pieceUid: r.pieceUid,
      pieceId: r.pieceId,
      nodeX: r.nodeX,
      nodeY: r.nodeY,
      rotated: r.rotated,
      placed: r.placed,
    })),
    shapesByPieceId,
    boardCells: cfg.board.cells,
  });
  if (!check.ok) {
    throw appError('VALIDATION_ERROR', check.message, {
      reason: check.reason,
      cells: check.cells,
    });
  }
  await deps.exec
    .update(t.playerFormationCorePieces)
    .set({
      nodeX: input.nodeX,
      nodeY: input.nodeY,
      rotated: input.rotated,
      placed: 1,
      updatedAt: now,
    })
    .where(
      and(
        eq(t.playerFormationCorePieces.playerId, playerId),
        eq(t.playerFormationCorePieces.pieceUid, input.pieceUid),
      ),
    );
  await recomputeAndSyncLevel(deps, playerId, now);
  return buildSnapshot(deps, cfg, playerId, now);
}

export async function removeFormationCorePiece(
  deps: FormationCoreDeps,
  playerId: string,
  input: FormationCoreRemoveRequest,
  now: number,
): Promise<FormationCoreStateResponse> {
  await lockPlayerOrThrow(deps, playerId);
  const cfg = await loadFormationCoreConfig(deps.tables.dir);
  await ensureInitializedCore(deps, cfg, playerId, now);
  const t = getWave7FormationCoreTables();
  const rows = await deps.exec
    .select()
    .from(t.playerFormationCorePieces)
    .where(eq(t.playerFormationCorePieces.playerId, playerId));
  const target = rows.find((r) => r.pieceUid === input.pieceUid);
  if (!target) {
    throw appError('NOT_FOUND', '阵核棋子不存在', { reason: 'PIECE_NOT_FOUND', pieceUid: input.pieceUid });
  }
  if (target.placed === 1) {
    await deps.exec
      .update(t.playerFormationCorePieces)
      .set({ placed: 0, nodeX: -1, nodeY: -1, rotated: 0, updatedAt: now })
      .where(
        and(
          eq(t.playerFormationCorePieces.playerId, playerId),
          eq(t.playerFormationCorePieces.pieceUid, input.pieceUid),
        ),
      );
    await recomputeAndSyncLevel(deps, playerId, now);
  }
  return buildSnapshot(deps, cfg, playerId, now);
}

export async function upgradeFormationCorePiece(
  deps: FormationCoreDeps,
  playerId: string,
  input: FormationCoreUpgradeRequest,
  now: number,
): Promise<FormationCoreStateResponse> {
  await lockPlayerOrThrow(deps, playerId);
  const cfg = await loadFormationCoreConfig(deps.tables.dir);
  await ensureInitializedCore(deps, cfg, playerId, now);
  const replay = await findCoreOrder(deps, playerId, input.requestId);
  if (replay !== null) return parseReplayOrder(replay);

  const t = getWave7FormationCoreTables();
  const rows = await deps.exec
    .select()
    .from(t.playerFormationCorePieces)
    .where(eq(t.playerFormationCorePieces.playerId, playerId));
  const target = rows.find((r) => r.pieceUid === input.pieceUid);
  if (!target) {
    throw appError('NOT_FOUND', '阵核棋子不存在', { reason: 'PIECE_NOT_FOUND', pieceUid: input.pieceUid });
  }
  const templatesById = buildTemplatesById(cfg);
  const tpl = templatesById[target.pieceId];
  if (!tpl) {
    throw appError('INTERNAL_ERROR', `阵核棋子引用了不存在的模板 ${target.pieceId}`, {
      reason: 'PIECE_TEMPLATE_MISSING',
      pieceId: target.pieceId,
    });
  }
  if (target.level >= cfg.maxPieceLevel) {
    throw appError('PREREQUISITE_NOT_MET', '该棋子已达最高等级');
  }
  const targetLv = target.level + 1;
  const nextUpgrade = findUpgradeRow(cfg, tpl.pieceType, targetLv);
  if (!nextUpgrade) {
    throw appError('PREREQUISITE_NOT_MET', '该棋子已达最高等级');
  }
  const stateRows = await deps.exec
    .select()
    .from(t.playerFormationCoreState)
    .where(eq(t.playerFormationCoreState.playerId, playerId))
    .limit(1);
  const activeLimitBreak = stateRows[0]?.activeLimitBreak ?? 0;
  if (activeLimitBreak < nextUpgrade.active_limit_break) {
    throw appError(
      'PREREQUISITE_NOT_MET',
      `需先将阵核突破至 ${nextUpgrade.active_limit_break} 阶才能升到 Lv.${targetLv}`,
      {
        reason: 'LIMIT_BREAK_REQUIRED',
        requiredStage: nextUpgrade.active_limit_break,
        activeLimitBreak,
        targetLevel: targetLv,
      },
    );
  }
  const costRows = cfg.upgradeResources.filter((r) => r.level === target.level);
  await spendCoreResourceTriples(deps, playerId, costRows, now);
  await deps.exec
    .update(t.playerFormationCorePieces)
    .set({ level: targetLv, updatedAt: now })
    .where(
      and(
        eq(t.playerFormationCorePieces.playerId, playerId),
        eq(t.playerFormationCorePieces.pieceUid, input.pieceUid),
      ),
    );
  await recomputeAndSyncLevel(deps, playerId, now);
  const snapshot = await buildSnapshot(deps, cfg, playerId, now);
  await saveCoreOrder(deps, playerId, input.requestId, 'upgrade', snapshot, now);
  return snapshot;
}

export async function limitBreakFormationCore(
  deps: FormationCoreDeps,
  playerId: string,
  input: FormationCoreLimitBreakRequest,
  now: number,
): Promise<FormationCoreStateResponse> {
  await lockPlayerOrThrow(deps, playerId);
  const cfg = await loadFormationCoreConfig(deps.tables.dir);
  await ensureInitializedCore(deps, cfg, playerId, now);
  const replay = await findCoreOrder(deps, playerId, input.requestId);
  if (replay !== null) return parseReplayOrder(replay);

  const t = getWave7FormationCoreTables();
  const stateRows = await deps.exec
    .select()
    .from(t.playerFormationCoreState)
    .where(eq(t.playerFormationCoreState.playerId, playerId))
    .limit(1);
  const activeLimitBreak = stateRows[0]?.activeLimitBreak ?? 0;
  if (activeLimitBreak >= cfg.maxLimitBreak) {
    throw appError('PREREQUISITE_NOT_MET', '阵核已达最高突破阶数');
  }
  const targetStage = activeLimitBreak + 1;
  const costRows = cfg.limitBreakResources.filter((r) => r.targetStage === targetStage);
  if (costRows.length === 0) {
    throw appError('INTERNAL_ERROR', `阵核突破 ${targetStage} 阶缺少消耗配置`, {
      reason: 'LIMIT_BREAK_COST_MISSING',
      targetStage,
    });
  }
  await spendCoreResourceTriples(deps, playerId, costRows, now);
  await deps.exec
    .update(t.playerFormationCoreState)
    .set({ activeLimitBreak: targetStage, updatedAt: now })
    .where(eq(t.playerFormationCoreState.playerId, playerId));
  await recomputeAndSyncLevel(deps, playerId, now);
  const snapshot = await buildSnapshot(deps, cfg, playerId, now, `突破成功！当前 ${targetStage} 阶`);
  await saveCoreOrder(deps, playerId, input.requestId, 'limit-break', snapshot, now);
  return snapshot;
}

export async function decomposeFormationCorePiece(
  deps: FormationCoreDeps,
  playerId: string,
  input: FormationCoreDecomposeRequest,
  now: number,
): Promise<FormationCoreStateResponse> {
  await lockPlayerOrThrow(deps, playerId);
  const cfg = await loadFormationCoreConfig(deps.tables.dir);
  await ensureInitializedCore(deps, cfg, playerId, now);
  const replay = await findCoreOrder(deps, playerId, input.requestId);
  if (replay !== null) return parseReplayOrder(replay);

  const t = getWave7FormationCoreTables();
  const rows = await deps.exec
    .select()
    .from(t.playerFormationCorePieces)
    .where(eq(t.playerFormationCorePieces.playerId, playerId));
  const target = rows.find((r) => r.pieceUid === input.pieceUid);
  if (!target) {
    throw appError('NOT_FOUND', '阵核棋子不存在', { reason: 'PIECE_NOT_FOUND', pieceUid: input.pieceUid });
  }
  if (target.placed === 1) {
    throw appError('VALIDATION_ERROR', '请先卸下该棋子再分解，避免误分解已上阵棋子', {
      reason: 'PIECE_PLACED',
      pieceUid: input.pieceUid,
    });
  }
  const tpl = cfg.pieces.find((p) => p.id === target.pieceId);
  if (!tpl) {
    throw appError('INTERNAL_ERROR', `阵核棋子引用了不存在的模板 ${target.pieceId}`, {
      reason: 'PIECE_TEMPLATE_MISSING',
      pieceId: target.pieceId,
    });
  }
  const amount = cfg.decomposeRule.baseByRank * tpl.rank + cfg.decomposeRule.perLevelExtra * target.level;
  await deps.exec
    .delete(t.playerFormationCorePieces)
    .where(
      and(
        eq(t.playerFormationCorePieces.playerId, playerId),
        eq(t.playerFormationCorePieces.pieceUid, input.pieceUid),
      ),
    );
  if (amount > 0) {
    const reward = resolveOriginalTreasureReward(NEED_TREASURE_FORMATION_SET, amount);
    if (!reward) {
      throw appError('INTERNAL_ERROR', `原版奖励类型 ${NEED_TREASURE_FORMATION_SET} 未配置可入账映射`, {
        reason: 'UNMAPPED_TREASURE_TYPE',
        treasureType: NEED_TREASURE_FORMATION_SET,
      });
    }
    await applyRewards(deps.repos, deps.tables, playerId, [reward as Reward], now);
  }
  await recomputeAndSyncLevel(deps, playerId, now);
  const snapshot = await buildSnapshot(
    deps,
    cfg,
    playerId,
    now,
    `分解成功，获得${FORMATION_SET_CURRENCY_LABEL} ×${amount}`,
  );
  await saveCoreOrder(deps, playerId, input.requestId, 'decompose', snapshot, now);
  return snapshot;
}

export async function forgeFormationCorePiece(
  deps: FormationCoreDeps,
  playerId: string,
  input: FormationCoreForgeRequest,
  seed: number,
  now: number,
): Promise<FormationCoreStateResponse> {
  await lockPlayerOrThrow(deps, playerId);
  const cfg = await loadFormationCoreConfig(deps.tables.dir);
  await ensureInitializedCore(deps, cfg, playerId, now);
  const replay = await findCoreOrder(deps, playerId, input.requestId);
  if (replay !== null) return parseReplayOrder(replay);

  const t = getWave7FormationCoreTables();
  const rows = await deps.exec
    .select()
    .from(t.playerFormationCorePieces)
    .where(eq(t.playerFormationCorePieces.playerId, playerId));
  const bagCount = rows.filter((r) => r.placed === 0).length;
  if (bagCount >= cfg.board.maxBagSize) {
    throw appError(
      'CONFLICT',
      `棋子背包已满（${cfg.board.maxBagSize}个），请先分解冗余棋子腾出空间`,
      { reason: 'BAG_FULL', bagCount, maxBagSize: cfg.board.maxBagSize },
    );
  }
  await spendCoreResourceTriples(
    deps,
    playerId,
    [
      { need_treasure: NEED_TREASURE_COPPER, param1: cfg.forgeCost.copper },
      { need_treasure: NEED_TREASURE_SPIRIT, param1: cfg.forgeCost.spirit },
    ],
    now,
  );
  const pieceId = pickWeightedPieceId(cfg.forgeWeights, seed);
  const tpl = cfg.pieces.find((p) => p.id === pieceId);
  if (!tpl) {
    throw appError('INTERNAL_ERROR', `凝练权重表引用了不存在的棋子模板 ${pieceId}`, {
      reason: 'FORGE_WEIGHT_TEMPLATE_MISSING',
      pieceId,
    });
  }
  await deps.exec.insert(t.playerFormationCorePieces).values({
    playerId,
    pieceUid: randomUUID(),
    pieceId: tpl.id,
    pieceType: tpl.pieceType,
    level: 1,
    nodeX: -1,
    nodeY: -1,
    rotated: 0,
    placed: 0,
    createdAt: now,
    updatedAt: now,
  });
  const snapshot = await buildSnapshot(deps, cfg, playerId, now, `凝练成功：获得「${tpl.name}」！`);
  await saveCoreOrder(deps, playerId, input.requestId, 'forge', snapshot, now);
  return snapshot;
}

/** 供测试/诊断：读取某玩家当前已放置棋子汇总后的战斗加成（无加成返回 null）。 */
export async function loadPlayerFormationCoreEffectsForTest(
  deps: FormationCoreDeps,
  playerId: string,
): Promise<ReturnType<typeof computeFormationCoreEffects> | null> {
  const { loadPlayerFormationCoreEffects } = await import('./formation-core-effects-loader.js');
  return loadPlayerFormationCoreEffects(deps.repos, playerId, deps.tables.dir);
}
