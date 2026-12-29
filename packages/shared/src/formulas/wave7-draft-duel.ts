/**
 * 62 校场夺帅（公平 Draft PvP）纯公式模块。
 * ref: PHASE-7-TASK-LIST.md §六 T7-D1 §5（行 5885-5992）
 * 无任何 Node/DB 依赖，可在 @js/shared 直接单测；所有随机均确定性派生自会话 seed。
 */
export type DraftSideKey = 'HOST' | 'GUEST';
export type DraftStatusKey =
  | 'INVITED'
  | 'SELECT_ORDER'
  | 'PICK_HERO'
  | 'PICK_FORMATION'
  | 'SET_FORMATION'
  | 'FIGHT'
  | 'CANCELED';

export const DRAFT_TERMINAL_STATUSES: readonly DraftStatusKey[] = ['FIGHT', 'CANCELED'];
export const DRAFT_PICK_STEPS_TOTAL = 6; // 1-2-2-1 共 6 手，每手选 1 个将，双方各 3 个
export const DRAFT_DEFAULT_SLOTS: readonly number[] = [0, 1, 3];

export function isDraftTerminal(status: string): boolean {
  return (DRAFT_TERMINAL_STATUSES as readonly string[]).includes(status);
}

export function otherDraftSide(side: DraftSideKey): DraftSideKey {
  return side === 'HOST' ? 'GUEST' : 'HOST';
}

/** 1-2-2-1 公平 Draft 顺序：第 0 手先手，第 1~2 手后手，第 3~4 手先手，第 5 手后手（双方各 3 个将）。 */
export function draftTurnSide(step: number, firstSide: DraftSideKey): DraftSideKey {
  const s = Math.floor(step);
  const belongsFirst = s === 0 || s === 3 || s === 4;
  return belongsFirst ? firstSide : otherDraftSide(firstSide);
}

/** 确定性 uint32 哈希（Murmur 风格整数混合），保证同 seed+salt 结果完全一致。 */
export function hashDraftSeed(seed: number, salt: number): number {
  let h = (seed ^ Math.imul(salt + 1, 0x9e3779b1)) >>> 0;
  h = Math.imul(h ^ (h >>> 16), 0x85ebca6b) >>> 0;
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35) >>> 0;
  return (h ^ (h >>> 16)) >>> 0;
}

/** 掷两个 1..6 的骰子并分胜负（平局自动派生新 salt 重掷，最多 12 次；仍平按哈希奇偶裁）。 */
export function rollDraftDice(seed: number): { diceHost: number; diceGuest: number; winnerSide: DraftSideKey } {
  for (let attempt = 0; attempt < 12; attempt += 1) {
    const h = hashDraftSeed(seed, 100 + attempt * 2);
    const g = hashDraftSeed(seed, 101 + attempt * 2);
    const diceHost = (h % 6) + 1;
    const diceGuest = (g % 6) + 1;
    if (diceHost !== diceGuest) {
      return { diceHost, diceGuest, winnerSide: diceHost > diceGuest ? 'HOST' : 'GUEST' };
    }
  }
  const tie = hashDraftSeed(seed, 999) % 2 === 0 ? 'HOST' : 'GUEST';
  return { diceHost: 6, diceGuest: 6, winnerSide: tie };
}

function rollDicePointsOnly(seed: number): { diceHost: number; diceGuest: number } {
  return { diceHost: (hashDraftSeed(seed, 777) % 6) + 1, diceGuest: (hashDraftSeed(seed, 778) % 6) + 1 };
}

/** 计算先后手结果：双方意愿相反按意愿；其余掷骰，点数大者为先手方。 */
export function resolveFirstSide(input: {
  hostWish: number;
  guestWish: number;
  seed: number;
}): { firstSide: DraftSideKey; diceHost: number; diceGuest: number; reason: 'WISH' | 'DICE' } {
  if (input.hostWish === 1 && input.guestWish === 2) {
    return { firstSide: 'HOST', ...rollDicePointsOnly(input.seed), reason: 'WISH' };
  }
  if (input.guestWish === 1 && input.hostWish === 2) {
    return { firstSide: 'GUEST', ...rollDicePointsOnly(input.seed), reason: 'WISH' };
  }
  const d = rollDraftDice(input.seed);
  return { firstSide: d.winnerSide, diceHost: d.diceHost, diceGuest: d.diceGuest, reason: 'DICE' };
}

/** 超时自动选将：从可用未占用池 id 列表中按种子+手数确定性挑选一个。 */
export function autoPickPoolId(availableIds: readonly number[], seed: number, step: number): number | null {
  if (availableIds.length === 0) return null;
  const sorted = [...availableIds].sort((a, b) => a - b);
  const idx = hashDraftSeed(seed, 3000 + step) % sorted.length;
  return sorted[idx]!;
}

/** 超时默认布阵：把已选将按顺序落到 [0, 1, 3] 三个槽位。 */
export function defaultDraftPlacement(picks: readonly number[]): Array<{ presetGeneralId: number; slot: number }> {
  return picks.slice(0, 3).map((presetGeneralId, i) => ({ presetGeneralId, slot: DRAFT_DEFAULT_SLOTS[i] ?? i }));
}

/** 校验布阵 assignments 是否与该玩家已选 3 将集合完全一致且槽位为 3 个不同合法槽位（0..8）。 */
export function validateDraftPlacement(
  assignments: ReadonlyArray<{ presetGeneralId: number; slot: number }>,
  ownPicks: readonly number[],
): { ok: true } | { ok: false; message: string } {
  if (!Array.isArray(assignments) || assignments.length !== 3) {
    return { ok: false, message: '上阵数量必须为 3 名武将' };
  }
  const slots = assignments.map((a) => a.slot);
  if (slots.some((s) => !Number.isInteger(s) || s < 0 || s > 8) || new Set(slots).size !== 3) {
    return { ok: false, message: '布阵位置无效或存在重复位置' };
  }
  const ids = assignments.map((a) => a.presetGeneralId).sort((a, b) => a - b);
  const expected = [...ownPicks].sort((a, b) => a - b);
  if (ids.length !== 3 || ids.some((id, i) => id !== expected[i])) {
    return { ok: false, message: '只能使用本场已选定的 3 名武将上阵' };
  }
  return { ok: true };
}
