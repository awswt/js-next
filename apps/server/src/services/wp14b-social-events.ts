/**
 * WP14B authoritative service: friend relations, flowers, friendship lottery, private chat,
 * server-clock driven non-paid events and daily ranking settlement.
 *
 * Every write runs inside a database transaction, uses ctx.now() for time gates and unique
 * claim keys for idempotence. Client clocks and client reward decisions are never trusted.
 */
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { and, asc, desc, eq, gte, inArray, or } from 'drizzle-orm';
import {
  CHAT_CHANNEL_RULES,
  FRIENDSHIP_CAP,
  FRIEND_LOTTERY_DRAW_COST,
  FRIEND_LOTTERY_EXP_PER_DRAW,
  FRIEND_LOTTERY_MAX_DAILY_DRAWS,
  MAX_SOCIAL_FLOWERS_PER_DAY,
  RETURN_MIN_OFFLINE_DAYS,
  SOCIAL_ASSIST_DAILY_TOTAL_CAP,
  SOCIAL_ASSIST_FRIEND_EXP,
  SOCIAL_STAMINA_GIFT_AMOUNT,
  SOCIAL_VISIT_FRIEND_EXP,
  Wp14bConfigSchema,
  accountAgeDays,
  advanceOnlineCounter,
  clampFriendship,
  createSeededRng,
  elapsedDayNumber,
  extractEmoteIds,
  formatFlowerBroadcast,
  friendLotteryChestPoolWeights,
  isWeekendUtc,
  makeRawReward,
  newYearWindow,
  pickByChance,
  pickFriendChestPoolLevel,
  pickFriendLotteryItem,
  rankPlayersByScore,
  rawRewardsToRewards,
  reputationFromRawRewards,
  resolveCalendarEvents,
  resolveChatChannelRule,
  resolveDailyRankingAward,
  resolveDailyRankingRequirement,
  resolveEventMultipliers,
  resolveEventWindows,
  resolveFlowerGift,
  resolveFriendChestProgress,
  resolveFriendLotteryProgress,
  resolveGoldConsumeLotteryProgress,
  resolveOnlineLotteryRank,
  resolveOnlineLotteryTemplates,
  resolveRankingScore,
  resolveRegisterTrackRows,
  resolveRegisterWindow,
  returnGiftEligible,
  selectRegisterAwardTemplate,
  serverWeekIndex,
  sevenDayUnlockedDay,
  treasureLabel,
  utcDateKey,
  utcWeekday,
  validateChatContent,
  type ChatChannelsResponse,
  type ChatMessagesQuery,
  type ChatMessagesResponse,
  type ChatReportRequest,
  type ChatReportResponse,
  type ChatSendRequest,
  type ChatSendResponse,
  type CheckinClaimRequest,
  type DailyRankingClaimRequest,
  type DayClaimRequest,
  type EventClaimResponse,
  type EventDrawResult,
  type EventStateResponse,
  type EverydayLoginClaimRequest,
  type FriendLotteryChestOpenResponse,
  type FriendLotteryDrawRequest,
  type FriendLotteryDrawResponse,
  type FriendLotteryStateResponse,
  type LevelClaimRequest,
  type NewbieClaimParams,
  type NewbieClaimRequest,
  type NewYearCheckinClaimRequest,
  type NewYearReturnClaimRequest,
  type OnlineClaimRequest,
  type OnlineLotteryDrawRequest,
  type RegisterClaimRequest,
  type ReturnClaimRequest,
  type SevenDaysClaimRequest,
  type SocialAssistRequest,
  type SocialAssistResponse,
  type SocialFlowerRequest,
  type SocialFlowerResponse,
  type SocialFriendsResponse,
  type SocialRelationResponse,
  type SocialStaminaGiftResponse,
  type SocialVisitResponse,
  type Wp14bChatMessageView,
  type Wp14bConfig,
  type Wp14bEventOffer,
  type Wp14bFriendCard,
  type Wp14bFriendLotteryItemRow,
  type Wp14bRankingEntry,
  type Wp14bRawReward,
  type Wp14bSocialProfile,
  type Wp14bTables,
} from '@js/shared';
import { SERVER_ROOT } from '../config/table-loader.js';
import type { AppContext } from '../context.js';
import type { DbExecutor } from '../db/client.js';
import { createRepositories, type Repositories } from '../db/repositories.js';
import { recordActivityQuestEvent, recordQuestEvent } from './quests.js';
import {
  arenaRankings,
  chatMessages,
  p9Wp14bChatMessages,
  p9Wp14bChatReports,
  p9Wp14bEventClaims,
  p9Wp14bFlowerGifts,
  p9Wp14bFriendDailyActions,
  p9Wp14bFriendLinks,
  p9Wp14bRankMails,
  p9Wp14bRewardLedger,
  p9Wp14bSocialProfiles,
  p9Wp13GuildMembers,
  p9Wp13Guilds,
  playerCampaign,
  playerHeroes,
  players,
  users,
  type P9Wp14bChatMessageRow,
  type P9Wp14bSocialProfileRow,
  type PlayerRow,
} from '../db/schema.js';
import { appError } from '../lib/errors.js';
import { applyRewards } from './rewards.js';
import { chargeRewards, settle } from './phase5.js';
import { lockPlayersInOrder } from './player-locks.js';
import { claimLegacyFestivalReward } from './p97-festivals.js';
import { getPlayerConsumeTotalInTx } from './p97-consume-ledger.js';
import { loadP97MonetizationConfig } from './p97-monetization-events.js';
import {
  addPlayerReputationInTransaction,
  ensurePlayerReputationInTransaction,
} from './player-reputation.js';

const CONFIG_CACHE = new Map<string, Promise<Wp14bConfig>>();
const ONLINE_WINDOW_MS = 5 * 60_000;

function first<T>(rows: readonly T[]): T | null {
  return rows[0] ?? null;
}

async function resolveConfigPath(tablesDir: string): Promise<string> {
  const candidates = [
    path.join(tablesDir, 'wp14b-social-events.json'),
    path.resolve(SERVER_ROOT, '../../data/tables/seed/wp14b-social-events.json'),
  ];
  for (const candidate of candidates) {
    try {
      await readFile(candidate, 'utf8');
      return candidate;
    } catch {
      // try next
    }
  }
  throw appError('INTERNAL_ERROR', '未找到 WP14B 活动配置表 wp14b-social-events.json');
}

export function loadWp14bConfig(tablesDir: string): Promise<Wp14bConfig> {
  const cached = CONFIG_CACHE.get(tablesDir);
  if (cached) return cached;
  const pending = resolveConfigPath(tablesDir)
    .then(async (file) => Wp14bConfigSchema.parse(JSON.parse(await readFile(file, 'utf8')) as unknown))
    .catch((error: unknown) => {
      CONFIG_CACHE.delete(tablesDir);
      throw error;
    });
  CONFIG_CACHE.set(tablesDir, pending);
  return pending;
}

function loadErrorCode(error: unknown): string | undefined {
  let current: unknown = error;
  for (let depth = 0; depth < 5 && current && typeof current === 'object'; depth += 1) {
    const record = current as { code?: unknown; cause?: unknown };
    if (typeof record.code === 'string') return record.code;
    current = record.cause;
  }
  return undefined;
}

function isUniqueViolation(error: unknown): boolean {
  const code = loadErrorCode(error);
  if (code === 'SQLITE_CONSTRAINT_UNIQUE' || code === '23505') return true;
  return error instanceof Error && /unique constraint/i.test(error.message);
}

function accountPeriodKey(createdAt: number): string {
  return `account:${utcDateKey(createdAt)}`;
}

const RETURN_GIFT_ELIGIBILITY_EVENT_KEY = 'return-gift-eligibility';
const RETURN_GIFT_ELIGIBILITY_SLOT_KEY = 'eligible';
const RETURN_GIFT_ELIGIBILITY_WINDOW_MS = 30 * 86_400_000;
const SESSION_ACTIVITY_WRITE_INTERVAL_MS = 60_000;

function resolveFriendCap(
  rows: Wp14bTables['buddy_list_levels'],
  level: number,
): number {
  const sorted = [...rows].sort((a, b) => a.level - b.level);
  let cap = sorted[0]?.show ?? 12;
  for (const row of sorted) {
    if (level >= row.level && row.show > 0) cap = row.show;
  }
  return Math.max(1, cap);
}

function nextSlotSequence(slotKeys: readonly string[], prefix: string): number {
  let maxSeq = 0;
  for (const key of slotKeys) {
    if (!key.startsWith(prefix)) continue;
    const parsed = Number.parseInt(key.slice(prefix.length), 10);
    if (Number.isFinite(parsed) && parsed > maxSeq) maxSeq = parsed;
  }
  return maxSeq + 1;
}

export async function recordReturnGiftEligibilityOnLogin(
  tx: DbExecutor,
  player: Pick<PlayerRow, 'id' | 'createdAt'>,
  previousLastLoginAt: number,
  now: number,
): Promise<boolean> {
  if (!returnGiftEligible(previousLastLoginAt, now)) return false;
  const periodKey = accountPeriodKey(player.createdAt);
  const existing = first(
    await tx
      .select({ id: p9Wp14bEventClaims.id, createdAt: p9Wp14bEventClaims.createdAt })
      .from(p9Wp14bEventClaims)
      .where(
        and(
          eq(p9Wp14bEventClaims.playerId, player.id),
          eq(p9Wp14bEventClaims.eventKey, RETURN_GIFT_ELIGIBILITY_EVENT_KEY),
          eq(p9Wp14bEventClaims.periodKey, periodKey),
          eq(p9Wp14bEventClaims.slotKey, RETURN_GIFT_ELIGIBILITY_SLOT_KEY),
        ),
      )
      .limit(1),
  );
  if (existing) {
    if (now - existing.createdAt > RETURN_GIFT_ELIGIBILITY_WINDOW_MS) {
      await tx
        .update(p9Wp14bEventClaims)
        .set({ createdAt: now })
        .where(eq(p9Wp14bEventClaims.id, existing.id));
    }
    return true;
  }
  await tx
    .insert(p9Wp14bEventClaims)
    .values({
      playerId: player.id,
      eventKey: RETURN_GIFT_ELIGIBILITY_EVENT_KEY,
      periodKey,
      slotKey: RETURN_GIFT_ELIGIBILITY_SLOT_KEY,
      sourceTable: 'auth-login',
      rawRewardsJson: '[]',
      appliedRewardsJson: '[]',
      createdAt: now,
    })
    .onConflictDoNothing();
  return true;
}

export async function touchPlayerSessionActivity(
  ctx: AppContext,
  playerId: string,
  now: number,
): Promise<void> {
  await ctx.db.withTransaction(async (tx) => {
    const repos = createRepositories(tx);
    const player = await repos.players.findById(playerId);
    if (!player) return;
    const user = await repos.users.findByIdForUpdate(player.userId);
    if (!user) return;
    await recordReturnGiftEligibilityOnLogin(tx, player, user.lastLoginAt, now);
    if (now - user.lastLoginAt >= SESSION_ACTIVITY_WRITE_INTERVAL_MS) {
      await repos.users.update(user.id, { lastLoginAt: now });
    }
  });
}

async function isReturnGiftEligible(
  tx: DbExecutor,
  player: Pick<PlayerRow, 'id' | 'userId' | 'createdAt'>,
  now: number,
): Promise<boolean> {
  const marker = await tx
    .select({ id: p9Wp14bEventClaims.id, createdAt: p9Wp14bEventClaims.createdAt })
    .from(p9Wp14bEventClaims)
    .where(
      and(
        eq(p9Wp14bEventClaims.playerId, player.id),
        eq(p9Wp14bEventClaims.eventKey, RETURN_GIFT_ELIGIBILITY_EVENT_KEY),
        eq(p9Wp14bEventClaims.periodKey, accountPeriodKey(player.createdAt)),
        eq(p9Wp14bEventClaims.slotKey, RETURN_GIFT_ELIGIBILITY_SLOT_KEY),
      ),
    )
    .limit(1);
  if (marker[0] && now - marker[0].createdAt <= RETURN_GIFT_ELIGIBILITY_WINDOW_MS) return true;
  const userRows = await tx
    .select({ lastLoginAt: users.lastLoginAt })
    .from(users)
    .where(eq(users.id, player.userId))
    .limit(1);
  const lastLoginAt = userRows[0]?.lastLoginAt;
  return lastLoginAt !== undefined && returnGiftEligible(lastLoginAt, now);
}

function profileView(row: P9Wp14bSocialProfileRow, player: PlayerRow): Wp14bSocialProfile {
  return {
    playerId: row.playerId,
    reputation: row.reputation,
    friendExp: row.friendExp,
    friendLotteryLevel: row.friendLotteryLevel,
    friendChestLevel: row.friendChestLevel,
    totalCheckins: Math.max(row.totalCheckins, player.checkinStreak),
    onlineSecondsToday: row.onlineSecondsToday,
    onlineDateKey: row.onlineDateKey,
    friendship: player.friendship,
    friendshipCap: FRIENDSHIP_CAP,
    updatedAt: row.updatedAt,
  };
}

async function ensureSocialProfile(
  tx: DbExecutor,
  player: PlayerRow,
  now: number,
  config: Wp14bConfig,
): Promise<P9Wp14bSocialProfileRow> {
  let existing = first(
    await tx
      .select()
      .from(p9Wp14bSocialProfiles)
      .where(eq(p9Wp14bSocialProfiles.playerId, player.id))
      .limit(1),
  );
  let canonicalReputation = await ensurePlayerReputationInTransaction(tx, player.id, now);
  if (existing && existing.reputation > 0) {
    const migrated = await addPlayerReputationInTransaction(
      tx,
      player.id,
      existing.reputation,
      now,
    );
    canonicalReputation = { ...canonicalReputation, reputation: migrated };
    await tx
      .update(p9Wp14bSocialProfiles)
      .set({ reputation: 0, updatedAt: now })
      .where(eq(p9Wp14bSocialProfiles.playerId, player.id));
    existing = { ...existing, reputation: 0, updatedAt: now };
  }
  const baseOnline = existing
    ? {
        dateKey: existing.onlineDateKey,
        seconds: existing.onlineSecondsToday,
        lastSeenAt: existing.lastOnlineAt,
      }
    : {
        dateKey: utcDateKey(player.createdAt),
        seconds: 0,
        lastSeenAt: player.createdAt,
      };
  const online = advanceOnlineCounter(baseOnline, now, player.createdAt);
  const friendExp = existing?.friendExp ?? 0;
  const lottery = resolveFriendLotteryProgress(config.tables.friend_lottery_levels, friendExp);
  const totalCheckins = Math.max(existing?.totalCheckins ?? 0, player.checkinStreak);

  if (!existing) {
    const row: P9Wp14bSocialProfileRow = {
      playerId: player.id,
      reputation: 0,
      friendExp,
      friendLotteryLevel: lottery.level,
      friendChestLevel: 1,
      totalCheckins,
      onlineSecondsToday: online.seconds,
      onlineDateKey: online.dateKey,
      lastOnlineAt: online.lastSeenAt,
      createdAt: now,
      updatedAt: now,
    };
    await tx
      .insert(p9Wp14bSocialProfiles)
      .values(row)
      .onConflictDoNothing();
    const inserted = first(
      await tx
        .select()
        .from(p9Wp14bSocialProfiles)
        .where(eq(p9Wp14bSocialProfiles.playerId, player.id))
        .limit(1),
    );
    if (!inserted) throw appError('INTERNAL_ERROR', '社交档案初始化失败');
    return { ...inserted, reputation: canonicalReputation.reputation };
  }

  const changed =
    existing.friendLotteryLevel !== lottery.level ||
    existing.totalCheckins !== totalCheckins ||
    existing.onlineSecondsToday !== online.seconds ||
    existing.onlineDateKey !== online.dateKey ||
    existing.lastOnlineAt !== online.lastSeenAt;
  if (!changed) return { ...existing, reputation: canonicalReputation.reputation };
  const next: P9Wp14bSocialProfileRow = {
    ...existing,
    reputation: canonicalReputation.reputation,
    friendLotteryLevel: lottery.level,
    totalCheckins,
    onlineSecondsToday: online.seconds,
    onlineDateKey: online.dateKey,
    lastOnlineAt: online.lastSeenAt,
    updatedAt: now,
  };
  await tx
    .update(p9Wp14bSocialProfiles)
    .set({
      friendLotteryLevel: next.friendLotteryLevel,
      totalCheckins: next.totalCheckins,
      onlineSecondsToday: next.onlineSecondsToday,
      onlineDateKey: next.onlineDateKey,
      lastOnlineAt: next.lastOnlineAt,
      updatedAt: now,
    })
    .where(eq(p9Wp14bSocialProfiles.playerId, player.id));
  return next;
}

async function readPlayer(tx: DbExecutor, playerId: string): Promise<PlayerRow | null> {
  return first(await tx.select().from(players).where(eq(players.id, playerId)).limit(1));
}

async function requirePlayer(tx: DbExecutor, playerId: string, label = '玩家'): Promise<PlayerRow> {
  const player = await readPlayer(tx, playerId);
  if (!player) throw appError('NOT_FOUND', `${label}不存在`, { playerId });
  return player;
}

interface RelationFlags {
  following: boolean;
  follower: boolean;
  friend: boolean;
  blocked: boolean;
  blockedBy: boolean;
}

function flagsFromLinks(
  links: readonly { playerId: string; targetId: string; kind: string }[],
  viewerId: string,
  targetId: string,
): RelationFlags {
  const following = links.some(
    (link) => link.playerId === viewerId && link.targetId === targetId && link.kind === 'FOLLOW',
  );
  const follower = links.some(
    (link) => link.playerId === targetId && link.targetId === viewerId && link.kind === 'FOLLOW',
  );
  const blocked = links.some(
    (link) => link.playerId === viewerId && link.targetId === targetId && link.kind === 'BLOCK',
  );
  const blockedBy = links.some(
    (link) => link.playerId === targetId && link.targetId === viewerId && link.kind === 'BLOCK',
  );
  return {
    following,
    follower,
    friend: following && follower && !blocked && !blockedBy,
    blocked,
    blockedBy,
  };
}

async function readRelationFlags(
  tx: DbExecutor,
  viewerId: string,
  targetId: string,
): Promise<RelationFlags> {
  const links = await tx
    .select({
      playerId: p9Wp14bFriendLinks.playerId,
      targetId: p9Wp14bFriendLinks.targetId,
      kind: p9Wp14bFriendLinks.kind,
    })
    .from(p9Wp14bFriendLinks)
    .where(
      or(
        and(eq(p9Wp14bFriendLinks.playerId, viewerId), eq(p9Wp14bFriendLinks.targetId, targetId)),
        and(eq(p9Wp14bFriendLinks.playerId, targetId), eq(p9Wp14bFriendLinks.targetId, viewerId)),
      ),
    );
  return flagsFromLinks(links, viewerId, targetId);
}

function assertNoBlock(flags: RelationFlags): void {
  if (flags.blocked || flags.blockedBy) {
    throw appError('FORBIDDEN', '存在黑名单关系，无法进行该互动');
  }
}

function assertFriend(flags: RelationFlags): void {
  assertNoBlock(flags);
  if (!flags.friend) throw appError('FORBIDDEN', '仅互为好友可进行该互动');
}

function cardView(
  player: PlayerRow,
  flags: RelationFlags,
  reputation: number,
  online: boolean,
): Wp14bFriendCard {
  return {
    playerId: player.id,
    name: player.name,
    level: player.level,
    combatPower: player.combatPower,
    online,
    reputation,
    following: flags.following,
    follower: flags.follower,
    friend: flags.friend,
    blocked: flags.blocked,
    blockedBy: flags.blockedBy,
  };
}

function isOnline(lastOnlineAt: number | undefined, now: number): boolean {
  return lastOnlineAt !== undefined && now - lastOnlineAt <= ONLINE_WINDOW_MS;
}

function stripBuddyMarkup(text: string): string {
  return text.replace(/#[a-z]+=[0-9a-zA-Z]+/gi, '');
}

function formatBuddyEvent(template: string, args: readonly string[]): string {
  return stripBuddyMarkup(template)
    .replace(/\{0\}/g, args[0] ?? '')
    .replace(/\{1\}/g, args[1] ?? '')
    .replace(/\{2\}/g, args[2] ?? '')
    .replace(/\s+/g, ' ')
    .trim();
}

const ASSIST_BUDDY_EVENT_IDS: Record<string, number> = {
  ASSIST_MONSTER: 6,
  ASSIST_ELITE: 7,
  ASSIST_DEMON: 8,
  ASSIST_MUTANT: 9,
};

/* -------------------------------------------------------------------------- */
/* Social graph                                                                */
/* -------------------------------------------------------------------------- */

export async function getSocialFriends(ctx: AppContext, playerId: string): Promise<SocialFriendsResponse> {
  const config = await loadWp14bConfig(ctx.tables.dir);
  const now = ctx.now();
  const dateKey = utcDateKey(now);
  return ctx.db.withTransaction(async (tx) => {
    const repos = createRepositories(tx);
    const self = await requirePlayer(tx, playerId, '玩家');
    const selfProfile = await ensureSocialProfile(tx, self, now, config);

    const allPlayers = await tx
      .select()
      .from(players)
      .orderBy(desc(players.level), desc(players.combatPower), asc(players.id))
      .limit(100);
    const playerIds = [...new Set([self.id, ...allPlayers.map((row) => row.id)])];
    const links = playerIds.length
      ? await tx
          .select()
          .from(p9Wp14bFriendLinks)
          .where(
            or(
              inArray(p9Wp14bFriendLinks.playerId, playerIds),
              inArray(p9Wp14bFriendLinks.targetId, playerIds),
            ),
          )
      : [];
    const profileRows = playerIds.length
      ? await tx
          .select()
          .from(p9Wp14bSocialProfiles)
          .where(inArray(p9Wp14bSocialProfiles.playerId, playerIds))
      : [];
    const profileById = new Map(profileRows.map((row) => [row.playerId, row]));
    const canonicalReputationById = new Map(
      (await repos.wp9.reputation.listByPlayers(playerIds)).map((row) => [
        row.playerId,
        row.reputation,
      ]),
    );
    const playerById = new Map(allPlayers.map((row) => [row.id, row]));
    playerById.set(self.id, self);

    const cardFor = (target: PlayerRow): Wp14bFriendCard => {
      const flags =
        target.id === self.id
          ? { following: false, follower: false, friend: false, blocked: false, blockedBy: false }
          : flagsFromLinks(links, self.id, target.id);
      const targetProfile = profileById.get(target.id);
      const targetReputation =
        (canonicalReputationById.get(target.id) ?? 0) + (targetProfile?.reputation ?? 0);
      return cardView(
        target,
        flags,
        targetReputation,
        target.id === self.id || isOnline(targetProfile?.lastOnlineAt, now),
      );
    };

    const cards = allPlayers.map(cardFor);
    const selfCard: Wp14bFriendCard = {
      ...cardFor(self),
      reputation: selfProfile.reputation,
      online: true,
    };
    const friends = cards.filter((card) => card.playerId !== self.id && card.friend);
    const following = cards.filter((card) => card.playerId !== self.id && card.following && !card.blocked);
    const followers = cards.filter((card) => card.playerId !== self.id && card.follower && !card.blockedBy);
    const blocked = cards.filter((card) => card.playerId !== self.id && card.blocked);
    const related = new Set([
      self.id,
      ...friends.map((card) => card.playerId),
      ...following.map((card) => card.playerId),
      ...followers.map((card) => card.playerId),
      ...blocked.map((card) => card.playerId),
    ]);
    const directory = cards.filter((card) => !related.has(card.playerId)).slice(0, 50);

    const flowerRows = await tx
      .select()
      .from(p9Wp14bFlowerGifts)
      .where(or(eq(p9Wp14bFlowerGifts.senderId, self.id), eq(p9Wp14bFlowerGifts.targetId, self.id)))
      .orderBy(desc(p9Wp14bFlowerGifts.createdAt), desc(p9Wp14bFlowerGifts.id))
      .limit(12);
    const flowerPlayerIds = [
      ...new Set(flowerRows.flatMap((row) => [row.senderId, row.targetId])),
    ].filter((id) => !playerById.has(id));
    if (flowerPlayerIds.length > 0) {
      const extraPlayers = await tx.select().from(players).where(inArray(players.id, flowerPlayerIds));
      for (const player of extraPlayers) playerById.set(player.id, player);
    }
    const recentFlowers = flowerRows.flatMap((row) => {
      const sender = playerById.get(row.senderId);
      const target = playerById.get(row.targetId);
      if (!sender || !target) return [];
      if (row.count !== 1 && row.count !== 9 && row.count !== 99) return [];
      return [
        {
          id: row.id,
          senderPlayerId: row.senderId,
          senderName: sender.name,
          targetPlayerId: row.targetId,
          targetName: target.name,
          count: row.count as 1 | 9 | 99,
          reputation: row.reputation,
          createdAt: row.createdAt,
        },
      ];
    });

    const receivedAssistRows = await tx
      .select()
      .from(p9Wp14bFriendDailyActions)
      .where(eq(p9Wp14bFriendDailyActions.targetId, self.id))
      .orderBy(desc(p9Wp14bFriendDailyActions.createdAt), desc(p9Wp14bFriendDailyActions.id))
      .limit(20);
    const missingAssistHelperIds = [
      ...new Set(receivedAssistRows.map((row) => row.playerId)),
    ].filter((id) => !playerById.has(id));
    if (missingAssistHelperIds.length > 0) {
      const extraHelpers = await tx
        .select()
        .from(players)
        .where(inArray(players.id, missingAssistHelperIds));
      for (const helper of extraHelpers) playerById.set(helper.id, helper);
    }

    const events: Array<{
      id: number;
      icon: number;
      eventDesc: string;
      message: string;
      createdAt: number;
    }> = [];
    const flowerTemplate = config.tables.buddy_events.find((row) => row.id === 4);
    if (flowerTemplate) {
      for (const gift of recentFlowers.slice(0, 5)) {
        events.push({
          id: flowerTemplate.id,
          icon: flowerTemplate.icon ?? 0,
          eventDesc: flowerTemplate.event_desc,
          message: formatBuddyEvent(flowerTemplate.event_desc, [
            gift.senderName,
            gift.targetName,
            String(gift.count),
          ]),
          createdAt: gift.createdAt,
        });
      }
    }
    const recentLinks = [...links]
      .filter(
        (link) =>
          link.kind === 'FOLLOW' &&
          (link.playerId === self.id || link.targetId === self.id),
      )
      .sort((a, b) => b.updatedAt - a.updatedAt)
      .slice(0, 5);
    for (const link of recentLinks) {
      const otherId = link.playerId === self.id ? link.targetId : link.playerId;
      const other = playerById.get(otherId);
      if (!other) continue;
      const eventId = link.playerId === self.id ? 1 : 2;
      const template = config.tables.buddy_events.find((row) => row.id === eventId);
      if (!template) continue;
      const args =
        link.playerId === self.id ? [self.name, other.name] : [self.name, other.name];
      events.push({
        id: template.id,
        icon: template.icon ?? 0,
        eventDesc: template.event_desc,
        message: formatBuddyEvent(template.event_desc, args),
        createdAt: link.updatedAt,
      });
    }
    const assistTemplatesById = new Map(
      config.tables.buddy_events.map((row) => [row.id, row]),
    );
    let assistEventsAdded = 0;
    for (const action of receivedAssistRows) {
      if (assistEventsAdded >= 5) break;
      const templateId = ASSIST_BUDDY_EVENT_IDS[action.kind];
      if (templateId === undefined) continue;
      const helper = playerById.get(action.playerId);
      const template = assistTemplatesById.get(templateId);
      if (!helper || !template) continue;
      events.push({
        id: template.id,
        icon: template.icon ?? 0,
        eventDesc: template.event_desc,
        message: formatBuddyEvent(template.event_desc, [helper.name, self.name]),
        createdAt: action.createdAt,
      });
      assistEventsAdded += 1;
    }
    events.sort((a, b) => b.createdAt - a.createdAt);

    const dailyActions = await tx
      .select()
      .from(p9Wp14bFriendDailyActions)
      .where(
        and(
          eq(p9Wp14bFriendDailyActions.playerId, self.id),
          eq(p9Wp14bFriendDailyActions.periodKey, dateKey),
        ),
      );
    const receivedActionsToday = await tx
      .select()
      .from(p9Wp14bFriendDailyActions)
      .where(
        and(
          eq(p9Wp14bFriendDailyActions.targetId, self.id),
          eq(p9Wp14bFriendDailyActions.periodKey, dateKey),
        ),
      );
    const todayFlowerRows = await tx
      .select({ count: p9Wp14bFlowerGifts.count })
      .from(p9Wp14bFlowerGifts)
      .where(
        and(
          eq(p9Wp14bFlowerGifts.senderId, self.id),
          eq(p9Wp14bFlowerGifts.periodKey, dateKey),
        ),
      );
    const daily = {
      dateKey,
      visits: dailyActions.filter((row) => row.kind === 'VISIT').length,
      assists: dailyActions.filter((row) => row.kind.startsWith('ASSIST_')).length,
      assistsReceived: receivedActionsToday.filter((row) => row.kind.startsWith('ASSIST_')).length,
      staminaGifts: dailyActions.filter((row) => row.kind === 'STAMINA_GIFT').length,
      flowersSent: todayFlowerRows.reduce((sum, row) => sum + row.count, 0),
    };

    return {
      dateKey,
      self: selfCard,
      friends,
      following,
      followers,
      blocked,
      directory,
      events: events.slice(0, 10),
      recentFlowers,
      daily,
    };
  });
}

async function mutateRelation(
  ctx: AppContext,
  playerId: string,
  targetId: string,
  action: 'follow' | 'unfollow' | 'block' | 'unblock',
): Promise<SocialRelationResponse> {
  if (playerId === targetId) throw appError('CONFLICT', '不能对自己执行该操作');
  const config = await loadWp14bConfig(ctx.tables.dir);
  const now = ctx.now();
  return ctx.db.withTransaction(async (tx) => {
    const repos = createRepositories(tx);
    const locked = await lockPlayersInOrder(repos, [playerId, targetId]);
    const self = locked.get(playerId);
    const target = locked.get(targetId);
    if (!self) throw appError('NOT_FOUND', '玩家不存在');
    if (!target) throw appError('NOT_FOUND', '目标玩家不存在');
    let changed = false;
    if (action === 'follow') {
      const flags = await readRelationFlags(tx, playerId, targetId);
      assertNoBlock(flags);
      if (flags.follower && !flags.following) {
        const cap = resolveFriendCap(config.tables.buddy_list_levels, self.level);
        const connectedLinks = await tx
          .select({
            playerId: p9Wp14bFriendLinks.playerId,
            targetId: p9Wp14bFriendLinks.targetId,
            kind: p9Wp14bFriendLinks.kind,
          })
          .from(p9Wp14bFriendLinks)
          .where(
            or(
              eq(p9Wp14bFriendLinks.playerId, playerId),
              eq(p9Wp14bFriendLinks.targetId, playerId),
            ),
          );
        const followingIds = new Set(
          connectedLinks
            .filter((link) => link.kind === 'FOLLOW' && link.playerId === playerId)
            .map((link) => link.targetId),
        );
        const followerIds = new Set(
          connectedLinks
            .filter((link) => link.kind === 'FOLLOW' && link.targetId === playerId)
            .map((link) => link.playerId),
        );
        const blockedIds = new Set(
          connectedLinks
            .filter((link) => link.kind === 'BLOCK')
            .flatMap((link) => [
              ...(link.playerId === playerId ? [link.targetId] : []),
              ...(link.targetId === playerId ? [link.playerId] : []),
            ]),
        );
        const currentFriendCount = [...followingIds].filter(
          (id) => followerIds.has(id) && !blockedIds.has(id),
        ).length;
        if (currentFriendCount >= cap) {
          throw appError('PREREQUISITE_NOT_MET', `好友数量已达上限（${cap}）`, {
            current: currentFriendCount,
            limit: cap,
          });
        }
      }
      const inserted = await tx
        .insert(p9Wp14bFriendLinks)
        .values({ playerId, targetId, kind: 'FOLLOW', createdAt: now, updatedAt: now })
        .onConflictDoNothing()
        .returning({ id: p9Wp14bFriendLinks.id });
      changed = inserted.length > 0;
    } else if (action === 'unfollow') {
      const deleted = await tx
        .delete(p9Wp14bFriendLinks)
        .where(
          and(
            eq(p9Wp14bFriendLinks.playerId, playerId),
            eq(p9Wp14bFriendLinks.targetId, targetId),
            eq(p9Wp14bFriendLinks.kind, 'FOLLOW'),
          ),
        )
        .returning({ id: p9Wp14bFriendLinks.id });
      changed = deleted.length > 0;
    } else if (action === 'block') {
      const inserted = await tx
        .insert(p9Wp14bFriendLinks)
        .values({ playerId, targetId, kind: 'BLOCK', createdAt: now, updatedAt: now })
        .onConflictDoNothing()
        .returning({ id: p9Wp14bFriendLinks.id });
      const deleted = await tx
        .delete(p9Wp14bFriendLinks)
        .where(
          and(
            eq(p9Wp14bFriendLinks.kind, 'FOLLOW'),
            or(
              and(
                eq(p9Wp14bFriendLinks.playerId, playerId),
                eq(p9Wp14bFriendLinks.targetId, targetId),
              ),
              and(
                eq(p9Wp14bFriendLinks.playerId, targetId),
                eq(p9Wp14bFriendLinks.targetId, playerId),
              ),
            ),
          ),
        )
        .returning({ id: p9Wp14bFriendLinks.id });
      changed = inserted.length > 0 || deleted.length > 0;
    } else {
      const deleted = await tx
        .delete(p9Wp14bFriendLinks)
        .where(
          and(
            eq(p9Wp14bFriendLinks.playerId, playerId),
            eq(p9Wp14bFriendLinks.targetId, targetId),
            eq(p9Wp14bFriendLinks.kind, 'BLOCK'),
          ),
        )
        .returning({ id: p9Wp14bFriendLinks.id });
      changed = deleted.length > 0;
    }
    if (action === 'follow' && changed) {
      await recordActivityQuestEvent(repos, ctx.tables, playerId, {
        specialEvent: 'friend_add',
        now,
      });
    }
    await ensureSocialProfile(tx, self, now, config);
    const flags = await readRelationFlags(tx, playerId, targetId);
    const targetProfile = await ensureSocialProfile(tx, target, now, config);
    return {
      target: cardView(
        target,
        flags,
        targetProfile.reputation,
        isOnline(targetProfile.lastOnlineAt, now),
      ),
      changed,
    };
  });
}

export const followPlayer = (ctx: AppContext, playerId: string, targetId: string) =>
  mutateRelation(ctx, playerId, targetId, 'follow');
export const unfollowPlayer = (ctx: AppContext, playerId: string, targetId: string) =>
  mutateRelation(ctx, playerId, targetId, 'unfollow');
export const blockPlayer = (ctx: AppContext, playerId: string, targetId: string) =>
  mutateRelation(ctx, playerId, targetId, 'block');
export const unblockPlayer = (ctx: AppContext, playerId: string, targetId: string) =>
  mutateRelation(ctx, playerId, targetId, 'unblock');

async function addDailyAction(
  tx: DbExecutor,
  playerId: string,
  targetId: string,
  kind: string,
  periodKey: string,
  now: number,
): Promise<boolean> {
  const inserted = await tx
    .insert(p9Wp14bFriendDailyActions)
    .values({ playerId, targetId, kind, periodKey, createdAt: now })
    .onConflictDoNothing()
    .returning({ id: p9Wp14bFriendDailyActions.id });
  return inserted.length > 0;
}

export async function sendFlower(
  ctx: AppContext,
  playerId: string,
  request: SocialFlowerRequest,
): Promise<SocialFlowerResponse> {
  const config = await loadWp14bConfig(ctx.tables.dir);
  const rule = resolveFlowerGift(request.count);
  if (!rule) throw appError('VALIDATION_ERROR', '送花数量仅支持 1 / 9 / 99 朵');
  const now = ctx.now();
  const dateKey = utcDateKey(now);
  return ctx.db.withTransaction(async (tx) => {
    const repos = createRepositories(tx);
    const locked = await lockPlayersInOrder(repos, [playerId, request.targetPlayerId]);
    const sender = locked.get(playerId);
    const target = locked.get(request.targetPlayerId);
    if (!sender) throw appError('NOT_FOUND', '玩家不存在');
    if (!target) throw appError('NOT_FOUND', '目标玩家不存在', { targetPlayerId: request.targetPlayerId });
    if (sender.id === target.id) throw appError('CONFLICT', '不能给自己送花');
    const flags = await readRelationFlags(tx, sender.id, target.id);
    assertFriend(flags);

    const todayFlowers = await tx
      .select({ count: p9Wp14bFlowerGifts.count })
      .from(p9Wp14bFlowerGifts)
      .where(
        and(
          eq(p9Wp14bFlowerGifts.senderId, sender.id),
          eq(p9Wp14bFlowerGifts.periodKey, dateKey),
        ),
      );
    const sentToday = todayFlowers.reduce((sum, row) => sum + row.count, 0);
    if (sentToday + request.count > MAX_SOCIAL_FLOWERS_PER_DAY) {
      throw appError('PREREQUISITE_NOT_MET', `今日送花已达上限（${MAX_SOCIAL_FLOWERS_PER_DAY} 朵）`, {
        sentToday,
        limit: MAX_SOCIAL_FLOWERS_PER_DAY,
      });
    }

    await ensureSocialProfile(tx, sender, now, config);
    const targetProfile = await ensureSocialProfile(tx, target, now, config);
    const nextTargetReputation = await addPlayerReputationInTransaction(
      tx,
      target.id,
      rule.reputation,
      now,
    );

    const applied = await applyRewards(
      repos,
      ctx.tables,
      sender.id,
      [{ type: 'FRIENDSHIP', amount: rule.friendship }],
      now,
    );
    const senderAfterReward = await repos.players.findByIdForUpdate(sender.id);
    if (senderAfterReward && senderAfterReward.friendship > FRIENDSHIP_CAP) {
      await repos.players.update(sender.id, { friendship: FRIENDSHIP_CAP, updatedAt: now });
    }

    const insertedGift = first(
      await tx
        .insert(p9Wp14bFlowerGifts)
        .values({
          senderId: sender.id,
          targetId: target.id,
          count: request.count,
          reputation: rule.reputation,
          friendship: rule.friendship,
          periodKey: dateKey,
          createdAt: now,
        })
        .returning(),
    );
    if (!insertedGift) throw appError('INTERNAL_ERROR', '送花记录写入失败');

    const rawRewards: Wp14bRawReward[] = [
      makeRawReward(18, rule.reputation),
      makeRawReward(66, rule.friendship),
    ];
    await tx
      .insert(p9Wp14bRewardLedger)
      .values([
        {
          playerId: target.id,
          claimKey: `flower:${insertedGift.id}:target`,
          sourceKey: 'flower-gift',
          rawRewardsJson: JSON.stringify([rawRewards[0]]),
          appliedRewardsJson: '[]',
          reputationDelta: rule.reputation,
          friendExpDelta: 0,
          createdAt: now,
        },
        {
          playerId: sender.id,
          claimKey: `flower:${insertedGift.id}:sender`,
          sourceKey: 'flower-gift',
          rawRewardsJson: JSON.stringify([rawRewards[1]]),
          appliedRewardsJson: JSON.stringify(applied),
          reputationDelta: 0,
          friendExpDelta: 0,
          createdAt: now,
        },
      ])
      .onConflictDoNothing();

    const targetNextProfile: P9Wp14bSocialProfileRow = {
      ...targetProfile,
      reputation: nextTargetReputation,
      updatedAt: now,
    };
    await recordQuestEvent(repos, ctx.tables, sender.id, { activityId: 11, now });
    // 送花99朵（id=5/7/13）：按送花朵数累计，99 朵达成。
    await recordActivityQuestEvent(repos, ctx.tables, sender.id, {
      templateIds: [5, 7, 13],
      delta: request.count,
      now,
    });
    const playerState = await settle(repos, ctx.tables, sender.id, now);
    const senderFresh = (await readPlayer(tx, sender.id)) ?? sender;
    await ensureSocialProfile(tx, senderFresh, now, config);
    return {
      gift: {
        id: insertedGift.id,
        senderPlayerId: sender.id,
        senderName: sender.name,
        targetPlayerId: target.id,
        targetName: target.name,
        count: request.count,
        reputation: rule.reputation,
        createdAt: now,
      },
      reputationGained: rule.reputation,
      friendshipGained: rule.friendship,
      broadcast: {
        event: 'flower:gift',
        message: formatFlowerBroadcast(sender.name, target.name, request.count),
      },
      rawRewards,
      rewards: applied,
      targetProfile: profileView(targetNextProfile, target),
      playerState,
    };
  });
}

export async function visitFriend(
  ctx: AppContext,
  playerId: string,
  targetId: string,
): Promise<SocialVisitResponse> {
  if (playerId === targetId) throw appError('CONFLICT', '不能拜访自己');
  const config = await loadWp14bConfig(ctx.tables.dir);
  const now = ctx.now();
  const dateKey = utcDateKey(now);
  return ctx.db.withTransaction(async (tx) => {
    const repos = createRepositories(tx);
    const locked = await lockPlayersInOrder(repos, [playerId, targetId]);
    const self = locked.get(playerId);
    const target = locked.get(targetId);
    if (!self) throw appError('NOT_FOUND', '玩家不存在');
    if (!target) throw appError('NOT_FOUND', '目标玩家不存在');
    assertFriend(await readRelationFlags(tx, self.id, target.id));
    if (!(await addDailyAction(tx, self.id, target.id, 'VISIT', dateKey, now))) {
      throw appError('EVENT_ALREADY_CLAIMED', '今日已拜访过该好友');
    }
    const profile = await ensureSocialProfile(tx, self, now, config);
    const nextFriendExp = profile.friendExp + SOCIAL_VISIT_FRIEND_EXP;
    const lottery = resolveFriendLotteryProgress(config.tables.friend_lottery_levels, nextFriendExp);
    const nextProfile: P9Wp14bSocialProfileRow = {
      ...profile,
      friendExp: nextFriendExp,
      friendLotteryLevel: lottery.level,
      updatedAt: now,
    };
    await tx
      .update(p9Wp14bSocialProfiles)
      .set({
        friendExp: nextFriendExp,
        friendLotteryLevel: lottery.level,
        updatedAt: now,
      })
      .where(eq(p9Wp14bSocialProfiles.playerId, self.id));
    const rawRewards = [makeRawReward(67, SOCIAL_VISIT_FRIEND_EXP)];
    await tx
      .insert(p9Wp14bRewardLedger)
      .values({
        playerId: self.id,
        claimKey: `visit:${dateKey}:${target.id}`,
        sourceKey: 'friend-visit',
        rawRewardsJson: JSON.stringify(rawRewards),
        appliedRewardsJson: '[]',
        reputationDelta: 0,
        friendExpDelta: SOCIAL_VISIT_FRIEND_EXP,
        createdAt: now,
      })
      .onConflictDoNothing();
    const visitsToday =
      (
        await tx
          .select({ id: p9Wp14bFriendDailyActions.id })
          .from(p9Wp14bFriendDailyActions)
          .where(
            and(
              eq(p9Wp14bFriendDailyActions.playerId, self.id),
              eq(p9Wp14bFriendDailyActions.periodKey, dateKey),
              eq(p9Wp14bFriendDailyActions.kind, 'VISIT'),
            ),
          )
      ).length;
    const playerState = await settle(repos, ctx.tables, self.id, now);
    const freshPlayer = (await readPlayer(tx, self.id)) ?? self;
    return {
      targetPlayerId: target.id,
      dateKey,
      visitCount: Math.max(1, visitsToday),
      friendExpGained: SOCIAL_VISIT_FRIEND_EXP,
      rawRewards,
      rewards: [],
      profile: profileView(nextProfile, freshPlayer),
      playerState,
    };
  });
}

export async function assistFriend(
  ctx: AppContext,
  playerId: string,
  request: SocialAssistRequest,
): Promise<SocialAssistResponse> {
  if (playerId === request.targetPlayerId) throw appError('CONFLICT', '不能协助自己');
  const config = await loadWp14bConfig(ctx.tables.dir);
  const now = ctx.now();
  const dateKey = utcDateKey(now);
  const actionKind = `ASSIST_${request.kind}`;
  return ctx.db.withTransaction(async (tx) => {
    const repos = createRepositories(tx);
    const locked = await lockPlayersInOrder(repos, [playerId, request.targetPlayerId]);
    const self = locked.get(playerId);
    const target = locked.get(request.targetPlayerId);
    if (!self) throw appError('NOT_FOUND', '玩家不存在');
    if (!target) throw appError('NOT_FOUND', '目标玩家不存在');
    assertFriend(await readRelationFlags(tx, self.id, target.id));
    const dailyAssistRows = await tx
      .select({ kind: p9Wp14bFriendDailyActions.kind })
      .from(p9Wp14bFriendDailyActions)
      .where(
        and(
          eq(p9Wp14bFriendDailyActions.playerId, self.id),
          eq(p9Wp14bFriendDailyActions.periodKey, dateKey),
        ),
      );
    const totalAssistsToday = dailyAssistRows.filter((row) => row.kind.startsWith('ASSIST_')).length;
    if (totalAssistsToday >= SOCIAL_ASSIST_DAILY_TOTAL_CAP) {
      throw appError('PREREQUISITE_NOT_MET', `每日好友助战最多 ${SOCIAL_ASSIST_DAILY_TOTAL_CAP} 次`, {
        used: totalAssistsToday,
        limit: SOCIAL_ASSIST_DAILY_TOTAL_CAP,
      });
    }
    if (!(await addDailyAction(tx, self.id, target.id, actionKind, dateKey, now))) {
      throw appError('EVENT_ALREADY_CLAIMED', '今日已协助该好友完成此玩法');
    }
    const profile = await ensureSocialProfile(tx, self, now, config);
    const nextFriendExp = profile.friendExp + SOCIAL_ASSIST_FRIEND_EXP;
    const lottery = resolveFriendLotteryProgress(config.tables.friend_lottery_levels, nextFriendExp);
    const nextProfile: P9Wp14bSocialProfileRow = {
      ...profile,
      friendExp: nextFriendExp,
      friendLotteryLevel: lottery.level,
      updatedAt: now,
    };
    await tx
      .update(p9Wp14bSocialProfiles)
      .set({ friendExp: nextFriendExp, friendLotteryLevel: lottery.level, updatedAt: now })
      .where(eq(p9Wp14bSocialProfiles.playerId, self.id));
    const rawRewards = [makeRawReward(67, SOCIAL_ASSIST_FRIEND_EXP)];
    await tx
      .insert(p9Wp14bRewardLedger)
      .values({
        playerId: self.id,
        claimKey: `assist:${dateKey}:${request.kind}:${target.id}`,
        sourceKey: 'friend-assist',
        rawRewardsJson: JSON.stringify(rawRewards),
        appliedRewardsJson: '[]',
        reputationDelta: 0,
        friendExpDelta: SOCIAL_ASSIST_FRIEND_EXP,
        createdAt: now,
      })
      .onConflictDoNothing();
    await recordQuestEvent(repos, ctx.tables, self.id, { activityId: 10, now });
    const assistsToday =
      (
        await tx
          .select({ id: p9Wp14bFriendDailyActions.id })
          .from(p9Wp14bFriendDailyActions)
          .where(
            and(
              eq(p9Wp14bFriendDailyActions.playerId, self.id),
              eq(p9Wp14bFriendDailyActions.periodKey, dateKey),
              eq(p9Wp14bFriendDailyActions.kind, actionKind),
            ),
          )
      ).length;
    const playerState = await settle(repos, ctx.tables, self.id, now);
    const freshPlayer = (await readPlayer(tx, self.id)) ?? self;
    return {
      targetPlayerId: target.id,
      kind: request.kind,
      dateKey,
      assistsToday: Math.max(1, assistsToday),
      rawRewards,
      rewards: [],
      profile: profileView(nextProfile, freshPlayer),
      playerState,
    };
  });
}

export async function giftStamina(
  ctx: AppContext,
  playerId: string,
  targetId: string,
): Promise<SocialStaminaGiftResponse> {
  if (playerId === targetId) throw appError('CONFLICT', '不能给自己赠送体力');
  const config = await loadWp14bConfig(ctx.tables.dir);
  const now = ctx.now();
  const dateKey = utcDateKey(now);
  return ctx.db.withTransaction(async (tx) => {
    const repos = createRepositories(tx);
    const locked = await lockPlayersInOrder(repos, [playerId, targetId]);
    const self = locked.get(playerId);
    const target = locked.get(targetId);
    if (!self) throw appError('NOT_FOUND', '玩家不存在');
    if (!target) throw appError('NOT_FOUND', '目标玩家不存在');
    assertFriend(await readRelationFlags(tx, self.id, target.id));
    if (!(await addDailyAction(tx, self.id, target.id, 'STAMINA_GIFT', dateKey, now))) {
      throw appError('EVENT_ALREADY_CLAIMED', '今日已向该好友赠送体力');
    }
    const profile = await ensureSocialProfile(tx, self, now, config);
    const beforeStamina = target.stamina;
    await applyRewards(
      repos,
      ctx.tables,
      target.id,
      [{ type: 'STAMINA', amount: SOCIAL_STAMINA_GIFT_AMOUNT }],
      now,
    );
    const targetAfter = await readPlayer(tx, target.id);
    const staminaGained = Math.max(0, (targetAfter?.stamina ?? beforeStamina) - beforeStamina);
    const playerState = await settle(repos, ctx.tables, self.id, now);
    return {
      targetPlayerId: target.id,
      dateKey,
      staminaGained,
      targetStamina: targetAfter?.stamina ?? target.stamina,
      profile: profileView(profile, self),
      playerState,
    };
  });
}

/* -------------------------------------------------------------------------- */
/* Friendship lottery                                                          */
/* -------------------------------------------------------------------------- */

function friendLotteryStateFrom(
  profile: P9Wp14bSocialProfileRow,
  player: PlayerRow,
  tables: Wp14bTables,
): FriendLotteryStateResponse {
  const levels = [...tables.friend_lottery_levels].sort((a, b) => a.level - b.level);
  const chestTiers = [...tables.friend_lottery_chest_amounts]
    .sort((a, b) => a.id - b.id)
    .map((row) => ({
      level: row.id,
      friendNeed: row.friend_need,
      weights: friendLotteryChestPoolWeights(row),
    }));
  const levelProgress = resolveFriendLotteryProgress(levels, profile.friendExp);
  const chestProgress = resolveFriendChestProgress(
    tables.friend_lottery_chest_amounts,
    player.friendship,
  );
  const currentChest =
    chestTiers.find((entry) => entry.level === chestProgress.level) ?? chestTiers[0];
  return {
    profile: profileView({ ...profile, friendChestLevel: chestProgress.level }, player),
    friendship: player.friendship,
    friendshipCap: FRIENDSHIP_CAP,
    drawCost: FRIEND_LOTTERY_DRAW_COST,
    drawsAvailable: Math.floor(Math.min(player.friendship, FRIENDSHIP_CAP) / FRIEND_LOTTERY_DRAW_COST),
    level: levelProgress.level,
    friendExp: profile.friendExp,
    nextLevelExp: levelProgress.nextLevelExp,
    chestLevel: chestProgress.level,
    chestNeed: currentChest?.friendNeed ?? 0,
    nextChestNeed: chestProgress.nextFriendNeed,
    levels: levels.map((row) => ({ level: row.level, expRequired: row.exp ?? 0 })),
    chestTiers,
  };
}

export async function getFriendLotteryState(
  ctx: AppContext,
  playerId: string,
): Promise<FriendLotteryStateResponse> {
  const config = await loadWp14bConfig(ctx.tables.dir);
  const now = ctx.now();
  return ctx.db.withTransaction(async (tx) => {
    const player = await requirePlayer(tx, playerId, '玩家');
    const profile = await ensureSocialProfile(tx, player, now, config);
    return friendLotteryStateFrom(profile, player, config.tables);
  });
}

export async function drawFriendLottery(
  ctx: AppContext,
  playerId: string,
  request: FriendLotteryDrawRequest,
): Promise<FriendLotteryDrawResponse> {
  const config = await loadWp14bConfig(ctx.tables.dir);
  const now = ctx.now();
  const dateKey = utcDateKey(now);
  return ctx.db.withTransaction(async (tx) => {
    const repos = createRepositories(tx);
    let player = await repos.players.findByIdForUpdate(playerId);
    if (!player) throw appError('NOT_FOUND', '玩家不存在');
    let profile = await ensureSocialProfile(tx, player, now, config);
    const priorClaims = await tx
      .select({ id: p9Wp14bEventClaims.id, slotKey: p9Wp14bEventClaims.slotKey })
      .from(p9Wp14bEventClaims)
      .where(
        and(
          eq(p9Wp14bEventClaims.playerId, playerId),
          eq(p9Wp14bEventClaims.eventKey, 'friend-lottery'),
          eq(p9Wp14bEventClaims.periodKey, dateKey),
        ),
      );
    if (priorClaims.length + request.count > FRIEND_LOTTERY_MAX_DAILY_DRAWS) {
      throw appError('PREREQUISITE_NOT_MET', `友情抽奖每日最多 ${FRIEND_LOTTERY_MAX_DAILY_DRAWS} 次`, {
        used: priorClaims.length,
        limit: FRIEND_LOTTERY_MAX_DAILY_DRAWS,
      });
    }
    const cost = request.count * FRIEND_LOTTERY_DRAW_COST;
    if (player.friendship < cost) {
      throw appError('INSUFFICIENT_RESOURCES', `友情点不足（需要 ${cost}）`, {
        required: cost,
        available: player.friendship,
      });
    }
    await chargeRewards(repos, playerId, [{ type: 'FRIENDSHIP', amount: cost }], now);

    const level = resolveFriendLotteryProgress(config.tables.friend_lottery_levels, profile.friendExp).level;
    const results: FriendLotteryDrawResponse['results'] = [];
    const allRawRewards: Wp14bRawReward[] = [];
    const firstSequence = nextSlotSequence(
      priorClaims.map((row) => row.slotKey),
      'draw:',
    );
    for (let index = 0; index < request.count; index += 1) {
      const seed = ctx.nextSeed();
      const rng = createSeededRng(seed);
      const item: Wp14bFriendLotteryItemRow | null = pickFriendLotteryItem(
        config.tables.friend_lottery_items,
        level,
        rng.next(),
      );
      if (!item) throw appError('INTERNAL_ERROR', `友情奖池 ${level} 级为空`);
      const raw = makeRawReward(item.treasure_type, item.param1, item.param0);
      const rawRewards = [raw];
      const rewards = rawRewardsToRewards(rawRewards);
      allRawRewards.push(raw);
      results.push({
        itemId: item.id,
        level: item.level,
        quality: item.quality,
        treasureType: item.treasure_type,
        ...(item.param0 !== undefined ? { param0: item.param0 } : {}),
        amount: item.param1,
        rawRewards,
        rewards,
      });
      const sequence = firstSequence + index;
      await tx.insert(p9Wp14bEventClaims).values({
        playerId,
        eventKey: 'friend-lottery',
        periodKey: dateKey,
        slotKey: `draw:${sequence}`,
        sourceTable: 'friend_lottery_items',
        rawRewardsJson: JSON.stringify(rawRewards),
        appliedRewardsJson: JSON.stringify(rewards),
        createdAt: now,
      });
    }

    const friendExpGained = request.count * FRIEND_LOTTERY_EXP_PER_DRAW;
    const nextFriendExp = profile.friendExp + friendExpGained;
    const nextLevel = resolveFriendLotteryProgress(config.tables.friend_lottery_levels, nextFriendExp).level;
    const applied = await applyRewards(repos, ctx.tables, playerId, rawRewardsToRewards(allRawRewards), now);
    player = (await readPlayer(tx, playerId)) ?? player;
    if (player.friendship > FRIENDSHIP_CAP) {
      await repos.players.update(playerId, { friendship: FRIENDSHIP_CAP, updatedAt: now });
    }
    const latestPlayer = (await readPlayer(tx, playerId)) ?? player;
    profile = {
      ...profile,
      friendExp: nextFriendExp,
      friendLotteryLevel: nextLevel,
      updatedAt: now,
    };
    await tx
      .update(p9Wp14bSocialProfiles)
      .set({
        friendExp: profile.friendExp,
        friendLotteryLevel: profile.friendLotteryLevel,
        updatedAt: now,
      })
      .where(eq(p9Wp14bSocialProfiles.playerId, playerId));
    await tx
      .insert(p9Wp14bRewardLedger)
      .values({
        playerId,
        claimKey: `friend-lottery:${dateKey}:${firstSequence}`,
        sourceKey: 'friend-lottery',
        rawRewardsJson: JSON.stringify(allRawRewards),
        appliedRewardsJson: JSON.stringify(applied),
        reputationDelta: 0,
        friendExpDelta: friendExpGained,
        createdAt: now,
      })
      .onConflictDoNothing();
    await recordQuestEvent(repos, ctx.tables, playerId, {
      activityId: 18,
      conditionType: 42,
      delta: request.count,
      now,
    });
    const playerState = await settle(repos, ctx.tables, playerId, now);
    return {
      count: request.count,
      cost,
      friendExpGained,
      results,
      profile: profileView(profile, latestPlayer),
      playerState,
    };
  });
}

export async function openFriendLotteryChest(
  ctx: AppContext,
  playerId: string,
): Promise<FriendLotteryChestOpenResponse> {
  const config = await loadWp14bConfig(ctx.tables.dir);
  const now = ctx.now();
  const dateKey = utcDateKey(now);
  return ctx.db.withTransaction(async (tx) => {
    const repos = createRepositories(tx);
    const player = await repos.players.findByIdForUpdate(playerId);
    if (!player) throw appError('NOT_FOUND', '玩家不存在');
    let profile = await ensureSocialProfile(tx, player, now, config);
    const chestRows = config.tables.friend_lottery_chest_amounts;
    const chestProgress = resolveFriendChestProgress(chestRows, player.friendship);
    const tier = chestRows.find((row) => row.id === chestProgress.level);
    if (!tier) throw appError('INTERNAL_ERROR', '友情宝箱配置缺失');
    const cost = tier.friend_need;
    if (player.friendship < cost) {
      throw appError('INSUFFICIENT_RESOURCES', `友情点不足（需要 ${cost}，当前 ${player.friendship}）`, {
        required: cost,
        available: player.friendship,
      });
    }
    await chargeRewards(repos, playerId, [{ type: 'FRIENDSHIP', amount: cost }], now);

    const poolLevel = pickFriendChestPoolLevel(
      tier,
      createSeededRng(ctx.nextSeed()).next(),
    );
    const item = pickFriendLotteryItem(
      config.tables.friend_lottery_items,
      poolLevel,
      createSeededRng(ctx.nextSeed()).next(),
    );
    if (!item) throw appError('INTERNAL_ERROR', `友情奖池 ${poolLevel} 级为空`);
    const raw = makeRawReward(item.treasure_type, item.param1, item.param0);
    const rawRewards = [raw];
    const rewards = rawRewardsToRewards(rawRewards);
    const result: FriendLotteryChestOpenResponse['result'] = {
      itemId: item.id,
      level: item.level,
      quality: item.quality,
      treasureType: item.treasure_type,
      ...(item.param0 !== undefined ? { param0: item.param0 } : {}),
      amount: item.param1,
      rawRewards,
      rewards,
    };
    const applied = await applyRewards(repos, ctx.tables, playerId, rewards, now);

    const priorClaims = await tx
      .select({ id: p9Wp14bEventClaims.id, slotKey: p9Wp14bEventClaims.slotKey })
      .from(p9Wp14bEventClaims)
      .where(
        and(
          eq(p9Wp14bEventClaims.playerId, playerId),
          eq(p9Wp14bEventClaims.eventKey, 'friend-chest'),
          eq(p9Wp14bEventClaims.periodKey, dateKey),
        ),
      );
    const sequence = nextSlotSequence(
      priorClaims.map((row) => row.slotKey),
      'open:',
    );
    await tx.insert(p9Wp14bEventClaims).values({
      playerId,
      eventKey: 'friend-chest',
      periodKey: dateKey,
      slotKey: `open:${sequence}`,
      sourceTable: 'friend_lottery_chest_amounts',
      rawRewardsJson: JSON.stringify(rawRewards),
      appliedRewardsJson: JSON.stringify(applied),
      createdAt: now,
    });
    await tx
      .insert(p9Wp14bRewardLedger)
      .values({
        playerId,
        claimKey: `friend-chest:${dateKey}:${sequence}`,
        sourceKey: 'friend-lottery-chest',
        rawRewardsJson: JSON.stringify(rawRewards),
        appliedRewardsJson: JSON.stringify(applied),
        reputationDelta: 0,
        friendExpDelta: 0,
        createdAt: now,
      })
      .onConflictDoNothing();

    const latestPlayer = (await readPlayer(tx, playerId)) ?? player;
    const nextChestLevel = resolveFriendChestProgress(
      chestRows,
      latestPlayer.friendship,
    ).level;
    profile = {
      ...profile,
      friendChestLevel: nextChestLevel,
      updatedAt: now,
    };
    await tx
      .update(p9Wp14bSocialProfiles)
      .set({ friendChestLevel: nextChestLevel, updatedAt: now })
      .where(eq(p9Wp14bSocialProfiles.playerId, playerId));
    const playerState = await settle(repos, ctx.tables, playerId, now);
    return {
      opened: true,
      tierId: tier.id,
      cost,
      poolLevel,
      result,
      profile: profileView(profile, latestPlayer),
      playerState,
    };
  });
}

/* -------------------------------------------------------------------------- */
/* Chat channels and messages                                                  */
/* -------------------------------------------------------------------------- */

function chatLimits(ctx: AppContext): {
  maxLength: number;
  maxMessagesPerMinute: number;
  minIntervalMs: number;
} {
  const chat = ctx.tables.gameConfig.chat;
  return {
    maxLength: chat.maxLength,
    maxMessagesPerMinute: chat.maxMessagesPerMinute,
    minIntervalMs: chat.minIntervalMs,
  };
}

export async function getChatChannels(ctx: AppContext): Promise<ChatChannelsResponse> {
  const config = await loadWp14bConfig(ctx.tables.dir);
  const channels = CHAT_CHANNEL_RULES.map((rule) => {
    const raw = config.tables.chat_channels.find((entry) => entry.type === rule.typeId);
    const desc =
      rule.key === 'friend'
        ? '好友'
        : rule.key === 'private'
          ? '私聊'
          : rule.key === 'world'
            ? '世界'
            : rule.key === 'system'
              ? '系统'
              : (raw?.desc ?? rule.key);
    const style = raw?.style_u4 ?? raw?.style_u35;
    return {
      key: rule.key,
      typeId: raw?.type ?? rule.typeId,
      desc,
      ...(style !== undefined ? { style } : {}),
      postable: rule.postable,
      readOnly: !rule.postable,
      requiresTarget: rule.requiresTarget,
      requiresFriend: rule.requiresFriend,
    };
  });
  return {
    serverTime: ctx.now(),
    channels,
    emotes: config.tables.emote_codes.map((row) => ({
      id: row.id,
      code: `[emote:${row.id}]`,
      label: row.codeChs,
    })),
    limits: chatLimits(ctx),
  };
}

function mapNewChatRow(row: P9Wp14bChatMessageRow): Wp14bChatMessageView {
  const channel = row.channel as Wp14bChatMessageView['channel'];
  return {
    id: row.id,
    channel,
    senderPlayerId: row.senderId,
    senderName: row.senderName,
    targetPlayerId: row.targetId ?? null,
    content: row.content,
    emoteIds: extractEmoteIds(row.content),
    createdAt: row.createdAt,
  };
}

export async function listChatMessages(
  ctx: AppContext,
  playerId: string,
  query: ChatMessagesQuery,
): Promise<ChatMessagesResponse> {
  const config = await loadWp14bConfig(ctx.tables.dir);
  const now = ctx.now();
  const targetId = query.targetPlayerId ?? null;
  return ctx.db.withTransaction(async (tx) => {
    const self = await requirePlayer(tx, playerId, '玩家');
    await ensureSocialProfile(tx, self, now, config);
    if (query.channel === 'world') {
      const rows = await tx
        .select()
        .from(chatMessages)
        .where(eq(chatMessages.channel, 'world'))
        .orderBy(desc(chatMessages.id))
        .limit(query.limit);
      const messages: Wp14bChatMessageView[] = rows.reverse().map((row) => ({
        id: row.id,
        channel: 'world',
        senderPlayerId: row.senderId,
        senderName: row.senderName,
        targetPlayerId: null,
        content: row.content,
        emoteIds: extractEmoteIds(row.content),
        createdAt: row.createdAt,
      }));
      return { channel: 'world', targetPlayerId: null, messages };
    }
    if (query.channel === 'system') {
      const rows = await tx
        .select()
        .from(p9Wp14bChatMessages)
        .where(eq(p9Wp14bChatMessages.channel, 'system'))
        .orderBy(desc(p9Wp14bChatMessages.id))
        .limit(query.limit);
      return {
        channel: 'system',
        targetPlayerId: null,
        messages: rows.reverse().map(mapNewChatRow),
      };
    }
    if (!targetId) throw appError('VALIDATION_ERROR', '好友/私聊频道必须指定目标玩家');
    if (targetId === self.id) throw appError('VALIDATION_ERROR', '不能选择自己作为私聊目标');
    await requirePlayer(tx, targetId, '目标玩家');
    const flags = await readRelationFlags(tx, self.id, targetId);
    assertNoBlock(flags);
    if (query.channel === 'friend' && !flags.friend) {
      throw appError('FORBIDDEN', '仅互为好友可查看好友频道');
    }
    const rows = await tx
      .select()
      .from(p9Wp14bChatMessages)
      .where(
        and(
          eq(p9Wp14bChatMessages.channel, query.channel),
          or(
            and(
              eq(p9Wp14bChatMessages.senderId, self.id),
              eq(p9Wp14bChatMessages.targetId, targetId),
            ),
            and(
              eq(p9Wp14bChatMessages.senderId, targetId),
              eq(p9Wp14bChatMessages.targetId, self.id),
            ),
          ),
        ),
      )
      .orderBy(desc(p9Wp14bChatMessages.id))
      .limit(query.limit);
    return {
      channel: query.channel,
      targetPlayerId: targetId,
      messages: rows.reverse().map(mapNewChatRow),
    };
  });
}

export async function sendChatMessage(
  ctx: AppContext,
  playerId: string,
  request: ChatSendRequest,
): Promise<ChatSendResponse> {
  const config = await loadWp14bConfig(ctx.tables.dir);
  const rule = resolveChatChannelRule(request.channel);
  if (!rule.postable) throw appError('FORBIDDEN', '系统频道只读，不能发言');
  const limits = chatLimits(ctx);
  const validated = validateChatContent(
    { content: request.content, emoteId: request.emoteId },
    config.tables.emote_codes,
    limits.maxLength,
  );
  if (!validated.ok) throw appError('VALIDATION_ERROR', validated.message);
  const now = ctx.now();

  return ctx.db.withTransaction(async (tx) => {
    const repos = createRepositories(tx);
    const self = await requirePlayer(tx, playerId, '玩家');
    await ensureSocialProfile(tx, self, now, config);
    let target: PlayerRow | null = null;
    if (rule.requiresTarget) {
      if (!request.targetPlayerId) {
        throw appError('VALIDATION_ERROR', `${request.channel} 频道必须指定目标玩家`);
      }
      if (request.targetPlayerId === self.id) {
        throw appError('VALIDATION_ERROR', '不能向自己发送私聊消息');
      }
      target = await requirePlayer(tx, request.targetPlayerId, '目标玩家');
      const flags = await readRelationFlags(tx, self.id, target.id);
      assertNoBlock(flags);
      if (rule.requiresFriend && !flags.friend) {
        throw appError('FORBIDDEN', '仅互为好友可发送好友频道消息');
      }
    }

    const since = now - 60_000;
    const legacyRecent = await tx
      .select({ createdAt: chatMessages.createdAt })
      .from(chatMessages)
      .where(and(eq(chatMessages.senderId, self.id), gte(chatMessages.createdAt, since)));
    const newRecent = await tx
      .select({ createdAt: p9Wp14bChatMessages.createdAt })
      .from(p9Wp14bChatMessages)
      .where(
        and(
          eq(p9Wp14bChatMessages.senderId, self.id),
          gte(p9Wp14bChatMessages.createdAt, since),
        ),
      );
    const timestamps = [...legacyRecent, ...newRecent].map((row) => row.createdAt);
    const lastSentAt = timestamps.length > 0 ? Math.max(...timestamps) : null;
    if (
      timestamps.length >= limits.maxMessagesPerMinute ||
      (lastSentAt !== null && now - lastSentAt < limits.minIntervalMs)
    ) {
      throw appError('RATE_LIMITED', '发言过于频繁，请稍后再试', {
        maxMessagesPerMinute: limits.maxMessagesPerMinute,
        minIntervalMs: limits.minIntervalMs,
      });
    }

    if (request.channel === 'world') {
      const saved = await repos.p5.chat.insertMessage({
        channel: 'world',
        senderId: self.id,
        senderName: self.name,
        content: validated.content,
        createdAt: now,
      });
      return {
        message: {
          id: saved.id,
          channel: 'world',
          senderPlayerId: self.id,
          senderName: self.name,
          targetPlayerId: null,
          content: validated.content,
          emoteIds: validated.emoteIds,
          createdAt: saved.createdAt,
        },
        recentMessagesLastMinute: timestamps.length + 1,
      };
    }
    const saved = first(
      await tx
        .insert(p9Wp14bChatMessages)
        .values({
          channel: request.channel,
          senderId: self.id,
          senderName: self.name,
          targetId: target?.id ?? null,
          content: validated.content,
          emoteIdsJson: JSON.stringify(validated.emoteIds),
          createdAt: now,
        })
        .returning(),
    );
    if (!saved) throw appError('INTERNAL_ERROR', '聊天消息写入失败');
    return {
      message: mapNewChatRow(saved),
      recentMessagesLastMinute: timestamps.length + 1,
    };
  });
}

export async function reportChatMessage(
  ctx: AppContext,
  playerId: string,
  request: ChatReportRequest,
): Promise<ChatReportResponse> {
  if (playerId === request.targetPlayerId) throw appError('VALIDATION_ERROR', '不能举报自己');
  const now = ctx.now();
  return ctx.db.withTransaction(async (tx) => {
    await requirePlayer(tx, playerId, '玩家');
    await requirePlayer(tx, request.targetPlayerId, '被举报玩家');
    if (request.messageId !== undefined) {
      const legacy = first(
        await tx
          .select({ id: chatMessages.id })
          .from(chatMessages)
          .where(eq(chatMessages.id, request.messageId))
          .limit(1),
      );
      const modern = first(
        await tx
          .select({ id: p9Wp14bChatMessages.id })
          .from(p9Wp14bChatMessages)
          .where(eq(p9Wp14bChatMessages.id, request.messageId))
          .limit(1),
      );
      if (!legacy && !modern) throw appError('NOT_FOUND', '被举报消息不存在');
    }
    const inserted = first(
      await tx
        .insert(p9Wp14bChatReports)
        .values({
          reporterId: playerId,
          targetId: request.targetPlayerId,
          messageId: request.messageId ?? null,
          reason: request.reason.trim(),
          createdAt: now,
        })
        .returning({ id: p9Wp14bChatReports.id }),
    );
    if (!inserted) throw appError('INTERNAL_ERROR', '举报记录写入失败');
    return { reportId: inserted.id, status: 'RECORDED' };
  });
}

/* -------------------------------------------------------------------------- */
/* Reward builders                                                             */
/* -------------------------------------------------------------------------- */

function pushRaw(
  out: Wp14bRawReward[],
  treasureType: number | string | undefined,
  amount: number | undefined,
  param0?: number,
): void {
  if (treasureType === undefined || amount === undefined) return;
  if (!Number.isFinite(amount) || amount <= 0) return;
  out.push(makeRawReward(treasureType, amount, param0));
}

function buildSevenDayRewards(
  row: Wp14bTables['seven_days_login_bonuss'][number],
): Wp14bRawReward[] {
  const raw: Wp14bRawReward[] = [];
  pushRaw(raw, row.bonus1_type, row.bonus1_param1, row.bonus1_param0);
  pushRaw(raw, row.bonus2_type, row.bonus2_param1, row.bonus2_param0);
  return raw;
}

function buildNewbieLevelupRewards(
  row: Wp14bTables['newbie_levelup_awards'][number],
): Wp14bRawReward[] {
  const raw: Wp14bRawReward[] = [];
  const firstAmount = row.reward1_param1 ?? row.reward1_param0;
  const secondAmount = row.reward2_param1 ?? row.reward2_param0;
  const thirdAmount = row.reward3_param1 ?? row.reward3_param0;
  pushRaw(raw, row.reward1_type, firstAmount);
  pushRaw(raw, row.reward2_type, secondAmount);
  if (row.reward3_type && row.reward3_type !== "''") {
    pushRaw(raw, row.reward3_type, thirdAmount, row.reward3_param0);
  }
  return raw;
}

function buildLevelRewards(row: Wp14bTables['level_awards'][number]): Wp14bRawReward[] {
  const raw: Wp14bRawReward[] = [];
  pushRaw(raw, 4, row.money);
  pushRaw(raw, 18, row.reputation);
  pushRaw(raw, 5, row.mana);
  pushRaw(raw, 30, row.stone);
  pushRaw(raw, 63, row.high_stone);
  pushRaw(raw, 10, row.enchant_stone);
  return raw;
}

function buildOnlineRewards(
  row: Wp14bTables['online_awards_templates'][number],
): Wp14bRawReward[] {
  const raw: Wp14bRawReward[] = [];
  pushRaw(raw, row.award1_type, row.award1_amout);
  if ((row.award2_type ?? 0) > 1) pushRaw(raw, row.award2_type, row.award2_amout);
  if ((row.award3_type ?? 0) > 1) pushRaw(raw, row.award3_type, row.award3_amout);
  return raw;
}

function buildReturnRewards(row: Wp14bTables['return_gifts'][number]): Wp14bRawReward[] {
  const raw: Wp14bRawReward[] = [];
  pushRaw(raw, row.treasure_type1, row.type1_param1, row.type1_param0);
  pushRaw(raw, row.treasure_type2, row.type2_param1, row.type2_param0);
  return raw;
}

function buildNewbieDayRewards(
  row: Wp14bTables['newbie_days_awards'][number],
): Wp14bRawReward[] {
  const raw: Wp14bRawReward[] = [];
  pushRaw(raw, row.award1_type, row.award1_amount);
  return raw;
}

/* -------------------------------------------------------------------------- */
/* Event claim core                                                            */
/* -------------------------------------------------------------------------- */

interface ClaimMailInput {
  dateKey: string;
  rankingType: number;
  rank: number;
  award: number;
  title: string;
  body: string;
}

interface GrantClaimInput {
  eventKey: string;
  periodKey: string;
  slotKey: string;
  sourceTable: string;
  rawRewards: readonly Wp14bRawReward[];
  message: string;
  mail?: ClaimMailInput;
}

async function grantClaim(
  tx: DbExecutor,
  repos: Repositories,
  ctx: AppContext,
  config: Wp14bConfig,
  player: PlayerRow,
  now: number,
  input: GrantClaimInput,
): Promise<EventClaimResponse> {
  const profile = await ensureSocialProfile(tx, player, now, config);
  const rawRewards = input.rawRewards.map((reward) => ({ ...reward }));
  const applied = rawRewardsToRewards(rawRewards);
  const reputationGained = reputationFromRawRewards(rawRewards);
  const friendExpGained = rawRewards
    .filter((reward) => reward.treasureType === 67)
    .reduce((sum, reward) => sum + reward.amount, 0);

  let claimInserted: { id: number }[];
  try {
    claimInserted = await tx
      .insert(p9Wp14bEventClaims)
      .values({
        playerId: player.id,
        eventKey: input.eventKey,
        periodKey: input.periodKey,
        slotKey: input.slotKey,
        sourceTable: input.sourceTable,
        rawRewardsJson: JSON.stringify(rawRewards),
        appliedRewardsJson: JSON.stringify(applied),
        createdAt: now,
      })
      .onConflictDoNothing()
      .returning({ id: p9Wp14bEventClaims.id });
  } catch (error) {
    if (isUniqueViolation(error)) throw appError('EVENT_ALREADY_CLAIMED', '该奖励已领取');
    throw error;
  }
  if (claimInserted.length === 0) {
    throw appError('EVENT_ALREADY_CLAIMED', '该奖励已领取', {
      eventKey: input.eventKey,
      periodKey: input.periodKey,
      slotKey: input.slotKey,
    });
  }

  let mailId: number | undefined;
  if (input.mail) {
    const insertedMail = await tx
      .insert(p9Wp14bRankMails)
      .values({
        playerId: player.id,
        dateKey: input.mail.dateKey,
        rankingType: input.mail.rankingType,
        rank: input.mail.rank,
        award: input.mail.award,
        title: input.mail.title,
        body: input.mail.body,
        isRead: false,
        createdAt: now,
      })
      .onConflictDoNothing()
      .returning({ id: p9Wp14bRankMails.id });
    mailId = insertedMail[0]?.id;
  }

  await applyRewards(repos, ctx.tables, player.id, applied, now);
  if (applied.some((reward) => reward.type === 'FRIENDSHIP')) {
    const afterApply = await repos.players.findByIdForUpdate(player.id);
    if (afterApply && afterApply.friendship > FRIENDSHIP_CAP) {
      await repos.players.update(player.id, { friendship: FRIENDSHIP_CAP, updatedAt: now });
    }
  }
  const playerAfter = (await readPlayer(tx, player.id)) ?? player;
  const nextFriendExp = profile.friendExp + friendExpGained;
  const level = resolveFriendLotteryProgress(config.tables.friend_lottery_levels, nextFriendExp).level;
  const nextReputation = await addPlayerReputationInTransaction(
    tx,
    player.id,
    reputationGained,
    now,
  );
  const nextProfile: P9Wp14bSocialProfileRow = {
    ...profile,
    reputation: nextReputation,
    friendExp: nextFriendExp,
    friendLotteryLevel: level,
    updatedAt: now,
  };
  await tx
    .update(p9Wp14bSocialProfiles)
    .set({
      friendExp: nextFriendExp,
      friendLotteryLevel: level,
      updatedAt: now,
    })
    .where(eq(p9Wp14bSocialProfiles.playerId, player.id));
  await tx
    .insert(p9Wp14bRewardLedger)
    .values({
      playerId: player.id,
      claimKey: `${input.eventKey}:${input.periodKey}:${input.slotKey}`,
      sourceKey: input.eventKey,
      rawRewardsJson: JSON.stringify(rawRewards),
      appliedRewardsJson: JSON.stringify(applied),
      reputationDelta: reputationGained,
      friendExpDelta: friendExpGained,
      createdAt: now,
    })
    .onConflictDoNothing();

  const playerState = await settle(repos, ctx.tables, player.id, now);
  const settledPlayer = (await readPlayer(tx, player.id)) ?? playerAfter;
  return {
    eventKey: input.eventKey,
    periodKey: input.periodKey,
    slotKey: input.slotKey,
    message: input.message,
    rawRewards,
    rewards: applied,
    reputationGained,
    friendExpGained,
    ...(mailId !== undefined ? { mailId } : {}),
    profile: profileView(nextProfile, settledPlayer),
    playerState,
  };
}

async function hasClaim(
  tx: DbExecutor,
  playerId: string,
  eventKey: string,
  periodKey: string,
  slotKey: string,
): Promise<boolean> {
  const row = first(
    await tx
      .select({ id: p9Wp14bEventClaims.id })
      .from(p9Wp14bEventClaims)
      .where(
        and(
          eq(p9Wp14bEventClaims.playerId, playerId),
          eq(p9Wp14bEventClaims.eventKey, eventKey),
          eq(p9Wp14bEventClaims.periodKey, periodKey),
          eq(p9Wp14bEventClaims.slotKey, slotKey),
        ),
      )
      .limit(1),
  );
  return row !== null;
}

/* -------------------------------------------------------------------------- */
/* Event claims                                                                */
/* -------------------------------------------------------------------------- */

export async function claimSevenDays(
  ctx: AppContext,
  playerId: string,
  request: SevenDaysClaimRequest,
): Promise<EventClaimResponse> {
  const config = await loadWp14bConfig(ctx.tables.dir);
  const now = ctx.now();
  return ctx.db.withTransaction(async (tx) => {
    const repos = createRepositories(tx);
    const player = await requirePlayer(tx, playerId, '玩家');
    const tableName =
      request.variant === 'NEWS' ? 'seven_days_login_bonus_news' : 'seven_days_login_bonuss';
    const rows =
      request.variant === 'NEWS'
        ? config.tables.seven_days_login_bonus_news
        : config.tables.seven_days_login_bonuss;
    const row = rows.find((entry) => entry.idloginday === request.day);
    if (!row) throw appError('EVENT_NOT_FOUND', `未找到七日登录第 ${request.day} 天配置`);
    const unlocked = sevenDayUnlockedDay(player.createdAt, now);
    if (request.day > unlocked) {
      throw appError('PREREQUISITE_NOT_MET', `第 ${request.day} 天奖励尚未解锁（当前第 ${unlocked} 天）`, {
        unlockedDay: unlocked,
      });
    }
    const eventKey = `seven-days:${request.variant}`;
    const periodKey = accountPeriodKey(player.createdAt);
    if (request.day > 1) {
      const prior = await hasClaim(tx, playerId, eventKey, periodKey, `day:${request.day - 1}`);
      if (!prior) throw appError('PREREQUISITE_NOT_MET', '请按顺序先领取前一天奖励');
    }
    return grantClaim(tx, repos, ctx, config, player, now, {
      eventKey,
      periodKey,
      slotKey: `day:${request.day}`,
      sourceTable: tableName,
      rawRewards: buildSevenDayRewards(row),
      message: `七日登录第 ${request.day} 天奖励已领取`,
    });
  });
}

export async function claimNewbie(
  ctx: AppContext,
  playerId: string,
  params: NewbieClaimParams,
  request: NewbieClaimRequest,
): Promise<EventClaimResponse> {
  const config = await loadWp14bConfig(ctx.tables.dir);
  const now = ctx.now();
  return ctx.db.withTransaction(async (tx) => {
    const repos = createRepositories(tx);
    const player = await requirePlayer(tx, playerId, '玩家');
    const elapsedDay = elapsedDayNumber(player.createdAt, now);
    const periodKey = accountPeriodKey(player.createdAt);

    if (params.kind === 'days') {
      if (!request.day) throw appError('VALIDATION_ERROR', 'days 领取必须提供 day');
      const row = config.tables.newbie_days_awards.find((entry) => entry.days === request.day);
      if (!row) throw appError('EVENT_NOT_FOUND', `未找到新手第 ${request.day} 天奖励`);
      if (request.day > Math.min(7, elapsedDay)) {
        throw appError('PREREQUISITE_NOT_MET', `新手第 ${request.day} 天奖励尚未解锁`);
      }
      const eventKey = 'newbie:days';
      if (request.day > 1) {
        const prior = await hasClaim(tx, playerId, eventKey, periodKey, `day:${request.day - 1}`);
        if (!prior) throw appError('PREREQUISITE_NOT_MET', '请按顺序领取新手每日奖励');
      }
      return grantClaim(tx, repos, ctx, config, player, now, {
        eventKey,
        periodKey,
        slotKey: `day:${request.day}`,
        sourceTable: 'newbie_days_awards',
        rawRewards: buildNewbieDayRewards(row),
        message: `新手第 ${request.day} 天奖励已领取`,
      });
    }
    if (params.kind === 'exchange') {
      if (!request.id) throw appError('VALIDATION_ERROR', 'exchange 领取必须提供 id');
      const row = config.tables.newbie_exchange_awards.find((entry) => entry.id === request.id);
      if (!row) throw appError('EVENT_NOT_FOUND', `未找到新手兑换档位 ${request.id}`);
      if (elapsedDay < row.times) {
        throw appError('PREREQUISITE_NOT_MET', `注册第 ${row.times} 天解锁该兑换奖励`);
      }
      const eventKey = 'newbie:exchange';
      const slotKey = `id:${row.id}`;
      return grantClaim(tx, repos, ctx, config, player, now, {
        eventKey,
        periodKey,
        slotKey,
        sourceTable: 'newbie_exchange_awards',
        rawRewards: [makeRawReward(row.treasure_type, row.param1)],
        message: `新手兑换奖励 ${row.id} 已领取`,
      });
    }
    if (params.kind === 'levelup') {
      const threshold = request.id;
      if (!threshold) throw appError('VALIDATION_ERROR', 'levelup 领取必须提供等级 id');
      const row = config.tables.newbie_levelup_awards.find((entry) => entry.level === threshold);
      if (!row) throw appError('EVENT_NOT_FOUND', `未找到新手等级奖励 ${threshold}`);
      if (player.level < row.level) {
        throw appError('PREREQUISITE_NOT_MET', `主公等级达到 ${row.level} 级可领取`);
      }
      return grantClaim(tx, repos, ctx, config, player, now, {
        eventKey: 'newbie:levelup',
        periodKey,
        slotKey: `level:${row.level}`,
        sourceTable: 'newbie_levelup_awards',
        rawRewards: buildNewbieLevelupRewards(row),
        message: `新手 ${row.level} 级成长奖励已领取`,
      });
    }
    if (params.kind === 'general') {
      if (!request.id) throw appError('VALIDATION_ERROR', 'general 领取必须提供 id');
      const row = config.tables.newbie_general_awards.find((entry) => entry.id === request.id);
      if (!row) throw appError('EVENT_NOT_FOUND', `未找到新手神将奖励 ${request.id}`);
      const requiredLevel = row.id * 10;
      if (player.level < requiredLevel) {
        throw appError('PREREQUISITE_NOT_MET', `主公等级达到 ${requiredLevel} 级可领取`);
      }
      return grantClaim(tx, repos, ctx, config, player, now, {
        eventKey: 'newbie:general',
        periodKey,
        slotKey: `id:${row.id}`,
        sourceTable: 'newbie_general_awards',
        rawRewards: [makeRawReward(row.treasure_type, row.param1)],
        message: `新手神将奖励 ${row.id} 已领取`,
      });
    }
    if (player.level < 5) {
      throw appError('PREREQUISITE_NOT_MET', '主公达到 5 级开启强化教学奖励');
    }
    return grantClaim(tx, repos, ctx, config, player, now, {
      eventKey: 'newbie:enchant',
      periodKey,
      slotKey: 'stage:1',
      sourceTable: '_character_newbie_enchant_award',
      rawRewards: [makeRawReward(10, 100), makeRawReward(8, 500)],
      message: '强化教学阶段奖励已领取',
    });
  });
}

export async function claimLevelAward(
  ctx: AppContext,
  playerId: string,
  request: LevelClaimRequest,
): Promise<EventClaimResponse> {
  const config = await loadWp14bConfig(ctx.tables.dir);
  const now = ctx.now();
  return ctx.db.withTransaction(async (tx) => {
    const repos = createRepositories(tx);
    const player = await requirePlayer(tx, playerId, '玩家');
    const row = config.tables.level_awards.find((entry) => entry.level === request.level);
    if (!row) throw appError('EVENT_NOT_FOUND', `未找到等级奖励 ${request.level}`);
    if (player.level < row.level) {
      throw appError('PREREQUISITE_NOT_MET', `主公等级达到 ${row.level} 级可领取`);
    }
    return grantClaim(tx, repos, ctx, config, player, now, {
      eventKey: 'level-awards',
      periodKey: accountPeriodKey(player.createdAt),
      slotKey: `level:${row.level}`,
      sourceTable: 'level_awards',
      rawRewards: buildLevelRewards(row),
      message: `主公 ${row.level} 级奖励已领取`,
    });
  });
}

export async function claimDayAward(
  ctx: AppContext,
  playerId: string,
  request: DayClaimRequest,
): Promise<EventClaimResponse> {
  const config = await loadWp14bConfig(ctx.tables.dir);
  const now = ctx.now();
  return ctx.db.withTransaction(async (tx) => {
    const repos = createRepositories(tx);
    const player = await requirePlayer(tx, playerId, '玩家');
    const rows = config.tables.day_awards.map((entry) => ({
      day: entry.day ?? 1,
      gold: entry.gold,
    }));
    const row = rows.find((entry) => entry.day === request.day);
    if (!row) throw appError('EVENT_NOT_FOUND', `未找到累计登录第 ${request.day} 天奖励`);
    const elapsedDay = elapsedDayNumber(player.createdAt, now);
    if (elapsedDay < row.day) {
      throw appError('PREREQUISITE_NOT_MET', `累计登录第 ${row.day} 天可领取`);
    }
    return grantClaim(tx, repos, ctx, config, player, now, {
      eventKey: 'day-awards',
      periodKey: accountPeriodKey(player.createdAt),
      slotKey: `day:${row.day}`,
      sourceTable: 'day_awards',
      rawRewards: [makeRawReward(7, row.gold)],
      message: `累计登录第 ${row.day} 天奖励已领取`,
    });
  });
}

export async function claimEverydayLogin(
  ctx: AppContext,
  playerId: string,
  request: EverydayLoginClaimRequest,
): Promise<EventClaimResponse> {
  const config = await loadWp14bConfig(ctx.tables.dir);
  const now = ctx.now();
  return ctx.db.withTransaction(async (tx) => {
    const repos = createRepositories(tx);
    const player = await requirePlayer(tx, playerId, '玩家');
    const row = config.tables.everyday_logins.find((entry) => entry.id === request.id);
    if (!row) throw appError('EVENT_NOT_FOUND', `未找到累计登录奖励 ${request.id}`);
    const elapsedDay = elapsedDayNumber(player.createdAt, now);
    if (elapsedDay < row.wave) {
      throw appError('PREREQUISITE_NOT_MET', `累计登录第 ${row.wave} 阶段解锁`);
    }
    return grantClaim(tx, repos, ctx, config, player, now, {
      eventKey: 'everyday-login',
      periodKey: accountPeriodKey(player.createdAt),
      slotKey: `id:${row.id}`,
      sourceTable: 'everyday_logins',
      rawRewards: [makeRawReward(row.idtreasure_type, row.param1)],
      message: `累计登录奖励 ${row.id} 已领取`,
    });
  });
}

export async function claimOnlineAward(
  ctx: AppContext,
  playerId: string,
  request: OnlineClaimRequest,
): Promise<EventClaimResponse> {
  const config = await loadWp14bConfig(ctx.tables.dir);
  const now = ctx.now();
  const dateKey = utcDateKey(now);
  return ctx.db.withTransaction(async (tx) => {
    const repos = createRepositories(tx);
    const player = await requirePlayer(tx, playerId, '玩家');
    const profile = await ensureSocialProfile(tx, player, now, config);
    const row = config.tables.online_awards_templates.find((entry) => entry.id === request.templateId);
    if (!row) throw appError('EVENT_NOT_FOUND', `未找到在线奖励档位 ${request.templateId}`);
    if (profile.onlineSecondsToday < row.time * 60) {
      throw appError('PREREQUISITE_NOT_MET', `今日在线需达到 ${row.time} 分钟`, {
        onlineSeconds: profile.onlineSecondsToday,
        requiredSeconds: row.time * 60,
      });
    }
    return grantClaim(tx, repos, ctx, config, player, now, {
      eventKey: 'online-awards',
      periodKey: dateKey,
      slotKey: `template:${row.id}`,
      sourceTable: 'online_awards_templates',
      rawRewards: buildOnlineRewards(row),
      message: `在线 ${row.time} 分钟奖励已领取`,
    });
  });
}

export async function drawOnlineLottery(
  ctx: AppContext,
  playerId: string,
  request: OnlineLotteryDrawRequest,
): Promise<EventDrawResult> {
  const config = await loadWp14bConfig(ctx.tables.dir);
  const now = ctx.now();
  const dateKey = utcDateKey(now);
  return ctx.db.withTransaction(async (tx) => {
    const repos = createRepositories(tx);
    const player = await requirePlayer(tx, playerId, '玩家');
    const profile = await ensureSocialProfile(tx, player, now, config);
    const eligible = resolveOnlineLotteryTemplates(
      config.tables.online_lottery_templates,
      config.tables.online_lottery_ranks,
      player.level,
      profile.onlineSecondsToday,
    );
    if (eligible.length === 0) {
      throw appError('PREREQUISITE_NOT_MET', '当前等级与在线时长未达到在线抽奖条件');
    }
    const template =
      request.templateId !== undefined
        ? eligible.find((entry) => entry.id === request.templateId)
        : eligible[eligible.length - 1];
    if (!template) {
      throw appError('PREREQUISITE_NOT_MET', `在线抽奖档位 ${request.templateId} 尚未开放`);
    }
    const rank = resolveOnlineLotteryRank(config.tables.online_lottery_ranks, player.level);
    if (!rank) throw appError('PREREQUISITE_NOT_MET', '当前等级段未配置在线抽奖奖池');
    const poolId = template.id * 1000 + rank.id;
    const pool = config.tables.online_lottery_items.filter(
      (item) => item.idonline_lottery === poolId,
    );
    const rng = createSeededRng(ctx.nextSeed());
    const item = pickByChance(pool, rng.next());
    if (!item) throw appError('INTERNAL_ERROR', '在线抽奖奖池为空');
    const rawReward = makeRawReward(item.item_type, item.item_param1 ?? 0, item.item_param0);
    const base = await grantClaim(tx, repos, ctx, config, player, now, {
      eventKey: 'online-lottery',
      periodKey: dateKey,
      slotKey: `template:${template.id}`,
      sourceTable: 'online_lottery_items',
      rawRewards: [rawReward],
      message: `在线抽奖获得 ${rawReward.label} ×${rawReward.amount}`,
    });
    return {
      ...base,
      result: {
        id: item.id,
        label: treasureLabel(item.item_type),
        weight: item.chance,
      },
    };
  });
}

export async function drawWeekendLottery(
  ctx: AppContext,
  playerId: string,
): Promise<EventDrawResult> {
  const config = await loadWp14bConfig(ctx.tables.dir);
  const now = ctx.now();
  if (!isWeekendUtc(now)) {
    throw appError('EVENT_EXPIRED', '周末抽奖仅在周六、周日开放');
  }
  const dateKey = utcDateKey(now);
  return ctx.db.withTransaction(async (tx) => {
    const repos = createRepositories(tx);
    const player = await requirePlayer(tx, playerId, '玩家');
    const rng = createSeededRng(ctx.nextSeed());
    const item = pickByChance(config.tables.weekend_lotterys, rng.next());
    if (!item) throw appError('INTERNAL_ERROR', '周末抽奖奖池为空');
    const rawReward = makeRawReward(item.idtreasure_type, item.param1, item.param0);
    const base = await grantClaim(tx, repos, ctx, config, player, now, {
      eventKey: 'weekend-lottery',
      periodKey: dateKey,
      slotKey: 'draw',
      sourceTable: 'weekend_lotterys',
      rawRewards: [rawReward],
      message: `周末抽奖获得 ${rawReward.label} ×${rawReward.amount}`,
    });
    return {
      ...base,
      result: {
        id: item.id,
        label: treasureLabel(item.idtreasure_type),
        weight: item.chance,
      },
    };
  });
}

export async function claimReturnGift(
  ctx: AppContext,
  playerId: string,
  request: ReturnClaimRequest,
): Promise<EventClaimResponse> {
  const config = await loadWp14bConfig(ctx.tables.dir);
  const now = ctx.now();
  return ctx.db.withTransaction(async (tx) => {
    const repos = createRepositories(tx);
    const player = await repos.players.findByIdForUpdate(playerId);
    if (!player) throw appError('NOT_FOUND', '玩家不存在');
    if (!(await isReturnGiftEligible(tx, player, now))) {
      throw appError(
        'PREREQUISITE_NOT_MET',
        `连续离线满 ${RETURN_MIN_OFFLINE_DAYS} 天后可领取回归礼`,
      );
    }
    const row = config.tables.return_gifts.find((entry) => entry.lv === request.level);
    if (!row) throw appError('EVENT_NOT_FOUND', `未找到回归礼档位 ${request.level}`);
    if (player.level < row.lv) {
      throw appError('PREREQUISITE_NOT_MET', `主公等级达到 ${row.lv} 级可领取回归礼`);
    }
    const rawRewards = buildReturnRewards(row);
    if (rawRewards.length === 0) {
      throw appError('PREREQUISITE_NOT_MET', `回归礼 ${row.lv} 档奖励配置缺失，暂不可领取`);
    }
    return grantClaim(tx, repos, ctx, config, player, now, {
      eventKey: 'return-gift',
      periodKey: accountPeriodKey(player.createdAt),
      slotKey: `level:${row.lv}`,
      sourceTable: 'return_gifts',
      rawRewards,
      message: `老玩家回归礼 ${row.lv} 档已领取`,
    });
  });
}

export async function claimNewYearCheckin(
  ctx: AppContext,
  playerId: string,
  request: NewYearCheckinClaimRequest,
): Promise<EventClaimResponse> {
  const config = await loadWp14bConfig(ctx.tables.dir);
  const now = ctx.now();
  const window = newYearWindow(now);
  if (!window.open) throw appError('EVENT_EXPIRED', '新年签到活动当前未开放');
  return ctx.db.withTransaction(async (tx) => {
    const repos = createRepositories(tx);
    const player = await requirePlayer(tx, playerId, '玩家');
    const row = config.tables.newyear_checkins.find((entry) => entry.idrank === request.rank);
    if (!row) throw appError('EVENT_NOT_FOUND', `未找到新年签到档位 ${request.rank}`);
    if (request.rank > window.elapsedDay) {
      throw appError('PREREQUISITE_NOT_MET', `新年签到第 ${request.rank} 档尚未解锁`);
    }
    const awards = config.tables.newyear_checkin_awards
      .filter((entry) => entry.idrank === request.rank)
      .map((entry) => makeRawReward(entry.treasure_type, entry.param1, entry.param0));
    return grantClaim(tx, repos, ctx, config, player, now, {
      eventKey: 'newyear-checkin',
      periodKey: window.periodKey,
      slotKey: `rank:${request.rank}`,
      sourceTable: 'newyear_checkin_awards',
      rawRewards: awards,
      message: `新年签到第 ${request.rank} 档奖励已领取`,
    });
  });
}

export async function claimNewYearReturn(
  ctx: AppContext,
  playerId: string,
  request: NewYearReturnClaimRequest,
): Promise<EventClaimResponse> {
  const config = await loadWp14bConfig(ctx.tables.dir);
  const now = ctx.now();
  const window = newYearWindow(now);
  if (!window.open) throw appError('EVENT_EXPIRED', '新年回流活动当前未开放');
  return ctx.db.withTransaction(async (tx) => {
    const repos = createRepositories(tx);
    const player = await requirePlayer(tx, playerId, '玩家');
    if (!(await isReturnGiftEligible(tx, player, now))) {
      throw appError(
        'PREREQUISITE_NOT_MET',
        `连续离线满 ${RETURN_MIN_OFFLINE_DAYS} 天后可领取新年回流礼`,
      );
    }
    const row = config.tables.newyear_return_gifts.find((entry) => entry.id === request.id);
    if (!row) throw appError('EVENT_NOT_FOUND', `未找到新年回流礼 ${request.id}`);
    if (window.elapsedDay < row.id) {
      throw appError('PREREQUISITE_NOT_MET', `新年活动第 ${row.id} 天解锁该档位`);
    }
    return grantClaim(tx, repos, ctx, config, player, now, {
      eventKey: 'newyear-return-gift',
      periodKey: window.periodKey,
      slotKey: `id:${row.id}`,
      sourceTable: 'newyear_return_gifts',
      rawRewards: [makeRawReward(row.treasure_type, row.param1, row.param0)],
      message: `新年回流礼 ${row.id} 档已领取`,
    });
  });
}

export async function claimRegisterAward(
  ctx: AppContext,
  playerId: string,
  request: RegisterClaimRequest,
): Promise<EventClaimResponse> {
  const config = await loadWp14bConfig(ctx.tables.dir);
  const now = ctx.now();
  return ctx.db.withTransaction(async (tx) => {
    const repos = createRepositories(tx);
    const player = await requirePlayer(tx, playerId, '玩家');
    const rows = resolveRegisterTrackRows(config.tables, request.track);
    const elapsedDay = elapsedDayNumber(player.createdAt, now);
    const activeRow = resolveRegisterWindow(rows, elapsedDay);
    const requestedRow = rows.find((entry) => entry.id === request.awardId);
    if (!requestedRow) throw appError('EVENT_NOT_FOUND', `未找到注册活动档位 ${request.awardId}`);
    if (!activeRow || activeRow.id !== requestedRow.id) {
      throw appError('EVENT_EXPIRED', '该注册奖励不在当前领取窗口');
    }
    const templates =
      request.track === 'NEWS'
        ? config.tables.register_award_new_templates
        : config.tables.register_award_templates;
    const template = selectRegisterAwardTemplate(templates, requestedRow);
    if (!template) throw appError('EVENT_NOT_FOUND', '该注册档位未配置可领取奖励');
    return grantClaim(tx, repos, ctx, config, player, now, {
      eventKey: `register:${request.track}`,
      periodKey: accountPeriodKey(player.createdAt),
      slotKey: `award:${requestedRow.id}`,
      sourceTable:
        request.track === 'NEWS'
          ? 'register_award_new_templates'
          : 'register_award_templates',
      rawRewards: [makeRawReward(template.treasure_type, template.param1, template.param0)],
      message: `注册活动档位 ${requestedRow.id} 奖励已领取`,
    });
  });
}

export async function claimCheckinAward(
  ctx: AppContext,
  playerId: string,
  request: CheckinClaimRequest,
): Promise<EventClaimResponse> {
  const config = await loadWp14bConfig(ctx.tables.dir);
  const now = ctx.now();
  return ctx.db.withTransaction(async (tx) => {
    const repos = createRepositories(tx);
    const player = await requirePlayer(tx, playerId, '玩家');
    const profile = await ensureSocialProfile(tx, player, now, config);
    const rows =
      request.track === 'CYCLE'
        ? config.tables.checkin_awards
        : config.tables.checkin_award_onces;
    const row = rows.find((entry) => entry.day === request.day);
    if (!row) throw appError('EVENT_NOT_FOUND', `未找到签到奖励第 ${request.day} 天`);
    const reached =
      request.track === 'CYCLE'
        ? player.checkinStreak
        : Math.max(profile.totalCheckins, player.checkinStreak);
    if (reached < request.day) {
      throw appError('PREREQUISITE_NOT_MET', `累计签到达到 ${request.day} 天可领取`, {
        reached,
        required: request.day,
      });
    }
    return grantClaim(tx, repos, ctx, config, player, now, {
      eventKey: `checkin:${request.track}`,
      periodKey: accountPeriodKey(player.createdAt),
      slotKey: `day:${request.day}`,
      sourceTable: request.track === 'CYCLE' ? 'checkin_awards' : 'checkin_award_onces',
      rawRewards: [makeRawReward(row.treasure_type, row.param1, row.param0)],
      message: `签到奖励第 ${request.day} 天已领取`,
    });
  });
}

/* -------------------------------------------------------------------------- */
/* Daily ranking                                                               */
/* -------------------------------------------------------------------------- */

interface PlayerRankingSnapshot {
  player: PlayerRow;
  totalHeroLevels: number;
  campaignClears: number;
  pvpRank: number | null;
  guildLevel: number;
  guildReputation: number;
}

async function loadRankingSnapshots(tx: DbExecutor): Promise<PlayerRankingSnapshot[]> {
  const [allPlayers, heroRows, campaignRows, arenaRows, guildMemberRows, guildRows] = await Promise.all([
    tx.select().from(players),
    tx.select({ playerId: playerHeroes.playerId, level: playerHeroes.level }).from(playerHeroes),
    tx.select({ playerId: playerCampaign.playerId, clears: playerCampaign.clears }).from(playerCampaign),
    tx.select({ playerId: arenaRankings.playerId, rank: arenaRankings.rank }).from(arenaRankings),
    tx
      .select({ playerId: p9Wp13GuildMembers.playerId, guildId: p9Wp13GuildMembers.guildId })
      .from(p9Wp13GuildMembers),
    tx
      .select({ id: p9Wp13Guilds.id, level: p9Wp13Guilds.level, reputation: p9Wp13Guilds.reputation })
      .from(p9Wp13Guilds),
  ]);
  const guildById = new Map(guildRows.map((row) => [row.id, row]));
  const guildByPlayer = new Map<string, { level: number; reputation: number }>();
  for (const member of guildMemberRows) {
    const guild = guildById.get(member.guildId);
    if (guild) guildByPlayer.set(member.playerId, guild);
  }
  const heroTotals = new Map<string, number>();
  for (const row of heroRows) {
    heroTotals.set(row.playerId, (heroTotals.get(row.playerId) ?? 0) + row.level);
  }
  const clears = new Map<string, number>();
  for (const row of campaignRows) {
    clears.set(row.playerId, (clears.get(row.playerId) ?? 0) + Math.max(0, row.clears));
  }
  const arenaRanks = new Map(arenaRows.map((row) => [row.playerId, row.rank]));
  return allPlayers.map((player) => ({
    player,
    totalHeroLevels: heroTotals.get(player.id) ?? 0,
    campaignClears: clears.get(player.id) ?? 0,
    pvpRank: arenaRanks.get(player.id) ?? null,
    guildLevel: guildByPlayer.get(player.id)?.level ?? 0,
    guildReputation: guildByPlayer.get(player.id)?.reputation ?? 0,
  }));
}

function rankingMetrics(snapshot: PlayerRankingSnapshot): Parameters<typeof resolveRankingScore>[1] {
  const player = snapshot.player;
  return {
    level: player.level,
    exp: player.exp,
    campaignClears: snapshot.campaignClears,
    totalHeroLevels: snapshot.totalHeroLevels,
    pvpRank: snapshot.pvpRank,
    pvpPower: player.combatPower,
    guildLevel: snapshot.guildLevel,
    guildReputation: snapshot.guildReputation,
    copper: player.copper,
    gold: player.gold,
    spirit: player.spirit,
    friendship: player.friendship,
    combatPower: player.combatPower,
  };
}

async function computeRankingEntries(
  tx: DbExecutor,
  config: Wp14bConfig,
  player: PlayerRow,
  now: number,
  claimedKeys: ReadonlySet<string>,
): Promise<Wp14bRankingEntry[]> {
  const snapshots = await loadRankingSnapshots(tx);
  if (!snapshots.some((entry) => entry.player.id === player.id)) {
    snapshots.push({
      player,
      totalHeroLevels: 0,
      campaignClears: 0,
      pvpRank: null,
      guildLevel: 0,
      guildReputation: 0,
    });
  }
  const weekIndex = serverWeekIndex(player.createdAt, now);
  const dateKey = utcDateKey(now);
  const entries: Wp14bRankingEntry[] = [];
  for (let rankingType = 1; rankingType <= 13; rankingType += 1) {
    const requirementRow = resolveDailyRankingRequirement(
      config.tables.daily_ranking_requirements,
      rankingType,
      weekIndex,
    );
    const scored = snapshots.map((snapshot) => ({
      playerId: snapshot.player.id,
      score: resolveRankingScore(rankingType, rankingMetrics(snapshot)),
    }));
    const ranked = rankPlayersByScore(scored);
    const mine = ranked.find((entry) => entry.playerId === player.id);
    const score = mine?.score ?? 0;
    const rank = mine?.rank ?? null;
    const award = resolveDailyRankingAward(config.tables.daily_ranking_awards, rank);
    const claimed = claimedKeys.has(`daily-ranking|${dateKey}|type:${rankingType}`);
    const available = requirementRow !== null;
    const claimable =
      available &&
      !claimed &&
      mine !== undefined &&
      rank !== null &&
      award !== null &&
      score >= (requirementRow?.requirement ?? 0);
    let reason: string | undefined;
    if (!available) reason = `开服周 ${weekIndex} 未开放该榜单`;
    else if (claimed) reason = '今日已领取';
    else if (mine === undefined) reason = '未参与榜单';
    else if (score < (requirementRow?.requirement ?? 0)) {
      reason = `未达到门槛 ${requirementRow?.requirement ?? 0}`;
    } else if (rank === null || award === null) reason = '未进入前 20 名奖励区';
    entries.push({
      rankingType,
      name: requirementRow?.name ?? `榜单 ${rankingType}`,
      requirementId: requirementRow?.id ?? 0,
      requirement: requirementRow?.requirement ?? 0,
      score,
      rank,
      award,
      available,
      claimable,
      claimed,
      ...(reason !== undefined ? { reason } : {}),
    });
  }
  return entries;
}

export async function claimDailyRanking(
  ctx: AppContext,
  playerId: string,
  request: DailyRankingClaimRequest,
): Promise<EventClaimResponse> {
  const config = await loadWp14bConfig(ctx.tables.dir);
  const now = ctx.now();
  const dateKey = utcDateKey(now);
  return ctx.db.withTransaction(async (tx) => {
    const repos = createRepositories(tx);
    const player = await requirePlayer(tx, playerId, '玩家');
    await ensureSocialProfile(tx, player, now, config);
    const claimRows = await tx
      .select({
        eventKey: p9Wp14bEventClaims.eventKey,
        periodKey: p9Wp14bEventClaims.periodKey,
        slotKey: p9Wp14bEventClaims.slotKey,
      })
      .from(p9Wp14bEventClaims)
      .where(eq(p9Wp14bEventClaims.playerId, playerId));
    const claimedKeys = new Set(
      claimRows.map((row) => `${row.eventKey}|${row.periodKey}|${row.slotKey}`),
    );
    const entries = await computeRankingEntries(tx, config, player, now, claimedKeys);
    const entry = entries.find((item) => item.rankingType === request.rankingType);
    if (!entry) throw appError('EVENT_NOT_FOUND', `未知排行类型 ${request.rankingType}`);
    if (!entry.available) {
      throw appError('PREREQUISITE_NOT_MET', entry.reason ?? '本周未开放该排行');
    }
    if (entry.claimed) throw appError('EVENT_ALREADY_CLAIMED', '今日该排行奖励已领取');
    if (!entry.claimable || entry.rank === null || entry.award === null) {
      throw appError('PREREQUISITE_NOT_MET', entry.reason ?? '未满足每日排行领取条件');
    }
    const rawRewards = [makeRawReward(18, entry.award)];
    return grantClaim(tx, repos, ctx, config, player, now, {
      eventKey: 'daily-ranking',
      periodKey: dateKey,
      slotKey: `type:${entry.rankingType}`,
      sourceTable: 'daily_ranking_awards',
      rawRewards,
      message: `每日排行「${entry.name}」第 ${entry.rank} 名奖励已结算并发送邮件`,
      mail: {
        dateKey,
        rankingType: entry.rankingType,
        rank: entry.rank,
        award: entry.award,
        title: `每日排行结算 · ${entry.name}`,
        body: `今日排名第 ${entry.rank} 名，获得声望 ${entry.award}。`,
      },
    });
  });
}

/* -------------------------------------------------------------------------- */
/* Event state and non-paid bonus actions                                      */
/* -------------------------------------------------------------------------- */

export async function getEventState(
  ctx: AppContext,
  playerId: string,
): Promise<EventStateResponse> {
  const config = await loadWp14bConfig(ctx.tables.dir);
  const now = ctx.now();
  const windows = resolveEventWindows(config.tables, now);
  const calendars = resolveCalendarEvents(config.tables, now);
  const multipliers = resolveEventMultipliers(config.tables, now);
  const dateKey = utcDateKey(now);
  const weekday = utcWeekday(now);
  return ctx.db.withTransaction(async (tx) => {
    const player = await requirePlayer(tx, playerId, '玩家');
    const profile = await ensureSocialProfile(tx, player, now, config);
    const claimRows = await tx
      .select({
        eventKey: p9Wp14bEventClaims.eventKey,
        periodKey: p9Wp14bEventClaims.periodKey,
        slotKey: p9Wp14bEventClaims.slotKey,
      })
      .from(p9Wp14bEventClaims)
      .where(eq(p9Wp14bEventClaims.playerId, playerId));
    const claimedKeys = new Set(
      claimRows.map((row) => `${row.eventKey}|${row.periodKey}|${row.slotKey}`),
    );
    const isClaimed = (eventKey: string, periodKey: string, slotKey: string) =>
      claimedKeys.has(`${eventKey}|${periodKey}|${slotKey}`);
    const offers: Wp14bEventOffer[] = [];
    const addOffer = (offer: Wp14bEventOffer) => offers.push(offer);
    const elapsedDay = elapsedDayNumber(player.createdAt, now);
    const weekIndex = serverWeekIndex(player.createdAt, now);
    const accountKey = accountPeriodKey(player.createdAt);
    const newYear = newYearWindow(now);
    const returnEligible = await isReturnGiftEligible(tx, player, now);

    const sevenUnlocked = sevenDayUnlockedDay(player.createdAt, now);
    for (const variant of ['STANDARD', 'NEWS'] as const) {
      const rows =
        variant === 'NEWS'
          ? config.tables.seven_days_login_bonus_news
          : config.tables.seven_days_login_bonuss;
      const eventKey = `seven-days:${variant}`;
      const sorted = [...rows].sort((a, b) => a.idloginday - b.idloginday);
      for (const row of sorted) {
        const claimed = isClaimed(eventKey, accountKey, `day:${row.idloginday}`);
        const priorClaimed =
          row.idloginday === 1 ||
          isClaimed(eventKey, accountKey, `day:${row.idloginday - 1}`);
        const unlocked = row.idloginday <= sevenUnlocked;
        const claimable = !claimed && unlocked && priorClaimed;
        addOffer({
          eventKey,
          title: `七日登录 · ${variant === 'NEWS' ? '新版' : '标准'}第${row.idloginday}天`,
          description: `账号第 ${row.idloginday} 天解锁`,
          periodKey: accountKey,
          slotKey: `day:${row.idloginday}`,
          claimable,
          claimed,
          ...(!unlocked
            ? { reason: '尚未解锁' }
            : !priorClaimed
              ? { reason: '请先领取前一天' }
              : {}),
          rawRewards: buildSevenDayRewards(row),
        });
      }
    }

    for (const row of config.tables.newbie_days_awards) {
      const eventKey = 'newbie:days';
      const claimed = isClaimed(eventKey, accountKey, `day:${row.days}`);
      const priorClaimed = row.days === 1 || isClaimed(eventKey, accountKey, `day:${row.days - 1}`);
      const unlocked = row.days <= Math.min(7, elapsedDay);
      addOffer({
        eventKey,
        title: `新手目标 · 第${row.days}天`,
        description: '新手七日成长目标奖励',
        periodKey: accountKey,
        slotKey: `day:${row.days}`,
        claimable: !claimed && unlocked && priorClaimed,
        claimed,
        ...(!unlocked ? { reason: '尚未解锁' } : !priorClaimed ? { reason: '请先领取前一天' } : {}),
        rawRewards: buildNewbieDayRewards(row),
      });
    }
    for (const row of config.tables.newbie_exchange_awards) {
      const eventKey = 'newbie:exchange';
      const claimed = isClaimed(eventKey, accountKey, `id:${row.id}`);
      const unlocked = elapsedDay >= row.times;
      addOffer({
        eventKey,
        title: `新手兑换 · ${row.id}档`,
        description: `注册第 ${row.times} 天解锁`,
        periodKey: accountKey,
        slotKey: `id:${row.id}`,
        claimable: !claimed && unlocked,
        claimed,
        ...(!unlocked ? { reason: '尚未解锁' } : {}),
        rawRewards: [makeRawReward(row.treasure_type, row.param1)],
      });
    }
    for (const row of config.tables.newbie_levelup_awards) {
      const eventKey = 'newbie:levelup';
      const claimed = isClaimed(eventKey, accountKey, `level:${row.level}`);
      const unlocked = player.level >= row.level;
      addOffer({
        eventKey,
        title: `新手成长 · Lv.${row.level}`,
        description: row.desc ?? `主公 ${row.level} 级奖励`,
        periodKey: accountKey,
        slotKey: `level:${row.level}`,
        claimable: !claimed && unlocked,
        claimed,
        ...(!unlocked ? { reason: `需主公 Lv.${row.level}` } : {}),
        rawRewards: buildNewbieLevelupRewards(row),
      });
    }
    for (const row of config.tables.newbie_general_awards) {
      const eventKey = 'newbie:general';
      const claimed = isClaimed(eventKey, accountKey, `id:${row.id}`);
      const unlocked = player.level >= row.id * 10;
      addOffer({
        eventKey,
        title: `新手神将 · ${row.id}档`,
        description: `主公 ${row.id * 10} 级解锁`,
        periodKey: accountKey,
        slotKey: `id:${row.id}`,
        claimable: !claimed && unlocked,
        claimed,
        ...(!unlocked ? { reason: `需主公 Lv.${row.id * 10}` } : {}),
        rawRewards: [makeRawReward(row.treasure_type, row.param1)],
      });
    }
    {
      const eventKey = 'newbie:enchant';
      const claimed = isClaimed(eventKey, accountKey, 'stage:1');
      const unlocked = player.level >= 5;
      addOffer({
        eventKey,
        title: '强化教学奖励',
        description: '角色状态 _character_newbie_enchant_award',
        periodKey: accountKey,
        slotKey: 'stage:1',
        claimable: !claimed && unlocked,
        claimed,
        ...(!unlocked ? { reason: '需主公 Lv.5' } : {}),
        rawRewards: [makeRawReward(10, 100), makeRawReward(8, 500)],
      });
    }
    for (const row of config.tables.level_awards) {
      const eventKey = 'level-awards';
      const claimed = isClaimed(eventKey, accountKey, `level:${row.level}`);
      const unlocked = player.level >= row.level;
      addOffer({
        eventKey,
        title: `主公等级礼 · Lv.${row.level}`,
        description: `达到 ${row.level} 级领取`,
        periodKey: accountKey,
        slotKey: `level:${row.level}`,
        claimable: !claimed && unlocked,
        claimed,
        ...(!unlocked ? { reason: `需主公 Lv.${row.level}` } : {}),
        rawRewards: buildLevelRewards(row),
      });
    }
    for (const row of config.tables.day_awards) {
      const day = row.day ?? 1;
      const eventKey = 'day-awards';
      const claimed = isClaimed(eventKey, accountKey, `day:${day}`);
      const unlocked = elapsedDay >= day;
      addOffer({
        eventKey,
        title: `累计登录第 ${day} 天`,
        description: '累计登录金币奖励',
        periodKey: accountKey,
        slotKey: `day:${day}`,
        claimable: !claimed && unlocked,
        claimed,
        ...(!unlocked ? { reason: `累计登录第 ${day} 天解锁` } : {}),
        rawRewards: [makeRawReward(7, row.gold)],
      });
    }
    const everydayRows = [...config.tables.everyday_logins]
      .filter((row) => elapsedDay >= row.wave)
      .slice(0, 16);
    for (const row of everydayRows) {
      const eventKey = 'everyday-login';
      const claimed = isClaimed(eventKey, accountKey, `id:${row.id}`);
      addOffer({
        eventKey,
        title: `累计登录阶段 ${row.wave}`,
        description: `第 ${row.id} 档每日登录奖励`,
        periodKey: accountKey,
        slotKey: `id:${row.id}`,
        claimable: !claimed,
        claimed,
        rawRewards: [makeRawReward(row.idtreasure_type, row.param1)],
      });
    }
    for (const row of config.tables.online_awards_templates) {
      const eventKey = 'online-awards';
      const claimed = isClaimed(eventKey, dateKey, `template:${row.id}`);
      const unlocked = profile.onlineSecondsToday >= row.time * 60;
      addOffer({
        eventKey,
        title: `在线 ${row.time} 分钟`,
        description: '今日在线时长奖励',
        periodKey: dateKey,
        slotKey: `template:${row.id}`,
        claimable: !claimed && unlocked,
        claimed,
        ...(!unlocked ? { reason: `需在线 ${row.time} 分钟` } : {}),
        rawRewards: buildOnlineRewards(row),
      });
    }
    const eligibleLotteryTemplates = resolveOnlineLotteryTemplates(
      config.tables.online_lottery_templates,
      config.tables.online_lottery_ranks,
      player.level,
      profile.onlineSecondsToday,
    );
    const onlineRank = resolveOnlineLotteryRank(config.tables.online_lottery_ranks, player.level);
    for (const template of eligibleLotteryTemplates) {
      const eventKey = 'online-lottery';
      const claimed = isClaimed(eventKey, dateKey, `template:${template.id}`);
      const poolId = template.id * 1000 + (onlineRank?.id ?? 0);
      const firstItem = config.tables.online_lottery_items.find(
        (item) => item.idonline_lottery === poolId,
      );
      addOffer({
        eventKey,
        title: `在线抽奖 · ${template.id}档`,
        description: `在线 ${Math.round(template.time / 60)} 分钟 + 等级段开放`,
        periodKey: dateKey,
        slotKey: `template:${template.id}`,
        claimable: !claimed,
        claimed,
        rawRewards: firstItem
          ? [makeRawReward(firstItem.item_type, firstItem.item_param1 ?? 0, firstItem.item_param0)]
          : [],
      });
    }
    {
      const eventKey = 'weekend-lottery';
      const claimed = isClaimed(eventKey, dateKey, 'draw');
      const open = isWeekendUtc(now);
      addOffer({
        eventKey,
        title: '周末抽奖',
        description: '周六、周日每日一次免费抽奖',
        periodKey: dateKey,
        slotKey: 'draw',
        claimable: !claimed && open,
        claimed,
        ...(!open ? { reason: '仅周末开放' } : {}),
        rawRewards: [],
      });
    }
    for (const row of config.tables.return_gifts) {
      const eventKey = 'return-gift';
      const claimed = isClaimed(eventKey, accountKey, `level:${row.lv}`);
      const unlocked = player.level >= row.lv;
      const rawRewards = buildReturnRewards(row);
      const configured = rawRewards.length > 0;
      addOffer({
        eventKey,
        title: `老玩家回归礼 · Lv.${row.lv}`,
        description: `连续离线满 ${RETURN_MIN_OFFLINE_DAYS} 天后可领取`,
        periodKey: accountKey,
        slotKey: `level:${row.lv}`,
        claimable: !claimed && returnEligible && unlocked && configured,
        claimed,
        ...(!configured
          ? { reason: '奖励配置缺失，暂不可领取' }
          : !returnEligible
            ? { reason: `需连续离线满 ${RETURN_MIN_OFFLINE_DAYS} 天` }
            : !unlocked
              ? { reason: `需主公 Lv.${row.lv}` }
              : {}),
        rawRewards,
      });
    }
    for (const row of config.tables.newyear_checkins) {
      const eventKey = 'newyear-checkin';
      const claimed = isClaimed(eventKey, newYear.periodKey, `rank:${row.idrank}`);
      const unlocked = newYear.open && row.idrank <= newYear.elapsedDay;
      addOffer({
        eventKey,
        title: `新年签到 · 第${row.idrank}档`,
        description: '12/20–01/09 每日解锁一档',
        periodKey: newYear.periodKey,
        slotKey: `rank:${row.idrank}`,
        claimable: !claimed && unlocked,
        claimed,
        ...(!newYear.open ? { reason: '新年活动未开放' } : !unlocked ? { reason: '档位尚未解锁' } : {}),
        rawRewards: config.tables.newyear_checkin_awards
          .filter((entry) => entry.idrank === row.idrank)
          .map((entry) => makeRawReward(entry.treasure_type, entry.param1, entry.param0)),
      });
    }
    for (const row of config.tables.newyear_return_gifts) {
      const eventKey = 'newyear-return-gift';
      const claimed = isClaimed(eventKey, newYear.periodKey, `id:${row.id}`);
      const eligible = newYear.open && returnEligible;
      const unlocked = row.id <= newYear.elapsedDay;
      addOffer({
        eventKey,
        title: `新年回流礼 · ${row.id}档`,
        description: '新年活动回流玩家专属',
        periodKey: newYear.periodKey,
        slotKey: `id:${row.id}`,
        claimable: !claimed && eligible && unlocked,
        claimed,
        ...(!eligible ? { reason: '活动未开放或未满足回流条件' } : !unlocked ? { reason: '档位尚未解锁' } : {}),
        rawRewards: [makeRawReward(row.treasure_type, row.param1, row.param0)],
      });
    }
    for (const track of ['STANDARD', 'NEWS'] as const) {
      const active = resolveRegisterWindow(resolveRegisterTrackRows(config.tables, track), elapsedDay);
      if (!active) continue;
      const templates =
        track === 'NEWS'
          ? config.tables.register_award_new_templates
          : config.tables.register_award_templates;
      const template = selectRegisterAwardTemplate(templates, active);
      const eventKey = `register:${track}`;
      const claimed = isClaimed(eventKey, accountKey, `award:${active.id}`);
      addOffer({
        eventKey,
        title: `注册好礼 · ${track === 'NEWS' ? '新版' : '标准'}第${active.id}档`,
        description: `当前注册日窗口 ${active.startday}–${active.startday + active.days - 1}`,
        periodKey: accountKey,
        slotKey: `award:${active.id}`,
        claimable: !claimed && template !== null,
        claimed,
        ...(template === null ? { reason: '未配置奖励模板' } : {}),
        rawRewards: template
          ? [makeRawReward(template.treasure_type, template.param1, template.param0)]
          : [],
      });
    }
    for (const track of ['CYCLE', 'ONCE'] as const) {
      const rows =
        track === 'CYCLE'
          ? config.tables.checkin_awards
          : config.tables.checkin_award_onces;
      const reached =
        track === 'CYCLE'
          ? player.checkinStreak
          : Math.max(profile.totalCheckins, player.checkinStreak);
      const visible = rows.filter((row) => row.day <= reached).slice(-16);
      for (const row of visible) {
        const eventKey = `checkin:${track}`;
        const claimed = isClaimed(eventKey, accountKey, `day:${row.day}`);
        addOffer({
          eventKey,
          title: track === 'CYCLE' ? `连签奖励 · 第${row.day}天` : `累计签到 · 第${row.day}天`,
          description: `累计签到达标奖励`,
          periodKey: accountKey,
          slotKey: `day:${row.day}`,
          claimable: !claimed,
          claimed,
          rawRewards: [makeRawReward(row.treasure_type, row.param1, row.param0)],
        });
      }
    }
    {
      const eventKey = 'gold-lottery';
      const totalConsumed = await getPlayerConsumeTotalInTx(tx, playerId, ctx.db.dialect);
      const progress = resolveGoldConsumeLotteryProgress(totalConsumed);
      const claimedCount = claimRows.filter(
        (row) => row.eventKey === eventKey && row.periodKey === accountKey,
      ).length;
      const remaining = Math.max(0, progress.earned - claimedCount);
      const exhausted = progress.earned > 0 && remaining === 0;
      addOffer({
        eventKey,
        title: remaining > 0 ? `金币抽奖 · 可领 ${remaining} 次` : '金币抽奖',
        description:
          `累计消费 ${totalConsumed} 元宝 · 已领取 ${claimedCount}/${progress.earned} 次` +
          (remaining > 0 ? '' : ` · 下一档还需 ${progress.remainingToNext} 元宝`),
        periodKey: accountKey,
        slotKey: `draw:${remaining > 0 ? claimedCount + 1 : Math.max(1, claimedCount)}`,
        claimable: remaining > 0,
        claimed: exhausted,
        ...(remaining === 0 && !exhausted
          ? { reason: `累计消费满 ${progress.nextThreshold} 元宝可抽 1 次` }
          : {}),
        rawRewards: [],
      });
    }
    const rankings = await computeRankingEntries(tx, config, player, now, claimedKeys);
    return {
      serverTime: now,
      dateKey,
      weekday,
      weekIndex,
      elapsedDays: accountAgeDays(player.createdAt, now),
      windows,
      calendars,
      multipliers,
      profile: profileView(profile, player),
      offers,
      rankings,
    };
  });
}

async function grantGoldLottery(
  ctx: AppContext,
  playerId: string,
): Promise<EventClaimResponse> {
  const config = await loadWp14bConfig(ctx.tables.dir);
  const p97Config = await loadP97MonetizationConfig(ctx.tables.dir);
  const now = ctx.now();
  return ctx.db.withTransaction(async (tx) => {
    const repos = createRepositories(tx);
    const player = await repos.players.findByIdForUpdate(playerId);
    if (!player) throw appError('NOT_FOUND', '玩家不存在');
    await ensureSocialProfile(tx, player, now, config);
    const accountKey = accountPeriodKey(player.createdAt);
    const totalConsumed = await getPlayerConsumeTotalInTx(tx, playerId, ctx.db.dialect);
    const progress = resolveGoldConsumeLotteryProgress(totalConsumed);
    const claimedRows = await tx
      .select({ id: p9Wp14bEventClaims.id, slotKey: p9Wp14bEventClaims.slotKey })
      .from(p9Wp14bEventClaims)
      .where(
        and(
          eq(p9Wp14bEventClaims.playerId, playerId),
          eq(p9Wp14bEventClaims.eventKey, 'gold-lottery'),
          eq(p9Wp14bEventClaims.periodKey, accountKey),
        ),
      );
    const claimedCount = claimedRows.length;
    if (claimedCount >= progress.earned) {
      throw appError(
        'PREREQUISITE_NOT_MET',
        `累计消费元宝不足：已累计 ${totalConsumed}，下一档还需 ${progress.remainingToNext} 元宝`,
      );
    }
    const sequence = nextSlotSequence(
      claimedRows.map((row) => row.slotKey),
      'draw:',
    );
    const pool = [...p97Config.tables.gold_consume_lotterys].sort((a, b) => a.id - b.id);
    const rng = createSeededRng(ctx.nextSeed());
    const item = pickByChance(pool, rng.next());
    if (!item) throw appError('INTERNAL_ERROR', '金币抽奖奖池为空');
    return grantClaim(tx, repos, ctx, config, player, now, {
      eventKey: 'gold-lottery',
      periodKey: accountKey,
      slotKey: `draw:${sequence}`,
      sourceTable: 'gold_consume_lotterys',
      rawRewards: [makeRawReward(item.idtreasure_type, item.param1)],
      message: `累计消费 ${totalConsumed} 元宝 · 金币抽奖第 ${sequence} 次获得 ${treasureLabel(item.idtreasure_type)}×${item.param1}`,
    });
  });
}

export const claimAnniversaryReward = (ctx: AppContext, playerId: string) =>
  claimLegacyFestivalReward(ctx, playerId, 'anniversary');

export const claimFestivalReward = (ctx: AppContext, playerId: string) =>
  claimLegacyFestivalReward(ctx, playerId, 'festival');

export const claimHequOnlineReward = (ctx: AppContext, playerId: string) =>
  claimLegacyFestivalReward(ctx, playerId, 'hequ-online');

export const drawGoldLottery = (ctx: AppContext, playerId: string) =>
  grantGoldLottery(ctx, playerId);

