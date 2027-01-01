/**
 * 神将榜（异步 PK）权威服务：NPC 镜像 / 真实玩家防守阵容、排名交换、每日排名奖励与战报落库。
 */
import { randomUUID } from 'node:crypto';
import {
  computeHeroStats,
  computeCombatPower,
  normalizeFormationTemplateId,
  simulateBattle,
  type ArenaChallengeResponse,
  type ArenaClaimResponse,
  type ArenaDefenseResponse,
  type ArenaEntryState,
  type ArenaHistoryResponse,
  type ArenaRankingResponse,
  type ArenaTier,
  type BattleReport,
  type BattleSpiritBeastSnapshot,
  type BattleUnitSnapshot,
  type FormationSlot,
  type PlayerStateResponse,
  type Reward,
} from '@js/shared';
import type { LoadedTables } from '../config/table-loader.js';
import type { Repositories } from '../db/repositories.js';
import type { ArenaNpcRankRow, PlayerFormationRow, PlayerHeroRow, PlayerRow } from '../db/schema.js';
import { syntheticFormationRow } from '../db/phase5-repos.js';
import { computeRoster } from './player-state.js';
import { loadPlayerBattleContext } from './battle-context.js';
import { loadMainHeroTalentBonuses } from './main-hero-talents.js';
import { loadWp8ModifierSummary } from './wp8-modifiers.js';
import { loadWp9ModifierSet } from './wp9-modifier-loader.js';
import { loadTeamAttributeBonuses } from './team-attribute-bonuses.js';
import { loadWp10HeroBonusesMap } from './wp10-equipment-tech.js';
import { loadWp14aGodListBonuses } from '../domain/wp14a-godlist.js';
import { loadSpiritsParity } from './spirits-config.js';
import { parseTechSpiritRow, summarizeBuildingEffects } from '../domain/player-modifiers.js';
import { createBattleUnitSnapshot, toBattleSkill } from '../domain/battle-units.js';
import { appError, parseStoredJson } from '../lib/errors.js';
import { applyRewards } from './rewards.js';
import { settle } from './phase5.js';
import { lockPlayersInOrder } from './player-locks.js';
import { formationDeployCap } from './formations.js';

export const ARENA_STAGE_ID = 'arena';

/* ------------------------------ 条目构造 ---------------------------------- */

export function tierForRank(tables: LoadedTables, rank: number): ArenaTier {
  const tier = tables.gameConfig.arena.dailyRewards.find((row) => rank >= row.fromRank && rank <= row.toRank);
  if (tier) return { fromRank: tier.fromRank, toRank: tier.toRank, rewards: tier.rewards.map((r) => ({ ...r })) };
  // 超出表格范围时按最后一段兜底（表格末段 toRank 足够大，正常不会走到）
  const last = tables.gameConfig.arena.dailyRewards[tables.gameConfig.arena.dailyRewards.length - 1]!;
  return { fromRank: last.fromRank, toRank: Math.max(last.toRank, rank), rewards: last.rewards.map((r) => ({ ...r })) };
}

interface NpcEntryBuild {
  state: ArenaEntryState;
  npc: LoadedTables['gameConfig']['arena']['npcMirrors'][number];
}

export async function listArenaEntries(repos: Repositories, tables: LoadedTables, now: number): Promise<{ players: ArenaEntryState[]; npcs: NpcEntryBuild[] }> {
  const npcs = tables.gameConfig.arena.npcMirrors;
  await repos.p5.arena.ensureNpcRanks(npcs.map((npc) => ({ id: npc.id, rank: npc.rank })), now);
  const [npcRanks, playerRows] = await Promise.all([repos.p5.arena.listNpcRanks(), repos.p5.arena.listEntries()]);
  const npcRankById = new Map<string, ArenaNpcRankRow>(npcRanks.map((row) => [row.npcId, row]));
  const npcEntries: NpcEntryBuild[] = [];
  for (const npc of npcs) {
    const rankRow = npcRankById.get(npc.id);
    if (!rankRow) continue;
    npcEntries.push({
      npc,
      state: { kind: 'NPC', id: npc.id, name: npc.name, level: npc.level, combatPower: npcPower(tables, npc.heroes), rank: rankRow.rank, updatedAt: rankRow.updatedAt },
    });
  }
  const playerEntries: ArenaEntryState[] = playerRows.map((row) => ({
    kind: 'PLAYER',
    id: row.playerId,
    name: row.name,
    level: row.level,
    combatPower: row.combatPower,
    rank: row.rank,
    updatedAt: row.updatedAt,
  }));
  return { players: playerEntries, npcs: npcEntries };
}

export function npcPower(tables: LoadedTables, heroes: readonly { templateId: string; level: number; star: number }[]): number {
  const stats = [];
  for (const entry of heroes) {
    const hero = tables.heroesById.get(entry.templateId);
    if (!hero) continue;
    stats.push(computeHeroStats({ hero, level: Math.max(1, entry.level), star: Math.max(1, entry.star) }));
  }
  return stats.length > 0 ? computeCombatPower(stats) : 0;
}

export function buildNpcUnits(tables: LoadedTables, npcId: string): BattleUnitSnapshot[] {
  const npc = tables.gameConfig.arena.npcMirrors.find((row) => row.id === npcId);
  if (!npc) throw appError('NOT_FOUND', '守榜镜像不存在', { npcId });
  return npc.heroes.map((entry) => {
    const hero = tables.heroesById.get(entry.templateId);
    if (!hero) throw appError('INTERNAL_ERROR', `神将榜镜像 ${npc.id} 引用了不存在的武将 ${entry.templateId}`);
    const stats = computeHeroStats({ hero, level: Math.max(1, entry.level), star: Math.max(1, entry.star) });
    return createBattleUnitSnapshot({ id: `npc_${npc.id}_${entry.slot}_${entry.templateId}`, side: 'ENEMY', slot: entry.slot, hero, stats, tables });
  });
}

/** 把默认 PLAYER 侧的快照整体转换为 ENEMY 侧（镜像对战/防守方）。 */
export function toEnemySide(units: readonly BattleUnitSnapshot[]): BattleUnitSnapshot[] {
  return units.map((unit) => ({ ...unit, id: `enemy_${unit.id}`, side: 'ENEMY' as const }));
}

/** 由任意武将模板+等级星级构成的敌方快照（迷宫守卫、押镖护卫等）。 */
export function buildConfiguredEnemyUnits(
  tables: LoadedTables,
  entries: readonly { templateId: string; level: number; star: number; slot: number }[],
  idPrefix: string,
  nameOverride?: (heroName: string, index: number) => string,
): BattleUnitSnapshot[] {
  return entries.map((entry, index) => {
    const hero = tables.heroesById.get(entry.templateId);
    if (!hero) throw appError('INTERNAL_ERROR', `敌方配置引用了不存在的武将 ${entry.templateId}`);
    const stats = computeHeroStats({ hero, level: Math.max(1, entry.level), star: Math.max(1, entry.star) });
    return {
      ...createBattleUnitSnapshot({ id: `${idPrefix}_${index}_${entry.slot}_${entry.templateId}`, side: 'ENEMY', slot: entry.slot, hero, stats, tables }),
      ...(nameOverride ? { name: nameOverride(hero.name, index) } : {}),
    };
  });
}

/** 为其他玩家（防守方/对手）构造其真实阵容的 ENEMY 侧单位，使用其自身建筑/科技/灵兽/灵兽/护符/装备。 */
export async function loadOpponentUnits(
  repos: Repositories,
  tables: LoadedTables,
  opponentId: string,
  options: { formation?: readonly FormationSlot[] | null; nameSuffix?: string } = {},
): Promise<{
  units: BattleUnitSnapshot[];
  formation: FormationSlot[];
  player: PlayerRow;
  spiritBeast?: BattleSpiritBeastSnapshot;
}> {
  const opponent = await repos.players.findById(opponentId);
  if (!opponent) throw appError('NOT_FOUND', '对手不存在', { opponentId });
  const techSpirit = parseTechSpiritRow(await repos.techSpirit.findByPlayerId(opponentId));
  let formationRowOverride: PlayerFormationRow | null | undefined;
  if (options.formation !== undefined && options.formation !== null) {
    const currentFormation = await repos.formations.findByPlayerId(opponentId);
    const slots: (string | null)[] = Array.from({ length: 8 }, () => null);
    for (const item of options.formation) {
      if (item.slot >= 0 && item.slot <= 7) slots[item.slot] = item.heroId;
    }
    formationRowOverride = {
      ...syntheticFormationRow(opponentId, slots, 0, {
        formationTemplateId: normalizeFormationTemplateId(currentFormation?.formationTemplateId),
        luoshuLevel: currentFormation?.luoshuLevel ?? 0,
      }),
      updatedAt: 0,
    };
  }
  const ctx = await loadPlayerBattleContext(repos, tables, opponentId, techSpirit, {
    fairyId: opponent.fairyId ?? null,
    ...(formationRowOverride !== undefined ? { formationRowOverride } : {}),
  });
  const units = toEnemySide(ctx.units).map((unit) => ({ ...unit, ...(options.nameSuffix ? { name: `${unit.name}${options.nameSuffix}` } : {}) }));
  return {
    units,
    formation: ctx.roster.formation.map((item) => ({ slot: item.slot, heroId: item.heroId })),
    player: opponent,
    ...(ctx.spiritBeast ? { spiritBeast: ctx.spiritBeast } : {}),
  };
}

/* ------------------------------ 自身排名 ---------------------------------- */

export async function ensurePlayerEntry(repos: Repositories, tables: LoadedTables, player: PlayerRow, now: number): Promise<{ rank: number; updatedAt: number; combatPower: number; formation: FormationSlot[] }> {
  const npcs = tables.gameConfig.arena.npcMirrors;
  await repos.p5.arena.ensureNpcRanks(npcs.map((npc) => ({ id: npc.id, rank: npc.rank })), now);
  let entry = await repos.p5.arena.findByPlayerId(player.id);
  if (!entry) {
    const rank = (await repos.p5.arena.maxRank()) + 1;
    await repos.p5.arena.insertEntry({ playerId: player.id, rank, defenseFormationJson: '[]', combatPower: player.combatPower, updatedAt: now });
    entry = await repos.p5.arena.findByPlayerId(player.id);
    if (!entry) throw appError('INTERNAL_ERROR', '创建神将榜条目失败');
  }
  return { rank: entry.rank, updatedAt: entry.updatedAt, combatPower: entry.combatPower, formation: parseDefenseFormation(entry.defenseFormationJson) };
}

function parseDefenseFormation(raw: string): FormationSlot[] {
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    const out: FormationSlot[] = [];
    for (const item of parsed) {
      if (item && typeof item === 'object' && typeof (item as FormationSlot).heroId === 'string' && typeof (item as FormationSlot).slot === 'number') {
        out.push({ slot: (item as FormationSlot).slot, heroId: (item as FormationSlot).heroId });
      }
    }
    return out;
  } catch {
    return [];
  }
}

function playerEntryState(player: PlayerRow, entry: { rank: number; updatedAt: number; combatPower: number }): ArenaEntryState {
  return { kind: 'PLAYER', id: player.id, name: player.name, level: player.level, combatPower: entry.combatPower, rank: entry.rank, updatedAt: entry.updatedAt };
}

export async function getArenaRanking(repos: Repositories, tables: LoadedTables, playerId: string, now: number): Promise<ArenaRankingResponse> {
  await settle(repos, tables, playerId, now);
  const player = await repos.players.findById(playerId);
  if (!player) throw appError('NOT_FOUND', '玩家不存在');
  const mine = await ensurePlayerEntry(repos, tables, player, now);
  const { players, npcs } = await listArenaEntries(repos, tables, now);
  const entries: ArenaEntryState[] = [...players, ...npcs.map((n) => n.state)].sort((a, b) => a.rank - b.rank || a.kind.localeCompare(b.kind) || a.id.localeCompare(b.id));
  const range = tables.gameConfig.arena.targetRange;
  const myRank = mine.rank;
  // 挑战目标：排名高于自己且在挑战区间内的其他条目（排名数字更小 = 更靠前）
  const targets = entries.filter((entry) => !(entry.kind === 'PLAYER' && entry.id === playerId) && entry.rank < myRank && entry.rank >= myRank - range);
  // 区间内不足时，从更高排名中补齐最接近的目标（最多 targetRange 个）
  if (targets.length < range) {
    const extra = entries.filter((entry) => !(entry.kind === 'PLAYER' && entry.id === playerId) && entry.rank < myRank && !targets.includes(entry)).slice(-(range - targets.length));
    targets.push(...extra);
  }
  targets.sort((a, b) => a.rank - b.rank);
  const claimedToday = Boolean(await repos.p5.arena.findClaim(playerId, utcDate(now)));
  return {
    myRank,
    myEntry: playerEntryState(player, mine),
    entries,
    targets,
    claimedToday,
    currentTier: tierForRank(tables, myRank),
  };
}

function utcDate(nowMs: number): string {
  return new Date(nowMs).toISOString().slice(0, 10);
}

/* ------------------------------ 防守阵容 ---------------------------------- */

export async function buildOwnRosterSummary(
  repos: Repositories,
  tables: LoadedTables,
  player: PlayerRow,
  buildingRows: Awaited<ReturnType<Repositories['buildings']['listByPlayer']>>,
  heroRows: readonly PlayerHeroRow[],
  formation: readonly FormationSlot[],
  formationTemplateId?: string | null,
  luoshuLevel = 0,
) {
  const slots: (string | null)[] = Array.from({ length: 8 }, () => null);
  for (const item of formation) slots[item.slot] = item.heroId;
  const formationRow = {
    ...syntheticFormationRow(player.id, slots, 0, {
      formationTemplateId: normalizeFormationTemplateId(formationTemplateId),
      luoshuLevel,
    }),
    updatedAt: 0,
  };
  const [techSpiritRow, mainHeroTalentBonuses, wp8ModifierSummary, wp9Modifiers, spiritRow, spiritsParity, wp10BonusesByHeroId, godListBonuses] = await Promise.all([
    repos.techSpirit.findByPlayerId(player.id),
    loadMainHeroTalentBonuses(repos, player.id),
    loadWp8ModifierSummary(repos, tables, player.id),
    loadWp9ModifierSet(repos, tables, player.id),
    repos.spiritStates.findByPlayerId(player.id),
    loadSpiritsParity(tables.dir),
    loadWp10HeroBonusesMap(repos, tables.dir, player.id, {
      equipEnhancePct: summarizeBuildingEffects(tables, buildingRows).equipEnhancePct,
    }),
    loadWp14aGodListBonuses(repos, tables, player.id),
  ]);
  const techSpirit = parseTechSpiritRow(techSpiritRow);
  // 全队词条加成（灵兽专精已接入；主城拼图/军团科技/称号从同一入口追加）
  const teamAttributeBonuses = await loadTeamAttributeBonuses(repos, tables.dir, player.id, {
    spiritsParity,
    spiritRow,
    tables,
  });
  return computeRoster(
    tables,
    buildingRows,
    techSpirit,
    heroRows,
    formationRow as unknown as PlayerFormationRow,
    player.fairyId ?? null,
    mainHeroTalentBonuses,
    wp8ModifierSummary,
    wp9Modifiers,
    wp10BonusesByHeroId,
    godListBonuses,
    teamAttributeBonuses,
  );
}

export async function saveArenaDefense(repos: Repositories, tables: LoadedTables, playerId: string, formation: readonly FormationSlot[], now: number): Promise<ArenaDefenseResponse> {
  const player = await repos.players.findByIdForUpdate(playerId);
  if (!player) throw appError('NOT_FOUND', '玩家不存在');
  await settle(repos, tables, playerId, now);
  const [buildings, heroRows, techSpiritRow, formationRow] = await Promise.all([
    repos.buildings.listByPlayer(playerId),
    repos.heroes.listByPlayer(playerId),
    repos.techSpirit.findByPlayerId(playerId),
    repos.formations.findByPlayerId(playerId),
  ]);
  const techLevels = parseTechSpiritRow(techSpiritRow).techLevels;
  const templateId = normalizeFormationTemplateId(formationRow?.formationTemplateId);
  const deployCap = formationDeployCap(tables, buildings, templateId, techLevels);
  const heroIds = new Set(heroRows.map((row) => row.id));
  const seenSlots = new Set<number>();
  const seenHeroes = new Set<string>();
  for (const slot of formation) {
    if (!Number.isInteger(slot.slot) || slot.slot < 0 || slot.slot > 7) throw appError('FORMATION_INVALID', `阵位索引无效: ${slot.slot}`);
    if (seenSlots.has(slot.slot)) throw appError('FORMATION_INVALID', `阵位重复: ${slot.slot}`);
    if (!heroIds.has(slot.heroId)) throw appError('HERO_NOT_OWNED', '防守阵容包含未拥有的武将', { heroId: slot.heroId });
    if (seenHeroes.has(slot.heroId)) throw appError('FORMATION_INVALID', '同一武将不能重复上阵');
    seenSlots.add(slot.slot);
    seenHeroes.add(slot.heroId);
  }
  if (formation.length === 0) throw appError('FORMATION_INVALID', '防守阵容至少需要 1 名武将');
  if (formation.length > deployCap) throw appError('FORMATION_INVALID', `上阵人数超过当前上限 ${deployCap}`, { deploySlots: deployCap, count: formation.length });
  const normalized = [...formation].sort((a, b) => a.slot - b.slot).map((item) => ({ slot: item.slot, heroId: item.heroId }));
  const roster = await buildOwnRosterSummary(
    repos,
    tables,
    player,
    buildings,
    heroRows,
    normalized,
    templateId,
    formationRow?.luoshuLevel ?? 0,
  );
  if (roster.formation.length === 0) throw appError('FORMATION_INVALID', '防守阵容没有有效上阵武将');
  await ensurePlayerEntry(repos, tables, player, now);
  await repos.p5.arena.updateEntry(playerId, { defenseFormationJson: JSON.stringify(normalized), combatPower: roster.combatPower, updatedAt: now });
  const entry = await repos.p5.arena.findByPlayerId(playerId);
  if (!entry) throw appError('INTERNAL_ERROR', '保存防守阵容后条目丢失');
  const playerState: PlayerStateResponse = await settle(repos, tables, playerId, now);
  return { myEntry: playerEntryState(player, entry), defenseFormation: normalized, playerState };
}

/* ------------------------------ 挑战 -------------------------------------- */

export interface ChallengeArenaOptions {
  /**
   * 在双方玩家行锁已获取后、任何状态写入前调用。
   * 供账号级前置（如战斗冷却 assert）与挑战写串行执行，避免阈值边界并发绕过。
   */
  onPlayersLocked?: () => Promise<void>;
}

export async function challengeArena(
  repos: Repositories,
  tables: LoadedTables,
  playerId: string,
  defenderKind: 'PLAYER' | 'NPC',
  defenderId: string,
  now: number,
  seed: number,
  options?: ChallengeArenaOptions,
): Promise<ArenaChallengeResponse> {
  if (defenderKind === 'PLAYER' && defenderId === playerId) throw appError('CONFLICT', '不能挑战自己');
  // 双方玩家行先按固定顺序锁定，排名交换及双方其他写入在同账号并发挑战下串行执行。
  const lockedPlayers = await lockPlayersInOrder(
    repos,
    defenderKind === 'PLAYER' ? [playerId, defenderId] : [playerId],
  );
  const challenger = lockedPlayers.get(playerId);
  if (!challenger) throw appError('NOT_FOUND', '玩家不存在');
  // ref: 审计要求：冷却 assert 必须在玩家行锁内、扣费/开打前执行
  if (options?.onPlayersLocked) await options.onPlayersLocked();
  await settle(repos, tables, playerId, now);
  const myEntry = await ensurePlayerEntry(repos, tables, challenger, now);
  const rankBefore = myEntry.rank;
  const range = tables.gameConfig.arena.targetRange;

  let defenderState: ArenaEntryState;
  let defenderUnits: BattleUnitSnapshot[];
  let defenderSpiritBeast: BattleSpiritBeastSnapshot | undefined;
  if (defenderKind === 'NPC') {
    // NPC 排名也是共享写资源：与玩家对手一样，读取前先锁目标行，避免两名挑战者基于旧名次并发交换。
    const lockedNpc = await repos.p5.arena.findNpcRankForUpdate(defenderId);
    if (!lockedNpc) throw appError('NOT_FOUND', '守榜镜像不存在', { defenderId });
    const view = await listArenaEntries(repos, tables, now);
    const found = view.npcs.find((npc) => npc.npc.id === defenderId);
    if (!found) throw appError('NOT_FOUND', '守榜镜像不存在', { defenderId });
    defenderState = found.state;
    defenderUnits = buildNpcUnits(tables, defenderId);
  } else {
    const defender = lockedPlayers.get(defenderId);
    if (!defender) throw appError('NOT_FOUND', '挑战对象不存在', { defenderId });
    const defenderEntry = await ensurePlayerEntry(repos, tables, defender, now);
    defenderState = playerEntryState(defender, defenderEntry);
    const savedFormation = parseDefenseFormation((await repos.p5.arena.findByPlayerId(defenderId))?.defenseFormationJson ?? '[]');
    if (defenderEntry.formation.length > 0) {
      const loaded = await loadOpponentUnits(repos, tables, defenderId, { formation: defenderEntry.formation });
      defenderUnits = loaded.units;
      defenderSpiritBeast = loaded.spiritBeast;
    } else if (savedFormation.length > 0) {
      const loaded = await loadOpponentUnits(repos, tables, defenderId, { formation: savedFormation });
      defenderUnits = loaded.units;
      defenderSpiritBeast = loaded.spiritBeast;
    } else {
      // 未设置防守阵容：使用对手当前出战阵型
      const loaded = await loadOpponentUnits(repos, tables, defenderId);
      defenderUnits = loaded.units;
      defenderSpiritBeast = loaded.spiritBeast;
    }
    if (defenderUnits.length === 0) throw appError('PREREQUISITE_NOT_MET', '对手尚未布置防守阵容');
  }
  if (defenderState.rank >= rankBefore || defenderState.rank < rankBefore - range) {
    // 区间留在历史排名中可能变化；严格校验当前排名必须在可挑战范围内
    throw appError('PREREQUISITE_NOT_MET', `仅可挑战排名高于自己且差距不超过 ${range} 名的对手`, { myRank: rankBefore, targetRank: defenderState.rank, targetRange: range });
  }

  const techSpirit = parseTechSpiritRow(await repos.techSpirit.findByPlayerId(playerId));
  const myCtx = await loadPlayerBattleContext(repos, tables, playerId, techSpirit, { fairyId: challenger.fairyId ?? null });
  if (myCtx.units.length === 0) throw appError('FORMATION_INVALID', '请先布阵再挑战神将榜');
  const battleReport: BattleReport = simulateBattle({
    mode: 'PVP',
    seed: seed >>> 0,
    units: [...myCtx.units, ...defenderUnits],
    ...(myCtx.spiritBeast || defenderSpiritBeast
      ? {
          spiritBeasts: {
            ...(myCtx.spiritBeast ? { PLAYER: myCtx.spiritBeast } : {}),
            ...(defenderSpiritBeast ? { ENEMY: defenderSpiritBeast } : {}),
          },
        }
      : {}),
  });
  const won = battleReport.summary.winnerSide === 'PLAYER';
  const rewards: Reward[] = (won ? tables.gameConfig.arena.winRewards : tables.gameConfig.arena.lossRewards).map((r) => ({ ...r }));
  await applyRewards(repos, tables, playerId, rewards, now);

  let rankAfter = rankBefore;
  if (won && defenderState.rank < rankBefore) {
    const targetRank = defenderState.rank;
    const tempRank = (await repos.p5.arena.maxRank()) + 1;
    // 三段时间线：挑战者先暂存到末尾排名，防守方上位到挑战者旧排名，挑战者再落到目标排名
    await repos.p5.arena.updateEntry(playerId, { rank: tempRank, updatedAt: now });
    if (defenderKind === 'NPC') await repos.p5.arena.updateNpcRank(defenderId, rankBefore, now);
    else {
      await repos.p5.arena.updateEntry(defenderId, { rank: rankBefore, updatedAt: now });
      // 防守方的防守阵容战力不变，仅排名变化
    }
    await repos.p5.arena.updateEntry(playerId, { rank: targetRank, updatedAt: now });
    rankAfter = targetRank;
  }
  // 刷新我的防守战力（可能因成长变化）
  const roster = myCtx.roster;
  await repos.p5.arena.updateEntry(playerId, { combatPower: roster.combatPower });
  const replayId = randomUUID();
  await repos.p5.replay.insert({
    id: replayId,
    playerId,
    opponentId: defenderId,
    mode: 'PVP',
    stageId: ARENA_STAGE_ID,
    seed: seed >>> 0,
    won,
    reportJson: JSON.stringify(battleReport),
    rewardsJson: JSON.stringify(rewards),
    createdAt: now,
  });
  const playerState: PlayerStateResponse = await settle(repos, tables, playerId, now);
  return { won, battleReport, replayId, rewards, rankBefore, rankAfter, opponent: defenderState, playerState };
}

/* ------------------------------ 每日奖励 ---------------------------------- */

export async function claimArenaDaily(repos: Repositories, tables: LoadedTables, playerId: string, now: number): Promise<ArenaClaimResponse> {
  await settle(repos, tables, playerId, now);
  const player = await repos.players.findById(playerId);
  if (!player) throw appError('NOT_FOUND', '玩家不存在');
  const mine = await ensurePlayerEntry(repos, tables, player, now);
  const date = utcDate(now);
  const existing = await repos.p5.arena.findClaim(playerId, date);
  if (existing) throw appError('CONFLICT', '今日的神将榜排名奖励已领取', { date });
  const tier = tierForRank(tables, mine.rank);
  const rewards = tier.rewards.map((r) => ({ ...r }));
  await applyRewards(repos, tables, playerId, rewards, now);
  await repos.p5.arena.insertClaim({ playerId, claimDate: date, rank: mine.rank, rewardsJson: JSON.stringify(rewards), createdAt: now });
  const playerState = await settle(repos, tables, playerId, now);
  return { date, rank: mine.rank, tier, rewards, playerState };
}

/* ------------------------------ 战报历史 ---------------------------------- */

export async function getArenaHistory(repos: Repositories, playerId: string, limit = 20): Promise<ArenaHistoryResponse> {
  const rows = await repos.p5.replay.listArenaByPlayer(playerId, limit);
  return {
    replays: rows.map((row) => ({
      id: row.id,
      opponentId: row.opponentId ?? '',
      opponentKind: (row.opponentId ?? '').startsWith('npc_') ? ('NPC' as const) : ('PLAYER' as const),
      won: row.won,
      seed: row.seed,
      createdAt: row.createdAt,
    })),
  };
}

export { parseDefenseFormation, parseStoredJson, toBattleSkill };
