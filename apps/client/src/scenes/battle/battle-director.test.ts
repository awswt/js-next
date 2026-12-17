import { describe, expect, it } from 'vitest';
import type { BattleReport, TurnActionFrame } from '@js/shared';
import {
  DIRECTOR_SPEEDS,
  OPENING_FRAME_MS,
  advance,
  buildFrames,
  createDirector,
  currentFrame,
  currentVitals,
  frameDelayMs,
  isFinished,
  jumpToFrame,
  pause,
  restart,
  resume,
  setSpeed,
  skipToEnd,
  terminalFrame,
  togglePlay,
  type DirectorState,
} from './battle-director';

const attack: TurnActionFrame = {
  actorId: 'p1',
  actorSide: 'PLAYER',
  actorSlot: 0,
  actionType: 'NORMAL_ATTACK',
  skillId: null,
  skillName: null,
  targetIds: ['e1'],
  events: [
    { kind: 'DAMAGE', sourceId: 'p1', targetId: 'e1', amount: 300, hpDamage: 300, shieldAbsorbed: 0, critical: false, blocked: false, killed: false, hpAfter: 200 },
    { kind: 'RAGE_CHANGED', targetId: 'p1', amount: 50, rageAfter: 50, reason: 'NORMAL_ATTACK' },
  ],
  actorHpAfter: 1000,
  actorRageAfter: 50,
};

const ultimate: TurnActionFrame = {
  actorId: 'p2',
  actorSide: 'PLAYER',
  actorSlot: 1,
  actionType: 'ULTIMATE_SKILL',
  skillId: 'skill_qinglong',
  skillName: '青龙偃月',
  targetIds: ['e1'],
  events: [
    { kind: 'DAMAGE', sourceId: 'p2', targetId: 'e1', amount: 500, hpDamage: 500, shieldAbsorbed: 0, critical: true, blocked: false, killed: true, hpAfter: 0 },
  ],
  actorHpAfter: 900,
  actorRageAfter: 0,
};

const stun: TurnActionFrame = {
  actorId: 'e1',
  actorSide: 'ENEMY',
  actorSlot: 0,
  actionType: 'STUN_SKIP',
  skillId: null,
  skillName: null,
  targetIds: [],
  events: [],
  actorHpAfter: 0,
  actorRageAfter: 20,
};

function makeReport(): BattleReport {
  return {
    finalUnits: [
      { id: 'p1', side: 'PLAYER', slot: 0, name: '云策', hp: 1000, maxHp: 1000, rage: 50, alive: true, buffs: [] },
      { id: 'p2', side: 'PLAYER', slot: 1, name: '关羽', hp: 900, maxHp: 900, rage: 0, alive: true, buffs: [] },
      { id: 'e1', side: 'ENEMY', slot: 0, name: '黄巾力士', hp: 0, maxHp: 500, rage: 20, alive: false, buffs: [] },
    ],
    setupEvents: [],
    rounds: [
      { round: 1, actions: [attack] },
      { round: 2, actions: [ultimate, stun] },
    ],
  } as unknown as BattleReport;
}

/** 按 1x 节拍把时间轴跑到结束（不依赖任何定时器）。 */
function runToEnd(initial: DirectorState): { state: DirectorState; visited: number[] } {
  let state = initial;
  const visited: number[] = [state.cursor];
  let guard = 0;
  while (!isFinished(state) && guard < 100) {
    state = advance(state);
    visited.push(state.cursor);
    guard += 1;
  }
  return { state, visited };
}

describe('battle-director deterministic timeline', () => {
  it('builds opening frame + one frame per action', () => {
    const frames = buildFrames(makeReport());
    expect(frames).toHaveLength(4);
    expect(frames[0]?.actionIndex).toBe(-1);
    expect(frames[0]?.round).toBe(0);
    expect(frames[0]?.caption).toBeNull();
    expect(frames[1]?.caption?.actorName).toBe('云策');
    expect(frames[2]?.isUltimate).toBe(true);
    expect(frames[2]?.caption?.headline).toContain('青龙偃月');
    expect(frames[3]?.isTerminal).toBe(true);
    expect(frames[3]?.round).toBe(2);
  });

  it('advances frame by frame and finishes only after the terminal frame', () => {
    const start = createDirector(makeReport(), { speed: 1 });
    expect(start.status).toBe('playing');
    expect(currentFrame(start).actionIndex).toBe(-1);
    const { state, visited } = runToEnd(start);
    expect(visited).toEqual([0, 1, 2, 3, 3]);
    expect(state.status).toBe('finished');
    expect(currentFrame(state).actionIndex).toBe(2);
  });

  it('1x, 3x and skip all end in the exact same terminal vitals', () => {
    const report = makeReport();
    const slow = runToEnd(createDirector(report, { speed: 1 })).state;
    const fastStart = setSpeed(createDirector(report, { speed: 1 }), 3);
    const fast = runToEnd(fastStart).state;
    const skipped = skipToEnd(createDirector(report, { speed: 1 }));

    expect(fast.speed).toBe(3);
    expect(isFinished(skipped)).toBe(true);
    expect(currentVitals(slow)).toEqual(currentVitals(fast));
    expect(currentVitals(skipped)).toEqual(currentVitals(slow));

    const final = currentVitals(skipped);
    for (const unit of report.finalUnits) {
      expect(final[unit.id]?.hp).toBe(unit.hp);
      expect(final[unit.id]?.alive).toBe(unit.alive);
      expect(final[unit.id]?.rage).toBe(unit.rage);
    }
    expect(final.e1?.alive).toBe(false);
    expect(terminalFrame(skipped)).toBe(currentFrame(skipped));
  });

  it('pause freezes the timeline and resume continues from the same frame', () => {
    const start = createDirector(makeReport());
    const moved = advance(start);
    const paused = pause(moved);
    expect(paused.status).toBe('paused');
    expect(advance(paused)).toBe(paused);
    expect(advance(advance(paused)).cursor).toBe(moved.cursor);
    const resumed = resume(paused);
    expect(resumed.status).toBe('playing');
    expect(advance(resumed).cursor).toBe(moved.cursor + 1);
    expect(togglePlay(resumed).status).toBe('paused');
    expect(togglePlay(paused).status).toBe('playing');
  });

  it('does not advance after finishing; restart replays from the opening frame', () => {
    const finished = skipToEnd(createDirector(makeReport()));
    expect(advance(finished)).toBe(finished);
    const again = restart(finished);
    expect(again.status).toBe('playing');
    expect(again.cursor).toBe(0);
    expect(again.speed).toBe(finished.speed);
  });

  it('speed only changes frame dwell time, never frame content', () => {
    expect([...DIRECTOR_SPEEDS]).toEqual([1, 2, 3]);
    const frames = buildFrames(makeReport());
    const opening = frames[0]!;
    const normal = frames[1]!;
    const ult = frames[2]!;
    expect(frameDelayMs(opening, 1)).toBe(OPENING_FRAME_MS);
    expect(frameDelayMs(opening, 3)).toBe(Math.round(OPENING_FRAME_MS / 3));
    expect(frameDelayMs(normal, 3)).toBeLessThan(frameDelayMs(normal, 1));
    expect(frameDelayMs(ult, 1)).toBeGreaterThan(frameDelayMs(normal, 1));
    expect(frameDelayMs(ult, 3)).toBeGreaterThan(frameDelayMs(normal, 3));
    const state = createDirector(makeReport(), { speed: 1 });
    const fast = setSpeed(state, 3);
    expect(fast.speed).toBe(3);
    expect(fast.frames).toBe(state.frames);
    expect(fast.cursor).toBe(state.cursor);
  });

  it('jumpToFrame clamps within range and pure transitions never mutate input', () => {
    const start = createDirector(makeReport());
    const snapshot = JSON.stringify(start);
    advance(start);
    pause(start);
    skipToEnd(start);
    setSpeed(start, 2);
    jumpToFrame(start, 2);
    expect(JSON.stringify(start)).toBe(snapshot);
    expect(jumpToFrame(start, 99).cursor).toBe(3);
    expect(jumpToFrame(start, -5).cursor).toBe(0);
  });

  it('autoplay=false starts paused; reports without actions finish immediately', () => {
    const paused = createDirector(makeReport(), { autoplay: false });
    expect(paused.status).toBe('paused');
    const empty = makeReport();
    (empty as unknown as { rounds: unknown[] }).rounds = [];
    const state = createDirector(empty);
    expect(state.frames).toHaveLength(1);
    expect(state.status).toBe('finished');
  });
});
