import {
  FORMATION_TEMPLATES,
  FORMATION_TECH_NODES,
  evaluateFormationUnlock,
  getFormationEffects,
  getFormationTechLevel,
  type FormationOption,
} from '@js/shared';

export const SLOT_INDICES = [0, 1, 2, 3, 4, 5, 6, 7] as const;

/** 原版布阵棋盘为 4×4（16 格，编号 1..16），每个阵型从 16 格中激活 8 个专属站位（location1..location8）。 */
export const FORMATION_CELL_LOCATIONS = [
  1, 2, 3, 4,
  5, 6, 7, 8,
  9, 10, 11, 12,
  13, 14, 15, 16,
] as const;

export const DEFAULT_FORMATION_LOCATIONS: readonly number[] =
  FORMATION_TEMPLATES[0]?.locations ?? [6, 2, 7, 5, 10, 11, 3, 8];

/** 把阵型原表 location1..location8（1..16）映射为站位槽索引 0..7。 */
export function buildLocationToSlotMap(locations: readonly number[]): Map<number, number> {
  const map = new Map<number, number>();
  locations.forEach((loc, index) => {
    if (index < 8) map.set(loc, index);
  });
  return map;
}

/** 4×4 棋盘格位中文标签（1..16，行 1..4 / 列 1..4）。 */
export function formationLocationLabel(loc: number, slotIndex?: number): string {
  const row = Math.floor((loc - 1) / 4) + 1;
  const col = ((loc - 1) % 4) + 1;
  const prefix = slotIndex !== undefined ? `${slotIndex + 1}号位 · ` : '';
  return `${prefix}${row}排${col}列`;
}

/** 指针移动超过该阈值才判定为拖拽，避免轻触/点击被误判 */
export const DRAG_THRESHOLD_PX = 8;

/** 触屏列表长按触发拖拽上阵的时长（毫秒），避免与纵向滑动滚动冲突 */
export const ROSTER_LONG_PRESS_MS = 180;

export type DragSource = 'slot' | 'roster';

export interface ActiveDrag {
  heroId: string;
  source: DragSource;
  pointerId: number;
  pointerType: string;
  startX: number;
  startY: number;
  active: boolean;
  cancelledByScroll?: boolean;
  longPressTimer?: number | null;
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
  const overflowHeroes: string[] = [];
  for (const item of formation) {
    if (item.slot >= 0 && item.slot < 8 && draft[item.slot] === undefined) {
      draft[item.slot] = item.heroId;
    } else {
      overflowHeroes.push(item.heroId);
    }
  }
  for (const heroId of overflowHeroes) {
    for (let slot = 0; slot < 8; slot += 1) {
      if (draft[slot] === undefined) {
        draft[slot] = heroId;
        break;
      }
    }
  }
  return draft;
}

/** 首屏尚未拉取 /formation/options 时的 8 阵只读投影（与服务端同源定义）。 */
export function buildFallbackFormationOptions(
  playerLevel: number,
  techLevels?: Readonly<Record<string, number>>,
): FormationOption[] {
  return FORMATION_TEMPLATES.map((template) => ({
    id: template.id,
    name: template.name,
    speciality: template.speciality,
    addition: template.addition,
    modifierKey: template.modifierKey,
    modifierValue: template.modifierValue,
    effectText: template.effectText,
    desc: template.desc,
    icon: template.icon,
    locations: [...template.locations],
    requiredLevel: template.requiredLevel,
    requiredTechId: FORMATION_TECH_NODES[template.id],
    ...(techLevels ? { techLevel: getFormationTechLevel(template.id, techLevels) } : {}),
    unlocked: evaluateFormationUnlock(template.id, playerLevel, techLevels).unlocked,
    effects: { ...getFormationEffects(template.id) },
  }));
}
