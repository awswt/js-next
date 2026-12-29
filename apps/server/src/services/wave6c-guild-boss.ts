/**
 * Wave 6C · T6C-5 帮派 Boss（同盟演习）。
 * 权威逻辑：成员资格校验、每日次数、共享血量条件更新、确定性战报持久化、
 * 原表加权掉落（guild_raid_bonuss）与击杀贡献奖励（guild_raid_win_bonuss）。
 */
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { sql, type SQL } from 'drizzle-orm';
import {
  GUILD_BOSS_DAILY_CHALLENGES_DEFAULT,
  resolveTreasureReward,
  simulateBattle,
  type BattleReport,
  type GuildBossChallengeRequest,
  type GuildBossChallengeResponse,
  type GuildBossClaimResponse,
  type GuildBossRefreshResponse,
  type GuildBossStateResponse,
  type Reward,
  type StageEnemy,
} from '@js/shared';
import { DEFAULT_TABLES_DIR, SERVER_ROOT, TableLoadError, type LoadedTables } from '../config/table-loader.js';
import type { DatabaseHandle, DbExecutor } from '../db/client.js';
import { createRepositories } from '../db/repositories.js';
import { buildEnemyUnits } from '../domain/battle-units.js';
import { parseTechSpiritRow } from '../domain/player-modifiers.js';
import { appError } from '../lib/errors.js';
import { loadPlayerBattleContext } from './battle-context.js';
import { utcDay } from './phase5.js';
import { applyRewards } from './rewards.js';
import { loadWave6cGuildTreePack } from './wave6c-guild-tree.js';
import {
  Wave6cGuildBossSeedSchema,
  type GuildCampaignBossRow,
  type GuildCampaignRow,
  type GuildRaidWinBonusRow,
  type Wave6cGuildBossSeed,
} from '@js/shared';

export const GUILD_BOSS_SEED_FILE = 'wave6c-guild-boss.json';
const DAY_MS = 86_400_000;
const WIN_CLAIM_KIND = 'win';

interface RawSqlExecutor {
  all?(query: SQL): Promise<Array<Record<string, unknown>>>;
  run?(query: SQL): Promise<unknown>;
  execute?(query: SQL): Promise<{ rows: Array<Record<string, unknown>> }>;
}

async function selectRawRows(exec: DbExecutor, query: SQL): Promise<Array<Record<string, unknown>>> {
  const raw = exec as unknown as RawSqlExecutor;
  if (typeof raw.all === 'function') return raw.all(query);
  if (typeof raw.execute === 'function') return (await raw.execute(query)).rows;
  throw new Error('当前数据库事务执行器不支持原生查询');
}

async function runRawStatement(exec: DbExecutor, query: SQL): Promise<void> {
  const raw = exec as unknown as RawSqlExecutor;
  if (typeof raw.run === 'function') {
    await raw.run(query);
    return;
  }
  if (typeof raw.execute === 'function') {
    await raw.execute(query);
    return;
  }
  throw new Error('当前数据库事务执行器不支持原生写入');
}

const num = (v: unknown): number => {
  const n = Number(v ?? 0);
  return Number.isFinite(n) ? n : 0;
};
const str = (v: unknown): string => (v == null ? '' : String(v));

const seedCache = new WeakMap<LoadedTables, Promise<Wave6cGuildBossSeed>>();

async function readSeed(tables: LoadedTables): Promise<Wave6cGuildBossSeed> {
  const cached = seedCache.get(tables);
  if (cached) return cached;
  const load = (async () => {
    const primary = path.join(tables.dir, GUILD_BOSS_SEED_FILE);
    const fallback = path.resolve(SERVER_ROOT, DEFAULT_TABLES_DIR, GUILD_BOSS_SEED_FILE);
    let raw: string;
    try {
      raw = await readFile(primary, 'utf8');
    } catch {
      try {
        raw = await readFile(fallback, 'utf8');
      } catch {
        throw new TableLoadError(`${GUILD_BOSS_SEED_FILE}: 无法读取帮派 Boss 配置表`);
      }
    }
    let parsed: unknown;
    try {
      parsed = JSON.parse(raw);
    } catch {
      throw new TableLoadError(`${GUILD_BOSS_SEED_FILE}: JSON 解析失败`);
    }
    const result = Wave6cGuildBossSeedSchema.safeParse(parsed);
    if (!result.success) {
      throw new TableLoadError(`${GUILD_BOSS_SEED_FILE}: 结构校验失败 ${result.error.issues[0]?.message ?? ''}`);
    }
    return result.data;
  })();
  seedCache.set(tables, load);
  return load;
}

type Ctx = {
  db: DatabaseHandle;
  tables: LoadedTables;
  now: () => number;
  nextSeed: () => number;
};

interface GuildMembership {
  guildId: string;
  guildLevel: number;
}

async function requireMembership(exec: DbExecutor, playerId: string): Promise<GuildMembership> {
  const rows = await selectRawRows(
    exec,
    sql`SELECT m.guild_id AS guild_id, g.level AS guild_level
        FROM p9_wp13_guild_members m
        JOIN p9_wp13_guilds g ON g.id = m.guild_id
        WHERE m.player_id = ${playerId} LIMIT 1`,
  );
  const row = rows[0];
  if (!row) throw appError('FORBIDDEN', '仅同盟成员可参与同盟演习');
  return { guildId: str(row.guild_id), guildLevel: Math.max(1, num(row.guild_level)) };
}

interface BossStateRow {
  guildId: string;
  campaignId: number;
  bossRowId: number;
  hp: number;
  maxHp: number;
  validUntil: number;
  lastRefreshAt: number;
  updatedAt: number;
}

/** 同盟演习自有 campaign 命名空间（不读写其它功能写入的 guild_boss_state 行）。 */
function ownCampaignIdList(seed: Wave6cGuildBossSeed): SQL {
  return sql.join(seed.guild_campaigns.map((c) => sql`${c.id}`), sql`, `);
}

async function readStateRow(exec: DbExecutor, guildId: string, seed: Wave6cGuildBossSeed): Promise<BossStateRow | null> {
  const rows = await selectRawRows(
    exec,
    sql`SELECT guild_id, campaign_id, boss_id, hp, max_hp, valid_until, last_refresh_at, updated_at
        FROM guild_boss_state WHERE guild_id = ${guildId} AND campaign_id IN (${ownCampaignIdList(seed)})
        ORDER BY updated_at DESC LIMIT 1`,
  );
  const r = rows[0];
  if (!r) return null;
  return {
    guildId: str(r.guild_id),
    campaignId: num(r.campaign_id),
    bossRowId: num(r.boss_id),
    hp: num(r.hp),
    maxHp: num(r.max_hp),
    validUntil: num(r.valid_until),
    lastRefreshAt: num(r.last_refresh_at),
    updatedAt: num(r.updated_at),
  };
}

async function readStateRowByCampaign(
  exec: DbExecutor,
  guildId: string,
  campaignId: number,
): Promise<BossStateRow | null> {
  const rows = await selectRawRows(
    exec,
    sql`SELECT guild_id, campaign_id, boss_id, hp, max_hp, valid_until, last_refresh_at, updated_at
        FROM guild_boss_state WHERE guild_id = ${guildId} AND campaign_id = ${campaignId}
        LIMIT 1`,
  );
  const r = rows[0];
  if (!r) return null;
  return {
    guildId: str(r.guild_id),
    campaignId: num(r.campaign_id),
    bossRowId: num(r.boss_id),
    hp: num(r.hp),
    maxHp: num(r.max_hp),
    validUntil: num(r.valid_until),
    lastRefreshAt: num(r.last_refresh_at),
    updatedAt: num(r.updated_at),
  };
}

function pickCampaign(seed: Wave6cGuildBossSeed, seedVal: number, playerLevel: number): GuildCampaignRow {
  const eligible = [...seed.guild_campaigns]
    .filter((c) => (c.start_level ?? 1) <= playerLevel)
    .sort((a, b) => a.id - b.id);
  const candidates = eligible.length > 0 ? eligible : [...seed.guild_campaigns].sort((a, b) => a.id - b.id);
  const value = Math.abs(Math.floor(seedVal));
  return candidates[value % candidates.length]!;
}

function pickBossRow(seed: Wave6cGuildBossSeed, campaignId: number, seedVal: number): GuildCampaignBossRow {
  const rows = seed.guild_campaign_bosss
    .filter((b) => b.idguild_campaign === campaignId)
    .sort((a, b) => a.id - b.id);
  if (rows.length === 0) throw new TableLoadError(`${GUILD_BOSS_SEED_FILE}: campaign ${campaignId} 无 Boss 行`);
  const value = Math.abs(Math.floor(seedVal));
  return rows[value % rows.length]!;
}

interface NewStateSpec {
  campaign: GuildCampaignRow;
  bossRow: GuildCampaignBossRow;
  hp: number;
  maxHp: number;
  validUntil: number;
  lastRefreshAt: number;
}

async function writeFreshState(
  exec: DbExecutor,
  guildId: string,
  spec: NewStateSpec,
  now: number,
  seed: Wave6cGuildBossSeed,
): Promise<void> {
  await runRawStatement(
    exec,
    sql`DELETE FROM guild_boss_state WHERE guild_id = ${guildId} AND campaign_id IN (${ownCampaignIdList(seed)})`,
  );
  await runRawStatement(
    exec,
    sql`INSERT INTO guild_boss_state (guild_id, campaign_id, boss_id, hp, max_hp, valid_until, last_refresh_at, updated_at)
        VALUES (${guildId}, ${spec.campaign.id}, ${spec.bossRow.id}, ${spec.hp}, ${spec.maxHp}, ${spec.validUntil}, ${spec.lastRefreshAt}, ${now})`,
  );
  // 清理本同盟全部演习战役（1/2）旧记录，防止战役切换后残留前场数据；不触碰许愿树 Boss（9001）等其它命名空间
  await runRawStatement(exec, sql`DELETE FROM guild_boss_damage WHERE guild_id = ${guildId} AND campaign_id IN (${ownCampaignIdList(seed)})`);
  await runRawStatement(exec, sql`DELETE FROM guild_boss_claims WHERE guild_id = ${guildId} AND campaign_id IN (${ownCampaignIdList(seed)})`);
  await runRawStatement(exec, sql`DELETE FROM guild_boss_records WHERE guild_id = ${guildId} AND campaign_id IN (${ownCampaignIdList(seed)})`);
}

async function ensureActiveState(
  exec: DbExecutor,
  ctx: Ctx,
  seed: Wave6cGuildBossSeed,
  guildId: string,
  playerLevel: number,
  now: number,
): Promise<BossStateRow> {
  const existing = await readStateRow(exec, guildId, seed);
  if (existing) return existing;
  const campaign = pickCampaign(seed, ctx.nextSeed(), playerLevel);
  const bossRow = pickBossRow(seed, campaign.id, ctx.nextSeed());
  const spec: NewStateSpec = {
    campaign,
    bossRow,
    hp: bossRow.hitpoint,
    maxHp: bossRow.hitpoint,
    validUntil: now + campaign.valid_time * 1000,
    lastRefreshAt: now,
  };
  await writeFreshState(exec, guildId, spec, now, seed);
  return {
    guildId,
    campaignId: campaign.id,
    bossRowId: bossRow.id,
    hp: spec.hp,
    maxHp: spec.maxHp,
    validUntil: spec.validUntil,
    lastRefreshAt: spec.lastRefreshAt,
    updatedAt: now,
  };
}

function computeReadyAt(state: BossStateRow, campaign: GuildCampaignRow): number {
  if (state.hp <= 0) {
    return Math.max(state.validUntil, state.lastRefreshAt + campaign.refresh_cd * 1000);
  }
  return state.validUntil;
}

async function countTodayHits(
  exec: DbExecutor,
  guildId: string,
  campaignId: number,
  playerId: string,
  now: number,
): Promise<number> {
  const dayStart = Math.floor(now / DAY_MS) * DAY_MS;
  const rows = await selectRawRows(
    exec,
    sql`SELECT COUNT(*) AS c FROM guild_boss_records
        WHERE guild_id = ${guildId} AND campaign_id = ${campaignId} AND player_id = ${playerId} AND created_at >= ${dayStart}`,
  );
  return num(rows[0]?.c);
}

async function buildState(
  exec: DbExecutor,
  ctx: Ctx,
  seed: Wave6cGuildBossSeed,
  guildId: string,
  playerId: string,
  state: BossStateRow,
  now: number,
): Promise<GuildBossStateResponse> {
  const campaign = seed.guild_campaigns.find((c) => c.id === state.campaignId);
  if (!campaign) throw new TableLoadError(`${GUILD_BOSS_SEED_FILE}: 未知 campaign ${state.campaignId}`);
  const bossRow = seed.guild_campaign_bosss.find(
    (b) => b.id === state.bossRowId && b.idguild_campaign === campaign.id,
  );
  if (!bossRow) {
    throw new TableLoadError(`${GUILD_BOSS_SEED_FILE}: campaign ${campaign.id} 不存在 Boss 行 ${state.bossRowId}`);
  }
  const dailyChallenges = campaign.daily_challenges ?? GUILD_BOSS_DAILY_CHALLENGES_DEFAULT;
  const hitsToday = await countTodayHits(exec, guildId, state.campaignId, playerId, now);
  const remainingChallenges = Math.max(0, dailyChallenges - hitsToday);

  const myRows = await selectRawRows(
    exec,
    sql`SELECT damage, hits FROM guild_boss_damage
        WHERE guild_id = ${guildId} AND campaign_id = ${state.campaignId} AND player_id = ${playerId}`,
  );
  const myDamage = num(myRows[0]?.damage);
  const myHits = num(myRows[0]?.hits);

  const rankRows = await selectRawRows(
    exec,
    sql`SELECT player_id, damage FROM guild_boss_damage
        WHERE guild_id = ${guildId} AND campaign_id = ${state.campaignId} AND damage > 0
        ORDER BY damage DESC, player_id ASC LIMIT 50`,
  );
  const ranks = rankRows.map((r, i) => ({ rank: i + 1, playerId: str(r.player_id), damage: num(r.damage) }));

  const claimRows = await selectRawRows(
    exec,
    sql`SELECT 1 AS ok FROM guild_boss_claims
        WHERE guild_id = ${guildId} AND campaign_id = ${state.campaignId} AND player_id = ${playerId} AND claim_kind = ${WIN_CLAIM_KIND}`,
  );
  const claimed = claimRows.length > 0;
  const killed = state.hp <= 0;
  const canClaim = killed && !claimed && myDamage > 0;

  const recordRows = await selectRawRows(
    exec,
    sql`SELECT id FROM guild_boss_records
        WHERE guild_id = ${guildId} AND campaign_id = ${state.campaignId} AND player_id = ${playerId}
        ORDER BY created_at DESC LIMIT 1`,
  );
  const readyAt = computeReadyAt(state, campaign);
  return {
    serverTime: now,
    campaignId: campaign.id,
    campaignName: campaign.name,
    campaignDesc: campaign.desc,
    bossId: bossRow.id,
    bossName: bossRow.name,
    bossIcon: campaign.boss_icon,
    bossRowId: bossRow.id,
    hp: Math.max(0, state.hp),
    maxHp: state.maxHp,
    killed,
    validUntil: state.validUntil,
    refreshCdSec: campaign.refresh_cd,
    canRefresh: now >= readyAt,
    nextRefreshAt: readyAt,
    dailyChallenges,
    remainingChallenges,
    myDamage,
    myHits,
    ranks,
    canClaim,
    claimed,
    lastRecordId: recordRows.length > 0 ? str(recordRows[0]?.id) : null,
    campaignIds: seed.guild_campaigns.map((c) => c.id),
  };
}

function rewardFromGrant(
  treasureType: number,
  amount: number,
  param0: number | undefined,
  tables: LoadedTables,
): Reward | null {
  const resolved = resolveTreasureReward(treasureType, amount, param0);
  if (!resolved.ok) return null;
  const grant = resolved.grant;
  const qty = Math.max(1, Math.floor(grant.amount));
  if (grant.kind === 'CURRENCY' || grant.kind === 'COPPER' || grant.kind === 'GOLD' || grant.kind === 'SPIRIT') {
    if (grant.kind === 'CURRENCY') {
      return { type: 'CURRENCY', amount: qty, currencyId: grant.key, currencyLabel: grant.label };
    }
    if (grant.kind === 'COPPER') return { type: 'COPPER', amount: qty };
    if (grant.kind === 'SPIRIT') return { type: 'SPIRIT', amount: qty };
    if (grant.kind === 'GOLD') return { type: 'GOLD', amount: qty };
  }
  if (grant.kind === 'ITEM' && tables.itemsById.has(grant.key)) {
    return { type: 'ITEM', amount: qty, itemId: grant.key };
  }
  if (grant.kind === 'PLAYER_EXP') return { type: 'PLAYER_EXP', amount: qty };
  return null;
}

function weightedPick<T>(rows: readonly T[], weightOf: (row: T) => number, seedVal: number): T | null {
  const total = rows.reduce((sum, r) => sum + Math.max(0, weightOf(r)), 0);
  if (total <= 0) return null;
  let roll = Math.abs(Math.floor(seedVal)) % total;
  for (const row of rows) {
    const w = Math.max(0, weightOf(row));
    if (roll < w) return row;
    roll -= w;
  }
  return rows[rows.length - 1] ?? null;
}

async function resolvePlayerLevel(exec: DbExecutor, playerId: string): Promise<number> {
  const rows = await selectRawRows(exec, sql`SELECT level FROM players WHERE id = ${playerId} LIMIT 1`);
  return Math.max(1, num(rows[0]?.level));
}

export async function getGuildBossState(ctx: Ctx, playerId: string): Promise<GuildBossStateResponse> {
  const seed = await readSeed(ctx.tables);
  const now = ctx.now();
  return ctx.db.withTransaction(async (tx) => {
    const member = await requireMembership(tx, playerId);
    const playerLevel = await resolvePlayerLevel(tx, playerId);
    const state = await ensureActiveState(tx, ctx, seed, member.guildId, playerLevel, now);
    return buildState(tx, ctx, seed, member.guildId, playerId, state, now);
  });
}

export async function challengeGuildBoss(
  ctx: Ctx,
  playerId: string,
  input: GuildBossChallengeRequest,
): Promise<GuildBossChallengeResponse> {
  const seed = await readSeed(ctx.tables);
  const isOwnCampaign =
    input.campaignId === undefined || seed.guild_campaigns.some((c) => c.id === input.campaignId);
  const treePack = isOwnCampaign ? null : await loadWave6cGuildTreePack(ctx.tables.dir);
  const isTreeBoss =
    input.campaignId !== undefined && treePack !== null && input.campaignId === treePack.boss.campaignId;
  const now = ctx.now();
  return ctx.db.withTransaction(async (tx) => {
    const member = await requireMembership(tx, playerId);
    const playerLevel = await resolvePlayerLevel(tx, playerId);
    const state = isTreeBoss
      ? await readStateRowByCampaign(tx, member.guildId, treePack!.boss.campaignId)
      : await ensureActiveState(tx, ctx, seed, member.guildId, playerLevel, now);
    if (!state) {
      throw appError('NOT_FOUND', '许愿树 BOSS 尚未召唤');
    }
    if (!isTreeBoss && input.campaignId !== undefined && input.campaignId !== state.campaignId) {
      throw appError('CONFLICT', '当前活动不是指定的同盟演习');
    }
    const campaign = isTreeBoss
      ? null
      : seed.guild_campaigns.find((c) => c.id === state.campaignId) ?? null;
    if (!isTreeBoss && !campaign) {
      throw new TableLoadError(`${GUILD_BOSS_SEED_FILE}: 未知 campaign ${state.campaignId}`);
    }
    const bossRow = isTreeBoss
      ? null
      : seed.guild_campaign_bosss.find(
          (b) => b.id === state.bossRowId && b.idguild_campaign === campaign!.id,
        ) ?? null;
    if (!isTreeBoss && !bossRow) {
      throw new TableLoadError(`${GUILD_BOSS_SEED_FILE}: campaign ${campaign!.id} 不存在 Boss 行 ${state.bossRowId}`);
    }
    const bossRowId = isTreeBoss ? treePack!.boss.bossId : bossRow!.id;
    const bossName = isTreeBoss ? '许愿树灵' : bossRow!.name;
    const bossLevel = isTreeBoss ? Math.max(1, playerLevel) : Math.max(1, bossRow!.level ?? campaign!.start_level ?? 1);
    const dailyChallenges = isTreeBoss
      ? GUILD_BOSS_DAILY_CHALLENGES_DEFAULT
      : (campaign!.daily_challenges ?? GUILD_BOSS_DAILY_CHALLENGES_DEFAULT);
    if (state.hp <= 0) throw appError('CONFLICT', 'BOSS 已被击败，请刷新后再次挑战');
    if (now >= state.validUntil) throw appError('PREREQUISITE_NOT_MET', '活动已过期，请刷新后再次挑战');

    const hitsToday = await countTodayHits(tx, member.guildId, state.campaignId, playerId, now);
    if (hitsToday >= dailyChallenges) {
      throw appError('PREREQUISITE_NOT_MET', '今日挑战次数已用完');
    }

    const repos = createRepositories(tx);
    const player = await repos.players.findById(playerId);
    if (!player) throw appError('NOT_FOUND', '玩家不存在');
    const enemyHeroId = seed.combat.enemyHeroId;
    if (!ctx.tables.heroesById.has(enemyHeroId)) {
      throw new TableLoadError(`${GUILD_BOSS_SEED_FILE}: combat.enemyHeroId=${enemyHeroId} 不在武将表中`);
    }
    const enemySpec = {
      heroId: enemyHeroId,
      name: bossName,
      level: bossLevel,
      star: seed.combat.enemyStar,
      slot: seed.combat.enemySlot,
    } as unknown as StageEnemy;

    const techSpirit = parseTechSpiritRow(await repos.techSpirit.findByPlayerId(playerId));
    const context = await loadPlayerBattleContext(repos, ctx.tables, playerId, techSpirit, {
      fairyId: player.fairyId ?? null,
    });
    if (context.units.length === 0) {
      throw appError('FORMATION_INVALID', '请先布阵再发起挑战');
    }
    const seedVal = ctx.nextSeed() >>> 0;
    const enemies = buildEnemyUnits([enemySpec], ctx.tables);
    const report: BattleReport = simulateBattle({
      mode: 'PVE',
      seed: seedVal,
      maxRounds: seed.combat.maxRounds,
      units: [...context.units, ...enemies],
      ...(context.spiritBeast ? { spiritBeasts: { PLAYER: context.spiritBeast } } : {}),
    });

    const enemyFinal = report.finalUnits.filter((u) => u.side === 'ENEMY');
    const rawDamage = enemyFinal.reduce((sum, u) => sum + Math.max(0, u.maxHp - u.hp), 0);
    const damage = Math.min(state.hp, rawDamage);
    if (damage <= 0) throw appError('PREREQUISITE_NOT_MET', '本次挑战未对 BOSS 造成伤害');

    const hpBefore = state.hp;
    const hpAfter = Math.max(0, hpBefore - damage);
    const updatedRows = await selectRawRows(
      tx,
      sql`UPDATE guild_boss_state SET hp = ${hpAfter}, updated_at = ${now}
          WHERE guild_id = ${member.guildId} AND campaign_id = ${state.campaignId} AND hp = ${hpBefore}
          RETURNING hp`,
    );
    if (updatedRows.length !== 1 || num(updatedRows[0]?.hp) !== hpAfter) {
      throw appError('CONFLICT', 'BOSS 血量已被其他成员更新，请重试');
    }

    const damageRows = await selectRawRows(
      tx,
      sql`SELECT damage, hits, date_key FROM guild_boss_damage
          WHERE guild_id = ${member.guildId} AND campaign_id = ${state.campaignId} AND player_id = ${playerId}`,
    );
    // date_key 统一为 UTC ISO YYYY-MM-DD（与 premium_quests 等用途一致，便于按日历日直接比较）
    const dateKey = utcDay(now);
    if (damageRows.length === 0) {
      await runRawStatement(
        tx,
        sql`INSERT INTO guild_boss_damage (guild_id, campaign_id, player_id, damage, hits, date_key, updated_at)
            VALUES (${member.guildId}, ${state.campaignId}, ${playerId}, ${damage}, 1, ${dateKey}, ${now})`,
      );
    } else {
      await runRawStatement(
        tx,
        sql`UPDATE guild_boss_damage SET damage = damage + ${damage}, hits = hits + 1, date_key = ${dateKey}, updated_at = ${now}
            WHERE guild_id = ${member.guildId} AND campaign_id = ${state.campaignId} AND player_id = ${playerId}`,
      );
    }

    // 原表 guild_raid_bonuss：按 rate 加权抽取一次掉落，发奖写入玩家资产。
    const raidRow = weightedPick(seed.guild_raid_bonuss, (r) => r.rate, ctx.nextSeed());
    const pendingRewards: Reward[] = [];
    if (raidRow) {
      const reward = rewardFromGrant(raidRow.treasure_type, raidRow.count, undefined, ctx.tables);
      if (reward) pendingRewards.push(reward);
    }
    const rewards = await applyRewards(repos, ctx.tables, playerId, pendingRewards, now);

    const recordId = randomUUID();
    await runRawStatement(
      tx,
      sql`INSERT INTO guild_boss_records (id, guild_id, campaign_id, player_id, boss_id, damage, killed, report_json, created_at)
          VALUES (${recordId}, ${member.guildId}, ${state.campaignId}, ${playerId}, ${bossRowId}, ${damage}, ${hpAfter <= 0 ? 1 : 0}, ${JSON.stringify(report)}, ${now})`,
    );

    const remainingChallenges = Math.max(0, dailyChallenges - (hitsToday + 1));
    return {
      campaignId: state.campaignId,
      bossRowId,
      bossName,
      hpBefore,
      hpAfter,
      maxHp: state.maxHp,
      damage,
      killed: hpAfter <= 0,
      remainingChallenges,
      rewards,
      recordId,
      report,
    };
  });
}

export async function claimGuildBossReward(
  ctx: Ctx,
  playerId: string,
  campaignId?: number,
): Promise<GuildBossClaimResponse> {
  const seed = await readSeed(ctx.tables);
  const isOwnCampaign =
    campaignId === undefined || seed.guild_campaigns.some((c) => c.id === campaignId);
  const treePack = isOwnCampaign ? null : await loadWave6cGuildTreePack(ctx.tables.dir);
  const isTreeBoss =
    campaignId !== undefined && treePack !== null && campaignId === treePack.boss.campaignId;
  const now = ctx.now();
  return ctx.db.withTransaction(async (tx) => {
    const member = await requireMembership(tx, playerId);
    const playerLevel = await resolvePlayerLevel(tx, playerId);
    const state = isTreeBoss
      ? await readStateRowByCampaign(tx, member.guildId, treePack!.boss.campaignId)
      : await ensureActiveState(tx, ctx, seed, member.guildId, playerLevel, now);
    if (!state) throw appError('NOT_FOUND', '许愿树 BOSS 尚未召唤');
    if (!isTreeBoss && campaignId !== undefined && campaignId !== state.campaignId) {
      throw appError('CONFLICT', '当前活动不是指定的同盟演习');
    }
    if (state.hp > 0) throw appError('PREREQUISITE_NOT_MET', 'BOSS 尚未被击败，无法领取奖励');
    const damageRows = await selectRawRows(
      tx,
      sql`SELECT damage FROM guild_boss_damage
          WHERE guild_id = ${member.guildId} AND campaign_id = ${state.campaignId} AND player_id = ${playerId}`,
    );
    if (num(damageRows[0]?.damage) <= 0) {
      throw appError('PREREQUISITE_NOT_MET', '未参与本次讨伐，无法领取奖励');
    }
    // 原子预占领奖记录：PG 并发下第二个请求直接走 EVENT_ALREADY_CLAIMED，不触发主键冲突 500
    const reservedRows = await selectRawRows(
      tx,
      sql`INSERT INTO guild_boss_claims (guild_id, campaign_id, player_id, claim_kind, claimed_at)
          VALUES (${member.guildId}, ${state.campaignId}, ${playerId}, ${WIN_CLAIM_KIND}, ${now})
          ON CONFLICT (guild_id, campaign_id, player_id, claim_kind) DO NOTHING
          RETURNING claim_kind`,
    );
    if (reservedRows.length === 0) {
      throw appError('EVENT_ALREADY_CLAIMED', '奖励已领取，不可重复领取');
    }

    const pendingRewards: Reward[] = [];
    if (isTreeBoss) {
      pendingRewards.push(...treePack!.boss.rewards);
    } else {
      const campaignRows: GuildRaidWinBonusRow[] = seed.guild_raid_win_bonuss
        .filter((r) => r.idguild_campaign === state.campaignId && !r.reserve)
        .sort((a, b) => a.id - b.id);
      const fallbackRows: GuildRaidWinBonusRow[] = seed.guild_raid_win_bonuss
        .filter((r) => r.idguild_campaign === state.campaignId && r.reserve)
        .sort((a, b) => a.id - b.id);
      const pool = campaignRows.length > 0 ? campaignRows : fallbackRows;
      const picked = weightedPick(pool, (r) => r.ratio, ctx.nextSeed());
      if (picked) {
        const reward = rewardFromGrant(
          picked.idtreasure_type,
          picked.param1 ?? 1,
          picked.param0,
          ctx.tables,
        );
        if (reward) pendingRewards.push(reward);
      }
    }
    const repos = createRepositories(tx);
    const rewards = await applyRewards(repos, ctx.tables, playerId, pendingRewards, now);
    return { campaignId: state.campaignId, rewards, claimedAt: now };
  });
}

export async function refreshGuildBoss(
  ctx: Ctx,
  playerId: string,
): Promise<GuildBossRefreshResponse> {
  const seed = await readSeed(ctx.tables);
  const now = ctx.now();
  return ctx.db.withTransaction(async (tx) => {
    const member = await requireMembership(tx, playerId);
    const playerLevel = await resolvePlayerLevel(tx, playerId);
    const state = await ensureActiveState(tx, ctx, seed, member.guildId, playerLevel, now);
    const campaign = seed.guild_campaigns.find((c) => c.id === state.campaignId);
    if (!campaign) throw new TableLoadError(`${GUILD_BOSS_SEED_FILE}: 未知 campaign ${state.campaignId}`);
    const readyAt = computeReadyAt(state, campaign);
    if (now < readyAt) {
      if (state.hp > 0 && now < state.validUntil) {
        throw appError('PREREQUISITE_NOT_MET', '活动仍在有效期内且 BOSS 未被击败，无法刷新');
      }
      throw appError('RATE_LIMITED', '刷新冷却中，请稍后再试');
    }
    const nextCampaign = pickCampaign(seed, ctx.nextSeed(), playerLevel);
    const nextBoss = pickBossRow(seed, nextCampaign.id, ctx.nextSeed());
    const spec: NewStateSpec = {
      campaign: nextCampaign,
      bossRow: nextBoss,
      hp: nextBoss.hitpoint,
      maxHp: nextBoss.hitpoint,
      validUntil: now + nextCampaign.valid_time * 1000,
      lastRefreshAt: now,
    };
    await writeFreshState(tx, member.guildId, spec, now, seed);
    const fresh = await ensureActiveState(tx, ctx, seed, member.guildId, playerLevel, now);
    return buildState(tx, ctx, seed, member.guildId, playerId, fresh, now);
  });
}
