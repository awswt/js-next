/**
 * Phase 9 WP9 武将成长与门派系统权威服务。
 *
 * 所有函数都在调用方事务内运行；写操作先锁 players 行串行化同玩家并发。
 * 定时与概率一律使用显式 now / nextSeed，禁止读取系统时钟或客户端时钟。
 */
import { randomUUID } from 'node:crypto';
import {
  grantWp10ArtifactInstance,
  WP10_INSTANCE_GRANT_MAX_PER_CALL,
} from './wp10-instance-grants.js';
import {
  INITIAL_MAIN_HERO_DIVINE_SOUL,
  INITIAL_MAIN_HERO_PRACTICE,
  calcFactionExchangeCost,
  calcMeditationExp,
  calcPatrolCopper,
  calcSoulConversion,
  calcTalentBonuses,
  calcTalentStepBonus,
  calcTalentStepCost,
  calcTrainingSessionExp,
  applyHeroExpGain,
  clampStageEnemyLevel,
  canonicalizeHeroGid,
  getHeroExpRequirement,
  resolveHeroBattleStage,
  HERO_EXP_LEVEL_CAP,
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
  parseWp10InstanceCurrencyId,
  resolveTreasureReward,
  resolveFactionProgress,
  resolvePatrolTemplate,
  resolveReputationProgress,
  resolveSoulLevel,
  resolveTalentArmyId,
  simulateBattle,
  summarizeBonds,
  type Reward,
  type Wp7RewardGrant,
  type Wp9BondStateResponse,
  type Wp9FactionExchangeRequest,
  type Wp9FactionExchangeResponse,
  type Wp9FactionStateResponse,
  type Wp9GeneralQuestActionRequest,
  type Wp9GeneralQuestActionResponse,
  type Wp9GeneralQuestsResponse,
  type Wp9GeneralQuestUnappliedReward,
  type Wp9GeneralQuestView,
  type Wp9HeroSystemsTablesData,
  type Wp9HeroSoulActionRequest,
  type Wp9MeditationResponse,
  type Wp9MeditationStateResponse,
  type Wp9OrangeQuestChainKey,
  type Wp9OrangeQuestChainView,
  type Wp9QuestSupportActionResult,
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
import { AppError, appError } from '../lib/errors.js';
import { loadPlayerBattleContext } from './battle-context.js';
import { addPlayerReputation, ensurePlayerReputation } from './player-reputation.js';
import { applyRewards } from './rewards.js';
import { recordQuestEvent } from './quests.js';
import {
  getOrangeFairyChainStates,
  getOrangeIllusionCampaignBadgeProgress,
} from './orange-fairy.js';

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
  return ensurePlayerReputation(repos, playerId, now);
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
  return addPlayerReputation(repos, playerId, delta, now);
}

export async function totalSoulCount(
  repos: Repositories,
  playerId: string,
  color: Wp9SoulColor,
): Promise<number> {
  const [rows, walletAmount] = await Promise.all([
    repos.wp9.souls.listByPlayer(playerId),
    repos.wp7.currencies.get(playerId, `soul_${color}`),
  ]);
  return rows.reduce((sum, row) => sum + Math.max(0, row[color]), 0) + Math.max(0, walletAmount);
}

export async function consumeTotalSoul(
  repos: Repositories,
  playerId: string,
  color: Wp9SoulColor,
  amount: number,
  now: number,
): Promise<void> {
  let remaining = Math.max(0, Math.floor(amount));
  if (remaining <= 0) return;
  const currencyId = `soul_${color}`;
  const [rows, walletAmount] = await Promise.all([
    repos.wp9.souls.listByPlayer(playerId),
    repos.wp7.currencies.get(playerId, currencyId),
  ]);
  const totalAvailable =
    Math.max(0, walletAmount) + rows.reduce((sum, row) => sum + Math.max(0, row[color]), 0);
  if (totalAvailable < remaining) {
    throw appError('PREREQUISITE_NOT_MET', '将魂数量不足');
  }
  // 优先消耗通用货币账本（幻境宝箱/商店/活动产出），不足部分再消耗武将聚魂账本。
  const takeWallet = Math.min(Math.max(0, walletAmount), remaining);
  if (takeWallet > 0) {
    const spent = await repos.wp7.currencies.trySpend(playerId, currencyId, takeWallet, now);
    if (!spent) throw appError('PREREQUISITE_NOT_MET', '将魂数量不足');
    remaining -= takeWallet;
  }
  for (const row of rows) {
    if (remaining <= 0) break;
    const take = Math.min(Math.max(0, row[color]), remaining);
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
  // R3-C：真实战斗关卡配置可能缺失（史前 seed 仅 34 表）；缺失时回退「本武将作为挑战对象」。
  const stage =
    resolveHeroBattleStage(data, 'talent', String(next.id)) ?? {
      stageKey: `fallback:talent:${next.id}`,
      campaignId: next.idcampaign ?? next.id,
      enemies: [
        {
          heroId: heroRow.templateId,
          name:
            loadedTables.heroesById.get(heroRow.templateId)?.name ??
            `天赋守卫 #${next.id}`,
          slot: 4,
          // require_level 为已解码真值（60/65/70），不得再做解码除 2。
          level: Math.max(1, next.require_level ?? 60),
          star: Math.max(1, Math.min(6, Math.floor((next.require_star ?? 10) / 10))),
        },
      ],
      levelCapOffset: 0,
      maxStar: 6,
      victoryReputation: 0,
      victoryReputationPerRank: 20,
    };
  const enemyUnits = buildEnemyUnits(
    stage.enemies.map((enemy) => ({
      heroId: enemy.heroId,
      level: clampStageEnemyLevel(enemy.level, player.level, stage.levelCapOffset),
      star: enemy.star,
      slot: enemy.slot,
    })),
    loadedTables,
  );
  const seed = nextSeed() >>> 0;
  const battleReport = simulateBattle({
    mode: 'PVE',
    seed,
    units: [...battleCtx.units, ...enemyUnits],
    ...(battleCtx.spiritBeast ? { spiritBeasts: { PLAYER: battleCtx.spiritBeast } } : {}),
  });
  const won = battleReport.summary.winnerSide === 'PLAYER';
  let rankAfter = talentRow.rank;
  let reputationGained = 0;
  if (won) {
    rankAfter = next.rank;
    await repos.wp9.talents.update(playerId, heroId, { rank: rankAfter, updatedAt: now });
    reputationGained =
      stage.victoryReputation + stage.victoryReputationPerRank * next.rank;
    if (reputationGained > 0) await addReputation(repos, playerId, reputationGained, now);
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
    enemies: stage.enemies,
    stageKey: stage.stageKey,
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
  const orangeCount = soulCounts(soul).orange;
  const orangeExchanges = [...data.tables.orange_soul_exchanges]
    .sort((a, b) => a.id - b.id)
    .map((row) => ({
      id: row.id,
      orangeCost: Math.max(0, row.orange_cost),
      skillPoints: Math.max(0, row.skill_point),
      chance: Math.max(0, Math.min(100, row.chance ?? 100)),
      affordable: row.orange_cost > 0 && orangeCount >= row.orange_cost,
      description: `${Math.max(0, row.orange_cost)} 橙魂 → ${Math.max(0, row.skill_point)} 技能点`,
    }));
  return {
    heroId,
    colors: soulCounts(soul),
    orangeExchanges,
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
    await repos.p97Consume.recordGold(playerId, {
      amount: modeConfig.cost,
      productKind: 'soul_grow',
      productRefId: `hero:${heroId}:mode:${input.mode}`,
      idempotencyKey: `p97-consume:soul-grow:${randomUUID()}`,
      now,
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
  const heroRow = await repos.heroes.findById(heroId);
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
    activeBonuses: slots.flatMap((slot) => {
      if (slot.templateId === null) return [];
      const tier = Math.max(1, Math.min(6, Math.floor(Math.ceil(Math.max(1, slot.level) / 7))));
      const event = data.tables.training_events.find(
        (row) => row.type === 'exp' && row.level === tier,
      );
      if (!event) return [];
      return [
        {
          slot: slot.slot,
          templateId: slot.templateId,
          level: slot.level,
          eventId: event.id,
          eventName: event.name ?? `训练 Lv.${tier}`,
          bonus: Math.max(0, Math.round(event.bonus ?? 0)),
        },
      ];
    }),
    heroLevel: Math.max(1, heroRow?.level ?? 1),
    heroLevelCap: HERO_EXP_LEVEL_CAP,
    heroExp: Math.max(0, heroRow?.exp ?? 0),
    heroNextLevelExp:
      heroRow && heroRow.level < HERO_EXP_LEVEL_CAP
        ? getHeroExpRequirement(data, heroRow.level + 1)
        : null,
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
  let trainingTier = 1;
  let heroLevelsGained = 0;
  let heroLevelBefore = heroRow.level;
  let heroLevelAfter = heroRow.level;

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
      await repos.p97Consume.recordGold(playerId, {
        amount: goldCost,
        productKind: 'training_slot',
        productRefId: `slot:${input.slotIndex}`,
        idempotencyKey: `p97-consume:training-slot:${randomUUID()}`,
        now,
      });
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
    trainingTier = Math.max(1, Math.min(6, Math.floor(Math.ceil(Math.max(1, level) / 7))));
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
    // R3-C：练功房经验真实注入武将并沿 exp_requires 曲线升级（不再只累加 exp）。
    const levelled = applyHeroExpGain(
      data,
      heroRow.level,
      heroRow.exp,
      gained,
      HERO_EXP_LEVEL_CAP,
    );
    heroLevelsGained = levelled.levelsGained;
    heroLevelBefore = heroRow.level;
    heroLevelAfter = levelled.level;
    await repos.heroes.update(heroId, {
      level: levelled.level,
      exp: levelled.exp,
      updatedAt: now,
    });
  }

  const costRewards: Reward[] = [];
  if (costCopper > 0) costRewards.push({ type: 'COPPER', amount: costCopper });
  const rewardList: Reward[] =
    heroExpGained > 0 ? [{ type: 'HERO_EXP', amount: heroExpGained }] : [];
  const state = await buildTrainingState(repos, data, playerId, heroId);
  const event = data.tables.training_events.find(
    (row) => row.type === 'exp' && row.level === trainingTier,
  );
  return {
    state,
    heroExpGained,
    cost: costRewards,
    rewards: rewardList,
    eventName: event?.name ?? null,
    eventBonusPct: event ? Math.max(0, Math.round(event.bonus ?? 0)) : 0,
    heroLevelsGained,
    heroLevelBefore,
    heroLevelAfter,
    rewardsApplied: heroExpGained > 0 ? rewardList : [],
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
    // ref: quests.id=5015 condition_type=66 condition_param0=1 desc_detail=兑换1个【门派宝箱】
    await recordQuestEvent(repos, loadedTables, playerId, {
      conditionType: 66,
      questIds: [5015],
      delta: count,
      now,
    });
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

const PREMIUM_QUEST_ID_OFFSET = 100_000;

interface OrangeQuestChainDefinition {
  key: Wp9OrangeQuestChainKey;
  generalName: string;
  generalTemplateId: number;
  uiButtonId: number;
  uiButtonName: string;
  source: 'general_quests';
}

export const WP21_ORANGE_QUEST_CHAINS: readonly OrangeQuestChainDefinition[] = [
  {
    key: 'guanyu',
    generalName: '关圣帝君',
    generalTemplateId: 212,
    uiButtonId: 56,
    uiButtonName: 'mg_guanyu',
    source: 'general_quests',
  },
  {
    key: 'yangjian',
    generalName: '二郎真君',
    generalTemplateId: 247,
    uiButtonId: 66,
    uiButtonName: 'mg_yangjian',
    source: 'general_quests',
  },
  {
    key: 'doumuyuanjun',
    generalName: '斗姆元君',
    generalTemplateId: 1220,
    uiButtonId: 84,
    uiButtonName: 'mg_doumuyuanjun',
    source: 'general_quests',
  },
] as const;

type PremiumQuestRow = Wp9HeroSystemsTablesData['tables']['premium_quests'][number];


export interface PremiumGeneralAward {
  templateId: number;
  label: string;
  amount: number;
}

export interface PremiumRewardAnalysis {
  grants: Wp7RewardGrant[];
  artifacts: { templateId: number; level: number }[];
  generals: PremiumGeneralAward[];
  pending: Wp9GeneralQuestUnappliedReward[];
  text: string;
}

function soulColorForTreasure(treasureType: number | undefined): Wp9SoulColor | null {
  switch (treasureType) {
    case 38:
      return 'blue';
    case 39:
      return 'purple';
    case 40:
      return 'orange';
    case 41:
      return 'red';
    default:
      return null;
  }
}

export function analyzePremiumReward(row: PremiumQuestRow): PremiumRewardAnalysis {
  const pending: Wp9GeneralQuestUnappliedReward[] = [];
  const grants: Wp7RewardGrant[] = [];
  const artifacts: { templateId: number; level: number }[] = [];
  const generals: PremiumGeneralAward[] = [];
  const amount = Math.max(0, Math.floor(row.award_amount ?? 0));

  if (row.award_treasure === 255) {
    // 255 是原版 _Treasure.make 的空奖励哨兵（直接 return），不产生资产。
  } else if (row.award_treasure === 36) {
    if (
      row.award_param !== undefined &&
      Number.isInteger(row.award_param) &&
      row.award_param > 0 &&
      amount > 0
    ) {
      // 原版 type=36：param0 是法宝模板 id，param1 是件数，每件为 1 级实例。
      for (let count = 0; count < Math.min(amount, WP10_INSTANCE_GRANT_MAX_PER_CALL); count += 1) {
        artifacts.push({ templateId: row.award_param, level: 1 });
      }
    } else if (amount > 0) {
      pending.push({
        sourceTable: 'premium_quests',
        sourceQuestId: row.id,
        treasureType: row.award_treasure,
        param0: row.award_param ?? null,
        amount,
        reason: '法宝奖励缺少合法模板或件数',
        label: `法宝 #${row.award_param ?? '?'} ×${amount}`,
      });
    }
  } else if (row.award_treasure !== undefined && row.award_treasure !== 0 && amount > 0) {
    const resolved = resolveTreasureReward(row.award_treasure, amount, row.award_param);
    if (resolved.ok) {
      grants.push(resolved.grant);
    } else {
      pending.push({
        sourceTable: 'premium_quests',
        sourceQuestId: row.id,
        treasureType: row.award_treasure,
        param0: row.award_param ?? null,
        amount,
        reason: resolved.reason,
        label: `奖励类型 ${row.award_treasure} ×${amount}`,
      });
    }
  } else if (
    (row.award_treasure === undefined || row.award_treasure === 0) &&
    row.award_param !== undefined &&
    row.award_param > 0 &&
    amount > 0
  ) {
    // 原版 award_treasure 缺省/0 读作 treasure_type#0 = general（award_param 即武将模板 id）。
    // 发放时由调用方按 hero_gen_${award_param} 走 grantPremiumGeneralAward；此处不捏造碎片数。
    generals.push({ templateId: row.award_param, label: `武将 #${row.award_param}`, amount });
  }

  const labels: string[] = [];
  for (const grant of grants) labels.push(`${grant.label} ×${grant.amount}`);
  for (const artifact of artifacts) labels.push(`法宝 #${artifact.templateId} Lv.${artifact.level}`);
  for (const general of generals) labels.push(`武将 ${general.label} ×${general.amount}`);
  for (const item of pending) labels.push(item.label);
  // 255 为空奖励哨兵（_Treasure.make 直接 return），无奖励即为“只推进步数”。
  if (labels.length === 0) labels.push('无直接奖励');
  return { grants, artifacts, generals, pending, text: labels.join(' + ') };
}

function soulLabel(color: Wp9SoulColor): string {
  switch (color) {
    case 'blue':
      return '蓝魂';
    case 'purple':
      return '紫魂';
    case 'orange':
      return '橙魂';
    case 'red':
      return '红魂';
  }
}

function generalChainDefinition(generalTemplateId: number | undefined): OrangeQuestChainDefinition {
  const found = WP21_ORANGE_QUEST_CHAINS.find(
    (chain) => chain.generalTemplateId === generalTemplateId,
  );
  if (!found) {
    throw appError('INTERNAL_ERROR', `未登记的橙将任务链模板：${generalTemplateId ?? 'none'}`);
  }
  return found;
}

export async function getGeneralQuestsState(
  repos: Repositories,
  data: Wp9HeroSystemsTablesData,
  playerId: string,
  loadedTables?: LoadedTables,
): Promise<Wp9GeneralQuestsResponse> {
  const [player, heroRows, soulRows, walletCurrencies] = await Promise.all([
    repos.players.findById(playerId),
    repos.heroes.listByPlayer(playerId),
    repos.wp9.souls.listByPlayer(playerId),
    repos.wp7.currencies.listByPlayer(playerId),
  ]);
  if (!player) throw appError('NOT_FOUND', '玩家不存在');

  const ownedGeneralIds = [
    ...new Set(
      heroRows
        .map((row) => extractGeneralOriginalId(row.templateId))
        .filter((id): id is number => id !== null),
    ),
  ].sort((a, b) => a - b);
  const soulCounts: Wp9SoulCounts = {
    blue:
      soulRows.reduce((sum, row) => sum + Math.max(0, row.blue), 0) +
      Math.max(0, walletCurrencies.soul_blue ?? 0),
    purple:
      soulRows.reduce((sum, row) => sum + Math.max(0, row.purple), 0) +
      Math.max(0, walletCurrencies.soul_purple ?? 0),
    orange:
      soulRows.reduce((sum, row) => sum + Math.max(0, row.orange), 0) +
      Math.max(0, walletCurrencies.soul_orange ?? 0),
    red:
      soulRows.reduce((sum, row) => sum + Math.max(0, row.red), 0) +
      Math.max(0, walletCurrencies.soul_red ?? 0),
  };
  const orangeSoulCount = soulCounts.orange;
  const conditionById = new Map(
    data.tables.general_quest_conditions.map((row) => [row.id, row]),
  );
  const rewardByQuest = new Map(
    data.tables.general_quest_rewards.map((row) => [row.idgeneral_quest, row]),
  );
  const claimByGeneralQuest = new Map<number, boolean>();
  for (const quest of data.tables.general_quests) {
    claimByGeneralQuest.set(
      quest.id,
      (await repos.wp9.claims.find(playerId, 'general_quest', String(quest.id))) !== null,
    );
  }
  // ref: v2 文档 Q-03：链开放状态由 wp9_claims(general_quest) 推导（默认开放 guanyu，终步领取后解锁下一链）。
  const fairyChainStates = await getOrangeFairyChainStates(repos, playerId, loadedTables);
  const chainOpenByKey = new Map<string, boolean>(
    fairyChainStates.map((row) => [row.id as string, row.status !== 'locked']),
  );
  const balanceForCondition = (param0: number | null): number => {
    // ref: js-origin/source/Assembly-CSharp/GeneralQuestUI.cs:255-275（type1 资源映射：4 钱币 / 38-41 四色魂）
    if (param0 === 4) return Math.max(0, player.copper);
    const color = param0 !== null ? soulColorForTreasure(param0) : null;
    if (!color) return 0;
    return soulCounts[color];
  };
  const sortedGeneralQuests = data.tables.general_quests
    .filter((row) => row.active !== false)
    .sort((a, b) => a.id - b.id);
  const generalQuestViews: Wp9GeneralQuestView[] = [];
  for (const quest of sortedGeneralQuests) {
    const chain = generalChainDefinition(quest.idgeneral);
    const chainOpen = chainOpenByKey.get(chain.key) ?? true;
    // ref: GeneralQuestUI.cs:26-28 / :247-298：condition1/2/3 直接等于 general_quest_conditions.id，0/NULL 无条件。
    const conditionRows: Array<(typeof data.tables.general_quest_conditions)[number]> = [];
    for (const conditionId of [quest.condition1, quest.condition2, quest.condition3]) {
      if (typeof conditionId !== 'number' || conditionId <= 0) continue;
      const row = conditionById.get(conditionId);
      if (row) conditionRows.push(row);
    }
    const conditionInfos = conditionRows.map((row) => ({
      row,
      info: describeGeneralQuestCondition(row, data),
    }));
    const reward = rewardByQuest.get(quest.id);
    const claimed = claimByGeneralQuest.get(quest.id) ?? false;
    const prereqClaimed = quest.prereq ? (claimByGeneralQuest.get(quest.prereq) ?? false) : true;
    let currentProgress = 0;
    let requiredProgress = 1;
    let allMet = conditionInfos.length > 0;
    let requiresBattle = false;
    // 审计 P2-4：requiresBattle 任务的目标橙将幻境战役（general_quest_conditions type3 param0）。
    let targetCampaignId: number | null = null;
    for (const [index, entry] of conditionInfos.entries()) {
      const info = entry.info;
      let progress = 0;
      let required = Math.max(1, info.requiredProgress);
      let met = false;
      if (info.conditionType === 1) {
        const have = balanceForCondition(info.param0);
        progress = Math.min(required, have);
        met = have >= required;
      } else if (info.conditionType === 2) {
        progress =
          info.param0 !== null && ownedGeneralIds.includes(canonicalizeHeroGid(info.param0))
            ? required
            : 0;
        met = progress >= required;
      } else if (info.conditionType === 3) {
        requiresBattle = true;
        if (targetCampaignId === null && info.param0 !== null) targetCampaignId = info.param0;
        // ref: GeneralQuestUI.cs:221-238 check_camp：该战役全部 troop 的 (star_level & 2) !== 0 才算「全部挑战徽章」。
        const badge =
          info.param0 !== null
            ? await getOrangeIllusionCampaignBadgeProgress(repos, playerId, info.param0, loadedTables)
            : { cleared: 0, total: 0, allBadges: false };
        progress = badge.cleared;
        required = Math.max(1, badge.total);
        met = badge.allBadges;
      }
      allMet = allMet && met;
      if (index === 0) {
        currentProgress = Math.min(progress, required);
        requiredProgress = required;
      }
    }
    const rewardResolution =
      reward?.treasure_type !== undefined && (reward.param1 ?? 0) > 0
        ? resolveTreasureReward(reward.treasure_type, reward.param1 ?? 0, reward.param0)
        : null;
    const rewardText = reward?.param0
      ? reward.param0 === chain.generalTemplateId
        ? `解锁神将 ${chain.generalName}`
        : `解锁橙将 #${reward.param0}`
      : rewardResolution?.ok
        ? `${rewardResolution.grant.label} ×${rewardResolution.grant.amount}`
        : reward
          ? '任务奖励待映射'
          : '无奖励';
    const status: Wp9GeneralQuestView['status'] = claimed
      ? 'claimed'
      : !chainOpen || !prereqClaimed
        ? 'locked'
        : allMet
          ? 'completed'
          : currentProgress > 0
            ? 'in_progress'
            : 'available';
    generalQuestViews.push({
      id: quest.id,
      chainKey: chain.key,
      chainGeneralName: chain.generalName,
      chainGeneralId: quest.idgeneral ?? null,
      name: quest.name ?? `橙将任务 #${quest.id}`,
      description: quest.desc ?? '',
      prereqId: quest.prereq ?? null,
      final: Boolean(quest.final),
      isPremium: false,
      requiresBattle,
      campaignId: targetCampaignId,
      status,
      conditionText: conditionInfos.map((entry) => entry.info.text).join(' 且 ') || '无条件',
      progress: currentProgress,
      requiredProgress,
      rewardText,
      claimed,
      unappliedRewardText: null,
    });
  }

  const quests = [...generalQuestViews];

  const chains: Wp9OrangeQuestChainView[] = WP21_ORANGE_QUEST_CHAINS.map((chain) => {
    const chainQuests = quests.filter((quest) => quest.chainKey === chain.key);
    return {
      key: chain.key,
      generalName: chain.generalName,
      generalTemplateId: chain.generalTemplateId,
      targetOwned: ownedGeneralIds.includes(chain.generalTemplateId),
      open: chainOpenByKey.get(chain.key) ?? true,
      uiButtonId: chain.uiButtonId,
      uiButtonName: chain.uiButtonName,
      source: chain.source,
      questIds: chainQuests.map((quest) => quest.id),
      totalCount: chainQuests.length,
      claimableCount: chainQuests.filter((quest) => quest.status === 'completed').length,
      claimedCount: chainQuests.filter((quest) => quest.claimed).length,
      completedCount: chainQuests.filter(
        (quest) => quest.claimed || quest.status === 'completed',
      ).length,
      finalRewardText:
        chainQuests.find((quest) => quest.final)?.rewardText ?? `解锁橙将 · ${chain.generalName}`,
    };
  });

  return {
    chains,
    quests,
    orangeSoulCount,
    ownedGeneralIds,
  };
}

async function grantCurrencyReward(
  repos: Repositories,
  playerId: string,
  grant: Wp7RewardGrant,
  now: number,
): Promise<Reward> {
  if (grant.kind === 'CURRENCY' && grant.key === 'reputation') {
    await addReputation(repos, playerId, grant.amount, now);
  } else if (grant.kind === 'CURRENCY') {
    await repos.wp7.currencies.add(playerId, grant.key, grant.amount, now);
  }
  return {
    type: 'CURRENCY',
    amount: Math.max(1, Math.floor(grant.amount)),
    currencyId: grant.key,
    currencyLabel: grant.label,
  };
}

export async function applyQuestRewardGrant(
  repos: Repositories,
  loadedTables: LoadedTables,
  playerId: string,
  grant: Wp7RewardGrant,
  now: number,
): Promise<{ reward: Reward; reputation: number }> {
  switch (grant.kind) {
    case 'CURRENCY': {
      // Ch.03：实例类奖励（装备/护符/法宝/宝石/符石）走 applyRewards 落成 wp10 实体实例。
      const instanceKind = parseWp10InstanceCurrencyId(grant.key);
      if (instanceKind) {
        const reward: Reward = {
          type: 'CURRENCY',
          currencyId: grant.key,
          currencyLabel: grant.label,
          amount: Math.max(1, Math.floor(grant.amount)),
        };
        await applyRewards(repos, loadedTables, playerId, [reward], now);
        return { reward, reputation: 0 };
      }
      return {
        reward: await grantCurrencyReward(repos, playerId, grant, now),
        reputation: grant.key === 'reputation' ? grant.amount : 0,
      };
    }
    case 'COPPER':
    case 'GOLD':
    case 'SPIRIT':
    case 'STAMINA':
    case 'FRIENDSHIP':
    case 'PLAYER_EXP': {
      const reward: Reward = { type: grant.kind, amount: Math.max(1, Math.floor(grant.amount)) };
      await applyRewards(repos, loadedTables, playerId, [reward], now);
      return { reward, reputation: 0 };
    }
    case 'ITEM': {
      if (!loadedTables.itemsById.has(grant.key)) {
        throw appError('INTERNAL_ERROR', `任务奖励道具尚未收录：${grant.key}`);
      }
      const reward: Reward = {
        type: 'ITEM',
        itemId: grant.key,
        amount: Math.max(1, Math.floor(grant.amount)),
      };
      await applyRewards(repos, loadedTables, playerId, [reward], now);
      return { reward, reputation: 0 };
    }
    case 'PRACTICE':
    case 'DIVINE_SOUL': {
      const current = await repos.mainHero.getCurrencies(playerId);
      const practice =
        (current?.practice ?? INITIAL_MAIN_HERO_PRACTICE) +
        (grant.kind === 'PRACTICE' ? grant.amount : 0);
      const divineSoul =
        (current?.divineSoul ?? INITIAL_MAIN_HERO_DIVINE_SOUL) +
        (grant.kind === 'DIVINE_SOUL' ? grant.amount : 0);
      await repos.mainHero.upsertCurrencies(playerId, practice, divineSoul, now);
      return {
        reward: {
          type: 'CURRENCY',
          currencyId: grant.key,
          currencyLabel: grant.label,
          amount: Math.max(1, Math.floor(grant.amount)),
        },
        reputation: 0,
      };
    }
  }
}

export async function deductPremiumGrants(
  repos: Repositories,
  playerId: string,
  player: PlayerRow,
  grants: readonly Wp7RewardGrant[],
  now: number,
  productRefId = '',
): Promise<void> {
  let copper = player.copper;
  let gold = player.gold;
  let spirit = player.spirit;
  let stamina = player.stamina;
  let friendship = player.friendship;
  const currencyCosts = new Map<string, number>();
  const itemCosts = new Map<string, number>();
  for (const grant of grants) {
    switch (grant.kind) {
      case 'COPPER':
        copper -= grant.amount;
        break;
      case 'GOLD':
        gold -= grant.amount;
        break;
      case 'SPIRIT':
        spirit -= grant.amount;
        break;
      case 'STAMINA':
        stamina -= grant.amount;
        break;
      case 'FRIENDSHIP':
        friendship -= grant.amount;
        break;
      case 'CURRENCY':
        currencyCosts.set(grant.key, (currencyCosts.get(grant.key) ?? 0) + grant.amount);
        break;
      case 'ITEM':
        itemCosts.set(grant.key, (itemCosts.get(grant.key) ?? 0) + grant.amount);
        break;
      default:
        throw appError('INTERNAL_ERROR', `活动任务费用类型不支持：${grant.kind}`);
    }
  }
  if (copper < 0 || gold < 0 || spirit < 0 || stamina < 0 || friendship < 0) {
    throw appError('INSUFFICIENT_RESOURCES', '活动任务所需资源不足');
  }
  for (const [key, amount] of currencyCosts) {
    const ok = await repos.wp7.currencies.trySpend(playerId, key, amount, now);
    if (!ok) throw appError('INSUFFICIENT_RESOURCES', `活动钱包余额不足：${key}`);
  }
  for (const [itemId, amount] of itemCosts) {
    const row = await repos.inventory.findByPlayerItem(playerId, itemId);
    if (!row || row.quantity < amount) {
      throw appError('INSUFFICIENT_RESOURCES', `活动道具不足：${itemId}`);
    }
    await repos.p5.growth.updateInventoryQuantity(
      playerId,
      row.id,
      row.quantity - amount,
      now,
    );
  }
  await repos.players.update(playerId, {
    copper,
    gold,
    spirit,
    stamina,
    friendship,
    updatedAt: now,
  });
  if (gold < player.gold) {
    await repos.p97Consume.recordGold(playerId, {
      amount: player.gold - gold,
      productKind: 'premium_quest',
      productRefId,
      idempotencyKey: `p97-consume:premium-quest:${randomUUID()}`,
      now,
    });
  }
}

async function unlockGeneralTemplate(
  repos: Repositories,
  loadedTables: LoadedTables,
  playerId: string,
  generalTemplateId: number,
  now: number,
): Promise<string> {
  const templateId = `hero_gen_${canonicalizeHeroGid(generalTemplateId)}`;
  if (!loadedTables.heroesById.has(templateId)) {
    throw appError('INTERNAL_ERROR', `橙将模板不存在：${templateId}`);
  }
  const existing = await repos.heroes.findByPlayerAndTemplate(playerId, templateId);
  if (!existing) {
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
  return templateId;
}

/**
 * 至尊任务「general」类奖励（原版 `_Treasure.make(0=general, general_template id, amount)`）：
 * 首份解锁武将本体，重复份数按现有武将重复约定折算为碎片（同 grantHeroOrFragment）。
 */
export async function grantPremiumGeneralAward(
  repos: Repositories,
  loadedTables: LoadedTables,
  playerId: string,
  award: PremiumGeneralAward,
  now: number,
): Promise<{ reward: Reward; unlockedHeroTemplateId: string | null }> {
  const awardGid = canonicalizeHeroGid(award.templateId);
  const templateId = `hero_gen_${awardGid}`;
  const heroDef = loadedTables.heroesById.get(templateId);
  // ref: data/tables/seed/game-config.json growth.duplicateFragments（与 phase5.ts:202 全仓统一折算口径）
  const fragmentsPerCopy =
    loadedTables.gameConfig.growth.duplicateFragments.find(
      (entry) => entry.quality === heroDef?.quality,
    )?.amount ?? 20;
  const copies = Math.max(1, Math.floor(award.amount));
  const existing = await repos.heroes.findByPlayerAndTemplate(playerId, templateId);
  if (existing) {
    const fragmentAmount = fragmentsPerCopy * copies;
    await repos.p5.fragments.add(playerId, templateId, fragmentAmount, now);
    return {
      reward: {
        type: 'CURRENCY',
        currencyId: `hero_fragment:${templateId}`,
        currencyLabel: `${award.label}碎片`,
        amount: fragmentAmount,
      },
      unlockedHeroTemplateId: null,
    };
  }
  const unlocked = await unlockGeneralTemplate(
    repos,
    loadedTables,
    playerId,
    awardGid,
    now,
  );
  if (copies > 1) {
    await repos.p5.fragments.add(playerId, unlocked, fragmentsPerCopy * (copies - 1), now);
  }
  return {
    reward: {
      type: 'CURRENCY',
      currencyId: `hero:${templateId}`,
      currencyLabel: award.label,
      amount: 1,
    },
    unlockedHeroTemplateId: unlocked,
  };
}

/** 免费紫将领取（purple_gen_frees）：需先拥有 origin 武将，解锁对应模板并写 claims。 */
export async function claimPurpleFreeGen(
  repos: Repositories,
  loadedTables: LoadedTables,
  data: Wp9HeroSystemsTablesData,
  playerId: string,
  generalTemplateId: number,
  now: number,
): Promise<Omit<Wp9QuestSupportActionResult, 'playerState'>> {
  await lockPlayer(repos, playerId);
  const canonicalTemplateId = canonicalizeHeroGid(generalTemplateId);
  const row = data.tables.purple_gen_frees.find(
    (candidate) => canonicalizeHeroGid(candidate.idgeneral_template) === canonicalTemplateId,
  );
  if (!row) throw appError('NOT_FOUND', '免费紫将配置不存在');
  const templateGid = canonicalizeHeroGid(row.idgeneral_template);
  const originGid = canonicalizeHeroGid(row.origin);
  const claimKind = 'purple_gen_free';
  const existing = await repos.wp9.claims.find(
    playerId,
    claimKind,
    String(templateGid),
  );
  if (existing) throw appError('EVENT_ALREADY_CLAIMED', '该免费紫将已领取');
  const originTemplateId = `hero_gen_${originGid}`;
  const originName = loadedTables.heroesById.get(originTemplateId)?.name ?? `武将 #${originGid}`;
  const originOwned = await repos.heroes.findByPlayerAndTemplate(playerId, originTemplateId);
  if (!originOwned) {
    throw appError('PREREQUISITE_NOT_MET', `需先拥有武将「${originName}」才能领取对应免费紫将`);
  }
  const unlockedHeroTemplateId = await unlockGeneralTemplate(
    repos,
    loadedTables,
    playerId,
    templateGid,
    now,
  );
  const generalName =
    loadedTables.heroesById.get(unlockedHeroTemplateId)?.name ?? `武将 #${templateGid}`;
  await repos.wp9.claims.insert({
    id: randomUUID(),
    playerId,
    claimKind,
    claimKey: String(templateGid),
    claimedAt: now,
    payloadJson: JSON.stringify({
      origin: originGid,
      generalTemplateId: templateGid,
      unlockedHeroTemplateId,
    }),
  });
  const state = await getGeneralQuestsState(repos, data, playerId, loadedTables);
  return {
    kind: 'purple_free_gen',
    targetId: templateGid,
    rewards: [],
    unappliedRewards: [],
    reputationGained: 0,
    unlockedHeroTemplateId,
    message: `已领取免费紫将「${generalName}」（需拥有「${originName}」）`,
    state,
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
  void nextSeed;
  const player = await lockPlayer(repos, playerId);
  if (input.questId > PREMIUM_QUEST_ID_OFFSET) {
    throw new AppError(
      'PREREQUISITE_NOT_MET',
      '旧高级招募任务入口已下线，请改用统一接口 /api/v1/premium-quests 的 state/advance/gold/claim',
      409,
    );
  }
  const quest = data.tables.general_quests.find((row) => row.id === input.questId);
  if (!quest || quest.active === false) throw appError('NOT_FOUND', '橙将任务不存在');
  const chain = generalChainDefinition(quest.idgeneral);
  if (input.action === 'challenge') {
    // ref: v2 文档 Q-02 第 4 条：任务面板内打一场假关卡拉满进度的 challenge 分支已下线，战斗走真实橙将幻境。
    throw new AppError(
      'PREREQUISITE_NOT_MET',
      `橙将幻境请前往幻境入口挑战（/api/v1/orange-fairy/node/challenge），任务面板仅保留领取`,
      409,
    );
  }
  // ref: GeneralQuestUI.cs:247-298 check_quest_condition 读取 condition1/2/3 三槽，0/NULL 视为无条件；多条件全满足。
  const conditions: Array<(typeof data.tables.general_quest_conditions)[number]> = [];
  for (const conditionId of [quest.condition1, quest.condition2, quest.condition3]) {
    if (typeof conditionId !== 'number' || conditionId <= 0) continue;
    const row = data.tables.general_quest_conditions.find((item) => item.id === conditionId);
    if (row) conditions.push(row);
  }
  if (conditions.length === 0) throw appError('PREREQUISITE_NOT_MET', '任务条件配置缺失');

  // ref: v2 文档 Q-03：链未开放时直接调 API 领取必须拒绝（状态由 wp9_claims general_quest 终步推导）。
  const fairyChainStates = await getOrangeFairyChainStates(repos, playerId, loadedTables);
  const chainState = fairyChainStates.find((row) => (row.id as string) === chain.key);
  if (chainState && chainState.status === 'locked') {
    throw appError('PREREQUISITE_NOT_MET', `神将任务链「${chain.generalName}」尚未开放`);
  }

  const prereqClaimed = quest.prereq
    ? (await repos.wp9.claims.find(playerId, 'general_quest', String(quest.prereq))) !== null
    : true;
  if (!prereqClaimed) {
    throw appError('PREREQUISITE_NOT_MET', `请先完成前置任务 #${quest.prereq}`);
  }
  const existingClaim = await repos.wp9.claims.find(playerId, 'general_quest', String(quest.id));
  if (existingClaim) throw appError('EVENT_ALREADY_CLAIMED', '该任务奖励已领取');

  // 先整体校验条件，任一不满足直接拒绝且不扣费、不写 claim。
  for (const condition of conditions) {
    const info = describeGeneralQuestCondition(condition, data);
    if (info.conditionType === 1) {
      const param0 = info.param0;
      if (param0 === 4) {
        if (Math.max(0, player.copper) < info.requiredProgress) {
          throw appError(
            'PREREQUISITE_NOT_MET',
            `需要缴纳 ${info.requiredProgress} 钱币（当前 ${Math.max(0, player.copper)}）`,
          );
        }
      } else {
        const color = param0 !== null ? soulColorForTreasure(param0) : null;
        if (!color) {
          throw appError('PREREQUISITE_NOT_MET', `不支持的缴纳资源类型 #${param0 ?? '?'}`);
        }
        const have = await totalSoulCount(repos, playerId, color);
        if (have < info.requiredProgress) {
          throw appError(
            'PREREQUISITE_NOT_MET',
            `需要缴纳 ${info.requiredProgress} ${soulLabel(color)}（当前 ${have}）`,
          );
        }
      }
    } else if (info.conditionType === 2) {
      // ref: GeneralQuestUI.cs:277-289 拥有武将：按 param0 模板 ID 精确匹配 hero_gen_*，不按 quality 过滤。
      const hasHero =
        info.param0 !== null &&
        (await repos.heroes.findByPlayerAndTemplate(
          playerId,
          `hero_gen_${canonicalizeHeroGid(info.param0)}`,
        )) !== null;
      if (!hasHero) {
        throw appError('PREREQUISITE_NOT_MET', `需要拥有武将 #${info.param0 ?? '?'}`);
      }
    } else if (info.conditionType === 3) {
      // ref: GeneralQuestUI.cs:221-238 check_camp：全部节点 star_level 含 bit1(2) 才能领任务奖励。
      const badge =
        info.param0 !== null
          ? await getOrangeIllusionCampaignBadgeProgress(repos, playerId, info.param0, loadedTables)
          : { cleared: 0, total: 0, allBadges: false };
      if (!badge.allBadges) {
        throw appError(
          'PREREQUISITE_NOT_MET',
          `需先获得幻境 #${info.param0 ?? '?'} 全部挑战徽章（${badge.cleared}/${badge.total}）`,
        );
      }
    } else {
      throw appError('PREREQUISITE_NOT_MET', `不支持的条件类型 #${info.conditionType}`);
    }
  }

  // 缴纳型条件（type1）原子扣费：钱币扣玩家余额，四色魂走 consumeTotalSoul。
  let copperBalance = Math.max(0, player.copper);
  for (const condition of conditions) {
    const info = describeGeneralQuestCondition(condition, data);
    if (info.conditionType !== 1) continue;
    if (info.param0 === 4) {
      copperBalance -= info.requiredProgress;
    } else {
      const color = info.param0 !== null ? soulColorForTreasure(info.param0) : null;
      if (!color) {
        throw appError('PREREQUISITE_NOT_MET', `不支持的缴纳资源类型 #${info.param0 ?? '?'}`);
      }
      await consumeTotalSoul(repos, playerId, color, info.requiredProgress, now);
    }
  }
  if (copperBalance !== Math.max(0, player.copper)) {
    await repos.players.update(playerId, { copper: Math.max(0, copperBalance), updatedAt: now });
  }

  // 幂等领取记录 + 任务进度完成（与扣费、发奖同一事务）。
  await repos.wp9.claims.insert({
    id: randomUUID(),
    playerId,
    claimKind: 'general_quest',
    claimKey: String(quest.id),
    claimedAt: now,
    payloadJson: JSON.stringify({ questId: quest.id, chain: chain.key }),
  });
  const primaryInfo = describeGeneralQuestCondition(conditions[0], data);
  const progressRow = await repos.wp9.quests.findByPlayerQuest(playerId, quest.id);
  if (progressRow) {
    if (progressRow.completedAt === null) {
      await repos.wp9.quests.update(playerId, quest.id, {
        progress: Math.max(progressRow.progress, primaryInfo.requiredProgress),
        completedAt: now,
        updatedAt: now,
      });
    }
  } else {
    await repos.wp9.quests.insert({
      id: randomUUID(),
      playerId,
      questId: quest.id,
      progress: primaryInfo.requiredProgress,
      completedAt: now,
      updatedAt: now,
    });
  }

  const rewards: Reward[] = [];
  const unappliedRewards: Wp9GeneralQuestUnappliedReward[] = [];
  let unlockedHeroTemplateId: string | null = null;
  let reputationGained = 0;
  const reward = data.tables.general_quest_rewards.find((row) => row.idgeneral_quest === quest.id);
  if ((reward?.treasure_type === undefined || reward.treasure_type === 0) && reward?.param0) {
    unlockedHeroTemplateId = await unlockGeneralTemplate(
      repos,
      loadedTables,
      playerId,
      Math.floor(reward.param0),
      now,
    );
  } else if (reward?.treasure_type !== undefined && (reward.param1 ?? 0) > 0) {
    const resolved = resolveTreasureReward(reward.treasure_type, reward.param1 ?? 0, reward.param0);
    if (!resolved.ok) throw appError('PREREQUISITE_NOT_MET', resolved.reason);
    const applied = await applyQuestRewardGrant(repos, loadedTables, playerId, resolved.grant, now);
    rewards.push(applied.reward);
    reputationGained += applied.reputation;
  }

  // ref: v2 文档 Q-03：领取 final 终步（任务 5/10/15）时按链配置返回 endgen（下一位神将模板 ID，无后续为 0）。
  let endgen = 0;
  if (quest.final) {
    const statesAfter = await getOrangeFairyChainStates(repos, playerId, loadedTables);
    const currentAfter = statesAfter.find((row) => row.id === chain.key);
    const nextChain = statesAfter.find((row) => row.id === currentAfter?.nextChainId);
    endgen = nextChain?.generalTemplateId ?? 0;
  }

  const state = await getGeneralQuestsState(repos, data, playerId, loadedTables);
  const questView = state.quests.find((row) => row.id === quest.id)!;
  return {
    quest: questView,
    won: null,
    battleReport: null,
    rewards,
    unappliedRewards,
    unlockedHeroTemplateId,
    reputationGained,
    enemies: [],
    stageKey: null,
    endgen,
    state,
  };
}
