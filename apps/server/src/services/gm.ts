/**
 * 怀旧 GM 调试台服务：仅在 ENABLE_GM=true 时可用，所有改动都作用于 JWT 所属玩家并落库。
 * 指令边界由共享 Zod 约束；资源封顶 2,000,000,000 防止后续溢出。
 */
import type { GmActionResponse, GmGrantRequest, GmSetLevelRequest } from '@js/shared';
import type { AppContext, AuthContext } from '../context.js';
import { createRepositories } from '../db/repositories.js';
import type { PlayerRow } from '../db/schema.js';
import { appError } from '../lib/errors.js';
import { getPlayerState, settlePlayerState } from './player-state.js';

const MAX_RESOURCE_VALUE = 2_000_000_000;

export function isGmEnabled(ctx: Pick<AppContext, 'gmEnabled'>): boolean {
  return ctx.gmEnabled === true;
}

function assertEnabled(ctx: Pick<AppContext, 'gmEnabled'>): void {
  if (!isGmEnabled(ctx)) throw appError('FORBIDDEN', 'GM 调试台未开启（需要 ENABLE_GM=true）');
}

async function settleBeforeWrite(ctx: AppContext, repos: ReturnType<typeof createRepositories>, playerId: string, now: number) {
  await settlePlayerState(repos, ctx.tables, playerId, now);
  const player = await repos.players.findById(playerId);
  if (!player) throw appError('NOT_FOUND', '玩家不存在');
  return player;
}

export async function grantResource(
  ctx: AppContext,
  auth: AuthContext,
  input: GmGrantRequest,
  now: number,
): Promise<GmActionResponse> {
  assertEnabled(ctx);
  let message = '';
  await ctx.db.withTransaction(async (tx) => {
    const repos = createRepositories(tx);
    const player = await settleBeforeWrite(ctx, repos, auth.playerId, now);
    const current = player[input.resource];
    if (!Number.isFinite(current) || current < 0) throw appError('CONFLICT', '当前资源状态异常，无法发放');
    const target = input.resource === 'stamina' ? Math.min(player.maxStamina, current + input.amount) : Math.min(MAX_RESOURCE_VALUE, current + input.amount);
    const patch: Partial<PlayerRow> = { [input.resource]: target, updatedAt: now };
    if (input.resource === 'stamina' && target > current) patch.lastStaminaAt = now;
    await repos.players.update(auth.playerId, patch);
    const labels: Record<GmGrantRequest['resource'], string> = {
      copper: '铜钱', gold: '元宝', spirit: '灵气', stamina: '体力', friendship: '友情点',
    };
    const gained = target - current;
    message = gained > 0 ? `已发放 ${labels[input.resource]} +${gained}` : `${labels[input.resource]} 已达上限`;
  });
  const playerState = await getPlayerState(ctx.db, ctx.tables, auth.playerId, now);
  return { playerState, message };
}

export async function setPlayerLevel(
  ctx: AppContext,
  auth: AuthContext,
  input: GmSetLevelRequest,
  now: number,
): Promise<GmActionResponse> {
  assertEnabled(ctx);
  await ctx.db.withTransaction(async (tx) => {
    const repos = createRepositories(tx);
    await settleBeforeWrite(ctx, repos, auth.playerId, now);
    await repos.players.update(auth.playerId, { level: input.level, exp: 0, updatedAt: now });
  });
  const playerState = await getPlayerState(ctx.db, ctx.tables, auth.playerId, now);
  return { playerState, message: `等级已设为 ${input.level}` };
}

export async function refillStamina(
  ctx: AppContext,
  auth: AuthContext,
  now: number,
): Promise<GmActionResponse> {
  assertEnabled(ctx);
  await ctx.db.withTransaction(async (tx) => {
    const repos = createRepositories(tx);
    const player = await settleBeforeWrite(ctx, repos, auth.playerId, now);
    await repos.players.update(auth.playerId, {
      stamina: player.maxStamina,
      lastStaminaAt: now,
      updatedAt: now,
    });
  });
  const playerState = await getPlayerState(ctx.db, ctx.tables, auth.playerId, now);
  return { playerState, message: '体力已补满' };
}
