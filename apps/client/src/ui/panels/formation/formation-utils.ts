export const SLOT_INDICES = [0, 1, 2, 3, 4, 5, 6, 7, 8] as const;

/** 指针移动超过该阈值才判定为拖拽，避免轻触/点击被误判 */
export const DRAG_THRESHOLD_PX = 8;

export type DragSource = 'slot' | 'roster';

export interface ActiveDrag {
  heroId: string;
  source: DragSource;
  pointerId: number;
  pointerType: string;
  startX: number;
  startY: number;
  active: boolean;
}

export interface DragVisual {
  heroId: string;
  name: string;
  templateId: string;
  x: number;
  y: number;
}

export type DragOver = { type: 'slot'; slot: number } | { type: 'roster' } | null;

/** 九宫格阅读顺序：slot = rank * 3 + lane；rank 0 为前排 */
export function slotLabel(slot: number): string {
  const rank = Math.floor(slot / 3);
  const lane = slot % 3;
  const laneName = lane === 0 ? '左' : lane === 1 ? '中' : '右';
  const rankName = rank === 0 ? '前' : rank === 1 ? '中' : '后';
  return `${rankName}排 · ${laneName}`;
}

export function buildInitialDraft(
  formation: ReadonlyArray<{ slot: number; heroId: string }>,
): Record<number, string> {
  const draft: Record<number, string> = {};
  for (const item of formation) draft[item.slot] = item.heroId;
  return draft;
}
