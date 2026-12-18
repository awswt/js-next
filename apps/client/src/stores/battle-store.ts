/**
 * Phase 4 战斗回放播放器 Store：把纯函数 battle-director 状态机接入 React。
 *
 * 仅保存「回放进度」这一客户端 UI 状态；战斗结果、单位血量、胜负与奖励全部来自
 * 服务端 BattleReport / 响应，Store 不做任何演算。
 */
import { create } from 'zustand';
import type { BattleReport } from '@js/shared';
import { audioManager } from '../audio/AudioManager';
import { soundForFrame, soundPlanForHeroAction } from '../audio/cues';
import {
  advance,
  createDirector,
  currentFrame,
  jumpToFrame,
  pause,
  restart,
  resume,
  setSpeed as setDirectorSpeed,
  skipToEnd,
  terminalFrame,
  togglePlay as toggleDirectorPlay,
  type DirectorFrame,
  type DirectorSpeed,
  type DirectorState,
} from '../scenes/battle/battle-director';

export interface BattleStoreState {
  report: BattleReport | null;
  director: DirectorState | null;
  /** 启动（或替换）一场回放：默认从开场帧自动播放 */
  start: (
    report: BattleReport,
    options?: {
      speed?: DirectorSpeed;
      names?: Readonly<Record<string, string>>;
      templateByUnitId?: Readonly<Record<string, string>>;
      autoplay?: boolean;
    },
  ) => void;
  /** unitId -> templateId 映射，供战斗分阶段专属技能音效使用 */
  templateByUnitId: Readonly<Record<string, string>>;
  /** 时间轴计时器到点：推进一帧 */
  tick: () => void;
  togglePlay: () => void;
  pause: () => void;
  resume: () => void;
  setSpeed: (speed: DirectorSpeed) => void;
  skip: () => void;
  restart: () => void;
  jumpTo: (cursor: number) => void;
  clear: () => void;
}

export const useBattleStore = create<BattleStoreState>()((set, get) => ({
  report: null,
  director: null,
  templateByUnitId: {},

  start: (report, options = {}) => {
    set({
      report,
      director: createDirector(report, options),
      templateByUnitId: options.templateByUnitId ?? {},
    });
  },

  tick: () => {
    const { director, templateByUnitId } = get();
    if (!director) return;
    const next = advance(director);
    if (next !== director) {
      set({ director: next });
      const nextFrame = currentFrame(next);
      if (nextFrame.action) {
        const tplId = templateByUnitId[nextFrame.action.actorId] ?? 'hero_main';
        const plan = soundPlanForHeroAction(nextFrame.action, tplId);
        if (plan.length > 0) {
          audioManager.playSfxPlan(plan, next.speed);
          return;
        }
      }
      const cue = soundForFrame(nextFrame);
      if (cue) audioManager.playSfx(cue);
    }
  },

  togglePlay: () => {
    const { director } = get();
    if (!director) return;
    const next = toggleDirectorPlay(director);
    if (next !== director) set({ director: next });
  },

  pause: () => {
    const { director } = get();
    if (!director) return;
    const next = pause(director);
    if (next !== director) set({ director: next });
  },

  resume: () => {
    const { director } = get();
    if (!director) return;
    const next = resume(director);
    if (next !== director) set({ director: next });
  },

  setSpeed: (speed) => {
    const { director } = get();
    if (!director) return;
    const next = setDirectorSpeed(director, speed);
    if (next !== director) set({ director: next });
  },

  skip: () => {
    const { director } = get();
    if (!director) return;
    set({ director: skipToEnd(director) });
  },

  restart: () => {
    const { director } = get();
    if (!director) return;
    set({ director: restart(director) });
  },

  jumpTo: (cursor) => {
    const { director } = get();
    if (!director) return;
    const next = jumpToFrame(director, cursor);
    if (next !== director) set({ director: next });
  },

  clear: () => set({ report: null, director: null }),
}));

/** 当前帧（无回放时返回 null）。 */
export function selectCurrentFrame(state: BattleStoreState): DirectorFrame | null {
  return state.director ? currentFrame(state.director) : null;
}

/** 终局帧（无回放时返回 null）。 */
export function selectTerminalFrame(state: BattleStoreState): DirectorFrame | null {
  return state.director ? terminalFrame(state.director) : null;
}
