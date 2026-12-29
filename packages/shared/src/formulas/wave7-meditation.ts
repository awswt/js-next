// ref: js-origin/source/Assembly-CSharp/MeditationUI.cs:63-74（VIP封顶 + exp*(num/60)）
/** 无操作自动开始等待秒数（ref: js-origin/source/.../RootUI.cs:736-750 med_countdown = 120f） */
export const MEDITATION_IDLE_AUTO_START_SEC = 120;

export interface MeditationRuleConfig {
  readonly vipThreshold: number;
  readonly vipBelowCapSec: number;
  readonly vipAtOrAboveCapSec: number;
  readonly bubbleShowAfterSec: number;
}

export function getMeditationCapSec(vipLevel: number, cfg: MeditationRuleConfig): number {
  return vipLevel < cfg.vipThreshold ? cfg.vipBelowCapSec : cfg.vipAtOrAboveCapSec;
}

export function getEffectiveMeditationSeconds(
  meditationStartMs: number,
  nowMs: number,
  vipLevel: number,
  cfg: MeditationRuleConfig,
): number {
  if (meditationStartMs <= 0) return 0;
  const rawSec = Math.max(0, Math.floor((nowMs - meditationStartMs) / 1000));
  return Math.min(rawSec, getMeditationCapSec(vipLevel, cfg));
}

/** 每分钟 exp * 完整分钟数（MeditationUI.cs:72 exp * (num / 60)） */
export function computeMeditationExp(effectiveSec: number, perMinuteExp: number): number {
  const mins = Math.max(0, Math.floor(effectiveSec / 60));
  return Math.max(0, Math.floor(perMinuteExp)) * mins;
}

/** 查表得每分钟经验：按玩家当前 level 取 meditationExps 中 id == level 的行；无精确行时取 id <= level 的最大行。 */
export function resolveMeditationPerMinuteExp(
  level: number,
  rows: readonly { id: number; exp: number }[],
): number {
  if (!rows || rows.length === 0) return 0;
  const lv = Math.max(1, Math.floor(level));
  const sorted = [...rows].sort((a, b) => a.id - b.id);
  const exact = sorted.find((r) => r.id === lv);
  if (exact) return exact.exp;
  let best = sorted[0]!.exp;
  for (const r of sorted) {
    if (r.id <= lv) best = r.exp;
    else break;
  }
  return best;
}
