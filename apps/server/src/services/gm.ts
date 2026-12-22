/**
 * 怀旧 GM 调试台服务：仅在 ENABLE_GM=true 时可用，所有改动都作用于 JWT 所属玩家并落库。
 * 指令边界由共享 Zod 约束；资源封顶 2,000,000,000 防止后续溢出。
 */
import {
  INITIAL_MAIN_HERO_DIVINE_SOUL,
  INITIAL_MAIN_HERO_PRACTICE,
  type GmActionResponse,
  type GmGrantRequest,
  type GmSetLevelRequest,
} from '@js/shared';
import type { AppContext, AuthContext } from '../context.js';
import { createRepositories } from '../db/repositories.js';
import type { PlayerRow } from '../db/schema.js';
import { appError } from '../lib/errors.js';
import { grantMainHeroStarterPool } from './main-hero.js';
import { getPlayerState, settlePlayerState } from './player-state.js';

const MAX_RESOURCE_VALUE = 2_000_000_000;

export function isGmEnabled(ctx: Pick<AppContext, 'gmEnabled'>): boolean {
  return ctx.gmEnabled === true;
}

function assertEnabled(ctx: Pick<AppContext, 'gmEnabled'>): void {
  if (!isGmEnabled(ctx)) throw appError('FORBIDDEN', 'GM 调试台未开启（需要 ENABLE_GM=true）');
}

function resolveGmAllowedUsernames(ctx: Pick<AppContext, 'gmAllowedUsernames'>): Set<string> {
  const values =
    ctx.gmAllowedUsernames ??
    (process.env.GM_ALLOWED_USERNAMES?.trim() ? process.env.GM_ALLOWED_USERNAMES.split(',') : []);
  const names = values.map((s) => s.trim().toLowerCase()).filter(Boolean);
  if (names.length > 0) return new Set(names);
  // 未显式配置白名单时，只认已实际启用的内置 GM 账号（启动时由 ensureGmPlayer 创建）。
  // 不能回退为“任意登录用户”，也不能让公开注册抢先占用默认 GM 用户名后获得权限。
  if (process.env.GM_PASSWORD?.length) {
    return new Set([(process.env.GM_USERNAME?.trim() || 'gm_admin').toLowerCase()]);
  }
  return new Set();
}

async function assertGmAuthorized(ctx: AppContext, auth: AuthContext): Promise<void> {
  assertEnabled(ctx);
  const allowed = resolveGmAllowedUsernames(ctx);
  if (allowed.size === 0) throw appError('FORBIDDEN', '当前账号无 GM 调试权限');
  const user = await createRepositories(ctx.db.db).users.findById(auth.userId);
  if (!user || user.isGuest || !allowed.has(user.username.toLowerCase())) {
    throw appError('FORBIDDEN', '当前账号无 GM 调试权限');
  }
}

async function settleBeforeWrite(ctx: AppContext, repos: ReturnType<typeof createRepositories>, playerId: string, now: number) {
  await settlePlayerState(repos, ctx.tables, playerId, now);
  const player = await repos.players.findByIdForUpdate(playerId);
  if (!player) throw appError('NOT_FOUND', '玩家不存在');
  return player;
}

export async function grantResource(
  ctx: AppContext,
  auth: AuthContext,
  input: GmGrantRequest,
  now: number,
): Promise<GmActionResponse> {
  await assertGmAuthorized(ctx, auth);
  let message = '';
  await ctx.db.withTransaction(async (tx) => {
    const repos = createRepositories(tx);
    const player = await settleBeforeWrite(ctx, repos, auth.playerId, now);
    if (input.resource === 'practice' || input.resource === 'divineSoul') {
      const existing = await repos.mainHero.getCurrencies(auth.playerId);
      const curPractice = existing?.practice ?? INITIAL_MAIN_HERO_PRACTICE;
      const curDivineSoul = existing?.divineSoul ?? INITIAL_MAIN_HERO_DIVINE_SOUL;
      const current = input.resource === 'practice' ? curPractice : curDivineSoul;
      if (!Number.isFinite(current) || current < 0) throw appError('CONFLICT', '当前资源状态异常，无法发放');
      const target = Math.min(MAX_RESOURCE_VALUE, current + input.amount);
      const nextPractice = input.resource === 'practice' ? target : curPractice;
      const nextDivineSoul = input.resource === 'divineSoul' ? target : curDivineSoul;
      await repos.mainHero.upsertCurrencies(auth.playerId, nextPractice, nextDivineSoul, now);
      const label = input.resource === 'practice' ? '修为' : '神魂';
      const gained = target - current;
      message = gained > 0 ? `已发放 ${label} +${gained}` : `${label} 已达上限`;
      return;
    }
    const current = player[input.resource];
    if (!Number.isFinite(current) || current < 0) throw appError('CONFLICT', '当前资源状态异常，无法发放');
    const target = input.resource === 'stamina' ? Math.min(player.maxStamina, current + input.amount) : Math.min(MAX_RESOURCE_VALUE, current + input.amount);
    const patch: Partial<PlayerRow> = { [input.resource]: target, updatedAt: now };
    if (input.resource === 'stamina' && target > current) patch.lastStaminaAt = now;
    await repos.players.update(auth.playerId, patch);
    const labels: Record<'copper' | 'gold' | 'spirit' | 'stamina' | 'friendship', string> = {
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
  await assertGmAuthorized(ctx, auth);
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
  await assertGmAuthorized(ctx, auth);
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

/** GM 调试：向当前账号发放原版 create_armys 六初始流派与 18 个初始战技，便于验证切换与跨流派复用。 */
export async function unlockMainHeroStarters(
  ctx: AppContext,
  auth: AuthContext,
  now: number,
): Promise<GmActionResponse> {
  await assertGmAuthorized(ctx, auth);
  let message = '';
  await ctx.db.withTransaction(async (tx) => {
    const repos = createRepositories(tx);
    await settleBeforeWrite(ctx, repos, auth.playerId, now);
    const { addedFormIds, addedSkillIds } = await grantMainHeroStarterPool(repos, auth.playerId, now);
    message =
      addedFormIds.length === 0 && addedSkillIds.length === 0
        ? '可用初始流派与已接入战斗规则的初始战技已全部拥有'
        : `已发放 ${addedFormIds.length} 个初始流派、${addedSkillIds.length} 个可用初始战技`;
  });
  const playerState = await getPlayerState(ctx.db, ctx.tables, auth.playerId, now);
  return { playerState, message };
}
