import { describe, expect, it } from 'vitest';
import type { BattleReport, SpiritActionFrame, TurnActionFrame } from '@js/shared';
import {
  computeUnitStats,
  computeSpiritStats,
  describeSpiritAction,
  flattenPlaybackSteps,
  spiritDurationMs,
  vitalsAt,
} from './playback';
import {
  buildFrames,
  createDirector,
  frameDelayMs,
  terminalFrame,
} from '../scenes/battle/battle-director';
import {
  buildBattlePlaybackTimeline,
  getActionPlaybackInfo,
  getSnapshotForActionIndex,
  LANE_Z_OFFSETS,
  RANK_X_OFFSETS,
  slotToBattleWorldPosition,
  unitBattleGridKey,
} from '../scenes/battle/battle-timeline';

const spiritCast: SpiritActionFrame = {
  spiritId: 'spirit:PLAYER:1',
  side: 'PLAYER',
  beastId: 1,
  beastName: '虬龙',
  slotIndex: 1,
  skillId: 2,
  skillName: '龙息',
  targetIds: ['e1'],
  events: [
    {
      kind: 'DAMAGE',
      sourceId: 'spirit:PLAYER:1',
      targetId: 'e1',
      amount: 100,
      hpDamage: 100,
      shieldAbsorbed: 0,
      critical: false,
      blocked: false,
      killed: false,
      hpAfter: 400,
    },
  ],
};

const heroAttack: TurnActionFrame = {
  actorId: 'p1',
  actorSide: 'PLAYER',
  actorSlot: 0,
  actionType: 'NORMAL_ATTACK',
  skillId: 'skill_p1',
  skillName: '破空斩',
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
      hpAfter: 100,
    },
  ],
  actorHpAfter: 1000,
  actorRageAfter: 50,
};

function makeSpiritReport(): BattleReport {
  return {
    engineVersion: '1.0.0',
    mode: 'PVE',
    seed: 1,
    firstMover: 'PLAYER',
    maxRounds: 20,
    maxRage: 100,
    setupEvents: [],
    rounds: [{ round: 1, actions: [heroAttack], spiritActions: [spiritCast] }],
    finalUnits: [
      { id: 'p1', side: 'PLAYER', slot: 0, name: '云策', hp: 1000, maxHp: 1000, rage: 50, alive: true, buffs: [], gridRow: 1, gridCol: 2 },
      { id: 'e1', side: 'ENEMY', slot: 0, name: '黄巾力士', hp: 100, maxHp: 500, rage: 20, alive: true, buffs: [] },
    ],
    summary: {
      winnerSide: 'PLAYER',
      loserSide: 'ENEMY',
      outcomeReason: 'ANNIHILATION',
      roundsPlayed: 1,
      stars: 3,
      firstMover: 'PLAYER',
      playerSurvivors: 1,
      enemySurvivors: 0,
      playerHpPct: 100,
      enemyHpPct: 20,
      playerTotalDamage: 400,
      enemyTotalDamage: 0,
    },
  };
}

describe('Wave R2 Ch.23：客户端灵兽回放链路', () => {
  it('统一回放步按引擎顺序先灵兽后武将，并正确回放血量与统计', () => {
    const report = makeSpiritReport();
    const steps = flattenPlaybackSteps(report);
    expect(steps.map((step) => [step.index, step.round, step.kind])).toEqual([
      [0, 1, 'SPIRIT'],
      [1, 1, 'HERO'],
    ]);
    expect(steps[0]?.spiritAction?.skillName).toBe('龙息');
    expect(steps[0]?.action).toBeNull();
    expect(vitalsAt(report, 0).e1?.hp).toBe(400);
    expect(vitalsAt(report, 1).e1?.hp).toBe(100);

    const stats = computeUnitStats(report);
    // 灵兽不混入武将战绩列表（避免存活人数/MVP 污染）
    expect(stats.find((item) => item.id === 'spirit:PLAYER:1')).toBeUndefined();
    expect(stats).toHaveLength(2);
    expect(stats.find((item) => item.id === 'p1')?.damageDealt).toBe(300);
    expect(stats.find((item) => item.id === 'e1')?.damageTaken).toBe(400);
    const spiritStats = computeSpiritStats(report);
    expect(spiritStats[0]).toMatchObject({
      id: 'spirit:PLAYER:1',
      side: 'PLAYER',
      name: '虬龙',
      damageDealt: 100,
      alive: false,
    });
  });

  it('导演时间轴为灵兽步生成独立帧与时长，终局血量与权威战报一致', () => {
    const report = makeSpiritReport();
    const frames = buildFrames(report);
    expect(frames).toHaveLength(3);
    expect(frames[0]?.kind).toBe('OPENING');
    expect(frames[1]).toMatchObject({ kind: 'SPIRIT', action: null });
    expect(frames[1]?.spiritAction?.beastName).toBe('虬龙');
    expect(frames[1]?.caption?.headline).toContain('龙息');
    expect(frames[2]).toMatchObject({ kind: 'HERO', spiritAction: null });
    expect(frames[2]?.vitals.e1?.hp).toBe(100);
    expect(frameDelayMs(frames[1]!, 1)).toBe(spiritDurationMs(1));
    expect(frameDelayMs(frames[1]!, 3)).toBe(spiritDurationMs(3));
    expect(frameDelayMs(frames[2]!, 1)).toBeGreaterThan(0);

    const director = createDirector(report);
    const end = terminalFrame({ ...director, cursor: director.frames.length - 1 });
    expect(end.vitals.e1?.hp).toBe(100);
    expect(describeSpiritAction(spiritCast).detail).toContain('第 2 槽');
  });

  it('3D 时间轴按回放步生成快照，灵兽帧高亮/飘字可取得目标与状态', () => {
    const report = makeSpiritReport();
    const timeline = buildBattlePlaybackTimeline(report);
    expect(timeline.steps).toHaveLength(2);
    expect(getSnapshotForActionIndex(timeline, 0).unitsById.e1?.hp).toBe(400);
    expect(getSnapshotForActionIndex(timeline, 1).unitsById.e1?.hp).toBe(100);
    expect(getSnapshotForActionIndex(timeline, 2).unitsById.e1?.hp).toBe(100);
    const spiritInfo = getActionPlaybackInfo(timeline, 0);
    expect(spiritInfo).toMatchObject({ phase: 'acting', kind: 'spirit', action: null });
    expect(spiritInfo.spiritAction?.skillName).toBe('龙息');
    const heroInfo = getActionPlaybackInfo(timeline, 1);
    expect(heroInfo).toMatchObject({ phase: 'acting', kind: 'hero' });
    expect(heroInfo.action?.actorId).toBe('p1');
    expect(getActionPlaybackInfo(timeline, 2).phase).toBe('finished');
  });

  it('4×4 棋盘坐标同时驱动 3D 站位键与落点，旧槽位回退保持兼容', () => {
    expect(unitBattleGridKey({ side: 'PLAYER', slot: 6, gridRow: 0, gridCol: 2 })).toBe('PLAYER:0:2');
    expect(unitBattleGridKey({ side: 'ENEMY', slot: 4 })).toBe('ENEMY:1:1');
    const frontRight = slotToBattleWorldPosition('PLAYER', 6, 0, 2);
    const legacyBack = slotToBattleWorldPosition('PLAYER', 6);
    expect(frontRight[0]).toBeGreaterThan(legacyBack[0]);
    expect(frontRight[2]).not.toBe(legacyBack[2]);
  });

  it('4×4 排距/路距大于底座与脚台尺寸，满员相邻站位不穿模', () => {
    for (let index = 1; index < RANK_X_OFFSETS.length; index += 1) {
      expect(RANK_X_OFFSETS[index]! - RANK_X_OFFSETS[index - 1]!).toBeGreaterThan(1.24);
    }
    for (let index = 1; index < LANE_Z_OFFSETS.length; index += 1) {
      expect(LANE_Z_OFFSETS[index]! - LANE_Z_OFFSETS[index - 1]!).toBeGreaterThan(1.4);
    }
    expect(Math.max(...RANK_X_OFFSETS)).toBeLessThan(6.75);
    expect(Math.max(...LANE_Z_OFFSETS)).toBeLessThan(3.35);
  });
});
