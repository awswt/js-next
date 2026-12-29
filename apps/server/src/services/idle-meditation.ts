/**
 * 阶段 7 · T7-A3 42 打坐冥想（主城挂机经验气泡）服务层。
 * 独立表 wave7_idle_meditation，与 WP9 府邸冥想（player_meditation）完全隔离。
 * ref: js-origin/source/Assembly-CSharp/MeditationUI.cs:58-126；RootUI.cs:736-750
 */
import { eq } from 'drizzle-orm';
import { z } from 'zod';
import {
  MEDITATION_IDLE_AUTO_START_SEC,
  computeMeditationExp,
  getEffectiveMeditationSeconds,
  getMeditationCapSec,
  resolveMeditationPerMinuteExp,
  type MeditationClaimResponse,
  type MeditationStateResponse,
} from '@js/shared';
import type { DbExecutor } from '../db/client.js';
import {
  getWave7IdleMeditationTables,
  type Wave7IdleMeditationRow,
} from '../db/wave7-idle-meditation.schema.js';
import { createRepositories, type Repositories } from '../db/repositories.js';
import type { LoadedTables } from '../config/table-loader.js';
import { appError } from '../lib/errors.js';
import { applyRewards } from './rewards.js';
import { loadWave7Seed } from './wave7-seeds.js';

const Wave7MeditationSeedSchema = z.object({
  meditationExps: z
    .array(z.object({ id: z.number().int(), exp: z.number().int() }))
    .length(110),
  rules: z.object({
    userOpenLevel: z.number().int().min(1),
    vipThreshold: z.number().int().min(1),
    vipBelowCapSec: z.number().int().min(1),
    vipAtOrAboveCapSec: z.number().int().min(1),
    bubbleShowAfterSec: z.number().int().min(1),
    tickIntervalSec: z.number().int().min(1),
  }),
});
export type Wave7MeditationConfig = z.infer<typeof Wave7MeditationSeedSchema>;

export function loadWave7MeditationConfig(tablesDir: string): Promise<Wave7MeditationConfig> {
  return loadWave7Seed(tablesDir, 'wave7-meditation.json', Wave7MeditationSeedSchema);
}

async function readRow(
  exec: DbExecutor,
  playerId: string,
): Promise<Wave7IdleMeditationRow | undefined> {
  const t = getWave7IdleMeditationTables();
  const rows = await exec
    .select()
    .from(t.wave7IdleMeditation)
    .where(eq(t.wave7IdleMeditation.playerId, playerId))
    .limit(1);
  return rows[0];
}

async function upsertRow(exec: DbExecutor, row: Wave7IdleMeditationRow): Promise<void> {
  const t = getWave7IdleMeditationTables();
  const existing = await readRow(exec, row.playerId);
  if (existing) {
    await exec
      .update(t.wave7IdleMeditation)
      .set({
        meditationStartMs: row.meditationStartMs,
        lastClaimAtMs: row.lastClaimAtMs,
        totalClaimedExp: row.totalClaimedExp,
        updatedAt: row.updatedAt,
      })
      .where(eq(t.wave7IdleMeditation.playerId, row.playerId));
    return;
  }
  await exec.insert(t.wave7IdleMeditation).values(row);
}

async function requirePlayer(repos: Repositories, playerId: string) {
  const player = await repos.players.findById(playerId);
  if (!player) throw appError('NOT_FOUND', '玩家不存在');
  return player;
}

export async function getMeditationState(
  exec: DbExecutor,
  playerId: string,
  cfg: Wave7MeditationConfig,
  nowMs: number,
): Promise<MeditationStateResponse> {
  const repos = createRepositories(exec);
  const player = await requirePlayer(repos, playerId);
  const row = await readRow(exec, playerId);
  const rawStart = Math.max(0, Math.floor(row?.meditationStartMs ?? 0));
  // 时钟回拨异常（start > now）视为未在计时
  const startMs = rawStart > nowMs ? 0 : rawStart;
  const active = startMs > 0;
  const effectiveSec = getEffectiveMeditationSeconds(startMs, nowMs, player.vipLevel, cfg.rules);
  const cappedSec = getMeditationCapSec(player.vipLevel, cfg.rules);
  const isCapped = active && effectiveSec >= cappedSec;
  const minutesCompleted = Math.floor(effectiveSec / 60);
  const perMinuteExp = resolveMeditationPerMinuteExp(player.level, cfg.meditationExps);
  const claimableExp = computeMeditationExp(effectiveSec, perMinuteExp);
  const bubbleReady = active && effectiveSec >= cfg.rules.bubbleShowAfterSec;
  return {
    now: nowMs,
    active,
    meditationStartMs: startMs,
    effectiveSec,
    cappedSec,
    isCapped,
    minutesCompleted,
    perMinuteExp,
    claimableExp,
    bubbleReady,
    idleAutoStartSec: MEDITATION_IDLE_AUTO_START_SEC,
    bubbleShowAfterSec: cfg.rules.bubbleShowAfterSec,
  };
}

export async function startMeditation(
  exec: DbExecutor,
  playerId: string,
  cfg: Wave7MeditationConfig,
  nowMs: number,
): Promise<MeditationStateResponse> {
  const repos = createRepositories(exec);
  const player = await requirePlayer(repos, playerId);
  if (player.level < cfg.rules.userOpenLevel) {
    throw appError('PREREQUISITE_NOT_MET', '主公等级不足，尚未开启打坐冥想');
  }
  const row = await readRow(exec, playerId);
  // 已在计时：幂等返回，不重置已累计时间（MeditationUI.cs Start 语义）
  if (row && row.meditationStartMs > 0 && row.meditationStartMs <= nowMs) {
    return getMeditationState(exec, playerId, cfg, nowMs);
  }
  await upsertRow(exec, {
    playerId,
    meditationStartMs: nowMs,
    lastClaimAtMs: row?.lastClaimAtMs ?? 0,
    totalClaimedExp: row?.totalClaimedExp ?? 0,
    updatedAt: nowMs,
  });
  return getMeditationState(exec, playerId, cfg, nowMs);
}

export async function claimMeditation(
  exec: DbExecutor,
  repos: Repositories,
  tables: LoadedTables,
  playerId: string,
  cfg: Wave7MeditationConfig,
  nowMs: number,
): Promise<MeditationClaimResponse> {
  const player = await repos.players.findByIdForUpdate(playerId);
  if (!player) throw appError('NOT_FOUND', '玩家不存在');
  const row = await readRow(exec, playerId);
  if (!row || row.meditationStartMs <= 0 || row.meditationStartMs > nowMs) {
    return { exp: 0, meditationStartMs: 0, playerLevel: player.level, playerExp: player.exp };
  }
  const effectiveSec = getEffectiveMeditationSeconds(
    row.meditationStartMs,
    nowMs,
    player.vipLevel,
    cfg.rules,
  );
  const perMinuteExp = resolveMeditationPerMinuteExp(player.level, cfg.meditationExps);
  const exp = computeMeditationExp(effectiveSec, perMinuteExp);
  if (exp > 0) {
    // ref: MeditationUI.cs:117 addExp(exp, bGeneral: true) → 主公与上阵武将同量经验
    await applyRewards(
      repos,
      tables,
      playerId,
      [
        { type: 'PLAYER_EXP', amount: exp },
        { type: 'HERO_EXP', amount: exp },
      ],
      nowMs,
    );
  }
  const t = getWave7IdleMeditationTables();
  await exec
    .update(t.wave7IdleMeditation)
    .set({
      meditationStartMs: 0,
      lastClaimAtMs: nowMs,
      totalClaimedExp: row.totalClaimedExp + exp,
      updatedAt: nowMs,
    })
    .where(eq(t.wave7IdleMeditation.playerId, playerId));
  const updated = await requirePlayer(repos, playerId);
  return {
    exp,
    meditationStartMs: 0,
    playerLevel: updated.level,
    playerExp: updated.exp,
  };
}
