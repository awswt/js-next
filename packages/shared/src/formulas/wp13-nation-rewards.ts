/**
 * Phase 9.5 WP13 国战子系统纯规则（事件/击杀奖励、卡牌套装、国家荣耀抽卡、幻影部队）。
 *
 * 所有函数均为纯函数：不访问数据库、时间或随机源；随机抽取由调用方注入 roll 或 RNG。
 * 表真源：data/tables/seed/wp13-guild-nation.json（nation_event_bonuss / nation_kill_bonuss /
 * nation_event_specials / nation_card_sets / nation_rank_chests / nation_rank_chest_items /
 * nation_fame_remove_costs）。原版证据见 docs/plans/PARITY-F06-NATION-SUBSYSTEM-TASK-LIST.md。
 */
import type { Wp13TableRow } from '../schemas/wp13-guild-nation.schema.js';
import { wp13Num } from './wp13-guild-nation.js';

type Row = Wp13TableRow;

function rowBool(row: Row | null | undefined, key: string, fallback = false): boolean {
  const value = row?.[key];
  if (typeof value === 'boolean') return value;
  if (typeof value === 'number') return value !== 0;
  if (typeof value === 'string') {
    const text = value.trim().toLowerCase();
    if (text === 'true' || text === '1') return true;
    if (text === 'false' || text === '0') return false;
  }
  return fallback;
}

/* ---------------------- 事件奖励 / 击杀奖励 / 特殊修正 -------------------- */

export interface Wp13NationEventBonus {
  bonusId: number;
  type: number;
  contribution: number;
  reputation: number;
}

/**
 * nation_event_bonuss：按 type 与 param0 <= value <= param1 命中一行，返回贡献/声望奖励。
 * 表缺省 param0/param1 的行（如 type3 id15、type4 id20）按 0..0 匹配，仅 value===0 时命中。
 * ref: nation_event_bonuss（20 行）；NationEventUI.cs:153-169,440-503。
 */
export function resolveNationEventBonus(
  rows: readonly Row[],
  query: { type: number; value: number },
): Wp13NationEventBonus {
  const type = Math.floor(query.type);
  const value = Number.isFinite(query.value) ? query.value : 0;
  for (const row of rows) {
    if (Math.floor(wp13Num(row, 'type')) !== type) continue;
    const low = wp13Num(row, 'param0', 0);
    const hasParam1 = row.param1 !== undefined && row.param1 !== null && row.param1 !== '';
    const high = hasParam1 ? wp13Num(row, 'param1', low) : low;
    if (value < low || value > high) continue;
    return {
      bonusId: Math.floor(wp13Num(row, 'id')),
      type,
      contribution: Math.max(0, Math.floor(wp13Num(row, 'contribution'))),
      reputation: Math.max(0, Math.floor(wp13Num(row, 'reputation'))),
    };
  }
  return { bonusId: 0, type, contribution: 0, reputation: 0 };
}

export interface Wp13NationEventBonusTier extends Wp13NationEventBonus {
  /** 该档里程碑的起始阈值（原表 param0）。 */
  threshold: number;
}

/**
 * nation_event_bonuss 里程碑逐档返回：凡 `param0 <= value` 的行都视为已达成（按 param0 升序）。
 * 用于单次结算跨越多个阈值时逐档补发，避免只命中最高档而永久漏发低档（id7..14 type2 区间连续）。
 * ref: nation_event_bonuss（20 行）；NationEventUI.cs:440-451。
 */
export function resolveReachedNationEventBonuses(
  rows: readonly Row[],
  query: { type: number; value: number },
): Wp13NationEventBonusTier[] {
  const type = Math.floor(query.type);
  const value = Number.isFinite(query.value) ? query.value : 0;
  const reached: Wp13NationEventBonusTier[] = [];
  for (const row of rows) {
    if (Math.floor(wp13Num(row, 'type')) !== type) continue;
    if (row.param0 === undefined || row.param0 === null || row.param0 === '') continue;
    const threshold = wp13Num(row, 'param0', 0);
    if (value < threshold) continue;
    reached.push({
      bonusId: Math.floor(wp13Num(row, 'id')),
      type,
      contribution: Math.max(0, Math.floor(wp13Num(row, 'contribution'))),
      reputation: Math.max(0, Math.floor(wp13Num(row, 'reputation'))),
      threshold,
    });
  }
  reached.sort((a, b) => a.threshold - b.threshold || a.bonusId - b.bonusId);
  return reached;
}

/**
 * nation_kill_bonuss：每日击杀排行 rank(1..21) → reputation；未上榜或越界返回 0。
 * ref: nation_kill_bonuss（主键 rank，1→4000…21→100）；NationDailyQuestUI.cs:185-242。
 */
export function resolveNationKillBonus(rows: readonly Row[], rank: number): number {
  const target = Math.floor(rank);
  if (!Number.isFinite(target) || target < 1) return 0;
  for (const row of rows) {
    const key = row.rank !== undefined ? Math.floor(wp13Num(row, 'rank')) : Math.floor(wp13Num(row, 'id'));
    if (key === target) return Math.max(0, Math.floor(wp13Num(row, 'reputation')));
  }
  return 0;
}

export interface Wp13NationEventSpecial {
  id: number;
  level: number;
  damage: number;
  reliveTime: number;
  contribution: number;
}

/**
 * nation_event_specials：按 level 匹配事件修正（damage 倍率 / relive_time 秒修正 / contribution 倍率）。
 * 未匹配时返回中性值 damage=1、reliveTime=0、contribution=1。
 * ref: nation_event_specials（11 行）；CrossNation.cs:522-543 getEventSpecial()。
 */
export function resolveNationEventSpecial(
  rows: readonly Row[],
  level?: number,
): Wp13NationEventSpecial {
  const target = level === undefined || !Number.isFinite(level) ? 0 : Math.floor(level);
  for (const row of rows) {
    if (Math.floor(wp13Num(row, 'level', 0)) !== target) continue;
    return {
      id: Math.floor(wp13Num(row, 'id')),
      level: target,
      damage: wp13Num(row, 'damage', 1),
      reliveTime: wp13Num(row, 'relive_time', 0),
      contribution: wp13Num(row, 'contribution', 1),
    };
  }
  return { id: 0, level: target, damage: 1, reliveTime: 0, contribution: 1 };
}

/* ------------------------------ 卡牌套装 --------------------------------- */

/** 返回某 idset 下的卡牌 id 列表（去重升序）。ref: nation_card_sets（5 行）。 */
export function nationCardSetIds(rows: readonly Row[], setId: number): number[] {
  const target = Math.floor(setId);
  const ids = new Set<number>();
  for (const row of rows) {
    if (Math.floor(wp13Num(row, 'idset')) !== target) continue;
    const cardId = Math.floor(wp13Num(row, 'idcard'));
    if (cardId > 0) ids.add(cardId);
  }
  return [...ids].sort((a, b) => a - b);
}

export interface Wp13NationCardSetBonus {
  completeSetIds: number[];
  bonusPct: number;
}

/**
 * nation_card_sets 判定持有卡牌集齐的套装。原版仅在 NationCardMakeUI.cs:207-222 / NationUI.cs:1404-1418
 * 用套装决定可制卡列表，没有任何套装数值加成表，因此 bonusPct 恒为 0（不伪造加成）。
 */
export function resolveNationCardSetBonus(
  setRows: readonly Row[],
  cardIds: readonly number[],
): Wp13NationCardSetBonus {
  const owned = new Set(cardIds.map((id) => Math.floor(id)).filter((id) => id > 0));
  const sets = new Map<number, number[]>();
  for (const row of setRows) {
    const setId = Math.floor(wp13Num(row, 'idset'));
    const cardId = Math.floor(wp13Num(row, 'idcard'));
    if (setId <= 0 || cardId <= 0) continue;
    const list = sets.get(setId) ?? [];
    if (!list.includes(cardId)) list.push(cardId);
    sets.set(setId, list);
  }
  const completeSetIds: number[] = [];
  for (const [setId, members] of [...sets.entries()].sort((a, b) => a[0] - b[0])) {
    if (members.length > 0 && members.every((cardId) => owned.has(cardId))) completeSetIds.push(setId);
  }
  return { completeSetIds, bonusPct: 0 };
}

/* ------------------------------ 幻影部队 --------------------------------- */

export const NATION_PHANTOM_MAX_PER_CITY = 3;
export const NATION_PHANTOM_COOLDOWN_MS = 10 * 60 * 1000;
export const NATION_PHANTOM_BASE_COST = 100;
export const NATION_PHANTOM_COST_STEP = 20;
export const NATION_PHANTOM_COST_CAP = 500;

/** 召唤价格 min(500, 100 + 20*phantom_times)。ref: NationPhantomCallUI.cs:53-73。 */
export function nationPhantomCost(phantomTimes: number): number {
  const times = Math.max(0, Math.floor(Number.isFinite(phantomTimes) ? phantomTimes : 0));
  return Math.min(NATION_PHANTOM_COST_CAP, NATION_PHANTOM_BASE_COST + NATION_PHANTOM_COST_STEP * times);
}

/** 剩余冷却毫秒（next_phantom_time 为毫秒时间戳）。ref: NationPhantomCallUI.cs:63-67（600 秒）。 */
export function nationPhantomCooldownRemaining(nextPhantomTime: number, now: number): number {
  const next = Number.isFinite(nextPhantomTime) ? nextPhantomTime : 0;
  const current = Number.isFinite(now) ? now : 0;
  return Math.max(0, Math.floor(next - current));
}

/* ---------------------------- 国家荣耀抽卡 ------------------------------- */

export const NATION_FAME_SLOT_COUNT = 9;

/** 弃牌数量 count(1..9) → 金币消耗；0 张返回 0。ref: nation_fame_remove_costs（id1..9 cost 5..300）。 */
export function nationFameRemoveCost(rows: readonly Row[], count: number): number {
  const target = Math.floor(count);
  if (!Number.isFinite(target) || target <= 0) return 0;
  for (const row of rows) {
    const key = Math.floor(wp13Num(row, 'id', wp13Num(row, 'count', 0)));
    if (key === target) return Math.max(0, Math.floor(wp13Num(row, 'cost')));
  }
  return 0;
}

/** 可见奖池：idchest === chestId 且 isvisible。ref: FameHallUI.cs:238-296。 */
export function nationFameVisibleItems(rows: readonly Row[], chestId: number): Row[] {
  const target = Math.floor(chestId);
  return rows.filter(
    (row) => Math.floor(wp13Num(row, 'idchest')) === target && rowBool(row, 'isvisible'),
  );
}

/** 奖池权重和。 */
export function nationFameWeightTotal(rows: readonly Row[]): number {
  let total = 0;
  for (const row of rows) total += Math.max(0, wp13Num(row, 'weight'));
  return total;
}

/**
 * 按 weight 加权抽取一行；roll 为 [0, 1) 的确定性随机数（调用方用 nextSeed/1000 注入）。
 * 所有行权重 <= 0 或池为空时返回 null。
 */
export function pickNationFameReward(rows: readonly Row[], roll: number): Row | null {
  const total = nationFameWeightTotal(rows);
  if (total <= 0 || rows.length === 0) return null;
  const normalized = Number.isFinite(roll) ? roll - Math.floor(roll) : 0;
  let cursor = normalized * total;
  for (const row of rows) {
    const weight = Math.max(0, wp13Num(row, 'weight'));
    if (weight <= 0) continue;
    if (cursor < weight) return row;
    cursor -= weight;
  }
  const fallback = [...rows].reverse().find((row) => wp13Num(row, 'weight') > 0);
  return fallback ?? null;
}

export interface Wp13NationFameFragmentState {
  fragmentNum: number;
  finished: boolean;
}

/**
 * 碎片累计：fragment_num += fragment，达到 fragment_max 时封顶并 finished=true。
 * ref: FameHallUI.cs:1201-1214。
 */
export function applyNationFameFragment(
  current: { fragmentNum: number; finished?: boolean } | null | undefined,
  fragment: number,
  fragmentMax: number,
): Wp13NationFameFragmentState {
  const max = Math.max(1, Math.floor(fragmentMax));
  const prev = Math.max(0, Math.floor(current?.fragmentNum ?? 0));
  const add = Math.max(0, Math.floor(fragment));
  const next = Math.min(max, prev + add);
  return { fragmentNum: next, finished: next >= max };
}
