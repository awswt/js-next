/**
 * Phase 9 WP9 武将成长与门派系统权威服务。
 *
 * 所有函数都在调用方事务内运行；写操作先锁 players 行串行化同玩家并发。
 * 定时与概率一律使用显式 now / nextSeed，禁止读取系统时钟或客户端时钟。
 */
import { randomUUID } from 'node:crypto';
import {
  calcFactionExchangeCost,
  calcMeditationExp,
  calcPatrolCopper,
  calcSoulConversion,
  calcTalentBonuses,
  calcTalentStepBonus,
  calcTalentStepCost,
  calcTrainingSessionExp,
  describeGeneralQuestCondition,
  describeWp9Treasure,
  extractGeneralOriginalId,
  getMeditationExpPerHour,
  getRecruitCosts,
  getSoulGrowRate,
  getSoulNextLevelExp,
  getSoulWeights,
  getTrainingExpRequirement,
  pickSoulColor,
  rankBonusBundle,
  resolveFactionProgress,
  resolvePatrolTemplate,
  resolveReputationProgress,
  resolveSoulLevel,
  resolveTalentArmyId,
  simulateBattle,
  summarizeBonds,
  type Reward,
  type Wp9BondStateResponse,
  type Wp9FactionExchangeRequest,
  type Wp9FactionExchangeResponse,
  type Wp9FactionStateResponse,
  type Wp9GeneralQuestActionRequest,
  type Wp9GeneralQuestActionResponse,
  type Wp9GeneralQuestsResponse,
  type Wp9GeneralQuestView,
  type Wp9HeroSystemsTablesData,
  type Wp9HeroSoulActionRequest,
  type Wp9MeditationResponse,
  type Wp9MeditationStateResponse,
  type Wp9ReputationStateResponse,
  type Wp9SalaryClaimResponse,
  type Wp9SoulColor,
  type Wp9SoulCounts,
  type Wp9SoulExchangeRequest,
  type Wp9SoulGrowRequest,
  type Wp9SoulHarvestRequest,
  type Wp9SoulMutationResponse,
  type Wp9SoulStateResponse,
  type Wp9TalentChallengeResponse,
  type Wp9TalentStateResponse,
  type Wp9TrainingRequest,
  type Wp9TrainingResponse,
  type Wp9TrainingStateResponse,
} from '@js/shared';
import type { LoadedTables } from '../config/table-loader.js';
import type { PlayerHeroRow, PlayerRow } from '../db/schema.js';
import type {
  Wp9FactionRow,
  Wp9HeroTalentRow,
  Wp9MeditationRow,
  Wp9ReputationRow,
  Wp9SoulRow,
} from '../db/wp9-hero-systems.schema.js';
import type { Repositories } from '../db/repositories.js';
import { buildEnemyUnits } from '../domain/battle-units.js';
import { parseTechSpiritRow } from '../domain/player-modifiers.js';
import { appError } from '../lib/errors.js';
import { loadPlayerBattleContext } from './battle-context.js';
import { applyRewards } from './rewards.js';

const MEDITATION_CAP_HOURS = 12;

function todayUtc(now: number): string {
  return new Date(now).toISOString().slice(0, 10);
}

function emptySoulCounts(): Wp9SoulCounts {
  return { blue: 0, purple: 0, orange: 0, red: 0 };
}

function soulCounts(row: Pick<Wp9SoulRow, 'blue' | 'purple' | 'orange' | 'red'>): Wp9SoulCounts {
  return { blue: row.blue, purple: row.purple, orange: row.orange, red: row.red };
}

function soulCountPatch(
  color: Wp9SoulColor,
  value: number,
  now: number,
): Partial<Pick<Wp9SoulRow, 'blue' | 'purple' | 'orange' | 'red' | 'updatedAt'>> {
  switch (color) {
    case 'blue':
      return { blue: value, updatedAt: now };
    case 'purple':
      return { purple: value, updatedAt: now };
    case 'orange':
      return { orange: value, updatedAt: now };
    case 'red':
      return { red: value, updatedAt: now };
  }
}

async function lockPlayer(repos: Repositories, playerId: string): Promise<PlayerRow> {
  const player = await repos.players.findByIdForUpdate(playerId);
  if (!player) throw appError('NOT_FOUND', '玩家不存在');
  return player;
}

async function requireOwnedHero(
  repos: Repositories,
  playerId: string,
  heroId: string,
): Promise<PlayerHeroRow> {
  const hero = await repos.heroes.findById(heroId);
  if (!hero || hero.playerId !== playerId) {
    throw appError('HERO_NOT_OWNED', '目标武将不属于当前玩家');
  }
  return hero;
}

async function ensureSoulRow(
  repos: Repositories,
  playerId: string,
  heroId: string,
  now: number,
): Promise<Wp9SoulRow> {
  let row = await repos.wp9.souls.findByPlayerHero(playerId, heroId);
  if (!row) {
    row = await repos.wp9.souls.insert({
      id: randomUUID(),
      playerId,
      heroId,
      blue: 0,
      purple: 0,
      orange: 0,
      red: 0,
      soulLevel: 1,
      soulExp: 0,
      skillPoints: 0,
      gatherLevel: 1,
      gatherUsedToday: 0,
      gatherDate: todayUtc(now),
      updatedAt: now,
    });
  } else if (row.gatherDate !== todayUtc(now)) {
    await repos.wp9.souls.update(playerId, heroId, {
      gatherUsedToday: 0,
      gatherDate: todayUtc(now),
      updatedAt: now,
    });
    row = { ...row, gatherUsedToday: 0, gatherDate: todayUtc(now), updatedAt: now };
  }
  return row;
}

async function ensureTalentRow(
  repos: Repositories,
  playerId: string,
  heroId: string,
  now: number,
): Promise<Wp9HeroTalentRow> {
  let row = await repos.wp9.talents.findByPlayerHero(playerId, heroId);
  if (!row) {
    row = await repos.wp9.talents.insert({
      id: randomUUID(),
      playerId,
      heroId,
      rank: 0,
      attemptsUsed: 0,
      attemptsDate: todayUtc(now),
      updatedAt: now,
    });
  } else if (row.attemptsDate !== todayUtc(now)) {
    await repos.wp9.talents.update(playerId, heroId, {
      attemptsUsed: 0,
      attemptsDate: todayUtc(now),
      updatedAt: now,
    });
    row = { ...row, attemptsUsed: 0, attemptsDate: todayUtc(now), updatedAt: now };
  }
  return row;
}

async function ensureReputationRow(
  repos: Repositories,
  playerId: string,
  now: number,
): Promise<Wp9ReputationRow> {
  let row = await repos.wp9.reputation.findByPlayer(playerId);
  if (!row) {
    row = await repos.wp9.reputation.insert({
      playerId,
      reputation: 0,
      lastSalaryDate: null,
      updatedAt: now,
    });
  }
  return row;
}

async function ensureFactionRow(
  repos: Repositories,
  playerId: string,
  now: number,
): Promise<Wp9FactionRow> {
  let row = await repos.wp9.faction.findByPlayer(playerId);
  if (!row) {
    row = await repos.wp9.faction.insert({
      playerId,
      factionSide: null,
      contribution: 0,
      updatedAt: now,
    });
  }
  return row;
}

async function ensureMeditationRow(
  repos: Repositories,
  playerId: string,
  now: number,
): Promise<Wp9MeditationRow> {
  let row = await repos.wp9.meditation.findByPlayer(playerId);
  if (!row) {
    row = await repos.wp9.meditation.insert({
      playerId,
      lastClaimAt: now,
      lastPatrolDate: null,
      updatedAt: now,
    });
  }
  return row;
}

async function addReputation(
  repos: Repositories,
  playerId: string,
  delta: number,
  now: number,
): Promise<number> {
  const row = await ensureReputationRow(repos, playerId, now);
  const next = Math.max(0, row.reputation + Math.max(0, Math.floor(delta)));
  await repos.wp9.reputation.update(playerId, { reputation: next, updatedAt: now });
  return next;
}

async function totalSoulCount(
  repos: Repositories,
  playerId: string,
  color: Wp9SoulColor,
): Promise<number> {
  const rows = await repos.wp9.souls.listByPlayer(playerId);
  return rows.reduce((sum, row) => sum + Math.max(0, row[color]), 0);
}

async function consumeTotalSoul(
  repos: Repositories,
  playerId: string,
  color: Wp9SoulColor,
  amount: number,
  now: number,
): Promise<void> {
  let remaining = Math.max(0, Math.floor(amount));
  for (const row of await repos.wp9.souls.listByPlayer(playerId)) {
    if (remaining <= 0) break;
    const take = Math.min(row[color], remaining);
    if (take <= 0) continue;
    await repos.wp9.souls.update(
      playerId,
      row.heroId,
      soulCountPatch(color, row[color] - take, now),
    );
    remaining -= take;
  }
  if (remaining > 0) throw appError('PREREQUISITE_NOT_MET', '将魂数量不足');
}

async function addSoulToHero(
  repos: Repositories,
  playerId: string,
  heroId: string,
  color: Wp9SoulColor,
  amount: number,
  now: number,
): Promise<void> {
  const row = await ensureSoulRow(repos, playerId, heroId, now);
  await repos.wp9.souls.update(
    playerId,
    heroId,
    soulCountPatch(color, row[color] + Math.max(0, Math.floor(amount)), now),
  );
}

function talentArmyIdForHero(
  loadedTables: LoadedTables,
  heroRow: PlayerHeroRow,
  player: PlayerRow,
): number {
  const heroDef = loadedTables.heroesById.get(heroRow.templateId);
  if (!heroDef) throw appError('INTERNAL_ERROR', '武将模板不存在');
  return resolveTalentArmyId(
    heroRow.templateId,
    heroDef.heroClass,
    heroRow.isMainHero ? player.mainHeroFormId : undefined,
  );
}

async function buildBattleContext(
  repos: Repositories,
  loadedTables: LoadedTables,
  playerId: string,
): Promise<Awaited<ReturnType<typeof loadPlayerBattleContext>>> {
  const techSpirit = parseTechSpiritRow(await repos.techSpirit.findByPlayerId(playerId));
  const context = await loadPlayerBattleContext(repos, loadedTables, playerId, techSpirit);
  if (context.units.length === 0) {
    throw appError('PREREQUISITE_NOT_MET', '当前没有可出战的武将，请先布阵');
  }
  return context;
}

/* -------------------------------------------------------------------------- */
/* 1. 羁绊                                                                     */
/* -------------------------------------------------------------------------- */

export async function getBondState(
  repos: Repositories,
  data: Wp9HeroSystemsTablesData,
  playerId: string,
  heroId: string,
): Promise<Wp9BondStateResponse> {
  await requireOwnedHero(repos, playerId, heroId);
  const heroRows = await repos.heroes.listByPlayer(playerId);
  const summary = summarizeBonds(heroRows.map((row) => row.templateId), data);
  return {
    heroId,
    activeGroupIds: summary.activeGroupIds,
    activeBonuses: summary.activeBonuses,
    groups: summary.groups,
  };
}

/* -------------------------------------------------------------------------- */
/* 2. 天赋突破                                                                 */
/* -------------------------------------------------------------------------- */

async function buildTalentState(
  repos: Repositories,
  loadedTables: LoadedTables,
  data: Wp9HeroSystemsTablesData,
  player: PlayerRow,
  heroRow: PlayerHeroRow,
  now: number,
): Promise<Wp9TalentStateResponse> {
  const talentRow = await ensureTalentRow(repos, player.id, heroRow.id, now);
  const armyId = talentArmyIdForHero(loadedTables, heroRow, player);
  const params = data.tables.talent_params[0];
  const fragmentRow = await repos.p5.fragments.findByPlayerTemplate(player.id, heroRow.templateId);
  const fragments = fragmentRow?.quantity ?? 0;
  const templates = data.tables.talent_templates
    .filter((row) => row.armyid === armyId)
    .sort((a, b) => a.rank - b.rank);
  const maxRank = Math.max(1, templates[templates.length - 1]?.rank ?? 1);
  return {
    heroId: heroRow.id,
    templateId: heroRow.templateId,
    armyId,
    rank: Math.min(talentRow.rank, maxRank),
    maxRank,
    attemptsUsedToday: talentRow.attemptsUsed,
    dailyAttemptLimit: Math.max(1, params?.talent_refresh_times ?? 20),
    resolvedBonuses: calcTalentBonuses(data, armyId, talentRow.rank),
    steps: templates.map((row) => {
      const cost = calcTalentStepCost(params, row.rank);
      return {
        id: row.id,
        rank: row.rank,
        requireLevel: Math.max(1, row.require_level ?? 1),
        requireStar: Math.max(1, row.require_star ?? 1),
        completed: row.rank <= talentRow.rank,
        affordable: player.copper >= cost.copper && fragments >= cost.fragments,
        cost,
        bonuses: calcTalentStepBonus(row),
      };
    }),
  };
}

export async function getTalentState(
  repos: Repositories,
  loadedTables: LoadedTables,
  data: Wp9HeroSystemsTablesData,
  playerId: string,
  heroId: string,
  now: number,
): Promise<Wp9TalentStateResponse> {
  const player = await lockPlayer(repos, playerId);
  const heroRow = await requireOwnedHero(repos, playerId, heroId);
  return buildTalentState(repos, loadedTables, data, player, heroRow, now);
}

export async function challengeTalent(
  repos: Repositories,
  loadedTables: LoadedTables,
  data: Wp9HeroSystemsTablesData,
  playerId: string,
  heroId: string,
  nextSeed: () => number,
  now: number,
): Promise<Omit<Wp9TalentChallengeResponse, 'playerState'>> {
  const player = await lockPlayer(repos, playerId);
  const heroRow = await requireOwnedHero(repos, playerId, heroId);
  const talentRow = await ensureTalentRow(repos, playerId, heroId, now);
  const armyId = talentArmyIdForHero(loadedTables, heroRow, player);
  const templates = data.tables.talent_templates
    .filter((row) => row.armyid === armyId)
    .sort((a, b) => a.rank - b.rank);
  const next = templates.find((row) => row.rank === talentRow.rank + 1);
  if (!next) throw appError('CONFLICT', '该武将天赋已全部突破');
  if (heroRow.level < (next.require_level ?? 1) || heroRow.star < (next.require_star ?? 1)) {
    throw appError(
      'PREREQUISITE_NOT_MET',
      `需要武将 Lv.${next.require_level ?? 1}、${next.require_star ?? 1}★ 才能突破`,
    );
  }
  const params = data.tables.talent_params[0];
  const dailyLimit = Math.max(1, params?.talent_refresh_times ?? 20);
  if (talentRow.attemptsUsed >= dailyLimit) {
    throw appError('CONFLICT', `今日天赋突破次数已用尽（${dailyLimit}/${dailyLimit}）`);
  }
  const cost = calcTalentStepCost(params, next.rank);
  if (player.copper < cost.copper) {
    throw appError('INSUFFICIENT_RESOURCES', `铜钱不足，需要 ${cost.copper}`, {
      required: cost.copper,
      available: player.copper,
    });
  }
  const fragmentRow = await repos.p5.fragments.findByPlayerTemplate(playerId, heroRow.templateId);
  const availableFragments = fragmentRow?.quantity ?? 0;
  if (availableFragments < cost.fragments) {
    throw appError('INSUFFICIENT_RESOURCES', `武将碎片不足，需要 ${cost.fragments}`, {
      required: cost.fragments,
      available: availableFragments,
    });
  }
  await repos.players.update(playerId, {
    copper: player.copper - cost.copper,
    updatedAt: now,
  });
  await repos.p5.fragments.add(playerId, heroRow.templateId, -cost.fragments, now);
  await repos.wp9.talents.update(playerId, heroId, {
    attemptsUsed: talentRow.attemptsUsed + 1,
    attemptsDate: todayUtc(now),
    updatedAt: now,
  });

  const battleCtx = await buildBattleContext(repos, loadedTables, playerId);
  const preferredEnemyIds = [
    `hero_gen_${next.id}`,
    `hero_gen_${100 + next.rank}`,
    heroRow.templateId,
  ];
  const enemyHero =
    loadedTables.heroes.find((hero) => preferredEnemyIds.includes(hero.id)) ??
    loadedTables.heroes[next.id % loadedTables.heroes.length]!;
  const enemyLevel = Math.max(1, Math.min(80, Math.floor((next.require_level ?? 60) / 2)));
  const enemyStar = Math.max(1, Math.min(6, Math.floor((next.require_star ?? 10) / 10)));
  const enemyUnits = buildEnemyUnits(
    [{ heroId: enemyHero.id, level: enemyLevel, star: enemyStar, slot: 4 }],
    loadedTables,
  );
  const seed = nextSeed() >>> 0;
  const battleReport = simulateBattle({
    mode: 'PVE',
    seed,
    units: [...battleCtx.units, ...enemyUnits],
  });
  const won = battleReport.summary.winnerSide === 'PLAYER';
  let rankAfter = talentRow.rank;
  let reputationGained = 0;
  if (won) {
    rankAfter = next.rank;
    await repos.wp9.talents.update(playerId, heroId, { rank: rankAfter, updatedAt: now });
    reputationGained = 20 * next.rank;
    await addReputation(repos, playerId, reputationGained, now);
  }
  const state = await buildTalentState(
    repos,
    loadedTables,
    data,
    await lockPlayer(repos, playerId),
    heroRow,
    now,
  );
  const costRewards: Reward[] = [{ type: 'COPPER', amount: cost.copper }];
  if (cost.fragments > 0) {
    costRewards.push({ type: 'ITEM', itemId: 'hero_fragments', amount: cost.fragments });
  }
  return {
    heroId,
    won,
    rankBefore: talentRow.rank,
    rankAfter,
    cost: costRewards,
    battleReport,
    reputationGained,
    state,
  };
}

/* -------------------------------------------------------------------------- */
/* 3. 四色将魂 / 聚魂 / 炼魂                                                   */
/* -------------------------------------------------------------------------- */

async function buildSoulState(
  repos: Repositories,
  data: Wp9HeroSystemsTablesData,
  playerId: string,
  heroId: string,
  now: number,
): Promise<Wp9SoulStateResponse> {
  const soul = await ensureSoulRow(repos, playerId, heroId, now);
  const startMode = data.tables.general_soul_start_modes.find((row) => row.type === 1);
  const transforms = await repos.wp9.transforms.listRecent(playerId, heroId, 12);
  const modes = data.tables.general_soul_grow_modes
    .map((row) => ({
      mode: row.grow_mode,
      cost: row.cost,
      isGold: Boolean(row.isgold),
      vipRequire: Math.max(0, row.vip_require ?? 0),
      rate: getSoulGrowRate(row.grow_mode, data),
    }))
    .sort((a, b) => a.mode - b.mode);
  return {
    heroId,
    colors: soulCounts(soul),
    soulLevel: Math.max(1, soul.soulLevel),
    soulExp: Math.max(0, soul.soulExp),
    nextLevelExp: getSoulNextLevelExp(soul.soulLevel),
    skillPoints: Math.max(0, soul.skillPoints),
    gatherLevel: Math.max(1, soul.gatherLevel),
    gatherUsedToday: soul.gatherUsedToday,
    gatherFreeTimes: Math.max(0, startMode?.free_times ?? 2),
    gatherRate: Math.max(1, startMode?.gather_rate ?? 1),
    recruitCosts: getRecruitCosts(data),
    growModes: modes,
    transforms: transforms.map((row) => ({
      id: row.id,
      sourceColor: row.sourceColor,
      targetColor: row.targetColor,
      sourceAmount: row.sourceAmount,
      targetAmount: row.targetAmount,
      reason: row.reason,
      createdAt: row.createdAt,
    })),
  };
}

export async function getSoulState(
  repos: Repositories,
  data: Wp9HeroSystemsTablesData,
  playerId: string,
  heroId: string,
  now: number,
): Promise<Wp9SoulStateResponse> {
  await lockPlayer(repos, playerId);
  await requireOwnedHero(repos, playerId, heroId);
  return buildSoulState(repos, data, playerId, heroId, now);
}

export async function growSoul(
  repos: Repositories,
  data: Wp9HeroSystemsTablesData,
  playerId: string,
  heroId: string,
  input: Wp9SoulGrowRequest,
  nextSeed: () => number,
  now: number,
): Promise<Wp9SoulMutationResponse> {
  const player = await lockPlayer(repos, playerId);
  await requireOwnedHero(repos, playerId, heroId);
  const soul = await ensureSoulRow(repos, playerId, heroId, now);
  const modeConfig = data.tables.general_soul_grow_modes.find(
    (row) => row.grow_mode === input.mode,
  );
  if (!modeConfig) throw appError('PREREQUISITE_NOT_MET', '该聚魂模式未配置');
  if ((modeConfig.vip_require ?? 0) > player.vipLevel) {
    throw appError('PREREQUISITE_NOT_MET', `需要 VIP ${modeConfig.vip_require} 才能使用该聚魂模式`);
  }
  const colors = soulCounts(soul);
  if (colors[input.color] < 1) {
    throw appError('INSUFFICIENT_RESOURCES', `${input.color} 将魂不足`);
  }
  if (modeConfig.isgold) {
    if (player.gold < modeConfig.cost) {
      throw appError('INSUFFICIENT_RESOURCES', `元宝不足，需要 ${modeConfig.cost}`);
    }
    await repos.players.update(playerId, {
      gold: player.gold - modeConfig.cost,
      updatedAt: now,
    });
  } else {
    if (player.copper < modeConfig.cost) {
      throw appError('INSUFFICIENT_RESOURCES', `铜钱不足，需要 ${modeConfig.cost}`);
    }
    await repos.players.update(playerId, {
      copper: player.copper - modeConfig.cost,
      updatedAt: now,
    });
  }
  const nextColors = { ...colors, [input.color]: colors[input.color] - 1 };
  const seed = nextSeed() >>> 0;
  const rate = getSoulGrowRate(input.mode, data);
  const success = Math.abs(seed) % 100 < rate;
  const resolved = resolveSoulLevel(soul.soulExp + (success ? input.mode : 0));
  await repos.wp9.souls.update(playerId, heroId, {
    ...nextColors,
    soulLevel: resolved.level,
    soulExp: resolved.exp,
    updatedAt: now,
  });
  await repos.wp9.transforms.insert({
    id: randomUUID(),
    playerId,
    heroId,
    sourceColor: input.color,
    targetColor: success ? 'soul_exp' : 'grow_failed',
    sourceAmount: 1,
    targetAmount: success ? input.mode : 0,
    reason: `grow_mode_${input.mode}`,
    seed,
    createdAt: now,
  });
  const consumed = emptySoulCounts();
  consumed[input.color] = 1;
  return {
    state: await buildSoulState(repos, data, playerId, heroId, now),
    success,
    gained: emptySoulCounts(),
    consumed,
    sourceColor: input.color,
    targetColor: success ? 'soul_exp' : 'grow_failed',
    rewards: [],
  };
}

export async function harvestSoul(
  repos: Repositories,
  data: Wp9HeroSystemsTablesData,
  playerId: string,
  heroId: string,
  input: Wp9SoulHarvestRequest,
  nextSeed: () => number,
  now: number,
): Promise<Wp9SoulMutationResponse> {
  const player = await lockPlayer(repos, playerId);
  await requireOwnedHero(repos, playerId, heroId);
  const soul = await ensureSoulRow(repos, playerId, heroId, now);
  const gatherMode = input.gatherMode ?? 1;
  const config = data.tables.general_soul_start_modes.find((row) => row.type === gatherMode);
  if (!config) throw appError('PREREQUISITE_NOT_MET', '该聚魂起手模式未配置');
  if ((config.require_level ?? 1) > player.level) {
    throw appError('PREREQUISITE_NOT_MET', `需要主公 Lv.${config.require_level} 才能使用该聚魂模式`);
  }
  const freeTimes = Math.max(0, config.free_times ?? 0);
  const isFree = soul.gatherUsedToday < freeTimes;
  const cost = isFree ? 0 : config.price;
  if (cost > 0) {
    if (player.copper < cost) {
      throw appError('INSUFFICIENT_RESOURCES', `铜钱不足，需要 ${cost}`);
    }
    await repos.players.update(playerId, {
      copper: player.copper - cost,
      updatedAt: now,
    });
  }
  const draws = Math.max(1, Math.round(config.gather_rate ?? 1));
  const weights = getSoulWeights(soul.gatherLevel, data);
  const gained = emptySoulCounts();
  let firstSeed: number | null = null;
  for (let i = 0; i < draws; i += 1) {
    const seed = nextSeed() >>> 0;
    if (firstSeed === null) firstSeed = seed;
    gained[pickSoulColor(weights, seed)] += 1;
  }
  const colors = soulCounts(soul);
  colors.blue += gained.blue;
  colors.purple += gained.purple;
  colors.orange += gained.orange;
  colors.red += gained.red;
  await repos.wp9.souls.update(playerId, heroId, {
    ...colors,
    gatherUsedToday: soul.gatherUsedToday + 1,
    gatherDate: todayUtc(now),
    gatherLevel: Math.max(soul.gatherLevel, gatherMode),
    updatedAt: now,
  });
  for (const color of ['blue', 'purple', 'orange', 'red'] as const) {
    if (gained[color] <= 0) continue;
    await repos.wp9.transforms.insert({
      id: randomUUID(),
      playerId,
      heroId,
      sourceColor: `gather_mode_${gatherMode}`,
      targetColor: color,
      sourceAmount: 1,
      targetAmount: gained[color],
      reason: 'harvest',
      seed: firstSeed,
      createdAt: now,
    });
  }
  return {
    state: await buildSoulState(repos, data, playerId, heroId, now),
    success: true,
    gained,
    consumed: emptySoulCounts(),
    sourceColor: `gather_mode_${gatherMode}`,
    targetColor: 'soul',
    rewards: [],
  };
}

export async function exchangeSoul(
  repos: Repositories,
  data: Wp9HeroSystemsTablesData,
  playerId: string,
  heroId: string,
  input: Wp9SoulExchangeRequest,
  now: number,
): Promise<Wp9SoulMutationResponse> {
  await lockPlayer(repos, playerId);
  await requireOwnedHero(repos, playerId, heroId);
  const soul = await ensureSoulRow(repos, playerId, heroId, now);
  const colors = soulCounts(soul);
  const gained = emptySoulCounts();
  const consumed = emptySoulCounts();
  const rewards: Reward[] = [];
  let sourceColor: string;
  let targetColor: string;

  if (input.mode === 'skill') {
    const exchange = data.tables.orange_soul_exchanges.find((row) => row.id === input.exchangeId);
    if (!exchange) throw appError('NOT_FOUND', '橙魂兑换项不存在');
    if (colors.orange < exchange.orange_cost) {
      throw appError('INSUFFICIENT_RESOURCES', `橙魂不足，需要 ${exchange.orange_cost}`);
    }
    colors.orange -= exchange.orange_cost;
    await repos.wp9.souls.update(playerId, heroId, {
      ...colors,
      skillPoints: soul.skillPoints + exchange.skill_point,
      updatedAt: now,
    });
    await repos.wp9.transforms.insert({
      id: randomUUID(),
      playerId,
      heroId,
      sourceColor: 'orange',
      targetColor: 'skill_point',
      sourceAmount: exchange.orange_cost,
      targetAmount: exchange.skill_point,
      reason: `orange_soul_exchange_${exchange.id}`,
      seed: null,
      createdAt: now,
    });
    consumed.orange = exchange.orange_cost;
    sourceColor = 'orange';
    targetColor = 'skill_point';
    rewards.push({ type: 'ITEM', itemId: 'skill_point', amount: exchange.skill_point });
  } else {
    if (input.fromColor === input.toColor) {
      throw appError('VALIDATION_ERROR', '来源与目标将魂颜色不能相同');
    }
    const conversion = calcSoulConversion(input.fromColor, input.toColor, input.amount, data);
    if (conversion.target <= 0) {
      throw appError('VALIDATION_ERROR', '转换数量过少，无法产出目标将魂');
    }
    if (colors[input.fromColor] < conversion.source) {
      throw appError(
        'INSUFFICIENT_RESOURCES',
        `${input.fromColor} 将魂不足，需要 ${conversion.source}`,
      );
    }
    colors[input.fromColor] -= conversion.source;
    colors[input.toColor] += conversion.target;
    await repos.wp9.souls.update(playerId, heroId, { ...colors, updatedAt: now });
    await repos.wp9.transforms.insert({
      id: randomUUID(),
      playerId,
      heroId,
      sourceColor: input.fromColor,
      targetColor: input.toColor,
      sourceAmount: conversion.source,
      targetAmount: conversion.target,
      reason: 'color_exchange',
      seed: null,
      createdAt: now,
    });
    consumed[input.fromColor] = conversion.source;
    gained[input.toColor] = conversion.target;
    sourceColor = input.fromColor;
    targetColor = input.toColor;
  }

  return {
    state: await buildSoulState(repos, data, playerId, heroId, now),
    success: true,
    gained,
    consumed,
    sourceColor,
    targetColor,
    rewards,
  };
}

export async function handleHeroSoulAction(
  repos: Repositories,
  data: Wp9HeroSystemsTablesData,
  playerId: string,
  heroId: string,
  input: Wp9HeroSoulActionRequest,
  nextSeed: () => number,
  now: number,
): Promise<Wp9SoulMutationResponse> {
  if (input.action === 'grow') {
    return growSoul(
      repos,
      data,
      playerId,
      heroId,
      { color: input.color, mode: input.mode },
      nextSeed,
      now,
    );
  }
  if (input.action === 'harvest') {
    return harvestSoul(
      repos,
      data,
      playerId,
      heroId,
      { gatherMode: input.gatherMode },
      nextSeed,
      now,
    );
  }
  return exchangeSoul(
    repos,
    data,
    playerId,
    heroId,
    input.mode === 'color'
      ? {
          mode: 'color',
          fromColor: input.fromColor,
          toColor: input.toColor,
          amount: input.amount,
        }
      : { mode: 'skill', exchangeId: input.exchangeId },
    now,
  );
}

/* -------------------------------------------------------------------------- */
/* 4. 练功房                                                                   */
/* -------------------------------------------------------------------------- */

async function buildTrainingState(
  repos: Repositories,
  data: Wp9HeroSystemsTablesData,
  playerId: string,
  heroId: string,
): Promise<Wp9TrainingStateResponse> {
  const rows = await repos.wp9.training.listByPlayer(playerId);
  const rowBySlot = new Map(rows.map((row) => [row.slotIndex, row]));
  const buys = new Map(data.tables.training_slot_buys.map((row) => [row.slot, row]));
  const slots = [1, 2, 3, 4, 5].map((slotIndex) => {
    const row = rowBySlot.get(slotIndex);
    const unlocked = slotIndex === 1 || row !== undefined;
    const templateId = row?.templateId ?? null;
    const level = Math.max(1, row?.level ?? 1);
    return {
      slot: slotIndex,
      unlocked,
      unlockGold: Math.max(0, Math.round(buys.get(slotIndex)?.gold ?? 0)),
      templateId,
      level,
      exp: Math.max(0, row?.exp ?? 0),
      nextLevelExp:
        templateId !== null ? getTrainingExpRequirement(data, templateId, level + 1) : null,
    };
  });
  return {
    heroId,
    slots,
    templates: data.tables.training_templates
      .map((row) => ({
        id: row.id,
        name: row.name,
        description: row.desc ?? '',
        type: Math.max(0, row.type ?? 0),
        classType: Math.max(0, row.class_type ?? 0),
        characterLevel: Math.max(1, row.character_level ?? 1),
        maxLevel: Math.max(1, row.max_level ?? 1),
        bonusType: row.bonus_type ?? '',
        bonusValue: Math.max(0, row.bonus_value ?? 0),
      }))
      .sort((a, b) => a.id - b.id),
    events: data.tables.training_events
      .map((row) => ({
        id: row.id,
        level: row.level,
        type: row.type,
        name: row.name ?? `训练 #${row.id}`,
        bonus: Math.max(0, Math.round(row.bonus ?? 0)),
      }))
      .sort((a, b) => a.id - b.id),
    classNames: Object.fromEntries(
      data.tables.training_classs.map((row) => [String(row.id), row.name]),
    ),
  };
}

export async function getTrainingState(
  repos: Repositories,
  data: Wp9HeroSystemsTablesData,
  playerId: string,
  heroId: string,
): Promise<Wp9TrainingStateResponse> {
  await requireOwnedHero(repos, playerId, heroId);
  return buildTrainingState(repos, data, playerId, heroId);
}

export async function handleTrainingAction(
  repos: Repositories,
  data: Wp9HeroSystemsTablesData,
  playerId: string,
  heroId: string,
  input: Wp9TrainingRequest,
  now: number,
): Promise<Wp9TrainingResponse> {
  const player = await lockPlayer(repos, playerId);
  const heroRow = await requireOwnedHero(repos, playerId, heroId);
  let costCopper = 0;
  let heroExpGained = 0;

  if (input.action === 'buy-slot') {
    if (input.slotIndex === 1) {
      throw appError('VALIDATION_ERROR', '第 1 练功槽位默认解锁');
    }
    const existing = await repos.wp9.training.findByPlayerSlot(playerId, input.slotIndex);
    if (existing) throw appError('CONFLICT', `第 ${input.slotIndex} 槽位已解锁`);
    const buy = data.tables.training_slot_buys.find((row) => row.slot === input.slotIndex);
    const goldCost = Math.max(0, Math.round(buy?.gold ?? 0));
    if (player.gold < goldCost) {
      throw appError('INSUFFICIENT_RESOURCES', `元宝不足，需要 ${goldCost}`);
    }
    if (goldCost > 0) {
      await repos.players.update(playerId, { gold: player.gold - goldCost, updatedAt: now });
    }
    await repos.wp9.training.insert({
      id: randomUUID(),
      playerId,
      slotIndex: input.slotIndex,
      templateId: null,
      level: 1,
      exp: 0,
      updatedAt: now,
    });
  } else {
    let slot = await repos.wp9.training.findByPlayerSlot(playerId, input.slotIndex);
    if (!slot) {
      if (input.slotIndex !== 1) {
        throw appError('PREREQUISITE_NOT_MET', `请先解锁第 ${input.slotIndex} 练功槽位`);
      }
      slot = await repos.wp9.training.insert({
        id: randomUUID(),
        playerId,
        slotIndex: 1,
        templateId: input.templateId,
        level: 1,
        exp: 0,
        updatedAt: now,
      });
    }
    const template = data.tables.training_templates.find((row) => row.id === input.templateId);
    if (!template) throw appError('NOT_FOUND', '练功模板不存在');
    if ((template.character_level ?? 1) > player.level) {
      throw appError(
        'PREREQUISITE_NOT_MET',
        `需要主公 Lv.${template.character_level ?? 1} 才能修炼 ${template.name}`,
      );
    }
    const times = input.times ?? 1;
    costCopper = Math.max(100, (template.character_level ?? 1) * 100) * times;
    if (player.copper < costCopper) {
      throw appError('INSUFFICIENT_RESOURCES', `铜钱不足，需要 ${costCopper}`);
    }
    await repos.players.update(playerId, {
      copper: player.copper - costCopper,
      updatedAt: now,
    });
    let level = slot.templateId === input.templateId ? slot.level : 1;
    let exp = slot.templateId === input.templateId ? slot.exp : 0;
    const maxLevel = Math.max(1, template.max_level ?? 1);
    const perSession = calcTrainingSessionExp(data, input.templateId, level);
    const gained = perSession * times;
    heroExpGained = gained;
    exp += gained;
    while (level < maxLevel) {
      const required = getTrainingExpRequirement(data, input.templateId, level + 1);
      if (exp < required) break;
      exp -= required;
      level += 1;
    }
    await repos.wp9.training.update(playerId, input.slotIndex, {
      templateId: input.templateId,
      level,
      exp,
      updatedAt: now,
    });
    await repos.heroes.update(heroId, { exp: heroRow.exp + gained, updatedAt: now });
  }

  const costRewards: Reward[] = [];
  if (costCopper > 0) costRewards.push({ type: 'COPPER', amount: costCopper });
  const rewardList: Reward[] =
    heroExpGained > 0 ? [{ type: 'HERO_EXP', amount: heroExpGained }] : [];
  return {
    state: await buildTrainingState(repos, data, playerId, heroId),
    heroExpGained,
    cost: costRewards,
    rewards: rewardList,
  };
}

/* -------------------------------------------------------------------------- */
/* 5. 声望 / 官职 / 俸禄                                                       */
/* -------------------------------------------------------------------------- */

async function buildReputationState(
  repos: Repositories,
  data: Wp9HeroSystemsTablesData,
  playerId: string,
  now: number,
): Promise<Wp9ReputationStateResponse> {
  const row = await ensureReputationRow(repos, playerId, now);
  const progress = resolveReputationProgress(row.reputation, data);
  const today = todayUtc(now);
  const claim = await repos.wp9.reputation.findClaim(playerId, today);
  return {
    ...progress,
    salaryClaimedToday: row.lastSalaryDate === today || claim !== null,
    lastClaimDate: row.lastSalaryDate ?? null,
    activeBonuses: rankBonusBundle(progress.rank),
  };
}

export async function getReputationState(
  repos: Repositories,
  data: Wp9HeroSystemsTablesData,
  playerId: string,
  now: number,
): Promise<Wp9ReputationStateResponse> {
  await lockPlayer(repos, playerId);
  return buildReputationState(repos, data, playerId, now);
}

export async function claimSalary(
  repos: Repositories,
  loadedTables: LoadedTables,
  data: Wp9HeroSystemsTablesData,
  playerId: string,
  now: number,
): Promise<Omit<Wp9SalaryClaimResponse, 'playerState'>> {
  await lockPlayer(repos, playerId);
  const reputationRow = await ensureReputationRow(repos, playerId, now);
  const today = todayUtc(now);
  const existing = await repos.wp9.reputation.findClaim(playerId, today);
  if (existing || reputationRow.lastSalaryDate === today) {
    throw appError('EVENT_ALREADY_CLAIMED', '今日俸禄已领取');
  }
  const stateBefore = await buildReputationState(repos, data, playerId, now);
  if (stateBefore.salaryAmount <= 0) {
    throw appError('PREREQUISITE_NOT_MET', '当前官职没有可领取俸禄');
  }
  await repos.wp9.reputation.insertClaim({
    id: randomUUID(),
    playerId,
    claimDate: today,
    rankId: stateBefore.rank.id,
    amount: stateBefore.salaryAmount,
    claimedAt: now,
  });
  await repos.wp9.reputation.update(playerId, { lastSalaryDate: today, updatedAt: now });
  const rewards: Reward[] = [{ type: 'COPPER', amount: stateBefore.salaryAmount }];
  await applyRewards(repos, loadedTables, playerId, rewards, now);
  return {
    claimed: true,
    amount: stateBefore.salaryAmount,
    claimDate: today,
    rewards,
    state: await buildReputationState(repos, data, playerId, now),
  };
}

/* -------------------------------------------------------------------------- */
/* 6. 门派宝库                                                                 */
/* -------------------------------------------------------------------------- */

async function buildFactionState(
  repos: Repositories,
  data: Wp9HeroSystemsTablesData,
  playerId: string,
  now: number,
): Promise<Wp9FactionStateResponse> {
  const reputationRow = await ensureReputationRow(repos, playerId, now);
  const factionRow = await ensureFactionRow(repos, playerId, now);
  const progress = resolveFactionProgress(reputationRow.reputation, data);
  const sides = data.tables.faction_sides
    .filter((row): row is typeof row & { id: number } => typeof row.id === 'number')
    .map((row) => ({
      id: row.id,
      name: row.name ?? `门派 ${row.id}`,
      description: row.desc ?? '',
    }))
    .sort((a, b) => a.id - b.id);
  const drops = data.tables.faction_drops
    .filter((row) => row.faction_side !== undefined)
    .map((row) => {
      const baseAmount = row.param1 ?? row.param0 ?? 0;
      const descriptor = describeWp9Treasure(row.idtreasure_type, baseAmount);
      return {
        id: row.id,
        factionSide: row.faction_side ?? 0,
        level: Math.max(0, row.level ?? 0),
        treasureType: row.idtreasure_type ?? null,
        param0: row.param0 ?? null,
        param1: row.param1 ?? null,
        ratio: row.ratio ?? null,
        reserve: Boolean(row.reserve),
        exchangeCost: calcFactionExchangeCost(progress.exchangeCost, 1),
        rewardLabel: descriptor?.label ?? `未识别宝物(type=${row.idtreasure_type ?? '无'})`,
      };
    })
    .sort((a, b) => a.factionSide - b.factionSide || a.id - b.id);
  return {
    side: factionRow.factionSide,
    contribution: factionRow.contribution,
    contributionLimit: progress.contributionLimit,
    level: progress.level,
    title: progress.title,
    exchangeCost: progress.exchangeCost,
    sides,
    drops,
  };
}

export async function getFactionState(
  repos: Repositories,
  data: Wp9HeroSystemsTablesData,
  playerId: string,
  now: number,
): Promise<Wp9FactionStateResponse> {
  await lockPlayer(repos, playerId);
  return buildFactionState(repos, data, playerId, now);
}

export async function handleFactionExchange(
  repos: Repositories,
  loadedTables: LoadedTables,
  data: Wp9HeroSystemsTablesData,
  playerId: string,
  input: Wp9FactionExchangeRequest,
  now: number,
): Promise<Omit<Wp9FactionExchangeResponse, 'playerState'>> {
  const player = await lockPlayer(repos, playerId);
  const factionRow = await ensureFactionRow(repos, playerId, now);
  const reputationRow = await ensureReputationRow(repos, playerId, now);
  const side = input.side ?? factionRow.factionSide ?? 1;
  if (!data.tables.faction_sides.some((row) => row.id === side)) {
    throw appError('VALIDATION_ERROR', `门派阵营不存在: ${side}`);
  }
  const progress = resolveFactionProgress(reputationRow.reputation, data);
  let contributionDelta = 0;
  let costCopper = 0;
  const rewards: Reward[] = [];

  if (input.action === 'contribute') {
    const remaining = Math.max(0, progress.contributionLimit - factionRow.contribution);
    if (remaining <= 0) {
      throw appError('CONFLICT', `门派贡献已达上限 ${progress.contributionLimit}`);
    }
    const actual = Math.min(input.copper, remaining);
    if (player.copper < actual) {
      throw appError('INSUFFICIENT_RESOURCES', `铜钱不足，需要 ${actual}`);
    }
    await repos.players.update(playerId, { copper: player.copper - actual, updatedAt: now });
    await repos.wp9.faction.update(playerId, {
      factionSide: side,
      contribution: factionRow.contribution + actual,
      updatedAt: now,
    });
    contributionDelta = actual;
    costCopper = actual;
  } else {
    const drop = data.tables.faction_drops.find((row) => row.id === input.dropId);
    if (!drop || drop.faction_side !== side) {
      throw appError('NOT_FOUND', '该门派宝库不存在所选宝物');
    }
    const count = input.count ?? 1;
    const cost = calcFactionExchangeCost(progress.exchangeCost, count);
    if (factionRow.contribution < cost) {
      throw appError('INSUFFICIENT_RESOURCES', `门派贡献不足，需要 ${cost}`, {
        required: cost,
        available: factionRow.contribution,
      });
    }
    const baseAmount = drop.param1 ?? drop.param0 ?? 0;
    const descriptor = describeWp9Treasure(drop.idtreasure_type, baseAmount * count);
    if (!descriptor) {
      throw appError('PREREQUISITE_NOT_MET', '该门派宝物的奖励类型尚未映射');
    }
    await repos.wp9.faction.update(playerId, {
      factionSide: side,
      contribution: factionRow.contribution - cost,
      updatedAt: now,
    });
    contributionDelta = -cost;
    if (descriptor.kind === 'SOUL') {
      let heroId = input.heroId;
      if (!heroId) {
        const heroes = await repos.heroes.listByPlayer(playerId);
        heroId = heroes.find((row) => row.isMainHero)?.id ?? heroes[0]?.id;
      }
      if (!heroId) throw appError('PREREQUISITE_NOT_MET', '没有可接收将魂的武将');
      await requireOwnedHero(repos, playerId, heroId);
      await addSoulToHero(repos, playerId, heroId, descriptor.color, descriptor.amount, now);
      rewards.push({
        type: 'ITEM',
        itemId: `wp9_soul_${descriptor.color}`,
        amount: descriptor.amount,
      });
    } else {
      const reward: Reward = { type: descriptor.kind, amount: descriptor.amount };
      await applyRewards(repos, loadedTables, playerId, [reward], now);
      rewards.push(reward);
    }
  }

  return {
    state: await buildFactionState(repos, data, playerId, now),
    contributionDelta,
    costCopper,
    rewards,
  };
}

/* -------------------------------------------------------------------------- */
/* 7. 冥想 / 巡查                                                              */
/* -------------------------------------------------------------------------- */

async function buildMeditationState(
  repos: Repositories,
  data: Wp9HeroSystemsTablesData,
  player: PlayerRow,
  now: number,
): Promise<Wp9MeditationStateResponse> {
  const row = await ensureMeditationRow(repos, player.id, now);
  const today = todayUtc(now);
  const pendingExp = calcMeditationExp(
    player.level,
    now - row.lastClaimAt,
    data,
    MEDITATION_CAP_HOURS,
  );
  const patrol = resolvePatrolTemplate(player.level, data);
  return {
    level: player.level,
    expPerHour: getMeditationExpPerHour(player.level, data),
    pendingExp,
    capHours: MEDITATION_CAP_HOURS,
    lastClaimAt: row.lastClaimAt,
    lastPatrolDate: row.lastPatrolDate ?? null,
    patrol: { ...patrol, claimableToday: row.lastPatrolDate !== today },
    patrols: data.tables.general_patrol_templates
      .map((entry) => {
        const resolved = resolvePatrolTemplate(entry.level, data);
        return {
          level: entry.level,
          name: entry.xuncha_name ?? resolved.name,
          description: entry.xuncha_desc ?? '',
          trainingName: entry.xunlian_name ?? '',
          trainingDescription: entry.xunlian_desc ?? '',
          bonus: Math.max(0, Math.round(entry.bonus ?? 0)),
          claimableToday: false,
        };
      })
      .sort((a, b) => a.level - b.level),
  };
}

export async function getMeditationState(
  repos: Repositories,
  data: Wp9HeroSystemsTablesData,
  playerId: string,
  now: number,
): Promise<Wp9MeditationStateResponse> {
  const player = await lockPlayer(repos, playerId);
  return buildMeditationState(repos, data, player, now);
}

export async function handleMeditationAction(
  repos: Repositories,
  loadedTables: LoadedTables,
  data: Wp9HeroSystemsTablesData,
  playerId: string,
  action: 'meditate' | 'patrol',
  now: number,
): Promise<Omit<Wp9MeditationResponse, 'playerState'>> {
  const player = await lockPlayer(repos, playerId);
  const row = await ensureMeditationRow(repos, playerId, now);
  const rewards: Reward[] = [];
  let gainedExp = 0;
  if (action === 'meditate') {
    gainedExp = calcMeditationExp(
      player.level,
      now - row.lastClaimAt,
      data,
      MEDITATION_CAP_HOURS,
    );
    await repos.wp9.meditation.update(playerId, { lastClaimAt: now, updatedAt: now });
    if (gainedExp > 0) {
      rewards.push({ type: 'HERO_EXP', amount: gainedExp });
      await applyRewards(repos, loadedTables, playerId, rewards, now);
    }
  } else {
    const today = todayUtc(now);
    const patrolClaim = await repos.wp9.claims.find(playerId, 'patrol_daily', today);
    if (row.lastPatrolDate === today || patrolClaim) {
      throw appError('EVENT_ALREADY_CLAIMED', '今日巡查收益已领取');
    }
    const copper = calcPatrolCopper(player.level, data);
    await repos.wp9.meditation.update(playerId, { lastPatrolDate: today, updatedAt: now });
    await repos.wp9.claims.insert({
      id: randomUUID(),
      playerId,
      claimKind: 'patrol_daily',
      claimKey: today,
      claimedAt: now,
      payloadJson: '{}',
    });
    rewards.push({ type: 'COPPER', amount: copper });
    await applyRewards(repos, loadedTables, playerId, rewards, now);
  }
  return {
    action,
    gainedExp,
    rewards,
    state: await buildMeditationState(repos, data, await lockPlayer(repos, playerId), now),
  };
}

/* -------------------------------------------------------------------------- */
/* 8. 橙将招募任务链                                                           */
/* -------------------------------------------------------------------------- */

function buildPremiumQuestView(
  row: Wp9HeroSystemsTablesData['tables']['premium_quests'][number],
) {
  return {
    id: row.id,
    needTreasure: row.need_treasure ?? null,
    needAmount: row.need_amount ?? null,
    awardTreasure: row.award_treasure ?? null,
    awardAmount: row.award_amount ?? null,
    friendship: row.friendship ?? null,
    goldCost: row.gold_cost ?? null,
    desc: `原版精彩任务 #${row.desc ?? row.id}`,
  };
}

export async function getGeneralQuestsState(
  repos: Repositories,
  data: Wp9HeroSystemsTablesData,
  playerId: string,
): Promise<Wp9GeneralQuestsResponse> {
  const heroRows = await repos.heroes.listByPlayer(playerId);
  const soulRows = await repos.wp9.souls.listByPlayer(playerId);
  const progressRows = await repos.wp9.quests.listByPlayer(playerId);
  const progressByQuest = new Map(progressRows.map((row) => [row.questId, row]));
  const ownedGeneralIds = [
    ...new Set(
      heroRows
        .map((row) => extractGeneralOriginalId(row.templateId))
        .filter((id): id is number => id !== null),
    ),
  ].sort((a, b) => a - b);
  const orangeSoulCount = soulRows.reduce((sum, row) => sum + row.orange, 0);
  const conditionById = new Map(
    data.tables.general_quest_conditions.map((row) => [row.id, row]),
  );
  const rewardByQuest = new Map(
    data.tables.general_quest_rewards.map((row) => [row.idgeneral_quest, row]),
  );
  const claimByQuest = new Map<number, boolean>();
  for (const quest of data.tables.general_quests) {
    claimByQuest.set(
      quest.id,
      (await repos.wp9.claims.find(playerId, 'general_quest', String(quest.id))) !== null,
    );
  }

  const quests: Wp9GeneralQuestView[] = data.tables.general_quests
    .filter((row) => row.active !== false)
    .sort((a, b) => a.id - b.id)
    .map((quest) => {
      const condition = conditionById.get((quest.condition1 ?? 1) * 2);
      const conditionInfo = describeGeneralQuestCondition(condition, data);
      const reward = rewardByQuest.get(quest.id);
      const progressRow = progressByQuest.get(quest.id);
      const claimed = claimByQuest.get(quest.id) ?? false;
      const prereqClaimed = quest.prereq ? (claimByQuest.get(quest.prereq) ?? false) : true;
      let met = false;
      if (conditionInfo.conditionType === 1) {
        met = orangeSoulCount >= conditionInfo.requiredProgress;
      } else if (conditionInfo.conditionType === 2) {
        met = conditionInfo.param0 !== null && ownedGeneralIds.includes(conditionInfo.param0);
      } else if (conditionInfo.conditionType === 3) {
        met = (progressRow?.progress ?? 0) >= conditionInfo.requiredProgress;
      }
      const rewardDescriptor = reward?.param0
        ? null
        : describeWp9Treasure(reward?.treasure_type, reward?.param1);
      const rewardText = reward?.param0
        ? `解锁橙将 #${reward.param0}`
        : rewardDescriptor
          ? `${rewardDescriptor.label} ×${rewardDescriptor.amount}`
          : reward
            ? '任务奖励待映射'
            : '无奖励';
      const status: Wp9GeneralQuestView['status'] = claimed
        ? 'claimed'
        : !prereqClaimed
          ? 'locked'
          : met
            ? 'completed'
            : (progressRow?.progress ?? 0) > 0
              ? 'in_progress'
              : 'available';
      return {
        id: quest.id,
        chainGeneralId: quest.idgeneral ?? null,
        name: quest.name ?? `橙将任务 #${quest.id}`,
        description: quest.desc ?? '',
        prereqId: quest.prereq ?? null,
        final: Boolean(quest.final),
        status,
        conditionText: conditionInfo.text,
        progress: Math.min(conditionInfo.requiredProgress, progressRow?.progress ?? 0),
        requiredProgress: Math.max(1, conditionInfo.requiredProgress),
        rewardText,
        claimed,
      };
    });

  return {
    quests,
    premiumQuests: data.tables.premium_quests
      .map(buildPremiumQuestView)
      .sort((a, b) => a.id - b.id),
    premiumNews: data.tables.premium_quest_news
      .map((row) => ({
        id: row.id,
        needTreasure: row.need_treasure ?? null,
        needAmount: row.need_amount ?? null,
        awardTreasure: row.award_treasure ?? null,
        awardAmount: row.award_amount ?? null,
        friendship: null,
        goldCost: row.gold_cost ?? null,
        desc: `原版活动任务 #${row.desc ?? row.id}`,
      }))
      .sort((a, b) => a.id - b.id),
    premiumChains: data.tables.premium_general_quests
      .map((row) => ({
        generalTemplateId: row.idgeneral_template,
        startQuestId: Math.max(1, row.quest_startid ?? 1),
        maxStep: Math.max(1, row.quest_maxstep ?? 1),
      }))
      .sort((a, b) => a.generalTemplateId - b.generalTemplateId),
    purpleFreeGens: data.tables.purple_gen_frees
      .map((row) => ({
        origin: row.origin,
        generalTemplateId: row.idgeneral_template,
      }))
      .sort((a, b) => a.origin - b.origin),
    orangeSoulCount,
    ownedGeneralIds,
  };
}

export async function handleGeneralQuestAction(
  repos: Repositories,
  loadedTables: LoadedTables,
  data: Wp9HeroSystemsTablesData,
  playerId: string,
  input: Wp9GeneralQuestActionRequest,
  nextSeed: () => number,
  now: number,
): Promise<Omit<Wp9GeneralQuestActionResponse, 'playerState'>> {
  const player = await lockPlayer(repos, playerId);
  const quest = data.tables.general_quests.find((row) => row.id === input.questId);
  if (!quest || quest.active === false) throw appError('NOT_FOUND', '橙将任务不存在');
  const condition = data.tables.general_quest_conditions.find(
    (row) => row.id === (quest.condition1 ?? 1) * 2,
  );
  if (!condition) throw appError('PREREQUISITE_NOT_MET', '任务条件配置缺失');
  const prereqClaimed = quest.prereq
    ? (await repos.wp9.claims.find(playerId, 'general_quest', String(quest.prereq))) !== null
    : true;
  if (!prereqClaimed) {
    throw appError('PREREQUISITE_NOT_MET', `请先完成前置任务 #${quest.prereq}`);
  }
  const existingClaim = await repos.wp9.claims.find(
    playerId,
    'general_quest',
    String(quest.id),
  );
  if (existingClaim) throw appError('EVENT_ALREADY_CLAIMED', '该任务奖励已领取');

  const conditionInfo = describeGeneralQuestCondition(condition, data);
  let won: boolean | null = null;
  let battleReport: Wp9GeneralQuestActionResponse['battleReport'] = null;
  const rewards: Reward[] = [];
  let unlockedHeroTemplateId: string | null = null;
  let reputationGained = 0;

  if (input.action === 'challenge') {
    if (conditionInfo.conditionType !== 3) {
      throw appError('PREREQUISITE_NOT_MET', '该任务不需要战斗挑战，请满足条件后领取');
    }
    const progressRow = await repos.wp9.quests.findByPlayerQuest(playerId, quest.id);
    if ((progressRow?.progress ?? 0) >= conditionInfo.requiredProgress) {
      throw appError('CONFLICT', '该战斗条件已完成，可直接领取奖励');
    }
    if (player.stamina < 10) {
      throw appError('STAMINA_INSUFFICIENT', '体力不足，挑战需要 10 点体力');
    }
    await repos.players.update(playerId, { stamina: player.stamina - 10, updatedAt: now });
    const battleCtx = await buildBattleContext(repos, loadedTables, playerId);
    const enemyHero =
      loadedTables.heroes.find(
        (hero) => hero.id === `hero_gen_${conditionInfo.param0 ?? quest.id}`,
      ) ?? loadedTables.heroes[(quest.id * 11) % loadedTables.heroes.length]!;
    const enemyUnits = buildEnemyUnits(
      [
        {
          heroId: enemyHero.id,
          level: Math.max(1, Math.min(80, player.level + 2)),
          star: Math.max(1, Math.min(4, Math.ceil(player.level / 25))),
          slot: 4,
        },
      ],
      loadedTables,
    );
    const seed = nextSeed() >>> 0;
    battleReport = simulateBattle({
      mode: 'PVE',
      seed,
      units: [...battleCtx.units, ...enemyUnits],
    });
    won = battleReport.summary.winnerSide === 'PLAYER';
    if (won) {
      await repos.wp9.quests.update(playerId, quest.id, {
        progress: conditionInfo.requiredProgress,
        completedAt: now,
        updatedAt: now,
      });
    }
  } else {
    if (conditionInfo.conditionType === 1) {
      const orange = await totalSoulCount(repos, playerId, 'orange');
      if (orange < conditionInfo.requiredProgress) {
        throw appError(
          'PREREQUISITE_NOT_MET',
          `需要缴纳 ${conditionInfo.requiredProgress} 橙魂（当前 ${orange}）`,
        );
      }
      await consumeTotalSoul(repos, playerId, 'orange', conditionInfo.requiredProgress, now);
    } else if (conditionInfo.conditionType === 2) {
      const hasHero =
        conditionInfo.param0 !== null &&
        (await repos.heroes.findByPlayerAndTemplate(
          playerId,
          `hero_gen_${conditionInfo.param0}`,
        )) !== null;
      if (!hasHero) {
        throw appError('PREREQUISITE_NOT_MET', `需要拥有武将 #${conditionInfo.param0 ?? '?'}`);
      }
    } else {
      const progressRow = await repos.wp9.quests.findByPlayerQuest(playerId, quest.id);
      if ((progressRow?.progress ?? 0) < conditionInfo.requiredProgress) {
        throw appError('PREREQUISITE_NOT_MET', '尚未完成该任务战斗条件');
      }
    }
    await repos.wp9.claims.insert({
      id: randomUUID(),
      playerId,
      claimKind: 'general_quest',
      claimKey: String(quest.id),
      claimedAt: now,
      payloadJson: JSON.stringify({ questId: quest.id }),
    });
    const progressRow = await repos.wp9.quests.findByPlayerQuest(playerId, quest.id);
    if (progressRow) {
      if (progressRow.completedAt === null) {
        await repos.wp9.quests.update(playerId, quest.id, {
          progress: conditionInfo.requiredProgress,
          completedAt: now,
          updatedAt: now,
        });
      }
    } else {
      await repos.wp9.quests.insert({
        id: randomUUID(),
        playerId,
        questId: quest.id,
        progress: conditionInfo.requiredProgress,
        completedAt: now,
        updatedAt: now,
      });
    }
    const reward = data.tables.general_quest_rewards.find(
      (row) => row.idgeneral_quest === quest.id,
    );
    if (reward?.param0) {
      const templateId = `hero_gen_${Math.floor(reward.param0)}`;
      const heroDef = loadedTables.heroesById.get(templateId);
      if (!heroDef) throw appError('PREREQUISITE_NOT_MET', `橙将模板不存在：${templateId}`);
      const existingHero = await repos.heroes.findByPlayerAndTemplate(playerId, templateId);
      if (!existingHero) {
        await repos.heroes.createMany([
          {
            id: randomUUID(),
            playerId,
            templateId,
            level: 1,
            star: 1,
            exp: 0,
            isMainHero: false,
            equipmentJson: '{}',
            amuletId: null,
            createdAt: now,
            updatedAt: now,
          },
        ]);
      }
      unlockedHeroTemplateId = templateId;
    } else if (reward?.treasure_type && reward.param1) {
      const descriptor = describeWp9Treasure(reward.treasure_type, reward.param1);
      if (!descriptor) throw appError('PREREQUISITE_NOT_MET', '任务奖励类型尚未映射');
      if (descriptor.kind === 'SOUL') {
        const heroes = await repos.heroes.listByPlayer(playerId);
        const targetHero = heroes.find((row) => row.isMainHero) ?? heroes[0];
        if (!targetHero) throw appError('PREREQUISITE_NOT_MET', '没有可接收将魂的武将');
        await addSoulToHero(
          repos,
          playerId,
          targetHero.id,
          descriptor.color,
          descriptor.amount,
          now,
        );
        rewards.push({
          type: 'ITEM',
          itemId: `wp9_soul_${descriptor.color}`,
          amount: descriptor.amount,
        });
      } else {
        const rewardBody: Reward = { type: descriptor.kind, amount: descriptor.amount };
        await applyRewards(repos, loadedTables, playerId, [rewardBody], now);
        rewards.push(rewardBody);
      }
    }
    reputationGained = 50 + quest.id * 10;
    await addReputation(repos, playerId, reputationGained, now);
  }

  const state = await getGeneralQuestsState(repos, data, playerId);
  const questView = state.quests.find((row) => row.id === quest.id)!;
  return {
    quest: questView,
    won,
    battleReport,
    rewards,
    unlockedHeroTemplateId,
    reputationGained,
    state,
  };
}
