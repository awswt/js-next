export const ENABLED_CRAFT_BET_IDS = [1, 4, 5, 6, 8] as const;
export type EnabledCraftBetId = (typeof ENABLED_CRAFT_BET_IDS)[number];
export const DEFAULT_CRAFT_BET_ENABLED_IDS: readonly number[] = ENABLED_CRAFT_BET_IDS;

/** 竞猜周赛季模式（ref: data/tables/seed/wave7-craft-bet.json rules.seasonWeekMode）。 */
export const CRAFT_BET_SEASON_WEEK_MODE = 'weekly_utc8_monday' as const;

export type CraftBetWindowState = 'NOT_OPEN' | 'OPEN' | 'CLOSED';

export interface CraftBetTimeRule {
  readonly betId: number;
  readonly startHour: number;
  readonly endHour: number;
}

export interface CraftBetWindowInfo {
  readonly betId: number;
  readonly seasonKey: string;
  readonly dayIndex: number;
  readonly windowStartMs: number;
  readonly windowEndMs: number;
}

export interface SingleBetScoreDetail {
  readonly point: number;
  readonly hitCount: number;
  readonly exactPos: number;
  readonly extraPoint: number;
}

/** 单题计分配置（由服务端从种子 rules 传入，禁止在公式内硬编码分值）。 */
export interface CraftBetScoreRules {
  readonly scorePerSetItem: number;
  readonly scorePerExactPosItem: number;
  readonly extraBonusByExactPos: Readonly<Record<string, number>>;
  readonly scorelineFullPoint: number;
  readonly maxSingleBetPoint: number;
}

/** 与原版 texts 33100~33118 一致的默认计分配置（仅作为未传配置时的兼容缺省）。 */
export const DEFAULT_CRAFT_BET_SCORE_RULES: CraftBetScoreRules = {
  scorePerSetItem: 1,
  scorePerExactPosItem: 2,
  extraBonusByExactPos: { '2': 1, '3': 2, '4': 4 },
  scorelineFullPoint: 5,
  maxSingleBetPoint: 16,
};

const HOUR_MS = 3_600_000;
const DAY_MS = 86_400_000;
const UTC8_OFFSET_MS = 8 * HOUR_MS;

/** 计算某个 UTC+8 周（周一 00:00 起算）的 seasonKey（周一北京时间日期 YYYY-MM-DD）。 */
export function craftBetSeasonKey(nowMs: number, seasonWeekMode: string = CRAFT_BET_SEASON_WEEK_MODE): string {
  if (seasonWeekMode !== CRAFT_BET_SEASON_WEEK_MODE) {
    throw new Error(`不支持的竞猜周赛季模式 seasonWeekMode=${seasonWeekMode}`);
  }
  const safe = Number.isFinite(nowMs) ? Math.floor(nowMs) : 0;
  const pseudo = safe + UTC8_OFFSET_MS;
  const dayIndexUtc = Math.floor(pseudo / DAY_MS);
  const weekday = new Date(dayIndexUtc * DAY_MS).getUTCDay();
  const daysSinceMonday = weekday === 0 ? 6 : weekday - 1;
  const mondayDayIndex = dayIndexUtc - daysSinceMonday;
  return new Date(mondayDayIndex * DAY_MS).toISOString().slice(0, 10);
}

/** 把 seasonKey（周一日期 YYYY-MM-DD）换算成该周一 UTC+8 00:00 的真实 epoch 毫秒。 */
export function craftBetSeasonStartMs(seasonKey: string): number {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(seasonKey);
  if (!m) throw new Error(`非法赛季键 seasonKey: ${seasonKey}`);
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const d = Number(m[3]);
  const utcMs = Date.UTC(y, mo - 1, d, 0, 0, 0, 0);
  return utcMs - UTC8_OFFSET_MS;
}

export function isEnabledCraftBetId(
  betId: number,
  enabledBetIds: readonly number[] = DEFAULT_CRAFT_BET_ENABLED_IDS,
): betId is EnabledCraftBetId {
  return enabledBetIds.includes(betId);
}

/** 计算某轮押注窗口（第 1 轮周一 17:00~周二 17:00，其余第 k 天 21:00~次日 17:00，均由 timeRule 驱动）。 */
export function resolveCraftBetWindow(
  betId: number,
  seasonKey: string,
  timeRules: readonly CraftBetTimeRule[],
  enabledBetIds: readonly number[] = DEFAULT_CRAFT_BET_ENABLED_IDS,
): CraftBetWindowInfo {
  if (!isEnabledCraftBetId(betId, enabledBetIds)) {
    throw new Error(`未启用的竞猜轮次 betId=${betId}`);
  }
  const rule = timeRules.find((r) => r.betId === betId);
  if (!rule) throw new Error(`缺少 betId=${betId} 的排期时间规则`);
  const dayIndex = enabledBetIds.indexOf(betId);
  const seasonStart = craftBetSeasonStartMs(seasonKey);
  const start = seasonStart + dayIndex * DAY_MS + rule.startHour * HOUR_MS;
  const end = seasonStart + (dayIndex + 1) * DAY_MS + rule.endHour * HOUR_MS;
  return { betId, seasonKey, dayIndex, windowStartMs: start, windowEndMs: end };
}

/** 窗口状态：左闭右开 [windowStartMs, windowEndMs)。 */
export function getCraftBetWindowState(
  betId: number,
  seasonKey: string,
  nowMs: number,
  timeRules: readonly CraftBetTimeRule[],
  enabledBetIds: readonly number[] = DEFAULT_CRAFT_BET_ENABLED_IDS,
): CraftBetWindowState {
  const w = resolveCraftBetWindow(betId, seasonKey, timeRules, enabledBetIds);
  if (nowMs < w.windowStartMs) return 'NOT_OPEN';
  if (nowMs >= w.windowEndMs) return 'CLOSED';
  return 'OPEN';
}

/** 解析英文逗号分隔整数数组（非法返回 null，不抛异常）。 */
export function parseCraftBetChoiceCsv(raw: string): number[] | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!/^\d+(,\d+)*$/.test(trimmed)) return null;
  const parts = trimmed.split(',').map((s) => Number(s));
  if (parts.some((n) => !Number.isSafeInteger(n) || n < 0)) return null;
  return parts;
}

export function serializeCraftBetChoice(values: readonly number[]): string {
  return values.map((v) => String(Math.floor(v))).join(',');
}

export interface CraftBetValidationPool {
  readonly validChoices: readonly number[];
  readonly scoreOptions?: readonly (readonly [number, number])[];
}

export interface CraftBetValidationResult {
  readonly ok: boolean;
  readonly normalizedChoice: string;
  readonly values: number[];
  readonly reason?: string;
}

/** 校验玩家提交：排序题必须恰好 4 个不重复且属于候选池；比分题必须恰好等于 6 个合法比分之一。 */
export function validateCraftBetSubmission(
  betId: number,
  rawChoice: string,
  pool: CraftBetValidationPool,
  enabledBetIds: readonly number[] = DEFAULT_CRAFT_BET_ENABLED_IDS,
): CraftBetValidationResult {
  const values = parseCraftBetChoiceCsv(rawChoice);
  if (!values) {
    return { ok: false, normalizedChoice: '', values: [], reason: '答案格式不正确，请按规则选择选项' };
  }
  if (!enabledBetIds.includes(betId)) {
    return { ok: false, normalizedChoice: '', values: [], reason: '该竞猜题目未开放' };
  }
  if (betId === 8) {
    if (values.length !== 2) {
      return { ok: false, normalizedChoice: '', values: [], reason: '请选择一组总决赛比分' };
    }
    const opts = pool.scoreOptions ?? [[3, 0], [3, 1], [3, 2], [2, 3], [1, 3], [0, 3]];
    const hit = opts.some((pair) => pair[0] === values[0] && pair[1] === values[1]);
    if (!hit) {
      return { ok: false, normalizedChoice: '', values: [], reason: '总决赛比分不在可选范围内' };
    }
    return { ok: true, normalizedChoice: serializeCraftBetChoice(values), values };
  }
  if (values.length !== 4) {
    return { ok: false, normalizedChoice: '', values, reason: '请选满 4 个答案并按名次排序（最多选取四个）' };
  }
  if (new Set(values).size !== 4) {
    return { ok: false, normalizedChoice: '', values, reason: '所选答案不能重复' };
  }
  const allowed = new Set(pool.validChoices);
  if (!values.every((v) => allowed.has(v))) {
    return { ok: false, normalizedChoice: '', values, reason: '所选答案包含不在候选列表中的选项' };
  }
  return { ok: true, normalizedChoice: serializeCraftBetChoice(values), values };
}

/** 单题计分：分值全部取自 rules（排序题集合分 + 顺位分 + 顺位额外分；比分题命中得 scorelineFullPoint），并受 maxSingleBetPoint 封顶。 */
export function scoreCraftBetAnswer(
  betId: number,
  playerCsv: string,
  correctCsv: string,
  rules: CraftBetScoreRules = DEFAULT_CRAFT_BET_SCORE_RULES,
): SingleBetScoreDetail {
  const p = parseCraftBetChoiceCsv(playerCsv) ?? [];
  const c = parseCraftBetChoiceCsv(correctCsv) ?? [];
  if (betId === 8) {
    const hit = p.length === 2 && c.length === 2 && p[0] === c[0] && p[1] === c[1];
    const point = hit ? Math.max(0, Math.min(rules.scorelineFullPoint, rules.maxSingleBetPoint)) : 0;
    return { point, hitCount: hit ? 1 : 0, exactPos: hit ? 1 : 0, extraPoint: 0 };
  }
  if (p.length !== 4 || c.length !== 4) {
    return { point: 0, hitCount: 0, exactPos: 0, extraPoint: 0 };
  }
  let hitCount = 0;
  let exactPos = 0;
  for (let i = 0; i < 4; i += 1) {
    const pv = p[i]!;
    if (c.includes(pv)) hitCount += 1;
    if (c[i] === pv) exactPos += 1;
  }
  const extraPoint = rules.extraBonusByExactPos[String(exactPos)] ?? 0;
  const rawPoint = hitCount * rules.scorePerSetItem + exactPos * rules.scorePerExactPosItem + extraPoint;
  const point = Math.max(0, Math.min(rawPoint, rules.maxSingleBetPoint));
  return { point, hitCount, exactPos, extraPoint };
}

/** 确定性字符串哈希（FNV-1a 32bit），用于自动代选种子。 */
export function hashCraftBetSeed(text: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i += 1) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h >>> 0;
}

export function mulberry32CraftBet(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** 逾期未押注自动代选（确定性：同 seasonKey+memberId+betId 永远生成同一答案）。 */
export function autoPickCraftBetChoice(
  seasonKey: string,
  memberId: string,
  betId: number,
  pool: CraftBetValidationPool,
): string {
  const seed = hashCraftBetSeed(`craft-bet-auto:${seasonKey}:${memberId}:${betId}`);
  const rand = mulberry32CraftBet(seed);
  if (betId === 8) {
    const opts = pool.scoreOptions ?? [[3, 0], [3, 1], [3, 2], [2, 3], [1, 3], [0, 3]];
    const picked = opts[Math.floor(rand() * opts.length) % opts.length]!;
    return serializeCraftBetChoice(picked);
  }
  const arr = [...pool.validChoices];
  for (let i = arr.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rand() * (i + 1));
    const tmp = arr[i]!;
    arr[i] = arr[j]!;
    arr[j] = tmp;
  }
  return serializeCraftBetChoice(arr.slice(0, 4));
}

/** 押注积分公式：rank 1..15 取 betPointParams 的 top 与 adjust 计算 base，并叠加参赛人数 countBonus。 */
export function computeBetPointsForRank(
  finalRank: number,
  betPointParams: readonly { readonly rank: number; readonly top: number; readonly adjust: number }[],
  participantCount: number,
  options: { readonly pointRankThreshold: number; readonly consolationBetPoints: number; readonly participantBonusMultiplier: number },
): number {
  if (finalRank >= 1 && finalRank <= options.pointRankThreshold) {
    const row = betPointParams.find((r) => r.rank === finalRank);
    if (!row) throw new Error(`押注积分参数缺少 rank=${finalRank}`);
    const base = Math.round(row.top * (1 + row.adjust));
    const countBonus = Math.floor(
      Math.max(0, Math.floor(participantCount)) * row.adjust * options.participantBonusMultiplier,
    );
    return Math.max(0, Math.floor(base + countBonus));
  }
  return Math.max(0, Math.floor(options.consolationBetPoints));
}

/** 通用 TopK 排序（次数降序、choice 升序稳定 tie-break，保证永远确定）。 */
export function topKChoicesByCount(countByChoice: Readonly<Record<number, number>>, k = 4): string[] {
  return Object.entries(countByChoice)
    .map(([key, count]) => ({ choice: Number(key), count: Number(count) || 0 }))
    .sort((a, b) => b.count - a.count || a.choice - b.choice)
    .slice(0, k)
    .map((x) => String(x.choice));
}
