/**
 * 阶段 7 · T7-A2 41 木人机关（原版「木人机关」无限连斩爬层）纯函数。
 * ref: docs/plans/PHASE-7-TASK-LIST.md T7-A2 §4（完整代码）
 * ref: js-origin/source/Assembly-CSharp/WoodWarUI.cs:613-638 calcChallengeUILevel
 * ref: data/tables/seed/wave7-wood-war.json settings.refresh_time=72000（UTC+8 20:00 日切）
 */
import { nextDailyHourMsUtc8 } from './wave7-common.js';

/** UTC+8 20:00 业务日键（YYYY-MM-DD）。平移 -12h 后取 UTC 日期。 */
export function getWoodWarDayKey(nowMs: number): string {
  return new Date(Math.floor(nowMs) - 12 * 3_600_000).toISOString().slice(0, 10);
}

/** 下一次 UTC+8 20:00 刷新时间戳（ms）。refresh_time=72000 秒 → 20 时。 */
export function getWoodWarNextRefreshMs(nowMs: number, refreshTimeSec = 72000): number {
  const hour = Math.floor(refreshTimeSec / 3600) % 24;
  return nextDailyHourMsUtc8(nowMs, hour);
}

/** 给定业务日键返回前一个日历日键（纯 UTC 解析，无夏令时问题）。 */
export function prevWoodWarDayKey(dayKey: string): string {
  const ms = Date.parse(`${dayKey}T12:00:00Z`);
  return new Date(ms - 86_400_000).toISOString().slice(0, 10);
}

/** WoodWarUI.cs:613-638 calcChallengeUILevel 原版公式。 */
export function calcWoodWarUiLevel(
  challengeLevel: number,
  startLevel = 30,
  levelIncrease = 5,
  maxTemplates = 32,
): number {
  if (!Number.isFinite(challengeLevel) || challengeLevel <= 0) return 0;
  if (challengeLevel < startLevel) return 0;
  const n = Math.floor((Math.floor(challengeLevel) - startLevel) / levelIncrease) + 1;
  return Math.min(maxTemplates, n);
}

export interface WoodWarRankEntryLike {
  waveCount: number;
  challengeLevel: number;
  totalDamage: number;
  enemyCount: number;
  achievedAt: number;
  playerId: string;
}

/** 返回负数表示 a 排名高于 b（全序比较器，供 Array.sort 直接使用）。 */
export function compareWoodWarRank(a: WoodWarRankEntryLike, b: WoodWarRankEntryLike): number {
  if (b.waveCount !== a.waveCount) return b.waveCount - a.waveCount;
  if (b.challengeLevel !== a.challengeLevel) return b.challengeLevel - a.challengeLevel;
  if (b.totalDamage !== a.totalDamage) return b.totalDamage - a.totalDamage;
  if (b.enemyCount !== a.enemyCount) return b.enemyCount - a.enemyCount;
  if (a.achievedAt !== b.achievedAt) return a.achievedAt - b.achievedAt;
  return a.playerId < b.playerId ? -1 : a.playerId > b.playerId ? 1 : 0;
}

export interface WoodWarMilestoneDef {
  tierMilestones: Array<{ key: string; layer: number; exp: number }>;
  waveMilestones: Array<{ key: string; waves: number; exp: number }>;
}

/** 由配置构建当日所有可解锁里程碑定义（所有数值来自种子 rules）。 */
export function buildWoodWarMilestoneCatalog(
  rules: {
    tierExpBase: number;
    waveMilestones: readonly { waves: number; exp: number }[];
  },
  maxLayer: number,
): WoodWarMilestoneDef {
  const tierMilestones: Array<{ key: string; layer: number; exp: number }> = [];
  for (let l = 1; l <= maxLayer; l += 1) {
    tierMilestones.push({ key: `L${l}`, layer: l, exp: rules.tierExpBase * l });
  }
  const waveMilestones = rules.waveMilestones.map((w) => ({
    key: `W${w.waves}`,
    waves: w.waves,
    exp: w.exp,
  }));
  return { tierMilestones, waveMilestones };
}

/** 给定当日已击败过的层号集合与最佳波数，返回已达成且未领取的里程碑。 */
export function selectWoodWarClaimableMilestones(input: {
  catalog: WoodWarMilestoneDef;
  reachedLayerSet: ReadonlySet<number>;
  bestWavesToday: number;
  claimedTierKeys: readonly string[];
  claimedWaveKeys: readonly string[];
}): {
  tierExp: number;
  waveExp: number;
  totalExp: number;
  tierKeys: string[];
  waveKeys: string[];
} {
  const claimedT = new Set(input.claimedTierKeys);
  const claimedW = new Set(input.claimedWaveKeys);
  let tierExp = 0;
  let waveExp = 0;
  const tierKeys: string[] = [];
  const waveKeys: string[] = [];
  for (const m of input.catalog.tierMilestones) {
    if (input.reachedLayerSet.has(m.layer) && !claimedT.has(m.key)) {
      tierExp += m.exp;
      tierKeys.push(m.key);
    }
  }
  for (const m of input.catalog.waveMilestones) {
    if (input.bestWavesToday >= m.waves && !claimedW.has(m.key)) {
      waveExp += m.exp;
      waveKeys.push(m.key);
    }
  }
  return { tierExp, waveExp, totalExp: tierExp + waveExp, tierKeys, waveKeys };
}

/** 木人星级确定性缩放（自研，见任务卡 §6 步骤 2）。30 级 3 星、70 级 4 星、110 级 5 星、150 级起 6 星。 */
export function woodWarEnemyStar(challengeLevel: number): number {
  return Math.min(6, Math.max(1, 3 + Math.floor((challengeLevel - 30) / 40)));
}
