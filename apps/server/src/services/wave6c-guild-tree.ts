/**
 * Wave 6C · T6C-6 同盟许愿树权威服务。
 *
 * 配置来自 <tablesDir>/wave6c-guild-tree.json（Wave6cGuildTreePackSchema 校验）。
 * 规则：
 * - 同玩家同一棵树每日仅首次浇水计次并发奖（重复浇水只提示，不扣费不发奖）；
 * - 邀请同帮派成员唯一（同一被邀人当日只保留一条待处理邀请），加入校验待处理邀请并登记参与者；
 * - 召唤校验等级/参与人数门槛与冷却，成功后生成/刷新公会 BOSS 并写入 guild_boss_state；
 * - 全程在调用方事务内执行，状态与参与者行使用条件更新与唯一键保证并发安全。
 */
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { sql, type SQL } from 'drizzle-orm';
import {
  Wave6cGuildTreePackSchema,
  type PlayerStateResponse,
  type Reward,
  type Wave6cGuildTreeBossView,
  type Wave6cGuildTreeInviteResponse,
  type Wave6cGuildTreeJoinResponse,
  type Wave6cGuildTreeNoticeResponse,
  type Wave6cGuildTreePack,
  type Wave6cGuildTreeStateResponse,
  type Wave6cGuildTreeSummonResponse,
  type Wave6cGuildTreeWaterResponse,
} from '@js/shared';
import type { AppContext } from '../context.js';
import type { DbExecutor } from '../db/client.js';
import { createRepositories } from '../db/repositories.js';
import { appError } from '../lib/errors.js';
import { applyRewards } from './rewards.js';
import { chargeRewards, settle, utcDay } from './phase5.js';
import { recordQuestEvent } from './quests.js';

const TREE_PACK_FILENAME = 'wave6c-guild-tree.json';
const packCache = new Map<string, Promise<Wave6cGuildTreePack>>();

interface RawResultLike {
  rows: Record<string, unknown>[];
}

interface RawExecutor {
  execute?(query: SQL): Promise<RawResultLike>;
  run?(query: SQL): Promise<RawResultLike>;
}

type Row = Record<string, unknown>;

function buildParameterizedSql(text: string, params: readonly unknown[]): SQL {
  const chunks = text.split('?');
  let query: SQL = sql.raw(chunks[0] ?? '');
  for (let index = 0; index < params.length; index += 1) {
    const value = params[index] === undefined ? null : params[index];
    query = sql`${query}${value}${sql.raw(chunks[index + 1] ?? '')}`;
  }
  return query;
}

async function dbQuery<T extends Row = Row>(
  exec: DbExecutor,
  text: string,
  params: readonly unknown[] = [],
): Promise<T[]> {
  const rawExec = exec as unknown as RawExecutor;
  const query = buildParameterizedSql(text, params);
  const result =
    typeof rawExec.execute === 'function' ? await rawExec.execute(query) : await rawExec.run!(query);
  return result.rows as T[];
}

function num(row: Row | null | undefined, key: string, fallback = 0): number {
  const value = row?.[key];
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string' && value.trim() !== '') {
    const parsed = Number(value);
    if (Number.isFinite(parsed)) return parsed;
  }
  return fallback;
}

function str(row: Row | null | undefined, key: string, fallback = ''): string {
  const value = row?.[key];
  return typeof value === 'string' ? value : typeof value === 'number' ? String(value) : fallback;
}

function parsePayload(text: unknown): Record<string, unknown> {
  if (typeof text !== 'string' || text.trim() === '') return {};
  try {
    const parsed: unknown = JSON.parse(text);
    return parsed !== null && typeof parsed === 'object' && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : {};
  } catch {
    return {};
  }
}

/* -------------------------------------------------------------------------- */
/* 配置加载                                                                    */
/* -------------------------------------------------------------------------- */

export async function loadWave6cGuildTreePack(tablesDir: string): Promise<Wave6cGuildTreePack> {
  const cacheKey = path.resolve(tablesDir);
  let cached = packCache.get(cacheKey);
  if (!cached) {
    cached = (async () => {
      let raw: string;
      try {
        raw = await readFile(path.join(cacheKey, TREE_PACK_FILENAME), 'utf8');
      } catch (error) {
        const reason = error instanceof Error ? error.message : String(error);
        throw appError('INTERNAL_ERROR', `许愿树配置读取失败: ${reason}`);
      }
      try {
        return Wave6cGuildTreePackSchema.parse(JSON.parse(raw) as unknown);
      } catch (error) {
        const reason = error instanceof Error ? error.message : String(error);
        throw appError('INTERNAL_ERROR', `许愿树配置非法: ${reason}`);
      }
    })();
    packCache.set(cacheKey, cached);
    void cached.catch(() => {
      packCache.delete(cacheKey);
    });
  }
  return cached;
}

/* -------------------------------------------------------------------------- */
/* 基础查询                                                                     */
/* -------------------------------------------------------------------------- */

interface GuildRow {
  id: string;
  name: string;
  leaderPlayerId: string;
}

interface MemberRow {
  guildId: string;
  role: string;
  contribution: number;
}

interface TreeStateRow {
  level: number;
  growth: number;
  waterCount: number;
  summonReadyAt: number;
  dateKey: string;
}

interface InviteRecord {
  id: string;
  inviterId: string;
  payload: Record<string, unknown>;
}

interface TreeParticipantRow {
  playerId: string;
  playerName: string;
  waterTimes: number;
  summonTimes: number;
  updatedAt: number;
}

/** 按配置的 UTC 重置小时切分日期键。 */
export function treeDateKey(nowMs: number, resetUtcHour: number): string {
  return utcDay(nowMs - resetUtcHour * 3600_000);
}

async function loadMembership(tx: DbExecutor, playerId: string): Promise<MemberRow | null> {
  const rows = await dbQuery(
    tx,
    'SELECT guild_id, role, contribution FROM p9_wp13_guild_members WHERE player_id = ?',
    [playerId],
  );
  const row = rows[0];
  if (!row) return null;
  return {
    guildId: str(row, 'guild_id'),
    role: str(row, 'role'),
    contribution: num(row, 'contribution'),
  };
}

async function requireMembership(tx: DbExecutor, playerId: string): Promise<MemberRow> {
  const member = await loadMembership(tx, playerId);
  if (!member) throw appError('PREREQUISITE_NOT_MET', '尚未加入同盟，无法参与许愿树');
  return member;
}

async function requireGuild(tx: DbExecutor, guildId: string): Promise<GuildRow> {
  const rows = await dbQuery(
    tx,
    'SELECT id, name, leader_player_id FROM p9_wp13_guilds WHERE id = ?',
    [guildId],
  );
  const row = rows[0];
  if (!row) throw appError('NOT_FOUND', '同盟不存在');
  return { id: str(row, 'id'), name: str(row, 'name'), leaderPlayerId: str(row, 'leader_player_id') };
}

function lockSuffix(ctx: AppContext): string {
  return ctx.db.dialect === 'postgres' ? ' FOR UPDATE' : '';
}

async function readTreeState(
  tx: DbExecutor,
  guildId: string,
  ctx: AppContext,
  forUpdate = true,
): Promise<TreeStateRow | null> {
  const rows = await dbQuery(
    tx,
    `SELECT level, growth, water_count, summon_ready_at, date_key FROM guild_tree_state WHERE guild_id = ?${
      forUpdate ? lockSuffix(ctx) : ''
    }`,
    [guildId],
  );
  const row = rows[0];
  if (!row) return null;
  return {
    level: num(row, 'level', 1),
    growth: num(row, 'growth'),
    waterCount: num(row, 'water_count'),
    summonReadyAt: num(row, 'summon_ready_at'),
    dateKey: str(row, 'date_key'),
  };
}

/**
 * 保证 guild_tree_state 存在并处理跨日恢复；同时保证今日至少有一位参与者（同盟盟主自动加入）。
 * 必须在事务内调用（PG 下对状态行加 FOR UPDATE 锁，串行化同公会并发）。
 */
async function ensureTreeState(
  tx: DbExecutor,
  ctx: AppContext,
  pack: Wave6cGuildTreePack,
  guild: GuildRow,
  now: number,
  forUpdate = true,
): Promise<{ state: TreeStateRow; dateKey: string }> {
  const dateKey = treeDateKey(now, pack.recovery.dailyResetUtcHour);
  let state = await readTreeState(tx, guild.id, ctx, forUpdate);
  if (!state) {
    await dbQuery(
      tx,
      `INSERT INTO guild_tree_state (guild_id, level, growth, water_count, summon_ready_at, date_key, updated_at)
       VALUES (?, ?, 0, 0, 0, ?, ?) ON CONFLICT (guild_id) DO NOTHING`,
      [guild.id, pack.levels[0]!.level, dateKey, now],
    );
    state = await readTreeState(tx, guild.id, ctx, forUpdate);
  }
  if (!state) throw appError('INTERNAL_ERROR', '许愿树状态初始化失败');

  if (state.dateKey !== dateKey) {
    if (pack.recovery.resetGrowth) {
      await dbQuery(
        tx,
        `UPDATE guild_tree_state
         SET level = ?, growth = 0, water_count = 0, summon_ready_at = 0, date_key = ?, updated_at = ?
         WHERE guild_id = ? AND date_key = ?`,
        [pack.levels[0]!.level, dateKey, now, guild.id, state.dateKey],
      );
    } else {
      await dbQuery(
        tx,
        `UPDATE guild_tree_state
         SET water_count = 0, date_key = ?, updated_at = ?
         WHERE guild_id = ? AND date_key = ?`,
        [dateKey, now, guild.id, state.dateKey],
      );
    }
    await dbQuery(tx, 'DELETE FROM guild_tree_participants WHERE guild_id = ? AND date_key <> ?', [
      guild.id,
      dateKey,
    ]);
    state = await readTreeState(tx, guild.id, ctx);
    if (!state) throw appError('INTERNAL_ERROR', '许愿树状态恢复失败');
  }

  const countRows = await dbQuery(
    tx,
    'SELECT COUNT(*) AS n FROM guild_tree_participants WHERE guild_id = ? AND date_key = ?',
    [guild.id, dateKey],
  );
  if (num(countRows[0], 'n') === 0) {
    await dbQuery(
      tx,
      `INSERT INTO guild_tree_participants (guild_id, player_id, date_key, water_times, summon_times, updated_at)
       VALUES (?, ?, ?, 0, 0, ?) ON CONFLICT (guild_id, player_id, date_key) DO NOTHING`,
      [guild.id, guild.leaderPlayerId, dateKey, now],
    );
  }
  return { state, dateKey };
}

async function readParticipants(
  tx: DbExecutor,
  guildId: string,
  dateKey: string,
): Promise<TreeParticipantRow[]> {
  const rows = await dbQuery(
    tx,
    `SELECT p.player_id, COALESCE(pl.name, '') AS player_name, p.water_times, p.summon_times, p.updated_at
     FROM guild_tree_participants p
     LEFT JOIN players pl ON pl.id = p.player_id
     WHERE p.guild_id = ? AND p.date_key = ?
     ORDER BY p.updated_at ASC, p.player_id ASC`,
    [guildId, dateKey],
  );
  return rows.map((row) => ({
    playerId: str(row, 'player_id'),
    playerName: str(row, 'player_name'),
    waterTimes: num(row, 'water_times'),
    summonTimes: num(row, 'summon_times'),
    updatedAt: num(row, 'updated_at'),
  }));
}

async function findPendingInvites(
  tx: DbExecutor,
  guildId: string,
  dateKey: string,
): Promise<InviteRecord[]> {
  const rows = await dbQuery(
    tx,
    "SELECT id, payload_json FROM guild_notices WHERE guild_id = ? AND kind = 'tree_invite' ORDER BY created_at DESC LIMIT 200",
    [guildId],
  );
  const result: InviteRecord[] = [];
  for (const row of rows) {
    const payload = parsePayload(row['payload_json']);
    if (payload['status'] !== 'PENDING' || payload['dateKey'] !== dateKey) continue;
    if (typeof payload['inviteeId'] !== 'string') continue;
    result.push({
      id: str(row, 'id'),
      inviterId: typeof payload['inviterId'] === 'string' ? payload['inviterId'] : '',
      payload,
    });
  }
  return result;
}

async function insertNotice(
  tx: DbExecutor,
  input: { guildId: string; kind: string; playerId: string; payload: Record<string, unknown>; now: number },
): Promise<string> {
  const id = randomUUID();
  await dbQuery(
    tx,
    `INSERT INTO guild_notices (id, guild_id, kind, player_id, payload_json, created_at)
     VALUES (?, ?, ?, ?, ?, ?)`,
    [id, input.guildId, input.kind, input.playerId, JSON.stringify(input.payload), input.now],
  );
  return id;
}

function toBossView(
  row: { campaignId: number; bossId: number; hp: number; maxHp: number; validUntil: number },
  rewards: Reward[],
  now: number,
): Wave6cGuildTreeBossView {
  return {
    campaignId: row.campaignId,
    bossId: row.bossId,
    hp: Math.max(0, row.hp),
    maxHp: Math.max(1, row.maxHp),
    validUntil: Math.max(0, row.validUntil),
    active: row.hp > 0 && row.validUntil > now,
    rewards,
  };
}

async function readBossView(
  tx: DbExecutor,
  pack: Wave6cGuildTreePack,
  guildId: string,
  now: number,
): Promise<Wave6cGuildTreeBossView | null> {
  const rows = await dbQuery(
    tx,
    `SELECT campaign_id, boss_id, hp, max_hp, valid_until FROM guild_boss_state
     WHERE guild_id = ? AND campaign_id = ?`,
    [guildId, pack.boss.campaignId],
  );
  const row = rows[0];
  if (!row) return null;
  return toBossView(
    {
      campaignId: num(row, 'campaign_id'),
      bossId: num(row, 'boss_id'),
      hp: num(row, 'hp'),
      maxHp: num(row, 'max_hp'),
      validUntil: num(row, 'valid_until'),
    },
    pack.boss.rewards,
    now,
  );
}

async function buildTreeState(
  tx: DbExecutor,
  pack: Wave6cGuildTreePack,
  input: {
    guild: GuildRow;
    state: TreeStateRow;
    dateKey: string;
    viewerPlayerId: string;
    now: number;
  },
): Promise<Wave6cGuildTreeStateResponse> {
  const { guild, state, dateKey, viewerPlayerId, now } = input;
  const participants = await readParticipants(tx, guild.id, dateKey);
  const mine = participants.find((p) => p.playerId === viewerPlayerId) ?? null;
  const hasJoined = mine !== null;
  const invites = await findPendingInvites(tx, guild.id, dateKey);
  const myInvitePending = !hasJoined && invites.some((inv) => inv.payload['inviteeId'] === viewerPlayerId);

  const maxLevel = pack.levels[pack.levels.length - 1]!.level;
  const nextLevel = pack.levels.find((entry) => entry.level === state.level + 1);
  const growthToNext = nextLevel ? Math.max(0, nextLevel.requiredGrowth - state.growth) : null;
  const cooldownRemainingMs = Math.max(0, state.summonReadyAt - now);

  let blockedReason: Wave6cGuildTreeStateResponse['summon']['blockedReason'] = null;
  if (!hasJoined) {
    blockedReason = 'NOT_PARTICIPANT';
  } else if (state.level < pack.summon.minLevel) {
    blockedReason = 'LEVEL_TOO_LOW';
  } else if (participants.length < pack.summon.minParticipants) {
    blockedReason = 'NOT_ENOUGH_PARTICIPANTS';
  } else if (cooldownRemainingMs > 0) {
    blockedReason = 'COOLDOWN';
  }

  return {
    guildId: guild.id,
    guildName: guild.name,
    dateKey,
    level: state.level,
    maxLevel,
    growth: state.growth,
    growthToNext,
    participantLimit: pack.invite.maxParticipants,
    participants,
    hasJoined,
    myInvitePending,
    water: {
      dailyLimitPerPlayer: pack.water.dailyLimitPerPlayer,
      cost: pack.water.cost,
      growth: pack.water.growth,
      reward: pack.water.reward,
      wateredToday: mine !== null && mine.waterTimes >= pack.water.dailyLimitPerPlayer,
    },
    inviteReward: pack.invite.reward,
    joinReward: pack.join.reward,
    summon: {
      cost: pack.summon.cost,
      cooldownMs: pack.summon.cooldownMs,
      minLevel: pack.summon.minLevel,
      minParticipants: pack.summon.minParticipants,
      cooldownRemainingMs,
      blockedReason,
      canSummon: blockedReason === null,
    },
    boss: await readBossView(tx, pack, guild.id, now),
  };
}

/* -------------------------------------------------------------------------- */
/* 对外操作                                                                     */
/* -------------------------------------------------------------------------- */

/** GET /guild/tree/state（稳态不加排他行锁，仅缺失/跨日时懒初始化） */
export async function getWave6cGuildTreeState(
  ctx: AppContext,
  pack: Wave6cGuildTreePack,
  playerId: string,
  now: number,
): Promise<Wave6cGuildTreeStateResponse> {
  return ctx.db.withTransaction(async (tx) => {
    const member = await requireMembership(tx, playerId);
    const guild = await requireGuild(tx, member.guildId);
    const { state, dateKey } = await ensureTreeState(tx, ctx, pack, guild, now, false);
    return buildTreeState(tx, pack, { guild, state, dateKey, viewerPlayerId: playerId, now });
  });
}

/** POST /guild/tree/water：同玩家每日仅首次浇水计次并发奖；满级拒绝。 */
export async function waterWave6cGuildTree(
  ctx: AppContext,
  pack: Wave6cGuildTreePack,
  playerId: string,
  now: number,
): Promise<Wave6cGuildTreeWaterResponse> {
  return ctx.db.withTransaction(async (tx) => {
    const member = await requireMembership(tx, playerId);
    const guild = await requireGuild(tx, member.guildId);
    const { state, dateKey } = await ensureTreeState(tx, ctx, pack, guild, now);

    const maxLevel = pack.levels[pack.levels.length - 1]!.level;
    if (state.level >= maxLevel) {
      throw appError('PREREQUISITE_NOT_MET', '许愿树已达满级，无法继续浇水');
    }

    const participantRows = await dbQuery(
      tx,
      `SELECT water_times FROM guild_tree_participants
       WHERE guild_id = ? AND player_id = ? AND date_key = ?${lockSuffix(ctx)}`,
      [guild.id, playerId, dateKey],
    );
    const participant = participantRows[0];
    if (!participant) {
      throw appError('PREREQUISITE_NOT_MET', '尚未加入许愿树，请先接受邀请后再浇水');
    }

    const waterTimes = num(participant, 'water_times');
    if (waterTimes >= pack.water.dailyLimitPerPlayer) {
      const treeState = await buildTreeState(tx, pack, {
        guild,
        state,
        dateKey,
        viewerPlayerId: playerId,
        now,
      });
      return {
        state: treeState,
        rewarded: false,
        duplicate: true,
        growthGained: 0,
        levelUp: false,
        rewards: [],
        message: '今日已为许愿树浇过水，明日再来',
        playerState: null,
      };
    }

    const repos = createRepositories(tx);
    await chargeRewards(repos, playerId, pack.water.cost, now);

    const growthBefore = state.growth;
    const growthAfter = growthBefore + pack.water.growth;
    let newLevel = state.level;
    for (const entry of pack.levels) {
      if (growthAfter >= entry.requiredGrowth && entry.level > newLevel) newLevel = entry.level;
    }
    const levelUp = newLevel > state.level;

    await dbQuery(
      tx,
      `UPDATE guild_tree_state SET growth = ?, level = ?, water_count = water_count + 1, updated_at = ?
       WHERE guild_id = ? AND date_key = ?`,
      [growthAfter, newLevel, now, guild.id, dateKey],
    );
    await dbQuery(
      tx,
      `UPDATE guild_tree_participants SET water_times = water_times + 1, updated_at = ?
       WHERE guild_id = ? AND player_id = ? AND date_key = ?`,
      [now, guild.id, playerId, dateKey],
    );

    const applied = await applyRewards(repos, ctx.tables, playerId, pack.water.reward, now);
    // ref: 原版 activitys.json id=19 浇灌仙树（军团仙树首次浇水成功计 1 次）
    await recordQuestEvent(repos, ctx.tables, playerId, { activityId: 19, now });
    await insertNotice(tx, {
      guildId: guild.id,
      kind: 'tree_water',
      playerId,
      payload: {
        playerId,
        growthGained: pack.water.growth,
        growth: growthAfter,
        level: newLevel,
        levelUp,
        dateKey,
      },
      now,
    });

    const playerState = await settle(repos, ctx.tables, playerId, now);
    const nextState: TreeStateRow = {
      ...state,
      level: newLevel,
      growth: growthAfter,
      waterCount: state.waterCount + 1,
    };
    const treeState = await buildTreeState(tx, pack, {
      guild,
      state: nextState,
      dateKey,
      viewerPlayerId: playerId,
      now,
    });
    return {
      state: treeState,
      rewarded: true,
      duplicate: false,
      growthGained: pack.water.growth,
      levelUp,
      rewards: applied,
      message: levelUp
        ? `浇水成功，许愿树升至 ${newLevel} 级`
        : `浇水成功，成长值 +${pack.water.growth}`,
      playerState,
    };
  });
}

/** POST /guild/tree/invite：邀请同帮派成员（同一被邀人唯一待处理）。 */
export async function inviteWave6cGuildTree(
  ctx: AppContext,
  pack: Wave6cGuildTreePack,
  playerId: string,
  inviteeId: string,
  now: number,
): Promise<Wave6cGuildTreeInviteResponse> {
  return ctx.db.withTransaction(async (tx) => {
    const member = await requireMembership(tx, playerId);
    const guild = await requireGuild(tx, member.guildId);
    const { state, dateKey } = await ensureTreeState(tx, ctx, pack, guild, now);

    if (inviteeId === playerId) {
      throw appError('VALIDATION_ERROR', '不能邀请自己');
    }
    const inviteeRows = await dbQuery(
      tx,
      'SELECT guild_id FROM p9_wp13_guild_members WHERE player_id = ?',
      [inviteeId],
    );
    const invitee = inviteeRows[0];
    if (!invitee || str(invitee, 'guild_id') !== guild.id) {
      throw appError('VALIDATION_ERROR', '只能邀请同一同盟的成员');
    }

    const participants = await readParticipants(tx, guild.id, dateKey);
    if (participants.some((p) => p.playerId === inviteeId)) {
      throw appError('CONFLICT', '对方今日已加入许愿树');
    }
    const pending = await findPendingInvites(tx, guild.id, dateKey);
    if (pending.some((inv) => inv.payload['inviteeId'] === inviteeId)) {
      throw appError('CONFLICT', '已向对方发出待处理的邀请');
    }
    const seatsUsed = participants.length + pending.length;
    if (seatsUsed >= pack.invite.maxParticipants) {
      throw appError('CONFLICT', '许愿树参与人数已满');
    }

    await insertNotice(tx, {
      guildId: guild.id,
      kind: 'tree_invite',
      playerId,
      payload: { inviteeId, inviterId: playerId, dateKey, status: 'PENDING' },
      now,
    });

    const repos = createRepositories(tx);
    const rewards = await applyRewards(repos, ctx.tables, playerId, pack.invite.reward, now);
    const playerState: PlayerStateResponse = await settle(repos, ctx.tables, playerId, now);
    const treeState = await buildTreeState(tx, pack, {
      guild,
      state,
      dateKey,
      viewerPlayerId: playerId,
      now,
    });
    return { state: treeState, inviteeId, rewards, playerState };
  });
}

/** POST /guild/tree/join：被邀请人接受待处理邀请并加入许愿树。 */
export async function joinWave6cGuildTree(
  ctx: AppContext,
  pack: Wave6cGuildTreePack,
  playerId: string,
  now: number,
): Promise<Wave6cGuildTreeJoinResponse> {
  return ctx.db.withTransaction(async (tx) => {
    const member = await requireMembership(tx, playerId);
    const guild = await requireGuild(tx, member.guildId);
    const { state, dateKey } = await ensureTreeState(tx, ctx, pack, guild, now);

    const pending = await findPendingInvites(tx, guild.id, dateKey);
    const invite = pending.find((inv) => inv.payload['inviteeId'] === playerId);
    if (!invite) {
      throw appError('PREREQUISITE_NOT_MET', '没有待处理的许愿树邀请');
    }

    const existingRows = await dbQuery(
      tx,
      'SELECT 1 AS x FROM guild_tree_participants WHERE guild_id = ? AND player_id = ? AND date_key = ?',
      [guild.id, playerId, dateKey],
    );
    if (existingRows.length > 0) {
      throw appError('CONFLICT', '今日已加入许愿树');
    }
    const participants = await readParticipants(tx, guild.id, dateKey);
    if (participants.length >= pack.invite.maxParticipants) {
      throw appError('CONFLICT', '许愿树参与人数已满');
    }

    await dbQuery(
      tx,
      `INSERT INTO guild_tree_participants (guild_id, player_id, date_key, water_times, summon_times, updated_at)
       VALUES (?, ?, ?, 0, 0, ?)`,
      [guild.id, playerId, dateKey, now],
    );
    await dbQuery(tx, 'UPDATE guild_notices SET payload_json = ? WHERE id = ?', [
      JSON.stringify({ ...invite.payload, status: 'ACCEPTED', acceptedAt: now }),
      invite.id,
    ]);
    await insertNotice(tx, {
      guildId: guild.id,
      kind: 'tree_join',
      playerId,
      payload: { playerId, inviterId: invite.inviterId, dateKey },
      now,
    });

    const repos = createRepositories(tx);
    const rewards = await applyRewards(repos, ctx.tables, playerId, pack.join.reward, now);
    const playerState: PlayerStateResponse = await settle(repos, ctx.tables, playerId, now);
    const treeState = await buildTreeState(tx, pack, {
      guild,
      state,
      dateKey,
      viewerPlayerId: playerId,
      now,
    });
    return { state: treeState, rewards, playerState };
  });
}

/** POST /guild/tree/summon：校验等级/人数门槛与冷却，消耗并生成公会 BOSS。 */
export async function summonWave6cGuildTree(
  ctx: AppContext,
  pack: Wave6cGuildTreePack,
  playerId: string,
  now: number,
): Promise<Wave6cGuildTreeSummonResponse> {
  return ctx.db.withTransaction(async (tx) => {
    const member = await requireMembership(tx, playerId);
    const guild = await requireGuild(tx, member.guildId);
    const { state, dateKey } = await ensureTreeState(tx, ctx, pack, guild, now);

    const participantRows = await dbQuery(
      tx,
      `SELECT water_times FROM guild_tree_participants
       WHERE guild_id = ? AND player_id = ? AND date_key = ?${lockSuffix(ctx)}`,
      [guild.id, playerId, dateKey],
    );
    if (participantRows.length === 0) {
      throw appError('PREREQUISITE_NOT_MET', '尚未加入许愿树，无法召唤');
    }
    if (state.level < pack.summon.minLevel) {
      throw appError('PREREQUISITE_NOT_MET', `许愿树达到 ${pack.summon.minLevel} 级后才能召唤`);
    }
    const participants = await readParticipants(tx, guild.id, dateKey);
    if (participants.length < pack.summon.minParticipants) {
      throw appError(
        'PREREQUISITE_NOT_MET',
        `至少需要 ${pack.summon.minParticipants} 位参与者才能召唤`,
      );
    }
    if (state.summonReadyAt > now) {
      throw appError('CONFLICT', '许愿树召唤冷却中，请稍后再试', {
        readyAt: state.summonReadyAt,
      });
    }

    const repos = createRepositories(tx);
    await chargeRewards(repos, playerId, pack.summon.cost, now);
    // 全团收益：向同盟全体成员发放召唤奖励（召唤者结果随响应返回）
    const guildMemberRows = await dbQuery(
      tx,
      'SELECT player_id FROM p9_wp13_guild_members WHERE guild_id = ? ORDER BY player_id ASC',
      [guild.id],
    );
    let rewards: Reward[] = [];
    const recipientIds = guildMemberRows.map((row) => str(row, 'player_id')).filter((id) => id.length > 0);
    if (!recipientIds.includes(playerId)) recipientIds.push(playerId);
    for (const recipientId of recipientIds) {
      const granted = await applyRewards(repos, ctx.tables, recipientId, pack.summon.reward, now);
      if (recipientId === playerId) rewards = granted;
    }

    const validUntil = now + pack.boss.durationMs;
    const cooldownUntil = now + pack.summon.cooldownMs;
    await dbQuery(
      tx,
      `INSERT INTO guild_boss_state (guild_id, campaign_id, boss_id, hp, max_hp, valid_until, last_refresh_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT (guild_id, campaign_id) DO UPDATE SET
         boss_id = excluded.boss_id,
         hp = excluded.hp,
         max_hp = excluded.max_hp,
         valid_until = excluded.valid_until,
         last_refresh_at = excluded.last_refresh_at,
         updated_at = excluded.updated_at`,
      [
        guild.id,
        pack.boss.campaignId,
        pack.boss.bossId,
        pack.boss.hp,
        pack.boss.hp,
        validUntil,
        now,
        now,
      ],
    );
    // 重新召唤树灵 Boss 时同步清理该命名空间旧伤害/领奖/战报记录
    await dbQuery(tx, 'DELETE FROM guild_boss_damage WHERE guild_id = ? AND campaign_id = ?', [
      guild.id,
      pack.boss.campaignId,
    ]);
    await dbQuery(tx, 'DELETE FROM guild_boss_claims WHERE guild_id = ? AND campaign_id = ?', [
      guild.id,
      pack.boss.campaignId,
    ]);
    await dbQuery(tx, 'DELETE FROM guild_boss_records WHERE guild_id = ? AND campaign_id = ?', [
      guild.id,
      pack.boss.campaignId,
    ]);
    await dbQuery(
      tx,
      'UPDATE guild_tree_state SET summon_ready_at = ?, updated_at = ? WHERE guild_id = ?',
      [cooldownUntil, now, guild.id],
    );
    await dbQuery(
      tx,
      `UPDATE guild_tree_participants SET summon_times = summon_times + 1, updated_at = ?
       WHERE guild_id = ? AND player_id = ? AND date_key = ?`,
      [now, guild.id, playerId, dateKey],
    );
    await insertNotice(tx, {
      guildId: guild.id,
      kind: 'tree_summon',
      playerId,
      payload: {
        playerId,
        campaignId: pack.boss.campaignId,
        bossId: pack.boss.bossId,
        hp: pack.boss.hp,
        validUntil,
        dateKey,
      },
      now,
    });

    const playerState = await settle(repos, ctx.tables, playerId, now);
    const nextState: TreeStateRow = { ...state, summonReadyAt: cooldownUntil };
    const treeState = await buildTreeState(tx, pack, {
      guild,
      state: nextState,
      dateKey,
      viewerPlayerId: playerId,
      now,
    });
    const boss = toBossView(
      {
        campaignId: pack.boss.campaignId,
        bossId: pack.boss.bossId,
        hp: pack.boss.hp,
        maxHp: pack.boss.hp,
        validUntil,
      },
      pack.boss.rewards,
      now,
    );
    return { state: treeState, rewards, boss, playerState };
  });
}

/** POST /guild/tree/notice：向同盟公告板发布许愿树留言。 */
export async function postWave6cGuildTreeNotice(
  ctx: AppContext,
  pack: Wave6cGuildTreePack,
  playerId: string,
  message: string,
  now: number,
): Promise<Wave6cGuildTreeNoticeResponse> {
  return ctx.db.withTransaction(async (tx) => {
    const member = await requireMembership(tx, playerId);
    const guild = await requireGuild(tx, member.guildId);
    const { state, dateKey } = await ensureTreeState(tx, ctx, pack, guild, now);
    const noticeId = await insertNotice(tx, {
      guildId: guild.id,
      kind: 'tree_notice',
      playerId,
      payload: { playerId, message, dateKey },
      now,
    });
    const treeState = await buildTreeState(tx, pack, {
      guild,
      state,
      dateKey,
      viewerPlayerId: playerId,
      now,
    });
    return { state: treeState, noticeId };
  });
}
