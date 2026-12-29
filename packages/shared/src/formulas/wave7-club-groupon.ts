/**
 * Wave 7E-1 · T7-E71 俱乐部团购福利会纯公式。
 * 全部文案与门槛来自任务单 T7-E71 冻结契约与原版 texts（21437 等），无硬编码数值散落于组件。
 * ref: 任务单 T7-E71 §2.3 / §3
 */
import type { GrouponEdition } from '../schemas/wave7-club-groupon.schema.js';

export type GrouponEditionKey = GrouponEdition;
export type GrouponScheduleMode = 'all_open' | 'origin';

export interface GrouponTemplateLike {
  readonly id: number;
  readonly grouponType: number;
  readonly rank: number;
  readonly awardType: number;
  readonly awardParam: number;
  readonly needNum: number;
  readonly selfNeedNum: number;
  readonly spectator: boolean;
}

export const CLUB_GROUPON_TAB_META: Readonly<
  Record<number, { readonly title: string; readonly description: string }>
> = Object.freeze({
  1: {
    title: 'VIP福利',
    description: '全服VIP主公人数达标解锁，个人已成为VIP可领进阶礼包，全服共享档人人可领。',
  },
  2: {
    title: '明月仙子',
    description: '全服招募明月仙子(SP)的主公人数达标解锁，招募明月仙子可领个人进阶档。',
  },
  3: {
    title: '紫护符福利',
    description: '全服镶嵌的紫品及以上护符总数达标解锁，个人已镶嵌护符数量满足条件可领进阶档。',
  },
  4: {
    title: '紫宝石福利',
    description: '全服镶嵌的紫品及以上宝石总数达标解锁，个人已镶嵌宝石颗数满足条件可领进阶档。',
  },
  5: {
    title: '灵兽福利',
    description: '全服高阶灵兽主公人数达标解锁，个人已拥有对应阶灵兽（角龙/蟠龙/应龙）可领进阶档。',
  },
  6: {
    title: '灵气树福利',
    description: '全服灵气树（灵泉）扩建人数达标解锁，扩建个人灵气树后可领进阶档与建材奖励。',
  },
  7: {
    title: '商铺福利',
    description: '全服商铺（钱庄）扩建人数达标解锁，扩建个人商铺后可领进阶档与建材奖励。',
  },
});

/** 原版 treasure_type → 展示名（已映射资源；未列出走兜底）。 */
export const CLUB_GROUPON_AWARD_LABELS: Readonly<Record<number, string>> = Object.freeze({
  4: '铜钱',
  5: '灵气',
  6: '战魂',
  9: '仙果',
  10: '强化石',
  30: '铭石',
  50: '青龙珠',
  51: '黑龙珠',
  52: '黄龙珠',
  65: '建材',
});

export function clubAwardLabel(awardType: number, awardParam: number): string {
  const name = CLUB_GROUPON_AWARD_LABELS[awardType] ?? `奖励(${awardType})`;
  const amount = Math.max(0, Math.floor(awardParam));
  return `${name} ×${amount.toLocaleString('en-US')}`;
}

const SELF_FAIL_MESSAGES: Readonly<Record<number, string>> = Object.freeze({
  1: '此奖励需成为VIP方可领取（需满足全服进度且个人已成为VIP）。',
  2: '此奖励需招募明月仙子方可领取（需满足全服进度且个人已招募明月仙子）。',
  3: '此奖励需通过满足所需护符数量的条件方可领取，请镶嵌更多紫品护符。',
  4: '此奖励需通过满足所需宝石数量的条件方可领取，请镶嵌更多紫品宝石。',
  5: '此奖励需通过升级灵兽至所需阶段方可领取，请前往灵兽养成提升灵兽阶位。',
  6: '请前往主城灵泉（灵气树）进行灵气树扩建后再来领取。',
  7: '请前往主城钱庄（商铺）进行商铺扩建后再来领取。',
});

export function clubSelfFailMessage(grouponType: number): string {
  return SELF_FAIL_MESSAGES[grouponType] ?? '尚未满足该奖励的领取条件。';
}

export interface GrouponWindow {
  readonly open: boolean;
  readonly windowStartMs: number;
  readonly windowEndMs: number | null;
}

const DAY_MS = 86_400_000;
/** 灵兽（type5）档期相对开服偏移 3 天，窗口跨度 3 天；其余类型自开服起 3 天窗口。 */
export function resolveGrouponWindow(
  nowMs: number,
  openServerTimeMs: number,
  grouponType: number,
  scheduleMode: GrouponScheduleMode,
): GrouponWindow {
  if (scheduleMode === 'all_open' || openServerTimeMs <= 0) {
    return { open: true, windowStartMs: 0, windowEndMs: null };
  }
  const offsetDays = grouponType === 5 ? 3 : 0;
  const spanDays = 3;
  const windowStartMs = openServerTimeMs + offsetDays * DAY_MS;
  const windowEndMs = windowStartMs + spanDays * DAY_MS;
  return {
    open: nowMs >= windowStartMs && nowMs < windowEndMs,
    windowStartMs,
    windowEndMs,
  };
}

export interface GrouponClaimableInput {
  readonly spectator: boolean;
  readonly serverDone: boolean;
  readonly selfDone: boolean;
  readonly claimed: boolean;
  readonly windowOpen: boolean;
}

export function isGrouponItemClaimable(input: GrouponClaimableInput): boolean {
  if (input.claimed || !input.windowOpen || !input.serverDone) return false;
  if (!input.spectator && !input.selfDone) return false;
  return true;
}

export function grouponButtonLabel(input: GrouponClaimableInput & { readonly canClaim?: boolean }): string {
  const canClaim = input.canClaim ?? isGrouponItemClaimable(input);
  if (input.claimed) return '已领取';
  if (!input.windowOpen) return '活动未开放';
  if (canClaim) return '领取奖励';
  if (!input.serverDone) return '全服未达成';
  if (!input.spectator && !input.selfDone) return '个人未达成';
  return '暂不可领';
}
