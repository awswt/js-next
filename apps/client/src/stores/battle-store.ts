/**
 * Phase 4 战斗回放播放器 Store：把纯函数 battle-director 状态机接入 React。
 *
 * 仅保存「回放进度」这一客户端 UI 状态；战斗结果、单位血量、胜负与奖励全部来自
 * 服务端 BattleReport / 响应，Store 不做任何演算。
 */
import { create } from 'zustand';
import type { BattleReport } from '@js/shared';
import { audioManager } from '../audio/AudioManager';
import { soundForFrame, soundPlanForHeroAction, voiceCuesForHeroAction } from '../audio/cues';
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

export const BATTLE_SPEED_STORAGE_KEY = 'js_next_battle_speed';

function isValidDirectorSpeed(value: unknown): value is DirectorSpeed {
  return value === 1 || value === 2 || value === 3;
}

export function loadPreferredBattleSpeed(): DirectorSpeed {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return 1;
    const raw = Number(window.localStorage.getItem(BATTLE_SPEED_STORAGE_KEY));
    return isValidDirectorSpeed(raw) ? raw : 1;
  } catch {
    return 1;
  }
}

function savePreferredBattleSpeed(speed: DirectorSpeed): void {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return;
    window.localStorage.setItem(BATTLE_SPEED_STORAGE_KEY, String(speed));
  } catch {
    // 隐私模式或存储受限时静默忽略
  }
}

export interface BattleStoreState {
  report: BattleReport | null;
  director: DirectorState | null;
  /** 玩家上次选择的战斗倍速（跨战斗与刷新持久化记忆） */
  preferredSpeed: DirectorSpeed;
  /** 启动（或替换）一场回放：默认继承玩家记忆倍速 */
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
  preferredSpeed: loadPreferredBattleSpeed(),
  templateByUnitId: {},

  start: (report, options = {}) => {
    const resolvedSpeed = options.speed ?? get().preferredSpeed;
    audioManager.stopVoice();
    set({
      report,
      director: createDirector(report, { ...options, speed: resolvedSpeed }),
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
        // SFX 保留 hero_main 兜底；语音仅对真实映射到模板的单位播放，避免未映射单位误播云策台词
        const tplId = templateByUnitId[nextFrame.action.actorId] ?? 'hero_main';
        const voiceTplId = templateByUnitId[nextFrame.action.actorId];
        const plan = soundPlanForHeroAction(nextFrame.action, tplId);
        const voicePlan = voiceTplId ? voiceCuesForHeroAction(nextFrame.action, voiceTplId) : [];
        audioManager.playVoicePlan(voicePlan, next.speed);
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
    if (next !== director) {
      if (next.status !== 'playing') audioManager.stopVoice();
      set({ director: next });
    }
  },

  pause: () => {
    const { director } = get();
    if (!director) return;
    const next = pause(director);
    if (next !== director) {
      audioManager.stopVoice();
      set({ director: next });
    }
  },

  resume: () => {
    const { director } = get();
    if (!director) return;
    const next = resume(director);
    if (next !== director) set({ director: next });
  },

  setSpeed: (speed) => {
    savePreferredBattleSpeed(speed);
    const { director } = get();
    if (!director) {
      set({ preferredSpeed: speed });
      return;
    }
    const next = setDirectorSpeed(director, speed);
    set(next !== director ? { director: next, preferredSpeed: speed } : { preferredSpeed: speed });
  },

  skip: () => {
    const { director } = get();
    if (!director) return;
    audioManager.stopVoice();
    set({ director: skipToEnd(director) });
  },

  restart: () => {
    const { director } = get();
    if (!director) return;
    audioManager.stopVoice();
    set({ director: restart(director) });
  },

  jumpTo: (cursor) => {
    const { director } = get();
    if (!director) return;
    const next = jumpToFrame(director, cursor);
    if (next !== director) {
      audioManager.stopVoice();
      set({ director: next });
    }
  },

  clear: () => {
    audioManager.stopVoice();
    set({ report: null, director: null });
  },
}));

/** 当前帧（无回放时返回 null）。 */
export function selectCurrentFrame(state: BattleStoreState): DirectorFrame | null {
  return state.director ? currentFrame(state.director) : null;
}

/** 终局帧（无回放时返回 null）。 */
export function selectTerminalFrame(state: BattleStoreState): DirectorFrame | null {
  return state.director ? terminalFrame(state.director) : null;
}
