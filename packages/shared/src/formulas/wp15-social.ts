/**
 * Phase 9.5 WP15 共享纯函数：切磋权限/状态机、预设对决骰子与档位、
 * 膜拜 5:00 周期与奖励、战力分解、脱敏战报。
 *
 * 约束：零 I/O、零环境依赖、同输入同输出，前后端与测试共用同一实现。
 */
import {
  BattleReportSchema,
  type BattleEvent,
  type BattleReport,
  type BattleSide,
  type TurnActionFrame,
} from '../battle/types.js';
import type { FormationSlot } from '../schemas/api.schema.js';
import type { Reward } from '../schemas/tables.schema.js';
import {
  WP15_COMBAT_POWER_FORMULA_VERSION,
  WP15_DAILY_RESET_HOUR,
  WP15_STATUE_REWARD_TREASURE_TYPES,
  WP15_WORSHIP_DAILY_LIMIT,
  WP15_WORSHIP_STATUE_CAP,
  type CombatPowerBreakdownEntry,
  type CombatPowerBreakdownResponse,
  type CombatPowerCompareResponse,
  type CombatPowerRank,
  type DuelFirstMoverPreference,
  type DuelPermission,
  type FriendDuelAction,
  type FriendDuelStatus,
  type PresetDuelStatus,
  type Wp15BattleValueRow,
  type Wp15CombatPowerThresholds,
  type Wp15HeroStatueBonus,
  type Wp15ValueCategory,
  type WorshipMode,
} from '../schemas/wp15-social.schema.js';

const MS_PER_DAY = 86_400_000;
const MS_PER_HOUR = 3_600_000;

/* -------------------------------------------------------------------------- */
/* 每日 05:00 周期                                                              */
/* -------------------------------------------------------------------------- */

export function worshipCycleKey(nowMs: number): string {
  if (!Number.isFinite(nowMs)) throw new RangeError('nowMs 必须为有限时间戳');
  const shifted = nowMs - WP15_DAILY_RESET_HOUR * MS_PER_HOUR;
  return new Date(shifted).toISOString().slice(0, 10);
}

export function nextWorshipResetAt(nowMs: number): number {
  if (!Number.isFinite(nowMs)) throw new RangeError('nowMs 必须为有限时间戳');
  const date = new Date(nowMs);
  let reset = Date.UTC(
    date.getUTCFullYear(),
    date.getUTCMonth(),
    date.getUTCDate(),
    WP15_DAILY_RESET_HOUR,
    0,
    0,
    0,
  );
  if (nowMs >= reset) reset += MS_PER_DAY;
  return reset;
}

/* -------------------------------------------------------------------------- */
/* 切磋权限 / 关系 / 阵容                                                       */
/* -------------------------------------------------------------------------- */

export interface DuelRelationFlags {
  friend: boolean;
  guild: boolean;
  blocked: boolean;
}

export function isDuelAllowedByPermission(
  permission: DuelPermission,
  relation: DuelRelationFlags,
): boolean {
  if (relation.blocked) return false;
  switch (permission) {
    case 'CLOSED':
      return false;
    case 'FRIENDS_ONLY':
      return relation.friend;
    case 'FRIENDS_AND_GUILD':
      return relation.friend || relation.guild;
    case 'EVERYONE':
      return true;
  }
}

export type DuelInviteDenialReason =
  | 'BLOCKED'
  | 'INVITER_CLOSED'
  | 'TARGET_CLOSED'
  | 'TARGET_FRIENDS_ONLY'
  | 'TARGET_FRIENDS_AND_GUILD';

export type DuelInvitePermissionResult =
  | { allowed: true }
  | { allowed: false; reason: DuelInviteDenialReason };

export function evaluateDuelInvitePermission(
  inviterPermission: DuelPermission,
  targetPermission: DuelPermission,
  relation: DuelRelationFlags,
): DuelInvitePermissionResult {
  if (relation.blocked) return { allowed: false, reason: 'BLOCKED' };
  if (inviterPermission === 'CLOSED') return { allowed: false, reason: 'INVITER_CLOSED' };
  if (targetPermission === 'CLOSED') return { allowed: false, reason: 'TARGET_CLOSED' };
  if (!isDuelAllowedByPermission(targetPermission, relation)) {
    return {
      allowed: false,
      reason: targetPermission === 'FRIENDS_ONLY'
        ? 'TARGET_FRIENDS_ONLY'
        : 'TARGET_FRIENDS_AND_GUILD',
    };
  }
  return { allowed: true };
}

export type FormationValidationResult =
  | { ok: true; formation: FormationSlot[] }
  | { ok: false; message: string };

export function validateOwnedFormation(
  formation: ReadonlyArray<{ slot: number; heroId: string }>,
  ownedHeroIds: Iterable<string>,
): FormationValidationResult {
  if (formation.length === 0) return { ok: false, message: '阵容至少需要 1 名武将' };
  if (formation.length > 8) return { ok: false, message: '阵容最多只能上阵 8 名武将' };
  const owned = new Set(ownedHeroIds);
  const seenSlots = new Set<number>();
  const seenHeroes = new Set<string>();
  const normalized: FormationSlot[] = [];
  for (const item of formation) {
    if (!Number.isInteger(item.slot) || item.slot < 0 || item.slot > 7) {
      return { ok: false, message: `阵位索引无效: ${String(item.slot)}` };
    }
    if (seenSlots.has(item.slot)) return { ok: false, message: `阵位重复: ${item.slot}` };
    if (!item.heroId || seenHeroes.has(item.heroId)) {
      return { ok: false, message: '同一武将不能重复上阵' };
    }
    if (!owned.has(item.heroId)) {
      return { ok: false, message: '阵容包含未拥有的武将', };
    }
    seenSlots.add(item.slot);
    seenHeroes.add(item.heroId);
    normalized.push({ slot: item.slot, heroId: item.heroId });
  }
  normalized.sort((a, b) => a.slot - b.slot);
  return { ok: true, formation: normalized };
}

/* -------------------------------------------------------------------------- */
/* 好友切磋状态机                                                                */
/* -------------------------------------------------------------------------- */

export function transitionFriendDuelStatus(
  status: FriendDuelStatus,
  action: FriendDuelAction,
): FriendDuelStatus | null {
  if (action === 'cancel') {
    return status === 'PENDING' || status === 'ACCEPTED' ? 'CANCELLED' : null;
  }
  if (action === 'expire') {
    return status === 'PENDING' || status === 'ACCEPTED' ? 'EXPIRED' : null;
  }
  switch (status) {
    case 'PENDING':
      if (action === 'accept' || action === 'confirm') return 'ACCEPTED';
      if (action === 'decline') return 'DECLINED';
      if (action === 'repost') return 'PENDING';
      return null;
    case 'ACCEPTED':
      if (action === 'confirm') return 'FINISHED';
      return null;
    default:
      return null;
  }
}

export function resolveFriendDuelFirstMover(
  preference: DuelFirstMoverPreference,
  seed: number,
): BattleSide {
  if (preference === 'INVITER') return 'PLAYER';
  if (preference === 'INVITEE') return 'ENEMY';
  return (seed >>> 0) % 2 === 0 ? 'PLAYER' : 'ENEMY';
}

/* -------------------------------------------------------------------------- */
/* 预设对决状态机 / 骰子 / 战力基准                                              */
/* -------------------------------------------------------------------------- */

export const PRESET_DUEL_ACTIONS = [
  'join',
  'select',
  'roll',
  'position',
  'finish',
  'cancel',
  'expire',
] as const;
export type PresetDuelAction = (typeof PRESET_DUEL_ACTIONS)[number];

export function transitionPresetDuelStatus(
  status: PresetDuelStatus,
  action: PresetDuelAction,
): PresetDuelStatus | null {
  if (action === 'cancel') {
    return status === 'OPEN' || status === 'SELECTING' || status === 'POSITIONING'
      ? 'CANCELLED'
      : null;
  }
  if (action === 'expire') {
    return status === 'OPEN' || status === 'SELECTING' || status === 'POSITIONING'
      ? 'EXPIRED'
      : null;
  }
  switch (status) {
    case 'OPEN':
      return action === 'join' ? 'SELECTING' : null;
    case 'SELECTING':
      if (action === 'select') return 'SELECTING';
      if (action === 'roll') return 'POSITIONING';
      return null;
    case 'POSITIONING':
      if (action === 'position') return 'POSITIONING';
      if (action === 'finish') return 'FINISHED';
      return null;
    default:
      return null;
  }
}

export interface PresetDuelDiceResult {
  hostDice: number;
  guestDice: number;
  /** 房主恒为 PLAYER 侧，客人为 ENEMY 侧。 */
  firstMover: BattleSide;
}

export function resolvePresetDuelDice(seed: number): PresetDuelDiceResult {
  const normalized = seed >>> 0;
  const hostDice = ((normalized & 0xff) % 6) + 1;
  const guestDice = (((normalized >>> 8) & 0xff) % 6) + 1;
  return {
    hostDice,
    guestDice,
    firstMover: hostDice >= guestDice ? 'PLAYER' : 'ENEMY',
  };
}

const BATTLE_VALUE_COLUMN_KEYS: Readonly<Record<string, keyof Wp15BattleValueRow>> = Object.freeze({
  equipValue: 'equipValue',
  artifactValue: 'artifactValue',
  amuletValue: 'amuletValue',
  startechValue: 'startechValue',
  spiritValue: 'spiritValue',
  generalValue: 'generalValue',
  armystarValue: 'armystarValue',
  divinestarValue: 'divinestarValue',
  battleValue: 'battleValue',
});

export function selectBattleValueBenchmark(
  rows: readonly Wp15BattleValueRow[],
  totalCombatPower: number,
): Wp15BattleValueRow {
  if (rows.length === 0) throw new RangeError('battle_values 不得为空');
  const sorted = [...rows].sort((a, b) => a.battleValue - b.battleValue || a.id - b.id);
  const target = Math.max(0, Math.floor(totalCombatPower));
  let selected = sorted[0]!;
  for (const row of sorted) {
    if (row.battleValue <= target) selected = row;
    else break;
  }
  return selected;
}

export function battleValueMetric(row: Wp15BattleValueRow, valueColumn: string): number {
  const key = BATTLE_VALUE_COLUMN_KEYS[valueColumn] ?? 'battleValue';
  return Math.max(0, Math.floor(row[key]));
}

/* -------------------------------------------------------------------------- */
/* 雕像膜拜                                                                      */
/* -------------------------------------------------------------------------- */

export interface HeroStatueProfile {
  mode: WorshipMode;
  modeLabel: string;
  grade: string;
  name: string;
  description: string;
}

// ref: device/hero_statue_bonuss.json id 1..4 → idbuilding 137..140（解码真值，原键 2/4/6/8 为旧 *2 残留）
const HERO_STATUE_PROFILES: Readonly<Record<string, HeroStatueProfile>> = Object.freeze({
  '1:137': Object.freeze({
    mode: 'GLOBAL',
    modeLabel: '全服膜拜',
    grade: '全服金身',
    name: '全服膜拜 · 武道金身',
    description: '每日参拜全服武道冠军雕像，领取金钻香火奖励。',
  }),
  '2:138': Object.freeze({
    mode: 'SERVER_GLORY',
    modeLabel: '本服荣耀',
    grade: '荣耀金身',
    name: '本服荣耀 · 冠军金身',
    description: '参拜本服荣耀冠军，共享本服武道气运。',
  }),
  '3:139': Object.freeze({
    mode: 'SOLITARY',
    modeLabel: '独孤求败',
    grade: '求败金身',
    name: '独孤求败 · 无冕金身',
    description: '参拜独孤求败雕像，领取每日膜拜奖励。',
  }),
  '4:140': Object.freeze({
    mode: 'SOLITARY',
    modeLabel: '独孤求败',
    grade: '独孤金身',
    name: '独孤求败 · 至尊金身',
    description: '第四档至尊膜拜雕像，每日 05:00 刷新次数与收回状态。',
  }),
});

export function getHeroStatueProfile(bonusId: number, buildingId: number): HeroStatueProfile {
  const profile = HERO_STATUE_PROFILES[`${bonusId}:${buildingId}`];
  if (!profile) {
    return {
      mode: 'SOLITARY',
      modeLabel: '独孤求败',
      grade: `第 ${bonusId} 档`,
      name: `英雄雕像 #${bonusId}`,
      description: '参拜英雄雕像并领取配置奖励。',
    };
  }
  return profile;
}

export function statueRewardTypeForTreasure(treasureType: number): Reward['type'] | null {
  return WP15_STATUE_REWARD_TREASURE_TYPES[treasureType] ?? null;
}

export function buildStatueWorshipRewards(bonus: Wp15HeroStatueBonus): Reward[] {
  const rewardType = statueRewardTypeForTreasure(bonus.treasureType);
  if (!rewardType || bonus.param1 <= 0) return [];
  return [{ type: rewardType, amount: bonus.param1 }];
}

export interface WorshipAvailability {
  remainingToday: number;
  remainingGlobal: number;
  archived: boolean;
  available: boolean;
}

export function resolveWorshipAvailability(input: {
  playerUsed: number;
  statueUsed: number;
  dailyLimit?: number;
  statueCap?: number;
}): WorshipAvailability {
  const dailyLimit = input.dailyLimit ?? WP15_WORSHIP_DAILY_LIMIT;
  const statueCap = input.statueCap ?? WP15_WORSHIP_STATUE_CAP;
  const playerUsed = Math.max(0, Math.floor(input.playerUsed));
  const statueUsed = Math.max(0, Math.floor(input.statueUsed));
  const remainingToday = Math.max(0, dailyLimit - playerUsed);
  const remainingGlobal = Math.max(0, statueCap - statueUsed);
  const archived = statueUsed >= statueCap;
  return {
    remainingToday,
    remainingGlobal,
    archived,
    available: remainingToday > 0 && !archived,
  };
}

/* -------------------------------------------------------------------------- */
/* 战力构成 / 档位 / 对比                                                       */
/* -------------------------------------------------------------------------- */

export function classifyCombatPowerRank(
  ratio: number,
  thresholds: Wp15CombatPowerThresholds,
): CombatPowerRank {
  const safeRatio = Number.isFinite(ratio) && ratio > 0 ? ratio : 0;
  if (safeRatio >= thresholds.s) return 'S';
  if (safeRatio >= thresholds.a) return 'A';
  if (safeRatio >= thresholds.b) return 'B';
  return 'C';
}

/**
 * 确定性最大余数分配：把权威总战力拆成整数分项，保证分项之和严格等于总战力。
 * 相同输入、相同分类顺序必然得到相同分配（并列余数按分类顺序打破）。
 */
export function allocateCombatPower(
  totalCombatPower: number,
  metrics: ReadonlyArray<{ key: string; metric: number }>,
): Record<string, number> {
  const total = Math.max(0, Math.floor(totalCombatPower));
  const result: Record<string, number> = {};
  if (metrics.length === 0) return result;
  const normalized = metrics.map((entry) => ({
    key: entry.key,
    metric: Math.max(0, Math.floor(Number.isFinite(entry.metric) ? entry.metric : 0)),
  }));
  const rawTotal = normalized.reduce((sum, entry) => sum + entry.metric, 0);
  if (rawTotal <= 0) {
    for (const entry of normalized) result[entry.key] = 0;
    result[normalized[0]!.key] = total;
    return result;
  }
  const allocations: number[] = [];
  const remainders: Array<{ index: number; remainder: number }> = [];
  let allocated = 0;
  normalized.forEach((entry, index) => {
    const numerator = entry.metric * total;
    const base = Math.floor(numerator / rawTotal);
    allocations.push(base);
    allocated += base;
    remainders.push({ index, remainder: numerator % rawTotal });
  });
  const leftover = total - allocated;
  remainders.sort((a, b) => b.remainder - a.remainder || a.index - b.index);
  for (let i = 0; i < leftover && i < remainders.length; i += 1) {
    const target = remainders[i]!.index;
    allocations[target] = (allocations[target] ?? 0) + 1;
  }
  normalized.forEach((entry, index) => {
    result[entry.key] = allocations[index] ?? 0;
  });
  return result;
}

export interface CombatPowerBreakdownInput {
  playerId: string;
  totalCombatPower: number;
  benchmarkRowId: number;
  benchmarkBattleValue: number;
  items: ReadonlyArray<{
    category: Wp15ValueCategory;
    metric: number;
    benchmark: number;
  }>;
}

export function buildCombatPowerBreakdown(
  input: CombatPowerBreakdownInput,
): CombatPowerBreakdownResponse {
  const totalCombatPower = Math.max(0, Math.floor(input.totalCombatPower));
  const normalizedItems = input.items.map((item) => ({
    ...item,
    metric: Math.max(0, Math.floor(Number.isFinite(item.metric) ? item.metric : 0)),
    benchmark: Math.max(0, Math.floor(Number.isFinite(item.benchmark) ? item.benchmark : 0)),
  }));
  const allocation = allocateCombatPower(
    totalCombatPower,
    normalizedItems.map((item) => ({ key: item.category.key, metric: item.metric })),
  );
  const entries: CombatPowerBreakdownEntry[] = normalizedItems.map((item) => {
    const value = allocation[item.category.key] ?? 0;
    const ratio = item.benchmark > 0 ? item.metric / item.benchmark : item.metric > 0 ? 1 : 0;
    return {
      id: item.category.id,
      key: item.category.key,
      label: item.category.label,
      unlock: item.category.unlock,
      valueColumn: item.category.valueColumn,
      rankKey: item.category.rankKey,
      value,
      sharePct: totalCombatPower > 0 ? Math.round((value * 10_000) / totalCombatPower) / 100 : 0,
      metric: item.metric,
      benchmark: item.benchmark,
      ratio: Math.round(ratio * 10_000) / 10_000,
      rank: classifyCombatPowerRank(ratio, item.category.thresholds),
      thresholds: { ...item.category.thresholds },
    };
  });
  const categorySum = entries.reduce((sum, entry) => sum + entry.value, 0);
  return {
    playerId: input.playerId,
    totalCombatPower,
    formulaVersion: WP15_COMBAT_POWER_FORMULA_VERSION,
    benchmarkRowId: input.benchmarkRowId,
    benchmarkBattleValue: input.benchmarkBattleValue,
    entries,
    reconciliation: { categorySum, delta: categorySum - totalCombatPower },
  };
}

export function buildCombatPowerCompare(
  mine: CombatPowerBreakdownResponse,
  target: CombatPowerBreakdownResponse,
  comparedAt: number,
): CombatPowerCompareResponse {
  const targetByKey = new Map(target.entries.map((entry) => [entry.key, entry]));
  const deltas = mine.entries.map((entry) => {
    const other = targetByKey.get(entry.key);
    const targetValue = other?.value ?? 0;
    const delta = entry.value - targetValue;
    return {
      key: entry.key,
      label: entry.label,
      myValue: entry.value,
      targetValue,
      delta,
      myRank: entry.rank,
      targetRank: other?.rank ?? 'C',
      advantage: delta > 0 ? ('MINE' as const) : delta < 0 ? ('TARGET' as const) : ('EVEN' as const),
    };
  });
  return { mine, target, deltas, comparedAt };
}

/* -------------------------------------------------------------------------- */
/* 战报脱敏与兼容性                                                              */
/* -------------------------------------------------------------------------- */

export function maskPlayerName(name: string): string {
  const trimmed = name.trim();
  if (!trimmed) return '无名氏';
  return `${Array.from(trimmed)[0] ?? '*'}***`;
}

export function isBattleReportCompatible(
  engineVersion: string | null | undefined,
  currentEngineVersion: string,
): boolean {
  return engineVersion === currentEngineVersion;
}

export function isReportShareActive(
  visibility: 'PRIVATE' | 'PUBLIC',
  expiresAt: number | null | undefined,
  now: number,
): boolean {
  return visibility === 'PUBLIC' && expiresAt !== null && expiresAt !== undefined && expiresAt > now;
}

function mappedUnitId(side: BattleSide, slot: number): string {
  return `${side === 'PLAYER' ? 'ally' : 'foe'}_${slot}`;
}

function mapUnitReference(idMap: ReadonlyMap<string, string>, originalId: string): string {
  return idMap.get(originalId) ?? 'masked_unit';
}

function sanitizeBattleEvent(event: BattleEvent, idMap: ReadonlyMap<string, string>): BattleEvent {
  switch (event.kind) {
    case 'DAMAGE':
    case 'DODGE':
    case 'HEAL':
    case 'DOT':
    case 'HOT':
    case 'BUFF_APPLIED':
      return {
        ...event,
        sourceId: mapUnitReference(idMap, event.sourceId),
        targetId: mapUnitReference(idMap, event.targetId),
      };
    case 'BUFF_EXPIRED':
    case 'RAGE_CHANGED':
      return { ...event, targetId: mapUnitReference(idMap, event.targetId) };
    case 'STUN_SKIPPED':
      return { ...event, actorId: mapUnitReference(idMap, event.actorId) };
  }
}

function sanitizeTurnAction(
  action: TurnActionFrame,
  idMap: ReadonlyMap<string, string>,
  skillIdMap: Map<string, string>,
): TurnActionFrame {
  let sanitizedSkillId: string | null = null;
  if (action.skillId !== null) {
    const existing = skillIdMap.get(action.skillId);
    if (existing) {
      sanitizedSkillId = existing;
    } else {
      sanitizedSkillId = `skill_${skillIdMap.size + 1}`;
      skillIdMap.set(action.skillId, sanitizedSkillId);
    }
  }
  return {
    ...action,
    actorId: mapUnitReference(idMap, action.actorId),
    skillId: sanitizedSkillId,
    skillName: action.skillName === null ? null : maskPlayerName(action.skillName),
    targetIds: action.targetIds.map((id) => mapUnitReference(idMap, id)),
    events: action.events.map((event) => sanitizeBattleEvent(event, idMap)),
  };
}

/**
 * 生成可公开分享的脱敏战报副本：
 * - 单位 ID 归一为 ally_<slot> / foe_<slot>，所有事件引用同步重映射；
 * - 单位名脱敏为「首字***」，不修改入参且经过 Zod 校验。
 */
export function sanitizeBattleReportForShare(report: BattleReport): BattleReport {
  const idMap = new Map<string, string>();
  const skillIdMap = new Map<string, string>();
  for (const unit of report.finalUnits) {
    idMap.set(unit.id, mappedUnitId(unit.side, unit.slot));
  }
  const sanitized: BattleReport = {
    ...report,
    setupEvents: report.setupEvents.map((event) => sanitizeBattleEvent(event, idMap)),
    rounds: report.rounds.map((frame) => ({
      ...frame,
      actions: frame.actions.map((action) => sanitizeTurnAction(action, idMap, skillIdMap)),
    })),
    finalUnits: report.finalUnits.map((unit) => {
      const mappedId = mapUnitReference(idMap, unit.id);
      return {
        ...unit,
        id: mappedId,
        name: maskPlayerName(unit.name),
        buffs: unit.buffs.map((buff) => ({
          ...buff,
          sourceId: mapUnitReference(idMap, buff.sourceId),
        })),
      };
    }),
  };
  return BattleReportSchema.parse(sanitized);
}
