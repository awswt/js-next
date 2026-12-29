// ref: js-origin/source/Assembly-CSharp/ArenaUI.cs:923-924（Math.Ceiling(剩余秒/60) * cooldown.Template.gold_consume）
// ref: cooldowns.gold_consume / battle_cds.cd_time
export function computeCooldownClearGold(remainingSec: number, goldConsumePerMinute: number): number {
  if (remainingSec <= 0 || goldConsumePerMinute <= 0) return 0;
  return Math.ceil(remainingSec / 60) * Math.floor(goldConsumePerMinute);
}

export function sortCooldownTiersAsc<T extends { cd_time: number }>(rows: readonly T[]): T[] {
  return [...rows].sort((a, b) => a.cd_time - b.cd_time);
}

/** 连败达到 failThreshold 才触发冷却；第 failThreshold 次取第 0 档（10s），逐档递增，超过末档封顶。 */
export function computeFailCooldownSec(
  cdRows: readonly { cd_time: number }[],
  failCount: number,
  failThreshold: number,
): number {
  if (failThreshold <= 0 || failCount < failThreshold || cdRows.length === 0) return 0;
  const sorted = sortCooldownTiersAsc(cdRows);
  const idx = Math.min(sorted.length - 1, Math.max(0, failCount - failThreshold));
  return sorted[idx]!.cd_time;
}

/** 外部按指定档位索引取冷却秒数（用于附魔强化定档冷却）。 */
export function resolveCooldownTierSec(cdRows: readonly { cd_time: number }[], tierIndex: number): number {
  if (cdRows.length === 0) return 0;
  const sorted = sortCooldownTiersAsc(cdRows);
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.floor(tierIndex)));
  return sorted[idx]!.cd_time;
}
