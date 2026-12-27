/**
 * Phase 9.5 WP13 纯规则。
 *
 * 所有函数均为纯函数：同输入 + 同 seed 必得同结果，不访问数据库、时间或随机源。
 * 配置行来自 data/tables/seed/wp13-guild-nation.json，服务端与客户端共享同一套
 * 等级、权限、计分与奖励投影规则。
 */
import type { Reward } from '../schemas/tables.schema.js';
import type {
  Wp13LadderTier,
  Wp13TableRow,
} from '../schemas/wp13-guild-nation.schema.js';
import type {
  Wp13GuildRole,
  Wp13JoinPolicy,
} from '../schemas/wp13-guild-nation.schema.js';

export const WP13_BRAWL_ROUNDS = 25;
export const WP13_GUILD_DONATION_DAILY_LIMIT = 3;
export const WP13_GUILD_CREATE_COST = 0;
export const WP13_NATION_MAX_GARRISON = 1_000_000;
export const WP13_ASSAULT_MAX_LEVEL = 10;
export const WP13_POINTRACE_MAX_LEVEL = 14;
export const WP13_LADDER_BASE_SCORE = 1000;
export const WP13_ASSAULT_DAILY_BATTLES = 20;
export const WP13_ASSAULT_STAMINA_START = 2_400;
export const WP13_ASSAULT_STAMINA_MAX = 3_600;
export const WP13_ASSAULT_STAMINA_REGEN_PER_HOUR = 100;
export const WP13_ASSAULT_STAMINA_PACK = 200;
export const WP13_ASSAULT_STAMINA_GOLD_COST = 50;
export const WP13_ASSAULT_DOUBLE_GOLD_COST = 100;
export const WP13_ASSAULT_REVIVE_GOLD_COST = 10;
export const WP13_ASSAULT_STRONGHOLDS_PER_LAYER = 10;
export const WP13_ASSAULT_REFRESH_INTERVAL_MS = 10 * 60 * 1000;
export const WP13_POINTRACE_DAILY_FIGHTS = 10;

type Row = Wp13TableRow;

/* ------------------------------ 行读取 ----------------------------------- */

export function wp13Num(row: Row | null | undefined, key: string, fallback = 0): number {
  const value = row?.[key];
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string' && value.trim() !== '') {
    const parsed = Number(value);
    if (Number.isFinite(parsed)) return parsed;
  }
  return fallback;
}

export function wp13Str(row: Row | null | undefined, key: string, fallback = ''): string {
  const value = row?.[key];
  return typeof value === 'string' ? value : typeof value === 'number' ? String(value) : fallback;
}

function clampInt(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, Math.floor(Number.isFinite(value) ? value : min)));
}

function normalizeReward(rewards: Reward[]): Reward[] {
  const merged = new Map<string, Reward>();
  for (const reward of rewards) {
    if (reward.amount <= 0) continue;
    const key = reward.type === 'ITEM' ? `ITEM:${reward.itemId ?? ''}` : reward.type;
    const existing = merged.get(key);
    if (existing) existing.amount += reward.amount;
    else merged.set(key, { ...reward });
  }
  return [...merged.values()];
}

function reward(type: Reward['type'], amount: number, itemId?: string): Reward | null {
  const value = Math.floor(amount);
  if (value <= 0) return null;
  return itemId ? { type, itemId, amount: value } : { type, amount: value };
}

function compactRewards(values: Array<Reward | null>): Reward[] {
  return normalizeReward(values.filter((entry): entry is Reward => entry !== null));
}

/** 旧 `treasure_type` 只能映射到当前 Reward 联合类型，不伪造物品 ID。 */
export function wp13RewardsFromTreasure(treasureType: number, amount: number): Reward[] {
  const value = Math.floor(amount);
  switch (treasureType) {
    case 4: // money / 铜钱
      return compactRewards([reward('COPPER', value)]);
    case 6: // practice / 战魂 -> 当前项目映射灵气
      return compactRewards([reward('SPIRIT', Math.max(1, Math.floor(value * 0.5)))]);
    case 7: // gold / 金币
    case 61: // diamond -> 当前项目金币
      return compactRewards([reward('GOLD', value)]);
    case 11: // stamina
      return compactRewards([reward('STAMINA', value)]);
    case 66: // friend_point
      return compactRewards([reward('FRIENDSHIP', value)]);
    case 50:
    case 51:
    case 52: // 龙珠类灵兽珍宝 -> 灵气
      return compactRewards([reward('SPIRIT', Math.max(1, value * 10))]);
    case 198: // ladder_gift
      return compactRewards([reward('SPIRIT', Math.max(1, Math.floor(value / 10)))]);
    case 122: // ladder daily bonus
      return compactRewards([reward('SPIRIT', Math.max(1, Math.floor(value / 2)))]);
    default:
      return [];
  }
}

export function wp13RewardsFromTreasureList(
  rows: readonly Row[],
  amountKey = 'param1',
): Reward[] {
  const out: Reward[] = [];
  for (const row of rows) {
    const treasureType = wp13Num(row, 'treasure_type', wp13Num(row, 'idtreasure_type', 0));
    out.push(...wp13RewardsFromTreasure(treasureType, wp13Num(row, amountKey, 0)));
  }
  return normalizeReward(out);
}

/* ---------------------------- 确定性战斗 --------------------------------- */

export interface Wp13BattleInput {
  attackPower: number;
  defensePower: number;
  seed: number;
  bonusPct?: number;
}

export interface Wp13BattleOutcome {
  won: boolean;
  attackScore: number;
  defenseScore: number;
  normalizedSeed: number;
}

/**
 * 零依赖确定性战斗判定。seed 低 16 位影响攻方 ±8%，高 16 位影响守方 ±8%。
 * 同 seed 与战力必得完全相同结果。
 */
export function wp13DeterministicBattle(input: Wp13BattleInput): Wp13BattleOutcome {
  const attack = Math.max(1, Math.floor(Number.isFinite(input.attackPower) ? input.attackPower : 1));
  const defense = Math.max(1, Math.floor(Number.isFinite(input.defensePower) ? input.defensePower : 1));
  const seed = (Math.floor(input.seed) >>> 0) || 1;
  const attackRoll = seed & 0xffff;
  const defenseRoll = (seed >>> 16) & 0xffff;
  const attackMultiplier = 0.92 + (attackRoll / 0xffff) * 0.16;
  const defenseMultiplier = 0.92 + (defenseRoll / 0xffff) * 0.16;
  const bonus = 1 + clampInt(input.bonusPct ?? 0, 0, 500) / 100;
  const attackScore = Math.max(1, Math.floor(attack * attackMultiplier * bonus));
  const defenseScore = Math.max(1, Math.floor(defense * defenseMultiplier));
  return { won: attackScore >= defenseScore, attackScore, defenseScore, normalizedSeed: seed };
}

/* ------------------------------ 同盟 ------------------------------------- */

export interface WGuildLevelState {
  level: number;
  exp: number;
  expToNext: number;
  progress: number;
}

export function guildLevelForExp(totalExp: number, rows: readonly Row[]): WGuildLevelState {
  const safeExp = Math.max(0, Math.floor(Number.isFinite(totalExp) ? totalExp : 0));
  const thresholds = rows
    .map((row) => {
      const rawLevel = Math.floor(wp13Num(row, 'level', 0));
      const rawExp = Math.floor(wp13Num(row, 'exp', 0));
      return rawLevel > 0 && rawExp > 0 ? { level: rawLevel, exp: rawExp } : null;
    })
    .filter((entry): entry is { level: number; exp: number } => entry !== null)
    .sort((a, b) => a.exp - b.exp || a.level - b.level);
  let level = 1;
  let previousThreshold = 0;
  let nextThreshold = thresholds[0]?.exp ?? 840;
  for (let index = 0; index < thresholds.length; index += 1) {
    const entry = thresholds[index]!;
    if (safeExp < entry.exp) {
      nextThreshold = entry.exp;
      level = Math.max(level, entry.level);
      break;
    }
    previousThreshold = entry.exp;
    level = Math.max(level, entry.level + 1);
    nextThreshold = thresholds[index + 1]?.exp ?? Math.max(entry.exp * 2, entry.exp + 1);
  }
  const span = Math.max(1, nextThreshold - previousThreshold);
  const progress = Math.max(0, Math.min(1, (safeExp - previousThreshold) / span));
  return { level, exp: safeExp, expToNext: nextThreshold, progress };
}

export function guildExpForDonation(resource: 'COPPER' | 'GOLD' | 'SPIRIT', amount: number): number {
  const safe = Math.max(0, Math.floor(amount));
  if (resource === 'GOLD') return Math.max(1, Math.floor(safe * 2));
  if (resource === 'SPIRIT') return Math.max(1, Math.floor(safe / 2));
  return Math.max(1, Math.floor(safe / 20));
}

export function guildContributionForDonation(
  resource: 'COPPER' | 'GOLD' | 'SPIRIT',
  amount: number,
): number {
  const safe = Math.max(0, Math.floor(amount));
  if (resource === 'GOLD') return Math.max(1, safe * 10);
  if (resource === 'SPIRIT') return Math.max(1, safe * 4);
  return Math.max(1, Math.floor(safe / 2));
}

export function guildMemberCapacity(level: number): number {
  return Math.min(60, 20 + Math.max(1, Math.floor(level)) * 2);
}

export type Wp13GuildAction =
  | 'VIEW'
  | 'DONATE'
  | 'TECH_UPGRADE'
  | 'APPROVE'
  | 'KICK'
  | 'SET_ROLE'
  | 'TRANSFER_LEADER'
  | 'EDIT_GUILD'
  | 'DECLARE_WAR';

export function guildMemberCan(role: Wp13GuildRole, action: Wp13GuildAction): boolean {
  if (role === 'LEADER') return true;
  if (role === 'OFFICER') {
    return action !== 'TRANSFER_LEADER' && action !== 'EDIT_GUILD';
  }
  if (role === 'ELITE') {
    return action === 'VIEW' || action === 'DONATE' || action === 'TECH_UPGRADE';
  }
  return action === 'VIEW' || action === 'DONATE';
}

export function guildRoleRank(role: Wp13GuildRole): number {
  switch (role) {
    case 'LEADER':
      return 4;
    case 'OFFICER':
      return 3;
    case 'ELITE':
      return 2;
    default:
      return 1;
  }
}

export function guildCanManageMember(actor: Wp13GuildRole, target: Wp13GuildRole): boolean {
  return actor === 'LEADER' ? target !== 'LEADER' : actor === 'OFFICER' && guildRoleRank(target) <= 1;
}

export function guildJoinPolicyOrDefault(value: unknown): Wp13JoinPolicy {
  return value === 'APPROVAL' ? 'APPROVAL' : 'OPEN';
}

export interface GuildTechUpgradeQuote {
  currentLevel: number;
  nextLevel: number;
  requirement: number | null;
  affordable: boolean;
  maxLevel: number;
}

export function guildTechUpgradeQuote(
  currentLevel: number,
  treasury: number,
  rows: readonly Row[],
): GuildTechUpgradeQuote {
  const maxLevel = rows.reduce((max, row) => Math.max(max, wp13Num(row, 'tech_level', 0)), 0);
  const nextLevel = Math.max(1, Math.floor(currentLevel) + 1);
  const row = rows.find((entry) => wp13Num(entry, 'tech_level', 0) === nextLevel);
  const requirement = row ? Math.max(1, Math.floor(wp13Num(row, 'requirement', 0))) : null;
  return {
    currentLevel: Math.max(0, Math.floor(currentLevel)),
    nextLevel,
    requirement,
    affordable: requirement !== null && treasury >= requirement,
    maxLevel,
  };
}

/* ------------------------------ 国战 ------------------------------------- */

export function buildNationAdjacency(rows: readonly Row[]): Map<number, number[]> {
  const map = new Map<number, Set<number>>();
  for (const row of rows) {
    const left = Math.floor(wp13Num(row, 'idcity_left', 0));
    const right = Math.floor(wp13Num(row, 'idcity_right', 0));
    if (left <= 0 || right <= 0 || left === right) continue;
    if (!map.has(left)) map.set(left, new Set());
    if (!map.has(right)) map.set(right, new Set());
    map.get(left)!.add(right);
    map.get(right)!.add(left);
  }
  return new Map(
    [...map.entries()]
      .sort((a, b) => a[0] - b[0])
      .map(([id, neighbors]) => [id, [...neighbors].sort((a, b) => a - b)]),
  );
}

export function nationMarchTime(
  fromCityId: number,
  toCityId: number,
  rows: readonly Row[],
): number | null {
  const a = Math.min(fromCityId, toCityId);
  const b = Math.max(fromCityId, toCityId);
  const found = rows.find((row) => {
    const left = wp13Num(row, 'idcity_left', 0);
    const right = wp13Num(row, 'idcity_right', 0);
    return (left === a && right === b) || (left === b && right === a);
  });
  if (!found) return null;
  return Math.max(1, Math.floor(wp13Num(found, 'move_time', 120)));
}

/** 原版 47 城防御数值极大，服务端模拟按 /100 归一，保证 1 级玩家可参与国战。 */
export function nationEffectiveDefense(baseDefence: number, garrison = 0): number {
  const base = Math.max(100, Math.floor(Math.max(0, baseDefence) / 100));
  return base + Math.max(0, Math.floor(garrison / 100));
}

export interface NationBattleInput {
  attackPower: number;
  baseDefence: number;
  garrison?: number;
  seed: number;
  bonusPct?: number;
}

export function resolveNationBattle(input: NationBattleInput): {
  won: boolean;
  attackPower: number;
  defensePower: number;
  normalizedSeed: number;
} {
  const defensePower = nationEffectiveDefense(input.baseDefence, input.garrison ?? 0);
  const outcome = wp13DeterministicBattle({
    attackPower: input.attackPower,
    defensePower,
    seed: input.seed,
    bonusPct: input.bonusPct ?? 0,
  });
  return {
    won: outcome.won,
    attackPower: outcome.attackScore,
    defensePower: outcome.defenseScore,
    normalizedSeed: outcome.normalizedSeed,
  };
}

export function nationBattleContribution(won: boolean, level: number): number {
  return (won ? 120 : 30) + Math.max(1, Math.floor(level)) * 10;
}

export function nationBattleRewards(won: boolean, level: number): Reward[] {
  const lv = Math.max(1, Math.floor(level));
  return compactRewards([
    reward('COPPER', (won ? 1800 : 450) + lv * 120),
    reward('SPIRIT', won ? 15 + lv : 3),
  ]);
}

export const NATION_RESOURCE_CAP = 100_000;
export const NATION_EVENT_START_SECOND = 72_900;
export const NATION_EVENT_END_SECOND = 80_100;

/** 国战事件按 UTC 星期（1=周一）匹配 nation_events.day，并在原版 20:15–22:15 窗口开放。 */
export function isNationEventOpen(
  eventDay: number,
  utcDayOfWeek: number,
  utcSecondsOfDay: number,
): boolean {
  return (
    Math.floor(eventDay) === Math.floor(utcDayOfWeek) &&
    utcSecondsOfDay >= NATION_EVENT_START_SECOND &&
    utcSecondsOfDay <= NATION_EVENT_END_SECOND
  );
}

/** 已占城池按模板 resource 每分钟产出战略资源，离线累计并由服务端惰性结算至上限。 */
export function nationResourceIncome(
  current: number,
  perMinute: number,
  elapsedMs: number,
): { resource: number; gained: number } {
  const safeCurrent = Math.max(0, Math.min(NATION_RESOURCE_CAP, Math.floor(current)));
  const minutes = Math.max(0, Math.floor(Math.max(0, elapsedMs) / 60_000));
  const gained = Math.min(
    NATION_RESOURCE_CAP - safeCurrent,
    minutes * Math.max(0, Math.floor(perMinute)),
  );
  return { resource: safeCurrent + gained, gained };
}

export interface NationCardBattleModifiers {
  damageBonus: number;
  guardLevelDelta: number;
  guardStarDelta: number;
  guardCountDelta: number;
}

const NATION_BATTLE_CARDS = new Set([1, 2, 3, 4, 5]);

/** 国战计略 1–5 为攻城前生效的战斗卡，效果文本见 nation_card_templates。 */
export function nationCardBattleModifiers(cardIds: readonly number[]): NationCardBattleModifiers {
  const result: NationCardBattleModifiers = {
    damageBonus: 0,
    guardLevelDelta: 0,
    guardStarDelta: 0,
    guardCountDelta: 0,
  };
  for (const raw of cardIds) {
    const id = Math.floor(raw);
    if (!NATION_BATTLE_CARDS.has(id)) continue;
    if (id === 1) result.damageBonus += 0.2;
    if (id === 2) result.damageBonus += 0.25;
    if (id === 3) {
      result.damageBonus += 0.15;
      result.guardCountDelta -= 1;
    }
    if (id === 4) result.guardStarDelta -= 1;
    if (id === 5) result.guardLevelDelta -= 6;
  }
  return result;
}

export function isNationBattleCard(cardId: number): boolean {
  return NATION_BATTLE_CARDS.has(Math.floor(cardId));
}

export function nationCityFallbackBonus(level: number): {
  reputationPerHour: number;
  contributionPerBattle: number;
  defensePct: number;
} {
  const lv = Math.max(1, Math.floor(level));
  return { reputationPerHour: 8 + lv * 2, contributionPerBattle: 20 + lv * 5, defensePct: Math.min(0.3, lv * 0.02) };
}

/* ------------------------------ 天梯 ------------------------------------- */

export interface LadderScoreTier extends Wp13LadderTier {
  tierId: number;
}

/**
 * 将原版 pvp_colors 的 7 档投影为连续区间（原表少量 point_min/max 字段存在
 * 历史逆序与重叠，这里按 id 顺序规整为不重叠区间）。
 */
export function ladderScoreTier(score: number, rows: readonly Row[]): LadderScoreTier {
  const ordered = [...rows].sort((a, b) => wp13Num(a, 'id', 0) - wp13Num(b, 'id', 0));
  const safeScore = Math.max(0, Math.floor(score));
  const boundaries = [0, 41, 101, 201, 301, 401, 501, Number.MAX_SAFE_INTEGER];
  for (let index = 0; index < ordered.length; index += 1) {
    const row = ordered[index]!;
    const minScore = boundaries[Math.min(index, boundaries.length - 2)]!;
    const maxScore = boundaries[Math.min(index + 1, boundaries.length - 1)]! - 1;
    if (safeScore >= minScore && safeScore <= maxScore) {
      return {
        tierId: Math.max(1, Math.floor(wp13Num(row, 'id', index + 1))),
        id: index + 1,
        name: wp13Str(row, 'name', `段位${index + 1}`),
        color: wp13Str(row, 'color', 'FFFFFF'),
        minScore,
        maxScore: maxScore === Number.MAX_SAFE_INTEGER - 1 ? 999_999 : maxScore,
      };
    }
  }
  const fallbackMin = boundaries[Math.min(Math.max(0, ordered.length - 1), boundaries.length - 2)]!;
  return {
    tierId: Math.max(1, ordered.length),
    id: Math.max(1, ordered.length),
    name: ordered.length > 0 ? wp13Str(ordered[ordered.length - 1], 'name', '最高段位') : '最高段位',
    color: 'FF0000',
    minScore: fallbackMin,
    maxScore: 999_999,
  };
}

export function ladderAllTiers(rows: readonly Row[]): LadderScoreTier[] {
  const boundaries = [0, 41, 101, 201, 301, 401, 501, 999_999];
  return [...rows]
    .sort((a, b) => wp13Num(a, 'id', 0) - wp13Num(b, 'id', 0))
    .map((row, index) => ({
      tierId: Math.max(1, Math.floor(wp13Num(row, 'id', index + 1))),
      id: index + 1,
      name: wp13Str(row, 'name', `段位${index + 1}`),
      color: wp13Str(row, 'color', 'FFFFFF'),
      minScore: boundaries[Math.min(index, boundaries.length - 2)]!,
      maxScore: boundaries[Math.min(index + 1, boundaries.length - 1)]! - 1,
    }));
}

export function ladderTierGroupForRank(
  rank: number,
  totalPlayers: number,
  rows: readonly Row[],
): number {
  const total = Math.max(1, Math.floor(totalPlayers));
  const safeRank = clampInt(rank, 1, total);
  const ordered = [...rows].sort((a, b) => wp13Num(a, 'idrank', 0) - wp13Num(b, 'idrank', 0));
  let cumulative = 0;
  let lastId = 1;
  for (const row of ordered) {
    const idrank = Math.max(1, Math.floor(wp13Num(row, 'idrank', lastId)));
    const percent = Math.max(1, Math.floor(wp13Num(row, 'percent', 10)));
    cumulative += Math.max(1, Math.ceil((total * percent) / 100));
    lastId = idrank;
    if (safeRank <= cumulative) return idrank;
  }
  return lastId;
}

export function ladderScoreDelta(input: {
  attackerTierId: number;
  defenderTierId: number;
  won: boolean;
  streak: number;
  pvpPoints: readonly Row[];
  streakRows: readonly Row[];
}): number {
  const row = input.pvpPoints.find(
    (entry) =>
      wp13Num(entry, 'attacker', 0) === input.attackerTierId &&
      wp13Num(entry, 'defender', 0) === input.defenderTierId,
  );
  if (!input.won) {
    const loss = row ? Math.max(1, Math.floor(wp13Num(row, 'point_attacker_lost', 10))) : 10;
    return -loss;
  }
  const base = row ? Math.max(1, Math.floor(wp13Num(row, 'point_attacker_win', 20))) : 20;
  const streakBonus = input.streakRows
    .filter((entry) => wp13Num(entry, 'consecutive_wins', 0) <= input.streak)
    .reduce((max, entry) => Math.max(max, wp13Num(entry, 'additional_score', 0)), 0);
  return base + Math.max(0, Math.floor(streakBonus));
}

export function ladderDailyRewards(rows: readonly Row[]): Reward[] {
  return wp13RewardsFromTreasureList(rows, 'param1');
}

export function ladderSeasonRewards(rank: number, rows: readonly Row[]): Reward[] {
  const safeRank = Math.max(1, Math.floor(rank));
  const row = rows.find(
    (entry) =>
      safeRank >= wp13Num(entry, 'min_ranking', 0) &&
      safeRank <= wp13Num(entry, 'max_ranking', 999999),
  );
  if (!row) return compactRewards([reward('SPIRIT', 20)]);
  return wp13RewardsFromTreasure(wp13Num(row, 'treasure_type', 198), wp13Num(row, 'param1', 2000));
}

export function ladderStaminaRecovery(day: number, rows: readonly Row[]): number {
  const safeDay = Math.max(1, Math.floor(day));
  const row = rows.find((entry) => wp13Num(entry, 'day', 0) === safeDay);
  return row ? Math.max(0, Math.floor(wp13Num(row, 'stamina_recover', 0))) : 0;
}

/* ------------------------------ 乱斗 ------------------------------------- */

export function brawlRoundScore(input: {
  won: boolean;
  streak: number;
  heartenLevel: number;
  roundNo: number;
  seed: number;
}): number {
  if (!input.won) return Math.max(5, Math.floor(input.roundNo));
  const streakBonus = Math.min(30, Math.max(0, Math.floor(input.streak)) * 3);
  const heartenBonus = Math.min(100, Math.max(0, Math.floor(input.heartenLevel)) * 10);
  return 100 + Math.floor(input.roundNo * 4) + streakBonus + heartenBonus + (input.seed % 21);
}

export function brawlWinRewards(wins: number, rows: readonly Row[]): Reward[] {
  const safeWins = Math.max(1, Math.floor(wins));
  const row = rows.find(
    (entry) => wp13Num(entry, 'wins', wp13Num(entry, 'id', 0)) === safeWins,
  );
  const money = row ? wp13Num(row, 'money', 0) : Math.max(300, safeWins * 120);
  const fame = row ? wp13Num(row, 'fame', 0) : Math.max(1, safeWins);
  return compactRewards([reward('COPPER', money), reward('SPIRIT', Math.max(1, fame))]);
}

export function brawlStreakRewards(streak: number, rows: readonly Row[]): Reward[] {
  const safeStreak = Math.max(2, Math.floor(streak));
  const row = rows.find(
    (entry) => wp13Num(entry, 'streak', wp13Num(entry, 'id', 0)) === safeStreak,
  );
  const money = row ? wp13Num(row, 'money', 0) : 400 + safeStreak * 150;
  const fame = row ? wp13Num(row, 'fame', 0) : safeStreak * 2;
  return compactRewards([reward('COPPER', money), reward('SPIRIT', Math.max(1, fame))]);
}

export function brawlRankForScore(score: number): number {
  const safeScore = Math.max(0, Math.floor(score));
  return clampInt(101 - Math.floor(safeScore / 90), 1, 100);
}

export function brawlRankRewards(rank: number, rows: readonly Row[]): Reward[] {
  const safeRank = clampInt(rank, 1, 9999);
  const row = rows.find((entry) => {
    const value = wp13Num(entry, 'rank', wp13Num(entry, 'ranking', wp13Num(entry, 'id', 0)));
    return value === safeRank;
  });
  const money = row ? wp13Num(row, 'money', 0) : Math.max(1000, 12000 - safeRank * 100);
  const fame = row ? wp13Num(row, 'fame', 0) : Math.max(1, 30 - Math.floor(safeRank / 4));
  return compactRewards([reward('COPPER', money), reward('SPIRIT', fame)]);
}

/* ------------------------------ 要塞 ------------------------------------- */

export function assaultStaminaCost(level: number, rows: readonly Row[]): number {
  const safeLevel = clampInt(level, 1, WP13_ASSAULT_MAX_LEVEL);
  const row = rows.find((entry) => wp13Num(entry, 'idlevel', 0) === safeLevel);
  return row ? Math.max(1, Math.floor(wp13Num(row, 'stamina_cost', 200))) : 180 + safeLevel * 10;
}

export function assaultScoreTarget(level: number): number {
  return clampInt(level, 1, WP13_ASSAULT_MAX_LEVEL) * 3000;
}

export function assaultScoreGain(input: {
  level: number;
  boss: boolean;
  seed: number;
  double: boolean;
}): number {
  const lv = clampInt(input.level, 1, WP13_ASSAULT_MAX_LEVEL);
  const roll = 0.85 + ((input.seed >>> 0) % 1000) / 1000 * 0.4;
  const base = Math.floor(lv * (input.boss ? 2600 : 1500) * roll);
  return Math.max(1, input.double ? base * 2 : base);
}

export function assaultMonsterTypeForBattle(
  level: number,
  bossChance: number,
  seed: number,
  rows: readonly Row[],
): number {
  const safeLevel = clampInt(level, 1, WP13_ASSAULT_MAX_LEVEL);
  const safeSeed = Math.abs(Math.floor(seed));
  if (safeSeed % 100 < clampInt(bossChance, 0, 100)) return 5;
  const regular = rows
    .filter(
      (row) =>
        wp13Num(row, 'idlevel') === safeLevel &&
        wp13Num(row, 'monster_type') >= 1 &&
        wp13Num(row, 'monster_type') <= 4 &&
        wp13Num(row, 'rate') > 0,
    )
    .sort((a, b) => wp13Num(a, 'monster_type') - wp13Num(b, 'monster_type'));
  if (regular.length === 0) return 1;
  const total = regular.reduce((sum, row) => sum + wp13Num(row, 'rate'), 0);
  let roll = Math.floor(safeSeed / 100) % Math.max(1, Math.floor(total));
  for (const row of regular) {
    roll -= wp13Num(row, 'rate');
    if (roll < 0) return Math.max(1, Math.floor(wp13Num(row, 'monster_type', 1)));
  }
  return Math.max(1, Math.floor(wp13Num(regular[regular.length - 1], 'monster_type', 1)));
}

export function assaultMonsterScore(
  level: number,
  monsterType: number,
  rows: readonly Row[],
): number {
  const safeLevel = clampInt(level, 1, WP13_ASSAULT_MAX_LEVEL);
  const row = rows.find(
    (entry) =>
      wp13Num(entry, 'idlevel') === safeLevel &&
      wp13Num(entry, 'monster_type') === Math.floor(monsterType),
  );
  return Math.max(0, Math.floor(row ? wp13Num(row, 'score') : 0));
}

export function assaultMonsterWave(monsterType: number, rows: readonly Row[]): number {
  const row = rows.find(
    (entry) => wp13Num(entry, 'troopid') === Math.floor(monsterType),
  );
  return clampInt(row ? wp13Num(row, 'wave', 1) : 1, 1, 4);
}

export function assaultBattleCost(
  level: number,
  boss: boolean,
  rows: readonly Row[],
): number {
  const safeLevel = clampInt(level, 1, WP13_ASSAULT_MAX_LEVEL);
  const row = rows.find((entry) => wp13Num(entry, 'idlevel') === safeLevel);
  const key = boss ? 'battle_cost_boss' : 'battle_cost';
  return Math.max(1, Math.floor(row ? wp13Num(row, key, boss ? 650 : 120) : boss ? 650 : 120));
}

export function assaultHeroBattleCost(quality: string): number {
  switch (quality) {
    case 'GOD':
      return 30;
    case 'RED':
      return 25;
    case 'GOLD':
      return 20;
    case 'PURPLE':
      return 15;
    default:
      return 10;
  }
}

export function assaultStaminaRegen(
  current: number,
  anchorMs: number,
  nowMs: number,
): { stamina: number; anchorMs: number } {
  const safeCurrent = clampInt(current, 0, WP13_ASSAULT_STAMINA_MAX);
  if (!Number.isFinite(anchorMs) || nowMs <= anchorMs) {
    return { stamina: safeCurrent, anchorMs: Number.isFinite(anchorMs) ? anchorMs : nowMs };
  }
  const hours = Math.floor((nowMs - anchorMs) / 3_600_000);
  if (hours <= 0) return { stamina: safeCurrent, anchorMs };
  const next = Math.min(
    WP13_ASSAULT_STAMINA_MAX,
    safeCurrent + hours * WP13_ASSAULT_STAMINA_REGEN_PER_HOUR,
  );
  return {
    stamina: next,
    anchorMs: next >= WP13_ASSAULT_STAMINA_MAX ? nowMs : anchorMs + hours * 3_600_000,
  };
}

export function assaultLevelRewards(level: number): Reward[] {
  const lv = clampInt(level, 1, WP13_ASSAULT_MAX_LEVEL);
  return compactRewards([reward('COPPER', 2500 * lv), reward('SPIRIT', 15 * lv)]);
}

export function assaultDailyRewards(score: number): Reward[] {
  const safeScore = Math.max(0, Math.floor(score));
  return compactRewards([
    reward('COPPER', 3000 + Math.floor(safeScore / 10)),
    reward('SPIRIT', 20 + Math.floor(safeScore / 500)),
  ]);
}

/* ------------------------------ 积分赛 ----------------------------------- */

export function pointRaceLevelForPoints(points: number): number {
  const safe = Math.max(0, Math.floor(points));
  return clampInt(1 + Math.floor(safe / 100), 1, WP13_POINTRACE_MAX_LEVEL);
}

export function pointRaceRewardsForLevel(level: number, rows: readonly Row[]): Reward[] {
  const target = clampInt(level, 1, WP13_POINTRACE_MAX_LEVEL);
  const row = rows.find(
    (entry) =>
      target >= wp13Num(entry, 'level_min', 0) && target <= wp13Num(entry, 'level_max', 0),
  );
  if (!row) return compactRewards([reward('COPPER', 5000), reward('SPIRIT', 20)]);
  const fruit = ['fruit2', 'fruit3', 'fruit4'].reduce(
    (sum, key) => sum + Math.floor(wp13Num(row, key, 0)),
    0,
  );
  return compactRewards([
    reward('COPPER', wp13Num(row, 'money', 0)),
    reward('SPIRIT', wp13Num(row, 'reputation', 0) / 5 + fruit * 10),
  ]);
}

export function pointRacePointsDelta(input: {
  won: boolean;
  playerLevel: number;
  opponentLevel: number;
  seed: number;
}): number {
  if (!input.won) return -Math.min(25, 8 + Math.floor(input.seed % 8));
  const underdog = Math.max(-5, Math.min(15, Math.floor(input.opponentLevel - input.playerLevel) * 2));
  return Math.max(10, 22 + underdog + (input.seed % 9));
}

/* ---------------------------- 驰援 / 团战 ------------------------------- */

export type RescueTokenKey = 'green' | 'blue' | 'purple' | 'orange';

export function rescueTokenForQuest(questId: number): RescueTokenKey {
  const index = Math.max(0, Math.floor(questId) - 1) % 4;
  return (['green', 'blue', 'purple', 'orange'] as const)[index]!;
}

export function rescueTokenGain(questId: number): number {
  const id = Math.max(1, Math.floor(questId));
  return 4 + (id % 4) + Math.floor(id / 4);
}

export function rescueDailyRewards(tokens: Record<RescueTokenKey, number>): Reward[] {
  const total =
    Math.max(0, tokens.green) +
    Math.max(0, tokens.blue) * 2 +
    Math.max(0, tokens.purple) * 3 +
    Math.max(0, tokens.orange) * 4;
  if (total <= 0) return [];
  return compactRewards([
    reward('COPPER', 1000 + total * 60),
    reward('SPIRIT', 5 + Math.floor(total / 6)),
  ]);
}

export function teamfightRankRewards(rank: number, rows: readonly Row[]): Reward[] {
  const safeRank = Math.max(1, Math.floor(rank));
  const row = rows.find((entry) => wp13Num(entry, 'rank', 0) === safeRank);
  if (!row) return compactRewards([reward('COPPER', 1500), reward('SPIRIT', 10)]);
  return compactRewards([
    reward('COPPER', wp13Num(row, 'money', 0)),
    reward('SPIRIT', wp13Num(row, 'honor_point', 0) + Math.floor(wp13Num(row, 'reputation', 0) / 10)),
  ]);
}

export const WP13_TEAMFIGHT_SIGN_MIN_LEVEL = 25;
export const WP13_TEAMFIGHT_OCCUPY_SECONDS = 30;
export const WP13_TEAMFIGHT_NEUTRAL_SIDE = 1;
export const WP13_TEAMFIGHT_RED_SIDE = 2;
export const WP13_TEAMFIGHT_BLUE_SIDE = 3;
export const WP13_TEAMFIGHT_COMMAND_MOVE = 1;
export const WP13_TEAMFIGHT_COMMAND_ATTACK = 2;
export const WP13_TEAMFIGHT_COMMAND_MINE = 7;
export const WP13_TEAMFIGHT_COMMAND_SMITH = 8;
export const WP13_TEAMFIGHT_COMMAND_OCCUPY = 11;

export const WP13_TEAMFIGHT_CITY_TYPE = {
  BASECAMP: 1,
  GRAVE: 2,
  TURRET: 3,
  MINE: 4,
  SMITH: 5,
  PORTAL: 6,
  FORTRESS: 7,
  TOWN: 8,
} as const;

/** 原版模板把 type/side 存成枚举的两倍，运行时统一还原为客户端使用的枚举值。 */
export function teamfightNormalizeEnum(raw: number): number {
  const value = Math.max(0, Math.floor(wp13Num({ raw }, 'raw', 0)));
  return value > 0 && value % 2 === 0 ? value / 2 : value;
}

export function teamfightSeasonKey(nowMs: number): string {
  const date = new Date(Math.max(0, Math.floor(nowMs)));
  const utc = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
  const day = utc.getUTCDay() || 7;
  utc.setUTCDate(utc.getUTCDate() + 4 - day);
  const yearStart = Date.UTC(utc.getUTCFullYear(), 0, 1);
  const week = Math.ceil(((utc.getTime() - yearStart) / 86_400_000 + 1) / 7);
  return `${utc.getUTCFullYear()}-W${String(week).padStart(2, '0')}`;
}

export function teamfightBasecampCityId(side: number, templateRows: readonly Row[]): number | null {
  const normalizedSide = Math.floor(side);
  const row = templateRows.find(
    (entry) =>
      teamfightNormalizeEnum(wp13Num(entry, 'type', 0)) === WP13_TEAMFIGHT_CITY_TYPE.BASECAMP &&
      teamfightNormalizeEnum(wp13Num(entry, 'side', 0)) === normalizedSide,
  );
  return row ? Math.max(1, Math.floor(wp13Num(row, 'id', 0))) : null;
}

export function teamfightCityGarrison(type: number): number {
  if (type === WP13_TEAMFIGHT_CITY_TYPE.BASECAMP) return 3;
  if (type === WP13_TEAMFIGHT_CITY_TYPE.FORTRESS || type === WP13_TEAMFIGHT_CITY_TYPE.TOWN) return 2;
  return 1;
}

export function teamfightMineGatherSeconds(rows: readonly Row[], sequence: number): number {
  if (rows.length === 0) return 0;
  const index = Math.min(rows.length - 1, Math.max(0, Math.floor(sequence) - 1));
  return Math.max(1, Math.floor(wp13Num(rows[index]!, 'gather_time', 10)));
}

export function teamfightMinedResource(minedCount: number): number {
  return Math.max(0, Math.floor(minedCount));
}

/* -------------------------- 神将榜 / 封神榜投影 ------------------------- */

export interface ArenaChestTier {
  tierId: number;
  name: string;
  minRank: number;
  maxRank: number;
  row: Row;
}

export function arenaChestTierForRank(rank: number, rows: readonly Row[]): ArenaChestTier {
  const safeRank = Math.max(1, Math.floor(rank));
  const normalized = rows
    .map((row) => {
      const id = Math.floor(wp13Num(row, 'id', 0));
      const minRank = Math.floor(wp13Num(row, 'level_min', 0));
      const maxRank = Math.floor(wp13Num(row, 'level_max', 0));
      return id > 0 && minRank > 0 && maxRank > 0
        ? { row, tierId: id, minRank, maxRank }
        : null;
    })
    .filter(
      (entry): entry is { row: Row; tierId: number; minRank: number; maxRank: number } =>
        entry !== null,
    )
    .sort((a, b) => a.minRank - b.minRank || a.tierId - b.tierId);
  const match = normalized.find((entry) => safeRank >= entry.minRank && safeRank <= entry.maxRank);
  let picked = match ?? normalized[normalized.length - 1];
  if (!match && normalized.length > 0) {
    const maxRank = normalized.reduce((max, entry) => Math.max(max, entry.maxRank), 0);
    if (safeRank > maxRank) {
      const fallback = rows.find(
        (row) => wp13Num(row, 'id') <= 0 && wp13Num(row, 'money_max') > 0,
      );
      if (fallback) {
        picked = {
          row: fallback,
          tierId: normalized.reduce((max, entry) => Math.max(max, entry.tierId), 0) + 1,
          minRank: maxRank + 1,
          maxRank: 999_999_999,
        };
      }
    }
  }
  if (!picked) {
    return { tierId: 1, name: '白色宝箱', minRank: 1, maxRank: 65535, row: {} };
  }
  return {
    tierId: picked.tierId,
    name: wp13Str(picked.row, 'name', `宝箱${picked.tierId}`),
    minRank: picked.minRank,
    maxRank: picked.maxRank,
    row: picked.row,
  };
}

export function arenaChestRewards(row: Row): Reward[] {
  const copper = Math.floor(wp13Num(row, 'money_max', wp13Num(row, 'money_min', 0)));
  const fruit =
    wp13Num(row, 'fruit1', 0) +
    wp13Num(row, 'fruit2', 0) +
    wp13Num(row, 'fruit3', 0) +
    wp13Num(row, 'fruit4', 0);
  const reputation = Math.floor(wp13Num(row, 'reputation_max', wp13Num(row, 'reputation_min', 0)));
  return compactRewards([
    reward('COPPER', copper),
    reward('SPIRIT', Math.max(0, fruit * 15 + Math.floor(reputation / 20))),
  ]);
}

export function arenaBuyChallengeCost(times: number, rows: readonly Row[]): number {
  const target = clampInt(times, 1, 20);
  const row = rows.find((entry) => wp13Num(entry, 'times', 0) === target);
  return row ? Math.max(1, Math.floor(wp13Num(row, 'gold', 0))) : target * 4;
}

export function arenaChallengeCooldownCost(rows: readonly Row[]): { name: string; goldConsume: number } {
  const row = rows.find((entry) => wp13Str(entry, 'name', '') === 'challenge');
  return {
    name: 'challenge',
    goldConsume: Math.max(0, Math.floor(wp13Num(row, 'gold_consume', 2))),
  };
}

export function arenaSeasonKey(nowMs: number): string {
  const date = new Date(nowMs);
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, '0')}`;
}

export function projectGodListSlots(rows: readonly Row[]): Array<{
  id: number;
  name: string;
  slotType?: number;
  slotRank?: number;
  quality?: number;
}> {
  return [...rows]
    .sort((a, b) => wp13Num(a, 'id', 0) - wp13Num(b, 'id', 0))
    .map((row) => {
      const out: {
        id: number;
        name: string;
        slotType?: number;
        slotRank?: number;
        quality?: number;
      } = {
        id: Math.max(1, Math.floor(wp13Num(row, 'id', 0))),
        name: wp13Str(row, 'name', `神格槽${wp13Num(row, 'id', 0)}`),
      };
      if (row.slot_type !== undefined) out.slotType = Math.floor(wp13Num(row, 'slot_type', 0));
      if (row.slot_rank !== undefined) out.slotRank = Math.floor(wp13Num(row, 'slot_rank', 0));
      if (row.quality !== undefined) out.quality = Math.floor(wp13Num(row, 'quality', 0));
      return out;
    });
}

export function arenaRankingEntryProjection(rows: readonly Row[]): Array<{
  id: string;
  name: string;
  rank: number;
  level: number;
  combatPower: number;
  updatedAt: number;
}> {
  return [...rows]
    .map((row) => ({
      id: wp13Str(row, 'id', wp13Str(row, 'player_id', '')),
      name: wp13Str(row, 'name', '无名'),
      rank: Math.max(1, Math.floor(wp13Num(row, 'rank', 1))),
      level: Math.max(1, Math.floor(wp13Num(row, 'level', 1))),
      combatPower: Math.max(0, Math.floor(wp13Num(row, 'combat_power', wp13Num(row, 'combatPower', 0)))),
      updatedAt: Math.max(0, Math.floor(wp13Num(row, 'updated_at', wp13Num(row, 'updatedAt', 0)))),
    }))
    .sort((a, b) => a.rank - b.rank || a.id.localeCompare(b.id));
}

export const WP13_CRAFT_SUPPORT_MATCH_TYPES = [1, 3, 4] as const;
export type Wp13CraftSupportMatchType = (typeof WP13_CRAFT_SUPPORT_MATCH_TYPES)[number];
export function isCraftSupportMatchType(value: number): value is Wp13CraftSupportMatchType {
  return value === 1 || value === 3 || value === 4;
}
export const WP13_CRAFT_SIGN_MIN_LEVEL = 40;
export const WP13_CRAFT_SIGN_OPEN_STATUSES: readonly number[] = Object.freeze([2, 8]);
export const WP13_CRAFT_LEGION_SAVE_STATUSES: readonly number[] = Object.freeze([2, 3, 8, 9]);

export function isCraftSignOpen(status: number): boolean {
  return WP13_CRAFT_SIGN_OPEN_STATUSES.includes(status);
}

export function canSaveCraftLegion(status: number): boolean {
  return WP13_CRAFT_LEGION_SAVE_STATUSES.includes(status);
}

export interface CraftScheduleStage {
  status: number;
  turn: number;
  round: number;
}

const WEEK_SECONDS = 7 * 24 * 60 * 60;

/**
 * 依据原版 `craft_times` 周期（以 UTC 周一 00:00 为 0 秒起点）推导当前争霸赛阶段：
 * - [0, lsign_time_over)：报名期（status=2，支持报名与保存阵容）
 * - [lsign_time_over, ltrial_time)：备阵锁定前调整期（status=3，可保存阵容）
 * - [ltrial_time, lknockout_time)：本服助威/初赛期（status=6，turn 0..4，round=0）
 * - [lknockout_time, WEEK_SECONDS)：跨服淘汰助威期（status=12，turn 0..4，round=0）
 */
export function resolveCraftSchedule(
  nowMs: number,
  craftTimeRow?: Row | null,
): CraftScheduleStage {
  const safeNow = Math.max(0, Math.floor(Number.isFinite(nowMs) ? nowMs : 0));
  const date = new Date(safeNow);
  const utcDay = date.getUTCDay(); // 0=Sun..6=Sat
  const daysSinceMonday = utcDay === 0 ? 6 : utcDay - 1;
  const secondsOfDay =
    date.getUTCHours() * 3600 + date.getUTCMinutes() * 60 + date.getUTCSeconds();
  const weekSec = daysSinceMonday * 86_400 + secondsOfDay;

  const signOverSec = clampInt(wp13Num(craftTimeRow, 'lsign_time_over', 270_000), 3600, WEEK_SECONDS - 7200);
  const trialSec = clampInt(wp13Num(craftTimeRow, 'ltrial_time', 273_600), signOverSec + 600, WEEK_SECONDS - 3600);
  const knockoutSec = clampInt(wp13Num(craftTimeRow, 'lknockout_time', 468_000), trialSec + 3600, WEEK_SECONDS - 1800);

  if (weekSec < signOverSec) {
    return { status: 2, turn: 0, round: 0 };
  }
  if (weekSec < trialSec) {
    return { status: 3, turn: 0, round: 0 };
  }
  if (weekSec < knockoutSec) {
    const span = Math.max(1, knockoutSec - trialSec);
    const turn = clampInt(Math.floor(((weekSec - trialSec) * 5) / span), 0, 4);
    return { status: 6, turn, round: 0 };
  }
  const span = Math.max(1, WEEK_SECONDS - knockoutSec);
  const turn = clampInt(Math.floor(((weekSec - knockoutSec) * 5) / span), 0, 4);
  return { status: 12, turn, round: 0 };
}

export interface CraftSupportBonusLike {
  id: number;
  type: number;
  level: number;
  turn?: number;
  bonus: number;
  diamond: number;
}

export function craftSupportCraftType(matchType: number, status: number): number | null {
  if (status !== 6 && status !== 12) return null;
  if (matchType === 3) return 3;
  if (matchType === 1 || matchType === 4) return status === 6 ? 1 : 2;
  return null;
}

export function selectCraftSupportBonus<T extends CraftSupportBonusLike>(
  rows: readonly T[],
  matchType: number,
  status: number,
  turn: number,
  playerLevel: number,
): T | null {
  const craftType = craftSupportCraftType(matchType, status);
  if (craftType === null || !Number.isInteger(turn) || turn < 0 || turn > 4) return null;
  const company = rows
    .filter(
      (row) =>
        row.type === craftType &&
        (row.turn ?? 0) === turn &&
        row.level >= playerLevel &&
        row.bonus >= 0 &&
        row.diamond >= 0,
    )
    .sort((a, b) => a.level - b.level || a.id - b.id);
  return company[0] ?? null;
}
