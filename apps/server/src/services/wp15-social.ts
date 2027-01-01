/**
 * Phase 9.5 WP15 权威服务：好友切磋、预设对决、英雄雕像膜拜、战力拆解/对比、
 * 战报收藏/分享、切磋权限与头像切换。所有写入均在调用方 withTransaction 中执行。
 */
import { randomBytes, randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { z } from 'zod';
import {
  BattleReportSchema,
  DUEL_PERMISSION_DESCRIPTIONS,
  DUEL_PERMISSION_LABELS,
  DUEL_PERMISSIONS,
  ENGINE_VERSION,
  FormationSlotSchema,
  PresetFormationSlotSchema,
  RewardListSchema,
  WP15_DUEL_STAGE_ID,
  WP15_PRESET_DUEL_STAGE_ID,
  WP15_PRESET_LEVEL,
  WP15_PRESET_POOL_SIZE,
  WP15_PRESET_STAR,
  WP15_SHARE_DEFAULT_TTL_SEC,
  WP15_WORSHIP_DAILY_LIMIT,
  WP15_WORSHIP_STATUE_CAP,
  Wp15SocialSeedSchema,
  addTechParamToPercentage,
  battleValueMetric,
  buildCombatPowerBreakdown,
  buildCombatPowerCompare,
  buildStatueWorshipRewards,
  computeEquipmentSetActivation,
  computeHeroCombatPower,
  computeHeroStats,
  computeTechTreeBonuses,
  doesGemSuitMatch,
  emptyWp10Percentage,
  evaluateDuelInvitePermission,
  getAmuletAttributeBonuses,
  getArtifactAttributeBonuses,
  getEquipmentForgeRankBonuses,
  getEquipmentMainStatBonuses,
  getHeroStatueProfile,
  isBattleReportCompatible,
  isReportShareActive,
  maskPlayerName,
  mergeWp10Percentage,
  nextWorshipResetAt,
  normalizeFormationTemplateId,
  resolveActiveWp10RuneSet,
  resolveFriendDuelFirstMover,
  resolvePresetDuelDice,
  resolveWorshipAvailability,
  sanitizeBattleReportForShare,
  selectBattleValueBenchmark,
  simulateBattle,
  transitionFriendDuelStatus,
  transitionPresetDuelStatus,
  validateOwnedFormation,
  worshipCycleKey,
  type BattleReport,
  type BattleSpiritBeastSnapshot,
  type BattleSide,
  type BattleUnitSnapshot,
  type CombatPowerBreakdownResponse,
  type CombatPowerCompareResponse,
  type DuelAcceptRequest,
  type DuelFirstMoverPreference,
  type DuelInviteRequest,
  type DuelListResponse,
  type DuelMutationResponse,
  type DuelPermission,
  type DuelPermissionResponse,
  type DuelReplyRequest,
  type FormationSlot,
  type FriendDuelView,
  type HeroStatuesResponse,
  type HeroStatueView,
  type HeroStatueWorshipResponse,
  type IconsResponse,
  type IconOption,
  type PlayerStateResponse,
  type PresetDuelListResponse,
  type PresetDuelMutationResponse,
  type PresetDuelRegisterRequest,
  type PresetDuelSelectRequest,
  type PresetFormationSlot,
  type PresetGeneralView,
  type PresetMatchView,
  type ReportFavoriteResponse,
  type ReportListResponse,
  type ReportScope,
  type ReportShareResponse,
  type ReportSummary,
  type ReportViewResponse,
  type Reward,
  type SetIconRequest,
  type SocialDirectoryResponse,
  type SocialRelationKind,
  type SocialRelationUpdateRequest,
  type SocialRelationsResponse,
  type Wp15HeroStatueBonus,
  type Wp15PlayerSummary,
  type Wp15PresetDuelGeneral,
  type Wp15SocialSeed,
  type Wp15ValueCategory,
} from '@js/shared';
import { SERVER_ROOT, type LoadedTables } from '../config/table-loader.js';
import type { DatabaseHandle } from '../db/client.js';
import type { Repositories } from '../db/repositories.js';
import type {
  BattleReplayRow,
  P9Wp15DuelRow,
  P9Wp15PresetMatchRow,
  P9Wp15ProfileRow,
  P9Wp15ReportLinkRow,
  P9Wp15StatueWorshipRow,
  PlayerFormationRow,
  PlayerHeroRow,
  PlayerRow,
} from '../db/schema.js';
import { syntheticFormationRow } from '../db/phase5-repos.js';
import { loadOpponentUnits } from './arena.js';
import { loadPlayerBattleContext } from './battle-context.js';
import { formationDeployCap } from './formations.js';
import { loadMainHeroTalentBonuses } from './main-hero-talents.js';
import { resolveSpiritSpecBonuses } from './spirit-specs.js';
import {
  computeRoster,
  formationFromRow,
  settlePlayerState,
} from './player-state.js';
import { applyRewards } from './rewards.js';
import { lockPlayersInOrder } from './player-locks.js';
import { createBattleUnitSnapshot } from '../domain/battle-units.js';
import {
  parseTechSpiritRow,
  summarizeBuildingEffects,
} from '../domain/player-modifiers.js';
import { loadWp8ModifierSummary } from './wp8-modifiers.js';
import { loadWp9ModifierSet } from './wp9-modifier-loader.js';
import { loadWp10HeroBonusesMap, loadWp10Tables } from './wp10-equipment-tech.js';
import { loadWp13Catalog } from './wp13-guild-nation.js';
import { loadWp14aGodListBonuses } from '../domain/wp14a-godlist.js';
import { loadSpiritsParity } from './spirits-config.js';
import { loadTeamAttributeBonuses, resolveLegionTechAttributeBonuses } from './team-attribute-bonuses.js';
import { appError } from '../lib/errors.js';

export const WP15_DUEL_DEFAULT_TTL_SEC = 120;
export const WP15_PRESET_DEFAULT_TTL_SEC = 60;
export const WP15_PRESET_WIN_REWARD_COPPER = 3000;
export const WP15_PRESET_LOSS_REWARD_COPPER = 1500;

const DEFAULT_WP15_SEED_PATH = path.resolve(SERVER_ROOT, '../../data/tables/seed/wp15-pvp-social.json');
const seedCache = new Map<string, Wp15SocialSeed>();

const FormationListSchema = z.array(FormationSlotSchema);
const PresetIdListSchema = z.array(z.number().int().positive());
const PresetFormationListSchema = z.array(PresetFormationSlotSchema);
const StringListSchema = z.array(z.string().min(1));

export async function loadWp15SocialSeed(tablesDir?: string): Promise<Wp15SocialSeed> {
  const candidate = tablesDir ? path.join(tablesDir, 'wp15-pvp-social.json') : DEFAULT_WP15_SEED_PATH;
  const resolved = path.resolve(candidate);
  const cached = seedCache.get(resolved);
  if (cached) return cached;
  let raw: string;
  try {
    raw = await readFile(resolved, 'utf8');
  } catch (error) {
    if (resolved !== DEFAULT_WP15_SEED_PATH) {
      raw = await readFile(DEFAULT_WP15_SEED_PATH, 'utf8');
    } else {
      throw error;
    }
  }
  const parsed = Wp15SocialSeedSchema.parse(JSON.parse(raw) as unknown);
  seedCache.set(resolved, parsed);
  return parsed;
}

/* -------------------------------------------------------------------------- */
/* 通用解析                                                                     */
/* -------------------------------------------------------------------------- */

function parseJsonFallback<T>(schema: z.ZodType<T>, raw: string | null | undefined, fallback: T): T {
  if (!raw) return fallback;
  try {
    const parsed = JSON.parse(raw) as unknown;
    const result = schema.safeParse(parsed);
    return result.success ? result.data : fallback;
  } catch {
    return fallback;
  }
}

function parseIdList(raw: string): string[] {
  return [...new Set(parseJsonFallback(StringListSchema, raw, []))].sort((a, b) => a.localeCompare(b));
}

function parseFormation(raw: string | null | undefined): FormationSlot[] {
  return parseJsonFallback(FormationListSchema, raw, []);
}

function parsePresetIds(raw: string | null | undefined): number[] {
  return parseJsonFallback(PresetIdListSchema, raw, []);
}

function parsePresetFormation(raw: string | null | undefined): PresetFormationSlot[] {
  return parseJsonFallback(PresetFormationListSchema, raw, []);
}

function parseRewards(raw: string | null | undefined): Reward[] {
  return parseJsonFallback(RewardListSchema, raw, []);
}

function parseBattleReportSafe(raw: string | null | undefined): BattleReport | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as unknown;
    const result = BattleReportSchema.safeParse(parsed);
    return result.success ? result.data : null;
  } catch {
    return null;
  }
}

function formationToSlots(formation: readonly FormationSlot[]): (string | null)[] {
  const slots: (string | null)[] = Array.from({ length: 9 }, () => null);
  for (const item of formation) {
    if (item.slot >= 0 && item.slot <= 8) slots[item.slot] = item.heroId;
  }
  return slots;
}

function toPlayerSummary(player: PlayerRow): Wp15PlayerSummary {
  return {
    id: player.id,
    name: player.name,
    level: player.level,
    combatPower: player.combatPower,
  };
}

async function migrateLegacyFriendships(
  repos: Repositories,
  profile: P9Wp15ProfileRow,
  now: number,
): Promise<P9Wp15ProfileRow> {
  const legacyFriendIds = parseIdList(profile.friendIdsJson);
  if (legacyFriendIds.length === 0) return profile;
  const existingPlayers = await loadPlayerMap(repos, legacyFriendIds);
  for (const targetId of legacyFriendIds) {
    if (targetId !== profile.playerId && existingPlayers.has(targetId)) {
      await repos.wp15.friendLinks.setMutualFollow(profile.playerId, targetId, true, now);
    }
  }
  await repos.wp15.profiles.update(profile.playerId, { friendIdsJson: '[]', updatedAt: now });
  return { ...profile, friendIdsJson: '[]', updatedAt: now };
}

async function ensureProfile(
  repos: Repositories,
  playerId: string,
  now: number,
): Promise<P9Wp15ProfileRow> {
  await repos.wp15.profiles.insertDefaultIfMissing(playerId, now);
  const row = await repos.wp15.profiles.findByPlayerId(playerId);
  if (!row) throw appError('INTERNAL_ERROR', '玩家社交档案初始化失败');
  return migrateLegacyFriendships(repos, row, now);
}

async function ensureProfileForUpdate(
  repos: Repositories,
  playerId: string,
  now: number,
): Promise<P9Wp15ProfileRow> {
  await repos.wp15.profiles.insertDefaultIfMissing(playerId, now);
  const row = await repos.wp15.profiles.findByPlayerIdForUpdate(playerId);
  if (!row) throw appError('INTERNAL_ERROR', '玩家社交档案初始化失败');
  return migrateLegacyFriendships(repos, row, now);
}

async function loadPlayerMap(
  repos: Repositories,
  ids: readonly string[],
): Promise<Map<string, PlayerRow>> {
  const unique = [...new Set(ids.filter((id) => id.length > 0))];
  const rows = await Promise.all(unique.map((id) => repos.players.findById(id)));
  const map = new Map<string, PlayerRow>();
  for (const row of rows) if (row) map.set(row.id, row);
  return map;
}

function requirePlayerFromMap(map: ReadonlyMap<string, PlayerRow>, id: string): PlayerRow {
  const row = map.get(id);
  if (!row) throw appError('NOT_FOUND', '玩家不存在', { playerId: id });
  return row;
}

async function validateOwnedFormationForPlayer(
  repos: Repositories,
  tables: LoadedTables,
  playerId: string,
  formation: readonly FormationSlot[],
): Promise<FormationSlot[]> {
  const heroRows = await repos.heroes.listByPlayer(playerId);
  const result = validateOwnedFormation(
    formation,
    heroRows.map((row) => row.id),
  );
  if (!result.ok) throw appError('FORMATION_INVALID', result.message);
  const [buildings, techRow, currentFormation] = await Promise.all([
    repos.buildings.listByPlayer(playerId),
    repos.techSpirit.findByPlayerId(playerId),
    repos.formations.findByPlayerId(playerId),
  ]);
  const techLevels = parseTechSpiritRow(techRow).techLevels;
  const templateId = normalizeFormationTemplateId(currentFormation?.formationTemplateId);
  const deployCap = formationDeployCap(tables, buildings, templateId, techLevels);
  if (result.formation.length > deployCap) {
    throw appError('FORMATION_INVALID', `上阵人数超过当前上限（${deployCap} 人）`, {
      reason: 'deploy_limit_exceeded',
      maxSlots: deployCap,
      requested: result.formation.length,
    });
  }
  return result.formation;
}

/* -------------------------------------------------------------------------- */
/* 设置：切磋权限 / 头像 / 关系 / 目录                                            */
/* -------------------------------------------------------------------------- */

function toDuelPermissionResponse(row: P9Wp15ProfileRow): DuelPermissionResponse {
  const permission = (DUEL_PERMISSIONS as readonly string[]).includes(row.duelPermission)
    ? (row.duelPermission as DuelPermission)
    : 'EVERYONE';
  return {
    permission,
    options: DUEL_PERMISSIONS.map((value) => ({
      value,
      label: DUEL_PERMISSION_LABELS[value],
      description: DUEL_PERMISSION_DESCRIPTIONS[value],
    })),
    updatedAt: row.updatedAt,
  };
}

export async function getDuelPermission(
  repos: Repositories,
  playerId: string,
  now: number,
): Promise<DuelPermissionResponse> {
  const profile = await ensureProfile(repos, playerId, now);
  return toDuelPermissionResponse(profile);
}

export async function setDuelPermission(
  repos: Repositories,
  playerId: string,
  permission: DuelPermission,
  now: number,
): Promise<DuelPermissionResponse> {
  await ensureProfile(repos, playerId, now);
  await repos.wp15.profiles.update(playerId, { duelPermission: permission, updatedAt: now });
  const updated = await repos.wp15.profiles.findByPlayerId(playerId);
  if (!updated) throw appError('INTERNAL_ERROR', '切磋权限更新失败');
  return toDuelPermissionResponse(updated);
}

function buildIconsResponse(
  seedConfig: Wp15SocialSeed,
  profile: P9Wp15ProfileRow,
): IconsResponse {
  const owned = new Set(parseIdList(profile.ownedIconIdsJson));
  const icons: IconOption[] = seedConfig.iconTemplates.map((template) => ({
    id: template.id,
    icon: template.icon,
    name: template.name,
    desc: template.desc,
    owned: owned.has(template.id),
    active: template.id === profile.iconId,
  }));
  return { currentIconId: profile.iconId, icons };
}

export async function getIcons(
  repos: Repositories,
  seedConfig: Wp15SocialSeed,
  playerId: string,
  now: number,
): Promise<IconsResponse> {
  const profile = await ensureProfile(repos, playerId, now);
  return buildIconsResponse(seedConfig, profile);
}

export async function setPlayerIcon(
  repos: Repositories,
  seedConfig: Wp15SocialSeed,
  playerId: string,
  request: SetIconRequest,
  now: number,
): Promise<IconsResponse> {
  const iconId = String(request.iconId);
  const template = seedConfig.iconTemplates.find((item) => item.id === iconId);
  if (!template) throw appError('NOT_FOUND', `头像模板不存在: ${iconId}`, { iconId });
  await ensureProfile(repos, playerId, now);
  const profile = await repos.wp15.profiles.findByPlayerIdForUpdate(playerId);
  if (!profile) throw appError('NOT_FOUND', '玩家不存在');
  const owned = new Set(parseIdList(profile.ownedIconIdsJson));
  if (!owned.has(iconId)) {
    throw appError('PREREQUISITE_NOT_MET', '尚未拥有该头像', { iconId });
  }
  await repos.wp15.profiles.update(playerId, { iconId, updatedAt: now });
  const updated = await repos.wp15.profiles.findByPlayerId(playerId);
  if (!updated) throw appError('INTERNAL_ERROR', '头像更新失败');
  return buildIconsResponse(seedConfig, updated);
}

async function relationFlags(
  repos: Repositories,
  sourceId: string,
  targetId: string,
  now: number,
): Promise<{ flags: { friend: boolean; guild: boolean; blocked: boolean }; source: P9Wp15ProfileRow; target: P9Wp15ProfileRow }> {
  const source = await ensureProfile(repos, sourceId, now);
  const target = await ensureProfile(repos, targetId, now);
  const links = await repos.wp15.friendLinks.listBetween(sourceId, targetId);
  const friendIds = canonicalFriendIds(links, sourceId);
  const canonicalBlocked = links.some(
    (link) =>
      link.kind === 'BLOCK' &&
      ((link.playerId === sourceId && link.targetId === targetId) ||
        (link.playerId === targetId && link.targetId === sourceId)),
  );
  const sourceGuilds = new Set(parseIdList(source.guildIdsJson));
  const targetGuilds = new Set(parseIdList(target.guildIdsJson));
  const sourceBlocked = new Set(parseIdList(source.blockedIdsJson));
  const targetBlocked = new Set(parseIdList(target.blockedIdsJson));
  return {
    source,
    target,
    flags: {
      friend: friendIds.has(targetId),
      guild: sourceGuilds.has(targetId) || targetGuilds.has(sourceId),
      blocked: canonicalBlocked || sourceBlocked.has(targetId) || targetBlocked.has(sourceId),
    },
  };
}

function canonicalFriendIds(
  links: readonly { playerId: string; targetId: string; kind: string }[],
  playerId: string,
): Set<string> {
  const following = new Set(
    links
      .filter((link) => link.kind === 'FOLLOW' && link.playerId === playerId)
      .map((link) => link.targetId),
  );
  const followers = new Set(
    links
      .filter((link) => link.kind === 'FOLLOW' && link.targetId === playerId)
      .map((link) => link.playerId),
  );
  const blocked = new Set(
    links
      .filter((link) => link.kind === 'BLOCK')
      .flatMap((link) => [
        ...(link.playerId === playerId ? [link.targetId] : []),
        ...(link.targetId === playerId ? [link.playerId] : []),
      ]),
  );
  return new Set([...following].filter((targetId) => followers.has(targetId) && !blocked.has(targetId)));
}

async function summariesForIds(
  repos: Repositories,
  ids: readonly string[],
): Promise<Wp15PlayerSummary[]> {
  const map = await loadPlayerMap(repos, ids);
  return [...map.values()]
    .map(toPlayerSummary)
    .sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
}

export async function getSocialRelations(
  repos: Repositories,
  playerId: string,
  now: number,
): Promise<SocialRelationsResponse> {
  const profile = await ensureProfile(repos, playerId, now);
  const links = await repos.wp15.friendLinks.listConnected(playerId);
  const blockedIds = new Set(parseIdList(profile.blockedIdsJson));
  for (const link of links) {
    if (link.kind === 'BLOCK' && link.playerId === playerId) {
      blockedIds.add(link.targetId);
    }
  }
  const friendIds = [...canonicalFriendIds(links, playerId)].filter((id) => !blockedIds.has(id));
  const [friends, guilds, blocked] = await Promise.all([
    summariesForIds(repos, friendIds),
    summariesForIds(repos, parseIdList(profile.guildIdsJson)),
    summariesForIds(repos, [...blockedIds]),
  ]);
  return { friends, guilds, blocked, updatedAt: profile.updatedAt };
}

function mutateIdList(raw: string, targetId: string, active: boolean): string {
  const set = new Set(parseIdList(raw));
  if (active) set.add(targetId);
  else set.delete(targetId);
  return JSON.stringify([...set].sort((a, b) => a.localeCompare(b)));
}

export async function setSocialRelation(
  repos: Repositories,
  playerId: string,
  request: SocialRelationUpdateRequest,
  now: number,
): Promise<SocialRelationsResponse> {
  if (request.targetPlayerId === playerId) {
    throw appError('CONFLICT', '不能添加自己为社交关系');
  }
  const lockedPlayers = await lockPlayersInOrder(repos, [playerId, request.targetPlayerId]);
  if (!lockedPlayers.has(playerId)) throw appError('NOT_FOUND', '玩家不存在');
  if (!lockedPlayers.has(request.targetPlayerId)) {
    throw appError('NOT_FOUND', '目标玩家不存在', { targetPlayerId: request.targetPlayerId });
  }
  await ensureProfile(repos, playerId, now);
  await ensureProfile(repos, request.targetPlayerId, now);
  const mine = await repos.wp15.profiles.findByPlayerIdForUpdate(playerId);
  const theirs = await repos.wp15.profiles.findByPlayerIdForUpdate(request.targetPlayerId);
  if (!mine || !theirs) throw appError('INTERNAL_ERROR', '社交档案读取失败');

  const relation: SocialRelationKind = request.relation;
  if (relation === 'BLOCK') {
    await repos.wp15.friendLinks.setBlocked(
      playerId,
      request.targetPlayerId,
      request.active,
      now,
    );
    await repos.wp15.profiles.update(playerId, {
      blockedIdsJson: mutateIdList(mine.blockedIdsJson, request.targetPlayerId, request.active),
      updatedAt: now,
    });
  } else if (relation === 'FRIEND') {
    const links = await repos.wp15.friendLinks.listBetween(playerId, request.targetPlayerId);
    const canonicalBlocked = links.some((link) => link.kind === 'BLOCK');
    const locallyBlocked =
      parseIdList(mine.blockedIdsJson).includes(request.targetPlayerId) ||
      parseIdList(theirs.blockedIdsJson).includes(playerId);
    if (request.active && (canonicalBlocked || locallyBlocked)) {
      throw appError('FORBIDDEN', '存在黑名单关系，无法添加好友');
    }
    if (request.active && !canonicalFriendIds(links, playerId).has(request.targetPlayerId)) {
      const existingLinks = await repos.wp15.friendLinks.listConnected(playerId);
      const currentFriends = canonicalFriendIds(existingLinks, playerId);
      const maxFriends = 12;
      if (currentFriends.size >= maxFriends) {
        throw appError('PREREQUISITE_NOT_MET', `好友数量已达上限（${maxFriends}）`, {
          current: currentFriends.size,
          limit: maxFriends,
        });
      }
    }
    await repos.wp15.friendLinks.setMutualFollow(
      playerId,
      request.targetPlayerId,
      request.active,
      now,
    );
  } else {
    await Promise.all([
      repos.wp15.profiles.update(playerId, {
        guildIdsJson: mutateIdList(mine.guildIdsJson, request.targetPlayerId, request.active),
        updatedAt: now,
      }),
      repos.wp15.profiles.update(request.targetPlayerId, {
        guildIdsJson: mutateIdList(theirs.guildIdsJson, playerId, request.active),
        updatedAt: now,
      }),
    ]);
  }
  return getSocialRelations(repos, playerId, now);
}

export async function getSocialDirectory(
  repos: Repositories,
  playerId: string,
  query?: string,
): Promise<SocialDirectoryResponse> {
  const rows = await repos.wp15.profiles.listPlayerDirectory(100);
  const q = (query ?? '').trim().toLowerCase();
  const players = rows
    .filter((row) => row.id !== playerId)
    .filter((row) => !q || row.name.toLowerCase().includes(q) || row.id.toLowerCase().includes(q))
    .slice(0, 24)
    .map((row) => ({
      id: row.id,
      name: row.name,
      level: Math.max(1, row.level),
      combatPower: Math.max(0, row.combatPower),
    }));
  return { players };
}

/* -------------------------------------------------------------------------- */
/* 好友切磋                                                                     */
/* -------------------------------------------------------------------------- */

async function expireDueDuels(repos: Repositories, now: number): Promise<void> {
  const expired = await repos.wp15.duels.listExpired(now);
  for (const row of expired) {
    await repos.wp15.duels.update(row.id, {
      status: 'EXPIRED',
      statusReason: 'TIMEOUT',
      updatedAt: now,
    });
  }
}

async function buildFriendDuelView(
  row: P9Wp15DuelRow,
  viewerId: string,
  players: ReadonlyMap<string, PlayerRow>,
): Promise<FriendDuelView> {
  const challenger = requirePlayerFromMap(players, row.challengerId);
  const target = requirePlayerFromMap(players, row.targetId);
  const myRole = viewerId === row.challengerId ? ('CHALLENGER' as const) : ('TARGET' as const);
  const challengerFormation = parseFormation(row.challengerFormationJson);
  const targetFormationRaw = row.targetFormationJson
    ? parseFormation(row.targetFormationJson)
    : null;
  const myFormation = myRole === 'CHALLENGER' ? challengerFormation : (targetFormationRaw ?? []);
  const opponentFormation = myRole === 'CHALLENGER' ? targetFormationRaw : challengerFormation;
  const report = parseBattleReportSafe(row.reportJson);
  const winnerSide: BattleSide | null =
    row.winnerSide === 'PLAYER' || row.winnerSide === 'ENEMY' ? row.winnerSide : null;
  const wonForMe =
    winnerSide === null ? null : myRole === 'CHALLENGER' ? winnerSide === 'PLAYER' : winnerSide === 'ENEMY';
  const replayId = myRole === 'CHALLENGER' ? row.challengerReplayId : row.targetReplayId;
  return {
    id: row.id,
    status: row.status as FriendDuelView['status'],
    challenger: toPlayerSummary(challenger),
    target: toPlayerSummary(target),
    myRole,
    myFormation,
    opponentFormation,
    firstMoverPreference: row.firstMoverPreference as DuelFirstMoverPreference,
    firstMover:
      row.resolvedFirstMover === 'PLAYER' || row.resolvedFirstMover === 'ENEMY'
        ? row.resolvedFirstMover
        : null,
    seed: row.seed ?? null,
    winnerSide,
    wonForMe,
    rewards: parseRewards(row.rewardsJson),
    repostCount: Math.max(0, row.repostCount),
    expiresAt: row.expiresAt,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
    acceptedAt: row.acceptedAt ?? null,
    finishedAt: row.finishedAt ?? null,
    replayId: replayId ?? null,
    battleReport: report,
  };
}

async function buildDuelMutationResponse(
  repos: Repositories,
  row: P9Wp15DuelRow,
  viewerId: string,
  players?: ReadonlyMap<string, PlayerRow>,
): Promise<DuelMutationResponse> {
  const playerMap = players ?? (await loadPlayerMap(repos, [row.challengerId, row.targetId]));
  const duel = await buildFriendDuelView(row, viewerId, playerMap);
  return {
    duel,
    battleReport: duel.battleReport,
    replayId: duel.replayId,
    rewards: duel.rewards,
  };
}

function assertParticipant(row: P9Wp15DuelRow, playerId: string): void {
  if (row.challengerId !== playerId && row.targetId !== playerId) {
    throw appError('FORBIDDEN', '你不是该场切磋的参与者', { duelId: row.id });
  }
}

export async function inviteDuel(
  repos: Repositories,
  tables: LoadedTables,
  seedConfig: Wp15SocialSeed,
  playerId: string,
  request: DuelInviteRequest,
  now: number,
): Promise<DuelMutationResponse> {
  void tables;
  void seedConfig;
  if (request.targetPlayerId === playerId) {
    throw appError('CONFLICT', '不能向自己发起切磋');
  }
  if (request.requestId) {
    const existing = await repos.wp15.duels.findByChallengerRequestId(playerId, request.requestId);
    if (existing) return buildDuelMutationResponse(repos, existing, playerId);
  }
  await expireDueDuels(repos, now);
  const lockedPlayers = await lockPlayersInOrder(repos, [playerId, request.targetPlayerId]);
  if (!lockedPlayers.has(playerId)) throw appError('NOT_FOUND', '玩家不存在');
  if (!lockedPlayers.has(request.targetPlayerId)) {
    throw appError('NOT_FOUND', '目标玩家不存在', { targetPlayerId: request.targetPlayerId });
  }
  const formation = await validateOwnedFormationForPlayer(repos, tables, playerId, request.formation);
  const { source: mine, target: theirs, flags } = await relationFlags(
    repos,
    playerId,
    request.targetPlayerId,
    now,
  );
  const permissionResult = evaluateDuelInvitePermission(
    mine.duelPermission as DuelPermission,
    theirs.duelPermission as DuelPermission,
    flags,
  );
  if (!permissionResult.allowed) {
    const messages: Record<typeof permissionResult.reason, string> = {
      BLOCKED: '对方或你已处于屏蔽关系中，无法发起切磋',
      INVITER_CLOSED: '你已关闭切磋权限，无法发起邀请',
      TARGET_CLOSED: '对方已关闭切磋邀请',
      TARGET_FRIENDS_ONLY: '对方仅接受好友切磋邀请',
      TARGET_FRIENDS_AND_GUILD: '对方仅接受好友或同盟成员的切磋邀请',
    };
    throw appError('FORBIDDEN', messages[permissionResult.reason], {
      reason: permissionResult.reason,
      targetPermission: theirs.duelPermission,
    });
  }
  const [myActive, theirActive] = await Promise.all([
    repos.wp15.duels.listActiveForPlayer(playerId),
    repos.wp15.duels.listActiveForPlayer(request.targetPlayerId),
  ]);
  if (myActive.length > 0 || theirActive.length > 0) {
    throw appError('CONFLICT', '你或对方正在另一场切磋中，请稍后再试', {
      reason: 'BUSY',
      myActiveDuelId: myActive[0]?.id ?? null,
      targetActiveDuelId: theirActive[0]?.id ?? null,
    });
  }
  const ttlSec =
    request.expiresInSec === undefined
      ? WP15_DUEL_DEFAULT_TTL_SEC
      : Math.min(300, Math.max(15, Math.floor(request.expiresInSec)));
  const id = randomUUID();
  const inserted = await repos.wp15.duels.insert({
    id,
    challengerId: playerId,
    targetId: request.targetPlayerId,
    status: 'PENDING',
    challengerFormationJson: JSON.stringify(formation),
    targetFormationJson: null,
    firstMoverPreference: request.firstMover ?? 'RANDOM',
    rewardsJson: '[]',
    requestId: request.requestId ?? null,
    repostCount: 0,
    expiresAt: now + ttlSec * 1000,
    createdAt: now,
    updatedAt: now,
  });
  if (!inserted) throw appError('INTERNAL_ERROR', '切磋邀请创建失败');
  return buildDuelMutationResponse(repos, inserted, playerId, lockedPlayers);
}

async function acceptDuelInternal(
  repos: Repositories,
  tables: LoadedTables,
  playerId: string,
  row: P9Wp15DuelRow,
  formationInput: readonly FormationSlot[] | undefined,
  now: number,
): Promise<{ row: P9Wp15DuelRow; players: Map<string, PlayerRow> }> {
  if (row.targetId !== playerId) throw appError('FORBIDDEN', '只有被邀请方可以接受切磋');
  if (row.status === 'ACCEPTED' || row.status === 'FINISHED') {
    return {
      row,
      players: await loadPlayerMap(repos, [row.challengerId, row.targetId]),
    };
  }
  if (row.status !== 'PENDING') {
    throw appError('CONFLICT', '当前切磋邀请已结束或被取消', { status: row.status });
  }
  const { flags } = await relationFlags(repos, row.challengerId, row.targetId, now);
  if (flags.blocked) throw appError('FORBIDDEN', '存在屏蔽关系，无法接受切磋');

  let formation: FormationSlot[];
  if (formationInput && formationInput.length > 0) {
    formation = await validateOwnedFormationForPlayer(repos, tables, playerId, formationInput);
  } else {
    const formationRow = await repos.formations.findByPlayerId(playerId);
    const current = formationFromRow(formationRow);
    formation = await validateOwnedFormationForPlayer(repos, tables, playerId, current);
  }
  const nextStatus = transitionFriendDuelStatus('PENDING', 'accept');
  if (nextStatus !== 'ACCEPTED') throw appError('INTERNAL_ERROR', '切磋状态机迁移失败');
  await repos.wp15.duels.update(row.id, {
    status: 'ACCEPTED',
    targetFormationJson: JSON.stringify(formation),
    acceptedAt: now,
    expiresAt: now + WP15_DUEL_DEFAULT_TTL_SEC * 1000,
    updatedAt: now,
  });
  const updated = await repos.wp15.duels.findById(row.id);
  if (!updated) throw appError('INTERNAL_ERROR', '切磋状态读取失败');
  return {
    row: updated,
    players: await loadPlayerMap(repos, [updated.challengerId, updated.targetId]),
  };
}

export async function acceptDuel(
  repos: Repositories,
  tables: LoadedTables,
  playerId: string,
  duelId: string,
  request: DuelAcceptRequest,
  now: number,
): Promise<DuelMutationResponse> {
  await expireDueDuels(repos, now);
  const row = await repos.wp15.duels.findById(duelId);
  if (!row) throw appError('NOT_FOUND', '切磋邀请不存在', { duelId });
  assertParticipant(row, playerId);
  if (row.status === 'EXPIRED') throw appError('EVENT_EXPIRED', '切磋邀请已过期', { duelId });
  const accepted = await acceptDuelInternal(repos, tables, playerId, row, request.formation, now);
  return buildDuelMutationResponse(repos, accepted.row, playerId, accepted.players);
}

export async function cancelDuel(
  repos: Repositories,
  playerId: string,
  duelId: string,
  now: number,
): Promise<DuelMutationResponse> {
  await expireDueDuels(repos, now);
  const row = await repos.wp15.duels.findById(duelId);
  if (!row) throw appError('NOT_FOUND', '切磋不存在', { duelId });
  assertParticipant(row, playerId);
  if (row.status === 'CANCELLED') {
    return buildDuelMutationResponse(repos, row, playerId);
  }
  if (row.status === 'EXPIRED') throw appError('EVENT_EXPIRED', '切磋邀请已过期', { duelId });
  const next = transitionFriendDuelStatus(row.status as FriendDuelView['status'], 'cancel');
  if (!next) throw appError('CONFLICT', '当前切磋状态无法取消', { status: row.status });
  await repos.wp15.duels.update(row.id, {
    status: next,
    statusReason: 'CANCELLED',
    updatedAt: now,
  });
  const updated = await repos.wp15.duels.findById(row.id);
  if (!updated) throw appError('INTERNAL_ERROR', '切磋状态读取失败');
  return buildDuelMutationResponse(repos, updated, playerId);
}

export async function repostDuel(
  repos: Repositories,
  playerId: string,
  duelId: string,
  now: number,
): Promise<DuelMutationResponse> {
  await expireDueDuels(repos, now);
  const row = await repos.wp15.duels.findById(duelId);
  if (!row) throw appError('NOT_FOUND', '切磋邀请不存在', { duelId });
  if (row.challengerId !== playerId) throw appError('FORBIDDEN', '只有发起方可以重发邀请');
  if (row.status === 'EXPIRED') throw appError('EVENT_EXPIRED', '切磋邀请已过期，请重新发起', { duelId });
  if (row.status !== 'PENDING') {
    throw appError('CONFLICT', '只有等待回应的切磋邀请可以重发', { status: row.status });
  }
  await repos.wp15.duels.update(row.id, {
    repostCount: row.repostCount + 1,
    expiresAt: Math.max(row.expiresAt, now + WP15_DUEL_DEFAULT_TTL_SEC * 1000),
    updatedAt: now,
  });
  const updated = await repos.wp15.duels.findById(row.id);
  if (!updated) throw appError('INTERNAL_ERROR', '切磋状态读取失败');
  return buildDuelMutationResponse(repos, updated, playerId);
}

async function confirmAcceptedDuel(
  repos: Repositories,
  tables: LoadedTables,
  playerId: string,
  row: P9Wp15DuelRow,
  options: { formation?: readonly FormationSlot[]; firstMover?: DuelFirstMoverPreference },
  now: number,
  nextSeed: () => number,
): Promise<DuelMutationResponse> {
  const players = await loadPlayerMap(repos, [row.challengerId, row.targetId]);
  const challenger = requirePlayerFromMap(players, row.challengerId);
  const target = requirePlayerFromMap(players, row.targetId);
  if (row.status === 'FINISHED') {
    return buildDuelMutationResponse(repos, row, playerId, players);
  }
  if (row.status !== 'ACCEPTED') {
    throw appError('PREREQUISITE_NOT_MET', '对方尚未接受切磋邀请', { status: row.status });
  }
  assertParticipant(row, playerId);
  let challengerFormation = parseFormation(row.challengerFormationJson);
  let targetFormation = parseFormation(row.targetFormationJson);
  if (options.formation && options.formation.length > 0) {
    const validated = await validateOwnedFormationForPlayer(repos, tables, playerId, options.formation);
    if (playerId === row.challengerId) challengerFormation = validated;
    else targetFormation = validated;
  }
  if (challengerFormation.length === 0 || targetFormation.length === 0) {
    throw appError('FORMATION_INVALID', '双方必须都提交有效阵容后才能结算');
  }
  const preference: DuelFirstMoverPreference =
    playerId === row.challengerId && options.firstMover
      ? options.firstMover
      : (row.firstMoverPreference as DuelFirstMoverPreference);
  const seed = nextSeed() >>> 0;
  const resolvedFirstMover = resolveFriendDuelFirstMover(preference, seed);
  await lockPlayersInOrder(repos, [row.challengerId, row.targetId]);
  const challengerTech = parseTechSpiritRow(await repos.techSpirit.findByPlayerId(row.challengerId));
  const challengerFormationRow = await repos.formations.findByPlayerId(row.challengerId);
  const challengerCtx = await loadPlayerBattleContext(
    repos,
    tables,
    row.challengerId,
    challengerTech,
    {
      fairyId: challenger.fairyId ?? null,
      formationRowOverride: syntheticFormationRow(
        row.challengerId,
        formationToSlots(challengerFormation),
        0,
        {
          formationTemplateId: normalizeFormationTemplateId(
            challengerFormationRow?.formationTemplateId,
          ),
          luoshuLevel: challengerFormationRow?.luoshuLevel ?? 0,
        },
      ) as PlayerFormationRow,
    },
  );
  if (challengerCtx.units.length === 0) {
    throw appError('FORMATION_INVALID', '发起方阵容没有可出战武将');
  }
  const targetUnits = await loadOpponentUnits(repos, tables, row.targetId, {
    formation: targetFormation,
  });
  if (targetUnits.units.length === 0) {
    throw appError('FORMATION_INVALID', '应战方阵容没有可出战武将');
  }
  const report = simulatePvpBattle(
    seed,
    resolvedFirstMover,
    [...challengerCtx.units, ...targetUnits.units],
    challengerCtx.spiritBeast || targetUnits.spiritBeast
      ? {
          ...(challengerCtx.spiritBeast ? { PLAYER: challengerCtx.spiritBeast } : {}),
          ...(targetUnits.spiritBeast ? { ENEMY: targetUnits.spiritBeast } : {}),
        }
      : undefined,
  );
  const challengerWon = report.summary.winnerSide === 'PLAYER';
  const challengerReplayId = randomUUID();
  const targetReplayId = randomUUID();
  await repos.replays.create({
    id: challengerReplayId,
    playerId: row.challengerId,
    opponentId: row.targetId,
    mode: 'PVP',
    stageId: WP15_DUEL_STAGE_ID,
    seed,
    won: challengerWon,
    reportJson: JSON.stringify(report),
    rewardsJson: '[]',
    createdAt: now,
  });
  await repos.replays.create({
    id: targetReplayId,
    playerId: row.targetId,
    opponentId: row.challengerId,
    mode: 'PVP',
    stageId: WP15_DUEL_STAGE_ID,
    seed,
    won: !challengerWon,
    reportJson: JSON.stringify(report),
    rewardsJson: '[]',
    createdAt: now,
  });
  const nextStatus = transitionFriendDuelStatus('ACCEPTED', 'confirm');
  if (nextStatus !== 'FINISHED') throw appError('INTERNAL_ERROR', '切磋结算状态机异常');
  await repos.wp15.duels.update(row.id, {
    status: 'FINISHED',
    challengerFormationJson: JSON.stringify(challengerFormation),
    targetFormationJson: JSON.stringify(targetFormation),
    firstMoverPreference: preference,
    resolvedFirstMover,
    seed,
    winnerSide: report.summary.winnerSide,
    reportJson: JSON.stringify(report),
    challengerReplayId,
    targetReplayId,
    rewardsJson: '[]',
    finishedAt: now,
    updatedAt: now,
  });
  const updated = await repos.wp15.duels.findById(row.id);
  if (!updated) throw appError('INTERNAL_ERROR', '切磋结算结果读取失败');
  return buildDuelMutationResponse(repos, updated, playerId, players);
}

function simulatePvpBattle(
  seed: number,
  firstMover: BattleSide,
  units: readonly BattleUnitSnapshot[],
  spiritBeasts?: { PLAYER?: BattleSpiritBeastSnapshot; ENEMY?: BattleSpiritBeastSnapshot },
): BattleReport {
  // 统一通过共享引擎结算，确保与 PVP/回放相同的规则。
  return simulateBattle({
    mode: 'PVP',
    seed,
    firstMover,
    units: [...units],
    ...(spiritBeasts ? { spiritBeasts } : {}),
  });
}

export async function replyDuel(
  repos: Repositories,
  tables: LoadedTables,
  playerId: string,
  duelId: string,
  request: DuelReplyRequest,
  now: number,
  nextSeed: () => number,
): Promise<DuelMutationResponse> {
  await expireDueDuels(repos, now);
  const row = await repos.wp15.duels.findById(duelId);
  if (!row) throw appError('NOT_FOUND', '切磋不存在', { duelId });
  assertParticipant(row, playerId);
  if (row.status === 'EXPIRED') throw appError('EVENT_EXPIRED', '切磋邀请已过期', { duelId });
  const decision = request.decision;
  if (decision === 'DECLINE') {
    if (row.targetId !== playerId) throw appError('FORBIDDEN', '只有被邀请方可以拒绝切磋');
    if (row.status === 'DECLINED') return buildDuelMutationResponse(repos, row, playerId);
    if (row.status !== 'PENDING') {
      throw appError('CONFLICT', '当前切磋状态无法拒绝', { status: row.status });
    }
    const next = transitionFriendDuelStatus('PENDING', 'decline');
    if (next !== 'DECLINED') throw appError('INTERNAL_ERROR', '切磋拒绝状态机异常');
    await repos.wp15.duels.update(row.id, {
      status: next,
      statusReason: 'DECLINED',
      updatedAt: now,
    });
    const updated = await repos.wp15.duels.findById(row.id);
    if (!updated) throw appError('INTERNAL_ERROR', '切磋状态读取失败');
    return buildDuelMutationResponse(repos, updated, playerId);
  }
  if (decision === 'ACCEPT') {
    const accepted = await acceptDuelInternal(repos, tables, playerId, row, request.formation, now);
    return buildDuelMutationResponse(repos, accepted.row, playerId, accepted.players);
  }
  return confirmAcceptedDuel(
    repos,
    tables,
    playerId,
    row,
    { ...(request.formation ? { formation: request.formation } : {}), ...(request.firstMover ? { firstMover: request.firstMover } : {}) },
    now,
    nextSeed,
  );
}

export async function listDuels(
  repos: Repositories,
  playerId: string,
  now: number,
): Promise<DuelListResponse> {
  await expireDueDuels(repos, now);
  const rows = await repos.wp15.duels.listByPlayer(playerId, 30);
  const players = await loadPlayerMap(
    repos,
    rows.flatMap((row) => [row.challengerId, row.targetId]),
  );
  const duels: FriendDuelView[] = [];
  for (const row of rows) duels.push(await buildFriendDuelView(row, playerId, players));
  return { duels, serverTime: now };
}

/* -------------------------------------------------------------------------- */
/* 预设对决                                                                     */
/* -------------------------------------------------------------------------- */

const presetPoolCache = new WeakMap<Wp15SocialSeed, PresetGeneralView[]>();

export function buildPresetPool(
  tables: LoadedTables,
  seedConfig: Wp15SocialSeed,
): PresetGeneralView[] {
  const cached = presetPoolCache.get(seedConfig);
  if (cached) return cached;
  const heroesSorted = [...tables.heroes].sort((a, b) => a.id.localeCompare(b.id));
  const fallbackHero = tables.heroesById.get('hero_main') ?? heroesSorted[0];
  if (!fallbackHero) throw appError('INTERNAL_ERROR', '配置表缺少可用武将模板');
  const pool = seedConfig.presetDuelGenerals.map((row) => {
    let hero =
      row.generalTemplateId !== null
        ? tables.heroesById.get(`hero_gen_${row.generalTemplateId}`)
        : undefined;
    if (!hero && row.generalName) {
      hero = heroesSorted.find((candidate) => candidate.name === row.generalName);
    }
    if (!hero) hero = fallbackHero;
    const stats = computeHeroStats({
      hero,
      level: row.level || WP15_PRESET_LEVEL,
      star: row.star || WP15_PRESET_STAR,
    });
    return {
      id: row.id,
      name: row.name,
      armyId: row.armyId,
      armyTemplateId: row.armyTemplateId,
      generalTemplateId: row.generalTemplateId,
      heroTemplateId: hero.id,
      level: row.level || WP15_PRESET_LEVEL,
      star: row.star || WP15_PRESET_STAR,
      power: computeHeroCombatPower(stats),
      activeSkillId: row.activeSkillId,
      role: row.armyTemplateName ?? row.armyName ?? '切磋将领',
    };
  });
  if (pool.length !== WP15_PRESET_POOL_SIZE) {
    throw appError('INTERNAL_ERROR', `预设池应为 ${WP15_PRESET_POOL_SIZE} 条，实际 ${pool.length}`);
  }
  presetPoolCache.set(seedConfig, pool);
  return pool;
}

async function expireDuePresetMatches(repos: Repositories, now: number): Promise<void> {
  const expired = await repos.wp15.presetMatches.listExpired(now);
  for (const row of expired) {
    await repos.wp15.presetMatches.update(row.id, { status: 'EXPIRED', updatedAt: now });
  }
}

function buildPresetMatchView(
  row: P9Wp15PresetMatchRow,
  viewerId: string,
  players: ReadonlyMap<string, PlayerRow>,
): PresetMatchView {
  const host = requirePlayerFromMap(players, row.hostId);
  const guest = row.guestId ? (players.get(row.guestId) ?? null) : null;
  const myRole = viewerId === row.hostId ? ('HOST' as const) : ('GUEST' as const);
  const hostPresetIds = parsePresetIds(row.hostPresetIdsJson);
  const guestPresetIds = parsePresetIds(row.guestPresetIdsJson);
  const hostFormation = parsePresetFormation(row.hostFormationJson);
  const guestFormation = parsePresetFormation(row.guestFormationJson);
  const winnerSide: BattleSide | null =
    row.winnerSide === 'PLAYER' || row.winnerSide === 'ENEMY' ? row.winnerSide : null;
  const mySide: BattleSide = myRole === 'HOST' ? 'PLAYER' : 'ENEMY';
  const wonForMe = winnerSide === null ? null : winnerSide === mySide;
  const rewards = parseRewards(myRole === 'HOST' ? row.hostRewardsJson : row.guestRewardsJson);
  const replayId = myRole === 'HOST' ? row.hostReplayId : row.guestReplayId;
  return {
    id: row.id,
    inviteCode: row.inviteCode,
    status: row.status as PresetMatchView['status'],
    host: toPlayerSummary(host),
    guest: guest ? toPlayerSummary(guest) : null,
    myRole,
    hostPresetIds,
    guestPresetIds,
    hostFormation,
    guestFormation,
    hostDice: row.hostDice ?? null,
    guestDice: row.guestDice ?? null,
    firstMover:
      row.firstMover === 'PLAYER' || row.firstMover === 'ENEMY' ? row.firstMover : null,
    seed: row.seed ?? null,
    winnerSide,
    wonForMe,
    rewards,
    replayId: replayId ?? null,
    battleReport: parseBattleReportSafe(row.reportJson),
    expiresAt: row.expiresAt,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
    finishedAt: row.finishedAt ?? null,
  };
}

async function buildPresetMutation(
  repos: Repositories,
  row: P9Wp15PresetMatchRow,
  viewerId: string,
  players?: ReadonlyMap<string, PlayerRow>,
): Promise<PresetDuelMutationResponse> {
  const ids = [row.hostId, ...(row.guestId ? [row.guestId] : [])];
  const playerMap = players ?? (await loadPlayerMap(repos, ids));
  const match = buildPresetMatchView(row, viewerId, playerMap);
  return {
    match,
    battleReport: match.battleReport,
    replayId: match.replayId,
    rewards: match.rewards,
  };
}

function isPresetParticipant(row: P9Wp15PresetMatchRow, playerId: string): boolean {
  return row.hostId === playerId || row.guestId === playerId;
}

function assertPresetParticipant(row: P9Wp15PresetMatchRow, playerId: string): void {
  if (!isPresetParticipant(row, playerId)) {
    throw appError('FORBIDDEN', '你不是该场预设对决的参与者', { matchId: row.id });
  }
}

function makeInviteCode(): string {
  return randomBytes(4).toString('hex').toUpperCase().slice(0, 6);
}

async function allocateInviteCode(repos: Repositories): Promise<string> {
  for (let attempt = 0; attempt < 8; attempt += 1) {
    const code = makeInviteCode();
    const existing = await repos.wp15.presetMatches.findByInviteCode(code);
    if (!existing) return code;
  }
  throw appError('CONFLICT', '邀请码生成繁忙，请重试');
}

export async function listPresetDuels(
  repos: Repositories,
  tables: LoadedTables,
  seedConfig: Wp15SocialSeed,
  playerId: string,
  now: number,
): Promise<PresetDuelListResponse> {
  await expireDuePresetMatches(repos, now);
  const pool = buildPresetPool(tables, seedConfig);
  const rows = await repos.wp15.presetMatches.listByPlayer(playerId, 20);
  const players = await loadPlayerMap(
    repos,
    rows.flatMap((row) => [row.hostId, ...(row.guestId ? [row.guestId] : [])]),
  );
  const matches = rows.map((row) => buildPresetMatchView(row, playerId, players));
  const activeMatch =
    matches.find((match) =>
      ['OPEN', 'SELECTING', 'POSITIONING'].includes(match.status),
    ) ?? null;
  return {
    pool,
    poolSize: pool.length,
    matches,
    activeMatch,
    serverTime: now,
  };
}

export async function registerPresetDuel(
  repos: Repositories,
  tables: LoadedTables,
  seedConfig: Wp15SocialSeed,
  playerId: string,
  request: PresetDuelRegisterRequest,
  now: number,
): Promise<PresetDuelMutationResponse> {
  void tables;
  void seedConfig;
  await expireDuePresetMatches(repos, now);
  if (request.requestId) {
    const [asHost, asGuest] = await Promise.all([
      repos.wp15.presetMatches.findByHostRequestId(playerId, request.requestId),
      repos.wp15.presetMatches.findByGuestRequestId(playerId, request.requestId),
    ]);
    const existing = asHost ?? asGuest;
    if (existing) return buildPresetMutation(repos, existing, playerId);
  }
  const active = await repos.wp15.presetMatches.listActiveForPlayer(playerId);
  if (active.length > 0) {
    throw appError('CONFLICT', '你已有进行中的预设对决', {
      reason: 'BUSY',
      matchId: active[0]?.id ?? null,
    });
  }
  if (request.inviteCode) {
    const target = await repos.wp15.presetMatches.findByInviteCode(request.inviteCode);
    if (!target) throw appError('NOT_FOUND', '预设对决邀请码不存在', { inviteCode: request.inviteCode });
    if (target.status === 'EXPIRED') throw appError('EVENT_EXPIRED', '预设对决邀请已过期');
    if (target.hostId === playerId) throw appError('CONFLICT', '不能加入自己创建的预设对决');
    if (target.status !== 'OPEN' || target.guestId !== null) {
      throw appError('CONFLICT', '预设对决已被其他玩家加入或已开始', { matchId: target.id });
    }
    const next = transitionPresetDuelStatus('OPEN', 'join');
    if (next !== 'SELECTING') throw appError('INTERNAL_ERROR', '预设对决加入状态机异常');
    await repos.wp15.presetMatches.update(target.id, {
      guestId: playerId,
      status: next,
      guestRequestId: request.requestId ?? null,
      expiresAt: now + WP15_PRESET_DEFAULT_TTL_SEC * 1000,
      updatedAt: now,
    });
    const updated = await repos.wp15.presetMatches.findById(target.id);
    if (!updated) throw appError('INTERNAL_ERROR', '预设对决状态读取失败');
    return buildPresetMutation(repos, updated, playerId);
  }
  const waiting = await repos.wp15.presetMatches.listWaiting(playerId, now, 8);
  if (waiting.length > 0) {
    const target = waiting[0]!;
    await repos.wp15.presetMatches.update(target.id, {
      guestId: playerId,
      status: transitionPresetDuelStatus('OPEN', 'join') ?? 'SELECTING',
      guestRequestId: request.requestId ?? null,
      expiresAt: now + WP15_PRESET_DEFAULT_TTL_SEC * 1000,
      updatedAt: now,
    });
    const updated = await repos.wp15.presetMatches.findById(target.id);
    if (!updated) throw appError('INTERNAL_ERROR', '预设对决状态读取失败');
    return buildPresetMutation(repos, updated, playerId);
  }
  const id = randomUUID();
  const inserted = await repos.wp15.presetMatches.insert({
    id,
    inviteCode: await allocateInviteCode(repos),
    hostId: playerId,
    guestId: null,
    status: 'OPEN',
    hostPresetIdsJson: '[]',
    guestPresetIdsJson: '[]',
    hostFormationJson: '[]',
    guestFormationJson: '[]',
    hostRewardsJson: '[]',
    guestRewardsJson: '[]',
    hostRequestId: request.requestId ?? null,
    expiresAt: now + WP15_PRESET_DEFAULT_TTL_SEC * 1000,
    createdAt: now,
    updatedAt: now,
  });
  if (!inserted) throw appError('INTERNAL_ERROR', '预设对决创建失败');
  return buildPresetMutation(repos, inserted, playerId);
}

function applyPresetRoll(
  row: P9Wp15PresetMatchRow,
  seed: number,
  now: number,
): {
  seed: number;
  hostDice: number;
  guestDice: number;
  firstMover: BattleSide;
  status: PresetMatchView['status'];
} {
  const dice = resolvePresetDuelDice(seed);
  const nextStatus = transitionPresetDuelStatus(row.status as PresetMatchView['status'], 'roll');
  if (nextStatus !== 'POSITIONING') throw appError('INTERNAL_ERROR', '预设对决掷骰状态机异常');
  return {
    seed,
    hostDice: dice.hostDice,
    guestDice: dice.guestDice,
    firstMover: dice.firstMover,
    status: nextStatus,
  };
}

export async function selectPresetGenerals(
  repos: Repositories,
  tables: LoadedTables,
  seedConfig: Wp15SocialSeed,
  playerId: string,
  matchId: string,
  request: PresetDuelSelectRequest,
  now: number,
  nextSeed: () => number,
): Promise<PresetDuelMutationResponse> {
  await expireDuePresetMatches(repos, now);
  const row = await repos.wp15.presetMatches.findById(matchId);
  if (!row) throw appError('NOT_FOUND', '预设对决不存在', { matchId });
  assertPresetParticipant(row, playerId);
  if (row.status === 'EXPIRED') throw appError('EVENT_EXPIRED', '预设对决已超时', { matchId });
  if (row.status === 'FINISHED') return buildPresetMutation(repos, row, playerId);
  const pool = buildPresetPool(tables, seedConfig);
  const validIds = new Set(pool.map((item) => item.id));
  if (request.presetIds.some((id) => !validIds.has(id))) {
    throw appError('VALIDATION_ERROR', '选将包含不存在的预设武将');
  }
  if (request.presetIds.length !== 3 || new Set(request.presetIds).size !== 3) {
    throw appError('VALIDATION_ERROR', '预设对决必须选择 3 名不同的预设武将');
  }
  const isHost = row.hostId === playerId;
  if (row.status !== 'SELECTING') {
    if (row.status === 'POSITIONING') {
      const already = parsePresetIds(isHost ? row.hostPresetIdsJson : row.guestPresetIdsJson);
      if (already.join(',') === request.presetIds.join(',')) {
        return buildPresetMutation(repos, row, playerId);
      }
    }
    throw appError('CONFLICT', '当前预设对决阶段不能选将', { status: row.status });
  }
  const hostPresetIds = isHost ? [...request.presetIds] : parsePresetIds(row.hostPresetIdsJson);
  const guestPresetIds = isHost ? parsePresetIds(row.guestPresetIdsJson) : [...request.presetIds];
  const patch: Parameters<typeof repos.wp15.presetMatches.update>[1] = {
    hostPresetIdsJson: JSON.stringify(hostPresetIds),
    guestPresetIdsJson: JSON.stringify(guestPresetIds),
    updatedAt: now,
  };
  if (hostPresetIds.length === 3 && guestPresetIds.length === 3) {
    const rolled = applyPresetRoll(row, nextSeed() >>> 0, now);
    Object.assign(patch, {
      status: rolled.status,
      seed: rolled.seed,
      hostDice: rolled.hostDice,
      guestDice: rolled.guestDice,
      firstMover: rolled.firstMover,
      expiresAt: now + WP15_PRESET_DEFAULT_TTL_SEC * 1000,
    });
  }
  await repos.wp15.presetMatches.update(row.id, patch);
  const updated = await repos.wp15.presetMatches.findById(row.id);
  if (!updated) throw appError('INTERNAL_ERROR', '预设对决状态读取失败');
  return buildPresetMutation(repos, updated, playerId);
}

export async function rollPresetDuel(
  repos: Repositories,
  playerId: string,
  matchId: string,
  now: number,
  nextSeed: () => number,
): Promise<PresetDuelMutationResponse> {
  await expireDuePresetMatches(repos, now);
  const row = await repos.wp15.presetMatches.findById(matchId);
  if (!row) throw appError('NOT_FOUND', '预设对决不存在', { matchId });
  assertPresetParticipant(row, playerId);
  if (row.status === 'EXPIRED') throw appError('EVENT_EXPIRED', '预设对决已超时', { matchId });
  if (row.status === 'POSITIONING' || row.status === 'FINISHED') {
    return buildPresetMutation(repos, row, playerId);
  }
  if (row.status !== 'SELECTING') {
    throw appError('PREREQUISITE_NOT_MET', '加入对决并完成选将后才能掷骰', { status: row.status });
  }
  if (parsePresetIds(row.hostPresetIdsJson).length !== 3 || parsePresetIds(row.guestPresetIdsJson).length !== 3) {
    throw appError('PREREQUISITE_NOT_MET', '双方都完成选将后才能掷骰');
  }
  const rolled = applyPresetRoll(row, nextSeed() >>> 0, now);
  await repos.wp15.presetMatches.update(row.id, {
    status: rolled.status,
    seed: rolled.seed,
    hostDice: rolled.hostDice,
    guestDice: rolled.guestDice,
    firstMover: rolled.firstMover,
    expiresAt: now + WP15_PRESET_DEFAULT_TTL_SEC * 1000,
    updatedAt: now,
  });
  const updated = await repos.wp15.presetMatches.findById(row.id);
  if (!updated) throw appError('INTERNAL_ERROR', '预设对决状态读取失败');
  return buildPresetMutation(repos, updated, playerId);
}

function buildPresetUnitSnapshot(
  tables: LoadedTables,
  entry: PresetGeneralView,
  side: BattleSide,
  slot: number,
) {
  const hero = tables.heroesById.get(entry.heroTemplateId);
  if (!hero) throw appError('INTERNAL_ERROR', `预设武将引用了不存在的模板: ${entry.heroTemplateId}`);
  const stats = computeHeroStats({ hero, level: entry.level, star: entry.star });
  return createBattleUnitSnapshot({
    id: `${side === 'PLAYER' ? 'preset_host' : 'preset_guest'}_${slot}_${entry.id}`,
    side,
    slot,
    hero,
    stats,
    tables,
    name: entry.name,
  });
}

export async function placePresetFormation(
  repos: Repositories,
  tables: LoadedTables,
  seedConfig: Wp15SocialSeed,
  playerId: string,
  matchId: string,
  formation: readonly PresetFormationSlot[],
  now: number,
): Promise<PresetDuelMutationResponse> {
  await expireDuePresetMatches(repos, now);
  const row = await repos.wp15.presetMatches.findById(matchId);
  if (!row) throw appError('NOT_FOUND', '预设对决不存在', { matchId });
  assertPresetParticipant(row, playerId);
  if (row.status === 'EXPIRED') throw appError('EVENT_EXPIRED', '预设对决已超时', { matchId });
  if (row.status === 'FINISHED') return buildPresetMutation(repos, row, playerId);
  if (row.status !== 'POSITIONING') {
    throw appError('PREREQUISITE_NOT_MET', '双方选将并掷骰后才能布阵', { status: row.status });
  }
  const isHost = row.hostId === playerId;
  const selected = parsePresetIds(isHost ? row.hostPresetIdsJson : row.guestPresetIdsJson);
  const chosen = formation.map((item) => item.presetId).sort((a, b) => a - b);
  if (chosen.join(',') !== [...selected].sort((a, b) => a - b).join(',')) {
    throw appError('FORMATION_INVALID', '上阵预设武将必须与已选 3 名武将完全一致');
  }
  const hostFormation = isHost ? [...formation] : parsePresetFormation(row.hostFormationJson);
  const guestFormation = isHost ? parsePresetFormation(row.guestFormationJson) : [...formation];
  const patch: Parameters<typeof repos.wp15.presetMatches.update>[1] = {
    hostFormationJson: JSON.stringify(hostFormation),
    guestFormationJson: JSON.stringify(guestFormation),
    updatedAt: now,
  };
  if (hostFormation.length === 3 && guestFormation.length === 3) {
    const pool = buildPresetPool(tables, seedConfig);
    const byId = new Map(pool.map((item) => [item.id, item]));
    const hostUnits = hostFormation.map((slot) => {
      const entry = byId.get(slot.presetId);
      if (!entry) throw appError('INTERNAL_ERROR', `预设池缺少 ${slot.presetId}`);
      return buildPresetUnitSnapshot(tables, entry, 'PLAYER', slot.slot);
    });
    const guestUnits = guestFormation.map((slot) => {
      const entry = byId.get(slot.presetId);
      if (!entry) throw appError('INTERNAL_ERROR', `预设池缺少 ${slot.presetId}`);
      return buildPresetUnitSnapshot(tables, entry, 'ENEMY', slot.slot);
    });
    if (row.seed === null || (row.firstMover !== 'PLAYER' && row.firstMover !== 'ENEMY')) {
      throw appError('INTERNAL_ERROR', '预设对决缺少骰子/先手结果');
    }
    const report = simulateBattle({
      mode: 'PVP',
      seed: row.seed,
      firstMover: row.firstMover,
      units: [...hostUnits, ...guestUnits],
    });
    const hostWon = report.summary.winnerSide === 'PLAYER';
    const hostRewards: Reward[] = [
      {
        type: 'COPPER',
        amount: hostWon ? WP15_PRESET_WIN_REWARD_COPPER : WP15_PRESET_LOSS_REWARD_COPPER,
      },
    ];
    const guestRewards: Reward[] = [
      {
        type: 'COPPER',
        amount: hostWon ? WP15_PRESET_LOSS_REWARD_COPPER : WP15_PRESET_WIN_REWARD_COPPER,
      },
    ];
    if (!row.guestId) throw appError('CONFLICT', '预设对决缺少对手');
    await applyRewards(repos, tables, row.hostId, hostRewards, now);
    await applyRewards(repos, tables, row.guestId, guestRewards, now);
    const hostReplayId = randomUUID();
    const guestReplayId = randomUUID();
    await repos.replays.create({
      id: hostReplayId,
      playerId: row.hostId,
      opponentId: row.guestId,
      mode: 'PVP',
      stageId: WP15_PRESET_DUEL_STAGE_ID,
      seed: row.seed,
      won: hostWon,
      reportJson: JSON.stringify(report),
      rewardsJson: JSON.stringify(hostRewards),
      createdAt: now,
    });
    await repos.replays.create({
      id: guestReplayId,
      playerId: row.guestId,
      opponentId: row.hostId,
      mode: 'PVP',
      stageId: WP15_PRESET_DUEL_STAGE_ID,
      seed: row.seed,
      won: !hostWon,
      reportJson: JSON.stringify(report),
      rewardsJson: JSON.stringify(guestRewards),
      createdAt: now,
    });
    const nextStatus = transitionPresetDuelStatus('POSITIONING', 'finish');
    if (nextStatus !== 'FINISHED') throw appError('INTERNAL_ERROR', '预设对决结算状态机异常');
    Object.assign(patch, {
      status: nextStatus,
      winnerSide: report.summary.winnerSide,
      reportJson: JSON.stringify(report),
      hostReplayId,
      guestReplayId,
      hostRewardsJson: JSON.stringify(hostRewards),
      guestRewardsJson: JSON.stringify(guestRewards),
      finishedAt: now,
    });
  }
  await repos.wp15.presetMatches.update(row.id, patch);
  const updated = await repos.wp15.presetMatches.findById(row.id);
  if (!updated) throw appError('INTERNAL_ERROR', '预设对决状态读取失败');
  return buildPresetMutation(repos, updated, playerId);
}

export async function cancelPresetDuel(
  repos: Repositories,
  playerId: string,
  matchId: string,
  now: number,
): Promise<PresetDuelMutationResponse> {
  await expireDuePresetMatches(repos, now);
  const row = await repos.wp15.presetMatches.findById(matchId);
  if (!row) throw appError('NOT_FOUND', '预设对决不存在', { matchId });
  assertPresetParticipant(row, playerId);
  if (row.status === 'CANCELLED') return buildPresetMutation(repos, row, playerId);
  if (row.status === 'EXPIRED') throw appError('EVENT_EXPIRED', '预设对决已超时', { matchId });
  const next = transitionPresetDuelStatus(row.status as PresetMatchView['status'], 'cancel');
  if (!next) throw appError('CONFLICT', '当前预设对决状态无法取消', { status: row.status });
  await repos.wp15.presetMatches.update(row.id, { status: next, updatedAt: now });
  const updated = await repos.wp15.presetMatches.findById(row.id);
  if (!updated) throw appError('INTERNAL_ERROR', '预设对决状态读取失败');
  return buildPresetMutation(repos, updated, playerId);
}

/* -------------------------------------------------------------------------- */
/* 英雄雕像膜拜                                                                 */
/* -------------------------------------------------------------------------- */

const WORSHIP_MODE_DESCRIPTIONS: Record<string, string> = {
  GLOBAL: '面向全服武道冠军的膜拜雕像，每日 05:00 刷新。',
  SERVER_GLORY: '面向本服荣耀冠军的膜拜雕像，每日 05:00 刷新。',
  SOLITARY: '面向独孤求败的膜拜雕像，每日 05:00 刷新。',
};

const WORSHIP_MODE_LABELS: Record<string, string> = {
  GLOBAL: '全服膜拜',
  SERVER_GLORY: '本服荣耀',
  SOLITARY: '独孤求败',
};

function buildStatueView(
  bonus: Wp15HeroStatueBonus,
  playerUsed: number,
  statueUsed: number,
): HeroStatueView {
  const info = getHeroStatueProfile(bonus.id, bonus.buildingId);
  const availability = resolveWorshipAvailability({
    playerUsed,
    statueUsed,
    dailyLimit: WP15_WORSHIP_DAILY_LIMIT,
    statueCap: WP15_WORSHIP_STATUE_CAP,
  });
  return {
    id: String(bonus.id),
    buildingId: bonus.buildingId,
    mode: info.mode,
    modeLabel: info.modeLabel,
    grade: info.grade,
    name: info.name,
    description: info.description,
    rewards: buildStatueWorshipRewards(bonus),
    todayGlobalCount: statueUsed,
    remainingGlobal: availability.remainingGlobal,
    remainingForPlayer: availability.remainingToday,
    archived: availability.archived,
    available: availability.available,
  };
}

function findStatueBonus(
  seedConfig: Wp15SocialSeed,
  statueKey: string,
): Wp15HeroStatueBonus | null {
  const normalized = statueKey.trim();
  return (
    seedConfig.heroStatueBonuses.find(
      (row) => String(row.id) === normalized || String(row.buildingId) === normalized,
    ) ?? null
  );
}

async function loadStatueChampion(repos: Repositories): Promise<Wp15PlayerSummary | null> {
  const entries = await repos.p5.arena.listEntries();
  const top = entries.find((entry) => entry.rank > 0);
  if (!top) return null;
  return {
    id: top.playerId,
    name: top.name,
    level: top.level,
    combatPower: top.combatPower,
  };
}

export async function getHeroStatues(
  repos: Repositories,
  seedConfig: Wp15SocialSeed,
  playerId: string,
  now: number,
): Promise<HeroStatuesResponse> {
  const cycleKey = worshipCycleKey(now);
  const [counts, todayUsed, champion] = await Promise.all([
    repos.wp15.worship.countsByStatueCycle(cycleKey),
    repos.wp15.worship.countPlayerCycle(playerId, cycleKey),
    loadStatueChampion(repos),
  ]);
  const statues = seedConfig.heroStatueBonuses.map((bonus) =>
    buildStatueView(bonus, todayUsed, counts[String(bonus.id)] ?? 0),
  );
  const modes = (['GLOBAL', 'SERVER_GLORY', 'SOLITARY'] as const).map((mode) => {
    const statueIds = statues.filter((statue) => statue.mode === mode).map((statue) => statue.id);
    return {
      mode,
      label: WORSHIP_MODE_LABELS[mode] ?? mode,
      description: WORSHIP_MODE_DESCRIPTIONS[mode] ?? '',
      statueIds,
      available: statues.some((statue) => statue.mode === mode && statue.available),
    };
  });
  return {
    cycleKey,
    nextResetAt: nextWorshipResetAt(now),
    dailyLimit: WP15_WORSHIP_DAILY_LIMIT,
    globalCap: WP15_WORSHIP_STATUE_CAP,
    todayUsed,
    remainingToday: Math.max(0, WP15_WORSHIP_DAILY_LIMIT - todayUsed),
    champion,
    modes,
    statues,
  };
}

async function buildWorshipResponseFromRow(
  repos: Repositories,
  tables: LoadedTables,
  seedConfig: Wp15SocialSeed,
  playerId: string,
  row: P9Wp15StatueWorshipRow,
  now: number,
  idempotent: boolean,
): Promise<HeroStatueWorshipResponse> {
  const bonus = findStatueBonus(seedConfig, row.statueId);
  if (!bonus) throw appError('INTERNAL_ERROR', `雕像配置缺失: ${row.statueId}`);
  const statue = buildStatueView(bonus, row.playerDaySeq, row.statueCycleSeq);
  const playerState = await settlePlayerState(repos, tables, playerId, now);
  return {
    statue,
    rewards: parseRewards(row.rewardJson),
    todayUsed: row.playerDaySeq,
    remainingToday: Math.max(0, WP15_WORSHIP_DAILY_LIMIT - row.playerDaySeq),
    statueCount: row.statueCycleSeq,
    statueArchived: row.statueCycleSeq >= WP15_WORSHIP_STATUE_CAP,
    cycleKey: row.cycleKey,
    nextResetAt: nextWorshipResetAt(now),
    sourceAction: 'Tianxiadiyi',
    idempotent,
    playerState,
  };
}

export async function worshipHeroStatue(
  repos: Repositories,
  tables: LoadedTables,
  seedConfig: Wp15SocialSeed,
  playerId: string,
  statueKey: string,
  requestIdInput: string | undefined,
  now: number,
): Promise<HeroStatueWorshipResponse> {
  const bonus = findStatueBonus(seedConfig, statueKey);
  if (!bonus) throw appError('NOT_FOUND', `英雄雕像不存在: ${statueKey}`, { statueId: statueKey });
  const requestId = requestIdInput ?? randomUUID();
  await ensureProfile(repos, playerId, now);
  await repos.wp15.profiles.findByPlayerIdForUpdate(playerId);

  const existing = await repos.wp15.worship.findByPlayerRequestId(playerId, requestId);
  if (existing) {
    return buildWorshipResponseFromRow(repos, tables, seedConfig, playerId, existing, now, true);
  }

  const cycleKey = worshipCycleKey(now);
  const [playerUsed, statueUsed] = await Promise.all([
    repos.wp15.worship.countPlayerCycle(playerId, cycleKey),
    repos.wp15.worship.countStatueCycle(cycleKey, String(bonus.id)),
  ]);
  if (playerUsed >= WP15_WORSHIP_DAILY_LIMIT) {
    throw appError('PREREQUISITE_NOT_MET', '今日膜拜次数已用完，请待 05:00 重置', {
      reason: 'DAILY_LIMIT',
      limit: WP15_WORSHIP_DAILY_LIMIT,
      resetAt: nextWorshipResetAt(now),
    });
  }
  if (statueUsed >= WP15_WORSHIP_STATUE_CAP) {
    throw appError('PREREQUISITE_NOT_MET', '该英雄雕像今日已被膜拜 30 次并收回，请待 05:00 重置', {
      reason: 'STATUE_RECALLED',
      limit: WP15_WORSHIP_STATUE_CAP,
      resetAt: nextWorshipResetAt(now),
    });
  }
  const rewards = buildStatueWorshipRewards(bonus);
  if (rewards.length === 0) {
    throw appError('INTERNAL_ERROR', `雕像奖励配置无效: ${bonus.id}`);
  }
  await applyRewards(repos, tables, playerId, rewards, now);
  const info = getHeroStatueProfile(bonus.id, bonus.buildingId);
  let inserted: P9Wp15StatueWorshipRow | null;
  try {
    inserted = await repos.wp15.worship.insert({
      playerId,
      cycleKey,
      statueId: String(bonus.id),
      buildingId: bonus.buildingId,
      mode: info.mode,
      rewardJson: JSON.stringify(rewards),
      playerDaySeq: playerUsed + 1,
      statueCycleSeq: statueUsed + 1,
      requestId,
      createdAt: now,
    });
  } catch {
    throw appError('CONFLICT', '膜拜人数拥挤，请稍后重试');
  }
  if (!inserted) throw appError('INTERNAL_ERROR', '膜拜记录写入失败');
  return buildWorshipResponseFromRow(repos, tables, seedConfig, playerId, inserted, now, false);
}

/* -------------------------------------------------------------------------- */
/* 战力构成 / 对比                                                              */
/* -------------------------------------------------------------------------- */

const STAT_METRIC_WEIGHTS: Readonly<Record<string, number>> = Object.freeze({
  HP: 0.2,
  ATK: 5,
  DEF: 3,
  SPEED: 3,
  CRIT_RATE: 500,
  CRIT_DAMAGE: 150,
  DODGE_RATE: 300,
  BLOCK_RATE: 300,
});

function weightedBonusMetric(bonuses: readonly { stat: string; value: number }[]): number {
  let total = 0;
  for (const bonus of bonuses) {
    total += Math.max(0, bonus.value) * (STAT_METRIC_WEIGHTS[bonus.stat] ?? 1);
  }
  return Math.round(total);
}

function weightedPctMetric(pct: object): number {
  let total = 0;
  for (const value of Object.values(pct)) {
    if (typeof value === 'number' && Number.isFinite(value) && value > 0) {
      total += value * 1000;
    }
  }
  return Math.round(total);
}

async function computeCombatPowerBreakdownInternal(
  repos: Repositories,
  tables: LoadedTables,
  seedConfig: Wp15SocialSeed,
  playerId: string,
): Promise<CombatPowerBreakdownResponse> {
  const player = await repos.players.findById(playerId);
  if (!player) throw appError('NOT_FOUND', '玩家不存在');
  const [
    buildings,
    techSpiritRow,
    heroRows,
    formationRow,
    talentBonuses,
    forms,
    skills,
    wp8ModifierSummary,
    wp9Modifiers,
    godListBonuses,
    spiritRow,
    spiritsParity,
  ] = await Promise.all([
    repos.buildings.listByPlayer(playerId),
    repos.techSpirit.findByPlayerId(playerId),
    repos.heroes.listByPlayer(playerId),
    repos.formations.findByPlayerId(playerId),
    loadMainHeroTalentBonuses(repos, playerId),
    repos.mainHero.listForms(playerId),
    repos.mainHero.listSkills(playerId),
    loadWp8ModifierSummary(repos, tables, playerId),
    loadWp9ModifierSet(repos, tables, playerId),
    loadWp14aGodListBonuses(repos, tables, playerId),
    repos.spiritStates.findByPlayerId(playerId),
    loadSpiritsParity(tables.dir),
  ]);
  const techSpirit = parseTechSpiritRow(techSpiritRow);
  const effects = summarizeBuildingEffects(tables, buildings);
  // ref: data/tables/seed/buildings.json bld_forge effects EQUIP_ENHANCE_PCT（铁匠铺强化收益进入战力拆分）
  const wp10BonusesByHeroId = await loadWp10HeroBonusesMap(repos, tables.dir, playerId, {
    equipEnhancePct: effects.equipEnhancePct,
  });
  const teamAttributeBonuses = await loadTeamAttributeBonuses(repos, tables.dir, playerId, {
    spiritsParity,
    spiritRow,
    tables,
  });
  const roster = computeRoster(
    tables,
    buildings,
    techSpirit,
    heroRows,
    formationRow,
    player.fairyId ?? null,
    talentBonuses,
    wp8ModifierSummary,
    wp9Modifiers,
    wp10BonusesByHeroId,
    godListBonuses,
    teamAttributeBonuses,
  );
  const formedIds = new Set(roster.formation.map((slot) => slot.heroId));

  let wp10TechPctMetric = 0;
  let legionTechPctMetric = 0;
  let equipmentMetric = 0;
  let artifactMetric = 0;
  let amuletMetric = 0;
  try {
    const [wp10Tables, wp10EquipRows, wp10AmuletRows, wp10ArtifactRows, wp10GemRows, wp10RuneRows, wp10TechNodes, wp13Catalog, guildTechLevels] =
      await Promise.all([
        loadWp10Tables(tables.dir),
        repos.wp10.equipment.listByPlayer(playerId),
        repos.wp10.amulets.listByPlayer(playerId),
        repos.wp10.artifacts.listByPlayer(playerId),
        repos.wp10.gems.listByPlayer(playerId),
        repos.wp10.runes.listByPlayer(playerId),
        repos.wp10.techNodes.listByPlayer(playerId),
        loadWp13Catalog({ tables: { dir: tables.dir } }),
        repos.teamAttributeSources.listGuildTechs(playerId),
      ]);

    const techLevels: Record<string, number> = {};
    for (const row of wp10TechNodes) {
      if (row.level > 0) techLevels[String(row.nodeId)] = row.level;
    }
    const wp10Tech = computeTechTreeBonuses(wp10Tables, techLevels);
    wp10TechPctMetric = weightedPctMetric(wp10Tech.percentage);

    const guildTechTemplates = (wp13Catalog.tables.guild_tech_templates ?? []).map((row) => ({
      id: Number(row.id),
      ...(typeof row.param1 === 'number' ? { param1: row.param1 } : {}),
    }));
    const legionTech = resolveLegionTechAttributeBonuses(guildTechTemplates, guildTechLevels);
    legionTechPctMetric = weightedPctMetric(legionTech.percentageBonuses);

    for (const heroId of formedIds) {
      const equipped = wp10EquipRows.filter((row) => row.equippedHeroId === heroId);
      let equipPct = emptyWp10Percentage();
      const equipFlats: { stat: string; value: number }[] = [];
      for (const row of equipped) {
        equipFlats.push(
          ...getEquipmentMainStatBonuses(wp10Tables, {
            templateId: row.templateId,
            enhanceLevel: row.enhanceLevel,
          }),
        );
        const forgeRank = getEquipmentForgeRankBonuses(wp10Tables, {
          equipmentType: row.equipmentType,
          rank: row.rank,
        });
        equipFlats.push(...forgeRank.flatBonuses);
        equipPct = mergeWp10Percentage(equipPct, forgeRank.percentageBonuses);
      }
      const activation = computeEquipmentSetActivation(
        wp10Tables,
        equipped.map((row) => row.setId),
      );
      for (const effect of activation.effects) {
        equipFlats.push(...effect.flatBonuses);
        equipPct = mergeWp10Percentage(equipPct, effect.percentageBonuses);
      }
      const heroRunes = wp10RuneRows
        .filter((row) => row.equippedHeroId === heroId)
        .map((row) => ({ runeType: row.runeType, rank: row.rank }));
      const runeSet = resolveActiveWp10RuneSet(wp10Tables, heroRunes);
      if (runeSet) {
        const damage = runeSet.bonuses.find((entry) => entry.spec === 16)?.param ?? runeSet.bonuses[0]?.param ?? 0;
        const guard = runeSet.bonuses.find((entry) => entry.spec === 17)?.param ?? runeSet.bonuses[1]?.param ?? 0;
        equipPct.dmgBonus = (equipPct.dmgBonus ?? 0) + damage / 100;
        equipPct.dmgReduction = (equipPct.dmgReduction ?? 0) + guard / 100;
      }
      equipmentMetric += weightedBonusMetric(equipFlats) + weightedPctMetric(equipPct);

      const amulet = wp10AmuletRows.find((row) => row.equippedHeroId === heroId);
      if (amulet) {
        let amuletPct = emptyWp10Percentage();
        const socketed = wp10GemRows.filter((gem) => gem.equippedAmuletId === amulet.id);
        for (const gem of socketed) {
          const template = wp10Tables.gem_templates.find((row) => row.id === gem.templateId);
          if (!template) continue;
          const propertyIds = [template.idproperty1, template.idproperty2, template.idproperty3].filter(
            (value): value is number => typeof value === 'number' && value > 0,
          );
          const factor = 1 + Math.max(0, gem.level - 1) * 0.25;
          for (const propertyId of propertyIds) {
            const property = wp10Tables.gem_propertys.find((row) => row.id === propertyId);
            if (!property) continue;
            addTechParamToPercentage(amuletPct, property.property_name, property.property_value * factor);
          }
        }
        if (amulet.activeGemSuitId) {
          const suit = wp10Tables.gem_suits.find((row) => String(row.id) === amulet.activeGemSuitId);
          if (suit && doesGemSuitMatch(wp10Tables, suit, socketed.map((gem) => ({ templateId: gem.templateId, level: gem.level })))) {
            if (suit.property_name && typeof suit.property_value === 'number') {
              addTechParamToPercentage(amuletPct, suit.property_name, suit.property_value);
            }
            amuletPct.dmgBonus = (amuletPct.dmgBonus ?? 0) + (suit.quality ?? 2) * 0.005;
          }
        }
        const amuletSelf = getAmuletAttributeBonuses(wp10Tables, {
          templateId: amulet.templateId,
          rank: amulet.rank,
          specialId: amulet.specialId,
        });
        amuletPct = mergeWp10Percentage(amuletPct, amuletSelf.percentageBonuses);
        amuletMetric +=
          Math.max(0, Math.floor(amulet.rank)) * 10 +
          weightedBonusMetric(amuletSelf.flatBonuses) +
          weightedPctMetric(amuletPct);
      }

      const artifact = wp10ArtifactRows.find((row) => row.equippedHeroId === heroId);
      if (artifact) {
        const artifactBonuses = getArtifactAttributeBonuses(
          wp10Tables,
          artifact.templateId,
          artifact.level,
          artifact.forgeLevel,
        );
        artifactMetric +=
          Math.max(0, Math.floor(artifact.level)) * 5 +
          Math.max(0, Math.floor(artifact.forgeLevel)) * 10 +
          weightedBonusMetric(artifactBonuses.flatBonuses) +
          weightedPctMetric(artifactBonuses.percentageBonuses);
      }
    }
  } catch {
    for (const heroId of formedIds) {
      const bonus = wp10BonusesByHeroId.get(heroId);
      if (bonus) equipmentMetric += weightedBonusMetric(bonus.flatBonuses);
    }
  }

  const startechMetric =
    Object.values(techSpirit.techLevels).reduce((sum, level) => sum + Math.max(0, Math.floor(level)), 0) +
    Object.values(techSpirit.starSpiritNodes).reduce((sum, level) => sum + Math.max(0, Math.floor(level)) * 10, 0) +
    Math.max(0, Math.round(effects.armyAtkPct + effects.armyDefPct + effects.armyHpPct)) +
    wp10TechPctMetric +
    legionTechPctMetric;

  const spiritSpecBonuses = spiritRow ? resolveSpiritSpecBonuses(spiritsParity, spiritRow) : undefined;
  const spiritSpecPctMetric = spiritSpecBonuses
    ? Math.round(
        ((spiritSpecBonuses.percentageBonuses.atkPct ?? 0) +
          (spiritSpecBonuses.percentageBonuses.defPct ?? 0) +
          (spiritSpecBonuses.percentageBonuses.hpPct ?? 0)) *
          1000,
      )
    : 0;
  const spiritMetric = spiritRow
    ? Math.max(0, Math.floor(spiritRow.level)) * 10 +
      (spiritSpecBonuses ? weightedBonusMetric(spiritSpecBonuses.flatBonuses) : 0) +
      spiritSpecPctMetric
    : 0;
  const ownedTemplates = new Set(heroRows.map((row) => row.templateId)).size;
  const recruitMetric =
    ownedTemplates * 10 +
    heroRows.reduce((sum, row) => sum + Math.max(1, Math.floor(row.level)), 0);

  const divinestarMetric = forms.length * 1000 + skills.length * 200 + (formationRow ? 1 : 0);
  const armystarMetric = talentBonuses
    ? Math.round(
        talentBonuses.hpPct * 100 +
          talentBonuses.atkPct * 100 +
          talentBonuses.defPct * 100 +
          talentBonuses.spdFlat * 10 +
          talentBonuses.critRateBonus * 1000,
      )
    : 0;
  const metricByKey: Record<string, number> = {
    startech: startechMetric,
    equipment: equipmentMetric,
    spirit: spiritMetric,
    recruit: recruitMetric,
    artifact: artifactMetric,
    amulet: amuletMetric,
    divinestar: divinestarMetric,
    armystar: armystarMetric,
  };

  const benchmarkRow = selectBattleValueBenchmark(seedConfig.battleValues, roster.combatPower);
  const maxByColumn = new Map<string, number>();
  for (const category of seedConfig.valueCategories) {
    const maxValue = Math.max(...seedConfig.battleValues.map((row) => battleValueMetric(row, category.valueColumn)));
    maxByColumn.set(category.key, maxValue);
  }
  const items = seedConfig.valueCategories.map((category: Wp15ValueCategory) => {
    const rowValue = battleValueMetric(benchmarkRow, category.valueColumn);
    const fallback = maxByColumn.get(category.key) ?? 0;
    return {
      category,
      metric: Math.max(0, Math.floor(metricByKey[category.key] ?? 0)),
      benchmark: rowValue > 0 ? rowValue : fallback,
    };
  });
  return buildCombatPowerBreakdown({
    playerId,
    totalCombatPower: roster.combatPower,
    benchmarkRowId: benchmarkRow.id,
    benchmarkBattleValue: benchmarkRow.battleValue,
    items,
  });
}

export async function getCombatPowerBreakdown(
  repos: Repositories,
  tables: LoadedTables,
  seedConfig: Wp15SocialSeed,
  playerId: string,
  now: number,
): Promise<CombatPowerBreakdownResponse> {
  const playerState = await settlePlayerState(repos, tables, playerId, now);
  void playerState;
  return computeCombatPowerBreakdownInternal(repos, tables, seedConfig, playerId);
}

export async function compareCombatPower(
  repos: Repositories,
  tables: LoadedTables,
  seedConfig: Wp15SocialSeed,
  playerId: string,
  targetPlayerId: string,
  now: number,
): Promise<CombatPowerCompareResponse> {
  if (targetPlayerId !== playerId) {
    const target = await repos.players.findById(targetPlayerId);
    if (!target) throw appError('NOT_FOUND', '对比目标玩家不存在', { targetPlayerId });
  }
  await settlePlayerState(repos, tables, playerId, now);
  const mine = await computeCombatPowerBreakdownInternal(repos, tables, seedConfig, playerId);
  const target = await computeCombatPowerBreakdownInternal(repos, tables, seedConfig, targetPlayerId);
  return buildCombatPowerCompare(mine, target, now);
}

/* -------------------------------------------------------------------------- */
/* 战报收藏 / 公开分享                                                          */
/* -------------------------------------------------------------------------- */

interface ReportInspection {
  report: BattleReport | null;
  engineVersion: string | null;
  compatible: boolean;
  message: string | null;
}

function inspectReport(raw: string): ReportInspection {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw) as unknown;
  } catch {
    return {
      report: null,
      engineVersion: null,
      compatible: false,
      message: '战报数据损坏，无法回放',
    };
  }
  const engineVersion =
    parsed && typeof parsed === 'object' && typeof (parsed as { engineVersion?: unknown }).engineVersion === 'string'
      ? (parsed as { engineVersion: string }).engineVersion
      : null;
  const compatible = isBattleReportCompatible(engineVersion, ENGINE_VERSION);
  if (!compatible) {
    return {
      report: null,
      engineVersion,
      compatible: false,
      message: `该战报由旧引擎 ${engineVersion ?? '未知版本'} 生成，与当前引擎 ${ENGINE_VERSION} 不兼容，仅可查看摘要。`,
    };
  }
  const result = BattleReportSchema.safeParse(parsed);
  if (!result.success) {
    return {
      report: null,
      engineVersion,
      compatible: true,
      message: '战报结构校验失败，无法回放',
    };
  }
  return { report: result.data, engineVersion, compatible: true, message: null };
}

function describeReportSource(stageId: string | null): { source: string; label: string } {
  if (stageId === WP15_DUEL_STAGE_ID) return { source: 'wp15_duel', label: '好友切磋' };
  if (stageId === WP15_PRESET_DUEL_STAGE_ID) return { source: 'wp15_preset_duel', label: '预设对决' };
  if (stageId && stageId.startsWith('draft_duel')) return { source: 'wp15_draft_duel', label: '校场夺帅' };
  if (stageId === 'arena') return { source: 'arena', label: '神将榜' };
  if (!stageId) return { source: 'other', label: '综合战报' };
  if (stageId.startsWith('stage_')) return { source: 'campaign', label: '征战天下' };
  if (stageId.startsWith('wp12_patrol:')) return { source: 'wp12_patrol', label: '主城巡查' };
  if (stageId.startsWith('wp13_ladder:')) return { source: 'wp13_ladder', label: '天梯对战' };
  if (stageId.startsWith('wp13_brawl:')) return { source: 'wp13_brawl', label: '比武大乱斗' };
  if (stageId.startsWith('wp13_pointrace:')) return { source: 'wp13_pointrace', label: '分组积分赛' };
  if (stageId.startsWith('wp13_rescue:')) return { source: 'wp13_rescue', label: '烽火驰援' };
  return { source: stageId, label: '玩法战报' };
}

function reportViewPath(reportId: string, token: string): string {
  return `/api/v1/reports/${encodeURIComponent(reportId)}/view?token=${encodeURIComponent(token)}`;
}

function toReportSummary(input: {
  replay: BattleReplayRow;
  owner: boolean;
  shareLink: P9Wp15ReportLinkRow | null;
  favorite: boolean;
  opponentName: string | null;
  now: number;
}): ReportSummary {
  const { replay, owner, shareLink, favorite, opponentName, now } = input;
  const inspection = inspectReport(replay.reportJson);
  const source = describeReportSource(replay.stageId);
  const shareExpiresAt = shareLink?.shareExpiresAt ?? null;
  const shareExpired =
    shareExpiresAt !== null &&
    shareLink !== null &&
    shareLink.shareToken !== null &&
    shareExpiresAt <= now;
  const share =
    owner && shareLink?.shareToken
      ? {
          active:
            shareLink.visibility === 'PUBLIC' &&
            isReportShareActive('PUBLIC', shareExpiresAt, now),
          visibility: shareLink.visibility === 'PUBLIC' ? ('PUBLIC' as const) : ('PRIVATE' as const),
          expiresAt: shareExpiresAt,
          token: shareLink.shareToken,
          url: reportViewPath(replay.id, shareLink.shareToken),
        }
      : null;
  return {
    id: replay.id,
    stageId: replay.stageId,
    mode: replay.mode === 'PVE' ? 'PVE' : 'PVP',
    source: source.source,
    sourceLabel: source.label,
    seed: replay.seed,
    won: replay.won,
    opponentId: replay.opponentId,
    opponentName,
    createdAt: replay.createdAt,
    engineVersion: inspection.engineVersion,
    compatible: inspection.compatible,
    expired: shareExpired,
    message: inspection.message ?? (shareExpired ? '分享链接已过期，请重新生成' : null),
    favorite,
    visibility: shareLink?.visibility === 'PUBLIC' ? 'PUBLIC' : 'PRIVATE',
    share,
  };
}

export async function listReports(
  repos: Repositories,
  playerId: string,
  scope: ReportScope,
  now: number,
): Promise<ReportListResponse> {
  const [ownRows, myLinks, publicLinks] = await Promise.all([
    repos.replays.listByPlayer(playerId, 50),
    repos.wp15.reportLinks.listByPlayer(playerId),
    repos.wp15.reportLinks.listPublicActive(now, 30),
  ]);
  const ownIds = new Set(ownRows.map((row) => row.id));
  const myLinkByReport = new Map(myLinks.map((link) => [link.reportId, link]));
  const publicByReport = new Map(publicLinks.map((link) => [link.reportId, link]));
  const candidateRows = new Map<string, BattleReplayRow>();
  for (const row of ownRows) candidateRows.set(row.id, row);

  const extraIds = new Set<string>();
  for (const link of myLinks) if (link.favorite && !ownIds.has(link.reportId)) extraIds.add(link.reportId);
  for (const link of publicLinks) if (!ownIds.has(link.reportId)) extraIds.add(link.reportId);
  for (const id of extraIds) {
    const row = await repos.replays.findById(id);
    if (row) candidateRows.set(row.id, row);
  }
  const opponentIds = [...candidateRows.values()]
    .map((row) => row.opponentId)
    .filter((id): id is string => id !== null);
  const opponentMap = await loadPlayerMap(repos, opponentIds);

  const summaries: ReportSummary[] = [];
  for (const replay of candidateRows.values()) {
    const owner = replay.playerId === playerId;
    const publicLink = publicByReport.get(replay.id) ?? null;
    const viewerLink = myLinkByReport.get(replay.id) ?? null;
    if (!owner && !publicLink && !viewerLink?.favorite) continue;
    const shareLink = owner ? viewerLink : publicLink;
    summaries.push(
      toReportSummary({
        replay,
        owner,
        shareLink,
        favorite: viewerLink?.favorite ?? false,
        opponentName: replay.opponentId ? (opponentMap.get(replay.opponentId)?.name ?? null) : null,
        now,
      }),
    );
  }
  summaries.sort((a, b) => b.createdAt - a.createdAt || b.id.localeCompare(a.id));
  const filtered = summaries.filter((item) => {
    if (scope === 'mine') return ownIds.has(item.id);
    if (scope === 'favorites') return item.favorite;
    if (scope === 'public') {
      return (item.visibility === 'PUBLIC' && item.share?.active === true) ||
        (!ownIds.has(item.id) && publicByReport.has(item.id));
    }
    return true;
  });
  return {
    scope,
    reports: filtered,
    totals: {
      mine: ownRows.length,
      favorites: myLinks.filter((link) => link.favorite).length,
      public: publicLinks.length,
    },
  };
}

export async function setReportFavorite(
  repos: Repositories,
  playerId: string,
  reportId: string,
  favorite: boolean,
  now: number,
): Promise<ReportFavoriteResponse> {
  const replay = await repos.replays.findById(reportId);
  if (!replay) throw appError('REPLAY_NOT_FOUND', '战报不存在', { reportId });
  const owner = replay.playerId === playerId;
  if (!owner) {
    const publicLink = await repos.wp15.reportLinks.findActivePublicByReportId(reportId, now);
    if (!publicLink) throw appError('FORBIDDEN', '该战报未公开分享，无法收藏');
  }
  const existing = await repos.wp15.reportLinks.findByReportAndPlayer(reportId, playerId);
  if (favorite) {
    if (existing?.favorite) {
      // 已收藏重复请求：幂等短路返回，不触发收藏上限（保持旧测试幂等语义）
      return { reportId, favorite: true, updatedAt: existing.updatedAt };
    }
    // ref: battle_report_storages.character_saved_limit = 5；收藏名额按近 72h 内有效收藏记录计算
    const myLinks = await repos.wp15.reportLinks.listByPlayer(playerId);
    const retentionFloor = now - 72 * 3600 * 1000;
    const favCount = myLinks.filter((link) => link.favorite && link.updatedAt >= retentionFloor).length;
    // ref: battle_report_storages.character_saved_limit = 5
    const savedLimit = 5;
    if (favCount >= savedLimit) {
      throw appError('CONFLICT', '保存战报数量已满，无法继续保存', {
        reason: 'SAVED_LIMIT',
        limit: savedLimit,
        textId: 745,
      });
    }
  }
  if (existing) {
    await repos.wp15.reportLinks.updateById(existing.id, { favorite, updatedAt: now });
  } else if (favorite) {
    await repos.wp15.reportLinks.insert({
      reportId,
      playerId,
      favorite: true,
      visibility: 'PRIVATE',
      createdAt: now,
      updatedAt: now,
    });
  }
  return { reportId, favorite, updatedAt: now };
}

export async function shareReport(
  repos: Repositories,
  playerId: string,
  reportId: string,
  input: { expiresInSec?: number; visibility?: 'PRIVATE' | 'PUBLIC' },
  now: number,
): Promise<ReportShareResponse> {
  const replay = await repos.replays.findById(reportId);
  if (!replay) throw appError('REPLAY_NOT_FOUND', '战报不存在', { reportId });
  if (replay.playerId !== playerId) throw appError('FORBIDDEN', '只有战报归属玩家可以创建分享');
  const inspection = inspectReport(replay.reportJson);
  if (!inspection.compatible || !inspection.report) {
    throw appError('PREREQUISITE_NOT_MET', inspection.message ?? '该战报与当前引擎不兼容，无法分享', {
      reason: 'ENGINE_VERSION_MISMATCH',
      engineVersion: inspection.engineVersion,
      currentEngineVersion: ENGINE_VERSION,
    });
  }
  const expiresInSec = Math.min(
    30 * 24 * 60 * 60,
    Math.max(60, Math.floor(input.expiresInSec ?? WP15_SHARE_DEFAULT_TTL_SEC)),
  );
  const expiresAt = now + expiresInSec * 1000;
  const visibility = input.visibility ?? 'PUBLIC';
  const token = randomBytes(24).toString('base64url');
  const existing = await repos.wp15.reportLinks.findByReportAndPlayer(reportId, playerId);
  if (existing) {
    await repos.wp15.reportLinks.updateById(existing.id, {
      shareToken: token,
      shareExpiresAt: expiresAt,
      visibility,
      updatedAt: now,
    });
  } else {
    await repos.wp15.reportLinks.insert({
      reportId,
      playerId,
      favorite: false,
      visibility,
      shareToken: token,
      shareExpiresAt: expiresAt,
      createdAt: now,
      updatedAt: now,
    });
  }
  return {
    reportId,
    token,
    url: reportViewPath(reportId, token),
    viewPath: reportViewPath(reportId, token),
    visibility,
    expiresAt,
    message: `分享链接已生成（${visibility === 'PUBLIC' ? '公开列表可见' : '仅持链接可见'}），过期时间为 ${new Date(expiresAt).toISOString()}`,
  };
}

export async function viewReport(
  repos: Repositories,
  reportId: string,
  viewerPlayerId: string | null,
  token: string | undefined,
  now: number,
): Promise<ReportViewResponse> {
  const replay = await repos.replays.findById(reportId);
  if (!replay) throw appError('REPLAY_NOT_FOUND', '战报不存在', { reportId });
  const owner = viewerPlayerId !== null && viewerPlayerId === replay.playerId;
  let link: P9Wp15ReportLinkRow | null = null;
  if (token) {
    link = await repos.wp15.reportLinks.findByShareToken(token);
    if (!link || link.reportId !== reportId) {
      throw appError('NOT_FOUND', '分享链接无效', { reportId });
    }
  }
  if (!owner && !link && viewerPlayerId !== null) {
    const publicLink = await repos.wp15.reportLinks.findActivePublicByReportId(reportId, now);
    if (publicLink) link = publicLink;
  }
  if (!owner && !link) {
    throw appError('FORBIDDEN', '该战报未公开分享，请使用有效分享链接或本人账号查看');
  }
  const inspection = inspectReport(replay.reportJson);
  const ownerRow = await repos.players.findById(replay.playerId);
  const ownerName = ownerRow ? (owner ? ownerRow.name : maskPlayerName(ownerRow.name)) : null;
  const metadata = {
    seed: replay.seed,
    mode: replay.mode === 'PVE' ? ('PVE' as const) : ('PVP' as const),
    stageId: replay.stageId,
    engineVersion: inspection.engineVersion,
    currentEngineVersion: ENGINE_VERSION,
    createdAt: replay.createdAt,
    expiresAt: link?.shareExpiresAt ?? null,
    ownerName,
  };
  if (link?.shareExpiresAt !== null && link?.shareExpiresAt !== undefined && link.shareExpiresAt <= now) {
    return {
      id: replay.id,
      status: 'EXPIRED',
      message: '分享链接已过期，请联系分享者重新生成',
      sanitized: !owner,
      report: null,
      metadata,
    };
  }
  if (!inspection.compatible || !inspection.report) {
    return {
      id: replay.id,
      status: 'INCOMPATIBLE',
      message: inspection.message ?? '引擎版本不兼容，无法回放',
      sanitized: !owner,
      report: null,
      metadata,
    };
  }
  if (owner) {
    return {
      id: replay.id,
      status: 'OK',
      message: '本人战报可完整回放',
      sanitized: false,
      report: inspection.report,
      metadata,
    };
  }
  return {
    id: replay.id,
    status: 'OK',
    message: '公开战报（已脱敏）',
    sanitized: true,
    report: sanitizeBattleReportForShare(inspection.report),
    metadata,
  };
}
