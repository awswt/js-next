import { describe, expect, it } from 'vitest';
import type { BattleReport, TurnActionFrame } from '@js/shared';
import {
  BASE_ACTION_MS,
  PLAYBACK_SPEEDS,
  STUN_ACTION_MS,
  ULTIMATE_ACTION_MS,
  actionDurationMs,
  applyActionToVitals,
  describeAction,
  flattenActions,
  initialVitals,
  vitalsAt,
} from './playback';

const attack: TurnActionFrame = {
  actorId: 'p1',
  actorSide: 'PLAYER',
  actorSlot: 0,
  actionType: 'NORMAL_ATTACK',
  skillId: null,
  skillName: null,
  targetIds: ['e1'],
  events: [
    {
      kind: 'DAMAGE',
      sourceId: 'p1',
      targetId: 'e1',
      amount: 300,
      hpDamage: 300,
      shieldAbsorbed: 0,
      critical: false,
      blocked: false,
      killed: false,
      hpAfter: 200,
    },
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
    {
      kind: 'DAMAGE',
      sourceId: 'p2',
      targetId: 'e1',
      amount: 500,
      hpDamage: 500,
      shieldAbsorbed: 0,
      critical: true,
      blocked: false,
      killed: true,
      hpAfter: 0,
    },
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

describe('battle playback timeline', () => {
  it('flattens rounds into sequential actions keeping round numbers', () => {
    const flat = flattenActions(makeReport());
    expect(flat.map((item) => item.index)).toEqual([0, 1, 2]);
    expect(flat.map((item) => item.round)).toEqual([1, 2, 2]);
    expect(flat[1]?.action.actionType).toBe('ULTIMATE_SKILL');
  });

  it('derives vitals from report without mutating previous states', () => {
    const report = makeReport();
    const opening = vitalsAt(report, -1);
    expect(opening.e1?.hp).toBe(500);
    expect(opening.e1?.alive).toBe(true);

    const afterAttack = vitalsAt(report, 0);
    expect(afterAttack.e1?.hp).toBe(200);
    expect(afterAttack.p1?.rage).toBe(50);
    // 前一状态不受影响（纯函数）
    expect(opening.e1?.hp).toBe(500);

    const final = vitalsAt(report, 2);
    expect(final.e1?.hp).toBe(0);
    expect(final.e1?.alive).toBe(false);
    expect(final.p2?.hp).toBe(900);

    const beyond = vitalsAt(report, 99);
    expect(beyond.e1?.alive).toBe(false);
  });

  it('keeps applyActionToVitals pure', () => {
    const before = initialVitals(makeReport());
    const snapshot = { ...before.e1 };
    const after = applyActionToVitals(before, attack);
    expect(before.e1).toEqual(snapshot);
    expect(after.e1?.hp).toBe(200);
  });

  it('scales action duration with playback speed and floors at 140ms', () => {
    expect(actionDurationMs(attack, 1)).toBe(BASE_ACTION_MS);
    expect(actionDurationMs(attack, 2)).toBe(Math.round(BASE_ACTION_MS / 2));
    expect(actionDurationMs(ultimate, 4)).toBe(Math.round(ULTIMATE_ACTION_MS / 4));
    expect(actionDurationMs(stun, 1)).toBe(STUN_ACTION_MS);
    expect(actionDurationMs(ultimate, 1000)).toBe(140);
    expect([...PLAYBACK_SPEEDS]).toEqual([1, 2, 3]);
  });

  it('describes every action type with actor names and tone', () => {
    const names = { p1: '云策', p2: '关羽', e1: '黄巾力士' };
    const normal = describeAction(attack, names);
    expect(normal.tone).toBe('normal');
    expect(normal.headline).toContain('云策');
    expect(normal.targetIds).toEqual(['e1']);

    const ult = describeAction(ultimate, names);
    expect(ult.tone).toBe('ultimate');
    expect(ult.headline).toContain('青龙偃月');

    const skip = describeAction(stun, names);
    expect(skip.tone).toBe('stun');
    expect(skip.headline).toContain('黄巾力士');
    expect(describeAction(attack, {}).actorName).toBe('未知武将');
  });
});
