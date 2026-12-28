/**
 * Wave 6A · T6A-1 主线自动征战托管领域服务（服务端权威）。
 *
 * - 状态持久化于 `player_campaign_auto`，主键 `(player_id, stage_id)`；
 *   其中 `stage_id` 存数值序号 `chapter * 1000 + index`（`stageOrder`），对外返回真实字符串 `stage.id`。
 * - 所有体力/元宝扣减、奖励发放、关卡进度与任务推进均在同一事务内完成。
 * - 体力按实际完成轮次实扣：refresh 遇到期轮次，体力不足时结算可负担轮数后保留剩余进度，不报错。
 */
import { randomUUID } from 'node:crypto';
import { sql, type SQL } from 'drizzle-orm';
import {
  CAMPAIGN_AUTO_FINISH_GOLD_PER_ROUND,
  CAMPAIGN_AUTO_INTERVAL_SEC,
  CampaignAutoStatusSchema,
  RewardListSchema,
  type CampaignAutoActionResponse,
  type CampaignAutoStateResponse,
  type CampaignAutoStatus,
  type CampaignAutoTask,
  type Reward,
  type StageTableRow,
} from '@js/shared';
import type { LoadedTables } from '../config/table-loader.js';
import { type DatabaseHandle, type DbExecutor } from '../db/client.js';
import { createRepositories, type Repositories } from '../db/repositories.js';
import { appError, parseStoredJson } from '../lib/errors.js';
import { settlePlayerState, utcDateString } from './player-state.js';
import { applyRewards, mergeRewards, multiplyRewards } from './rewards.js';
import { recordQuestEvent } from './quests.js';

export { CAMPAIGN_AUTO_INTERVAL_SEC, CAMPAIGN_AUTO_FINISH_GOLD_PER_ROUND };

export const AUTO_STATUS_IDLE = 'IDLE' as const satisfies CampaignAutoStatus;
export const AUTO_STATUS_RUNNING = 'RUNNING' as const satisfies CampaignAutoStatus;
export const AUTO_STATUS_FINISHED = 'FINISHED' as const satisfies CampaignAutoStatus;

export interface CampaignAutoServiceDeps {
  db: DatabaseHandle;
  tables: LoadedTables;
}

interface RawCampaignAutoRow {
  player_id: string;
  stage_id: number | string;
  target_count: number | string;
  completed_count: number | string;
  material_times: number | string;
  started_at: number | string;
  interval_sec: number | string;
  status: string;
  pending_rewards_json: string;
  updated_at: number | string;
}

interface CampaignAutoRow {
  playerId: string;
  stageOrder: number;
  targetCount: number;
  completedCount: number;
  materialTimes: number;
  startedAt: number;
  intervalSec: number;
  status: CampaignAutoStatus;
  pendingRewardsJson: string;
  updatedAt: number;
}

interface SqlRunner {
  all?: (query: SQL) => unknown;
  run?: (query: SQL) => unknown;
  execute?: (query: SQL) => unknown;
}

async function selectRows<T>(tx: DbExecutor, query: SQL): Promise<T[]> {
  const runner = tx as unknown as SqlRunner;
  if (typeof runner.all === 'function') {
    const rows = await runner.all(query);
    return Array.isArray(rows) ? (rows as T[]) : [];
  }
  if (typeof runner.execute === 'function') {
    const result = (await runner.execute(query)) as { rows?: T[] } | T[] | undefined;
    if (Array.isArray(result)) return result;
    return Array.isArray(result?.rows) ? result.rows : [];
  }
  throw new Error('Database executor does not support raw SELECT');
}

async function executeStatement(tx: DbExecutor, query: SQL): Promise<void> {
  const runner = tx as unknown as SqlRunner;
  if (typeof runner.run === 'function') {
    await runner.run(query);
    return;
  }
  if (typeof runner.execute === 'function') {
    await runner.execute(query);
    return;
  }
  throw new Error('Database executor does not support raw write');
}

/** 数值关卡序号（与 `player_campaign_auto.stage_id` 对应）。 */
export function campaignAutoStageOrder(chapter: number, index: number): number {
  return chapter * 1000 + index;
}

const stageOrderIndexCache = new WeakMap<LoadedTables, Map<number, StageTableRow>>();

function getStageByOrder(tables: LoadedTables, order: number): StageTableRow | undefined {
  let map = stageOrderIndexCache.get(tables);
  if (!map) {
    map = new Map<number, StageTableRow>();
    for (const stage of tables.stages) {
      map.set(campaignAutoStageOrder(stage.chapter, stage.index), stage);
    }
    stageOrderIndexCache.set(tables, map);
  }
  return map.get(order);
}

function mapRow(raw: RawCampaignAutoRow): CampaignAutoRow {
  const status = CampaignAutoStatusSchema.parse(raw.status);
  return {
    playerId: String(raw.player_id),
    stageOrder: Number(raw.stage_id),
    targetCount: Number(raw.target_count),
    completedCount: Number(raw.completed_count),
    materialTimes: Number(raw.material_times),
    startedAt: Number(raw.started_at),
    intervalSec: Number(raw.interval_sec),
    status,
    pendingRewardsJson: String(raw.pending_rewards_json ?? '[]'),
    updatedAt: Number(raw.updated_at),
  };
}

function effectiveIntervalSec(row: Pick<CampaignAutoRow, 'intervalSec'>): number {
  return row.intervalSec > 0 ? row.intervalSec : CAMPAIGN_AUTO_INTERVAL_SEC;
}

function toTaskView(tables: LoadedTables, row: CampaignAutoRow): CampaignAutoTask | null {
  const stage = getStageByOrder(tables, row.stageOrder);
  if (!stage) return null;
  const remainingCount = Math.max(0, row.targetCount - row.completedCount);
  const intervalSec = effectiveIntervalSec(row);
  return {
    stageId: stage.id,
    stageName: stage.name,
    stageOrder: row.stageOrder,
    targetCount: row.targetCount,
    completedCount: row.completedCount,
    remainingCount,
    materialTimes: row.materialTimes,
    startedAt: row.startedAt,
    intervalSec,
    status: row.status,
    nextTickAt: row.status === AUTO_STATUS_RUNNING ? row.startedAt + intervalSec * 1000 : null,
    pendingRewards: parseStoredJson(RewardListSchema, row.pendingRewardsJson, 'player_campaign_auto.pending_rewards_json'),
  };
}

async function selectPlayerRows(tx: DbExecutor, playerId: string): Promise<CampaignAutoRow[]> {
  const rows = await selectRows<RawCampaignAutoRow>(
    tx,
    sql`SELECT player_id, stage_id, target_count, completed_count, material_times, started_at, interval_sec, status, pending_rewards_json, updated_at
        FROM player_campaign_auto
        WHERE player_id = ${playerId}
        ORDER BY stage_id ASC`,
  );
  return rows.map(mapRow);
}

async function selectTaskRow(
  tx: DbExecutor,
  playerId: string,
  stageOrder: number,
): Promise<CampaignAutoRow | undefined> {
  const rows = await selectRows<RawCampaignAutoRow>(
    tx,
    sql`SELECT player_id, stage_id, target_count, completed_count, material_times, started_at, interval_sec, status, pending_rewards_json, updated_at
        FROM player_campaign_auto
        WHERE player_id = ${playerId} AND stage_id = ${stageOrder}
        LIMIT 1`,
  );
  return rows[0] ? mapRow(rows[0]) : undefined;
}

async function upsertAutoRow(
  tx: DbExecutor,
  existing: CampaignAutoRow | undefined,
  values: Omit<CampaignAutoRow, 'playerId' | 'stageOrder' | 'updatedAt'> & { playerId: string; stageOrder: number },
  now: number,
): Promise<void> {
  if (existing) {
    await executeStatement(
      tx,
      sql`UPDATE player_campaign_auto
          SET target_count = ${values.targetCount},
              completed_count = ${values.completedCount},
              material_times = ${values.materialTimes},
              started_at = ${values.startedAt},
              interval_sec = ${values.intervalSec},
              status = ${values.status},
              pending_rewards_json = ${values.pendingRewardsJson},
              updated_at = ${now}
          WHERE player_id = ${values.playerId} AND stage_id = ${values.stageOrder}`,
    );
    return;
  }
  await executeStatement(
    tx,
    sql`INSERT INTO player_campaign_auto
        (player_id, stage_id, target_count, completed_count, material_times, started_at, interval_sec, status, pending_rewards_json, updated_at)
        VALUES (${values.playerId}, ${values.stageOrder}, ${values.targetCount}, ${values.completedCount}, ${values.materialTimes}, ${values.startedAt}, ${values.intervalSec}, ${values.status}, ${values.pendingRewardsJson}, ${now})`,
  );
}

function nextDailyAttempts(
  progress: { dailyAttempts: number; updatedAt: number },
  now: number,
  delta: number,
): number {
  const base = utcDateString(progress.updatedAt) === utcDateString(now) ? progress.dailyAttempts : 0;
  return base + delta;
}

type AutoPlayer = NonNullable<Awaited<ReturnType<Repositories['players']['findByIdForUpdate']>>>;
type AutoProgress = NonNullable<Awaited<ReturnType<Repositories['campaign']['findByPlayerAndStage']>>>;

/**
 * 与 `/campaign/sweep` 共享同一套掉落与体力扣减公式：
 * 体力扣除（满体力扣时重置 lastStaminaAt）、可选元宝扣减与累消账本、奖励 multiply + applyRewards、
 * dailyAttempts / clears 推进，以及按本次结算轮次（delta: count）上报主线任务事件。
 */
async function applySweepBatchFormula(
  repos: Repositories,
  tables: LoadedTables,
  player: AutoPlayer,
  progress: AutoProgress,
  stage: StageTableRow,
  count: number,
  now: number,
  options?: { goldSpent?: number },
): Promise<{ rewards: Reward[]; staminaSpent: number }> {
  const staminaSpent = stage.staminaCost * count;
  const goldSpent = options?.goldSpent ?? 0;
  const startedFromFullStamina = player.stamina >= player.maxStamina;
  await repos.players.update(player.id, {
    ...(goldSpent > 0 ? { gold: player.gold - goldSpent } : {}),
    stamina: player.stamina - staminaSpent,
    ...(startedFromFullStamina ? { lastStaminaAt: now } : {}),
    updatedAt: now,
  });
  if (goldSpent > 0) {
    await repos.p97Consume.recordGold(player.id, {
      amount: goldSpent,
      productKind: 'campaign_auto_finish',
      productRefId: stage.id,
      idempotencyKey: `campaign_auto_finish:${player.id}:${stage.id}:${now}:${randomUUID()}`,
      now,
    });
  }

  const rewards = multiplyRewards(stage.clearRewards, count);
  await applyRewards(repos, tables, player.id, rewards, now);
  await repos.campaign.update(progress.id, {
    dailyAttempts: nextDailyAttempts(progress, now, count),
    clears: progress.clears + count,
    updatedAt: now,
  });
  await recordQuestEvent(repos, tables, player.id, {
    conditionType: 3,
    newbieType: 8,
    now,
    delta: count,
  });
  await recordQuestEvent(repos, tables, player.id, {
    conditionType: 27,
    now,
    delta: count,
  });
  return { rewards, staminaSpent };
}

interface TimeSettlementOutcome {
  row: CampaignAutoRow;
  roundsSettled: number;
  staminaSpent: number;
  rewards: Reward[];
}

/**
 * 按时间推进结算 RUNNING 任务的到期轮次：
 * elapsedIntervals = floor((now - startedAt) / (intervalSec * 1000))
 * dueCount = min(elapsedIntervals, targetCount - completedCount)
 * 体力不足时只结算可负担轮数；已到期但未结算的轮次不推进 started_at，留待下次 refresh。
 */
async function settleDueRounds(
  tx: DbExecutor,
  repos: Repositories,
  tables: LoadedTables,
  playerId: string,
  row: CampaignAutoRow,
  now: number,
): Promise<TimeSettlementOutcome> {
  if (row.status !== AUTO_STATUS_RUNNING) {
    return { row, roundsSettled: 0, staminaSpent: 0, rewards: [] };
  }

  const stage = getStageByOrder(tables, row.stageOrder);
  if (!stage) {
    return { row, roundsSettled: 0, staminaSpent: 0, rewards: [] };
  }

  const intervalSec = effectiveIntervalSec(row);
  const intervalMs = intervalSec * 1000;
  const elapsedIntervals = Math.max(0, Math.floor((now - row.startedAt) / intervalMs));
  const remaining = Math.max(0, row.targetCount - row.completedCount);
  const dueCount = Math.min(elapsedIntervals, remaining);

  const player = await repos.players.findById(playerId);
  if (!player) throw appError('NOT_FOUND', '玩家不存在');

  const affordableRounds =
    stage.staminaCost > 0 ? Math.max(0, Math.floor(player.stamina / stage.staminaCost)) : dueCount;
  const roundsToSettle = Math.min(dueCount, affordableRounds);
  const pausedByStamina = dueCount > roundsToSettle;

  if (roundsToSettle <= 0) {
    // 目标轮次已全部达成但状态尚未收敛到 FINISHED 时，仅修正状态，不重复发奖。
    if (remaining === 0 && row.status === AUTO_STATUS_RUNNING) {
      await executeStatement(
        tx,
        sql`UPDATE player_campaign_auto
            SET status = ${AUTO_STATUS_FINISHED}, updated_at = ${now}
            WHERE player_id = ${playerId} AND stage_id = ${row.stageOrder}`,
      );
      return {
        row: { ...row, status: AUTO_STATUS_FINISHED, updatedAt: now },
        roundsSettled: 0,
        staminaSpent: 0,
        rewards: [],
      };
    }
    // 体力不足导致到期轮次无法结算时，将计时锚点推进至 now，防止空挂透支免冷却/免元宝信用。
    if (pausedByStamina && row.startedAt < now) {
      await executeStatement(
        tx,
        sql`UPDATE player_campaign_auto
            SET started_at = ${now}, updated_at = ${now}
            WHERE player_id = ${playerId} AND stage_id = ${row.stageOrder}`,
      );
      return {
        row: { ...row, startedAt: now, updatedAt: now },
        roundsSettled: 0,
        staminaSpent: 0,
        rewards: [],
      };
    }
    return { row, roundsSettled: 0, staminaSpent: 0, rewards: [] };
  }

  const progress = await repos.campaign.findByPlayerAndStage(playerId, stage.id);
  if (!progress || progress.clearedAt === null || progress.stars < 3) {
    throw appError('STAGE_NOT_CLEARED', '三星通关该关卡后才能进行托管结算', { stageId: stage.id });
  }

  const { rewards, staminaSpent } = await applySweepBatchFormula(
    repos,
    tables,
    player,
    progress,
    stage,
    roundsToSettle,
    now,
  );

  const nextCompleted = row.completedCount + roundsToSettle;
  const nextStatus: CampaignAutoStatus =
    nextCompleted >= row.targetCount ? AUTO_STATUS_FINISHED : AUTO_STATUS_RUNNING;
  // 若体力不足被截断且任务仍在运行，将计时锚点对齐到 now，防止剩余无体力时段转化为免冷却信用。
  const nextStartedAt =
    pausedByStamina && nextStatus === AUTO_STATUS_RUNNING
      ? now
      : row.startedAt + roundsToSettle * intervalMs;
  const mergedPending = mergeRewards([
    ...parseStoredJson(RewardListSchema, row.pendingRewardsJson, 'player_campaign_auto.pending_rewards_json'),
    ...rewards,
  ]);
  const pendingRewardsJson = JSON.stringify(mergedPending);

  await executeStatement(
    tx,
    sql`UPDATE player_campaign_auto
        SET completed_count = ${nextCompleted},
            started_at = ${nextStartedAt},
            status = ${nextStatus},
            pending_rewards_json = ${pendingRewardsJson},
            updated_at = ${now}
        WHERE player_id = ${playerId} AND stage_id = ${row.stageOrder}`,
  );

  return {
    row: {
      ...row,
      completedCount: nextCompleted,
      startedAt: nextStartedAt,
      status: nextStatus,
      pendingRewardsJson,
      updatedAt: now,
    },
    roundsSettled: roundsToSettle,
    staminaSpent,
    rewards,
  };
}

function requireStage(tables: LoadedTables, stageId: string): StageTableRow {
  const stage = tables.stagesById.get(stageId);
  if (!stage) throw appError('NOT_FOUND', '关卡不存在', { stageId });
  return stage;
}

async function buildActionResponse(
  tx: DbExecutor,
  repos: Repositories,
  deps: CampaignAutoServiceDeps,
  playerId: string,
  now: number,
  partial: {
    task: CampaignAutoTask | null;
    rewards: Reward[];
    staminaSpent: number;
    goldSpent: number;
    roundsSettled: number;
    rows?: CampaignAutoRow[];
    cachedPlayerState?: Awaited<ReturnType<typeof settlePlayerState>>;
  },
): Promise<CampaignAutoActionResponse> {
  const rows = partial.rows ?? (await selectPlayerRows(tx, playerId));
  const tasks = rows
    .map((row) => toTaskView(deps.tables, row))
    .filter((task): task is CampaignAutoTask => task !== null)
    .sort((a, b) => a.stageOrder - b.stageOrder);
  const playerState =
    partial.cachedPlayerState ?? (await settlePlayerState(repos, deps.tables, playerId, now));
  return {
    task: partial.task,
    tasks,
    rewards: partial.rewards,
    staminaSpent: partial.staminaSpent,
    goldSpent: partial.goldSpent,
    roundsSettled: partial.roundsSettled,
    serverTime: now,
    playerState,
  };
}

/** GET /campaign/auto/state */
export async function getCampaignAutoState(
  deps: CampaignAutoServiceDeps,
  playerId: string,
  now: number,
): Promise<CampaignAutoStateResponse> {
  return deps.db.withTransaction(async (tx) => {
    const repos = createRepositories(tx);
    const playerState = await settlePlayerState(repos, deps.tables, playerId, now);
    const rows = await selectPlayerRows(tx, playerId);
    const tasks = rows
      .map((row) => toTaskView(deps.tables, row))
      .filter((task): task is CampaignAutoTask => task !== null)
      .sort((a, b) => a.stageOrder - b.stageOrder);
    return {
      tasks,
      stamina: playerState.player.stamina,
      maxStamina: playerState.player.maxStamina,
      serverTime: now,
      intervalSec: CAMPAIGN_AUTO_INTERVAL_SEC,
      finishGoldPerRound: CAMPAIGN_AUTO_FINISH_GOLD_PER_ROUND,
    };
  });
}

export interface StartCampaignAutoInput {
  stageId: string;
  count: number;
  materialTimes?: number;
}

/** POST /campaign/auto/start */
export async function startCampaignAuto(
  deps: CampaignAutoServiceDeps,
  playerId: string,
  input: StartCampaignAutoInput,
  now: number,
): Promise<CampaignAutoActionResponse> {
  const stage = requireStage(deps.tables, input.stageId);
  const stageOrder = campaignAutoStageOrder(stage.chapter, stage.index);
  const materialTimes = input.materialTimes ?? 0;

  return deps.db.withTransaction(async (tx) => {
    const repos = createRepositories(tx);
    await settlePlayerState(repos, deps.tables, playerId, now);
    const player = await repos.players.findByIdForUpdate(playerId);
    if (!player) throw appError('NOT_FOUND', '玩家不存在');

    const progress = await repos.campaign.findByPlayerAndStage(playerId, stage.id);
    if (!progress || progress.clearedAt === null) {
      throw appError('STAGE_NOT_CLEARED', '通关该关卡后才能开启自动征战');
    }
    if (progress.stars < 3) {
      throw appError('STAGE_NOT_CLEARED', '三星通关该关卡后才能开启自动征战', {
        requiredStars: 3,
        currentStars: progress.stars,
      });
    }

    const existing = await selectTaskRow(tx, playerId, stageOrder);
    if (existing && existing.status === AUTO_STATUS_RUNNING) {
      throw appError('CONFLICT', '该关卡已有进行中的自动征战任务', { stageId: stage.id });
    }

    const nextRow: CampaignAutoRow = {
      playerId,
      stageOrder,
      targetCount: input.count,
      completedCount: 0,
      materialTimes,
      startedAt: now,
      intervalSec: CAMPAIGN_AUTO_INTERVAL_SEC,
      status: AUTO_STATUS_RUNNING,
      pendingRewardsJson: '[]',
      updatedAt: now,
    };
    await upsertAutoRow(tx, existing, nextRow, now);
    const task = toTaskView(deps.tables, nextRow);
    return buildActionResponse(tx, repos, deps, playerId, now, {
      task,
      rewards: [],
      staminaSpent: 0,
      goldSpent: 0,
      roundsSettled: 0,
    });
  });
}

/** POST /campaign/auto/stop */
export async function stopCampaignAuto(
  deps: CampaignAutoServiceDeps,
  playerId: string,
  stageId: string,
  now: number,
): Promise<CampaignAutoActionResponse> {
  const stage = requireStage(deps.tables, stageId);
  const stageOrder = campaignAutoStageOrder(stage.chapter, stage.index);

  return deps.db.withTransaction(async (tx) => {
    const repos = createRepositories(tx);
    await settlePlayerState(repos, deps.tables, playerId, now);
    const player = await repos.players.findByIdForUpdate(playerId);
    if (!player) throw appError('NOT_FOUND', '玩家不存在');

    const existing = await selectTaskRow(tx, playerId, stageOrder);
    if (!existing) {
      throw appError('NOT_FOUND', '该关卡没有自动征战任务', { stageId: stage.id });
    }
    if (existing.status !== AUTO_STATUS_RUNNING) {
      throw appError('CONFLICT', '自动征战任务不在进行中，无法停止', {
        stageId: stage.id,
        status: existing.status,
      });
    }

    const settled = await settleDueRounds(tx, repos, deps.tables, playerId, existing, now);
    // 若到期结算恰好已完成全部目标轮次，保持 FINISHED，不得降级为 IDLE。
    let finalRow: CampaignAutoRow;
    if (settled.row.status === AUTO_STATUS_FINISHED) {
      finalRow = settled.row;
    } else {
      finalRow = {
        ...settled.row,
        targetCount: settled.row.completedCount,
        status: AUTO_STATUS_IDLE,
        updatedAt: now,
      };
      await upsertAutoRow(
        tx,
        existing,
        {
          playerId,
          stageOrder,
          targetCount: finalRow.targetCount,
          completedCount: finalRow.completedCount,
          materialTimes: finalRow.materialTimes,
          startedAt: finalRow.startedAt,
          intervalSec: finalRow.intervalSec,
          status: finalRow.status,
          pendingRewardsJson: finalRow.pendingRewardsJson,
        },
        now,
      );
    }

    const task = toTaskView(deps.tables, finalRow);
    return buildActionResponse(tx, repos, deps, playerId, now, {
      task,
      rewards: settled.rewards,
      staminaSpent: settled.staminaSpent,
      goldSpent: 0,
      roundsSettled: settled.roundsSettled,
    });
  });
}

/** POST /campaign/auto/finish（元宝立即完成剩余全部轮次） */
export async function finishCampaignAuto(
  deps: CampaignAutoServiceDeps,
  playerId: string,
  stageId: string,
  now: number,
): Promise<CampaignAutoActionResponse> {
  const stage = requireStage(deps.tables, stageId);
  const stageOrder = campaignAutoStageOrder(stage.chapter, stage.index);

  return deps.db.withTransaction(async (tx) => {
    const repos = createRepositories(tx);
    await settlePlayerState(repos, deps.tables, playerId, now);
    const player = await repos.players.findByIdForUpdate(playerId);
    if (!player) throw appError('NOT_FOUND', '玩家不存在');

    const existing = await selectTaskRow(tx, playerId, stageOrder);
    if (!existing) {
      throw appError('NOT_FOUND', '该关卡没有自动征战任务', { stageId: stage.id });
    }
    if (existing.status !== AUTO_STATUS_RUNNING) {
      throw appError('CONFLICT', '自动征战任务不在进行中，无法立即完成', {
        stageId: stage.id,
        status: existing.status,
      });
    }

    const settled = await settleDueRounds(tx, repos, deps.tables, playerId, existing, now);
    const refreshedPlayer = await repos.players.findByIdForUpdate(playerId);
    if (!refreshedPlayer) throw appError('NOT_FOUND', '玩家不存在');

    const remaining = Math.max(0, settled.row.targetCount - settled.row.completedCount);
    const goldSpent = remaining * CAMPAIGN_AUTO_FINISH_GOLD_PER_ROUND;
    const staminaSpent = remaining * stage.staminaCost;

    if (refreshedPlayer.gold < goldSpent) {
      throw appError('INSUFFICIENT_RESOURCES', '元宝不足，无法立即完成剩余轮次', {
        required: goldSpent,
        current: refreshedPlayer.gold,
      });
    }
    if (refreshedPlayer.stamina < staminaSpent) {
      throw appError('STAMINA_INSUFFICIENT', '粮草不足，无法立即完成剩余轮次', {
        required: staminaSpent,
        current: refreshedPlayer.stamina,
      });
    }

    let rewards: Reward[] = [];
    if (remaining > 0) {
      const progress = await repos.campaign.findByPlayerAndStage(playerId, stage.id);
      if (!progress || progress.clearedAt === null || progress.stars < 3) {
        throw appError('STAGE_NOT_CLEARED', '三星通关该关卡后才能结算自动征战', { stageId: stage.id });
      }
      const batch = await applySweepBatchFormula(
        repos,
        deps.tables,
        refreshedPlayer,
        progress,
        stage,
        remaining,
        now,
        { goldSpent },
      );
      rewards = batch.rewards;
    }

    const mergedPending = mergeRewards([
      ...parseStoredJson(RewardListSchema, settled.row.pendingRewardsJson, 'player_campaign_auto.pending_rewards_json'),
      ...rewards,
    ]);
    const pendingRewardsJson = JSON.stringify(mergedPending);
    await executeStatement(
      tx,
      sql`UPDATE player_campaign_auto
          SET completed_count = ${settled.row.targetCount},
              status = ${AUTO_STATUS_FINISHED},
              pending_rewards_json = ${pendingRewardsJson},
              updated_at = ${now}
          WHERE player_id = ${playerId} AND stage_id = ${stageOrder}`,
    );

    const finishedRow: CampaignAutoRow = {
      ...settled.row,
      completedCount: settled.row.targetCount,
      status: AUTO_STATUS_FINISHED,
      pendingRewardsJson,
      updatedAt: now,
    };
    const task = toTaskView(deps.tables, finishedRow);
    return buildActionResponse(tx, repos, deps, playerId, now, {
      task,
      rewards: mergeRewards([...settled.rewards, ...rewards]),
      staminaSpent: settled.staminaSpent + staminaSpent,
      goldSpent,
      roundsSettled: settled.roundsSettled + remaining,
    });
  });
}

/** POST /campaign/auto/refresh（不传 stageId 则结算该玩家全部 RUNNING 任务） */
export async function refreshCampaignAuto(
  deps: CampaignAutoServiceDeps,
  playerId: string,
  stageId: string | undefined,
  now: number,
): Promise<CampaignAutoActionResponse> {
  const targetStage = stageId !== undefined ? requireStage(deps.tables, stageId) : undefined;

  return deps.db.withTransaction(async (tx) => {
    const repos = createRepositories(tx);
    const initialPlayerState = await settlePlayerState(repos, deps.tables, playerId, now);
    const player = await repos.players.findByIdForUpdate(playerId);
    if (!player) throw appError('NOT_FOUND', '玩家不存在');

    const allRowsBefore = await selectPlayerRows(tx, playerId);
    const targetRows = targetStage
      ? allRowsBefore.filter(
          (row) =>
            row.stageOrder === campaignAutoStageOrder(targetStage.chapter, targetStage.index) &&
            row.status === AUTO_STATUS_RUNNING,
        )
      : allRowsBefore.filter((row) => row.status === AUTO_STATUS_RUNNING);

    let roundsSettled = 0;
    let staminaSpent = 0;
    let totalRewards: Reward[] = [];
    const updatedByOrder = new Map<number, CampaignAutoRow>();

    for (const candidate of targetRows) {
      const outcome = await settleDueRounds(tx, repos, deps.tables, playerId, candidate, now);
      updatedByOrder.set(candidate.stageOrder, outcome.row);
      roundsSettled += outcome.roundsSettled;
      staminaSpent += outcome.staminaSpent;
      totalRewards = mergeRewards([...totalRewards, ...outcome.rewards]);
    }

    const allRowsAfter = allRowsBefore.map((row) => updatedByOrder.get(row.stageOrder) ?? row);
    let task: CampaignAutoTask | null = null;
    if (targetStage) {
      const order = campaignAutoStageOrder(targetStage.chapter, targetStage.index);
      const matched = allRowsAfter.find((row) => row.stageOrder === order);
      task = matched ? toTaskView(deps.tables, matched) : null;
    }

    return buildActionResponse(tx, repos, deps, playerId, now, {
      task,
      rewards: totalRewards,
      staminaSpent,
      goldSpent: 0,
      roundsSettled,
      rows: allRowsAfter,
      ...(roundsSettled === 0 ? { cachedPlayerState: initialPlayerState } : {}),
    });
  });
}
