/** 剥离原版 texts 富文本控制码（#c=RRGGBB、#b=0/1 等），保留中文标点与换行。 */
export function stripOriginalRichText(input: unknown): string {
  if (typeof input !== 'string') return '';
  return input
    .replace(/#c=[0-9A-Fa-f]{6}/g, '')
    .replace(/#b=[01]/g, '')
    .replace(/#n/g, '\n')
    .replace(/\r\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/** 把 {0} {1} ... 占位符替换进模板；模板先剥离控制码。 */
export function formatOriginalText(template: string, ...args: Array<string | number>): string {
  const clean = stripOriginalRichText(template);
  return clean.replace(/\{(\d+)\}/g, (match, idx: string) => {
    const n = Number(idx);
    return Number.isInteger(n) && n >= 0 && n < args.length ? String(args[n]) : match;
  });
}

/** UTC+8 每日 05:00 业务日键（YYYY-MM-DD）。 */
export function getUtc8BusinessDayKey(nowMs: number): string {
  return new Date(Math.floor(nowMs) + 3 * 3_600_000).toISOString().slice(0, 10);
}

/** UTC+8 指定 hour:00:00 的「下一次」触发时间戳（ms）；若当前正好整点未过零点按下一秒严格推进。 */
export function nextDailyHourMsUtc8(nowMs: number, hour: number): number {
  const offset = 8 * 3_600_000;
  const pseudoNow = Math.floor(nowMs) + offset;
  const dayMs = 86_400_000;
  const pseudoDayStart = Math.floor(pseudoNow / dayMs) * dayMs;
  let candidatePseudo = pseudoDayStart + hour * 3_600_000;
  if (candidatePseudo <= pseudoNow) candidatePseudo += dayMs;
  return candidatePseudo - offset;
}

/** 当前所属 UTC+8 05:00 日切周期的起点时间戳（ms）。 */
export function currentBusinessDayStartMs(nowMs: number): number {
  const offset = 8 * 3_600_000;
  const pseudoNow = Math.floor(nowMs) + offset;
  const dayMs = 86_400_000;
  const shiftMs = 5 * 3_600_000;
  const pseudoShiftedDayStart = Math.floor((pseudoNow - shiftMs) / dayMs) * dayMs + shiftMs;
  return pseudoShiftedDayStart - offset;
}

/** 把剩余秒数格式化为 HH:MM:SS 或 MM:SS（对齐原版 Global.getFormatTime 风格）。 */
export function formatDurationHms(totalSeconds: number): string {
  const s = Math.max(0, Math.floor(totalSeconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  const pad = (v: number) => String(v).padStart(2, '0');
  return h > 0 ? `${pad(h)}:${pad(m)}:${pad(sec)}` : `${pad(m)}:${pad(sec)}`;
}

/** 大数中文缩写（如木人伤害 ≥10 万显示 X.X 万，对齐 WoodWarUI.cs:499-504 万单位逻辑）。 */
export function formatWoodWarNumber(value: number): string {
  const v = Math.max(0, Math.floor(value));
  if (v >= 100_000_000) return `${(v / 100_000_000).toFixed(2)}亿`;
  if (v >= 100_000) return `${(v / 10_000).toFixed(1).replace(/\.0$/, '')}万`;
  return String(v);
}
