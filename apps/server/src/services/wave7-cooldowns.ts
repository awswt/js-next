/**
 * 阶段 7 · T7-A1 01 战斗冷却服务层。
 * 账本表：wave7_player_cooldowns（账号级 scope='ACCOUNT'、sub_key=''）；清 CD 幂等订单：wave7_cooldown_clear_orders。
 * 全部读写由调用方传入的 DbExecutor（通常为 withTransaction 的 tx）执行，禁止嵌套事务。
 */
import { and, eq } from 'drizzle-orm';
import { z } from 'zod';
import {
  computeCooldownClearGold,
  computeFailCooldownSec,
  formatDurationHms,
  formatOriginalText,
  getUtc8BusinessDayKey,
  resolveCooldownTierSec,
  type Wave7CooldownClearRequest,
  type Wave7CooldownClearResponse,
  type Wave7CooldownId,
  type Wave7CooldownListResponse,
} from '@js/shared';
import type { DbExecutor } from '../db/client.js';
import { getWave7CooldownTables, type Wave7PlayerCooldownRow } from '../db/wave7-cooldown.schema.js';
import type { Repositories } from '../db/repositories.js';
import { appError } from '../lib/errors.js';
import { chargeGoldIdempotent } from './wave7-rewards.js';
import { loadWave7Seed } from './wave7-seeds.js';

const Wave7CooldownSeedSchema = z.object({
  cooldowns: z.array(
    z.object({
      idcooldown: z.number().int(),
      idconsume_tip: z.number().int().nullable().optional(),
      name: z.string(),
      desc: z.string(),
      gold_consume: z.number().int().nullable().optional(),
    }),
  ),
  battleCds: z.array(z.object({ id: z.number().int(), cd_time: z.number().int() })),
  hooks: z.record(
    z.string(),
    z.object({
      mode: z.string(),
      failThreshold: z.number().int().optional(),
      successThreshold: z.number().int().optional(),
      cdTierIndex: z.number().int().optional(),
      clearable: z.boolean().optional(),
    }),
  ),
});
export type Wave7CooldownConfig = z.infer<typeof Wave7CooldownSeedSchema>;

export function loadWave7CooldownConfig(tablesDir: string): Promise<Wave7CooldownConfig> {
  return loadWave7Seed(tablesDir, 'wave7-cooldowns.json', Wave7CooldownSeedSchema);
}

/**
 * 外部触发型冷却（如 6C 协助降妖 / monster_help）的时长：读种子 hooks[name].cdTierIndex 映射 battleCds 档位（秒）。
 * 时长由种子真值驱动，禁止在业务服务中硬编码秒数。
 */
export function resolveWave7ExternalCooldownSec(
  cfg: Wave7CooldownConfig,
  cooldownId: Wave7CooldownId,
): number {
  const item = cooldownCfg(cfg, cooldownId);
  const tierIndex = item ? Math.max(0, cfg.hooks[item.name]?.cdTierIndex ?? 0) : 0;
  return Math.max(0, resolveCooldownTierSec(cfg.battleCds, tierIndex));
}

function cooldownCfg(cfg: Wave7CooldownConfig, cooldownId: number) {
  return cfg.cooldowns.find((c) => c.idcooldown === cooldownId);
}

function goldConsumeOf(cfg: Wave7CooldownConfig, cooldownId: number): number {
  return Math.max(0, Math.floor(cooldownCfg(cfg, cooldownId)?.gold_consume ?? 0));
}

function failThresholdOf(cfg: Wave7CooldownConfig, cooldownId: number): number {
  const item = cooldownCfg(cfg, cooldownId);
  if (!item) return 0;
  return Math.max(0, Math.floor(cfg.hooks[item.name]?.failThreshold ?? 0));
}

async function readRow(
  exec: DbExecutor,
  playerId: string,
  cooldownId: number,
): Promise<Wave7PlayerCooldownRow | undefined> {
  const t = getWave7CooldownTables();
  const rows = await exec
    .select()
    .from(t.wave7PlayerCooldowns)
    .where(
      and(
        eq(t.wave7PlayerCooldowns.playerId, playerId),
        eq(t.wave7PlayerCooldowns.scope, 'ACCOUNT'),
        eq(t.wave7PlayerCooldowns.cooldownId, cooldownId),
        eq(t.wave7PlayerCooldowns.subKey, ''),
      ),
    );
  return rows[0];
}

async function upsertRow(
  exec: DbExecutor,
  row: {
    playerId: string;
    cooldownId: number;
    failCount: number;
    untilMs: number;
    dayKey: string;
    updatedAt: number;
  },
): Promise<void> {
  const t = getWave7CooldownTables();
  const values = { ...row, scope: 'ACCOUNT', subKey: '' };
  await exec
    .insert(t.wave7PlayerCooldowns)
    .values(values)
    .onConflictDoUpdate({
      target: [
        t.wave7PlayerCooldowns.playerId,
        t.wave7PlayerCooldowns.scope,
        t.wave7PlayerCooldowns.cooldownId,
        t.wave7PlayerCooldowns.subKey,
      ],
      set: {
        failCount: row.failCount,
        untilMs: row.untilMs,
        dayKey: row.dayKey,
        updatedAt: row.updatedAt,
      },
    });
}

export async function getWave7CooldownOverview(
  exec: DbExecutor,
  playerId: string,
  cfg: Wave7CooldownConfig,
  now: number,
): Promise<Wave7CooldownListResponse> {
  const t = getWave7CooldownTables();
  const rows = await exec
    .select()
    .from(t.wave7PlayerCooldowns)
    .where(and(eq(t.wave7PlayerCooldowns.playerId, playerId), eq(t.wave7PlayerCooldowns.scope, 'ACCOUNT')));
  const rowByCooldown = new Map<number, Wave7PlayerCooldownRow>();
  for (const row of rows) {
    if (row.subKey !== '') continue;
    rowByCooldown.set(row.cooldownId, row);
  }
  const todayKey = getUtc8BusinessDayKey(now);
  const items = [1, 2, 3, 4, 5, 6].map((id) => {
    const item = cfg.cooldowns.find((c) => c.idcooldown === id);
    const row = rowByCooldown.get(id);
    const goldConsume = goldConsumeOf(cfg, id);
    const remainingSec = row && row.untilMs > now ? Math.ceil((row.untilMs - now) / 1000) : 0;
    const effectiveFailCount = row && row.dayKey === todayKey ? row.failCount : 0;
    return {
      cooldownId: id as Wave7CooldownId,
      name: item?.name ?? '',
      desc: item?.desc ?? '',
      goldConsume,
      clearable: goldConsume > 0,
      inCd: remainingSec > 0,
      remainingSec,
      untilMs: remainingSec > 0 && row ? row.untilMs : 0,
      failCount: Math.max(0, Math.floor(effectiveFailCount)),
      clearGoldCost: computeCooldownClearGold(remainingSec, goldConsume),
      failThreshold: failThresholdOf(cfg, id),
    };
  });
  return { now: Math.floor(now), items };
}

export async function assertWave7CooldownReady(
  exec: DbExecutor,
  playerId: string,
  cooldownId: Wave7CooldownId,
  cfg: Wave7CooldownConfig,
  now: number,
): Promise<void> {
  const row = await readRow(exec, playerId, cooldownId);
  if (!row || row.untilMs <= now) return;
  const remainingSec = Math.ceil((row.untilMs - now) / 1000);
  const goldConsume = goldConsumeOf(cfg, cooldownId);
  const hms = formatDurationHms(remainingSec);
  let message: string;
  if (cooldownId === 5) {
    message = formatOriginalText('{0}后可继续攻击复仇的魔王。', hms);
  } else {
    const desc = cooldownCfg(cfg, cooldownId)?.desc ?? '玩法';
    message = `${desc}冷却中：还需等待 ${hms}`;
    if (goldConsume > 0) message += '（可在右上角冷却栏花元宝立即清除）';
  }
  throw appError('CONFLICT', message, {
    reason: 'COOLDOWN_ACTIVE',
    cooldownId,
    remainingSec,
    untilMs: row.untilMs,
    clearable: goldConsume > 0,
    clearGoldCost: computeCooldownClearGold(remainingSec, goldConsume),
  });
}

export interface Wave7CooldownOutcomeRecord {
  triggeredSec: number;
  failCount: number;
}

export async function recordWave7CooldownOutcome(
  exec: DbExecutor,
  playerId: string,
  cooldownId: Wave7CooldownId,
  outcome: { kind: 'FAIL' | 'WIN' | 'SUCCESS_OP' },
  cfg: Wave7CooldownConfig,
  now: number,
): Promise<Wave7CooldownOutcomeRecord> {
  const t = getWave7CooldownTables();
  if (outcome.kind === 'WIN') {
    await exec
      .delete(t.wave7PlayerCooldowns)
      .where(
        and(
          eq(t.wave7PlayerCooldowns.playerId, playerId),
          eq(t.wave7PlayerCooldowns.scope, 'ACCOUNT'),
          eq(t.wave7PlayerCooldowns.cooldownId, cooldownId),
          eq(t.wave7PlayerCooldowns.subKey, ''),
        ),
      );
    return { triggeredSec: 0, failCount: 0 };
  }
  const todayKey = getUtc8BusinessDayKey(now);
  const old = await readRow(exec, playerId, cooldownId);
  const base = old && old.dayKey === todayKey ? old.failCount : 0;

  if (outcome.kind === 'FAIL') {
    const threshold = failThresholdOf(cfg, cooldownId);
    if (threshold <= 0) return { triggeredSec: 0, failCount: base };
    const nextFail = base + 1;
    const sec = computeFailCooldownSec(cfg.battleCds, nextFail, threshold);
    const untilMs = sec > 0 ? now + sec * 1000 : 0;
    await upsertRow(exec, {
      playerId,
      cooldownId,
      failCount: nextFail,
      untilMs,
      dayKey: todayKey,
      updatedAt: now,
    });
    return { triggeredSec: sec, failCount: nextFail };
  }

  // SUCCESS_OP：仅用于附魔连续成功调息（内部语义为操作计数）。
  const item = cooldownCfg(cfg, cooldownId);
  const hook = item ? cfg.hooks[item.name] : undefined;
  const threshold = Math.max(0, Math.floor(hook?.successThreshold ?? 0));
  if (threshold <= 0) return { triggeredSec: 0, failCount: base };
  const nextCount = base + 1;
  if (nextCount >= threshold) {
    const sec = resolveCooldownTierSec(cfg.battleCds, hook?.cdTierIndex ?? 0);
    await upsertRow(exec, {
      playerId,
      cooldownId,
      failCount: 0,
      untilMs: now + sec * 1000,
      dayKey: todayKey,
      updatedAt: now,
    });
    return { triggeredSec: sec, failCount: 0 };
  }
  await upsertRow(exec, {
    playerId,
    cooldownId,
    failCount: nextCount,
    untilMs: 0,
    dayKey: todayKey,
    updatedAt: now,
  });
  return { triggeredSec: 0, failCount: nextCount };
}

export async function triggerExternalWave7Cooldown(
  exec: DbExecutor,
  playerId: string,
  cooldownId: Wave7CooldownId,
  seconds: number,
  now: number,
): Promise<void> {
  const old = await readRow(exec, playerId, cooldownId);
  const sec = Math.max(0, Math.floor(seconds));
  await upsertRow(exec, {
    playerId,
    cooldownId,
    failCount: old?.failCount ?? 0,
    untilMs: sec > 0 ? now + sec * 1000 : 0,
    dayKey: old?.dayKey ?? getUtc8BusinessDayKey(now),
    updatedAt: now,
  });
}

export async function clearWave7CooldownByGold(
  exec: DbExecutor,
  repos: Repositories,
  playerId: string,
  input: Wave7CooldownClearRequest,
  cfg: Wave7CooldownConfig,
  now: number,
): Promise<Wave7CooldownClearResponse> {
  const t = getWave7CooldownTables();
  const player = await repos.players.findByIdForUpdate(playerId);
  if (!player) throw appError('NOT_FOUND', '玩家不存在');

  const existingOrders = await exec
    .select()
    .from(t.wave7CooldownClearOrders)
    .where(
      and(
        eq(t.wave7CooldownClearOrders.playerId, playerId),
        eq(t.wave7CooldownClearOrders.requestId, input.requestId),
      ),
    );
  const existingOrder = existingOrders[0];
  if (existingOrder) {
    const parsed = JSON.parse(existingOrder.resultJson) as Wave7CooldownClearResponse;
    return { ...parsed, idempotent: true };
  }

  const row = await readRow(exec, playerId, input.cooldownId);
  const remainingSec = row && row.untilMs > now ? Math.ceil((row.untilMs - now) / 1000) : 0;

  if (remainingSec <= 0) {
    const result: Wave7CooldownClearResponse = {
      cleared: false,
      cooldownId: input.cooldownId,
      goldConsume: 0,
      inCd: false,
      remainingSec: 0,
      idempotent: false,
    };
    await exec.insert(t.wave7CooldownClearOrders).values({
      playerId,
      requestId: input.requestId,
      cooldownId: input.cooldownId,
      goldConsume: 0,
      resultJson: JSON.stringify(result),
      createdAt: now,
    });
    return result;
  }

  const goldConsume = goldConsumeOf(cfg, input.cooldownId);
  if (goldConsume <= 0) {
    throw appError('PREREQUISITE_NOT_MET', '该冷却无法通过元宝清除，请等待自然恢复', {
      reason: 'COOLDOWN_NOT_CLEARABLE',
      cooldownId: input.cooldownId,
    });
  }

  const cost = computeCooldownClearGold(remainingSec, goldConsume);
  const charge = await chargeGoldIdempotent(
    repos,
    playerId,
    cost,
    'cooldown_clear',
    String(input.cooldownId),
    `cd_clear:${playerId}:${input.requestId}`,
    now,
  );
  if (charge === 'duplicate') {
    return {
      cleared: false,
      cooldownId: input.cooldownId,
      goldConsume: 0,
      inCd: remainingSec > 0,
      remainingSec,
      idempotent: true,
    };
  }

  await exec
    .update(t.wave7PlayerCooldowns)
    .set({ untilMs: 0, updatedAt: now })
    .where(
      and(
        eq(t.wave7PlayerCooldowns.playerId, playerId),
        eq(t.wave7PlayerCooldowns.scope, 'ACCOUNT'),
        eq(t.wave7PlayerCooldowns.cooldownId, input.cooldownId),
        eq(t.wave7PlayerCooldowns.subKey, ''),
      ),
    );

  const result: Wave7CooldownClearResponse = {
    cleared: true,
    cooldownId: input.cooldownId,
    goldConsume: cost,
    inCd: false,
    remainingSec: 0,
    idempotent: false,
  };
  await exec.insert(t.wave7CooldownClearOrders).values({
    playerId,
    requestId: input.requestId,
    cooldownId: input.cooldownId,
    goldConsume: cost,
    resultJson: JSON.stringify(result),
    createdAt: now,
  });
  return result;
}
