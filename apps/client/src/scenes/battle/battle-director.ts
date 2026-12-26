/**
 * Phase 4 确定性战斗时间轴状态机（纯 TypeScript，与 React / Three.js 完全解耦）。
 *
 * 输入：服务端权威 BattleReport + 倍速（1x / 2x / 3x）。
 * 输出：可逐帧推进的 DirectorState（开场帧 + 每个动作一帧）。
 * 约定：
 *  - 所有状态转移均为纯函数，返回新对象，不修改入参；
 *  - 同一份 BattleReport 无论 1x 播完、3x 播完还是 skip 跳过，终局帧状态完全相同；
 *  - 不进行任何战斗演算，只做 BattleReport 事件的忠实回放。
 */
import type { BattleReport, SpiritActionFrame, TurnActionFrame } from '@js/shared';
import {
  actionDurationMs,
  describeAction,
  describeSpiritAction,
  flattenPlaybackSteps,
  initialVitals,
  spiritDurationMs,
  vitalsAt,
  type ActionDescription,
  type PlaybackStep,
  type VitalsMap,
} from '../../battle/playback';

/** 可调倍速档位（与 HUD 分段控件一一对应）。 */
export const DIRECTOR_SPEEDS = [1, 2, 3] as const;
export type DirectorSpeed = (typeof DIRECTOR_SPEEDS)[number];

export type DirectorStatus = 'playing' | 'paused' | 'finished';

/** 开场帧在 1x 倍速下的停留时长（列阵亮相）。 */
export const OPENING_FRAME_MS = 700;

export interface DirectorFrame {
  /** 帧序号：0 = 开场帧，1..N = 第 1..N 个动作 */
  cursor: number;
  /** 回放步下标：-1 = 开场，0..N-1 = 灵兽/武将回放步 */
  actionIndex: number;
  /** 回合数：开场为 0 */
  round: number;
  /** 帧类型：开场 / 灵兽施法 / 武将动作 */
  kind: 'OPENING' | 'SPIRIT' | 'HERO';
  /** 武将动作帧（灵兽步/开场为 null） */
  action: TurnActionFrame | null;
  /** 灵兽施法帧（非灵兽步为 null） */
  spiritAction: SpiritActionFrame | null;
  flat: PlaybackStep | null;
  /** HUD 字幕描述（开场帧为 null） */
  caption: ActionDescription | null;
  /** 该帧对应的全场单位状态（含本帧动作结算后） */
  vitals: VitalsMap;
  /** 是否为大招帧（触发暗场聚光 / 立绘 Cut-in / 镜头特写） */
  isUltimate: boolean;
  /** 是否为终局帧（最后一个动作） */
  isTerminal: boolean;
}

export interface DirectorState {
  frames: DirectorFrame[];
  /** 当前帧下标 0..frames.length-1 */
  cursor: number;
  status: DirectorStatus;
  speed: DirectorSpeed;
  names: Readonly<Record<string, string>>;
}

export interface DirectorOptions {
  speed?: DirectorSpeed;
  names?: Readonly<Record<string, string>>;
  /** 是否以播放中启动（默认 true）；false 时从开场帧暂停待播 */
  autoplay?: boolean;
}

/** 收集战报中所有单位的展示名（id → name）。 */
export function collectUnitNames(report: BattleReport): Record<string, string> {
  const names: Record<string, string> = {};
  for (const unit of report.finalUnits) names[unit.id] = unit.name;
  return names;
}

/** 把 BattleReport 展开为确定性帧序列。 */
export function buildFrames(
  report: BattleReport,
  names: Readonly<Record<string, string>> = collectUnitNames(report),
): DirectorFrame[] {
  const steps = flattenPlaybackSteps(report);
  const frames: DirectorFrame[] = [];
  const openingVitals = vitalsAt(report, -1);
  frames.push({
    cursor: 0,
    actionIndex: -1,
    round: 0,
    kind: 'OPENING',
    action: null,
    spiritAction: null,
    flat: null,
    caption: null,
    vitals: openingVitals,
    isUltimate: false,
    isTerminal: steps.length === 0,
  });
  steps.forEach((step, position) => {
    const isTerminal = position === steps.length - 1;
    if (step.kind === 'SPIRIT' && step.spiritAction) {
      frames.push({
        cursor: position + 1,
        actionIndex: step.index,
        round: step.round,
        kind: 'SPIRIT',
        action: null,
        spiritAction: step.spiritAction,
        flat: step,
        caption: describeSpiritAction(step.spiritAction),
        vitals: vitalsAt(report, step.index),
        isUltimate: true,
        isTerminal,
      });
      return;
    }
    const action = step.action!;
    frames.push({
      cursor: position + 1,
      actionIndex: step.index,
      round: step.round,
      kind: 'HERO',
      action,
      spiritAction: null,
      flat: step,
      caption: describeAction(action, names),
      vitals: vitalsAt(report, step.index),
      isUltimate: action.actionType === 'ULTIMATE_SKILL',
      isTerminal,
    });
  });
  return frames;
}

/** 创建初始导演状态。 */
export function createDirector(report: BattleReport, options: DirectorOptions = {}): DirectorState {
  const names = options.names ?? collectUnitNames(report);
  const frames = buildFrames(report, names);
  const hasActions = frames.length > 1;
  return {
    frames,
    cursor: 0,
    status: options.autoplay === false || !hasActions ? (hasActions ? 'paused' : 'finished') : 'playing',
    speed: options.speed ?? 1,
    names,
  };
}

/** 当前帧。 */
export function currentFrame(state: DirectorState): DirectorFrame {
  const frame = state.frames[state.cursor] ?? state.frames[state.frames.length - 1];
  if (!frame) throw new Error('BattleDirector: frames 不能为空');
  return frame;
}

/** 终局帧（跳过战斗 / 播放完毕后的最终画面）。 */
export function terminalFrame(state: DirectorState): DirectorFrame {
  const frame = state.frames[state.frames.length - 1];
  if (!frame) throw new Error('BattleDirector: frames 不能为空');
  return frame;
}

/** 当前帧在给定倍速下的停留时长（毫秒）。 */
export function frameDelayMs(frame: DirectorFrame, speed: number): number {
  const divisor = speed > 0 ? speed : 1;
  if (frame.kind === 'SPIRIT') return spiritDurationMs(speed);
  if (!frame.action) return Math.max(140, Math.round(OPENING_FRAME_MS / divisor));
  return actionDurationMs(frame.action, speed);
}

/** 推进一帧；已在终局帧时进入 finished。非 playing 状态保持不变。 */
export function advance(state: DirectorState): DirectorState {
  if (state.status !== 'playing') return state;
  if (state.cursor >= state.frames.length - 1) {
    return { ...state, status: 'finished' };
  }
  return { ...state, cursor: state.cursor + 1 };
}

/** 暂停（仅 playing 有效）。 */
export function pause(state: DirectorState): DirectorState {
  if (state.status !== 'playing') return state;
  return { ...state, status: 'paused' };
}

/** 继续播放（仅 paused 有效；finished 需先 restart）。 */
export function resume(state: DirectorState): DirectorState {
  if (state.status !== 'paused') return state;
  return { ...state, status: 'playing' };
}

/** 播放 / 暂停切换。 */
export function togglePlay(state: DirectorState): DirectorState {
  if (state.status === 'playing') return pause(state);
  if (state.status === 'paused') return resume(state);
  return state;
}

/** 一键跳过战斗：直达终局帧并标记 finished。 */
export function skipToEnd(state: DirectorState): DirectorState {
  return { ...state, cursor: state.frames.length - 1, status: 'finished' };
}

/** 切换倍速（1x / 2x / 3x）。 */
export function setSpeed(state: DirectorState, speed: DirectorSpeed): DirectorState {
  if (state.speed === speed) return state;
  return { ...state, speed };
}

/** 跳转到指定帧（超出范围会被钳制）；跳到终局帧之外视为未完成播放。 */
export function jumpToFrame(state: DirectorState, cursor: number): DirectorState {
  const clamped = Math.max(0, Math.min(state.frames.length - 1, Math.round(cursor)));
  return { ...state, cursor: clamped };
}

/** 从头重播（回到开场帧并开始播放）。 */
export function restart(state: DirectorState): DirectorState {
  return { ...state, cursor: 0, status: state.frames.length > 1 ? 'playing' : 'finished' };
}

/** 是否已到达终局（播放完毕或跳过）。 */
export function isFinished(state: DirectorState): boolean {
  return state.status === 'finished';
}

/** 当前帧对应的单位状态表。 */
export function currentVitals(state: DirectorState): VitalsMap {
  return currentFrame(state).vitals;
}
